import { createHash, randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";

export const CLIENT_ID_COOKIE = "omnikit_cid";
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

/**
 * 为限流生成固定长度的来源 IP 摘要键。
 * 优先读取反向代理写入的 x-real-ip，其次取 x-forwarded-for 最右侧由代理追加的项。
 */
export async function resolveClientIpKey(req?: Request): Promise<string> {
  let headerBag: Headers | null = req?.headers ?? null;
  if (!headerBag) {
    try {
      headerBag = await headers();
    } catch {
      return "ip_direct";
    }
  }
  const realIp = headerBag.get("x-real-ip")?.trim();
  const forwarded = headerBag.get("x-forwarded-for");
  let rawIp = realIp || "";
  if (!rawIp && forwarded) {
    const parts = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    rawIp = parts.at(-1) || "";
  }
  if (!rawIp) return "ip_direct";
  return `ip_${createHash("sha256").update(rawIp).digest("hex").slice(0, 16)}`;
}

/**
 * 解析当前访客或原生桌面客户端的匿名工作区标识
 * 无需强制注册账号即可持久化个人收藏与自定义网址，同时严格校验格式防止注入。
 * Web 端优先使用 HttpOnly Cookie，避免伪造请求头覆盖浏览器工作区；桌面宿主由密钥保护仍允许请求头优先。
 */
export async function resolveClientWorkspaceId(req?: Request): Promise<{
  clientId: string;
  isNewCookie: boolean;
}> {
  const isDesktop = process.env.EMIMAP_DESKTOP === "1";
  let fromHeader: string | undefined;
  try {
    fromHeader = (await headers()).get("x-omnikit-client-id")?.trim();
  } catch {
    fromHeader = req?.headers.get("x-omnikit-client-id")?.trim();
  }
  if (isDesktop && fromHeader && SAFE_ID_PATTERN.test(fromHeader)) {
    return { clientId: fromHeader, isNewCookie: false };
  }

  let fromCookie: string | undefined;
  try {
    fromCookie = (await cookies()).get(CLIENT_ID_COOKIE)?.value?.trim();
  } catch {
    fromCookie = undefined;
  }
  if (fromCookie && SAFE_ID_PATTERN.test(fromCookie)) {
    return { clientId: fromCookie, isNewCookie: false };
  }

  if (fromHeader && SAFE_ID_PATTERN.test(fromHeader)) {
    return { clientId: fromHeader, isNewCookie: false };
  }

  return {
    clientId: `wk_${randomUUID().replace(/-/g, "").slice(0, 24)}`,
    isNewCookie: true,
  };
}

export function buildClientCookieHeader(clientId: string): string {
  const secure =
    process.env.NODE_ENV === "production" && process.env.EMIMAP_DESKTOP !== "1";
  const maxAge = 60 * 60 * 24 * 365; // 1 年有效期
  return (
    `${CLIENT_ID_COOKIE}=${clientId}; Path=/; Max-Age=${maxAge}; SameSite=Lax; HttpOnly` +
    (secure ? "; Secure" : "")
  );
}
