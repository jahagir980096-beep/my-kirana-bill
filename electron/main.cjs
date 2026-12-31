'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const zlib = require('node:zlib');
const { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, shell } = require('electron');

const APP_TITLE = 'MY KIRANA BILL';
const APP_ID = 'MY_KIRANA_BILL';
const MAX_ZIP_ENTRIES = 1000;
const MAX_ZIP_UNCOMPRESSED_BYTES = 80 * 1024 * 1024; // 80 MB safety cap
const GITHUB_REPO = 'jahagir980096-beep/my-kirana-bill';
const GITHUB_LATEST_RELEASE_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases`;
const MAX_ONLINE_ZIP_BYTES = 60 * 1024 * 1024; // 60 MB safety cap for online update download

// Keep userData directory stable so IndexedDB (my-kirana-bill-db) persists
// permanently across launches and updates.
app.setName(APP_TITLE);

const { startEmbeddedLocalSyncServer } = require('./localSyncServer.cjs');

let mainWindow = null;
let closeFlushCompleted = false;
let closeFlushInProgress = false;
let closeConfirmDialogOpen = false;
let closeFlushTimer = null;
let embeddedSyncServer = null;

function isAllowedExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'whatsapp:' || parsed.protocol === 'tel:' || parsed.protocol === 'mailto:') {
      return true;
    }
    if (parsed.protocol === 'https:') {
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'wa.me' ||
        host === 'api.whatsapp.com' ||
        host === 'web.whatsapp.com' ||
        host === 'www.whatsapp.com' ||
        host === 'github.com'
      );
    }
    return false;
  } catch {
    return false;
  }
}

function finalizeWindowCloseAndQuit(win) {
  if (closeFlushTimer) {
    clearTimeout(closeFlushTimer);
    closeFlushTimer = null;
  }
  closeFlushCompleted = true;
  closeFlushInProgress = false;
  if (embeddedSyncServer) {
    void embeddedSyncServer.close();
    embeddedSyncServer = null;
  }
  const target = win && !win.isDestroyed() ? win : mainWindow;
  if (target && !target.isDestroyed()) {
    target.destroy();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
}

// Only files explicitly picked by the user via native dialog may be installed/launched.
const pendingUpdateTokens = new Map();

function getBackupConfigPath() {
  return path.join(app.getPath('userData'), 'backup-config.json');
}

function readCustomBackupDir() {
  try {
    const cfgPath = getBackupConfigPath();
    if (!fs.existsSync(cfgPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (parsed && typeof parsed.customBackupDir === 'string' && parsed.customBackupDir.trim()) {
      return parsed.customBackupDir.trim();
    }
  } catch {
    // ignore malformed config and fall back to default directory
  }
  return null;
}

function getBackupDir() {
  const custom = readCustomBackupDir();
  if (custom) {
    try {
      fs.mkdirSync(custom, { recursive: true });
      return custom;
    } catch {
      // fall back to default userData Backups folder if drive is disconnected
    }
  }
  const dir = path.join(app.getPath('userData'), 'Backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getDailyBackupDir() {
  const dir = path.join(getBackupDir(), 'daily');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function atomicWriteFile(filePath, dataBuffer) {
  const uniqueSuffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  const tmpPath = `${filePath}.${uniqueSuffix}.tmp`;
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeSync(fd, dataBuffer);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (err && (err.code === 'EPERM' || err.code === 'EBUSY')) {
      fs.copyFileSync(tmpPath, filePath);
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // non-fatal temp cleanup
      }
    } else {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // non-fatal temp cleanup
      }
      throw err;
    }
  }
}

function pruneOldDailyBackups(dailyDir, maxFiles = 30) {
  try {
    const entries = fs
      .readdirSync(dailyDir)
      .filter((name) => name.endsWith('.zip'))
      .sort();
    while (entries.length > maxFiles) {
      const oldest = entries.shift();
      if (oldest) {
        fs.unlinkSync(path.join(dailyDir, oldest));
      }
    }
  } catch {
    // non-fatal cleanup error
  }
}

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

function getUpdatesRootDir() {
  const dir = path.join(app.getPath('userData'), 'app-updates');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getActiveUpdateMetaPath() {
  return path.join(getUpdatesRootDir(), 'active-update.json');
}

function compareSemver(a, b) {
  const clean = (v) =>
    String(v || '0.0.0')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      });
  const pa = clean(a);
  const pb = clean(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function isValidSemver(v) {
  return typeof v === 'string' && /^v?\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(v.trim());
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function validateZipEntryPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  if (rawPath.includes('\0') || rawPath.includes('\\')) return null;
  if (rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) return null;
  const parts = rawPath.split('/');
  const cleaned = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') return null;
    cleaned.push(part);
  }
  if (cleaned.length === 0) return null;
  return cleaned.join('/');
}

/**
 * Zero-dependency ZIP Central Directory parser (supports STORE=0 and DEFLATE=8).
 * Works safely inside packaged Electron ASAR archives with zip-slip & zip-bomb guards.
 */
function parseZipBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('Corrupted or empty ZIP archive.');
  }
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP file (End of Central Directory not found).');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (totalEntries === 0xffff || centralDirOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported for offline app updates.');
  }
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP contains too many entries (max ${MAX_ZIP_ENTRIES}).`);
  }

  const entries = new Map();
  let cursor = centralDirOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Corrupted ZIP Central Directory header.');
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const externalAttrs = buffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + fileNameLength;
    if (nameEnd > buffer.length) {
      throw new Error('Truncated ZIP entry filename.');
    }
    const rawName = buffer.slice(nameStart, nameEnd).toString('utf8');
    cursor = nameEnd + extraLength + commentLength;

    // Skip directories
    if (rawName.endsWith('/')) continue;

    // Reject encrypted entries
    if ((flags & 0x1) !== 0) {
      throw new Error(`Encrypted ZIP entry rejected: ${rawName}`);
    }

    // Reject Unix symlinks (mode 0120000 in upper 16 bits)
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw new Error(`Symlink entry rejected in ZIP: ${rawName}`);
    }

    const safeName = validateZipEntryPath(rawName);
    if (!safeName) {
      throw new Error(`Unsafe path rejected in ZIP: ${rawName}`);
    }

    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Corrupted local ZIP header for ${safeName}`);
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) {
      throw new Error(`Truncated compressed data for ${safeName}`);
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('ZIP update exceeds maximum allowed extracted size (80 MB).');
    }

    const rawSlice = buffer.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      data = Buffer.from(rawSlice);
    } else if (method === 8) {
      data = zlib.inflateRawSync(rawSlice, { maxOutputLength: MAX_ZIP_UNCOMPRESSED_BYTES });
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for ${safeName}`);
    }

    entries.set(safeName, data);
  }

  return { entries, totalUncompressedBytes: totalUncompressed };
}

