// Golden Console — تطبيق ويندوز: يعرض واجهة سطح المكتب المضمنة محليًا (app://golden) ويتصل بخادم الموقع نفسه.
const { app, BrowserWindow, protocol, net, shell, Menu, Tray, nativeImage, session, ipcMain, screen } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const THEMES = { light: { color: "#f3efe6", symbolColor: "#2a261e" }, dark: { color: "#181715", symbolColor: "#efe9da" } };
let win, tray, quitting = false;
const file = n => path.join(app.getPath("userData"), n);
const readJson = (n, d) => { try { return { ...d, ...JSON.parse(fs.readFileSync(file(n), "utf8")) }; } catch { return d; } };
const writeJson = (n, v) => { try { fs.writeFileSync(file(n), JSON.stringify(v)); } catch {} };
let settings = { closeToTray: false, theme: "light" };
const iconPath = () => path.join(__dirname, "build", "icon.png");

function visibleBounds(b) {
  if (!b || !b.width) return null;
  const ok = screen.getAllDisplays().some(d => { const a = d.workArea; return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 60; });
  return ok ? b : { width: b.width, height: b.height };
}

function create() {
  settings = readJson("settings.json", settings);
  const saved = visibleBounds(readJson("window.json", {}));
  const t = THEMES[settings.theme] || THEMES.light;
  win = new BrowserWindow({
    width: 1360, height: 860, ...(saved || {}), minWidth: 1020, minHeight: 640, title: "Golden Console", backgroundColor: t.color, show: false,
    icon: iconPath(), autoHideMenuBar: true, titleBarStyle: "hidden", titleBarOverlay: { ...t, height: 40 },
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  if (readJson("window.json", {}).maximized) win.maximize();
  win.once("ready-to-show", () => win.show());
  Menu.setApplicationMenu(null);
  win.loadURL("app://golden/index.html");
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("app://golden")) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  // اختصارات: تكبير/تصغير/F11/F5 + أدوات المطوّر عند الحاجة
  win.webContents.on("before-input-event", (e, i) => {
    if (i.type !== "keyDown") return;
    const z = win.webContents.getZoomLevel();
    if (i.control && (i.key === "=" || i.key === "+")) { win.webContents.setZoomLevel(Math.min(3, z + 0.5)); e.preventDefault(); }
    else if (i.control && i.key === "-") { win.webContents.setZoomLevel(Math.max(-2, z - 0.5)); e.preventDefault(); }
    else if (i.control && i.key === "0") { win.webContents.setZoomLevel(0); e.preventDefault(); }
    else if (i.key === "F11") { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (i.control && i.shift && i.key.toLowerCase() === "i" && !app.isPackaged) win.webContents.toggleDevTools();
  });
  const saveBounds = () => { if (win.isMinimized() || win.isFullScreen()) return; writeJson("window.json", { ...win.getNormalBounds(), maximized: win.isMaximized() }); };
  win.on("resized", saveBounds); win.on("moved", saveBounds); win.on("maximize", saveBounds); win.on("unmaximize", saveBounds);
  win.on("close", e => { if (!quitting && settings.closeToTray && tray) { e.preventDefault(); win.hide(); } else saveBounds(); });
  win.on("focus", () => win.webContents.send("win:focus", true)); win.on("blur", () => win.webContents.send("win:focus", false));
}

function showWin() { if (!win) return create(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function makeTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }));
    tray.setToolTip("Golden Console");
    tray.setContextMenu(Menu.buildFromTemplate([{ label: "فتح Golden", click: showWin }, { label: "إخفاء", click: () => win?.hide() }, { type: "separator" }, { label: "خروج", click: () => { quitting = true; app.quit(); } }]));
    tray.on("click", showWin);
  } catch {}
}
// نقطة حمراء على شريط المهام لعدد الرسائل غير المقروءة (بدون ملفات خارجية)
function dotIcon() {
  const s = 16, buf = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const d = Math.hypot(x - 7.5, y - 7.5), o = (y * s + x) * 4, inside = d <= 7; buf[o] = 60; buf[o + 1] = 60; buf[o + 2] = 225; buf[o + 3] = inside ? 255 : 0; } // BGRA
  return nativeImage.createFromBitmap(buf, { width: s, height: s });
}


