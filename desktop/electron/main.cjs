const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, screen } = require("electron"); // eslint-disable-line @typescript-eslint/no-require-imports
const { autoUpdater } = require("electron-updater"); // eslint-disable-line @typescript-eslint/no-require-imports
const fs = require("node:fs"); // eslint-disable-line @typescript-eslint/no-require-imports
const path = require("node:path"); // eslint-disable-line @typescript-eslint/no-require-imports

const APP_URL = "https://www.comega.online/login";
const APP_ORIGIN = new URL(APP_URL).origin;
const SUPABASE_ORIGIN = "https://sawbsakmfyivwewbpwlc.supabase.co";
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

  function callbackUrlFor(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "comega-desktop:" && parsed.host === "auth" && parsed.pathname === "/callback") {
        const code = parsed.searchParams.get("code");
        if (code) return `https://www.comega.online/auth/callback?code=${encodeURIComponent(code)}`;
      }
    } catch {
      // Ignore malformed URLs
    }
    return null;
  }

  function deepLinkFromArgv(argv) {
    const raw = (argv || []).find((value) => typeof value === "string" && value.startsWith("comega-desktop://"));
    return raw ? callbackUrlFor(raw) : null;
  }

  function handleAuthCallback(rawUrl) {
    const callbackUrl = callbackUrlFor(rawUrl);
    if (!callbackUrl) return false;
    if (!win || win.isDestroyed()) {
      createWindow(callbackUrl);
      return true;
    }
    // During the splash, load hidden so the reveal shows the post-auth screen.
    if (!splashActive) showMainWindow();
    win.loadURL(callbackUrl).then(() => { if (!splashActive) { win.show(); win.focus(); } }).catch(() => {});
    return true;
  }

  let restarting = false;
  function restartApp() {
    if (restarting) return;
    restarting = true;
    try { saveState(); } catch {}
    if (splashTimer) { clearTimeout(splashTimer); splashTimer = undefined; }
    splashActive = false;
    const oldSplash = splashWin; splashWin = undefined;
    if (oldSplash && !oldSplash.isDestroyed()) oldSplash.destroy();
    const oldWin = win; win = undefined;
    if (oldWin && !oldWin.isDestroyed()) oldWin.destroy();
    mainLoaded = false;
    mainShown = false;
    createSplash();
    createWindow();
    restarting = false;
  }

  app.on("open-url", (event, url) => {
    event.preventDefault();
    handleAuthCallback(url);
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
  function createWindow(initialUrl) {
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
    // Closing the window quits the app completely: the next launch is a fresh
    // splash-first start, never a restore of the previous screen.
    win.on("close", () => {
      if (restarting) return; // programmatic destroy during restart, not a user close
      saveState();
      quitting = true;
      if (splashWin && !splashWin.isDestroyed()) splashWin.destroy();
      app.quit();
    });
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
    clearTimeout(retryTimer);
    win.loadURL(initialUrl || APP_URL).catch(openOffline);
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
    if (!senderAllowed(event) || !data || typeof data.url !== "string" || data.url.length > 2048) return;
    try {
      const parsed = new URL(data.url);
      const legalPath = parsed.pathname.replace(/\/$/, "") || "/";
      const isLegalPage = APP_ORIGINS.has(parsed.origin) && (legalPath === "/terms" || legalPath === "/privacy");
      // Google sign-in: Supabase authorize URLs open in the default browser and
      // return via the comega-desktop:// deep link.
      const isOAuthAuthorize =
        (parsed.origin === SUPABASE_ORIGIN || parsed.hostname.endsWith(".supabase.co")) &&
        parsed.pathname.startsWith("/auth/v1/authorize");
      if (!isLegalPage && !isOAuthAuthorize) return;
      shell.openExternal(parsed.href).catch(() => {});
    } catch {
      // Ignore malformed URLs
    }
  });
  ipcMain.on("comega:notify", (event, data) => {
    if (!senderAllowed(event) || !data || typeof data.title !== "string" || typeof data.body !== "string" || data.title.length > 120 || data.body.length > 500) return;
    if (Notification.isSupported()) new Notification({ title: data.title, body: data.body, icon: ICON }).show();
  });
  app.on("second-instance", (_event, argv) => {
    // Google return (deep link) resumes the running app; a plain relaunch is a
    // complete splash-first restart.
    const raw = (argv || []).find((value) => typeof value === "string" && value.startsWith("comega-desktop://"));
    if (raw && handleAuthCallback(raw)) return;
    restartApp();
  });
  app.whenReady().then(() => {
    const initialCallback = deepLinkFromArgv(process.argv);
    createSplash();
    createWindow(initialCallback || undefined);
    makeTray();
    if (app.isPackaged) {
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
      setInterval(() => autoUpdater.checkForUpdatesAndNotify().catch(() => {}), 6 * 60 * 60 * 1000);
    }
  });
  // During restartApp() all windows are briefly closed; don't let Electron's
  // default window-all-closed quit kill the recreation.
  app.on("window-all-closed", () => { if (!restarting) app.quit(); });
  app.on("activate", () => { bringToFront(); });
  app.on("before-quit", () => { quitting = true; saveState(); clearTimeout(retryTimer); if (splashTimer) clearTimeout(splashTimer); });
}
