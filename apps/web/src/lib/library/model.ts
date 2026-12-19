import { z } from "zod";
import { portableLink } from "@/lib/client/portable-link";
import type { CountryBrief } from "@omnikit/shared";
import { manualJobSchema } from "@/lib/console/model";
import { metricSchema } from "@/lib/bench/protocol";
import { nativeFile } from "@/lib/bench/native";
import { regionByCode } from "@/lib/geo/regions";
import {
  routeModeSchema,
  routePointKey,
  routePointSchema,
  routePointsSchema,
} from "@/lib/geo/route";

export const MAX_ITEMS = 500;
export const MAX_BYTES = 8 * 1024 * 1024;
export const itemId = z.string().regex(/^[0-9a-f]{32}$/);
export const projectName = manualJobSchema.shape.project;
const instant = z.iso.datetime();
const text = (max: number) => z.string().trim().min(1).max(max);
const single = (max: number) =>
  text(max).regex(/^[^\p{Cc}\p{Bidi_Control}\u2028\u2029]+$/u);
const webLink = text(4096).refine(portableLink, "请使用不含凭据的完整网页地址");
const region = z.string().regex(/^[A-Z]{2}$/);
const article = z.object({
  title: text(720),
  url: webLink,
  publisher: text(256),
  source: text(256),
  author: text(240).optional(),
  creditUrl: webLink.optional(),
  date: z.union([instant, z.iso.date()]),
  dateType: z.enum(["event", "published"]),
  topic: text(100),
  regions: z.array(region).max(250),
  pickedBy: z.enum(["model", "rules"]),
  reason: z.string().max(720),
});
export type Article = z.infer<typeof article>;

// 对外部数据只取必要字段。不要持久化完整查询、API 响应、设备信息、Cookie 或服务设置。
export const sourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("note") }),
  z.object({ kind: z.literal("native"), sample: nativeFile }),
  z.object({ kind: z.literal("place"), point: routePointSchema }),
  z.object({
    kind: z.literal("route"),
    mode: routeModeSchema,
    points: routePointsSchema,
    unit: z.enum(["km", "mi", "nmi"]).default("km"),
  }),
  z.object({ kind: z.literal("article"), item: article }),
  z.object({
    kind: z.literal("brief"),
    regions: z
      .array(region.refine((code) => regionByCode.has(code)))
      .min(1)
      .max(5)
      .refine((a) => a.length === new Set(a).size),
    range: z.union([z.literal(7), z.literal(30), z.literal(90)]),
    generatedAt: instant,
    candidates: z.number().int().nonnegative().max(1000000),
    summary: z.string().max(1800),
    selection: z.enum(["model", "rules"]),
    articles: z
      .array(article)
      .max(10)
      .refine((a) => a.length === new Set(a.map((r) => r.url)).size),
  }),
  z.object({
    kind: z.literal("resource"),
    name: text(320),
    url: webLink,
    publisher: text(256),
    summary: z.string().max(2000),
    basis: z.string().max(1000),
    license: z.string().max(400).optional(),
    version: z.string().max(400).optional(),
  }),
  z.object({
    kind: z.literal("benchmark"),
    results: z
      .array(
        z.object({
          metric: metricSchema,
          value: z.number().positive().finite(),
          durationMs: z.number().positive().finite(),
          at: instant,
        }),
      )
      .min(1)
      .max(40),
  }),
]);
export type Source = z.infer<typeof sourceSchema>;
export type Brief = Extract<Source, { kind: "brief" }>;
export type Capture = {
  title: string;
  source: Source;
  note?: string;
  project?: string;
};
export const kindNames: Record<Source["kind"], string> = {
  note: "笔记",
  place: "地点",
  route: "测距",
  article: "报道",
  brief: "简报",
  resource: "网址与资源",
  benchmark: "跑分",
  native: "原生测试",
};

export const entrySchema = z.object({
  id: itemId,
  revision: itemId,
  project: projectName,
  title: single(180),
  note: z.string().trim().max(6000),
  tags: z
    .array(single(24).regex(/^[^,，、]+$/u))
    .max(8)
    .refine((tags) => new Set(tags).size === tags.length),
  pinned: z.boolean(),
  createdAt: instant,
  updatedAt: instant,
  source: sourceSchema,
});
export type Entry = z.infer<typeof entrySchema>;
export const librarySchema = z
  .array(entrySchema)
  .max(MAX_ITEMS)
  .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length);

