import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

const islandRoute = {
  type: "FeatureCollection",
  features: [
    ["苏瓦", 178.45, -18.14],
    ["努库阿洛法", -175.2, -21.14],
    ["阿皮亚", -171.75, -13.84],
  ].map(([name, x, y]) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [x, y] },
    properties: { name, notes: "只在原始文件", timezoneEstimate: "伪造时区" },
  })),
};

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function pickFile(page: Page, buffer: Buffer) {
  await page.locator("#geo-route-import input[type=file]").setInputFiles({
    name: "行程.geojson",
    mimeType: "application/geo+json",
    buffer,
  });
}

async function init(page: Page, svg = false) {
  const network: string[] = [];
  if (svg)
    await page.addInitScript(() => {
      Object.defineProperty(window, "WebGL2RenderingContext", {
        value: undefined,
      });
    });
  page.on("request", (request) => {
    if (
      /\/api\/geo\/(reverse|analyze|search)|tile\.openstreetmap\.org/.test(
        request.url(),
      )
    )
      network.push(request.url());
  });
  await page.goto("/map");
  await expect(page.locator("[data-map-status]")).not.toContainText("初始化", {
    timeout: 20000,
  });
  await page.locator("#geo-tab-compare").click();
  return network;
}

function stations(page: Page) {
  return page.getByRole("list", { name: "测距点顺序" }).getByRole("listitem");
}

async function importIslands(page: Page) {
  await button(page, "导入 GeoJSON").click();
  await pickFile(page, Buffer.from(JSON.stringify(islandRoute)));
  await button(page, "替换测距点").click();
}

test("跨反经线行程可预览、重排、换算并与连点测距同步", async ({ page }) => {
  const network = await init(page);
  const distance = page.locator("#geo-route-distance");
  const order = stations(page);
  await button(page, "导入 GeoJSON").click();
  await pickFile(page, Buffer.from(JSON.stringify(islandRoute)));
  await expect(page.locator("#geo-route-import [role=status]")).toContainText(
    "预览 3 点",
  );
  await page.keyboard.press("Escape");
  await expect(order).toHaveCount(1);
  await importIslands(page);
  await expect(order).toHaveCount(3);
  await expect(button(page, "顺序行程")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator('[data-leg="1"]')).toContainText("跨 180°");
  await expect(order.first()).toContainText("UTC+11:54");
  await button(page, "闭合行程").click();
  await expect(distance).toHaveText("2785.25 km");
  await button(page, "全程入图").click();
  await expect(page.locator(".atlas-compare:visible")).toHaveCount(3);
  await button(page, "上移 努库阿洛法").press("Enter");
  await expect(order.first()).toContainText("努库阿洛法");
  await expect(button(page, "努库阿洛法")).toBeFocused();
  await button(page, "撤销测距操作").click();
  await expect(order.first()).toContainText("苏瓦");
  await button(page, "倒转顺序").click();
  await expect(order.first()).toContainText("阿皮亚");
  await page.getByLabel("距离单位").selectOption("nmi");
  await expect(distance).toHaveText("1503.91 nmi");
  await button(page, "连点测距").click();
  await expect(page.locator("#geo-map-canvas [role=status]")).toContainText(
    "1503.91 nmi",
  );
  await button(page, "结束连点测距").click();
  expect(network).toEqual([]);
});

test("仅导出测距保留点序和显示设置，文件可回读且不混入选点、备注或问答", async ({
  page,
}) => {
  const network = await init(page, true);
  const order = stations(page);
  const distance = page.locator("#geo-route-distance");
  await importIslands(page);
  await button(page, "闭合行程").click();
  await button(page, "倒转顺序").click();
  await page.getByLabel("距离单位").selectOption("nmi");
  const downloaded = page.waitForEvent("download");
  await page.locator("#geo-export-route").click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toMatch(/^EMIMAP-route-.*\.geojson$/);
  const content = await readFile(await file.path());
  expect(content.toString()).not.toMatch(
    /上海|只在原始文件|伪造时区|saved_place|selected_place/,
  );
  const report = JSON.parse(content.toString());
  expect(report.route).toMatchObject({ mode: "loop", unit: "nmi" });
  expect(report.route.legs).toHaveLength(3);
  expect(report.features[0].geometry.coordinates).toEqual([-171.75, -13.84]);
  await button(page, "清空测距点").click();
  await button(page, "导入 GeoJSON").click();
  await pickFile(page, content);
  await button(page, "确认导入").click();
  await expect(distance).toHaveText("1503.91 nmi");
  await expect(order.first()).toContainText("阿皮亚");
  expect(network).toEqual([]);
});

