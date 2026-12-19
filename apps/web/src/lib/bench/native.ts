import { z } from "zod";

// Portable performance-only records. No generic metadata or device fields.
// Java and .NET export raw rates, never formatted or locale-dependent strings.
const positive = z.number().min(1e-6).max(1e9);
const header = {
  format: z.literal("emimap.native-bench"),
  version: z.literal(1),
  at: z.number().int().positive().max(253402300799999),
};
const android = z.strictObject({
  ...header,
  suite: z.literal("Android-1"),
  // Android history written before 0.5 did not record worker count.
  workers: z.number().int().min(1).max(4).nullable(),
  compatibility: z.null(),
  rates: z
    .strictObject({
      cpu: positive.nullable(),
      parallel: positive.nullable(),
      memory: positive.nullable(),
      graphics: positive.nullable(),
      write: positive.nullable(),
      read: z.null(),
    })
    .refine((r) => Object.values(r).some((v) => v !== null)),
});
const jimi = z.strictObject({
  ...header,
  suite: z.literal("Jimi-1"),
  workers: z.number().int().min(1).max(8),
  compatibility: z.boolean(),
  rates: z
    .strictObject({
      cpu: positive,
      parallel: positive,
      memory: positive,
      graphics: z.null(),
      write: positive.nullable(),
      read: positive.nullable(),
    })
    .refine((r) => (r.write === null) === (r.read === null)),
});
export const nativeFile = z.discriminatedUnion("suite", [android, jimi]);
export type NativeSample = z.infer<typeof nativeFile>;

const fields = {
  cpu: ["CPU 单线程", "M 次/秒"],
  parallel: ["CPU 并行", "M 次/秒"],
  memory: ["内存复制", "MiB/秒"],
  graphics: ["离屏图形", "帧/秒"],
  write: ["临时文件写入", "MiB/秒"],
  read: ["临时文件读取", "MiB/秒"],
} as const;
export const nativeName = (r: NativeSample) =>
  r.suite === "Android-1" ? "Android" : "基米大师";
export function nativeCaption(r: NativeSample) {
  return [
    r.suite,
    ...(r.suite === "Jimi-1" ? [r.compatibility ? "兼容环境" : "Windows"] : []),
    r.workers === null ? "并发数未记录" : r.workers + " 个并行任务",
    new Date(r.at).toISOString().slice(0, 19).replace("T", " ") + " UTC",
  ].join(" · ");
}

export function canCompareNative(a: NativeSample, b: NativeSample) {
  return a.suite === b.suite && a.compatibility === b.compatibility;
}

const rateFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const changeFormat = new Intl.NumberFormat("zh-CN", {
  style: "percent",
  signDisplay: "exceptZero",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function rate(value: number | null, unit: string) {
  if (value === null) return "无读数";
  return (
    (value < 0.01 ? value.toPrecision(3) : rateFormat.format(value)) +
    " " +
    unit
  );
}

export function nativeRows(r: NativeSample, ref?: NativeSample) {
  if (ref && !canCompareNative(r, ref))
    throw new Error("请使用同套件和相同运行环境的测试文件。");
  const keys: (keyof typeof fields)[] =
    r.suite === "Android-1"
      ? ["cpu", "parallel", "memory", "graphics", "write"]
      : ["cpu", "parallel", "memory", "write", "read"];
  return keys.map((key) => {
    const [label, unit] = fields[key];
    const current = r.rates[key],
      previous = ref?.rates[key] ?? null;
    let delta: string | undefined;
    if (ref) {
      if (current === null || previous === null) delta = "缺少读数";
      else if (
        key === "parallel" &&
        (!r.workers || !ref.workers || r.workers !== ref.workers)
      ) {
        delta = !r.workers || !ref.workers ? "并发数未知" : "并发数不同";
      } else delta = changeFormat.format((current - previous) / previous);
    }
    return {
      key,
      label,
      value: rate(current, unit),
      previous: ref ? rate(previous, unit) : undefined,
      delta,
    };
  });
}
