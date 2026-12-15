import {
  CountryIndexRequest,
  countryIndexLimit,
  type CountryIndex,
} from "@omnikit/shared";
import { getCacheStore } from "@/lib/cache/store";
import { regionByCode } from "@/lib/geo/regions";
import {
  apiError,
  apiOk,
  handleUnexpectedApiError,
  readJsonBody,
} from "@/lib/http/api-response";
import { rankCandidates, unrank } from "@/lib/news/rank";
import { readArticles } from "@/lib/news/snapshots";
import { resolveClientWorkspaceId } from "@/lib/session/client-id";

export const dynamic = "force-dynamic";

/** 将服务器索引提供给自带模型的客户端。只允许结构化选区请求，不调用搜索接口或模型。 */
export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const { regions, range } = CountryIndexRequest.parse(
      await readJsonBody(req, 1024),
    );
    if (regions.some((code) => !regionByCode.has(code)))
      return apiError("VALIDATION_ERROR", "国家或地区代码无效", {
        status: 400,
        startedAt,
      });
    const { clientId } = await resolveClientWorkspaceId();
    const store = getCacheStore();
    if (
      !(await store.checkRateLimit("news:index:" + clientId, 20, 60)).allowed ||
      !(await store.checkRateLimit("news:index:all", 240, 60)).allowed
    )
      return apiError("RATE_LIMITED", "索引请求过于频繁，请稍后重试", {
        status: 429,
        startedAt,
      });
    const { items, receipts } = await readArticles(range);
    req.signal.throwIfAborted();
    const ranked = rankCandidates(items, regions, range);
    // 保留排名较低的跨国线索，以便桌面模型独立判断关联。单个国家不占固定名额。
    const links = ranked
      .filter((a) => a.regions.filter((c) => regions.includes(c)).length >= 2)
      .slice(0, 24);
    const selected = [
      ...new Set([
        ...ranked.slice(0, countryIndexLimit - 24),
        ...links,
        ...ranked,
      ]),
    ].slice(0, countryIndexLimit);
    return apiOk<CountryIndex>(
      {
        regions,
        range,
        generatedAt: new Date().toISOString(),
        receipts,
        items: selected.map(unrank),
        truncated: ranked.length > selected.length,
      },
      { startedAt },
    );
  } catch (error) {
    return handleUnexpectedApiError(error, startedAt);
  }
}
