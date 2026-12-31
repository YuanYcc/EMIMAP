import type { SavedTrip } from "./trip-draft";

const database = "emimap.trips";
export const tripLimit = 30;

export class TripStorageError extends Error {}

// One transaction checks the revision and commits the replacement. A second
// tab cannot replace a newer edit or recreate a deleted trip by accident.
function transaction<T>(
  mode: IDBTransactionMode,
  run: (
    store: IDBObjectStore,
    finish: (result: T) => void,
    fail: (message: string) => void,
  ) => void,
) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    let blocked = false;
    open.onupgradeneeded = () => {
      const store = open.result.createObjectStore("trips", {
        keyPath: ["scope", "id"],
      });
      store.createIndex("scope", "scope");
    };
    open.onerror = () => reject(open.error);
    open.onblocked = () => {
      blocked = true;
      reject(new TripStorageError("请关闭旧版地图标签页，再重试。"));
    };
    open.onsuccess = () => {
      const db = open.result;
      if (blocked) return db.close();
      try {
        const tx = db.transaction("trips", mode);
        let value: T;
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(tx.error);
        run(
          tx.objectStore("trips"),
          (result) => {
            value = result;
          },
          (message) => {
            reject(new TripStorageError(message));
            tx.abort();
          },
        );
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export const readTrips = (scope: string) =>
  transaction<unknown[]>("readonly", (store, finish) => {
    const request = store.index("scope").getAll(scope, tripLimit);
    request.onsuccess = () => finish(request.result);
  });

type Write =
  | {
      kind: "save";
      previous?: SavedTrip;
      data: Pick<SavedTrip, "name" | "plan" | "timeline">;
    }
  | { kind: "delete"; previous: SavedTrip };

function uniqueId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function writeTrip(scope: string, change: Write) {
  const previous = change.previous;
  const next =
    change.kind === "save"
      ? {
          ...change.data,
          id: previous?.id ?? uniqueId(),
          revision: uniqueId(),
          updatedAt: Date.now(),
        }
      : undefined;
  await transaction<void>("readwrite", (store, finish, fail) => {
    if (previous) {
      const key = [scope, previous.id];
      const get = store.get(key);
      get.onsuccess = () => {
        if (get.result?.revision !== previous.revision)
          return fail(
            "这条行程已在其他页面更新或删除。请重新读取，或把当前编辑另存为新行程。",
          );
        if (next) store.put({ ...next, scope });
        else store.delete(key);
        finish();
      };
    } else {
      const count = store.index("scope").count(scope);
      count.onsuccess = () => {
        if (count.result >= tripLimit)
          return fail(
            "本机已保存 " + tripLimit + " 条行程。请先删除不用的行程。",
          );
        store.add({ ...next, scope });
        finish();
      };
    }
  });
  window.dispatchEvent(new Event(database));
  try {
    const channel = new BroadcastChannel(database);
    channel.postMessage("changed");
    channel.close();
  } catch {
    // The write is committed. Pages without BroadcastChannel recheck on focus.
  }
  return next;
}

// The home page needs only a count. Keep itinerary contents, names and
// revision IDs out of cross-tab messages, HTTP requests and navigation URLs.
export function watchTrips(scope: string, update: (count: number) => void) {
  let revision = 0;
  const read = () => {
    if (document.hidden) return;
    const token = ++revision;
    transaction<number>("readonly", (store, finish) => {
      const count = store.index("scope").count(scope);
      count.onsuccess = () => finish(count.result);
    }).then(
      (count) => {
        if (token === revision) update(count);
      },
      () => {
        if (token === revision) update(0);
      },
    );
  };
  read();
  const stop = watchTripChanges(read);
  return () => {
    revision++;
    stop();
  };
}

export function watchTripChanges(read: () => void) {
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(database);
    channel.onmessage = read;
  } catch {}
  window.addEventListener(database, read);
  window.addEventListener("pageshow", read);
  document.addEventListener("visibilitychange", read);
  return () => {
    channel?.close();
    window.removeEventListener(database, read);
    window.removeEventListener("pageshow", read);
    document.removeEventListener("visibilitychange", read);
  };
}
