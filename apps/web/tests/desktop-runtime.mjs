// Integration test for the actual Electron shell, preload and bundled child.
// Requires a standalone build. Uses a disposable profile and offline data.
import { _electron as electron, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const desktop = join(root, "apps/desktop");
const executablePath = process.env.ELECTRON_PATH;
if (!executablePath)
  throw new Error("请通过 ELECTRON_PATH 指向解压后的 Electron 可执行文件。");
const temp = mkdtempSync(join(tmpdir(), "emimap-shell-"));
const stage = join(temp, "app"),
  profile = join(temp, "profile");
const pkg = JSON.parse(readFileSync(join(desktop, "package.json"), "utf8"));
const screenshot = process.env.EMIMAP_DESKTOP_SCREENSHOT;
const channel = "桌面重启后保留";
const ready = ".application[data-ready=true]";
let origin;
async function run(first) {
  const env = {
    ...process.env,
    EMIMAP_TEST_ROOT: profile,
    EMIMAP_LOCAL_PUBLIC_DATA_OFFLINE: "1",
  };
  for (const key of Object.keys(env))
    if (key.startsWith("EMIMAP_LOCAL_ORBITRUN_")) delete env[key];
  const fixture=process.env.EMIMAP_ORBIT_FIXTURE;
  if(fixture)env.XDG_DATA_HOME=env.LOCALAPPDATA=fixture;
  const app = await electron.launch({
    executablePath,
    args: [stage],
    env,
    timeout: 60000,
  });
  try {
    const info = await app.evaluate(({ app }) => ({
      folder: app.getPath("userData"),
      version: app.getVersion(),
    }));
    assert.equal(resolve(info.folder), profile);
    assert.equal(info.version, pkg.version);
    const page = await app.firstWindow();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message.slice(0, 130)));
    await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\/$/, { timeout: 68000 });
    await page.locator(ready).waitFor();
    const actual = new URL(page.url()).origin;
    if (first) origin = actual;
    else assert.equal(actual, origin);
    // The same URL is private outside the desktop session.
    const blocked = await fetch(origin + "/api/health", {
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(blocked.status, 403);
    const client = await page.evaluate(async () => ({
      version: window.emimapDesktop.version,
      node: typeof window.require,
      state: await window.emimapDesktop.connection(),
      health: (await fetch("/api/health")).status,
      admin: (await fetch("/api/admin/console")).status,
    }));
    assert.equal(client.version, pkg.version);
    assert.equal(client.node, "undefined");
    assert.deepEqual(client.state, { url: "", news: false, online: false });
    assert.equal(client.health, 200);
    assert.equal(client.admin, 200);
    console.log("本机服务已启动，工作区端口和预加载桥检查通过", client.version);
    if(fixture)await (await import("./desktop-orbit.mjs")).exerciseLink(page,fixture,first);
    if (first && process.env.EMIMAP_DEVICE_FIXTURE)
      await (await import("./desktop-device.mjs")).exerciseDirect(
        page, process.env.EMIMAP_DEVICE_FIXTURE,
      );
    if (first) {
      await page.locator("#header-ai-trigger").click();
      const site = page.getByLabel("站点根地址");
      await expect(site).toHaveValue("https://agentmapqa.xyz");
      await site.fill("https://map.example.org");
      await page.locator("#ai-drawer-close").click();
      await page.goto(origin + "/windows-bench");
      await expect(page.getByLabel("榜单服务器地址")).toHaveValue(
        "https://agentmapqa.xyz",
      );
      assert.deepEqual(await page.evaluate(() => window.emimapDesktop.connection()), {
        url: "", news: false, online: false,
      });
      console.log("两个连接入口均有默认地址，编辑未确认不会连接");
      await page.goto(origin + "/hub");
      await page.locator(ready).waitFor();
      const favorite = page.locator(
        '[data-site-slug="steam"] button[aria-pressed]',
      );
      await favorite.click();
      await expect(favorite).toHaveAttribute("aria-pressed", "true");
      await page.goto(origin + "/library");
      await page.getByRole("button", { name: "新建笔记" }).click();
      await page.getByLabel("资料标题").fill(channel);
      await page
        .getByLabel("笔记内容")
        .fill("这份本机记录用于验证重新打开后仍可查阅。");
      await page.getByRole("button", { name: "保存资料" }).click();
      await expect(page.locator(".library-toast")).toBeVisible();
      await page.locator(".library-toast a").click();
      await expect(page.locator(".library-detail h2")).toHaveText(channel);
      const result = join(temp, "backup.json");
      // Electron's persistent session handles downloads separately from Playwright.
      // Only supply the destination. Keep the normal origin guard and write path.
      await app.evaluate(({ BrowserWindow }, file) => {
        const { session } = BrowserWindow.getAllWindows()[0].webContents;
        globalThis.backupState = "idle";
        session.once("will-download", (event, item) => {
          if (
            event.defaultPrevented ||
            item.getFilename() !== "EMIMAP-library.json"
          ) {
            globalThis.backupState = "unexpected";
            return;
          }
          globalThis.backupState = "writing";
          item.setSavePath(file);
          item.once("done", (_e, state) => {
            globalThis.backupState = state;
          });
        });
      }, result);
      await page.getByRole("button", { name: "备份全部" }).click();
      await expect
        .poll(() => app.evaluate(() => globalThis.backupState), {
          timeout: 16000,
        })
        .toBe("completed");
      const archive = JSON.parse(readFileSync(result, "utf8"));
      assert.equal(archive.items[0].title, channel);
      assert.equal(archive.items.length, 1);
      console.log("已导出并复核本地资料库备份");
    } else {
      await page.goto(origin + "/hub");
      await page.locator(ready).waitFor();
      await expect(
        page.locator('[data-site-slug="steam"] button[aria-pressed]'),
      ).toHaveAttribute("aria-pressed", "true");
      await page.goto(origin + "/library");
      await expect(page.locator(".library-detail h2")).toHaveText(channel);
      if (screenshot) await page.screenshot({ path: screenshot });
      console.log("再次启动后 PGlite 收藏和 IndexedDB 笔记均已恢复");
    }
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
  await assert.rejects(
    fetch(origin + "/api/health", { signal: AbortSignal.timeout(3000) }),
  );
}

try {
  mkdirSync(stage);
  mkdirSync(profile);
  for (const item of [
    "main.cjs",
    "preload.cjs",
    "service.cjs",
    "icon.png",
    "loading.html",
    "lib",
  ])
    cpSync(join(desktop, item), join(stage, item), { recursive: true });
  const { scripts, devDependencies, ...manifest } = pkg;
  writeFileSync(join(stage, "package.json"), JSON.stringify(manifest));
  execFileSync(
    process.execPath,
    [
      join(root, "scripts/assemble-runtime.mjs"),
      join(stage, "runtime"),
      "--desktop",
    ],
    { cwd: root, stdio: "inherit" },
  );
  await run(true);
  await run(false);
  console.log("客户端退出后，本机子服务已停止");
} finally {
  rmSync(temp, {
    recursive: true,
    force: true,
    maxRetries: 6,
    retryDelay: 300,
  });
}
