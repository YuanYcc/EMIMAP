import { describe, expect, it } from "vitest";
import { ImportCustomSitesSchema } from "@omnikit/shared";
import {
  browserBookmarks,
  parseBookmarks,
  selectionBody,
  FILE_LIMIT,
} from "@/lib/hub/bookmarks";
const site = {
  name: "One",
  url: "https://example.org",
  description: "说明",
  tags: ["文档"],
  category: "dev" as const,
};
const html = (src: string) =>
  "<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>" + src + "</DL><p>";
describe("浏览器和 EMIMAP 书签互通", () => {
  it("解码实体、嵌套栏与 Firefox 标签，按规范地址去重但保留路径大小写", () => {
    const data = parseBookmarks(
      html(
        '<DT><H3>研究 &amp; 发现</H3><DL><p><DT><H3>地图</H3><DL><DT><A HREF="HTTPS://Example.ORG:443/Atlas?a=1&amp;b=2" ICON="data:image/png,ignored" TAGS="地理,地图">A &amp; <b>B</b></A>' +
          '<DT><a href="https://example.org/Atlas?a=1&amp;b=2">重复</a></DL>' +
          '<DT><A HREF="https://example.org/atlas?a=1&amp;b=2">国际</A></DL>' +
          '<DT><A HREF="https://example.org/"> </A>',
      ),
    );
    expect([
      data.format,
      data.duplicates,
      data.skipped,
      data.rows.length,
    ]).toEqual(["html", 1, 0, 3]);
    expect(data.rows[0]?.site).toMatchObject({
      name: "A & B",
      url: "https://example.org/Atlas?a=1&b=2",
      category: "custom",
      tags: ["地图", "研究 & 发现", "地理"],
    });
    expect(data.rows[1]?.site?.tags).toEqual(["研究 & 发现"]);
    expect(data.rows[2]?.site).toMatchObject({ name: "example.org", tags: [] });
    expect(JSON.stringify(data)).not.toContain("data:image");
  });
  it("忽略模板、脚本、内嵌资源和含凭据的目标，单次选择不携带未选内容", () => {
    const data = parseBookmarks(
      html(
        '<script><a href="https://ignore.test">隐藏</a></script><template><a href="https://ignored.example">模板</a></template>' +
          [
            "data:123",
            "javascript:void(0)",
            "file:///docs",
            "mailto:user@example.org",
            "//relative.example",
            "https://a:b@example.org",
            "https://example.org?access_token=private",
            "https://example.org/#/login?api-key=private",
            "https://example.org?signature=private",
            "https://example.org/ok",
            "https://example.org/no",
          ]
            .map((url) => '<DT><a href="' + url + '">文档</a>')
            .join(""),
      ),
    );
    expect(data.skipped).toBe(9);
    expect(data.rows).toHaveLength(2);
    const body = selectionBody(data.rows.slice(0, 1), true);
    expect(body.favoriteUrls).toEqual(["https://example.org/ok"]);
    expect(JSON.stringify(body)).not.toMatch(/private|ignored|\/no/);
    expect(ImportCustomSitesSchema.safeParse(body).success).toBe(true);
  });
  it("HTML 只导出自定义网址和收藏，转义标题与地址，能重新导入", () => {
    const content = browserBookmarks([
      {
        ...site,
        name: '<img src="data:"> & 新的',
        url: "https://example.org/?a=b&c=3",
        isBuiltin: false,
        isFavorite: false,
      },
      {
        ...site,
        name: "内置收藏",
        url: "http://www.example.org/2",
        isBuiltin: true,
        isFavorite: true,
      },
      {
        ...site,
        name: "不需要导出",
        url: "https://builtin.example.org/",
        isBuiltin: true,
        isFavorite: false,
      },
    ]);
    expect(content).toContain("NETSCAPE-Bookmark-file-1");
    expect(content).not.toMatch(/<img|不需要导出|builtin\.example/);
    expect(content).toContain("&amp;c=3");
    const data = parseBookmarks(content);
    expect(data.rows.map((r) => r.site?.name).sort()).toEqual(
      ['<img src="data:"> & 新的', "内置收藏"].sort(),
    );
  });
  it("旧 JSON、仅星标和跨批备份都能恢复，未知版本或异常条目不部分写入", () => {
    expect(parseBookmarks("\uFEFF" + JSON.stringify([site])).rows[0]?.url).toBe(
      site.url + "/",
    );
    const input = {
      version: 2,
      sites: Array.from({ length: 201 }, (_, i) => ({
        ...site,
        url: site.url + "/" + i,
      })),
      favoriteUrls: [site.url + "/17", "https://star.example.org"],
    };
    const data = parseBookmarks(JSON.stringify(input));
    expect(data.rows).toHaveLength(202);
    const batch = selectionBody(data.rows.slice(0, 100), false);
    expect(batch.sites).toHaveLength(100);
    expect(batch.favoriteUrls).toEqual([site.url + "/17"]);
    expect(() => selectionBody(data.rows, false)).toThrow();
    expect(selectionBody(data.rows.slice(-1), false)).toEqual({
      sites: [],
      favoriteUrls: ["https://star.example.org/"],
    });
    expect(() =>
      parseBookmarks(JSON.stringify({ ...input, version: 4 })),
    ).toThrow(/版本/);
    expect(() =>
      parseBookmarks(JSON.stringify([site, { ...site, url: "about:blank" }])),
    ).toThrow(/第 2 项/);
    expect(() =>
      parseBookmarks(JSON.stringify([{ ...site, name: "\u0000" }])),
    ).toThrow();
  });
  it("拒绝过大、层级过深、无项目和超出条数的文件，长 Unicode 名不会截断代理对", () => {
    expect(() => parseBookmarks(" ".repeat(FILE_LIMIT + 1))).toThrow(/MiB/);
    expect(() => parseBookmarks(html("<dl>".repeat(120)))).toThrow(/层/);
    expect(() => parseBookmarks("<html><body>无网址</body></html>")).toThrow();
    expect(() =>
      parseBookmarks(html('<a href="https://example.org/">a</a>'.repeat(5001))),
    ).toThrow(/5,?000/);
    const title = "🌐".repeat(80);
    const { rows } = parseBookmarks(
      html('<a href="https://example.org/">x' + title + "</a>"),
    );
    expect(rows[0]?.site?.name.length).toBeLessThanOrEqual(60);
    expect(rows[0]?.site?.name).toMatch(/^x🌐+$/u);
  });
});
