import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { NodeHelpers, assertUrlAllowed } = require('n8n-workflow');
const { VanBornLabsApi } = require('../dist/credentials/VanBornLabsApi.credentials.js');
const { VanBornLabs } = require('../dist/nodes/VanBornLabs/VanBornLabs.node.js');
const { endpoints } = require('../dist/nodes/VanBornLabs/endpoints.generated.js');
const { buildRequest, validatePath } = require('../dist/nodes/VanBornLabs/request.js');
const { paths } = require('../../live_openapi.json');
const { curated } = require('../../verified_openapi_catalog.json');
const node = new VanBornLabs();
const base = 'https://vanbornlabs.com/api/x402';
const balance = { resource: 'Credits', operation: 'credits_balance_get' };
const utility = {
	resource: 'Utility',
	operation: 'callAnyEndpoint',
	method: 'GET',
	path: '/v1/web/metadata',
};
const read = (params) => (name, fallback) =>
	Object.hasOwn(params, name) ? params[name] : fallback;
const request = (params) => buildRequest(read(params));
const good = { statusCode: 200, body: { ok: true }, headers: {} };
const publicHost = { address: '93.184.216.34', family: 4 };

function execute(
	items,
	responses,
	{ calls = [], records = [publicHost], keep = true, lookups = [] } = {},
) {
	const ctx = {
		getInputData: () => items.map(() => ({ json: {} })),
		getNodeParameter: (key, index, fallback) => read(items[index])(key, fallback),
		getNode: () => ({ name: 'Van Born Labs', type: 'n8n-nodes-vanbornlabs.vanBornLabs' }),
		continueOnFail: () => keep,
		helpers: {
			getSecureEgressFilter(policy) {
				return {
					createSecureLookup: () => (hostname, options, cb) => {
						lookups.push({ hostname, options, policy });
						cb(null, records);
					},
				};
			},
			async httpRequestWithAuthentication(name, options) {
				calls.push({ name, options: structuredClone(options) });
				const response = responses.shift();
				if (response instanceof Error) throw response;
				return response;
			},
		},
	};
	return node.execute.call(ctx).then(([rows]) => rows);
}

test('one password credential authenticates and tests on the free balance URL', () => {
	const credential = new VanBornLabsApi();
	assert.equal(credential.name, 'vanBornLabsApi');
	assert.equal(credential.displayName, 'Van Born Labs API');
	assert.equal(credential.documentationUrl, 'https://vanbornlabs.com/credits/');
	assert.deepEqual(credential.properties, [
		{
			name: 'creditKey',
			displayName: 'Credit Key',
			required: true,
			type: 'string',
			default: '',
			placeholder: 'vblc_...',
			typeOptions: { password: true },
			description: 'Prepaid Van Born Labs vblc_ credit key from https://vanbornlabs.com/credits/',
		},
	]);
	assert.deepEqual(credential.authenticate, {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{$credentials.creditKey}}' } },
	});
	assert.equal(credential.test.request.method, 'GET');
	assert.equal(credential.test.request.url, base + '/v1/credits/balance');
	assert.equal(credential.test.request.disableFollowRedirect, true);
	assert.deepEqual(node.description.credentials, [{ name: credential.name, required: true }]);
});

test('all 44 operations are distinct, listed in n8n and have clean UI text', () => {
	assert.equal(new Set(endpoints.map((e) => e.path)).size, 44);
	const selectors = node.description.properties.filter((p) => p.name === 'operation');
	assert.equal(selectors.length, 9);
	assert.equal(selectors.flatMap((p) => p.options).length, 45);
	for (const e of endpoints) {
		const selector = selectors.find((p) => p.displayOptions.show.resource.includes(e.resource));
		assert.ok(selector.options.some((o) => o.value === e.id && o.name === e.label));
	}
	for (const text of [
		JSON.stringify(node.description),
		JSON.stringify(new VanBornLabsApi()),
		readFileSync('README.md', 'utf8'),
	]) {
		assert.doesNotMatch(text, /[\u2013\u2014]/);
	}
});

function sample(name, spec) {
	if (spec.enum) return spec.enum.at(-1);
	if (spec.type === 'object') return { title: 'h1' };
	if (spec.type === 'array') return ['stripe'];
	if (name === 'max_chars') return 500;
	if (name === 'http_status') return 503;
	if (spec.type === 'integer') return name === 'port' ? 443 : 10;
	if (spec.type === 'number') return 0;
	if (spec.type === 'boolean') return false;
	if (name.endsWith('url')) return 'https://example.com/';
	return 'example';
}

