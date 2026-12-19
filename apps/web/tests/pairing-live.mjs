// Use two disposable loopback runtimes with the same test Redis database.
// No real SDP, filenames or credentials. The test intentionally consumes
// short-lived rate-limit windows and must not target an active site.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const urls = process.argv.slice(2);
assert.equal(urls.length, 2, "请提供两个本地测试服务的地址");
for (const u of urls) assert.match(u, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.notEqual(urls[0], urls[1]);
const token = (n = 16) => randomBytes(n).toString("hex");
const offer = randomBytes(500).toString("base64");
const answer = randomBytes(520).toString("base64");
const id = token(32),
  owner = token(),
  other = token();
const request = async (
  n,
  op,
  actor,
  packet,
  extraHeaders = {},
  status = 200,
) => {
  const res = await fetch(urls[n % urls.length] + "/api/device/pair", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-omnikit-client-id": "test_" + token(),
      ...extraHeaders,
    },
    signal: AbortSignal.timeout(12000),
    redirect: "error",
    body: JSON.stringify({ id, op, actor, packet }),
  });
  assert.match(res.headers.get("cache-control") || "", /no-store/);
  const raw = await res.text();
  assert(!raw.includes(id) && !raw.includes(actor));
  if (!res.ok) assert(!raw.includes(offer) && !raw.includes(answer));
  if (status) assert.equal(res.status, status);
  const result = JSON.parse(raw);
  return result.ok ? result.data : result.error.code;
};
const start = performance.now();
try {
  await request(
    0,
    "open",
    owner,
    offer,
    { "sec-fetch-site": "cross-site" },
    403,
  );
  await request(1, "open", owner, offer, { "Content-Type": "text/plain" }, 415);
  await request(0, "open", owner, "x".repeat(25000), {}, 413);
  await request(1, "open", owner, "not-sdp", {}, 400);
  const initial = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      request(i, "open", owner, offer, {}, 0),
    ),
  );
  assert.equal(initial.filter((r) => r.state === "waiting").length, 1);
  assert.equal(initial.filter((r) => r === "NOT_FOUND").length, 7);
  const claimants = Array.from({ length: 64 }, () => token());
  const results = await Promise.all(
    claimants.map((actor, i) => request(i, "join", actor, undefined, {}, 0)),
  );
  const successes = results.filter(
    (r) => r.state === "offer" && r.packet === offer,
  );
  assert.equal(successes.length, 1);
  assert.equal(results.filter((r) => r === "NOT_FOUND").length, 63);
  const winner = claimants[results.findIndex((r) => r.state === "offer")];
  assert.deepEqual(await request(1, "poll", owner), { state: "claimed" });
  await request(0, "poll", winner, undefined, {}, 404);
  await request(0, "answer", other, answer, {}, 404);
  await request(1, "leave", other, undefined, {}, 404);
  assert.deepEqual(await request(1, "answer", winner, answer), {
    state: "ready",
  });
  assert.deepEqual(await request(0, "answer", winner, answer), {
    state: "ready",
  });
  await request(1, "answer", winner, offer, {}, 404);
  assert.deepEqual(await request(0, "poll", owner), {
    state: "answer",
    packet: answer,
  });
  assert.deepEqual(await request(1, "leave", owner), { state: "closed" });
  await request(0, "poll", owner, undefined, {}, 404);
  console.log(
    JSON.stringify({
      servers: urls.length,
      creates: initial.length,
      joinAttempts: results.length,
      winners: successes.length,
      ms: Math.round(performance.now() - start),
    }),
  );
} finally {
  await request(0, "leave", owner, undefined, {}, 0).catch(() => {});
}
