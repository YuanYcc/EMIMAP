import { canInspectService } from "@/lib/admin/session";
import {
  companionState,
  consent,
  setCompanion,
} from "@/lib/console/orbit-local";
import { apiOk, readJsonBody } from "@/lib/http/api-response";
export const dynamic = "force-dynamic";
const denied = () =>
  new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
const local = async () =>
  process.env.EMIMAP_DESKTOP === "1" && (await canInspectService());
export async function GET() {
  if (!(await local())) return denied();
  return apiOk(await companionState());
}
export async function POST(req: Request) {
  if (
    !(await local()) ||
    req.headers.get("origin") !== "http://127.0.0.1:" + process.env.PORT
  )
    return denied();
  try {
    const mode = consent.parse(await readJsonBody(req, 64));
    await setCompanion(mode);
    return apiOk(await companionState());
  } catch {
    return new Response(null, {
      status: 409,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
