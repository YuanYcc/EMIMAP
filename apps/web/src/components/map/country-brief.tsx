"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Download,
  Earth,
  ArrowDown,
  Loader2,
  Newspaper,
  RefreshCw,
  Settings2,
  Share2,
  X,
} from "lucide-react";
import {
  personalSearchSettings,
  resolveClientAIRequestParams,
  type CountryBrief,
} from "@omnikit/shared";
import { useAppUI } from "@/components/providers/app-providers";
import { BriefFeed, attributionLicense, type ReadBrief } from "./brief-feed";
import { regionByCode } from "@/lib/geo/regions";
import { describeFailure, downloadText, requestData } from "@/lib/client/api";
import { CaptureButton } from "@/components/library/capture";
import { briefCapture } from "@/lib/library/model";

const regionName = (code: string) => regionByCode.get(code)?.name ?? code;
const sampleCodes = [
  "CN",
  "US",
  "JP",
  "DE",
  "GB",
  "BR",
  "IN",
  "FR",
  "AU",
  "KR",
  "CA",
  "ES",
];
function exportBrief(data: CountryBrief) {
  // 保留每条上游链接、索引署名和来源状态，个人搜索密钥不出现在响应中。
  downloadText(
    "EMIMAP-" +
      data.regions.join("-") +
      "-" +
      data.generatedAt.slice(0, 10) +
      ".json",
    JSON.stringify(
      {
        ...data,
        attribution:
          "时事条目节选及整理来自 Wikipedia 贡献者，原文见各条 creditUrl，CC BY-SA 4.0。其余报道归各自发布者。",
        license: attributionLicense,
      },
      null,
      2,
    ),
    "application/json",
  );
}

