export class RequestFailure extends Error {
  constructor(
    message: string,
    readonly status = 0,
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
      throw new RequestFailure(
        message ||
          (response.status === 403
            ? "请检查访问权限"
            : "服务暂时不可用，请稍后重试"),
        response.status,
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
