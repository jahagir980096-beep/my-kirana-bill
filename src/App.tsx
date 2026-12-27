import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  Bill,
  Customer,
  CustomerPayment,
  GroceryItem,
  PaymentMethod,
  ShopSettings,
} from './types';
import {
  getAllBills,
  getAllCustomerPayments,
  getAllCustomers,
  getAllItems,
  getShopSettings,
  initDatabase,
} from './db/database';
import {
  autoRestoreFromSavedFolder,
  flushAutoBackupNow,
  hasActiveBackupWrite,
  refreshCachedBackupPayload,
  restoreEmergencyBackupIfNeeded,
  saveEmergencyBackupSync,
  scheduleAutoBackup,
} from './db/backupBundle';
import {
  isLocalSyncConnected,
  scheduleLocalServerSync,
  syncNowWithLocalServer,
} from './db/localServerSync';
import { computeDailySalesSummary } from './utils/calculator';
import { toLocalDateKey } from './utils/formatters';
import { useI18n } from './i18n/I18nContext';
import { TopBar } from './components/TopBar';
import type { AppPage } from './components/uiHelpers';
import { tr } from './components/uiHelpers';
import { DashboardPage } from './pages/DashboardPage';
import { NewBillPage } from './pages/NewBillPage';
import { ItemsPage } from './pages/ItemsPage';
import { BillHistoryPage } from './pages/BillHistoryPage';
import { DailySalesReportPage } from './pages/DailySalesReportPage';
import { PrinterSettingsPage } from './pages/PrinterSettingsPage';
import { ShopSettingsPage } from './pages/ShopSettingsPage';
import { CustomersPage } from './pages/CustomersPage';
import { CalculatorExchangeModal } from './components/CalculatorExchangeModal';

