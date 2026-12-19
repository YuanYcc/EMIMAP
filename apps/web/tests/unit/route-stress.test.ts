import { it } from "vitest";
import {
  greatCircle,
  distanceTraces,
  viewRect,
  type Point,
} from "@/lib/geo/drawing";
import { measureLeg } from "@/lib/geo/route-metrics";
import {
  frameRoute,
  routeBounds,
  nearestLongitude,
} from "@/lib/geo/route-view";
import { parseRouteGeoJson } from "@/lib/geo/route-io";
import { routeGeoReport } from "@/lib/geo/reports";
import { routePointsSchema } from "@/lib/geo/route";

// 固定种子。日常回归用小样本，EMIMAP_ROUTE_STRESS=1 验证 5 万段、2 千份 GeoJSON 和 6 千个图框。
it("大圆分段守恒、行程往返和不同宽高的 SVG 图框", () => {
  const full = process.env.EMIMAP_ROUTE_STRESS === "1";
  let seed = 72876123;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function point(): Point {
    return {
      latitude: +(180 * rand() - 90).toFixed(6),
      longitude: +(360 * rand() - 180).toFixed(6),
    };
  }
  function fail(reason: string, info: object) {
    throw Error(reason + " " + JSON.stringify(info));
  }
  for (let i = 0; i < (full ? 50000 : 200); i++) {
    const a = point(),
      b = point();
    if (i % 10 === 1) b.longitude = i % 20 === 1 ? 180 : -180;
    if (i % 10 === 2) b.latitude = i % 20 === 2 ? 90 : -90;
    if (i % 10 === 3)
      b.longitude = a.longitude + (a.longitude > 0 ? -180 : 180);
    if (i % 10 === 4) {
      b.latitude = -a.latitude;
      b.longitude = a.longitude + (a.longitude > 0 ? -180 : 180);
    }
    if (i % 10 === 5) {
      b.latitude = -a.latitude;
      b.longitude = a.longitude + (a.longitude > 0 ? -179.999999 : 179.999999);
    }
    if (i % 10 === 6) {
      b.latitude = a.latitude;
      b.longitude = a.longitude + 0.000001;
    }
    if (i % 10 === 7) {
      a.latitude = 89.999999;
      b.latitude = -89.999999;
    }
    if (i % 10 === 8) {
      b.latitude = a.latitude;
      b.longitude = -a.longitude;
    }
    const arc = greatCircle(a, b);
    const direct = measureLeg(a, b);
    if ((direct.antipodal || direct.km === 0) && arc.length !== 0)
      fail("ambiguous", { a, b });
    if (!direct.antipodal && direct.km > 0 && arc.length === 0)
      fail("missing", { a, b });
    let traced = 0;
    for (const part of arc) {
      if (part.length < 2) fail("short", { a, b });
      for (const [i, [x, y]] of part.entries()) {
        if (!(Math.abs(x) <= 180 && Math.abs(y) <= 90))
          fail("invalid", { a, b, x, y });
        if (i === 0) continue;
        const [u, v] = part[i - 1]!;
        if (Math.abs(x - u) > 180.0000001) fail("long", { a, b, u, v, x, y });
        const distance = measureLeg(
          { latitude: v, longitude: u },
          { latitude: y, longitude: x },
        ).km;
        if (distance === 0) fail("same", { a, b, u, v, x, y });
        traced += distance;
      }
    }
    const err = Math.abs(traced - direct.km);
    if (!direct.antipodal && err > 1e-5)
      fail("inaccurate", { a, b, traced, direct, err });
  }

  for (let i = 0; i < (full ? 2000 : 24); i++) {
    const points = Array.from({ length: (i % 11) + 2 }, () => point());
    if (i % 6 === 0)
      points.forEach((p) => {
        p.longitude = p.longitude / 100 + (p.longitude >= 0 ? -180 : 180);
        p.latitude = p.latitude / 100;
      });
    const mode = (["base", "route", "loop"] as const)[i % 3]!;
    const positions = routePointsSchema.parse(
      points.map((p, j) => ({ ...p, name: "坐标 " + j })),
    );
    const report = routeGeoReport(positions, mode, "km");

    const parsed = parseRouteGeoJson(report);
    if (
      parsed.mode !== mode ||
      JSON.stringify(parsed.points) !== JSON.stringify(positions)
    )
      fail("roundtrip", { points });
    const lines = distanceTraces(points, mode);
    const bounds = routeBounds(points, lines)!;
    for (const [w, h] of [
      [320, 180],
      [1280, 750],
      [550, 260],
    ] as const) {
      const { view, padding } = frameRoute(bounds, w, h),
        rect = viewRect(view, w / h);
      let offscreen = false,
        cropped = false;
      for (const p of points) {
        const x =
          ((180 +
            (rect.wrap
              ? nearestLongitude(p.longitude, rect.x + rect.w / 2 - 180)
              : p.longitude) -
            rect.x) *
            w) /
          rect.w;
        const y = ((90 - p.latitude - rect.y) * h) / rect.h;
        if (!(x >= 0 && x <= w && y >= 0 && y <= h)) offscreen = true;
        if (
          x < padding.left - 0.1 ||
          x > w - padding.right + 0.1 ||
          y < padding.top - 0.1 ||
          y > h - padding.bottom + 0.1
        )
          cropped = true;
      }
      if (offscreen) fail("offscreen", { w, h, bounds, view, rect });
      else if (cropped) fail("cropped", { w, h, bounds, view, rect });
    }
  }
}, 90000);
