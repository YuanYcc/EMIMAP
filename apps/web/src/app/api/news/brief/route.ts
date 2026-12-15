import { CountryBriefSchema } from "@omnikit/shared";
import { getCacheStore } from "@/lib/cache/store";
import { regionByCode } from "@/lib/geo/regions";
import { countryBrief } from "@/lib/news/service";
import { newsPrincipal } from "@/lib/news/access";
import { apiError, apiOk, handleUnexpectedApiError, readJsonBody } from "@/lib/http/api-response";
import { buildClientCookieHeader, resolveClientWorkspaceId } from "@/lib/session/client-id";

export const dynamic="force-dynamic";
export async function POST(req:Request) {
  const startedAt = Date.now();
  try {
    const input = CountryBriefSchema.parse(await readJsonBody(req,4096));
    if (input.regions.some(c=>!regionByCode.has(c))) return apiError("VALIDATION_ERROR","国家或地区代码无效",{status:400,startedAt});
    const {clientId,isNewCookie} = await resolveClientWorkspaceId();
    const limit=await getCacheStore().checkRateLimit("news:brief:"+clientId,20,60);
    if (!limit.allowed) return apiError("RATE_LIMITED","简报请求过于频繁，请稍后重试",{status:429,startedAt});
    const principal = input.useAI && !input.apiKey && !input.localModel ? await newsPrincipal() : null;
    const result = await countryBrief(input,principal,req.signal);
    return apiOk(result,{startedAt,headers:isNewCookie?{"Set-Cookie":buildClientCookieHeader(clientId)}:undefined});
  } catch(error) {return handleUnexpectedApiError(error,startedAt)}
}
