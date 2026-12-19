import { describe, expect, it } from "vitest";
import { atlasPlace } from "@/lib/geo/atlas";
import { geoReport, markdownReport, routeGeoReport } from "@/lib/geo/reports";
import { routePointsSchema } from "@/lib/geo/route";
import { parseRouteGeoJson, MAX_ROUTE_BYTES } from "@/lib/geo/route-io";

const tokyo = atlasPlace(35.6762, 139.6503);
const sf = atlasPlace(37.7749, -122.4194);
const london = atlasPlace(51.5074, -0.1278);
const points = [tokyo, sf, london];
const point = (coordinates: unknown, name: unknown = "地点") => ({
  type: "Feature",
  properties: { name },
  geometry: { type: "Point", coordinates },
});
const collection = (...features: unknown[]) => ({
  type: "FeatureCollection",
  features,
});

describe("行程 GeoJSON", () => {
  it("行程专用导出剔除无关字段，保留编号、反经线分段、方向和顺序", () => {
    const content = routeGeoReport(
      [{ ...tokyo, displayName: "无关地址" }, sf, london] as typeof points,
      "loop",
      "mi",
    );
    expect(content).not.toContain("无关地址");
    const data = JSON.parse(content);
    expect(data.features[0].geometry.coordinates).toEqual([139.6503, 35.6762]);
    expect(data.route.legs).toHaveLength(3);
    expect(data.route.legs[2]).toMatchObject({ from: 3, to: 1 });
    expect(
      data.features.filter(
        (f: { properties: { leg?: number } }) => f.properties.leg === 1,
      ),
    ).toHaveLength(2);
    expect(parseRouteGeoJson(content)).toEqual({
      points: routePointsSchema.parse(points),
      mode: "loop",
      unit: "mi",
    });
    data.features.reverse();
    data.route.legs[0].distanceKm = 1;
    data.features[0].geometry.coordinates = ["外部伪造的路径"];
    expect(parseRouteGeoJson(JSON.stringify(data))).toEqual(
      parseRouteGeoJson(content),
    );
  });
  it("完整和旧版报告仅重建测距点，避免混入当前选点、备注和历史", () => {
    const full = geoReport(
      london,
      [
        {
          id: "private",
          name: "隐私",
          notes: "内部备注",
          country: null,
          osmMetadata: null,
          adminArea: null,
          latitude: 1,
          longitude: 2,
          createdAt: "2025-01-01T00:00:00Z",
        },
      ],
      [tokyo, sf],
      null,
      "route",
      "nmi",
    );
    expect(full).toContain("内部备注");
    const parsed = parseRouteGeoJson(full);
    expect(parsed).toEqual({
      points: routePointsSchema.parse([tokyo, sf]),
      mode: "route",
      unit: "nmi",
    });
    const legacy = JSON.parse(full);
    delete legacy.route;
    expect(parseRouteGeoJson(JSON.stringify(legacy))).toEqual({
      ...parsed,
      mode: "base",
      unit: "km",
    });
    expect(() => parseRouteGeoJson(geoReport(london, [], [], null))).toThrow(
      /没有测距点/,
    );
    const md = markdownReport(tokyo, points, null, "loop", "mi");
    expect(md).toContain("闭合行程");
    expect(md).toContain("3 → 1");
    expect(md).toContain("初始方位");
    expect(md).toContain("mi");
  });
  it("支持纯点列表、MultiPoint 与首尾重合的 LineString，始终经度在前", () => {
    const dots = parseRouteGeoJson(
      "\ufeff" +
        JSON.stringify(collection(point([100, 1]), point([110, -4, 300]))),
    );
    expect(dots.points[0]).toMatchObject({ latitude: 1, longitude: 100 });
    expect(dots.mode).toBe("route");
    expect(
      parseRouteGeoJson(
        JSON.stringify({
          type: "MultiPoint",
          coordinates: [
            [2, 3],
            [4, 5],
          ],
        }),
      ).points,
    ).toHaveLength(2);
    const line = parseRouteGeoJson(
      JSON.stringify({
        type: "Feature",
        properties: null,
        geometry: {
          type: "LineString",
          coordinates: [
            [180, 2],
            [0, 4],
            [2, 7],
            [-180, 2],
          ],
        },
      }),
    );
    expect(line.points).toHaveLength(3);
    expect(line.mode).toBe("loop");
  });
  it("预览前限制总大小、坐标系、范围、数量、唯一性与文本", () => {
    expect(() => parseRouteGeoJson("x".repeat(MAX_ROUTE_BYTES + 1))).toThrow(
      /1 MiB/,
    );
    expect(() => parseRouteGeoJson("地".repeat(MAX_ROUTE_BYTES / 2))).toThrow(
      /1 MiB/,
    );
    expect(() => parseRouteGeoJson("{")).toThrow(/JSON/);
    for (const invalid of [
      {},
      null,
      [],
      { type: "Point", coordinates: [1] },
      point([91, 100]),
      point([-181, 52]),
      point([0, 0, null]),
      point([2, "4"]),
      point([true, false]),
      point([0, 0], {}),
      point([0, 0], "x".repeat(161)),
      point([0, 0], "伪造\u202e"),
      {
        ...collection(point([1, 2])),
        crs: { type: "name", properties: { name: "EPSG:3857" } },
      },
      { type: "LineString", coordinates: [[0, 0]] },
      {
        type: "MultiPoint",
        coordinates: [
          [2, 3],
          [2, 3],
        ],
      },
      collection(point([1, 2]), point([1, 2])),
      collection(...Array.from({ length: 13 }, (_, i) => point([i, 0]))),
      collection(point([1, 2]), {
        ...point([2, 3]),
        geometry: { type: "Polygon", coordinates: [] },
      }),
    ])
      expect(() => parseRouteGeoJson(JSON.stringify(invalid))).toThrow();
    const data = JSON.parse(routeGeoReport(points, "loop", "mi"));
    data.features[0].properties.index = 2;
    expect(() => parseRouteGeoJson(JSON.stringify(data))).toThrow(/编号/);
  });
});
