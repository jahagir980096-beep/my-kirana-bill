'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kiranaDesktop', {
  isDesktop: true,
  platform: process.platform,
  listPrinters: () => ipcRenderer.invoke('kirana:listPrinters'),
  silentPrint: (deviceName = '', paperSize = '58mm') =>
    ipcRenderer.invoke('kirana:silentPrint', { deviceName, paperSize }),
  getAppInfo: () => ipcRenderer.invoke('kirana:getAppInfo'),
  getSyncServerInfo: () => ipcRenderer.invoke('kirana:getSyncServerInfo'),
  getUpdateStatus: () => ipcRenderer.invoke('kirana:getUpdateStatus'),
  selectZipUpdate: () => ipcRenderer.invoke('kirana:selectZipUpdate'),
  applyZipUpdate: (token) => ipcRenderer.invoke('kirana:applyZipUpdate', { token }),
  checkOnlineUpdate: () => ipcRenderer.invoke('kirana:checkOnlineUpdate'),
  downloadAndApplyOnlineUpdate: (payload) =>
    ipcRenderer.invoke('kirana:downloadAndApplyOnlineUpdate', payload),
  rollbackAppUpdate: () => ipcRenderer.invoke('kirana:rollbackAppUpdate'),
  selectExeUpdate: () => ipcRenderer.invoke('kirana:selectExeUpdate'),
  launchExeUpdate: (token) => ipcRenderer.invoke('kirana:launchExeUpdate', { token }),
  openBackupFolder: () => ipcRenderer.invoke('kirana:openBackupFolder'),
  getBackupFolder: () => ipcRenderer.invoke('kirana:getBackupFolder'),
  pickBackupFolder: () => ipcRenderer.invoke('kirana:pickBackupFolder'),
  clearCustomBackupFolder: () => ipcRenderer.invoke('kirana:clearCustomBackupFolder'),
  saveBackupFile: (payload) => ipcRenderer.invoke('kirana:saveBackupFile', payload),
  writeAutoBackup: (payload) => ipcRenderer.invoke('kirana:writeAutoBackup', payload),
  readAutoBackup: () => ipcRenderer.invoke('kirana:readAutoBackup'),
  pullHostSyncData: () => ipcRenderer.invoke('kirana:pullHostSyncData'),
  onBeforeClose: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('kirana:before-close', handler);
    return () => ipcRenderer.removeListener('kirana:before-close', handler);
  },
  notifyBackupFlushed: () => ipcRenderer.send('kirana:backupFlushed'),
  openExternalUrl: (url) => ipcRenderer.invoke('kirana:openExternalUrl', { url }),
  copyImageToClipboard: (dataUrl) =>
    ipcRenderer.invoke('kirana:copyImageToClipboard', { dataUrl }),
});
