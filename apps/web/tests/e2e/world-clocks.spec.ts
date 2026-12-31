import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

async function openClocks(page: Page) {
  await page.locator(".application[data-ready=true]").waitFor();
  await page.getByRole("button", { name: "换算与排期" }).click();
  const dialog = page.locator("#world-clocks");
  await expect(dialog).toBeVisible();
  return dialog;
}

test("同一日期两次出现的纽约 01:30，选择第二次后日历按该时刻导出", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-01T05:29:00Z"));
  await page.goto("/");
  const panel = await openClocks(page);
  await panel.getByLabel("基准城市").selectOption("newyork");
  const slider = panel.getByRole("slider");
  await expect(slider).toHaveAttribute("max", "99");
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    /纽约.*?01:30 UTC−04:00/,
  );
  for (let i = 0; i < 4; i++) await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    /纽约.*?01:30 UTC−05:00/,
  );
  await panel.getByRole("button", { name: "跨时区排期" }).click();
  const meeting = page.locator("#geo-meeting");
  await expect(meeting.getByLabel("开始日期", { exact: true })).toHaveValue(
    "2026-11-01",
  );
  await expect(meeting.getByLabel("开始时间", { exact: true })).toHaveValue(
    "01:30",
  );
  const [ics] = await Promise.all([
    page.waitForEvent("download"),
    meeting.getByRole("button", { name: "导出日历 ICS" }).click(),
  ]);
  const text = await readFile(await ics.path(), "utf8");
  expect(text).toContain("DTSTART:20261101T063000Z");
  expect(text).not.toMatch(/纽约|东京|伦敦|America|Europe/);
  await page.keyboard.press("Escape");
  await expect(meeting).toBeHidden();
  await expect(page.getByRole("button", { name: "换算与排期" })).toBeFocused();
});

test("跨越夏令时回拨时，会议笔记同时保留起止偏移", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-01T05:29:00Z"));
  await page.goto("/");
  const panel = await openClocks(page);
  await panel.getByLabel("基准城市").selectOption("newyork");
  await panel.getByRole("button", { name: "跨时区排期" }).click();
  const meeting = page.locator("#geo-meeting");
  await expect(meeting).toContainText("UTC−04:00 → UTC−05:00");
  await meeting.getByRole("button", { name: "存为笔记" }).click();
  await expect(page.locator("#library-editor textarea")).toHaveValue(
    /纽约.*01:30 – 01:00.*UTC−04:00 → UTC−05:00/,
  );
});

test("对调城市、保存偏好并把三座城市交给路线规划，不传时刻或坐标", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (
      /\/api\/geo\/(reverse|analyze|search)|tile\.openstreetmap\.org/.test(
        r.url(),
      )
    )
      requests.push(r.url());
  });
  await page.goto("/");
  const panel = await openClocks(page);
  await panel.getByLabel("基准城市").selectOption("tokyo");
  await expect(panel.getByLabel("城市 2")).toHaveValue("shanghai");
  await panel.getByLabel("城市 3").selectOption("paris");
  await panel.getByRole("button", { name: "保存为首页时钟" }).click();
  await page.reload();
  const clocks = page.getByRole("group", { name: "当地时间与地图快捷地点" });
  await expect(clocks.getByRole("link").first()).toHaveAttribute(
    "href",
    "/map?place=tokyo",
  );
  await expect(clocks.getByRole("link").last()).toHaveAttribute(
    "href",
    "/map?place=paris",
  );
  await openClocks(page);
  const route = panel.getByRole("link", { name: "规划三地路线" });
  await expect(route).toHaveAttribute(
    "href",
    "/map?panel=route&cities=tokyo,shanghai,paris",
  );
  await route.click();
  await page.locator("#geo-route-mode").waitFor();
  const stops = page
    .getByRole("list", { name: "测距点顺序" })
    .getByRole("listitem");
  await expect(stops).toHaveCount(3);
  for (const [i, name] of ["东京", "上海", "巴黎"].entries())
    await expect(stops.nth(i)).toContainText(name);
  await page.locator("#header-search-trigger").click();
  const query = page.locator("#command-palette-modal input");
  await query.fill("本机行程");
  await query.press("Enter");
  await page.locator("#geo-local-trips").waitFor();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/cities=tokyo,shanghai,paris$/);
  await expect(stops).toHaveCount(3);
  expect(requests).toEqual([]);
});

test("禁用偏好存储时保留临时城市，快捷链接与全局搜索都能直接进入 OrbitRun", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("emimap.clocks."))
        throw new DOMException("Disabled", "QuotaExceededError");
      return save.call(this, key, value);
    };
  });
  await page.goto("/");
  const panel = await openClocks(page);
  await panel.getByLabel("基准城市").selectOption("paris");
  await panel.getByRole("button", { name: "保存为首页时钟" }).click();
  await expect(
    page.getByText("浏览器无法保存，切换的城市仅本页有效。"),
  ).toBeVisible();
  await expect(page.locator('a[href="/map?place=paris"]')).toBeVisible();
  await expect(
    page.getByRole("link", { name: "OrbitRun 额度" }),
  ).toHaveAttribute("href", "/console?tab=orbit");
  await page.locator("#header-search-trigger").click();
  const query = page.locator("#command-palette-modal input");
  await query.fill("OrbitRun");
  await query.press("Enter");
  await expect(page).toHaveURL(/\/console\?tab=orbit/);
});

test("首页就地建议支持方向键和中文列表，回到起点时按闭环处理", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".application[data-ready=true]").waitFor();
  const input = page.getByRole("combobox", { name: "输入国家、城市或经纬度" });
  await input.fill("Tok");
  await input.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-activedescendant", "home-hit-0");
  await expect(page.getByRole("option", { selected: true })).toContainText(
    "东京",
  );
  await input.press("Escape");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await input.fill("上海、Tokyo、纽约、上海");
  await expect(page.getByRole("option")).toContainText("闭合行程");
  await input.press("Enter");
  await page.locator("#geo-route-mode").waitFor();
  await expect(page).toHaveURL(/cities=shanghai,tokyo,newyork,shanghai/);
  await expect(
    page.getByRole("list", { name: "测距点顺序" }).getByRole("listitem"),
  ).toHaveCount(3);
  await expect(
    page.getByRole("button", { name: "闭合行程", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});