function inspectZipBufferOnDisk(filePath, currentVersion) {
  const fileName = path.basename(filePath);
  const buffer = fs.readFileSync(filePath);
  const sizeBytes = buffer.length;
  const sha256 = sha256Hex(buffer);
  const errors = [];

  let entries = new Map();
  let totalUncompressedBytes = 0;
  try {
    const parsed = parseZipBuffer(buffer);
    entries = parsed.entries;
    totalUncompressedBytes = parsed.totalUncompressedBytes;
  } catch (err) {
    return {
      inspection: {
        kind: 'zip',
        valid: false,
        fileName,
        sizeBytes,
        sha256,
        currentVersion,
        fileCount: 0,
        totalUncompressedBytes: 0,
        checksumVerified: false,
        checksumCheckedCount: 0,
        isBackupZip: false,
        errors: [err instanceof Error ? err.message : 'Invalid ZIP file.'],
      },
      entries: null,
      manifest: null,
    };
  }

  const isBackupZip =
    entries.has('backup.json') &&
    !entries.has('update-manifest.json') &&
    !entries.has('dist/update-manifest.json');
  if (isBackupZip) {
    errors.push(
      'This ZIP is a Shop Data Backup (contains backup.json), not an App Update package. Use Restore Backup instead.',
    );
  }

  const manifestBuf =
    entries.get('update-manifest.json') ?? entries.get('dist/update-manifest.json');
  let manifest = null;
  if (!manifestBuf) {
    if (!isBackupZip) {
      errors.push('Missing update-manifest.json inside the ZIP package.');
    }
  } else {
    try {
      const parsed = JSON.parse(manifestBuf.toString('utf8'));
      if (parsed.app !== APP_ID) {
        errors.push(`Invalid update target app ("${String(parsed.app || '')}"). Expected "${APP_ID}".`);
      } else if (!isValidSemver(parsed.version)) {
        errors.push('Invalid or missing semantic version in update-manifest.json.');
      } else {
        manifest = parsed;
      }
    } catch {
      errors.push('Could not parse update-manifest.json as valid JSON.');
    }
  }

  const hasRootIndex = entries.has('index.html');
  const hasDistIndex = entries.has('dist/index.html');
  if (!hasRootIndex && !hasDistIndex && !isBackupZip) {
    errors.push('Update ZIP must contain index.html (or dist/index.html).');
  }

  const prefix = hasDistIndex && !hasRootIndex ? 'dist/' : '';
  let checksumCheckedCount = 0;
  let checksumAllMatch = true;

  if (manifest && manifest.files && typeof manifest.files === 'object') {
    for (const [relPath, expectedHash] of Object.entries(manifest.files)) {
      const safeRel = validateZipEntryPath(relPath);
      if (!safeRel || typeof expectedHash !== 'string') {
        checksumAllMatch = false;
        errors.push(`Invalid checksum entry in manifest: ${relPath}`);
        continue;
      }
      const targetBuf = entries.get(safeRel) ?? entries.get(`${prefix}${safeRel}`);
      if (!targetBuf) {
        checksumAllMatch = false;
        errors.push(`Manifest file missing from ZIP: ${safeRel}`);
        continue;
      }
      const actualHash = sha256Hex(targetBuf);
      checksumCheckedCount += 1;
      if (actualHash.toLowerCase() !== expectedHash.trim().toLowerCase()) {
        checksumAllMatch = false;
        errors.push(`SHA-256 mismatch detected for ${safeRel}.`);
      }
    }
  }

  if (manifest && manifest.minVersion && isValidSemver(manifest.minVersion)) {
    if (compareSemver(currentVersion, manifest.minVersion) < 0) {
      errors.push(
        `Current version v${currentVersion} is older than required v${manifest.minVersion}. Install the latest EXE setup first.`,
      );
    }
  }

  let comparison;
  if (manifest && manifest.version) {
    const cmp = compareSemver(manifest.version, currentVersion);
    comparison = cmp > 0 ? 'newer' : cmp < 0 ? 'older' : 'same';
  }

  return {
    inspection: {
      kind: 'zip',
      valid: errors.length === 0 && Boolean(manifest),
      fileName,
      sizeBytes,
      sha256,
      currentVersion,
      version: manifest ? manifest.version : undefined,
      comparison,
      releasedAt: manifest ? manifest.releasedAt : undefined,
      releaseNotes: manifest ? manifest.releaseNotes : undefined,
      fileCount: entries.size,
      totalUncompressedBytes,
      checksumVerified: checksumCheckedCount > 0 && checksumAllMatch,
      checksumCheckedCount,
      isBackupZip,
      errors,
    },
    entries,
    manifest,
    prefix,
  };
}

