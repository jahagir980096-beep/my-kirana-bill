import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { transliterateToNepali, containsDevanagari } from '../utils/transliterate';
import { App } from '../App';
import { I18nProvider } from '../i18n/I18nContext';
import { resetDatabaseForTests, getShopSettings } from '../db/database';

describe('Offline English → Nepali Transliteration', () => {
  it('converts common Nepal shop names accurately', () => {
    expect(transliterateToNepali('My Kirana Store')).toBe('माई किराना स्टोर');
    expect(transliterateToNepali('Shree Ram Kirana Pasal')).toBe('श्री राम किराना पसल');
    expect(transliterateToNepali('Mahalaxmi General Store')).toBe('महालक्ष्मी जनरल स्टोर');
  });

  it('converts Nepal cities and addresses accurately while keeping numbers/punctuation', () => {
    expect(transliterateToNepali('Kathmandu, Nepal')).toBe('काठमाडौँ, नेपाल');
    expect(transliterateToNepali('New Road, Pokhara')).toBe('न्यूरोड, पोखरा');
    expect(transliterateToNepali('Hetauda-4, Makwanpur')).toBe('हेटौँडा-4, मकवानपुर');
    expect(transliterateToNepali('Birgunj, Parsa')).toBe('वीरगञ्ज, पर्सा');
    expect(transliterateToNepali('Bhantabari')).toBe('भान्टाबारी');
    expect(transliterateToNepali('Bhantabari, Sunsari')).toBe('भान्टाबारी, सुनसरी');
    expect(transliterateToNepali('Bhanta Bari')).toBe('भान्टाबारी');
  });

  it('converts grocery items and handles phonetic fallback for unknown names', () => {
    expect(transliterateToNepali('Rice')).toBe('चामल');
    expect(transliterateToNepali('Sugar')).toBe('चिनी');
    const custom = transliterateToNepali('Ramesh');
    expect(containsDevanagari(custom)).toBe(true);
  });

  it('preserves already-Devanagari text and empty strings', () => {
    expect(transliterateToNepali('किराना पसल')).toBe('किराना पसल');
    expect(transliterateToNepali('')).toBe('');
    expect(transliterateToNepali('   ')).toBe('');
  });
});

