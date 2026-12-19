// Assemble an offline-deployable web runtime and the deployment files only.
// No working copy, database, local Compose config, signing keystore or server credentials.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  createReadStream,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const { version } = readJson(join(root, "package.json"));
const output = process.argv[2]
  ? resolve(process.argv[2])
  : join(root, "out", "EMIMAP-" + version + "-server");
if (existsSync(output))
  throw new Error("输出目录已存在，已保留原文件。请指定新目录");
const validate = async (base) => {
  const clients = readJson(join(base, "clients.json"));
  const jimi = readJson(join(base, "jimi-release.json"));
  const expected = new Set(["clients.json", "jimi-release.json"]);
  for (const [item, name] of [
    [clients.android, "EMIMAP-" + version + "-android.apk"],
    [clients.windows, "EMIMAP-" + version + "-windows-x64.zip"],
    [jimi, "JimiMaster-" + version + "-win-x64.zip"],
  ]) {
    if (item?.version !== version || item.file !== name)
      throw new Error("缺少当前客户端清单 " + name);
    if (name.endsWith(".apk") && !/^[a-f0-9]{64}$/.test(item.certificate))
      throw new Error("缺少签名摘要");
    const file = join(base, name);
    const info = lstatSync(file);
    if (!info.isFile() || info.size !== item.size)
      throw new Error("文件大小不一致 " + name);
    const hash = createHash("sha256");
    for await (const part of createReadStream(file)) hash.update(part);
    if (hash.digest("hex") !== item.sha256)
      throw new Error("摘要校验失败 " + name);
    expected.add(name);
  }
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    if (!expected.has(entry.name) || !entry.isFile())
      throw new Error("下载目录中有清单以外的文件，请先核对 " + entry.name);
  }
};
await validate(join(root, "apps/web/public/downloads"));
mkdirSync(dirname(output), { recursive: true });
const temp = mkdtempSync(join(dirname(output), ".emimap-server-"));
try {
  execFileSync(
    process.execPath,
    [join(root, "scripts/assemble-runtime.mjs"), join(temp, "runtime")],
    { cwd: root, stdio: "inherit" },
  );
  await validate(join(temp, "runtime/public/downloads"));
  for (const name of [
    "deploy/README.md",
    "deploy/verify.mjs",
    "deploy/agentmapqa.md",
    "deploy/backup.sh",
    "deploy/init-env.sh",
    "deploy/restore-copy.sh",
    "deploy/Caddyfile",
    "deploy/Caddyfile.private",
    "deploy/Dockerfile.runtime",
    "deploy/compose.https.yml",
    "deploy/compose.private.yml",
    "deploy/compose.runtime.yml",
    "deploy/nginx.conf",
    "deploy/postgres-init.sql",
    "docker-compose.yml",
    ".env.example",
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
    "licenses/local-ops.MIT.txt",
    "licenses/postgresql.txt",
    "apps/web/scripts/create-news-invite.mjs",
    "docs/user-guide.md",
    "docs/routes.md",
    "docs/transfer.md",
    "docs/orbitrun.md",
  ]) {
    const file = join(root, name);
    if (!lstatSync(file).isFile()) throw new Error("缺少发布文件 " + name);
    cpSync(file, join(temp, name), { force: false, errorOnExist: true });
  }
  writeFileSync(
    join(temp, "README.md"),
    [
      "# EMIMAP " + version + " · 预编译服务器",
      "",
      "请先核对发布摘要并完整解压。使用 Node.js 24，在此目录执行以下命令。",
      "",
      "    node runtime/start.cjs",
      "",
      "打开 http://127.0.0.1:3000 。第一次访问将初始化本机数据库。按 Ctrl+C 结束。管理员和服务器 AI 默认关闭。",
      "",
      "升级 agentmapqa.xyz 请先阅读 [Muse 交接单](deploy/agentmapqa.md)。",
      "",
      "容器部署请阅读 [部署、备份与回退](deploy/README.md)，使用附带的 compose.runtime.yml 覆盖层。不要用 Web 文件服务器直接公开解压目录。",
      "",
      "[使用手册](docs/user-guide.md) · [MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)",
      "",
      "[路线与排期](docs/routes.md) · [设备直传](docs/transfer.md) · [OrbitRun 接入](docs/orbitrun.md)",
      "",
    ].join("\n"),
  );
  renameSync(temp, output);
  console.log(
    "已核对 Windows、Android 和基米大师，服务器目录",
    basename(output),
  );
} finally {
  if (existsSync(temp)) rmSync(temp, { recursive: true, force: true });
}
