const MINUTE = 60_000;
const pad = (n: number) => String(n).padStart(2, "0");
export const clockMinutes = (m: number) =>
  pad(Math.floor(m / 60)) + ":" + pad(m % 60);
export const offsetText = (minutes: number) =>
  "UTC" + (minutes < 0 ? "−" : "+") + clockMinutes(Math.abs(minutes));

const formatters = new Map<string, Intl.DateTimeFormat>();
export function formatter(zone: string) {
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