function getActiveUpdateMeta() {
  try {
    const metaPath = getActiveUpdateMetaPath();
    if (!fs.existsSync(metaPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (!parsed || parsed.app !== APP_ID || !isValidSemver(parsed.version)) {
      return null;
    }
    const currentIndex = path.join(getUpdatesRootDir(), 'current', 'index.html');
    if (!fs.existsSync(currentIndex)) return null;
    // If an equal or newer EXE installer was installed, ignore any older ZIP patch.
    if (compareSemver(app.getVersion(), parsed.version) >= 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getEffectiveAppVersion() {
  const active = getActiveUpdateMeta();
  return active ? active.version : app.getVersion();
}

function resolveAppEntryHtml() {
  const active = getActiveUpdateMeta();
  if (active) {
    const updatedEntry = path.join(getUpdatesRootDir(), 'current', 'index.html');
    if (fs.existsSync(updatedEntry)) {
      return updatedEntry;
    }
  }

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
  if (closeFlushTimer) {
    clearTimeout(closeFlushTimer);
    closeFlushTimer = null;
  }
  closeFlushCompleted = false;
  closeFlushInProgress = false;
  closeConfirmDialogOpen = false;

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

  // Open allowed external WhatsApp / phone links in Windows default app/browser;
  // deny arbitrary unexpected popup windows inside the POS terminal.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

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

  // Ensure renderer beforeunload handlers can NEVER freeze or block clicking the Windows X button.
  win.webContents.on('will-prevent-unload', (event) => {
    event.preventDefault();
  });

  // Intercept clicking the top-right X button: ask user confirmation first,
  // then flush atomic offline backup to disk with visible feedback before closing.
  win.on('close', (event) => {
    if (closeFlushCompleted || win.isDestroyed()) {
      return;
    }
    event.preventDefault();

    // Do not stack duplicate confirmation prompts if X is clicked while dialog is open
    if (closeConfirmDialogOpen) {
      return;
    }

    // If renderer crashed or user clicks X again while backup flush is already in progress, exit immediately.
    if (closeFlushInProgress || win.webContents.isCrashed()) {
      finalizeWindowCloseAndQuit(win);
      return;
    }

    closeConfirmDialogOpen = true;
    const yesButtonLabel =
      process.platform === 'win32' ? 'Yes, Backup && Close' : 'Yes, Backup & Close';
    void dialog
      .showMessageBox(win, {
        type: 'question',
        title: APP_TITLE,
        message:
          'Do you want to cancel / close MY KIRANA BILL?\nके तपाईं MY KIRANA BILL बन्द गर्न चाहनुहुन्छ?',
        detail:
          'Click "Yes, Backup & Close" to save a full automatic backup (JSON + ZIP) and exit safely.\nबन्द गर्नुअघि सम्पूर्ण पसलको ब्याकअप (JSON + ZIP) स्वतः सुरक्षित रूपमा सेभ हुनेछ।',
        buttons: [yesButtonLabel, 'No, Cancel'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
      .then(({ response }) => {
        closeConfirmDialogOpen = false;
        if (win.isDestroyed()) {
          return;
        }
        // User chose "No, Cancel" (or pressed Esc) — keep app open
        if (response !== 0) {
          return;
        }

        closeFlushInProgress = true;
        try {
          win.setTitle(`${APP_TITLE} — Saving Backup...`);
          win.webContents.send('kirana:before-close');
        } catch {
          finalizeWindowCloseAndQuit(win);
          return;
        }

        closeFlushTimer = setTimeout(() => {
          finalizeWindowCloseAndQuit(win);
        }, 4500);
      })
      .catch(() => {
        closeConfirmDialogOpen = false;
      });
  });

  win.on('closed', () => {
    if (closeFlushTimer) {
      clearTimeout(closeFlushTimer);
      closeFlushTimer = null;
    }
    closeFlushInProgress = false;
    closeConfirmDialogOpen = false;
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

ipcMain.handle('kirana:getSyncServerInfo', () => {
  if (!embeddedSyncServer) {
    return { ok: false, available: false, localUrl: null, lanUrls: [], port: null };
  }
  return {
    ok: true,
    available: true,
    localUrl: embeddedSyncServer.localUrl,
    lanUrls: embeddedSyncServer.lanUrls,
    port: embeddedSyncServer.port,
  };
});

ipcMain.handle('kirana:getAppInfo', () => {
  const active = getActiveUpdateMeta();
  return {
    appName: APP_TITLE,
    version: active ? active.version : app.getVersion(),
    baseVersion: app.getVersion(),
    updateApplied: Boolean(active),
    platform: process.platform,
    userDataPath: app.getPath('userData'),
    backupDir: getBackupDir(),
  };
});

ipcMain.handle('kirana:getUpdateStatus', () => {
  const active = getActiveUpdateMeta();
  const prevIndex = path.join(getUpdatesRootDir(), 'previous', 'index.html');
  const canRollback = Boolean(active) || fs.existsSync(prevIndex);
  return {
    isDesktop: true,
    appVersion: getEffectiveAppVersion(),
    baseVersion: app.getVersion(),
    updateApplied: Boolean(active),
    activeUpdate: active
      ? {
          version: active.version,
          installedAt: active.installedAt,
          sha256: active.sha256,
          releaseNotes: active.releaseNotes,
          previousVersion: active.previousVersion,
        }
      : null,
    canRollback,
    backupDir: getBackupDir(),
  };
});

ipcMain.handle('kirana:selectZipUpdate', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Select Offline ZIP Update Package',
      properties: ['openFile'],
      filters: [{ name: 'ZIP Update Package', extensions: ['zip'] }],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { cancelled: true };
    }
    const filePath = result.filePaths[0];
    const currentVersion = getEffectiveAppVersion();
    const { inspection } = inspectZipBufferOnDisk(filePath, currentVersion);
    if (inspection.valid) {
      const token = crypto.randomBytes(16).toString('hex');
      pendingUpdateTokens.set(token, { kind: 'zip', filePath, sha256: inspection.sha256 });
      inspection.desktopToken = token;
    }
    return { cancelled: false, inspection };
  } catch (err) {
    return {
      cancelled: false,
      error: err instanceof Error ? err.message : 'Could not inspect ZIP update file.',
    };
  }
});

function isAllowedGithubAssetUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'api.github.com' ||
      host === 'github.com' ||
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

function httpsFetchBuffer(rawUrl, options = {}, redirectCount = 0) {
  const maxBytes = options.maxBytes || MAX_ONLINE_ZIP_BYTES;
  const timeoutMs = options.timeoutMs || 25000;
  const maxRedirects = 5;

  return new Promise((resolve, reject) => {
    if (!isAllowedGithubAssetUrl(rawUrl)) {
      reject(new Error('Blocked untrusted update URL for security.'));
      return;
    }

    const req = https.get(
      rawUrl,
      {
        headers: {
          'User-Agent': 'MY-KIRANA-BILL-Updater',
          Accept: options.accept || '*/*',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0;
        if (
          (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) &&
          res.headers.location
        ) {
          res.resume();
          if (redirectCount >= maxRedirects) {
            reject(new Error('Too many redirects while checking for updates.'));
            return;
          }
          const nextUrl = new URL(res.headers.location, rawUrl).toString();
          resolve(httpsFetchBuffer(nextUrl, options, redirectCount + 1));
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`Update server returned HTTP ${status}.`));
          return;
        }

        const chunks = [];
        let total = 0;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > maxBytes) {
            req.destroy();
            reject(new Error('Downloaded update exceeds maximum allowed size.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', (err) => reject(err));
      },
    );

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Connection timed out while checking for updates.'));
    });
    req.on('error', (err) => reject(err));
  });
}

function installVerifiedZipFromDisk(filePath, expectedSha256 = null) {
  let stagingDir = null;
  try {
    const currentVersion = getEffectiveAppVersion();
    const { inspection, entries, manifest, prefix } = inspectZipBufferOnDisk(
      filePath,
      currentVersion,
    );
    if (!inspection.valid || !entries || !manifest) {
      return {
        ok: false,
        error: inspection.errors[0] || 'ZIP update verification failed.',
      };
    }
    if (
      expectedSha256 &&
      inspection.sha256.toLowerCase() !== expectedSha256.trim().toLowerCase()
    ) {
      return {
        ok: false,
        error: 'ZIP SHA-256 verification failed. Aborting update for safety.',
      };
    }

    const updatesRoot = getUpdatesRootDir();
    stagingDir = path.join(updatesRoot, `staging-${Date.now()}`);
    fs.mkdirSync(stagingDir, { recursive: true });
    const stagingResolved = path.resolve(stagingDir);

    for (const [entryPath, data] of entries.entries()) {
      const relative = prefix && entryPath.startsWith(prefix)
        ? entryPath.slice(prefix.length)
        : entryPath;
      const safeRel = validateZipEntryPath(relative);
      if (!safeRel) continue;
      if (safeRel === 'update-manifest.json') continue;

      const destPath = path.resolve(stagingResolved, safeRel);
      if (!destPath.startsWith(stagingResolved + path.sep)) {
        throw new Error(`Unsafe target path blocked: ${safeRel}`);
      }
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, data);
    }

    if (!fs.existsSync(path.join(stagingResolved, 'index.html'))) {
      throw new Error('Extracted update is missing index.html.');
    }

    const currentDir = path.join(updatesRoot, 'current');
    const previousDir = path.join(updatesRoot, 'previous');
    const prevMeta = getActiveUpdateMeta();

    if (fs.existsSync(currentDir)) {
      fs.rmSync(previousDir, { recursive: true, force: true });
      fs.renameSync(currentDir, previousDir);
    }
    fs.renameSync(stagingResolved, currentDir);
    stagingDir = null;

    const meta = {
      app: APP_ID,
      version: manifest.version,
      previousVersion: prevMeta ? prevMeta.version : app.getVersion(),
      installedAt: Date.now(),
      sha256: inspection.sha256,
      releaseNotes: manifest.releaseNotes || '',
    };
    atomicWriteFile(getActiveUpdateMetaPath(), Buffer.from(JSON.stringify(meta, null, 2), 'utf8'));

    // Relaunch cleanly into the newly installed version after sending response.
    setTimeout(() => {
      closeFlushCompleted = true;
      app.relaunch();
      app.exit(0);
    }, 600);

    return { ok: true, version: manifest.version };
  } catch (err) {
    if (stagingDir && fs.existsSync(stagingDir)) {
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        // non-fatal cleanup
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to install ZIP update.',
    };
  }
}

ipcMain.handle('kirana:applyZipUpdate', async (_event, payload = {}) => {
  const token = typeof payload.token === 'string' ? payload.token : '';
  const pending = pendingUpdateTokens.get(token);
  if (!pending || pending.kind !== 'zip') {
    return { ok: false, error: 'Update verification expired. Please select the ZIP file again.' };
  }
  pendingUpdateTokens.delete(token);
  return installVerifiedZipFromDisk(pending.filePath, pending.sha256);
});

ipcMain.handle('kirana:checkOnlineUpdate', async () => {
  const currentVersion = getEffectiveAppVersion();
  try {
    const rawBuf = await httpsFetchBuffer(GITHUB_LATEST_RELEASE_URL, {
      accept: 'application/vnd.github+json',
      maxBytes: 2 * 1024 * 1024,
      timeoutMs: 15000,
    });
    const release = JSON.parse(rawBuf.toString('utf8'));
    const tag = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
    const latestVersion = tag.replace(/^v/i, '');
    if (!isValidSemver(latestVersion)) {
      return {
        ok: false,
        currentVersion,
        updateAvailable: false,
        error: 'Could not verify the latest update version.',
      };
    }

    const assets = Array.isArray(release.assets) ? release.assets : [];
    const zipAsset = assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        /^My-Kirana-Bill-Update-.*\.zip$/i.test(a.name) &&
        typeof a?.browser_download_url === 'string',
    );
    const shaAsset = assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        /^My-Kirana-Bill-Update-.*\.zip\.sha256$/i.test(a.name) &&
        typeof a?.browser_download_url === 'string',
    );
    const exeAsset = assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        /^My-Kirana-Bill-Setup-.*\.exe$/i.test(a.name) &&
        typeof a?.browser_download_url === 'string',
    );
    const apkAsset = assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        /^My-Kirana-Bill-.*\.apk$/i.test(a.name) &&
        typeof a?.browser_download_url === 'string',
    );

    const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
    return {
      ok: true,
      updateAvailable,
      currentVersion,
      latestVersion,
      releaseName: typeof release.name === 'string' ? release.name : tag,
      releaseNotes: typeof release.body === 'string' ? release.body : '',
      publishedAt: typeof release.published_at === 'string' ? release.published_at : undefined,
      htmlUrl:
        typeof release.html_url === 'string' ? release.html_url : GITHUB_RELEASES_PAGE_URL,
      zipAssetUrl: zipAsset ? zipAsset.browser_download_url : undefined,
      zipAssetName: zipAsset ? zipAsset.name : undefined,
      zipAssetSize: zipAsset && typeof zipAsset.size === 'number' ? zipAsset.size : undefined,
      sha256AssetUrl: shaAsset ? shaAsset.browser_download_url : undefined,
      exeAssetUrl: exeAsset ? exeAsset.browser_download_url : undefined,
      exeAssetName: exeAsset ? exeAsset.name : undefined,
      apkAssetUrl: apkAsset ? apkAsset.browser_download_url : undefined,
      apkAssetName: apkAsset ? apkAsset.name : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      currentVersion,
      updateAvailable: false,
      error:
        err instanceof Error
          ? err.message
          : 'Could not check online update. Please check internet connection.',
    };
  }
});

ipcMain.handle('kirana:downloadAndApplyOnlineUpdate', async (_event, payload = {}) => {
  const zipAssetUrl = typeof payload.zipAssetUrl === 'string' ? payload.zipAssetUrl.trim() : '';
  const sha256AssetUrl =
    typeof payload.sha256AssetUrl === 'string' ? payload.sha256AssetUrl.trim() : '';

  if (!zipAssetUrl || !isAllowedGithubAssetUrl(zipAssetUrl)) {
    return { ok: false, error: 'Invalid or missing update package URL.' };
  }

  const tmpZipPath = path.join(getUpdatesRootDir(), `online-update-${Date.now()}.zip`);
  try {
    fs.mkdirSync(getUpdatesRootDir(), { recursive: true });
    let expectedSha256 = null;
    if (sha256AssetUrl && isAllowedGithubAssetUrl(sha256AssetUrl)) {
      try {
        const shaBuf = await httpsFetchBuffer(sha256AssetUrl, {
          maxBytes: 4096,
          timeoutMs: 12000,
        });
        const match = shaBuf.toString('utf8').trim().match(/^([a-fA-F0-9]{64})/);
        if (match) expectedSha256 = match[1].toLowerCase();
      } catch {
        // Sidecar optional; manifest + per-file SHA-256 checks still run inside installVerifiedZipFromDisk
      }
    }

    const zipBuf = await httpsFetchBuffer(zipAssetUrl, {
      maxBytes: MAX_ONLINE_ZIP_BYTES,
      timeoutMs: 60000,
    });
    fs.writeFileSync(tmpZipPath, zipBuf);

    return installVerifiedZipFromDisk(tmpZipPath, expectedSha256);
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to download and install online update.',
    };
  } finally {
    try {
      if (fs.existsSync(tmpZipPath)) fs.unlinkSync(tmpZipPath);
    } catch {
      // non-fatal cleanup
    }
  }
});

