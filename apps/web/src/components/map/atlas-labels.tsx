"use client";
import { useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import type { Map as GeoMap } from "maplibre-gl";
import type { SavedPlaceItem, ReverseGeocodeResult } from "@omnikit/shared";
import { WORLD_ATLAS_GAZETTEER } from "@/lib/geo/world-atlas-data";
import { REGIONS } from "@/lib/geo/regions";
import { routePointKey } from "@/lib/geo/route";
import { nearestLongitude } from "@/lib/geo/route-view";
import { atlasMajorCities, streetZoom } from "@/lib/geo/map-style";
import {
  type Point,
  type ComparePlace,
  type viewRect,
} from "@/lib/geo/drawing";

type Bounds = { x: number; y: number; w: number; h: number };
type MapLabel = {
  point: Point;
  title: string;
  key: string;
  kind: "selected" | "country" | "city" | "saved" | "compare" | "sea";
  code?: string;
  priority: number;
  minZoom?: number;
  index?: number;
};
const important =
  "CN US RU BR AU IN JP CA GB AR ZA KZ EG ID SA MX DE IR ES NG SE FR IT KR TR PK ET IS CL NZ TH UA PL".split(
    " ",
  );
// 世界视角的大国标签避让密集的沿海城市。这些位置只用于排字，不参与逆编码。
const worldLabelCenters: Record<string, Point> = {
  CN: { latitude: 34.8, longitude: 99.2 },
  RU: { latitude: 62, longitude: 90 },
  US: { latitude: 35.5, longitude: -98 },
  BR: { latitude: -9.2, longitude: -54 },
  CA: { latitude: 56.9, longitude: -106 },
  AU: { latitude: -24.5, longitude: 132 },
};
const seas: MapLabel[] = [
  {
    title: "太平洋",
    key: "pacific",
    kind: "sea",
    point: { latitude: -9, longitude: -133 },
    priority: 150,
  },
  {
    title: "大西洋",
    key: "atlantic",
    kind: "sea",
    point: { latitude: 18, longitude: -39 },
    priority: 150,
  },
  {
    title: "印度洋",
    key: "indian",
    kind: "sea",
    point: { latitude: -18, longitude: 76 },
    priority: 150,
  },
];
function threshold(code: string) {
  const rank = important.indexOf(code);
  if (rank < 0) return 3.55;
  if (rank < 6) return -1.2;
  if (rank < 15) return 0.12;
  if (rank < 26) return 1.25;
  return 1.8;
}
const nations: MapLabel[] = REGIONS.map((region) => ({
  key: region.code,
  code: region.code,
  point: { latitude: region.lat, longitude: region.lon },
  title: region.name,
  kind: "country",
  minZoom: threshold(region.code),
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
  minZoom: atlasMajorCities.has(city.id) ? -1.2 : 2.65,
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
  numbered: boolean;
  drawing: boolean;
  labels: boolean;
  showStreets: boolean;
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
  numbered,
  drawing,
  labels,
  showStreets,
  hubs,
  onSelect,
  onRegion,
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  // 标签绘制在 DOM 中，保持字体清晰，并让键盘用户可以直接选中。每一帧只做投影和碰撞检测。
  const rows = useMemo(() => {
    const result: MapLabel[] = labels ? [...seas] : [];
    for (const nation of nations) {
      const active = news && countries.includes(nation.key);
      if (active || labels)
        result.push({
          ...nation,
          kind: active ? "selected" : "country",
          priority: active
            ? -1
            : nation.key in worldLabelCenters
              ? 3
              : nation.priority + (news ? 0 : 15),
        });
    }
    if (!news) {
      // 同一个坐标只保留一个可点击标记。当前选点、测距编号、收藏、工程节点依次优先。
      const current = routePointKey(place);
      const marked = new Set([current]);
      const ix = compare.findIndex((c) => routePointKey(c) === current);
      const showNumbers = compare.length > 1 || numbered;
      const compared = showNumbers ? compare[ix] : undefined;
      result.push({
        key: "current",
        title: compared?.name ?? place.name,
        kind: "selected",
        point: compared ?? place,
        priority: -1,
        index: ix >= 0 && showNumbers ? ix + 1 : undefined,
      });
      if (showNumbers)
        compare.forEach((point, i) => {
          const key = routePointKey(point);
          if (marked.has(key)) return;
          marked.add(key);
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
        const key = routePointKey(point);
        if (marked.has(key)) continue;
        marked.add(key);
        result.push({
          key: "saved-" + point.id,
          title: point.name,
          kind: "saved",
          point,
          priority: 1,
        });
      }
      if (hubs) {
        for (const city of cities) {
          const key = routePointKey(city.point);
          if (marked.has(key)) continue;
          marked.add(key);
          result.push(city);
        }
      }
    }
    return result.sort((a, b) => a.priority - b.priority);
  }, [place, countries, saved, compare, news, labels, hubs, numbered]);

  const viewport = useRef(rect);
  const redraw = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    viewport.current = rect;
    if (!map) redraw.current?.();
  }, [map, rect]);
  const metrics = useRef<number[]>([]);
  const reserved = useRef<Bounds[]>([]);
  useLayoutEffect(() => {
    const root = wrap.current;
    if (!root) return;
    const elements = Array.from(root.children) as HTMLElement[];
    metrics.current = elements.map((el, i) =>
      Math.min(
        144,
        el.firstElementChild?.getBoundingClientRect().width ||
          12 + rows[i]!.title.length * 12,
      ),
    );
  }, [rows, map]);
  useLayoutEffect(() => {
    const root = wrap.current;
    if (!root) return;
    const elements = Array.from(root.children) as HTMLElement[];
    const widths = metrics.current;
    // 控件随屏幕宽度横排或竖排。只在尺寸变化时测量控件，拖动时复用。
    const controls = root
      .closest("#geo-map-canvas")
      ?.querySelectorAll(
        ".map-search form:first-child, .geo-map-ops > div:not(.geo-layer-menu), .geo-region-count, .geo-status, .maplibregl-ctrl-scale",
      );
    function measure() {
      if (!root || !controls) return;
      const base = root.getBoundingClientRect();
      reserved.current = Array.from(controls).flatMap((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        if (width === 0 || height === 0) return [];
        const w = el.classList.contains("maplibregl-ctrl-scale") ? 100 : width;
        return [
          {
            x: left - base.left + w / 2,
            y: top - base.top + height / 2,
            w,
            h: height + 5,
          },
        ];
      });
    }
    function draw() {
      if (!root) return;
      const rect = viewport.current;
      const w = root.clientWidth,
        h = root.clientHeight,
        zoom = map?.getZoom() ?? Math.log2(360 / rect.w) + (w < 640 ? 0 : 1);
      const occupied = [...reserved.current];
      // 地图跨越反经线时，只绘制距视口中心最近的标签副本。
      const wrapCenter = map
        ? map.getRenderWorldCopies()
          ? map.getCenter().lng
          : null
        : rect.wrap
          ? rect.x + rect.w / 2 - 180
          : null;
      function project(point: Point) {
        const lat = point.latitude;
        const lon =
          wrapCenter === null
            ? point.longitude
            : nearestLongitude(point.longitude, wrapCenter);
        return map
          ? map.project([lon, Math.max(-85.05, Math.min(85.05, lat))])
          : {
              x: ((180 + lon - rect.x) * w) / rect.w,
              y: ((90 - lat - rect.y) * h) / rect.h,
            };
      }
      // 先为全部编号预留空间，避免前面地点的文字盖住后面的编号。
      const anchors = new Map<MapLabel, { x: number; y: number }>();
      for (const row of rows) {
        if (!row.index) continue;
        const pos = project(row.point);
        anchors.set(row, pos);
        occupied.push({ x: pos.x, y: pos.y, w: 18, h: 18 });
      }
      rows.forEach((row, i) => {
        const el = elements[i]!;
        const sea = row.kind === "sea";
        const quiet = row.kind === "country" || row.kind === "city" || sea;
        if (
          quiet &&
          (zoom < (row.minZoom ?? -1.2) ||
            (showStreets && zoom >= streetZoom) ||
            (sea && (w < 620 || zoom > 2.4)))
        ) {
          if (!el.hidden) el.hidden = true;
          return;
        }
        const labelPoint =
          zoom < 1.8 &&
          row.code &&
          (row.kind === "country" || (news && row.kind === "selected"))
            ? (worldLabelCenters[row.code] ?? row.point)
            : row.point;
        const { x, y } = anchors.get(row) ?? project(labelPoint);
        const offset =
          row.kind === "country" || sea
            ? 0
            : row.kind === "selected" || row.kind === "compare"
              ? 30
              : 16;
        let labelY = y - offset;
        const width = widths[i]!,
          height = row.kind === "selected" ? 36 : 24;
        if (x < 0 || x > w || y < 0 || y > h) {
          if (!el.hidden) el.hidden = true;
          return;
        }
        const margin = width / 2 + 6;
        let shift = quiet
          ? 0
          : Math.max(margin - x, Math.min(0, w - margin - x));
        const collides = (dx: number, cy: number) => {
          const cx = x + dx;
          if (
            cx < margin ||
            cx > w - margin ||
            cy < height / 2 ||
            cy > h - height / 2
          )
            return true;
          return occupied.some(
            (o) =>
              Math.abs(o.x - cx) < (o.w + width) / 2 + 4 &&
              Math.abs(o.y - cy) < (o.h + height) / 2 + 1,
          );
        };
        let overlap = collides(shift, labelY);
        // 地名下方或侧面有空间时移动文字，地图坐标和点击位置保持不变。
        if (overlap && !quiet && !collides(shift, y + offset)) {
          labelY = y + offset;
          overlap = false;
        }
        if (overlap && (row.kind === "city" || row.index)) {
          const gap = row.index ? 14 : 6;
          const options = [
            [0, y + offset],
            [-width / 2 - gap, y],
            [width / 2 + gap, y],
          ] as const;
          for (const [dx, cy] of options) {
            if (!collides(dx, cy)) {
              shift = dx;
              labelY = cy;
              overlap = false;
              break;
            }
          }
        }
        if (overlap && quiet) {
          if (!el.hidden) el.hidden = true;
          return;
        }
        const compact =
          (row.kind === "compare" && row.title.includes("°,")) ||
          (overlap && (row.kind !== "selected" || news));
        if (compact !== el.classList.contains("compact"))
          el.classList.toggle("compact", compact);
        if (!compact)
          occupied.push({ x: x + shift, y: labelY, w: width, h: height });
        const transform =
          "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0px)";
        if (el.style.transform !== transform) el.style.transform = transform;
        if (!quiet || row.kind === "city") {
          const next = shift.toFixed(1) + "px";
          if (el.style.getPropertyValue("--geo-shift") !== next)
            el.style.setProperty("--geo-shift", next);
          const vertical = (labelY - y + offset).toFixed(1) + "px";
          if (el.style.getPropertyValue("--geo-vertical") !== vertical)
            el.style.setProperty("--geo-vertical", vertical);
        }
        if (el.hidden) el.hidden = false;
      });
    }
    redraw.current = draw;
    measure();
    draw();
    let queued = 0;
    const schedule = () => {
      if (!queued)
        queued = requestAnimationFrame(() => {
          queued = 0;
          draw();
        });
    };
    const resize = new ResizeObserver(() => {
      measure();
      schedule();
    });
    resize.observe(root);
    controls?.forEach((control) => {
      // 比例尺随缩放连续变化，测量时已预留最大宽度。
      if (!control.classList.contains("maplibregl-ctrl-scale"))
        resize.observe(control);
    });
    map?.on("move", schedule);
    return () => {
      redraw.current = null;
      resize.disconnect();
      cancelAnimationFrame(queued);
      map?.off("move", schedule);
    };
  }, [map, rows, showStreets, news]);

  const content = (
    <div className="atlas-labels" ref={wrap}>
      {rows.map((row) => {
        if (row.kind === "sea")
          return (
            <div
              className="atlas-dot atlas-sea"
              aria-hidden="true"
              key={row.key}
            >
              <span>{row.title}</span>
            </div>
          );
        const isRegion = !!row.code && (row.kind === "country" || news);
        const action = isRegion
          ? news
            ? countries.includes(row.code!)
              ? "移除选区 · "
              : "添加选区 · "
            : "查看国家简报 · "
          : drawing
            ? "添加测距点 "
            : "定位";
        return (
          <button
            key={row.key}
            className={"atlas-dot atlas-" + row.kind}
            type="button"
            title={action + row.title}
            aria-label={action + row.title + (row.index ? " " + row.index : "")}
            data-country={isRegion ? row.code : undefined}
            aria-pressed={
              isRegion && news ? countries.includes(row.code!) : undefined
            }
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
  // 与地图共享手势容器。指针位于地名上时滚轮、拖动与双指缩放仍由 MapLibre 处理。
  return map ? createPortal(content, map.getCanvasContainer()) : content;
}
