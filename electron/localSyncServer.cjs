'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_DAILY_BACKUPS = 30;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 10;
const MAX_BODY_BYTES = 16 * 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getLanUrls(port) {
  const urls = [];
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

function isLoopbackAddress(remoteAddress) {
  if (!remoteAddress) return false;
  return (
    remoteAddress === '127.0.0.1' ||
    remoteAddress === '::1' ||
    remoteAddress === '::ffff:127.0.0.1'
  );
}

function isAllowedCorsOrigin(origin, remoteAddress) {
  if (!origin) return false;
  if (origin === 'null' && isLoopbackAddress(remoteAddress)) {
    return true;
  }
  if (origin === 'capacitor://localhost' || origin === 'ionic://localhost') {
    return true;
  }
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

function isDefaultUnconfiguredSettings(settings) {
  if (!settings) return true;
  const name = (settings.shopNameEn || '').trim().toUpperCase();
  const phone = (settings.phone || '').trim();
  const pan = (settings.panVatNumber || '').trim();
  return (name === '' || name === 'MY KIRANA STORE') && !phone && !pan;
}

function mergeShopPayloads(existing, incoming) {
  if (!existing) {
    return {
      ...incoming,
      exportedAt: new Date().toISOString(),
    };
  }

  const billById = new Map();
  const seenBillNumbers = new Set();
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

  const itemById = new Map();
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

  const customerById = new Map();
  for (const cust of existing.customers ?? []) {
    if (cust && typeof cust.id === 'string') {
      customerById.set(cust.id, cust);
    }
  }
  for (const cust of incoming.customers ?? []) {
    if (!cust || typeof cust.id !== 'string') continue;
    const prev = customerById.get(cust.id);
    if (!prev || (cust.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
      customerById.set(cust.id, cust);
    }
  }
  const mergedCustomers = Array.from(customerById.values());

  const paymentById = new Map();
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

  let maxSequence = Math.max(
    existing.lastBillSequence || 0,
    incoming.lastBillSequence || 0,
  );
  for (const b of mergedBills) {
    if (typeof b.billSequence === 'number' && Number.isFinite(b.billSequence)) {
      maxSequence = Math.max(maxSequence, b.billSequence);
    }
  }

  let mergedSettings;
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

function validateIncomingPayload(raw) {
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
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    settings: raw.settings,
    items: raw.items,
    bills: raw.bills,
    customers: Array.isArray(raw.customers) ? raw.customers : [],
    customerPayments: Array.isArray(raw.customerPayments) ? raw.customerPayments : [],
    lastBillSequence: Math.floor(raw.lastBillSequence),
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function createDesktopSyncHttpHandler(options = {}) {
  const baseDir = path.resolve(options.dataDir);
  const staticDir = options.staticDir ? path.resolve(options.staticDir) : null;
  const getPort = typeof options.getPort === 'function' ? options.getPort : () => 3000;
  const signingKey = crypto.randomBytes(32);
  const loginAttempts = new Map();
  const pairingCodes = new Map();
  const PAIR_TTL_MS = 5 * 60 * 1000;

  function resolveSafe(relativePath) {
    const resolved = path.resolve(baseDir, relativePath);
    if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
      throw new Error('Unsafe file path rejected.');
    }
    return resolved;
  }

  const dbFilePath = resolveSafe('kirana-shop-db.json');
  const authFilePath = resolveSafe('sync-auth.json');
  const backupsDirPath = resolveSafe('backups');

  function ensureDirs() {
    fs.mkdirSync(baseDir, { recursive: true });
    fs.mkdirSync(backupsDirPath, { recursive: true });
  }

  function atomicWriteJson(targetPath, data) {
    ensureDirs();
    const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.renameSync(tmpPath, targetPath);
    } catch (err) {
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY')) {
        fs.copyFileSync(tmpPath, targetPath);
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

  function normalizeUsername(raw) {
    if (typeof raw !== 'string') return '';
    return raw.trim().toLowerCase();
  }

  function isValidUsername(raw) {
    const cleaned = typeof raw === 'string' ? raw.trim() : '';
    return cleaned.length >= 2 && cleaned.length <= 40;
  }

  function sha256Equal(a, b) {
    const ha = crypto.createHash('sha256').update(String(a), 'utf8').digest();
    const hb = crypto.createHash('sha256').update(String(b), 'utf8').digest();
    return crypto.timingSafeEqual(ha, hb);
  }

  function readStoredAuth() {
    try {
      if (!fs.existsSync(authFilePath)) return null;
      const raw = JSON.parse(fs.readFileSync(authFilePath, 'utf8'));
      if (
        isRecord(raw) &&
        typeof raw.salt === 'string' &&
        typeof raw.hash === 'string' &&
        raw.salt.length > 0 &&
        raw.hash.length > 0
      ) {
        return {
          username: typeof raw.username === 'string' && raw.username.trim()
            ? raw.username.trim().toLowerCase()
            : '',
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

  function isAuthConfigured() {
    return readStoredAuth() !== null;
  }

  function isUsernameRequired() {
    const auth = readStoredAuth();
    return Boolean(auth && auth.username);
  }

  function verifyCredentials(candidateUsername, candidatePassword) {
    const auth = readStoredAuth();
    if (!auth) return false;
    const derived = crypto.scryptSync(candidatePassword, auth.salt, 64);
    const storedBuf = Buffer.from(auth.hash, 'hex');
    const passOk =
      derived.length === storedBuf.length && crypto.timingSafeEqual(derived, storedBuf);
    if (!auth.username) {
      return passOk;
    }
    const userOk = sha256Equal(normalizeUsername(candidateUsername), auth.username);
    return userOk && passOk;
  }

  function issueToken() {
    const now = Date.now();
    const expiresAt = now + TOKEN_TTL_MS;
    const payload = Buffer.from(
      JSON.stringify({ iat: now, exp: expiresAt, nonce: crypto.randomBytes(8).toString('hex') }),
      'utf8',
    ).toString('base64url');
    const sig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
    return { token: `${payload}.${sig}`, expiresAt };
  }

  function verifyToken(token) {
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
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      return isRecord(decoded) && typeof decoded.exp === 'number' && decoded.exp > Date.now();
    } catch {
      return false;
    }
  }

  function readDiskPayload() {
    try {
      if (!fs.existsSync(dbFilePath)) return null;
      const raw = JSON.parse(fs.readFileSync(dbFilePath, 'utf8'));
      return validateIncomingPayload(raw);
    } catch {
      return null;
    }
  }

  function getStats(payload) {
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

  function writeDailyRollingBackup(payload) {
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
          fs.unlinkSync(resolveSafe(path.join('backups', oldFile)));
        }
      }
    } catch {
      // ignore rolling backup error
    }
  }

  function checkRateLimit(ipKey) {
    const now = Date.now();
    const record = loginAttempts.get(ipKey);
    if (!record || record.resetAt <= now) return true;
    return record.count < MAX_LOGIN_ATTEMPTS;
  }

  function recordFailedAttempt(ipKey) {
    const now = Date.now();
    const record = loginAttempts.get(ipKey);
    if (!record || record.resetAt <= now) {
      loginAttempts.set(ipKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    } else {
      record.count += 1;
    }
  }

  function clearFailedAttempts(ipKey) {
    loginAttempts.delete(ipKey);
  }

  function requireAuth(req, res) {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (verifyToken(token)) {
        return true;
      }
      sendJson(res, 401, { error: 'Session expired or invalid. Scan QR code or sign in again.' });
      return false;
    }
    if (!isAuthConfigured()) {
      sendJson(res, 401, { error: 'Connect by scanning the QR code on the Shop PC or set Username & Password first.' });
      return false;
    }
    sendJson(res, 401, { error: 'Missing authorization token.' });
    return false;
  }

  const handler = async (req, res) => {
    const rawUrl = req.url || '/';
    const urlPath = rawUrl.split('?')[0] || '/';

    if (urlPath.startsWith('/api/local-sync')) {
      const origin = req.headers.origin;
      if (origin && isAllowedCorsOrigin(origin, req.socket.remoteAddress)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }

      const route = urlPath.slice('/api/local-sync'.length) || '/';

      if (req.method === 'GET' && route === '/info') {
        const port = getPort();
        const existing = readDiskPayload();
        const configured = isAuthConfigured();
        const usernameRequired = isUsernameRequired();
        sendJson(res, 200, {
          available: true,
          mode: 'desktop-embedded-lan',
          pinConfigured: configured,
          authConfigured: configured,
          usernameRequired,
          legacyPinOnly: configured && !usernameRequired,
          envPinActive: false,
          dbExists: existing !== null,
          port,
          lanUrls: getLanUrls(port),
          stats: getStats(existing),
        });
        return;
      }

      if (req.method === 'POST' && (route === '/setup-pin' || route === '/setup-account')) {
        if (isAuthConfigured()) {
          sendJson(res, 409, {
            error: 'Shop Sync login is already configured. Please sign in with your existing Username & Password.',
          });
          return;
        }
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request.' });
          return;
        }
        const rawUser = isRecord(body) && typeof body.username === 'string' ? body.username : '';
        const hasUserField = Boolean(rawUser.trim());
        if (hasUserField && !isValidUsername(rawUser)) {
          sendJson(res, 400, { error: 'Username must be between 2 and 40 characters.' });
          return;
        }
        const password =
          isRecord(body) && typeof body.password === 'string'
            ? body.password.trim()
            : isRecord(body) && typeof body.pin === 'string'
              ? body.pin.trim()
              : '';
        if (password.length < 4 || password.length > 64) {
          sendJson(res, 400, { error: 'Password must be between 4 and 64 characters.' });
          return;
        }
        try {
          ensureDirs();
          const salt = crypto.randomBytes(16).toString('hex');
          const hash = crypto.scryptSync(password, salt, 64).toString('hex');
          const normalizedUser = hasUserField ? normalizeUsername(rawUser) : '';
          const record = {
            ...(normalizedUser ? { username: normalizedUser } : {}),
            salt,
            hash,
            createdAt: new Date().toISOString(),
          };
          fs.writeFileSync(
            authFilePath,
            JSON.stringify(record, null, 2),
            { encoding: 'utf8', flag: 'wx', mode: 0o600 },
          );
          const session = issueToken();
          sendJson(res, 201, {
            ok: true,
            token: session.token,
            expiresAt: session.expiresAt,
            usernameRequired: Boolean(normalizedUser),
          });
        } catch (err) {
          if (err && err.code === 'EEXIST') {
            sendJson(res, 409, { error: 'Shop Sync login was already configured.' });
            return;
          }
          sendJson(res, 500, { error: 'Could not save Shop Sync credentials.' });
        }
        return;
      }

      if (req.method === 'POST' && route === '/upgrade-credentials') {
        if (!requireAuth(req, res)) return;
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request.' });
          return;
        }
        const rawUser = isRecord(body) && typeof body.username === 'string' ? body.username : '';
        if (!isValidUsername(rawUser)) {
          sendJson(res, 400, { error: 'Username must be between 2 and 40 characters.' });
          return;
        }
        const password =
          isRecord(body) && typeof body.password === 'string' ? body.password.trim() : '';
        if (password.length < 4 || password.length > 64) {
          sendJson(res, 400, { error: 'Password must be between 4 and 64 characters.' });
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
          sendJson(res, 200, {
            ok: true,
            token: session.token,
            expiresAt: session.expiresAt,
            usernameRequired: true,
          });
        } catch {
          sendJson(res, 500, { error: 'Could not update Shop Sync login credentials.' });
        }
        return;
      }

      if (req.method === 'POST' && route === '/login') {
        const ipKey = req.socket.remoteAddress || 'local';
        if (!checkRateLimit(ipKey)) {
          sendJson(res, 429, {
            error: 'Too many incorrect login attempts. Wait 5 minutes and try again.',
          });
          return;
        }
        if (!isAuthConfigured()) {
          sendJson(res, 400, { error: 'No Shop Sync login configured yet. Set Username & Password first.' });
          return;
        }
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request.' });
          return;
        }
        const username = isRecord(body) && typeof body.username === 'string' ? body.username : '';
        const password =
          isRecord(body) && typeof body.password === 'string'
            ? body.password.trim()
            : isRecord(body) && typeof body.pin === 'string'
              ? body.pin.trim()
              : '';
        if (!password || !verifyCredentials(username, password)) {
          recordFailedAttempt(ipKey);
          sendJson(res, 401, {
            error: isUsernameRequired()
              ? 'Incorrect username or password.'
              : 'Incorrect Shop Sync password / PIN.',
          });
          return;
        }
        clearFailedAttempts(ipKey);
        const session = issueToken();
        sendJson(res, 200, {
          ok: true,
          token: session.token,
          expiresAt: session.expiresAt,
        });
        return;
      }

      if (req.method === 'POST' && route === '/pair/create') {
        const isLocal = isLoopbackAddress(req.socket.remoteAddress);
        const authHeader = req.headers.authorization || '';
        const hasValidToken =
          authHeader.startsWith('Bearer ') && verifyToken(authHeader.slice(7).trim());
        if (!isLocal && !hasValidToken) {
          sendJson(res, 401, { error: 'Open this QR generator on the Shop PC or sign in first.' });
          return;
        }
        // Clean expired codes
        const now = Date.now();
        for (const [k, v] of pairingCodes.entries()) {
          if (v.expiresAt <= now || v.used) pairingCodes.delete(k);
        }
        const code = crypto.randomBytes(16).toString('hex');
        const expiresAt = now + PAIR_TTL_MS;
        pairingCodes.set(code, { createdAt: now, expiresAt, used: false });
        const port = getPort();
        const lanUrls = getLanUrls(port);
        const preferredBase = lanUrls[0] || `http://127.0.0.1:${port}`;
        sendJson(res, 200, {
          ok: true,
          code,
          expiresAt,
          lanUrls,
          pairUrl: `${preferredBase}/?kirana_pair=${code}`,
        });
        return;
      }

      if (req.method === 'POST' && route === '/pair/exchange') {
        const ipKey = req.socket.remoteAddress || 'local';
        if (!checkRateLimit(ipKey)) {
          sendJson(res, 429, { error: 'Too many pairing attempts. Wait 5 minutes and try again.' });
          return;
        }
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request.' });
          return;
        }
        const code = isRecord(body) && typeof body.code === 'string' ? body.code.trim() : '';
        const entry = code ? pairingCodes.get(code) : null;
        if (!entry || entry.used || entry.expiresAt <= Date.now()) {
          recordFailedAttempt(ipKey);
          sendJson(res, 401, {
            error: 'QR pairing code is invalid or expired. Generate a new QR code on the Shop PC.',
          });
          return;
        }
        entry.used = true;
        pairingCodes.delete(code);
        clearFailedAttempts(ipKey);
        const session = issueToken();
        const existing = readDiskPayload();
        sendJson(res, 200, {
          ok: true,
          token: session.token,
          expiresAt: session.expiresAt,
          stats: getStats(existing),
        });
        return;
      }

      if (req.method === 'GET' && route === '/pull') {
        if (!requireAuth(req, res)) return;
        const existing = readDiskPayload();
        sendJson(res, 200, {
          ok: true,
          data: existing,
          stats: getStats(existing),
        });
        return;
      }

      if (req.method === 'POST' && route === '/push') {
        if (!requireAuth(req, res)) return;
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request.' });
          return;
        }
        const incoming = validateIncomingPayload(body);
        if (!incoming) {
          sendJson(res, 400, { error: 'Invalid shop backup payload.' });
          return;
        }
        try {
          const existing = readDiskPayload();
          const merged = mergeShopPayloads(existing, incoming);
          atomicWriteJson(dbFilePath, merged);
          writeDailyRollingBackup(merged);
          sendJson(res, 200, {
            ok: true,
            data: merged,
            stats: getStats(merged),
          });
        } catch {
          sendJson(res, 500, { error: 'Failed to save shop database to local disk.' });
        }
        return;
      }

      sendJson(res, 404, { error: 'Local sync route not found.' });
      return;
    }

    // Serve built web app over Shop Wi-Fi so mobile phones can open http://<PC-IP>:<port> directly
    if (staticDir && req.method === 'GET') {
      const cleanRel = decodeURIComponent(urlPath.replace(/^\/+/, ''));
      const candidate = cleanRel ? path.resolve(staticDir, cleanRel) : path.join(staticDir, 'index.html');
      const isInside = candidate === staticDir || candidate.startsWith(staticDir + path.sep);
      let fileToServe = null;
      if (isInside && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        fileToServe = candidate;
      } else {
        const fallbackIndex = path.join(staticDir, 'index.html');
        if (fs.existsSync(fallbackIndex)) {
          fileToServe = fallbackIndex;
        }
      }
      if (fileToServe) {
        const ext = path.extname(fileToServe).toLowerCase();
        res.statusCode = 200;
        res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
        fs.createReadStream(fileToServe).pipe(res);
        return;
      }
    }

    res.statusCode = 404;
    res.end('Not found');
  };

  handler.readCurrentShopData = () => {
    const existing = readDiskPayload();
    return {
      ok: true,
      data: existing,
      stats: getStats(existing),
    };
  };

  handler.mergeHostBackupPayload = (rawInput) => {
    try {
      const parsed =
        typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
      const incoming = validateIncomingPayload(parsed);
      if (!incoming) {
        return { ok: false, error: 'Invalid shop backup payload.' };
      }
      const existing = readDiskPayload();
      const merged = mergeShopPayloads(existing, incoming);
      atomicWriteJson(dbFilePath, merged);
      writeDailyRollingBackup(merged);
      return {
        ok: true,
        data: merged,
        stats: getStats(merged),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Host disk sync failed.',
      };
    }
  };

  return handler;
}

async function startEmbeddedLocalSyncServer({ dataDir, staticDir, preferredPort = 3000 }) {
  let boundPort = preferredPort;
  const handler = createDesktopSyncHttpHandler({
    dataDir,
    staticDir,
    getPort: () => boundPort,
  });

  const server = http.createServer(handler);
  const startPort = preferredPort === 0 ? 0 : preferredPort;
  const maxAttempts = startPort === 0 ? 1 : 10;

  let lastErr = null;
  for (let i = 0; i < maxAttempts; i += 1) {
    const candidatePort = startPort === 0 ? 0 : startPort + i;
    try {
      await new Promise((resolve, reject) => {
        const onError = (err) => {
          server.removeListener('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.removeListener('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(candidatePort, '0.0.0.0');
      });
      const addr = server.address();
      boundPort = typeof addr === 'object' && addr ? addr.port : candidatePort;
      return {
        port: boundPort,
        localUrl: `http://127.0.0.1:${boundPort}`,
        lanUrls: getLanUrls(boundPort),
        mergeHostBackupPayload: handler.mergeHostBackupPayload,
        readCurrentShopData: handler.readCurrentShopData,
        close: () =>
          new Promise((resolve) => {
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              resolve();
            };
            const guardTimer = setTimeout(finish, 800);
            if (typeof guardTimer.unref === 'function') {
              guardTimer.unref();
            }
            try {
              if (typeof server.closeIdleConnections === 'function') {
                server.closeIdleConnections();
              }
              if (typeof server.closeAllConnections === 'function') {
                server.closeAllConnections();
              }
              server.close(() => {
                clearTimeout(guardTimer);
                finish();
              });
            } catch {
              clearTimeout(guardTimer);
              finish();
            }
          }),
      };
    } catch (err) {
      lastErr = err;
      if (err && err.code !== 'EADDRINUSE') {
        throw err;
      }
    }
  }

  throw lastErr || new Error('Could not bind local sync server port.');
}

module.exports = {
  createDesktopSyncHttpHandler,
  getLanUrls,
  mergeShopPayloads,
  startEmbeddedLocalSyncServer,
};
