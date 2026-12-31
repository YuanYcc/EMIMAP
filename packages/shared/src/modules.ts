/**
 * 全站模块注册表与阶段规划元数据
 * 统一驱动可回缩导航栏、全局命令面板 (Cmd/Ctrl+K)与首页工作台，按客户端平台筛选工具。
 */

export type ModuleDomainGroup = "workspace" | "ai_explore" | "hardware_cross";

export type DeliveryPhase = 1 | 2 | 3 | 4;

export type ModuleStatus = "active" | "planned";

export interface PlatformModuleMeta {
  id: string;
  href: string;
  name: string;
  englishTag: string;
  group: ModuleDomainGroup;
  phase: DeliveryPhase;
  status: ModuleStatus;
  iconName:
    | "LayoutGrid"
    | "LibraryBig"
    | "PanelsTopLeft"
    | "Compass"
    | "Globe2"
    | "Sparkles"
    | "Cpu"
    | "ShieldCheck"
    | "Smartphone"
    | "Cable";
  executionBoundary:
    | "Web 全功能"
    | "Web + 本地客户端协同"
    | "Windows 原生端核心"
    | "浏览器直传与连接预检";
  summary: string;
  webCapabilities: string[];
  nativeCapabilities: string[];
  techStackNotes: string[];
}

export const MODULE_DOMAIN_LABELS: Record<ModuleDomainGroup, string> = {
  workspace: "枢纽与导引",
  ai_explore: "AI 空间与资源",
  hardware_cross: "硬件检测与跨端",
};

