import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CURRENCY_EXCHANGE_STORAGE_KEY,
  convertInrToNpr,
  convertNprToInr,
  evaluateArithmeticExpression,
  getEffectiveNprPer100Inr,
  loadExchangeSettings,
  saveExchangeSettings,
} from '../utils/currencyExchange';
import { createBill, getBillById, resetDatabaseForTests } from '../db/database';
import { exportBackupJson, parseAndValidateBackup } from '../db/backup';

describe('NPR <-> INR Currency & Batta Exchange Math', () => {
  beforeEach(() => {
    window.localStorage.removeItem(CURRENCY_EXCHANGE_STORAGE_KEY);
  });

  it('defaults to 100 * 1.6 + 6 Batta = 166 NPR per ₹100 INR', () => {
    const defaults = loadExchangeSettings();
    expect(defaults).toEqual({
      baseRate: 1.6,
      battaPer100: 6,
      battaMode: 'add',
    });
    expect(getEffectiveNprPer100Inr(defaults)).toBe(166);
  });

  it('persists one-time rate and Batta settings in localStorage', () => {
    saveExchangeSettings({ baseRate: 1.62, battaPer100: 7, battaMode: 'add' });
    const reloaded = loadExchangeSettings();
    expect(reloaded.baseRate).toBe(1.62);
    expect(reloaded.battaPer100).toBe(7);
    expect(getEffectiveNprPer100Inr(reloaded)).toBe(169);
  });

  it('auto-migrates legacy unversioned 1.5 baseRate in localStorage to 1.6 while keeping Batta', () => {
    window.localStorage.setItem(
      CURRENCY_EXCHANGE_STORAGE_KEY,
      JSON.stringify({ baseRate: 1.5, battaPer100: 7, battaMode: 'add' }),
    );
    const migrated = loadExchangeSettings();
    expect(migrated).toEqual({
      baseRate: 1.6,
      battaPer100: 7,
      battaMode: 'add',
    });
    expect(getEffectiveNprPer100Inr(migrated)).toBe(167);
  });

  it('converts INR -> NPR with exact Base + Batta breakdown', () => {
    const res100 = convertInrToNpr(100, {
      baseRate: 1.5,
      battaPer100: 6,
      battaMode: 'add',
    });
    expect(res100.baseNpr).toBe(150);
    expect(res100.battaAmount).toBe(6);
    expect(res100.totalNpr).toBe(156);

    const res500 = convertInrToNpr(500, {
      baseRate: 1.5,
      battaPer100: 7,
      battaMode: 'add',
    });
    expect(res500.baseNpr).toBe(750);
    expect(res500.battaAmount).toBe(35);
    expect(res500.totalNpr).toBe(785);
  });

  it('converts NPR -> INR with exact Indian payout, Base, and Batta breakdown', () => {
    const res = convertNprToInr(156, {
      baseRate: 1.5,
      battaPer100: 6,
      battaMode: 'add',
    });
    expect(res.inrAmount).toBe(100);
    expect(res.baseNpr).toBe(150);
    expect(res.battaAmount).toBe(6);

    const resSubtract = convertNprToInr(154, {
      baseRate: 1.6,
      battaPer100: 6,
      battaMode: 'subtract',
    });
    expect(resSubtract.inrAmount).toBe(100);
    expect(resSubtract.baseNpr).toBe(160);
    expect(resSubtract.battaAmount).toBe(-6);
  });
});

describe('Safe Arithmetic Calculator Evaluator', () => {
  it('evaluates basic arithmetic, precedence, unicode symbols, and percentages safely', () => {
    expect(evaluateArithmeticExpression('100*1.5+6')).toBe(156);
    expect(evaluateArithmeticExpression('500 × 1.5 + 35')).toBe(785);
    expect(evaluateArithmeticExpression('1000 ÷ 4 − 50')).toBe(200);
    expect(evaluateArithmeticExpression('200 + 50%')).toBe(200.5);
    expect(evaluateArithmeticExpression('(120 + 80) * 2')).toBe(400);
  });

  it('rejects division by zero and non-math characters safely', () => {
    expect(evaluateArithmeticExpression('100/0')).toBeNull();
    expect(evaluateArithmeticExpression('alert(1)')).toBeNull();
    expect(evaluateArithmeticExpression('')).toBeNull();
  });
});

describe('Bill Cash Given, Return Change & INR Persistence', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
  });

  it('saves and preserves cashReceived, changeReturned, and INR Batta info in IndexedDB and backup JSON', async () => {
    const created = await createBill({
      items: [
        {
          id: 'line-1',
          nameEn: 'Rice',
          nameNe: 'चामल',
          quantity: 5,
          quantityUnit: 'KG',
          rate: 100,
          rateUnit: 'KG',
          amount: 500,
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      cashReceived: 780,
      changeReturned: 280,
      receivedCurrency: 'INR',
      receivedInrAmount: 500,
      exchangeBatta: 30,
      language: 'en',
    });

    const fetched = await getBillById(created.id);
    expect(fetched?.cashReceived).toBe(780);
    expect(fetched?.changeReturned).toBe(280);
    expect(fetched?.receivedCurrency).toBe('INR');
    expect(fetched?.receivedInrAmount).toBe(500);
    expect(fetched?.exchangeBatta).toBe(30);

    const backupJson = await exportBackupJson();
    const validated = parseAndValidateBackup(backupJson);
    const backedUpBill = validated.bills.find((b) => b.id === created.id);
    expect(backedUpBill?.cashReceived).toBe(780);
    expect(backedUpBill?.changeReturned).toBe(280);
    expect(backedUpBill?.receivedCurrency).toBe('INR');
    expect(backedUpBill?.receivedInrAmount).toBe(500);
    expect(backedUpBill?.exchangeBatta).toBe(30);
  });
});

describe('Calculator & Exchange History Persistence', () => {
  it('adds, reloads, deletes, and clears both calc and NPR-INR exchange history entries', async () => {
    const mod = await import('../utils/currencyExchange');
    mod.clearCalculatorHistory();
    expect(mod.loadCalculatorHistory()).toHaveLength(0);

    mod.addCalculatorHistoryEntry({
      type: 'calc',
      expression: '250+150',
      result: '400',
    });
    const afterTwo = mod.addCalculatorHistoryEntry({
      type: 'exchange',
      direction: 'inr-to-npr',
      nprAmount: 780,
      inrAmount: 500,
      baseNpr: 750,
      battaAmount: 30,
      effectivePer100: 156,
    });

    expect(afterTwo).toHaveLength(2);
    expect(afterTwo[0].type).toBe('exchange');
    expect(afterTwo[1].type).toBe('calc');

    const reloaded = mod.loadCalculatorHistory();
    expect(reloaded).toHaveLength(2);

    const afterDelete = mod.deleteCalculatorHistoryEntry(reloaded[0].id);
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0].type).toBe('calc');

    mod.clearCalculatorHistory();
    expect(mod.loadCalculatorHistory()).toHaveLength(0);
  });
});

