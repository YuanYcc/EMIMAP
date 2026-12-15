import { describe, it, expect, vi, afterEach } from "vitest";
import { POST as headlines } from "@/app/api/news/headlines/route";
import { readHeadlines } from "@/lib/news/headlines";
import { personalText } from "@/lib/ai/personal";

describe("可选的个人译读", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const titles = ["A new climate deal", "Economic growth of 2%"];
  const call = async (body: unknown) =>
    headlines(
      new Request("http://test.invalid/api/news/headlines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  it("即使网站配置新闻模型，缺少个人凭据的译读也无法发起请求", async () => {
    vi.stubEnv("EMIMAP_DESKTOP", "0");
    vi.stubEnv("OPENAI_API_KEY", "SHOULD_NEVER_GO_OUT");
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    const result = await call({ titles });
    expect(result.status).toBe(400);
    expect((await result.json()).error.code).toBe("API_KEY_REQUIRED");
    expect(result.headers.get("cache-control")).toContain("no-store");
    expect((await call({ titles, localModel: "qwen3:4b" })).status).toBe(403);
    await expect(
      personalText({ provider: "openai" }, "test", "demo", 512),
    ).rejects.toThrow("请先配置");
    expect(spy).not.toHaveBeenCalled();
  });
  it("只接收标题而非任意模型对话，最多 10 条", async () => {
    for (const bad of [
      { titles, messages: [] },
      { titles, urls: ["https://example.org"] },
      { titles: Array(11).fill("sample") },
      { titles: [] },
    ]) {
      expect((await call({ ...bad, apiKey: "test" })).status).toBe(400);
    }
  });
  it("按编号与原文对应，链接、未知数值、缺失译文不覆盖原文", () => {
    const row = { id: 2, text: "经济增长 2%" };
    const data = (...rows: unknown[]) =>
      readHeadlines(JSON.stringify({ headlines: rows }), titles);
    expect(data(row, { id: 1, text: "新的气候协议" })).toEqual([
      "新的气候协议",
      "经济增长 2%",
    ]);
    for (const text of [
      "新增 555 人",
      "<div>气候协议</div>",
      "查看 https://example.org",
      "Annual results",
      "世卫组织公布气候协议",
      "史上最高气温记录",
      "气候协议\u202e更改",
    ]) {
      expect(data(row, { id: 1, text })).toEqual([null, row.text]);
    }
    expect(data(row)).toEqual([null, row.text]);
    expect(() => data(row, row)).toThrow();
    expect(() => data({ id: 3, text: "经济数据" })).toThrow();
    expect(() =>
      data({ id: 2, text: "经济数据", url: "https://example.org" }),
    ).toThrow();
  });
});
