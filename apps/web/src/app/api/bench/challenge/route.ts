import { randomInt, randomUUID } from "node:crypto";
import { getCacheStore } from "@/lib/cache/store";
import {
  buildClientCookieHeader,
  resolveClientIpKey,
  resolveClientWorkspaceId,
} from "@/lib/session/client-id";

const headers = { "Cache-Control": "private, no-store" };
export async function POST(req?: Request) {
  try {
    const { clientId, isNewCookie } = await resolveClientWorkspaceId();
    const ipKey = await resolveClientIpKey(req);
    const cache = getCacheStore();
    const limited = await cache.checkRateLimit(
      "bench:issue:" + ipKey,
      12,
      60,
    );
    if (
      !limited.allowed ||
      !(await cache.checkRateLimit("bench:issue:global", 240, 60)).allowed
    )
      return Response.json({ error: "请稍后再试" }, { status: 429, headers });
    const id = randomUUID();
    const seed = randomInt(1, 0x7fffffff);
    const started = Date.now();
    await cache.set("bench:challenge:" + id, { clientId, seed, started }, 180);
    return Response.json(
      { id, seed, expiresAt: new Date(started + 180000).toISOString() },
      {
        headers: {
          ...headers,
          ...(isNewCookie
            ? { "Set-Cookie": buildClientCookieHeader(clientId) }
            : {}),
        },
      },
    );
  } catch {
    return Response.json(
      { error: "榜单挑战服务暂不可用，请先运行本地测试。" },
      { status: 503, headers },
    );
  }
}
