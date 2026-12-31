"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Clock3, Moon, Sun } from "lucide-react";
import { localTime } from "@/lib/geo/local-time";
import { readClocks, quarter, type City } from "@/lib/home/clocks";
import styles from "./world-clocks.module.css";

const ClockStudio = dynamic(() => import("./clock-studio"));
const MeetingPlanner = dynamic(() => import("../map/meeting-planner"));

export function WorldClocks({
  cities,
  scope,
}: {
  cities: City[];
  scope: string;
}) {
  const storage = "emimap.clocks.v1." + scope;
  const [chosen, choose] = useState(() => readClocks(cities, null));
  const [now, setNow] = useState<number>();
  const [editing, edit] = useState<number>();
  const [meeting, plan] = useState<{ points: City[]; at: number }>();
  const [temporary, setTemporary] = useState(false);

  useEffect(() => {
    function load() {
      try {
        choose(readClocks(cities, localStorage.getItem(storage)));
        setTemporary(false);
      } catch {
        /* No persistent storage. The clocks still work. */
      }
    }
    function sync(event: StorageEvent) {
      if (event.key === storage || event.key === null) load();
    }
    load();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [storage, cities]);

  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const at = Date.now();
      setNow(at);
      timer = window.setTimeout(refresh, 60_000 - (at % 60_000));
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);
  function save(next: City[]) {
    choose(next);
    try {
      localStorage.setItem(
        storage,
        JSON.stringify(next.map((city) => city.id)),
      );
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
    edit(undefined);
  }
  return (
    <>
      <div
        className={styles.dock}
        role="group"
        aria-label="当地时间与地图快捷地点"
      >
        <div className={styles.top}>
          <span>
            <Clock3 size={15} /> 世界时钟
          </span>
          <button
            onClick={() => edit(Math.ceil(Date.now() / quarter) * quarter)}
            aria-haspopup="dialog"
          >
            换算与排期 <ArrowUpRight size={15} />
          </button>
        </div>
        <div className={styles.cities}>
          {chosen.map(({ id, name, zone }) => {
            const t = now === undefined ? null : localTime(now, zone);
            const light = t && t.minute >= 360 && t.minute < 1080;
            return (
              <Link
                key={id}
                href={"/map?place=" + id}
                prefetch={false}
                title={name + " · " + zone + " · 在地图中查看"}
              >
                <span>
                  {name}
                  {t &&
                    (light ? (
                      <Sun size={14} className={styles.sun} />
                    ) : (
                      <Moon size={13} />
                    ))}
                </span>
                <strong>{t?.clock ?? "––:––"}</strong>
                <small>
                  {t
                    ? t.day.slice(5).replace("-", "/") +
                      " 周" +
                      "日一二三四五六"[t.weekday]
                    : "—"}
                </small>
              </Link>
            );
          })}
        </div>
        {temporary && (
          <p role="status">浏览器无法保存，切换的城市仅本页有效。</p>
        )}
      </div>
      {editing !== undefined && (
        <ClockStudio
          cities={cities}
          initial={chosen}
          initialAt={editing}
          onClose={() => edit(undefined)}
          onSave={save}
          onPlan={(points, at) => {
            edit(undefined);
            plan({ points, at });
          }}
        />
      )}
      {meeting && (
        <MeetingPlanner
          points={meeting.points}
          initialAt={meeting.at}
          onClose={() => plan(undefined)}
        />
      )}
    </>
  );
}