test("错误和超大文件不能替换当前测距，粘贴追加跳过重复坐标，手工编辑和撤销保留原值", async ({
  page,
}) => {
  const network = await init(page, true);
  await button(page, "导入 GeoJSON").click();
  const dialog = page.locator("#geo-route-import");
  const alert = dialog.getByRole("alert");
  await pickFile(page, Buffer.alloc(1024 * 1024 + 1));
  await expect(alert).toContainText("1 MiB");
  await pickFile(page, Buffer.from([0xff]));
  await expect(alert).toContainText("UTF-8");
  await dialog.locator("summary").click();
  const paste = dialog.getByLabel("GeoJSON 文本");
  await paste.fill(JSON.stringify({ type: "Point", coordinates: [10, 120] }));
  await button(page, "预览文本").click();
  await expect(alert).toContainText("超出经纬度范围");
  await expect(button(page, "替换测距点")).toBeDisabled();
  await paste.fill(
    JSON.stringify({
      type: "LineString",
      coordinates: [
        [121.4737, 31.2304],
        [0, 0],
        [1, 1],
      ],
    }),
  );
  await button(page, "预览文本").click();
  await button(page, "追加 2 点").click();
  await expect(page.locator("#geo-tab-compare")).toContainText("3");
  await button(page, "添加点").click();
  const edit = page.locator("#geo-station");
  await edit.getByLabel("测距点名称").fill("自定义名称");
  await edit.getByLabel("纬度", { exact: true }).fill("0");
  await edit.getByLabel("经度", { exact: true }).fill("0");
  await button(page, "添加到测距").click();
  await expect(edit.getByRole("alert")).toContainText("重复");
  await edit.getByLabel("经度", { exact: true }).fill("-125.125");
  await button(page, "添加到测距").click();
  await button(page, "编辑测距点 自定义名称").click();
  await edit.getByLabel("测距点名称").fill("更名");
  await button(page, "应用修改").click();
  await expect(button(page, "编辑测距点 更名")).toBeVisible();
  await button(page, "撤销测距操作").click();
  await expect(button(page, "设为基准 自定义名称")).toBeVisible();
  await button(page, "设为基准 自定义名称").click();
  await expect(page.locator("#geo-compare-matrix li").first()).toContainText(
    "自定义名称",
  );
  await button(page, "移出对比 自定义名称").press("Enter");
  await expect(
    page
      .locator("#geo-compare-matrix li")
      .first()
      .getByRole("button", { name: "上海", exact: true }),
  ).toBeFocused();
  expect(network).toEqual([]);
});

test("深色主题下行程随视口重新入图，高纬线路可在 SVG 查看", async ({
  page,
  isMobile,
}) => {
  await page.addInitScript(() => localStorage.setItem("omnikit.theme", "dark"));
  const network = await init(page, isMobile);
  await expect(page.locator("html")).toHaveClass(/dark/);
  const map = page.locator("#geo-map-canvas");
  const webgl =
    (await map.getAttribute("data-render-engine")) === "maplibre_webgl";
  await importIslands(page);
  const markers = map.locator(".atlas-compare:visible");
  await expect(markers).toHaveCount(3);
  await page.setViewportSize({ width: 800, height: 360 });
  // 确认视口和标记都已完成重新投影。上方搜索栏和底部控件应留有空间。
  await expect
    .poll(() =>
      markers.evaluateAll((els) => {
        const bounds = document
          .querySelector("#geo-map-canvas")!
          .getBoundingClientRect();
        return (
          els.length === 3 &&
          els.every((el) => {
            const { x, y } = el.getBoundingClientRect();
            return (
              x >= bounds.left &&
              x <= bounds.right &&
              y > bounds.top + 55 &&
              y < bounds.bottom - 60
            );
          })
        );
      }),
    )
    .toBe(true);
  await button(page, "导入 GeoJSON").click();
  await pickFile(
    page,
    Buffer.from(
      JSON.stringify({
        type: "LineString",
        coordinates: [
          [0, 80],
          [180, 80],
        ],
      }),
    ),
  );
  await button(page, "替换测距点").click();
  if (webgl) await button(page, "高纬点 · 切至 SVG").click();
  await expect(map).toHaveAttribute("data-render-engine", "svg_atlas");
  await expect(map.locator("[data-route-trace]")).toHaveCount(2);
  await expect(markers).toHaveCount(2);
  if (webgl) {
    await button(page, "图层").click();
    await page.getByLabel("使用 SVG 底图").uncheck();
    await expect(map).toHaveAttribute("data-render-engine", "maplibre_webgl");
    await expect(page.getByLabel("在线街道图")).not.toBeChecked();
    await button(page, "关闭图层").click();
  }
  expect(network).toEqual([]);
});

test("SVG 连点测距支持触控、键盘、移除末点和十二点上限，宽表不撑破面板", async ({
  page,
  isMobile,
}) => {
  const network = await init(page, true);
  await button(page, "清空测距点").click();
  await button(page, "连点测距").press("Enter");
  const map = page.locator("#geo-svg-atlas");
  await expect(map).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.locator("#geo-map-canvas [role=status]")).toContainText(
    "已是第 1 点",
  );
  await page.keyboard.press("=");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.locator("#geo-tab-compare")).toContainText("2");
  const bounds = (await map.boundingBox())!;
  const x = bounds.x + bounds.width * 0.4,
    y = bounds.y + bounds.height * 0.55;
  if (isMobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(page.locator("#geo-tab-compare")).toContainText("3");
  await button(page, "移除末点").click();
  await map.press("Escape");
  await expect(button(page, "连点测距")).toBeFocused();
  await expect(button(page, "连点测距")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator("#geo-tab-compare")).toContainText("2");
  await button(page, "导入 GeoJSON").click();
  await pickFile(
    page,
    Buffer.from(
      JSON.stringify({
        type: "MultiPoint",
        coordinates: Array.from({ length: 12 }, (_, i) => [
          i * 20 - 110,
          i * 6 - 33,
        ]),
      }),
    ),
  );
  await button(page, "替换测距点").click();
  await expect(page.locator("#geo-tab-compare")).toContainText("12");
  await expect(button(page, "添加点")).toBeDisabled();
  await expect(
    page.getByRole("table", { name: "大圆距离矩阵" }).locator("tbody tr"),
  ).toHaveCount(12);
  await button(page, "连点测距").click();
  await map.press("Enter");
  await expect(page.locator("#geo-map-canvas [role=status]")).toContainText(
    "已满",
  );
  await button(page, "结束连点测距").click();
  expect(
    await page
      .locator(".geo-inspector-scroll")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  expect(network).toEqual([]);
});
