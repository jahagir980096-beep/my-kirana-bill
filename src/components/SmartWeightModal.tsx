import React, { useMemo, useState } from 'react';
import { Calculator, Check, X } from 'lucide-react';
import type { BillLineItem, GroceryItem, UnitType } from '../types';
import { useI18n } from '../i18n/I18nContext';
import {
  calculateBoxPieceRate,
  calculateLineAmount,
  getCompatibleUnits,
  getQuickQuantities,
} from '../utils/calculator';
import {
  formatNPR,
  formatQuantity,
  formatRs,
  formatUnitLabel,
} from '../utils/formatters';
import { formatItemTitle, generateTempId, tr } from './uiHelpers';

interface SmartWeightModalProps {
  /** Either selecting from catalog or editing an existing cart line */
  item?: GroceryItem;
  existingLine?: BillLineItem;
  onConfirm: (line: BillLineItem) => void;
  onClose: () => void;
}

export const SmartWeightModal: React.FC<SmartWeightModalProps> = ({
  item,
  existingLine,
  onConfirm,
  onClose,
}) => {
  const { language } = useI18n();

  const nameEn = existingLine?.nameEn ?? item?.nameEn ?? '';
  const nameNe = existingLine?.nameNe ?? item?.nameNe ?? '';
  const baseUnit: UnitType = existingLine?.rateUnit ?? item?.unit ?? 'KG';
  const piecesPerBox = existingLine?.piecesPerBox ?? item?.piecesPerBox ?? 0;
  const isBoxItem = (item?.unit === 'Box' || existingLine?.rateUnit === 'Box' || Boolean(existingLine?.piecesPerBox)) && piecesPerBox > 0;
  const boxPrice = item?.unit === 'Box' ? item.price : (existingLine?.rateUnit === 'Box' ? existingLine.rate : 0);
  const wholesalePerPc =
    boxPrice > 0 && piecesPerBox > 0 ? calculateBoxPieceRate(boxPrice, piecesPerBox) : 0;
  const defaultPieceRate =
    item?.piecePrice && item.piecePrice > 0
      ? item.piecePrice
      : wholesalePerPc > 0
        ? wholesalePerPc
        : existingLine?.rate ?? 0;

  const [activeRateUnit, setActiveRateUnit] = useState<UnitType>(
    existingLine?.rateUnit ?? baseUnit,
  );
  const compatibleUnits = useMemo(
    () => (isBoxItem ? (['Box', 'Piece'] as UnitType[]) : getCompatibleUnits(baseUnit)),
    [isBoxItem, baseUnit],
  );

  const [quantityUnit, setQuantityUnit] = useState<UnitType>(
    existingLine?.quantityUnit ?? baseUnit,
  );
  const [quantityInput, setQuantityInput] = useState<string>(
    existingLine ? String(existingLine.quantity) : '1',
  );
  const [rateInput, setRateInput] = useState<string>(
    String(existingLine?.rate ?? item?.price ?? 0),
  );

  const quickOptions = useMemo(() => {
    if (isBoxItem && quantityUnit === 'Piece') {
      const presets = [1, 2, 5, 10, 15];
      if (!presets.includes(piecesPerBox)) presets.push(piecesPerBox);
      return presets.sort((a, b) => a - b).map((qty) => ({
        labelEn: qty === piecesPerBox ? `${qty} (1 Box)` : `${qty} pc`,
        labelNe: qty === piecesPerBox ? `${qty} (१ बक्स)` : `${qty} पिस`,
        quantity: qty,
        unit: 'Piece' as UnitType,
      }));
    }
    return getQuickQuantities(isBoxItem ? 'Box' : baseUnit);
  }, [isBoxItem, quantityUnit, piecesPerBox, baseUnit]);

  const parsedQty = Number.parseFloat(quantityInput);
  const parsedRate = Number.parseFloat(rateInput);
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0;
  const validRate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 0;

  const calculatedAmount = useMemo(() => {
    if (validQty <= 0 || validRate <= 0) return 0;
    try {
      return calculateLineAmount(validQty, quantityUnit, validRate, activeRateUnit, piecesPerBox);
    } catch {
      return 0;
    }
  }, [validQty, quantityUnit, validRate, activeRateUnit, piecesPerBox]);

  const title = formatItemTitle(nameEn, nameNe, language);

  const handleQuickTap = (qty: number, unit: UnitType) => {
    setQuantityUnit(unit);
    setQuantityInput(String(qty));
    if (isBoxItem && unit === 'Box') {
      setActiveRateUnit('Box');
      if (boxPrice > 0) setRateInput(String(boxPrice));
    } else if (isBoxItem && unit === 'Piece') {
      setActiveRateUnit('Piece');
      if (activeRateUnit !== 'Piece' && defaultPieceRate > 0) {
        setRateInput(String(defaultPieceRate));
      }
    }
  };

  const handleUnitToggle = (nextUnit: UnitType) => {
    if (nextUnit === quantityUnit) return;
    if (isBoxItem) {
      setQuantityUnit(nextUnit);
      setActiveRateUnit(nextUnit);
      if (nextUnit === 'Box') {
        if (boxPrice > 0) setRateInput(String(boxPrice));
        setQuantityInput('1');
      } else {
        if (defaultPieceRate > 0) setRateInput(String(defaultPieceRate));
        setQuantityInput('1');
      }
      return;
    }
    // Smartly convert current number for KG<->Gram or Liter<->ML
    if (Number.isFinite(parsedQty) && parsedQty > 0) {
      if ((quantityUnit === 'KG' && nextUnit === 'Gram') || (quantityUnit === 'Liter' && nextUnit === 'ML')) {
        const converted = Math.round(parsedQty * 1000 * 1000) / 1000;
        setQuantityInput(String(converted));
      } else if ((quantityUnit === 'Gram' && nextUnit === 'KG') || (quantityUnit === 'ML' && nextUnit === 'Liter')) {
        const converted = Math.round((parsedQty / 1000) * 10000) / 10000;
        setQuantityInput(String(converted));
      }
    }
    setQuantityUnit(nextUnit);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validQty <= 0 || validRate <= 0) return;

    const line: BillLineItem = {
      id: existingLine?.id ?? generateTempId('line'),
      itemId: existingLine?.itemId ?? item?.id,
      nameEn,
      nameNe,
      quantity: validQty,
      quantityUnit,
      rate: validRate,
      rateUnit: activeRateUnit,
      ...(isBoxItem && piecesPerBox > 0 ? { piecesPerBox } : {}),
      amount: calculatedAmount,
      isCustom: existingLine?.isCustom ?? false,
    };
    onConfirm(line);
  };

  return (
    <div
      className="mobile-modal-backdrop bg-slate-900/60 flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tr(language, 'Smart Weight Calculator', 'स्मार्ट तौल क्याल्कुलेटर')}
    >
      <div className="mobile-modal-sheet bg-white w-full sm:max-w-md rounded-2xl shadow-xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-3 py-2 sm:px-4 sm:py-3.5 bg-green-50 border-b border-green-100">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <span className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-green-700 text-white flex items-center justify-center shrink-0">
              <Calculator className="w-4 h-4 sm:w-5 sm:h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-bold text-slate-900 text-base sm:text-lg leading-tight truncate">
                {title.primary}
              </h2>
              {title.secondary && (
                <p className="text-xs sm:text-sm text-slate-600 truncate">{title.secondary}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(language, 'Close', 'बन्द गर्नुहोस्')}
            className="min-h-[38px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          id="smart-weight-form"
          onSubmit={handleSubmit}
          className="mobile-modal-scroll flex-1 min-h-0 p-3 sm:p-4 space-y-2.5 sm:space-y-4"
        >
          {/* Compatible Unit Toggle (Box / Piece or KG / Gram or Liter / ML) */}
          {compatibleUnits.length > 1 && (
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                {isBoxItem
                  ? tr(language, 'Sell Mode (Wholesale / Retail)', 'बिक्री प्रकार (होलसेल / खुदरा)')
                  : tr(language, 'Quantity Unit', 'परिमाण एकाइ')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {compatibleUnits.map((unit) => {
                  const active = quantityUnit === unit;
                  const unitPriceHint =
                    isBoxItem && unit === 'Box' && boxPrice > 0
                      ? `Rs.${boxPrice}/${tr(language, 'Box', 'बक्स')}`
                      : isBoxItem && unit === 'Piece' && defaultPieceRate > 0
                        ? `Rs.${defaultPieceRate}/${tr(language, 'pc', 'पिस')}`
                        : '';
                  return (
                    <button
                      key={unit}
                      type="button"
                      data-testid={`unit-toggle-${unit}`}
                      onClick={() => handleUnitToggle(unit)}
                      className={`min-h-[48px] px-2 py-1.5 rounded-xl font-bold text-sm border-2 flex flex-col items-center justify-center leading-tight ${
                        active
                          ? 'bg-green-700 text-white border-green-700 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-green-400'
                      }`}
                    >
                      <span>
                        {isBoxItem && unit === 'Box'
                          ? tr(language, 'Wholesale (Box)', 'होलसेल (बक्स)')
                          : isBoxItem && unit === 'Piece'
                            ? tr(language, 'Retail (Piece)', 'खुदरा (पिस)')
                            : `${formatUnitLabel(unit, language)} (${unit})`}
                      </span>
                      {unitPriceHint && (
                        <span
                          className={`text-[11px] font-semibold mt-0.5 ${
                            active ? 'text-green-100' : 'text-slate-500'
                          }`}
                        >
                          {unitPriceHint}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {isBoxItem && boxPrice > 0 && (
                <div
                  data-testid="smart-wholesale-retail-info"
                  className="mt-1.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 space-y-1"
                >
                  <div>
                    {tr(language, 'Wholesale', 'होलसेल')}: 1 {tr(language, 'Box', 'बक्स')} ({piecesPerBox}{' '}
                    {tr(language, 'pcs', 'पिस')}) = <strong>{formatNPR(boxPrice)}</strong> (
                    {formatNPR(wholesalePerPc)}/{tr(language, 'pc', 'पिस')})
                  </div>
                  {defaultPieceRate > 0 && Math.abs(defaultPieceRate - wholesalePerPc) > 0.009 && (
                    <div>
                      {tr(language, 'Retail', 'खुदरा')}: <strong>{formatNPR(defaultPieceRate)}/{tr(language, 'pc', 'पिस')}</strong>{' '}
                      (= {formatNPR(Math.round(defaultPieceRate * piecesPerBox * 100) / 100)}/{tr(language, 'Box', 'बक्स')})
                    </div>
                  )}
                  {quantityUnit === 'Piece' &&
                    wholesalePerPc > 0 &&
                    defaultPieceRate > 0 &&
                    Math.abs(defaultPieceRate - wholesalePerPc) > 0.009 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        <button
                          type="button"
                          data-testid="rate-preset-retail"
                          onClick={() => setRateInput(String(defaultPieceRate))}
                          className={`px-2 py-1 rounded-md text-[11px] font-bold border ${
                            Math.abs(validRate - defaultPieceRate) < 0.01
                              ? 'bg-green-700 text-white border-green-700'
                              : 'bg-white text-green-800 border-green-300'
                          }`}
                        >
                          {tr(language, 'Retail', 'खुदरा')}: Rs.{defaultPieceRate}/{tr(language, 'pc', 'पिस')}
                        </button>
                        <button
                          type="button"
                          data-testid="rate-preset-wholesale"
                          onClick={() => setRateInput(String(wholesalePerPc))}
                          className={`px-2 py-1 rounded-md text-[11px] font-bold border ${
                            Math.abs(validRate - wholesalePerPc) < 0.01
                              ? 'bg-amber-700 text-white border-amber-700'
                              : 'bg-white text-amber-900 border-amber-300'
                          }`}
                        >
                          {tr(language, 'Wholesale', 'होलसेल')}: Rs.{wholesalePerPc}/{tr(language, 'pc', 'पिस')}
                        </button>
                      </div>
                    )}
                </div>
              )}
            </div>
          )}

          {/* Quick Quantity Buttons */}
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              {tr(language, 'Quick Select', 'छिटो छनोट')}
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {quickOptions.map((opt) => {
                const isSelected =
                  quantityUnit === opt.unit &&
                  Math.abs(validQty - opt.quantity) < 1e-6;
                return (
                  <button
                    key={`${opt.quantity}-${opt.unit}`}
                    type="button"
                    onClick={() => handleQuickTap(opt.quantity, opt.unit)}
                    className={`min-h-[46px] px-2 rounded-xl font-bold text-sm border transition-colors ${
                      isSelected
                        ? 'bg-green-700 text-white border-green-700 shadow-xs'
                        : 'bg-white text-slate-800 border-slate-300 hover:bg-green-50 hover:border-green-400'
                    }`}
                  >
                    {language === 'ne' ? opt.labelNe : opt.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Manual Quantity & Rate Override Inputs */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="smart-qty-input"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                {tr(language, `Quantity (${quantityUnit})`, `परिमाण (${formatUnitLabel(quantityUnit, 'ne')})`)}
              </label>
              <input
                id="smart-qty-input"
                data-testid="smart-qty-input"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={quantityInput}
                onChange={(e) => setQuantityInput(e.target.value)}
                placeholder="1"
                className="w-full min-h-[50px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-lg font-bold text-slate-900 bg-white"
                required
              />
            </div>

            <div>
              <label
                htmlFor="smart-rate-input"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                {tr(
                  language,
                  `Sell Rate (NPR / ${activeRateUnit})`,
                  `बिक्री दर (रु / ${formatUnitLabel(activeRateUnit, 'ne')})`,
                )}
              </label>
              <input
                id="smart-rate-input"
                data-testid="smart-rate-input"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
                className="w-full min-h-[50px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-lg font-bold text-slate-900 bg-white"
                required
              />
            </div>
          </div>

          {/* Live Calculation Preview */}
          <div className="rounded-xl sm:rounded-2xl bg-green-50 border-2 border-green-200 p-2.5 sm:p-4 space-y-0.5 sm:space-y-1">
            <div className="text-[11px] sm:text-xs font-semibold text-green-800">
              {tr(language, 'Calculated Amount', 'गणना गरिएको रकम')}
            </div>
            <div className="text-xs sm:text-sm text-slate-700 font-medium">
              {validQty > 0
                ? `${formatQuantity(validQty, quantityUnit, 'en')} × Rs.${validRate}/${activeRateUnit} = ${formatRs(calculatedAmount)}`
                : tr(language, 'Enter a valid quantity and rate', 'मान्य परिमाण र दर प्रविष्ट गर्नुहोस्')}
            </div>
            {isBoxItem && quantityUnit === 'Box' && validQty > 0 && (
              <div className="text-[11px] sm:text-xs font-semibold text-green-900">
                = {Math.round(validQty * piecesPerBox)} {tr(language, 'pieces total', 'पिस जम्मा')}
              </div>
            )}
            <div
              data-testid="smart-calculated-amount"
              className="text-2xl sm:text-3xl font-extrabold text-green-800 tracking-tight pt-0.5"
            >
              {formatNPR(calculatedAmount)}
            </div>
          </div>
        </form>

        {/* Pinned Submit Footer (always reachable above mobile keyboard) */}
        <div className="shrink-0 p-2.5 sm:p-3.5 border-t border-slate-200 bg-white">
          <button
            type="submit"
            form="smart-weight-form"
            disabled={validQty <= 0 || validRate <= 0}
            data-testid="confirm-smart-item-btn"
            className="w-full min-h-[46px] sm:min-h-[52px] rounded-xl bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:bg-slate-300 disabled:text-slate-500 text-white font-bold text-base sm:text-lg inline-flex items-center justify-center gap-2"
          >
            <Check className="w-5 h-5" />
            {existingLine
              ? tr(language, 'Update Line Item', 'वस्तु अद्यावधिक गर्नुहोस्')
              : tr(language, 'Add to Bill', 'बिलमा थप्नुहोस्')}
          </button>
        </div>
      </div>
    </div>
  );
};
