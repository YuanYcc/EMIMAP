import { test, expect } from "@playwright/test";

test("下载入口按平台排序，仅显示有本地校验记录的文件", async ({ page }) => {
  const mobile = test.info().project.name.startsWith("mobile");
  await page.goto("/");
  await expect(page.locator("#header-download")).toBeVisible();
  await page.locator("#header-download").click();
  await expect(page).toHaveURL(/\/downloads$/);
  await expect(page.locator(".client-card").first()).toHaveAttribute(
    "data-target",
    mobile ? "android" : "windows",
  );
  await expect(page.locator(".client-card")).toHaveCount(2);
  if (mobile) await expect(page.getByText(/基米大师/)).toHaveCount(0);
  for (const platform of ["android", "windows"]) {
    const card = page.locator('[data-target="' + platform + '"]');
    const link = card.locator("#download-" + platform);
    if (await link.count()) {
      const href = await link.getAttribute("href");
      const head = await page.request.head(href!);
      expect(head.status()).toBe(200);
      expect(Number(head.headers()["content-length"])).toBeGreaterThan(2048);
      await expect(card.locator(".client-check code")).toHaveText(
        /^[a-f0-9]{64}$/,
      );
    } else {
      await expect(card).toContainText("尚未提供可校验");
    }
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("Android 内嵌网页不会开放电脑入口，可以在应用内导出文本", async ({
  browser,
  baseURL,
}) => {
  const ctx = await browser.newContext({
    baseURL,
    viewport: { width: 360, height: 640 },
    userAgent: "Mozilla/5.0 (Linux; Android 15) Mobile EMIMAPAndroid/0.4",
  });
  try {
    const page = await ctx.newPage();
    await page.goto("/jimi-master");
    await expect(page).toHaveURL(/\/andmore$/);
    await expect(page.locator("body")).not.toContainText("基米大师");
    await page.getByRole("button", { name: "测试CPU 单线程" }).click();
    await expect(page.locator("[data-bench-result=cpu]")).toContainText(
      "次/秒",
    );
    await page.getByRole("button", { name: "导出测试记录" }).click();
    const box = page.getByRole("dialog", { name: "导出文本" });
    await expect(box).toBeVisible();
    await expect(box).toContainText("EMIMAP-results.json");
    await expect(box.getByRole("link", { name: "保存为文件" })).toHaveCount(0);
    const result = await box.getByLabel("导出内容").inputValue();
    expect(JSON.parse(result)).toBeTruthy();
    await box.getByRole("button", { name: "关闭" }).click();
    await expect(box).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("Android 文件选择器按需读取 UTF-8 分段，外发地址只含弹窗编号", async ({
  browser,
  baseURL,
}) => {
  const ctx = await browser.newContext({
    baseURL,
    viewport: { width: 320, height: 700 },
    userAgent:
      "Mozilla/5.0 (Linux; Android 16) Mobile EMIMAPAndroid/0.5 EMIMAPFile/1",
  });
  try {
    const page = await ctx.newPage();
    await page.goto("/hub");
    await page.locator('[data-site-slug="steam"] button[aria-pressed]').click();
    await expect(page.locator("#hub-export-btn")).toBeEnabled();
    const prefix = JSON.stringify({ name: "" }, null, 2).indexOf('""') + 1;
    const packet = {
      name: "a".repeat(32767 - prefix) + "🌐" + "资料手册".repeat(24000),
    };
    await page.route("**/api/hub/export", (r) =>
      r.fulfill({ json: { ok: true, data: packet } }),
    );
    await page.locator("#hub-export-btn").click();
    const box = page.getByRole("dialog", { name: "导出文本" });
    const url = await box
      .getByRole("link", { name: "保存为文件" })
      .getAttribute("href");
    expect(url).toMatch(/^emimap-export:\/\/save\/[a-f0-9]{32}$/);
    const report = await box.evaluate((element) => {
      const dialog = element as HTMLDialogElement & {
        readExport: (
          i: number,
          size: number,
        ) => string | [string, number, number];
      };
      const [filename, length, bytes] = dialog.readExport(-1, 32768) as [
        string,
        number,
        number,
      ];
      const text = element.querySelector("textarea")!.value;
      let built = "";
      const sizes: number[] = [];
      while (built.length < length) {
        const chunk = dialog.readExport(built.length, 32768) as string;
        if (!chunk) throw new Error("truncated");
        sizes.push(chunk.length);
        built += chunk;
      }
      return {
        id: dialog.dataset.emimapExport,
        filename,
        success: built === text && new Blob([text]).size === bytes,
        parts: sizes.length,
        first: sizes[0],
      };
    });
    expect(url).toBe("emimap-export://save/" + report.id);
    expect(report.filename).toMatch(/^EMIMAP-sites-.*\.json$/);
    expect(report.success).toBe(true);
    expect(report.first).toBe(32767);
    expect(report.parts).toBeGreaterThan(3);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await box.getByRole("button", { name: "关闭" }).click();
    await expect(page.locator("dialog[data-emimap-export]")).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});
