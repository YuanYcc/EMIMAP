import { expect, test, type Page } from "@playwright/test";

// Keep the storage tests independent of WebGL startup and GPU availability.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, "WebGL2RenderingContext", {
      value: undefined,
    });
  });
});

async function openSample(page: Page) {
  await page.goto("/map?panel=route&sample=pacific");
  await expect(page.locator("[data-map-status]")).not.toContainText("初始化", {
    timeout: 20000,
  });
}

const shelf = (page: Page) => page.getByRole("dialog", { name: "本机行程" });

test("时间轴关窗与本机恢复保留输入，调整站次、撤销和删除均不串段", async ({
  page,
}) => {
  test.slow(); // 经过首页来回，并三次初始化地图。
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/\/api\/geo\/|openstreetmap\.org|local-trip-test/.test(r.url()))
      requests.push(r.url());
  });
  await openSample(page);
  const trip = shelf(page);
  const timeline = page.getByRole("dialog", { name: "行程时间轴" });
  const start = page.locator("#geo-timeline");
  const travel = timeline.getByLabel("第 1 段在途用时");
  const stay = timeline.getByLabel("第 1 段到站停留");
  await start.click();
  await timeline.getByLabel("出发日期").fill("2026-01-01");
  await timeline.getByLabel("出发时间").fill("00:00");
  await travel.fill("300");
  await stay.fill("30");
  await timeline.getByLabel("第 2 段在途用时").fill("540");
  await timeline.getByRole("button", { name: "核对时区" }).click();
  await timeline.getByLabel("行程地点").selectOption("1");
  await timeline.getByLabel("当地时区").selectOption("Asia/Shanghai");
  await timeline.getByLabel("日历标题包含地名").check();
  await page.keyboard.press("Escape");
  await expect(start).toBeFocused();
  await start.click();
  await expect(travel).toHaveValue("300");
  await expect(stay).toHaveValue("30");
  await expect(timeline.getByLabel("日历标题包含地名")).not.toBeChecked();
  await timeline.getByRole("button", { name: "保存行程" }).click();
  await trip.getByLabel("行程名称").fill("local-trip-test");
  await trip.getByRole("button", { name: "确认保存" }).click();
  await expect(page.locator("#geo-compare-matrix")).toContainText(
    "已保存 · local-trip-test",
  );

  await page.goto("/");
  const local = page.getByRole("link", { name: /本机行程/ });
  await expect(local).toContainText("1");
  await expect(page.locator("body")).not.toContainText("local-trip-test");
  await local.click();
  await expect(trip).toBeVisible({ timeout: 20000 });
  expect(await trip.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await trip.getByRole("button", { name: "继续编辑" }).click();
  await expect(trip).not.toBeVisible();
  await expect(page).toHaveURL(/\/map\?panel=route$/);
  await start.click();
  await expect(travel).toHaveValue("300");
  await expect(timeline.getByLabel("出发日期")).toHaveValue("2026-01-01");
  await expect(timeline.getByLabel("出发时间")).toHaveValue("00:00");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "下移 东京" }).click();
  await expect(page.locator("#geo-compare-matrix")).toContainText(
    "有未保存的更改",
  );
  await start.click();
  await expect(travel).not.toHaveValue("300");
  await expect(stay).toHaveValue("0");
  await expect(timeline.getByLabel("第 2 段到站停留")).toHaveValue("30");
  await timeline.getByRole("button", { name: "核对时区" }).click();
  await timeline.getByLabel("行程地点").selectOption("2");
  await expect(timeline.getByLabel("当地时区")).toHaveValue("Asia/Shanghai");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "撤销测距操作" }).click();
  await start.click();
  await expect(travel).toHaveValue("300");
  await expect(stay).toHaveValue("30");
  await page.keyboard.press("Escape");

  await page.evaluate(() => {
    location.hash = "trips";
  });
  await trip.getByRole("button", { name: "删除行程 local-trip-test" }).click();
  await trip.getByRole("button", { name: "确认删除" }).click();
  await expect(trip).toContainText("尚未保存行程");
  await page.keyboard.press("Escape");
  await expect(start).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-map-status]")).not.toContainText("初始化", {
    timeout: 20000,
  });
  await page.locator("#geo-open-trips").click();
  await expect(trip).toContainText("尚未保存行程");
  expect(requests).toEqual([]);
});

test("两个标签页不能覆盖新版本，可另存并在新工作区中隔离", async ({
  context,
  page,
}) => {
  test.slow(); // 两个标签页同时使用地图，最后再切换工作区。
  await openSample(page);
  const trip = shelf(page);
  await page.locator("#geo-save-trip").click();
  await trip.getByLabel("行程名称").fill("西行");
  await trip.getByRole("button", { name: "确认保存" }).click();
  await expect(trip).not.toBeVisible();
  const other = await context.newPage();
  await other.goto("/map?panel=route#trips");
  await shelf(other).getByRole("button", { name: "继续编辑" }).click();
  await other.getByLabel("距离单位").selectOption("mi");
  await other.locator("#geo-open-trips").click();
  await shelf(other).getByRole("button", { name: "继续编辑" }).click();
  await expect(shelf(other)).toContainText("当前内容还未保存");
  await shelf(other).getByRole("button", { name: "取消" }).click();
  await other.keyboard.press("Escape");
  await expect(other.getByLabel("距离单位")).toHaveValue("mi");

  await page.getByLabel("距离单位").selectOption("nmi");
  await page.locator("#geo-save-trip").click();
  await trip.getByLabel("行程名称").fill("西行 · 海里");
  await trip.getByRole("button", { name: "保存更改" }).click();
  await expect(trip).not.toBeVisible();

  await other.locator("#geo-save-trip").click();
  await expect(shelf(other)).toContainText("其他页面已更改");
  await expect(
    shelf(other).getByRole("button", { name: "保存更改" }),
  ).toBeDisabled();
  await shelf(other).getByLabel("行程名称").fill("西行 · 英里");
  await shelf(other).getByRole("button", { name: "另存为新行程" }).click();
  await expect(shelf(other)).not.toBeVisible();
  await other.locator("#geo-open-trips").click();
  await expect(
    shelf(other).getByRole("heading", { name: /西行 ·/ }),
  ).toHaveCount(2);
  await other.close();
  await context.clearCookies();
  await page.goto("/map?panel=route#trips");
  await expect(trip).toContainText("尚未保存行程");
});

test("浏览器阻止站点存储时明确报错并保留当前站点", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw new DOMException("unavailable", "SecurityError");
      },
    });
  });
  await openSample(page);
  await page.locator("#geo-save-trip").click();
  await expect(shelf(page)).toContainText("无法访问本机行程");
  await shelf(page).getByRole("button", { name: "确认保存" }).click();
  await expect(shelf(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#geo-timeline")).toBeVisible();
  await expect(page.locator("#geo-save-trip")).toContainText("保存行程");
});
