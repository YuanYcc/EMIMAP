"use client";
import { useState } from "react";
import {
  Bookmark,
  Check,
  FileCode2,
  FileText,
  GitCompare,
  History,
  Trash2,
  X,
} from "lucide-react";
import type {
  GeoQueryHistoryItem,
  GeoAnalyzeResponse,
  SavedPlaceItem,
  ReverseGeocodeResult,
} from "@omnikit/shared";
import { RoutePlanner } from "./route-planner";
import type { RouteMode } from "@/lib/geo/route";
import type { DistanceUnit } from "@/lib/geo/route-metrics";
import { degrees, type ComparePlace, type Point } from "@/lib/geo/drawing";
import { geoReport, markdownReport, routeGeoReport } from "@/lib/geo/reports";
import {
  dateUTC,
  describeFailure,
  downloadText,
  requestData,
} from "@/lib/client/api";

export type NotebookTab = "saved" | "history" | "compare";
interface Props {
  tripScope: string;
  onResumeTrip: (first: ComparePlace) => void;
  planning?: boolean;
  onRouteBrief?: (codes: string[]) => void;
  tab: NotebookTab;
  onTab: (tab: NotebookTab) => void;
  place: ReverseGeocodeResult;
  saved: SavedPlaceItem[];
  compare: ComparePlace[];
  routeMode?: RouteMode;
  changeRouteMode?: (next: RouteMode) => void;
  unit: DistanceUnit;
  changeUnit: (next: DistanceUnit) => void;
  fitRoute?: () => void;
  onSave?: (points: ComparePlace[], mode: RouteMode) => void;
  history: GeoQueryHistoryItem[];
  answer: GeoAnalyzeResponse | null;
  select: (p: Point) => void;
  replay: (item: GeoQueryHistoryItem) => void;
  changeCompare: (rows: ComparePlace[]) => void;
  onRemoved: (tab: "saved" | "history", id: string) => void;
}

