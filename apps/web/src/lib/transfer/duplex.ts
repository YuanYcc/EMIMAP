import { TransferError } from "./file";
import { FilePipe, type FileStep, type Transport } from "./pipe";
import type { Direction } from "./protection";

export type Both = { send: FileStep; receive: FileStep };

// The two directions may progress independently, including simultaneous
// transfers. A receiver explicitly releases its one-file slot before reuse.
export class Duplex {
  private state: Both = {
    send: { step: "select" },
    receive: { step: "select" },
  };
  private sender: FilePipe;
  private receiver: FilePipe;
  constructor(
    private readonly io: Transport,
    private readonly emit: (state: Both) => void,
    private readonly textOnly = false,
  ) {
    this.sender = this.make("send");
    this.receiver = this.make("receive");
  }
  private make(direction: Direction) {
    return new FilePipe(
      this.io,
      direction,
      { deviceConfirmed: true },
      (step) => {
        this.state = { ...this.state, [direction]: step };
        this.emit(this.state);
      },
      this.textOnly,
    );
  }
  choose(file: File) {
    return this.sender.choose(file);
  }
  clear() {
    this.sender.clear();
  }
  offer() {
    this.sender.offer();
  }
  respond(yes: boolean) {
    this.receiver.respond(yes);
  }
  get received() {
    const file = this.state.receive;
    return file.step === "delivered" ? file : undefined;
  }
  next() {
    if (
      this.io.signal.aborted ||
      !["declined", "delivered"].includes(this.state.receive.step)
    )
      return;
    this.receiver = this.make("receive");
    this.io.send(JSON.stringify({ type: "next" }));
  }
  async incoming(data: unknown) {
    if (this.io.signal.aborted) return;
    if (data instanceof ArrayBuffer) return this.receiver.incoming(data);
    if (typeof data === "string" && data.length <= 1024) {
      const type = JSON.parse(data)?.type;
      if (type === "file") return this.receiver.incoming(data);
      if (type === "accepted" || type === "declined" || type === "received")
        return this.sender.incoming(data);
      if (
        type === "next" &&
        ["declined", "delivered"].includes(this.state.send.step)
      ) {
        this.sender = this.make("send");
        return;
      }
    }
    throw new TransferError("收发顺序异常，已结束连接。");
  }
}
