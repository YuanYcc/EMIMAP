"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  dayKey,
  dueLabel,
  newTask,
  orderTasks,
  taskKey as key,
} from "@/lib/console/tasks";
import {
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  LibraryBig,
  CheckCircle2,
  Circle,
  CircleDot,
  Clipboard,
  Download,
  FileText,
  Folder,
  Pin,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import {
  taskSchema,
  taskStates,
  tasksSchema,
  workTypes,
  type Task,
} from "@/lib/console/model";
import { downloadText, dateUTC } from "@/lib/client/api";
import { calendarText } from "@/lib/client/calendar";

const columns = Object.keys(taskStates) as Array<Task["status"]>;
const icons = { todo: Circle, active: CircleDot, done: CheckCircle2 };
const types = Object.keys(workTypes) as Array<Task["type"]>;
const toLines = (rows: Task[]) =>
  columns
    .flatMap((state) => {
      const group = rows.filter((item) => item.status === state);
      return group.length
        ? [
            taskStates[state],
            ...group.map(
              (row) =>
                "- [" +
                row.project +
                "] " +
                row.title +
                " · " +
                workTypes[row.type] +
                " · 优先级 " +
                row.priority +
                (row.due ? " · 截止 " + row.due : "") +
                (row.note ? "\n  " + row.note : ""),
            ),
            "",
          ]
        : [];
    })
    .join("\n");

export function TaskBoard({
  target,
  canSend,
  onSend,
}: {
  target: number;
  canSend: boolean;
  onSend: (row: Task) => void;
}) {
  const [rows, setRows] = useState<Task[]>([]);
  const [current, setCurrent] = useState<Task>();
  const [project, setProject] = useState("");
  const [dueOnly, filterDue] = useState(false);
  const [today, setToday] = useState(() => dayKey());
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [corrupt, setCorrupt] = useState(false);
  const [ready, setReady] = useState(false);
  const [imported, setImported] = useState<Task[]>();
  const [summary, setSummary] = useState("");
  const [calendar, setCalendar] = useState<{ title: string; day: string }[]>();
  const [calendarError, setCalendarError] = useState("");
  const [copyHint, setCopyHint] = useState("复制");
  const editing = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const last = useRef<string | null>(null);
  useEffect(() => {
    function read() {
      try {
        last.current = localStorage.getItem(key);
        const saved = tasksSchema.safeParse(JSON.parse(last.current ?? "[]"));
        if (!saved.success) throw new Error();
        setRows(saved.data);
        setCorrupt(false);
        setError("");
      } catch {
        setCorrupt(true);
        setError(
          "本地任务记录无法读取，未覆盖原始数据。可导出原记录后检查存储权限和格式。",
        );
      } finally {
        setReady(true);
      }
    }
    read();
    function other(e: StorageEvent) {
      if (e.key === key || !e.key) read();
    }
    window.addEventListener("storage", other);
    const updateDay = () => {
      if (!document.hidden) setToday(dayKey());
    };
    const timer = window.setInterval(updateDay, 60000);
    document.addEventListener("visibilitychange", updateDay);
    return () => {
      window.removeEventListener("storage", other);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", updateDay);
    };
  }, []);
  useEffect(() => {
    if (!ready || corrupt) return;
    const hash = window.location.hash;
    const sourceId = /^#source=([a-f0-9]{32})$/.exec(hash)?.[1];
    const taskId = /^#task=([a-f0-9]{32})$/.exec(hash)?.[1];
    if (!sourceId && !taskId) return;
    let cancel = false;
    function done() {
      window.history.replaceState(
        null,
        "",
        location.pathname + location.search,
      );
    }
    if (taskId) {
      const row = rows.find((r) => r.id === taskId);
      if (row) {
        editing.current = true;
        setCurrent(row);
      } else setError("找不到这项本机任务。");
      done();
      return;
    }
    if (sourceId) {
      void import("@/lib/library/storage")
        .then((m) => m.readEntry(sourceId))
        .then((row) => {
          if (
            cancel ||
            hash !== window.location.hash ||
            document.querySelector("dialog[open]")
          )
            return;
          done();
          if (!row) {
            setError("此设备上没有找到来源资料，请先恢复资料备份。");
            return;
          }
          editing.current = false;
          setCurrent({
            ...newTask(row.project),
            sourceId,
            title: row.title.slice(0, 140),
            type: row.source.kind === "benchmark" ? "test" : "review",
          });
        })
        .catch(() => {
          if (!cancel) setError("读取来源资料失败，请检查本机存储权限。");
        });
    }
    return () => {
      cancel = true;
    };
  }, [ready, corrupt, rows, target]);
  function store(next: Task[]) {
    if (!ready || corrupt) return false;
    const parsed = tasksSchema.safeParse(next);
    if (!parsed.success) {
      setError("最多保存 250 条不重复任务。请检查必填信息。");
      return false;
    }
    try {
      if (localStorage.getItem(key) !== last.current) {
        setError("另一标签页已更新任务，请刷新后重试。");
        return false;
      }
      const data = JSON.stringify(parsed.data);
      localStorage.setItem(key, data);
      last.current = data;
    } catch {
      setError("本机存储空间或权限不足，未保存修改。");
      return false;
    }
    setRows(parsed.data);
    setError("");
    return true;
  }
  function change(item: Task, patch: Partial<Task>) {
    store(
      rows.map((r) =>
        r.id === item.id
          ? { ...r, ...patch, updatedAt: new Date().toISOString() }
          : r,
      ),
    );
  }
  function create(status: Task["status"] = "todo") {
    editing.current = false;
    setCurrent(newTask(project, status));
  }
  const projects = useMemo(
    () =>
      [...new Set(rows.map((r) => r.project))].sort((a, b) =>
        a.localeCompare(b, "zh"),
      ),
    [rows],
  );
  const matching = useMemo(
    () =>
      rows
        .filter(
          (r) =>
            (!project || r.project === project) &&
            [r.project, r.title, r.note, workTypes[r.type]]
              .join(" ")
              .toLowerCase()
              .includes(query.toLowerCase().trim()),
        )
        .sort(orderTasks),
    [rows, query, project],
  );
  const due = matching.filter(
    (r) => r.status !== "done" && r.due && r.due <= today,
  );
  const shown = dueOnly ? due : matching;
  const upcoming = shown.flatMap((row) =>
    row.due && row.status !== "done"
      ? [{ title: row.title, day: row.due }]
      : [],
  );
  const done = shown.filter((r) => r.status === "done").length;
  const locked = !ready || corrupt;
  async function loadFile(file?: File) {
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error();
      const list = tasksSchema.parse(JSON.parse(await file.text()));
      setImported(list.filter((row) => !rows.some((r) => r.id === row.id)));
      setError("");
    } catch {
      setError("请选择从任务看板导出的 JSON 文件，最多 250 条、2 MiB。");
    }
  }
  return (
    <>
      <div className="task-tools">
        <label>
          <Folder size={16} />
          <select
            aria-label="项目筛选"
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">所有项目</option>
            {projects.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="task-search">
          <Search size={16} />
          <input
            type="search"
            placeholder="筛选任务或备注"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="搜索任务"
          />
        </label>
        <div className="em-actions">
          <input
            ref={fileInput}
            type="file"
            hidden
            accept=".json"
            onChange={(e) => {
              void loadFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            className="em-icon-btn"
            disabled={locked}
            title="导入本地任务"
            aria-label="导入本地任务"
            onClick={() => fileInput.current?.click()}
          >
            <Upload />
          </button>
          <button
            className="em-icon-btn"
            disabled={!rows.length && !corrupt}
            title="备份全部任务"
            aria-label="备份全部任务"
            onClick={() =>
              downloadText(
                "EMIMAP-tasks.json",
                corrupt ? last.current || "" : JSON.stringify(rows, null, 2),
                "application/json",
              )
            }
          >
            <Download />
          </button>
          <button
            className="em-btn"
            disabled={!shown.length}
            onClick={() => {
              setCopyHint("复制");
              setSummary(toLines(shown));
            }}
          >
            <FileText />
            交接摘要
          </button>
          <button
            className="em-btn em-primary"
            disabled={locked}
            onClick={() => create()}
            id="new-task"
          >
            <Plus />
            新建任务
          </button>
        </div>
      </div>
      {error && (
        <p className="em-alert" role="alert">
          {error}
        </p>
      )}
      <div className="board-progress">
        <span>
          {done} / {shown.length} 已完成
        </span>
        <progress value={done} max={shown.length || 1} />
        {(due.length > 0 || dueOnly) && (
          <button
            className="em-link"
            aria-pressed={dueOnly}
            onClick={() => filterDue(!dueOnly)}
          >
            <CalendarDays size={14} />
            {dueOnly ? "全部日期" : "到期 " + due.length}
          </button>
        )}
        {upcoming.length > 0 && (
          <button
            className="em-link"
            disabled={locked}
            onClick={() => {
              setCalendarError("");
              setCalendar(upcoming.sort((a, b) => a.day.localeCompare(b.day)));
            }}
          >
            <CalendarPlus size={14} />
            导出日历
          </button>
        )}
        <span>仅存此设备</span>
      </div>
      <div className="task-columns">
        {columns.map((state) => {
          const list = shown.filter((item) => item.status === state);
          const Icon = icons[state];
          return (
            <section
              key={state}
              data-column={state}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const item = shown.find(
                  (r) =>
                    r.id ===
                    e.dataTransfer.getData("application/x-emimap-task"),
                );
                if (item && item.status !== state)
                  change(item, { status: state });
              }}
            >
              <div className="em-section-title">
                <h2>
                  <Icon />
                  {taskStates[state]}
                  <small>{list.length}</small>
                </h2>
                <button
                  className="em-icon-btn"
                  disabled={locked}
                  onClick={() => create(state)}
                  aria-label={"添加" + taskStates[state] + "任务"}
                >
                  <Plus />
                </button>
              </div>
              {list.map((item) => (
                <article
                  key={item.id}
                  className="task-card em-panel"
                  draggable={!locked}
                  onDragStart={(e) =>
                    e.dataTransfer.setData("application/x-emimap-task", item.id)
                  }
                >
                  <div className="task-meta">
                    <span className="em-tag blue">{item.project}</span>
                    <span>{workTypes[item.type]}</span>
                    <button
                      className="em-icon-btn"
                      aria-label={"置顶 " + item.title}
                      aria-pressed={item.pinned}
                      onClick={() => change(item, { pinned: !item.pinned })}
                    >
                      <Pin size={15} />
                    </button>
                  </div>
                  <button
                    className="task-title"
                    onClick={() => {
                      editing.current = true;
                      setCurrent(item);
                    }}
                  >
                    {item.title}
                  </button>
                  {!!item.note && <p>{item.note}</p>}
                  {(item.due || item.sourceId) && (
                    <div className="task-links">
                      {item.due && (
                        <span
                          className={
                            "em-tag" +
                            (item.status !== "done" && item.due <= today
                              ? " warn"
                              : "")
                          }
                        >
                          <CalendarDays size={13} />
                          {dueLabel(item, today)}
                        </span>
                      )}
                      {item.sourceId && (
                        <Link
                          href={"/library#" + item.sourceId}
                          prefetch={false}
                          className="em-link"
                        >
                          <LibraryBig size={14} />
                          来源资料
                        </Link>
                      )}
                    </div>
                  )}
                  <div className="task-foot">
                    <span
                      title={dateUTC(item.updatedAt)}
                      data-priority={item.priority}
                    >
                      优先级 {item.priority}
                    </span>
                    <select
                      aria-label={"任务状态 " + item.title}
                      value={item.status}
                      onChange={(e) =>
                        change(item, {
                          status: e.target.value as Task["status"],
                        })
                      }
                    >
                      {columns.map((col) => (
                        <option key={col} value={col}>
                          {taskStates[col]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {canSend && state !== "done" && (
                    <button className="em-link" onClick={() => onSend(item)}>
                      预约 OrbitRun 队列 <ArrowRight size={13} />
                    </button>
                  )}
                </article>
              ))}
              {!list.length && (
                <button
                  className="task-empty"
                  disabled={locked}
                  onClick={() => create(state)}
                >
                  <Plus size={19} />
                  {query ? "没有匹配任务" : "添加任务"}
                </button>
              )}
            </section>
          );
        })}
      </div>
      <p className="em-note">
        任务和备注保存在本机浏览器。点击标题编辑，可拖动任务或使用状态菜单。交接摘要仅包含当前筛选结果。
      </p>
      {current && (
        <TaskEditor
          item={current}
          projects={projects}
          exists={rows.some((item) => item.id === current.id)}
          close={() => setCurrent(undefined)}
          error={error}
          save={(item) => {
            const old = rows.find((r) => r.id === current.id);
            if (
              editing.current &&
              JSON.stringify(old) !== JSON.stringify(current)
            ) {
              setError("任务已在别处更新，请重新打开。");
              return;
            }
            const rest = rows.filter((r) => r.id !== current.id);
            if (store(item ? [item, ...rest] : rest)) {
              setCurrent(undefined);
              setQuery("");
              filterDue(false);
              if (project !== item?.project) setProject("");
            }
          }}
        />
      )}
      {imported && (
        <Dialog
          id="task-import"
          titleId="task-import-name"
          className="em-form-dialog"
          onClose={() => setImported(undefined)}
        >
          <h2 id="task-import-name">合并任务备份</h2>
          <p className="em-note">
            将新增 {imported.length} 个任务。相同编号保留当前版本。
          </p>
          {error && (
            <p role="alert" className="em-alert">
              {error}
            </p>
          )}
          <div className="em-actions">
            <button className="em-btn" onClick={() => setImported(undefined)}>
              取消
            </button>
            <button
              className="em-btn em-primary"
              disabled={!imported.length}
              onClick={() => {
                const rest = imported.filter(
                  (r) => !rows.some((t) => t.id === r.id),
                );
                if (store([...rows, ...rest])) setImported(undefined);
              }}
            >
              合并
            </button>
          </div>
        </Dialog>
      )}
      {calendar && (
        <Dialog
          id="task-calendar"
          titleId="task-calendar-name"
          className="em-form-dialog"
          onClose={() => setCalendar(undefined)}
        >
          <h2 id="task-calendar-name">导出 {calendar.length} 项截止日</h2>
          <p className="em-note">
            当前筛选中的未完成任务，仅包含标题和截止日期。导入日历后显示为全天事件，不占用忙闲时间。
          </p>
          <ul
            className="task-calendar-list"
            aria-label="将导出的任务"
            tabIndex={0}
          >
            {calendar.map(({ title, day }, i) => (
              <li key={i}>
                <time dateTime={day}>{day}</time>
                <span>{title}</span>
              </li>
            ))}
          </ul>
          <p className="em-note">
            文件按上方预览生成，不连接日历账户。重复导入可能产生重复事件。
          </p>
          {calendarError && (
            <p role="alert" className="em-alert">
              {calendarError}
            </p>
          )}
          <div className="em-actions">
            <button
              className="em-btn"
              data-initial-focus
              onClick={() => setCalendar(undefined)}
            >
              关闭
            </button>
            <button
              className="em-btn em-primary"
              onClick={() => {
                try {
                  downloadText(
                    "EMIMAP-tasks.ics",
                    calendarText(calendar),
                    "text/calendar",
                  );
                  setCalendarError("");
                } catch {
                  setCalendarError(
                    "无法生成日历文件，请检查标题、日期和下载权限。",
                  );
                }
              }}
            >
              <Download />
              下载 ICS
            </button>
          </div>
        </Dialog>
      )}
      {summary && (
        <Dialog
          id="task-summary"
          titleId="task-summary-name"
          className="em-form-dialog"
          onClose={() => setSummary("")}
        >
          <h2 id="task-summary-name">交接摘要</h2>
          <textarea
            aria-label="交接文本"
            className="em-control"
            readOnly
            rows={13}
            value={summary}
          />
          <div className="em-actions">
            <button className="em-btn" onClick={() => setSummary("")}>
              关闭
            </button>
            <button
              className="em-btn"
              onClick={() => downloadText("EMIMAP-handoff.txt", summary)}
            >
              <Download />
              下载
            </button>
            <button
              className="em-btn em-primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(summary);
                  setCopyHint("已复制");
                } catch {
                  setCopyHint("请手动复制");
                }
              }}
            >
              <Clipboard />
              {copyHint}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
function TaskEditor({
  item,
  exists,
  projects,
  close,
  save,
  error,
}: {
  item: Task;
  exists: boolean;
  projects: string[];
  close: () => void;
  save: (row?: Task) => void;
  error: string;
}) {
  const [draft, set] = useState(item);
  const [message, warn] = useState("");
  const [deleting, confirm] = useState(false);
  return (
    <Dialog
      id="task-box"
      titleId="task-heading"
      className="em-form-dialog"
      onClose={close}
    >
      <form
        className="ops-form"
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = taskSchema.safeParse({
            ...draft,
            updatedAt: new Date().toISOString(),
          });
          if (parsed.success) save(parsed.data);
          else
            warn(
              "请填写任务名称，并使用简短的项目名称，不包含网址或文件路径。",
            );
        }}
      >
        <div className="em-section-title">
          <h2 id="task-heading">{exists ? "编辑任务" : "新建任务"}</h2>
          <button
            type="button"
            aria-label="关闭"
            className="em-icon-btn"
            onClick={close}
          >
            <X />
          </button>
        </div>
        <label className="em-label">
          项目
          <input
            data-initial-focus
            className="em-control"
            required
            maxLength={60}
            list="project-options"
            value={draft.project}
            onChange={(e) => set({ ...draft, project: e.target.value })}
          />
        </label>
        <datalist id="project-options">
          {projects.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <label className="em-label">
          任务名称
          <input
            className="em-control"
            required
            maxLength={140}
            value={draft.title}
            onChange={(e) => set({ ...draft, title: e.target.value })}
          />
        </label>
        <div className="ops-fields">
          <label className="em-label">
            类型
            <select
              className="em-control"
              value={draft.type}
              onChange={(e) =>
                set({ ...draft, type: e.target.value as Task["type"] })
              }
            >
              {types.map((t) => (
                <option key={t} value={t}>
                  {workTypes[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="em-label">
            优先级
            <select
              className="em-control"
              value={draft.priority}
              onChange={(e) =>
                set({ ...draft, priority: Number(e.target.value) })
              }
            >
              {[5, 4, 3, 2, 1].map((i) => (
                <option key={i} value={i}>
                  {i === 5 ? "5 · 最高" : i === 1 ? "1 · 最低" : i}
                </option>
              ))}
            </select>
          </label>
          <label className="em-label">
            状态
            <select
              className="em-control"
              value={draft.status}
              onChange={(e) =>
                set({ ...draft, status: e.target.value as Task["status"] })
              }
            >
              {columns.map((col) => (
                <option key={col} value={col}>
                  {taskStates[col]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="em-label">
          截止日期（可选）
          <input
            type="date"
            className="em-control"
            value={draft.due ?? ""}
            onChange={(e) =>
              set({ ...draft, due: e.target.value || undefined })
            }
          />
        </label>
        {draft.sourceId && (
          <div className="task-links">
            <span className="em-note">
              关联本机资料，预约不会发送资料或备注。
            </span>
            <button
              type="button"
              className="em-link"
              onClick={() => set({ ...draft, sourceId: undefined })}
            >
              取消关联
            </button>
          </div>
        )}
        <label className="em-label">
          备注
          <textarea
            className="em-control"
            rows={4}
            maxLength={1800}
            value={draft.note}
            onChange={(e) => set({ ...draft, note: e.target.value })}
            placeholder="下一步、进度或待确认事项"
          />
        </label>
        {(message || error) && (
          <p className="em-alert" role="alert">
            {message || error}
          </p>
        )}
        {deleting ? (
          <div className="em-actions">
            <span>删除此任务？</span>
            <button
              className="em-btn"
              type="button"
              onClick={() => confirm(false)}
            >
              返回
            </button>
            <button
              className="em-btn em-danger"
              type="button"
              onClick={() => save()}
            >
              确认删除
            </button>
          </div>
        ) : (
          <div className="em-actions">
            {exists && (
              <button
                className="em-icon-btn"
                type="button"
                style={{ marginRight: "auto" }}
                aria-label="删除任务"
                onClick={() => confirm(true)}
              >
                <Trash2 />
              </button>
            )}
            <button className="em-btn" type="button" onClick={close}>
              取消
            </button>
            <button className="em-btn em-primary">保存任务</button>
          </div>
        )}
      </form>
    </Dialog>
  );
}
