import React, { useMemo, useState } from 'react';
import { Calculator, Check, X } from 'lucide-react';
import type { BillLineItem, GroceryItem, UnitType } from '../types';
import { useI18n } from '../i18n/I18nContext';
import {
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
  const rateUnit: UnitType = existingLine?.rateUnit ?? item?.unit ?? 'KG';
  const compatibleUnits = useMemo(() => getCompatibleUnits(rateUnit), [rateUnit]);
  const quickOptions = useMemo(() => getQuickQuantities(rateUnit), [rateUnit]);

  const [quantityUnit, setQuantityUnit] = useState<UnitType>(
    existingLine?.quantityUnit ?? rateUnit,
  );
  const [quantityInput, setQuantityInput] = useState<string>(
    existingLine ? String(existingLine.quantity) : '1',
  );
  const [rateInput, setRateInput] = useState<string>(
    String(existingLine?.rate ?? item?.price ?? 0),
  );

  const parsedQty = Number.parseFloat(quantityInput);
  const parsedRate = Number.parseFloat(rateInput);
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0;
  const validRate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 0;

  const calculatedAmount = useMemo(() => {
    if (validQty <= 0 || validRate <= 0) return 0;
    try {
      return calculateLineAmount(validQty, quantityUnit, validRate, rateUnit);
    } catch {
      return 0;
    }
  }, [validQty, quantityUnit, validRate, rateUnit]);

  const title = formatItemTitle(nameEn, nameNe, language);

  const handleQuickTap = (qty: number, unit: UnitType) => {
    setQuantityUnit(unit);
    setQuantityInput(String(qty));
  };

  const handleUnitToggle = (nextUnit: UnitType) => {
    if (nextUnit === quantityUnit) return;
    // Smartly convert current number if sensible, or keep clean UX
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
      rateUnit,
      amount: calculatedAmount,
      isCustom: existingLine?.isCustom ?? false,
    };
    onConfirm(line);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tr(language, 'Smart Weight Calculator', 'स्मार्ट तौल क्याल्कुलेटर')}
    >
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 bg-green-50 border-b border-green-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-green-700 text-white flex items-center justify-center shrink-0">
              <Calculator className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-bold text-slate-900 text-lg leading-tight truncate">
                {title.primary}
              </h2>
              {title.secondary && (
                <p className="text-sm text-slate-600 truncate">{title.secondary}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(language, 'Close', 'बन्द गर्नुहोस्')}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 space-y-4 overflow-y-auto">
          {/* Quick Quantity Buttons */}
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              {tr(language, 'Quick Select', 'छिटो छनोट')}
            </div>
            <div className="grid grid-cols-4 gap-2">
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

          {/* Compatible Unit Toggle (e.g. KG / Gram or Liter / ML) */}
          {compatibleUnits.length > 1 && (
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                {tr(language, 'Quantity Unit', 'परिमाण एकाइ')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {compatibleUnits.map((unit) => {
                  const active = quantityUnit === unit;
                  return (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => handleUnitToggle(unit)}
                      className={`min-h-[46px] rounded-xl font-bold text-sm border-2 ${
                        active
                          ? 'bg-green-50 text-green-900 border-green-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {formatUnitLabel(unit, language)} ({unit})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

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
                placeholder="0.25"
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
                  `Rate (NPR / ${rateUnit})`,
                  `दर (रु / ${formatUnitLabel(rateUnit, 'ne')})`,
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
          <div className="rounded-2xl bg-green-50 border-2 border-green-200 p-4 space-y-1">
            <div className="text-xs font-semibold text-green-800">
              {tr(language, 'Calculated Amount', 'गणना गरिएको रकम')}
            </div>
            <div className="text-sm text-slate-700 font-medium">
              {validQty > 0
                ? `${formatQuantity(validQty, quantityUnit, 'en')} × Rs.${validRate}/${rateUnit} = ${formatRs(calculatedAmount)}`
                : tr(language, 'Enter a valid quantity and rate', 'मान्य परिमाण र दर प्रविष्ट गर्नुहोस्')}
            </div>
            <div
              data-testid="smart-calculated-amount"
              className="text-3xl font-extrabold text-green-800 tracking-tight pt-0.5"
            >
              {formatNPR(calculatedAmount)}
            </div>
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={validQty <= 0 || validRate <= 0}
            data-testid="confirm-smart-item-btn"
            className="w-full min-h-[52px] rounded-xl bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:bg-slate-300 disabled:text-slate-500 text-white font-bold text-lg inline-flex items-center justify-center gap-2"
          >
            <Check className="w-5 h-5" />
            {existingLine
              ? tr(language, 'Update Line Item', 'वस्तु अद्यावधिक गर्नुहोस्')
              : tr(language, 'Add to Bill', 'बिलमा थप्नुहोस्')}
          </button>
        </form>
      </div>
    </div>
  );
};
