import {
  CHUNK,
  checkTextFile,
  prepareFile,
  readMeta,
  Receiver,
  TransferError,
  type FileMeta,
  type FileOffer,
} from "./file";
import type { Direction } from "./protection";

export type FileStep =
  | { step: "verify"; label: string; local: boolean; remote: boolean }
  | { step: "select" | "hash" }
  | { step: "review" | "approval" | "checking"; meta: FileMeta }
  | { step: "transfer"; meta: FileMeta; done: number }
  | { step: "delivered"; meta: FileMeta; file?: Blob; elapsed: number }
  | { step: "declined" };

export type Transport = {
  send: (data: string | ArrayBuffer) => void;
  drain: () => Promise<void>;
  signal: AbortSignal;
};

// One pipe carries one file in one direction. Incoming
// control messages are never used as HTML, URLs, or download triggers.
export class FilePipe {
  private selection?: FileOffer;
  private reader?: Receiver;
  private current: FileStep;
  private started = 0;
  private allSent = false;
  constructor(
    private readonly io: Transport,
    private readonly direction: Direction,
    label: string | { deviceConfirmed: true },
    private readonly emit: (state: FileStep) => void,
    private readonly textOnly = false,
  ) {
    this.current =
      typeof label === "string"
        ? { step: "verify", label, local: false, remote: false }
        : { step: "select" };
    emit(this.current);
  }

  private set(state: FileStep) {
    if (this.io.signal.aborted) return;
    this.current = state;
    this.emit(state);
  }
  private send(type: string, meta?: FileMeta) {
    this.io.send(JSON.stringify({ type, meta }));
  }
  private verified(side: "local" | "remote") {
    if (this.current.step !== "verify" || this.current[side]) this.invalid();
    const state = { ...this.current, [side]: true };
    this.set(state.local && state.remote ? { step: "select" } : state);
  }
  confirm() {
    if (this.current.step !== "verify" || this.current.local) return;
    this.send("verified");
    this.verified("local");
  }

  async choose(file: File) {
    if (this.direction !== "send" || this.current.step !== "select") return;
    this.set({ step: "hash" });
    try {
      const selection = await prepareFile(file, this.textOnly);
      if (this.io.signal.aborted) return;
      this.selection = selection;
      this.set({ step: "review", meta: selection.meta });
    } catch (e) {
      this.set({ step: "select" });
      throw e instanceof TransferError
        ? e
        : new TransferError("读取文件失败，请重新选择。");
    }
  }
  clear() {
    if (this.current.step === "review") {
      this.selection = undefined;
      this.set({ step: "select" });
    }
  }
  offer() {
    if (this.current.step !== "review" || !this.selection) return;
    const meta = this.selection.meta;
    this.set({ step: "approval", meta });
    this.send("file", meta);
  }
  respond(yes: boolean) {
    if (this.current.step !== "approval" || this.direction !== "receive")
      return;
    if (!yes) {
      this.send("declined");
      this.set({ step: "declined" });
      return;
    }
    const meta = this.current.meta;
    // Allocate the receive buffer only after the user accepts its name/size.
    this.reader = new Receiver(meta);
    this.started = performance.now();
    this.set({ step: "transfer", meta, done: 0 });
    this.send("accepted");
  }

  private invalid(): never {
    throw new TransferError("收到与当前步骤不符的数据，已结束连接。");
  }
  private progress(meta: FileMeta, done: number) {
    if (this.current.step !== "transfer") this.invalid();
    const pct = (n: number) => Math.floor((100 * n) / meta.size);
    if (pct(done) !== pct(this.current.done))
      this.set({ step: "transfer", meta, done });
  }
  private async write() {
    if (!this.selection) this.invalid();
    const { meta, bytes } = this.selection;
    this.started = performance.now();
    this.set({ step: "transfer", meta, done: 0 });
    for (let offset = 0; offset < bytes.byteLength; offset += CHUNK) {
      await this.io.drain();
      if (this.io.signal.aborted) return;
      const chunk = bytes.slice(offset, offset + CHUNK);
      this.io.send(chunk);
      this.progress(meta, offset + chunk.byteLength);
    }
    this.allSent = true;
    this.selection = undefined;
  }
  private async read(bytes: ArrayBuffer) {
    if (!this.reader || this.current.step !== "transfer") this.invalid();
    const meta = this.current.meta;
    const done = this.reader.append(bytes);
    this.progress(meta, done);
    if (done === meta.size) {
      this.set({ step: "checking", meta });
      const file = await this.reader.finish(this.textOnly);
      this.reader = undefined;
      if (this.io.signal.aborted) return;
      this.send("received");
      this.set({
        step: "delivered",
        meta,
        file,
        elapsed: performance.now() - this.started,
      });
    }
  }

  async incoming(data: unknown) {
    if (this.io.signal.aborted) return;
    if (data instanceof ArrayBuffer) return this.read(data);
    if (typeof data !== "string" || data.length > 1024) this.invalid();
    let frame: unknown;
    try {
      frame = JSON.parse(data);
    } catch {
      this.invalid();
    }
    if (!frame || typeof frame !== "object" || !("type" in frame))
      this.invalid();
    if (frame.type === "verified") {
      this.verified("remote");
    } else if (this.direction === "receive") {
      if (
        this.current.step !== "select" ||
        frame.type !== "file" ||
        !("meta" in frame)
      )
        this.invalid();
      const meta = readMeta(frame.meta);
      if (this.textOnly) checkTextFile(meta);
      this.set({ step: "approval", meta });
    } else if (this.current.step === "approval") {
      if (frame.type === "accepted") return this.write();
      if (frame.type !== "declined") this.invalid();
      this.selection = undefined;
      this.set({ step: "declined" });
    } else if (
      this.current.step === "transfer" &&
      frame.type === "received" &&
      this.allSent
    ) {
      this.set({
        step: "delivered",
        meta: this.current.meta,
        elapsed: performance.now() - this.started,
      });
    } else this.invalid();
  }
}
