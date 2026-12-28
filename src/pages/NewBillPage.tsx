import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Edit3,
  MessageCircle,
  Plus,
  Printer,
  Save,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  Bill,
  BillLineItem,
  Customer,
  CustomerPayment,
  GroceryItem,
  PaymentMethod,
  ShopSettings,
} from '../types';
import { useI18n } from '../i18n/I18nContext';
import {
  calculateBillTotalsWithTax,
  calculateBoxPieceRate,
  computeCustomerLedgerSummary,
} from '../utils/calculator';
import {
  formatNPR,
  formatQuantity,
  formatRs,
  formatUnitLabel,
} from '../utils/formatters';
import {
  CURRENCY_EXCHANGE_EVENT,
  type CurrencyExchangeSettings,
  convertInrToNpr,
  convertNprToInr,
  getEffectiveNprPer100Inr,
  loadExchangeSettings,
} from '../utils/currencyExchange';
import { transliterateToNepali } from '../utils/transliterate';
import { createBill, saveCustomer, saveItem, updateBill } from '../db/database';
import { printBill } from '../printer/printerService';
import { SmartWeightModal } from '../components/SmartWeightModal';
import {
  CustomItemModal,
  type CustomItemCatalogDraft,
} from '../components/CustomItemModal';
import {
  BillReceiptModal,
  shareBillDirectToWhatsApp,
} from '../components/BillReceiptModal';
import {
  PAYMENT_METHODS,
  formatItemTitle,
  paymentMethodLabel,
  tr,
} from '../components/uiHelpers';

interface NewBillPageProps {
  items: GroceryItem[];
  settings: ShopSettings;
  customers?: Customer[];
  bills?: Bill[];
  customerPayments?: CustomerPayment[];
  initialCustomerId?: string | null;
  onInitialCustomerConsumed?: () => void;
  editingBill?: Bill | null;
  onCancelEdit?: () => void;
  onBillUpdated?: (bill: Bill) => Promise<void> | void;
  onEditBill?: (bill: Bill) => void;
  onCustomerAdded?: () => Promise<void> | void;
  onItemsChanged?: () => Promise<void> | void;
  onBillCreated: (bill: Bill) => Promise<void> | void;
  onOpenCalculator?: () => void;
}

