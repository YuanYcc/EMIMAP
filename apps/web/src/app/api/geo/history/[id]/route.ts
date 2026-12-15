import { z } from "zod";
import { NextRequest } from "next/server";
import { deleteGeoQuestion } from "@/lib/geo/service";
import {
  apiError,
  apiOk,
  handleUnexpectedApiError,
} from "@/lib/http/api-response";
import { resolveClientWorkspaceId } from "@/lib/session/client-id";

export const dynamic = "force-dynamic";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const startedAt = Date.now();
  try {
    const { clientId } = await resolveClientWorkspaceId();
    const id = z.string().uuid("历史记录编号无效").parse((await context.params).id);
    const removed = await deleteGeoQuestion(clientId, id);
    if (!removed) {
      return apiError("NOT_FOUND", "未找到对应的历史记录或无权删除", {
        status: 404,
        startedAt,
      });
    }
    return apiOk({ deletedId: id }, { startedAt });
  } catch (err) {
    return handleUnexpectedApiError(err, startedAt);
  }
}