ipcMain.handle('kirana:rollbackAppUpdate', async () => {
  try {
    const updatesRoot = getUpdatesRootDir();
    const currentDir = path.join(updatesRoot, 'current');
    const previousDir = path.join(updatesRoot, 'previous');
    const metaPath = getActiveUpdateMetaPath();
    const prevMeta = getActiveUpdateMeta();

    if (fs.existsSync(previousDir) && fs.existsSync(path.join(previousDir, 'index.html'))) {
      fs.rmSync(currentDir, { recursive: true, force: true });
      fs.renameSync(previousDir, currentDir);
      const rolledVersion = prevMeta?.previousVersion || app.getVersion();
      atomicWriteFile(
        metaPath,
        Buffer.from(
          JSON.stringify(
            {
              app: APP_ID,
              version: rolledVersion,
              previousVersion: app.getVersion(),
              installedAt: Date.now(),
              releaseNotes: 'Rolled back to previous version.',
            },
            null,
            2,
          ),
          'utf8',
        ),
      );
      setTimeout(() => {
        closeFlushCompleted = true;
        app.relaunch();
        app.exit(0);
      }, 600);
      return { ok: true, revertedTo: rolledVersion };
    }

    // No previous ZIP patch: revert completely to bundled EXE build
    fs.rmSync(currentDir, { recursive: true, force: true });
    if (fs.existsSync(metaPath)) {
      fs.unlinkSync(metaPath);
    }
    setTimeout(() => {
      closeFlushCompleted = true;
      app.relaunch();
      app.exit(0);
    }, 600);
    return { ok: true, revertedTo: app.getVersion() };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Rollback failed.',
    };
  }
});

