import Redis from "ioredis";

/**
 * 统一缓存与速率限制适配层
 * - 当配置了 REDIS_URL 时，使用 Redis 执行跨实例缓存与原子计数限流。
 * - 当未配置 REDIS_URL 时，自动降级至带容量上限与 TTL 过期的进程内 LRU 缓存，方便轻量部署。
 */

export interface CacheAdapter {
  readonly driver: "redis" | "memory-lru";
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Compare the exact serialized JSON value. null denotes absence/deletion.
   * Updating a value never extends its original TTL. */
  compareExchange<T extends object>(
    key: string, expected: T | null, next: T | null, ttlSeconds: number
  ): Promise<boolean>;
  checkRateLimit(
    bucketKey: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number; resetInSeconds: number }>;
  ping(): Promise<boolean>;
}

interface MemoryEntry {
  raw: string;
  expiresAt: number;
}

export class MemoryLruCacheAdapter implements CacheAdapter {
  public readonly driver = "memory-lru" as const;
  private readonly store = new Map<string, MemoryEntry>();
  private readonly protectedStore = new Map<string, MemoryEntry>();
  private readonly counters = new Map<
    string,
    { count: number; expiresAt: number }
  >();
  private readonly maxItems: number;
  private readonly maxProtectedItems: number;

  constructor(maxItems = 2000) {
    this.maxItems = maxItems;
    this.maxProtectedItems = Math.max(maxItems, 4096);
  }

  private isProtectedKey(key: string): boolean {
    return (
      key.startsWith("admin:session:") ||
      key.startsWith("news:pass:") ||
      key.startsWith("pair:v1:") ||
      key.startsWith("bench:challenge:")
    );
  }

  private bucketFor(key: string): Map<string, MemoryEntry> {
    return this.isProtectedKey(key) ? this.protectedStore : this.store;
  }

  async get<T>(key: string): Promise<T | null> {
    const bucket = this.bucketFor(key);
    const item = bucket.get(key);
    if (!item) return null;
    if (Date.now() >= item.expiresAt) {
      bucket.delete(key);
      return null;
    }
    // 刷新 LRU 顺序
    bucket.delete(key);
    bucket.set(key, item);
    return JSON.parse(item.raw) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    const bucket = this.bucketFor(key);
    bucket.delete(key);
    if (ttlSeconds <= 0) return;
    const now = Date.now();
    if (bucket === this.protectedStore) {
      if (bucket.size >= this.maxProtectedItems) {
        for (const [k, entry] of bucket) {
          if (entry.expiresAt <= now) bucket.delete(k);
        }
        if (bucket.size >= this.maxProtectedItems) {
          const oldestKey = bucket.keys().next().value;
          if (oldestKey !== undefined) bucket.delete(oldestKey);
        }
      }
    } else if (bucket.size >= this.maxItems) {
      const oldestKey = bucket.keys().next().value;
      if (oldestKey !== undefined) {
        bucket.delete(oldestKey);
      }
    }
    bucket.set(key, {
      raw: JSON.stringify(value),
      expiresAt: now + ttlSeconds * 1000,
    });
  }

  async del(key: string): Promise<void> {
    this.bucketFor(key).delete(key);
  }

  async compareExchange<T extends object>(
    key: string, expected: T | null, next: T | null, ttlSeconds: number
  ): Promise<boolean> {
    const bucket = this.bucketFor(key);
    const current = bucket.get(key);
    const valid = current && current.expiresAt > Date.now() ? current : undefined;
    if ((valid?.raw ?? null) !== (expected === null ? null : JSON.stringify(expected)))
      return false;
    if (next === null) bucket.delete(key);
    else if (valid) valid.raw = JSON.stringify(next);
    else {
      // set mutates this Map synchronously, with no yield between check and insert.
      await this.set(key, next, ttlSeconds);
    }
    return true;
  }

