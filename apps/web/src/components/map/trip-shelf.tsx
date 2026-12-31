import { useEffect, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  FolderOpen,
  HardDrive,
  Route,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { routeModeLabels } from "@/lib/geo/route";
import {
  matchesSaved,
  savedTrip,
  tripData,
  tripName,
  type SavedTrip,
  type TripHistory,
} from "@/lib/geo/trip-draft";
import {
  readTrips,
  TripStorageError,
  tripLimit,
  writeTrip,
  watchTripChanges,
} from "@/lib/geo/trip-store";
import styles from "./trip-shelf.module.css";

type Confirm = { action: "open" | "remove"; trip: SavedTrip };
type View = "list" | "save";
const storageFailure =
  "无法访问本机行程。请检查浏览器的站点存储权限与剩余空间，当前编辑仍在本页。";

export default function TripShelf({
  scope,
  current,
  initial,
  onClose,
  onOpen,
  onSaved,
  onRemove,
}: {
  scope: string;
  current: TripHistory["present"];
  initial: View;
  onClose: () => void;
  onOpen: (trip: SavedTrip) => void;
  onSaved: (trip: SavedTrip) => void;
  onRemove: (trip: SavedTrip) => void;
}) {
  const { plan, timeline, saved } = current;
  const { points } = plan;
  const [view, setView] = useState(initial);
  const [confirm, ask] = useState<Confirm>();
  const [query, search] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const [rows, setRows] = useState<SavedTrip[]>();
  const [problem, setProblem] = useState("");
  const [name, rename] = useState(
    () =>
      saved?.name ??
      points
        .slice(0, 3)
        .map((p) => p.name)
        .join(" → ")
        .slice(0, 64)
        .replace(/[\uD800-\uDBFF]$/u, ""),
  );
  const dirty = !!points.length && !matchesSaved(current);
  useEffect(() => watchTripChanges(() => refresh((n) => n + 1)), []);
  useEffect(() => {
    let active = true;
    setProblem("");
    readTrips(scope).then(
      (data) => {
        if (!active) return;
        const records = data.flatMap((item) => {
          const parsed = savedTrip.safeParse(item);
          return parsed.success ? [parsed.data] : [];
        });
        setRows(records.sort((a, b) => b.updatedAt - a.updatedAt));
        if (records.length < data.length)
          setProblem("部分行程版本或数据不兼容，已保留原记录。");
      },
      () => {
        if (active) setProblem(storageFailure);
      },
    );
    return () => {
      active = false;
    };
  }, [scope, revision]);

  function switchView(next: View) {
    if (busy) return;
    setView(next);
    ask(undefined);
    setError("");
  }
  function close() {
    if (busy) return;
    if (confirm) ask(undefined);
    else onClose();
  }
  function handleFailure(error: unknown) {
    setError(
      error instanceof TripStorageError ? error.message : storageFailure,
    );
    refresh((n) => n + 1);
  }
  async function save(previous?: SavedTrip) {
    if (busy) return;
    if (!tripName.safeParse(name).success)
      return setError("请填写 1 至 64 个字符的单行名称。");
    const data = tripData.safeParse({ name, plan, timeline });
    if (!data.success)
      return setError("请核对站点名称、位置和时间轴输入后再保存。");
    setBusy(true);
    setError("");
    try {
      const next = await writeTrip(scope, {
        kind: "save",
        previous,
        data: data.data,
      });
      if (next) onSaved(next);
    } catch (error) {
      handleFailure(error);
    } finally {
      setBusy(false);
    }
  }
  async function remove(trip: SavedTrip) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await writeTrip(scope, { kind: "delete", previous: trip });
      setRows((old) => old?.filter((item) => item.id !== trip.id));
      onRemove(trip);
    } catch (error) {
      handleFailure(error);
    } finally {
      ask(undefined);
      setBusy(false);
    }
  }
  const match = query.trim().toLocaleLowerCase();
  const list = rows?.filter(({ name, plan }) =>
    [name, ...plan.points.map((p) => p.name)].some((text) =>
      text.toLocaleLowerCase().includes(match),
    ),
  );
  const oldRevision =
    saved &&
    rows &&
    !rows.some(
      (item) => item.id === saved.id && item.revision === saved.revision,
    );
  return (
    <Dialog
      id="geo-local-trips"
      titleId="geo-local-trips-title"
      onClose={close}
      className={styles.dialog}
    >
      <header className={styles.head}>
        <h2 id="geo-local-trips-title">
          <HardDrive size={19} />
          本机行程
        </h2>
        <button
          className="em-icon-btn"
          onClick={onClose}
          disabled={busy}
          aria-label="关闭本机行程"
        >
          <X />
        </button>
      </header>
      <div className={styles.body}>
        <div className="em-segments" role="group" aria-label="管理本机行程">
          <button
            aria-pressed={view === "list"}
            disabled={busy}
            onClick={() => switchView("list")}
          >
            <FolderOpen size={15} />
            已保存 {rows?.length ?? ""}
          </button>
          <button
            aria-pressed={view === "save"}
            disabled={busy || !points.length}
            onClick={() => switchView("save")}
          >
            <Save size={15} />
            保存当前
          </button>
        </div>
        {problem && problem !== error && (
          <p role="alert" className="em-alert">
            {problem}
          </p>
        )}
        {error && (
          <p role="alert" className="em-alert">
            {error}
          </p>
        )}
        {view === "save" ? (
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void save(saved);
            }}
          >
            <label className="em-label">
              行程名称
              <input
                className="em-control"
                autoComplete="off"
                data-initial-focus
                value={name}
                required
                maxLength={64}
                onChange={(e) => rename(e.target.value)}
                disabled={busy}
              />
            </label>
            <div className={styles.preview}>
              <div>
                <Route size={16} />
                {routeModeLabels[plan.mode]} · {points.length} 站 · {plan.unit}
              </div>
              <p>{points.map((p) => p.name).join(" → ")}</p>
              {timeline && (
                <div>
                  <CalendarClock size={16} />
                  {timeline.day || "日期待填"} {timeline.clock || "时间待填"} ·{" "}
                  {points[0]?.name} 当地
                </div>
              )}
            </div>
            <p className="em-note">
              保存站点名称、地区、坐标和行程设置
              {timeline && "，包括时间轴和时区调整"}
              。不会保存日历中的地名开关或个人服务设置。
            </p>
            {oldRevision && (
              <p role="status" className="em-info">
                其他页面已更改这条行程。你可以另存当前版本，或从列表打开最新版本。
              </p>
            )}
            <div className={styles.actions}>
              {saved && (
                <button
                  className="em-btn"
                  type="button"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  另存为新行程
                </button>
              )}
              <button
                type="submit"
                className="em-btn em-primary"
                disabled={busy || oldRevision}
              >
                <Save />
                {saved ? "保存更改" : "确认保存"}
              </button>
            </div>
          </form>
        ) : (
          <>
            {rows && (rows.length > 3 || query) && (
              <input
                type="search"
                className="em-control"
                aria-label="搜索本机行程"
                placeholder="按名称或站点搜索"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  ask(undefined);
                }}
                disabled={busy}
              />
            )}
            {!rows && !problem && <p role="status">正在读取本机行程…</p>}
            {rows && !list?.length && (
              <div className={styles.empty}>
                <Route size={34} />
                {query ? (
                  <p>没找到匹配的行程。</p>
                ) : (
                  <>
                    <strong>尚未保存行程</strong>
                    <p>
                      {points.length
                        ? "选择「保存当前」，下次可从这里接着规划。"
                        : "先在地图上添加站点，再把行程保存在这里。"}
                    </p>
                  </>
                )}
              </div>
            )}
            {list?.map((trip) => {
              const active = trip.id === saved?.id;
              const pending =
                confirm?.trip.id === trip.id &&
                confirm.trip.revision === trip.revision;
              return (
                <section
                  className={styles.card}
                  key={trip.id}
                  aria-label={trip.name}
                >
                  <div className={styles.heading}>
                    <h3>{trip.name}</h3>
                    {active && (
                      <small>
                        {saved?.revision === trip.revision
                          ? "正在编辑"
                          : "有更新"}
                      </small>
                    )}
                  </div>
                  <p>{trip.plan.points.map((p) => p.name).join(" → ")}</p>
                  <div className={styles.meta}>
                    <span>
                      {trip.plan.points.length} 站 ·{" "}
                      {routeModeLabels[trip.plan.mode]} · {trip.plan.unit}
                    </span>
                    {trip.timeline && (
                      <span>
                        <CalendarClock size={14} />
                        {trip.timeline.day || "日期待填"} {trip.timeline.clock}
                      </span>
                    )}
                  </div>
                  {pending ? (
                    <div className={styles.confirm}>
                      <p role="status">
                        {confirm.action === "remove"
                          ? "删除这条本机记录后无法恢复。地图上正在编辑的内容不会被清空。"
                          : "当前内容还未保存。打开后可在地图上撤销这次替换。"}
                      </p>
                      <div className={styles.actions}>
                        <button
                          className="em-btn em-small"
                          disabled={busy}
                          autoFocus
                          onClick={() => ask(undefined)}
                        >
                          取消
                        </button>
                        {confirm.action === "remove" ? (
                          <button
                            className="em-btn em-small"
                            disabled={busy}
                            onClick={() => void remove(confirm.trip)}
                          >
                            确认删除
                          </button>
                        ) : (
                          <button
                            className="em-btn em-small em-primary"
                            onClick={() => onOpen(confirm.trip)}
                          >
                            确认继续
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className={styles.line}>
                      <small>
                        更新于{" "}
                        {new Date(trip.updatedAt).toLocaleString("zh-CN", {
                          month: "numeric",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                      <button
                        disabled={busy}
                        className="em-icon-btn"
                        aria-label={"删除行程 " + trip.name}
                        onClick={() => ask({ trip, action: "remove" })}
                      >
                        <Trash2 />
                      </button>
                      <button
                        className="em-btn em-soft em-small"
                        disabled={busy}
                        onClick={() =>
                          dirty ? ask({ trip, action: "open" }) : onOpen(trip)
                        }
                      >
                        继续编辑
                        <ArrowRight />
                      </button>
                    </div>
                  )}
                </section>
              );
            })}
          </>
        )}
        <footer>
          仅保存在此浏览器、本站点的当前工作区，最多 {tripLimit}{" "}
          条。清理站点数据或更换工作区后将无法访问。
        </footer>
      </div>
    </Dialog>
  );
}
