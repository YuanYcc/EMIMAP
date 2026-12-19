import type {
  Integration,
  ManualJob,
  OrbitReading,
  OrbitWindow,
} from "./model";

const maxAgeMs = 15 * 60_000;

const safeLabels = /^[\p{L}\p{M}\d ._()-]{1,60}$/u;
export function safeLabel(value: string) {
  return safeLabels.test(value) &&
    !/(?:^|\s)(?:sk-|ghp_|github_pat_|AKIA|Bearer |token\b)|[\w-]{36,}/i.test(
      value,
    )
    ? value
    : "名称已隐藏";
}

export function currentSample(updated: string | undefined, now: number) {
  const age = now - Date.parse(updated ?? "");
  return age >= 0 && age <= maxAgeMs;
}

export function isCurrent(
  reading: OrbitReading | undefined,
  now: number,
): reading is OrbitReading & { remaining: number } {
  return !!(
    reading?.state === "known" &&
    reading.fresh &&
    reading.remaining != null &&
    currentSample(reading.updated, now) &&
    (!reading.reset || Date.parse(reading.reset) > now)
  );
}

export function confirmedReset(
  reading: Integration["codexWindow"],
  now: number,
) {
  if (
    reading?.reset &&
    currentSample(reading.updated, now) &&
    Date.parse(reading.reset) > now
  )
    return reading.reset;
}

// A warning may only use a named Codex reading from the very same sample
// as the reset reference. Older undated or unlabelled windows stay unknown.
export function reviewLimit(
  data: Integration | undefined,
  job: ManualJob,
  now: number,
) {
  if (
    !job.resetsAt ||
    data?.agentState !== "ready" ||
    job.resetsAt !== confirmedReset(data.codexWindow, now)
  )
    return;
  const reading = data.agents.find((a) => a.name === "Codex CLI")?.windows
    ?.five_hour;
  if (
    !isCurrent(reading, now) ||
    reading.reset !== job.resetsAt ||
    reading.updated !== data.codexWindow?.updated
  )
    return;
  if (reading.remaining < job.minRemaining) return "threshold";
  if (reading.remaining < job.reserved) return "capacity";
}

// Each cost is a percentage of its own window. Missing observations and
// absent costs stay unknown. No model calls or quota writes are involved.
export function balanceAfter(
  windows: Partial<Record<OrbitWindow, OrbitReading>>,
  costs: Record<OrbitWindow, string>,
  now: number,
) {
  let known = 0;
  let uncertain = false;
  let exceeded = false;
  let exhausted = false;
  const remaining: Partial<Record<OrbitWindow, number>> = {};
  for (const name of ["five_hour", "seven_day"] as const) {
    const reading = windows[name];
    if (reading?.state === "not_applicable") continue;
    if (isCurrent(reading, now) && reading.remaining === 0) exhausted = true;
    const raw = costs[name].trim();
    const cost = Number(raw);
    if (
      !isCurrent(reading, now) ||
      !raw ||
      !Number.isFinite(cost) ||
      cost < 0 ||
      cost > 100
    ) {
      uncertain = true;
      continue;
    }
    const value = reading.remaining - cost;
    remaining[name] = value;
    known++;
    if (value < -1e-9) exceeded = true;
  }
  return {
    remaining,
    result: exhausted
      ? "exhausted"
      : exceeded
        ? "exceeds"
        : !known || uncertain
          ? "unknown"
          : "fits",
  } as const;
}
