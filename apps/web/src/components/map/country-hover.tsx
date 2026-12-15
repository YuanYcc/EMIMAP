"use client";
import { useEffect, useRef } from "react";
import type { Map as GeoMap, MapMouseEvent } from "maplibre-gl";
import { regionByCode } from "@/lib/geo/regions";

/** 仅在选区模式中预览鼠标下方的国界。每帧最多命中测试一次，不发出任何请求。 */
export function CountryHover({
  map,
  active,
  codes,
  epoch,
}: {
  map: GeoMap | null;
  active: boolean;
  codes: string[];
  epoch: number;
}) {
  const hint = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = hint.current;
    if (
      !tip ||
      !map ||
      !active ||
      !window.matchMedia("(any-hover: hover)").matches
    )
      return;
    const canvas = map.getCanvas();
    const holder = map.getCanvasContainer();
    let frame = 0,
      last: MapMouseEvent | undefined;
    let code = "";
    function clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      if (tip) tip.hidden = true;
      if (!code) return;
      if (map?.getSource("landmass"))
        map.removeFeatureState({ source: "landmass", id: code }, "hovered");
      canvas.style.cursor = "";
      code = "";
    }
    function draw() {
      frame = 0;
      if (
        !last ||
        !tip ||
        !map ||
        map.isMoving() ||
        !map.getLayer("landmass-fill")
      ) {
        clear();
        return;
      }
      const { point, originalEvent } = last;
      const target = originalEvent.target;
      const label =
        target instanceof Element
          ? target.closest<HTMLElement>("[data-country]")
          : undefined;
      const next =
        label?.dataset.country ||
        map.queryRenderedFeatures(point, { layers: ["landmass-fill"] })[0]
          ?.properties?.code;
      const region = regionByCode.get(next);
      if (!region) {
        clear();
        return;
      }
      if (code !== next) {
        clear();
        code = region.code;
        map.setFeatureState(
          { source: "landmass", id: code },
          { hovered: true },
        );
        canvas.style.cursor = "pointer";
        tip.textContent =
          region.name +
          "  ·  " +
          (codes.includes(code)
            ? "移除选区"
            : codes.length === 5
              ? "选区已满"
              : "加入简报");
      }
      tip.hidden = false;
      const dx =
        point.x + tip.offsetWidth + 18 < holder.clientWidth
          ? 14
          : -tip.offsetWidth - 14;
      const dy =
        point.y + tip.offsetHeight + 52 < holder.clientHeight
          ? 14
          : -tip.offsetHeight - 14;
      tip.style.transform =
        "translate3d(" +
        Math.round(Math.max(4, point.x + dx)) +
        "px," +
        Math.round(Math.max(4, point.y + dy)) +
        "px,0)";
    }
    function move(event: MapMouseEvent) {
      if (event.originalEvent.buttons) {
        clear();
        return;
      }
      last = event;
      if (!frame) frame = requestAnimationFrame(draw);
    }
    map.on("mousemove", move);
    map.on("movestart", clear);
    holder.addEventListener("mouseleave", clear);
    return () => {
      map.off("mousemove", move);
      map.off("movestart", clear);
      holder.removeEventListener("mouseleave", clear);
      clear();
    };
  }, [map, active, codes, epoch]);
  return <div ref={hint} hidden aria-hidden className="geo-country-hover" />;
}
