import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { android, windows } from "../native-samples";

const project = "亚洲节点";
async function save(page: Page, name?: string) {
  const dialog = page.locator("#library-editor");
  await expect(dialog).toBeVisible();
  if (name) await dialog.getByLabel("资料标题").fill(name);
  await dialog.getByLabel("所属项目").fill(project);
  await dialog.getByRole("button", { name: "保存资料" }).click();
  await expect(page.locator(".library-toast")).toContainText(project);
}
async function follow(page: Page) {
  await page.locator(".library-toast a").click();
  await expect(page.locator(".library-detail")).toBeVisible();
}
async function backup(page: Page, button = "备份全部") {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: button, exact: true }).click();
  return readFile(await (await download).path(), "utf8");
}
function upload(page: Page, data: string) {
  return page.locator("#library-import").setInputFiles({
    name: "library.json",
    mimeType: "application/json",
    buffer: Buffer.from(data),
  });
}
async function note(page: Page, title = "复核仪表") {
  await page.goto("/library");
  await page.getByRole("button", { name: "新建笔记" }).click();
  await page.getByLabel("笔记内容").fill("对比各版本，不外传。");
  await page.getByLabel("标签", { exact: true }).fill("设备，维护, 维护");
  await save(page, title);
  await follow(page);
}

