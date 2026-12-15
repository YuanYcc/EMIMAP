import { Activity, Cpu, HardDrive, Layers3, MemoryStick } from "lucide-react";
import type { BenchmarkResult } from "@/lib/bench/protocol";
import type { Hardware } from "@/lib/bench/hardware";
import { number } from "@/lib/bench/measure";

export const suites = [
  {
    id: "cpu",
    label: "CPU 单线程",
    detail: "预热后固定整数运算",
    unit: "M 次/秒",
    icon: Cpu,
    field: "cpuRate",
  },
  {
    id: "cpuMulti",
    label: "CPU 并行",
    detail: "至多 4 线程 · 含启动",
    unit: "M 次/秒",
    icon: Activity,
    field: "multiRate",
  },
  {
    id: "graphics",
    label: "浏览器图形",
    detail: "离屏着色与同步读回",
    unit: "帧/秒",
    icon: Layers3,
    field: "graphicsRate",
  },
  {
    id: "memory",
    label: "内存复制",
    detail: "32 MiB 连续复制 32 次",
    unit: "MiB/秒",
    icon: MemoryStick,
    field: "memoryRate",
  },
  {
    id: "storage",
    label: "浏览器存储",
    detail: "刷新 16 MiB 临时文件",
    unit: "MiB/秒",
    icon: HardDrive,
    field: "storageRate",
  },
] as const;
export function measuredFields(rows: BenchmarkResult[]): Hardware {
  const scores: Hardware = {};
  for (const suite of suites) {
    const entry = rows.find((r) => r.metric === suite.id);
    if (entry)
      scores[suite.field] = number.format(entry.value) + " " + suite.unit;
  }
  return scores;
}