for (const e of endpoints) {
	test(
		e.method + ' ' + e.path + ' matches both snapshots, editor fields and wire format',
		async () => {
			const full = '/api/x402' + e.path;
			const live = paths[full][e.method.toLowerCase()];
			const verified = curated[full][e.method];
			assert.equal(e.id, live.operationId);
			assert.equal(e.id, verified.operationId);
			assert.deepEqual(verified.parameters, live.parameters ?? []);
			assert.deepEqual(verified.requestBody, live.requestBody ?? null);
			assert.equal(e.price, live['x-payment-info']?.price.amount ?? '0');
			const body = live.requestBody?.content['application/json'].schema;
			const fields = body
				? Object.entries(body.properties).map(([name, spec]) => ({
						name,
						required: body.required?.includes(name) ?? false,
						...spec,
					}))
				: (live.parameters?.map(({ name, required, schema }) => ({ name, required, ...schema })) ??
					[]);
			assert.deepEqual(e.fields, fields);
			assert.deepEqual(
				e.exclusive,
				body?.oneOf?.map((x) => x.required[0]),
			);
			const props = node.description.properties.filter((p) =>
				p.displayOptions?.show?.operation?.includes(e.id),
			);
			const editor = props.flatMap((p) => (p.type === 'collection' ? p.options : [p]));
			assert.deepEqual(editor.map((p) => p.name).sort(), fields.map((f) => f.name).sort());
			const params = { resource: e.resource, operation: e.id, inputs: {} };
			const expected = {};
			for (const spec of fields) {
				assert.equal(editor.find((p) => p.name === spec.name).required, spec.required);
				if (e.exclusive?.includes(spec.name) && spec.name !== 'text') continue;
				const value = sample(spec.name, spec);
				expected[spec.name] = value;
				(spec.required ? params : params.inputs)[spec.name] =
					typeof value === 'object' ? JSON.stringify(value) : value;
			}
			const calls = [];
			const resolved = NodeHelpers.getNodeParameters(
				node.description.properties,
				params,
				true,
				false,
				{ typeVersion: 1 },
				node.description,
			);
			const rows = await execute([resolved], [good], { calls });
			assert.deepEqual(rows, [
				{ json: { data: { ok: true }, statusCode: 200, vbl: {} }, pairedItem: { item: 0 } },
			]);
			assert.equal(calls.length, 1);
			const [{ name, options }] = calls;
			assert.equal(name, 'vanBornLabsApi');
			assert.equal(options.url, base + e.path);
			assert.equal(options.allowedDomains, 'vanbornlabs.com');
			assertUrlAllowed(options);
			assert.equal(options.method, e.method);
			assert.equal(options.disableFollowRedirect, true);
			assert.equal(options.maxRedirects, 0);
			assert.equal(options.returnFullResponse, true);
			assert.equal(options.ignoreHttpStatusErrors, true);
			assert.deepEqual(options.agentOptions, {
				host: publicHost.address,
				servername: 'vanbornlabs.com',
			});
			assert.deepEqual(options.qs ?? {}, e.method === 'GET' ? expected : {});
			assert.deepEqual(options.body ?? {}, e.method === 'POST' ? expected : {});
			assert.equal(Object.hasOwn(options.headers, 'Idempotency-Key'), e.price !== '0');
			const required = fields.find((f) => f.required);
			const invalid = required ? { ...params, [required.name]: '' } : { ...params, inputs: false };
			const [bad] = await execute([invalid], [], { calls });
			assert.equal(bad.json.code, 'INVALID_INPUT');
			assert.equal(calls.length, 1);
			const [failed] = await execute(
				[params],
				[{ statusCode: 402, body: { code: 'INSUFFICIENT_BALANCE' } }],
			);
			assert.equal(failed.json.code, 'INSUFFICIENT_BALANCE');
		},
	);
}

