// Run after a frozen pnpm install. Do not fetch license texts from the network at build time.
import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../", import.meta.url));
const deps = new Map(),
  visited = new Set();
const text = (path) =>
  readFileSync(path, "utf-8").trim().replaceAll("\r\n", "\n");
function scan(path) {
  const folder = realpathSync(path);
  if (visited.has(folder)) return;
  visited.add(folder);
  const info = JSON.parse(text(join(folder, "package.json")));
  const nm = dirname(folder).endsWith("node_modules")
    ? dirname(folder)
    : dirname(dirname(folder));
  if (!info.name.startsWith("@omnikit/"))
    deps.set(info.name + "@" + info.version, { folder, info });
  for (const dep of Object.keys({
    ...info.dependencies,
    ...info.optionalDependencies,
    ...info.peerDependencies,
  })) {
    if (
      dep === "sharp" ||
      dep.startsWith("@img/") ||
      dep.startsWith("@next/swc-")
    )
      continue;
    if (
      info.peerDependenciesMeta?.[dep]?.optional &&
      !(dep in (info.dependencies || {}))
    )
      continue;
    const match = [
      join(folder, "node_modules", dep),
      join(nm, dep),
      join(web, "node_modules", dep),
    ].find((d) => existsSync(join(d, "package.json")));
    if (match) scan(match);
    else if (!info.optionalDependencies?.[dep] && !info.peerDependencies?.[dep])
      throw Error("Missing dependency " + dep + " of " + info.name);
  }
}
scan(web);
const docs = [];
function add(name, license) {
  docs.push("\n===== " + name + " =====\n\n" + license + "\n");
}
function ownFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        /^(?:licen[cs]e|notice|copying|copyright|third.party)/i.test(
          entry.name,
        ),
    )
    .map((entry) => entry.name)
    .sort();
}
function collect(folder, original) {
  for (const file of ownFiles(folder))
    add(
      "Next.js / " +
        relative(original, join(folder, file)).replaceAll("\\", "/"),
      text(join(folder, file)),
    );
  for (const item of readdirSync(folder, { withFileTypes: true }).sort(
    (a, b) => (a.name < b.name ? -1 : 1),
  ))
    if (item.isDirectory()) collect(join(folder, item.name), original);
}
function license(folder, info) {
  const parts = ownFiles(folder).map((file) => text(join(folder, file)));
  if (parts.length) return parts.join("\n\n");
  const readme = join(folder, "README.md");
  if (existsSync(readme)) {
    const match = text(readme).match(/^##? License[^\n]*\n([\s\S]*?)$/im);
    if (match) {
      const clause = text(readme)
        .slice(match.index)
        .split(/\n##? /)[0];
      if (clause.includes("Permission is hereby granted")) return clause;
    }
  }
  if (info.name === "client-only")
    return text(join(web, "node_modules/react/LICENSE"));
  if (info.name === "@next/env")
    return text(join(web, "node_modules/next/license.md"));
  if (info.name === "drizzle-orm" && info.license === "Apache-2.0")
    return text(join(web, "node_modules/@electric-sql/pglite/LICENSE"));
  throw Error("Review license for " + info.name);
}
for (const label of Array.from(deps.keys()).sort()) {
  const { folder, info } = deps.get(label);
  const author =
    typeof info.author === "string" ? info.author : info.author?.name;
  add(
    label + " · " + info.license,
    [
      "https://www.npmjs.com/package/" + info.name + "/v/" + info.version,
      author,
      "",
      license(folder, info),
    ]
      .filter((s) => s !== undefined)
      .join("\n"),
  );
}
const compiled = join(web, "node_modules/next/dist/compiled");
collect(compiled, compiled);
for (const name of ["local-ops.MIT.txt", "postgresql.txt"])
  add(name, text(join(web, "../../licenses", name)));
const header =
  "EMIMAP · Third-party software notices\nIncludes the web runtime dependency tree and license files shipped with Next.js.\nSome bundled tools may only be used at build time.\n";
writeFileSync(
  join(web, "public/third-party-licenses.txt"),
  header + docs.join(""),
);
console.log(
  "Runtime licenses:",
  deps.size,
  "packages,",
  docs.length,
  "notices",
);