export const NewBillPage: React.FC<NewBillPageProps> = ({
  items,
  settings,
  customers = [],
  bills = [],
  customerPayments = [],
  initialCustomerId = null,
  onInitialCustomerConsumed,
  editingBill = null,
  onCancelEdit,
  onBillUpdated,
  onEditBill,
  onCustomerAdded,
  onItemsChanged,
  onBillCreated,
  onOpenCalculator,
}) => {
  const { language } = useI18n();

  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<BillLineItem[]>([]);
  const [discountType, setDiscountType] = useState<'amount' | 'percent'>('amount');
  const [discountInput, setDiscountInput] = useState('');
  const [vatEnabled, setVatEnabled] = useState<boolean>(
    Boolean(settings.defaultVatEnabled),
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() =>
    initialCustomerId ? 'CREDIT' : 'CASH',
  );
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [cashReceivedCurrency, setCashReceivedCurrency] = useState<'NPR' | 'INR'>('NPR');
  const [exchangeSettings, setExchangeSettings] = useState<CurrencyExchangeSettings>(() =>
    loadExchangeSettings(),
  );
  const [creditPaidInput, setCreditPaidInput] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    initialCustomerId ?? '',
  );
  const [customerSearch, setCustomerSearch] = useState('');
  const [showQuickAddCustomer, setShowQuickAddCustomer] = useState(false);
  const [quickCustNameEn, setQuickCustNameEn] = useState('');
  const [quickCustNameNe, setQuickCustNameNe] = useState('');
  const [quickCustNameNeManual, setQuickCustNameNeManual] = useState(false);
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [quickCustAddress, setQuickCustAddress] = useState('');
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [showCustomerFields, setShowCustomerFields] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerCountryCode, setCustomerCountryCode] = useState<'+977' | '+91'>('+977');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerPanVat, setCustomerPanVat] = useState('');

  useEffect(() => {
    if (!editingBill) return;
    setCart(editingBill.items.map((line) => ({ ...line })));
    const nextDiscType = editingBill.discountType ?? 'amount';
    setDiscountType(nextDiscType);
    const nextDiscVal =
      editingBill.discountValue !== undefined
        ? editingBill.discountValue
        : editingBill.discount;
    setDiscountInput(nextDiscVal > 0 ? String(nextDiscVal) : '');
    setVatEnabled(Boolean(editingBill.vatEnabled));
    setPaymentMethod(editingBill.paymentMethod);

    if (editingBill.paymentMethod === 'CREDIT') {
      setCreditPaidInput(
        typeof editingBill.paidAmount === 'number' && editingBill.paidAmount > 0
          ? String(editingBill.paidAmount)
          : '',
      );
      setCashReceivedInput('');
      setCashReceivedCurrency('NPR');
    } else if (
      editingBill.paymentMethod === 'CASH' &&
      typeof editingBill.cashReceived === 'number' &&
      editingBill.cashReceived > 0
    ) {
      if (editingBill.receivedCurrency === 'INR' && editingBill.receivedInrAmount) {
        setCashReceivedCurrency('INR');
        setCashReceivedInput(String(editingBill.receivedInrAmount));
      } else {
        setCashReceivedCurrency('NPR');
        setCashReceivedInput(String(editingBill.cashReceived));
      }
      setCreditPaidInput('');
    } else {
      setCashReceivedInput('');
      setCashReceivedCurrency('NPR');
      setCreditPaidInput('');
    }

    setSelectedCustomerId(editingBill.customerId ?? '');
    setCustomerName(editingBill.customerName ?? '');
    const rawPhone = (editingBill.customerPhone ?? '').trim();
    if (rawPhone.startsWith('+91')) {
      setCustomerCountryCode('+91');
      setCustomerPhone(rawPhone.slice(3).trim());
    } else if (rawPhone.startsWith('+977')) {
      setCustomerCountryCode('+977');
      setCustomerPhone(rawPhone.slice(4).trim());
    } else {
      setCustomerCountryCode('+977');
      setCustomerPhone(rawPhone);
    }
    setCustomerPanVat(editingBill.customerPanVat ?? '');
    setShowCustomerFields(
      Boolean(
        editingBill.customerName ||
          editingBill.customerPhone ||
          editingBill.customerPanVat,
      ),
    );
    setCompletedBill(null);
    setAutoPrintFeedback(null);
    setSaveError(null);
  }, [editingBill]);

  React.useEffect(() => {
    if (initialCustomerId && !editingBill) {
      const found = customers.find((c) => c.id === initialCustomerId);
      setSelectedCustomerId(initialCustomerId);
      setPaymentMethod('CREDIT');
      if (found) {
        setCustomerName(
          found.nameNe && found.nameNe !== found.nameEn
            ? `${found.nameEn} (${found.nameNe})`
            : found.nameEn || found.nameNe,
        );
        setCustomerPhone(found.phone ?? '');
        setCustomerPanVat(found.panVat ?? '');
      }
      onInitialCustomerConsumed?.();
    }
  }, [initialCustomerId, customers, onInitialCustomerConsumed, editingBill]);

  // Keep live exchange rate & Batta synced whenever updated in the F9 modal
  useEffect(() => {
    const handleExchangeUpdate = () => {
      setExchangeSettings(loadExchangeSettings());
    };
    window.addEventListener(CURRENCY_EXCHANGE_EVENT, handleExchangeUpdate);
    return () => window.removeEventListener(CURRENCY_EXCHANGE_EVENT, handleExchangeUpdate);
  }, []);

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
    () =>
      calculateBillTotalsWithTax(
        cart,
        validDiscountValue,
        discountType,
        vatEnabled,
        13,
        true,
      ),
    [cart, validDiscountValue, discountType, vatEnabled],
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

  const handleCustomItemConfirm = (
    line: BillLineItem,
    catalogDraft?: CustomItemCatalogDraft,
  ) => {
    // Immediately add to cart & close modal for instant UI response
    handleAddOrUpdateLine(line);
    if (catalogDraft) {
      const existingMatch = items.find(
        (it) =>
          it.nameEn.trim().toLowerCase() ===
          catalogDraft.nameEn.trim().toLowerCase(),
      );
      void saveItem({
        id: existingMatch?.id,
        nameEn: catalogDraft.nameEn,
        nameNe: catalogDraft.nameNe,
        price: catalogDraft.price,
        unit: catalogDraft.unit,
        piecesPerBox: catalogDraft.piecesPerBox,
        piecePrice: catalogDraft.piecePrice,
      })
        .then(async (saved) => {
          setCart((prev) =>
            prev.map((entry) =>
              entry.id === line.id ? { ...entry, itemId: saved.id } : entry,
            ),
          );
          setSearchQuery('');
          await onItemsChanged?.();
        })
        .catch(() => {
          // Keep cart line intact even if catalog save fails
        });
    }
  };

  const handleRemoveLine = (lineId: string) => {
    setCart((prev) => prev.filter((item) => item.id !== lineId));
  };

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  const selectedCustomerLedger = useMemo(() => {
    if (!selectedCustomerId) return null;
    return computeCustomerLedgerSummary(selectedCustomerId, bills, customerPayments);
  }, [selectedCustomerId, bills, customerPayments]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.nameEn.toLowerCase().includes(q) ||
        c.nameNe.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.address && c.address.toLowerCase().includes(q)),
    );
  }, [customers, customerSearch]);

  const handleSelectCustomer = (cust: Customer | null) => {
    if (!cust) {
      setSelectedCustomerId('');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerPanVat('');
      return;
    }
    setSelectedCustomerId(cust.id);
    setCustomerName(
      cust.nameNe && cust.nameNe !== cust.nameEn
        ? `${cust.nameEn} (${cust.nameNe})`
        : cust.nameEn || cust.nameNe,
    );
    setCustomerPhone(cust.phone ?? '');
    setCustomerPanVat(cust.panVat ?? '');
    setSaveError(null);
  };

  const handleQuickAddCustomer = async () => {
    const en = quickCustNameEn.trim();
    const ne = quickCustNameNe.trim();
    if (!en && !ne) {
      setSaveError(
        tr(language, 'Please enter customer name.', 'कृपया ग्राहकको नाम लेख्नुहोस्।'),
      );
      return;
    }
    setAddingCustomer(true);
    setSaveError(null);
    try {
      const created = await saveCustomer({
        nameEn: en || ne,
        nameNe: ne || transliterateToNepali(en),
        phone: quickCustPhone.trim() || undefined,
        address: quickCustAddress.trim() || undefined,
      });
      await onCustomerAdded?.();
      handleSelectCustomer(created);
      setShowQuickAddCustomer(false);
      setQuickCustNameEn('');
      setQuickCustNameNe('');
      setQuickCustNameNeManual(false);
      setQuickCustPhone('');
      setQuickCustAddress('');
      setCustomerSearch('');
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : tr(language, 'Could not add customer.', 'ग्राहक थप्न सकिएन।'),
      );
    } finally {
      setAddingCustomer(false);
    }
  };

  const resetBillForm = () => {
    setCart([]);
    setDiscountInput('');
    setDiscountType('amount');
    setVatEnabled(Boolean(settings.defaultVatEnabled));
    setPaymentMethod('CASH');
    setCashReceivedInput('');
    setCashReceivedCurrency('NPR');
    setCreditPaidInput('');
    setSelectedCustomerId('');
    setCustomerSearch('');
    setShowQuickAddCustomer(false);
    setCustomerName('');
    setCustomerCountryCode('+977');
    setCustomerPhone('');
    setCustomerPanVat('');
    setShowCustomerFields(false);
    setCompletedBill(null);
    setAutoPrintFeedback(null);
    setSaveError(null);
  };

  const rawCreditPaid = Number.parseFloat(creditPaidInput);
  const validCreditPaid =
    paymentMethod === 'CREDIT' && Number.isFinite(rawCreditPaid) && rawCreditPaid > 0
      ? Math.min(rawCreditPaid, totals.total)
      : 0;
  const creditDueNow =
    paymentMethod === 'CREDIT' ? Math.max(0, totals.total - validCreditPaid) : 0;

  const handleSaveBill = async (options?: { sendWhatsApp?: boolean }) => {
    if (cart.length === 0 || saving) return;

    if (paymentMethod === 'CREDIT' && !selectedCustomerId) {
      setSaveError(
        tr(
          language,
          'Please select or add a customer for a Credit (बाँकी) bill.',
          'बाँकी (Credit) बिलको लागि कृपया ग्राहक छान्नुहोस् वा नयाँ थप्नुहोस्।',
        ),
      );
      return;
    }

    setSaving(true);
    setSaveError(null);
    setAutoPrintFeedback(null);

    const formatPhoneWithCode = (raw: string, code: '+977' | '+91'): string | undefined => {
      const trimmed = raw.trim();
      if (!trimmed) return undefined;
      if (trimmed.startsWith('+')) return trimmed;
      const digits = trimmed.replace(/\D+/g, '');
      if (!digits) return undefined;
      if (digits.startsWith('977') && digits.length >= 12) return `+${digits}`;
      if (digits.startsWith('91') && digits.length === 12) return `+${digits}`;
      const localDigits = digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
      return `${code}${localDigits}`;
    };

    try {
      const formattedCustomerPhone = formatPhoneWithCode(customerPhone, customerCountryCode);
      const parsedCash = Number.parseFloat(cashReceivedInput);
      const hasValidCashInput =
        paymentMethod === 'CASH' && Number.isFinite(parsedCash) && parsedCash > 0;
      const inrConversion =
        hasValidCashInput && cashReceivedCurrency === 'INR'
          ? convertInrToNpr(parsedCash, exchangeSettings)
          : null;
      const effectiveCashReceivedNpr = hasValidCashInput
        ? cashReceivedCurrency === 'INR'
          ? inrConversion!.totalNpr
          : parsedCash
        : undefined;
      const effectiveChangeReturnedNpr =
        effectiveCashReceivedNpr !== undefined
          ? Math.max(0, effectiveCashReceivedNpr - totals.total)
          : undefined;

      const billInput = {
        items: cart,
        discount: totals.discount,
        discountType,
        discountValue: validDiscountValue,
        vatEnabled,
        vatRate: vatEnabled ? 13 : 0,
        roundToWhole: true,
        paymentMethod,
        customerId: selectedCustomerId || undefined,
        paidAmount: paymentMethod === 'CREDIT' ? validCreditPaid : undefined,
        cashReceived: effectiveCashReceivedNpr,
        changeReturned: effectiveChangeReturnedNpr,
        receivedCurrency: hasValidCashInput ? cashReceivedCurrency : undefined,
        receivedInrAmount: inrConversion ? inrConversion.inrAmount : undefined,
        exchangeBatta: inrConversion ? inrConversion.battaAmount : undefined,
        customerName: customerName.trim() || undefined,
        customerPhone: formattedCustomerPhone,
        customerPanVat: customerPanVat.trim() || undefined,
        language,
      };

      const bill = editingBill
        ? await updateBill(editingBill.id, billInput)
        : await createBill(billInput);

      if (editingBill) {
        await onBillUpdated?.(bill);
      } else {
        await onBillCreated(bill);
      }
      setCompletedBill(bill);

      if (options?.sendWhatsApp) {
        const waFeedback = await shareBillDirectToWhatsApp(
          bill,
          settings,
          settings.printer.paperSize || '58mm',
          language,
        );
        if (waFeedback) {
          setAutoPrintFeedback(waFeedback);
        }
      } else if (settings.printer.autoPrint) {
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
    <main className="w-full max-w-5xl lg:max-w-none mx-auto px-3 sm:px-4 py-3 lg:py-2 pb-8 lg:pb-2 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col lg:overflow-hidden">
      {editingBill && (
        <div
          data-testid="editing-bill-banner"
          className="mb-2.5 px-3.5 py-2 rounded-xl bg-amber-50 border-2 border-amber-400 text-amber-950 flex flex-wrap items-center justify-between gap-2 shrink-0"
        >
          <div className="text-xs sm:text-sm font-extrabold">
            {tr(
              language,
              `Editing Bill #${editingBill.billNumber} — Original bill number & date stay unchanged`,
              `बिल #${editingBill.billNumber} एडिट हुँदैछ — पुरानो बिल नं र मिति सुरक्षित रहनेछ`,
            )}
          </div>
          {onCancelEdit && (
            <button
              type="button"
              data-testid="cancel-edit-bill-btn"
              onClick={onCancelEdit}
              className="px-3 py-1 rounded-lg bg-white border border-amber-400 hover:bg-amber-100 text-xs font-bold text-amber-950"
            >
              {tr(language, 'Cancel Edit', 'एडिट रद्द गर्नुहोस्')}
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-3 items-start lg:items-stretch lg:flex-1 lg:min-h-0">
        {/* LEFT COLUMN: Header + Search + Scrollable Compact Grocery Items Catalog */}
        <section className="lg:col-span-7 xl:col-span-8 flex flex-col gap-2.5 lg:gap-2 lg:min-h-0 lg:h-full">
          {/* Compact Top Bar: Title + Search + Add Custom Item */}
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
            <h1 className="text-xl sm:text-2xl lg:text-lg font-extrabold text-slate-900 shrink-0 mr-auto lg:mr-1">
              {editingBill
                ? tr(
                    language,
                    `Edit #${editingBill.billNumber}`,
                    `एडिट #${editingBill.billNumber}`,
                  )
                : tr(language, 'New Bill', 'नयाँ बिल')}
            </h1>

            {/* Search Input (inline on PC, full-width below on mobile) */}
            <div className="relative order-3 lg:order-2 w-full lg:flex-1">
              <Search className="w-5 h-5 lg:w-4 lg:h-4 text-slate-400 absolute left-3.5 lg:left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredItems.length > 0 && searchQuery.trim()) {
                    e.preventDefault();
                    setSelectedCatalogItem(filteredItems[0]);
                  }
                }}
                data-testid="billing-item-search"
                placeholder={tr(
                  language,
                  'Search item (English, नेपाली, or Barcode)...',
                  'सामान खोज्नुहोस् (नाम वा बारकोड)...',
                )}
                className="w-full min-h-[46px] lg:min-h-[38px] pl-11 lg:pl-9 pr-10 rounded-xl lg:rounded-lg border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white text-base lg:text-sm text-slate-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={tr(language, 'Clear search', 'खोज मेटाउनुहोस्')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] lg:min-h-[28px] lg:min-w-[28px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {onOpenCalculator && (
              <button
                type="button"
                onClick={onOpenCalculator}
                data-testid="newbill-calculator-btn"
                title={tr(
                  language,
                  'Calculator & NPR-INR Batta (F9)',
                  'क्याल्कुलेटर र नेरु-भारु बट्टा (F9)',
                )}
                className="order-2 lg:order-3 min-h-[44px] lg:min-h-[38px] px-3 lg:px-2.5 rounded-xl lg:rounded-lg border-2 border-amber-500 bg-amber-50 hover:bg-amber-100 text-amber-950 font-extrabold text-xs inline-flex items-center gap-1.5 shrink-0"
              >
                <Calculator className="w-4 h-4 text-amber-700" />
                <span>{tr(language, 'Calc / INR', 'हिसाब / भारु')}</span>
                <kbd className="hidden xl:inline-block px-1 py-0.5 rounded bg-amber-200/80 text-[10px] font-mono">
                  F9
                </kbd>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowCustomModal(true)}
              data-testid="add-custom-item-btn"
              className="order-2 lg:order-4 min-h-[44px] lg:min-h-[38px] px-4 lg:px-3 rounded-xl lg:rounded-lg border-2 border-green-700 bg-green-50 hover:bg-green-100 text-green-900 font-bold text-sm lg:text-xs inline-flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4" />
              {tr(language, 'Add Custom Item', 'अन्य वस्तु थप्नुहोस्')}
            </button>
          </div>

          {/* Item Cards Grid — Scrolls smoothly inside Left Pane on PC */}
          <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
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
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
                {filteredItems.map((item) => {
                  const title = formatItemTitle(item.nameEn, item.nameNe, language);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedCatalogItem(item)}
                      data-testid={`catalog-item-${item.id}`}
                      className="min-h-[84px] lg:min-h-[70px] p-2.5 lg:p-2 rounded-xl lg:rounded-lg bg-white border-2 lg:border border-slate-200 hover:border-green-600 hover:bg-green-50/60 active:bg-green-100 text-left flex flex-col justify-between shadow-2xs transition-colors"
                    >
                      <div>
                        <div className="font-bold text-slate-900 text-sm lg:text-[13px] leading-snug break-words">
                          {title.primary}
                        </div>
                        {title.secondary && (
                          <div className="text-xs lg:text-[11px] text-slate-500 leading-tight break-words">
                            {title.secondary}
                          </div>
                        )}
                      </div>
                      <div className="mt-1.5 pt-1 border-t border-slate-100 space-y-0.5">
                        <div className="text-xs font-extrabold text-green-700">
                          NPR {item.price}/{formatUnitLabel(item.unit, language)}
                        </div>
                        {item.unit === 'Box' &&
                          item.piecesPerBox &&
                          item.piecesPerBox > 0 && (
                            <div className="text-[10px] font-semibold text-amber-800 leading-tight">
                              {item.piecesPerBox} {tr(language, 'pcs', 'पिस')} • Rs.
                              {item.piecePrice && item.piecePrice > 0
                                ? item.piecePrice
                                : calculateBoxPieceRate(item.price, item.piecesPerBox)}
                              /{tr(language, 'pc', 'पिस')}
                            </div>
                          )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: Fixed-Height Current Bill Cart (Scrollable Items + Pinned Bottom Totals & Save) */}
        <section className="lg:col-span-5 xl:col-span-4 bg-white rounded-2xl lg:rounded-xl border-2 border-slate-200 shadow-sm overflow-hidden flex flex-col lg:h-full lg:min-h-0">
          {/* 1. Fixed Cart Header */}
          <div className="px-4 lg:px-3 py-2.5 lg:py-2 bg-green-50 border-b border-green-100 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-base lg:text-sm">
              <ShoppingCart className="w-5 h-5 lg:w-4 lg:h-4 text-green-700" />
              <span>{tr(language, 'Current Bill', 'हालको बिल')}</span>
              <span className="px-2 py-0.5 rounded-full bg-green-700 text-white text-xs font-bold">
                {cart.length}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCustomerFields((prev) => !prev)}
                className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                  showCustomerFields || customerPanVat
                    ? 'bg-green-700 text-white border-green-700'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-green-600'
                }`}
                title={tr(language, 'Optional Buyer PAN / VAT', 'ऐच्छिक ग्राहक PAN / VAT')}
              >
                {tr(language, '+ PAN/VAT', '+ पान/भ्याट')}
              </button>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs font-bold text-red-700 hover:underline px-1.5 py-0.5"
                >
                  {tr(language, 'Clear All', 'सबै हटाउनुहोस्')}
                </button>
              )}
            </div>
          </div>

          {/* 1b. Quick Optional Customer Name + Country Code (+977/+91) + WhatsApp Phone Bar right at TOP */}
          <div className="px-3 py-2 lg:py-1.5 bg-white border-b border-slate-200 space-y-1.5 shrink-0">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                data-testid="quick-bill-customer-name"
                placeholder={tr(language, 'Customer Name (Opt.)', 'ग्राहकको नाम (ऐच्छिक)')}
                className="flex-1 min-w-0 min-h-[38px] lg:min-h-[32px] px-2 rounded-lg border border-slate-300 focus:border-green-700 focus:outline-none text-xs font-medium text-slate-900"
              />
              <div className="flex items-center flex-1 min-w-0 rounded-lg border border-slate-300 focus-within:border-green-700 bg-white overflow-hidden">
                <select
                  aria-label={tr(language, 'Country Code', 'देश कोड')}
                  data-testid="customer-country-code"
                  value={customerCountryCode}
                  onChange={(e) => setCustomerCountryCode(e.target.value as '+977' | '+91')}
                  className="min-h-[36px] lg:min-h-[30px] pl-1.5 pr-1 bg-slate-100 border-r border-slate-300 text-[11px] font-extrabold text-slate-800 focus:outline-none shrink-0"
                >
                  <option value="+977">🇳🇵 +977</option>
                  <option value="+91">🇮🇳 +91</option>
                </select>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  data-testid="quick-bill-customer-phone"
                  placeholder={tr(language, 'WhatsApp No.', 'WhatsApp नं.')}
                  className="w-full min-w-0 min-h-[36px] lg:min-h-[30px] px-2 focus:outline-none text-xs font-medium text-slate-900"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleSaveBill({ sendWhatsApp: true })}
                disabled={cart.length === 0 || saving}
                data-testid="top-direct-whatsapp-btn"
                title={tr(
                  language,
                  'Save Bill & Send Directly on WhatsApp',
                  'बिल सेभ गरी सिधै WhatsApp मा पठाउनुहोस्',
                )}
                className="min-h-[38px] lg:min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold text-xs inline-flex items-center justify-center gap-1 shrink-0"
              >
                <MessageCircle className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
                <span className="hidden sm:inline">WA</span>
              </button>
            </div>
            {showCustomerFields && (
              <input
                type="text"
                value={customerPanVat}
                onChange={(e) => setCustomerPanVat(e.target.value)}
                data-testid="customer-pan-vat-input"
                placeholder={tr(
                  language,
                  'Buyer PAN / VAT No. (Optional)',
                  'ग्राहकको PAN / VAT नं. (ऐच्छिक)',
                )}
                className="w-full min-h-[34px] lg:min-h-[30px] px-2.5 rounded-lg border border-slate-300 focus:border-green-700 focus:outline-none text-xs font-mono"
              />
            )}
          </div>

          {/* 2. Scrollable Added Items List (Grows to fill middle; ONLY this scrolls when adding many items) */}
          <div className="divide-y divide-slate-100 max-h-[340px] lg:max-h-none lg:flex-1 lg:min-h-[110px] overflow-y-auto">
            {cart.length === 0 ? (
              <div className="p-6 lg:p-4 text-center text-slate-500 text-sm lg:text-xs">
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
                    className="p-3 lg:px-3 lg:py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 text-sm lg:text-[13px] leading-tight">
                        {title.primary}
                        {title.secondary && (
                          <span className="text-slate-500 font-medium text-xs lg:text-[11px] ml-1">
                            ({title.secondary})
                          </span>
                        )}
                      </div>
                      <div className="text-xs lg:text-[11px] text-slate-600 mt-0.5">
                        {formatQuantity(line.quantity, line.quantityUnit, 'en')} × Rs.
                        {line.rate}/{line.rateUnit}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="font-extrabold text-slate-900 text-sm lg:text-[13px] mr-1">
                        {formatRs(line.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingLine(line)}
                        aria-label={tr(language, `Edit ${line.nameEn}`, `${line.nameNe} सम्पादन`)}
                        className="min-h-[36px] min-w-[36px] lg:min-h-[28px] lg:min-w-[28px] inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-green-50 hover:text-green-800"
                      >
                        <Edit3 className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(line.id)}
                        aria-label={tr(language, `Remove ${line.nameEn}`, `${line.nameNe} हटाउनुहोस्`)}
                        className="min-h-[36px] min-w-[36px] lg:min-h-[28px] lg:min-w-[28px] inline-flex items-center justify-center rounded-lg border border-slate-200 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 3. FIXED BOTTOM DOCK: Discount, VAT, TOTAL, Payment & Save Bill (Always Pinned at Bottom on PC) */}
          <div className="shrink-0 p-3.5 lg:p-2.5 border-t-2 border-slate-200 space-y-2.5 lg:space-y-1.5 bg-slate-50/90">
            {/* Compact 2-Col Row on PC: Discount + 13% VAT Toggle */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 lg:gap-1.5">
              {/* Discount Box */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label
                    htmlFor="bill-discount-input"
                    className="text-[11px] font-bold uppercase tracking-wider text-slate-600"
                  >
                    {tr(language, 'Discount', 'छुट')}
                  </label>
                  <div className="inline-flex rounded-md border border-slate-300 bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setDiscountType('amount')}
                      className={`px-2 py-0.5 text-[11px] font-bold ${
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
                      className={`px-2 py-0.5 text-[11px] font-bold ${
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
                  className="w-full min-h-[40px] lg:min-h-[32px] px-2.5 rounded-lg border border-slate-300 focus:border-green-700 focus:outline-none bg-white font-bold text-sm lg:text-xs text-slate-900"
                />
              </div>

              {/* 13% VAT Toggle Switch */}
              <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 lg:py-1.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 leading-tight">
                    {tr(language, '13% VAT', '१३% भ्याट')}
                  </div>
                  <div className="text-[10px] text-slate-500 leading-tight truncate">
                    {vatEnabled
                      ? tr(language, 'ON (Tax Bill)', 'अन (VAT Bill)')
                      : tr(language, 'OFF (Standard)', 'अफ (सामान्य)')}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={vatEnabled}
                  data-testid="bill-vat-toggle"
                  onClick={() => setVatEnabled((prev) => !prev)}
                  className={`min-w-[46px] h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                    vatEnabled ? 'bg-green-700 justify-end' : 'bg-slate-300 justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                </button>
              </div>
            </div>

            {/* Compact Subtotal / Discount / Taxable / VAT / Round Off */}
            <div className="space-y-0.5 text-xs">
              <div className="flex justify-between text-slate-600 font-medium">
                <span>
                  {tr(language, 'Subtotal', 'उप-जम्मा')}:{' '}
                  <strong data-testid="bill-subtotal" className="text-slate-800">
                    {formatNPR(totals.subtotal)}
                  </strong>
                </span>
                <span>
                  {tr(language, 'Discount', 'छुट')}:{' '}
                  <strong data-testid="bill-discount" className="text-slate-800">
                    - {formatNPR(totals.discount)}
                  </strong>
                </span>
              </div>
              {vatEnabled && (
                <div className="flex justify-between text-slate-700 font-medium">
                  <span>
                    {tr(language, 'Taxable', 'करयोग्य')}:{' '}
                    <span data-testid="bill-taxable-amount">
                      {formatNPR(totals.taxableAmount)}
                    </span>
                  </span>
                  <span className="text-green-800 font-bold">
                    {tr(language, 'VAT (13%)', 'भ्याट (१३%)')}:{' '}
                    <span data-testid="bill-vat-amount">
                      + {formatNPR(totals.vatAmount)}
                    </span>
                  </span>
                </div>
              )}
              {totals.roundOff !== 0 && (
                <div className="flex justify-between text-slate-700 font-semibold">
                  <span>{tr(language, 'Round Off', 'राउन्डिङ')}</span>
                  <span data-testid="bill-round-off">
                    {totals.roundOff > 0 ? '+ ' : '- '}
                    {formatNPR(Math.abs(totals.roundOff))}
                  </span>
                </div>
              )}
            </div>

            {/* Prominent Compact TOTAL Banner */}
            <div className="rounded-xl bg-green-700 text-white px-3.5 py-2.5 lg:py-2 flex items-center justify-between gap-2">
              <span className="text-sm lg:text-sm font-bold uppercase tracking-wide">
                {tr(language, 'Total', 'जम्मा रकम')}
              </span>
              <span
                data-testid="bill-total-amount"
                className="text-2xl lg:text-xl font-extrabold tracking-tight"
              >
                {formatNPR(totals.total, false)}
              </span>
            </div>

            {/* Payment Method Selector */}
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                {tr(language, 'Payment Method', 'भुक्तानी माध्यम')}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                {PAYMENT_METHODS.map((method) => {
                  const selected = paymentMethod === method;
                  const isCreditBtn = method === 'CREDIT';
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(method);
                        setSaveError(null);
                      }}
                      data-testid={`payment-method-${method}`}
                      className={`min-h-[42px] lg:min-h-[34px] px-1.5 rounded-lg font-bold text-xs lg:text-[11px] border-2 ${
                        selected
                          ? isCreditBtn
                            ? 'bg-rose-700 text-white border-rose-700'
                            : 'bg-green-700 text-white border-green-700'
                          : isCreditBtn
                            ? 'bg-rose-50 text-rose-800 border-rose-300 hover:border-rose-600'
                            : 'bg-white text-slate-800 border-slate-300 hover:border-green-600'
                      }`}
                    >
                      {paymentMethodLabel(method, language)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional expandable sub-panels (bounded max-height on PC so Save Bill NEVER leaves viewport) */}
            {(paymentMethod === 'CREDIT' ||
              (paymentMethod === 'CASH' && totals.total > 0)) && (
              <div className="lg:max-h-[155px] lg:overflow-y-auto space-y-2 lg:pr-0.5">
                {/* Credit / बाँकी Customer Selection & Partial Payment */}
                {paymentMethod === 'CREDIT' && (
                  <div
                    data-testid="credit-customer-panel"
                    className="rounded-xl border-2 border-rose-300 bg-rose-50/70 p-3 lg:p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-extrabold uppercase tracking-wider text-rose-900">
                        {tr(language, 'Credit Customer (बाँकी खाता)', 'बाँकी ग्राहक छान्नुहोस् *')}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowQuickAddCustomer((prev) => !prev)}
                        data-testid="quick-add-customer-toggle"
                        className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        {showQuickAddCustomer
                          ? tr(language, 'Cancel', 'बन्द')
                          : tr(language, '+ New Customer', '+ नयाँ ग्राहक')}
                      </button>
                    </div>

                    {showQuickAddCustomer ? (
                      <div className="rounded-lg bg-white border border-rose-200 p-2.5 space-y-2">
                        <input
                          type="text"
                          value={quickCustNameEn}
                          onChange={(e) => {
                            const val = e.target.value;
                            setQuickCustNameEn(val);
                            if (!quickCustNameNeManual) {
                              setQuickCustNameNe(transliterateToNepali(val));
                            }
                          }}
                          data-testid="quick-cust-name-en"
                          placeholder={tr(language, 'Customer Name (English)', 'ग्राहकको नाम (अंग्रेजी)')}
                          className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 focus:border-rose-600 focus:outline-none text-sm"
                        />
                        <input
                          type="text"
                          value={quickCustNameNe}
                          onChange={(e) => {
                            setQuickCustNameNeManual(true);
                            setQuickCustNameNe(e.target.value);
                          }}
                          data-testid="quick-cust-name-ne"
                          placeholder={tr(language, 'Customer Name (Nepali - Auto)', 'ग्राहकको नाम (नेपाली - स्वतः)')}
                          className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 focus:border-rose-600 focus:outline-none text-sm"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="tel"
                            value={quickCustPhone}
                            onChange={(e) => setQuickCustPhone(e.target.value)}
                            data-testid="quick-cust-phone"
                            placeholder={tr(language, 'Phone (Optional)', 'फोन नं. (ऐच्छिक)')}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-300 focus:border-rose-600 focus:outline-none text-sm"
                          />
                          <input
                            type="text"
                            value={quickCustAddress}
                            onChange={(e) => setQuickCustAddress(e.target.value)}
                            placeholder={tr(language, 'Address (Optional)', 'ठेगाना (ऐच्छिक)')}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-300 focus:border-rose-600 focus:outline-none text-sm"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleQuickAddCustomer()}
                          disabled={addingCustomer}
                          data-testid="quick-cust-save-btn"
                          className="w-full min-h-[38px] rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold text-sm"
                        >
                          {addingCustomer
                            ? tr(language, 'Saving...', 'सेभ हुँदैछ...')
                            : tr(language, 'Save & Select Customer', 'ग्राहक सेभ र छान्नुहोस्')}
                        </button>
                      </div>
                    ) : selectedCustomer ? (
                      <div
                        data-testid="selected-credit-customer"
                        className="rounded-lg bg-white border border-rose-200 p-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-sm truncate">
                            {selectedCustomer.nameEn}
                            {selectedCustomer.nameNe && selectedCustomer.nameNe !== selectedCustomer.nameEn
                              ? ` (${selectedCustomer.nameNe})`
                              : ''}
                          </div>
                          <div className="text-xs text-slate-600">
                            {selectedCustomer.phone ? `${selectedCustomer.phone} • ` : ''}
                            {tr(language, 'Prev Due:', 'अघिल्लो बाँकी:')}{' '}
                            <strong className={selectedCustomerLedger && selectedCustomerLedger.balanceDue > 0 ? 'text-rose-700' : 'text-green-700'}>
                              {formatNPR(selectedCustomerLedger?.balanceDue ?? 0)}
                            </strong>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectCustomer(null)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-100 shrink-0"
                        >
                          {tr(language, 'Change', 'बदल्नुहोस्')}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <input
                          type="search"
                          value={customerSearch}
                          onChange={(e) => setCustomerSearch(e.target.value)}
                          data-testid="credit-customer-search"
                          placeholder={tr(
                            language,
                            'Search customer by name or phone...',
                            'ग्राहकको नाम वा फोनले खोज्नुहोस्...',
                          )}
                          className="w-full min-h-[38px] px-3 rounded-lg border border-rose-200 bg-white focus:border-rose-600 focus:outline-none text-sm"
                        />
                        <div className="max-h-32 overflow-y-auto space-y-1">
                          {filteredCustomers.length === 0 ? (
                            <div className="text-xs text-rose-800 bg-white rounded-lg border border-dashed border-rose-300 p-2.5 text-center">
                              {tr(
                                language,
                                'No customers yet. Click "+ New Customer" above.',
                                'अहिलेसम्म ग्राहक छैनन्। माथि "+ नयाँ ग्राहक" थिच्नुहोस्।',
                              )}
                            </div>
                          ) : (
                            filteredCustomers.map((cust) => {
                              const ledger = computeCustomerLedgerSummary(
                                cust.id,
                                bills,
                                customerPayments,
                              );
                              return (
                                <button
                                  key={cust.id}
                                  type="button"
                                  onClick={() => handleSelectCustomer(cust)}
                                  data-testid={`select-customer-${cust.id}`}
                                  className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-rose-500 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 text-xs truncate">
                                      {cust.nameEn}
                                      {cust.nameNe && cust.nameNe !== cust.nameEn
                                        ? ` (${cust.nameNe})`
                                        : ''}
                                    </div>
                                    {cust.phone && (
                                      <div className="text-[10px] text-slate-500">{cust.phone}</div>
                                    )}
                                  </div>
                                  <div className="text-right shrink-0">
                                    <div className="text-[10px] text-slate-500">
                                      {tr(language, 'Due', 'बाँकी')}
                                    </div>
                                    <div
                                      className={`text-xs font-extrabold ${
                                        ledger.balanceDue > 0 ? 'text-rose-700' : 'text-green-700'
                                      }`}
                                    >
                                      {formatNPR(ledger.balanceDue)}
                                    </div>
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}

                    {totals.total > 0 && (
                      <div className="pt-1.5 border-t border-rose-200 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="credit-paid-now-input"
                            className="text-xs font-bold text-rose-900"
                          >
                            {tr(
                              language,
                              'Paid Now (Optional Advance)',
                              'अहिले बुझाएको रकम (ऐच्छिक)',
                            )}
                          </label>
                          {creditPaidInput && (
                            <button
                              type="button"
                              onClick={() => setCreditPaidInput('')}
                              className="text-[11px] font-bold text-rose-700 hover:underline"
                            >
                              {tr(language, 'Full Credit', 'पूरा बाँकी')}
                            </button>
                          )}
                        </div>
                        <input
                          id="credit-paid-now-input"
                          data-testid="credit-paid-now-input"
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          max={totals.total}
                          value={creditPaidInput}
                          onChange={(e) => setCreditPaidInput(e.target.value)}
                          placeholder="0 (पूरा बिल बाँकी)"
                          className="w-full min-h-[36px] px-2.5 rounded-lg border border-rose-300 bg-white focus:border-rose-700 focus:outline-none text-sm font-bold text-slate-900"
                        />
                        <div
                          data-testid="credit-due-preview"
                          className="rounded-lg bg-rose-700 text-white px-2.5 py-1.5 flex items-center justify-between text-xs font-extrabold"
                        >
                          <span>{tr(language, 'Added to Due (बाँकी):', 'बाँकी खातामा जाने:')}</span>
                          <span>{formatNPR(creditDueNow, false)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Cash Tendered / Change Return Calculator (Supports NPR & INR + Batta) */}
                {paymentMethod === 'CASH' && totals.total > 0 && (() => {
                  const cashVal = Number.parseFloat(cashReceivedInput);
                  const hasCash = Number.isFinite(cashVal) && cashVal > 0;
                  const effectiveRatePer100 = getEffectiveNprPer100Inr(exchangeSettings);
                  const inrCalc =
                    cashReceivedCurrency === 'INR' && hasCash
                      ? convertInrToNpr(cashVal, exchangeSettings)
                      : null;
                  const givenNpr = hasCash
                    ? cashReceivedCurrency === 'INR'
                      ? inrCalc!.totalNpr
                      : cashVal
                    : 0;
                  const diff = hasCash ? givenNpr - totals.total : 0;
                  const exactInrForTotal = convertNprToInr(totals.total, exchangeSettings).inrAmount;
                  const returnInrEq =
                    hasCash && diff > 0
                      ? convertNprToInr(diff, exchangeSettings).inrAmount
                      : 0;

                  return (
                    <div className="rounded-lg border border-green-200 bg-white p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5 flex-wrap">
                        <label
                          htmlFor="cash-received-input"
                          className="text-[11px] font-bold uppercase tracking-wider text-slate-600"
                        >
                          {tr(language, 'Cash Given / Return', 'दिएको / फिर्ता पैसा')}
                        </label>
                        <div className="flex items-center gap-1.5">
                          <div className="inline-flex rounded-md border border-slate-300 bg-slate-50 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => {
                                setCashReceivedCurrency('NPR');
                                setCashReceivedInput('');
                              }}
                              data-testid="cash-currency-npr"
                              className={`px-2 py-0.5 text-[10px] font-extrabold ${
                                cashReceivedCurrency === 'NPR'
                                  ? 'bg-green-700 text-white'
                                  : 'text-slate-700 hover:bg-slate-200'
                              }`}
                            >
                              NPR
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCashReceivedCurrency('INR');
                                setCashReceivedInput('');
                              }}
                              data-testid="cash-currency-inr"
                              className={`px-2 py-0.5 text-[10px] font-extrabold ${
                                cashReceivedCurrency === 'INR'
                                  ? 'bg-blue-700 text-white'
                                  : 'text-slate-700 hover:bg-slate-200'
                              }`}
                            >
                              ₹ INR
                            </button>
                          </div>
                          {cashReceivedInput && (
                            <button
                              type="button"
                              onClick={() => setCashReceivedInput('')}
                              className="text-[11px] font-bold text-slate-500 hover:text-slate-800"
                            >
                              {tr(language, 'Clear', 'खाली')}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setCashReceivedInput(
                              cashReceivedCurrency === 'INR'
                                ? String(exactInrForTotal)
                                : String(totals.total),
                            )
                          }
                          className="px-2 py-0.5 rounded-md bg-green-50 border border-green-200 text-green-800 text-[11px] font-bold hover:bg-green-100"
                        >
                          {cashReceivedCurrency === 'INR'
                            ? tr(language, `Exact ₹${exactInrForTotal}`, `बराबर ₹${exactInrForTotal}`)
                            : tr(language, 'Exact', 'बराबर')}
                        </button>
                        {(cashReceivedCurrency === 'INR'
                          ? [100, 200, 500, 1000]
                          : [100, 500, 1000, 2000]
                        ).map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setCashReceivedInput(String(amt))}
                            className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-bold hover:bg-slate-200"
                          >
                            {cashReceivedCurrency === 'INR' ? `₹${amt}` : `Rs.${amt}`}
                          </button>
                        ))}
                        {cashReceivedCurrency === 'INR' && onOpenCalculator && (
                          <button
                            type="button"
                            onClick={onOpenCalculator}
                            className="ml-auto px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                          >
                            ₹100={effectiveRatePer100}
                          </button>
                        )}
                      </div>

                      <input
                        id="cash-received-input"
                        data-testid="cash-received-input"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={cashReceivedInput}
                        onChange={(e) => setCashReceivedInput(e.target.value)}
                        placeholder={
                          cashReceivedCurrency === 'INR'
                            ? tr(
                                language,
                                `Indian cash given (₹100 = NPR ${effectiveRatePer100})`,
                                `ग्राहकले दिएको भारु रकम (₹१०० = NPR ${effectiveRatePer100})`,
                              )
                            : tr(
                                language,
                                'Enter Nepali cash given by customer',
                                'ग्राहकले दिएको नेपाली रकम लेख्नुहोस्',
                              )
                        }
                        className="w-full min-h-[34px] px-2.5 rounded-lg border border-slate-300 focus:border-green-700 focus:outline-none text-xs font-bold text-slate-900"
                      />

                      {inrCalc && (
                        <div
                          data-testid="cash-inr-conversion-note"
                          className="px-2 py-1 rounded-md bg-blue-50 border border-blue-200 text-[11px] font-bold text-blue-900 flex items-center justify-between gap-1 flex-wrap"
                        >
                          <span>
                            ₹{inrCalc.inrAmount} INR = <strong>{formatNPR(inrCalc.totalNpr)}</strong>
                          </span>
                          <span className="text-[10px] text-blue-800">
                            ({tr(language, 'Base', 'आधार')} {inrCalc.baseNpr}{' '}
                            {inrCalc.battaAmount >= 0 ? '+' : ''}
                            {inrCalc.battaAmount} {tr(language, 'Batta', 'बट्टा')})
                          </span>
                        </div>
                      )}

                      {hasCash && (
                        <div
                          data-testid="cash-change-output"
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center justify-between gap-2 ${
                            diff >= 0
                              ? 'bg-green-50 text-green-900 border border-green-200'
                              : 'bg-amber-50 text-amber-900 border border-amber-200'
                          }`}
                        >
                          <span>
                            {diff >= 0
                              ? tr(language, 'Return Change:', 'फिर्ता दिने रकम:')
                              : tr(language, 'Balance Due:', 'बाँकी रकम:')}
                          </span>
                          <span className="text-right">
                            <span>{formatNPR(Math.abs(diff))}</span>
                            {diff > 0 && (
                              <span className="block text-[10px] font-bold text-green-700">
                                ≈ ₹{returnInrEq} INR
                              </span>
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {saveError && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-medium"
              >
                {saveError}
              </div>
            )}

            {/* Big Green Save Bill + Direct 1-Click WhatsApp Action Row — ALWAYS PINNED AT BOTTOM */}
            <div className="flex items-stretch gap-2">
              <button
                type="button"
                onClick={() => void handleSaveBill()}
                disabled={cart.length === 0 || saving}
                data-testid="save-bill-btn"
                className="flex-1 min-h-[50px] lg:min-h-[42px] px-4 rounded-xl bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:bg-slate-300 disabled:text-slate-500 text-white font-extrabold text-base lg:text-sm inline-flex items-center justify-center gap-2 shadow-sm"
              >
                {settings.printer.autoPrint ? (
                  <Printer className="w-5 h-5 lg:w-4 lg:h-4" />
                ) : (
                  <Save className="w-5 h-5 lg:w-4 lg:h-4" />
                )}
                <span>
                  {saving
                    ? tr(language, 'Saving Bill...', 'बिल सुरक्षित हुँदैछ...')
                    : editingBill
                      ? tr(
                          language,
                          `Update Bill #${editingBill.billNumber}`,
                          `बिल #${editingBill.billNumber} अपडेट गर्नुहोस्`,
                        )
                      : settings.printer.autoPrint
                        ? tr(language, 'Complete & Print Bill', 'बिल सुरक्षित र प्रिन्ट गर्नुहोस्')
                        : tr(language, 'Save Bill', 'बिल सुरक्षित गर्नुहोस्')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleSaveBill({ sendWhatsApp: true })}
                disabled={cart.length === 0 || saving}
                data-testid="save-and-whatsapp-btn"
                title={tr(
                  language,
                  'Save Bill & Send Directly to Customer WhatsApp',
                  'बिल सेभ गरी सिधै ग्राहकको WhatsApp मा पठाउनुहोस्',
                )}
                className="min-h-[50px] lg:min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-sm shrink-0"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{tr(language, 'WhatsApp', 'WhatsApp')}</span>
              </button>
            </div>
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
          initialName={searchQuery.trim()}
          onConfirm={(line, draft) => {
            void handleCustomItemConfirm(line, draft);
          }}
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
          onEditBill={
            onEditBill
              ? (bill) => {
                  setCompletedBill(null);
                  onEditBill(bill);
                }
              : undefined
          }
          onStartNewBill={() => {
            resetBillForm();
            if (editingBill) {
              onCancelEdit?.();
            }
          }}
          onClose={() => {
            resetBillForm();
            if (editingBill) {
              onCancelEdit?.();
            }
          }}
        />
      )}
    </main>
  );
};
