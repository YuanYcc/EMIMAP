import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function upload(page: Page, raw: string, html = true) {
  const name = html ? "bookmarks.html" : "sites.json";
  await expect(page.locator("#hub-import-btn")).toBeEnabled();
  await page.locator(".hub input[type=file]").setInputFiles({
    name,
    mimeType: html ? "text/html" : "application/json",
    buffer: Buffer.from(raw),
  });
}
const html =
  "<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>资料夹</H3><DL><p>" +
  '<DT><A HREF="https://atlas.example/test?x=1&amp;y=2" ICON="https://hidden.example/icon">A &amp; B &lt;img&gt;</A>' +
  '<DT><a href="https://atlas.example/test?x=1&amp;y=2">另一本</a>' +
  '<DT><a href="https://ignore.example/">不提交</a>' +
  '<DT><a href="https://hidden.example/?token=private">凭据</a>' +
  '<DT><a href="file:///private">私有文件</a>' +
  '<img src="https://hidden.example/cover"><script src="https://hidden.example/js"></script></DL><p></DL>';

test("浏览器书签只在本机解析，取消不上传，导入和导出都排除未勾选项", async ({
  page,
}) => {
  const external: string[] = [];
  await page.route("https://*.example/**", (r) => {
    external.push(r.request().url());
    return r.abort();
  });
  const bodies: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/hub/export"))
      bodies.push(r.postData() || "");
  });
  await page.goto("/hub");
  const dialog = page.locator("#hub-confirm");
  await upload(page, html);
  await expect(dialog).toContainText("识别 2 项");
  await expect(dialog).toContainText("文件内重复 1 项");
  await expect(dialog).toContainText("跳过 2 个");
  await expect(dialog).toContainText("资料夹");
  await expect(dialog.locator("img,script")).toHaveCount(0);
  const confirm = dialog.getByRole("button", { name: "确认导入" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toHaveCount(0);
  expect(bodies).toEqual([]);
  await upload(page, html);
  await dialog.getByLabel("搜索待导入书签").fill("资料夹 atlas");
  await dialog.getByRole("button", { name: "只选匹配的 1 项" }).click();
  await dialog.getByLabel("同时收藏所选书签").check();
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#hub-banner-notice")).toContainText(
    "恢复 1 个收藏",
  );
  expect(external).toEqual([]);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).not.toMatch(
    /private|hidden\.example|ignore\.example|不提交|<script/,
  );
  const saved = JSON.parse(bodies[0]!);
  expect(saved.sites[0].tags).toEqual(["资料夹"]);
  expect(saved.favoriteUrls).toEqual(["https://atlas.example/test?x=1&y=2"]);
  await page.locator("#hub-search-input").fill("资料夹 test?x");
  await expect(page.locator(".directory-card")).toHaveCount(1);
  await expect(page.locator("#hub-sites-grid")).toContainText("A & B <img>");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  const downloading = page.waitForEvent("download");
  await page.locator("#hub-export-html").click();
  const file = await downloading;
  const exported = await readFile(await file.path(), "utf8");
  expect(exported).toContain("NETSCAPE-Bookmark-file-1");
  expect(exported).toContain("A &amp; B &lt;img&gt;");
  expect(exported).not.toMatch(/<img|ignore\.example|<script|token=/);
  await upload(page, exported);
  await expect(dialog).toContainText("已有");
});

test("大备份分批确认、限流保留进度，网址目录按页显示且可以全量检索", async ({
  page,
}) => {
  const rows = Array.from({ length: 103 }, (_, i) => ({
    name: "参考 " + i,
    url: "https://example.org/docs/" + i,
    description: "备份验证",
    category: "dev",
    tags: ["资料"],
  }));
  const input = JSON.stringify({
    version: 2,
    sites: rows,
    favoriteUrls: rows.slice(-2).map((row) => row.url),
  });
  const batches: number[] = [];
  await page.route("**/api/hub/export", async (r) => {
    if (r.request().method() !== "POST") return r.continue();
    batches.push(r.request().postDataJSON().sites.length);
    if (batches.length === 2)
      return r.fulfill({
        status: 429,
        headers: { "Retry-After": "3" },
        json: { ok: false, error: { message: "请稍后导入下一批" } },
      });
    return r.continue();
  });
  await page.goto("/hub");
  await upload(page, input, false);
  const dialog = page.locator("#hub-confirm");
  const confirm = dialog.getByRole("button", { name: "确认导入" });
  await expect(dialog.locator(".hub-preview label")).toHaveCount(20);
  await dialog.getByRole("button", { name: "下一页" }).click();
  await expect(dialog.locator(".hub-preview label").first()).toContainText(
    "参考 20",
  );
  await dialog.getByRole("button", { name: "只选前 100 项" }).click();
  await confirm.click();
  await expect(dialog).toContainText("还剩 3 项");
  await dialog.getByRole("button", { name: "只选匹配的 3 项" }).click();
  await confirm.click();
  await expect(dialog.getByRole("alert")).toContainText("稍后导入");
  await expect(dialog.getByRole("timer")).toHaveText("3");
  await expect(confirm).toBeDisabled();
  await expect(dialog).toContainText("已选 3");
  await expect(dialog.getByRole("timer")).toHaveText(/^[12]$/);
  await expect(confirm).toBeEnabled();
  await expect(dialog).toContainText("等待结束");
  expect(batches).toEqual([100, 3]);
  await confirm.click();
  await expect(page.locator("#hub-banner-notice")).toContainText(
    "恢复 2 个收藏",
  );
  await expect(page.locator("#hub-sites-grid article")).toHaveCount(24);
  await page
    .locator("#hub-page-top")
    .getByRole("button", { name: "下一页" })
    .click();
  await expect(page.locator("#hub-page-top")).toContainText("2 /");
  await page.locator("#hub-search-input").fill("参考 102");
  await expect(page.locator("#hub-sites-grid article")).toHaveCount(1);
  await expect(page.locator("#hub-sites-grid")).toContainText("参考 102");
  expect(batches).toEqual([100, 3, 3]);
  const downloading = page.waitForEvent("download");
  await page.locator("#hub-export-btn").click();
  const result = JSON.parse(
    await readFile(await (await downloading).path(), "utf8"),
  );
  expect(result.sites).toHaveLength(103);
  expect(result.favoriteUrls).toHaveLength(2);
});
