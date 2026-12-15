/**
 * Assemble a relocatable standalone server from the production trace.
 * Usage: EMIMAP_STANDALONE=1 pnpm build && node scripts/assemble-runtime.mjs out/runtime
 * The Windows package must extract without junctions or Developer Mode. Reject
 * ambiguous versions instead of silently hoisting the wrong dependency.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  lstatSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const web = path.join(root, "apps", "web");
const traced = path.join(web, ".next", "standalone");
const app = path.join(traced, "apps", "web");
const store = path.join(traced, "node_modules", ".pnpm");
const dest = process.argv[2] && path.resolve(process.argv[2]);
const desktop = process.argv.includes("--desktop");
if (!dest || existsSync(dest)) throw new Error("请指定尚不存在的输出目录");
if (!existsSync(path.join(app, "server.js")) || !existsSync(store))
  throw new Error("请在仓库根目录先运行 EMIMAP_STANDALONE=1 pnpm build");
const dirNames = (d) =>
  readdirSync(d, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .map((item) => item.name);
const copy = (from, to, filter = () => true) =>
  cpSync(from, to, {
    recursive: true,
    filter: (file) => {
      const name = path.basename(file);
      if (/^\.env($|\.)/.test(name) || !filter(file)) return false;
      if (lstatSync(file).isSymbolicLink())
        throw new Error("发布目录中不能留有符号链接 " + file);
      return true;
    },
  });
const modules = new Map();
for (const key of dirNames(store)) {
  const nm = path.join(store, key, "node_modules");
  if (!existsSync(nm)) continue;
  const packages = dirNames(nm).flatMap((name) =>
    name.startsWith("@")
      ? dirNames(path.join(nm, name)).map((x) => name + "/" + x)
      : [name],
  );
  for (const name of packages) {
    // 站点未使用 next/image。跨平台包不携带宿主机的可选图像编解码器。
    if (name === "sharp" || name.startsWith("@img/")) continue;
    const current = path.join(nm, name);
    if (modules.has(name))
      throw new Error("有多个生产版本，请先核对依赖树 " + name);
    modules.set(name, current);
  }
}
mkdirSync(dest, { recursive: true });
copy(app, dest, (file) => path.basename(file) !== "node_modules");
for (const [name, loc] of modules)
  copy(loc, path.join(dest, "node_modules", name));

// Turbopack 按散列名引用部分外置模块。保留这些名字，解析到同一套被追踪的源文件。
function aliases(source) {
  if (!existsSync(source)) return;
  for (const item of readdirSync(source, { withFileTypes: true })) {
    const selected = path.join(source, item.name);
    if (!item.isSymbolicLink()) {
      if (item.isDirectory()) aliases(selected);
      continue;
    }
    const target = realpathSync(selected);
    if (!target.startsWith(store + path.sep))
      throw new Error("依赖指向构建目录外 " + selected);
    const destination = path.join(dest, path.relative(app, selected));
    if (!existsSync(destination)) copy(target, destination);
  }
}
aliases(path.join(app, "node_modules"));
aliases(path.join(app, ".next", "node_modules"));
copy(path.join(web, "public"), path.join(dest, "public"), (file) => {
  if (!desktop) return true;
  // 桌面客户端不再携带自己的压缩包。已安装的版本由下载中心单独标注。
  return !/^EMIMAP-.*\.(zip|tar\.gz)$/i.test(path.basename(file));
});
if (desktop) {
  const list = path.join(dest, "public", "downloads", "clients.json");
  if (existsSync(list)) {
    const { android } = JSON.parse(readFileSync(list, "utf8"));
    writeFileSync(list, JSON.stringify({ android }, null, 2) + "\n");
  }
}
copy(path.join(web, ".next", "static"), path.join(dest, ".next", "static"));
copy(path.join(web, "drizzle"), path.join(dest, "drizzle"));
copy(path.join(root, "LICENSE"), path.join(dest, "LICENSE"));
copy(path.join(root, "licenses"), path.join(dest, "licenses"));
copy(
  path.join(root, "THIRD_PARTY_NOTICES.md"),
  path.join(dest, "THIRD_PARTY_NOTICES.md"),
);
for (const rel of [
  "server.js",
  "public/atlas/countries.geojson",
  "public/atlas/cities.json",
  "public/atlas/manifest.json",
  "public/jimi/jimi-device.png",
  "public/EMIMAP-LICENSE.txt",
  "public/local-ops-LICENSE.txt",
  "public/third-party-licenses.txt",
  "THIRD_PARTY_NOTICES.md",
  "public/bench/workload.mjs",
  "node_modules/@electric-sql/pglite/dist/pglite.data",
  "node_modules/@electric-sql/pglite/dist/pglite.wasm",
  ".next/BUILD_ID",
  "drizzle/0002_bench_leaderboard.sql",
]) {
  if (!existsSync(path.join(dest, rel)))
    throw new Error("发布文件不完整 " + rel);
}
writeFileSync(
  path.join(dest, "start.cjs"),
  [
    'process.env.HOSTNAME=process.env.EMIMAP_BIND || "127.0.0.1";',
    'process.env.NEXT_TELEMETRY_DISABLED="1";',
    'require("./server.js");',
    "",
  ].join("\n"),
);
console.log("EMIMAP standalone", modules.size, "traced packages", dest);
