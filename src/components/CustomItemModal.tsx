import React, { useMemo, useState } from 'react';
import { Plus, Sparkles, X } from 'lucide-react';
import type { BillLineItem, UnitType } from '../types';
import { useI18n } from '../i18n/I18nContext';
import {
  calculateBoxPieceRate,
  calculateLineAmount,
  getCompatibleUnits,
} from '../utils/calculator';
import { formatNPR, formatRsNe, formatUnitLabel } from '../utils/formatters';
import { containsDevanagari, transliterateToNepali } from '../utils/transliterate';
import { ALL_UNITS, generateTempId, tr } from './uiHelpers';

export interface CustomItemCatalogDraft {
  nameEn: string;
  nameNe: string;
  price: number;
  unit: UnitType;
  piecesPerBox?: number;
  piecePrice?: number;
}

interface CustomItemModalProps {
  initialName?: string;
  onConfirm: (line: BillLineItem, catalogDraft?: CustomItemCatalogDraft) => void;
  onClose: () => void;
}

export const CustomItemModal: React.FC<CustomItemModalProps> = ({
  initialName = '',
  onConfirm,
  onClose,
}) => {
  const { language } = useI18n();
  const [itemName, setItemName] = useState(initialName);
  const [itemNameNe, setItemNameNe] = useState(() => {
    const trimmed = initialName.trim();
    if (!trimmed) return '';
    return containsDevanagari(trimmed) && !/[a-zA-Z]/.test(trimmed)
      ? trimmed
      : transliterateToNepali(trimmed);
  });
  const [nameNeManual, setNameNeManual] = useState(false);
  const [quantityInput, setQuantityInput] = useState('1');
  const [quantityUnit, setQuantityUnit] = useState<UnitType>('Piece');
  const [rateInput, setRateInput] = useState('');
  const [rateUnit, setRateUnit] = useState<UnitType>('Piece');
  const [piecesPerBoxInput, setPiecesPerBoxInput] = useState('30');
  const [lastBoxRate, setLastBoxRate] = useState<number>(0);
  const [boxContextActive, setBoxContextActive] = useState(false);
  const [saveToCatalog, setSaveToCatalog] = useState(true);

  const parsedQty = Number.parseFloat(quantityInput);
  const parsedRate = Number.parseFloat(rateInput);
  const parsedPpb = Number.parseFloat(piecesPerBoxInput);
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0;
  const validRate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 0;
  const validPpb = Number.isFinite(parsedPpb) && parsedPpb > 0 ? Math.round(parsedPpb) : 0;

  const isBoxMode = quantityUnit === 'Box' || rateUnit === 'Box' || boxContextActive;
  const effectiveBoxRate = rateUnit === 'Box' ? validRate : lastBoxRate;
  const compatibleRateUnits = useMemo(
    () => getCompatibleUnits(quantityUnit),
    [quantityUnit],
  );

  const autoPieceCost = useMemo(() => {
    if (effectiveBoxRate > 0 && validPpb > 0) {
      return calculateBoxPieceRate(effectiveBoxRate, validPpb);
    }
    return 0;
  }, [effectiveBoxRate, validPpb]);

  const handleItemNameChange = (value: string) => {
    setItemName(value);
    if (!nameNeManual) {
      if (!value.trim()) {
        setItemNameNe('');
      } else if (containsDevanagari(value) && !/[a-zA-Z]/.test(value)) {
        setItemNameNe(value);
      } else {
        setItemNameNe(transliterateToNepali(value));
      }
    }
  };

  const handleItemNameNeChange = (value: string) => {
    setItemNameNe(value);
    setNameNeManual(value.trim().length > 0);
  };

  const handleConvertNow = () => {
    setItemNameNe(transliterateToNepali(itemName));
    setNameNeManual(false);
  };

  const switchToPieceFromBox = () => {
    const boxAmt = rateUnit === 'Box' && validRate > 0 ? validRate : lastBoxRate;
    if (boxAmt > 0) {
      setLastBoxRate(boxAmt);
      setBoxContextActive(true);
    }
    setQuantityUnit('Piece');
    setRateUnit('Piece');
    if (boxAmt > 0 && validPpb > 0) {
      setRateInput(String(calculateBoxPieceRate(boxAmt, validPpb)));
    }
  };

  const switchToBoxMode = () => {
    setBoxContextActive(true);
    setQuantityUnit('Box');
    setRateUnit('Box');
    if (lastBoxRate > 0 && rateUnit !== 'Box') {
      setRateInput(String(lastBoxRate));
    }
  };

  const handleQuantityUnitChange = (nextUnit: UnitType) => {
    const prevQtyUnit = quantityUnit;
    if (nextUnit === 'Box') {
      switchToBoxMode();
      return;
    }
    if (nextUnit === 'Piece' && (prevQtyUnit === 'Box' || rateUnit === 'Box' || boxContextActive)) {
      switchToPieceFromBox();
      return;
    }
    setBoxContextActive(false);
    setQuantityUnit(nextUnit);
    const compatible = getCompatibleUnits(nextUnit);
    if (!compatible.includes(rateUnit)) {
      if (nextUnit === 'Gram') setRateUnit('KG');
      else if (nextUnit === 'ML') setRateUnit('Liter');
      else setRateUnit(nextUnit);
    }
  };

  const handleRateChange = (val: string) => {
    setRateInput(val);
    if (rateUnit === 'Box') {
      const parsed = Number.parseFloat(val);
      if (Number.isFinite(parsed) && parsed > 0) {
        setLastBoxRate(parsed);
      }
    }
  };

  const handlePiecesPerBoxChange = (val: string) => {
    setPiecesPerBoxInput(val);
    // If currently selling by Piece converted from Box, auto-update piece rate live!
    if (boxContextActive && rateUnit === 'Piece' && lastBoxRate > 0) {
      const nextPpb = Number.parseFloat(val);
      if (Number.isFinite(nextPpb) && nextPpb > 0) {
        setRateInput(String(calculateBoxPieceRate(lastBoxRate, Math.round(nextPpb))));
      }
    }
  };

  const calculatedAmount = useMemo(() => {
    if (validQty <= 0 || validRate <= 0) return 0;
    try {
      return calculateLineAmount(validQty, quantityUnit, validRate, rateUnit, validPpb);
    } catch {
      return 0;
    }
  }, [validQty, quantityUnit, validRate, rateUnit, validPpb]);

  const needsPpb =
    (quantityUnit === 'Piece' && rateUnit === 'Box') ||
    (quantityUnit === 'Box' && rateUnit === 'Piece');

  const canSubmit =
    itemName.trim().length > 0 &&
    validQty > 0 &&
    validRate > 0 &&
    (!needsPpb || validPpb > 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const trimmedEn = itemName.trim();
    const resolvedNe = itemNameNe.trim() || transliterateToNepali(trimmedEn) || trimmedEn;
    const line: BillLineItem = {
      id: generateTempId('custom'),
      nameEn: trimmedEn,
      nameNe: resolvedNe,
      quantity: validQty,
      quantityUnit,
      rate: validRate,
      rateUnit,
      ...(isBoxMode && validPpb > 0 ? { piecesPerBox: validPpb } : {}),
      amount: calculatedAmount,
      isCustom: true,
    };

    const catalogDraft: CustomItemCatalogDraft | undefined = saveToCatalog
      ? isBoxMode && effectiveBoxRate > 0 && validPpb > 0
        ? {
            nameEn: trimmedEn,
            nameNe: resolvedNe,
            price: effectiveBoxRate,
            unit: 'Box',
            piecesPerBox: validPpb,
            piecePrice:
              rateUnit === 'Piece'
                ? validRate
                : autoPieceCost > 0
                  ? autoPieceCost
                  : undefined,
          }
        : {
            nameEn: trimmedEn,
            nameNe: resolvedNe,
            price: validRate,
            unit: rateUnit,
            ...(rateUnit === 'Box' && validPpb > 0
              ? {
                  piecesPerBox: validPpb,
                  piecePrice: autoPieceCost > 0 ? autoPieceCost : undefined,
                }
              : {}),
          }
      : undefined;

    onConfirm(line, catalogDraft);
  };

  return (
    <div
      className="mobile-modal-backdrop bg-slate-900/60 flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tr(language, 'Add Custom Item', 'अन्य वस्तु थप्नुहोस्')}
    >
      <div className="mobile-modal-sheet bg-white w-full sm:max-w-md rounded-2xl shadow-xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-3.5 py-2.5 sm:px-4 sm:py-3.5 bg-green-50 border-b border-green-100">
          <h2 className="font-bold text-slate-900 text-base sm:text-lg">
            {tr(language, 'Add Custom Item', 'अन्य वस्तु थप्नुहोस्')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(language, 'Close', 'बन्द गर्नुहोस्')}
            className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mobile-modal-scroll flex-1 min-h-0 p-3 sm:p-4 space-y-3 sm:space-y-4">
          <div>
            <label
              htmlFor="custom-item-name"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
            >
              {tr(language, 'Item Name (English)', 'वस्तुको नाम (अंग्रेजी)')} *
            </label>
            <input
              id="custom-item-name"
              data-testid="custom-item-name"
              type="text"
              value={itemName}
              onChange={(e) => handleItemNameChange(e.target.value)}
              placeholder={tr(language, 'e.g. Current Noodles, Rum Pum, Wai Wai', 'जस्तै: Current Noodles, Rum Pum, Wai Wai')}
              className="w-full min-h-[48px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-medium text-slate-900"
              required
              autoFocus
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="custom-item-name-ne"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600"
              >
                {tr(language, 'Nepali Name (Auto नेपाली)', 'नेपाली नाम (स्वतः नेपाली)')}
              </label>
              <button
                type="button"
                onClick={handleConvertNow}
                data-testid="convert-custom-item-ne-btn"
                className="text-[11px] font-bold text-green-700 hover:text-green-900 inline-flex items-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {tr(language, 'Auto Nepali', 'नेपालीमा बदल्नुहोस्')}
              </button>
            </div>
            <input
              id="custom-item-name-ne"
              data-testid="custom-item-name-ne"
              type="text"
              value={itemNameNe}
              onChange={(e) => handleItemNameNeChange(e.target.value)}
              placeholder="जस्तै: करेन्ट चाउचाउ, रमपम, वाई वाई"
              className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 bg-green-50/40 focus:bg-white focus:border-green-700 focus:outline-none text-base font-medium text-slate-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="custom-item-qty"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                {tr(language, 'Quantity', 'परिमाण')} *
              </label>
              <input
                id="custom-item-qty"
                data-testid="custom-item-qty"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={quantityInput}
                onChange={(e) => setQuantityInput(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-bold text-slate-900"
                required
              />
            </div>

            <div>
              <label
                htmlFor="custom-item-unit"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                {tr(language, 'Unit', 'एकाइ')} *
              </label>
              <select
                id="custom-item-unit"
                data-testid="custom-item-unit"
                value={quantityUnit}
                onChange={(e) => handleQuantityUnitChange(e.target.value as UnitType)}
                className="w-full min-h-[48px] px-3 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-bold text-slate-900 bg-white"
              >
                {ALL_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {formatUnitLabel(u, language)} ({u})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="custom-item-rate"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                {rateUnit === 'Box'
                  ? tr(language, 'Box Rate (NPR) *', 'बक्स दर (रु) *')
                  : `${tr(language, 'Rate (NPR)', 'दर (रु)')} *`}
              </label>
              <input
                id="custom-item-rate"
                data-testid="custom-item-rate"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={rateInput}
                onChange={(e) => handleRateChange(e.target.value)}
                placeholder={rateUnit === 'Box' ? '580' : '20'}
                className="w-full min-h-[48px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-bold text-slate-900"
                required
              />
            </div>

            <div>
              <label
                htmlFor="custom-item-rate-unit"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                {tr(language, 'Rate Per', 'प्रति एकाइ')}
              </label>
              <select
                id="custom-item-rate-unit"
                data-testid="custom-item-rate-unit"
                value={rateUnit}
                onChange={(e) => {
                  const next = e.target.value as UnitType;
                  if (next === 'Box') {
                    setBoxContextActive(true);
                    setRateUnit('Box');
                    if (lastBoxRate > 0) setRateInput(String(lastBoxRate));
                  } else if (next === 'Piece' && rateUnit === 'Box' && validRate > 0 && validPpb > 0) {
                    setLastBoxRate(validRate);
                    setBoxContextActive(true);
                    setRateUnit('Piece');
                    setRateInput(String(calculateBoxPieceRate(validRate, validPpb)));
                  } else {
                    setRateUnit(next);
                  }
                }}
                className="w-full min-h-[48px] px-3 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-bold text-slate-900 bg-white"
              >
                {Array.from(
                  new Set([
                    ...compatibleRateUnits,
                    ...(quantityUnit === 'Piece' ? (['Box'] as UnitType[]) : []),
                  ]),
                ).map((u) => (
                  <option key={u} value={u}>
                    {formatUnitLabel(u, language)} ({u})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isBoxMode && (
            <div className="rounded-xl bg-amber-50/90 border-2 border-amber-200 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="custom-pieces-per-box"
                  className="text-xs font-bold text-amber-950"
                >
                  {tr(language, 'Pieces per Box / Carton', '१ बक्स / कार्टुनमा कति पिस')}
                </label>
                <input
                  id="custom-pieces-per-box"
                  data-testid="custom-pieces-per-box"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={piecesPerBoxInput}
                  onChange={(e) => handlePiecesPerBoxChange(e.target.value)}
                  className="w-24 min-h-[40px] px-2.5 rounded-lg border-2 border-amber-300 bg-white text-base font-bold text-center"
                />
              </div>

              {autoPieceCost > 0 && (
                <>
                  <div
                    data-testid="custom-auto-piece-rate"
                    className="rounded-lg bg-white border border-amber-200 px-3 py-2 flex flex-wrap items-center justify-between gap-1 text-xs font-bold"
                  >
                    <span className="text-amber-950">
                      NPR {effectiveBoxRate} ÷ {validPpb} {tr(language, 'pcs', 'पिस')} =
                    </span>
                    <span className="text-green-800 text-sm">
                      {formatNPR(autoPieceCost)}/pc ({formatRsNe(autoPieceCost)}/पिस)
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={switchToBoxMode}
                      data-testid="custom-sell-by-box-btn"
                      className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold border ${
                        quantityUnit === 'Box'
                          ? 'bg-green-700 text-white border-green-700'
                          : 'bg-white text-amber-950 border-amber-300 hover:bg-amber-100'
                      }`}
                    >
                      {tr(language, `Sell Box (NPR ${effectiveBoxRate})`, `बक्स बेच्ने (रु.${effectiveBoxRate})`)}
                    </button>
                    <button
                      type="button"
                      onClick={switchToPieceFromBox}
                      data-testid="custom-sell-by-piece-btn"
                      className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold border ${
                        quantityUnit === 'Piece'
                          ? 'bg-green-700 text-white border-green-700'
                          : 'bg-white text-amber-950 border-amber-300 hover:bg-amber-100'
                      }`}
                    >
                      {tr(language, `Sell Piece (NPR ${autoPieceCost})`, `पिस बेच्ने (रु.${autoPieceCost})`)}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="rounded-2xl bg-green-50 border-2 border-green-200 p-4 flex items-center justify-between">
            <span className="text-sm font-bold text-green-900">
              {tr(language, 'Line Amount', 'जम्मा रकम')}
            </span>
            <span className="text-2xl font-extrabold text-green-800">
              {formatNPR(calculatedAmount)}
            </span>
          </div>

          <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={saveToCatalog}
              onChange={(e) => setSaveToCatalog(e.target.checked)}
              data-testid="custom-save-to-catalog"
              className="w-4 h-4 accent-green-700 rounded"
            />
            <span className="text-xs sm:text-sm font-semibold text-slate-800">
              {tr(
                language,
                'Also save to Manage Items & New Bill list',
                'सामान सूची (Manage Items) र माथि लिस्टमा पनि सेभ गर्नुहोस्',
              )}
            </span>
          </label>

          <button
            type="submit"
            disabled={!canSubmit}
            data-testid="confirm-custom-item-btn"
            className="w-full min-h-[52px] rounded-xl bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:bg-slate-300 disabled:text-slate-500 text-white font-bold text-lg inline-flex items-center justify-center gap-2"
          >
            <Plus className="w-5 h-5" />
            {tr(language, 'Add to Bill', 'बिलमा थप्नुहोस्')}
          </button>
        </form>
      </div>
    </div>
  );
};
