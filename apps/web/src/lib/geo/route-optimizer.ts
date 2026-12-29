import type { Point } from "./drawing";
import { MAX_ROUTE_POINTS, routePointKey } from "./route";
import { measureLeg } from "./route-metrics";

type Options = {
  loop: boolean;
  keepEnd: boolean;
  /** 保留在原位的点，编号从 0 开始。 */
  locked?: readonly number[];
};

/** 固定起点，求大圆总距离最短的访问顺序。闭合行程只计入返程，不重复列出起点。 */
export function optimizeRoute(
  points: readonly Point[],
  { loop, keepEnd, locked = [] }: Options,
): { order: number[]; originalKm: number; optimizedKm: number } {
  const n = points.length;
  if (n < 1 || n > MAX_ROUTE_POINTS)
    throw new RangeError(`请提供 1 至 ${MAX_ROUTE_POINTS} 个测距点。`);
  for (const { latitude, longitude } of points) {
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    )
      throw new RangeError("请检查测距点的经纬度。");
  }
  if (new Set(points.map(routePointKey)).size !== n)
    throw new RangeError("测距点不能重复。");
  for (const i of locked) {
    if (!Number.isInteger(i) || i < 0 || i >= n)
      throw new RangeError("固定点编号无效。");
  }

  const indices = points.map((_, i) => i);
  const fixed = new Set(locked);
  fixed.add(0);
  if (keepEnd && !loop) fixed.add(n - 1);
  const movable = indices.filter((i) => !fixed.has(i));
  const choices = indices.map((i) => (fixed.has(i) ? [i] : movable));
  const km = points.map((a) => points.map((b) => measureLeg(a, b).km));
  function total(order: number[]) {
    let sum = 0;
    for (let i = 1; i < n; i++) sum += km[order[i - 1]!]![order[i]!]!;
    return loop ? sum + km[order[n - 1]!]![0]! : sum;
  }

  // Held–Karp：已访问集合和当前点决定剩余问题。slot 等于集合大小，
  // 固定位置只允许原点，其余位置只允许未访问的可移动点。
  const cost = new Float64Array((1 << n) * n).fill(-1);
  const next = new Uint8Array(cost.length);
  function shortest(mask: number, from: number, slot: number): number {
    if (slot === n) return loop ? km[from]![0]! : 0;
    const key = mask * n + from;
    if (cost[key]! >= 0) return cost[key]!;
    let best = Infinity;
    for (const to of choices[slot]!) {
      const bit = 1 << to;
      if (mask & bit) continue;
      const candidate = km[from]![to]! + shortest(mask | bit, to, slot + 1);
      if (candidate < best) {
        best = candidate;
        next[key] = to;
      }
    }
    cost[key] = best;
    return best;
  }

  shortest(1, 0, 1);
  const order = [0];
  let visited = 1;
  while (order.length < n) {
    const to = next[visited * n + order.at(-1)!]!;
    order.push(to);
    visited |= 1 << to;
  }
  // 按展示的分段顺序重新合计。正反向球面反算与求和有浮点误差，
  // 总差距在 1 微米内按等长处理，避免短途闭环无意义地反转。
  const originalKm = total(indices);
  const optimizedKm = total(order);
  if (originalKm - optimizedKm <= 1e-9)
    return { order: indices, originalKm, optimizedKm: originalKm };
  return { order, originalKm, optimizedKm };
}
