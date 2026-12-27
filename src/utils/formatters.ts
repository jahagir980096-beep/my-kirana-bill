import type { Language, UnitType } from '../types';
import { roundCurrency } from './calculator';

const UNIT_LABELS_EN: Record<UnitType, string> = {
  KG: 'KG',
  Gram: 'Gram',
  Liter: 'Liter',
  ML: 'ML',
  Piece: 'Piece',
  Packet: 'Packet',
  Box: 'Box',
};

const UNIT_LABELS_NE: Record<UnitType, string> = {
  KG: 'केजी',
  Gram: 'ग्राम',
  Liter: 'लिटर',
  ML: 'एमएल',
  Piece: 'पिस',
  Packet: 'प्याकेट',
  Box: 'बक्स',
};

const NEPALI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

/**
 * Converts ASCII digits 0-9 into Nepali Devanagari digits ०-९ while preserving
 * all punctuation, spaces, and letters.
 */
export function toNepaliDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => NEPALI_DIGITS[Number(d)] ?? d);
}

/**
 * Compact Nepali currency format with Devanagari numerals (e.g. "रु.२५.००").
 */
export function formatRsNe(amount: number, showDecimals: boolean = true): string {
  const rounded = roundCurrency(amount);
  const numStr = !showDecimals && Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(2);
  return `रु.${toNepaliDigits(numStr)}`;
}

/**
 * Formats an amount in Nepalese Rupees (e.g. "NPR 105.00").
 */
export function formatNPR(amount: number, showDecimals: boolean = true): string {
  const rounded = roundCurrency(amount);
  if (!showDecimals && Number.isInteger(rounded)) {
    return `NPR ${rounded.toFixed(0)}`;
  }
  return `NPR ${rounded.toFixed(2)}`;
}

/**
 * Compact receipt currency format (e.g. "Rs.25.00").
 */
export function formatRs(amount: number): string {
  const rounded = roundCurrency(amount);
  return `Rs.${rounded.toFixed(2)}`;
}

/**
 * Returns the localized display label for a grocery unit.
 */
export function formatUnitLabel(unit: UnitType, lang: Language): string {
  return lang === 'ne' ? UNIT_LABELS_NE[unit] : UNIT_LABELS_EN[unit];
}

/**
 * Formats a numeric quantity cleanly without unnecessary trailing zeroes
 * (e.g. "250 Gram", "0.25 KG", "1.25 KG", "500 ML").
 */
export function formatQuantity(
  quantity: number,
  unit: UnitType,
  lang: Language = 'en',
): string {
  const safeQty = Number.isFinite(quantity) ? quantity : 0;
  const formattedNumber = parseFloat(safeQty.toFixed(4)).toString();
  return `${formattedNumber} ${formatUnitLabel(unit, lang)}`;
}

/**
 * Formats a timestamp into local date "DD-MM-YYYY" (e.g. "27-12-2026").
 */
export function formatDateDDMMYYYY(timestamp: number): string {
  const date = new Date(timestamp);
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

/**
 * Formats a timestamp into local 12-hour time "hh:mm AM/PM" (e.g. "05:30 PM").
 */
export function formatTimeHHMM(timestamp: number): string {
  const date = new Date(timestamp);
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const meridiem = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) {
    hours = 12;
  }
  return `${String(hours).padStart(2, '0')}:${minutes} ${meridiem}`;
}

/**
 * Formats a Date or timestamp into local "YYYY-MM-DD" date key.
 */
export function toLocalDateKey(date?: Date | number): string {
  const d =
    date === undefined ? new Date() : date instanceof Date ? date : new Date(date);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Formats a bill sequence number with at least 4 zero-padded digits
 * (e.g. 1 -> "0001", 42 -> "0042", 10000 -> "10000").
 */
export function formatBillNumber(seq: number): string {
  const safeSeq = Number.isFinite(seq) ? Math.max(0, Math.floor(seq)) : 0;
  return String(safeSeq).padStart(4, '0');
}
