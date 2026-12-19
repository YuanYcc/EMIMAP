"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpRight,
  BookOpenText,
  ChartNoAxesCombined,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  Globe2,
  LibraryBig,
  MapPin,
  NotebookPen,
  Pencil,
  Pin,
  Plus,
  Route,
  Search,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { dateUTC, downloadText } from "@/lib/client/api";
import { nativeName } from "@/lib/bench/native";
import {
  archiveText,
  failureMessage,
  itemId,
  kindNames,
  MAX_BYTES,
  parseLibraryFile,
  planImport,
  type Entry,
  type Source,
} from "@/lib/library/model";
import { asMarkdown, filterLibrary } from "@/lib/library/report";
import { deleteEntry, mergeEntries, putEntry } from "@/lib/library/storage";
import { useLibrary } from "@/lib/library/use-library";
import { useCapture } from "./capture";
import { EntrySource } from "./source";
import "./library.css";

const icons: Record<Source["kind"], LucideIcon> = {
  place: MapPin,
  route: Route,
  note: NotebookPen,
  brief: Globe2,
  article: BookOpenText,
  resource: ExternalLink,
  benchmark: ChartNoAxesCombined,
  native: ChartNoAxesCombined,
};

function EmptyLibrary({ create }: { create: () => void }) {
  return (
    <section className="em-panel library-start">
      <div className="library-start-copy">
        <span className="library-emblem">
          <LibraryBig />
        </span>
        <h2>把一个项目的资料放在一起</h2>
        <p>
          从工具里的「存入资料库」开始。用同一个项目名称归档，随时回到地图，或把要核对的内容转成任务。
        </p>
        <button className="em-btn em-soft" onClick={create}>
          <NotebookPen />
          写下第一条笔记
        </button>
      </div>
      <div className="library-ideas">
        {(
          [
            [Route, "规划行程", "在地图上选点测距，保存后可继续编辑。", "/map"],
            [
              Globe2,
              "跟踪国家简报",
              "保存不同时点的选读，查看哪些报道有变化。",
              "/map?panel=news",
            ],
            [
              Search,
              "收集资源",
              "记录网址、版本和许可，保留原始出处。",
              "/discover",
            ],
          ] as const
        ).map(([Icon, title, description, href]) => {
          return (
            <Link key={href} href={href} prefetch={false}>
              <Icon />
              <span>
                <strong>{title}</strong>
                <small>{description}</small>
              </span>
              <ChevronRight />
            </Link>
          );
        })}
      </div>
    </section>
  );
}

