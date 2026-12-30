import { exportBackupJson, restoreBackupJson } from './backup';

const SERVER_URL_STORAGE_KEY = 'kirana_local_sync_server_url_v1';

export interface LocalSyncStats {
  billsCount: number;
  itemsCount: number;
  customersCount: number;
  paymentsCount: number;
  updatedAt: string | null;
}

export interface LocalSyncServerInfo {
  available: boolean;
  mode?: string;
  pinConfigured: boolean;
  authConfigured?: boolean;
  usernameRequired?: boolean;
  legacyPinOnly?: boolean;
  envPinActive: boolean;
  dbExists: boolean;
  port?: number;
  lanUrls: string[];
  stats: LocalSyncStats;
}

export interface LocalSyncResult {
  ok: boolean;
  billsRestored: number;
  itemsRestored: number;
  billsPreserved: number;
  hasChanges?: boolean;
  stats?: LocalSyncStats;
  syncedAt?: string;
  error?: string;
  authExpired?: boolean;
}

// Session token is strictly kept in JS memory — NEVER written to localStorage or sessionStorage
let memorySessionToken: string | null = null;
let memoryTokenExpiresAt = 0;
let lastSyncedAt: string | null = null;
let syncInFlight: Promise<LocalSyncResult> | null = null;
let scheduledTimer: number | null = null;
const stateListeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of stateListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeLocalSyncState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

export function normalizeSyncServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `http://${candidate}`;
  }
  const parsed = new URL(candidate);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// or https:// local server addresses are allowed.');
  }
  return parsed.origin;
}

export function getSavedSyncServerUrl(): string {
  try {
    const stored = window.localStorage.getItem(SERVER_URL_STORAGE_KEY) || '';
    if (!stored.trim()) return '';
    return normalizeSyncServerUrl(stored);
  } catch {
    return '';
  }
}

