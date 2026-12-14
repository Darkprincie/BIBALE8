/* BIBALE8 desktop preload — exposes only the platform name to the web app. */
const { contextBridge } = require("electron");
contextBridge.exposeInMainWorld("bibale8Desktop", {
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome }
});
