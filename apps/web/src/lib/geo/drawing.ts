import { pointKey } from "./atlas";

export type Point = { latitude: number; longitude: number };
export type Position = [number, number];
export type ComparePlace = Point & {
  name: string;
  country: string;
  timezoneEstimate: string;
};
export type View = { cx: number; cy: number; scale: number };

export function keyFor(p: Point) {
  return pointKey(p.latitude, p.longitude);
}
export function degrees(p: Point, precision = 6) {
  return (
    p.latitude.toFixed(precision) + "°, " + p.longitude.toFixed(precision) + "°"
  );
}
export const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));
export function wrapLongitude(v: number) {
  return v >= -180 && v <= 180 ? v : ((((v + 180) % 360) + 360) % 360) - 180;
}
export function cleanPoint(lat: number, lon: number) {
  return {
    latitude: Number(clamp(lat, -90, 90).toFixed(6)),
    longitude: Number(wrapLongitude(lon).toFixed(6)),
  };
}

export const WORLD: View = { cx: 180, cy: 90, scale: 1 };
/** 等距圆柱投影的图框与容器等比例，避免窄屏把经度方向挤扁或点选偏移。 */
export function viewRect(view: View, ratio: number) {
  const w = Math.max(360, 180 * ratio) / view.scale;
  const h = w / ratio;
  const x = w >= 360 ? (360 - w) / 2 : clamp(view.cx - w / 2, 0, 360 - w);
  const y = h >= 180 ? (180 - h) / 2 : clamp(view.cy - h / 2, 0, 180 - h);
  return { x, y, w, h };
}
export function zoomView(
  view: View,
  ratio: number,
  factor: number,
  u = 0.5,
  v = 0.5,
): View {
  const before = viewRect(view, ratio);
  const scale = clamp(view.scale * factor, 1, 24);
  const after = viewRect({ ...view, scale }, ratio);
  const cx = before.x + u * before.w + (0.5 - u) * after.w;
  const cy = before.y + v * before.h + (0.5 - v) * after.h;
  return scale === 1 ? WORLD : { cx, cy, scale };
}

const rad = Math.PI / 180;
function cartesian(p: Point) {
  const longitude = p.longitude * rad,
    latitude = p.latitude * rad;
  return {
    x: Math.cos(latitude) * Math.cos(longitude),
    y: Math.cos(latitude) * Math.sin(longitude),
    z: Math.sin(latitude),
  };
}

/** 球面线性插值。跨越 ±180° 时在反经线断开，两侧都保留交点。对跖点没有唯一最短路径。 */
export function greatCircle(a: Point, b: Point): Position[][] {
  const p = cartesian(a),
    q = cartesian(b);
  const angle = Math.acos(clamp(p.x * q.x + p.y * q.y + p.z * q.z, -1, 1));
  const sin = Math.sin(angle);
  if (Math.abs(sin) < 1e-9 || keyFor(a) === keyFor(b)) return [];
  const steps = Math.max(2, Math.ceil(angle / rad));
  let line: Position[] = [[a.longitude, a.latitude]];
  const parts = [line];
  for (let i = 1; i <= steps; i++) {
    const left = Math.sin(angle * (1 - i / steps)) / sin,
      right = Math.sin((angle * i) / steps) / sin;
    const x = left * p.x + right * q.x,
      y = left * p.y + right * q.y,
      z = left * p.z + right * q.z;
    const lon = i === steps ? b.longitude : Math.atan2(y, x) / rad;
    const lat =
      i === steps ? b.latitude : Math.atan2(z, Math.hypot(x, y)) / rad;
    const [prev, prevLat] = line[line.length - 1]!;
    if (Math.abs(lon - prev) > 180) {
      const edge = prev > 0 ? 180 : -180;
      const k = (edge - prev) / (lon + 2 * edge - prev);
      const crossing = Number.isFinite(k)
        ? prevLat + k * (lat - prevLat)
        : prevLat;
      line.push([edge, crossing]);
      line = [[-edge, crossing]];
      parts.push(line);
    }
    line.push([lon, lat]);
  }
  return parts;
}
export function distanceTraces(places: Point[]) {
  const base = places[0];
  return base ? places.slice(1).flatMap((p) => greatCircle(base, p)) : [];
}
export function asSvg(points: Position[]) {
  return points
    .map(
      ([x, y], i) =>
        (i === 0 ? "M" : "L") +
        (180 + x).toFixed(4) +
        " " +
        (90 - y).toFixed(4),
    )
    .join("");
}
