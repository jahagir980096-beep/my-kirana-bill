import React from 'react';
import {
  Banknote,
  Calculator,
  Calendar,
  History,
  Package,
  PlusCircle,
  Printer,
  QrCode,
  ReceiptText,
  TrendingUp,
} from 'lucide-react';
import type { DailySalesSummary, PaymentMethod } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { formatNPR } from '../utils/formatters';
import { formatDualDate } from '../utils/nepaliDate';
import type { AppPage } from '../components/uiHelpers';
import { tr } from '../components/uiHelpers';

interface DashboardPageProps {
  todaySummary: DailySalesSummary;
  onNavigate: (page: AppPage) => void;
  onOpenReportFilter?: (method: PaymentMethod | 'ALL') => void;
  onOpenCalculator?: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  todaySummary,
  onNavigate,
  onOpenReportFilter,
  onOpenCalculator,
}) => {
  const { language, t } = useI18n();

  const openReport = (method: PaymentMethod | 'ALL') => {
    if (onOpenReportFilter) {
      onOpenReportFilter(method);
    } else {
      onNavigate('daily-report');
    }
  };

  const todayDual = formatDualDate(todaySummary.dateKey || new Date());

  return (
    <main className="max-w-3xl mx-auto px-3 sm:px-4 py-5 space-y-5">
      {/* Today's Date (B.S. / वि.सं. + A.D. / ई.सं.) */}
      <div
        data-testid="dashboard-today-date"
        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm font-semibold text-slate-700"
      >
        <span className="inline-flex items-center gap-1.5 text-green-900 font-bold">
          <Calendar className="w-4 h-4 text-green-700 shrink-0" />
          {language === 'ne'
            ? `${todayDual.bsPrettyNe} (${todayDual.bsNe})`
            : `${todayDual.bsPrettyEn} (${todayDual.bsEn})`}
        </span>
        <span className="text-slate-600">
          {language === 'ne'
            ? `${todayDual.adNe} / ${todayDual.adEn}`
            : `${todayDual.adEn} / ${todayDual.bsNe}`}
        </span>
      </div>

      {/* 1. Primary Action: New Bill */}
      <button
        type="button"
        onClick={() => onNavigate('new-bill')}
        data-testid="dashboard-new-bill"
        className="w-full min-h-[76px] px-6 py-5 rounded-2xl bg-green-700 hover:bg-green-800 active:bg-green-900 text-white shadow-sm flex items-center justify-center gap-3 text-xl sm:text-2xl font-extrabold tracking-tight"
      >
        <PlusCircle className="w-7 h-7 shrink-0" />
        <span>{t('dashboard.newBill')}</span>
      </button>

      {/* 2-5. Today's Summary KPI Cards (Total, Bills, Cash, QR) */}
      <section
        aria-label={tr(language, "Today's Summary", 'आजको सारांश')}
        className="grid grid-cols-2 sm:grid-cols-4 gap-3"
      >
        {/* Today's Total Sales (clickable to open Daily Sales Report) */}
        <button
          type="button"
          onClick={() => openReport('ALL')}
          data-testid="dashboard-today-sales"
          className="text-left rounded-2xl bg-green-50 border-2 border-green-200 hover:border-green-500 active:bg-green-100 p-3.5 sm:p-4 min-h-[104px] flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs sm:text-sm font-bold text-green-900">
              {t('dashboard.todaysTotalSales')}
            </span>
            <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-green-700 shrink-0" />
          </div>
          <div className="mt-2">
            <div className="text-lg sm:text-2xl font-extrabold text-green-800 tracking-tight">
              {formatNPR(todaySummary.totalSales)}
            </div>
            <div className="text-[11px] font-medium text-green-700 mt-0.5">
              {t('dashboard.tapToViewReport')} →
            </div>
          </div>
        </button>

        {/* Today's Total Bills */}
        <button
          type="button"
          onClick={() => openReport('ALL')}
          data-testid="dashboard-today-bills"
          className="text-left rounded-2xl bg-white border border-slate-200 hover:border-green-500 p-3.5 sm:p-4 min-h-[104px] flex flex-col justify-between shadow-2xs"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs sm:text-sm font-bold text-slate-600">
              {t('dashboard.todaysTotalBills')}
            </span>
            <ReceiptText className="w-4 h-4 sm:w-5 sm:h-5 text-green-700 shrink-0" />
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-2">
            {todaySummary.totalBills}
          </div>
        </button>

        {/* Today's Cash Sales */}
        <button
          type="button"
          onClick={() => openReport('CASH')}
          data-testid="dashboard-today-cash"
          className="text-left rounded-2xl bg-white border border-slate-200 hover:border-green-500 active:bg-green-50/40 p-3.5 sm:p-4 min-h-[104px] flex flex-col justify-between shadow-2xs"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs sm:text-sm font-bold text-slate-600">
              {t('dashboard.todaysCashSales')}
            </span>
            <Banknote className="w-4 h-4 sm:w-5 sm:h-5 text-green-700 shrink-0" />
          </div>
          <div className="mt-2">
            <div className="text-lg sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              {formatNPR(todaySummary.cashSales)}
            </div>
            <div className="text-[11px] font-medium text-slate-500 mt-0.5">
              {tr(language, 'View Cash bills →', 'नगद बिल हेर्नुहोस् →')}
            </div>
          </div>
        </button>

        {/* Today's QR Sales */}
        <button
          type="button"
          onClick={() => openReport('QR')}
          data-testid="dashboard-today-qr"
          className="text-left rounded-2xl bg-blue-50/60 border-2 border-blue-200 hover:border-blue-500 active:bg-blue-100/60 p-3.5 sm:p-4 min-h-[104px] flex flex-col justify-between shadow-2xs"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs sm:text-sm font-bold text-blue-900">
              {t('dashboard.todaysQrSales')}
            </span>
            <QrCode className="w-4 h-4 sm:w-5 sm:h-5 text-blue-700 shrink-0" />
          </div>
          <div className="mt-2">
            <div className="text-lg sm:text-2xl font-extrabold text-blue-900 tracking-tight">
              {formatNPR(todaySummary.qrSales)}
            </div>
            <div className="text-[11px] font-medium text-blue-700 mt-0.5">
              {tr(language, 'View QR items →', 'क्युआर सामान हेर्नुहोस् →')}
            </div>
          </div>
        </button>
      </section>

      {/* 5-8. Main Action Buttons */}
      <section
        aria-label={tr(language, 'Quick Actions', 'मुख्य कार्यहरू')}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
      >
        {/* 5. Bill History */}
        <button
          type="button"
          onClick={() => onNavigate('bill-history')}
          data-testid="dashboard-bill-history"
          className="min-h-[84px] p-4 rounded-2xl bg-white border-2 border-slate-200 hover:border-green-600 hover:bg-green-50/50 active:bg-green-50 flex sm:flex-col items-center sm:items-start justify-start gap-3 text-left shadow-2xs"
        >
          <span className="w-12 h-12 rounded-xl bg-green-100 text-green-800 flex items-center justify-center shrink-0">
            <History className="w-6 h-6" />
          </span>
          <span className="font-bold text-base sm:text-lg text-slate-900">
            {t('dashboard.billHistory')}
          </span>
        </button>

        {/* 6. Calculator & NPR-INR Batta (F9) */}
        {onOpenCalculator && (
          <button
            type="button"
            onClick={onOpenCalculator}
            data-testid="dashboard-calculator-btn"
            className="min-h-[84px] p-4 rounded-2xl bg-amber-50/60 border-2 border-amber-300 hover:border-amber-600 hover:bg-amber-50 active:bg-amber-100 flex sm:flex-col items-center sm:items-start justify-start gap-3 text-left shadow-2xs"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="w-12 h-12 rounded-xl bg-amber-200 text-amber-900 flex items-center justify-center shrink-0">
                <Calculator className="w-6 h-6" />
              </span>
              <kbd className="px-2 py-0.5 rounded-md bg-amber-200 text-amber-950 font-mono text-xs font-extrabold">
                F9
              </kbd>
            </div>
            <div>
              <span className="block font-bold text-base sm:text-lg text-slate-900 leading-tight">
                {tr(language, 'Calc & INR Batta', 'हिसाब र भारु बट्टा')}
              </span>
              <span className="text-[11px] font-semibold text-amber-900">
                {tr(language, 'NPR ↔ INR Auto', 'नेरु ↔ भारु अटो')}
              </span>
            </div>
          </button>
        )}

        {/* 7. Manage Items */}
        <button
          type="button"
          onClick={() => onNavigate('items')}
          data-testid="dashboard-manage-items"
          className="min-h-[84px] p-4 rounded-2xl bg-white border-2 border-slate-200 hover:border-green-600 hover:bg-green-50/50 active:bg-green-50 flex sm:flex-col items-center sm:items-start justify-start gap-3 text-left shadow-2xs"
        >
          <span className="w-12 h-12 rounded-xl bg-green-100 text-green-800 flex items-center justify-center shrink-0">
            <Package className="w-6 h-6" />
          </span>
          <span className="font-bold text-base sm:text-lg text-slate-900">
            {t('dashboard.manageItems')}
          </span>
        </button>

        {/* 8. Printer Settings */}
        <button
          type="button"
          onClick={() => onNavigate('printer-settings')}
          data-testid="dashboard-printer-settings"
          className="min-h-[84px] p-4 rounded-2xl bg-white border-2 border-slate-200 hover:border-green-600 hover:bg-green-50/50 active:bg-green-50 flex sm:flex-col items-center sm:items-start justify-start gap-3 text-left shadow-2xs"
        >
          <span className="w-12 h-12 rounded-xl bg-green-100 text-green-800 flex items-center justify-center shrink-0">
            <Printer className="w-6 h-6" />
          </span>
          <span className="font-bold text-base sm:text-lg text-slate-900">
            {t('dashboard.printerSettings')}
          </span>
        </button>
      </section>
    </main>
  );
};
