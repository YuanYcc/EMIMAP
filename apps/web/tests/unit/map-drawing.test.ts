import { describe, it, expect } from "vitest";
import { atlasPlace } from "@/lib/geo/atlas";
import {
  cleanPoint,
  distanceTraces,
  greatCircle,
  keyFor,
  WORLD,
  viewRect,
  zoomView,
} from "@/lib/geo/drawing";
import { geoReport, markdownReport, replayQuestion } from "@/lib/geo/reports";
import { regionAt } from "@/lib/geo/local-index";

describe("地图交互几何", () => {
  const tokyo = atlasPlace(35.6762, 139.6503),
    sf = atlasPlace(37.7749, -122.4194),
    shanghai = atlasPlace(31.2304, 121.4737);
  it("跨反经线时线路分段衔接，不画穿欧洲的连线", () => {
    for (const [origin, destination] of [
      [tokyo, sf],
      [sf, tokyo],
    ] as const) {
      const parts = greatCircle(origin, destination);
      expect(parts).toHaveLength(2);
      expect(parts[0]!.at(-1)![0]).toBe(-parts[1]![0]![0]);
      expect(parts[0]!.at(-1)![1]).toBeCloseTo(parts[1]![0]![1]);
      for (const part of parts) {
        expect(part.length).toBeGreaterThan(1);
        part.forEach(([x, y], i) => {
          expect(Math.abs(x)).toBeLessThanOrEqual(180);
          expect(Math.abs(y)).toBeLessThanOrEqual(90);
          if (i) expect(Math.abs(x - part[i - 1]![0])).toBeLessThan(12);
        });
      }
    }
    expect(distanceTraces([sf, sf])).toEqual([]);
    expect(greatCircle(cleanPoint(0, 0), cleanPoint(0, 180))).toEqual([]);
  });
  it("SVG 屏幕宽高比、锚点和坐标精度", () => {
    for (const ratio of [0.8, 1.5, 2.5]) {
      const before = viewRect(WORLD, ratio);
      const after = viewRect(zoomView(WORLD, ratio, 4, 0.46, 0.51), ratio);
      expect(after.w / after.h).toBeCloseTo(ratio);
      expect(before.x + 0.46 * before.w).toBeCloseTo(after.x + 0.46 * after.w);
      expect(before.y + 0.51 * before.h).toBeCloseTo(after.y + 0.51 * after.h);
    }
    expect(keyFor(cleanPoint(100, 181))).toBe("90,-179");
    expect(keyFor(cleanPoint(0.000003, -181))).toBe("0.000003,179");
    expect(regionAt(48.8, 2.35)?.code).toBe("FR");
    expect(regionAt(0, -140)).toBeUndefined();
  });
  it("回放旧记录不会联网，也不会把其他坐标的问答写入当前导出", () => {
    const record = replayQuestion({
      id: "old",
      prompt: "旧提问",
      latitude: tokyo.latitude,
      longitude: tokyo.longitude,
      placeName: "东京历史点",
      provider: "openai",
      model: "旧模型",
      measuredFacts: {},
      webSources: [],
      aiAnalysis: "原有推断",
      createdAt: "2010-01-01T00:00:00Z",
    });
    expect(record.place.queriedAt).toBe(record.createdAt);
    expect(record.place.receipt?.source).toContain("未存");
    expect(geoReport(tokyo, [], [], record)).toContain("原有推断");
    expect(geoReport(sf, [], [tokyo, sf], record)).not.toContain("原有推断");
    expect(markdownReport(shanghai, [sf, tokyo], record)).not.toContain(
      "旧提问",
    );
    expect(
      JSON.parse(geoReport(sf, [], [tokyo, sf], record)).features.filter(
        (f: { geometry: { type: string } }) => f.geometry.type === "LineString",
      ),
    ).toHaveLength(2);
  });
});
