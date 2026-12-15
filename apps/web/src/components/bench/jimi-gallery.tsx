"use client";
import { useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Monitor,
  Maximize2,
  History,
  Gauge,
  Network,
  Sparkles,
  SquareTerminal,
  X,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";

const views = [
  [
    "device",
    Monitor,
    "设备概览",
    "启动即读基础配置。详细检测可补充显卡、驱动和磁盘信息。",
  ],
  [
    "performance",
    Gauge,
    "性能测试",
    "比较两次 CPU、内存与临时卷读写成绩。磁盘测试可以单独关闭。",
  ],
  [
    "ai",
    Sparkles,
    "个人 AI 解读",
    "逐项勾选允许发送的配置，直连本机模型或你自己的兼容接口。",
  ],
  [
    "network",
    Network,
    "网络与 DNS",
    "选择网卡，核对 DNS。修改前保存恢复快照，核验失败时只读。",
  ],
  [
    "dev",
    SquareTerminal,
    "开发助手",
    "检查工具路径，查看本地操作建议，按需通过 winget 安装软件。",
  ],
  [
    "history",
    History,
    "操作历史",
    "按结果筛选本机记录。导出的检测报告不包含网络诊断输出。",
  ],
] as const;
export function JimiGallery() {
  const [current, show] = useState(0);
  const [zoom, enlarge] = useState(false);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const [file, , title, description] = views[current] ?? views[0];
  function step(n: number) {
    return (current + n + views.length) % views.length;
  }
  function navigate(key: string, moveFocus = false) {
    const index =
      key === "Home"
        ? 0
        : key === "End"
          ? views.length - 1
          : ["ArrowLeft", "ArrowUp"].includes(key)
            ? step(-1)
            : ["ArrowRight", "ArrowDown"].includes(key)
              ? step(1)
              : null;
    if (index === null) return false;
    show(index);
    if (moveFocus) buttons.current[index]?.focus();
    return true;
  }
  const picture = (full = false) => (
    <img
      alt={"基米大师" + title + "运行截图，来自 Wine 兼容环境"}
      width={file === "ai" ? 768 : 1170}
      height={file === "ai" ? 673 : 768}
      src={"/jimi/jimi-" + file + ".png"}
      key={(full ? "full" : "small") + file}
      draggable={false}
    />
  );
  return (
    <section className="jimi-tour" aria-label="基米大师运行界面预览">
      <div
        className="jimi-selector"
        role="tablist"
        aria-orientation="vertical"
        aria-label="选择功能截图"
      >
        {views.map(([id, Icon, name, explain], index) => (
          <button
            key={id}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            role="tab"
            id={"jimi-tab-" + id}
            aria-selected={current === index}
            aria-controls="jimi-shot"
            aria-label={name}
            tabIndex={index === current ? 0 : -1}
            onClick={() => show(index)}
            onKeyDown={(event) => {
              if (navigate(event.key, true)) event.preventDefault();
            }}
          >
            <Icon />
            <span>
              <strong>{name}</strong>
              <small>{explain}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        className="jimi-shot"
        id="jimi-shot"
        aria-labelledby={"jimi-tab-" + file}
      >
        <div className="jimi-shot-bar">
          <span>
            运行截图 <i> / </i> {title}
          </span>
          <span className="jimi-pager">
            <button
              type="button"
              className="em-icon-btn"
              aria-label="上一张"
              onClick={() => show(step(-1))}
            >
              <ChevronLeft />
            </button>
            {current + 1} / {views.length}
            <button
              type="button"
              className="em-icon-btn"
              aria-label="下一张"
              onClick={() => show(step(1))}
            >
              <ChevronRight />
            </button>
            <button
              type="button"
              className="em-icon-btn"
              aria-label="放大截图"
              onClick={() => enlarge(true)}
            >
              <Maximize2 />
            </button>
          </span>
        </div>
        <button
          type="button"
          className="jimi-shot-open"
          tabIndex={-1}
          aria-label={"放大" + title}
          onClick={() => enlarge(true)}
        >
          {picture()}
        </button>
        <p className="jimi-caption" aria-live="polite">
          <span>{description} </span>Wine
          兼容环境运行截图，图中数据仅代表测试环境。
        </p>
      </div>
      {zoom && (
        <Dialog
          titleId="jimi-picture-label"
          id="jimi-picture"
          className="jimi-zoom"
          onClose={() => enlarge(false)}
        >
          <div
            onKeyDown={(e) => {
              if (navigate(e.key)) e.preventDefault();
            }}
          >
            <div className="jimi-shot-bar">
              <h2 id="jimi-picture-label" aria-live="polite">
                {title} · 运行截图
              </h2>
              <span className="jimi-pager">
                <button
                  type="button"
                  className="em-icon-btn"
                  aria-label="上一张"
                  onClick={() => show(step(-1))}
                >
                  <ChevronLeft />
                </button>
                {current + 1} / {views.length}
                <button
                  type="button"
                  className="em-icon-btn"
                  aria-label="下一张"
                  onClick={() => show(step(1))}
                >
                  <ChevronRight />
                </button>
                <button
                  type="button"
                  className="em-icon-btn"
                  data-initial-focus=""
                  onClick={() => enlarge(false)}
                  aria-label="关闭预览"
                >
                  <X />
                </button>
              </span>
            </div>
            {picture(true)}
            <p>Wine 兼容环境 · {description}</p>
          </div>
        </Dialog>
      )}
    </section>
  );
}
