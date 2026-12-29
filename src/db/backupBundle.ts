import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  BackupPayload,
  Bill,
  BillLineItem,
  Customer,
  CustomerPayment,
  DailySalesSummary,
  GroceryItem,
  PaymentMethod,
  ShopSettings,
  UnitType,
} from '../types';
import { computeDailySalesSummary, roundCurrency } from '../utils/calculator';
import { formatDateDDMMYYYY, formatTimeHHMM, toLocalDateKey } from '../utils/formatters';
import {
  exportBackupJson,
  parseAndValidateBackup,
  restoreBackupJson,
} from './backup';
import {
  getAllBills,
  getAllCustomerPayments,
  getAllCustomers,
  getAllItems,
  getLastBillSequence,
  getShopSettings,
  initDatabase,
} from './database';

export const AUTO_BACKUP_ZIP_NAME = 'my-kirana-bill-auto-backup.zip';
export const AUTO_BACKUP_EXCEL_NAME = 'my-kirana-bill-report.xlsx';
export const AUTO_BACKUP_JSON_NAME = 'backup.json';
export const EMERGENCY_LOCAL_STORAGE_KEY = 'my-kirana-bill-emergency-backup-v1';

const SYNC_DB_NAME = 'my-kirana-bill-folder-sync';
const SYNC_DB_VERSION = 2;
const MAX_ROLLING_SNAPSHOTS = 5;

interface KiranaDesktopBackupBridge {
  isDesktop?: boolean;
  openBackupFolder?: () => Promise<{ ok: boolean; backupDir?: string; error?: string }>;
  getBackupFolder?: () => Promise<{ folderPath: string; isCustom: boolean }>;
  pickBackupFolder?: () => Promise<{ cancelled: boolean; folderPath?: string; error?: string }>;
  clearCustomBackupFolder?: () => Promise<{ ok: boolean; folderPath?: string; error?: string }>;
  saveBackupFile?: (payload: {
    bytes: Uint8Array;
    defaultFilename: string;
  }) => Promise<{ ok: boolean; cancelled?: boolean; filePath?: string; error?: string }>;
  writeAutoBackup?: (payload: { json: string; zipBytes?: Uint8Array }) => Promise<{
    ok: boolean;
    backupDir?: string;
    savedAt?: number;
    error?: string;
  }>;
  readAutoBackup?: () => Promise<{ ok: boolean; json: string | null; error?: string }>;
  pullHostSyncData?: () => Promise<{ ok: boolean; json: string | null; error?: string }>;
  onBeforeClose?: (callback: () => void) => () => void;
  notifyBackupFlushed?: () => void;
}

function getDesktopBridge(): KiranaDesktopBackupBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { kiranaDesktop?: KiranaDesktopBackupBridge })
    .kiranaDesktop;
  return bridge && bridge.isDesktop ? bridge : null;
}

interface FileSystemWritableLike {
  write(data: Blob | Uint8Array | string): Promise<void>;
  close(): Promise<void>;
}

interface FileSystemFileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FileSystemWritableLike>;
}

interface FileSystemDirectoryHandleLike {
  name: string;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileSystemFileHandleLike>;
}

interface SyncDBSchema extends DBSchema {
  handles: {
    key: 'backup_folder';
    value: {
      id: 'backup_folder';
      handle: FileSystemDirectoryHandleLike;
      folderName: string;
      linkedAt: number;
      lastBackupAt?: number;
      lastRestoreAt?: number;
    };
  };
  snapshots: {
    key: 'latest_snapshot';
    value: {
      id: 'latest_snapshot';
      json: string;
      savedAt: number;
      billCount: number;
      itemCount: number;
      customerCount?: number;
      reason?: string;
    };
  };
  snapshot_history: {
    key: string;
    value: {
      id: string;
      json: string;
      savedAt: number;
      billCount: number;
      itemCount: number;
      customerCount?: number;
      reason?: string;
    };
    indexes: {
      'by-savedAt': number;
    };
  };
}

let syncDbPromise: Promise<IDBPDatabase<SyncDBSchema>> | null = null;
let folderWriteInFlight: Promise<FolderSyncResult> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let latestCachedBackupJson: string | null = null;
let isBackupDirty = false;
let activeWritesCount = 0;

function getSyncDb(): Promise<IDBPDatabase<SyncDBSchema>> {
  if (!syncDbPromise) {
    syncDbPromise = openDB<SyncDBSchema>(SYNC_DB_NAME, SYNC_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('handles')) {
          db.createObjectStore('handles', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('snapshots')) {
          db.createObjectStore('snapshots', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('snapshot_history')) {
          const hist = db.createObjectStore('snapshot_history', { keyPath: 'id' });
          hist.createIndex('by-savedAt', 'savedAt');
        }
      },
    });
  }
  return syncDbPromise;
}

export function hasActiveBackupWrite(): boolean {
  return activeWritesCount > 0 || isBackupDirty;
}

export function isCrossOriginIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.self === window.top) return false;
    // Accessing top.location.href throws SecurityError when cross-origin
    void window.top?.location.href;
    return false;
  } catch {
    return true;
  }
}

export function isIframePickerError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'IframePickerBlockedError') return true;
  const msg = err.message.toLowerCase();
  return (
    err.name === 'SecurityError' ||
    msg.includes('cross origin sub frames') ||
    msg.includes('sub frames') ||
    msg.includes('showdirectorypicker')
  );
}

export function supportsFolderAutoBackup(): boolean {
  if (typeof window === 'undefined') return false;
  if (getDesktopBridge()?.pickBackupFolder) return true;
  return typeof (window as unknown as Record<string, unknown>).showDirectoryPicker === 'function';
}

export interface FolderSyncInfo {
  folderName: string;
  linkedAt: number;
  lastBackupAt?: number;
  lastRestoreAt?: number;
  permission: 'granted' | 'prompt' | 'denied' | 'unsupported';
}

export interface FolderSyncResult {
  synced: boolean;
  folderName?: string;
  savedAt?: number;
  filename?: string;
  error?: string;
}

export interface AutoRestoreResult {
  restored: boolean;
  source?: 'folder' | 'snapshot';
  folderName?: string;
  itemsRestored: number;
  billsRestored: number;
  billsPreserved: number;
  permissionNeeded?: boolean;
  error?: string;
}

export interface LocalSnapshotInfo {
  id?: string;
  savedAt: number;
  billCount: number;
  itemCount: number;
  customerCount?: number;
  reason?: string;
}

