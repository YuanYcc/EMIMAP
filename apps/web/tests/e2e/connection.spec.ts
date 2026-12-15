import { test, expect } from "@playwright/test";

test("连接助手在有线与无线场景切换时重置步骤，不自动获取设备", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "usb", {
      value: {
        requestDevice: async () => {
          sessionStorage.setItem("picker", "yes");
          return { productName: "测试夹具", serialNumber: "PRIVATE-SERIAL" };
        },
      },
    });
  });
  await page.goto("/wanjiqi");
  await expect(page.getByText("选择文件传输模式")).toBeVisible();
  expect(
    await page.evaluate(() => sessionStorage.getItem("picker")),
  ).toBeNull();
  if (test.info().project.name.startsWith("desktop")) {
    await page.getByRole("button", { name: "选择 USB 设备" }).click();
    await expect(page.getByText("本次选择 · 测试夹具")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("PRIVATE-SERIAL");
  }
  await page.getByLabel("确认数据线和接口").check({ force: true });
  await expect(page.getByText(/1 \/ 4 已检查/)).toBeVisible();
  await page.getByRole("button", { name: "iPhone / iPad" }).click();
  await page.getByRole("button", { name: "投屏", exact: true }).click();
  await page.getByLabel("3 · 当前现象").selectOption("missing");
  await expect(page.getByText("检查可见范围")).toBeVisible();
  await expect(page.getByText("0 / 4 已检查")).toBeVisible();
  await expect(page.getByText("选择 USB 设备")).toHaveCount(0);
  await expect(page.getByText("本次选择 · 测试夹具")).toHaveCount(0);
  const file = page.waitForEvent("download");
  await page.getByText("导出检查清单").click();
  expect((await file).suggestedFilename()).toBe("EMIMAP-link.txt");
});
