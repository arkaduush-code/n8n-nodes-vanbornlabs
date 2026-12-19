# Merchant Center Feed Monitor & Deduplicated Issue Alert Router

Send merchandising teams a Slack digest when a product develops a new feed issue. Route failed checks separately so a temporary outage cannot erase the list of open issues.

## How it works

Run daily or on demand. The workflow checks enabled feeds in sequence, normalizes product IDs and issue codes, and records delivered issues after Slack confirms the message. A resolved issue can alert again if it returns.

Each successful feed check costs $0.03. Checking 30 feeds daily for 30 days costs $27. The budget gate accounts for the number of days in the current month.

## Requirements

Import the 14-node JSON in n8n Cloud or a self-hosted workspace. Connect a funded Van Born Labs Header Auth credential and a Slack bot. Set your approved public HTTPS targets and monthly cap, then test in a private channel. The workflow is free. API usage is billed separately. No community node is required.
