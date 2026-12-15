const {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  existsSync,
  rmSync,
} = require("node:fs");
const { join } = require("node:path");
const { createHmac, randomBytes } = require("node:crypto");

function normalizeSite(value) {
  if (typeof value !== "string" || value.length > 300 || /[\s\\?#]/.test(value))
    throw new Error("address");
  if (value === "") return "";
  const site = new URL(value);
  if (
    site.pathname !== "/" ||
    site.username ||
    site.password ||
    !site.hostname ||
    (site.protocol !== "https:" &&
      !(
        site.protocol === "http:" &&
        site.hostname === "127.0.0.1" &&
        site.port
      ))
  )
    throw new Error("address");
  return site.origin;
}

function settingsAt(folder) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, "desktop.json");
  let state;
  if (existsSync(file)) {
    const disk = JSON.parse(readFileSync(file, "utf8"));
    if (
      disk.version !== 1 ||
      !/^[a-f0-9]{64}$/.test(disk.id) ||
      !Number.isInteger(disk.port) ||
      disk.port < 0 ||
      disk.port > 65535
    )
      throw new Error("profile");
    const site = normalizeSite(disk.server);
    state = {
      version: 1,
      id: disk.id,
      port: disk.port,
      server: site,
      news: !!site && disk.news === true,
    };
  } else {
    state = {
      version: 1,
      id: randomBytes(32).toString("hex"),
      port: 0,
      server: "",
      news: false,
    };
  }
  function update(patch) {
    const next = { ...state, ...patch };
    const temp = file + "." + randomBytes(6).toString("hex");
    try {
      writeFileSync(temp, JSON.stringify(next, null, 2), {
        mode: 0o600,
        flag: "wx",
        flush: true,
      });
      renameSync(temp, file);
      state = next;
    } finally {
      rmSync(temp, { force: true });
    }
  }
  return {
    file,
    read: () => ({ ...state }),
    identity: (origin) =>
      "wk_" +
      createHmac("sha256", state.id)
        .update(origin || "local")
        .digest("hex")
        .slice(0, 40),
    port: (port) => {
      if (!Number.isInteger(port) || port < 1024 || port > 65535)
        throw new Error("port");
      update({ port });
    },
    setServer: (server, news) => {
      const url = normalizeSite(server);
      update({ server: url, news: !!url && news === true });
    },
  };
}
module.exports = { settingsAt, normalizeSite };
