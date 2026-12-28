import { jsPDF } from 'jspdf';
import type { Bill, PaperSize, ShopSettings } from '../types';
import {
  formatNPR,
  formatQuantity,
  formatRs,
  formatRsNe,
  formatUnitLabel,
  toNepaliDigits,
} from './formatters';
import { formatDualDateTime } from './nepaliDate';

const PAYMENT_LABELS_NE: Record<Bill['paymentMethod'], string> = {
  CASH: 'नगद',
  QR: 'क्यूआर',
  CARD: 'कार्ड',
  CREDIT: 'बाँकी',
  OTHER: 'अन्य',
};

function formatRateCompact(rate: number): string {
  const fixed = rate.toFixed(2);
  return fixed.endsWith('.00') ? rate.toFixed(0) : fixed;
}

function splitRP(val: number): { rs: string; ps: string } {
  const [rs, ps] = val.toFixed(2).split('.');
  return { rs, ps };
}

function toWordsInt(n: number): string {
  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];
  if (n === 0) return 'Zero';
  if (n < 20) return ones[n];
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ` ${ones[n % 10]}` : '');
  if (n < 1000) {
    return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${toWordsInt(n % 100)}` : ''}`;
  }
  if (n < 100000) {
    return `${toWordsInt(Math.floor(n / 1000))} Thousand${n % 1000 ? ` ${toWordsInt(n % 1000)}` : ''}`;
  }
  if (n < 10000000) {
    return `${toWordsInt(Math.floor(n / 100000))} Lakh${n % 100000 ? ` ${toWordsInt(n % 100000)}` : ''}`;
  }
  return `${toWordsInt(Math.floor(n / 10000000))} Crore${n % 10000000 ? ` ${toWordsInt(n % 10000000)}` : ''}`;
}

export function buildAmountInWords(total: number): string {
  const [rsStr, psStr] = total.toFixed(2).split('.');
  const rsNum = parseInt(rsStr, 10) || 0;
  const psNum = parseInt(psStr, 10) || 0;
  return `Rupees ${toWordsInt(rsNum)}${psNum > 0 ? ` and ${toWordsInt(psNum)} Paisa` : ''} Only`;
}

/**
 * Builds bilingual (English + Nepali) WhatsApp text with dual numerals (0-9 & ०-९)
 * and dual dates (B.S. / वि.सं. & A.D. / ई.सं.), tailored to either Full A4 Invoice
 * or Compact Thermal (58mm/80mm) format.
 */
