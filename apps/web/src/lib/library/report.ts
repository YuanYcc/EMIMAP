import { regionByCode } from "@/lib/geo/regions";
import { routeModeLabels } from "@/lib/geo/route";
import { routeLegs, distanceText, bearingText } from "@/lib/geo/route-metrics";
import { degrees } from "@/lib/geo/drawing";
import { dateUTC } from "@/lib/client/api";
import { kindNames, type Article, type Brief, type Entry } from "./model";
import { metricLabels } from "@/lib/bench/labels";
import { nativeCaption, nativeName, nativeRows } from "@/lib/bench/native";

export const regionNames = (codes: string[]) =>
  codes.map((c) => regionByCode.get(c)?.name || c).join("、");

export function routeReading(
  source: Extract<Entry["source"], { kind: "route" }>,
) {
  const { mode, unit, points } = source;
  const legs = routeLegs(points, mode);
  const distance = (km: number) => distanceText(km, unit) + " " + unit;
  const total =
    mode === "base"
      ? Math.max(0, ...legs.map((l) => l.km))
      : legs.reduce((sum, leg) => sum + leg.km, 0);
  return {
    overview: legs.length
      ? (mode === "base" ? "距基准最远 " : "全程 ") +
        distance(total) +
        " · 大圆距离"
      : "",
    lines: legs.map(
      (l) =>
        l.from +
        1 +
        " → " +
        (l.to + 1) +
        "　" +
        distance(l.km) +
        " · " +
        bearingText(l.bearing),
    ),
  };
}

export function changesSince(previous: Article[], current: Article[]) {
  const before = new Set(previous.map((r) => r.url));
  const after = new Set(current.map((r) => r.url));
  const added = current.filter((r) => !before.has(r.url));
  return {
    added,
    retained: current.length - added.length,
    dropped: previous.filter((r) => !after.has(r.url)),
  };
}
export function priorBrief(rows: Entry[], entry: Entry) {
  const current = entry.source;
  if (current.kind !== "brief") return;
  const key = (s: Brief) => s.range + ":" + [...s.regions].sort().join(",");
  let match: Brief | undefined;
  for (const row of rows) {
    const s = row.source;
    if (
      s.kind !== "brief" ||
      row.project !== entry.project ||
      key(s) !== key(current)
    )
      continue;
    const time = Date.parse(s.generatedAt);
    if (
      time < Date.parse(current.generatedAt) &&
      (!match || time > Date.parse(match.generatedAt))
    )
      match = s;
  }
  return match;
}

const articleText = (a: Article) =>
  [
    a.title,
    a.topic,
    a.url,
    a.publisher,
    a.author,
    a.source,
    regionNames(a.regions),
    a.reason,
  ].join(" ");
// 每次写入都生成新记录。仅缓存仍在使用中的对象，连续输入无需反复折叠整库 Unicode。
const searchCache = new WeakMap<Entry, string>();
function searchText(entry: Entry) {
  const cached = searchCache.get(entry);
  if (cached !== undefined) return cached;
  const s = entry.source;
  const parts = [
    entry.title,
    entry.project,
    entry.note,
    ...entry.tags,
    kindNames[s.kind],
  ];
  switch (s.kind) {
    case "article":
      parts.push(articleText(s.item));
      break;
    case "brief":
      parts.push(
        s.summary,
        regionNames(s.regions),
        ...s.articles.map(articleText),
      );
      break;
    case "place":
      parts.push(s.point.name, s.point.country, degrees(s.point));
      break;
    case "route":
      parts.push(
        ...s.points.map((p) => p.name + " " + p.country + " " + degrees(p)),
      );
      break;
    case "resource":
      parts.push(
        s.name,
        s.publisher,
        s.url,
        s.summary,
        s.basis,
        s.license ?? "",
        s.version ?? "",
      );
      break;
    case "benchmark":
      parts.push(...s.results.map((r) => metricLabels[r.metric].label));
      break;
    case "native":
      parts.push(
        nativeCaption(s.sample),
        nativeName(s.sample),
        ...nativeRows(s.sample).map((r) => r.label + " " + r.value),
      );
      break;
  }
  const normalized = parts.join(" ").normalize("NFKC").toLowerCase();
  searchCache.set(entry, normalized);
  return normalized;
}
export function filterLibrary(items: Entry[], query: string) {
  const words = query
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return items;
  return items.filter((entry) => {
    const text = searchText(entry);
    return words.every((word) => text.includes(word));
  });
}

