import { inArray, notInArray, lt, and, sql } from "drizzle-orm";
import { PublicReads, publicRanking } from "./public-cache";
import { sourceAgent } from "@/lib/version";
import type { NewsItem, SourceIssue, SourceReceipt } from "@omnikit/shared";
import { getReadyDb } from "@/lib/db/client";
import { newsSnapshots } from "@/lib/db/schema";
import { getCacheStore } from "@/lib/cache/store";
import { readPublic } from "@/lib/sources/public-json";
import { parseCalendar, parseChineseCalendar, parseFeed } from "./articles";

export const DAY = 86_400_000;
// 解析与归属规则升级时重建索引，避免沿用旧版的地区标注。
const indexVersion = "v4-";
export function refreshDays() {
  const n = Number(process.env.NEWS_REFRESH_DAYS);
  return Number.isInteger(n) && n >= 1 && n <= 14 ? n : 3;
}

interface Feed {
  id: string;
  source: string;
  url: string;
  parse: (data: string) => NewsItem[];
}
const monthName = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "long",
});
export function feeds(now = new Date()): Feed[] {
  const list: Feed[] = [];
  for (let i = 0; i < 4; i++) {
    const month = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1),
    );
    const dateKey = month.toISOString().slice(0, 7);
    const year = month.getUTCFullYear(),
      num = month.getUTCMonth() + 1;
    const name = monthName.format(month);
    const en =
      "https://en.wikipedia.org/wiki/Portal:Current_events/" +
      name +
      "_" +
      year;
    const zh =
      "https://zh.wikipedia.org/zh-hans/" +
      encodeURIComponent(year + "年" + num + "月");
    list.push({
      id: indexVersion + "calendar-en-" + dateKey,
      source: "Wikipedia 时事索引 · " + dateKey,
      url: en,
      parse: (html) => parseCalendar(html, en),
    });
    list.push({
      id: indexVersion + "calendar-zh-" + dateKey,
      source: "中文时事索引 · " + dateKey,
      url: zh,
      parse: (html) => parseChineseCalendar(html, zh, year, num),
    });
  }
  list.push({
    id: indexVersion + "un-zh",
    source: "联合国新闻",
    url: "https://news.un.org/feed/subscribe/zh/news/all/rss.xml",
    parse: (xml) => parseFeed(xml, "联合国新闻", "news.un.org"),
  });
  list.push({
    id: indexVersion + "gv",
    source: "Global Voices",
    url: "https://globalvoices.org/feed/",
    parse: (xml) => parseFeed(xml, "Global Voices", "globalvoices.org"),
  });
  return list;
}

type Row = typeof newsSnapshots.$inferSelect;
type Batch = { rows: Row[]; items: NewsItem[] };
const processScope = globalThis as typeof globalThis & {
  __emimapNewsBatchesV1?: PublicReads<Batch>;
};
const batches = (processScope.__emimapNewsBatchesV1 ??= new PublicReads<Batch>());
function readBatch(selected: Feed[]) {
  return batches.get(selected.map((f) => f.id).join(","), async () => {
    const rows = await readRows(selected);
    return { rows, items: rows.flatMap((r) => r.entries) };
  });
}
const readRows = async (sources: Feed[]) => {
  const { db } = await getReadyDb();
  return db
    .select()
    .from(newsSnapshots)
    .where(
      inArray(
        newsSnapshots.id,
        sources.map((s) => s.id),
      ),
    );
};
export function nextUpdate(
  row: Pick<Row, "checkedAt" | "fetchedAt" | "lastIssue">,
) {
  return row.lastIssue || !row.fetchedAt
    ? row.checkedAt.getTime() + 30 * 60000
    : row.fetchedAt.getTime() + refreshDays() * DAY;
}

export async function updateFeed(
  feed: Feed,
  get: typeof readPublic = readPublic,
) {
  const { db } = await getReadyDb();
  let entries: NewsItem[] = [];
  let issue: SourceIssue | null = null;
  try {
    const response = await get(
      feed.url,
      {
        "User-Agent": sourceAgent,
        Accept: "text/html,application/rss+xml,application/xml;q=0.9",
      },
      8000,
    );
    if ([429, 403].includes(response.status)) issue = "limited";
    else if (response.status !== 200) issue = "unavailable";
    else if (!/html|xml/i.test(response.contentType)) issue = "invalid";
    else {
      try {
        entries = feed.parse(response.body);
      } catch {
        issue = "invalid";
      }
      if (!entries.length) issue ??= "empty";
    }
  } catch (error) {
    issue =
      error instanceof Error && /Timeout/.test(error.name)
        ? "timeout"
        : "offline";
  }
  const checkedAt = new Date();
  const state = {
    source: feed.source,
    sourceUrl: feed.url,
    checkedAt,
    lastIssue: issue,
  };
  // 一次 UPSERT 原子切换快照。解析失败、空页和超时均不能覆盖上次成功数据。
  const values = issue ? state : { ...state, entries, fetchedAt: checkedAt };
  await db
    .insert(newsSnapshots)
    .values({ id: feed.id, ...values })
    .onConflictDoUpdate({ target: newsSnapshots.id, set: values });
  batches.clear();
  return !issue;
}

