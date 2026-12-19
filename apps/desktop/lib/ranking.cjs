const { request: requestTLS } = require("node:https");
const { request: requestLocal } = require("node:http");
const { normalizeSite } = require("./profile.cjs");
const actions = Object.freeze({
  list: ["GET", "/api/bench/leaderboard"],
  challenge: ["POST", "/api/bench/challenge"],
  publish: ["POST", "/api/bench/leaderboard"],
});
const uuid = (s) =>
  typeof s === "string" &&
  /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s);
const cores = (n) => Number.isInteger(n) && n > 0 && n <= 1024;
function publishBody(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Object.keys(input).length !== 4 ||
    !uuid(input.id) ||
    !cores(input.logicalCores) ||
    !Number.isInteger(input.proof) ||
    input.proof < 0 ||
    input.proof > 0xffffffff ||
    !Number.isFinite(input.durationMs) ||
    input.durationMs < 1 ||
    input.durationMs > 30000
  )
    throw new Error("submission");
  const { id, logicalCores, proof, durationMs } = input;
  return JSON.stringify({ id, logicalCores, proof, durationMs });
}

function validResponse(action, value) {
  if (action === "list")
    return (
      Array.isArray(value) &&
      value.length <= 20 &&
      value.every(
        (item) =>
          item &&
          uuid(item.id) &&
          cores(item.logicalCores) &&
          Number.isInteger(item.cpuSingleScore) &&
          item.cpuSingleScore > 0 &&
          typeof item.osInfo === "string" &&
          item.osInfo.length <= 120 &&
          Number.isFinite(Date.parse(item.createdAt)),
      )
    );
  if (!value || !uuid(value.id)) return false;
  if (action === "challenge")
    return (
      Number.isInteger(value.seed) &&
      value.seed >= 1 &&
      value.seed <= 0x7fffffff
    );
  return action === "publish";
}

// The renderer cannot pass a URL path, headers or a raw HTTP body. No cookies,
// news passes, environment proxies or AI keys are involved in this transport.
function rankingRequest(origin, identity, action, payload) {
  if (
    !origin ||
    normalizeSite(origin) !== origin ||
    !Object.hasOwn(actions, action)
  )
    throw new Error("address");
  const [method, pathname] = actions[action];
  const body = action === "publish" ? publishBody(payload) : undefined;
  if (action !== "publish" && payload !== undefined) throw new Error("payload");
  const request = origin.startsWith("https:") ? requestTLS : requestLocal;
  const agent =
    process.platform === "win32"
      ? "Windows"
      : process.platform === "darwin"
        ? "Macintosh"
        : "Linux";
  return new Promise((resolve) => {
    const fail = (status) => resolve({ ok: false, status });
    const req = request(
      new URL(pathname, origin),
      {
        method,
        agent: false,
        headers: {
          Accept: "application/json",
          "x-omnikit-client-id": identity,
          "User-Agent": "EMIMAP/0.5 (" + agent + ")",
          ...(body
            ? {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(body),
              }
            : {}),
        },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (
          status !== (action === "publish" ? 201 : 200) ||
          !res.headers["content-type"]
            ?.toLowerCase()
            .includes("application/json")
        ) {
          res.destroy();
          fail(status);
          return;
        }
        let size = 0;
        const buffers = [];
        res.on("data", (part) => {
          size += part.length;
          if (size > 65536) {
            fail(502);
            req.destroy();
            return;
          }
          buffers.push(part);
        });
        res.on("error", () => fail(502));
        res.on("end", () => {
          try {
            const value = JSON.parse(Buffer.concat(buffers).toString("utf8"));
            if (!validResponse(action, value)) {
              fail(502);
              return;
            }
            resolve({ ok: true, status, body: value });
          } catch {
            fail(502);
          }
        });
      },
    );
    const timer = setTimeout(() => {
      fail(504);
      req.destroy();
    }, 11000);
    req.on("close", () => clearTimeout(timer));
    req.on("error", () => fail(502));
    req.end(body);
  });
}

function connections(profile, forbidden, request = rankingRequest) {
  let locked = false,
    lastConnected = "";
  function state() {
    const { server: url, news } = profile.read();
    return { url, online: !!url && lastConnected === url, news };
  }
  return {
    state,
    async change(value, useNews) {
      if (locked)
        return { ok: false, message: "正在处理上一次连接，请稍后再试。" };
      locked = true;
      try {
        const server = normalizeSite(value);
        if (server === forbidden) throw new Error("address");
        if (server) {
          const tested = await request(
            server,
            profile.identity(server),
            "list",
          );
          if (!tested.ok)
            return {
              ok: false,
              message:
                "未连接到兼容的 EMIMAP 榜单。请检查地址、证书与服务状态，原设置已保留。",
            };
        }
        const current = profile.read();
        profile.setServer(
          server,
          useNews === undefined
            ? current.server === server && current.news
            : useNews,
        );
        lastConnected = server;
        return {
          ok: true,
          message: server
            ? "已连接。只有手动发布时才提交成绩。"
            : "已断开，恢复本机榜单和新闻。",
        };
      } catch {
        return {
          ok: false,
          message:
            "请填写可信的 HTTPS 站点根地址，不能带路径、凭据或查询参数。",
        };
      } finally {
        locked = false;
      }
    },
    async send(expected, action, payload) {
      const { server } = profile.read();
      if (!server || server !== expected || locked)
        return { ok: false, status: 403 };
      try {
        const result = await request(
          server,
          profile.identity(server),
          action,
          payload,
        );
        if (profile.read().server !== server) return { ok: false, status: 409 };
        lastConnected = result.ok ? server : "";
        return result;
      } catch {
        return { ok: false, status: 400 };
      }
    },
  };
}
module.exports = { connections, rankingRequest, validResponse, publishBody };
