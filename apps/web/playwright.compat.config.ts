import { defineConfig, devices } from "@playwright/test";
import chromium from "./playwright.config";

// Firefox / WebKit 使用 Playwright 配套浏览器，不能继承 Chromium 的可执行文件或启动参数。
export default defineConfig({
  ...chromium,
  use: { baseURL: chromium.use?.baseURL, trace: "off" },
  projects: [
    {
      name: "desktop-firefox",
      use: {
        ...devices["Desktop Firefox"],
        viewport: { width: 1366, height: 850 },
      },
    },
    {
      name: "mobile-webkit",
      use: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } },
    },
  ],
  outputDir: "test-results/compat",
});
