import { z } from "zod";
import { AIProviderIdSchema } from "./settings";
import type { SourceReceipt } from "./sources";

export const PersonalSearchSchema = z.object({
  provider: z.enum(["brave", "tavily"]),
  apiKey: z.string().trim().min(6).max(320),
});
export type PersonalSearch = z.infer<typeof PersonalSearchSchema>;

export const CountryBriefSchema = z.object({
  regions: z
    .array(z.string().regex(/^[A-Z]{2}$/))
    .min(1)
    .max(5)
    .refine((ids) => new Set(ids).size === ids.length, "请勿重复选择国家"),
  range: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30),
  search: PersonalSearchSchema.optional(),
  useAI: z.boolean().default(true),
  localModel: z
    .string()
    .trim()
    .regex(/^[\w.:/-]{1,90}$/)
    .optional(),
  provider: AIProviderIdSchema.optional(),
  model: z.string().trim().max(120).optional(),
  apiKey: z.string().trim().max(256).optional(),
  baseUrl: z.string().trim().max(300).optional(),
});
export type CountryBriefInput = z.infer<typeof CountryBriefSchema>;
export interface NewsItem {
  id: string;
  title: string;
  date: string;
  dateType: "event" | "published";
  url: string;
  publisher: string;
  regions: string[];
  topic: string;
  source: string;
  creditUrl?: string;
  author?: string;
  related?: string[];
}
// 桌面使用个人模型或搜索时，只向所选站点申请一批有来源的公开条目。
export const CountryIndexRequest = CountryBriefSchema.pick({
  regions: true,
  range: true,
}).strict();
export const countryIndexLimit = 96;
export interface CountryIndex {
  regions: string[];
  range: number;
  generatedAt: string;
  items: NewsItem[];
  receipts: SourceReceipt[];
  truncated: boolean;
}
export interface CountryBrief {
  regions: string[];
  range: number;
  generatedAt: string;
  candidates: number;
  receipts: SourceReceipt[];
  articles: Array<
    NewsItem & {
      reason: string;
      translatedTitle?: string;
      pickedBy: "model" | "rules";
    }
  >;
  ai: {
    used: boolean;
    assessed?: boolean;
    model?: string;
    via?: "server" | "user" | "desktop";
    note: string;
  };
  situation: {
    kind: "single" | "related" | "independent" | "unverified";
    summary: string;
    evidenceIds: string[];
  };
}
