"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Clock3,
  RotateCcw,
  Route,
  X,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { localTime, offsetText } from "@/lib/geo/local-time";
import {
  cityDay,
  relativeDay,
  readClocks,
  replaceCity,
  quarter,
  type City,
} from "@/lib/home/clocks";
import styles from "./clock-studio.module.css";

function clockLabel(t: ReturnType<typeof localTime>) {
  return (
    t.day.slice(5).replace("-", "/") +
    " 周" +
    "日一二三四五六"[t.weekday] +
    " " +
    t.clock
  );
}

function TimeBand({
  slots,
  zone,
  at,
}: {
  slots: number[];
  zone: string;
  at: number;
}) {
  const times = useMemo(
    () => slots.map((t) => localTime(t, zone)),
    [slots, zone],
  );
  return (
    <div className={styles.band} aria-hidden>
      {times.map((t, i) => (
        <i
          key={slots[i]}
          data-work={t.minute >= 540 && t.minute < 1080}
          data-hour={t.minute % 60 === 0}
          data-day={t.minute === 0}
          data-selected={slots[i] === at}
          title={clockLabel(t)}
        />
      ))}
    </div>
  );
}

export default function ClockStudio({
  cities,
  initial,
  initialAt,
  onSave,
  onPlan,
  onClose,
}: {
  cities: City[];
  initial: City[];
  initialAt: number;
  onSave: (cities: City[]) => void;
  onPlan: (cities: City[], at: number) => void;
  onClose: () => void;
}) {
  const [chosen, choose] = useState(initial);
  const [at, select] = useState(initialAt);
  const base = chosen[0]!;
  const time = localTime(at, base.zone);
  const slots = useMemo(() => cityDay(at, base.zone), [at, base.zone]);
  const index = slots.indexOf(at);
  const work = chosen.filter((c) => {
    const { minute } = localTime(at, c.zone);
    return minute >= 540 && minute < 1080;
  }).length;
  return (
    <Dialog
      id="world-clocks"
      titleId="clocks-title"
      className={styles.dialog}
      onClose={onClose}
    >
      <header className={styles.head}>
        <h2 id="clocks-title">
          <Clock3 size={20} />
          世界时钟
        </h2>
        <button
          className="em-icon-btn"
          aria-label="关闭世界时钟"
          onClick={onClose}
          data-initial-focus
        >
          <X />
        </button>
      </header>
      <div className={styles.body}>
        <div className={styles.date}>
          <strong>
            {time.day} · {base.name}
          </strong>
          <div>
            <button
              aria-label="前移 24 小时"
              className="em-icon-btn"
              onClick={() => select(at - 86400000)}
            >
              <ArrowLeft />
            </button>
            <button
              className="em-btn"
              onClick={() => select(Math.ceil(Date.now() / quarter) * quarter)}
            >
              回到现在
            </button>
            <button
              aria-label="后移 24 小时"
              className="em-icon-btn"
              onClick={() => select(at + 86400000)}
            >
              <ArrowRight />
            </button>
          </div>
        </div>
        <div className={styles.chart}>
          <div className={styles.legend}>
            <span>
              <i />
              09:00–18:00 当地时间
            </span>
            <strong>{work} / 3 城市在时段内</strong>
          </div>
          {chosen.map((city, i) => {
            const t = localTime(at, city.zone);
            return (
              <div className={styles.row} key={i}>
                <div className={styles.place}>
                  <select
                    aria-label={i === 0 ? "基准城市" : "城市 " + (i + 1)}
                    className="em-control"
                    value={city.id}
                    onChange={(e) =>
                      choose(
                        replaceCity(
                          chosen,
                          i,
                          cities.find((c) => c.id === e.target.value)!,
                        ),
                      )
                    }
                  >
                    {cities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <small>{offsetText(t.offset)}</small>
                </div>
                <div className={styles.stamp}>
                  <small>
                    {t.day.slice(5).replace("-", "/")} ·{" "}
                    {i === 0 ? "基准" : relativeDay(t.day, time.day)}
                  </small>
                  <b>{t.clock}</b>
                </div>
                <TimeBand slots={slots} zone={city.zone} at={at} />
              </div>
            );
          })}
          <div className={styles.adjust}>
            <div className={styles.shift}>
              <button
                aria-label="前移一刻钟"
                className="em-icon-btn"
                onClick={() => select(at - quarter)}
              >
                <ArrowLeft />
              </button>
              <span>15 分钟</span>
              <button
                aria-label="后移一刻钟"
                className="em-icon-btn"
                onClick={() => select(at + quarter)}
              >
                <ArrowRight />
              </button>
            </div>
            <div className={styles.scale}>
              <input
                aria-label={"调整" + base.name + "时间"}
                type="range"
                min={0}
                max={slots.length - 1}
                value={index}
                aria-valuetext={chosen
                  .map(
                    (c) =>
                      c.name +
                      " " +
                      clockLabel(localTime(at, c.zone)) +
                      " " +
                      offsetText(localTime(at, c.zone).offset),
                  )
                  .join("，")}
                onChange={(e) => select(slots[+e.target.value] ?? at)}
              />
              <div aria-hidden>
                {[0, 0.25, 0.5, 0.75, 1].map((p) => (
                  <span key={p}>
                    {
                      localTime(
                        slots[
                          Math.min(
                            slots.length - 1,
                            Math.round(p * slots.length),
                          )
                        ]!,
                        base.zone,
                      ).clock
                    }
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
        {slots.length !== 96 && (
          <p role="status">
            当天有时钟调整，全日 {slots.length / 4} 小时。重复时刻请核对 UTC
            偏移。
          </p>
        )}
        <p>
          第一行是基准城市。选中已有城市会交换位置。排期会沿用所选时刻，规划路线只带入三座城市。
        </p>
        <div className={styles.preference}>
          <button
            className="em-link"
            onClick={() => choose(readClocks(cities, null))}
          >
            <RotateCcw size={14} />
            恢复默认城市
          </button>
          <button className="em-btn em-soft" onClick={() => onSave(chosen)}>
            保存为首页时钟
          </button>
        </div>
        <div className={styles.actions}>
          <Link
            prefetch={false}
            className="em-btn"
            href={
              "/map?panel=route&cities=" + chosen.map((c) => c.id).join(",")
            }
          >
            <Route />
            规划三地路线
          </Link>
          <button
            className="em-btn em-primary"
            onClick={() => onPlan(chosen, at)}
          >
            <CalendarClock />
            跨时区排期
          </button>
        </div>
      </div>
    </Dialog>
  );
}
