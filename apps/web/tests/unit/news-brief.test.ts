import {
  candidatePool,
  assessmentPool,
  relatedSituation,
} from "@/lib/news/association";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CountryBriefSchema, type NewsItem } from "@omnikit/shared";
import {
  makeItem,
  mentionedRegions,
  parseCalendar,
  parseFeed,
  topicFor,
} from "@/lib/news/articles";
import { rankCandidates, selectArticles } from "@/lib/news/rank";
import { checkInvitation, takeNewsBudget } from "@/lib/news/access";
import * as publicSources from "@/lib/sources/public-json";
import {
  feeds,
  nextUpdate,
  refreshDays,
  syncNews,
  newsStatus,
  updateFeed,
} from "@/lib/news/snapshots";
import { getReadyDb } from "@/lib/db/client";
import { newsSnapshots } from "@/lib/db/schema";
import { personalSearch } from "@/lib/sources/personal-search";
import { upstreamTransport } from "@/lib/http/safe-upstream";
import { desktopInference } from "@/lib/ai/desktop";

beforeAll(() => {
  process.env.DATABASE_URL = "memory://";
  process.env.REDIS_URL = "";
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// 仅测试排序与归因，样例不会写入交付数据库。
const now = Date.now();
const ago = (n: number) => new Date(now - n * 86400000).toISOString();
function item(
  id: string,
  title: string,
  regions: string[],
  days = 3,
): NewsItem {
  return {
    id,
    title,
    regions,
    date: ago(days),
    publisher: "测试来源",
    url: "https://example.org/" + id,
    topic: "经济与贸易",
    source: "模拟测试",
    dateType: "published",
  };
}
const rows = [
  item(
    "joint",
    "Japan and France sign historic trade agreement",
    ["JP", "FR"],
    9,
  ),
  item("a", "Bank reform in France", ["FR"], 2),
  item("b", "Canada policy vote", ["CA"], 1),
  item("c", "Japan football tournament", ["JP"], 0.1),
  item("old", "Government in Canada", ["CA"], 45),
];

describe("新闻索引与归因", () => {
  it("区分地区、专名和美式英语代词", () => {
    expect(
      mentionedRegions("The United States and Japan sign an agreement"),
    ).toEqual(["US", "JP"]);
    expect(mentionedRegions("South Korea and North Korea")).toEqual([
      "KR",
      "KP",
    ]);
    expect(mentionedRegions("Talk to us about your event")).toEqual([]);
    expect(
      mentionedRegions(
        "France signs a deal for US$25 billion or 25 billion USD",
      ),
    ).toEqual(["FR"]);
    expect(mentionedRegions("中美贸易谈判")).toEqual(
      expect.arrayContaining(["CN", "US"]),
    );
  });
  it("区分地名、州名、复合国名，避免分词造成虚假的跨国关联", () => {
    expect(mentionedRegions("Election in British Columbia, Canada")).toEqual([
      "CA",
    ]);
    expect(
      mentionedRegions("South Sudanese officials met in South Sudan"),
    ).toEqual(["SS"]);
    expect(mentionedRegions("US gubernatorial election in Georgia")).toEqual([
      "US",
    ]);
    expect(mentionedRegions("Vote in Atlanta, Georgia, United States")).toEqual(
      ["US"],
    );
    expect(
      mentionedRegions(
        "Tbilisi, Georgia will host a summit with the United States",
      ),
    ).toEqual(["GE", "US"]);
    expect(mentionedRegions("利雅得哈立德国王国际机场航班延误")).toEqual([
      "SA",
    ]);
    expect(mentionedRegions("中美洲及印度洋")).toEqual([]);
    expect(
      mentionedRegions(
        "Japanese and Chilean officials meet with a Latin American delegation",
      ),
    ).toEqual(["JP", "CL"]);
    expect(topicFor("A senator resigns after a parliamentary vote")).toBe(
      "治理与法治",
    );
    expect(topicFor("West Bank aid improves children's health")).toBe(
      "公共卫生与社会",
    );
    expect(topicFor("NATO holds an emergency summit")).toBe("外交与国际关系");
  });
  it("两国会谈的举办地不冒充参会方，真实参与方及独立事件的发生地保留", () => {
    const pact = item(
      "trade",
      "The Philippines and Chile sign a free trade agreement at the APEC meeting in Shenzhen, China, reducing tariffs.",
      ["PH", "CL", "CN"],
    );
    const actual = item(
      "talk",
      "French and Japanese officials meet at a conference in London, United Kingdom, with the British prime minister.",
      ["FR", "JP", "GB"],
    );
    const zh = item("terms", "法国和日本在中国深圳举行的峰会上达成协议", [
      "FR",
      "JP",
      "CN",
    ]);
    const local = item(
      "health",
      "Canada, France and Japan announce a public health policy in London",
      ["CA", "FR", "JP", "GB"],
    );
    expect(rankCandidates([pact, zh], ["CN"], 30)).toEqual([]);
    const result = rankCandidates([pact], ["PH", "CN"], 30);
    expect(result[0]?.regions).toEqual(["PH", "CL"]);
    expect(assessmentPool(result, ["PH", "CN"])).toEqual([]);
    expect(pact.regions).toContain("CN");
    expect(rankCandidates([actual, local], ["GB"], 30)).toHaveLength(2);
  });
  it("美国及澳大利亚州名不会错误匹配另外的地区", () => {
    expect(
      mentionedRegions("Ruling in New Mexico, United States and New Jersey"),
    ).toEqual(["US"]);
    expect(
      mentionedRegions("An election in New South Wales, Australia"),
    ).toEqual(["AU"]);
    expect(mentionedRegions("New England and England hold talks")).toEqual([
      "US",
      "GB",
    ]);
    expect(mentionedRegions("Democratic Republic of the Congo")).toEqual([
      "CD",
    ]);
    expect(mentionedRegions("Republic of the Congo")).toEqual(["CG"]);
    expect(mentionedRegions("Jersey and Mexico")).toEqual(["JE", "MX"]);
  });
  it("单一事故的报道数量不会掩盖长期政策，保留全国性影响线索", () => {
    const crash = item(
      "crash",
      "The local government reports a vehicle collision",
      ["US"],
    );
    const emergency = item(
      "emergency",
      "The government declares a state of emergency after a vehicle collision",
      ["US"],
    );
    crash.related = ["https://example.org/coverage"];
    expect(
      rankCandidates([crash, emergency], ["US"], 30).map((i) => i.id),
    ).toEqual(["emergency"]);
    expect(topicFor("Joint exercises focus on humanitarian assistance")).toBe(
      "区域安全",
    );
  });
  it("年龄、刑期、国籍和机场名不能单独抬高重要程度", () => {
    const light = item(
      "minor",
      "A 24-year-old foreign national at an international airport",
      ["CA"],
    );
    const policy = item(
      "public",
      "Canada signs a long-term trade agreement",
      ["CA"],
      20,
    );
    expect(rankCandidates([light, policy], ["CA"], 30)[0]?.id).toBe("public");
  });
  it("事件日期不冒充发布时间，只保留有真实外链的行", () => {
    const html =
      '<div class="current-events-main"><span class="dtstart">2026-01-01</span><div class="current-events-content"><ul><li>France and Japan agree on reform <a class="external" href="https://example.org/news?id=3&utm_medium=rss">(Example)</a></li><li>no citation</li></ul></div></div>';
    const data = parseCalendar(
      html,
      "https://en.wikipedia.org/wiki/Portal:Current_events/January_2026",
    );
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      regions: ["FR", "JP"],
      dateType: "event",
      url: "https://example.org/news?id=3",
    });
    expect(
      makeItem({
        title: "Japan government issue",
        url: "javascript:alert()",
        date: ago(1),
        source: "test",
        publisher: "test",
      }),
    ).toBeNull();
    expect(
      parseFeed(
        "<rss><channel><item><title>Japan new agreement</title><link>https://other.example.com</link><pubDate>2026-01-01</pubDate></item></channel></rss>",
        "Test",
        "example.com",
      ),
    ).toEqual([]);
  });
  it("拒绝重复区域和无上限输入", () => {
    expect(
      CountryBriefSchema.safeParse({ regions: ["JP", "JP"] }).success,
    ).toBe(false);
    expect(
      CountryBriefSchema.safeParse({
        regions: ["FR", "JP", "CN", "IN", "DE", "CA"],
      }).success,
    ).toBe(false);
  });
  it("新鲜度权重低于公共影响，去重并排除过期与琐事", () => {
    const data = rankCandidates(
      [...rows, { ...rows[0]!, id: "copy", url: "https://example.org/copy" }],
      ["JP", "CA", "FR"],
      30,
    );
    expect(data.map((r) => r.title)).toEqual([
      rows[0]!.title,
      rows[2]!.title,
      rows[1]!.title,
    ]);
  });
  it("多国先判关联，再据引文选择重要报道，未知 ID 不能生成链接", async () => {
    const model = vi
      .fn()
      .mockResolvedValueOnce(
        '{"related":true,"summary":"日本与法国的贸易关联","evidence":[1]}',
      )
      .mockResolvedValueOnce(
        '{"picks":[{"id":2,"reason":"银行改革影响广泛"},{"id":1,"reason":"贸易协定具有持续影响"},{"id":98,"reason":"越界来源不存在"}]}',
      );
    const result = await selectArticles(
      rankCandidates(rows, ["JP", "CA", "FR"], 30),
      ["JP", "CA", "FR"],
      model,
    );
    expect(model).toHaveBeenCalledTimes(2);
    expect(result.situation.kind).toBe("related");
    expect(result.situation.evidenceIds).toEqual(["joint"]);
    expect(result.articles[0]?.id).toBe("joint");
    expect(result.articles).toHaveLength(3);
    expect(result.articles[2]?.pickedBy).toBe("rules");
  });
  it("首轮先选共同议题，第二轮单独选剩余名额，重复引用不占两个位置", async () => {
    const source = [
      rows[0]!,
      ...Array.from({ length: 13 }, (_, i) =>
        item("single" + i, "Canada new law " + (100 + i), ["CA"]),
      ),
    ];
    const codes = ["JP", "FR", "CA"];
    const ranked = rankCandidates(source, codes, 30);
    const first = ranked.findIndex((item) => item.id === "joint") + 1;
    const otherIds = ranked
      .map((_, i) => i + 1)
      .filter((i) => i !== first)
      .reverse()
      .slice(0, 9);
    const model = vi
      .fn()
      .mockResolvedValueOnce(
        JSON.stringify({ related: true, evidence: [first] }),
      )
      .mockResolvedValueOnce(JSON.stringify({ picks: [first, ...otherIds] }));
    const result = await selectArticles(ranked, codes, model);
    expect(model.mock.calls[1]?.[1]).not.toContain(rows[0]!.title);
    expect(model.mock.calls[1]?.[1]).toContain("选出 9 条");
    expect(result.articles.map((a) => a.id)).toEqual([
      "joint",
      ...otherIds.map((i) => ranked[i - 1]!.id),
    ]);
    expect(result.articles.every((i) => i.pickedBy === "model")).toBe(true);
  });
  it("第二轮超时保留真实首轮证据，规则补位不记为 AI", async () => {
    const model = vi
      .fn()
      .mockResolvedValueOnce('{"related":true,"evidence":[1]}')
      .mockRejectedValueOnce(new Error("failure"));
    const result = await selectArticles(
      rankCandidates(rows, ["JP", "CA", "FR"], 30),
      ["JP", "CA", "FR"],
      model,
    );
    expect(result.articles.map((i) => i.pickedBy)).toEqual([
      "model",
      "rules",
      "rules",
    ]);
    expect(result.issue).toContain("其余报道");
  });
  it("没有共同议题时合并三国选十篇，按重要性排序不硬分名额", async () => {
    const source = Array.from({ length: 14 }, (_, i) =>
      item("abc" + i, "经济政策" + (i + 1), [
        i > 11 ? "DE" : i === 11 ? "GB" : "FR",
      ]),
    );
    const model = vi
      .fn()
      .mockResolvedValueOnce(
        '{"related":false,"summary":"没有明确共同事件","evidence":[]}',
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          picks: Array.from({ length: 10 }, (_, i) => ({
            id: i + 1,
            reason: "影响金融政策",
          })),
        }),
      );
    const result = await selectArticles(
      rankCandidates(source, ["DE", "FR", "GB"], 30),
      ["DE", "FR", "GB"],
      model,
    );
    expect(result.situation.kind).toBe("independent");
    expect(result.articles).toHaveLength(10);
    expect(result.articles[0]?.pickedBy).toBe("model");
  });
  it("缺少跨国证据时不采信模型关系，不添造第十条", async () => {
    const model = vi
      .fn()
      .mockResolvedValue(
        '{"related":true,"summary":"给出无依据的说法","evidence":[2]}',
      );
    const result = await selectArticles(
      rankCandidates(rows, ["FR", "JP"], 30),
      ["FR", "JP"],
      model,
    );
    expect(result.situation.kind).toBe("unverified");
    expect(result.used).toBe(false);
    expect(result.articles.length).toBeLessThan(10);
    expect(result.articles.every((i) => i.pickedBy === "rules")).toBe(true);
  });
});

