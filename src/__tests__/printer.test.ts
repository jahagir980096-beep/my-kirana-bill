import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Bill, ShopSettings } from '../types';
import {
  base64ToUint8Array,
  encodeEscPosRasterImage,
  encodeEscPosTextReceipt,
  renderReceiptToEscPosRaster,
  uint8ArrayToBase64,
} from '../printer/escpos';
import {
  getPlatformPrintCapabilities,
  printBill,
  testPrint,
} from '../printer/printerService';
import {
  createSampleTestBill,
  formatReceiptText,
  getPaperCharWidth,
  getPaperPixelWidth,
} from '../printer/receiptFormatter';

function makeSettings(overrides?: Partial<ShopSettings>): ShopSettings {
  return {
    id: 'shop_settings',
    shopNameEn: 'MY KIRANA STORE',
    shopNameNe: 'किराना पसल',
    address: 'Kathmandu, Nepal',
    phone: '9841000000',
    panVatNumber: '601234567',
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

function makeBill(overrides?: Partial<Bill>): Bill {
  return {
    id: 'bill-1',
    billNumber: '0001',
    billSequence: 1,
    createdAt: new Date(2026, 11, 27, 17, 30).getTime(), // 27-12-2026 17:30
    dateKey: '2026-12-27',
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
        amount: 25,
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
        amount: 80,
      },
    ],
    subtotal: 105,
    discount: 0,
    discountType: 'amount',
    discountValue: 0,
    total: 105,
    paymentMethod: 'CASH',
    language: 'en',
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('receiptFormatter', () => {
  it('returns correct paper character and pixel widths for 58mm and 80mm', () => {
    expect(getPaperCharWidth('58mm')).toBe(32);
    expect(getPaperCharWidth('80mm')).toBe(48);
    expect(getPaperPixelWidth('58mm')).toBe(384);
    expect(getPaperPixelWidth('80mm')).toBe(576);
  });

  it('formats a complete 58mm receipt matching grocery shop format', () => {
    const settings = makeSettings();
    const bill = makeBill({ customerName: 'Ram Bahadur', customerPhone: '9801112222' });

    const text = formatReceiptText(bill, settings);

    expect(text).toContain('MY KIRANA STORE');
    expect(text).toContain('किराना पसल');
    expect(text).toContain('Kathmandu, Nepal');
    expect(text).toContain('Phone: 9841000000');
    expect(text).toContain('PAN/VAT: 601234567');
    expect(text).toContain('-'.repeat(32));
    expect(text).not.toContain('-'.repeat(48));
    expect(text).toContain('Bill No: 0001');
    expect(text).toContain('Date: 27-12-2026 17:30');
    expect(text).toContain('Customer: Ram Bahadur');
    expect(text).toContain('Phone: 9801112222');
    expect(text).toContain('Rice (चामल)');
    expect(text).toContain('250 Gram x Rs.100/KG = Rs.25.00');
    expect(text).toContain('Dal (दाल)');
    expect(text).toContain('500 Gram x Rs.160/KG = Rs.80.00');
    expect(text).toContain('Subtotal: Rs.105.00');
    expect(text).toContain('Discount: Rs.0.00');
    expect(text).toContain('TOTAL: NPR 105.00');
    expect(text).toContain('Payment: CASH');
    expect(text).toContain('धन्यवाद!');
    expect(text).toContain('फेरि आउनुहोला।');
    expect(text).toContain('Thank you! Visit again.');
  });

  it('formats 80mm receipt with 48-char dividers and omits optional PAN/VAT and customer when empty', () => {
    const settings = makeSettings({
      panVatNumber: '',
      phone: '',
      printer: { paperSize: '80mm', connectionType: 'browser', autoPrint: false },
    });
    const bill = makeBill();

    const text = formatReceiptText(bill, settings);

    expect(text).toContain('-'.repeat(48));
    expect(text).not.toContain('PAN/VAT:');
    expect(text).not.toContain('Customer:');
    expect(text).toContain('TOTAL: NPR 105.00');
    expect(text).toContain('धन्यवाद!');
  });

  it('creates an in-memory sample test bill with Rice 250g and Dal 500g totaling NPR 105.00', () => {
    const settings = makeSettings();
    const sample = createSampleTestBill(settings);

    expect(sample.billNumber).toBe('0001');
    expect(sample.items).toHaveLength(2);
    expect(sample.items[0].nameEn).toBe('Rice');
    expect(sample.items[0].nameNe).toBe('चामल');
    expect(sample.items[0].quantity).toBe(250);
    expect(sample.items[0].amount).toBe(25);
    expect(sample.items[1].nameEn).toBe('Dal');
    expect(sample.items[1].nameNe).toBe('दाल');
    expect(sample.items[1].quantity).toBe(500);
    expect(sample.items[1].amount).toBe(80);
    expect(sample.subtotal).toBe(105);
    expect(sample.discount).toBe(0);
    expect(sample.total).toBe(105);
    expect(sample.paymentMethod).toBe('CASH');
  });
});

describe('escpos encoding', () => {
  it('encodes ESC/POS text receipt with ESC @ init, ASCII-safe text, and GS V cut', () => {
    const settings = makeSettings();
    const bill = makeBill();
    const bytes = encodeEscPosTextReceipt(bill, settings);

    // Starts with ESC @ (0x1B 0x40)
    expect(bytes[0]).toBe(0x1b);
    expect(bytes[1]).toBe(0x40);

    // Ends with 4 line feeds + GS V 66 3 (0x1D 0x56 0x42 0x03)
    const tail = Array.from(bytes.slice(-8));
    expect(tail).toEqual([0x0a, 0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x03]);

    // Decoded ASCII text contains key receipt contents
    const decoded = new TextDecoder('ascii').decode(bytes);
    expect(decoded).toContain('MY KIRANA STORE');
    expect(decoded).toContain('Bill No: 0001');
    expect(decoded).toContain('Rice');
    expect(decoded).toContain('250 Gram x Rs.100/KG = Rs.25.00');
    expect(decoded).toContain('TOTAL: NPR 105.00');
    expect(decoded).toContain('Payment: CASH');
    expect(decoded).toContain('Thank you! Visit again.');
  });

  it('encodes 1-bit monochrome bitmap with GS v 0 header and exact xL/xH/yL/yH dimensions', () => {
    // 58mm width = 384px -> 48 bytes wide, height = 100px
    const widthPixels = 384;
    const heightPixels = 100;
    const widthBytes = widthPixels / 8; // 48 = 0x30
    const bitmap = new Uint8Array(widthBytes * heightPixels);
    bitmap[0] = 0xaa;
    bitmap[bitmap.length - 1] = 0x55;

    const encoded = encodeEscPosRasterImage(bitmap, widthPixels, heightPixels);

    // ESC @ (0x1B 0x40) + ESC a 1 (0x1B 0x61 0x01)
    expect(Array.from(encoded.slice(0, 5))).toEqual([0x1b, 0x40, 0x1b, 0x61, 0x01]);

    // GS v 0 m xL xH yL yH
    expect(Array.from(encoded.slice(5, 13))).toEqual([
      0x1d,
      0x76,
      0x30,
      0x00,
      48, // xL
      0, // xH
      100, // yL
      0, // yH
    ]);

    // Bitmap payload preserved intact
    expect(encoded[13]).toBe(0xaa);
    expect(encoded[13 + bitmap.length - 1]).toBe(0x55);

    // Ends with feed + partial cut
    expect(Array.from(encoded.slice(-8))).toEqual([
      0x0a, 0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x03,
    ]);
  });

  it('encodes 80mm raster image dimensions > 255px height cleanly with yH byte', () => {
    const widthPixels = 576; // 72 bytes wide
    const heightPixels = 300; // 0x012C -> yL = 0x2C (44), yH = 0x01
    const bitmap = new Uint8Array((widthPixels / 8) * heightPixels);

    const encoded = encodeEscPosRasterImage(bitmap, widthPixels, heightPixels);
    expect(Array.from(encoded.slice(5, 13))).toEqual([
      0x1d,
      0x76,
      0x30,
      0x00,
      72,
      0,
      44,
      1,
    ]);
  });

  it('gracefully falls back to ESC/POS text receipt in jsdom without 2D canvas', async () => {
    const settings = makeSettings();
    const bill = makeBill();
    const bytes = await renderReceiptToEscPosRaster(bill, settings);

    expect(bytes.length).toBeGreaterThan(20);
    expect(bytes[0]).toBe(0x1b);
    expect(bytes[1]).toBe(0x40);
  });

  it('roundtrips uint8ArrayToBase64 and base64ToUint8Array accurately', () => {
    // Empty
    expect(base64ToUint8Array(uint8ArrayToBase64(new Uint8Array(0)))).toEqual(new Uint8Array(0));

    // All byte values 0..255
    const allBytes = new Uint8Array(256);
    for (let i = 0; i < 256; i++) allBytes[i] = i;
    const b64 = uint8ArrayToBase64(allBytes);
    expect(base64ToUint8Array(b64)).toEqual(allBytes);

    // Large buffer (40KB raster payload)
    const large = new Uint8Array(40_000);
    for (let i = 0; i < large.length; i++) large[i] = (i * 31) & 0xff;
    expect(base64ToUint8Array(uint8ArrayToBase64(large))).toEqual(large);
  });
});

describe('printerService', () => {
  it('honestly reports web platform print capabilities (no false Bluetooth direct support)', () => {
    const caps = getPlatformPrintCapabilities();

    expect(caps.isAndroidNative).toBe(false);
    expect(caps.supportsBluetoothDirect).toBe(false);
    expect(caps.supportsNetworkPrint).toBe(true);
    expect(caps.browserBluetoothNoteEn).toContain('Android APK');
    expect(caps.browserBluetoothNoteNe).toContain('Android APK');
  });

  it('returns clear error when attempting Bluetooth print on web browser', async () => {
    const settings = makeSettings({
      printer: { paperSize: '58mm', connectionType: 'bluetooth', autoPrint: false },
    });
    const res = await testPrint(settings);

    expect(res.success).toBe(false);
    expect(res.method).toBe('bluetooth');
    expect(res.message).toContain('Android APK');
  });

  it('triggers window.print and sets paper size dataset in browser print mode', async () => {
    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', {
      value: printSpy,
      configurable: true,
      writable: true,
    });

    const settings = makeSettings({
      printer: { paperSize: '80mm', connectionType: 'browser', autoPrint: false },
    });
    const res = await printBill(makeBill(), settings);

    expect(res.success).toBe(true);
    expect(res.method).toBe('browser');
    expect(document.body.dataset.printPaper).toBe('80mm');
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('validates missing host in network print mode', async () => {
    const settings = makeSettings({
      printer: {
        paperSize: '58mm',
        connectionType: 'network',
        networkHost: '',
        networkPort: 9100,
        autoPrint: false,
      },
    });
    const res = await printBill(makeBill(), settings);

    expect(res.success).toBe(false);
    expect(res.method).toBe('network');
    expect(res.message.toLowerCase()).toContain('host');
  });
});