ipcMain.handle('kirana:selectExeUpdate', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Select Windows EXE Update Installer',
      properties: ['openFile'],
      filters: [{ name: 'Windows Installer (.exe)', extensions: ['exe'] }],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { cancelled: true };
    }
    const filePath = result.filePaths[0];
    const fileName = path.basename(filePath);
    const stat = fs.statSync(filePath);
    const errors = [];

    if (!fileName.toLowerCase().endsWith('.exe')) {
      errors.push('Selected file must have a .exe extension.');
    }
    if (stat.size < 64) {
      errors.push('File is too small to be a valid Windows .exe installer.');
    }

    // Read PE header ("MZ") and compute SHA-256 via stream to stay memory-safe on large installers
    const headerBuf = Buffer.alloc(2);
    const fd = fs.openSync(filePath, 'r');
    try {
      fs.readSync(fd, headerBuf, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
    const peHeaderValid = headerBuf[0] === 0x4d && headerBuf[1] === 0x5a;
    if (!peHeaderValid) {
      errors.push('Invalid Windows executable header (missing MZ signature).');
    }

    const hash = crypto.createHash('sha256');
    await new Promise((resolve, reject) => {
      const stream = fs.createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', resolve);
      stream.on('error', reject);
    });
    const sha256 = hash.digest('hex');

    const currentVersion = getEffectiveAppVersion();
    const verMatch = fileName.match(/v?(\d+\.\d+\.\d+)/i);
    const detectedVersion = verMatch ? verMatch[1] : undefined;
    let comparison;
    if (detectedVersion) {
      const cmp = compareSemver(detectedVersion, currentVersion);
      comparison = cmp > 0 ? 'newer' : cmp < 0 ? 'older' : 'same';
    }

    const inspection = {
      kind: 'exe',
      valid: errors.length === 0 && peHeaderValid,
      fileName,
      sizeBytes: stat.size,
      sha256,
      peHeaderValid,
      currentVersion,
      detectedVersion,
      comparison,
      errors,
    };

    if (inspection.valid) {
      const token = crypto.randomBytes(16).toString('hex');
      pendingUpdateTokens.set(token, { kind: 'exe', filePath, sha256 });
      inspection.desktopToken = token;
    }
    return { cancelled: false, inspection };
  } catch (err) {
    return {
      cancelled: false,
      error: err instanceof Error ? err.message : 'Could not inspect EXE installer.',
    };
  }
});

