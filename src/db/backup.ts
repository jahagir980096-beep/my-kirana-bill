import type {
  BackupPayload,
  Bill,
  BillLineItem,
  Customer,
  CustomerPayment,
  GroceryItem,
  PaymentMethod,
  ShopSettings,
  UnitType,
} from '../types';
import { roundCurrency } from '../utils/calculator';
import { DEFAULT_SHOP_SETTINGS } from './defaultItems';
import {
  getAllBills,
  getAllCustomerPayments,
  getAllCustomers,
  getAllItems,
  getDatabase,
  getLastBillSequence,
  getShopSettings,
  initDatabase,
} from './database';

const VALID_UNITS = new Set<UnitType>(['KG', 'Gram', 'Liter', 'ML', 'Piece', 'Packet', 'Box']);
const VALID_PAYMENTS = new Set<PaymentMethod>(['CASH', 'QR', 'CARD', 'OTHER', 'CREDIT']);
const VALID_PAYMENT_RECEIPTS = new Set<'CASH' | 'QR' | 'CARD' | 'OTHER'>([
  'CASH',
  'QR',
  'CARD',
  'OTHER',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateItem(raw: unknown, index: number): GroceryItem {
  if (!isRecord(raw)) {
    throw new Error(`Invalid backup: item at index ${index} is not an object.`);
  }
  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new Error(`Invalid backup: item at index ${index} is missing a valid id.`);
  }
  if (typeof raw.nameEn !== 'string') {
    throw new Error(`Invalid backup: item at index ${index} is missing nameEn.`);
  }
  if (typeof raw.nameNe !== 'string') {
    throw new Error(`Invalid backup: item at index ${index} is missing nameNe.`);
  }
  if (typeof raw.price !== 'number' || !Number.isFinite(raw.price) || raw.price < 0) {
    throw new Error(`Invalid backup: item at index ${index} has an invalid price.`);
  }
  if (typeof raw.unit !== 'string' || !VALID_UNITS.has(raw.unit as UnitType)) {
    throw new Error(`Invalid backup: item at index ${index} has an unsupported unit.`);
  }

  const now = Date.now();
  return {
    id: raw.id.trim(),
    nameEn: raw.nameEn.trim(),
    nameNe: raw.nameNe.trim(),
    price: roundCurrency(raw.price),
    unit: raw.unit as UnitType,
    ...(typeof raw.piecesPerBox === 'number' && Number.isFinite(raw.piecesPerBox) && raw.piecesPerBox > 0
      ? { piecesPerBox: Math.round(raw.piecesPerBox) }
      : {}),
    ...(typeof raw.piecePrice === 'number' && Number.isFinite(raw.piecePrice) && raw.piecePrice > 0
      ? { piecePrice: roundCurrency(raw.piecePrice) }
      : {}),
    ...(typeof raw.costPrice === 'number' && Number.isFinite(raw.costPrice) && raw.costPrice > 0
      ? { costPrice: roundCurrency(raw.costPrice) }
      : {}),
    ...(typeof raw.barcode === 'string' && raw.barcode.trim()
      ? { barcode: raw.barcode.trim() }
      : {}),
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  };
}

function validateLineItem(raw: unknown, billIndex: number, lineIndex: number): BillLineItem {
  if (!isRecord(raw)) {
    throw new Error(
      `Invalid backup: bill #${billIndex} line item #${lineIndex} is not an object.`,
    );
  }
  if (
    typeof raw.quantity !== 'number' ||
    !Number.isFinite(raw.quantity) ||
    typeof raw.rate !== 'number' ||
    !Number.isFinite(raw.rate) ||
    typeof raw.amount !== 'number' ||
    !Number.isFinite(raw.amount)
  ) {
    throw new Error(
      `Invalid backup: bill #${billIndex} line item #${lineIndex} has invalid numeric values.`,
    );
  }
  if (
    typeof raw.quantityUnit !== 'string' ||
    !VALID_UNITS.has(raw.quantityUnit as UnitType) ||
    typeof raw.rateUnit !== 'string' ||
    !VALID_UNITS.has(raw.rateUnit as UnitType)
  ) {
    throw new Error(
      `Invalid backup: bill #${billIndex} line item #${lineIndex} has invalid unit types.`,
    );
  }

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `line-${billIndex}-${lineIndex}`,
    ...(typeof raw.itemId === 'string' && raw.itemId.trim() ? { itemId: raw.itemId.trim() } : {}),
    nameEn: typeof raw.nameEn === 'string' ? raw.nameEn : '',
    nameNe: typeof raw.nameNe === 'string' ? raw.nameNe : '',
    quantity: raw.quantity,
    quantityUnit: raw.quantityUnit as UnitType,
    rate: roundCurrency(raw.rate),
    rateUnit: raw.rateUnit as UnitType,
    ...(typeof raw.piecesPerBox === 'number' && Number.isFinite(raw.piecesPerBox) && raw.piecesPerBox > 0
      ? { piecesPerBox: Math.round(raw.piecesPerBox) }
      : {}),
    amount: roundCurrency(raw.amount),
    ...(raw.isCustom === true ? { isCustom: true } : {}),
  };
}

