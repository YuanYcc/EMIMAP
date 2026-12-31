import { memo, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Clock3,
  CalendarClock,
  FileDown,
  FileUp,
  FolderOpen,
  Save,
  MoveUp,
  Pencil,
  Plus,
  Scan,
  Route,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { SavedPlaceItem } from "@omnikit/shared";
import { degrees, type ComparePlace, type Point } from "@/lib/geo/drawing";
import {
  MAX_ROUTE_POINTS,
  routeModeLabels,
  routeModeSchema,
  routePointKey,
  routePointsSchema,
  type RouteMode,
} from "@/lib/geo/route";
import {
  bearingText,
  crossesAntimeridian,
  distanceText,
  measureLeg,
  routeLegs,
  units,
  type DistanceUnit,
} from "@/lib/geo/route-metrics";
import type { RoutePlan } from "@/lib/geo/route-io";
import {
  changePlan,
  matchesSaved,
  pushTrip,
  type TripHistory,
  type SavedTrip,
} from "@/lib/geo/trip-draft";
import { watchTrips } from "@/lib/geo/trip-store";
import { RouteBrief } from "./route-brief";
import { EditStation, ImportRoute } from "./route-dialogs";
import styles from "./route-planner.module.css";

const TripShelf = dynamic(() => import("./trip-shelf"), { ssr: false });

const TripTimeline = dynamic(() => import("./trip-timeline"), {
  ssr: false,
});

const RouteOptimizer = dynamic(() => import("./route-optimizer"), {
  ssr: false,
});

const MeetingPlanner = dynamic(() => import("./meeting-planner"), {
  ssr: false,
});

const RouteMatrix = memo(function RouteMatrix({
  points,
  unit,
}: {
  points: ComparePlace[];
  unit: DistanceUnit;
}) {
  return (
    <div
      className={styles.matrix}
      tabIndex={0}
      role="region"
      aria-label="两两距离，宽表可横向滚动"
    >
      <table aria-label="大圆距离矩阵">
        <thead>
          <tr>
            <th scope="col">{unit}</th>
            {points.map((p, i) => (
              <th
                key={i}
                title={p.name}
                scope="col"
                aria-label={i + 1 + " " + p.name}
              >
                {i + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((p, i) => (
            <tr key={i}>
              <th title={p.name} scope="row" aria-label={i + 1 + " " + p.name}>
                {i + 1}
              </th>
              {points.map((q, j) => (
                <td key={j} title={p.name + " ↔ " + q.name}>
                  {i === j ? "—" : distanceText(measureLeg(p, q).km, unit)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

interface PlannerProps extends RoutePlan {
  tripScope: string;
  onResumeTrip: (first: ComparePlace) => void;
  saved: SavedPlaceItem[];
  onSelect: (p: Point) => void;
  onChange: (next: RoutePlan) => void;
  onFit?: () => void;
  onSave?: (points: ComparePlace[], mode: RouteMode) => void;
  onExport: () => void;
  onRouteBrief?: (codes: string[]) => void;
}

export function RoutePlanner({
  tripScope,
  onResumeTrip,
  points,
  mode,
  unit,
  saved,
  onSelect,
  onChange,
  onFit,
  onSave,
  onExport,
  onRouteBrief,
}: PlannerProps) {
  const [editor, setEditor] = useState<number | null>(null);
  const [tripDialog, setTripDialog] = useState<"timeline" | "optimize" | null>(
    null,
  );
  const [importing, setImporting] = useState(false);
  const [schedule, setSchedule] = useState<ComparePlace[] | null>(null);
  const [error, setError] = useState("");
  const [shelf, openShelf] = useState<"list" | "save" | null>(null);
  const [count, setCount] = useState(0);
  const [history, setHistory] = useState<TripHistory>(() => ({
    present: { plan: { points, mode, unit } },
    past: [],
  }));
  const { present, past } = history;
  const planning = !!onRouteBrief;
  const stations = useRef<HTMLOListElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const legs = useMemo(() => routeLegs(points, mode), [points, mode]);
  const current = { points, mode, unit };
  const base = mode === "base";
  const longest = legs.reduce(
    (best, leg) => (!best || leg.km > best.km ? leg : best),
    legs[0],
  );
  const total = legs.reduce((sum, leg) => sum + leg.km, 0);

  useEffect(() => watchTrips(tripScope, setCount), [tripScope]);
  useEffect(() => {
    if (!planning) return;
    function show() {
      const params = new URLSearchParams(location.search);
      if (
        location.hash === "#trips" &&
        params.get("public") !== "1" &&
        !document.querySelector("dialog[open]")
      )
        openShelf("list");
    }
    show();
    window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, [planning]);
  function closeShelf() {
    openShelf(null);
    if (location.hash === "#trips")
      window.history.replaceState(
        window.history.state,
        "",
        location.pathname + location.search,
      );
  }
  function resume(trip: SavedTrip) {
    setHistory((state) =>
      pushTrip(state, {
        plan: trip.plan,
        timeline: trip.timeline,
        saved: trip,
      }),
    );
    apply(trip.plan);
    onResumeTrip(trip.plan.points[0]!);
    closeShelf();
  }
  function changeRecord(trip: SavedTrip, remove = false) {
    // Undo changes the editor, never a committed record. Keep the latest
    // revision across snapshots, including after deleting a saved copy.
    setHistory(({ past, present }) => {
      const update = (snapshot: TripHistory["present"]) =>
        snapshot.saved?.id === trip.id
          ? { ...snapshot, saved: remove ? undefined : trip }
          : snapshot;
      return {
        present: remove ? update(present) : { ...present, saved: trip },
        past: past.map(update),
      };
    });
    if (!remove) closeShelf();
  }
  // Map selections, imported files and the planner all change the same route.
  useEffect(() => {
    setHistory((state) => {
      const before = state.present.plan;
      if (
        before.points === points &&
        before.mode === mode &&
        before.unit === unit
      )
        return state;
      return pushTrip(state, changePlan(state.present, { points, mode, unit }));
    });
    setError("");
  }, [points, mode, unit]);

  function apply(next: RoutePlan) {
    onChange(next);
    if (next.points.length) onFit?.();
  }
  function undo() {
    const last = past.at(-1);
    if (!last) return;
    setHistory({ present: last, past: past.slice(0, -1) });
    apply(last.plan);
  }
  function focusStation(index: number) {
    // 移到队首、队尾或移除后，原按钮可能已被禁用或移除。
    requestAnimationFrame(() => {
      const row = stations.current?.children[index];
      (row?.querySelector<HTMLButtonElement>("button") ?? add.current)?.focus();
    });
  }
  function move(from: number, to: number, keyboard: boolean) {
    const next = points.slice();
    const point = next.splice(from, 1)[0]!;
    next.splice(to, 0, point);
    onChange({ ...current, points: next });
    if (keyboard && (base || to === 0 || to === next.length - 1))
      focusStation(to);
  }
  function save() {
    const data = routePointsSchema.safeParse(points);
    if (!data.success)
      return setError("请检查名称、重复坐标和测距点数量后再保存。");
    onSave?.(data.data, mode);
  }
  function legLabel(i: number) {
    const segment = legs[i];
    if (!segment) return null;
    const { from, to, bearing, km, antipodal } = segment;
    const crosses = crossesAntimeridian(points[from]!, points[to]!);
    return (
      <span className={styles.leg} data-leg={i + 1}>
        <b>
          {from + 1} → {to + 1}
        </b>
        <span>
          {distanceText(km, unit)} {unit}
        </span>
        <span>{bearingText(bearing)}</span>
        {crosses && <span>跨 180°</span>}
        {antipodal && <span>对跖点，无唯一最短线</span>}
      </span>
    );
  }
  return (
    <div id="geo-compare-matrix" className={styles.planner}>
      <div className={styles.modes}>
        <div className="em-segments" role="group" aria-label="连线方式">
          {routeModeSchema.options.map((key) => (
            <button
              key={key}
              aria-pressed={mode === key}
              onClick={() => onChange({ ...current, mode: key })}
            >
              {routeModeLabels[key]}
            </button>
          ))}
        </div>
        <select
          className={styles.unit}
          aria-label="距离单位"
          value={unit}
          onChange={(event) =>
            onChange({ ...current, unit: event.target.value as DistanceUnit })
          }
        >
          {Object.keys(units).map((id) => (
            <option key={id} value={id}>
              {units[id as DistanceUnit]} {id}
            </option>
          ))}
        </select>
      </div>
      {longest ? (
        <div className={styles.summary}>
          <div aria-live="polite">
            <small>
              {base
                ? "基准点 1 → " +
                  (legs.length > 1 ? "最远点 " : "点 ") +
                  (longest.to + 1)
                : (mode === "loop" ? "含返回起点" : "顺序行程") +
                  " · " +
                  legs.length +
                  " 段"}
            </small>
            <strong id="geo-route-distance">
              {distanceText(base ? longest.km : total, unit)}{" "}
              <span>{unit}</span>
            </strong>
          </div>
          {onFit && (
            <button className="em-btn em-small" onClick={onFit}>
              <Scan />
              全程入图
            </button>
          )}
        </div>
      ) : (
        <p className="muted">
          点「添加点」选择内置地点或填写坐标，也可用地图上的尺子连续选点。
        </p>
      )}
      {(points.length >= 3 || (points.length > 1 && !base)) && (
        <div className={styles.tripActions}>
          {points.length >= 3 && (
            <button
              className="em-btn em-primary"
              id="geo-optimize"
              onClick={() => setTripDialog("optimize")}
            >
              <Route />
              优化行程顺序
            </button>
          )}
          {!base && points.length > 1 && (
            <button
              className="em-btn em-soft"
              id="geo-timeline"
              onClick={() => setTripDialog("timeline")}
            >
              <CalendarClock />
              行程时间轴
            </button>
          )}
        </div>
      )}
      {(planning || present.saved || present.timeline) && (
        <div className={styles.localTrips}>
          <button
            id="geo-open-trips"
            className="em-btn em-small"
            onClick={() => openShelf("list")}
          >
            <FolderOpen />
            本机行程{count > 0 && <span>{count}</span>}
          </button>
          <button
            id="geo-save-trip"
            className="em-btn em-small"
            disabled={!points.length}
            onClick={() => openShelf("save")}
          >
            <Save />
            {present.saved ? "更新行程" : "保存行程"}
          </button>
          {(present.saved || present.timeline) && (
            <p role="status">
              {present.saved
                ? (matchesSaved(present) ? "已保存 · " : "有未保存的更改 · ") +
                  present.saved.name
                : "时间轴保留在本页，离开前请保存行程。"}
              {present.review && <strong>{present.review}</strong>}
            </p>
          )}
        </div>
      )}
      <div className={styles.tools}>
        <button
          className="em-btn em-small"
          ref={add}
          disabled={points.length >= MAX_ROUTE_POINTS}
          onClick={() => setEditor(points.length)}
        >
          <Plus />
          添加点
        </button>
        <button
          className="em-btn em-small"
          aria-label="导入 GeoJSON"
          onClick={() => setImporting(true)}
        >
          <FileUp />
          导入
        </button>
        <button
          className="em-icon-btn"
          aria-label="倒转顺序"
          title="倒转顺序"
          disabled={points.length < 2}
          onClick={() =>
            onChange({ ...current, points: [...points].reverse() })
          }
        >
          <ArrowUpDown />
        </button>
        <button
          className="em-icon-btn"
          aria-label="撤销测距操作"
          title="撤销"
          disabled={!past.length}
          onClick={undo}
        >
          <Undo2 />
        </button>
        <button
          className="em-icon-btn"
          aria-label="清空测距点"
          title="清空测距点，可撤销"
          disabled={!points.length}
          onClick={() => onChange({ ...current, points: [] })}
        >
          <Trash2 />
        </button>
      </div>
      {points.length > 0 && (
        <ol ref={stations} className={styles.stations} aria-label="测距点顺序">
          {points.map((p, i) => (
            <li key={routePointKey(p)}>
              <div className={styles.row}>
                <b className={styles.index}>{i + 1}</b>
                <button
                  className={styles.name}
                  title={"在地图上查找 " + p.name}
                  onClick={() => onSelect(p)}
                >
                  {p.name}
                </button>
                {!i && (
                  <span className="em-tag blue">{base ? "基准" : "起点"}</span>
                )}
                {base ? (
                  i > 0 && (
                    <button
                      className="em-icon-btn"
                      title="设为基准"
                      aria-label={"设为基准 " + p.name}
                      onClick={(e) => move(i, 0, e.detail === 0)}
                    >
                      <MoveUp />
                    </button>
                  )
                ) : (
                  <>
                    <button
                      className="em-icon-btn"
                      title="上移"
                      disabled={!i}
                      aria-label={"上移 " + p.name}
                      onClick={(e) => move(i, i - 1, e.detail === 0)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      className="em-icon-btn"
                      title="下移"
                      disabled={i === points.length - 1}
                      aria-label={"下移 " + p.name}
                      onClick={(e) => move(i, i + 1, e.detail === 0)}
                    >
                      <ArrowDown />
                    </button>
                  </>
                )}
                <button
                  className="em-icon-btn"
                  title="编辑测距点"
                  aria-label={"编辑测距点 " + p.name}
                  onClick={() => setEditor(i)}
                >
                  <Pencil />
                </button>
                <button
                  className="em-icon-btn"
                  title="移出对比"
                  aria-label={"移出对比 " + p.name}
                  onClick={(e) => {
                    const remaining = points.filter((_, j) => j !== i);
                    onChange({ ...current, points: remaining });
                    if (e.detail === 0)
                      focusStation(Math.min(i, remaining.length - 1));
                  }}
                >
                  <X />
                </button>
              </div>
              <span className={styles.details}>
                {degrees(p, 5)} · 太阳时 {p.timezoneEstimate.split("（")[0]}
              </span>
              {i > 0 && legLabel(i - 1)}
            </li>
          ))}
        </ol>
      )}
      {mode === "loop" && legs.length > 0 && (
        <div className={styles.returns}>
          返回起点{legLabel(legs.length - 1)}
        </div>
      )}
      {error && (
        <p role="alert" className="em-alert">
          {error}
        </p>
      )}
      {points.length > 0 && (
        <button
          className="em-btn em-small"
          id="geo-schedule"
          onClick={() => setSchedule(points)}
        >
          <Clock3 />
          跨时区排期
        </button>
      )}
      {onRouteBrief && <RouteBrief points={points} open={onRouteBrief} />}
      <div className={styles.share}>
        {onSave && (
          <button
            className="em-btn em-small em-soft"
            id="geo-save-route"
            disabled={!points.length}
            onClick={save}
          >
            <Bookmark />
            保存到资料库
          </button>
        )}
        <button
          className="em-btn em-small"
          id="geo-export-route"
          title="仅含测距点和连线的 GeoJSON"
          disabled={!points.length}
          onClick={onExport}
        >
          <FileDown />
          仅导出测距
        </button>
      </div>
      <p className="muted">
        最多 {MAX_ROUTE_POINTS} 点。
        {base ? "虚线从基准点出发。" : "按编号连接各点。"}
        大圆距离不代表交通里程，初始方位从真北顺时针起算。平太阳时按经度估算，与法定时区可能不同。
      </p>
      {points.length > 1 && (
        <>
          <div className="em-section-title">
            <h3>两两距离</h3>
            <small>
              {points.length > 4 ? "可横向滚动 · " : ""}
              {unit}
            </small>
          </div>
          <RouteMatrix points={points} unit={unit} />
        </>
      )}
      {shelf && (
        <TripShelf
          scope={tripScope}
          current={present}
          initial={shelf}
          onClose={closeShelf}
          onOpen={resume}
          onSaved={(trip) => changeRecord(trip)}
          onRemove={(trip) => changeRecord(trip, true)}
        />
      )}
      {tripDialog === "timeline" && !base && points.length > 1 && (
        <TripTimeline
          key={mode + points.map(routePointKey).join(";")}
          current={current}
          initial={present.timeline}
          review={present.review}
          onClose={(timeline, saveLocal) => {
            setHistory((state) => {
              const next = { ...state.present, timeline, review: undefined };
              return timeline === state.present.timeline
                ? { ...state, present: next }
                : pushTrip(state, next);
            });
            setTripDialog(null);
            if (saveLocal) openShelf("save");
          }}
        />
      )}
      {tripDialog === "optimize" && points.length >= 3 && (
        <RouteOptimizer
          key={points.map(routePointKey).join(";")}
          current={current}
          onClose={() => setTripDialog(null)}
          onApply={(next) => {
            setTripDialog(null);
            apply(next);
          }}
        />
      )}
      {schedule && (
        <MeetingPlanner points={schedule} onClose={() => setSchedule(null)} />
      )}
      {editor !== null && (
        <EditStation
          points={points}
          saved={saved}
          index={editor}
          onClose={() => setEditor(null)}
          onApply={(next) => {
            setEditor(null);
            apply({ ...current, points: next });
          }}
        />
      )}
      {importing && (
        <ImportRoute
          current={current}
          onClose={() => setImporting(false)}
          onApply={(next) => {
            setImporting(false);
            apply(next);
          }}
        />
      )}
    </div>
  );
}
