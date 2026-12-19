const { spawn } = require("node:child_process");
const { join } = require("node:path");
const { randomBytes } = require("node:crypto");
const { createServer } = require("node:net");
const { readFileSync } = require("node:fs");

function availablePort(preferred) {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.unref();
    server.once("error", reject);
    server.listen(preferred, "127.0.0.1", () => {
      const port = server.address().port;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}
function childEnvironment(profile, folder, token, port) {
  const env = {};
  for (const name of [
    "PATH",
    "Path",
    "SystemDrive",
    "SystemRoot",
    "WINDIR",
    "WINDIR".toLowerCase(),
    "ComSpec",
    "LOCALAPPDATA",
    "APPDATA",
    "USERPROFILE",
    "TEMP",
    "TMP",
    "HOME",
    "LANG",
    "TZ",
    "LC_ALL",
    "TMPDIR",
    "XDG_CACHE_HOME",
    "XDG_DATA_HOME",
  ]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  // Public sources are accessed by this client only when requested. Server-side
  // model keys, admin passwords and proxies are intentionally not inherited.
  for (const key of [
    "ORBITRUN_BASE_URL",
    "ORBITRUN_USER",
    "ORBITRUN_PASSWORD",
    "ORBITRUN_QUEUE_WRITE",
    "NEWS_REFRESH_DAYS",
    "PUBLIC_DATA_OFFLINE",
    "OSM_USER_AGENT",
  ]) {
    if (process.env["EMIMAP_LOCAL_" + key])
      env[key] = process.env["EMIMAP_LOCAL_" + key];
  }
  return {
    ...env,
    HOSTNAME: "127.0.0.1",
    EMIMAP_BIND: "127.0.0.1",
    PORT: String(port),
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    DATABASE_URL: "pglite://" + join(folder, "database"),
    EMIMAP_DESKTOP: "1",
    EMIMAP_DESKTOP_TOKEN: token,
    EMIMAP_DESKTOP_PREFERENCES: profile.file,
  };
}

async function launch({ folder, root, executable, profile, onExit }) {
  const token = randomBytes(32).toString("hex");
  const previous = profile.read().port;
  // A stable origin keeps localStorage, history and browser preferences across restarts.
  const port = await availablePort(previous);
  if (!previous) profile.port(port);
  const origin = "http://127.0.0.1:" + port;
  const env = childEnvironment(profile, folder, token, port);
  const child = spawn(executable, [join(root, "service.cjs")], {
    cwd: root,
    windowsHide: true,
    env,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  let closing = false,
    ready = false,
    failed = false;
  const done = new Promise((resolve) => {
    function closed() {
      if (failed) return;
      failed = true;
      if (!closing && ready) onExit?.();
      resolve();
    }
    child.once("error", closed);
    child.once("exit", closed);
  });
  const stop = async () => {
    if (!closing && !failed) {
      closing = true;
      if (child.connected) child.send("stop", () => {});
      const force = setTimeout(() => {
        if (!failed) child.kill("SIGKILL");
      }, 3800);
      await done;
      clearTimeout(force);
    }
  };
  const deadline = Date.now() + 50000;
  while (Date.now() < deadline && !failed) {
    try {
      const res = await fetch(origin + "/api/health", {
        headers: { "x-emimap-desktop": token },
        cache: "no-store",
        signal: AbortSignal.timeout(8500),
        redirect: "error",
      });
      if (res.ok && (await res.json())?.data?.status === "healthy") {
        ready = true;
        return { origin, port, token, stop, identity: profile.identity("") };
      }
    } catch {
      /* The bundled database can take several seconds to initialize on first use. */
    }
    await Promise.race([
      done,
      new Promise((resolve) => setTimeout(resolve, 220)),
    ]);
  }
  await stop();
  throw new Error("service");
}

const permitted = new Set([
  "device",
  "os",
  "cpu",
  "cores",
  "threads",
  "gpu",
  "driver",
  "display",
  "memory",
  "available",
  "modules",
  "disks",
  "systemVolume",
  "free",
]);
function safeFields(text) {
  const data = JSON.parse(text);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("hardware");
  const result = {};
  for (const name of permitted) {
    const v = data[name];
    if (typeof v !== "string" || v.length > 256 || /[\p{Cc}\p{Cf}]/u.test(v))
      continue;
    if (v.trim()) result[name] = v.trim();
  }
  if (!Object.keys(result).length) throw new Error("hardware");
  return result;
}

function snapshotFields(text) {
  const info = safeFields(text);
  const data = JSON.parse(text);
  return {
    info,
    nativeFields: Object.keys(info).filter(
      (key) =>
        Array.isArray(data._nativeFields) && data._nativeFields.includes(key),
    ),
    compatibility: data._compatibility === true,
  };
}
function jimi(root) {
  const cwd = join(root, "jimi");
  const exe = join(cwd, "JimiMaster.exe");
  let active,
    busy = false;
  const failure = {
    ok: false,
    message: "无法启动内置组件，请确认是 Windows x64 完整包并重新解压。",
  };
  function present() {
    if (process.platform !== "win32") return false;
    try {
      return readFileSync(exe).subarray(0, 2).toString() === "MZ";
    } catch {
      return false;
    }
  }
  return {
    open() {
      if (!present()) return Promise.resolve(failure);
      if (active)
        return Promise.resolve({
          ok: false,
          message: "基米大师已在运行，请切换到对应窗口。",
        });
      return new Promise((resolve) => {
        const process = spawn(exe, [], { cwd, stdio: "ignore", shell: false });
        active = process;
        process.once("error", () => {
          active = undefined;
          resolve(failure);
        });
        process.once("spawn", () => {
          process.unref();
          resolve({ ok: true });
        });
        process.once("exit", () => {
          active = undefined;
        });
      });
    },
    read() {
      if (!present()) return Promise.resolve(failure);
      if (busy)
        return Promise.resolve({
          ok: false,
          message: "正在读取，请稍后再试。",
        });
      busy = true;
      return new Promise((resolve) => {
        const child = spawn(exe, ["--snapshot"], {
          cwd,
          windowsHide: true,
          stdio: ["ignore", "pipe", "ignore"],
          shell: false,
        });
        let size = 0;
        const parts = [];
        child.stdout.on("data", (part) => {
          size += part.length;
          if (size > 32768) child.kill();
          else parts.push(part);
        });
        const timer = setTimeout(() => child.kill(), 49000);
        function finish(ok) {
          clearTimeout(timer);
          busy = false;
          if (ok && size <= 32768)
            try {
              return resolve({
                ok: true,
                ...snapshotFields(Buffer.concat(parts).toString("utf8")),
              });
            } catch {
              /* No raw process output reaches the renderer. */
            }
          resolve({
            ok: false,
            message: "读取失败或已超时，请在基米大师中检查 CIM 服务与权限。",
          });
        }
        child.once("error", () => finish(false));
        child.once("close", (code) => finish(code === 0));
      });
    },
  };
}

module.exports = { launch, childEnvironment, safeFields, snapshotFields, jimi };
