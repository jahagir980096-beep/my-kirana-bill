import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Bill, GroceryItem, ShopSettings } from './types';
import {
  getAllBills,
  getAllItems,
  getShopSettings,
  initDatabase,
} from './db/database';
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

export function App() {
  const { language, setLanguage } = useI18n();
  const [currentPage, setCurrentPage] = useState<AppPage>('dashboard');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const loadAllData = useCallback(async () => {
    try {
      await initDatabase();
      const [loadedItems, loadedBills, loadedSettings] = await Promise.all([
        getAllItems(),
        getAllBills(),
        getShopSettings(),
      ]);
      setItems(loadedItems);
      setBills(loadedBills);
      setSettings(loadedSettings);
      setLoadError(null);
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

  const refreshItems = useCallback(async () => {
    const loadedItems = await getAllItems();
    setItems(loadedItems);
  }, []);

  const handleBillCreated = useCallback(async () => {
    const loadedBills = await getAllBills();
    setBills(loadedBills);
  }, []);

  const handleSettingsSaved = useCallback((updated: ShopSettings) => {
    setSettings(updated);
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        currentPage={currentPage}
        onNavigate={setCurrentPage}
        isOnline={isOnline}
      />

      <div className="flex-1">
        {currentPage === 'dashboard' && (
          <DashboardPage
            todaySummary={todaySummary}
            onNavigate={setCurrentPage}
          />
        )}

        {currentPage === 'new-bill' && (
          <NewBillPage
            items={items}
            settings={settings}
            onBillCreated={handleBillCreated}
          />
        )}

        {currentPage === 'items' && (
          <ItemsPage items={items} onItemsChanged={refreshItems} />
        )}

        {currentPage === 'bill-history' && (
          <BillHistoryPage bills={bills} settings={settings} />
        )}

        {currentPage === 'daily-report' && (
          <DailySalesReportPage bills={bills} settings={settings} />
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
    </div>
  );
}

export default App;