ipcMain.handle('kirana:launchExeUpdate', async (_event, payload = {}) => {
  const token = typeof payload.token === 'string' ? payload.token : '';
  const pending = pendingUpdateTokens.get(token);
  if (!pending || pending.kind !== 'exe') {
    return { ok: false, error: 'Installer verification expired. Please select the .exe file again.' };
  }
  pendingUpdateTokens.delete(token);

  try {
    if (!fs.existsSync(pending.filePath) || !pending.filePath.toLowerCase().endsWith('.exe')) {
      return { ok: false, error: 'Verified installer file is no longer accessible.' };
    }
    const openError = await shell.openPath(pending.filePath);
    if (openError) {
      return { ok: false, error: `Windows could not launch installer: ${openError}` };
    }
    setTimeout(() => {
      closeFlushCompleted = true;
      app.quit();
    }, 600);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to launch EXE installer.',
    };
  }
});

ipcMain.handle('kirana:openBackupFolder', async () => {
  try {
    const dir = getBackupDir();
    const errStr = await shell.openPath(dir);
    return errStr ? { ok: false, error: errStr } : { ok: true, backupDir: dir };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not open backup folder.',
    };
  }
});

ipcMain.handle('kirana:getBackupFolder', () => {
  const custom = readCustomBackupDir();
  return {
    folderPath: getBackupDir(),
    isCustom: Boolean(custom),
  };
});