export function buildWhatsAppBillText(
  bill: Bill,
  settings: ShopSettings,
  format: PaperSize = '58mm',
): string {
  const isA4 = format === 'A4';
  const divider = isA4 ? '══════════════════════' : '----------------------';
  const lines: string[] = [];
  const dualDate = formatDualDateTime(bill.createdAt);
  const shopHeader = [settings.shopNameNe, settings.shopNameEn].filter(Boolean).join(' / ');

  if (isA4) {
    lines.push(bill.vatEnabled ? '*कर बीजक / A4 TAX INVOICE*' : '*A4 INVOICE / पूरा बिल*');
  }
  lines.push(`*${shopHeader || 'MY KIRANA STORE'}*`);
  if (settings.address) lines.push(settings.address);
  if (settings.addressNe && settings.addressNe !== settings.address) {
    lines.push(settings.addressNe);
  }
  if (settings.phone) {
    lines.push(`Phone / फोन: ${settings.phone} (${toNepaliDigits(settings.phone)})`);
  }
  if (settings.panVatNumber) {
    lines.push(`PAN/VAT / पान: ${settings.panVatNumber} (${toNepaliDigits(settings.panVatNumber)})`);
  }
  if (settings.proprietorName?.trim()) {
    lines.push(`प्रोप्राइटर / Prop.: ${settings.proprietorName.trim()}`);
  }
  if (!isA4 && bill.vatEnabled) {
    lines.push('*कर बीजक / TAX INVOICE*');
  }

  lines.push(divider);
  lines.push(`Bill No / बिल नं.: *#${bill.billNumber}* (${toNepaliDigits(bill.billNumber)})`);
  lines.push(`Date (B.S./A.D.): ${dualDate.lineEn} ${dualDate.timeEn}`);
  lines.push(`मिति (वि.सं./ई.सं.): ${dualDate.lineNe} ${dualDate.timeNe}`);
  if (bill.customerName) {
    lines.push(
      isA4
        ? `Buyer's Name / खरीददारको नाम: ${bill.customerName}`
        : `Customer / ग्राहक: ${bill.customerName}`,
    );
  }
  if (bill.customerPhone) {
    lines.push(`Phone / फोन: ${bill.customerPhone} (${toNepaliDigits(bill.customerPhone)})`);
  }
  if (bill.customerPanVat) {
    lines.push(
      `Buyer PAN/VAT / ग्राहक पान: ${bill.customerPanVat} (${toNepaliDigits(bill.customerPanVat)})`,
    );
  }
  lines.push(divider);

  if (isA4) {
    lines.push('*विवरण / Particulars:*');
  }

  bill.items.forEach((item, idx) => {
    const name =
      item.nameEn && item.nameNe && item.nameEn !== item.nameNe
        ? `${item.nameEn} (${item.nameNe})`
        : item.nameEn || item.nameNe;
    const qtyEn = formatQuantity(item.quantity, item.quantityUnit, 'en');
    const qtyNe = toNepaliDigits(formatQuantity(item.quantity, item.quantityUnit, 'ne'));
    const rateCompact = formatRateCompact(item.rate);
    const rateEn = `Rs.${rateCompact}/${item.rateUnit}`;
    const rateNe = `रु.${toNepaliDigits(rateCompact)}/${formatUnitLabel(item.rateUnit, 'ne')}`;
    const boxPiecesNote =
      item.quantityUnit === 'Box' && item.piecesPerBox && item.piecesPerBox > 0
        ? ` (${item.quantity * item.piecesPerBox} pcs / ${toNepaliDigits(item.quantity * item.piecesPerBox)} पिस)`
        : '';

    lines.push(`${idx + 1} (${toNepaliDigits(idx + 1)}). *${name}*`);
    lines.push(`   ${qtyEn}${boxPiecesNote} × ${rateEn} = ${formatRs(item.amount)}`);
    lines.push(`   ${qtyNe} × ${rateNe} = ${formatRsNe(item.amount)}`);
  });

  lines.push(divider);
  lines.push(
    `Subtotal / उप-जम्मा: ${formatRs(bill.subtotal)} (${formatRsNe(bill.subtotal)})`,
  );
  if (bill.discount > 0 || isA4) {
    const discLabel =
      bill.discountType === 'percent' && bill.discountValue
        ? `Discount / छुट (${bill.discountValue}% / ${toNepaliDigits(bill.discountValue)}%)`
        : 'Discount / छुट';
    lines.push(
      `${discLabel}: ${bill.discount > 0 ? '-' : ''}${formatRs(bill.discount)} (${formatRsNe(bill.discount)})`,
    );
  }
  if (bill.vatEnabled) {
    const taxable = bill.taxableAmount ?? Math.max(0, bill.subtotal - bill.discount);
    const vatRate = bill.vatRate ?? 13;
    lines.push(`Taxable / करयोग्य: ${formatRs(taxable)} (${formatRsNe(taxable)})`);
    lines.push(
      `VAT / भ्याट (${vatRate}% / ${toNepaliDigits(vatRate)}%): +${formatRs(bill.vatAmount ?? 0)} (+${formatRsNe(bill.vatAmount ?? 0)})`,
    );
  }
  if (typeof bill.roundOff === 'number' && bill.roundOff !== 0) {
    const sign = bill.roundOff > 0 ? '+' : '-';
    lines.push(
      `Round Off / राउन्डिङ: ${sign}${formatRs(Math.abs(bill.roundOff))} (${sign}${formatRsNe(Math.abs(bill.roundOff))})`,
    );
  }

  lines.push(
    `*TOTAL / कुल जम्मा: ${formatNPR(bill.total, false)} (${formatRsNe(bill.total, !Number.isInteger(bill.total))})*`,
  );
  if (isA4) {
    lines.push(`In Words / शब्दमा: ${buildAmountInWords(bill.total)}`);
  }
  lines.push(
    `Payment / भुक्तानी: ${bill.paymentMethod} / ${PAYMENT_LABELS_NE[bill.paymentMethod]}`,
  );
  if (bill.paymentMethod === 'CREDIT') {
    if ((bill.paidAmount ?? 0) > 0) {
      lines.push(
        `Paid / बुझाएको: ${formatRs(bill.paidAmount ?? 0)} (${formatRsNe(bill.paidAmount ?? 0)})`,
      );
    }
    lines.push(
      `*Due / बाँकी रकम: ${formatRs(bill.dueAmount ?? bill.total)} (${formatRsNe(bill.dueAmount ?? bill.total)})*`,
    );
  }

  lines.push(divider);
  lines.push('धन्यवाद! फेरि आउनुहोला।');
  lines.push('Thank you! Visit again.');
  if (isA4) {
    lines.push('— विक्रेता (Seller)');
  }
  return lines.join('\n');
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  if (!text) return [''];
  if (ctx.measureText(text).width <= maxWidth) return [text];
  const words = text.split(' ');
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const cand = line ? `${line} ${w}` : w;
    if (ctx.measureText(cand).width <= maxWidth) {
      line = cand;
    } else {
      if (line) out.push(line);
      if (ctx.measureText(w).width <= maxWidth) {
        line = w;
      } else {
        // Hard-wrap an overly long single token
        let slice = '';
        for (const ch of w) {
          if (ctx.measureText(slice + ch).width > maxWidth && slice) {
            out.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        line = slice;
      }
    }
  }
  if (line) out.push(line);
  return out.length > 0 ? out : [''];
}

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  color = '#64748b',
  dash: number[] = [6, 5],
  lineWidth = 1.2,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

type ThermalDrawOp =
  | {
      kind: 'center';
      text: string;
      font: string;
      color: string;
      lineH: number;
      gapAfter?: number;
    }
  | {
      kind: 'divider';
      dotted?: boolean;
      spaceBefore?: number;
      spaceAfter?: number;
    }
  | {
      kind: 'kv';
      leftLines: Array<{ text: string; font: string; color: string; lineH: number }>;
      rightLines: Array<{ text: string; font: string; color: string; lineH: number }>;
      gapAfter?: number;
    }
  | {
      kind: 'left';
      text: string;
      font: string;
      color: string;
      lineH: number;
      gapAfter?: number;
    };

/**
 * Draws a razor-sharp 3x Ultra-HD Thermal Receipt PNG that visually mirrors
 * ReceiptView (58mm / 80mm): centered shop header, crisp dashed dividers,
 * left-label/right-value columns, dual English + Nepali numerals, and dual
 * B.S. (वि.सं.) + A.D. (ई.सं.) dates.
 */
function renderThermalReceiptCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  bill: Bill,
  settings: ShopSettings,
  format: '58mm' | '80mm',
): void {
  // 3x Retina scale -> 1260px (58mm) or 1440px (80mm) crisp PNG that stays crystal-clear on WhatsApp
  const scale = 3;
  const W = format === '80mm' ? 480 : 420;
  const outerMargin = 16;
  const cardPadX = 24;
  const cardPadY = 26;
  const contentLeft = outerMargin + cardPadX;
  const contentRight = W - outerMargin - cardPadX;
  const innerW = contentRight - contentLeft;

  const fontMono =
    '"JetBrains Mono", "Roboto Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Noto Sans Devanagari", monospace';
  const fontDeva =
    '"Noto Sans Devanagari", "Inter", system-ui, -apple-system, sans-serif';

  const fTitleEn = `800 21px ${fontMono}`;
  const fTitleNe = `700 19px ${fontDeva}`;
  const fSub = `500 13.5px ${fontDeva}`;
  const fSubSmall = `500 12px ${fontDeva}`;
  const fBody = `500 13.5px ${fontMono}`;
  const fBodyBold = `700 14px ${fontMono}`;
  const fBodyNe = `500 12.5px ${fontDeva}`;
  const fBodyNeBold = `700 13.5px ${fontDeva}`;
  const fTotal = `800 18px ${fontMono}`;
  const fTotalNe = `700 14.5px ${fontDeva}`;

  const dualDate = formatDualDateTime(bill.createdAt);
  const ops: ThermalDrawOp[] = [];

  const pushCenteredWrapped = (
    text: string,
    font: string,
    color: string,
    lineH: number,
    gapAfter = 2,
  ) => {
    ctx.font = font;
    const wrapped = wrapText(ctx, text, innerW);
    wrapped.forEach((line, idx) => {
      ops.push({
        kind: 'center',
        text: line,
        font,
        color,
        lineH,
        gapAfter: idx === wrapped.length - 1 ? gapAfter : 0,
      });
    });
  };

  // --- SHOP HEADER (Centered) ---
  if (settings.shopNameEn?.trim()) {
    pushCenteredWrapped(
      settings.shopNameEn.trim().toUpperCase(),
      fTitleEn,
      '#020617',
      26,
      3,
    );
  }
  if (settings.shopNameNe?.trim()) {
    pushCenteredWrapped(settings.shopNameNe.trim(), fTitleNe, '#020617', 24, 4);
  }
  if (settings.address?.trim()) {
    pushCenteredWrapped(settings.address.trim(), fSub, '#334155', 19, 1);
  }
  if (settings.addressNe?.trim() && settings.addressNe.trim() !== settings.address?.trim()) {
    pushCenteredWrapped(settings.addressNe.trim(), fSub, '#334155', 19, 2);
  }
  if (settings.phone?.trim()) {
    pushCenteredWrapped(`Tel: ${settings.phone.trim()}`, fSub, '#1e293b', 18, 0);
    pushCenteredWrapped(
      `फोन: ${toNepaliDigits(settings.phone.trim())}`,
      fSubSmall,
      '#475569',
      17,
      2,
    );
  }
  if (settings.panVatNumber?.trim()) {
    pushCenteredWrapped(
      `PAN/VAT: ${settings.panVatNumber.trim()}`,
      fSub,
      '#1e293b',
      18,
      0,
    );
    pushCenteredWrapped(
      `पान/भ्याट: ${toNepaliDigits(settings.panVatNumber.trim())}`,
      fSubSmall,
      '#475569',
      17,
      2,
    );
  }
  if (bill.vatEnabled) {
    pushCenteredWrapped('कर बीजक / TAX INVOICE', fBodyNeBold, '#020617', 20, 2);
  }

  ops.push({ kind: 'divider', spaceBefore: 8, spaceAfter: 10 });

  // --- BILL METADATA (Two-Column Left/Right) ---
  ops.push({
    kind: 'kv',
    leftLines: [{ text: 'Bill No / बिल नं:', font: fBodyNeBold, color: '#020617', lineH: 20 }],
    rightLines: [
      {
        text: `${bill.billNumber} / ${toNepaliDigits(bill.billNumber)}`,
        font: fBodyBold,
        color: '#020617',
        lineH: 20,
      },
    ],
    gapAfter: 5,
  });

  ops.push({
    kind: 'kv',
    leftLines: [
      { text: 'Date /', font: fBodyNe, color: '#0f172a', lineH: 18 },
      { text: 'मिति:', font: fBodyNe, color: '#0f172a', lineH: 18 },
    ],
    rightLines: [
      {
        text: `${dualDate.bsEn} ${dualDate.timeEn}`,
        font: fBodyBold,
        color: '#020617',
        lineH: 19,
      },
      { text: dualDate.adEn, font: fSubSmall, color: '#334155', lineH: 17 },
      {
        text: `${dualDate.bsNe} (${dualDate.adNe})`,
        font: fSubSmall,
        color: '#475569',
        lineH: 17,
      },
      { text: dualDate.timeNe, font: fSubSmall, color: '#475569', lineH: 16 },
    ],
    gapAfter: 4,
  });

  if (bill.customerName?.trim()) {
    ops.push({
      kind: 'kv',
      leftLines: [{ text: 'Customer / ग्राहक:', font: fBodyNe, color: '#0f172a', lineH: 18 }],
      rightLines: [{ text: bill.customerName.trim(), font: fBodyNeBold, color: '#020617', lineH: 18 }],
      gapAfter: 3,
    });
  }
  if (bill.customerPhone?.trim()) {
    ops.push({
      kind: 'kv',
      leftLines: [{ text: 'Phone / फोन:', font: fBodyNe, color: '#0f172a', lineH: 18 }],
      rightLines: [
        { text: bill.customerPhone.trim(), font: fBody, color: '#020617', lineH: 18 },
        { text: toNepaliDigits(bill.customerPhone.trim()), font: fSubSmall, color: '#475569', lineH: 16 },
      ],
      gapAfter: 3,
    });
  }
  if (bill.customerPanVat?.trim()) {
    ops.push({
      kind: 'kv',
      leftLines: [{ text: 'Buyer PAN / पान:', font: fBodyNe, color: '#0f172a', lineH: 18 }],
      rightLines: [
        { text: bill.customerPanVat.trim(), font: fBody, color: '#020617', lineH: 18 },
        { text: toNepaliDigits(bill.customerPanVat.trim()), font: fSubSmall, color: '#475569', lineH: 16 },
      ],
      gapAfter: 3,
    });
  }

  ops.push({ kind: 'divider', spaceBefore: 8, spaceAfter: 10 });

  // --- LINE ITEMS (Identical to Live ReceiptView) ---
  bill.items.forEach((item, idx) => {
    const displayName =
      item.nameEn && item.nameNe && item.nameEn !== item.nameNe
        ? `${item.nameEn} (${item.nameNe})`
        : item.nameEn || item.nameNe;
    const qtyEn = formatQuantity(item.quantity, item.quantityUnit, 'en');
    const qtyNe = toNepaliDigits(formatQuantity(item.quantity, item.quantityUnit, 'ne'));
    const rateCompact = formatRateCompact(item.rate);
    const rateEn = `Rs.${rateCompact}/${item.rateUnit}`;
    const rateNe = `रु.${toNepaliDigits(rateCompact)}/${formatUnitLabel(item.rateUnit, 'ne')}`;
    const amountEn = formatRs(item.amount);
    const amountNe = formatRsNe(item.amount);
    const boxNoteEn =
      item.quantityUnit === 'Box' && item.piecesPerBox && item.piecesPerBox > 0
        ? ` (${item.quantity * item.piecesPerBox} pcs)`
        : '';
    const boxNoteNe =
      item.quantityUnit === 'Box' && item.piecesPerBox && item.piecesPerBox > 0
        ? ` (${toNepaliDigits(item.quantity * item.piecesPerBox)} पिस)`
        : '';

    ctx.font = fBodyNeBold;
    const nameWrapped = wrapText(ctx, displayName, innerW);
    nameWrapped.forEach((nl) => {
      ops.push({
        kind: 'left',
        text: nl,
        font: fBodyNeBold,
        color: '#020617',
        lineH: 19,
        gapAfter: 1,
      });
    });

    ops.push({
      kind: 'kv',
      leftLines: [
        {
          text: `${qtyEn}${boxNoteEn} × ${rateEn}`,
          font: fBody,
          color: '#1e293b',
          lineH: 18,
        },
        {
          text: `${qtyNe}${boxNoteNe} × ${rateNe}`,
          font: fSubSmall,
          color: '#475569',
          lineH: 17,
        },
      ],
      rightLines: [
        { text: `= ${amountEn}`, font: fBodyBold, color: '#020617', lineH: 18 },
        { text: `= ${amountNe}`, font: fSubSmall, color: '#475569', lineH: 17 },
      ],
      gapAfter: idx === bill.items.length - 1 ? 2 : 9,
    });
  });

  ops.push({ kind: 'divider', spaceBefore: 8, spaceAfter: 10 });

  // --- TOTALS SECTION (Two-Column Left/Right) ---
  ops.push({
    kind: 'kv',
    leftLines: [{ text: 'Subtotal / उप-जम्मा:', font: fBodyNe, color: '#0f172a', lineH: 19 }],
    rightLines: [
      { text: formatRs(bill.subtotal), font: fBody, color: '#020617', lineH: 19 },
      { text: formatRsNe(bill.subtotal), font: fSubSmall, color: '#475569', lineH: 16 },
    ],
    gapAfter: 5,
  });

  const discountLabel =
    bill.discountType === 'percent' && bill.discountValue
      ? `Discount / छुट (${bill.discountValue}% / ${toNepaliDigits(bill.discountValue)}%):`
      : 'Discount / छुट:';
  ops.push({
    kind: 'kv',
    leftLines: [{ text: discountLabel, font: fBodyNe, color: '#0f172a', lineH: 19 }],
    rightLines: [
      { text: formatRs(bill.discount), font: fBody, color: '#020617', lineH: 19 },
      { text: formatRsNe(bill.discount), font: fSubSmall, color: '#475569', lineH: 16 },
    ],
    gapAfter: 5,
  });

  if (bill.vatEnabled) {
    const taxable = bill.taxableAmount ?? Math.max(0, bill.subtotal - bill.discount);
    const vatRate = bill.vatRate ?? 13;
    ops.push({
      kind: 'kv',
      leftLines: [{ text: 'Taxable / करयोग्य:', font: fBodyNe, color: '#0f172a', lineH: 19 }],
      rightLines: [
        { text: formatRs(taxable), font: fBody, color: '#020617', lineH: 19 },
        { text: formatRsNe(taxable), font: fSubSmall, color: '#475569', lineH: 16 },
      ],
      gapAfter: 5,
    });
    ops.push({
      kind: 'kv',
      leftLines: [
        {
          text: `VAT / भ्याट (${vatRate}% / ${toNepaliDigits(vatRate)}%):`,
          font: fBodyNeBold,
          color: '#020617',
          lineH: 19,
        },
      ],
      rightLines: [
        { text: `+${formatRs(bill.vatAmount ?? 0)}`, font: fBodyBold, color: '#020617', lineH: 19 },
        { text: `+${formatRsNe(bill.vatAmount ?? 0)}`, font: fSubSmall, color: '#475569', lineH: 16 },
      ],
      gapAfter: 5,
    });
  }

  if (typeof bill.roundOff === 'number' && bill.roundOff !== 0) {
    const sign = bill.roundOff > 0 ? '+' : '-';
    ops.push({
      kind: 'kv',
      leftLines: [{ text: 'Round Off / राउन्डिङ:', font: fBodyNe, color: '#0f172a', lineH: 19 }],
      rightLines: [
        { text: `${sign}${formatRs(Math.abs(bill.roundOff))}`, font: fBody, color: '#020617', lineH: 19 },
        {
          text: `${sign}${formatRsNe(Math.abs(bill.roundOff))}`,
          font: fSubSmall,
          color: '#475569',
          lineH: 16,
        },
      ],
      gapAfter: 5,
    });
  }

  ops.push({ kind: 'divider', dotted: true, spaceBefore: 4, spaceAfter: 8 });

  // BIG TOTAL ROW
  ops.push({
    kind: 'kv',
    leftLines: [
      { text: 'TOTAL', font: fTotal, color: '#020617', lineH: 23 },
      { text: 'कुल जम्मा:', font: fTotalNe, color: '#020617', lineH: 20 },
    ],
    rightLines: [
      { text: formatNPR(bill.total, false), font: fTotal, color: '#020617', lineH: 23 },
      {
        text: formatRsNe(bill.total, !Number.isInteger(bill.total)),
        font: fTotalNe,
        color: '#020617',
        lineH: 20,
      },
    ],
    gapAfter: 8,
  });

  ops.push({
    kind: 'kv',
    leftLines: [{ text: 'Payment / भुक्तानी:', font: fBodyNe, color: '#0f172a', lineH: 19 }],
    rightLines: [
      {
        text: `${bill.paymentMethod} / ${PAYMENT_LABELS_NE[bill.paymentMethod]}`,
        font: fBodyNeBold,
        color: '#020617',
        lineH: 19,
      },
    ],
    gapAfter: 4,
  });

  if (bill.paymentMethod === 'CREDIT') {
    if ((bill.paidAmount ?? 0) > 0) {
      ops.push({
        kind: 'kv',
        leftLines: [{ text: 'Paid / बुझाएको:', font: fBodyNe, color: '#0f172a', lineH: 19 }],
        rightLines: [
          { text: formatRs(bill.paidAmount ?? 0), font: fBody, color: '#020617', lineH: 19 },
          { text: formatRsNe(bill.paidAmount ?? 0), font: fSubSmall, color: '#475569', lineH: 16 },
        ],
        gapAfter: 4,
      });
    }
    ops.push({
      kind: 'kv',
      leftLines: [{ text: 'Due / बाँकी रकम:', font: fBodyNeBold, color: '#b91c1c', lineH: 19 }],
      rightLines: [
        { text: formatRs(bill.dueAmount ?? bill.total), font: fBodyBold, color: '#b91c1c', lineH: 19 },
        { text: formatRsNe(bill.dueAmount ?? bill.total), font: fSubSmall, color: '#b91c1c', lineH: 16 },
      ],
      gapAfter: 4,
    });
  }

  ops.push({ kind: 'divider', spaceBefore: 8, spaceAfter: 12 });

  // --- FOOTER (Centered) ---
  pushCenteredWrapped('धन्यवाद!', fTitleNe, '#020617', 23, 2);
  pushCenteredWrapped('फेरि आउनुहोला।', fSub, '#0f172a', 19, 3);
  pushCenteredWrapped('Thank you! Visit again.', fSubSmall, '#475569', 18, 0);

  // --- MEASURE EXACT HEIGHT ---
  let contentH = 0;
  for (const op of ops) {
    if (op.kind === 'center' || op.kind === 'left') {
      contentH += op.lineH + (op.gapAfter ?? 0);
    } else if (op.kind === 'divider') {
      contentH += (op.spaceBefore ?? 6) + 2 + (op.spaceAfter ?? 6);
    } else if (op.kind === 'kv') {
      const leftH = op.leftLines.reduce((s, l) => s + l.lineH, 0);
      const rightH = op.rightLines.reduce((s, l) => s + l.lineH, 0);
      contentH += Math.max(leftH, rightH) + (op.gapAfter ?? 0);
    }
  }

  const H = outerMargin * 2 + cardPadY * 2 + contentH;
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);

  ctx.save();
  ctx.scale(scale, scale);

  // Soft outer backdrop + crisp white receipt card with rounded border (matches Live Preview)
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, W, H);

  drawRoundedRect(ctx, outerMargin, outerMargin, W - outerMargin * 2, H - outerMargin * 2, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textBaseline = 'top';
  let y = outerMargin + cardPadY;

  for (const op of ops) {
    if (op.kind === 'center') {
      ctx.font = op.font;
      ctx.fillStyle = op.color;
      ctx.textAlign = 'center';
      ctx.fillText(op.text, W / 2, y, innerW);
      y += op.lineH + (op.gapAfter ?? 0);
    } else if (op.kind === 'left') {
      ctx.font = op.font;
      ctx.fillStyle = op.color;
      ctx.textAlign = 'left';
      ctx.fillText(op.text, contentLeft, y, innerW);
      y += op.lineH + (op.gapAfter ?? 0);
    } else if (op.kind === 'divider') {
      y += op.spaceBefore ?? 6;
      drawDashedLine(
        ctx,
        contentLeft,
        contentRight,
        y,
        op.dotted ? '#cbd5e1' : '#94a3b8',
        op.dotted ? [2, 3] : [6, 5],
        op.dotted ? 1.2 : 1.4,
      );
      y += 2 + (op.spaceAfter ?? 6);
    } else if (op.kind === 'kv') {
      let maxLeftActual = 0;
      for (const l of op.leftLines) {
        ctx.font = l.font;
        maxLeftActual = Math.max(maxLeftActual, ctx.measureText(l.text).width);
      }
      const leftCap = Math.min(maxLeftActual, innerW * 0.58);
      const rightCap = Math.max(innerW * 0.38, innerW - leftCap - 10);

      let ly = y;
      ctx.textAlign = 'left';
      for (const l of op.leftLines) {
        ctx.font = l.font;
        ctx.fillStyle = l.color;
        ctx.fillText(l.text, contentLeft, ly, innerW * 0.62);
        ly += l.lineH;
      }
      let ry = y;
      ctx.textAlign = 'right';
      for (const r of op.rightLines) {
        ctx.font = r.font;
        ctx.fillStyle = r.color;
        ctx.fillText(r.text, contentRight, ry, rightCap);
        ry += r.lineH;
      }
      y = Math.max(ly, ry) + (op.gapAfter ?? 0);
    }
  }

  ctx.restore();
}

