import { expect, test, type Page } from "@playwright/test";

async function sample(page: Page) {
  let count = 0;
  await page.route("**/api/news/brief", async (route) => {
    const body = route.request().postDataJSON();
    count++;
    const articles = ["01", "06", "04", "06"].map((day, i) => ({
      id: "day" + i,
      title: ["示例记录", "区域治理", "研究进展", "政策讨论"][i],
      date: "2026-12-" + day + "T04:00:00.000Z",
      dateType: i % 2 ? "event" : "published",
      regions: i === 1 ? ["CN"] : ["JP"],
      topic: i === 1 ? "治理与法治" : "经济与贸易",
      reason: "依据",
      url: "https://example.org/entry/" + i,
      source: "示例索引",
      publisher: i === 1 ? "文摘乙" : "文摘甲",
      pickedBy: "rules",
    }));
    await route.fulfill({
      json: {
        ok: true,
        data: {
          regions: body.regions,
          range: body.range,
          candidates: 14,
          articles,
          generatedAt: "2026-12-07T01:00:00.000Z",
          receipts: [],
          ai: { used: false, note: "界面样例" },
          situation: {
            kind: "independent",
            summary: "日期筛选",
            evidenceIds: [],
          },
        },
      },
    });
  });
  return () => count;
}

test("混合事件与发布日期的简报可以按时间、文字和选区交叉阅读，保留原始名次", async ({
  page,
}) => {
  const calls = await sample(page);
  await page.goto("/map?public=1&countries=CN,JP&range=7");
  const bars = page.locator(".brief-bars button");
  await expect(bars).toHaveCount(6);
  await expect(bars.nth(1)).toBeDisabled();
  await bars.last().click();
  const articles = page.locator("[data-news-id]");
  await expect(articles).toHaveCount(2);
  await expect(articles.first().locator("b")).toHaveText("02");
  const filter = page.getByLabel("在入选报道中搜索");
  await filter.fill("文摘甲 讨论");
  await expect(articles).toHaveCount(1);
  await expect(articles.first().locator("b")).toHaveText("04");
  await expect(articles.first().locator("a").first()).toHaveAttribute(
    "href",
    "https://example.org/entry/3",
  );
  await page.getByLabel("筛选新闻分类").selectOption("治理与法治");
  await expect(articles).toHaveCount(0);
  await page.getByRole("button", { name: "清除全部筛选" }).click();
  await expect(articles).toHaveCount(4);
  await page.getByRole("button", { name: "按日期从新到旧排列" }).click();
  await expect(articles.locator("b")).toHaveText(["02", "04", "03", "01"]);
  await page.getByRole("button", { name: /筛选中国 ·/ }).click();
  await expect(articles.locator("b")).toHaveText(["02"]);
  expect(calls()).toBe(1);
});

test("选区防抖期间切出会延迟一次请求，手动停止后再切回不自动重试", async ({
  page,
}) => {
  const calls = await sample(page);
  const start = new Date("2026-12-07T12:00:00Z");
  await page.clock.install({ time: start });
  await page.goto("/map");
  await page.locator("#geo-search-input").fill("中国,日本");
  // 按应用的计时器跨过 850ms 窗口，避免慢设备上滚动到面板就已超时。
  await page.clock.pauseAt(new Date(start.getTime() + 120000));
  await page.locator("#geo-search-input").press("Enter");
  const close = page.locator("#geo-place-mode");
  const news = page.locator("#geo-news-mode");
  await expect(page.locator(".news-loading")).toBeVisible();
  await close.click();
  await expect(close).toHaveAttribute("aria-pressed", "true");
  await page.clock.fastForward(1000);
  await expect(page.locator(".news-loading")).toHaveCount(0);
  expect(calls()).toBe(0);
  await news.click();
  await expect(page.locator(".news-loading")).toBeVisible();
  await page.clock.fastForward(1000);
  await expect(page.locator("#country-brief")).toBeVisible();
  expect(calls()).toBe(1);
  await page.getByRole("button", { name: "90 天", exact: true }).click();
  await page.getByRole("button", { name: "停止等待" }).click();
  await close.click();
  await news.click();
  await expect(page.getByText(/已停止等待/)).toBeVisible();
  await page.clock.fastForward(1000);
  expect(calls()).toBe(1);
});
