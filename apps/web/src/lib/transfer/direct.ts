import { requestData, RequestFailure } from "@/lib/client/api";
import {
  PAIR_API,
  PAIR_TTL,
  type PairCommand,
  type PairResponse,
} from "./contract";
import {
  invitation,
  digestText,
  manualPacket,
  readManual,
  signaling,
  newToken,
  pairingLabel,
  type DeviceKind,
  type DeviceSetup,
  type Direction,
} from "./protection";
import { FilePipe, type FileStep, type Transport } from "./pipe";
import { TransferError } from "./file";
import { Duplex, type Both } from "./duplex";
import { DeviceGate, type Verification } from "./gate";
import {
  createDeviceKey,
  RENDEZVOUS_WINDOW_MS,
  rendezvousRoomId,
  sharedDeviceKey,
  type Link,
  type PendingKey,
} from "./device-key";
import {
  loadDevice,
  watchDevices,
  type Device,
  type DeviceRecord,
} from "./devices";

export type Options = { device?: Device } & (
  | { create: Direction | "both"; manual?: boolean }
  | { join: string; manual?: string }
);

export type View =
  | { step: "preparing" }
  | {
      step: "invitation";
      code: string;
      expires: number;
      direction: Direction | "both";
    }
  | { step: "reconnect"; device: Device }
  | {
      step: "manual";
      owner: boolean;
      packet: string;
      code?: string;
      expires: number;
    }
  | { step: "verifying"; state: Verification }
  | { step: "mutual"; device: Device; state: Both; textOnly: boolean }
  | { step: "connecting" }
  | { step: "paired"; direction: Direction; state: FileStep }
  | {
      step: "failed";
      message: string;
      disconnected: boolean;
      received?: Extract<FileStep, { step: "delivered" }>;
    };

const networkHint =
  "未能直连。请让两台设备接入同一可信网络，保持页面在前台，检查访客网络隔离或浏览器限制。不会改用服务器转发。";
const channelLabel = "emimap.file.v1";
const deviceLabel = "emimap.device.v2";

async function local(peer: RTCPeerConnection, signal: AbortSignal) {
  await peer.setLocalDescription(
    peer.signalingState === "have-remote-offer"
      ? await peer.createAnswer()
      : await peer.createOffer(),
  );
  if (peer.iceGatheringState !== "complete")
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        peer.removeEventListener("icegatheringstatechange", check);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const check = () => {
        if (peer.iceGatheringState === "complete") done();
      };
      const timer = setTimeout(done, 6000);
      peer.addEventListener("icegatheringstatechange", check);
      signal.addEventListener("abort", done, { once: true });
      if (signal.aborted) done();
    });
  signal.throwIfAborted();
  const sdp = peer.localDescription?.sdp;
  if (!sdp || !/^a=candidate:/m.test(sdp))
    throw new TransferError(
      "浏览器没有提供可直连的网络地址。请检查网络或换用支持 WebRTC 直连的浏览器。",
    );
  return sdp;
}

function drain(dc: RTCDataChannel, signal: AbortSignal) {
  if (dc.bufferedAmount < 512 * 1024) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const clear = () => {
      dc.removeEventListener("bufferedamountlow", ready);
      signal.removeEventListener("abort", abort);
    };
    const ready = () => {
      clear();
      resolve();
    };
    const abort = () => {
      clear();
      reject(new TransferError("发送已取消。"));
    };
    dc.addEventListener("bufferedamountlow", ready, { once: true });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else if (dc.bufferedAmount <= dc.bufferedAmountLowThreshold) ready();
  });
}