const archive = z.object({
  format: z.literal("emimap.library"),
  version: z.literal(1),
  exportedAt: instant,
  items: librarySchema,
});

export function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

export function briefCapture(brief: CountryBrief): Capture {
  const label = brief.regions
    .map((id) => regionByCode.get(id)?.name || id)
    .join("、");
  return {
    title: label + " · " + brief.range + " 天简报",
    source: {
      kind: "brief",
      regions: brief.regions,
      range: brief.range as Brief["range"],
      generatedAt: brief.generatedAt,
      selection: brief.ai.used ? "model" : "rules",
      candidates: brief.candidates,
      summary: brief.situation.summary,
      articles: brief.articles,
    },
  };
}

export class LibraryError extends Error {}
export const failureMessage = (e: unknown) =>
  e instanceof LibraryError
    ? e.message
    : "无法读写本机资料，请检查浏览器的站点存储权限和剩余空间。";

function checkSize(raw: string) {
  if (new TextEncoder().encode(raw).length > MAX_BYTES)
    throw new LibraryError("资料超过 8 MiB，请分批整理或先导出原有资料。");
}
export function validateCapacity(items: Entry[]) {
  if (items.length > MAX_ITEMS)
    throw new LibraryError("本机最多保存 500 条资料，请先整理。");
  // 与备份的序列化限制相同，确保每一份可保存的库都可以导出并再次导入。
  checkSize(archiveText(items));
}
export function archiveText(items: Entry[]) {
  return JSON.stringify(
    archive.parse({
      format: "emimap.library",
      version: 1,
      exportedAt: new Date().toISOString(),
      items,
    }),
  );
}
export function parseLibraryFile(
  raw: string,
): Entry[] | Extract<Source, { kind: "native" }> {
  checkSize(raw);
  try {
    const data = JSON.parse(raw.replace(/^\uFEFF/, ""));
    if (data?.format === "emimap.native-bench") {
      if (new TextEncoder().encode(raw).length > 8192) throw new Error();
      return { kind: "native", sample: nativeFile.parse(data) };
    }
    if (!Array.isArray(data?.items) || data.items.length > MAX_ITEMS)
      throw new Error();
    return archive.parse(data).items;
  } catch {
    throw new LibraryError(
      "资料格式、版本或内容无效。请选择 EMIMAP 资料库备份或原生测试的读数 JSON。",
    );
  }
}

export function parseArchive(raw: string) {
  const file = parseLibraryFile(raw);
  if (!Array.isArray(file)) throw new LibraryError("请选择资料库备份。");
  return file;
}

// 保留不同项目对同一来源的独立批注。笔记按 ID 区分，简报按生成时刻保留多个快照。
export function entryKey(e: Pick<Entry, "id" | "project" | "source">) {
  const s = e.source;
  const identity =
    s.kind === "resource"
      ? s.url
      : s.kind === "article"
        ? s.item.url
        : s.kind === "place"
          ? routePointKey(s.point)
          : s.kind === "route"
            ? [s.mode, ...s.points.map(routePointKey)]
            : s.kind === "brief"
              ? [[...s.regions].sort(), s.range, s.generatedAt]
              : s.kind === "benchmark"
                ? s.results.map((r) => [r.metric, r.at, r.value])
                : s.kind === "native"
                  ? s.sample
                  : e.id;
  return JSON.stringify([e.project, s.kind, identity]);
}

export function planImport(current: Entry[], incoming: Entry[]) {
  const ids = new Set(current.map((e) => e.id));
  const keys = new Set(current.map(entryKey));
  const additions: Entry[] = [];
  for (const row of incoming) {
    const key = entryKey(row);
    if (ids.has(row.id) || keys.has(key)) continue;
    ids.add(row.id);
    keys.add(key);
    additions.push(row);
  }
  validateCapacity([...current, ...additions]);
  return { additions, skipped: incoming.length - additions.length };
}
