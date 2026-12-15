import { test, expect } from "vitest";
import { mkdtemp, writeFile, rm, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { checkBinary, version } from "@/lib/releases";
import { checkedBrief } from "@/lib/news/desktop-site";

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
