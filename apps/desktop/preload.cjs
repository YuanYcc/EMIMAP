const { contextBridge, ipcRenderer } = require("electron");
if (process.isMainFrame) {
  contextBridge.exposeInMainWorld(
    "emimapDesktop",
    Object.freeze({
      version: "0.4.0-dev.1",
      openJimi: () => ipcRenderer.invoke("jimi:open"),
      readHardware: () => ipcRenderer.invoke("jimi:read"),
      connection: () => ipcRenderer.invoke("site:read"),
      setConnection: (address, news) =>
        ipcRenderer.invoke("site:select", address, news),
      requestRanking: (address, action, payload) =>
        ipcRenderer.invoke("site:ranking", address, action, payload),
    }),
  );
}
