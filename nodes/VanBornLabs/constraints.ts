import type { Field } from './types';

// These constraints are documented in the OpenAPI field descriptions rather
// than machine-readable minimum, maximum and default keywords.
interface NumericOptions {
	initial: number;
	minValue?: number;
	maxValue?: number;
}

const limits: Record<string, NumericOptions> = {
	max_links: { initial: 50, minValue: 1, maxValue: 100 },
	max_urls: { initial: 1000, minValue: 1, maxValue: 5000 },
	max_chars: { initial: 20000, minValue: 500, maxValue: 100000 },
	port: { initial: 443, minValue: 1, maxValue: 65535 },
	early_buyers: { initial: 50, minValue: 10, maxValue: 100 },
	max_per_minute_usd: { initial: 1 },
	max_per_hour_usd: { initial: 10 },
	http_status: { initial: 500, minValue: 100, maxValue: 599 },
	attempt: { initial: 1, minValue: 1 },
	max_results: { initial: 5, minValue: 1, maxValue: 10 },
};

export function numericOptions(path: string, field: Field): NumericOptions {
	if (field.name === 'limit') {
		return { initial: 20, minValue: 1, maxValue: path === '/v1/web/links' ? 500 : 100 };
	}
	return limits[field.name] ?? { initial: 0 };
}
