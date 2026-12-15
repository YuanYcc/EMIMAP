const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  session,
  shell,
} = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { settingsAt } = require("./lib/profile.cjs");
const { connections } = require("./lib/ranking.cjs");
const { launch, jimi } = require("./lib/host.cjs");

app.setName("EMIMAP");
app.setAppUserModelId("org.emimap.desktop");
if (process.defaultApp && process.env.EMIMAP_TEST_ROOT)
  app.setPath("userData", path.resolve(process.env.EMIMAP_TEST_ROOT));
let main,
  local,
  quitting = false,
  initializing = true;
function web(value) {
  try {
    const u = new URL(value);
    return (u.protocol === "https:" || u.protocol === "http:") &&
      !u.username &&
      !u.password
      ? u
      : null;
  } catch {
    return null;
  }
}
function same(value) {
  return !!local && web(value)?.origin === local.origin;
}
function outside(value) {
  const url = web(value);
  if (
    !url ||
    same(value) ||
    ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)
  )
    return;
  void shell.openExternal(url.href).catch(() => {});
}
function shutdown() {
  if (quitting) return;
  quitting = true;
  Promise.resolve(local?.stop()).finally(() => app.exit(0));
}
function failed(message) {
  if (quitting) return;
  dialog.showErrorBox("EMIMAP 未能启动", message);
  shutdown();
}

function reserveSession(ses) {
  ses.setPermissionRequestHandler((_webContents, permission, accept) =>
    accept(permission === "clipboard-sanitized-write"),
  );
  ses.setPermissionCheckHandler(
    (_contents, permission) => permission === "clipboard-sanitized-write",
  );
  ses.setDevicePermissionHandler(() => false);
  ses.on("will-download", (event, item) => {
    const source = item.getURL();
    if (!source.startsWith("blob:" + local.origin + "/") && !same(source))
      event.preventDefault();
  });
  ses.webRequest.onBeforeSendHeaders((event, done) => {
    const headers = event.requestHeaders;
    for (const key of Object.keys(headers)) {
      if (
        ["x-emimap-desktop", "x-omnikit-client-id"].includes(key.toLowerCase())
      )
        delete headers[key];
    }
    if (same(event.url)) {
      headers["x-emimap-desktop"] = local.token;
      headers["x-omnikit-client-id"] = local.identity;
    } else if (web(event.url)) {
      const u = new URL(event.url);
      if (
        u.origin !== "https://tile.openstreetmap.org" ||
        !/^\/\d+\/\d+\/\d+\.png$/.test(u.pathname)
      ) {
        done({ cancel: true });
        return;
      }
      headers["User-Agent"] =
        "EMIMAP-Desktop/" +
        app.getVersion() +
        " (+https://github.com/YuanYcc/EMIMAP)";
      delete headers.Cookie;
      delete headers.Authorization;
    }
    done({ requestHeaders: headers });
  });
  ses.webRequest.onHeadersReceived((event, done) => {
    // Only local UI scripts, the map tile host and local Blob downloads are needed by the renderer.
    if (!same(event.url)) {
      done({});
      return;
    }
    const h = event.responseHeaders || {};
    for (const name in h)
      if (name.toLowerCase() === "content-security-policy") delete h[name];
    h["Content-Security-Policy"] = [
      "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org; worker-src 'self' blob:; connect-src 'self' blob: https://tile.openstreetmap.org; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    ];
    done({ responseHeaders: h });
  });
}

function registerIPC(profile) {
  const tools = jimi(__dirname);
  const sites = connections(profile, local.origin);
  const handle = (channel, fn) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (
        !main ||
        main.isDestroyed() ||
        event.sender !== main.webContents ||
        !event.senderFrame ||
        event.senderFrame !== main.webContents.mainFrame ||
        !same(event.senderFrame.url)
      )
        throw new Error("Untrusted frame");
      return fn(...args);
    });
  handle("jimi:open", () => tools.open());
  handle("jimi:read", () => tools.read());
  handle("site:read", () => sites.state());
  handle("site:select", (site, news) => sites.change(site, news));
  handle("site:ranking", (site, action, payload) =>
    sites.send(site, action, payload),
  );
}

function showEditMenu(contents, params) {
  const menu = [];
  if (params.isEditable)
    menu.push(
      { role: "undo", label: "撤销" },
      { role: "redo", label: "重做" },
      { type: "separator" },
      { role: "cut", label: "剪切" },
    );
  if (params.selectionText || params.isEditable)
    menu.push({ role: "copy", label: "复制" });
  if (params.isEditable)
    menu.push(
      { role: "paste", label: "粘贴" },
      { role: "selectAll", label: "全选" },
    );
  if (menu.length) Menu.buildFromTemplate(menu).popup({ window: main });
}

async function start() {
  Menu.setApplicationMenu(null);
  const folder = app.getPath("userData");
  const ses = session.fromPartition("persist:emimap-application");
  main = new BrowserWindow({
    title: "EMIMAP",
    icon: path.join(__dirname, "icon.png"),
    width: 1390,
    height: 925,
    minWidth: 850,
    minHeight: 620,
    backgroundColor: "#0e2543",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !!process.defaultApp,
    },
  });
  const splash = pathToFileURL(path.join(__dirname, "loading.html")).href;
  const contents = main.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    outside(url);
    return { action: "deny" };
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("will-navigate", (event, value) => {
    const dest = event.url || value;
    if (!same(dest)) {
      event.preventDefault();
      outside(dest);
    }
  });
  contents.on("will-redirect", (event, value) => {
    if (!same(event.url || value)) event.preventDefault();
  });
  contents.on("context-menu", (_event, params) =>
    showEditMenu(contents, params),
  );
  main.on("closed", () => {
    main = null;
    if (!initializing) shutdown();
  });
  await main.loadURL(splash);
  if (!main) return shutdown();
  main.show();
  const profile = settingsAt(folder);
  local = await launch({
    folder,
    root: __dirname,
    profile,
    executable: process.execPath,
    onExit: () =>
      failed("本机服务已退出，请重新打开客户端。本地数据仍保存在用户目录。"),
  });
  initializing = false;
  if (!main || quitting) {
    await local.stop();
    return shutdown();
  }
  reserveSession(ses);
  registerIPC(profile);
  await ses.cookies.set({
    name: "omnikit_cid",
    value: local.identity,
    url: local.origin,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
  });
  await main.loadURL(local.origin + "/");
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (main) {
      if (main.isMinimized()) main.restore();
      main.show();
      main.focus();
    }
  });
  app.on("before-quit", (event) => {
    if (!quitting) {
      event.preventDefault();
      shutdown();
    }
  });
  app.on("window-all-closed", () => {
    if (!initializing) shutdown();
  });
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      if (process.defaultApp)
        console.error(
          "Desktop startup",
          error?.code || error?.message?.slice(0, 100),
        );
      failed(
        error?.code === "EADDRINUSE"
          ? "本机工作区端口被占用。请退出残留的客户端，关闭冲突程序后重新打开。"
          : "请将完整 ZIP 解压到可读取的本地目录，检查剩余空间和用户资料目录权限，再重新打开。",
      );
    });
}