function buildExcelWorkbookFromPayload(payload: BackupPayload): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // Aggregate overall metrics
  const totalSales = roundCurrency(
    payload.bills.reduce((sum, b) => sum + b.total, 0),
  );
  const cashSales = roundCurrency(
    payload.bills
      .filter((b) => b.paymentMethod === 'CASH')
      .reduce((sum, b) => sum + b.total, 0),
  );
  const qrSales = roundCurrency(
    payload.bills
      .filter((b) => b.paymentMethod === 'QR')
      .reduce((sum, b) => sum + b.total, 0),
  );
  const cardSales = roundCurrency(
    payload.bills
      .filter((b) => b.paymentMethod === 'CARD')
      .reduce((sum, b) => sum + b.total, 0),
  );
  const otherSales = roundCurrency(
    payload.bills
      .filter((b) => b.paymentMethod === 'OTHER')
      .reduce((sum, b) => sum + b.total, 0),
  );
  const creditSales = roundCurrency(
    payload.bills
      .filter((b) => b.paymentMethod === 'CREDIT')
      .reduce((sum, b) => sum + b.total, 0),
  );
  const totalDiscounts = roundCurrency(
    payload.bills.reduce((sum, b) => sum + b.discount, 0),
  );

  // 1. Summary Sheet
  const summaryRows = [
    { Field: 'Shop Name (English)', Value: payload.settings.shopNameEn },
    { Field: 'Shop Name (Nepali)', Value: payload.settings.shopNameNe },
    { Field: 'Address (English)', Value: payload.settings.address },
    { Field: 'Address (Nepali)', Value: payload.settings.addressNe ?? '' },
    { Field: 'Phone', Value: payload.settings.phone },
    { Field: 'PAN / VAT Number', Value: payload.settings.panVatNumber },
    { Field: 'Proprietor Name', Value: payload.settings.proprietorName ?? '' },
    { Field: 'Currency', Value: payload.settings.currency },
    { Field: 'Exported At', Value: payload.exportedAt },
    { Field: 'Total Grocery Items', Value: payload.items.length },
    { Field: 'Total Bills', Value: payload.bills.length },
    { Field: 'Last Bill Sequence', Value: payload.lastBillSequence },
    { Field: 'Total Sales (NPR)', Value: totalSales },
    { Field: 'Cash Sales (NPR)', Value: cashSales },
    { Field: 'QR Sales (NPR)', Value: qrSales },
    { Field: 'Card Sales (NPR)', Value: cardSales },
    { Field: 'Other Sales (NPR)', Value: otherSales },
    { Field: 'Credit Sales (NPR)', Value: creditSales },
    { Field: 'Total Customers', Value: payload.customers?.length ?? 0 },
    { Field: 'Total Customer Payments', Value: payload.customerPayments?.length ?? 0 },
    { Field: 'Total Discounts (NPR)', Value: totalDiscounts },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(summaryRows),
    'Summary',
  );

  // 2. Bills Sheet
  const billRows = payload.bills.map((b) => ({
    id: b.id,
    billNumber: b.billNumber,
    billSequence: b.billSequence,
    dateKey: b.dateKey,
    date: formatDateDDMMYYYY(b.createdAt),
    time: formatTimeHHMM(b.createdAt),
    createdAt: b.createdAt,
    customerId: b.customerId ?? '',
    customerName: b.customerName ?? '',
    customerPhone: b.customerPhone ?? '',
    customerPanVat: b.customerPanVat ?? '',
    paidAmount: b.paidAmount ?? (b.paymentMethod === 'CREDIT' ? 0 : b.total),
    dueAmount: b.dueAmount ?? (b.paymentMethod === 'CREDIT' ? b.total : 0),
    itemCount: b.items.length,
    subtotal: b.subtotal,
    discount: b.discount,
    discountType: b.discountType ?? 'amount',
    discountValue: b.discountValue ?? b.discount,
    vatEnabled: Boolean(b.vatEnabled),
    vatRate: b.vatRate ?? 0,
    taxableAmount: b.taxableAmount ?? 0,
    vatAmount: b.vatAmount ?? 0,
    roundOff: b.roundOff ?? 0,
    total: b.total,
    paymentMethod: b.paymentMethod,
    language: b.language,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      billRows.length > 0
        ? billRows
        : [
            {
              id: '',
              billNumber: '',
              billSequence: '',
              dateKey: '',
              date: '',
              time: '',
              createdAt: '',
              customerName: '',
              customerPhone: '',
              itemCount: '',
              subtotal: '',
              discount: '',
              discountType: '',
              discountValue: '',
              total: '',
              paymentMethod: '',
              language: '',
            },
          ],
    ),
    'Bills',
  );

  // 3. Bill Items Sheet
  const billItemRows: Array<Record<string, string | number | boolean>> = [];
  for (const b of payload.bills) {
    for (const line of b.items) {
      billItemRows.push({
        billId: b.id,
        billNumber: b.billNumber,
        dateKey: b.dateKey,
        lineId: line.id,
        itemId: line.itemId ?? '',
        nameEn: line.nameEn,
        nameNe: line.nameNe,
        quantity: line.quantity,
        quantityUnit: line.quantityUnit,
        rate: line.rate,
        rateUnit: line.rateUnit,
        amount: line.amount,
        isCustom: Boolean(line.isCustom),
      });
    }
  }
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      billItemRows.length > 0
        ? billItemRows
        : [
            {
              billId: '',
              billNumber: '',
              dateKey: '',
              lineId: '',
              itemId: '',
              nameEn: '',
              nameNe: '',
              quantity: '',
              quantityUnit: '',
              rate: '',
              rateUnit: '',
              amount: '',
              isCustom: '',
            },
          ],
    ),
    'Bill_Items',
  );

  // 4. Items Catalog Sheet
  const itemRows = payload.items.map((item) => ({
    id: item.id,
    nameEn: item.nameEn,
    nameNe: item.nameNe,
    price: item.price,
    unit: item.unit,
    piecesPerBox: item.piecesPerBox ?? '',
    piecePrice: item.piecePrice ?? '',
    costPrice: item.costPrice ?? '',
    barcode: item.barcode ?? '',
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      itemRows.length > 0
        ? itemRows
        : [
            {
              id: '',
              nameEn: '',
              nameNe: '',
              price: '',
              unit: '',
              barcode: '',
              createdAt: '',
              updatedAt: '',
            },
          ],
    ),
    'Items',
  );

  // 5. Shop Settings Sheet
  const settingsRows = [
    { Key: 'shopNameEn', Value: payload.settings.shopNameEn },
    { Key: 'shopNameNe', Value: payload.settings.shopNameNe },
    { Key: 'address', Value: payload.settings.address },
    { Key: 'addressNe', Value: payload.settings.addressNe ?? '' },
    { Key: 'phone', Value: payload.settings.phone },
    { Key: 'panVatNumber', Value: payload.settings.panVatNumber },
    { Key: 'proprietorName', Value: payload.settings.proprietorName ?? '' },
    { Key: 'defaultLanguage', Value: payload.settings.defaultLanguage },
    { Key: 'defaultVatEnabled', Value: String(Boolean(payload.settings.defaultVatEnabled)) },
    { Key: 'paperSize', Value: payload.settings.printer.paperSize },
    { Key: 'connectionType', Value: payload.settings.printer.connectionType },
    { Key: 'autoPrint', Value: String(payload.settings.printer.autoPrint) },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(settingsRows),
    'Shop_Settings',
  );

  // 6. Customers Sheet
  const customerRows = (payload.customers ?? []).map((c) => ({
    id: c.id,
    nameEn: c.nameEn,
    nameNe: c.nameNe,
    phone: c.phone ?? '',
    address: c.address ?? '',
    panVat: c.panVat ?? '',
    note: c.note ?? '',
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      customerRows.length > 0
        ? customerRows
        : [{ id: '', nameEn: '', nameNe: '', phone: '', address: '', panVat: '', note: '', createdAt: '', updatedAt: '' }],
    ),
    'Customers',
  );

  // 7. Customer Payments Sheet
  const paymentRows = (payload.customerPayments ?? []).map((p) => ({
    id: p.id,
    customerId: p.customerId,
    amount: p.amount,
    method: p.method,
    dateKey: p.dateKey,
    createdAt: p.createdAt,
    note: p.note ?? '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      paymentRows.length > 0
        ? paymentRows
        : [{ id: '', customerId: '', amount: '', method: '', dateKey: '', createdAt: '', note: '' }],
    ),
    'Customer_Payments',
  );

  return wb;
}

export async function getCurrentBackupPayload(): Promise<BackupPayload> {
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
  return {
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
}

export async function buildBackupExcelBytes(
  payload?: BackupPayload,
): Promise<{ bytes: Uint8Array; filename: string }> {
  const data = payload ?? (await getCurrentBackupPayload());
  const wb = buildExcelWorkbookFromPayload(data);
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return {
    bytes: new Uint8Array(out),
    filename: `my-kirana-bill-backup-${toLocalDateKey()}.xlsx`,
  };
}

export async function buildBackupZipBundle(payload?: BackupPayload): Promise<{
  blob: Blob;
  bytes: Uint8Array;
  filename: string;
  json: string;
  excelBytes: Uint8Array;
}> {
  const data = payload ?? (await getCurrentBackupPayload());
  const json = JSON.stringify(data, null, 2);
  const wb = buildExcelWorkbookFromPayload(data);
  const excelOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const excelBytes = new Uint8Array(excelOut);

  const zip = new JSZip();
  zip.file(AUTO_BACKUP_JSON_NAME, json);
  zip.file(AUTO_BACKUP_EXCEL_NAME, excelBytes);
  zip.file(
    'README.txt',
    [
      'MY KIRANA BILL — Complete Backup Archive',
      `Exported: ${data.exportedAt}`,
      `Shop: ${data.settings.shopNameEn} (${data.settings.shopNameNe})`,
      `Items: ${data.items.length}`,
      `Bills: ${data.bills.length}`,
      '',
      'Files inside this ZIP:',
      '- backup.json : Full lossless data backup (used for instant restore)',
      '- my-kirana-bill-report.xlsx : Excel report (Summary, Bills, Bill_Items, Items, Shop_Settings)',
      '',
      'Restore directly inside Shop Settings -> Restore Backup (accepts .zip, .json, or .xlsx).',
    ].join('\n'),
  );

  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const arrayBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(arrayBuffer).set(bytes);
  const blob = new Blob([arrayBuffer], { type: 'application/zip' });
  return {
    blob,
    bytes,
    filename: `my-kirana-bill-backup-${toLocalDateKey()}.zip`,
    json,
    excelBytes,
  };
}

export function triggerDownload(blob: Blob, filename: string): void {
  const desktop = getDesktopBridge();
  if (desktop?.saveBackupFile) {
    void blob
      .arrayBuffer()
      .then((buf) =>
        desktop.saveBackupFile!({
          bytes: new Uint8Array(buf),
          defaultFilename: filename,
        }),
      )
      .catch(() => {
        // Fallback to standard browser download if IPC save fails
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
      });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Delay revoking Blob URL so Electron/Safari/mobile download managers finish reading it
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

export async function exportDailySalesExcelFile(
  bills: Bill[],
  dateKey: string,
  settings: ShopSettings,
): Promise<string> {
  const summary: DailySalesSummary = computeDailySalesSummary(bills, dateKey);
  const wb = XLSX.utils.book_new();

  const summarySheet = [
    { Field: 'Shop', Value: `${settings.shopNameEn} ${settings.shopNameNe ? `(${settings.shopNameNe})` : ''}`.trim() },
    { Field: 'Date', Value: dateKey },
    { Field: 'Total Bills', Value: summary.totalBills },
    { Field: 'Total Sales (NPR)', Value: summary.totalSales },
    { Field: 'Cash Sales (NPR)', Value: summary.cashSales },
    { Field: 'QR Sales (NPR)', Value: summary.qrSales },
    { Field: 'Card Sales (NPR)', Value: summary.cardSales },
    { Field: 'Other Sales (NPR)', Value: summary.otherSales },
    { Field: 'Total Discounts (NPR)', Value: summary.totalDiscounts },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summarySheet), 'Daily_Summary');

  const billsSheet = summary.bills.map((b) => ({
    'Bill No': b.billNumber,
    Date: formatDateDDMMYYYY(b.createdAt),
    Time: formatTimeHHMM(b.createdAt),
    Customer: b.customerName ?? '',
    Phone: b.customerPhone ?? '',
    Items: b.items.length,
    Subtotal: b.subtotal,
    Discount: b.discount,
    Total: b.total,
    Payment: b.paymentMethod,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(billsSheet), 'Bills');

  const lineRows: Array<Record<string, string | number>> = [];
  for (const b of summary.bills) {
    for (const line of b.items) {
      lineRows.push({
        'Bill No': b.billNumber,
        'Item (EN)': line.nameEn,
        'Item (NE)': line.nameNe,
        Qty: line.quantity,
        Unit: line.quantityUnit,
        Rate: line.rate,
        'Rate Unit': line.rateUnit,
        Amount: line.amount,
      });
    }
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lineRows), 'Bill_Items');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const filename = `daily-sales-${dateKey}.xlsx`;
  triggerDownload(
    new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename,
  );
  return filename;
}

const VALID_UNITS = new Set<UnitType>(['KG', 'Gram', 'Liter', 'ML', 'Piece', 'Packet', 'Box']);
const VALID_PAYMENTS = new Set<PaymentMethod>(['CASH', 'QR', 'CARD', 'OTHER', 'CREDIT']);

function parseExcelBytesToBackupJson(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  return (async () => {
    const wb = XLSX.read(bytes, { type: 'array' });
    const currentSettings = await getShopSettings();
    const currentSeq = await getLastBillSequence();

    // Parse settings sheet if available
    const settings: ShopSettings = {
      ...currentSettings,
      printer: { ...currentSettings.printer },
    };
    const settingsSheet = wb.Sheets['Shop_Settings'];
    if (settingsSheet) {
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(settingsSheet);
      for (const row of rows) {
        const key = String(row.Key ?? '').trim();
        const val = String(row.Value ?? '').trim();
        if (!key) continue;
        if (key === 'shopNameEn' && val) settings.shopNameEn = val;
        if (key === 'shopNameNe') settings.shopNameNe = val;
        if (key === 'address') settings.address = val;
        if (key === 'addressNe' && val) settings.addressNe = val;
        if (key === 'phone') settings.phone = val;
        if (key === 'panVatNumber') settings.panVatNumber = val;
        if (key === 'proprietorName' && val) settings.proprietorName = val;
        if (key === 'defaultLanguage' && (val === 'en' || val === 'ne')) {
          settings.defaultLanguage = val;
        }
        if (key === 'defaultVatEnabled') {
          settings.defaultVatEnabled = val === 'true';
        }
        if (
          key === 'paperSize' &&
          (val === '58mm' || val === '80mm' || val === 'A4')
        ) {
          settings.printer.paperSize = val;
        }
        if (
          key === 'connectionType' &&
          (val === 'browser' || val === 'bluetooth' || val === 'network')
        ) {
          settings.printer.connectionType = val;
        }
        if (key === 'autoPrint') {
          settings.printer.autoPrint = val === 'true';
        }
      }
    }

    // Parse Items sheet
    const items: GroceryItem[] = [];
    const itemsSheet = wb.Sheets['Items'];
    if (itemsSheet) {
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(itemsSheet);
      for (const row of rows) {
        const id = String(row.id ?? '').trim();
        if (!id) continue;
        const unitRaw = String(row.unit ?? 'KG').trim() as UnitType;
        const price = Number(row.price);
        if (!Number.isFinite(price) || price < 0) continue;
        const now = Date.now();
        items.push({
          id,
          nameEn: String(row.nameEn ?? '').trim() || String(row.nameNe ?? '').trim(),
          nameNe: String(row.nameNe ?? '').trim(),
          price: roundCurrency(price),
          unit: VALID_UNITS.has(unitRaw) ? unitRaw : 'KG',
          ...(Number(row.piecesPerBox) > 0
            ? { piecesPerBox: Math.round(Number(row.piecesPerBox)) }
            : {}),
          ...(Number(row.piecePrice) > 0
            ? { piecePrice: roundCurrency(Number(row.piecePrice)) }
            : {}),
          ...(Number(row.costPrice) > 0
            ? { costPrice: roundCurrency(Number(row.costPrice)) }
            : {}),
          ...(String(row.barcode ?? '').trim()
            ? { barcode: String(row.barcode).trim() }
            : {}),
          createdAt: Number(row.createdAt) || now,
          updatedAt: Number(row.updatedAt) || now,
        });
      }
    }

    // Parse Bill_Items sheet grouped by billId
    const linesByBill = new Map<string, BillLineItem[]>();
    const billItemsSheet = wb.Sheets['Bill_Items'];
    if (billItemsSheet) {
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(billItemsSheet);
      rows.forEach((row, idx) => {
        const billId = String(row.billId ?? '').trim();
        if (!billId) return;
        const qUnit = String(row.quantityUnit ?? 'Piece').trim() as UnitType;
        const rUnit = String(row.rateUnit ?? 'Piece').trim() as UnitType;
        const line: BillLineItem = {
          id: String(row.lineId ?? `line-${idx}`).trim() || `line-${idx}`,
          ...(String(row.itemId ?? '').trim()
            ? { itemId: String(row.itemId).trim() }
            : {}),
          nameEn: String(row.nameEn ?? ''),
          nameNe: String(row.nameNe ?? ''),
          quantity: Number(row.quantity) || 0,
          quantityUnit: VALID_UNITS.has(qUnit) ? qUnit : 'Piece',
          rate: roundCurrency(Number(row.rate) || 0),
          rateUnit: VALID_UNITS.has(rUnit) ? rUnit : 'Piece',
          amount: roundCurrency(Number(row.amount) || 0),
          ...(row.isCustom === true || String(row.isCustom) === 'true'
            ? { isCustom: true }
            : {}),
        };
        const arr = linesByBill.get(billId) ?? [];
        arr.push(line);
        linesByBill.set(billId, arr);
      });
    }

    // Parse Bills sheet
    const bills: Bill[] = [];
    let maxSeq = currentSeq;
    const billsSheet = wb.Sheets['Bills'];
    if (billsSheet) {
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(billsSheet);
      for (const row of rows) {
        const id = String(row.id ?? '').trim();
        const billNumber = String(row.billNumber ?? '').trim();
        const dateKey = String(row.dateKey ?? '').trim();
        if (!id || !billNumber || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
        const seq = Math.max(0, Math.floor(Number(row.billSequence) || 0));
        maxSeq = Math.max(maxSeq, seq);
        const paymentRaw = String(row.paymentMethod ?? 'CASH').trim() as PaymentMethod;
        bills.push({
          id,
          billNumber,
          billSequence: seq,
          createdAt: Number(row.createdAt) || Date.now(),
          dateKey,
          items: linesByBill.get(id) ?? [],
          subtotal: roundCurrency(Number(row.subtotal) || 0),
          discount: roundCurrency(Number(row.discount) || 0),
          discountType: row.discountType === 'percent' ? 'percent' : 'amount',
          discountValue: Number(row.discountValue) || 0,
          ...(row.vatEnabled === true || String(row.vatEnabled) === 'true'
            ? {
                vatEnabled: true,
                vatRate: Number(row.vatRate) || 13,
                taxableAmount: roundCurrency(Number(row.taxableAmount) || 0),
                vatAmount: roundCurrency(Number(row.vatAmount) || 0),
              }
            : {}),
          ...(Number(row.roundOff) ? { roundOff: roundCurrency(Number(row.roundOff)) } : {}),
          total: roundCurrency(Number(row.total) || 0),
          paymentMethod: VALID_PAYMENTS.has(paymentRaw) ? paymentRaw : 'CASH',
          ...(String(row.customerId ?? '').trim()
            ? { customerId: String(row.customerId).trim() }
            : {}),
          ...(paymentRaw === 'CREDIT'
            ? {
                paidAmount: roundCurrency(Number(row.paidAmount) || 0),
                dueAmount: roundCurrency(
                  Number.isFinite(Number(row.dueAmount))
                    ? Number(row.dueAmount)
                    : Math.max(0, (Number(row.total) || 0) - (Number(row.paidAmount) || 0)),
                ),
              }
            : {}),
          ...(String(row.customerName ?? '').trim()
            ? { customerName: String(row.customerName).trim() }
            : {}),
          ...(String(row.customerPhone ?? '').trim()
            ? { customerPhone: String(row.customerPhone).trim() }
            : {}),
          ...(String(row.customerPanVat ?? '').trim()
            ? { customerPanVat: String(row.customerPanVat).trim() }
            : {}),
          language: row.language === 'ne' ? 'ne' : 'en',
        });
      }
    }

    // Parse Customers sheet
    const customers: Customer[] = [];
    const customersSheet = wb.Sheets['Customers'];
    if (customersSheet) {
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(customersSheet);
      for (const row of rows) {
        const id = String(row.id ?? '').trim();
        if (!id) continue;
        const now = Date.now();
        const nameEn = String(row.nameEn ?? '').trim();
        const nameNe = String(row.nameNe ?? '').trim();
        customers.push({
          id,
          nameEn: nameEn || nameNe || 'Customer',
          nameNe,
          ...(String(row.phone ?? '').trim() ? { phone: String(row.phone).trim() } : {}),
          ...(String(row.address ?? '').trim() ? { address: String(row.address).trim() } : {}),
          ...(String(row.panVat ?? '').trim() ? { panVat: String(row.panVat).trim() } : {}),
          ...(String(row.note ?? '').trim() ? { note: String(row.note).trim() } : {}),
          createdAt: Number(row.createdAt) || now,
          updatedAt: Number(row.updatedAt) || now,
        });
      }
    }

    // Parse Customer_Payments sheet
    const customerPayments: CustomerPayment[] = [];
    const paymentsSheet = wb.Sheets['Customer_Payments'];
    if (paymentsSheet) {
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(paymentsSheet);
      for (const row of rows) {
        const id = String(row.id ?? '').trim();
        const customerId = String(row.customerId ?? '').trim();
        const amount = Number(row.amount);
        if (!id || !customerId || !Number.isFinite(amount) || amount <= 0) continue;
        const now = Date.now();
        const mRaw = String(row.method ?? 'CASH').trim();
        const method: CustomerPayment['method'] =
          mRaw === 'QR' || mRaw === 'CARD' || mRaw === 'OTHER' ? mRaw : 'CASH';
        const dateKey = String(row.dateKey ?? '').trim();
        customerPayments.push({
          id,
          customerId,
          amount: roundCurrency(amount),
          method,
          dateKey: /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : toLocalDateKey(now),
          createdAt: Number(row.createdAt) || now,
          ...(String(row.note ?? '').trim() ? { note: String(row.note).trim() } : {}),
        });
      }
    }

    if (items.length === 0 && bills.length === 0 && customers.length === 0) {
      throw new Error(
        'Excel file does not contain valid MY KIRANA BILL "Items" or "Bills" sheets.',
      );
    }

    const payload: BackupPayload = {
      app: 'MY_KIRANA_BILL',
      version: 2,
      exportedAt: new Date().toISOString(),
      settings,
      items,
      bills,
      ...(customers.length > 0 ? { customers } : {}),
      ...(customerPayments.length > 0 ? { customerPayments } : {}),
      lastBillSequence: maxSeq,
    };
    return JSON.stringify(payload);
  })();
}

function isIgnoredZipEntry(rawName: string): boolean {
  const normalized = rawName.replace(/\\/g, '/');
  const lower = normalized.toLowerCase();
  if (lower.startsWith('__macosx/') || lower.includes('/__macosx/')) {
    return true;
  }
  const base = normalized.split('/').pop() ?? '';
  const baseLower = base.toLowerCase();
  return (
    !base ||
    base.startsWith('._') ||
    base.startsWith('~$') ||
    baseLower === '.ds_store' ||
    baseLower === 'thumbs.db'
  );
}

function hasZipMagicBytes(data: ArrayBuffer | Uint8Array): boolean {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
  );
}

function hasJsonObjectStart(data: ArrayBuffer | Uint8Array): boolean {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const sample = bytes.subarray(0, Math.min(bytes.length, 64));
  const text = new TextDecoder('utf-8').decode(sample).replace(/^\uFEFF/, '').trimStart();
  return text.startsWith('{');
}

function isXlsxZipArchive(files: JSZip.JSZipObject[]): boolean {
  let hasContentTypes = false;
  let hasWorkbook = false;
  for (const f of files) {
    const lower = f.name.replace(/\\/g, '/').toLowerCase();
    if (lower === '[content_types].xml') hasContentTypes = true;
    if (lower === 'xl/workbook.xml') hasWorkbook = true;
  }
  return hasContentTypes && hasWorkbook;
}

function sortZipCandidates(
  files: JSZip.JSZipObject[],
  preferredExactName: string,
): JSZip.JSZipObject[] {
  const preferredLower = preferredExactName.toLowerCase();
  const score = (entry: JSZip.JSZipObject): number => {
    const norm = entry.name.replace(/\\/g, '/');
    const lower = norm.toLowerCase();
    const base = (norm.split('/').pop() ?? '').toLowerCase();
    const depth = norm.split('/').length;
    if (lower === preferredLower) return 0;
    if (base === preferredLower) return 10 + depth;
    if (base.includes('backup') || base.includes('kirana')) return 20 + depth;
    return 50 + depth;
  };
  return [...files].sort((a, b) => score(a) - score(b));
}

async function restoreFromZipBytes(
  bytes: ArrayBuffer | Uint8Array,
  mode: 'merge' | 'replace_items_keep_bills',
  depth = 0,
): Promise<{
  format: 'zip' | 'json' | 'xlsx';
  itemsRestored: number;
  billsRestored: number;
  billsPreserved: number;
}> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error(
      'Could not open ZIP file — the file may be corrupted or not a valid .zip archive.',
    );
  }

  const allFiles = Object.values(zip.files).filter(
    (entry) => !entry.dir && !isIgnoredZipEntry(entry.name),
  );

  // 1. Handle an Excel (.xlsx) workbook whose filename was saved/renamed as .zip
  if (isXlsxZipArchive(allFiles)) {
    const jsonText = await parseExcelBytesToBackupJson(bytes);
    const res = await restoreBackupJson(jsonText, mode);
    return { format: 'xlsx', ...res };
  }

  // 2. Prefer valid MY KIRANA BILL backup.json anywhere inside the ZIP (100% lossless)
  const jsonCandidates = sortZipCandidates(
    allFiles.filter((entry) => entry.name.toLowerCase().endsWith('.json')),
    AUTO_BACKUP_JSON_NAME,
  );
  for (const jsonEntry of jsonCandidates) {
    try {
      const jsonText = await jsonEntry.async('string');
      // Validate before writing so non-backup JSONs (e.g. manifest/package.json) are skipped safely
      parseAndValidateBackup(jsonText);
      const res = await restoreBackupJson(jsonText, mode);
      return { format: 'zip', ...res };
    } catch {
      // Try next candidate JSON file
    }
  }

  // 3. Check JSON stored in .txt files (e.g. backup.json.txt from WhatsApp/mobile)
  const txtCandidates = allFiles.filter((entry) => {
    const lower = entry.name.toLowerCase();
    const base = lower.split('/').pop() ?? '';
    return lower.endsWith('.txt') && base !== 'readme.txt';
  });
  for (const txtEntry of txtCandidates) {
    try {
      const text = await txtEntry.async('string');
      if (!text.replace(/^\uFEFF/, '').trimStart().startsWith('{')) continue;
      parseAndValidateBackup(text);
      const res = await restoreBackupJson(text, mode);
      return { format: 'zip', ...res };
    } catch {
      // Skip non-backup text files
    }
  }

  // 4. Fallback: restore from Excel workbook (.xlsx / .xls) anywhere inside the ZIP
  const excelCandidates = sortZipCandidates(
    allFiles.filter((entry) => /\.xlsx?$/i.test(entry.name)),
    AUTO_BACKUP_EXCEL_NAME,
  );
  for (const xlsxEntry of excelCandidates) {
    try {
      const xlsxBytes = await xlsxEntry.async('uint8array');
      const jsonText = await parseExcelBytesToBackupJson(xlsxBytes);
      const res = await restoreBackupJson(jsonText, mode);
      return { format: 'zip', ...res };
    } catch {
      // Try next Excel file
    }
  }

  // 5. Fallback: unwrap nested .zip inside .zip (e.g. Google Drive or Windows folder-zipped backup)
  if (depth < 2) {
    const nestedZips = sortZipCandidates(
      allFiles.filter((entry) => entry.name.toLowerCase().endsWith('.zip')),
      AUTO_BACKUP_ZIP_NAME,
    );
    for (const nestedEntry of nestedZips) {
      try {
        const innerBytes = await nestedEntry.async('uint8array');
        return await restoreFromZipBytes(innerBytes, mode, depth + 1);
      } catch {
        // Try next nested ZIP
      }
    }
  }

  // 6. Provide a clear, actionable diagnostic message explaining why this ZIP was rejected
  if (allFiles.length === 0) {
    throw new Error('ZIP file is empty and does not contain any backup files.');
  }

  const baseNamesLower = new Set(
    allFiles.map((f) => (f.name.replace(/\\/g, '/').split('/').pop() ?? '').toLowerCase()),
  );

  const looksLikeWindowsInstallerZip = allFiles.some((f) => {
    const lower = f.name.toLowerCase();
    return lower.endsWith('.exe') || lower.endsWith('.bat') || lower.endsWith('.msi');
  });

  if (looksLikeWindowsInstallerZip) {
    throw new Error(
      'This ZIP is the Windows PC Installer (MyKiranaBill.exe), NOT a Data Backup file. Extract it on a Windows PC and run Install-MyKiranaBill.bat to install. To restore bills & items here, select a backup file created from "Download ZIP (JSON + Excel)" (e.g. my-kirana-bill-backup-YYYY-MM-DD.zip).',
    );
  }

  const looksLikeSoftwareOrSourceZip =
    baseNamesLower.has('update-manifest.json') ||
    baseNamesLower.has('package.json') ||
    (baseNamesLower.has('index.html') &&
      (baseNamesLower.has('manifest.json') ||
        allFiles.some((f) => /(^|\/)(assets|dist|src)\//i.test(f.name))));

  if (looksLikeSoftwareOrSourceZip) {
    throw new Error(
      'This ZIP is a Software Update / App Code package, not a Data Backup ZIP. Use "Offline Software Update" below for app updates, or choose a backup file from "Download ZIP (JSON + Excel)".',
    );
  }

  const preview = allFiles
    .slice(0, 5)
    .map((f) => f.name.replace(/\\/g, '/').split('/').pop() || f.name)
    .join(', ');
  const more = allFiles.length > 5 ? ` (+${allFiles.length - 5} more)` : '';
  throw new Error(
    `ZIP file does not contain a valid MY KIRANA BILL backup.json or Excel (.xlsx) file (found: ${preview}${more}). Please select a backup downloaded from "Download ZIP (JSON + Excel)".`,
  );
}

/**
 * Restores a backup from a .zip (JSON + Excel), .json, or .xlsx Blob/ArrayBuffer.
 */
export async function restoreBackupFromArrayBuffer(
  data: ArrayBuffer,
  filename: string,
  mode: 'merge' | 'replace_items_keep_bills' = 'merge',
): Promise<{
  format: 'zip' | 'json' | 'xlsx';
  itemsRestored: number;
  billsRestored: number;
  billsPreserved: number;
}> {
  const lower = filename.trim().toLowerCase();

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const jsonText = await parseExcelBytesToBackupJson(data);
    const res = await restoreBackupJson(jsonText, mode);
    return { format: 'xlsx', ...res };
  }

  // Handle .zip extension OR ZIP/XLSX magic bytes (when mobile/browser strips file extension)
  if (lower.endsWith('.zip') || hasZipMagicBytes(data)) {
    // If someone accidentally renamed a plain .json backup to .zip, restore it cleanly
    if (!hasZipMagicBytes(data) && hasJsonObjectStart(data)) {
      const jsonText = new TextDecoder('utf-8').decode(data);
      const res = await restoreBackupJson(jsonText, mode);
      return { format: 'json', ...res };
    }
    return restoreFromZipBytes(data, mode, 0);
  }

  const decoder = new TextDecoder('utf-8');
  const jsonText = decoder.decode(data);
  const res = await restoreBackupJson(jsonText, mode);
  return { format: 'json', ...res };
}

export async function restoreBackupFromFile(
  file: File,
  mode: 'merge' | 'replace_items_keep_bills' = 'merge',
): Promise<{
  format: 'zip' | 'json' | 'xlsx';
  itemsRestored: number;
  billsRestored: number;
  billsPreserved: number;
}> {
  const buffer = await file.arrayBuffer();
  return restoreBackupFromArrayBuffer(buffer, file.name, mode);
}

// ---------------------------------------------------------------------------
// Instant local snapshot + synchronous emergency crash backup (survives power cuts!)
// ---------------------------------------------------------------------------

function writeEmergencyLocalStorage(json: string): boolean {
  if (typeof window === 'undefined' || !window.localStorage) {
    return false;
  }
  try {
    window.localStorage.setItem(EMERGENCY_LOCAL_STORAGE_KEY, json);
    return true;
  } catch {
    // localStorage quota exceeded on huge datasets; IndexedDB & disk backup still protect data
    return false;
  }
}

/**
 * Synchronously writes the latest in-memory backup JSON snapshot to localStorage.
 * Designed specifically for `beforeunload` / `pagehide` / `visibilitychange` when
 * closing the app via the top-right X button (runs in <1ms with zero async gap).
 */
export function saveEmergencyBackupSync(_reason = 'app-close'): boolean {
  if (!latestCachedBackupJson) {
    return false;
  }
  return writeEmergencyLocalStorage(latestCachedBackupJson);
}

/**
 * Refreshes the in-memory cached JSON payload and immediately updates the
 * synchronous emergency recovery copy in localStorage.
 */
export async function refreshCachedBackupPayload(): Promise<BackupPayload> {
  const payload = await getCurrentBackupPayload();
  const json = JSON.stringify(payload);
  latestCachedBackupJson = json;
  writeEmergencyLocalStorage(json);
  return payload;
}

export async function saveLocalInstantSnapshot(reason = 'auto'): Promise<LocalSnapshotInfo> {
  activeWritesCount += 1;
  try {
    const payload = await getCurrentBackupPayload();
    const json = JSON.stringify(payload);
    latestCachedBackupJson = json;
    writeEmergencyLocalStorage(json);

    const savedAt = Date.now();
    const customerCount = payload.customers?.length ?? 0;
    const snapId = `snap-${savedAt}-${Math.random().toString(36).slice(2, 6)}`;

    const db = await getSyncDb();
    const tx = db.transaction(['snapshots', 'snapshot_history'], 'readwrite');
    await tx.objectStore('snapshots').put({
      id: 'latest_snapshot',
      json,
      savedAt,
      billCount: payload.bills.length,
      itemCount: payload.items.length,
      customerCount,
      reason,
    });

    const histStore = tx.objectStore('snapshot_history');
    await histStore.put({
      id: snapId,
      json,
      savedAt,
      billCount: payload.bills.length,
      itemCount: payload.items.length,
      customerCount,
      reason,
    });

    // Keep only the latest MAX_ROLLING_SNAPSHOTS entries so power loss mid-write
    // always leaves earlier intact snapshots available.
    const allHist = await histStore.index('by-savedAt').getAll();
    allHist.sort((a, b) => b.savedAt - a.savedAt);
    for (let i = MAX_ROLLING_SNAPSHOTS; i < allHist.length; i += 1) {
      await histStore.delete(allHist[i].id);
    }

    await tx.done;

    return {
      id: snapId,
      savedAt,
      billCount: payload.bills.length,
      itemCount: payload.items.length,
      customerCount,
      reason,
    };
  } finally {
    activeWritesCount = Math.max(0, activeWritesCount - 1);
  }
}

export async function listLocalSnapshotHistory(): Promise<LocalSnapshotInfo[]> {
  try {
    const db = await getSyncDb();
    const entries = await db.getAll('snapshot_history');
    return entries
      .sort((a, b) => b.savedAt - a.savedAt)
      .map((entry) => ({
        id: entry.id,
        savedAt: entry.savedAt,
        billCount: entry.billCount,
        itemCount: entry.itemCount,
        customerCount: entry.customerCount ?? 0,
        reason: entry.reason,
      }));
  } catch {
    return [];
  }
}

export async function restoreSnapshotById(id: string): Promise<{
  itemsRestored: number;
  billsRestored: number;
  billsPreserved: number;
}> {
  const db = await getSyncDb();
  const entry = await db.get('snapshot_history', id);
  if (!entry) {
    throw new Error('Snapshot not found.');
  }
  return restoreBackupJson(entry.json, 'merge');
}

export async function getLocalInstantSnapshotInfo(): Promise<LocalSnapshotInfo | null> {
  try {
    const db = await getSyncDb();
    const entry = await db.get('snapshots', 'latest_snapshot');
    if (!entry) return null;
    return {
      savedAt: entry.savedAt,
      billCount: entry.billCount,
      itemCount: entry.itemCount,
      customerCount: entry.customerCount ?? 0,
      reason: entry.reason,
    };
  } catch {
    return null;
  }
}

export async function restoreFromLocalInstantSnapshot(): Promise<{
  itemsRestored: number;
  billsRestored: number;
  billsPreserved: number;
}> {
  const db = await getSyncDb();
  const entry = await db.get('snapshots', 'latest_snapshot');
  if (!entry) {
    throw new Error('No local snapshot found yet.');
  }
  return restoreBackupJson(entry.json, 'merge');
}

/**
 * Automatically checks emergency localStorage backup, latest IndexedDB snapshot,
 * and Electron disk backup on startup. If any bills/customers/payments are missing
 * from IndexedDB (e.g., after sudden power failure), safely merges them back!
 */
export async function restoreEmergencyBackupIfNeeded(): Promise<AutoRestoreResult> {
  const candidates: Array<{ source: 'snapshot' | 'folder'; json: string }> = [];

  // 1. Electron atomic disk backup (most durable on Windows desktop)
  try {
    const desktop = getDesktopBridge();
    if (desktop?.readAutoBackup) {
      const diskRes = await desktop.readAutoBackup();
      if (diskRes?.ok && diskRes.json) {
        candidates.push({ source: 'folder', json: diskRes.json });
      }
    }
  } catch {
    // ignore read error
  }

  // 2. IndexedDB latest snapshot
  try {
    const db = await getSyncDb();
    const latest = await db.get('snapshots', 'latest_snapshot');
    if (latest?.json) {
      candidates.push({ source: 'snapshot', json: latest.json });
    }
  } catch {
    // ignore read error
  }

  // 3. Synchronous localStorage emergency backup
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const emergencyJson = window.localStorage.getItem(EMERGENCY_LOCAL_STORAGE_KEY);
      if (emergencyJson) {
        candidates.push({ source: 'snapshot', json: emergencyJson });
      }
    }
  } catch {
    // ignore read error
  }

  if (candidates.length === 0) {
    return {
      restored: false,
      itemsRestored: 0,
      billsRestored: 0,
      billsPreserved: 0,
    };
  }

  const [existingBills, existingCustomers, existingPayments] = await Promise.all([
    getAllBills(),
    getAllCustomers(),
    getAllCustomerPayments(),
  ]);
  const existingBillIds = new Set(existingBills.map((b) => b.id));
  const existingBillNums = new Set(existingBills.map((b) => b.billNumber));
  const existingCustIds = new Set(existingCustomers.map((c) => c.id));
  const existingPayIds = new Set(existingPayments.map((p) => p.id));

  let totalBillsRestored = 0;
  let totalItemsRestored = 0;
  let restoredFrom: 'snapshot' | 'folder' | undefined;

  for (const cand of candidates) {
    try {
      const parsed = parseAndValidateBackup(cand.json);
      const hasMissingBill = parsed.bills.some(
        (b) => !existingBillIds.has(b.id) && !existingBillNums.has(b.billNumber),
      );
      const hasMissingCust = (parsed.customers ?? []).some(
        (c) => !existingCustIds.has(c.id),
      );
      const hasMissingPay = (parsed.customerPayments ?? []).some(
        (p) => !existingPayIds.has(p.id),
      );

      if (hasMissingBill || hasMissingCust || hasMissingPay) {
        const res = await restoreBackupJson(cand.json, 'merge');
        if (res.billsRestored > 0 || hasMissingCust || hasMissingPay) {
          totalBillsRestored += res.billsRestored;
          totalItemsRestored = Math.max(totalItemsRestored, res.itemsRestored);
          restoredFrom = restoredFrom ?? cand.source;
          parsed.bills.forEach((b) => {
            existingBillIds.add(b.id);
            existingBillNums.add(b.billNumber);
          });
          (parsed.customers ?? []).forEach((c) => existingCustIds.add(c.id));
          (parsed.customerPayments ?? []).forEach((p) => existingPayIds.add(p.id));
        }
      }
    } catch {
      // Skip corrupted snapshot candidate safely and continue to next intact snapshot
    }
  }

  return {
    restored: Boolean(restoredFrom),
    source: restoredFrom,
    itemsRestored: totalItemsRestored,
    billsRestored: totalBillsRestored,
    billsPreserved: existingBills.length,
  };
}

// ---------------------------------------------------------------------------
// Drive / Folder Auto-Backup & Auto-Restore (File System Access API)
// ---------------------------------------------------------------------------

export async function getSavedBackupFolder(): Promise<FolderSyncInfo | null> {
  const desktop = getDesktopBridge();
  if (desktop?.getBackupFolder) {
    try {
      const info = await desktop.getBackupFolder();
      if (info?.folderPath) {
        return {
          folderName: info.folderPath,
          linkedAt: Date.now(),
          permission: 'granted',
        };
      }
    } catch {
      // fall through
    }
  }
  if (!supportsFolderAutoBackup()) return null;
  try {
    const db = await getSyncDb();
    const rec = await db.get('handles', 'backup_folder');
    if (!rec) return null;
    let permission: FolderSyncInfo['permission'] = 'prompt';
    if (rec.handle.queryPermission) {
      permission = await rec.handle.queryPermission({ mode: 'readwrite' });
    }
    return {
      folderName: rec.folderName,
      linkedAt: rec.linkedAt,
      lastBackupAt: rec.lastBackupAt,
      lastRestoreAt: rec.lastRestoreAt,
      permission,
    };
  } catch {
    return null;
  }
}

export async function pickAndLinkBackupFolder(): Promise<FolderSyncInfo> {
  const desktop = getDesktopBridge();
  if (desktop?.pickBackupFolder) {
    const res = await desktop.pickBackupFolder();
    if (res.cancelled) {
      const abort = new Error('Folder selection cancelled.');
      abort.name = 'AbortError';
      throw abort;
    }
    if (res.error || !res.folderPath) {
      throw new Error(res.error || 'Could not select backup folder.');
    }
    await syncBackupToFolderNow('folder-linked');
    const now = Date.now();
    return {
      folderName: res.folderPath,
      linkedAt: now,
      lastBackupAt: now,
      permission: 'granted',
    };
  }

  if (!supportsFolderAutoBackup()) {
    throw new Error(
      'Automatic drive/folder sync requires Chrome or Edge on desktop. Use Download ZIP Backup on this device.',
    );
  }
  const picker = (window as unknown as {
    showDirectoryPicker: (options?: {
      id?: string;
      mode?: 'read' | 'readwrite';
    }) => Promise<FileSystemDirectoryHandleLike>;
  }).showDirectoryPicker;

  if (isCrossOriginIframe()) {
    const err = new Error(
      'Direct folder picking is blocked by browser security inside a preview iframe.',
    );
    err.name = 'IframePickerBlockedError';
    throw err;
  }

  let handle: FileSystemDirectoryHandleLike;
  try {
    handle = await picker({ id: 'my-kirana-bill-backup', mode: 'readwrite' });
  } catch (err) {
    if (isIframePickerError(err)) {
      const wrapped = new Error(
        'Direct folder picking is blocked by browser security inside a preview iframe.',
      );
      wrapped.name = 'IframePickerBlockedError';
      throw wrapped;
    }
    throw err;
  }
  const now = Date.now();
  const db = await getSyncDb();
  await db.put('handles', {
    id: 'backup_folder',
    handle,
    folderName: handle.name,
    linkedAt: now,
  });

  // Immediately write an instant ZIP backup (JSON + Excel) into the newly selected folder
  await syncBackupToFolderNow('folder-linked');

  return {
    folderName: handle.name,
    linkedAt: now,
    lastBackupAt: Date.now(),
    permission: 'granted',
  };
}

export async function reconnectBackupFolderPermission(): Promise<FolderSyncInfo | null> {
  if (!supportsFolderAutoBackup()) return null;
  const db = await getSyncDb();
  const rec = await db.get('handles', 'backup_folder');
  if (!rec) return null;
  let permission: FolderSyncInfo['permission'] = 'granted';
  if (rec.handle.requestPermission) {
    permission = await rec.handle.requestPermission({ mode: 'readwrite' });
  }
  return {
    folderName: rec.folderName,
    linkedAt: rec.linkedAt,
    lastBackupAt: rec.lastBackupAt,
    lastRestoreAt: rec.lastRestoreAt,
    permission,
  };
}

export async function clearSavedBackupFolder(): Promise<void> {
  const desktop = getDesktopBridge();
  if (desktop?.clearCustomBackupFolder) {
    await desktop.clearCustomBackupFolder().catch(() => {});
    return;
  }
  const db = await getSyncDb();
  await db.delete('handles', 'backup_folder');
}

export async function syncBackupToFolderNow(
  reason = 'auto',
): Promise<FolderSyncResult> {
  activeWritesCount += 1;
  try {
    // 1. Always update instant local snapshot + synchronous emergency backup first (~15ms)
    await saveLocalInstantSnapshot(reason).catch(() => {});

    // 2. If running inside Electron desktop, atomically write latest-backup.json immediately (~10ms)
    // BEFORE slower Excel/ZIP compression so clicking X always preserves the latest data.
    let desktopSynced = false;
    let desktopDir: string | undefined;
    const desktop = getDesktopBridge();
    let preparedBundle: Awaited<ReturnType<typeof buildBackupZipBundle>> | null = null;
    if (desktop?.writeAutoBackup) {
      if (latestCachedBackupJson) {
        try {
          const fastJsonRes = await desktop.writeAutoBackup({
            json: latestCachedBackupJson,
          });
          if (fastJsonRes?.ok) {
            desktopSynced = true;
            desktopDir = fastJsonRes.backupDir;
          }
        } catch {
          // continue to ZIP attempt
        }
      }
      try {
        preparedBundle = await buildBackupZipBundle();
        const diskRes = await desktop.writeAutoBackup({
          json: preparedBundle.json,
          zipBytes: preparedBundle.bytes,
        });
        if (diskRes?.ok) {
          desktopSynced = true;
          desktopDir = diskRes.backupDir;
        }
      } catch {
        // continue to linked folder sync even if desktop ZIP write fails
      }
    }

    if (!supportsFolderAutoBackup()) {
      isBackupDirty = false;
      return desktopSynced
        ? {
            synced: true,
            folderName: desktopDir || 'Desktop Backups',
            savedAt: Date.now(),
            filename: AUTO_BACKUP_ZIP_NAME,
          }
        : { synced: false, error: 'Folder sync not supported in this browser.' };
    }

    if (folderWriteInFlight) {
      return folderWriteInFlight;
    }

    folderWriteInFlight = (async (): Promise<FolderSyncResult> => {
      try {
        const db = await getSyncDb();
        const rec = await db.get('handles', 'backup_folder');
        if (!rec) {
          isBackupDirty = false;
          return desktopSynced
            ? {
                synced: true,
                folderName: desktopDir || 'Desktop Backups',
                savedAt: Date.now(),
                filename: AUTO_BACKUP_ZIP_NAME,
              }
            : { synced: false, error: 'No backup folder selected.' };
        }

        const perm = rec.handle.queryPermission
          ? await rec.handle.queryPermission({ mode: 'readwrite' })
          : 'granted';
        if (perm !== 'granted') {
          isBackupDirty = false;
          return desktopSynced
            ? {
                synced: true,
                folderName: desktopDir || 'Desktop Backups',
                savedAt: Date.now(),
                filename: AUTO_BACKUP_ZIP_NAME,
              }
            : { synced: false, error: 'Folder permission needs reconnection.' };
        }

        const bundle = preparedBundle ?? (await buildBackupZipBundle());

        // Write the combined ZIP (JSON + Excel inside one file) atomically
        const zipHandle = await rec.handle.getFileHandle(AUTO_BACKUP_ZIP_NAME, {
          create: true,
        });
        const writable = await zipHandle.createWritable();
        await writable.write(bundle.blob);
        await writable.close();

        const savedAt = Date.now();
        await db.put('handles', {
          ...rec,
          lastBackupAt: savedAt,
        });
        isBackupDirty = false;

        return {
          synced: true,
          folderName: rec.folderName,
          savedAt,
          filename: AUTO_BACKUP_ZIP_NAME,
        };
      } catch (err) {
        return {
          synced: false,
          error: err instanceof Error ? err.message : 'Auto-backup failed.',
        };
      } finally {
        folderWriteInFlight = null;
      }
    })();

    return await folderWriteInFlight;
  } finally {
    activeWritesCount = Math.max(0, activeWritesCount - 1);
  }
}

/**
 * Immediately flushes pending auto-backup (synchronous emergency backup + IndexedDB snapshot
 * + Electron atomic disk backup + linked folder ZIP). Used on app close, pagehide, and power-safe flush.
 */
export async function flushAutoBackupNow(reason = 'app-close'): Promise<FolderSyncResult> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  saveEmergencyBackupSync(reason);
  return syncBackupToFolderNow(reason);
}

/**
 * Fast auto-backup trigger called after bills, customers, payments, items, or settings change.
 * Marks backup dirty and flushes almost immediately (50ms batching) so sudden power loss
 * never drops a saved transaction.
 */
export function scheduleAutoBackup(reason = 'change'): void {
  isBackupDirty = true;
  void refreshCachedBackupPayload().catch(() => {});
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void syncBackupToFolderNow(reason);
  }, 50);
}

