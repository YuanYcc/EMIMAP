"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const clocks = [
  { name: "伦敦", city: "lon", zone: "Europe/London" },
  { name: "东京", city: "tyo", zone: "Asia/Tokyo" },
  { name: "上海", city: "sha", zone: "Asia/Shanghai" },
].map((city) => ({
  ...city,
  format: new Intl.DateTimeFormat("zh-CN", {
    timeZone: city.zone,
    hourCycle: "h23",
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }),
}));

export function WorldClocks() {
  const [now, setNow] = useState<number>();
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
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return (
    <div
      className="home-globe"
      role="group"
      aria-label="当地时间与地图快捷地点"
    >
      {clocks.map(({ name, city, zone, format }) => (
        <Link
          key={city}
          className={"globe-label globe-" + city}
          href={"/map?q=" + name}
          prefetch={false}
          title={zone}
        >
          {name}
          <span>{now === undefined ? "—" : format.format(now)}</span>
        </Link>
      ))}
    </div>
  );
}
