import { expect, it } from "vitest";
import { z } from "zod";
import {
  parseCalendar,
  parseChineseCalendar,
  parseFeed,
} from "@/lib/news/articles";
import { handleUnexpectedApiError } from "@/lib/http/api-response";
import { SafeHttpUrlSchema } from "@omnikit/shared";

it("RSS 标题支持 CDATA，保留作者、类别和来源域，拒绝外部实体", () => {
  const xml =
    "<rss><channel><item><title><![CDATA[New policy & trade]]></title><category>Japan</category><dc:creator>Author</dc:creator><link>https://example.org/rss/1</link><pubDate>2025-01-03</pubDate></item></channel></rss>";
  expect(parseFeed(xml, "测试", "example.org")).toMatchObject([
    { title: "New policy & trade", author: "Author", regions: ["JP"] },
  ]);
  expect(() =>
    parseFeed("<!DOCTYPE rss>" + xml, "测试", "example.org"),
  ).toThrow("unexpected feed");
});

it("英文索引排除脚本、样式、无直接引文的父条目和过深文档", () => {
  const html =
    '<div class="current-events-main" id="day"><span class="dtstart">2025-01-01</span><div class="current-events-content"><ul><li>France<ul><li>Brazil holds a vote<script>Japan</script><style>Turkey</style><a class="external" href="https://example.org/event">(Source)</a></li></ul></li></ul></div></div>';
  expect(parseCalendar(html, "https://example.org/index")).toMatchObject([
    {
      title: "Brazil holds a vote",
      publisher: "Source",
      regions: ["BR"],
      creditUrl: "https://example.org/index#day",
    },
  ]);
  expect(() => parseCalendar("<div>".repeat(150), "")).toThrow("too deep");
  expect(() => parseCalendar("a".repeat(2 * 1024 * 1024 + 1), "")).toThrow(
    "too large",
  );
});

it("中文脚注只绑定到同一天有效的源链接", () => {
  const row =
    '<ul><li>日本公布新政策<sup class="reference"><a href="#cite_note-2">[2]</a></sup></li></ul>';
  const html =
    '<div class="mw-heading2"><h2>2月20日</h2></div>' +
    row +
    '<div class="mw-heading2"><h2>2月30日</h2></div>' +
    row +
    '<ol><li id="cite_note-2"><span class="reference-text"><a class="external" href="https://example.org/news">原文</a></span></li></ol>';
  expect(
    parseChineseCalendar(html, "https://example.org/index", 2025, 2),
  ).toMatchObject([
    {
      title: "日本公布新政策",
      date: "2025-02-20T00:00:00.000Z",
      regions: ["JP"],
      url: "https://example.org/news",
    },
  ]);
});

it("校验失败不回显用户输入键、凭证或非法路径，保留中文提示", async () => {
  const secret = "test-only-sensitive-key";
  for (const res of [
    z.strictObject({}).safeParse({ [secret]: secret }),
    z.record(z.string(), z.number()).safeParse({ [secret]: secret }),
  ]) {
    const response = handleUnexpectedApiError(res.error, Date.now());
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain(secret);
  }
  const result = SafeHttpUrlSchema.safeParse("https://person:word@example.com");
  expect(
    await handleUnexpectedApiError(result.error, Date.now()).text(),
  ).toContain("不含账号密码");
});
