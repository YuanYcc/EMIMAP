// Usage: node scripts/register-client.mjs android out/<file>.apk <certificate SHA-256>
//        node scripts/register-client.mjs windows out/<file>.zip
import { createHash } from "node:crypto";
import {
  createReadStream,
  statSync,
  mkdirSync,
  copyFileSync,
  renameSync,
  writeFileSync,
  existsSync,
  readFileSync,
  openSync,
  closeSync,
  readSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const [target, input, sign] = process.argv.slice(2);
const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
);
if (!["windows", "android"].includes(target) || !input)
  throw new Error("请指定 windows 或 android 及对应安装包路径");
const certificate = sign?.toLowerCase().replaceAll(":", "");
if (target === "android" && !/^[a-f0-9]{64}$/.test(certificate || ""))
  throw new Error("Android 需要 apksigner 输出的证书摘要");
const source = resolve(input);
const dir = join(root, "apps/web/public/downloads");
mkdirSync(dir, { recursive: true });
const file =
  "EMIMAP-" +
  version +
  (target === "windows" ? "-windows-x64.zip" : "-android.apk");
const output = join(dir, file);
const manifest = join(dir, "clients.json");
const prefix = Buffer.alloc(4);
const fd = openSync(source, "r");
try {
  readSync(fd, prefix);
} finally {
  closeSync(fd);
}
if (prefix.toString("hex") !== "504b0304") throw new Error("无效的安装包");
const hash = createHash("sha256");
for await (const chunk of createReadStream(source)) hash.update(chunk);
const entry = {
  version,
  file,
  sha256: hash.digest("hex"),
  size: statSync(source).size,
  ...(target === "android" ? { certificate } : {}),
};
const previous = existsSync(manifest)
  ? JSON.parse(readFileSync(manifest, "utf8"))
  : {};
if (source !== output) {
  copyFileSync(source, output + ".tmp");
  renameSync(output + ".tmp", output);
}
previous[target] = entry;
writeFileSync(manifest + ".tmp", JSON.stringify(previous, null, 2) + "\n");
renameSync(manifest + ".tmp", manifest);
console.log(file, entry.size, entry.sha256);
