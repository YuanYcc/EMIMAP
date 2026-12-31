import { describe, expect, it } from "vitest";
import type { Point } from "@/lib/geo/drawing";
import { routeLegs } from "@/lib/geo/route-metrics";
import { optimizeRoute } from "@/lib/geo/route-optimizer";

const point = (longitude: number, latitude = 0) => ({ latitude, longitude });
const open = { loop: false, keepEnd: false };
const loop = { loop: true, keepEnd: false };

function lengthKm(points: Point[], closed: boolean) {
  return routeLegs(points, closed ? "loop" : "route").reduce(
    (sum, leg) => sum + leg.km,
    0,
  );
}

// 独立枚举起点以外的所有排列，在完整行程上筛选固定位置。
function exhaustive(points: Point[], closed: boolean, fixed: number[]) {
  let best = Infinity;
  function visit(order: number[], remaining: number[]) {
    if (!remaining.length) {
      if (fixed.every((i) => order[i] === i)) {
        const path = order.map((i) => points[i]!);
        best = Math.min(best, lengthKm(path, closed));
      }
      return;
    }
    for (const i of remaining)
      visit(
        [...order, i],
        remaining.filter((j) => i !== j),
      );
  }
  visit([0], points.map((_, i) => i).slice(1));
  return best;
}

describe("测距点顺序优化", () => {
  it("单点保持原位，两点闭合计入返程且不重复起点", () => {
    const points = [point(0), point(180)];
    expect(optimizeRoute([points[0]!], loop)).toEqual({
      order: [0],
      originalKm: 0,
      optimizedKm: 0,
    });
    const roundTrip = optimizeRoute(points, loop);
    expect(roundTrip.order).toEqual([0, 1]);
    expect(roundTrip.optimizedKm).toBeCloseTo(2 * Math.PI * 6371.0088, 8);
    expect(roundTrip.optimizedKm).toBe(roundTrip.originalKm);
  });

  it("按跨 180° 经线的短弧计算，等长时保留原顺序", () => {
    const points = [point(179), point(-175), point(-179), point(177)];
    const best = optimizeRoute(points, open);
    expect(best.order).toEqual([0, 3, 2, 1]);
    expect(best.optimizedKm).toBeCloseTo((10 * Math.PI * 6371.0088) / 180, 8);
    const same = optimizeRoute(points, { ...open, keepEnd: true });
    expect(same.order).toEqual([0, 1, 2, 3]);
    expect(same.optimizedKm).toBe(same.originalKm);
  });

  it("短途三角环线不会因正反向距离的浮点误差被反转", () => {
    const points = [
      point(90, 45),
      point(90.002, 45.0001),
      point(90.001, 45.001),
    ];
    const result = optimizeRoute(points, loop);
    expect(result.order).toEqual([0, 1, 2]);
    expect(result.optimizedKm).toBe(result.originalKm);
  });

  it("固定中途点的绝对位置，允许其他点跨越固定点重排", () => {
    const points = Object.freeze([0, 9, 1, 4, 12].map((lon) => point(lon)));
    const locked = Object.freeze([0, 2, 2]);
    const result = optimizeRoute(points, { ...open, keepEnd: true, locked });
    expect(result.order).toEqual([0, 3, 2, 1, 4]);
    expect(result.optimizedKm).toBeLessThan(result.originalKm);
    expect(optimizeRoute(points, open).order).toEqual([0, 2, 3, 1, 4]);
  });

  it("闭合行程忽略固定终点开关，仍然遵守显式锁定的末站", () => {
    const points = [point(0), point(0, 1), point(1), point(1, 1)];
    const best = optimizeRoute(points, loop);
    expect(best.order.at(-1)).not.toBe(3);
    expect(optimizeRoute(points, { ...loop, keepEnd: true })).toEqual(best);
    const pinned = optimizeRoute(points, { ...loop, locked: [3] });
    expect(pinned.order.at(-1)).toBe(3);
    expect(pinned.optimizedKm).toBeGreaterThan(best.optimizedKm);
  });

  it("对照穷举结果检查极地、近对跖点、反经线、不同终点和多种固定位置", () => {
    const points = [
      point(179, 12),
      point(1, 90),
      point(67, -89.999999),
      point(-179, -23),
      point(-1, -12.000001),
      point(87, 46),
      point(-74, 40),
      point(151, -34),
    ];
    const indices = points.map((_, i) => i);
    for (const closed of [false, true]) {
      for (const keepEnd of [false, true]) {
        for (const locked of [[], [1, 4], [2, 3, 5], indices]) {
          const options = { loop: closed, keepEnd, locked };
          const fixed = keepEnd && !closed ? [...locked, 7] : locked;
          const result = optimizeRoute(points, options);
          const { order, originalKm, optimizedKm } = result;
          expect(order[0]).toBe(0);
          expect([...order].sort((a, b) => a - b)).toEqual(indices);
          for (const i of fixed) expect(order[i]).toBe(i);
          expect(originalKm).toBe(lengthKm(points, closed));
          const path = order.map((i) => points[i]!);
          expect(optimizedKm).toBe(lengthKm(path, closed));
          expect(optimizedKm).toBeCloseTo(exhaustive(points, closed, fixed), 8);
          expect(optimizeRoute(path, options).order).toEqual(indices);
        }
      }
    }
  });

  it("在 12 个点全量可调整时求出最短顺序", () => {
    const longitudes = [0, 7, 3, 10, 1, 5, 2, 4, 8, 6, 11, 9];
    const points = longitudes.map((lon) => point(lon));
    const best = optimizeRoute(points, open);
    expect(best.order.map((i) => longitudes[i])).toEqual(
      Array.from({ length: 12 }, (_, i) => i),
    );
    expect(best.optimizedKm).toBeCloseTo((11 * Math.PI * 6371.0088) / 180, 8);
    expect(optimizeRoute(points, loop).optimizedKm).toBeCloseTo(
      2 * best.optimizedKm,
      8,
    );
  }, 2000);

  it("拒绝数量越界、非法或等价坐标与无效固定位置", () => {
    for (const points of [
      [],
      Array.from({ length: 13 }, (_, i) => point(i)),
      [point(1, NaN)],
      [point(Infinity)],
      [point(-181)],
      [point(1, -91)],
      [point(-180), point(180)],
      [point(15, -90), point(84, -90)],
      [point(0), point(0.0000001)],
    ])
      expect(() => optimizeRoute(points, open)).toThrow(RangeError);
    for (const i of [-1, 0.5, 2, NaN, Infinity])
      expect(() =>
        optimizeRoute([point(0), point(1)], { ...open, locked: [i] }),
      ).toThrow(RangeError);
  });
});
