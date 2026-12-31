"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  Clock3,
  NotebookPen,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { useCapture } from "@/components/library/capture";
import { calendarText } from "@/lib/client/calendar";
import { downloadText } from "@/lib/client/api";
import type { ComparePlace } from "@/lib/geo/drawing";
import {
  availableZones,
  bestStarts,
  clockMinutes,
  evaluateMeeting,
  guessZone,
  instantsAt,
  localTime,
  offsetText,
  slotLabels,
  validWall,
  type Rules,
} from "@/lib/geo/meeting";
import styles from "./meeting.module.css";

const defaults: Rules = {
  duration: 30,
  from: 540,
  until: 1080,
  weekends: false,
};
const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
const weekdaysText = (index: number) => "周" + weekdays[index];
const roundNow = () => Math.ceil(Date.now() / 900000) * 900000;
const defaultTitle = "跨区协作";
function display(n: number, zone: string) {
  const time = localTime(n, zone);
  return time.day + " " + weekdaysText(time.weekday) + " " + time.clock;
}
function describeInterval(row: ReturnType<typeof evaluateMeeting>[number]) {
  const { start, end } = row;
  return (
    start.clock +
    " – " +
    (end.day === start.day ? "" : end.day.slice(5) + " ") +
    end.clock
  );
}
function describeOffsets({
  start,
  end,
}: ReturnType<typeof evaluateMeeting>[number]) {
  return (
    offsetText(start.offset) +
    (start.offset !== end.offset ? " → " + offsetText(end.offset) : "")
  );
}
function prepare(at: number, ref: string) {
  const { day, clock } = localTime(at, ref);
  return { day, clock, at };
}

