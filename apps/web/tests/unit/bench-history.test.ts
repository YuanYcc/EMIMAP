import { describe, expect, it } from "vitest";
import type { BenchmarkResult } from "@/lib/bench/protocol";
import {
  historyJson,
  parseReference,
  statsFor,
  environmentMatch,
  delta,
} from "@/lib/bench/history";
const sample: BenchmarkResult = {
  id: "a",
  at: "2026-03-01T00:00:00.000Z",
  value: 92,
  durationMs: 70,
  metric: "cpu",
  environment: {
    os: "Linux",
    browser: "Firefox",
    cores: 4,
    renderer: "private-device",
    memory: 8,
  },
};
const rows = [150, 80, 70, 100].map((value, i) => ({
  ...sample,
  id: "id" + i,
  value,
}));
describe("跑分统计和本机对照", () => {
  it("中位数、样本变异系数与范围仅用于相同负载，样本不足时不编造稳定性", () => {
    const summary = statsFor(rows);
    expect(summary).toMatchObject({ median: 90, min: 70, max: 150, count: 4 });
    expect(summary?.cv).toBeCloseTo(35.5903, 3);
    expect(statsFor([sample])?.cv).toBeUndefined();
    expect(statsFor([sample, sample, sample])?.cv).toBe(0);
    expect(statsFor([sample, ...rows])?.median).toBe(92);
    expect(statsFor([])).toBeUndefined();
    expect(
      statsFor([sample, { ...sample, metric: "graphics" }]),
    ).toBeUndefined();
    expect(rows.map((r) => r.value)).toEqual([150, 80, 70, 100]);
    expect(delta(80, 100)).toBeCloseTo(-20);
    expect(delta(15, 0)).toBeUndefined();
  });
  it("对照文件隐藏硬件信息须明确标出无法核对，环境改变也给出提示", () => {
    expect(environmentMatch(rows)).toBe("consistent");
    expect(
      environmentMatch([...rows, { ...sample, environment: undefined }]),
    ).toBe("missing");
    expect(
      environmentMatch([
        ...rows,
        { ...sample, environment: { ...sample.environment!, browser: "Edge" } },
      ]),
    ).toBe("different");
    expect(
      environmentMatch([
        ...rows,
        { ...sample, environment: { ...sample.environment!, cores: 8 } },
      ]),
    ).toBe("different");
    expect(
      environmentMatch([
        { ...sample, metric: "graphics" },
        {
          ...sample,
          metric: "graphics",
          environment: { ...sample.environment!, renderer: "another" },
        },
      ]),
    ).toBe("different");
  });
  it("默认导出不含环境、额外字段或榜单信息，支持读取已有格式和显式保留环境的文件", () => {
    const extra = { ...sample, secret: "not-in-backup", proof: 192 };
    const plain = historyJson([extra], false);
    expect(plain).not.toMatch(
      /private-device|Firefox|environment|not-in-backup|proof/,
    );
    expect(parseReference(plain)).toEqual([
      { ...sample, environment: undefined },
    ]);
    const full = historyJson([extra], true);
    expect(full).toContain("private-device");
    expect(full).not.toContain("not-in-backup");
    expect(parseReference("\uFEFF" + full)).toEqual([sample]);
    expect(parseReference(JSON.stringify(rows))).toEqual(rows);
  });
  it("拒绝损坏、异常数值、重复项和超大文件，不裁剪错误记录", () => {
    for (const invalid of [
      [],
      [...rows, sample, sample],
      [sample, { ...sample, metric: "new" }],
      [{ ...sample, value: 0 }],
      [{ ...sample, value: 1e300 }],
      Array(41).fill(sample),
    ]) {
      expect(() => parseReference(JSON.stringify(invalid))).toThrow();
    }
    expect(() => parseReference(" ".repeat(262145))).toThrow(/256 KiB/);
    expect(() => parseReference("[3")).toThrow(/记录/);
  });
});
