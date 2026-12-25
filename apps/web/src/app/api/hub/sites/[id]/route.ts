import { readJsonBody } from "@/lib/http/api-response";
import { NextRequest } from "next/server";
import { z } from "zod";
import { UpdateSitePatchSchema } from "@omnikit/shared";
import {
  deleteCustomSite,
  HubServiceError,
  updateSiteForClient,
} from "@/lib/hub/service";
import {
  apiError,
  apiOk,
  handleUnexpectedApiError,
} from "@/lib/http/api-response";
import { getCacheStore } from "@/lib/cache/store";
import {
  buildClientCookieHeader,
  resolveClientIpKey,
  resolveClientWorkspaceId,
} from "@/lib/session/client-id";

export const dynamic = "force-dynamic";

const SiteIdSchema = z.string().uuid("无效的站点 ID 格式");

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const startedAt = Date.now();
  try {
    const ipKey = await resolveClientIpKey(req);
    if (
      !(await getCacheStore().checkRateLimit(`hub:mutate:${ipKey}`, 60, 60))
        .allowed
    ) {
      return apiError("RATE_LIMITED", "操作过于频繁，请稍后重试", {
        status: 429,
        startedAt,
      });
    }
    const { id } = await context.params;
    const validId = SiteIdSchema.parse(id);
    const { clientId, isNewCookie } = await resolveClientWorkspaceId();
    const body = await readJsonBody(req);
    const patch = UpdateSitePatchSchema.parse(body);

    const updated = await updateSiteForClient(clientId, validId, patch);
    return apiOk(updated, {
      startedAt,
      headers: isNewCookie
        ? { "Set-Cookie": buildClientCookieHeader(clientId) }
        : undefined,
    });
  } catch (err) {
    if (err instanceof HubServiceError) {
      return apiError(err.code, err.message, {
        status: err.code === "NOT_FOUND" ? 404 : 403,
        startedAt,
      });
    }
    return handleUnexpectedApiError(err, startedAt);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const startedAt = Date.now();
  try {
    const ipKey = await resolveClientIpKey(req);
    if (
      !(await getCacheStore().checkRateLimit(`hub:mutate:${ipKey}`, 60, 60))
        .allowed
    ) {
      return apiError("RATE_LIMITED", "操作过于频繁，请稍后重试", {
        status: 429,
        startedAt,
      });
    }
    const { id } = await context.params;
    const validId = SiteIdSchema.parse(id);
    const { clientId, isNewCookie } = await resolveClientWorkspaceId();

    const deleted = await deleteCustomSite(clientId, validId);
    return apiOk(deleted, {
      startedAt,
      headers: isNewCookie
        ? { "Set-Cookie": buildClientCookieHeader(clientId) }
        : undefined,
    });
  } catch (err) {
    if (err instanceof HubServiceError) {
      return apiError(err.code, err.message, {
        status: err.code === "NOT_FOUND" ? 404 : 403,
        startedAt,
      });
    }
    return handleUnexpectedApiError(err, startedAt);
  }
}
