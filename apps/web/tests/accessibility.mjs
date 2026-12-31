// Against a built, isolated test instance. No real news/API keys are required.
import axe from "axe-core";
import { chromium, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";
const origin = new URL(baseURL).origin;
const widths = (process.env.EMIMAP_AUDIT_WIDTHS || "1440,390")
  .split(",")
  .map(Number);
if (widths.some((w) => !Number.isInteger(w) || w < 280 || w > 4096))
  throw Error("请选择 280 至 4096 的整数宽度");
const browser = await chromium.launch({
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || "/usr/bin/chromium",
  args: ["--disable-dev-shm-usage"],
});
let states = 0,
  violations = 0;
const review = new Set();
const paths = [
  "/",
  "/hub",
  "/map",
  "/map?panel=route&sample=europe",
  "/map?countries=CN,JP,US&range=90&public=1",
  "/library",
  "/discover",
  "/console",
  "/windows-bench",
  "/jimi-master",
  "/wanjiqi",
  "/downloads",
  "/login",
];

async function inspect(width, theme) {
  const mobile = width < 768;
  const context = await browser.newContext({
    ...(mobile ? devices["Pixel 7"] : devices["Desktop Chrome"]),
    viewport: { width, height: mobile ? 844 : 900 },
    deviceScaleFactor: 1,
    baseURL,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await context.addInitScript((mode) => {
    localStorage.setItem("omnikit.theme", mode);
    // Use stable SVG labels across machines with and without WebGL.
    Object.defineProperty(window, "WebGL2RenderingContext", {
      value: undefined,
    });
  }, theme);
  await context.route(/^https?:\/\//, (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    violations++;
    console.error(width, theme, "Page error", error.message.slice(0, 120));
  });
  async function audit(name) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const report = await page.evaluate(async () => {
      const results = await window.axe.run(document, {
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        },
        resultTypes: ["violations"],
      });
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        issues: results.violations.flatMap((rule) =>
          rule.nodes.map((node) => [rule.id, node.target, node.failureSummary]),
        ),
        review: results.incomplete.map((r) => r.id),
      };
    });
    states++;
    report.review.forEach((id) => review.add(id));
    if (report.overflow > 1)
      report.issues.push(["horizontal-overflow", "document", report.overflow]);
    for (const [rule, target, why] of report.issues) {
      console.error(width, theme, name, rule, target, why);
      violations++;
    }
  }
  try {
    for (const path of paths) {
      await page.goto(path, { waitUntil: "load" });
      await page.locator(".application[data-ready=true]").waitFor();
      if (path.includes("countries="))
        await page.locator("#country-brief").waitFor();
      await page.evaluate(axe.source);
      await audit(path);
      if (path === "/") {
        const city = page.getByRole("combobox", {
          name: "输入国家、城市或经纬度",
        });
        await city.fill("东");
        await page.locator("#home-matches").waitFor();
        await audit("首页地图建议");
        await city.press("Escape");
        await city.clear();
        await page.getByRole("button", { name: "换算与排期" }).click();
        await page.locator("#world-clocks").waitFor();
        await audit("世界时钟与排期");
        await page.keyboard.press("Escape");
        await page.locator("#header-search-trigger").click();
        await page.locator("#command-palette-modal input").fill("地图");
        await audit("全局搜索");
        await page.keyboard.press("Escape");
        await page.locator("#header-ai-trigger").click();
        await page.locator("#ai-settings-drawer").waitFor();
        await audit("设置");
        await page.locator("#ai-drawer-close").click();
        await page.getByRole("button", { name: "新建笔记" }).click();
        await page.locator("#library-editor").waitFor();
        await audit("资料编辑");
        await page.getByLabel("资料标题").fill("本机测试笔记");
        await page.getByLabel("笔记内容").fill("这是一条临时记录");
        await page.getByRole("button", { name: "保存资料" }).click();
        await page.locator(".library-toast").waitFor();
      } else if (path === "/hub") {
        await page.locator(".hub input[type=file]").setInputFiles({
          name: "bookmarks.html",
          mimeType: "text/html",
          buffer: Buffer.from(
            '<DL><a href="https://example.org/">文档</a></DL>',
          ),
        });
        await page.locator("#hub-confirm").waitFor();
        await audit("书签预览");
      } else if (path === "/map") {
        await page.locator('[data-quick-hub="东京"]').click();
        await page.locator("#geo-add-compare-btn").click();
        await page.getByRole("button", { name: "闭合行程" }).click();
        await audit("行程与测距");
        await page.locator("#geo-schedule").click();
        await page.locator("#geo-meeting").waitFor();
        await page
          .getByRole("button", { name: /^校正时区 / })
          .first()
          .click();
        await audit("跨时区排期");
      } else if (path.includes("panel=route")) {
        await page.locator("#geo-open-trips").click();
        await page.locator("#geo-local-trips").waitFor();
        await audit("本机行程");
        await page.keyboard.press("Escape");
        await page.locator("#geo-optimize").click();
        await page.locator("#geo-optimizer").waitFor();
        await audit("行程优化");
        await page.keyboard.press("Escape");
        await page.locator("#geo-timeline").click();
        await page.locator("#geo-trip-timeline").waitFor();
        await audit("行程时间轴");
        await page.keyboard.press("Escape");
        await page.locator("#geo-compare-matrix summary").click();
        await audit("沿途简报选区");
      } else if (path === "/discover") {
        await page.getByRole("button", { name: "仅查本机目录" }).click();
        await page.locator("#discover-query-input").fill("地图引擎");
        await page.locator("#discover-submit-btn").click();
        await page.getByRole("button", { name: /加入对比 Leaflet/ }).click();
        await page.getByRole("button", { name: /加入对比 OpenLayers/ }).click();
        await audit("本机目录");
        await page.getByRole("button", { name: "查看对比" }).click();
        await page.locator("#discover-compare").waitFor();
        await audit("资源对比");
      } else if (path === "/console") {
        await page.locator("#new-task").click();
        await page.locator("#task-box").waitFor();
        await audit("任务编辑");
        await page
          .locator("#task-box")
          .getByLabel("项目", { exact: true })
          .fill("EMIMAP");
        await page.getByLabel("任务名称").fill("检查移动端");
        await page.getByLabel("截止日期（可选）").fill("2027-01-01");
        await page.getByRole("button", { name: "保存任务" }).click();
        await page
          .getByRole("button", { name: "导出日历", exact: true })
          .click();
        await audit("日历预览");
      } else if (path === "/wanjiqi") {
        await page.getByRole("button", { name: "设备直传" }).click();
        await page.getByRole("heading", { name: "设备直传" }).waitFor();
        await audit("设备直传");
      } else if (path === "/windows-bench") {
        await page.locator(".bench-repeat summary").click();
        await page.getByRole("button", { name: "开始复测" }).click();
        await page
          .locator(".bench-repeat")
          .getByText(/复测完成/)
          .waitFor();
        await page.getByLabel("筛选测试项目").selectOption("cpu");
        await audit("跑分趋势");
      }
    }
    console.log(width, theme, "检查完成，累计", states, "个页面状态");
  } finally {
    await context.close();
  }
}
try {
  for (const width of widths)
    for (const theme of ["light", "dark"]) await inspect(width, theme);
  console.log(
    "axe-core",
    axe.version,
    "检查",
    states,
    "个状态，自动检测到",
    violations,
    "项问题",
  );
  console.log(
    "仍需人工核对的规则",
    Array.from(review).sort().join("、") || "无",
  );
  if (violations) process.exitCode = 1;
} finally {
  await browser.close();
}
