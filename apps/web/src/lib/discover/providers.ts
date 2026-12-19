import { z } from "zod";
import { createHash } from "node:crypto";
import type {
  ConcreteDiscoverCategory,
  DiscoverSearchRequest,
  DiscoveredResourceItem,
  SourceReceipt,
} from "@omnikit/shared";
import { publicData, type PublicGet } from "@/lib/sources/public-json";
import { personalSearch } from "@/lib/sources/personal-search";
import { extractDomain, assertSafeOutboundUrl } from "@/lib/http/safe-url";
import { CURATED_AUTHORITATIVE_RESOURCES } from "./catalog";
import { portableLink } from "@/lib/client/portable-link";

export function resourceKey(raw: string) {
  const url = assertSafeOutboundUrl(raw);
  if (url.protocol !== "https:" || url.port)
    throw new Error("资源必须使用 HTTPS");
  if (url.hostname === "github.com") url.pathname = url.pathname.toLowerCase();
  if (url.hostname === "store.steampowered.com") {
    const app = url.pathname.match(/^\/app\/(\d+)(?:\/|$)/);
    if (app) return url.origin + "/app/" + app[1];
  }
  return url.toString().replace(/\/$/, "");
}

// 第三方托管平台只认经过目录标注的具体仓库和项目，不把用户页面整体视为第一方。
const originals = new Set(
  CURATED_AUTHORITATIVE_RESOURCES.filter((s) => s.isOfficial).map((s) =>
    resourceKey(s.url),
  ),
);
export function isVerifiedOfficialUrl(rawUrl: string) {
  const key = resourceKey(rawUrl);
  const url = new URL(rawUrl);
  const steam =
    url.hostname === "store.steampowered.com" &&
    /^\/app\/\d+\/?(?:[^/]+\/?)?$/.test(url.pathname);
  return {
    safeUrl: url.toString(),
    domain: extractDomain(rawUrl),
    isOfficialDomain: originals.has(key) || steam,
  };
}

interface Hit {
  name: string;
  url: string;
  category: ConcreteDiscoverCategory;
  summary: string;
  version?: string;
  license?: string;
  logo?: string;
  tags?: string[];
  basis: string;
}
type Batch = { receipt: SourceReceipt; items: DiscoveredResourceItem[] };
function batch(hits: Hit[], receipt: SourceReceipt): Batch {
  const items: DiscoveredResourceItem[] = hits.flatMap((hit) => {
    try {
      const { safeUrl, domain, isOfficialDomain } = isVerifiedOfficialUrl(
        hit.url,
      );
      if (!portableLink(safeUrl)) return [];
      return [
        {
          id:
            "web-" +
            createHash("sha256").update(safeUrl).digest("hex").slice(0, 20),
          domain,
          name: hit.name.slice(0, 160),
          sourceSite: receipt.source,
          url: safeUrl,
          slugHint: hit.logo,
          category: hit.category,
          summary: hit.summary.slice(0, 350),
          isOfficial: isOfficialDomain,
          versionOrUpdatedAt: hit.version || "以发布页为准",
          licenseOrPricing: hit.license || "请核对原始许可",
          platforms: [],
          credibilityBasis: hit.basis,
          tags: hit.tags?.slice(0, 4) ?? [],
          cautionNotes: isOfficialDomain
            ? "离开前核对产品和发布者。"
            : "平台收录不代表官方认证。请核对所有者、发行记录和许可证。",
          provenance: "web_verified" as const,
          liveVerified: receipt.state === "live",
          receipt,
        },
      ];
    } catch {
      return [];
    }
  });
  return {
    receipt:
      items.length || receipt.issue ? receipt : { ...receipt, issue: "empty" },
    items,
  };
}
const str = z.string().max(1800);
const github = z.object({
  full_name: z.string().regex(/^[\w.-]{1,100}\/[\w.-]{1,120}$/),
  description: str.nullish(),
  archived: z.boolean().optional(),
  language: str.nullish(),
  pushed_at: str.nullish(),
  license: z.object({ spdx_id: str.nullable() }).nullish(),
  topics: z.array(str).optional(),
});
const steam = z.object({
  id: z.number().int().positive(),
  name: str,
  type: str.optional(),
});
const npm = z.object({
  package: z.object({
    name: z.string().regex(/^(?:@[\w.-]+\/)?[\w.-]{1,214}$/),
    version: str,
    license: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-zA-Z0-9 .+_()/\-]+$/)
      .optional()
      .catch(undefined),
    description: str.nullish(),
    keywords: z.array(str).optional(),
  }),
});
const parseList = <T>(raw: unknown, key: string, schema: z.ZodType<T>) => {
  const list = z
    .array(z.unknown())
    .max(60)
    .parse(z.record(z.string(), z.unknown()).parse(raw)[key]);
  const valid = list.flatMap((i) => {
    const parsed = schema.safeParse(i);
    return parsed.success ? [parsed.data] : [];
  });
  if (list.length && !valid.length) throw new Error("数据结构无效");
  return valid.slice(0, 8);
};

