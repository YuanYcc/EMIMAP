import { describe, it, expect } from "vitest";
import {
  guessZone,
  localTime,
  instantsAt,
  evaluateMeeting,
  bestStarts,
  type Rules,
} from "@/lib/geo/meeting";
import { calendarText } from "@/lib/client/calendar";
const chicago = "America/Chicago",
  ny = "America/New_York",
  london = "Europe/London",
  tokyo = "Asia/Tokyo";
const rules: Rules = {
  from: 9 * 60,
  until: 18 * 60,
  weekends: false,
  duration: 60,
};
const iso = (n: number) => new Date(n).toISOString().slice(0, 16);
const instant = Date.parse;
describe("跨区协作", () => {
  it("构造本地时刻时拒绝非法日期和夏令时缺口，返回重复的两个时刻", () => {
    expect(instantsAt("2026-03-08", "02:15", ny)).toEqual([]);
    expect(instantsAt("2026-11-01", "01:30", ny).map(iso)).toEqual([
      "2026-11-01T05:30",
      "2026-11-01T06:30",
    ]);
    expect(instantsAt("2026-10-25", "01:20", london).map(iso)).toEqual([
      "2026-10-25T00:20",
      "2026-10-25T01:20",
    ]);
    expect(
      instantsAt("2026-04-05", "01:40", "Australia/Lord_Howe").map(iso),
    ).toEqual(["2026-04-04T14:40", "2026-04-04T15:10"]);
    expect(instantsAt("2011-12-30", "08:30", "Pacific/Apia")).toEqual([]);
    for (const invalid of ["2026-02-29", "2025-13-01", "", "not-a-day"])
      expect(instantsAt(invalid, "00:00", "UTC")).toEqual([]);
    for (const invalid of ["24:00", "12:60", "", "00:00Z"])
      expect(instantsAt("2026-01-01", invalid, "UTC")).toEqual([]);
  });
  it("自动推算可离线使用，极区和固定偏移区标出不确定性", () => {
    expect(guessZone({ latitude: 51.5074, longitude: -0.1278 })).toMatchObject({
      zone: london,
      uncertain: false,
    });
    expect(guessZone({ latitude: 35.6762, longitude: 139.6503 }).zone).toBe(
      tokyo,
    );
    for (const latitude of [90, -90, 0])
      expect(guessZone({ latitude, longitude: 0 }).uncertain).toBe(true);
    expect(guessZone({ latitude: 91, longitude: 0 })).toMatchObject({
      zone: "UTC",
      uncertain: true,
    });
  });
  it("时区换算支持四分之一小时偏移和跨日跨年", () => {
    const at = instant("2025-12-31T18:15:00Z");
    expect(localTime(at, "Asia/Kathmandu")).toMatchObject({
      day: "2026-01-01",
      clock: "00:00",
      offset: 345,
      weekday: 4,
    });
    expect(localTime(at, "Pacific/Kiritimati")).toMatchObject({
      day: "2026-01-01",
      clock: "08:15",
      offset: 840,
    });
    expect(localTime(at, "Pacific/Pago_Pago")).toMatchObject({
      day: "2025-12-31",
      clock: "07:15",
      offset: -660,
    });
    expect(instantsAt("2026-01-01", "00:00", "Asia/Kathmandu")).toEqual([at]);
  });
  it("按完整持续时间判断是否在工作时段，包含下班前最后一分钟，留意跨日和时钟跳变", () => {
    const at = instant("2026-05-29T16:00:00Z");
    const start = (day: string) =>
      evaluateMeeting(instant(day), [london], rules)[0]!;
    expect(
      evaluateMeeting(at, [london, ny, tokyo], rules).map((x) => x.status),
    ).toEqual(["ok", "ok", "weekend"]);
    expect(start("2026-05-29T16:01:00Z").status).toBe("outside");
    expect(start("2026-05-30T09:00:00Z").status).toBe("weekend");
    const allDay = { ...rules, from: 0, until: 1440, weekends: true };
    expect(
      evaluateMeeting(instant("2026-11-01T05:30Z"), [ny], allDay)[0]?.status,
    ).toBe("transition");
    expect(
      evaluateMeeting(instant("2026-03-08T06:45Z"), [ny], allDay)[0]?.status,
    ).toBe("transition");
    expect(
      evaluateMeeting(instant("2026-01-01T23:00Z"), ["UTC"], allDay)[0]?.status,
    ).toBe("ok");
    expect(
      evaluateMeeting(instant("2026-01-01T23:15Z"), ["UTC"], allDay)[0]?.status,
    ).toBe("outside");
  });
  it("从选定时刻起按一刻钟搜索，找到多个分开的时段，区分无交集和部分匹配", () => {
    const at = instant("2026-07-03T13:01Z");
    const zones = [ny, london, chicago, ny];
    const choices = bestStarts(at, zones, rules);
    expect(choices.map((c) => iso(c.at))).toEqual([
      "2026-07-03T14:00",
      "2026-07-06T14:00",
      "2026-07-07T14:00",
    ]);
    for (const item of choices) expect(item.count).toBe(4);
    expect(bestStarts(at, [ny, tokyo], rules)[0]?.count).toBe(1);
    expect(
      bestStarts(at, ["UTC"], { ...rules, from: 570, until: 600 }),
    ).toEqual([]);
    expect(
      bestStarts(at, ["UTC"], { ...rules, from: 1080, until: 540 }),
    ).toEqual([]);
    expect(bestStarts(at, [], rules)).toEqual([]);
  });
  it("不同地点、闰日、夏令时和半小时时区逐个往返核对", () => {
    for (const zone of [
      ny,
      london,
      tokyo,
      "Australia/Lord_Howe",
      "Asia/Kathmandu",
      "Pacific/Apia",
      "Pacific/Chatham",
      "Africa/Casablanca",
      "Australia/Eucla",
      "Asia/Kolkata",
      "UTC",
    ]) {
      for (let i = 0; i < 120; i++) {
        const at = Date.UTC(2024, 0, i * 9 + 1, i % 24, (13 * i) % 60);
        const local = localTime(at, zone);
        expect(instantsAt(local.day, local.clock, zone)).toContain(at);
      }
    }
  });
  it("在半小时调整和跨日期线时按每个点的实际日历核对 7 日搜索", () => {
    const days = [
      "2026-04-04T09:51Z",
      "2011-12-29T15:03Z",
      "2026-03-07T22:12Z",
    ];
    const zones = [ny, "Australia/Lord_Howe", "Pacific/Apia", "Asia/Kathmandu"];
    const hours = { from: 60, until: 900, duration: 90, weekends: true };
    for (const day of days) {
      const start = instant(day);
      const matches: { at: number; count: number }[] = [];
      for (
        let at = Math.ceil(start / 900000) * 900000;
        at < start + 604800000;
        at += 900000
      ) {
        const count = evaluateMeeting(at, zones, hours).filter(
          (r) => r.status === "ok",
        ).length;
        matches.push({ at, count });
      }
      const max = Math.max(...matches.map((item) => item.count));
      const expected = matches
        .filter(
          (item, i) => item.count === max && matches[i - 1]?.count !== max,
        )
        .slice(0, 3);
      expect(bestStarts(start, zones, hours)).toEqual(expected);
    }
  });
});