/**
 * Draws a razor-sharp 2x Ultra-HD A4 Full Page Invoice PNG (2000px wide) that
 * visually mirrors ReceiptView's A4 Tax Invoice: 9-box PAN grid, full bordered
 * Rs./Ps. columns, dual English + Nepali numerals, and dual B.S./A.D. dates.
 */
function renderA4InvoiceCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  bill: Bill,
  settings: ShopSettings,
  scale = 2,
): void {
  const W = 1000;
  const pad = 44;
  const innerW = W - pad * 2;
  const fontSans =
    '"Noto Sans Devanagari", "Inter", system-ui, -apple-system, sans-serif';
  const dualDate = formatDualDateTime(bill.createdAt);

  const hasVat = Boolean(bill.vatEnabled);
  const hasRoundOff = typeof bill.roundOff === 'number' && bill.roundOff !== 0;
  const rowH = 54;
  const summaryRows = 3 + (hasVat ? 2 : 0) + (hasRoundOff ? 1 : 0);
  const itemCount = Math.max(bill.items.length, 6);
  const panDigits = (settings.panVatNumber || '').replace(/\s+/g, '').slice(0, 9);

  // Measure header height dynamically
  const shopPrimary = settings.shopNameNe || settings.shopNameEn || 'MY KIRANA STORE';
  const shopSecondary =
    settings.shopNameNe && settings.shopNameEn && settings.shopNameNe !== settings.shopNameEn
      ? settings.shopNameEn
      : '';

  const headerEstimate =
    32 + // top phone / PAN line
    42 + // shop primary
    (shopSecondary ? 28 : 0) +
    (settings.address ? 22 : 0) +
    (settings.addressNe && settings.addressNe !== settings.address ? 22 : 0) +
    (hasVat ? 42 : 0) +
    22 + // divider
    54 + // bill no + date (2 lines)
    44 + // 9-box PAN row
    64; // Buyer's Name + Address/Phone dotted rows

  const tableHeadH = 66;
  const summaryRowH = 48;
  const footerH = 110;
  const H = Math.max(
    1180,
    pad * 2 + headerEstimate + tableHeadH + itemCount * rowH + summaryRows * summaryRowH + footerH,
  );

  canvas.width = W * scale;
  canvas.height = H * scale;

  ctx.save();
  ctx.scale(scale, scale);

  // Crisp white page + outer invoice border
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(pad - 14, pad - 14, innerW + 28, H - (pad - 14) * 2);

  ctx.fillStyle = '#0f172a';
  ctx.textBaseline = 'top';
  let y = pad;

  // Top row: Phone & Proprietor Name (seller PAN is shown once in the 9-box grid below)
  ctx.font = `600 15px ${fontSans}`;
  ctx.textAlign = 'left';
  ctx.fillText(
    settings.phone
      ? `फोन / Phone: ${settings.phone} (${toNepaliDigits(settings.phone)})`
      : 'फोन / Phone: —',
    pad,
    y,
  );
  ctx.textAlign = 'right';
  ctx.fillText(
    `प्रोप्राइटर / Prop.: ${settings.proprietorName?.trim() || '—'}`,
    W - pad,
    y,
  );
  y += 28;

  // Centered Shop Name + Address
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 32px ${fontSans}`;
  ctx.fillText(shopPrimary, W / 2, y);
  y += 40;

  if (shopSecondary) {
    ctx.font = `700 20px ${fontSans}`;
    ctx.fillStyle = '#1f2937';
    ctx.fillText(shopSecondary, W / 2, y);
    y += 26;
  }

  ctx.fillStyle = '#374151';
  ctx.font = `500 15px ${fontSans}`;
  if (settings.address) {
    ctx.fillText(settings.address, W / 2, y);
    y += 21;
  }
  if (settings.addressNe && settings.addressNe !== settings.address) {
    ctx.fillText(settings.addressNe, W / 2, y);
    y += 21;
  }
  if (hasVat) {
    y += 5;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(W / 2 - 135, y, 270, 30);
    ctx.fillStyle = '#0f172a';
    ctx.font = `800 15px ${fontSans}`;
    ctx.fillText('कर बीजक / TAX INVOICE', W / 2, y + 6);
    y += 38;
  }

  y += 6;
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(W - pad, y);
  ctx.stroke();
  y += 14;

  // Bill No & Dual Date (B.S. + A.D.)
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.font = `700 16px ${fontSans}`;
  ctx.fillText(
    `चलानी / बिल नं. (Bill No): ${bill.billNumber} / ${toNepaliDigits(bill.billNumber)}`,
    pad,
    y,
  );
  ctx.textAlign = 'right';
  ctx.fillText(`कारोबार मिति (Date): ${dualDate.lineEn} ${dualDate.timeEn}`, W - pad, y);
  y += 22;
  ctx.font = `600 14px ${fontSans}`;
  ctx.fillStyle = '#374151';
  ctx.fillText(`${dualDate.lineNe} ${dualDate.timeNe}`, W - pad, y);
  y += 26;

  // 9-Box PAN Grid (matching ReceiptView A4)
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.font = `700 15px ${fontSans}`;
  const panLabel = 'स्थायी लेखा नम्बर (PAN):';
  ctx.fillText(panLabel, pad, y + 7);
  const panBoxStartX = pad + ctx.measureText(panLabel).width + 12;
  const boxW = 30;
  const boxH = 34;
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(panBoxStartX, y, boxW * 9, boxH);
  for (let i = 0; i < 9; i++) {
    const bx = panBoxStartX + i * boxW;
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(bx, y);
      ctx.lineTo(bx, y + boxH);
      ctx.stroke();
    }
    const ch = panDigits[i] || '';
    if (ch) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 13px ${fontSans}`;
      ctx.fillText(ch, bx + boxW / 2, y + 3);
      ctx.fillStyle = '#4b5563';
      ctx.font = `600 11px ${fontSans}`;
      ctx.fillText(toNepaliDigits(ch), bx + boxW / 2, y + 18);
    }
  }
  y += boxH + 14;

  // Buyer's Name & Address/Phone with dotted underlines
  const drawDottedField = (label: string, value: string) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `600 15px ${fontSans}`;
    ctx.fillText(label, pad, y);
    const lx = pad + ctx.measureText(label).width + 8;
    if (value) {
      ctx.font = `700 15px ${fontSans}`;
      ctx.fillText(value, lx + 4, y);
    }
    drawDashedLine(ctx, lx, W - pad, y + 20, '#374151', [2, 3], 1.2);
    y += 28;
  };

  drawDottedField("खरीददारको नाम (Buyer's Name):", bill.customerName || '');
  const buyerExtra = [
    bill.customerPhone ? `${bill.customerPhone} (${toNepaliDigits(bill.customerPhone)})` : '',
    bill.customerPanVat
      ? `Buyer PAN/VAT: ${bill.customerPanVat} (${toNepaliDigits(bill.customerPanVat)})`
      : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  drawDottedField('ठेगाना / फोन (Address / Phone):', buyerExtra);
  y += 6;

  // --- 6-COLUMN TABLE (S.N., Particulars, Qty, Rate, Rs., Ps.) ---
  const colWidths = [64, 344, 152, 152, 134, 66]; // total = 912 === innerW
  const colX: number[] = [pad];
  for (let i = 0; i < colWidths.length; i++) {
    colX.push(colX[i] + colWidths[i]);
  }

  // Table Header (2-tier header matching ReceiptView)
  ctx.fillStyle = '#f3f4f6';
  ctx.fillRect(pad, y, innerW, tableHeadH);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 2;
  ctx.strokeRect(pad, y, innerW, tableHeadH);

  // Vertical dividers for columns 1..4 full height, column 5 only lower half
  for (let i = 1; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(colX[i], y);
    ctx.lineTo(colX[i], y + tableHeadH);
    ctx.stroke();
  }
  const midHeadY = y + 32;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(colX[4], midHeadY);
  ctx.lineTo(colX[6], midHeadY);
  ctx.moveTo(colX[5], midHeadY);
  ctx.lineTo(colX[5], y + tableHeadH);
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  const mainHeaders = [
    ['क्र.सं.', 'S.N.'],
    ['विवरण', 'Particulars'],
    ['परिमाण', 'Qty / Wt.'],
    ['दर', 'Rate'],
  ];
  mainHeaders.forEach(([ne, en], idx) => {
    const cx = colX[idx] + colWidths[idx] / 2;
    ctx.font = `700 15px ${fontSans}`;
    ctx.fillText(ne, cx, y + 13);
    ctx.font = `500 13px ${fontSans}`;
    ctx.fillText(en, cx, y + 36);
  });
  ctx.font = `700 14px ${fontSans}`;
  ctx.fillText('जम्मा रकम / Amount', (colX[4] + colX[6]) / 2, y + 9);
  ctx.font = `700 13.5px ${fontSans}`;
  ctx.fillText('रु. (Rs.)', colX[4] + colWidths[4] / 2, midHeadY + 9);
  ctx.fillText('पै. (Ps.)', colX[5] + colWidths[5] / 2, midHeadY + 9);

  y += tableHeadH;

  // Item Rows
  for (let i = 0; i < itemCount; i++) {
    const item = bill.items[i];
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(pad, y, innerW, rowH);
    for (let c = 1; c < colWidths.length; c++) {
      ctx.beginPath();
      ctx.moveTo(colX[c], y);
      ctx.lineTo(colX[c], y + rowH);
      ctx.stroke();
    }
    if (item) {
      const displayName =
        item.nameEn && item.nameNe && item.nameEn !== item.nameNe
          ? `${item.nameEn} (${item.nameNe})`
          : item.nameEn || item.nameNe;
      const qtyEn = formatQuantity(item.quantity, item.quantityUnit, 'en');
      const qtyNe = toNepaliDigits(formatQuantity(item.quantity, item.quantityUnit, 'ne'));
      const boxEn =
        item.quantityUnit === 'Box' && item.piecesPerBox && item.piecesPerBox > 0
          ? ` (${item.quantity * item.piecesPerBox} pcs)`
          : '';
      const boxNe =
        item.quantityUnit === 'Box' && item.piecesPerBox && item.piecesPerBox > 0
          ? ` (${toNepaliDigits(item.quantity * item.piecesPerBox)} पिस)`
          : '';
      const rateC = formatRateCompact(item.rate);
      const rateEn = `Rs.${rateC}/${item.rateUnit}`;
      const rateNe = `रु.${toNepaliDigits(rateC)}/${formatUnitLabel(item.rateUnit, 'ne')}`;
      const rp = splitRP(item.amount);

      // S.N.
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.font = `700 14.5px ${fontSans}`;
      ctx.fillText(String(i + 1), colX[0] + colWidths[0] / 2, y + 8);
      ctx.fillStyle = '#4b5563';
      ctx.font = `500 13px ${fontSans}`;
      ctx.fillText(toNepaliDigits(i + 1), colX[0] + colWidths[0] / 2, y + 29);

      // Particulars
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.font = `700 15px ${fontSans}`;
      const nameLines = wrapText(ctx, displayName, colWidths[1] - 18).slice(0, 2);
      nameLines.forEach((nl, li) => {
        ctx.fillText(nl, colX[1] + 10, y + (nameLines.length === 1 ? 18 : 7 + li * 20));
      });

      // Qty
      ctx.textAlign = 'center';
      ctx.font = `600 13.5px ${fontSans}`;
      ctx.fillText(`${qtyEn}${boxEn}`, colX[2] + colWidths[2] / 2, y + 8, colWidths[2] - 8);
      ctx.fillStyle = '#4b5563';
      ctx.font = `500 12.5px ${fontSans}`;
      ctx.fillText(`${qtyNe}${boxNe}`, colX[2] + colWidths[2] / 2, y + 29, colWidths[2] - 8);

      // Rate
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'right';
      ctx.font = `600 13.5px ${fontSans}`;
      ctx.fillText(rateEn, colX[4] - 8, y + 8, colWidths[3] - 12);
      ctx.fillStyle = '#4b5563';
      ctx.font = `500 12.5px ${fontSans}`;
      ctx.fillText(rateNe, colX[4] - 8, y + 29, colWidths[3] - 12);

      // Rs.
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 15px ${fontSans}`;
      ctx.fillText(rp.rs, colX[5] - 10, y + 8);
      ctx.fillStyle = '#4b5563';
      ctx.font = `600 13px ${fontSans}`;
      ctx.fillText(toNepaliDigits(rp.rs), colX[5] - 10, y + 29);

      // Ps.
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.font = `600 14px ${fontSans}`;
      ctx.fillText(rp.ps, colX[5] + colWidths[5] / 2, y + 8);
      ctx.fillStyle = '#4b5563';
      ctx.font = `500 12.5px ${fontSans}`;
      ctx.fillText(toNepaliDigits(rp.ps), colX[5] + colWidths[5] / 2, y + 29);
    }
    y += rowH;
  }

  // --- SUMMARY FOOTER ---
  const subRP = splitRP(bill.subtotal);
  const discRP = splitRP(bill.discount);
  const totalRP = splitRP(bill.total);
  const summaryData: Array<{
    labelNe: string;
    labelEn: string;
    rs: string;
    ps: string;
    sign?: string;
    highlight?: boolean;
  }> = [
    { labelNe: 'उप-जम्मा', labelEn: 'Subtotal', rs: subRP.rs, ps: subRP.ps },
    {
      labelNe:
        bill.discountType === 'percent' && bill.discountValue
          ? `${bill.discountValue}% (${toNepaliDigits(bill.discountValue)}%) छुट`
          : 'छुट',
      labelEn: 'Discount',
      rs: discRP.rs,
      ps: discRP.ps,
    },
  ];
  if (hasVat) {
    const taxRP = splitRP(bill.taxableAmount ?? Math.max(0, bill.subtotal - bill.discount));
    const vatRP = splitRP(bill.vatAmount ?? 0);
    const vr = bill.vatRate ?? 13;
    summaryData.push({ labelNe: 'करयोग्य रकम', labelEn: 'Taxable', rs: taxRP.rs, ps: taxRP.ps });
    summaryData.push({
      labelNe: `${toNepaliDigits(vr)}% भ्याट`,
      labelEn: `${vr}% VAT`,
      rs: vatRP.rs,
      ps: vatRP.ps,
    });
  }
  if (hasRoundOff) {
    const rRP = splitRP(Math.abs(bill.roundOff!));
    summaryData.push({
      labelNe: 'राउन्डिङ',
      labelEn: 'Round Off',
      rs: rRP.rs,
      ps: rRP.ps,
      sign: bill.roundOff! > 0 ? '+' : '-',
    });
  }
  summaryData.push({
    labelNe: 'कुल जम्मा',
    labelEn: 'TOTAL (NPR / रु.)',
    rs: totalRP.rs,
    ps: totalRP.ps,
    highlight: true,
  });

  const summaryStartY = y;
  const totalSummaryH = summaryData.length * summaryRowH;

  // Left box: In Words + Payment
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(pad, summaryStartY, colX[3] - pad, totalSummaryH);
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.font = `700 14.5px ${fontSans}`;
  ctx.fillText('जम्मा रकम शब्दमा (In Words):', pad + 12, summaryStartY + 10);
  ctx.font = `700 14px ${fontSans}`;
  const wordLines = wrapText(ctx, buildAmountInWords(bill.total), colX[3] - pad - 24).slice(0, 2);
  wordLines.forEach((wl, wi) => {
    ctx.fillText(wl, pad + 12, summaryStartY + 32 + wi * 19);
  });
  const neTotalY = summaryStartY + 32 + wordLines.length * 19 + 4;
  ctx.fillStyle = '#374151';
  ctx.font = `600 13.5px ${fontSans}`;
  ctx.fillText(
    `जम्मा रकम: ${formatRsNe(bill.total, !Number.isInteger(bill.total))} मात्र`,
    pad + 12,
    neTotalY,
  );
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 14px ${fontSans}`;
  ctx.fillText(
    `भुक्तानी (Payment): ${bill.paymentMethod} / ${PAYMENT_LABELS_NE[bill.paymentMethod]}`,
    pad + 12,
    neTotalY + 24,
  );
  if (bill.paymentMethod === 'CREDIT') {
    ctx.fillStyle = '#b91c1c';
    ctx.fillText(
      `बाँकी रकम (Due): ${formatNPR(bill.dueAmount ?? bill.total)} (${formatRsNe(bill.dueAmount ?? bill.total)})`,
      pad + 12,
      neTotalY + 46,
    );
  }

  // Right summary rows
  summaryData.forEach((row, idx) => {
    const ry = summaryStartY + idx * summaryRowH;
    if (row.highlight) {
      ctx.fillStyle = '#f3f4f6';
      ctx.fillRect(colX[3], ry, colWidths[3] + colWidths[4] + colWidths[5], summaryRowH);
    }
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(colX[3], ry, colWidths[3], summaryRowH);
    ctx.strokeRect(colX[4], ry, colWidths[4], summaryRowH);
    ctx.strokeRect(colX[5], ry, colWidths[5], summaryRowH);

    const prefix = row.sign ?? '';

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'right';
    ctx.font = row.highlight ? `800 14.5px ${fontSans}` : `700 13.5px ${fontSans}`;
    ctx.fillText(row.labelNe, colX[4] - 8, ry + 7);
    ctx.fillStyle = '#4b5563';
    ctx.font = row.highlight ? `700 12px ${fontSans}` : `500 12px ${fontSans}`;
    ctx.fillText(row.labelEn, colX[4] - 8, ry + 27);

    // Rs.
    ctx.fillStyle = '#0f172a';
    ctx.font = row.highlight ? `800 16px ${fontSans}` : `700 14.5px ${fontSans}`;
    ctx.fillText(`${prefix}${row.rs}`, colX[5] - 10, ry + 6);
    ctx.fillStyle = row.highlight ? '#0f172a' : '#4b5563';
    ctx.font = row.highlight ? `700 13.5px ${fontSans}` : `600 12.5px ${fontSans}`;
    ctx.fillText(`${prefix}${toNepaliDigits(row.rs)}`, colX[5] - 10, ry + 26);

    // Ps.
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0f172a';
    ctx.font = row.highlight ? `800 14.5px ${fontSans}` : `600 13.5px ${fontSans}`;
    ctx.fillText(row.ps, colX[5] + colWidths[5] / 2, ry + 6);
    ctx.fillStyle = row.highlight ? '#0f172a' : '#4b5563';
    ctx.font = row.highlight ? `700 13px ${fontSans}` : `500 12px ${fontSans}`;
    ctx.fillText(toNepaliDigits(row.ps), colX[5] + colWidths[5] / 2, ry + 26);
  });

  // Bottom Thank-you + Seller signature
  y = summaryStartY + totalSummaryH + 36;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.font = `700 17px ${fontSans}`;
  ctx.fillText('धन्यवाद! फेरि आउनुहोला।', pad, y);
  ctx.fillStyle = '#4b5563';
  ctx.font = `500 14px ${fontSans}`;
  ctx.fillText('Thank you! Visit again.', pad, y + 24);

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W - pad - 190, y + 24);
  ctx.lineTo(W - pad, y + 24);
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.font = `700 15px ${fontSans}`;
  ctx.fillText('विक्रेता (Seller)', W - pad - 95, y + 32);

  ctx.restore();
}

/**
 * Generates an Ultra-HD PNG Blob of the bill in either A4 Full Invoice format (2000px wide)
 * or Thermal (58mm/80mm) receipt format (1260px–1440px wide, exact visual match of ReceiptView)
 * so bills shared on WhatsApp remain razor-sharp and identical to the on-screen preview.
 */
export async function renderBillImageBlob(
  bill: Bill,
  settings: ShopSettings,
  format: PaperSize = 'A4',
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) return null;

  if (typeof document.fonts !== 'undefined' && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 400)),
      ]);
    } catch {
      // ignore offline font wait
    }
  }

  if (format === 'A4') {
    renderA4InvoiceCanvas(canvas, ctx, bill, settings);
  } else {
    renderThermalReceiptCanvas(canvas, ctx, bill, settings, format);
  }

  return new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png', 1.0);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Generates a crystal-clear, real PDF document (`application/pdf`) in exact A4
 * size (210mm x 297mm) or Thermal roll proportions using jsPDF.
 * Sending A4 bills as PDF over WhatsApp prevents WhatsApp's photo compression so
 * Nepali & English text stays razor-sharp and prints at exact A4 dimensions.
 */
