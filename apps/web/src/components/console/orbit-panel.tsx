"use client";
import { useState } from "react";
import {
  ArrowUpRight,
  Clock3,
  Globe2,
  Layers3,
  Loader2,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { dateUTC, requestData, describeFailure } from "@/lib/client/api";
import {
  agentStates,
  forecasts,
  jobStates,
  orbitNotes,
  workTypes,
  type Integration,
  type ManualJob,
} from "@/lib/console/model";
const modeLabel: Record<string, string> = {
  manual: "手动",
  recommended: "建议",
  auto: "自动",
};

export function OrbitPanel({
  data,
  create,
}: {
  data: Integration;
  create: () => void;
}) {
  const [detected, toggle] = useState(false);
  const agents = data.agents.filter(
    (a) => !detected || a.status !== "not_detected",
  );
  const hasReadings = data.agents.some(
    (a) => a.status === "live" || a.status === "history",
  );
  const available = data.state === "ready" || data.state === "partial";
  return (
    <>
      <section className="em-panel integration-title">
        <div className="integration-icon">
          <Globe2 size={24} />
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
              : data.state === "disabled"
                ? "在部署环境填写 OrbitRun 地址和服务凭据，即可读取配额与队列。"
                : "请检查服务地址、网络和凭据。保留本地项目任务。"}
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
      </section>
      {available ? (
        <div className="orbit-split">
          <section className="em-panel ops-panel">
            <div className="em-section-title">
              <h2>
                <Layers3 />
                工具与额度 <small>{agents.length}</small>
              </h2>
              <button
                className="em-btn em-small"
                aria-pressed={detected}
                onClick={() => toggle(!detected)}
              >
                仅已检测
              </button>
            </div>
            <p className="em-note">
              Codex 窗口预测 · {data.quota ? forecasts[data.quota] : "未取得"}
            </p>
            {!hasReadings && (
              <p className="em-info">
                暂无用量样本。额度和重置时间将在 OrbitRun 取得提供方数据后显示。
              </p>
            )}
            <ul className="agent-grid">
              {agents.map((a, i) => (
                <li key={i}>
                  <div>
                    <strong>{a.name}</strong>
                    <small>
                      {a.samples} 个样本
                      {a.updated ? " · " + dateUTC(a.updated, true) : ""}
                    </small>
                  </div>
                  <div className="agent-value">
                    <span
                      className={
                        "em-tag " +
                        (a.status === "live"
                          ? "good"
                          : a.status === "history"
                            ? "warn"
                            : "")
                      }
                    >
                      {agentStates[a.status]}
                    </span>
                    {a.remaining != null && (
                      <>
                        <b>{Number(a.remaining.toFixed(1))}% 剩余</b>
                        <progress value={a.remaining} max={100} />
                      </>
                    )}
                    {a.reset && <small>重置于 {dateUTC(a.reset, true)}</small>}
                  </div>
                </li>
              ))}
            </ul>
            {!agents.length && (
              <p className="em-note">当前没有符合条件的工具。</p>
            )}
          </section>
          <section className="em-panel ops-panel">
            <div className="em-section-title">
              <h2>
                <Clock3 />
                项目队列{" "}
                <small>
                  {data.queue.state === "ready" ? data.queue.total : ""}
                </small>
              </h2>
              {data.queue.writable && data.queue.state === "ready" && (
                <button className="em-btn em-primary em-small" onClick={create}>
                  <Plus />
                  手动预约
                </button>
              )}
            </div>
            <p className="em-note">
              {data.queue.state === "unsupported"
                ? "当前 OrbitRun 未开放队列，请检查所用版本及实验功能设置。"
                : data.queue.state !== "ready"
                  ? orbitNotes[data.queue.state]
                  : data.queue.writable
                    ? "仅添加手动预约。不会执行命令或自动分派任务。"
                    : "只读连接。队列写入由部署配置控制。"}
            </p>
            <ul className="orbit-queue">
              {data.queue.jobs.map((job, i) => (
                <li key={i}>
                  <div>
                    <strong>{job.project}</strong>
                    <span className="em-tag">{jobStates[job.status]}</span>
                  </div>
                  <small>
                    {modeLabel[job.mode] ?? "未知"} · 优先级 {job.priority} ·
                    预留 {Number((job.reserved * 100).toFixed(2))}%
                  </small>
                </li>
              ))}
            </ul>
            {data.queue.state === "ready" && !data.queue.total && (
              <p className="ops-empty">队列为空</p>
            )}
            {data.queue.total > 40 && (
              <p className="em-note">仅展示最近 40 项。</p>
            )}
          </section>
        </div>
      ) : (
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
        只显示工具状态、额度与预约概要。账号密钥、命令和原始会话不会下发到此面板。
      </div>
    </>
  );
}
export function ReserveDialog({
  initial,
  close,
  done,
}: {
  initial: ManualJob;
  data?: Integration;
  close: () => void;
  done: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <Dialog
      titleId="reserve-title"
      id="queue-reserve"
      className="em-form-dialog"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        className="ops-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await requestData("/api/admin/console", {
              body: draft,
              headers: { "x-emimap-action": "reserve" },
            });
            done();
          } catch (failure) {
            setError(describeFailure(failure));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="em-section-title">
          <h2 id="reserve-title">预约 OrbitRun 队列</h2>
          <button
            type="button"
            className="em-icon-btn"
            aria-label="关闭"
            disabled={busy}
            onClick={close}
          >
            <X />
          </button>
        </div>
        <p className="em-note">
          以下字段将发送至独立服务。预约采用手动模式，不发送任务正文、备注或命令。
        </p>
        <label className="em-label">
          项目简称
          <input
            data-initial-focus
            className="em-control"
            value={draft.project}
            maxLength={60}
            required
            onChange={(e) => setDraft({ ...draft, project: e.target.value })}
          />
        </label>
        <div className="ops-fields two">
          <label className="em-label">
            任务类型
            <select
              className="em-control"
              value={draft.type}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  type: e.target.value as ManualJob["type"],
                })
              }
            >
              {Object.entries(workTypes).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="em-label">
            优先级（1–5）
            <input
              type="number"
              className="em-control"
              value={draft.priority}
              min={1}
              max={5}
              required
              onChange={(e) =>
                setDraft({ ...draft, priority: Number(e.target.value) })
              }
            />
          </label>
          <label className="em-label">
            预留配额（%）
            <input
              type="number"
              className="em-control"
              min={0}
              max={100}
              required
              value={draft.reserved}
              onChange={(e) =>
                setDraft({ ...draft, reserved: Number(e.target.value) })
              }
            />
          </label>
          <label className="em-label">
            最低剩余（%）
            <input
              type="number"
              className="em-control"
              min={1}
              max={100}
              required
              value={draft.minRemaining}
              onChange={(e) =>
                setDraft({ ...draft, minRemaining: Number(e.target.value) })
              }
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="em-alert">
            {error}
          </p>
        )}
        <div className="em-actions">
          <button
            type="button"
            className="em-btn"
            disabled={busy}
            onClick={close}
          >
            取消
          </button>
          <button className="em-btn em-primary" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}确认发送预约
          </button>
        </div>
      </form>
    </Dialog>
  );
}
