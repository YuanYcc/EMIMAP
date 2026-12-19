import { useCallback, useState } from "react";
import { Check, Undo2 } from "lucide-react";
import { atlasPlace } from "@/lib/geo/atlas";
import { cleanPoint, type ComparePlace, type Point } from "@/lib/geo/drawing";
import {
  MAX_ROUTE_POINTS,
  routePointKey,
  routePointSchema,
  type RouteMode,
} from "@/lib/geo/route";
import {
  distanceText,
  routeLegs,
  type DistanceUnit,
} from "@/lib/geo/route-metrics";
import styles from "./route-tools.module.css";

/** 连点测距仅使用内置地名和用户选择的坐标，不进入在线反查与问答流程。 */
export function useRouteDrawing(
  points: ComparePlace[],
  mode: RouteMode,
  unit: DistanceUnit,
  onMeasure: ((next: ComparePlace[]) => void) | undefined,
  onSelect: (point: Point, fly: boolean, code?: string) => void,
) {
  const [active, setActive] = useState(false);
  const [marked, setMarked] = useState(false);
  const [alert, setAlert] = useState("");
  const toggle = useCallback((next: boolean) => {
    setActive(next);
    setAlert("");
  }, []);
  function select(point: Point, fly: boolean, code?: string) {
    if (!active || !onMeasure) return onSelect(point, fly, code);
    const coords = cleanPoint(point.latitude, point.longitude);
    const i = points.findIndex(
      (p) => routePointKey(p) === routePointKey(coords),
    );
    if (i >= 0) return setAlert("已是第 " + (i + 1) + " 点");
    if (points.length >= MAX_ROUTE_POINTS)
      return setAlert("已满，请先移除一点");
    // 已有收藏和节点沿用其名称。任意点击只在内置地名表中查找。
    const named =
      "name" in point &&
      routePointSchema.safeParse({
        ...coords,
        name: point.name,
        country: "country" in point ? (point.country ?? "") : "",
      });
    const next =
      named && named.success
        ? named.data
        : routePointSchema.parse(atlasPlace(coords.latitude, coords.longitude));
    onMeasure([...points, next]);
    setMarked(true);
    setAlert("");
  }
  const legs = active ? routeLegs(points, mode) : [];
  const km =
    mode === "base"
      ? (legs.at(-1)?.km ?? 0)
      : legs.reduce((total, leg) => total + leg.km, 0);
  const controls = active && (
    <div className={styles.recorder + " glass"}>
      <div role="status">
        <strong>
          连点测距 · {points.length}/{MAX_ROUTE_POINTS}
        </strong>
        <span>
          {alert ||
            (legs.length
              ? (mode === "base" ? "基准到末点 " : "全程 ") +
                distanceText(km, unit) +
                " " +
                unit
              : "直接在地图上选点")}
        </span>
      </div>
      <button
        className="em-icon-btn"
        title="移除末点"
        aria-label="移除末点"
        disabled={!points.length}
        onClick={() => {
          onMeasure?.(points.slice(0, -1));
          setAlert("");
        }}
      >
        <Undo2 />
      </button>
      <button
        className="em-btn em-small em-primary"
        onClick={() => toggle(false)}
        aria-label="结束连点测距"
      >
        <Check />
        完成
      </button>
    </div>
  );
  return {
    active,
    marked,
    toggle,
    select,
    controls,
    className: active ? styles.engaged : undefined,
  };
}
