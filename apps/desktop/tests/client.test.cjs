const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, rmSync, readFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createServer } = require("node:http");
const { once } = require("node:events");
const { settingsAt, normalizeSite } = require("../lib/profile.cjs");
const {
  rankingRequest,
  connections,
  publishBody,
} = require("../lib/ranking.cjs");
const {
  safeFields,
  snapshotFields,
  childEnvironment,
} = require("../lib/host.cjs");

test("only a site origin can be saved", () => {
  for (const url of [
    "file:///x",
    "https://test.invalid?key=1",
    "http://test.invalid",
    "https://a:b@host",
    "https://host/page",
    "http://[::1]:8001",
    "javascript:alert(1)",
  ])
    assert.throws(() => normalizeSite(url));
  assert.equal(
    normalizeSite("https://server.invalid/"),
    "https://server.invalid",
  );
  assert.equal(normalizeSite(""), "");
});

test("opt in, target binding, disconnect, separate identities and persistence", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "emimap-desktop-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const profile = settingsAt(dir);
  profile.port(43122);
  const sent = [];
  const remote = connections(
    profile,
    "http://127.0.0.1:43122",
    async (origin, id, action) => {
      sent.push({ origin, id, action });
      return { ok: true, status: 200, body: [] };
    },
  );
  assert.equal(remote.state().url, "");
  assert.equal((await remote.send("", "list")).status, 403);
  assert.equal(sent.length, 0);
  assert.equal((await remote.change("http://127.0.0.1:43122")).ok, false);
  const a = "https://first.invalid",
    b = "https://second.invalid";
  assert.ok((await remote.change(a, true)).ok);
  assert.equal(settingsAt(dir).read().news, true);
  assert.ok((await remote.change(b)).ok);
  assert.equal(remote.state().news, false);
  assert.equal((await remote.send(a, "publish", {})).status, 403);
  assert.equal(sent.length, 2);
  assert.notEqual(sent[0].id, sent[1].id);
  assert.equal(settingsAt(dir).identity(b), sent[1].id);
  assert.equal(settingsAt(dir).read().port, 43122);
  await remote.change("");
  assert.equal((await remote.send(b, "list")).status, 403);
  assert.equal(remote.state().news, false);
  assert.doesNotMatch(
    readFileSync(profile.file, "utf8"),
    /aiKey|password|token/i,
  );
});

test("round trip to a local HTTP service with no ambient credentials and no redirects", async (t) => {
  let seen = 0;
  const server = createServer((req, res) => {
    seen++;
    assert.equal(req.headers["x-omnikit-client-id"], "test-identity");
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers.cookie, undefined);
    if (req.url === "/api/bench/challenge") {
      res.writeHead(302, { Location: "/api/bench/leaderboard" });
      res.end();
      return;
    }
    assert.equal(req.url, "/api/bench/leaderboard");
    res.writeHead(200, { "content-type": "application/json" });
    res.end("[]");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const endpoint = "http://127.0.0.1:" + server.address().port;
  assert.deepEqual(
    (await rankingRequest(endpoint, "test-identity", "list")).body,
    [],
  );
  assert.equal(
    (await rankingRequest(endpoint, "test-identity", "challenge")).ok,
    false,
  );
  assert.throws(() => rankingRequest(endpoint, "test-identity", "/admin"));
  assert.equal(seen, 2);
});

test("the desktop rejects extra hardware and server credentials", () => {
  const item = {
    id: "22a89499-e51d-444c-a68e-afdd11f20ea0",
    logicalCores: 6,
    durationMs: 100,
    proof: 7,
  };
  assert.deepEqual(JSON.parse(publishBody(item)), item);
  assert.throws(() => publishBody({ ...item, serial: "never" }));
  assert.deepEqual(
    safeFields(
      '{"cpu":"processor","name":"no","serial":"no","dns":"no","gpu":"a\\u0000b"}',
    ),
    { cpu: "processor" },
  );
  assert.throws(() => safeFields("[]"));
  assert.deepEqual(
    snapshotFields(
      JSON.stringify({
        cpu: "Sample",
        threads: "2",
        serial: "NEVER",
        _nativeFields: ["threads", "threads", "serial", "os", "ip"],
        _compatibility: true,
      }),
    ),
    {
      info: { cpu: "Sample", threads: "2" },
      nativeFields: ["threads"],
      compatibility: true,
    },
  );
  process.env.OPENAI_API_KEY = "sample";
  process.env.ADMIN_PASSWORD = "password";
  const env = childEnvironment({ file: "desktop.json" }, "home", "test", 4555);
  assert.equal(env.ADMIN_PASSWORD, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.equal(env.NODE_OPTIONS, undefined);
  assert.equal(env.HOSTNAME, "127.0.0.1");
  assert.equal(env.EMIMAP_DESKTOP, "1");
});
