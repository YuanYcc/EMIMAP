import { expect, test } from "@playwright/test";

test("相同坐标只显示最高优先级的标记，退出测距后恢复收藏或工程节点", async ({
  page,
}) => {
  await page.goto("/map");
  const point = (name: string) =>
    page.locator(".atlas-dot").filter({ hasText: name });
  const select = async (name: string) => {
    await page.locator('[data-quick-hub="' + name + '"]').click();
    await expect(page.locator("#geo-selected-name")).toContainText(name);
  };
  await select("东京");
  await page.locator("#geo-add-compare-btn").click();
  await expect(page.locator("#geo-compare-matrix")).toContainText(
    "平太阳时按经度估算",
  );
  await expect(point("上海")).toHaveCount(1);
  await expect(point("上海")).toHaveClass(/atlas-compare/);
  await expect(point("东京")).toHaveClass(/atlas-selected/);
  await page.locator("#geo-save-note-input").fill("同时显示收藏和测距");
  await page.locator("#geo-save-place-btn").click();
  await expect(page.locator("#geo-saved-list")).toContainText("东京");
  await select("伦敦");
  await expect(point("东京")).toHaveCount(1);
  await expect(point("东京")).toHaveClass(/atlas-compare/);
  await page.locator("#geo-tab-compare").click();
  await page.getByRole("button", { name: "移出对比 东京" }).click();
  await expect(point("东京")).toHaveClass(/atlas-saved/);
  await expect(point("上海")).toHaveClass(/atlas-city/);
  await page.locator("#geo-tab-saved").click();
  await expect(page.locator("#geo-saved-list")).toContainText(
    "同时显示收藏和测距",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});
