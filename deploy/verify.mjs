// Read-only checks. No login, personal API key, remote refresh or benchmark submission.
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const home = new URL(process.argv[2] || "http://127.0.0.1:3000");
if (
  home.href !== home.origin + "/" ||
  !(
    home.protocol === "https:" ||
    (home.protocol === "http:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(home.hostname))
  )
)
  throw new Error("请提供站点 HTTPS 根地址或本机回环 HTTP 地址");
const verify = process.argv.includes("--downloads");
const matchRelease = process.argv.includes("--match-package");
async function request(path, status = 200, headers = {}) {
  const res = await fetch(new URL(path, home), {
    cache: "no-store",
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(
      path.startsWith("/downloads/") ? 300_000 : 20_000,
    ),
    headers: { "accept-encoding": "identity", ...headers },
  });
  assert.equal(res.status, status, path + " 返回 HTTP " + res.status);
  return res;
}
const health = await request("/api/health");
assert.match(health.headers.get("cache-control") ?? "", /no-store/);
assert.equal((await health.json()).data.status, "healthy");
const root = await request("/");
const cookie = root.headers.get("set-cookie") ?? "";
assert.match(cookie, /omnikit_cid=/);
assert.match(cookie, /HttpOnly/i);
if (home.protocol === "https:") assert.match(cookie, /;\s*Secure/i);
assert.match(await root.text(), /EMIMAP/);
for (const route of [
  "/api/admin/status",
  "/api/admin/console",
  "/api/ai/status",
]) {
  const forbidden = await request(route, 403);
  assert.equal((await forbidden.json()).ok, false);
  assert.match(forbidden.headers.get("cache-control") ?? "", /no-store/);
}
const [atlas, ranking, downloads] = await Promise.all([
  request("/atlas/countries.geojson"),
  request("/api/bench/leaderboard"),
  request("/downloads"),
]);
assert.ok((await atlas.json()).features.length >= 180);
assert.ok(Array.isArray(await ranking.json()));
const page = await downloads.text();
assert.match(page, /下载中心/);
const [notices, gallery] = await Promise.all([
  request("/third-party-licenses.txt"),
  request("/jimi/jimi-device.png"),
]);
assert.match(page, /third-party-licenses\.txt/);
assert.match(await notices.text(), /laogou717/);
assert.equal(
  Buffer.from(await gallery.arrayBuffer())
    .subarray(0, 8)
    .toString("hex"),
  "89504e470d0a1a0a",
);
console.log("站点、工作区、管理权限、地图、榜单、截图、许可和下载页通过");
if (matchRelease) {
  const local = await request("/api/desktop/orbit", 403);
  assert.match(local.headers.get("cache-control") ?? "", /no-store/);
  console.log("公网拒绝桌面配对接口");
}
if (verify || matchRelease) {
  const manifest = await (await request("/downloads/clients.json")).json();
  const jimi = await (await request("/jimi-master")).text();
  manifest.jimi = await (await request("/downloads/jimi-release.json")).json();
  if (matchRelease) {
    const { readFile } = await import("node:fs/promises");
    const local = async (name) =>
      JSON.parse(await readFile(
        new URL("../runtime/public/downloads/" + name, import.meta.url), "utf8",
      ));
    const expected = await local("clients.json");
    expected.jimi = await local("jimi-release.json");
    for (const os of ["windows", "android", "jimi"]) {
      assert.deepEqual(manifest[os], expected[os], os + " 线上清单与安装包不一致");
    }
    for (const route of ["/map", "/library", "/wanjiqi"]) {
      const html = await (await request(route)).text();
      assert.match(html, /EMIMAP/);
    }
    console.log("地图、资料库、设备页和三个客户端下载清单与当前包核对通过");
  }
  for (const os of ["windows", "android", "jimi"]) {
    const item = manifest[os];
    const view = os === "jimi" ? jimi : page;
    assert.match(item.file, /^(?:EMIMAP|JimiMaster)-[\w.-]{1,60}\.(zip|apk)$/);
    assert.ok(
      view.includes(item.sha256) && view.includes(item.file),
      "下载页未展示 " + os + " 安装包",
    );
    if (os === "android") assert.match(item.certificate, /^[0-9a-f]{64}$/);
    const path = "/downloads/" + item.file;
    const part = await request(path, 206, { Range: "bytes=0-3" });
    assert.equal(
      Buffer.from(await part.arrayBuffer()).toString("hex"),
      "504b0304",
    );
    if (!verify) continue;
    const file = await request(path);
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of file.body) {
      size += chunk.byteLength;
      hash.update(chunk);
    }
    assert.equal(size, item.size);
    assert.equal(hash.digest("hex"), item.sha256);
    console.log(item.file, size, item.sha256);
  }
}
