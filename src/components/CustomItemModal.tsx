import React, { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { BillLineItem, UnitType } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { calculateLineAmount, getCompatibleUnits } from '../utils/calculator';
import { formatNPR, formatUnitLabel } from '../utils/formatters';
import { ALL_UNITS, generateTempId, tr } from './uiHelpers';

interface CustomItemModalProps {
  onConfirm: (line: BillLineItem) => void;
  onClose: () => void;
}

export const CustomItemModal: React.FC<CustomItemModalProps> = ({
  onConfirm,
  onClose,
}) => {
  const { language } = useI18n();
  const [itemName, setItemName] = useState('');
  const [quantityInput, setQuantityInput] = useState('1');
  const [quantityUnit, setQuantityUnit] = useState<UnitType>('Piece');
  const [rateInput, setRateInput] = useState('');
  const [rateUnit, setRateUnit] = useState<UnitType>('Piece');

  const parsedQty = Number.parseFloat(quantityInput);
  const parsedRate = Number.parseFloat(rateInput);
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0;
  const validRate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 0;

  const compatibleRateUnits = useMemo(
    () => getCompatibleUnits(quantityUnit),
    [quantityUnit],
  );

  const handleQuantityUnitChange = (nextUnit: UnitType) => {
    setQuantityUnit(nextUnit);
    const compatible = getCompatibleUnits(nextUnit);
    if (!compatible.includes(rateUnit)) {
      // Default rate unit to KG for Gram, Liter for ML, or same unit
      if (nextUnit === 'Gram') setRateUnit('KG');
      else if (nextUnit === 'ML') setRateUnit('Liter');
      else setRateUnit(nextUnit);
    }
  };

  const calculatedAmount = useMemo(() => {
    if (validQty <= 0 || validRate <= 0) return 0;
    try {
      return calculateLineAmount(validQty, quantityUnit, validRate, rateUnit);
    } catch {
      return 0;
    }
  }, [validQty, quantityUnit, validRate, rateUnit]);

  const canSubmit = itemName.trim().length > 0 && validQty > 0 && validRate > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const trimmed = itemName.trim();
    onConfirm({
      id: generateTempId('custom'),
      nameEn: trimmed,
      nameNe: trimmed,
      quantity: validQty,
      quantityUnit,
      rate: validRate,
      rateUnit,
      amount: calculatedAmount,
      isCustom: true,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tr(language, 'Add Custom Item', 'अन्य वस्तु थप्नुहोस्')}
    >
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3.5 bg-green-50 border-b border-green-100">
          <h2 className="font-bold text-slate-900 text-lg">
            {tr(language, 'Add Custom Item', 'अन्य वस्तु थप्नुहोस्')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(language, 'Close', 'बन्द गर्नुहोस्')}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4 overflow-y-auto">
          <div>
            <label
              htmlFor="custom-item-name"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
            >
              {tr(language, 'Item Name', 'वस्तुको नाम')} *
            </label>
            <input
              id="custom-item-name"
              data-testid="custom-item-name"
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder={tr(language, 'e.g. Biscuit, Soap, Noodles', 'जस्तै: बिस्कुट, साबुन, चाउचाउ')}
              className="w-full min-h-[48px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-medium text-slate-900"
              required
              autoFocus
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
                {tr(language, 'Rate (NPR)', 'दर (रु)')} *
              </label>
              <input
                id="custom-item-rate"
                data-testid="custom-item-rate"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
                placeholder="50"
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
                value={rateUnit}
                onChange={(e) => setRateUnit(e.target.value as UnitType)}
                className="w-full min-h-[48px] px-3 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-bold text-slate-900 bg-white"
              >
                {compatibleRateUnits.map((u) => (
                  <option key={u} value={u}>
                    {formatUnitLabel(u, language)} ({u})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-2xl bg-green-50 border-2 border-green-200 p-4 flex items-center justify-between">
            <span className="text-sm font-bold text-green-900">
              {tr(language, 'Line Amount', 'जम्मा रकम')}
            </span>
            <span className="text-2xl font-extrabold text-green-800">
              {formatNPR(calculatedAmount)}
            </span>
          </div>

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
