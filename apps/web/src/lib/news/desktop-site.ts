import { readFile } from "node:fs/promises";
import { releaseLine } from "@/lib/version";
import { createHmac } from "node:crypto";
import { z } from "zod";
import {
  countryIndexLimit,
  type CountryIndex,
  type CountryBrief,
  type CountryBriefInput,
} from "@omnikit/shared";
import { getCacheStore } from "@/lib/cache/store";
import { readLimitedText } from "@/lib/sources/public-json";
import { assertSafeOutboundUrl } from "@/lib/http/safe-url";
import { regionByCode } from "@/lib/geo/regions";

type Site = { origin: string; identity: string };
const inviteName = "emimap_news_pass";
const sessionKey = (site: Site) => "desktop:news:" + site.identity;
const statusSchema = z.object({ allowed: z.boolean(), ready: z.boolean() });
const link = z
  .string()
  .max(3072)
  .url()
  .refine((s) => {
    try {
      const u = assertSafeOutboundUrl(s);
      return u.protocol === "https:" && !u.port;
    } catch {
      return false;
    }
  });
const text = z.string().min(1).max(1600);
const code = z.string().regex(/^[A-Z]{2}$/);
const date = z.string().datetime({ offset: true });
const articleId = z.string().regex(/^[a-f0-9]{12,64}$/);
const itemSchema = z.object({
  id: articleId,
  title: text,
  date,
  dateType: z.enum(["event", "published"]),
  url: link,
  publisher: text,
  regions: z.array(code).min(1).max(80),
  topic: text,
  source: text,
  creditUrl: link.optional(),
  author: text.optional(),
  related: z.array(link).max(12).optional(),
});
const scopeSchema = z.object({
  regions: z.array(code).min(1).max(5),
  range: z.number().int(),
  generatedAt: date,
  receipts: z
    .array(
      z.object({
        source: text,
        state: z.enum([
          "live",
          "cache",
          "stale",
          "local",
          "reference",
          "unavailable",
        ]),
        fetchedAt: date.optional(),
        expiresAt: date.optional(),
        issue: z
          .enum([
            "denied",
            "limited",
            "timeout",
            "offline",
            "invalid",
            "disabled",
            "empty",
            "unavailable",
          ])
          .optional(),
      }),
    )
    .max(40),
});
const indexSchema = scopeSchema.extend({
  items: z.array(itemSchema).max(countryIndexLimit),
  truncated: z.boolean(),
});
const schema = scopeSchema.extend({
  candidates: z.number().int().nonnegative().max(1000000),
  articles: z
    .array(
      itemSchema.extend({
        reason: text,
        translatedTitle: text.optional(),
        pickedBy: z.enum(["model", "rules"]),
      }),
    )
    .max(10),
  ai: z.object({
    used: z.boolean(),
    assessed: z.boolean().optional(),
    model: text.optional(),
    via: z.literal("server").optional(),
    note: text,
  }),
  situation: z.object({
    kind: z.enum(["single", "related", "independent", "unverified"]),
    summary: text,
    evidenceIds: z.array(articleId).max(10),
  }),
});

export async function newsSite(): Promise<Site | undefined> {
  if (
    process.env.EMIMAP_DESKTOP !== "1" ||
    !process.env.EMIMAP_DESKTOP_PREFERENCES
  )
    return;
  try {
    const file = process.env.EMIMAP_DESKTOP_PREFERENCES;
    const config = JSON.parse(
      await readFile(/*turbopackIgnore: true*/ file, "utf8"),
    );
    if (
      config.version !== 1 ||
      config.news !== true ||
      !config.server ||
      !/^[a-f0-9]{64}$/.test(config.id)
    )
      return;
    const url = new URL(config.server);
    if (
      url.origin !== config.server ||
      url.origin === "http://127.0.0.1:" + process.env.PORT ||
      (url.protocol !== "https:" &&
        !(url.hostname === "127.0.0.1" && url.port && url.protocol === "http:"))
    )
      return;
    const id = createHmac("sha256", config.id)
      .update("news:" + url.origin)
      .digest("hex")
      .slice(0, 40);
    return { origin: url.origin, identity: "wk_" + id };
  } catch {
    return;
  }
}

