import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Copy,
  KeyRound,
  Link2,
  ShieldCheck,
  Unlink,
} from "lucide-react";
import {
  deviceLabels,
  readCode,
  readManual,
  type DeviceKind,
} from "@/lib/transfer/protection";
import { fingerprint } from "@/lib/transfer/device-key";
import {
  deviceName,
  listDevices,
  MAX_DEVICES,
  revokeDevice,
  watchDevices,
  type Device,
} from "@/lib/transfer/devices";
import { MAX_PACKET } from "@/lib/transfer/contract";
import type { DirectSession, Options, View } from "@/lib/transfer/direct";
import type { Verification } from "@/lib/transfer/gate";
import { TransferError } from "@/lib/transfer/file";
import styles from "./panel.module.css";

const problem = (error: unknown) =>
  error instanceof TransferError
    ? error.message
    : "操作失败，请检查站点存储权限。";

export function Revoke({
  device,
  onDone,
}: {
  device: Device;
  onDone?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  async function remove() {
    wait(true);
    try {
      await revokeDevice(device.id);
      setOpen(false);
      onDone?.();
    } catch (e) {
      warn(problem(e));
    } finally {
      wait(false);
    }
  }
  if (!open)
    return (
      <button
        className="em-btn em-small"
        onClick={() => setOpen(true)}
        aria-label={"撤销配对 " + device.name}
      >
        <Unlink />
        撤销
      </button>
    );
  return (
    <div className={styles.revoke}>
      <p>
        将断开与「{device.name}
        」的连接并删除本机密钥。再次连接需重新配对，对方的本机记录保留。
      </p>
      <div className="em-actions">
        <button
          className="em-btn em-small"
          disabled={busy}
          onClick={() => setOpen(false)}
        >
          取消
        </button>
        <button className="em-btn em-small" disabled={busy} onClick={remove}>
          确认撤销
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function useDevices() {
  const [devices, update] = useState<Device[]>([]);
  const [error, warn] = useState("");
  useEffect(() => {
    let version = 0;
    function refresh() {
      const current = ++version;
      void listDevices().then(
        (rows) => {
          if (version !== current) return;
          update(rows);
          warn("");
        },
        (e) => {
          if (version === current) warn(problem(e));
        },
      );
    }
    const stop = watchDevices(refresh);
    refresh();
    return () => {
      ++version;
      stop();
    };
  }, []);
  return { devices, error };
}

function DesktopSite() {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    window.emimapDesktop
      ?.connection()
      .then((site) => {
        if (!active || !site.url) return;
        const address = new URL(site.url);
        if (
          address.protocol === "https:" &&
          !address.username &&
          !address.password
        )
          setUrl(address.origin + "/wanjiqi#direct");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return (
    <p>
      桌面工作台保留本机访问限制，可手动交换密文。也可在电脑和手机的系统浏览器打开同一可信
      HTTPS 站点，使用自动交换。
      {url && (
        <>
          {" "}
          <a href={url} target="_blank" rel="noreferrer" className="em-link">
            在浏览器打开已配置站点
          </a>
        </>
      )}
    </p>
  );
}

function EncryptedInput({
  value,
  onChange,
  answer = false,
}: {
  value: string;
  onChange: (value: string) => void;
  answer?: boolean;
}) {
  return (
    <label className="em-label">
      {answer ? "回应密文" : "邀请密文"}
      <textarea
        aria-label={answer ? "回应密文" : "邀请密文"}
        className={"em-control " + styles.packet}
        value={value}
        maxLength={MAX_PACKET + 40}
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="none"
        placeholder={
          answer ? "粘贴 EMIMAP/2/answer.…" : "粘贴 EMIMAP/2/offer.…"
        }
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function StartPanel({
  client,
  local,
  initial,
  start,
}: {
  client: DeviceKind;
  local: boolean;
  initial: string;
  start: (options: Options) => void;
}) {
  const { devices, error } = useDevices();
  const desktop = client === "desktop";
  const [manual, setManual] = useState(desktop);
  const [input, setInput] = useState(initial);
  const [packet, setPacket] = useState("");
  const [warning, warn] = useState("");
  function join(device?: Device) {
    const code = device ? "" : readCode(input, location.origin);
    if (!device && !code)
      return warn("请输入完整的 32 位配对码，或来自本站的邀请链接。");
    if (manual && !readManual("offer", packet))
      return warn("请先粘贴另一台设备生成的完整邀请密文。");
    start({ join: code, manual: manual ? packet : undefined, device });
  }
  const full = devices.length >= MAX_DEVICES;
  return (
    <>
      <h2 tabIndex={-1}>设备密钥配对</h2>
      {desktop ? (
        <DesktopSite />
      ) : (
        <div className="em-segments" role="group" aria-label="连接信息交换方式">
          <button
            aria-pressed={!manual}
            onClick={() => {
              setManual(false);
              warn("");
            }}
          >
            同站配对
          </button>
          <button
            aria-pressed={manual}
            onClick={() => {
              setManual(true);
              warn("");
            }}
          >
            手动交换
          </button>
        </div>
      )}
      <p>
        {manual
          ? "两端都选「手动交换」。一端生成邀请，另一端填码并粘贴密文，再把回应密文交回发起端。此模式不访问配对服务器。"
          : "一端生成邀请，另一端扫码或输入配对码。双方确认后可同时收发，下次从已配对设备连接。"}
      </p>
      {devices.length > 0 && (
        <div className={styles.trusted}>
          <h3>已配对设备 · {devices.length}</h3>
          <p>
            一端先发起，另一端再加入。
            {manual
              ? "加入前在下方粘贴邀请密文，免填配对码。"
              : "两端仍需当面核对。"}
          </p>
          {devices.map((device) => (
            <section
              key={device.id}
              className={styles.peer}
              aria-label={"已配对 " + device.name}
            >
              <div className={styles.row}>
                <strong dir="auto">{device.name}</strong>
                <Revoke device={device} />
              </div>
              <span>
                {deviceLabels[device.client]} ·{" "}
                {new Date(device.createdAt).toLocaleDateString("zh-CN")} ·{" "}
                {fingerprint(device.id)}
              </span>
              <div className="em-actions">
                <button
                  className="em-btn em-small em-primary"
                  onClick={() => start({ create: "both", device, manual })}
                >
                  发起连接
                </button>
                <button
                  className="em-btn em-small"
                  onClick={() => join(device)}
                >
                  加入连接
                </button>
              </div>
            </section>
          ))}
        </div>
      )}
      {!error && !full && (
        <button
          className="em-btn em-primary"
          onClick={() => start({ create: "both", manual })}
        >
          <KeyRound />
          生成设备密钥邀请
        </button>
      )}
      <small className="em-note">
        {error ||
          (full
            ? "已达设备上限，请先撤销不再使用的设备。"
            : "无需注册。配对密钥由两端各自在本机生成并保管，清除站点数据后需要重新配对。")}
      </small>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          join();
        }}
      >
        {manual && (
          <div className={styles.wide}>
            <EncryptedInput
              value={packet}
              onChange={(text) => {
                setPacket(text);
                warn("");
              }}
            />
          </div>
        )}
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
        <button className="em-btn" disabled={!input.trim()}>
          <Link2 />
          加入配对
        </button>
      </form>
      {warning && (
        <p role="alert" className={styles.error}>
          {warning}
        </p>
      )}
      {!manual && local && (
        <p className="em-note">
          当前是本机地址。跨设备使用同站配对时，请打开同一可信 HTTPS 站点。
        </p>
      )}
      {!manual && client !== "android" && (
        <>
          <h3 className={styles.once}>只传一次，不记住设备</h3>
          <div className={styles.roles}>
            <button onClick={() => start({ create: "send" })}>
              <ArrowUpRight />
              <strong>从这台发送</strong>
              <span>在这里选文件</span>
            </button>
            <button onClick={() => start({ create: "receive" })}>
              <ArrowDownLeft />
              <strong>接收到这台</strong>
              <span>在这里保存</span>
            </button>
          </div>
        </>
      )}
    </>
  );
}

export function VerifyDevice({
  state,
  session,
}: {
  state: Verification;
  session: DirectSession;
}) {
  const [name, setName] = useState(state.device.name);
  const [error, warn] = useState("");
  return (
    <>
      <h2 tabIndex={-1}>{state.fresh ? "核对设备密钥" : "确认本次连接"}</h2>
      <p>请当面对照两台设备上的本次校验码。不同或无法核实时请断开。</p>
      <strong className={styles.label} aria-label="本次校验码">
        {state.label}
      </strong>
      {state.fresh ? (
        <label className="em-label">
          对方设备名称（仅保存在本机）
          <input
            className="em-control"
            autoComplete="off"
            value={name}
            maxLength={36}
            disabled={state.local}
            onChange={(e) => {
              setName(e.target.value);
              warn("");
            }}
          />
        </label>
      ) : (
        <p>
          已配对 · {state.device.name} · {fingerprint(state.device.id)}
        </p>
      )}
      <p role="status">
        {state.local
          ? state.remote
            ? "正在完成双方确认…"
            : "等待对方确认。"
          : state.remote
            ? "对方已经确认，请核对后再继续。"
            : state.fresh
              ? "两端同意后，才在各自本机保存配对密钥。"
              : "本次连接需双方同意。"}
      </p>
      <button
        className="em-btn em-primary"
        disabled={state.local || !name.trim()}
        onClick={() => {
          try {
            session.confirmDevice(deviceName(name));
          } catch (e) {
            warn(problem(e));
          }
        }}
      >
        <ShieldCheck />
        {state.local
          ? "本机已确认"
          : state.fresh
            ? "确认并记住设备"
            : "两端一致，确认重连"}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

export function ManualExchange({
  view,
  session,
}: {
  view: Extract<View, { step: "manual" }>;
  session: DirectSession;
}) {
  const [answer, setAnswer] = useState("");
  const [message, report] = useState("");
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const purpose = view.owner ? "邀请密文" : "回应密文";
  return (
    <>
      <h2 tabIndex={-1}>
        {view.owner ? "交给另一台设备" : "把回应交回发起端"}
      </h2>
      <span className={styles.time} role="timer">
        剩余 {Math.max(0, Math.ceil((view.expires - now) / 1000))} 秒
      </span>
      {view.code && (
        <>
          <p>当面出示一次性配对码。请将配对码和邀请密文分开传递。</p>
          <code className={styles.code} aria-label="一次性配对码">
            {view.code.toUpperCase().match(/.{4}/g)?.join(" ")}
          </code>
        </>
      )}
      <label className="em-label">
        {purpose}
        <textarea
          aria-label={purpose}
          className={"em-control " + styles.packet}
          value={view.packet}
          readOnly
          spellCheck={false}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <button
        className="em-btn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(view.packet);
            report("已复制" + purpose + "。");
          } catch {
            report("请手动选取并复制密文。");
          }
        }}
      >
        <Copy />
        复制{purpose}
      </button>
      <small role="status" className="em-note">
        {message || "通过可信的通信工具发送密文，只交给指定设备。"}
      </small>
      {view.owner && (
        <>
          <EncryptedInput answer value={answer} onChange={setAnswer} />
          <button
            className="em-btn em-primary"
            disabled={!answer.trim()}
            onClick={() => session.answerManually(answer)}
          >
            验证回应
          </button>
        </>
      )}
    </>
  );
}
