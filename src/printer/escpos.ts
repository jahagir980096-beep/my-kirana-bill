import type { Bill, ShopSettings } from '../types';
import {
  formatItemCalculationLine,
  formatItemDisplayName,
  formatReceiptDateTime,
  getPaperCharWidth,
  getPaperPixelWidth,
} from './receiptFormatter';
import { formatDualDate } from '../utils/nepaliDate';
import { toNepaliDigits } from '../utils/formatters';
import {
  buildThermalFontStack,
  ensureThermalFontLoaded,
  formatProductNameForThermal,
} from '../services/thermalFontService';
import {
  loadThermalPrinterSettings,
  paperSizeToThermalWidth,
} from '../services/thermalPrinterConfigService';

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

// Standard ESC/POS command sequences
const CMD_INIT = [ESC, 0x40]; // ESC @
const CMD_ALIGN_LEFT = [ESC, 0x61, 0x00]; // ESC a 0
const CMD_ALIGN_CENTER = [ESC, 0x61, 0x01]; // ESC a 1
const CMD_BOLD_ON = [ESC, 0x45, 0x01]; // ESC E 1
const CMD_BOLD_OFF = [ESC, 0x45, 0x00]; // ESC E 0
const CMD_SIZE_NORMAL = [GS, 0x21, 0x00]; // GS ! 0
const CMD_SIZE_DOUBLE_HEIGHT = [GS, 0x21, 0x01]; // GS ! 1 (double height)
const CMD_FEED_4 = [LF, LF, LF, LF];
const CMD_PARTIAL_CUT = [GS, 0x56, 0x42, 0x03]; // GS V 66 3

function toAsciiSafe(text: string): string {
  const cleaned = text
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned;
}

function encodeAsciiLine(text: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    bytes.push(code >= 0x20 && code <= 0x7e ? code : 0x20);
  }
  bytes.push(LF);
  return bytes;
}

export function encodeEscPosTextReceipt(bill: Bill, settings: ShopSettings): Uint8Array {
  const width = getPaperCharWidth(settings.printer.paperSize);
  const divider = '-'.repeat(width);
  const out: number[] = [];

  const push = (bytes: number[]) => {
    for (let i = 0; i < bytes.length; i++) {
      out.push(bytes[i]);
    }
  };

  push(CMD_INIT);

  // Header
  push(CMD_ALIGN_CENTER);
  push(CMD_BOLD_ON);
  push(CMD_SIZE_DOUBLE_HEIGHT);
  const shopName = toAsciiSafe(settings.shopNameEn || '') || 'MY KIRANA STORE';
  push(encodeAsciiLine(shopName));

  push(CMD_SIZE_NORMAL);
  push(CMD_BOLD_OFF);

  const address = toAsciiSafe(settings.address || '');
  if (address) {
    push(encodeAsciiLine(address));
  }
  const phone = toAsciiSafe(settings.phone || '');
  if (phone) {
    push(encodeAsciiLine(`Phone: ${phone}`));
  }
  const panVat = toAsciiSafe(settings.panVatNumber || '');
  if (panVat) {
    push(encodeAsciiLine(`PAN/VAT: ${panVat}`));
  }

  // Meta
  push(CMD_ALIGN_LEFT);
  push(encodeAsciiLine(divider));
  const dualDate = formatDualDate(bill.createdAt);
  push(encodeAsciiLine(`Bill No: ${toAsciiSafe(bill.billNumber)}`));
  if (dualDate.bsEn) {
    push(encodeAsciiLine(`Date BS: ${toAsciiSafe(dualDate.bsEn)}`));
  }
  push(encodeAsciiLine(`Date AD: ${formatReceiptDateTime(bill.createdAt)}`));

  const customerName = toAsciiSafe(bill.customerName || '');
  if (customerName) {
    push(encodeAsciiLine(`Customer: ${customerName}`));
  }
  const customerPhone = toAsciiSafe(bill.customerPhone || '');
  if (customerPhone) {
    push(encodeAsciiLine(`Phone: ${customerPhone}`));
  }
  const customerPanVat = toAsciiSafe(bill.customerPanVat || '');
  if (customerPanVat) {
    push(encodeAsciiLine(`Buyer PAN/VAT: ${customerPanVat}`));
  }

  // Items
  push(encodeAsciiLine(divider));
  for (const item of bill.items) {
    const itemName = toAsciiSafe(item.nameEn || '') || 'Item';
    push(encodeAsciiLine(itemName));
    const detailLine = toAsciiSafe(formatItemCalculationLine(item));
    push(encodeAsciiLine(detailLine));
  }

  // Totals
  push(encodeAsciiLine(divider));
  push(encodeAsciiLine(`Subtotal: Rs.${bill.subtotal.toFixed(2)}`));
  push(encodeAsciiLine(`Discount: Rs.${bill.discount.toFixed(2)}`));

  push(CMD_BOLD_ON);
  push(CMD_SIZE_DOUBLE_HEIGHT);
  push(encodeAsciiLine(`TOTAL: ${toAsciiSafe(settings.currency || 'NPR')} ${bill.total.toFixed(2)}`));
  push(CMD_SIZE_NORMAL);
  push(CMD_BOLD_OFF);

  push(encodeAsciiLine(`Payment: ${toAsciiSafe(bill.paymentMethod)}`));
  push(encodeAsciiLine(divider));

  // Footer
  push(CMD_ALIGN_CENTER);
  push(encodeAsciiLine('Thank you! Visit again.'));

  push(CMD_FEED_4);
  push(CMD_PARTIAL_CUT);

  return new Uint8Array(out);
}

