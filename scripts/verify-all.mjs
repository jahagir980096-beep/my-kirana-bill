#!/usr/bin/env node
/**
 * MY KIRANA BILL — Zero-Dependency Verification Suite (Node 22+)
 *
 * Imports and tests the actual TypeScript modules in `src/` directly using
 * Node 22 native TypeScript type-stripping (`node scripts/verify-all.mjs` or
 * `node --experimental-strip-types scripts/verify-all.mjs`), with lightweight
 * in-memory shims for `idb` and `@capacitor/core`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import module from 'node:module';
import path from 'node:path';
import test, { describe } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const srcRoot = path.join(projectRoot, 'src');

// ---------------------------------------------------------------------------
// 1. Register lightweight ESM hooks for extensionless `.ts` imports and
//    in-memory shims for `idb` and `@capacitor/core` (zero external deps).
// ---------------------------------------------------------------------------
const IDB_SHIM_SOURCE = `
const databases = new Map();

function cloneValue(val) {
  return structuredClone(val);
}

function makeObjectStore(storeDef) {
  return {
    createIndex(indexName, keyPath) {
      storeDef.indexes.set(indexName, keyPath);
      return { name: indexName, keyPath };
    },
    async get(key) {
      return storeDef.data.has(key) ? cloneValue(storeDef.data.get(key)) : undefined;
    },
    async put(value) {
      const key = value[storeDef.keyPath];
      storeDef.data.set(key, cloneValue(value));
      return key;
    },
    async add(value) {
      const key = value[storeDef.keyPath];
      if (storeDef.data.has(key)) {
        throw new Error('ConstraintError: key already exists: ' + String(key));
      }
      storeDef.data.set(key, cloneValue(value));
      return key;
    },
    async delete(key) {
      storeDef.data.delete(key);
    },
    async clear() {
      storeDef.data.clear();
    },
    async getAll() {
      return Array.from(storeDef.data.values()).map(cloneValue);
    },
    async getAllFromIndex(indexName, query) {
      const keyPath = storeDef.indexes.get(indexName);
      if (!keyPath) throw new Error('Unknown index: ' + indexName);
      const out = [];
      for (const val of storeDef.data.values()) {
        if (val[keyPath] === query) out.push(cloneValue(val));
      }
      return out;
    },
  };
}

export async function openDB(name, version = 1, options = {}) {
  let dbState = databases.get(name);
  if (!dbState) {
    dbState = { name, version: 0, stores: new Map() };
    databases.set(name, dbState);
  }

  const upgradeHandle = {
    objectStoreNames: {
      contains(storeName) {
        return dbState.stores.has(storeName);
      },
    },
    createObjectStore(storeName, opts = {}) {
      const storeDef = {
        name: storeName,
        keyPath: opts.keyPath || 'id',
        data: new Map(),
        indexes: new Map(),
      };
      dbState.stores.set(storeName, storeDef);
      return makeObjectStore(storeDef);
    },
  };

  if (dbState.version < version && typeof options.upgrade === 'function') {
    options.upgrade(upgradeHandle, dbState.version, version);
    dbState.version = version;
  }

  return {
    transaction(storeNames) {
      const allowed = new Set(Array.isArray(storeNames) ? storeNames : [storeNames]);
      return {
        objectStore(storeName) {
          if (!allowed.has(storeName)) {
            throw new Error('Store not in transaction: ' + storeName);
          }
          const storeDef = dbState.stores.get(storeName);
          if (!storeDef) throw new Error('Missing store: ' + storeName);
          return makeObjectStore(storeDef);
        },
        done: Promise.resolve(),
      };
    },
    async get(storeName, key) {
      return makeObjectStore(dbState.stores.get(storeName)).get(key);
    },
    async put(storeName, value) {
      return makeObjectStore(dbState.stores.get(storeName)).put(value);
    },
    async add(storeName, value) {
      return makeObjectStore(dbState.stores.get(storeName)).add(value);
    },
    async delete(storeName, key) {
      return makeObjectStore(dbState.stores.get(storeName)).delete(key);
    },
    async getAll(storeName) {
      return makeObjectStore(dbState.stores.get(storeName)).getAll();
    },
    async getAllFromIndex(storeName, indexName, query) {
      return makeObjectStore(dbState.stores.get(storeName)).getAllFromIndex(indexName, query);
    },
    close() {},
  };
}

export async function deleteDB(name) {
  databases.delete(name);
}
`;

const CAPACITOR_SHIM_SOURCE = `
export const Capacitor = {
  isNativePlatform() { return false; },
  getPlatform() { return 'web'; },
};
export function registerPlugin(name) {
  return new Proxy({}, {
    get(_target, prop) {
      return async () => {
        throw new Error('Plugin ' + name + '.' + String(prop) + ' is unavailable on web');
      };
    },
  });
}
`;

if (typeof module.registerHooks !== 'function') {
  console.error('Node 22.15+ (with module.registerHooks) is required to run scripts/verify-all.mjs');
  process.exit(1);
}

module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'idb') {
      return { url: 'kirana-shim:idb', shortCircuit: true };
    }
    if (specifier === '@capacitor/core') {
      return { url: 'kirana-shim:capacitor-core', shortCircuit: true };
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const base = path.resolve(parentDir, specifier);
      const candidates = [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        path.join(base, 'index.ts'),
        path.join(base, 'index.tsx'),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'kirana-shim:idb') {
      return { format: 'module', source: IDB_SHIM_SOURCE, shortCircuit: true };
    }
    if (url === 'kirana-shim:capacitor-core') {
      return { format: 'module', source: CAPACITOR_SHIM_SOURCE, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// ---------------------------------------------------------------------------
// 2. Import actual TypeScript source modules
// ---------------------------------------------------------------------------
const calculator = await import('../src/utils/calculator.ts');
const formatters = await import('../src/utils/formatters.ts');
const defaultItems = await import('../src/db/defaultItems.ts');
const database = await import('../src/db/database.ts');
const backup = await import('../src/db/backup.ts');
const receiptFormatter = await import('../src/printer/receiptFormatter.ts');
const escpos = await import('../src/printer/escpos.ts');
const printerService = await import('../src/printer/printerService.ts');
const i18n = await import('../src/i18n/translations.ts');

// ---------------------------------------------------------------------------
// Suite 1: Smart Weight Calculator & Totals
// ---------------------------------------------------------------------------
describe('1. Smart Weight Calculator & Totals (src/utils/calculator.ts)', () => {
  test('Gram to KG calculations at NPR 100/KG and Dal at NPR 160/KG', () => {
    assert.equal(calculator.calculateLineAmount(250, 'Gram', 100, 'KG'), 25);
    assert.equal(calculator.calculateLineAmount(500, 'Gram', 100, 'KG'), 50);
    assert.equal(calculator.calculateLineAmount(500, 'Gram', 160, 'KG'), 80);
    assert.equal(calculator.calculateLineAmount(750, 'Gram', 100, 'KG'), 75);
    assert.equal(calculator.calculateLineAmount(1, 'KG', 100, 'KG'), 100);
    assert.equal(calculator.calculateLineAmount(1000, 'Gram', 100, 'KG'), 100);
  });

  test('Decimal KG calculations (0.25, 0.50, 0.75, 1.25 KG)', () => {
    assert.equal(calculator.calculateLineAmount(0.25, 'KG', 100, 'KG'), 25);
    assert.equal(calculator.calculateLineAmount(0.5, 'KG', 100, 'KG'), 50);
    assert.equal(calculator.calculateLineAmount(0.75, 'KG', 100, 'KG'), 75);
    assert.equal(calculator.calculateLineAmount(1.25, 'KG', 100, 'KG'), 125);
    assert.equal(calculator.calculateLineAmount(1.25, 'KG', 160, 'KG'), 200);
  });

  test('Liter and ML conversions (250 ML, 0.5 Liter, 1.5 Liter @ NPR 260/Liter)', () => {
    assert.equal(calculator.calculateLineAmount(250, 'ML', 260, 'Liter'), 65);
    assert.equal(calculator.calculateLineAmount(500, 'ML', 260, 'Liter'), 130);
    assert.equal(calculator.calculateLineAmount(0.5, 'Liter', 260, 'Liter'), 130);
    assert.equal(calculator.calculateLineAmount(1.5, 'Liter', 260, 'Liter'), 390);
    assert.equal(calculator.calculateLineAmount(2, 'Liter', 0.26, 'ML'), 520);
  });

  test('IEEE-754 rounding edge cases & incompatible unit errors', () => {
    assert.equal(calculator.roundCurrency(1.005), 1.01);
    assert.equal(calculator.roundCurrency(0.1 + 0.2), 0.3);
    assert.equal(calculator.roundCurrency(35.855), 35.86);
    assert.equal(calculator.roundCurrency(2.675), 2.68);
    assert.equal(calculator.roundCurrency(-0), 0);
    assert.equal(calculator.calculateLineAmount(0, 'Gram', 100, 'KG'), 0);
    assert.equal(calculator.calculateLineAmount(-10, 'KG', 100, 'KG'), 0);
    assert.throws(() => calculator.calculateLineAmount(250, 'Gram', 260, 'Liter'), /Incompatible units/);
    assert.throws(() => calculator.convertQuantityToRateUnit(100, 'ML', 'KG'), /Incompatible units/);
  });

  test('Multi-item bill subtotal, flat/percent discounts, clamping, and grand total', () => {
    const items = [
      { id: '1', nameEn: 'Rice', nameNe: 'चामल', quantity: 250, quantityUnit: 'Gram', rate: 100, rateUnit: 'KG', amount: 25 },
      { id: '2', nameEn: 'Dal', nameNe: 'दाल', quantity: 500, quantityUnit: 'Gram', rate: 160, rateUnit: 'KG', amount: 80 },
      { id: '3', nameEn: 'Biscuit', nameNe: 'Biscuit', quantity: 2, quantityUnit: 'Piece', rate: 20, rateUnit: 'Piece', amount: 40, isCustom: true },
    ];
    assert.deepEqual(calculator.calculateBillTotals(items, 5, 'amount'), {
      subtotal: 145,
      discount: 5,
      total: 140,
    });
    assert.deepEqual(calculator.calculateBillTotals(items, 10, 'percent'), {
      subtotal: 145,
      discount: 14.5,
      total: 130.5,
    });
    assert.deepEqual(calculator.calculateBillTotals(items, 999, 'amount'), {
      subtotal: 145,
      discount: 145,
      total: 0,
    });
  });

  test('Daily sales summary totals across Cash, QR, Card, Other, Discounts, Bills', () => {
    const bills = [
      { id: 'b1', billNumber: '0001', billSequence: 1, createdAt: 1000, dateKey: '2026-12-27', items: [], subtotal: 145, discount: 5, total: 140, paymentMethod: 'CASH', language: 'en' },
      { id: 'b2', billNumber: '0002', billSequence: 2, createdAt: 2000, dateKey: '2026-12-27', items: [], subtotal: 260, discount: 10.5, total: 249.5, paymentMethod: 'QR', language: 'ne' },
      { id: 'b3', billNumber: '0003', billSequence: 3, createdAt: 3000, dateKey: '2026-12-27', items: [], subtotal: 150, discount: 0, total: 150, paymentMethod: 'CARD', language: 'en' },
      { id: 'b4', billNumber: '0004', billSequence: 4, createdAt: 4000, dateKey: '2026-12-27', items: [], subtotal: 55.25, discount: 5.25, total: 50, paymentMethod: 'OTHER', language: 'en' },
      { id: 'b5', billNumber: '0005', billSequence: 5, createdAt: 5000, dateKey: '2026-12-26', items: [], subtotal: 999, discount: 0, total: 999, paymentMethod: 'CASH', language: 'en' },
    ];
    const summary = calculator.computeDailySalesSummary(bills, '2026-12-27');
    assert.equal(summary.totalBills, 4);
    assert.equal(summary.cashSales, 140);
    assert.equal(summary.qrSales, 249.5);
    assert.equal(summary.cardSales, 150);
    assert.equal(summary.otherSales, 50);
    assert.equal(summary.totalDiscounts, 20.75);
    assert.equal(summary.totalSales, 589.5);
  });
});

// ---------------------------------------------------------------------------
// Suite 2: Formatters & Default Grocery Catalog
// ---------------------------------------------------------------------------
describe('2. Formatters & Default Grocery Items (src/utils/formatters.ts, src/db/defaultItems.ts)', () => {
  test('Formats NPR, Rs, quantities, bill numbers, dates, and localized units', () => {
    assert.equal(formatters.formatNPR(140), 'NPR 140.00');
    assert.equal(formatters.formatRs(25), 'Rs.25.00');
    assert.equal(formatters.formatQuantity(250, 'Gram', 'en'), '250 Gram');
    assert.equal(formatters.formatQuantity(1.25, 'KG', 'ne'), '1.25 केजी');
    assert.equal(formatters.formatUnitLabel('Liter', 'ne'), 'लिटर');
    assert.equal(formatters.formatBillNumber(1), '0001');
    assert.equal(formatters.formatBillNumber(10000), '10000');
    const ts = new Date(2026, 11, 27, 17, 30, 0).getTime();
    assert.equal(formatters.formatDateDDMMYYYY(ts), '27-12-2026');
    assert.equal(formatters.formatTimeHHMM(ts), '05:30 PM');
    assert.equal(formatters.toLocalDateKey(ts), '2026-12-27');
  });

  test('Contains exactly 12 default Nepali grocery items with zero stock/inventory fields', () => {
    assert.equal(defaultItems.DEFAULT_GROCERY_ITEMS.length, 12);
    for (const item of defaultItems.DEFAULT_GROCERY_ITEMS) {
      assert.ok(item.id && item.nameEn && item.nameNe && item.price > 0);
      assert.equal('stock' in item, false);
      assert.equal('inventory' in item, false);
      assert.equal('quantityOnHand' in item, false);
    }
    assert.equal(defaultItems.DEFAULT_SHOP_SETTINGS.currency, 'NPR');
    assert.equal(defaultItems.DEFAULT_SHOP_SETTINGS.printer.paperSize, '58mm');
  });
});

// ---------------------------------------------------------------------------
// Suite 3: Database & Non-Destructive Backup/Restore
// ---------------------------------------------------------------------------
describe('3. Offline Database & Safe Backup/Restore (src/db/database.ts, src/db/backup.ts)', () => {
  test('Seeds 12 items & 0 dummy bills, creates sequential bills, and preserves bills on backup restore', async () => {
    await database.resetDatabaseForTests();
    await database.initDatabase();

    const items = await database.getAllItems();
    const initialBills = await database.getAllBills();
    assert.equal(items.length, 12);
    assert.equal(initialBills.length, 0);
    assert.equal(await database.getLastBillSequence(), 0);

    // Create bill #0001
    const bill1 = await database.createBill({
      items: [
        { id: 'l1', itemId: 'item-rice', nameEn: 'Rice', nameNe: 'चामल', quantity: 250, quantityUnit: 'Gram', rate: 100, rateUnit: 'KG', amount: 25 },
        { id: 'l2', itemId: 'item-dal', nameEn: 'Dal', nameNe: 'दाल', quantity: 500, quantityUnit: 'Gram', rate: 160, rateUnit: 'KG', amount: 80 },
      ],
      discount: 5,
      discountType: 'amount',
      discountValue: 5,
      paymentMethod: 'CASH',
      language: 'en',
    });
    assert.equal(bill1.billNumber, '0001');
    assert.equal(bill1.total, 100);

    // Export backup A with bill #0001
    const backupA = await backup.exportBackupJson();
    const parsedA = backup.parseAndValidateBackup(backupA);
    assert.equal(parsedA.app, 'MY_KIRANA_BILL');
    assert.equal(parsedA.bills.length, 1);

    // Create bill #0002 AFTER backup A
    const bill2 = await database.createBill({
      items: [
        { id: 'l3', itemId: 'item-cooking-oil', nameEn: 'Cooking Oil', nameNe: 'तेल', quantity: 500, quantityUnit: 'ML', rate: 260, rateUnit: 'Liter', amount: 130 },
      ],
      discount: 0,
      paymentMethod: 'QR',
      language: 'ne',
    });
    assert.equal(bill2.billNumber, '0002');

    // Restore older backup A -> bill #0002 MUST NOT be lost!
    const restoreRes = await backup.restoreBackupJson(backupA, 'merge');
    assert.equal(restoreRes.billsPreserved, 2);
    const billsAfterRestore = await database.getAllBills();
    assert.equal(billsAfterRestore.length, 2);
    assert.equal(await database.getLastBillSequence(), 2);

    // Reject foreign / malformed JSON
    assert.throws(() => backup.parseAndValidateBackup('{bad json'), /could not parse JSON/i);
    assert.throws(() => backup.parseAndValidateBackup('{"app":"WRONG"}'), /MY KIRANA BILL/i);
  });
});

// ---------------------------------------------------------------------------
// Suite 4: Receipt Formatter, ESC/POS, Raster & Printer Service
// ---------------------------------------------------------------------------
describe('4. Thermal Receipt, ESC/POS & Printer Service (src/printer/*)', () => {
  const sampleSettings = {
    ...defaultItems.DEFAULT_SHOP_SETTINGS,
    phone: '9841000000',
    panVatNumber: '601234567',
  };
  const sampleBill = {
    id: 'b-test',
    billNumber: '0001',
    billSequence: 1,
    createdAt: new Date(2026, 11, 27, 17, 30, 0).getTime(),
    dateKey: '2026-12-27',
    items: [
      { id: '1', nameEn: 'Rice', nameNe: 'चामल', quantity: 250, quantityUnit: 'Gram', rate: 100, rateUnit: 'KG', amount: 25 },
      { id: '2', nameEn: 'Dal', nameNe: 'दाल', quantity: 500, quantityUnit: 'Gram', rate: 160, rateUnit: 'KG', amount: 80 },
    ],
    subtotal: 105,
    discount: 0,
    total: 105,
    paymentMethod: 'CASH',
    language: 'en',
  };

  test('Formats 58mm and 80mm receipt text with EN + NE labels and Nepali footer', () => {
    const text58 = receiptFormatter.formatReceiptText(sampleBill, sampleSettings);
    assert.ok(text58.includes('-'.repeat(32)));
    assert.ok(!text58.includes('-'.repeat(48)));
    assert.ok(text58.includes('Rice (चामल)'));
    assert.ok(text58.includes('250 Gram x Rs.100/KG = Rs.25.00'));
    assert.ok(text58.includes('Dal (दाल)'));
    assert.ok(text58.includes('500 Gram x Rs.160/KG = Rs.80.00'));
    assert.ok(text58.includes('TOTAL: NPR 105.00'));
    assert.ok(text58.includes('धन्यवाद!'));
    assert.ok(text58.includes('फेरि आउनुहोला।'));

    const settings80 = { ...sampleSettings, printer: { ...sampleSettings.printer, paperSize: '80mm' } };
    const text80 = receiptFormatter.formatReceiptText(sampleBill, settings80);
    assert.ok(text80.includes('-'.repeat(48)));
  });

  test('Encodes ESC/POS text command stream, 1-bit GS v 0 raster image, and Base64 roundtrip', () => {
    const textBytes = escpos.encodeEscPosTextReceipt(sampleBill, sampleSettings);
    assert.equal(textBytes[0], 0x1b);
    assert.equal(textBytes[1], 0x40);
    assert.deepEqual(Array.from(textBytes.slice(-8)), [0x0a, 0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x03]);

    // 58mm raster (384px = 48 bytes wide, 100px tall)
    const bmp58 = new Uint8Array(48 * 100);
    bmp58[0] = 0xaa;
    bmp58[bmp58.length - 1] = 0x55;
    const raster58 = escpos.encodeEscPosRasterImage(bmp58, 384, 100);
    assert.deepEqual(Array.from(raster58.slice(5, 13)), [0x1d, 0x76, 0x30, 0x00, 48, 0, 100, 0]);
    assert.equal(raster58[13], 0xaa);
    assert.equal(raster58[13 + bmp58.length - 1], 0x55);

    // 80mm raster (576px = 72 bytes wide, 300px tall -> yL=44, yH=1)
    const bmp80 = new Uint8Array(72 * 300);
    const raster80 = escpos.encodeEscPosRasterImage(bmp80, 576, 300);
    assert.deepEqual(Array.from(raster80.slice(5, 13)), [0x1d, 0x76, 0x30, 0x00, 72, 0, 44, 1]);

    // Base64 roundtrip across all 256 byte values + 40KB payload
    const allBytes = new Uint8Array(256);
    for (let i = 0; i < 256; i++) allBytes[i] = i;
    assert.deepEqual(escpos.base64ToUint8Array(escpos.uint8ArrayToBase64(allBytes)), allBytes);

    const large = new Uint8Array(40_000);
    for (let i = 0; i < large.length; i++) large[i] = (i * 31) & 0xff;
    assert.deepEqual(escpos.base64ToUint8Array(escpos.uint8ArrayToBase64(large)), large);
  });

  test('Reports honest web print capabilities without falsely claiming direct Bluetooth in browsers', async () => {
    const caps = printerService.getPlatformPrintCapabilities();
    assert.equal(caps.isAndroidNative, false);
    assert.equal(caps.supportsBluetoothDirect, false);
    assert.ok(caps.browserBluetoothNoteEn.includes('Android APK'));
    assert.ok(caps.browserBluetoothNoteNe.includes('Android APK'));

    const btRes = await printerService.testPrint({
      ...sampleSettings,
      printer: { paperSize: '58mm', connectionType: 'bluetooth', autoPrint: false },
    });
    assert.equal(btRes.success, false);
    assert.ok(btRes.message.includes('Android APK'));
  });
});

// ---------------------------------------------------------------------------
// Suite 5: Translations, Import/Export Consistency & Strict Restrictions Audit
// ---------------------------------------------------------------------------
describe('5. i18n Parity, Static Module Consistency & Strict Restrictions Audit', () => {
  test('English and Nepali translation tables have 100% key parity and required Nepali labels', () => {
    const enKeys = Object.keys(i18n.translations.en).sort();
    const neKeys = Object.keys(i18n.translations.ne).sort();
    assert.deepEqual(enKeys, neKeys);
    for (const k of enKeys) {
      assert.ok(i18n.translations.en[k].trim().length > 0, `Empty EN key: ${k}`);
      assert.ok(i18n.translations.ne[k].trim().length > 0, `Empty NE key: ${k}`);
    }
    assert.equal(i18n.translate('ne', 'dashboard.todaysTotalSales'), 'आजको कुल बिक्री');
  });

  test('All relative imports/exports across src/**/*.{ts,tsx} resolve cleanly', () => {
    function walk(dir) {
      let out = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out = out.concat(walk(full));
        else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
      }
      return out;
    }

    const files = walk(srcRoot);
    const exportMap = new Map();
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      const exports = new Set();
      for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z0-9_$]+)/g)) {
        exports.add(m[1]);
      }
      for (const m of src.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}/g)) {
        for (const part of m[1].split(',')) {
          const cleaned = part.replace(/\btype\b/, '').trim();
          if (!cleaned) continue;
          const asMatch = cleaned.match(/\bas\s+([A-Za-z0-9_$]+)/);
          exports.add(asMatch ? asMatch[1] : cleaned.split(/\s+/)[0]);
        }
      }
      if (/export\s+default\b/.test(src)) exports.add('default');
      exportMap.set(f, exports);
    }

    const problems = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/^import\s+(?:type\s+)?([^;'"]+?)\s+from\s+['"](\.[^'"]+)['"]/gm)) {
        const spec = m[1].trim();
        const rel = m[2];
        if (rel.endsWith('.css')) continue;
        const base = path.resolve(path.dirname(f), rel);
        const candidates = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')];
        const resolved = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
        if (!resolved) {
          problems.push(`Unresolved import in ${path.relative(srcRoot, f)}: ${rel}`);
          continue;
        }
        const targetExports = exportMap.get(resolved) || new Set();
        const braceMatch = spec.match(/\{([\s\S]*?)\}/);
        if (braceMatch) {
          for (const raw of braceMatch[1].split(',')) {
            const cleaned = raw.replace(/\btype\b/, '').trim();
            if (!cleaned) continue;
            const orig = cleaned.split(/\s+as\s+/)[0].trim();
            if (!targetExports.has(orig)) {
              problems.push(`Missing export '${orig}' from '${rel}' in ${path.relative(srcRoot, f)}`);
            }
          }
        }
        const defaultPart = spec.replace(/\{[\s\S]*?\}/, '').replace(/,/g, '').trim();
        if (defaultPart && !defaultPart.startsWith('*') && !targetExports.has('default')) {
          problems.push(`Missing default export from '${rel}' in ${path.relative(srcRoot, f)}`);
        }
      }
    }
    assert.deepEqual(problems, []);
  });

  test('Strict restrictions audit: zero stock/inventory/ERP/auto-delete in app source', () => {
    const prohibited = /\b(stockQuantity|lowStock|inventory|purchaseOrder|supplier|warehouse|multiBranch|subscription|autoDeleteBills|purgeOldBills)\b/i;
    const appFiles = [
      'src/App.tsx',
      'src/types/index.ts',
      'src/db/database.ts',
      'src/db/defaultItems.ts',
      'src/db/backup.ts',
      'src/pages/DashboardPage.tsx',
      'src/pages/NewBillPage.tsx',
      'src/pages/ItemsPage.tsx',
      'src/pages/BillHistoryPage.tsx',
      'src/pages/DailySalesReportPage.tsx',
      'src/pages/PrinterSettingsPage.tsx',
      'src/pages/ShopSettingsPage.tsx',
    ];
    for (const rel of appFiles) {
      const content = fs.readFileSync(path.join(projectRoot, rel), 'utf8');
      // Strip comments so explanatory "NO STOCK/INVENTORY" comments aren't flagged
      const stripped = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.equal(prohibited.test(stripped), false, `Prohibited term found in ${rel}`);
    }
    // Verify no deleteBill function exists in database.ts
    const dbSrc = fs.readFileSync(path.join(projectRoot, 'src/db/database.ts'), 'utf8');
    assert.equal(/\bdeleteBill\b/.test(dbSrc), false, 'deleteBill must not exist in database.ts');
  });

  test('Android Capacitor config and native plugin package match np.com.mykiranabill.app', () => {
    const capCfg = fs.readFileSync(path.join(projectRoot, 'capacitor.config.ts'), 'utf8');
    const pluginJava = fs.readFileSync(path.join(projectRoot, 'android-plugin/ThermalPrinterPlugin.java'), 'utf8');
    const applyScript = fs.readFileSync(path.join(projectRoot, 'android-plugin/apply-android-config.mjs'), 'utf8');

    assert.ok(capCfg.includes("appId: 'np.com.mykiranabill.app'"));
    assert.ok(capCfg.includes("webDir: 'dist'"));
    assert.ok(pluginJava.includes('package np.com.mykiranabill.app;'));
    assert.ok(pluginJava.includes('name = "ThermalPrinter"'));
    assert.ok(applyScript.includes('BLUETOOTH_CONNECT'));
    assert.ok(applyScript.includes('BLUETOOTH_SCAN'));
    assert.ok(applyScript.includes('registerPlugin(ThermalPrinterPlugin.class)'));
  });
});
