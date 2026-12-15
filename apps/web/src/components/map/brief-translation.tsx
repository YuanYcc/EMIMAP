"use client";
import { useEffect, useRef, useState } from "react";
import { Languages, Loader2 } from "lucide-react";
import { resolveClientAIRequestParams, type NewsItem } from "@omnikit/shared";
import { useAppUI } from "@/components/providers/app-providers";
import { dateUTC, describeFailure, requestData } from "@/lib/client/api";

type Translation = {
  model: string;
  via: "local" | "personal";
  headlines: Array<string | null>;
};
type Translations = Map<string, string>;

export function BriefTranslation({
  articles,
  date,
  total,
  show,
}: {
  articles: NewsItem[];
  date: string;
  total: number;
  show: (titles: Translations) => void;
}) {
  const { aiSettings, platform, setAiDrawerOpen } = useAppUI();
  const local = platform === "desktop" && aiSettings.useLocalModel;
  const params = resolveClientAIRequestParams(aiSettings);
  const ready = local ? !!aiSettings.localModel.trim() : !!params.apiKey;
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [translated, setTranslated] = useState<Translations>();
  const [active, setActive] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const targets = articles.filter(
    (item) =>
      item.title.length <= 360 &&
      (!/[\u3400-\u9fff]/u.test(item.title) ||
        /[\u3040-\u30ff]/u.test(item.title)),
  );
  async function translate() {
    if (!targets.length || busy || !ready) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setError("");
    setBusy(true);
    try {
      const response = await requestData<Translation>("/api/news/headlines", {
        signal: ctrl.signal,
        timeout: local ? 255000 : 65000,
        body: {
          ...(local ? { localModel: aiSettings.localModel } : params),
          titles: targets.map((a) => a.title),
        },
      });
      if (ctrl.signal.aborted) return;
      const texts: Translations = new Map();
      targets.forEach((item, i) => {
        const label = response.headlines[i];
        if (label) texts.set(item.id, label);
      });
      setTranslated(texts);
      setActive(true);
      setAsk(false);
      show(texts);
    } catch (e) {
      if (!ctrl.signal.aborted) setError(describeFailure(e));
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  }
  function toggle() {
    if (translated) {
      show(active ? new Map() : translated);
      setActive(!active);
    } else {
      setError("");
      setAsk(!ask);
    }
  }
  return (
    <>
      <div className="news-metadata muted">
        <time dateTime={date} title="按重要性排序">
          {total} 条候选 · {dateUTC(date, true)}
        </time>
        {targets.length > 0 && (
          <button className="em-link" disabled={busy} onClick={toggle}>
            <Languages size={14} />
            {translated
              ? active
                ? "显示原文"
                : "查看译文"
              : ask
                ? "收起译读"
                : "中文译读"}
          </button>
        )}
      </div>
      {ask && (
        <div className="news-translate em-note">
          {busy ? (
            <div className="inline-actions" role="status">
              <Loader2 size={14} className="animate-spin" />
              正在译读
              <button
                className="em-link"
                onClick={() => {
                  pending.current?.abort();
                  setBusy(false);
                  setError("已停止等待。已发出的请求仍可能计费。");
                }}
              >
                停止等待
              </button>
            </div>
          ) : ready ? (
            <>
              <p>
                将这份简报的 {targets.length} 条外文标题交给
                {local ? "本机模型" : "个人模型"}{" "}
                <bdi>{local ? aiSettings.localModel : params.model}</bdi>。
                {!local ? "由当前站点转发，可能产生费用。" : ""}译文仅供参考。
              </p>
              <button className="em-link" onClick={translate}>
                确认译读
              </button>
            </>
          ) : (
            <>
              译读仅使用个人密钥或桌面本机模型。{" "}
              <button className="em-link" onClick={() => setAiDrawerOpen(true)}>
                配置模型
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
      {active && translated && (
        <p className="em-note" role="status">
          AI 译读 {translated.size} / {targets.length}{" "}
          条，可能存在误译，以原报道为准。
        </p>
      )}
    </>
  );
}
