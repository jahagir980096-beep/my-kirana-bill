'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kiranaDesktop', {
  isDesktop: true,
  platform: process.platform,
  listPrinters: () => ipcRenderer.invoke('kirana:listPrinters'),
  silentPrint: (deviceName = '', paperSize = '58mm') =>
    ipcRenderer.invoke('kirana:silentPrint', { deviceName, paperSize }),
  getAppInfo: () => ipcRenderer.invoke('kirana:getAppInfo'),
});