function validateBill(raw: unknown, index: number): Bill {
  if (!isRecord(raw)) {
    throw new Error(`Invalid backup: bill at index ${index} is not an object.`);
  }
  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new Error(`Invalid backup: bill at index ${index} is missing id.`);
  }
  if (typeof raw.billNumber !== 'string' || !raw.billNumber.trim()) {
    throw new Error(`Invalid backup: bill at index ${index} is missing billNumber.`);
  }
  if (
    typeof raw.billSequence !== 'number' ||
    !Number.isFinite(raw.billSequence) ||
    raw.billSequence < 0
  ) {
    throw new Error(`Invalid backup: bill at index ${index} has invalid billSequence.`);
  }
  if (typeof raw.createdAt !== 'number' || !Number.isFinite(raw.createdAt)) {
    throw new Error(`Invalid backup: bill at index ${index} has invalid createdAt.`);
  }
  if (typeof raw.dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.dateKey)) {
    throw new Error(`Invalid backup: bill at index ${index} has invalid dateKey.`);
  }
  if (!Array.isArray(raw.items)) {
    throw new Error(`Invalid backup: bill at index ${index} is missing items array.`);
  }
  if (
    typeof raw.subtotal !== 'number' ||
    !Number.isFinite(raw.subtotal) ||
    typeof raw.discount !== 'number' ||
    !Number.isFinite(raw.discount) ||
    typeof raw.total !== 'number' ||
    !Number.isFinite(raw.total)
  ) {
    throw new Error(`Invalid backup: bill at index ${index} has invalid totals.`);
  }
  if (
    typeof raw.paymentMethod !== 'string' ||
    !VALID_PAYMENTS.has(raw.paymentMethod as PaymentMethod)
  ) {
    throw new Error(`Invalid backup: bill at index ${index} has invalid paymentMethod.`);
  }

  return {
    id: raw.id.trim(),
    billNumber: raw.billNumber.trim(),
    billSequence: Math.floor(raw.billSequence),
    createdAt: raw.createdAt,
    ...(typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
      ? { updatedAt: raw.updatedAt }
      : {}),
    dateKey: raw.dateKey,
    items: raw.items.map((line, lineIndex) => validateLineItem(line, index, lineIndex)),
    subtotal: roundCurrency(raw.subtotal),
    discount: roundCurrency(raw.discount),
    ...(raw.discountType === 'amount' || raw.discountType === 'percent'
      ? { discountType: raw.discountType }
      : {}),
    ...(typeof raw.discountValue === 'number' && Number.isFinite(raw.discountValue)
      ? { discountValue: raw.discountValue }
      : {}),
    ...(raw.vatEnabled === true
      ? {
          vatEnabled: true,
          vatRate:
            typeof raw.vatRate === 'number' && Number.isFinite(raw.vatRate)
              ? raw.vatRate
              : 13,
          taxableAmount:
            typeof raw.taxableAmount === 'number' && Number.isFinite(raw.taxableAmount)
              ? roundCurrency(raw.taxableAmount)
              : 0,
          vatAmount:
            typeof raw.vatAmount === 'number' && Number.isFinite(raw.vatAmount)
              ? roundCurrency(raw.vatAmount)
              : 0,
        }
      : {}),
    ...(typeof raw.roundOff === 'number' && Number.isFinite(raw.roundOff) && raw.roundOff !== 0
      ? { roundOff: roundCurrency(raw.roundOff) }
      : {}),
    total: roundCurrency(raw.total),
    paymentMethod: raw.paymentMethod as PaymentMethod,
    ...(typeof raw.customerId === 'string' && raw.customerId.trim()
      ? { customerId: raw.customerId.trim() }
      : {}),
    ...(typeof raw.paidAmount === 'number' && Number.isFinite(raw.paidAmount)
      ? { paidAmount: roundCurrency(raw.paidAmount) }
      : {}),
    ...(typeof raw.dueAmount === 'number' && Number.isFinite(raw.dueAmount)
      ? { dueAmount: roundCurrency(raw.dueAmount) }
      : {}),
    ...(typeof raw.cashReceived === 'number' && Number.isFinite(raw.cashReceived) && raw.cashReceived > 0
      ? { cashReceived: roundCurrency(raw.cashReceived) }
      : {}),
    ...(typeof raw.changeReturned === 'number' && Number.isFinite(raw.changeReturned) && raw.changeReturned >= 0
      ? { changeReturned: roundCurrency(raw.changeReturned) }
      : {}),
    ...(raw.receivedCurrency === 'NPR' || raw.receivedCurrency === 'INR'
      ? { receivedCurrency: raw.receivedCurrency }
      : {}),
    ...(typeof raw.receivedInrAmount === 'number' &&
    Number.isFinite(raw.receivedInrAmount) &&
    raw.receivedInrAmount > 0
      ? { receivedInrAmount: roundCurrency(raw.receivedInrAmount) }
      : {}),
    ...(typeof raw.exchangeBatta === 'number' && Number.isFinite(raw.exchangeBatta)
      ? { exchangeBatta: roundCurrency(raw.exchangeBatta) }
      : {}),
    ...(typeof raw.customerName === 'string' && raw.customerName.trim()
      ? { customerName: raw.customerName.trim() }
      : {}),
    ...(typeof raw.customerPhone === 'string' && raw.customerPhone.trim()
      ? { customerPhone: raw.customerPhone.trim() }
      : {}),
    ...(typeof raw.customerPanVat === 'string' && raw.customerPanVat.trim()
      ? { customerPanVat: raw.customerPanVat.trim() }
      : {}),
    language: raw.language === 'ne' ? 'ne' : 'en',
  };
}