/**
 * Automatically checks the linked backup folder on app open and merges any
 * missing bills/items safely into IndexedDB (NEVER deletes existing bills).
 */
export async function mergeHostSyncDataIfDesktop(): Promise<{
  restored: boolean;
  billsRestored: number;
  itemsRestored: number;
}> {
  const desktop = getDesktopBridge();
  if (!desktop?.pullHostSyncData) {
    return { restored: false, billsRestored: 0, itemsRestored: 0 };
  }
  try {
    const res = await desktop.pullHostSyncData();
    if (res?.ok && res.json) {
      const merged = await restoreBackupJson(res.json, 'merge');
      return {
        restored: merged.billsRestored > 0 || merged.itemsRestored > 0,
        billsRestored: merged.billsRestored,
        itemsRestored: merged.itemsRestored,
      };
    }
  } catch {
    // non-fatal desktop host sync check
  }
  return { restored: false, billsRestored: 0, itemsRestored: 0 };
}

export async function autoRestoreFromSavedFolder(): Promise<AutoRestoreResult> {
  const desktop = getDesktopBridge();
  if (desktop?.readAutoBackup) {
    try {
      const [diskRes, hostRes, folderRes] = await Promise.all([
        desktop.readAutoBackup(),
        desktop.pullHostSyncData ? desktop.pullHostSyncData() : Promise.resolve(null),
        desktop.getBackupFolder ? desktop.getBackupFolder() : Promise.resolve(null),
      ]);
      let totalBills = 0;
      let totalItems = 0;
      let preserved = 0;
      let hadSource = false;
      if (diskRes?.ok && diskRes.json) {
        const res = await restoreBackupJson(diskRes.json, 'merge');
        totalBills += res.billsRestored;
        totalItems = Math.max(totalItems, res.itemsRestored);
        preserved = Math.max(preserved, res.billsPreserved);
        hadSource = true;
      }
      if (hostRes?.ok && hostRes.json) {
        const res = await restoreBackupJson(hostRes.json, 'merge');
        totalBills += res.billsRestored;
        totalItems = Math.max(totalItems, res.itemsRestored);
        preserved = Math.max(preserved, res.billsPreserved);
        hadSource = true;
      }
      if (hadSource) {
        return {
          restored: totalBills > 0,
          source: 'folder',
          folderName: folderRes?.folderPath || 'Desktop Backups',
          billsRestored: totalBills,
          itemsRestored: totalItems,
          billsPreserved: preserved,
        };
      }
    } catch (err) {
      return {
        restored: false,
        itemsRestored: 0,
        billsRestored: 0,
        billsPreserved: 0,
        error: err instanceof Error ? err.message : 'Could not restore from desktop backup folder.',
      };
    }
  }

  if (!supportsFolderAutoBackup()) {
    return {
      restored: false,
      itemsRestored: 0,
      billsRestored: 0,
      billsPreserved: 0,
    };
  }

  try {
    const db = await getSyncDb();
    const rec = await db.get('handles', 'backup_folder');
    if (!rec) {
      return {
        restored: false,
        itemsRestored: 0,
        billsRestored: 0,
        billsPreserved: 0,
      };
    }

    const perm = rec.handle.queryPermission
      ? await rec.handle.queryPermission({ mode: 'read' })
      : 'granted';

    if (perm !== 'granted') {
      return {
        restored: false,
        folderName: rec.folderName,
        permissionNeeded: true,
        itemsRestored: 0,
        billsRestored: 0,
        billsPreserved: 0,
      };
    }

    const zipHandle = await rec.handle.getFileHandle(AUTO_BACKUP_ZIP_NAME, {
      create: false,
    });
    const file = await zipHandle.getFile();
    const currentBills = await getAllBills();
    const currentItems = await getAllItems();
    const res = await restoreBackupFromFile(file, 'merge');

    // Only report restored=true if something new was actually imported or local DB was empty
    const changed =
      res.billsRestored > 0 ||
      (currentBills.length === 0 && currentItems.length === 0 && res.itemsRestored > 0);

    await db.put('handles', {
      ...rec,
      lastRestoreAt: Date.now(),
    });

    return {
      restored: changed,
      source: 'folder',
      folderName: rec.folderName,
      itemsRestored: res.itemsRestored,
      billsRestored: res.billsRestored,
      billsPreserved: res.billsPreserved,
    };
  } catch (err) {
    return {
      restored: false,
      itemsRestored: 0,
      billsRestored: 0,
      billsPreserved: 0,
      error: err instanceof Error ? err.message : undefined,
    };
  }
}

export async function resetSyncSnapshotsForTests(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  latestCachedBackupJson = null;
  isBackupDirty = false;
  try {
    const db = await getSyncDb();
    await db.clear('snapshots');
    await db.clear('snapshot_history');
    await db.clear('handles');
  } catch {
    // ignore in test teardown
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(EMERGENCY_LOCAL_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export { exportBackupJson, parseAndValidateBackup };
