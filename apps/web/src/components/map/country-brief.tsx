"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Download,
  Earth,
  Link2,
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
import { SourceReceipts } from "@/components/ui/source-receipts";
import { regionByCode } from "@/lib/geo/regions";
import {
  dateUTC,
  describeFailure,
  downloadText,
  requestData,
} from "@/lib/client/api";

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
const authorization = {
  server: "授权模型",
  user: "个人模型",
  desktop: "本机模型",
};
const decision = {
  single: "重点报道",
  related: "共同国际议题",
  independent: "合并选读",
  unverified: "跨国选读",
};
const license = "https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans";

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
        license,
      },
      null,
      2,
    ),
    "application/json",
  );
}

export function CountryPanel({
  codes,
  selectRegions,
  remove,
  active,
  interactive,
}: {
  codes: string[];
  selectRegions: (ids: string[]) => void;
  remove: (code?: string) => void;
  active: boolean;
  interactive: boolean;
}) {
  const { aiSettings, ready, platform, setAiDrawerOpen } = useAppUI();
  const [range, setRange] = useState(30);
  const [result, setResult] = useState<CountryBrief>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [copied, setCopied] = useState("");
  const [topic, setTopic] = useState("");
  const request = useRef<AbortController | null>(null);
  const signature = codes.join(",");
  const allowed = interactive || refresh > 0;
  const settings = useRef(aiSettings);
  useEffect(() => {
    settings.current = aiSettings;
  }, [aiSettings]);

  useEffect(() => {
    if (!active || !ready || !signature) return;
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
    setTopic("");
    setResult(undefined);
    setCopied("");
    // 连续勾选只在停下后发起一次。修改设置、收起或重新打开已有结果不会重复扣费。
    const timer = setTimeout(
      async () => {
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
  }, [active, ready, signature, range, refresh, allowed]);

  function reload() {
    setResult(undefined);
    setRefresh((r) => r + 1);
  }
  function stop() {
    request.current?.abort();
    setBusy(false);
    setError("已停止等待。已发给上游的请求仍可能计费。");
  }
  async function share() {
    const link = new URL("/map", location.href);
    link.searchParams.set("countries", signature);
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
  const topics = Array.from(new Set(brief?.articles.map((item) => item.topic)));
  const counts = brief
    ? codes.map((code) => ({
        code,
        count: brief.articles.filter((a) => a.regions.includes(code)).length,
      }))
    : [];
  const hasReceipts = !!brief?.receipts.some((r) => r.state !== "unavailable");
  return (
    <div hidden={!active} id="news-panel">
      <section className="inspector-block">
        <div className="em-section-title">
          <h2>
            <Earth />
            国家简报 <small>{codes.length} / 5</small>
          </h2>
          <div className="inline-actions">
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
            title="使用当前设置重新筛选"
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
        {!allowed && codes.length > 0 && (
          <p className="em-info">
            外部链接默认仅读取公开索引。
            <button className="em-link" onClick={reload}>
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
            <div id="country-brief">
              <section
                className="inspector-block news-overview"
                data-relation={brief.situation.kind}
              >
                <div className="em-section-title">
                  <h3>{decision[brief.situation.kind]}</h3>
                  <span className={"em-tag " + (brief.ai.used ? "good" : "")}>
                    {brief.ai.used
                      ? authorization[brief.ai.via!] || "AI 筛选"
                      : "规则排序"}
                  </span>
                </div>
                <p>
                  {brief.ai.assessed && <strong>AI 关联判断 · </strong>}
                  {brief.situation.summary}
                </p>
                <div
                  className="news-coverage"
                  title="各国涉及的报道数量。一篇报道可涉及多个国家。"
                >
                  {counts.map(({ code, count }) => (
                    <div key={code}>
                      <span>{regionName(code)}</span>
                      <b>{count}</b>
                      <i style={{ width: count * 10 + "%" }} />
                    </div>
                  ))}
                </div>
                <p className="em-note">
                  {brief.ai.note}
                  {brief.ai.used && brief.ai.model
                    ? " · " + brief.ai.model
                    : ""}
                </p>
                <SourceReceipts items={brief.receipts} />
              </section>
              <section className="inspector-block news-feed">
                <div className="em-section-title">
                  <h3>
                    入选 {brief.articles.length} 条{" "}
                    <small> / {brief.candidates} 条候选</small>
                  </h3>
                  {topics.length > 1 && (
                    <select
                      aria-label="筛选新闻分类"
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                    >
                      <option value="">全部主题</option>
                      {topics.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  )}
                </div>
                <p className="muted">
                  筛选于 {dateUTC(brief.generatedAt, true)} · 按重要性
                </p>
                {brief.articles.length < 10 && (
                  <p className="em-note">
                    {!hasReceipts
                      ? "新闻索引暂未就绪，可稍后重试。"
                      : "可核对的候选不足十条。"}
                    {range < 90 && (
                      <button
                        onClick={() => {
                          setRange(90);
                          reload();
                        }}
                        className="em-link"
                      >
                        扩大到 90 天
                      </button>
                    )}
                  </p>
                )}
                <ol>
                  {brief.articles.map((a, i) => {
                    if (topic && topic !== a.topic) return null;
                    const joint = brief.situation.evidenceIds.includes(a.id);
                    return (
                      <li key={a.id} value={i + 1} data-news-id={a.id}>
                        <b aria-hidden="true">
                          {String(i + 1).padStart(2, "0")}
                        </b>
                        <article>
                          <div className="news-line">
                            {joint && (
                              <span className="em-tag blue">
                                <Link2 size={12} />
                                共同议题
                              </span>
                            )}
                            <span>{a.topic}</span>
                            <time dateTime={a.date}>
                              {a.date.slice(0, 10)}{" "}
                              {a.dateType === "event" ? "事件" : "发布"}
                            </time>
                          </div>
                          <h4>
                            <a href={a.url} target="_blank" rel="noreferrer">
                              {a.title}
                              <ArrowUpRight size={14} />
                            </a>
                          </h4>
                          <p className="news-why">{a.reason}</p>
                          <div className="news-line">
                            <a href={a.url} target="_blank" rel="noreferrer">
                              {a.publisher}
                            </a>
                            {a.creditUrl && (
                              <a
                                href={a.creditUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {a.source}
                              </a>
                            )}
                            {a.author && <span>{a.author}</span>}
                            <span>
                              {a.pickedBy === "model" ? "AI 选读" : "规则选读"}
                            </span>
                          </div>
                          {!!a.related?.length && (
                            <details className="news-related">
                              <summary>相关报道 · {a.related.length}</summary>
                              {a.related.map((url) => (
                                <a
                                  key={url}
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {new URL(url).hostname} ↗
                                </a>
                              ))}
                            </details>
                          )}
                        </article>
                      </li>
                    );
                  })}
                </ol>
                <p className="muted">
                  结果限于可用来源。事件摘自 Wikipedia
                  贡献者的时事索引，文字经节选与整理，适用{" "}
                  <a
                    className="em-link"
                    href={license}
                    target="_blank"
                    rel="noreferrer"
                  >
                    CC BY-SA 4.0
                  </a>
                  。请核对原报道。
                </p>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