function validateCustomer(raw: unknown, index: number): Customer {
  if (!isRecord(raw)) {
    throw new Error(`Invalid backup: customer at index ${index} is not an object.`);
  }
  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new Error(`Invalid backup: customer at index ${index} is missing id.`);
  }
  const now = Date.now();
  const nameEn = typeof raw.nameEn === 'string' ? raw.nameEn.trim() : '';
  const nameNe = typeof raw.nameNe === 'string' ? raw.nameNe.trim() : '';
  return {
    id: raw.id.trim(),
    nameEn: nameEn || nameNe || 'Customer',
    nameNe,
    ...(typeof raw.phone === 'string' && raw.phone.trim() ? { phone: raw.phone.trim() } : {}),
    ...(typeof raw.address === 'string' && raw.address.trim()
      ? { address: raw.address.trim() }
      : {}),
    ...(typeof raw.panVat === 'string' && raw.panVat.trim()
      ? { panVat: raw.panVat.trim() }
      : {}),
    ...(typeof raw.note === 'string' && raw.note.trim() ? { note: raw.note.trim() } : {}),
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  };
}

function validateCustomerPayment(raw: unknown, index: number): CustomerPayment {
  if (!isRecord(raw)) {
    throw new Error(`Invalid backup: customer payment at index ${index} is not an object.`);
  }
  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new Error(`Invalid backup: customer payment at index ${index} is missing id.`);
  }
  if (typeof raw.customerId !== 'string' || !raw.customerId.trim()) {
    throw new Error(`Invalid backup: customer payment at index ${index} is missing customerId.`);
  }
  if (typeof raw.amount !== 'number' || !Number.isFinite(raw.amount) || raw.amount <= 0) {
    throw new Error(`Invalid backup: customer payment at index ${index} has invalid amount.`);
  }
  const now = Date.now();
  const methodRaw = typeof raw.method === 'string' ? raw.method : 'CASH';
  const method = VALID_PAYMENT_RECEIPTS.has(methodRaw as 'CASH' | 'QR' | 'CARD' | 'OTHER')
    ? (methodRaw as 'CASH' | 'QR' | 'CARD' | 'OTHER')
    : 'CASH';
  const dateKey =
    typeof raw.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dateKey)
      ? raw.dateKey
      : new Date(now).toISOString().slice(0, 10);
  return {
    id: raw.id.trim(),
    customerId: raw.customerId.trim(),
    amount: roundCurrency(raw.amount),
    method,
    dateKey,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    ...(typeof raw.note === 'string' && raw.note.trim() ? { note: raw.note.trim() } : {}),
  };
}

