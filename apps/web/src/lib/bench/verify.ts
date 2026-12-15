import { setImmediate as yieldToIO } from "node:timers/promises";
import { cpuChunk, cpuIterations } from "../../../public/bench/workload.mjs";

// 逐段复算相同的整数负载，在各段之间让出事件循环，避免阻塞地图、搜索和其他用户的请求。
export async function matchesProof(
  seed: number,
  proof: number,
  signal?: AbortSignal,
) {
  let value = seed;
  const chunk = 500_000;
  for (let i = 0; i < cpuIterations; i += chunk) {
    signal?.throwIfAborted();
    value = cpuChunk(value, i, Math.min(cpuIterations, i + chunk));
    await yieldToIO();
  }
  return value === proof;
}
