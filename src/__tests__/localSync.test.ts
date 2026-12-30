// @vitest-environment node
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import type { BackupPayload, Bill, ShopSettings } from '../types';
import { createLocalSyncRouter, mergeShopPayloads } from '../../server/localSyncRouter';

function makeSettings(overrides?: Partial<ShopSettings>): ShopSettings {
  return {
    id: 'shop_settings',
    shopNameEn: 'MY KIRANA STORE',
    shopNameNe: 'किराना पसल',
    address: 'Kathmandu, Nepal',
    phone: '',
    panVatNumber: '',
    currency: 'NPR',
    defaultLanguage: 'en',
    printer: {
      paperSize: '58mm',
      connectionType: 'browser',
      autoPrint: false,
    },
    ...overrides,
  };
}

function makeBill(seq: number, overrides?: Partial<Bill>): Bill {
  const num = String(seq).padStart(4, '0');
  return {
    id: `bill-${seq}`,
    billNumber: num,
    billSequence: seq,
    createdAt: 1735300000000 + seq * 1000,
    dateKey: '2026-12-27',
    items: [
      {
        id: `line-${seq}`,
        nameEn: 'Rice',
        nameNe: 'चामल',
        quantity: 1,
        quantityUnit: 'KG',
        rate: 100,
        rateUnit: 'KG',
        amount: 100,
      },
    ],
    subtotal: 100,
    discount: 0,
    total: 100,
    paymentMethod: 'CASH',
    language: 'en',
    ...overrides,
  };
}

function makePayload(overrides?: Partial<BackupPayload>): BackupPayload {
  return {
    app: 'MY_KIRANA_BILL',
    version: 2,
    exportedAt: '2026-12-27T10:00:00.000Z',
    settings: makeSettings(),
    items: [
      {
        id: 'item-1',
        nameEn: 'Rice',
        nameNe: 'चामल',
        price: 100,
        unit: 'KG',
        createdAt: 1000,
        updatedAt: 1000,
      },
    ],
    bills: [makeBill(1)],
    customers: [],
    customerPayments: [],
    lastBillSequence: 1,
    ...overrides,
  };
}

const tempDirs: string[] = [];
const activeServers: http.Server[] = [];

