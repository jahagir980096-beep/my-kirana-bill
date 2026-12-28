/**
 * Production thermal receipt printer configuration service for MY KIRANA SHOP (Nepal).
 * Supports ONLY 58mm (default) and 80mm thermal POS printers.
 * Languages supported: English + Nepali (Devanagari Unicode) ONLY.
 */

import {
  buildThermalFontStack,
  clampThermalFontSize,
  DEFAULT_THERMAL_FONT,
  DEFAULT_THERMAL_FONT_SIZE,
  MAX_THERMAL_FONT_SIZE,
  MIN_THERMAL_FONT_SIZE,
  NEPALI_FONT_FALLBACK,
  normalizeThermalFont,
  type ThermalFontOption,
} from './thermalFontService';

export type ThermalPaperWidth = 58 | 80;
export type ThermalWidthFitMode = 'auto_safe' | 'full_paper' | 'custom';
export type ThermalTextAlignment = 'left' | 'center' | 'right';
export type ThermalFontWeight = 400 | 700;

export const THERMAL_PRINTER_STORAGE_KEY = 'my_kirana_thermal_printer_settings_v1';

export const THERMAL_PRINTER_DEFAULTS = {
  paperWidthMm: 58 as ThermalPaperWidth,
  fontFamily: DEFAULT_THERMAL_FONT as ThermalFontOption,
  fontSizePx: DEFAULT_THERMAL_FONT_SIZE,
  minFontSizePx: MIN_THERMAL_FONT_SIZE,
  maxFontSizePx: MAX_THERMAL_FONT_SIZE,
  fontWeight: 400 as ThermalFontWeight,
  printScale: 1.0,
  widthFitMode: 'auto_safe' as ThermalWidthFitMode,
  alignment: 'left' as ThermalTextAlignment,
  marginTopMm: 1.5,
  marginRightMm: 1.5,
  marginBottomMm: 1.5,
  marginLeftMm: 1.5,
  offsetXmm: -0.6,
  offsetYmm: 0,
  rightSafetyPadMm: 1.5,
  padLeftMm: 1.2,
};

export interface ThermalPrinterSettings {
  paperWidthMm: ThermalPaperWidth;
  fontFamily: ThermalFontOption;
  fontSizePx: number;
  minFontSizePx: number;
  maxFontSizePx: number;
  fontWeight: ThermalFontWeight;
  printScale: number;
  widthFitMode: ThermalWidthFitMode;
  alignment: ThermalTextAlignment;
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  offsetXmm: number;
  offsetYmm: number;
  rightSafetyPadMm: number;
  padLeftMm: number;
}

export interface ThermalPaperProfile {
  paperWidthMm: ThermalPaperWidth;
  safeWidthMm: number;
  autoFontScale: number;
}

export const THERMAL_PAPER_PROFILES: Record<ThermalPaperWidth, ThermalPaperProfile> = {
  58: {
    paperWidthMm: 58,
    safeWidthMm: 45,
    autoFontScale: 0.74,
  },
  80: {
    paperWidthMm: 80,
    safeWidthMm: 68,
    autoFontScale: 0.96,
  },
};

export function getThermalPrintConfig(
  paperWidthMm: ThermalPaperWidth,
): ThermalPaperProfile {
  return THERMAL_PAPER_PROFILES[paperWidthMm === 80 ? 80 : 58];
}

export function calculateThermalFontSize(
  fontSize: number,
  paperWidthMm: ThermalPaperWidth,
): number {
  const profile = getThermalPrintConfig(paperWidthMm);
  return Math.max(
    MIN_THERMAL_FONT_SIZE,
    Math.min(MAX_THERMAL_FONT_SIZE, Math.round(fontSize * profile.autoFontScale)),
  );
}

function clampNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function validateThermalPrintSettings(
  settings: Partial<ThermalPrinterSettings> | null | undefined,
): ThermalPrinterSettings {
  const raw = settings ?? {};
  const paperWidthMm: ThermalPaperWidth = raw.paperWidthMm === 80 ? 80 : 58;
  const fontFamily = normalizeThermalFont(raw.fontFamily);
  const fontSizePx = clampThermalFontSize(raw.fontSizePx);
  const fontWeight: ThermalFontWeight =
    Number(raw.fontWeight) === 700 ? 700 : 400;
  const widthFitMode: ThermalWidthFitMode =
    raw.widthFitMode === 'full_paper' || raw.widthFitMode === 'custom'
      ? raw.widthFitMode
      : 'auto_safe';
  const alignment: ThermalTextAlignment =
    raw.alignment === 'center' || raw.alignment === 'right'
      ? raw.alignment
      : 'left';

  return {
    ...THERMAL_PRINTER_DEFAULTS,
    ...raw,
    paperWidthMm,
    fontFamily,
    fontSizePx,
    minFontSizePx: MIN_THERMAL_FONT_SIZE,
    maxFontSizePx: MAX_THERMAL_FONT_SIZE,
    fontWeight,
    printScale: clampNumber(raw.printScale, THERMAL_PRINTER_DEFAULTS.printScale, 0.5, 1.5),
    widthFitMode,
    alignment,
    marginTopMm: clampNumber(raw.marginTopMm, THERMAL_PRINTER_DEFAULTS.marginTopMm, 0, 15),
    marginRightMm: clampNumber(raw.marginRightMm, THERMAL_PRINTER_DEFAULTS.marginRightMm, 0, 15),
    marginBottomMm: clampNumber(raw.marginBottomMm, THERMAL_PRINTER_DEFAULTS.marginBottomMm, 0, 15),
    marginLeftMm: clampNumber(raw.marginLeftMm, THERMAL_PRINTER_DEFAULTS.marginLeftMm, 0, 15),
    offsetXmm: clampNumber(raw.offsetXmm, THERMAL_PRINTER_DEFAULTS.offsetXmm, -10, 10),
    offsetYmm: clampNumber(raw.offsetYmm, THERMAL_PRINTER_DEFAULTS.offsetYmm, -10, 10),
    rightSafetyPadMm: clampNumber(
      raw.rightSafetyPadMm,
      THERMAL_PRINTER_DEFAULTS.rightSafetyPadMm,
      0,
      10,
    ),
    padLeftMm: clampNumber(raw.padLeftMm, THERMAL_PRINTER_DEFAULTS.padLeftMm, 0, 10),
  };
}

/**
 * Calculate the exact safe printable content width in millimeters.
 * - `auto_safe` uses the exact calibrated safe width (45mm for 58mm, 68mm for 80mm).
 * - `full_paper` uses paperWidth minus left/right margins and safety paddings.
 * - `custom` bounds the usable width safely within [30mm, paperWidthMm].
 */
export function calculateThermalContentWidth(
  settings?: Partial<ThermalPrinterSettings>,
): number {
  const valid = validateThermalPrintSettings(settings);
  const profile = getThermalPrintConfig(valid.paperWidthMm);

  if (valid.widthFitMode === 'auto_safe') {
    return profile.safeWidthMm;
  }

  const deducted =
    valid.paperWidthMm -
    valid.marginLeftMm -
    valid.marginRightMm -
    valid.padLeftMm -
    valid.rightSafetyPadMm;

  const rounded = Number(Math.max(30, Math.min(valid.paperWidthMm, deducted)).toFixed(2));
  return rounded;
}

/**
 * Return the full CSS font-family stack for thermal receipt text.
 */
export function getThermalFontFamily(
  fontFamily?: string,
  options?: { nepali?: boolean },
): string {
  return buildThermalFontStack(fontFamily, options);
}

/**
 * Generate dynamic CSS custom properties for thermal-print.css.
 */
