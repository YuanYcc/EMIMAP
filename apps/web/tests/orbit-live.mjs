// Run only with an explicitly supplied local OrbitRun binary and EMIMAP
// standalone build. Both services use temporary homes and loopback ports.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { createLoopbackHttps } from "./loopback-https.mjs";
import { chromium, firefox, webkit, expect as check } from "@playwright/test";

const expect = check.configure({ timeout: 15000 });
const engine = process.env.ORBIT_TEST_BROWSER || "chromium";
const browsers = { chromium, firefox, webkit };
if (!Object.hasOwn(browsers, engine))
  throw Error("ORBIT_TEST_BROWSER must be chromium, firefox or webkit");

// These configurations must never offer or store a reservation, even when
// a caller posts directly to the administrator route.
const accessCases = {
  "--read-only": ["ready", "ready", 403, "只读连接"],
  "--disabled": ["disabled", "disabled", 403, "未配置"],
  "--no-queue": ["ready", "unsupported", 502, "未开放队列"],
  "--no-credentials": ["denied", "denied", 403, "访问被拒绝"],
  "--invalid-config": ["invalid", "invalid", 403, "配置无效"],
};
const [binary, runtime, option] = process.argv.slice(2);
const accessCase = Object.hasOwn(accessCases, option)
  ? accessCases[option]
  : undefined;
if (!binary || !runtime || (option && option !== "--stress" && !accessCase))
  throw Error(
    "node apps/web/tests/orbit-live.mjs PATH_TO_ORBITRUN PATH_TO_RUNTIME [--stress|" +
      Object.keys(accessCases).join("|") +
      "]",
  );
const executable = path.resolve(binary);
const entry = path.resolve(runtime, "start.cjs");
await Promise.all([access(executable), access(entry)]);
const out = path.resolve("out");
await mkdir(out, { recursive: true });
const home = await mkdtemp(path.join(out, "orbit-check-"));
const dbPath = path.join(home, "onwatch.db");
const board = () =>
  readFile(path.join(home, "queue.json"), "utf8").then(
    (raw) => JSON.parse(raw).jobs,
  );
