"use client";

import { DesktopConnection } from "./desktop-connection";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  X,
  LoaderCircle,
  Eye,
  EyeOff,
  KeyRound,
  Search,
  SlidersHorizontal,
  ShieldCheck,
  MonitorSmartphone,
} from "lucide-react";
import { resolveClientAIRequestParams } from "@omnikit/shared";
import type { AIConnectionCheckResult, AIProviderId } from "@omnikit/shared";
import { useAppUI } from "@/components/providers/app-providers";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(
    (el) =>
      !el.hasAttribute("disabled") &&
      el.getAttribute("aria-hidden") !== "true" &&
      el.getClientRects().length > 0,
  );
}

type ConnectionUiState =
  | {
      kind: "result";
      tone: "success" | "warning" | "danger";
      data: AIConnectionCheckResult;
    }
  | {
      kind: "error";
      message: string;
    };

export function AISettingsDrawer() {
  const {
    platform,
    aiDrawerOpen,
    setAiDrawerOpen,
    restoreAiDrawerTriggerFocus,
    aiSettings,
    settingsWarning,
    updateAiSettings,
    bridgeState,
    probeLocalBridge,
  } = useAppUI();

  const [testing, setTesting] = useState(false);
  const [testState, setTestState] = useState<ConnectionUiState | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  // 管理抽屉打开时的自动聚焦、键盘 Tab 循环陷阱、Esc 关闭，以及关闭后焦点回退原触发按钮
  useLayoutEffect(() => {
    if (!aiDrawerOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        restoreAiDrawerTriggerFocus();
      }
      return;
    }

    wasOpenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // 打开时立即将键盘焦点移入抽屉内首个交互控件
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setAiDrawerOpen(false);
        return;
      }

      if (e.key === "Tab") {
        const panel = panelRef.current;
        if (!panel) return;
        const focusables = getFocusableElements(panel);
        if (focusables.length === 0) {
          e.preventDefault();
          panel.focus();
          return;
        }

        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        const insidePanel = active ? panel.contains(active) : false;

        if (e.shiftKey) {
          if (!insidePanel || active === panel || active === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!insidePanel || active === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const panel = panelRef.current;
      const target = e.target as Node | null;
      if (panel && target && !panel.contains(target)) {
        const focusables = getFocusableElements(panel);
        (focusables[0] ?? panel).focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", onFocusIn);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [aiDrawerOpen, setAiDrawerOpen, restoreAiDrawerTriggerFocus]);

  const [siteRevision, updateSite] = useState(0);
  const [news, setNews] = useState<{
    allowed: boolean;
    ready: boolean;
    site?: string;
    unreachable?: boolean;
  } | null>(null);
  const [pass, setPass] = useState("");
  const [passMsg, setPassMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [probeMsg, setProbeMsg] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    request.current?.abort();
    setTesting(false);
    setTestState(null);
  }, [aiSettings, aiDrawerOpen]);
  useEffect(() => {
    if (!aiDrawerOpen) {
      setPass("");
      setPassMsg("");
      setProbeMsg("");
      return;
    }
    const controller = new AbortController();
    fetch("/api/news/access", { signal: controller.signal, cache: "no-store" })
      .then((r) => r.json())
      .then((r) => {
        if (r.ok) setNews(r.data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [aiDrawerOpen, siteRevision]);
  if (!aiDrawerOpen) return null;

  const selected = aiSettings.activeProvider;
  const provider = (id: AIProviderId, name: string) => (
    <button
      key={id}
      id={"provider-tab-" + id}
      aria-pressed={selected === id}
      onClick={() => updateAiSettings({ activeProvider: id })}
    >
      {name}
    </button>
  );
  const gemini = selected === "gemini",
    compat = selected === "openai_compatible";
  const keyName = gemini
    ? "geminiApiKey"
    : compat
      ? "compatibleApiKey"
      : "openaiApiKey";
  const baseName = compat ? "compatibleBaseUrl" : "openaiBaseUrl";
  const modelName = gemini
    ? "geminiModel"
    : compat
      ? "compatibleModel"
      : "openaiModel";
  const searchKey =
    aiSettings.searchProvider === "brave" ? "braveKey" : "tavilyKey";
  const desktop = platform === "desktop";

  async function testConnection() {
    const payload = resolveClientAIRequestParams(aiSettings);
    if (!payload.apiKey && (payload.baseUrl || compat)) {
      setTestState({
        kind: "error",
        message: "安全边界限制，自定义端点只能使用自己的 API Key。",
      });
      return;
    }
    if (!payload.apiKey || !payload.model || (compat && !payload.baseUrl)) {
      setTestState({
        kind: "error",
        message: "请先填写个人密钥、模型名称和所需端点。",
      });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setTesting(true);
    setTestState(null);
    try {
      const res = await fetch("/api/ai/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (controller.signal.aborted) return;
      if (!result.ok)
        throw new Error(result.error?.message || "连接测试未通过");
      const data = result.data as AIConnectionCheckResult;
      setTestState({
        kind: "result",
        data,
        tone:
          data.modelStatus === "confirmed"
            ? "success"
            : data.endpointReachable
              ? "warning"
              : "danger",
      });
    } catch (e) {
      if (!controller.signal.aborted)
        setTestState({
          kind: "error",
          message: e instanceof Error ? e.message : "无法完成连接检查",
        });
    } finally {
      if (!controller.signal.aborted) setTesting(false);
    }
  }
  async function access(remove = false) {
    setBusy(true);
    setPassMsg("");
    try {
      const res = await fetch("/api/news/access", {
        method: remove ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        ...(remove
          ? {}
          : { body: JSON.stringify({ code: pass.trim(), site: news?.site }) }),
      });
      const r = await res.json();
      if (!r.ok) throw new Error(r.error?.message || "授权暂不可用");
      setNews(
        remove ? { allowed: false, ready: false, site: r.data.site } : r.data,
      );
      setPass("");
      setPassMsg(
        remove
          ? r.data.localOnly
            ? "已清除本机凭据，远端撤销状态待确认。"
            : "已退出授权。"
          : "授权成功，当前会话最长有效 12 小时。",
      );
    } catch (e) {
      setPassMsg(e instanceof Error ? e.message : "授权暂不可用");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="settings-shade"
      id="ai-settings-drawer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setAiDrawerOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-drawer-title"
        id="ai-settings-drawer-panel"
        className="settings-panel"
        tabIndex={-1}
        ref={panelRef}
      >
        <header>
          <h2 id="ai-drawer-title">模型与应用设置</h2>
          <button
            className="em-icon-btn"
            ref={closeBtnRef}
            aria-label="关闭设置"
            id="ai-drawer-close"
            onClick={() => setAiDrawerOpen(false)}
          >
            <X />
          </button>
        </header>
        <div className="settings-content">
          {settingsWarning && (
            <p id="settings-storage-warning" className="em-alert" role="alert">
              {settingsWarning}
            </p>
          )}
          <section>
            <h3>
              <KeyRound />
              个人 AI 模型
            </h3>
            <p className="em-note">
              密钥和自定义端点仅在当前标签页会话使用。调用时经本站后端转发到所选服务，硬件解读只使用个人模型。
            </p>
            <div className="em-segments" aria-label="选择提供方">
              {provider("openai", "OpenAI")}
              {provider("gemini", "Gemini")}
              {provider("openai_compatible", "兼容 API")}
            </div>
            <Secret
              key={keyName}
              id={gemini ? "input-gemini-key" : "input-openai-key"}
              name="个人 API Key"
              value={aiSettings[keyName]}
              limit={256}
              set={(text) => updateAiSettings({ [keyName]: text })}
            />
            {!gemini && (
              <label className="em-label">
                API Base URL {compat ? "" : "（可选）"}
                <input
                  className="em-control"
                  type="url"
                  id="input-openai-base"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={256}
                  placeholder={
                    compat
                      ? "https://your-provider.example/v1"
                      : "https://api.openai.com/v1"
                  }
                  value={aiSettings[baseName]}
                  onChange={(e) => {
                    updateAiSettings({ [baseName]: e.target.value });
                  }}
                />
              </label>
            )}
            <label className="em-label">
              模型名称
              <input
                className="em-control"
                id={gemini ? "input-gemini-model" : "input-openai-model"}
                maxLength={80}
                placeholder={
                  compat
                    ? "填写兼容模型名称"
                    : gemini
                      ? "gemini-2.5-flash"
                      : "gpt-4o-mini"
                }
                value={aiSettings[modelName]}
                onChange={(e) =>
                  updateAiSettings({ [modelName]: e.target.value })
                }
              />
            </label>
            {aiSettings[baseName] && !gemini && (
              <p className="em-note">
                该提供方的个人密钥会发送至上面指定的 HTTPS 端点，请核对域名。
              </p>
            )}
            <button
              type="button"
              className="em-btn em-soft"
              id="btn-test-ai-connection"
              disabled={testing}
              onClick={testConnection}
            >
              {testing && <LoaderCircle className="animate-spin" />}
              服务端点连通性检查
            </button>
            {testState && (
              <div
                id="ai-connection-test-result"
                role="status"
                className={testState.kind === "error" ? "em-alert" : "em-info"}
              >
                {testState.kind === "error" ? (
                  testState.message
                ) : (
                  <>
                    <b>
                      {testState.data.endpointReachable
                        ? "有效 API 响应"
                        : "未通过有效 API 校验"}{" "}
                      · {testState.data.latencyMs} ms
                    </b>
                    <p>
                      模型状态：
                      {testState.data.modelStatus === "confirmed"
                        ? "已确认"
                        : testState.data.modelStatus === "not_found"
                          ? "未找到（404）"
                          : "无法确认"}
                    </p>
                    {testState.data.message}
                  </>
                )}
              </div>
            )}
            {desktop && (
              <>
                <label className="setting-switch">
                  <input
                    type="checkbox"
                    checked={aiSettings.useLocalModel}
                    onChange={(e) =>
                      updateAiSettings({ useLocalModel: e.target.checked })
                    }
                  />
                  新闻和硬件解读优先使用本机模型
                </label>
                {aiSettings.useLocalModel && (
                  <label className="em-label">
                    本机模型 · 127.0.0.1:11434
                    <input
                      className="em-control"
                      value={aiSettings.localModel}
                      maxLength={90}
                      onChange={(e) =>
                        updateAiSettings({ localModel: e.target.value })
                      }
                    />
                    <span className="em-note">
                      使用本机 Ollama 的 OpenAI 兼容接口，需先安装模型。
                    </span>
                  </label>
                )}
              </>
            )}
          </section>
          <section>
            <h3>
              <Search />
              搜索引擎 API
            </h3>
            <p className="em-note">
              公开来源无需密钥。启用扩展后，国家简报每个国家查询一次，资源检索每次查询一次，按提供方规则计费。
            </p>
            <div className="em-segments">
              {(["public", "brave", "tavily"] as const).map((id) => (
                <button
                  key={id}
                  aria-pressed={aiSettings.searchProvider === id}
                  onClick={() => updateAiSettings({ searchProvider: id })}
                >
                  {id === "public"
                    ? "公开来源"
                    : id === "brave"
                      ? "Brave"
                      : "Tavily"}
                </button>
              ))}
            </div>
            {aiSettings.searchProvider !== "public" && (
              <>
                <Secret
                  key={searchKey}
                  id="input-search-key"
                  limit={320}
                  name="搜索 API Key"
                  value={aiSettings[searchKey]}
                  set={(text) => updateAiSettings({ [searchKey]: text })}
                />
                <a
                  className="em-link"
                  target="_blank"
                  rel="noreferrer"
                  href={
                    searchKey === "braveKey"
                      ? "https://api-dashboard.search.brave.com/"
                      : "https://app.tavily.com/"
                  }
                >
                  前往提供方获取密钥 ↗
                </a>
              </>
            )}
          </section>
          {platform === "desktop" && (
            <DesktopConnection
              changed={() => {
                setPass("");
                setPassMsg("");
                setNews(null);
                updateSite((v) => v + 1);
              }}
            />
          )}
          <section>
            <h3>
              <ShieldCheck />
              国家简报
            </h3>
            <label className="setting-switch">
              <input
                type="checkbox"
                checked={aiSettings.useNewsAI}
                onChange={(e) =>
                  updateAiSettings({ useNewsAI: e.target.checked })
                }
              />
              选定国家后自动使用可用的 AI 筛选
            </label>
            <p className="em-note">
              优先使用本人配置的模型。服务器授权只用于新闻筛选。没有模型时按影响与持续性排序。
            </p>
            {news?.site && (
              <p className="em-note">
                新闻站点 · {news.site}{" "}
                {news.unreachable ? "（暂时无法访问）" : ""}
              </p>
            )}
            {platform === "desktop" && !news?.site ? (
              <p className="em-note">
                连接并启用新闻站点后，可输入该站点的新闻授权码。
              </p>
            ) : news?.allowed ? (
              <div className="em-info">
                已授权 ·{" "}
                {news.ready ? "共享新闻模型可用" : "服务器未配置新闻模型"}
                <button
                  className="em-link ml-3"
                  disabled={busy}
                  onClick={() => access(true)}
                >
                  退出授权
                </button>
              </div>
            ) : (
              <div className="settings-invite">
                <input
                  className="em-control"
                  aria-label="新闻授权码"
                  placeholder="新闻授权码（可选）"
                  maxLength={200}
                  autoComplete="off"
                  type="password"
                  value={pass}
                  onChange={(e) => setPass(e.target.value)}
                />
                <button
                  className="em-btn"
                  disabled={busy || !pass.trim()}
                  onClick={() => access()}
                >
                  启用授权
                </button>
              </div>
            )}
            {passMsg && (
              <p role="status" className="em-note">
                {passMsg}
              </p>
            )}
          </section>
          <section>
            <h3>
              <SlidersHorizontal />
              显示与隐私
            </h3>
            <label className="setting-switch">
              <input
                type="checkbox"
                checked={aiSettings.glass}
                onChange={(e) => updateAiSettings({ glass: e.target.checked })}
              />
              液态玻璃 · 浮动工具和搜索面板
            </label>
            <p className="em-note">
              减少透明度的系统偏好优先。低性能设备可关闭此效果。
            </p>
            <p className="em-note">
              清除会同时移除本标签页的模型密钥、搜索密钥和自定义端点，并恢复公共检索。
            </p>
            <button
              className="em-btn"
              onClick={() => {
                updateAiSettings({
                  openaiApiKey: "",
                  openaiBaseUrl: "",
                  geminiApiKey: "",
                  compatibleApiKey: "",
                  compatibleBaseUrl: "",
                  braveKey: "",
                  tavilyKey: "",
                  searchProvider: "public",
                });
                setProbeMsg("当前页面的个人密钥和自定义端点已清空。");
              }}
            >
              清除个人密钥
            </button>
          </section>
          <section>
            <h3>
              <MonitorSmartphone />
              运行环境
            </h3>
            <p className="em-note">
              {desktop
                ? "Windows 桌面版"
                : platform === "android"
                  ? "Android 客户端"
                  : "浏览器模式"}{" "}
              · 仅检查当前客户端，不扫描本机端口。
            </p>
            {probeMsg && (
              <p className="em-info" role="status">
                {probeMsg}
              </p>
            )}
            <button
              className="em-btn"
              id="btn-probe-bridge"
              disabled={bridgeState === "checking"}
              onClick={async () => {
                await probeLocalBridge();
                setProbeMsg(
                  window.emimapDesktop?.version
                    ? "桌面桥已连接 · " + window.emimapDesktop.version
                    : platform === "android"
                      ? "已连接 Android 应用"
                      : "浏览器模式，本机专属功能请在客户端中使用。",
                );
              }}
            >
              检查客户端连接
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}

function Secret({
  id,
  name,
  value,
  limit,
  set,
}: {
  id: string;
  name: string;
  value: string;
  limit: number;
  set: (s: string) => void;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="em-label">
      <label htmlFor={id}>{name}</label>
      <div className="secret-field">
        <input
          className="em-control"
          id={id}
          value={value}
          autoComplete="off"
          type={show ? "text" : "password"}
          spellCheck={false}
          maxLength={limit}
          placeholder="仅在当前标签页会话使用"
          onChange={(e) => set(e.target.value)}
        />
        <button
          className="em-icon-btn"
          aria-label={show ? "隐藏密钥" : "显示密钥"}
          onClick={() => setShow((s) => !s)}
        >
          {show ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  );
}
