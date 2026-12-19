import { pointKey } from "./atlas";
import type { RouteMode } from "./route";
import { routeLegs } from "./route-metrics";

export type Point = { latitude: number; longitude: number };
export type Position = [number, number];
export type ComparePlace = Point & {
  name: string;
  country: string;
  timezoneEstimate: string;
};
export type View = {
  cx: number;
  cy: number;
  scale: number;
  floor?: number;
  wrap?: boolean;
};
export const MAX_SVG_SCALE = 8192;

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
  if (view.floor !== undefined) {
    const cx = view.wrap
      ? 180 + wrapLongitude(view.cx - 180)
      : clamp(view.cx, -w / 8, 360 + w / 8);
    return {
      x: cx - w / 2,
      y: clamp(view.cy, -h / 8, 180 + h / 8) - h / 2,
      w,
      h,
      wrap: view.wrap,
    };
  }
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
  const scale = clamp(view.scale * factor, view.floor ?? 1, MAX_SVG_SCALE);
  const after = viewRect({ ...view, scale }, ratio);
  const cx = before.x + u * before.w + (0.5 - u) * after.w;
  const cy = before.y + v * before.h + (0.5 - v) * after.h;
  return scale === 1 && view.floor === undefined
    ? WORLD
    : { ...view, cx, cy, scale };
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

function sampleAngles(angle: number, phase: number, cosPeak: number) {
  const steps = Math.max(2, Math.ceil(angle / rad));
  const step = angle / steps;
  const samples = Array.from({ length: steps }, (_, i) => step * (i + 1));
  // z(t) = p.z cos(t) + tangent.z sin(t)。弧顶可能在两次采样间，单独补上纬度极值。
  const peak = phase < 0 ? phase + Math.PI : phase;
  if (peak <= 0 || peak >= angle) return samples;
  const insert = (t: number) => {
    // 跳过端点和已有采样点（角距 10⁻¹⁰ 弧度约 0.64 毫米）。
    if (t > 0 && t < angle && Math.abs(t - Math.round(t / step) * step) > 1e-10)
      samples.push(t);
  };
  insert(peak);
  // 靠近极点时经度变化很快。按距极点的角距逐级加密两侧的线段。
  for (let d = Math.max(1e-8, cosPeak / 2); d < step; d *= 2) {
    insert(peak - d);
    insert(peak + d);
  }
  return samples.sort((a, b) => a - b);
}

/** 在起点的切平面上旋转，避免近对跖点插值时两个大数相消。 */
export function greatCircle(a: Point, b: Point): Position[][] {
  const p = cartesian(a),
    q = cartesian(b);
  const nx = p.y * q.z - p.z * q.y,
    ny = p.z * q.x - p.x * q.z,
    nz = p.x * q.y - p.y * q.x;
  const magnitude = Math.hypot(nx, ny, nz);
  // 重合点没有线段，对跖点没有唯一最短路径。
  if (magnitude < 1e-14) return [];
  const endLat = b.latitude,
    startLat = a.latitude;
  let start = a.longitude,
    end = b.longitude;
  // 极点没有唯一的经度。过极点时分别画两条经线，避免平面投影中的水平折线。
  if (Math.abs(startLat) === 90) start = end;
  if (Math.abs(endLat) === 90) end = start;
  if (Math.abs(Math.abs(start - end) - 180) < 1e-12) {
    const pole = startLat + endLat > 0 ? 90 : -90;
    return [
      [
        [start, startLat],
        [start, pole],
      ],
      [
        [end, pole],
        [end, endLat],
      ],
    ];
  }
  // 恰好落在 ±180° 的端点应属于相邻一侧，避免产生零长度 LineString。
  if (Math.abs(start) === 180 && Math.abs(end - start) > 180) start = -start;
  if (Math.abs(end) === 180 && Math.abs(end - start) > 180) end = -end;
  if (start === end)
    return [
      [
        [start, startLat],
        [end, endLat],
      ],
    ];

  const angle = Math.atan2(magnitude, p.x * q.x + p.y * q.y + p.z * q.z);
  const tangent = {
    x: (ny * p.z - nz * p.y) / magnitude,
    y: (nz * p.x - nx * p.z) / magnitude,
    z: (nx * p.y - ny * p.x) / magnitude,
  };
  const samples = sampleAngles(
    angle,
    Math.atan2(tangent.z, p.z),
    Math.abs(nz) / magnitude,
  );
  let line: Position[] = [[start, startLat]];
  const parts = [line];
  for (const [i, t] of samples.entries()) {
    const final = i === samples.length - 1;
    const c = Math.cos(t),
      s = Math.sin(t);
    const x = p.x * c + tangent.x * s,
      y = p.y * c + tangent.y * s,
      z = p.z * c + tangent.z * s;
    let lon = final ? end : Math.atan2(y, x) / rad;
    // 对称路径的采样点可能恰在反经线。舍去浮点余差，避免与切分点重合。
    if (!final && Math.abs(Math.abs(lon) - 180) < 1e-10)
      lon = Math.sign(lon) * 180;
    const lat = final ? endLat : Math.atan2(z, Math.hypot(x, y)) / rad;
    const [prev] = line.at(-1)!;
    if (Math.abs(lon - prev) > 180) {
      const edge = prev > 0 ? 180 : -180;
      // 大圆平面 n·r=0 在反经线相交处有 tan(lat)=nx/nz。
      const crossing = Math.atan(nx / nz) / rad;
      if (prev !== edge) line.push([edge, crossing]);
      line = [[-edge, crossing]];
      parts.push(line);
      if (lon === -edge) continue;
    }
    line.push([lon, lat]);
  }
  return parts;
}
export function distanceTraces(places: Point[], mode: RouteMode = "base") {
  const legs = routeLegs(places, mode);
  // 双点往返的两条线完全重叠，地图只画一次。导出保留两个独立方向。
  if (mode === "loop" && places.length === 2) legs.pop();
  return legs.flatMap(({ from, to }) =>
    greatCircle(places[from]!, places[to]!),
  );
}
export function asSvg(points: Position[]) {
  return points
    .map(
      ([x, y], i) =>
        (i === 0 ? "M" : "L") +
        (180 + x).toFixed(6) +
        " " +
        (90 - y).toFixed(6),
    )
    .join("");
}
