import { headers } from "next/headers";
import type { ClientPlatform } from "@omnikit/shared";

export async function clientPlatform(): Promise<ClientPlatform> {
  if (process.env.EMIMAP_DESKTOP === "1") return "desktop";
  const h = await headers();
  const ua = h.get("user-agent") ?? "";
  if (/EMIMAPAndroid\//.test(ua)) return "android";
  return h.get("sec-ch-ua-mobile") === "?1" ||
    /Android|Mobile|iPad|iPhone|iPod/i.test(ua)
    ? "mobile"
    : "web";
}
