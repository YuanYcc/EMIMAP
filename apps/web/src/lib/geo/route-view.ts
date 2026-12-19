import {
  clamp,
  MAX_SVG_SCALE,
  type Point,
  type Position,
  type View,
} from "./drawing";

type Bounds = { west: number; east: number; south: number; north: number };

export function nearestLongitude(lon: number, center: number) {
  return lon + 360 * Math.round((center - lon) / 360);
}

/** 每段已经在反经线断开。找未被弧线占用的最大经度间隔，把图缝放在间隔内。 */
export function routeBounds(
  points: Point[],
  lines: Position[][],
): Bounds | null {
  if (!points.length) return null;
  let north = -90,
    south = 90;
  const intervals: [number, number][] = [];
  const cover = (line: Position[]) => {
    let min = 180,
      max = -180;
    for (const [lon, lat] of line) {
      min = Math.min(min, lon);
      max = Math.max(max, lon);
      north = Math.max(north, lat);
      south = Math.min(south, lat);
    }
    if (line.length) intervals.push([min, max]);
  };
  for (const p of points) cover([[p.longitude, p.latitude]]);
  for (const line of lines) cover(line);
  intervals.sort((a, b) => a[0] - b[0]);
  const west = intervals[0]![0];
  let east = west,
    gap = 0,
    seam = west;
  for (const [start, end] of intervals) {
    if (start - east > gap) {
      gap = start - east;
      seam = start;
    }
    east = Math.max(east, end);
  }
  return gap > 360 - (east - west)
    ? { west: seam, east: seam + 360 - gap, south, north }
    : { west, east, south, north };
}

/** MapLibre 与等距圆柱投影共用留白，避让搜索栏、缩放按钮和署名。 */
export function frameRoute(bounds: Bounds, width: number, height: number) {
  const compact = height < 485;
  const padding = {
    top: Math.min(height * 0.33, compact ? 72 : 102),
    bottom: Math.min(height * 0.33, compact ? 85 : 64),
    left: Math.min(width * 0.12, 52),
    right: Math.min(width * 0.22, compact ? 60 : 90),
  };
  const { west, east, south, north } = bounds;
  // 环绕视图保持经度中心不偏移，避免宽行程的一端被归入相邻世界。
  if (east > 180) padding.left = padding.right;
  const base = Math.max(360 / width, 180 / height);
  const span = Math.max(
    (east - west) / (width - padding.left - padding.right),
    (north - south) / (height - padding.top - padding.bottom),
  );
  const scale = span > 0 ? clamp(base / span, 0.25, MAX_SVG_SCALE) : 5;
  const step = base / scale;
  const view: View = {
    cx: 180 + (west + east) / 2 + (step * (padding.right - padding.left)) / 2,
    cy: 90 - (south + north) / 2 + (step * (padding.bottom - padding.top)) / 2,
    scale,
    floor: Math.min(scale, 1),
    wrap: east > 180,
  };
  return { view, padding };
}
