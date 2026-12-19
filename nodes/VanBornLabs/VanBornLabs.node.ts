import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { properties } from './properties';
import { buildRequest, InputError, type ReadParameter } from './request';
import { billing, failure, send } from './transport';

export class VanBornLabs implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Van Born Labs',
		name: 'vanBornLabs',
		icon: { light: 'file:vanbornlabs.svg', dark: 'file:vanbornlabs.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + " / " + $parameter["resource"]}}',
		description: 'Run Van Born Labs API operations with prepaid credits',
		defaults: { name: 'Van Born Labs' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'vanBornLabsApi', required: true }],
		usableAsTool: true,
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const output: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			const read: ReadParameter = (name, fallback) => this.getNodeParameter(name, i, fallback);
			const pairedItem = { item: i };
			let problem: IDataObject;
			try {
				const request = buildRequest(read);
				const mode = read('output', 'raw');
				const include = read('includeBilling', true);
				if ((mode !== 'raw' && mode !== 'split') || typeof include !== 'boolean') {
					const invalid = new InputError('Check the output and billing options.');
					throw invalid;
				}
				const response = await send(this, request);
				const meta: IDataObject = { statusCode: response.statusCode };
				if (include) meta.vbl = billing(response);
				if (response.statusCode >= 200 && response.statusCode < 300) {
					const rows =
						mode === 'split' && Array.isArray(response.body) ? response.body : [response.body];
					for (const data of rows) output.push({ json: { data, ...meta }, pairedItem });
					continue;
				}
				problem = { ...meta, ...failure(response) };
			} catch (error) {
				problem =
					error instanceof InputError
						? { code: 'INVALID_INPUT', error: error.message }
						: {
								code: 'REQUEST_FAILED',
								error:
									'Van Born Labs request failed. Check credentials and connectivity before retrying.',
							};
			}
			if (!this.continueOnFail()) {
				throw new NodeOperationError(this.getNode(), String(problem.error), { itemIndex: i });
			}
			output.push({ json: problem, pairedItem });
		}
		return [output];
	}
}
