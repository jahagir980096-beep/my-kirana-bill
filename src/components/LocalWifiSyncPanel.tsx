import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  HardDrive,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  checkLocalSyncServer,
  connectAndVerifySyncServer,
  getLastLocalSyncAt,
  getSavedSyncServerUrl,
  isLocalSyncConnected,
  loginShopSyncAccount,
  logoutLocalSync,
  setupShopSyncAccount,
  subscribeLocalSyncState,
  syncNowWithLocalServer,
  upgradeShopSyncCredentials,
  type LocalSyncServerInfo,
} from '../db/localServerSync';
import { useI18n } from '../i18n/I18nContext';
import { tr } from './uiHelpers';

interface LocalWifiSyncPanelProps {
  onDataSynced: () => void | Promise<void>;
}

export function LocalWifiSyncPanel({ onDataSynced }: LocalWifiSyncPanelProps) {
  const { language } = useI18n();
  const [serverUrlInput, setServerUrlInput] = useState<string>(() => getSavedSyncServerUrl());
  const [serverInfo, setServerInfo] = useState<LocalSyncServerInfo | null>(null);
  const [checking, setChecking] = useState(true);
  const [connected, setConnected] = useState<boolean>(() => isLocalSyncConnected());
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => getLastLocalSyncAt());

  const [usernameInput, setUsernameInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [upgradeUser, setUpgradeUser] = useState('');
  const [upgradePass, setUpgradePass] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const refreshServerInfo = useCallback(async (customUrl?: string) => {
    setChecking(true);
    try {
      const info = await checkLocalSyncServer(customUrl);
      setServerInfo(info);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshServerInfo();
    const unsub = subscribeLocalSyncState(() => {
      setConnected(isLocalSyncConnected());
      setLastSyncedAt(getLastLocalSyncAt());
    });
    return unsub;
  }, [refreshServerInfo]);

  const handleSaveServerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setChecking(true);
    try {
      const result = await connectAndVerifySyncServer(serverUrlInput);
      setServerUrlInput(result.savedUrl);
      setServerInfo(result.info);
      if (result.ok) {
        setStatusMsg({
          type: 'success',
          text: result.savedUrl
            ? tr(
                language,
                `Connected to Shop PC at ${result.savedUrl}`,
                `पसल PC सँग जोडियो: ${result.savedUrl}`,
              )
            : tr(
                language,
                'Connected to this PC shop server directly.',
                'यही PC को पसल सर्भरसँग सीधा जोडियो।',
              ),
        });
      } else {
        setStatusMsg({
          type: 'error',
          text: result.savedUrl
            ? tr(
                language,
                `Could not reach ${result.savedUrl}. If you are on the Shop PC itself, click "Use This PC". On mobile, check the Shop PC URL with :3000 (e.g. http://192.168.x.x:3000).`,
                `${result.savedUrl} मा सर्भर भेटिएन। यदि यही पसल PC चलाउँदै हुनुहुन्छ भने "यही PC प्रयोग" थिच्नुहोस्। मोबाइलबाट :3000 सहितको ठेगाना हाल्नुहोस्।`,
              )
            : tr(
                language,
                'Local Shop Server not detected on this browser. Install & open MY KIRANA BILL on the Shop PC or start the shop server.',
                'यस ब्राउजरमा लोकल पसल सर्भर भेटिएन। पसल PC मा MY KIRANA BILL एप खोल्नुहोस्।',
              ),
        });
      }
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Invalid URL.',
      });
    } finally {
      setChecking(false);
    }
  };

  const handleUseThisPc = async () => {
    setStatusMsg(null);
    setChecking(true);
    try {
      const result = await connectAndVerifySyncServer('');
      setServerUrlInput('');
      setServerInfo(result.info);
      if (result.ok) {
        setStatusMsg({
          type: 'success',
          text: tr(
            language,
            'Switched back to this PC shop server.',
            'यही PC को पसल सर्भरमा फर्कियो।',
          ),
        });
      }
    } finally {
      setChecking(false);
    }
  };

  const handleSetupPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const cleanUser = usernameInput.trim();
    const trimmed = pinInput.trim();
    if (cleanUser.length < 2 || cleanUser.length > 40) {
      setStatusMsg({
        type: 'error',
        text: tr(
          language,
          'Please enter a Username (2 to 40 characters).',
          'कृपया २ देखि ४० अक्षरको युजरनेम (Username) राख्नुहोस्।',
        ),
      });
      return;
    }
    if (trimmed.length < 4 || trimmed.length > 64) {
      setStatusMsg({
        type: 'error',
        text: tr(
          language,
          'Please choose a Password (4 to 64 digits/letters).',
          'कृपया ४ देखि ६४ अक्षर/अङ्कको पासवर्ड राख्नुहोस्।',
        ),
      });
      return;
    }
    if (trimmed !== confirmPinInput.trim()) {
      setStatusMsg({
        type: 'error',
        text: tr(language, 'Both Password fields must match.', 'दुवै पासवर्ड मिल्नुपर्छ।'),
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await setupShopSyncAccount(cleanUser, trimmed);
      if (!res.ok) {
        setStatusMsg({
          type: 'error',
          text: res.error || tr(language, 'Could not set Username & Password.', 'युजरनेम र पासवर्ड सेट हुन सकेन।'),
        });
      } else {
        setUsernameInput('');
        setPinInput('');
        setConfirmPinInput('');
        await onDataSynced();
        await refreshServerInfo();
        setStatusMsg({
          type: 'success',
          text: tr(
            language,
            'Username & Password set and all shop data synced! Use the same login on mobile or another browser.',
            'युजरनेम र पासवर्ड सेट भयो र पूरा पसल डाटा सिङ्क भयो! मोबाइल वा अर्को ब्राउजरमा यही लगइन प्रयोग गर्नुहोस्।',
          ),
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setSubmitting(true);
    try {
      const res = await loginShopSyncAccount(usernameInput, pinInput);
      if (!res.ok) {
        setStatusMsg({
          type: 'error',
          text:
            res.error ||
            tr(language, 'Incorrect username or password.', 'युजरनेम वा पासवर्ड गलत छ।'),
        });
      } else {
        setUsernameInput('');
        setPinInput('');
        await onDataSynced();
        await refreshServerInfo();
        setStatusMsg({
          type: 'success',
          text: tr(
            language,
            `Connected & synced! (${res.billsRestored} new bills received, ${res.billsPreserved} existing kept safe)`,
            `जोडियो र पूरा डाटा सिङ्क भयो! (${res.billsRestored} नयाँ बिल आयो, ${res.billsPreserved} पुराना बिल सुरक्षित)`,
          ),
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpgradeCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setSubmitting(true);
    try {
      const res = await upgradeShopSyncCredentials(upgradeUser, upgradePass);
      if (!res.ok) {
        setStatusMsg({
          type: 'error',
          text: res.error || tr(language, 'Could not update credentials.', 'लगइन अपडेट हुन सकेन।'),
        });
      } else {
        setUpgradeUser('');
        setUpgradePass('');
        await refreshServerInfo();
        setStatusMsg({
          type: 'success',
          text: tr(
            language,
            'Updated to Username & Password login! Your bills remain completely safe.',
            'अब युजरनेम र पासवर्ड लगइन सक्रिय भयो! तपाईंको सबै बिल सुरक्षित छन्।',
          ),
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncNow = async () => {
    setStatusMsg(null);
    setSubmitting(true);
    try {
      const res = await syncNowWithLocalServer();
      if (!res.ok) {
        setStatusMsg({
          type: 'error',
          text: res.error || tr(language, 'Sync failed.', 'सिङ्क असफल भयो।'),
        });
      } else {
        await onDataSynced();
        await refreshServerInfo();
        setStatusMsg({
          type: 'success',
          text: tr(
            language,
            `Direct local disk & Wi-Fi sync complete! (${res.stats?.billsCount ?? 0} bills, ${res.stats?.itemsCount ?? 0} items saved on disk)`,
            `लोकल डिस्क र Wi-Fi सिङ्क पूरा भयो! (${res.stats?.billsCount ?? 0} बिल, ${res.stats?.itemsCount ?? 0} सामान डिस्कमा सुरक्षित)`,
          ),
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      window.setTimeout(() => setCopiedUrl(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDisconnect = () => {
    logoutLocalSync();
    setStatusMsg({
      type: 'success',
      text: tr(
        language,
        'Disconnected sync session on this screen. Your hard-disk data remains safe.',
        'यस स्क्रिनबाट सिङ्क बन्द गरियो। तपाईंको हार्ड डिस्कको डाटा सुरक्षित नै छ।',
      ),
    });
  };

  return (
    <section
      data-testid="local-wifi-sync-panel"
      className="bg-white rounded-2xl border-2 border-blue-200 p-4 sm:p-5 space-y-4 shadow-2xs"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center shrink-0">
            <HardDrive className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-bold text-slate-900 text-base">
              {tr(
                language,
                'Direct Local Disk & Shop Wi-Fi Sync (No Cloud / No Firebase)',
                'सीधा लोकल डिस्क र पसल Wi-Fi सिङ्क (क्लाउड / Firebase बिना)',
              )}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {tr(
                language,
                'Saves all bills, items, and udharo directly to your computer hard disk (shop-data/) and syncs directly between PC & mobile over your shop Wi-Fi.',
                'सबै बिल, सामान र उधारो सीधा कम्प्युटरको हार्ड डिस्क (shop-data/) मा सुरक्षित हुन्छ र पसलको Wi-Fi बाट कम्प्युटर र मोबाइलबीच सीधा सिङ्क हुन्छ।',
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void refreshServerInfo()}
          disabled={checking}
          className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
          {tr(language, 'Check', 'जाँच')}
        </button>
      </div>

      {/* Status bar */}
      {(() => {
        const desktopBridge = (
          window as unknown as {
            kiranaDesktop?: {
              isDesktop?: boolean;
              openBackupFolder?: () => Promise<{ ok: boolean }>;
            };
          }
        ).kiranaDesktop;
        const isDesktopOffline = Boolean(desktopBridge?.isDesktop) && !serverInfo?.available;
        return (
          <div
            className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
              (connected && serverInfo?.available) || isDesktopOffline
                ? 'bg-green-50 border-green-300 text-green-900'
                : serverInfo?.available
                  ? 'bg-blue-50 border-blue-200 text-blue-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="inline-flex items-center gap-2">
              {serverInfo?.available || isDesktopOffline ? (
                <Wifi className="w-4 h-4 text-green-700 shrink-0" />
              ) : (
                <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
              )}
              <span>
                {checking
                  ? tr(language, 'Checking local shop server...', 'लोकल पसल सर्भर जाँच हुँदैछ...')
                  : connected && serverInfo?.available
                    ? tr(
                        language,
                        'Connected: Auto-Saving Directly to Local Disk + Shop Wi-Fi',
                        'जोडिएको छ: सीधा लोकल डिस्क + पसल Wi-Fi मा अटो-सेभ भइरहेको छ',
                      )
                    : serverInfo?.available
                      ? serverInfo.pinConfigured
                        ? tr(
                            language,
                            serverInfo.usernameRequired
                              ? 'Local Disk Server Ready — Sign in with Username & Password'
                              : 'Local Disk Server Ready — Enter Password / PIN to Connect',
                            serverInfo.usernameRequired
                              ? 'लोकल डिस्क सर्भर तयार छ — युजरनेम र पासवर्ड हालेर जोड्नुहोस्'
                              : 'लोकल डिस्क सर्भर तयार छ — पासवर्ड / PIN हालेर जोड्नुहोस्',
                          )
                        : tr(
                            language,
                            'Local Disk Server Ready — Set Your Username & Password Below',
                            'लोकल डिस्क सर्भर तयार छ — तल युजरनेम र पासवर्ड सेट गर्नुहोस्',
                          )
                      : isDesktopOffline
                        ? tr(
                            language,
                            'Windows PC Hard-Disk Auto-Backup Active (Offline Mode — No Internet Needed)',
                            'Windows PC हार्ड-डिस्क अटो-ब्याकअप सक्रिय छ (अफलाइन मोड — इन्टरनेट बिना सुरक्षित)',
                          )
                        : tr(
                            language,
                            'Local Server Not Reached (Enter Shop PC Wi-Fi URL below if connecting from mobile)',
                            'लोकल सर्भर भेटिएन (मोबाइलबाट जोड्दै हुनुहुन्छ भने तल पसल PC को Wi-Fi ठेगाना हाल्नुहोस्)',
                          )}
              </span>
            </div>

            {isDesktopOffline && desktopBridge?.openBackupFolder && (
              <button
                type="button"
                onClick={() => void desktopBridge.openBackupFolder?.()}
                className="px-2.5 py-1 rounded-lg bg-green-700 hover:bg-green-800 text-white text-[11px] font-bold"
              >
                {tr(language, 'Open Backup Folder', 'ब्याकअप फोल्डर खोल्नुहोस्')}
              </button>
            )}

            {serverInfo?.available && (
              <span className="text-[11px] font-semibold opacity-90">
                {tr(language, 'On Disk:', 'डिस्कमा:')}{' '}
                {serverInfo.stats.billsCount} {tr(language, 'Bills', 'बिल')} ·{' '}
                {serverInfo.stats.itemsCount} {tr(language, 'Items', 'सामान')} ·{' '}
                {serverInfo.stats.customersCount} {tr(language, 'Customers', 'ग्राहक')}
              </span>
            )}
          </div>
        );
      })()}

      {statusMsg && (
        <div
          role="status"
          className={`p-3 rounded-xl text-sm font-semibold border ${
            statusMsg.type === 'success'
              ? 'bg-green-50 text-green-900 border-green-200'
              : 'bg-red-50 text-red-900 border-red-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Shop Wi-Fi Direct URLs for mobile / second PC */}
      {serverInfo?.available && serverInfo.lanUrls.length > 0 && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div className="text-xs font-bold text-slate-700">
            {tr(
              language,
              'Open this link on your Phone or 2nd PC (on the same Shop Wi-Fi):',
              'पसलकै Wi-Fi मा रहेको मोबाइल वा दोस्रो कम्प्युटरमा यो लिंक खोल्नुहोस्:',
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {serverInfo.lanUrls.map((url) => (
              <div
                key={url}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-mono text-xs font-bold text-slate-900"
              >
                <span>{url}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyUrl(url)}
                  className="text-blue-700 hover:text-blue-900 inline-flex items-center gap-1"
                  title="Copy URL"
                >
                  {copiedUrl === url ? (
                    <Check className="w-3.5 h-3.5 text-green-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* First-run Username & Password setup OR Login OR Connected Controls */}
      {serverInfo?.available && !connected && !serverInfo.pinConfigured && (
        <form
          onSubmit={handleSetupPin}
          data-testid="setup-sync-pin-form"
          className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-blue-950">
            <Lock className="w-4 h-4 text-blue-700" />
            <span>
              {tr(
                language,
                'Step 1: Create Shop Sync Username & Password (One-Time)',
                'चरण १: पसल सिङ्क युजरनेम र पासवर्ड बनाउनुहोस् (एक पटक मात्र)',
              )}
            </span>
          </div>
          <p className="text-xs text-blue-900">
            {tr(
              language,
              'Whenever you open this link on mobile or another browser, enter this Username & Password to auto-load all bills, items, and udharo.',
              'मोबाइल वा अर्को ब्राउजरमा लिंक खोल्दा यही युजरनेम र पासवर्ड हाल्नेबित्तिकै सबै बिल, सामान र उधारो अटोमेटिक लोड हुन्छ।',
            )}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder={tr(language, 'Username (e.g. jahagir)', 'युजरनेम (जस्तै jahagir)')}
              minLength={2}
              maxLength={40}
              required
              autoComplete="username"
              className="min-h-[44px] px-3 rounded-xl border-2 border-blue-200 bg-white focus:border-blue-700 focus:outline-none text-sm font-semibold"
            />
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder={tr(language, 'Password (4-64 chars)', 'पासवर्ड (४-६४ अक्षर/अङ्क)')}
              minLength={4}
              maxLength={64}
              required
              autoComplete="new-password"
              className="min-h-[44px] px-3 rounded-xl border-2 border-blue-200 bg-white focus:border-blue-700 focus:outline-none text-sm font-semibold"
            />
            <input
              type="password"
              value={confirmPinInput}
              onChange={(e) => setConfirmPinInput(e.target.value)}
              placeholder={tr(language, 'Confirm Password', 'पासवर्ड फेरि हाल्नुहोस्')}
              minLength={4}
              maxLength={64}
              required
              autoComplete="new-password"
              className="min-h-[44px] px-3 rounded-xl border-2 border-blue-200 bg-white focus:border-blue-700 focus:outline-none text-sm font-semibold"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-bold text-sm inline-flex items-center gap-2"
          >
            <ShieldCheck className="w-4 h-4" />
            {submitting
              ? tr(language, 'Saving & Syncing...', 'सेभ र सिङ्क हुँदैछ...')
              : tr(language, 'Save Login & Start Direct Sync', 'लगइन सेभ गरी सिङ्क सुरु गर्नुहोस्')}
          </button>
        </form>
      )}

      {serverInfo?.available && !connected && serverInfo.pinConfigured && (
        <form
          onSubmit={handleLoginPin}
          data-testid="login-sync-pin-form"
          className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Lock className="w-4 h-4 text-green-700" />
            <span>
              {tr(
                language,
                'Login to Load All Shop Data',
                'सबै पसल डाटा लोड गर्न लगइन गर्नुहोस्',
              )}
            </span>
          </div>
          {serverInfo.envPinActive && !serverInfo.usernameRequired && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
              {tr(
                language,
                'This web server is locked by the SHOP_SYNC_PIN environment variable (configured on the server, not in the app). On the Windows PC desktop app you can set your own Username & Password directly inside the app.',
                'यो वेब सर्भर SHOP_SYNC_PIN वातावरण सेटिङबाट लक छ (एपभित्र होइन, सर्भर सेटिङमा राखिएको)। Windows PC डेस्कटप एपमा तपाईं सीधै आफ्नै युजरनेम र पासवर्ड राख्न सक्नुहुन्छ।',
              )}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {serverInfo.usernameRequired && (
              <input
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder={tr(language, 'Username', 'युजरनेम')}
                required
                autoComplete="username"
                className="min-h-[44px] px-3 rounded-xl border-2 border-slate-200 bg-white focus:border-green-700 focus:outline-none text-sm font-semibold"
              />
            )}
            <div className="relative">
              <input
                type={showLoginPass ? 'text' : 'password'}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder={
                  serverInfo.usernameRequired
                    ? tr(language, 'Password', 'पासवर्ड')
                    : serverInfo.envPinActive
                      ? tr(language, 'Server SHOP_SYNC_PIN', 'सर्भर SHOP_SYNC_PIN')
                      : tr(language, 'Password / Old PIN', 'पासवर्ड / पुरानो PIN')
                }
                required
                autoComplete="current-password"
                className="w-full min-h-[44px] pl-3 pr-10 rounded-xl border-2 border-slate-200 bg-white focus:border-green-700 focus:outline-none text-sm font-semibold"
              />
              <button
                type="button"
                onClick={() => setShowLoginPass((prev) => !prev)}
                aria-label={showLoginPass ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
              >
                {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 shrink-0"
            >
              <Wifi className="w-4 h-4" />
              {submitting
                ? tr(language, 'Connecting...', 'जोडिँदैछ...')
                : tr(language, 'Login & Sync All Data', 'लगइन र सबै डाटा लोड')}
            </button>
          </div>
        </form>
      )}

      {connected && (
        <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-green-900 space-y-0.5">
              <div className="font-bold">
                {tr(
                  language,
                  'Direct Hard-Disk Auto-Sync Active (Merge-Only — Never Deletes Bills)',
                  'लोकल हार्ड डिस्क अटो-सिङ्क सक्रिय छ (पुराना बिल कहिल्यै मेटिँदैनन्)',
                )}
              </div>
              {lastSyncedAt && (
                <div className="text-[11px] text-green-800">
                  {tr(language, 'Last synced:', 'अन्तिम सिङ्क:')}{' '}
                  {new Date(lastSyncedAt).toLocaleString()}
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleSyncNow()}
                disabled={submitting}
                className="min-h-[40px] px-4 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${submitting ? 'animate-spin' : ''}`} />
                {tr(language, 'Sync Now', 'अहिले सिङ्क गर्नुहोस्')}
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                {tr(language, 'Lock', 'लक')}
              </button>
            </div>
          </div>

          {serverInfo?.legacyPinOnly && (
            <form
              onSubmit={handleUpgradeCredentials}
              className="pt-2.5 border-t border-green-200 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center"
            >
              <span className="text-[11px] font-bold text-green-950 shrink-0">
                {tr(language, 'Upgrade to Username + Password:', 'युजरनेम + पासवर्डमा बदल्नुहोस्:')}
              </span>
              <input
                type="text"
                value={upgradeUser}
                onChange={(e) => setUpgradeUser(e.target.value)}
                placeholder={tr(language, 'New Username', 'नयाँ युजरनेम')}
                minLength={2}
                maxLength={40}
                required
                className="min-h-[38px] px-3 rounded-lg border border-green-300 bg-white text-xs font-semibold"
              />
              <input
                type="password"
                value={upgradePass}
                onChange={(e) => setUpgradePass(e.target.value)}
                placeholder={tr(language, 'New Password', 'नयाँ पासवर्ड')}
                minLength={4}
                maxLength={64}
                required
                className="min-h-[38px] px-3 rounded-lg border border-green-300 bg-white text-xs font-semibold"
              />
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[38px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shrink-0"
              >
                {tr(language, 'Save Login', 'लगइन सेभ')}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Optional custom Shop PC Wi-Fi URL for connecting from mobile app / another host */}
      <form
        onSubmit={handleSaveServerUrl}
        className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center"
      >
        <input
          type="text"
          value={serverUrlInput}
          onChange={(e) => setServerUrlInput(e.target.value)}
          placeholder={tr(
            language,
            'Optional: Shop PC Wi-Fi URL (e.g. http://192.168.1.50:3000) — leave blank for this PC',
            'ऐच्छिक: पसल PC को Wi-Fi ठेगाना (जस्तै http://192.168.1.50:3000) — यही PC को लागि खाली छोड्नुहोस्',
          )}
          className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-600 focus:outline-none text-xs font-mono"
        />
        <button
          type="submit"
          disabled={checking}
          className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-700 font-bold text-xs shrink-0"
        >
          {tr(language, 'Use Address', 'ठेगाना सेट गर्नुहोस्')}
        </button>
        {serverUrlInput.trim() && (
          <button
            type="button"
            onClick={() => void handleUseThisPc()}
            disabled={checking}
            className="min-h-[40px] px-3 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 text-blue-800 font-bold text-xs shrink-0"
          >
            {tr(language, 'Use This PC', 'यही PC प्रयोग')}
          </button>
        )}
      </form>
    </section>
  );
}
