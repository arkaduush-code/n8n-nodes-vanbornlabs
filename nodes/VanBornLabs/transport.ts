import { sleep } from 'n8n-workflow';
import type { IDataObject, IExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import { host, isObject } from './request';

// The enforced n8n resolver checks every address. Keep private ranges blocked
// even when an instance has an explicit DNS allowlist for this host.
function publicAddress(address: string, family: number): boolean {
	if (family === 6) {
		// Global unicast only. Excludes mapped IPv4, local and translation prefixes.
		return (
			/^[23][0-9a-f]{3}:[0-9a-f:]+$/i.test(address) &&
			!/^(2002:|2001:(0{0,3}[01]?[0-9a-f]{0,2}|db8):)/i.test(address)
		);
	}
	if (family !== 4 || !/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return false;
	const parts = address.split('.').map(Number);
	if (parts.some((part) => part > 255)) return false;
	const [a = 0, b = 0, c = 0] = parts;
	return (
		a > 0 &&
		a < 224 &&
		a !== 10 &&
		a !== 127 &&
		!(a === 100 && b >= 64 && b <= 127) &&
		!(a === 169 && b === 254) &&
		!(a === 172 && b >= 16 && b <= 31) &&
		!(a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) &&
		!(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
		!(a === 203 && b === 0 && c === 113)
	);
}

async function resolveHost(ctx: IExecuteFunctions): Promise<string> {
	const lookup = ctx.helpers.getSecureEgressFilter('enforced').createSecureLookup();
	return await new Promise((resolve, reject) => {
		lookup(host, { all: true }, (error, records) => {
			if (
				error ||
				!Array.isArray(records) ||
				!records.length ||
				!records.every((r) => publicAddress(r.address, r.family))
			) {
				reject(new Error('Unable to resolve Van Born Labs safely.'));
				return;
			}
			const record = records.find((r) => r.family === 4) ?? records[0]!;
			resolve(record.address);
		});
	});
}

interface Response {
	statusCode: number;
	headers: Record<string, string>;
	body: unknown;
}

export function redact(text: string): string {
	return text.replace(/(?:Bearer\s+|vblc_)[^\s"'<>]+/gi, '[redacted]');
}

function parseResponse(result: unknown): Response {
	if (
		!isObject(result) ||
		typeof result.statusCode !== 'number' ||
		!Number.isInteger(result.statusCode) ||
		result.statusCode < 100 ||
		result.statusCode > 599
	)
		throw new Error('Invalid HTTP response.');
	const headers: Record<string, string> = {};
	if (result.headers && typeof result.headers === 'object') {
		for (const [name, value] of Object.entries(result.headers)) {
			if (/^(x-vbl-[a-z-]+|retry-after)$/i.test(name) && typeof value === 'string') {
				headers[name.toLowerCase()] = redact(value);
			}
		}
	}
	return { statusCode: result.statusCode, body: result.body ?? null, headers };
}

function retryDelay(value?: string): number | undefined {
	if (!value) return undefined;
	const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
	if (!Number.isFinite(ms) || ms > 60000) return undefined;
	return Math.max(0, ms);
}

export async function send(
	ctx: IExecuteFunctions,
	request: IHttpRequestOptions,
): Promise<Response> {
	// Pin the connection while keeping the fixed URL, Host header and TLS name.
	const address = await resolveHost(ctx);
	request.agentOptions = { host: address, servername: host };
	for (let attempt = 0; ; attempt++) {
		const result: unknown = await ctx.helpers.httpRequestWithAuthentication.call(
			ctx,
			'vanBornLabsApi',
			request,
		);
		const response = parseResponse(result);
		if (response.statusCode !== 429 || attempt >= 2) return response;
		const ms = retryDelay(response.headers['retry-after']);
		if (ms === undefined) return response;
		await sleep(ms);
	}
}

function usd(amount: unknown): number | undefined {
	if (typeof amount === 'string' && /^\d+$/.test(amount)) amount = Number(amount);
	return typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0
		? amount / 1_000_000
		: undefined;
}

export function billing({ headers }: Response): IDataObject {
	const info: IDataObject = {};
	const charged = headers['x-vbl-charged'];
	if (charged === 'true' || charged === 'false') info.charged = charged === 'true';
	const chargedUsd = usd(headers['x-vbl-credits-charged']);
	const remainingUsd = usd(headers['x-vbl-credits-remaining']);
	if (chargedUsd !== undefined) info.chargedUsd = chargedUsd;
	if (remainingUsd !== undefined) info.remainingUsd = remainingUsd;
	if (headers['x-vbl-credits-receipt']) info.receiptId = headers['x-vbl-credits-receipt'];
	if (headers['x-vbl-billing-status']) info.billingStatus = headers['x-vbl-billing-status'];
	return info;
}

export function failure(response: Response): IDataObject {
	const { statusCode, headers } = response;
	const body = isObject(response.body) ? response.body : {};
	const code = typeof body.code === 'string' ? redact(body.code) : 'HTTP_' + statusCode;
	const info: IDataObject = { statusCode, code };
	let message: string;
	switch (statusCode) {
		case 401:
			message = 'Credit key not recognized. If you just paid, wait one minute.';
			break;
		case 402: {
			const balance = usd(body.balanceMicroUsd) ?? usd(headers['x-vbl-credits-remaining']);
			const required = usd(body.requiredMicroUsd);
			info.topupUrl = 'https://vanbornlabs.com/credits/';
			message = 'Van Born Labs credit balance too low.';
			if (balance !== undefined) {
				info.balanceUsd = balance;
				message += ' Balance $' + balance + '.';
			}
			if (required !== undefined) {
				info.requiredUsd = required;
				message += ' This call costs $' + required + '.';
			}
			message += ' Top up at ' + info.topupUrl;
			break;
		}
		case 403:
			message =
				code === 'REVOKED'
					? 'Credit key revoked. Contact Van Born Labs support.'
					: 'Access denied. Check your credit key permissions.';
			break;
		case 409:
			message =
				code === 'IDEMPOTENCY_REPLAY'
					? 'Already charged for this item. The result was not replayed.'
					: code === 'IDEMPOTENCY_CONFLICT'
						? 'Price changed between attempts. Run again.'
						: 'Request conflict. Check the previous result.';
			break;
		case 429:
			message = 'Van Born Labs rate limit reached. Try again later.';
			break;
		default:
			message =
				statusCode >= 500
					? 'Van Born Labs returned a server error.'
					: statusCode < 400
						? 'Van Born Labs redirect blocked.'
						: typeof body.message === 'string'
							? redact(body.message).slice(0, 500)
							: 'Van Born Labs rejected the request.';
	}
	if (headers['x-vbl-charged'] === 'false') message += ' Not charged.';
	else if (headers['x-vbl-credits-receipt'])
		message += ' Receipt ' + headers['x-vbl-credits-receipt'] + '.';
	return { ...info, error: message };
}
