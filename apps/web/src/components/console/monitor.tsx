"use client";
import { useState } from "react";
import {
  Activity,
  Database,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  Server,
  Clock3,
} from "lucide-react";
import { SOURCE_ISSUES, SOURCE_LABELS } from "@omnikit/shared";
import {
  dateUTC,
  downloadText,
  requestData,
  describeFailure,
} from "@/lib/client/api";
import type { ConsoleSnapshot } from "@/lib/console/model";

export interface Sample {
  at: string;
  memory: number;
  cpu: number | null;
  latency: number | null;
}
export function asSample(data: ConsoleSnapshot): Sample {
  return {
    at: data.service.timestamp,
    memory: data.process.residentMiB,
    cpu: data.process.cpuPercent,
    latency: data.service.database.ok ? data.service.database.latencyMs : null,
  };
}
function duration(seconds: number) {
  return (
    [
      Math.floor(seconds / 86400) + " 天",
      (Math.floor(seconds / 3600) % 24) + " 时",
      (Math.floor(seconds / 60) % 60) + " 分",
      (seconds % 60) + " 秒",
    ]
      .filter((x) => !x.startsWith("0 "))
      .slice(0, 2)
      .join(" ") || "0 秒"
  );
}
function Measurement({
  label,
  value,
  caption,
  series,
}: {
  label: string;
  value: string;
  caption: string;
  series?: Array<number | null>;
}) {
  const known = series?.filter((n): n is number => n !== null) ?? [];
  const max = Math.max(...known, 1),
    min = Math.min(...known, 0);
  const width = 220,
    step = width / Math.max((series?.length ?? 1) - 1, 1);
  const points = series
    ?.map((n, i) =>
      n === null
        ? ""
        : (i === 0 || series[i - 1] === null ? "M" : "L") +
          (i * step).toFixed(1) +
          " " +
          (34 - (30 * (n - min)) / (max - min)).toFixed(1),
    )
    .join(" ");
  return (
    <div className="em-panel ops-measure">
      <span>{label}</span>
      <strong>{value}</strong>
      {known.length > 1 && (
        <svg
          viewBox="0 0 220 38"
          height={38}
          preserveAspectRatio="none"
          role="img"
          aria-label={label + "最近采样 " + known.join(", ")}
        >
          <path
            d={points}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      <small>{caption}</small>
    </div>
  );
}
export function Monitor({
  data,
  samples,
  refresh,
}: {
  data: ConsoleSnapshot;
  samples: Sample[];
  refresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const { service, process: usage, news } = data;
  const available = news?.feeds.filter((f) => f.fetchedAt) ?? [];
  const count = available.reduce((n, r) => n + r.count, 0);
  const due = news?.feeds.map((f) => f.nextUpdate).sort()[0];
  const warnings =
    news?.feeds.filter((f) => f.issue || f.state === "stale").length || 0;
  const last = samples.at(-1);
  async function update() {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const summary = await requestData<{ updated: number }>(
        "/api/admin/news",
        {
          method: "POST",
          headers: { "x-emimap-action": "refresh" },
          timeout: 85000,
        },
      );
      setNotice(
        "本次更新 " +
          summary.updated +
          " 个来源。未成功的来源保留最近有效快照。",
      );
      refresh();
    } catch (e) {
      setError(describeFailure(e));
      refresh();
    } finally {
      setBusy(false);
    }
  }
  function exportSummary() {
    // 不导出来源地址、代理名称、项目名、服务器变量或工作区任务。
    downloadText(
      "EMIMAP-diagnostics-" + service.timestamp.slice(0, 10) + ".json",
      JSON.stringify(
        {
          service: { ...service, aiGateway: undefined },
          process: usage,
          news,
          samples,
          orbit: {
            state: data.orbit.state,
            queue: data.orbit.queue.state,
            agents: data.orbit.agents.length,
            latencyMs: data.orbit.latencyMs,
          },
        },
        null,
        2,
      ),
      "application/json",
    );
  }
  return (
    <>
      <div className="ops-status">
        <span
          className={
            "em-tag " + (service.status === "healthy" ? "good" : "warn")
          }
        >
          {service.status === "healthy" ? "服务健康" : "部分服务异常"}
        </span>
        <span>EMIMAP {service.version}</span>
        <span>
          <Clock3 size={14} />
          已运行 {duration(service.uptimeSeconds)}
        </span>
        <button className="em-btn em-small" onClick={exportSummary}>
          <Download />
          导出脱敏诊断
        </button>
      </div>
      <div className="ops-measures">
        <Measurement
          label="服务进程内存"
          value={usage.residentMiB + " MiB"}
          caption={"JS 堆 " + usage.heapMiB + " MiB"}
          series={samples.map((s) => s.memory)}
        />
        <Measurement
          label="服务进程 CPU"
          value={last?.cpu != null ? last.cpu + "%" : "等待采样"}
          caption={"按 " + usage.cpuCount + " 个可用逻辑核归一"}
          series={samples.map((s) => s.cpu)}
        />
        <Measurement
          label="数据库响应"
          value={
            service.database.ok
              ? service.database.latencyMs + " ms"
              : "连接异常"
          }
          caption={service.database.driver + " · 站点计数查询"}
          series={samples.map((s) => s.latency)}
        />
        <Measurement
          label="可用磁盘"
          value={
            usage.diskFreeGiB === null ? "未取得" : usage.diskFreeGiB + " GiB"
          }
          caption="应用所在文件系统"
        />
      </div>
      <p className="ops-footnote">
        <Activity size={15} />
        本页已采集 {samples.length} 次，保留最近 30 次测量。曲线按采样顺序展示。
      </p>
      <div className="monitor-columns">
        <section className="ops-panel em-panel">
          <div className="em-section-title">
            <h2>
              <Database />
              新闻索引
            </h2>
            <button
              className="em-btn em-small"
              onClick={update}
              disabled={busy || !news || news.offline || news.updating}
            >
              {busy || news?.updating ? (
                <Loader2 className="animate-spin" />
              ) : (
                <RefreshCw />
              )}
              立即更新
            </button>
          </div>
          {news ? (
            <>
              <p className="em-note">
                {news.offline
                  ? "仅本地数据"
                  : news.auto
                    ? "后台自动检查"
                    : "按需检查"}{" "}
                · 每 {news.intervalDays} 天更新 · {available.length} 个可用快照
                · 合计 {count} 条索引
              </p>
              {due && (
                <p className="em-note">
                  最早到期或重试时间 {dateUTC(due)}
                  {warnings ? " · " + warnings + " 个来源需关注" : ""}
                </p>
              )}
              {notice && (
                <p role="status" className="em-info">
                  {notice}
                </p>
              )}
              {error && (
                <p role="alert" className="em-alert">
                  {error}
                </p>
              )}
              <ul className="monitor-sources">
                {news.feeds.map((f) => (
                  <li key={f.source}>
                    <div>
                      <strong>{f.source}</strong>
                      <span>
                        {f.fetchedAt ? dateUTC(f.fetchedAt, true) : "尚无快照"}
                        {f.issue ? " · " + SOURCE_ISSUES[f.issue] : ""}
                      </span>
                    </div>
                    <b>{f.count}</b>
                    <span
                      className={
                        "em-tag " +
                        (f.issue || f.state === "stale" ? "warn" : "good")
                      }
                    >
                      {SOURCE_LABELS[f.state]}
                    </span>
                  </li>
                ))}
              </ul>
              {!news.feeds.length && (
                <p className="ops-empty">
                  尚无索引。首次查询或手动更新后将显示数据。
                </p>
              )}
            </>
          ) : (
            <p className="em-alert">索引暂不可用，检查数据库连接后重试。</p>
          )}
        </section>
        <section className="ops-panel em-panel">
          <h2>
            <Server />
            服务诊断
          </h2>
          <dl className="ops-diagnostic">
            <div>
              <dt>数据库</dt>
              <dd>
                {service.database.driver} ·{" "}
                {service.database.ok ? "可用" : "异常"}
              </dd>
            </div>
            <div>
              <dt>缓存</dt>
              <dd>
                {service.cache.driver} · {service.cache.ok ? "可用" : "异常"}
              </dd>
            </div>
            <div>
              <dt>预置站点</dt>
              <dd>
                {service.database.ok
                  ? service.database.builtinSiteCount
                  : "未取得"}
              </dd>
            </div>
            <div>
              <dt>OpenAI 密钥</dt>
              <dd>
                {service.aiGateway.openaiServerKeyConfigured
                  ? "已配置"
                  : "未配置"}
              </dd>
            </div>
            <div>
              <dt>Gemini 密钥</dt>
              <dd>
                {service.aiGateway.geminiServerKeyConfigured
                  ? "已配置"
                  : "未配置"}
              </dd>
            </div>
          </dl>
          {!service.database.ok && (
            <p className="em-alert">
              数据库连接失败。检查连接配置和磁盘空间，恢复后刷新状态。
            </p>
          )}
          {service.database.driver === "pglite" && (
            <p className="em-note">
              <HardDrive size={15} />{" "}
              当前为进程内数据库。迁往多实例服务器时请改用
              PostgreSQL，并备份原数据目录。
            </p>
          )}
          {service.cache.driver === "memory-lru" && (
            <p className="em-note">
              当前为进程内缓存，重启会使管理员会话和新闻授权失效。多实例部署建议使用
              Redis。
            </p>
          )}
          <p className="em-note">
            授权新闻筛选可使用已配置的服务端模型。硬件判断只使用个人模型。
          </p>
        </section>
      </div>
    </>
  );
}
