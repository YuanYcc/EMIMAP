"use client";
import { CaptureButton } from "@/components/library/capture";
import { useAppUI } from "@/components/providers/app-providers";

import { Dialog } from "@/components/ui/dialog";
import { requestData, describeFailure, downloadText } from "@/lib/client/api";
import "./hub.css";
import "./bookmarks.css";
import dynamic from "next/dynamic";
import type { Preview } from "@/lib/hub/bookmarks";
import React, { useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  BookMarked,
  List,
  LayoutGrid,
  Globe2,
  X,
  Loader2,
  Download,
  Edit3,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import {
  SITE_CATEGORIES,
  SITE_CATEGORY_LABELS,
  type HubListResponse,
  type HubSiteItem,
  type SiteCategory,
} from "@omnikit/shared";
import { CustomSiteModal } from "./custom-site-modal";
import {
  resolveSiteBrandAppearance,
  DirectoryBrandArt,
} from "@/components/ui/site-brand-mark";

const BookmarkReview = dynamic(() =>
  import("./bookmark-review").then((m) => m.BookmarkReview),
);
const pageSize = 24;

export function HubWorkspace({
  initialData,
  offline = false,
}: {
  offline?: boolean;
  initialData: HubListResponse;
}) {
  const { ready } = useAppUI();
  const [sites, setSites] = useState<HubSiteItem[]>(initialData.items);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<SiteCategory | "all">(
    "all",
  );
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [officialOnly, setOfficialOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSite, setEditingSite] = useState<HubSiteItem | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 计算实时统计与分类计数
  const stats = useMemo(() => {
    const countsByCat: Record<string, number> = { all: sites.length };
    for (const cat of SITE_CATEGORIES) {
      countsByCat[cat] = 0;
    }
    let favCount = 0;
    let customCount = 0;
    for (const s of sites) {
      countsByCat[s.category] = (countsByCat[s.category] || 0) + 1;
      if (s.isFavorite) favCount += 1;
      if (!s.isBuiltin) customCount += 1;
    }
    return { countsByCat, favCount, customCount, total: sites.length };
  }, [sites]);

  // 客户端即时过滤 + 收藏优先排序
  const filteredSites = useMemo(() => {
    const keywords = searchQuery
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    return sites
      .filter((item) => {
        if (activeCategory !== "all" && item.category !== activeCategory) {
          return false;
        }
        if (favoritesOnly && !item.isFavorite) return false;
        if (officialOnly && !item.isOfficial) return false;
        if (keywords.length) {
          const hay = [
            item.name,
            item.domain,
            item.url,
            item.description,
            ...item.tags,
          ]
            .join(" ")
            .toLowerCase();
          if (!keywords.every((word) => hay.includes(word))) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        if (a.isBuiltin !== b.isBuiltin) return a.isBuiltin ? 1 : -1;
        return 0;
      });
  }, [sites, searchQuery, activeCategory, favoritesOnly, officialOnly]);

  const [error, setError] = useState("");
  const [mode, setMode] = useState<"list" | "grid">("grid");
  const [removing, setRemoving] = useState<HubSiteItem>();
  const [pending, setPending] = useState(new Set<string>());
  const [importing, setImporting] = useState<Preview>();
  const [current, go] = useState(0);
  const pages = Math.ceil(filteredSites.length / pageSize);
  const index = Math.max(0, Math.min(current, pages - 1));
  const shown = filteredSites.slice(index * pageSize, (index + 1) * pageSize);
  function pageButtons(position: "top" | "bottom") {
    if (pages <= 1) return null;
    function jump(n: number) {
      go(n);
      if (position === "bottom")
        document.getElementById("hub-page-top")?.focus();
    }
    return (
      <nav
        className="hub-pages"
        id={"hub-page-" + position}
        aria-label={"网址翻页 · " + (position === "top" ? "上方" : "下方")}
        tabIndex={-1}
      >
        <span role="status">
          {index + 1} / {pages} 页 · 共 {filteredSites.length} 项
        </span>
        <button
          className="em-btn em-small"
          disabled={!index}
          onClick={() => jump(index - 1)}
        >
          上一页
        </button>
        <button
          className="em-btn em-small"
          disabled={index + 1 >= pages}
          onClick={() => jump(index + 1)}
        >
          下一页
        </button>
      </nav>
    );
  }
  const [busy, setBusy] = useState(false);
  React.useEffect(() => {
    try {
      if (localStorage.getItem("emimap.hub.mode") === "list") setMode("list");
    } catch {}
  }, []);
  function view(next: "list" | "grid") {
    setMode(next);
    try {
      localStorage.setItem("emimap.hub.mode", next);
    } catch {}
  }
  function clearFilters() {
    go(0);
    setSearchQuery("");
    setOfficialOnly(false);
    setFavoritesOnly(false);
    setActiveCategory("all");
  }
  function message(text = "") {
    setBannerNotice(text);
    setError("");
  }

  const handleToggleFavorite = async (site: HubSiteItem) => {
    if (pending.has(site.id)) return;
    message();
    const next = !site.isFavorite;
    const update = (flag: boolean) =>
      setSites((prev) =>
        prev.map((row) =>
          row.id === site.id ? { ...row, isFavorite: flag } : row,
        ),
      );
    setPending((ids) => new Set([...ids, site.id]));
    update(next);
    try {
      const saved = await requestData<HubSiteItem>(
        "/api/hub/sites/" + site.id,
        { method: "PATCH", body: { isFavorite: next } },
      );
      update(saved.isFavorite);
    } catch (e) {
      update(!next);
      setError("收藏变更没有保存。" + describeFailure(e));
    } finally {
      setPending((ids) => {
        const copy = new Set(ids);
        copy.delete(site.id);
        return copy;
      });
    }
  };
  async function remove() {
    if (!removing || removing.isBuiltin) return;
    setBusy(true);
    message();
    try {
      await requestData("/api/hub/sites/" + removing.id, { method: "DELETE" });
      setSites((old) => old.filter((row) => row.id !== removing.id));
      message("已移除「" + removing.name + "」");
    } catch (e) {
      setError(describeFailure(e));
    } finally {
      setBusy(false);
      setRemoving(undefined);
    }
  }
  const handleSavedSite = (saved: HubSiteItem, isEdit: boolean) => {
    setSites((prev) => {
      if (isEdit) {
        return prev.map((x) => (x.id === saved.id ? saved : x));
      }
      return [saved, ...prev];
    });
    clearFilters();
    message(
      isEdit
        ? `已更新自定义网址「${saved.name}」`
        : `已成功添加自定义网址「${saved.name}」`,
    );
  };

  async function handleExportJson() {
    setBusy(true);
    message();
    try {
      const archive = await requestData("/api/hub/export");
      downloadText(
        "EMIMAP-sites-" + new Date().toISOString().slice(0, 10) + ".json",
        JSON.stringify(archive, null, 2),
        "application/json",
      );
      message("备份已生成，包含自定义网址和已收藏的网址。");
    } catch (e) {
      setError(describeFailure(e));
    } finally {
      setBusy(false);
    }
  }
  async function handleExportHtml() {
    setBusy(true);
    message();
    try {
      const { browserBookmarks } = await import("@/lib/hub/bookmarks");
      const { items } = await requestData<HubListResponse>("/api/hub/sites");
      downloadText(
        "EMIMAP-bookmarks-" + new Date().toISOString().slice(0, 10) + ".html",
        browserBookmarks(items),
        "text/html",
      );
      message(
        "已生成浏览器书签，包含自定义网址与收藏的名称和链接。完整恢复请用 JSON 备份。",
      );
    } catch (e) {
      setError("未能导出浏览器书签。" + describeFailure(e));
    } finally {
      setBusy(false);
    }
  }
  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    message();
    try {
      const { FILE_LIMIT, parseBookmarks, BookmarkError } =
        await import("@/lib/hub/bookmarks");
      if (file.size > FILE_LIMIT) {
        setError("书签文件不能超过 4 MiB。");
        return;
      }
      try {
        const raw = new TextDecoder("utf-8", { fatal: true }).decode(
          await file.arrayBuffer(),
        );
        setImporting(parseBookmarks(raw));
      } catch (err) {
        setError(
          err instanceof BookmarkError
            ? err.message
            : "无法读取书签。请使用 UTF-8 编码的 JSON 备份或浏览器 HTML 书签。",
        );
      }
    } catch {
      setError("无法加载书签解析器，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }
  async function refresh(saved: string) {
    try {
      setSites((await requestData<HubListResponse>("/api/hub/sites")).items);
      clearFilters();
      message(saved);
    } catch {
      setError("备份已导入，暂未取得新列表。请稍后刷新。");
    }
  }

  return (
    <div className="workspace-frame hub">
      <div className="em-page-title">
        <div>
          <h1>常用网址导引</h1>
          <p>
            共 {sites.length} 个站点，已收藏 {stats.favCount} 个，自定义{" "}
            {stats.customCount} 个。
          </p>
        </div>
        <div className="em-actions">
          <input
            type="file"
            ref={fileInputRef}
            hidden
            accept="application/json,.json,text/html,.html,.htm"
            onChange={handleImportFile}
          />
          <button
            id="hub-import-btn"
            title="选择 JSON 备份或浏览器 HTML 书签，最大 4 MiB"
            className="em-btn"
            disabled={!ready || offline || busy || !!pending.size}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload />
            导入
          </button>
          <button
            id="hub-export-btn"
            className="em-btn"
            disabled={
              offline ||
              busy ||
              !!pending.size ||
              !(stats.favCount || stats.customCount)
            }
            title="备份自定义网址与收藏"
            onClick={handleExportJson}
          >
            <Download />
            备份 JSON
          </button>
          <button
            className="em-btn"
            id="hub-export-html"
            title="导出自定义网址与收藏的名称和链接，供浏览器导入"
            disabled={
              offline ||
              busy ||
              !!pending.size ||
              !(stats.favCount || stats.customCount)
            }
            onClick={handleExportHtml}
          >
            <BookMarked />
            导出 HTML
          </button>
          <button
            className="em-btn em-primary"
            id="hub-add-site-btn"
            disabled={offline || busy}
            onClick={() => {
              setEditingSite(null);
              setModalOpen(true);
            }}
          >
            <Plus />
            添加网址
          </button>
        </div>
      </div>
      {offline && (
        <p className="em-alert" role="alert">
          数据库暂时不可用，当前只显示随包目录，恢复后请刷新页面。
        </p>
      )}
      {(error || bannerNotice) && (
        <div
          id="hub-banner-notice"
          role={error ? "alert" : "status"}
          className={error ? "em-alert" : "em-info"}
        >
          {!error && <CheckCircle2 size={16} />}
          {error || bannerNotice}
          <button aria-label="关闭提示" onClick={() => message()}>
            <X size={14} />
          </button>
        </div>
      )}
      <section className="em-panel hub-search" aria-label="检索和筛选">
        <div className="hub-row">
          <label className="hub-searchbox">
            <Search size={18} />
            <input
              type="search"
              autoComplete="off"
              id="hub-search-input"
              disabled={!ready}
              aria-busy={!ready}
              aria-label="搜索网址"
              placeholder="搜索网站、域名或标签"
              value={searchQuery}
              onChange={(e) => {
                go(0);
                setSearchQuery(e.target.value);
              }}
            />
          </label>
          <div className="em-actions">
            <button
              className="em-btn"
              id="hub-filter-favorites"
              aria-pressed={favoritesOnly}
              onClick={() => {
                go(0);
                setFavoritesOnly((v) => !v);
              }}
            >
              <Star />
              收藏
            </button>
            <button
              className="em-btn"
              id="hub-filter-official"
              aria-pressed={officialOnly}
              onClick={() => {
                go(0);
                setOfficialOnly((v) => !v);
              }}
            >
              <ShieldCheck />
              官方
            </button>
            <div className="em-segments" aria-label="视图">
              <button
                aria-pressed={mode === "grid"}
                onClick={() => view("grid")}
                aria-label="卡片视图"
              >
                <LayoutGrid size={16} />
              </button>
              <button
                aria-pressed={mode === "list"}
                onClick={() => view("list")}
                aria-label="列表视图"
              >
                <List size={16} />
              </button>
            </div>
          </div>
        </div>
        <div className="directory-filters">
          {(["all", ...SITE_CATEGORIES] as const).map((cat) => (
            <button
              id={"hub-cat-" + cat}
              type="button"
              key={cat}
              title={cat === "all" ? "全部站点" : SITE_CATEGORY_LABELS[cat]}
              aria-pressed={activeCategory === cat}
              onClick={() => {
                go(0);
                setActiveCategory(cat);
              }}
            >
              {shortCategories[cat]} <span>{stats.countsByCat[cat] ?? 0}</span>
            </button>
          ))}
        </div>
      </section>
      {(searchQuery ||
        activeCategory !== "all" ||
        officialOnly ||
        favoritesOnly) && (
        <div className="em-section-title">
          <span className="em-note" role="status">
            找到 {filteredSites.length} 个站点
          </span>
          <button className="em-link" onClick={clearFilters}>
            清除筛选
          </button>
        </div>
      )}
      {!filteredSites.length && (
        <div className="em-panel em-empty">
          <Globe2 />
          <h2>没有匹配的网址</h2>
          <p>请检查拼写，或放宽分类和来源条件。</p>
          <button className="em-btn" onClick={clearFilters}>
            返回全部站点
          </button>
        </div>
      )}
      {pageButtons("top")}
      <div id="hub-sites-grid" data-view={mode}>
        {shown.map((site) => {
          const brand = resolveSiteBrandAppearance({
            slug: site.slug,
            domain: site.domain,
            name: site.name,
          });
          const lock = offline || busy || pending.has(site.id);
          return (
            <article
              className="directory-card"
              data-site-slug={site.slug}
              data-custom={!site.isBuiltin}
              key={site.id}
              style={
                { "--directory-accent": brand.accentHex } as React.CSSProperties
              }
            >
              <div className="hub-heading">
                {brand.spec ? (
                  <DirectoryBrandArt brand={brand} />
                ) : (
                  <Globe2 className="generic-site" size={28} />
                )}
                <div>
                  <h2>
                    <a
                      href={site.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {site.name}
                    </a>
                  </h2>
                  <p>{site.domain}</p>
                </div>
              </div>
              <div className="hub-card-actions">
                <CaptureButton
                  icon
                  label={"将网址存入资料库 " + site.name}
                  draft={{
                    title: site.name,
                    source: {
                      kind: "resource",
                      name: site.name,
                      url: site.url,
                      publisher: site.domain,
                      summary: site.description,
                      basis:
                        site.verifiedNote ??
                        (site.isBuiltin ? "内置网址" : "自定义网址"),
                    },
                  }}
                />
                {!site.isBuiltin && (
                  <>
                    <button
                      disabled={lock}
                      className="em-icon-btn"
                      aria-label={"编辑 " + site.name}
                      title="编辑"
                      onClick={() => {
                        setEditingSite(site);
                        setModalOpen(true);
                      }}
                    >
                      <Edit3 />
                    </button>
                    <button
                      disabled={lock}
                      className="em-icon-btn"
                      aria-label={"删除 " + site.name}
                      title="删除"
                      onClick={() => setRemoving(site)}
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
                <button
                  disabled={lock}
                  className="em-icon-btn"
                  aria-label={
                    (site.isFavorite ? "取消收藏 " : "收藏 ") + site.name
                  }
                  title={site.isFavorite ? "取消收藏" : "收藏置顶"}
                  aria-pressed={site.isFavorite}
                  onClick={() => handleToggleFavorite(site)}
                >
                  <Star fill={site.isFavorite ? "currentColor" : "none"} />
                </button>
              </div>
              <p className="hub-summary">{site.description}</p>
              <div className="hub-tags">
                <button
                  className="em-tag"
                  title={SITE_CATEGORY_LABELS[site.category]}
                  onClick={() => {
                    go(0);
                    setActiveCategory(site.category);
                  }}
                >
                  {shortCategories[site.category]}
                </button>
                {site.isOfficial ? (
                  <span
                    className="em-tag good"
                    title={site.verifiedNote || "官方站点"}
                  >
                    <ShieldCheck size={12} />
                    官方
                  </span>
                ) : !site.isBuiltin ? (
                  <span className="em-tag">自定义</span>
                ) : null}
                {site.url.startsWith("http:") && (
                  <span className="em-tag warn">HTTP</span>
                )}
                {site.tags.slice(0, 2).map((tag, i) => (
                  <button
                    className="hub-tag"
                    key={i}
                    onClick={() => {
                      go(0);
                      setSearchQuery(tag);
                    }}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
              <a
                className="em-link hub-visit"
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={"访问 " + site.name}
              >
                访问
                <ArrowUpRight size={14} />
              </a>
            </article>
          );
        })}
      </div>
      {pageButtons("bottom")}
      <CustomSiteModal
        open={modalOpen}
        editingSite={editingSite}
        onClose={() => setModalOpen(false)}
        onSaved={handleSavedSite}
      />
      {importing && (
        <BookmarkReview
          preview={importing}
          existing={sites.map((s) => s.url)}
          close={() => setImporting(undefined)}
          refresh={refresh}
        />
      )}
      {removing && (
        <Dialog
          titleId="hub-confirm-title"
          id="hub-confirm"
          className="em-form-dialog"
          onClose={() => {
            if (!busy) setRemoving(undefined);
          }}
        >
          <h2 id="hub-confirm-title">删除自定义网址</h2>
          <p className="em-note">
            将从工作区删除「{removing.name}」及其收藏记录。
          </p>
          <div className="em-actions">
            <button
              className="em-btn"
              disabled={busy}
              data-initial-focus
              onClick={() => setRemoving(undefined)}
            >
              取消
            </button>
            <button
              className="em-btn em-danger"
              disabled={busy}
              onClick={remove}
            >
              {busy && <Loader2 className="animate-spin" />}
              确认删除
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
const shortCategories: Record<SiteCategory | "all", string> = {
  all: "全部",
  gaming: "游戏发行",
  dev: "开发社区",
  ai: "AI 平台",
  platform_docs: "技术文档",
  hardware_net: "硬件与网络",
  custom: "自定义",
};