async function startTestServer(options?: { envPin?: string }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kirana-sync-test-'));
  tempDirs.push(tmpDir);

  const app = express();
  app.use(
    '/api/local-sync',
    createLocalSyncRouter({
      dataDir: tmpDir,
      envPin: options?.envPin,
      port: 3000,
    }),
  );

  const server = http.createServer(app);
  activeServers.push(server);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}/api/local-sync`,
    tmpDir,
  };
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('mergeShopPayloads', () => {
  it('strictly merges bills from PC and mobile without ever deleting existing bills', () => {
    const pcData = makePayload({
      settings: makeSettings({
        shopNameEn: 'SABNAM KIRANA',
        phone: '9800961009',
        panVatNumber: '30464210',
      }),
      bills: [makeBill(1), makeBill(2)],
      lastBillSequence: 2,
    });

    const mobileFreshData = makePayload({
      settings: makeSettings(), // unconfigured default settings on newly opened mobile
      bills: [makeBill(3)],
      lastBillSequence: 3,
    });

    const merged = mergeShopPayloads(pcData, mobileFreshData);

    expect(merged.bills.map((b: { billNumber: string }) => b.billNumber).sort()).toEqual([
      '0001',
      '0002',
      '0003',
    ]);
    expect(merged.lastBillSequence).toBe(3);
    // Customized shop PC settings must NOT be overwritten by default settings from fresh phone
    expect(merged.settings.shopNameEn).toBe('SABNAM KIRANA');
    expect(merged.settings.phone).toBe('9800961009');
  });

  it('keeps the strictly newer edited version of a bill when updatedAt is higher', () => {
    const originalBill = makeBill(1, { total: 100, subtotal: 100 });
    const editedBill = makeBill(1, { total: 250, subtotal: 250, updatedAt: 1735309999000 });
    const secondBill = makeBill(2);

    const pcData = makePayload({ bills: [originalBill, secondBill], lastBillSequence: 2 });
    const mobileEditedData = makePayload({ bills: [editedBill], lastBillSequence: 1 });

    const merged = mergeShopPayloads(pcData, mobileEditedData);
    expect(merged.bills).toHaveLength(2);
    expect((merged.bills.find((b) => b.id === 'bill-1') as Bill | undefined)?.total).toBe(250);
    expect(merged.bills.find((b) => b.id === 'bill-2')).toBeTruthy();

    // Older unedited copy must NOT overwrite the newer edited version
    const reverseMerged = mergeShopPayloads(mobileEditedData, pcData);
    expect(reverseMerged.bills).toHaveLength(2);
    expect((reverseMerged.bills.find((b) => b.id === 'bill-1') as Bill | undefined)?.total).toBe(250);
  });

  it('keeps newer shop settings/address by updatedAt so stale connected devices cannot reset it', () => {
    const pcUpdated = makePayload({
      settings: makeSettings({
        shopNameEn: 'SABNAM KIRANA',
        address: 'Bhantabari, Koshi Rural Municipality-8, Sunsari',
        addressNe: 'भान्टाबारी, कोशी गाउँपालिका-८, सुनसरी',
        phone: '9800961009',
        updatedAt: 1767080000000,
      }),
    });
    const staleMobile = makePayload({
      settings: makeSettings({
        shopNameEn: 'SABNAM KIRANA',
        address: 'KOSHI GAUN PAALIKAA BHANTAAWAAR',
        addressNe: 'कोशी गाउँ पालिका भान्टाबारी',
        phone: '9800961009',
        updatedAt: 1767070000000,
      }),
    });

    const merged = mergeShopPayloads(pcUpdated, staleMobile);
    expect(merged.settings.address).toBe('Bhantabari, Koshi Rural Municipality-8, Sunsari');
    expect(merged.settings.addressNe).toBe('भान्टाबारी, कोशी गाउँपालिका-८, सुनसरी');

    const reverse = mergeShopPayloads(staleMobile, pcUpdated);
    expect(reverse.settings.address).toBe('Bhantabari, Koshi Rural Municipality-8, Sunsari');
  });
});

describe('Local Disk & Shop Wi-Fi Sync Router', () => {
  it('enforces first-run PIN setup, rejects unauthenticated requests, and persists merged bills directly to disk', async () => {
    const { baseUrl, tmpDir } = await startTestServer();

    // 1. Info endpoint reports available & pinConfigured: false, with zero PII
    const info1 = await (await fetch(`${baseUrl}/info`)).json();
    expect(info1.available).toBe(true);
    expect(info1.pinConfigured).toBe(false);
    expect(info1.dbExists).toBe(false);

    // 2. Unauthenticated pull & push are rejected with 401
    const unauthPull = await fetch(`${baseUrl}/pull`);
    expect(unauthPull.status).toBe(401);

    const unauthPush = await fetch(`${baseUrl}/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makePayload()),
    });
    expect(unauthPush.status).toBe(401);

    // 3. First-run PIN setup succeeds and returns a Bearer token
    const setupRes = await fetch(`${baseUrl}/setup-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '4829' }),
    });
    expect(setupRes.status).toBe(201);
    const setupBody = await setupRes.json();
    expect(typeof setupBody.token).toBe('string');

    // 4. Subsequent setup-pin attempt is permanently locked (409 Conflict)
    const secondSetup = await fetch(`${baseUrl}/setup-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '9999' }),
    });
    expect(secondSetup.status).toBe(409);

    // 5. Wrong PIN fails login (401); correct PIN succeeds (200)
    const badLogin = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0000' }),
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '4829' }),
    });
    expect(goodLogin.status).toBe(200);
    const loginBody = await goodLogin.json();
    const token: string = loginBody.token;

    // 6. Device A pushes Bill #0001 -> saved directly to disk
    const pushA = await fetch(`${baseUrl}/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(makePayload({ bills: [makeBill(1)], lastBillSequence: 1 })),
    });
    expect(pushA.status).toBe(200);
    expect(fs.existsSync(path.join(tmpDir, 'kirana-shop-db.json'))).toBe(true);

    // 7. Device B pushes Bill #0002 -> server merges both bills and keeps #0001 + #0002
    const pushB = await fetch(`${baseUrl}/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(makePayload({ bills: [makeBill(2)], lastBillSequence: 2 })),
    });
    expect(pushB.status).toBe(200);
    const pushBBody = await pushB.json();
    expect(pushBBody.stats.billsCount).toBe(2);
    expect(
      (pushBBody.data.bills as Bill[]).map((b) => b.billNumber).sort(),
    ).toEqual(['0001', '0002']);

    // 8. Rolling daily backup file is written inside backups/
    const backupFiles = fs.readdirSync(path.join(tmpDir, 'backups'));
    expect(backupFiles.some((f) => /^kirana-\d{4}-\d{2}-\d{2}\.json$/.test(f))).toBe(true);
  });

  it('rejects wildcard CORS for non-LAN public origins', async () => {
    const { baseUrl } = await startTestServer({ envPin: '7777' });
    const res = await fetch(`${baseUrl}/info`, {
      headers: { Origin: 'https://evil-site.example.com' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();

    const lanRes = await fetch(`${baseUrl}/info`, {
      headers: { Origin: 'http://192.168.1.55:3000' },
    });
    expect(lanRes.headers.get('access-control-allow-origin')).toBe('http://192.168.1.55:3000');
  });

  it('runs embedded desktop localSyncServer with zero external dependencies and allows Capacitor mobile & LAN origins', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kirana-electron-sync-'));
    tempDirs.push(tmpDir);

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { startEmbeddedLocalSyncServer } = require('../../electron/localSyncServer.cjs');
    const embedded = await startEmbeddedLocalSyncServer({
      dataDir: tmpDir,
      preferredPort: 0,
    });

    try {
      const infoRes = await fetch(`${embedded.localUrl}/api/local-sync/info`, {
        headers: { Origin: 'capacitor://localhost' },
      });
      expect(infoRes.status).toBe(200);
      expect(infoRes.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');
      const infoJson = await infoRes.json();
      expect(infoJson.available).toBe(true);
      expect(infoJson.mode).toBe('desktop-embedded-lan');

      const pinRes = await fetch(`${embedded.localUrl}/api/local-sync/setup-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: '1234' }),
      });
      expect(pinRes.status).toBe(201);
      const { token } = await pinRes.json();

      const pushRes = await fetch(`${embedded.localUrl}/api/local-sync/push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(makePayload({ bills: [makeBill(1), makeBill(2)], lastBillSequence: 2 })),
      });
      expect(pushRes.status).toBe(200);
      const pushed = await pushRes.json();
      expect(pushed.stats.billsCount).toBe(2);

      // Host desktop app creates Bill #0003 -> mirrored automatically without needing browser push
      const hostRes = embedded.mergeHostBackupPayload(
        JSON.stringify(makePayload({ bills: [makeBill(3)], lastBillSequence: 3 })),
      );
      expect(hostRes.ok).toBe(true);
      expect(hostRes.stats.billsCount).toBe(3);

      const infoAfter = await (await fetch(`${embedded.localUrl}/api/local-sync/info`)).json();
      expect(infoAfter.dbExists).toBe(true);
      expect(infoAfter.stats.billsCount).toBe(3);

      const currentHostData = embedded.readCurrentShopData();
      expect(currentHostData.ok).toBe(true);
      expect(currentHostData.data.bills.map((b: Bill) => b.billNumber).sort()).toEqual([
        '0001',
        '0002',
        '0003',
      ]);
    } finally {
      await embedded.close();
    }
  });

  it('supports username + password setup, case-insensitive login, generic 401 errors, and hides stored username in /info', async () => {
    const { baseUrl } = await startTestServer();

    const setupRes = await fetch(`${baseUrl}/setup-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ShopOwner', password: 'strong-pass-123' }),
    });
    expect(setupRes.status).toBe(201);
    const setupBody = await setupRes.json();
    expect(typeof setupBody.token).toBe('string');

    // /info reports usernameRequired: true and never exposes stored username
    const infoRes = await fetch(`${baseUrl}/info`);
    const infoText = await infoRes.text();
    const infoJson = JSON.parse(infoText);
    expect(infoJson.authConfigured).toBe(true);
    expect(infoJson.usernameRequired).toBe(true);
    expect(infoJson.legacyPinOnly).toBe(false);
    expect(infoText.toLowerCase()).not.toContain('shopowner');

    // Wrong username and wrong password return the exact same generic 401 message
    const wrongUser = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'WrongUser', password: 'strong-pass-123' }),
    });
    expect(wrongUser.status).toBe(401);
    const wrongUserBody = await wrongUser.json();

    const wrongPass = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ShopOwner', password: 'wrong-password' }),
    });
    expect(wrongPass.status).toBe(401);
    const wrongPassBody = await wrongPass.json();
    expect(wrongUserBody.error).toBe('Incorrect username or password.');
    expect(wrongPassBody.error).toBe(wrongUserBody.error);

    // Case-insensitive username login succeeds
    const goodLogin = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '  shopowner  ', password: 'strong-pass-123' }),
    });
    expect(goodLogin.status).toBe(200);
    const loginBody = await goodLogin.json();
    expect(typeof loginBody.token).toBe('string');
  });

  it('upgrades legacy PIN-only auth to username + password via authenticated /upgrade-credentials', async () => {
    const { baseUrl } = await startTestServer();

    const pinSetup = await fetch(`${baseUrl}/setup-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '4321' }),
    });
    expect(pinSetup.status).toBe(201);
    const { token } = await pinSetup.json();

    const infoBefore = await (await fetch(`${baseUrl}/info`)).json();
    expect(infoBefore.legacyPinOnly).toBe(true);
    expect(infoBefore.usernameRequired).toBe(false);

    // Unauthenticated upgrade is rejected
    const unauthUpgrade = await fetch(`${baseUrl}/upgrade-credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'new-password' }),
    });
    expect(unauthUpgrade.status).toBe(401);

    // Authenticated upgrade succeeds
    const upgradeRes = await fetch(`${baseUrl}/upgrade-credentials`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ username: 'KiranaAdmin', password: 'new-password-99' }),
    });
    expect(upgradeRes.status).toBe(200);

    const infoAfter = await (await fetch(`${baseUrl}/info`)).json();
    expect(infoAfter.legacyPinOnly).toBe(false);
    expect(infoAfter.usernameRequired).toBe(true);

    // Old PIN-only login fails; new username + password login succeeds
    const oldPinLogin = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '4321' }),
    });
    expect(oldPinLogin.status).toBe(401);

    const newLogin = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kiranaadmin', password: 'new-password-99' }),
    });
    expect(newLogin.status).toBe(200);
  });

  it('supports username + password login and legacy PIN upgrade on embedded desktop localSyncServer', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kirana-electron-auth-'));
    tempDirs.push(tmpDir);

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { startEmbeddedLocalSyncServer } = require('../../electron/localSyncServer.cjs');
    const embedded = await startEmbeddedLocalSyncServer({
      dataDir: tmpDir,
      preferredPort: 0,
    });

    try {
      const infoInit = await (await fetch(`${embedded.localUrl}/api/local-sync/info`)).json();
      expect(infoInit.authConfigured).toBe(false);
      expect(infoInit.usernameRequired).toBe(false);

      const setupRes = await fetch(`${embedded.localUrl}/api/local-sync/setup-account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'DukaanHost', password: 'host-pass-77' }),
      });
      expect(setupRes.status).toBe(201);

      const infoText = await (await fetch(`${embedded.localUrl}/api/local-sync/info`)).text();
      const infoAfter = JSON.parse(infoText);
      expect(infoAfter.authConfigured).toBe(true);
      expect(infoAfter.usernameRequired).toBe(true);
      expect(infoAfter.legacyPinOnly).toBe(false);
      expect(infoText.toLowerCase()).not.toContain('dukaanhost');

      const badUser = await fetch(`${embedded.localUrl}/api/local-sync/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'other', password: 'host-pass-77' }),
      });
      expect(badUser.status).toBe(401);
      expect((await badUser.json()).error).toBe('Incorrect username or password.');

      const badPass = await fetch(`${embedded.localUrl}/api/local-sync/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'DukaanHost', password: 'wrong' }),
      });
      expect(badPass.status).toBe(401);
      expect((await badPass.json()).error).toBe('Incorrect username or password.');

      const okLogin = await fetch(`${embedded.localUrl}/api/local-sync/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'dukaanhost', password: 'host-pass-77' }),
      });
      expect(okLogin.status).toBe(200);
      const { token } = await okLogin.json();
      expect(typeof token).toBe('string');

      // Pull works with valid Bearer token
      const pullRes = await fetch(`${embedded.localUrl}/api/local-sync/pull`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(pullRes.status).toBe(200);

      // Instant QR / Web Browser Link pairing: create -> exchange -> pull works; replay rejected
      const pairCreate = await fetch(`${embedded.localUrl}/api/local-sync/pair/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(pairCreate.status).toBe(200);
      const pairData = await pairCreate.json();
      expect(typeof pairData.code).toBe('string');
      expect(pairData.pairUrl).toContain(`?kirana_pair=${pairData.code}`);

      const { generateQrSvg } = await import('../utils/qrCodeGenerator');
      const svg = generateQrSvg(pairData.pairUrl);
      expect(svg).toContain('<svg');
      expect(svg).toContain('<path');

      const pairExchange = await fetch(`${embedded.localUrl}/api/local-sync/pair/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pairData.code }),
      });
      expect(pairExchange.status).toBe(200);
      const paired = await pairExchange.json();
      expect(typeof paired.token).toBe('string');

      // Reusing the same one-time code must be rejected
      const replay = await fetch(`${embedded.localUrl}/api/local-sync/pair/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pairData.code }),
      });
      expect(replay.status).toBe(401);

      // Paired browser/mobile token can pull shop data immediately
      const pairedPull = await fetch(`${embedded.localUrl}/api/local-sync/pull`, {
        headers: { Authorization: `Bearer ${paired.token}` },
      });
      expect(pairedPull.status).toBe(200);
    } finally {
      await embedded.close();
    }
  });
});


