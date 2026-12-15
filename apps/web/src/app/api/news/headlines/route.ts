import { requirePersonalModel } from "@/lib/ai/personal";
import { UnifiedAIError } from "@/lib/ai/unified-client";
import { getCacheStore } from "@/lib/cache/store";
import {
  apiError,
  apiOk,
  readJsonBody,
  handleUnexpectedApiError,
} from "@/lib/http/api-response";
import { resolveClientWorkspaceId } from "@/lib/session/client-id";
import { headlineSchema, translateHeadlines } from "@/lib/news/headlines";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const data = headlineSchema.parse(await readJsonBody(req, 16_384));
    requirePersonalModel(data);
    const { clientId } = await resolveClientWorkspaceId();
    if (
      !(
        await getCacheStore().checkRateLimit(
          "news:headlines:" + clientId,
          6,
          60,
        )
      ).allowed
    )
      return apiError("RATE_LIMITED", "请稍后再请求个人模型。", {
        status: 429,
      });
    try {
      return apiOk(await translateHeadlines(data, req.signal), { startedAt });
    } catch (error) {
      if (error instanceof UnifiedAIError) throw error;
      return apiError(
        "UPSTREAM_ERROR",
        "没有得到可核对的译文，请阅读原报道。",
        { status: 502, startedAt },
      );
    }
  } catch (error) {
    if (error instanceof UnifiedAIError)
      return apiError(error.code, error.message, {
        status: error.status,
        startedAt,
      });
    return handleUnexpectedApiError(error, startedAt);
  }
}
