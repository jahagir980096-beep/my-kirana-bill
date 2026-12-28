import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import 'fake-indexeddb/auto';
import type { Bill, ShopSettings } from '../types';
import { I18nProvider } from '../i18n/I18nContext';
import { ReceiptView } from '../components/ReceiptView';
import { PrinterSettingsPage } from '../pages/PrinterSettingsPage';
import {
  buildThermalFontStack,
  clampThermalFontSize,
  DEFAULT_THERMAL_FONT,
  DEFAULT_THERMAL_FONT_SIZE,
  formatProductNameForThermal,
  getThermalFontAvailabilityList,
  isSupportedThermalFont,
  MAX_THERMAL_FONT_SIZE,
  MIN_THERMAL_FONT_SIZE,
  NEPALI_FONT_FALLBACK,
  THERMAL_FONT_OPTIONS,
} from '../services/thermalFontService';
import {
  calculateThermalContentWidth,
  calculateThermalFontSize,
  formatThermalNprAmount,
  getThermalCssVariables,
  getThermalPrintConfig,
  loadThermalPrinterSettings,
  restoreThermalPrinterDefaults,
  saveThermalPrinterSettings,
  THERMAL_PAPER_PROFILES,
  THERMAL_PRINTER_DEFAULTS,
  THERMAL_PRINTER_STORAGE_KEY,
  validateThermalPrintSettings,
} from '../services/thermalPrinterConfigService';
import { printBill } from '../printer/printerService';

function makeSettings(overrides?: Partial<ShopSettings>): ShopSettings {
  return {
    id: 'shop_settings',
    shopNameEn: 'MY KIRANA SHOP',
    shopNameNe: 'मेरो किराना पसल',
    address: 'Kathmandu, Nepal',
    addressNe: 'काठमाडौँ, नेपाल',
    phone: '9800000000',
    panVatNumber: '601234567',
    currency: 'NPR',
    defaultLanguage: 'en',
    printer: {
      paperSize: '58mm',
      connectionType: 'browser',
      autoPrint: false,
    },
    ...overrides,
  };
}

