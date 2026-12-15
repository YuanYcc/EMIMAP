import { createHash } from "node:crypto";
import { canInspectService } from "@/lib/admin/session";
import { getCacheStore } from "@/lib/cache/store";
import { manualJobSchema, orbitNotes } from "@/lib/console/model";
import { reserve } from "@/lib/console/orbit";
import { readSnapshot } from "@/lib/console/snapshot";
import {
  apiError,
  apiOk,
  handleUnexpectedApiError,
  readJsonBody,
} from "@/lib/http/api-response";

export const dynamic = "force-dynamic";
const forbidden = () =>
  Response.json(
    { ok: false },
    { status: 403, headers: { "Cache-Control": "private, no-store" } },
  );
export async function GET() {
  const start = Date.now();
  try {
    if (!(await canInspectService())) return forbidden();
    const cache = getCacheStore();
    if (!(await cache.checkRateLimit("admin:console", 40, 60)).allowed)
      return apiError("RATE_LIMITED", "刷新过于频繁，请稍后再试", {
        status: 429,
      });
    const value = await readSnapshot();
    return value ? apiOk(value, { startedAt: start }) : forbidden();
  } catch (e) {
    return handleUnexpectedApiError(e, start);
  }
}

export async function POST(req: Request) {
  const start = Date.now();
  try {
    if (!(await canInspectService()) || req.headers.get("x-emimap-action") !== "reserve")
      return forbidden();
    const parsed = manualJobSchema.parse(await readJsonBody(req, 2048));
    const cache = getCacheStore();
    const id = createHash("sha256")
      .update(JSON.stringify(parsed))
      .digest("hex");
    if (
      !(await cache.checkRateLimit("admin:queue", 10, 60)).allowed ||
      !(await cache.checkRateLimit("admin:reserve:" + id, 1, 90)).allowed
    ) {
      return apiError(
        "RATE_LIMITED",
        "操作频繁或已提交相同预约。请核对队列后再试。",
        { status: 429 },
      );
    }
    const result = await reserve(parsed);
    if (result.state !== "ready") {
      return apiError(
        "UPSTREAM_ERROR",
        "OrbitRun " + orbitNotes[result.state] + "。请先刷新确认队列状态。",
        { status: result.state === "disabled" ? 403 : 502 },
      );
    }
    return apiOk(result, { status: 201, startedAt: start });
  } catch (e) {
    return handleUnexpectedApiError(e, start);
  }
}
