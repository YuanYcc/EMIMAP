import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { getCacheStore } from "@/lib/cache/store";
import { isAdmin } from "@/lib/admin/session";

const NAME = "emimap_news_pass";
const TTL = 12 * 3600;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const sessionKey = (s: string) => "news:pass:" + hash(s);

function hashes() {
  return new Set((process.env.NEWS_AI_ALLOWLIST ?? "").split(",").map(s => s.trim().toLowerCase()).filter(s=>/^[a-f0-9]{64}$/.test(s)));
}
export function checkInvitation(invite: string) {
  if (invite.length < 20 || invite.length > 200) return null;
  const key = hash(invite);
  return hashes().has(key) ? key : null;
}
export async function activatePass(invite: string) {
  const id = checkInvitation(invite);
  if (!id) return false;
  const token = randomBytes(32).toString("hex");
  const jar = await cookies();
  const old = jar.get(NAME)?.value;
  const store = getCacheStore();
  if (old) await store.del(sessionKey(old));
  await store.set(sessionKey(token), id, TTL);
  jar.set(NAME, token, { httpOnly:true, sameSite:"strict", secure:process.env.NODE_ENV === "production", maxAge:TTL, path:"/" });
  return true;
}
export async function revokePass() {
  const jar = await cookies();
  const token = jar.get(NAME)?.value;
  jar.delete(NAME);
  if (token) await getCacheStore().del(sessionKey(token)).catch(()=>{});
}
export async function newsPrincipal() {
  if (await isAdmin()) return "admin";
  const token = (await cookies()).get(NAME)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const id = await getCacheStore().get<string>(sessionKey(token)).catch(()=>null);
  return id && hashes().has(id) ? id : null;
}

export function hostedModel() {
  const provider = process.env.NEWS_AI_PROVIDER === "gemini" ? "gemini" : "openai";
  const configured = provider === "gemini" ? process.env.GEMINI_API_KEY?.trim() : process.env.OPENAI_API_KEY?.trim();
  return configured ? provider : null;
}

function perDay(raw:string|undefined, fallback:number) {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n>=1 && n<=10000 ? n : fallback;
}
export async function takeNewsBudget(principal:string) {
  const store = getCacheStore();
  const day = new Date().toISOString().slice(0,10);
  const limit = (id:string, max:number) => store.checkRateLimit("news:ai:" + day + ":" + id, max,86400);
  const individual = await limit(principal,perDay(process.env.NEWS_AI_DAILY_PER_USER,12));
  return individual.allowed && (await limit("total",perDay(process.env.NEWS_AI_DAILY_TOTAL,100))).allowed;
}
