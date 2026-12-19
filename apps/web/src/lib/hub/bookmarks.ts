import { Parser } from "htmlparser2";
import {
  CreateCustomSiteSchema,
  ImportCustomSitesSchema,
  SafeHttpUrlSchema,
  type CreateCustomSiteInput,
  type HubSiteItem,
} from "@omnikit/shared";
import { portableLink } from "@/lib/client/portable-link";

export const FILE_LIMIT = 4 * 1024 * 1024;
export const BATCH_LIMIT = 100;
const MAX_ROWS = 5000;
const tooMany = "单个文件最多 5,000 条书签，请按文件夹拆分。";
export interface BookmarkRow {
  url: string;
  site?: CreateCustomSiteInput;
  favorite: boolean;
}
export interface Preview {
  format: "html" | "json";
  skipped: number;
  duplicates: number;
  rows: BookmarkRow[];
}
export class BookmarkError extends Error {}
const cap = (s: string, max: number) =>
  s
    .slice(0, max)
    .replace(/[\ud800-\udbff]$/u, "")
    .trim();
const plain = (s: string) =>
  s.replace(/[\p{Cc}\p{Bidi_Control}\s]+/gu, " ").trim();

function readJson(raw: string): Preview {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new BookmarkError(
      "没有读到有效 JSON，请选择 EMIMAP 备份或浏览器导出的 HTML 书签。",
    );
  }
  const obj = Array.isArray(value) ? { sites: value } : value;
  if (!Array.isArray(obj?.sites) || !Array.isArray(obj.favoriteUrls ?? []))
    throw new BookmarkError("请选择包含网址列表的 EMIMAP 备份。");
  if (obj.version !== undefined && obj.version !== 1 && obj.version !== 2)
    throw new BookmarkError("无法识别该网址备份版本。");
  if (obj.sites.length > MAX_ROWS || (obj.favoriteUrls?.length || 0) > MAX_ROWS)
    throw new BookmarkError(tooMany);
  const byUrl = new Map<string, BookmarkRow>();
  let duplicates = 0;
  for (const [i, item] of obj.sites.entries()) {
    const checked = CreateCustomSiteSchema.safeParse(item);
    if (!checked.success)
      throw new BookmarkError(
        "第 " +
          (i + 1) +
          " 项格式有误。" +
          (checked.error.issues[0]?.message ?? ""),
      );
    const url = new URL(checked.data.url).href;
    if (byUrl.has(url)) duplicates++;
    else
      byUrl.set(url, { url, site: { ...checked.data, url }, favorite: false });
  }
  for (const [i, star] of (obj.favoriteUrls ?? []).entries()) {
    const checked = SafeHttpUrlSchema.safeParse(star);
    if (!checked.success)
      throw new BookmarkError("第 " + (i + 1) + " 个收藏地址有误。");
    const url = new URL(checked.data).href;
    const row = byUrl.get(url);
    if (row) row.favorite = true;
    else byUrl.set(url, { url, favorite: true });
  }
  if (byUrl.size > MAX_ROWS) throw new BookmarkError(tooMany);
  return { format: "json", rows: [...byUrl.values()], skipped: 0, duplicates };
}

