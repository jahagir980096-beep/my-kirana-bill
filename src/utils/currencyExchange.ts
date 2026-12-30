import { roundCurrency } from './calculator';

export type BattaMode = 'add' | 'subtract';

export interface CurrencyExchangeSettings {
  /** Base NPR per 1 INR (standard Nepal pegged rate: 1.6 -> ₹100 = 160 NPR) */
  baseRate: number;
  /** Extra Batta (बट्टा) in NPR per ₹100 INR (e.g., 6 or 7) */
  battaPer100: number;
  /** Whether Batta is added to or subtracted from base rate per ₹100 INR */
  battaMode: BattaMode;
}

export interface InrToNprResult {
  inrAmount: number;
  baseNpr: number;
  battaAmount: number;
  totalNpr: number;
  effectiveNprPer100: number;
}

export interface NprToInrResult {
  nprAmount: number;
  inrAmount: number;
  baseNpr: number;
  battaAmount: number;
  effectiveNprPer100: number;
}

export const CURRENCY_EXCHANGE_STORAGE_KEY = 'kirana_currency_exchange_v1';
export const CURRENCY_EXCHANGE_EVENT = 'kirana-currency-exchange-updated';

export const DEFAULT_EXCHANGE_SETTINGS: CurrencyExchangeSettings = {
  baseRate: 1.6,
  battaPer100: 6,
  battaMode: 'add',
};

export function sanitizeExchangeSettings(
  raw: Partial<CurrencyExchangeSettings> | null | undefined,
): CurrencyExchangeSettings {
  const baseRate =
    typeof raw?.baseRate === 'number' && Number.isFinite(raw.baseRate) && raw.baseRate > 0
      ? Math.round(raw.baseRate * 1000) / 1000
      : DEFAULT_EXCHANGE_SETTINGS.baseRate;
  const battaPer100 =
    typeof raw?.battaPer100 === 'number' &&
    Number.isFinite(raw.battaPer100) &&
    raw.battaPer100 >= 0
      ? Math.round(raw.battaPer100 * 100) / 100
      : DEFAULT_EXCHANGE_SETTINGS.battaPer100;
  const battaMode: BattaMode = raw?.battaMode === 'subtract' ? 'subtract' : 'add';

  return {
    baseRate,
    battaPer100,
    battaMode,
  };
}

const EXCHANGE_SETTINGS_SCHEMA_VERSION = 2;

interface StoredExchangeSettings extends Partial<CurrencyExchangeSettings> {
  version?: number;
}

export function loadExchangeSettings(): CurrencyExchangeSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_EXCHANGE_SETTINGS };
  }
  try {
    const stored = window.localStorage.getItem(CURRENCY_EXCHANGE_STORAGE_KEY);
    if (!stored) return { ...DEFAULT_EXCHANGE_SETTINGS };
    const parsed = JSON.parse(stored) as StoredExchangeSettings;
    const clean = sanitizeExchangeSettings(parsed);
    // One-time migration: old versions defaulted to 1.5; upgrade unversioned saved 1.5 -> 1.6
    if (parsed?.version !== EXCHANGE_SETTINGS_SCHEMA_VERSION && clean.baseRate === 1.5) {
      const migrated: CurrencyExchangeSettings = {
        ...clean,
        baseRate: DEFAULT_EXCHANGE_SETTINGS.baseRate,
      };
      try {
        window.localStorage.setItem(
          CURRENCY_EXCHANGE_STORAGE_KEY,
          JSON.stringify({ ...migrated, version: EXCHANGE_SETTINGS_SCHEMA_VERSION }),
        );
      } catch {
        // Ignore storage write errors in private browsing
      }
      return migrated;
    }
    return clean;
  } catch {
    return { ...DEFAULT_EXCHANGE_SETTINGS };
  }
}

