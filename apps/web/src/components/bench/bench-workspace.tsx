"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ChevronRight,
  LoaderCircle,
  Play,
  Square,
} from "lucide-react";
import { isHandheld } from "@omnikit/shared";
import { useAppUI } from "@/components/providers/app-providers";
import {
  resultSchema,
  type BenchmarkEnvironment,
  type BenchmarkResult,
  type LatencyNode,
  type Metric,
} from "@/lib/bench/protocol";
import { getEnvironment, measure, newId, number } from "@/lib/bench/measure";
import { type Hardware } from "@/lib/bench/hardware";
import { dateUTC } from "@/lib/client/api";
import { DevicePanel } from "./device-panel";
import { HistoryPanel } from "./history-panel";
import { RankingPanel } from "./ranking-panel";
import { NetworkPanel } from "./network-panel";
import { suites, measuredFields } from "./suites";
import { RepeatPanel, type SeriesRun } from "./series";
import "./bench.css";

const historyKey = "omnikit:browser-bench-1";
function rest(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = window.setTimeout(finish, 500);
    if (signal.aborted) finish();
    else signal.addEventListener("abort", finish, { once: true });
  });
}
function recent(): BenchmarkResult[] {
  const raw = localStorage.getItem(historyKey);
  if (!raw) return [];
  if (raw.length > 512000) throw new Error();
  const list: unknown = JSON.parse(raw);
  if (!Array.isArray(list)) throw new Error();
  return list.slice(0, 40).flatMap((item) => {
    const row = resultSchema.safeParse(item);
    return row.success ? [row.data] : [];
  });
}

