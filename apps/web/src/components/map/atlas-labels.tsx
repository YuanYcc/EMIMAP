"use client";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { Map as GeoMap } from "maplibre-gl";
import type { SavedPlaceItem, ReverseGeocodeResult } from "@omnikit/shared";
import { WORLD_ATLAS_GAZETTEER } from "@/lib/geo/world-atlas-data";
import { REGIONS } from "@/lib/geo/regions";
import { atlasMajorCities, streetZoom } from "@/lib/geo/map-style";
import {
  keyFor,
  type Point,
  type ComparePlace,
  type viewRect,
} from "@/lib/geo/drawing";

type MapLabel = {
  point: Point;
  title: string;
  key: string;
  kind: "selected" | "country" | "city" | "saved" | "compare";
  code?: string;
  priority: number;
  index?: number;
};
const important =
  "CN US RU BR AU IN JP CA GB AR ZA KZ EG ID SA MX DE IR ES NG SE FR IT KR TR PK ET IS CL NZ TH UA PL".split(
    " ",
  );
const nations: MapLabel[] = REGIONS.map((region) => ({
  key: region.code,
  code: region.code,
  point: { latitude: region.lat, longitude: region.lon },
  title: region.name,
  kind: "country",
  priority: important.includes(region.code)
    ? important.indexOf(region.code) + 5
    : 100,
}));
const cities: MapLabel[] = WORLD_ATLAS_GAZETTEER.map((city) => ({
  key: city.id,
  code: city.countryCode,
  title: city.name,
  point: city,
  kind: "city",
  priority: atlasMajorCities.has(city.id) ? 4 : 36,
}));

interface Props {
  map: GeoMap | null;
  rect: ReturnType<typeof viewRect>;
  place: ReverseGeocodeResult;
  countries: string[];
  news: boolean;
  saved: SavedPlaceItem[];
  compare: ComparePlace[];
  labels: boolean;
  hubs: boolean;
  onSelect: (point: Point, fly: boolean) => void;
  onRegion: (code: string) => void;
}

export function AtlasLabels({
  map,
  rect,
  place,
  countries,
  news,
  saved,
  compare,
  labels,
  hubs,
  onSelect,
  onRegion,
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  // 标签绘制在 DOM 中，保持字体清晰，并让键盘用户可以直接选中。每一帧只做投影和碰撞检测。
  const rows = useMemo(() => {
    const result: MapLabel[] = [];
    for (const nation of nations) {
      const active = news && countries.includes(nation.key);
      if (active || labels)
        result.push({
          ...nation,
          kind: active ? "selected" : "country",
          priority: active ? -1 : nation.priority + (news ? 0 : 15),
        });
    }
    if (!news) {
      const ix = compare.findIndex((c) => keyFor(c) === keyFor(place));
      result.push({
        key: "current",
        title: place.name,
        kind: "selected",
        point: place,
        priority: -1,
        index: ix >= 0 && compare.length > 1 ? ix + 1 : undefined,
      });
      if (compare.length > 1)
        compare.forEach((point, i) => {
          if (ix !== i)
            result.push({
              key: "compare-" + i,
              title: point.name,
              kind: "compare",
              point,
              priority: 0,
              index: i + 1,
            });
        });
      for (const point of saved.slice(0, 80)) {
        if (keyFor(point) !== keyFor(place))
          result.push({
            key: point.id,
            title: point.name,
            kind: "saved",
            point,
            priority: 1,
          });
      }
      if (hubs)
        result.push(
          ...cities.filter((row) => keyFor(place) !== keyFor(row.point)),
        );
    }
    return result.sort((a, b) => a.priority - b.priority);
  }, [place, countries, saved, compare, news, labels, hubs]);

  useLayoutEffect(() => {
    const root = wrap.current;
    if (!root) return;
    const elements = Array.from(root.children) as HTMLElement[];
    const widths = elements.map((el, i) =>
      Math.min(
        144,
        el.firstElementChild?.getBoundingClientRect().width ||
          12 + rows[i]!.title.length * 12,
      ),
    );
    function draw() {
      if (!root) return;
      const w = root.clientWidth,
        h = root.clientHeight,
        zoom = map?.getZoom() ?? Math.log2(360 / rect.w) + (w < 640 ? 0 : 1);
      const occupied: Array<{ x: number; y: number; w: number; h: number }> =
        [];
      rows.forEach((row, i) => {
        const el = elements[i]!;
        const minZoom =
          row.priority >= 100
            ? 3.6
            : row.priority >= 36
              ? 2.65
              : row.priority >= 25
                ? 1.8
                : -1.2;
        const quiet = row.kind === "country" || row.kind === "city";
        if (quiet && (zoom < minZoom || (map && zoom >= streetZoom))) {
          if (!el.hidden) el.hidden = true;
          return;
        }
        const { latitude: lat, longitude: lon } = row.point;
        const { x, y } = map
          ? map.project([lon, Math.max(-85.05, Math.min(85.05, lat))])
          : {
              x: ((180 + lon - rect.x) * w) / rect.w,
              y: ((90 - lat - rect.y) * h) / rect.h,
            };
        const labelY =
          y - (row.kind === "country" ? 0 : row.kind === "selected" ? 30 : 16);
        const width = widths[i]!,
          height = row.kind === "selected" ? 36 : 24;
        const leftLimit = quiet ? width / 2 + 4 : -2;
        if (
          x < leftLimit ||
          x > w - leftLimit ||
          y < 0 ||
          y > h ||
          (quiet && labelY < 60) ||
          (quiet && labelY > h - 36)
        ) {
          if (!el.hidden) el.hidden = true;
          return;
        }
        const overlap = occupied.some(
          (o) =>
            Math.abs(o.x - x) < (o.w + width) / 2 + 6 &&
            Math.abs(o.y - labelY) < (o.h + height) / 2 + 2,
        );
        if (overlap && quiet) {
          if (!el.hidden) el.hidden = true;
          return;
        }
        const compact = overlap && (row.kind !== "selected" || news);
        if (compact !== el.classList.contains("compact"))
          el.classList.toggle("compact", compact);
        if (!compact) occupied.push({ x, y: labelY, w: width, h: height });
        el.style.transform =
          "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)";
        if (el.hidden) el.hidden = false;
      });
    }
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(root);
    map?.on("move", draw);
    return () => {
      resize.disconnect();
      map?.off("move", draw);
    };
  }, [map, rect, rows]);

  return (
    <div className="atlas-labels" ref={wrap}>
      {rows.map((row) => {
        const isRegion = !!row.code && (row.kind === "country" || news);
        const action = isRegion ? "查看国家简报 · " : "定位";
        return (
          <button
            key={row.key}
            className={"atlas-dot atlas-" + row.kind}
            type="button"
            title={action + row.title}
            aria-label={action + row.title}
            data-country={isRegion ? row.code : undefined}
            onClick={() => {
              if (isRegion) onRegion(row.code!);
              else onSelect(row.point, true);
            }}
          >
            <span>{row.title}</span>
            {row.kind !== "country" && <i>{row.index}</i>}
          </button>
        );
      })}
    </div>
  );
}
