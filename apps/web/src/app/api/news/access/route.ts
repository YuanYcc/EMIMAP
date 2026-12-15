import { newsSite, remotePass } from "@/lib/news/desktop-site";
import { z } from "zod";
import {
  activatePass,
  hostedModel,
  newsPrincipal,
  revokePass,
} from "@/lib/news/access";
import {
  apiError,
  apiOk,
  handleUnexpectedApiError,
  readJsonBody,
} from "@/lib/http/api-response";
import { getCacheStore } from "@/lib/cache/store";
import { resolveClientWorkspaceId } from "@/lib/session/client-id";

export const dynamic = "force-dynamic";
export async function GET() {
  const site = await newsSite();
  if (site) {
    try {
      return apiOk({ ...(await remotePass(site, "GET")), site: site.origin });
    } catch {
      return apiOk({
        allowed: false,
        ready: false,
        site: site.origin,
        unreachable: true,
      });
    }
  }
  const allowed = !!(await newsPrincipal());
  return apiOk({ allowed, ready: allowed && !!hostedModel() });
}
export async function POST(req: Request) {
  const start = Date.now();
  try {
    const { clientId } = await resolveClientWorkspaceId();
    const cache = getCacheStore();
    if (
      !(await cache.checkRateLimit("news:access:" + clientId, 6, 300))
        .allowed ||
      !(await cache.checkRateLimit("news:access:global", 80, 300)).allowed
    ) {
      return apiError("RATE_LIMITED", "尝试过多，请稍后重试", { status: 429 });
    }
    const { code, site: expected } = z
      .object({
        code: z.string().trim().max(200),
        site: z.string().max(300).optional(),
      })
      .parse(await readJsonBody(req, 1024));
    const site = await newsSite();
    if (process.env.EMIMAP_DESKTOP === "1") {
      if (!site || site.origin !== expected)
        return apiError("FORBIDDEN_OPERATION", "请先连接并确认新闻服务器。", {
          status: 403,
        });
      try {
        return apiOk({
          ...(await remotePass(site, "POST", code)),
          site: site.origin,
        });
      } catch {
        return apiError("FORBIDDEN_OPERATION", "请核对授权码和新闻服务状态。", {
          status: 403,
        });
      }
    }
    if (!(await activatePass(code)))
      return apiError("FORBIDDEN_OPERATION", "授权码无效或已被撤销", {
        status: 403,
      });
    return apiOk({ allowed: true, ready: !!hostedModel() });
  } catch (e) {
    return handleUnexpectedApiError(e, start);
  }
}
export async function DELETE() {
  const site = await newsSite();
  if (site) {
    try {
      return apiOk({
        ...(await remotePass(site, "DELETE")),
        site: site.origin,
      });
    } catch {
      return apiOk({ revoked: true, localOnly: true, site: site.origin });
    }
  }
  await revokePass();
  return apiOk({ revoked: true });
}
