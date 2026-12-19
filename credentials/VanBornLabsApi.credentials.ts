import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

const secretField = 'creditKey';

export class VanBornLabsApi implements ICredentialType {
	name = 'vanBornLabsApi';
	icon = {
		light: 'file:../nodes/VanBornLabs/vanbornlabs.svg',
		dark: 'file:../nodes/VanBornLabs/vanbornlabs.svg',
	} as const;
	displayName = 'Van Born Labs API';
	documentationUrl = 'https://vanbornlabs.com/credits/';
	properties: INodeProperties[] = [
		{
			displayName: 'Credit Key',
			name: secretField,
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'vblc_...',
			description: 'Prepaid Van Born Labs vblc_ credit key from https://vanbornlabs.com/credits/',
		},
	];
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: { Authorization: '=Bearer {{$credentials.' + secretField + '}}' },
		},
	};
	test: ICredentialTestRequest = {
		request: {
			method: 'GET',
			url: 'https://vanbornlabs.com/api/x402/v1/credits/balance',
			disableFollowRedirect: true,
			maxRedirects: 0,
		},
	};
}
