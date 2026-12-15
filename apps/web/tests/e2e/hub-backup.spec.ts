import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("网址备份可在新工作区预览、取消、合并和恢复收藏", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/hub");
  const entry = {
    name: "参考文档",
    url: "https://example.org/Books",
    category: "dev",
    description: "仅用于隔离测试",
    tags: ["测试"],
  };
  const created = await page.request.post("/api/hub/sites", { data: entry });
  expect(created.status()).toBe(201);
  const id = (await created.json()).data.id;
  await page.reload();
  const favorite = page.getByRole("button", {
    name: "收藏 参考文档",
    exact: true,
  });
  await favorite.click();
  await expect(
    page.getByRole("button", { name: "取消收藏 参考文档", exact: true }),
  ).toBeEnabled();
  await page.locator("[data-site-slug=steam] button[aria-pressed]").click();
  const downloading = page.waitForEvent("download");
  await page.locator("#hub-export-btn").click();
  const bundle = await readFile(await (await downloading).path());
  const archive = JSON.parse(bundle.toString());
  expect(archive.favoriteUrls).toHaveLength(2);
  expect(archive.sites).toEqual([entry]);
  const other = await browser.newContext({
    baseURL,
    viewport: page.viewportSize(),
    userAgent: await page.evaluate(() => navigator.userAgent),
  });
  try {
    const second = await other.newPage();
    await second.goto("/hub");
    await expect(second.locator("#hub-sites-grid")).not.toContainText(
      entry.name,
    );
    expect((await second.request.delete("/api/hub/sites/" + id)).status()).toBe(
      404,
    );
    const upload = async () => {
      await second
        .locator("input[type=file]")
        .setInputFiles({
          name: "test.json",
          mimeType: "application/json",
          buffer: bundle,
        });
      await expect(second.locator("#hub-confirm")).toContainText("example.org");
    };
    await upload();
    await second.keyboard.press("Escape");
    await expect(second.locator("#hub-sites-grid")).not.toContainText(
      entry.name,
    );
    await upload();
    await second.getByRole("button", { name: "确认导入" }).click();
    await expect(second.locator("#hub-banner-notice")).toContainText(
      "恢复 2 个收藏",
    );
    await second.locator("#hub-filter-favorites").click();
    await expect(second.locator("#hub-sites-grid article")).toHaveCount(2);
    await upload();
    await second.getByRole("button", { name: "确认导入" }).click();
    await expect(second.locator("#hub-banner-notice")).toContainText("跳过 1");
    await second.getByRole("button", { name: "删除 参考文档" }).click();
    await second.getByRole("button", { name: "确认删除" }).click();
    await expect(second.locator("#hub-sites-grid")).not.toContainText(
      entry.name,
    );
    await page.reload();
    await expect(page.locator("#hub-sites-grid")).toContainText(entry.name);
  } finally {
    await other.close();
  }
});
