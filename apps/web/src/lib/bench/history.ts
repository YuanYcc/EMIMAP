import { resultSchema, type BenchmarkResult } from "./protocol";

export const REFERENCE_BYTES = 256 * 1024;
export class HistoryError extends Error {}
export function historyJson(
  history: BenchmarkResult[],
  includeEnvironment: boolean,
) {
  return JSON.stringify(
    history.map((row) => {
      const { environment, ...result } = resultSchema.parse(row);
      return includeEnvironment ? { ...result, environment } : result;
    }),
    null,
    2,
  );
}

// 对照文件只参与视图统计，不恢复到本机成绩、不供 AI 或榜单提交。
export function parseReference(raw: string): BenchmarkResult[] {
  if (
    raw.length > REFERENCE_BYTES ||
    new TextEncoder().encode(raw).length > REFERENCE_BYTES
  )
    throw new HistoryError("对照文件不能超过 256 KiB。");
  try {
    const data = JSON.parse(raw.replace(/^\uFEFF/, ""));
    if (!Array.isArray(data) || !data.length || data.length > 40)
      throw new Error();
    const rows = data.map((r) => resultSchema.parse(r));
    if (
      new Set(rows.map((r) => r.id)).size !== rows.length ||
      rows.some((r) => r.value > 1e12 || r.value < 1e-8 || r.durationMs > 1e6)
    )
      throw new Error();
    return rows;
  } catch {
    throw new HistoryError(
      "记录无法核对，请选择由 EMIMAP 导出的 1 到 40 条浏览器测试记录。",
    );
  }
}

export function environmentMatch(rows: BenchmarkResult[]) {
  const environments = rows.map((r) => r.environment);
  const known = environments.filter((e) => e !== undefined);
  const keys = known.map((e) =>
    JSON.stringify([e.os, e.browser, e.cores, e.memory, e.renderer]),
  );
  if (new Set(keys).size > 1) return "different";
  if (
    !rows.length ||
    known.length !== rows.length ||
    rows.some((r) => {
      const env = r.environment;
      return (
        !env?.cores ||
        !env.browser ||
        env.browser === "未识别" ||
        !env.os ||
        env.os === "未识别" ||
        (r.metric === "graphics" && !env.renderer)
      );
    })
  )
    return "missing";
  return "consistent";
}

export function delta(value: number, baseline: number) {
  const percent = (value / baseline - 1) * 100;
  return baseline > 0 && Number.isFinite(percent) ? percent : undefined;
}

// 按同种负载计算。用最大值归一化后再算样本标准差，避免绝对数值过大产生溢出。
export function statsFor(rows: BenchmarkResult[]) {
  const n = rows.length;
  if (
    !n ||
    rows.some(
      (row) =>
        row.metric !== rows[0]?.metric ||
        !Number.isFinite(row.value) ||
        row.value <= 0,
    )
  )
    return;
  const values = rows.map((r) => r.value).sort((a, b) => a - b);
  const min = values[0]!,
    max = values[n - 1]!;
  const lo = values[Math.floor((n - 1) / 2)]!,
    hi = values[Math.floor(n / 2)]!;
  const median = lo + (hi - lo) / 2;
  const ratios = values.map((v) => v / max);
  const mean = ratios.reduce((a, b) => a + b, 0) / n;
  const cv =
    n >= 3
      ? (Math.sqrt(
          ratios.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (n - 1),
        ) /
          mean) *
        100
      : undefined;
  return { count: n, median, min, max, cv };
}

export function chronological(rows: BenchmarkResult[]) {
  // 历史按最新在前存储。时间戳相同时保留测量先后。
  return [...rows]
    .reverse()
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