export function CountryPanel({
  initialRange,
  codes,
  selectRegions,
  remove,
  active,
  interactive,
  read,
}: {
  initialRange: number;
  codes: string[];
  selectRegions: (ids: string[]) => void;
  remove: (code?: string) => void;
  active: boolean;
  interactive: boolean;
  read: ReadBrief;
}) {
  const { aiSettings, ready, platform, setAiDrawerOpen } = useAppUI();
  const [range, setRange] = useState(initialRange);
  const [result, setResult] = useState<CountryBrief>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [copied, setCopied] = useState("");
  const [publicOnly, setPublicOnly] = useState(!interactive);
  const visible = useRef(active);
  const deferred = useRef(false);
  useEffect(() => {
    visible.current = active;
    if (active && deferred.current) {
      deferred.current = false;
      setRefresh((value) => value + 1);
    }
  }, [active]);
  const request = useRef<AbortController | null>(null);
  const signature = codes.join(",");
  const [personal, enablePersonal] = useState(false);
  const allowed = interactive || personal;
  const settings = useRef(aiSettings);
  useEffect(() => {
    settings.current = aiSettings;
  }, [aiSettings]);

  useEffect(() => {
    deferred.current = false;
    if (!signature) {
      setResult(undefined);
      setBusy(false);
      setError("");
      setCopied("");
      return;
    }
    if (!ready) return;
    if (
      result &&
      result.range === range &&
      result.regions.join(",") === signature
    )
      return;
    const ctrl = new AbortController();
    request.current = ctrl;
    setBusy(true);
    setError("");
    setPublicOnly(!allowed);
    setResult(undefined);
    setCopied("");
    // 连续勾选只在停下后发起一次。修改设置、收起或重新打开已有结果不会重复扣费。
    const timer = setTimeout(
      async () => {
        if (ctrl.signal.aborted) return;
        if (!visible.current) {
          deferred.current = true;
          setBusy(false);
          return;
        }
        const config = settings.current;
        const useAI = allowed && config.useNewsAI;
        const own = platform === "desktop" && config.useLocalModel;
        const ai = useAI
          ? own
            ? { localModel: config.localModel }
            : resolveClientAIRequestParams(config)
          : {};
        const search = allowed ? personalSearchSettings(config) : undefined;
        try {
          const brief = await requestData<CountryBrief>("/api/news/brief", {
            signal: ctrl.signal,
            timeout: own ? 520000 : 120000,
            body: {
              regions: signature.split(","),
              range,
              useAI,
              ...ai,
              search,
            },
          });
          if (!ctrl.signal.aborted) setResult(brief);
        } catch (e) {
          if (!ctrl.signal.aborted) setError(describeFailure(e));
        } finally {
          if (!ctrl.signal.aborted) setBusy(false);
        }
      },
      allowed ? 850 : 160,
    );
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
    // 隐藏面板时让已发出的请求完成，避免来回切换对同一次筛选重复计费。
  }, [ready, signature, range, refresh, allowed]);

  function reload() {
    setResult(undefined);
    setRefresh((r) => r + 1);
  }
  function stop() {
    deferred.current = false;
    request.current?.abort();
    setBusy(false);
    setError("已停止等待。已发给上游的请求仍可能计费。");
  }
  async function share() {
    const link = new URL("/map", location.href);
    link.searchParams.set("countries", signature);
    link.searchParams.set("range", String(range));
    link.searchParams.set("public", "1");
    try {
      await navigator.clipboard.writeText(link.href);
      setCopied("已复制选区链接。链接不包含密钥和检索记录。");
    } catch {
      setCopied(link.href);
    }
  }
  const brief =
    result?.regions.join(",") === signature && result.range === range
      ? result
      : undefined;
  return (
    <div hidden={!active} id="news-panel">
      <section className="inspector-block">
        <div className="em-section-title news-heading">
          <h2 tabIndex={-1}>
            <Earth />
            国家简报 <small>{codes.length} / 5</small>
          </h2>
          <div className="inline-actions">
            {!!brief?.articles.length && (
              <button
                className="em-link news-read"
                onClick={() => read("feed")}
              >
                阅读 {brief.articles.length} 条 <ArrowDown size={13} />
              </button>
            )}
            {!!codes.length && (
              <button className="em-link" onClick={() => remove()}>
                清空
              </button>
            )}
            <button
              onClick={() => setAiDrawerOpen(true)}
              aria-label="设置简报与搜索接口"
              className="em-icon-btn"
              title="设置 AI 或搜索引擎"
            >
              <Settings2 />
            </button>
          </div>
        </div>
        {codes.length ? (
          <div className="country-pills" id="selected-countries">
            {codes.map((c) => (
              <button
                className="em-btn em-small em-soft"
                key={c}
                aria-label={"移除" + regionName(c)}
                onClick={() => remove(c)}
              >
                {regionName(c)} <X />
              </button>
            ))}
          </div>
        ) : (
          <p className="em-note">
            在地图上点选，或输入国家名称。可合并最多 5 个国家或地区的报道。
          </p>
        )}
        {!codes.length && (
          <div className="country-pills">
            {sampleCodes.map((c) => (
              <button
                key={c}
                data-add-country={c}
                onClick={() => selectRegions([c])}
                className="em-btn em-small"
              >
                {regionName(c)}
              </button>
            ))}
          </div>
        )}
        <div className="news-controls">
          <div className="em-segments" aria-label="简报日期范围">
            {[7, 30, 90].map((n) => (
              <button
                aria-pressed={range === n}
                key={n}
                onClick={() => {
                  if (range === n) return;
                  setRange(n);
                  reload();
                }}
              >
                {n} 天
              </button>
            ))}
          </div>
          <button
            aria-label="复制选区链接"
            className="em-icon-btn"
            disabled={!codes.length || platform === "desktop"}
            title={platform === "desktop" ? "本机地址无法分享" : "复制选区链接"}
            onClick={share}
          >
            <Share2 />
          </button>
          <button
            className="em-icon-btn"
            aria-label="导出国家简报"
            disabled={!brief}
            title="导出含来源的 JSON"
            onClick={() => brief && exportBrief(brief)}
          >
            <Download />
          </button>
          <button
            className="em-icon-btn"
            aria-label="重新筛选"
            title={allowed ? "使用当前设置重新筛选" : "重新读取公开索引"}
            onClick={reload}
            disabled={!codes.length || busy}
          >
            <RefreshCw />
          </button>
        </div>
        {copied && (
          <p role="status" className="em-note">
            {copied}
          </p>
        )}
        {publicOnly && codes.length > 0 && (
          <p className="news-public-only">
            仅读取公开索引
            <button
              className="em-link"
              onClick={() => {
                enablePersonal(true);
                reload();
              }}
            >
              按个人设置重新筛选
            </button>
          </p>
        )}
      </section>
      {!codes.length ? (
        <section className="inspector-block news-intro">
          <Newspaper size={28} />
          <h3>从多国报道中精选 10 条</h3>
          <p>
            启用 AI
            后，先核对共同国际议题的证据，再按影响范围和持续性选读。没有明确关联时，合并候选报道统一排序。
          </p>
          <p>普通模式使用公开新闻索引和规则。候选不足时展示实际数量。</p>
          <button className="em-link" onClick={() => setAiDrawerOpen(true)}>
            配置个人模型或搜索引擎 <ArrowUpRight size={14} />
          </button>
        </section>
      ) : (
        <>
          {busy && (
            <div className="inspector-block news-loading" role="status">
              <Loader2 className="animate-spin" size={22} />
              <strong>正在核对{codes.map(regionName).join("、")}的报道</strong>
              <p>首次建立索引或本机推理可能较慢。</p>
              <button className="em-link" onClick={stop}>
                停止等待
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="em-alert">
              {error}{" "}
              <button className="em-link" onClick={reload}>
                重试
              </button>
            </p>
          )}
          {brief && (
            <div className="library-brief-save">
              <CaptureButton
                label="将简报存入资料库"
                draft={briefCapture(brief)}
              />
              <span>保留原文与选读依据，便于下次对比</span>
            </div>
          )}
          {brief && (
            <BriefFeed
              brief={brief}
              read={read}
              extendRange={() => {
                setRange(90);
                reload();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
