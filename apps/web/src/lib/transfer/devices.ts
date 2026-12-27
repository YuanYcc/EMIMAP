import { type DeviceKey } from "./device-key";
import { TransferError } from "./file";
import { deviceLabels, type DeviceKind } from "./protection";

export type Device = {
  id: string;
  name: string;
  createdAt: number;
  client: DeviceKind;
};
export type DeviceRecord = Device & DeviceKey;
export const MAX_DEVICES = 12;
const database = "emimap-direct-devices";
const storeName = "peers";
const updates = "emimap:direct:devices";
const unavailable = () =>
  new TransferError(
    "无法访问本机密钥库。请允许此站点使用 IndexedDB，或使用一次性传输。",
  );

export function deviceName(name: string) {
  const trimmed = name.trim();
  if (
    !trimmed ||
    trimmed.length > 36 ||
    /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(trimmed)
  )
    throw new TransferError("请输入 1 至 36 个字符的单行设备名。");
  return trimmed;
}
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    let blocked = false;
    request.onupgradeneeded = () =>
      request.result.createObjectStore(storeName, { keyPath: "id" });
    request.onblocked = () => {
      blocked = true;
      reject(unavailable());
    };
    request.onerror = () => reject(unavailable());
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  run: (
    store: IDBObjectStore,
    done: (value: T) => void,
    fail: (reason: TransferError) => void,
  ) => void,
) {
  const db = await open().catch(() => {
    throw unavailable();
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      let result: T;
      let error: TransferError | undefined;
      tx.onabort = () => reject(error ?? unavailable());
      tx.oncomplete = () => resolve(result);
      const fail = (reason: TransferError) => {
        error = reason;
        tx.abort();
      };
      run(
        tx.objectStore(storeName),
        (value) => {
          result = value;
        },
        fail,
      );
    });
  } catch (e) {
    throw e instanceof TransferError ? e : unavailable();
  } finally {
    db.close();
  }
}

function summary(row: DeviceRecord): Device {
  const { id, name, createdAt, client } = row;
  if (
    !/^[a-f0-9]{64}$/.test(id) ||
    typeof name !== "string" ||
    !Number.isFinite(createdAt) ||
    !Object.hasOwn(deviceLabels, client)
  )
    throw unavailable();
  return { id, name: deviceName(name), createdAt, client };
}
function validKey(key: CryptoKey) {
  return (
    key instanceof CryptoKey &&
    !key.extractable &&
    key.type === "secret" &&
    key.algorithm.name === "AES-GCM" &&
    (key.algorithm as AesKeyAlgorithm).length === 256 &&
    key.usages.includes("encrypt") &&
    key.usages.includes("decrypt")
  );
}

function validRendezvousKey(key: unknown): key is CryptoKey {
  return (
    key instanceof CryptoKey &&
    !key.extractable &&
    key.type === "secret" &&
    key.algorithm.name === "HMAC" &&
    key.usages.includes("sign")
  );
}

export async function listDevices() {
  const rows = await transaction<DeviceRecord[]>("readonly", (store, done) => {
    const read = store.getAll(null, MAX_DEVICES);
    read.onsuccess = () => done(read.result);
  });
  // The UI never receives an export or raw key material.
  return rows.map(summary).sort((a, b) => b.createdAt - a.createdAt);
}
export async function loadDevice(id: string) {
  const row = await transaction<DeviceRecord | undefined>(
    "readonly",
    (store, done) => {
      const read = store.get(id);
      read.onsuccess = () => done(read.result);
    },
  );
  if (
    !row ||
    row.id !== id ||
    !validKey(row.key) ||
    (row.rendezvousKey !== undefined && !validRendezvousKey(row.rendezvousKey))
  )
    throw new TransferError("本机已撤销或无法使用这把密钥，请重新配对。");
  return {
    ...summary(row),
    key: row.key,
    ...(row.rendezvousKey ? { rendezvousKey: row.rendezvousKey } : {}),
  };
}
export async function rememberDevice(row: DeviceRecord) {
  const info = summary(row);
  if (
    !validKey(row.key) ||
    (row.rendezvousKey !== undefined && !validRendezvousKey(row.rendezvousKey))
  )
    throw unavailable();
  await transaction<void>("readwrite", (store, done, fail) => {
    const count = store.count();
    count.onsuccess = () => {
      if (count.result >= MAX_DEVICES)
        return fail(
          new TransferError("本机最多记住 12 台设备，请先撤销不再使用的设备。"),
        );
      try {
        // Store a structured-cloned, non-extractable Web Crypto key, never JSON.
        store.add({
          ...info,
          key: row.key,
          ...(row.rendezvousKey ? { rendezvousKey: row.rendezvousKey } : {}),
        });
        const read = store.get(row.id);
        read.onsuccess = () =>
          validKey(read.result?.key) &&
          (row.rendezvousKey === undefined ||
            validRendezvousKey(read.result?.rendezvousKey))
            ? done()
            : fail(unavailable());
      } catch {
        fail(unavailable());
      }
    };
  });
  notify();
}
export async function revokeDevice(id: string) {
  await transaction<void>("readwrite", (store, done) => {
    store.delete(id).onsuccess = () => done();
  });
  notify();
}
function notify() {
  window.dispatchEvent(new Event(updates));
  try {
    const channel = new BroadcastChannel(updates);
    channel.postMessage("changed");
    channel.close();
  } catch {
    // Re-check on focus and during an active connection on older platforms.
  }
}
export function watchDevices(refresh: () => void) {
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(updates);
    channel.onmessage = refresh;
  } catch {
    /* BroadcastChannel is optional. */
  }
  window.addEventListener(updates, refresh);
  window.addEventListener("focus", refresh);
  return () => {
    window.removeEventListener(updates, refresh);
    window.removeEventListener("focus", refresh);
    channel?.close();
  };
}
