// Playwright test fixture only. WebKit requires real HTTPS for Secure cookies,
// including on loopback. Keep certificate trust and traffic inside one context.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

async function certificate(parent) {
  const dir = await mkdtemp(path.join(parent, "emimap-https-"));
  try {
    await promisify(execFile)(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=127.0.0.1",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        "key.pem",
        "-out",
        "cert.pem",
      ],
      { cwd: dir, timeout: 30000, windowsHide: true },
    );
    return {
      key: await readFile(path.join(dir, "key.pem")),
      cert: await readFile(path.join(dir, "cert.pem")),
    };
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function createLoopbackHttps(
  upstream,
  { tmpRoot = tmpdir() } = {},
) {
  const target = new URL(upstream);
  if (
    target.protocol !== "http:" ||
    target.hostname !== "127.0.0.1" ||
    !Number(target.port) ||
    target.username ||
    target.password ||
    target.pathname !== "/" ||
    target.search ||
    target.hash
  )
    throw Error("Expected http://127.0.0.1:<port>");

  let origin;
  const proxy = createServer(await certificate(tmpRoot), (req, res) => {
    if (
      "https://" + req.headers.host !== origin ||
      !req.url?.startsWith("/") ||
      req.url.startsWith("//")
    ) {
      res.writeHead(400).end();
      return;
    }
    const fail = () => {
      if (!res.headersSent) res.writeHead(502).end();
      else res.destroy();
    };
    const hop = request(
      {
        hostname: "127.0.0.1",
        port: Number(target.port),
        path: req.url,
        method: req.method,
        agent: false,
        headers: {
          ...req.headers,
          "x-forwarded-host": req.headers.host,
          "x-forwarded-proto": "https",
        },
      },
      (reply) => {
        const redirect = reply.headers.location;
        if (redirect) {
          const link =
            URL.canParse(redirect, origin) && new URL(redirect, origin);
          if (!link || link.origin !== origin) {
            reply.destroy();
            fail();
            return;
          }
        }
        reply.on("error", fail);
        res.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(res);
      },
    );
    hop.on("error", fail);
    req.on("error", () => hop.destroy());
    res.on("close", () => {
      if (!res.writableFinished) hop.destroy();
    });
    req.pipe(hop);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  origin = "https://127.0.0.1:" + proxy.address().port;
  return {
    origin,
    async newContext(browser, options = {}) {
      const context = await browser.newContext({
        ...options,
        baseURL: origin,
        serviceWorkers: "block",
        ignoreHTTPSErrors: true,
      });
      try {
        await context.route(/^https?:\/\//, (route) =>
          new URL(route.request().url()).origin === origin
            ? route.fallback()
            : route.abort("blockedbyclient"),
        );
        await context.routeWebSocket(/.*/, (socket) => socket.close());
        return context;
      } catch (error) {
        await context.close();
        throw error;
      }
    },
    async close() {
      if (!proxy.listening) return;
      const closed = once(proxy, "close");
      proxy.close();
      proxy.closeAllConnections();
      await closed;
    },
  };
}
