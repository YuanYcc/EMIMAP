"use client";
import { suggestedSite } from "@/lib/client/site-address";
import { useCallback, useEffect, useRef, useState } from "react";
import { Cloud, CloudOff, LoaderCircle, RefreshCw, Trophy } from "lucide-react";
import { useAppUI } from "@/components/providers/app-providers";
import { dateUTC } from "@/lib/client/api";
import { number } from "@/lib/bench/measure";
import {
  issueChallenge,
  fetchRanking,
  submitResult,
} from "@/lib/bench/ranking";
import { type BenchRank, type Submission } from "@/lib/bench/protocol";

type Props = {
  cores: number;
  locked: boolean;
  test: (
    seed: number,
  ) => Promise<{ proof?: number; durationMs: number } | undefined>;
  block: (value: boolean) => void;
};
export function RankingPanel({ cores, locked, test, block }: Props) {
  const { platform } = useAppUI();
  const desktop = platform === "desktop";
  const [server, setServer] = useState("");
  const [address, setAddress] = useState("");
  const [ready, setReady] = useState(!desktop);
  const [connecting, connect] = useState(false);
  const [connectionNote, explain] = useState("");
  const [pending, offer] = useState<Submission>();
  const [board, setBoard] = useState<BenchRank[]>();
  const [updated, setUpdated] = useState("");
  const [notice, report] = useState("");
  const [error, warn] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [sending, send] = useState(false);
  const [live, toggle] = useState(false);
  const [ownId, identify] = useState("");
  const alive = useRef(true);
  const refreshJob = useRef<AbortController | null>(null);
  const command = useRef<AbortController | null>(null);
  const disabled = connecting || sending || locked || !ready;

  const refresh = useCallback(async () => {
    if (!ready || refreshJob.current) return;
    const ctrl = new AbortController();
    refreshJob.current = ctrl;
    setRefreshing(true);
    try {
      const list = await fetchRanking(server, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setBoard(list);
      setUpdated(new Date().toISOString());
      warn("");
    } catch (e) {
      if (!ctrl.signal.aborted)
        warn(e instanceof Error ? e.message : "刷新失败");
    } finally {
      if (!ctrl.signal.aborted) {
        refreshJob.current = null;
        setRefreshing(false);
      }
    }
  }, [server, ready]);
  useEffect(() => {
    alive.current = true;
    if (desktop) {
      const bridge = window.emimapDesktop;
      if (bridge)
        void bridge
          .connection()
          .then((result) => {
            if (!alive.current) return;
            setServer(result.url);
            setAddress(suggestedSite(result.url));
            setReady(true);
            toggle(!!result.url);
          })
          .catch(() => {
            explain("连接设置无法读取，仅使用本机榜单。");
            setReady(true);
          });
      else {
        setReady(true);
        explain("桌面服务未就绪。");
      }
    }
    return () => {
      alive.current = false;
      command.current?.abort();
    };
  }, [desktop]);
  useEffect(() => {
    if (!desktop) return;
    const changed = async () => {
      try {
        const saved = await window.emimapDesktop?.connection();
        if (!saved || !alive.current || saved.url === server) return;
        command.current?.abort();
        refreshJob.current?.abort();
        refreshJob.current = null;
        setAddress(suggestedSite(saved.url));
        setServer(saved.url);
        setBoard(undefined);
        setUpdated("");
        offer(undefined);
        report("");
        warn("");
        explain("");
        identify("");
        toggle(!!saved.url);
      } catch {
        explain("请重新打开本机榜单。");
      }
    };
    window.addEventListener("emimapsitechange", changed);
    return () => window.removeEventListener("emimapsitechange", changed);
  }, [desktop, server]);
  useEffect(() => {
    void refresh();
    return () => {
      refreshJob.current?.abort();
      refreshJob.current = null;
    };
  }, [refresh]);
  useEffect(() => {
    if (!live || !ready || connecting || sending) return;
    const update = () => {
      if (!document.hidden) void refresh();
    };
    const timer = window.setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh, live, ready, connecting, sending]);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      offer(undefined);
      report("本次挑战已过期，请重新测试。");
    }, 150000);
    return () => clearTimeout(timer);
  }, [pending]);

  async function configure(url: string) {
    if (!window.emimapDesktop || disabled) return;
    connect(true);
    explain("");
    try {
      const result = await window.emimapDesktop.setConnection(url);
      explain(result.message);
      if (!result.ok) return;
      const saved = await window.emimapDesktop.connection();
      setAddress(suggestedSite(saved.url));
      if (server === saved.url) {
        void refresh();
        return;
      }
      refreshJob.current?.abort();
      refreshJob.current = null;
      setServer(saved.url);
      setBoard(undefined);
      setUpdated("");
      offer(undefined);
      report("");
      warn("");
      identify("");
      toggle(!!saved.url);
    } catch {
      explain("更新连接失败。请核实桌面客户端和服务器版本。");
    } finally {
      connect(false);
    }
  }

  async function run(action: "issue" | "publish") {
    if (disabled || command.current || (!pending && action === "publish"))
      return;
    const ctrl = new AbortController();
    command.current = ctrl;
    send(true);
    warn("");
    report("");
    block(true);
    try {
      if (action === "issue") {
        offer(undefined);
        const challenge = await issueChallenge(server, ctrl.signal);
        if (ctrl.signal.aborted) return;
        const row = await test(challenge.seed);
        if (!row || row.proof === undefined) {
          report("此次测试未完成，成绩没有提交。");
          return;
        }
        offer({
          id: challenge.id,
          durationMs: row.durationMs,
          proof: row.proof,
          logicalCores: cores,
        });
        report("挑战测试已完成。成绩仍在本机，可在两分钟内选择提交。");
      } else if (pending) {
        const saved = await submitResult(server, pending, ctrl.signal);
        if (ctrl.signal.aborted) return;
        identify(saved.id);
        offer(undefined);
        report(
          (desktop && !server ? "成绩已写入本机榜单" : "成绩已发布") +
            (saved.position ? "，提交时排名第 " + saved.position + "。" : "。"),
        );
        refreshJob.current?.abort();
        refreshJob.current = null;
        await refresh();
      }
    } catch (e) {
      if (!ctrl.signal.aborted)
        warn(e instanceof Error ? e.message : "榜单服务不可用。");
    } finally {
      command.current = null;
      if (alive.current) {
        send(false);
        block(false);
      }
    }
  }

  return (
    <section
      aria-labelledby="leader-title"
      className="em-panel bench-section bench-ranking"
    >
      <div className="em-section-title">
        <h2 id="leader-title">
          <Trophy />
          浏览器 CPU 榜单
        </h2>
        <span className="em-tag blue">CPU-1</span>
      </div>
      {desktop && (
        <div className="bench-connect">
          <strong>
            {server ? <Cloud size={16} /> : <CloudOff size={16} />}
            {server ? "当前服务器 · " + server : "仅使用本机榜单"}
          </strong>
          <p>
            可更换 HTTPS 站点，验证后才连接。成绩需手动发布。
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void configure(address.trim());
            }}
          >
            <input
              className="em-control"
              value={address}
              maxLength={300}
              type="url"
              required
              placeholder="https://你的站点"
              aria-label="榜单服务器地址"
              onChange={(e) => setAddress(e.target.value)}
            />
            <button
              className="em-btn"
              type="submit"
              disabled={disabled || !address.trim()}
            >
              {connecting ? "检查中" : "连接"}
            </button>
            {!!server && (
              <button
                className="em-btn"
                type="button"
                disabled={disabled}
                onClick={() => void configure("")}
              >
                断开
              </button>
            )}
          </form>
          {connectionNote && <p role="status">{connectionNote}</p>}
        </div>
      )}
      <p className="em-note">
        {desktop && !server
          ? "结果仅保存在本机。"
          : "发布后展示成绩、系统类型和逻辑线程数。"}
        服务端复算固定负载的校验值，设备信息与计时来自客户端。显示前 20 名。
      </p>
      <div className="em-actions">
        <button
          type="button"
          className="em-btn"
          onClick={() => void run("issue")}
          disabled={disabled || cores < 1 || cores > 1024}
        >
          {sending && <LoaderCircle className="animate-spin" />}运行榜单测试
        </button>
        <button
          type="button"
          className="em-btn"
          onClick={() => void refresh()}
          disabled={disabled || refreshing}
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} />
          刷新成绩榜
        </button>
      </div>
      <div className="bench-watch">
        <label>
          <input
            type="checkbox"
            checked={live}
            onChange={(e) => toggle(e.target.checked)}
          />
          每 30 秒更新
        </label>
        <time>
          {updated ? dateUTC(updated, true) : refreshing ? "正在读取" : ""}
        </time>
      </div>
      {!!notice && (
        <p role="status" className="em-info">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="em-alert">
          {error}
          {board?.length ? " 下方保留上次读取的榜单。" : ""}
        </p>
      )}
      {pending && (
        <div className="bench-submit">
          <strong>{number.format(20000 / pending.durationMs)} M 次/秒</strong>
          <span>
            提交耗时、校验值、{pending.logicalCores} 个逻辑线程与挑战编号。
            {server
              ? "接收方 " + server
              : desktop
                ? "仅写入此电脑。"
                : "接收方为本站。"}
          </span>
          <div className="em-actions">
            <button
              className="em-btn"
              disabled={disabled}
              onClick={() => {
                offer(undefined);
                report("本次成绩只保留在测试历史。");
              }}
            >
              仅保留本地
            </button>
            <button
              type="button"
              className="em-btn em-primary"
              disabled={disabled}
              onClick={() => void run("publish")}
            >
              {desktop && !server ? "写入本机榜单" : "发布本次成绩"}
            </button>
          </div>
        </div>
      )}
      {board?.length === 0 && (
        <p className="bench-blank">暂无成绩。运行榜单测试后可选择是否发布。</p>
      )}
      {!!board?.length && (
        <ol aria-label="CPU 成绩排名" className="bench-list">
          {board.map((entry) => {
            const position =
              board.findIndex(
                (r) => r.cpuSingleScore === entry.cpuSingleScore,
              ) + 1;
            return (
              <li
                key={entry.id}
                data-own={entry.id === ownId}
                data-order={position}
              >
                <span>{position}</span>
                <span>
                  {entry.osInfo} · {entry.logicalCores} 线程
                  {entry.id === ownId ? " · 本次" : ""}
                  <small>{dateUTC(entry.createdAt, true)}</small>
                </span>
                <strong>
                  {number.format(entry.cpuSingleScore / 1000)} M 次/秒
                </strong>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