ipcMain.handle('kirana:pickBackupFolder', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Select Auto-Backup Folder (e.g. D:\\KiranaBackup or Google Drive)',
      defaultPath: getBackupDir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { cancelled: true };
    }
    const folderPath = result.filePaths[0];
    fs.mkdirSync(folderPath, { recursive: true });
    atomicWriteFile(
      getBackupConfigPath(),
      Buffer.from(JSON.stringify({ customBackupDir: folderPath, updatedAt: Date.now() }, null, 2), 'utf8'),
    );
    return { cancelled: false, folderPath };
  } catch (err) {
    return {
      cancelled: false,
      error: err instanceof Error ? err.message : 'Could not select backup folder.',
    };
  }
});

ipcMain.handle('kirana:clearCustomBackupFolder', () => {
  try {
    const cfgPath = getBackupConfigPath();
    if (fs.existsSync(cfgPath)) {
      fs.unlinkSync(cfgPath);
    }
    return { ok: true, folderPath: getBackupDir() };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not reset backup folder.',
    };
  }
});

ipcMain.handle('kirana:saveBackupFile', async (_event, payload = {}) => {
  try {
    const defaultFilename =
      typeof payload.defaultFilename === 'string' && payload.defaultFilename.trim()
        ? path.basename(payload.defaultFilename.trim())
        : 'my-kirana-bill-backup.zip';
    const ext = path.extname(defaultFilename).replace(/^\./, '').toLowerCase() || 'zip';
    const filterName =
      ext === 'json'
        ? 'JSON Backup (*.json)'
        : ext === 'xlsx'
          ? 'Excel Workbook (*.xlsx)'
          : 'ZIP Backup Archive (*.zip)';

    const result = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Save MY KIRANA BILL Backup',
      defaultPath: path.join(getBackupDir(), defaultFilename),
      filters: [{ name: filterName, extensions: [ext] }],
    });

    if (result.canceled || !result.filePath) {
      return { ok: false, cancelled: true };
    }

    const rawBytes = payload.bytes;
    if (!rawBytes || rawBytes.byteLength === 0) {
      return { ok: false, error: 'Backup data was empty.' };
    }
    const buf = Buffer.from(
      rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes),
    );
    atomicWriteFile(result.filePath, buf);
    return { ok: true, cancelled: false, filePath: result.filePath };
  } catch (err) {
    return {
      ok: false,
      cancelled: false,
      error: err instanceof Error ? err.message : 'Could not save backup file.',
    };
  }
});

