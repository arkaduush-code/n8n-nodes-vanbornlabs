import type { INodeProperties } from 'n8n-workflow';
import { numericOptions } from './constraints';
import { endpoints } from './endpoints.generated';
import type { Field } from './types';

const acronyms = new Set([
	'cpi',
	'fx',
	'uk',
	'hmrc',
	'us',
	'sba',
	'ein',
	'nadac',
	'mpp',
	'ndc',
	'id',
	'url',
	'urls',
	'html',
	'http',
	'usd',
	'lei',
	'vat',
	'cik',
	'pdf',
	'sha256',
	'jsonld',
	'pii',
]);

function title(name: string): string {
	return name
		.replace(/([a-z])([A-Z])/g, '$1 $2')
		.split(/[ _]/)
		.map((word) =>
			acronyms.has(word.toLowerCase())
				? word.toUpperCase()
				: word.charAt(0).toUpperCase() + word.slice(1),
		)
		.join(' ');
}

function input(field: Field, path: string): INodeProperties {
	const base = {
		displayName: title(field.name),
		name: field.name,
		required: field.required,
		description: field.description,
	};
	if (field.enum)
		return {
			...base,
			type: 'options',
			default: field.enum[0] ?? '',
			options: field.enum.map((value) => ({ name: value, value })),
		};
	switch (field.type) {
		case 'integer':
		case 'number': {
			const { initial, ...typeOptions } = numericOptions(path, field);
			if (typeOptions.minValue === undefined && field.minimum !== undefined)
				typeOptions.minValue = field.minimum;
			if (typeOptions.maxValue === undefined && field.maximum !== undefined)
				typeOptions.maxValue = field.maximum;
			return {
				...base,
				type: 'number',
				default:
					initial === 0 && field.minimum !== undefined && field.minimum > 0
						? field.minimum
						: initial,
				typeOptions:
					field.type === 'integer' ? { ...typeOptions, numberPrecision: 0 } : typeOptions,
			};
		}
		case 'boolean':
			return { ...base, type: 'boolean', default: field.name === 'live_only' };
		case 'array':
		case 'object':
			return { ...base, type: 'json', default: field.type === 'array' ? '[]' : '{}' };
		case 'string':
			return {
				...base,
				type: 'string',
				default: '',
				typeOptions: /text|html|base64/i.test(field.name) ? { rows: 4 } : {},
			};
		default:
			return { ...base, type: 'string', default: '' };
	}
}

const resources = [...new Set(endpoints.map((e) => e.resource))];
export const properties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		default: 'Web & SEO',
		options: [...resources, 'Utility'].map((name) => ({ name, value: name })),
	},
];

for (const resource of resources) {
	const operations = endpoints.filter((e) => e.resource === resource);
	const defaultOperation = operations[0]!.id;
	properties.push({
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [resource] } },
		default: defaultOperation,
		options: operations.map((e) => ({
			name: e.label,
			value: e.id,
			action: e.label,
			description:
				e.method +
				' ' +
				e.path +
				(e.price === '0' ? '. Free' : '. Costs $' + e.price + ' per successful call'),
		})),
	});
	for (const e of operations) {
		const displayOptions = { show: { resource: [resource], operation: [e.id] } };
		for (const field of e.fields.filter((f) => f.required && !e.exclusive?.includes(f.name))) {
			properties.push({ ...input(field, e.path), displayOptions });
		}
		// Keep unset optionals out of requests. In particular, false and 0 are real inputs.
		const optional = e.fields.filter((f) => !f.required || e.exclusive?.includes(f.name));
		if (optional.length) {
			properties.push({
				displayName: e.fields.some((f) => f.required) ? 'Additional Fields' : 'Input Fields',
				name: 'inputs',
				type: 'collection',
				default: {},
				placeholder: 'Add Field',
				displayOptions,
				options: optional.map((f) => input(f, e.path)),
				hint: e.exclusive
					? 'Supply exactly one of ' + e.exclusive.map(title).join(', ')
					: undefined,
			});
		}
	}
}

const utility = { show: { resource: ['Utility'] } };
properties.push(
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: utility,
		default: 'callAnyEndpoint',
		options: [{ name: 'Call Any Endpoint', value: 'callAnyEndpoint', action: 'Call any endpoint' }],
	},
	{
		displayName: 'Method',
		name: 'method',
		type: 'options',
		default: 'GET',
		required: true,
		displayOptions: utility,
		options: [
			{ name: 'GET', value: 'GET' },
			{ name: 'POST', value: 'POST' },
		],
	},
	{
		displayName: 'Path',
		name: 'path',
		type: 'string',
		default: '',
		required: true,
		displayOptions: utility,
		placeholder: '/v1/credits/balance',
		description:
			'Use a /v1/ path from the <a href="https://vanbornlabs.com/developers/">Van Born Labs reference</a>. Enter query parameters separately.',
	},
	{
		displayName: 'Query Parameters',
		name: 'query',
		type: 'fixedCollection',
		default: {},
		displayOptions: utility,
		placeholder: 'Add Parameter',
		typeOptions: { multipleValues: true },
		options: [
			{
				name: 'parameters',
				displayName: 'Parameter',
				values: [
					{ displayName: 'Name', name: 'name', type: 'string', default: '' },
					{ displayName: 'Value', name: 'value', type: 'string', default: '' },
				],
			},
		],
	},
	{
		displayName: 'JSON Body',
		name: 'body',
		type: 'json',
		default: '{}',
		displayOptions: { show: { resource: ['Utility'], method: ['POST'] } },
	},
	{
		displayName: 'Output',
		name: 'output',
		type: 'options',
		default: 'raw',
		options: [
			{ name: 'Raw', value: 'raw' },
			{ name: 'Split Items', value: 'split' },
		],
		description: 'Return the complete response body or split a top-level array into separate items',
	},
	{
		displayName: 'Include Billing Info',
		name: 'includeBilling',
		type: 'boolean',
		default: true,
		description: 'Whether to include available credit and receipt information under vbl',
	},
);
