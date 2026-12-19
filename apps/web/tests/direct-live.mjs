// Real WebRTC. Run on a disposable local server with Playwright Chromium
// and Firefox installed and with local UDP available to both processes.
import { chromium, firefox, expect } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const baseURL = process.env.PLAYWRIGHT_BASE_URL;
assert(
  baseURL && /^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL),
  "请设置本地 PLAYWRIGHT_BASE_URL",
);
const shots = process.env.PHASE1_SCREENSHOT_DIR;
if (shots) await mkdir(shots, { recursive: true });
const dir = await mkdtemp(join(tmpdir(), "emimap-direct-"));
const browsers = [];
const show = async (p, id) => {
  if (shots)
    await p.screenshot({ path: join(shots, id + ".png"), caret: "initial" });
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
};
const hash = (data) => createHash("sha256").update(data).digest("hex");
const exact = (page, name) => page.getByRole("button", { name, exact: true });
const click = async (p, name) => exact(p, name).click({ timeout: 10000 });
async function attempt(left, right, size, reverse, decline, label) {
  const pages = [];
  const calls = [],
    errors = [];
  const start = performance.now();
  try {
    for (const b of [left, right]) {
      const mobile = pages.length === 1;
      const page = await b.newPage({
        baseURL,
        viewport: mobile
          ? { width: 320, height: 790 }
          : { width: 1366, height: 892 },
      });
      pages.push(page);
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 100)));
      page.on("request", (r) => {
        if (r.method() !== "GET" || !r.url().startsWith(baseURL)) {
          calls.push({ url: r.url(), data: r.postData() || "" });
        }
      });
      await page.goto("/wanjiqi");
      await page.locator(".application[data-ready=true]").waitFor();
      if (mobile) await page.locator("#header-theme-toggle").click();
      await click(page, "设备直传");
      await expect(exact(page, "加入配对")).toBeDisabled();
    }
    const [host, guest] = pages;
    await show(host, "start");
    await host
      .getByRole("button", { name: reverse ? /接收到这台/ : /从这台发送/ })
      .click();
    const field = host.locator("code").first();
    await field.waitFor({ timeout: 14000 });
    const code = (await field.textContent()).replace(/\s/g, "").toLowerCase();
    assert.equal(code.length, 32);
    await guest
      .getByLabel("加入已有配对")
      .fill(baseURL + "/wanjiqi#pair=" + code);
    await click(guest, "加入配对");
    const [sender, receiver] = reverse ? [guest, host] : [host, guest];
    for (const p of pages)
      await exact(p, "两端一致，确认配对").waitFor({ timeout: 31000 });
    const labels = await Promise.all(
      pages.map((p) =>
        p
          .locator("strong")
          .filter({ hasText: /^[A-F0-9]{4} [A-F0-9]{4}$/ })
          .textContent(),
      ),
    );
    assert.equal(labels[0], labels[1]);
    assert.ok(labels[0]);
    await click(sender, "两端一致，确认配对");
    await expect(exact(sender, "选择文件")).toHaveCount(0);
    await click(receiver, "两端一致，确认配对");
    await expect(exact(sender, "选择文件")).toBeVisible();
    const bytes = randomBytes(size);
    const filename = "项目资料-直传验证.json";
    const since = calls.length;
    await sender
      .locator("input[type=file]")
      .setInputFiles({
        name: filename,
        mimeType: "application/json",
        buffer: bytes,
      });
    await expect(exact(sender, "请求发送")).toBeEnabled();
    await expect(receiver.getByText(filename)).toHaveCount(0);
    await click(sender, "请求发送");
    await expect(exact(receiver, "同意接收")).toBeVisible();
    await expect(receiver.getByText(filename)).toBeVisible();
    await show(receiver, reverse ? "approval-desktop" : "approval-mobile");
    if (decline) {
      await click(receiver, "拒收");
      for (const p of pages) {
        await expect(p.getByText("已拒收", { exact: true })).toBeVisible();
        await expect(exact(p, "保存到本机")).toHaveCount(0);
      }
    } else {
      await click(receiver, "同意接收");
      await expect(exact(receiver, "保存到本机")).toBeVisible({
        timeout: 90000,
      });
      await expect(sender.getByText(/已送达，对方校验通过/)).toBeVisible({
        timeout: 12000,
      });
      await show(receiver, reverse ? "received-desktop" : "received-mobile");
      const [download] = await Promise.all([
        receiver.waitForEvent("download"),
        click(receiver, "保存到本机"),
      ]);
      assert.equal(download.suggestedFilename(), filename);
      const path = join(dir, label);
      await download.saveAs(path);
      assert.equal(hash(await readFile(path)), hash(bytes));
    }
    assert.deepEqual(errors, []);
    for (const { url, data } of calls) {
      assert.equal(url, baseURL + "/api/device/pair");
      assert(
        !data.includes(code) &&
          !data.includes(filename) &&
          !data.includes(hash(bytes)) &&
          !data.includes("a=candidate"),
      );
      assert(data.length <= 24832);
    }
    assert.equal(calls.length, since, "传输文件期间不应有 HTTP 上传");
    console.log(
      label,
      decline ? "refused" : "verified",
      size,
      "bytes",
      calls.length,
      "HTTP setup/cleanup requests",
      Math.round(performance.now() - start),
      "ms",
    );
  } catch (error) {
    for (const p of pages) {
      console.error(
        label,
        "status",
        await p
          .locator("main h2, [role=alert]")
          .allTextContents()
          .catch(() => []),
      );
    }
    throw error;
  } finally {
    await Promise.all(pages.map((p) => p.close()));
  }
}
try {
  const cr = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  browsers.push(cr);
  const ff = await firefox.launch();
  browsers.push(ff);
  await attempt(cr, cr, 65537, false, false, "chromium");
  await attempt(cr, ff, 271, true, true, "refusal");
  await attempt(ff, cr, 1024 * 1024 + 7, true, false, "firefox-chromium");
  await attempt(
    cr,
    ff,
    16 * 1024 * 1024,
    false,
    false,
    "chromium-firefox-limit",
  );
} finally {
  for (const b of browsers) await b.close();
  await rm(dir, { recursive: true, force: true });
}
