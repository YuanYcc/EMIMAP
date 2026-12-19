"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  ArrowDownLeft,
  CheckCircle2,
  Copy,
  Download,
  File,
  FileCheck2,
  FileUp,
  Link2,
  Monitor,
  ShieldCheck,
  Smartphone,
  Wifi,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { DirectSession, type View } from "@/lib/transfer/direct";
import { readCode, type Direction } from "@/lib/transfer/protection";
import { ACCEPT, sizeLabel, type FileMeta } from "@/lib/transfer/file";
import { useAppUI } from "@/components/providers/app-providers";
import styles from "./panel.module.css";

type Invite = Extract<View, { step: "invitation" }>;
const directionName = (v: Direction) => (v === "send" ? "发送端" : "接收端");
const groups = (code: string) => code.toUpperCase().match(/.{4}/g)?.join(" ");
function Invitation({ view, local }: { view: Invite; local: boolean }) {
  const [now, tick] = useState(Date.now);
  const [notice, setNotice] = useState("");
  const url = location.origin + "/wanjiqi#pair=" + view.code;
  const left = Math.max(0, Math.ceil((view.expires - now) / 1000));
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  async function copy(link: boolean) {
    try {
      await navigator.clipboard.writeText(link ? url : view.code);
      setNotice(
        (link ? "邀请链接" : "配对码") + "已复制。只发给你信任的设备。",
      );
    } catch {
      setNotice("无法访问剪贴板，请手动选择配对码。");
    }
  }
  return (
    <div className={styles.stack}>
      <h2 tabIndex={-1}>等待另一台设备加入</h2>
      <p>
        这台是{directionName(view.direction)}。
        {local
          ? "在同一服务的另一个浏览器中输入下方配对码。"
          : "让另一台设备用系统相机扫码，或在同一站点的「玩机器 → 设备直传」输入配对码。"}
      </p>
      {!local && (
        <div className={styles.qr}>
          <QRCodeSVG
            value={url}
            size={172}
            level="M"
            marginSize={4}
            title="一次性配对邀请，持有者可加入"
          />
        </div>
      )}
      <div className={styles.row}>
        <strong>一次性配对码</strong>
        <span role="timer" className={styles.time}>
          剩余 {left} 秒
        </span>
      </div>
      <code className={styles.code} aria-label="一次性配对码">
        {groups(view.code)}
      </code>
      <div className="em-actions">
        <button className="em-btn" onClick={() => copy(false)}>
          <Copy />
          复制配对码
        </button>
        {!local && (
          <button className="em-btn" onClick={() => copy(true)}>
            <Link2 />
            复制邀请链接
          </button>
        )}
      </div>
      <span className="em-note" role="status">
        {notice || "不要公开截图或分享给其他人。新建配对会生成新的邀请。"}
      </span>
    </div>
  );
}
function Metadata({ meta }: { meta: FileMeta }) {
  return (
    <div className={styles.file}>
      <File size={22} aria-hidden="true" />
      <div>
        <strong dir="auto">{meta.name}</strong>
        <p>
          {sizeLabel(meta.size)} · {meta.size.toLocaleString("zh-CN")} 字节
        </p>
        <details>
          <summary>SHA-256</summary>
          <code>{meta.digest}</code>
        </details>
      </div>
    </div>
  );
}
function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function FileActions({
  view,
  session,
}: {
  view: Extract<View, { step: "paired" }>;
  session: DirectSession;
}) {
  const { direction, state } = view;
  const sending = direction === "send";
  const input = useRef<HTMLInputElement>(null);
  if (state.step === "verify") {
    return (
      <>
        <h2 tabIndex={-1}>核对两台设备</h2>
        <p>
          请当面对照，或通过可信渠道核对下面的字符。不同或无法确认时请断开。
        </p>
        <strong className={styles.label}>{state.label}</strong>
        <p role="status">
          {state.remote
            ? "对方已经确认。"
            : state.local
              ? "等待对方确认。"
              : "双方都确认后才可选择文件。"}
        </p>
        <button
          className="em-btn em-primary"
          disabled={state.local}
          onClick={() => session.confirm()}
        >
          <ShieldCheck />
          {state.local ? "本机已确认" : "两端一致，确认配对"}
        </button>
      </>
    );
  }
  if (state.step === "declined")
    return (
      <>
        <h2 tabIndex={-1}>已拒收</h2>
        <p>没有传输文件内容，连接已结束。</p>
      </>
    );
  if (state.step === "select" || state.step === "hash") {
    if (!sending)
      return (
        <>
          <h2 tabIndex={-1}>等待发送端选择文件</h2>
          <p>收到文件名和大小后，请先核对再决定是否接收。</p>
        </>
      );
    return (
      <>
        <h2 tabIndex={-1}>选择一份文件</h2>
        <p>单个文件不超过 16 MiB。确认发送前，文件只在这台设备上读取。</p>
        <input
          ref={input}
          type="file"
          hidden
          accept={ACCEPT.join(",")}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) session.choose(file);
          }}
        />
        <button
          className="em-btn em-primary"
          onClick={() => input.current?.click()}
          disabled={state.step === "hash"}
        >
          <FileUp />
          {state.step === "hash" ? "正在校验…" : "选择文件"}
        </button>
      </>
    );
  }
  if (state.step === "review")
    return (
      <>
        <h2 tabIndex={-1}>核对发送内容</h2>
        <Metadata meta={state.meta} />
        <p>请求会把文件名、大小和校验值发给对方。对方同意后才传输内容。</p>
        <div className="em-actions">
          <button className="em-btn em-primary" onClick={() => session.offer()}>
            请求发送
          </button>
          <button className="em-btn" onClick={() => session.clear()}>
            重新选择
          </button>
        </div>
      </>
    );
  if (state.step === "approval")
    return (
      <>
        <h2 tabIndex={-1}>{sending ? "等待对方同意接收" : "收到文件请求"}</h2>
        <Metadata meta={state.meta} />
        {sending ? (
          <p>请保持两边的页面都在前台。</p>
        ) : (
          <>
            <p>
              只接收来自可信设备且符合预期的文件。接收后会在内存中校验，由你决定是否保存。
            </p>
            <div className="em-actions">
              <button
                className="em-btn em-primary"
                onClick={() => session.respond(true)}
              >
                同意接收
              </button>
              <button className="em-btn" onClick={() => session.respond(false)}>
                拒收
              </button>
            </div>
          </>
        )}
      </>
    );
  if (state.step === "transfer") {
    const percent = Math.floor((100 * state.done) / state.meta.size);
    return (
      <>
        <h2 tabIndex={-1}>
          {sending && percent === 100
            ? "等待接收端校验"
            : sending
              ? "正在发送"
              : "正在接收"}
        </h2>
        <Metadata meta={state.meta} />
        <progress
          className={styles.progress}
          value={state.done}
          max={state.meta.size}
          aria-label="文件传输进度"
        />
        <div className={styles.row}>
          <span>
            {sizeLabel(state.done)} / {sizeLabel(state.meta.size)}
          </span>
          <strong>{percent}%</strong>
        </div>
      </>
    );
  }
  if (state.step === "delivered") {
    const { file, meta } = state;
    return (
      <>
        <h2 tabIndex={-1}>
          <CheckCircle2 className={styles.success} />
          {file ? "已收到并通过校验" : "已送达，对方校验通过"}
        </h2>
        <Metadata meta={meta} />
        <p>
          传输与校验耗时 {(Math.max(1, state.elapsed) / 1000).toFixed(2)} 秒。
          {file
            ? "文件暂存在此页，退出或重新配对后将清除。"
            : "对方仍需自行决定是否保存。"}
        </p>
        {file && (
          <button
            className="em-btn em-primary"
            onClick={() => save(file, meta.name)}
          >
            <Download />
            保存到本机
          </button>
        )}
      </>
    );
  }
  return <h2 tabIndex={-1}>正在核对完整文件…</h2>;
}

