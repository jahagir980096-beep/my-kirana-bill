import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Calculator,
  Check,
  Delete,
  History,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { formatTimeHHMM } from '../utils/formatters';
import {
  type CalculatorHistoryEntry,
  type CurrencyExchangeSettings,
  addCalculatorHistoryEntry,
  clearCalculatorHistory,
  convertInrToNpr,
  convertNprToInr,
  deleteCalculatorHistoryEntry,
  evaluateArithmeticExpression,
  getEffectiveNprPer100Inr,
  loadCalculatorHistory,
  loadExchangeSettings,
  saveExchangeSettings,
} from '../utils/currencyExchange';
import { tr } from './uiHelpers';

interface CalculatorExchangeModalProps {
  onClose: () => void;
  initialTab?: 'exchange' | 'calculator' | 'history';
}

const RATE_PRESETS = [1.5, 1.6];
const BATTA_PRESETS = [0, 5, 6, 7, 8, 10];
const QUICK_AMOUNTS = [100, 200, 500, 1000, 2000, 5000];

function formatNum(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export const CalculatorExchangeModal: React.FC<CalculatorExchangeModalProps> = ({
  onClose,
  initialTab = 'exchange',
}) => {
  const { language } = useI18n();
  const [activeTab, setActiveTab] = useState<'exchange' | 'calculator' | 'history'>(
    initialTab,
  );
  const [history, setHistory] = useState<CalculatorHistoryEntry[]>(() =>
    loadCalculatorHistory(),
  );
  const [showRateEditor, setShowRateEditor] = useState(false);
  const [autoSavedLabel, setAutoSavedLabel] = useState(false);

  // Saved NPR <-> INR + Batta settings
  const [settings, setSettings] = useState<CurrencyExchangeSettings>(() =>
    loadExchangeSettings(),
  );
  const [rateInput, setRateInput] = useState<string>(() =>
    String(loadExchangeSettings().baseRate),
  );
  const [battaInput, setBattaInput] = useState<string>(() =>
    String(loadExchangeSettings().battaPer100),
  );

  // Two-way exchange direction & amount
  const [direction, setDirection] = useState<'npr-to-inr' | 'inr-to-npr'>('npr-to-inr');
  const [nprInput, setNprInput] = useState<string>('1000');
  const [inrInput, setInrInput] = useState<string>(() =>
    formatNum(convertNprToInr(1000, loadExchangeSettings()).inrAmount),
  );
  const hasUserTypedExchange = useRef(false);
  const lastAutoSavedKey = useRef<string>('');

  // Standard calculator state
  const [calcExpr, setCalcExpr] = useState<string>('');
  const [calcResult, setCalcResult] = useState<string>('0');
  const [calcError, setCalcError] = useState<string | null>(null);

  const effectivePer100 = useMemo(
    () => getEffectiveNprPer100Inr(settings),
    [settings],
  );

  const applyNewSettings = (next: CurrencyExchangeSettings) => {
    const saved = saveExchangeSettings(next);
    setSettings(saved);
    setRateInput(String(saved.baseRate));
    setBattaInput(String(saved.battaPer100));

    if (direction === 'npr-to-inr') {
      const val = Number.parseFloat(nprInput);
      if (Number.isFinite(val) && val > 0) {
        setInrInput(formatNum(convertNprToInr(val, saved).inrAmount));
      } else {
        setInrInput('');
      }
    } else {
      const val = Number.parseFloat(inrInput);
      if (Number.isFinite(val) && val > 0) {
        setNprInput(formatNum(convertInrToNpr(val, saved).totalNpr));
      } else {
        setNprInput('');
      }
    }
  };

  const handleRateChange = (valStr: string) => {
    setRateInput(valStr);
    const parsed = Number.parseFloat(valStr);
    if (Number.isFinite(parsed) && parsed > 0) {
      const saved = saveExchangeSettings({ ...settings, baseRate: parsed });
      setSettings(saved);
      if (direction === 'npr-to-inr') {
        const npr = Number.parseFloat(nprInput);
        setInrInput(
          Number.isFinite(npr) && npr > 0
            ? formatNum(convertNprToInr(npr, saved).inrAmount)
            : '',
        );
      } else {
        const inr = Number.parseFloat(inrInput);
        setNprInput(
          Number.isFinite(inr) && inr > 0
            ? formatNum(convertInrToNpr(inr, saved).totalNpr)
            : '',
        );
      }
    }
  };

  const handleBattaChange = (valStr: string) => {
    setBattaInput(valStr);
    const parsed = valStr.trim() === '' ? 0 : Number.parseFloat(valStr);
    if (Number.isFinite(parsed) && parsed >= 0) {
      const saved = saveExchangeSettings({ ...settings, battaPer100: parsed });
      setSettings(saved);
      if (direction === 'npr-to-inr') {
        const npr = Number.parseFloat(nprInput);
        setInrInput(
          Number.isFinite(npr) && npr > 0
            ? formatNum(convertNprToInr(npr, saved).inrAmount)
            : '',
        );
      } else {
        const inr = Number.parseFloat(inrInput);
        setNprInput(
          Number.isFinite(inr) && inr > 0
            ? formatNum(convertInrToNpr(inr, saved).totalNpr)
            : '',
        );
      }
    }
  };

  const handleNprInputChange = (val: string) => {
    hasUserTypedExchange.current = true;
    setDirection('npr-to-inr');
    setNprInput(val);
    const parsed = Number.parseFloat(val);
    if (Number.isFinite(parsed) && parsed > 0) {
      setInrInput(formatNum(convertNprToInr(parsed, settings).inrAmount));
    } else {
      setInrInput('');
    }
  };

  const handleInrInputChange = (val: string) => {
    hasUserTypedExchange.current = true;
    setDirection('inr-to-npr');
    setInrInput(val);
    const parsed = Number.parseFloat(val);
    if (Number.isFinite(parsed) && parsed > 0) {
      setNprInput(formatNum(convertInrToNpr(parsed, settings).totalNpr));
    } else {
      setNprInput('');
    }
  };

  const exchangeSummary = useMemo(() => {
    if (direction === 'npr-to-inr') {
      const npr = Number.parseFloat(nprInput);
      const res = convertNprToInr(Number.isFinite(npr) && npr > 0 ? npr : 0, settings);
      return {
        nprAmount: res.nprAmount,
        inrAmount: res.inrAmount,
        baseNpr: res.baseNpr,
        battaAmount: res.battaAmount,
      };
    }
    const inr = Number.parseFloat(inrInput);
    const res = convertInrToNpr(Number.isFinite(inr) && inr > 0 ? inr : 0, settings);
    return {
      nprAmount: res.totalNpr,
      inrAmount: res.inrAmount,
      baseNpr: res.baseNpr,
      battaAmount: res.battaAmount,
    };
  }, [direction, nprInput, inrInput, settings]);

  // Automatically save NPR <-> INR conversion to History 900ms after user enters an amount
  useEffect(() => {
    if (!hasUserTypedExchange.current) return;
    if (exchangeSummary.nprAmount <= 0 || exchangeSummary.inrAmount <= 0) return;

    const dedupKey = `${direction}|${exchangeSummary.nprAmount}|${exchangeSummary.inrAmount}|${effectivePer100}`;
    if (lastAutoSavedKey.current === dedupKey) return;

    const timer = window.setTimeout(() => {
      lastAutoSavedKey.current = dedupKey;
      setHistory(
        addCalculatorHistoryEntry({
          type: 'exchange',
          direction,
          nprAmount: exchangeSummary.nprAmount,
          inrAmount: exchangeSummary.inrAmount,
          baseNpr: exchangeSummary.baseNpr,
          battaAmount: exchangeSummary.battaAmount,
          effectivePer100,
        }),
      );
      setAutoSavedLabel(true);
      window.setTimeout(() => setAutoSavedLabel(false), 1600);
    }, 900);

    return () => window.clearTimeout(timer);
  }, [direction, exchangeSummary, effectivePer100]);

  // Standard calculator actions
  const appendCalcToken = (token: string) => {
    setCalcError(null);
    setCalcExpr((prev) => {
      const next = prev + token;
      const liveVal = evaluateArithmeticExpression(next);
      if (liveVal !== null) {
        setCalcResult(formatNum(liveVal));
      }
      return next;
    });
  };

  const handleCalcBackspace = () => {
    setCalcError(null);
    setCalcExpr((prev) => {
      const next = prev.slice(0, -1);
      if (!next) {
        setCalcResult('0');
        return '';
      }
      const liveVal = evaluateArithmeticExpression(next);
      if (liveVal !== null) {
        setCalcResult(formatNum(liveVal));
      }
      return next;
    });
  };

  const handleCalcClear = () => {
    setCalcExpr('');
    setCalcResult('0');
    setCalcError(null);
  };

  const handleCalcEquals = () => {
    const trimmed = calcExpr.trim();
    if (!trimmed) return;
    const val = evaluateArithmeticExpression(trimmed);
    if (val === null) {
      setCalcError(tr(language, 'Invalid calculation', 'गलत गणना'));
      return;
    }
    const formatted = formatNum(val);
    if (trimmed !== formatted) {
      setHistory(
        addCalculatorHistoryEntry({
          type: 'calc',
          expression: trimmed,
          result: formatted,
        }),
      );
    }
    setCalcResult(formatted);
    setCalcExpr(formatted);
    setCalcError(null);
  };

  const handleReuseHistoryEntry = (entry: CalculatorHistoryEntry) => {
    if (entry.type === 'calc') {
      setCalcExpr(entry.result);
      setCalcResult(entry.result);
      setCalcError(null);
      setActiveTab('calculator');
    } else {
      hasUserTypedExchange.current = false;
      if (entry.direction === 'npr-to-inr') {
        setDirection('npr-to-inr');
        setNprInput(formatNum(entry.nprAmount));
        setInrInput(formatNum(convertNprToInr(entry.nprAmount, settings).inrAmount));
      } else {
        setDirection('inr-to-npr');
        setInrInput(formatNum(entry.inrAmount));
        setNprInput(formatNum(convertInrToNpr(entry.inrAmount, settings).totalNpr));
      }
      setActiveTab('exchange');
    }
  };

  // Keyboard support for standard calculator tab
  useEffect(() => {
    if (activeTab !== 'calculator') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (/^[0-9.+\-*/%()]$/.test(e.key)) {
        e.preventDefault();
        const displayKey = e.key === '*' ? '×' : e.key === '/' ? '÷' : e.key;
        appendCalcToken(displayKey);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleCalcEquals();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleCalcBackspace();
      } else if (e.key === 'Delete' || e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCalcClear();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const basePer100 = Math.round(settings.baseRate * 100 * 100) / 100;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(
        language,
        'Calculator & INR-NPR Batta Converter (F9)',
        'क्याल्कुलेटर र भारु-नेरु बट्टा (F9)',
      )}
      data-testid="calculator-exchange-modal"
      className="no-print mobile-modal-backdrop bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mobile-modal-sheet bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
        {/* Compact Header */}
        <div className="px-3.5 py-2.5 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-emerald-600 flex items-center justify-center shrink-0">
              <Calculator className="w-4 h-4 text-white" />
            </span>
            <div className="min-w-0">
              <div className="font-extrabold text-sm leading-tight truncate">
                {tr(
                  language,
                  'Calculator & NPR ↔ INR Batta',
                  'क्याल्कुलेटर र नेरु ↔ भारु बट्टा',
                )}
              </div>
              <div className="text-[10px] text-slate-300 leading-tight">
                {tr(language, 'Shortcut: F9 • Esc to close', 'सर्टकट: F9 • बन्द गर्न Esc')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="close-calculator-modal"
            aria-label={tr(language, 'Close', 'बन्द गर्नुहोस्')}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-white inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-2 bg-slate-100 border-b border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('exchange')}
            data-testid="tab-currency-exchange"
            className={`min-h-[36px] px-2 rounded-xl font-extrabold text-xs inline-flex items-center justify-center gap-1 transition-colors ${
              activeTab === 'exchange'
                ? 'bg-green-700 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-green-50'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{tr(language, 'NPR ↔ INR', 'नेरु ↔ भारु')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('calculator')}
            data-testid="tab-standard-calculator"
            className={`min-h-[36px] px-2 rounded-xl font-extrabold text-xs inline-flex items-center justify-center gap-1 transition-colors ${
              activeTab === 'calculator'
                ? 'bg-green-700 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-green-50'
            }`}
          >
            <Calculator className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{tr(language, 'Calculator', 'क्याल्कुलेटर')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            data-testid="tab-calculator-history"
            className={`min-h-[36px] px-2 rounded-xl font-extrabold text-xs inline-flex items-center justify-center gap-1 transition-colors ${
              activeTab === 'history'
                ? 'bg-green-700 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-green-50'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {tr(language, 'History', 'हिस्ट्री')}
              {history.length > 0 ? ` (${history.length})` : ''}
            </span>
          </button>
        </div>

        {/* Body — Compact One-Display Fit */}
        <div className="p-3 overflow-y-auto space-y-2.5">
          {activeTab === 'exchange' ? (
            <>
              {/* Compact 1-Line Collapsible Rate & Batta Bar (Auto-Saved Once) */}
              <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <span
                      data-testid="effective-rate-badge"
                      className="px-2 py-0.5 rounded-full bg-green-700 text-white text-[11px] font-extrabold shrink-0"
                    >
                      ₹100 = NPR {formatNum(effectivePer100)}
                    </span>
                    <span className="text-[11px] font-bold text-amber-900 truncate">
                      (100×{settings.baseRate} {settings.battaMode === 'subtract' ? '−' : '+'}
                      {settings.battaPer100} {tr(language, 'Batta', 'बट्टा')})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRateEditor((prev) => !prev)}
                    data-testid="toggle-rate-editor-btn"
                    className="px-2 py-1 rounded-lg bg-white border border-amber-300 text-amber-950 hover:bg-amber-100 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    {showRateEditor
                      ? tr(language, 'Done', 'ठीक छ')
                      : tr(language, 'Rate', 'रेट सेट')}
                  </button>
                </div>

                {showRateEditor && (
                  <div className="pt-1.5 border-t border-amber-200 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {/* Base Rate */}
                    <div className="space-y-1">
                      <label
                        htmlFor="exchange-base-rate"
                        className="block text-[11px] font-bold text-slate-700"
                      >
                        {tr(language, 'Base Rate (100 × ?)', 'आधार दर (१०० × ?)')}
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          id="exchange-base-rate"
                          data-testid="exchange-base-rate"
                          type="number"
                          step="0.01"
                          min="0.1"
                          value={rateInput}
                          onChange={(e) => handleRateChange(e.target.value)}
                          className="w-16 min-h-[32px] px-2 rounded-lg border border-slate-300 bg-white font-extrabold text-xs text-slate-900 focus:border-green-700 focus:outline-none"
                        />
                        {RATE_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              applyNewSettings({ ...settings, baseRate: preset })
                            }
                            className={`px-2 min-h-[32px] rounded-lg text-xs font-extrabold border ${
                              settings.baseRate === preset
                                ? 'bg-green-700 text-white border-green-700'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-green-50'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Batta per 100 INR */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <label
                          htmlFor="exchange-batta-input"
                          className="text-[11px] font-bold text-slate-700"
                        >
                          {tr(language, 'Batta / ₹100', 'बट्टा / ₹१००')}
                        </label>
                        <div className="inline-flex rounded-md border border-slate-300 bg-white overflow-hidden">
                          <button
                            type="button"
                            onClick={() =>
                              applyNewSettings({ ...settings, battaMode: 'add' })
                            }
                            data-testid="batta-mode-add"
                            className={`px-1.5 py-0.5 text-[10px] font-extrabold ${
                              settings.battaMode === 'add'
                                ? 'bg-green-700 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            + Batta
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyNewSettings({ ...settings, battaMode: 'subtract' })
                            }
                            data-testid="batta-mode-subtract"
                            className={`px-1.5 py-0.5 text-[10px] font-extrabold ${
                              settings.battaMode === 'subtract'
                                ? 'bg-amber-600 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            - Batta
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        <input
                          id="exchange-batta-input"
                          data-testid="exchange-batta-input"
                          type="number"
                          step="0.5"
                          min="0"
                          value={battaInput}
                          onChange={(e) => handleBattaChange(e.target.value)}
                          className="w-14 min-h-[32px] px-1.5 rounded-lg border border-slate-300 bg-white font-extrabold text-xs text-slate-900 focus:border-green-700 focus:outline-none"
                        />
                        {BATTA_PRESETS.map((b) => (
                          <button
                            key={b}
                            type="button"
                            onClick={() =>
                              applyNewSettings({ ...settings, battaPer100: b })
                            }
                            className={`px-2 min-h-[32px] rounded-lg text-xs font-extrabold border ${
                              settings.battaPer100 === b
                                ? 'bg-amber-600 text-white border-amber-600'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-amber-50'
                            }`}
                          >
                            {b}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="sm:col-span-2 text-[11px] text-amber-900 font-semibold bg-white/80 rounded-lg px-2 py-1 border border-amber-200/80">
                      ₹100 = (100 × {settings.baseRate} = {basePer100}){' '}
                      {settings.battaMode === 'subtract' ? '−' : '+'} {settings.battaPer100}{' '}
                      = <strong>NPR {formatNum(effectivePer100)}</strong> (Auto-Saved)
                    </div>
                  </div>
                )}
              </div>

              {/* Side-by-Side Inputs on Mobile & PC so EVERYTHING Fits in ONE Display */}
              <div className="grid grid-cols-2 gap-2">
                <div
                  className={`rounded-xl border-2 p-2 space-y-1 ${
                    direction === 'npr-to-inr'
                      ? 'border-green-700 bg-green-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <label
                    htmlFor="exchange-npr-amount"
                    className="flex items-center justify-between text-[11px] font-extrabold text-slate-800"
                  >
                    <span className="truncate">🇳🇵 {tr(language, 'Nepali (NPR)', 'नेपाली (NPR)')}</span>
                    {direction === 'npr-to-inr' && (
                      <span className="text-[9px] px-1 py-0.5 rounded bg-green-700 text-white shrink-0">
                        {tr(language, 'Given', 'दिएको')}
                      </span>
                    )}
                  </label>
                  <input
                    id="exchange-npr-amount"
                    data-testid="exchange-npr-input"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={nprInput}
                    onChange={(e) => handleNprInputChange(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white font-extrabold text-base sm:text-lg text-slate-900 focus:border-green-700 focus:outline-none"
                  />
                </div>

                <div
                  className={`rounded-xl border-2 p-2 space-y-1 ${
                    direction === 'inr-to-npr'
                      ? 'border-blue-700 bg-blue-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <label
                    htmlFor="exchange-inr-amount"
                    className="flex items-center justify-between text-[11px] font-extrabold text-slate-800"
                  >
                    <span className="truncate">🇮🇳 {tr(language, 'Indian (INR)', 'भारु (INR)')}</span>
                    {direction === 'inr-to-npr' && (
                      <span className="text-[9px] px-1 py-0.5 rounded bg-blue-700 text-white shrink-0">
                        {tr(language, 'Given', 'दिएको')}
                      </span>
                    )}
                  </label>
                  <input
                    id="exchange-inr-amount"
                    data-testid="exchange-inr-input"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={inrInput}
                    onChange={(e) => handleInrInputChange(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white font-extrabold text-base sm:text-lg text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              {/* Compact Quick Amount Chips */}
              <div className="flex flex-wrap items-center gap-1">
                {QUICK_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() =>
                      direction === 'npr-to-inr'
                        ? handleNprInputChange(String(amt))
                        : handleInrInputChange(String(amt))
                    }
                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-green-100 border border-slate-200 text-[11px] font-extrabold text-slate-800"
                  >
                    {direction === 'npr-to-inr' ? `Rs.${amt}` : `₹${amt}`}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    hasUserTypedExchange.current = false;
                    setNprInput('');
                    setInrInput('');
                  }}
                  className="ml-auto px-2 py-1 rounded-lg text-[11px] font-bold text-slate-500 hover:bg-slate-100 inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  {tr(language, 'Clear', 'खाली')}
                </button>
              </div>

              {/* Automatic 3-Box Breakdown: Nepali | Indian | Batta */}
              <div
                data-testid="exchange-breakdown-panel"
                className="grid grid-cols-3 gap-1.5"
              >
                <div className="rounded-xl bg-green-50 border border-green-200 p-2 text-center">
                  <div className="text-[10px] font-bold uppercase text-green-800">
                    {tr(language, 'Nepali', 'नेपाली')}
                  </div>
                  <div
                    data-testid="exchange-summary-npr"
                    className="text-sm sm:text-base font-extrabold text-green-900 mt-0.5 truncate"
                  >
                    NPR {formatNum(exchangeSummary.nprAmount)}
                  </div>
                  <div className="text-[10px] text-green-700 font-semibold truncate">
                    {tr(language, 'Base:', 'आधार:')} {formatNum(exchangeSummary.baseNpr)}
                  </div>
                </div>

                <div className="rounded-xl bg-blue-50 border border-blue-200 p-2 text-center">
                  <div className="text-[10px] font-bold uppercase text-blue-800">
                    {tr(language, 'Indian', 'भारु')}
                  </div>
                  <div
                    data-testid="exchange-summary-inr"
                    className="text-sm sm:text-base font-extrabold text-blue-900 mt-0.5 truncate"
                  >
                    ₹ {formatNum(exchangeSummary.inrAmount)}
                  </div>
                  <div className="text-[10px] text-blue-700 font-semibold truncate">
                    {direction === 'npr-to-inr'
                      ? tr(language, 'Give INR', 'भारु दिनुहोस्')
                      : tr(language, 'INR Given', 'भारु दिएको')}
                  </div>
                </div>

                <div className="rounded-xl bg-amber-50 border border-amber-300 p-2 text-center">
                  <div className="text-[10px] font-bold uppercase text-amber-900">
                    {tr(language, 'Batta (बट्टा)', 'बट्टा')}
                  </div>
                  <div
                    data-testid="exchange-summary-batta"
                    className="text-sm sm:text-base font-extrabold text-amber-900 mt-0.5 truncate"
                  >
                    {exchangeSummary.battaAmount >= 0 ? '+' : ''}
                    {formatNum(exchangeSummary.battaAmount)}
                  </div>
                  <div className="text-[10px] text-amber-800 font-semibold truncate">
                    {settings.battaPer100}/₹100
                  </div>
                </div>
              </div>

              {/* Subtle Auto-Save Status Line */}
              <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
                <span className="inline-flex items-center gap-1 font-semibold">
                  {autoSavedLabel ? (
                    <span className="text-green-700 font-bold inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      {tr(language, 'Auto-saved to History', 'हिस्ट्रीमा स्वतः सेभ भयो')}
                    </span>
                  ) : (
                    tr(language, 'Auto-saves to History', 'हिस्ट्रीमा स्वतः सेभ हुन्छ')
                  )}
                </span>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className="text-green-700 font-extrabold hover:underline"
                  >
                    {tr(language, `History (${history.length}) →`, `हिस्ट्री (${history.length}) →`)}
                  </button>
                )}
              </div>
            </>
          ) : activeTab === 'calculator' ? (
            /* Compact Standard Calculator Tab (Fits One Display) */
            <div className="space-y-2">
              <div className="rounded-xl bg-slate-900 text-white px-3.5 py-2.5 text-right space-y-0.5">
                <div
                  data-testid="calc-expression"
                  className="text-xs text-slate-400 font-mono min-h-[16px] break-all"
                >
                  {calcExpr || '0'}
                </div>
                <div
                  data-testid="calc-result"
                  className="text-2xl sm:text-3xl font-extrabold font-mono tracking-tight break-all"
                >
                  {calcResult}
                </div>
                {calcError && (
                  <div className="text-xs text-rose-400 font-semibold">{calcError}</div>
                )}
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={handleCalcClear}
                  className="min-h-[42px] rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-extrabold text-base hover:bg-rose-100"
                >
                  C
                </button>
                <button
                  type="button"
                  onClick={handleCalcBackspace}
                  aria-label="Backspace"
                  className="min-h-[42px] rounded-xl bg-slate-100 border border-slate-200 text-slate-800 font-extrabold inline-flex items-center justify-center hover:bg-slate-200"
                >
                  <Delete className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => appendCalcToken('%')}
                  className="min-h-[42px] rounded-xl bg-slate-100 border border-slate-200 text-slate-800 font-extrabold text-base hover:bg-slate-200"
                >
                  %
                </button>
                <button
                  type="button"
                  onClick={() => appendCalcToken('÷')}
                  className="min-h-[42px] rounded-xl bg-amber-100 border border-amber-300 text-amber-900 font-extrabold text-lg hover:bg-amber-200"
                >
                  ÷
                </button>

                {['7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => appendCalcToken(d)}
                    className="min-h-[42px] rounded-xl bg-white border border-slate-200 text-slate-900 font-extrabold text-lg hover:bg-slate-50"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => appendCalcToken('×')}
                  className="min-h-[42px] rounded-xl bg-amber-100 border border-amber-300 text-amber-900 font-extrabold text-lg hover:bg-amber-200"
                >
                  ×
                </button>

                {['4', '5', '6'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => appendCalcToken(d)}
                    className="min-h-[42px] rounded-xl bg-white border border-slate-200 text-slate-900 font-extrabold text-lg hover:bg-slate-50"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => appendCalcToken('-')}
                  className="min-h-[42px] rounded-xl bg-amber-100 border border-amber-300 text-amber-900 font-extrabold text-lg hover:bg-amber-200"
                >
                  −
                </button>

                {['1', '2', '3'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => appendCalcToken(d)}
                    className="min-h-[42px] rounded-xl bg-white border border-slate-200 text-slate-900 font-extrabold text-lg hover:bg-slate-50"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => appendCalcToken('+')}
                  className="min-h-[42px] rounded-xl bg-amber-100 border border-amber-300 text-amber-900 font-extrabold text-lg hover:bg-amber-200"
                >
                  +
                </button>

                <button
                  type="button"
                  onClick={() => appendCalcToken('00')}
                  className="min-h-[42px] rounded-xl bg-white border border-slate-200 text-slate-900 font-extrabold text-base hover:bg-slate-50"
                >
                  00
                </button>
                <button
                  type="button"
                  onClick={() => appendCalcToken('0')}
                  className="min-h-[42px] rounded-xl bg-white border border-slate-200 text-slate-900 font-extrabold text-lg hover:bg-slate-50"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => appendCalcToken('.')}
                  className="min-h-[42px] rounded-xl bg-white border border-slate-200 text-slate-900 font-extrabold text-lg hover:bg-slate-50"
                >
                  .
                </button>
                <button
                  type="button"
                  onClick={handleCalcEquals}
                  data-testid="calc-equals-btn"
                  className="min-h-[42px] rounded-xl bg-green-700 hover:bg-green-800 text-white font-extrabold text-xl"
                >
                  =
                </button>
              </div>

              {/* Send calculator result directly to NPR/INR Exchange */}
              {Number.parseFloat(calcResult) > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      handleNprInputChange(calcResult);
                      setActiveTab('exchange');
                    }}
                    className="flex-1 min-h-[34px] px-2 rounded-lg bg-green-50 border border-green-200 text-green-900 text-xs font-extrabold hover:bg-green-100"
                  >
                    {tr(language, 'NPR → INR', 'NPR → INR')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleInrInputChange(calcResult);
                      setActiveTab('exchange');
                    }}
                    className="flex-1 min-h-[34px] px-2 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-xs font-extrabold hover:bg-blue-100"
                  >
                    {tr(language, 'INR → NPR', 'INR → NPR')}
                  </button>
                </div>
              )}

              {/* Compact Latest Calc History Line */}
              {history.filter((h) => h.type === 'calc').length > 0 && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-2 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-600">
                    <span>{tr(language, 'Recent (Auto-Saved)', 'पछिल्लो हिसाब')}</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('history')}
                      className="text-green-700 hover:underline font-extrabold"
                    >
                      {tr(language, 'All →', 'सबै →')}
                    </button>
                  </div>
                  <div className="space-y-1">
                    {history
                      .filter(
                        (h): h is Extract<CalculatorHistoryEntry, { type: 'calc' }> =>
                          h.type === 'calc',
                      )
                      .slice(0, 2)
                      .map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleReuseHistoryEntry(item)}
                          className="w-full text-left px-2 py-1 rounded-lg bg-white border border-slate-200 hover:border-green-500 flex items-center justify-between gap-2 text-xs font-mono"
                        >
                          <span className="text-slate-600 truncate">{item.expression}</span>
                          <span className="font-extrabold text-slate-900 shrink-0">
                            = {item.result}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Full Calculator & Exchange History Tab */
            <div data-testid="calculator-history-panel" className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  {tr(
                    language,
                    `Auto-Saved History (${history.length})`,
                    `स्वतः सेभ हिस्ट्री (${history.length})`,
                  )}
                </span>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistory(clearCalculatorHistory())}
                    data-testid="clear-calculator-history-btn"
                    className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {tr(language, 'Clear All', 'सबै मेटाउनुहोस्')}
                  </button>
                )}
              </div>

              {history.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-1.5">
                  <History className="w-7 h-7 text-slate-400 mx-auto" />
                  <p className="text-sm font-bold text-slate-700">
                    {tr(language, 'No history yet.', 'अहिलेसम्म कुनै हिस्ट्री छैन।')}
                  </p>
                  <p className="text-xs text-slate-500">
                    {tr(
                      language,
                      'All calculations & NPR ↔ INR conversions auto-save here.',
                      'सबै हिसाब र नेरु ↔ भारु यहाँ स्वतः सेभ हुन्छ।',
                    )}
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-0.5">
                  {history.map((entry) => (
                    <div
                      key={entry.id}
                      data-testid={`calc-history-item-${entry.type}`}
                      className="rounded-xl bg-white border border-slate-200 hover:border-green-500 p-2.5 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => handleReuseHistoryEntry(entry)}
                        className="flex-1 text-left min-w-0 space-y-0.5"
                      >
                        {entry.type === 'calc' ? (
                          <>
                            <div className="flex items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-extrabold uppercase">
                                {tr(language, 'Calc', 'हिसाब')}
                              </span>
                              <span className="text-[11px] text-slate-400 font-semibold">
                                {formatTimeHHMM(entry.createdAt)}
                              </span>
                            </div>
                            <div className="text-xs text-slate-600 font-mono truncate">
                              {entry.expression}
                            </div>
                            <div className="text-sm font-extrabold text-slate-900 font-mono">
                              = {entry.result}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                {entry.direction === 'npr-to-inr' ? 'NPR → INR' : 'INR → NPR'}
                              </span>
                              <span className="text-[10px] text-slate-500 font-semibold">
                                ₹100={formatNum(entry.effectivePer100)}
                              </span>
                              <span className="text-[11px] text-slate-400 font-semibold">
                                {formatTimeHHMM(entry.createdAt)}
                              </span>
                            </div>
                            <div className="text-sm font-extrabold text-slate-900">
                              NPR {formatNum(entry.nprAmount)} ↔ ₹{formatNum(entry.inrAmount)} INR
                            </div>
                            <div className="text-[11px] text-slate-600 font-semibold">
                              {tr(language, 'Base:', 'आधार:')} {formatNum(entry.baseNpr)} •{' '}
                              {tr(language, 'Batta:', 'बट्टा:')}{' '}
                              <span className="text-amber-800 font-bold">
                                {entry.battaAmount >= 0 ? '+' : ''}
                                {formatNum(entry.battaAmount)}
                              </span>
                            </div>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setHistory(deleteCalculatorHistoryEntry(entry.id))}
                        aria-label={tr(language, 'Delete entry', 'मेटाउनुहोस्')}
                        className="w-8 h-8 rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 inline-flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