test('Call Any Endpoint rejects path escapes, encoded delimiters and query injection before lookup', async () => {
	const invalid = [
		undefined,
		0,
		'',
		'/v1/',
		'/v2/seo',
		'//evil.example/v1/x',
		'https://example.com',
		'/v1/../a',
		'/v1/a..b',
		'/v1/a://b',
		'/v1/a?key=value',
		'/v1/a#b',
		'/v1/a b',
		'/v1/a\n',
		'/v1/foo\\bar',
		'/v1/%2e%2e/a',
		'/v1/%252f',
		'/v1//evil',
		'/v1/a&b',
		'/v1/a@b',
	];
	const lookups = [];
	const calls = [];
	for (const path of invalid) assert.throws(() => validatePath(path));
	const rows = await execute(
		invalid.map((path) => ({ ...utility, path })),
		[],
		{ calls, lookups },
	);
	assert.ok(rows.every((r) => r.json.code === 'INVALID_INPUT'));
	assert.deepEqual([calls, lookups], [[], []]);
	assert.throws(() => request({ ...utility, method: 'DELETE' }));
	assert.throws(() =>
		request({ ...utility, query: { parameters: [{ name: '__proto__', value: 'bad' }] } }),
	);
});

test('utility separates query and JSON, rejects unsafe JSON and leaves balance free', () => {
	const query = { parameters: [{ name: 'url', value: 'https://example.com/?a=1&b=2' }] };
	const get = request({ ...utility, query, body: 'ignored' });
	assert.equal(get.url, base + utility.path);
	assert.deepEqual(get.qs, { url: query.parameters[0].value });
	assert.equal(get.body, undefined);
	assert.equal(
		request({ ...utility, path: '/v1/credits/balance' }).headers['Idempotency-Key'],
		undefined,
	);
	const post = { ...utility, method: 'POST', path: '/v1/web/links' };
	assert.deepEqual(request({ ...post, body: '{"limit":3,"include_anchors":false}' }).body, {
		limit: 3,
		include_anchors: false,
	});
	for (const body of [
		'[1]',
		'null',
		'{',
		'{"n":1e999}',
		'{"__proto__":{}}',
		'{"x":[{"prototype":1}]}',
		{ a: { constructor: 2 } },
		{ n: NaN },
	]) {
		assert.throws(() => request({ ...post, body }));
	}
});

test('structured OCR enforces oneOf and item constraints, triage operation stays nested', () => {
	const ocr = { resource: 'Document & AI Safety', operation: 'go_doc_ocr_structured_extract' };
	for (const inputs of [
		{},
		{ url: 'http://example.com/' },
		{ text: 'x', contentBase64: 'abcd' },
		{ text: 'x', extractFields: [''] },
		{ text: 'x', extractFields: Array(26).fill('tax') },
	]) {
		assert.throws(() => request({ ...ocr, inputs }));
	}
	const triage = request({
		resource: 'Service Health & Ops',
		operation: 'error_triage',
		inputs: { operation: 'read', provider: 'stripe', latency_ms: 0 },
	});
	assert.deepEqual(triage.body, { operation: 'read', provider: 'stripe', latency_ms: 0 });
	assert.throws(() => request({ ...utility, resource: 'Credits' }));
});

test('rate limits reuse the same UUID and lookup, with distinct UUIDs across items and runs', async () => {
	const calls = [];
	const lookups = [];
	const limited = { statusCode: 429, headers: { 'Retry-After': '0' } };
	await execute([utility, utility], [limited, good, good], { calls, lookups });
	const [last] = await execute([utility], [limited, limited, limited], { calls, lookups });
	assert.equal(last.json.statusCode, 429);
	const ids = calls.map((c) => c.options.headers['Idempotency-Key']);
	assert.equal(ids.length, 6);
	assert.equal(ids[0], ids[1]);
	assert.equal(new Set(ids).size, 3);
	for (const id of ids)
		assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	assert.deepEqual(
		lookups,
		Array(3).fill({ policy: 'enforced', hostname: 'vanbornlabs.com', options: { all: true } }),
	);
});

test('unsafe or mixed DNS answers fail closed, redirects do not trigger more requests', async () => {
	const calls = [];
	for (const address of [
		'10.0.0.1',
		'127.0.0.1',
		'100.64.0.1',
		'169.254.169.254',
		'172.31.0.1',
		'192.168.0.1',
		'::1',
		'::ffff:127.0.0.1',
		'fd00:ec2::254',
		'fe80::1',
		'64:ff9b::1',
	]) {
		const records = [publicHost, { address, family: address.includes(':') ? 6 : 4 }];
		const [row] = await execute([balance], [good], { calls, records });
		assert.equal(row.json.code, 'REQUEST_FAILED');
	}
	assert.equal(calls.length, 0);
	const [blocked] = await execute(
		[utility],
		[{ statusCode: 302, headers: { location: 'https://example.com' } }],
		{ calls },
	);
	assert.equal(blocked.json.statusCode, 302);
	assert.equal(calls.length, 1);
});

