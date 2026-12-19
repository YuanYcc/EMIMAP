import { describe, expect, it } from "vitest";
import {
  CHUNK,
  MAX_FILE,
  prepareFile,
  Receiver,
  validateFile,
  readMeta,
} from "@/lib/transfer/file";
import {
  invitation,
  newToken,
  pairingLabel,
  readCode,
  sha256,
} from "@/lib/transfer/protection";
const origin = "https://workspace.example";
const sdp =
  "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 UDP 1 host.local 50002 typ host\r\n";
describe("直传凭据和收件边界", () => {
  it("链接只认本站，支持手动分组，不能识别成别的站点或带查询参数的链接", () => {
    const code = newToken();
    const link = origin + "/wanjiqi#pair=" + code;
    expect(readCode(link, origin)).toBe(code);
    expect(readCode(code.match(/.{4}/g)!.join("-").toUpperCase(), origin)).toBe(
      code,
    );
    for (const invalid of [
      link.replace("workspace", "foreign"),
      link + "x",
      link.replace("#pair", "?pair"),
      link.replace("/wanjiqi", "/map"),
      code.slice(1),
    ])
      expect(readCode(invalid, origin)).toBe("");
  });
  it("标准 Web Crypto 在不同浏览器间按用途传递连接描述，错误密钥或损坏数据不可用", async () => {
    const key = newToken();
    const source = await invitation(key),
      peer = await invitation(key);
    const setup = { direction: "send" as const, sdp };
    expect(peer.id).toBe(source.id);
    const msg = await source.seal("offer", setup);
    expect(msg).not.toContain(key);
    expect(msg).not.toContain("host.local");
    expect(await source.seal("offer", setup)).not.toBe(msg);
    expect(await peer.read("offer", msg)).toEqual(setup);
    await expect(peer.read("answer", msg)).rejects.toThrow();
    await expect(
      (await invitation(newToken())).read("offer", msg),
    ).rejects.toThrow();
    await expect(peer.read("offer", msg.slice(0, -12))).rejects.toThrow();
    for (const extra of [
      "m=video 9 UDP/TLS/RTP/SAVPF 96\r\n",
      "a=candidate:2 1 UDP 1 remote.example 5 typ relay\r\n",
    ])
      await expect(
        peer.read(
          "offer",
          await source.seal("offer", { ...setup, sdp: sdp + extra }),
        ),
      ).rejects.toThrow();
    expect(await pairingLabel("a", "b")).toMatch(/^[A-F0-9]{4} [A-F0-9]{4}$/);
    expect(await pairingLabel("a", "b")).not.toBe(await pairingLabel("b", "a"));
  });
  it("文件名与大小对两端同时生效", async () => {
    expect(() => validateFile("项目资料·第 1 版.JSON", MAX_FILE)).not.toThrow();
    for (const name of [
      "启动.exe",
      "../file.txt",
      ".JSON",
      "COM1.jpg",
      "demo\u202eexe.txt",
      "a\n.txt",
      " A.txt",
      "C:\\temp.pdf",
      "图".repeat(80) + ".png",
    ])
      expect(() => validateFile(name, 1)).toThrow();
    for (const n of [-2, 0, 0.1, NaN, MAX_FILE + 1])
      expect(() => validateFile("a.txt", n)).toThrow();
    expect(() =>
      readMeta({ name: "a.txt", size: 1, digest: "missing" }),
    ).toThrow();
  });
  it("按边界分块传送，通过完整性校验才提供二进制下载", async () => {
    for (const size of [1, CHUNK - 1, CHUNK, CHUNK + 1, MAX_FILE]) {
      const bytes = new Uint8Array(size);
      bytes[0] = 101;
      bytes[size - 1] = 239;
      const { meta } = await prepareFile(new File([bytes], "数据.json"));
      const receiver = new Receiver(meta);
      for (let n = 0; n < size; n += CHUNK)
        expect(receiver.append(bytes.buffer.slice(n, n + CHUNK))).toBe(
          Math.min(n + CHUNK, size),
        );
      const file = await receiver.finish();
      expect(file.type).toBe("application/octet-stream");
      expect(await sha256(await file.arrayBuffer())).toBe(meta.digest);
      expect(() => receiver.append(new ArrayBuffer(1))).toThrow();
    }
  });
  it("未收完、分块过长、分块过短或内容损坏均不能导出", async () => {
    const { meta } = await prepareFile(new File(["test"], "test.txt"));
    const receiver = new Receiver(meta);
    expect(() => receiver.append(new ArrayBuffer(1))).toThrow();
    expect(() => receiver.append(new ArrayBuffer(5))).toThrow();
    await expect(receiver.finish()).rejects.toThrow();
    receiver.append(new ArrayBuffer(meta.size));
    await expect(receiver.finish()).rejects.toThrow();
  });
});
