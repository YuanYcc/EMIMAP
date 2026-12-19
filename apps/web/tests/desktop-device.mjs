// Invoked only by desktop-runtime.mjs, using its disposable Electron profile.
// The phone runs in a separate Chromium profile against a different local site.
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const button = (p, name) => p.getByRole("button", { name, exact: true });
const field = (p, name) => p.getByRole("textbox", { name, exact: true });
const click = (p, name) => button(p, name).click({ timeout: 18000 });

export async function exerciseDirect(desktop, baseURL) {
  assert.match(baseURL, /^http:\/\/127\.0\.0\.1:\d+$/);
  const origin = new URL(desktop.url()).origin;
  assert.notEqual(origin, baseURL);
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  const pairing = [];
  const watch = (request) => {
    if (new URL(request.url()).pathname === "/api/device/pair")
      pairing.push(request.method());
  };
  desktop.on("request", watch);
  try {
    const phone = await browser.newPage({
      baseURL,
      viewport: { width: 360, height: 790 },
      hasTouch: true,
      isMobile: true,
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36 EMIMAPAndroid/0.5.1 EMIMAPFile/1",
    });
    phone.on("request", watch);
    const both = (fn) => Promise.all([desktop, phone].map(fn));
    await Promise.all([
      desktop.goto(origin + "/wanjiqi#direct"),
      phone.goto("/wanjiqi#direct"),
    ]);
    await both((p) =>
      button(p, "生成设备密钥邀请").waitFor({ timeout: 35000 }),
    );
    await expect(button(desktop, "同站配对")).toHaveCount(0);
    await expect(desktop.getByText(/桌面工作台保留本机访问限制/)).toBeVisible();
    let previous = "";
    async function connect(host, guest, again) {
      await click(phone, "手动交换");
      await click(host, again ? "发起连接" : "生成设备密钥邀请");
      if (!again) {
        const code = await host
          .locator('code[aria-label="一次性配对码"]')
          .textContent();
        await field(guest, "加入已有配对").fill(code);
      }
      await field(guest, "邀请密文").fill(
        await field(host, "邀请密文").inputValue(),
      );
      await click(guest, again ? "加入连接" : "加入配对");
      await field(host, "回应密文").fill(
        await field(guest, "回应密文").inputValue(),
      );
      await click(host, "验证回应");
      const [a, b] = await both((p) =>
        p.locator('[aria-label="本次校验码"]').textContent({ timeout: 30000 }),
      );
      assert.match(a, /^[A-F0-9]{4} [A-F0-9]{4} [A-F0-9]{4}$/);
      assert.equal(a, b);
      assert.notEqual(a, previous);
      previous = a;
      if (!again) {
        await expect(desktop.getByLabel(/对方设备名称/)).toHaveValue(
          "Android 工作台",
        );
        await expect(phone.getByLabel(/对方设备名称/)).toHaveValue(
          "桌面工作台",
        );
      }
      const confirm = again ? "两端一致，确认重连" : "确认并记住设备";
      await click(host, confirm);
      await both((p) => expect(button(p, "选择文件")).toHaveCount(0));
      await click(guest, confirm);
      await both((p) => button(p, "选择文件").waitFor({ timeout: 15000 }));
    }
    async function send(from, to, text) {
      const bytes = Buffer.from(text);
      await from.locator("input[type=file]").setInputFiles({
        name: "互传.json",
        mimeType: "application/json",
        buffer: bytes,
      });
      await click(from, "请求发送");
      await click(to, "同意接收");
      await expect(button(to, "保存到本机")).toBeVisible({ timeout: 15000 });
      await expect(from.getByText(/已送达，对方校验通过/)).toBeVisible();
      const digest = createHash("sha256").update(bytes).digest("hex");
      assert.equal(
        await to
          .locator('article[aria-label="接收文件"] details code')
          .textContent(),
        digest,
      );
      if (to === phone) {
        await click(phone, "保存到本机");
        const dialog = phone.locator("dialog[open][data-emimap-export]");
        assert.equal(
          await dialog.evaluate((el) => el.readExport(0, 32768)),
          text,
        );
        await click(dialog, "关闭");
      }
      await click(to, "准备接收下一份");
      await expect(button(from, "选择文件")).toBeVisible();
    }
    await connect(desktop, phone, false);
    await send(desktop, phone, '{"from":"电脑"}');
    await click(desktop, "断开连接");
    await click(phone, "重新配对");
    await both((p) => button(p, "发起连接").waitFor({ timeout: 10000 }));
    await connect(phone, desktop, true);
    await send(phone, desktop, '{"from":"手机"}');
    await click(desktop, "撤销配对 Android 工作台");
    await click(desktop, "确认撤销");
    await expect(button(phone, "重新配对")).toBeVisible({ timeout: 15000 });
    await expect(button(desktop, "发起连接")).toHaveCount(0);
    assert.deepEqual(pairing, []);
    console.log(
      "Electron 与 Android 工作台协议的手动配对、双向传输、反向重连和撤销通过，未访问配对服务",
    );
  } finally {
    desktop.off("request", watch);
    await browser.close();
    await desktop.goto(origin + "/");
    await desktop.locator(".application[data-ready=true]").waitFor();
  }
}
