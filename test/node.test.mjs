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

test('all 56 operations are distinct, listed in n8n and have clean UI text', () => {
	assert.equal(new Set(endpoints.map((e) => e.path)).size, 56);
	const selectors = node.description.properties.filter((p) => p.name === 'operation');
	assert.equal(selectors.length, 13);
	assert.equal(selectors.flatMap((p) => p.options).length, 57);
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

const patterned = {
	series: 'CUUR0000SA0',
	base_month: '2025-11',
	reset_month: '2026-11',
	accepted_on: '2026-12-03',
	policy: 'hmrc_month_start',
	auction_date: '2026-12-17',
	issue_date: '2026-12-22',
	maturity_date: '2027-01-19',
	settlement_basis: 'primary_auction',
	reference_week: '2026-12-16',
	rule_date: '2026-12-17',
	affiliate_basis: 'consolidated',
	avg_receipts_usd: '32600000',
	avg_employees: '168.25',
	usdot: '3436760',
	mc: 'MC123456',
	previous_fingerprint: 'abcdef012345',
	since: '2026-12-01',
};
const arrays = {
	lines: [
		{ line_id: 'L1', ndc11: '24385005452', pricing_unit: 'EA', units: '1000', net_cents: 33000 },
	],
	bids: [
		{
			bid_id: 'A',
			naics: '541511',
			solicitation_metric: 'receipts_usd',
			solicitation_limit: 34000000,
		},
	],
	allocations: [{ lot_id: 'A1', face_usd: 100000, booked_debit_cents: 9968000 }],
	eins: ['01-0018922'],
	addresses: [{ id: '1', line: '1600 Pennsylvania Ave NW' }],
	ndc: ['0002-1433-80'],
	rxcui: ['1234'],
	therapeutic_categories: ['analgesics'],
	generic_names: ['amoxicillin'],
	statuses: ['current'],
	change_types: ['new'],
	transaction: { amount_minor: 1999, currency: 'USD', payee: 'acme', checkout_session_id: 'cs_1' },
	acp: { allowance: { max_amount: 2000 } },
};
const arraysByPath = {
	'/v1/customs/uk-hmrc-fx-reconcile': {
		lines: [{ line_id: 'I1', kind: 'goods', currency: 'USD', amount: '13158.00' }],
	},
};
function sample(name, spec) {
	if (spec.enum) return spec.enum.at(-1);
	if (name in patterned) return patterned[name];
	if (name in arrays) return arrays[name];
	if (spec.type === 'object') return { title: 'h1' };
	if (spec.type === 'array') return ['stripe'];
	if (name === 'max_chars') return 500;
	if (name === 'http_status') return 503;
	if (spec.type === 'integer') return name === 'port' ? 443 : Math.max(10, spec.minimum ?? 10);
	if (spec.type === 'number') return 0;
	if (spec.type === 'boolean') return false;
	if (name.endsWith('url')) return 'https://example.com/';
	return 'example';
}

for (const e of endpoints) {
	test(
		e.method + ' ' + e.path + ' matches both snapshots, editor fields and wire format',
		async () => {
			if (e.path.startsWith('/api/mpp/')) return;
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
						...spec,
						required: body.required?.includes(name) ?? false,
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
				if (
					e.exclusive?.includes(spec.name) &&
					spec.name !==
						(e.exclusive.includes('text')
							? 'text'
							: e.id === 'guard_payment_mandate_verify'
								? 'acp'
								: e.exclusive[0])
				)
					continue;
				const value = arraysByPath[e.path]?.[spec.name] ?? sample(spec.name, spec);
				expected[spec.name] = value;
				(spec.required && !e.exclusive?.includes(spec.name) ? params : params.inputs)[spec.name] =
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

const cpiExample = {
	series: 'CUUR0000SA0',
	base_month: '2025-11',
	reset_month: '2026-11',
	base_cents: 1000000,
	indexed_share_bps: 10000,
	floor_bps: 0,
	cap_bps: 300,
	billed_cents: 1037000,
	tolerance_cents: 1,
};

test('wave 3, wave 2 and MPP operations are first-class and priced at or above $0.005', () => {
	const want = {
		'/v1/contracts/us-cpi-escalation-audit': 'Contracts & Compliance',
		'/v1/customs/uk-hmrc-fx-reconcile': 'Contracts & Compliance',
		'/v1/treasury/us-bill-allocation-reconcile': 'Contracts & Compliance',
		'/v1/procurement/us-nadac-invoice-variance': 'Procurement & Government',
		'/v1/procurement/us-sba-size-triage': 'Procurement & Government',
		'/v1/logistics/us-carrier-vet': 'Logistics, KYB & Health',
		'/v1/kyb/us/nonprofit-ein-verify': 'Logistics, KYB & Health',
		'/v1/health/medication-shortage-watch': 'Logistics, KYB & Health',
		'/v1/geo/us-address-geocode-batch': 'Logistics, KYB & Health',
		'/v1/guard/payment-mandate-verify': 'Agent Payments',
	};
	for (const [path, resource] of Object.entries(want)) {
		const e = endpoints.find((x) => x.path === path);
		assert.ok(e, path);
		assert.equal(e.resource, resource);
		assert.equal(e.method, 'POST');
		assert.ok(Number(e.price) >= 0.005, path);
	}
	const packs = endpoints.find((x) => x.id === 'mpp_list_credit_packs');
	assert.equal(packs.path, '/api/mpp/v1/packs');
	assert.equal(packs.price, '0');
	const resources = node.description.properties[0].options.map((o) => o.value);
	for (const r of [
		'Contracts & Compliance',
		'Procurement & Government',
		'Logistics, KYB & Health',
		'Agent Payments',
		'Credits',
		'Utility',
	])
		assert.ok(resources.includes(r), r);
});

test('MPP pack and health reads go to the fixed host without a credit charge', async () => {
	for (const operation of ['mpp_list_credit_packs', 'mpp_service_health']) {
		const calls = [];
		const rows = await execute([{ resource: 'Credits', operation }], [good], { calls });
		assert.equal(rows[0].json.statusCode, 200);
		const { options } = calls[0];
		assert.equal(options.method, 'GET');
		assert.equal(
			options.url,
			'https://vanbornlabs.com' + endpoints.find((e) => e.id === operation).path,
		);
		assert.equal(options.allowedDomains, 'vanbornlabs.com');
		assert.equal(options.headers['Idempotency-Key'], undefined);
		assert.equal(options.disableFollowRedirect, true);
	}
	assert.throws(() => validatePath('/api/mpp/v1/credits/purchase'));
	assert.throws(() => validatePath('/api/mpp/v1/packs/../x'));
	const utilityMpp = request({ ...utility, path: '/api/mpp/v1/packs' });
	assert.equal(utilityMpp.url, 'https://vanbornlabs.com/api/mpp/v1/packs');
});

test('documented wave 3 examples pass validation and schema bounds are enforced', () => {
	const cpi = {
		resource: 'Contracts & Compliance',
		operation: 'contracts_us_cpi_escalation_audit',
	};
	const built = request({ ...cpi, ...cpiExample });
	assert.deepEqual(built.body, cpiExample);
	assert.equal(built.url, base + '/v1/contracts/us-cpi-escalation-audit');
	assert.throws(() => request({ ...cpi, ...cpiExample, series: 'bad-series' }));
	assert.throws(() => request({ ...cpi, ...cpiExample, base_cents: 0 }));
	assert.throws(() => request({ ...cpi, ...cpiExample, indexed_share_bps: 10001 }));
	const hmrcBase = {
		resource: 'Contracts & Compliance',
		operation: 'customs_uk_hmrc_fx_reconcile',
		accepted_on: '2026-12-03',
		policy: 'hmrc_month_start',
		declared_pence: 1121500,
		tolerance_pence: 2,
	};
	const hmrc = request({
		...hmrcBase,
		lines: JSON.stringify([
			{ line_id: 'I1', kind: 'goods', currency: 'USD', amount: '13158.00' },
			{ line_id: 'F1', kind: 'freight', currency: 'EUR', amount: '1440.36' },
		]),
	});
	assert.equal(hmrc.body.lines.length, 2);
	assert.equal(hmrc.url, base + '/v1/customs/uk-hmrc-fx-reconcile');
	assert.throws(() => request({ ...hmrcBase, lines: '[]' }));
	const billsBase = {
		resource: 'Contracts & Compliance',
		operation: 'treasury_us_bill_allocation_reconcile',
		auction_date: '2026-12-17',
		term: '4-Week',
		issue_date: '2026-12-22',
		maturity_date: '2027-01-19',
		settlement_basis: 'primary_auction',
		tolerance_cents: 1,
	};
	const bills = request({
		...billsBase,
		allocations: [{ lot_id: 'A1', face_usd: 100000, booked_debit_cents: 9968000 }],
	});
	assert.equal(bills.body.term, '4-Week');
	assert.throws(() => request({ ...billsBase, term: '5-Week', allocations: [] }));
	assert.throws(() => request({ ...billsBase, allocations: [] }));
});

test('carrier vetting accepts exactly one of USDOT or MC from additional fields', () => {
	const vet = { resource: 'Logistics, KYB & Health', operation: 'logistics_us_carrier_vet' };
	assert.deepEqual(request({ ...vet, inputs: { usdot: '3436760', min_bipd_usd: 750000 } }).body, {
		usdot: '3436760',
		min_bipd_usd: 750000,
	});
	assert.deepEqual(request({ ...vet, inputs: { mc: 'MC123456' } }).body, { mc: 'MC123456' });
	assert.throws(() => request({ ...vet, inputs: {} }));
	assert.throws(() => request({ ...vet, inputs: { usdot: '3436760', mc: 'MC123456' } }));
	const props = node.description.properties.filter((p) =>
		p.displayOptions?.show?.operation?.includes('logistics_us_carrier_vet'),
	);
	assert.deepEqual(
		props.map((p) => p.name),
		['inputs'],
	);
});

test('payment mandate verification sends protocol, transaction and one mandate object', () => {
	const mandate = request({
		resource: 'Agent Payments',
		operation: 'guard_payment_mandate_verify',
		protocol: 'acp_allowance',
		transaction: {
			amount_minor: 1999,
			currency: 'USD',
			payee: 'acme',
			checkout_session_id: 'cs_1',
		},
		inputs: { acp: { allowance: { max_amount: 2000 } } },
	});
	assert.equal(mandate.body.protocol, 'acp_allowance');
	assert.deepEqual(mandate.body.acp, { allowance: { max_amount: 2000 } });
	assert.equal(mandate.body.transaction.amount_minor, 1999);
});
