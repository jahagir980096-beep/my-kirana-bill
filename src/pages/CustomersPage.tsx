import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowLeft,
  Banknote,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  FileSpreadsheet,
  ListChecks,
  MessageCircle,
  Package,
  Phone,
  PlusCircle,
  ReceiptText,
  Search,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { Bill, Customer, CustomerPayment, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
import {
  addCustomerPayment,
  deleteCustomerPayment,
  saveCustomer,
} from '../db/database';
import { triggerDownload } from '../db/backupBundle';
import {
  computeCustomerLedgerSummary,
  roundCurrency,
} from '../utils/calculator';
import {
  formatDateDDMMYYYY,
  formatNPR,
  formatQuantity,
  formatRs,
  formatTimeHHMM,
  toLocalDateKey,
} from '../utils/formatters';
import { formatDualDate } from '../utils/nepaliDate';
import { transliterateToNepali } from '../utils/transliterate';
import {
  BillReceiptModal,
  openWhatsAppExternalUrl,
} from '../components/BillReceiptModal';
import {
  paymentBadgeClass,
  paymentMethodLabel,
  tr,
} from '../components/uiHelpers';

interface CustomersPageProps {
  customers: Customer[];
  bills: Bill[];
  customerPayments: CustomerPayment[];
  settings: ShopSettings;
  onDataChanged: () => Promise<void> | void;
  onStartBillForCustomer: (customerId: string) => void;
}

type FilterMode = 'all' | 'due' | 'clear';
type DetailTab = 'timeline' | 'items';
type ReceiveMethod = 'CASH' | 'QR' | 'CARD' | 'OTHER';

interface TimelineEntry {
  kind: 'bill' | 'payment';
  id: string;
  createdAt: number;
  bill?: Bill;
  payment?: CustomerPayment;
  runningBalance: number;
}

function formatWhatsAppPhone(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10 && digits.startsWith('9')) {
    return `977${digits}`;
  }
  if (digits.startsWith('00977')) {
    return digits.slice(2);
  }
  return digits;
}

function buildCustomerStatementText(
  customer: Customer,
  settings: ShopSettings,
  totalPurchased: number,
  totalPaid: number,
  balanceDue: number,
  bills: Bill[],
): string {
  const shop = [settings.shopNameNe, settings.shopNameEn].filter(Boolean).join(' / ');
  const lines: string[] = [];
  lines.push(`*${shop || 'MY KIRANA STORE'}*`);
  if (settings.phone) lines.push(`फोन / Phone: ${settings.phone}`);
  lines.push('------------------------');
  lines.push('*ग्राहक बाँकी खाता विवरण / Customer Statement*');
  lines.push(
    `नाम / Name: *${customer.nameEn}${customer.nameNe && customer.nameNe !== customer.nameEn ? ` (${customer.nameNe})` : ''}*`,
  );
  if (customer.phone) lines.push(`फोन / Phone: ${customer.phone}`);
  lines.push('------------------------');
  lines.push(`कुल सामान / Total Purchased: ${formatNPR(totalPurchased)}`);
  lines.push(`कुल भुक्तानी / Total Paid: ${formatNPR(totalPaid)}`);
  if (balanceDue > 0) {
    lines.push(`*बाँकी रकम / Balance Due: ${formatNPR(balanceDue)}*`);
  } else if (balanceDue < 0) {
    lines.push(`अग्रिम जम्मा / Advance: ${formatNPR(Math.abs(balanceDue))}`);
  } else {
    lines.push('*बाँकी रकम / Balance Due: NPR 0 (चुक्ता / Clear)*');
  }

  const recentBills = bills.slice(0, 5);
  if (recentBills.length > 0) {
    lines.push('------------------------');
    lines.push('पछिल्ला बिलहरू / Recent Bills:');
    recentBills.forEach((b) => {
      const dueTag =
        b.paymentMethod === 'CREDIT' ? ` (बाँकी: ${formatRs(b.dueAmount ?? b.total)})` : '';
      const dDual = formatDualDate(b.createdAt);
      lines.push(
        `• #${b.billNumber} (${dDual.lineEn} / ${dDual.bsNe}) — ${formatRs(b.total)}${dueTag}`,
      );
    });
  }

  lines.push('------------------------');
  lines.push('धन्यवाद! / Thank you!');
  return lines.join('\n');
}

