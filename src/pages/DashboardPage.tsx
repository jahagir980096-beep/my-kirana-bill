import React from 'react';
import {
  Banknote,
  History,
  Package,
  PlusCircle,
  Printer,
  ReceiptText,
  TrendingUp,
} from 'lucide-react';
import type { DailySalesSummary } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { formatNPR } from '../utils/formatters';
import type { AppPage } from '../components/uiHelpers';
import { tr } from '../components/uiHelpers';

interface DashboardPageProps {
  todaySummary: DailySalesSummary;
  onNavigate: (page: AppPage) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  todaySummary,
  onNavigate,
}) => {
  const { language, t } = useI18n();

  return (
    <main className="max-w-3xl mx-auto px-3 sm:px-4 py-5 space-y-5">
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

      {/* 2-4. Today's Summary KPI Cards */}
      <section
        aria-label={tr(language, "Today's Summary", 'आजको सारांश')}
        className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        {/* 2. Today's Total Sales (clickable to open Daily Sales Report) */}
        <button
          type="button"
          onClick={() => onNavigate('daily-report')}
          data-testid="dashboard-today-sales"
          className="text-left rounded-2xl bg-green-50 border-2 border-green-200 hover:border-green-500 active:bg-green-100 p-4 min-h-[104px] flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-green-900">
              {t('dashboard.todaysTotalSales')}
            </span>
            <TrendingUp className="w-5 h-5 text-green-700 shrink-0" />
          </div>
          <div className="mt-2">
            <div className="text-2xl font-extrabold text-green-800 tracking-tight">
              {formatNPR(todaySummary.totalSales)}
            </div>
            <div className="text-xs font-medium text-green-700 mt-0.5">
              {t('dashboard.tapToViewReport')} →
            </div>
          </div>
        </button>

        {/* 3. Today's Total Bills */}
        <div
          data-testid="dashboard-today-bills"
          className="rounded-2xl bg-white border border-slate-200 p-4 min-h-[104px] flex flex-col justify-between shadow-2xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-slate-600">
              {t('dashboard.todaysTotalBills')}
            </span>
            <ReceiptText className="w-5 h-5 text-green-700 shrink-0" />
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-2">
            {todaySummary.totalBills}
          </div>
        </div>

        {/* 4. Today's Cash Sales */}
        <div
          data-testid="dashboard-today-cash"
          className="rounded-2xl bg-white border border-slate-200 p-4 min-h-[104px] flex flex-col justify-between shadow-2xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-slate-600">
              {t('dashboard.todaysCashSales')}
            </span>
            <Banknote className="w-5 h-5 text-green-700 shrink-0" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-2">
            {formatNPR(todaySummary.cashSales)}
          </div>
        </div>
      </section>

      {/* 5-7. Main Action Buttons */}
      <section
        aria-label={tr(language, 'Quick Actions', 'मुख्य कार्यहरू')}
        className="grid grid-cols-1 sm:grid-cols-3 gap-3"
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

        {/* 6. Manage Items */}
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

        {/* 7. Printer Settings */}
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
