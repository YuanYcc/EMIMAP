import type {
  ApiErrorCode,
  ConcreteDiscoverCategory,
  DiscoverAgentStep,
  DiscoverCategory,
  DiscoveredResourceItem,
  DiscoverSearchRequest,
  DiscoverSearchResponse,
} from "@omnikit/shared";
export class DiscoverComplianceError extends Error {
  public readonly code: ApiErrorCode = "FORBIDDEN_OPERATION";
  public readonly status = 403;

  constructor(message: string) {
    super(message);
    this.name = "DiscoverComplianceError";
  }
}

const PROHIBITED_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /(破解版|盗版|免付费破解|学习版下载|内购破解|未加密破解补丁|cracked\s+download|pirated|warez|fitgirl\s+repack|torrent\s+crack)/i,
    reason:
      "合规与安全拦截：本平台严格遵循正版与知识产权保护准则，不提供盗版、破解补丁或非授权拷贝下载链接。您可以检索对应的 Steam / GOG（DRM-Free）官方正版渠道或同类型免费开源替代软件。",
  },
  {
    pattern:
      /(注册机|激活码生成器|序列号生成器|绕过付费墙|绕过登录鉴权|keygen|serial\s+generator|license\s+crack|bypass\s+paywall|bypass\s+auth)/i,
    reason:
      "合规与安全拦截：禁止检索注册机、序列号生成器或绕过付费/授权门禁的工具（此类资源极易携带供应链木马）。请改为检索官方试用版、教育授权或开源许可工具。",
  },
  {
    pattern:
      /(游戏外挂|透视自瞄|木马免杀|勒索病毒源码|ddos攻击脚本|aimbot\s+hack)/i,
    reason: "安全边界拦截：禁止检索恶意软件、作弊外挂或网络攻击工具。",
  },
];

export function assertDiscoveryCompliance(query: string): void {
  const normalized = query.normalize("NFKC");
  for (const rule of PROHIBITED_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      throw new DiscoverComplianceError(rule.reason);
    }
  }
}

function inferIntentCategory(
  combinedText: string,
  explicitCategory: DiscoverCategory,
): ConcreteDiscoverCategory | "mixed" {
  if (explicitCategory !== "all") {
    return explicitCategory;
  }
  const q = combinedText.normalize("NFKC").toLowerCase();
  if (
    /(steam|gog|epic|playstation|ps5|xbox|nintendo|switch|cyberpunk|赛博朋克|游戏|买正版|game|elden|wukong|黑神话)/i.test(
      q,
    )
  ) {
    return "game";
  }
  if (
    /(openai|gemini|huggingface|claude|anthropic|大模型|llm|模型权重|safetensors|ai\s*model|mcp)/i.test(
      q,
    )
  ) {
    return "ai_model";
  }
  if (
    /(文档|手册|规范|标准|mdn|microsoft\s*learn|api\s*docs|documentation|教程|reference)/i.test(
      q,
    )
  ) {
    return "docs";
  }
  if (
    /(开源|github|仓库|repo|scrcpy|tauri|maplibre|blender|obs|源码|open\s*source)/i.test(
      q,
    )
  ) {
    return "open_source";
  }
  if (
    /(工具|编译器|安装|rust|cargo|npm|playwright|adb|ffmpeg|docker|cli|sdk)/i.test(
      q,
    )
  ) {
    return "dev_tool";
  }
  return "mixed";
}

export function buildFollowUpSuggestions(
  intent: ConcreteDiscoverCategory | "mixed",
  rawQuery: string,
): string[] {
  if (intent === "game") {
    return [
      `${rawQuery} 是否有 GOG DRM-Free 无加密离线版？`,
      "对比 Steam、Epic 与主机平台的正版跨端存档支持",
      "查询 SteamDB 历史价格与官方硬件配置要求",
    ];
  }
  if (intent === "open_source" || intent === "dev_tool") {
    return [
      `筛选仅保留 Apache-2.0 / MIT 宽松开源许可的 ${rawQuery} 方案`,
      "查看官方 GitHub Releases 签名校验与安装指南",
      "检索配套的官方权威 API 技术文档",
    ];
  }
  if (intent === "ai_model") {
    return [
      "对比 OpenAI、Gemini 与 Hugging Face 开源权重的接入方式",
      "检索支持本地私有化部署且提供 Safetensors 格式的开源模型",
      "查看官方 API 安全限流与密钥隔离最佳实践",
    ];
  }
  return [
    "仅筛选第一方官方源站点",
    "同时检索 GitHub 上的相关高星开源实现",
    "查看跨平台（Windows / Linux / Android）兼容性支持说明",
  ];
}

