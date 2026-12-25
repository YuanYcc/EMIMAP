import { connectedNews } from "@/lib/news/desktop-site";
import { CountryBriefSchema } from "@omnikit/shared";
import { getCacheStore } from "@/lib/cache/store";
import { regionByCode } from "@/lib/geo/regions";
import { countryBrief } from "@/lib/news/service";
import { newsPrincipal } from "@/lib/news/access";
import {
  apiError,
  apiOk,
  handleUnexpectedApiError,
  readJsonBody,
} from "@/lib/http/api-response";
import {
  buildClientCookieHeader,
  resolveClientIpKey,
  resolveClientWorkspaceId,
} from "@/lib/session/client-id";

export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const input = CountryBriefSchema.parse(await readJsonBody(req, 4096));
    if (input.regions.some((c) => !regionByCode.has(c)))
      return apiError("VALIDATION_ERROR", "国家或地区代码无效", {
        status: 400,
        startedAt,
      });
    const { clientId, isNewCookie } = await resolveClientWorkspaceId();
    const ipKey = await resolveClientIpKey(req);
    const limit = await getCacheStore().checkRateLimit(
      "news:brief:" + ipKey,
      20,
      60,
    );
    if (!limit.allowed)
      return apiError("RATE_LIMITED", "简报请求过于频繁，请稍后重试", {
        status: 429,
        startedAt,
      });
    const principal =
      input.useAI && !input.apiKey && !input.localModel
        ? await newsPrincipal()
        : null;
    let unavailable = false;
    const connected = await connectedNews(input, req.signal).catch(() => {
      unavailable = true;
      return undefined;
    });
    req.signal.throwIfAborted();
    const result =
      connected && "articles" in connected
        ? connected
        : await countryBrief(input, principal, req.signal, connected);
    if (unavailable)
      result.ai.note =
        "连接的服务器暂不可用，已使用本机索引。" + result.ai.note;
    return apiOk(result, {
      startedAt,
      headers: isNewCookie
        ? { "Set-Cookie": buildClientCookieHeader(clientId) }
        : undefined,
    });
  } catch (error) {
    return handleUnexpectedApiError(error, startedAt);
  }
}
