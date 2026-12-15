import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

// 在首次打开页面时分配工作区。之后并发的地图、收藏和历史请求共享同一身份。
// API 客户端仍可独立使用原有工作区请求头和 Set-Cookie 契约。
export function proxy(req: NextRequest) {
  const name = "omnikit_cid";
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(req.cookies.get(name)?.value ?? "")) {
    return NextResponse.next();
  }
  const id = "wk_" + randomUUID().replaceAll("-", "").slice(0, 24);
  req.cookies.set(name, id);
  const response = NextResponse.next({ request: { headers: req.headers } });
  response.cookies.set(name, id, {
    path: "/", sameSite: "lax", httpOnly: true, maxAge: 31536000,
    secure: req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https",
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/", "/hub", "/map", "/discover", "/windows-bench", "/jimi-master", "/console", "/andmore", "/wanjiqi"],
};
