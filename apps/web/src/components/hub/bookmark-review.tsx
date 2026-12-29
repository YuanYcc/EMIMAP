"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Star } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { BATCH_LIMIT, selectionBody, type Preview } from "@/lib/hub/bookmarks";
import { describeFailure, requestData, RequestFailure } from "@/lib/client/api";

type Receipt = {
  importedCount: number;
  skippedCount: number;
  restoredFavorites?: number;
};
const size = 20;
export function BookmarkReview({
  preview,
  existing,
  close,
  refresh,
}: {
  preview: Preview;
  existing: string[];
  close: () => void;
  refresh: (message: string) => Promise<void>;
}) {
  const [remaining, keep] = useState(preview.rows);
  const [chosen, choose] = useState(
    () =>
      new Set(
        preview.format === "json" && remaining.length <= BATCH_LIMIT
          ? remaining.map((row) => row.url)
          : [],
      ),
  );
  const [batch, done] = useState("");
  const [search, filter] = useState("");
  const [current, go] = useState(0);
  const [favorite, star] = useState(false);
  const [busy, pending] = useState(false);
  const [error, fail] = useState("");
  const [cooldown, setCooldown] = useState<{
    until: number;
    seconds: number;
  } | null>(null);
  const waiting = (cooldown?.seconds ?? 0) > 0;
  useEffect(() => {
    if (!cooldown?.seconds) return;
    const timer = window.setTimeout(() => {
      const seconds = Math.ceil((cooldown.until - Date.now()) / 1000);
      setCooldown({ ...cooldown, seconds: Math.max(0, seconds) });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);
  const html = preview.format === "html";
  const known = new Set(existing);
  const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const filtered = words.length
    ? remaining.filter(({ url, site }) => {
        const text = [url, site?.name, site?.description, ...(site?.tags ?? [])]
          .join(" ")
          .toLowerCase();
        return words.every((word) => text.includes(word));
      })
    : remaining;
  const selected = useMemo(
    () => remaining.filter((row) => chosen.has(row.url)),
    [remaining, chosen],
  );
  const hidden =
    selected.length - filtered.filter((row) => chosen.has(row.url)).length;
  const countPages = Math.ceil(filtered.length / size);
  const count = Math.min(filtered.length, BATCH_LIMIT);
  const chunk = filtered.slice(current * size, (current + 1) * size);
  const multiple = preview.rows.length > BATCH_LIMIT;
  function toggle(url: string) {
    const next = new Set(chosen);
    if (next.has(url)) next.delete(url);
    else if (next.size < BATCH_LIMIT) next.add(url);
    choose(next);
  }
  async function confirm() {
    if (busy || waiting || !selected.length) return;
    pending(true);
    fail("");
    setCooldown(null);
    try {
      const res = await requestData<Receipt>("/api/hub/export", {
        body: selectionBody(selected, favorite),
      });
      const message =
        "新增 " +
        res.importedCount +
        " 个网址，跳过 " +
        res.skippedCount +
        " 个重复链接，恢复 " +
        (res.restoredFavorites || 0) +
        " 个收藏。";
      await refresh(message);
      if (!multiple || selected.length === remaining.length) {
        close();
        return;
      }
      done(message);
      keep(remaining.filter((row) => !chosen.has(row.url)));
      choose(new Set());
      filter("");
      go(0);
    } catch (e) {
      fail(describeFailure(e));
      if (e instanceof RequestFailure && e.retryAfterSeconds > 0) {
        const seconds = e.retryAfterSeconds;
        setCooldown({ seconds, until: Date.now() + seconds * 1000 });
      }
    } finally {
      pending(false);
    }
  }
  return (
    <Dialog
      titleId="hub-confirm-title"
      id="hub-confirm"
      className="em-form-dialog hub-review"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <h2 id="hub-confirm-title">{html ? "导入浏览器书签" : "导入网址备份"}</h2>
      <p className="em-note">
        识别 {preview.rows.length} 项，文件内重复 {preview.duplicates} 项，跳过{" "}
        {preview.skipped} 个无效或敏感链接。
        {html ? "文件夹转为标签，长名称会截短。" : "星标随选中项恢复。"}
        确认后只将勾选项存入当前服务器工作区，已有网址和收藏不会被覆盖。
      </p>
      {multiple && (
        <p className="em-note">
          每批最多 100 项，确认后可继续选择。还剩 {remaining.length} 项。
        </p>
      )}
      {batch && (
        <p role="status" className="em-info">
          上次{batch}
        </p>
      )}
      <fieldset disabled={busy}>
        <input
          className="em-control"
          type="search"
          aria-label="搜索待导入书签"
          placeholder="搜索网址、名称或文件夹"
          value={search}
          onChange={(e) => {
            filter(e.target.value);
            go(0);
          }}
        />
        <div className="hub-selection">
          <span role="status">
            已选 {chosen.size}
            {hidden > 0 ? "（筛选外 " + hidden + "）" : ""}
          </span>
          <button
            className="em-link"
            disabled={!count}
            onClick={() =>
              choose(new Set(filtered.slice(0, count).map((r) => r.url)))
            }
          >
            {filtered.length > count
              ? "只选前 " + count + " 项"
              : "只选匹配的 " + count + " 项"}
          </button>
          <button
            className="em-link"
            disabled={!chosen.size}
            onClick={() => choose(new Set())}
          >
            清空选择
          </button>
        </div>
        <div className="hub-preview" key={current + "-" + search}>
          {!chunk.length && <p className="em-note">未找到匹配书签</p>}
          {chunk.map((row) => (
            <label key={row.url}>
              <input
                type="checkbox"
                checked={chosen.has(row.url)}
                disabled={chosen.size >= BATCH_LIMIT && !chosen.has(row.url)}
                onChange={() => toggle(row.url)}
              />
              <span>
                <strong>
                  {row.favorite && <Star size={13} aria-label="已标星" />}
                  <bdi>{row.site?.name ?? "仅恢复已有收藏"}</bdi>
                  {known.has(row.url) && <em>已有</em>}
                </strong>
                <small dir="ltr">{row.url}</small>
                {!!row.site?.tags.length && (
                  <small>{row.site.tags.join(" · ")}</small>
                )}
                {!html && row.site && <small>{row.site.description}</small>}
              </span>
            </label>
          ))}
        </div>
        {countPages > 1 && (
          <div className="hub-selection">
            <button
              className="em-link"
              disabled={!current}
              onClick={() => go(current - 1)}
            >
              上一页
            </button>
            <span>
              {current + 1} / {countPages} 页
            </span>
            <button
              className="em-link"
              disabled={current + 1 === countPages}
              onClick={() => go(current + 1)}
            >
              下一页
            </button>
          </div>
        )}
        {html && (
          <label className="hub-also-star">
            <input
              type="checkbox"
              checked={favorite}
              onChange={(e) => star(e.target.checked)}
            />
            同时收藏所选书签
          </label>
        )}
      </fieldset>
      {cooldown?.seconds === 0 ? (
        <p className="em-info" role="status">
          等待结束，可再次点击「确认导入」。
        </p>
      ) : (
        error && (
          <p className="em-alert" role="alert">
            {error}
            {waiting && (
              <>
                。已保留选择，请在 <span role="timer">{cooldown?.seconds}</span>{" "}
                秒后手动确认。
              </>
            )}
          </p>
        )
      )}
      <div className="em-actions">
        <button
          className="em-btn"
          disabled={busy}
          data-initial-focus
          onClick={close}
        >
          {batch ? "完成" : "取消"}
        </button>
        <button
          className="em-btn em-primary"
          disabled={busy || waiting || !selected.length}
          onClick={confirm}
        >
          {busy && <Loader2 className="animate-spin" />}确认导入
        </button>
      </div>
    </Dialog>
  );
}
