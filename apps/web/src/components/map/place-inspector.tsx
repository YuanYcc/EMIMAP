"use client";
import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  Compass,
  Copy,
  GitCompare,
  Globe2,
  History,
  Loader2,
  MapPin,
  RefreshCw,
  Settings2,
  Sparkles,
  Undo2,
} from "lucide-react";
import {
  SOURCE_ISSUES,
  SOURCE_LABELS,
  type GeoAnalyzeResponse,
  type ReverseGeocodeResult,
} from "@omnikit/shared";
import { useAppUI } from "@/components/providers/app-providers";
import { ProvenanceBadge } from "@/components/ui/provenance-badge";
import { SourceReceipts } from "@/components/ui/source-receipts";
import { matchingHub } from "@/lib/geo/atlas";
import { degrees, type Point } from "@/lib/geo/drawing";
import { regionByCode } from "@/lib/geo/regions";
import { dateUTC } from "@/lib/client/api";
import { CaptureButton } from "@/components/library/capture";

interface InspectorProps {
  place: ReverseGeocodeResult;
  refreshing: boolean;
  refresh: () => void;
  select: (point: Point) => void;
  region: (code: string) => void;
  saving: boolean;
  save: (note: string) => Promise<boolean>;
  add: () => void;
  added: boolean;
  busy: boolean;
  question: string;
  setQuestion: (value: string) => void;
  ask: (e: FormEvent) => void;
  answer: GeoAnalyzeResponse | null;
  historical: boolean;
}
const presets = [
  ["区位", "分析该地点的空间区位、地形气候带与网络和交通基础设施特点"],
  ["协作", "评估在此区域部署低延迟云节点或跨国工程协作的时区与地理特征"],
  ["产业", "梳理该坐标周边的核心科技产业群、港口航道或自然地理标志"],
] as const;
export const defaultQuery = presets[0][1];