// Netscape 书签允许不闭合的 DT 和 P。只接收解析器的文本事件，文件内容从不挂入 DOM。
function readHtml(raw: string): Preview {
  const result: Preview = {
    format: "html",
    skipped: 0,
    duplicates: 0,
    rows: [],
  };
  const seen = new Set<string>();
  const folders: string[] = [];
  let folder = "",
    heading: string | undefined;
  let link: { href: string; tags: string; text: string } | undefined;
  let depth = 0,
    ignored = 0,
    total = 0;
  const hidden = new Set([
    "script",
    "style",
    "template",
    "noscript",
    "iframe",
    "svg",
    "math",
    "textarea",
  ]);
  function add() {
    if (!link) return;
    const { text, href, tags } = link;
    link = undefined;
    if (!portableLink(href) || !SafeHttpUrlSchema.safeParse(href).success) {
      result.skipped++;
      return;
    }
    const uri = new URL(href);
    if (seen.has(uri.href)) {
      result.duplicates++;
      return;
    }
    seen.add(uri.href);
    const path = folders.filter(Boolean);
    const labels = [...path].reverse().concat(tags.split(","));
    const site: CreateCustomSiteInput = {
      name: cap(plain(text) || uri.hostname, 60),
      url: uri.href,
      description: cap(
        "浏览器书签 · " + (path.join(" / ") || uri.hostname),
        240,
      ),
      category: "custom",
      tags: [
        ...new Set(labels.map((t) => cap(plain(t), 24)).filter(Boolean)),
      ].slice(0, 6),
    };
    result.rows.push({ url: uri.href, site, favorite: false });
  }
  const parser = new Parser(
    {
      onopentag(tag, attrs) {
        if (++depth > 64)
          throw new BookmarkError("书签层级过深，请先整理目录。");
        if (hidden.has(tag)) ignored++;
        if (ignored) return;
        if (tag === "h3") {
          heading = "";
          folder = "";
        }
        if (tag === "dl") {
          folders.push(folder);
          folder = "";
        }
        if (tag === "dt" || tag === "a") add();
        if (tag === "a") {
          if (++total > MAX_ROWS) throw new BookmarkError(tooMany);
          folder = "";
          link = {
            text: "",
            href: (attrs.href ?? "").trim(),
            tags: (attrs.tags ?? "").slice(0, 512),
          };
        }
      },
      ontext(text) {
        if (ignored) return;
        if (heading !== undefined) heading = (heading + text).slice(0, 512);
        if (link) link.text = (link.text + text).slice(0, 512);
      },
      onclosetag(tag) {
        depth--;
        if (hidden.has(tag)) {
          ignored--;
          return;
        }
        if (ignored) return;
        if (tag === "h3") {
          folder = cap(plain(heading ?? ""), 120);
          heading = undefined;
        }
        if (tag === "dl") {
          folders.pop();
          folder = "";
        }
        if (tag === "a") add();
      },
    },
    { decodeEntities: true },
  );
  parser.end(raw);
  return result;
}
export function parseBookmarks(raw: string) {
  if (
    raw.length > FILE_LIMIT ||
    new TextEncoder().encode(raw).length > FILE_LIMIT
  )
    throw new BookmarkError("书签文件不能超过 4 MiB。");
  const src = raw.trimStart();
  const data = src.startsWith("<") ? readHtml(src) : readJson(src);
  if (!data.rows.length)
    throw new BookmarkError(
      "未找到可导入的书签。请检查文件和 HTTP 或 HTTPS 地址。",
    );
  return data;
}
export function selectionBody(rows: BookmarkRow[], favorite: boolean) {
  if (rows.length > BATCH_LIMIT)
    throw new BookmarkError("一次最多选择 100 个网址。");
  return ImportCustomSitesSchema.parse({
    sites: rows.flatMap((r) => (r.site ? [r.site] : [])),
    favoriteUrls: rows.filter((r) => favorite || r.favorite).map((r) => r.url),
  });
}

const escape = (text: string) =>
  plain(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
type LinkItem = Pick<HubSiteItem, "name" | "url" | "isBuiltin" | "isFavorite">;
// 浏览器会直接打开 HTML 备份。只写入经校验的链接和转义后的名称，不嵌入脚本、图标和说明。
export function browserBookmarks(items: LinkItem[]) {
  const lines = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>EMIMAP</TITLE>",
    "<H1>EMIMAP</H1>",
    "<DL><p>",
  ];
  for (const favorite of [true, false]) {
    const group = items.filter(
      (i) => i.isFavorite === favorite && (favorite || !i.isBuiltin),
    );
    if (!group.length) continue;
    lines.push(
      "  <DT><H3>EMIMAP · " + (favorite ? "已收藏" : "自定义") + "</H3>",
      "  <DL><p>",
    );
    for (const item of group) {
      const url = new URL(SafeHttpUrlSchema.parse(item.url)).href;
      lines.push(
        '    <DT><A HREF="' + escape(url) + '">' + escape(item.name) + "</A>",
      );
    }
    lines.push("  </DL><p>");
  }
  lines.push("</DL><p>", "");
  return lines.join("\n");
}
