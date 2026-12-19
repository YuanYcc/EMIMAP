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
} as const;
export type OrbitState = keyof typeof orbitNotes;
export const agentStates = {
  live: "实时",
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
export interface Integration {
  state: OrbitState;
  checkedAt: string;
  latencyMs?: number;
  agents: Array<{
    name: string;
    status: keyof typeof agentStates;
    verdict: keyof typeof forecasts;
    remaining?: number;
    updated?: string;
    reset?: string;
    samples: number;
  }>;
  quota?: keyof typeof forecasts;
  queue: {
    state: OrbitState;
    writable: boolean;
    total: number;
    jobs: Array<{
      project: string;
      priority: number;
      reserved: number;
      status: keyof typeof jobStates;
      mode: string;
    }>;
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
