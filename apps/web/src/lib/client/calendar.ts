// RFC 5545. Private, manual file import only. No organizer, attendees, link,
// device or account data. All-day events are DATEs in the reader's calendar.
type CalendarEntry = { title: string } & (
  | { day: string }
  | { start: number; duration: number }
);

function stamp(at: number) {
  const date = new Date(at);
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() < 1 ||
    date.getUTCFullYear() > 9999
  )
    throw new Error("日期超出日历范围。");
  return date.toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
}
function escapeTitle(text: string) {
  const title = text
    .trim()
    .replace(/\\|,|;/g, "\\$&")
    .replace(/\r\n|[\n\r\u2028\u2029]/g, "\\n")
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ")
    .replace(/\p{Cs}/gu, "\uFFFD");
  if (!title.trim()) throw new Error("请填写有效的日程标题。");
  return title;
}
function fold(line: string) {
  const encoded = new TextEncoder();
  let out = "",
    bytes = 0;
  for (const ch of line) {
    const len = encoded.encode(ch).length;
    if (bytes + len > 75) {
      out += "\r\n ";
      bytes = 1;
    }
    bytes += len;
    out += ch;
  }
  return out;
}
export function calendarText(items: CalendarEntry[], created = Date.now()) {
  if (!items.length) throw new Error("没有可导出的日程。");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EMIMAP//Workspace Calendar//ZH",
    "CALSCALE:GREGORIAN",
  ];
  for (const entry of items) {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + id + "@emimap.local",
      "DTSTAMP:" + stamp(created),
      "CLASS:PRIVATE",
    );
    if ("day" in entry) {
      const { day } = entry;
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        day.startsWith("0000") ||
        !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day
      )
        throw new Error("截止日期无效。");
      lines.push(
        "DTSTART;VALUE=DATE:" + day.replaceAll("-", ""),
        "TRANSP:TRANSPARENT",
      );
    } else {
      if (
        !Number.isInteger(entry.duration) ||
        entry.duration < 1 ||
        entry.duration > 1440
      )
        throw new Error("日程时长无效。");
      lines.push(
        "DTSTART:" + stamp(entry.start),
        "DTEND:" + stamp(entry.start + entry.duration * 60000),
        "TRANSP:OPAQUE",
      );
    }
    lines.push("SUMMARY:" + escapeTitle(entry.title), "END:VEVENT");
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