export function App() {
  const { language, setLanguage } = useI18n();
  const [currentPage, setCurrentPage] = useState<AppPage>('dashboard');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerPayments, setCustomerPayments] = useState<CustomerPayment[]>([]);
  const [pendingBillCustomerId, setPendingBillCustomerId] = useState<string | null>(null);
  const [reportPaymentFilter, setReportPaymentFilter] = useState<PaymentMethod | 'ALL'>('ALL');
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [autoSyncBanner, setAutoSyncBanner] = useState<string | null>(null);
  const [showCalculatorModal, setShowCalculatorModal] = useState(false);

  const loadAllData = useCallback(async () => {
    try {
      await initDatabase();
      // 1. Auto-recover any missing bills/customers/payments after sudden power loss
      const emergencyRes = await restoreEmergencyBackupIfNeeded().catch(() => null);
      // 2. Auto-restore from linked drive/folder if permission is already granted
      const autoRes = await autoRestoreFromSavedFolder().catch(() => null);
      const [
        loadedItems,
        loadedBills,
        loadedCustomers,
        loadedPayments,
        loadedSettings,
      ] = await Promise.all([
        getAllItems(),
        getAllBills(),
        getAllCustomers(),
        getAllCustomerPayments(),
        getShopSettings(),
      ]);
      setItems(loadedItems);
      setBills(loadedBills);
      setCustomers(loadedCustomers);
      setCustomerPayments(loadedPayments);
      setSettings(loadedSettings);
      setLoadError(null);
      // Warm synchronous emergency backup cache right after load
      void refreshCachedBackupPayload().catch(() => {});

      if (autoRes?.restored) {
        setAutoSyncBanner(
          tr(
            loadedSettings.defaultLanguage,
            `Auto-restored from "${autoRes.folderName}": ${autoRes.billsRestored} new bills, ${autoRes.itemsRestored} items synced.`,
            `"${autoRes.folderName}" बाट अटो-रिस्टोर भयो: ${autoRes.billsRestored} नयाँ बिल, ${autoRes.itemsRestored} सामान।`,
          ),
        );
      } else if (emergencyRes?.restored) {
        setAutoSyncBanner(
          tr(
            loadedSettings.defaultLanguage,
            `Auto-recovered after unexpected close: ${emergencyRes.billsRestored} bills restored safely.`,
            `अचानक बन्द / पावर फेलपछि अटो-रिकभरी भयो: ${emergencyRes.billsRestored} बिल सुरक्षित रिस्टोर भए।`,
          ),
        );
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to initialize local database.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  // Automatic backup when closing app (clicking X), hiding tab, or periodic power-fail guard
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const hadPendingWrite = hasActiveBackupWrite();
      saveEmergencyBackupSync('beforeunload');
      void flushAutoBackupNow('beforeunload');
      // In Electron desktop, native win.on('close') already waits for backup flush;
      // calling preventDefault() in beforeunload silently blocks Electron from closing on X!
      const isElectronDesktop = Boolean(
        (window as unknown as { kiranaDesktop?: { isDesktop?: boolean } }).kiranaDesktop?.isDesktop,
      );
      if (!isElectronDesktop && hadPendingWrite) {
        event.preventDefault();
        event.returnValue = '';
      }
    };

    const handlePageHide = () => {
      saveEmergencyBackupSync('pagehide');
      void flushAutoBackupNow('pagehide');
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        saveEmergencyBackupSync('visibility-hidden');
        void flushAutoBackupNow('visibility-hidden');
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Periodic power-failure protection heartbeat (every 60s)
    const heartbeat = window.setInterval(() => {
      void flushAutoBackupNow('heartbeat');
    }, 60_000);

    // Electron Windows desktop top-right X button close hook
    const desktopBridge = (
      window as unknown as {
        kiranaDesktop?: {
          isDesktop?: boolean;
          onBeforeClose?: (cb: () => void) => () => void;
          notifyBackupFlushed?: () => void;
        };
      }
    ).kiranaDesktop;

    let detachDesktopClose: (() => void) | undefined;
    if (desktopBridge?.isDesktop && desktopBridge.onBeforeClose) {
      detachDesktopClose = desktopBridge.onBeforeClose(() => {
        try {
          saveEmergencyBackupSync('electron-close');
        } catch {
          // non-fatal before-close guard
        }
        const safeTimeout = new Promise<void>((resolve) => {
          window.setTimeout(resolve, 3800);
        });
        void Promise.race([
          flushAutoBackupNow('electron-close').catch(() => {}),
          safeTimeout,
        ]).finally(() => {
          desktopBridge.notifyBackupFlushed?.();
        });
      });
    }

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(heartbeat);
      detachDesktopClose?.();
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Global F9 keyboard shortcut for Calculator & NPR <-> INR Batta modal
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F9') {
        e.preventDefault();
        setShowCalculatorModal((prev) => !prev);
      } else if (e.key === 'Escape') {
        setShowCalculatorModal(false);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Periodic two-way sync over Shop Wi-Fi when Direct Local Sync is unlocked
  useEffect(() => {
    const syncTimer = window.setInterval(() => {
      if (!isLocalSyncConnected()) return;
      void syncNowWithLocalServer().then((res) => {
        if (res.ok && res.billsRestored > 0) {
          void loadAllData();
        }
      });
    }, 30_000);
    return () => window.clearInterval(syncTimer);
  }, [loadAllData]);

  const refreshItems = useCallback(async () => {
    const loadedItems = await getAllItems();
    setItems(loadedItems);
    scheduleAutoBackup('items-changed');
    scheduleLocalServerSync('items-changed');
  }, []);

  const handleBillCreated = useCallback(async () => {
    const [loadedBills, loadedCustomers] = await Promise.all([
      getAllBills(),
      getAllCustomers(),
    ]);
    setBills(loadedBills);
    setCustomers(loadedCustomers);
    scheduleAutoBackup('bill-created');
    scheduleLocalServerSync('bill-created');
  }, []);

  const refreshCustomersData = useCallback(async () => {
    const [loadedCustomers, loadedPayments] = await Promise.all([
      getAllCustomers(),
      getAllCustomerPayments(),
    ]);
    setCustomers(loadedCustomers);
    setCustomerPayments(loadedPayments);
    scheduleAutoBackup('customers-changed');
    scheduleLocalServerSync('customers-changed');
  }, []);

  const handleStartBillForCustomer = useCallback((customerId: string) => {
    setPendingBillCustomerId(customerId);
    setCurrentPage('new-bill');
  }, []);

  const handleOpenReportFilter = useCallback((method: PaymentMethod | 'ALL') => {
    setReportPaymentFilter(method);
    setCurrentPage('daily-report');
  }, []);

  const handleSettingsSaved = useCallback((updated: ShopSettings) => {
    setSettings(updated);
    scheduleAutoBackup('settings-saved');
    scheduleLocalServerSync('settings-saved');
  }, []);

  const handleDataRestored = useCallback(async () => {
    await loadAllData();
    const freshSettings = await getShopSettings();
    setLanguage(freshSettings.defaultLanguage);
  }, [loadAllData, setLanguage]);

  const todaySummary = useMemo(
    () => computeDailySalesSummary(bills, toLocalDateKey()),
    [bills],
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-green-700 text-white font-extrabold flex items-center justify-center text-xl mb-3">
          MK
        </div>
        <div className="font-bold text-slate-900 text-lg">MY KIRANA BILL</div>
        <div className="text-sm text-slate-500 mt-1">
          {tr(language, 'Loading offline POS...', 'अफलाइन बिलिङ खुल्दैछ...')}
        </div>
      </div>
    );
  }

  if (loadError || !settings) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6 text-center space-y-3">
        <div className="text-red-700 font-bold text-lg">
          {tr(language, 'Storage Error', 'स्टोरेज त्रुटि')}
        </div>
        <p className="text-sm text-slate-600 max-w-md">{loadError}</p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void loadAllData();
          }}
          className="min-h-[44px] px-5 rounded-xl bg-green-700 text-white font-bold"
        >
          {tr(language, 'Retry', 'पुन: प्रयास गर्नुहोस्')}
        </button>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen bg-slate-50 text-slate-900 flex flex-col ${
        currentPage === 'new-bill' ? 'lg:h-screen lg:overflow-hidden' : ''
      }`}
    >
      <TopBar
        currentPage={currentPage}
        onNavigate={setCurrentPage}
        isOnline={isOnline}
        onOpenCalculator={() => setShowCalculatorModal(true)}
      />

      {autoSyncBanner && (
        <div
          role="status"
          className="no-print max-w-5xl lg:max-w-none w-full mx-auto px-3 sm:px-4 pt-3 shrink-0"
        >
          <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-green-900 text-sm font-semibold flex items-center justify-between gap-3">
            <span>{autoSyncBanner}</span>
            <button
              type="button"
              onClick={() => setAutoSyncBanner(null)}
              className="text-xs font-bold underline shrink-0"
            >
              {tr(language, 'OK', 'ठीक छ')}
            </button>
          </div>
        </div>
      )}

      <div
        className={`flex-1 ${
          currentPage === 'new-bill' ? 'lg:min-h-0 lg:flex lg:flex-col lg:overflow-hidden' : ''
        }`}
      >
        {currentPage === 'dashboard' && (
          <DashboardPage
            todaySummary={todaySummary}
            onNavigate={setCurrentPage}
            onOpenReportFilter={handleOpenReportFilter}
            onOpenCalculator={() => setShowCalculatorModal(true)}
          />
        )}

        {currentPage === 'new-bill' && (
          <NewBillPage
            items={items}
            settings={settings}
            customers={customers}
            bills={bills}
            customerPayments={customerPayments}
            initialCustomerId={pendingBillCustomerId}
            onInitialCustomerConsumed={() => setPendingBillCustomerId(null)}
            onCustomerAdded={refreshCustomersData}
            onItemsChanged={refreshItems}
            onBillCreated={handleBillCreated}
            onOpenCalculator={() => setShowCalculatorModal(true)}
          />
        )}

        {currentPage === 'customers' && (
          <CustomersPage
            customers={customers}
            bills={bills}
            customerPayments={customerPayments}
            settings={settings}
            onDataChanged={refreshCustomersData}
            onStartBillForCustomer={handleStartBillForCustomer}
          />
        )}

        {currentPage === 'items' && (
          <ItemsPage items={items} onItemsChanged={refreshItems} />
        )}

        {currentPage === 'bill-history' && (
          <BillHistoryPage bills={bills} settings={settings} />
        )}

        {currentPage === 'daily-report' && (
          <DailySalesReportPage
            bills={bills}
            settings={settings}
            initialPaymentFilter={reportPaymentFilter}
          />
        )}

        {currentPage === 'printer-settings' && (
          <PrinterSettingsPage
            settings={settings}
            onSettingsSaved={handleSettingsSaved}
            onNavigate={setCurrentPage}
          />
        )}

        {currentPage === 'shop-settings' && (
          <ShopSettingsPage
            settings={settings}
            onSettingsSaved={handleSettingsSaved}
            onDataRestored={handleDataRestored}
            onNavigate={setCurrentPage}
          />
        )}
      </div>

      {showCalculatorModal && (
        <CalculatorExchangeModal onClose={() => setShowCalculatorModal(false)} />
      )}
    </div>
  );
}

export default App;
