// A dropped load is asked again before anyone is told; a change is not (src/api.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANGE_UNANSWERED, LOAD_RETRY_MS, UNREACHABLE, requestJson } from "../src/api.js";
import { reconnectDelay } from "../src/reconnect.js";
import { pageRetryDelay } from "../src/reader.js";

const dropped = () => { throw new TypeError("Load failed"); };
const html = (status) => () => new Response("<html>nginx</html>", { status });
const json = (status, body) => () => new Response(JSON.stringify(body), { status });

/** A fetch that gives `answers` in turn (the last one for good), and what was waited between. */
function server(...answers) {
  const waits = [];
  let asked = 0;
  return {
    waits, asked: () => asked,
    options: {
      fetchImpl: async () => answers[Math.min(asked++, answers.length - 1)](),
      wait: async (ms) => { waits.push(ms); },
    },
  };
}

test("a dropped load is asked again, and nobody hears of it", async () => {
  const flaky = server(dropped, dropped, json(200, { ok: 1 }));
  const { payload } = await requestJson("/x", undefined, flaky.options);
  assert.deepEqual(payload, { ok: 1 });
  assert.deepEqual(flaky.waits, LOAD_RETRY_MS.slice(0, 2));
});

test("a load that never gets through says so in words, not Safari's", async () => {
  const gone = server(dropped);
  await assert.rejects(requestJson("/x", undefined, gone.options),
    (error) => error.network === true && error.status === undefined && error.message === UNREACHABLE);
  assert.equal(gone.asked(), LOAD_RETRY_MS.length + 1);
});

test("a change is sent once, and says it may have been saved", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const gone = server(dropped);
    await assert.rejects(requestJson("/x", { method }, gone.options),
      (error) => error.network === true && error.message === CHANGE_UNANSWERED);
    assert.equal(gone.asked(), 1, method);
  }
});

test("the proxy's own gateway page is no answer; Flipparr's error is one", async () => {
  const restarting = server(html(502), json(200, { ok: 1 }));
  assert.deepEqual((await requestJson("/x", undefined, restarting.options)).payload, { ok: 1 });
  const provider = server(json(502, { error: "Metron did not answer" }));
  const { response, payload } = await requestJson("/x", undefined, provider.options);
  assert.equal(response.status, 502);
  assert.equal(payload.error, "Metron did not answer");
  assert.equal(provider.asked(), 1, "a provider is not asked again on its behalf");
});

test("not-modified has no body, a refusal need not be JSON, and a page that is not Flipparr's is refused", async () => {
  const same = await requestJson("/x", undefined, server(() => new Response(null, { status: 304 })).options);
  assert.equal(same.response.status, 304);
  assert.equal((await requestJson("/x", undefined, server(html(403)).options)).response.status, 403);
  await assert.rejects(requestJson("/x", undefined, server(html(200)).options), /could not be read/);
});

test("a request called off is not asked again", async () => {
  const off = server(() => { throw Object.assign(new Error("off"), { name: "AbortError" }); });
  await assert.rejects(requestJson("/x", undefined, off.options), { name: "AbortError" });
  assert.equal(off.asked(), 1);
});

test("reconnecting slows to half a minute and never stops", () => {
  assert.equal(reconnectDelay(0), 2000);
  assert.equal(reconnectDelay(100), 30000);
});

test("a comic page is asked for three more times, then given up", () => {
  assert.deepEqual([1, 2, 3, 4].map(pageRetryDelay), [1000, 2000, 4000, null]);
});
