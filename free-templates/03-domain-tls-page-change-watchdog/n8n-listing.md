# Domain Trust, TLS/SSL Expiry & Page Change Watchdog

Get Slack alerts for certificate expiry, changes in DNS records and edits to public pages. See which condition triggered the alert and whether it needs immediate review.

## How it works

The daily loop checks domain trust, DNS and TLS changes, and a page fingerprint. Fewer than 14 days remaining is critical. From 14 to under 30 days is a warning. A first successful check creates the local baseline.

Each domain and page pair costs $0.020 per run, or $0.60 for 30 days of daily checks.

## Requirements

Import the 14-node JSON in n8n Cloud or a self-hosted workspace. Connect a funded Van Born Labs Header Auth credential and a Slack bot. Set your approved public HTTPS targets and monthly cap, then test in a private channel. The workflow is free. API usage is billed separately. No community node is required.
