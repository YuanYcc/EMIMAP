import { describe, expect, it, vi } from "vitest";
import {
  manualPayload,
  orbitConfig,
  readOrbit,
  reserve,
} from "@/lib/console/orbit";
import { manualJobSchema, tasksSchema } from "@/lib/console/model";

const env: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  ORBITRUN_BASE_URL: "http://127.0.0.1:9211/",
  ORBITRUN_USER: "demo",
  ORBITRUN_PASSWORD: "pw-only-for-test",
};
const job = manualJobSchema.parse({
  project: "EMIMAP 验收",
  type: "test",
  priority: 4,
  reserved: 10,
  minRemaining: 80,
});
const writable = { ...env, ORBITRUN_QUEUE_WRITE: "1" };

describe("OrbitRun HTTP 边界和本地看板", () => {
  it("明确配置地址、认证和写入开关", async () => {
    const send = vi.fn();
    for (const url of [
      "file:///etc/hosts",
      "http://api.invalid/",
      "https://user:pass@api.invalid",
      "https://api.invalid/?access_token=1",
    ]) {
      expect(orbitConfig({ ...env, ORBITRUN_BASE_URL: url }).state).toBe(
        "invalid",
      );
    }
    expect(
      orbitConfig({
        ...env,
        ORBITRUN_BASE_URL: "https://api.invalid",
        ORBITRUN_PASSWORD: "",
        ORBITRUN_USER: "",
      }).state,
    ).toBe("invalid");
    expect((await reserve(job, send, env)).state).toBe("disabled");
    expect(
      (await reserve({ ...job, project: "sk-testsecret" }, send, writable))
        .state,
    ).toBe("invalid");
    expect(send).not.toHaveBeenCalled();
    await expect(
      reserve({ ...job, command: "not allowed" }, send, writable),
    ).rejects.toThrow();
    expect(manualPayload(job)).toEqual({
      project: job.project,
      task_type: "test",
      priority: 4,
      reserved: 0.1,
      min_remaining: 0.8,
      mode: "manual",
    });
  });
  it("只显示白名单字段，缺少用量保持未知", async () => {
    const heads = {
      health: { ok: true, service: "onwatch" },
      agents: {
        agents: [
          {
            name: "Codex CLI",
            status: "not_detected",
            token: "private-beta",
            account: "user@lv.test",
            last_updated: "0001-01-01T00:00:00Z",
          },
        ],
      },
      quota: { verdict: "insufficient_data" },
      queue: {
        jobs: [
          {
            project: "/users/dev/secret",
            status: "waiting",
            priority: 3,
            mode: "manual",
            reserved: 0,
            cmd: "private-session",
          },
        ],
      },
    };
    const data = await readOrbit(
      async (path) => ({ state: "ready", body: heads[path] }),
      writable,
    );
    expect(data.state).toBe("ready");
    expect(data.queue.jobs[0]?.project).toBe("名称已隐藏");
    expect(data.agents[0]).toMatchObject({
      name: "Codex CLI",
      samples: 0,
      verdict: "unknown",
    });
    expect(data.agents[0]?.remaining).toBeUndefined();
    expect(data.agents[0]?.updated).toBeUndefined();
    expect(JSON.stringify(data)).not.toMatch(/private|secret|user@|pw-only/);
    expect(
      (
        await readOrbit(
          async (path) =>
            path === "queue"
              ? { state: "unsupported" }
              : { state: "ready", body: heads[path] },
          writable,
        )
      ).queue.writable,
    ).toBe(false);
  });
  it("认证失败不展示其余快照，异常响应降级", async () => {
    expect(
      (await readOrbit(async () => ({ state: "denied" }), env)).state,
    ).toBe("denied");
    expect(
      (await readOrbit(async () => ({ state: "ready", body: "text" }), env))
        .state,
    ).toBe("bad_data");
    const partial = await readOrbit(
      async (path) => ({
        state: "ready",
        body: path === "health" ? { ok: true, service: "onwatch" } : {},
      }),
      env,
    );
    expect(partial.state).toBe("partial");
    expect(partial.queue.state).toBe("bad_data");
  });
  it("拒绝重复编号和非任务数据", () => {
    const row = {
      id: "unit",
      project: "EMIMAP",
      type: "test",
      priority: 3,
      title: "备份",
      note: "",
      status: "done",
      pinned: false,
      updatedAt: new Date().toISOString(),
    };
    expect(tasksSchema.safeParse([row]).success).toBe(true);
    expect(tasksSchema.safeParse([row, row]).success).toBe(false);
    expect(
      tasksSchema.safeParse([{ ...row, project: "http://test.invalid" }])
        .success,
    ).toBe(false);
  });
});
