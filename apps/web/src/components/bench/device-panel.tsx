"use client";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ChevronDown,
  Cpu,
  LoaderCircle,
  MonitorSmartphone,
  ScanLine,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { isHandheld } from "@omnikit/shared";
import { useAppUI } from "@/components/providers/app-providers";
import {
  cleanHardware,
  hardwareText,
  labels,
  localChecks,
  type Hardware,
  type HardwareKey,
} from "@/lib/bench/hardware";
import { deviceDetails, sampleFrames } from "@/lib/bench/measure";
import { downloadText } from "@/lib/client/api";
import { InterpretDialog } from "./interpret-dialog";

export function DevicePanel({
  base,
  scores,
  locked,
  onBusy,
}: {
  base: Hardware;
  scores: Hardware;
  locked: boolean;
  onBusy: (value: boolean) => void;
}) {
  const { platform } = useAppUI();
  const desktop = platform === "desktop";
  const mobile = isHandheld(platform);
  const [details, setDetails] = useState<Hardware>({});
  const [native, setNative] = useState<Hardware>({});
  const [nativeSource, setNativeSource] = useState("");
  const [sample, setSample] = useState("");
  const [active, setActive] = useState<"details" | "sample" | "native">();
  const [expanded, expand] = useState(false);
  const [problem, warn] = useState("");
  const [note, setNote] = useState("");
  const [interpret, ask] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  const extra = {
    ...base,
    ...details,
    ...native,
    ...(sample ? { frameRate: sample } : {}),
  };
  const keys = Object.keys(extra) as HardwareKey[];
  const data = { ...extra, ...scores };
  const Icon = mobile ? Smartphone : desktop ? Cpu : MonitorSmartphone;
  const tips = localChecks(extra);
  const ready = !!base.browser;
  async function load(task: NonNullable<typeof active>) {
    if (job.current || locked) return;
    const ctrl = new AbortController();
    job.current = ctrl;
    setActive(task);
    warn("");
    setNote("");
    onBusy(true);
    try {
      if (task === "details") {
        const info = await deviceDetails();
        if (ctrl.signal.aborted) return;
        setDetails(info);
        expand(true);
        setNote(
          info.device
            ? "已读取浏览器提供的设备信息。"
            : "浏览器未提供设备型号，已列出可读取的项目。",
        );
      } else if (task === "native") {
        const result = await window.emimapDesktop?.readHardware();
        if (ctrl.signal.aborted) return;
        if (!result?.ok || !result.info) {
          warn(result?.message || "当前环境无法调用基米大师读取配置。");
          return;
        }
        const safe = cleanHardware(result.info);
        if (!Object.keys(safe).length) {
          warn("未取得可显示的硬件字段。");
          return;
        }
        const fields = (Object.keys(safe) as HardwareKey[]).filter((k) =>
          result.nativeFields?.includes(k),
        );
        const source =
          fields.length === 0
            ? "硬件来源为 Windows CIM。"
            : (fields.length === Object.keys(safe).length
                ? "未获得 CIM 数据，以下项目来自 Windows 本机接口"
                : "本机接口补充了以下 CIM 缺项") +
              " · " +
              fields.map((k) => labels[k]).join("、") +
              "。";
        setNativeSource(
          (result.compatibility
            ? "兼容环境报告，不能代表 Windows 真机。"
            : "") + source,
        );
        setNative(safe);
        expand(true);
        setNote("已读取系统配置，仅保留在当前页面。");
      } else {
        const fps = await sampleFrames(ctrl.signal);
        if (ctrl.signal.aborted) return;
        setSample(fps);
        setNote(
          "按前台页面连续帧间隔中位数估计，实际帧率受负载和节能策略影响。",
        );
      }
    } catch (e) {
      if (!ctrl.signal.aborted)
        warn(
          task === "sample" && e instanceof Error
            ? e.message
            : "读取失败，请检查功能支持与权限。",
        );
    } finally {
      job.current = null;
      setActive(undefined);
      onBusy(false);
    }
  }
  const tiles: Array<[string, string | undefined]> = [
    [extra.cpu ? "处理器" : "运行环境", extra.cpu || extra.browser],
    [
      extra.threads ? "逻辑处理器" : "可用逻辑线程",
      extra.threads || extra.reportedCores,
    ],
    [
      extra.memory ? "物理内存" : "浏览器内存估计",
      extra.memory ? extra.memory + " GiB" : extra.reportedMemory,
    ],
    [
      sample ? "页面刷新采样" : "屏幕逻辑尺寸",
      sample || (mobile ? extra.viewport?.split(" · ")[0] : extra.viewport),
    ],
  ];
  function tools(task: NonNullable<typeof active>, label: string) {
    const Symbol =
      task === "sample"
        ? Activity
        : task === "details"
          ? ChevronDown
          : ScanLine;
    return (
      <button
        type="button"
        className="em-btn"
        disabled={!!active || locked || !ready}
        onClick={() => void load(task)}
      >
        {active === task ? (
          <LoaderCircle className="animate-spin" />
        ) : (
          <Symbol />
        )}
        {active === task ? (task === "sample" ? "采样中…" : "读取中…") : label}
      </button>
    );
  }
  return (
    <section className="em-panel bench-device" aria-label="当前测试环境">
      <div className="device-summary">
        <div className="device-type">
          <div className="device-circuit" aria-hidden="true">
            <Icon />
          </div>
          <div>
            <span>
              {Object.keys(native).length
                ? "Windows 原生与浏览器"
                : "当前测试环境"}
            </span>
            <h2>{extra.device || extra.os || "读取中"}</h2>
          </div>
        </div>
        <dl>
          {tiles.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v || (ready ? "未提供" : "读取中")}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="device-foot">
        <div className="em-actions">
          {desktop && tools("native", "读取本机配置")}
          {expanded ? (
            <button className="em-btn" onClick={() => expand(false)}>
              <ChevronDown className="flipped" />
              收起详情
            </button>
          ) : (
            tools("details", "详细配置")
          )}
          {tools("sample", "刷新采样")}
        </div>
        <div className="em-actions">
          <button
            className="em-btn"
            disabled={!ready || !!active}
            onClick={() =>
              downloadText(
                "EMIMAP-device.txt",
                "EMIMAP · 当前配置和本次访问的最近实测\n" +
                  new Date().toISOString() +
                  "\n\n" +
                  (nativeSource ? nativeSource + "\n\n" : "") +
                  hardwareText(data) +
                  "\n\n浏览器数据可能受权限和节能策略影响。各次测试时间另见历史导出。",
              )
            }
          >
            <ArrowDownToLine />
            导出
          </button>
          <button
            className="em-btn bench-ai-button"
            id="ask-hardware"
            disabled={!ready || !!active || locked}
            onClick={() => ask(true)}
          >
            <Sparkles />
            个人 AI 解读
          </button>
        </div>
      </div>
      {expanded && (
        <div className="device-details">
          <dl>
            {keys.map((k) => (
              <div key={k} data-field={k}>
                <dt>{labels[k]}</dt>
                <dd>{extra[k]}</dd>
              </div>
            ))}
          </dl>
          {nativeSource && <p className="em-note">{nativeSource}</p>}
          <p className="em-note">
            浏览器可能限制线程数和内存精度。屏幕尺寸按 CSS
            像素显示，站点额度仅指当前来源可用的存储上限。
          </p>
        </div>
      )}
      {problem && (
        <p className="em-alert" role="alert">
          {problem}
        </p>
      )}
      {note && (
        <p className="em-note" role="status">
          {note}
        </p>
      )}
      {tips.map((tip) => (
        <p key={tip} className="device-tip">
          {tip}
        </p>
      ))}
      {interpret && <InterpretDialog data={data} close={() => ask(false)} />}
    </section>
  );
}
