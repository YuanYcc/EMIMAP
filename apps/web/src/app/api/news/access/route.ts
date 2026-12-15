import { z } from "zod";
import { activatePass, hostedModel, newsPrincipal, revokePass } from "@/lib/news/access";
import { apiError, apiOk, handleUnexpectedApiError, readJsonBody } from "@/lib/http/api-response";
import { getCacheStore } from "@/lib/cache/store";
import { resolveClientWorkspaceId } from "@/lib/session/client-id";

export const dynamic = "force-dynamic";
export async function GET() {
  const allowed = !!(await newsPrincipal());
  return apiOk({ allowed, ready: allowed && !!hostedModel() });
}
export async function POST(req: Request) {
  const start = Date.now();
  try {
    const {clientId} = await resolveClientWorkspaceId();
    const cache = getCacheStore();
    if (!(await cache.checkRateLimit("news:access:" + clientId, 6, 300)).allowed ||
        !(await cache.checkRateLimit("news:access:global", 80, 300)).allowed) {
      return apiError("RATE_LIMITED", "尝试过多，请稍后重试", {status:429});
    }
    const {code} = z.object({code:z.string().trim().max(200)}).parse(await readJsonBody(req,1024));
    if (!await activatePass(code)) return apiError("FORBIDDEN_OPERATION","授权码无效或已被撤销",{status:403});
    return apiOk({allowed:true,ready:!!hostedModel()});
  } catch(e) {return handleUnexpectedApiError(e,start)}
}
export async function DELETE() {
  await revokePass();
  return apiOk({revoked:true});
}