export function setSavedSyncServerUrl(rawUrl: string): string {
  const normalized = normalizeSyncServerUrl(rawUrl);
  try {
    if (!normalized) {
      window.localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  notifyListeners();
  return normalized;
}

let cachedDesktopSyncUrl: string | null = null;

async function getElectronEmbeddedSyncUrl(): Promise<string> {
  if (typeof window === 'undefined') return '';
  const desktop = (
    window as unknown as {
      kiranaDesktop?: {
        isDesktop?: boolean;
        getSyncServerInfo?: () => Promise<{
          ok?: boolean;
          available?: boolean;
          localUrl?: string | null;
        }>;
      };
    }
  ).kiranaDesktop;

  if (!desktop?.isDesktop) return '';
  if (cachedDesktopSyncUrl) return cachedDesktopSyncUrl;

  if (desktop.getSyncServerInfo) {
    try {
      const res = await desktop.getSyncServerInfo();
      if (res?.available && typeof res.localUrl === 'string' && res.localUrl) {
        cachedDesktopSyncUrl = res.localUrl;
        return cachedDesktopSyncUrl;
      }
    } catch {
      // fall back below
    }
  }
  return '';
}

async function resolveApiUrl(pathSuffix: string, overrideBaseUrl?: string): Promise<string> {
  const base =
    overrideBaseUrl !== undefined ? normalizeSyncServerUrl(overrideBaseUrl) : getSavedSyncServerUrl();
  if (base) {
    return `${base}/api/local-sync${pathSuffix}`;
  }
  // When running from file:// inside Electron Desktop app, connect to embedded local sync server
  const desktopUrl = await getElectronEmbeddedSyncUrl();
  if (desktopUrl) {
    return `${desktopUrl}/api/local-sync${pathSuffix}`;
  }
  return `/api/local-sync${pathSuffix}`;
}

export function isLocalSyncConnected(): boolean {
  if (!memorySessionToken) return false;
  if (memoryTokenExpiresAt > 0 && Date.now() >= memoryTokenExpiresAt) {
    memorySessionToken = null;
    memoryTokenExpiresAt = 0;
    notifyListeners();
    return false;
  }
  return true;
}

export function getLastLocalSyncAt(): string | null {
  return lastSyncedAt;
}

export function logoutLocalSync(): void {
  memorySessionToken = null;
  memoryTokenExpiresAt = 0;
  if (scheduledTimer !== null) {
    window.clearTimeout(scheduledTimer);
    scheduledTimer = null;
  }
  notifyListeners();
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const data = (await res.json()) as unknown;
    return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function checkLocalSyncServer(
  overrideBaseUrl?: string,
): Promise<LocalSyncServerInfo> {
  const empty: LocalSyncServerInfo = {
    available: false,
    pinConfigured: false,
    envPinActive: false,
    dbExists: false,
    lanUrls: [],
    stats: {
      billsCount: 0,
      itemsCount: 0,
      customersCount: 0,
      paymentsCount: 0,
      updatedAt: null,
    },
  };

  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4500);
    const res = await fetch(await resolveApiUrl('/info', overrideBaseUrl), {
      method: 'GET',
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);

    if (!res.ok) return empty;
    const data = await parseJsonSafe(res);
    if (data.available !== true) return empty;

    const rawStats = (data.stats as Partial<LocalSyncStats> | undefined) ?? {};
    return {
      available: true,
      mode: typeof data.mode === 'string' ? data.mode : 'local-disk-lan',
      pinConfigured: Boolean(data.pinConfigured),
      authConfigured: Boolean(data.authConfigured ?? data.pinConfigured),
      usernameRequired: Boolean(data.usernameRequired),
      legacyPinOnly: Boolean(data.legacyPinOnly),
      envPinActive: Boolean(data.envPinActive),
      dbExists: Boolean(data.dbExists),
      port: typeof data.port === 'number' ? data.port : undefined,
      lanUrls: Array.isArray(data.lanUrls)
        ? data.lanUrls.filter((u): u is string => typeof u === 'string')
        : [],
      stats: {
        billsCount: Number(rawStats.billsCount ?? 0),
        itemsCount: Number(rawStats.itemsCount ?? 0),
        customersCount: Number(rawStats.customersCount ?? 0),
        paymentsCount: Number(rawStats.paymentsCount ?? 0),
        updatedAt: typeof rawStats.updatedAt === 'string' ? rawStats.updatedAt : null,
      },
    };
  } catch {
    return empty;
  }
}

/**
 * Validates and tests a Shop PC Wi-Fi URL entered by the user.
 * If no port was specified (e.g. "192.168.18.61" or "http://192.168.18.61"),
 * automatically probes ":3000" as well before saving.
 */
export async function connectAndVerifySyncServer(rawInput: string): Promise<{
  ok: boolean;
  savedUrl: string;
  info: LocalSyncServerInfo;
}> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    setSavedSyncServerUrl('');
    logoutLocalSync();
    const info = await checkLocalSyncServer('');
    return { ok: info.available, savedUrl: '', info };
  }

  const normalized = normalizeSyncServerUrl(trimmed);
  const parsed = new URL(normalized);
  const candidates = [normalized];
  if (!parsed.port && parsed.protocol === 'http:') {
    candidates.unshift(`${parsed.protocol}//${parsed.hostname}:3000`);
  }

  for (const candidate of candidates) {
    const info = await checkLocalSyncServer(candidate);
    if (info.available) {
      setSavedSyncServerUrl(candidate);
      logoutLocalSync();
      return { ok: true, savedUrl: candidate, info };
    }
  }

  const fallbackUrl = candidates[0];
  setSavedSyncServerUrl(fallbackUrl);
  logoutLocalSync();
  const failedInfo = await checkLocalSyncServer(fallbackUrl);
  return { ok: failedInfo.available, savedUrl: fallbackUrl, info: failedInfo };
}

export async function setupShopSyncAccount(
  username: string,
  password: string,
  overrideBaseUrl?: string,
): Promise<LocalSyncResult> {
  const cleanUser = username.trim();
  const cleanPass = password.trim();
  if (cleanUser.length < 2 || cleanUser.length > 40) {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: 'Username must be 2 to 40 characters.',
    };
  }
  if (cleanPass.length < 4 || cleanPass.length > 64) {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: 'Password must be 4 to 64 characters.',
    };
  }

  const res = await fetch(await resolveApiUrl('/setup-account', overrideBaseUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: cleanUser, password: cleanPass }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || typeof data.token !== 'string') {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: typeof data.error === 'string' ? data.error : 'Could not set Username & Password.',
    };
  }

  memorySessionToken = data.token;
  memoryTokenExpiresAt =
    typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 24 * 60 * 60 * 1000;
  notifyListeners();
  return syncNowWithLocalServer(overrideBaseUrl);
}

export async function loginShopSyncAccount(
  username: string,
  password: string,
  overrideBaseUrl?: string,
): Promise<LocalSyncResult> {
  const cleanUser = username.trim();
  const cleanPass = password.trim();
  if (!cleanPass) {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: 'Please enter your Password.',
    };
  }

  const res = await fetch(await resolveApiUrl('/login', overrideBaseUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: cleanUser, password: cleanPass }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || typeof data.token !== 'string') {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: typeof data.error === 'string' ? data.error : 'Incorrect username or password.',
    };
  }

  memorySessionToken = data.token;
  memoryTokenExpiresAt =
    typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 24 * 60 * 60 * 1000;
  notifyListeners();
  return syncNowWithLocalServer(overrideBaseUrl);
}

