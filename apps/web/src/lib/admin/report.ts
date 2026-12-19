import { version } from "../../../package.json";
import { releaseLine } from "@/lib/version";
import { count, eq } from "drizzle-orm";
import type { HealthReport } from "@omnikit/shared";
import { getReadyDb } from "@/lib/db/client";
import { siteBookmarks } from "@/lib/db/schema";
import { getCacheStore } from "@/lib/cache/store";
import { canInspectService } from "./session";

export async function readAdminReport(): Promise<HealthReport | null> {
  if (!(await canInspectService())) return null;
  const dbStart = Date.now();
  let database: HealthReport["database"];
  try {
    const { db, driver } = await getReadyDb();
    const [row] = await db
      .select({ value: count() })
      .from(siteBookmarks)
      .where(eq(siteBookmarks.isBuiltin, true));
    database = {
      ok: true,
      driver,
      latencyMs: Math.max(0, Date.now() - dbStart),
      builtinSiteCount: Number(row?.value ?? 0),
    };
  } catch {
    database = {
      ok: false,
      driver: /^postgres(ql)?:/.test((process.env.DATABASE_URL || "").trim())
        ? "postgres"
        : "pglite",
      latencyMs: Math.max(0, Date.now() - dbStart),
      builtinSiteCount: 0,
    };
  }

  const cache = getCacheStore();
  const cacheOk = await cache.ping();

  const openaiConfigured = Boolean((process.env.OPENAI_API_KEY || "").trim());
  const geminiConfigured = Boolean((process.env.GEMINI_API_KEY || "").trim());

  const report: HealthReport = {
    status: database.ok && cacheOk ? "healthy" : "degraded",
    service: "emimap",
    version,
    phase: releaseLine + (version.includes("-") ? " development" : " stable"),
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    database,
    cache: {
      ok: cacheOk,
      driver: cache.driver,
    },
    aiGateway: {
      openaiServerKeyConfigured: openaiConfigured,
      geminiServerKeyConfigured: geminiConfigured,
      byokSupported: true,
    },
  };

  return report;
}
