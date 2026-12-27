import { describe, expect, it, vi } from "vitest";
import {
  confirmation,
  createDeviceKey,
  fingerprint,
  RENDEZVOUS_WINDOW_MS,
  rendezvousRoomId,
  sharedDeviceKey,
  verifyConfirmation,
  type Link,
} from "@/lib/transfer/device-key";
import { deviceName, type DeviceRecord } from "@/lib/transfer/devices";
import { DeviceGate, type Verification } from "@/lib/transfer/gate";
import {
  digestText,
  invitation,
  manualPacket,
  MAX_LINKED_SIGNAL_AGE_MS,
  newToken,
  readManual,
  signaling,
} from "@/lib/transfer/protection";
import { MAX_PACKET } from "@/lib/transfer/contract";

const sdp =
  "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 UDP 1 local.local 50002 typ host\r\n";
async function relationship() {
  const a = await createDeviceKey(),
    b = await createDeviceKey();
  const common = { transcript: await digestText(newToken()), newDevice: true };
  const host: Link = {
    ...(await sharedDeviceKey(a, b.publicKey, true)),
    ...common,
    client: "phone",
    owner: true,
  };
  const guest: Link = {
    ...(await sharedDeviceKey(b, a.publicKey, false)),
    ...common,
    client: "browser",
    owner: false,
  };
  return { a, b, host, guest };
}

describe("本机设备密钥与加密信令", () => {
  it("两端独立生成密钥，不可导出，按配对区分，确认绑定角色和当前握手", async () => {
    const { a, b, host, guest } = await relationship();
    expect(a.publicKey).not.toEqual(b.publicKey);
    expect(host.id).toEqual(guest.id);
    expect(host.id).not.toEqual((await relationship()).host.id);
    expect(fingerprint(host.transcript)).toMatch(
      /^[0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4}$/,
    );
    for (const key of [a.privateKey, b.privateKey, host.key, guest.key]) {
      expect(key.extractable).toBe(false);
      await expect(crypto.subtle.exportKey("jwk", key)).rejects.toThrow();
    }
    await expect(sharedDeviceKey(a, a.publicKey, true)).rejects.toThrow();
    await expect(sharedDeviceKey(a, "invalid", true)).rejects.toThrow();
    const proof = await confirmation(host);
    await verifyConfirmation(guest, proof);
    expect(await confirmation(host)).not.toBe(proof);
    await expect(verifyConfirmation(host, proof)).rejects.toThrow();
    await expect(
      verifyConfirmation(
        { ...guest, transcript: await digestText("other") },
        proof,
      ),
    ).rejects.toThrow();
    await expect(verifyConfirmation(guest, proof.slice(1))).rejects.toThrow();
  });
  it("邀请和重连分别验证内容、方向、密钥和手动传递格式", async () => {
    const { a, b, host, guest } = await relationship();
    const initial = await invitation(newToken());
    const setup = { direction: "both", sdp, client: "desktop" } as const;
    const introduction = { ...setup, publicKey: a.publicKey };
    const packet = await initial.seal("offer", introduction);
    expect(await initial.read("offer", packet)).toMatchObject(introduction);
    expect(packet).not.toContain(a.publicKey);
    const answer = {
      ...setup,
      client: "phone" as const,
      publicKey: b.publicKey,
      replyTo: await digestText(packet),
    };
    const reply = await initial.seal("answer", answer);
    expect(await initial.read("answer", reply)).toMatchObject(answer);
    await expect(
      initial.read("offer", await initial.seal("offer", answer)),
    ).rejects.toThrow();
    await expect(
      initial.read("answer", await initial.seal("answer", introduction)),
    ).rejects.toThrow();
    await expect(
      initial.read("offer", await initial.seal("offer", setup)),
    ).rejects.toThrow();
    const left = signaling(host.id, host.key);
    const right = signaling(guest.id, guest.key);
    const reconnect = await left.seal("offer", setup);
    expect(await right.read("offer", reconnect)).toMatchObject(setup);
    await expect(right.read("offer", packet)).rejects.toThrow();
    await expect(right.read("answer", reconnect)).rejects.toThrow();
    await expect(
      right.read("offer", await left.seal("offer", introduction)),
    ).rejects.toThrow();
    await expect(
      right.read("offer", await left.seal("offer", { direction: "send", sdp })),
    ).rejects.toThrow();
    const handoff = manualPacket("offer", packet);
    expect(readManual("offer", "  " + handoff + "\n")).toBe(packet);
    expect(readManual("answer", handoff)).toBe("");
    for (const bad of [
      "",
      packet,
      manualPacket("offer", "A".repeat(MAX_PACKET + 1)),
      handoff + "?",
    ])
      expect(readManual("offer", bad)).toBe("");
  });
  it("别名只允许非空单行文本", () => {
    expect(deviceName("  书房电脑 ")).toBe("书房电脑");
    for (const invalid of [" ", "一\n二", "a\u202Eb", "X".repeat(37)])
      expect(() => deviceName(invalid)).toThrow();
  });
  it("派生不可导出的轮换会面房间 ID，并拒绝过期或超前的重连信令", async () => {
    const { host, guest } = await relationship();
    expect(host.rendezvousKey).toBeDefined();
    expect(guest.rendezvousKey).toBeDefined();
    expect(host.rendezvousKey!.extractable).toBe(false);
    expect(guest.rendezvousKey!.extractable).toBe(false);
    await expect(
      crypto.subtle.exportKey("jwk", host.rendezvousKey!),
    ).rejects.toThrow();
    expect(RENDEZVOUS_WINDOW_MS).toBeGreaterThan(0);
    const roomA = await rendezvousRoomId(host, 100);
    const roomB = await rendezvousRoomId(guest, 100);
    const roomNext = await rendezvousRoomId(host, 101);
    expect(roomA).toBe(roomB);
    expect(roomA).not.toBe(host.id);
    expect(roomA).not.toBe(roomNext);

    const sender = signaling(roomA, host.key, true);
    const receiver = signaling(roomA, guest.key, true);
    const fresh = await sender.seal("offer", {
      direction: "both",
      sdp,
      client: "browser",
    });
    expect(await receiver.read("offer", fresh)).toMatchObject({
      direction: "both",
      client: "browser",
    });
    const staleOld = await sender.seal("offer", {
      direction: "both",
      sdp,
      client: "browser",
      issuedAt: Date.now() - MAX_LINKED_SIGNAL_AGE_MS - 1000,
    });
    await expect(receiver.read("offer", staleOld)).rejects.toThrow("stale");
    const staleFuture = await sender.seal("offer", {
      direction: "both",
      sdp,
      client: "browser",
      issuedAt: Date.now() + MAX_LINKED_SIGNAL_AGE_MS + 1000,
    });
    await expect(receiver.read("offer", staleFuture)).rejects.toThrow("stale");
  });
});

