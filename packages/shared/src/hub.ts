import { z } from "zod";

/**
 * 常用网址导引 (/hub) 领域类型与输入校验规则
 */

export const SITE_CATEGORIES = [
  "gaming",
  "dev",
  "ai",
  "platform_docs",
  "hardware_net",
  "custom",
] as const;

export type SiteCategory = (typeof SITE_CATEGORIES)[number];

export const SITE_CATEGORY_LABELS: Record<SiteCategory, string> = {
  gaming: "游戏与数字发行",
  dev: "开发与开源社区",
  ai: "AI 与大模型",
  platform_docs: "官方平台与技术文档",
  hardware_net: "硬件与网络工具",
  custom: "用户自定义",
};

// PostgreSQL text / JSONB 无法存储空字符，在输入边界统一拒绝。
const bookmarkText = () =>
  z.string().regex(/^[^\u0000]*$/, "内容中不能包含空字符");

// 仅接受不含认证凭据的 HTTP 或 HTTPS 网址。
export const SafeHttpUrlSchema = bookmarkText()
  .trim()
  .min(4, "请输入有效的网址链接")
  .max(512, "网址长度不能超过 512 个字符")
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return (
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          !parsed.username &&
          !parsed.password &&
          parsed.hostname.length <= 160 &&
          parsed.href.length <= 512
        );
      } catch {
        return false;
      }
    },
    {
      message:
        "请使用不含账号密码的 HTTP 或 HTTPS 网址，编码后不超过 512 个字符",
    },
  );

export const CreateCustomSiteSchema = z.object({
  name: bookmarkText()
    .trim()
    .min(1, "网站名称不能为空")
    .max(60, "网站名称不能超过 60 个字符"),
  url: SafeHttpUrlSchema,
  category: z.enum(SITE_CATEGORIES).default("custom"),
  description: bookmarkText()
    .trim()
    .min(2, "请填写简短的网站介绍（至少 2 个字符）")
    .max(240, "网站介绍不能超过 240 个字符"),
  tags: z
    .array(bookmarkText().trim().min(1).max(24))
    .max(6, "最多添加 6 个标签")
    .default([]),
});

export const UpdateSitePatchSchema = z.object({
  name: bookmarkText().trim().min(1).max(60).optional(),
  url: SafeHttpUrlSchema.optional(),
  category: z.enum(SITE_CATEGORIES).optional(),
  description: bookmarkText().trim().min(2).max(240).optional(),
  tags: z.array(bookmarkText().trim().min(1).max(24)).max(6).optional(),
  isFavorite: z.boolean().optional(),
});

export const ImportCustomSitesSchema = z
  .object({
    sites: z
      .array(CreateCustomSiteSchema)
      .max(100, "单次最多导入 100 条自定义网址"),
    favoriteUrls: z.array(SafeHttpUrlSchema).max(200).optional(),
  })
  .refine(
    (bundle) => bundle.sites.length || bundle.favoriteUrls?.length,
    "导入列表不能为空",
  );

export type CreateCustomSiteInput = z.infer<typeof CreateCustomSiteSchema>;
export type UpdateSitePatchInput = z.infer<typeof UpdateSitePatchSchema>;

export interface HubSiteItem {
  id: string;
  slug: string;
  name: string;
  url: string;
  domain: string;
  category: SiteCategory;
  description: string;
  tags: string[];
  isOfficial: boolean;
  isBuiltin: boolean;
  isFavorite: boolean;
  verifiedNote: string | null;
  createdAt: string;
}

export interface HubListResponse {
  items: HubSiteItem[];
  stats: {
    totalCount: number;
    builtinCount: number;
    customCount: number;
    favoriteCount: number;
  };
}
