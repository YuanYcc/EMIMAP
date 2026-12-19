import type { NewsItem } from "@omnikit/shared";
import { type Candidate, CandidateIndex } from "./rank";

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
    if (cached && now >= cached.until - MAX_AGE && now < cached.until)
      return cached.value;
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

type Slot = { since: number; until: number; ranked: Candidate[] };
const scores = new WeakMap<
  readonly NewsItem[],
  { index: CandidateIndex; cache: Map<string, Slot> }
>();

// 数组引用标识同一份公开快照。新快照即使记录数相同，也不会命中旧排序。
export function publicRanking(
  items: NewsItem[],
  codes: string[],
  range: number,
  now = Date.now(),
) {
  let snapshot = scores.get(items);
  if (!snapshot) {
    snapshot = { index: new CandidateIndex(items), cache: new Map() };
    scores.set(items, snapshot);
  }
  const { index, cache } = snapshot;
  const key = range + ":" + codes.join(",");
  const hit = cache.get(key);
  if (hit && now >= hit.since && now < hit.until) return hit.ranked;
  const { ranked, nextChange } = index.rank(codes, range, now);
  const until = Math.min(now + MAX_AGE, nextChange);
  if (cache.size >= 24) cache.delete(cache.keys().next().value!);
  cache.set(key, { ranked, since: now, until });
  return ranked;
}
