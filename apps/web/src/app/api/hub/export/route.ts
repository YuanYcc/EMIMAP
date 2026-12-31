import { getCacheStore } from "@/lib/cache/store";
import { readJsonBody } from "@/lib/http/api-response";
import { NextRequest } from "next/server";
import { ImportCustomSitesSchema } from "@omnikit/shared";
import { importCustomSites, listHubSites } from "@/lib/hub/service";
import {
  apiError,
  apiOk,
  handleUnexpectedApiError,
} from "@/lib/http/api-response";
import {
  buildClientCookieHeader,
  resolveClientIpKey,
  resolveClientWorkspaceId,
} from "@/lib/session/client-id";

export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();
  try {
    const { clientId, isNewCookie } = await resolveClientWorkspaceId();
    const { items } = await listHubSites({ clientId });
    const customSites = items
      .filter((s) => !s.isBuiltin)
      .map((s) => ({
        name: s.name,
        url: s.url,
        category: s.category,
        description: s.description,
        tags: s.tags,
      }));

    return apiOk(
      {
        version: 2,
        favoriteUrls: items
          .filter((site) => site.isFavorite)
          .map((site) => site.url),
        exportedAt: new Date().toISOString(),
        count: customSites.length,
        sites: customSites,
      },
      {
        startedAt,
        headers: isNewCookie
          ? { "Set-Cookie": buildClientCookieHeader(clientId) }
          : undefined,
      },
    );
  } catch (err) {
    return handleUnexpectedApiError(err, startedAt);
  }
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const { clientId, isNewCookie } = await resolveClientWorkspaceId();
    const ipKey = await resolveClientIpKey(req);
    const cache = getCacheStore();
    const general = await cache.checkRateLimit("hub:import:" + ipKey, 30, 60);
    if (!general.allowed) {
      return apiError("RATE_LIMITED", "导入过于频繁，请稍后重试", {
        status: 429,
        headers: { "Retry-After": String(general.resetInSeconds) },
      });
    }
    const body = await readJsonBody(req, 512 * 1024);
    const parsed = ImportCustomSitesSchema.parse(body);
    if (parsed.sites.length > 1 || parsed.favoriteUrls?.length) {
      const bulk = await cache.checkRateLimit("hub:bulk:" + ipKey, 4, 60);
      if (!bulk.allowed) {
        return apiError("RATE_LIMITED", "批量导入过于频繁，请稍后重试", {
          status: 429,
          headers: { "Retry-After": String(bulk.resetInSeconds) },
        });
      }
    }
    const summary = await importCustomSites(
      clientId,
      parsed.sites,
      parsed.favoriteUrls,
    );

    return apiOk(summary, {
      startedAt,
      headers: isNewCookie
        ? { "Set-Cookie": buildClientCookieHeader(clientId) }
        : undefined,
    });
  } catch (err) {
    return handleUnexpectedApiError(err, startedAt);
  }
}
