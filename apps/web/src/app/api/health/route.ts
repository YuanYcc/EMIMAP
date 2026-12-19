import { sql } from "drizzle-orm";
import { getReadyDb } from "@/lib/db/client";
import { getCacheStore } from "@/lib/cache/store";
import { readinessProbe } from "@/lib/http/readiness";

export const dynamic = "force-dynamic";

// PGlite may also need to load its WASM module on first use.
const external = /^postgres(?:ql)?:\/\//.test(
  process.env.DATABASE_URL?.trim() ?? "",
);
const ready = readinessProbe(
  async () => {
    const { db } = await getReadyDb();
    await db.execute(sql`SELECT 1`);
    return getCacheStore().ping();
  },
  external ? 3500 : 6500,
);

export async function GET() {
  const healthy = await ready();
  return Response.json(
    { ok: healthy, data: { status: healthy ? "healthy" : "degraded" } },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