const PAGE_SIZE = 24;
export function Library() {
  const { rows, ready, error: readError, refresh } = useLibrary();
  const open = useCapture();
  const [selected, setSelected] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [project, setProject] = useState("");
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const [onlyPins, filterPins] = useState(false);
  const [info, notify] = useState("");
  const [error, warn] = useState("");
  const [preview, show] = useState<ReturnType<typeof planImport>>();
  const [deleting, remove] = useState<Entry>();
  const [busy, working] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const detail = useRef<HTMLElement>(null);
  const search = useDeferredValue(query);
  const projects = useMemo(() => {
    const projects = new Map<string, number>();
    for (const row of rows)
      projects.set(row.project, (projects.get(row.project) ?? 0) + 1);
    return [...projects.entries()].sort(([a], [b]) => a.localeCompare(b, "zh"));
  }, [rows]);
  const visible = useMemo(
    () =>
      filterLibrary(
        rows.filter(
          (row) =>
            (!project || project === row.project) &&
            (!kind || kind === row.source.kind) &&
            (!onlyPins || row.pinned),
        ),
        search,
      ),
    [rows, project, kind, onlyPins, search],
  );
  const position = selected
    ? visible.findIndex((item) => item.id === selected)
    : -1;
  const picked = visible[position];
  const pages = Math.ceil(visible.length / PAGE_SIZE);
  const page = picked
    ? Math.floor(position / PAGE_SIZE)
    : Math.max(0, Math.min(pageIndex, pages - 1));
  const group = visible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const active = picked ?? group[0];
  const missing = ready && selected && !rows.some((r) => r.id === selected);

  function resetFilters() {
    setPageIndex(0);
    setProject("");
    setKind("");
    setQuery("");
    filterPins(false);
  }
  useEffect(() => {
    const readHash = () => {
      const raw = location.hash.slice(1);
      setSelected(itemId.safeParse(raw).success ? raw : "");
      if (raw) resetFilters();
    };
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);
  function select(id: string, targetPage = 0) {
    const hash = id ? "#" + id : "";
    if (location.hash !== hash)
      window.history.replaceState(
        null,
        "",
        location.pathname + location.search + hash,
      );
    setSelected(id);
    setPageIndex(targetPage);
    notify("");
    warn("");
    if (id)
      requestAnimationFrame(() => {
        detail.current?.focus({ preventScroll: true });
        if (detail.current) detail.current.scrollTop = 0;
        if (window.matchMedia("(max-width: 800px)").matches)
          detail.current?.scrollIntoView({ block: "start" });
      });
  }
  function create() {
    open({ title: "", source: { kind: "note" }, project });
  }
  function exportView() {
    if (!visible.length) return;
    downloadText(
      "EMIMAP-library-" + new Date().toISOString().slice(0, 10) + ".md",
      asMarkdown(visible),
      "text/markdown",
    );
  }
  async function previewFile(input?: File) {
    if (!input || busy) return;
    warn("");
    notify("");
    working(true);
    try {
      if (input.size > MAX_BYTES) {
        warn("请选择不超过 8 MiB 的资料备份。");
        return;
      }
      const parsed = parseLibraryFile(await input.text());
      if (Array.isArray(parsed)) show(planImport(rows, parsed));
      else
        open({
          source: parsed,
          title:
            nativeName(parsed.sample) +
            " · " +
            dateUTC(new Date(parsed.sample.at).toISOString()),
          project: project || "设备测试",
        });
    } catch (e) {
      warn(failureMessage(e));
    } finally {
      working(false);
    }
  }
  async function confirmAction() {
    if (busy) return;
    working(true);
    warn("");
    try {
      if (deleting) {
        await deleteEntry(deleting);
        if (rows.filter((r) => r.project === project).length === 1)
          setProject("");
        remove(undefined);
        select("");
        notify("已移除资料，看板中的任务已保留。");
      } else if (preview) {
        const count = await mergeEntries(preview.additions);
        show(undefined);
        resetFilters();
        select("");
        notify(
          "已合并 " +
            count +
            " 条资料。" +
            (count !== preview.additions.length
              ? "并发新增的重复资料已跳过。"
              : ""),
        );
      }
    } catch (e) {
      warn(failureMessage(e));
    } finally {
      working(false);
    }
  }
  async function togglePin(item: Entry) {
    if (busy) return;
    working(true);
    warn("");
    try {
      await putEntry(
        { ...item, pinned: !item.pinned, updatedAt: new Date().toISOString() },
        item,
      );
    } catch (e) {
      warn(failureMessage(e));
    } finally {
      working(false);
    }
  }
  function cancel() {
    if (!busy) {
      remove(undefined);
      show(undefined);
      warn("");
    }
  }
  const locked = !ready || !!readError || busy;
  const blocked = !!(deleting || preview);
  const actions = (row: Entry) => (
    <>
      <button
        className="em-icon-btn"
        aria-label={row.pinned ? "取消置顶资料" : "置顶资料"}
        title={row.pinned ? "取消置顶资料" : "置顶资料"}
        aria-pressed={row.pinned}
        disabled={locked}
        onClick={() => void togglePin(row)}
      >
        <Pin />
      </button>
      <button
        className="em-icon-btn"
        aria-label="编辑资料"
        title="编辑资料"
        disabled={locked}
        onClick={() => open(row, row)}
      >
        <Pencil />
      </button>
      <button
        className="em-icon-btn"
        aria-label="导出单条 Markdown"
        title="导出单条 Markdown"
        onClick={() =>
          downloadText(
            "EMIMAP-" + row.id.slice(0, 8) + ".md",
            asMarkdown([row]),
            "text/markdown",
          )
        }
      >
        <Download />
      </button>
      <button
        className="em-icon-btn"
        aria-label="移除资料"
        title="移除资料"
        disabled={locked}
        onClick={() => {
          warn("");
          remove(row);
        }}
      >
        <Trash2 />
      </button>
    </>
  );
  return (
    <div className="workspace-frame library">
      <header className="em-page-title">
        <div>
          <h1>项目资料库</h1>
          <p>
            仅存此设备 ·{" "}
            {ready
              ? rows.length + " 条资料，" + projects.length + " 个项目"
              : "正在读取本机资料"}
          </p>
        </div>
        <div className="em-actions">
          <input
            hidden
            type="file"
            id="library-import"
            accept=".json,application/json"
            ref={file}
            onChange={(e) => {
              void previewFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            className="em-btn"
            disabled={locked}
            title="导入资料备份或 Android、基米大师的原生读数 JSON"
            onClick={() => file.current?.click()}
          >
            <Upload />
            导入
          </button>
          <button
            className="em-btn"
            disabled={!rows.length || !!readError}
            onClick={() =>
              downloadText(
                "EMIMAP-library.json",
                archiveText(rows),
                "application/json",
              )
            }
          >
            <ArrowDownToLine />
            备份全部
          </button>
          <button
            className="em-btn em-primary"
            disabled={locked}
            onClick={create}
          >
            <Plus />
            新建笔记
          </button>
        </div>
      </header>
      {readError && (
        <div role="alert" className="em-alert">
          {readError}{" "}
          <button className="em-link" onClick={refresh}>
            重新读取
          </button>
        </div>
      )}
      {error && !blocked && (
        <p role="alert" className="em-alert">
          {error}
        </p>
      )}
      {missing && (
        <p className="em-info" role="status">
          此设备未找到所选资料。它可能已移除，或仍需导入备份。{" "}
          <button className="em-link" onClick={() => select("")}>
            知道了
          </button>
        </p>
      )}
      {info && (
        <p role="status" className="em-info">
          {info}
        </p>
      )}
      {!ready && !readError && (
        <p role="status" className="em-note">
          正在打开资料库…
        </p>
      )}
      {ready && !rows.length && !readError && <EmptyLibrary create={create} />}
      {ready && rows.length > 0 && (
        <>
          <div className="library-filters">
            <label className="library-search">
              <Search size={17} />
              <input
                type="search"
                aria-label="搜索资料"
                value={query}
                maxLength={140}
                onChange={(e) => {
                  setQuery(e.target.value);
                  select("");
                }}
                placeholder="搜索资料、原文、标签和备注"
              />
            </label>
            <select
              className="em-control"
              aria-label="按项目筛选"
              value={project}
              onChange={(e) => {
                setProject(e.target.value);
                select("");
              }}
            >
              <option value="">全部项目</option>
              {projects.map(([name, count]) => (
                <option value={name} key={name}>
                  {name} · {count}
                </option>
              ))}
            </select>
            <select
              className="em-control"
              aria-label="按资料类型筛选"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value);
                select("");
              }}
            >
              <option value="">全部类型</option>
              {Object.entries(kindNames).map(([name, label]) => (
                <option key={name} value={name}>
                  {label}
                </option>
              ))}
            </select>
            <button
              className="em-btn"
              aria-pressed={onlyPins}
              onClick={() => {
                filterPins(!onlyPins);
                select("");
              }}
            >
              <Pin />
              置顶
            </button>
          </div>
          <section className="em-panel library-browser" data-open={!!picked}>
            <div className="library-list">
              <div className="library-list-header">
                <span role="status">{visible.length} 条资料</span>
                <button
                  className="em-link"
                  disabled={!visible.length || search !== query}
                  onClick={exportView}
                  title="按当前项目和筛选导出 Markdown"
                >
                  <FileText size={14} />
                  导出筛选结果
                </button>
              </div>
              <nav aria-label="资料列表" key={page}>
                {group.map((item) => {
                  const Glyph = icons[item.source.kind];
                  return (
                    <button
                      key={item.id}
                      data-entry={item.id}
                      aria-current={item.id === active?.id ? "true" : undefined}
                      onClick={() => select(item.id)}
                    >
                      <div className="library-meta">
                        <Glyph size={15} />
                        {kindNames[item.source.kind]}
                        {item.pinned && <Pin size={12} />}
                        <time
                          dateTime={item.updatedAt}
                          title={dateUTC(item.updatedAt)}
                        >
                          {dateUTC(item.updatedAt, true).slice(0, 11)}
                        </time>
                      </div>
                      <strong dir="auto">{item.title}</strong>
                      <small>
                        <Folder size={13} />
                        {item.project}
                      </small>
                    </button>
                  );
                })}
              </nav>
              {pages > 1 && (
                <div className="library-pages">
                  <button
                    className="em-icon-btn"
                    aria-label="上一页资料"
                    disabled={page === 0}
                    onClick={() => select("", page - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  <select
                    value={page}
                    aria-label="选择资料页"
                    onChange={(e) => select("", Number(e.target.value))}
                  >
                    {Array.from({ length: pages }, (_, i) => (
                      <option key={i} value={i}>
                        第 {i + 1} / {pages} 页
                      </option>
                    ))}
                  </select>
                  <button
                    className="em-icon-btn"
                    aria-label="下一页资料"
                    disabled={page + 1 >= pages}
                    onClick={() => select("", page + 1)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              )}
            </div>
            {active ? (
              <article
                className="library-detail"
                key={active.id}
                ref={detail}
                tabIndex={-1}
              >
                <header className="library-detail-head">
                  <button
                    className="em-link library-back"
                    onClick={() => {
                      select("", page);
                      requestAnimationFrame(() =>
                        document
                          .querySelector<HTMLElement>(
                            '[data-entry="' + active.id + '"]',
                          )
                          ?.focus(),
                      );
                    }}
                  >
                    <ArrowLeft size={16} />
                    返回列表
                  </button>
                  <span className="em-tag blue">
                    {kindNames[active.source.kind]}
                  </span>
                  <div className="em-actions">{actions(active)}</div>
                </header>
                <h2 dir="auto">{active.title}</h2>
                <div className="library-meta">
                  <FolderOpen size={15} />
                  <span>{active.project}</span>
                  <span>更新于 {dateUTC(active.updatedAt)}</span>
                </div>
                {active.tags.length > 0 && (
                  <div className="library-tags">
                    {active.tags.map((tag) => (
                      <button
                        className="em-tag"
                        key={tag}
                        onClick={() => {
                          setQuery(tag);
                          select("");
                        }}
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}
                <div className="library-bridge">
                  <Link
                    className="em-btn em-soft"
                    href={"/console#source=" + active.id}
                    prefetch={false}
                  >
                    <ClipboardList />
                    转为任务 <ArrowUpRight />
                  </Link>
                </div>
                {active.note && (
                  <div className="library-note" dir="auto">
                    {active.note}
                  </div>
                )}
                <EntrySource entry={active} items={rows} />
              </article>
            ) : (
              <div className="library-no-results">
                <Search size={28} />
                <h2>没有匹配的资料</h2>
                <button
                  className="em-link"
                  onClick={() => {
                    resetFilters();
                    select("");
                  }}
                >
                  清除筛选
                </button>
              </div>
            )}
          </section>
        </>
      )}
      <p className="em-note library-privacy">
        「导入」支持资料备份、Android 和基米大师的读数
        JSON。原生测试请存入同一项目后比较。
        <br />
        备份包含资料原文、坐标、标签和备注，不包含模型设置或看板任务。清除站点数据、换设备前请导出
        JSON。分享前请检查内容。
      </p>
      {blocked && (
        <Dialog
          id="library-confirm"
          titleId="library-confirm-title"
          className="em-form-dialog"
          onClose={cancel}
        >
          <div className="em-section-title">
            <h2 id="library-confirm-title">
              {deleting ? "移除这条资料？" : "合并资料备份"}
            </h2>
            <button
              className="em-icon-btn"
              aria-label="关闭"
              onClick={cancel}
              disabled={busy}
            >
              <X />
            </button>
          </div>
          {deleting && (
            <p className="em-note">
              「{deleting.title}
              」将从本机资料库移除。已有任务会保留，原始收藏和历史不受影响。
            </p>
          )}
          {preview && (
            <>
              <p className="em-note">
                将新增 {preview.additions.length} 条，跳过 {preview.skipped}{" "}
                条。同一编号或同项目内的重复来源保留本机版本。仅导入信任的文件。
              </p>
              <ul className="library-preview">
                {preview.additions.slice(0, 6).map((row) => (
                  <li key={row.id}>
                    {row.project} · {row.title}
                  </li>
                ))}
                {preview.additions.length > 6 && (
                  <li>另有 {preview.additions.length - 6} 条</li>
                )}
              </ul>
            </>
          )}
          {error && (
            <p className="em-alert" role="alert">
              {error}
            </p>
          )}
          <div className="em-actions">
            <button
              className="em-btn"
              data-initial-focus
              disabled={busy}
              onClick={cancel}
            >
              取消
            </button>
            <button
              disabled={locked || preview?.additions.length === 0}
              className={"em-btn " + (deleting ? "em-danger" : "em-primary")}
              onClick={() => void confirmAction()}
            >
              {deleting ? (
                <>
                  <Trash2 />
                  确认移除
                </>
              ) : (
                <>
                  <Check />
                  确认合并
                </>
              )}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