export class DirectSession {
  private readonly stop = new AbortController();
  private readonly actor = newToken();
  private id = "";
  private peer?: RTCPeerConnection;
  private channel?: RTCDataChannel;
  private waitTimer?: ReturnType<typeof setTimeout>;
  private polling?: ReturnType<typeof setTimeout>;
  private claimed = false;
  private creator = false;
  private direction?: Direction | "both";
  private label = "";
  private leaveRoom = false;
  private finished = false;
  private pipe?: FilePipe;
  private duplex?: Duplex;
  private gate?: DeviceGate;
  private link?: Link;
  private known?: DeviceRecord;
  private manualResponse?: (packet: string) => void;
  private unwatch?: () => void;
  constructor(
    private readonly emit: (v: View) => void,
    private readonly warn: (message: string) => void,
    private readonly client: DeviceKind = "browser",
  ) {}

  private get signal() {
    return this.stop.signal;
  }
  private update(v: View) {
    if (!this.signal.aborted) this.emit(v);
  }
  private limit(seconds: number, message: string) {
    clearTimeout(this.waitTimer);
    this.waitTimer = setTimeout(
      () => this.fail(new TransferError(message)),
      seconds * 1000,
    );
  }
  private fail = (e: unknown) => {
    if (this.signal.aborted || this.finished) return;
    const message =
      e instanceof TransferError || e instanceof RequestFailure
        ? e.message
        : this.duplex
          ? "对方已离开或连接中断，未完成的传输已丢弃。"
          : networkHint;
    this.update({
      step: "failed",
      message,
      disconnected: !!this.duplex,
      received: this.duplex?.received,
    });
    this.close();
  };
  private forget() {
    if (!this.leaveRoom) return;
    this.leaveRoom = false;
    void fetch(PAIR_API, {
      method: "POST",
      cache: "no-store",
      keepalive: true,
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "leave", id: this.id, actor: this.actor }),
    }).catch(() => {});
  }
  close() {
    if (this.signal.aborted) return;
    this.stop.abort();
    this.forget();
    clearTimeout(this.waitTimer);
    clearTimeout(this.polling);
    this.channel?.close();
    this.peer?.close();
    this.pipe = undefined;
    this.duplex = undefined;
    this.gate = undefined;
    this.link = undefined;
    this.known = undefined;
    this.manualResponse = undefined;
    this.unwatch?.();
  }
  disconnect() {
    if (this.duplex?.received) {
      this.fail(new TransferError("已断开连接，仍可保存已校验的文件。"));
      return true;
    }
    this.close();
    return false;
  }
  private monitorDevice(id: string) {
    const check = () => {
      void loadDevice(id).catch(this.fail);
    };
    const stop = watchDevices(check);
    const timer = setInterval(check, 10000);
    this.unwatch = () => {
      stop();
      clearInterval(timer);
    };
    check();
  }
  private async http(body: PairCommand) {
    this.signal.throwIfAborted();
    const response = await requestData<PairResponse>(PAIR_API, {
      signal: this.signal,
      body,
      timeout: 8000,
    });
    this.signal.throwIfAborted();
    return response;
  }
  private async step() {
    const data = await this.http({
      op: "poll",
      id: this.id,
      actor: this.actor,
    });
    if (data.state === "claimed" && !this.claimed) {
      this.claimed = true;
      this.update({ step: "connecting" });
    }
    return data;
  }
  private async answer() {
    const { signal } = this;
    for (;;) {
      const state = await this.step();
      if (state.state === "answer") return state.packet;
      if (state.state !== "waiting" && state.state !== "claimed") throw Error();
      await new Promise<void>((resolve) => {
        const done = () => {
          signal.removeEventListener("abort", done);
          resolve();
        };
        this.polling = setTimeout(done, 1250);
        signal.addEventListener("abort", done, { once: true });
        if (signal.aborted) done();
      });
      signal.throwIfAborted();
    }
  }
  private showFile = (state: FileStep) => {
    if (
      !this.direction ||
      this.direction === "both" ||
      this.signal.aborted ||
      this.finished
    )
      return;
    this.update({ step: "paired", state, direction: this.direction });
    if (state.step === "delivered" || state.step === "declined") {
      this.finished = true;
      clearTimeout(this.waitTimer);
      // Give the reliable channel time to flush a final acknowledgement.
      if (this.direction === "send") this.close();
      else this.waitTimer = setTimeout(() => this.close(), 8000);
    } else if (state.step === "transfer" || state.step === "checking") {
      this.limit(60, "传输长时间没有进展，已取消并丢弃未完成的文件。");
    } else {
      this.limit(180, "等待确认超时，请重新配对。");
    }
  };
  private attach = (dc: RTCDataChannel) => {
    if (
      this.signal.aborted ||
      this.channel ||
      dc.label !== (this.direction === "both" ? deviceLabel : channelLabel) ||
      !dc.ordered ||
      dc.maxRetransmits != null ||
      dc.maxPacketLifeTime != null
    ) {
      dc.close();
      this.fail(new TransferError("此连接不支持可靠的文件直传。"));
      return;
    }
    this.channel = dc;
    dc.binaryType = "arraybuffer";
    dc.bufferedAmountLowThreshold = 128 * 1024;
    dc.onclose = () => {
      if (this.finished) this.close();
      else
        this.fail(
          new TransferError("对方已离开或连接中断，未完成的传输已丢弃。"),
        );
    };
    dc.onerror = this.fail;
    const connected = () => {
      if (this.signal.aborted || this.pipe || this.gate) return;
      if (!this.direction || (!this.label && !this.link)) {
        this.fail(null);
        return;
      }
      // The host clears the room after applying the answer. A connected guest
      // no longer needs the cancellation fallback and must not race that cleanup.
      if (!this.creator) this.leaveRoom = false;
      this.forget();
      const transport: Transport = {
        send: (data) => {
          if (typeof data === "string") dc.send(data);
          else dc.send(data);
        },
        drain: () => drain(dc, this.signal),
        signal: this.signal,
      };
      if (this.direction === "both" && this.link) {
        const textOnly =
          this.client === "android" || this.link.client === "android";
        this.limit(180, "等待确认超时，请重新连接。");
        this.gate = new DeviceGate(
          transport,
          this.link,
          this.known,
          (state) => this.update({ step: "verifying", state }),
          (device) => {
            this.monitorDevice(device.id);
            this.duplex = new Duplex(
              transport,
              (state) => {
                this.update({ step: "mutual", device, state, textOnly });
                const busy = [state.send.step, state.receive.step].some(
                  (s) => s === "transfer" || s === "checking",
                );
                this.limit(
                  busy ? 60 : 300,
                  busy
                    ? "传输长时间没有进展，已断开连接。"
                    : "连接空闲超过 5 分钟，已断开。",
                );
              },
              textOnly,
            );
          },
        );
      } else if (this.direction !== "both")
        this.pipe = new FilePipe(
          transport,
          this.direction,
          this.label,
          this.showFile,
        );
    };
    let controls = Promise.resolve();
    let pending = 0;
    dc.onmessage = (event) => {
      if (this.signal.aborted) return;
      if (this.duplex) {
        void this.duplex.incoming(event.data).catch(this.fail);
        return;
      }
      if (this.gate) {
        const frame: unknown = event.data;
        if (typeof frame !== "string" || frame.length > 256 || ++pending > 2)
          return this.fail(null);
        // A ready acknowledgement may follow a proof before Web Crypto resolves.
        controls = controls
          .then(() => this.gate?.incoming(frame))
          .catch(this.fail);
        return;
      }
      if (!this.pipe || this.finished) {
        this.fail(null);
        return;
      }
      void this.pipe.incoming(event.data).catch(this.fail);
    };
    dc.onopen = connected;
    if (dc.readyState === "open") connected();
  };
  private async requestManual(packet: string, code?: string) {
    return new Promise<string>((resolve, reject) => {
      const abort = () => reject(new TransferError("已取消手动配对。"));
      this.signal.addEventListener("abort", abort, { once: true });
      this.manualResponse = (data) => {
        this.signal.removeEventListener("abort", abort);
        this.manualResponse = undefined;
        resolve(data);
      };
      this.showManual(true, packet, code);
    });
  }
  private showManual(owner: boolean, packet: string, code?: string) {
    this.limit(PAIR_TTL, "手动连接信息已过期，请重新生成。");
    this.update({
      step: "manual",
      owner,
      packet: manualPacket(owner ? "offer" : "answer", packet),
      code,
      expires: Date.now() + PAIR_TTL * 1000,
    });
  }
  answerManually(input: string) {
    const packet = readManual("answer", input);
    if (!packet) return this.warn("请粘贴完整的回应密文。");
    this.warn("");
    this.manualResponse?.(packet);
  }

  private async prepareLink(
    owner: boolean,
    identity: PendingKey | undefined,
    other: DeviceSetup,
    offer: string,
    answer: string,
  ) {
    const record =
      this.known ?? (await sharedDeviceKey(identity!, other.publicKey!, owner));
    const transcript = await digestText(JSON.stringify([offer, answer]));
    this.signal.throwIfAborted();
    this.link = {
      id: record.id,
      key: record.key,
      ...(record.rendezvousKey ? { rendezvousKey: record.rendezvousKey } : {}),
      client: other.client,
      newDevice: !this.known,
      transcript,
      owner,
    };
  }

  async start(opts: Options) {
    try {
      this.update({ step: "preparing" });
      const creator = "create" in opts;
      this.creator = creator;
      const manual = opts.manual !== undefined && opts.manual !== false;
      if (this.client === "desktop" && !manual)
        throw new TransferError("桌面工作台请使用手动交换。");
      const code = opts.device ? "" : creator ? newToken() : opts.join;
      if (opts.device) this.known = await loadDevice(opts.device.id);
      const slot = Math.floor(Date.now() / RENDEZVOUS_WINDOW_MS);
      const roomId =
        this.known && !manual
          ? await rendezvousRoomId(this.known, slot)
          : this.known?.id;
      let keys = this.known
        ? signaling(roomId!, this.known.key)
        : await invitation(code);
      this.signal.throwIfAborted();
      this.id = keys.id;
      const peer = (this.peer = new RTCPeerConnection({ iceServers: [] }));
      peer.oniceconnectionstatechange = () => {
        if (peer.iceConnectionState === "failed") this.fail(null);
      };
      peer.ondatachannel = (event) => this.attach(event.channel);
      const base = { id: this.id, actor: this.actor };
      this.limit(30, networkHint);
      if (creator) {
        const direction = (this.direction = opts.create);
        if (
          direction !== "both" &&
          (this.known || manual || this.client === "android")
        )
          throw Error();
        const both = direction === "both";
        const identity =
          both && !this.known ? await createDeviceKey() : undefined;
        this.attach(
          peer.createDataChannel(both ? deviceLabel : channelLabel, {
            ordered: true,
          }),
        );
        const offer = await local(peer, this.signal);
        const packet = await keys.seal(
          "offer",
          both
            ? {
                direction,
                sdp: offer,
                client: this.client,
                publicKey: identity?.publicKey,
              }
            : { direction, sdp: offer },
        );
        this.signal.throwIfAborted();
        let response: string;
        if (manual) {
          response = await this.requestManual(packet, code || undefined);
        } else {
          this.leaveRoom = true;
          await this.http({ ...base, op: "open", packet });
          this.limit(PAIR_TTL, "配对已过期，请重新发起。");
          this.update(
            this.known
              ? { step: "reconnect", device: opts.device! }
              : {
                  step: "invitation",
                  code,
                  expires: Date.now() + PAIR_TTL * 1000,
                  direction,
                },
          );
          response = await this.answer();
        }
        const answer = await keys.read("answer", response);
        this.signal.throwIfAborted();
        if (
          (answer.direction === "both") !== both ||
          (!both && answer.direction === direction)
        )
          throw Error();
        this.update({ step: "connecting" });
        this.limit(24, networkHint);
        if (answer.direction === "both") {
          if (answer.replyTo !== (await digestText(packet))) throw Error();
          await this.prepareLink(true, identity, answer, packet, response);
        } else this.label = await pairingLabel(offer, answer.sdp);
        await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
        this.forget();
      } else {
        let packet: string;
        if (manual) {
          packet = readManual("offer", opts.manual!);
          if (!packet) throw new TransferError("请粘贴完整的邀请密文。");
        } else {
          this.leaveRoom = true;
          let response: PairResponse;
          try {
            response = await this.http({ ...base, op: "join" });
          } catch (err) {
            if (
              !(err instanceof RequestFailure) ||
              err.status !== 404 ||
              !this.known?.rendezvousKey
            )
              throw err;
            const prevId = await rendezvousRoomId(this.known, slot - 1);
            this.id = prevId;
            base.id = prevId;
            keys = signaling(prevId, this.known.key);
            response = await this.http({ ...base, op: "join" });
          }
          if (response.state !== "offer") throw Error();
          packet = response.packet;
        }
        const offer = await keys.read("offer", packet);
        this.signal.throwIfAborted();
        this.update({ step: "connecting" });
        if (
          offer.direction !== "both" &&
          (this.known || manual || this.client === "android")
        )
          throw new TransferError(
            "此邀请用于一次性文件。请在系统浏览器中加入，或重新生成设备密钥邀请。",
          );
        const direction = (this.direction =
          offer.direction === "both"
            ? "both"
            : offer.direction === "send"
              ? "receive"
              : "send");
        await peer.setRemoteDescription({ type: "offer", sdp: offer.sdp });
        const answer = await local(peer, this.signal);
        let response: string;
        if (offer.direction === "both") {
          const identity = this.known ? undefined : await createDeviceKey();
          response = await keys.seal("answer", {
            direction: "both",
            sdp: answer,
            client: this.client,
            publicKey: identity?.publicKey,
            replyTo: await digestText(packet),
          });
          await this.prepareLink(false, identity, offer, packet, response);
        } else {
          this.label = await pairingLabel(offer.sdp, answer);
          response = await keys.seal("answer", {
            direction: offer.direction === "send" ? "receive" : "send",
            sdp: answer,
          });
        }
        this.signal.throwIfAborted();
        if (manual) this.showManual(false, response);
        else {
          this.limit(24, networkHint);
          await this.http({ ...base, op: "answer", packet: response });
        }
      }
    } catch (err) {
      if (opts.device && err instanceof RequestFailure && err.status === 404)
        this.fail(
          new TransferError(
            "没有找到待加入的连接。请一端先发起，另一端再加入。若已撤销，请重新配对。",
          ),
        );
      else this.fail(err);
    }
  }

  private run(action: (pipe: FilePipe | Duplex) => void) {
    const pipe = this.duplex ?? this.pipe;
    if (!pipe || this.signal.aborted || this.finished) return;
    try {
      action(pipe);
    } catch (e) {
      this.fail(e);
    }
  }
  confirm() {
    this.run((pipe) => {
      if (pipe instanceof FilePipe) pipe.confirm();
    });
  }
  confirmDevice(name: string) {
    void this.gate?.confirm(name).catch(this.fail);
  }
  next() {
    this.run((pipe) => {
      if (pipe instanceof Duplex) pipe.next();
    });
  }
  choose(file: File) {
    this.warn("");
    this.run((pipe) => {
      void pipe.choose(file).catch((e) => {
        if (!this.signal.aborted)
          this.warn(e instanceof TransferError ? e.message : "读取文件失败。");
      });
    });
  }
  clear() {
    this.run((pipe) => pipe.clear());
  }
  offer() {
    this.run((pipe) => pipe.offer());
  }
  respond(yes: boolean) {
    this.run((pipe) => pipe.respond(yes));
  }
}
