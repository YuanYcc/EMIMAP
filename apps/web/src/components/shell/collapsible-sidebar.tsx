"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Command,
  Download,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  X,
} from "lucide-react";
import {
  MODULE_DOMAIN_LABELS,
  visibleModules,
  type ModuleDomainGroup,
} from "@omnikit/shared";
import { ModuleIcon } from "@/components/ui/module-icon";
import { Dialog } from "@/components/ui/dialog";
import { useAppUI } from "@/components/providers/app-providers";

const DOMAIN_ORDER: ModuleDomainGroup[] = [
  "workspace",
  "ai_explore",
  "hardware_cross",
];
const PIN_STORAGE_KEY = "omnikit.sidebar.pinned";

export function CollapsibleSidebar({
  mobileOpen,
  onCloseMobile,
  onPinnedChange,
}: {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onPinnedChange: (pinned: boolean) => void;
}) {
  const pathname = usePathname();
  const { platform, setCommandOpen, setAiDrawerOpen } = useAppUI();
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(PIN_STORAGE_KEY) === "true") {
        setPinned(true);
        onPinnedChange(true);
      }
    } catch {}
  }, [onPinnedChange]);
  useEffect(() => {
    onCloseMobile();
  }, [pathname, onCloseMobile]);
  const expanded = pinned || hover;
  function toggle() {
    setPinned(!pinned);
    onPinnedChange(!pinned);
    if (pinned) setHover(false);
    try {
      localStorage.setItem(PIN_STORAGE_KEY, String(!pinned));
    } catch {}
  }
  const nav = (mobile = false) => (
    <>
      <div className="rail-brand">
        <Link
          href="/"
          id={mobile ? "mobile-brand" : "sidebar-brand-link"}
          aria-label="EMIMAP 工作台"
          onClick={onCloseMobile}
        >
          <i aria-hidden="true" />
          <span>EMIMAP</span>
        </Link>
        {mobile ? (
          <button
            aria-label="关闭菜单"
            onClick={onCloseMobile}
            data-initial-focus
          >
            <X size={19} />
          </button>
        ) : (
          expanded && (
            <button
              id="sidebar-pin-toggle"
              onClick={toggle}
              title={pinned ? "开启自动回缩" : "固定展开导航栏"}
            >
              {pinned ? <PanelLeftClose /> : <PanelLeftOpen />}
            </button>
          )
        )}
      </div>
      <nav aria-label="工具导航">
        {DOMAIN_ORDER.map((group) => (
          <div className="rail-group" key={group}>
            <div className="rail-section">
              {(mobile || expanded) && MODULE_DOMAIN_LABELS[group]}
            </div>
            {visibleModules(platform)
              .filter((m) => m.group === group)
              .map((m) => (
                <Link
                  key={m.id}
                  aria-current={m.href === pathname ? "page" : undefined}
                  id={(mobile ? "mobile-nav-link-" : "nav-link-") + m.id}
                  className="rail-action"
                  aria-label={m.name}
                  onClick={() => {
                    if (mobile) onCloseMobile();
                  }}
                  href={m.href}
                >
                  <ModuleIcon name={m.iconName} className="rail-icon" />
                  <span>{m.name}</span>
                </Link>
              ))}
          </div>
        ))}
      </nav>
      <div className="rail-foot">
        {mobile ? (
          <Link
            href="/downloads"
            onClick={onCloseMobile}
            className="rail-action"
          >
            <Download className="rail-icon" />
            <span>下载客户端</span>
          </Link>
        ) : (
          <button
            className="rail-action"
            aria-label="全局搜索"
            onClick={() => setCommandOpen(true)}
          >
            <Command className="rail-icon" />
            <span>全局搜索</span>
          </button>
        )}
        <button
          id={mobile ? "mobile-settings-btn" : "sidebar-settings-btn"}
          className="rail-action"
          aria-label="模型与应用设置"
          onClick={() => {
            if (mobile) {
              onCloseMobile();
              requestAnimationFrame(() => setAiDrawerOpen(true));
            } else setAiDrawerOpen(true);
          }}
        >
          <Settings2 className="rail-icon" />
          <span>模型与应用设置</span>
        </button>
      </div>
    </>
  );
  return (
    <>
      <aside
        id="global-sidebar"
        className="em-rail"
        aria-label="主导航栏"
        data-expanded={expanded}
        data-pinned={pinned}
        style={{ width: expanded ? 260 : 60 }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={(e) => {
          if (e.target.matches(":focus-visible")) setHover(true);
        }}
        onBlur={(e) => {
          if (
            !e.currentTarget.contains(e.relatedTarget) &&
            !e.currentTarget.matches(":hover")
          )
            setHover(false);
        }}
      >
        {nav()}
      </aside>
      {mobileOpen && (
        <Dialog
          id="mobile-nav-drawer"
          titleId="nav-title"
          className="em-rail em-mobile-rail"
          onClose={onCloseMobile}
        >
          <strong id="nav-title" className="sr-only">
            主导航
          </strong>
          {nav(true)}
        </Dialog>
      )}
    </>
  );
}
