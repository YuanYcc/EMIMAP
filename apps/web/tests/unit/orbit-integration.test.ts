import { createServer, type RequestListener } from "node:http";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { manualPayload, readOrbit, reserve } from "@/lib/console/orbit";
import { manualJobSchema, type OrbitReading } from "@/lib/console/model";
import {
  balanceAfter,
  confirmedReset,
  reviewLimit,
} from "@/lib/console/orbit-metrics";

const now = Date.now();
const iso = (minutes: number) => new Date(now + minutes * 60000).toISOString();
const job = manualJobSchema.parse({
  project: "EMIMAP 验收",
  type: "test",
  priority: 4,
  reserved: 10,
  minRemaining: 80,
});
const config: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  ORBITRUN_BASE_URL: "http://127.0.0.1:9211/",
  ORBITRUN_USER: "demo",
  ORBITRUN_PASSWORD: "local-only",
  ORBITRUN_QUEUE_WRITE: "1",
};
const health = { ok: true, service: "onwatch" };
const quota = {
  provider: "codex",
  quota: "five_hour",
  resets_at: iso(90),
  last_updated: iso(-2),
  reset: "known",
  verdict: "unknown",
};
const board = { jobs: null };
const agent = {
  id: "codex",
  name: "Codex CLI",
  status: "live",
  samples: 3,
  quota_window: "five_hour",
  last_updated: iso(-2),
  resets_at: iso(90),
  remaining_percent: 64,
  windows: {
    five_hour: {
      state: "known",
      observed_at: iso(-2),
      fresh: true,
      remaining_percent: 64,
    },
    seven_day: {
      state: "known",
      observed_at: iso(-24),
      fresh: false,
      remaining_percent: 0,
    },
  },
};
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const fn of cleanup.splice(0)) await fn();
});
async function server(handler: RequestListener) {
  const api = createServer(handler);
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  cleanup.push(
    () =>
      new Promise((resolve) => {
        api.close(() => resolve());
        api.closeAllConnections();
      }),
  );
  const bound = api.address();
  if (bound === null || typeof bound === "string")
    throw Error("missing test port");
  return {
    ...config,
    ORBITRUN_BASE_URL: "http://127.0.0.1:" + bound.port + "/orbit/",
  };
}

