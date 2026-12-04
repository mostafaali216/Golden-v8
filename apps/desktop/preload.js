const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("goldenDesktop", {
  bundled: true, platform: process.platform,
  info: () => ipcRenderer.invoke("app:info"),
  setBadge: n => ipcRenderer.send("app:badge", n),
  setTheme: t => ipcRenderer.send("app:theme", t),
  setSetting: (k, v) => ipcRenderer.send("app:setting", k, v),
  setServer: u => ipcRenderer.send("app:server", String(u || "")),
  installUpdate: () => ipcRenderer.send("update:install"),
  checkUpdate: () => ipcRenderer.invoke("update:check"),
  onUpdate: cb => { const f = (_e, v) => cb(v); ipcRenderer.on("update:state", f); return () => ipcRenderer.removeListener("update:state", f); },
  flash: () => ipcRenderer.send("app:flash"),
  showWindow: () => ipcRenderer.send("app:show"),
  onFocus: cb => { const f = (_e, v) => cb(!!v); ipcRenderer.on("win:focus", f); return () => ipcRenderer.removeListener("win:focus", f); },
});
