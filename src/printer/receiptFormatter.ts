import type { Bill, BillLineItem, PaperSize, ShopSettings } from '../types';
import { formatUnitLabel, toNepaliDigits } from '../utils/formatters';
import { formatDualDate } from '../utils/nepaliDate';

const PAYMENT_LABELS_NE: Record<Bill['paymentMethod'], string> = {
  CASH: 'नगद',
  QR: 'क्यूआर',
  CARD: 'कार्ड',
  CREDIT: 'बाँकी',
  OTHER: 'अन्य',
};

export function getPaperCharWidth(paperSize: PaperSize): number {
  if (paperSize === 'A4') return 72;
  return paperSize === '80mm' ? 48 : 32;
}

export function getPaperPixelWidth(paperSize: PaperSize): number {
  return paperSize === '58mm' ? 384 : 576;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatReceiptDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  const dd = pad2(date.getDate());
  const mm = pad2(date.getMonth() + 1);
  const yyyy = date.getFullYear();
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  return `${dd}-${mm}-${yyyy} ${hh}:${min}`;
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return String(value);
  return Number(value.toFixed(3)).toString();
}

export function formatRateNumber(rate: number): string {
  if (!Number.isFinite(rate)) return '0';
  if (Number.isInteger(rate)) return String(rate);
  return rate.toFixed(2);
}

export function formatItemDisplayName(item: Pick<BillLineItem, 'nameEn' | 'nameNe'>): string {
  const en = item.nameEn?.trim() ?? '';
  const ne = item.nameNe?.trim() ?? '';
  if (en && ne && en !== ne) {
    return `${en} (${ne})`;
  }
  return en || ne || 'Item';
}

export function formatItemCalculationLine(item: BillLineItem): string {
  const qty = formatCompactNumber(item.quantity);
  const rate = formatRateNumber(item.rate);
  const amount = item.amount.toFixed(2);
  return `${qty} ${item.quantityUnit} x Rs.${rate}/${item.rateUnit} = Rs.${amount}`;
}

export function formatItemCalculationLineNe(item: BillLineItem): string {
  const qty = toNepaliDigits(formatCompactNumber(item.quantity));
  const rate = toNepaliDigits(formatRateNumber(item.rate));
  const amount = toNepaliDigits(item.amount.toFixed(2));
  const qtyUnitNe = formatUnitLabel(item.quantityUnit, 'ne');
  const rateUnitNe = formatUnitLabel(item.rateUnit, 'ne');
  return `${qty} ${qtyUnitNe} x रु.${rate}/${rateUnitNe} = रु.${amount}`;
}

function visualLength(text: string): number {
  // Exclude Devanagari combining marks for more accurate monospace centering
  return text.replace(/[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962-\u0963]/g, '').length;
}

function centerLine(text: string, width: number): string {
  const trimmed = text.trim();
  const len = visualLength(trimmed);
  if (len >= width) return trimmed;
  const leftPad = Math.floor((width - len) / 2);
  return ' '.repeat(leftPad) + trimmed;
}

