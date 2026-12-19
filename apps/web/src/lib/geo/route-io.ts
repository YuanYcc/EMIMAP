import { z } from "zod";
import type { ComparePlace } from "./drawing";
import {
  MAX_ROUTE_POINTS,
  routeModeSchema,
  routePointKey,
  routePointSchema,
  type RouteMode,
} from "./route";
import type { DistanceUnit } from "./route-metrics";

export const MAX_ROUTE_BYTES = 1024 * 1024;
export type RoutePlan = {
  points: ComparePlace[];
  mode: RouteMode;
  unit: DistanceUnit;
};
const meta = z.object({
  version: z.literal(1),
  mode: routeModeSchema,
  unit: z.enum(["km", "mi", "nmi"]),
});
const tooMany = "最多导入 " + MAX_ROUTE_POINTS + " 个不同地点。";
const formatError = "请选择点要素集合、MultiPoint 或一条 LineString。";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function requireWgs84(value: Record<string, unknown>) {
  if (value.crs != null)
    throw Error("请先导出 WGS84 经纬度 GeoJSON（RFC 7946，省略 crs）。");
}

function readPoint(
  coords: unknown,
  index: number,
  props?: unknown,
): ComparePlace {
  if (
    !Array.isArray(coords) ||
    (coords.length !== 2 && coords.length !== 3) ||
    !coords.every(Number.isFinite)
  )
    throw Error("第 " + index + " 点需要经度、纬度两个数字，可附高度。");
  if (props != null && !record(props))
    throw Error("第 " + index + " 点的属性格式无效。");
  const point = routePointSchema.safeParse({
    name: props?.name ?? "地点 " + index,
    country: props?.country ?? "",
    longitude: coords[0],
    latitude: coords[1],
  });
  if (!point.success)
    throw Error(
      "第 " +
        index +
        " 点超出经纬度范围或名称无效，请检查经度、纬度顺序和单行名称。",
    );
  return point.data;
}

function readFeature(row: unknown, index: number) {
  if (
    !record(row) ||
    row.type !== "Feature" ||
    !record(row.geometry) ||
    row.geometry.type !== "Point"
  )
    throw Error(formatError);
  requireWgs84(row);
  requireWgs84(row.geometry);
  return readPoint(row.geometry.coordinates, index, row.properties);
}

// 兼容 0.4 的完整报告。只读取 comparison，忽略问答、收藏、备注与所有预计算结果。
function readEmimap(rows: unknown[], metadata: unknown): RoutePlan {
  const parsed = meta.safeParse(
    metadata ?? { version: 1, mode: "base", unit: "km" },
  );
  if (!parsed.success)
    throw Error("不支持这份 EMIMAP 行程的版本、模式或单位。");
  const indexed = new Map<number, ComparePlace>();
  for (const row of rows) {
    if (
      !record(row) ||
      !record(row.properties) ||
      row.properties.role !== "comparison"
    )
      continue;
    const i = row.properties.index;
    if (
      typeof i !== "number" ||
      !Number.isInteger(i) ||
      i < 1 ||
      i > MAX_ROUTE_POINTS ||
      indexed.has(i)
    )
      throw Error("测距点编号无效或重复。");
    indexed.set(i, readFeature(row, i));
  }
  if (!indexed.size) throw Error("这份 EMIMAP 报告没有测距点。");
  const points = Array.from({ length: indexed.size }, (_, i) => {
    const p = indexed.get(i + 1);
    if (!p) throw Error("测距点编号必须从 1 开始连续。");
    return p;
  });
  return { points, mode: parsed.data.mode, unit: parsed.data.unit };
}

function decode(data: unknown): RoutePlan {
  if (!record(data)) throw Error(formatError);
  requireWgs84(data);
  let source: unknown = data;
  if (data.type === "FeatureCollection") {
    if (!Array.isArray(data.features)) throw Error(formatError);
    if (data.generator === "EMIMAP")
      return readEmimap(data.features, data.route);
    if (data.features.length > MAX_ROUTE_POINTS) throw Error(tooMany);
    if (data.features.length !== 1) {
      return {
        points: data.features.map((row, i) => readFeature(row, i + 1)),
        mode: "route",
        unit: "km",
      };
    }
    source = data.features[0];
  }
  if (!record(source)) throw Error(formatError);
  requireWgs84(source);
  const geometry = source.type === "Feature" ? source.geometry : source;
  if (!record(geometry)) throw Error(formatError);
  requireWgs84(geometry);
  if (geometry.type === "Point") {
    return {
      points: [readPoint(geometry.coordinates, 1, source.properties)],
      mode: "route",
      unit: "km",
    };
  }
  const positions = geometry.coordinates;
  const isLine = geometry.type === "LineString";
  if (
    (!isLine && geometry.type !== "MultiPoint") ||
    !Array.isArray(positions) ||
    (isLine && positions.length < 2)
  )
    throw Error(formatError);
  if (positions.length > MAX_ROUTE_POINTS + 1) throw Error(tooMany);
  const points = positions.map((coords, i) => readPoint(coords, i + 1));
  const loop =
    isLine &&
    points.length > 2 &&
    routePointKey(points[0]!) === routePointKey(points.at(-1)!);
  if (loop) points.pop();
  return { points, mode: loop ? "loop" : "route", unit: "km" };
}

export function parseRouteGeoJson(raw: string): RoutePlan {
  if (
    raw.length > MAX_ROUTE_BYTES ||
    new TextEncoder().encode(raw).byteLength > MAX_ROUTE_BYTES
  )
    throw Error("GeoJSON 不能超过 1 MiB。");
  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw Error("无法读取 JSON，请检查文件是否完整。");
  }
  const plan = decode(data);
  if (!plan.points.length) throw Error("请至少提供一个测距点。");
  if (plan.points.length > MAX_ROUTE_POINTS) throw Error(tooMany);
  const keys = new Set<string>();
  for (const [i, point] of plan.points.entries()) {
    const key = routePointKey(point);
    if (keys.has(key)) throw Error("第 " + (i + 1) + " 点与前面的坐标重复。");
    keys.add(key);
  }
  return plan;
}