export class SnapshotWriteError extends Error {
  constructor(
    readonly failed: number,
    readonly updated: number,
  ) {
    super("新闻快照写入未完成");
    this.name = "SnapshotWriteError";
  }
}
const globals = globalThis as typeof globalThis & {
  __emimapNewsJob?: Promise<Set<string>>;
  __emimapNewsTimer?: NodeJS.Timeout;
};
export async function syncNews(force = false) {
  if (globals.__emimapNewsJob) return globals.__emimapNewsJob;
  const job = (async () => {
    const fresh = new Set<string>();
    if (process.env.PUBLIC_DATA_OFFLINE === "1") return fresh;
    const sources = feeds();
    const records = new Map((await readRows(sources)).map((r) => [r.id, r]));
    const due = sources.filter((feed) => {
      const row = records.get(feed.id);
      return force || !row || Date.now() >= nextUpdate(row);
    });
    if (!due.length) return fresh;
    // 同进程共享 Promise，多实例由 Redis 协调。主动刷新也有独立频率上限。
    if (!(await getCacheStore().checkRateLimit("news:sync", 1, 55)).allowed)
      return fresh;
    let failedWrites = 0;
    for (let index = 0; index < due.length; index += 2) {
      const writes = await Promise.allSettled(
        due.slice(index, index + 2).map(async (feed) => {
          if (await updateFeed(feed)) fresh.add(feed.id);
        }),
      );
      // 响应异常已在 updateFeed 内记为来源问题。写库错误单独报告，
      // 一条失败不撤销其他成功快照，错误对象本身可能含 SQL / 上游内容。
      failedWrites += writes.filter((row) => row.status === "rejected").length;
    }
    if (failedWrites) {
      throw new SnapshotWriteError(failedWrites, fresh.size);
    }
    if (fresh.size) {
      const { db } = await getReadyDb();
      await db.delete(newsSnapshots).where(
        and(
          notInArray(
            newsSnapshots.id,
            sources.map((f) => f.id),
          ),
          lt(newsSnapshots.checkedAt, new Date(Date.now() - 120 * DAY)),
        ),
      );
    }
    return fresh;
  })().finally(() => {
    globals.__emimapNewsJob = undefined;
  });
  globals.__emimapNewsJob = job;
  return job;
}

function asReceipt(row: Omit<Row, "entries">, live = false): SourceReceipt {
  const stale = row.lastIssue || nextUpdate(row) <= Date.now();
  return {
    source: row.source,
    state: !row.fetchedAt
      ? "unavailable"
      : stale
        ? "stale"
        : live
          ? "live"
          : "cache",
    fetchedAt: row.fetchedAt?.toISOString(),
    expiresAt: row.fetchedAt
      ? new Date(row.fetchedAt.getTime() + refreshDays() * DAY).toISOString()
      : undefined,
    issue: row.lastIssue ?? undefined,
  };
}
export async function newsStatus() {
  const { db } = await getReadyDb();
  const { entries, ...columns } = newsSnapshots;
  const records = await db
    .select({
      id: columns.id,
      source: columns.source,
      sourceUrl: columns.sourceUrl,
      fetchedAt: columns.fetchedAt,
      checkedAt: columns.checkedAt,
      lastIssue: columns.lastIssue,
      count: sql<number>`jsonb_array_length(${entries})`,
    })
    .from(newsSnapshots)
    .where(
      inArray(
        newsSnapshots.id,
        feeds().map((f) => f.id),
      ),
    );
  return {
    intervalDays: refreshDays(),
    auto: process.env.NEWS_AUTO_REFRESH === "1",
    offline: process.env.PUBLIC_DATA_OFFLINE === "1",
    updating: !!globals.__emimapNewsJob,
    feeds: records
      .map((row) => ({
        ...asReceipt(row),
        count: row.count,
        checkedAt: row.checkedAt.toISOString(),
        nextUpdate: new Date(nextUpdate(row)).toISOString(),
        url: row.sourceUrl,
      }))
      .sort((a, b) => a.source.localeCompare(b.source, "zh")),
  };
}

export async function readArticles(range: number) {
  const sources = feeds();
  const selected = sources.filter(
    (f) =>
      !f.id.startsWith(indexVersion + "calendar-") ||
      f.id.slice(-7) >=
        new Date(Date.now() - range * DAY).toISOString().slice(0, 7),
  );
  let { rows, items } = await readBatch(selected);
  const due =
    rows.length < selected.length ||
    rows.some((r) => Date.now() >= nextUpdate(r));
  const fresh = new Set<string>();
  if (due && process.env.PUBLIC_DATA_OFFLINE !== "1") {
    const job = syncNews().catch(() => {
      console.warn("[EMIMAP] 按需刷新索引失败，暂用上次快照");
      return new Set<string>();
    });
    // 有旧数据时立即展示并在后台更新。首次请求允许有限等待。
    if (!rows.some((r) => r.fetchedAt)) {
      let timer: NodeJS.Timeout | undefined;
      const completed = await Promise.race([
        job,
        new Promise<Set<string>>((resolve) => {
          timer = setTimeout(() => resolve(new Set()), 13500);
        }),
      ]).finally(() => clearTimeout(timer));
      completed.forEach((id) => fresh.add(id));
      ({ rows, items } = await readBatch(selected));
    }
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  const receipts = selected.map<SourceReceipt>((f) => {
    const row = byId.get(f.id);
    return row
      ? asReceipt(row, fresh.has(f.id))
      : {
          source: f.source,
          state: "unavailable",
          issue:
            process.env.PUBLIC_DATA_OFFLINE === "1"
              ? "disabled"
              : "unavailable",
        };
  });
  return { items, receipts };
}

export async function rankedPublicArticles(codes: string[], range: number) {
  const { items, receipts } = await readArticles(range);
  return { candidates: publicRanking(items, codes, range), receipts };
}

export function startNewsUpdates() {
  if (globals.__emimapNewsTimer) return;
  const refresh = () => {
    void syncNews().catch(() => console.warn("[EMIMAP] 新闻索引暂时无法更新"));
  };
  refresh();
  globals.__emimapNewsTimer = setInterval(refresh, 15 * 60_000);
  globals.__emimapNewsTimer.unref();
}