export async function upgradeShopSyncCredentials(
  username: string,
  password: string,
  overrideBaseUrl?: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!isLocalSyncConnected() || !memorySessionToken) {
    return { ok: false, error: 'Sign in first before updating credentials.' };
  }
  const cleanUser = username.trim();
  const cleanPass = password.trim();
  if (cleanUser.length < 2 || cleanUser.length > 40) {
    return { ok: false, error: 'Username must be 2 to 40 characters.' };
  }
  if (cleanPass.length < 4 || cleanPass.length > 64) {
    return { ok: false, error: 'Password must be 4 to 64 characters.' };
  }

  const res = await fetch(await resolveApiUrl('/upgrade-credentials', overrideBaseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memorySessionToken}`,
    },
    body: JSON.stringify({ username: cleanUser, password: cleanPass }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || typeof data.token !== 'string') {
    return {
      ok: false,
      error: typeof data.error === 'string' ? data.error : 'Could not update login credentials.',
    };
  }

  memorySessionToken = data.token;
  memoryTokenExpiresAt =
    typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 24 * 60 * 60 * 1000;
  notifyListeners();
  return { ok: true };
}

export interface PairingQrResponse {
  ok: boolean;
  code?: string;
  expiresAt?: number;
  lanUrls?: string[];
  pairUrl?: string;
  error?: string;
}

/**
 * Parses a scanned QR string or pairing URL into `{ serverUrl, code }`.
 * Accepts:
 *  - `http://192.168.1.10:3000/?kirana_pair=<code>`
 *  - JSON `{"url":"http://192.168.1.10:3000","code":"<code>"}`
 *  - Plain 32-hex pairing code (reuses saved server URL)
 */
export function parsePairingPayload(raw: string): { serverUrl: string; code: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { url?: unknown; code?: unknown };
      if (typeof parsed.code === 'string' && parsed.code.trim()) {
        const serverUrl =
          typeof parsed.url === 'string' && parsed.url.trim()
            ? normalizeSyncServerUrl(parsed.url)
            : getSavedSyncServerUrl();
        return { serverUrl, code: parsed.code.trim() };
      }
    } catch {
      return null;
    }
  }

  try {
    const urlObj = new URL(trimmed);
    const code = urlObj.searchParams.get('kirana_pair')?.trim() || '';
    if (code) {
      return { serverUrl: normalizeSyncServerUrl(urlObj.origin), code };
    }
  } catch {
    // Not a full URL
  }

  if (/^[a-f0-9]{16,64}$/i.test(trimmed)) {
    return { serverUrl: getSavedSyncServerUrl(), code: trimmed };
  }

  return null;
}

/**
 * Requests a fresh 5-minute, one-time QR pairing code from the Shop PC sync server.
 */
export async function createSyncPairingQr(overrideBaseUrl?: string): Promise<PairingQrResponse> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (memorySessionToken && isLocalSyncConnected()) {
      headers.Authorization = `Bearer ${memorySessionToken}`;
    }
    const res = await fetch(await resolveApiUrl('/pair/create', overrideBaseUrl), {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || typeof data.code !== 'string') {
      return {
        ok: false,
        error:
          typeof data.error === 'string'
            ? data.error
            : 'Could not generate pairing QR code.',
      };
    }
    return {
      ok: true,
      code: data.code,
      expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 5 * 60 * 1000,
      lanUrls: Array.isArray(data.lanUrls) ? (data.lanUrls as string[]) : [],
      pairUrl: typeof data.pairUrl === 'string' ? data.pairUrl : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not reach the local sync server.',
    };
  }
}

/**
 * Exchanges a scanned one-time QR pairing code for a 24-hour session token and immediately syncs.
 */
