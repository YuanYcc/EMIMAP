import { createHmac, randomBytes } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  symlink,
  chmod,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, expect, it } from "vitest";
import {
  companion,
  companionState,
  setCompanion,
  signLocal,
} from "@/lib/console/orbit-local";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "emimap-orbit-"));
  dirs.push(root);
  const dir = join(root, "OrbitRun", "DesktopPreview");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    EMIMAP_DESKTOP: "1",
    EMIMAP_DESKTOP_PREFERENCES: join(root, "desktop.json"),
    XDG_DATA_HOME: root,
    LOCALAPPDATA: root,
  };
  const file = join(dir, "emimap-link.json");
  const link = {
    version: 1,
    port: 23456,
    key: randomBytes(32).toString("hex"),
  };
  const put = (data: unknown) =>
    writeFile(file, JSON.stringify(data), { mode: 0o600 });
  return { file, root, env, link, put };
}
it("requires explicit local permission from both apps and never shares a credential in client state", async () => {
  const { env, link, put } = await fixture();
  expect((await companionState(env)).found).toBe(false);
  await put({ ...link, key: undefined });
  expect((await companionState(env)).found).toBe(true);
  expect(await companion(env)).toBeUndefined();
  await put(link);
  expect(await companion(env)).toBeUndefined();
  await setCompanion("read", env);
  expect((await companion(env))?.writable).toBe(false);
  expect(JSON.stringify(await companionState(env))).not.toContain(link.key);
  expect(await companion({ ...env, EMIMAP_DESKTOP: "0" })).toBeUndefined();
  expect(
    await companion({ ...env, ORBITRUN_BASE_URL: "https://example.org" }),
  ).toBeUndefined();
  await setCompanion("manual", env);
  expect((await companion(env))?.writable).toBe(true);
  await put({ ...link, key: undefined });
  expect(await companion(env)).toBeUndefined();
  await setCompanion("off", env);
  await put(link);
  expect(await companion(env)).toBeUndefined();
});
it("restricts discovery to a private bounded local file and fixed loopback", async () => {
  const { env, link, put, file, root } = await fixture();
  for (const obj of [
    { ...link, port: 80 },
    { ...link, port: 99999 },
    { ...link, host: "example.org" },
    { ...link, key: "invalid" },
  ]) {
    await put(obj);
    expect((await companionState(env)).found).toBe(false);
  }
  if (process.platform !== "win32") {
    await put(link);
    await chmod(file, 0o644);
    expect((await companionState(env)).found).toBe(false);
    await rm(file);
    const other = join(root, "other");
    await writeFile(other, JSON.stringify(link), { mode: 0o600 });
    await symlink(other, file);
    expect((await companionState(env)).found).toBe(false);
  }
});
it("authenticates both directions with independent nonces and binds the request path", () => {
  const key = randomBytes(32).toString("hex"),
    url = new URL(
      "http://127.0.0.1:23123/_orbitrun/emimap/v1/agents?view=summary",
    );
  const a = signLocal(key, url),
    b = signLocal(key, url);
  expect(a.headers.Authorization).not.toEqual(b.headers.Authorization);
  expect(a.headers.Authorization).not.toContain(key);
  const expected = createHmac("sha256", Buffer.from(key, "hex"))
    .update("orbitrun-v1\n" + a.headers["X-EMIMAP-Nonce"])
    .digest("hex");
  expect(a.accepts(expected)).toBe(true);
  expect(b.accepts(expected)).toBe(false);
  expect(a.accepts(undefined)).toBe(false);
});
