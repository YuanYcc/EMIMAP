import { companion, signLocal } from "./orbit-local";
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { z } from "zod";
import {
  manualJobSchema,
  type Integration,
  type ManualJob,
  type OrbitState,
} from "./model";
import {
  emptyQueue,
  healthState,
  readAgents,
  readQueue,
  readQuota,
  receiptFor,
  type Packet,
} from "./orbit-contract";
import { confirmedReset, safeLabel } from "./orbit-metrics";

// 只实现 OrbitRun v1 HTTP 协议。没有通用转发、执行命令、读取会话或转移模型凭据的入口。
type Endpoint = "health" | "agents" | "quota" | "queue";
type Transport = (
  path: Endpoint,
  job?: ManualJob,
  key?: string,
) => Promise<Packet>;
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
    ...(input.resetsAt ? { resets_at: input.resetsAt } : {}),
  };
}
type Connection = Extract<
  ReturnType<typeof orbitConfig>,
  { state: "ready" }
> & { localKey?: string };
async function resolveOrbit(env: NodeJS.ProcessEnv) {
  const standard = orbitConfig(env);
  if (standard.state !== "disabled") return standard;
  return (await companion(env)) ?? standard;
}
function requester(conf: Connection): Transport {
  return (path, job, key) =>
    new Promise((resolve) => {
      const url = new URL(path, conf.base);
      if (path === "agents" || path === "queue") url.search = "?view=summary";
      if (path === "quota") url.search = "?provider=codex&quota=five_hour";
      const run = url.protocol === "https:" ? httpsRequest : httpRequest;
      const body = job ? JSON.stringify(manualPayload(job)) : undefined;
      const signed = conf.localKey
        ? signLocal(conf.localKey, url, body, key)
        : undefined;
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
            ...signed?.headers,
            ...(conf.auth ? { Authorization: conf.auth } : {}),
            ...(body
              ? {
                  "Content-Type": "application/json",
                  ...(key ? { "Idempotency-Key": key } : {}),
                  "Content-Length": Buffer.byteLength(body),
                }
              : {}),
          },
        },
        (res) => {
          if (signed && !signed.accepts(res.headers["x-emimap-proof"])) {
            finish("denied");
            res.destroy();
            return;
          }
          const status = res.statusCode || 0;
          if (status !== 200 && !(job && status === 201)) {
            finish(
              job && status === 409
                ? "conflict"
                : status === 404
                  ? "unsupported"
                  : [401, 403].includes(status) ||
                      (status >= 300 && status < 400)
                    ? "denied"
                    : "offline",
            );
            res.destroy();
            return;
          }
          if (
            !res.headers["content-type"]
              ?.toLowerCase()
              .match(/^application\/json(?:\s*;|$)/)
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
                JSON.parse(
                  new TextDecoder("utf-8", { fatal: true }).decode(
                    Buffer.concat(chunks),
                  ),
                ),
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

function blank(state: OrbitState): Integration {
  return {
    checkedAt: new Date().toISOString(),
    state,
    agents: [],
    agentState: state,
    quotaState: state,
    queue: emptyQueue(state),
  };
}

async function snapshot(
  send: Transport,
  writable: boolean,
): Promise<Integration> {
  const start = performance.now();
  const [head, tools, quota, board] = await Promise.all([
    send("health"),
    send("agents"),
    send("quota"),
    send("queue"),
  ]);
  const health = healthState(head);
  if (health !== "ready") return blank(health);
  const now = Date.now();
  const agents = readAgents(tools, now);
  const summary = readQuota(quota);
  const queue = readQueue(board, writable);
  if (
    agents.agentState === "denied" &&
    summary.quotaState === "denied" &&
    (queue.state === "denied" || queue.state === "unsupported")
  )
    return blank("denied");
  return {
    state:
      agents.agentState === "ready" &&
      summary.quotaState === "ready" &&
      ["ready", "unsupported"].includes(queue.state)
        ? "ready"
        : "partial",
    checkedAt: new Date(now).toISOString(),
    latencyMs: Math.round(performance.now() - start),
    ...agents,
    ...summary,
    queue,
  };
}

// Concurrent admin tabs share the same in-flight service request. Never cache
// the result, including across a queue write or an environment change.
let pending: { config: Connection; value: Promise<Integration> } | undefined;
export async function readOrbit(
  transport?: Transport,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Integration> {
  const config = await resolveOrbit(env);
  if (config.state !== "ready") return blank(config.state);
  if (transport || env !== process.env)
    return snapshot(transport ?? requester(config), config.writable);
  if (
    pending?.config.base.href === config.base.href &&
    pending.config.auth === config.auth &&
    pending.config.localKey ===
      ("localKey" in config ? config.localKey : undefined) &&
    pending.config.writable === config.writable
  )
    return pending.value;
  const current = snapshot(requester(config), config.writable);
  pending = { config, value: current };
  try {
    return await current;
  } finally {
    if (pending?.value === current) pending = undefined;
  }
}

export async function reserve(
  input: unknown,
  transport?: Transport,
  env: NodeJS.ProcessEnv = process.env,
  key: string = randomUUID(),
): Promise<Integration["queue"]> {
  const config = await resolveOrbit(env);
  if (config.state !== "ready" || !config.writable)
    return emptyQueue("disabled");
  const validated = manualJobSchema.parse(input);
  if (
    safeLabel(validated.project) !== validated.project ||
    !z.uuidv4().safeParse(key).success
  )
    return emptyQueue("invalid");
  const send = transport ?? requester(config);
  const [head, pre, quota] = await Promise.all([
    send("health"),
    send("queue"),
    validated.resetsAt ? send("quota") : undefined,
  ]);
  const health = healthState(head);
  if (health !== "ready") return emptyQueue(health);
  const queue = readQueue(pre, true);
  if (!queue.writable) return queue;
  if (
    quota &&
    confirmedReset(readQuota(quota).codexWindow, Date.now()) !==
      validated.resetsAt
  )
    return emptyQueue("changed");
  pending = undefined;
  const after = await send(
    "queue",
    validated,
    queue.idempotent ? key : undefined,
  );
  pending = undefined;
  if (["conflict", "denied", "unsupported"].includes(after.state))
    return emptyQueue(after.state);
  const receipt =
    after.state === "ready" && receiptFor(pre, after, validated, key);
  if (!receipt) return emptyQueue("unconfirmed");
  const result = readQueue(after, true);
  if (!["ready", "partial"].includes(result.state))
    return emptyQueue("unconfirmed");
  return { ...result, receipt };
}
