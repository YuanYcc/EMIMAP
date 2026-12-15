import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { z } from "zod";
import {
  agentStates,
  forecasts,
  jobStates,
  manualJobSchema,
  type Integration,
  type ManualJob,
  type OrbitState,
} from "./model";

// 只实现 OrbitRun v1 HTTP 协议。没有通用转发、执行命令、读取会话或转移模型凭据的入口。
type Endpoint = "health" | "agents" | "quota" | "queue";
type Transport = (
  path: Endpoint,
  job?: ManualJob,
) => Promise<{ state: OrbitState; body?: unknown }>;
export function orbitConfig(env: NodeJS.ProcessEnv = process.env) {
  const value = env.ORBITRUN_BASE_URL?.trim();
  if (!value) return { state: "disabled" as const };
  try {
    const url = new URL(value);
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    const internal =
      env.ORBITRUN_ALLOW_INTERNAL_HTTP === "1" && url.hostname === "orbitrun";
    if (
      url.protocol !== "https:" &&
      !(url.protocol === "http:" && (loopback || internal))
    )
      throw new Error();
    if (
      url.search ||
      url.hash ||
      url.username ||
      url.password ||
      url.pathname.includes("%")
    )
      throw new Error();
    const name = env.ORBITRUN_USER?.trim() || "",
      secret = env.ORBITRUN_PASSWORD || "";
    if (!!name !== !!secret || name.includes(":") || (!name && !loopback))
      throw new Error();
    url.pathname = url.pathname.replace(/\/+$/, "") + "/api/v1/";
    return {
      state: "ready" as const,
      base: url,
      auth: name
        ? "Basic " + Buffer.from(name + ":" + secret).toString("base64")
        : undefined,
      writable: env.ORBITRUN_QUEUE_WRITE === "1" && !!name,
    };
  } catch {
    return { state: "invalid" as const };
  }
}
export function manualPayload(input: ManualJob) {
  return {
    project: input.project,
    mode: "manual",
    priority: input.priority,
    reserved: input.reserved / 100,
    min_remaining: input.minRemaining / 100,
    task_type: input.type,
  };
}
function requester(
  conf: Extract<ReturnType<typeof orbitConfig>, { state: "ready" }>,
): Transport {
  return (path, job) =>
    new Promise((resolve) => {
      const url = new URL(path, conf.base);
      const run = url.protocol === "https:" ? httpsRequest : httpRequest;
      const body = job ? JSON.stringify(manualPayload(job)) : undefined;
      const timer = setTimeout(() => {
        resolve({ state: "timeout" });
        req.destroy();
      }, 3800);
      const finish = (state: OrbitState, value?: unknown) => {
        clearTimeout(timer);
        resolve({ state, body: value });
      };
      const req = run(
        url,
        {
          method: job ? "POST" : "GET",
          agent: false,
          headers: {
            Accept: "application/json",
            "X-Requested-With": "EMIMAP",
            ...(conf.auth ? { Authorization: conf.auth } : {}),
            ...(body
              ? {
                  "Content-Type": "application/json",
                  "Content-Length": Buffer.byteLength(body),
                }
              : {}),
          },
        },
        (res) => {
          const status = res.statusCode || 0;
          if (status !== 200) {
            finish(
              status === 404
                ? "unsupported"
                : [401, 403].includes(status) || (status >= 300 && status < 400)
                  ? "denied"
                  : "offline",
            );
            res.destroy();
            return;
          }
          if (
            !res.headers["content-type"]
              ?.toLowerCase()
              .includes("application/json")
          ) {
            finish("bad_data");
            res.destroy();
            return;
          }
          const chunks: Buffer[] = [];
          let bytes = 0;
          res.on("data", (buf: Buffer) => {
            bytes += buf.length;
            if (bytes > 524288) {
              finish("bad_data");
              req.destroy();
              return;
            }
            chunks.push(buf);
          });
          res.on("error", () => finish("offline"));
          res.on("end", () => {
            try {
              finish(
                "ready",
                JSON.parse(Buffer.concat(chunks).toString("utf8")),
              );
            } catch {
              finish("bad_data");
            }
          });
        },
      );
      req.on("error", () => finish("offline"));
      req.end(body);
    });
}