describe("OrbitRun 周期、可信状态与回执", () => {
  it("读取 Preview 2 的双窗口，保留独立采样时间、零值与不适用状态，不向前端下发来源证据", async () => {
    const packets = {
      health,
      quota,
      queue: board,
      agents: {
        agents: [
          {
            ...agent,
            evidence: "/not-for-ui",
            api_wallet: { currency: "not-for-ui" },
            windows: { ...agent.windows, other: "not-for-ui" },
          },
          {
            name: "Other",
            status: "no_sample",
            windows: { five_hour: { state: "not_applicable", fresh: false } },
          },
        ],
      },
    };
    const result = await readOrbit(
      async (path) => ({ state: "ready", body: packets[path] }),
      config,
    );
    expect(result.state).toBe("ready");
    expect(result.agents[0]?.windows).toMatchObject({
      five_hour: {
        state: "known",
        updated: iso(-2),
        reset: iso(90),
        remaining: 64,
        fresh: true,
      },
      seven_day: {
        state: "known",
        updated: iso(-24),
        remaining: 0,
        fresh: false,
      },
    });
    expect(result.agents[0]?.windows?.seven_day?.reset).toBeUndefined();
    expect(result.agents[1]?.windows?.five_hour?.state).toBe("not_applicable");
    expect(result.queue).toMatchObject({
      state: "ready",
      writable: true,
      total: 0,
      jobs: [],
    });
    expect(JSON.stringify(result)).not.toContain("not-for-ui");
  });

  it("新鲜标记仍需核对时间，损坏的单个窗口不影响其他读数", async () => {
    const packets = {
      health,
      quota,
      queue: board,
      agents: {
        agents: [
          {
            ...agent,
            windows: {
              five_hour: { ...agent.windows.five_hour, observed_at: iso(-16) },
              seven_day: {
                ...agent.windows.seven_day,
                remaining_percent: -5,
                fresh: true,
              },
            },
          },
          {
            ...agent,
            name: "Second",
            windows: {
              five_hour: { ...agent.windows.five_hour, observed_at: iso(15) },
              seven_day: {
                ...agent.windows.seven_day,
                observed_at: iso(-2),
                fresh: true,
                resets_at: iso(-1),
              },
            },
          },
          {
            name: "Legacy",
            status: "live",
            remaining_percent: 77,
            samples: 1,
            last_updated: iso(-100),
          },
        ],
      },
    };
    const result = await readOrbit(
      async (path) => ({ state: "ready", body: packets[path] }),
      config,
    );
    expect(result.state).toBe("partial");
    expect(result.agents).toHaveLength(3);
    expect(result.agents[0]?.windows?.five_hour).toMatchObject({
      remaining: 64,
      fresh: false,
    });
    expect(result.agents[0]?.windows?.seven_day?.remaining).toBeUndefined();
    expect(result.agents[1]?.windows?.five_hour?.fresh).not.toBe(true);
    expect(result.agents[1]?.windows?.seven_day?.fresh).not.toBe(true);
    expect(result.agents[2]?.windows).toBeUndefined();
  });

  it("上游认证被拒绝与无工具、无样本分别报告；公共健康响应不能替代授权", async () => {
    const result = await readOrbit(
      async (path) =>
        path === "health"
          ? { state: "ready", body: health }
          : { state: "denied" },
      config,
    );
    expect(result.state).toBe("denied");
    expect(result.queue.writable).toBe(false);
    const packets = {
      health,
      quota,
      queue: { jobs: [{}] },
      agents: { agents: [] },
    };
    const partial = await readOrbit(
      async (path) => ({ state: "ready", body: packets[path] }),
      config,
    );
    expect(partial.state).toBe("partial");
    expect(partial.queue.writable).toBe(false);
  });

  it("旧版队列只展示最近 40 项，过滤文件路径、命令、回显，显示受限原因", async () => {
    const row = {
      ...manualPayload(job),
      project: "/users/secret",
      status: "blocked",
      reason: "resets_at is unknown",
      command: ["secret"],
    };
    const packets = {
      health,
      quota,
      agents: { agents: [] },
      queue: {
        jobs: [
          ...Array.from({ length: 57 }, () => row),
          { ...row, project: "test", reason: "private execution secret" },
        ],
      },
    };
    const result = await readOrbit(
      async (path) => ({ state: "ready", body: packets[path] }),
      config,
    );
    expect(result.queue.total).toBe(58);
    expect(result.queue.jobs).toHaveLength(40);
    expect(result.queue.jobs[1]).toMatchObject({
      project: "名称已隐藏",
      type: "test",
      minRemaining: 0.8,
      reason: "missing_reset",
    });
    expect(JSON.stringify(result.queue)).not.toMatch(
      /secret|private|command|users/,
    );
  });

  it("核对页只对同一重置点的同期读数给出门槛提示", async () => {
    const packets = {
      health,
      quota,
      agents: { agents: [agent] },
      queue: board,
    };
    const data = await readOrbit(
      async (path) => ({ state: "ready", body: packets[path] }),
      config,
    );
    const proposal = { ...job, resetsAt: iso(90) };
    expect(reviewLimit(data, proposal, now)).toBe("threshold");
    expect(
      reviewLimit(data, { ...proposal, minRemaining: 64 }, now),
    ).toBeUndefined();
    expect(
      reviewLimit(data, { ...proposal, minRemaining: 64, reserved: 65 }, now),
    ).toBe("capacity");
    expect(reviewLimit(data, job, now)).toBeUndefined();
    expect(
      reviewLimit(data, { ...proposal, resetsAt: iso(95) }, now),
    ).toBeUndefined();
    expect(
      reviewLimit(
        { ...data, codexWindow: { reset: iso(90), updated: iso(-3) } },
        proposal,
        now,
      ),
    ).toBeUndefined();
    expect(reviewLimit(data, proposal, now + 16 * 60000)).toBeUndefined();
  });

  it("预约重置时间先复核，过期或变化时一次也不写", async () => {
    let writes = 0;
    for (const stale of [
      { ...quota, resets_at: iso(91) },
      { ...quota, last_updated: iso(-16) },
      { ...quota, fresh: false },
      { ...quota, quota: "seven_day" },
      { ...quota, provider: "other" },
    ]) {
      const packets = {
        health,
        quota: stale,
        queue: board,
        agents: { agents: [agent] },
      };
      const result = await reserve(
        { ...job, resetsAt: iso(90) },
        async (path, value) => {
          if (value) writes++;
          return { state: "ready", body: packets[path] };
        },
        config,
      );
      expect(result.state).toBe("changed");
    }
    expect(writes).toBe(0);
  });

  it("同一个请求标识在上游仅用于手动预约，核对 200 / 201 回执，移除未知字段", async () => {
    for (const status of [200, 201]) {
      const key = randomUUID();
      const writes: Array<{ key: string | undefined; body: unknown }> = [];
      const env = await server(async (req, res) => {
        const path = req.url?.split("?")[0]?.split("/").at(-1);
        let body: unknown =
          path === "health"
            ? health
            : path === "quota"
              ? quota
              : { jobs: [], total: 0, idempotency_key: true };
        if (req.method === "POST") {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          writes.push({
            key: req.headers["idempotency-key"] as string,
            body: data,
          });
          const entry = {
            ...data,
            id: "manual-" + key,
            status: "ready",
            reason: "raw-command",
          };
          body = {
            jobs: [entry],
            receipt: entry,
            total: 1,
            idempotency_key: true,
          };
          res.statusCode = status;
        }
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(body));
      });
      const result = await reserve(
        { ...job, resetsAt: iso(90) },
        undefined,
        env,
        key,
      );
      expect(result).toMatchObject({
        state: "ready",
        receipt: { project: job.project, status: "ready", reset: iso(90) },
      });
      expect(JSON.stringify(result)).not.toContain("raw-command");
      expect(writes).toEqual([
        { key, body: { ...manualPayload(job), resets_at: iso(90) } },
      ]);
    }
  });

  it("旧版必须确实新增匹配条目，空回执或原有同名项目不算成功", async () => {
    const row = {
      ...manualPayload(job),
      status: "blocked",
      reason: "resets_at is unknown",
      id: "job-1",
    };
    for (const [after, expected] of [
      [[], "unconfirmed"],
      [[row], "unconfirmed"],
      [[row, { ...row, id: "job-2", project: "another" }], "unconfirmed"],
      [[row, { ...row, id: "job-2" }, { ...row, id: "job-3" }], "unconfirmed"],
      [[row, { ...row, id: "job-2", authorized: true }], "unconfirmed"],
      [[row, { ...row, id: "job-2", command: ["unexpected"] }], "unconfirmed"],
      [[row, { ...row, id: "job-2", status: "ran" }], "unconfirmed"],
      [[row, { ...row, id: "job-2", resets_at: "bad-date" }], "unconfirmed"],
      [
        [
          row,
          {
            ...row,
            id: "job-2",
            resets_at: "0001-01-01T00:00:00Z",
            authorized: false,
            command: null,
          },
        ],
        "ready",
      ],
    ] as const) {
      const result = await reserve(
        job,
        async (path, value) => ({
          state: "ready",
          body:
            path === "health"
              ? health
              : path === "quota"
                ? quota
                : { jobs: value ? after : [row] },
        }),
        config,
      );
      expect(result.state).toBe(expected);
      if (result.state === "ready")
        expect(result.receipt?.reason).toBe("missing_reset");
    }
  });

  it("同一配置的并发刷新只查询一次，切换配置或刷新结束后重新查询", async () => {
    let requests = 0;
    const env = await server((req, res) => {
      requests++;
      const data = req.url?.includes("/health")
        ? health
        : req.url?.includes("/agents")
          ? { agents: [agent] }
          : req.url?.includes("/quota")
            ? quota
            : board;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    });
    for (const [k, v] of Object.entries(env))
      if (k.startsWith("ORBITRUN_")) vi.stubEnv(k, v);
    const pending = Array.from({ length: 12 }, () => readOrbit());
    vi.stubEnv("ORBITRUN_QUEUE_WRITE", "0");
    const readonly = await readOrbit();
    expect((await Promise.all(pending)).every((r) => r.queue.writable)).toBe(
      true,
    );
    expect(readonly.queue.writable).toBe(false);
    expect(requests).toBe(8);
    await readOrbit();
    expect(requests).toBe(12);
  });

  it("真实 HTTP 响应的错误类型、重定向与超长正文都不能变成读数", async () => {
    const env = await server((req, res) => {
      res.setHeader("Content-Type", "application/json");
      if (req.url?.includes("/health")) res.end(JSON.stringify(health));
      else if (req.url?.includes("/queue")) {
        res.writeHead(307, { Location: "/elsewhere" });
        res.end();
      } else if (req.url?.includes("/agents")) {
        res.setHeader("Content-Type", "text/html");
        res.end(JSON.stringify({ agents: [agent] }));
      } else if (req.url?.includes("/quota")) {
        res.end(
          JSON.stringify({ verdict: "fits", ignore: "x".repeat(524288) }),
        );
      } else throw Error("followed a redirect");
    });
    const data = await readOrbit(undefined, env);
    expect(data).toMatchObject({
      state: "partial",
      agents: [],
      agentState: "bad_data",
      quotaState: "bad_data",
      queue: { state: "denied", writable: false },
    });
  });
});

