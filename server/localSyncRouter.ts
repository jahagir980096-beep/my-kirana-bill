import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';

export interface SyncShopSettings {
  shopNameEn?: string;
  address?: string;
  addressNe?: string;
  phone?: string;
  panVatNumber?: string;
  updatedAt?: number;
}

export interface SyncItem {
  id: string;
  updatedAt?: number;
}

export interface SyncBill {
  id: string;
  billNumber: string;
  billSequence: number;
  createdAt: number;
  updatedAt?: number;
}

export interface SyncCustomer {
  id: string;
  updatedAt?: number;
}

export interface SyncCustomerPayment {
  id: string;
  createdAt: number;
}

export interface SyncBackupPayload {
  app: 'MY_KIRANA_BILL';
  version: number;
  exportedAt: string;
  settings: SyncShopSettings;
  items: SyncItem[];
  bills: SyncBill[];
  customers?: SyncCustomer[];
  customerPayments?: SyncCustomerPayment[];
  lastBillSequence: number;
}

export interface LocalSyncOptions {
  dataDir?: string;
  envPin?: string;
  envUsername?: string;
  sessionSecret?: string;
  port?: number;
}

interface StoredAuthRecord {
  username?: string;
  salt: string;
  hash: string;
  createdAt: string;
}

interface SyncStats {
  billsCount: number;
  itemsCount: number;
  customersCount: number;
  paymentsCount: number;
  updatedAt: string | null;
}

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_DAILY_BACKUPS = 30;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrivateLanOrigin(origin: string): boolean {
  if (origin === 'capacitor://localhost' || origin === 'ionic://localhost') return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const m172 = /^172\.(\d{1,2})\.\d{1,3}\.\d{1,3}$/.exec(host);
    if (m172) {
      const octet = Number(m172[1]);
      if (octet >= 16 && octet <= 31) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getLanUrls(port: number): string[] {
  const urls: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const addr of entries) {
      if (
        addr.family === 'IPv4' &&
        !addr.internal &&
        addr.address &&
        !addr.address.startsWith('169.254.')
      ) {
        urls.push(`http://${addr.address}:${port}`);
      }
    }
  }
  return Array.from(new Set(urls));
}

function isDefaultUnconfiguredSettings(settings: SyncShopSettings | undefined): boolean {
  if (!settings) return true;
  const name = (settings.shopNameEn || '').trim().toUpperCase();
  const phone = (settings.phone || '').trim();
  const pan = (settings.panVatNumber || '').trim();
  return (name === '' || name === 'MY KIRANA STORE') && !phone && !pan;
}

/**
 * Safely merges an incoming SyncBackupPayload with an existing disk SyncBackupPayload.
 * NEVER deletes existing bills, customers, items, or payments.
 */
