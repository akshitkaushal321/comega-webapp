const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, screen } = require("electron"); // eslint-disable-line @typescript-eslint/no-require-imports
const { autoUpdater } = require("electron-updater"); // eslint-disable-line @typescript-eslint/no-require-imports
const fs = require("node:fs"); // eslint-disable-line @typescript-eslint/no-require-imports
const path = require("node:path"); // eslint-disable-line @typescript-eslint/no-require-imports

const APP_URL = "https://www.comega.online/login";
const APP_ORIGIN = new URL(APP_URL).origin;
const SUPABASE_ORIGIN = "https://rvivoqjvcymtaqzjpqor.supabase.co";
const APP_ORIGINS = new Set([APP_ORIGIN, "https://comega.online"]);
const OFFLINE_FILE = path.join(__dirname, "offline.html");
const ICON = path.join(__dirname, "..", "build", "icon.ico");
const STATE_FILE = path.join(app.getPath("userData"), "window-state.json");

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId("com.kaux.comega");
  app.setAsDefaultProtocolClient("comega-desktop");
  let win;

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
    if (!win || win.isDestroyed() || win.isMinimized()) return;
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
    return APP_ORIGINS.has(originOf(url)) || url === `file://${OFFLINE_FILE.replaceAll("\\", "/")}`;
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
  function createWindow() {
    const saved = readState();
    const bounds = saved.bounds && validBounds(saved.bounds) ? saved.bounds : { width: 1280, height: 820 };
    win = new BrowserWindow({
      ...bounds, width: Math.max(900, bounds.width), height: Math.max(600, bounds.height),
      minWidth: 900, minHeight: 600, backgroundColor: "#0b0b0c", autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    win.setMenuBarVisibility(false);
    if (saved.maximized) win.maximize();
    win.on("resize", saveState); win.on("move", saveState);
    win.on("close", (event) => { if (!quitting) { event.preventDefault(); win.hide(); } else saveState(); });
    win.webContents.on("will-navigate", (event, url) => { if (!APP_ORIGINS.has(originOf(url))) event.preventDefault(); });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (allowedPopup(url)) return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } } };
      if (/^https?:/i.test(url)) shell.openExternal(url);
      return { action: "deny" };
    });
    win.webContents.on("did-fail-load", (_event, code, desc, url, isMainFrame) => { console.log("LOAD FAIL:", code, desc, url, isMainFrame); if (isMainFrame && code !== -3) openOffline(); });
    win.webContents.on("will-redirect", (event, url) => { if (!APP_ORIGINS.has(originOf(url))) event.preventDefault(); });
    loadApp();
  }
  function makeTray() {
    tray = new Tray(ICON);
    tray.setToolTip("Comega");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Show Comega", click: () => { if (!win) createWindow(); win.show(); win.focus(); } },
      { label: "Open in browser", click: () => shell.openExternal(APP_URL) },
      { type: "separator" },
      { label: "Quit", click: () => { quitting = true; saveState(); app.quit(); } },
    ]));
    tray.on("double-click", () => { win?.show(); win?.focus(); });
  }

  ipcMain.on("comega:retry", (event) => { if (senderAllowed(event)) loadApp(); });
  ipcMain.on("comega:notify", (event, data) => {
    if (!senderAllowed(event) || !data || typeof data.title !== "string" || typeof data.body !== "string" || data.title.length > 120 || data.body.length > 500) return;
    if (Notification.isSupported()) new Notification({ title: data.title, body: data.body, icon: ICON }).show();
  });
  app.on("second-instance", () => { if (!win) createWindow(); win.show(); win.focus(); });
  app.whenReady().then(() => {
    createWindow(); makeTray();
    if (app.isPackaged) {
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
      setInterval(() => autoUpdater.checkForUpdatesAndNotify().catch(() => {}), 6 * 60 * 60 * 1000);
    }
  });
  app.on("activate", () => { if (!win) createWindow(); win.show(); });
  app.on("before-quit", () => { quitting = true; saveState(); clearTimeout(retryTimer); });
}
