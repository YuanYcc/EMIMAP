// Exercise an actual upgrade from the 0.3 schema. No external credentials, existing
// database path or public sources are used. Pass a trusted standalone directory.
import { PGlite } from "@electric-sql/pglite";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const starter = resolve(process.argv[2] || "out/runtime", "start.cjs");
await access(starter);
const original = await readFile(
  new URL("../drizzle/0000_initial_schema.sql", import.meta.url),
  "utf8",
);
assert.equal(
  createHash("sha256").update(original.replaceAll("\r\n", "\n")).digest("hex"),
  "428cc535688617d31bc7ed530b09024818c02975812deba977abefa866e1e512",
  "Do not edit the 0.3 schema in place",
);
const folder = await mkdtemp(join(tmpdir(), "emimap-upgrade-"));
const dir = join(folder, "legacy");
const owner = "legacy_workspace";
async function originalRows(db) {
  const rows = {};
  for (const [table, condition] of [
    ["site_bookmarks", "where not is_builtin"],
    ["site_favorites", ""],
    ["saved_places", ""],
    ["geo_query_history", ""],
    ["benchmark_runs", ""],
  ]) {
    rows[table] = (
      await db.query(
        "select * from " + table + " " + condition + " order by id",
      )
    ).rows;
    assert.equal(rows[table].length, 1, table);
  }
  return rows;
}
async function warmStart(index) {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((ok, fail) =>
    socket.close((err) => (err ? fail(err) : ok())),
  );
  const env = {
    DATABASE_URL: "pglite://" + dir,
    PUBLIC_DATA_OFFLINE: "1",
    NEWS_AUTO_REFRESH: "0",
    PORT: String(port),
    EMIMAP_BIND: "127.0.0.1",
    HOME: folder,
    USERPROFILE: folder,
  };
  for (const name of [
    "PATH",
    "SystemRoot",
    "SYSTEMROOT",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
  ]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const app = spawn(process.execPath, [starter], {
    env,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const closed = once(app, "close");
  const request = async (path, workspace = owner) => {
    const res = await fetch("http://127.0.0.1:" + port + "/api/" + path, {
      headers: { "x-omnikit-client-id": workspace },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    assert.equal(res.status, 200, path);
    return res.json();
  };
  try {
    const deadline = Date.now() + 30000;
    for (;;) {
      try {
        const health = await request("health");
        assert.equal(health.data.status, "healthy");
        break;
      } catch (error) {
        if (
          app.exitCode !== null ||
          Date.now() > deadline ||
          error.cause?.code !== "ECONNREFUSED"
        )
          throw error;
        await delay(220);
      }
    }
    const [sites, star, places, history, board, other] = await Promise.all([
      request("hub/sites"),
      request("hub/sites?favorites=true"),
      request("geo/places"),
      request("geo/history"),
      request("bench/leaderboard"),
      request("hub/sites", "other_workspace"),
    ]);
    assert.equal(sites.data.items.length, 25);
    assert.equal(other.data.items.length, 24);
    assert.equal(star.data.items.length, 1);
    assert.equal(star.data.items[0].url, "https://example.org/");
    assert.equal(places.data.items[0].notes, "升级演练");
    assert.equal(history.data.items[0].prompt, "历史提问");
    assert.deepEqual(
      board,
      [],
      "legacy workloads must not appear in the new ranking",
    );
    console.log(
      "PASS startup",
      index,
      "· 24 built-ins, private bookmark, favorite, place, history and separated ranking",
    );
  } finally {
    if (app.exitCode === null) app.kill("SIGTERM");
    const kill = setTimeout(() => app.kill("SIGKILL"), 12000);
    try {
      await closed;
    } finally {
      clearTimeout(kill);
    }
  }
}

try {
  const old = new PGlite(dir);
  let rows;
  try {
    await old.exec(original);
    await old.exec(`
   INSERT INTO site_bookmarks (owner_client_id,slug,name,url,domain,category,description)
     VALUES ('legacy_workspace','before','原有网址','https://example.org/','example.org','custom','测试数据');
   INSERT INTO site_favorites (client_id,site_id) SELECT owner_client_id,id FROM site_bookmarks;
   INSERT INTO saved_places (client_id,name,latitude,longitude,notes)
     VALUES ('legacy_workspace','上海',31.2304,121.4737,'升级演练');
   INSERT INTO geo_query_history (client_id,place_name,latitude,longitude,prompt,ai_analysis)
     VALUES ('legacy_workspace','上海',31.2304,121.4737,'历史提问','历史记录样本');
   INSERT INTO benchmark_runs (execution_mode,suite_version,os_info,cpu_label,gpu_label,logical_cores,
     cpu_single_score,cpu_multi_score,gpu_score,memory_score,storage_score,total_score)
     VALUES ('browser-cpu','legacy','fixture','fixture','fixture',2,100,200,300,400,500,1500);
   `);
    rows = await originalRows(old);
  } finally {
    await old.close();
  }
  for (const attempt of [1, 2]) {
    await warmStart(attempt);
    const db = new PGlite(dir);
    try {
      assert.deepEqual(await originalRows(db), rows);
      const item = await db.query(
        "select to_regclass('news_snapshots')::text as feeds, to_regclass('benchmark_runs_leaderboard_idx')::text as ranking",
      );
      assert.deepEqual(item.rows[0], {
        feeds: "news_snapshots",
        ranking: "benchmark_runs_leaderboard_idx",
      });
      console.log(
        "PASS upgrade",
        attempt,
        "· all original rows unchanged, new table and ranking index available",
      );
    } finally {
      await db.close();
    }
  }
} finally {
  await rm(folder, { recursive: true, force: true });
}
