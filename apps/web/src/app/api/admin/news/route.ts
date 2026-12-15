import { canInspectService } from "@/lib/admin/session";
import { syncNews, newsStatus, SnapshotWriteError } from "@/lib/news/snapshots";
import {
  apiError,
  apiOk,
  handleUnexpectedApiError,
} from "@/lib/http/api-response";
import { getCacheStore } from "@/lib/cache/store";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  if (!(await canInspectService()))
    return Response.json(
      { ok: false },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  const startedAt = Date.now();
  try {
    if (req.headers.get("x-emimap-action") !== "refresh")
      return apiError("FORBIDDEN_OPERATION", "缺少操作确认", { status: 403 });
    if (!(await getCacheStore().checkRateLimit("admin:news", 1, 60)).allowed)
      return apiError("RATE_LIMITED", "刷新间隔为一分钟", { status: 429 });
    const updated = await syncNews(true);
    return apiOk(
      { updated: updated.size, status: await newsStatus() },
      { startedAt },
    );
  } catch (error) {
    if (error instanceof SnapshotWriteError) {
      return apiError(
        "INTERNAL_ERROR",
        `更新了 ${error.updated} 个来源，另有 ${error.failed} 个快照写入失败。请检查数据库连接和可用空间。`,
        { status: 503, startedAt },
      );
    }
    return handleUnexpectedApiError(error, startedAt);
  }
}
