import { calendarText } from "../client/calendar";
import { localTime, validWall } from "./meeting";

const minute = 60_000;
// calendarText 的单个定时事件最多 24 小时。中途停留只用来推算下一段的出发时间。
export const MAX_TRAVEL = 1440;
export const MAX_STAY = 30 * 1440;
export const EXAMPLE_KMH = 850;

export function exampleMinutes(km: number) {
  return Math.max(5, Math.ceil((km * 60) / EXAMPLE_KMH / 5) * 5);
}

export function validMinutes(value: number, stay: boolean) {
  return (
    Number.isInteger(value) &&
    value >= (stay ? 0 : 1) &&
    value <= (stay ? MAX_STAY : MAX_TRAVEL)
  );
}

type Local = ReturnType<typeof localTime>;
type Timing = { duration: number; stay: number };

// 两个当地日期各按公历零点取差，避免把夏令时的 23/25 小时日当作经过时间。
function dayChange(before: Local, after: Local) {
  return (Date.parse(after.day) - Date.parse(before.day)) / 86_400_000;
}

/** 只在 UTC 时间轴累加分钟。闭合行程最后一段回到起点，沿用起点时区。 */
export function tripTimeline(
  start: number,
  zones: readonly string[],
  loop: boolean,
  timings: readonly Timing[],
) {
  if (
    zones.length < 2 ||
    timings.length !== zones.length - (loop ? 0 : 1) ||
    !Number.isSafeInteger(start) ||
    start % minute !== 0 ||
    start < Date.UTC(999, 11, 31) ||
    start >= Date.UTC(10000, 0)
  )
    return null;

  const legs = [];
  let at = start;
  let travelMinutes = 0;
  let stayMinutes = 0;
  for (const [from, { duration, stay }] of timings.entries()) {
    if (
      !validMinutes(duration, false) ||
      !validMinutes(stay, true) ||
      (from === timings.length - 1 && stay !== 0)
    )
      return null;
    const to = (from + 1) % zones.length;
    const end = at + duration * minute;
    if (end >= Date.UTC(10000, 0)) return null;
    const departure = localTime(at, zones[from]!);
    const arrival = localTime(end, zones[to]!);
    if (
      !validWall(departure.day, departure.clock) ||
      !validWall(arrival.day, arrival.clock)
    )
      return null;
    const next = stay ? localTime(end + stay * minute, zones[to]!) : arrival;
    legs.push({
      from,
      to,
      start: at,
      duration,
      departure,
      arrival,
      days: dayChange(departure, arrival),
      stayDays: dayChange(arrival, next),
      stayClockChange: arrival.offset !== next.offset,
    });
    at = end + stay * minute;
    travelMinutes += duration;
    stayMinutes += stay;
  }
  return { legs, travelMinutes, stayMinutes };
}

export function tripCalendar(
  trip: NonNullable<ReturnType<typeof tripTimeline>>,
  names?: readonly string[],
) {
  return calendarText(
    trip.legs.map(({ from, to, start, duration }) => ({
      start,
      duration,
      title:
        "行程 " +
        (from + 1) +
        "/" +
        trip.legs.length +
        (names ? " · " + names[from] + " → " + names[to] : ""),
    })),
  );
}
