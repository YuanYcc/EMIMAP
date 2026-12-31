import { useState } from "react";
import {
  ArrowDown,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  CircleMinus,
  Gauge,
  SlidersHorizontal,
} from "lucide-react";
import { dateUTC } from "@/lib/client/api";
import { orbitWindows, type OrbitWindow } from "@/lib/console/model";
import {
  categories,
  defaultView,
  type Category,
  type QuotaView,
  type planQuotas,
} from "@/lib/console/orbit-planning";
import styles from "./orbit-overview.module.css";

type Plan = ReturnType<typeof planQuotas>;
const icons = {
  enough: CheckCircle2,
  low: Gauge,
  uncertain: CircleHelp,
  none: CircleMinus,
};

export function windowId(index: number, period: OrbitWindow) {
  return "orbit-window-" + index + "-" + period;
}

function locate(id: string) {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "center" });
}

export function percentage(value: number) {
  if (value > 0 && value < 0.01) return "<0.01%";
  return Number(value.toFixed(2)) + "%";
}

const localTime = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function OrbitOverview({
  plan,
  view,
  change,
}: {
  plan: Plan;
  view: QuotaView;
  change: (view: QuotaView) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const resets = expanded ? plan.resets : plan.resets.slice(0, 3);
  return (
    <>
      <section
        className={"em-panel ops-panel " + styles.overview}
        aria-label="按额度筛选"
      >
        <div className="em-section-title">
          <h2>
            <SlidersHorizontal />
            按额度筛选
          </h2>
          <button
            className="em-link"
            onClick={() => {
              setExpanded(false);
              change(defaultView);
            }}
          >
            重置筛选
          </button>
        </div>
        <div className={styles.search}>
          <input
            className="em-control"
            type="search"
            aria-label="搜索工具"
            placeholder="搜索工具"
            maxLength={60}
            value={view.query}
            onChange={(e) => change({ ...view, query: e.target.value })}
          />
          <button
            className="em-btn"
            aria-pressed={view.detected}
            onClick={() => change({ ...view, detected: !view.detected })}
          >
            仅已检测
          </button>
        </div>
        <label className={styles.minimum}>
          最低剩余额度
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            aria-label="最低剩余额度"
            aria-valuetext={view.minimum + "%"}
            value={view.minimum}
            onChange={(e) =>
              change({ ...view, minimum: e.target.valueAsNumber })
            }
          />
          <strong>{view.minimum}%</strong>
        </label>
        <div
          className={styles.categories}
          role="group"
          aria-label="按额度状态筛选"
        >
          {(Object.keys(categories) as Category[]).map((key) => {
            const Icon = icons[key];
            return (
              <button
                key={key}
                aria-pressed={view.filter === key}
                data-category={key}
                onClick={() =>
                  change({ ...view, filter: view.filter === key ? null : key })
                }
              >
                <span>
                  <Icon size={15} />
                  {categories[key]}
                </span>
                <strong>{plan.counts[key]}</strong>
              </button>
            );
          })}
        </div>
        <div className={styles.result}>
          <p className="em-note">
            所有适用周期均需有近期读数才能达标。剩余 ≤1% 始终算作不足。
          </p>
          <button className="em-link" onClick={() => locate("orbit-tools")}>
            <span aria-live="polite">查看 {plan.visible} 项</span>
            <ArrowDown size={14} />
          </button>
        </div>
      </section>
      <section
        className={"em-panel ops-panel " + styles.overview}
        aria-label="即将重置"
      >
        <div className="em-section-title">
          <h2>
            <CalendarClock />
            即将重置 <small>{plan.resets.length} 次</small>
          </h2>
          <select
            className={"em-control " + styles.range}
            aria-label="重置时间范围"
            value={view.hours}
            onChange={(e) =>
              change({
                ...view,
                hours: Number(e.target.value) as QuotaView["hours"],
              })
            }
          >
            <option value={6}>未来 6 小时</option>
            <option value={24}>未来 24 小时</option>
            <option value={168}>未来 7 天</option>
          </select>
        </div>
        {plan.resets.length ? (
          <>
            <ol className={styles.upcoming} data-expanded={expanded}>
              {resets.map(({ index, period, name, at, remaining }) => {
                const utc = new Date(at).toISOString();
                return (
                  <li key={windowId(index, period)}>
                    <button onClick={() => locate(windowId(index, period))}>
                      <time dateTime={utc} title={dateUTC(utc)}>
                        {localTime.format(at)}
                      </time>
                      <span>
                        <strong>{name}</strong>
                        <small>
                          {orbitWindows[period]} · 剩余 {percentage(remaining)}
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className={styles.result}>
              <p className="em-note">本地时间 · 点选可查看对应周期</p>
              {plan.resets.length > 3 && (
                <button
                  className="em-link"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? "收起" : "展开全部 " + plan.resets.length + " 项"}
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="ops-empty">
            {plan.visible
              ? "所选时段内没有可确认的重置。只计入近期读数明确给出的重置时间。"
              : "当前筛选没有匹配的工具。"}
          </p>
        )}
      </section>
    </>
  );
}
