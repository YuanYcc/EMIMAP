import { z } from "zod";
import { NextRequest } from "next/server";
import { searchGeo } from "@/lib/geo/service";
import { getCacheStore } from "@/lib/cache/store";
import {
  apiError,
  apiOk,
  handleUnexpectedApiError,
} from "@/lib/http/api-response";
import { buildClientCookieHeader, resolveClientIpKey, resolveClientWorkspaceId } from "@/lib/session/client-id";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const { clientId, isNewCookie } = await resolveClientWorkspaceId();
    const ipKey = await resolveClientIpKey(req);
    const rl = await getCacheStore().checkRateLimit(
      `geo:search:${ipKey}`,
      60,
      60
    );
    if (!rl.allowed) {
      return apiError("RATE_LIMITED", "地图搜索过于频繁，请稍后重试", {
        status: 429,
        startedAt,
      });
    }

    const q = z.string().trim().min(1, "请填写地名").max(140).parse(new URL(req.url).searchParams.get("q"));
    const result = await searchGeo(q);
    return apiOk(result, { startedAt, headers: isNewCookie ? { "Set-Cookie": buildClientCookieHeader(clientId) } : undefined });
  } catch (err) {
    return handleUnexpectedApiError(err, startedAt);
  }
}
