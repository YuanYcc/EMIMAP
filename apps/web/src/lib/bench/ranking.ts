import {
  challengeSchema,
  rowsSchema,
  savedSchema,
  type Submission,
} from "./protocol";

type Action = "challenge" | "list" | "publish";
type Packet = { ok: boolean; status: number; body?: unknown };
async function call(
  server: string,
  action: Action,
  payload?: Submission,
  signal?: AbortSignal,
) {
  let packet: Packet;
  if (server) {
    if (!window.emimapDesktop) throw new Error("桌面连接未就绪。");
    try {
      packet = await window.emimapDesktop.requestRanking(
        server,
        action,
        payload,
      );
    } catch {
      throw new Error("客户端未能连接指定服务，请检查服务地址。");
    }
  } else {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 12000);
    try {
      const res = await fetch(
        "/api/bench/" + (action === "challenge" ? "challenge" : "leaderboard"),
        {
          method: action === "list" ? "GET" : "POST",
          headers: payload ? { "Content-Type": "application/json" } : undefined,
          body: payload ? JSON.stringify(payload) : undefined,
          cache: "no-store",
          signal: controller.signal,
          redirect: "error",
        },
      );
      packet = {
        ok: res.ok,
        status: res.status,
        body: await res.json().catch(() => undefined),
      };
    } catch {
      throw new Error("无法访问榜单服务，仍可在本机测试。");
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  if (!packet.ok)
    throw new Error(
      packet.status === 429
        ? "操作频繁，请稍后再试。"
        : packet.status === 409
          ? "成绩已提交，请刷新榜单。"
          : packet.status === 422
            ? "本次挑战过期或校验失败，请重新测试。"
            : packet.status === 400
              ? "提交内容无效。"
              : "榜单服务暂不可用，仍可运行本地测试。",
    );
  return packet.body;
}
function valid<T>(result: { success: true; data: T } | { success: false }): T {
  if (!result.success) throw new Error("榜单服务数据格式不符，请检查版本。");
  return result.data;
}
export const issueChallenge = async (url: string, signal?: AbortSignal) =>
  valid(
    challengeSchema.safeParse(await call(url, "challenge", undefined, signal)),
  );
export const fetchRanking = async (url: string, signal?: AbortSignal) =>
  valid(rowsSchema.safeParse(await call(url, "list", undefined, signal)));
export const submitResult = async (
  url: string,
  payload: Submission,
  signal?: AbortSignal,
) => valid(savedSchema.safeParse(await call(url, "publish", payload, signal)));