export async function exchangeSyncPairingCode(
  code: string,
  overrideBaseUrl?: string,
): Promise<LocalSyncResult> {
  const cleanCode = code.trim();
  if (!cleanCode) {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: 'Invalid QR pairing code.',
    };
  }

  try {
    const normalizedBase =
      overrideBaseUrl !== undefined ? normalizeSyncServerUrl(overrideBaseUrl) : getSavedSyncServerUrl();
    const res = await fetch(await resolveApiUrl('/pair/exchange', normalizedBase), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: cleanCode }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || typeof data.token !== 'string') {
      return {
        ok: false,
        billsRestored: 0,
        itemsRestored: 0,
        billsPreserved: 0,
        error:
          typeof data.error === 'string'
            ? data.error
            : 'QR pairing code is invalid or expired.',
      };
    }

    if (normalizedBase) {
      setSavedSyncServerUrl(normalizedBase);
    }
    memorySessionToken = data.token;
    memoryTokenExpiresAt =
      typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 24 * 60 * 60 * 1000;
    notifyListeners();
    return syncNowWithLocalServer(normalizedBase || undefined);
  } catch (err) {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: err instanceof Error ? err.message : 'Could not reach the Shop PC server.',
    };
  }
}

export async function setupShopSyncPin(
  pin: string,
  overrideBaseUrl?: string,
): Promise<LocalSyncResult> {
  const cleanPin = pin.trim();
  if (cleanPin.length < 4 || cleanPin.length > 64) {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: 'Password / PIN must be 4 to 64 characters.',
    };
  }

  const res = await fetch(await resolveApiUrl('/setup-pin', overrideBaseUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: cleanPin }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || typeof data.token !== 'string') {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: typeof data.error === 'string' ? data.error : 'Could not set Shop Sync PIN.',
    };
  }

  memorySessionToken = data.token;
  memoryTokenExpiresAt =
    typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 24 * 60 * 60 * 1000;
  notifyListeners();
  return syncNowWithLocalServer(overrideBaseUrl);
}

export async function loginShopSyncPin(
  pin: string,
  overrideBaseUrl?: string,
): Promise<LocalSyncResult> {
  return loginShopSyncAccount('', pin, overrideBaseUrl);
}

/**
 * Two-way merge sync with the local hard-disk server over Shop Wi-Fi / LAN:
 * 1. Sends local IndexedDB snapshot to server (/push).
 * 2. Server safely merges with local disk database (NEVER deletes bills) and writes atomically.
 * 3. Merges combined server database back into local IndexedDB.
 */
export async function syncNowWithLocalServer(
  overrideBaseUrl?: string,
): Promise<LocalSyncResult> {
  if (!isLocalSyncConnected() || !memorySessionToken) {
    return {
      ok: false,
      billsRestored: 0,
      itemsRestored: 0,
      billsPreserved: 0,
      error: 'Not connected. Unlock with Shop Sync PIN first.',
    };
  }

  if (syncInFlight) {
    return syncInFlight;
  }

  const run = (async (): Promise<LocalSyncResult> => {
    try {
      const localJson = await exportBackupJson();
      const res = await fetch(await resolveApiUrl('/push', overrideBaseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memorySessionToken}`,
        },
        body: localJson,
      });

      if (res.status === 401) {
        logoutLocalSync();
        return {
          ok: false,
          billsRestored: 0,
          itemsRestored: 0,
          billsPreserved: 0,
          authExpired: true,
          error: 'Sync session expired. Please enter your Shop Sync PIN again.',
        };
      }

      const data = await parseJsonSafe(res);
      if (!res.ok || !data.data) {
        return {
          ok: false,
          billsRestored: 0,
          itemsRestored: 0,
          billsPreserved: 0,
          error: typeof data.error === 'string' ? data.error : 'Local disk sync failed.',
        };
      }

      const mergedRes = await restoreBackupJson(JSON.stringify(data.data), 'merge');
      lastSyncedAt = new Date().toISOString();
      notifyListeners();

      return {
        ok: true,
        billsRestored: mergedRes.billsRestored,
        itemsRestored: mergedRes.itemsRestored,
        billsPreserved: mergedRes.billsPreserved,
        hasChanges: mergedRes.hasChanges,
        stats: data.stats as LocalSyncStats | undefined,
        syncedAt: lastSyncedAt,
      };
    } catch (err) {
      return {
        ok: false,
        billsRestored: 0,
        itemsRestored: 0,
        billsPreserved: 0,
        error:
          err instanceof Error
            ? err.message
            : 'Could not reach the local shop server on Wi-Fi.',
      };
    } finally {
      syncInFlight = null;
    }
  })();

  syncInFlight = run;
  return run;
}

/**
 * Debounced background push to the shop PC hard disk whenever data changes while connected.
 */
export function scheduleLocalServerSync(_reason?: string): void {
  if (!isLocalSyncConnected()) return;
  if (scheduledTimer !== null) {
    window.clearTimeout(scheduledTimer);
  }
  scheduledTimer = window.setTimeout(() => {
    scheduledTimer = null;
    void syncNowWithLocalServer();
  }, 1200);
}
