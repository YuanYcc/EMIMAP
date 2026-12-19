import type { NewsItem } from "@omnikit/shared";
import { type Candidate, rankCandidates } from "./rank";

// 仅供整批公开快照读取。成功、失败、手动更新都会使旧的读缓存失效。
// 多副本在一个很短的窗口内重新读取 PostgreSQL，进程内不缓存任何鉴权结果。
export const MAX_AGE = 10_000;
export class PublicReads<T> {
  private slots = new Map<string, { until: number; value: Promise<T> }>();
  clear() {
    this.slots.clear();
  }
  get(key: string, load: () => Promise<T>, now = Date.now()) {
    const cached = this.slots.get(key);
    if (cached && now < cached.until) return cached.value;
    if (this.slots.size >= 4)
      this.slots.delete(this.slots.keys().next().value!);
    const value = load().catch((error) => {
      // 进行中的旧查询失败不能清掉其后一次刷新得到的新快照。
      if (this.slots.get(key)?.value === value) this.slots.delete(key);
      throw error;
    });
    this.slots.set(key, { value, until: now + MAX_AGE });
    return value;
  }
}

type Slot = { until: number; ranked: Candidate[] };
const scores = new WeakMap<readonly NewsItem[], Map<string, Slot>>();

// 数组引用标识同一份公开快照。新快照即使记录数相同，也不会命中旧排序。
export function publicRanking(
  items: NewsItem[],
  codes: string[],
  range: number,
  now = Date.now(),
) {
  let cache = scores.get(items);
  if (!cache) {
    cache = new Map();
    scores.set(items, cache);
  }
  const key = range + ":" + codes.join(",");
  const hit = cache.get(key);
  if (hit && now < hit.until) return hit.ranked;
  const ranked = rankCandidates(items, codes, range, now);
  // 关注窗口边沿。不能把刚刚过期的旧报道再保留一个缓存周期。
  const span = range * 86_400_000;
  let until = now + MAX_AGE;
  for (const row of items) {
    const date = Date.parse(row.date);
    const first = date - 3_600_000;
    if (first > now) until = Math.min(until, first);
    if (date + span >= now) until = Math.min(until, date + span + 1);
  }
  if (cache.size >= 24) cache.delete(cache.keys().next().value!);
  cache.set(key, { ranked, until });
  return ranked;
}
