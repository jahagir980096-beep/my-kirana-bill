import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  NEPAL_DISTRICTS,
  NEPAL_LOCAL_LEVELS,
  NEPAL_PROVINCES,
  formatNepalAddress,
  getDistrictsByProvince,
  getLocalLevelsByDistrict,
} from '../data/nepalLocations';
import { NepalLocationPicker } from '../components/NepalLocationPicker';
import { I18nProvider } from '../i18n/I18nContext';

describe('Offline Nepal Administrative Locations Data', () => {
  it('contains all 7 provinces, 77 districts, 753 local levels, and 6743 wards', () => {
    expect(NEPAL_PROVINCES).toHaveLength(7);
    expect(NEPAL_DISTRICTS).toHaveLength(77);
    expect(NEPAL_LOCAL_LEVELS).toHaveLength(753);

    const totalWards = NEPAL_LOCAL_LEVELS.reduce((sum, ll) => sum + ll.wardsCount, 0);
    expect(totalWards).toBe(6743);

    // Every local level must have non-empty English and Nepali names
    for (const ll of NEPAL_LOCAL_LEVELS) {
      expect(ll.nameEn.trim().length).toBeGreaterThan(0);
      expect(ll.nameNe.trim().length).toBeGreaterThan(0);
      expect(ll.wardsCount).toBeGreaterThan(0);
    }
  });

  it('cascades Koshi Province -> Sunsari -> Koshi Rural Municipality (8 wards) accurately', () => {
    const koshiProvince = NEPAL_PROVINCES.find((p) => p.nameEn === 'Koshi Province');
    expect(koshiProvince?.nameNe).toBe('कोशी प्रदेश');

    const districts = getDistrictsByProvince(koshiProvince!.id);
    const sunsari = districts.find((d) => d.nameEn === 'Sunsari');
    expect(sunsari?.nameNe).toBe('सुनसरी');

    const palikas = getLocalLevelsByDistrict(sunsari!.id);
    const koshiGaunpalika = palikas.find((l) => l.nameEn === 'Koshi');
    expect(koshiGaunpalika?.fullNameEn).toBe('Koshi Rural Municipality');
    expect(koshiGaunpalika?.fullNameNe).toBe('कोशी गाउँपालिका');
    expect(koshiGaunpalika?.wardsCount).toBe(8);

    const formatted = formatNepalAddress({
      province: koshiProvince,
      district: sunsari,
      localLevel: koshiGaunpalika,
      ward: 8,
      toleEn: 'Bhantabari',
    });
    expect(formatted.addressEn).toBe('Bhantabari, Koshi Rural Municipality-8, Sunsari');
    expect(formatted.addressNe).toBe('भान्टाबारी, कोशी गाउँपालिका-८, सुनसरी');
  });
});

describe('NepalLocationPicker UI', () => {
  afterEach(() => {
    cleanup();
  });

  it('lets user pick Province -> District -> Palika -> Ward -> Tole and applies both EN & Nepali addresses', () => {
    const onApply = vi.fn();
    render(
      <I18nProvider>
        <NepalLocationPicker onApply={onApply} />
      </I18nProvider>,
    );

    // Expand picker
    fireEvent.click(screen.getByTestId('toggle-nepal-location-picker'));

    // 1. Koshi Province (id = 1)
    fireEvent.change(screen.getByTestId('np-province-select'), { target: { value: '1' } });

    // 2. Sunsari (id = 11)
    fireEvent.change(screen.getByTestId('np-district-select'), { target: { value: '11' } });

    // 3. Koshi Rural Municipality (id = 109)
    fireEvent.change(screen.getByTestId('np-local-level-select'), { target: { value: '109' } });

    // 4. Ward 8
    fireEvent.change(screen.getByTestId('np-ward-select'), { target: { value: '8' } });

    // 5. Tole: Bhantabari -> auto भान्टाबारी
    fireEvent.change(screen.getByTestId('np-tole-en'), { target: { value: 'Bhantabari' } });
    expect(screen.getByTestId('np-tole-ne')).toHaveValue('भान्टाबारी');

    expect(screen.getByTestId('np-location-preview')).toHaveTextContent(
      'भान्टाबारी, कोशी गाउँपालिका-८, सुनसरी',
    );

    fireEvent.click(screen.getByTestId('apply-nepal-location-btn'));
    expect(onApply).toHaveBeenCalledWith(
      'Bhantabari, Koshi Rural Municipality-8, Sunsari',
      'भान्टाबारी, कोशी गाउँपालिका-८, सुनसरी',
    );
  });
});
