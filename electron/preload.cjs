'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kiranaDesktop', {
  isDesktop: true,
  platform: process.platform,
  listPrinters: () => ipcRenderer.invoke('kirana:listPrinters'),
  silentPrint: (deviceName = '', paperSize = '58mm') =>
    ipcRenderer.invoke('kirana:silentPrint', { deviceName, paperSize }),
  getAppInfo: () => ipcRenderer.invoke('kirana:getAppInfo'),
  getUpdateStatus: () => ipcRenderer.invoke('kirana:getUpdateStatus'),
  selectZipUpdate: () => ipcRenderer.invoke('kirana:selectZipUpdate'),
  applyZipUpdate: (token) => ipcRenderer.invoke('kirana:applyZipUpdate', { token }),
  rollbackAppUpdate: () => ipcRenderer.invoke('kirana:rollbackAppUpdate'),
  selectExeUpdate: () => ipcRenderer.invoke('kirana:selectExeUpdate'),
  launchExeUpdate: (token) => ipcRenderer.invoke('kirana:launchExeUpdate', { token }),
  openBackupFolder: () => ipcRenderer.invoke('kirana:openBackupFolder'),
  writeAutoBackup: (payload) => ipcRenderer.invoke('kirana:writeAutoBackup', payload),
  readAutoBackup: () => ipcRenderer.invoke('kirana:readAutoBackup'),
  onBeforeClose: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('kirana:before-close', handler);
    return () => ipcRenderer.removeListener('kirana:before-close', handler);
  },
  notifyBackupFlushed: () => ipcRenderer.send('kirana:backupFlushed'),
});
