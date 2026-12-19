"use client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  WORLD,
  viewRect,
  zoomView,
  asSvg,
  type View,
  type Position,
  type Point,
  cleanPoint,
} from "@/lib/geo/drawing";
import { indexAreas, type Area, atPoint } from "@/lib/geo/polygons";

interface Props {
  children: ReactNode;
  ratio: number;
  view: View;
  setView: (view: View) => void;
  countries: string[];
  traces: Position[][];
  grid: boolean;
  news: boolean;
  select: (point: Point, code?: string) => void;
}
type Contact = { x: number; y: number };
function contacts(list: Map<number, Contact>) {
  const [a, b] = Array.from(list.values());
  if (!a) return null;
  if (!b) return { ...a, span: 0 };
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    span: Math.hypot(a.x - b.x, a.y - b.y),
  };
}

export function SvgAtlas({
  children,
  ratio,
  view,
  setView,
  countries,
  traces,
  grid,
  news,
  select,
}: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const pointers = useRef(new Map<number, Contact>());
  const start = useRef<{
    focus: NonNullable<ReturnType<typeof contacts>>;
    view: View;
    moved: boolean;
  } | null>(null);
  const [areas, setAreas] = useState<ReturnType<typeof indexAreas>>([]);
  const box = viewRect(view, ratio);
  useEffect(() => {
    if (!news || areas.length) return;
    const ctrl = new AbortController();
    fetch("/atlas/countries.geojson", { signal: ctrl.signal })
      .then((r) => r.json())
      .then((data: { features: Area[] }) => {
        if (!ctrl.signal.aborted) setAreas(indexAreas(data.features));
      })
      .catch(() => {
        /* 此时仍可通过本地逆编码接口选区 */
      });
    return () => ctrl.abort();
  }, [news, areas.length]);

  const overlay = useMemo(
    () =>
      areas
        .filter((a) => countries.includes(a.code))
        .map((a) => a.rings.map((r) => asSvg(r) + "Z").join("")),
    [areas, countries],
  );
  useEffect(() => {
    const root = surface.current!;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey || !e.deltaY) return;
      e.preventDefault();
      const rect = root.getBoundingClientRect();
      setView(
        zoomView(
          view,
          ratio,
          e.deltaY > 0 ? 1 / 1.26 : 1.26,
          (e.clientX - rect.left) / rect.width,
          (e.clientY - rect.top) / rect.height,
        ),
      );
    }
    root.addEventListener("wheel", wheel, { passive: false });
    return () => root.removeEventListener("wheel", wheel);
  }, [view, ratio, setView]);

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const initial = start.current;
    if (!initial || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const current = contacts(pointers.current)!;
    const dx = current.x - initial.focus.x,
      dy = current.y - initial.focus.y;
    if (!initial.moved && Math.hypot(dx, dy) < 4 && current.span === 0) return;
    dragged.current = true;
    initial.moved = true;
    const rect = e.currentTarget.getBoundingClientRect();
    const factor =
      initial.focus.span > 0 ? current.span / initial.focus.span : 1;
    const next = zoomView(
      initial.view,
      ratio,
      factor,
      (initial.focus.x - rect.left) / rect.width,
      (initial.focus.y - rect.top) / rect.height,
    );
    const after = viewRect(next, ratio);
    setView({
      ...next,
      cx: next.cx - (dx * after.w) / rect.width,
      cy: next.cy - (dy * after.h) / rect.height,
    });
  }
  function finish(e: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    if (!pointers.current.delete(e.pointerId)) return;
    const tap = !start.current?.moved && !cancelled;
    const focus = contacts(pointers.current);
    start.current = focus ? { focus, view, moved: true } : null;
    if (
      focus ||
      !tap ||
      (e.target instanceof Element && e.target.closest(".atlas-dot"))
    )
      return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = box.x + (box.w * (e.clientX - rect.left)) / rect.width,
      y = box.y + (box.h * (e.clientY - rect.top)) / rect.height;
    if ((!box.wrap && (x < 0 || x > 360)) || y < 0 || y > 180) return;
    const point = cleanPoint(90 - y, x - 180);
    select(point, atPoint(areas, point.latitude, point.longitude)?.code);
  }
  return (
    <div
      className="geo-svg-surface"
      ref={surface}
      onClickCapture={(e) => {
        // 捕获指针后，浏览器也可能在平移结束时为标签派发 click。
        if (dragged.current && e.detail !== 0) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || pointers.current.size >= 2) return;
        dragged.current = pointers.current.size > 0;
        const origin =
          e.target instanceof Element
            ? e.target.closest(".atlas-dot")
            : undefined;
        (origin ?? e.currentTarget).setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        start.current = {
          focus: contacts(pointers.current)!,
          view,
          moved: pointers.current.size > 1,
        };
      }}
      onPointerMove={move}
      onPointerUp={(e) => finish(e)}
      onPointerCancel={(e) => finish(e, true)}
      onLostPointerCapture={(e) => finish(e, true)}
    >
      <svg
        id="geo-svg-atlas"
        viewBox={[box.x, box.y, box.w, box.h].join(" ")}
        aria-label="离线世界地图。方向键平移，加减键缩放，回车选择中心点"
        role="application"
        tabIndex={0}
        onKeyDown={(e) => {
          const cx = box.x + box.w / 2,
            cy = box.y + box.h / 2;
          switch (e.key) {
            case "ArrowRight":
              setView({ ...view, cx: cx + box.w / 8 });
              break;
            case "ArrowLeft":
              setView({ ...view, cx: cx - box.w / 8 });
              break;
            case "ArrowUp":
              setView({ ...view, cy: cy - box.h / 8 });
              break;
            case "ArrowDown":
              setView({ ...view, cy: cy + box.h / 8 });
              break;
            case "+":
            case "=":
              setView(zoomView(view, ratio, 1.5));
              break;
            case "-":
              setView(zoomView(view, ratio, 1 / 1.5));
              break;
            case "Home":
              setView(WORLD);
              break;
            case "Enter":
              if (!e.repeat) select(cleanPoint(90 - cy, cx - 180));
              break;
            default:
              return;
          }
          e.preventDefault();
        }}
      >
        <g id="geo-atlas-world">
          <image width="360" height="180" href="/atlas/world.svg" />
          {grid && (
            <g stroke="var(--geo-grid)" strokeWidth=".12" opacity=".55">
              {Array.from({ length: 13 }, (_, i) => (
                <path
                  key={i}
                  d={
                    "M" +
                    i * 30 +
                    " 0V180" +
                    (i < 7 ? " M0 " + i * 30 + "H360" : "")
                  }
                />
              ))}
            </g>
          )}
          {news &&
            overlay.map((d, i) => (
              <path
                key={i}
                d={d}
                fillRule="evenodd"
                fill="var(--accent-primary)"
                fillOpacity=".32"
                stroke="var(--accent-primary)"
                strokeWidth="1.4"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          {!news &&
            traces.map((line, i) => (
              <path
                key={i}
                data-route-trace=""
                d={asSvg(line)}
                fill="none"
                stroke="var(--accent-primary)"
                vectorEffect="non-scaling-stroke"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
            ))}
        </g>
        {box.wrap && box.x < 0 && <use href="#geo-atlas-world" x="-360" />}
        {box.wrap && box.x + box.w > 360 && (
          <use href="#geo-atlas-world" x="360" />
        )}
      </svg>
      {children}
    </div>
  );
}
