"use client";
import { CaptureButton } from "@/components/library/capture";
import {
  localDiscovery,
  DiscoverComplianceError,
  type CatalogEntry,
} from "@/lib/discover/planning";
import { CompareResources, limit } from "./compare-resources";
import Link from "next/link";
import { useState, useRef, useEffect } from "react";
import {
  ArrowUpRight,
  Columns2,
  LibraryBig,
  ArrowRight,
  Check,
  Globe2,
  CheckCircle2,
  FileJson,
  FileText,
  Loader2,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  BookmarkPlus,
  X,
  Info,
} from "lucide-react";
import {
  DISCOVER_CATEGORIES,
  DISCOVER_CATEGORY_LABELS,
  resolveClientAIRequestParams,
  personalSearchSettings,
  SOURCE_LABELS,
  type DiscoverCategory,
  type DiscoverSearchResponse,
  type DiscoverTurn,
  type DiscoveredResourceItem,
  type SiteCategory,
} from "@omnikit/shared";
import { SiteBrandMark } from "@/components/ui/site-brand-mark";
import { SourceReceipts } from "@/components/ui/source-receipts";
import {
  requestData,
  RequestFailure,
  describeFailure,
  dateUTC,
  downloadText,
} from "@/lib/client/api";
import { useAppUI } from "@/components/providers/app-providers";
import "./discover.css";

const QUICK_DISCOVER_PROMPTS = [
  {
    label: "Cyberpunk 2077",
    query: "Cyberpunk 2077 官方正版购买渠道与 DRM-Free 离线安装包",
    category: "game" as DiscoverCategory,
  },
  {
    label: "scrcpy 投屏",
    query: "免 Root 高帧率 Android 屏幕投屏控制开源工具 scrcpy",
    category: "open_source" as DiscoverCategory,
  },
  {
    label: "Tauri v2",
    query: "Rust 轻量跨平台桌面应用框架 Tauri v2 与官方文档",
    category: "all" as DiscoverCategory,
  },
  {
    label: "开源模型",
    query: "Hugging Face 开源大模型权重下载与 OpenAI / Gemini 官方 API",
    category: "ai_model" as DiscoverCategory,
  },
];

