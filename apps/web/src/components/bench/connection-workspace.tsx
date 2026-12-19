"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowUpRight,
  Cable,
  Check,
  ChevronRight,
  Download,
  FileUp,
  ArrowLeftRight,
  Monitor,
  RotateCcw,
  Smartphone,
  Sparkles,
  Usb,
  Wifi,
} from "lucide-react";
import { useAppUI } from "@/components/providers/app-providers";
import { isHandheld } from "@omnikit/shared";
import { downloadText } from "@/lib/client/api";
import {
  platforms,
  goals,
  issues,
  guide,
  type Platform,
  type Goal,
  type Issue,
} from "@/lib/bench/connection-guide";
import { InterpretDialog } from "./interpret-dialog";
import "./bench.css";
import "./connection.css";

type UsbPicker = {
  requestDevice(opts: {
    filters: {
      classCode: number;
      subclassCode?: number;
      protocolCode?: number;
    }[];
  }): Promise<{ productName?: string }>;
};
const getPicker = () => (navigator as Navigator & { usb?: UsbPicker }).usb;
const pictures = { files: FileUp, screen: Monitor, connect: Cable };
const Transfer = dynamic(
  () => import("../transfer/panel").then((m) => m.Transfer),
  {
    ssr: false,
    loading: () => (
      <p role="status" className="workspace-frame">
        正在打开设备直传…
      </p>
    ),
  },
);

