import { describe, expect, it } from 'vitest';
import type { Bill, BillLineItem } from '../types';
import {
  calculateBillTotals,
  calculateBillTotalsWithTax,
  calculateBoxPieceRate,
  calculateLineAmount,
  computeDailySalesSummary,
  computeRoundOff,
  convertQuantityToRateUnit,
  getCompatibleUnits,
  getQuickQuantities,
  roundCurrency,
} from '../utils/calculator';
import {
  formatBillNumber,
  formatDateDDMMYYYY,
  formatNPR,
  formatQuantity,
  formatRs,
  formatRsNe,
  formatTimeHHMM,
  formatUnitLabel,
  toLocalDateKey,
  toNepaliDigits,
} from '../utils/formatters';

describe('Smart Weight Calculator & Currency Precision', () => {
  it('rounds currency accurately without IEEE-754 floating point bugs', () => {
    expect(roundCurrency(1.005)).toBe(1.01);
    expect(roundCurrency(0.1 + 0.2)).toBe(0.3);
    expect(roundCurrency(35.855)).toBe(35.86);
    expect(roundCurrency(2.675)).toBe(2.68);
    expect(roundCurrency(1.004)).toBe(1);
    expect(roundCurrency(-0)).toBe(0);
    expect(roundCurrency(Number.NaN)).toBe(0);
    expect(roundCurrency(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('calculates Gram weights at NPR 100/KG accurately (250g, 500g, 750g, 1 KG)', () => {
    expect(calculateLineAmount(250, 'Gram', 100, 'KG')).toBe(25);
    expect(calculateLineAmount(500, 'Gram', 100, 'KG')).toBe(50);
    expect(calculateLineAmount(750, 'Gram', 100, 'KG')).toBe(75);
    expect(calculateLineAmount(1, 'KG', 100, 'KG')).toBe(100);
    expect(calculateLineAmount(1000, 'Gram', 100, 'KG')).toBe(100);
  });

  it('calculates decimal KG weights accurately (0.25, 0.50, 0.75, 1.25 KG)', () => {
    expect(calculateLineAmount(0.25, 'KG', 100, 'KG')).toBe(25);
    expect(calculateLineAmount(0.5, 'KG', 100, 'KG')).toBe(50);
    expect(calculateLineAmount(0.75, 'KG', 100, 'KG')).toBe(75);
    expect(calculateLineAmount(1.25, 'KG', 100, 'KG')).toBe(125);
    expect(calculateLineAmount(0.5, 'KG', 160, 'KG')).toBe(80);
    expect(calculateLineAmount(1.25, 'KG', 160, 'KG')).toBe(200);
  });

  it('calculates Liter and ML conversions accurately', () => {
    expect(calculateLineAmount(250, 'ML', 260, 'Liter')).toBe(65);
    expect(calculateLineAmount(500, 'ML', 260, 'Liter')).toBe(130);
    expect(calculateLineAmount(0.5, 'Liter', 260, 'Liter')).toBe(130);
    expect(calculateLineAmount(1.5, 'Liter', 260, 'Liter')).toBe(390);
    expect(calculateLineAmount(2, 'Liter', 0.26, 'ML')).toBe(520);
  });

  it('handles floating point edge cases and zero/negative inputs cleanly', () => {
    expect(calculateLineAmount(333, 'Gram', 100, 'KG')).toBe(33.3);
    expect(calculateLineAmount(100, 'Gram', 100.05, 'KG')).toBe(10.01);
    expect(calculateLineAmount(3, 'Piece', 10.335, 'Piece')).toBe(31.01);
    expect(calculateLineAmount(0, 'Gram', 100, 'KG')).toBe(0);
    expect(calculateLineAmount(-5, 'KG', 100, 'KG')).toBe(0);
    expect(calculateLineAmount(1, 'KG', 0, 'KG')).toBe(0);
    expect(calculateLineAmount(1, 'KG', -100, 'KG')).toBe(0);
  });

  it('converts compatible units and throws clear errors on incompatible units', () => {
    expect(convertQuantityToRateUnit(250, 'Gram', 'KG')).toBe(0.25);
    expect(convertQuantityToRateUnit(1.25, 'KG', 'Gram')).toBe(1250);
    expect(convertQuantityToRateUnit(500, 'ML', 'Liter')).toBe(0.5);
    expect(convertQuantityToRateUnit(2, 'Liter', 'ML')).toBe(2000);
    expect(convertQuantityToRateUnit(3, 'Packet', 'Packet')).toBe(3);

    expect(() => convertQuantityToRateUnit(250, 'Gram', 'Liter')).toThrow(
      /Incompatible units/,
    );
    expect(() => calculateLineAmount(250, 'ML', 100, 'KG')).toThrow(/Incompatible units/);
    expect(() => calculateLineAmount(1, 'Piece', 30, 'Packet')).toThrow(
      /Incompatible units/,
    );
  });

  it('returns compatible units and quick quantity presets', () => {
    expect(getCompatibleUnits('KG')).toEqual(['KG', 'Gram']);
    expect(getCompatibleUnits('Gram')).toEqual(['KG', 'Gram']);
    expect(getCompatibleUnits('Liter')).toEqual(['Liter', 'ML']);
    expect(getCompatibleUnits('ML')).toEqual(['Liter', 'ML']);
    expect(getCompatibleUnits('Piece')).toEqual(['Piece']);
    expect(getCompatibleUnits('Packet')).toEqual(['Packet']);

    const kgQuick = getQuickQuantities('KG');
    expect(kgQuick.map((q) => q.labelEn)).toEqual([
      '100g',
      '250g',
      '500g',
      '750g',
      '1 KG',
      '1.5 KG',
      '2 KG',
      '5 KG',
    ]);
    const literQuick = getQuickQuantities('Liter');
    expect(literQuick.map((q) => q.labelEn)).toEqual([
      '100ml',
      '250ml',
      '500ml',
      '1 Liter',
      '2 Liter',
    ]);
    const packetQuick = getQuickQuantities('Packet');
    expect(packetQuick.map((q) => q.quantity)).toEqual([1, 2, 3, 5, 10]);
  });

  it('computes bill totals with exact decimal addition, amount/percent discounts, and clamping', () => {
    const items: BillLineItem[] = [
      {
        id: 'l1',
        nameEn: 'Rice',
        nameNe: 'चामल',
        quantity: 250,
        quantityUnit: 'Gram',
        rate: 100,
        rateUnit: 'KG',
        amount: 25,
      },
      {
        id: 'l2',
        nameEn: 'Dal',
        nameNe: 'दाल',
        quantity: 500,
        quantityUnit: 'Gram',
        rate: 160,
        rateUnit: 'KG',
        amount: 80,
      },
    ];

    expect(calculateBillTotals(items, 0)).toEqual({
      subtotal: 105,
      discount: 0,
      total: 105,
    });

    expect(calculateBillTotals(items, 5, 'amount')).toEqual({
      subtotal: 105,
      discount: 5,
      total: 100,
    });

    // 10% of 105 = 10.50 -> total 94.50
    expect(calculateBillTotals(items, 10, 'percent')).toEqual({
      subtotal: 105,
      discount: 10.5,
      total: 94.5,
    });

    // Clamping: discount greater than subtotal clamps to subtotal
    expect(calculateBillTotals(items, 500, 'amount')).toEqual({
      subtotal: 105,
      discount: 105,
      total: 0,
    });
    expect(calculateBillTotals(items, 150, 'percent')).toEqual({
      subtotal: 105,
      discount: 105,
      total: 0,
    });
    expect(calculateBillTotals(items, -20, 'amount')).toEqual({
      subtotal: 105,
      discount: 0,
      total: 105,
    });

    // 0.1 + 0.2 floating point trap across line items
    const tinyItems: BillLineItem[] = [
      {
        id: 't1',
        nameEn: 'A',
        nameNe: 'अ',
        quantity: 1,
        quantityUnit: 'Piece',
        rate: 0.1,
        rateUnit: 'Piece',
        amount: 0.1,
      },
      {
        id: 't2',
        nameEn: 'B',
        nameNe: 'ब',
        quantity: 1,
        quantityUnit: 'Piece',
        rate: 0.2,
        rateUnit: 'Piece',
        amount: 0.2,
      },
    ];
    expect(calculateBillTotals(tinyItems, 0)).toEqual({
      subtotal: 0.3,
      discount: 0,
      total: 0.3,
    });
  });

  it('computes daily sales summary across payment methods and filters by dateKey', () => {
    const bills: Bill[] = [
      {
        id: 'b1',
        billNumber: '0001',
        billSequence: 1,
        createdAt: 1000,
        dateKey: '2026-12-27',
        items: [],
        subtotal: 105,
        discount: 5,
        total: 100,
        paymentMethod: 'CASH',
        language: 'en',
      },
      {
        id: 'b2',
        billNumber: '0002',
        billSequence: 2,
        createdAt: 2000,
        dateKey: '2026-12-27',
        items: [],
        subtotal: 260,
        discount: 10.5,
        total: 249.5,
        paymentMethod: 'QR',
        language: 'ne',
      },
      {
        id: 'b3',
        billNumber: '0003',
        billSequence: 3,
        createdAt: 3000,
        dateKey: '2026-12-27',
        items: [],
        subtotal: 150,
        discount: 0,
        total: 150,
        paymentMethod: 'CARD',
        language: 'en',
      },
      {
        id: 'b4',
        billNumber: '0004',
        billSequence: 4,
        createdAt: 4000,
        dateKey: '2026-12-27',
        items: [],
        subtotal: 50.25,
        discount: 0.25,
        total: 50,
        paymentMethod: 'OTHER',
        language: 'en',
      },
      {
        id: 'b5',
        billNumber: '0005',
        billSequence: 5,
        createdAt: 5000,
        dateKey: '2026-12-26',
        items: [],
        subtotal: 999,
        discount: 0,
        total: 999,
        paymentMethod: 'CASH',
        language: 'en',
      },
    ];

    const summary = computeDailySalesSummary(bills, '2026-12-27');
    expect(summary.totalBills).toBe(4);
    expect(summary.totalSales).toBe(549.5);
    expect(summary.cashSales).toBe(100);
    expect(summary.qrSales).toBe(249.5);
    expect(summary.cardSales).toBe(150);
    expect(summary.otherSales).toBe(50);
    expect(summary.totalDiscounts).toBe(15.75);
    expect(summary.bills).toHaveLength(4);
  });

  it('formats NPR, Rs, quantities, dates, times, bill numbers, and localized units cleanly', () => {
    expect(formatNPR(105)).toBe('NPR 105.00');
    expect(formatNPR(105, false)).toBe('NPR 105');
    expect(formatNPR(105.5, false)).toBe('NPR 105.50');
    expect(formatRs(25)).toBe('Rs.25.00');
    expect(formatQuantity(250, 'Gram', 'en')).toBe('250 Gram');
    expect(formatQuantity(0.25, 'KG', 'en')).toBe('0.25 KG');
    expect(formatQuantity(1.25, 'KG', 'ne')).toBe('1.25 केजी');
    expect(formatUnitLabel('Liter', 'ne')).toBe('लिटर');
    expect(formatBillNumber(1)).toBe('0001');
    expect(formatBillNumber(42)).toBe('0042');
    expect(formatBillNumber(10000)).toBe('10000');

    const localDate = new Date(2026, 11, 27, 17, 30, 0).getTime();
    expect(formatDateDDMMYYYY(localDate)).toBe('27-12-2026');
    expect(formatTimeHHMM(localDate)).toBe('05:30 PM');
    expect(toLocalDateKey(localDate)).toBe('2026-12-27');
  });

  it('rounds final payable totals to exact whole rupees with balanced Round Off', () => {
    expect(computeRoundOff(250)).toEqual({ rawTotal: 250, roundOff: 0, roundedTotal: 250 });
    expect(computeRoundOff(250.35)).toEqual({ rawTotal: 250.35, roundOff: -0.35, roundedTotal: 250 });
    expect(computeRoundOff(250.49)).toEqual({ rawTotal: 250.49, roundOff: -0.49, roundedTotal: 250 });
    expect(computeRoundOff(250.5)).toEqual({ rawTotal: 250.5, roundOff: 0.5, roundedTotal: 251 });
    expect(computeRoundOff(250.75)).toEqual({ rawTotal: 250.75, roundOff: 0.25, roundedTotal: 251 });
    expect(computeRoundOff(94.5)).toEqual({ rawTotal: 94.5, roundOff: 0.5, roundedTotal: 95 });
    expect(computeRoundOff(0.3)).toEqual({ rawTotal: 0.3, roundOff: -0.3, roundedTotal: 0 });
    expect(computeRoundOff(0)).toEqual({ rawTotal: 0, roundOff: 0, roundedTotal: 0 });
  });

  it('computes 13% VAT only when enabled and rounds payable total to whole rupees', () => {
    const items: BillLineItem[] = [
      {
        id: 'v1',
        nameEn: 'Rice',
        nameNe: 'चामल',
        quantity: 1,
        quantityUnit: 'KG',
        rate: 250,
        rateUnit: 'KG',
        amount: 250,
      },
    ];

    // VAT OFF: 0 VAT, exact whole rupee
    expect(calculateBillTotalsWithTax(items, 0, 'amount', false, 13, true)).toEqual({
      subtotal: 250,
      discount: 0,
      taxableAmount: 250,
      vatEnabled: false,
      vatRate: 0,
      vatAmount: 0,
      rawTotal: 250,
      roundOff: 0,
      total: 250,
    });

    // VAT 13% ON: 250 * 13% = 32.50 -> rawTotal 282.50 -> roundOff +0.50 -> total 283
    expect(calculateBillTotalsWithTax(items, 0, 'amount', true, 13, true)).toEqual({
      subtotal: 250,
      discount: 0,
      taxableAmount: 250,
      vatEnabled: true,
      vatRate: 13,
      vatAmount: 32.5,
      rawTotal: 282.5,
      roundOff: 0.5,
      total: 283,
    });

    // Discount NPR 50 + 13% VAT: taxable 200, VAT 26, total 226
    expect(calculateBillTotalsWithTax(items, 50, 'amount', true, 13, true)).toEqual({
      subtotal: 250,
      discount: 50,
      taxableAmount: 200,
      vatEnabled: true,
      vatRate: 13,
      vatAmount: 26,
      rawTotal: 226,
      roundOff: 0,
      total: 226,
    });
  });

  it('supports Box/Carton to Piece conversion, custom piece rate override, and Nepali numerals', () => {
    // Rum Pum: 1 Box = 30 pieces at NPR 580 -> NPR 19.33 per piece
    expect(getCompatibleUnits('Box')).toEqual(['Box', 'Piece']);
    expect(calculateBoxPieceRate(580, 30)).toBe(19.33);
    expect(calculateBoxPieceRate(600, 30)).toBe(20);
    expect(calculateBoxPieceRate(580, 0)).toBe(0);

    // Line amount conversion Box <-> Piece
    expect(calculateLineAmount(1, 'Box', 580, 'Box', 30)).toBe(580);
    expect(calculateLineAmount(1, 'Piece', 580, 'Box', 30)).toBe(19.33);
    expect(calculateLineAmount(30, 'Piece', 580, 'Box', 30)).toBe(580);
    expect(calculateLineAmount(30, 'Piece', 600, 'Box', 30)).toBe(600);

    // Free piece selling price override (e.g. cost ~20, sold at 25/piece)
    expect(calculateLineAmount(1, 'Piece', 25, 'Piece')).toBe(25);
    expect(calculateLineAmount(3, 'Piece', 25, 'Piece')).toBe(75);

    // Nepali numerals & currency formatting
    expect(toNepaliDigits('0123456789')).toBe('०१२३४५६७८९');
    expect(toNepaliDigits('Bill 0001: 27-12-2026 17:30')).toBe('Bill ०००१: २७-१२-२०२६ १७:३०');
    expect(formatRsNe(105)).toBe('रु.१०५.००');
    expect(formatRsNe(105, false)).toBe('रु.१०५');
    expect(formatUnitLabel('Box', 'ne')).toBe('बक्स');
    expect(formatUnitLabel('Piece', 'ne')).toBe('पिस');
  });
});
