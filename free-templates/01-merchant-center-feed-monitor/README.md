# Merchant Center Feed Monitor & Deduplicated Issue Alert Router

Send merchandising teams a Slack digest when a product develops a new feed issue. Route failed checks separately so a temporary outage cannot erase the list of open issues.

## Connect and test

1. Import `workflow.json` as a new workflow. Keep it inactive until you have checked the manual output. All 14 nodes are built into n8n.
2. Create a Header Auth credential with header name `Authorization` and value `Bearer vblc_...`. Replace the placeholder with your funded Van Born Labs key. Select that credential on each request to vanbornlabs.com.
3. Open **Config & Monthly Budget Cap**. Replace the sample in `feeds` with one entry per public CSV, TSV or XML feed. Set `enabled` to false to pause a feed. Configure both Slack nodes, one for delivery and one for failed requests. Set `capMicroUsd` in millionths of a dollar. The default is $5.
4. Connect a Slack credential with permission to post, invite its bot to the destination and choose a channel in each Slack node. Use a private test channel first.
5. Run manually with one enabled target. Paid steps can consume credits. Inspect the output and then activate for 07:00 daily UTC. Check two scheduled runs to verify persistence.

## What counts as new

The workflow checks one feed at a time with `POST /api/x402/v1/merchant-feed/check`. Only `feed_url` is sent. It reads each product's remaining issues after the provider's analysis. The key combines feed URL, trimmed case-sensitive product ID, issue code, field and severity. A missing ID falls back to the row number, so reordering anonymous products can retrigger an alert.

A complete scan retires resolved issues. A recurrence alerts again. A Slack confirmation records the IDs shown in the digest. Overflow remains eligible on the next scan. A failed request takes the operations route. An empty, truncated, skipped or inconsistent product list produces an incomplete-check warning. Neither path clears earlier issue history.

## Budget example

Each successful check costs $0.03. Thirty enabled feeds cost $0.90 per daily run, $27.00 over 30 days and $27.90 over 31 days. Use `27900000` to cover a 31-day month with 30 feeds. If an enabled URL is invalid or duplicated, or the batch exceeds the monthly cap, Budget Guard sends the reason to **Digest formatter**. It fails the execution before any API request. Check the execution error for details.

## Quick checks

- If no issue message appears, inspect the new-issue IF output. Unchanged and clean checks return to the loop.
- For an incomplete alert, compare summary counts to product rows and check feed size and format. Keep feeds small enough for complete results and compact static data.

## Operating limits

The gate uses the larger of a full UTC calendar month at the configured cadence and this month's saved reservations plus the next run. Keep the schedule and the weekday in the Code node aligned. The gate reserves a complete batch, even if some checks fail. It cannot see other workflows or enforce a billing limit at the provider. Manual tests and failed executions can spend credits without persisting a reservation. Avoid overlapping runs.

Each paid request has an execution-specific idempotency header. A new run can incur a new charge. Paid retries are off. On a 402 check the key and balance. For a 429 wait before rerunning. If Slack fails, check bot membership and permissions. Keep the same workflow for continuity. n8n saves workflow static data on successful production executions.

## Outbound network controls

Only configure public HTTPS destinations you control. Use the final URL. HTTP Request nodes disable redirects, and the templates never attach the credit credential to a page request. Keep URLs free of credentials, ports, query strings and fragments. Review execution retention since failed runs can contain page or feed data.

DNS controls belong to the runtime. n8n v1 workflow JSON cannot supply a socket lookup callback. Require a protected egress path that resolves each destination once, rejects mixed or nonpublic answers and pins the approved IP. Confirm equivalent controls with your managed host. Restrict egress to approved destinations and block access to internal services and cloud metadata.

<details>
<summary>Self-hosted Node.js 20+ example for a dedicated direct HTTPS worker</summary>

Save the following as `egress-guard.mjs` and preload it on each dedicated worker with `NODE_OPTIONS=--import=/absolute/path/egress-guard.mjs`. It applies to the worker's standard Node HTTPS agents process-wide. Use an equivalent policy at the network boundary for a proxy, custom transport or managed runtime. Keep TLS verification enabled.

```js
import { lookup } from 'node:dns';
import { Agent } from 'node:https';
import { BlockList, isIP } from 'node:net';

const blocked = new BlockList();
for (const range of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8',
  '169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24',
  '192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24',
  '224.0.0.0/3','168.63.129.16/32','2001::/23','2001:db8::/32','2002::/16','3fff::/20']) {
  const [network, bits] = range.split('/');
  blocked.addSubnet(network, Number(bits), isIP(network) === 4 ? 'ipv4' : 'ipv6');
}
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
function approved({address, family}) {
  if (isIP(address) !== family) return false;
  if (family === 4) return !blocked.check(address, 'ipv4');
  return family === 6 && globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}
function pinned(host, options, done) {
  lookup(host, {all:true, verbatim:true}, (error, records) => {
    if (error || !records.length || !records.every(approved)) return done(new Error('DNS denied'));
    const one = records.find(r => !options.family || r.family === options.family);
    if (!one) return done(new Error('Address family unavailable'));
    if (options.all === true) return done(null, [one]);
    done(null, one.address, one.family);
  });
}
const connect = Agent.prototype.createConnection;
Agent.prototype.createConnection = function guardedConnection(options, callback) {
  if (!options.host || isIP(options.host) || options.socket || options.socketPath)
    throw new Error('HTTPS hostname required');
  return connect.call(this, {...options, lookup:pinned, rejectUnauthorized:true}, callback);
};
```
</details>