export function encodeEscPosRasterImage(
  monoBitmap: Uint8Array,
  widthPixels: number,
  heightPixels: number
): Uint8Array {
  if (!Number.isInteger(widthPixels) || widthPixels <= 0) {
    throw new RangeError('widthPixels must be a positive integer');
  }
  if (!Number.isInteger(heightPixels) || heightPixels <= 0) {
    throw new RangeError('heightPixels must be a positive integer');
  }

  const widthBytes = Math.ceil(widthPixels / 8);
  const expectedLength = widthBytes * heightPixels;
  if (monoBitmap.length < expectedLength) {
    throw new RangeError(
      `monoBitmap length (${monoBitmap.length}) is smaller than required ${expectedLength} bytes`
    );
  }

  const xL = widthBytes & 0xff;
  const xH = (widthBytes >> 8) & 0xff;
  const yL = heightPixels & 0xff;
  const yH = (heightPixels >> 8) & 0xff;

  // GS v 0 m xL xH yL yH [bitmap data]
  const header = new Uint8Array([
    ...CMD_INIT,
    ...CMD_ALIGN_CENTER,
    GS,
    0x76,
    0x30,
    0x00,
    xL,
    xH,
    yL,
    yH,
  ]);
  const footer = new Uint8Array([...CMD_FEED_4, ...CMD_PARTIAL_CUT]);

  const result = new Uint8Array(header.length + expectedLength + footer.length);
  result.set(header, 0);
  result.set(monoBitmap.subarray(0, expectedLength), header.length);
  result.set(footer, header.length + expectedLength);
  return result;
}

interface CanvasLineSpec {
  text: string;
  align: 'left' | 'center';
  fontSize: number;
  bold?: boolean;
  isDivider?: boolean;
}

function wrapTextForCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [''];
  if (ctx.measureText(text).width <= maxWidth) return [text];

  const words = text.split(' ');
  const wrapped: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) wrapped.push(current);
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        // Hard wrap overly long token
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width > maxWidth && slice) {
            wrapped.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      }
    }
  }
  if (current) wrapped.push(current);
  return wrapped.length > 0 ? wrapped : [''];
}

