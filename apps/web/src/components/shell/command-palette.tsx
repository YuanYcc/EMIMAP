"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  CheckSquare2,
  Download,
  Globe2,
  LibraryBig,
  Orbit,
  Route,
  Search,
  Settings2,
  SquareArrowOutUpRight,
  Star,
  X,
} from "lucide-react";
import { visibleModules, type HubListResponse } from "@omnikit/shared";
import { findRegions } from "@/lib/geo/regions";
import { BUILTIN_SITE_SEEDS } from "@/lib/db/seed-sites";
import { recentLibrary, type Recent } from "@/lib/library/database";
import { orderTasks, readTasks, taskLink } from "@/lib/console/tasks";
import { taskStates } from "@/lib/console/model";
import { requestData } from "@/lib/client/api";
import { ModuleIcon } from "@/components/ui/module-icon";
import { Dialog } from "@/components/ui/dialog";
import { useAppUI } from "@/components/providers/app-providers";

type Action = {
  title: string;
  detail: string;
  href: string;
  icon: ReactNode;
  external?: boolean;
};
type Shortcut = {
  name: string;
  url: string;
  tags: string[];
  isFavorite?: boolean;
  isBuiltin?: boolean;
};
function siteAction(s: Shortcut): Action[] {
  try {
    const url = new URL(s.url);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password)
      return [];
    return [
      {
        title: s.name,
        detail:
          (s.isFavorite
            ? "收藏 · "
            : s.isBuiltin === false
              ? "自定义 · "
              : "") + url.hostname,
        href: url.href,
        icon: s.isFavorite ? <Star /> : <SquareArrowOutUpRight />,
        external: true,
      },
    ];
  } catch {
    return [];
  }
}
const normalize = (v: string) => v.normalize("NFKC").toLowerCase();

