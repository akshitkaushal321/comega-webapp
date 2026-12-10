const { contextBridge, ipcRenderer } = require("electron"); // eslint-disable-line @typescript-eslint/no-require-imports

contextBridge.exposeInMainWorld("comegaDesktop", Object.freeze({
  isDesktop: true,
  retry: () => ipcRenderer.send("comega:retry"),
  notify: (title, body) => {
    if (typeof title !== "string" || typeof body !== "string") return false;
    if (title.length > 120 || body.length > 500) return false;
    ipcRenderer.send("comega:notify", { title, body });
    return true;
  },
}));