// ───── التحديث التلقائي: يقرأ latest.yml من خادم الموقع نفسه (/api/updates) — يعمل مع نسخة التثبيت (NSIS) فقط ─────
let autoUpdater = null, updState = { state: "idle" };
const sendUpd = v => { updState = v; try { win?.webContents.send("update:state", v); } catch {} };
function setupUpdater(server) {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE || !/^https:\/\/[^\s/]+/i.test(server)) return;
  try {
    if (!autoUpdater) {
      ({ autoUpdater } = require("electron-updater"));
      autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on("update-available", i => sendUpd({ state: "downloading", version: i.version }));
      autoUpdater.on("update-not-available", () => sendUpd({ state: "current" }));
      autoUpdater.on("update-downloaded", i => sendUpd({ state: "ready", version: i.version }));
      autoUpdater.on("error", e => sendUpd({ state: "error", message: String(e?.message || e).slice(0, 160) }));
      setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 3600e3);
    }
    autoUpdater.setFeedURL({ provider: "generic", url: server.replace(/\/+$/, "") + "/api/updates" });
    autoUpdater.checkForUpdates().catch(() => {});
  } catch (e) { sendUpd({ state: "error", message: String(e.message).slice(0, 160) }); }
}

app.whenReady().then(() => {
  const www = path.join(__dirname, "www");
  protocol.handle("app", req => {
    const u = new URL(req.url); let p = decodeURIComponent(u.pathname); if (p === "/" || !path.extname(p)) p = "/index.html";
    const f = path.normalize(path.join(www, p));
    if (!f.startsWith(www)) return new Response("forbidden", { status: 403 });
    return net.fetch(pathToFileURL(f).toString());
  });
  const allowed = ["media", "audioCapture", "videoCapture", "notifications", "clipboard-sanitized-write", "fullscreen"];
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(allowed.includes(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => allowed.includes(perm));
  // تنزيل الملفات: نافذة حفظ تبدأ من مجلد التنزيلات، ثم إشعار وفتح الملف في المجلد
  session.defaultSession.on("will-download", (e, item) => {
    const { dialog, Notification } = require("electron");
    const name = (item.getFilename() || "golden-file").replace(/[\\/:*?"<>|]/g, "_");
    const target = dialog.showSaveDialogSync(win, { defaultPath: path.join(app.getPath("downloads"), name), title: "حفظ الملف" });
    if (!target) return item.cancel();
    item.setSavePath(target);
    item.once("done", (_e, state) => {
      if (state !== "completed") return;
      const n = new Notification({ title: "Golden", body: `تم حفظ الملف: ${path.basename(target)}`, silent: true });
      n.on("click", () => shell.showItemInFolder(target)); n.show();
    });
  });
  ipcMain.handle("app:info", () => ({ update: updState, version: app.getVersion(), platform: process.platform, settings }));
  ipcMain.on("app:badge", (e, n) => { n = Math.max(0, Number(n) || 0); try { app.setBadgeCount(n); } catch {} if (process.platform === "win32" && win) win.setOverlayIcon(n ? dotIcon() : null, n ? `${n} رسائل غير مقروءة` : ""); if (tray) tray.setToolTip(n ? `Golden Console · ${n} غير مقروءة` : "Golden Console"); });
  ipcMain.on("app:theme", (e, theme) => { if (!THEMES[theme]) return; settings.theme = theme; writeJson("settings.json", settings); try { win?.setTitleBarOverlay({ ...THEMES[theme], height: 40 }); win?.setBackgroundColor(THEMES[theme].color); } catch {} });
  ipcMain.on("app:setting", (e, k, v) => { if (k === "closeToTray") { settings.closeToTray = !!v; writeJson("settings.json", settings); } });
  ipcMain.on("app:server", (e, u) => setupUpdater(String(u || "")));
  ipcMain.on("update:install", () => { if (updState.state === "ready" && autoUpdater) { quitting = true; autoUpdater.quitAndInstall(); } });
  ipcMain.handle("update:check", async () => { if (!autoUpdater) return { state: "unsupported" }; try { await autoUpdater.checkForUpdates(); } catch {} return updState; });
  ipcMain.on("app:flash", () => { if (win && !win.isFocused()) win.flashFrame(true); });
  ipcMain.on("app:show", showWin);
  create(); makeTray();
  app.on("activate", showWin);
});
app.on("before-quit", () => { quitting = true; });
app.on("second-instance", showWin);
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
