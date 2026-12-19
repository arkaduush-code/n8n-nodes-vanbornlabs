# Weekly Technical SEO, Structured Data & Broken Link Audit Pipeline

Catch week-over-week SEO regressions across a client list. A Slack digest shows the score change, broken links and the component that needs attention.

## Connect and test

1. Import `workflow.json` as a new workflow. Keep it inactive until you have checked the manual output. All 14 nodes are built into n8n.
2. Create a Header Auth credential with header name `Authorization` and value `Bearer vblc_...`. Replace the placeholder with your funded Van Born Labs key. Select that credential on each request to vanbornlabs.com.
3. Open **Client URLs and monthly budget guard**. Replace `sites` entries with the final public page URLs. Keep Read public HTML unauthenticated. Confirm you can share the public source with the structured data service. Set `capMicroUsd` in millionths of a dollar. The default is $5.
4. Connect a Slack credential with permission to post, invite its bot to the destination and choose a channel in each Slack node. Use a private test channel first.
5. Run manually with one enabled target. Paid steps can consume credits. Inspect the output and then activate for 08:00 each Monday UTC. Check two scheduled runs to verify persistence.

## What gets checked

Read public HTML retrieves the original page once, without executing JavaScript. Use a page that returns HTTP 200 with markup of at most 1,000,000 bytes. The structured data call takes the HTML itself. The other three checks receive the page URL.

| POST operation | Input | USD |
| --- | --- | ---: |
| `/api/x402/v1/seo/audit` | url | 0.050 |
| `/api/x402/v1/web/structured-data` | html | 0.005 |
| `/api/x402/v1/web/broken-links` | url, max_links set to 50 | 0.020 |
| `/api/x402/v1/web/security-headers` | url | 0.010 |
| Total per site | | 0.085 |

Four Monday runs cost $0.340 per site. Five cost $0.425. A projected overrun stops in the configuration node.

## Read the digest

The rounded score weights SEO at 50%, schema completeness at 20%, headers at 15% and link health at 15%. Each broken link subtracts 20 link-health points down to zero. An unscored schema counts as zero. The delta uses the previous UTC Monday-based week. A missing week has no delta.

- Critical means below 60, a drop of at least 10 or at least five broken links.
- Warning means below 80, a drop of at least five, a broken link, a JSON-LD error or zero schema completeness.
- Healthy results update the baseline quietly. Operational failures alert without replacing a score.

For incomplete results check the canonical URL, HTTP status, page size and source HTML. A page with client-side markup may have a low completeness score even if the browser displays content.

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
