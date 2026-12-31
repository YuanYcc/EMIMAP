import { useMemo } from "react";
import { distanceTraces, type Point, type Position } from "@/lib/geo/drawing";
import { nearestLongitude, routeBounds } from "@/lib/geo/route-view";
import styles from "./route-optimizer.module.css";

const width = 480;
const height = 248;

// Keep the same frame for both routes. The source lines split at ±180°,
// so each intact part can be translated to the correct copy of the world.
function sketch(points: Point[], order: number[], loop: boolean) {
  const mode = loop ? "loop" : "route";
  const original = distanceTraces(points, mode);
  const proposed = distanceTraces(
    order.map((i) => points[i]!),
    mode,
  );
  const { west, east, north, south } = routeBounds(points, [
    ...original,
    ...proposed,
  ])!;
  const center = (west + east) / 2;
  const scale = Math.min(
    (width - 62) / (east - west),
    (height - 54) / (north - south),
    1e9,
  );
  const x = (lon: number) => width / 2 + (lon - center) * scale;
  const y = (lat: number) => height / 2 + ((north + south) / 2 - lat) * scale;
  function trace(line: Position[]) {
    const lon = line[Math.floor(line.length / 2)]![0];
    const shift = nearestLongitude(lon, center) - lon;
    return line
      .map(([a, b]) => x(a + shift).toFixed(2) + "," + y(b).toFixed(2))
      .join(" ");
  }
  return {
    // Skip the generalized land mask at street scale, where its coastline
    // is misleading. Keep the route legible down to metre-scale trips.
    maps:
      scale > 200
        ? []
        : [-360, 0, 360]
            .map((offset) => ({
              x: x(offset - 180),
              y: y(90),
              width: 360 * scale,
              height: 180 * scale,
            }))
            .filter((map) => map.x < width && map.x + map.width > 0),
    paths: [original.map(trace), proposed.map(trace)],
    pins: points.map((p) => ({
      x: x(nearestLongitude(p.longitude, center)),
      y: y(p.latitude),
    })),
  };
}

export function RouteSketch({
  points,
  order,
  loop,
  original,
}: {
  points: Point[];
  order: number[];
  loop: boolean;
  original: boolean;
}) {
  const data = useMemo(
    () => sketch(points, order, loop),
    [points, order, loop],
  );
  return (
    <svg
      className={styles.map}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      {data.maps.map((rect) => (
        <image
          key={rect.x}
          {...rect}
          opacity="0.26"
          href="/atlas/world-overview.svg"
        />
      ))}
      {(original ? data.paths[0] : data.paths[1])!.map((path, j) => (
        <polyline
          key={j}
          points={path}
          fill="none"
          stroke={original ? "#ffd68a" : "#54f6d3"}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={original ? "6 5" : undefined}
        />
      ))}
      {data.pins.map(({ x, y }, i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <circle
            r="12"
            fill={i === 0 ? "#095fd0" : "#0d2944"}
            stroke="#f1fbff"
            strokeWidth="1.8"
          />
          <text
            y="4.5"
            fill="white"
            fontSize="13"
            fontWeight="650"
            textAnchor="middle"
          >
            {i + 1}
          </text>
        </g>
      ))}
    </svg>
  );
}
