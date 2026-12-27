import React, { useMemo, useState } from 'react';
import { Calendar, ReceiptText, Search, X } from 'lucide-react';
import type { Bill, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
import {
  formatDateDDMMYYYY,
  formatNPR,
  formatTimeHHMM,
} from '../utils/formatters';
import { BillReceiptModal } from '../components/BillReceiptModal';
import {
  paymentBadgeClass,
  paymentMethodLabel,
  tr,
} from '../components/uiHelpers';

interface BillHistoryPageProps {
  bills: Bill[];
  settings: ShopSettings;
}

export const BillHistoryPage: React.FC<BillHistoryPageProps> = ({
  bills,
  settings,
}) => {
  const { language } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);

  const filteredBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bills.filter((bill) => {
      if (dateFilter && bill.dateKey !== dateFilter) return false;
      if (!q) return true;
      return (
        bill.billNumber.toLowerCase().includes(q) ||
        (bill.customerName && bill.customerName.toLowerCase().includes(q)) ||
        (bill.customerPhone && bill.customerPhone.toLowerCase().includes(q))
      );
    });
  }, [bills, searchQuery, dateFilter]);

  return (
    <main className="max-w-4xl mx-auto px-3 sm:px-4 py-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {tr(language, 'Bill History', 'बिल इतिहास')}
          </h1>
          <p className="text-sm text-slate-600">
            {tr(
              language,
              `${filteredBills.length} of ${bills.length} saved bills`,
              `कुल ${bills.length} मध्ये ${filteredBills.length} बिलहरू`,
            )}
          </p>
        </div>
      </div>

      {/* Search + Date Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-7 relative">
          <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            data-testid="bill-history-search"
            placeholder={tr(
              language,
              'Search by Bill No (e.g. 0001), Customer Name or Phone...',
              'बिल नं (जस्तै 0001), ग्राहकको नाम वा फोनबाट खोज्नुहोस्...',
            )}
            className="w-full min-h-[48px] pl-11 pr-10 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white text-sm sm:text-base"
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

        <div className="sm:col-span-5 flex items-center gap-2">
          <div className="relative flex-1">
            <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              data-testid="bill-history-date-filter"
              aria-label={tr(language, 'Filter by date', 'मिति अनुसार छान्नुहोस्')}
              className="w-full min-h-[48px] pl-9 pr-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white text-sm font-medium"
            />
          </div>
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="min-h-[48px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs whitespace-nowrap"
            >
              {tr(language, 'All Dates', 'सबै मिति')}
            </button>
          )}
        </div>
      </div>

      {/* Bills List (NO delete button to guarantee old bills are never wiped) */}
      {filteredBills.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center space-y-2">
          <ReceiptText className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="font-bold text-slate-700">
            {bills.length === 0
              ? tr(language, 'No bills saved yet.', 'अहिलेसम्म कुनै बिल सुरक्षित छैन।')
              : tr(language, 'No bills match your filter.', 'तपाईंको खोज अनुसार बिल फेला परेन।')}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredBills.map((bill) => (
            <button
              key={bill.id}
              type="button"
              onClick={() => setSelectedBill(bill)}
              data-testid={`history-bill-${bill.billNumber}`}
              className="w-full text-left p-4 rounded-2xl bg-white border-2 border-slate-200 hover:border-green-600 hover:bg-green-50/40 active:bg-green-50 flex flex-wrap items-center justify-between gap-3 shadow-2xs"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-extrabold text-slate-900 text-base sm:text-lg font-mono">
                    #{bill.billNumber}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${paymentBadgeClass(
                      bill.paymentMethod,
                    )}`}
                  >
                    {paymentMethodLabel(bill.paymentMethod, language)}
                  </span>
                </div>
                <div className="text-xs sm:text-sm text-slate-600">
                  {formatDateDDMMYYYY(bill.createdAt)} • {formatTimeHHMM(bill.createdAt)} •{' '}
                  {bill.items.length}{' '}
                  {bill.items.length === 1
                    ? tr(language, 'item', 'सामान')
                    : tr(language, 'items', 'सामानहरू')}
                </div>
                {(bill.customerName || bill.customerPhone) && (
                  <div className="text-xs text-slate-500">
                    {[bill.customerName, bill.customerPhone].filter(Boolean).join(' • ')}
                  </div>
                )}
              </div>

              <div className="text-right shrink-0">
                <div className="text-lg sm:text-xl font-extrabold text-green-800">
                  {formatNPR(bill.total)}
                </div>
                <div className="text-xs font-semibold text-green-700">
                  {tr(language, 'View / Reprint →', 'हेर्नुहोस् / प्रिन्ट →')}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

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
