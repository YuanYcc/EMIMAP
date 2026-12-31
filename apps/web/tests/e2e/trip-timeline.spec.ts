import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";

async function openTimeline(page: Page) {
  await page.goto("/map?panel=route&sample=pacific");
  await expect(page.locator("[data-map-status]")).not.toContainText("初始化", {
    timeout: 20000,
  });
  await page.locator("#geo-timeline").click();
  const dialog = page.getByRole("dialog", { name: "行程时间轴" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("listitem")).toHaveCount(4);
  return dialog;
}

async function download(page: Page, save: Locator) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    save.click(),
  ]);
  expect(file.suggestedFilename()).toBe("EMIMAP-trip-2026-01-01.ics");
  return (await readFile(await file.path(), "utf8")).replace(/\r\n /g, "");
}

test("跨太平洋示例按各地时区换算，可修改行程和停留，地名默认不写入日历", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || /\/api\/geo\/|openstreetmap\.org/.test(r.url()))
      requests.push(r.url());
  });
  const dialog = await openTimeline(page);
  const rows = dialog.getByRole("listitem");
  const save = dialog.getByRole("button", { name: "导出行程 ICS" });
  await dialog.getByLabel("出发日期").fill("2026-01-01");
  await dialog.getByLabel("出发时间").fill("00:00");
  await dialog.getByLabel("第 1 段在途用时").fill("300");
  await dialog.getByLabel("第 1 段到站停留").fill("30");
  await dialog.getByLabel("第 2 段在途用时").fill("540");
  await dialog.getByLabel("第 2 段到站停留").fill("180");
  await expect(rows.nth(1)).toContainText("06:30");
  await expect(rows.nth(1)).toContainText("22:30");
  await expect(rows.nth(1)).toContainText("2025-12-31");
  await expect(rows.nth(1)).toContainText("前一天");
  await expect(rows.nth(1)).toContainText("停留后次日出发");
  await expect(rows.nth(2)).toContainText("01:30");
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const ics = await download(page, save);
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(4);
  expect(ics).toContain("DTSTART:20251231T213000Z\r\nDTEND:20260101T063000Z");
  expect(ics).not.toMatch(/新加坡|东京|西雅图|纽约|Asia|ATTENDEE|ORGANIZER/);
  await dialog.getByLabel("日历标题包含地名").check();
  expect(await download(page, save)).toContain("新加坡 → 东京");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.locator("#geo-timeline")).toBeFocused();

  await page.getByRole("button", { name: "闭合行程", exact: true }).click();
  await page.locator("#geo-timeline").click();
  await expect(rows).toHaveCount(5);
  await expect(rows.last()).toContainText("新加坡");
  await expect(dialog.getByLabel("日历标题包含地名")).not.toBeChecked();
  expect(requests).toEqual([]);
});

test("更正起点时区后须解决跳时与回拨，缺失或越界分钟数阻止导出", async ({
  page,
}) => {
  const dialog = await openTimeline(page);
  const save = dialog.getByRole("button", { name: "导出行程 ICS" });
  await dialog.getByRole("button", { name: "核对时区" }).click();
  await dialog.getByLabel("当地时区").selectOption("America/New_York");
  await dialog.getByLabel("出发日期").fill("2026-03-08");
  await dialog.getByLabel("出发时间").fill("02:30");
  await expect(dialog.getByRole("alert")).toContainText("跳过");
  await expect(save).toBeDisabled();
  await dialog.getByLabel("出发日期").fill("2026-11-01");
  await dialog.getByLabel("出发时间").fill("01:30");
  await expect(dialog).toContainText("出现了两次");
  await expect(save).toBeDisabled();
  await dialog.getByRole("button", { name: /06:30 UTC · UTC−05:00/ }).click();
  await expect(save).toBeEnabled();
  await expect(dialog.getByRole("listitem").first()).toContainText("UTC−05:00");
  await dialog.getByRole("button", { name: "恢复推算" }).click();
  await expect(dialog.getByLabel("出发时间")).toHaveValue("01:30");
  await expect(dialog.getByRole("listitem").first()).toContainText("UTC+08:00");
  const duration = dialog.getByLabel("第 1 段在途用时");
  for (const value of ["", "0", "1.5", "1441"]) {
    await duration.fill(value);
    await expect(save).toBeDisabled();
  }
  await duration.fill("1440");
  const stay = dialog.getByLabel("第 1 段到站停留");
  await stay.fill("");
  await expect(save).toBeDisabled();
  await stay.fill("0");
  await expect(save).toBeEnabled();
});
