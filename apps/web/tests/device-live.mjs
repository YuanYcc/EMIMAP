// Real UDP WebRTC in isolated browser profiles. The Android profile uses the
// WebView user-agent contract and inspects the picker payload before native I/O.
import { chromium, firefox, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const baseURL = process.env.PLAYWRIGHT_BASE_URL;
const shots = process.env.DEVICE_SCREENSHOT_DIR;
assert(
  baseURL && /^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL),
  "请指定本地 PLAYWRIGHT_BASE_URL",
);
if (shots) await mkdir(shots, { recursive: true });
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const exact = (p, name) => p.getByRole("button", { name, exact: true });
const click = (p, name) => exact(p, name).click({ timeout: 15000 });
const field = (p, name) => p.getByLabel(name, { exact: true });
const shot = async (p, name) => {
  if (shots)
    await p.screenshot({ path: join(shots, name + ".png"), fullPage: true });
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    name + " 出现横向溢出",
  );
};
async function open(p) {
  if (p.url() !== "about:blank") await p.goto("about:blank");
  await p.goto("/wanjiqi#direct");
  await exact(p, "生成设备密钥邀请").waitFor({ timeout: 25000 });
}
const records = (p) =>
  p.evaluate(async () => {
    const list = await new Promise((resolve, reject) => {
      const request = indexedDB.open("emimap-direct-devices");
      request.onsuccess = () => {
        const db = request.result;
        const read = db.transaction("peers").objectStore("peers").getAll();
        read.onsuccess = () => {
          resolve(read.result);
          db.close();
        };
        read.onerror = () => {
          reject(read.error);
          db.close();
        };
      };
      request.onerror = () => reject(request.error);
    });
    return Promise.all(
      list.map(async ({ key, ...info }) => {
        let exported = false;
        try {
          await crypto.subtle.exportKey("raw", key);
          exported = true;
        } catch {}
        return {
          info,
          extractable: key.extractable,
          algorithm: key.algorithm.name,
          exported,
        };
      }),
    );
  });
