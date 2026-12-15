import { regionByCode } from "./regions";
type Position = [number, number];
type Shape = Position[][];
export type Area = {
  properties: { code: string; label: string };
  geometry:
    | { type: "Polygon"; coordinates: Shape }
    | { type: "MultiPolygon"; coordinates: Shape[] };
};
export function indexAreas(areas: Area[]) {
  return areas.flatMap(({ properties, geometry }) => {
    const list =
      geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.coordinates;
    return list.map((rings) => {
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const [x, y] of rings[0] ?? []) {
        minX = Math.min(x, minX);
        minY = Math.min(y, minY);
        maxX = Math.max(x, maxX);
        maxY = Math.max(y, maxY);
      }
      return { ...properties, rings, minX, minY, maxX, maxY };
    });
  });
}

function inside(ring: Position[], x: number, y: number) {
  let contained = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      contained = !contained;
  }
  return contained;
}

/** 使用原有底图的多边形与孔洞。海岸和边界是小比例尺近似值，不推测城市和海拔。 */
export function atPoint(
  polygons: ReturnType<typeof indexAreas>,
  lat: number,
  lon: number,
) {
  const found = polygons.find(
    (p) =>
      p.minX <= lon &&
      p.maxX >= lon &&
      p.minY <= lat &&
      p.maxY >= lat &&
      p.rings[0] &&
      inside(p.rings[0], lon, lat) &&
      !p.rings.slice(1).some((r) => inside(r, lon, lat)),
  );
  return found
    ? {
        code: found.code,
        name: regionByCode.get(found.code)?.name ?? found.label,
      }
    : undefined;
}
