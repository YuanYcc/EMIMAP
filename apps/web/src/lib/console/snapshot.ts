import { statfs } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { readAdminReport } from "@/lib/admin/report";
import { newsStatus } from "@/lib/news/snapshots";
import { readOrbit } from "./orbit";
import type { ConsoleSnapshot } from "./model";

let previous: { at: number; usage: NodeJS.CpuUsage } | undefined;
async function readUsage(): Promise<ConsoleSnapshot["process"]> {
  const usage = process.cpuUsage();
  const now = performance.now();
  const memory = process.memoryUsage();
  const cpuCount = Math.max(1, availableParallelism());
  let cpuPercent: number | null = null;
  if (previous && now - previous.at >= 1000 && now - previous.at <= 300000) {
    const cpuTime =
      (usage.user +
        usage.system -
        previous.usage.system -
        previous.usage.user) /
      1000;
    cpuPercent = Math.min(
      100,
      Math.max(
        0,
        Math.round((1000 * cpuTime) / (now - previous.at) / cpuCount) / 10,
      ),
    );
  }
  if (!previous || now - previous.at >= 1000) previous = { at: now, usage };
  const diskFreeGiB = await statfs(process.cwd())
    .then(
      (stat) => Math.round(((stat.bavail * stat.bsize) / 1024 ** 3) * 10) / 10,
    )
    .catch(() => null);
  return {
    cpuCount,
    cpuPercent,
    diskFreeGiB,
    residentMiB: Math.round(memory.rss / 1024 ** 2),
    heapMiB: Math.round(memory.heapUsed / 1024 ** 2),
  };
}
export async function readSnapshot(): Promise<ConsoleSnapshot | null> {
  const service = await readAdminReport();
  if (!service) return null;
  const [usage, news, orbit] = await Promise.all([
    readUsage(),
    service.database.ok ? newsStatus().catch(() => null) : null,
    readOrbit(),
  ]);
  const index = news
    ? { ...news, feeds: news.feeds.map(({ url: _, ...feed }) => feed) }
    : null;
  return { service, process: usage, news: index, orbit };
}
