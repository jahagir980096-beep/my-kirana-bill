import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eye, EyeOff, X } from 'lucide-react';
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
  mergeHostSyncDataIfDesktop,
  refreshCachedBackupPayload,
  restoreEmergencyBackupIfNeeded,
  saveEmergencyBackupSync,
  scheduleAutoBackup,
} from './db/backupBundle';
import {
  checkLocalSyncServer,
  exchangeSyncPairingCode,
  isLocalSyncConnected,
  loginShopSyncAccount,
  scheduleLocalServerSync,
  setupShopSyncAccount,
  subscribeLocalSyncState,
  syncNowWithLocalServer,
  type LocalSyncServerInfo,
} from './db/localServerSync';
import { computeDailySalesSummary } from './utils/calculator';
import { toLocalDateKey } from './utils/formatters';
import {
  GITHUB_RELEASES_PAGE_URL,
  checkOnlineUpdate,
  getDesktopUpdateBridge,
  type OnlineUpdateCheckResult,
} from './utils/offlineUpdater';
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
  const [navState, setNavState] = useState<{ history: AppPage[]; index: number }>({
    history: ['dashboard'],
    index: 0,
  });
  const currentPage: AppPage = navState.history[navState.index] ?? 'dashboard';
  const canGoBack = navState.index > 0;
  const canGoForward = navState.index < navState.history.length - 1;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerPayments, setCustomerPayments] = useState<CustomerPayment[]>([]);
  const [pendingBillCustomerId, setPendingBillCustomerId] = useState<string | null>(null);
  const [editingBill, setEditingBill] = useState<Bill | null>(null);
  const [reportPaymentFilter, setReportPaymentFilter] = useState<PaymentMethod | 'ALL'>('ALL');
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [autoSyncBanner, setAutoSyncBanner] = useState<string | null>(null);
  const [showCalculatorModal, setShowCalculatorModal] = useState(false);
  const [remoteSyncInfo, setRemoteSyncInfo] = useState<LocalSyncServerInfo | null>(null);
  const [syncConnected, setSyncConnected] = useState<boolean>(() => isLocalSyncConnected());
  const [syncBannerUsername, setSyncBannerUsername] = useState('');
  const [syncBannerPin, setSyncBannerPin] = useState('');
  const [showSyncBannerPass, setShowSyncBannerPass] = useState(false);
  const [syncBannerBusy, setSyncBannerBusy] = useState(false);
  const [syncBannerError, setSyncBannerError] = useState<string | null>(null);
  const [syncBannerHidden, setSyncBannerHidden] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kirana_sync_login_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });
  const [closingBackupNotice, setClosingBackupNotice] = useState(false);
  const [pairingFromUrl, setPairingFromUrl] = useState(false);
  const autoPairHandledRef = useRef(false);
  const [availableUpdate, setAvailableUpdate] = useState<OnlineUpdateCheckResult | null>(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(null);
  const [applyingStartupUpdate, setApplyingStartupUpdate] = useState(false);
  const [startupUpdateError, setStartupUpdateError] = useState<string | null>(null);

  const dismissSyncLoginModal = useCallback(() => {
    setSyncBannerHidden(true);
    try {
      window.localStorage.setItem('kirana_sync_login_dismissed_v1', '1');
    } catch {
      // ignore storage errors
    }
  }, []);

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

      if (autoRes?.restored && autoRes.billsRestored > 0) {
        setAutoSyncBanner(
          tr(
            loadedSettings.defaultLanguage,
            `Auto-restored from "${autoRes.folderName}": ${autoRes.billsRestored} new bills restored.`,
            `"${autoRes.folderName}" बाट अटो-रिस्टोर भयो: ${autoRes.billsRestored} नयाँ बिल सुरक्षित भए।`,
          ),
        );
      } else if (emergencyRes?.restored && emergencyRes.billsRestored > 0) {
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

  // Quietly check GitHub Releases for a newer version on app startup (and when back online).
  // Never blocks or shows errors while offline. Manual check stays available in Shop Settings.
  useEffect(() => {
    if (!isOnline) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void checkOnlineUpdate()
        .then((res) => {
          if (cancelled) return;
          if (res.ok && res.updateAvailable && res.latestVersion) {
            setAvailableUpdate(res);
            setStartupUpdateError(null);
          } else if (res.ok && !res.updateAvailable) {
            setAvailableUpdate(null);
          }
        })
        .catch(() => {
          // Silent failure when offline / network unreachable
        });
    }, 1500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOnline]);

  const handleApplyStartupUpdate = useCallback(async () => {
    const updater = getDesktopUpdateBridge();
    if (!updater?.downloadAndApplyOnlineUpdate || !availableUpdate?.zipAssetUrl) return;
    setApplyingStartupUpdate(true);
    setStartupUpdateError(null);
    try {
      await flushAutoBackupNow('before-online-update');
      const res = await updater.downloadAndApplyOnlineUpdate({
        zipAssetUrl: availableUpdate.zipAssetUrl,
        sha256AssetUrl: availableUpdate.sha256AssetUrl,
      });
      if (!res.ok) {
        setStartupUpdateError(
          res.error ||
            tr(
              language,
              'Online update failed. Please try from Shop Settings.',
              'अनलाइन अपडेट सफल भएन। कृपया पसल सेटिङबाट प्रयास गर्नुहोस्।',
            ),
        );
      }
    } catch (err) {
      setStartupUpdateError(
        err instanceof Error
          ? err.message
          : tr(
              language,
              'Online update failed.',
              'अनलाइन अपडेट सफल भएन।',
            ),
      );
    } finally {
      setApplyingStartupUpdate(false);
    }
  }, [availableUpdate, language]);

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
        setClosingBackupNotice(true);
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

  // Global keyboard shortcuts: F9 Calculator, Escape close, Alt+← / Alt+→ Back & Forward
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F9') {
        e.preventDefault();
        setShowCalculatorModal((prev) => !prev);
      } else if (e.key === 'Escape') {
        setShowCalculatorModal(false);
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        setNavState((prev) => {
          if (prev.index <= 0) return prev;
          const target = prev.history[prev.index - 1];
          if (target !== 'new-bill') setEditingBill(null);
          return { ...prev, index: prev.index - 1 };
        });
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowRight') {
        e.preventDefault();
        setNavState((prev) => {
          if (prev.index >= prev.history.length - 1) return prev;
          const target = prev.history[prev.index + 1];
          if (target !== 'new-bill') setEditingBill(null);
          return { ...prev, index: prev.index + 1 };
        });
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Detect Shop PC Local Sync Server on startup (for second browsers & mobile over Wi-Fi)
  useEffect(() => {
    let cancelled = false;
    const isElectronDesktop = Boolean(
      (window as unknown as { kiranaDesktop?: { isDesktop?: boolean } }).kiranaDesktop?.isDesktop,
    );

    const refreshSyncBannerState = () => {
      setSyncConnected(isLocalSyncConnected());
      if (!isElectronDesktop) {
        void checkLocalSyncServer().then((info) => {
          if (!cancelled) {
            setRemoteSyncInfo(info);
          }
        });
      }
    };

    refreshSyncBannerState();
    const unsub = subscribeLocalSyncState(() => {
      if (!cancelled) {
        setSyncConnected(isLocalSyncConnected());
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  // Auto-pair immediately when opened via Web Browser Link or Mobile QR: http://<PC-IP>:3000/?kirana_pair=<code>
  useEffect(() => {
    if (autoPairHandledRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('kirana_pair')?.trim();
    if (!code) return;

    autoPairHandledRef.current = true;
    params.delete('kirana_pair');
    const cleanQuery = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    setPairingFromUrl(true);
    void exchangeSyncPairingCode(code, window.location.origin)
      .then(async (res) => {
        if (res.ok) {
          await loadAllData();
          setSyncConnected(true);
          setAutoSyncBanner(
            tr(
              language,
              `Connected automatically via QR / Web Link! Loaded ${res.stats?.billsCount ?? 0} Bills & ${res.stats?.itemsCount ?? 0} Items.`,
              `QR / वेब लिंकबाट सिधै जोडियो! ${res.stats?.billsCount ?? 0} बिल र ${res.stats?.itemsCount ?? 0} सामान लोड भयो।`,
            ),
          );
        } else {
          setSyncBannerError(
            res.error ||
              tr(
                language,
                'Pairing link expired or invalid. Generate a fresh QR / Web Link on the Shop PC.',
                'यो लिंकको म्याद सकियो वा अमान्य छ। पसल PC बाट नयाँ QR / वेब लिंक बनाउनुहोस्।',
              ),
          );
        }
      })
      .finally(() => {
        setPairingFromUrl(false);
      });
  }, [language, loadAllData]);

  // Periodic two-way sync over Shop Wi-Fi (and local host IPC in Electron Desktop)
  useEffect(() => {
    const isElectronDesktop = Boolean(
      (window as unknown as { kiranaDesktop?: { isDesktop?: boolean } }).kiranaDesktop?.isDesktop,
    );
    const syncTimer = window.setInterval(() => {
      if (isElectronDesktop) {
        void mergeHostSyncDataIfDesktop().then((res) => {
          if (res.restored) {
            void loadAllData();
          }
        });
      }
      if (!isLocalSyncConnected()) return;
      void syncNowWithLocalServer().then((res) => {
        if (res.ok && res.hasChanges) {
          void loadAllData();
        }
      });
    }, 15_000);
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

  const handleBillUpdated = useCallback(async () => {
    const [loadedBills, loadedCustomers] = await Promise.all([
      getAllBills(),
      getAllCustomers(),
    ]);
    setBills(loadedBills);
    setCustomers(loadedCustomers);
    scheduleAutoBackup('bill-updated');
    scheduleLocalServerSync('bill-updated');
  }, []);

  const pushPage = useCallback((page: AppPage) => {
    setNavState((prev) => {
      const active = prev.history[prev.index];
      if (active === page) return prev;
      const nextHistory = [...prev.history.slice(0, prev.index + 1), page];
      const trimmed =
        nextHistory.length > 50 ? nextHistory.slice(nextHistory.length - 50) : nextHistory;
      return { history: trimmed, index: trimmed.length - 1 };
    });
  }, []);

  const handleGoBack = useCallback(() => {
    setNavState((prev) => {
      if (prev.index <= 0) return prev;
      const target = prev.history[prev.index - 1];
      if (target !== 'new-bill') {
        setEditingBill(null);
      }
      return { ...prev, index: prev.index - 1 };
    });
  }, []);

  const handleGoForward = useCallback(() => {
    setNavState((prev) => {
      if (prev.index >= prev.history.length - 1) return prev;
      const target = prev.history[prev.index + 1];
      if (target !== 'new-bill') {
        setEditingBill(null);
      }
      return { ...prev, index: prev.index + 1 };
    });
  }, []);

  const handleEditBill = useCallback((bill: Bill) => {
    setEditingBill(bill);
    pushPage('new-bill');
  }, [pushPage]);

  const handleNavigate = useCallback((page: AppPage) => {
    if (page !== 'new-bill') {
      setEditingBill(null);
    }
    pushPage(page);
  }, [pushPage]);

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
    setEditingBill(null);
    setPendingBillCustomerId(customerId);
    pushPage('new-bill');
  }, [pushPage]);

  const handleOpenReportFilter = useCallback((method: PaymentMethod | 'ALL') => {
    setReportPaymentFilter(method);
    pushPage('daily-report');
  }, [pushPage]);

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
        <img
          src="./icon-192.png"
          alt="MY KIRANA BILL"
          className="w-16 h-16 rounded-full object-cover bg-white shadow-sm ring-1 ring-green-200 mb-3"
        />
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
        onNavigate={handleNavigate}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onBack={handleGoBack}
        onForward={handleGoForward}
        isOnline={isOnline}
        onOpenCalculator={() => setShowCalculatorModal(true)}
      />

      {closingBackupNotice && (
        <div
          role="status"
          data-testid="closing-backup-overlay"
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border-2 border-green-600 shadow-xl px-6 py-5 max-w-sm w-full text-center space-y-2">
            <div className="text-base font-extrabold text-slate-900">
              {tr(
                language,
                'Saving Full Backup Before Closing...',
                'बन्द हुनुअघि पूरा ब्याकअप सुरक्षित हुँदैछ...',
              )}
            </div>
            <div className="text-xs font-medium text-slate-600">
              {tr(
                language,
                'Saving JSON + ZIP backup safely to your PC...',
                'तपाईंको PC मा JSON + ZIP ब्याकअप सेव भइरहेको छ...',
              )}
            </div>
          </div>
        </div>
      )}

      {availableUpdate?.updateAvailable &&
        availableUpdate.latestVersion &&
        dismissedUpdateVersion !== availableUpdate.latestVersion && (() => {
          const desktopUpdater = getDesktopUpdateBridge();
          const canOneClickInstall = Boolean(
            desktopUpdater?.downloadAndApplyOnlineUpdate && availableUpdate.zipAssetUrl,
          );
          const releaseUrl = availableUpdate.htmlUrl || GITHUB_RELEASES_PAGE_URL;
          return (
            <div
              role="status"
              data-testid="startup-update-banner"
              className="no-print max-w-5xl lg:max-w-none w-full mx-auto px-3 sm:px-4 pt-3 shrink-0"
            >
              <div className="p-3 rounded-xl bg-emerald-50 border-2 border-emerald-400 text-emerald-950 text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <Download className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    {tr(
                      language,
                      `New Update Available: v${availableUpdate.currentVersion} → v${availableUpdate.latestVersion}`,
                      `नयाँ अपडेट उपलब्ध छ: v${availableUpdate.currentVersion} → v${availableUpdate.latestVersion}`,
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canOneClickInstall ? (
                    <button
                      type="button"
                      onClick={() => void handleApplyStartupUpdate()}
                      disabled={applyingStartupUpdate}
                      data-testid="startup-update-apply-btn"
                      className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {applyingStartupUpdate
                        ? tr(language, 'Updating...', 'अपडेट हुँदैछ...')
                        : tr(language, 'Update Now', 'अहिले अपडेट गर्नुहोस्')}
                    </button>
                  ) : (
                    <a
                      href={releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        if (desktopUpdater?.openExternalUrl) {
                          e.preventDefault();
                          void desktopUpdater.openExternalUrl(releaseUrl);
                        }
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {tr(language, 'Download Update', 'अपडेट डाउनलोड')}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleNavigate('shop-settings')}
                    className="min-h-[34px] px-2.5 rounded-lg border border-emerald-600 bg-white hover:bg-emerald-100 text-emerald-900 font-bold text-xs"
                  >
                    {tr(language, 'Details', 'विवरण')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedUpdateVersion(availableUpdate.latestVersion || null)}
                    aria-label={tr(language, 'Dismiss update notice', 'अपडेट सूचना बन्द गर्नुहोस्')}
                    className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-emerald-200/70 inline-flex items-center justify-center text-emerald-900"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {startupUpdateError && (
                  <div className="w-full text-xs font-bold text-red-700 pt-1">
                    {startupUpdateError}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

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

      {!syncConnected &&
        !pairingFromUrl &&
        !syncBannerHidden &&
        remoteSyncInfo?.available &&
        !(remoteSyncInfo.envPinActive && !remoteSyncInfo.usernameRequired) &&
        (remoteSyncInfo.dbExists ||
          remoteSyncInfo.stats.billsCount > 0 ||
          remoteSyncInfo.stats.itemsCount > 0) && (
          <div
            data-testid="shop-pc-connect-banner"
            role="dialog"
            aria-modal="true"
            aria-label={tr(language, 'Shop Login', 'पसल लगइन')}
            className="no-print fixed inset-0 z-40 bg-slate-900/55 flex items-center justify-center p-4"
          >
            <div className="relative w-full max-w-md rounded-2xl bg-white border-2 border-green-700 shadow-2xl p-5 sm:p-6 space-y-4">
              <button
                type="button"
                onClick={dismissSyncLoginModal}
                aria-label={tr(language, 'Close', 'बन्द गर्नुहोस्')}
                className="absolute top-3 right-3 w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="space-y-1 text-center pr-6 pl-6">
                <img
                  src="./icon-192.png"
                  alt="MY KIRANA BILL"
                  className="w-14 h-14 mx-auto mb-2 rounded-full object-cover bg-white shadow-sm ring-1 ring-green-200"
                />
                <div className="text-lg font-extrabold text-slate-900">
                  {tr(language, 'MY KIRANA BILL — Shop Login', 'MY KIRANA BILL — पसल लगइन')}
                </div>
                <p className="text-xs sm:text-sm text-slate-600 font-medium">
                  {remoteSyncInfo.pinConfigured
                    ? remoteSyncInfo.usernameRequired
                      ? tr(
                          language,
                          `Enter Username & Password to automatically load all shop data (${remoteSyncInfo.stats.billsCount} Bills · ${remoteSyncInfo.stats.itemsCount} Items).`,
                          `युजरनेम र पासवर्ड हाल्नुहोस्—पसलका सबै डाटा (${remoteSyncInfo.stats.billsCount} बिल · ${remoteSyncInfo.stats.itemsCount} सामान) अटोमेटिक आउनेछ।`,
                        )
                      : tr(
                          language,
                          `Enter your Password / PIN to load all shop data (${remoteSyncInfo.stats.billsCount} Bills · ${remoteSyncInfo.stats.itemsCount} Items).`,
                          `पासवर्ड / PIN हाल्नुहोस्—पसलका सबै डाटा (${remoteSyncInfo.stats.billsCount} बिल · ${remoteSyncInfo.stats.itemsCount} सामान) अटोमेटिक आउनेछ।`,
                        )
                    : tr(
                        language,
                        'Create a one-time Username & Password to protect and auto-sync your shop data.',
                        'एक पटक युजरनेम र पासवर्ड बनाउनुहोस् ताकि मोबाइल/अर्को ब्राउजरबाट सीधै डाटा लोड होस्।',
                      )}
                </p>
                {remoteSyncInfo.envPinActive && !remoteSyncInfo.usernameRequired && (
                  <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    {tr(
                      language,
                      'This server is locked by the SHOP_SYNC_PIN environment variable (not created in the app).',
                      'यो सर्भर SHOP_SYNC_PIN वातावरण सेटिङबाट लक गरिएको छ (एपभित्र बनाइएको होइन)।',
                    )}
                  </p>
                )}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSyncBannerError(null);
                  const cleanUser = syncBannerUsername.trim();
                  const cleanPass = syncBannerPin.trim();
                  const needUsername =
                    !remoteSyncInfo.pinConfigured || Boolean(remoteSyncInfo.usernameRequired);
                  if (needUsername && cleanUser.length < 2) {
                    setSyncBannerError(
                      tr(
                        language,
                        'Enter a valid Username (at least 2 characters).',
                        'कम्तीमा २ अक्षरको युजरनेम हाल्नुहोस्।',
                      ),
                    );
                    return;
                  }
                  if (cleanPass.length < 4) {
                    setSyncBannerError(
                      tr(
                        language,
                        'Enter at least 4 characters for Password.',
                        'कम्तीमा ४ अक्षर/अङ्कको पासवर्ड हाल्नुहोस्।',
                      ),
                    );
                    return;
                  }
                  setSyncBannerBusy(true);
                  try {
                    const res = remoteSyncInfo.pinConfigured
                      ? await loginShopSyncAccount(needUsername ? cleanUser : '', cleanPass)
                      : await setupShopSyncAccount(cleanUser, cleanPass);
                    if (!res.ok) {
                      setSyncBannerError(
                        res.error ||
                          tr(
                            language,
                            'Incorrect username or password.',
                            'युजरनेम वा पासवर्ड गलत छ।',
                          ),
                      );
                    } else {
                      setSyncBannerUsername('');
                      setSyncBannerPin('');
                      await loadAllData();
                      setAutoSyncBanner(
                        tr(
                          language,
                          `Connected! All shop data loaded (${res.stats?.billsCount ?? remoteSyncInfo.stats.billsCount} Bills · ${res.stats?.itemsCount ?? remoteSyncInfo.stats.itemsCount} Items).`,
                          `जोडियो! पसलका सबै डाटा लोड भयो (${res.stats?.billsCount ?? remoteSyncInfo.stats.billsCount} बिल · ${res.stats?.itemsCount ?? remoteSyncInfo.stats.itemsCount} सामान)।`,
                        ),
                      );
                    }
                  } finally {
                    setSyncBannerBusy(false);
                  }
                }}
                className="space-y-3"
              >
                {(!remoteSyncInfo.pinConfigured || remoteSyncInfo.usernameRequired) && (
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-slate-700">
                      {tr(language, 'Username', 'युजरनेम')}
                    </label>
                    <input
                      type="text"
                      value={syncBannerUsername}
                      onChange={(e) => setSyncBannerUsername(e.target.value)}
                      placeholder={tr(language, 'e.g. jahagir', 'जस्तै jahagir')}
                      minLength={2}
                      maxLength={40}
                      required
                      autoComplete="username"
                      className="w-full min-h-[44px] px-3 rounded-xl border-2 border-slate-200 bg-white focus:border-green-700 focus:outline-none text-sm font-semibold"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">
                    {remoteSyncInfo.pinConfigured && !remoteSyncInfo.usernameRequired
                      ? tr(language, 'Password / Old PIN', 'पासवर्ड / पुरानो PIN')
                      : tr(language, 'Password', 'पासवर्ड')}
                  </label>
                  <div className="relative">
                    <input
                      type={showSyncBannerPass ? 'text' : 'password'}
                      value={syncBannerPin}
                      onChange={(e) => setSyncBannerPin(e.target.value)}
                      placeholder={
                        remoteSyncInfo.pinConfigured
                          ? tr(language, 'Enter Password', 'पासवर्ड हाल्नुहोस्')
                          : tr(language, 'Set New Password (4+ chars)', 'नयाँ पासवर्ड (४+ अक्षर)')
                      }
                      minLength={4}
                      maxLength={64}
                      required
                      autoComplete={remoteSyncInfo.pinConfigured ? 'current-password' : 'new-password'}
                      className="w-full min-h-[44px] pl-3 pr-11 rounded-xl border-2 border-slate-200 bg-white focus:border-green-700 focus:outline-none text-sm font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSyncBannerPass((prev) => !prev)}
                      aria-label={showSyncBannerPass ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800"
                    >
                      {showSyncBannerPass ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {syncBannerError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                    {syncBannerError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={syncBannerBusy}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold text-sm"
                >
                  {syncBannerBusy
                    ? tr(language, 'Loading All Shop Data...', 'सबै डाटा लोड हुँदैछ...')
                    : remoteSyncInfo.pinConfigured
                      ? tr(language, 'Login & Load All Data', 'लगइन गरी सबै डाटा लोड गर्नुहोस्')
                      : tr(language, 'Create Login & Load Data', 'लगइन बनाई डाटा लोड गर्नुहोस्')}
                </button>
              </form>

              <button
                type="button"
                onClick={dismissSyncLoginModal}
                className="w-full py-1.5 text-xs font-bold text-slate-500 hover:text-slate-700"
              >
                {tr(language, 'Continue Offline Without Connecting', 'अहिले अफलाइन प्रयोग गर्नुहोस्')}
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
            onNavigate={handleNavigate}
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
            editingBill={editingBill}
            onCancelEdit={() => {
              setEditingBill(null);
              handleNavigate('bill-history');
            }}
            onBillUpdated={handleBillUpdated}
            onEditBill={handleEditBill}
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
          <BillHistoryPage
            bills={bills}
            settings={settings}
            onEditBill={handleEditBill}
          />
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
            onNavigate={handleNavigate}
          />
        )}

        {currentPage === 'shop-settings' && (
          <ShopSettingsPage
            settings={settings}
            onSettingsSaved={handleSettingsSaved}
            onDataRestored={handleDataRestored}
            onNavigate={handleNavigate}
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
