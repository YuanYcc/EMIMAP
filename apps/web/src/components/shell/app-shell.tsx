"use client";
import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { CompanionHint } from "@/components/console/orbit-local";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  Download,
  Menu,
  Moon,
  Search,
  Settings2,
  Sun,
  ChevronRight,
} from "lucide-react";
import { visibleModules } from "@omnikit/shared";
import { versionLabel } from "@/lib/version";
import { CollapsibleSidebar } from "./collapsible-sidebar";
import { useAppUI } from "@/components/providers/app-providers";

const CommandPalette = dynamic(() =>
  import("./command-palette").then((m) => m.CommandPalette),
);
const AISettingsDrawer = dynamic(() =>
  import("./ai-settings-drawer").then((m) => m.AISettingsDrawer),
);

const accountNames: Record<string, string> = {
  "/login": "账号登录",
  "/admin": "管理员面板",
  "/downloads": "客户端下载",
};
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    theme,
    ready,
    toggleTheme,
    commandOpen,
    setCommandOpen,
    aiDrawerOpen,
    setAiDrawerOpen,
    platform,
  } = useAppUI();
  // 首次使用时再加载设置。之后保留挂载，让抽屉自身处理关闭、焦点恢复和请求取消。
  const [loadedSettings, loadSettings] = useState(false);
  useEffect(() => {
    if (aiDrawerOpen) loadSettings(true);
  }, [aiDrawerOpen]);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [pinned, setPinned] = useState(false);
  const close = useCallback(() => setMobileMenu(false), []);
  const current =
    visibleModules(platform).find((m) => m.href === pathname)?.name ||
    accountNames[pathname];
  const map = pathname === "/map";
  return (
    <div
      className={"application" + (map ? " is-map" : "")}
      style={{ "--rail": (pinned ? 260 : 60) + "px" } as React.CSSProperties}
      data-platform={platform}
      data-ready={ready}
    >
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <CollapsibleSidebar
        mobileOpen={mobileMenu}
        onCloseMobile={close}
        onPinnedChange={setPinned}
      />
      <header className="em-header">
        <div className="header-path">
          <button
            id="mobile-menu-trigger"
            disabled={!ready}
            className="em-icon-btn"
            onClick={() => setMobileMenu(true)}
            aria-label="打开主导航菜单"
          >
            <Menu />
          </button>
          {!pinned && (
            <Link href="/" className="wordmark">
              EMIMAP
            </Link>
          )}
          {!pinned && <ChevronRight size={14} aria-hidden="true" />}
          <span>{current ?? "工作台"}</span>
        </div>
        <nav className="header-ops" aria-label="快捷操作">
          <button
            id="header-search-trigger"
            disabled={!ready}
            aria-label="全局搜索工具、网站与资料 Ctrl K"
            aria-keyshortcuts="Control+k Meta+k"
            className="em-icon-btn"
            onClick={() => setCommandOpen(true)}
          >
            <Search />
            <span>搜索工具、网站与资料</span>
            <kbd>Ctrl K</kbd>
          </button>
          <button
            id="header-ai-trigger"
            disabled={!ready}
            aria-label="模型与应用设置"
            title="模型、搜索引擎和显示设置"
            className="em-icon-btn"
            onClick={() => setAiDrawerOpen(true)}
          >
            <Settings2 />
            <span>设置</span>
          </button>
          <button
            id="header-theme-toggle"
            disabled={!ready}
            className="em-icon-btn"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "切换为浅色主题" : "切换为深色主题"}
            title="切换主题"
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </button>
          <Link
            href="/downloads"
            id="header-download"
            aria-label="下载客户端"
            className="em-btn em-primary"
          >
            <Download />
            <span>下载</span>
          </Link>
        </nav>
      </header>
      {platform === "desktop" &&
        ready &&
        !aiDrawerOpen &&
        !commandOpen &&
        pathname !== "/console" && <CompanionHint />}
      <main id="main-content" tabIndex={-1}>
        {children}
      </main>
      {!map && (
        <footer className="em-footer">
          <span>
            EMIMAP <b>{versionLabel}</b>
          </span>
          <nav>
            <a
              href="https://github.com/YuanYcc/EMIMAP"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub
            </a>
            <Link href="/downloads">下载与许可</Link>
            {platform === "desktop" ? (
              <Link href="/console?tab=service">本机监控</Link>
            ) : (
              <Link href="/admin">管理登录</Link>
            )}
          </nav>
        </footer>
      )}
      {commandOpen && <CommandPalette />}
      {(aiDrawerOpen || loadedSettings) && <AISettingsDrawer />}
    </div>
  );
}