export const CustomersPage: React.FC<CustomersPageProps> = ({
  customers,
  bills,
  customerPayments,
  settings,
  onDataChanged,
  onStartBillForCustomer,
}) => {
  const { language } = useI18n();

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('timeline');
  const [expandedBillId, setExpandedBillId] = useState<string | null>(null);
  const [receiptBill, setReceiptBill] = useState<Bill | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Add / Edit Customer Modal state
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formNameEn, setFormNameEn] = useState('');
  const [formNameNe, setFormNameNe] = useState('');
  const [formNameNeManual, setFormNameNeManual] = useState(false);
  const [formPhone, setFormPhone] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formPanVat, setFormPanVat] = useState('');
  const [formNote, setFormNote] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Record Payment Modal state
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payMethod, setPayMethod] = useState<ReceiveMethod>('CASH');
  const [payNote, setPayNote] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [confirmDeletePayId, setConfirmDeletePayId] = useState<string | null>(null);

  const ledgerByCustomer = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeCustomerLedgerSummary>>();
    for (const c of customers) {
      map.set(c.id, computeCustomerLedgerSummary(c.id, bills, customerPayments));
    }
    return map;
  }, [customers, bills, customerPayments]);

  const overallStats = useMemo(() => {
    let totalDue = 0;
    let totalPurchased = 0;
    let totalPaid = 0;
    let dueCustomerCount = 0;
    for (const summary of ledgerByCustomer.values()) {
      totalPurchased += summary.totalPurchased;
      totalPaid += summary.totalPaid;
      if (summary.balanceDue > 0) {
        totalDue += summary.balanceDue;
        dueCustomerCount += 1;
      }
    }
    return {
      totalDue: roundCurrency(totalDue),
      totalPurchased: roundCurrency(totalPurchased),
      totalPaid: roundCurrency(totalPaid),
      dueCustomerCount,
    };
  }, [ledgerByCustomer]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers
      .filter((c) => {
        const ledger = ledgerByCustomer.get(c.id);
        const due = ledger?.balanceDue ?? 0;
        if (filterMode === 'due' && due <= 0) return false;
        if (filterMode === 'clear' && due > 0) return false;
        if (!q) return true;
        return (
          c.nameEn.toLowerCase().includes(q) ||
          c.nameNe.toLowerCase().includes(q) ||
          (c.phone && c.phone.toLowerCase().includes(q)) ||
          (c.address && c.address.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const dueA = ledgerByCustomer.get(a.id)?.balanceDue ?? 0;
        const dueB = ledgerByCustomer.get(b.id)?.balanceDue ?? 0;
        if (dueB !== dueA) return dueB - dueA;
        return a.nameEn.localeCompare(b.nameEn);
      });
  }, [customers, ledgerByCustomer, searchQuery, filterMode]);

  const selectedCustomer = useMemo(
    () => (selectedCustomerId ? customers.find((c) => c.id === selectedCustomerId) ?? null : null),
    [customers, selectedCustomerId],
  );

  const selectedLedger = useMemo(
    () => (selectedCustomer ? ledgerByCustomer.get(selectedCustomer.id) ?? null : null),
    [selectedCustomer, ledgerByCustomer],
  );

  // Build chronological timeline with exact running balance
  const timelineEntries = useMemo<TimelineEntry[]>(() => {
    if (!selectedLedger) return [];
    const asc: Array<{ kind: 'bill' | 'payment'; id: string; createdAt: number; bill?: Bill; payment?: CustomerPayment }> = [];
    for (const b of selectedLedger.bills) {
      asc.push({ kind: 'bill', id: b.id, createdAt: b.createdAt, bill: b });
    }
    for (const p of selectedLedger.payments) {
      asc.push({ kind: 'payment', id: p.id, createdAt: p.createdAt, payment: p });
    }
    asc.sort((a, b) => a.createdAt - b.createdAt);

    let running = 0;
    const withBalance: TimelineEntry[] = asc.map((entry) => {
      if (entry.kind === 'bill' && entry.bill) {
        if (entry.bill.paymentMethod === 'CREDIT') {
          const paidNow = entry.bill.paidAmount ?? 0;
          running = roundCurrency(running + (entry.bill.total - paidNow));
        }
      } else if (entry.kind === 'payment' && entry.payment) {
        running = roundCurrency(running - entry.payment.amount);
      }
      return { ...entry, runningBalance: running };
    });

    return withBalance.reverse();
  }, [selectedLedger]);

  // Flat itemized history across all bills taken by this customer
  const allItemRows = useMemo(() => {
    if (!selectedLedger) return [];
    const rows: Array<{
      key: string;
      bill: Bill;
      nameEn: string;
      nameNe: string;
      quantity: number;
      quantityUnit: string;
      rate: number;
      rateUnit: string;
      amount: number;
    }> = [];
    for (const bill of selectedLedger.bills) {
      for (const line of bill.items) {
        rows.push({
          key: `${bill.id}_${line.id}`,
          bill,
          nameEn: line.nameEn,
          nameNe: line.nameNe,
          quantity: line.quantity,
          quantityUnit: line.quantityUnit,
          rate: line.rate,
          rateUnit: line.rateUnit,
          amount: line.amount,
        });
      }
    }
    return rows;
  }, [selectedLedger]);

  const openAddCustomerModal = () => {
    setEditingCustomer(null);
    setFormNameEn('');
    setFormNameNe('');
    setFormNameNeManual(false);
    setFormPhone('');
    setFormAddress('');
    setFormPanVat('');
    setFormNote('');
    setModalError(null);
    setShowCustomerModal(true);
  };

  const openEditCustomerModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormNameEn(customer.nameEn);
    setFormNameNe(customer.nameNe);
    setFormNameNeManual(Boolean(customer.nameNe));
    setFormPhone(customer.phone ?? '');
    setFormAddress(customer.address ?? '');
    setFormPanVat(customer.panVat ?? '');
    setFormNote(customer.note ?? '');
    setModalError(null);
    setShowCustomerModal(true);
  };

  const handleSaveCustomerForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const en = formNameEn.trim();
    const ne = formNameNe.trim();
    if (!en && !ne) {
      setModalError(
        tr(language, 'Please enter customer name.', 'कृपया ग्राहकको नाम लेख्नुहोस्।'),
      );
      return;
    }
    setSavingCustomer(true);
    setModalError(null);
    try {
      const saved = await saveCustomer({
        id: editingCustomer?.id,
        nameEn: en || ne,
        nameNe: ne || transliterateToNepali(en),
        phone: formPhone.trim() || undefined,
        address: formAddress.trim() || undefined,
        panVat: formPanVat.trim() || undefined,
        note: formNote.trim() || undefined,
      });
      await onDataChanged();
      setShowCustomerModal(false);
      setFeedback({
        type: 'success',
        message: editingCustomer
          ? tr(language, 'Customer updated.', 'ग्राहक विवरण अपडेट भयो।')
          : tr(language, 'New customer added.', 'नयाँ ग्राहक थपियो।'),
      });
      if (!editingCustomer) {
        setSelectedCustomerId(saved.id);
      }
    } catch (err) {
      setModalError(
        err instanceof Error
          ? err.message
          : tr(language, 'Failed to save customer.', 'ग्राहक सेभ गर्न सकिएन।'),
      );
    } finally {
      setSavingCustomer(false);
    }
  };

  const openReceivePaymentModal = () => {
    setPayAmountInput(
      selectedLedger && selectedLedger.balanceDue > 0
        ? String(selectedLedger.balanceDue)
        : '',
    );
    setPayMethod('CASH');
    setPayNote('');
    setPaymentError(null);
    setShowPaymentModal(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    const amount = Number.parseFloat(payAmountInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      setPaymentError(
        tr(language, 'Enter a valid amount greater than 0.', '० भन्दा बढी सही रकम लेख्नुहोस्।'),
      );
      return;
    }
    setSavingPayment(true);
    setPaymentError(null);
    try {
      await addCustomerPayment({
        customerId: selectedCustomer.id,
        amount,
        method: payMethod,
        note: payNote.trim() || undefined,
      });
      await onDataChanged();
      setShowPaymentModal(false);
      setFeedback({
        type: 'success',
        message: tr(
          language,
          `Payment of ${formatNPR(amount)} recorded.`,
          `${formatNPR(amount)} भुक्तानी सुरक्षित भयो।`,
        ),
      });
    } catch (err) {
      setPaymentError(
        err instanceof Error
          ? err.message
          : tr(language, 'Could not record payment.', 'भुक्तानी सेभ गर्न सकिएन।'),
      );
    } finally {
      setSavingPayment(false);
    }
  };

  const handleDeletePayment = async (paymentId: string) => {
    try {
      await deleteCustomerPayment(paymentId);
      setConfirmDeletePayId(null);
      await onDataChanged();
      setFeedback({
        type: 'success',
        message: tr(language, 'Payment entry removed.', 'भुक्तानी प्रविष्टि हटाइयो।'),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to remove payment.',
      });
    }
  };

  const handleExportCustomerExcel = () => {
    if (!selectedCustomer || !selectedLedger) return;
    const wb = XLSX.utils.book_new();
    const summaryRows = [
      { Field: 'Customer Name (EN)', Value: selectedCustomer.nameEn },
      { Field: 'Customer Name (NE)', Value: selectedCustomer.nameNe },
      { Field: 'Phone', Value: selectedCustomer.phone ?? '' },
      { Field: 'Address', Value: selectedCustomer.address ?? '' },
      { Field: 'PAN/VAT', Value: selectedCustomer.panVat ?? '' },
      { Field: 'Total Bills', Value: selectedLedger.totalBills },
      { Field: 'Total Purchased (NPR)', Value: selectedLedger.totalPurchased },
      { Field: 'Total Paid (NPR)', Value: selectedLedger.totalPaid },
      { Field: 'Balance Due (NPR)', Value: selectedLedger.balanceDue },
      { Field: 'Exported Date', Value: toLocalDateKey() },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary');

    const ledgerRows = timelineEntries.map((entry) => {
      if (entry.kind === 'bill' && entry.bill) {
        const b = entry.bill;
        return {
          Date: formatDateDDMMYYYY(b.createdAt),
          Time: formatTimeHHMM(b.createdAt),
          Type: b.paymentMethod === 'CREDIT' ? 'Credit Bill (बाँकी)' : `Bill (${b.paymentMethod})`,
          Reference: `#${b.billNumber}`,
          'Bill Total': b.total,
          Paid: b.paymentMethod === 'CREDIT' ? b.paidAmount ?? 0 : b.total,
          'Added Due': b.paymentMethod === 'CREDIT' ? b.dueAmount ?? b.total : 0,
          'Running Due': entry.runningBalance,
          Items: b.items.map((i) => `${i.nameEn} (${formatQuantity(i.quantity, i.quantityUnit, 'en')})`).join(', '),
        };
      }
      const p = entry.payment!;
      return {
        Date: formatDateDDMMYYYY(p.createdAt),
        Time: formatTimeHHMM(p.createdAt),
        Type: `Payment Received (${p.method})`,
        Reference: p.note ?? 'Payment',
        'Bill Total': 0,
        Paid: p.amount,
        'Added Due': -p.amount,
        'Running Due': entry.runningBalance,
        Items: '',
      };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ledgerRows), 'Ledger');

    const itemRows = allItemRows.map((r) => ({
      Date: formatDateDDMMYYYY(r.bill.createdAt),
      'Bill No': `#${r.bill.billNumber}`,
      Payment: r.bill.paymentMethod,
      'Item (EN)': r.nameEn,
      'Item (NE)': r.nameNe,
      Qty: r.quantity,
      Unit: r.quantityUnit,
      Rate: r.rate,
      'Rate Unit': r.rateUnit,
      Amount: r.amount,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(itemRows), 'All_Items');

    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const safeName = selectedCustomer.nameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'customer';
    triggerDownload(
      new Blob([out], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `khata-${safeName}-${toLocalDateKey()}.xlsx`,
    );
  };

  const handleSendWhatsAppStatement = () => {
    if (!selectedCustomer || !selectedLedger) return;
    const phone = formatWhatsAppPhone(selectedCustomer.phone);
    const text = encodeURIComponent(
      buildCustomerStatementText(
        selectedCustomer,
        settings,
        selectedLedger.totalPurchased,
        selectedLedger.totalPaid,
        selectedLedger.balanceDue,
        selectedLedger.bills,
      ),
    );
    const url = phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
    void openWhatsAppExternalUrl(url).then((opened) => {
      if (!opened) {
        setFeedback({
          type: 'error',
          message: tr(language, 'Could not open WhatsApp.', 'WhatsApp खोल्न सकिएन।'),
        });
      }
    });
  };

  const handleCopyStatement = async () => {
    if (!selectedCustomer || !selectedLedger) return;
    const text = buildCustomerStatementText(
      selectedCustomer,
      settings,
      selectedLedger.totalPurchased,
      selectedLedger.totalPaid,
      selectedLedger.balanceDue,
      selectedLedger.bills,
    );
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({
        type: 'success',
        message: tr(language, 'Statement copied!', 'खाता विवरण कपी भयो!'),
      });
    } catch {
      setFeedback({
        type: 'error',
        message: tr(language, 'Could not copy statement.', 'कपी गर्न सकिएन।'),
      });
    }
  };

  // =========================================================================
  // CUSTOMER DETAIL / FULL LEDGER VIEW
  // =========================================================================
  if (selectedCustomer && selectedLedger) {
    const due = selectedLedger.balanceDue;
    return (
      <main className="max-w-4xl mx-auto px-3 sm:px-4 py-5 space-y-4 pb-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedCustomerId(null);
              setExpandedBillId(null);
              setConfirmDeletePayId(null);
            }}
            data-testid="back-to-customers-btn"
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold text-sm inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            {tr(language, 'All Customers', 'सबै ग्राहक')}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openEditCustomerModal(selectedCustomer)}
              className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs inline-flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" />
              {tr(language, 'Edit', 'सम्पादन')}
            </button>
            <button
              type="button"
              onClick={handleExportCustomerExcel}
              data-testid="export-customer-excel-btn"
              className="min-h-[40px] px-3 rounded-xl border border-green-700 bg-green-50 hover:bg-green-100 text-green-900 font-bold text-xs inline-flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`px-3.5 py-2.5 rounded-xl text-sm font-semibold border flex items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-green-50 text-green-900 border-green-200'
                : 'bg-red-50 text-red-900 border-red-200'
            }`}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs underline"
            >
              {tr(language, 'OK', 'ठीक छ')}
            </button>
          </div>
        )}

        {/* Customer Header Card */}
        <section className="rounded-2xl bg-white border-2 border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 break-words">
                {selectedCustomer.nameEn}
              </h1>
              {selectedCustomer.nameNe &&
                selectedCustomer.nameNe !== selectedCustomer.nameEn && (
                  <div className="text-base font-bold text-slate-700">
                    {selectedCustomer.nameNe}
                  </div>
                )}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600 pt-1">
                {selectedCustomer.phone && (
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Phone className="w-3.5 h-3.5 text-green-700" />
                    {selectedCustomer.phone}
                  </span>
                )}
                {selectedCustomer.address && <span>{selectedCustomer.address}</span>}
                {selectedCustomer.panVat && (
                  <span className="font-mono">PAN/VAT: {selectedCustomer.panVat}</span>
                )}
              </div>
              {selectedCustomer.note && (
                <div className="text-xs text-slate-500 italic">{selectedCustomer.note}</div>
              )}
            </div>

            <div
              data-testid="customer-detail-balance"
              className={`rounded-2xl px-4 py-3 text-right min-w-[160px] border-2 ${
                due > 0
                  ? 'bg-rose-50 border-rose-300 text-rose-800'
                  : due < 0
                    ? 'bg-blue-50 border-blue-200 text-blue-800'
                    : 'bg-green-50 border-green-300 text-green-800'
              }`}
            >
              <div className="text-[11px] font-bold uppercase tracking-wider">
                {due > 0
                  ? tr(language, 'Balance Due (बाँकी)', 'बाँकी रकम')
                  : due < 0
                    ? tr(language, 'Advance (अग्रिम)', 'अग्रिम जम्मा')
                    : tr(language, 'Account Clear', 'खाता चुक्ता')}
              </div>
              <div className="text-2xl font-extrabold tracking-tight">
                {formatNPR(Math.abs(due))}
              </div>
            </div>
          </div>

          {/* 4 Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[11px] font-bold text-slate-500">
                {tr(language, 'Total Purchased', 'कुल सामान लग्यो')}
              </div>
              <div
                data-testid="customer-total-purchased"
                className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5"
              >
                {formatNPR(selectedLedger.totalPurchased)}
              </div>
            </div>
            <div className="rounded-xl bg-green-50 border border-green-200 p-3">
              <div className="text-[11px] font-bold text-green-800">
                {tr(language, 'Total Paid', 'कुल बुझायो')}
              </div>
              <div
                data-testid="customer-total-paid"
                className="text-base sm:text-lg font-extrabold text-green-900 mt-0.5"
              >
                {formatNPR(selectedLedger.totalPaid)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[11px] font-bold text-slate-500">
                {tr(language, 'Total Bills', 'कुल बिलहरू')}
              </div>
              <div className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                {selectedLedger.totalBills}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[11px] font-bold text-slate-500">
                {tr(language, 'Items Taken', 'कुल सामान संख्या')}
              </div>
              <div className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                {selectedLedger.totalItemsCount}
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={openReceivePaymentModal}
              data-testid="record-payment-btn"
              className="min-h-[46px] px-4 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
            >
              <Banknote className="w-4 h-4" />
              {tr(language, 'Receive Payment', 'रकम बुझाउनुहोस्')}
            </button>
            <button
              type="button"
              onClick={() => onStartBillForCustomer(selectedCustomer.id)}
              data-testid="new-bill-for-customer-btn"
              className="min-h-[46px] px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
            >
              <PlusCircle className="w-4 h-4" />
              {tr(language, 'New Credit Bill', 'नयाँ बाँकी बिल')}
            </button>
            <button
              type="button"
              onClick={handleSendWhatsAppStatement}
              className="min-h-[46px] px-4 rounded-xl bg-[#25D366] hover:brightness-95 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-4 h-4" />
              WhatsApp
            </button>
            <button
              type="button"
              onClick={() => void handleCopyStatement()}
              className="min-h-[46px] px-4 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2"
            >
              <Copy className="w-4 h-4" />
              {tr(language, 'Copy Summary', 'विवरण कपी')}
            </button>
          </div>
        </section>

        {/* Ledger Tabs */}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setDetailTab('timeline')}
            data-testid="tab-customer-timeline"
            className={`flex-1 min-h-[44px] px-4 rounded-xl font-bold text-sm border-2 inline-flex items-center justify-center gap-2 ${
              detailTab === 'timeline'
                ? 'bg-green-700 text-white border-green-700'
                : 'bg-white text-slate-700 border-slate-200 hover:border-green-600'
            }`}
          >
            <ListChecks className="w-4 h-4" />
            {tr(language, 'Account History (खाता)', 'खाता विवरण')} ({timelineEntries.length})
          </button>
          <button
            type="button"
            onClick={() => setDetailTab('items')}
            data-testid="tab-customer-items"
            className={`flex-1 min-h-[44px] px-4 rounded-xl font-bold text-sm border-2 inline-flex items-center justify-center gap-2 ${
              detailTab === 'items'
                ? 'bg-green-700 text-white border-green-700'
                : 'bg-white text-slate-700 border-slate-200 hover:border-green-600'
            }`}
          >
            <Package className="w-4 h-4" />
            {tr(language, 'All Items Taken', 'लगेका सबै सामान')} ({allItemRows.length})
          </button>
        </div>

        {/* TAB 1: Timeline (Bills + Payments) */}
        {detailTab === 'timeline' && (
          <section className="space-y-2.5">
            {timelineEntries.length === 0 ? (
              <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center text-slate-500">
                {tr(
                  language,
                  'No bills or payments recorded for this customer yet.',
                  'यस ग्राहकको अहिलेसम्म कुनै बिल वा भुक्तानी छैन।',
                )}
              </div>
            ) : (
              timelineEntries.map((entry) => {
                if (entry.kind === 'bill' && entry.bill) {
                  const bill = entry.bill;
                  const isExpanded = expandedBillId === bill.id;
                  const isCredit = bill.paymentMethod === 'CREDIT';
                  return (
                    <div
                      key={bill.id}
                      data-testid={`ledger-bill-${bill.billNumber}`}
                      className="rounded-2xl bg-white border border-slate-200 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBillId((prev) => (prev === bill.id ? null : bill.id))
                        }
                        className="w-full text-left p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <ReceiptText className="w-4 h-4 text-slate-500 shrink-0" />
                            <span className="font-mono font-extrabold text-slate-900">
                              #{bill.billNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${paymentBadgeClass(
                                bill.paymentMethod,
                              )}`}
                            >
                              {paymentMethodLabel(bill.paymentMethod, language)}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600">
                            {(() => {
                              const d = formatDualDate(bill.createdAt);
                              return language === 'ne' ? d.lineNe : d.lineEn;
                            })()}{' '}
                            • {formatTimeHHMM(bill.createdAt)} •{' '}
                            {bill.items.length} {tr(language, 'items', 'सामान')}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <div className="font-extrabold text-slate-900 text-base">
                              {formatNPR(bill.total)}
                            </div>
                            {isCredit && (
                              <div className="text-[11px] font-bold text-rose-700">
                                {tr(language, 'Due:', 'बाँकी:')} {formatRs(bill.dueAmount ?? bill.total)}
                                {(bill.paidAmount ?? 0) > 0
                                  ? ` (${tr(language, 'Paid', 'बुझाएको')}: ${formatRs(bill.paidAmount ?? 0)})`
                                  : ''}
                              </div>
                            )}
                            <div className="text-[10px] text-slate-500">
                              {tr(language, 'Bal:', 'खाता बाँकी:')} {formatRs(entry.runningBalance)}
                            </div>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/70 p-3.5 space-y-2.5">
                          <div className="divide-y divide-slate-200/70">
                            {bill.items.map((line) => (
                              <div
                                key={line.id}
                                className="py-1.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
                              >
                                <div className="min-w-0">
                                  <span className="font-semibold text-slate-900">
                                    {line.nameEn}
                                    {line.nameNe && line.nameNe !== line.nameEn
                                      ? ` (${line.nameNe})`
                                      : ''}
                                  </span>
                                  <span className="text-slate-500 ml-1.5 text-xs">
                                    {formatQuantity(line.quantity, line.quantityUnit, 'en')} × Rs.{line.rate}/{line.rateUnit}
                                  </span>
                                </div>
                                <span className="font-bold text-slate-900 whitespace-nowrap">
                                  {formatRs(line.amount)}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setReceiptBill(bill)}
                              className="px-3 py-1.5 rounded-lg bg-white border border-green-700 text-green-800 hover:bg-green-50 text-xs font-bold"
                            >
                              {tr(language, 'View / Print Receipt', 'रसिद हेर्नुहोस् / प्रिन्ट')}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                }

                const p = entry.payment!;
                return (
                  <div
                    key={p.id}
                    data-testid={`ledger-payment-${p.id}`}
                    className="rounded-2xl bg-green-50/70 border border-green-200 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Banknote className="w-4 h-4 text-green-700 shrink-0" />
                        <span className="font-extrabold text-green-900 text-sm">
                          {tr(language, 'Payment Received', 'रकम बुझाएको (जम्मा)')}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-white border border-green-300 text-green-800">
                          {paymentMethodLabel(p.method, language)}
                        </span>
                      </div>
                      <div className="text-xs text-green-800">
                        {(() => {
                          const d = formatDualDate(p.createdAt);
                          return language === 'ne' ? d.lineNe : d.lineEn;
                        })()}{' '}
                        • {formatTimeHHMM(p.createdAt)}
                        {p.note ? ` • ${p.note}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="font-extrabold text-green-800 text-base">
                          - {formatNPR(p.amount)}
                        </div>
                        <div className="text-[10px] text-green-700">
                          {tr(language, 'Bal:', 'खाता बाँकी:')} {formatRs(entry.runningBalance)}
                        </div>
                      </div>

                      {confirmDeletePayId === p.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeletePayment(p.id)}
                            className="px-2 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold"
                          >
                            {tr(language, 'Yes', 'हो')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePayId(null)}
                            className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[11px] font-bold"
                          >
                            {tr(language, 'No', 'होइन')}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePayId(p.id)}
                          aria-label={tr(language, 'Delete payment entry', 'भुक्तानी हटाउनुहोस्')}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-green-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* TAB 2: All Items Taken (Date-wise complete table) */}
        {detailTab === 'items' && (
          <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
            {allItemRows.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-sm">
                {tr(language, 'No items purchased yet.', 'अहिलेसम्म कुनै सामान लगेको छैन।')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm border-collapse">
                  <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                    <tr>
                      <th className="px-3 py-2.5 font-bold whitespace-nowrap">
                        {tr(language, 'Date / Bill', 'मिति / बिल')}
                      </th>
                      <th className="px-3 py-2.5 font-bold">
                        {tr(language, 'Item', 'सामान')}
                      </th>
                      <th className="px-3 py-2.5 font-bold whitespace-nowrap text-right">
                        {tr(language, 'Qty', 'परिमाण')}
                      </th>
                      <th className="px-3 py-2.5 font-bold whitespace-nowrap text-right">
                        {tr(language, 'Rate', 'दर')}
                      </th>
                      <th className="px-3 py-2.5 font-bold whitespace-nowrap text-right">
                        {tr(language, 'Amount', 'रकम')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {allItemRows.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50">
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                          <div>
                            {(() => {
                              const d = formatDualDate(row.bill.createdAt);
                              return language === 'ne' ? d.bsNe : d.bsEn;
                            })()}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {formatDateDDMMYYYY(row.bill.createdAt)}
                          </div>
                          <button
                            type="button"
                            onClick={() => setReceiptBill(row.bill)}
                            className="font-mono text-[11px] font-bold text-green-700 hover:underline"
                          >
                            #{row.bill.billNumber}
                          </button>
                        </td>
                        <td className="px-3 py-2 font-semibold text-slate-900">
                          {row.nameEn}
                          {row.nameNe && row.nameNe !== row.nameEn && (
                            <span className="text-slate-500 font-normal text-xs ml-1">
                              ({row.nameNe})
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-slate-700">
                          {formatQuantity(row.quantity, row.quantityUnit as never, 'en')}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-slate-600">
                          Rs.{row.rate}/{row.rateUnit}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap font-bold text-slate-900">
                          {formatRs(row.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* Record Payment Modal */}
        {showPaymentModal && (
          <div
            className="mobile-modal-backdrop bg-slate-900/60 flex items-center justify-center p-2 sm:p-4"
            role="dialog"
            aria-modal="true"
          >
            <form
              onSubmit={handleSavePayment}
              className="mobile-modal-sheet mobile-modal-scroll bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md"
            >
              <div className="px-4 py-3.5 bg-green-50 border-b border-green-100 flex items-center justify-between">
                <h2 className="font-extrabold text-slate-900 text-base">
                  {tr(language, 'Receive Payment (रकम बुझाउनुहोस्)', 'रकम बुझाएको राख्नुहोस्')}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="p-1.5 rounded-lg hover:bg-white text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-4 space-y-3.5">
                <div className="text-xs text-slate-600">
                  {selectedCustomer.nameEn} • {tr(language, 'Current Due:', 'हालको बाँकी:')}{' '}
                  <strong className="text-rose-700">{formatNPR(selectedLedger.balanceDue)}</strong>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {selectedLedger.balanceDue > 0 && (
                    <button
                      type="button"
                      onClick={() => setPayAmountInput(String(selectedLedger.balanceDue))}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold"
                    >
                      {tr(language, 'Full Due', 'पूरा बाँकी')}
                    </button>
                  )}
                  {[100, 500, 1000, 2000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setPayAmountInput(String(amt))}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold"
                    >
                      Rs.{amt}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tr(language, 'Amount Received (NPR)', 'बुझाएको रकम (रू.)')}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.01"
                    required
                    value={payAmountInput}
                    onChange={(e) => setPayAmountInput(e.target.value)}
                    data-testid="receive-payment-amount"
                    className="w-full min-h-[46px] px-3 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-lg font-extrabold text-slate-900"
                  />
                </div>

                <div>
                  <div className="text-xs font-bold text-slate-700 mb-1.5">
                    {tr(language, 'Payment Method', 'भुक्तानी माध्यम')}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(['CASH', 'QR', 'CARD', 'OTHER'] as ReceiveMethod[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPayMethod(m)}
                        className={`min-h-[40px] rounded-lg text-xs font-bold border-2 ${
                          payMethod === m
                            ? 'bg-green-700 border-green-700 text-white'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tr(language, 'Note (Optional)', 'कैफियत / नोट (ऐच्छिक)')}
                  </label>
                  <input
                    type="text"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder={tr(language, 'e.g. Paid via eSewa', 'जस्तै: ई-सेवाबाट पठाएको')}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 focus:border-green-700 focus:outline-none text-sm"
                  />
                </div>

                {paymentError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                    {paymentError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingPayment}
                  data-testid="confirm-receive-payment-btn"
                  className="w-full min-h-[48px] rounded-xl bg-green-700 hover:bg-green-800 text-white font-extrabold text-sm"
                >
                  {savingPayment
                    ? tr(language, 'Saving...', 'सेभ हुँदैछ...')
                    : tr(language, 'Save Payment', 'भुक्तानी सेभ गर्नुहोस्')}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Edit Customer Modal */}
        {showCustomerModal && renderCustomerModal()}

        {/* Receipt View Modal */}
        {receiptBill && (
          <BillReceiptModal
            bill={receiptBill}
            settings={settings}
            onClose={() => setReceiptBill(null)}
          />
        )}
      </main>
    );
  }

  function renderCustomerModal() {
    return (
      <div
        className="mobile-modal-backdrop bg-slate-900/60 flex items-center justify-center p-2 sm:p-4"
        role="dialog"
        aria-modal="true"
      >
        <form
          onSubmit={handleSaveCustomerForm}
          className="mobile-modal-sheet mobile-modal-scroll bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md"
        >
          <div className="px-4 py-3.5 bg-green-50 border-b border-green-100 flex items-center justify-between">
            <h2 className="font-extrabold text-slate-900 text-base">
              {editingCustomer
                ? tr(language, 'Edit Customer', 'ग्राहक सम्पादन')
                : tr(language, 'Add New Customer', 'नयाँ ग्राहक थप्नुहोस्')}
            </h2>
            <button
              type="button"
              onClick={() => setShowCustomerModal(false)}
              className="p-1.5 rounded-lg hover:bg-white text-slate-600"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {tr(language, 'Customer Name (English) *', 'ग्राहकको नाम (अंग्रेजी) *')}
              </label>
              <input
                type="text"
                required
                value={formNameEn}
                onChange={(e) => {
                  const val = e.target.value;
                  setFormNameEn(val);
                  if (!formNameNeManual) {
                    setFormNameNe(transliterateToNepali(val));
                  }
                }}
                data-testid="customer-form-name-en"
                placeholder="e.g. Ram Bahadur"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 focus:border-green-700 focus:outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {tr(language, 'Customer Name (Nepali - Auto)', 'ग्राहकको नाम (नेपाली - स्वतः)')}
              </label>
              <input
                type="text"
                value={formNameNe}
                onChange={(e) => {
                  setFormNameNeManual(true);
                  setFormNameNe(e.target.value);
                }}
                data-testid="customer-form-name-ne"
                placeholder="जस्तै: राम बहादुर"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 focus:border-green-700 focus:outline-none text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tr(language, 'Phone Number', 'फोन नम्बर')}
                </label>
                <input
                  type="tel"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  data-testid="customer-form-phone"
                  placeholder="98XXXXXXXX"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 focus:border-green-700 focus:outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tr(language, 'PAN / VAT (Optional)', 'PAN / VAT (ऐच्छिक)')}
                </label>
                <input
                  type="text"
                  value={formPanVat}
                  onChange={(e) => setFormPanVat(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 focus:border-green-700 focus:outline-none text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {tr(language, 'Address (Optional)', 'ठेगाना (ऐच्छिक)')}
              </label>
              <input
                type="text"
                value={formAddress}
                onChange={(e) => setFormAddress(e.target.value)}
                data-testid="customer-form-address"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 focus:border-green-700 focus:outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {tr(language, 'Note (Optional)', 'नोट (ऐच्छिक)')}
              </label>
              <input
                type="text"
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 focus:border-green-700 focus:outline-none text-sm"
              />
            </div>

            {modalError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                {modalError}
              </div>
            )}

            <button
              type="submit"
              disabled={savingCustomer}
              data-testid="customer-form-save-btn"
              className="w-full min-h-[48px] rounded-xl bg-green-700 hover:bg-green-800 text-white font-extrabold text-sm"
            >
              {savingCustomer
                ? tr(language, 'Saving...', 'सेभ हुँदैछ...')
                : editingCustomer
                  ? tr(language, 'Update Customer', 'अपडेट गर्नुहोस्')
                  : tr(language, 'Save Customer', 'ग्राहक सेभ गर्नुहोस्')}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // =========================================================================
  // CUSTOMERS LIST & TOTAL DUE SUMMARY VIEW
  // =========================================================================
  return (
    <main className="max-w-4xl mx-auto px-3 sm:px-4 py-5 space-y-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {tr(language, 'Customers & Due (बाँकी खाता)', 'ग्राहक बाँकी खाता (Udhar)')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            {tr(
              language,
              'Track credit dues, items purchased, and payments for every customer.',
              'कुन ग्राहकले कति बाँकी लग्यो, के के सामान लग्यो र कति बुझायो सबै हेर्नुहोस्।',
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={openAddCustomerModal}
          data-testid="add-customer-btn"
          className="min-h-[46px] px-4 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold text-sm inline-flex items-center gap-2 shadow-sm"
        >
          <UserPlus className="w-4 h-4" />
          {tr(language, 'Add Customer', 'नयाँ ग्राहक थप्नुहोस्')}
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-xl text-sm font-semibold border flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-green-50 text-green-900 border-green-200'
              : 'bg-red-50 text-red-900 border-red-200'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">
            {tr(language, 'OK', 'ठीक छ')}
          </button>
        </div>
      )}

      {/* Overall Summary KPIs */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div
          data-testid="customers-total-due"
          className="rounded-2xl bg-rose-50 border-2 border-rose-200 p-3.5"
        >
          <div className="flex items-center justify-between text-rose-800 text-xs font-bold">
            <span>{tr(language, 'Total Due (बाँकी)', 'कुल बाँकी रकम')}</span>
            <Wallet className="w-4 h-4" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-rose-800 mt-1">
            {formatNPR(overallStats.totalDue)}
          </div>
          <div className="text-[11px] font-semibold text-rose-700">
            {overallStats.dueCustomerCount}{' '}
            {tr(language, 'customers due', 'ग्राहकको बाँकी')}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
          <div className="flex items-center justify-between text-slate-600 text-xs font-bold">
            <span>{tr(language, 'Total Customers', 'कुल ग्राहक')}</span>
            <Users className="w-4 h-4 text-green-700" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1">
            {customers.length}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-3.5">
          <div className="text-xs font-bold text-slate-600">
            {tr(language, 'Total Goods Sold', 'कुल सामान बिक्री')}
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1">
            {formatNPR(overallStats.totalPurchased)}
          </div>
        </div>

        <div className="rounded-2xl bg-green-50 border border-green-200 p-3.5">
          <div className="text-xs font-bold text-green-800">
            {tr(language, 'Total Collected', 'कुल जम्मा / असुली')}
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-green-900 mt-1">
            {formatNPR(overallStats.totalPaid)}
          </div>
        </div>
      </section>

      {/* Search + Filter */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            data-testid="customers-search-input"
            placeholder={tr(
              language,
              'Search customer by name, phone or address...',
              'ग्राहकको नाम, फोन वा ठेगानाले खोज्नुहोस्...',
            )}
            className="w-full min-h-[46px] pl-10 pr-10 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white text-sm"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex gap-1.5">
          {(
            [
              ['all', tr(language, 'All', 'सबै')],
              ['due', tr(language, 'Due Only', 'बाँकी मात्र')],
              ['clear', tr(language, 'Clear', 'चुक्ता')],
            ] as Array<[FilterMode, string]>
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilterMode(mode)}
              className={`min-h-[46px] px-3.5 rounded-xl font-bold text-xs border-2 whitespace-nowrap ${
                filterMode === mode
                  ? 'bg-green-700 text-white border-green-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-green-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Customer Cards List */}
      {filteredCustomers.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center space-y-2">
          <Users className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="font-bold text-slate-700">
            {customers.length === 0
              ? tr(
                  language,
                  'No customers added yet. Tap "Add Customer" to create a credit account.',
                  'अहिलेसम्म कुनै ग्राहक थपिएको छैन। बाँकी खाता बनाउन "नयाँ ग्राहक थप्नुहोस्" थिच्नुहोस्।',
                )
              : tr(
                  language,
                  'No matching customers found.',
                  'मिल्दो ग्राहक फेला परेन।',
                )}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredCustomers.map((customer) => {
            const ledger = ledgerByCustomer.get(customer.id)!;
            const due = ledger.balanceDue;
            return (
              <button
                key={customer.id}
                type="button"
                onClick={() => {
                  setSelectedCustomerId(customer.id);
                  setDetailTab('timeline');
                  setExpandedBillId(null);
                  setFeedback(null);
                }}
                data-testid={`customer-card-${customer.id}`}
                className="w-full text-left p-4 rounded-2xl bg-white border-2 border-slate-200 hover:border-green-600 hover:bg-green-50/40 flex flex-wrap items-center justify-between gap-3 shadow-2xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="font-extrabold text-slate-900 text-base sm:text-lg truncate">
                    {customer.nameEn}
                    {customer.nameNe && customer.nameNe !== customer.nameEn && (
                      <span className="font-bold text-slate-600 text-sm ml-1.5">
                        ({customer.nameNe})
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600">
                    {customer.phone && <span>{customer.phone}</span>}
                    {customer.address && <span>• {customer.address}</span>}
                    <span>
                      • {ledger.totalBills} {tr(language, 'bills', 'बिल')}
                    </span>
                    <span>
                      • {tr(language, 'Total:', 'कुल:')} {formatNPR(ledger.totalPurchased)}
                    </span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`text-lg sm:text-xl font-extrabold ${
                      due > 0
                        ? 'text-rose-700'
                        : due < 0
                          ? 'text-blue-700'
                          : 'text-green-700'
                    }`}
                  >
                    {due === 0
                      ? tr(language, 'Clear', 'चुक्ता')
                      : formatNPR(Math.abs(due))}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    {due > 0
                      ? tr(language, 'Balance Due (बाँकी) →', 'बाँकी रकम हेर्नुहोस् →')
                      : due < 0
                        ? tr(language, 'Advance →', 'अग्रिम जम्मा →')
                        : tr(language, 'View History →', 'विवरण हेर्नुहोस् →')}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {showCustomerModal && renderCustomerModal()}
    </main>
  );
};
