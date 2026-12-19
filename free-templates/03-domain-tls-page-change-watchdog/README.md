# Domain Trust, TLS/SSL Expiry & Page Change Watchdog

Get Slack alerts for certificate expiry, changes in DNS records and edits to public pages. See which condition triggered the alert and whether it needs immediate review.

## Connect and test

1. Import `workflow.json` as a new workflow. Keep it inactive until you have checked the manual output. All 14 nodes are built into n8n.
2. Create a Header Auth credential with header name `Authorization` and value `Bearer vblc_...`. Replace the placeholder with your funded Van Born Labs key. Select that credential on each request to vanbornlabs.com.
3. Open **Monitored pages and monthly budget**. Set one `watches` entry per page. The hostname comes from that page URL. Set `enabled` to false to pause a target. Set `capMicroUsd` in millionths of a dollar. The default is $5.
4. Connect a Slack credential with permission to post, invite its bot to the destination and choose a channel in each Slack node. Use a private test channel first.
5. Run manually with one enabled target. Paid steps can consume credits. Inspect the output and then activate for 06:00 daily UTC. Check two scheduled runs to verify persistence.

## Escalation guide

| Signal | Route |
| --- | --- |
| Fewer than 14 days left, untrusted certificate, missing TLS evidence or blocked posture | Critical |
| At least 14 but fewer than 30 days left | Warning |
| DNS or certificate change, changed page fingerprint or posture requiring review | Warning unless critical |
| Incomplete API evidence | Operational |
| No threshold crossed or drift detected | Quiet |

The first complete run stores sorted DNS records and the page fingerprint. Subsequent requests include the saved hash. Reordering DNS answers alone does not change the local comparison. The provider also tracks DNS and certificate changes by payer and watch key. Key rotation or a new workflow ID can start a new provider baseline. Local comparisons remain scoped to the page URL.

## Credit budget

| POST operation | Input | USD |
| --- | --- | ---: |
| `/api/x402/v1/sec/domain-posture` | domain | 0.010 |
| `/api/x402/v1/watch/dns-ssl-delta` | domain, watch_key | 0.005 |
| `/api/x402/v1/web/diff` | url, previous_sha256 when available | 0.005 |
| Total per domain and page | | 0.020 |

Each daily target costs $0.60 for 30 days or $0.62 for 31 days. Two pages on one domain count as two targets. If an enabled URL is invalid or duplicated, or the batch exceeds the monthly cap, Budget Guard sends the reason to **Format alert payload**. It fails the execution before any API request. Check the execution error for details.

For noisy changes choose a page without rotating timestamps or personalized text. Check the issuing certificate and recent DNS changes before treating an alert as unexpected.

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
