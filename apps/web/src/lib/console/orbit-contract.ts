import { z } from "zod";
import {
  agentStates,
  blockReasons,
  forecasts,
  jobStates,
  orbitWindows,
  workTypes,
  type Integration,
  type ManualJob,
  type OrbitJob,
  type OrbitState,
} from "./model";
import { currentSample, safeLabel } from "./orbit-metrics";

export type Packet = { state: OrbitState; body?: unknown };

function known<T extends Record<string, string>>(allowed: T, key?: string) {
  return key && Object.hasOwn(allowed, key)
    ? (key as keyof T & string)
    : undefined;
}
const instant = z.iso.datetime({ offset: true });
function time(raw?: string) {
  return raw && instant.safeParse(raw).success && Date.parse(raw) > 0
    ? new Date(raw).toISOString()
    : undefined;
}

const healthSchema = z.object({
  ok: z.literal(true),
  service: z.enum(["onwatch", "orbitrun", "OrbitRun"]),
});
export function healthState(packet: Packet): OrbitState {
  if (packet.state !== "ready") return packet.state;
  return healthSchema.safeParse(packet.body).success ? "ready" : "bad_data";
}

const pct = z.number().min(0).max(100);
const agentRow = z.object({
  name: z.string().trim().min(1).max(80),
  status: z.string(),
  verdict: z.string().optional(),
  samples: z.number().int().nonnegative().default(0),
  remaining_percent: pct.nullish(),
  resets_at: z.string().optional(),
  last_updated: z.string().optional(),
  quota_window: z.string().optional(),
  windows: z
    .object({
      five_hour: z.unknown().optional(),
      seven_day: z.unknown().optional(),
    })
    .nullish(),
});
const namedReading = z.object({
  state: z.enum(["known", "not_applicable", "unknown"]),
  fresh: z.boolean().default(false),
  remaining_percent: pct.nullish(),
  observed_at: z.string().optional(),
  resets_at: z.string().optional(),
});
const agentList = z.object({ agents: z.array(z.unknown()).max(100) });

export function readAgents(
  packet: Packet,
  now: number,
): Pick<Integration, "agents" | "agentState"> {
  const agents: Integration["agents"] = [];
  if (packet.state !== "ready") return { agents, agentState: packet.state };
  const list = agentList.safeParse(packet.body);
  if (!list.success) return { agents, agentState: "bad_data" };
  let agentState: OrbitState = "ready";
  for (const raw of list.data.agents) {
    const parsed = agentRow.safeParse(raw);
    if (!parsed.success) {
      agentState = "partial";
      continue;
    }
    const a = parsed.data;
    const primary = known(orbitWindows, a.quota_window);
    const row: Integration["agents"][number] = {
      name: safeLabel(a.name),
      status: known(agentStates, a.status) ?? "unknown",
      verdict: known(forecasts, a.verdict) ?? "unknown",
      samples: a.samples,
      remaining: a.remaining_percent ?? undefined,
      updated: time(a.last_updated),
      reset: time(a.resets_at),
      primary,
    };
    // Preview 2 puts the reset on the primary row. Only pair it with a
    // named observation when its window AND its sample time match.
    for (const name of ["five_hour", "seven_day"] as const) {
      const raw = a.windows?.[name];
      if (raw === undefined) continue;
      const result = namedReading.safeParse(raw);
      if (!result.success) {
        agentState = "partial";
        continue;
      }
      const { state, fresh, remaining_percent, observed_at, resets_at } =
        result.data;
      row.windows ??= {};
      if (state !== "known") {
        row.windows[name] = { state, fresh: false };
        continue;
      }
      const updated = time(observed_at);
      const reset =
        resets_at === undefined && name === primary && row.updated === updated
          ? row.reset
          : time(resets_at);
      if (
        remaining_percent == null ||
        !updated ||
        (resets_at !== undefined && !reset)
      ) {
        agentState = "partial";
        continue;
      }
      row.windows[name] = {
        state,
        remaining: remaining_percent,
        updated,
        reset,
        fresh:
          fresh &&
          currentSample(updated, now) &&
          (!reset || Date.parse(reset) > now),
      };
    }
    agents.push(row);
  }
  return { agents, agentState };
}

const quotaSchema = z.object({
  verdict: z.string(),
  provider: z.string().optional(),
  quota: z.string().optional(),
  reset: z.string().optional(),
  fresh: z.boolean().optional(),
  last_updated: z.string().optional(),
  resets_at: z.string().optional(),
});
export function readQuota(
  packet: Packet,
): Pick<Integration, "quota" | "quotaState" | "codexWindow"> {
  if (packet.state !== "ready") return { quotaState: packet.state };
  const value = quotaSchema.safeParse(packet.body);
  if (!value.success) return { quotaState: "bad_data" };
  const q = value.data;
  const codexWindow =
    q.provider === "codex" &&
    q.quota === "five_hour" &&
    q.reset === "known" &&
    q.fresh !== false
      ? { updated: time(q.last_updated), reset: time(q.resets_at) }
      : undefined;
  return {
    quotaState: "ready",
    quota: known(forecasts, q.verdict) ?? "unknown",
    codexWindow,
  };
}