export function formatReceiptText(bill: Bill, settings: ShopSettings): string {
  const width = getPaperCharWidth(settings.printer.paperSize);
  const divider = '-'.repeat(width);
  const lines: string[] = [];

  const shopNameEn = settings.shopNameEn?.trim() || 'MY KIRANA STORE';
  const shopNameNe = settings.shopNameNe?.trim() || '';
  const address = settings.address?.trim() || '';
  const addressNe = settings.addressNe?.trim() || '';
  const phone = settings.phone?.trim() || '';
  const panVat = settings.panVatNumber?.trim() || '';

  lines.push(centerLine(shopNameEn, width));
  if (shopNameNe) {
    lines.push(centerLine(shopNameNe, width));
  }
  if (address) {
    lines.push(centerLine(address, width));
  }
  if (addressNe && addressNe !== address) {
    lines.push(centerLine(addressNe, width));
  }
  if (phone) {
    lines.push(centerLine(`Phone: ${phone}`, width));
    lines.push(centerLine(`फोन: ${toNepaliDigits(phone)}`, width));
  }
  if (panVat) {
    lines.push(centerLine(`PAN/VAT: ${panVat}`, width));
    lines.push(centerLine(`पान/भ्याट: ${toNepaliDigits(panVat)}`, width));
  }
  if (bill.vatEnabled) {
    lines.push(centerLine('TAX INVOICE / कर बीजक', width));
  }

  lines.push(divider);

  const dateTimeStr = formatReceiptDateTime(bill.createdAt);
  const timeOnly = dateTimeStr.split(' ')[1] ?? '';
  const dual = formatDualDate(bill.createdAt);
  lines.push(`Bill No: ${bill.billNumber}`);
  lines.push(`बिल नं: ${toNepaliDigits(bill.billNumber)}`);
  lines.push(`Date: ${dateTimeStr} (A.D.)`);
  if (dual.bsEn) {
    lines.push(`BS Date: ${dual.bsEn}`);
  }
  lines.push(`मिति: ${dual.bsNe} (${dual.adNe}) ${toNepaliDigits(timeOnly)}`);

  const customerName = bill.customerName?.trim();
  const customerPhone = bill.customerPhone?.trim();
  const customerPanVat = bill.customerPanVat?.trim();
  if (customerName) {
    lines.push(`Customer: ${customerName}`);
  }
  if (customerPhone) {
    lines.push(`Phone: ${customerPhone}`);
    lines.push(`फोन: ${toNepaliDigits(customerPhone)}`);
  }
  if (customerPanVat) {
    lines.push(`Buyer PAN/VAT: ${customerPanVat}`);
    lines.push(`ग्राहक पान/भ्याट: ${toNepaliDigits(customerPanVat)}`);
  }

  lines.push(divider);

  for (const item of bill.items) {
    lines.push(formatItemDisplayName(item));
    const detailLine = formatItemCalculationLine(item);
    if (detailLine.length <= width) {
      lines.push(detailLine);
    } else {
      const qty = formatCompactNumber(item.quantity);
      const rate = formatRateNumber(item.rate);
      const amount = item.amount.toFixed(2);
      lines.push(`${qty} ${item.quantityUnit} x Rs.${rate}/${item.rateUnit}`);
      lines.push(`= Rs.${amount}`.padStart(width));
    }
    const detailLineNe = formatItemCalculationLineNe(item);
    if (visualLength(detailLineNe) <= width) {
      lines.push(detailLineNe);
    } else {
      const qtyNe = toNepaliDigits(formatCompactNumber(item.quantity));
      const rateNe = toNepaliDigits(formatRateNumber(item.rate));
      const amountNe = toNepaliDigits(item.amount.toFixed(2));
      const qtyUnitNe = formatUnitLabel(item.quantityUnit, 'ne');
      const rateUnitNe = formatUnitLabel(item.rateUnit, 'ne');
      lines.push(`${qtyNe} ${qtyUnitNe} x रु.${rateNe}/${rateUnitNe}`);
      lines.push(`= रु.${amountNe}`);
    }
  }

  lines.push(divider);

  const subStr = bill.subtotal.toFixed(2);
  const discStr = bill.discount.toFixed(2);
  lines.push(`Subtotal: Rs.${subStr}`);
  lines.push(`उप-जम्मा: रु.${toNepaliDigits(subStr)}`);
  lines.push(`Discount: Rs.${discStr}`);
  lines.push(`छुट: रु.${toNepaliDigits(discStr)}`);
  if (bill.vatEnabled) {
    const taxable = bill.taxableAmount ?? Math.max(0, bill.subtotal - bill.discount);
    const taxableStr = taxable.toFixed(2);
    const vatRateVal = bill.vatRate ?? 13;
    const vatAmtStr = (bill.vatAmount ?? 0).toFixed(2);
    lines.push(`Taxable Amt: Rs.${taxableStr}`);
    lines.push(`करयोग्य रकम: रु.${toNepaliDigits(taxableStr)}`);
    lines.push(`VAT (${vatRateVal}%): Rs.${vatAmtStr}`);
    lines.push(`भ्याट (${toNepaliDigits(vatRateVal)}%): रु.${toNepaliDigits(vatAmtStr)}`);
  }
  if (typeof bill.roundOff === 'number' && bill.roundOff !== 0) {
    const sign = bill.roundOff > 0 ? '+' : '-';
    const roundStr = Math.abs(bill.roundOff).toFixed(2);
    lines.push(`Round Off: ${sign}Rs.${roundStr}`);
    lines.push(`राउन्डिङ: ${sign}रु.${toNepaliDigits(roundStr)}`);
  }
  const formattedTotal = Number.isInteger(bill.total)
    ? bill.total.toFixed(0)
    : bill.total.toFixed(2);
  lines.push(`TOTAL: ${settings.currency || 'NPR'} ${formattedTotal}`);
  lines.push(`कुल जम्मा: रु.${toNepaliDigits(formattedTotal)}`);
  lines.push(
    `Payment: ${bill.paymentMethod === 'CREDIT' ? 'CREDIT (बाँकी)' : bill.paymentMethod}`,
  );
  lines.push(`भुक्तानी: ${PAYMENT_LABELS_NE[bill.paymentMethod]}`);
  if (bill.paymentMethod === 'CREDIT') {
    if ((bill.paidAmount ?? 0) > 0) {
      const paidStr = (bill.paidAmount ?? 0).toFixed(2);
      lines.push(`Paid Now: Rs.${paidStr}`);
      lines.push(`बुझाएको: रु.${toNepaliDigits(paidStr)}`);
    }
    const dueStr = (bill.dueAmount ?? bill.total).toFixed(2);
    lines.push(`Balance Due: Rs.${dueStr}`);
    lines.push(`बाँकी रकम: रु.${toNepaliDigits(dueStr)}`);
  }

  lines.push(divider);

  lines.push(centerLine('धन्यवाद!', width));
  lines.push(centerLine('फेरि आउनुहोला।', width));
  lines.push(centerLine('Thank you! Visit again.', width));

  return lines.join('\n');
}

function getLocalDateKey(now: Date): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function createSampleTestBill(settings: ShopSettings): Bill {
  const now = new Date();
  return {
    id: 'sample-test-bill',
    billNumber: '0001',
    billSequence: 1,
    createdAt: now.getTime(),
    dateKey: getLocalDateKey(now),
    items: [
      {
        id: 'sample-item-rice',
        itemId: 'sample-rice',
        nameEn: 'Rice',
        nameNe: 'चामल',
        quantity: 250,
        quantityUnit: 'Gram',
        rate: 100,
        rateUnit: 'KG',
        amount: 25,
      },
      {
        id: 'sample-item-dal',
        itemId: 'sample-dal',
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
    language: settings.defaultLanguage,
  };
}
