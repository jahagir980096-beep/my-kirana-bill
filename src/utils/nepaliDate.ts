import NepaliDate from 'nepali-date-converter';
import { formatDateDDMMYYYY, formatTimeHHMM, toNepaliDigits } from './formatters';

function resolveLocalDate(input: Date | number | string): Date | null {
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'number') {
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const trimmed = String(input).trim();
  // Parse YYYY-MM-DD as local calendar date (avoid UTC shift)
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const d = new Date(
      Number(ymdMatch[1]),
      Number(ymdMatch[2]) - 1,
      Number(ymdMatch[3]),
      12,
      0,
      0,
    );
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toNepaliDateSafe(input: Date | number | string): NepaliDate | null {
  const local = resolveLocalDate(input);
  if (!local) return null;
  try {
    // Pass local noon date so AD->BS conversion never drifts across UTC midnight
    const localNoon = new Date(
      local.getFullYear(),
      local.getMonth(),
      local.getDate(),
      12,
      0,
      0,
    );
    return NepaliDate.fromAD(localNoon);
  } catch {
    return null;
  }
}

/**
 * Formats an A.D. Date / timestamp / "YYYY-MM-DD" key into Bikram Sambat (B.S. / वि.सं.),
 * e.g. "2083-09-12 B.S." (en) or "२०८३-०९-१२ वि.सं." (ne).
 */
export function formatBSDate(
  input: Date | number | string,
  lang: 'en' | 'ne' = 'en',
): string {
  const bs = toNepaliDateSafe(input);
  if (!bs) return '';
  if (lang === 'ne') {
    return `${bs.format('YYYY-MM-DD', 'np')} वि.सं.`;
  }
  return `${bs.format('YYYY-MM-DD', 'en')} B.S.`;
}

/**
 * Formats an A.D. Date / timestamp / "YYYY-MM-DD" key into readable Bikram Sambat month name,
 * e.g. "12 Poush 2083 B.S." (en) or "१२ पौष २०८३ वि.सं." (ne).
 */
export function formatBSDatePretty(
  input: Date | number | string,
  lang: 'en' | 'ne' = 'en',
): string {
  const bs = toNepaliDateSafe(input);
  if (!bs) return '';
  if (lang === 'ne') {
    return `${bs.format('DD MMMM YYYY', 'np')} वि.सं.`;
  }
  return `${bs.format('DD MMMM YYYY', 'en')} B.S.`;
}

/**
 * Formats an A.D. Date / timestamp / "YYYY-MM-DD" key into Iswi Sambat (A.D. / ई.सं.),
 * e.g. "27-12-2026 A.D." (en) or "२७-१२-२०२६ ई.सं." (ne).
 */
export function formatADDate(
  input: Date | number | string,
  lang: 'en' | 'ne' = 'en',
): string {
  const local = resolveLocalDate(input);
  if (!local) return '';
  const ad = formatDateDDMMYYYY(local.getTime());
  return lang === 'ne' ? `${toNepaliDigits(ad)} ई.सं.` : `${ad} A.D.`;
}

export interface DualDateStrings {
  /** "2083-09-12 B.S." */
  bsEn: string;
  /** "२०८३-०९-१२ वि.सं." */
  bsNe: string;
  /** "12 Poush 2083 B.S." */
  bsPrettyEn: string;
  /** "१२ पौष २०८३ वि.सं." */
  bsPrettyNe: string;
  /** "27-12-2026 A.D." */
  adEn: string;
  /** "२७-१२-२०२६ ई.सं." */
  adNe: string;
  /** "2083-09-12 B.S. (27-12-2026 A.D.)" */
  lineEn: string;
  /** "२०८३-०९-१२ वि.सं. (२७-१२-२०२६ ई.सं.)" */
  lineNe: string;
}

/**
 * Returns both Bikram Sambat (B.S. / वि.सं.) and Gregorian Iswi Sambat (A.D. / ई.सं.)
 * representations in both English (0-9) and Nepali (०-९).
 */
export function formatDualDate(input: Date | number | string): DualDateStrings {
  const bsEn = formatBSDate(input, 'en');
  const bsNe = formatBSDate(input, 'ne');
  const bsPrettyEn = formatBSDatePretty(input, 'en');
  const bsPrettyNe = formatBSDatePretty(input, 'ne');
  const adEn = formatADDate(input, 'en');
  const adNe = formatADDate(input, 'ne');

  return {
    bsEn,
    bsNe,
    bsPrettyEn,
    bsPrettyNe,
    adEn,
    adNe,
    lineEn: bsEn ? `${bsEn} (${adEn})` : adEn,
    lineNe: bsNe ? `${bsNe} (${adNe})` : adNe,
  };
}

export interface DualDateTimeStrings extends DualDateStrings {
  timeEn: string;
  timeNe: string;
  /** "2083-09-12 B.S. / 27-12-2026 A.D. 05:30 PM" */
  dateTimeEn: string;
  /** "२०८३-०९-१२ वि.सं. / २७-१२-२०२६ ई.सं. ०५:३० PM" */
  dateTimeNe: string;
}

/**
 * Returns both B.S. (वि.सं.) and A.D. (ई.सं.) date + local time in English & Nepali.
 */
export function formatDualDateTime(timestamp: number): DualDateTimeStrings {
  const dual = formatDualDate(timestamp);
  const timeEn = formatTimeHHMM(timestamp);
  const timeNe = toNepaliDigits(timeEn);
  return {
    ...dual,
    timeEn,
    timeNe,
    dateTimeEn: dual.bsEn ? `${dual.bsEn} / ${dual.adEn} ${timeEn}` : `${dual.adEn} ${timeEn}`,
    dateTimeNe: dual.bsNe ? `${dual.bsNe} / ${dual.adNe} ${timeNe}` : `${dual.adNe} ${timeNe}`,
  };
}
