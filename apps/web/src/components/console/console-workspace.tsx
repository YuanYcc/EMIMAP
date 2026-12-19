"use client";
import Link from "next/link";
import { useAppUI } from "@/components/providers/app-providers";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Activity,
  ArrowRight,
  Kanban,
  Loader2,
  LockKeyhole,
  Orbit,
  RefreshCw,
} from "lucide-react";
import {
  requestData,
  RequestFailure,
  describeFailure,
  dateUTC,
} from "@/lib/client/api";
import type { ConsoleSnapshot, ManualJob } from "@/lib/console/model";
import { TaskBoard } from "./task-board";
import { LocalOrbit } from "./orbit-local";
import { OrbitPanel, ReserveDialog } from "./orbit-panel";
import { asSample, Monitor, type Sample } from "./monitor";
import "./console.css";

export type Tab = "tasks" | "orbit" | "service";
const tabs = [
  ["tasks", "项目任务", Kanban],
  ["orbit", "OrbitRun", Orbit],
  ["service", "服务监控", Activity],
] as const;
const manual: ManualJob = {
  project: "",
  type: "development",
  priority: 3,
  reserved: 0,
  minRemaining: 95,
};
export function ConsoleWorkspace({
  authorized,
  initial = "tasks",
  adminActions,
}: {
  authorized: boolean;
  initial?: Tab;
  adminActions?: ReactNode;
}) {
  const { platform } = useAppUI();
  const [externalOrbit, setExternalOrbit] = useState(false);
  const [tab, setTab] = useState<Tab>(initial);
  const [taskTarget, revisit] = useState(0);
  useEffect(() => {
    function followTask() {
      if (!/^#(?:task|source)=[a-f0-9]{32}$/.test(location.hash)) return;
      if (document.querySelector("dialog[open]:not(#command-palette-modal)"))
        return;
      setTab("tasks");
      revisit((id) => id + 1);
    }
    followTask();
    window.addEventListener("hashchange", followTask);
    return () => window.removeEventListener("hashchange", followTask);
  }, []);
  const [data, setData] = useState<ConsoleSnapshot>();
  const [access, setAccess] = useState(authorized);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [watch, setWatch] = useState(true);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [reservation, reserve] = useState<ManualJob>();
  const request = useRef<AbortController | null>(null);
  const refresh = useCallback(
    async (afterWrite = false) => {
      if (!access) return;
      if (request.current) {
        if (!afterWrite) return;
        // A read started before the receipt can still contain the old queue.
        request.current.abort();
      }
      const ctrl = new AbortController();
      request.current = ctrl;
      setBusy(true);
      try {
        const current = await requestData<ConsoleSnapshot>(
          "/api/admin/console",
          {
            signal: ctrl.signal,
            timeout: 17000,
          },
        );
        if (!ctrl.signal.aborted) {
          setData(current);
          setError("");
          setSamples((list) => [...list, asSample(current)].slice(-30));
        }
      } catch (e) {
        if (ctrl.signal.aborted) return;
        if (e instanceof RequestFailure && e.status === 403) {
          setData(undefined);
          setAccess(false);
          setSamples([]);
          reserve(undefined);
          setError("管理会话已过期，请重新登录。");
        } else setError(describeFailure(e));
      } finally {
        if (!ctrl.signal.aborted) {
          setBusy(false);
          request.current = null;
        }
      }
    },
    [access],
  );
  useEffect(() => {
    if (!access) return;
    const update = () => {
      if (!document.hidden) void refresh();
    };
    update();
    const timer = watch ? window.setInterval(update, 30000) : undefined;
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      request.current?.abort();
      request.current = null;
    };
  }, [access, watch, refresh]);
  const write =
    !!data?.orbit.queue.writable &&
    data.orbit.queue.state === "ready" &&
    !error;
  return (
    <div className="workspace-frame ops">
      <div className="em-page-title">
        <div>
          <h1>{adminActions ? "管理员面板" : "项目控制台"}</h1>
          <p>
            {adminActions
              ? "检查运行状态，管理新闻更新和 OrbitRun 队列。"
              : "跟踪开发任务、模型配额与服务运行状态。"}
          </p>
        </div>
        <div className="em-actions">
          {platform === "desktop" ? (
            <span className="em-tag blue">本机工作区</span>
          ) : (
            adminActions || (
              <Link
                href={access ? "/admin" : "/login"}
                prefetch={false}
                className="em-btn"
              >
                <LockKeyhole />
                {access ? "管理员面板" : "管理登录"}
              </Link>
            )
          )}
        </div>
      </div>
      <div className="ops-nav">
        <div className="ops-tabs">
          {tabs.map(([id, title, Icon]) => (
            <button
              id={"console-" + id}
              key={id}
              aria-pressed={tab === id}
              onClick={() => {
                setTab(id);
                setNotice("");
              }}
            >
              <Icon />
              {title}
            </button>
          ))}
        </div>
        {access && (
          <div className="ops-refresh">
            {data && <time>{dateUTC(data.service.timestamp, true)}</time>}
            <label>
              <input
                type="checkbox"
                checked={watch}
                onChange={(e) => setWatch(e.target.checked)}
              />
              30 秒自动刷新
            </label>
            <button
              className="em-icon-btn"
              disabled={busy}
              title="刷新服务状态"
              aria-label="刷新服务状态"
              onClick={() => void refresh()}
            >
              <RefreshCw className={busy ? "animate-spin" : ""} />
            </button>
          </div>
        )}
      </div>
      {tab === "orbit" && access && platform === "desktop" && (
        <LocalOrbit
          external={setExternalOrbit}
          refresh={() => void refresh(true)}
        />
      )}
      {error && (
        <p className="em-alert" role="alert">
          {error}
          {data ? " 当前保留上次成功取得的状态。" : ""}
        </p>
      )}
      {notice && (
        <p className="em-info" role="status">
          {notice}
        </p>
      )}
      {tab === "tasks" ? (
        <TaskBoard
          target={taskTarget}
          canSend={write}
          onSend={(task) =>
            reserve({
              ...manual,
              project: task.project,
              type: task.type,
              priority: task.priority,
            })
          }
        />
      ) : !access ? (
        <section className="em-empty em-panel">
          <LockKeyhole />
          <h3>
            {tab === "orbit" ? "OrbitRun 连接" : "运行监控"}需要管理员权限
          </h3>
          <p>
            {tab === "orbit"
              ? "此处连接的是站长的服务。个人设备配对无需登录，请使用桌面版或「玩机器」。"
              : "登录后可查看进程、缓存、数据库和新闻索引。"}
          </p>
          <Link href="/login" prefetch={false} className="em-btn em-primary">
            管理登录
            <ArrowRight />
          </Link>
        </section>
      ) : data ? (
        tab === "orbit" ? (
          <OrbitPanel
            local={platform === "desktop" && !externalOrbit}
            data={data.orbit}
            write={write}
            create={() => reserve(manual)}
          />
        ) : (
          <Monitor
            data={data}
            samples={samples}
            refresh={() => void refresh()}
          />
        )
      ) : (
        <section className="em-empty em-panel" role="status">
          {busy ? (
            <>
              <Loader2 className="animate-spin" />
              正在读取服务状态…
            </>
          ) : (
            <button className="em-btn" onClick={() => void refresh()}>
              重新连接
            </button>
          )}
        </section>
      )}
      {reservation && access && (
        <ReserveDialog
          initial={reservation}
          data={data?.orbit}
          write={write}
          close={() => reserve(undefined)}
          done={(confirmed) => {
            setNotice(
              confirmed
                ? "已提交手动预约。请在队列中查看实际状态。"
                : "未能确认预约。请先核对队列，避免重复提交。",
            );
            reserve(undefined);
            setTab("orbit");
            void refresh(true);
          }}
        />
      )}
    </div>
  );
}
