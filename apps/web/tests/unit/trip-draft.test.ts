import { describe, expect, it } from "vitest";
import { samplePlan } from "@/lib/geo/sample-routes";
import {
  changePlan,
  emptyStop,
  matchesSaved,
  pushTrip,
  savedTrip,
  tripData,
  type TripDraft,
  type TripHistory,
} from "@/lib/geo/trip-draft";
import { tripScope } from "@/lib/geo/trip-scope";

const plan = samplePlan("pacific");
const timeline: TripDraft = {
  day: "2026-11-01",
  clock: "01:30",
  choice: Date.UTC(2026, 10, 1, 6, 30),
  stops: [
    { zone: "America/New_York", travel: "300", stay: "0" },
    { zone: "Asia/Tokyo", travel: "540", stay: "30" },
    { zone: null, travel: "120", stay: "180" },
    { zone: null, travel: "600", stay: "45" },
    emptyStop(),
  ],
};
const saved = savedTrip.parse({
  name: "西行",
  id: "a".repeat(32),
  revision: "b".repeat(32),
  updatedAt: 1234,
  plan,
  timeline,
});
const initial = { plan, timeline, saved };
function reorder(...indices: number[]) {
  return changePlan(initial, {
    ...plan,
    points: indices.map((i) => plan.points[i]!),
  });
}

describe("本机行程", () => {
  it("按坐标跟随时区和停留，仅保留起点与终点都不变的有向旅程", () => {
    const after = reorder(0, 2, 1, 3, 4);
    expect(after.timeline?.stops).toEqual([
      { zone: "America/New_York", travel: null, stay: "0" },
      { zone: null, travel: null, stay: "180" },
      { zone: "Asia/Tokyo", travel: null, stay: "30" },
      { zone: null, travel: "600", stay: "45" },
      emptyStop(),
    ]);
    expect(after.timeline?.choice).toBe(timeline.choice);
    expect(after.review).toContain("请核对");
    expect(matchesSaved(after)).toBe(false);
    expect(matchesSaved(initial)).toBe(true);
  });

  it("起点改变后清除夏令时选择，出发钟点和匹配路段保留", () => {
    const after = reorder(1, 2, 0, 3, 4);
    expect(after.timeline).toMatchObject({
      day: timeline.day,
      clock: timeline.clock,
      choice: null,
    });
    expect(after.timeline?.stops[0]).toEqual({
      zone: "Asia/Tokyo",
      travel: "540",
      stay: "0",
    });
    expect(after.review).toContain("起点");
    expect(
      reorder(4, 3, 2, 1, 0).timeline?.stops.every((s) => s.travel === null),
    ).toBe(true);
  });

  it("闭环新增返程采用估算，返回单程删除隐藏的返程时间与停留", () => {
    const loop = changePlan(initial, { ...plan, mode: "loop" });
    expect(loop.timeline?.stops.at(-1)).toEqual(emptyStop());
    const edit = loop.timeline!;
    edit.stops[4] = { zone: null, stay: "150", travel: "222" };
    const route = changePlan(loop, plan);
    expect(route.timeline).toEqual(timeline);
    expect(matchesSaved(route)).toBe(true);
  });

  it("新坐标使用新估算，整条替换或清空不会带入另一条行程的时间", () => {
    const points = plan.points.slice();
    points[1] = samplePlan("asia").points[0]!;
    const next = changePlan(initial, { ...plan, points });
    expect(next.timeline?.stops[0]?.travel).toBeNull();
    expect(next.timeline?.stops[1]).toEqual(emptyStop());
    for (const id of ["europe", ""]) {
      const other = changePlan(initial, samplePlan(id));
      expect(other.timeline).toBeUndefined();
      expect(other.saved).toBeUndefined();
    }
  });

  it("单位和地名更改不影响时刻，撤销可恢复完整快照，最多 24 步", () => {
    const after = changePlan(initial, {
      ...plan,
      unit: "mi",
      points: plan.points.map((p) => ({ ...p, name: p.name + "站" })),
    });
    expect(after.timeline).toEqual(timeline);
    expect(after.review).toBeUndefined();
    expect(matchesSaved(after)).toBe(false);
    let state: TripHistory = pushTrip({ present: initial, past: [] }, after);
    expect(state.past.at(-1)).toBe(initial);
    for (let i = 0; i < 40; i++) state = pushTrip(state, reorder(2, 1, 0));
    expect(state.past).toHaveLength(24);
    expect(state.past[0]?.timeline).toBeDefined();
  });

  it("写入仅保留行程字段，允许尚未填写完整的输入", () => {
    const draft = tripData.parse({
      ...saved,
      prompt: "私人笔记",
      plan: {
        ...plan,
        points: plan.points.map((p) => ({ ...p, notes: "备注" })),
      },
      timeline: {
        ...timeline,
        names: true,
        day: "",
        stops: timeline.stops.map((s) => ({ ...s, stay: "" })),
      },
    });
    expect(Object.keys(draft)).toEqual(["name", "plan", "timeline"]);
    expect(draft.timeline?.day).toBe("");
    expect(draft.timeline?.stops[1]?.stay).toBe("");
    expect(draft.timeline).not.toHaveProperty("names");
    expect(draft.plan.points[0]).not.toHaveProperty("notes");
  });

  it("拒绝损坏的时区、错位的站点、重复坐标和非法名称", () => {
    for (const bad of [
      { timeline: { ...timeline, stops: timeline.stops.slice(1) } },
      {
        timeline: {
          ...timeline,
          stops: timeline.stops.map((s) => ({ ...s, zone: "Wrong/Zone" })),
        },
      },
      { plan: { ...plan, points: plan.points.map(() => plan.points[0]) } },
      { name: "西\n行" },
      { name: "" },
      { name: "x".repeat(65) },
    ]) {
      expect(tripData.safeParse({ ...saved, ...bad }).success).toBe(false);
      expect(savedTrip.safeParse({ ...saved, ...bad }).success).toBe(false);
    }
    expect(savedTrip.safeParse({ ...saved, revision: undefined }).success).toBe(
      false,
    );
  });

  it("匿名工作区按稳定命名空间隔离，不暴露原始标识", () => {
    const workspace = "visitor-example";
    const scope = tripScope(workspace);
    expect(scope).toBe(tripScope(workspace));
    expect(scope).not.toContain(workspace);
    expect(scope).not.toBe(tripScope(workspace + "2"));
  });
});
