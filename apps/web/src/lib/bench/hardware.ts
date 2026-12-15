import { z } from "zod";
import { UnifiedAIChatRequestSchema } from "@omnikit/shared";

export const labels = {
  device: "设备型号",
  linkPlatform: "连接设备类型",
  linkGoal: "连接目标",
  linkIssue: "当前现象",
  linkProgress: "排查进度",
  usbAccess: "USB 选择状态",
  os: "系统版本",
  cpu: "处理器",
  cores: "物理核心",
  threads: "逻辑处理器",
  gpu: "显示适配器",
  driver: "驱动版本",
  display: "屏幕输出",
  memory: "物理内存（GiB）",
  available: "可用内存（GiB）",
  modules: "内存条",
  disks: "物理磁盘",
  systemVolume: "系统卷容量（GiB）",
  free: "系统卷剩余（GiB）",
  soc: "芯片平台",
  storage: "应用数据卷",
  battery: "电池状态",
  sensors: "传感器",
  browser: "运行环境",
  arch: "指令集",
  reportedCores: "可用逻辑线程",
  reportedMemory: "浏览器内存估计",
  viewport: "屏幕逻辑尺寸",
  renderer: "图形渲染器",
  frameRate: "页面刷新采样",
  webgl: "图形接口",
  quota: "站点存储额度",
  cpuRate: "单线程实测",
  multiRate: "并行实测",
  graphicsRate: "图形实测",
  storageRate: "写入实测",
  memoryRate: "内存复制实测",
} as const;
export type HardwareKey = keyof typeof labels;
const keys = Object.keys(labels) as [HardwareKey, ...HardwareKey[]];
const entry = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);
export const hardwareSchema = z.partialRecord(z.enum(keys), entry);
export type Hardware = Partial<Record<HardwareKey, string>>;
export const interpretSchema = UnifiedAIChatRequestSchema.pick({
  provider: true,
  model: true,
  baseUrl: true,
  apiKey: true,
})
  .extend({
    localModel: z
      .string()
      .regex(/^[\w.:/-]{1,90}$/)
      .optional(),
    hardware: hardwareSchema.refine(
      (x) => Object.keys(x).length > 0,
      "请先选择硬件字段",
    ),
  })
  .strict();
export type Interpretation = {
  content: string;
  model: string;
  via: "local" | "personal";
};
export function hardwareText(hardware: Hardware) {
  return keys
    .flatMap((k) => (hardware[k] ? [labels[k] + "  " + hardware[k]] : []))
    .join("\n");
}
export function cleanHardware(raw: Record<string, unknown>): Hardware {
  const data: Hardware = {};
  for (const key of keys) {
    const field = raw[key];
    if (typeof field !== "string") continue;
    const value = field
      .replace(/[\p{Cc}\p{Cf}]/gu, " ")
      .trim()
      .slice(0, 256);
    if (value) data[key] = value;
  }
  return data;
}

export function localChecks(data: Hardware) {
  const tips: string[] = [];
  const left = Number(data.free);
  if (
    Number.isFinite(left) &&
    (left < 10 || left / Number(data.systemVolume) < 0.1)
  )
    tips.push("系统卷余量较小，建议先核对可用空间，暂缓存储写入测试。");
  if (Number(data.available) / Number(data.memory) < 0.1)
    tips.push("可用内存不足一成，关闭暂时不用的应用后再测。");
  if (
    /swiftshader|llvmpipe|software|basic display|基本显示/i.test(
      [data.renderer, data.gpu].join(" "),
    )
  )
    tips.push("检测到软件渲染或通用适配器，图形成绩无法代表独立显卡性能。");
  if (data.webgl === "未开放")
    tips.push("当前环境未开放 WebGL 2，可继续运行 CPU、内存及支持的存储测试。");
  if (data.reportedCores === "1")
    tips.push("页面只获得一个逻辑线程，并行测试可能受浏览器隔离策略影响。");
  return tips;
}