async function save(p, name, bytes, android) {
  if (android) {
    await click(p, "保存到本机");
    const dialog = p.locator("dialog[open][data-emimap-export]");
    await expect(dialog.getByText("保存为文件")).toBeVisible();
    const [filename, count, content] = await dialog.evaluate((el) => {
      const [filename, length, bytes] = el.readExport(-1, 32768);
      let text = "";
      while (text.length < length) {
        const part = el.readExport(text.length, 32768);
        if (!part) throw Error("incomplete Android export");
        text += part;
      }
      return [filename, bytes, text];
    });
    assert.equal(count, bytes.length);
    assert.equal(
      filename,
      "EMIMAP-Receive-" +
        hash(bytes).slice(0, 12) +
        name.slice(name.lastIndexOf(".")).toLowerCase(),
    );
    assert.equal(hash(content), hash(bytes));
    await click(dialog, "关闭");
    return;
  }
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    click(p, "保存到本机"),
  ]);
  assert.equal(download.suggestedFilename(), name);
  assert.equal(hash(await readFile(await download.path())), hash(bytes));
  await download.delete();
}
async function request(p, name, bytes) {
  const dir = await mkdtemp(join(tmpdir(), "emimap-device-"));
  try {
    const path = join(dir, name);
    await writeFile(path, bytes);
    await p.locator("input[type=file]").setInputFiles(path);
    await click(p, "请求发送");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
async function scenario(left, right, { manual = false, android = false } = {}) {
  const label = manual ? "manual" : android ? "android" : "browsers";
  const pages = [],
    contexts = [],
    calls = [],
    errors = [],
    privateText = [
      "a=candidate",
      "m=application",
      "privateKey",
      "publicKey",
      "EMIMAP/2/",
    ];
  const watch = (p) => {
    pages.push(p);
    p.setDefaultTimeout(60000);
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
    p.on("request", (r) => {
      if (r.method() !== "GET" || !r.url().startsWith(baseURL + "/")) {
        calls.push({ url: r.url(), body: r.postData() || "" });
      }
    });
  };
  const start = performance.now();
  try {
    const desktop = await left.newContext({
      baseURL,
      viewport: { width: 1366, height: 892 },
    });
    contexts.push(desktop);
    const host = await desktop.newPage();
    watch(host);
    const phone = await right.newContext({
      baseURL,
      viewport: { width: 320, height: 775 },
      ...(android
        ? {
            userAgent:
              "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36 EMIMAPAndroid/0.5.1 EMIMAPFile/1",
            hasTouch: true,
            isMobile: true,
          }
        : {}),
    });
    contexts.push(phone);
    const guest = await phone.newPage();
    watch(guest);
    const both = (fn) => Promise.all([host, guest].map(fn));
    await both(open);
    await guest.locator("#header-theme-toggle").click();
    await shot(host, label + "-start");
    await shot(guest, label + "-phone");
    const aliases = ["小屏-测试设备", "电脑-测试设备"];
    privateText.push(...aliases);
    if (manual) await both((p) => click(p, "手动交换"));
    await click(host, "生成设备密钥邀请");
    const code = (
      await host.locator('code[aria-label="一次性配对码"]').textContent()
    )
      .replace(/\s/g, "")
      .toLowerCase();
    assert.match(code, /^[a-f0-9]{32}$/);
    privateText.push(code);
    await field(guest, "加入已有配对").fill(code);
    async function exchange(again) {
      if (manual)
        await field(guest, "邀请密文").fill(
          await field(host, "邀请密文").inputValue(),
        );
      else if (again)
        await host.getByText("等待已配对设备加入", { exact: true }).waitFor();
      await click(guest, again ? "加入连接" : "加入配对");
      if (manual) {
        await field(host, "回应密文").fill(
          await field(guest, "回应密文").inputValue(),
        );
        await click(host, "验证回应");
      }
    }
    await exchange(false);
    let previous = "";
    async function verify(again) {
      const [a, b] = await both((p) =>
        p.locator('[aria-label="本次校验码"]').textContent({ timeout: 35000 }),
      );
      assert.match(a, /^[0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4}$/);
      assert.equal(a, b);
      assert.notEqual(previous, a);
      previous = a;
      if (!again) {
        await both((p, i) => p.getByLabel(/对方设备名称/).fill(aliases[i]));
        await shot(guest, label + "-verify");
      }
      const name = again ? "两端一致，确认重连" : "确认并记住设备";
      await click(host, name);
      await expect(guest.getByText(/对方已经确认/)).toBeVisible();
      await both((p) => expect(exact(p, "选择文件")).toHaveCount(0));
      if (!again)
        await both(async (p) => assert.deepEqual(await records(p), []));
      await click(guest, name);
      await both((p) =>
        expect(exact(p, "选择文件")).toBeVisible({ timeout: 15000 }),
      );
      const ids = await both(async (p, i) => {
        const rows = await records(p);
        assert.equal(rows.length, 1);
        const [{ info, algorithm, extractable, exported }] = rows;
        assert.equal(algorithm, "AES-GCM");
        assert(!extractable && !exported);
        assert.deepEqual(Object.keys(info).sort(), [
          "client",
          "createdAt",
          "id",
          "name",
        ]);
        assert.equal(info.name, aliases[i]);
        if (android && !i) assert.equal(info.client, "android");
        assert.match(info.id, /^[0-9a-f]{64}$/);
        return info.id;
      });
      assert.equal(ids[0], ids[1]);
      return ids[0];
    }
    const id = await verify(false);
    const since = calls.length;
    const names = ["资料库-互传.JSON", "行程-互传.geojson"];
    const bytes = android
      ? [
          Buffer.from("\uFEFF" + "文".repeat(32766) + "🚴\r\n"),
          Buffer.from('{"type":"Point","coordinates":[96,24]}'),
        ]
      : [randomBytes(16 * 1024 * 1024), randomBytes(1024 * 1024 + 7)];
    privateText.push(...names, ...bytes.map(hash));
    await both((p, i) => request(p, names[i], bytes[i]));
    await both((p) => expect(exact(p, "同意接收")).toBeVisible());
    await shot(guest, label + "-receiving");
    await both((p) => click(p, "同意接收"));
    await both((p) =>
      expect(exact(p, "保存到本机")).toBeVisible({ timeout: 90000 }),
    );
    await both((p) =>
      expect(p.getByText(/已送达，对方校验通过/)).toBeVisible({
        timeout: 15000,
      }),
    );
    await both((p, i) =>
      save(p, names[1 - i], bytes[1 - i], android && i === 1),
    );
    // Releasing one direction changes the height of the sender card on
    // the other screen. Wait for that layout change before the next tap.
    for (const [receiver, sender] of [
      [host, guest],
      [guest, host],
    ]) {
      await click(receiver, "准备接收下一份");
      await expect(exact(sender, "选择文件")).toBeVisible({ timeout: 15000 });
    }
    await request(guest, names[1], Buffer.from("{}"));
    await click(host, "拒收");
    await expect(guest.getByText("已拒收", { exact: true })).toBeVisible();
    await click(host, "准备接收下一份");
    await expect(exact(guest, "选择文件")).toBeVisible();
    assert.equal(calls.length, since, "文件传输期间不应有 HTTP 上传");
    await click(host, "断开连接");
    await expect(exact(guest, "重新配对")).toBeVisible({ timeout: 15000 });
    // Reopen from separate profiles, verify IndexedDB persistence and
    // a fresh transcript. Neither side can start sending on its own.
    await both(open);
    await both((p) => exact(p, "发起连接").waitFor());
    if (manual) await both((p) => click(p, "手动交换"));
    await click(host, "发起连接");
    await exchange(true);
    assert.equal(await verify(true), id);
    const tiny = Buffer.from("断开后仍可保存");
    await request(guest, names[1], tiny);
    await click(host, "同意接收");
    await expect(exact(host, "保存到本机")).toBeVisible();
    const otherTab = await host.context().newPage();
    watch(otherTab);
    await open(otherTab);
    await click(otherTab, "撤销配对 " + aliases[0]);
    await click(otherTab, "确认撤销");
    await expect(exact(otherTab, "发起连接")).toHaveCount(0);
    await both((p) =>
      expect(exact(p, "重新配对")).toBeVisible({ timeout: 20000 }),
    );
    await save(host, names[1], tiny, false);
    assert.deepEqual(await records(host), []);
    assert.equal(
      (await records(guest)).length,
      1,
      "撤销不能修改另一端本机的记录",
    );
    await click(guest, "重新配对");
    await click(guest, "撤销配对 " + aliases[1]);
    await click(guest, "确认撤销");
    await expect(exact(guest, "发起连接")).toHaveCount(0);
    assert.deepEqual(await records(guest), []);
    assert.deepEqual(errors, []);
    if (manual) assert.equal(calls.length, 0, "手动交换不应访问配对服务");
    else assert(calls.length >= 8);
    for (const { url, body } of calls) {
      assert.equal(url, baseURL + "/api/device/pair");
      assert(body.length <= 24832);
      assert(
        privateText.every((value) => !body.includes(value)),
        "出现未加密的配对或文件内容",
      );
      assert(
        Object.keys(JSON.parse(body)).every((k) =>
          ["actor", "id", "op", "packet"].includes(k),
        ),
      );
    }
    await both(async (p) => {
      const stored = await p.evaluate(() =>
        JSON.stringify([sessionStorage, localStorage]),
      );
      assert(privateText.every((value) => !stored.includes(value)));
    });
    console.log(
      label,
      "confirmed, exchanged",
      bytes.map((b) => b.length).join(" + "),
      "bytes, declined, reconnected and revoked in",
      Math.round(performance.now() - start),
      "ms with",
      calls.length,
      "HTTP requests",
    );
  } catch (error) {
    for (const p of pages)
      console.error(
        label,
        await p
          .locator('main h2, [role="alert"]')
          .allTextContents()
          .catch(() => []),
      );
    throw error;
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}
const cr = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
});
try {
  await scenario(cr, cr, { android: true });
  await scenario(cr, cr, { android: true, manual: true });
  const ff = await firefox.launch();
  try {
    await scenario(cr, ff);
  } finally {
    await ff.close();
  }
} finally {
  await cr.close();
}
