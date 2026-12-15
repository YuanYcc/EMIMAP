import { z } from "zod";
import type { PersonalSearch, SourceReceipt } from "@omnikit/shared";
import { upstreamTransport, UpstreamTimeoutError } from "@/lib/http/safe-upstream";
import { cleanText, articleUrl } from "@/lib/news/articles";
import { getCacheStore } from "@/lib/cache/store";

export interface ExtraHit { title: string; url: string; date?: string; snippet: string }
const resultShape = z.object({
  url:z.string().max(1800), title:z.string().trim().min(2).max(600),
  description:z.string().max(8000).optional(), content:z.string().max(30000).optional(),
  page_age:z.string().nullish(), published_date:z.string().nullish(),
});

/** 搜索密钥只进入用户选择的两个固定 HTTPS API 的请求头。禁止跨域跳转，结果不入公共缓存。 */
export async function personalSearch(settings: PersonalSearch, query: string, days?: number,
  transport: typeof upstreamTransport = upstreamTransport): Promise<{ items: ExtraHit[]; receipt: SourceReceipt }> {
  const isBrave = settings.provider === "brave";
  const source = isBrave ? "Brave Search" : "Tavily";
  const failed = (issue: SourceReceipt["issue"]) => ({items: [], receipt: {source, state:"unavailable" as const, issue}});
  try {
    if (!(await getCacheStore().checkRateLimit("external:search:"+settings.provider,60,60)).allowed) return failed("limited");
    const params = new URLSearchParams({q:query.slice(0,380), count:"20", text_decorations:"false"});
    if (days) params.set("freshness", days === 7 ? "pw" : days === 30 ? "pm" : "py");
    const resp = isBrave ? await transport.httpsGet(
      "https://api.search.brave.com/res/v1/" + (days ? "news" : "web") + "/search?" + params,
      {headers:{"X-Subscription-Token":settings.apiKey},timeoutMs:6800}
    ) : await transport.httpsPost(
      "https://api.tavily.com/search", JSON.stringify({
        query:query.slice(0,380), max_results:20, search_depth:"basic", include_answer:false,
        ...(days ? {topic:"news", days} : {topic:"general"}),
      }),{headers:{Authorization:"Bearer " + settings.apiKey},timeoutMs:6800},
    );
    if (resp.status === 429) return failed("limited");
    if (resp.status === 401 || resp.status === 403) return failed("denied");
    if (resp.status !== 200 || !resp.contentType.includes("json")) return failed("unavailable");
    let input:unknown;
    try { input = JSON.parse(resp.body); } catch {return failed("invalid")}
    const parsed = z.object({results:z.array(z.unknown()).optional(), web:z.object({results:z.array(z.unknown())}).optional()}).safeParse(input);
    const arr = parsed.success ? (parsed.data.web?.results ?? parsed.data.results) : undefined;
    if (!arr) return failed("invalid");
    const items = arr.slice(0,20).flatMap(raw=>{
      const row = resultShape.safeParse(raw);
      if (!row.success) return [];
      const {url,title,description,content,page_age,published_date} = row.data;
      const safe = articleUrl(url);
      if (!safe || JSON.stringify(raw).includes(settings.apiKey)) return [];
      const date = page_age || published_date || "";
      const clean = (s:string) => cleanText(s.replace(/<[^>]{0,900}>/g," "));
      return [{title:clean(title),url:safe,snippet:clean(description || content || ""),
        date: Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : undefined}];
    });
    return { items,receipt: {source,state:"live", fetchedAt:new Date().toISOString(),issue:items.length?undefined:"empty"} };
  } catch(err) {
    return failed(err instanceof UpstreamTimeoutError ? "timeout" : "offline");
  }
}
