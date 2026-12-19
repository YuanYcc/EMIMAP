// A bounded local-only run. Uses an empty in-memory DB unless an isolated fixture is selected.
// Usage: node scripts/stress.mjs out/runtime [requests=600] [concurrency=16] [mixed|brief|diverse]
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const [directory = "out/runtime", n = "600", c = "16", scenario = "mixed"] =
  process.argv.slice(2);
const total = Number(n),
  parallel = Number(c);
assert(Number.isInteger(total) && total > 0 && total <= 10000);
assert(Number.isInteger(parallel) && parallel > 0 && parallel <= 64);
assert(["mixed", "brief", "diverse"].includes(scenario));
const database = process.env.EMIMAP_STRESS_DATABASE_URL || "memory://";
const redis = process.env.EMIMAP_STRESS_REDIS_URL || "";
for (const [raw, protocols] of [
  [database, ["postgres:", "postgresql:"]],
  [redis, ["redis:"]],
]) {
  if (!raw || raw === "memory://") continue;
  const target = new URL(raw);
  assert(
    protocols.includes(target.protocol) &&
      !target.search &&
      !target.hash &&
      ["127.0.0.1", "[::1]"].includes(target.hostname),
    "只允许无额外连接参数的回环测试库",
  );
}
const socket = createServer().listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
socket.close();
await once(socket, "close");
const base = "http://127.0.0.1:" + port;
const child = spawn(process.execPath, [resolve(directory, "start.cjs")], {
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    SystemRoot: process.env.SystemRoot,
    PORT: String(port),
    DATABASE_URL: database,
    REDIS_URL: redis,
    PUBLIC_DATA_OFFLINE: "1",
    NEWS_AUTO_REFRESH: "0",
    NEXT_TELEMETRY_DISABLED: "1",
    EMIMAP_BIND: "127.0.0.1",
  },
  stdio: ["ignore", "ignore", "inherit"],
});
const end = once(child, "exit");
const stop = () => child.kill("SIGTERM");
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
const regions = [
  ["CN", "US", "JP"],
  ["DE", "FR", "GB"],
  ["BR", "IN", "ZA"],
  ["AU", "NZ"],
  ["US", "CA"],
];
// 组合数远超缓存槽位。每轮都用相同的选区和顺序，避免把命中重复请求的吞吐当作冷查询性能。
const countries =
  "US CN JP BR IN DE GB FR AU ZA UA RU CA KR NZ MX ES IT AR PL TR IL EG TH PK NG ID PH VN SG SE IR SA KE BD CH NO FI CL CO".split(
    " ",
  );
function diverseSelection(i) {
  let seed = ((i + 1) * 2654435761) >>> 0;
  const choices = [...countries];
  const selection = [];
  for (let n = 0; n < 3 + (i % 3); n++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const index = Math.floor((seed / 4294967296) * choices.length);
    selection.push(choices.splice(index, 1)[0]);
  }
  return selection;
}
const paths = {
  health: "/api/health",
  hub: "/api/hub/sites?favorites=true",
  search: "/api/geo/search?q=Tokyo",
  reverse: "/api/geo/reverse?local=1&lat=51.5074&lon=-0.1278",
  brief: "/api/news/brief",
};
const tests = scenario === "mixed" ? Object.keys(paths) : ["brief"];
const errors = {},
  results = new Map();
const checked = [];
const run = randomUUID();
let requests = 0,
  peakKiB = 0,
  measuredArticles = 0;
async function sample(i, record) {
  const test = tests[i % tests.length];
  const selected =
    record && scenario === "diverse"
      ? diverseSelection(i)
      : regions[Math.floor(i / tests.length) % regions.length];
  const t = performance.now();
  try {
    const body =
      test === "brief"
        ? JSON.stringify({ range: 90, regions: selected, useAI: false })
        : undefined;
    const res = await fetch(base + paths[test], {
      method: body ? "POST" : "GET",
      body,
      headers: {
        "x-omnikit-client-id":
          (record ? "load_" : "warm_") + run + "_" + Math.floor(i / 16),
        "content-type": "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    const packet = await res.json();
    if (!res.ok || !packet.ok) throw new Error("http_" + res.status);
    if (test === "brief") {
      const data = packet.data;
      if (
        data.regions.join() !== selected.join() ||
        data.range !== 90 ||
        data.ai.used ||
        data.articles.length > data.candidates ||
        new Set(data.articles.map((a) => a.url)).size !==
          data.articles.length ||
        data.articles.length > 10 ||
        data.articles.some((a) => !a.regions.some((s) => selected.includes(s)))
      )
        throw new Error("brief");
      if (record) {
        measuredArticles += data.articles.length;
        checked[i] = [
          selected,
          data.candidates,
          data.articles.map((a) => a.id),
        ];
      }
    }
    if (test === "hub" && packet.data.items.length)
      throw new Error("unexpected_favorite");
    if (test === "reverse" && packet.data.countryCode !== "GB")
      throw new Error("coordinates");
    if (test === "search" && !JSON.stringify(packet.data).includes("东京"))
      throw new Error("gazetteer");
    if (record) {
      if (!results.has(test)) results.set(test, []);
      results.get(test).push(performance.now() - t);
    }
  } catch (e) {
    const key = (record ? "run_" : "warmup_") + e.message;
    errors[key] = (errors[key] ?? 0) + 1;
  }
}
async function memory() {
  if (process.platform !== "linux") return;
  const info = await readFile("/proc/" + child.pid + "/status", "utf8").catch(
    () => "",
  );
  peakKiB = Math.max(peakKiB, Number(info.match(/VmHWM:\s+(\d+)/)?.[1] || 0));
}
try {
  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    if (child.exitCode !== null) throw new Error("本地测试服务已退出");
    ready = await fetch(base + paths.health, {
      signal: AbortSignal.timeout(12000),
    })
      .then((r) => r.ok)
      .catch(() => false);
    if (!ready) await delay(200);
  }
  assert(ready, "本地测试服务启动失败");
  for (let i = 0; i < tests.length * regions.length; i++)
    await sample(i, false);
  const start = performance.now();
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      while (requests < total) await sample(requests++, true);
    }),
  );
  const duration = performance.now() - start;
  await memory();
  const timings = {};
  for (const [name, list] of results) {
    list.sort((a, b) => a - b);
    const percentile = (p) =>
      Number(list[Math.ceil(p * list.length) - 1].toFixed(1));
    timings[name] = {
      ok: list.length,
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
      max: percentile(1),
    };
  }
  console.log(
    JSON.stringify(
      {
        scenario,
        total,
        parallel,
        database: database === "memory://" ? "pglite" : "postgres",
        redis: !!redis,
        measuredArticles,
        regionSets: new Set(
          checked.filter(Boolean).map(([codes]) => [...codes].sort().join()),
        ).size,
        selectionDigest: createHash("sha256")
          .update(JSON.stringify(checked))
          .digest("hex"),
        durationMs: Math.round(duration),
        requestsPerSecond: Number(((total * 1000) / duration).toFixed(1)),
        peakMiB: peakKiB ? Math.round(peakKiB / 1024) : undefined,
        timingsMs: timings,
        errors,
      },
      null,
      2,
    ),
  );
  if (Object.keys(errors).length) process.exitCode = 1;
} finally {
  stop();
  const kill = setTimeout(() => child.kill("SIGKILL"), 5000);
  await end;
  clearTimeout(kill);
}
