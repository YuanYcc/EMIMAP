import type { Metric } from "./protocol";

export const metricLabels = {
  cpu: { label: "CPU 单线程", unit: "M 次/秒" },
  cpuMulti: { label: "CPU 并行", unit: "M 次/秒" },
  graphics: { label: "浏览器图形", unit: "帧/秒" },
  memory: { label: "内存复制", unit: "MiB/秒" },
  storage: { label: "浏览器存储", unit: "MiB/秒" },
} as const satisfies Record<Metric, { label: string; unit: string }>;
