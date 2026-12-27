'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

const APP_TITLE = 'MY KIRANA BILL';

// Keep userData directory stable so IndexedDB (my-kirana-bill-db) persists
// permanently across launches and updates.
app.setName(APP_TITLE);

let mainWindow = null;

// Enforce single instance so double-clicking the desktop icon focuses the
// already-open billing window instead of spawning duplicate windows.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });
}

function resolveAppEntryHtml() {
  const candidates = [
    path.join(__dirname, 'dist', 'index.html'),
    path.join(__dirname, '..', 'dist', 'index.html'),
    path.join(__dirname, 'standalone', 'index.html'),
    path.join(__dirname, '..', 'standalone', 'index.html'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function resolveAppIcon() {
  const candidates = [
    path.join(__dirname, 'public', 'icon-512.png'),
    path.join(__dirname, '..', 'public', 'icon-512.png'),
    path.join(__dirname, 'public', 'icon-192.png'),
    path.join(__dirname, '..', 'public', 'icon-192.png'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 640,
    title: APP_TITLE,
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    icon: resolveAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  // Prevent unexpected popup windows inside the POS terminal.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const entryHtml = resolveAppEntryHtml();
  if (entryHtml) {
    win.loadFile(entryHtml);
  } else {
    win.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          '<h1>MY KIRANA BILL</h1><p>Build files not found. Run <code>npm run build</code> in the project root or ensure <code>standalone/index.html</code> exists.</p>'
        )
    );
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  return win;
}

// List OS / USB thermal printers installed on Windows for direct printing.
ipcMain.handle('kirana:listPrinters', async (event) => {
  const printers = await event.sender.getPrintersAsync();
  return printers.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    description: p.description || '',
    status: p.status,
    isDefault: Boolean(p.isDefault),
  }));
});

// Direct silent print to a Windows USB/OS thermal printer (58mm or 80mm roll).
ipcMain.handle('kirana:silentPrint', async (event, options = {}) => {
  const deviceName =
    typeof options.deviceName === 'string' ? options.deviceName.trim() : '';
  const paperSize = options.paperSize === 'A4' ? 'A4' : (options.paperSize === '80mm' ? '80mm' : '58mm');

  // Page size in microns (A4: 210x297mm; thermal rolls: 58/80mm x 297mm).
  const pageSizeMicrons =
    paperSize === 'A4'
      ? { width: 210000, height: 297000 }
      : paperSize === '80mm'
        ? { width: 80000, height: 297000 }
        : { width: 58000, height: 297000 };

  return new Promise((resolve) => {
    event.sender.print(
      {
        silent: true,
        printBackground: true,
        deviceName,
        margins: { marginType: 'none' },
        pageSize: pageSizeMicrons,
      },
      (success, failureReason) => {
        if (success) {
          resolve({ ok: true, error: null });
        } else {
          resolve({
            ok: false,
            error: failureReason || 'Silent print failed',
          });
        }
      }
    );
  });
});

ipcMain.handle('kirana:getAppInfo', () => ({
  appName: APP_TITLE,
  version: app.getVersion(),
  platform: process.platform,
  userDataPath: app.getPath('userData'),
}));

app.whenReady().then(() => {
  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
