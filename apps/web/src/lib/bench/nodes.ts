import type { LatencyNode } from "./protocol";

export function getNodes(): LatencyNode[] {
  const nodes = new Map<string, string>([
    [
      process.env.EMIMAP_DESKTOP === "1" ? "本机服务" : "当前站点",
      "/bench/ping.json",
    ],
  ]);
  for (const item of (process.env.BENCH_LATENCY_ENDPOINTS || "")
    .split(",")
    .slice(0, 5)) {
    const separator = item.indexOf("=");
    if (separator < 1) continue;
    const name = item.slice(0, separator).trim();
    if (nodes.has(name) || name.length > 40) continue;
    try {
      const url = new URL(item.slice(separator + 1).trim());
      if (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      )
        nodes.set(name, url.href);
    } catch {
      /* 忽略未正确配置的节点。 */
    }
  }
  return Array.from(nodes, ([name, url]) => ({ name, url }));
}