export function DiscoverWorkspace({
  initialResult,
  catalog,
}: {
  initialResult: DiscoverSearchResponse;
  catalog: CatalogEntry[];
}) {
  const { aiSettings, setAiDrawerOpen, ready } = useAppUI();

  const [query, setQuery] = useState(initialResult.query);
  const [category, setCategory] = useState<DiscoverCategory>("all");
  const [officialOnly, setOfficialOnly] = useState(false);
  const [turns, setTurns] = useState<DiscoverTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DiscoverSearchResponse>(initialResult);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [context, setContext] = useState(false);
  const [example, setExample] = useState(true);
  const [local, setLocal] = useState(false);
  const [modelOnce, setModelOnce] = useState(false);
  const [searchOnce, setSearchOnce] = useState(false);
  const [displayed, setDisplayed] = useState(12);
  const [comparison, compare] = useState<DiscoveredResourceItem[]>([]);
  const [scope, setScope] = useState<DiscoverCategory>("all");
  const request = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const search = personalSearchSettings(aiSettings);
  const model = resolveClientAIRequestParams(aiSettings);
  const modelReady = !!(
    model.apiKey &&
    model.model &&
    (model.provider !== "openai_compatible" || model.baseUrl)
  );
  // If a key or endpoint changes, ask again before using the new profile.
  useEffect(() => {
    setModelOnce(false);
    setSearchOnce(false);
  }, [aiSettings]);
  const items = result.items.filter((row) => !officialOnly || row.isOfficial);
  useEffect(() => () => request.current?.abort(), []);

  async function executeDiscovery(selected = category) {
    const q = query.trim();
    if ((!local && q.length < 2) || loading) return;
    const ctrl = new AbortController();
    request.current = ctrl;
    setLoading(true);
    setError("");
    setBlocked(false);
    const history = context && q ? turns : [];
    const params = {
      query: q,
      category: selected,
      officialOnly: false,
      conversationHistory: history,
    };
    setModelOnce(false);
    setSearchOnce(false);
    try {
      const data = local
        ? localDiscovery(params, catalog)
        : await requestData<DiscoverSearchResponse>("/api/discover/search", {
            signal: ctrl.signal,
            timeout: 65000,
            body: {
              ...params,
              ...(modelOnce && modelReady ? model : {}),
              search: searchOnce ? search : undefined,
            },
          });
      if (ctrl.signal.aborted) return;
      setResult(data);
      setExample(false);
      setDisplayed(12);
      setScope(selected);
      if (!q) setContext(false);
      setTurns(
        !q
          ? []
          : [
              ...history,
              { role: "user" as const, content: q },
              { role: "assistant" as const, content: data.intentSummary },
            ].slice(-8),
      );
    } catch (e) {
      if (ctrl.signal.aborted) return;
      if (e instanceof DiscoverComplianceError) {
        setError(e.message);
        setBlocked(true);
        return;
      }
      setError(describeFailure(e));
      setBlocked(
        e instanceof RequestFailure &&
          e.status === 403 &&
          /合规|安全边界拦截/.test(e.message),
      );
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }
  function suggest(text: string, cat: DiscoverCategory, follow = false) {
    setContext(follow);
    setQuery(text.slice(0, 500));
    setCategory(cat);
    setError("");
    input.current?.focus();
    input.current?.select();
  }
  function reset(next: boolean) {
    request.current?.abort();
    setLoading(false);
    setQuery("");
    setTurns([]);
    setContext(false);
    setOfficialOnly(false);
    setError("");
    setBlocked(false);
    setCategory("all");
    setModelOnce(false);
    setSearchOnce(false);
    setDisplayed(12);
    setLocal(next);
    setResult(
      next
        ? localDiscovery(
            {
              query: "",
              category: "all",
              officialOnly: false,
              conversationHistory: [],
            },
            catalog,
          )
        : initialResult,
    );
    setExample(!next);
    setScope("all");
    input.current?.focus();
  }
  function changeSource(next: boolean) {
    if (next === local || loading) return;
    // Switching out of the local catalog must never submit its private terms
    // or follow-up history to the hosted API.
    reset(next);
  }
  function toggleComparison(item: DiscoveredResourceItem) {
    compare((previous) =>
      previous.some((row) => row.url === item.url)
        ? previous.filter((row) => row.url !== item.url)
        : previous.length < limit
          ? [...previous, item]
          : previous,
    );
  }
  function exportReport(markdown: boolean) {
    try {
      const filtered = officialOnly
        ? { ...result, items, aiSynthesis: undefined, filteredToOfficial: true }
        : result;
      const filename = "EMIMAP-resources-" + result.generatedAt.slice(0, 10);
      if (!markdown) {
        downloadText(
          filename + ".json",
          JSON.stringify(filtered, null, 2),
          "application/json",
        );
        return;
      }
      const text = (v: string) =>
        v.replace(/[<>[\]_*#!|]/g, "\\$&").replace(/[\r\n]+/g, " ");
      const lines = [
        "# EMIMAP 资源检索",
        "",
        text(result.query),
        "",
        result.generatedAt,
        "",
        text(result.intentSummary),
        "",
        ...(filtered.aiSynthesis
          ? [
              result.aiSynthesis.available ? "## 模型建议" : "## 规则摘要",
              text(result.aiSynthesis.content),
              "",
            ]
          : []),
        ...items.flatMap((r, i) => [
          "## " + (i + 1) + ". " + text(r.name),
          "",
          r.url,
          "",
          "- " +
            (r.isOfficial ? "第一方目录或商店" : "需核对发布者") +
            " · " +
            text(r.sourceSite),
          "- " + text(r.versionOrUpdatedAt) + " · " + text(r.licenseOrPricing),
          "- " + text(r.credibilityBasis),
          "- " + text(r.cautionNotes),
          "",
        ]),
        "## 来源记录",
        "",
        ...(result.receipts?.map(
          (r) =>
            "- " +
            text(r.source) +
            " · " +
            SOURCE_LABELS[r.state] +
            " " +
            (r.fetchedAt ?? ""),
        ) ?? []),
      ];
      downloadText(filename + ".md", lines.join("\n"), "text/markdown");
    } catch {
      setError("导出失败，请确认浏览器的下载权限。");
    }
  }

  return (
    <div className="workspace-frame discovery">
      <div className="em-page-title">
        <div>
          <h1>AI 自主资源寻找代理</h1>
          <p>查找正版软件、开源项目与技术资料，核对发布方和使用许可。</p>
        </div>
        <button className="em-btn" onClick={() => setAiDrawerOpen(true)}>
          <SlidersHorizontal />
          模型与搜索接口
        </button>
      </div>
      <section className="em-panel discover-box">
        <div className="discover-source">
          <div className="em-segments" role="group" aria-label="资源来源">
            <button
              aria-pressed={!local}
              disabled={loading}
              onClick={() => changeSource(false)}
            >
              <Globe2 size={15} />
              公开检索
            </button>
            <button
              aria-pressed={local}
              disabled={loading}
              onClick={() => changeSource(true)}
            >
              <LibraryBig size={15} />
              仅查本机目录
            </button>
          </div>
          <span className="em-note">
            {local
              ? "仅查随页面加载的 " +
                catalog.length +
                " 项。检索词留在本页，切换来源会清空输入和上文。"
              : "本站将按类别查询 GitHub、npm 或 Steam 等公开来源。个人接口需单独勾选。"}
          </span>
        </div>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void executeDiscovery();
          }}
        >
          <div className="discover-input">
            <Search size={21} />
            <input
              id="discover-query-input"
              autoComplete="off"
              ref={input}
              required={!local}
              minLength={local ? undefined : 2}
              maxLength={500}
              aria-label="资源检索需求"
              value={query}
              disabled={!ready || loading}
              onChange={(e) => {
                setQuery(e.target.value);
                setError("");
              }}
              placeholder={
                local ? "输入关键词或留空浏览目录" : "输入软件名称、项目或需求"
              }
            />
            {query && !loading && (
              <button
                className="em-icon-btn"
                type="button"
                aria-label="清空检索词"
                onClick={() => {
                  setQuery("");
                  input.current?.focus();
                }}
              >
                <X />
              </button>
            )}
            {loading ? (
              <button
                type="button"
                className="em-btn"
                onClick={() => {
                  request.current?.abort();
                  setLoading(false);
                }}
              >
                <Loader2 className="animate-spin" />
                取消
              </button>
            ) : (
              <button
                id="discover-submit-btn"
                className="em-btn em-primary"
                disabled={!local && query.trim().length < 2}
              >
                检索
                <ArrowRight />
              </button>
            )}
          </div>
          <div className="directory-filters" aria-label="检索类型">
            {DISCOVER_CATEGORIES.map((cat) => (
              <button
                type="button"
                disabled={loading}
                key={cat}
                id={"discover-cat-" + cat}
                aria-pressed={cat === category}
                onClick={() => {
                  setCategory(cat);
                  if (local) void executeDiscovery(cat);
                }}
              >
                {shortCategory[cat]}
              </button>
            ))}
          </div>
        </form>
        <div className="discover-presets">
          <span>试试</span>
          {QUICK_DISCOVER_PROMPTS.map((row) => (
            <button
              key={row.query}
              disabled={loading}
              onClick={() => suggest(row.query, row.category)}
            >
              {row.label}
            </button>
          ))}
        </div>
        <div className="discover-options">
          {!local && search && (
            <label>
              <input
                type="checkbox"
                disabled={loading}
                checked={searchOnce}
                onChange={(e) => setSearchOnce(e.target.checked)}
              />
              本次使用 {search.provider === "brave" ? "Brave" : "Tavily"}
            </label>
          )}
          {!local && modelReady && (
            <label>
              <input
                type="checkbox"
                disabled={loading}
                checked={modelOnce}
                onChange={(e) => setModelOnce(e.target.checked)}
              />
              本次使用个人模型
            </label>
          )}
          {!turns.length && (local || (!modelReady && !search)) && (
            <span>{local ? "内置目录 · 无需联网" : "默认不调用个人接口"}</span>
          )}
          {!!turns.length && (
            <label>
              <input
                type="checkbox"
                disabled={loading}
                checked={context}
                onChange={(e) => setContext(e.target.checked)}
              />
              带上最近 {turns.length / 2} 轮检索
            </label>
          )}
          <button className="em-link" onClick={() => reset(local)}>
            <RotateCcw size={13} />
            新检索
          </button>
        </div>
        {!local && (modelOnce || searchOnce) && (
          <p className="em-info">
            本次将通过本站向所选个人接口发送检索词
            {modelOnce ? "和候选资源" : ""}，可能产生费用。提交后自动取消勾选。
          </p>
        )}
        {!local && aiSettings.searchProvider !== "public" && !search && (
          <p className="em-info">扩展搜索缺少个人密钥。当前仅查询公开来源。</p>
        )}
        {error && (
          <p
            id={blocked ? "discover-compliance-alert" : "discover-error"}
            role="alert"
            className="em-alert"
          >
            {error}
          </p>
        )}
      </section>
      {!!comparison.length && (
        <CompareResources
          items={comparison}
          remove={toggleComparison}
          clear={() => compare([])}
        />
      )}
      {loading ? (
        <section aria-live="polite" className="em-panel discover-loading">
          <Loader2 className="animate-spin" />
          正在检索并核对来源…
        </section>
      ) : (
        !error && (
          <div className="discover-split">
            <div className="discover-main">
              <div className="em-section-title discovery-head">
                <div>
                  <h2>
                    {example ? "内置目录示例" : local ? "本机目录" : "检索结果"}{" "}
                    <span className="em-tag blue">{items.length}</span>
                  </h2>
                  <p className="em-note">
                    {shortCategory[scope]} · {result.query || "浏览目录"}
                  </p>
                </div>
                <div className="em-actions">
                  <button
                    className="em-btn em-small"
                    id="discover-official-toggle"
                    aria-pressed={officialOnly}
                    onClick={() => {
                      setDisplayed(12);
                      setOfficialOnly(!officialOnly);
                    }}
                  >
                    <ShieldCheck />
                    仅官方源
                  </button>
                  <button
                    className="em-icon-btn"
                    id="discover-export-md-btn"
                    disabled={!items.length}
                    aria-label="导出 Markdown 报告"
                    title="Markdown 报告"
                    onClick={() => exportReport(true)}
                  >
                    <FileText />
                  </button>
                  <button
                    className="em-icon-btn"
                    id="discover-export-json-btn"
                    disabled={!items.length}
                    aria-label="导出 JSON"
                    title="导出 JSON"
                    onClick={() => exportReport(false)}
                  >
                    <FileJson />
                  </button>
                </div>
              </div>
              <div id="discover-results-grid">
                {items.slice(0, displayed).map((row) => (
                  <Resource
                    key={row.url}
                    item={row}
                    selected={comparison.some((item) => item.url === row.url)}
                    full={comparison.length >= limit}
                    toggle={() => toggleComparison(row)}
                  />
                ))}
              </div>
              {displayed < items.length && (
                <button
                  className="em-btn discover-more"
                  onClick={() => setDisplayed((n) => n + 12)}
                >
                  再显示 {Math.min(12, items.length - displayed)} 项
                </button>
              )}
              {!items.length && (
                <div className="em-panel em-empty">
                  <Search />
                  <h3>
                    {officialOnly ? "没有匹配的官方来源" : "没有匹配的资源"}
                  </h3>
                  <p>
                    {officialOnly
                      ? "部分结果还需要手动核对发布者。"
                      : "试试项目英文全名或调整检索类型。"}
                  </p>
                  <button
                    className="em-btn"
                    onClick={() => {
                      if (officialOnly) setOfficialOnly(false);
                      else suggest(query, "all");
                    }}
                  >
                    {officialOnly ? "查看所有来源" : "修改检索词"}
                  </button>
                </div>
              )}
              <p className="discovery-time">
                生成于 {dateUTC(result.generatedAt)} ·
                版本和许可请以原始发布页为准。
              </p>
            </div>
            <aside className="discovery-aside">
              <section className="em-panel" id="discover-ai-synthesis">
                <div className="em-section-title">
                  <h2>
                    {result.aiSynthesis.available ? <Sparkles /> : <Info />}
                    {result.aiSynthesis.available ? "模型建议" : "检索摘要"}
                  </h2>
                </div>
                <p className="em-note">
                  {officialOnly
                    ? "当前显示第一方目录和官方商店匹配项。取消过滤可查看完整摘要。"
                    : result.aiSynthesis.content}
                </p>
                {local ? null : result.aiSynthesis.available ? (
                  <span className="em-tag">{result.aiSynthesis.model}</span>
                ) : (
                  <button
                    className="em-link"
                    onClick={() => setAiDrawerOpen(true)}
                  >
                    接入个人 AI <ArrowUpRight size={14} />
                  </button>
                )}
              </section>
              <section className="em-panel" id="discover-agent-steps">
                <h2>检索过程</h2>
                <ol>
                  {result.steps.map((step) => (
                    <li key={step.id}>
                      <details>
                        <summary>
                          {step.status === "completed" ? (
                            <CheckCircle2 />
                          ) : (
                            <Info />
                          )}
                          {step.title}
                          <time>{step.durationMs} ms</time>
                        </summary>
                        <p className="em-note">{step.detail}</p>
                      </details>
                    </li>
                  ))}
                </ol>
                {example ? (
                  <span className="em-tag">内置目录 · 未请求网络</span>
                ) : (
                  <SourceReceipts items={result.receipts} />
                )}
              </section>
              {!example && result.query && (
                <section className="em-panel discover-suggest">
                  <h2>继续检索</h2>
                  {result.followUpSuggestions.map((s, i) => (
                    <button key={i} onClick={() => suggest(s, scope, true)}>
                      {s}
                      <ArrowUpRight size={14} />
                    </button>
                  ))}
                </section>
              )}
            </aside>
          </div>
        )
      )}
    </div>
  );
}

const shortCategory: Record<DiscoverCategory, string> = {
  all: "全部类型",
  game: "正版游戏",
  open_source: "开源项目",
  dev_tool: "开发工具",
  docs: "技术文档",
  ai_model: "AI 模型",
};
const hubCategory: Record<DiscoveredResourceItem["category"], SiteCategory> = {
  game: "gaming",
  open_source: "dev",
  dev_tool: "dev",
  docs: "platform_docs",
  ai_model: "ai",
};
function Resource({
  item: r,
  selected,
  full,
  toggle,
}: {
  item: DiscoveredResourceItem;
  selected: boolean;
  full: boolean;
  toggle: () => void;
}) {
  const [saving, setSaving] = useState(false),
    [saved, setSaved] = useState(false),
    [error, setError] = useState("");
  async function save() {
    setSaving(true);
    setError("");
    try {
      await requestData("/api/hub/export", {
        body: {
          sites: [
            {
              url: r.url,
              name: r.name.slice(0, 60),
              category: hubCategory[r.category],
              description: (r.summary || r.url).slice(0, 240),
              tags: r.tags
                .filter(Boolean)
                .slice(0, 6)
                .map((t) => t.slice(0, 24)),
            },
          ],
        },
      });
      setSaved(true);
    } catch (e) {
      setError(describeFailure(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <article className="resource-row em-panel" data-resource-id={r.id}>
      <div className="resource-title">
        <SiteBrandMark name={r.name} slug={r.slugHint} domain={r.domain} />
        <div>
          <h3>
            <a href={r.url} target="_blank" rel="noopener noreferrer">
              {r.name}
              <ArrowUpRight size={15} />
            </a>
          </h3>
          <p>{r.domain}</p>
        </div>
        <CaptureButton
          icon
          label={"将资源存入资料库 " + r.name}
          draft={{
            title: r.name,
            source: {
              kind: "resource",
              name: r.name,
              url: r.url,
              publisher: r.sourceSite,
              summary: r.summary,
              basis: [r.credibilityBasis, r.cautionNotes]
                .filter(Boolean)
                .join(" "),
              license: r.licenseOrPricing,
              version: r.versionOrUpdatedAt,
            },
          }}
        />
        {saved ? (
          <Link className="em-link" href="/hub" prefetch={false}>
            <Check size={15} />
            已加入
          </Link>
        ) : (
          <button
            className="em-icon-btn"
            title="加入网址导引"
            aria-label={"加入网址导引 " + r.name}
            onClick={save}
            disabled={saving || r.url.length > 512}
          >
            {saving ? <Loader2 className="animate-spin" /> : <BookmarkPlus />}
          </button>
        )}
      </div>
      <div className="resource-meta">
        <button
          className="em-btn em-small"
          aria-label={(selected ? "已选，移出对比 " : "加入对比 ") + r.name}
          title={
            full && !selected ? "最多选择 " + limit + " 个资源" : undefined
          }
          aria-pressed={selected}
          disabled={!selected && full}
          onClick={toggle}
        >
          {selected ? <Check /> : <Columns2 />}
          {selected ? "已选" : "对比"}
        </button>
        <span className="em-tag blue">{shortCategory[r.category]}</span>
        <span className={"em-tag" + (r.isOfficial ? " good" : "")}>
          {r.isOfficial ? "官方源" : "需核对发布方"}
        </span>
        {r.receipt && (
          <span
            className={"em-tag" + (r.receipt.state === "stale" ? " warn" : "")}
            title={
              r.receipt.fetchedAt
                ? dateUTC(r.receipt.fetchedAt)
                : r.receipt.source
            }
          >
            {r.receipt.source} · {SOURCE_LABELS[r.receipt.state]}
          </span>
        )}
      </div>
      <p className="em-note">{r.summary}</p>
      <details className="resource-check">
        <summary>可信度核验依据：{r.sourceSite}</summary>
        <p>{r.credibilityBasis}</p>
        <p>{r.cautionNotes}</p>
        <p>
          {DISCOVER_CATEGORY_LABELS[r.category]} · {r.platforms.join(" / ")}
        </p>
      </details>
      <div className="resource-foot">
        <span>{r.versionOrUpdatedAt}</span>
        <span>{r.licenseOrPricing}</span>
      </div>
      {error && (
        <p role="alert" className="em-alert">
          {error}
        </p>
      )}
    </article>
  );
}