export function mergeShopPayloads(
  existing: SyncBackupPayload | null,
  incoming: SyncBackupPayload,
): SyncBackupPayload {
  if (!existing) {
    return {
      ...incoming,
      exportedAt: new Date().toISOString(),
    };
  }

  // 1. Merge Bills — strictly union by id AND billNumber; keep newer edited version by updatedAt
  const billById = new Map<string, SyncBill>();
  const seenBillNumbers = new Set<string>();
  for (const bill of existing.bills) {
    if (!bill || typeof bill.id !== 'string') continue;
    billById.set(bill.id, bill);
    if (bill.billNumber) seenBillNumbers.add(bill.billNumber);
  }
  for (const bill of incoming.bills) {
    if (!bill || typeof bill.id !== 'string') continue;
    const prev = billById.get(bill.id);
    if (prev) {
      if ((bill.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
        billById.set(bill.id, bill);
      }
      continue;
    }
    if (!seenBillNumbers.has(bill.billNumber)) {
      billById.set(bill.id, bill);
      if (bill.billNumber) seenBillNumbers.add(bill.billNumber);
    }
  }
  const mergedBills = Array.from(billById.values()).sort((a, b) => b.createdAt - a.createdAt);

  // 2. Merge Items — union by id, preferring newer updatedAt
  const itemById = new Map<string, SyncItem>();
  for (const item of existing.items) {
    if (item && typeof item.id === 'string') {
      itemById.set(item.id, item);
    }
  }
  for (const item of incoming.items) {
    if (!item || typeof item.id !== 'string') continue;
    const prev = itemById.get(item.id);
    if (!prev || (item.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
      itemById.set(item.id, item);
    }
  }
  const mergedItems = Array.from(itemById.values());

  // 3. Merge Customers — union by id, preferring newer updatedAt
  const customerById = new Map<string, SyncCustomer>();
  for (const cust of existing.customers ?? []) {
    if (cust && typeof cust.id === 'string') {
      customerById.set(cust.id, cust);
    }
  }
  for (const cust of incoming.customers ?? []) {
    if (!cust || typeof cust.id === 'string') {
      if (!cust || typeof cust.id !== 'string') continue;
      const prev = customerById.get(cust.id);
      if (!prev || (cust.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
        customerById.set(cust.id, cust);
      }
    }
  }
  const mergedCustomers = Array.from(customerById.values());

  // 4. Merge Customer Payments — union by id (never delete payment history)
  const paymentById = new Map<string, SyncCustomerPayment>();
  for (const pay of existing.customerPayments ?? []) {
    if (pay && typeof pay.id === 'string') {
      paymentById.set(pay.id, pay);
    }
  }
  for (const pay of incoming.customerPayments ?? []) {
    if (pay && typeof pay.id === 'string' && !paymentById.has(pay.id)) {
      paymentById.set(pay.id, pay);
    }
  }
  const mergedPayments = Array.from(paymentById.values()).sort(
    (a, b) => b.createdAt - a.createdAt,
  );

  // 5. Sequence counter never regresses
  let maxSequence = Math.max(
    existing.lastBillSequence || 0,
    incoming.lastBillSequence || 0,
  );
  for (const b of mergedBills) {
    if (typeof b.billSequence === 'number' && Number.isFinite(b.billSequence)) {
      maxSequence = Math.max(maxSequence, b.billSequence);
    }
  }

  // 6. Preserve customized shop settings and strictly keep the newer updatedAt version
  let mergedSettings: SyncShopSettings;
  if (
    isDefaultUnconfiguredSettings(incoming.settings) &&
    !isDefaultUnconfiguredSettings(existing.settings)
  ) {
    mergedSettings = existing.settings;
  } else if (
    isDefaultUnconfiguredSettings(existing.settings) &&
    !isDefaultUnconfiguredSettings(incoming.settings)
  ) {
    mergedSettings = incoming.settings;
  } else {
    const existingUpdatedAt =
      typeof existing.settings?.updatedAt === 'number' &&
      Number.isFinite(existing.settings.updatedAt)
        ? existing.settings.updatedAt
        : 0;
    const incomingUpdatedAt =
      typeof incoming.settings?.updatedAt === 'number' &&
      Number.isFinite(incoming.settings.updatedAt)
        ? incoming.settings.updatedAt
        : 0;
    mergedSettings =
      incomingUpdatedAt >= existingUpdatedAt ? incoming.settings : existing.settings;
  }

  return {
    app: 'MY_KIRANA_BILL',
    version: Math.max(existing.version || 2, incoming.version || 2),
    exportedAt: new Date().toISOString(),
    settings: mergedSettings,
    items: mergedItems,
    bills: mergedBills,
    customers: mergedCustomers,
    customerPayments: mergedPayments,
    lastBillSequence: maxSequence,
  };
}

function validateIncomingPayload(raw: unknown): SyncBackupPayload | null {
  if (!isRecord(raw)) return null;
  if (raw.app !== 'MY_KIRANA_BILL') return null;
  if (!Array.isArray(raw.items) || !Array.isArray(raw.bills)) return null;
  if (!isRecord(raw.settings)) return null;
  if (
    typeof raw.lastBillSequence !== 'number' ||
    !Number.isFinite(raw.lastBillSequence) ||
    raw.lastBillSequence < 0
  ) {
    return null;
  }

  return {
    app: 'MY_KIRANA_BILL',
    version: typeof raw.version === 'number' && Number.isFinite(raw.version) ? raw.version : 2,
    exportedAt:
      typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    settings: raw.settings as SyncShopSettings,
    items: raw.items as SyncItem[],
    bills: raw.bills as SyncBill[],
    customers: Array.isArray(raw.customers) ? (raw.customers as SyncCustomer[]) : [],
    customerPayments: Array.isArray(raw.customerPayments)
      ? (raw.customerPayments as SyncCustomerPayment[])
      : [],
    lastBillSequence: Math.floor(raw.lastBillSequence),
  };
}

export function createLocalSyncRouter(options: LocalSyncOptions = {}): Router {
  const router = express.Router();
  const baseDir = path.resolve(options.dataDir ?? path.join(process.cwd(), 'shop-data'));
  const port = options.port ?? Number(process.env.PORT || 3000);

  const signingKey =
    options.sessionSecret && options.sessionSecret.length >= 32
      ? Buffer.from(options.sessionSecret, 'utf8')
      : process.env.SYNC_SESSION_SECRET && process.env.SYNC_SESSION_SECRET.length >= 32
        ? Buffer.from(process.env.SYNC_SESSION_SECRET, 'utf8')
        : crypto.randomBytes(32);

  const loginAttempts = new Map<string, { count: number; resetAt: number }>();

  function resolveSafe(relativePath: string): string {
    const resolved = path.resolve(baseDir, relativePath);
    if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
      throw new Error('Unsafe file path rejected.');
    }
    return resolved;
  }

  const dbFilePath = resolveSafe('kirana-shop-db.json');
  const authFilePath = resolveSafe('sync-auth.json');
  const backupsDirPath = resolveSafe('backups');

  function ensureDirs(): void {
    fs.mkdirSync(baseDir, { recursive: true });
    fs.mkdirSync(backupsDirPath, { recursive: true });
  }

  function atomicWriteJson(targetPath: string, data: unknown): void {
    ensureDirs();
    const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  }

  function getEnvPin(): string {
    const pin = options.envPin ?? process.env.SHOP_SYNC_PIN ?? '';
    return pin.trim();
  }

  function getEnvUsername(): string {
    const user = options.envUsername ?? process.env.SHOP_SYNC_USERNAME ?? '';
    return user.trim().toLowerCase();
  }

  function normalizeUsername(raw: unknown): string {
    return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  }

  function isValidUsername(raw: unknown): boolean {
    const cleaned = typeof raw === 'string' ? raw.trim() : '';
    return cleaned.length >= 2 && cleaned.length <= 40;
  }

  function sha256Equal(a: string, b: string): boolean {
    const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
    const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
    return crypto.timingSafeEqual(ha, hb);
  }

  function readStoredAuth(): StoredAuthRecord | null {
    try {
      if (!fs.existsSync(authFilePath)) return null;
      const raw = JSON.parse(fs.readFileSync(authFilePath, 'utf8')) as unknown;
      if (
        isRecord(raw) &&
        typeof raw.salt === 'string' &&
        typeof raw.hash === 'string' &&
        raw.salt.length > 0 &&
        raw.hash.length > 0
      ) {
        return {
          username:
            typeof raw.username === 'string' && raw.username.trim()
              ? raw.username.trim().toLowerCase()
              : undefined,
          salt: raw.salt,
          hash: raw.hash,
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  function isPinConfigured(): boolean {
    return getEnvPin().length > 0 || readStoredAuth() !== null;
  }

  function isUsernameRequired(): boolean {
    if (getEnvPin().length > 0) {
      return getEnvUsername().length > 0;
    }
    const auth = readStoredAuth();
    return Boolean(auth?.username);
  }

  function verifyCredentials(candidateUsername: string, candidatePassword: string): boolean {
    const envPin = getEnvPin();
    if (envPin.length > 0) {
      const passOk = sha256Equal(candidatePassword, envPin);
      const envUser = getEnvUsername();
      if (!envUser) return passOk;
      return sha256Equal(normalizeUsername(candidateUsername), envUser) && passOk;
    }

    const auth = readStoredAuth();
    if (!auth) return false;
    const derived = crypto.scryptSync(candidatePassword, auth.salt, 64);
    const storedBuf = Buffer.from(auth.hash, 'hex');
    const passOk =
      derived.length === storedBuf.length && crypto.timingSafeEqual(derived, storedBuf);
    if (!auth.username) return passOk;
    return sha256Equal(normalizeUsername(candidateUsername), auth.username) && passOk;
  }

  function issueToken(): { token: string; expiresAt: number } {
    const now = Date.now();
    const expiresAt = now + TOKEN_TTL_MS;
    const payload = Buffer.from(
      JSON.stringify({ iat: now, exp: expiresAt, nonce: crypto.randomBytes(8).toString('hex') }),
      'utf8',
    ).toString('base64url');
    const sig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
    return { token: `${payload}.${sig}`, expiresAt };
  }

  function verifyToken(token: string): boolean {
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const [payload, sig] = parts;
    if (!payload || !sig) return false;
    const expectedSig = crypto
      .createHmac('sha256', signingKey)
      .update(payload)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length) return false;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

    try {
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown;
      if (!isRecord(decoded) || typeof decoded.exp !== 'number') return false;
      return decoded.exp > Date.now();
    } catch {
      return false;
    }
  }

  function readDiskPayload(): SyncBackupPayload | null {
    try {
      if (!fs.existsSync(dbFilePath)) return null;
      const raw = JSON.parse(fs.readFileSync(dbFilePath, 'utf8')) as unknown;
      return validateIncomingPayload(raw);
    } catch {
      return null;
    }
  }

  function getStats(payload: SyncBackupPayload | null): SyncStats {
    if (!payload) {
      return {
        billsCount: 0,
        itemsCount: 0,
        customersCount: 0,
        paymentsCount: 0,
        updatedAt: null,
      };
    }
    return {
      billsCount: payload.bills.length,
      itemsCount: payload.items.length,
      customersCount: payload.customers?.length ?? 0,
      paymentsCount: payload.customerPayments?.length ?? 0,
      updatedAt: payload.exportedAt || null,
    };
  }

  function writeDailyRollingBackup(payload: SyncBackupPayload): void {
    try {
      ensureDirs();
      const dateStr = new Date().toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
      const dailyPath = resolveSafe(path.join('backups', `kirana-${dateStr}.json`));
      atomicWriteJson(dailyPath, payload);

      const files = fs
        .readdirSync(backupsDirPath)
        .filter((f) => /^kirana-\d{4}-\d{2}-\d{2}\.json$/.test(f))
        .sort();
      if (files.length > MAX_DAILY_BACKUPS) {
        const toDelete = files.slice(0, files.length - MAX_DAILY_BACKUPS);
        for (const oldFile of toDelete) {
          const oldPath = resolveSafe(path.join('backups', oldFile));
          fs.unlinkSync(oldPath);
        }
      }
    } catch {
      // Never fail main sync if secondary rolling backup hits a transient IO error
    }
  }

  function checkRateLimit(ipKey: string): boolean {
    const now = Date.now();
    const record = loginAttempts.get(ipKey);
    if (!record || record.resetAt <= now) {
      return true;
    }
    return record.count < MAX_LOGIN_ATTEMPTS;
  }

  function recordFailedAttempt(ipKey: string): void {
    const now = Date.now();
    const record = loginAttempts.get(ipKey);
    if (!record || record.resetAt <= now) {
      loginAttempts.set(ipKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    } else {
      record.count += 1;
    }
  }

  function clearFailedAttempts(ipKey: string): void {
    loginAttempts.delete(ipKey);
  }

  // Private-LAN-only CORS (never wildcard '*' on authenticated APIs)
  router.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin && isPrivateLanOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  router.use(express.json({ limit: '15mb' }));

  function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (verifyToken(token)) {
        next();
        return;
      }
      res.status(401).json({ error: 'Session expired or invalid. Scan QR code or sign in again.' });
      return;
    }
    if (!isPinConfigured()) {
      res.status(401).json({ error: 'Connect by scanning the QR code on the Shop PC or set Username & Password first.' });
      return;
    }
    res.status(401).json({ error: 'Missing authorization token.' });
  }

  // Public status endpoint — exposes ZERO customer/bill PII or credentials
  router.get('/info', (_req: Request, res: Response) => {
    const existing = readDiskPayload();
    const configured = isPinConfigured();
    const usernameRequired = isUsernameRequired();
    res.json({
      available: true,
      mode: 'local-disk-lan',
      pinConfigured: configured,
      authConfigured: configured,
      usernameRequired,
      legacyPinOnly: configured && !usernameRequired && getEnvPin().length === 0,
      envPinActive: getEnvPin().length > 0,
      dbExists: existing !== null,
      port,
      lanUrls: getLanUrls(port),
      stats: getStats(existing),
    });
  });

  // First-run account setup (locks itself permanently once claimed or when env var is set)
  const handleSetupAccount = (req: Request, res: Response): void => {
    if (isPinConfigured()) {
      res.status(409).json({
        error: 'Shop Sync login is already configured. Please sign in with your existing Username & Password.',
      });
      return;
    }

    const rawUser = isRecord(req.body) && typeof req.body.username === 'string' ? req.body.username : '';
    const hasUserField = rawUser.trim().length > 0;
    if (hasUserField && !isValidUsername(rawUser)) {
      res.status(400).json({ error: 'Username must be between 2 and 40 characters.' });
      return;
    }

    const password =
      isRecord(req.body) && typeof req.body.password === 'string'
        ? req.body.password.trim()
        : isRecord(req.body) && typeof req.body.pin === 'string'
          ? req.body.pin.trim()
          : '';
    if (password.length < 4 || password.length > 64) {
      res.status(400).json({ error: 'Password must be between 4 and 64 characters.' });
      return;
    }

    try {
      ensureDirs();
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.scryptSync(password, salt, 64).toString('hex');
      const normalizedUser = hasUserField ? normalizeUsername(rawUser) : '';
      const record: StoredAuthRecord = {
        ...(normalizedUser ? { username: normalizedUser } : {}),
        salt,
        hash,
        createdAt: new Date().toISOString(),
      };
      // Atomic exclusive create prevents concurrent first-run claim races
      fs.writeFileSync(authFilePath, JSON.stringify(record, null, 2), {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      });

      const session = issueToken();
      res.status(201).json({
        ok: true,
        token: session.token,
        expiresAt: session.expiresAt,
        usernameRequired: Boolean(normalizedUser),
      });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EEXIST') {
        res.status(409).json({ error: 'Shop Sync login was already configured.' });
        return;
      }
      res.status(500).json({ error: 'Could not save Shop Sync credentials.' });
    }
  };

  router.post('/setup-pin', handleSetupAccount);
  router.post('/setup-account', handleSetupAccount);

  // Authenticated credential upgrade (e.g., migrating legacy PIN-only shop to Username + Password)
  router.post('/upgrade-credentials', requireAuth, (req: Request, res: Response) => {
    if (getEnvPin().length > 0) {
      res.status(403).json({ error: 'Credentials are managed by server environment variables.' });
      return;
    }
    const rawUser = isRecord(req.body) && typeof req.body.username === 'string' ? req.body.username : '';
    if (!isValidUsername(rawUser)) {
      res.status(400).json({ error: 'Username must be between 2 and 40 characters.' });
      return;
    }
    const password =
      isRecord(req.body) && typeof req.body.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 4 || password.length > 64) {
      res.status(400).json({ error: 'Password must be between 4 and 64 characters.' });
      return;
    }

    try {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.scryptSync(password, salt, 64).toString('hex');
      atomicWriteJson(authFilePath, {
        username: normalizeUsername(rawUser),
        salt,
        hash,
        createdAt: new Date().toISOString(),
      });
      const session = issueToken();
      res.json({
        ok: true,
        token: session.token,
        expiresAt: session.expiresAt,
        usernameRequired: true,
      });
    } catch {
      res.status(500).json({ error: 'Could not update Shop Sync login credentials.' });
    }
  });

  // Unlock local sync with Username & Password (or legacy PIN if not upgraded yet)
  router.post('/login', (req: Request, res: Response) => {
    const ipKey = req.ip || req.socket.remoteAddress || 'local';
    if (!checkRateLimit(ipKey)) {
      res.status(429).json({ error: 'Too many incorrect login attempts. Wait 5 minutes and try again.' });
      return;
    }

    if (!isPinConfigured()) {
      res.status(400).json({ error: 'No Shop Sync login configured yet. Set Username & Password first.' });
      return;
    }

    const username = isRecord(req.body) && typeof req.body.username === 'string' ? req.body.username : '';
    const password =
      isRecord(req.body) && typeof req.body.password === 'string'
        ? req.body.password.trim()
        : isRecord(req.body) && typeof req.body.pin === 'string'
          ? req.body.pin.trim()
          : '';
    if (!password || !verifyCredentials(username, password)) {
      recordFailedAttempt(ipKey);
      res.status(401).json({
        error: isUsernameRequired()
          ? 'Incorrect username or password.'
          : 'Incorrect Shop Sync password / PIN.',
      });
      return;
    }

    clearFailedAttempts(ipKey);
    const session = issueToken();
    res.json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
    });
  });

  // One-time short-lived QR code pairing (5-min expiry, zero password in QR)
  const PAIR_TTL_MS = 5 * 60 * 1000;
  const pairingCodes = new Map<string, { createdAt: number; expiresAt: number; used: boolean }>();

  router.post('/pair/create', (req: Request, res: Response) => {
    const remote = req.socket.remoteAddress || '';
    const isLocal =
      remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    const authHeader = req.headers.authorization || '';
    const hasValidToken =
      authHeader.startsWith('Bearer ') && verifyToken(authHeader.slice(7).trim());
    if (!isLocal && !hasValidToken) {
      res.status(401).json({ error: 'Open this QR generator on the Shop PC or sign in first.' });
      return;
    }
    const now = Date.now();
    for (const [k, v] of pairingCodes.entries()) {
      if (v.expiresAt <= now || v.used) pairingCodes.delete(k);
    }
    const code = crypto.randomBytes(16).toString('hex');
    const expiresAt = now + PAIR_TTL_MS;
    pairingCodes.set(code, { createdAt: now, expiresAt, used: false });
    const lanUrls = getLanUrls(options.port ?? 3000);
    const preferredBase = lanUrls[0] || `http://127.0.0.1:${options.port ?? 3000}`;
    res.json({
      ok: true,
      code,
      expiresAt,
      lanUrls,
      pairUrl: `${preferredBase}/?kirana_pair=${code}`,
    });
  });

  router.post('/pair/exchange', (req: Request, res: Response) => {
    const ipKey = req.ip || req.socket.remoteAddress || 'local';
    if (!checkRateLimit(ipKey)) {
      res.status(429).json({ error: 'Too many pairing attempts. Wait 5 minutes and try again.' });
      return;
    }
    const code = isRecord(req.body) && typeof req.body.code === 'string' ? req.body.code.trim() : '';
    const entry = code ? pairingCodes.get(code) : undefined;
    if (!entry || entry.used || entry.expiresAt <= Date.now()) {
      recordFailedAttempt(ipKey);
      res.status(401).json({
        error: 'QR pairing code is invalid or expired. Generate a new QR code on the Shop PC.',
      });
      return;
    }
    entry.used = true;
    pairingCodes.delete(code);
    clearFailedAttempts(ipKey);
    const session = issueToken();
    const existing = readDiskPayload();
    res.json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      stats: getStats(existing),
    });
  });

  // Pull current merged shop database from local hard disk
  router.get('/pull', requireAuth, (_req: Request, res: Response) => {
    const existing = readDiskPayload();
    res.json({
      ok: true,
      data: existing,
      stats: getStats(existing),
    });
  });

  // Push local IndexedDB snapshot, merge safely on hard disk, and return combined payload
  router.post('/push', requireAuth, (req: Request, res: Response) => {
    const incoming = validateIncomingPayload(req.body);
    if (!incoming) {
      res.status(400).json({ error: 'Invalid shop backup payload.' });
      return;
    }

    try {
      const existing = readDiskPayload();
      const merged = mergeShopPayloads(existing, incoming);
      atomicWriteJson(dbFilePath, merged);
      writeDailyRollingBackup(merged);

      res.json({
        ok: true,
        data: merged,
        stats: getStats(merged),
      });
    } catch {
      res.status(500).json({ error: 'Failed to save shop database to local disk.' });
    }
  });

  return router;
}
