import { MAX_PACKET } from "./contract";

const utf8 = new TextEncoder();
const hex = (data: ArrayBuffer) =>
  Array.from(new Uint8Array(data), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
export const newToken = () =>
  hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
export async function sha256(data: ArrayBuffer) {
  return hex(await crypto.subtle.digest("SHA-256", data));
}
export function readCode(value: string, origin: string) {
  let input = value.trim();
  if (/^https?:\/\//i.test(input)) {
    try {
      const url = new URL(input);
      if (
        url.origin !== origin ||
        url.pathname !== "/wanjiqi" ||
        url.search ||
        url.username ||
        url.password ||
        !url.hash.startsWith("#pair=")
      )
        return "";
      input = url.hash.slice(6);
    } catch {
      return "";
    }
  }
  const code = input.replace(/[\s-]/g, "").toLowerCase();
  return /^[a-f0-9]{32}$/.test(code) ? code : "";
}

export type Direction = "send" | "receive";
export type Purpose = "offer" | "answer";
export const deviceLabels = {
  browser: "电脑浏览器",
  phone: "手机浏览器",
  android: "Android 工作台",
  desktop: "桌面工作台",
};
export type DeviceKind = keyof typeof deviceLabels;
export type DeviceSetup = {
  direction: "both";
  sdp: string;
  client: DeviceKind;
  // Only first contact includes an ECDH public key. Answers bind the whole offer.
  publicKey?: string;
  replyTo?: string;
  issuedAt?: number;
};
export const MAX_LINKED_SIGNAL_AGE_MS = 5 * 60 * 1000;
type Setup = { direction: Direction; sdp: string } | DeviceSetup;
export const digestText = (text: string) => sha256(utf8.encode(text).buffer);
export function manualPacket(purpose: Purpose, packet: string) {
  return "EMIMAP/2/" + purpose + "." + packet;
}
export function readManual(purpose: Purpose, text: string) {
  const prefix = manualPacket(purpose, "");
  const input = text.trim();
  const packet = input.slice(prefix.length);
  return input.startsWith(prefix) &&
    packet.length >= 96 &&
    packet.length <= MAX_PACKET &&
    /^[a-zA-Z0-9+/]+={0,2}$/.test(packet)
    ? packet
    : "";
}

export async function invitation(code: string) {
  if (!/^[a-f0-9]{32}$/.test(code)) throw Error("code");
  const bytes = Uint8Array.from(code.match(/../g)!, (b) =>
    Number.parseInt(b, 16),
  );
  // Only the room identifier goes to the rendezvous service. A 128-bit random
  // invitation is passed to the other browser in a URL fragment or by hand.
  const id = await sha256(bytes.buffer);
  const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  return signaling(id, key, false);
}

export function signaling(id: string, key: CryptoKey, linked = true) {
  const additional = (purpose: Purpose) =>
    utf8.encode(
      (linked ? "EMIMAP/2/linked/" + id + "/" : "EMIMAP/1/") + purpose,
    );
  return {
    id,
    async seal(purpose: Purpose, setup: Setup) {
      const payload =
        linked && setup.direction === "both"
          ? { ...setup, issuedAt: setup.issuedAt ?? Date.now() }
          : setup;
      const text = utf8.encode(JSON.stringify(payload));
      if (text.length > 17500) throw Error("oversized description");
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: additional(purpose) },
        key,
        text,
      );
      const raw = new Uint8Array(iv.byteLength + body.byteLength);
      raw.set(iv);
      raw.set(new Uint8Array(body), iv.byteLength);
      return btoa(String.fromCharCode(...raw));
    },
    async read(purpose: Purpose, packet: string): Promise<Setup> {
      if (typeof packet !== "string" || packet.length > MAX_PACKET)
        throw Error("invalid packet");
      const raw = Uint8Array.from(atob(packet), (ch) => ch.charCodeAt(0));
      const plain = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: raw.subarray(0, 12),
          additionalData: additional(purpose),
        },
        key,
        raw.subarray(12),
      );
      const data = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(plain),
      );
      const sdp = data?.sdp;
      // Use the platform's WebRTC parser. Only one data channel transport is
      // allowed, with host candidates and no audio/video negotiation.
      if (
        (data?.direction !== "send" &&
          data?.direction !== "receive" &&
          data?.direction !== "both") ||
        typeof sdp !== "string" ||
        !/^v=0\r?\n/.test(sdp) ||
        (sdp.match(/^m=/gm) ?? []).length !== 1 ||
        !/^m=application\s+\d+\s+(?:UDP\/)?DTLS\/SCTP\s+(?:webrtc-datachannel|\d+)\r?$/m.test(
          sdp,
        ) ||
        sdp
          .split(/\r?\n/)
          .some(
            (line) =>
              line.startsWith("a=candidate:") &&
              !/\styp host(?:\s|$)/.test(line),
          )
      )
        throw Error("invalid data session");
      if (data.direction === "both") {
        if (
          typeof data.client !== "string" ||
          !Object.hasOwn(deviceLabels, data.client) ||
          (linked
            ? data.publicKey !== undefined
            : typeof data.publicKey !== "string" ||
              !/^[a-zA-Z0-9+/]{87}=$/.test(data.publicKey)) ||
          (purpose === "offer"
            ? data.replyTo !== undefined
            : typeof data.replyTo !== "string" ||
              !/^[a-f0-9]{64}$/.test(data.replyTo))
        )
          throw Error("invalid device description");
        if (linked && data.issuedAt !== undefined) {
          if (
            typeof data.issuedAt !== "number" ||
            !Number.isFinite(data.issuedAt) ||
            Math.abs(Date.now() - data.issuedAt) > MAX_LINKED_SIGNAL_AGE_MS
          )
            throw Error("stale device description");
        }
        return {
          direction: "both",
          sdp,
          client: data.client,
          publicKey: data.publicKey,
          replyTo: data.replyTo,
          ...(typeof data.issuedAt === "number"
            ? { issuedAt: data.issuedAt }
            : {}),
        };
      }
      if (linked) throw Error("invalid device direction");
      return { direction: data.direction, sdp };
    },
  };
}

// Both browsers show a short matching label for the two session descriptions.
// This helps spot a mix-up. Authorization always requires both confirmations.
export async function pairingLabel(offer: string, answer: string) {
  const digest = await sha256(
    utf8.encode(JSON.stringify([offer, answer])).buffer,
  );
  return (digest.slice(0, 4) + " " + digest.slice(4, 8)).toUpperCase();
}
