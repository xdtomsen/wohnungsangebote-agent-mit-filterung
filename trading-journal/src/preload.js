const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (...args) => ipcRenderer.invoke(name, ...args);
contextBridge.exposeInMainWorld('journal', {
  load: call('load'), saveTrade: call('saveTrade'), deleteTrade: call('deleteTrade'), setCurrency: call('setCurrency'),
  setProp: call('setProp'), backup: call('backup'), exportCsv: call('exportCsv'), openFolder: call('openFolder'),
  onMenu: (fn) => ipcRenderer.on('menu', (_e, action) => fn(action)),
});
