"use client";

import { useState } from "react";
import { ArrowUpRight, Clock3, Orbit, Plus, ShieldCheck } from "lucide-react";
import { dateUTC } from "@/lib/client/api";
import {
  blockReasons,
  forecasts,
  jobStates,
  orbitNotes,
  workTypes,
  type Integration,
  type OrbitJob,
} from "@/lib/console/model";
import { confirmedReset } from "@/lib/console/orbit-metrics";
import { OrbitReadings, useOrbitClock } from "./orbit-readings";
import "./orbit.css";

export { ReserveDialog } from "./orbit-reserve";

const modeLabel = {
  manual: "手动",
  recommended: "建议",
  auto: "自动",
  unknown: "未知模式",
};

function QueueEntry({ job }: { job: OrbitJob }) {
  return (
    <li>
      <div>
        <strong>{job.project}</strong>
        <span
          className={
            "em-tag " +
            (job.status === "ready"
              ? "good"
              : job.status === "blocked" || job.status === "refused"
                ? "warn"
                : "")
          }
        >
          {jobStates[job.status]}
        </span>
      </div>
      <small>
        {modeLabel[job.mode]}
        {job.type ? " · " + workTypes[job.type] : ""} · 优先级 {job.priority} ·
        预留 {Number((job.reserved * 100).toFixed(2))}%
        {job.minRemaining != null
          ? " · 最低剩余 " + Number((job.minRemaining * 100).toFixed(2)) + "%"
          : ""}
      </small>
      {job.reset && (
        <small>
          登记重置点{" "}
          <time dateTime={job.reset}>{dateUTC(job.reset, true)}</time>
        </small>
      )}
      {job.reason && (
        <small className="orbit-reason">{blockReasons[job.reason]}</small>
      )}
    </li>
  );
}

function QueuePanel({
  data,
  write,
  create,
  now,
}: {
  data: Integration;
  write: boolean;
  create: () => void;
  now: number;
}) {
  const { queue } = data;
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const ready = queue.state === "ready";
  const reset = confirmedReset(data.codexWindow, now);
  const jobs = queue.jobs.filter(
    (j) =>
      (!filter || j.status === filter) &&
      j.project.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <section className="em-panel ops-panel" id="orbit-queue" tabIndex={-1}>
      <div className="em-section-title">
        <h2>
          <Clock3 />
          项目队列{" "}
          <small>{ready || queue.total ? queue.total + " 项" : ""}</small>
        </h2>
        {write && ready && (
          <button className="em-btn em-primary em-small" onClick={create}>
            <Plus />
            手动预约
          </button>
        )}
      </div>
      <p className="em-note">
        {queue.state === "unsupported"
          ? "当前 OrbitRun 未开放队列，请检查所用版本及实验功能设置。"
          : queue.state === "partial"
            ? "队列中存在格式异常的条目。当前仅展示可核对的预约，写入暂停。"
            : !ready
              ? "队列接口 · " + orbitNotes[queue.state]
              : !write && queue.writable
                ? "当前保留上次读取的队列，写入已暂停。"
                : queue.writable
                  ? "仅登记手动预约，未授权执行命令或分派任务。"
                  : "只读连接。需要登记预约时，请检查双方的授权设置。"}
      </p>
      <div className="orbit-reference">
        <strong>Codex · 5 小时窗口</strong>
        <span>
          {data.quotaState !== "ready"
            ? "配额接口 · " + orbitNotes[data.quotaState]
            : reset
              ? "重置于 " + dateUTC(reset, true)
              : data.quota && data.quota !== "unknown"
                ? forecasts[data.quota]
                : "暂无近期重置读数"}
        </span>
      </div>
      {(queue.jobs.length > 3 || query || filter) && (
        <div className="orbit-filters">
          <input
            type="search"
            placeholder="搜索项目"
            aria-label="搜索预约项目"
            maxLength={60}
            className="em-control"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            className="em-control"
            aria-label="预约状态"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">全部状态</option>
            {Object.entries(jobStates).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}
      {queue.total > 40 && <p className="em-note">仅展示和筛选最近 40 项。</p>}
      {jobs.length > 0 ? (
        <ul className="orbit-queue">
          {jobs.map((job, i) => (
            <QueueEntry job={job} key={i} />
          ))}
        </ul>
      ) : (
        ready && (
          <p role="status" className="ops-empty">
            {queue.total ? "没有符合筛选条件的预约" : "队列为空"}
          </p>
        )
      )}
    </section>
  );
}

export function OrbitPanel({
  local,
  data,
  write,
  create,
}: {
  local: boolean;
  data: Integration;
  write: boolean;
  create: () => void;
}) {
  const now = useOrbitClock();
  const available = data.state === "ready" || data.state === "partial";
  return (
    <>
      <section className="em-panel integration-title">
        <div className="integration-icon">
          <Orbit size={25} />
        </div>
        <div>
          <h2>
            OrbitRun{" "}
            <span
              className={"em-tag " + (data.state === "ready" ? "good" : "warn")}
            >
              {orbitNotes[data.state]}
            </span>
          </h2>
          <p className="em-note">
            {available
              ? "v1 API · " +
                data.latencyMs +
                " ms · " +
                dateUTC(data.checkedAt)
              : local
                ? "请检查本机配对状态，两个应用都需保持运行。任务看板仍可独立使用。"
                : data.state === "disabled"
                  ? "配置独立服务后可读取配额与队列。"
                  : data.state === "denied"
                    ? "健康检查可用不代表已获得授权，请核对 OrbitRun 的服务账号和密码。"
                    : "请检查服务地址、网络和凭据。本地项目任务仍可使用。"}
          </p>
        </div>
        <a
          href="https://github.com/YuanYcc/OrbitRun"
          rel="noopener noreferrer"
          target="_blank"
          className="em-link"
        >
          独立服务 · AGPL-3.0 <ArrowUpRight size={15} />
        </a>
        {available && (
          <a className="em-btn em-small orbit-jump" href="#orbit-queue">
            跳至队列
          </a>
        )}
      </section>
      {available ? (
        <div className="orbit-split">
          <OrbitReadings data={data} now={now} />
          <QueuePanel data={data} write={write} create={create} now={now} />
        </div>
      ) : local ? null : (
        <section className="ops-panel em-panel">
          <h2>连接说明</h2>
          <ol className="ops-instructions">
            <li>独立启动 OrbitRun，确认 API v1 可用。</li>
            <li>
              由管理员在 EMIMAP 运行环境设置 <code>ORBITRUN_BASE_URL</code>、
              <code>ORBITRUN_USER</code> 和 <code>ORBITRUN_PASSWORD</code>
              ，重启后刷新状态。
            </li>
            <li>
              项目预约需要 OrbitRun 启用队列，并在 EMIMAP 显式开启{" "}
              <code>ORBITRUN_QUEUE_WRITE</code>。
            </li>
          </ol>
        </section>
      )}
      <div className="ops-footnote">
        <ShieldCheck size={16} />
        仅显示工具状态、额度与预约概要。接口密钥、命令和原始会话不会下发到此面板。
      </div>
    </>
  );
}
