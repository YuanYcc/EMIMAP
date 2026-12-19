import { expect, test } from "@playwright/test";

test("指针在脚本就绪前进入侧栏也能展开，键盘焦点停留时不因移开鼠标收起", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 1280, height: 820 },
    hasTouch: false,
  });
  let resume!: () => void;
  const delay = new Promise<void>((resolve) => {
    resume = resolve;
  });
  try {
    await page.route(/\/_next\/static\/.*\.js(?:\?.*)?$/, async (r) => {
      await delay;
      await r.continue().catch(() => {});
    });
    await page.goto("/", { waitUntil: "commit" });
    const bar = page.locator("#global-sidebar");
    await expect(bar).toBeVisible();
    await expect(page.locator(".application")).toHaveAttribute(
      "data-ready",
      "false",
    );
    await expect(bar).toHaveAttribute("data-expanded", "false");
    await page.mouse.move(0, 0);
    await bar.hover();
    expect(await bar.evaluate((b) => b.matches(":hover"))).toBe(true);
    resume();
    await expect(page.locator(".application")).toHaveAttribute(
      "data-ready",
      "true",
    );
    await expect(bar).toHaveAttribute("data-expanded", "true");
    await expect(bar).toHaveCSS("width", "260px");
    await page.mouse.move(720, 380);
    await expect(bar).toHaveAttribute("data-expanded", "false");
    await page.locator(".skip-link").focus();
    await page.keyboard.press("Tab");
    await expect(page.locator("#sidebar-brand-link")).toBeFocused();
    await expect(bar).toHaveAttribute("data-expanded", "true");
    await bar.hover();
    await page.mouse.move(710, 400);
    await expect(page.locator("#sidebar-brand-link")).toBeFocused();
    await expect(bar).toHaveAttribute("data-expanded", "true");
    await page.locator("#header-theme-toggle").focus();
    await expect(bar).toHaveAttribute("data-expanded", "false");
    // A new document under a stationary cursor should not cover controls.
    await bar.hover();
    await expect(bar).toHaveAttribute("data-expanded", "true");
    await page.reload();
    await expect(page.locator(".application")).toHaveAttribute(
      "data-ready",
      "true",
    );
    await expect(bar).toHaveAttribute("data-expanded", "false");
    await page.mouse.move(0, 0);
    await expect(bar).toHaveAttribute("data-expanded", "false");
    await page.mouse.move(22, 208);
    await expect(bar).toHaveAttribute("data-expanded", "true");
  } finally {
    resume();
    await page.close();
  }
});