ipcMain.handle('kirana:writeAutoBackup', async (_event, payload = {}) => {
  try {
    const backupDir = getBackupDir();
    const dailyDir = getDailyBackupDir();
    const savedAt = Date.now();
    const jsonString = typeof payload.json === 'string' ? payload.json : null;
    const zipBytes = payload.zipBytes;

    if (jsonString) {
      const jsonPath = path.join(backupDir, 'latest-backup.json');
      atomicWriteFile(jsonPath, Buffer.from(jsonString, 'utf8'));
      // Keep embedded Shop Wi-Fi Sync server automatically in sync with Desktop bills/items
      if (embeddedSyncServer?.mergeHostBackupPayload) {
        try {
          embeddedSyncServer.mergeHostBackupPayload(jsonString);
        } catch {
          // non-fatal mirror failure
        }
      }
    }

    if (zipBytes && zipBytes.byteLength > 0) {
      const buf = Buffer.from(
        zipBytes instanceof Uint8Array ? zipBytes : new Uint8Array(zipBytes),
      );
      const zipPath = path.join(backupDir, 'my-kirana-bill-auto-backup.zip');
      atomicWriteFile(zipPath, buf);

      const now = new Date(savedAt);
      const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const dailyZipPath = path.join(dailyDir, `auto-backup-${dateStamp}.zip`);
      atomicWriteFile(dailyZipPath, buf);
      pruneOldDailyBackups(dailyDir, 30);
    }

    return { ok: true, backupDir, savedAt };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Disk auto-backup failed',
    };
  }
});

ipcMain.handle('kirana:readAutoBackup', async () => {
  try {
    const jsonPath = path.join(getBackupDir(), 'latest-backup.json');
    if (!fs.existsSync(jsonPath)) {
      return { ok: true, json: null };
    }
    const json = fs.readFileSync(jsonPath, 'utf8');
    return { ok: true, json };
  } catch (err) {
    return {
      ok: false,
      json: null,
      error: err instanceof Error ? err.message : 'Could not read disk backup',
    };
  }
});

ipcMain.handle('kirana:pullHostSyncData', () => {
  try {
    if (!embeddedSyncServer?.readCurrentShopData) {
      return { ok: true, json: null };
    }
    const current = embeddedSyncServer.readCurrentShopData();
    if (!current?.ok || !current.data) {
      return { ok: true, json: null };
    }
    return {
      ok: true,
      json: JSON.stringify(current.data),
      stats: current.stats,
    };
  } catch (err) {
    return {
      ok: false,
      json: null,
      error: err instanceof Error ? err.message : 'Could not read host sync database',
    };
  }
});

ipcMain.handle('kirana:openExternalUrl', async (_event, payload = {}) => {
  const url = typeof payload.url === 'string' ? payload.url.trim() : '';
  if (!isAllowedExternalUrl(url)) {
    return { ok: false, error: 'Unsupported external URL scheme.' };
  }
  try {
    await shell.openExternal(url);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to open external application.',
    };
  }
});

ipcMain.handle('kirana:copyImageToClipboard', (_event, payload = {}) => {
  const dataUrl = typeof payload.dataUrl === 'string' ? payload.dataUrl.trim() : '';
  if (!dataUrl.startsWith('data:image/png;base64,')) {
    return { ok: false, error: 'Only PNG image data URLs are supported.' };
  }
  if (dataUrl.length > 20 * 1024 * 1024) {
    return { ok: false, error: 'Image is too large to copy to clipboard.' };
  }
  try {
    const img = nativeImage.createFromDataURL(dataUrl);
    if (img.isEmpty()) {
      return { ok: false, error: 'Could not decode PNG image.' };
    }
    clipboard.writeImage(img);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to copy image to clipboard.',
    };
  }
});

ipcMain.on('kirana:backupFlushed', () => {
  finalizeWindowCloseAndQuit(mainWindow);
});

app.whenReady().then(async () => {
  try {
    const entryHtml = resolveAppEntryHtml();
    const staticDir = entryHtml ? path.dirname(entryHtml) : undefined;
    embeddedSyncServer = await startEmbeddedLocalSyncServer({
      dataDir: path.join(app.getPath('userData'), 'shop-data'),
      staticDir,
      preferredPort: 3000,
    });
    // Seed embedded Wi-Fi server with latest desktop backup immediately on launch
    const latestJsonPath = path.join(getBackupDir(), 'latest-backup.json');
    if (fs.existsSync(latestJsonPath) && embeddedSyncServer?.mergeHostBackupPayload) {
      try {
        embeddedSyncServer.mergeHostBackupPayload(fs.readFileSync(latestJsonPath, 'utf8'));
      } catch {
        // non-fatal seed failure
      }
    }
  } catch {
    embeddedSyncServer = null;
  }

  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('before-quit', () => {
  if (embeddedSyncServer) {
    void embeddedSyncServer.close();
    embeddedSyncServer = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
