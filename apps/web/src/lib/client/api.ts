export class RequestFailure extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly retryAfterSeconds = 0,
  ) {
    super(message);
  }
}

/** 所有 JSON 页面请求共享的超时与错误处理。不要向用户回显代理返回的原始 HTML。 */
export async function requestData<T>(
  url: string,
  options: {
    body?: unknown;
    method?: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    timeout?: number;
  } = {},
): Promise<T> {
  const abort = new AbortController();
  const cancel = () => abort.abort();
  if (options.signal?.aborted) throw new RequestFailure("已取消");
  options.signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, options.timeout ?? 12000);
  try {
    const data =
      options.body === undefined ? undefined : JSON.stringify(options.body);
    const response = await fetch(url, {
      method: options.method || (data ? "POST" : "GET"),
      signal: abort.signal,
      cache: "no-store",
      redirect: "error",
      headers: {
        ...(data ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
      body: data,
    });
    const packet = await response.json().catch(() => null);
    if (!response.ok || !packet?.ok || !("data" in packet)) {
      const message =
        typeof packet?.error?.message === "string"
          ? packet.error.message.slice(0, 260)
          : "";
      const retry =
        response.status === 429 ? response.headers.get("Retry-After") : null;
      throw new RequestFailure(
        message ||
          (response.status === 403
            ? "请检查访问权限"
            : "服务暂时不可用，请稍后重试"),
        response.status,
        retry &&
          /^\d+$/.test(retry) &&
          Number.isSafeInteger(Number(retry) * 1000)
          ? Number(retry)
          : 0,
      );
    }
    return packet.data as T;
  } catch (error) {
    if (error instanceof RequestFailure) throw error;
    if (options.signal?.aborted) throw new RequestFailure("已取消");
    throw new RequestFailure(
      abort.signal.aborted ? "请求超时，请重试" : "连接失败，请检查网络后重试",
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", cancel);
  }
}
export function describeFailure(error: unknown) {
  return error instanceof RequestFailure ? error.message : "操作失败，请重试";
}

export function dateUTC(value?: string | null, short = false) {
  if (!value || !Number.isFinite(Date.parse(value))) return "未知时间";
  const iso = new Date(value).toISOString();
  return iso.slice(short ? 5 : 0, 16).replace("T", " ") + " UTC";
}

export function downloadText(
  filename: string,
  content: string,
  mime = "text/plain",
) {
  if (/EMIMAPAndroid\//.test(navigator.userAgent)) {
    // System WebView does not send blob: downloads to Android's download service.
    // Keep file contents in the page without granting the site a native bridge.
    const dialog = document.createElement("dialog");
    dialog.className = "em-dialog em-form-dialog";
    dialog.setAttribute("aria-label", "导出文本");
    const title = document.createElement("h2");
    title.textContent = "导出文本";
    const help = document.createElement("p");
    help.className = "em-note";
    help.textContent =
      "复制后请在本机文件编辑器中保存为 " +
      filename +
      "。剪贴板可能被其他应用读取。";
    const area = document.createElement("textarea");
    area.className = "em-control em-export-text";
    area.setAttribute("aria-label", "导出内容");
    area.readOnly = true;
    area.spellcheck = false;
    area.value = content;
    const actions = document.createElement("div");
    actions.className = "em-actions";
    const done = document.createElement("button");
    done.className = "em-btn";
    done.textContent = "关闭";
    done.onclick = () => dialog.close();
    const copy = document.createElement("button");
    copy.className = "em-btn em-primary";
    copy.textContent = "复制全文";
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(content);
        copy.textContent = "已复制";
      } catch {
        area.focus();
        area.select();
        help.textContent = "请长按已选文字并选择复制，保存为 " + filename;
      }
    };
    actions.append(done, copy);
    // Only clients that advertise the document picker handle this link.
    // The URL carries a one-use dialog identifier, never the text or a path.
    if (/\bEMIMAPFile\/1\b/.test(navigator.userAgent)) {
      const bytes = new Blob([content]).size;
      if (bytes > 0 && bytes <= 8 * 1024 * 1024) {
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
        dialog.dataset.emimapExport = id;
        Object.defineProperty(dialog, "readExport", {
          value: (start: number, size: number) => {
            if (!dialog.open) return null;
            if (start === -1) return [filename, content.length, bytes];
            if (
              !Number.isInteger(start) ||
              !Number.isInteger(size) ||
              start < 0 ||
              size < 2 ||
              size > 32768
            )
              return null;
            let end = Math.min(start + size, content.length);
            const last = content.charCodeAt(end - 1);
            if (end < content.length && last >= 0xd800 && last <= 0xdbff) end--;
            return content.slice(start, end);
          },
        });
        const save = document.createElement("a");
        save.href = "emimap-export://save/" + id;
        save.className = "em-btn em-primary";
        save.textContent = "保存为文件";
        copy.className = "em-btn";
        help.textContent =
          filename +
          " · " +
          Math.ceil(bytes / 1024) +
          " KiB。请在系统文件选择器中选择保存位置。复制的内容可能被其他应用读取。";
        actions.append(save);
      }
    }
    dialog.append(title, help, area, actions);
    document.body.append(dialog);
    dialog.onclose = () => dialog.remove();
    dialog.showModal();
    return;
  }
  const url = URL.createObjectURL(
    new Blob([content], { type: mime + ";charset=utf-8" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
