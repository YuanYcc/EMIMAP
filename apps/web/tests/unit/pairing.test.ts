import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryLruCacheAdapter } from "@/lib/cache/store";
import { PairRequest, exchange } from "@/lib/transfer/rooms";
import { PAIR_TTL } from "@/lib/transfer/contract";

const id = "a".repeat(64);
const owner = "a".repeat(32);
const peer = "b".repeat(32);
const offer = "01".repeat(140);
const answer = "02".repeat(140);
const open = { op: "open", id, actor: owner, packet: offer } as const;
const join = { op: "join", id, actor: peer } as const;
const reply = { op: "answer", id, actor: peer, packet: answer } as const;
const poll = { op: "poll", id, actor: owner } as const;
const leave = { op: "leave", id, actor: owner } as const;
afterEach(() => {
  vi.useRealTimers();
});
describe("一次性配对", () => {
  it("仅接受有限长的密文与标识，不接受文件、名称或明文会话描述", () => {
    expect(PairRequest.parse(open)).toEqual(open);
    for (const changed of [
      { name: "a.txt" },
      { packet: "v=0" },
      { packet: "x".repeat(24577) },
      { actor: "" },
      { op: "join" },
      { id: id + "x" },
      { key: id },
    ]) {
      expect(PairRequest.safeParse({ ...open, ...changed }).success).toBe(
        false,
      );
    }
  });
  it("同一邀请只能由一台设备占用，网络重试不产生第二个接收者", async () => {
    const db = new MemoryLruCacheAdapter();
    const created = await Promise.all(
      Array.from({ length: 12 }, () => exchange(db, open)),
    );
    expect(created.filter((x) => x?.state === "waiting")).toHaveLength(1);
    expect(await exchange(db, { ...join, actor: owner })).toBeNull();
    const actors = Array.from({ length: 64 }, (_, i) =>
      String(i + 1).padStart(32, "0"),
    );
    const results = await Promise.all(
      actors.map((actor) => exchange(db, { ...join, actor })),
    );
    expect(results.filter(Boolean)).toEqual([
      { state: "offer", packet: offer },
    ]);
    const winner = actors[results.findIndex(Boolean)]!;
    expect(await exchange(db, { ...join, actor: winner })).toEqual({
      state: "offer",
      packet: offer,
    });
    expect(await exchange(db, reply)).toBeNull();
    expect(await exchange(db, { ...poll, actor: winner })).toBeNull();
    expect(await exchange(db, poll)).toEqual({ state: "claimed" });
    expect(await exchange(db, { ...leave, actor: peer })).toBeNull();
    expect(await exchange(db, { ...reply, actor: winner })).toEqual({
      state: "ready",
    });
    expect(await exchange(db, { ...reply, actor: winner })).toEqual({
      state: "ready",
    });
    expect(
      await exchange(db, { ...reply, actor: winner, packet: offer }),
    ).toBeNull();
    expect(await exchange(db, poll)).toEqual({
      state: "answer",
      packet: answer,
    });
    expect(await exchange(db, leave)).toEqual({ state: "closed" });
    expect(await exchange(db, poll)).toBeNull();
  });
  it("配对时限不可延长，任一端都可结束等待", async () => {
    vi.useFakeTimers();
    const db = new MemoryLruCacheAdapter();
    await exchange(db, open);
    await vi.advanceTimersByTimeAsync(PAIR_TTL * 1000 - 20);
    expect(await exchange(db, join)).toMatchObject({ state: "offer" });
    await vi.advanceTimersByTimeAsync(20);
    expect(await exchange(db, reply)).toBeNull();
    expect(await exchange(db, poll)).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    await exchange(db, open);
    await exchange(db, join);
    expect(await exchange(db, { ...leave, actor: peer })).toEqual({
      state: "closed",
    });
    expect(await exchange(db, poll)).toBeNull();
  });
});
