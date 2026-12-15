const { contextBridge, ipcRenderer } = require("electron"); // eslint-disable-line @typescript-eslint/no-require-imports

// Forward the main-process "splash can exit" signal to the splash document.
ipcRenderer.on("comega:splash-finish", () => {
  window.dispatchEvent(new Event("comega:splash-finish"));
});

contextBridge.exposeInMainWorld("comegaDesktop", Object.freeze({
  isDesktop: true,
  retry: () => ipcRenderer.send("comega:retry"),
  splashDone: () => ipcRenderer.send("comega:splash-done"),
  openExternal: (url) => {
    if (typeof url !== "string" || url.length > 2048) return false;
    ipcRenderer.send("comega:open-external", { url });
    return true;
  },
  notify: (title, body) => {
    if (typeof title !== "string" || typeof body !== "string") return false;
    if (title.length > 120 || body.length > 500) return false;
    ipcRenderer.send("comega:notify", { title, body });
    return true;
  },
}));
