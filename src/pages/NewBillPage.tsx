import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  Printer,
  Save,
  Search,
  ShoppingCart,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {
  Bill,
  BillLineItem,
  GroceryItem,
  PaymentMethod,
  ShopSettings,
} from '../types';
import { useI18n } from '../i18n/I18nContext';
import { calculateBillTotals } from '../utils/calculator';
import {
  formatNPR,
  formatQuantity,
  formatRs,
  formatUnitLabel,
} from '../utils/formatters';
import { createBill } from '../db/database';
import { printBill } from '../printer/printerService';
import { SmartWeightModal } from '../components/SmartWeightModal';
import { CustomItemModal } from '../components/CustomItemModal';
import { BillReceiptModal } from '../components/BillReceiptModal';
import {
  PAYMENT_METHODS,
  formatItemTitle,
  paymentMethodLabel,
  tr,
} from '../components/uiHelpers';

interface NewBillPageProps {
  items: GroceryItem[];
  settings: ShopSettings;
  onBillCreated: (bill: Bill) => Promise<void> | void;
}

export const NewBillPage: React.FC<NewBillPageProps> = ({
  items,
  settings,
  onBillCreated,
}) => {
  const { language } = useI18n();

  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<BillLineItem[]>([]);
  const [discountType, setDiscountType] = useState<'amount' | 'percent'>('amount');
  const [discountInput, setDiscountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [showCustomerFields, setShowCustomerFields] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  // Modals
  const [selectedCatalogItem, setSelectedCatalogItem] = useState<GroceryItem | null>(
    null,
  );
  const [editingLine, setEditingLine] = useState<BillLineItem | null>(null);
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [completedBill, setCompletedBill] = useState<Bill | null>(null);
  const [autoPrintFeedback, setAutoPrintFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.nameEn.toLowerCase().includes(q) ||
        item.nameNe.toLowerCase().includes(q) ||
        (item.barcode && item.barcode.toLowerCase().includes(q)),
    );
  }, [items, searchQuery]);

  const rawDiscount = Number.parseFloat(discountInput);
  const validDiscountValue =
    Number.isFinite(rawDiscount) && rawDiscount > 0 ? rawDiscount : 0;

  const totals = useMemo(
    () => calculateBillTotals(cart, validDiscountValue, discountType),
    [cart, validDiscountValue, discountType],
  );

  const handleAddOrUpdateLine = (line: BillLineItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((existing) => existing.id === line.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = line;
        return next;
      }
      return [...prev, line];
    });
    setSelectedCatalogItem(null);
    setEditingLine(null);
    setShowCustomModal(false);
  };

  const handleRemoveLine = (lineId: string) => {
    setCart((prev) => prev.filter((item) => item.id !== lineId));
  };

  const resetBillForm = () => {
    setCart([]);
    setDiscountInput('');
    setDiscountType('amount');
    setPaymentMethod('CASH');
    setCustomerName('');
    setCustomerPhone('');
    setShowCustomerFields(false);
    setCompletedBill(null);
    setAutoPrintFeedback(null);
    setSaveError(null);
  };

  const handleSaveBill = async () => {
    if (cart.length === 0 || saving) return;
    setSaving(true);
    setSaveError(null);
    setAutoPrintFeedback(null);

    try {
      const bill = await createBill({
        items: cart,
        discount: totals.discount,
        discountType,
        discountValue: validDiscountValue,
        paymentMethod,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        language,
      });

      await onBillCreated(bill);
      setCompletedBill(bill);

      if (settings.printer.autoPrint) {
        try {
          const printRes = await printBill(bill, settings);
          setAutoPrintFeedback({
            type: printRes.success ? 'success' : 'error',
            message: printRes.message,
          });
        } catch (err) {
          setAutoPrintFeedback({
            type: 'error',
            message:
              err instanceof Error
                ? err.message
                : tr(language, 'Auto-print failed.', 'स्वचालित प्रिन्ट असफल भयो।'),
          });
        }
      }
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : tr(language, 'Could not save bill.', 'बिल सुरक्षित गर्न सकिएन।'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-3 sm:px-4 py-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
          {tr(language, 'New Bill', 'नयाँ बिल')}
        </h1>
        <button
          type="button"
          onClick={() => setShowCustomModal(true)}
          data-testid="add-custom-item-btn"
          className="min-h-[44px] px-4 rounded-xl border-2 border-green-700 bg-green-50 hover:bg-green-100 text-green-900 font-bold text-sm inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          {tr(language, 'Add Custom Item', 'अन्य वस्तु थप्नुहोस्')}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Search & Grocery Items Catalog */}
        <section className="lg:col-span-7 space-y-3">
          {/* Search Input */}
          <div className="relative">
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              data-testid="billing-item-search"
              placeholder={tr(
                language,
                'Search item (English, नेपाली, or Barcode)...',
                'सामान खोज्नुहोस् (नाम वा बारकोड)...',
              )}
              className="w-full min-h-[48px] pl-11 pr-10 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white text-base text-slate-900"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={tr(language, 'Clear search', 'खोज मेटाउनुहोस्')}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Item Cards Grid */}
          {filteredItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center space-y-3">
              <p className="text-slate-600 font-medium">
                {tr(
                  language,
                  'No matching grocery items found.',
                  'मिल्दो सामान फेला परेन।',
                )}
              </p>
              <button
                type="button"
                onClick={() => setShowCustomModal(true)}
                className="min-h-[44px] px-4 rounded-xl bg-green-700 text-white font-bold text-sm inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                {tr(language, 'Add as Custom Item', 'अन्य वस्तुको रूपमा थप्नुहोस्')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {filteredItems.map((item) => {
                const title = formatItemTitle(item.nameEn, item.nameNe, language);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedCatalogItem(item)}
                    data-testid={`catalog-item-${item.id}`}
                    className="min-h-[88px] p-3 rounded-xl bg-white border-2 border-slate-200 hover:border-green-600 hover:bg-green-50/60 active:bg-green-100 text-left flex flex-col justify-between shadow-2xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900 text-sm sm:text-base leading-snug break-words">
                        {title.primary}
                      </div>
                      {title.secondary && (
                        <div className="text-xs text-slate-600 leading-snug break-words">
                          {title.secondary}
                        </div>
                      )}
                    </div>
                    <div className="mt-2 pt-1.5 border-t border-slate-100 text-xs sm:text-sm font-extrabold text-green-700">
                      NPR {item.price}/{formatUnitLabel(item.unit, language)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Current Bill Cart & Checkout */}
        <section className="lg:col-span-5 bg-white rounded-2xl border-2 border-slate-200 shadow-sm overflow-hidden">
          {/* Cart Header */}
          <div className="px-4 py-3 bg-green-50 border-b border-green-100 flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <ShoppingCart className="w-5 h-5 text-green-700" />
              <span>{tr(language, 'Current Bill', 'हालको बिल')}</span>
              <span className="px-2 py-0.5 rounded-full bg-green-700 text-white text-xs font-bold">
                {cart.length}
              </span>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-xs font-bold text-red-700 hover:underline px-2 py-1"
              >
                {tr(language, 'Clear All', 'सबै हटाउनुहोस्')}
              </button>
            )}
          </div>

          {/* Cart Items */}
          <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
            {cart.length === 0 ? (
              <div className="p-6 text-center text-slate-500 text-sm">
                {tr(
                  language,
                  'Tap any item on the left to add it to this bill.',
                  'बिलमा थप्न बायाँतर्फको कुनै पनि सामानमा थिच्नुहोस्।',
                )}
              </div>
            ) : (
              cart.map((line) => {
                const title = formatItemTitle(line.nameEn, line.nameNe, language);
                return (
                  <div
                    key={line.id}
                    data-testid={`cart-line-${line.id}`}
                    className="p-3.5 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 text-sm sm:text-base leading-tight">
                        {title.primary}
                        {title.secondary && (
                          <span className="text-slate-500 font-medium text-xs ml-1.5">
                            ({title.secondary})
                          </span>
                        )}
                      </div>
                      <div className="text-xs sm:text-sm text-slate-600 mt-0.5">
                        {formatQuantity(line.quantity, line.quantityUnit, 'en')} × Rs.
                        {line.rate}/{line.rateUnit}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-extrabold text-slate-900 text-sm sm:text-base mr-1">
                        {formatRs(line.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingLine(line)}
                        aria-label={tr(language, `Edit ${line.nameEn}`, `${line.nameNe} सम्पादन`)}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-green-50 hover:text-green-800"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(line.id)}
                        aria-label={tr(language, `Remove ${line.nameEn}`, `${line.nameNe} हटाउनुहोस्`)}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Discount & Totals */}
          <div className="p-4 border-t border-slate-200 space-y-4 bg-slate-50/70">
            {/* Discount Row */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="bill-discount-input"
                  className="text-xs font-bold uppercase tracking-wider text-slate-600"
                >
                  {tr(language, 'Discount (Optional)', 'छुट (ऐच्छिक)')}
                </label>
                <div className="inline-flex rounded-lg border border-slate-300 bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setDiscountType('amount')}
                    className={`px-3 py-1 text-xs font-bold ${
                      discountType === 'amount'
                        ? 'bg-green-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    NPR
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType('percent')}
                    className={`px-3 py-1 text-xs font-bold ${
                      discountType === 'percent'
                        ? 'bg-green-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    %
                  </button>
                </div>
              </div>
              <input
                id="bill-discount-input"
                data-testid="bill-discount-input"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                placeholder={discountType === 'percent' ? '0 %' : '0.00 NPR'}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 focus:border-green-700 focus:outline-none bg-white font-bold text-slate-900"
              />
            </div>

            {/* Subtotal / Discount / LARGE TOTAL */}
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600 font-medium">
                <span>{tr(language, 'Subtotal', 'उप-जम्मा')}</span>
                <span data-testid="bill-subtotal">{formatNPR(totals.subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600 font-medium">
                <span>{tr(language, 'Discount', 'छुट')}</span>
                <span data-testid="bill-discount">
                  - {formatNPR(totals.discount)}
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-green-700 text-white p-4 flex items-center justify-between gap-2">
              <span className="text-base sm:text-lg font-bold uppercase tracking-wide">
                {tr(language, 'Total', 'जम्मा रकम')}
              </span>
              <span
                data-testid="bill-total-amount"
                className="text-2xl sm:text-3xl font-extrabold tracking-tight"
              >
                {formatNPR(totals.total)}
              </span>
            </div>

            {/* Payment Method Selector */}
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                {tr(language, 'Payment Method', 'भुक्तानी माध्यम')}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {PAYMENT_METHODS.map((method) => {
                  const selected = paymentMethod === method;
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      data-testid={`payment-method-${method}`}
                      className={`min-h-[46px] px-2 rounded-xl font-bold text-xs sm:text-sm border-2 ${
                        selected
                          ? 'bg-green-700 text-white border-green-700'
                          : 'bg-white text-slate-800 border-slate-300 hover:border-green-600'
                      }`}
                    >
                      {paymentMethodLabel(method, language)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Optional Customer Details */}
            <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setShowCustomerFields((prev) => !prev)}
                className="w-full min-h-[44px] px-3.5 flex items-center justify-between text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <span className="inline-flex items-center gap-2">
                  <User className="w-4 h-4 text-green-700" />
                  {tr(language, 'Customer Details (Optional)', 'ग्राहक विवरण (ऐच्छिक)')}
                </span>
                {showCustomerFields ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>
              {showCustomerFields && (
                <div className="p-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={tr(language, 'Customer Name', 'ग्राहकको नाम')}
                    className="min-h-[44px] px-3 rounded-lg border border-slate-300 focus:border-green-700 focus:outline-none text-sm"
                  />
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder={tr(language, 'Phone Number', 'फोन नम्बर')}
                    className="min-h-[44px] px-3 rounded-lg border border-slate-300 focus:border-green-700 focus:outline-none text-sm"
                  />
                </div>
              )}
            </div>

            {saveError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm font-medium"
              >
                {saveError}
              </div>
            )}

            {/* Big Green Save Bill / Complete & Print Button */}
            <button
              type="button"
              onClick={handleSaveBill}
              disabled={cart.length === 0 || saving}
              data-testid="save-bill-btn"
              className="w-full min-h-[56px] px-5 rounded-2xl bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:bg-slate-300 disabled:text-slate-500 text-white font-extrabold text-lg inline-flex items-center justify-center gap-2.5 shadow-sm"
            >
              {settings.printer.autoPrint ? (
                <Printer className="w-5 h-5" />
              ) : (
                <Save className="w-5 h-5" />
              )}
              <span>
                {saving
                  ? tr(language, 'Saving Bill...', 'बिल सुरक्षित हुँदैछ...')
                  : settings.printer.autoPrint
                    ? tr(language, 'Complete & Print Bill', 'बिल सुरक्षित र प्रिन्ट गर्नुहोस्')
                    : tr(language, 'Save Bill', 'बिल सुरक्षित गर्नुहोस्')}
              </span>
            </button>
          </div>
        </section>
      </div>

      {/* Smart Weight Calculator Modal (for adding or editing) */}
      {(selectedCatalogItem || editingLine) && (
        <SmartWeightModal
          item={selectedCatalogItem ?? undefined}
          existingLine={editingLine ?? undefined}
          onConfirm={handleAddOrUpdateLine}
          onClose={() => {
            setSelectedCatalogItem(null);
            setEditingLine(null);
          }}
        />
      )}

      {/* Manual Custom Item Modal */}
      {showCustomModal && (
        <CustomItemModal
          onConfirm={handleAddOrUpdateLine}
          onClose={() => setShowCustomModal(false)}
        />
      )}

      {/* Bill Completed Receipt Modal */}
      {completedBill && (
        <BillReceiptModal
          bill={completedBill}
          settings={settings}
          isNewBillSuccess={true}
          initialPrintFeedback={autoPrintFeedback}
          onStartNewBill={resetBillForm}
          onClose={resetBillForm}
        />
      )}
    </main>
  );
};
