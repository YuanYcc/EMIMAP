import { expect, test, type Page } from "@playwright/test";

async function search(page: Page, words: string) {
  await page.locator("#header-search-trigger").click();
  const input = page.locator("#command-palette-modal input");
  await input.fill(words);
  return input;
}

test("收藏反映到首页和全局搜索，独立工作区只能看到自身收藏", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/hub");
  const created = await page.request.post("/api/hub/sites", {
    data: {
      name: "项目词典",
      url: "https://example.org/work-book",
      description: "公开工具",
      category: "dev",
      tags: ["手册"],
    },
  });
  expect(created.status()).toBe(201);
  await page.reload();
  await expect(page.locator('[data-ready="true"]')).toBeVisible();
  await page
    .getByRole("button", { name: "收藏 项目词典", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "取消收藏 项目词典", exact: true }),
  ).toBeEnabled();
  await page.goto("/");
  const links = page.locator("[data-home-site]");
  await expect(links).toHaveCount(10);
  await expect(links.first()).toHaveAttribute(
    "href",
    /example\.org\/work-book/,
  );
  await expect(links.first()).toHaveAttribute("data-starred", "true");
  await expect(page.locator("#hero-open-hub")).toContainText("25");
  await search(page, "手册");
  await expect(
    page.getByRole("option", { name: /项目词典.*收藏/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const other = await browser.newPage({ baseURL });
  try {
    // Inspect the original stream too. Suspense can leave both the fallback
    // and the resolved fragment in the DOM before the reveal script runs.
    const response = await other.goto("/");
    const markup = await response!.text();
    expect(markup.match(/\sid="home-common-sites"/g)).toHaveLength(1);
    expect(markup.match(/\sid="hero-open-hub"/g)).toHaveLength(1);
    expect(markup.match(/\sdata-home-site="/g)).toHaveLength(10);
    await expect(other.locator("#hero-open-hub")).toBeVisible();
    await expect(other.locator("#hero-open-hub")).toContainText("24");
    await expect(other.locator("[data-home-site][data-starred]")).toHaveCount(
      0,
    );
    await expect(other.locator(".home-links")).not.toContainText("项目词典");
  } finally {
    await other.close();
  }
});

test("工作台继续资料和到期任务，可隐藏标题，命令搜索只在本机匹配并能同页跳转", async ({
  page,
}) => {
  const calls: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.url().includes("/api/") || r.isNavigationRequest())
      calls.push(decodeURI(r.url()) + " " + r.postData());
  });
  const project = "海底观察";
  await page.goto("/");
  await expect(page.locator('[data-ready="true"]')).toBeVisible();
  await page.getByRole("button", { name: "新建笔记" }).click();
  await page.getByLabel("资料标题").fill("渔港日志");
  await page.getByLabel("所属项目").fill(project);
  await page.getByLabel("笔记内容").fill("只在浏览器保留这句话");
  await page.getByRole("button", { name: "保存资料" }).click();
  const bar = page.getByRole("region", { name: "本机工作" });
  await expect(bar).toContainText("渔港日志");
  await bar.getByRole("link", { name: /渔港日志/ }).click();
  await expect(page.locator(".library-detail h2")).toHaveText("渔港日志");
  await page.getByRole("link", { name: "转为任务" }).click();
  const task = page.locator("#task-box");
  await task.getByLabel("任务名称").fill("复核潮位");
  await task.getByLabel(/截止日期/).fill("2019-01-01");
  await task.getByRole("button", { name: "保存任务" }).click();
  await expect(task).toHaveCount(0);
  await page.goto("/");
  await expect(bar).toContainText("复核潮位");
  await expect(bar).toContainText("已逾期");
  await bar.getByLabel("隐藏本机资料和任务标题").click();
  await expect(bar).not.toContainText("渔港日志");
  await page.reload();
  await expect(bar.getByLabel("显示本机资料和任务标题")).toBeVisible();
  await expect(bar).not.toContainText("复核潮位");
  await bar.getByLabel("显示本机资料和任务标题").click();
  await bar.getByRole("link", { name: /复核潮位/ }).click();
  await expect(task).toBeVisible();
  await expect(task.getByLabel("任务名称")).toHaveValue("复核潮位");
  await page.keyboard.press("Escape");
  await expect(task).toHaveCount(0);
  await page.locator("#console-orbit").click();
  const reloads: string[] = [];
  page.on("request", (r) => {
    if (r.isNavigationRequest()) reloads.push(r.url());
  });
  const term = await search(page, "复核潮位");
  await expect(page.getByRole("option", { name: /^复核潮位/ })).toBeVisible();
  await term.press("Enter");
  await expect(task).toBeVisible();
  await expect(task.getByLabel("任务名称")).toHaveValue("复核潮位");
  expect(reloads).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(task).toHaveCount(0);
  await expect(page.locator("#console-tasks")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await search(page, project);
  await page.getByRole("option", { name: /渔港日志.*资料/ }).click();
  await expect(page.locator(".library-detail h2")).toHaveText("渔港日志");
  await page.getByLabel("搜索资料").fill("另一个筛选词");
  await expect(page.locator(".library-detail h2")).toHaveCount(0);
  await search(page, "渔港日志");
  await page.getByRole("option", { name: /渔港日志.*资料/ }).click();
  await expect(page.locator(".library-detail h2")).toHaveText("渔港日志");
  for (const needle of [
    project,
    "渔港日志",
    "复核潮位",
    "只在浏览器保留这句话",
  ])
    expect(calls.join(" ")).not.toContain(needle);
  expect(errors).toEqual([]);
});

test("命令框的键盘选择、重复快捷键与输入法组合输入", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('[data-ready="true"]')).toBeVisible();
  await page.keyboard.press("Control+k");
  const input = page.locator("#command-palette-modal input");
  await expect(input).toBeFocused();
  await input.fill("日本");
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(input).toBeVisible();
  await input.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-activedescendant", "action-1");
  await input.press("ArrowUp");
  await expect(input).toHaveAttribute("aria-activedescendant", "action-0");
  await page.keyboard.press("Control+k");
  await expect(input).toHaveCount(0);
  await search(page, "模型与应用设置");
  await page.getByRole("option", { name: /^模型与应用设置/ }).click();
  await expect(page.locator("#ai-settings-drawer")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#ai-settings-drawer")).toBeHidden();
});
