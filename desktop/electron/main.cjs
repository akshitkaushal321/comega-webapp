const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, screen } = require("electron"); // eslint-disable-line @typescript-eslint/no-require-imports
const { autoUpdater } = require("electron-updater"); // eslint-disable-line @typescript-eslint/no-require-imports
const fs = require("node:fs"); // eslint-disable-line @typescript-eslint/no-require-imports
const path = require("node:path"); // eslint-disable-line @typescript-eslint/no-require-imports

const APP_URL = "https://www.comega.online/login";
const APP_ORIGIN = new URL(APP_URL).origin;
const SUPABASE_ORIGIN = "https://rvivoqjvcymtaqzjpqor.supabase.co";
const APP_ORIGINS = new Set([APP_ORIGIN, "https://comega.online"]);
const OFFLINE_FILE = path.join(__dirname, "offline.html");
const SPLASH_FILE = path.join(__dirname, "splash.html");
const ICON = path.join(__dirname, "..", "build", "icon.ico");
const STATE_FILE = path.join(app.getPath("userData"), "window-state.json");
const SPLASH_BG = "#06050a";
const SPLASH_TIMEOUT_MS = 8000;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId("com.kaux.comega");
  app.setAsDefaultProtocolClient("comega-desktop");
  let win;
  let splashWin;
  let splashActive = false;
  let splashLoaded = false;
  let mainLoaded = false;
  let mainShown = false;
  let pendingMaximize = false;
  let splashTimer;

  function showSplash() {
    if (!splashWin || splashWin.isDestroyed()) return;
    if (!splashWin.isVisible()) splashWin.show();
    splashWin.focus();
  }

  function showMainWindow() {
    if (!win || win.isDestroyed() || mainShown) return;
    mainShown = true;
    if (pendingMaximize) {
      pendingMaximize = false;
      win.maximize();
    }
    win.show();
    win.focus();
  }

  function closeSplashAndReveal() {
    if (splashTimer) { clearTimeout(splashTimer); splashTimer = undefined; }
    splashActive = false;
    if (splashWin && !splashWin.isDestroyed()) splashWin.destroy();
    splashWin = undefined;
    showMainWindow();
  }

  function signalSplashFinish() {
    if (!splashActive) { showMainWindow(); return; }
    if (!mainLoaded) return;
    if (!splashWin || splashWin.isDestroyed()) { closeSplashAndReveal(); return; }
    if (!splashLoaded) return;
    splashWin.webContents.send("comega:splash-finish");
  }

  function createSplash() {
    splashActive = true;
    splashLoaded = false;
    splashWin = new BrowserWindow({
      width: 520, height: 360,
      center: true, show: false, frame: false, transparent: true,
      backgroundColor: "#00000000", hasShadow: true,
      resizable: false, movable: true, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, autoHideMenuBar: true,
      title: "Comega",
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true, sandbox: true, nodeIntegration: false,
      },
    });
    splashWin.setMenuBarVisibility(false);
    splashWin.once("ready-to-show", showSplash);
    splashWin.webContents.once("did-finish-load", () => {
      splashLoaded = true;
      showSplash();
      signalSplashFinish();
    });
    splashWin.webContents.on("did-fail-load", (_event, _code, _desc, _url, isMainFrame) => {
      if (isMainFrame) closeSplashAndReveal();
    });
    splashWin.on("closed", () => {
      splashWin = undefined;
      if (splashActive) {
        splashActive = false;
        if (splashTimer) { clearTimeout(splashTimer); splashTimer = undefined; }
        showMainWindow();
      }
    });
    splashTimer = setTimeout(closeSplashAndReveal, SPLASH_TIMEOUT_MS);
    splashWin.loadFile(SPLASH_FILE).catch(() => closeSplashAndReveal());
  }

  function bringToFront() {
    if (splashActive && splashWin && !splashWin.isDestroyed()) { showSplash(); return; }
    if (!win || win.isDestroyed()) { createWindow(); return; }
    if (mainLoaded) { win.show(); win.focus(); }
  }

  app.on("open-url", (event, url) => {
    event.preventDefault();
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "comega-desktop:" && parsed.host === "auth" && parsed.pathname === "/callback") {
        const code = parsed.searchParams.get("code");
        if (code) {
          const callbackUrl = `https://www.comega.online/auth/callback?code=${code}`;
          if (win && !win.isDestroyed()) {
            win.loadURL(callbackUrl).catch(() => {});
          } else {
            createWindow();
            setTimeout(() => win && !win.isDestroyed() && win.loadURL(callbackUrl).catch(() => {}), 500);
          }
        }
      }
    } catch {
      // Ignore malformed URLs
    }
  });
  let tray;
  let retryTimer;
  let quitting = false;

  function readState() {
    try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); }
    catch { return {}; }
  }
  function validBounds(bounds) {
    return screen.getAllDisplays().some(({ workArea }) =>
      bounds.x < workArea.x + workArea.width && bounds.x + bounds.width > workArea.x &&
      bounds.y < workArea.y + workArea.height && bounds.y + bounds.height > workArea.y);
  }
  function saveState() {
    if (!win || win.isDestroyed() || win.isMinimized() || !win.isVisible()) return;
    const state = { bounds: win.isMaximized() ? readState().bounds || win.getBounds() : win.getBounds(), maximized: win.isMaximized() };
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state));
  }
  function originOf(value) {
    try { return new URL(value).origin; } catch { return ""; }
  }
  function allowedPopup(value) {
    const origin = originOf(value);
    return APP_ORIGINS.has(origin) || origin === SUPABASE_ORIGIN;
    // Optional Google Accounts popup: return origin === "https://accounts.google.com";
  }
  function senderAllowed(event) {
    const url = event.senderFrame?.url || "";
    return APP_ORIGINS.has(originOf(url)) || url === `file://${OFFLINE_FILE.replaceAll("\\", "/")}` ||
      url === `file://${SPLASH_FILE.replaceAll("\\", "/")}`;
  }
  function openOffline() {
    if (!win || win.isDestroyed()) return;
    clearTimeout(retryTimer);
    win.loadFile(OFFLINE_FILE);
  }
  function loadApp() {
    if (!win || win.isDestroyed()) return;
    clearTimeout(retryTimer);
    win.loadURL(APP_URL).catch(openOffline);
  }
  function markMainReady() {
    if (mainLoaded) return;
    mainLoaded = true;
    signalSplashFinish();
  }
  function createWindow() {
    const saved = readState();
    const bounds = saved.bounds && validBounds(saved.bounds) ? saved.bounds : { width: 1280, height: 820 };
    mainLoaded = false;
    mainShown = false;
    pendingMaximize = Boolean(saved.maximized);
    win = new BrowserWindow({
      ...bounds, width: Math.max(900, bounds.width), height: Math.max(600, bounds.height),
      minWidth: 900, minHeight: 600, backgroundColor: SPLASH_BG, autoHideMenuBar: true, show: false,
      webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    win.setMenuBarVisibility(false);
    win.on("resize", saveState); win.on("move", saveState);
    win.on("close", (event) => { if (!quitting) { event.preventDefault(); win.hide(); } else saveState(); });
    win.webContents.on("will-navigate", (event, url) => { if (!APP_ORIGINS.has(originOf(url))) event.preventDefault(); });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (allowedPopup(url)) return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } } };
      if (/^https?:/i.test(url)) shell.openExternal(url);
      return { action: "deny" };
    });
    win.webContents.on("did-finish-load", () => { if (!mainLoaded) markMainReady(); });
    win.webContents.on("did-fail-load", (_event, code, desc, url, isMainFrame) => {
      console.log("LOAD FAIL:", code, desc, url, isMainFrame);
      if (isMainFrame && code !== -3) { openOffline(); markMainReady(); }
    });
    win.webContents.on("will-redirect", (event, url) => { if (!APP_ORIGINS.has(originOf(url))) event.preventDefault(); });
    loadApp();
  }
  function makeTray() {
    tray = new Tray(ICON);
    tray.setToolTip("Comega");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Show Comega", click: () => { bringToFront(); } },
      { label: "Open in browser", click: () => shell.openExternal(APP_URL) },
      { type: "separator" },
      { label: "Quit", click: () => { quitting = true; saveState(); app.quit(); } },
    ]));
    tray.on("double-click", () => { bringToFront(); });
  }

  ipcMain.on("comega:retry", (event) => { if (senderAllowed(event)) loadApp(); });
  ipcMain.on("comega:splash-done", (event) => {
    if (splashActive && splashWin && !splashWin.isDestroyed() && event.sender === splashWin.webContents) {
      closeSplashAndReveal();
    }
  });
  ipcMain.on("comega:open-external", (event, data) => {
    if (!senderAllowed(event) || !data || typeof data.url !== "string" || data.url.length > 500) return;
    try {
      const parsed = new URL(data.url);
      const legalPath = parsed.pathname.replace(/\/$/, "") || "/";
      // Only the public legal pages may be opened in the default browser.
      if (!APP_ORIGINS.has(parsed.origin) || (legalPath !== "/terms" && legalPath !== "/privacy")) return;
      shell.openExternal(parsed.href).catch(() => {});
    } catch {
      // Ignore malformed URLs
    }
  });
  ipcMain.on("comega:notify", (event, data) => {
    if (!senderAllowed(event) || !data || typeof data.title !== "string" || typeof data.body !== "string" || data.title.length > 120 || data.body.length > 500) return;
    if (Notification.isSupported()) new Notification({ title: data.title, body: data.body, icon: ICON }).show();
  });
  app.on("second-instance", () => { bringToFront(); });
  app.whenReady().then(() => {
    createSplash();
    createWindow();
    makeTray();
    if (app.isPackaged) {
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
      setInterval(() => autoUpdater.checkForUpdatesAndNotify().catch(() => {}), 6 * 60 * 60 * 1000);
    }
  });
  app.on("activate", () => { bringToFront(); });
  app.on("before-quit", () => { quitting = true; saveState(); clearTimeout(retryTimer); if (splashTimer) clearTimeout(splashTimer); });
}
