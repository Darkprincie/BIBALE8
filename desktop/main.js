/* BIBALE8 desktop (Electron) — loads the BIBALE8 web app (../app) offline. */
const { app, BrowserWindow, shell, Menu, dialog } = require("electron");
const path = require("path");
const fs = require("fs");

/* Packaged: web files sit next to main.js (resources/app/index.html).
   Dev (repo): web app is in ../app relative to desktop/main.js. */
function appIndex() {
  const packaged = path.join(__dirname, "index.html");
  return fs.existsSync(packaged) ? packaged : path.join(__dirname, "..", "app", "index.html");
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 840,
    minWidth: 400,
    minHeight: 600,
    title: "BIBALE8 — Plant Once, Harvest Forever",
    backgroundColor: "#F5F1E5",
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadFile(appIndex());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });
  return win;
}

const menu = Menu.buildFromTemplate([
  {
    label: "BIBALE8",
    submenu: [
      { role: "about", click: () => dialog.showMessageBox({ message: "BIBALE8 — Plant Once, Harvest Forever", detail: "Sustainable fruit gardening, household food security and community impact. Your garden data is stored on this device; add the BIBALE8 sync server in Tools for multi-device sync." }) },
      { type: "separator" },
      { role: "quit" }
    ]
  },
  {
    label: "View",
    submenu: [
      { role: "reload" },
      { role: "forceReload" },
      { role: "toggleDevTools" },
      { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
      { role: "togglefullscreen" }
    ]
  },
  {
    label: "Help",
    submenu: [
      { label: "Run the sync server", click: () => dialog.showMessageBox({ message: "Multi-device sync", detail: "Start the included server with:  node server/server.js\nThen in BIBALE8 open Tools → Backup & sync, enter the server address, create your sync account, and tap Sync now." }) }
    ]
  }
]);

app.whenReady().then(() => {
  Menu.setApplicationMenu(menu);
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
