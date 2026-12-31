import { describe, expect, it } from "vitest";
import type { Integration, OrbitReading } from "@/lib/console/model";
import { defaultView, planQuotas } from "@/lib/console/orbit-planning";

type Agent = Integration["agents"][number];
const now = Date.parse("2026-06-01T12:00:00Z");
const stamp = (minutes: number) =>
  new Date(now + minutes * 60000).toISOString();
function sample(remaining: number, reset?: number): OrbitReading {
  return {
    state: "known",
    remaining,
    fresh: true,
    updated: stamp(-1),
    reset: reset === undefined ? undefined : stamp(reset),
  };
}
function tool(name: string, short?: OrbitReading, week?: OrbitReading): Agent {
  return {
    name,
    status: "live",
    samples: 1,
    verdict: "unknown",
    windows: { five_hour: short, seven_day: week },
  };
}
const na: OrbitReading = { state: "not_applicable", fresh: false };
const old = { ...sample(0, 60), updated: stamp(-16) };

describe("OrbitRun 额度筛选与重置日程", () => {
  it("逐窗口核对门槛，不将缺失读数、不适用或旧版主窗口混为一谈", () => {
    const { rows, counts, resets } = planQuotas(
      [
        tool("边界", sample(20), sample(41)),
        tool("另一周期未知", sample(97)),
        tool("无周限额", sample(36), na),
        tool("已用尽", old, sample(0)),
        tool("只有历史", old),
        tool("无订阅", na, na),
        {
          ...tool("旧窗口"),
          windows: undefined,
          remaining: 100,
          updated: stamp(-1),
          reset: stamp(10),
        },
      ],
      now,
      defaultView,
    );
    expect(rows.map((r) => r.category)).toEqual([
      "enough",
      "uncertain",
      "enough",
      "low",
      "uncertain",
      "none",
      "uncertain",
    ]);
    expect(counts).toEqual({ enough: 2, uncertain: 3, low: 1, none: 1 });
    expect(resets).toEqual([]);
  });

  it("门槛降到 0 仍标出仅剩 1% 的窗口，低读数优先于未知", () => {
    const { rows } = planQuotas(
      [
        tool("短", sample(1)),
        tool("长", na, sample(1.01)),
        tool("空", na, sample(0)),
      ],
      now,
      { ...defaultView, minimum: 0 },
    );
    expect(rows.map((r) => r.category)).toEqual(["low", "enough", "low"]);
  });

  it("只采信近期、尚未重置的明确窗口，按绝对时刻排序并保留同一时刻的两项", () => {
    const agents = [
      tool("一", sample(90, 361), sample(35, 360)),
      tool("二", { ...sample(10, 30), updated: stamp(-15) }, sample(80, 30)),
      tool("三", sample(60, 0), old),
      tool(
        "四",
        { ...sample(50, 45), fresh: false },
        { ...sample(90, 60), updated: stamp(1) },
      ),
      tool("五", sample(40), sample(90, 7 * 1440)),
    ];
    const six = planQuotas(agents, now, { ...defaultView, hours: 6 });
    expect(six.resets.map((r) => [r.name, r.period])).toEqual([
      ["二", "five_hour"],
      ["二", "seven_day"],
      ["一", "seven_day"],
    ]);
    expect(planQuotas(agents, now, defaultView).resets).toHaveLength(4);
    expect(
      planQuotas(agents, now, { ...defaultView, hours: 168 }).resets,
    ).toHaveLength(5);
    expect(planQuotas(agents, now + 1, defaultView).resets).toHaveLength(3);
    expect(planQuotas(agents, now + 120 * 60000, defaultView).resets).toEqual(
      [],
    );
  });

  it("工具名、检测状态和额度筛选联动，保留原始序号供定位，不改动输入", () => {
    const agents = [
      tool("Gemini", sample(10, 1), sample(50, 3)),
      { ...tool("测试 CLI"), status: "not_detected" as const },
      tool("Codex CLI", sample(90, 22), sample(50, 5)),
      tool("Demo CLI", sample(11, 5), sample(90, 4)),
    ];
    const copy = structuredClone(agents);
    const view = planQuotas(agents, now, {
      ...defaultView,
      detected: true,
      query: " cli ",
      filter: "enough",
    });
    expect(view.counts).toEqual({ enough: 1, low: 1, uncertain: 0, none: 0 });
    expect(view.visible).toBe(1);
    expect(view.rows.map((r) => r.visible)).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(view.resets.map((r) => [r.index, r.period])).toEqual([
      [2, "seven_day"],
      [2, "five_hour"],
    ]);
    expect(agents).toEqual(copy);
  });
});
