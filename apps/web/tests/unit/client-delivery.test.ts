import { test, expect, vi } from "vitest";
import { mkdtemp, readFile, writeFile, rm, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { checkBinary, version } from "@/lib/releases";
import { releaseLine, sourceAgent } from "@/lib/version";
import { CountryIndexRequest } from "@omnikit/shared";
import {
  checkedBrief,
  checkedIndex,
  connectedNews,
} from "@/lib/news/desktop-site";

test("工作区、客户端与部署默认值标注同一版，独立包与声明相符", async () => {
  const text = (file: string) =>
    readFile(new URL("../../../../" + file, import.meta.url), "utf8");
  for (const file of [
    "package.json",
    "packages/shared/package.json",
    "apps/desktop/package.json",
  ])
    expect(JSON.parse(await text(file)).version, file).toBe(version);
  expect(await text("apps/desktop/preload.cjs")).toContain(
    'version: "' + version + '"',
  );
  expect(await text("apps/android/AndroidManifest.xml")).toContain(
    'android:versionName="' + version + '"',
  );
  expect(await text("apps/jimi-desktop/src/JimiMaster.csproj")).toContain(
    "<Version>" + version + "</Version>",
  );
  for (const file of [".env.example", "docker-compose.yml"])
    expect(await text(file), file).toContain("emimap-web:" + version);
  expect(sourceAgent).toContain("EMIMAP/" + releaseLine);
  const jimi = JSON.parse(
    await text("apps/web/public/downloads/jimi-release.json"),
  );
  expect(
    await checkBinary(join(process.cwd(), "public/downloads"), "jimi", jimi),
  ).toEqual(jimi);
});

test("只展示当前版本且大小与摘要均匹配的客户端", async () => {
  const dir = await mkdtemp(join(tmpdir(), "emimap-downloads-"));
  try {
    const sample = Buffer.from("test bytes");
    const file = "EMIMAP-" + version + "-android.apk";
    await writeFile(join(dir, file), sample);
    const good = {
      file,
      version,
      size: sample.length,
      sha256: createHash("sha256").update(sample).digest("hex"),
      certificate: "1".repeat(64),
    };
    expect(await checkBinary(dir, "android", good)).toEqual(good);
    for (const patch of [
      { version: "old" },
      { size: 1 },
      { sha256: "0".repeat(64) },
      { file: "../" + file },
      { certificate: undefined },
    ])
      expect(
        await checkBinary(dir, "android", { ...good, ...patch }),
      ).toBeUndefined();
    expect(await checkBinary(dir, "windows", good)).toBeUndefined();
    const jimi = {
      file: "JimiMaster-" + version + "-win-x64.zip",
      size: good.size,
      version,
      sha256: good.sha256,
    };
    await writeFile(join(dir, jimi.file), sample);
    expect(await checkBinary(dir, "jimi", jimi)).toEqual(jimi);
    expect(await checkBinary(dir, "windows", jimi)).toBeUndefined();
    expect(await checkBinary(dir, "jimi", good)).toBeUndefined();
    await writeFile(join(dir, jimi.file), Buffer.alloc(sample.length));
    expect(await checkBinary(dir, "jimi", jimi)).toBeUndefined();
    const temp = join(dir, file + ".tmp");
    await writeFile(temp, Buffer.alloc(sample.length));
    await rename(temp, join(dir, file));
    expect(await checkBinary(dir, "android", good)).toBeUndefined();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("拒绝服务器返回不相关的简报、非网页链接和未授权模型结果", () => {
  const query = { useAI: false, range: 30 as const, regions: ["JP"] };
  const item = {
    id: "d9edceef29cc3f2fe0",
    date: "2026-10-09T00:00:00.000Z",
    dateType: "event",
    source: "test",
    title: "测试",
    url: "https://news.invalid/1",
    publisher: "example",
    topic: "分类",
    regions: ["JP"],
    reason: "测试",
    pickedBy: "rules",
  };
  const data = {
    regions: ["JP"],
    range: 30,
    generatedAt: item.date,
    candidates: 1,
    articles: [item],
    receipts: [],
    ai: { used: false, note: "测试" },
    situation: { kind: "single", summary: "测试", evidenceIds: [] },
  };
  expect(checkedBrief(data, query).articles).toHaveLength(1);
  expect(() => checkedBrief({ ...data, regions: ["CN"] }, query)).toThrow();
  expect(() =>
    checkedBrief(
      { ...data, articles: [{ ...item, url: "javascript:invalid" }] },
      query,
    ),
  ).toThrow();
  expect(() =>
    checkedBrief({ ...data, articles: [{ ...item, regions: ["DE"] }] }, query),
  ).toThrow();
  expect(() =>
    checkedBrief({ ...data, ai: { used: true, note: "test" } }, query),
  ).toThrow();
});
test("桌面端向站点请求公开索引时不携带个人模型、凭据、搜索设置或新闻授权", async () => {
  const dir = await mkdtemp(join(tmpdir(), "emimap-news-"));
  const config = join(dir, "settings.json");
  const settings = {
    version: 1,
    id: "4".repeat(64),
    server: "https://example.org",
    news: true,
  };
  const input = {
    regions: ["JP", "BR"],
    range: 30 as const,
    useAI: true,
    model: "private-model",
    apiKey: "sensitive-test-value",
    baseUrl: "https://api.example.org",
    search: { provider: "brave" as const, apiKey: "test-search" },
  };
  const date = new Date().toISOString();
  const item = {
    id: "abcdef123456789123",
    title: "A new policy in Japan",
    regions: ["JP"],
    date,
    dateType: "published",
    publisher: "新闻来源",
    topic: "治理与法治",
    source: "测试来源",
    url: "https://example.org/article",
  };
  const data = {
    regions: input.regions,
    range: input.range,
    generatedAt: date,
    truncated: false,
    receipts: [{ source: "示例索引", state: "cache", fetchedAt: date }],
    items: [item],
  };
  const calls: { url: string; options: RequestInit }[] = [];
  try {
    await writeFile(config, JSON.stringify(settings));
    vi.stubEnv("EMIMAP_DESKTOP", "1");
    vi.stubEnv("EMIMAP_DESKTOP_PREFERENCES", config);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, options: RequestInit) => {
        calls.push({ url, options });
        return Response.json({ ok: true, data });
      }),
    );
    for (const variant of [
      input,
      {
        regions: input.regions,
        range: input.range,
        useAI: true,
        localModel: "qwen3:4b",
      },
    ]) {
      const remote = await connectedNews(variant);
      expect(remote).toMatchObject({ host: "example.org", items: [item] });
    }
    expect(calls).toHaveLength(2);
    for (const { url, options } of calls) {
      expect(url).toBe("https://example.org/api/news/index");
      expect(options.redirect).toBe("error");
      expect(new Headers(options.headers).has("cookie")).toBe(false);
      expect(JSON.parse(String(options.body))).toEqual({
        regions: input.regions,
        range: input.range,
      });
      expect(JSON.stringify(options)).not.toMatch(
        /sensitive-test-value|private-model|test-search|qwen3|api\.example\.org/,
      );
    }
    expect(CountryIndexRequest.safeParse(input).success).toBe(false);
    for (const patch of [
      { items: [item, item] },
      { items: [{ ...item, regions: ["DE"] }] },
      { receipts: [] },
      { items: [{ ...item, url: "https://localhost/news" }] },
      { regions: ["BR", "JP"] },
    ]) {
      expect(() => checkedIndex({ ...data, ...patch }, input)).toThrow();
    }
    await writeFile(config, JSON.stringify({ ...settings, news: false }));
    expect(await connectedNews(input)).toBeUndefined();
    expect(calls).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});
