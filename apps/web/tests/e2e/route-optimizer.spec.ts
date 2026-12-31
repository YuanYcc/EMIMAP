import { expect, test, type Page } from "@playwright/test";

function stations(page: Page) {
  return page.getByRole("list", { name: "测距点顺序" }).getByRole("listitem");
}

test("从首页试用闭合行程，预览、固定站次、应用与撤销都只在本机进行", async ({
  page,
}) => {
  const external: string[] = [];
  page.on("request", (r) => {
    if (
      /\/api\/geo\/(reverse|analyze|search)|tile\.openstreetmap\.org/.test(
        r.url(),
      )
    )
      external.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("link", { name: "东亚环线" }).click();
  await expect(page.locator("#geo-route-mode")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const rows = stations(page);
  await expect(rows).toHaveCount(5);
  const distance = page.locator("#geo-route-distance");
  await expect(distance).toHaveText("6969.91 km");
  const launch = page.locator("#geo-optimize");
  await launch.click();
  const dialog = page.locator("#geo-optimizer");
  const status = dialog.getByRole("status");
  await expect(status).toContainText("缩短 1017.04 km");
  await dialog.getByRole("button", { name: "原顺序" }).click();
  await expect(dialog.locator("polyline").first()).toHaveAttribute(
    "stroke-dasharray",
    "6 5",
  );
  await dialog.getByRole("button", { name: "固定原站次 3 北京 → 5" }).click();
  await expect(dialog.getByLabel("建议顺序")).toHaveText(
    /^上海 → .*? → 北京 → /,
  );
  await page.keyboard.press("Escape");
  await expect(launch).toBeFocused();
  await expect(distance).toHaveText("6969.91 km");
  await launch.press("Enter");
  await dialog.getByRole("button", { name: "应用行程" }).click();
  await expect(distance).toHaveText("5952.87 km");
  await expect(rows.nth(1)).toContainText("台北");
  await launch.click();
  await expect(dialog.getByRole("button", { name: "应用行程" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "撤销测距操作" }).click();
  await expect(distance).toHaveText("6969.91 km");
  await expect(rows.nth(1)).toContainText("东京");
  await page.locator("#geo-place-mode").click();
  await expect(page.locator("#geo-selected-name")).toBeVisible();
  await page.locator("#geo-route-mode").click();
  await expect(rows).toHaveCount(5);
  expect(external).toEqual([]);
});

test("单程和闭合行程的末站约束互不干扰，换算和基准对比均可恢复", async ({
  page,
}) => {
  await page.goto("/map?panel=route&sample=europe");
  await page.getByLabel("距离单位").selectOption("nmi");
  const launch = page.locator("#geo-optimize");
  await launch.click();
  const dialog = page.locator("#geo-optimizer");
  const last = dialog.getByRole("button", { name: "固定原站次 5 华沙" });
  await expect(last).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("status")).toContainText("nmi");
  await last.click();
  await dialog.getByRole("button", { name: "返回起点" }).click();
  await last.click();
  await dialog.getByRole("button", { name: "单程" }).click();
  await expect(last).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "基准对比" }).click();
  await launch.click();
  await expect(dialog).toContainText("退出基准对比");
  await dialog.getByRole("button", { name: "应用行程" }).click();
  await expect(page.locator("#geo-timeline")).toBeVisible();
  await page.getByRole("button", { name: "撤销测距操作" }).click();
  await expect(page.getByRole("button", { name: "基准对比" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByLabel("距离单位")).toHaveValue("nmi");
});

test("空白行程从零开始，未知示例不会解析为自定义坐标", async ({ page }) => {
  await page.goto("/map?panel=route&sample=40,10");
  await expect(page.locator("#geo-route-mode")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(stations(page)).toHaveCount(0);
  await page.getByRole("button", { name: "加入行程" }).click();
  await expect(stations(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "已在行程" })).toBeDisabled();
  await page.locator('[data-quick-hub="东京"]').click();
  await page.getByRole("button", { name: "加入行程" }).click();
  await expect(stations(page)).toHaveCount(2);
  await expect(page.locator("#geo-timeline")).toBeVisible();
  await expect(page.locator("#geo-optimize")).toHaveCount(0);
});

test("全局搜索进入空行程，离线添加和查看沿途简报不上传地点", async ({
  page,
}) => {
  const requests: unknown[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/news/brief"))
      requests.push(request.postDataJSON());
    if (request.url().includes("/api/geo/")) requests.push(request.url());
  });
  await page.goto("/");
  await page.locator("#header-search-trigger").click();
  await page.locator("#command-palette-modal input").fill("行程规划");
  await page
    .locator("#command-palette-modal")
    .getByText("新建行程", { exact: true })
    .click();
  await expect(page.locator("#geo-route-mode")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  for (const entry of ["gz-london", "gz-paris", "gz-tokyo", "gz-kyoto"]) {
    await page.getByRole("button", { name: "添加点", exact: true }).click();
    await page.getByLabel("离线地点").selectOption(entry);
    await page.getByRole("button", { name: "添加到测距" }).click();
  }
  await expect(stations(page)).toHaveCount(4);
  const summary = page.locator("#geo-compare-matrix summary");
  await summary.click();
  await expect(summary).toContainText("3 个国家或地区");
  const preview = page.locator("#geo-compare-matrix details");
  await preview.getByRole("button", { name: "法国" }).click();
  expect(requests).toEqual([]);
  const loaded = page.waitForResponse("**/api/news/brief");
  await preview.getByRole("button", { name: "查看公开简报" }).click();
  await loaded;
  expect(requests).toEqual([
    { regions: ["GB", "JP"], range: 30, useAI: false },
  ]);
  await expect(page.locator("#geo-news-mode")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator("#geo-route-mode").click();
  await expect(stations(page)).toHaveCount(4);
});
