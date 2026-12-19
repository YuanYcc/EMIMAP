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
type Purpose = "offer" | "answer";
type Setup = { direction: Direction; sdp: string };
const additional = (purpose: Purpose) => utf8.encode("EMIMAP/1/" + purpose);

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
  return {
    id,
    async seal(purpose: Purpose, setup: Setup) {
      const text = utf8.encode(JSON.stringify(setup));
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
        (data?.direction !== "send" && data?.direction !== "receive") ||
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
