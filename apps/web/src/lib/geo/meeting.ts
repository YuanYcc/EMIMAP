import lookup from "@photostructure/tz-lookup";
import type { Point } from "./drawing";

const MINUTE = 60_000;
const QUARTER = MINUTE * 15;
const DAY = MINUTE * 1440;
const pad = (n: number) => String(n).padStart(2, "0");
export const clockMinutes = (m: number) =>
  pad(Math.floor(m / 60)) + ":" + pad(m % 60);
export const offsetText = (minutes: number) =>
  "UTC" + (minutes < 0 ? "−" : "+") + clockMinutes(Math.abs(minutes));

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string) {
  const found = formatters.get(zone);
  if (found) return found;
  const value = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    calendar: "iso8601",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (formatters.size >= 64) formatters.delete(formatters.keys().next().value!);
  formatters.set(zone, value);
  return value;
}

export function guessZone(point: Point) {
  try {
    const zone = lookup(point.latitude, point.longitude);
    formatter(zone);
    // Compressed time-zone boundaries and polar stations can disagree with
    // local practice. Expose the IANA name and let the user override it.
    return {
      zone,
      uncertain: zone.startsWith("Etc/") || Math.abs(point.latitude) >= 66.5,
    };
  } catch {
    return { zone: "UTC", uncertain: true };
  }
}

export function availableZones(extra: string[]) {
  const names = new Set(["UTC", ...extra]);
  if (typeof Intl.supportedValuesOf === "function") {
    for (const zone of Intl.supportedValuesOf("timeZone")) names.add(zone);
  } else {
    for (const zone of [
      "Asia/Shanghai",
      "Asia/Tokyo",
      "Asia/Kolkata",
      "Asia/Kathmandu",
      "Asia/Singapore",
      "Asia/Seoul",
      "Asia/Dubai",
      "Europe/London",
      "Europe/Berlin",
      "Europe/Paris",
      "Europe/Moscow",
      "America/Los_Angeles",
      "America/Chicago",
      "America/New_York",
      "America/Sao_Paulo",
      "Australia/Sydney",
      "Pacific/Auckland",
      "Africa/Cairo",
      "Africa/Johannesburg",
    ]) {
      try {
        formatter(zone);
        names.add(zone);
      } catch {}
    }
  }
  return [...names].sort();
}

export function localTime(at: number, zone: string) {
  const parts = formatter(zone).formatToParts(at);
  let y = 0,
    m = 0,
    d = 0,
    h = 0,
    min = 0;
  for (const { type, value } of parts) {
    if (type === "year") y = +value;
    if (type === "month") m = +value;
    if (type === "day") d = +value;
    if (type === "hour") h = +value % 24;
    if (type === "minute") min = +value;
  }
  const local = Date.UTC(y, m - 1, d, h, min);
  const offset = local / MINUTE - Math.floor(at / MINUTE);
  return {
    day: y + "-" + pad(m) + "-" + pad(d),
    clock: pad(h) + ":" + pad(min),
    minute: h * 60 + min,
    weekday: new Date(local).getUTCDay(),
    offset,
  };
}

export function validWall(day: string, clock: string) {
  const civil = day + "T" + clock;
  if (!/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(civil)) return false;
  const date = new Date(civil + ":00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 16) === civil
  );
}

// Invert a local wall time without interpreting it in the host timezone.
// Offsets on either side of the date cover gaps, overlaps and non-hour changes.
// A round-trip check is required before any instant is offered to the user.
export function instantsAt(day: string, clock: string, zone: string): number[] {
  if (!validWall(day, clock)) return [];
  const nominal = Date.parse(day + "T" + clock + ":00Z");
  const offsets = new Set<number>();
  for (let i = -36; i <= 36; i += 6)
    offsets.add(localTime(nominal + i * 60 * MINUTE, zone).offset);
  return [...offsets]
    .map((offset) => nominal - offset * MINUTE)
    .filter((value) => {
      const parts = localTime(value, zone);
      return parts.day === day && parts.clock === clock;
    })
    .sort((a, b) => a - b);
}

export type Rules = {
  from: number;
  until: number;
  duration: number;
  weekends: boolean;
};
type Local = Pick<
  ReturnType<typeof localTime>,
  "offset" | "weekday" | "minute"
> & { day: string | number };
export const slotLabels = {
  ok: "工作时段",
  weekend: "周末",
  outside: "时段外",
  transition: "时钟切换",
} as const;
function status(a: Local, b: Local, r: Rules): keyof typeof slotLabels {
  if (a.offset !== b.offset) return "transition";
  if (
    !r.weekends &&
    (a.weekday === 0 || a.weekday === 6 || b.weekday === 0 || b.weekday === 6)
  )
    return "weekend";
  if (a.day !== b.day || a.minute < r.from || b.minute >= r.until)
    return "outside";
  return "ok";
}

export function evaluateMeeting(at: number, zones: string[], r: Rules) {
  return zones.map((zone) => {
    const start = localTime(at, zone);
    const end = localTime(at + r.duration * MINUTE, zone);
    const last = localTime(at + (r.duration - 1) * MINUTE, zone);
    return { zone, start, end, status: status(start, last, r) };
  });
}

// Calling Intl twice for all 672 possible starts in 12 zones blocks slower
// phones. Sample offsets at 6 h boundaries (IANA transitions are days apart).
// Within an interval containing a transition defer to Intl for exact minutes.
// The displayed results always go through evaluateMeeting and full formatting.
function slotClock(zone: string, first: number) {
  const interval = 6 * 60 * MINUTE;
  const offsets: number[] = [];
  const offset = (i: number) =>
    (offsets[i] ??= localTime(first + i * interval, zone).offset);
  return (at: number): Local => {
    const block = Math.floor((at - first) / interval);
    const start = offset(block);
    const delta =
      start === offset(block + 1) ? start : localTime(at, zone).offset;
    const civil = Math.floor(at / MINUTE) + delta;
    const day = Math.floor(civil / 1440);
    return {
      day,
      minute: civil - day * 1440,
      weekday: (((day + 4) % 7) + 7) % 7,
      offset: delta,
    };
  };
}

export function bestStarts(from: number, zones: string[], r: Rules) {
  if (
    !zones.length ||
    !Number.isFinite(from) ||
    Math.abs(from) > 253402300800000 ||
    !Number.isInteger(r.duration) ||
    r.duration < 1 ||
    r.from < 0 ||
    r.until > 1440 ||
    r.until - r.from < r.duration
  )
    return [];
  const first = Math.ceil(from / QUARTER) * QUARTER;
  const counts = new Map<string, number>();
  for (const zone of zones) counts.set(zone, (counts.get(zone) ?? 0) + 1);
  const clocks = Array.from(counts, ([zone, n]) => ({
    clock: slotClock(zone, first),
    n,
  }));
  const blocks: { at: number; count: number }[] = [];
  let max = 0,
    previous = 0;
  // Group adjacent starts with the same coverage. Recommend one start per
  // block, keeping ties in chronological order. Count points, not unique zones.
  for (let at = first; at < from + 7 * DAY; at += QUARTER) {
    let count = 0;
    for (const { clock, n } of clocks) {
      const start = clock(at);
      if (start.minute < r.from || start.minute + r.duration > r.until)
        continue;
      const last = clock(at + (r.duration - 1) * MINUTE);
      if (status(start, last, r) === "ok") count += n;
    }
    if (count > max) {
      blocks.length = 0;
      max = count;
    }
    if (count && count === max && count !== previous && blocks.length < 3)
      blocks.push({ at, count });
    if (max === zones.length && blocks.length === 3) break;
    previous = count;
  }
  return blocks;
}
