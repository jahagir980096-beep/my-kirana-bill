import JSZip from 'jszip';

declare const __APP_VERSION__: string | undefined;

export const APP_ID = 'MY_KIRANA_BILL';
export const APP_DISPLAY_NAME = 'MY KIRANA BILL';
export const APP_VERSION =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : '1.0.11';
export const CREATOR_NAME = 'Jahagir';
export const CREATOR_PHONE = '+9779800961009';
export const CREATOR_PHONE_DIGITS = '9779800961009';
export const GITHUB_REPO = 'jahagir980096-beep/my-kirana-bill';
export const GITHUB_LATEST_RELEASE_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases`;

export interface OnlineUpdateCheckResult {
  ok: boolean;
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  htmlUrl?: string;
  zipAssetUrl?: string;
  zipAssetName?: string;
  zipAssetSize?: number;
  sha256AssetUrl?: string;
  exeAssetUrl?: string;
  exeAssetName?: string;
  apkAssetUrl?: string;
  apkAssetName?: string;
  error?: string;
}

export interface UpdateManifest {
  app: string;
  version: string;
  releasedAt?: string;
  entry?: string;
  releaseNotes?: string;
  minVersion?: string;
  files?: Record<string, string>;
}

export interface ZipUpdateInspection {
  kind: 'zip';
  valid: boolean;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  currentVersion: string;
  version?: string;
  comparison?: 'newer' | 'same' | 'older';
  releasedAt?: string;
  releaseNotes?: string;
  fileCount: number;
  totalUncompressedBytes: number;
  checksumVerified: boolean;
  checksumCheckedCount: number;
  isBackupZip: boolean;
  errors: string[];
  /** Present only when selected through Electron native dialog */
  desktopToken?: string;
}

export interface ExeUpdateInspection {
  kind: 'exe';
  valid: boolean;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  peHeaderValid: boolean;
  currentVersion: string;
  detectedVersion?: string;
  comparison?: 'newer' | 'same' | 'older';
  errors: string[];
  /** Present only when selected through Electron native dialog */
  desktopToken?: string;
}

export interface DesktopUpdateStatus {
  isDesktop: boolean;
  appVersion: string;
  baseVersion: string;
  updateApplied: boolean;
  activeUpdate?: {
    version: string;
    installedAt: number;
    sha256?: string;
    releaseNotes?: string;
    previousVersion?: string;
  } | null;
  canRollback: boolean;
  backupDir?: string;
}

export interface KiranaDesktopUpdateBridge {
  isDesktop?: boolean;
  getAppInfo?: () => Promise<{
    appName: string;
    version: string;
    baseVersion?: string;
    updateApplied?: boolean;
    platform: string;
    userDataPath: string;
    backupDir?: string;
  }>;
  getUpdateStatus?: () => Promise<DesktopUpdateStatus>;
  selectZipUpdate?: () => Promise<{
    cancelled: boolean;
    error?: string;
    inspection?: ZipUpdateInspection;
  }>;
  applyZipUpdate?: (token: string) => Promise<{
    ok: boolean;
    version?: string;
    error?: string;
  }>;
  checkOnlineUpdate?: () => Promise<OnlineUpdateCheckResult>;
  downloadAndApplyOnlineUpdate?: (payload: {
    zipAssetUrl: string;
    sha256AssetUrl?: string;
  }) => Promise<{
    ok: boolean;
    version?: string;
    error?: string;
  }>;
  rollbackAppUpdate?: () => Promise<{
    ok: boolean;
    revertedTo?: string;
    error?: string;
  }>;
  selectExeUpdate?: () => Promise<{
    cancelled: boolean;
    error?: string;
    inspection?: ExeUpdateInspection;
  }>;
  launchExeUpdate?: (token: string) => Promise<{
    ok: boolean;
    error?: string;
  }>;
  openBackupFolder?: () => Promise<{ ok: boolean; error?: string }>;
  openExternalUrl?: (url: string) => Promise<{ ok: boolean; error?: string }>;
}

export function getDesktopUpdateBridge(): KiranaDesktopUpdateBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { kiranaDesktop?: KiranaDesktopUpdateBridge })
    .kiranaDesktop;
  return bridge && bridge.isDesktop ? bridge : null;
}

/**
 * Checks GitHub Releases for a newer version of MY KIRANA BILL.
 * Uses Electron IPC when running in Desktop EXE mode, otherwise falls back to fetch().
 */
export async function checkOnlineUpdate(
  currentVersion = APP_VERSION,
): Promise<OnlineUpdateCheckResult> {
  const bridge = getDesktopUpdateBridge();
  if (bridge?.checkOnlineUpdate) {
    return bridge.checkOnlineUpdate();
  }

  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) {
      return {
        ok: false,
        updateAvailable: false,
        currentVersion,
        error: `GitHub returned HTTP ${res.status}.`,
      };
    }
    const release = (await res.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      published_at?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
    };
    const tag = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
    const latestVersion = tag.replace(/^v/i, '');
    if (!isValidSemver(latestVersion)) {
      return {
        ok: false,
        updateAvailable: false,
        currentVersion,
        error: 'Latest GitHub Release tag is not a valid semantic version.',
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

    return {
      ok: true,
      updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
      currentVersion,
      latestVersion,
      releaseName: typeof release.name === 'string' ? release.name : tag,
      releaseNotes: typeof release.body === 'string' ? release.body : '',
      publishedAt: release.published_at,
      htmlUrl: release.html_url || GITHUB_RELEASES_PAGE_URL,
      zipAssetUrl: zipAsset?.browser_download_url,
      zipAssetName: zipAsset?.name,
      zipAssetSize: zipAsset?.size,
      sha256AssetUrl: shaAsset?.browser_download_url,
      exeAssetUrl: exeAsset?.browser_download_url,
      exeAssetName: exeAsset?.name,
      apkAssetUrl: apkAsset?.browser_download_url,
      apkAssetName: apkAsset?.name,
    };
  } catch (err) {
    return {
      ok: false,
      updateAvailable: false,
      currentVersion,
      error:
        err instanceof Error
          ? err.message
          : 'Could not check online update. Please check internet connection.',
    };
  }
}

/**
 * Compares two semantic version strings (e.g. "1.0.0" vs "1.2.1").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  const clean = (v: string) =>
    v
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

export function isValidSemver(v: string): boolean {
  return /^v?\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(v.trim());
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function computeSha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  const buf = new ArrayBuffer(u8.byteLength);
  new Uint8Array(buf).set(u8);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('SHA-256 Web Crypto API is unavailable in this environment.');
}

/**
 * Normalizes and validates an archive entry path to prevent Zip-Slip traversal.
 * Returns null if the path is unsafe or invalid.
 */
export function validateUpdateEntryPath(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  if (rawPath.includes('\0') || rawPath.includes('\\')) return null;
  if (rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) return null;
  const parts = rawPath.split('/');
  const cleaned: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') return null;
    cleaned.push(part);
  }
  if (cleaned.length === 0) return null;
  return cleaned.join('/');
}

/**
 * Validates and inspects a real offline ZIP update package in browser memory.
 * Verifies update-manifest.json, prevents Zip-Slip paths, checks index.html,
 * and verifies SHA-256 checksums for every file listed in manifest.files.
 */
export async function inspectZipUpdateFile(
  buffer: ArrayBuffer,
  fileName: string,
  currentVersion = APP_VERSION,
): Promise<ZipUpdateInspection> {
  const errors: string[] = [];
  const sizeBytes = buffer.byteLength;
  let sha256 = '';

  if (!fileName.toLowerCase().endsWith('.zip')) {
    errors.push('Selected file must have a .zip extension.');
  }

  try {
    sha256 = await computeSha256Hex(buffer);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Failed to calculate SHA-256 checksum.');
  }

  if (sizeBytes === 0) {
    return {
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
      errors: [...errors, 'ZIP file is empty.'],
    };
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return {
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
      errors: [...errors, 'Corrupted or invalid ZIP archive.'],
    };
  }

  const allEntries = Object.values(zip.files).filter((entry) => !entry.dir);
  const safePaths = new Map<string, JSZip.JSZipObject>();
  let totalUncompressedBytes = 0;

  for (const entry of allEntries) {
    const safe = validateUpdateEntryPath(entry.name);
    if (!safe) {
      errors.push(`Unsafe path rejected in ZIP: ${entry.name}`);
      continue;
    }
    safePaths.set(safe, entry);
  }

  const isBackupZip =
    safePaths.has('backup.json') &&
    !safePaths.has('update-manifest.json') &&
    !safePaths.has('dist/update-manifest.json');

  if (isBackupZip) {
    errors.push(
      'This ZIP is a Shop Data Backup (contains backup.json), not an App Update package. Use Restore Backup instead.',
    );
  }

  const manifestEntry =
    safePaths.get('update-manifest.json') ?? safePaths.get('dist/update-manifest.json');
  let manifest: UpdateManifest | null = null;

  if (!manifestEntry) {
    if (!isBackupZip) {
      errors.push('Missing update-manifest.json inside the ZIP package.');
    }
  } else {
    try {
      const manifestText = await manifestEntry.async('string');
      const parsed = JSON.parse(manifestText) as Partial<UpdateManifest>;
      if (parsed.app !== APP_ID) {
        errors.push(`Invalid update target app ("${String(parsed.app ?? '')}"). Expected "${APP_ID}".`);
      } else if (typeof parsed.version !== 'string' || !isValidSemver(parsed.version)) {
        errors.push('Invalid or missing semantic version in update-manifest.json.');
      } else {
        manifest = parsed as UpdateManifest;
      }
    } catch {
      errors.push('Could not parse update-manifest.json as valid JSON.');
    }
  }

  const hasRootIndex = safePaths.has('index.html');
  const hasDistIndex = safePaths.has('dist/index.html');
  if (!hasRootIndex && !hasDistIndex && !isBackupZip) {
    errors.push('Update ZIP must contain index.html (or dist/index.html).');
  }

  // Verify declared SHA-256 checksums for integrity protection
  let checksumCheckedCount = 0;
  let checksumAllMatch = true;
  const manifestPrefix = safePaths.has('dist/index.html') && !hasRootIndex ? 'dist/' : '';

  if (manifest?.files && typeof manifest.files === 'object') {
    for (const [relPath, expectedHash] of Object.entries(manifest.files)) {
      const safeRel = validateUpdateEntryPath(relPath);
      if (!safeRel || typeof expectedHash !== 'string') {
        checksumAllMatch = false;
        errors.push(`Invalid checksum entry in manifest: ${relPath}`);
        continue;
      }
      const targetEntry =
        safePaths.get(safeRel) ?? safePaths.get(`${manifestPrefix}${safeRel}`);
      if (!targetEntry) {
        checksumAllMatch = false;
        errors.push(`Manifest file missing from ZIP: ${safeRel}`);
        continue;
      }
      const bytes = await targetEntry.async('uint8array');
      totalUncompressedBytes += bytes.byteLength;
      const actualHash = await computeSha256Hex(bytes);
      checksumCheckedCount += 1;
      if (actualHash.toLowerCase() !== expectedHash.trim().toLowerCase()) {
        checksumAllMatch = false;
        errors.push(`SHA-256 mismatch detected for ${safeRel} (file may be corrupted or modified).`);
      }
    }
  } else {
    for (const entry of safePaths.values()) {
      const bytes = await entry.async('uint8array');
      totalUncompressedBytes += bytes.byteLength;
    }
  }

  if (manifest?.minVersion && isValidSemver(manifest.minVersion)) {
    if (compareVersions(currentVersion, manifest.minVersion) < 0) {
      errors.push(
        `Current version v${currentVersion} is older than required v${manifest.minVersion}. Install the latest EXE setup first.`,
      );
    }
  }

  let comparison: 'newer' | 'same' | 'older' | undefined;
  if (manifest?.version) {
    const cmp = compareVersions(manifest.version, currentVersion);
    comparison = cmp > 0 ? 'newer' : cmp < 0 ? 'older' : 'same';
  }

  return {
    kind: 'zip',
    valid: errors.length === 0 && Boolean(manifest),
    fileName,
    sizeBytes,
    sha256,
    currentVersion,
    version: manifest?.version,
    comparison,
    releasedAt: manifest?.releasedAt,
    releaseNotes: manifest?.releaseNotes,
    fileCount: safePaths.size,
    totalUncompressedBytes,
    checksumVerified: checksumCheckedCount > 0 && checksumAllMatch,
    checksumCheckedCount,
    isBackupZip,
    errors,
  };
}

/**
 * Validates a Windows .exe installer file by checking extension, non-zero size,
 * real PE header signature ("MZ"), and calculating its SHA-256 hash.
 */
export async function inspectExeUpdateFile(
  buffer: ArrayBuffer,
  fileName: string,
  currentVersion = APP_VERSION,
): Promise<ExeUpdateInspection> {
  const errors: string[] = [];
  const sizeBytes = buffer.byteLength;
  const u8 = new Uint8Array(buffer);
  let sha256 = '';

  if (!fileName.toLowerCase().endsWith('.exe')) {
    errors.push('Selected file must have a .exe extension.');
  }

  if (sizeBytes < 64) {
    errors.push('File is too small to be a valid Windows .exe installer.');
  }

  const peHeaderValid = u8.byteLength >= 2 && u8[0] === 0x4d && u8[1] === 0x5a;
  if (!peHeaderValid) {
    errors.push('Invalid Windows executable header (missing MZ signature). This is not a genuine .exe file.');
  }

  try {
    sha256 = await computeSha256Hex(buffer);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Failed to calculate SHA-256 checksum.');
  }

  const verMatch = fileName.match(/v?(\d+\.\d+\.\d+)/i);
  const detectedVersion = verMatch ? verMatch[1] : undefined;
  let comparison: 'newer' | 'same' | 'older' | undefined;
  if (detectedVersion) {
    const cmp = compareVersions(detectedVersion, currentVersion);
    comparison = cmp > 0 ? 'newer' : cmp < 0 ? 'older' : 'same';
  }

  return {
    kind: 'exe',
    valid: errors.length === 0 && peHeaderValid,
    fileName,
    sizeBytes,
    sha256,
    peHeaderValid,
    currentVersion,
    detectedVersion,
    comparison,
    errors,
  };
}
