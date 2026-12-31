import { useMemo, useState } from "react";
import { ArrowRight, CalendarPlus, Globe2, Save, Timer, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { downloadText } from "@/lib/client/api";
import {
  availableZones,
  guessZone,
  instantsAt,
  localTime,
  offsetText,
  validWall,
} from "@/lib/geo/meeting";
import { emptyStop, type TripDraft } from "@/lib/geo/trip-draft";
import type { RoutePlan } from "@/lib/geo/route-io";
import { routeLegs } from "@/lib/geo/route-metrics";
import {
  exampleMinutes,
  EXAMPLE_KMH,
  MAX_STAY,
  MAX_TRAVEL,
  tripCalendar,
  tripTimeline,
  validMinutes,
} from "@/lib/geo/trip-timeline";
import styles from "./trip-timeline.module.css";

function elapsed(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return (hours ? hours + "小时" : "") + (rest || !hours ? rest + "分" : "");
}

function dayLabel(days: number) {
  if (days === 0) return "同日";
  if (days === 1) return "次日";
  if (days === -1) return "前一天";
  return (days > 0 ? "+" : "−") + Math.abs(days) + " 天";
}

function Station({
  name,
  time,
  days,
}: {
  name: string;
  time?: ReturnType<typeof localTime>;
  days?: number;
}) {
  return (
    <div className={styles.station}>
      <span>{name}</span>
      <div>
        <strong>{time?.clock ?? "—"}</strong>
        {time && <small>{offsetText(time.offset)}</small>}
      </div>
      <div>
        <small>{time?.day ?? "待核对"}</small>
        {days !== undefined && (
          <small className={days ? styles.changed : undefined}>
            {dayLabel(days)}
          </small>
        )}
      </div>
    </div>
  );
}

function MinutesInput({
  index,
  value,
  stay = false,
  estimated = false,
  onChange,
}: {
  index: number;
  value: string;
  stay?: boolean;
  estimated?: boolean;
  onChange: (text: string) => void;
}) {
  const label = stay ? "到站停留" : "在途用时";
  const min = stay ? 0 : 1;
  const max = stay ? MAX_STAY : MAX_TRAVEL;
  const valid = validMinutes(parseMinutes(value), stay);
  const hint = "trip-" + (stay ? "stay-" : "travel-") + index;
  return (
    <label className={"em-label " + styles.minutes}>
      {label}（分）
      <input
        className="em-control"
        aria-label={"第 " + (index + 1) + " 段" + label + "（分）"}
        aria-describedby={hint}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        required
        value={value}
        aria-invalid={!valid}
        onChange={(e) => onChange(e.target.value)}
      />
      <small id={hint}>
        {valid
          ? (estimated ? "估算 " : "") + elapsed(+value)
          : min + "–" + max + " 整数"}
      </small>
    </label>
  );
}

// 空白停留也需明确填写，以免编辑过程中按零分钟生成日历。
const parseMinutes = (text: string) =>
  /^\d+$/.test(text) ? Number(text) : NaN;

export default function TripTimeline({
  current,
  initial,
  review,
  onClose,
}: {
  current: RoutePlan;
  initial?: TripDraft;
  review?: string;
  onClose: (draft?: TripDraft, saveLocal?: boolean) => void;
}) {
  const { points, mode } = current;
  const guessed = useMemo(() => points.map(guessZone), [points]);
  const [editing, edit] = useState<number | null>(null);
  const [draft, setDraft] = useState<TripDraft>(() => {
    if (initial) return initial;
    const { day, clock } = localTime(
      Math.ceil(Date.now() / 900000) * 900000,
      guessed[0]!.zone,
    );
    return { day, clock, choice: null, stops: points.map(emptyStop) };
  });
  const [edited, setEdited] = useState(false);
  const { stops } = draft;
  const zones = stops.map((s, i) => s.zone ?? guessed[i]!.zone);
  const origin = zones[0]!;
  const zoneOptions = useMemo(
    () =>
      availableZones([
        ...guessed.map((g) => g.zone),
        ...(initial?.stops.flatMap((s) => (s.zone ? [s.zone] : [])) ?? []),
      ]),
    [guessed, initial],
  );
  const legs = useMemo(() => routeLegs(points, mode), [points, mode]);
  const inputs = legs.map(({ from, to, km }, i) => ({
    to,
    duration: stops[from]!.travel ?? String(exampleMinutes(km)),
    stay: i === legs.length - 1 ? "0" : stops[to]!.stay,
  }));
  function close() {
    onClose(edited ? draft : initial);
  }
  function patch(next: Partial<TripDraft>) {
    setEdited(true);
    setDraft({ ...draft, ...next });
  }
  const [names, setNames] = useState(false);
  const [error, warn] = useState("");
  const choices = useMemo(
    () => instantsAt(draft.day, draft.clock, origin),
    [draft.day, draft.clock, origin],
  );
  const at =
    choices.length === 1 ? choices[0] : choices.find((t) => t === draft.choice);
  const timings = inputs.map(({ duration, stay }) => ({
    duration: parseMinutes(duration),
    stay: parseMinutes(stay),
  }));
  const trip =
    at === undefined ? null : tripTimeline(at, zones, mode === "loop", timings);
  const last = trip?.legs.at(-1);
  const badMinutes = timings.some(
    (t) => !validMinutes(t.duration, false) || !validMinutes(t.stay, true),
  );

  function changeZone(index: number, zone: string | null) {
    patch({
      choice: index ? draft.choice : null,
      stops: stops.map((s, i) => (i === index ? { ...s, zone } : s)),
    });
  }
  function update(index: number, field: "duration" | "stay", text: string) {
    const stop = field === "duration" ? index : legs[index]!.to;
    const value = field === "duration" ? { travel: text } : { stay: text };
    patch({
      stops: stops.map((s, i) => (i === stop ? { ...s, ...value } : s)),
    });
  }
  function save() {
    if (!trip) return;
    try {
      warn("");
      downloadText(
        "EMIMAP-trip-" + draft.day + ".ics",
        tripCalendar(trip, names ? points.map((p) => p.name) : undefined),
        "text/calendar",
      );
    } catch {
      warn("未能导出日历，请检查浏览器是否允许下载文件。");
    }
  }

  return (
    <Dialog
      id="geo-trip-timeline"
      titleId="geo-trip-title"
      className={styles.panel}
      onClose={close}
    >
      <header className={styles.head}>
        <h2 id="geo-trip-title">
          <Timer size={21} />
          行程时间轴
        </h2>
        <button
          className="em-icon-btn"
          aria-label="关闭行程时间轴"
          data-initial-focus
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className={styles.body}>
        {review && <p className="em-info">{review}</p>}
        <div className={styles.setup}>
          <label className="em-label">
            出发日期
            <input
              className="em-control"
              type="date"
              min="1000-01-01"
              max="9999-12-31"
              value={draft.day}
              onChange={(e) => patch({ day: e.target.value, choice: null })}
            />
          </label>
          <label className="em-label">
            出发时间
            <input
              className="em-control"
              type="time"
              value={draft.clock}
              onChange={(e) => patch({ clock: e.target.value, choice: null })}
            />
          </label>
          <div className={styles.origin}>
            <span>{points[0]!.name} 当地时间</span>
            <strong>{origin}</strong>
          </div>
          <button
            className="em-btn"
            aria-expanded={editing !== null}
            onClick={() => edit(editing === null ? 0 : null)}
          >
            <Globe2 />
            核对时区
          </button>
        </div>
        {editing !== null && (
          <div className={styles.zones}>
            <label className="em-label">
              行程地点
              <select
                className="em-control"
                value={editing}
                onChange={(e) => edit(+e.target.value)}
              >
                {points.map((p, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {p.name} · {zones[i]}
                    {zones[i] !== guessed[i]!.zone
                      ? "（手动）"
                      : guessed[i]!.uncertain
                        ? "（需核对）"
                        : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="em-label">
              当地时区
              <select
                className="em-control"
                value={zones[editing]}
                onChange={(e) => changeZone(editing, e.target.value)}
              >
                {zoneOptions.map((zone) => (
                  <option key={zone}>{zone}</option>
                ))}
              </select>
            </label>
            <button
              className="em-btn"
              onClick={() => changeZone(editing, null)}
            >
              恢复推算
            </button>
            <p className="em-note">
              修改起点时区会保留填写的当地钟点，重新计算全程。其他地点只改变当地时间的显示。
            </p>
          </div>
        )}
        {!choices.length && (
          <p className="em-alert" role="alert">
            {validWall(draft.day, draft.clock)
              ? "起点时钟跳过了这个时间，请更换出发时间。"
              : "请填写有效的出发日期和时间。"}
          </p>
        )}
        {choices.length > 1 && (
          <div className={styles.overlap}>
            <strong>起点时钟回拨，这个时间出现了两次。请选择出发时刻。</strong>
            {choices.map((t) => (
              <button
                key={t}
                className="em-btn em-small"
                aria-pressed={at === t}
                onClick={() => patch({ choice: t })}
              >
                {new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC ·{" "}
                {offsetText(localTime(t, origin).offset)}
              </button>
            ))}
          </div>
        )}
        {at !== undefined && !trip && !badMinutes && (
          <p className="em-alert" role="alert">
            行程超出日历范围，请更换出发日期。
          </p>
        )}
        <section className={styles.summary} role="status">
          {trip && last ? (
            <>
              <div>
                <span>
                  {mode === "loop" ? "返回" : "抵达"} {points[last.to]!.name}
                </span>
                <strong>
                  {last.arrival.day} {last.arrival.clock}
                </strong>
              </div>
              <div>
                <span>全程 · {inputs.length} 段</span>
                <strong>
                  {elapsed(trip.travelMinutes + trip.stayMinutes)}
                </strong>
              </div>
              <div>
                <span>在途 {elapsed(trip.travelMinutes)}</span>
                <span>停留 {elapsed(trip.stayMinutes)}</span>
              </div>
            </>
          ) : (
            <p>
              {badMinutes ? "请核对各段用时和停留分钟数。" : "请确认出发时刻。"}
            </p>
          )}
        </section>
        <p className="em-note">
          示例用时按大圆距离和时速 {EXAMPLE_KMH}{" "}
          公里计算，未查询班次。请按行程单修改。时区由坐标离线推算，海域、极区和边界附近请核对。
        </p>
        <ol className={styles.legs} aria-label="各段当地时间">
          {inputs.map(({ to, duration, stay }, i) => {
            const leg = trip?.legs[i];
            return (
              <li key={i}>
                <b className={styles.index}>{i + 1}</b>
                <Station name={points[i]!.name} time={leg?.departure} />
                <ArrowRight size={17} aria-label="前往" />
                <Station
                  name={points[to]!.name}
                  time={leg?.arrival}
                  days={leg?.days}
                />
                <div className={styles.controls}>
                  <MinutesInput
                    index={i}
                    value={duration}
                    estimated={stops[i]!.travel === null}
                    onChange={(v) => update(i, "duration", v)}
                  />
                  {i < inputs.length - 1 && (
                    <MinutesInput
                      index={i}
                      value={stay}
                      stay
                      onChange={(v) => update(i, "stay", v)}
                    />
                  )}
                </div>
                {leg && (leg.stayDays !== 0 || leg.stayClockChange) && (
                  <p className={styles.notice}>
                    停留后{dayLabel(leg.stayDays)}出发
                    {leg.stayClockChange && " · 停留期间当地时钟切换"}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        <footer className={styles.actions}>
          <div>
            <label>
              <input
                type="checkbox"
                checked={names}
                onChange={(e) => setNames(e.target.checked)}
              />
              日历标题包含地名
            </label>
            <p className="em-note">
              关闭后保留本页输入。换页前请保存行程，地名选项每次重置。
            </p>
          </div>
          <button
            className="em-btn em-soft"
            onClick={() => onClose(draft, true)}
          >
            <Save />
            保存行程
          </button>
          <button className="em-btn em-primary" disabled={!trip} onClick={save}>
            <CalendarPlus />
            导出行程 ICS
          </button>
        </footer>
        {error && (
          <p role="alert" className="em-alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
