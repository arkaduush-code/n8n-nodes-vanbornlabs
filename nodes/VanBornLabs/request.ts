import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';
import { numericOptions } from './constraints';
import { endpoints } from './endpoints.generated';
import type { Endpoint, Field } from './types';

export const host = 'vanbornlabs.com';
const base = 'https://' + host + '/api/x402';
const balancePath = '/v1/credits/balance';

export type ReadParameter = (name: string, fallback?: unknown) => unknown;
export class InputError extends Error {}

export function isObject(value: unknown): value is IDataObject {
	return (
		typeof value === 'object' &&
		value !== null &&
		!Array.isArray(value) &&
		(Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
	);
}

const mppPaths = new Set(['/api/mpp/v1/packs', '/api/mpp/v1/health']);

export function validatePath(value: unknown): string {
	if (typeof value === 'string' && mppPaths.has(value)) return value;
	if (typeof value !== 'string' || !/^\/v1\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(value)) {
		throw new InputError(
			'Enter a /v1/ path using letters, digits, underscores, hyphens and slashes only.',
		);
	}
	return value;
}

function validateKey(key: string): void {
	if (['__proto__', 'constructor', 'prototype'].includes(key)) {
		throw new InputError('Unsafe JSON or query parameter name.');
	}
}

function checkJson(value: unknown, depth = 0): void {
	if (depth > 100) throw new InputError('JSON nesting is too deep.');
	if (
		value === null ||
		typeof value === 'boolean' ||
		typeof value === 'string' ||
		Number.isFinite(value)
	)
		return;
	if (Array.isArray(value)) {
		for (const item of value) checkJson(item, depth + 1);
	} else if (isObject(value)) {
		for (const [key, item] of Object.entries(value)) {
			validateKey(key);
			checkJson(item, depth + 1);
		}
	} else throw new InputError('Use JSON values with finite numbers.');
}

function parseJson(value: unknown, name: string): unknown {
	let parsed: unknown = value;
	if (typeof value === 'string') {
		try {
			// JSON.parse errors may contain submitted data. Never expose the original message.
			parsed = JSON.parse(value);
		} catch {
			const invalid = new InputError('Invalid JSON in ' + name + '.');
			throw invalid;
		}
	}
	checkJson(parsed);
	return parsed;
}

function readField(path: string, field: Field, value: unknown): IDataObject[string] {
	const invalid = new InputError(
		'Invalid ' + field.name + '. Expected ' + field.type + '. ' + field.description,
	);
	switch (field.type ?? (field.enum ? 'string' : undefined)) {
		case 'string':
			if (
				typeof value !== 'string' ||
				!value.trim() ||
				(field.enum && !field.enum.includes(value)) ||
				(field.minLength && value.length < field.minLength) ||
				(field.maxLength && value.length > field.maxLength) ||
				(field.pattern && !new RegExp(field.pattern).test(value))
			)
				throw invalid;
			return value;
		case 'integer':
		case 'number': {
			const options = numericOptions(path, field);
			const minValue = options.minValue ?? field.minimum;
			const maxValue = options.maxValue ?? field.maximum;
			if (
				typeof value !== 'number' ||
				!Number.isFinite(value) ||
				(field.type === 'integer' && !Number.isSafeInteger(value)) ||
				(minValue !== undefined && value < minValue) ||
				(maxValue !== undefined && value > maxValue)
			)
				throw invalid;
			if (
				path === '/v1/domain/ssl-audit' &&
				field.name === 'port' &&
				![443, 8443, 465, 993, 995, 636].includes(value)
			)
				throw invalid;
			return value;
		}
		case 'boolean':
			if (typeof value !== 'boolean') throw invalid;
			return value;
		case 'object': {
			const parsed = parseJson(value, field.name);
			if (!isObject(parsed)) throw invalid;
			if (
				field.name === 'fields' &&
				(Object.keys(parsed).length < 1 || Object.keys(parsed).length > 30)
			)
				throw invalid;
			return parsed;
		}
		case 'array': {
			const parsed = parseJson(value, field.name);
			if (
				!Array.isArray(parsed) ||
				(field.minItems && parsed.length < field.minItems) ||
				(field.maxItems && parsed.length > field.maxItems)
			)
				throw invalid;
			if (
				field.name === 'services' &&
				(parsed.length < 1 ||
					parsed.length > 20 ||
					parsed.some((item) => typeof item !== 'string' || !item.trim()))
			)
				throw invalid;
			const spec = field.items;
			if (
				spec?.type === 'string' &&
				parsed.some(
					(item) =>
						typeof item !== 'string' ||
						(typeof spec.minLength === 'number' && item.length < spec.minLength) ||
						(typeof spec.maxLength === 'number' && item.length > spec.maxLength),
				)
			)
				throw invalid;
			if (spec) {
				for (const item of parsed) checkSchema(item, spec as IDataObject, field.name, 0);
				if (
					field.uniqueItems === true &&
					new Set(parsed.map((item) => JSON.stringify(item))).size !== parsed.length
				)
					throw invalid;
			}
			return parsed;
		}
		default:
			throw invalid;
	}
}

// Checks a JSON value against the subset of JSON Schema used by the Van Born Labs catalog.
function checkSchema(value: unknown, schema: IDataObject, name: string, depth: number): void {
	const invalid = new InputError('Invalid ' + name + '. Check the documented item format.');
	if (depth > 20) throw invalid;
	if (Array.isArray(schema.oneOf)) {
		const passed = schema.oneOf.filter((branch) => {
			try {
				checkSchema(value, branch as unknown as IDataObject, name, depth + 1);
				return true;
			} catch {
				return false;
			}
		});
		if (passed.length !== 1) throw invalid;
	}
	const type = schema.type;
	if (
		type === 'object' ||
		(type === undefined &&
			isObject(value) &&
			(schema.properties !== undefined || Array.isArray(schema.required)))
	) {
		if (!isObject(value)) throw invalid;
		const props = isObject(schema.properties) ? schema.properties : {};
		if (
			schema.additionalProperties === false &&
			Object.keys(value).some((k) => !Object.hasOwn(props, k))
		)
			throw invalid;
		if (Array.isArray(schema.required))
			for (const key of schema.required)
				if (typeof key !== 'string' || !Object.hasOwn(value, key)) throw invalid;
		for (const [key, sub] of Object.entries(props))
			if (Object.hasOwn(value, key) && isObject(sub))
				checkSchema(value[key], sub, name + '.' + key, depth + 1);
	} else if (type === 'array') {
		if (!Array.isArray(value)) throw invalid;
		if (typeof schema.minItems === 'number' && value.length < schema.minItems) throw invalid;
		if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) throw invalid;
		if (isObject(schema.items))
			for (const item of value) checkSchema(item, schema.items, name, depth + 1);
	} else if (type === 'string') {
		if (typeof value !== 'string') throw invalid;
		if (typeof schema.minLength === 'number' && value.length < schema.minLength) throw invalid;
		if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) throw invalid;
		if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value))
			throw invalid;
	} else if (type === 'integer' || type === 'number') {
		if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid;
		if (type === 'integer' && !Number.isSafeInteger(value)) throw invalid;
		if (typeof schema.minimum === 'number' && value < schema.minimum) throw invalid;
		if (typeof schema.maximum === 'number' && value > schema.maximum) throw invalid;
		if (typeof schema.multipleOf === 'number' && value % schema.multipleOf !== 0) throw invalid;
	} else if (type === 'boolean' && typeof value !== 'boolean') throw invalid;
	if (Array.isArray(schema.enum) && !(schema.enum as unknown[]).includes(value)) throw invalid;
	if (Object.hasOwn(schema, 'const') && schema.const !== value) throw invalid;
}

