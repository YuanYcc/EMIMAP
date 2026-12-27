import { readJsonBody } from "@/lib/http/api-response";
import { and, count, desc, eq, gt } from "drizzle-orm";
import {
  cpuIterations,
  cpuVersion,
} from "../../../../../public/bench/workload.mjs";
import { getCacheStore } from "@/lib/cache/store";
import { getReadyDb } from "@/lib/db/client";
import { benchmarkRuns } from "@/lib/db/schema";
import {
  resolveClientIpKey,
  resolveClientWorkspaceId,
} from "@/lib/session/client-id";
import { osFamily, submissionSchema } from "@/lib/bench/protocol";
import { matchesProof } from "@/lib/bench/verify";

export const dynamic = "force-dynamic";
const mode = "browser-cpu";
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) =>
  Response.json({ error }, { status, headers });
const suite = and(
  eq(benchmarkRuns.executionMode, mode),
  eq(benchmarkRuns.suiteVersion, cpuVersion),
);

export async function GET() {
  try {
    const { db } = await getReadyDb();
    const scores = await db
      .select({
        id: benchmarkRuns.id,
        cpuSingleScore: benchmarkRuns.cpuSingleScore,
        logicalCores: benchmarkRuns.logicalCores,
        osInfo: benchmarkRuns.osInfo,
        createdAt: benchmarkRuns.createdAt,
      })
      .from(benchmarkRuns)
      .where(suite)
      .orderBy(
        desc(benchmarkRuns.cpuSingleScore),
        benchmarkRuns.createdAt,
        benchmarkRuns.id,
      )
      .limit(20);
    return Response.json(scores, { headers });
  } catch {
    return fail("榜单暂时不可读，已保留本地测试。", 503);
  }
}

export async function POST(req: Request) {
  try {
    const input = submissionSchema.safeParse(
      await readJsonBody(req, 2048).catch(() => null),
    );
    if (!input.success) return fail("成绩格式无效", 400);
    const { clientId } = await resolveClientWorkspaceId(req);
    const ipKey = await resolveClientIpKey(req);
    const cache = getCacheStore();
    const allowed = await cache.checkRateLimit(
      "bench:submit:" + ipKey,
      8,
      60,
    );
    if (!allowed.allowed) return fail("请稍后再提交", 429);
    const key = "bench:challenge:" + input.data.id;
    const challenge = await cache.get<{
      clientId: string;
      seed: number;
      started: number;
    }>(key);
    const elapsed = Date.now() - (challenge?.started ?? 0);
    if (
      !challenge ||
      challenge.clientId !== clientId ||
      elapsed > 180000 ||
      input.data.durationMs > elapsed + 2
    )
      return fail("挑战无效或已过期，请重新运行榜单测试。", 422);
    if (!(await cache.checkRateLimit("bench:proof:global", 180, 60)).allowed)
      return fail("榜单校验繁忙，请稍后重试。", 429);
    const consumed = await cache.compareExchange(key, challenge, null, 1);
    if (!consumed) return fail("挑战无效或已过期，请重新运行榜单测试。", 422);
    if (!(await matchesProof(challenge.seed, input.data.proof, req.signal)))
      return fail("校验值与固定负载不符，请重新测试。", 422);

    const score = Math.round(cpuIterations / input.data.durationMs);
    const { db } = await getReadyDb();
    // 只验证计算结果。计时和线程数来自客户端，不将这些数据标为已认证。
    const [saved] = await db
      .insert(benchmarkRuns)
      .values({
        id: input.data.id,
        executionMode: mode,
        suiteVersion: cpuVersion,
        osInfo: osFamily(req.headers.get("user-agent") || ""),
        logicalCores: input.data.logicalCores,
        cpuLabel: "浏览器未提供",
        gpuLabel: "未采集",
        cpuSingleScore: score,
        // 原始表这些列有 NOT NULL 约束。只展示 measured 中的单项。
        cpuMultiScore: 0,
        gpuScore: 0,
        memoryScore: 0,
        storageScore: 0,
        totalScore: score,
        environmentMeta: {
          proofChecked: true,
          measured: ["cpuSingleScore"],
          durationMs: input.data.durationMs,
        },
      })
      .onConflictDoNothing()
      .returning({ id: benchmarkRuns.id });
    if (!saved) return fail("这个测试挑战已提交", 409);
    const [ahead] = await db
      .select({ n: count() })
      .from(benchmarkRuns)
      .where(and(suite, gt(benchmarkRuns.cpuSingleScore, score)))
      .catch(() => []);
    return Response.json(
      { id: saved.id, position: ahead ? ahead.n + 1 : undefined },
      { status: 201, headers },
    );
  } catch {
    return fail("榜单服务暂不可用，请检查榜单后重试。", 503);
  }
}