test("笔记、日期看板和本机来源互通，备份可预览合并，重复导入不覆盖", async ({
  page,
}) => {
  const transmitted: string[] = [];
  page.on("request", (r) =>
    transmitted.push(decodeURI(r.url()) + " " + r.postData()),
  );
  await note(page);
  await expect(page.locator(".library-tags button")).toHaveCount(2);
  await page.getByRole("button", { name: "置顶资料" }).click();
  await expect(
    page.getByRole("button", { name: "取消置顶资料" }),
  ).toBeVisible();
  const json = await backup(page);
  const {
    items: [item],
  } = JSON.parse(json);
  expect(item.pinned).toBe(true);
  expect(item.source).toEqual({ kind: "note" });
  expect(await backup(page, "导出单条 Markdown")).toContain("对比各版本");
  await page.getByRole("link", { name: "转为任务" }).click();
  const task = page.locator("#task-box");
  await expect(task.getByLabel("任务名称")).toHaveValue("复核仪表");
  await expect(task.locator("input[list=project-options]")).toHaveValue(
    project,
  );
  await expect(task.locator("textarea")).toHaveValue("");
  await task.getByLabel("截止日期", { exact: false }).fill("2019-03-01");
  await task.getByRole("button", { name: "保存任务" }).click();
  await expect(page.getByText(/已逾期 · 2019-03-01/)).toBeVisible();
  await page.getByRole("button", { name: "到期 1" }).click();
  await page.getByRole("link", { name: "来源资料" }).click();
  await expect(page.locator(".library-detail h2")).toHaveText("复核仪表");
  await page.getByRole("button", { name: "移除资料" }).click();
  await page.getByRole("button", { name: "确认移除" }).click();
  await expect(page.locator(".library-start")).toBeVisible();
  await upload(page, json);
  await expect(page.locator("#library-confirm")).toContainText("将新增 1 条");
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.locator(".library-start")).toBeVisible();
  await upload(page, json);
  await page.getByRole("button", { name: "确认合并" }).click();
  await expect(page.locator("[data-entry]")).toHaveCount(1);
  await upload(page, json);
  await expect(page.locator("#library-confirm")).toContainText("跳过 1 条");
  await expect(page.getByRole("button", { name: "确认合并" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.getByLabel("搜索资料").fill("不存在");
  await expect(page.locator("[data-entry]")).toHaveCount(0);
  await page.getByLabel("搜索资料").fill("设备 复核");
  await expect(page.locator("[data-entry]")).toHaveCount(1);
  await upload(page, "{}");
  await expect(page.locator(".library [role=alert]")).toContainText("无效");
  await expect(page.locator("[data-entry]")).toHaveCount(1);
  for (const name of [project, "对比各版本", "复核仪表"])
    expect(transmitted.join(" ")).not.toContain(name);
});

test("恢复地点和含单位的闭合行程不触发网络反查，重复收录给出原记录", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.goto("/map");
  await page.locator('[data-quick-hub="东京"]').click();
  await expect(page.locator("#geo-selected-name")).toContainText("东京");
  await page.getByRole("button", { name: "将地点存入资料库" }).click();
  await save(page, "日本节点");
  await page.locator("#geo-add-compare-btn").click();
  await page.getByRole("button", { name: "闭合行程" }).click();
  await page.getByLabel("距离单位").selectOption("nmi");
  await page.locator("#geo-save-route").click();
  await save(page, "跨海行程");
  await follow(page);
  await expect(page.locator(".library-detail h2")).toHaveText("跨海行程");
  await expect(page.locator(".library-callout")).toContainText("nmi");
  await page.locator(".library-legs summary").click();
  await expect(page.locator(".library-legs p")).toHaveCount(2);
  expect(await backup(page, "导出单条 Markdown")).toContain("2 → 1");
  page.on("request", (r) => {
    if (/\/api\/geo\/(reverse|analyze)/.test(r.url())) calls.push(r.url());
  });
  await page.getByRole("link", { name: "在地图恢复测距" }).click();
  await expect(page.getByLabel("测距点顺序").locator("li")).toHaveCount(2);
  await expect(page.getByLabel("距离单位")).toHaveValue("nmi");
  await expect(page.getByRole("button", { name: "闭合行程" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator("#geo-save-route").click();
  await page.getByLabel("所属项目").fill(project);
  await expect(page.getByRole("button", { name: "保存资料" })).toBeDisabled();
  await page.getByRole("link", { name: "查看已有资料" }).click();
  await expect(page.locator(".library-detail h2")).toHaveText("跨海行程");
  await page.getByLabel("搜索资料").fill("日本节点");
  await page.locator("[data-entry]").first().click();
  await page.getByRole("link", { name: "在地图查看地点" }).click();
  await expect(page.locator("#geo-selected-name")).toContainText("东京");
  expect(calls).toEqual([]);
});

test("网址、资源和浏览器实测可入库，备份不包含设备环境", async ({ page }) => {
  await page.goto("/hub");
  await page
    .getByRole("button", { name: /将网址存入资料库/ })
    .first()
    .click();
  await save(page, "常用入口");
  await page.goto("/discover");
  await page
    .getByRole("button", { name: /将资源存入资料库/ })
    .first()
    .click();
  await save(page, "收录依据");
  await page.goto("/windows-bench");
  await page.getByRole("button", { name: "测试CPU 单线程" }).click();
  await expect(page.locator("[data-bench-result=cpu]")).toContainText("次/秒");
  await page.getByRole("button", { name: "将筛选的跑分存入资料库" }).click();
  await save(page, "测试快照");
  await follow(page);
  await expect(page.locator(".library-scores")).toContainText("CPU 单线程");
  const { items } = JSON.parse(await backup(page));
  expect(items).toHaveLength(3);
  expect(
    items.filter(
      (e: { source: { kind: string } }) => e.source.kind === "resource",
    ),
  ).toHaveLength(2);
  const measured = items.find(
    (e: { source: { kind: string } }) => e.source.kind === "benchmark",
  ).source.results[0];
  expect(Object.keys(measured).sort()).toEqual([
    "at",
    "durationMs",
    "metric",
    "value",
  ]);
  expect(measured.value).toBeGreaterThan(0);
  await page.getByLabel("按资料类型筛选").selectOption("resource");
  await expect(page.locator("[data-entry]")).toHaveCount(2);
  expect(await backup(page, "导出筛选结果")).not.toContain("测试快照");
});

test("旧标签页的草稿会保留，不能覆盖另一个窗口保存的笔记", async ({
  page,
  context,
}) => {
  await note(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByRole("button", { name: "编辑资料" }).click();
  await other.getByLabel("资料标题").fill("另存的标题");
  await page.getByRole("button", { name: "编辑资料" }).click();
  await page.getByLabel("资料标题").fill("第一份草稿");
  await other.getByRole("button", { name: "保存资料" }).click();
  await expect(page.locator(".library-detail h2")).toHaveText("另存的标题");
  await page.getByRole("button", { name: "保存资料" }).click();
  await expect(page.locator("#library-editor [role=alert]")).toContainText(
    "已在其他窗口更改",
  );
  await expect(page.getByLabel("资料标题")).toHaveValue("第一份草稿");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator(".library-detail h2")).toHaveText("另存的标题");
});

test("保存单篇和同一选区的两次简报，可识别增减，分享和浏览始终按公开模式加载", async ({
  page,
}) => {
  const requests: Array<{
    regions: string[];
    range: number;
    search?: unknown;
    useAI: boolean;
  }> = [];
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (s: string) => {
          sessionStorage.setItem("clipboard-test", s);
        },
      },
    });
  });
  await page.route("**/api/news/brief", async (route) => {
    const input = route.request().postDataJSON();
    requests.push(input);
    const generation = requests.length;
    const articles = (generation < 2 ? [1, 2] : [2, 3]).map((index) => ({
      id: "source" + index,
      title: "测试资料 " + index,
      url: "https://example.org/story/" + index,
      date: "2026-10-18",
      dateType: "event",
      topic: "经济与贸易",
      publisher: "样例机构",
      source: "测试索引",
      regions: input.regions,
      reason: "可核对的原文",
      pickedBy: "rules",
      extra: "未授权内容",
    }));
    await route.fulfill({
      json: {
        ok: true,
        data: {
          generatedAt: "2026-10-20T12:0" + generation + ":00.000Z",
          regions: input.regions,
          range: input.range,
          articles,
          candidates: 32,
          ai: { used: false, note: "测试" },
          receipts: [],
          situation: {
            kind: "independent",
            summary: "用于比对的测试资料",
            evidenceIds: [],
          },
        },
      },
    });
  });
  await page.goto("/map?countries=CN,JP&range=90&public=1");
  const capture = page.getByRole("button", { name: "将简报存入资料库" });
  await expect(capture).toBeVisible();
  await expect(
    page.getByRole("button", { name: "90 天", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "复制选区链接" }).click();
  const link = await page.evaluate(() =>
    sessionStorage.getItem("clipboard-test"),
  );
  expect(new URL(link!).searchParams.toString()).toBe(
    "countries=CN%2CJP&range=90&public=1",
  );
  await page
    .getByRole("button", { name: /将报道存入资料库 测试资料 1/ })
    .click();
  await save(page, "单篇核对");
  await page.getByLabel("关闭保存提示").click();
  await capture.click();
  await save(page, "第一份");
  await page.getByLabel("关闭保存提示").click();
  await page.getByRole("button", { name: "重新筛选", exact: true }).click();
  await expect(page.getByText("测试资料 3", { exact: true })).toBeVisible();
  await capture.click();
  await save(page, "第二份");
  await follow(page);
  await expect(page.locator(".library-diff")).toContainText(
    "新入选 1 · 仍在列 1 · 本次未入选 1",
  );
  await page.locator(".library-diff summary").click();
  await expect(page.locator(".library-diff")).toContainText("测试资料 1");
  const backupText = await backup(page);
  expect(backupText).not.toContain("未授权内容");
  expect(JSON.parse(backupText).items).toHaveLength(3);
  await page.getByRole("link", { name: "重新查看公开简报" }).click();
  await expect(capture).toBeVisible();
  await page.getByRole("button", { name: "7 天", exact: true }).click();
  await expect(capture).toBeVisible();
  await page.locator('[data-country-shortcut="FR"]').click();
  await expect.poll(() => requests.length).toBe(5);
  expect(requests.map((r) => r.range)).toEqual([90, 90, 90, 7, 7]);
  expect(requests.every((r) => !r.useAI && !r.search)).toBe(true);
  await expect(
    page.getByText("仅读取公开索引", { exact: false }),
  ).toBeVisible();
});

