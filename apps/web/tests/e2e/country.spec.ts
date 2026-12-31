import { expect, test, type Page } from "@playwright/test";

test("国家名称、互斥的地图模式、最多五个选区和响应归属", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/map");
  await page.locator("#geo-search-input").fill("中国，美国，日本");
  const response = page.waitForResponse((r) =>
    r.url().endsWith("/api/news/brief"),
  );
  await page.locator("#geo-search-input").press("Enter");
  const packet = await (await response).json();
  expect(packet.ok).toBe(true);
  expect(packet.data.regions).toEqual(["CN", "US", "JP"]);
  expect(packet.data.articles.length).toBeLessThanOrEqual(10);
  await expect(page.locator("#geo-news-mode")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#selected-countries button")).toHaveCount(3);
  await expect(page.locator("[data-news-id]")).toHaveCount(
    packet.data.articles.length,
  );
  await page.locator("[data-country-shortcut=FR]").click();
  await page.locator("[data-country-shortcut=GB]").click();
  await page.locator("[data-country-shortcut=AU]").click();
  await expect(page.locator("#selected-countries button")).toHaveCount(5);
  await expect(page.locator("#geo-error-banner")).toContainText("最多选择");
  await page.getByRole("button", { name: "移除美国" }).click();
  await expect(page.locator("#selected-countries button")).toHaveCount(4);
  await page.locator("#geo-place-mode").click();
  await expect(page.locator("#geo-selected-name")).toContainText("上海");
  await expect(page.locator("#geo-map-canvas")).toBeVisible();
  expect(errors).toEqual([]);
});

async function withPersonalSearch(page: Page) {
  const key = "example-fixture-credential";
  const requests: Array<Record<string, unknown>> = [];
  await page.route("**/api/news/brief", async (route) => {
    // 仅在回归测试内截取断言，不向商业服务发送测试密钥。
    const body = route.request().postDataJSON();
    requests.push(body);
    await route.fulfill({
      json: {
        ok: true,
        data: {
          regions: body.regions,
          range: body.range,
          generatedAt: new Date().toISOString(),
          candidates: 0,
          articles: [],
          receipts: [],
          ai: { used: false, note: "模拟测试" },
          situation: { kind: "single", summary: "测试", evidenceIds: [] },
        },
      },
    });
  });
  await page.goto("/");
  await page.locator("#header-ai-trigger").click();
  await page.getByRole("button", { name: "Brave", exact: true }).click();
  await page.locator("#input-search-key").fill(key);
  await page.locator("#ai-drawer-close").click();
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("omnikit.ai.settings")),
    )
    .toContain(key);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    key,
  );
  return { key, requests };
}

test("搜索密钥只保留在标签页会话内，外部链接无权自动使用", async ({ page }) => {
  const { key, requests } = await withPersonalSearch(page);
  await page.goto("/map?countries=DE");
  await page.waitForSelector("#country-brief");
  expect(requests[0]?.useAI).toBe(false);
  expect(requests[0]?.search).toBeUndefined();
  await page.locator("[data-country-shortcut=JP]").click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]?.search).toEqual({ provider: "brave", apiKey: key });
  await expect(page.locator("#country-brief")).toBeVisible();
  await page.locator("#geo-place-mode").click();
  await page.locator("#geo-news-mode").click();
  await page.waitForTimeout(1100);
  expect(requests).toHaveLength(2);
});

test("沿途公开简报调整地区后仍需主动启用个人服务，每次从行程打开都重置授权", async ({
  page,
}) => {
  const { key, requests } = await withPersonalSearch(page);
  await page.getByRole("link", { name: "跨太平洋" }).click();
  const preview = page.locator("#geo-compare-matrix details");
  await preview.locator("summary").click();
  const open = preview.getByRole("button", { name: "查看公开简报" });
  await open.click();
  await expect.poll(() => requests.length).toBe(1);
  const original = { regions: ["JP", "SG", "US"], range: 30, useAI: false };
  expect(requests[0]).toEqual(original);
  await page.getByRole("button", { name: "移除日本" }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]).toEqual({ ...original, regions: ["SG", "US"] });
  await page.locator("[data-country-shortcut=GB]").click();
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[2]).toEqual({ ...original, regions: ["SG", "US", "GB"] });
  await page.getByRole("button", { name: "按个人设置重新筛选" }).click();
  await expect.poll(() => requests.length).toBe(4);
  expect(requests[3]?.search).toEqual({ provider: "brave", apiKey: key });
  await page.locator("#geo-route-mode").click();
  await preview.locator("summary").click();
  await open.click();
  await expect.poll(() => requests.length).toBe(5);
  expect(requests[4]).toEqual(original);
});

