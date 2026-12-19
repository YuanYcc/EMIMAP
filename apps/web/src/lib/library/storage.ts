import { notifyLibrary, openLibrary } from "./database";
import {
  entryKey,
  entrySchema,
  itemId,
  librarySchema,
  LibraryError,
  planImport,
  randomId,
  validateCapacity,
  type Entry,
} from "./model";

// IndexedDB 的 readwrite 事务在多个标签页间串行。读取、核对修订号和写入必须放在同一事务。
async function transact<T>(
  mode: IDBTransactionMode,
  operation: (rows: Entry[], store: IDBObjectStore) => T,
) {
  const db = await openLibrary();
  try {
    const result = await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("entries", mode);
      const store = tx.objectStore("entries");
      const request = store.getAll();
      let value: T;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error);
      request.onsuccess = () => {
        try {
          const rows = librarySchema.safeParse(request.result);
          if (!rows.success)
            throw new LibraryError("本机资料格式异常，原始记录已保留。");
          value = operation(rows.data, store);
        } catch (e) {
          tx.abort();
          reject(e);
        }
      };
    });
    if (mode === "readwrite") notifyLibrary();
    return result;
  } finally {
    db.close();
  }
}

export function listEntries() {
  return transact("readonly", (rows) =>
    rows.sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        b.updatedAt.localeCompare(a.updatedAt),
    ),
  );
}

export async function readEntry(id: string) {
  if (!itemId.safeParse(id).success) return;
  const db = await openLibrary();
  return new Promise<Entry | undefined>((resolve, reject) => {
    const request = db.transaction("entries").objectStore("entries").get(id);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const result = entrySchema.safeParse(request.result);
      if (result.success && result.data.id === id) resolve(result.data);
      else resolve(undefined);
    };
  }).finally(() => db.close());
}

const changed = () =>
  new LibraryError(
    "资料已在其他窗口更改或移除。当前修改未保存，请保留草稿并重新打开。",
  );
export function putEntry(input: Entry, previous?: Entry) {
  return transact("readwrite", (rows, store) => {
    const entry = entrySchema.parse(input);
    const existing = rows.find((r) => r.id === entry.id);
    if (
      previous
        ? existing?.revision !== previous.revision || previous.id !== entry.id
        : !!existing
    )
      throw changed();
    const key = entryKey(entry);
    const others = rows.filter((r) => r.id !== entry.id);
    if (others.some((r) => entryKey(r) === key))
      throw new LibraryError(
        "此项目已收录同一资料，可以在已有记录中补充备注，或换一个项目。",
      );
    validateCapacity([...others, entry]);
    entry.revision = randomId();
    store.put(entry);
    return entry;
  });
}

export function deleteEntry(entry: Entry) {
  return transact("readwrite", (rows, store) => {
    if (rows.find((r) => r.id === entry.id)?.revision !== entry.revision)
      throw changed();
    store.delete(entry.id);
  });
}

// 只提交用户在预览里确认的新增项。并发产生的重复项在提交时再次跳过。
export function mergeEntries(preview: Entry[]) {
  return transact("readwrite", (rows, store) => {
    const { additions } = planImport(rows, librarySchema.parse(preview));
    for (const row of additions) store.add({ ...row, revision: randomId() });
    return additions.length;
  });
}
