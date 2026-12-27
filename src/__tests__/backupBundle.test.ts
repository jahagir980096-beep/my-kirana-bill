import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AUTO_BACKUP_EXCEL_NAME,
  AUTO_BACKUP_JSON_NAME,
  EMERGENCY_LOCAL_STORAGE_KEY,
  buildBackupExcelBytes,
  buildBackupZipBundle,
  flushAutoBackupNow,
  listLocalSnapshotHistory,
  refreshCachedBackupPayload,
  restoreBackupFromArrayBuffer,
  restoreEmergencyBackupIfNeeded,
  restoreSnapshotById,
  saveEmergencyBackupSync,
  saveLocalInstantSnapshot,
} from '../db/backupBundle';
import {
  addCustomerPayment,
  createBill,
  getAllBills,
  getAllCustomerPayments,
  getAllCustomers,
  getAllItems,
  getShopSettings,
  initDatabase,
  resetDatabaseForTests,
  saveCustomer,
  saveShopSettings,
} from '../db/database';

describe('ZIP (JSON + Excel) Backup & Restore Bundle', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
  });

  it('creates a single ZIP archive containing BOTH valid JSON and Excel (.xlsx) workbook', async () => {
    await initDatabase();
    const settings = await getShopSettings();
    await saveShopSettings({
      ...settings,
      shopNameEn: 'POKHARA KIRANA',
      shopNameNe: 'पोखरा किराना',
      address: 'New Road, Pokhara',
      addressNe: 'न्यूरोड, पोखरा',
    });

    await createBill({
      items: [
        {
          id: 'l1',
          nameEn: 'Rice',
          nameNe: 'चामल',
          quantity: 1,
          quantityUnit: 'KG',
          rate: 100,
          rateUnit: 'KG',
          amount: 100,
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      language: 'en',
    });

    const bundle = await buildBackupZipBundle();
    expect(bundle.filename).toMatch(/\.zip$/);

    const zip = await JSZip.loadAsync(bundle.bytes);
    expect(zip.file(AUTO_BACKUP_JSON_NAME)).not.toBeNull();
    expect(zip.file(AUTO_BACKUP_EXCEL_NAME)).not.toBeNull();
    expect(zip.file('README.txt')).not.toBeNull();

    const jsonText = await zip.file(AUTO_BACKUP_JSON_NAME)!.async('string');
    const parsedJson = JSON.parse(jsonText);
    expect(parsedJson.app).toBe('MY_KIRANA_BILL');
    expect(parsedJson.bills).toHaveLength(1);
    expect(parsedJson.settings.addressNe).toBe('न्यूरोड, पोखरा');

    const excelBytes = await zip.file(AUTO_BACKUP_EXCEL_NAME)!.async('uint8array');
    const wb = XLSX.read(excelBytes, { type: 'array' });
    expect(wb.SheetNames).toContain('Summary');
    expect(wb.SheetNames).toContain('Bills');
    expect(wb.SheetNames).toContain('Bill_Items');
    expect(wb.SheetNames).toContain('Items');
    expect(wb.SheetNames).toContain('Shop_Settings');
  });

  it('restores seamlessly from ZIP and XLSX while NEVER deleting existing bills', async () => {
    await initDatabase();

    await createBill({
      items: [
        {
          id: 'l1',
          nameEn: 'Dal',
          nameNe: 'दाल',
          quantity: 500,
          quantityUnit: 'Gram',
          rate: 160,
          rateUnit: 'KG',
          amount: 80,
        },
      ],
      discount: 0,
      paymentMethod: 'QR',
      language: 'ne',
    });

    const zipBundle = await buildBackupZipBundle();
    const excelBundle = await buildBackupExcelBytes();

    // Reset DB and create a new local bill #0001? Create with distinct id & billNumber by resetting
    await resetDatabaseForTests();
    await initDatabase();

    const zipBuf = zipBundle.bytes.buffer.slice(
      zipBundle.bytes.byteOffset,
      zipBundle.bytes.byteOffset + zipBundle.bytes.byteLength,
    ) as ArrayBuffer;
    const zipRes = await restoreBackupFromArrayBuffer(zipBuf, zipBundle.filename, 'merge');
    expect(zipRes.format).toBe('zip');
    expect(zipRes.billsRestored).toBe(1);
    expect((await getAllBills())).toHaveLength(1);
    expect((await getAllItems()).length).toBe(12);

    // Restoring Excel backup merges safely without duplicating or losing bills
    const excelBuf = excelBundle.bytes.buffer.slice(
      excelBundle.bytes.byteOffset,
      excelBundle.bytes.byteOffset + excelBundle.bytes.byteLength,
    ) as ArrayBuffer;
    const xlsxRes = await restoreBackupFromArrayBuffer(excelBuf, excelBundle.filename, 'merge');
    expect(xlsxRes.format).toBe('xlsx');
    expect(xlsxRes.billsPreserved).toBe(1);
    expect(xlsxRes.billsRestored).toBe(0);
    expect((await getAllBills())).toHaveLength(1);
  });

  it('restores from re-zipped folders with __MACOSX junk and unrelated JSON files', async () => {
    await initDatabase();
    await createBill({
      items: [
        {
          id: 'l-mac',
          nameEn: 'Sugar',
          nameNe: 'चिनी',
          quantity: 2,
          quantityUnit: 'KG',
          rate: 110,
          rateUnit: 'KG',
          amount: 220,
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      language: 'en',
    });

    const original = await buildBackupZipBundle();

    // Re-pack inside a subfolder with macOS AppleDouble junk and an unrelated JSON
    const rezip = new JSZip();
    rezip.file('__MACOSX/._backup.json', '\u0000\u0005\u0016\u0007corrupt-mac-metadata');
    rezip.file('a-other-file.json', JSON.stringify({ hello: 'world' }));
    rezip.file('ShopBackupFolder/backup.json', `\uFEFF${original.json}`);
    const rezipBytes = await rezip.generateAsync({ type: 'uint8array' });
    const rezipBuf = rezipBytes.buffer.slice(
      rezipBytes.byteOffset,
      rezipBytes.byteOffset + rezipBytes.byteLength,
    ) as ArrayBuffer;

    await resetDatabaseForTests();
    await initDatabase();

    const res = await restoreBackupFromArrayBuffer(rezipBuf, 'ShopBackupFolder.zip', 'merge');
    expect(res.format).toBe('zip');
    expect(res.billsRestored).toBe(1);
    expect((await getAllBills())).toHaveLength(1);
  });

  it('restores an Excel (.xlsx) backup even when saved with a .zip extension or nested inside a ZIP', async () => {
    await initDatabase();
    await createBill({
      items: [
        {
          id: 'l-xl',
          nameEn: 'Tea',
          nameNe: 'चिया',
          quantity: 1,
          quantityUnit: 'Packet',
          rate: 120,
          rateUnit: 'Packet',
          amount: 120,
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      language: 'en',
    });

    const excelBundle = await buildBackupExcelBytes();
    const excelBuf = excelBundle.bytes.buffer.slice(
      excelBundle.bytes.byteOffset,
      excelBundle.bytes.byteOffset + excelBundle.bytes.byteLength,
    ) as ArrayBuffer;

    // 1. Direct .xlsx file renamed to .zip
    await resetDatabaseForTests();
    await initDatabase();
    const renamedRes = await restoreBackupFromArrayBuffer(
      excelBuf,
      'my-kirana-bill-report.zip',
      'merge',
    );
    expect(renamedRes.format).toBe('xlsx');
    expect(renamedRes.billsRestored).toBe(1);

    // 2. Nested .xlsx inside a ZIP alongside an Excel ~$ lock file
    const outer = new JSZip();
    outer.file('Export/~$report.xlsx', 'lock-file-not-excel');
    outer.file('Export/kirana-backup.xlsx', excelBundle.bytes);
    const outerBytes = await outer.generateAsync({ type: 'uint8array' });
    const outerBuf = outerBytes.buffer.slice(
      outerBytes.byteOffset,
      outerBytes.byteOffset + outerBytes.byteLength,
    ) as ArrayBuffer;

    await resetDatabaseForTests();
    await initDatabase();
    const nestedRes = await restoreBackupFromArrayBuffer(outerBuf, 'Export.zip', 'merge');
    expect(nestedRes.format).toBe('zip');
    expect(nestedRes.billsRestored).toBe(1);
  });

  it('unwraps double-zipped backups (e.g. Google Drive folder download ZIP)', async () => {
    await initDatabase();
    await createBill({
      items: [
        {
          id: 'l-dbl',
          nameEn: 'Salt',
          nameNe: 'नुन',
          quantity: 1,
          quantityUnit: 'Packet',
          rate: 30,
          rateUnit: 'Packet',
          amount: 30,
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      language: 'en',
    });

    const innerZip = await buildBackupZipBundle();
    const driveZip = new JSZip();
    driveZip.file('KiranaBackups/my-kirana-bill-auto-backup.zip', innerZip.bytes);
    const driveBytes = await driveZip.generateAsync({ type: 'uint8array' });
    const driveBuf = driveBytes.buffer.slice(
      driveBytes.byteOffset,
      driveBytes.byteOffset + driveBytes.byteLength,
    ) as ArrayBuffer;

    await resetDatabaseForTests();
    await initDatabase();

    const res = await restoreBackupFromArrayBuffer(
      driveBuf,
      'drive-download-20261227.zip',
      'merge',
    );
    expect(res.format).toBe('zip');
    expect(res.billsRestored).toBe(1);
  });

  it('gives clear diagnostic errors when uploading a software update ZIP or unrelated ZIP', async () => {
    await initDatabase();

    const updateZip = new JSZip();
    updateZip.file('update-manifest.json', JSON.stringify({ version: '1.2.0' }));
    updateZip.file('index.html', '<html></html>');
    const updateBytes = await updateZip.generateAsync({ type: 'uint8array' });
    const updateBuf = updateBytes.buffer.slice(
      updateBytes.byteOffset,
      updateBytes.byteOffset + updateBytes.byteLength,
    ) as ArrayBuffer;

    await expect(
      restoreBackupFromArrayBuffer(updateBuf, 'My-Kirana-Bill-Update.zip', 'merge'),
    ).rejects.toThrow(/Software Update/i);

    const randomZip = new JSZip();
    randomZip.file('photo.jpg', 'not-a-backup');
    const randomBytes = await randomZip.generateAsync({ type: 'uint8array' });
    const randomBuf = randomBytes.buffer.slice(
      randomBytes.byteOffset,
      randomBytes.byteOffset + randomBytes.byteLength,
    ) as ArrayBuffer;

    await expect(
      restoreBackupFromArrayBuffer(randomBuf, 'random.zip', 'merge'),
    ).rejects.toThrow(/found: photo\.jpg/i);

    const winZip = new JSZip();
    winZip.file('MyKiranaBill.exe', 'MZ-binary');
    winZip.file('Install-MyKiranaBill.bat', '@echo off');
    const winBytes = await winZip.generateAsync({ type: 'uint8array' });
    const winBuf = winBytes.buffer.slice(
      winBytes.byteOffset,
      winBytes.byteOffset + winBytes.byteLength,
    ) as ArrayBuffer;

    await expect(
      restoreBackupFromArrayBuffer(winBuf, 'MyKiranaBill-Windows.zip', 'merge'),
    ).rejects.toThrow(/Windows PC Installer/i);
  });
});

describe('Close-Time Emergency Backup & Power-Loss Auto-Recovery', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
    window.localStorage.clear();
  });

  it('writes emergency backup synchronously to localStorage on app close', async () => {
    await initDatabase();
    await createBill({
      items: [
        {
          id: 'l-sync',
          nameEn: 'Sugar',
          nameNe: 'चिनी',
          quantity: 1,
          quantityUnit: 'KG',
          rate: 110,
          rateUnit: 'KG',
          amount: 110,
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      language: 'ne',
    });

    await refreshCachedBackupPayload();
    // Simulate localStorage cleared/outdated before synchronous close hook fires
    window.localStorage.removeItem(EMERGENCY_LOCAL_STORAGE_KEY);

    const ok = saveEmergencyBackupSync('beforeunload');
    expect(ok).toBe(true);

    const raw = window.localStorage.getItem(EMERGENCY_LOCAL_STORAGE_KEY);
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!);
    expect(parsed.bills).toHaveLength(1);
    expect(parsed.bills[0].total).toBe(110);
  });

  it('keeps at most 5 rolling local snapshots and allows restoring a specific snapshot', async () => {
    await initDatabase();

    for (let i = 1; i <= 7; i += 1) {
      await createBill({
        items: [
          {
            id: `l-${i}`,
            nameEn: `Item ${i}`,
            nameNe: `सामान ${i}`,
            quantity: 1,
            quantityUnit: 'Piece',
            rate: i * 10,
            rateUnit: 'Piece',
            amount: i * 10,
          },
        ],
        discount: 0,
        paymentMethod: 'CASH',
        language: 'en',
      });
      await saveLocalInstantSnapshot(`step-${i}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    const history = await listLocalSnapshotHistory();
    expect(history).toHaveLength(5);
    expect(history[0].billCount).toBe(7);
    expect(history[4].billCount).toBe(3);

    // Simulate data loss and restore directly from oldest kept snapshot (#3)
    await resetDatabaseForTests();
    await initDatabase();
    const restoreRes = await restoreSnapshotById(history[4].id!);
    expect(restoreRes.billsRestored).toBe(3);
    expect(await getAllBills()).toHaveLength(3);
  });

  it('flushAutoBackupNow updates both IndexedDB snapshot and localStorage immediately', async () => {
    await initDatabase();
    await createBill({
      items: [
        {
          id: 'l-flush',
          nameEn: 'Oil',
          nameNe: 'तेल',
          quantity: 1,
          quantityUnit: 'Liter',
          rate: 250,
          rateUnit: 'Liter',
          amount: 250,
        },
      ],
      discount: 0,
      paymentMethod: 'QR',
      language: 'ne',
    });

    await flushAutoBackupNow('app-close');

    const raw = window.localStorage.getItem(EMERGENCY_LOCAL_STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!).bills).toHaveLength(1);

    const history = await listLocalSnapshotHistory();
    expect(history.length).toBeGreaterThanOrEqual(1);
    expect(history[0].reason).toBe('app-close');
  });

  it('auto-recovers missing bills, customers, and payments on startup after simulated power failure', async () => {
    await initDatabase();
    const customer = await saveCustomer({
      nameEn: 'Ram Bahadur',
      nameNe: 'राम बहादुर',
      phone: '9800000000',
    });
    await createBill({
      items: [
        {
          id: 'l-credit',
          nameEn: 'Rice',
          nameNe: 'चामल',
          quantity: 2,
          quantityUnit: 'KG',
          rate: 100,
          rateUnit: 'KG',
          amount: 200,
        },
      ],
      discount: 0,
      paymentMethod: 'CREDIT',
      customerId: customer.id,
      customerName: customer.nameEn,
      customerPhone: customer.phone,
      paidAmount: 50,
      language: 'ne',
    });
    await addCustomerPayment({
      customerId: customer.id,
      amount: 50,
      method: 'CASH',
      note: 'Partial payment',
    });

    await flushAutoBackupNow('heartbeat');

    // Simulate power failure wiping primary IndexedDB while emergency backup survives
    await resetDatabaseForTests();
    await initDatabase();
    expect(await getAllBills()).toHaveLength(0);
    expect(await getAllCustomers()).toHaveLength(0);
    expect(await getAllCustomerPayments()).toHaveLength(0);

    const recovery = await restoreEmergencyBackupIfNeeded();
    expect(recovery.restored).toBe(true);
    expect(recovery.billsRestored).toBe(1);

    expect(await getAllBills()).toHaveLength(1);
    expect(await getAllCustomers()).toHaveLength(1);
    expect(await getAllCustomerPayments()).toHaveLength(1);
  });

  it('writes atomic JSON and ZIP backups to desktop disk when closing via X button', async () => {
    await initDatabase();
    await createBill({
      items: [
        {
          id: 'l-close',
          nameEn: 'Sugar',
          nameNe: 'चिनी',
          quantity: 1,
          quantityUnit: 'KG',
          rate: 110,
          rateUnit: 'KG',
          amount: 110,
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      language: 'en',
    });

    const writeAutoBackup = vi.fn().mockResolvedValue({
      ok: true,
      backupDir: 'C:\\Users\\Shop\\AppData\\Roaming\\MY KIRANA BILL\\Backups',
      savedAt: Date.now(),
    });
    (window as unknown as { kiranaDesktop?: unknown }).kiranaDesktop = {
      isDesktop: true,
      writeAutoBackup,
    };

    try {
      const res = await flushAutoBackupNow('electron-close');
      expect(res.synced).toBe(true);
      expect(writeAutoBackup.mock.calls.length).toBeGreaterThanOrEqual(1);
      // Fast JSON call runs first, followed by full JSON + ZIP bundle
      const lastCall = writeAutoBackup.mock.calls[writeAutoBackup.mock.calls.length - 1][0] as {
        json?: string;
        zipBytes?: Uint8Array;
      };
      expect(typeof lastCall.json).toBe('string');
      expect(JSON.parse(lastCall.json!).bills).toHaveLength(1);
      expect(lastCall.zipBytes).toBeInstanceOf(Uint8Array);
      expect(lastCall.zipBytes!.byteLength).toBeGreaterThan(50);
    } finally {
      delete (window as unknown as { kiranaDesktop?: unknown }).kiranaDesktop;
    }
  });
});

