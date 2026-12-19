import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const historyKey = "omnikit:browser-bench-1";
async function exportResults(page: Page) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出测试记录" }).click();
  return JSON.parse(await readFile(await (await downloading).path(), "utf8"));
}
async function load(page: Page, rows: unknown) {
  await page
    .locator("#bench-reference")
    .setInputFiles({
      name: "compare.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(rows)),
    });
}

test("真实多轮复测的统计可核对，导出默认去除设备信息，外部对照不会写入本机或榜单", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") requests.push(r.url() + " " + r.postData());
  });
  await page.goto("/windows-bench");
  const repeat = page.locator(".bench-repeat");
  await repeat.locator("summary").click();
  await repeat.getByRole("button", { name: "开始复测" }).click();
  await expect(repeat.getByRole("status")).toHaveText(
    "复测完成 · 3 / 3 次完成",
    { timeout: 30000 },
  );
  await expect(repeat.locator(".bench-plot span")).toHaveCount(3);
  await expect(page.locator(".bench-history label")).toHaveCount(3);
  const entries = await exportResults(page);
  expect(entries).toHaveLength(3);
  expect(JSON.stringify(entries)).not.toMatch(
    /environment|renderer|cores|browser|proof/,
  );
  const scores = entries
    .map((r: { value: number }) => r.value)
    .sort((a: number, b: number) => a - b);
  const formatter = new Intl.NumberFormat("zh-CN", {
    maximumFractionDigits: 1,
  });
  await expect(repeat.locator("dd").nth(0)).toHaveText(
    formatter.format(scores[1]),
  );
  await expect(repeat.locator("dd").nth(1)).toHaveText(
    formatter.format(scores[0]),
  );
  await expect(repeat.locator("dd").nth(2)).toHaveText(
    formatter.format(scores[2]),
  );
  await expect(repeat.locator("dd").nth(3)).toContainText("%");
  await page.getByLabel("导出时包含设备与浏览器信息").check();
  const full = await exportResults(page);
  expect(full[0].environment).toHaveProperty("browser");
  const before = await page.evaluate(
    (k) => localStorage.getItem(k),
    historyKey,
  );
  await load(page, entries);
  const panel = page.locator(".bench-history-panel");
  await expect(panel.locator(".bench-reference")).toContainText("0%");
  await expect(panel.locator(".bench-report")).toContainText("缺少环境信息");
  await load(
    page,
    full.map((row: { value: number }) => ({
      ...row,
      value: row.value / 2,
      environment: { ...full[0].environment, browser: "FixtureExample" },
    })),
  );
  await expect(panel.locator(".bench-reference")).toContainText("高 100%");
  await expect(panel.locator(".bench-report")).toContainText("环境有差异");
  await load(page, [{}, full[0]]);
  await expect(panel.getByRole("alert")).toContainText("仍显示上一份对照");
  await expect(panel.locator(".bench-reference")).toContainText("高 100%");
  expect(
    await page.evaluate((k) => localStorage.getItem(k), historyKey),
  ).toEqual(before);
  await panel.getByRole("button", { name: "移除对照文件" }).click();
  await expect(panel.locator(".bench-reference")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await page.reload();
  await expect(page.getByLabel("导出时包含设备与浏览器信息")).not.toBeChecked();
  await expect(page.locator(".bench-history label")).toHaveCount(3);
  expect(
    requests.filter(
      (url) => url.includes("/api/bench") || url.includes("FixtureExample"),
    ),
  ).toEqual([]);
});

test("复测中断只保留已完成轮次，切换结果后仍能进行单项实测", async ({
  page,
}) => {
  let count = 0;
  let resume!: () => void;
  const gate = new Promise<void>((r) => {
    resume = r;
  });
  await page.route("**/bench/worker.mjs", async (r) => {
    count++;
    if (count === 2) await gate;
    await r.continue().catch(() => {});
  });
  await page.goto("/windows-bench");
  const repeat = page.locator(".bench-repeat");
  await repeat.locator("summary").click();
  await repeat.getByLabel("复测项目").selectOption("memory");
  await repeat.getByLabel("复测次数").selectOption("5");
  await repeat.getByRole("button", { name: "开始复测" }).click();
  try {
    await expect.poll(() => count, { timeout: 30000 }).toBe(2);
    await expect(
      page.getByRole("button", { name: "运行榜单测试" }),
    ).toBeDisabled();
    await repeat.getByRole("button", { name: "停止复测" }).click();
    await expect(repeat.getByRole("status")).toContainText(
      "已停止复测 · 1 / 5",
    );
    await expect(page.locator(".bench-history label")).toHaveCount(1);
  } finally {
    resume();
  }
  await expect(
    page.getByRole("button", { name: "运行榜单测试" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "测试CPU 单线程" }).click();
  await expect(page.locator(".bench-history label")).toHaveCount(2);
  await page.getByLabel("筛选测试项目").selectOption("memory");
  await expect(page.locator(".bench-history label")).toHaveCount(1);
  await expect(
    page.locator(".bench-history-panel .bench-report"),
  ).toContainText("内存复制");
  expect(count).toBe(3);
});
