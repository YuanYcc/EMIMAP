import { metricLabels } from "@/lib/bench/labels";
import { Activity, Cpu, HardDrive, Layers3, MemoryStick } from "lucide-react";
import type { BenchmarkResult } from "@/lib/bench/protocol";
import type { Hardware } from "@/lib/bench/hardware";
import { number } from "@/lib/bench/measure";

export const suites = [
  {
    id: "cpu",
    ...metricLabels.cpu,
    detail: "预热后固定整数运算",
    icon: Cpu,
    field: "cpuRate",
  },
  {
    id: "cpuMulti",
    ...metricLabels.cpuMulti,
    detail: "至多 4 线程 · 含启动",
    icon: Activity,
    field: "multiRate",
  },
  {
    id: "graphics",
    ...metricLabels.graphics,
    detail: "离屏着色与同步读回",
    icon: Layers3,
    field: "graphicsRate",
  },
  {
    id: "memory",
    ...metricLabels.memory,
    detail: "32 MiB 连续复制 32 次",
    icon: MemoryStick,
    field: "memoryRate",
  },
  {
    id: "storage",
    ...metricLabels.storage,
    detail: "刷新 16 MiB 临时文件",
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