const privateJwkMembers = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k', 'oth'];

function checkMandate(data: IDataObject): void {
	const wanted = data.protocol === 'ap2' ? 'ap2' : 'acp';
	const other = wanted === 'ap2' ? 'acp' : 'ap2';
	if (!isObject(data[wanted]) || Object.hasOwn(data, other))
		throw new InputError(
			'Supply the ' + wanted + ' object for protocol ' + String(data.protocol) + ' only.',
		);
	if (!isObject(data.transaction) || !Object.keys(data.transaction).length)
		throw new InputError('Transaction must be a non-empty object.');
	if (data.protocol === 'acp_allowance' && typeof data.transaction.checkout_session_id !== 'string')
		throw new InputError('ACP allowance checks require transaction.checkout_session_id.');
	const scan = (value: unknown): void => {
		if (Array.isArray(value)) value.forEach(scan);
		else if (isObject(value))
			for (const [key, item] of Object.entries(value)) {
				if (privateJwkMembers.includes(key))
					throw new InputError('Only public JWK members are accepted.');
				scan(item);
			}
	};
	scan(data);
}

function curatedInputs(endpoint: Endpoint, read: ReadParameter): IDataObject {
	const inputs = read('inputs', {});
	if (!isObject(inputs)) throw new InputError('Invalid input fields.');
	const data: IDataObject = {};
	for (const field of endpoint.fields) {
		const top = field.required && !endpoint.exclusive?.includes(field.name);
		const value = top ? read(field.name) : inputs[field.name];
		if (value === undefined || value === null || value === '') {
			if (field.required) throw new InputError('Missing required field ' + field.name + '.');
			continue;
		}
		data[field.name] = readField(endpoint.path, field, value);
	}
	const group = endpoint.exclusive;
	if (group && group.filter((name) => Object.hasOwn(data, name)).length !== 1) {
		throw new InputError('Supply exactly one of ' + group.join(', ') + '.');
	}
	if (endpoint.path === '/v1/guard/payment-mandate-verify') checkMandate(data);
	return data;
}

