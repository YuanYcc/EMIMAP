import { digestText, type DeviceKind } from "./protection";

const utf8 = new TextEncoder();
const curve = { name: "ECDH", namedCurve: "P-256" } as const;
export type DeviceKey = {
  id: string;
  key: CryptoKey;
  rendezvousKey?: CryptoKey;
};
export type PendingKey = { privateKey: CryptoKey; publicKey: string };
export const RENDEZVOUS_WINDOW_MS = 5 * 60 * 1000;

export async function rendezvousRoomId(
  device: DeviceKey,
  slot = Math.floor(Date.now() / RENDEZVOUS_WINDOW_MS),
): Promise<string> {
  if (!device.rendezvousKey) return device.id;
  const mac = await crypto.subtle.sign(
    "HMAC",
    device.rendezvousKey,
    utf8.encode(`EMIMAP/2/room/${slot}`),
  );
  return Array.from(new Uint8Array(mac), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

// Generate a new relationship, never a reusable global device identifier.
export async function createDeviceKey(): Promise<PendingKey> {
  const { privateKey, publicKey } = await crypto.subtle.generateKey(
    curve,
    false,
    ["deriveBits"],
  );
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
  return { privateKey, publicKey: btoa(String.fromCharCode(...raw)) };
}

export async function sharedDeviceKey(
  local: PendingKey,
  remote: string,
  owner: boolean,
): Promise<DeviceKey> {
  if (remote === local.publicKey || !/^[A-Za-z0-9+/]{87}=$/.test(remote))
    throw Error("invalid peer");
  const pub = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(atob(remote), (x) => x.charCodeAt(0)),
    curve,
    false,
    [],
  );
  const keys = owner ? [local.publicKey, remote] : [remote, local.publicKey];
  const id = await digestText(JSON.stringify(["EMIMAP/2/device", ...keys]));
  const bytes = await crypto.subtle.deriveBits(
    { name: "ECDH", public: pub },
    local.privateKey,
    256,
  );
  try {
    const base = await crypto.subtle.importKey("raw", bytes, "HKDF", false, [
      "deriveKey",
    ]);
    const salt = utf8.encode(id);
    const key = await crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt,
        info: utf8.encode("EMIMAP/2/link"),
      },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    const rendezvousKey = await crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt,
        info: utf8.encode("EMIMAP/2/rendezvous"),
      },
      base,
      { name: "HMAC", hash: "SHA-256", length: 256 },
      false,
      ["sign"],
    );
    return { id, key, rendezvousKey };
  } finally {
    new Uint8Array(bytes).fill(0);
  }
}

export type Link = DeviceKey & {
  client: DeviceKind;
  newDevice: boolean;
  transcript: string;
  owner: boolean;
};
export const fingerprint = (hash: string) =>
  hash.slice(0, 12).toUpperCase().match(/.{4}/g)!.join(" ");

// A different authenticated context from signaling, bound to this exact
// offer/answer exchange and the role of the endpoint that confirmed it.
function proofContext(link: Link, owner: boolean) {
  return utf8.encode(
    JSON.stringify(["EMIMAP/2/confirm", link.transcript, owner]),
  );
}
export async function confirmation(link: Link) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const tag = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: proofContext(link, link.owner),
    },
    link.key,
    new Uint8Array(),
  );
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(tag)));
}
export async function verifyConfirmation(link: Link, proof: unknown) {
  if (typeof proof !== "string" || !/^[A-Za-z0-9+/]{38}==$/.test(proof))
    throw Error("invalid proof");
  const bytes = Uint8Array.from(atob(proof), (x) => x.charCodeAt(0));
  await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.subarray(0, 12),
      additionalData: proofContext(link, !link.owner),
    },
    link.key,
    bytes.subarray(12),
  );
}
