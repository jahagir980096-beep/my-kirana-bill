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
import { buildWhatsAppBillText } from '../utils/receiptImageGenerator';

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
    expect(text).toContain('TOTAL: NPR 105');
    expect(text).toContain('Payment: CASH');
    expect(text).toContain('धन्यवाद!');
    expect(text).toContain('फेरि आउनुहोला।');
    expect(text).toContain('Thank you! Visit again.');

    // Bilingual Nepali text + Devanagari numerals alongside English
    expect(text).toContain('फोन: ९८४१००००००');
    expect(text).toContain('पान/भ्याट: ६०१२३४५६७');
    expect(text).toContain('बिल नं: ०००१');
    expect(text).toContain('BS Date: 2083-09-12 B.S.');
    expect(text).toContain('मिति: २०८३-०९-१२ वि.सं. (२७-१२-२०२६ ई.सं.) १७:३०');
    expect(text).toContain('फोन: ९८०१११२२२२');
    expect(text).toContain('२५० ग्राम x रु.१००/केजी = रु.२५.००');
    expect(text).toContain('५०० ग्राम x रु.१६०/केजी = रु.८०.००');
    expect(text).toContain('उप-जम्मा: रु.१०५.००');
    expect(text).toContain('छुट: रु.०.००');
    expect(text).toContain('कुल जम्मा: रु.१०५');
    expect(text).toContain('भुक्तानी: नगद');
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
    expect(text).toContain('TOTAL: NPR 105');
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

  it('includes Buyer PAN/VAT separately from fixed seller PAN/VAT in ESC/POS text receipt', () => {
    const settings = makeSettings({ panVatNumber: '601234567' });
    const bill = makeBill({
      customerName: 'Shree Ganesh Store',
      customerPhone: '9801234567',
      customerPanVat: '301234567',
    });
    const bytes = encodeEscPosTextReceipt(bill, settings);
    const decoded = new TextDecoder('ascii').decode(bytes);

    expect(decoded).toContain('PAN/VAT: 601234567');
    expect(decoded).toContain('Buyer PAN/VAT: 301234567');
    expect(decoded).toContain('Customer: Shree Ganesh Store');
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

  it('builds distinct bilingual A4 vs 58mm WhatsApp bills with dual English and Nepali numerals', () => {
    const settings = makeSettings();
    const bill = makeBill({ customerName: 'Sita Devi', customerPhone: '9800961009' });

    const a4Text = buildWhatsAppBillText(bill, settings, 'A4');
    expect(a4Text).toContain('A4 INVOICE / पूरा बिल');
    expect(a4Text).toContain('#0001');
    expect(a4Text).toContain('०००१');
    expect(a4Text).toContain("Buyer's Name / खरीददारको नाम: Sita Devi");
    expect(a4Text).toContain('In Words / शब्दमा: Rupees One Hundred Five Only');
    expect(a4Text).toContain('TOTAL / कुल जम्मा: NPR 105 (रु.१०५)');
    expect(a4Text).toContain('विक्रेता (Seller)');

    const thermalText = buildWhatsAppBillText(bill, settings, '58mm');
    expect(thermalText).not.toContain('A4 INVOICE');
    expect(thermalText).toContain('#0001');
    expect(thermalText).toContain('०००१');
    expect(thermalText).toContain('Customer / ग्राहक: Sita Devi');
    expect(thermalText).toContain('TOTAL / कुल जम्मा: NPR 105 (रु.१०५)');
    // Both B.S. (वि.सं.) and A.D. (ई.सं.) dates must appear in English & Nepali
    expect(a4Text).toContain('B.S.');
    expect(a4Text).toContain('A.D.');
    expect(a4Text).toContain('वि.सं.');
    expect(a4Text).toContain('ई.सं.');
    expect(thermalText).toContain('B.S.');
    expect(thermalText).toContain('वि.सं.');
  });

  it('converts Gregorian A.D. dates to exact Nepal Bikram Sambat B.S. in both English and Nepali', async () => {
    const { formatDualDate } = await import('../utils/nepaliDate');

    // 2026-12-27 AD === 2083-09-12 BS (12 Poush 2083)
    const dec27 = formatDualDate('2026-12-27');
    expect(dec27.bsEn).toBe('2083-09-12 B.S.');
    expect(dec27.bsNe).toBe('२०८३-०९-१२ वि.सं.');
    expect(dec27.adEn).toBe('27-12-2026 A.D.');
    expect(dec27.adNe).toBe('२७-१२-२०२६ ई.सं.');

    // 2026-04-14 AD === 2083-01-01 BS (1 Baisakh 2083, Nepali New Year)
    const newYear2083 = formatDualDate('2026-04-14');
    expect(newYear2083.bsEn).toBe('2083-01-01 B.S.');
    expect(newYear2083.bsNe).toBe('२०८३-०१-०१ वि.सं.');
  });

  it('generates a real application/pdf Blob for A4 WhatsApp sharing', async () => {
    const { renderBillPdfBlob } = await import('../utils/receiptImageGenerator');
    const settings = makeSettings({
      printer: { paperSize: 'A4', connectionType: 'browser', autoPrint: false },
    });
    const bill = makeBill({ customerName: 'Hari Prasad', customerPhone: '9800112233' });

    const blob = await renderBillPdfBlob(bill, settings, 'A4');
    expect(blob).not.toBeNull();
    if (!blob) throw new Error('Expected PDF blob');
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBeGreaterThan(100);

    const header = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || '').slice(0, 5));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob.slice(0, 5));
    });
    expect(header).toBe('%PDF-');
  });

  it('injects exact A4 portrait @page CSS rule on direct A4 print', async () => {
    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', {
      value: printSpy,
      configurable: true,
      writable: true,
    });

    const settings = makeSettings({
      printer: { paperSize: 'A4', connectionType: 'browser', autoPrint: false },
    });
    const res = await printBill(makeBill(), settings);

    expect(res.success).toBe(true);
    expect(document.body.dataset.printPaper).toBe('A4');
    const styleEl = document.getElementById('kirana-dynamic-page-style');
    expect(styleEl).not.toBeNull();
    expect(styleEl?.textContent).toContain('size: A4 portrait');
    expect(styleEl?.textContent).toContain('margin: 8mm');
  });

  it('copies PNG bill photo via Electron clipboard and opens clean WhatsApp chat without text', async () => {
    const receiptGen = await import('../utils/receiptImageGenerator');
    const fakePng = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const renderSpy = vi.spyOn(receiptGen, 'renderBillImageBlob').mockResolvedValue(fakePng);

    const { shareBillDirectToWhatsApp } = await import('../components/BillReceiptModal');
    const openExternalUrl = vi.fn().mockResolvedValue({ ok: true });
    const copyImageToClipboard = vi.fn().mockResolvedValue({ ok: true });
    (window as unknown as { kiranaDesktop?: unknown }).kiranaDesktop = {
      isDesktop: true,
      openExternalUrl,
      copyImageToClipboard,
    };

    const clickedAnchors: Array<{ href: string; download: string }> = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedAnchors.push({ href: this.href, download: this.download });
      });

    try {
      const settings = makeSettings({
        printer: { paperSize: 'A4', connectionType: 'browser', autoPrint: false },
      });
      const bill = makeBill({ customerName: 'Sita Devi', customerPhone: '9800961009' });

      const result = await shareBillDirectToWhatsApp(bill, settings, 'A4', 'en');
      expect(result?.type).toBe('success');
      expect(result?.message).toContain('Ctrl+V');
      expect(renderSpy).toHaveBeenCalledTimes(1);
      expect(copyImageToClipboard).toHaveBeenCalledTimes(1);
      expect((copyImageToClipboard.mock.calls[0][0] as string).startsWith('data:image/png;base64,')).toBe(
        true,
      );
      expect(openExternalUrl).toHaveBeenCalledTimes(1);
      expect(openExternalUrl.mock.calls[0][0]).toBe('https://wa.me/9779800961009');
      expect(clickedAnchors.filter((a) => Boolean(a.download))).toHaveLength(0);
    } finally {
      renderSpy.mockRestore();
      clickSpy.mockRestore();
      delete (window as unknown as { kiranaDesktop?: unknown }).kiranaDesktop;
    }
  });

  it('downloads A4 PNG photo and opens clean WhatsApp chat in browsers without clipboard image write', async () => {
    const receiptGen = await import('../utils/receiptImageGenerator');
    const fakePng = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const renderSpy = vi.spyOn(receiptGen, 'renderBillImageBlob').mockResolvedValue(fakePng);
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn().mockReturnValue('blob:mock-a4-png');
    URL.revokeObjectURL = vi.fn();

    const { shareBillDirectToWhatsApp } = await import('../components/BillReceiptModal');
    const clickedAnchors: Array<{ href: string; download: string; target: string }> = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedAnchors.push({ href: this.href, download: this.download, target: this.target });
      });

    try {
      const settings = makeSettings({
        printer: { paperSize: 'A4', connectionType: 'browser', autoPrint: false },
      });
      const bill = makeBill({ customerName: 'Ram', customerPhone: '9812345678' });

      const result = await shareBillDirectToWhatsApp(bill, settings, 'A4', 'ne');
      expect(result?.type).toBe('success');
      expect(renderSpy).toHaveBeenCalledTimes(1);
      const downloads = clickedAnchors.filter((a) => Boolean(a.download));
      expect(downloads).toHaveLength(1);
      expect(downloads[0].download).toBe('Bill-0001-A4.png');
      const waAnchors = clickedAnchors.filter((a) => a.href === 'https://wa.me/9779812345678');
      expect(waAnchors).toHaveLength(1);
      expect(waAnchors[0].target).toBe('_blank');
    } finally {
      renderSpy.mockRestore();
      clickSpy.mockRestore();
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('shares ONLY the A4 PNG image file on mobile browsers supporting native file share', async () => {
    const receiptGen = await import('../utils/receiptImageGenerator');
    const fakePng = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const renderSpy = vi.spyOn(receiptGen, 'renderBillImageBlob').mockResolvedValue(fakePng);

    const shareMock = vi.fn().mockResolvedValue(undefined);
    const canShareMock = vi.fn().mockReturnValue(true);
    const origShare = navigator.share;
    const origCanShare = navigator.canShare;
    Object.defineProperty(navigator, 'share', { value: shareMock, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: canShareMock, configurable: true });

    try {
      const { shareBillDirectToWhatsApp } = await import('../components/BillReceiptModal');
      const settings = makeSettings({
        printer: { paperSize: 'A4', connectionType: 'browser', autoPrint: false },
      });
      const bill = makeBill({ customerName: 'Sita', customerPhone: '9800112233' });

      const result = await shareBillDirectToWhatsApp(bill, settings, 'A4', 'en');
      expect(result?.type).toBe('success');
      expect(shareMock).toHaveBeenCalledTimes(1);
      const payload = shareMock.mock.calls[0][0] as { title?: string; text?: string; files?: File[] };
      expect(payload.text).toBeUndefined();
      expect(payload.files).toHaveLength(1);
      expect(payload.files?.[0].name).toBe('Bill-0001-A4.png');
      expect(payload.files?.[0].type).toBe('image/png');
    } finally {
      renderSpy.mockRestore();
      Object.defineProperty(navigator, 'share', { value: origShare, configurable: true });
      Object.defineProperty(navigator, 'canShare', { value: origCanShare, configurable: true });
    }
  });
});



