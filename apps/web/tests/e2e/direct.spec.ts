import { test, expect } from "@playwright/test";

test("设备传输邀请仅预填，离开清除本次内容，其他站点的链接不能加入", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/device/")) calls.push(r.url());
  });
  const code = "abcde123".repeat(4);
  await page.goto("/wanjiqi#pair=" + code);
  await expect(page.getByRole("heading", { name: "设备直传" })).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toBe("");
  const field = page.getByLabel("加入已有配对");
  await expect(field).toHaveValue(code);
  expect(calls).toEqual([]);
  await field.fill("https://other.example/wanjiqi#pair=" + code);
  await page.getByRole("button", { name: "加入配对" }).click();
  await expect(page.getByText(/完整的 32 位配对码/)).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByRole("button", { name: "返回连接排查" }).click();
  await page.getByRole("button", { name: "设备直传" }).click();
  await expect(field).toHaveValue("");
  const retained = await page.evaluate(() =>
    JSON.stringify([sessionStorage, localStorage]),
  );
  expect(retained).not.toContain(code);
  expect(calls).toEqual([]);
});

test("不支持 WebRTC 时保留连接排查，不索取权限或上传", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "RTCPeerConnection", {
      value: undefined,
      configurable: true,
    }),
  );
  const sends: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") sends.push(r.url());
  });
  await page.goto("/wanjiqi#direct");
  await expect(
    page.getByRole("heading", { name: "暂时无法配对" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "加入配对" })).toHaveCount(0);
  await page.getByRole("button", { name: "返回连接排查" }).click();
  await expect(page.getByText("选择文件传输模式")).toBeVisible();
  expect(sends).toEqual([]);
});
