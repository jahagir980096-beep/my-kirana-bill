import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Bill,
  BillLineItem,
  Customer,
  CustomerPayment,
  DailySalesSummary,
  GroceryItem,
  Language,
  PaymentMethod,
  ShopSettings,
} from '../types';
import {
  calculateBillTotalsWithTax,
  computeDailySalesSummary,
  roundCurrency,
} from '../utils/calculator';
import { formatBillNumber, toLocalDateKey } from '../utils/formatters';
import { DEFAULT_GROCERY_ITEMS, DEFAULT_SHOP_SETTINGS } from './defaultItems';

export const DB_NAME = 'my-kirana-bill-db';
export const DB_VERSION = 2;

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
  customers: {
    key: string;
    value: Customer;
    indexes: {
      'by-nameEn': string;
      'by-phone': string;
    };
  };
  customerPayments: {
    key: string;
    value: CustomerPayment;
    indexes: {
      'by-customerId': string;
      'by-dateKey': string;
    };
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

        if (!db.objectStoreNames.contains('customers')) {
          const customerStore = db.createObjectStore('customers', { keyPath: 'id' });
          customerStore.createIndex('by-nameEn', 'nameEn');
          customerStore.createIndex('by-phone', 'phone');
        }

        if (!db.objectStoreNames.contains('customerPayments')) {
          const paymentStore = db.createObjectStore('customerPayments', { keyPath: 'id' });
          paymentStore.createIndex('by-customerId', 'customerId');
          paymentStore.createIndex('by-dateKey', 'dateKey');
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

const DEFAULT_ITEM_ID_SET = new Set(DEFAULT_GROCERY_ITEMS.map((item) => item.id));

export async function getAllItems(): Promise<GroceryItem[]> {
  await initDatabase();
  const db = await getDatabase();
  const items = await db.getAll('items');
  // Put user-added items at the very top (newest first) so newly added items
  // immediately appear at the top of Manage Items & New Bill, followed by
  // default seeded items in their original order.
  return items.sort((a, b) => {
    const aIsDefault = DEFAULT_ITEM_ID_SET.has(a.id);
    const bIsDefault = DEFAULT_ITEM_ID_SET.has(b.id);
    if (aIsDefault !== bIsDefault) {
      return aIsDefault ? 1 : -1;
    }
    if (!aIsDefault && !bIsDefault) {
      return b.createdAt - a.createdAt || a.nameEn.localeCompare(b.nameEn);
    }
    return a.createdAt - b.createdAt || a.nameEn.localeCompare(b.nameEn);
  });
}

export async function saveItem(
  item: Omit<GroceryItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<GroceryItem> {
  await initDatabase();
  const db = await getDatabase();
  const now = Date.now();

  const existing = item.id ? await db.get('items', item.id) : undefined;
  const trimmedBarcode = item.barcode?.trim();

  const ppb =
    item.unit === 'Box' &&
    typeof item.piecesPerBox === 'number' &&
    Number.isFinite(item.piecesPerBox) &&
    item.piecesPerBox > 0
      ? Math.round(item.piecesPerBox)
      : undefined;
  const pp =
    item.unit === 'Box' &&
    typeof item.piecePrice === 'number' &&
    Number.isFinite(item.piecePrice) &&
    item.piecePrice > 0
      ? roundCurrency(item.piecePrice)
      : undefined;
  const cp =
    typeof item.costPrice === 'number' &&
    Number.isFinite(item.costPrice) &&
    item.costPrice > 0
      ? roundCurrency(item.costPrice)
      : undefined;

  const record: GroceryItem = {
    id: existing ? existing.id : item.id || generateId('item'),
    nameEn: item.nameEn.trim(),
    nameNe: item.nameNe.trim(),
    price: roundCurrency(Math.max(0, item.price)),
    unit: item.unit,
    ...(ppb ? { piecesPerBox: ppb } : {}),
    ...(pp ? { piecePrice: pp } : {}),
    ...(cp ? { costPrice: cp } : {}),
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
  vatEnabled?: boolean;
  vatRate?: number;
  roundToWhole?: boolean;
  paymentMethod: PaymentMethod;
  customerId?: string;
  paidAmount?: number;
  cashReceived?: number;
  changeReturned?: number;
  receivedCurrency?: 'NPR' | 'INR';
  receivedInrAmount?: number;
  exchangeBatta?: number;
  customerName?: string;
  customerPhone?: string;
  customerPanVat?: string;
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
    ...(line.piecesPerBox && line.piecesPerBox > 0
      ? { piecesPerBox: Math.round(line.piecesPerBox) }
      : {}),
    amount: roundCurrency(line.amount),
    ...(line.isCustom ? { isCustom: true } : {}),
  }));

  const effectiveDiscountType = input.discountType ?? 'amount';
  const effectiveDiscountValue =
    input.discountValue !== undefined ? input.discountValue : input.discount;

  const vatEnabled = Boolean(input.vatEnabled);
  const vatRate = vatEnabled ? (input.vatRate ?? 13) : 0;
  const calc = calculateBillTotalsWithTax(
    normalizedItems,
    effectiveDiscountValue,
    effectiveDiscountType,
    vatEnabled,
    vatRate,
    Boolean(input.roundToWhole),
  );

  const createdAt = input.createdAt ?? Date.now();
  const dateKey = toLocalDateKey(createdAt);
  const trimmedCustomerName = input.customerName?.trim();
  const trimmedCustomerPhone = input.customerPhone?.trim();
  const trimmedCustomerPanVat = input.customerPanVat?.trim();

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

  const trimmedCustomerId = input.customerId?.trim();
  const isCredit = input.paymentMethod === 'CREDIT';
  const paidAmount = isCredit
    ? roundCurrency(
        Math.max(
          0,
          Math.min(
            calc.total,
            typeof input.paidAmount === 'number' && Number.isFinite(input.paidAmount)
              ? input.paidAmount
              : 0,
          ),
        ),
      )
    : undefined;
  const dueAmount = isCredit
    ? roundCurrency(Math.max(0, calc.total - (paidAmount ?? 0)))
    : undefined;

  const hasCashReceived =
    !isCredit &&
    typeof input.cashReceived === 'number' &&
    Number.isFinite(input.cashReceived) &&
    input.cashReceived > 0;
  const normalizedCashReceived = hasCashReceived
    ? roundCurrency(input.cashReceived!)
    : undefined;
  const normalizedChangeReturned = hasCashReceived
    ? roundCurrency(
        typeof input.changeReturned === 'number' && Number.isFinite(input.changeReturned)
          ? Math.max(0, input.changeReturned)
          : Math.max(0, (normalizedCashReceived ?? 0) - calc.total),
      )
    : undefined;
  const normalizedReceivedCurrency =
    hasCashReceived && (input.receivedCurrency === 'INR' || input.receivedCurrency === 'NPR')
      ? input.receivedCurrency
      : undefined;
  const normalizedReceivedInr =
    normalizedReceivedCurrency === 'INR' &&
    typeof input.receivedInrAmount === 'number' &&
    Number.isFinite(input.receivedInrAmount) &&
    input.receivedInrAmount > 0
      ? roundCurrency(input.receivedInrAmount)
      : undefined;
  const normalizedExchangeBatta =
    normalizedReceivedCurrency === 'INR' &&
    typeof input.exchangeBatta === 'number' &&
    Number.isFinite(input.exchangeBatta)
      ? roundCurrency(input.exchangeBatta)
      : undefined;

  const bill: Bill = {
    id: generateId('bill'),
    billNumber,
    billSequence: nextSeq,
    createdAt,
    dateKey,
    items: normalizedItems,
    subtotal: calc.subtotal,
    discount: calc.discount,
    ...(input.discountType ? { discountType: input.discountType } : {}),
    ...(input.discountValue !== undefined ? { discountValue: input.discountValue } : {}),
    ...(vatEnabled
      ? {
          vatEnabled: true,
          vatRate: calc.vatRate,
          taxableAmount: calc.taxableAmount,
          vatAmount: calc.vatAmount,
        }
      : {}),
    ...(calc.roundOff !== 0 ? { roundOff: calc.roundOff } : {}),
    total: calc.total,
    paymentMethod: input.paymentMethod,
    ...(trimmedCustomerId ? { customerId: trimmedCustomerId } : {}),
    ...(isCredit ? { paidAmount, dueAmount } : {}),
    ...(normalizedCashReceived !== undefined
      ? {
          cashReceived: normalizedCashReceived,
          changeReturned: normalizedChangeReturned ?? 0,
        }
      : {}),
    ...(normalizedReceivedCurrency ? { receivedCurrency: normalizedReceivedCurrency } : {}),
    ...(normalizedReceivedInr !== undefined
      ? { receivedInrAmount: normalizedReceivedInr }
      : {}),
    ...(normalizedExchangeBatta !== undefined
      ? { exchangeBatta: normalizedExchangeBatta }
      : {}),
    ...(trimmedCustomerName ? { customerName: trimmedCustomerName } : {}),
    ...(trimmedCustomerPhone ? { customerPhone: trimmedCustomerPhone } : {}),
    ...(trimmedCustomerPanVat ? { customerPanVat: trimmedCustomerPanVat } : {}),
    language: input.language,
  };

  await billsStore.add(bill);
  await metaStore.put({ key: 'lastBillSequence', value: nextSeq });
  await tx.done;

  return bill;
}

/**
 * Safely updates an existing saved bill IN-PLACE:
 * - Strictly preserves id, billNumber, billSequence, createdAt, and dateKey.
 * - Sets updatedAt so offline backups and Shop Wi-Fi sync keep the edited version.
 * - Recalculates subtotal, discount, VAT, roundOff, total, credit paid/due, and cash change.
 * - NEVER deletes bills or alters bill numbering sequence.
 */
export async function updateBill(
  billId: string,
  input: CreateBillInput,
): Promise<Bill> {
  if (!billId || !billId.trim()) {
    throw new Error('Bill ID is required to update a bill.');
  }
  if (!input.items || input.items.length === 0) {
    throw new Error('Cannot save an edited bill with no items.');
  }

  await initDatabase();
  const db = await getDatabase();
  const existing = await db.get('bills', billId);
  if (!existing) {
    throw new Error('Original bill not found.');
  }

  const normalizedItems: BillLineItem[] = input.items.map((line) => ({
    id: line.id || generateId('line'),
    ...(line.itemId ? { itemId: line.itemId } : {}),
    nameEn: line.nameEn.trim(),
    nameNe: line.nameNe.trim(),
    quantity: line.quantity,
    quantityUnit: line.quantityUnit,
    rate: roundCurrency(line.rate),
    rateUnit: line.rateUnit,
    ...(line.piecesPerBox && line.piecesPerBox > 0
      ? { piecesPerBox: Math.round(line.piecesPerBox) }
      : {}),
    amount: roundCurrency(line.amount),
    ...(line.isCustom ? { isCustom: true } : {}),
  }));

  const effectiveDiscountType = input.discountType ?? 'amount';
  const effectiveDiscountValue =
    input.discountValue !== undefined ? input.discountValue : input.discount;

  const vatEnabled = Boolean(input.vatEnabled);
  const vatRate = vatEnabled ? (input.vatRate ?? 13) : 0;
  const calc = calculateBillTotalsWithTax(
    normalizedItems,
    effectiveDiscountValue,
    effectiveDiscountType,
    vatEnabled,
    vatRate,
    Boolean(input.roundToWhole),
  );

  const trimmedCustomerId = input.customerId?.trim();
  const trimmedCustomerName = input.customerName?.trim();
  const trimmedCustomerPhone = input.customerPhone?.trim();
  const trimmedCustomerPanVat = input.customerPanVat?.trim();
  const isCredit = input.paymentMethod === 'CREDIT';

  const paidAmount = isCredit
    ? roundCurrency(
        Math.max(
          0,
          Math.min(
            calc.total,
            typeof input.paidAmount === 'number' && Number.isFinite(input.paidAmount)
              ? input.paidAmount
              : 0,
          ),
        ),
      )
    : undefined;
  const dueAmount = isCredit
    ? roundCurrency(Math.max(0, calc.total - (paidAmount ?? 0)))
    : undefined;

  const hasCashReceived =
    !isCredit &&
    typeof input.cashReceived === 'number' &&
    Number.isFinite(input.cashReceived) &&
    input.cashReceived > 0;
  const normalizedCashReceived = hasCashReceived
    ? roundCurrency(input.cashReceived!)
    : undefined;
  const normalizedChangeReturned = hasCashReceived
    ? roundCurrency(
        typeof input.changeReturned === 'number' && Number.isFinite(input.changeReturned)
          ? Math.max(0, input.changeReturned)
          : Math.max(0, (normalizedCashReceived ?? 0) - calc.total),
      )
    : undefined;
  const normalizedReceivedCurrency =
    hasCashReceived && (input.receivedCurrency === 'INR' || input.receivedCurrency === 'NPR')
      ? input.receivedCurrency
      : undefined;
  const normalizedReceivedInr =
    normalizedReceivedCurrency === 'INR' &&
    typeof input.receivedInrAmount === 'number' &&
    Number.isFinite(input.receivedInrAmount) &&
    input.receivedInrAmount > 0
      ? roundCurrency(input.receivedInrAmount)
      : undefined;
  const normalizedExchangeBatta =
    normalizedReceivedCurrency === 'INR' &&
    typeof input.exchangeBatta === 'number' &&
    Number.isFinite(input.exchangeBatta)
      ? roundCurrency(input.exchangeBatta)
      : undefined;

  const updatedBill: Bill = {
    id: existing.id,
    billNumber: existing.billNumber,
    billSequence: existing.billSequence,
    createdAt: existing.createdAt,
    updatedAt: Math.max(Date.now(), (existing.updatedAt ?? 0) + 1),
    dateKey: existing.dateKey,
    items: normalizedItems,
    subtotal: calc.subtotal,
    discount: calc.discount,
    ...(input.discountType ? { discountType: input.discountType } : {}),
    ...(input.discountValue !== undefined ? { discountValue: input.discountValue } : {}),
    ...(vatEnabled
      ? {
          vatEnabled: true,
          vatRate: calc.vatRate,
          taxableAmount: calc.taxableAmount,
          vatAmount: calc.vatAmount,
        }
      : {}),
    ...(calc.roundOff !== 0 ? { roundOff: calc.roundOff } : {}),
    total: calc.total,
    paymentMethod: input.paymentMethod,
    ...(trimmedCustomerId ? { customerId: trimmedCustomerId } : {}),
    ...(isCredit ? { paidAmount, dueAmount } : {}),
    ...(normalizedCashReceived !== undefined
      ? {
          cashReceived: normalizedCashReceived,
          changeReturned: normalizedChangeReturned ?? 0,
        }
      : {}),
    ...(normalizedReceivedCurrency ? { receivedCurrency: normalizedReceivedCurrency } : {}),
    ...(normalizedReceivedInr !== undefined
      ? { receivedInrAmount: normalizedReceivedInr }
      : {}),
    ...(normalizedExchangeBatta !== undefined
      ? { exchangeBatta: normalizedExchangeBatta }
      : {}),
    ...(trimmedCustomerName ? { customerName: trimmedCustomerName } : {}),
    ...(trimmedCustomerPhone ? { customerPhone: trimmedCustomerPhone } : {}),
    ...(trimmedCustomerPanVat ? { customerPanVat: trimmedCustomerPanVat } : {}),
    language: input.language,
  };

  await db.put('bills', updatedBill);
  return updatedBill;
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
  const trimmedAddressNe = settings.addressNe?.trim();
  const trimmedProprietorName = settings.proprietorName?.trim();
  const rawPaperSize = settings.printer?.paperSize;
  const paperSize =
    rawPaperSize === '80mm' || rawPaperSize === 'A4' ? rawPaperSize : '58mm';

  const normalized: ShopSettings = {
    id: 'shop_settings',
    shopNameEn: settings.shopNameEn.trim() || DEFAULT_SHOP_SETTINGS.shopNameEn,
    shopNameNe: settings.shopNameNe.trim(),
    address: settings.address.trim(),
    ...(trimmedAddressNe ? { addressNe: trimmedAddressNe } : {}),
    phone: settings.phone.trim(),
    panVatNumber: settings.panVatNumber.trim(),
    ...(trimmedProprietorName ? { proprietorName: trimmedProprietorName } : {}),
    currency: 'NPR',
    defaultLanguage: settings.defaultLanguage === 'ne' ? 'ne' : 'en',
    ...(settings.defaultVatEnabled ? { defaultVatEnabled: true } : {}),
    printer: {
      paperSize,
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
    updatedAt: Date.now(),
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

// ---------------------------------------------------------------------------
// Customer Accounts & Credit / Udhar Payments (ग्राहक बाँकी खाता)
// ---------------------------------------------------------------------------

export async function getAllCustomers(): Promise<Customer[]> {
  await initDatabase();
  const db = await getDatabase();
  const list = await db.getAll('customers');
  return list.sort((a, b) => a.nameEn.localeCompare(b.nameEn) || a.createdAt - b.createdAt);
}

export async function saveCustomer(
  customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<Customer> {
  await initDatabase();
  const db = await getDatabase();
  const now = Date.now();
  const existing = customer.id ? await db.get('customers', customer.id) : undefined;

  const trimmedEn = customer.nameEn.trim();
  const trimmedNe = customer.nameNe.trim();
  const trimmedPhone = customer.phone?.trim();
  const trimmedAddress = customer.address?.trim();
  const trimmedPanVat = customer.panVat?.trim();
  const trimmedNote = customer.note?.trim();

  if (!trimmedEn && !trimmedNe) {
    throw new Error('Customer name is required.');
  }

  const record: Customer = {
    id: existing ? existing.id : customer.id || generateId('cust'),
    nameEn: trimmedEn || trimmedNe,
    nameNe: trimmedNe,
    ...(trimmedPhone ? { phone: trimmedPhone } : {}),
    ...(trimmedAddress ? { address: trimmedAddress } : {}),
    ...(trimmedPanVat ? { panVat: trimmedPanVat } : {}),
    ...(trimmedNote ? { note: trimmedNote } : {}),
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };

  await db.put('customers', record);
  return record;
}

export async function getAllCustomerPayments(): Promise<CustomerPayment[]> {
  await initDatabase();
  const db = await getDatabase();
  const list = await db.getAll('customerPayments');
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getPaymentsByCustomer(customerId: string): Promise<CustomerPayment[]> {
  await initDatabase();
  const db = await getDatabase();
  const list = await db.getAllFromIndex('customerPayments', 'by-customerId', customerId);
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export interface AddCustomerPaymentInput {
  customerId: string;
  amount: number;
  method: 'CASH' | 'QR' | 'CARD' | 'OTHER';
  note?: string;
  createdAt?: number;
}

export async function addCustomerPayment(
  input: AddCustomerPaymentInput,
): Promise<CustomerPayment> {
  if (!input.customerId?.trim()) {
    throw new Error('Customer is required for recording a payment.');
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  await initDatabase();
  const db = await getDatabase();
  const createdAt = input.createdAt ?? Date.now();
  const trimmedNote = input.note?.trim();

  const record: CustomerPayment = {
    id: generateId('cpay'),
    customerId: input.customerId.trim(),
    amount: roundCurrency(input.amount),
    method: input.method,
    dateKey: toLocalDateKey(createdAt),
    createdAt,
    ...(trimmedNote ? { note: trimmedNote } : {}),
  };

  await db.put('customerPayments', record);
  return record;
}

export async function deleteCustomerPayment(id: string): Promise<void> {
  await initDatabase();
  const db = await getDatabase();
  await db.delete('customerPayments', id);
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
