import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { request } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createLoopbackHttps } from "./loopback-https.mjs";

test("HTTPS fixture refuses remote targets, credentials and path prefixes", async () => {
  for (const target of [
    "http://example.invalid:3000",
    "https://127.0.0.1:3000",
    "http://127.0.0.1:3000/path",
    "http://user@127.0.0.1:3000",
    "http://127.0.0.1:3000/?query",
    "http://0.0.0.0:3000",
  ])
    await assert.rejects(createLoopbackHttps(target), /Expected http/);
});

test("HTTPS fixture keeps cookies, redirects and browser trust on one loopback origin", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "test-loopback-https-"));
  const http = createServer((req, res) => {
    if (req.url === "/redirect") {
      res.writeHead(302, { Location: "https://example.invalid/" }).end();
      return;
    }
    res.setHeader("Set-Cookie", "local=ok; Path=/; Secure; HttpOnly");
    res.end(req.headers["x-forwarded-proto"] + " " + req.headers.host);
  });
  let tls;
  try {
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    tls = await createLoopbackHttps("http://127.0.0.1:" + http.address().port, {
      tmpRoot: root,
    });
    assert.deepEqual(await readdir(root), []);
    const { host, port } = new URL(tls.origin);
    const send = (path, override = host) =>
      new Promise((resolve, reject) => {
        const req = request(
          {
            hostname: "127.0.0.1",
            port,
            path,
            headers: { Host: override },
            rejectUnauthorized: false,
            agent: false,
          },
          (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                cookies: res.headers["set-cookie"],
                body: Buffer.concat(chunks).toString(),
              }),
            );
          },
        );
        req.on("error", reject);
        req.end();
      });
    assert.deepEqual(await send("/"), {
      status: 200,
      cookies: ["local=ok; Path=/; Secure; HttpOnly"],
      body: "https " + host,
    });
    assert.equal((await send("/", "example.invalid")).status, 400);
    assert.equal((await send("/redirect")).status, 502);
    let handler;
    await tls.newContext(
      {
        async newContext(options) {
          assert.equal(options.baseURL, tls.origin);
          assert.equal(options.serviceWorkers, "block");
          return {
            route(pattern, fn) {
              handler = fn;
            },
            routeWebSocket() {},
          };
        },
      },
      { baseURL: "https://example.invalid" },
    );
    const allowed = (url) =>
      handler({
        request: () => ({ url: () => url }),
        fallback: () => true,
        abort: () => false,
      });
    assert.equal(await allowed(tls.origin + "/admin"), true);
    assert.equal(await allowed("https://example.invalid/"), false);
    assert.equal(await allowed("http://" + host + "/"), false);
  } finally {
    await tls?.close();
    http.closeAllConnections();
    http.close();
    await rm(root, { recursive: true, force: true });
  }
});
