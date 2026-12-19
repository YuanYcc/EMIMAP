import type { CountryBrief } from "@omnikit/shared";

type Headline = CountryBrief["articles"][number];
const dayMs = 86_400_000;
const day = (entry: Pick<Headline, "date">) =>
  Date.parse(entry.date.slice(0, 10)) / dayMs;
const iso = (d: number) => new Date(d * dayMs).toISOString().slice(0, 10);

export interface Period {
  start: string;
  end: string;
  caption: string;
  count: number;
}
// 按已入选条目的 UTC 自然日分组。保留空档，不根据十条选读推算每日新闻总量。
export function periods(articles: Pick<Headline, "date">[]): Period[] {
  const days = articles.map(day).filter(Number.isFinite);
  if (days.length <= 1) return [];
  const first = Math.min(...days),
    last = Math.max(...days);
  if (first === last) return [];
  const step = Math.ceil((last - first + 1) / 7);
  const sameYear = iso(first).slice(0, 4) === iso(last).slice(0, 4);
  const short = (s: string) => (sameYear ? s.slice(5) : s);
  const buckets: Period[] = [];
  for (let i = first; i <= last; i += step) {
    const start = iso(i),
      end = iso(Math.min(i + step - 1, last));
    buckets.push({
      start,
      end,
      caption: short(start) + (end === start ? "" : " 至 " + short(end)),
      count: 0,
    });
  }
  for (const d of days) buckets[Math.floor((d - first) / step)]!.count++;
  return buckets;
}
export type ReaderFilter = {
  topic: string;
  region: string;
  search: string;
  latest: boolean;
  period?: Period;
};
const normalize = (text: string) =>
  text.normalize("NFKC").toLocaleLowerCase("zh-Hans");
export function visibleArticles(
  articles: Headline[],
  options: ReaderFilter,
  translated: Map<string, string>,
) {
  const { topic, region, search, latest, period } = options;
  const words = normalize(search.trim()).split(/\s+/).filter(Boolean);
  const result = articles
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => {
      if (
        (region && !a.regions.includes(region)) ||
        (topic && topic !== a.topic)
      )
        return false;
      const date = a.date.slice(0, 10);
      if (period && (date < period.start || date > period.end)) return false;
      if (!words.length) return true;
      const text = normalize(
        [
          a.title,
          translated.get(a.id),
          a.source,
          a.publisher,
          a.author,
          a.topic,
          date,
        ].join(" "),
      );
      return words.every((word) => text.includes(word));
    });
  // 顺序只作用于阅读区，原始名次 i 用于展示与关联判断。
  if (latest)
    result.sort(
      (x, y) => Date.parse(y.a.date) - Date.parse(x.a.date) || x.i - y.i,
    );
  return result;
}
