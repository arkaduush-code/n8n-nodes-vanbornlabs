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

export function validatePath(value: unknown): string {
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
	switch (field.type) {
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
			const { minValue, maxValue } = numericOptions(path, field);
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
			if (!Array.isArray(parsed) || (field.maxItems && parsed.length > field.maxItems))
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
				spec &&
				parsed.some(
					(item) =>
						typeof item !== 'string' ||
						item.length < spec.minLength ||
						item.length > spec.maxLength,
				)
			)
				throw invalid;
			return parsed;
		}
	}
}

function curatedInputs(endpoint: Endpoint, read: ReadParameter): IDataObject {
	const inputs = read('inputs', {});
	if (!isObject(inputs)) throw new InputError('Invalid input fields.');
	const data: IDataObject = {};
	for (const field of endpoint.fields) {
		const value = field.required ? read(field.name) : inputs[field.name];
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
	const free = method === 'GET' && path === balancePath;
	return {
		method,
		url: base + path,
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
