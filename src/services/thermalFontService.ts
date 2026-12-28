/**
 * Thermal receipt font management for MY KIRANA SHOP (Nepal).
 * Supports English + Nepali (Devanagari Unicode) ONLY.
 * No Arabic or RTL fonts are included or loaded.
 */

export const THERMAL_FONT_OPTIONS = [
  'Verdana',
  'Tahoma',
  'Arial',
  'Poppins',
  'Oswald',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'Open Sans',
  'Roboto',
  'Segoe UI',
  'Noto Sans',
] as const;

export type ThermalFontOption = (typeof THERMAL_FONT_OPTIONS)[number];

export const DEFAULT_THERMAL_FONT: ThermalFontOption = 'Verdana';
export const DEFAULT_THERMAL_FONT_SIZE = 14;
export const MIN_THERMAL_FONT_SIZE = 11;
export const MAX_THERMAL_FONT_SIZE = 20;

export const NEPALI_FONT_FALLBACK =
  "'Noto Sans Devanagari', 'Mangal', 'Noto Sans', sans-serif";

const SERIF_FONTS = new Set<string>(['Georgia', 'Times New Roman']);
const MONO_FONTS = new Set<string>(['Courier New']);

export function isSupportedThermalFont(font: unknown): font is ThermalFontOption {
  return (
    typeof font === 'string' &&
    (THERMAL_FONT_OPTIONS as readonly string[]).includes(font)
  );
}

export function normalizeThermalFont(font: unknown): ThermalFontOption {
  if (isSupportedThermalFont(font)) {
    return font;
  }
  return DEFAULT_THERMAL_FONT;
}

export function clampThermalFontSize(fontSize: unknown): number {
  const num = Number(fontSize);
  if (!Number.isFinite(num) || num <= 0) {
    return DEFAULT_THERMAL_FONT_SIZE;
  }
  return Math.max(
    MIN_THERMAL_FONT_SIZE,
    Math.min(MAX_THERMAL_FONT_SIZE, Math.round(num)),
  );
}

function quoteCssFontName(fontName: string): string {
  return /\s/.test(fontName) ? `'${fontName}'` : fontName;
}

/**
 * Build a safe CSS font-family stack combining the selected primary font
 * with appropriate system + Nepali Devanagari fallbacks.
 * Does NOT assume optional fonts are installed on the device.
 */
export function buildThermalFontStack(
  fontFamily?: string,
  options?: { nepali?: boolean },
): string {
  if (options?.nepali) {
    return NEPALI_FONT_FALLBACK;
  }

  const chosen = normalizeThermalFont(fontFamily);
  const quotedChosen = quoteCssFontName(chosen);

  if (MONO_FONTS.has(chosen)) {
    return `${quotedChosen}, 'Courier New', ui-monospace, 'Noto Sans Devanagari', 'Mangal', monospace`;
  }
  if (SERIF_FONTS.has(chosen)) {
    return `${quotedChosen}, Georgia, 'Times New Roman', 'Noto Sans Devanagari', 'Mangal', serif`;
  }

  const fallbackParts: string[] = [quotedChosen];
  if (chosen !== 'Verdana') fallbackParts.push('Verdana');
  if (chosen !== 'Arial') fallbackParts.push('Arial');
  fallbackParts.push(NEPALI_FONT_FALLBACK);
  return fallbackParts.join(', ');
}

/**
 * Check whether a font face is currently reported as loaded by the browser.
 * Safe in SSR / jsdom / offline environments. Never assumes availability.
 */
export function isThermalFontLoaded(fontFamily: string): boolean {
  if (typeof document === 'undefined' || !('fonts' in document) || !document.fonts) {
    return false;
  }
  const target = fontFamily.trim().toLowerCase().replace(/^['"]|['"]$/g, '');
  if (!target) return false;

  try {
    for (const face of document.fonts) {
      const faceFamily = (face.family || '')
        .trim()
        .toLowerCase()
        .replace(/^['"]|['"]$/g, '');
      if (faceFamily === target && face.status === 'loaded') {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export interface ThermalFontAvailability {
  font: ThermalFontOption;
  loaded: boolean;
  requiresFallback: boolean;
}

/**
 * Inspect font availability dynamically without fetching external CDNs offline.
 */
export function getThermalFontAvailabilityList(): ThermalFontAvailability[] {
  return THERMAL_FONT_OPTIONS.map((font) => {
    const loaded = isThermalFontLoaded(font);
    return {
      font,
      loaded,
      requiresFallback: !loaded,
    };
  });
}

/**
 * Safely wait briefly for browser font readiness without hanging offline.
 * Returns true if the requested font is loaded, false if fallback will be used.
 */
export async function ensureThermalFontLoaded(
  fontFamily: string,
  timeoutMs = 350,
): Promise<boolean> {
  const chosen = normalizeThermalFont(fontFamily);
  if (typeof document === 'undefined' || !('fonts' in document) || !document.fonts) {
    return false;
  }

  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch {
    return false;
  }

  return isThermalFontLoaded(chosen);
}

/**
 * Preserve original Nepali Devanagari Unicode spelling & conjunct characters
 * while ensuring English product names always render in UPPERCASE.
 */
export function formatProductNameForThermal(
  nameEn?: string,
  nameNe?: string,
): { enUpper: string; neOriginal: string } {
  const rawEn = (nameEn ?? '').trim();
  const rawNe = (nameNe ?? '').trim();
  return {
    enUpper: rawEn.toUpperCase(),
    neOriginal: rawNe,
  };
}
