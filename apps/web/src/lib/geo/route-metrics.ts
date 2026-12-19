import type { Point } from "./drawing";
import type { RouteMode } from "./route";

export const units = { km: "千米", mi: "英里", nmi: "海里" };
export type DistanceUnit = keyof typeof units;
const kmPerUnit = { km: 1, mi: 1.609344, nmi: 1.852 };
const headings = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];
const rad = Math.PI / 180;
const earthRadiusKm = 6371.0088;

/** 经线上的端点与极点本身均不构成穿越。 */
export function crossesAntimeridian(a: Point, b: Point) {
  return (
    Math.abs(a.longitude - b.longitude) > 180 &&
    Math.abs(a.longitude) < 180 &&
    Math.abs(b.longitude) < 180 &&
    Math.abs(a.latitude) < 90 &&
    Math.abs(b.latitude) < 90
  );
}

/** 保留全精度供合计与换算，最后才舍入。球面反算的 atan2 形式在近对跖点也稳定。 */
export function measureLeg(a: Point, b: Point) {
  const lat = a.latitude * rad;
  const dest = b.latitude * rad;
  const delta = (b.longitude - a.longitude) * rad;
  const east = Math.cos(dest) * Math.sin(delta);
  const north =
    Math.cos(lat) * Math.sin(dest) -
    Math.sin(lat) * Math.cos(dest) * Math.cos(delta);
  const cos =
    Math.sin(lat) * Math.sin(dest) +
    Math.cos(lat) * Math.cos(dest) * Math.cos(delta);
  const sin = Math.hypot(east, north);
  const coincident = sin < 1e-14 && cos >= 0;
  const antipodal = sin < 1e-14 && cos < 0;
  const km = coincident ? 0 : Math.atan2(sin, cos) * earthRadiusKm;
  const bearing =
    coincident || antipodal || Math.abs(a.latitude) === 90
      ? null
      : (Math.atan2(east, north) / rad + 360) % 360;
  return { km, bearing, antipodal };
}

export function routeLegs(points: Point[], mode: RouteMode) {
  const legs = points.slice(1).map((point, i) => {
    const from = mode === "base" ? 0 : i;
    return { from, to: i + 1, ...measureLeg(points[from]!, point) };
  });
  if (mode === "loop" && points.length > 1) {
    legs.push({
      from: points.length - 1,
      to: 0,
      ...measureLeg(points.at(-1)!, points[0]!),
    });
  }
  return legs;
}

export function distanceText(km: number, unit: DistanceUnit) {
  const value = km / kmPerUnit[unit];
  if (value > 0 && value < 0.001) return "<0.001";
  return value.toFixed(value > 0 && value < 1 ? 3 : 2);
}

export function bearingText(value: number | null) {
  if (value === null) return "方位不定";
  const degrees = (Math.round(value * 10) / 10) % 360;
  return degrees.toFixed(1) + "° " + headings[Math.round(degrees / 45) % 8];
}
