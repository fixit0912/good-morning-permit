# Good Morning Permit

A ridiculous public-office workflow for saying **good morning**. It requests a permit, sends the same draft to three fictional desks, waits for a visitor's explicit approval, and issues a greeting unless you withdraw it during the cooling-off window. The journal shows what actually ran; it is not a CSS replay.

## Run locally

Node.js 22 or newer. In one terminal run the official Inngest Dev Server using `npx inngest-cli dev -u http://localhost:3000/api/inngest`. In another, use `npm ci` (or `npm install` if the lockfile is not present), then `npm run dev`. Open http://localhost:3000. The two A/B candidates are deterministic templates; no model key or billing starts. The local run displays our rubric; Inngest Cloud scoring is only invoked when configured as cloud. Run `npm test` for the deterministic rubric tests.

On a fresh local instance, run `node scripts/smoke.mjs` for a real Dev Server check of approval and issuance, withdrawal during cooling, and rejection. It creates three synthetic cases and refuses non-loopback targets.

## The twelve primitives

| Primitive | Intentional behavior |
| --- | --- |
| Durable steps | Checkpoint intake and the issue operation |
| Fail fast | Unknown styles or missing permits are nonretryable |
| Invoke | Invoke a desk function and wait for its result |
| Wait for event | Human approval or rejection, with durable decision fallback |
| Sleep & cancel | Six-second cooling period with withdrawal; canceled application can never issue |
| Concurrency keys | One executing parent step per permit, independent of the three desk runs |
| Throttling | Limit print-queue workload to six starts per minute |
| Debounce | Three synthetic preview changes collapse to the last received by the debounce window |
| Fan-out | Clock, sun, and manners inspections run as separate invocations |
| Priority | Ceremonial permits receive higher priority in the print queue |
| Batching | Three audit events aggregate into one journal entry |
| Agent Evals | Native template A/B with a fixed rubric; Cloud scores once when Cloud credentials are configured |

The concurrency and priority configuration is separated from the audit batch because Inngest does not combine priority with batching on a single function.

## Deployment checklist

Deploy to a single Node instance with persistent local storage for SQLite, set `PERMIT_DB` to the disk path, configure `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` as secrets, and sync the official `/api/inngest` endpoint. Do not expose the Inngest Dev Server. Use only synthetic input; no forms for private data, no email side effects, no paid model fallback. Public demo starts cap at 60 per rolling 24 hours, on a single shared instance. The demo's opaque case ID is a capability; don't put private data into it. Read both deployed page and a full approval/withdrawal case before submitting. Check priority behavior separately under contention and inspect native cloud score receipt.

`render.yaml` is a separate, opt-in Free web-service profile for a short-lived demo. On that profile, the SQLite journal and local request cap reset when the instance restarts; use only a dedicated Inngest Free workspace with a hard execution cap and no paid overage. Keep the browser demo and workspaces isolated from existing applications.

Prototype as of Dec 9: no public demo or contest submission. Native Cloud scores and prize eligibility are not verified. AI assistance was used for this prototype.


### Verified in the development environment
- The page and Inngest serve handler respond; three deterministic scoring tests pass.
- With Dev Server v1.53.0 and SDK v4.8.0, three synthetic cases verified local approval and issuance, cancellation during cooling without a greeting, and rejection. Each case completed all three desk invocations. The issued case recorded the preview, print queue, and one batch of three audit entries.
- A synthetic invalid internal event produced a nonretryable failure on its first attempt. Three staggered preview events produced one actual run with the third payload. Import order of simultaneous events is not assumed.
- In a pinned local A/B (eight ordinary print jobs followed one second later by a ceremonial job), direct numeric-field priority left the ceremonial job ninth; an integer-literal priority expression put it seventh, ahead of two older queued jobs. Already running work was not preempted. The live demo still needs the separate Cloud check.
- Inngest callbacks use a separate 4 MB JSON limit. The public permit endpoint retains its 2 KB limit and correctly returns HTTP 413 for oversized input. The local rubric is not proof of a score recorded in Inngest Cloud.
