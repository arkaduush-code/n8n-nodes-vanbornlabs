# n8n-nodes-vanbornlabs

Use prepaid Van Born Labs credits in n8n. Version 1.1.0 includes 56 operations and a utility for other Van Born Labs API paths. The package has no runtime dependencies beyond the n8n host.

## Setup

1. Install `n8n-nodes-vanbornlabs` in the community nodes settings of a compatible n8n instance. The node uses Node.js 20 or later and requires n8n's `getSecureEgressFilter` helper.
2. Create a **Van Born Labs API** credential. Paste your prepaid credit key from [Van Born Labs Credits](https://vanbornlabs.com/credits/) into **Credit Key**. Keep the key in the credential store.
3. Test the credential or select **Credits > Get Balance**. Both use the free GET request to `/v1/credits/balance`.
4. Select a resource and operation. Fill in required fields. Use **Input Fields** or **Additional Fields** to add optional values. Only selected options are submitted.

Requests go to `https://vanbornlabs.com/api/x402`. Redirects are disabled. Web and document URLs are inputs for the Van Born Labs service. The node never connects to those URLs. Crypto Safety operations use public addresses and do not sign transactions.

## Operations

| Resource             | Available tasks                                                                                                                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web & SEO            | Audit SEO, check structured data, find broken links, trace redirects, read sitemaps and metadata, check security headers and AI readiness, detect technologies, compare pages, get Markdown, extract fields and list links |
| Domain & TLS         | Audit SSL and TLS, look up DNS and WHOIS, check email authentication and domain posture, track DNS and certificate changes                                                                                                 |
| Commerce & Feeds     | Check merchant feeds, list Shopify products and compare snapshots                                                                                                                                                          |
| Company & Email      | Validate email or domain, verify a company and run due diligence                                                                                                                                                           |
| Crypto Safety        | Check token and wallet safety, inspect approvals, scan a token, assess wallet risk and track token changes                                                                                                                 |
| Document & AI Safety | Read images, extract structured documents, convert PDF to text, screen prompts and skills, check agent budgets and redact PII                                                                                              |
| Service Health & Ops | Check one or multiple services, list incidents, triage failed API calls and recommend endpoints                                                                                                                            |
| Contracts & Compliance | Audit contract CPI escalation, reconcile UK HMRC customs FX and reconcile US Treasury bill allocations                                                                                  |
| Procurement & Government | Audit pharmacy NADAC invoice variance and triage US SBA size standards                                                                                                                |
| Logistics, KYB & Health | Vet US motor carriers, verify US nonprofit EINs, watch US medication shortages and geocode US addresses in batch                                                                      |
| Agent Payments       | Verify agent payment mandates (AP2 or ACP allowance)                                                                                                                                       |
| Credits              | Get balance for free, list Stripe MPP credit packs and check Stripe MPP service health for free                                                                                             |

The operation picker shows prices from the OpenAPI snapshot used to build this version. Check the [Van Born Labs reference](https://vanbornlabs.com/developers/) for current prices and accepted values.

### Call Any Endpoint

Select **Utility > Call Any Endpoint**. Choose GET or POST. Enter a path such as `/v1/web/metadata` and add a query parameter named `url` with value `https://example.com/`. For a POST request, use **JSON Body** for a JSON object. Paths accept letters, digits, underscores and hyphens in slash-separated segments following `/v1/`. The two free Stripe MPP reads `/api/mpp/v1/packs` and `/api/mpp/v1/health` are also accepted. Use the query controls for parameters. Only use documented API inputs.

## Example workflows

- **Credit alert**. Connect Schedule Trigger to Credits > Get Balance. Add an IF node that checks whether `{{ $json.data.balanceMicroUsd }}` is below `2000000` ($2). Route the true branch to a notification.
- **Page metadata**. Connect an input with one `url` per item to Web & SEO > Get Metadata. Set URL to `{{ $json.url }}`. Read the response under `$json.data` and check `$json.vbl.remainingUsd` when available.
- **Structured extraction**. Select Document & AI Safety > Extract Structured Document Data. Under Input Fields add exactly one of Text, URL or Content Base64. For an invoice, set Document Hint to `invoice` and enter `["PO Number"]` for Extract Fields. Use documents you have permission to send.

## Output and errors

**Raw** wraps the full response body in `data` with `statusCode`. **Split Items** emits one linked item per element of a top-level array. **Include Billing Info** adds `vbl` with available header values for `chargedUsd`, `remainingUsd`, `receiptId`, `billingStatus` and `charged`. Currency amounts in this metadata are converted from micro-USD to USD.

Each paid input gets its own idempotency key. HTTP 429 responses with a valid Retry-After of at most 60 seconds are retried up to twice with the same key. Other failures stop the node unless you enable Continue On Fail. Continued errors include `error`, `code` and available response metadata. For a 402, check the balance and [top up](https://vanbornlabs.com/credits/) before running again. A new execution generates new keys and can incur a new charge.

## Development

Run `npm install`, `npm run build`, `npm run lint`, `npm test` and `npm pack --dry-run`. The committed endpoint table builds offline. Tests and `npm run generate` read `../verified_openapi_catalog.json`, `../live_openapi.json` and `../mpp_openapi.json` from the parent workspace. Tests use simulated responses and do not spend credits.

MIT licensed.

## Free workflow templates

The `free-templates/` folder contains three ready-to-import n8n workflows built with standard HTTP Request nodes, so they work without installing this package:

- [Merchant Center Feed Monitor & Deduplicated Issue Alert Router](free-templates/01-merchant-center-feed-monitor/)
- [Weekly Technical SEO, Structured Data & Broken Link Audit Pipeline](free-templates/02-weekly-technical-seo-audit/)
- [Domain Trust, TLS/SSL Expiry & Page Change Watchdog](free-templates/03-domain-tls-page-change-watchdog/)

Each folder has a `workflow.json` and a setup README. The templates use a Header Auth credential with your prepaid Van Born Labs key.

## Workflow library

The `workflows/` folder holds ten production-ready n8n workflow templates built with standard HTTP Request nodes. Import any JSON file into n8n, create a Header Auth credential named `Authorization` with value `Bearer vblc_...`, select it on every Van Born Labs request node, replace the sample data, then run it manually. Browse and download them at [vanbornlabs.com/n8n](https://vanbornlabs.com/n8n/).

Stripe MPP credit packs are listed for free by Credits > List Stripe MPP Credit Packs. Buying a pack happens over the Machine Payments Protocol at `POST https://vanbornlabs.com/api/mpp/v1/credits/purchase` (also served on `https://mpp.vanbornlabs.com`) and needs a Stripe payment credential, so the node never starts a purchase by itself.