test("地图标注能直接选国家，坐标输入校验带符号经纬度", async ({ page }) => {
  await page.goto("/map?panel=news");
  await page.locator(".atlas-country[data-country='US'] span").click();
  await expect(page.locator("#selected-countries")).toContainText("美国");
  await page.getByRole("button", { name: "输入经纬度" }).click();
  await page.locator("#geo-lat-input").fill("0x20");
  await page.locator("#geo-coord-go-btn").click();
  await expect(page.locator(".geo-numbers [role=alert]")).toContainText(
    "十进制",
  );
  await page.locator("#geo-lat-input").fill("+0.002");
  await page.locator("#geo-lon-input").fill("-140");
  await page.locator("#geo-coord-go-btn").click();
  await expect(page.locator(".geo-coordinates")).toContainText(
    "0.002000°, -140.000000°",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
});
test("离线地图从地名上缩放和平移不会误选，单击只切换一次", async ({
  page,
  browserName,
  isMobile,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "WebGL2RenderingContext", {
      value: undefined,
    }),
  );
  await page.goto("/map?panel=news");
  const label = page.locator('[data-country="US"] span');
  const atlas = page.locator("#geo-svg-atlas");
  await expect(label).toBeVisible();
  const before = await atlas.getAttribute("viewBox");
  if (isMobile && browserName === "webkit") {
    await page.getByRole("button", { name: "放大地图", exact: true }).tap();
  } else {
    await label.hover();
    await page.mouse.wheel(0, -200);
  }
  await expect(atlas).not.toHaveAttribute("viewBox", before!);
  const after = await atlas.getAttribute("viewBox");
  await label.hover();
  const { x, y } = (await label.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(x + 45, y + 21, { steps: 6 });
  await page.mouse.up();
  await expect(atlas).not.toHaveAttribute("viewBox", after!);
  await expect(page.locator("#selected-countries")).toHaveCount(0);
  await label.click();
  await expect(page.locator("#selected-countries")).toContainText("美国");
  await page
    .locator('[data-country="US"] button,button[data-country="US"]')
    .press("Enter");
  await expect(page.locator("#selected-countries")).toHaveCount(0);
});
test("筛选简报、展开标题和切换标签不重复请求，原始名次及出处保留", async ({
  page,
  isMobile,
}) => {
  let count = 0;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/news/brief", async (route) => {
    const body = route.request().postDataJSON();
    count++;
    await ready;
    const articles = Array.from({ length: 10 }, (_, i) => ({
      id: "fixture" + i,
      title: "界面测试材料 " + i,
      date: "2026-04-10",
      dateType: "event",
      url: "https://example.org/source/" + i,
      publisher: "测试来源",
      regions: i % 2 ? ["CN"] : ["JP"],
      topic: i > 5 ? "经济与贸易" : "科技与产业",
      source: "测试索引",
      creditUrl: "https://example.org/credits",
      reason: "筛选依据示例",
      pickedBy: "rules",
    }));
    await route.fulfill({
      json: {
        ok: true,
        data: {
          regions: body.regions,
          range: body.range,
          articles,
          candidates: 28,
          receipts: [],
          generatedAt: new Date().toISOString(),
          ai: { used: false, note: "模拟测试" },
          situation: {
            kind: "unverified",
            summary: "离线夹具",
            evidenceIds: [],
          },
        },
      },
    });
  });
  await page.goto("/map?panel=news");
  await page.locator("#geo-search-input").fill("中国,日本");
  await page.locator("#geo-search-input").press("Enter");
  await expect.poll(() => count).toBe(1);
  await page.locator("#geo-place-mode").click();
  await page.locator("#geo-news-mode").click();
  release();
  await expect(page.locator("[data-news-id]")).toHaveCount(10);
  await page.getByRole("button", { name: /筛选中国 ·/ }).click();
  if (isMobile)
    await expect(page.getByRole("button", { name: "展开地图" })).toBeVisible();
  await expect(page.locator("[data-news-id]")).toHaveCount(5);
  const row = page.locator("[data-news-id]").first();
  await expect(row.locator("b")).toHaveText("02");
  await expect(row.locator("a").first()).toHaveAttribute(
    "href",
    "https://example.org/source/1",
  );
  await row.locator("h4 button").click();
  await expect(row.locator(".news-why")).toBeVisible();
  await page.getByLabel("筛选新闻分类").selectOption("经济与贸易");
  await expect(page.locator("[data-news-id]")).toHaveCount(2);
  await page.getByRole("button", { name: "展开全部报道" }).click();
  await expect(page.locator(".news-why:visible")).toHaveCount(2);
  await page.getByRole("button", { name: "取消筛选中国" }).click();
  await expect(page.locator("[data-news-id]")).toHaveCount(4);
  await page.getByRole("button", { name: "回到简报选区" }).click();
  await expect(page.locator("#selected-countries")).toBeInViewport();
  await page.waitForTimeout(1100);
  expect(count).toBe(1);
});
test("中文译读单独确认，只发送外文标题，保留原始出处和排序", async ({
  page,
}) => {
  const key = "example-fixture-no-connection";
  const calls: unknown[] = [];
  const headline = "A new climate agreement is adopted";
  await page.route("**/api/news/headlines", async (route) => {
    calls.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        ok: true,
        data: {
          headlines: ["新的气候协议获通过"],
          model: "test",
          via: "personal",
        },
      },
    });
  });
  await page.route("**/api/news/brief", async (route) => {
    const body = route.request().postDataJSON();
    await route.fulfill({
      json: {
        ok: true,
        data: {
          regions: body.regions,
          range: body.range,
          candidates: 2,
          articles: [headline, "本次中文标题"].map((title, i) => ({
            title,
            id: "fixture" + i,
            url: "https://example.org/fixture/" + i,
            date: "2026-04-10",
            dateType: "event",
            topic: "气候与能源",
            regions: ["US"],
            source: "离线测试",
            publisher: "离线测试",
            pickedBy: "rules",
            reason: "测试",
          })),
          receipts: [],
          generatedAt: new Date().toISOString(),
          ai: { used: false, note: "模拟测试" },
          situation: { kind: "single", summary: "测试", evidenceIds: [] },
        },
      },
    });
  });
  await page.goto("/map?countries=US");
  await page.locator("#header-ai-trigger").click();
  await page.locator("#input-openai-key").fill(key);
  await page.locator("#ai-drawer-close").click();
  await page.getByRole("button", { name: "阅读 2 条" }).click();
  await page.getByRole("button", { name: "中文译读" }).click();
  await expect(page.getByText(/可能产生费用/).last()).toBeVisible();
  expect(calls).toHaveLength(0);
  await page.getByRole("button", { name: "确认译读" }).click();
  const article = page.locator("[data-news-id]").first();
  await expect(article.locator(".news-bilingual")).toContainText(
    "新的气候协议获通过",
  );
  await expect(article.locator("h4")).toContainText(headline);
  await expect(article.locator("a")).toHaveAttribute(
    "href",
    "https://example.org/fixture/0",
  );
  expect(calls).toEqual([
    {
      provider: "openai",
      model: "gpt-4o-mini",
      apiKey: key,
      titles: [headline],
    },
  ]);
  await page.getByRole("button", { name: "显示原文" }).click();
  await expect(page.locator(".news-bilingual")).toHaveCount(0);
  await page.getByRole("button", { name: "查看译文" }).click();
  await expect(page.locator(".news-bilingual")).toHaveCount(1);
  expect(calls).toHaveLength(1);
});