export const PLATFORM_MODULES: PlatformModuleMeta[] = [
  {
    id: "overview",
    href: "/",
    name: "工作台",
    englishTag: "Workspace",
    group: "workspace",
    phase: 1,
    status: "active",
    iconName: "LayoutGrid",
    executionBoundary: "Web 全功能",
    summary: "地图、常用站点与本机工具的快捷入口。",
    webCapabilities: [
      "通过项目控制台按权限查看服务、数据库与缓存状态",
      "可回缩悬停弹出式导航栏与 Cmd/Ctrl + K 全局命令调板",
      "常用站点、国家简报、深浅主题与下载入口",
    ],
    nativeCapabilities: ["桌面工作台可按需打开内置的 Windows 工具"],
    techStackNotes: ["Next.js App Router", "Tailwind CSS v4", "Drizzle ORM"],
  },
  {
    id: "library",
    href: "/library",
    name: "项目资料库",
    englishTag: "Project Library",
    group: "workspace",
    phase: 4,
    status: "active",
    iconName: "LibraryBig",
    executionBoundary: "Web 全功能",
    summary: "按项目整理笔记、地点、行程、简报与资源，回看选读变化并创建任务。",
    webCapabilities: ["本机保存、标签和搜索", "简报对比、测距恢复、转为项目任务", "JSON 备份与 Markdown 交接"],
    nativeCapabilities: ["桌面工作台保存在本机用户资料内"],
    techStackNotes: ["IndexedDB 事务", "版本化导入与合并"],
  },
  {
    id: "console",
    href: "/console",
    name: "项目控制台",
    englishTag: "OrbitRun",
    group: "workspace",
    phase: 4,
    status: "active",
    iconName: "PanelsTopLeft",
    executionBoundary: "Web 全功能",
    summary: "整理项目任务，查看 OrbitRun 配额、队列和服务器运行状态。",
    webCapabilities: ["本地任务和交接摘要", "按权限查看服务与项目队列"],
    nativeCapabilities: ["可选独立 OrbitRun 服务"],
    techStackNotes: ["HTTP API", "角色隔离"],
  },
  {
    id: "hub",
    href: "/hub",
    name: "常用网址导引",
    englishTag: "Navigator Hub",
    group: "workspace",
    phase: 1,
    status: "active",
    iconName: "Compass",
    executionBoundary: "Web 全功能",
    summary:
      "覆盖游戏平台、开发社区、大模型与官方技术文档的可搜索、分类、收藏与自定义导航中心。",
    webCapabilities: [
      "预置 Steam、PlayStation、Xbox、Epic、GitHub、OpenAI、Gemini 等 24 个常用站点",
      "多维度实时搜索、分类过滤、官方来源筛选与星标收藏置顶",
      "支持用户新增/编辑/删除自定义网址及 JSON 书签导入导出",
    ],
    nativeCapabilities: [
      "桌面端本机存储与网页版使用相同的备份格式，可手动迁移",
    ],
    techStackNotes: ["PostgreSQL 持久化", "URL 协议安全校验", "JSON 备份恢复"],
  },
  {
    id: "map",
    href: "/map",
    name: "全球地图",
    englishTag: "Geo Intelligence",
    group: "ai_explore",
    phase: 2,
    status: "active",
    iconName: "Globe2",
    executionBoundary: "Web 全功能",
    summary: "检索地点、测量距离、规划行程，查看国家简报与空间分析。",
    webCapabilities: [
      "地图缩放平移、地名检索、坐标选点和逆地理编码",
      "个人模型地点问答、多国关联判断与至多十条要闻简报",
      "地点收藏、查询历史、多点对比矩阵与 GeoJSON/Markdown 导出",
      "多站行程优化、跨时区排期、逐段时间轴与 ICS 导出",
    ],
    nativeCapabilities: ["桌面端可使用本机模型处理所选站点的公开候选"],
    techStackNotes: [
      "MapLibre GL JS (BSD-3)",
      "OpenStreetMap (ODbL)",
      "Nominatim + Natural Earth",
    ],
  },
  {
    id: "discover",
    href: "/discover",
    name: "AI 资源寻找",
    englishTag: "Resource Agent",
    group: "ai_explore",
    phase: 2,
    status: "active",
    iconName: "Sparkles",
    executionBoundary: "Web 全功能",
    summary:
      "检索正版游戏、开源项目、开发工具和技术文档，核对来源，可选个人模型与扩展搜索。",
    webCapabilities: [
      "展示「需求拆解 → 多源检索 → 官方性核验 → 综合结论」完整轨迹",
      "输出原始链接、版本与来源判断依据，保留不确定状态",
      "支持多轮追问、来源类型筛选与 SSRF 安全抓取防护",
    ],
    nativeCapabilities: ["本机工作台支持同一套索引和个人搜索配置"],
    techStackNotes: [
      "Unified AI Adapter",
      "Multi-Source Search Agent",
      "SafeFetch SSRF Guard",
    ],
  },
  {
    id: "windows-bench",
    href: "/windows-bench",
    name: "电脑检测与跑分",
    englishTag: "Win Benchmark",
    group: "hardware_cross",
    phase: 3,
    status: "active",
    iconName: "Cpu",
    executionBoundary: "Web + 本地客户端协同",
    summary:
      "浏览器 CPU、图形、内存、存储实测，查看历史对比、节点延迟和 CPU 成绩榜。",
    webCapabilities: [
      "Web Worker 单线程和并行计算、WebGL2、内存复制与 OPFS 存储测试",
      "当前站点和已配置区域节点的 HTTP 延迟排名",
      "本机测试历史与同类结果对比，基于一次性挑战的浏览器 CPU 榜单",
    ],
    nativeCapabilities: [
      "使用基米大师读取 CPU 与 GPU 型号、驱动及物理磁盘并执行原生测试",
    ],
    techStackNotes: ["Web Workers + WebGL2", "OPFS", "服务端运算结果校验"],
  },
  {
    id: "jimi-master",
    href: "/jimi-master",
    name: "基米大师",
    englishTag: "Jimi Master",
    group: "hardware_cross",
    phase: 3,
    status: "active",
    iconName: "ShieldCheck",
    executionBoundary: "Windows 原生端核心",
    summary:
      "Windows 原生设备检测与系统管理工具，支持性能实测、网络诊断和受控配置。",
    webCapabilities: [
      "提供 Windows x64 客户端测试包、版本和 SHA-256 校验值",
      "说明设备检测、网络诊断、开发环境检查和本地操作历史",
    ],
    nativeCapabilities: [
      "CIM 硬件信息、IPv4 DNS 与网络适配器配置、开发环境检查与受控 winget 安装",
      "PowerShell/CMD 内置诊断，修改前确认，DNS 快照可恢复，按需请求 UAC",
    ],
    techStackNotes: [
      ".NET 10 WinForms",
      "Windows CIM / PowerShell",
      "DNS 快照与回滚",
    ],
  },
  {
    id: "andmore",
    href: "/andmore",
    name: "手机检测与跑分",
    englishTag: "Andmore",
    group: "hardware_cross",
    phase: 4,
    status: "active",
    iconName: "Smartphone",
    executionBoundary: "Web + 本地客户端协同",
    summary: "查看手机可用配置、页面帧率和本机跑分，比较历史记录。",
    webCapabilities: [
      "按浏览器支持情况读取型号和系统提示，rAF 采样页面帧率",
      "测量 HTTP 服务往返延迟",
      "浏览器工作线程跑分与本地历史记录",
    ],
    nativeCapabilities: [
      "Android 系统配置、电池信息、传感器列表、五项本机测试和远端浏览器榜单",
    ],
    techStackNotes: ["UA Client Hints", "Android SDK 36", "OpenGL ES 2.0"],
  },
  {
    id: "wanjiqi",
    href: "/wanjiqi",
    name: "玩机器",
    englishTag: "Connection Guide",
    group: "hardware_cross",
    phase: 4,
    status: "active",
    iconName: "Cable",
    executionBoundary: "浏览器直传与连接预检",
    summary: "在可信网络内配对直传文件，检查 USB 连接，排查传输和投屏问题。",
    webCapabilities: [
      "一次配对传一个文件，双方核对设备、确认接收和校验完整性",
      "分步骤交互式 USB 连接向导、常见连接故障树诊断与 AI 辅助排查",
      "桌面 Chromium 浏览器可选 WebUSB 设备连接状态预检",
    ],
    nativeCapabilities: [
      "提供 Android 与 Apple 设备的有线和无线连接排查清单",
      "直传请使用系统浏览器，投屏仍需系统功能或独立工具",
    ],
    techStackNotes: [
      "WebUSB（浏览器支持时）",
      "WebRTC 数据通道，站点仅交换短时加密的连接信息",
      "连接条件与官方文档",
      "可导出的排查清单",
    ],
  },
];

export type ClientPlatform = "web" | "mobile" | "desktop" | "android";
export function isHandheld(platform: ClientPlatform) {
  return platform === "mobile" || platform === "android";
}
export function visibleModules(platform: ClientPlatform) {
  return PLATFORM_MODULES.filter((m) =>
    isHandheld(platform)
      ? !["jimi-master", "windows-bench"].includes(m.id)
      : m.id !== "andmore",
  );
}