  async checkRateLimit(
    bucketKey: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number; resetInSeconds: number }> {
    const now = Date.now();
    const existing = this.counters.get(bucketKey);
    if (!existing || now >= existing.expiresAt) {
      if (this.counters.size >= this.maxItems) {
        for (const [key, bucket] of this.counters) {
          if (bucket.expiresAt <= now) this.counters.delete(key);
        }
        // 容量耗尽时保留已有窗口，防止通过淘汰绕开限流。
        if (this.counters.size >= this.maxItems) {
          return { allowed: false, remaining: 0, resetInSeconds: windowSeconds };
        }
      }
      const expiresAt = now + windowSeconds * 1000;
      this.counters.set(bucketKey, { count: 1, expiresAt });
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        resetInSeconds: windowSeconds,
      };
    }

    existing.count += 1;
    const resetInSeconds = Math.max(
      1,
      Math.ceil((existing.expiresAt - now) / 1000)
    );
    return {
      allowed: existing.count <= maxRequests,
      remaining: Math.max(0, maxRequests - existing.count),
      resetInSeconds,
    };
  }

  async ping(): Promise<boolean> {
    return true;
  }
}

export class RedisCacheAdapter implements CacheAdapter {
  public readonly driver = "redis" as const;
  private readonly client: Redis;

  constructor(redisUrl: string) {
    this.client = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 1200,
      commandTimeout: 1800,
      retryStrategy: (n) => Math.min(250 * n, 5000),
      lazyConnect: true,
    });
    // 连接信息不得进入日志。失败通过 ping 和命令返回值报告。
    this.client.on("error", () => {});
  }

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.client.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) return this.del(key);
    await this.client.set(key, JSON.stringify(value), "EX", ttlSeconds);
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async compareExchange<T extends object>(
    key: string, expected: T | null, next: T | null, ttlSeconds: number
  ): Promise<boolean> {
    // Use one Redis operation across all server processes. Empty strings are
    // sentinels here, never serialized JSON objects.
    const result = await this.client.eval(
      `local current = redis.call("GET", KEYS[1]) or ""
       if current ~= ARGV[1] then return 0 end
       if ARGV[2] == "" then redis.call("DEL", KEYS[1])
       elseif current == "" then redis.call("SET", KEYS[1], ARGV[2], "EX", ARGV[3])
       else redis.call("SET", KEYS[1], ARGV[2], "KEEPTTL") end
       return 1`,
      1, key,
      expected === null ? "" : JSON.stringify(expected),
      next === null ? "" : JSON.stringify(next),
      ttlSeconds
    );
    return result === 1;
  }

  async checkRateLimit(
    bucketKey: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number; resetInSeconds: number }> {
    const key = `rl:${bucketKey}`;
    // 在同一条原子指令里创建窗口，也可修复旧版本中遗留的无过期键。
    const [count, ttl] = await this.client.eval(
      `local n = redis.call("INCR", KEYS[1])
       local ttl = redis.call("TTL", KEYS[1])
       if ttl < 0 then
         redis.call("EXPIRE", KEYS[1], ARGV[1])
         ttl = tonumber(ARGV[1])
       end
       return {n, ttl}`,
      1, key, windowSeconds
    ) as [number, number];
    return {
      allowed: count <= maxRequests,
      remaining: Math.max(0, maxRequests - count),
      resetInSeconds: Math.max(1, ttl),
    };
  }

  async ping(): Promise<boolean> {
    try {
      const res = await this.client.ping();
      return res === "PONG";
    } catch {
      return false;
    }
  }
}

interface GlobalCacheHolder {
  __omnikitCache?: CacheAdapter;
}

const globalForCache = globalThis as unknown as GlobalCacheHolder;

export function getCacheStore(): CacheAdapter {
  if (!globalForCache.__omnikitCache) {
    const redisUrl = (process.env.REDIS_URL || "").trim();
    globalForCache.__omnikitCache = redisUrl
      ? new RedisCacheAdapter(redisUrl)
      : new MemoryLruCacheAdapter();
  }
  return globalForCache.__omnikitCache;
}