describe("私有 ICS", () => {
  it("以明确 UTC 或全天日期表示各项，处理闰年，保留中文和逗号并按 UTF-8 折行", () => {
    const raw = calendarText(
      [
        {
          title: "对比，项目;A,B\\C\r\nATTENDEE:mail@example.org",
          day: "2024-02-29",
        },
        {
          title: "协作🌐".repeat(20),
          start: instant("2026-11-01T05:30Z"),
          duration: 45,
        },
      ],
      instant("2026-05-01T00:01:02Z"),
    );
    const unfolded = raw.replace(/\r\n /g, "");
    expect(unfolded).toContain("DTSTART;VALUE=DATE:20240229\r\n");
    expect(unfolded).toContain(
      "DTSTART:20261101T053000Z\r\nDTEND:20261101T061500Z",
    );
    expect(unfolded).toContain("DTSTAMP:20260501T000102Z\r\n");
    expect(unfolded).toContain("对比，项目\\;A\\,B\\\\C\\nATTENDEE");
    expect(unfolded).toContain("SUMMARY:" + "协作🌐".repeat(20) + "\r\n");
    expect(unfolded).not.toMatch(
      /\r\n(?:METHOD|ATTENDEE|ORGANIZER|URL|LOCATION|DESCRIPTION):/i,
    );
    expect(raw.endsWith("END:VCALENDAR\r\n")).toBe(true);
    for (const part of raw.split("\r\n"))
      expect(Buffer.byteLength(part)).toBeLessThanOrEqual(75);
    const ids = [...unfolded.matchAll(/UID:(.*)\r\n/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(2);
  });
  it("拒绝无效日期和期限，不接受自定义属性", () => {
    expect(() => calendarText([])).toThrow();
    for (const day of ["2023-02-29", "2026-12-09\nUID:extra", "2026-7-2"])
      expect(() => calendarText([{ title: "x", day }])).toThrow();
    for (const duration of [-1, 0, 1e6, NaN, 5.3])
      expect(() =>
        calendarText([{ title: "x", start: Date.now(), duration }]),
      ).toThrow();
  });
});