// 将用户备注和导入的原文作为纯文本输出，避免 Markdown 阅读器把它们当成远端图片或 HTML。
function plain(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/([\\*~_\[\]#|!(){}+\x60-])/g, "\\$1")
    .replace(/(^|\n)(\s*\d+)\./g, "$1$2\\.");
}
function articleLines(a: Article) {
  const lines = [
    "- " + plain(a.title),
    "  - " +
      [
        a.publisher,
        a.author,
        a.topic,
        a.date.slice(0, 10) + (a.dateType === "event" ? " 事件" : " 发布"),
      ]
        .filter(Boolean)
        .map((v) => plain(v!))
        .join(" · "),
    "  - 原文 <" + a.url + ">",
    "  - " + plain(a.source) + (a.creditUrl ? " <" + a.creditUrl + ">" : ""),
    "  - " +
      (a.pickedBy === "model" ? "AI 选读" : "规则选读") +
      " · " +
      plain(a.reason),
  ];
  return lines;
}

export function describeSource(entry: Entry) {
  const source = entry.source;
  switch (source.kind) {
    case "note":
      return [];
    case "place":
      return [plain(source.point.name) + " · " + degrees(source.point)];
    case "route": {
      const reading = routeReading(source);
      return [
        routeModeLabels[source.mode] + " · WGS84，纬度、经度",
        ...source.points.map(
          (p, i) => i + 1 + ". " + plain(p.name) + " · " + degrees(p),
        ),
        "",
        reading.overview,
        ...reading.lines.map((line) => "- " + line),
      ];
    }
    case "resource":
      return [
        plain(source.name) +
          " · " +
          plain(source.publisher) +
          " <" +
          source.url +
          ">",
        ...[
          source.summary,
          source.version,
          source.license,
          source.basis,
        ].flatMap((v) => (v ? [plain(v)] : [])),
      ];
    case "article":
      return articleLines(source.item);
    case "brief":
      return [
        regionNames(source.regions) +
          " · " +
          source.range +
          " 天 · " +
          dateUTC(source.generatedAt) +
          (source.selection === "model" ? " · AI 参与" : " · 规则排序"),
        plain(source.summary),
        "",
        ...source.articles.flatMap(articleLines),
      ];
    case "native":
      return [
        "来自原生测试文件，读数未经站点验证。仅在相同负载和环境下比较。",
        nativeCaption(source.sample),
        ...nativeRows(source.sample).map(
          (r) => "- " + r.label + " · " + r.value,
        ),
      ];
    case "benchmark":
      return [
        "浏览器实测，仅在相同环境和负载下比较。",
        ...source.results.map((r) => {
          const suite = metricLabels[r.metric];
          return (
            "- " +
            suite.label +
            " · " +
            r.value.toFixed(2) +
            " " +
            suite.unit +
            " · " +
            r.durationMs.toFixed(1) +
            " ms · " +
            dateUTC(r.at)
          );
        }),
      ];
  }
}
export function asMarkdown(items: Entry[]) {
  const contents = ["# EMIMAP · 项目资料", ""];
  for (const item of items) {
    contents.push(
      "## " + plain(item.title),
      "",
      plain(item.project) +
        " · " +
        kindNames[item.source.kind] +
        " · " +
        dateUTC(item.updatedAt),
      ...(item.tags.length ? ["", item.tags.map(plain).join(" · ")] : []),
      "",
      ...describeSource(item),
      "",
      ...(item.note ? [plain(item.note), ""] : []),
    );
  }
  if (items.some((e) => ["brief", "article"].includes(e.source.kind)))
    contents.push(
      "时事索引节选及整理来自 Wikipedia 贡献者，适用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。其余报道归原发布者。请核对原文。",
      "",
    );
  if (items.some((e) => ["place", "route"].includes(e.source.kind)))
    contents.push(
      "地理参考资料来自 Natural Earth、© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) 或用户导入，仅供参考。",
      "",
    );
  return contents.join("\n");
}
