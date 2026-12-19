import { requestData, RequestFailure } from "@/lib/client/api";
import {
  PAIR_API,
  PAIR_TTL,
  type PairCommand,
  type PairResponse,
} from "./contract";
import {
  invitation,
  newToken,
  pairingLabel,
  type Direction,
} from "./protection";
import { FilePipe, type FileStep } from "./pipe";
import { TransferError } from "./file";

export type View =
  | { step: "preparing" }
  | { step: "invitation"; code: string; expires: number; direction: Direction }
  | { step: "connecting" }
  | { step: "paired"; direction: Direction; state: FileStep }
  | { step: "failed"; message: string };

const networkHint =
  "未能直连。请让两台设备接入同一可信网络，保持页面在前台，检查访客网络隔离或浏览器限制。不会改用服务器转发。";
const channelLabel = "emimap.file.v1";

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
  private direction?: Direction;
  private label = "";
  private leaveRoom = false;
  private finished = false;
  private pipe?: FilePipe;
  constructor(
    private readonly emit: (v: View) => void,
    private readonly warn: (message: string) => void,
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
        : networkHint;
    this.update({ step: "failed", message });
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
    if (!this.direction || this.signal.aborted || this.finished) return;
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
      dc.label !== channelLabel ||
      !dc.ordered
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
      if (this.signal.aborted || this.pipe) return;
      if (!this.direction || !this.label) {
        this.fail(null);
        return;
      }
      this.forget();
      this.pipe = new FilePipe(
        {
          send: (data) => {
            if (typeof data === "string") dc.send(data);
            else dc.send(data);
          },
          drain: () => drain(dc, this.signal),
          signal: this.signal,
        },
        this.direction,
        this.label,
        this.showFile,
      );
    };
    dc.onmessage = (event) => {
      if (!this.pipe || this.finished) {
        this.fail(null);
        return;
      }
      void this.pipe.incoming(event.data).catch(this.fail);
    };
    dc.onopen = connected;
    if (dc.readyState === "open") connected();
  };
  async start(opts: { create: Direction } | { join: string }) {
    try {
      this.update({ step: "preparing" });
      const creator = "create" in opts;
      const code = creator ? newToken() : opts.join;
      const keys = await invitation(code);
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
        this.attach(peer.createDataChannel(channelLabel, { ordered: true }));
        const offer = await local(peer, this.signal);
        const packet = await keys.seal("offer", { direction, sdp: offer });
        this.leaveRoom = true;
        await this.http({ ...base, op: "open", packet });
        this.limit(PAIR_TTL, "配对码已过期，请重新创建。");
        this.update({
          step: "invitation",
          code,
          expires: Date.now() + PAIR_TTL * 1000,
          direction,
        });
        const answer = await keys.read("answer", await this.answer());
        this.signal.throwIfAborted();
        if (answer.direction === direction) throw Error();
        this.update({ step: "connecting" });
        this.limit(24, networkHint);
        this.label = await pairingLabel(offer, answer.sdp);
        await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
        this.forget();
      } else {
        this.leaveRoom = true;
        const response = await this.http({ ...base, op: "join" });
        if (response.state !== "offer") throw Error();
        const offer = await keys.read("offer", response.packet);
        this.signal.throwIfAborted();
        this.update({ step: "connecting" });
        const direction = (this.direction =
          offer.direction === "send" ? "receive" : "send");
        await peer.setRemoteDescription({ type: "offer", sdp: offer.sdp });
        const answer = await local(peer, this.signal);
        this.label = await pairingLabel(offer.sdp, answer);
        const packet = await keys.seal("answer", { direction, sdp: answer });
        this.limit(24, networkHint);
        await this.http({ ...base, op: "answer", packet });
      }
    } catch (err) {
      this.fail(err);
    }
  }

  private run(action: (pipe: FilePipe) => void) {
    if (!this.pipe || this.signal.aborted || this.finished) return;
    try {
      action(this.pipe);
    } catch (e) {
      this.fail(e);
    }
  }
  confirm() {
    this.run((pipe) => pipe.confirm());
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
