import { expect, test } from "@playwright/test";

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

test("搜索密钥只保留在标签页会话内，外部链接无权自动使用", async ({ page }) => {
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
test("离线地图从地名上缩放和平移不会误选，单击只切换一次", async ({ page }) => {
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
  await label.hover();
  await page.mouse.wheel(0, -200);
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
