// Explicit development-only smoke: creates three synthetic permits.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
assert.ok(base.protocol === "http:" && base.hostname === "127.0.0.1", "Use a loopback development instance");
async function request(path, body) {
  const options = {signal: AbortSignal.timeout(8000), redirect: "error"};
  if (body !== undefined) Object.assign(options, {
    method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body),
  });
  const r = await fetch(new URL(path, base), options);
  return [r.status, await r.json()];
}
async function wait(path, match, ms = 20000) {
  const end = performance.now() + ms;
  let last;
  while (performance.now() < end) {
    const [status, item] = await request(path);
    assert.equal(status, 200);
    if (match(item)) return item;
    last = item;
    await sleep(200);
  }
  assert.fail("Timed out: " + JSON.stringify(last));
}

assert.deepEqual(await request("/api/health"), [200, {status: "ok", mode: "local"}]);
assert.equal((await request("/api/permit", {style: "ceremony", padding: "a".repeat(2200)}))[0], 413);
for (const route of ["issue", "withdraw", "reject"]) {
  const [status, {id}] = await request("/api/permit", {style: "ceremony"});
  assert.equal(status, 202);
  assert.match(id, /^[\da-f-]{36}$/);
  const path = "/api/permit/" + id;
  const waiting = await wait(path, v => v.state === "waiting");
  const desks = waiting.events.filter(e => e.label.startsWith("desk: ")).map(e => e.label).sort();
  assert.deepEqual(desks, ["desk: clock", "desk: manners", "desk: sun"]);
  assert.equal((await request(path + "/action", {action: route === "reject" ? "reject" : "approve"}))[0], 200);
  if (route === "issue") {
    const v = await wait(path, row => row.state === "issued" && row.events.some(e => e.label === "audit batch"));
    assert.ok(v.greeting && v.variant);
    assert.equal(v.events.filter(e => e.label === "preview coalesced").length, 1);
    assert.ok(v.events.some(e => e.label === "print queue" && e.detail === "priority 180"));
    assert.ok(v.events.some(e => e.label === "audit batch" && e.detail === "3 records in one write"));
  } else if (route === "withdraw") {
    await wait(path, v => v.state === "cooling");
    assert.equal((await request(path + "/action", {action: "cancel"}))[0], 200);
    await sleep(7000);
    const [, result] = await request(path);
    assert.equal(result.state, "canceled");
    assert.equal(result.greeting, null);
    assert.ok(!result.events.some(e => e.label === "print queue"));
  } else {
    const result = await wait(path, v => v.state === "rejected");
    assert.equal(result.greeting, null);
  }
  console.log(route + ": passed");
}
