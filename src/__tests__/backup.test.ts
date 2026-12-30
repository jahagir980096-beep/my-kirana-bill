import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportBackupJson,
  parseAndValidateBackup,
  restoreBackupJson,
} from '../db/backup';
import {
  createBill,
  getAllBills,
  getAllItems,
  getLastBillSequence,
  getShopSettings,
  initDatabase,
  resetDatabaseForTests,
  saveItem,
  saveShopSettings,
} from '../db/database';

describe('JSON Backup & Restore', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
  });

  it('exports valid JSON backup containing settings, items, bills, and lastBillSequence', async () => {
    await initDatabase();
    const settings = await getShopSettings();
    await saveShopSettings({
      ...settings,
      shopNameEn: 'EVEREST KIRANA',
      panVatNumber: '301234567',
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

    const json = await exportBackupJson();
    const parsed = parseAndValidateBackup(json);

    expect(parsed.app).toBe('MY_KIRANA_BILL');
    expect(parsed.version).toBe(2);
    expect(parsed.settings.shopNameEn).toBe('EVEREST KIRANA');
    expect(parsed.settings.panVatNumber).toBe('301234567');
    expect(parsed.items).toHaveLength(12);
    expect(parsed.bills).toHaveLength(1);
    expect(parsed.lastBillSequence).toBe(1);
  });

  it('rejects malformed or foreign JSON files with clear errors', () => {
    expect(() => parseAndValidateBackup('{not json')).toThrow(/could not parse JSON/i);
    expect(() => parseAndValidateBackup('{}')).toThrow(/MY KIRANA BILL/i);
    expect(() =>
      parseAndValidateBackup(
        JSON.stringify({
          app: 'OTHER_APP',
          version: 1,
          settings: {},
          items: [],
          bills: [],
          lastBillSequence: 0,
        }),
      ),
    ).toThrow(/MY KIRANA BILL/i);
  });

  it('restores backup while ALWAYS preserving existing bills and advancing bill sequence safely', async () => {
    await initDatabase();

    // Create initial bill #0001 and export backup A
    const bill1 = await createBill({
      items: [
        {
          id: 'l1',
          nameEn: 'Rice',
          nameNe: 'चामल',
          quantity: 500,
          quantityUnit: 'Gram',
          rate: 100,
          rateUnit: 'KG',
          amount: 50,
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      language: 'en',
    });

    const customItem = await saveItem({
      nameEn: 'Ghee',
      nameNe: 'घिउ',
      price: 1200,
      unit: 'Liter',
    });

    const backupJson = await exportBackupJson();

    // Now simulate a newer device state that has bill #0002 (not in backup!)
    await resetDatabaseForTests();
    await initDatabase();

    // Advance sequence and create a local bill with a distinct billNumber & id
    await createBill({
      items: [
        {
          id: 'l-local-1',
          nameEn: 'Dal',
          nameNe: 'दाल',
          quantity: 1,
          quantityUnit: 'KG',
          rate: 160,
          rateUnit: 'KG',
          amount: 160,
        },
      ],
      discount: 0,
      paymentMethod: 'QR',
      language: 'en',
    });
    const localBill2 = await createBill({
      items: [
        {
          id: 'l-local-2',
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
    expect(localBill2.billNumber).toBe('0002');

    // Create a second backup payload with a brand new bill #0005 to verify merge + sequence bump
    const parsedBackup = parseAndValidateBackup(backupJson);
    parsedBackup.bills.push({
      ...bill1,
      id: 'bill-from-other-device-5',
      billNumber: '0005',
      billSequence: 5,
      total: 75,
      subtotal: 75,
    });
    parsedBackup.lastBillSequence = 5;

    const result = await restoreBackupJson(JSON.stringify(parsedBackup), 'merge');

    // Existing 2 local bills were preserved; bill #0001 collided by billNumber so local #0001 was kept; #0005 was restored!
    expect(result.billsPreserved).toBe(2);
    expect(result.billsRestored).toBe(1);
    expect(result.itemsRestored).toBe(13);

    const allBills = await getAllBills();
    expect(allBills).toHaveLength(3);
    expect(allBills.map((b) => b.billNumber).sort()).toEqual(['0001', '0002', '0005']);

    // Custom item from backup was restored
    const items = await getAllItems();
    expect(items.find((i) => i.id === customItem.id)?.nameEn).toBe('Ghee');

    // Sequence bumped to max(2, 5) = 5, so next bill becomes 0006
    expect(await getLastBillSequence()).toBe(5);
    const nextBill = await createBill({
      items: [
        {
          id: 'l-next',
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
    expect(nextBill.billNumber).toBe('0006');
  });

  it('replace_items_keep_bills replaces items while still preserving all existing bills', async () => {
    await initDatabase();

    // Export a backup containing only 1 item and 0 bills
    const minimalBackup = JSON.stringify({
      app: 'MY_KIRANA_BILL',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: await getShopSettings(),
      items: [
        {
          id: 'item-only-one',
          nameEn: 'Mustard Oil',
          nameNe: 'तोरीको तेल',
          price: 320,
          unit: 'Liter',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ],
      bills: [],
      lastBillSequence: 0,
    });

    // Create a local bill before restore
    const existingBill = await createBill({
      items: [
        {
          id: 'lx',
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

    const res = await restoreBackupJson(minimalBackup, 'replace_items_keep_bills');
    expect(res.itemsRestored).toBe(1);
    expect(res.billsPreserved).toBe(1);
    expect(res.billsRestored).toBe(0);

    const items = await getAllItems();
    expect(items).toHaveLength(1);
    expect(items[0].nameEn).toBe('Mustard Oil');

    const bills = await getAllBills();
    expect(bills).toHaveLength(1);
    expect(bills[0].id).toBe(existingBill.id);
    expect(await getLastBillSequence()).toBe(1);
  });

  it('never resets a newly saved shop address when merging stale sync/backup data and reports hasChanges accurately', async () => {
    await initDatabase();
    const initial = await getShopSettings();
    const oldSettings = await saveShopSettings({
      ...initial,
      shopNameEn: 'SABNAM KIRANA',
      address: 'KOSHI GAUN PAALIKAA BHANTAAWAAR',
      addressNe: 'कोशी गाउँ पालिका भान्टाबारी',
      phone: '9800961009',
    });

    // Export stale backup with older address (simulate stale mobile/host snapshot)
    const staleBackup = parseAndValidateBackup(await exportBackupJson());
    staleBackup.settings.updatedAt = (oldSettings.updatedAt ?? Date.now()) - 60_000;
    const staleJson = JSON.stringify(staleBackup);

    // User now updates address using Nepal Location Picker
    await saveShopSettings({
      ...oldSettings,
      address: 'Bhantabari, Koshi Rural Municipality-8, Sunsari',
      addressNe: 'भान्टाबारी, कोशी गाउँपालिका-८, सुनसरी',
    });

    // Merging the stale sync payload must NOT revert the address and must report hasChanges=false
    const mergeRes = await restoreBackupJson(staleJson, 'merge');
    expect(mergeRes.settingsUpdated).toBe(false);
    expect(mergeRes.hasChanges).toBe(false);

    const afterMerge = await getShopSettings();
    expect(afterMerge.address).toBe('Bhantabari, Koshi Rural Municipality-8, Sunsari');
    expect(afterMerge.addressNe).toBe('भान्टाबारी, कोशी गाउँपालिका-८, सुनसरी');
  });
});

