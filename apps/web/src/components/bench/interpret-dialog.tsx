"use client";
import { useEffect, useRef, useState } from "react";
import {
  LoaderCircle,
  Settings2,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { resolveClientAIRequestParams } from "@omnikit/shared";
import { Dialog } from "@/components/ui/dialog";
import { useAppUI } from "@/components/providers/app-providers";
import {
  labels,
  hardwareText,
  type Hardware,
  type HardwareKey,
  type Interpretation,
} from "@/lib/bench/hardware";
import { describeFailure, requestData } from "@/lib/client/api";

export function InterpretDialog({
  data,
  close,
}: {
  data: Hardware;
  close: () => void;
}) {
  const { aiSettings, platform, setAiDrawerOpen } = useAppUI();
  const own = resolveClientAIRequestParams(aiSettings);
  const local = platform === "desktop" && aiSettings.useLocalModel;
  const model = local ? aiSettings.localModel.trim() : own.model;
  const configured = !!model && (local || !!own.apiKey);
  const keys = Object.keys(data) as HardwareKey[];
  const [selected, setSelected] = useState(() =>
    keys.filter(
      (k) =>
        !(
          [
            "device",
            "disks",
            "driver",
            "renderer",
            "modules",
            "free",
            "quota",
            "battery",
            "sensors",
          ] as string[]
        ).includes(k),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState<Interpretation & { fields: string }>();
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  async function ask() {
    if (!configured || !selected.length || current.current) return;
    const ctrl = new AbortController();
    current.current = ctrl;
    setBusy(true);
    setError("");
    try {
      const hardware = Object.fromEntries(selected.map((k) => [k, data[k]]));
      const reply = await requestData<Interpretation>("/api/bench/interpret", {
        body: { hardware, ...(local ? { localModel: model } : own) },
        signal: ctrl.signal,
        timeout: local ? 245000 : 60000,
      });
      if (!ctrl.signal.aborted)
        setAnswer({ ...reply, fields: hardwareText(hardware) });
    } catch (e) {
      if (!ctrl.signal.aborted) setError(describeFailure(e));
    } finally {
      current.current = null;
      setBusy(false);
    }
  }
  const endpoint = local
    ? "127.0.0.1:11434"
    : own.baseUrl ||
      (own.provider === "gemini"
        ? "Google Gemini"
        : own.provider === "openai"
          ? "OpenAI"
          : "请先配置接口");
  return (
    <Dialog
      id="hardware-ai"
      className="bench-dialog"
      titleId="hardware-ai-title"
      onClose={close}
    >
      <div className="em-section-title">
        <h2 id="hardware-ai-title">
          <Sparkles />
          个人 AI 解读
        </h2>
        <button
          type="button"
          className="em-icon-btn"
          aria-label="关闭"
          onClick={close}
        >
          <X />
        </button>
      </div>
      {answer ? (
        <>
          <div className="em-info">
            {answer.via === "local" ? "本机模型" : "个人接口"} · {answer.model}
            。模型建议仅供参考，请以实际读数为准。
          </div>
          <details className="bench-sent">
            <summary>核对本次发送的 {selected.length} 项读数</summary>
            <div>{answer.fields}</div>
          </details>
          {answer.fields.includes("GiB") &&
            /\bGB\b|\dGB\b/.test(answer.content) && (
              <p className="em-note">
                模型使用了 GB。请核对原始读数中的 GiB，这两个单位不同。
              </p>
            )}
          <div className="bench-reply" tabIndex={0}>
            {answer.content}
          </div>
          <div className="em-actions">
            <button className="em-btn" onClick={() => setAnswer(undefined)}>
              返回字段选择
            </button>
            <button className="em-btn em-primary" onClick={close}>
              完成
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="bench-consent">
            <ShieldCheck size={18} />
            <div>
              <strong>
                {configured ? model + " · " + endpoint : "需要个人 AI"}
              </strong>
              <p>
                {local
                  ? "仅发给此电脑上的本机模型。"
                  : platform === "desktop"
                    ? "从本机发送到个人模型接口，费用由你承担。"
                    : "勾选的配置和个人密钥将经当前站点转发给所选模型，费用由你承担。请仅使用可信站点。"}
              </p>
              <p>硬件解读不使用新闻授权或服务器密钥。结果仅在此处显示。</p>
            </div>
          </div>
          <div className="em-section-title">
            <strong>发送预览 · {selected.length} 项</strong>
            <button
              className="em-link"
              disabled={busy}
              onClick={() =>
                setSelected(selected.length === keys.length ? [] : keys)
              }
            >
              {selected.length === keys.length ? "清空选择" : "全选"}
            </button>
          </div>
          <div className="bench-preview">
            {keys.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={selected.includes(k)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, k]
                        : selected.filter((n) => n !== k),
                    )
                  }
                />
                <span>{labels[k]}</span>
                <strong>{data[k]}</strong>
              </label>
            ))}
          </div>
          {error && (
            <p className="em-alert" role="alert">
              {error}
            </p>
          )}
          <div className="em-actions">
            <button className="em-btn" onClick={close}>
              {busy ? "停止等待" : "取消"}
            </button>
            <button
              className="em-btn"
              disabled={busy}
              onClick={() => {
                close();
                setAiDrawerOpen(true);
              }}
            >
              <Settings2 />
              模型设置
            </button>
            <button
              className="em-btn em-primary"
              disabled={!configured || !selected.length || busy}
              onClick={() => void ask()}
            >
              {busy ? (
                <>
                  <LoaderCircle className="animate-spin" />
                  正在解读
                </>
              ) : (
                <>确认发送</>
              )}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