export function saveExchangeSettings(
  settings: Partial<CurrencyExchangeSettings>,
): CurrencyExchangeSettings {
  const clean = sanitizeExchangeSettings(settings);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        CURRENCY_EXCHANGE_STORAGE_KEY,
        JSON.stringify({ ...clean, version: EXCHANGE_SETTINGS_SCHEMA_VERSION }),
      );
      window.dispatchEvent(new CustomEvent(CURRENCY_EXCHANGE_EVENT, { detail: clean }));
    } catch {
      // Ignore storage quota errors in private browsing
    }
  }
  return clean;
}

/**
 * Effective NPR value for ₹100 INR after applying Batta.
 * Example: baseRate = 1.6, battaPer100 = 6, battaMode = 'add' -> 166 NPR per ₹100 INR.
 */
export function getEffectiveNprPer100Inr(settings: CurrencyExchangeSettings): number {
  const basePer100 = settings.baseRate * 100;
  const signedBatta =
    settings.battaMode === 'subtract' ? -settings.battaPer100 : settings.battaPer100;
  const effective = basePer100 + signedBatta;
  return roundCurrency(Math.max(1, effective));
}

/**
 * Converts Indian Rupees (INR) -> Nepalese Rupees (NPR) with exact Base + Batta breakdown.
 * Example: ₹100 INR @ 1.6 + 6 Batta => Base 160 + Batta 6 = 166 NPR.
 */
export function convertInrToNpr(
  inrAmount: number,
  settings: CurrencyExchangeSettings,
): InrToNprResult {
  const cleanInr = Number.isFinite(inrAmount) && inrAmount > 0 ? inrAmount : 0;
  const effectiveNprPer100 = getEffectiveNprPer100Inr(settings);
  if (cleanInr === 0) {
    return {
      inrAmount: 0,
      baseNpr: 0,
      battaAmount: 0,
      totalNpr: 0,
      effectiveNprPer100,
    };
  }

  const baseNpr = roundCurrency(cleanInr * settings.baseRate);
  const rawBatta = (cleanInr / 100) * settings.battaPer100;
  const signedBatta = settings.battaMode === 'subtract' ? -rawBatta : rawBatta;
  const battaAmount = roundCurrency(signedBatta);
  const totalNpr = roundCurrency(Math.max(0, (cleanInr / 100) * effectiveNprPer100));

  return {
    inrAmount: roundCurrency(cleanInr),
    baseNpr,
    battaAmount,
    totalNpr,
    effectiveNprPer100,
  };
}

/**
 * Converts Nepalese Rupees (NPR) -> Indian Rupees (INR) with exact Base + Batta breakdown.
 * Example: 166 NPR @ 1.6 + 6 Batta (166/100) => ₹100 INR, Base 160 NPR, Batta 6 NPR.
 */
export function convertNprToInr(
  nprAmount: number,
  settings: CurrencyExchangeSettings,
): NprToInrResult {
  const cleanNpr = Number.isFinite(nprAmount) && nprAmount > 0 ? nprAmount : 0;
  const effectiveNprPer100 = getEffectiveNprPer100Inr(settings);
  if (cleanNpr === 0) {
    return {
      nprAmount: 0,
      inrAmount: 0,
      baseNpr: 0,
      battaAmount: 0,
      effectiveNprPer100,
    };
  }

  const rawInr = (cleanNpr * 100) / effectiveNprPer100;
  const inrAmount = roundCurrency(rawInr);
  const baseNpr = roundCurrency(rawInr * settings.baseRate);
  const rawBatta = (rawInr / 100) * settings.battaPer100;
  const battaAmount = roundCurrency(
    settings.battaMode === 'subtract' ? -rawBatta : rawBatta,
  );

  return {
    nprAmount: roundCurrency(cleanNpr),
    inrAmount,
    baseNpr,
    battaAmount,
    effectiveNprPer100,
  };
}

/**
 * Safe pure arithmetic expression evaluator (NO eval / NO Function).
 * Supports +, -, *, /, %, decimals, parentheses, and unary +/-.
 */