export async function renderBillPdfBlob(
  bill: Bill,
  settings: ShopSettings,
  format: PaperSize = 'A4',
): Promise<Blob | null> {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }

    if (ctx) {
      if (typeof document.fonts !== 'undefined' && document.fonts?.ready) {
        try {
          await Promise.race([
            document.fonts.ready,
            new Promise((resolve) => setTimeout(resolve, 400)),
          ]);
        } catch {
          // ignore offline font wait
        }
      }

      if (format === 'A4') {
        // 3x Ultra-HD (3000px wide ~ 360 DPI) for razor-sharp Devanagari & English print quality
        renderA4InvoiceCanvas(canvas, ctx, bill, settings, 3);
        const imgData = canvas.toDataURL('image/png', 1.0);
        const pdf = new jsPDF({
          orientation: 'portrait',
          unit: 'mm',
          format: 'a4',
          compress: true,
        });
        const pageW = pdf.internal.pageSize.getWidth(); // 210mm
        const pageH = pdf.internal.pageSize.getHeight(); // 297mm
        const margin = 8;
        const maxW = pageW - margin * 2; // 194mm
        const maxH = pageH - margin * 2; // 281mm
        const ratio = canvas.height / canvas.width;
        let drawW = maxW;
        let drawH = drawW * ratio;
        if (drawH > maxH) {
          drawH = maxH;
          drawW = drawH / ratio;
        }
        const offsetX = (pageW - drawW) / 2;
        pdf.addImage(imgData, 'PNG', offsetX, margin, drawW, drawH, undefined, 'FAST');
        return pdf.output('blob');
      }

      renderThermalReceiptCanvas(canvas, ctx, bill, settings, format);
      const imgData = canvas.toDataURL('image/png', 1.0);
      const rollW = format === '80mm' ? 80 : 58;
      const rollH = Math.max(80, Math.ceil((canvas.height / canvas.width) * rollW));
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [rollW, rollH],
        compress: true,
      });
      pdf.addImage(imgData, 'PNG', 0, 0, rollW, rollH, undefined, 'FAST');
      return pdf.output('blob');
    }
  }

  // Fallback for headless environments without 2D canvas (produces valid ASCII A4 PDF)
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dual = formatDualDateTime(bill.createdAt);
  pdf.setFontSize(16);
  pdf.text(settings.shopNameEn || 'MY KIRANA STORE', 105, 18, { align: 'center' });
  pdf.setFontSize(11);
  pdf.text(`Bill No: #${bill.billNumber}`, 14, 30);
  pdf.text(`Date: ${dual.lineEn} ${dual.timeEn}`, 196, 30, { align: 'right' });
  let y = 42;
  bill.items.forEach((item, idx) => {
    pdf.text(
      `${idx + 1}. ${item.nameEn} - ${item.quantity} ${item.quantityUnit} x Rs.${item.rate}/${item.rateUnit} = Rs.${item.amount.toFixed(2)}`,
      14,
      y,
    );
    y += 7;
  });
  y += 4;
  pdf.setFontSize(13);
  pdf.text(`TOTAL: ${formatNPR(bill.total, false)} (${bill.paymentMethod})`, 14, y);
  return pdf.output('blob');
}
