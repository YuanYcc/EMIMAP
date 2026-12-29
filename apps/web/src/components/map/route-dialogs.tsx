import { useRef, useState, type FormEvent } from "react";
import { FileUp } from "lucide-react";
import { GeoCoordinateSchema, type SavedPlaceItem } from "@omnikit/shared";
import { Dialog } from "@/components/ui/dialog";
import { WORLD_ATLAS_GAZETTEER } from "@/lib/geo/world-atlas-data";
import { atlasPlace } from "@/lib/geo/atlas";
import { degrees, type ComparePlace } from "@/lib/geo/drawing";
import {
  MAX_ROUTE_POINTS,
  routePointKey,
  routePointSchema,
  routeModeLabels,
} from "@/lib/geo/route";
import {
  MAX_ROUTE_BYTES,
  parseRouteGeoJson,
  type RoutePlan,
} from "@/lib/geo/route-io";
import styles from "./route-planner.module.css";

interface EditProps {
  points: ComparePlace[];
  index: number;
  saved: SavedPlaceItem[];
  onApply: (next: ComparePlace[]) => void;
  onClose: () => void;
}

export function EditStation({
  points,
  index,
  saved,
  onApply,
  onClose,
}: EditProps) {
  const original = points[index];
  const [label, setLabel] = useState(original?.name ?? "");
  const [lat, setLat] = useState(original?.latitude.toString() ?? "");
  const [lon, setLon] = useState(original?.longitude.toString() ?? "");
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = GeoCoordinateSchema.safeParse({ lat, lon });
    if (!parsed.success)
      return setError("请输入十进制纬度（−90 至 90）和经度（−180 至 180）。");
    const coords = { latitude: parsed.data.lat, longitude: parsed.data.lon };
    const key = routePointKey(coords);
    const duplicate = points.findIndex(
      (p, i) => i !== index && routePointKey(p) === key,
    );
    if (duplicate >= 0)
      return setError(
        "与第 " + (duplicate + 1) + " 点重复。往返起点请用闭合行程。",
      );
    const known =
      original && routePointKey(original) === key
        ? original
        : (saved.find((p) => routePointKey(p) === key) ??
          atlasPlace(coords.latitude, coords.longitude));
    const point = routePointSchema.safeParse({
      ...coords,
      name: label.trim() || known.name,
      country: known.country ?? "",
    });
    if (!point.success)
      return setError("请检查地点名称，最多 160 字，不能包含控制字符。");
    const next = [...points];
    next[index] = point.data;
    onApply(next);
  }
  return (
    <Dialog
      id="geo-station"
      titleId="geo-station-title"
      className="em-form-dialog"
      onClose={onClose}
    >
      <h2 id="geo-station-title">
        {original ? "编辑第 " + (index + 1) + " 点" : "添加测距点"}
      </h2>
      <form onSubmit={submit}>
        <div className={styles.form}>
          {!original && (
            <label className="em-label">
              离线地点
              <select
                className="em-control"
                value=""
                onChange={(event) => {
                  const entry = WORLD_ATLAS_GAZETTEER.find(
                    (row) => row.id === event.target.value,
                  );
                  if (!entry) return;
                  setLabel(entry.name);
                  setLat(String(entry.latitude));
                  setLon(String(entry.longitude));
                  setError("");
                }}
              >
                <option value="">选择内置地点或手动填写坐标</option>
                {WORLD_ATLAS_GAZETTEER.map((entry) => (
                  <option
                    key={entry.id}
                    value={entry.id}
                    disabled={points.some(
                      (p) => routePointKey(entry) === routePointKey(p),
                    )}
                  >
                    {entry.name} · {entry.country}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!original && saved.length > 0 && (
            <label className="em-label">
              从收藏选取
              <select
                className="em-control"
                value=""
                onChange={(event) => {
                  const value = event.target.value;
                  if (!value) return;
                  const p = saved.find((row) => row.id === value);
                  if (p) {
                    setLabel(p.name);
                    setLat(String(p.latitude));
                    setLon(String(p.longitude));
                    setError("");
                  }
                }}
              >
                <option value="">选择收藏地点或直接填写坐标</option>
                {saved.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {degrees(p, 4)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="em-label">
            测距点名称
            <input
              className="em-control"
              data-initial-focus
              value={label}
              maxLength={160}
              placeholder="留空使用内置地名或坐标"
              onChange={(e) => setLabel(e.target.value)}
            />
          </label>
          <div className={styles.coordinates}>
            <label className="em-label">
              纬度
              <input
                className="em-control"
                value={lat}
                maxLength={32}
                required
                placeholder="−90 至 90"
                autoComplete="off"
                onChange={(e) => setLat(e.target.value)}
              />
            </label>
            <label className="em-label">
              经度
              <input
                className="em-control"
                value={lon}
                maxLength={32}
                required
                placeholder="−180 至 180"
                autoComplete="off"
                onChange={(e) => setLon(e.target.value)}
              />
            </label>
          </div>
          <p className="em-note">
            按 WGS84 保留六位小数，南纬、西经用负数。只改本次测距，保留原收藏。
          </p>
          {error && (
            <p role="alert" className="em-alert">
              {error}
            </p>
          )}
        </div>
        <div className="em-actions">
          <button type="button" className="em-btn" onClick={onClose}>
            取消
          </button>
          <button className="em-btn em-primary">
            {original ? "应用修改" : "添加到测距"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function ImportRoute({
  current,
  onApply,
  onClose,
}: {
  current: RoutePlan;
  onApply: (next: RoutePlan) => void;
  onClose: () => void;
}) {
  const [preview, setPreview] = useState<RoutePlan | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [raw, setRaw] = useState("");
  const revision = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  function inspect(value: string) {
    try {
      setPreview(parseRouteGeoJson(value));
      setError("");
    } catch (issue) {
      setPreview(null);
      setError(issue instanceof Error ? issue.message : "GeoJSON 格式无效。");
    }
  }
  function reset() {
    ++revision.current;
    setPending(false);
    setError("");
    setPreview(null);
  }
  async function read(file: File) {
    reset();
    const token = revision.current;
    setRaw("");
    if (file.size > MAX_ROUTE_BYTES)
      return setError("GeoJSON 不能超过 1 MiB。");
    setPending(true);
    try {
      const bytes = await file.arrayBuffer();
      if (revision.current === token)
        inspect(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      if (revision.current === token)
        setError("无法读取文件，请选择 UTF-8 编码的 GeoJSON。");
    } finally {
      if (revision.current === token) setPending(false);
    }
  }
  const keys = new Set(current.points.map(routePointKey));
  const unique =
    preview?.points.filter((p) => !keys.has(routePointKey(p))) ?? [];
  const canAppend =
    unique.length > 0 &&
    current.points.length + unique.length <= MAX_ROUTE_POINTS;
  return (
    <Dialog
      id="geo-route-import"
      titleId="geo-route-import-title"
      className={"em-form-dialog " + styles.importDialog}
      onClose={onClose}
    >
      <h2 id="geo-route-import-title">导入 GeoJSON 测距点</h2>
      <div className={styles.form}>
        <p className="em-note">
          支持 EMIMAP 报告、点集合、MultiPoint 或单条 LineString。经度在前，最多{" "}
          {MAX_ROUTE_POINTS} 点、1 MiB。仅在浏览器内读取，忽略高度、备注和问答。
        </p>
        <label className="em-label">
          选择文件
          <input
            type="file"
            ref={fileInput}
            data-initial-focus
            className={styles.file}
            accept=".geojson,.json,application/json,application/geo+json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void read(file);
              else reset();
            }}
          />
        </label>
        <details>
          <summary className="em-link">或粘贴 GeoJSON 文本</summary>
          <textarea
            className={"em-control " + styles.paste}
            aria-label="GeoJSON 文本"
            spellCheck={false}
            value={raw}
            maxLength={MAX_ROUTE_BYTES + 1}
            rows={4}
            onChange={(e) => {
              reset();
              if (fileInput.current) fileInput.current.value = "";
              setRaw(e.target.value);
            }}
          />
          <button
            type="button"
            className="em-btn em-small"
            disabled={!raw.trim()}
            onClick={() => inspect(raw)}
          >
            <FileUp />
            预览文本
          </button>
        </details>
        {pending && <p role="status">正在读取…</p>}
        {error && (
          <p role="alert" className="em-alert">
            {error}
          </p>
        )}
        {preview && (
          <>
            <p role="status" className="em-info">
              预览 {preview.points.length} 点 · {routeModeLabels[preview.mode]}{" "}
              · {preview.unit}
            </p>
            <div
              tabIndex={0}
              className={styles.importList}
              role="region"
              aria-label="待导入测距点"
            >
              {preview.points.map((point, i) => (
                <div key={i}>
                  <strong>
                    {i + 1} · {point.name}
                    {keys.has(routePointKey(point)) ? "（已有）" : ""}
                  </strong>
                  <span>{degrees(point)}</span>
                </div>
              ))}
            </div>
            <p className="em-note">
              {current.points.length > 0
                ? "替换将移除当前 " +
                  current.points.length +
                  " 点。追加保持当前模式，跳过已有坐标。"
                : "确认后在地图上查看。"}
              {current.points.length + unique.length > MAX_ROUTE_POINTS &&
                "追加后超过 " + MAX_ROUTE_POINTS + " 点，只能替换。"}
              导入后可撤销。
            </p>
          </>
        )}
      </div>
      <div className="em-actions">
        <button className="em-btn" onClick={onClose}>
          取消
        </button>
        {!!current.points.length && preview && (
          <button
            className="em-btn"
            disabled={!canAppend}
            onClick={() =>
              onApply({ ...current, points: [...current.points, ...unique] })
            }
          >
            追加 {unique.length} 点
          </button>
        )}
        <button
          className="em-btn em-primary"
          disabled={!preview}
          onClick={() => preview && onApply(preview)}
        >
          {current.points.length ? "替换测距点" : "确认导入"}
        </button>
      </div>
    </Dialog>
  );
}
