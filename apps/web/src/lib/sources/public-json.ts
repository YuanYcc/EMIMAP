import { createHash } from "node:crypto";
import { sourceAgent } from "@/lib/version";
import type { SourceReceipt, SourceIssue } from "@omnikit/shared";
import { getCacheStore, type CacheAdapter } from "@/lib/cache/store";
import { upstreamTransport, UpstreamTimeoutError, type SecureHttpsGetOptions, type SafeHttpsResponse } from "@/lib/http/safe-upstream";

export type PublicGet = (url: string, options?: SecureHttpsGetOptions) => Promise<SafeHttpsResponse>;

interface Options<T> {
  source: "Nominatim" | "Wikipedia" | "Open-Meteo" | "GitHub" | "npm" | "Steam";
  url: string;
  // 每个数据源各自校验 JSON 结构，丢弃多余字段后再缓存。
  parse: (obj: unknown) => T;
  ttl: number;
  staleTtl: number;
  budget: [number, number];
  refresh?: boolean;
  httpsGet?: PublicGet;
  cache?: CacheAdapter;
  accept?: string;
}
interface Snapshot<T> { value: T; at: number }
export interface Reading<T> { value: T | null; receipt: SourceReceipt }
interface Event extends SourceReceipt { at: string; durationMs: number }
const globals = globalThis as typeof globalThis & {
  __emimapPublicReads?: Map<string, Promise<Reading<unknown>>>;
  __emimapPublicEvents?: Event[];
};
const pending = globals.__emimapPublicReads ??= new Map();
const events = globals.__emimapPublicEvents ??= [];

export function sourceEvents() {
  return events.slice(0, 36);
}

const proxiedHosts = new Set(["api.open-meteo.com", "api.github.com", "registry.npmjs.org",
  "store.steampowered.com", "en.wikipedia.org", "zh.wikipedia.org", "globalvoices.org", "news.un.org", "nominatim.openstreetmap.org"]);

// 仅固定、不带凭据的公共数据源可选择遵循 Node 的企业网络代理。
// 模型、用户提供的 URL 和管理员配置的其他域名始终使用原有的地址固定传输。
export async function readPublic(url: string, headers: Record<string, string>, timeoutMs = 3800): Promise<SafeHttpsResponse> {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.username || target.password) throw new Error("invalid source");
  if (process.env.PUBLIC_DATA_USE_ENV_PROXY !== "1" || !proxiedHosts.has(target.host)) {
    return upstreamTransport.httpsGet(url, { headers, timeoutMs });
  }
  const response = await fetch(url, {
    headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs), credentials: "omit",
  });
  const body = await readLimitedText(response, 2 * 1024 * 1024);
  return { status: response.status, contentType: response.headers.get("content-type") || "", body };
}

export async function readLimitedText(response: Response, maxBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("上游响应过大");
      }
      chunks.push(value);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } finally { reader.releaseLock(); }
}

export function publicData<T>(options: Options<T>): Promise<Reading<T>> {
  const { source, url, httpsGet, cache } = options;
  const key = "public:v2:" + source + ":" + createHash("sha256").update(url).digest("hex");
  // 注入传输的离线测试不能污染生产缓存。
  if (httpsGet && !cache) return loadSnapshot(options, key);
  const current = pending.get(key);
  if (current) return current as Promise<Reading<T>>;
  const start = Date.now();
  const job = loadSnapshot(options, key)
    .then((reading) => {
      events.unshift({ ...reading.receipt, durationMs: Date.now() - start, at: new Date().toISOString() });
      if (events.length > 96) events.length = 96;
      return reading;
    })
    .finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

async function loadSnapshot<T>(o: Options<T>, key: string): Promise<Reading<T>> {
  const cache = o.cache ?? (o.httpsGet ? undefined : getCacheStore());
  const snapshot = await cache?.get<Snapshot<T>>(key).catch(() => null);
  const source = o.source;
  const validUntil = (at: number) => at + o.ttl * 1000;
  const read = (data: Snapshot<T>, state: SourceReceipt["state"], issue?: SourceIssue): Reading<T> => ({
    value: data.value,
    receipt: { source, state, issue, fetchedAt: new Date(data.at).toISOString(), expiresAt: new Date(validUntil(data.at)).toISOString() },
  });
  const fail = (issue: SourceIssue): Reading<T> => {
    if (snapshot && validUntil(snapshot.at) + o.staleTtl * 1000 > Date.now()) {
      return read(snapshot, validUntil(snapshot.at) > Date.now() ? "cache" : "stale", issue);
    }
    return { value: null, receipt: { source, state: "unavailable", issue } };
  };
  if (!o.refresh && snapshot && validUntil(snapshot.at) > Date.now()) return read(snapshot, "cache");
  if (!o.httpsGet && process.env.PUBLIC_DATA_OFFLINE === "1") return fail("disabled");
  const cooldown = "source:paused:" + source;
  try {
    if (cache) {
      if (await cache.get(cooldown)) return fail("limited");
      if (!(await cache.checkRateLimit("source:" + source, ...o.budget)).allowed) return fail("limited");
    }
  } catch {
    // Redis 不可用时遵守共享速率上限，禁止改用本地计数绕过服务端限制。
    return fail("unavailable");
  }
  try {
    const headers = {
      "User-Agent": (source === "Nominatim" && process.env.OSM_USER_AGENT?.trim()) ||
        sourceAgent,
      Accept: o.accept ?? "application/json",
    };
    const resp = o.httpsGet
      ? await o.httpsGet(o.url, { headers, timeoutMs: 3800 })
      : await readPublic(o.url, headers);
    if (resp.status === 429 || resp.status === 403) {
      await cache?.set(cooldown, true, 60).catch(() => {});
      return fail("limited");
    }
    if (resp.status === 404) return fail("empty");
    if (resp.status !== 200) return fail("unavailable");
    if (!/^(?:application|text)\/(?:[\w.-]+\+)?json(?:;|\s|$)/i.test(resp.contentType)) return fail("invalid");
    let value: T;
    try { value = o.parse(JSON.parse(resp.body)); } catch { return fail("invalid"); }
    const next = { value, at: Date.now() };
    await cache?.set(key, next, o.ttl + o.staleTtl).catch(() => {});
    return read(next, "live");
  } catch (error) {
    return fail(error instanceof UpstreamTimeoutError || (error instanceof Error && ["TimeoutError","AbortError"].includes(error.name)) ? "timeout" : "offline");
  }
}