const admin = randomBytes(24).toString("hex");
const password = randomBytes(24).toString("hex");
const children = [];
const env = {
  HOME: home,
  USERPROFILE: home,
  TMPDIR: home,
  PATH:
    process.platform === "win32"
      ? process.env.SystemRoot + "\\System32"
      : "/usr/bin:/bin",
  ...(process.platform === "win32"
    ? {
        SystemRoot: process.env.SystemRoot,
        LOCALAPPDATA: home,
        TEMP: home,
        TMP: home,
      }
    : {}),
  SOUNDINGLINE_VAULT_BACKEND: "file",
};
function start(bin, args, config) {
  const child = spawn(bin, args, {
    cwd: home,
    env: { ...env, ...config },
    stdio: "ignore",
  });
  child.once("error", () => {
    child.failed = true;
  });
  children.push(child);
  return child;
}
async function stop(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill();
  const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
  await exited;
  clearTimeout(timer);
}
async function port() {
  const server = createServer();
  await new Promise((ok, fail) =>
    server.on("error", fail).listen(0, "127.0.0.1", ok),
  );
  const assigned = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return String(assigned);
}
async function ready(proc, url) {
  for (let attempt = 0; attempt < 100; attempt++) {
    assert.ok(
      !proc.failed && proc.exitCode === null && proc.signalCode === null,
      "service stopped before " + url,
    );
    const ok = await fetch(url, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
    if (ok) return;
    await delay(250);
  }
  throw Error("service unavailable " + url);
}

function seedWindows() {
  const db = new DatabaseSync(dbPath, { readOnly: false });
  try {
    db.exec("BEGIN IMMEDIATE");
    const snapshot = db.prepare(
      "INSERT INTO codex_snapshots(captured_at,account_id,quota_count) VALUES (?,1,2)",
    );
    const quota = db.prepare(
      "INSERT INTO codex_quota_values (snapshot_id,quota_name,utilization,resets_at) VALUES (?,?,?,?)",
    );
    const now = Date.now();
    const time = (minute) =>
      new Date(now + minute * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    for (let minute = -4; minute <= -1; minute++) {
      const id = snapshot.run(time(minute)).lastInsertRowid;
      quota.run(id, "five_hour", 36, time(120));
      quota.run(id, "seven_day", 89.5, time(3600));
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

// Roughly one year of two-minute polling. Insert older data after the four
// current samples to catch implementations that trust IDs over timestamps.
function seedLongHistory() {
  const db = new DatabaseSync(dbPath, { readOnly: false });
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const last = db
      .prepare("SELECT MAX(id) AS id FROM codex_snapshots")
      .get().id;
    db.exec(`
   WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<264000)
   INSERT INTO codex_snapshots (captured_at,account_id,quota_count)
   SELECT strftime('%Y-%m-%dT%H:%M:%SZ','now',printf('-%d seconds',i*120+1200)),1,2 FROM n;
  `);
    const insert =
      db.prepare(`INSERT INTO codex_quota_values(snapshot_id,quota_name,utilization,resets_at)
    SELECT id,?,99,captured_at FROM codex_snapshots WHERE id>?`);
    for (const name of ["five_hour", "seven_day"])
      assert.equal(insert.run(name, last).changes, 264000);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

function submitToOrbit(url, key, reservation) {
  return fetch(url + "/api/v1/queue?view=summary", {
    method: "POST",
    headers: {
      Authorization:
        "Basic " + Buffer.from("runner:" + password).toString("base64"),
      "X-Requested-With": "EMIMAP",
      "Idempotency-Key": key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(reservation),
    signal: AbortSignal.timeout(12000),
  });
}

async function stress(url) {
  // 24 CLI writers and 24 HTTP reservations submitted twice. Each HTTP pair
  // uses a distinct request ID and must yield exactly one stored job.
  const before = (await board()).length;
  const tasks = [];
  for (let i = 0; i < 24; i++) {
    const id = randomUUID();
    const http = async () => {
      const res = await submitToOrbit(url, id, {
        project: "HTTP " + i,
        task_type: "test",
        priority: 2,
        mode: "manual",
        reserved: 0.01,
        min_remaining: 0.1,
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.receipt?.id, "manual-" + id);
      assert.ok(body.jobs.length <= 40);
      assert.ok(!JSON.stringify(body).includes('"command"'));
    };
    const cli = () =>
      new Promise((resolve, reject) => {
        const child = spawn(
          executable,
          [
            "queue",
            "add",
            "--file",
            path.join(home, "queue.json"),
            "--mode",
            "manual",
            "--project",
            "CLI " + i,
            "--reset",
            new Date(Date.now() + 7200000).toISOString(),
          ],
          { cwd: home, env, stdio: "ignore", timeout: 12000 },
        );
        child.on("error", reject);
        child.on("exit", (code) =>
          code === 0 ? resolve() : reject(Error("CLI exit " + code)),
        );
      });
    tasks.push(http, cli, http);
  }
  const workers = await Promise.allSettled(
    Array.from({ length: 8 }, async () => {
      while (tasks.length) await tasks.shift()();
    }),
  );
  for (const worker of workers)
    if (worker.status === "rejected") throw worker.reason;
  const added = (await board()).slice(before);
  assert.equal(added.length, 48);
  assert.equal(new Set(added.map((j) => j.project)).size, 48);
  assert.ok(
    added.every(
      (j) => j.mode === "manual" && !j.authorized && !j.command?.length,
    ),
  );
  console.log("8 路并发、72 次混合写入得到 48 个独立手动项目");
}

let browser, tls, context;
async function verify() {
  const orbitPort = await port();
  const orbitURL = "http://127.0.0.1:" + orbitPort;
  const startOrbit = () =>
    start(executable, ["--test", "--debugstdout"], {
      ONWATCH_HOST: "127.0.0.1",
      ONWATCH_PORT: orbitPort,
      ONWATCH_DB_PATH: dbPath,
      ONWATCH_EXPERIMENTAL: option === "--no-queue" ? "0" : "1",
      ONWATCH_ADMIN_USER: "runner",
      ONWATCH_ADMIN_PASS: password,
    });
  const orbit = startOrbit();
  await ready(orbit, orbitURL + "/api/v1/health");
  const webPort = await port();
  const upstream = "http://127.0.0.1:" + webPort;
  const web = start(process.execPath, [entry], {
    PORT: webPort,
    EMIMAP_BIND: "127.0.0.1",
    DATABASE_URL: "memory://",
    PUBLIC_DATA_OFFLINE: "1",
    ADMIN_PASSWORD: admin,
    ORBITRUN_BASE_URL: orbitURL,
    ORBITRUN_USER: "runner",
    ORBITRUN_PASSWORD: password,
    ORBITRUN_QUEUE_WRITE: option === "--read-only" ? "0" : "1",
    ...(option === "--no-credentials"
      ? { ORBITRUN_USER: "", ORBITRUN_PASSWORD: "" }
      : {}),
    ...(option === "--disabled" ? { ORBITRUN_BASE_URL: "" } : {}),
    ...(option === "--invalid-config"
      ? { ORBITRUN_BASE_URL: "http://nonlocal.invalid" }
      : {}),
  });
  await ready(web, upstream + "/api/health");
  if (engine === "webkit")
    tls = await createLoopbackHttps(upstream, { tmpRoot: home });
  const baseURL = tls?.origin ?? upstream;
  if (engine === "chromium") {
    const chromiumPath =
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (await access("/usr/bin/chromium").then(
        () => "/usr/bin/chromium",
        () => undefined,
      ));
    browser = await chromium.launch({
      executablePath: chromiumPath,
      args: ["--disable-dev-shm-usage"],
    });
  } else browser = await browsers[engine].launch();
  const options = {
    colorScheme: "light",
    viewport: { width: 1366, height: 900 },
  };
  context = tls
    ? await tls.newContext(browser, options)
    : await browser.newContext({ ...options, baseURL });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.name));
  const api = "/api/admin/console";
  const post = async (payload, headers = {}) =>
    page.request.post(api, {
      headers: { "x-emimap-action": "reserve", ...headers },
      data: payload,
    });
  const snapshot = async () => {
    const res = await page.request.get(api);
    assert.equal(res.status(), 200);
    assert.match(res.headers()["cache-control"], /no-store/);
    const raw = await res.text();
    assert.ok(
      !raw.includes(password) &&
        !raw.includes(admin) &&
        !raw.includes('"command"') &&
        !raw.includes('"evidence"'),
    );
    return JSON.parse(raw).data.orbit;
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  const captures = process.env.ORBIT_TEST_CAPTURES;
  const capture = async (name) => {
    if (!captures) return;
    await mkdir(captures, { recursive: true });
    await page.screenshot({
      path: path.join(captures, name + ".png"),
      fullPage: !["orbit-review", "orbit-receipt"].includes(name),
    });
  };
  const fits = async () => {
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    const overflow = await page.evaluate(() => {
      if (document.documentElement.scrollWidth <= window.innerWidth + 1) return;
      return {
        width: window.innerWidth,
        page: document.documentElement.scrollWidth,
        elements: [...document.querySelectorAll(".ops *")]
          .filter(
            (el) => el.getBoundingClientRect().right > window.innerWidth + 1,
          )
          .slice(0, 12)
          .map(
            (el) =>
              el.tagName +
              "." +
              el.className +
              " " +
              Math.round(el.getBoundingClientRect().right),
          ),
      };
    });
    if (overflow) await capture("orbit-overflow");
    assert.ok(!overflow, JSON.stringify(overflow));
  };
  const update = async (fail = false, status = fail ? 503 : 200) => {
    if (fail)
      await page.route(
        "**" + api,
        (route) =>
          route.fulfill({
            status: 503,
            json: { ok: false, error: { message: "模拟短暂离线" } },
          }),
        { times: 1 },
      );
    const next = page.waitForResponse(
      (res) => res.url() === baseURL + api && res.request().method() === "GET",
    );
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    assert.equal((await next).status(), status);
  };
  assert.equal((await page.request.get(api)).status(), 403);
  assert.equal((await post({})).status(), 403);
  await page.goto("/login");
  await page.getByLabel("账号", { exact: true }).fill("Admin");
  await page.getByLabel("密码").fill(admin);
  await button("登录").click();
  await page.waitForURL("**/admin");
  await page.locator("#console-orbit").click();
  if (accessCase) {
    const [state, queue, status, label] = accessCase;
    const got = await snapshot();
    assert.equal(got.state, state);
    assert.equal(got.queue.state, queue);
    assert.equal(got.queue.writable, false);
    await expect(page.locator(".ops")).toContainText(label);
    await expect(button("手动预约")).toHaveCount(0);
    const response = await post({
      project: "只读测试",
      priority: 3,
      reserved: 10,
      minRemaining: 30,
      type: "test",
    });
    assert.equal(response.status(), status);
    const records = await board().catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    assert.equal(records.length, 0);
    assert.deepEqual(errors, []);
    console.log(label, "· 已确认写入受限，队列为空");
    return;
  }
  await expect(page.getByText(/暂无用量样本/)).toBeVisible({ timeout: 15000 });
  await page.getByLabel("30 秒自动刷新").uncheck();
  await expect(button("刷新服务状态")).toBeEnabled();
  const blank = await snapshot();
  assert.equal(blank.state, "ready");
  assert.ok(blank.agents.length > 0);
  assert.equal(blank.queue.total, 0);
  assert.ok(blank.queue.writable);
  console.log(blank.agents.length + " 个工具，空库无用量读数");
  await button("手动预约").click();
  const modal = page.locator("#queue-reserve");
  await modal.getByLabel("项目简称").fill("无重置点验收");
  await button("核对预约").click();
  await expect(modal.getByText(/未提供重置时间/)).toBeVisible();
  await button("返回修改").click();
  await expect(modal.getByLabel("项目简称")).toHaveValue("无重置点验收");
  assert.equal((await snapshot()).queue.total, 0);
  await button("核对预约").click();
  await button("确认发送预约").click();
  await expect(modal.getByRole("status")).toContainText("未登记重置时间");
  await update(true);
  await expect(page.locator(".ops > [role=alert]")).toContainText(
    "模拟短暂离线",
  );
  await expect(modal.getByRole("status")).toContainText("未登记重置时间");
  await button("查看队列").click();
  await expect(page.locator(".orbit-queue")).toContainText("无重置点验收");
  seedWindows();
  const source = await snapshot();
  assert.equal(
    source.agents.find((a) => a.name === "Codex CLI")?.remaining,
    64,
  );
  assert.ok(source.codexWindow?.reset);
  const manual = {
    project: "核对重置时间",
    priority: 3,
    type: "development",
    reserved: 10,
    minRemaining: 30,
  };
  assert.equal(
    (await post({ ...manual, command: "not allowed" })).status(),
    400,
  );
  assert.equal(
    (
      await post({
        ...manual,
        resetsAt: new Date(Date.now() + 600000).toISOString(),
      })
    ).status(),
    409,
  );
  assert.equal((await board()).length, 1);
  await button("刷新服务状态").click();
  const codex = page
    .locator(".orbit-agents li")
    .filter({ hasText: "Codex CLI" });
  await expect(codex).toContainText("64% 剩余");
  await button("仅已检测").click();
  await expect(page.locator(".orbit-agents li")).toHaveCount(1);
  const dual = !!source.agents.find((a) => a.name === "Codex CLI")?.windows
    ?.seven_day;
  if (dual) {
    await expect(codex).toContainText("10.5% 剩余");
    await codex.getByText("额度试算").click();
    await codex.getByLabel("5 小时消耗").fill("10");
    await codex.getByLabel("7 天消耗").fill("11");
    await expect(codex.getByRole("status")).toContainText("超过余额");
    await codex.getByLabel("7 天消耗").fill("4");
    await expect(codex.getByRole("status")).toContainText("余额均足够");
    await expect(codex).toContainText("预计剩余 6.5%");
  } else await expect(codex).toContainText("未注明周期");
  await fits();
  await capture("orbit-desktop");
  await button("切换为深色主题").click();
  await expect(button("切换为浅色主题")).toBeVisible();
  await capture("orbit-dark");
  await button("切换为浅色主题").click();
  for (const width of [1024, 768, 320, 375]) {
    await page.setViewportSize({ width, height: 812 });
    await fits();
  }
  await capture("orbit-mobile");
  await button("手动预约").click();
  await modal.getByLabel("项目简称").fill("sk-this-is-a-test-label");
  await button("核对预约").click();
  await expect(modal.getByRole("alert")).toContainText("密钥");
  await modal.getByLabel("项目简称").fill(manual.project);
  await modal.getByLabel("最低剩余").fill("30");
  await modal.getByLabel("预留配额").fill("10");
  await expect(modal.getByRole("checkbox")).toBeChecked();
  await button("核对预约").click();
  await expect(modal).toContainText("10% / 30%");
  await capture("orbit-review");
  await update(true);
  await expect(modal).toContainText("等待恢复");
  await expect(button("确认发送预约")).toBeDisabled();
  await update();
  await expect(button("确认发送预约")).toBeEnabled();
  const sent = page.waitForResponse(
    (res) => res.url() === baseURL + api && res.request().method() === "POST",
  );
  await button("确认发送预约").click();
  const receipt = await sent;
  assert.equal(receipt.status(), 201);
  await expect(modal.getByRole("status")).toContainText("已登记 · 就绪");
  const submitted = JSON.parse(receipt.request().postData());
  assert.deepEqual(submitted, {
    ...manual,
    resetsAt: source.codexWindow.reset,
  });
  assert.equal((await post(submitted)).status(), 429);
  await capture("orbit-receipt");
  await button("查看队列").click();
  await expect(page.locator(".orbit-queue")).toContainText(manual.project);
  const saved = await board();
  assert.equal(saved.length, 2);
  assert.ok(
    saved.every(
      (j) => j.mode === "manual" && !j.authorized && !j.command?.length,
    ),
  );
  assert.equal(
    Date.parse(saved[1].resets_at),
    Date.parse(source.codexWindow.reset),
  );
  console.log(
    dual ? "两个周期独立试算通过" : "兼容单窗口接口",
    "· 已核对登记、回执、重复提交和权限",
  );
  if (option === "--stress") {
    assert.ok(
      source.queue.idempotent,
      "--stress 需要支持预约标识的 OrbitRun 开发分支",
    );
    seedLongHistory();
    const started = performance.now();
    const large = await snapshot();
    const latest = large.agents.find((a) => a.name === "Codex CLI");
    assert.equal(large.state, "ready");
    assert.equal(latest?.windows?.five_hour?.remaining, 64);
    assert.equal(latest?.windows?.seven_day?.remaining, 10.5);
    assert.equal(large.queue.jobs[0]?.status, "ready");
    console.log(
      "追加 26.4 万条历史快照后，读取控制台耗时",
      Math.round(performance.now() - started),
      "ms",
    );
    await stress(orbitURL);
    // Reopen the same queue with a new process. The original job is now
    // outside the 40-job summary but its key and receipt must still work.
    await stop(orbit);
    await ready(startOrbit(), orbitURL + "/api/v1/health");
    const key = await receipt.request().headerValue("Idempotency-Key");
    assert.ok(key && saved[1].id === "manual-" + key);
    const original = {
      project: submitted.project,
      priority: submitted.priority,
      task_type: submitted.type,
      mode: "manual",
      reserved: submitted.reserved / 100,
      min_remaining: submitted.minRemaining / 100,
      resets_at: submitted.resetsAt,
    };
    const retry = await submitToOrbit(orbitURL, key, original);
    assert.equal(retry.status, 200);
    const replayed = await retry.json();
    assert.equal(replayed.total, 50);
    assert.equal(replayed.receipt.id, saved[1].id);
    assert.equal(replayed.receipt.project, submitted.project);
    assert.ok(!replayed.jobs.some((j) => j.project === submitted.project));
    const conflict = await submitToOrbit(orbitURL, key, {
      ...original,
      project: "不同的预约",
    });
    assert.equal(conflict.status, 409);
    await conflict.body?.cancel();
    assert.equal((await board()).length, 50);
    console.log("已验证跨进程重启后的旧回执和标识冲突，未增加记录");
    const result = await snapshot();
    assert.equal(result.queue.total, 50);
    assert.equal(result.queue.jobs.length, 40);
    await button("刷新服务状态").click();
    await page.getByLabel("搜索预约项目").fill("HTTP");
    await page.getByLabel("预约状态").selectOption("blocked");
    await expect(page.locator(".orbit-queue li").first()).toContainText("HTTP");
    await fits();
  }
  // Tasks are browser-local. Only selected reservation fields may cross
  // the boundary, even for a note, title and due date entered together.
  await page.locator("#console-tasks").click();
  await button("新建任务").click();
  const editor = page.locator("#task-box");
  await editor.getByLabel("项目", { exact: true }).fill("任务侧验收");
  await editor.getByLabel("任务名称").fill("local-title");
  await editor.getByLabel("备注").fill("local-note");
  await editor.getByLabel("截止日期").fill("2031-03-17");
  await editor.getByLabel("类型").selectOption("review");
  await editor.getByLabel("优先级").selectOption("5");
  await button("保存任务").click();
  await button("预约 OrbitRun 队列").click();
  await expect(modal.getByLabel("项目简称")).toHaveValue("任务侧验收");
  if (dual) {
    await button("核对预约").click();
    await expect(modal).toContainText("低于最低剩余");
    await button("返回修改").click();
  }
  await modal.getByRole("checkbox").uncheck();
  await button("核对预约").click();
  await expect(modal).toContainText("未提供重置时间");
  const outgoing = page.waitForRequest(
    (req) => req.method() === "POST" && req.url() === baseURL + api,
  );
  await button("确认发送预约").click();
  assert.deepEqual((await outgoing).postDataJSON(), {
    project: "任务侧验收",
    priority: 5,
    type: "review",
    reserved: 0,
    minRemaining: 95,
  });
  await expect(modal.getByRole("status")).toContainText("未登记重置时间");
  await button("查看队列").click();
  await expect(page.locator(".orbit-queue")).toContainText("任务侧验收");
  assert.doesNotMatch(
    JSON.stringify(await board()),
    /local-note|local-title|2031-03-17/,
  );
  console.log("已核对任务侧最少字段、深色主题与窄屏回流");
  // A lost response should keep a clear warning and no submit button.
  const stored = (await board()).length;
  await page.route("**" + api, (route) => {
    if (route.request().method() === "POST") return route.abort();
    return route.continue();
  });
  await button("手动预约").click();
  await modal.getByLabel("项目简称").fill("不确定状态验收");
  await button("核对预约").click();
  await button("确认发送预约").click();
  await expect(modal.getByRole("alert")).toContainText("避免重复预约");
  await expect(button("确认发送预约")).toHaveCount(0);
  await button("关闭并检查队列").click();
  await expect(page.locator(".ops > [role=status]")).toContainText(
    "未能确认预约",
  );
  assert.equal((await board()).length, stored);
  await expect(button("刷新服务状态")).toBeEnabled();
  await page.clock.setFixedTime(new Date(Date.now() + 16 * 60000));
  await update();
  await expect(codex).toContainText("历史样本");
  await button("手动预约").click();
  await expect(modal.getByRole("checkbox")).toHaveCount(0);
  await page.context().clearCookies();
  await update(false, 403);
  await expect(modal).toHaveCount(0);
  await expect(page.locator(".ops > [role=alert]")).toContainText(
    "管理会话已过期",
  );
  await expect(page.locator(".orbit-queue")).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log("已核对掉线保护、历史读数与会话过期");
  console.log(
    engine,
    "· OrbitRun 与 EMIMAP 本机联调通过，数据仅来自隔离测试样本",
  );
}

try {
  await verify();
} finally {
  await context?.close();
  await browser?.close();
  await tls?.close();
  for (const child of children.reverse()) await stop(child);
  await rm(home, { recursive: true, force: true, maxRetries: 3 });
}
