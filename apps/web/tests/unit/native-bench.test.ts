import { describe, expect, it } from "vitest";
import {
  nativeFile,
  nativeRows,
  canCompareNative,
  nativeCaption,
} from "@/lib/bench/native";
import {
  archiveText,
  entrySchema,
  parseArchive,
  parseLibraryFile,
  planImport,
} from "@/lib/library/model";
import { asMarkdown, filterLibrary } from "@/lib/library/report";
import { android, windows } from "../native-samples";

describe("原生读数文件", () => {
  it("单次文件和资料备份分开处理，保留未完成项与可搜索的量纲", () => {
    for (const sample of [android, windows]) {
      const incoming = parseLibraryFile("\ufeff" + JSON.stringify(sample));
      expect(incoming).toEqual({ kind: "native", sample });
      expect(() => parseArchive(JSON.stringify(sample))).toThrow();
      const item = entrySchema.parse({
        id: "a".repeat(32),
        revision: "c".repeat(32),
        title: "本机",
        note: "",
        pinned: false,
        tags: [],
        project: "维护",
        createdAt: new Date(sample.at).toISOString(),
        updatedAt: new Date(sample.at).toISOString(),
        source: incoming,
      });
      const backup = archiveText([item]);
      expect(parseLibraryFile(backup)).toEqual([item]);
      expect(parseArchive(backup)).toEqual([item]);
      expect(
        planImport([item], [{ ...item, id: "b".repeat(32) }]),
      ).toMatchObject({ skipped: 1 });
      expect(filterLibrary([item], sample.suite + " 内存")).toHaveLength(1);
      const printable = asMarkdown([item]);
      expect(printable).toContain("MiB/秒");
      expect(printable).toContain("120.25");
      expect(printable).toContain(sample.suite);
      expect(printable).not.toMatch(/NaN|Infinity|undefined|null/);
    }
  });
  it("严格核对字段和版本，拒绝设备资料、错误量纲、缺失记录与越界数值", () => {
    const bad = [
      { version: 2 },
      { format: "emimap.library" },
      { suite: "CPU-1" },
      { email: "test@example.org" },
      { workers: 5 },
      { workers: -1 },
      { workers: 1.5 },
      { at: 0 },
      { at: 1e18 },
      { compatibility: false },
      ...[0, -1, 1e250, 1e-250, "1", {}].map((cpu) => ({
        rates: { ...android.rates, cpu },
      })),
      { rates: { ...android.rates, read: 420 } },
      { rates: { ...android.rates, imei: "private" } },
      {
        rates: {
          ...android.rates,
          cpu: null,
          parallel: null,
          memory: null,
          graphics: null,
        },
      },
      { ...windows, workers: null },
      { ...windows, compatibility: null },
      { ...windows, rates: android.rates },
      { ...windows, rates: { ...windows.rates, read: null } },
      { ...windows, rates: { ...windows.rates, cpu: null } },
    ];
    for (const variant of bad)
      expect(() =>
        parseLibraryFile(JSON.stringify({ ...android, ...variant })),
      ).toThrow();
    expect(() =>
      parseLibraryFile(" ".repeat(8192) + JSON.stringify(android)),
    ).toThrow();
  });
  it("兼容层、平台、并发数和旧版缺失并发数均不会导致错误的百分比", () => {
    const latest = nativeFile.parse(android),
      pc = nativeFile.parse(windows);
    if (latest.suite !== "Android-1" || pc.suite !== "Jimi-1")
      throw new Error("套件标记不符");
    const wine = { ...pc, compatibility: true };
    expect(nativeCaption(wine)).toContain("兼容");
    expect(canCompareNative(latest, pc)).toBe(false);
    expect(canCompareNative(pc, wine)).toBe(false);
    expect(() => nativeRows(latest, pc)).toThrow();
    expect(() => nativeRows(pc, wine)).toThrow();
    const older = {
      ...latest,
      at: latest.at - 10000,
      rates: { ...latest.rates, cpu: 100, parallel: 641, graphics: null },
    };
    const rows = nativeRows(latest, older);
    expect(rows.map((row) => row.delta)).toEqual([
      "+20.3%",
      "-50.0%",
      "0.0%",
      "缺少读数",
      "缺少读数",
    ]);
    expect(nativeRows(pc)).toHaveLength(5);
    for (const workers of [null, 2]) {
      expect(nativeRows(latest, { ...older, workers })[1]?.delta).toMatch(
        /并发数/,
      );
    }
    expect(
      nativeRows({ ...latest, workers: null }, { ...older, workers: null })[1]
        ?.delta,
    ).toMatch(/并发数/);
  });
});
