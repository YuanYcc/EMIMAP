import { describe, it, expect } from "vitest";
import { Duplex, type Both } from "@/lib/transfer/duplex";
import {
  CHUNK,
  decodeTextFile,
  prepareFile,
  Receiver,
  TEXT_LIMIT,
} from "@/lib/transfer/file";

function peer(android = false) {
  const controller = new AbortController();
  const messages: (string | ArrayBuffer)[] = [];
  const states: Both[] = [];
  const pipe = new Duplex(
    {
      signal: controller.signal,
      send: (frame) => messages.push(frame),
      drain: async () => {},
    },
    (state) => states.push(state),
    android,
  );
  const send = async (other: { pipe: Duplex }) => {
    while (messages.length) await other.pipe.incoming(messages.shift());
  };
  return { pipe, controller, messages, send, state: () => states.at(-1)! };
}
const sample = (value: string) => new File([value], value + ".json");

describe("同一 WebRTC 通道双向互传", () => {
  it("两端能同时选择、授权和确认，接收端明确释放文件后才接收下一份", async () => {
    const a = peer(),
      b = peer();
    const x = new File([new Uint8Array(2 * CHUNK + 1)], "路线.geojson");
    await Promise.all([a.pipe.choose(x), b.pipe.choose(sample("读数"))]);
    expect(a.messages).toHaveLength(0);
    expect(b.messages).toHaveLength(0);
    a.pipe.offer();
    b.pipe.offer();
    await Promise.all([a.send(b), b.send(a)]);
    for (const p of [a, b]) {
      expect(p.state()).toMatchObject({
        send: { step: "approval" },
        receive: { step: "approval" },
      });
      expect(p.messages).toHaveLength(0);
      p.pipe.respond(true);
    }
    await Promise.all([
      a.pipe.incoming(b.messages.shift()),
      b.pipe.incoming(a.messages.shift()),
    ]);
    expect(a.messages).toHaveLength(3);
    expect(b.messages).toHaveLength(1);
    for (let i = 0; i < 2; i++) await Promise.all([a.send(b), b.send(a)]);
    for (const p of [a, b])
      expect(p.state()).toMatchObject({
        send: { step: "delivered" },
        receive: { step: "delivered" },
      });
    expect(await a.pipe.received?.file?.text()).toEqual("读数");
    expect(b.pipe.received?.file?.size).toBe(x.size);
    await b.pipe.choose(sample("不可覆盖"));
    b.pipe.offer();
    expect(b.messages).toHaveLength(0);
    a.pipe.next();
    await a.send(b);
    expect(a.pipe.received).toBeUndefined();
    expect(b.state()).toMatchObject({
      send: { step: "select" },
      receive: { step: "delivered" },
    });
    await b.pipe.choose(sample("下一份"));
    b.pipe.offer();
    await b.send(a);
    a.pipe.respond(false);
    await a.send(b);
    expect(b.state()).toMatchObject({
      send: { step: "declined" },
      receive: { step: "delivered" },
    });
    a.pipe.next();
    await a.send(b);
    expect(b.state().send.step).toBe("select");
  });
  it("不会用未经授权的控制帧重置状态，未确认前不接受二进制内容", async () => {
    const a = peer(),
      b = peer();
    for (const type of [
      "verified",
      "received",
      "accepted",
      "declined",
      "next",
      "device-ready",
      "invalid",
    ]) {
      await expect(a.pipe.incoming(JSON.stringify({ type }))).rejects.toThrow();
    }
    await expect(a.pipe.incoming("k".repeat(1025))).rejects.toThrow();
    await b.pipe.choose(sample("本地"));
    b.pipe.offer();
    await b.send(a);
    await expect(a.pipe.incoming(new ArrayBuffer(6))).rejects.toThrow();
    expect(a.state().receive.step).toBe("approval");
    a.controller.abort();
    await a.pipe.incoming(new ArrayBuffer(6));
    expect(a.pipe.received).toBeUndefined();
  });
  it("连续 64 轮小文件双向轮换，拒收和释放不会影响下一轮", async () => {
    const a = peer(),
      b = peer();
    for (let i = 0; i < 64; i++) {
      const sender = i % 2 ? a : b,
        receiver = i % 2 ? b : a;
      const value = "文件" + i;
      const accept = i % 3 !== 0;
      await sender.pipe.choose(sample(value));
      sender.pipe.offer();
      await sender.send(receiver);
      receiver.pipe.respond(accept);
      await receiver.send(sender);
      if (accept) {
        await sender.send(receiver);
        await receiver.send(sender);
        expect(await receiver.pipe.received?.file?.text()).toBe(value);
      }
      expect(sender.state().send.step).toBe(accept ? "delivered" : "declined");
      receiver.pipe.next();
      await receiver.send(sender);
      expect(sender.state().send.step).toBe("select");
      expect(receiver.pipe.received).toBeUndefined();
    }
  });
});

describe("Android 系统文档通道", () => {
  it("双方在接收授权前检查大小和扩展名，严格校验 UTF-8，保留 BOM 和换行", async () => {
    const p = peer(true);
    const max = await prepareFile(
      new File([new Uint8Array(TEXT_LIMIT)], "完整.geojson"),
      true,
    );
    expect(max.meta.size).toBe(TEXT_LIMIT);
    for (const [name, size] of [
      ["超限.json", TEXT_LIMIT + 1],
      ["图片.png", 3],
      ["文件.pdf", 1],
    ] as const) {
      await expect(
        p.pipe.choose(new File([new Uint8Array(size)], name)),
      ).rejects.toThrow(/8 MiB/);
      await expect(
        p.pipe.incoming(
          JSON.stringify({
            type: "file",
            meta: { name, size, digest: "a".repeat(64) },
          }),
        ),
      ).rejects.toThrow(/8 MiB/);
    }
    expect(p.state().receive.step).toBe("select");
    const text = "\uFEFF跨设备🚴\r\n";
    const offer = await prepareFile(new File([text], "骑行.ICS"), true);
    expect(decodeTextFile(offer.bytes)).toBe(text);
    const receiver = new Receiver(offer.meta);
    receiver.append(offer.bytes);
    const file = await receiver.finish(true);
    expect(decodeTextFile(await file.arrayBuffer())).toBe(text);
    const invalid = new File([new Uint8Array([255, 254, 253])], "编码.txt");
    await expect(p.pipe.choose(invalid)).rejects.toThrow(/UTF-8/);
    const binary = await prepareFile(invalid);
    const reject = new Receiver(binary.meta);
    reject.append(binary.bytes);
    await expect(reject.finish(true)).rejects.toThrow(/UTF-8/);
  });
});
