"use client";
import { useEffect, useRef, useState } from "react";
import { Gauge } from "lucide-react";
import { type LatencyNode } from "@/lib/bench/protocol";
import { number } from "@/lib/bench/measure";

type Latency = { name: string; ms: number | null; samples: number };
async function sample(
  node: LatencyNode,
  signal: AbortSignal,
): Promise<Latency> {
  const samples: number[] = [];
  for (let i = 0; i < 3 && !signal.aborted; i++) {
    const current = new AbortController();
    const stop = () => current.abort();
    signal.addEventListener("abort", stop, { once: true });
    const timeout = window.setTimeout(stop, 3000);
    const start = performance.now();
    try {
      const response = await fetch(node.url, {
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: current.signal,
      });
      if (response.ok) samples.push(performance.now() - start);
      await response.body?.cancel().catch(() => undefined);
    } catch {
      /* 不可达、超时或 CORS 拒绝时不计入有效样本。 */
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", stop);
    }
  }
  samples.sort((a, b) => a - b);
  const size = samples.length;
  const ms = size
    ? (samples[Math.floor((size - 1) / 2)]! + samples[Math.floor(size / 2)]!) /
      2
    : null;
  return { name: node.name, ms, samples: size };
}

export function NetworkPanel({
  nodes,
  locked,
  block,
}: {
  nodes: LatencyNode[];
  locked: boolean;
  block: (v: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [results, show] = useState<Latency[]>([]);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function run() {
    if (active.current) return;
    const ctrl = new AbortController();
    active.current = ctrl;
    setBusy(true);
    block(true);
    try {
      const list = await Promise.all(
        nodes.map((node) => sample(node, ctrl.signal)),
      );
      if (!ctrl.signal.aborted)
        show(list.sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity)));
    } finally {
      active.current = null;
      setBusy(false);
      block(false);
    }
  }
  return (
    <section aria-labelledby="network-title" className="em-panel bench-section">
      <div className="em-section-title">
        <h2 id="network-title">
          <Gauge />
          节点延迟
        </h2>
        <button
          className="em-btn"
          disabled={locked && !busy}
          onClick={() => (busy ? active.current?.abort() : void run())}
        >
          {busy ? "停止测量" : "测量节点延迟"}
        </button>
      </div>
      <p className="em-note">
        对 {nodes.length} 个节点分别请求三次，按有效 HTTP 响应时间的中位数排序。
      </p>
      <ul className="bench-nodes" aria-live="polite">
        {(results.length
          ? results
          : nodes.map((n) => ({ name: n.name, samples: 0, ms: null }))
        ).map((n) => (
          <li key={n.name}>
            <span>{n.name}</span>
            <span>{results.length ? n.samples + " / 3 次有效" : ""}</span>
            <strong>
              {busy
                ? "测量中…"
                : n.ms === null
                  ? results.length
                    ? "不可用"
                    : "待测"
                  : number.format(n.ms) + " ms"}
            </strong>
          </li>
        ))}
      </ul>
      {nodes.some((n) => n.url.startsWith("https://")) && (
        <details>
          <summary className="em-note">查看外部节点域名</summary>
          {nodes
            .filter((n) => n.url.startsWith("https://"))
            .map((n) => (
              <p className="em-note" key={n.name}>
                {n.name} · {new URL(n.url).hostname}
              </p>
            ))}
        </details>
      )}
    </section>
  );
}
