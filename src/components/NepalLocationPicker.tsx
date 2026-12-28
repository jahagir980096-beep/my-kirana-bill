import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, MapPin, Check } from 'lucide-react';
import {
  NEPAL_PROVINCES,
  formatNepalAddress,
  getDistrictById,
  getDistrictsByProvince,
  getLocalLevelById,
  getLocalLevelsByDistrict,
  getProvinceById,
} from '../data/nepalLocations';
import { useI18n } from '../i18n/I18nContext';
import { tr } from './uiHelpers';
import { toNepaliDigits } from '../utils/formatters';
import { transliterateToNepali } from '../utils/transliterate';

interface NepalLocationPickerProps {
  onApply: (addressEn: string, addressNe: string) => void;
  defaultOpen?: boolean;
}

export function NepalLocationPicker({
  onApply,
  defaultOpen = false,
}: NepalLocationPickerProps) {
  const { language } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const [provinceId, setProvinceId] = useState<string>('');
  const [districtId, setDistrictId] = useState<string>('');
  const [localLevelId, setLocalLevelId] = useState<string>('');
  const [ward, setWard] = useState<string>('');
  const [toleEn, setToleEn] = useState<string>('');
  const [toleNe, setToleNe] = useState<string>('');
  const [toleNeManual, setToleNeManual] = useState(false);
  const [includeProvince, setIncludeProvince] = useState(false);
  const [appliedFlash, setAppliedFlash] = useState(false);

  const selectedProvince = getProvinceById(Number(provinceId) || null);
  const districts = useMemo(
    () => getDistrictsByProvince(Number(provinceId) || null),
    [provinceId],
  );
  const selectedDistrict = getDistrictById(Number(districtId) || null);
  const localLevels = useMemo(
    () => getLocalLevelsByDistrict(Number(districtId) || null),
    [districtId],
  );
  const selectedLocalLevel = getLocalLevelById(Number(localLevelId) || null);

  const wardOptions = useMemo(() => {
    const count = selectedLocalLevel?.wardsCount ?? 0;
    return Array.from({ length: count }, (_, idx) => idx + 1);
  }, [selectedLocalLevel]);

  const preview = useMemo(
    () =>
      formatNepalAddress({
        province: selectedProvince,
        district: selectedDistrict,
        localLevel: selectedLocalLevel,
        ward: ward ? Number(ward) : null,
        toleEn,
        toleNe,
        includeProvince,
      }),
    [selectedProvince, selectedDistrict, selectedLocalLevel, ward, toleEn, toleNe, includeProvince],
  );

  const canApply = Boolean(preview.addressEn || preview.addressNe);

  const handleProvinceChange = (nextId: string) => {
    setProvinceId(nextId);
    setDistrictId('');
    setLocalLevelId('');
    setWard('');
  };

  const handleDistrictChange = (nextId: string) => {
    setDistrictId(nextId);
    setLocalLevelId('');
    setWard('');
  };

  const handleLocalLevelChange = (nextId: string) => {
    setLocalLevelId(nextId);
    setWard('');
  };

  const handleToleEnChange = (val: string) => {
    setToleEn(val);
    if (!toleNeManual) {
      setToleNe(transliterateToNepali(val));
    }
  };

  const handleToleNeChange = (val: string) => {
    setToleNe(val);
    setToleNeManual(val.trim().length > 0);
  };

  const handleApply = () => {
    if (!canApply) return;
    onApply(preview.addressEn, preview.addressNe);
    setAppliedFlash(true);
    window.setTimeout(() => setAppliedFlash(false), 1800);
  };

  const handleReset = () => {
    setProvinceId('');
    setDistrictId('');
    setLocalLevelId('');
    setWard('');
    setToleEn('');
    setToleNe('');
    setToleNeManual(false);
    setIncludeProvince(false);
  };

  return (
    <div
      className="rounded-xl border border-green-200 bg-green-50/50 overflow-hidden"
      data-testid="nepal-location-picker"
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        data-testid="toggle-nepal-location-picker"
        aria-expanded={open}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-green-100/60 transition-colors"
      >
        <span className="inline-flex items-center gap-2 text-xs font-extrabold text-green-900">
          <MapPin className="w-4 h-4 text-green-700 shrink-0" />
          <span>
            {tr(
              language,
              'Select Nepal Address (Province → District → Palika → Ward)',
              'नेपाल ठेगाना छान्नुहोस् (प्रदेश → जिल्ला → पालिका → वडा)',
            )}
          </span>
        </span>
        {open ? (
          <ChevronUp className="w-4 h-4 text-green-800 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-green-800 shrink-0" />
        )}
      </button>

      {open && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-green-200/80 space-y-3 bg-white">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Province */}
            <div>
              <label
                htmlFor="np-province-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1"
              >
                {tr(language, 'Province (प्रदेश)', 'प्रदेश')}
              </label>
              <select
                id="np-province-select"
                data-testid="np-province-select"
                value={provinceId}
                onChange={(e) => handleProvinceChange(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base bg-white"
              >
                <option value="">
                  {tr(language, '-- Select Province --', '-- प्रदेश छान्नुहोस् --')}
                </option>
                {NEPAL_PROVINCES.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.nameNe} — {p.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* District */}
            <div>
              <label
                htmlFor="np-district-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1"
              >
                {tr(language, 'District (जिल्ला)', 'जिल्ला')}
              </label>
              <select
                id="np-district-select"
                data-testid="np-district-select"
                value={districtId}
                onChange={(e) => handleDistrictChange(e.target.value)}
                disabled={!selectedProvince}
                className="w-full min-h-[44px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base bg-white disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="">
                  {selectedProvince
                    ? tr(language, '-- Select District --', '-- जिल्ला छान्नुहोस् --')
                    : tr(language, 'Select province first', 'पहिला प्रदेश छान्नुहोस्')}
                </option>
                {districts.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.nameNe} — {d.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Local Level (Gaunpalika / Nagarpalika / Upamahanagarpalika / Mahanagarpalika) */}
            <div className="sm:col-span-2">
              <label
                htmlFor="np-local-level-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1"
              >
                {tr(
                  language,
                  'Municipality / Rural Municipality (पालिका)',
                  'गाउँपालिका / नगरपालिका',
                )}
              </label>
              <select
                id="np-local-level-select"
                data-testid="np-local-level-select"
                value={localLevelId}
                onChange={(e) => handleLocalLevelChange(e.target.value)}
                disabled={!selectedDistrict}
                className="w-full min-h-[44px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base bg-white disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="">
                  {selectedDistrict
                    ? tr(
                        language,
                        '-- Select Municipality / Gaunpalika --',
                        '-- गाउँपालिका / नगरपालिका छान्नुहोस् --',
                      )
                    : tr(language, 'Select district first', 'पहिला जिल्ला छान्नुहोस्')}
                </option>
                {localLevels.map((ll) => (
                  <option key={ll.id} value={String(ll.id)}>
                    {ll.fullNameNe} — {ll.fullNameEn} ({ll.wardsCount}{' '}
                    {tr(language, 'wards', 'वडा')})
                  </option>
                ))}
              </select>
            </div>

            {/* Ward */}
            <div>
              <label
                htmlFor="np-ward-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1"
              >
                {tr(language, 'Ward No. (वडा नं.)', 'वडा नं.')}
              </label>
              <select
                id="np-ward-select"
                data-testid="np-ward-select"
                value={ward}
                onChange={(e) => setWard(e.target.value)}
                disabled={!selectedLocalLevel}
                className="w-full min-h-[44px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base bg-white disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="">
                  {selectedLocalLevel
                    ? tr(language, '-- Optional Ward --', '-- वडा छान्नुहोस् (ऐच्छिक) --')
                    : tr(language, 'Select palika first', 'पहिला पालिका छान्नुहोस्')}
                </option>
                {wardOptions.map((w) => (
                  <option key={w} value={String(w)}>
                    {tr(language, `Ward ${w}`, `वडा नं. ${toNepaliDigits(w)}`)}
                  </option>
                ))}
              </select>
            </div>

            {/* Include Province toggle */}
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeProvince}
                  onChange={(e) => setIncludeProvince(e.target.checked)}
                  className="w-4 h-4 accent-green-700"
                />
                {tr(
                  language,
                  'Also include Province name on bill',
                  'बिलमा प्रदेशको नाम पनि राख्नुहोस्',
                )}
              </label>
            </div>

            {/* Tole / Chowk / Market */}
            <div>
              <label
                htmlFor="np-tole-en"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1"
              >
                {tr(language, 'Tole / Chowk / Bazar (English)', 'टोल / चोक / बजार (अंग्रेजी)')}
              </label>
              <input
                id="np-tole-en"
                data-testid="np-tole-en"
                type="text"
                value={toleEn}
                onChange={(e) => handleToleEnChange(e.target.value)}
                placeholder="e.g. Bhantabari"
                className="w-full min-h-[44px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
              />
            </div>

            <div>
              <label
                htmlFor="np-tole-ne"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1"
              >
                {tr(language, 'Tole / Chowk / Bazar (नेपाली)', 'टोल / चोक / बजार (नेपाली)')}
              </label>
              <input
                id="np-tole-ne"
                data-testid="np-tole-ne"
                type="text"
                value={toleNe}
                onChange={(e) => handleToleNeChange(e.target.value)}
                placeholder="भान्टाबारी"
                className="w-full min-h-[44px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
              />
            </div>
          </div>

          {canApply && (
            <div
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-0.5"
              data-testid="np-location-preview"
            >
              <div className="text-slate-700">
                <span className="font-bold text-slate-500">EN:</span> {preview.addressEn}
              </div>
              <div className="text-slate-900 font-semibold">
                <span className="font-bold text-slate-500">नेपाली:</span> {preview.addressNe}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleReset}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 px-2 py-1"
            >
              {tr(language, 'Clear Selection', 'खाली गर्नुहोस्')}
            </button>

            <button
              type="button"
              onClick={handleApply}
              disabled={!canApply}
              data-testid="apply-nepal-location-btn"
              className="min-h-[40px] px-4 rounded-xl bg-green-700 hover:bg-green-800 disabled:bg-slate-300 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
            >
              {appliedFlash ? (
                <>
                  <Check className="w-4 h-4" />
                  {tr(language, 'Applied!', 'राखियो!')}
                </>
              ) : (
                tr(language, 'Apply to Shop Address', 'पसल ठेगानामा राख्नुहोस्')
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
