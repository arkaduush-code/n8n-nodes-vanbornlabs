export interface Field {
	name: string;
	type: 'string' | 'integer' | 'number' | 'boolean' | 'object' | 'array';
	required: boolean;
	description: string;
	enum?: string[];
	minLength?: number;
	maxLength?: number;
	pattern?: string;
	maxItems?: number;
	items?: { type: 'string'; minLength: number; maxLength: number };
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