const fraction = z.number().min(0).max(1);
const queueRow = z.object({
  id: z.string().max(512).optional(),
  project: z.string().max(2048),
  status: z.string(),
  mode: z.string(),
  priority: z.number().int(),
  reserved: fraction,
  min_remaining: fraction.optional(),
  task_type: z.string().optional(),
  resets_at: z.string().optional(),
  reason: z.string().optional(),
  reason_code: z.string().optional(),
});
const queueSchema = z.object({
  jobs: z.array(z.unknown()).max(3000).nullable(),
  total: z.number().int().nonnegative().optional(),
  reason: z.string().optional(),
  verdict: z.string().optional(),
  receipt: z.unknown().optional(),
  idempotency_key: z.boolean().optional(),
});

function reasonFor(
  j: z.infer<typeof queueRow>,
  verdict?: string,
): OrbitJob["reason"] {
  if (j.status !== "blocked") return;
  if (j.reason_code) return known(blockReasons, j.reason_code) ?? "unknown";
  // Older responses include arbitrary command output. Use fixed labels only.
  if (j.reason === "resets_at is unknown") return "missing_reset";
  if (j.reason?.startsWith("remaining ")) return "threshold";
  if (j.reason === "this exceeds the reserved budget for the project")
    return "budget";
  if (
    j.reason === "higher-priority reservations leave too little of the window"
  )
    return "capacity";
  return known(blockReasons, verdict) ?? "unknown";
}

function projection(j: z.infer<typeof queueRow>, verdict?: string): OrbitJob {
  return {
    project: safeLabel(j.project),
    status: known(jobStates, j.status) ?? "unknown",
    mode:
      j.mode === "manual" || j.mode === "recommended" || j.mode === "auto"
        ? j.mode
        : "unknown",
    priority: j.priority,
    reserved: j.reserved,
    minRemaining: j.min_remaining,
    type: known(workTypes, j.task_type),
    reset: time(j.resets_at),
    reason: reasonFor(j, verdict),
  };
}
export function emptyQueue(state: OrbitState): Integration["queue"] {
  return { state, writable: false, idempotent: false, total: 0, jobs: [] };
}

export function readQueue(
  packet: Packet,
  writable: boolean,
): Integration["queue"] {
  if (packet.state !== "ready") return emptyQueue(packet.state);
  const parsed = queueSchema.safeParse(packet.body);
  if (!parsed.success) return emptyQueue("bad_data");
  const data = parsed.data;
  if (data.reason?.includes("database") || data.reason?.includes("queue file"))
    return emptyQueue("unsupported");
  const raw = data.jobs ?? [];
  const total = data.total ?? raw.length;
  if (total < raw.length || raw.length < Math.min(total, 40))
    return emptyQueue("bad_data");
  const jobs = raw
    .slice(-40)
    .reverse()
    .flatMap((row) => {
      const value = queueRow.safeParse(row);
      return value.success ? [projection(value.data, data.verdict)] : [];
    });
  const state = jobs.length === Math.min(total, 40) ? "ready" : "partial";
  return {
    state,
    writable: writable && state === "ready",
    idempotent: data.idempotency_key === true,
    jobs,
    total,
  };
}

const receiptRow = queueRow.extend({
  status: z.enum(["waiting", "blocked", "ready"]),
  command: z.array(z.never()).nullish(),
  authorized: z.literal(false).optional(),
});

// A successful HTTP response can still contain an unchanged board. Verify the
// request-scoped receipt, or, on legacy v1, a new job absent before the write.
export function receiptFor(
  before: Packet,
  after: Packet,
  input: ManualJob,
  key: string,
) {
  const pre = queueSchema.safeParse(before.body);
  const post = queueSchema.safeParse(after.body);
  if (!pre.success || !post.success) return;
  const keyed = pre.data.idempotency_key === true;
  const prior = pre.data.jobs ?? [];
  const rows = post.data.jobs ?? [];
  if (
    keyed
      ? !post.data.idempotency_key || !rows.length
      : rows.length <= prior.length
  )
    return;
  const ids = new Set(
    keyed ? [] : prior.map((row) => queueRow.safeParse(row).data?.id),
  );
  let receipt: OrbitJob | undefined;
  for (const row of keyed ? [post.data.receipt] : rows.slice(-40)) {
    const j = receiptRow.safeParse(row).data;
    if (!j?.id || (keyed ? j.id !== "manual-" + key : ids.has(j.id))) continue;
    if (
      j.mode !== "manual" ||
      j.project !== input.project ||
      j.task_type !== input.type ||
      j.priority !== input.priority ||
      j.reserved !== input.reserved / 100 ||
      j.min_remaining !== input.minRemaining / 100 ||
      (input.resetsAt
        ? time(j.resets_at) !== input.resetsAt
        : j.resets_at !== undefined && j.resets_at !== "0001-01-01T00:00:00Z")
    )
      continue;
    if (receipt) return;
    receipt = projection(j, post.data.verdict);
  }
  return receipt;
}
