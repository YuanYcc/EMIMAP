"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import {
  dateUTC,
  requestData,
  describeFailure,
  RequestFailure,
} from "@/lib/client/api";
import {
  blockReasons,
  jobStates,
  manualJobSchema,
  workTypes,
  type Integration,
  type ManualJob,
  type OrbitJob,
} from "@/lib/console/model";
import {
  confirmedReset,
  reviewLimit,
  safeLabel,
} from "@/lib/console/orbit-metrics";
import { useOrbitClock } from "./orbit-readings";

export function ReserveDialog({
  initial,
  data,
  write,
  close,
  done,
}: {
  initial: ManualJob;
  data?: Integration;
  write: boolean;
  close: () => void;
  done: (confirmed: boolean) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<OrbitJob>();
  const [includeReset, setIncludeReset] = useState(true);
  const [uncertain, setUncertain] = useState(false);
  const [rejected, setRejected] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const sending = useRef(false);
  const key = useRef<string | undefined>(undefined);
  const now = useOrbitClock();
  const reset = confirmedReset(data?.codexWindow, now);
  const changed = !!draft.resetsAt && draft.resetsAt !== reset;
  const warning = reviewLimit(data, draft, now);
  const exit = () => {
    if (sending.current) return;
    if (receipt || uncertain) done(!!receipt);
    else close();
  };
  useEffect(() => {
    if (review) title.current?.focus();
  }, [review, receipt]);

  async function submit() {
    if (!write || sending.current || !review || receipt || uncertain || changed)
      return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await requestData<Integration["queue"]>(
        "/api/admin/console",
        {
          headers: {
            "x-emimap-action": "reserve",
            ...(key.current ? { "Idempotency-Key": key.current } : {}),
          },
          body: draft,
        },
      );
      if (!result.receipt) throw new RequestFailure("未取得回执");
      setReceipt(result.receipt);
    } catch (reason) {
      if (
        !(reason instanceof RequestFailure) ||
        !reason.status ||
        reason.status >= 500 ||
        reason.status === 429
      ) {
        setUncertain(true);
        setError("未能确认是否已登记。请关闭后刷新并核对队列，避免重复预约。");
      } else {
        setRejected(true);
        setError(describeFailure(reason));
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      titleId="reserve-title"
      id="queue-reserve"
      className="em-form-dialog"
      onClose={exit}
    >
      <div className="ops-form">
        <div className="em-section-title">
          <h2 id="reserve-title" ref={title} tabIndex={-1}>
            {receipt
              ? "OrbitRun 预约回执"
              : review
                ? "核对手动预约"
                : "预约 OrbitRun 队列"}
          </h2>
          <button
            type="button"
            className="em-icon-btn"
            aria-label="关闭"
            disabled={busy}
            onClick={exit}
          >
            <X />
          </button>
        </div>
        {!write && !receipt && !busy && !uncertain && (
          <p className="em-alert" role="alert">
            暂时无法提交，草稿已保留。请等待恢复或关闭后检查服务。
          </p>
        )}
        {review ? (
          <>
            {receipt ? (
              <p role="status" className="em-info">
                <CheckCircle2 size={17} className="inline" /> 已登记 ·{" "}
                {jobStates[receipt.status]}
                {receipt.reason ? " · " + blockReasons[receipt.reason] : ""}
              </p>
            ) : (
              <p className="em-note">
                本次只发送下列预约信息，不发送任务正文、备注或命令。
              </p>
            )}
            <dl className="orbit-review">
              <dt>项目简称</dt>
              <dd>{draft.project}</dd>
              <dt>模式</dt>
              <dd>手动</dd>
              <dt>类型与优先级</dt>
              <dd>
                {workTypes[draft.type]} · {draft.priority}
              </dd>
              <dt>预留 / 最低剩余</dt>
              <dd>
                {draft.reserved}% / {draft.minRemaining}%
              </dd>
              <dt>重置时间</dt>
              <dd>{draft.resetsAt ? dateUTC(draft.resetsAt) : "未提供"}</dd>
            </dl>
            {receipt ? (
              <p className="em-note">
                状态以返回回执时为准，请在 OrbitRun
                核对后续变化。登记不会运行任务。
              </p>
            ) : changed ? (
              <p role="alert" className="em-alert">
                原窗口已变化，请返回修改并核对重置时间。
              </p>
            ) : !draft.resetsAt ? (
              <p className="em-note">
                未提供重置时间，OrbitRun 会将这项登记标记为受限。
              </p>
            ) : (
              <p className="em-note">
                提交前将再次核对重置时间。是否就绪取决于 OrbitRun
                的样本、可用额度与其他预约。
              </p>
            )}
            {warning && !receipt && !error && write && (
              <p className="em-info" role="note">
                同次采集的 5 小时余额
                {warning === "threshold"
                  ? "低于最低剩余要求"
                  : "不足以覆盖预留比例"}
                ，登记后可能受限。
              </p>
            )}
            {error && (
              <p role="alert" className="em-alert">
                {error}
              </p>
            )}
            <div className="em-actions">
              {receipt ? (
                <button
                  type="button"
                  className="em-btn em-primary"
                  onClick={exit}
                >
                  查看队列
                </button>
              ) : uncertain ? (
                <button type="button" className="em-btn" onClick={exit}>
                  关闭并检查队列
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="em-btn"
                    disabled={busy}
                    onClick={() => {
                      setReview(false);
                      setRejected(false);
                      setError("");
                    }}
                  >
                    返回修改
                  </button>
                  <button
                    type="button"
                    className="em-btn em-primary"
                    disabled={busy || changed || rejected || !write}
                    onClick={() => void submit()}
                  >
                    {busy && <Loader2 className="animate-spin" />}确认发送预约
                  </button>
                </>
              )}
            </div>
          </>
        ) : (
          <form
            className="ops-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!write) return;
              const values = new FormData(event.currentTarget);
              const parsed = manualJobSchema.safeParse({
                project: values.get("project"),
                type: values.get("type"),
                priority: Number(values.get("priority")),
                reserved: Number(values.get("reserved")),
                minRemaining: Number(values.get("minimum")),
                ...(includeReset && reset ? { resetsAt: reset } : {}),
              });
              if (
                !parsed.success ||
                safeLabel(parsed.data.project) !== parsed.data.project
              ) {
                setError(
                  "请使用项目简称，避免路径、密钥或网址，并核对参数范围。",
                );
                return;
              }
              key.current = window.crypto.randomUUID?.();
              setDraft(parsed.data);
              setReview(true);
              setError("");
            }}
          >
            <p className="em-note">
              只登记预约，不执行任务。数字越大，优先级越高。
            </p>
            <label className="em-label">
              项目简称
              <input
                data-initial-focus
                className="em-control"
                name="project"
                required
                defaultValue={draft.project}
                maxLength={60}
              />
            </label>
            <div className="ops-fields two">
              <label className="em-label">
                任务类型
                <select
                  className="em-control"
                  name="type"
                  defaultValue={draft.type}
                >
                  {Object.entries(workTypes).map(([id, label]) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="em-label">
                优先级（1–5）
                <input
                  type="number"
                  inputMode="numeric"
                  className="em-control"
                  name="priority"
                  min={1}
                  max={5}
                  required
                  defaultValue={draft.priority}
                />
              </label>
              <label className="em-label">
                预留配额（%）
                <input
                  type="number"
                  inputMode="numeric"
                  className="em-control"
                  name="reserved"
                  min={0}
                  max={100}
                  required
                  defaultValue={draft.reserved}
                />
              </label>
              <label className="em-label">
                最低剩余（%）
                <input
                  type="number"
                  inputMode="numeric"
                  className="em-control"
                  name="minimum"
                  min={1}
                  max={100}
                  required
                  defaultValue={draft.minRemaining}
                />
              </label>
            </div>
            {reset ? (
              <label className="orbit-reset">
                <input
                  type="checkbox"
                  checked={includeReset}
                  onChange={(e) => setIncludeReset(e.target.checked)}
                />
                <span>
                  采用 Codex 当前 5 小时窗口的重置时间
                  <br />
                  <time dateTime={reset}>{dateUTC(reset)}</time>
                </span>
              </label>
            ) : (
              <p className="em-info">
                暂无可核对的 Codex 5
                小时重置时间。仍可登记项目，队列将标记为受限。
              </p>
            )}
            {error && (
              <p role="alert" className="em-alert">
                {error}
              </p>
            )}
            <div className="em-actions">
              <button type="button" className="em-btn" onClick={exit}>
                取消
              </button>
              <button className="em-btn em-primary" disabled={!write}>
                核对预约
              </button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