function availability(platform: string, enabled: boolean) {
  if (!enabled) return "此站点未开放设备配对。";
  if (platform === "desktop")
    return "桌面版只允许本机访问。请在两台设备的浏览器中打开同一个可信的 EMIMAP HTTPS 站点。";
  if (platform === "android" || /EMIMAPAndroid\//.test(navigator.userAgent))
    return "请从顶部的「浏览器」打开当前站点，以便接收和保存文件。";
  if (!window.isSecureContext || !crypto.subtle)
    return "直传需要 HTTPS。请通过受信任的安全站点访问。";
  if (typeof RTCPeerConnection !== "function")
    return "此浏览器没有可用的 WebRTC 数据通道。请使用支持该功能的新版浏览器。";
  return "";
}
export function Transfer({
  initial,
  enabled,
  onBack,
}: {
  initial: string;
  enabled: boolean;
  onBack: () => void;
}) {
  const { platform } = useAppUI();
  const session = useRef<DirectSession | null>(null);
  const [view, update] = useState<View | null>(null);
  const [warning, warn] = useState("");
  const [input, setInput] = useState(initial);
  const blocked = availability(platform, enabled);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const done =
    view?.step === "paired" &&
    ["declined", "delivered"].includes(view.state.step);
  const busy = !!view && view.step !== "failed" && !done;
  const root = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const step = view?.step === "paired" ? view.state.step : view?.step;
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: "start" });
    const reset = () => {
      session.current?.close();
      session.current = null;
      update(null);
      warn("");
      setInput("");
    };
    window.addEventListener("pagehide", reset);
    return () => {
      window.removeEventListener("pagehide", reset);
      session.current?.close();
      session.current = null;
    };
  }, []);
  useEffect(() => {
    if (step && step !== "transfer" && step !== "hash")
      root.current
        ?.querySelector<HTMLElement>("h2")
        ?.focus({ preventScroll: true });
  }, [step]);
  function reset() {
    session.current?.close();
    session.current = null;
    update(null);
    warn("");
    setInput("");
  }
  function start(direction?: Direction) {
    if (session.current || blocked) return;
    const code = readCode(input, location.origin);
    if (!direction && !code) {
      warn("请输入完整的 32 位配对码，或来自本站的邀请链接。");
      return;
    }
    warn("");
    setInput("");
    const current = new DirectSession(update, warn);
    session.current = current;
    void current.start(direction ? { create: direction } : { join: code });
  }
  return (
    <div className={"workspace-frame " + styles.root} ref={root}>
      <div className="em-page-title">
        <div>
          <h1 ref={title} tabIndex={-1}>
            设备直传
          </h1>
          <p>每次配对传一份文件。请将两台设备接入同一可信网络。</p>
        </div>
        {busy ? (
          <button className="em-btn" onClick={reset}>
            <X />
            断开连接
          </button>
        ) : (
          <button
            className="em-btn"
            onClick={() => {
              reset();
              onBack();
            }}
          >
            <ArrowLeft />
            返回连接排查
          </button>
        )}
      </div>
      <div className={styles.layout}>
        <section className={"em-panel " + styles.panel} aria-label="配对与传输">
          <div className={styles.stack}>
            {view?.step === "paired" && (
              <div className={styles.tag}>
                <Wifi size={15} />
                {directionName(view.direction)} ·{" "}
                {done ? "本次传输结束" : "浏览器直连"}
              </div>
            )}
            {blocked ? (
              <>
                <h2 tabIndex={-1}>暂时无法配对</h2>
                <p>{blocked}</p>
              </>
            ) : !view ? (
              <>
                <h2 tabIndex={-1}>创建一次性邀请</h2>
                <p>选定这台设备的用途，再让另一端扫码或输入配对码。</p>
                <div className={styles.roles}>
                  <button onClick={() => start("send")}>
                    <ArrowUpRight />
                    <strong>从这台发送</strong>
                    <span>在这里选文件</span>
                  </button>
                  <button onClick={() => start("receive")}>
                    <ArrowDownLeft />
                    <strong>接收到这台</strong>
                    <span>在这里保存</span>
                  </button>
                </div>
                <form
                  className={styles.form}
                  onSubmit={(e) => {
                    e.preventDefault();
                    start();
                  }}
                >
                  <label className="em-label">
                    加入已有配对
                    <input
                      className="em-control"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={1024}
                      placeholder="输入配对码或本站邀请链接"
                      value={input}
                      onChange={(e) => {
                        setInput(e.target.value);
                        warn("");
                      }}
                    />
                  </label>
                  <button
                    className="em-btn em-primary"
                    disabled={!input.trim()}
                  >
                    <Link2 />
                    加入配对
                  </button>
                </form>
                {local && (
                  <p className="em-note">
                    当前是本机地址。跨设备请在两个浏览器打开同一个 HTTPS 站点。
                  </p>
                )}
              </>
            ) : view.step === "invitation" ? (
              <Invitation view={view} local={local} />
            ) : view.step === "failed" ? (
              <>
                <h2 tabIndex={-1}>未完成传输</h2>
                <p role="alert">{view.message}</p>
              </>
            ) : view.step === "paired" && session.current ? (
              <FileActions view={view} session={session.current} />
            ) : (
              <h2 tabIndex={-1} role="status">
                {view.step === "preparing" ? "正在准备配对…" : "正在建立直连…"}
              </h2>
            )}
            {warning && (
              <p role="alert" className={styles.error}>
                {warning}
              </p>
            )}
            {view && !busy && (
              <button className="em-btn" onClick={reset}>
                重新配对
              </button>
            )}
          </div>
        </section>
        <aside className={"em-panel " + styles.side} aria-label="直传说明">
          <div className={styles.diagram} aria-hidden="true">
            <Monitor />
            <i />
            <Wifi />
            <i />
            <Smartphone />
          </div>
          <h2 tabIndex={-1}>直传前须知</h2>
          <p>
            <ShieldCheck aria-hidden="true" />
            只与可信设备配对。站点暂存加密连接信息，最长 2
            分钟。双方会获知直连所需的网络信息。
          </p>
          <p>
            <Wifi aria-hidden="true" />
            文件经 WebRTC
            加密直连，不上传到站点。请保持网页在前台，中断后需重新配对。
          </p>
          <p>
            <FileCheck2 aria-hidden="true" />
            最大 16 MiB。支持资料库备份、原生读数、文本、日历、PDF
            和常见图片。校验仅确认文件完整性。
          </p>
          <details>
            <summary>支持的扩展名</summary>
            <span>{ACCEPT.join("  ")}</span>
          </details>
        </aside>
      </div>
    </div>
  );
}
