import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

test("浏览器跑分、历史对比、延迟及一次性挑战", async ({ page }) => {
  const mobile = test.info().project.name.startsWith("mobile");
  await page.goto("/windows-bench");
  await expect(page).toHaveURL(mobile ? /\/andmore$/ : /\/windows-bench$/);
  await expect(
    page.getByRole("heading", {
      name: mobile ? "手机检测与跑分" : "电脑检测与跑分",
    }),
  ).toBeVisible();
  if (mobile)
    await expect(
      page.locator("a[href='/jimi-master'],a[href='/windows-bench']"),
    ).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth + 2));
  const scores = page.locator('[data-bench-result="cpu"]');
  await expect(scores).toContainText("等待测试");
  await page.getByRole("button", { name: "测试CPU 单线程" }).click();
  await expect(scores).toContainText("M 次/秒");
  await page.reload();
  await expect(scores).toContainText("M 次/秒");
  await page.getByRole("button", { name: "测量节点延迟" }).click();
  await expect(
    page.locator('section[aria-labelledby="network-title"]'),
  ).toContainText(/\d\s*ms/);

  await page.getByRole("button", { name: "运行榜单测试" }).click();
  await expect(
    page.getByRole("button", { name: "发布本次成绩" }),
  ).toBeVisible();
  const posting = page.waitForRequest(
    (request) =>
      request.url().endsWith("/api/bench/leaderboard") &&
      request.method() === "POST",
  );
  await page.getByRole("button", { name: "发布本次成绩" }).click();
  const run = await posting;
  expect((await run.response())?.status()).toBe(201);
  await expect(page.getByRole("list", { name: "CPU 成绩排名" })).toContainText(
    "M 次/秒",
  );
  const replay = await page.request.post("/api/bench/leaderboard", {
    data: run.postDataJSON(),
  });
  // The server consumes a challenge before saving the first score.
  // A repeat submission is rejected before the database conflict check.
  expect(replay.status()).toBe(422);
  expect((await replay.json()).error).toContain("挑战无效或已过期");

  await page.locator(".bench-history input[type=checkbox]").nth(0).check();
  await page.locator(".bench-history input[type=checkbox]").nth(1).check();
  await expect(
    page.locator('section[aria-labelledby="history-title"] [role="status"]'),
  ).toContainText("%");
});

test("电脑端基米大师下载校验，手机端只显示手机检测", async ({ page }) => {
  await page.goto("/jimi-master");
  if (test.info().project.name.startsWith("mobile")) {
    await expect(page).toHaveURL(/\/andmore$/);
    await expect(
      page.getByRole("heading", { name: "手机检测与跑分" }),
    ).toBeVisible();
    await expect(page.getByText("基米大师", { exact: true })).toHaveCount(0);
    return;
  }
  await expect(
    page.getByRole("heading", { name: "基米大师", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "设备概览" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("tab", { name: "性能测试" }).click();
  const shot = page.getByRole("tabpanel");
  await expect(shot.getByRole("img")).toHaveAttribute(
    "src",
    "/jimi/jimi-performance.png",
  );
  await page.getByRole("tab", { name: "性能测试" }).press("ArrowDown");
  await expect(shot.getByRole("img")).toHaveAttribute(
    "src",
    "/jimi/jimi-ai.png",
  );
  const zoom = page.getByRole("button", { name: "放大截图", exact: true });
  await zoom.click();
  const gallery = page.getByRole("dialog", { name: /运行截图/ });
  await expect(gallery).toBeVisible();
  await gallery.getByRole("button", { name: "下一张" }).click();
  await expect(gallery.getByRole("img")).toHaveAttribute(
    "src",
    "/jimi/jimi-network.png",
  );
  await expect
    .poll(() =>
      gallery
        .locator("img")
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(1170);
  await page.keyboard.press("Escape");
  await expect(gallery).toHaveCount(0);
  await expect(zoom).toBeFocused();
  const link = page.getByRole("link", { name: "下载 ZIP" });
  const response = await page.request.get((await link.getAttribute("href"))!);
  expect(response.status()).toBe(200);
  const packageBytes = await response.body();
  expect(packageBytes.subarray(0, 4).toString("hex")).toBe("504b0304");
  await expect(page.locator("code")).toContainText(
    createHash("sha256").update(packageBytes).digest("hex"),
  );
});
