import { describe, expect, it } from "vitest";
import { atlasPlace, estimateSolarUtcOffset } from "@/lib/geo/atlas";
import {
  distanceTraces,
  greatCircle,
  type Point,
  viewRect,
} from "@/lib/geo/drawing";
import {
  routeModeSchema,
  routePointKey,
  routePointsSchema,
} from "@/lib/geo/route";
import {
  bearingText,
  crossesAntimeridian,
  distanceText,
  measureLeg,
  routeLegs,
} from "@/lib/geo/route-metrics";
import {
  frameRoute,
  nearestLongitude,
  routeBounds,
} from "@/lib/geo/route-view";

const point = (latitude: number, longitude: number) => ({
  latitude,
  longitude,
});
const origin = point(0, 0);
const path = [origin, point(0, 1), point(1, 1)];
const tokyo = atlasPlace(35.6762, 139.6503);
const sf = atlasPlace(37.7749, -122.4194);

describe("测距点契约", () => {
  it("仅传递名称、国家和坐标，复算太阳时", () => {
    expect(
      routePointsSchema.parse([
        { ...tokyo, timezoneEstimate: "UTC+20", notes: "隐私" },
      ]),
    ).toEqual([
      {
        latitude: tokyo.latitude,
        longitude: tokyo.longitude,
        country: tokyo.country,
        name: tokyo.name,
        timezoneEstimate: estimateSolarUtcOffset(tokyo.longitude),
      },
    ]);
    expect(routeModeSchema.safeParse("rail").success).toBe(false);
  });

  it("拒绝越界、不可见控制字符及等价坐标", () => {
    expect(routePointKey(point(1, 180))).toBe(routePointKey(point(1, -180)));
    expect(routePointKey(point(-90, 0))).toBe(routePointKey(point(-90, 90)));
    const twelve = Array.from({ length: 12 }, (_, i) => ({
      ...tokyo,
      latitude: i,
    }));
    expect(routePointsSchema.parse(twelve)).toHaveLength(12);
    for (const records of [
      [],
      [...twelve, tokyo],
      [tokyo, tokyo],
      [tokyo, { ...tokyo, longitude: 139.6503001 }],
      [
        { ...tokyo, longitude: 180 },
        { ...tokyo, longitude: -180 },
      ],
      [
        { ...tokyo, latitude: 90 },
        { ...sf, latitude: 90 },
      ],
      [{ ...tokyo, latitude: -91 }],
      [{ ...tokyo, longitude: 181 }],
      [{ ...tokyo, name: " \u202eabc" }],
      [{ ...tokyo, name: "\u0000" }],
    ])
      expect(routePointsSchema.safeParse(records).success).toBe(false);
  });
});

describe("基准、顺序和闭合行程", () => {
  it("以未取整的分段求和，一对点的闭合行程计作往返", () => {
    const legs = (mode: "base" | "route" | "loop") =>
      routeLegs(path, mode).map((l) => [l.from, l.to]);
    expect(legs("base")).toEqual([
      [0, 1],
      [0, 2],
    ]);
    expect(legs("route")).toEqual([
      [0, 1],
      [1, 2],
    ]);
    expect(legs("loop")).toEqual([
      [0, 1],
      [1, 2],
      [2, 0],
    ]);
    expect(routeLegs([], "loop")).toEqual([]);
    expect(routeLegs([origin], "loop")).toEqual([]);
    expect(routeLegs([tokyo, sf], "loop")).toHaveLength(2);
    expect(distanceTraces(path, "route")[1]![0]).toEqual([1, 0]);
    expect(distanceTraces(path, "loop").at(-1)!.at(-1)).toEqual([0, 0]);
    expect(
      routeLegs(path, "route").reduce((total, leg) => total + leg.km, 0),
    ).toBeCloseTo(222.39016047, 7);
  });

  it("以真北为零度顺时针计算初始方位，避免产生 360°", () => {
    expect(routeLegs(path, "route").map((l) => l.bearing)).toEqual([90, 0]);
    expect(measureLeg(origin, point(-1, 0)).bearing).toBe(180);
    expect(measureLeg(origin, point(0, -1)).bearing).toBe(270);
    expect(measureLeg(tokyo, sf).bearing).toBeCloseTo(54.4, 0);
    expect(measureLeg(point(0, 179), point(0, -179)).bearing).toBe(90);
    expect(bearingText(359.98)).toBe("0.0° 北");
    expect(measureLeg(point(90, 120), origin).bearing).toBeNull();
    expect(measureLeg(origin, origin).bearing).toBeNull();
    expect(measureLeg(origin, point(0, 180)).bearing).toBeNull();
    expect(measureLeg(origin, point(0, 180)).km).toBeCloseTo(
      Math.PI * 6371.0088,
      8,
    );
  });

  it("千米、英里、海里换算和短距离精度", () => {
    expect(distanceText(1.852, "nmi")).toBe("1.00");
    expect(distanceText(1.609344, "mi")).toBe("1.00");
    expect(distanceText(1.852, "km")).toBe("1.85");
    expect(distanceText(measureLeg(origin, point(0, 0.000001)).km, "km")).toBe(
      "<0.001",
    );
    expect(distanceText(0, "km")).toBe("0.00");
  });
});