async function remote(
  site: Site,
  path: "access" | "brief" | "index",
  method: "GET" | "POST" | "DELETE",
  body?: object,
  signal?: AbortSignal,
) {
  const cookie =
    path === "index"
      ? undefined
      : await getCacheStore().get<string>(sessionKey(site));
  const timeout = AbortSignal.timeout(
    path === "brief" ? 110000 : path === "index" ? 20000 : 8000,
  );
  const res = await fetch(site.origin + "/api/news/" + path, {
    method,
    redirect: "error",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "User-Agent": "EMIMAP-Desktop/" + releaseLine,
      "x-omnikit-client-id": site.identity,
      ...(cookie && /^[a-f0-9]{64}$/.test(cookie)
        ? { cookie: inviteName + "=" + cookie }
        : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (
    !res.ok ||
    !res.headers.get("content-type")?.includes("application/json")
  ) {
    await res.body?.cancel();
    throw new Error("远端请求失败");
  }
  const parsed = JSON.parse(
    await readLimitedText(
      res,
      path === "brief" ? 600000 : path === "index" ? 1_500_000 : 12000,
    ),
  );
  if (!parsed?.ok) throw new Error("服务端未返回有效数据");
  return {
    data: parsed.data,
    token: res.headers
      .getSetCookie()
      .map((s) => s.match(/^emimap_news_pass=([a-f0-9]{64});/i)?.[1])
      .find(Boolean),
  };
}

export async function remotePass(
  site: Site,
  method: "GET" | "POST" | "DELETE",
  code?: string,
) {
  if (method === "DELETE") {
    try {
      await remote(site, "access", "DELETE");
    } finally {
      await getCacheStore().del(sessionKey(site));
    }
    return { allowed: false, ready: false, revoked: true };
  }
  const result = await remote(
    site,
    "access",
    method,
    method === "POST" ? { code } : undefined,
  );
  const status = statusSchema.parse(result.data);
  if (method === "POST") {
    if (!status.allowed || !result.token) throw new Error("缺少有效授权");
    await getCacheStore().set(sessionKey(site), result.token, 12 * 3600);
  }
  return status;
}

export function checkedBrief(
  raw: unknown,
  input: CountryBriefInput,
): CountryBrief {
  const data = schema.parse(raw);
  const ids = new Set(data.articles.map((a) => a.id));
  if (
    data.regions.join() !== input.regions.join() ||
    data.range !== input.range ||
    ids.size !== data.articles.length ||
    data.articles.some(
      (a) =>
        !a.regions.some(
          (r) => regionByCode.has(r) && input.regions.includes(r),
        ),
    ) ||
    data.situation.evidenceIds.some((id) => !ids.has(id)) ||
    (!input.useAI &&
      (data.ai.used ||
        data.ai.assessed ||
        data.articles.some((a) => a.pickedBy === "model")))
  )
    throw new Error("远端简报与当前选择不匹配");
  return data;
}

export function checkedIndex(
  raw: unknown,
  input: CountryBriefInput,
): CountryIndex {
  const data = indexSchema.parse(raw);
  const ids = new Set(data.items.map((a) => a.id));
  if (
    data.regions.join() !== input.regions.join() ||
    data.range !== input.range ||
    ids.size !== data.items.length ||
    !data.receipts.some((r) => ["live", "cache", "stale"].includes(r.state)) ||
    data.items.some(
      (a) =>
        !a.regions.some((r) => input.regions.includes(r)) ||
        a.regions.some((code) => !regionByCode.has(code)) ||
        new Set(a.regions).size !== a.regions.length ||
        a.title.length > 360 ||
        a.publisher.length > 80 ||
        Date.parse(a.date) > Date.now() + 3600000,
    )
  )
    throw new Error("远端索引不可用或与本次选择不匹配");
  return data;
}

// 个人请求只取公开候选，在本机整合、重排。站点收不到搜索密钥、模型信息、端点或提示词。
export async function connectedNews(
  input: CountryBriefInput,
  signal?: AbortSignal,
): Promise<CountryBrief | (CountryIndex & { host: string }) | undefined> {
  const site = await newsSite();
  if (!site) return;
  const scope = { regions: input.regions, range: input.range };
  const host = new URL(site.origin).host;
  if (
    input.search ||
    input.localModel ||
    input.apiKey ||
    input.baseUrl ||
    input.provider === "openai_compatible"
  ) {
    const response = await remote(site, "index", "POST", scope, signal);
    return { ...checkedIndex(response.data, input), host };
  }
  const response = await remote(
    site,
    "brief",
    "POST",
    { ...scope, useAI: input.useAI },
    signal,
  );
  const data = checkedBrief(response.data, input);
  if (!data.receipts.some((r) => ["live", "cache", "stale"].includes(r.state)))
    throw new Error("远端索引暂未可用");
  data.ai.note = "已连接 " + host + " · " + data.ai.note;
  return data;
}
