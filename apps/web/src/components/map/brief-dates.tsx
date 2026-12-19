import type { Period } from "@/lib/news/reading";

export function BriefDates({
  buckets,
  active,
  choose,
}: {
  buckets: Period[];
  active?: Period;
  choose: (period?: Period) => void;
}) {
  if (!buckets.length) return null;
  const max = Math.max(...buckets.map((range) => range.count));
  const first = buckets[0]!.start,
    last = buckets.at(-1)!.end;
  return (
    <div className="brief-periods">
      <div>
        <strong>入选日期分布</strong>
        <span>按事件或发布日期</span>
      </div>
      <div
        className="brief-bars"
        role="group"
        aria-label="按日期筛选已入选的报道"
      >
        {buckets.map((range) => {
          const selected = range.start === active?.start;
          const description = range.caption + "，" + range.count + " 条";
          return (
            <button
              key={range.start}
              type="button"
              aria-label={
                (selected ? "取消日期筛选 " : "筛选日期 ") + description
              }
              title={description}
              aria-pressed={selected}
              disabled={!range.count}
              onClick={() => choose(selected ? undefined : range)}
            >
              {!!range.count && <span>{range.count}</span>}
              <i
                style={{
                  height:
                    Math.max(2, Math.round((range.count / max) * 26)) + "px",
                }}
              />
            </button>
          );
        })}
      </div>
      <div className="brief-axis">
        <time dateTime={first}>{first}</time>
        <time dateTime={last}>{last}</time>
      </div>
    </div>
  );
}
