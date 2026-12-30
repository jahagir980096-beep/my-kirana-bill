import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileSpreadsheet,
  Percent,
  QrCode,
  ReceiptText,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { Bill, PaymentMethod, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { exportDailySalesExcelFile } from '../db/backupBundle';
import { computeDailySalesSummary } from '../utils/calculator';
import {
  formatNPR,
  formatQuantity,
  formatTimeHHMM,
  toLocalDateKey,
} from '../utils/formatters';
import { formatDualDate } from '../utils/nepaliDate';
import { BillReceiptModal } from '../components/BillReceiptModal';
import {
  paymentBadgeClass,
  paymentMethodLabel,
  tr,
} from '../components/uiHelpers';

interface DailySalesReportPageProps {
  bills: Bill[];
  settings: ShopSettings;
  initialPaymentFilter?: PaymentMethod | 'ALL';
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return toLocalDateKey(dt);
}

const FILTER_OPTIONS: Array<PaymentMethod | 'ALL'> = [
  'ALL',
  'CASH',
  'QR',
  'CARD',
  'CREDIT',
  'OTHER',
];

export const DailySalesReportPage: React.FC<DailySalesReportPageProps> = ({
  bills,
  settings,
  initialPaymentFilter = 'ALL',
}) => {
  const { language } = useI18n();
  const todayKey = toLocalDateKey();
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [paymentFilter, setPaymentFilter] = useState<PaymentMethod | 'ALL'>(
    initialPaymentFilter,
  );
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);

  useEffect(() => {
    setPaymentFilter(initialPaymentFilter);
  }, [initialPaymentFilter]);

  const summary = useMemo(
    () => computeDailySalesSummary(bills, selectedDate),
    [bills, selectedDate],
  );

  const filteredBills = useMemo(() => {
    if (paymentFilter === 'ALL') return summary.bills;
    return summary.bills.filter((b) => b.paymentMethod === paymentFilter);
  }, [summary.bills, paymentFilter]);

  const countByMethod = useMemo(() => {
    const counts: Record<PaymentMethod | 'ALL', number> = {
      ALL: summary.bills.length,
      CASH: 0,
      QR: 0,
      CARD: 0,
      CREDIT: 0,
      OTHER: 0,
    };
    for (const b of summary.bills) {
      counts[b.paymentMethod] = (counts[b.paymentMethod] ?? 0) + 1;
    }
    return counts;
  }, [summary.bills]);

  const formatItemsPreview = (bill: Bill): string => {
    const parts = bill.items.slice(0, 4).map((item) => {
      const name =
        language === 'ne'
          ? item.nameNe || item.nameEn
          : item.nameEn || item.nameNe;
      return `${name} (${formatQuantity(item.quantity, item.quantityUnit, language)})`;
    });
    if (bill.items.length > 4) {
      parts.push(`+${bill.items.length - 4}`);
    }
    return parts.join(', ');
  };

  return (
    <main className="max-w-4xl mx-auto px-3 sm:px-4 py-5 space-y-5">
      {/* Header & Date Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {tr(language, 'Daily Sales Report', 'दैनिक बिक्री रिपोर्ट')}
          </h1>
          <p className="text-sm text-slate-600" data-testid="daily-report-dual-date">
            {(() => {
              const dual = formatDualDate(selectedDate);
              const dateLabel =
                language === 'ne'
                  ? `${dual.bsPrettyNe} • ${dual.adNe}`
                  : `${dual.bsPrettyEn} • ${dual.adEn}`;
              return selectedDate === todayKey
                ? `${tr(language, 'Today', 'आज')} — ${dateLabel}`
                : dateLabel;
            })()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
          <button
            type="button"
            onClick={() => setSelectedDate((prev) => shiftDateKey(prev, -1))}
            aria-label={tr(language, 'Previous day', 'अघिल्लो दिन')}
            className="shrink-0 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white hover:bg-green-50 text-slate-700"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value || todayKey)}
            data-testid="daily-report-date-input"
            aria-label={tr(language, 'Select report date', 'रिपोर्ट मिति छान्नुहोस्')}
            className="min-w-0 flex-1 sm:flex-none max-w-full appearance-none h-[44px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white font-bold text-sm text-slate-900"
          />

          <button
            type="button"
            onClick={() => setSelectedDate((prev) => shiftDateKey(prev, 1))}
            aria-label={tr(language, 'Next day', 'अर्को दिन')}
            className="shrink-0 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white hover:bg-green-50 text-slate-700"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          {selectedDate !== todayKey && (
            <button
              type="button"
              onClick={() => setSelectedDate(todayKey)}
              className="shrink-0 min-h-[44px] px-3 rounded-xl bg-green-700 text-white font-bold text-xs"
            >
              {tr(language, 'Today', 'आज')}
            </button>
          )}

          <button
            type="button"
            onClick={() => void exportDailySalesExcelFile(bills, selectedDate, settings)}
            data-testid="daily-report-export-excel-btn"
            className="shrink-0 min-h-[44px] px-3 rounded-xl border border-green-700 bg-green-50 hover:bg-green-100 text-green-900 font-bold text-xs inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span className="hidden sm:inline">
              {tr(language, 'Excel', 'Excel')}
            </span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards (clickable to filter by payment method) */}
      <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => setPaymentFilter('ALL')}
          data-testid="report-total-sales"
          className={`col-span-2 sm:col-span-1 text-left rounded-2xl bg-green-700 text-white p-4 flex flex-col justify-between min-h-[100px] ${
            paymentFilter === 'ALL' ? 'ring-2 ring-offset-2 ring-green-700' : 'opacity-95'
          }`}
        >
          <div className="flex items-center justify-between text-green-100 text-sm font-bold">
            <span>{tr(language, 'Total Sales', 'कुल बिक्री')}</span>
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold mt-2">
            {formatNPR(summary.totalSales)}
          </div>
        </button>

        <div
          data-testid="report-total-bills"
          className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between min-h-[100px]"
        >
          <div className="flex items-center justify-between text-slate-600 text-sm font-bold">
            <span>{tr(language, 'Total Bills', 'कुल बिल')}</span>
            <ReceiptText className="w-5 h-5 text-green-700" />
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-2">
            {summary.totalBills}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPaymentFilter('CASH')}
          data-testid="report-cash-sales"
          className={`text-left rounded-2xl bg-white p-4 flex flex-col justify-between min-h-[100px] border-2 ${
            paymentFilter === 'CASH'
              ? 'border-green-700 bg-green-50/50'
              : 'border-slate-200 hover:border-green-400'
          }`}
        >
          <div className="flex items-center justify-between text-slate-600 text-sm font-bold">
            <span>{tr(language, 'Cash Payments', 'नगद भुक्तानी')}</span>
            <Banknote className="w-5 h-5 text-green-700" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2">
            {formatNPR(summary.cashSales)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPaymentFilter('QR')}
          data-testid="report-qr-sales"
          className={`text-left rounded-2xl p-4 flex flex-col justify-between min-h-[100px] border-2 ${
            paymentFilter === 'QR'
              ? 'border-blue-700 bg-blue-50'
              : 'border-blue-200 bg-blue-50/40 hover:border-blue-400'
          }`}
        >
          <div className="flex items-center justify-between text-blue-900 text-sm font-bold">
            <span>{tr(language, 'QR Payments', 'क्युआर भुक्तानी')}</span>
            <QrCode className="w-5 h-5 text-blue-700" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-blue-950 mt-2">
            {formatNPR(summary.qrSales)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPaymentFilter('CARD')}
          data-testid="report-card-sales"
          className={`text-left rounded-2xl bg-white p-4 flex flex-col justify-between min-h-[100px] border-2 ${
            paymentFilter === 'CARD'
              ? 'border-purple-700 bg-purple-50/50'
              : 'border-slate-200 hover:border-purple-400'
          }`}
        >
          <div className="flex items-center justify-between text-slate-600 text-sm font-bold">
            <span>{tr(language, 'Card Payments', 'कार्ड भुक्तानी')}</span>
            <CreditCard className="w-5 h-5 text-green-700" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2">
            {formatNPR(summary.cardSales)}
          </div>
        </button>

        {summary.otherSales > 0 && (
          <button
            type="button"
            onClick={() => setPaymentFilter('OTHER')}
            data-testid="report-other-sales"
            className={`text-left rounded-2xl bg-white p-4 flex flex-col justify-between min-h-[100px] border-2 ${
              paymentFilter === 'OTHER'
                ? 'border-slate-700 bg-slate-50'
                : 'border-slate-200 hover:border-slate-400'
            }`}
          >
            <div className="flex items-center justify-between text-slate-600 text-sm font-bold">
              <span>{tr(language, 'Other Payments', 'अन्य भुक्तानी')}</span>
              <Wallet className="w-5 h-5 text-green-700" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2">
              {formatNPR(summary.otherSales)}
            </div>
          </button>
        )}

        {(summary.creditSales ?? 0) > 0 && (
          <button
            type="button"
            onClick={() => setPaymentFilter('CREDIT')}
            data-testid="report-credit-sales"
            className={`text-left rounded-2xl bg-rose-50 p-4 flex flex-col justify-between min-h-[100px] border-2 ${
              paymentFilter === 'CREDIT'
                ? 'border-rose-700'
                : 'border-rose-200 hover:border-rose-400'
            }`}
          >
            <div className="flex items-center justify-between text-rose-800 text-sm font-bold">
              <span>{tr(language, 'Credit Sales (बाँकी)', 'बाँकी बिक्री (Credit)')}</span>
              <Wallet className="w-5 h-5 text-rose-700" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-rose-800 mt-2">
              {formatNPR(summary.creditSales ?? 0)}
            </div>
          </button>
        )}

        <div
          data-testid="report-total-discounts"
          className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between min-h-[100px]"
        >
          <div className="flex items-center justify-between text-slate-600 text-sm font-bold">
            <span>{tr(language, 'Total Discounts', 'कुल छुट')}</span>
            <Percent className="w-5 h-5 text-green-700" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2">
            {formatNPR(summary.totalDiscounts)}
          </div>
        </div>
      </section>

      {/* Payment Method Filter Bar + Bills for Selected Date */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-slate-900">
            {paymentFilter === 'ALL'
              ? tr(
                  language,
                  `Bills on ${selectedDate} (${filteredBills.length})`,
                  `${selectedDate} का बिलहरू (${filteredBills.length})`,
                )
              : tr(
                  language,
                  `${paymentMethodLabel(paymentFilter, language)} Bills on ${selectedDate} (${filteredBills.length})`,
                  `${selectedDate} का ${paymentMethodLabel(paymentFilter, language)} बिलहरू (${filteredBills.length})`,
                )}
          </h2>

          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_OPTIONS.filter(
              (m) => m === 'ALL' || m === 'CASH' || m === 'QR' || countByMethod[m] > 0,
            ).map((method) => {
              const active = paymentFilter === method;
              const label =
                method === 'ALL'
                  ? tr(language, 'All', 'सबै')
                  : paymentMethodLabel(method, language);
              return (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentFilter(method)}
                  data-testid={`report-filter-${method}`}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border transition-colors ${
                    active
                      ? method === 'QR'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-green-700 text-white border-green-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-green-500'
                  }`}
                >
                  {label} ({countByMethod[method]})
                </button>
              );
            })}
          </div>
        </div>

        {filteredBills.length === 0 ? (
          <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center text-slate-500 font-medium">
            {paymentFilter === 'ALL'
              ? tr(
                  language,
                  'No sales recorded for this date.',
                  'यस मितिमा कुनै बिक्री रेकर्ड छैन।',
                )
              : tr(
                  language,
                  `No ${paymentMethodLabel(paymentFilter, language)} bills for this date.`,
                  `यस मितिमा ${paymentMethodLabel(paymentFilter, language)} बाट कुनै बिल छैन।`,
                )}
          </div>
        ) : (
          <div className="space-y-2">
            {filteredBills.map((bill) => (
              <button
                key={bill.id}
                type="button"
                onClick={() => setSelectedBill(bill)}
                data-testid={`report-bill-${bill.billNumber}`}
                className="w-full text-left p-4 rounded-2xl bg-white border border-slate-200 hover:border-green-600 hover:bg-green-50/40 flex items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold font-mono text-slate-900">
                      #{bill.billNumber}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold border ${paymentBadgeClass(
                        bill.paymentMethod,
                      )}`}
                    >
                      {paymentMethodLabel(bill.paymentMethod, language)}
                    </span>
                    {bill.customerName && (
                      <span className="text-xs font-semibold text-slate-600">
                        • {bill.customerName}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-600">
                    {formatTimeHHMM(bill.createdAt)} • {bill.items.length}{' '}
                    {tr(language, 'items', 'सामान')}
                    {bill.discount > 0
                      ? ` • ${tr(language, 'Disc', 'छुट')}: ${formatNPR(bill.discount)}`
                      : ''}
                  </div>
                  {bill.items.length > 0 && (
                    <div className="text-xs text-slate-700 font-medium truncate">
                      {formatItemsPreview(bill)}
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <div className="font-extrabold text-green-800 text-lg">
                    {formatNPR(bill.total)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {selectedBill && (
        <BillReceiptModal
          bill={selectedBill}
          settings={settings}
          onClose={() => setSelectedBill(null)}
        />
      )}
    </main>
  );
};