export type CatalogEntry = { item: DiscoveredResourceItem; keywords: string[] };
type Request = Pick<
  DiscoverSearchRequest,
  "query" | "category" | "officialOnly" | "conversationHistory"
>;
const stopWords = new Set([
  "请问",
  "帮我",
  "寻找",
  "查找",
  "搜索",
  "哪里",
  "怎么",
  "下载",
  "官方",
  "推荐",
  "一个",
  "哪些",
  "the",
  "for",
  "and",
  "with",
  "official",
  "download",
  "find",
]);
const generic = new Set([
  "android",
  "linux",
  "windows",
  "ios",
  "macos",
  "web",
  "gl",
  "js",
  "pc",
  "github",
  "npm",
  "api",
  "docs",
  "documentation",
  "manual",
  "guide",
  "tutorial",
  "open",
  "source",
  "tool",
  "tools",
  "app",
  "repo",
  "sdk",
  "cli",
  "free",
  "store",
  "latest",
  "package",
  "version",
  "release",
  "how",
  "use",
  "using",
  "project",
  "to",
  "on",
  "and",
  "of",
  "in",
  "it",
  "do",
  "is",
]);
const norm = (v: string) => v.normalize("NFKC").toLowerCase().trim();
function words(query: string) {
  const parts =
    norm(query).match(
      /@?[a-z0-9]+(?:[.\/_-][a-z0-9]+)*(?:\+\+|#)?|[\u3400-\u9fff]+/g,
    ) ?? [];
  return [...new Set(parts.filter((t) => t.length >= 2 && !stopWords.has(t)))];
}
const product = (kw: string) => /^[a-z@0-9]/.test(kw) && !generic.has(kw);
function tokenString(value: string) {
  return " " + norm(value).replace(/[^a-z0-9#+]+/g, " ") + " ";
}
const exactToken = (text: string, kw: string) => text.includes(tokenString(kw));
function contains(text: string, kw: string) {
  return /[\u3400-\u9fff]/.test(kw)
    ? text.includes(kw)
    : exactToken(tokenString(text), kw);
}

function searchCatalog(
  input: Request,
  index: CatalogEntry[],
  expanded: string[],
  intent: ConcreteDiscoverCategory | "mixed",
) {
  const current = norm(input.query);
  const productNames = words(current).filter(product);
  const ranked: { score: number; item: DiscoveredResourceItem }[] = [];
  for (const { item, keywords } of index) {
    if (input.officialOnly && !item.isOfficial) continue;
    if (input.category !== "all" && item.category !== input.category) continue;
    const name = norm(item.name);
    const identity = norm([name, ...keywords, ...item.tags].join(" "));
    const hay = norm(
      [identity, item.sourceSite, item.domain, item.summary].join(" "),
    );
    const anchor = tokenString(identity);
    // A named product must match the project's name, tags or aliases. Generic
    // phrases like "官方文档" should never outrank a product or match by themselves.
    if (
      productNames.length &&
      !productNames.some((kw) => exactToken(anchor, kw))
    )
      continue;
    let score = 0;
    if (!current) score = 1;
    else {
      if (name.includes(current)) score += 90;
      for (const raw of keywords) {
        const kw = norm(raw);
        if (kw === "官方文档") continue;
        if (contains(current, kw)) score += kw.length >= 3 ? 55 : 25;
      }
      for (const kw of expanded) {
        if (kw === "官方文档") continue;
        const gain = contains(name, kw)
          ? 54
          : contains(identity, kw)
            ? 33
            : contains(hay, kw)
              ? 12
              : 0;
        score += current.includes(kw) ? gain : gain / 4;
      }
      if (score && item.category === intent) score += 25;
    }
    if (score > 0) ranked.push({ score, item: { ...item } });
  }
  return ranked.sort((a, b) => b.score - a.score).map((row) => row.item);
}
export function planDiscovery(input: Request, index: CatalogEntry[]) {
  // Step 0: 合规边界门禁（包括多轮上下文与当前问题）
  const historyText = (input.conversationHistory || [])
    .filter((t) => t.role === "user")
    .map((t) => t.content)
    .join(" ");
  assertDiscoveryCompliance(`${input.query} ${historyText}`);

  // Step 1: 自主规划与意图拆解
  const t1 = Date.now();
  const inferredIntent = inferIntentCategory(
    `${input.query} ${historyText}`,
    input.category,
  );

  const expandedKeywords = [
    ...new Set([...words(input.query), ...words(historyText)]),
  ].slice(0, 8);
  if (input.query && !expandedKeywords.length)
    expandedKeywords.push(norm(input.query));
  const products = expandedKeywords.filter(product);
  const primarySearchTerm = (products.length ? products : expandedKeywords)
    .slice(0, 3)
    .join(" ")
    .slice(0, 140);
  const intentLabelMap: Record<ConcreteDiscoverCategory | "mixed", string> = {
    game: "正版游戏商店与官方发行渠道检索",
    open_source: "开源代码仓库与官方 Release 发行包检索",
    dev_tool: "开发编译器、SDK 与工程工具链检索",
    docs: "标准组织与厂商第一方技术文档检索",
    ai_model: "大模型官方 API 平台与安全开源权重检索",
    mixed: "综合正版软件、开源工程与权威文档检索",
  };

  const label = intentLabelMap[inferredIntent];
  const step: DiscoverAgentStep = {
    id: "intent_plan",
    title: "需求拆解与检索规划",
    status: "completed",
    detail:
      label +
      (expandedKeywords.length ? " · " + expandedKeywords.join("、") : ""),
    durationMs: Math.max(0, Date.now() - t1),
  };
  const found = searchCatalog(input, index, expandedKeywords, inferredIntent);
  return {
    inferredIntent,
    expandedKeywords,
    primarySearchTerm,
    label,
    step,
    found,
  };
}

export const complianceNotice =
  "仅检索公开合法的商店、项目与技术文档。请核对来源、发布方和适用许可。";

// The directory has already been checked once on the server. A local query
// never needs to leave this tab, even when the user has set up API keys.
export function localDiscovery(
  input: Request,
  index: CatalogEntry[],
): DiscoverSearchResponse {
  const start = Date.now();
  const { inferredIntent, expandedKeywords, label, step, found } =
    planDiscovery(input, index);
  const official = found.filter((i) => i.isOfficial).length;
  const steps: DiscoverAgentStep[] = [
    step,
    {
      id: "multi_source_search",
      title: "检索内置目录",
      detail:
        "在 " + index.length + " 个条目中匹配到 " + found.length + " 项。",
      status: "completed",
      durationMs: Math.max(0, Date.now() - start - step.durationMs),
    },
    {
      id: "credibility_audit",
      title: "发布来源与链接核对",
      detail: "使用随目录提供的发布者标注和地址，未实时访问目标站点。",
      status: "completed",
      durationMs: 0,
    },
    {
      id: "structured_synthesis",
      title: "按目录汇总",
      detail: "未使用个人模型和搜索接口。",
      status: "completed",
      durationMs: 0,
    },
  ];
  return {
    query: input.query,
    items: found,
    steps,
    expandedKeywords,
    receipts: [{ source: "内置目录", state: "local" }],
    intentCategory: inferredIntent === "mixed" ? "all" : inferredIntent,
    intentSummary: label,
    aiSynthesis: {
      provenance: "ai_inferred",
      available: false,
      content: found.length
        ? "内置目录匹配 " +
          found.length +
          " 项，其中 " +
          official +
          " 项标注为第一方目录或商店。请到发布页核对最新版本和许可。"
        : "内置目录没有匹配项。可更换关键词，或留空浏览所选类别。",
    },
    followUpSuggestions: buildFollowUpSuggestions(inferredIntent, input.query),
    complianceNotice,
    generatedAt: new Date().toISOString(),
  };
}
