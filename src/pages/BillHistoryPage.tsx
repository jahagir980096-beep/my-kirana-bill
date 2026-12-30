import React, { useMemo, useState } from 'react';
import { Calendar, Pencil, ReceiptText, Search, X } from 'lucide-react';
import type { Bill, PaymentMethod, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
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

interface BillHistoryPageProps {
  bills: Bill[];
  settings: ShopSettings;
  onEditBill?: (bill: Bill) => void;
}

const HISTORY_PAYMENT_FILTERS: Array<PaymentMethod | 'ALL'> = [
  'ALL',
  'CASH',
  'QR',
  'CARD',
  'CREDIT',
];

export const BillHistoryPage: React.FC<BillHistoryPageProps> = ({
  bills,
  settings,
  onEditBill,
}) => {
  const { language } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [dateQuickFilter, setDateQuickFilter] = useState<'ALL' | 'TODAY' | 'YESTERDAY'>('ALL');
  const [paymentFilter, setPaymentFilter] = useState<PaymentMethod | 'ALL'>('ALL');
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);

  const { todayKey, yesterdayKey } = useMemo(() => {
    const now = new Date();
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    return {
      todayKey: toLocalDateKey(now),
      yesterdayKey: toLocalDateKey(yest),
    };
  }, []);

  const activeDateKey = useMemo(() => {
    if (dateFilter) return dateFilter;
    if (dateQuickFilter === 'TODAY') return todayKey;
    if (dateQuickFilter === 'YESTERDAY') return yesterdayKey;
    return '';
  }, [dateFilter, dateQuickFilter, todayKey, yesterdayKey]);

  const filteredBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bills.filter((bill) => {
      if (activeDateKey && bill.dateKey !== activeDateKey) return false;
      if (paymentFilter !== 'ALL' && bill.paymentMethod !== paymentFilter) return false;
      if (!q) return true;
      return (
        bill.billNumber.toLowerCase().includes(q) ||
        (bill.customerName && bill.customerName.toLowerCase().includes(q)) ||
        (bill.customerPhone && bill.customerPhone.toLowerCase().includes(q)) ||
        bill.items.some(
          (i) =>
            i.nameEn.toLowerCase().includes(q) || i.nameNe.toLowerCase().includes(q),
        )
      );
    });
  }, [bills, searchQuery, activeDateKey, paymentFilter]);

  const groupedBills = useMemo(() => {
    const map = new Map<string, Bill[]>();
    for (const bill of filteredBills) {
      const key = bill.dateKey || toLocalDateKey(bill.createdAt);
      const list = map.get(key);
      if (list) {
        list.push(bill);
      } else {
        map.set(key, [bill]);
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([dateKey, groupItems]) => {
        const sortedItems = [...groupItems].sort((a, b) => b.createdAt - a.createdAt);
        const groupTotal = sortedItems.reduce((sum, b) => sum + (b.total || 0), 0);
        const dual = formatDualDate(dateKey);
        const isToday = dateKey === todayKey;
        const isYesterday = dateKey === yesterdayKey;
        return {
          dateKey,
          bills: sortedItems,
          total: groupTotal,
          dual,
          isToday,
          isYesterday,
        };
      });
  }, [filteredBills, todayKey, yesterdayKey]);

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
        <div className="sm:col-span-7 relative min-w-0">
          <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            data-testid="bill-history-search"
            placeholder={tr(
              language,
              'Search Bill No, Item, Customer or Phone...',
              'बिल नं, सामान, ग्राहकको नाम वा फोन खोज्नुहोस्...',
            )}
            className="w-full min-w-0 min-h-[48px] pl-11 pr-10 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white text-sm sm:text-base"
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

        <div className="sm:col-span-5 flex items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                if (e.target.value) setDateQuickFilter('ALL');
              }}
              data-testid="bill-history-date-filter"
              aria-label={tr(language, 'Filter by date', 'मिति अनुसार छान्नुहोस्')}
              className="block w-full min-w-0 max-w-full appearance-none h-[48px] pl-9 pr-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white text-sm font-medium text-slate-800"
            />
          </div>
          {dateFilter && (
            <button
              type="button"
              onClick={() => {
                setDateFilter('');
                setDateQuickFilter('ALL');
              }}
              className="shrink-0 min-h-[48px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs whitespace-nowrap"
            >
              {tr(language, 'Clear', 'हटाउनुहोस्')}
            </button>
          )}
        </div>
      </div>

      {/* Quick Date Filter Pills: All / Today / Yesterday */}
      <div className="flex flex-wrap items-center gap-1.5" data-testid="history-date-quick-filters">
        {([
          { id: 'ALL', labelEn: 'All Dates', labelNe: 'सबै मिति' },
          { id: 'TODAY', labelEn: 'Today (आज)', labelNe: 'आज (Today)' },
          { id: 'YESTERDAY', labelEn: 'Yesterday (हिजो)', labelNe: 'हिजो (Yesterday)' },
        ] as const).map((opt) => {
          const active = !dateFilter && dateQuickFilter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setDateFilter('');
                setDateQuickFilter(opt.id);
              }}
              data-testid={`history-date-${opt.id}`}
              className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold border transition-colors ${
                active
                  ? 'bg-emerald-800 text-white border-emerald-800'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-600'
              }`}
            >
              {tr(language, opt.labelEn, opt.labelNe)}
            </button>
          );
        })}
      </div>

      {activeDateKey && (() => {
        const filterDual = formatDualDate(activeDateKey);
        return (
          <div className="text-xs font-semibold text-green-900 bg-green-50 border border-green-200 rounded-xl px-3 py-1.5 inline-flex flex-wrap items-center gap-2">
            <span>
              {activeDateKey === todayKey
                ? tr(language, 'Today:', 'आज:')
                : activeDateKey === yesterdayKey
                  ? tr(language, 'Yesterday:', 'हिजो:')
                  : tr(language, 'Selected Date:', 'छानिएको मिति:')}
            </span>
            <span>
              {language === 'ne' ? filterDual.lineNe : filterDual.lineEn}
            </span>
          </div>
        );
      })()}

      {/* Payment Method Quick Filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        {HISTORY_PAYMENT_FILTERS.map((method) => {
          const active = paymentFilter === method;
          const label =
            method === 'ALL'
              ? tr(language, 'All Payments', 'सबै भुक्तानी')
              : paymentMethodLabel(method, language);
          return (
            <button
              key={method}
              type="button"
              onClick={() => setPaymentFilter(method)}
              data-testid={`history-filter-${method}`}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border transition-colors ${
                active
                  ? method === 'QR'
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-green-700 text-white border-green-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-green-500'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Bills List Grouped by Date (NO delete button to guarantee old bills are never wiped) */}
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
        <div className="space-y-5">
          {groupedBills.map((group) => {
            const headingLabel = group.isToday
              ? tr(language, 'Today (आज)', 'आज (Today)')
              : group.isYesterday
                ? tr(language, 'Yesterday (हिजो)', 'हिजो (Yesterday)')
                : language === 'ne'
                  ? group.dual.lineNe
                  : group.dual.lineEn;
            const dateSubLabel =
              group.isToday || group.isYesterday
                ? language === 'ne'
                  ? group.dual.lineNe
                  : group.dual.lineEn
                : '';
            return (
              <section key={group.dateKey} data-testid={`history-group-${group.dateKey}`} className="space-y-2.5">
                <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-100/95 backdrop-blur border border-slate-200 shadow-2xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-xs sm:text-sm font-extrabold ${
                        group.isToday
                          ? 'text-green-800'
                          : group.isYesterday
                            ? 'text-amber-800'
                            : 'text-slate-900'
                      }`}
                    >
                      {headingLabel}
                    </span>
                    {dateSubLabel && (
                      <span className="text-[11px] sm:text-xs font-medium text-slate-600">
                        — {dateSubLabel}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                      {group.bills.length}{' '}
                      {group.bills.length === 1
                        ? tr(language, 'bill', 'बिल')
                        : tr(language, 'bills', 'बिलहरू')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-green-700 text-white font-mono">
                      {formatNPR(group.total)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {group.bills.map((bill) => (
            <div
              key={bill.id}
              className="rounded-2xl bg-white border-2 border-slate-200 hover:border-green-600 shadow-2xs flex flex-col sm:flex-row sm:items-stretch overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setSelectedBill(bill)}
                data-testid={`history-bill-${bill.billNumber}`}
                className="flex-1 text-left p-4 hover:bg-green-50/40 active:bg-green-50 flex flex-wrap items-center justify-between gap-3 min-w-0"
              >
                <div className="space-y-1 min-w-0 flex-1">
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
                    {bill.updatedAt && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                        {tr(language, 'Edited', 'एडिट')}
                      </span>
                    )}
                  </div>
                  <div className="text-xs sm:text-sm text-slate-600">
                    {(() => {
                      const dual = formatDualDate(bill.createdAt);
                      return language === 'ne' ? dual.lineNe : dual.lineEn;
                    })()}{' '}
                    • {formatTimeHHMM(bill.createdAt)} •{' '}
                    {bill.items.length}{' '}
                    {bill.items.length === 1
                      ? tr(language, 'item', 'सामान')
                      : tr(language, 'items', 'सामानहरू')}
                  </div>
                  {bill.items.length > 0 && (
                    <div className="text-xs text-slate-700 font-medium truncate">
                      {bill.items
                        .slice(0, 4)
                        .map((item) => {
                          const name =
                            language === 'ne'
                              ? item.nameNe || item.nameEn
                              : item.nameEn || item.nameNe;
                          return `${name} (${formatQuantity(item.quantity, item.quantityUnit, language)})`;
                        })
                        .join(', ')}
                      {bill.items.length > 4 ? ` +${bill.items.length - 4}` : ''}
                    </div>
                  )}
                  {(bill.customerName || bill.customerPhone || bill.customerPanVat) && (
                    <div className="text-xs text-slate-600 font-medium">
                      {[
                        bill.customerName,
                        bill.customerPhone,
                        bill.customerPanVat ? `PAN: ${bill.customerPanVat}` : '',
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </div>
                  )}
                  {bill.paymentMethod !== 'CREDIT' &&
                    typeof bill.cashReceived === 'number' &&
                    bill.cashReceived > 0 && (
                      <div
                        data-testid={`history-cash-info-${bill.billNumber}`}
                        className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] font-bold"
                      >
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200">
                          {tr(language, 'Given:', 'दिएको:')}{' '}
                          {bill.receivedCurrency === 'INR' && bill.receivedInrAmount
                            ? `₹${bill.receivedInrAmount} INR → ${formatNPR(bill.cashReceived)}`
                            : formatNPR(bill.cashReceived)}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {tr(language, 'Return:', 'फिर्ता:')}{' '}
                          {formatNPR(bill.changeReturned ?? 0)}
                        </span>
                      </div>
                    )}
                  {bill.paymentMethod === 'CREDIT' && (bill.dueAmount ?? 0) > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] font-bold">
                      {(bill.paidAmount ?? 0) > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200">
                          {tr(language, 'Paid:', 'बुझाएको:')} {formatNPR(bill.paidAmount ?? 0)}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200">
                        {tr(language, 'Due:', 'बाँकी:')} {formatNPR(bill.dueAmount ?? bill.total)}
                      </span>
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

              {onEditBill && (
                <button
                  type="button"
                  data-testid={`edit-bill-${bill.billNumber}`}
                  onClick={() => onEditBill(bill)}
                  title={tr(language, `Edit Bill #${bill.billNumber}`, `बिल #${bill.billNumber} एडिट गर्नुहोस्`)}
                  className="sm:w-24 min-h-[42px] px-3 py-2 border-t sm:border-t-0 sm:border-l border-slate-200 bg-amber-50/70 hover:bg-amber-100 text-amber-950 font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <Pencil className="w-4 h-4 text-amber-700" />
                  <span>{tr(language, 'Edit', 'एडिट')}</span>
                </button>
              )}
                  </div>
                ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {selectedBill && (
        <BillReceiptModal
          bill={selectedBill}
          settings={settings}
          onClose={() => setSelectedBill(null)}
          onEditBill={
            onEditBill
              ? (bill) => {
                  setSelectedBill(null);
                  onEditBill(bill);
                }
              : undefined
          }
        />
      )}
    </main>
  );
};
