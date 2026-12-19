import { describe, it, expect } from "vitest";
import type { CountryBrief } from "@omnikit/shared";
import { periods, visibleArticles } from "@/lib/news/reading";
const rows: CountryBrief["articles"] = [
  "2026-12-28",
  "2027-01-02",
  "2027-01-03",
].map((date, i) => ({
  id: "item" + i,
  url: "https://example.org/" + i,
  title: "Article " + i,
  date,
  dateType: "event",
  publisher: "原文",
  topic: "经济与贸易",
  source: "示例",
  regions: i % 2 ? ["CN"] : ["DE"],
  reason: "样本",
  pickedBy: "rules",
}));
describe("简报本地阅读", () => {
  it("日期分段保留跨年和空档，最多七列且每条仅计一次", () => {
    expect(periods([])).toEqual([]);
    expect(periods([rows[0]!, rows[0]!])).toEqual([]);
    const spans = periods(rows);
    expect(spans.map((b) => b.count)).toEqual([1, 0, 0, 0, 0, 1, 1]);
    expect(spans[0]!.caption).toContain("2026");
    const long = periods([...rows, { date: "2026-11-01" }]);
    expect(long.length).toBeLessThanOrEqual(7);
    expect(long.reduce((sum, b) => sum + b.count, 0)).toBe(4);
  });
  it("关键词可跨显示中的译文和署名匹配，视图排序不会修改原始数组", () => {
    const options = { topic: "", region: "", latest: true, search: "" };
    const translations = new Map([["item0", "科学进展"]]);
    expect(
      visibleArticles(rows, options, translations).map((r) => r.i),
    ).toEqual([2, 1, 0]);
    expect(
      visibleArticles(
        rows,
        { ...options, search: "原文 科学" },
        translations,
      )[0]?.i,
    ).toBe(0);
    expect(
      visibleArticles(
        rows,
        { ...options, search: "ａｒＴＩＣＬＥ", region: "CN" },
        translations,
      )[0]?.i,
    ).toBe(1);
    expect(
      visibleArticles(rows, { ...options, search: "科学" }, new Map()),
    ).toEqual([]);
    expect(rows[0]?.id).toBe("item0");
  });
});
