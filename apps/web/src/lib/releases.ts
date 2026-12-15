import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { version } from "../../package.json";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const entry = z.object({
  version: z.literal(version),
  file: z.string().regex(/^(?:EMIMAP|JimiMaster)-[\w.-]{1,60}\.(zip|apk)$/),
  sha256: digest,
  size: z.number().int().positive(),
  certificate: digest.optional(),
});
export type Release = z.infer<typeof entry>;
export type Target = "windows" | "android";
export { version };
const verified = new Map<string, { stamp: string; digest: Promise<string> }>();
export async function checkBinary(
  directory: string,
  target: Target | "jimi",
  raw: unknown,
): Promise<Release | undefined> {
  const parsed = entry.safeParse(raw);
  if (!parsed.success) return;
  const release = parsed.data;
  const expected = {
    windows: "EMIMAP-" + version + "-windows-x64.zip",
    android: "EMIMAP-" + version + "-android.apk",
    jimi: "JimiMaster-" + version + "-win-x64.zip",
  };
  if (release.file !== expected[target]) return;
  if (target === "android" && !release.certificate) return;
  const file = join(directory, release.file);
  try {
    const stats = await lstat(/*turbopackIgnore: true*/ file);
    if (!stats.isFile() || stats.size !== release.size) return;
    const stamp = [
      stats.dev,
      stats.ino,
      stats.size,
      stats.ctimeMs,
      stats.mtimeMs,
    ].join("-");
    let saved = verified.get(file);
    if (!saved || saved.stamp !== stamp) {
      const digest = (async () => {
        const hash = createHash("sha256");
        for await (const chunk of createReadStream(
          /*turbopackIgnore: true*/ file,
          { highWaterMark: 1024 * 1024 },
        ))
          hash.update(chunk);
        return hash.digest("hex");
      })();
      saved = { stamp, digest };
      verified.set(file, saved);
    }
    if ((await saved.digest) !== release.sha256) return;
    return release;
  } catch {
    verified.delete(file);
    return;
  }
}

export async function getJimiRelease() {
  const base = join(
    /*turbopackIgnore: true*/ process.cwd(),
    "public",
    "downloads",
  );
  try {
    const file = join(base, "jimi-release.json");
    const manifest = JSON.parse(
      await readFile(/*turbopackIgnore: true*/ file, "utf8"),
    );
    return checkBinary(base, "jimi", manifest);
  } catch {
    return undefined;
  }
}

export async function getReleases() {
  const base = join(
    /*turbopackIgnore: true*/ process.cwd(),
    "public",
    "downloads",
  );
  try {
    const file = join(base, "clients.json");
    const records = JSON.parse(
      await readFile(/*turbopackIgnore: true*/ file, "utf8"),
    );
    const [windows, android] = await Promise.all([
      checkBinary(base, "windows", records.windows),
      checkBinary(base, "android", records.android),
    ]);
    return { windows, android };
  } catch {
    return { windows: undefined, android: undefined };
  }
}