const agentRow = z.object({
  name: z.string().trim().min(1).max(80),
  status: z.string(),
  verdict: z.string().optional(),
  samples: z.number().int().nonnegative().default(0),
  remaining_percent: z.number().min(0).max(100).nullish(),
  resets_at: z.string().optional(),
  last_updated: z.string().optional(),
});
const queueRow = z.object({
  project: z.string().max(2048),
  status: z.string(),
  mode: z.string(),
  priority: z.number().finite(),
  reserved: z.number().min(0).max(1),
});
const safeLabels = /^[\p{L}\p{M}\d ._()-]{1,60}$/u;
const display = (s: string) =>
  safeLabels.test(s) &&
  !/(?:^|\s)(?:sk-|ghp_|AKIA|Bearer |token\b)|[\w-]{36,}/i.test(s)
    ? s
    : "名称已隐藏";
function choose<T extends Record<string, string>>(
  allowed: T,
  value?: string,
): keyof T & string {
  return value && Object.hasOwn(allowed, value) ? value : "unknown";
}
function time(date?: string) {
  return date && Number.isFinite(Date.parse(date)) && Date.parse(date) > 0
    ? new Date(date).toISOString()
    : undefined;
}
function readQueue(
  packet: Awaited<ReturnType<Transport>>,
  writable: boolean,
): Integration["queue"] {
  const unloaded = { state: packet.state, writable: false, total: 0, jobs: [] };
  if (packet.state !== "ready") return unloaded;
  const data = z
    .object({
      jobs: z.array(z.unknown()).max(3000).nullable(),
      reason: z.string().optional(),
    })
    .safeParse(packet.body);
  if (!data.success) return { ...unloaded, state: "bad_data" };
  if (
    data.data.reason?.includes("database") ||
    data.data.reason?.includes("queue file")
  )
    return { ...unloaded, state: "unsupported" };
  const all = data.data.jobs ?? [];
  const jobs = all
    .slice(-40)
    .reverse()
    .flatMap((row) => {
      const parsed = queueRow.safeParse(row);
      if (!parsed.success) return [];
      const j = parsed.data;
      return [
        {
          project: display(j.project),
          mode: ["manual", "recommended", "auto"].includes(j.mode)
            ? j.mode
            : "unknown",
          priority: j.priority,
          reserved: j.reserved,
          status: choose(jobStates, j.status),
        },
      ];
    });
  return {
    state: jobs.length === Math.min(all.length, 40) ? "ready" : "partial",
    writable,
    total: all.length,
    jobs,
  };
}
export async function readOrbit(
  transport?: Transport,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Integration> {
  const start = Date.now();
  const config = orbitConfig(env);
  const blank = (state: OrbitState): Integration => ({
    checkedAt: new Date().toISOString(),
    state,
    agents: [],
    queue: { state, writable: false, total: 0, jobs: [] },
  });
  if (config.state !== "ready") return blank(config.state);
  const send = transport ?? requester(config);
  const [head, agents, quota, board] = await Promise.all([
    send("health"),
    send("agents"),
    send("quota"),
    send("queue"),
  ]);
  if (head.state !== "ready") return blank(head.state);
  if (
    !z.object({ ok: z.literal(true), service: z.string() }).safeParse(head.body)
      .success
  )
    return blank("bad_data");
  const list = z
    .object({ agents: z.array(z.unknown()).max(100) })
    .safeParse(agents.body);
  const forecast = z.object({ verdict: z.string() }).safeParse(quota.body);
  const data = list.success ? list.data.agents : [];
  const clean = data.flatMap((row) => {
    const parsed = agentRow.safeParse(row);
    if (!parsed.success) return [];
    const a = parsed.data;
    return [
      {
        name: display(a.name),
        status: choose(agentStates, a.status),
        verdict: choose(forecasts, a.verdict),
        samples: a.samples,
        remaining: a.remaining_percent ?? undefined,
        updated: time(a.last_updated),
        reset: time(a.resets_at),
      },
    ];
  });
  const queue = readQueue(board, config.writable);
  const ok =
    list.success &&
    forecast.success &&
    clean.length === data.length &&
    ["ready", "unsupported"].includes(queue.state);
  return {
    state: ok ? "ready" : "partial",
    latencyMs: Date.now() - start,
    checkedAt: new Date().toISOString(),
    agents: clean,
    quota: forecast.success
      ? choose(forecasts, forecast.data.verdict)
      : undefined,
    queue,
  };
}
export async function reserve(
  input: unknown,
  transport?: Transport,
  env: NodeJS.ProcessEnv = process.env,
) {
  const config = orbitConfig(env);
  if (config.state !== "ready" || !config.writable)
    return { state: "disabled" as const };
  const validated = manualJobSchema.parse(input);
  if (display(validated.project) !== validated.project)
    return { state: "invalid" as const };
  return readQueue(
    await (transport ?? requester(config))("queue", validated),
    true,
  );
}