function validateSettings(raw: unknown): ShopSettings {
  if (!isRecord(raw)) {
    throw new Error('Invalid backup: missing settings object.');
  }
  const rawPrinter = isRecord(raw.printer) ? raw.printer : {};
  const rawAddressNe =
    typeof raw.addressNe === 'string' ? raw.addressNe.trim() : '';
  const rawProprietorName =
    typeof raw.proprietorName === 'string' ? raw.proprietorName.trim() : '';
  return {
    id: 'shop_settings',
    shopNameEn:
      typeof raw.shopNameEn === 'string' && raw.shopNameEn.trim()
        ? raw.shopNameEn.trim()
        : DEFAULT_SHOP_SETTINGS.shopNameEn,
    shopNameNe: typeof raw.shopNameNe === 'string' ? raw.shopNameNe.trim() : '',
    address: typeof raw.address === 'string' ? raw.address.trim() : '',
    ...(rawAddressNe ? { addressNe: rawAddressNe } : {}),
    phone: typeof raw.phone === 'string' ? raw.phone.trim() : '',
    panVatNumber: typeof raw.panVatNumber === 'string' ? raw.panVatNumber.trim() : '',
    ...(rawProprietorName ? { proprietorName: rawProprietorName } : {}),
    currency: 'NPR',
    defaultLanguage: raw.defaultLanguage === 'ne' ? 'ne' : 'en',
    ...(raw.defaultVatEnabled === true ? { defaultVatEnabled: true } : {}),
    printer: {
      paperSize:
        rawPrinter.paperSize === '80mm' || rawPrinter.paperSize === 'A4'
          ? rawPrinter.paperSize
          : '58mm',
      connectionType:
        rawPrinter.connectionType === 'bluetooth' || rawPrinter.connectionType === 'network'
          ? rawPrinter.connectionType
          : 'browser',
      ...(typeof rawPrinter.bluetoothAddress === 'string' && rawPrinter.bluetoothAddress.trim()
        ? { bluetoothAddress: rawPrinter.bluetoothAddress.trim() }
        : {}),
      ...(typeof rawPrinter.bluetoothName === 'string' && rawPrinter.bluetoothName.trim()
        ? { bluetoothName: rawPrinter.bluetoothName.trim() }
        : {}),
      ...(typeof rawPrinter.networkHost === 'string' && rawPrinter.networkHost.trim()
        ? { networkHost: rawPrinter.networkHost.trim() }
        : {}),
      ...(typeof rawPrinter.networkPort === 'number' && Number.isFinite(rawPrinter.networkPort)
        ? { networkPort: rawPrinter.networkPort }
        : {}),
      autoPrint: Boolean(rawPrinter.autoPrint),
    },
    ...(typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
      ? { updatedAt: raw.updatedAt }
      : {}),
  };
}

/**
 * Exports all settings, grocery items, bills, and sequence counter as pretty JSON.
 */