async function repos(term: string, httpsGet?: PublicGet) {
  const { value, receipt } = await publicData({
    source: "GitHub",
    url:
      "https://api.github.com/search/repositories?" +
      new URLSearchParams({ q: term + " archived:false", per_page: "8" }),
    ttl: 900,
    staleTtl: 21600,
    budget: [8, 60],
    httpsGet,
    accept: "application/vnd.github+json",
    parse: (raw) => parseList(raw, "items", github),
  });
  return batch(
    (value ?? [])
      .filter((r) => !r.archived)
      .map((r) => ({
        url: "https://github.com/" + r.full_name,
        name: r.full_name,
        category: "open_source",
        logo: "github",
        summary: r.description || "公开代码仓库，使用前须核对项目说明和授权。",
        license:
          r.license?.spdx_id && r.license.spdx_id !== "NOASSERTION"
            ? r.license.spdx_id
            : "未识别许可证，不推定可自由使用",
        version: r.pushed_at
          ? "最近推送 " + r.pushed_at.slice(0, 10)
          : undefined,
        tags: [...(r.language ? [r.language] : []), ...(r.topics ?? [])],
        basis: "来自 GitHub 仓库索引，许可字段由平台识别。",
      })),
    receipt,
  );
}
async function games(term: string, httpsGet?: PublicGet) {
  const { value, receipt } = await publicData({
    source: "Steam",
    url:
      "https://store.steampowered.com/api/storesearch/?" +
      new URLSearchParams({ term, l: "schinese", cc: "CN" }),
    ttl: 3600,
    staleTtl: 43200,
    budget: [15, 60],
    httpsGet,
    parse: (raw) => parseList(raw, "items", steam),
  });
  return batch(
    (value ?? []).map((g) => ({
      url: "https://store.steampowered.com/app/" + g.id + "/",
      name: g.name,
      category: "game",
      logo: "steam",
      summary: "Steam 商店目录 · App " + g.id,
      version: "AppID " + g.id,
      license: "价格与地区限制以商店页面为准",
      basis: "由 Steam 商店搜索接口返回的 AppID 构造第一方商品页。",
    })),
    receipt,
  );
}
async function packages(term: string, httpsGet?: PublicGet) {
  const { value, receipt } = await publicData({
    source: "npm",
    url:
      "https://registry.npmjs.org/-/v1/search?" +
      new URLSearchParams({ text: term, size: "8" }),
    ttl: 900,
    staleTtl: 21600,
    budget: [24, 60],
    httpsGet,
    parse: (raw) => parseList(raw, "objects", npm),
  });
  return batch(
    (value ?? []).map(({ package: p }) => ({
      url: "https://www.npmjs.com/package/" + p.name,
      name: p.name,
      category: "dev_tool",
      logo: "npm",
      summary: p.description || "npm 包索引",
      version: p.version,
      tags: p.keywords,
      license:
        p.license && !/^NOASSERTION$/i.test(p.license) ? p.license : undefined,
      basis:
        "版本与许可来自 npm 包的声明，实际授权请核对该版本随附的许可文件。",
    })),
    receipt,
  );
}

export async function collectResources(
  input: DiscoverSearchRequest,
  term: string,
  intent: ConcreteDiscoverCategory | "mixed",
  httpsGet?: PublicGet,
): Promise<Batch[]> {
  const requests: Promise<Batch>[] = [];
  if (intent === "game" || intent === "mixed")
    requests.push(games(term, httpsGet));
  if (
    input.category !== "dev_tool" &&
    ["open_source", "dev_tool", "mixed"].includes(intent)
  )
    requests.push(repos(term, httpsGet));
  if (intent === "dev_tool" || intent === "mixed")
    requests.push(packages(term, httpsGet));
  if (input.search)
    requests.push(
      personalSearch(input.search, input.query).then((res) =>
        batch(
          res.items.map((hit) => ({
            name: hit.title,
            url: hit.url,
            summary: hit.snippet || "搜索引擎返回的公开页面",
            category: intent === "mixed" ? "docs" : intent,
            version: hit.date?.slice(0, 10),
            basis: "用户选择的搜索引擎返回的候选链接，分类按搜索意图推定。",
          })),
          res.receipt,
        ),
      ),
    );
  return Promise.all(requests);
}
