export interface Field {
	name: string;
	type?: 'string' | 'integer' | 'number' | 'boolean' | 'object' | 'array';
	required: boolean;
	description?: string;
	enum?: string[];
	minLength?: number;
	maxLength?: number;
	pattern?: string;
	minimum?: number;
	maximum?: number;
	minItems?: number;
	maxItems?: number;
	items?: Record<string, unknown>;
	[key: string]: unknown;
	required: boolean;
}

export interface Endpoint {
	resource: string;
	label: string;
	id: string;
	method: 'GET' | 'POST';
	path: string;
	price: string;
	fields: Field[];
	exclusive?: string[];
}
