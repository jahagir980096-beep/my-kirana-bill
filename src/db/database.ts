import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Bill,
  BillLineItem,
  DailySalesSummary,
  GroceryItem,
  Language,
  PaymentMethod,
  ShopSettings,
} from '../types';
import {
  calculateBillTotals,
  computeDailySalesSummary,
  roundCurrency,
} from '../utils/calculator';
import { formatBillNumber, toLocalDateKey } from '../utils/formatters';
import { DEFAULT_GROCERY_ITEMS, DEFAULT_SHOP_SETTINGS } from './defaultItems';

export const DB_NAME = 'my-kirana-bill-db';
export const DB_VERSION = 1;

interface MetaEntry {
  key: 'lastBillSequence' | 'seeded';
  value: number | boolean;
}

export interface KiranaBillDBSchema extends DBSchema {
  items: {
    key: string;
    value: GroceryItem;
  };
  bills: {
    key: string;
    value: Bill;
    indexes: {
      'by-dateKey': string;
      'by-billNumber': string;
      'by-createdAt': number;
    };
  };
  settings: {
    key: string;
    value: ShopSettings;
  };
  meta: {
    key: 'lastBillSequence' | 'seeded';
    value: MetaEntry;
  };
}

let dbPromise: Promise<IDBPDatabase<KiranaBillDBSchema>> | null = null;
let initPromise: Promise<void> | null = null;

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function getDatabase(): Promise<IDBPDatabase<KiranaBillDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<KiranaBillDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        // Create stores only if absent so future upgrades NEVER lose existing bills or user data
        if (!db.objectStoreNames.contains('items')) {
          db.createObjectStore('items', { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains('bills')) {
          const billStore = db.createObjectStore('bills', { keyPath: 'id' });
          billStore.createIndex('by-dateKey', 'dateKey');
          billStore.createIndex('by-billNumber', 'billNumber');
          billStore.createIndex('by-createdAt', 'createdAt');
        }

        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Initializes IndexedDB on startup:
 * - Seeds the 12 default grocery items ONLY on first run (`meta.seeded !== true`).
 * - Seeds default shop settings if missing.
 * - Initializes `lastBillSequence` to 0 if missing.
 * - NEVER creates dummy bills and NEVER deletes existing bills.
 */
export async function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const db = await getDatabase();
      const tx = db.transaction(['items', 'settings', 'meta'], 'readwrite');
      const itemsStore = tx.objectStore('items');
      const settingsStore = tx.objectStore('settings');
      const metaStore = tx.objectStore('meta');

      const seededEntry = await metaStore.get('seeded');
      if (!seededEntry || seededEntry.value !== true) {
        const baseNow = Date.now();
        for (let i = 0; i < DEFAULT_GROCERY_ITEMS.length; i += 1) {
          const item = DEFAULT_GROCERY_ITEMS[i];
          const existing = await itemsStore.get(item.id);
          if (!existing) {
            const record: GroceryItem = {
              id: item.id,
              nameEn: item.nameEn,
              nameNe: item.nameNe,
              price: roundCurrency(item.price),
              unit: item.unit,
              createdAt: baseNow + i,
              updatedAt: baseNow + i,
            };
            await itemsStore.put(record);
          }
        }
        await metaStore.put({ key: 'seeded', value: true });
      }

      const seqEntry = await metaStore.get('lastBillSequence');
      if (!seqEntry || typeof seqEntry.value !== 'number') {
        await metaStore.put({ key: 'lastBillSequence', value: 0 });
      }

      const existingSettings = await settingsStore.get('shop_settings');
      if (!existingSettings) {
        await settingsStore.put({
          ...DEFAULT_SHOP_SETTINGS,
          printer: { ...DEFAULT_SHOP_SETTINGS.printer },
        });
      }

      await tx.done;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function getAllItems(): Promise<GroceryItem[]> {
  await initDatabase();
  const db = await getDatabase();
  const items = await db.getAll('items');
  return items.sort((a, b) => a.createdAt - b.createdAt || a.nameEn.localeCompare(b.nameEn));
}

export async function saveItem(
  item: Omit<GroceryItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<GroceryItem> {
  await initDatabase();
  const db = await getDatabase();
  const now = Date.now();

  const existing = item.id ? await db.get('items', item.id) : undefined;
  const trimmedBarcode = item.barcode?.trim();

  const record: GroceryItem = {
    id: existing ? existing.id : item.id || generateId('item'),
    nameEn: item.nameEn.trim(),
    nameNe: item.nameNe.trim(),
    price: roundCurrency(Math.max(0, item.price)),
    unit: item.unit,
    ...(trimmedBarcode ? { barcode: trimmedBarcode } : {}),
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };

  await db.put('items', record);
  return record;
}

export async function deleteItem(id: string): Promise<void> {
  await initDatabase();
  const db = await getDatabase();
  await db.delete('items', id);
}

export interface CreateBillInput {
  items: BillLineItem[];
  discount: number;
  discountType?: 'amount' | 'percent';
  discountValue?: number;
  paymentMethod: PaymentMethod;
  customerName?: string;
  customerPhone?: string;
  language: Language;
  createdAt?: number;
}

export async function createBill(input: CreateBillInput): Promise<Bill> {
  if (!input.items || input.items.length === 0) {
    throw new Error('Cannot create a bill with no items.');
  }

  await initDatabase();
  const db = await getDatabase();

  const normalizedItems: BillLineItem[] = input.items.map((line) => ({
    id: line.id || generateId('line'),
    ...(line.itemId ? { itemId: line.itemId } : {}),
    nameEn: line.nameEn.trim(),
    nameNe: line.nameNe.trim(),
    quantity: line.quantity,
    quantityUnit: line.quantityUnit,
    rate: roundCurrency(line.rate),
    rateUnit: line.rateUnit,
    amount: roundCurrency(line.amount),
    ...(line.isCustom ? { isCustom: true } : {}),
  }));

  const effectiveDiscountType = input.discountType ?? 'amount';
  const effectiveDiscountValue =
    input.discountValue !== undefined ? input.discountValue : input.discount;

  const { subtotal, discount, total } = calculateBillTotals(
    normalizedItems,
    effectiveDiscountValue,
    effectiveDiscountType,
  );

  const createdAt = input.createdAt ?? Date.now();
  const dateKey = toLocalDateKey(createdAt);
  const trimmedCustomerName = input.customerName?.trim();
  const trimmedCustomerPhone = input.customerPhone?.trim();

  const tx = db.transaction(['bills', 'meta'], 'readwrite');
  const billsStore = tx.objectStore('bills');
  const metaStore = tx.objectStore('meta');

  const seqEntry = await metaStore.get('lastBillSequence');
  const currentSeq =
    seqEntry && typeof seqEntry.value === 'number' && Number.isFinite(seqEntry.value)
      ? seqEntry.value
      : 0;
  const nextSeq = currentSeq + 1;
  const billNumber = formatBillNumber(nextSeq);

  const bill: Bill = {
    id: generateId('bill'),
    billNumber,
    billSequence: nextSeq,
    createdAt,
    dateKey,
    items: normalizedItems,
    subtotal,
    discount,
    ...(input.discountType ? { discountType: input.discountType } : {}),
    ...(input.discountValue !== undefined ? { discountValue: input.discountValue } : {}),
    total,
    paymentMethod: input.paymentMethod,
    ...(trimmedCustomerName ? { customerName: trimmedCustomerName } : {}),
    ...(trimmedCustomerPhone ? { customerPhone: trimmedCustomerPhone } : {}),
    language: input.language,
  };

  await billsStore.add(bill);
  await metaStore.put({ key: 'lastBillSequence', value: nextSeq });
  await tx.done;

  return bill;
}

function sortBillsNewestFirst(bills: Bill[]): Bill[] {
  return bills.sort(
    (a, b) => b.createdAt - a.createdAt || b.billSequence - a.billSequence,
  );
}

export async function getAllBills(): Promise<Bill[]> {
  await initDatabase();
  const db = await getDatabase();
  const bills = await db.getAll('bills');
  return sortBillsNewestFirst(bills);
}

export async function getBillById(id: string): Promise<Bill | undefined> {
  await initDatabase();
  const db = await getDatabase();
  return db.get('bills', id);
}

export async function getBillsByDate(dateKey: string): Promise<Bill[]> {
  await initDatabase();
  const db = await getDatabase();
  const bills = await db.getAllFromIndex('bills', 'by-dateKey', dateKey);
  return sortBillsNewestFirst(bills);
}

export async function getDailySalesSummary(dateKey: string): Promise<DailySalesSummary> {
  const bills = await getBillsByDate(dateKey);
  return computeDailySalesSummary(bills, dateKey);
}

export async function getShopSettings(): Promise<ShopSettings> {
  await initDatabase();
  const db = await getDatabase();
  const stored = await db.get('settings', 'shop_settings');
  if (!stored) {
    return {
      ...DEFAULT_SHOP_SETTINGS,
      printer: { ...DEFAULT_SHOP_SETTINGS.printer },
    };
  }
  return {
    ...DEFAULT_SHOP_SETTINGS,
    ...stored,
    id: 'shop_settings',
    currency: 'NPR',
    printer: {
      ...DEFAULT_SHOP_SETTINGS.printer,
      ...(stored.printer ?? {}),
    },
  };
}

export async function saveShopSettings(settings: ShopSettings): Promise<ShopSettings> {
  await initDatabase();
  const db = await getDatabase();
  const normalized: ShopSettings = {
    id: 'shop_settings',
    shopNameEn: settings.shopNameEn.trim() || DEFAULT_SHOP_SETTINGS.shopNameEn,
    shopNameNe: settings.shopNameNe.trim(),
    address: settings.address.trim(),
    phone: settings.phone.trim(),
    panVatNumber: settings.panVatNumber.trim(),
    currency: 'NPR',
    defaultLanguage: settings.defaultLanguage === 'ne' ? 'ne' : 'en',
    printer: {
      paperSize: settings.printer?.paperSize === '80mm' ? '80mm' : '58mm',
      connectionType:
        settings.printer?.connectionType === 'bluetooth' ||
        settings.printer?.connectionType === 'network'
          ? settings.printer.connectionType
          : 'browser',
      ...(settings.printer?.bluetoothAddress
        ? { bluetoothAddress: settings.printer.bluetoothAddress.trim() }
        : {}),
      ...(settings.printer?.bluetoothName
        ? { bluetoothName: settings.printer.bluetoothName.trim() }
        : {}),
      ...(settings.printer?.networkHost
        ? { networkHost: settings.printer.networkHost.trim() }
        : {}),
      ...(settings.printer?.networkPort !== undefined &&
      Number.isFinite(settings.printer.networkPort)
        ? { networkPort: settings.printer.networkPort }
        : {}),
      autoPrint: Boolean(settings.printer?.autoPrint),
    },
  };

  await db.put('settings', normalized);
  return normalized;
}

export async function getLastBillSequence(): Promise<number> {
  await initDatabase();
  const db = await getDatabase();
  const entry = await db.get('meta', 'lastBillSequence');
  return entry && typeof entry.value === 'number' && Number.isFinite(entry.value)
    ? entry.value
    : 0;
}

/**
 * Test-only helper that closes and deletes the IndexedDB database cleanly.
 */
export async function resetDatabaseForTests(): Promise<void> {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // ignore close errors during reset
    }
  }
  dbPromise = null;
  initPromise = null;
  await deleteDB(DB_NAME);
}
