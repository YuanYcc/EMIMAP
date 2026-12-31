import { describe, it, expect } from "vitest";
import { cities, cityItinerary } from "@/lib/home/cities";
import {
  cityDay,
  defaultCities,
  readClocks,
  relativeDay,
  replaceCity,
} from "@/lib/home/clocks";
import { localTime } from "@/lib/geo/local-time";

describe("世界时钟", () => {
  it("只接受不同的内置城市，损坏的偏好和异常地址不会生成路线", () => {
    for (const value of [
      undefined,
      [],
      "",
      "london",
      "london,tokyo,London",
      "london,london,tokyo",
      "tokyo,,shanghai",
      "31.2,121.4,beijing",
      "x".repeat(81),
    ]) {
      expect(cityItinerary(value)).toBeUndefined();
      expect(
        readClocks(cities, JSON.stringify(value) ?? null).map((c) => c.id),
      ).toEqual(defaultCities);
    }
    expect(readClocks(cities, "{").map((c) => c.id)).toEqual(defaultCities);
    expect(
      cityItinerary("newyork,beijing,zurich")?.points.map((c) => c.name),
    ).toEqual(["纽约", "北京", "苏黎世"]);
  });
  it("已选城市换位，半小时时区和跨年日期按实际时刻换算", () => {
    expect(cities).toHaveLength(26);
    expect(new Set(cities.map((c) => c.id)).size).toBe(cities.length);
    const original = readClocks(cities, '["bengaluru","newyork","tokyo"]');
    const swapped = replaceCity(original, 0, original[1]!);
    expect(original[0]?.id).toBe("bengaluru");
    expect(swapped.map((c) => c.id)).toEqual(["newyork", "bengaluru", "tokyo"]);
    const times = swapped.map((c) =>
      localTime(Date.parse("2026-12-31T17:45Z"), c.zone),
    );
    expect(times.map((t) => t.clock)).toEqual(["12:45", "23:15", "02:45"]);
    expect(times.map((t) => relativeDay(t.day, times[1]!.day))).toEqual([
      "同日",
      "同日",
      "次日",
    ]);
    expect(relativeDay("2026-12-31", "2027-01-01")).toBe("前日");
  });
  it("春季跳过不存在的时段，秋季保留两次 01:30 及其真实偏移", () => {
    const zone = "America/New_York";
    const spring = cityDay(Date.parse("2026-03-08T08:00Z"), zone);
    const fall = cityDay(Date.parse("2026-11-01T06:30Z"), zone);
    expect(spring).toHaveLength(92);
    expect(spring.some((t) => localTime(t, zone).clock.startsWith("02:"))).toBe(
      false,
    );
    expect(fall).toHaveLength(100);
    expect(
      fall
        .map((t) => localTime(t, zone))
        .filter((t) => t.clock === "01:30")
        .map((t) => t.offset),
    ).toEqual([-240, -300]);
  });
});
