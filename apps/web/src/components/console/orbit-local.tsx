"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Orbit, X, Link2, Unlink, RefreshCw } from "lucide-react";
import { requestData } from "@/lib/client/api";
import styles from "./orbit-local.module.css";

const api = "/api/desktop/orbit";
type Mode = "read" | "manual" | "off";
type Local = {
  mode: Mode | "ask" | "external";
  found: boolean;
  installed: boolean;
  allowed: boolean;
};
const hintKey = "emimap.orbit.hint.v1";
let prompted = false;
function seen() {
  try {
    return prompted || localStorage.getItem(hintKey) === "1";
  } catch {
    return prompted;
  }
}

// A low-priority suggestion. Never steals keyboard focus or opens a
// connection. Only the local descriptor is checked, never the network.
export function CompanionHint() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (seen()) return;
    const ctrl = new AbortController();
    const check = async () => {
      if (
        document.hidden ||
        seen() ||
        ctrl.signal.aborted ||
        document.querySelector("dialog[open]")
      )
        return;
      try {
        const state = await requestData<Local>(api, { signal: ctrl.signal });
        if (
          ctrl.signal.aborted ||
          seen() ||
          !state.installed ||
          state.mode !== "ask" ||
          document.hidden
        )
          return;
        prompted = true;
        setShow(true);
        try {
          localStorage.setItem(hintKey, "1");
        } catch {}
      } catch {
        /* Discovery is optional. */
      }
    };
    const timer = setTimeout(check, 2200);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
      window.removeEventListener("focus", check);
    };
  }, []);
  useEffect(() => {
    if (!show) return;
    const timeout = setTimeout(() => setShow(false), 14000);
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShow(false);
    };
    window.addEventListener("keydown", close);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("keydown", close);
    };
  }, [show]);
  return show ? (
    <aside className={styles.hint + " em-panel"} role="status">
      <Orbit size={22} />
      <div>
        <strong>发现本机 OrbitRun</strong>
        <p className="em-note">
          可在本机查看额度，无需注册。暂不配对也能继续使用。
        </p>
        <Link
          href="/console?tab=orbit"
          prefetch={false}
          onClick={() => setShow(false)}
        >
          查看配对选项
        </Link>
      </div>
      <button
        type="button"
        className="em-btn em-small"
        aria-label="关闭配对提示"
        onClick={() => setShow(false)}
      >
        <X size={16} />
      </button>
    </aside>
  ) : null;
}

export function LocalOrbit({
  refresh,
  external,
}: {
  refresh: () => void;
  external: (managed: boolean) => void;
}) {
  const active = useRef(0);
  const changing = useRef(false);
  const [state, setState] = useState<Local>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const check = useCallback(async () => {
    if (changing.current) return;
    const id = ++active.current;
    try {
      const status = await requestData<Local>(api);
      if (id !== active.current) return;
      setState(status);
      external(status.mode === "external");
      setError(false);
    } catch {
      if (id === active.current) setError(true);
    }
  }, [external]);
  useEffect(() => {
    void check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [check]);
  async function change(mode: Mode) {
    if (changing.current) return;
    changing.current = true;
    ++active.current;
    setSaving(true);
    try {
      setState(await requestData<Local>(api, { body: mode }));
      setError(false);
      refresh();
    } catch {
      changing.current = false;
      await check();
      setError(true);
    } finally {
      changing.current = false;
      setSaving(false);
    }
  }
  if (state?.mode === "external") return null;
  const linked = state?.mode === "read" || state?.mode === "manual";
  return (
    <section className={"ops-panel em-panel " + styles.box}>
      <h2>
        <Link2 size={20} />
        本机配对{" "}
        <span className="em-tag">
          {linked && state?.allowed
            ? state.mode === "manual"
              ? "允许手动预约"
              : "只读"
            : linked
              ? "等待 OrbitRun"
              : "未配对"}
        </span>
      </h2>
      <p className="em-note">
        {!state
          ? "正在检查本机…"
          : !state.found
            ? "请在本机启动支持配对的 OrbitRun 桌面版，然后重新检查。"
            : !state.allowed
              ? "请在 OrbitRun 打开 EMIMAP 本机连接开关，再回到这里确认。"
              : !linked
                ? "仅在当前电脑读取额度与队列摘要，密钥保存在本机。无需注册或输入服务密码。"
                : state.mode === "manual"
                  ? "每次预约仍需单独确认。只有 OrbitRun 已开启实验队列时才能登记，不会执行命令。"
                  : "已授权读取本机工具、额度与队列摘要。需要登记预约时，可单独授权写入。"}
      </p>
      <div className="em-actions">
        {state?.allowed &&
          (!linked ? (
            <button
              className="em-btn em-primary"
              disabled={saving}
              onClick={() => change("read")}
            >
              配对并只读连接
            </button>
          ) : (
            <button
              className="em-btn"
              disabled={saving}
              onClick={() =>
                change(state.mode === "manual" ? "read" : "manual")
              }
            >
              {state.mode === "manual" ? "切回只读" : "允许手动预约"}
            </button>
          ))}
        {linked && (
          <button
            className="em-btn"
            disabled={saving}
            onClick={() => change("off")}
          >
            <Unlink size={16} />
            断开配对
          </button>
        )}
        <button
          className="em-btn"
          disabled={saving}
          onClick={() => {
            void check();
            refresh();
          }}
        >
          <RefreshCw size={16} />
          重新检查
        </button>
      </div>
      {error && (
        <p className="em-alert" role="alert">
          未能确认配对状态，请核对两个应用的连接设置。
        </p>
      )}
    </section>
  );
}
