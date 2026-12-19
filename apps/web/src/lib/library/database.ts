import type { Entry } from "./model";

const channelName = "emimap.library";
export function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(channelName, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("entries", {
        keyPath: "id",
      });
      store.createIndex("updatedAt", "updatedAt");
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("blocked"));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

// 首页只读取最近的几个标题，避免载入整个资料库的正文和导入校验代码。
export type Recent = Pick<Entry, "id" | "project" | "title">;
export async function recentLibrary(limit = 3) {
  const db = await openLibrary();
  return new Promise<Recent[]>((resolve, reject) => {
    const tx = db.transaction("entries");
    const cursor = tx
      .objectStore("entries")
      .index("updatedAt")
      .openCursor(null, "prev");
    const rows: Recent[] = [];
    cursor.onsuccess = () => {
      const current = cursor.result;
      if (!current) return;
      const { id, project, title } = current.value;
      if (
        typeof id === "string" &&
        /^[a-f0-9]{32}$/.test(id) &&
        typeof project === "string" &&
        project.length <= 60 &&
        typeof title === "string" &&
        title.length <= 180
      )
        rows.push({ id, project, title });
      if (rows.length < limit) current.continue();
    };
    tx.oncomplete = () => resolve(rows);
    tx.onabort = () => reject(tx.error);
  }).finally(() => db.close());
}

export function notifyLibrary() {
  window.dispatchEvent(new Event(channelName));
  // 只发失效通知，不在标签页间广播资料内容。旧浏览器在切回前台时重读。
  try {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage("changed");
    channel.close();
  } catch {
    /* 事务已经提交，广播失败不影响保存结果。 */
  }
}

export function watchLibrary(read: () => void) {
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(channelName);
    channel.onmessage = read;
  } catch {
    /* 页面可见时再次检查。 */
  }
  const visible = () => {
    if (!document.hidden) read();
  };
  document.addEventListener("visibilitychange", visible);
  window.addEventListener(channelName, read);
  window.addEventListener("pageshow", read);
  return () => {
    channel?.close();
    document.removeEventListener("visibilitychange", visible);
    window.removeEventListener(channelName, read);
    window.removeEventListener("pageshow", read);
  };
}