export default function MeetingPlanner({
  points,
  initialAt,
  onClose,
}: {
  points: ComparePlace[];
  initialAt?: number;
  onClose: () => void;
}) {
  const capture = useCapture();
  const guessed = useMemo(() => points.map(guessZone), [points]);
  const [zones, setZones] = useState(() => guessed.map((g) => g.zone));
  const [base, setBase] = useState(0);
  const ref = zones[base] ?? "UTC";
  const [wall, setWall] = useState(() => prepare(initialAt ?? roundNow(), ref));
  const [rules, configure] = useState(defaults);
  const [title, name] = useState(defaultTitle);
  const [editing, edit] = useState(-1);
  const [error, warn] = useState("");
  const options = useMemo(
    () => availableZones(guessed.map((g) => g.zone)),
    [guessed],
  );
  const choices = useMemo(
    () => instantsAt(wall.day, wall.clock, ref),
    [wall.day, wall.clock, ref],
  );
  const at =
    choices.length === 1 ? choices[0] : choices.find((t) => t === wall.at);
  const rows = useMemo(
    () => (at === undefined ? [] : evaluateMeeting(at, zones, rules)),
    [zones, at, rules],
  );
  const count = rows.filter((r) => r.status === "ok").length;
  const slots = useMemo(
    () => (at === undefined ? [] : bestStarts(at, zones, rules)),
    [zones, at, rules],
  );
  const valid = rules.until - rules.from >= rules.duration;
  const conflict = zones.length - (slots[0]?.count ?? 0);

  function choose(n: number) {
    warn("");
    setWall(prepare(n, ref));
  }
  function setReference(next: number) {
    if (at !== undefined) setWall(prepare(at, zones[next] ?? "UTC"));
    setBase(next);
  }
  function changeZone(i: number, zone: string) {
    if (at !== undefined && i === base) setWall(prepare(at, zone));
    setZones((old) =>
      old.map((current, index) => (i === index ? zone : current)),
    );
  }
  function save(ics: boolean) {
    if (at === undefined || !valid) return;
    try {
      if (ics) {
        const file = calendarText([
          {
            start: at,
            title: title.trim() || defaultTitle,
            duration: rules.duration,
          },
        ]);
        downloadText(
          "EMIMAP-meeting-" + new Date(at).toISOString().slice(0, 10) + ".ics",
          file,
          "text/calendar",
        );
      } else {
        const text = [
          display(at, "UTC") + " UTC · " + rules.duration + " 分钟",
          "工作时段 " +
            clockMinutes(rules.from) +
            "–" +
            clockMinutes(rules.until) +
            (rules.weekends ? "，含周末" : "，周一至周五"),
          "",
          ...rows.map(
            (r, i) =>
              i +
              1 +
              ". " +
              points[i]!.name +
              " · " +
              r.start.day +
              " " +
              weekdaysText(r.start.weekday) +
              " " +
              describeInterval(r) +
              " · " +
              r.zone +
              " (" +
              describeOffsets(r) +
              ") · " +
              slotLabels[r.status],
          ),
          "",
          "各地时刻由时区规则换算，请核对实际安排。",
        ].join("\n");
        onClose();
        capture({
          source: { kind: "note" },
          title: (title.trim() || defaultTitle) + " · " + wall.day,
          note: text,
        });
      }
    } catch {
      warn("请核对标题和日期，或检查是否允许导出文件。");
    }
  }
  return (
    <Dialog
      id="geo-meeting"
      titleId="geo-meeting-title"
      className={styles.panel}
      onClose={onClose}
    >
      <header className={styles.head}>
        <h2 id="geo-meeting-title">
          <Clock3 size={21} />
          跨时区排期
        </h2>
        <button
          className="em-icon-btn"
          aria-label="关闭排期"
          data-initial-focus
          onClick={onClose}
        >
          <X />
        </button>
      </header>
      <div className={styles.body}>
        <div className={styles.setup}>
          <label className="em-label">
            基准地点
            <select
              className="em-control"
              value={base}
              onChange={(e) => setReference(+e.target.value)}
            >
              {points.map((p, i) => (
                <option key={i} value={i}>
                  {i + 1}. {p.name} · {zones[i]}
                </option>
              ))}
              <option value="-1">UTC · 世界协调时</option>
            </select>
          </label>
          <label className="em-label">
            开始日期
            <input
              className="em-control"
              type="date"
              min="1000-01-01"
              max="9999-12-31"
              value={wall.day}
              onChange={(e) =>
                setWall({ ...wall, day: e.target.value, at: NaN })
              }
            />
          </label>
          <label className="em-label">
            开始时间
            <input
              className="em-control"
              type="time"
              value={wall.clock}
              onChange={(e) =>
                setWall({ ...wall, clock: e.target.value, at: NaN })
              }
            />
          </label>
          <label className="em-label">
            持续时间
            <select
              className="em-control"
              value={rules.duration}
              onChange={(e) =>
                configure({ ...rules, duration: +e.target.value })
              }
            >
              {[15, 30, 45, 60, 90, 120].map((n) => (
                <option value={n} key={n}>
                  {n} 分钟
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className={styles.bar}>
          <div className={styles.controls}>
            <button
              className="em-btn em-small"
              disabled={at === undefined}
              onClick={() => at !== undefined && choose(at - 3600000)}
              aria-label="提前一小时"
            >
              <ArrowLeft />
            </button>
            <button
              className="em-btn em-small"
              onClick={() => choose(roundNow())}
            >
              回到现在
            </button>
            <button
              className="em-btn em-small"
              disabled={at === undefined}
              onClick={() => at !== undefined && choose(at + 3600000)}
              aria-label="推后一小时"
            >
              <ArrowRight />
            </button>
          </div>
          <span role="status">
            {at !== undefined ? display(at, "UTC") + " UTC" : "请核对基准时间"}
          </span>
        </div>
        {!choices.length && (
          <p className="em-alert" role="alert">
            {validWall(wall.day, wall.clock)
              ? "该地时钟跳过了这个时间，请换一个开始时间。"
              : "请填写有效的日期和时间。"}
          </p>
        )}
        {choices.length > 1 && (
          <div className={styles.overlap}>
            <strong>
              该地时钟回拨，这个时间出现了两次。请选择对应的 UTC 时刻。
            </strong>
            {choices.map((t) => (
              <button
                key={t}
                className={"em-btn em-small" + (t === at ? " em-soft" : "")}
                aria-pressed={at === t}
                onClick={() => choose(t)}
              >
                {display(t, "UTC")} UTC · {offsetText(localTime(t, ref).offset)}
              </button>
            ))}
          </div>
        )}
        <section className={styles.summary}>
          <div className={styles.bar}>
            <h3>
              {valid && at !== undefined
                ? count + " / " + points.length + " 地符合工作时段"
                : "工作时段"}
            </h3>
            <span>按各地本地时间计算</span>
          </div>
          <div className={styles.hours}>
            <select
              className="em-control"
              aria-label="工作开始"
              value={rules.from}
              onChange={(e) => configure({ ...rules, from: +e.target.value })}
            >
              {Array.from({ length: 24 }, (_, i) => (
                <option key={i} value={i * 60}>
                  {clockMinutes(i * 60)}
                </option>
              ))}
            </select>
            <span>至</span>
            <select
              className="em-control"
              aria-label="工作结束"
              value={rules.until}
              onChange={(e) => configure({ ...rules, until: +e.target.value })}
            >
              {Array.from({ length: 24 }, (_, i) => (
                <option key={i} value={(i + 1) * 60}>
                  {clockMinutes((i + 1) * 60)}
                </option>
              ))}
            </select>
            <label>
              <input
                type="checkbox"
                checked={rules.weekends}
                onChange={(e) =>
                  configure({ ...rules, weekends: e.target.checked })
                }
              />
              含周末
            </label>
          </div>
          {!valid ? (
            <p role="alert" className="em-alert">
              结束时间须晚于开始时间，且足以容纳完整日程。
            </p>
          ) : (
            at !== undefined && (
              <>
                <p className="em-note">
                  {slots.length
                    ? (conflict === 0
                        ? "未来 7 天有共同工作时段"
                        : "未来 7 天无共同工作时段，最多 " +
                          slots[0]!.count +
                          " 地符合") +
                      "。下列开始时间以" +
                      (base < 0 ? " UTC" : points[base]!.name) +
                      "为准，点选即可换算。"
                    : "按 15 分钟间隔检查，未来 7 天没有符合的开始时间。"}
                </p>
                <div
                  className={styles.choices}
                  role="group"
                  aria-label="建议开始时间"
                >
                  {slots.map((c) => (
                    <button
                      key={c.at}
                      className={
                        "em-btn em-small" + (c.at === at ? " em-soft" : "")
                      }
                      aria-pressed={c.at === at}
                      title={display(c.at, "UTC") + " UTC"}
                      onClick={() => choose(c.at)}
                    >
                      {display(c.at, ref).slice(5)}
                    </button>
                  ))}
                </div>
              </>
            )
          )}
        </section>
        <ol className={styles.places} aria-label="各地时间">
          {points.map((p, i) => {
            const row = rows[i],
              zone = zones[i]!,
              auto = guessed[i]!;
            return (
              <li key={i}>
                <div className={styles.station}>
                  <b>{i + 1}</b>
                  <div>
                    <strong>{p.name}</strong>
                    <small>
                      {zone}
                      <span>
                        {zone !== auto.zone
                          ? " · 手动"
                          : auto.uncertain
                            ? " · 需核对"
                            : " · 推算"}
                      </span>
                    </small>
                  </div>
                </div>
                {row && (
                  <div className={styles.local}>
                    <strong>{describeInterval(row)}</strong>
                    <small>
                      {row.start.day.slice(5)} {weekdaysText(row.start.weekday)}{" "}
                      · {describeOffsets(row)}
                    </small>
                  </div>
                )}
                <div className={styles.edit}>
                  {row && valid && (
                    <span
                      className={
                        "em-tag" + (row.status === "ok" ? " good" : "")
                      }
                    >
                      {slotLabels[row.status]}
                    </span>
                  )}
                  <button
                    className="em-icon-btn"
                    title="校正时区"
                    aria-label={"校正时区 " + p.name}
                    aria-expanded={editing === i}
                    onClick={() => edit(editing === i ? -1 : i)}
                  >
                    <SlidersHorizontal />
                  </button>
                </div>
                {editing === i && (
                  <div className={styles.override}>
                    <label className="em-label">
                      时区 · {p.name}
                      <select
                        className="em-control"
                        value={zone}
                        onChange={(e) => changeZone(i, e.target.value)}
                      >
                        {options.map((id) => (
                          <option value={id} key={id}>
                            {id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="em-btn em-small"
                      onClick={() => changeZone(i, auto.zone)}
                    >
                      恢复推算
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <p className="em-note">
          时区由坐标离线推算，海域、极区和边界附近请手动核对。夏令时按设备的时区数据换算。推荐时段不考虑节假日或个人日历。
        </p>
        <label className="em-label">
          日程标题
          <input
            className="em-control"
            value={title}
            maxLength={90}
            placeholder={defaultTitle}
            onChange={(e) => name(e.target.value)}
          />
        </label>
        <p className="em-note">
          日历文件仅含标题和时间。笔记还会保留各地名称和换算结果。不会发送邀请。
        </p>
        {error && (
          <p role="alert" className="em-alert">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <button
            disabled={at === undefined || !valid}
            className="em-btn"
            onClick={() => save(false)}
          >
            <NotebookPen />
            存为笔记
          </button>
          <button
            disabled={at === undefined || !valid}
            className="em-btn em-primary"
            onClick={() => save(true)}
          >
            <CalendarPlus />
            导出日历 ICS
          </button>
        </div>
      </div>
    </Dialog>
  );
}
