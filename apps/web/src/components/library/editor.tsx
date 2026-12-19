"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { FolderPlus, Pin, X } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { readTasks } from "@/lib/console/tasks";
import { nativeCaption, nativeRows } from "@/lib/bench/native";
import {
  entryKey,
  entrySchema,
  failureMessage,
  kindNames,
  projectName,
  randomId,
  type Capture,
  type Entry,
} from "@/lib/library/model";
import { putEntry } from "@/lib/library/storage";
import { useLibrary } from "@/lib/library/use-library";

export function EntryEditor({
  draft,
  previous,
  close,
  saved,
}: {
  draft: Capture;
  previous?: Entry;
  close: () => void;
  saved: (entry: Entry) => void;
}) {
  const { rows, ready, error } = useLibrary();
  const [title, setTitle] = useState(
    draft.title.replace(/\s+/g, " ").trim().slice(0, 180),
  );
  const [project, setProject] = useState(draft.project || "收件箱");
  const [note, setNote] = useState(draft.note ?? "");
  const [tags, setTags] = useState(previous?.tags.join("，") ?? "");
  const [pinned, pin] = useState(previous?.pinned ?? false);
  const [busy, setBusy] = useState(false);
  const [alert, warn] = useState("");
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    setNames(readTasks().map((t) => t.project));
  }, []);
  const projects = useMemo(
    () => [...new Set([...rows.map((r) => r.project), ...names, "收件箱"])],
    [rows, names],
  );
  const duplicate = useMemo(() => {
    if (draft.source.kind === "note") return;
    const key = entryKey({
      source: draft.source,
      id: previous?.id ?? "",
      project: project.trim(),
    });
    return rows.find((r) => r.id !== previous?.id && entryKey(r) === key);
  }, [project, rows, previous, draft]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !ready || error || duplicate) return;
    const now = new Date().toISOString();
    const parsed = entrySchema.safeParse({
      id: previous?.id ?? randomId(),
      revision: previous?.revision ?? randomId(),
      source: draft.source,
      title,
      project,
      note,
      pinned,
      tags: [
        ...new Set(
          tags
            .split(/[,，、]/)
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ],
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    });
    if (!parsed.success) {
      if (!projectName.safeParse(project).success)
        warn(
          "请用简短的项目名称，可使用中英文、数字、空格、点、括号、下划线和短横线。",
        );
      else if (parsed.error.issues.some((i) => i.path[0] === "source"))
        warn("原始资料格式有误或链接含凭据，未保存。请检查来源。");
      else warn("请检查资料标题和标签。最多 8 个标签，每个不超过 24 字。");
      return;
    }
    setBusy(true);
    try {
      saved(await putEntry(parsed.data, previous));
    } catch (e) {
      warn(failureMessage(e));
      setBusy(false);
    }
  }
  return (
    <Dialog
      id="library-editor"
      className="em-form-dialog"
      titleId="library-editor-title"
      onClose={() => !busy && close()}
    >
      <form className="library-editor-form" onSubmit={submit}>
        <div className="em-section-title">
          <h2 id="library-editor-title">
            <FolderPlus />
            {previous
              ? "编辑资料"
              : draft.source.kind === "note"
                ? "新建笔记"
                : "存入项目资料库"}
          </h2>
          <button
            className="em-icon-btn"
            disabled={busy}
            type="button"
            aria-label="关闭编辑器"
            onClick={close}
          >
            <X />
          </button>
        </div>
        <p className="em-note">
          {kindNames[draft.source.kind]} ·
          仅保存在此设备的当前站点。清除站点数据前请先备份。
        </p>
        {draft.source.kind === "native" && (
          <section className="library-native-preview" aria-label="原生读数预览">
            <strong>{nativeCaption(draft.source.sample)}</strong>
            {nativeRows(draft.source.sample).map((row) => (
              <span key={row.key}>
                {row.label} · {row.value}
              </span>
            ))}
            <p className="em-note">
              读数由文件提供，未经验证。保存后可在同项目中选取参照记录。此处不会提交到榜单。
            </p>
          </section>
        )}
        <label className="em-label">
          资料标题
          <input
            required
            data-initial-focus
            maxLength={180}
            value={title}
            className="em-control"
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="em-label">
          所属项目
          <input
            required
            list="library-projects"
            maxLength={60}
            value={project}
            className="em-control"
            onFocus={(e) => e.target.select()}
            placeholder="选择已有项目或输入新名称"
            onChange={(e) => setProject(e.target.value)}
          />
        </label>
        <datalist id="library-projects">
          {projects.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {projects.length > 1 && (
          <div className="library-suggestions">
            {projects.slice(0, 5).map((name) => (
              <button
                key={name}
                type="button"
                className="em-tag"
                aria-pressed={project === name}
                onClick={() => setProject(name)}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <label className="em-label">
          标签
          <input
            className="em-control"
            value={tags}
            maxLength={210}
            placeholder="用逗号分隔，最多 8 个"
            onChange={(e) => setTags(e.target.value)}
          />
        </label>
        <label className="em-label">
          {draft.source.kind === "note" ? "笔记内容" : "资料备注"}
          <textarea
            rows={draft.source.kind === "note" ? 6 : 3}
            maxLength={6000}
            className="em-control"
            placeholder="记录判断依据或下一步…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {duplicate && (
          <p className="em-info" role="status">
            这个项目已收录同一资料。可切换项目或{" "}
            <a
              className="em-link"
              href={"/library#" + duplicate.id}
              onClick={close}
            >
              查看已有资料
            </a>
            。
          </p>
        )}
        {(error || alert) && (
          <p className="em-alert" role="alert">
            {error || alert}
          </p>
        )}
        <div className="em-actions">
          <button
            type="button"
            className="em-btn"
            aria-pressed={pinned}
            onClick={() => pin(!pinned)}
          >
            <Pin />
            置顶
          </button>
          <button
            type="button"
            className="em-btn"
            disabled={busy}
            onClick={close}
          >
            取消
          </button>
          <button
            className="em-btn em-primary"
            disabled={busy || !ready || !!error || !!duplicate}
          >
            {busy ? "保存中…" : "保存资料"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
