import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

async function readICS(page: Page, name: string) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name, exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^EMIMAP-.*\.ics$/);
  const data = await readFile(await download.path(), "utf8");
  expect(data).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
  expect(data.endsWith("END:VCALENDAR\r\n")).toBe(true);
  expect(data).not.toMatch(
    /\r\n(?:ATTENDEE|LOCATION|URL|METHOD|ORGANIZER|DESCRIPTION):/,
  );
  return data.replace(/\r\n /g, "");
}

async function openPlanner(page: Page) {
  const route = {
    type: "FeatureCollection",
    features: [
      ["纽约站", -74.006, 40.7128],
      ["伦敦站", -0.1278, 51.5074],
    ].map(([name, x, y]) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [x, y] },
      properties: { name },
    })),
  };
  await page.goto("/map");
  await expect(page.locator("[data-map-status]")).not.toContainText("初始化", {
    timeout: 20000,
  });
  await page.locator("#geo-tab-compare").click();
  await page.getByRole("button", { name: "导入 GeoJSON", exact: true }).click();
  await page.locator("#geo-route-import input[type=file]").setInputFiles({
    name: "city.geojson",
    mimeType: "application/geo+json",
    buffer: Buffer.from(JSON.stringify(route)),
  });
  await page.getByRole("button", { name: "替换测距点" }).click();
  await page.locator("#geo-schedule").click();
  const dialog = page.locator("#geo-meeting");
  await expect(dialog).toBeVisible();
  return dialog;
}

test("排期在夏令时缺口和回拨时要求核对，日历只包含选定的时刻和标题", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (
      r.method() !== "GET" ||
      /\/api\/geo\/(reverse|analyze|search)|openstreetmap\.org/.test(r.url())
    )
      requests.push(r.url());
  });
  const dialog = await openPlanner(page);
  const rows = dialog
    .getByRole("list", { name: "各地时间" })
    .getByRole("listitem");
  await expect(rows.first()).toContainText("America/New_York");
  await expect(rows.last()).toContainText("Europe/London");
  const start = dialog.getByLabel("开始时间", { exact: true });
  const day = dialog.getByLabel("开始日期", { exact: true });
  const save = dialog.getByRole("button", { name: "导出日历 ICS" });
  await day.fill("2026-03-08");
  await start.fill("02:30");
  await expect(dialog.getByRole("alert")).toContainText("跳过");
  await expect(save).toBeDisabled();
  await day.fill("2026-11-01");
  await start.fill("01:30");
  await expect(dialog).toContainText("出现了两次");
  await expect(save).toBeDisabled();
  await dialog.getByRole("button", { name: /06:30 UTC · UTC−05:00/ }).click();
  await expect(save).toBeEnabled();
  await expect(rows.last()).toContainText("06:30 – 07:00");
  const ref = dialog.getByLabel("基准地点");
  await ref.selectOption("1");
  await expect(start).toHaveValue("06:30");
  await ref.selectOption("0");
  await expect(start).toHaveValue("01:30");
  await expect(save).toBeEnabled();
  await dialog.getByLabel("日程标题").fill("评审,讨论;🌐");
  const ics = await readICS(page, "导出日历 ICS");
  expect(ics).toContain("DTSTART:20261101T063000Z\r\nDTEND:20261101T070000Z");
  expect(ics).toContain("SUMMARY:评审\\,讨论\\;🌐");
  expect(ics).not.toMatch(/纽约|伦敦|40\.7128|America|Europe/);

  await dialog.getByLabel("工作结束").selectOption("480");
  await expect(dialog.getByRole("alert")).toContainText("足以容纳");
  await expect(save).toBeDisabled();
  await dialog.getByLabel("工作结束").selectOption("1080");
  const suggested = dialog
    .getByRole("group", { name: "建议开始时间" })
    .getByRole("button");
  await suggested.first().click();
  await expect(dialog).toContainText("2 / 2 地符合工作时段");
  await expect(start).toHaveValue("09:00");
  await expect(day).toHaveValue("2026-11-02");
  await dialog.getByRole("button", { name: "校正时区 伦敦站" }).click();
  await dialog.getByLabel("时区 · 伦敦站").selectOption("Asia/Tokyo");
  await expect(rows.last()).toContainText("23:00 – 23:30");
  await expect(rows.last()).toContainText("手动");
  await expect(dialog).toContainText("无共同工作时段");
  await dialog.getByRole("button", { name: "恢复推算" }).click();
  await expect(rows.last()).toContainText("14:00 – 14:30");
  await dialog.getByRole("button", { name: "存为笔记" }).click();
  await expect(dialog).not.toBeVisible();
  const editor = page.locator("#library-editor");
  await expect(editor.getByLabel("资料标题")).toHaveValue(
    "评审,讨论;🌐 · 2026-11-02",
  );
  await expect(editor.locator("textarea")).toHaveValue(
    /纽约站.*09:00.*America\/New_York[\s\S]*伦敦站.*14:00.*Europe\/London/,
  );
  await editor.getByRole("button", { name: "保存资料" }).click();
  await expect(page.getByText("查看资料", { exact: true })).toBeVisible();
  expect(requests).toEqual([]);
});

test("任务日历冻结筛选后的未完成截止日，不导出备注、资料编号或已完成任务", async ({
  page,
}) => {
  const sample = {
    project: "项目甲",
    status: "todo",
    note: "内部流程",
    due: "2026-06-08",
    type: "docs",
    priority: 3,
    sourceId: "ab".repeat(16),
    pinned: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const tasks = [
    { ...sample, title: "起草文档", id: "task-one" },
    { ...sample, title: "略去完成", status: "done", id: "task-two" },
    { ...sample, title: "略去无日期", due: undefined, id: "task-three" },
    { ...sample, title: "略去其他项目", project: "项目乙", id: "task-four" },
    {
      ...sample,
      title: "修改文档",
      status: "active",
      due: "2026-05-31",
      id: "task-five",
    },
  ];
  await page.addInitScript(
    (list) => localStorage.setItem("emimap.tasks.v1", JSON.stringify(list)),
    tasks,
  );
  await page.goto("/console");
  await page.getByLabel("项目筛选", { exact: true }).selectOption("项目甲");
  await page.getByRole("button", { name: "导出日历", exact: true }).click();
  const preview = page.locator("#task-calendar");
  const entries = preview.getByRole("listitem");
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText("修改文档");
  await expect(preview).not.toContainText("略去");
  const other = await page.context().newPage();
  await other.goto("/console");
  await other.evaluate(() => localStorage.setItem("emimap.tasks.v1", "[]"));
  await other.close();
  await expect(entries).toHaveCount(2);
  const ics = await readICS(page, "下载 ICS");
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(ics).toContain(
    "DTSTART;VALUE=DATE:20260531\r\nTRANSP:TRANSPARENT\r\nSUMMARY:修改文档",
  );
  expect(ics).toContain(
    "DTSTART;VALUE=DATE:20260608\r\nTRANSP:TRANSPARENT\r\nSUMMARY:起草文档",
  );
  expect(ics).not.toMatch(/内部流程|项目|task-one|abababab|略去/);
  await preview.getByRole("button", { name: "关闭" }).click();
  await expect(
    page.getByRole("button", { name: "导出日历", exact: true }),
  ).toHaveCount(0);
});
