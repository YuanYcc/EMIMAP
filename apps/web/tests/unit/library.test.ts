import { describe, expect, it } from "vitest";
import {
  archiveText,
  parseArchive,
  entrySchema,
  planImport,
  entryKey,
  type Entry,
  type Article,
} from "@/lib/library/model";
import { asMarkdown, changesSince, filterLibrary } from "@/lib/library/report";

const now = "2026-10-21T23:59:00.000Z";
const place = {
  name: "伦敦",
  latitude: 51.5074,
  longitude: -0.1278,
  country: "英国",
  timezoneEstimate: "错值",
  personalKey: "private-test",
};
const entry = entrySchema.parse({
  id: "a".repeat(32),
  revision: "b".repeat(32),
  project: "观察",
  title: "伦敦节点",
  note: "访问记录",
  tags: ["欧洲"],
  pinned: false,
  createdAt: now,
  updatedAt: now,
  source: { kind: "place", point: place },
});
const article: Article = {
  title: "新闻 & <script>内容",
  topic: "经济与贸易",
  url: "https://example.org/story/(one)",
  date: "2026-10-05",
  publisher: "示例",
  regions: ["GB"],
  source: "时事索引",
  creditUrl: "https://example.org/calendar",
  author: "测试作者",
  dateType: "event",
  pickedBy: "rules",
  reason: "共同事件",
};
const brief: Entry = {
  ...entry,
  id: "c".repeat(32),
  source: {
    kind: "brief",
    regions: ["GB"],
    generatedAt: now,
    range: 7,
    candidates: 2,
    summary: "对比材料",
    articles: [article],
    selection: "rules",
  },
};

describe("项目资料的可移植格式", () => {
  it("往返保留必要字段，时间从坐标复算，剔除多余数据", () => {
    const raw = archiveText([entry, brief]);
    expect(raw).not.toContain("private-test");
    expect(raw).not.toContain("错值");
    expect(parseArchive(raw)).toEqual([entry, brief]);
    const imported = JSON.parse(raw);
    imported.items[1].source.apiKey = "private-test";
    expect(
      JSON.stringify(parseArchive(JSON.stringify(imported))),
    ).not.toContain("private-test");
  });
  it("拒绝坏版本、无效日期、越界坐标、重复 ID 和带凭据链接", () => {
    const archive = JSON.parse(archiveText([entry]));
    expect(() =>
      parseArchive(JSON.stringify({ ...archive, version: 999 })),
    ).toThrow();
    expect(() =>
      parseArchive(JSON.stringify({ ...archive, items: [entry, entry] })),
    ).toThrow();
    expect(
      entrySchema.safeParse({ ...entry, updatedAt: "2026-13-31" }).success,
    ).toBe(false);
    expect(
      entrySchema.safeParse({
        ...entry,
        source: { kind: "place", point: { ...place, latitude: 91 } },
      }).success,
    ).toBe(false);
    for (const url of [
      "file:///private",
      "data:,a",
      "https://a:b@example.org",
      "javascript:void(0)",
      "https://example.org?api_key=private-test",
    ]) {
      expect(
        entrySchema.safeParse({
          ...entry,
          source: { kind: "article", item: { ...article, url } },
        }).success,
      ).toBe(false);
    }
  });
  it("在项目内合并同一素材，保留分歧，允许跨项目和多时点简报", () => {
    const other = { ...entry, id: "d".repeat(32) };
    const moved = { ...other, project: "出行", id: "e".repeat(32) };
    const later = {
      ...brief,
      id: "f".repeat(32),
      source: { ...brief.source, generatedAt: "2026-10-22T23:59:00.000Z" },
    } as Entry;
    const plan = planImport(
      [entry, brief],
      [other, moved, { ...entry, title: "旧版" }, later],
    );
    expect(plan.additions).toEqual([moved, later]);
    expect(plan.skipped).toBe(2);
    expect(entryKey(other)).toBe(entryKey(entry));
    expect(entryKey(moved)).not.toBe(entryKey(entry));
    expect(entryKey(brief)).not.toBe(entryKey(later));
  });
  it("组合查找包含原文、来源、标签和备注，导出转义 Markdown", () => {
    expect(filterLibrary([entry, brief], "欧洲 访问")).toHaveLength(2);
    expect(filterLibrary([entry, brief], "作者 ECON")).toHaveLength(0);
    expect(filterLibrary([entry, brief], "测试作者 经济")).toEqual([brief]);
    const text = asMarkdown([
      {
        ...brief,
        title: "![坏图片](https://example.org)",
        note: "# 测试\n<script>bad</script>",
      },
    ]);
    expect(text).toContain("https://example.org/calendar");
    expect(text).toContain("CC BY-SA 4.0");
    expect(text).toContain("测试作者");
    expect(text).not.toContain("<script>");
    expect(text).not.toContain("![坏图片]");
    expect(text).toContain("事件");
  });
  it("比较入选报道以原文链接为准，改标题不会被统计为新增", () => {
    const old = { ...article, url: "https://example.org/old" };
    const recent = { ...article, url: "https://example.org/new" };
    const diff = changesSince(
      [article, old],
      [{ ...article, title: "新标题" }, recent],
    );
    expect(diff.added).toEqual([recent]);
    expect(diff.dropped).toEqual([old]);
    expect(diff.retained).toBe(1);
  });
});

describe("资料交接边界", () => {
  it("备份体积按 UTF-8 编码计，未超条数的大文件也不能意外写入", () => {
    const items = Array.from({ length: 500 }, (_, i) => ({
      ...entry,
      id: i.toString(16).padStart(32, "0"),
      source: { kind: "note" as const },
      note: "中".repeat(6000),
    }));
    expect(() => planImport([], items)).toThrow("8 MiB");
    expect(() => parseArchive(archiveText(items))).toThrow("8 MiB");
    expect(() => planImport(items, [{ ...entry, id: "f".repeat(32) }])).toThrow(
      "500",
    );
  });
  it("恢复闭合行程保留所选单位和返回段，省略单位的早期备份按千米读取", () => {
    const route = {
      kind: "route",
      mode: "loop",
      points: [place, { ...place, name: "东站", longitude: 0.5 }],
    };
    const km = entrySchema.parse({ ...entry, source: route });
    const mi = entrySchema.parse({
      ...entry,
      source: { ...route, unit: "mi" },
    });
    expect(asMarkdown([km])).toContain(" km");
    const output = asMarkdown(parseArchive(archiveText([mi])));
    expect(output).toContain(" mi");
    expect(output).toContain("2 → 1");
    expect(output).toContain("大圆距离");
    expect(entryKey(km)).toEqual(entryKey(mi));
  });
});
