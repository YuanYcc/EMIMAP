import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("看板只存本机，支持移动、交接与选择性恢复", async ({
  page,
  request,
  browser,
}) => {
  await page.goto("/console");
  await page.locator("#new-task").click();
  const box = page.locator("#task-box");
  await box.getByLabel("项目", { exact: true }).fill("EMIMAP");
  await box.getByLabel("任务名称").fill("检查数据时效");
  await box.getByLabel("备注").fill("核对上次成功时间");
  await box.getByText("保存任务").click();
  const title = page.getByRole("button", { name: "检查数据时效", exact: true });
  await expect(title).toBeVisible();
  await page.getByLabel("任务状态 检查数据时效").selectOption("done");
  await page.reload();
  await expect(page.locator("[data-column=done] .task-title")).toHaveText(
    "检查数据时效",
  );
  await expect(page.getByText("1 / 1 已完成")).toBeVisible();
  await page.getByRole("button", { name: "交接摘要" }).click();
  await expect(page.getByLabel("交接文本")).toHaveValue(
    /已完成[\s\S]*EMIMAP[\s\S]*核对上次成功时间/,
  );
  await page.locator("#task-summary").getByText("关闭").click();
  const backup = page.waitForEvent("download");
  await page.getByRole("button", { name: "备份全部任务" }).click();
  const json = await readFile(await (await backup).path());
  expect(JSON.parse(json.toString())).toHaveLength(1);
  await title.click();
  await box.getByLabel("删除任务").click();
  await box.getByText("确认删除").click();
  await expect(title).toHaveCount(0);
  await page
    .locator(".task-tools input[type=file]")
    .setInputFiles({
      name: "tasks.json",
      mimeType: "application/json",
      buffer: json,
    });
  await expect(page.getByText(/将新增 1 个任务/)).toBeVisible();
  await page.getByRole("button", { name: "合并", exact: true }).click();
  await expect(title).toBeVisible();
  const other = await browser.newPage();
  await other.goto("/console");
  await expect(other.locator("#new-task")).toBeEnabled();
  await expect(other.locator(".task-title")).toHaveCount(0);
  await other.close();
  await page.locator("#console-orbit").click();
  await expect(page.getByText("OrbitRun 连接需要管理员权限")).toBeVisible();
  expect((await request.get("/api/admin/console")).status()).toBe(403);
  for (const route of ["news", "console"])
    expect(
      (
        await request.post("/api/admin/" + route, {
          headers: {
            "x-emimap-action": route === "news" ? "refresh" : "reserve",
          },
          data: {},
        })
      ).status(),
    ).toBe(403);
});
