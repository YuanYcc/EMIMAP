import { test, expect } from "@playwright/test";

test("个人模型授权前零发送，配置逐项预览，普通跑分不上榜", async ({ page }) => {
  const sent: Record<string, unknown>[] = [];
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/bench/"))
      posts.push(new URL(r.url()).pathname);
  });
  await page.route("**/api/bench/interpret", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        ok: true,
        data: {
          via: "personal",
          content: "本响应仅为前端测试样本",
          model: "local-fixture",
        },
      },
    });
  });
  await page.goto("/windows-bench");
  await page.getByRole("button", { name: "详细配置" }).click();
  await expect(page.locator(".device-details")).toBeVisible();
  await page.getByRole("button", { name: "刷新采样" }).click();
  await expect(page.locator(".device-summary")).toContainText("帧/秒");
  await page.getByRole("button", { name: "测试CPU 单线程" }).click();
  await expect(page.locator("[data-bench-result=cpu]")).toContainText("次/秒");
  await page.locator("#ask-hardware").click();
  await expect(page.getByRole("button", { name: "确认发送" })).toBeDisabled();
  await page.getByRole("button", { name: "模型设置" }).click();
  await page.locator("#input-openai-key").fill("fixture-bench-test-only");
  await page.locator("#ai-drawer-close").click();
  await page.locator("#ask-hardware").click();
  await page
    .locator("#hardware-ai")
    .getByRole("checkbox", { name: /系统版本/ })
    .uncheck();
  expect(posts).toEqual([]);
  await page.getByRole("button", { name: "确认发送" }).click();
  await expect(page.locator(".bench-reply")).toHaveText(
    "本响应仅为前端测试样本",
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]?.hardware).not.toHaveProperty("os");
  expect(sent[0]?.hardware).not.toHaveProperty("renderer");
  expect(sent[0]?.hardware).toHaveProperty("cpuRate");
  expect(sent[0]?.apiKey).toBe("fixture-bench-test-only");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "fixture-bench-test-only",
  );
  await page.getByRole("button", { name: "完成", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出测试记录" }).click();
  expect((await downloading).suggestedFilename()).toBe("EMIMAP-results.json");
  await page.getByRole("button", { name: "清空测试记录" }).click();
  await page.getByRole("button", { name: "确认清空" }).click();
  await page.reload();
  await expect(page.locator("[data-bench-result=cpu]")).toHaveText("等待测试");
  expect(posts).toEqual(["/api/bench/interpret"]);
});

test("取消测试不产生数据，挑战过期或被他人使用会拒绝发布", async ({
  page,
  browser,
}) => {
  // 保证停止动作发生在首轮完成前，慢速触屏上也不依赖固定的点击时间。
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/bench/worker.mjs", async (route) => {
    await gate;
    await route.continue().catch(() => {});
  });
  try {
    await page.goto("/windows-bench");
    const loading = page.waitForRequest("**/bench/worker.mjs");
    await page.getByRole("button", { name: "开始全部测试" }).click();
    await loading;
    await page.getByRole("button", { name: "停止测试" }).click();
    await expect(page.getByText(/测试已停止/)).toBeVisible();
    await expect(page.locator(".bench-history label")).toHaveCount(0);
  } finally {
    release();
    await page.unroute("**/bench/worker.mjs");
  }
  const issued = await page.request.post("/api/bench/challenge");
  const row = {
    id: (await issued.json()).id,
    durationMs: 14,
    logicalCores: 8,
    proof: 153,
  };
  const foreign = await browser.newContext();
  expect(
    (
      await foreign.request.post("/api/bench/leaderboard", { data: row })
    ).status(),
  ).toBe(422);
  expect(
    (
      await page.request.post("/api/bench/leaderboard", {
        data: { ...row, serial: "extra" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (await page.request.post("/api/bench/leaderboard", { data: row })).status(),
  ).toBe(422);
  await foreign.close();
});