function makeBill(overrides?: Partial<Bill>): Bill {
  return {
    id: 'thermal-bill-1',
    billNumber: '0001',
    billSequence: 1,
    createdAt: new Date(2026, 11, 28, 10, 30).getTime(),
    dateKey: '2026-12-28',
    items: [
      {
        id: 't-1',
        nameEn: 'Rice',
        nameNe: 'चामल',
        quantity: 2,
        quantityUnit: 'KG',
        rate: 100,
        rateUnit: 'KG',
        amount: 200,
      },
      {
        id: 't-2',
        nameEn: 'Dal',
        nameNe: 'दाल',
        quantity: 1,
        quantityUnit: 'KG',
        rate: 150,
        rateUnit: 'KG',
        amount: 150,
      },
      {
        id: 't-3',
        nameEn: 'Oil',
        nameNe: 'तेल',
        quantity: 1,
        quantityUnit: 'Liter',
        rate: 200,
        rateUnit: 'Liter',
        amount: 200,
      },
    ],
    subtotal: 550,
    discount: 0,
    total: 550,
    paymentMethod: 'CASH',
    cashReceived: 550,
    changeReturned: 0,
    language: 'en',
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('thermalFontService', () => {
  it('defines the exact 12 font options with Verdana default and 11-20px limits', () => {
    expect(THERMAL_FONT_OPTIONS).toEqual([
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
    ]);
    expect(DEFAULT_THERMAL_FONT).toBe('Verdana');
    expect(DEFAULT_THERMAL_FONT_SIZE).toBe(14);
    expect(MIN_THERMAL_FONT_SIZE).toBe(11);
    expect(MAX_THERMAL_FONT_SIZE).toBe(20);
    expect(NEPALI_FONT_FALLBACK).toBe(
      "'Noto Sans Devanagari', 'Mangal', 'Noto Sans', sans-serif",
    );
  });

  it('validates font selection and clamps font sizes strictly between 11px and 20px', () => {
    expect(isSupportedThermalFont('Verdana')).toBe(true);
    expect(isSupportedThermalFont('Noto Sans')).toBe(true);
    expect(isSupportedThermalFont('Comic Sans')).toBe(false);
    expect(isSupportedThermalFont('Cairo')).toBe(false);

    expect(clampThermalFontSize(5)).toBe(11);
    expect(clampThermalFontSize(11)).toBe(11);
    expect(clampThermalFontSize(14)).toBe(14);
    expect(clampThermalFontSize(20)).toBe(20);
    expect(clampThermalFontSize(42)).toBe(20);
    expect(clampThermalFontSize(Number.NaN)).toBe(14);
    expect(clampThermalFontSize('bad')).toBe(14);
  });

  it('builds safe font stacks with appropriate category and Nepali Devanagari fallbacks', () => {
    expect(buildThermalFontStack('Verdana')).toContain('Verdana');
    expect(buildThermalFontStack('Verdana')).toContain('Noto Sans Devanagari');
    expect(buildThermalFontStack('Courier New')).toContain('monospace');
    expect(buildThermalFontStack('Georgia')).toContain('serif');
    expect(buildThermalFontStack('Verdana', { nepali: true })).toBe(
      NEPALI_FONT_FALLBACK,
    );

    const list = getThermalFontAvailabilityList();
    expect(list).toHaveLength(12);
    for (const item of list) {
      expect(typeof item.loaded).toBe('boolean');
      expect(item.requiresFallback).toBe(!item.loaded);
    }
  });

  it('uppercases English product names while preserving exact Nepali Devanagari conjuncts', () => {
    const conjunctSamples = [
      'स्वास्थ्य',
      'प्रक्रिया',
      'बिक्री',
      'कृष्ण',
      'क्षत्रिय',
      'ज्ञानेश्वर',
      'उत्कृष्ट',
    ];
    for (const neWord of conjunctSamples) {
      const formatted = formatProductNameForThermal('Basmati Rice Pack', neWord);
      expect(formatted.enUpper).toBe('BASMATI RICE PACK');
      expect(formatted.neOriginal).toBe(neWord);
    }
  });
});

describe('thermalPrinterConfigService', () => {
  it('locks exact factory calibration defaults for 58mm and 80mm printers', () => {
    expect(THERMAL_PRINTER_DEFAULTS).toEqual({
      paperWidthMm: 58,
      fontFamily: 'Verdana',
      fontSizePx: 14,
      minFontSizePx: 11,
      maxFontSizePx: 20,
      fontWeight: 400,
      printScale: 1.0,
      widthFitMode: 'auto_safe',
      alignment: 'left',
      marginTopMm: 1.5,
      marginRightMm: 1.5,
      marginBottomMm: 1.5,
      marginLeftMm: 1.5,
      offsetXmm: -0.6,
      offsetYmm: 0,
      rightSafetyPadMm: 1.5,
      padLeftMm: 1.2,
    });

    expect(THERMAL_PAPER_PROFILES[58]).toEqual({
      paperWidthMm: 58,
      safeWidthMm: 45,
      autoFontScale: 0.74,
    });
    expect(THERMAL_PAPER_PROFILES[80]).toEqual({
      paperWidthMm: 80,
      safeWidthMm: 68,
      autoFontScale: 0.96,
    });
  });

  it('calculates exact safe printable widths and auto-scaled font sizes for 58mm and 80mm', () => {
    expect(getThermalPrintConfig(58).safeWidthMm).toBe(45);
    expect(getThermalPrintConfig(80).safeWidthMm).toBe(68);

    expect(calculateThermalContentWidth({ paperWidthMm: 58, widthFitMode: 'auto_safe' })).toBe(45);
    expect(calculateThermalContentWidth({ paperWidthMm: 80, widthFitMode: 'auto_safe' })).toBe(68);
    expect(
      calculateThermalContentWidth({
        paperWidthMm: 58,
        widthFitMode: 'full_paper',
        marginLeftMm: 1.5,
        marginRightMm: 1.5,
        padLeftMm: 1.2,
        rightSafetyPadMm: 1.5,
      }),
    ).toBeCloseTo(52.3, 1);

    // 14 * 0.74 = 10.36 -> clamped to 11px
    expect(calculateThermalFontSize(14, 58)).toBe(11);
    // 20 * 0.74 = 14.8 -> 15px
    expect(calculateThermalFontSize(20, 58)).toBe(15);
    // 14 * 0.96 = 13.44 -> 13px
    expect(calculateThermalFontSize(14, 80)).toBe(13);
    // 20 * 0.96 = 19.2 -> 19px
    expect(calculateThermalFontSize(20, 80)).toBe(19);
  });

  it('validates invalid settings and formats NPR currency cleanly', () => {
    const sanitized = validateThermalPrintSettings({
      paperWidthMm: 120 as 58,
      fontFamily: 'UnknownFont' as 'Verdana',
      fontSizePx: 99,
      fontWeight: 900 as 700,
      printScale: 5,
      alignment: 'justify' as 'left',
    });
    expect(sanitized.paperWidthMm).toBe(58);
    expect(sanitized.fontFamily).toBe('Verdana');
    expect(sanitized.fontSizePx).toBe(20);
    expect(sanitized.fontWeight).toBe(400);
    expect(sanitized.printScale).toBe(1.5);
    expect(sanitized.alignment).toBe('left');

    expect(formatThermalNprAmount(550)).toBe('Rs.550');
    expect(formatThermalNprAmount(125.5)).toBe('Rs.125.50');
  });

  it('persists, loads, handles corrupt storage, and restores exact defaults', () => {
    const saved = saveThermalPrinterSettings({
      paperWidthMm: 80,
      fontFamily: 'Poppins',
      fontSizePx: 16,
      fontWeight: 700,
      alignment: 'center',
      marginTopMm: 2,
    });
    expect(saved.paperWidthMm).toBe(80);
    expect(saved.fontFamily).toBe('Poppins');
    expect(saved.fontSizePx).toBe(16);

    const loaded = loadThermalPrinterSettings();
    expect(loaded.paperWidthMm).toBe(80);
    expect(loaded.fontFamily).toBe('Poppins');
    expect(loaded.fontWeight).toBe(700);
    expect(loaded.alignment).toBe('center');
    expect(loaded.marginTopMm).toBe(2);

    // Corrupt localStorage falls back safely
    window.localStorage.setItem(THERMAL_PRINTER_STORAGE_KEY, '{broken-json');
    expect(loadThermalPrinterSettings()).toEqual(THERMAL_PRINTER_DEFAULTS);

    const reset = restoreThermalPrinterDefaults();
    expect(reset).toEqual(THERMAL_PRINTER_DEFAULTS);
    expect(loadThermalPrinterSettings()).toEqual(THERMAL_PRINTER_DEFAULTS);
  });

  it('generates exact CSS custom properties for margins, offsets, alignment, and scale', () => {
    const vars = getThermalCssVariables({
      paperWidthMm: 80,
      fontFamily: 'Tahoma',
      fontSizePx: 16,
      fontWeight: 700,
      printScale: 0.95,
      alignment: 'center',
      marginTopMm: 2,
      marginRightMm: 1.5,
      marginBottomMm: 2,
      marginLeftMm: 1.5,
      offsetXmm: -0.4,
      offsetYmm: 0.2,
    });
    expect(vars['--thermal-paper-width']).toBe('80mm');
    expect(vars['--thermal-safe-width']).toBe('68mm');
    expect(vars['--thermal-content-width']).toBe('68mm');
    expect(vars['--thermal-font-family']).toContain('Tahoma');
    expect(vars['--thermal-nepali-font-family']).toBe(NEPALI_FONT_FALLBACK);
    expect(vars['--thermal-font-size']).toBe('16px');
    expect(vars['--thermal-font-weight']).toBe('700');
    expect(vars['--thermal-print-scale']).toBe('0.95');
    expect(vars['--thermal-align']).toBe('center');
    expect(vars['--thermal-offset-x']).toBe('-0.4mm');
    expect(vars['--thermal-offset-y']).toBe('0.2mm');
  });

  it('contains zero Epson TM-U220, Zebra GC420t, Arabic, or RTL configuration in new printer modules', () => {
    const files = [
      'src/services/thermalPrinterConfigService.ts',
      'src/services/thermalFontService.ts',
      'src/styles/thermal-print.css',
    ];
    for (const rel of files) {
      const text = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8').toLowerCase();
      expect(text).not.toContain('epson');
      expect(text).not.toContain('u220');
      expect(text).not.toContain('zebra');
      expect(text).not.toContain('gc420');
      expect(text).not.toContain('direction: rtl');
      expect(text).not.toContain('noto naskh');
    }
  });
});

describe('ReceiptView thermal rendering & browser printing', () => {
  it('renders UPPERCASE English names, preserved Nepali conjuncts, long names, and long 25-item bills', () => {
    const longItems = Array.from({ length: 25 }, (_, i) => ({
      id: `item-${i + 1}`,
      nameEn:
        i === 0
          ? 'Premium Organic Extra Long Grain Himalayan Basmati Rice Family Pack'
          : `Grocery Item ${i + 1}`,
      nameNe:
        i === 0
          ? 'उत्कृष्ट स्वास्थ्य प्रक्रिया कृष्ण ज्ञानेश्वर बासमती चामल'
          : `सामान ${i + 1}`,
      quantity: 1,
      quantityUnit: 'KG' as const,
      rate: 100,
      rateUnit: 'KG' as const,
      amount: 100,
    }));

    const bill = makeBill({ items: longItems, subtotal: 2500, total: 2500 });
    const { container } = render(
      <ReceiptView bill={bill} settings={makeSettings()} paperSize="58mm" />,
    );

    const receipt = screen.getByTestId('receipt-view');
    expect(receipt).toHaveAttribute('data-paper', '58mm');
    expect(receipt.className).toContain('thermal-receipt');

    const enNames = container.querySelectorAll('.product-name-en');
    const neNames = container.querySelectorAll('.product-name-ne');
    expect(enNames.length).toBeGreaterThanOrEqual(25);
    expect(neNames.length).toBeGreaterThanOrEqual(25);

    expect(enNames[0].textContent).toBe(
      'PREMIUM ORGANIC EXTRA LONG GRAIN HIMALAYAN BASMATI RICE FAMILY PACK',
    );
    const neTexts = Array.from(neNames).map((el) => el.textContent ?? '');
    expect(neTexts).toContain('मेरो किराना पसल');
    expect(neTexts).toContain(
      'उत्कृष्ट स्वास्थ्य प्रक्रिया कृष्ण ज्ञानेश्वर बासमती चामल',
    );
    expect(receipt.textContent).toContain('Thank you & visit again');
    expect(receipt.textContent).toContain('NPR');
  });

  it('displays Buyer Shop PAN/VAT separately from fixed seller PAN and shows Proprietor Name (no duplicate top PAN/Currency) on A4', () => {
    const settings = makeSettings({
      panVatNumber: '601234567',
      proprietorName: 'Ram Bahadur Thapa',
    });
    const bill = makeBill({
      customerName: 'Sita Kirana Suppliers',
      customerPhone: '9801234567',
      customerPanVat: '301234567',
    });

    const { rerender } = render(
      <ReceiptView bill={bill} settings={settings} paperSize="A4" />,
    );
    const a4Receipt = screen.getByTestId('receipt-view');
    const a4TopProp = screen.getByTestId('a4-top-proprietor');
    expect(a4TopProp).toBeInTheDocument();
    expect(a4TopProp.textContent).toContain('प्रोप्राइटर / Prop.: Ram Bahadur Thapa');
    expect(a4TopProp.textContent).not.toContain('601234567');
    expect(a4Receipt.textContent).not.toContain('मुद्रा / Currency');
    expect(a4Receipt.textContent).not.toContain('PAN/VAT / पान:');

    const a4BuyerPan = screen.getByTestId('a4-buyer-pan-row');
    expect(a4BuyerPan).toBeInTheDocument();
    expect(a4BuyerPan.textContent).toContain('301234567');
    const panBoxes = screen.getByLabelText('PAN Number Boxes');
    expect(panBoxes.textContent).toBe('6६0०1१2२3३4४5५6६7७');

    // When proprietorName is empty, top-right still shows Proprietor label (not Currency or duplicate PAN)
    rerender(
      <ReceiptView
        bill={bill}
        settings={makeSettings({ panVatNumber: '601234567', proprietorName: '' })}
        paperSize="A4"
      />,
    );
    expect(screen.getByTestId('a4-top-proprietor').textContent).toContain('प्रोप्राइटर / Prop.: —');
    expect(screen.getByTestId('receipt-view').textContent).not.toContain('मुद्रा / Currency');
    expect(screen.getByTestId('receipt-view').textContent).not.toContain('PAN/VAT / पान:');

    rerender(<ReceiptView bill={bill} settings={settings} paperSize="58mm" />);
    const thermal = screen.getByTestId('receipt-view');
    expect(thermal.textContent).toContain('601234567');
    expect(thermal.textContent).toContain('प्रोप्राइटर / Prop.: Ram Bahadur Thapa');
    expect(thermal.textContent).toContain('Buyer PAN / पान:');
    expect(thermal.textContent).toContain('301234567');
  });

  it('applies dynamic @page margins from saved thermal settings during browser printing', async () => {
    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', {
      value: printSpy,
      configurable: true,
      writable: true,
    });

    saveThermalPrinterSettings({
      paperWidthMm: 58,
      marginTopMm: 2,
      marginRightMm: 1.5,
      marginBottomMm: 2.5,
      marginLeftMm: 1.2,
    });

    const res = await printBill(makeBill(), makeSettings());
    expect(res.success).toBe(true);
    expect(printSpy).toHaveBeenCalledTimes(1);
    const styleEl = document.getElementById('kirana-dynamic-page-style');
    expect(styleEl?.textContent).toContain('size: 58mm auto');
    expect(styleEl?.textContent).toContain('margin: 2mm 1.5mm 2.5mm 1.2mm');
  });

  it('renders dedicated Thermal Printer Settings UI, comparison preview toggle, save, and restore defaults', async () => {
    const onSettingsSaved = vi.fn();
    const onNavigate = vi.fn();

    render(
      <I18nProvider>
        <PrinterSettingsPage
          settings={makeSettings()}
          onSettingsSaved={onSettingsSaved}
          onNavigate={onNavigate}
        />
      </I18nProvider>,
    );

    expect(screen.getByTestId('thermal-printer-settings-section')).toBeInTheDocument();
    expect(screen.getByTestId('thermal-font-family')).toHaveValue('Verdana');
    expect(screen.getByTestId('thermal-font-size')).toHaveValue('14');

    // Toggle 58mm vs 80mm comparison preview
    fireEvent.click(screen.getByTestId('toggle-compare-thermal-preview'));
    expect(screen.getByTestId('thermal-comparison-preview')).toBeInTheDocument();

    // Change font, size, weight, alignment, save
    fireEvent.change(screen.getByTestId('thermal-font-family'), {
      target: { value: 'Arial' },
    });
    fireEvent.change(screen.getByTestId('thermal-font-size'), {
      target: { value: '16' },
    });
    fireEvent.click(screen.getByTestId('thermal-weight-bold'));
    fireEvent.click(screen.getByTestId('thermal-align-center'));
    fireEvent.click(screen.getByTestId('save-printer-settings-btn'));

    await waitFor(() => {
      expect(onSettingsSaved).toHaveBeenCalledTimes(1);
    });
    expect(loadThermalPrinterSettings().fontFamily).toBe('Arial');
    expect(loadThermalPrinterSettings().fontSizePx).toBe(16);
    expect(loadThermalPrinterSettings().fontWeight).toBe(700);
    expect(loadThermalPrinterSettings().alignment).toBe('center');

    // Restore defaults
    fireEvent.click(screen.getByTestId('restore-thermal-defaults-btn'));
    expect(loadThermalPrinterSettings()).toEqual(THERMAL_PRINTER_DEFAULTS);
    expect(screen.getByTestId('thermal-font-family')).toHaveValue('Verdana');
    expect(screen.getByTestId('thermal-font-size')).toHaveValue('14');
  });
});
