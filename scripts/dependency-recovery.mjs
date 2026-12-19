#!/usr/bin/env node
// Use only disposable, local test services. This does not stop either service
// or change their settings. Only connections established here pass through
// the fault-injection proxies. EMIMAP performs its normal DB initialization.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, connect } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const directory = resolve(process.argv[2] || "out/runtime");
const host = "127.0.0.1";
const parse = (input, protocols) => {
  assert(
    input,
    "请指定两个独立测试库的 EMIMAP_STRESS_DATABASE_URL 和 EMIMAP_STRESS_REDIS_URL",
  );
  const u = new URL(input);
  assert(
    protocols.includes(u.protocol) &&
      u.hostname === host &&
      u.port &&
      !u.hash &&
      !u.search,
    "仅支持带显式端口且无连接参数的 127.0.0.1 测试库",
  );
  return u;
};
const dbUrl = parse(process.env.EMIMAP_STRESS_DATABASE_URL, [
  "postgresql:",
  "postgres:",
]);
const redisUrl = parse(process.env.EMIMAP_STRESS_REDIS_URL, ["redis:"]);

async function gateway(target) {
  const sessions = new Set();
  let mode = "online";
  const srv = createServer((front) => {
    if (mode === "down") {
      front.destroy();
      return;
    }
    const upstream = connect(Number(target.port), host);
    const pair = { front, upstream };
    sessions.add(pair);
    const close = () => {
      if (!sessions.delete(pair)) return;
      front.destroy();
      upstream.destroy();
    };
    for (const socket of [front, upstream]) {
      socket.on("error", close);
      socket.on("close", close);
    }
    front.pipe(upstream).pipe(front);
    if (mode === "paused") upstream.pause();
  });
  srv.listen(0, host);
  await once(srv, "listening");
  const url = new URL(target);
  url.port = String(srv.address().port);
  function change(next) {
    mode = next;
    for (const { front, upstream } of sessions) {
      if (next === "down") {
        front.destroy();
        upstream.destroy();
      } else if (next === "paused") upstream.pause();
      else upstream.resume();
    }
  }
  return {
    url: url.href,
    change,
    close() {
      change("down");
      srv.close();
    },
  };
}

const pg = await gateway(dbUrl);
const redis = await gateway(redisUrl);
pg.change("down");
const temp = createServer().listen(0, host);
await once(temp, "listening");
const port = String(temp.address().port);
temp.close();
await once(temp, "close");
const child = spawn(process.execPath, [resolve(directory, "start.cjs")], {
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    SystemRoot: process.env.SystemRoot,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    PUBLIC_DATA_OFFLINE: "1",
    EMIMAP_BIND: host,
    PORT: port,
    DATABASE_URL: pg.url,
    REDIS_URL: redis.url,
    NEWS_AUTO_REFRESH: "0",
  },
  stdio: ["ignore", "ignore", "pipe"],
});
const end = once(child, "exit");
const stop = () => child.kill("SIGTERM");
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
let serverLog = "";
child.stderr.on(
  "data",
  (chunk) => (serverLog = (serverLog + chunk).slice(-8000)),
);
const stats = {};
async function request(path, body) {
  const start = performance.now();
  const r = await fetch("http://" + host + ":" + port + path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(18000),
  });
  const text = await r.text();
  assert.doesNotMatch(
    text,
    /postgres(?:ql)?:\/\/|redis:\/\/|ECONNREFUSED|Connection terminated unexpectedly|MaxRetriesPerRequestError|query read timeout/i,
  );
  return { status: r.status, ms: Math.round(performance.now() - start), text };
}
async function health(expected) {
  const r = await request("/api/health");
  const up = r.status === 200;
  assert.equal(r.status, expected);
  assert.deepEqual(JSON.parse(r.text), {
    ok: up,
    data: { status: up ? "healthy" : "degraded" },
  });
  return r.ms;
}
async function eventually(label, expected) {
  const t = Date.now();
  let last;
  do {
    try {
      await health(expected);
      stats[label] = Date.now() - t;
      return;
    } catch (err) {
      last = err;
    }
    assert.equal(child.exitCode, null, "服务在故障测试中退出");
    await delay(250);
  } while (Date.now() - t < 18000);
  throw last;
}
const hub = "/api/hub/sites";
const search = "/api/discover/search";
const input = { category: "docs", query: "Docker 官方文档" };
const html = "/hub";
try {
  await eventually("coldDatabaseDown", 503);
  assert.equal((await request(hub)).status, 503);
  const fallback = await request(html);
  assert.equal(fallback.status, 200);
  assert.match(fallback.text, /数据库暂时不可用/);
  pg.change("online");
  await eventually("coldRecovery", 200);
  assert.equal((await request(hub)).status, 200);
  assert.equal((await request(search, input)).status, 200);

  for (const [name, service] of [
    ["redis", redis],
    ["postgres", pg],
  ]) {
    service.change("down");
    await eventually(name + "Down", 503);
    const expectedPath = name === "redis" ? search : hub;
    const response = await request(
      expectedPath,
      name === "redis" ? input : undefined,
    );
    assert.equal(response.status, 503);
    assert.equal(JSON.parse(response.text).ok, false);
    service.change("online");
    await eventually(name + "Recovery", 200);
    assert.equal(
      (await request(expectedPath, name === "redis" ? input : undefined))
        .status,
      200,
    );

    service.change("paused");
    const measured = await Promise.all(
      Array.from({ length: 16 }, () => health(503)),
    );
    stats[name + "SilentMax"] = Math.max(...measured);
    service.change("online");
    await eventually(name + "Resume", 200);
  }
  assert.equal((await request(hub)).status, 200);
  assert.equal((await request(search, input)).status, 200);
  assert.equal(child.exitCode, null);
  assert.doesNotMatch(
    serverLog,
    /postgres(?:ql)?:\/\/|redis:\/\/|unhandled(?:Rejection|Promise)/i,
  );
  console.log(JSON.stringify({ milliseconds: stats }));
  for (const name of ["redis", "postgres"]) {
    assert(stats[name + "SilentMax"] < 8000, "健康探针未在容器 8 秒时限内响应");
  }
} finally {
  stop();
  pg.close();
  redis.close();
  const grace = setTimeout(() => child.kill("SIGKILL"), 5000);
  await end;
  clearTimeout(grace);
}
