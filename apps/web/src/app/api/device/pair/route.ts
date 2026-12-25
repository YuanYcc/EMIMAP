import { type NextRequest } from "next/server";
import { getCacheStore } from "@/lib/cache/store";
import {
  apiError,
  apiOk,
  readJsonBody,
  handleUnexpectedApiError,
} from "@/lib/http/api-response";
import {
  buildClientCookieHeader,
  resolveClientIpKey,
  resolveClientWorkspaceId,
} from "@/lib/session/client-id";
import { exchange, PairRequest } from "@/lib/transfer/rooms";
import { MAX_PACKET } from "@/lib/transfer/contract";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    if (
      process.env.EMIMAP_DESKTOP === "1" ||
      process.env.DEVICE_PAIRING === "0"
    )
      return apiError("FORBIDDEN_OPERATION", "此站点未开放设备配对。", {
        status: 403,
        startedAt,
      });
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin")
      return apiError("FORBIDDEN_OPERATION", "请在同一站点打开两端页面。", {
        status: 403,
        startedAt,
      });
    const origin = req.headers.get("origin");
    const host = req.headers.get("host");
    if (origin && host) {
      let originHost = "";
      try {
        originHost = new URL(origin).host;
      } catch {
        originHost = "";
      }
      if (originHost !== host) {
        return apiError("FORBIDDEN_OPERATION", "请在同一站点打开两端页面。", {
          status: 403,
          startedAt,
        });
      }
    }
    const input = PairRequest.parse(await readJsonBody(req, MAX_PACKET + 256));
    const db = getCacheStore();
    const { clientId, isNewCookie } = await resolveClientWorkspaceId();
    const ipKey = await resolveClientIpKey(req);
    const initiating = input.op === "open" || input.op === "join";
    const action = initiating ? "start" : "signal";
    // Keep both per-IP and high site-wide ceilings. No counters per room.
    const allowed = async (key: string, limit: number) =>
      (await db.checkRateLimit("pair:" + action + ":" + key, limit, 60))
        .allowed;
    if (
      !(await allowed("site", initiating ? 600 : 12000)) ||
      !(await allowed("ip:" + ipKey, initiating ? 24 : 300))
    )
      return apiError("RATE_LIMITED", "设备配对请求过于频繁，请稍后再试。", {
        status: 429,
        startedAt,
      });
    const result = await exchange(db, input);
    if (!result)
      return apiError(
        "NOT_FOUND",
        "配对已结束、已被使用或配对码不正确。请重新创建。",
        { status: 404, startedAt },
      );
    return apiOk(result, {
      startedAt,
      headers: isNewCookie
        ? { "Set-Cookie": buildClientCookieHeader(clientId) }
        : undefined,
    });
  } catch (err) {
    return handleUnexpectedApiError(err, startedAt);
  }
}