export async function exportBackupJson(): Promise<string> {
  await initDatabase();
  const [settings, items, bills, customers, customerPayments, lastBillSequence] =
    await Promise.all([
      getShopSettings(),
      getAllItems(),
      getAllBills(),
      getAllCustomers(),
      getAllCustomerPayments(),
      getLastBillSequence(),
    ]);

  const payload: BackupPayload = {
    app: 'MY_KIRANA_BILL',
    version: 2,
    exportedAt: new Date().toISOString(),
    settings,
    items,
    bills,
    customers,
    customerPayments,
    lastBillSequence,
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates a MY KIRANA BILL JSON backup string.
 * Throws a descriptive Error if the file is malformed or incompatible.
 */
export function parseAndValidateBackup(jsonString: string): BackupPayload {
  let parsed: unknown;
  try {
    const cleaned = jsonString.replace(/^\uFEFF/, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('Invalid backup file: could not parse JSON.');
  }

  if (!isRecord(parsed)) {
    throw new Error('Invalid backup file: expected a JSON object.');
  }
  if (parsed.app !== 'MY_KIRANA_BILL') {
    throw new Error(
      'Invalid backup file: this file is not a MY KIRANA BILL backup (missing app identifier).',
    );
  }
  if (typeof parsed.version !== 'number' || !Number.isFinite(parsed.version) || parsed.version < 1) {
    throw new Error('Invalid backup file: invalid or missing version.');
  }
  if (!Array.isArray(parsed.items)) {
    throw new Error('Invalid backup file: missing items array.');
  }
  if (!Array.isArray(parsed.bills)) {
    throw new Error('Invalid backup file: missing bills array.');
  }
  if (
    typeof parsed.lastBillSequence !== 'number' ||
    !Number.isFinite(parsed.lastBillSequence) ||
    parsed.lastBillSequence < 0
  ) {
    throw new Error('Invalid backup file: invalid lastBillSequence.');
  }

  const settings = validateSettings(parsed.settings);
  const items = parsed.items.map((item, idx) => validateItem(item, idx));
  const bills = parsed.bills.map((bill, idx) => validateBill(bill, idx));
  const customers = Array.isArray(parsed.customers)
    ? parsed.customers.map((c, idx) => validateCustomer(c, idx))
    : [];
  const customerPayments = Array.isArray(parsed.customerPayments)
    ? parsed.customerPayments.map((p, idx) => validateCustomerPayment(p, idx))
    : [];

  return {
    app: 'MY_KIRANA_BILL',
    version: parsed.version,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    settings,
    items,
    bills,
    ...(customers.length > 0 ? { customers } : {}),
    ...(customerPayments.length > 0 ? { customerPayments } : {}),
    lastBillSequence: Math.floor(parsed.lastBillSequence),
  };
}

function isUnconfiguredPlaceholderSettings(settings: ShopSettings | undefined): boolean {
  if (!settings) return true;
  const name = (settings.shopNameEn || '').trim().toUpperCase();
  const phone = (settings.phone || '').trim();
  const pan = (settings.panVatNumber || '').trim();
  const address = (settings.address || '').trim();
  return (name === '' || name === 'MY KIRANA STORE') && !phone && !pan && !address;
}

function areSettingsEqual(a: ShopSettings | undefined, b: ShopSettings): boolean {
  if (!a) return false;
  return (
    a.shopNameEn === b.shopNameEn &&
    a.shopNameNe === b.shopNameNe &&
    a.address === b.address &&
    (a.addressNe ?? '') === (b.addressNe ?? '') &&
    a.phone === b.phone &&
    a.panVatNumber === b.panVatNumber &&
    (a.proprietorName ?? '') === (b.proprietorName ?? '') &&
    a.defaultLanguage === b.defaultLanguage &&
    Boolean(a.defaultVatEnabled) === Boolean(b.defaultVatEnabled) &&
    a.printer.paperSize === b.printer.paperSize &&
    a.printer.connectionType === b.printer.connectionType &&
    Boolean(a.printer.autoPrint) === Boolean(b.printer.autoPrint) &&
    (a.printer.bluetoothAddress ?? '') === (b.printer.bluetoothAddress ?? '') &&
    (a.printer.networkHost ?? '') === (b.printer.networkHost ?? '') &&
    (a.printer.networkPort ?? 0) === (b.printer.networkPort ?? 0)
  );
}

/**
 * Restores a validated JSON backup into IndexedDB.
 * ALWAYS preserves all existing bills (merges by bill id and billNumber so no old bills are ever lost).
 * In 'merge' mode, never overwrites newer local settings, items, or customers with stale copies.
 */
export async function restoreBackupJson(
  jsonString: string,
  mode: 'merge' | 'replace_items_keep_bills' = 'merge',
): Promise<{
  itemsRestored: number;
  billsRestored: number;
  billsPreserved: number;
  settingsUpdated: boolean;
  hasChanges: boolean;
}> {
  const backup = parseAndValidateBackup(jsonString);
  await initDatabase();
  const db = await getDatabase();

  const tx = db.transaction(
    ['items', 'bills', 'settings', 'meta', 'customers', 'customerPayments'],
    'readwrite',
  );
  const itemsStore = tx.objectStore('items');
  const billsStore = tx.objectStore('bills');
  const settingsStore = tx.objectStore('settings');
  const metaStore = tx.objectStore('meta');
  const customersStore = tx.objectStore('customers');
  const paymentsStore = tx.objectStore('customerPayments');

  // 1. Update shop settings safely — never let older sync/backup overwrite newer local edits
  const existingSettings = await settingsStore.get('shop_settings');
  let settingsUpdated = false;
  if (mode === 'replace_items_keep_bills' || !existingSettings) {
    if (!areSettingsEqual(existingSettings, backup.settings)) {
      settingsUpdated = true;
    }
    await settingsStore.put(backup.settings);
  } else {
    const existingIsDefault = isUnconfiguredPlaceholderSettings(existingSettings);
    const incomingIsDefault = isUnconfiguredPlaceholderSettings(backup.settings);
    const existingUpdatedAt = existingSettings.updatedAt ?? 0;
    const incomingUpdatedAt = backup.settings.updatedAt ?? 0;

    const shouldApplyIncomingSettings =
      (existingIsDefault && !incomingIsDefault) ||
      (!incomingIsDefault && incomingUpdatedAt > existingUpdatedAt) ||
      (!incomingIsDefault && existingUpdatedAt === 0 && incomingUpdatedAt === 0);

    if (shouldApplyIncomingSettings && !areSettingsEqual(existingSettings, backup.settings)) {
      await settingsStore.put(backup.settings);
      settingsUpdated = true;
    } else if (
      shouldApplyIncomingSettings &&
      incomingUpdatedAt > existingUpdatedAt
    ) {
      await settingsStore.put(backup.settings);
    }
  }

  // 2. Restore grocery items according to mode (preserve newer local items during merge)
  let itemsChanged = 0;
  if (mode === 'replace_items_keep_bills') {
    await itemsStore.clear();
    for (const item of backup.items) {
      await itemsStore.put(item);
      itemsChanged += 1;
    }
  } else {
    const existingItems = await itemsStore.getAll();
    const existingItemById = new Map<string, GroceryItem>(existingItems.map((i) => [i.id, i]));
    for (const item of backup.items) {
      const prev = existingItemById.get(item.id);
      if (!prev) {
        await itemsStore.put(item);
        existingItemById.set(item.id, item);
        itemsChanged += 1;
      } else if ((item.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
        await itemsStore.put(item);
        existingItemById.set(item.id, item);
        itemsChanged += 1;
      }
    }
  }
  const itemsRestored = backup.items.length;

  // 3. Merge bills — NEVER delete existing bills; keep newer edited version by updatedAt
  const existingBills = await billsStore.getAll();
  const existingById = new Map<string, Bill>(existingBills.map((b) => [b.id, b]));
  const existingNumbers = new Set<string>(existingBills.map((b) => b.billNumber));
  const billsPreserved = existingBills.length;

  let maxSequence = backup.lastBillSequence;
  const currentSeqEntry = await metaStore.get('lastBillSequence');
  if (currentSeqEntry && typeof currentSeqEntry.value === 'number') {
    maxSequence = Math.max(maxSequence, currentSeqEntry.value);
  }
  for (const b of existingBills) {
    maxSequence = Math.max(maxSequence, b.billSequence);
  }

  let billsRestored = 0;
  for (const bill of backup.bills) {
    maxSequence = Math.max(maxSequence, bill.billSequence);
    const prev = existingById.get(bill.id);
    if (prev) {
      if ((bill.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
        await billsStore.put(bill);
        existingById.set(bill.id, bill);
        billsRestored += 1;
      }
      continue;
    }
    if (!existingNumbers.has(bill.billNumber)) {
      await billsStore.put(bill);
      existingById.set(bill.id, bill);
      existingNumbers.add(bill.billNumber);
      billsRestored += 1;
    }
  }

  // 4. Merge customers & payments safely (never delete existing records or overwrite newer customers)
  let customersChanged = 0;
  if (backup.customers && backup.customers.length > 0) {
    const existingCustomers = await customersStore.getAll();
    const existingCustById = new Map<string, Customer>(existingCustomers.map((c) => [c.id, c]));
    for (const cust of backup.customers) {
      const prev = existingCustById.get(cust.id);
      if (!prev || (cust.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
        await customersStore.put(cust);
        existingCustById.set(cust.id, cust);
        customersChanged += 1;
      }
    }
  }
  let paymentsChanged = 0;
  if (backup.customerPayments && backup.customerPayments.length > 0) {
    const existingPayIds = new Set((await paymentsStore.getAllKeys()) as string[]);
    for (const pay of backup.customerPayments) {
      if (!existingPayIds.has(pay.id)) {
        await paymentsStore.put(pay);
        existingPayIds.add(pay.id);
        paymentsChanged += 1;
      }
    }
  }

  // 5. Update metadata so sequence never regresses and default seed stays marked done
  await metaStore.put({ key: 'lastBillSequence', value: maxSequence });
  await metaStore.put({ key: 'seeded', value: true });

  await tx.done;

  const hasChanges =
    settingsUpdated ||
    itemsChanged > 0 ||
    billsRestored > 0 ||
    customersChanged > 0 ||
    paymentsChanged > 0;

  return {
    itemsRestored,
    billsRestored,
    billsPreserved,
    settingsUpdated,
    hasChanges,
  };
}
