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
    } finally {
      await embedded.close();
    }
  });
});
