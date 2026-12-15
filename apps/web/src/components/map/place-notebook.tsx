"use client";
import { useState } from "react";
import {
  Bookmark,
  Check,
  FileCode2,
  FileText,
  GitCompare,
  History,
  MapPin,
  MoveUp,
  Trash2,
  X,
} from "lucide-react";
import type {
  GeoQueryHistoryItem,
  GeoAnalyzeResponse,
  SavedPlaceItem,
  ReverseGeocodeResult,
} from "@omnikit/shared";
import { computeHaversineKm } from "@/lib/geo/atlas";
import {
  degrees,
  keyFor,
  type ComparePlace,
  type Point,
} from "@/lib/geo/drawing";
import { geoReport, markdownReport } from "@/lib/geo/reports";
import {
  dateUTC,
  describeFailure,
  downloadText,
  requestData,
} from "@/lib/client/api";

export type NotebookTab = "saved" | "history" | "compare";
interface Props {
  tab: NotebookTab;
  onTab: (tab: NotebookTab) => void;
  place: ReverseGeocodeResult;
  saved: SavedPlaceItem[];
  compare: ComparePlace[];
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
  tab,
  onTab,
  place,
  saved,
  compare,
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
  function save(format: "json" | "md") {
    const json = format === "json";
    const content = json
      ? geoReport(place, saved, compare, answer)
      : markdownReport(place, compare, answer);
    setPreview(content);
    setError("");
    try {
      downloadText(
        "EMIMAP-" +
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
      <div className="em-segments">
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
      {tab === "compare" && (
        <div id="geo-compare-matrix">
          <p className="muted">
            最多 4
            个地点。虚线从基准点出发，表内为大圆距离（km）。平太阳时按经度估算，法定时区以当地规定为准。
          </p>
          <ol>
            {compare.map((p, i) => (
              <li key={keyFor(p)}>
                <button className="notebook-entry" onClick={() => select(p)}>
                  <strong>
                    {i + 1} · {p.name}{" "}
                    {i === 0 && <span className="em-tag blue">基准</span>}
                  </strong>
                  <span>
                    {degrees(p, 5)} · 太阳时 {p.timezoneEstimate.split("（")[0]}
                  </span>
                </button>
                {!!i && (
                  <button
                    aria-label={"设为基准 " + p.name}
                    title="设为基准"
                    className="em-icon-btn"
                    onClick={() =>
                      changeCompare([p, ...compare.filter((row) => row !== p)])
                    }
                  >
                    <MoveUp />
                  </button>
                )}
                <button
                  aria-label={"移出对比 " + p.name}
                  title="移出对比"
                  className="em-icon-btn"
                  onClick={() =>
                    changeCompare(compare.filter((row) => row !== p))
                  }
                >
                  <X />
                </button>
              </li>
            ))}
          </ol>
          {compare.length > 1 ? (
            <table aria-label="大圆距离矩阵">
              <thead>
                <tr>
                  <th scope="col">km</th>
                  {compare.map((p, i) => (
                    <th title={p.name} key={i} scope="col">
                      {i + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {compare.map((p, i) => (
                  <tr key={i}>
                    <th scope="row" title={p.name}>
                      {i + 1}
                    </th>
                    {compare.map((q, j) => (
                      <td key={j} title={p.name + " ↔ " + q.name}>
                        {i === j
                          ? "—"
                          : computeHaversineKm(
                              p.latitude,
                              p.longitude,
                              q.latitude,
                              q.longitude,
                            )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">
              <MapPin size={13} /> 选择地点后点击「加入对比」。
            </p>
          )}
        </div>
      )}
      <div className="geo-exports">
        <button
          className="em-btn em-small"
          id="geo-export-geojson-btn"
          onClick={() => save("json")}
          title="当前选点、收藏和测距线"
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