export function ConnectionWorkspace({ pairing }: { pairing: boolean }) {
  const { platform } = useAppUI();
  const [invite, setInvite] = useState<string | null>(null);
  useEffect(() => {
    const openLink = () => {
      const hash = location.hash;
      if (hash !== "#direct" && !hash.startsWith("#pair=")) return;
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search,
      );
      // Never join a peer automatically. The fragment only fills the form.
      setInvite(
        (current) => current ?? (hash === "#direct" ? "" : hash.slice(6, 100)),
      );
    };
    openLink();
    window.addEventListener("hashchange", openLink);
    return () => window.removeEventListener("hashchange", openLink);
  }, []);
  const [system, setSystem] = useState<Platform>("android");
  const [goal, setGoal] = useState<Goal>("files");
  const [issue, setIssue] = useState<Issue>("start");
  const [done, mark] = useState<number[]>([]);
  const [hasUSB, enable] = useState(false);
  const [selected, select] = useState("");
  const [message, warn] = useState("");
  const [busy, wait] = useState(false);
  const [ai, show] = useState(false);
  useEffect(
    () => enable(platform === "web" && window.isSecureContext && !!getPicker()),
    [platform],
  );
  const { rows, refs, wireless } = guide(system, goal, issue);
  const title = platforms[system] + " · " + goals[goal];
  const mode = isHandheld(platform)
    ? "在电脑旁打开本页，按步骤对照检查。"
    : "按设备和连接目标排查，逐项核对后打勾。";
  function reset() {
    mark([]);
    select("");
    warn("");
  }
  async function pick() {
    const usb = getPicker();
    if (!usb || busy) return;
    wait(true);
    warn("");
    select("");
    try {
      const device = await usb.requestDevice({
        filters:
          system === "android"
            ? [
                { classCode: 6 },
                { classCode: 255, subclassCode: 66, protocolCode: 1 },
              ]
            : [{ classCode: 6 }],
      });
      select(device.productName?.slice(0, 100) || "所选 USB 设备");
    } catch (e) {
      warn(
        e instanceof DOMException && e.name === "NotFoundError"
          ? "未选择设备。系统驱动占用时，正常的设备也可能不在列表中。"
          : "浏览器未开放选择权限，仍可使用上方清单。",
      );
    } finally {
      wait(false);
    }
  }
  function download() {
    const text = [
      "EMIMAP · 玩机器",
      title,
      issues[issue],
      ...rows.map(
        ([name, desc], i) =>
          (done.includes(i) ? "[✓] " : "[ ] ") + name + "\n" + desc,
      ),
      ...refs.map(([name, url]) => name + "  " + url),
    ].join("\n\n");
    downloadText("EMIMAP-link.txt", text);
  }
  if (invite !== null)
    return (
      <Transfer
        initial={invite}
        enabled={pairing}
        onBack={() => setInvite(null)}
      />
    );
  return (
    <div className="workspace-frame link-guide">
      <div className="em-page-title">
        <div>
          <h1>玩机器</h1>
          <p>设备连接助手。{mode}</p>
        </div>
        <div className="em-actions">
          <button className="em-btn" onClick={download}>
            <Download />
            导出检查清单
          </button>
          {pairing && (
            <button className="em-btn em-primary" onClick={() => setInvite("")}>
              <ArrowLeftRight />
              设备直传
            </button>
          )}
        </div>
      </div>
      <div className="link-columns">
        <aside className="em-panel link-choices">
          <fieldset disabled={busy}>
            <legend>1 · 选择设备</legend>
            <div className="em-segments">
              {(Object.keys(platforms) as Platform[]).map((key) => (
                <button
                  key={key}
                  aria-pressed={system === key}
                  onClick={() => {
                    if (system !== key) {
                      setSystem(key);
                      reset();
                    }
                  }}
                >
                  {platforms[key]}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset disabled={busy}>
            <legend>2 · 你想做什么</legend>
            <div className="link-tasks">
              {(Object.keys(goals) as Goal[]).map((k) => {
                const Icon = pictures[k];
                return (
                  <button
                    key={k}
                    aria-pressed={goal === k}
                    onClick={() => {
                      if (goal !== k) {
                        setGoal(k);
                        reset();
                      }
                    }}
                  >
                    <Icon />
                    {goals[k]}
                    <ChevronRight />
                  </button>
                );
              })}
            </div>
          </fieldset>
          <label className="em-label">
            3 · 当前现象
            <select
              className="em-control"
              value={issue}
              disabled={busy}
              onChange={(e) => {
                setIssue(e.target.value as Issue);
                reset();
              }}
            >
              {(Object.keys(issues) as Issue[]).map((k) => (
                <option value={k} key={k}>
                  {issues[k]}
                </option>
              ))}
            </select>
          </label>
          <p className="em-note">
            清单按选择在本机生成。不会自动读取设备、安装驱动或传输文件。
          </p>
        </aside>
        <div className="link-results">
          <section className="em-panel link-steps">
            <div className="link-pair">
              <div aria-hidden="true">
                <Monitor />
                <span />
                {wireless ? <Wifi /> : <Cable />}
                <span />
                <Smartphone />
              </div>
              <div>
                <h2>{title}</h2>
                <p>
                  {issues[issue]} · {wireless ? "无线连接" : "USB 连接"}
                </p>
              </div>
            </div>
            <div className="link-progress">
              <strong>
                {done.length} / {rows.length} 已检查
              </strong>
              <progress
                aria-label="已检查"
                max={rows.length}
                value={done.length}
              />
              <button
                type="button"
                className="em-link"
                onClick={() => mark([])}
              >
                <RotateCcw size={14} />
                重置
              </button>
            </div>
            <ol>
              {rows.map(([name, description], index) => (
                <li key={name}>
                  <label data-checked={done.includes(index)}>
                    <input
                      type="checkbox"
                      checked={done.includes(index)}
                      aria-label={name}
                      onChange={(e) =>
                        mark(
                          e.target.checked
                            ? [...done, index]
                            : done.filter((n) => n !== index),
                        )
                      }
                    />
                    <span>{done.includes(index) ? <Check /> : index + 1}</span>
                    <div>
                      <h3>{name}</h3>
                      <p className="em-note">{description}</p>
                    </div>
                  </label>
                </li>
              ))}
            </ol>
            {done.length === rows.length && (
              <p role="status" className="em-info">
                清单已检查完。请在设备上确认连接实际效果。
              </p>
            )}
            <div className="link-help">
              <div className="em-actions">
                {refs.map(([label, url]) => (
                  <a
                    href={url}
                    key={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="em-link"
                  >
                    {label}
                    <ArrowUpRight size={14} />
                  </a>
                ))}
              </div>
              <button
                className="em-btn bench-ai-button"
                onClick={() => show(true)}
              >
                <Sparkles />
                个人 AI 排查
              </button>
            </div>
          </section>
          {!wireless && !isHandheld(platform) && (
            <section className="em-panel link-usb">
              <div className="em-section-title">
                <h2>
                  <Usb />
                  浏览器 USB 预检
                </h2>
                {hasUSB && (
                  <button
                    className="em-btn"
                    disabled={busy}
                    onClick={() => void pick()}
                  >
                    选择 USB 设备
                  </button>
                )}
              </div>
              <p className="em-note">
                {hasUSB
                  ? "由浏览器列出相机、传输或调试接口。仅显示所选设备名称，未打开接口。此结果不能确认系统驱动或传输是否正常。"
                  : "在支持 WebUSB 的桌面 Chromium 浏览器中，通过 HTTPS 或本机地址打开，可手动选择设备进行预检。"}
              </p>
              {!!selected && (
                <p role="status" className="em-info">
                  本次选择 · {selected}
                </p>
              )}
              {message && (
                <p role="status" className="em-note">
                  {message}
                </p>
              )}
            </section>
          )}
        </div>
      </div>
      {ai && (
        <InterpretDialog
          close={() => show(false)}
          data={{
            linkPlatform: platforms[system],
            linkGoal: goals[goal],
            linkIssue: issues[issue],
            linkProgress: done.length
              ? done.map((i) => rows[i]?.[0]).join("、")
              : "尚未检查",
            ...(!wireless && hasUSB
              ? { usbAccess: selected ? "曾选择设备，未验证驱动" : "未选择" }
              : {}),
          }}
        />
      )}
    </div>
  );
}
