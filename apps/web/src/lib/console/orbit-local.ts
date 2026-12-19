// Only the desktop's Node child can access this module. No port scans,
// URL input, shared passwords or credentials in the renderer.
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { z } from "zod";

const descriptor = z
  .object({
    version: z.literal(1),
    port: z.number().int().min(1024).max(65535),
    key: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  })
  .strict();
export const consent = z.enum(["read", "manual", "off"]);

function files(env: NodeJS.ProcessEnv) {
  const profile = env.EMIMAP_DESKTOP_PREFERENCES;
  if (
    env.EMIMAP_DESKTOP !== "1" ||
    !profile ||
    !isAbsolute(profile) ||
    env.ORBITRUN_BASE_URL?.trim()
  )
    return;
  const root =
    process.platform === "win32"
      ? env.LOCALAPPDATA
      : env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME)
        ? env.XDG_DATA_HOME
        : env.HOME && join(env.HOME, ".local", "share");
  if (!root || !isAbsolute(root)) return;
  return {
    dir: join(root, "OrbitRun", "DesktopPreview"),
    preference: join(dirname(profile), "orbit-consent.json"),
  };
}
async function privateFile(path: string) {
  const info = await lstat(/*turbopackIgnore: true*/ path);
  if (!info.isFile() || info.nlink !== 1 || info.size > 512)
    throw Error("invalid link");
  const fd = await open(
    /*turbopackIgnore: true*/ path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
  );
  try {
    const st = await fd.stat();
    if (
      !st.isFile() ||
      st.ino !== info.ino ||
      st.dev !== info.dev ||
      st.nlink !== 1 ||
      (process.platform !== "win32" &&
        (st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0))
    )
      throw Error("private file required");
    const buf = Buffer.alloc(513);
    const { bytesRead } = await fd.read(buf, 0, buf.length, 0);
    if (bytesRead > 512) throw Error("invalid length");
    return JSON.parse(buf.toString("utf8", 0, bytesRead));
  } finally {
    await fd.close();
  }
}
async function localSettings(env: NodeJS.ProcessEnv) {
  const f = files(env);
  if (!f) return;
  const mode = await privateFile(f.preference)
    .then((value) => consent.parse(value))
    .catch(() => "ask" as const);
  let installed = false;
  const link = await (async () => {
    const stat = await lstat(/*turbopackIgnore: true*/ f.dir);
    if (
      !stat.isDirectory() ||
      (process.platform !== "win32" &&
        (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0))
    )
      return;
    // A closed app only leaves its profile. Never open the database or scan disks.
    installed = await lstat(
      /*turbopackIgnore: true*/ join(f.dir, "orbitrun.db"),
    )
      .then((s) => s.isFile())
      .catch(() => false);
    const data = descriptor.parse(
      await privateFile(join(f.dir, "emimap-link.json")),
    );
    if (String(data.port) !== env.PORT) return data;
  })().catch(() => undefined);
  return { mode, link, installed: installed || !!link };
}
export async function companionState(env: NodeJS.ProcessEnv = process.env) {
  const current = await localSettings(env);
  return {
    mode: current?.mode ?? "external",
    found: !!current?.link,
    installed: !!current?.installed,
    allowed: !!current?.link?.key,
  };
}
export async function setCompanion(
  mode: z.infer<typeof consent>,
  env: NodeJS.ProcessEnv = process.env,
) {
  const f = files(env);
  if (!f) throw Error("desktop unavailable");
  if (mode !== "off" && !(await companionState(env)).allowed)
    throw Error("allow OrbitRun first");
  const temp = f.preference + "." + randomBytes(12).toString("hex");
  try {
    await writeFile(
      /*turbopackIgnore: true*/ temp,
      JSON.stringify(consent.parse(mode)),
      { flag: "wx", mode: 0o600 },
    );
    await rename(
      /*turbopackIgnore: true*/ temp,
      /*turbopackIgnore: true*/ f.preference,
    );
  } finally {
    await unlink(/*turbopackIgnore: true*/ temp).catch(() => {});
  }
}
export async function companion(env: NodeJS.ProcessEnv) {
  const current = await localSettings(env);
  if (!current?.link?.key || !["read", "manual"].includes(current.mode)) return;
  return {
    state: "ready" as const,
    base: new URL(
      "http://127.0.0.1:" + current.link.port + "/_orbitrun/emimap/v1/",
    ),
    auth: undefined,
    localKey: current.link.key,
    writable: current.mode === "manual",
  };
}

export function signLocal(
  secret: string,
  url: URL,
  body?: string,
  idempotency?: string,
) {
  const time = String(Math.floor(Date.now() / 1000)),
    nonce = randomBytes(16).toString("hex");
  const key = Buffer.from(secret, "hex");
  const canonical = [
    body ? "POST" : "GET",
    url.pathname + url.search,
    time,
    nonce,
    idempotency ?? "",
    createHash("sha256")
      .update(body ?? "")
      .digest("hex"),
  ].join("\n");
  const signature = createHmac("sha256", key).update(canonical).digest("hex");
  const proof = createHmac("sha256", key)
    .update("orbitrun-v1\n" + nonce)
    .digest();
  return {
    headers: {
      Authorization: "EMIMAP " + signature,
      "X-EMIMAP-Time": time,
      "X-EMIMAP-Nonce": nonce,
    },
    accepts: (value: unknown) =>
      typeof value === "string" &&
      /^[0-9a-f]{64}$/.test(value) &&
      timingSafeEqual(proof, Buffer.from(value, "hex")),
  };
}