test('split arrays, pair outputs and read only billing metadata, including zero amounts', async () => {
	class HeadersFixture {
		'X-VBL-Credits-Charged' = '5000';
		'x-vbl-credits-remaining' = '0';
		'X-VBL-Credits-Receipt' = 'receipt';
		'x-vbl-billing-status' = 'paid';
		'X-VBL-Charged' = 'true';
		'set-cookie' = 'unrelated';
	}
	const response = { statusCode: 201, headers: new HeadersFixture(), body: [{ n: 1 }, { n: 2 }] };
	const rows = await execute(
		[
			{ ...utility, output: 'split' },
			{ ...utility, includeBilling: false },
		],
		[response, response],
	);
	assert.deepEqual(
		rows.map((r) => r.pairedItem.item),
		[0, 0, 1],
	);
	assert.deepEqual(rows[1].json, {
		data: { n: 2 },
		statusCode: 201,
		vbl: {
			chargedUsd: 0.005,
			remainingUsd: 0,
			receiptId: 'receipt',
			billingStatus: 'paid',
			charged: true,
		},
	});
	assert.deepEqual(rows[2].json, { data: response.body, statusCode: 201 });
});

test('errors are actionable, stack-free and redacted, and continueOnFail preserves later items', async () => {
	const token = 'vblc_' + randomUUID();
	const responses = [
		{
			statusCode: 402,
			body: { code: 'INSUFFICIENT_BALANCE', balanceMicroUsd: 2000, requiredMicroUsd: 10000 },
		},
		{ statusCode: 409, body: { code: 'IDEMPOTENCY_REPLAY' } },
		{ statusCode: 409, body: { code: 'IDEMPOTENCY_CONFLICT' } },
		{ statusCode: 500, headers: { 'x-vbl-charged': 'false' } },
		{ statusCode: 503, headers: { 'x-vbl-credits-receipt': 'trace' } },
		{ statusCode: 400, body: { message: 'Invalid field ' + token } },
		new Error('Bearer ' + token),
		good,
	];
	const calls = [];
	const rows = await execute(Array(responses.length).fill(utility), responses, { calls });
	assert.equal(calls.length, 8);
	assert.equal(rows[0].json.balanceUsd, 0.002);
	assert.equal(rows[0].json.requiredUsd, 0.01);
	assert.equal(rows[0].json.topupUrl, 'https://vanbornlabs.com/credits/');
	assert.match(rows[1].json.error, /Already charged/);
	assert.match(rows[2].json.error, /Price changed/);
	assert.match(rows[3].json.error, /Not charged/);
	assert.doesNotMatch(rows[4].json.error, /Not charged/);
	assert.match(rows[4].json.error, /trace/);
	assert.match(rows[5].json.error, /Invalid field/);
	assert.ok(!JSON.stringify(rows).includes(token));
	assert.ok(rows.every((r) => !('stack' in r.json)));
	assert.deepEqual(rows[7].json.data, good.body);
	await assert.rejects(
		execute([balance], [{ statusCode: 401 }], { keep: false }),
		/Credit key not recognized/,
	);
});

test('numeric and collection bounds from the catalog apply before a paid request', () => {
	const web = { resource: 'Web & SEO', url: 'https://example.com/' };
	const inputs = { limit: 101 };
	assert.equal(request({ ...web, operation: 'se_web_links', inputs }).body.limit, 101);
	assert.throws(() =>
		request({ resource: 'Service Health & Ops', operation: 'recent_incidents', inputs }),
	);
	assert.throws(() =>
		request({ ...web, operation: 'page_to_markdown_get', inputs: { max_chars: 499 } }),
	);
	assert.throws(() => request({ ...web, operation: 'se_web_extract', fields: '{}' }));
	for (const services of [[], [123], Array(21).fill('stripe')]) {
		assert.throws(() =>
			request({ resource: 'Service Health & Ops', operation: 'service_health_batch', services }),
		);
	}
});