export function getThermalCssVariables(
  settings?: Partial<ThermalPrinterSettings>,
): Record<string, string> {
  const valid = validateThermalPrintSettings(settings);
  const profile = getThermalPrintConfig(valid.paperWidthMm);
  const contentWidthMm = calculateThermalContentWidth(valid);
  const effectiveFontPx = calculateThermalFontSize(
    valid.fontSizePx,
    valid.paperWidthMm,
  );

  return {
    '--thermal-paper-width': `${profile.paperWidthMm}mm`,
    '--thermal-safe-width': `${profile.safeWidthMm}mm`,
    '--thermal-content-width': `${contentWidthMm}mm`,
    '--thermal-font-family': getThermalFontFamily(valid.fontFamily),
    '--thermal-nepali-font-family': NEPALI_FONT_FALLBACK,
    '--thermal-font-size': `${valid.fontSizePx}px`,
    '--thermal-effective-font-size': `${effectiveFontPx}px`,
    '--thermal-font-weight': String(valid.fontWeight),
    '--thermal-print-scale': String(valid.printScale),
    '--thermal-align': valid.alignment,
    '--thermal-margin-top': `${valid.marginTopMm}mm`,
    '--thermal-margin-right': `${valid.marginRightMm}mm`,
    '--thermal-margin-bottom': `${valid.marginBottomMm}mm`,
    '--thermal-margin-left': `${valid.marginLeftMm}mm`,
    '--thermal-offset-x': `${valid.offsetXmm}mm`,
    '--thermal-offset-y': `${valid.offsetYmm}mm`,
    '--thermal-pad-left': `${valid.padLeftMm}mm`,
    '--thermal-pad-right': `${valid.rightSafetyPadMm}mm`,
  };
}

/**
 * Persist thermal printer settings safely in localStorage without affecting
 * any IndexedDB bills, items, customers, or shop accounting records.
 */
export function saveThermalPrinterSettings(
  settings: Partial<ThermalPrinterSettings>,
): ThermalPrinterSettings {
  const existing = loadThermalPrinterSettings();
  const merged = validateThermalPrintSettings({
    ...existing,
    ...settings,
  });

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(
        THERMAL_PRINTER_STORAGE_KEY,
        JSON.stringify(merged),
      );
    } catch {
      // Ignore quota / restricted storage errors cleanly
    }
  }

  return merged;
}

/**
 * Load saved thermal printer settings, falling back safely to exact defaults
 * if none are saved or if stored JSON is invalid.
 */
export function loadThermalPrinterSettings(): ThermalPrinterSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...THERMAL_PRINTER_DEFAULTS };
  }

  try {
    const raw = window.localStorage.getItem(THERMAL_PRINTER_STORAGE_KEY);
    if (!raw) {
      return { ...THERMAL_PRINTER_DEFAULTS };
    }
    const parsed = JSON.parse(raw) as Partial<ThermalPrinterSettings>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...THERMAL_PRINTER_DEFAULTS };
    }
    return validateThermalPrintSettings(parsed);
  } catch {
    return { ...THERMAL_PRINTER_DEFAULTS };
  }
}

/**
 * Restore all thermal printer settings back to exact factory calibration defaults.
 */
export function restoreThermalPrinterDefaults(): ThermalPrinterSettings {
  const defaults = validateThermalPrintSettings(THERMAL_PRINTER_DEFAULTS);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(
        THERMAL_PRINTER_STORAGE_KEY,
        JSON.stringify(defaults),
      );
    } catch {
      // Ignore storage errors cleanly
    }
  }
  return defaults;
}

export function paperSizeToThermalWidth(paperSize?: string): ThermalPaperWidth {
  return paperSize === '80mm' ? 80 : 58;
}

/**
 * Format an amount in Nepalese currency (`Rs.`) without altering math.
 */
export function formatThermalNprAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = Number.isInteger(safe) ? String(safe) : safe.toFixed(2);
  return `Rs.${formatted}`;
}
