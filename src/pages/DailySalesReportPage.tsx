import React, { useMemo, useState } from 'react';
import {
  Banknote,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Percent,
  QrCode,
  ReceiptText,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { Bill, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { computeDailySalesSummary } from '../utils/calculator';
import {
  formatNPR,
  formatTimeHHMM,
  toLocalDateKey,
} from '../utils/formatters';
import { BillReceiptModal } from '../components/BillReceiptModal';
import {
  paymentBadgeClass,
  paymentMethodLabel,
  tr,
} from '../components/uiHelpers';

interface DailySalesReportPageProps {
  bills: Bill[];
  settings: ShopSettings;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return toLocalDateKey(dt);
}

export const DailySalesReportPage: React.FC<DailySalesReportPageProps> = ({
  bills,
  settings,
}) => {
  const { language } = useI18n();
  const todayKey = toLocalDateKey();
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);

  const summary = useMemo(
    () => computeDailySalesSummary(bills, selectedDate),
    [bills, selectedDate],
  );

  return (
    <main className="max-w-4xl mx-auto px-3 sm:px-4 py-5 space-y-5">
      {/* Header & Date Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {tr(language, 'Daily Sales Report', 'दैनिक बिक्री रिपोर्ट')}
          </h1>
          <p className="text-sm text-slate-600">
            {selectedDate === todayKey
              ? tr(language, "Today's summary", 'आजको सारांश')
              : selectedDate}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedDate((prev) => shiftDateKey(prev, -1))}
            aria-label={tr(language, 'Previous day', 'अघिल्लो दिन')}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white hover:bg-green-50 text-slate-700"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value || todayKey)}
            data-testid="daily-report-date-input"
            aria-label={tr(language, 'Select report date', 'रिपोर्ट मिति छान्नुहोस्')}
            className="min-h-[44px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white font-bold text-sm text-slate-900"
          />

          <button
            type="button"
            onClick={() => setSelectedDate((prev) => shiftDateKey(prev, 1))}
            aria-label={tr(language, 'Next day', 'अर्को दिन')}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white hover:bg-green-50 text-slate-700"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          {selectedDate !== todayKey && (
            <button
              type="button"
              onClick={() => setSelectedDate(todayKey)}
              className="min-h-[44px] px-3 rounded-xl bg-green-700 text-white font-bold text-xs"
            >
              {tr(language, 'Today', 'आज')}
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div
          data-testid="report-total-sales"
          className="col-span-2 sm:col-span-1 rounded-2xl bg-green-700 text-white p-4 flex flex-col justify-between min-h-[100px]"
        >
          <div className="flex items-center justify-between text-green-100 text-sm font-bold">
            <span>{tr(language, 'Total Sales', 'कुल बिक्री')}</span>
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold mt-2">
            {formatNPR(summary.totalSales)}
          </div>
        </div>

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

        <div
          data-testid="report-cash-sales"
          className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between min-h-[100px]"
        >
          <div className="flex items-center justify-between text-slate-600 text-sm font-bold">
            <span>{tr(language, 'Cash Payments', 'नगद भुक्तानी')}</span>
            <Banknote className="w-5 h-5 text-green-700" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2">
            {formatNPR(summary.cashSales)}
          </div>
        </div>

        <div
          data-testid="report-qr-sales"
          className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between min-h-[100px]"
        >
          <div className="flex items-center justify-between text-slate-600 text-sm font-bold">
            <span>{tr(language, 'QR Payments', 'क्युआर भुक्तानी')}</span>
            <QrCode className="w-5 h-5 text-green-700" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2">
            {formatNPR(summary.qrSales)}
          </div>
        </div>

        <div
          data-testid="report-card-sales"
          className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between min-h-[100px]"
        >
          <div className="flex items-center justify-between text-slate-600 text-sm font-bold">
            <span>{tr(language, 'Card Payments', 'कार्ड भुक्तानी')}</span>
            <CreditCard className="w-5 h-5 text-green-700" />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2">
            {formatNPR(summary.cardSales)}
          </div>
        </div>

        {summary.otherSales > 0 && (
          <div
            data-testid="report-other-sales"
            className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between min-h-[100px]"
          >
            <div className="flex items-center justify-between text-slate-600 text-sm font-bold">
              <span>{tr(language, 'Other Payments', 'अन्य भुक्तानी')}</span>
              <Wallet className="w-5 h-5 text-green-700" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2">
              {formatNPR(summary.otherSales)}
            </div>
          </div>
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

      {/* Bills for Selected Date */}
      <section className="space-y-3">
        <h2 className="text-base font-extrabold text-slate-900">
          {tr(
            language,
            `Bills on ${selectedDate} (${summary.bills.length})`,
            `${selectedDate} का बिलहरू (${summary.bills.length})`,
          )}
        </h2>

        {summary.bills.length === 0 ? (
          <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center text-slate-500 font-medium">
            {tr(
              language,
              'No sales recorded for this date.',
              'यस मितिमा कुनै बिक्री रेकर्ड छैन।',
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {summary.bills.map((bill) => (
              <button
                key={bill.id}
                type="button"
                onClick={() => setSelectedBill(bill)}
                data-testid={`report-bill-${bill.billNumber}`}
                className="w-full text-left p-4 rounded-2xl bg-white border border-slate-200 hover:border-green-600 hover:bg-green-50/40 flex items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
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
                  </div>
                  <div className="text-xs text-slate-600">
                    {formatTimeHHMM(bill.createdAt)} • {bill.items.length}{' '}
                    {tr(language, 'items', 'सामान')}
                    {bill.discount > 0
                      ? ` • ${tr(language, 'Disc', 'छुट')}: ${formatNPR(bill.discount)}`
                      : ''}
                  </div>
                </div>
                <div className="text-right">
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