export function PlaceInspector({
  place,
  refreshing,
  refresh,
  select,
  region,
  saving,
  save,
  added,
  add,
  busy,
  question,
  setQuestion,
  ask,
  answer,
  historical,
}: InspectorProps) {
  const { ready, setAiDrawerOpen } = useAppUI();
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState("");
  const receipt = place.receipt;
  const hub = matchingHub(place.latitude, place.longitude);
  const currentRegion = regionByCode.get(place.countryCode);
  const area = [
    ...new Set(
      [place.country, place.adminArea, place.city].filter(
        (name) => name && name !== "未识别" && name !== place.name,
      ),
    ),
  ].join(" · ");
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        place.latitude.toFixed(6) + ", " + place.longitude.toFixed(6),
      );
      setCopied("done");
    } catch {
      setCopied("请长按或选中坐标进行复制。");
    }
    setTimeout(() => setCopied(""), 2200);
  }
  return (
    <>
      <section className="inspector-block" id="geo-selected-card">
        <div className="em-section-title">
          <div className="geo-source">
            <span
              className={
                "em-tag " +
                (receipt?.state === "live"
                  ? "good"
                  : receipt?.state === "stale"
                    ? "warn"
                    : "blue")
              }
            >
              {historical ? (
                <>
                  <History size={12} />
                  历史快照
                </>
              ) : receipt ? (
                SOURCE_LABELS[receipt.state]
              ) : (
                "坐标"
              )}
            </span>
            <span>{receipt?.source}</span>
          </div>
          <button
            type="button"
            className="em-icon-btn"
            aria-label={historical ? "返回当前地点" : "更新地点"}
            title={historical ? "返回当前地点" : "在线刷新地点信息"}
            disabled={refreshing}
            onClick={refresh}
          >
            {historical ? (
              <Undo2 />
            ) : (
              <RefreshCw className={refreshing ? "animate-spin" : ""} />
            )}
          </button>
        </div>
        <h2 id="geo-selected-name">
          <MapPin size={21} />
          {place.name}
        </h2>
        {area && <p className="geo-area">{area}</p>}
        <div className="geo-coordinates">
          <span>{degrees(place)}</span>
          <button
            onClick={copy}
            className="em-icon-btn"
            title="复制经纬度"
            aria-label="复制经纬度"
          >
            {copied === "done" ? <Check /> : <Copy />}
          </button>
          <CaptureButton
            icon
            label="将地点存入资料库"
            draft={{
              title: place.name,
              note,
              source: { kind: "place", point: place },
            }}
          />
        </div>
        {copied && (
          <p className="muted" role="status">
            {copied === "done" ? "坐标已复制" : copied}
          </p>
        )}
        {hub && <p className="em-note">{hub.factualSummary}</p>}
        {currentRegion && (
          <button
            id="country-from-place"
            className="geo-to-news"
            onClick={() => region(currentRegion.code)}
          >
            <Globe2 size={16} />
            {currentRegion.name} · 国家简报 <ArrowRight size={15} />
          </button>
        )}
        <details className="geo-extra">
          <summary>空间特征与数据出处</summary>
          <dl>
            <div>
              <dt>半球</dt>
              <dd>{place.hemisphere}</dd>
            </div>
            <div>
              <dt>太阳时</dt>
              <dd>{place.timezoneEstimate}</dd>
            </div>
            {place.elevationOrTerrain && (
              <div>
                <dt>地形</dt>
                <dd>{place.elevationOrTerrain}</dd>
              </div>
            )}
            <div>
              <dt>来源</dt>
              <dd>{place.osmAttribution}</dd>
            </div>
            {receipt?.fetchedAt && (
              <div>
                <dt>获取于</dt>
                <dd>{dateUTC(receipt.fetchedAt)}</dd>
              </div>
            )}
            {place.dataMode === "live_osm" && (
              <div>
                <dt>参考地址</dt>
                <dd>
                  {place.displayName}（相距约 {place.referenceDistanceKm} km）
                </dd>
              </div>
            )}
          </dl>
          {!!receipt?.issue && (
            <p className="em-note">
              {SOURCE_ISSUES[receipt.issue]}，当前保留可用资料。
            </p>
          )}
          <p className="muted">
            坐标采用
            WGS84。边界和地名用于小比例尺参考，太阳时按经度估算，与法定时区可能不同。
          </p>
        </details>
        <details className="geo-extra">
          <summary>最近工程节点 · {place.nearbyPois.length}</summary>
          {place.nearbyPois.map((h) => (
            <button key={h.id} onClick={() => select(h)}>
              <Compass size={14} />
              {h.name} <span>{h.distanceKm} km</span>
            </button>
          ))}
        </details>
        <form
          className="geo-save"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save(note)) setNote("");
          }}
        >
          <input
            className="em-control"
            maxLength={600}
            id="geo-save-note-input"
            disabled={!ready}
            aria-busy={!ready}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-label="地点备注"
            placeholder="添加地点备注（可选）"
          />
          <button
            disabled={!ready || saving}
            id="geo-save-place-btn"
            className="em-btn em-primary"
          >
            {saving ? <Loader2 className="animate-spin" /> : <Bookmark />}
            收藏地点
          </button>
          <button
            type="button"
            id="geo-add-compare-btn"
            disabled={!ready}
            className="em-btn"
            onClick={add}
          >
            <GitCompare />
            {added ? "查看距离" : "加入对比"}
          </button>
        </form>
      </section>
      <section className="inspector-block geo-analysis">
        <div className="em-section-title">
          <h2>
            <Sparkles />
            空间分析
          </h2>
          <button
            type="button"
            className="em-icon-btn"
            aria-label="设置个人模型"
            onClick={() => setAiDrawerOpen(true)}
          >
            <Settings2 />
          </button>
        </div>
        <form onSubmit={ask}>
          <textarea
            className="em-control"
            id="geo-ai-question-input"
            disabled={!ready}
            aria-busy={!ready}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            aria-label="地点分析问题"
            maxLength={1200}
            rows={3}
            required
          />
          <div className="geo-ask-row">
            {presets.map(([title, text]) => (
              <button
                key={title}
                type="button"
                className="em-tag"
                aria-pressed={question === text}
                disabled={!ready}
                onClick={() => setQuestion(text)}
              >
                {title}
              </button>
            ))}
            <button
              className="em-btn em-primary em-small"
              id="geo-ai-ask-btn"
              disabled={!ready || busy || question.trim().length < 2}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {busy ? "分析中" : "分析地点"}
            </button>
          </div>
        </form>
        {!answer && (
          <p className="muted">
            使用个人模型。无模型时保留坐标分析和可核对的参考来源。提问与结果将保存到本工作区。
          </p>
        )}
        {answer && (
          <div id="geo-analysis-output">
            <div className="muted">
              {historical ? "历史快照 · " : ""}
              {dateUTC(answer.createdAt)}
            </div>
            <article id="geo-result-measured">
              <h3>坐标与计算</h3>
              <p>{answer.measured.summary}</p>
            </article>
            <article id="geo-result-verified">
              <h3>公开资料</h3>
              <p>{answer.webVerified.summary}</p>
              {answer.webVerified.sources.map((s, i) => (
                <a
                  key={i}
                  className="em-link"
                  target="_blank"
                  rel="noreferrer"
                  href={s.url}
                >
                  {s.title}
                  <ArrowUpRight size={14} />
                </a>
              ))}
              <SourceReceipts items={answer.webVerified.receipts} />
            </article>
            <article id="geo-result-inferred">
              <h3>
                {answer.aiInferred.available ? (
                  <ProvenanceBadge kind="ai_inferred" customLabel="模型推断" />
                ) : (
                  "尚无模型推断"
                )}
                {answer.aiInferred.available && (
                  <small> · {answer.aiInferred.model}</small>
                )}
              </h3>
              <p>{answer.aiInferred.analysis}</p>
            </article>
          </div>
        )}
      </section>
    </>
  );
}