describe('Shop Settings Auto-Nepali UI', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await resetDatabaseForTests();
  });

  afterEach(async () => {
    cleanup();
    await resetDatabaseForTests();
  });

  it('auto-types Nepali shop name and Nepali address when typing English, and saves A4 paper size', async () => {
    render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    );

    const settingsBtn = await screen.findByTestId('shop-settings-button');
    fireEvent.click(settingsBtn);

    const shopNameEnInput = await screen.findByLabelText(/Shop Name \(English\)/i);
    const shopNameNeInput = screen.getByLabelText(/Shop Name \(नेपाली\)/i);
    const addressEnInput = screen.getByLabelText(/Address \(English\)/i);
    const addressNeInput = screen.getByLabelText(/Address \(नेपाली\)/i);

    fireEvent.change(shopNameEnInput, { target: { value: 'Shree Ganesh Kirana Store' } });
    expect(shopNameNeInput).toHaveValue('श्री गणेश किराना स्टोर');

    fireEvent.change(addressEnInput, { target: { value: 'New Road, Pokhara' } });
    expect(addressNeInput).toHaveValue('न्यूरोड, पोखरा');

    // Manual edit to Nepali name should not be overwritten by later English typing
    fireEvent.change(shopNameNeInput, { target: { value: 'मेरो विशेष पसल' } });
    fireEvent.change(shopNameEnInput, { target: { value: 'Shree Ganesh Mart' } });
    expect(shopNameNeInput).toHaveValue('मेरो विशेष पसल');

    // Verify A4 paper size persistence fix
    fireEvent.change(screen.getByLabelText(/Receipt Paper Size/i), {
      target: { value: 'A4' },
    });

    fireEvent.click(screen.getByTestId('save-shop-settings-btn'));

    await waitFor(async () => {
      const saved = await getShopSettings();
      expect(saved.shopNameEn).toBe('Shree Ganesh Mart');
      expect(saved.shopNameNe).toBe('मेरो विशेष पसल');
      expect(saved.address).toBe('New Road, Pokhara');
      expect(saved.addressNe).toBe('न्यूरोड, पोखरा');
      expect(saved.printer.paperSize).toBe('A4');
    });
  });

  it('auto-translates grocery names to Nepali inside the top Add Custom Item modal', async () => {
    const { CustomItemModal } = await import('../components/CustomItemModal');
    let submitted: { nameEn: string; nameNe: string } | null = null;

    expect(transliterateToNepali('Wai Wai Noodles')).toBe('वाई वाई चाउचाउ');
    expect(transliterateToNepali('Garam Masala')).toBe('गरम मसला');
    expect(transliterateToNepali('Mustard Oil')).toBe('तोरीको तेल');
    expect(transliterateToNepali('Coconut Oil')).toBe('नरिवलको तेल');
    expect(transliterateToNepali('Colgate Toothpaste')).toBe('कोल्गेट टुथपेस्ट');

    render(
      <I18nProvider>
        <CustomItemModal
          onConfirm={(line) => {
            submitted = { nameEn: line.nameEn, nameNe: line.nameNe };
          }}
          onClose={() => {}}
        />
      </I18nProvider>,
    );

    const nameEn = screen.getByTestId('custom-item-name');
    const nameNe = screen.getByTestId('custom-item-name-ne');

    fireEvent.change(nameEn, { target: { value: 'Wai Wai Noodles' } });
    expect(nameNe).toHaveValue('वाई वाई चाउचाउ');

    fireEvent.change(screen.getByTestId('custom-item-rate'), {
      target: { value: '25' },
    });
    fireEvent.click(screen.getByTestId('confirm-custom-item-btn'));

    expect(submitted).toEqual({
      nameEn: 'Wai Wai Noodles',
      nameNe: 'वाई वाई चाउचाउ',
    });
  });

  it('auto-calculates per-piece rate (580 ÷ 30 = 19.33) for Box items in CustomItemModal and ItemsPage', async () => {
    const { CustomItemModal } = await import('../components/CustomItemModal');
    const { ItemsPage } = await import('../pages/ItemsPage');

    // 1. CustomItemModal: Box @ 580 with 30 pcs -> auto 19.33/pc, editable to 25
    let confirmed: { quantityUnit: string; rate: number; rateUnit: string; amount: number } | null =
      null;
    const { unmount } = render(
      <I18nProvider>
        <CustomItemModal
          onConfirm={(line) => {
            confirmed = {
              quantityUnit: line.quantityUnit,
              rate: line.rate,
              rateUnit: line.rateUnit,
              amount: line.amount,
            };
          }}
          onClose={() => {}}
        />
      </I18nProvider>,
    );

    fireEvent.change(screen.getByTestId('custom-item-name'), {
      target: { value: 'Current Noodles' },
    });
    fireEvent.change(screen.getByTestId('custom-item-unit'), {
      target: { value: 'Box' },
    });
    fireEvent.change(screen.getByTestId('custom-item-rate'), {
      target: { value: '580' },
    });

    expect(screen.getByTestId('custom-auto-piece-rate')).toHaveTextContent('NPR 19.33/pc');

    // Switch to Piece -> rate input automatically fills 19.33
    fireEvent.click(screen.getByTestId('custom-sell-by-piece-btn'));
    expect(screen.getByTestId('custom-item-rate')).toHaveValue(19.33);

    // Override piece selling price to 25 freely
    fireEvent.change(screen.getByTestId('custom-item-rate'), {
      target: { value: '25' },
    });
    fireEvent.click(screen.getByTestId('confirm-custom-item-btn'));
    expect(confirmed).toEqual({
      quantityUnit: 'Piece',
      rate: 25,
      rateUnit: 'Piece',
      amount: 25,
    });
    unmount();

    // 2. ItemsPage: selecting Box defaults to 30 pcs and auto-fills 19.33 in Per Piece Rate
    render(
      <I18nProvider>
        <ItemsPage items={[]} onItemsChanged={() => {}} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('add-new-item-btn'));
    fireEvent.change(screen.getByLabelText(/Unit/i), { target: { value: 'Box' } });
    expect(screen.getByTestId('item-pieces-per-box')).toHaveValue(30);
    fireEvent.change(screen.getByLabelText(/Box Price/i), { target: { value: '580' } });
    expect(screen.getByTestId('item-piece-price')).toHaveValue(19.33);
    expect(screen.getByTestId('item-auto-piece-summary')).toHaveTextContent('NPR 19.33');
  });

  it('calculates Wholesale vs Retail profit (cost 490, box 500, 30 pcs, retail 20) and toggles cleanly in SmartWeightModal', async () => {
    const { ItemsPage } = await import('../pages/ItemsPage');
    const { SmartWeightModal } = await import('../components/SmartWeightModal');

    // 1. ItemsPage profit breakdown
    const { unmount } = render(
      <I18nProvider>
        <ItemsPage items={[]} onItemsChanged={() => {}} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('add-new-item-btn'));
    fireEvent.change(screen.getByLabelText(/Unit/i), { target: { value: 'Box' } });
    fireEvent.change(screen.getByLabelText(/Box Price/i), { target: { value: '500' } });
    expect(screen.getByTestId('item-piece-price')).toHaveValue(16.67);
    fireEvent.change(screen.getByTestId('item-piece-price'), { target: { value: '20' } });
    fireEvent.change(screen.getByTestId('item-cost-price'), { target: { value: '490' } });

    const summary = screen.getByTestId('item-auto-piece-summary');
    expect(summary).toHaveTextContent('NPR 16.67');
    expect(summary).toHaveTextContent('NPR 600.00');
    expect(summary).toHaveTextContent('Retail Profit: +NPR 110.00');
    expect(summary).toHaveTextContent('Wholesale Profit: +NPR 10.00');
    unmount();

    // 2. SmartWeightModal 1-tap Wholesale (Box) vs Retail (Piece) vs Wholesale (Piece)
    const rumPum = {
      id: 'item-rumpum',
      nameEn: 'Rum Pum',
      nameNe: 'रमपम',
      price: 500,
      unit: 'Box' as const,
      piecesPerBox: 30,
      piecePrice: 20,
      costPrice: 490,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const onConfirm = vi.fn();
    render(
      <I18nProvider>
        <SmartWeightModal item={rumPum} onConfirm={onConfirm} onClose={() => {}} />
      </I18nProvider>,
    );

    // Default Wholesale Box: Rs. 500
    expect(screen.getByTestId('smart-calculated-amount')).toHaveTextContent('NPR 500.00');
    expect(screen.getByTestId('unit-toggle-Box')).toHaveTextContent('Wholesale (Box)');
    expect(screen.getByTestId('unit-toggle-Piece')).toHaveTextContent('Retail (Piece)');

    // Switch to Retail Piece: defaults to Rs. 20/pc
    fireEvent.click(screen.getByTestId('unit-toggle-Piece'));
    expect(screen.getByTestId('smart-rate-input')).toHaveValue(20);
    expect(screen.getByTestId('smart-calculated-amount')).toHaveTextContent('NPR 20.00');

    // 1-tap Wholesale per-pc preset: Rs. 16.67/pc
    fireEvent.click(screen.getByTestId('rate-preset-wholesale'));
    expect(screen.getByTestId('smart-rate-input')).toHaveValue(16.67);
    expect(screen.getByTestId('smart-calculated-amount')).toHaveTextContent('NPR 16.67');

    // Switch back to Retail preset: Rs. 20/pc
    fireEvent.click(screen.getByTestId('rate-preset-retail'));
    expect(screen.getByTestId('smart-rate-input')).toHaveValue(20);
    expect(screen.getByTestId('smart-calculated-amount')).toHaveTextContent('NPR 20.00');

    // Switch back to Wholesale Box: Rs. 500
    fireEvent.click(screen.getByTestId('unit-toggle-Box'));
    expect(screen.getByTestId('smart-rate-input')).toHaveValue(500);
    expect(screen.getByTestId('smart-calculated-amount')).toHaveTextContent('NPR 500.00');
  });

  it('toggles 13% VAT default ON and back OFF reliably with instant auto-save', async () => {
    const { ShopSettingsPage } = await import('../pages/ShopSettingsPage');
    const initial = await getShopSettings();
    let currentSettings = initial;

    const { rerender } = render(
      <I18nProvider>
        <ShopSettingsPage
          settings={currentSettings}
          onSettingsSaved={(updated) => {
            currentSettings = updated;
          }}
          onDataRestored={() => {}}
          onNavigate={() => {}}
        />
      </I18nProvider>,
    );

    const vatSwitch = screen.getByTestId('default-vat-toggle');
    expect(vatSwitch).toHaveAttribute('aria-checked', 'false');

    // Toggle ON
    fireEvent.click(vatSwitch);
    await waitFor(async () => {
      const saved = await getShopSettings();
      expect(saved.defaultVatEnabled).toBe(true);
    });

    // Re-render with updated settings prop (just like App.tsx does)
    rerender(
      <I18nProvider>
        <ShopSettingsPage
          settings={currentSettings}
          onSettingsSaved={(updated) => {
            currentSettings = updated;
          }}
          onDataRestored={() => {}}
          onNavigate={() => {}}
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId('default-vat-toggle')).toHaveAttribute('aria-checked', 'true');

    // Toggle back OFF — must NOT snap back to true
    fireEvent.click(screen.getByTestId('default-vat-toggle'));
    await waitFor(async () => {
      const saved = await getShopSettings();
      expect(Boolean(saved.defaultVatEnabled)).toBe(false);
    });

    rerender(
      <I18nProvider>
        <ShopSettingsPage
          settings={currentSettings}
          onSettingsSaved={(updated) => {
            currentSettings = updated;
          }}
          onDataRestored={() => {}}
          onNavigate={() => {}}
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId('default-vat-toggle')).toHaveAttribute('aria-checked', 'false');
  });
});