export async function renderReceiptToEscPosRaster(
  bill: Bill,
  settings: ShopSettings
): Promise<Uint8Array> {
  if (typeof document === 'undefined') {
    return encodeEscPosTextReceipt(bill, settings);
  }

  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }

  if (!ctx) {
    return encodeEscPosTextReceipt(bill, settings);
  }

  const thermal = loadThermalPrinterSettings();
  await ensureThermalFontLoaded(thermal.fontFamily, 350);

  const paperWidth = paperSizeToThermalWidth(settings.printer.paperSize);
  const is80mm = paperWidth === 80;
  const width = getPaperPixelWidth(settings.printer.paperSize);
  const paddingX = is80mm ? 16 : 8;
  const maxTextWidth = width - paddingX * 2;
  const fontFamily = buildThermalFontStack(thermal.fontFamily);

  const titleSize = is80mm ? 36 : 28;
  const subtitleSize = is80mm ? 28 : 24;
  const bodySize = is80mm ? 26 : 22;
  const totalSize = is80mm ? 32 : 28;
  const defaultBold = thermal.fontWeight === 700;

  const specs: CanvasLineSpec[] = [];

  specs.push({
    text: settings.shopNameEn?.trim() || 'MY KIRANA STORE',
    align: 'center',
    fontSize: titleSize,
    bold: true,
  });

  if (settings.shopNameNe?.trim()) {
    specs.push({
      text: settings.shopNameNe.trim(),
      align: 'center',
      fontSize: subtitleSize,
      bold: true,
    });
  }
  if (settings.address?.trim()) {
    specs.push({
      text: settings.address.trim(),
      align: 'center',
      fontSize: bodySize,
    });
  }
  if (settings.phone?.trim()) {
    specs.push({
      text: `Phone: ${settings.phone.trim()}`,
      align: 'center',
      fontSize: bodySize,
    });
  }
  if (settings.panVatNumber?.trim()) {
    specs.push({
      text: `PAN/VAT: ${settings.panVatNumber.trim()}`,
      align: 'center',
      fontSize: bodySize,
    });
  }

  specs.push({ text: '', align: 'left', fontSize: bodySize, isDivider: true });

  specs.push({
    text:
      bill.language === 'ne'
        ? `बिल नं / Bill No: ${bill.billNumber}`
        : `Bill No: ${bill.billNumber}`,
    align: 'left',
    fontSize: bodySize,
    bold: true,
  });
  const rasterDual = formatDualDate(bill.createdAt);
  const rasterDateTime = formatReceiptDateTime(bill.createdAt);
  const rasterTimeOnly = rasterDateTime.split(' ')[1] ?? '';
  specs.push({
    text: `Date: ${rasterDual.lineEn} ${rasterTimeOnly}`,
    align: 'left',
    fontSize: bodySize,
  });
  specs.push({
    text: `मिति: ${rasterDual.lineNe} ${toNepaliDigits(rasterTimeOnly)}`,
    align: 'left',
    fontSize: bodySize,
  });

  if (bill.customerName?.trim()) {
    specs.push({
      text: `Customer: ${bill.customerName.trim()}`,
      align: 'left',
      fontSize: bodySize,
    });
  }
  if (bill.customerPhone?.trim()) {
    specs.push({
      text: `Phone: ${bill.customerPhone.trim()}`,
      align: 'left',
      fontSize: bodySize,
    });
  }
  if (bill.customerPanVat?.trim()) {
    specs.push({
      text: `Buyer PAN/VAT: ${bill.customerPanVat.trim()}`,
      align: 'left',
      fontSize: bodySize,
      bold: true,
    });
    specs.push({
      text: `खरीददार पान/भ्याट: ${toNepaliDigits(bill.customerPanVat.trim())}`,
      align: 'left',
      fontSize: bodySize,
    });
  }

  specs.push({ text: '', align: 'left', fontSize: bodySize, isDivider: true });

  for (const item of bill.items) {
    const { enUpper, neOriginal } = formatProductNameForThermal(
      item.nameEn,
      item.nameNe,
    );
    const rasterDisplayName =
      enUpper && neOriginal && neOriginal !== item.nameEn?.trim()
        ? `${enUpper} (${neOriginal})`
        : enUpper || neOriginal || formatItemDisplayName(item);
    specs.push({
      text: rasterDisplayName,
      align: 'left',
      fontSize: bodySize,
      bold: true,
    });
    specs.push({
      text: formatItemCalculationLine(item),
      align: 'left',
      fontSize: bodySize,
    });
  }

  specs.push({ text: '', align: 'left', fontSize: bodySize, isDivider: true });

  specs.push({
    text: `Subtotal: Rs.${bill.subtotal.toFixed(2)}`,
    align: 'left',
    fontSize: bodySize,
  });
  specs.push({
    text: `Discount: Rs.${bill.discount.toFixed(2)}`,
    align: 'left',
    fontSize: bodySize,
  });
  specs.push({
    text: `TOTAL: ${settings.currency || 'NPR'} ${bill.total.toFixed(2)}`,
    align: 'left',
    fontSize: totalSize,
    bold: true,
  });
  specs.push({
    text: `Payment: ${bill.paymentMethod}`,
    align: 'left',
    fontSize: bodySize,
  });

  specs.push({ text: '', align: 'left', fontSize: bodySize, isDivider: true });

  specs.push({ text: 'धन्यवाद!', align: 'center', fontSize: subtitleSize, bold: true });
  specs.push({ text: 'फेरि आउनुहोला।', align: 'center', fontSize: bodySize });
  specs.push({ text: 'Thank you! Visit again.', align: 'center', fontSize: bodySize });

  // Layout pass: expand wrapped lines and compute total pixel height
  const renderedRows: Array<{
    text: string;
    align: 'left' | 'center';
    fontSize: number;
    bold: boolean;
    isDivider: boolean;
    rowHeight: number;
  }> = [];

  for (const spec of specs) {
    if (spec.isDivider) {
      renderedRows.push({
        text: '',
        align: 'left',
        fontSize: spec.fontSize,
        bold: false,
        isDivider: true,
        rowHeight: 16,
      });
      continue;
    }

    const weight = spec.bold || defaultBold ? '700' : '600';
    ctx.font = `${weight} ${spec.fontSize}px ${fontFamily}`;
    const wrapped = wrapTextForCanvas(ctx, spec.text, maxTextWidth);
    const rowHeight = Math.ceil(spec.fontSize * 1.48);
    for (const line of wrapped) {
      renderedRows.push({
        text: line,
        align: spec.align,
        fontSize: spec.fontSize,
        bold: Boolean(spec.bold),
        isDivider: false,
        rowHeight,
      });
    }
  }

  const paddingTop = 12;
  const paddingBottom = 20;
  const totalHeight =
    paddingTop +
    renderedRows.reduce((sum, row) => sum + row.rowHeight, 0) +
    paddingBottom;

  canvas.width = width;
  canvas.height = totalHeight;

  // White background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalHeight);

  // Crisp black text
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'top';

  let y = paddingTop;
  for (const row of renderedRows) {
    if (row.isDivider) {
      const lineY = Math.floor(y + row.rowHeight / 2);
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(paddingX, lineY);
      ctx.lineTo(width - paddingX, lineY);
      ctx.stroke();
      ctx.restore();
      y += row.rowHeight;
      continue;
    }

    const weight = row.bold || defaultBold ? '700' : '600';
    ctx.font = `${weight} ${row.fontSize}px ${fontFamily}`;
    if (row.align === 'center') {
      ctx.textAlign = 'center';
      ctx.fillText(row.text, width / 2, y);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(row.text, paddingX, y);
    }
    y += row.rowHeight;
  }

  const imageData = ctx.getImageData(0, 0, width, totalHeight);
  const pixels = imageData.data;
  const widthBytes = Math.ceil(width / 8);
  const monoBitmap = new Uint8Array(widthBytes * totalHeight);

  for (let py = 0; py < totalHeight; py++) {
    for (let px = 0; px < width; px++) {
      const idx = (py * width + px) * 4;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      const a = pixels[idx + 3];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      if (a > 110 && luminance < 195) {
        const byteIndex = py * widthBytes + (px >> 3);
        monoBitmap[byteIndex] |= 1 << (7 - (px & 7));
      }
    }
  }

  return encodeEscPosRasterImage(monoBitmap, width, totalHeight);
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  if (typeof btoa === 'function') {
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
      chunks.push(String.fromCharCode(...slice));
    }
    return btoa(chunks.join(''));
  }

  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;

    output += BASE64_CHARS[(triplet >> 18) & 0x3f];
    output += BASE64_CHARS[(triplet >> 12) & 0x3f];
    output += hasB1 ? BASE64_CHARS[(triplet >> 6) & 0x3f] : '=';
    output += hasB2 ? BASE64_CHARS[triplet & 0x3f] : '=';
  }
  return output;
}

export function base64ToUint8Array(base64: string): Uint8Array {
  if (!base64) return new Uint8Array(0);
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }

  const cleaned = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const outLength = Math.floor((cleaned.length * 3) / 4) - padding;
  const out = new Uint8Array(outLength);
  let outIdx = 0;

  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = BASE64_CHARS.indexOf(cleaned[i]);
    const c1 = BASE64_CHARS.indexOf(cleaned[i + 1]);
    const c2 = cleaned[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(cleaned[i + 2]);
    const c3 = cleaned[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(cleaned[i + 3]);
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;

    if (outIdx < outLength) out[outIdx++] = (triplet >> 16) & 0xff;
    if (outIdx < outLength) out[outIdx++] = (triplet >> 8) & 0xff;
    if (outIdx < outLength) out[outIdx++] = triplet & 0xff;
  }
  return out;
}
