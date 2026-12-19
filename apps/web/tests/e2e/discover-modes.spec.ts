import { test, expect, type Page } from "@playwright/test";

async function setup(page: Page) {
  await page.goto("/discover");
  await page.locator(".application[data-ready=true]").waitFor();
  await expect(page.locator("#discover-query-input")).toBeEnabled();
}
async function search(page: Page, query: string) {
  await page.locator("#discover-query-input").fill(query);
  await page.locator("#discover-submit-btn").click();
}
function pick(page: Page, name: string) {
  return page
    .getByRole("button", { name: new RegExp("^加入对比 .*" + name, "i") })
    .first();
}
test("目录在加载后断网可检索，可跨轮挑选、对比并将客观字段另存笔记", async ({
  page,
  context,
}) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (
      u.pathname.startsWith("/api/discover/") ||
      r.method() === "POST" ||
      u.href.includes("neverTransmit")
    )
      sent.push(u.pathname);
  });
  await setup(page);
  const results = page.locator("#discover-results-grid");
  // Block every subsequent HTTP(S) request, including the application server.
  await context.route(/^https?:/, (route) => route.abort());
  await page.getByRole("button", { name: "仅查本机目录" }).click();
  await expect(results.getByRole("article")).toHaveCount(12);
  await page.getByRole("button", { name: /再显示/ }).click();
  await expect(results.getByRole("article")).toHaveCount(24);
  await search(page, "Docker 官方文档 neverTransmit");
  await expect(results).toContainText("Docker 文档");
  await expect(results).not.toContainText("Google Developers");
  await pick(page, "Docker").click();
  await expect(page.getByRole("button",{name:/已选，移出对比 Docker/})).toHaveAttribute("aria-pressed","true");
  await search(page, "K8s部署文档");
  await pick(page, "Kubernetes").click();
  const compare = page.getByRole("button", { name: "查看对比" });
  await compare.click();
  const dialog = page.locator("#discover-compare");
  await expect(dialog.getByRole("columnheader")).toHaveCount(3);
  await expect(dialog).toContainText("docs.docker.com");
  await expect(dialog).toContainText("kubernetes.io");
  await expect(
    dialog.getByRole("rowheader", { name: "平台", exact: true }),
  ).toHaveCount(1);
  await dialog.getByLabel("只看差异").check();
  await expect(
    dialog.getByRole("rowheader", { name: "平台", exact: true }),
  ).toHaveCount(0);
  await expect(dialog).toContainText("Compose");
  await page.keyboard.press("Escape");
  await search(page, "Leaflet");
  await pick(page, "Leaflet").click();
  await search(page, "QGIS");
  await pick(page, "QGIS").click();
  await search(page, "scrcpy");
  await expect(pick(page, "scrcpy")).toBeDisabled();
  await page.getByRole("button", { name: /移除已选 QGIS/ }).click();
  await expect(pick(page, "scrcpy")).toBeEnabled();
  await pick(page, "scrcpy").click();
  await search(page, "下载破解版游戏");
  await expect(page.locator("#discover-compliance-alert")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    .toBeLessThanOrEqual(1);
  await compare.click();
  await expect(dialog.getByRole("columnheader")).toHaveCount(5);
  expect(sent).toEqual([]);
  await context.unroute(/^https?:/);
  await dialog.getByRole("button", { name: "存为笔记" }).click();
  const draft = page.locator("#library-editor textarea");
  await expect(draft).toHaveValue(
    /docs\.docker\.com[\s\S]*kubernetes\.io[\s\S]*leafletjs\.com[\s\S]*scrcpy/,
  );
  await expect(draft).not.toHaveValue(/neverTransmit|下载破解版|QGIS/);
  await page.getByRole("button", { name: "保存资料" }).click();
  await expect(page.locator(".library-toast")).toBeVisible();
  await page.getByRole("button", { name: "清空对比" }).click();
  await expect(compare).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("切换来源丢弃本机对话，模型与扩展搜索逐次选择且互相独立", async ({
  page,
}) => {
  const model = "model-fixture",
    expanded = "search-fixture";
  await page.addInitScript(
    ({ model, expanded }) => {
      localStorage.setItem(
        "omnikit.ai.settings",
        JSON.stringify({ activeProvider: "openai", searchProvider: "brave" }),
      );
      sessionStorage.setItem(
        "omnikit.ai.settings",
        JSON.stringify({ openaiApiKey: model, braveKey: expanded }),
      );
    },
    { model, expanded },
  );
  const requests: Record<string, unknown>[] = [];
  await page.route("**/api/discover/search", async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    // No test keys or prompts are ever forwarded.
    await route.fulfill({
      json: {
        ok: true,
        data: {
          query: body.query,
          items: [],
          steps: [],
          receipts: [],
          expandedKeywords: [],
          intentSummary: "请求检查",
          aiSynthesis: { available: false, content: "测试返回" },
          followUpSuggestions: [],
          generatedAt: new Date().toISOString(),
        },
      },
    });
  });
  await setup(page);
  const ai = page.getByLabel("本次使用个人模型"),
    web = page.getByLabel("本次使用 Brave");
  await expect(ai).not.toBeChecked();
  await expect(web).not.toBeChecked();
  await ai.check();
  await page.getByRole("button", { name: "仅查本机目录" }).click();
  await search(page, "private-phrase Docker");
  await page.getByLabel(/带上最近/).check();
  await search(page, "private-context");
  await expect(ai).toHaveCount(0);
  await page.getByRole("button", { name: "公开检索", exact: true }).click();
  await expect(page.locator("#discover-query-input")).toHaveValue("");
  await expect(ai).not.toBeChecked();
  await expect(page.getByLabel(/带上最近/)).toHaveCount(0);
  await search(page, "public one");
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0]).toEqual({
    query: "public one",
    category: "all",
    officialOnly: false,
    conversationHistory: [],
  });
  await web.check();
  await search(page, "public two");
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]?.search).toEqual({ provider: "brave", apiKey: expanded });
  expect(requests[1]?.apiKey).toBeUndefined();
  await expect(web).not.toBeChecked();
  await ai.check();
  await expect(page.getByText(/可能产生费用/)).toBeVisible();
  await search(page, "public three");
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[2]?.apiKey).toBe(model);
  expect(requests[2]?.search).toBeUndefined();
  await expect(ai).not.toBeChecked();
  expect(JSON.stringify(requests)).not.toContain("private-");
});
