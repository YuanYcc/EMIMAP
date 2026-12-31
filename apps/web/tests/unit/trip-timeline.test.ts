import { describe, expect, it } from "vitest";
import { instantsAt } from "@/lib/geo/meeting";
import {
  exampleMinutes,
  MAX_STAY,
  MAX_TRAVEL,
  tripCalendar,
  tripTimeline,
} from "@/lib/geo/trip-timeline";

const tokyo = "Asia/Tokyo";
const seattle = "America/Los_Angeles";
const ny = "America/New_York";
const leg = (duration: number, stay = 0) => ({ duration, stay });

describe("行程时间轴", () => {
  it("日期变更线两侧的闭合行程可先抵达前一天，再跨两个当地日期返程", () => {
    const [at] = instantsAt("2026-01-01", "06:30", tokyo);
    const trip = tripTimeline(at!, [tokyo, seattle], true, [
      leg(540, 60),
      leg(600),
    ])!;
    expect(trip.travelMinutes).toBe(1140);
    expect(trip.stayMinutes).toBe(60);
    expect(trip.legs[0]).toMatchObject({
      from: 0,
      to: 1,
      departure: { day: "2026-01-01", clock: "06:30", offset: 540 },
      arrival: { day: "2025-12-31", clock: "22:30", offset: -480 },
      days: -1,
    });
    expect(trip.legs[1]).toMatchObject({
      from: 1,
      to: 0,
      departure: { day: "2025-12-31", clock: "23:30" },
      arrival: { day: "2026-01-02", clock: "02:30" },
      days: 2,
    });
  });

  it("停留遇到夏令时跳时，下一段按真实经过的分钟数出发", () => {
    const trip = tripTimeline(
      Date.parse("2026-03-08T05:30Z"),
      ["UTC", ny, "Asia/Kathmandu"],
      false,
      [leg(60, 90), leg(30)],
    )!;
    expect(trip.legs[0]).toMatchObject({
      arrival: { clock: "01:30", offset: -300 },
      stayClockChange: true,
    });
    expect(trip.legs[1]).toMatchObject({
      start: Date.parse("2026-03-08T08:00Z"),
      departure: { clock: "04:00", offset: -240 },
      arrival: { clock: "14:15", offset: 345 },
    });
  });

  it("回拨时相同的钟面读数可相差一小时，日历保留不同 UTC 时间", () => {
    const [first, second] = instantsAt("2026-11-01", "01:30", ny);
    const trip = tripTimeline(first!, [ny, ny], false, [leg(60)])!;
    expect(trip.legs[0]).toMatchObject({
      departure: { clock: "01:30", offset: -240 },
      arrival: { clock: "01:30", offset: -300 },
      days: 0,
    });
    expect(tripCalendar(trip)).toContain(
      "DTSTART:20261101T053000Z\r\nDTEND:20261101T063000Z",
    );
    const later = tripTimeline(second!, [ny, ny], false, [leg(60)])!;
    expect(later.legs[0]!.arrival.clock).toBe("02:30");
    expect(instantsAt("2026-03-08", "02:30", ny)).toEqual([]);
  });

  it("跨闰日停留只改变下一次出发时间，地名仅在明确选择后写入 ICS", () => {
    const trip = tripTimeline(
      Date.parse("2028-02-28T22:30Z"),
      ["UTC", "UTC", "UTC"],
      false,
      [leg(60, 1500), leg(90)],
    )!;
    expect(trip.legs[0]!.stayDays).toBe(2);
    const raw = tripCalendar(trip);
    expect(raw.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(raw.match(/CLASS:PRIVATE/g)).toHaveLength(2);
    expect(raw).toContain("DTSTART:20280228T223000Z\r\nDTEND:20280228T233000Z");
    expect(raw).toContain("DTSTART:20280301T003000Z\r\nDTEND:20280301T020000Z");
    expect(raw).toContain("SUMMARY:行程 1/2\r\n");
    const named = tripCalendar(trip, [
      "起点,甲",
      "中转;站",
      "终点\nATTENDEE:x",
    ]);
    expect(named).toContain("SUMMARY:行程 1/2 · 起点\\,甲 → 中转\\;站");
    expect(named).not.toMatch(/\r\n(?:ATTENDEE|LOCATION|URL|ORGANIZER):/);
  });

  it("示例向上取整到 5 分钟，对跖点也能导出，允许 12 段及最长停留", () => {
    expect(exampleMinutes(0.001)).toBe(5);
    expect(exampleMinutes(850)).toBe(60);
    expect(exampleMinutes(851)).toBe(65);
    expect(exampleMinutes(Math.PI * 6371.0088)).toBeLessThanOrEqual(MAX_TRAVEL);
    const trip = tripTimeline(
      Date.parse("2027-01-01T00:00Z"),
      Array(12).fill("UTC"),
      true,
      Array.from({ length: 12 }, (_, i) =>
        leg(MAX_TRAVEL, i === 11 ? 0 : MAX_STAY),
      ),
    )!;
    expect(trip.travelMinutes).toBe(12 * 1440);
    expect(trip.stayMinutes).toBe(11 * 30 * 1440);
    expect(tripCalendar(trip).match(/BEGIN:VEVENT/g)).toHaveLength(12);
  });

  it("拒绝无效分钟数、未完成的行程和超出四位数年份的当地或 UTC 日期", () => {
    const at = Date.parse("2026-01-01T00:00Z");
    for (const value of [NaN, -1, 1.2, Infinity, MAX_TRAVEL + 1, 0])
      expect(tripTimeline(at, [tokyo, ny], false, [leg(value)])).toBeNull();
    for (const value of [NaN, -1, 1.2, Infinity, MAX_STAY + 1])
      expect(
        tripTimeline(at, [tokyo, ny], true, [leg(1, value), leg(1)]),
      ).toBeNull();
    for (const value of [NaN, at + 1, Date.parse("9999-12-31T23:30Z")])
      expect(tripTimeline(value, [ny, seattle], false, [leg(60)])).toBeNull();
    expect(
      tripTimeline(Date.parse("9999-12-31T17:30Z"), [ny, tokyo], false, [
        leg(1),
      ]),
    ).toBeNull();
    expect(tripTimeline(at, [tokyo, ny], false, [leg(1, 30)])).toBeNull();
    expect(tripTimeline(at, [tokyo, ny], true, [leg(1)])).toBeNull();
    expect(tripTimeline(at, [tokyo], false, [])).toBeNull();
  });
});
