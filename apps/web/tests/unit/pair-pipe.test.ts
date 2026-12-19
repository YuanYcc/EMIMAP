import { describe, it, expect, vi } from "vitest";
import { FilePipe, type FileStep } from "@/lib/transfer/pipe";
import { CHUNK } from "@/lib/transfer/file";

const file = () => new File([new Uint8Array(2 * CHUNK + 5)], "读数.json");
function pair() {
  const left: (string | ArrayBuffer)[] = [],
    right: (string | ArrayBuffer)[] = [];
  const controller = new AbortController();
  const drain = vi.fn(async () => {});
  const transport = { drain, signal: controller.signal };
  const seen: FileStep[] = [],
    received: FileStep[] = [];
  const sender = new FilePipe(
    { ...transport, send: (data) => left.push(data) },
    "send",
    "A001 10FE",
    (step) => seen.push(step),
  );
  const receiver = new FilePipe(
    { ...transport, send: (data) => right.push(data) },
    "receive",
    "A001 10FE",
    (step) => received.push(step),
  );
  const match = async () => {
    sender.confirm();
    await receiver.incoming(left.shift());
    receiver.confirm();
    await sender.incoming(right.shift());
  };
  const offer = async () => {
    await match();
    await sender.choose(file());
    sender.offer();
    await receiver.incoming(left.shift());
  };
  return {
    left,
    right,
    sender,
    receiver,
    seen,
    received,
    offer,
    match,
    controller,
    drain,
  };
}
describe("直传必须双方确认再发送，校验后才成功", () => {
  it("配对和接收分步授权，留在本机的文件可以重选或拒收", async () => {
    const p = pair();
    p.sender.confirm();
    p.sender.confirm();
    await p.sender.choose(file());
    expect(p.left).toHaveLength(1);
    expect(p.left[0]).not.toContain("读数");
    await p.receiver.incoming(p.left.shift());
    await expect(p.receiver.incoming(new ArrayBuffer(1))).rejects.toThrow();
    p.receiver.confirm();
    await p.sender.incoming(p.right.shift());
    await p.sender.choose(file());
    expect(p.left).toHaveLength(0);
    p.sender.clear();
    p.sender.offer();
    expect(p.left).toHaveLength(0);
    await p.sender.choose(file());
    p.sender.offer();
    await p.receiver.incoming(p.left.shift());
    p.receiver.respond(false);
    await p.sender.incoming(p.right.shift());
    expect(p.seen.at(-1)?.step).toBe("declined");
    expect(p.left).toHaveLength(0);
    expect(p.received.at(-1)?.step).toBe("declined");
  });
  it("双向握手、背压、字节重组和最终回执", async () => {
    const p = pair();
    await p.offer();
    p.receiver.respond(true);
    await p.sender.incoming(p.right.shift());
    expect(p.drain).toHaveBeenCalledTimes(3);
    expect(p.seen.at(-1)?.step).toBe("transfer");
    for (const chunk of p.left) await p.receiver.incoming(chunk);
    const result = p.received.at(-1);
    if (result?.step !== "delivered") throw Error("no file");
    expect(await result.file?.arrayBuffer()).toEqual(
      await file().arrayBuffer(),
    );
    await p.sender.incoming(p.right.shift());
    expect(p.seen.at(-1)?.step).toBe("delivered");
  });
  it("发送途中取消，发送端不会显示已送达", async () => {
    const p = pair();
    await p.offer();
    p.receiver.respond(true);
    p.drain
      .mockResolvedValueOnce()
      .mockImplementationOnce(async () => p.controller.abort());
    await p.sender.incoming(p.right.shift());
    expect(p.left).toHaveLength(1);
    expect(p.seen.at(-1)?.step).toBe("transfer");
    expect(p.received.at(-1)?.step).toBe("transfer");
  });
  it("意外回执、重复控制消息、未授权分块不接收", async () => {
    const p = pair();
    await p.offer();
    for (const data of [
      '{"type":"received"}',
      '{"type":"verified"}',
      null,
      {},
      "a".repeat(3000),
      new ArrayBuffer(100),
    ]) {
      await expect(p.sender.incoming(data)).rejects.toThrow();
      await expect(p.receiver.incoming(data)).rejects.toThrow();
    }
    expect(p.left).toHaveLength(0);
    expect(p.right).toHaveLength(0);
  });
});
