import { devices, expect, test, type Page } from "@playwright/test";
import { createLoopbackHttps } from "../loopback-https.mjs";
import type { Integration, OrbitReading } from "@/lib/console/model";

function snapshot(now: number) {
  const iso = (minutes: number) =>
    new Date(now + minutes * 60000).toISOString();
  const sample = (remaining: number, reset: number): OrbitReading => ({
    state: "known",
    fresh: true,
    remaining,
    updated: iso(-1),
    reset: iso(reset),
  });
  const none: OrbitReading = { state: "not_applicable", fresh: false };
  const tool = (
    name: string,
    five_hour: OrbitReading,
    seven_day?: OrbitReading,
  ) => ({
    name,
    status: "live" as const,
    verdict: "unknown" as const,
    samples: 2,
    windows: { five_hour, seven_day },
  });
  const orbit: Integration = {
    state: "ready",
    checkedAt: iso(0),
    latencyMs: 3,
    quotaState: "ready",
    agentState: "ready",
    queue: {
      state: "ready",
      writable: false,
      idempotent: false,
      jobs: [],
      total: 0,
    },
    agents: [
      tool("Codex CLI", sample(64, 60), sample(20, 900)),
      tool("Claude Code", sample(9.2, 30), sample(74, 1600)),
      tool("Gemini CLI", sample(51, 100)),
      { ...tool("无订阅工具", none, none), status: "not_detected", samples: 0 },
    ],
  };
  return {
    service: { timestamp: iso(0), database: { ok: true, latencyMs: 1 } },
    process: { residentMiB: 40, cpuPercent: 0 },
    orbit,
  };
}

test("OrbitRun 只读额度筛选、重置定位、试算和离线过期", async ({
  page,
  browser,
  browserName,
  isMobile,
  baseURL,
}) => {
  const password = process.env.ADMIN_PASSWORD;
  test.skip(!password, "请对隔离测试服务设置临时 ADMIN_PASSWORD");
  // WebKit requires HTTPS even on loopback for the Secure admin cookie.
  if (
    browserName === "webkit" &&
    baseURL &&
    /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(baseURL)
  ) {
    const tls = await createLoopbackHttps(baseURL);
    try {
      const ctx = await tls.newContext(
        browser,
        isMobile ? devices["iPhone 13"] : {},
      );
      try {
        await checkView(await ctx.newPage(), password!);
      } finally {
        await ctx.close();
      }
    } finally {
      await tls.close();
    }
  } else await checkView(page, password!);
});

async function checkView(page: Page, password: string) {
  const requests: string[] = [];
  let status = 200;
  const now = Date.now();
  const data = snapshot(now);
  await page.route("**/api/admin/console**", async (route) => {
    requests.push(route.request().method());
    await route.fulfill({
      status,
      json: status === 200 ? { ok: true, data } : { ok: false },
    });
  });
  await page.goto("/login");
  await page.getByLabel("账号", { exact: true }).fill("Admin");
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/console?tab=orbit");
  const refresh = page.getByRole("button", { name: "刷新服务状态" });
  const filters = page.getByRole("region", { name: "按额度筛选" });
  const agenda = page.getByRole("region", { name: "即将重置" });
  const entries = agenda.getByRole("listitem");
  const tools = page.locator(".orbit-agents > li");
  const codex = tools.filter({ hasText: "Codex CLI" });
  await expect(filters).toBeVisible();
  await page.getByLabel("30 秒自动刷新").uncheck();
  await expect(refresh).toBeEnabled();
  await expect(page.locator("#orbit-queue")).toContainText("只读连接");
  await expect(page.getByRole("button", { name: "手动预约" })).toHaveCount(0);
  const before = requests.length;
  await expect(entries).toHaveCount(3);
  await agenda.getByRole("button", { name: /展开全部/ }).click();
  await expect(entries).toHaveCount(4);
  await expect(entries.first()).toContainText("Claude Code");
  await expect(filters.getByRole("button", { name: /数据不足/ })).toContainText(
    "1",
  );
  await filters.getByRole("button", { name: "仅已检测" }).click();
  await expect(tools).toHaveCount(3);
  await agenda.getByLabel("重置时间范围").selectOption("168");
  await expect(entries).toHaveCount(5);
  await agenda.getByLabel("重置时间范围").selectOption("6");
  await expect(entries).toHaveCount(3);
  await filters.getByRole("button", { name: /额度达标/ }).click();
  await expect(tools).toHaveCount(1);
  await expect(entries).toHaveCount(1);
  await entries.getByRole("button").click();
  await expect(codex.getByRole("region", { name: "5 小时" })).toBeFocused();
  await codex.getByText("额度试算").click();
  await codex.getByLabel("5 小时消耗").fill("4");
  await codex.getByLabel("7 天消耗").fill("10");
  await expect(codex.getByRole("status")).toContainText("余额均足够");
  await filters.getByRole("slider").press("ArrowRight");
  await expect(tools).toHaveCount(0);
  await expect(agenda).toContainText("没有匹配的工具");
  await filters.getByRole("button", { name: "重置筛选" }).click();
  await expect(codex.getByLabel("5 小时消耗")).toHaveValue("4");
  await expect(codex.getByRole("status")).toContainText("余额均足够");
  await filters.getByRole("searchbox").fill("gemini");
  await expect(tools).toHaveCount(1);
  await expect(tools).toContainText("数据不足");
  await expect(entries).toHaveCount(1);
  await filters.getByRole("searchbox").clear();
  expect(requests).toHaveLength(before);

  status = 503;
  await page.clock.setFixedTime(new Date(now + 16 * 60000));
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(page.locator(".ops > [role=alert]")).toContainText("保留上次");
  await expect(agenda).toContainText("没有可确认的重置");
  await expect(codex).toContainText("历史样本");
  await expect(codex.getByRole("status")).toContainText("暂时无法判断");
  await expect(codex.getByLabel("5 小时消耗")).toBeDisabled();
  status = 403;
  await refresh.click();
  await expect(filters).toHaveCount(0);
  await expect(agenda).toHaveCount(0);
  await expect(tools).toHaveCount(0);
  expect(requests.every((method) => method === "GET")).toBe(true);
}