describe("手填费用的双周期试算", () => {
  const reading: OrbitReading = {
    state: "known",
    fresh: true,
    remaining: 42,
    updated: iso(-1),
    reset: iso(1),
  };
  it("百分比分别从对应周期扣除，不能相加或用缺失值补零", () => {
    const both = {
      five_hour: reading,
      seven_day: { ...reading, remaining: 12 },
    };
    const costs = { five_hour: "13.5", seven_day: "9.5" };
    expect(balanceAfter(both, costs, now)).toEqual({
      result: "fits",
      remaining: { five_hour: 28.5, seven_day: 2.5 },
    });
    expect(balanceAfter(both, { ...costs, seven_day: "13" }, now).result).toBe(
      "exceeds",
    );
    expect(balanceAfter(both, { ...costs, seven_day: "" }, now).result).toBe(
      "unknown",
    );
    expect(balanceAfter({ five_hour: reading }, costs, now).result).toBe(
      "unknown",
    );
    expect(
      balanceAfter(
        { ...both, seven_day: { ...reading, remaining: 0 } },
        costs,
        now,
      ).result,
    ).toBe("exhausted");
    expect(
      balanceAfter(
        { ...both, seven_day: { state: "not_applicable", fresh: false } },
        costs,
        now,
      ).result,
    ).toBe("fits");
  });
  it("关闭轮询后，页面仍能识别过期读数、过去的重置点和不合法的估计", () => {
    const both = { five_hour: reading, seven_day: reading };
    const costs = { five_hour: "3", seven_day: "5" };
    for (const raw of ["", "-8", "NaN", "Infinity", "120"]) {
      expect(balanceAfter(both, { ...costs, five_hour: raw }, now).result).toBe(
        "unknown",
      );
    }
    expect(balanceAfter(both, costs, now + 60_000).result).toBe("unknown");
    expect(confirmedReset(reading, now)).toBe(iso(1));
    expect(confirmedReset(reading, now + 60_000)).toBeUndefined();
    expect(
      confirmedReset({ ...reading, updated: iso(-16) }, now),
    ).toBeUndefined();
  });
});
