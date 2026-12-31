import { z } from "zod";
import { estimateSolarUtcOffset, pointKey } from "./atlas";
import type { ComparePlace, Point } from "./drawing";
import { MAX_ROUTE_POINTS } from "./route-limit";

export { MAX_ROUTE_POINTS };
export const routeModeSchema = z.enum(["base", "route", "loop"]);
export type RouteMode = z.infer<typeof routeModeSchema>;
export const routeModeLabels: Record<RouteMode, string> = {
  base: "基准对比",
  route: "顺序行程",
  loop: "闭合行程",
};

// 仅测距使用球面上的等价坐标。收藏、历史仍保留原始经纬度键。
export function routePointKey(p: Point) {
  const lat = Number(p.latitude.toFixed(6));
  const lon = Number(p.longitude.toFixed(6));
  return pointKey(lat, Math.abs(lat) === 90 ? 0 : lon === -180 ? 180 : lon);
}

const label = z
  .string()
  .trim()
  .regex(/^[^\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]*$/u, "请使用单行名称");

// 只保留展示、复算所需的字段。导入和研究项目均从经度重算太阳时。
export const routePointSchema = z
  .object({
    name: label.min(1).max(160),
    country: label.max(120).default(""),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  })
  .transform(({ name, country, latitude, longitude }): ComparePlace => {
    const lon = Number(longitude.toFixed(6));
    return {
      name,
      country,
      latitude: Number(latitude.toFixed(6)),
      longitude: lon,
      timezoneEstimate: estimateSolarUtcOffset(lon),
    };
  });
export const routePointsSchema = z
  .array(routePointSchema)
  .min(1)
  .max(MAX_ROUTE_POINTS)
  .refine(
    (points) => new Set(points.map(routePointKey)).size === points.length,
    "测距点不能重复",
  );
