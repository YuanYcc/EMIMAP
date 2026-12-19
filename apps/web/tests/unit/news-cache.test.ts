import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import type { NewsItem } from "@omnikit/shared";
import { PublicReads, publicRanking, MAX_AGE } from "@/lib/news/public-cache";
import { countryBrief } from "@/lib/news/service";
import {
  feeds,
  readArticles,
  updateFeed,
  rankedPublicArticles,
} from "@/lib/news/snapshots";
import { upstreamTransport } from "@/lib/http/safe-upstream";

beforeAll(() => {
  process.env.PUBLIC_DATA_OFFLINE = "1";
  process.env.DATABASE_URL = "memory://";
  process.env.REDIS_URL = "";
});
afterEach(() => {
  vi.restoreAllMocks();
});
const now = Date.now();
function row(id: string, date = now - 86400000): NewsItem {
  return {
    id,
    title: "Japan announces a national education reform",
    date: new Date(date).toISOString(),
    url: "https://example.org/" + id,
    publisher: "test",
    source: "test",
    dateType: "event",
    regions: ["JP"],
    topic: "治理与法治",
  };
}
const get = async () => ({
  status: 200,
  body: "<feed/>",
  contentType: "application/xml",
});

describe("公共新闻热路径", () => {
  it("合并并发读，过期、写入及失败后重读；旧 Promise 失败不影响新结果", async () => {
    const cache = new PublicReads<number>();
    const load = vi.fn(async () => 1);
    expect(
      await Promise.all(
        Array.from({ length: 96 }, () => cache.get("batch", load, 0)),
      ),
    ).toEqual(Array(96).fill(1));
    expect(load).toHaveBeenCalledTimes(1);
    expect(await cache.get("batch", async () => 2, MAX_AGE)).toBe(2);
    cache.clear();
    const slow = cache.get("batch", async () => {
      throw Error("old");
    });
    cache.clear();
    await cache.get("batch", async () => 3);
    await expect(slow).rejects.toThrow("old");
    expect(await cache.get("batch", load)).toBe(3);
    await expect(
      cache.get("another", async () => {
        throw Error("broken");
      }),
    ).rejects.toThrow();
    expect(await cache.get("another", load)).toBe(1);
  });
  it("相同查询复用，跨选区、日期边界、快照更新相互隔离", () => {
    const batch = [row("first", now - 7 * 86400000 + 100)];
    const ranked = publicRanking(batch, ["JP"], 7, now);
    expect(ranked).toHaveLength(1);
    expect(publicRanking(batch, ["JP"], 7, now + 50)).toBe(ranked);
    expect(publicRanking(batch, ["JP"], 7, now + 101)).toEqual([]);
    expect(publicRanking(batch, ["JP"], 30, now + 101)).toHaveLength(1);
    expect(publicRanking(batch, ["US"], 30, now)).toEqual([]);
    expect(publicRanking([row("other")], ["JP"], 7, now)[0]?.id).toBe("other");
  });
  it("个人搜索只进入本次简报，公共索引和其他人的结果不含个人内容", async () => {
    const feed = feeds()[0]!;
    await updateFeed({ ...feed, parse: () => [row("public")] }, get);
    const batch = await readArticles(30);
    vi.spyOn(upstreamTransport, "httpsGet").mockResolvedValue({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        results: [
          {
            title: "Japan approves major climate treaty",
            url: "https://example.org/private",
            page_age: new Date().toISOString(),
          },
        ],
      }),
    });
    const input = { regions: ["JP"], range: 30, useAI: false } as const;
    const personal = await countryBrief(
      {
        ...input,
        regions: ["JP"],
        search: { provider: "brave", apiKey: "example-fixture" },
      },
      null,
    );
    expect(personal.articles.map((a) => a.url)).toContain(
      "https://example.org/private",
    );
    expect((await readArticles(30)).items).toBe(batch.items);
    const publicOnly = await countryBrief({ ...input, regions: ["JP"] }, null);
    expect(JSON.stringify(publicOnly)).not.toContain("private");
    expect(JSON.stringify(publicOnly)).not.toContain("Brave");
    expect(
      (await rankedPublicArticles(["JP"], 30)).candidates.map((a) => a.id),
    ).toEqual(["public"]);
    await updateFeed({ ...feed, parse: () => [row("revised")] }, get);
    expect(
      (await rankedPublicArticles(["JP"], 30)).candidates.map((a) => a.id),
    ).toEqual(["revised"]);
    await updateFeed({ ...feed, parse: () => [] }, get);
    const stale = await rankedPublicArticles(["JP"], 30);
    expect(stale.candidates.map((a) => a.id)).toEqual(["revised"]);
    expect(stale.receipts[0]?.state).toBe("stale");
  });
});
