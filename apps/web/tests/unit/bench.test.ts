import { describe, it, expect } from "vitest";
import { cpuWorkload } from "../../public/bench/workload.mjs";
import { matchesProof } from "@/lib/bench/verify";
import {
  interpretSchema,
  hardwareText,
  cleanHardware,
  localChecks,
} from "@/lib/bench/hardware";
import { osFamily, resultSchema, submissionSchema } from "@/lib/bench/protocol";
import { POST as interpret } from "@/app/api/bench/interpret/route";
import { POST as submitLeaderboard } from "@/app/api/bench/leaderboard/route";
import { getCacheStore } from "@/lib/cache/store";

describe("个人硬件解读和成绩校验", () => {
  it("分段校验与初版 CPU-1 负载一致，错误校验值和取消信号无法通过", async () => {
    const seed = 128974,
      expected = cpuWorkload(seed);
    expect(await matchesProof(seed, expected)).toBe(true);
    expect(await matchesProof(seed, expected + 1)).toBe(false);
    await expect(
      matchesProof(seed, expected, AbortSignal.abort()),
    ).rejects.toThrow();
  });
  it("不接收序列号、用户信息或任意模型指令", () => {
    const input = {
      cpu: "Demo\u0000",
      ip: "PRIVATE",
      name: "PRIVATE",
      serial: "PRIVATE",
      mac: "PRIVATE",
      diskId: "PRIVATE",
    };
    expect(cleanHardware(input)).toEqual({ cpu: "Demo" });
    expect(hardwareText(cleanHardware(input))).not.toContain("PRIVATE");
    expect(interpretSchema.safeParse({ hardware: input }).success).toBe(false);
    expect(
      interpretSchema.safeParse({ hardware: { cpu: "Demo" }, messages: [] })
        .success,
    ).toBe(false);
    expect(
      interpretSchema.safeParse({ hardware: { cpu: "Demo" }, localModel: "?" })
        .success,
    ).toBe(false);
  });
  it("没有个人 AI 就拒绝，不论服务端是否配置模型", async () => {
    const post = async (body: unknown) =>
      interpret(
        new Request("http://test.invalid/api/bench/interpret", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    const denial = await post({ hardware: { cpu: "Sample CPU" } });
    expect(denial.status).toBe(400);
    expect((await denial.json()).error.code).toBe("API_KEY_REQUIRED");
    const mixed = await post({
      hardware: { cpu: "Sample CPU" },
      localModel: "qwen",
      apiKey: "test",
    });
    expect(mixed.status).toBe(403);
    expect(mixed.headers.get("cache-control")).toContain("no-store");
  });
  it("没有数据时不推断，识别软件渲染、低内存和空间不足", () => {
    expect(localChecks({})).toEqual([]);
    expect(
      localChecks({
        renderer: "SwiftShader",
        memory: "8",
        available: "0.15",
        free: "0",
        systemVolume: "80",
      }),
    ).toHaveLength(3);
    expect(osFamily("Mozilla/5.0 (Linux; Android 16)")).toBe("Android");
    expect(osFamily("Mozilla/5.0 (iPhone; like Mac OS X)")).toBe(
      "iOS / iPadOS",
    );
    expect(osFamily("")).toBe("未识别");
  });
  it("仅接受跑分证明，不接收额外配置或无效计时", () => {
    const row = {
      id: crypto.randomUUID(),
      durationMs: 90,
      logicalCores: 4,
      proof: 17,
    };
    expect(submissionSchema.safeParse(row).success).toBe(true);
    expect(
      submissionSchema.safeParse({ ...row, durationMs: Infinity }).success,
    ).toBe(false);
    expect(
      submissionSchema.safeParse({ ...row, model: "not needed" }).success,
    ).toBe(false);
    expect(
      resultSchema.safeParse({
        ...row,
        metric: "cpu",
        at: new Date().toISOString(),
        value: 0,
      }).success,
    ).toBe(false);
  });
  it("提交校验时原子消费挑战，失败后不可重复重放", async () => {
    const cache = getCacheStore();
    const id = crypto.randomUUID();
    const clientId = "wk_benchreplaytest01";
    const challengeKey = "bench:challenge:" + id;
    await cache.set(
      challengeKey,
      { clientId, seed: 12345, started: Date.now() - 5000 },
      180,
    );
    const makeReq = () =>
      new Request("http://test.invalid/api/bench/leaderboard", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-omnikit-client-id": clientId,
          "x-real-ip": "198.51.100.77",
        },
        body: JSON.stringify({
          id,
          durationMs: 100,
          logicalCores: 4,
          proof: 42,
        }),
      });
    const first = await submitLeaderboard(makeReq());
    expect(first.status).toBe(422);
    expect(await cache.get(challengeKey)).toBeNull();
    const second = await submitLeaderboard(makeReq());
    expect(second.status).toBe(422);
    expect((await second.json()).error).toContain("挑战无效或已过期");
  });
});