export function CommandPalette() {
  const router = useRouter();
  const { platform, setAiDrawerOpen, setCommandOpen } = useAppUI();
  const [query, setQuery] = useState("");
  const [selected, select] = useState("");
  const [sites, setSites] = useState<Shortcut[]>(BUILTIN_SITE_SEEDS);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [tasks] = useState(() => readTasks().sort(orderTasks));
  const [localPending, pending] = useState(true);

  // 仅在打开时读一次工作区。检索词、本机标题、任务和备注不放入 API 请求。
  useEffect(() => {
    const ctrl = new AbortController();
    void requestData<HubListResponse>("/api/hub/sites", {
      signal: ctrl.signal,
      timeout: 6000,
    })
      .then(({ items }) => {
        if (!ctrl.signal.aborted && items.length) setSites(items);
      })
      .catch(() => {
        /* 保留内置入口 */
      });
    void recentLibrary(500)
      .then((items) => {
        if (!ctrl.signal.aborted) setRecent(items);
      })
      .catch(() => {
        /* 站点存储不可用 */
      })
      .finally(() => {
        if (!ctrl.signal.aborted) pending(false);
      });
    return () => ctrl.abort();
  }, []);
  const kw = normalize(query.trim());
  const words = kw.split(/\s+/);
  const matches = (...parts: string[]) => {
    const text = normalize(parts.join(" "));
    return words.every((word) => text.includes(word));
  };
  const actions: Action[] = [
    ...findRegions(kw)
      .slice(0, 4)
      .map((r) => ({
        title: r.name,
        detail: "国家简报 · " + r.code,
        href: "/map?countries=" + r.code,
        icon: <Globe2 />,
      })),
    ...(kw &&
    matches("新建行程 行程规划 优化行程 测距 行程时间轴 route itinerary")
      ? [
          {
            title: "新建行程",
            detail: "测距 · 优化顺序 · 行程时间轴",
            href: "/map?panel=route",
            icon: <Route />,
          },
        ]
      : []),
    ...[
      {
        title: "本机行程",
        detail: "我的行程 · 保存的路线与时间轴 · trips",
        href: "/map?panel=route#trips",
        icon: <Route />,
      },
      {
        title: "OrbitRun 额度",
        detail: "项目控制台 · 用量与重置时间 · quota",
        href: "/console?tab=orbit",
        icon: <Orbit />,
      },
    ].filter((m) => kw && matches(m.title, m.detail)),
    ...visibleModules(platform)
      .filter((m) => matches(m.name, m.englishTag, m.summary))
      .map((m) => ({
        title: m.name,
        detail: m.englishTag,
        href: m.href,
        icon: <ModuleIcon name={m.iconName} />,
      })),
    ...[
      {
        title: "下载客户端",
        detail: "Windows / Android",
        href: "/downloads",
        icon: <Download />,
      },
      {
        title: "模型与应用设置",
        detail: "AI · 搜索 API · 授权",
        href: "#settings",
        icon: <Settings2 />,
      },
    ].filter((m) => matches(m.title, m.detail)),
    ...(kw
      ? recent
          .filter((r) => matches(r.title, r.project))
          .slice(0, 5)
          .map((r) => ({
            title: r.title,
            detail: "资料 · " + r.project,
            href: "/library#" + r.id,
            icon: <LibraryBig />,
          }))
      : []),
    ...(kw
      ? tasks
          .filter((t) => matches(t.title, t.project, taskStates[t.status]))
          .slice(0, 5)
          .map((t) => ({
            title: t.title,
            detail: taskStates[t.status] + " · " + t.project,
            href: taskLink(t),
            icon: <CheckSquare2 />,
          }))
      : []),
    ...sites
      .filter((s) => matches(s.name, s.url, ...s.tags))
      .slice(0, kw ? 8 : 4)
      .flatMap(siteAction),
    ...(!kw || localPending
      ? []
      : [
          {
            title: "在地图搜索「" + query + "」",
            detail: "地图",
            href: "/map?q=" + encodeURIComponent(query),
            icon: <Search />,
          },
        ]),
  ];
  const index = Math.max(
    0,
    actions.findIndex((a) => a.href === selected),
  );
  useEffect(() => {
    document
      .getElementById("action-" + index)
      ?.scrollIntoView({ block: "nearest" });
  }, [index, kw]);

  function run(i: number) {
    const action = actions[i];
    if (!action) return;
    const url = action.href;
    setCommandOpen(false);
    if (url === "#settings")
      return requestAnimationFrame(() => setAiDrawerOpen(true));
    if (action.external)
      return void window.open(url, "_blank", "noopener,noreferrer");
    // Keep the current sample, manually reordered stops and timeline mounted.
    if (
      url === "/map?panel=route#trips" &&
      location.pathname === "/map" &&
      new URLSearchParams(location.search).get("public") !== "1"
    ) {
      requestAnimationFrame(() => {
        location.hash = "trips";
      });
      return;
    }
    if (url === "/console?tab=orbit" && location.pathname === "/console") {
      const tab = document.getElementById("console-orbit");
      if (tab) {
        requestAnimationFrame(() => {
          tab.click();
          tab.focus();
        });
        return;
      }
    }
    if (url.startsWith("/console#task=") && location.pathname === "/console") {
      // 当前控制台消费片段，不刷新整页或丢弃监控样本。
      location.replace(url.slice(url.indexOf("#")));
    } else if (
      url.startsWith("/library#") &&
      location.pathname === "/library"
    ) {
      location.hash = url.slice(url.indexOf("#"));
    } else router.push(url);
  }
  return (
    <Dialog
      id="command-palette-modal"
      titleId="cmd-title"
      className="em-command glass"
      onClose={() => setCommandOpen(false)}
    >
      <h2 className="sr-only" id="cmd-title">
        全局搜索
      </h2>
      <div className="cmd-input">
        <Search size={19} />
        <input
          data-initial-focus
          autoComplete="off"
          role="combobox"
          aria-expanded="true"
          aria-controls="cmd-list"
          aria-label="搜索工具、网站、国家、资料或任务"
          placeholder="搜索工具、网站、国家、资料或任务"
          aria-activedescendant={actions.length ? "action-" + index : undefined}
          maxLength={120}
          value={query}
          onChange={(e) => {
            select("");
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !actions.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              select(
                actions[
                  (index + (e.key === "ArrowDown" ? 1 : -1) + actions.length) %
                    actions.length
                ]!.href,
              );
            }
            if (e.key === "Enter") {
              e.preventDefault();
              run(index);
            }
          }}
        />
        <button
          className="em-icon-btn"
          onClick={() => setCommandOpen(false)}
          aria-label="关闭搜索"
        >
          <X />
        </button>
      </div>
      <div id="cmd-list" role="listbox" aria-label="搜索结果">
        {actions.map((a, i) => (
          <button
            key={a.href + ":" + i}
            role="option"
            id={"action-" + i}
            aria-selected={i === index}
            tabIndex={-1}
            onPointerMove={(e) => {
              if (e.pointerType === "mouse" && (e.movementX || e.movementY))
                select(a.href);
            }}
            onClick={() => run(i)}
          >
            {a.icon}
            <span>{a.title}</span>
            <small>{a.detail}</small>
            {a.external && <ArrowUpRight />}
          </button>
        ))}
      </div>
      {!actions.length && (
        <p className="em-note" role="status">
          正在查找本机资料…
        </p>
      )}
      <div className="cmd-help">
        <span>↑ ↓ 选择</span>
        <span>Enter 打开</span>
        <span>Esc 关闭</span>
      </div>
    </Dialog>
  );
}
