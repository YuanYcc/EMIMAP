import { test, expect, type Page } from "@playwright/test";

async function drawer(page: Page) {
  await page.locator(".application[data-ready=true]").waitFor();
  await page.locator("#header-ai-trigger").click();
  await expect(page.locator("#ai-settings-drawer")).toBeVisible();
}

test("设备存储满仍能更改和删除标签页凭据，刷新后不会复活旧值", async ({
  page,
}) => {
  const apiCalls: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") apiCalls.push(r.url());
  });
  await page.goto("/");
  await drawer(page);
  const secret = page.locator("#input-openai-key");
  const base = page.locator("#input-openai-base");
  const clear = page.getByRole("button", { name: "清除个人密钥" });
  await secret.fill("fixture-A");
  await base.fill("https://a.example/v1");
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("omnikit.ai.settings")),
    )
    .toContain("fixture-A");
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === window.localStorage)
        throw new DOMException("Full", "QuotaExceededError");
      original.call(this, key, value);
    };
  });
  await page.getByLabel(/液态玻璃/).click();
  await secret.fill("fixture-B");
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("omnikit.ai.settings")),
    )
    .toContain("fixture-B");
  await expect(page.locator("#settings-storage-warning")).toContainText(
    "设备偏好",
  );
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(
    /fixture|a\.example/,
  );
  await clear.click();
  await expect(secret).toHaveValue("");
  await expect(base).toHaveValue("");
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("omnikit.ai.settings")),
    )
    .toBeNull();
  await page.reload();
  await drawer(page);
  await expect(secret).toHaveValue("");
  await expect(base).toHaveValue("");
  expect(apiCalls).toEqual([]);
});

test("标签页存储不可写时丢弃过期凭据，保留内存编辑并说明刷新影响", async ({
  page,
}) => {
  await page.goto("/");
  await drawer(page);
  const secret = page.locator("#input-openai-key");
  await secret.fill("fixture-old");
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("omnikit.ai.settings")),
    )
    .toContain("fixture-old");
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === window.sessionStorage)
        throw new DOMException("Full", "QuotaExceededError");
      original.call(this, key, value);
    };
  });
  await secret.fill("fixture-new");
  await expect(page.locator("#settings-storage-warning")).toContainText("刷新");
  await expect(secret).toHaveValue("fixture-new");
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("omnikit.ai.settings")),
    )
    .toBeNull();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "fixture-",
  );
  await page.reload();
  await drawer(page);
  await expect(secret).toHaveValue("");
});

test("浏览器禁止存储时设置仍能使用，提示无法确认持久化清理", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const denied = () => {
      throw new DOMException("Disabled", "SecurityError");
    };
    Object.defineProperty(window, "localStorage", { get: denied });
    Object.defineProperty(window, "sessionStorage", { get: denied });
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await drawer(page);
  await expect(page.locator("#settings-storage-warning")).toContainText(
    "无法确认",
  );
  const secret = page.locator("#input-openai-key");
  await secret.fill("fixture-memory");
  await expect(secret).toHaveValue("fixture-memory");
  await page.getByRole("button", { name: "清除个人密钥" }).click();
  await expect(secret).toHaveValue("");
  await expect(page.getByText(/本标签页的模型及搜索密钥已清除/)).toHaveCount(0);
  await page.locator("#ai-drawer-close").click();
  await page.locator("#header-theme-toggle").click();
  await drawer(page);
  await expect(secret).toHaveValue("");
  expect(errors).toEqual([]);
});
