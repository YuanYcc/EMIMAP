import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

const pages = new Set([
  "/",
  "/hub",
  "/map",
  "/discover",
  "/windows-bench",
  "/jimi-master",
  "/console",
  "/library",
  "/andmore",
  "/wanjiqi",
  "/downloads",
]);

// 桌面服务只监听回环地址。此密钥每次启动重新生成，只在主进程为受信任的本机请求附加。
function allowedDesktopRequest(req: NextRequest) {
  const secret = process.env.EMIMAP_DESKTOP_TOKEN;
  const host = req.headers.get("host");
  const actual = req.headers.get("x-emimap-desktop");
  if (
    !secret ||
    !actual ||
    !/^[a-f0-9]{64}$/.test(secret) ||
    !/^[a-f0-9]{64}$/.test(actual)
  )
    return false;
  if (host !== "127.0.0.1:" + process.env.PORT) return false;
  const origin = req.headers.get("origin");
  if (origin && origin !== "http://" + host) return false;
  return timingSafeEqual(Buffer.from(secret), Buffer.from(actual));
}

export function proxy(req: NextRequest) {
  if (process.env.EMIMAP_DESKTOP === "1" && !allowedDesktopRequest(req))
    return new NextResponse(null, {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    });
  // 在首次打开页面时分配工作区。并发的地图、收藏和历史请求共享同一身份。
  // API 客户端仍可独立使用原有工作区请求头和 Set-Cookie 契约。
  if (!pages.has(req.nextUrl.pathname)) return NextResponse.next();
  const name = "omnikit_cid";
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(req.cookies.get(name)?.value ?? ""))
    return NextResponse.next();
  const id = "wk_" + randomUUID().replaceAll("-", "").slice(0, 24);
  req.cookies.set(name, id);
  const response = NextResponse.next({ request: { headers: req.headers } });
  response.cookies.set(name, id, {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    maxAge: 31536000,
    secure:
      req.nextUrl.protocol === "https:" ||
      req.headers.get("x-forwarded-proto") === "https",
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