export function evaluateArithmeticExpression(expression: string): number | null {
  const normalized = expression
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '');

  if (!normalized || !/^[0-9+\-*/.%()]+$/.test(normalized)) {
    return null;
  }

  // Tokenize numbers & operators
  const tokens: string[] = [];
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      let dotCount = 0;
      while (
        i < normalized.length &&
        ((normalized[i] >= '0' && normalized[i] <= '9') || normalized[i] === '.')
      ) {
        if (normalized[i] === '.') dotCount += 1;
        if (dotCount > 1) return null;
        numStr += normalized[i];
        i += 1;
      }
      if (numStr === '.') return null;
      tokens.push(numStr);
    } else if ('+-*/()%'.includes(ch)) {
      tokens.push(ch);
      i += 1;
    } else {
      return null;
    }
  }

  let pos = 0;

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
      const op = tokens[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
      const op = tokens[pos++];
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseFactor(): number | null {
    if (pos >= tokens.length) return null;
    let sign = 1;
    while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
      if (tokens[pos] === '-') sign = -sign;
      pos += 1;
    }
    if (pos >= tokens.length) return null;

    let value: number | null = null;
    if (tokens[pos] === '(') {
      pos += 1;
      value = parseExpression();
      if (value === null || tokens[pos] !== ')') return null;
      pos += 1;
    } else {
      const parsed = Number.parseFloat(tokens[pos]);
      if (!Number.isFinite(parsed)) return null;
      pos += 1;
      value = parsed;
    }

    while (pos < tokens.length && tokens[pos] === '%') {
      value = value / 100;
      pos += 1;
    }

    return sign * value;
  }

  const result = parseExpression();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }
  return Math.round(result * 10000) / 10000;
}

export type CalculatorHistoryEntry =
  | {
      id: string;
      type: 'calc';
      expression: string;
      result: string;
      createdAt: number;
    }
  | {
      id: string;
      type: 'exchange';
      direction: 'npr-to-inr' | 'inr-to-npr';
      nprAmount: number;
      inrAmount: number;
      baseNpr: number;
      battaAmount: number;
      effectivePer100: number;
      createdAt: number;
    };

export const CALCULATOR_HISTORY_STORAGE_KEY = 'kirana_calculator_history_v1';
const MAX_HISTORY_ENTRIES = 50;

function generateHistoryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ch-${crypto.randomUUID()}`;
  }
  return `ch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadCalculatorHistory(): CalculatorHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CALCULATOR_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is CalculatorHistoryEntry => {
        if (!entry || typeof entry !== 'object') return false;
        if (typeof entry.id !== 'string' || typeof entry.createdAt !== 'number') return false;
        if (entry.type === 'calc') {
          return typeof entry.expression === 'string' && typeof entry.result === 'string';
        }
        if (entry.type === 'exchange') {
          return (
            (entry.direction === 'npr-to-inr' || entry.direction === 'inr-to-npr') &&
            typeof entry.nprAmount === 'number' &&
            typeof entry.inrAmount === 'number'
          );
        }
        return false;
      })
      .slice(0, MAX_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

function persistCalculatorHistory(entries: CalculatorHistoryEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CALCULATOR_HISTORY_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_HISTORY_ENTRIES)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function addCalculatorHistoryEntry(
  entry:
    | Omit<Extract<CalculatorHistoryEntry, { type: 'calc' }>, 'id' | 'createdAt'>
    | Omit<Extract<CalculatorHistoryEntry, { type: 'exchange' }>, 'id' | 'createdAt'>,
): CalculatorHistoryEntry[] {
  const existing = loadCalculatorHistory();
  const fullEntry: CalculatorHistoryEntry = {
    ...entry,
    id: generateHistoryId(),
    createdAt: Date.now(),
  } as CalculatorHistoryEntry;
  const updated = [fullEntry, ...existing].slice(0, MAX_HISTORY_ENTRIES);
  persistCalculatorHistory(updated);
  return updated;
}

export function deleteCalculatorHistoryEntry(id: string): CalculatorHistoryEntry[] {
  const existing = loadCalculatorHistory();
  const updated = existing.filter((item) => item.id !== id);
  persistCalculatorHistory(updated);
  return updated;
}

export function clearCalculatorHistory(): CalculatorHistoryEntry[] {
  persistCalculatorHistory([]);
  return [];
}