test("原生读数先预览再收录，只能手动选同项目同套件的参照，数据留在本机", async ({
  page,
}) => {
  const network: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || r.url().includes("/api/bench/"))
      network.push(r.method() + " " + new URL(r.url()).pathname);
  });
  await page.goto("/library");
  await expect(page.locator(".library-start")).toBeVisible();
  const preview = page.getByRole("region", { name: "原生读数预览" });
  await upload(page, JSON.stringify({ ...android, deviceName: "private" }));
  await expect(page.locator(".library [role=alert]")).toContainText("无效");
  await expect(page.locator("#library-editor")).toHaveCount(0);
  await upload(page, JSON.stringify(windows));
  await expect(preview).toContainText("Jimi-1");
  await expect(preview).toContainText("498.75 MiB/秒");
  await page.getByRole("button", { name: "关闭编辑器" }).click();
  await expect(page.locator(".library-start")).toBeVisible();
  await upload(page, JSON.stringify(android));
  await expect(preview).toContainText("Android-1");
  await save(page, "维护前");
  await follow(page);
  const detail = page.locator(".library-detail");
  await expect(detail).toContainText("同运行环境");
  const firstId = new URL(page.url()).hash.slice(1);
  const file = JSON.stringify({
    ...android,
    at: android.at + 10000,
    workers: null,
    rates: { ...android.rates, cpu: 240.5 },
  });
  await upload(page, file);
  await expect(preview).toContainText("并发数未记录");
  await save(page, "维护后");
  await follow(page);
  await expect(detail.locator("h2")).toHaveText("维护后");
  const choice = detail.getByLabel("同项目参照");
  await choice.selectOption(firstId);
  const measurements = detail.locator(".library-native");
  await expect(measurements).toContainText("+100.0%");
  await expect(measurements).toContainText("并发数未知");
  await expect(measurements).toContainText("缺少读数");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await upload(page, JSON.stringify(windows));
  await save(page, "Windows 读数");
  await follow(page);
  await expect(detail.locator("h2")).toHaveText("Windows 读数");
  await expect(choice).toHaveCount(0);
  await expect(detail).toContainText("系统缓存");
  expect(await backup(page, "导出单条 Markdown")).toContain("Jimi-1");
  const data = JSON.parse(await backup(page));
  expect(data.items).toHaveLength(3);
  expect(JSON.stringify(data)).not.toContain("private");
  expect(network).toEqual([]);
});