describe("白名单、个人搜索和定期更新", () => {
  it("不接受存储用摘要作授权码，撤销立刻生效", () => {
    const code = "test-only-not-a-real-code-0001";
    const digest = createHash("sha256").update(code).digest("hex");
    vi.stubEnv("NEWS_AI_ALLOWLIST", digest);
    expect(checkInvitation(code)).toBe(digest);
    expect(checkInvitation(digest)).toBeNull();
    vi.stubEnv("NEWS_AI_ALLOWLIST", "");
    expect(checkInvitation(code)).toBeNull();
  });
  it("白名单有独立的用户每日额度", async () => {
    vi.stubEnv("NEWS_AI_DAILY_PER_USER", "1");
    expect(await takeNewsBudget("fixture")).toBe(true);
    expect(await takeNewsBudget("fixture")).toBe(false);
    expect(await takeNewsBudget("fixture-other")).toBe(true);
  });
  it("服务器模式不允许按用户输入访问本机推理", () => {
    vi.stubEnv("EMIMAP_DESKTOP", "0");
    expect(() => desktopInference("qwen3:4b")).toThrow();
  });
  it("个人搜索密钥只在请求头中使用，恶意反射和错误地址被剔除", async () => {
    const key = "fixture-token-secret";
    const get = vi.spyOn(upstreamTransport, "httpsGet").mockResolvedValue({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        results: [
          {
            title: "Japan news",
            url: "https://example.com/news",
            page_age: ago(1),
          },
          { title: key, url: "https://example.com/key" },
          { title: "wrong", url: "javascript:alert(1)" },
        ],
      }),
    });
    const out = await personalSearch(
      { provider: "brave", apiKey: key },
      "Japan",
      30,
    );
    expect(get.mock.calls[0]?.[0]).not.toContain(key);
    expect(get.mock.calls[0]?.[1]?.headers?.["X-Subscription-Token"]).toBe(key);
    expect(out.items).toHaveLength(1);
    expect(JSON.stringify(out)).not.toContain(key);
  });
  it("并发刷新合并请求，单条数据库错误会报告且其他快照仍可用", async () => {
    vi.stubEnv("PUBLIC_DATA_OFFLINE", "0");
    const { db } = await getReadyDb();
    const first = feeds()[0]!;
    await updateFeed({ ...first, parse: () => rows }, async () => ({
      status: 200,
      contentType: "text/xml",
      body: "<fixture/>",
    }));
    vi.spyOn(db, "insert").mockImplementationOnce(() => {
      throw Error("fixture SQL private");
    });
    const request = vi.spyOn(publicSources, "readPublic").mockResolvedValue({
      status: 200,
      contentType: "text/xml",
      body: `<rss><channel><item><title>Japan announces climate policy</title>
        <pubDate>${ago(1)}</pubDate><link>https://globalvoices.org/test</link>
        </item></channel></rss>`,
    });
    const results = await Promise.allSettled([syncNews(true), syncNews()]);
    for (const result of results) {
      expect(result).toMatchObject({
        status: "rejected",
        reason: {
          name: "SnapshotWriteError",
          failed: 1,
          updated: 1,
          message: "新闻快照写入未完成",
        },
      });
    }
    expect(request).toHaveBeenCalledTimes(feeds().length);
    const status = await newsStatus();
    expect(status.updating).toBe(false);
    expect(status.feeds.find((row) => row.url === first.url)?.count).toBe(
      rows.length,
    );
    expect(
      status.feeds.find((row) => row.source === "Global Voices")?.count,
    ).toBe(1);
  }, 30000);
  it("默认三天更新，空响应保留上次可用记录，半小时后重试", async () => {
    vi.stubEnv("NEWS_REFRESH_DAYS", "");
    expect(refreshDays()).toBe(3);
    const feed = {
      source: "fixture",
      id: "fixture",
      url: "https://example.org",
      parse: () => rows,
    };
    const get = async () => ({
      status: 200,
      contentType: "text/xml",
      body: "<fixture/>",
    });
    expect(await updateFeed(feed, get)).toBe(true);
    expect(await updateFeed({ ...feed, parse: () => [] }, get)).toBe(false);
    const { db } = await getReadyDb();
    const [value] = await db
      .select()
      .from(newsSnapshots)
      .where(eq(newsSnapshots.id, "fixture"));
    expect(value?.entries).toEqual(rows);
    expect(value?.lastIssue).toBe("empty");
    expect(nextUpdate(value!) - value!.checkedAt.getTime()).toBe(1800000);
  }, 30000);
});
describe("跨国关联的证据边界", () => {
  const codes = ["JP", "BR", "CA"];
  const jp = item(
    "j",
    "Japan announces new climate agreement at COP31",
    ["JP"],
    4,
  );
  const br = item(
    "b",
    "Brazil advances emissions reform during COP31",
    ["BR"],
    2,
  );
  it("允许由不同国家的两篇报道共同印证同一场会议，不接受泛泛而谈或日期错位", () => {
    expect(assessmentPool([jp, br], codes)).toEqual([jp, br]);
    expect(relatedSituation([jp, br], codes)).toMatchObject({
      kind: "related",
      evidenceIds: ["j", "b"],
    });
    expect(() =>
      relatedSituation([jp, { ...br, date: ago(20) }], codes),
    ).toThrow();
    expect(() =>
      relatedSituation(
        [jp, { ...br, title: "Brazil discusses climate policy" }],
        codes,
      ),
    ).toThrow();
    expect(() => relatedSituation([jp], codes)).toThrow();
  });
  it("共同会议必须同时引用两国证据，且最终展示可回查的两个链接", async () => {
    const model = vi
      .fn()
      .mockResolvedValueOnce('{"related":true,"evidence":[1,2]}')
      .mockResolvedValueOnce('{"picks":[1,2]}');
    const result = await selectArticles(
      rankCandidates([jp, br], codes, 30),
      codes,
      model,
    );
    expect(result.situation.kind).toBe("related");
    expect(result.situation.summary).toContain("COP31");
    expect(new Set(result.situation.evidenceIds)).toEqual(new Set(["b", "j"]));
  });
  it("大国候选很多时模型仍可读到小国报道，最终排名不设置国家保底", () => {
    const ca = Array.from({ length: 90 }, (_, i) =>
      item("ca" + i, "Trade policy " + i, ["CA"]),
    );
    const pool = candidatePool([...ca, jp, br], codes, 32);
    expect(pool).toHaveLength(32);
    expect(pool).toContain(jp);
    expect(pool).toContain(br);
    expect(pool.slice(0, 10)).toEqual(ca.slice(0, 10));
  });
});