function RemoveButton({
  title,
  onConfirm,
}: {
  title: string;
  onConfirm: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!pending)
    return (
      <button
        className="em-icon-btn"
        title={title}
        aria-label={title}
        onClick={() => setPending(true)}
      >
        <Trash2 />
      </button>
    );
  return (
    <div className="inline-actions">
      <button
        className="em-icon-btn"
        disabled={busy}
        aria-label={"确认" + title}
        title="确认移除"
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setPending(false);
            setBusy(false);
          }
        }}
      >
        <Check />
      </button>
      <button
        className="em-icon-btn"
        disabled={busy}
        aria-label="取消移除"
        title="取消"
        onClick={() => setPending(false)}
      >
        <X />
      </button>
    </div>
  );
}
export function PlaceNotebook({
  tripScope,
  onResumeTrip,
  planning,
  onRouteBrief,
  tab,
  onTab,
  place,
  saved,
  compare,
  routeMode = "base",
  changeRouteMode,
  unit,
  changeUnit,
  fitRoute,
  onSave,
  history,
  answer,
  select,
  replay,
  changeCompare,
  onRemoved,
}: Props) {
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  async function remove(type: "saved" | "history", id: string) {
    setError("");
    try {
      await requestData(
        "/api/geo/" +
          (type === "history" ? "history" : "places") +
          "/" +
          encodeURIComponent(id),
        { method: "DELETE" },
      );
      onRemoved(type, id);
      setPreview("");
    } catch (e) {
      setError(describeFailure(e));
    }
  }
  function save(format: "json" | "md" | "route") {
    const json = format !== "md";
    let content: string;
    try {
      content =
        format === "route"
          ? routeGeoReport(compare, routeMode, unit)
          : json
            ? geoReport(place, saved, compare, answer, routeMode, unit)
            : markdownReport(place, compare, answer, routeMode, unit);
    } catch {
      setError("生成文件失败，请检查名称和坐标。");
      return;
    }
    setPreview(content);
    setError("");
    try {
      downloadText(
        (format === "route" ? "EMIMAP-route-" : "EMIMAP-") +
          new Date().toISOString().slice(0, 10) +
          (json ? ".geojson" : ".md"),
        content,
        json ? "application/geo+json" : "text/markdown",
      );
    } catch {
      setError("浏览器未能下载，请手动复制预览内容。");
    }
  }
  return (
    <section id="geo-notebook" className="inspector-block">
      <div className="em-segments" hidden={planning}>
        {(
          [
            ["saved", "收藏", Bookmark, saved.length],
            ["compare", "测距", GitCompare, compare.length],
            ["history", "历史", History, history.length],
          ] as const
        ).map(([id, title, Icon, count]) => (
          <button
            key={id}
            aria-pressed={tab === id}
            id={"geo-tab-" + id}
            onClick={() => onTab(id)}
          >
            <Icon size={13} />
            {title} {count || ""}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="em-alert">
          {error}
        </p>
      )}
      {tab === "saved" && (
        <ul id="geo-saved-list" className="notebook-list">
          {!saved.length && (
            <li className="muted">收藏后可在这里快速返回地点。</li>
          )}
          {saved.map((p) => (
            <li key={p.id} data-saved-place-name={p.name}>
              <button className="notebook-entry" onClick={() => select(p)}>
                <strong>{p.name}</strong>
                <span>
                  {p.country} · {degrees(p, 4)}
                </span>
                {p.notes && <p>{p.notes}</p>}
              </button>
              <RemoveButton
                title={"移除收藏 " + p.name}
                onConfirm={() => remove("saved", p.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {tab === "history" && (
        <ul id="geo-history-list" className="notebook-list">
          {!history.length && (
            <li className="muted">此工作区尚无空间分析记录。</li>
          )}
          {history.map((row) => (
            <li key={row.id}>
              <button
                onClick={() => replay(row)}
                className="notebook-entry"
                title="查看原始记录"
              >
                <strong>{row.placeName}</strong>
                <span>
                  {dateUTC(row.createdAt, true)}
                  {row.provider ? " · " + row.provider : ""}
                </span>
                <p>{row.prompt}</p>
              </button>
              <RemoveButton
                title={"删除分析 " + row.placeName}
                onConfirm={() => remove("history", row.id)}
              />
            </li>
          ))}
        </ul>
      )}
      <div hidden={tab !== "compare"}>
        <RoutePlanner
          tripScope={tripScope}
          onResumeTrip={onResumeTrip}
          points={compare}
          mode={routeMode}
          unit={unit}
          saved={saved}
          onSelect={select}
          onFit={fitRoute}
          onRouteBrief={onRouteBrief}
          onSave={onSave}
          onChange={(next) => {
            changeCompare(next.points);
            changeRouteMode?.(next.mode);
            changeUnit(next.unit);
          }}
          onExport={() => save("route")}
        />
      </div>
      <p className="muted">
        完整 GeoJSON 含选点、全部收藏、备注与当前问答。Markdown
        含选点、问答和测距。
      </p>
      <div className="geo-exports">
        <button
          className="em-btn em-small"
          id="geo-export-geojson-btn"
          onClick={() => save("json")}
          title="当前选点、全部收藏与备注、问答和测距线"
        >
          <FileCode2 />
          导出 GeoJSON
        </button>
        <button
          className="em-btn em-small"
          id="geo-export-md-btn"
          onClick={() => save("md")}
          title="选点、空间问答与测距报告"
        >
          <FileText />
          Markdown 报告
        </button>
      </div>
      {preview && (
        <div className="geo-preview">
          <div className="em-section-title">
            <span>上次导出内容</span>
            <button
              className="em-icon-btn"
              aria-label="关闭导出预览"
              onClick={() => setPreview("")}
            >
              <X />
            </button>
          </div>
          <pre id="geo-export-preview" tabIndex={0}>
            {preview}
          </pre>
        </div>
      )}
    </section>
  );
}