test("无法访问 IndexedDB 时不显示虚假成功，其他模块仍可用", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw new DOMException("Denied", "SecurityError");
      },
    }),
  );
  await page.goto("/library");
  await expect(page.locator(".library [role=alert]")).toContainText(
    "站点存储权限",
  );
  await expect(page.getByRole("button", { name: "新建笔记" })).toBeDisabled();
  await page.goto("/map");
  await page.getByRole("button", { name: "将地点存入资料库" }).click();
  await expect(page.locator("#library-editor [role=alert]")).toContainText(
    "站点存储权限",
  );
  await expect(page.getByRole("button", { name: "保存资料" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.locator("#geo-add-compare-btn").click();
  await expect(page.locator("#geo-save-route")).toBeVisible();
});

test("满库分页只影响列表，跨页检索、导出和超限拒绝均作用于全部记录", async ({
  page,
}) => {
  const when = "2026-11-18T00:00:00.000Z";
  const items = Array.from({ length: 500 }, (_, i) => ({
    id: i.toString(16).padStart(32, "0"),
    revision: "e".repeat(32),
    project: "调研",
    title: "标记 " + String(i + 1).padStart(3, "0"),
    tags: [],
    note: i === 495 ? "检索末页" : "记录",
    source: { kind: "note" },
    pinned: false,
    createdAt: when,
    updatedAt: when,
  }));
  await page.goto("/library");
  await expect(page.getByRole("button", { name: "新建笔记" })).toBeEnabled();
  await upload(
    page,
    JSON.stringify({
      format: "emimap.library",
      version: 1,
      exportedAt: when,
      items,
    }),
  );
  await page.getByRole("button", { name: "确认合并" }).click();
  const pager = page.getByLabel("选择资料页");
  await expect(pager).toHaveValue("0");
  await expect(page.locator("[data-entry]")).toHaveCount(24);
  await page.getByRole("button", { name: "下一页资料" }).click();
  await expect(page.locator("[data-entry]").first()).toContainText("标记 025");
  await pager.selectOption("20");
  await expect(page.locator("[data-entry]").last()).toContainText("标记 500");
  const text = await backup(page, "导出筛选结果");
  expect(text).toContain("标记 001");
  expect(text).toContain("标记 500");
  await page.getByLabel("搜索资料").fill("检索末页");
  await expect(page.locator("[data-entry]")).toHaveCount(1);
  await expect(page.locator("[data-entry]")).toContainText("标记 496");
  await page.getByRole("button", { name: "新建笔记" }).click();
  await page.getByLabel("资料标题").fill("多余记录");
  await page.getByRole("button", { name: "保存资料" }).click();
  await expect(page.locator("#library-editor [role=alert]")).toContainText(
    "500",
  );
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator(".library-list-header")).toContainText("500 条");
  expect(JSON.parse(await backup(page)).items).toHaveLength(500);
});
