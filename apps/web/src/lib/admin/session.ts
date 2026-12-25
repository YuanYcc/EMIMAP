import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { cookies, headers } from "next/headers";
import { getCacheStore } from "@/lib/cache/store";
import { resolveClientIpKey } from "@/lib/session/client-id";

const COOKIE = "omnikit_admin_session";
const LIFETIME = 8 * 60 * 60;

function configuredPassword() {
  const password = process.env.ADMIN_PASSWORD;
  return password && password.length >= 16 ? password : null;
}

// 会话记录只存随机令牌的摘要；撤销、过期或更换管理员密码都使会话失效。
function sessionKey(token: string, password: string) {
  return (
    "admin:session:" +
    createHmac("sha256", password).update(token).digest("hex")
  );
}

// 本机服务的运维权限只由宿主提供，不能替代部署端的管理员账号，也不授予新闻 AI。
export async function canInspectService() {
  if (process.env.EMIMAP_DESKTOP !== "1") return isAdmin();
  const request = await headers();
  const token = process.env.EMIMAP_DESKTOP_TOKEN;
  const proof = request.get("x-emimap-desktop");
  if (
    !token ||
    !proof ||
    !/^[a-f0-9]{64}$/.test(token) ||
    !/^[a-f0-9]{64}$/.test(proof)
  )
    return false;
  return (
    request.get("host") === "127.0.0.1:" + process.env.PORT &&
    timingSafeEqual(Buffer.from(token), Buffer.from(proof))
  );
}

export async function isAdmin() {
  const token = (await cookies()).get(COOKIE)?.value;
  const password = configuredPassword();
  if (!password || !token || !/^[a-f0-9]{64}$/.test(token)) return false;
  return (
    (await getCacheStore()
      .get<string>(sessionKey(token, password))
      .catch(() => null)) === "Admin"
  );
}

export async function signInAdmin(username: string, suppliedPassword: string) {
  const password = configuredPassword();
  if (!password || username !== "Admin" || suppliedPassword.length > 1024)
    return false;
  const cache = getCacheStore();
  const ipKey = await resolveClientIpKey();
  if (
    !(await cache.checkRateLimit("admin:login:ip:" + ipKey, 12, 300)).allowed ||
    !(await cache.checkRateLimit("admin:login:global", 240, 300)).allowed
  )
    return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  if (!timingSafeEqual(digest(password), digest(suppliedPassword)))
    return false;
  const token = randomBytes(32).toString("hex");
  await cache.set(sessionKey(token, password), "Admin", LIFETIME);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: LIFETIME,
  });
  return true;
}

export async function signOutAdmin() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  const password = configuredPassword();
  jar.delete(COOKIE);
  if (token && password)
    await getCacheStore()
      .del(sessionKey(token, password))
      .catch(() => {});
}