describe("球面路径与跨反经线图框", () => {
  it("南北两极附近补上采样间的弧顶并避免横穿地图的直线", () => {
    for (const sign of [-1, 1]) {
      const ends = [point(89.9 * sign, 0), point(80 * sign, 179.9)];
      const traces = distanceTraces(ends);
      const bounds = routeBounds(ends, traces)!;
      expect(sign === 1 ? bounds.north : -bounds.south).toBeGreaterThan(89.999);
      for (const line of traces) {
        for (let i = 1; i < line.length; i++)
          expect(Math.abs(line[i]![0] - line[i - 1]![0])).toBeLessThan(30);
      }
    }
  });
  it("反经线上的端点和极点不标作穿越，严格对称的弧线不会重复插入切分点", () => {
    expect(crossesAntimeridian(point(60, 179), point(90, -179))).toBe(false);
    expect(crossesAntimeridian(point(60, 180), point(44, -179))).toBe(false);
    for (const sign of [-1, 1]) {
      const a = point(0.999999, 91 * sign);
      const b = point(0.999999, -91 * sign);
      expect(crossesAntimeridian(a, b)).toBe(true);
      const parts = greatCircle(a, b);
      expect(parts).toHaveLength(2);
      for (const line of parts) {
        for (let i = 1; i < line.length; i++) {
          const [x, y] = line[i - 1]!,
            [u, v] = line[i]!;
          expect(measureLeg(point(y, x), point(v, u)).km).toBeGreaterThan(0);
        }
      }
    }
  });
  it("对跖点只报距离，近平点、近对跖点和反经线端点不丢线、不产生零长分段", () => {
    expect(greatCircle(origin, point(0, 180))).toEqual([]);
    expect(greatCircle(point(-50, 22), point(50, -158))).toEqual([]);
    expect(greatCircle(point(90, 0), point(90, 20))).toEqual([]);
    for (const [a, b] of [
      [point(0, 179.999999), origin],
      [point(0, 0.000001), origin],
      [point(89.999999, 0), point(89.999999, 179.7)],
      [point(0, 180), point(2, -179)],
      [point(0, -180), point(1, 180)],
      [point(45, 90), point(40, -90)],
      [point(90, 180), point(75, -60)],
      [tokyo, sf],
      [sf, tokyo],
    ] as const) {
      const pieces = greatCircle(a, b);
      expect(pieces.length).toBeGreaterThan(0);
      let km = 0;
      for (const piece of pieces) {
        expect(piece.length).toBeGreaterThan(1);
        for (const [i, [lon, lat]] of piece.entries()) {
          expect(Math.abs(lon)).toBeLessThanOrEqual(180);
          expect(Math.abs(lat)).toBeLessThanOrEqual(90);
          if (i) {
            const [x, y] = piece[i - 1]!;
            expect(Math.abs(lon - x)).toBeLessThanOrEqual(180);
            km += measureLeg(point(y, x), point(lat, lon)).km;
          }
        }
        expect(piece[0]).not.toEqual(piece.at(-1));
      }
      expect(km).toBeCloseTo(measureLeg(a, b).km, 5);
    }
  });

  it("按弧线而非端点确定纬度范围，日期线两边的点可以在一个局部图框内查看", () => {
    const points = [point(54, 174), point(54, -178)];
    const lines = distanceTraces(points);
    const bounds = routeBounds(points, lines)!;
    expect(bounds.west).toBe(174);
    expect(bounds.east).toBe(182);
    expect(bounds.north).toBeGreaterThan(54);
    expect(routeBounds([], [])).toBeNull();
    for (const [width, height] of [
      [360, 245],
      [1200, 700],
      [320, 180],
    ] as const) {
      const { view, padding } = frameRoute(bounds, width, height);
      const rect = viewRect(view, width / height);
      expect(rect.w).toBeLessThan(30);
      for (const [lon, lat] of lines.flat()) {
        const x =
          ((180 + nearestLongitude(lon, rect.x + rect.w / 2 - 180) - rect.x) *
            width) /
          rect.w;
        const y = ((90 - lat - rect.y) * height) / rect.h;
        expect(x).toBeGreaterThanOrEqual(padding.left - 0.01);
        expect(x).toBeLessThanOrEqual(width - padding.right + 0.01);
        expect(y).toBeGreaterThanOrEqual(padding.top - 0.01);
        expect(y).toBeLessThanOrEqual(height - padding.bottom + 0.01);
      }
    }
  });
});
