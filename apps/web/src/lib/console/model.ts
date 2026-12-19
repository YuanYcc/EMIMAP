import { z } from "zod";
import type { HealthReport, SourceReceipt } from "@omnikit/shared";

export const manualJobSchema = z
  .object({
    project: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(
        /^[\p{L}\p{M}\d ._()-]+$/u,
        "使用项目简称，不要包含网址、密钥或文件路径",
      ),
    type: z.enum(["development", "review", "test", "docs", "operations"]),
    priority: z.number().int().min(1).max(5),
    reserved: z.number().int().min(0).max(100),
    minRemaining: z.number().int().min(1).max(100),
    resetsAt: z.iso
      .datetime()
      .transform((s) => new Date(s).toISOString())
      .optional(),
  })
  .strict();
export type ManualJob = z.infer<typeof manualJobSchema>;
export const workTypes: Record<ManualJob["type"], string> = {
  development: "开发",
  review: "评审",
  test: "测试",
  docs: "文档",
  operations: "运维",
};
export const orbitNotes = {
  ready: "已连接",
  disabled: "未配置",
  invalid: "配置无效",
  denied: "访问被拒绝",
  timeout: "连接超时",
  unsupported: "未开放此接口",
  offline: "无法连接",
  bad_data: "响应格式异常",
  partial: "部分接口可用",
  changed: "配额窗口已变化或读数过期，请刷新核对后重新预约",
  conflict: "预约标识已用于其他内容，请核对队列",
  unconfirmed: "未能确认写入结果，请先查看队列，避免重复预约",
} as const;
export type OrbitState = keyof typeof orbitNotes;
export const agentStates = {
  live: "近期读数",
  history: "历史样本",
  unavailable: "暂不可用",
  no_sample: "暂无样本",
  not_detected: "未检测到",
  unknown: "未知",
};
export const forecasts = {
  fits: "预计足够",
  tight: "偏紧",
  exceeds: "可能超额",
  insufficient_data: "样本不足",
  unknown_limit: "额度未知",
  unknown_reset: "重置时间未知",
  unknown_scale: "量纲未知",
  unknown: "未知",
};
export const jobStates = {
  waiting: "等待",
  ready: "就绪",
  ran: "已执行",
  blocked: "受限",
  refused: "已拒绝",
  unknown: "未知",
};
export const orbitWindows = { five_hour: "5 小时", seven_day: "7 天" };
export type OrbitWindow = keyof typeof orbitWindows;
export interface OrbitReading {
  state: "known" | "not_applicable" | "unknown";
  fresh: boolean;
  remaining?: number;
  updated?: string;
  reset?: string;
}

export const blockReasons = {
  missing_reset: "未登记重置时间",
  insufficient_data: "同一周期内的有效样本不足",
  stale: "配额样本已过期或无效",
  unknown_reset: "当前额度重置时间未知",
  unknown_limit: "额度上限未知",
  unknown_scale: "计量单位不明",
  exceeds: "预计用量超出额度",
  threshold: "未达到最低剩余要求",
  budget: "超出项目预留预算",
  capacity: "可分配额度不足",
  unknown: "请在 OrbitRun 核对原因",
};

export interface OrbitJob {
  project: string;
  priority: number;
  reserved: number;
  minRemaining?: number;
  status: keyof typeof jobStates;
  mode: "manual" | "recommended" | "auto" | "unknown";
  type?: ManualJob["type"];
  reset?: string;
  reason?: keyof typeof blockReasons;
}
export interface Integration {
  state: OrbitState;
  checkedAt: string;
  latencyMs?: number;
  agentState: OrbitState;
  agents: Array<{
    name: string;
    status: keyof typeof agentStates;
    verdict: keyof typeof forecasts;
    remaining?: number;
    updated?: string;
    reset?: string;
    samples: number;
    primary?: OrbitWindow;
    windows?: Partial<Record<OrbitWindow, OrbitReading>>;
  }>;
  quotaState: OrbitState;
  quota?: keyof typeof forecasts;
  codexWindow?: Pick<OrbitReading, "reset" | "updated">;
  queue: {
    state: OrbitState;
    writable: boolean;
    idempotent: boolean;
    total: number;
    jobs: OrbitJob[];
    receipt?: OrbitJob;
  };
}
export interface IndexStatus {
  auto: boolean;
  intervalDays: number;
  offline: boolean;
  updating: boolean;
  feeds: Array<
    SourceReceipt & { count: number; checkedAt: string; nextUpdate: string }
  >;
}
export interface ConsoleSnapshot {
  service: HealthReport;
  process: {
    residentMiB: number;
    heapMiB: number;
    cpuPercent: number | null;
    cpuCount: number;
    diskFreeGiB: number | null;
  };
  news: IndexStatus | null;
  orbit: Integration;
}

export const taskSchema = z.object({
  id: z.string().min(1).max(80),
  sourceId: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  due: z.iso.date().optional(),
  project: manualJobSchema.shape.project,
  title: z.string().trim().min(1).max(140),
  note: z.string().max(1800),
  status: z.enum(["todo", "active", "done"]),
  type: manualJobSchema.shape.type,
  priority: manualJobSchema.shape.priority,
  pinned: z.boolean(),
  updatedAt: z.string().datetime(),
});
export type Task = z.infer<typeof taskSchema>;
export const tasksSchema = z
  .array(taskSchema)
  .max(250)
  .refine((a) => new Set(a.map((t) => t.id)).size === a.length);
export const taskStates = { todo: "待处理", active: "进行中", done: "已完成" };
