# Van Born Labs n8n workflow library

Ten production-ready n8n workflows built with standard n8n nodes. In n8n choose **Import from File** (or drag the JSON onto the canvas). Every workflow is imported inactive.

| File | Workflow | Van Born Labs endpoints | Price per successful call |
| --- | --- | --- | ---: |
| 01-pharmacy-nadac-invoice-variance-auditor.json | Pharmaceutical NADAC Invoice Variance Auditor | procurement/us-nadac-invoice-variance | $0.15 |
| 02-federal-sba-bid-size-triage.json | Federal SBA Bid Size Triage | procurement/us-sba-size-triage | $0.12 |
| 03-contract-cpi-escalation-monitor.json | Contract CPI Escalation Monitor | contracts/us-cpi-escalation-audit | $0.05 |
| 04-uk-hmrc-customs-fx-reconciler.json | UK HMRC Customs FX Reconciler | customs/uk-hmrc-fx-reconcile | $0.08 |
| 05-us-treasury-bill-allocation-tracker.json | US Treasury Bill Allocation Tracker | treasury/us-bill-allocation-reconcile | $0.09 |
| 06-ai-agent-credit-topup-planner.json | Automated AI Agent x402/MPP Credit Top-Up Planner | credits/balance, MPP packs, MPP health | Free |
| 07-multi-endpoint-compliance-triage.json | Multi-Endpoint Compliance Triage | logistics/us-carrier-vet, kyb/us/nonprofit-ein-verify | $0.01 + $0.005 |
| 08-fmcsa-carrier-vetting-monitor.json | FMCSA Carrier Vetting Monitor | logistics/us-carrier-vet | $0.01 |
| 09-nonprofit-ein-donation-verification.json | Nonprofit EIN Donation Verification | kyb/us/nonprofit-ein-verify | $0.005 |
| 10-medication-shortage-watch.json | Medication Shortage Watch for Pharmacies | health/medication-shortage-watch | $0.01 |

## Setup

1. Create a **Header Auth** credential named `Authorization` with the value `Bearer vblc_...`. Get a prepaid key at https://vanbornlabs.com/credits/ or buy a Stripe MPP credit pack.
2. Select that credential on every Van Born Labs request node. Never paste keys into nodes or pinned data.
3. Edit the **Input data** node and replace the sample data.
4. Run manually, inspect the **Attention summary** and **Clean summary** outputs, then activate a schedule if the workflow has one.

Optional: install the community node with `npm i n8n-nodes-vanbornlabs` for first-class operations inside n8n.

Showcase and downloads: https://vanbornlabs.com/n8n/
