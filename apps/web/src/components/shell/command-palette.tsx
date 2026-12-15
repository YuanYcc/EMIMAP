"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Download,
  Globe2,
  Search,
  Settings2,
  SquareArrowOutUpRight,
  X,
} from "lucide-react";
import { visibleModules } from "@omnikit/shared";
import { findRegions } from "@/lib/geo/regions";
import { BUILTIN_SITE_SEEDS } from "@/lib/db/seed-sites";
import { ModuleIcon } from "@/components/ui/module-icon";
import { Dialog } from "@/components/ui/dialog";
import { useAppUI } from "@/components/providers/app-providers";

export function CommandPalette() {
  const { commandOpen, setCommandOpen } = useAppUI();
  return commandOpen ? <Palette onClose={() => setCommandOpen(false)} /> : null;
}
function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { platform, setAiDrawerOpen } = useAppUI();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const kw = query.trim().toLowerCase();
  const actions = [
    ...findRegions(kw)
      .slice(0, 4)
      .map((r) => ({
        title: r.name,
        detail: "国家简报 · " + r.code,
        href: "/map?countries=" + r.code,
        icon: <Globe2 />,
      })),
    ...visibleModules(platform)
      .filter((m) =>
        (m.name + " " + m.englishTag + " " + m.summary)
          .toLowerCase()
          .includes(kw),
      )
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
    ].filter((m) => (m.title + m.detail).toLowerCase().includes(kw)),
    ...BUILTIN_SITE_SEEDS.filter((s) =>
      (s.name + " " + s.tags.join(" ") + " " + s.url)
        .toLowerCase()
        .includes(kw),
    )
      .slice(0, kw ? 8 : 4)
      .map((s) => ({
        title: s.name,
        detail: new URL(s.url).hostname,
        href: s.url,
        icon: <SquareArrowOutUpRight />,
      })),
    ...(kw
      ? [
          {
            title: "在地图搜索「" + query + "」",
            detail: "地图",
            href: "/map?q=" + encodeURIComponent(query),
            icon: <Search />,
          },
        ]
      : []),
  ];
  useEffect(() => {
    document
      .getElementById("action-" + index)
      ?.scrollIntoView({ block: "nearest" });
  }, [index]);
  function run(i: number) {
    const url = actions[i]?.href;
    if (!url) return;
    onClose();
    if (url === "#settings")
      return requestAnimationFrame(() => setAiDrawerOpen(true));
    if (url.startsWith("https:"))
      window.open(url, "_blank", "noopener,noreferrer");
    else router.push(url);
  }
  return (
    <Dialog
      id="command-palette-modal"
      titleId="cmd-title"
      className="em-command glass"
      onClose={onClose}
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
          aria-label="搜索工具、网站或国家"
          placeholder="搜索工具、网站或国家"
          aria-activedescendant={"action-" + index}
          maxLength={120}
          value={query}
          onChange={(e) => {
            setIndex(0);
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setIndex(
                (i) =>
                  (i + (e.key === "ArrowDown" ? 1 : -1) + actions.length) %
                  actions.length,
              );
            }
            if (e.key === "Enter") {
              e.preventDefault();
              run(index);
            }
          }}
        />
        <button className="em-icon-btn" onClick={onClose} aria-label="关闭搜索">
          <X />
        </button>
      </div>
      <div id="cmd-list" role="listbox" aria-label="搜索结果">
        {actions.map((a, i) => (
          <button
            key={a.href}
            role="option"
            id={"action-" + i}
            aria-selected={i === index}
            tabIndex={-1}
            onPointerMove={() => setIndex(i)}
            onClick={() => run(i)}
          >
            {a.icon}
            <span>{a.title}</span>
            <small>{a.detail}</small>
            {a.href.startsWith("https") && <ArrowUpRight />}
          </button>
        ))}
      </div>
      <div className="cmd-help">
        <span>↑ ↓ 选择</span>
        <span>Enter 打开</span>
        <span>Esc 关闭</span>
      </div>
    </Dialog>
  );
}