function queryParameters(value: unknown): IDataObject {
	if (!isObject(value)) throw new InputError('Invalid query parameters.');
	const entries = value.parameters ?? [];
	if (!Array.isArray(entries)) throw new InputError('Expected a list of query parameters.');
	const query: IDataObject = {};
	for (const entry of entries) {
		if (
			!isObject(entry) ||
			typeof entry.name !== 'string' ||
			!/^[a-zA-Z0-9_-]+$/.test(entry.name) ||
			typeof entry.value !== 'string'
		)
			throw new InputError('Invalid query name or value.');
		validateKey(entry.name);
		if (Object.hasOwn(query, entry.name)) throw new InputError('Duplicate query name.');
		query[entry.name] = entry.value;
	}
	return query;
}

export function buildRequest(read: ReadParameter): IHttpRequestOptions {
	const resource = read('resource');
	const operation = read('operation');
	let path: string;
	let method: 'GET' | 'POST';
	let body: IDataObject | undefined;
	let qs: IDataObject | undefined;
	if (resource === 'Utility' && operation === 'callAnyEndpoint') {
		path = validatePath(read('path'));
		const verb = read('method');
		if (verb !== 'GET' && verb !== 'POST') throw new InputError('Choose GET or POST.');
		method = verb;
		qs = queryParameters(read('query', {}));
		if (mppPaths.has(path) && method !== 'GET')
			throw new InputError('Stripe MPP pack and health paths are read-only. Choose GET.');
		if (method === 'POST') {
			const parsed = parseJson(read('body', '{}'), 'JSON Body');
			if (!isObject(parsed)) throw new InputError('JSON Body must be an object.');
			body = parsed;
		}
	} else {
		const endpoint = endpoints.find((e) => e.id === operation && e.resource === resource);
		if (!endpoint) throw new InputError('Select a Van Born Labs operation for this resource.');
		path = validatePath(endpoint.path);
		method = endpoint.method;
		const data = curatedInputs(endpoint, read);
		if (method === 'GET') qs = data;
		else body = data;
	}
	const mpp = mppPaths.has(path);
	const free = mpp || (method === 'GET' && path === balancePath);
	return {
		method,
		url: (mpp ? 'https://' + host : base) + path,
		...(qs && Object.keys(qs).length ? { qs } : {}),
		...(body ? { body } : {}),
		headers: free ? {} : { 'Idempotency-Key': crypto.randomUUID() },
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		disableFollowRedirect: true,
		maxRedirects: 0,
		allowedDomains: host,
	};
}
