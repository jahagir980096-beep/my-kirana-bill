import type { Language, PaymentMethod, UnitType } from '../types';

export type AppPage =
  | 'dashboard'
  | 'new-bill'
  | 'customers'
  | 'bill-history'
  | 'items'
  | 'daily-report'
  | 'printer-settings'
  | 'shop-settings';

export const ALL_UNITS: UnitType[] = ['KG', 'Gram', 'Liter', 'ML', 'Piece', 'Packet', 'Box'];

export const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'QR', 'CARD', 'OTHER', 'CREDIT'];

export function tr(lang: Language, en: string, ne: string): string {
  return lang === 'ne' ? ne : en;
}

export function paymentMethodLabel(method: PaymentMethod, lang: Language): string {
  switch (method) {
    case 'CASH':
      return lang === 'ne' ? 'नगद (CASH)' : 'CASH';
    case 'QR':
      return lang === 'ne' ? 'क्युआर (QR)' : 'QR';
    case 'CARD':
      return lang === 'ne' ? 'कार्ड (CARD)' : 'CARD';
    case 'OTHER':
      return lang === 'ne' ? 'अन्य (OTHER)' : 'OTHER';
    case 'CREDIT':
      return lang === 'ne' ? 'बाँकी (CREDIT)' : 'CREDIT';
  }
}

export function paymentBadgeClass(method: PaymentMethod): string {
  switch (method) {
    case 'CASH':
      return 'bg-green-100 text-green-800 border-green-200';
    case 'QR':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'CARD':
      return 'bg-slate-100 text-slate-800 border-slate-300';
    case 'OTHER':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'CREDIT':
      return 'bg-rose-100 text-rose-800 border-rose-200';
  }
}

export function formatItemTitle(
  nameEn: string,
  nameNe: string,
  lang: Language,
): { primary: string; secondary?: string } {
  const en = nameEn.trim();
  const ne = nameNe.trim();
  if (lang === 'ne') {
    if (ne && en && ne !== en) return { primary: ne, secondary: en };
    return { primary: ne || en };
  }
  if (en && ne && en !== ne) return { primary: en, secondary: ne };
  return { primary: en || ne };
}

export function generateTempId(prefix = 'line'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}
