import { afterEach, describe, expect, it, vi } from "vitest";
import { readinessProbe } from "@/lib/http/readiness";

afterEach(() => vi.useRealTimers());

describe("public readiness", () => {
  it("coalesces concurrent probes but never caches a completed success", async () => {
    const check = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    const probe = readinessProbe(check, 100);
    const results = await Promise.all(
      Array.from({ length: 50 }, () => probe()),
    );
    expect(results.every(Boolean)).toBe(true);
    expect(check).toHaveBeenCalledTimes(1);
    await expect(probe()).resolves.toBe(false);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("reports a stalled probe once per caller and keeps one in-flight DB operation until it drains", async () => {
    vi.useFakeTimers();
    let resume!: (ok: boolean) => void;
    const first = new Promise<boolean>((complete) => {
      resume = complete;
    });
    const check = vi.fn().mockReturnValueOnce(first).mockResolvedValue(true);
    const probe = readinessProbe(check, 100);
    const start = probe();
    await vi.advanceTimersByTimeAsync(90);
    const next = probe();
    await vi.advanceTimersByTimeAsync(10);
    await expect(start).resolves.toBe(false);
    await expect(next).resolves.toBe(false);
    await expect(probe()).resolves.toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
    resume(true);
    await vi.advanceTimersByTimeAsync(0);
    await expect(probe()).resolves.toBe(true);
    expect(check).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("recovers from a synchronous initialization failure and a rejected query", async () => {
    const check = vi
      .fn()
      .mockImplementationOnce(() => {
        throw Error("cold start");
      })
      .mockRejectedValueOnce(Error("database disconnected"))
      .mockResolvedValue(true);
    const probe = readinessProbe(check, 100);
    await expect(probe()).resolves.toBe(false);
    await expect(probe()).resolves.toBe(false);
    await expect(probe()).resolves.toBe(true);
  });
});
