import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createBill,
  deleteItem,
  getAllBills,
  getAllItems,
  getBillById,
  getBillsByDate,
  getDailySalesSummary,
  getLastBillSequence,
  getShopSettings,
  initDatabase,
  resetDatabaseForTests,
  saveItem,
  saveShopSettings,
  updateBill,
} from '../db/database';
import { calculateLineAmount } from '../utils/calculator';
import { toLocalDateKey } from '../utils/formatters';

describe('IndexedDB Offline Database', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
  });

  it('seeds exactly 12 default grocery items, default shop settings, and ZERO dummy bills', async () => {
    await initDatabase();

    const items = await getAllItems();
    const bills = await getAllBills();
    const settings = await getShopSettings();
    const lastSeq = await getLastBillSequence();

    expect(items).toHaveLength(12);
    expect(items[0]).toMatchObject({
      nameEn: 'Rice',
      nameNe: 'चामल',
      price: 100,
      unit: 'KG',
    });
    expect(items.find((i) => i.nameEn === 'Cooking Oil')).toMatchObject({
      nameNe: 'तेल',
      price: 260,
      unit: 'Liter',
    });
    expect(bills).toHaveLength(0);
    expect(lastSeq).toBe(0);
    expect(settings).toMatchObject({
      id: 'shop_settings',
      shopNameEn: 'MY KIRANA STORE',
      shopNameNe: 'किराना पसल',
      currency: 'NPR',
      defaultLanguage: 'en',
      printer: {
        paperSize: '58mm',
        connectionType: 'browser',
        autoPrint: false,
      },
    });
  });

  it('does not re-seed deleted default items on subsequent initDatabase calls', async () => {
    await initDatabase();
    const items = await getAllItems();
    await deleteItem(items[0].id);

    await initDatabase();
    const afterReinit = await getAllItems();
    expect(afterReinit).toHaveLength(11);
  });

  it('supports CRUD operations on grocery items without stock/inventory fields', async () => {
    await initDatabase();

    const created = await saveItem({
      nameEn: 'Beaten Rice',
      nameNe: 'चिउरा',
      price: 130,
      unit: 'KG',
      barcode: '8901234567890',
    });

    expect(created.id).toBeTruthy();
    expect(created.barcode).toBe('8901234567890');
    expect('stock' in created).toBe(false);
    expect('stockQuantity' in created).toBe(false);

    const updated = await saveItem({
      id: created.id,
      nameEn: 'Beaten Rice (Taichin)',
      nameNe: 'तैचिन चिउरा',
      price: 145.5,
      unit: 'KG',
    });

    expect(updated.id).toBe(created.id);
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.price).toBe(145.5);

    const allAfterUpdate = await getAllItems();
    expect(allAfterUpdate).toHaveLength(13);

    await deleteItem(created.id);
    const allAfterDelete = await getAllItems();
    expect(allAfterDelete).toHaveLength(12);
  });

  it('creates bills with sequential numbers (0001, 0002), persists them, and computes daily sales', async () => {
    await initDatabase();

    const todayTs = new Date(2026, 11, 27, 10, 15, 0).getTime();
    const todayKey = toLocalDateKey(todayTs);
    const yesterdayTs = new Date(2026, 11, 26, 14, 0, 0).getTime();

    const bill1 = await createBill({
      items: [
        {
          id: 'line-1',
          itemId: 'item-rice',
          nameEn: 'Rice',
          nameNe: 'चामल',
          quantity: 250,
          quantityUnit: 'Gram',
          rate: 100,
          rateUnit: 'KG',
          amount: calculateLineAmount(250, 'Gram', 100, 'KG'),
        },
        {
          id: 'line-2',
          itemId: 'item-dal',
          nameEn: 'Dal',
          nameNe: 'दाल',
          quantity: 500,
          quantityUnit: 'Gram',
          rate: 160,
          rateUnit: 'KG',
          amount: calculateLineAmount(500, 'Gram', 160, 'KG'),
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      language: 'en',
      createdAt: todayTs,
    });

    expect(bill1.billNumber).toBe('0001');
    expect(bill1.billSequence).toBe(1);
    expect(bill1.subtotal).toBe(105);
    expect(bill1.total).toBe(105);

    const bill2 = await createBill({
      items: [
        {
          id: 'line-3',
          itemId: 'item-cooking-oil',
          nameEn: 'Cooking Oil',
          nameNe: 'तेल',
          quantity: 500,
          quantityUnit: 'ML',
          rate: 260,
          rateUnit: 'Liter',
          amount: calculateLineAmount(500, 'ML', 260, 'Liter'),
        },
      ],
      discount: 13,
      discountType: 'percent',
      discountValue: 10,
      paymentMethod: 'QR',
      customerName: 'Ram Bahadur',
      customerPhone: '9841000000',
      language: 'ne',
      createdAt: todayTs + 60_000,
    });

    expect(bill2.billNumber).toBe('0002');
    expect(bill2.billSequence).toBe(2);
    expect(bill2.subtotal).toBe(130);
    expect(bill2.discount).toBe(13);
    expect(bill2.total).toBe(117);

    const bill3 = await createBill({
      items: [
        {
          id: 'line-4',
          nameEn: 'Salt',
          nameNe: 'नुन',
          quantity: 2,
          quantityUnit: 'Packet',
          rate: 30,
          rateUnit: 'Packet',
          amount: 60,
        },
      ],
      discount: 0,
      paymentMethod: 'CARD',
      language: 'en',
      createdAt: todayTs + 120_000,
    });

    const bill4 = await createBill({
      items: [
        {
          id: 'line-5',
          nameEn: 'Tea',
          nameNe: 'चिया',
          quantity: 1,
          quantityUnit: 'Packet',
          rate: 120,
          rateUnit: 'Packet',
          amount: 120,
        },
      ],
      discount: 20,
      paymentMethod: 'OTHER',
      language: 'en',
      createdAt: todayTs + 180_000,
    });

    // Previous day bill should not be included in today's summary
    await createBill({
      items: [
        {
          id: 'line-6',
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
      createdAt: yesterdayTs,
    });

    const fetchedById = await getBillById(bill2.id);
    expect(fetchedById?.billNumber).toBe('0002');
    expect(fetchedById?.customerName).toBe('Ram Bahadur');

    const allBills = await getAllBills();
    expect(allBills).toHaveLength(5);
    // Newest first
    expect(allBills[0].id).toBe(bill4.id);

    const todayBills = await getBillsByDate(todayKey);
    expect(todayBills).toHaveLength(4);
    expect(todayBills.map((b) => b.billNumber)).toEqual([
      bill4.billNumber,
      bill3.billNumber,
      bill2.billNumber,
      bill1.billNumber,
    ]);

    const summary = await getDailySalesSummary(todayKey);
    expect(summary.totalBills).toBe(4);
    expect(summary.cashSales).toBe(105);
    expect(summary.qrSales).toBe(117);
    expect(summary.cardSales).toBe(60);
    expect(summary.otherSales).toBe(100);
    expect(summary.totalDiscounts).toBe(33);
    expect(summary.totalSales).toBe(382);
  });

  it('saves and retrieves shop settings cleanly', async () => {
    await initDatabase();
    const current = await getShopSettings();
    const saved = await saveShopSettings({
      ...current,
      shopNameEn: 'SHREE RAM KIRANA',
      shopNameNe: 'श्री राम किराना पसल',
      address: 'Pokhara, Nepal',
      phone: '9856000000',
      panVatNumber: '601234567',
      defaultLanguage: 'ne',
      printer: {
        paperSize: '80mm',
        connectionType: 'bluetooth',
        bluetoothAddress: '00:11:22:33:44:55',
        bluetoothName: 'RPP02N',
        autoPrint: true,
      },
    });

    expect(saved.shopNameEn).toBe('SHREE RAM KIRANA');
    expect(saved.printer.paperSize).toBe('80mm');
    expect(saved.printer.autoPrint).toBe(true);

    const loaded = await getShopSettings();
    expect(loaded).toEqual(saved);
  });

  it('updates an existing bill in-place without changing id, billNumber, billSequence, createdAt, or dateKey', async () => {
    await initDatabase();
    const createdAt = new Date(2026, 11, 27, 11, 30, 0).getTime();
    const created = await createBill({
      items: [
        {
          id: 'line-a',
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
      cashReceived: 150,
      changeReturned: 50,
      language: 'en',
      createdAt,
    });

    const edited = await updateBill(created.id, {
      items: [
        {
          id: 'line-a',
          nameEn: 'Rice',
          nameNe: 'चामल',
          quantity: 2,
          quantityUnit: 'KG',
          rate: 100,
          rateUnit: 'KG',
          amount: 200,
        },
      ],
      discount: 20,
      discountType: 'amount',
      discountValue: 20,
      paymentMethod: 'CREDIT',
      customerId: 'cust-1',
      customerName: 'Sita Sharma',
      paidAmount: 50,
      language: 'en',
    });

    expect(edited.id).toBe(created.id);
    expect(edited.billNumber).toBe(created.billNumber);
    expect(edited.billSequence).toBe(created.billSequence);
    expect(edited.createdAt).toBe(created.createdAt);
    expect(edited.dateKey).toBe(created.dateKey);
    expect(typeof edited.updatedAt).toBe('number');
    expect(edited.subtotal).toBe(200);
    expect(edited.discount).toBe(20);
    expect(edited.total).toBe(180);
    expect(edited.paymentMethod).toBe('CREDIT');
    expect(edited.paidAmount).toBe(50);
    expect(edited.dueAmount).toBe(130);
    expect(edited.cashReceived).toBeUndefined();

    const allBills = await getAllBills();
    expect(allBills).toHaveLength(1);
    expect(await getLastBillSequence()).toBe(1);
    expect(allBills[0].total).toBe(180);
  });
});