function Trend({ values }: { values: number[] }) {
  const low = Math.min(...values),
    span = Math.max(...values) - low || 1;
  const points = values
    .map((v, i) =>
      [2 + (74 * i) / (values.length - 1), 19 - ((v - low) * 16) / span].join(
        ",",
      ),
    )
    .join(" ");
  return (
    <svg
      aria-label={"最近 " + values.length + " 次趋势"}
      className="mini-graph"
      viewBox="0 0 78 22"
      role="img"
    >
      <path d="M2 20H76" stroke="currentColor" strokeOpacity=".2" />
      <polyline
        points={points}
        stroke="currentColor"
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BenchWorkspace({ nodes }: { nodes: LatencyNode[] }) {
  const { platform } = useAppUI();
  const mobile = isHandheld(platform);
  const desktop = platform === "desktop";
  const [env, setEnv] = useState<BenchmarkEnvironment>();
  const [base, setBase] = useState<Hardware>({});
  const [history, setHistory] = useState<BenchmarkResult[]>([]);
  const [session, updateSession] = useState<BenchmarkResult[]>([]);
  const [active, setActive] = useState<Metric>();
  const [progress, setProgress] = useState("");
  const [series, updateSeries] = useState<SeriesRun>();
  const [block, setBlock] = useState(false);
  const [rank, setRank] = useState(false);
  const [problem, setProblem] = useState<Partial<Record<Metric, string>>>({});
  const [notice, info] = useState("");
  const [historyNotice, storageWarning] = useState("");
  const job = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const latest = useRef<BenchmarkResult[]>([]);
  const storageOkay = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const device = getEnvironment();
    setEnv(device.env);
    setBase(device.hardware);
    function read() {
      if (job.current) return;
      try {
        latest.current = recent();
        setHistory(latest.current);
        storageOkay.current = true;
      } catch {
        storageWarning("无法读取历史，当前结果仅保留在本页。");
        storageOkay.current = false;
      }
    }
    read();
    function stop() {
      if (document.hidden) job.current?.abort();
    }
    function sync(event: StorageEvent) {
      if (!event.key || event.key === historyKey) read();
    }
    document.addEventListener("visibilitychange", stop);
    window.addEventListener("storage", sync);
    return () => {
      mounted.current = false;
      job.current?.abort();
      document.removeEventListener("visibilitychange", stop);
      window.removeEventListener("storage", sync);
    };
  }, []);
  function add(entry: BenchmarkResult) {
    updateSession((rows) => [
      entry,
      ...rows.filter((r) => r.metric !== entry.metric),
    ]);
    let list = [entry, ...latest.current].slice(0, 40);
    if (storageOkay.current)
      try {
        list = [entry, ...recent()].slice(0, 40);
        localStorage.setItem(historyKey, JSON.stringify(list));
      } catch {
        storageOkay.current = false;
        storageWarning("浏览器存储不可用，新结果仅保留在本页。");
      }
    latest.current = list;
    setHistory(list);
  }
  function clear() {
    try {
      localStorage.removeItem(historyKey);
      storageOkay.current = true;
      storageWarning("");
      setHistory([]);
      latest.current = [];
      updateSession([]);
      updateSeries(undefined);
      info("");
      setProblem({});
    } catch {
      storageWarning("无法清空本机存储，请检查浏览器权限。");
    }
  }
  async function run(metrics: Metric[], challengeSeed?: number) {
    if (job.current || !env || document.hidden) return;
    const ctrl = new AbortController();
    job.current = ctrl;
    const planned = metrics.length;
    const repeat = planned > 1 && new Set(metrics).size === 1;
    const seed = repeat ? Math.floor(Math.random() * 0x7fffffff) : undefined;
    const rows: BenchmarkResult[] = [];
    const report = (status: SeriesRun["status"]) => {
      if (repeat && mounted.current)
        updateSeries({ planned, rows: [...rows], status });
    };
    report("running");
    info("");
    let completed = 0,
      output;
    try {
      for (const [i, metric] of metrics.entries()) {
        if (repeat && i) await rest(ctrl.signal);
        if (ctrl.signal.aborted) break;
        setProgress(
          planned > 1
            ? (repeat ? "复测中 " : "测试中 ") + (i + 1) + " / " + planned
            : "",
        );
        setActive(metric);
        setProblem((prev) => ({ ...prev, [metric]: undefined }));
        try {
          const value = await measure(
            metric,
            challengeSeed ?? seed ?? Math.floor(Math.random() * 0x7fffffff),
            ctrl.signal,
          );
          if (ctrl.signal.aborted || !mounted.current) break;
          const result = {
            metric,
            id: newId(),
            value: value.value,
            durationMs: value.durationMs,
            at: new Date().toISOString(),
            environment: env,
          };
          add(result);
          if (repeat) {
            rows.unshift(result);
            report("running");
          }
          completed++;
          output = value;
        } catch (e) {
          if (!ctrl.signal.aborted)
            setProblem((prev) => ({
              ...prev,
              [metric]: e instanceof Error ? e.message : "测试未完成",
            }));
          if (repeat) break;
        }
      }
      if (ctrl.signal.aborted) {
        report("stopped");
        info("测试已停止。请保持页面在前台，已完成的结果仍会保留。");
        return;
      }
      if (repeat) report(completed === planned ? "done" : "failed");
      else if (metrics.length > 1)
        info(
          "已完成 " +
            completed +
            " / " +
            metrics.length +
            " 项。" +
            (completed !== metrics.length
              ? "请查看未完成项的说明。"
              : "结果已记录。"),
        );
      return output;
    } finally {
      job.current = null;
      if (mounted.current) {
        setActive(undefined);
        setProgress("");
      }
    }
  }
  const busy = !!active || block || rank || !env;
  return (
    <div className="workspace-frame bench">
      <header className="em-page-title">
        <div>
          <h1>{mobile ? "手机检测与跑分" : "电脑检测与跑分"}</h1>
          <p>
            {mobile
              ? "Andmore · 测试时请保持页面在前台。"
              : "在当前设备实测。请保持页面在前台，关闭不必要的后台应用。"}
          </p>
        </div>
        <div className="em-actions">
          {!mobile && (
            <Link href="/jimi-master" className="em-btn">
              基米大师
              <ArrowUpRight />
            </Link>
          )}
          {active ? (
            <button
              className="em-btn em-danger"
              onClick={() => job.current?.abort()}
            >
              <Square />
              停止测试
            </button>
          ) : (
            <button
              className="em-btn em-primary"
              disabled={busy}
              onClick={() => void run(suites.map((s) => s.id))}
            >
              <Play />
              开始全部测试
            </button>
          )}
        </div>
      </header>
      <DevicePanel
        base={base}
        scores={measuredFields(session)}
        locked={!!active || rank || block}
        onBusy={setBlock}
      />
      <section aria-label="浏览器基准测试" className="bench-suite">
        <div className="em-section-title">
          <h2>性能测试</h2>
          <span className="em-note">
            {progress || "本机运行 · 成绩越高越好"}
          </span>
        </div>
        {notice && (
          <p role="status" className="em-info">
            {notice}
          </p>
        )}
        <div className="bench-tiles">
          {suites.map((s) => {
            const rows = history.filter((item) => item.metric === s.id);
            const result = rows[0],
              Icon = s.icon;
            const testing = active === s.id;
            const message = problem[s.id];
            return (
              <article
                className="em-panel bench-tile"
                key={s.id}
                data-running={testing}
              >
                <div className="tile-name">
                  <Icon />
                  <h3>{s.label}</h3>
                </div>
                <p>{s.detail}</p>
                <output data-bench-result={s.id} aria-live="polite">
                  {testing ? (
                    <span>
                      <LoaderCircle className="animate-spin" />
                      测试中
                    </span>
                  ) : result ? (
                    <>
                      <strong>{number.format(result.value)}</strong>
                      {" " + s.unit}
                    </>
                  ) : message ? (
                    "未完成"
                  ) : (
                    "等待测试"
                  )}
                </output>
                {message && (
                  <p className="tile-warning" role="status">
                    {message}
                    {result ? "。显示上次成功结果。" : ""}
                  </p>
                )}
                <div className="tile-bottom">
                  <button
                    type="button"
                    className="em-link"
                    aria-label={(result ? "再次测试" : "单项测试") + s.label}
                    disabled={busy}
                    onClick={() => void run([s.id])}
                  >
                    {result ? "再次测试" : "单项测试"}
                    <ChevronRight size={14} />
                  </button>
                  {rows.length > 1 && (
                    <Trend
                      values={rows
                        .slice(0, 12)
                        .map((row) => row.value)
                        .reverse()}
                    />
                  )}
                </div>
                {result && (
                  <time dateTime={result.at}>{dateUTC(result.at, true)}</time>
                )}
              </article>
            );
          })}
        </div>
        <RepeatPanel
          busy={busy}
          series={series}
          stop={() => job.current?.abort()}
          start={(metric, count) =>
            void run(Array.from({ length: count }, () => metric))
          }
        />
        <details className="bench-method">
          <summary>查看测试方法与限制</summary>
          <p>
            单线程使用 CPU-1 的 2000
            万次整数负载，预热不计时。并行测试最多启动四个
            Worker，计时包含线程准备。图形测试使用 512 × 512 离屏 WebGL 2
            和同步读回。
          </p>
          <p>
            内存测试分配两个 32 MiB 缓冲区。存储测试写入 16 MiB
            站点私有临时文件，刷新并回读校验后删除。浏览器沙箱和缓存会影响结果。设备过热时请暂停测试。
          </p>
          {desktop && (
            <p>原生基准请在基米大师中运行。不同负载的分数需分别比较。</p>
          )}
        </details>
      </section>
      <div className="bench-grid">
        <div className="bench-left">
          <HistoryPanel
            history={history}
            notice={historyNotice}
            busy={busy}
            clear={clear}
          />
          <NetworkPanel nodes={nodes} locked={busy} block={setBlock} />
        </div>
        <RankingPanel
          cores={env?.cores || 0}
          locked={!!active || block || !env}
          test={(seed) => run(["cpu"], seed)}
          block={setRank}
        />
      </div>
    </div>
  );
}
