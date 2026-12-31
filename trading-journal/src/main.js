const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Store } = require('./store');
const { toCsv } = require('./logic');

protocol.registerSchemesAsPrivileged([{ scheme: 'shot', privileges: { standard: true, secure: true } }]);

let win, store;

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 900, minHeight: 600, title: 'Trading Journal',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('will-prevent-unload', (e) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Weiter bearbeiten', 'Verwerfen'], defaultId: 0, cancelId: 0,
      message: 'Änderungen verwerfen?', detail: 'Der geöffnete Trade ist noch nicht gespeichert.',
    });
    if (choice === 1) e.preventDefault(); // Schließen erlauben
  });
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'index.html'));
}

function buildMenu() {
  const send = (action) => () => win?.webContents.send('menu', action);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'Trade', submenu: [
      { label: 'Neuer Trade', accelerator: 'CmdOrCtrl+N', click: send('new') },
      { label: 'Speichern', accelerator: 'CmdOrCtrl+S', click: send('save') },
      { type: 'separator' }, { role: 'close', label: 'Fenster schließen' },
    ] },
    { role: 'editMenu', label: 'Bearbeiten' },
    { label: 'Ansicht', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu', label: 'Fenster' },
  ]));
}

function registerIpc() {
  ipcMain.handle('load', () => store.data);
  ipcMain.handle('saveTrade', (_e, trade) => store.saveTrade(trade));
  ipcMain.handle('deleteTrade', (_e, id) => store.deleteTrade(id));
  ipcMain.handle('setCurrency', (_e, c) => store.setCurrency(c));
  ipcMain.handle('setProp', (_e, v) => store.setProp(v));
  ipcMain.handle('openFolder', () => shell.openPath(store.dir));
  ipcMain.handle('backup', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Wohin soll das Backup?', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : store.backup(r.filePaths[0]);
  });
  ipcMain.handle('exportCsv', async () => {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'trades.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled) return null;
    fs.writeFileSync(r.filePath, toCsv(store.data.trades));
    return r.filePath;
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    const dir = process.env.JOURNAL_DATA_DIR || path.join(app.getPath('userData'), 'journal');
    try {
      store = new Store(dir);
    } catch (e) {
      dialog.showErrorBox('Journal konnte nicht geöffnet werden',
        `${e.message}\n\nEs wurde nichts verändert. Der letzte Stand davor liegt in:\n${path.join(dir, 'journal.json.bak')}`);
      app.exit(1);
      return;
    }
    protocol.handle('shot', (req) => {
      try {
        return net.fetch(pathToFileURL(store.shotPath(new URL(req.url).pathname.slice(1))).toString());
      } catch {
        return new Response(null, { status: 404 });
      }
    });
    registerIpc();
    buildMenu();
    createWindow();
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