function endpoint(link: Link) {
  const controller = new AbortController();
  const messages: string[] = [];
  const status: Verification[] = [];
  const connected = vi.fn();
  const saved = {
    id: link.id,
    name: "手机",
    createdAt: 1,
    client: link.client,
    key: link.key,
  };
  const storage = {
    load: vi.fn(async (_id: string) => saved),
    save: vi.fn(async (_row: DeviceRecord) => {}),
    remove: vi.fn(async (_id: string) => {}),
  };
  const gate = new DeviceGate(
    {
      signal: controller.signal,
      drain: async () => {},
      send: (data) => messages.push(String(data)),
    },
    link,
    link.newDevice ? undefined : saved,
    (value) => status.push(value),
    connected,
    storage,
  );
  const send = (other: { gate: DeviceGate }) =>
    other.gate.incoming(messages.shift()!);
  return { gate, status, connected, storage, messages, send, controller };
}

describe("配对需两次明确授权并核实本机存储", () => {
  it("一次单方确认不会保存密钥或开始传输，双方确认且存储成功后才开放", async () => {
    const { host, guest } = await relationship();
    const a = endpoint(host),
      b = endpoint(guest);
    await a.gate.confirm("手机");
    await a.gate.confirm("重复");
    expect(a.messages).toHaveLength(1);
    expect(a.messages[0]).not.toContain("手机");
    await a.send(b);
    expect(b.status.at(-1)).toMatchObject({ remote: true, local: false });
    expect(a.storage.save).not.toHaveBeenCalled();
    expect(b.storage.save).not.toHaveBeenCalled();
    await b.gate.confirm("电脑");
    await b.send(a);
    expect(a.storage.save).toHaveBeenCalledTimes(1);
    expect(b.storage.save).toHaveBeenCalledTimes(1);
    expect(a.connected).not.toHaveBeenCalled();
    expect(b.connected).not.toHaveBeenCalled();
    await a.send(b);
    await b.send(a);
    expect(a.connected).toHaveBeenCalledWith(
      expect.objectContaining({ name: "手机" }),
    );
    expect(b.connected).toHaveBeenCalledWith(
      expect.objectContaining({ name: "电脑" }),
    );
    expect(a.connected.mock.calls[0]?.[0]).not.toHaveProperty("key");
    a.controller.abort();
    b.controller.abort();
    expect(a.storage.remove).not.toHaveBeenCalled();
    expect(b.storage.remove).not.toHaveBeenCalled();
  });
  it("不接收提前发送的文件或确认，持久化失败后取消对端尚未完成的配对", async () => {
    const { host, guest } = await relationship();
    const a = endpoint(host),
      b = endpoint(guest);
    for (const data of [
      { type: "device-ready" },
      { type: "device-confirm", proof: "x" },
      { type: "file" },
    ])
      await expect(a.gate.incoming(JSON.stringify(data))).rejects.toThrow();
    await Promise.all([a.gate.confirm("手机"), b.gate.confirm("电脑")]);
    b.storage.save.mockRejectedValueOnce(Error("quota"));
    await b.send(a);
    await expect(a.send(b)).rejects.toThrow("quota");
    a.controller.abort();
    b.controller.abort();
    expect(a.storage.remove).toHaveBeenCalledWith(host.id);
    expect(b.storage.remove).not.toHaveBeenCalled();
    expect(a.connected).not.toHaveBeenCalled();
  });
  it("重连确认时重新读取本机记录，已撤销则失败，不会重新写入", async () => {
    const { host, guest } = await relationship();
    const a = endpoint({ ...host, newDevice: false }),
      b = endpoint({ ...guest, newDevice: false });
    a.storage.load.mockRejectedValueOnce(Error("revoked"));
    await Promise.all([a.gate.confirm("手机"), b.gate.confirm("电脑")]);
    await a.send(b);
    await expect(b.send(a)).rejects.toThrow("revoked");
    a.controller.abort();
    b.controller.abort();
    for (const side of [a, b]) {
      expect(side.connected).not.toHaveBeenCalled();
      expect(side.storage.load).toHaveBeenCalledTimes(1);
      expect(side.storage.save).not.toHaveBeenCalled();
      expect(side.storage.remove).not.toHaveBeenCalled();
    }
  });
});
