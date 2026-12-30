import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FileJson,
  FileSpreadsheet,
  FolderCheck,
  FolderPlus,
  HardDrive,
  Info,
  Languages,
  MessageCircle,
  PackageCheck,
  Phone,
  PlayCircle,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Terminal,
  Unplug,
  Upload,
} from 'lucide-react';
import type { Language, PaperSize, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { saveShopSettings } from '../db/database';
import { exportBackupJson } from '../db/backup';
import { LocalWifiSyncPanel } from '../components/LocalWifiSyncPanel';
import {
  autoRestoreFromSavedFolder,
  buildBackupExcelBytes,
  buildBackupZipBundle,
  clearSavedBackupFolder,
  flushAutoBackupNow,
  getLocalInstantSnapshotInfo,
  getSavedBackupFolder,
  isCrossOriginIframe,
  isIframePickerError,
  listLocalSnapshotHistory,
  pickAndLinkBackupFolder,
  reconnectBackupFolderPermission,
  restoreBackupFromFile,
  restoreFromLocalInstantSnapshot,
  restoreSnapshotById,
  supportsFolderAutoBackup,
  syncBackupToFolderNow,
  triggerDownload,
  type FolderSyncInfo,
  type LocalSnapshotInfo,
} from '../db/backupBundle';
import { toLocalDateKey } from '../utils/formatters';
import { transliterateToNepali } from '../utils/transliterate';
import {
  APP_DISPLAY_NAME,
  APP_VERSION,
  CREATOR_NAME,
  CREATOR_PHONE,
  CREATOR_PHONE_DIGITS,
  GITHUB_RELEASES_PAGE_URL,
  checkOnlineUpdate,
  formatBytes,
  getDesktopUpdateBridge,
  inspectExeUpdateFile,
  inspectZipUpdateFile,
  type DesktopUpdateStatus,
  type ExeUpdateInspection,
  type OnlineUpdateCheckResult,
  type ZipUpdateInspection,
} from '../utils/offlineUpdater';
import type { AppPage } from '../components/uiHelpers';
import { tr } from '../components/uiHelpers';
import { NepalLocationPicker } from '../components/NepalLocationPicker';

interface ShopSettingsPageProps {
  settings: ShopSettings;
  onSettingsSaved: (updated: ShopSettings) => void;
  onDataRestored: () => Promise<void> | void;
  onNavigate: (page: AppPage) => void;
}

export const ShopSettingsPage: React.FC<ShopSettingsPageProps> = ({
  settings,
  onSettingsSaved,
  onDataRestored,
  onNavigate,
}) => {
  const { language, setLanguage } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [shopNameEn, setShopNameEn] = useState(settings.shopNameEn);
  const [shopNameNe, setShopNameNe] = useState(settings.shopNameNe);
  const [address, setAddress] = useState(settings.address);
  const [addressNe, setAddressNe] = useState(settings.addressNe ?? '');
  const [autoNepaliTyping, setAutoNepaliTyping] = useState(true);
  const [shopNameNeManual, setShopNameNeManual] = useState(false);
  const [addressNeManual, setAddressNeManual] = useState(false);
  const [phone, setPhone] = useState(settings.phone);
  const [panVatNumber, setPanVatNumber] = useState(settings.panVatNumber);
  const [proprietorName, setProprietorName] = useState(settings.proprietorName ?? '');
  const [paperSize, setPaperSize] = useState<PaperSize>(settings.printer.paperSize);
  const [defaultLanguage, setDefaultLanguage] = useState<Language>(
    settings.defaultLanguage,
  );
  const [defaultVatEnabled, setDefaultVatEnabled] = useState(
    Boolean(settings.defaultVatEnabled),
  );

  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [backupMsg, setBackupMsg] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'zip' | 'json' | 'xlsx' | null>(null);
  const [folderInfo, setFolderInfo] = useState<FolderSyncInfo | null>(null);
  const [snapshotInfo, setSnapshotInfo] = useState<LocalSnapshotInfo | null>(null);
  const [snapshotHistory, setSnapshotHistory] = useState<LocalSnapshotInfo[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [syncingFolder, setSyncingFolder] = useState(false);
  const folderSupported = supportsFolderAutoBackup();

  // Offline ZIP & EXE update state
  const zipUpdateInputRef = useRef<HTMLInputElement | null>(null);
  const exeUpdateInputRef = useRef<HTMLInputElement | null>(null);
  const [updateStatus, setUpdateStatus] = useState<DesktopUpdateStatus | null>(null);
  const [selectedUpdate, setSelectedUpdate] = useState<
    ZipUpdateInspection | ExeUpdateInspection | null
  >(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [onlineUpdate, setOnlineUpdate] = useState<OnlineUpdateCheckResult | null>(null);
  const [checkingOnline, setCheckingOnline] = useState(false);
  const [downloadingOnline, setDownloadingOnline] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [showPromoVideo, setShowPromoVideo] = useState(false);
  const desktopUpdater = getDesktopUpdateBridge();
  const isDesktopMode = Boolean(desktopUpdater?.isDesktop);
  const currentAppVersion = updateStatus?.appVersion || APP_VERSION;

  const isMountedRef = useRef(true);

  const refreshBackupStatus = async () => {
    const [folder, snap, history] = await Promise.all([
      getSavedBackupFolder(),
      getLocalInstantSnapshotInfo(),
      listLocalSnapshotHistory(),
    ]);
    if (!isMountedRef.current) return;
    setFolderInfo(folder);
    setSnapshotInfo(snap);
    setSnapshotHistory(history);
  };

  const refreshUpdateStatus = async () => {
    if (!desktopUpdater?.getUpdateStatus) return;
    try {
      const status = await desktopUpdater.getUpdateStatus();
      if (!isMountedRef.current) return;
      setUpdateStatus(status);
    } catch {
      // ignore if IPC unavailable
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    void refreshBackupStatus();
    void refreshUpdateStatus();
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const lastSyncedSettingsKeyRef = useRef<string>('');

  useEffect(() => {
    const key = JSON.stringify({
      shopNameEn: settings.shopNameEn,
      shopNameNe: settings.shopNameNe,
      address: settings.address,
      addressNe: settings.addressNe ?? '',
      phone: settings.phone,
      panVatNumber: settings.panVatNumber,
      proprietorName: settings.proprietorName ?? '',
      paperSize: settings.printer.paperSize,
      defaultLanguage: settings.defaultLanguage,
      defaultVatEnabled: Boolean(settings.defaultVatEnabled),
    });
    if (lastSyncedSettingsKeyRef.current === key) {
      return;
    }
    lastSyncedSettingsKeyRef.current = key;
    setShopNameEn(settings.shopNameEn);
    setShopNameNe(settings.shopNameNe);
    setAddress(settings.address);
    setAddressNe(settings.addressNe ?? '');
    setShopNameNeManual(false);
    setAddressNeManual(false);
    setPhone(settings.phone);
    setPanVatNumber(settings.panVatNumber);
    setProprietorName(settings.proprietorName ?? '');
    setPaperSize(settings.printer.paperSize);
    setDefaultLanguage(settings.defaultLanguage);
    setDefaultVatEnabled(Boolean(settings.defaultVatEnabled));
  }, [settings]);

  const handleShopNameEnChange = (value: string) => {
    setShopNameEn(value);
    if (autoNepaliTyping && !shopNameNeManual) {
      setShopNameNe(transliterateToNepali(value));
    }
  };

  const handleShopNameNeChange = (value: string) => {
    setShopNameNe(value);
    setShopNameNeManual(value.trim().length > 0);
  };

  const handleAddressEnChange = (value: string) => {
    setAddress(value);
    if (autoNepaliTyping && !addressNeManual) {
      setAddressNe(transliterateToNepali(value));
    }
  };

  const handleAddressNeChange = (value: string) => {
    setAddressNe(value);
    setAddressNeManual(value.trim().length > 0);
  };

  const handleConvertShopNameNow = () => {
    const converted = transliterateToNepali(shopNameEn);
    setShopNameNe(converted);
    setShopNameNeManual(false);
  };

  const handleConvertAddressNow = () => {
    const converted = transliterateToNepali(address);
    setAddressNe(converted);
    setAddressNeManual(false);
  };

  const handleApplyNepalAddress = async (addressEnVal: string, addressNeVal: string) => {
    setAddress(addressEnVal);
    setAddressNe(addressNeVal);
    setAddressNeManual(true);
    try {
      await persistSettings({
        address: addressEnVal,
        addressNe: addressNeVal,
      });
      setStatusMsg({
        type: 'success',
        message: tr(
          defaultLanguage,
          'Shop address applied & saved permanently!',
          'पसलको ठेगाना लागू भई स्थायी रूपमा सुरक्षित भयो!',
        ),
      });
    } catch {
      // User can still press Save Shop Settings if IndexedDB write was temporarily busy
    }
  };

  const persistSettings = async (overrides?: {
    address?: string;
    addressNe?: string;
    paperSize?: PaperSize;
    defaultLanguage?: Language;
    defaultVatEnabled?: boolean;
  }) => {
    const nextPaperSize = overrides?.paperSize ?? paperSize;
    const nextDefaultLanguage = overrides?.defaultLanguage ?? defaultLanguage;
    const nextDefaultVatEnabled = overrides?.defaultVatEnabled ?? defaultVatEnabled;

    const cleanedNameEn = shopNameEn.trim() || 'MY KIRANA STORE';
    const rawAddressEn = overrides?.address !== undefined ? overrides.address : address;
    const rawAddressNe = overrides?.addressNe !== undefined ? overrides.addressNe : addressNe;
    const cleanedAddressEn = rawAddressEn.trim();
    const cleanedNameNe =
      shopNameNe.trim() ||
      (autoNepaliTyping ? transliterateToNepali(cleanedNameEn) : '');
    const cleanedAddressNe =
      rawAddressNe.trim() ||
      (autoNepaliTyping && cleanedAddressEn
        ? transliterateToNepali(cleanedAddressEn)
        : '');

    const updated: ShopSettings = {
      ...settings,
      shopNameEn: cleanedNameEn,
      shopNameNe: cleanedNameNe,
      address: cleanedAddressEn,
      addressNe: cleanedAddressNe || undefined,
      phone: phone.trim(),
      panVatNumber: panVatNumber.trim(),
      proprietorName: proprietorName.trim() || undefined,
      currency: 'NPR',
      defaultLanguage: nextDefaultLanguage,
      defaultVatEnabled: nextDefaultVatEnabled,
      printer: {
        ...settings.printer,
        paperSize: nextPaperSize,
      },
    };
    const saved = await saveShopSettings(updated);
    onSettingsSaved(saved);
    setLanguage(nextDefaultLanguage);
    return saved;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      await persistSettings();
      setStatusMsg({
        type: 'success',
        message: tr(
          defaultLanguage,
          'Shop settings saved successfully!',
          'पसल सेटिङ सफलतापूर्वक सुरक्षित भयो!',
        ),
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(language, 'Could not save shop settings.', 'पसल सेटिङ सुरक्षित गर्न सकिएन।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleInstantAutoSave = (overrides: {
    paperSize?: PaperSize;
    defaultLanguage?: Language;
    defaultVatEnabled?: boolean;
  }) => {
    const nextLang = overrides.defaultLanguage ?? defaultLanguage;
    void persistSettings(overrides)
      .then(() => {
        setStatusMsg({
          type: 'success',
          message: tr(nextLang, 'Auto-saved!', 'स्वतः सेभ भयो!'),
        });
      })
      .catch(() => {
        // Keep UI responsive; user can still click Save Settings
      });
  };

  const formatBackupTimestamp = (ts?: number) => {
    if (!ts) return '—';
    try {
      return new Date(ts).toLocaleString();
    } catch {
      return '—';
    }
  };

  const handleExportZipBackup = async () => {
    setBackupMsg(null);
    setExportingFormat('zip');
    try {
      const bundle = await buildBackupZipBundle();
      triggerDownload(bundle.blob, bundle.filename);
      await refreshBackupStatus();
      setBackupMsg({
        type: 'success',
        message: tr(
          language,
          `ZIP backup downloaded (${bundle.filename}) — includes BOTH JSON + Excel (.xlsx)!`,
          `ZIP ब्याकअप डाउनलोड भयो (${bundle.filename}) — JSON र Excel (.xlsx) दुवै भित्र छन्!`,
        ),
      });
    } catch (err) {
      setBackupMsg({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(language, 'Failed to export ZIP backup.', 'ZIP ब्याकअप डाउनलोड गर्न सकिएन।'),
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportBackup = async () => {
    setBackupMsg(null);
    setExportingFormat('json');
    try {
      const json = await exportBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      triggerDownload(blob, `my-kirana-bill-backup-${toLocalDateKey()}.json`);
      setBackupMsg({
        type: 'success',
        message: tr(
          language,
          'JSON backup file downloaded.',
          'JSON ब्याकअप फाइल डाउनलोड भयो।',
        ),
      });
    } catch (err) {
      setBackupMsg({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(language, 'Failed to export backup.', 'ब्याकअप डाउनलोड गर्न सकिएन।'),
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportExcelBackup = async () => {
    setBackupMsg(null);
    setExportingFormat('xlsx');
    try {
      const { bytes, filename } = await buildBackupExcelBytes();
      const buf = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buf).set(bytes);
      const blob = new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      triggerDownload(blob, filename);
      setBackupMsg({
        type: 'success',
        message: tr(
          language,
          `Excel backup downloaded (${filename}).`,
          `Excel ब्याकअप डाउनलोड भयो (${filename})।`,
        ),
      });
    } catch (err) {
      setBackupMsg({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(language, 'Failed to export Excel backup.', 'Excel ब्याकअप डाउनलोड गर्न सकिएन।'),
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleRestoreFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    setBackupMsg(null);
    try {
      const result = await restoreBackupFromFile(file, 'merge');
      await onDataRestored();
      await refreshBackupStatus();
      const fmtLabel = result.format.toUpperCase();
      setBackupMsg({
        type: 'success',
        message: tr(
          language,
          `Restored from ${fmtLabel}: ${result.itemsRestored} items synced, ${result.billsRestored} new bills imported, ${result.billsPreserved} existing bills preserved.`,
          `${fmtLabel} बाट रिस्टोर भयो: ${result.itemsRestored} सामान, ${result.billsRestored} नयाँ बिल थपिए, ${result.billsPreserved} पुराना बिल सुरक्षित रहे।`,
        ),
      });
    } catch (err) {
      setBackupMsg({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(language, 'Invalid backup file.', 'अमान्य ब्याकअप फाइल।'),
      });
    } finally {
      setRestoring(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handlePickBackupFolder = async () => {
    setBackupMsg(null);
    setSyncingFolder(true);
    try {
      const info = await pickAndLinkBackupFolder();
      setFolderInfo(info);
      setBackupMsg({
        type: 'success',
        message: tr(
          language,
          `Auto-backup folder linked: "${info.folderName}". Instant ZIP backup (JSON + Excel) saved!`,
          `अटो-ब्याकअप फोल्डर जोडियो: "${info.folderName}"। ZIP ब्याकअप (JSON + Excel) तुरुन्त सुरक्षित भयो!`,
        ),
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      if (isIframePickerError(err)) {
        try {
          const { blob, filename } = await buildBackupZipBundle();
          triggerDownload(blob, filename);
          setBackupMsg({
            type: 'success',
            message: tr(
              language,
              `Browser preview mode blocks direct folder picking, so your complete ZIP backup (${filename}) was saved straight to your PC Downloads! For automatic hard-disk saving inside this window, use "Direct Local Disk & Shop Wi-Fi Sync" above.`,
              `ब्राउजर प्रिभ्यू भित्र फोल्डर छान्न मिल्दैन, त्यसैले तपाईंको पूरा ZIP ब्याकअप (${filename}) सीधै PC मा सेभ गरियो! अटो हार्ड-डिस्क सेभको लागि माथिको "Direct Local Disk & Shop Wi-Fi Sync" प्रयोग गर्नुहोस्।`,
            ),
          });
        } catch {
          setBackupMsg({
            type: 'error',
            message: tr(
              language,
              'Browser preview iframe blocks direct folder picking. Use "Direct Local Disk & Shop Wi-Fi Sync" above or "Download ZIP (JSON + Excel)".',
              'ब्राउजर प्रिभ्यू फ्रेममा फोल्डर छान्न मिल्दैन। माथिको "Direct Local Disk & Shop Wi-Fi Sync" वा "Download ZIP" प्रयोग गर्नुहोस्।',
            ),
          });
        }
        return;
      }
      setBackupMsg({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(
                language,
                'Could not link backup folder in this browser. Use Download ZIP Backup.',
                'यो ब्राउजरमा फोल्डर जोड्न सकिएन। Download ZIP Backup प्रयोग गर्नुहोस्।',
              ),
      });
    } finally {
      setSyncingFolder(false);
      await refreshBackupStatus();
    }
  };

  const handleReconnectFolder = async () => {
    setBackupMsg(null);
    setSyncingFolder(true);
    try {
      const info = await reconnectBackupFolderPermission();
      setFolderInfo(info);
      if (info?.permission === 'granted') {
        const autoRes = await autoRestoreFromSavedFolder();
        if (autoRes.restored) {
          await onDataRestored();
        }
        await syncBackupToFolderNow('reconnected');
        await refreshBackupStatus();
        setBackupMsg({
          type: 'success',
          message: autoRes.restored
            ? tr(
                language,
                `Folder reconnected & restored ${autoRes.billsRestored} bills, ${autoRes.itemsRestored} items!`,
                `फोल्डर जोडियो र ${autoRes.billsRestored} बिल, ${autoRes.itemsRestored} सामान रिस्टोर भयो!`,
              )
            : tr(
                language,
                `Folder "${info.folderName}" reconnected and synced!`,
                `फोल्डर "${info.folderName}" फेरि जोडियो र ब्याकअप भयो!`,
              ),
        });
      }
    } catch (err) {
      setBackupMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Permission denied.',
      });
    } finally {
      setSyncingFolder(false);
    }
  };

  const handleSyncFolderNow = async () => {
    setBackupMsg(null);
    setSyncingFolder(true);
    try {
      const res = await syncBackupToFolderNow('manual');
      await refreshBackupStatus();
      if (res.synced) {
        setBackupMsg({
          type: 'success',
          message: tr(
            language,
            `Instant ZIP saved to "${res.folderName}" (${res.filename})!`,
            `"${res.folderName}" मा ZIP ब्याकअप सुरक्षित भयो!`,
          ),
        });
      } else {
        setBackupMsg({
          type: 'error',
          message: res.error || tr(language, 'Sync failed.', 'सिङ्क असफल भयो।'),
        });
      }
    } finally {
      setSyncingFolder(false);
    }
  };

  const handleRestoreFromFolderNow = async () => {
    setBackupMsg(null);
    setSyncingFolder(true);
    try {
      const res = await autoRestoreFromSavedFolder();
      if (res.permissionNeeded) {
        await handleReconnectFolder();
        return;
      }
      if (res.error) {
        setBackupMsg({ type: 'error', message: res.error });
      } else {
        await onDataRestored();
        await refreshBackupStatus();
        setBackupMsg({
          type: 'success',
          message: tr(
            language,
            `Folder restore complete: ${res.itemsRestored} items synced, ${res.billsRestored} new bills imported, ${res.billsPreserved} existing bills preserved.`,
            `फोल्डर रिस्टोर भयो: ${res.itemsRestored} सामान, ${res.billsRestored} नयाँ बिल, ${res.billsPreserved} पुराना बिल सुरक्षित।`,
          ),
        });
      }
    } finally {
      setSyncingFolder(false);
    }
  };

  const handleDisconnectFolder = async () => {
    await clearSavedBackupFolder();
    setFolderInfo(null);
    setBackupMsg({
      type: 'success',
      message: tr(
        language,
        'Backup folder disconnected. Your saved files remain safe on your drive.',
        'ब्याकअप फोल्डर हटाइयो। तपाईंको ड्राइभका फाइलहरू सुरक्षित नै छन्।',
      ),
    });
  };

  const handleBackupNow = async () => {
    setBackupMsg(null);
    setSyncingFolder(true);
    try {
      await flushAutoBackupNow('manual-now');
      await refreshBackupStatus();
      setBackupMsg({
        type: 'success',
        message: tr(
          language,
          'Instant offline backup saved (local snapshot + emergency recovery copy).',
          'अफलाइन अटो ब्याकअप तुरुन्त सुरक्षित भयो!',
        ),
      });
    } catch (err) {
      setBackupMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Backup failed.',
      });
    } finally {
      setSyncingFolder(false);
    }
  };

  const handleRestoreSnapshotId = async (snapId: string) => {
    setBackupMsg(null);
    setRestoring(true);
    try {
      const res = await restoreSnapshotById(snapId);
      await onDataRestored();
      await refreshBackupStatus();
      setBackupMsg({
        type: 'success',
        message: tr(
          language,
          `Snapshot restored: ${res.itemsRestored} items, ${res.billsRestored} new bills imported, ${res.billsPreserved} existing bills preserved.`,
          `स्न्यापसट रिस्टोर भयो: ${res.itemsRestored} सामान, ${res.billsRestored} नयाँ बिल, ${res.billsPreserved} पुराना बिल सुरक्षित।`,
        ),
      });
    } catch (err) {
      setBackupMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not restore snapshot.',
      });
    } finally {
      setRestoring(false);
    }
  };

  const handleRestoreLocalSnapshot = async () => {
    setBackupMsg(null);
    setRestoring(true);
    try {
      const res = await restoreFromLocalInstantSnapshot();
      await onDataRestored();
      setBackupMsg({
        type: 'success',
        message: tr(
          language,
          `Instant snapshot restored: ${res.itemsRestored} items synced, ${res.billsRestored} new bills imported, ${res.billsPreserved} existing bills preserved.`,
          `स्न्यापसट रिस्टोर भयो: ${res.itemsRestored} सामान, ${res.billsRestored} नयाँ बिल, ${res.billsPreserved} पुराना बिल सुरक्षित।`,
        ),
      });
    } catch (err) {
      setBackupMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'No local snapshot found.',
      });
    } finally {
      setRestoring(false);
    }
  };

  // --- Real Offline ZIP & EXE Update handlers ---
  const handleSelectZipUpdate = async () => {
    setUpdateMsg(null);
    if (desktopUpdater?.selectZipUpdate) {
      setCheckingUpdate(true);
      try {
        const res = await desktopUpdater.selectZipUpdate();
        if (res.cancelled) return;
        if (res.error) {
          setSelectedUpdate(null);
          setUpdateMsg({ type: 'error', message: res.error });
          return;
        }
        if (res.inspection) {
          setSelectedUpdate(res.inspection);
        }
      } catch (err) {
        setUpdateMsg({
          type: 'error',
          message: err instanceof Error ? err.message : 'Could not inspect ZIP update.',
        });
      } finally {
        setCheckingUpdate(false);
      }
      return;
    }
    zipUpdateInputRef.current?.click();
  };

  const handleZipUpdateFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCheckingUpdate(true);
    setUpdateMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      const inspection = await inspectZipUpdateFile(buffer, file.name, currentAppVersion);
      setSelectedUpdate(inspection);
    } catch (err) {
      setUpdateMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not read ZIP update file.',
      });
    } finally {
      setCheckingUpdate(false);
      if (zipUpdateInputRef.current) zipUpdateInputRef.current.value = '';
    }
  };

  const handleSelectExeUpdate = async () => {
    setUpdateMsg(null);
    if (desktopUpdater?.selectExeUpdate) {
      setCheckingUpdate(true);
      try {
        const res = await desktopUpdater.selectExeUpdate();
        if (res.cancelled) return;
        if (res.error) {
          setSelectedUpdate(null);
          setUpdateMsg({ type: 'error', message: res.error });
          return;
        }
        if (res.inspection) {
          setSelectedUpdate(res.inspection);
        }
      } catch (err) {
        setUpdateMsg({
          type: 'error',
          message: err instanceof Error ? err.message : 'Could not inspect EXE installer.',
        });
      } finally {
        setCheckingUpdate(false);
      }
      return;
    }
    exeUpdateInputRef.current?.click();
  };

  const handleExeUpdateFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCheckingUpdate(true);
    setUpdateMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      const inspection = await inspectExeUpdateFile(buffer, file.name, currentAppVersion);
      setSelectedUpdate(inspection);
    } catch (err) {
      setUpdateMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not read EXE installer file.',
      });
    } finally {
      setCheckingUpdate(false);
      if (exeUpdateInputRef.current) exeUpdateInputRef.current.value = '';
    }
  };

  const handleInstallVerifiedZipUpdate = async () => {
    if (!selectedUpdate || selectedUpdate.kind !== 'zip' || !selectedUpdate.valid) return;
    if (!desktopUpdater?.applyZipUpdate || !selectedUpdate.desktopToken) {
      setUpdateMsg({
        type: 'info',
        message: tr(
          language,
          'ZIP package verified successfully! To apply offline updates directly, open MY KIRANA BILL Windows Desktop App.',
          'ZIP अपडेट प्याकेज सही छ! सिधै इन्स्टल गर्न MY KIRANA BILL Windows Desktop App प्रयोग गर्नुहोस्।',
        ),
      });
      return;
    }
    setApplyingUpdate(true);
    setUpdateMsg(null);
    try {
      await flushAutoBackupNow('before-zip-update');
      const res = await desktopUpdater.applyZipUpdate(selectedUpdate.desktopToken);
      if (!res.ok) {
        setUpdateMsg({
          type: 'error',
          message: res.error || tr(language, 'Update install failed.', 'अपडेट इन्स्टल असफल भयो।'),
        });
        return;
      }
      setUpdateMsg({
        type: 'success',
        message: tr(
          language,
          `Update v${res.version} installed! Safety backup saved. Restarting app...`,
          `अपडेट v${res.version} इन्स्टल भयो! ब्याकअप सुरक्षित छ। एप रिस्टार्ट हुँदैछ...`,
        ),
      });
    } catch (err) {
      setUpdateMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Update failed.',
      });
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleLaunchVerifiedExeUpdate = async () => {
    if (!selectedUpdate || selectedUpdate.kind !== 'exe' || !selectedUpdate.valid) return;
    if (!desktopUpdater?.launchExeUpdate || !selectedUpdate.desktopToken) {
      setUpdateMsg({
        type: 'info',
        message: tr(
          language,
          'EXE installer verified (valid PE header & SHA-256). Web browsers cannot run .exe files directly — double-click the .exe file in Windows Explorer after taking a ZIP backup.',
          'EXE फाइल सही प्रमाणित भयो। ब्राउजरबाट सिधै .exe चलाउन मिल्दैन — ZIP ब्याकअप लिएर Windows Explorer बाट डबल-क्लिक गरी इन्स्टल गर्नुहोस्।',
        ),
      });
      return;
    }
    setApplyingUpdate(true);
    setUpdateMsg(null);
    try {
      await flushAutoBackupNow('before-exe-update');
      const res = await desktopUpdater.launchExeUpdate(selectedUpdate.desktopToken);
      if (!res.ok) {
        setUpdateMsg({
          type: 'error',
          message: res.error || tr(language, 'Could not launch EXE installer.', 'EXE चलाउन सकिएन।'),
        });
        return;
      }
      setUpdateMsg({
        type: 'success',
        message: tr(
          language,
          'Safety backup saved and EXE installer launched! App will close so setup can finish safely.',
          'ब्याकअप सुरक्षित भयो र EXE इन्स्टलर खुल्यो! अपडेट पूरा गर्न एप बन्द हुँदैछ।',
        ),
      });
    } catch (err) {
      setUpdateMsg({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to start EXE installer.',
      });
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleRollbackUpdate = async () => {
    if (!desktopUpdater?.rollbackAppUpdate) return;
    setApplyingUpdate(true);
    setUpdateMsg(null);
    try {
      await flushAutoBackupNow('before-rollback');
      const res = await desktopUpdater.rollbackAppUpdate();
      if (!res.ok) {
        setUpdateMsg({
          type: 'error',
          message: res.error || tr(language, 'Rollback failed.', 'पुरानो संस्करणमा फर्कन सकिएन।'),
        });
        return;
      }
      setUpdateMsg({
        type: 'success',
        message: tr(
          language,
          `Reverting to v${res.revertedTo}... Restarting app.`,
          `पुरानो संस्करण v${res.revertedTo} मा फर्किँदैछ... एप रिस्टार्ट हुँदैछ।`,
        ),
      });
    } finally {
      setApplyingUpdate(false);
    }
  };

  const handleCheckOnlineUpdate = async () => {
    setCheckingOnline(true);
    setUpdateMsg(null);
    try {
      const res = await checkOnlineUpdate(currentAppVersion);
      if (!isMountedRef.current) return;
      setOnlineUpdate(res);
      if (!res.ok) {
        setUpdateMsg({
          type: 'error',
          message:
            res.error ||
            tr(
              language,
              'Could not check online update. Check internet connection.',
              'अनलाइन अपडेट जाँच गर्न सकिएन। इन्टरनेट जडान जाँच गर्नुहोस्।',
            ),
        });
      } else if (res.updateAvailable) {
        setUpdateMsg({
          type: 'info',
          message: tr(
            language,
            `New update v${res.latestVersion} is available!`,
            `नयाँ अपडेट v${res.latestVersion} उपलब्ध छ!`,
          ),
        });
      } else {
        setUpdateMsg({
          type: 'success',
          message: tr(
            language,
            `You are already on the latest version (v${currentAppVersion}).`,
            `तपाईं पहिले नै नवीनतम संस्करण (v${currentAppVersion}) मा हुनुहुन्छ।`,
          ),
        });
      }
    } finally {
      if (isMountedRef.current) setCheckingOnline(false);
    }
  };

  const handleDownloadAndApplyOnlineUpdate = async () => {
    if (!desktopUpdater?.downloadAndApplyOnlineUpdate || !onlineUpdate?.zipAssetUrl) return;
    setDownloadingOnline(true);
    setUpdateMsg({
      type: 'info',
      message: tr(
        language,
        'Backing up data & downloading verified update...',
        'डेटा ब्याकअप लिँदै र अपडेट डाउनलोड गर्दै...',
      ),
    });
    try {
      await flushAutoBackupNow('before-online-update');
      const res = await desktopUpdater.downloadAndApplyOnlineUpdate({
        zipAssetUrl: onlineUpdate.zipAssetUrl,
        sha256AssetUrl: onlineUpdate.sha256AssetUrl,
      });
      if (!isMountedRef.current) return;
      if (!res.ok) {
        setUpdateMsg({
          type: 'error',
          message:
            res.error ||
            tr(
              language,
              'Online auto-update failed.',
              'अनलाइन अटो-अपडेट सफल भएन।',
            ),
        });
        return;
      }
      setUpdateMsg({
        type: 'success',
        message: tr(
          language,
          `Update v${res.version} installed! Restarting app...`,
          `अपडेट v${res.version} इन्स्टल भयो! एप रिस्टार्ट हुँदैछ...`,
        ),
      });
    } finally {
      if (isMountedRef.current) setDownloadingOnline(false);
    }
  };

  const handleCopyPhone = async () => {
    try {
      await navigator.clipboard.writeText(CREATOR_PHONE);
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 2000);
    } catch {
      // clipboard blocked
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-3 sm:px-4 py-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {tr(language, 'Shop Settings', 'पसल सेटिङ')}
          </h1>
          <p className="text-sm text-slate-600">
            {tr(
              language,
              'Receipt details, language preference, and offline backup',
              'रसिद विवरण, भाषा छनोट र अफलाइन ब्याकअप',
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('printer-settings')}
          className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-green-50 text-slate-800 font-bold text-sm inline-flex items-center gap-2"
        >
          <Printer className="w-4 h-4 text-green-700" />
          {tr(language, 'Printer Settings', 'प्रिन्टर सेटिङ')}
        </button>
      </div>

      {/* Shop Settings Form */}
      <form
        onSubmit={handleSave}
        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs"
      >
        {statusMsg && (
          <div
            role="status"
            className={`p-3 rounded-xl text-sm font-semibold border flex items-center gap-2 ${
              statusMsg.type === 'success'
                ? 'bg-green-50 text-green-900 border-green-200'
                : 'bg-red-50 text-red-900 border-red-200'
            }`}
          >
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" />
            ) : (
              <Info className="w-5 h-5 text-red-600 shrink-0" />
            )}
            <span>{statusMsg.message}</span>
          </div>
        )}

        {/* Auto English -> Nepali typing banner */}
        <div className="p-3 rounded-xl bg-green-50/80 border border-green-200 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Languages className="w-5 h-5 text-green-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-green-900 text-sm">
                {tr(
                  language,
                  'Auto Nepali Typing (English → नेपाली)',
                  'अटो नेपाली टाइप (अंग्रेजी → नेपाली)',
                )}
              </div>
              <div className="text-xs text-green-800/80">
                {tr(
                  language,
                  'Type Shop Name or Address in English and Nepali updates automatically offline.',
                  'अंग्रेजीमा पसलको नाम वा ठेगाना लेख्दा नेपालीमा स्वतः टाइप हुन्छ।',
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoNepaliTyping}
            data-testid="auto-nepali-toggle"
            onClick={() => setAutoNepaliTyping((prev) => !prev)}
            className={`min-w-[56px] h-7 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
              autoNepaliTyping ? 'bg-green-700 justify-end' : 'bg-slate-300 justify-start'
            }`}
          >
            <span className="w-6 h-6 rounded-full bg-white shadow-xs block" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="shop-name-en"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
            >
              {tr(language, 'Shop Name (English)', 'पसलको नाम (अंग्रेजी)')} *
            </label>
            <input
              id="shop-name-en"
              type="text"
              value={shopNameEn}
              onChange={(e) => handleShopNameEnChange(e.target.value)}
              placeholder="e.g. Shree Ram Kirana Store"
              className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
              required
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="shop-name-ne"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600"
              >
                {tr(language, 'Shop Name (नेपाली)', 'पसलको नाम (नेपाली)')}
              </label>
              <button
                type="button"
                onClick={handleConvertShopNameNow}
                data-testid="convert-shop-name-ne-btn"
                className="text-[11px] font-bold text-green-700 hover:text-green-900 inline-flex items-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {tr(language, 'Auto Nepali', 'नेपालीमा बदल्नुहोस्')}
              </button>
            </div>
            <input
              id="shop-name-ne"
              type="text"
              value={shopNameNe}
              onChange={(e) => handleShopNameNeChange(e.target.value)}
              placeholder="श्री राम किराना स्टोर"
              className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
            />
          </div>
        </div>

        <NepalLocationPicker onApply={handleApplyNepalAddress} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="shop-address"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
            >
              {tr(language, 'Address (English)', 'ठेगाना (अंग्रेजी)')}
            </label>
            <input
              id="shop-address"
              type="text"
              value={address}
              onChange={(e) => handleAddressEnChange(e.target.value)}
              placeholder="e.g. New Road, Kathmandu"
              className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="shop-address-ne"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600"
              >
                {tr(language, 'Address (नेपाली)', 'ठेगाना (नेपाली)')}
              </label>
              <button
                type="button"
                onClick={handleConvertAddressNow}
                data-testid="convert-address-ne-btn"
                className="text-[11px] font-bold text-green-700 hover:text-green-900 inline-flex items-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {tr(language, 'Auto Nepali', 'नेपालीमा बदल्नुहोस्')}
              </button>
            </div>
            <input
              id="shop-address-ne"
              type="text"
              value={addressNe}
              onChange={(e) => handleAddressNeChange(e.target.value)}
              placeholder="न्यूरोड, काठमाडौँ"
              className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
            />
          </div>
        </div>

        {/* Live Receipt Header Preview */}
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-center space-y-0.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
            {tr(language, 'Live Receipt Header Preview', 'रसिद हेडर पूर्वावलोकन')}
          </div>
          <div className="font-extrabold text-slate-900 text-sm uppercase">
            {shopNameEn.trim() || 'MY KIRANA STORE'}
          </div>
          {shopNameNe.trim() && (
            <div className="font-bold text-slate-800 text-sm">{shopNameNe.trim()}</div>
          )}
          {address.trim() && (
            <div className="text-xs text-slate-600">{address.trim()}</div>
          )}
          {addressNe.trim() && addressNe.trim() !== address.trim() && (
            <div className="text-xs text-slate-700">{addressNe.trim()}</div>
          )}
          {(phone.trim() || panVatNumber.trim()) && (
            <div className="text-[11px] text-slate-600 pt-0.5 font-mono">
              {phone.trim() ? `Tel: ${phone.trim()}` : ''}
              {phone.trim() && panVatNumber.trim() ? '  •  ' : ''}
              {panVatNumber.trim() ? `PAN/VAT: ${panVatNumber.trim()}` : ''}
            </div>
          )}
          {proprietorName.trim() && (
            <div className="text-[11px] text-slate-700 font-semibold">
              {tr(language, 'Prop.', 'प्रोप्राइटर')}: {proprietorName.trim()}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="shop-phone"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
            >
              {tr(language, 'Phone Number', 'फोन नम्बर')}
            </label>
            <input
              id="shop-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="98XXXXXXXX"
              className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
            />
          </div>

          <div>
            <label
              htmlFor="shop-pan"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
            >
              {tr(language, 'PAN / VAT Number (Optional)', 'PAN / VAT नम्बर (ऐच्छिक)')}
            </label>
            <input
              id="shop-pan"
              type="text"
              value={panVatNumber}
              onChange={(e) => setPanVatNumber(e.target.value)}
              placeholder="e.g. 601234567"
              className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base font-mono"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="shop-proprietor"
            className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
          >
            {tr(
              language,
              'Shop Proprietor Name (Optional)',
              'दुकानको प्रोप्राइटरको नाम (ऐच्छिक)',
            )}
          </label>
          <input
            id="shop-proprietor"
            data-testid="shop-proprietor-input"
            type="text"
            value={proprietorName}
            onChange={(e) => setProprietorName(e.target.value)}
            placeholder={tr(language, 'e.g. Ram Bahadur Thapa', 'जस्तै: राम बहादुर थापा')}
            className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label
              htmlFor="shop-currency"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
            >
              {tr(language, 'Currency', 'मुद्रा')}
            </label>
            <input
              id="shop-currency"
              type="text"
              value="NPR (Nepalese Rupee)"
              readOnly
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 font-bold text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="shop-paper"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
            >
              {tr(language, 'Receipt Paper Size', 'रसिद साइज')}
            </label>
            <select
              id="shop-paper"
              value={paperSize}
              onChange={(e) => {
                const next = e.target.value as PaperSize;
                setPaperSize(next);
                handleInstantAutoSave({ paperSize: next });
              }}
              className="w-full min-h-[46px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white font-bold"
            >
              <option value="58mm">58mm</option>
              <option value="80mm">80mm</option>
              <option value="A4">A4 (Full Page)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="shop-default-lang"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
            >
              {tr(language, 'Default Language', 'मुख्य भाषा')}
            </label>
            <select
              id="shop-default-lang"
              value={defaultLanguage}
              onChange={(e) => {
                const next = e.target.value as Language;
                setDefaultLanguage(next);
                handleInstantAutoSave({ defaultLanguage: next });
              }}
              className="w-full min-h-[46px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white font-bold"
            >
              <option value="en">English</option>
              <option value="ne">नेपाली (Nepali)</option>
            </select>
          </div>
        </div>

        {/* Default 13% VAT toggle (Auto-Saves immediately) */}
        <div className="pt-2 flex items-center justify-between gap-4 border-t border-slate-100">
          <div>
            <div className="font-bold text-slate-900 text-sm">
              {tr(language, 'Enable 13% VAT by default on new bills', 'नयाँ बिलमा १३% भ्याट स्वतः अन राख्नुहोस्')}
            </div>
            <div className="text-xs text-slate-500">
              {tr(
                language,
                'Auto-saves immediately. You can still turn 13% VAT ON or OFF per bill.',
                'स्वतः सेभ हुन्छ। हरेक बिलमा चाहिँदा १३% भ्याट अन वा अफ गर्न सक्नुहुन्छ।',
              )}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={defaultVatEnabled}
            data-testid="default-vat-toggle"
            onClick={() => {
              const next = !defaultVatEnabled;
              setDefaultVatEnabled(next);
              handleInstantAutoSave({ defaultVatEnabled: next });
            }}
            className={`min-w-[60px] h-8 rounded-full p-1 transition-colors flex items-center shrink-0 ${
              defaultVatEnabled ? 'bg-green-700 justify-end' : 'bg-slate-300 justify-start'
            }`}
          >
            <span className="w-6 h-6 rounded-full bg-white shadow-xs block" />
          </button>
        </div>

        <button
          type="submit"
          disabled={saving}
          data-testid="save-shop-settings-btn"
          className="w-full min-h-[52px] rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold text-base inline-flex items-center justify-center gap-2"
        >
          <Save className="w-5 h-5" />
          {saving
            ? tr(language, 'Saving...', 'सुरक्षित हुँदैछ...')
            : tr(language, 'Save Settings', 'सेटिङ सुरक्षित गर्नुहोस्')}
        </button>
      </form>

      {/* Direct Local Disk & Shop Wi-Fi Sync (No Cloud / No Firebase) */}
      <LocalWifiSyncPanel onDataSynced={onDataRestored} />

      {/* Data Backup & Restore Section (ZIP = JSON + Excel, Auto-Folder Sync & Auto-Restore) */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-green-100 text-green-800 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-bold text-slate-900 text-base">
              {tr(
                language,
                'Instant Backup & Restore (ZIP: JSON + Excel)',
                'तुरुन्त ब्याकअप र रिस्टोर (ZIP: JSON + Excel)',
              )}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {tr(
                language,
                'Download ONE .zip file containing BOTH full JSON restore data and Excel (.xlsx) report. Restoring accepts .zip, .json, or .xlsx and NEVER deletes existing bills.',
                'एउटै .zip फाइलमा JSON र Excel (.xlsx) दुवै सुरक्षित गर्नुहोस्। .zip, .json वा .xlsx बाट तुरुन्त रिस्टोर हुन्छ र पुराना बिल कहिल्यै मेटिँदैनन्।',
              )}
            </p>
          </div>
        </div>

        {backupMsg && (
          <div
            role="status"
            className={`p-3 rounded-xl text-sm font-semibold border ${
              backupMsg.type === 'success'
                ? 'bg-green-50 text-green-900 border-green-200'
                : 'bg-red-50 text-red-900 border-red-200'
            }`}
          >
            {backupMsg.message}
          </div>
        )}

        {/* Primary ZIP Backup & Unified Restore */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleExportZipBackup}
            disabled={exportingFormat !== null}
            data-testid="export-zip-backup-btn"
            className="min-h-[50px] px-4 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-xs"
          >
            <FileArchive className="w-5 h-5" />
            {exportingFormat === 'zip'
              ? tr(language, 'Creating ZIP...', 'ZIP बन्दैछ...')
              : tr(language, 'Download ZIP (JSON + Excel)', 'ZIP डाउनलोड (JSON + Excel)')}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={restoring}
            data-testid="restore-backup-btn"
            className="min-h-[50px] px-4 rounded-xl border-2 border-green-700 bg-white hover:bg-green-50 disabled:opacity-60 text-green-800 font-bold text-sm inline-flex items-center justify-center gap-2"
          >
            <Upload className="w-5 h-5" />
            {restoring
              ? tr(language, 'Restoring...', 'रिस्टोर हुँदैछ...')
              : tr(language, 'Restore (.zip / .json / .xlsx)', 'रिस्टोर (.zip / .json / .xlsx)')}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,.json,.xlsx,.xls,application/zip,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={handleRestoreFileChange}
            className="hidden"
          />
        </div>

        {/* Individual Format Downloads */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleExportBackup}
            disabled={exportingFormat !== null}
            data-testid="export-backup-btn"
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 text-slate-800 font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"
          >
            <FileJson className="w-4 h-4 text-green-700" />
            {exportingFormat === 'json'
              ? tr(language, 'Exporting...', 'हुँदैछ...')
              : tr(language, 'JSON Only', 'JSON मात्र')}
          </button>

          <button
            type="button"
            onClick={handleExportExcelBackup}
            disabled={exportingFormat !== null}
            data-testid="export-excel-backup-btn"
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 text-slate-800 font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4 text-green-700" />
            {exportingFormat === 'xlsx'
              ? tr(language, 'Exporting...', 'हुँदैछ...')
              : tr(language, 'Excel (.xlsx) Only', 'Excel (.xlsx) मात्र')}
          </button>
        </div>

        {/* Auto-Save Drive / Folder Sync + Auto-Restore on App Open */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              {folderInfo ? (
                <FolderCheck className="w-5 h-5 text-green-700 shrink-0 mt-0.5" />
              ) : (
                <HardDrive className="w-5 h-5 text-slate-600 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-sm">
                  {tr(
                    language,
                    'Auto-Save Drive / Folder & Auto-Restore on Open',
                    'ड्राइभ / फोल्डरमा अटो-सेभ र खोल्नेबित्तिकै अटो-रिस्टोर',
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  {folderInfo
                    ? tr(
                        language,
                        `Linked folder: "${folderInfo.folderName}" • Last auto-ZIP: ${formatBackupTimestamp(folderInfo.lastBackupAt)}`,
                        `जोडिएको फोल्डर: "${folderInfo.folderName}" • पछिल्लो अटो-ZIP: ${formatBackupTimestamp(folderInfo.lastBackupAt)}`,
                      )
                    : folderSupported
                      ? tr(
                          language,
                          'Pick a folder on your PC drive (e.g. D:\\KiranaBackup or Google Drive folder). Every bill auto-saves as ZIP (JSON + Excel) and auto-restores when you open the app.',
                          'आफ्नो कम्प्युटरको ड्राइभ वा Google Drive फोल्डर छान्नुहोस्। हरेक बिलपछि ZIP (JSON + Excel) अटो-सेभ हुन्छ र एप खोल्दा अटो-रिस्टोर हुन्छ।',
                        )
                      : tr(
                          language,
                          'Direct drive folder picker works in desktop Chrome / Edge. On this browser, instant local snapshot auto-save is active below.',
                          'ड्राइभ फोल्डर सेलेक्ट डेस्कटप Chrome / Edge मा चल्छ। यो ब्राउजरमा तलको अटो स्न्यापसट सक्रिय छ।',
                        )}
                </p>
              </div>
            </div>
            {folderInfo && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                  folderInfo.permission === 'granted'
                    ? 'bg-green-100 text-green-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {folderInfo.permission === 'granted'
                  ? tr(language, 'Auto Active', 'सक्रिय')
                  : tr(language, 'Reconnect', 'फेरि जोड्नुहोस्')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            {!folderInfo ? (
              <>
                <button
                  type="button"
                  onClick={handlePickBackupFolder}
                  disabled={syncingFolder || !folderSupported}
                  data-testid="select-backup-folder-btn"
                  className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <FolderPlus className="w-4 h-4" />
                  {isCrossOriginIframe()
                    ? tr(language, 'Save ZIP Backup to PC', 'PC मा ZIP ब्याकअप सेभ गर्नुहोस्')
                    : tr(language, 'Select Drive / Folder', 'ड्राइभ / फोल्डर छान्नुहोस्')}
                </button>
                {isCrossOriginIframe() && (
                  <span className="text-[11px] font-medium text-blue-800">
                    {tr(
                      language,
                      'Tip: Preview iframe blocks folder picker — use Direct Local Disk Sync above for auto hard-disk saving.',
                      'नोट: प्रिभ्यू फ्रेममा फोल्डर छान्न मिल्दैन — अटो हार्ड-डिस्क सेभको लागि माथिको Direct Local Disk Sync प्रयोग गर्नुहोस्।',
                    )}
                  </span>
                )}
              </>
            ) : folderInfo.permission !== 'granted' ? (
              <>
                <button
                  type="button"
                  onClick={handleReconnectFolder}
                  disabled={syncingFolder}
                  className="min-h-[42px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-4 h-4" />
                  {tr(language, 'Reconnect & Auto-Restore', 'फेरि जोड्नुहोस् र रिस्टोर')}
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectFolder}
                  disabled={syncingFolder}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-red-50 text-red-700 font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <Unplug className="w-4 h-4" />
                  {tr(language, 'Disconnect', 'हटाउनुहोस्')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleSyncFolderNow}
                  disabled={syncingFolder}
                  className="min-h-[40px] px-3 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  {syncingFolder
                    ? tr(language, 'Saving...', 'सेभ हुँदैछ...')
                    : tr(language, 'Save ZIP Now', 'अहिले ZIP सेभ')}
                </button>
                <button
                  type="button"
                  onClick={handleRestoreFromFolderNow}
                  disabled={syncingFolder}
                  className="min-h-[40px] px-3 rounded-xl border border-green-700 bg-white hover:bg-green-50 text-green-800 font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" />
                  {tr(language, 'Restore from Folder', 'फोल्डरबाट रिस्टोर')}
                </button>
                <button
                  type="button"
                  onClick={handlePickBackupFolder}
                  disabled={syncingFolder}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <FolderPlus className="w-4 h-4" />
                  {tr(language, 'Change Folder', 'फोल्डर बदल्नुहोस्')}
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectFolder}
                  disabled={syncingFolder}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-red-50 text-red-700 font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <Unplug className="w-4 h-4" />
                  {tr(language, 'Disconnect', 'हटाउनुहोस्')}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Auto-Backup on Close & Power-Failure Protection Card */}
        <div
          data-testid="auto-power-safe-card"
          className="rounded-xl border border-green-200 bg-green-50/60 p-3.5 space-y-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-green-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-green-700 shrink-0" />
                {tr(
                  language,
                  'Auto-Backup on Close & Power-Loss Protection',
                  'एप बन्द गर्दा र पावर फेल हुँदा अटो ब्याकअप सुरक्षा',
                )}
              </div>
              <div className="text-green-800/90 mt-0.5">
                {tr(
                  language,
                  'Saves instantly on every bill, every 60s, and when closing (X). Keeps last 5 crash-safe recovery copies offline.',
                  'हरेक बिल, प्रत्येक ६० सेकेन्ड, र माथि (X) कट गर्दा तुरुन्त अफलाइन ब्याकअप सुरक्षित हुन्छ। पछिल्ला ५ सुरक्षित कपी राखिन्छन्।',
                )}
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-green-700 text-white font-bold text-[11px] shrink-0">
              {tr(language, 'Active', 'सक्रिय')}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-green-200/70">
            <div className="text-slate-700">
              {snapshotInfo ? (
                <>
                  <strong>{tr(language, 'Last Auto-Backup:', 'पछिल्लो अटो ब्याकअप:')}</strong>{' '}
                  {formatBackupTimestamp(snapshotInfo.savedAt)} ({snapshotInfo.billCount}{' '}
                  {tr(language, 'bills', 'बिल')}, {snapshotInfo.customerCount ?? 0}{' '}
                  {tr(language, 'customers', 'ग्राहक')}, {snapshotInfo.itemCount}{' '}
                  {tr(language, 'items', 'सामान')})
                </>
              ) : (
                tr(language, 'Ready — saves automatically.', 'तयार — स्वतः ब्याकअप हुन्छ।')
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={handleBackupNow}
                disabled={syncingFolder}
                data-testid="backup-now-btn"
                className="px-2.5 py-1 rounded-lg bg-green-700 hover:bg-green-800 text-white font-bold inline-flex items-center gap-1"
              >
                <Save className="w-3.5 h-3.5" />
                {tr(language, 'Backup Now', 'अहिले ब्याकअप')}
              </button>
              {snapshotInfo && (
                <button
                  type="button"
                  onClick={handleRestoreLocalSnapshot}
                  disabled={restoring}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-green-50 text-slate-800 font-bold inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-green-700" />
                  {tr(language, 'Quick Restore', 'तुरुन्त रिस्टोर')}
                </button>
              )}
              {snapshotHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHistory((prev) => !prev)}
                  className="px-2.5 py-1 rounded-lg border border-green-300 bg-white text-green-900 font-bold"
                >
                  {showHistory
                    ? tr(language, 'Hide Copies', 'लुकाउनुहोस्')
                    : tr(language, `History (${snapshotHistory.length})`, `इतिहास (${snapshotHistory.length})`)}
                </button>
              )}
            </div>
          </div>

          {showHistory && snapshotHistory.length > 0 && (
            <div className="space-y-1.5 pt-1.5 border-t border-green-200/70">
              {snapshotHistory.map((snap) => (
                <div
                  key={snap.id ?? snap.savedAt}
                  className="flex flex-wrap items-center justify-between gap-2 bg-white border border-green-200 rounded-lg px-2.5 py-1.5"
                >
                  <div className="text-slate-700">
                    <span className="font-semibold">{formatBackupTimestamp(snap.savedAt)}</span>{' '}
                    <span className="text-slate-500">
                      • {snap.billCount} {tr(language, 'bills', 'बिल')} •{' '}
                      {snap.customerCount ?? 0} {tr(language, 'customers', 'ग्राहक')}
                      {snap.reason ? ` (${snap.reason})` : ''}
                    </span>
                  </div>
                  {snap.id && (
                    <button
                      type="button"
                      onClick={() => void handleRestoreSnapshotId(snap.id!)}
                      disabled={restoring}
                      className="px-2 py-0.5 rounded bg-green-50 border border-green-300 text-green-800 font-bold hover:bg-green-100"
                    >
                      {tr(language, 'Restore', 'रिस्टोर')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Real Offline App Update System (ZIP & EXE) */}
      <section
        data-testid="offline-update-card"
        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
              <PackageCheck className="w-5 h-5 text-green-700" />
            </span>
            <div>
              <h2 className="font-bold text-slate-900 text-base">
                {tr(
                  language,
                  'Offline App Update (ZIP & EXE)',
                  'अफलाइन एप अपडेट सिस्टम (ZIP र EXE)',
                )}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                {tr(
                  language,
                  'Verify SHA-256 checksum & install offline .zip update packages or Windows .exe installers. Auto-backup always runs before updating.',
                  'SHA-256 चेकसम जाँच गरी अफलाइन .zip अपडेट वा Windows .exe इन्स्टलर सुरक्षित रूपमा अपडेट गर्नुहोस्। अपडेटअघि अटो-ब्याकअप अनिवार्य लिइन्छ।',
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1 shrink-0">
            <span className="px-2.5 py-0.5 rounded-full bg-green-100 text-green-900 text-xs font-bold font-mono">
              v{currentAppVersion}
            </span>
            <span className="text-[11px] font-semibold text-slate-500">
              {isDesktopMode
                ? tr(language, 'Windows Desktop Mode', 'डेस्कटप एप मोड')
                : tr(language, 'Web Browser Verify Mode', 'वेब ब्राउजर मोड')}
            </span>
          </div>
        </div>

        {updateStatus?.updateApplied && (
          <div className="p-3 rounded-xl bg-green-50 border border-green-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-green-900">
              <strong>{tr(language, 'Active Offline Update:', 'सक्रिय अफलाइन अपडेट:')}</strong>{' '}
              v{updateStatus.activeUpdate?.version} (
              {tr(language, 'Base EXE', 'मुख्य EXE')}: v{updateStatus.baseVersion})
            </div>
            {updateStatus.canRollback && (
              <button
                type="button"
                onClick={handleRollbackUpdate}
                disabled={applyingUpdate}
                className="px-2.5 py-1 rounded-lg border border-green-400 bg-white hover:bg-green-100 text-green-900 font-bold inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {tr(language, 'Rollback Previous', 'पुरानो संस्करणमा फर्कनुहोस्')}
              </button>
            )}
          </div>
        )}

        {updateMsg && (
          <div
            role="status"
            className={`p-3 rounded-xl text-sm font-semibold border ${
              updateMsg.type === 'success'
                ? 'bg-green-50 text-green-900 border-green-200'
                : updateMsg.type === 'info'
                  ? 'bg-blue-50 text-blue-900 border-blue-200'
                  : 'bg-red-50 text-red-900 border-red-200'
            }`}
          >
            {updateMsg.message}
          </div>
        )}

        <div
          data-testid="online-update-panel"
          className="rounded-xl border border-green-200 bg-green-50/60 p-3.5 space-y-3 overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1 basis-[200px]">
              <div className="text-sm font-bold text-green-950">
                {tr(
                  language,
                  'Online Auto-Update',
                  'अनलाइन अटो-अपडेट',
                )}
              </div>
              <p className="text-xs text-green-900/80">
                {tr(
                  language,
                  'Check for the latest app update and install in 1 click without losing bills.',
                  'नयाँ अपडेट जाँच गरी पुराना बिल नहराई १ क्लिकमा अपडेट गर्नुहोस्।',
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCheckOnlineUpdate}
              disabled={checkingOnline || downloadingOnline || applyingUpdate}
              data-testid="check-online-update-btn"
              className="min-h-[42px] px-4 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shrink-0 whitespace-nowrap"
            >
              <RefreshCw className={`w-4 h-4 ${checkingOnline ? 'animate-spin' : ''}`} />
              {checkingOnline
                ? tr(language, 'Checking for updates...', 'अपडेट जाँच हुँदैछ...')
                : tr(language, 'Check for Update', 'अपडेट जाँच गर्नुहोस्')}
            </button>
          </div>

          {onlineUpdate?.ok && onlineUpdate.updateAvailable && (
            <div className="rounded-xl bg-white border border-green-300 p-3 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-green-900 text-sm font-mono">
                  v{onlineUpdate.currentVersion} → v{onlineUpdate.latestVersion}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-900 font-bold">
                  {tr(language, 'New Update Ready', 'नयाँ अपडेट तयार')}
                </span>
              </div>
              {onlineUpdate.releaseNotes && (
                <pre className="whitespace-pre-wrap font-sans text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5 max-h-32 overflow-y-auto">
                  {onlineUpdate.releaseNotes}
                </pre>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {isDesktopMode && desktopUpdater?.downloadAndApplyOnlineUpdate && onlineUpdate.zipAssetUrl ? (
                  <button
                    type="button"
                    onClick={handleDownloadAndApplyOnlineUpdate}
                    disabled={downloadingOnline || applyingUpdate}
                    data-testid="apply-online-update-btn"
                    className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    {downloadingOnline
                      ? tr(language, 'Updating...', 'अपडेट हुँदैछ...')
                      : tr(language, 'Update Now', 'अहिले अपडेट गर्नुहोस्')}
                  </button>
                ) : (
                  <a
                    href={onlineUpdate.htmlUrl || GITHUB_RELEASES_PAGE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      if (isDesktopMode && desktopUpdater?.openExternalUrl) {
                        e.preventDefault();
                        void desktopUpdater.openExternalUrl(
                          onlineUpdate.htmlUrl || GITHUB_RELEASES_PAGE_URL,
                        );
                      }
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl border border-green-700 bg-white hover:bg-green-50 text-green-900 font-bold text-xs inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {tr(language, 'Download Update', 'अपडेट डाउनलोड गर्नुहोस्')}
                  </a>
                )}
              </div>
            </div>
          )}

          {onlineUpdate?.ok && !onlineUpdate.updateAvailable && (
            <div className="text-xs font-semibold text-green-900 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-green-700 shrink-0" />
              <span>
                {tr(
                  language,
                  `App is up to date (v${currentAppVersion}).`,
                  `एप नवीनतम संस्करण (v${currentAppVersion}) मा छ।`,
                )}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleSelectZipUpdate}
            disabled={checkingUpdate || applyingUpdate}
            data-testid="select-zip-update-btn"
            className="min-h-[48px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
          >
            <FileArchive className="w-4 h-4" />
            {checkingUpdate
              ? tr(language, 'Checking...', 'जाँच हुँदैछ...')
              : tr(language, 'Select ZIP Update (.zip)', 'ZIP अपडेट छान्नुहोस् (.zip)')}
          </button>

          <button
            type="button"
            onClick={handleSelectExeUpdate}
            disabled={checkingUpdate || applyingUpdate}
            data-testid="select-exe-update-btn"
            className="min-h-[48px] px-4 rounded-xl border-2 border-slate-800 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-900 font-bold text-sm inline-flex items-center justify-center gap-2"
          >
            <Terminal className="w-4 h-4" />
            {tr(language, 'Select EXE Installer (.exe)', 'EXE अपडेट छान्नुहोस् (.exe)')}
          </button>

          <input
            ref={zipUpdateInputRef}
            type="file"
            accept=".zip,application/zip"
            onChange={handleZipUpdateFileChange}
            className="hidden"
            data-testid="zip-update-input"
          />
          <input
            ref={exeUpdateInputRef}
            type="file"
            accept=".exe,application/x-msdownload,application/octet-stream"
            onChange={handleExeUpdateFileChange}
            className="hidden"
            data-testid="exe-update-input"
          />
        </div>

        {/* Real Verification Report */}
        {selectedUpdate && (
          <div
            data-testid="update-verification-report"
            className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${
              selectedUpdate.valid
                ? 'bg-green-50/70 border-green-300'
                : 'bg-red-50/70 border-red-300'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm flex items-center gap-1.5 text-slate-900">
                {selectedUpdate.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-green-700 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                )}
                <span className="break-all">{selectedUpdate.fileName}</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                  selectedUpdate.valid
                    ? 'bg-green-700 text-white'
                    : 'bg-red-600 text-white'
                }`}
              >
                {selectedUpdate.valid
                  ? tr(language, 'Verified OK', 'प्रमाणित सही')
                  : tr(language, 'Invalid / Rejected', 'अमान्य फाइल')}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-slate-700">
              <div>
                <div className="text-[10px] uppercase font-bold text-slate-500">
                  {tr(language, 'Type', 'प्रकार')}
                </div>
                <div className="font-bold uppercase">{selectedUpdate.kind}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase font-bold text-slate-500">
                  {tr(language, 'Size', 'साइज')}
                </div>
                <div className="font-bold">{formatBytes(selectedUpdate.sizeBytes)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase font-bold text-slate-500">
                  {tr(language, 'Version', 'संस्करण')}
                </div>
                <div className="font-bold font-mono">
                  {selectedUpdate.kind === 'zip'
                    ? selectedUpdate.version
                      ? `v${selectedUpdate.version}`
                      : '—'
                    : selectedUpdate.detectedVersion
                      ? `v${selectedUpdate.detectedVersion}`
                      : '—'}
                  {selectedUpdate.comparison === 'newer' && (
                    <span className="ml-1 text-green-700">↑</span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase font-bold text-slate-500">
                  {selectedUpdate.kind === 'zip'
                    ? tr(language, 'Files Checked', 'चेक फाइल')
                    : tr(language, 'PE Header', 'PE हेडर')}
                </div>
                <div className="font-bold">
                  {selectedUpdate.kind === 'zip'
                    ? selectedUpdate.checksumVerified
                      ? `${selectedUpdate.checksumCheckedCount} SHA-256 OK`
                      : `${selectedUpdate.fileCount}`
                    : selectedUpdate.peHeaderValid
                      ? 'MZ OK'
                      : 'Invalid'}
                </div>
              </div>
            </div>

            {selectedUpdate.sha256 && (
              <div className="bg-white/80 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-[10px] text-slate-700 break-all">
                <strong className="font-sans">SHA-256:</strong> {selectedUpdate.sha256}
              </div>
            )}

            {selectedUpdate.kind === 'zip' && selectedUpdate.releaseNotes && (
              <div className="text-slate-700">
                <strong>{tr(language, 'Notes:', 'विवरण:')}</strong> {selectedUpdate.releaseNotes}
              </div>
            )}

            {selectedUpdate.errors.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 text-red-800 font-semibold">
                {selectedUpdate.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}

            {selectedUpdate.valid && selectedUpdate.kind === 'zip' && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleInstallVerifiedZipUpdate}
                  disabled={applyingUpdate}
                  data-testid="install-zip-update-btn"
                  className="min-h-[42px] px-4 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {applyingUpdate
                    ? tr(language, 'Backing up & Installing...', 'ब्याकअप र इन्स्टल हुँदैछ...')
                    : isDesktopMode
                      ? tr(language, 'Backup & Install ZIP Update', 'ब्याकअप गरी ZIP अपडेट इन्स्टल')
                      : tr(language, 'How to Install (Desktop App)', 'इन्स्टल तरिका हेर्नुहोस्')}
                </button>
              </div>
            )}

            {selectedUpdate.valid && selectedUpdate.kind === 'exe' && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleLaunchVerifiedExeUpdate}
                  disabled={applyingUpdate}
                  data-testid="launch-exe-update-btn"
                  className="min-h-[42px] px-4 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {applyingUpdate
                    ? tr(language, 'Backing up & Launching...', 'ब्याकअप र इन्स्टलर खुल्दैछ...')
                    : isDesktopMode
                      ? tr(language, 'Backup & Run EXE Installer', 'ब्याकअप गरी EXE इन्स्टलर चलाउनुहोस्')
                      : tr(language, 'Verify Result (Run in Windows)', 'Windows मा इन्स्टल तरिका')}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 leading-relaxed">
          {isDesktopMode
            ? tr(
                language,
                'Updates run 100% offline. Your bills, customers, items, and settings stay untouched in your permanent Windows data folder. ZIP updates also keep a 1-click Rollback copy.',
                'अपडेट १००% अफलाइन चल्छ। तपाईंको बिल, ग्राहक, सामान र सेटिङ सुरक्षित नै रहन्छन्। ZIP अपडेटपछि आवश्यक परे तुरुन्त पुरानो संस्करणमा फर्कन सकिन्छ।',
              )
            : tr(
                language,
                'Note: In a web browser, ZIP and EXE files are really verified (manifest, Zip-Slip protection, PE MZ header & SHA-256 checksum). Direct one-click installation runs inside the installed MY KIRANA BILL Windows Desktop App (.exe).',
                'नोट: वेब ब्राउजरमा ZIP र EXE फाइलको वास्तविक जाँच (SHA-256 र PE हेडर) हुन्छ। सिधै १-क्लिक इन्स्टल गर्न Windows Desktop App (.exe) प्रयोग गर्नुहोस्।',
              )}
        </div>
      </section>

      {/* About Software Card */}
      <section
        data-testid="about-software-card"
        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3 shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <img
              src="./icon-192.png"
              alt="MY KIRANA BILL"
              className="w-11 h-11 rounded-full object-cover bg-white ring-1 ring-green-200 shrink-0"
            />
            <div>
              <h2 className="font-extrabold text-slate-900 text-base">
                {tr(language, 'About', 'सफ्टवेयर विवरण')} — {APP_DISPLAY_NAME}
              </h2>
              <div className="text-xs text-slate-500 font-mono">
                Version v{currentAppVersion} • Offline-First Billing POS
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-green-200 bg-green-50/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-bold uppercase tracking-wider text-green-800">
              {tr(language, 'Created by', 'निर्माता')}
            </div>
            <div className="text-lg font-extrabold text-slate-900">
              Created by {CREATOR_NAME}
            </div>
            <div className="text-sm font-bold text-green-900 font-mono flex items-center gap-1.5">
              <Phone className="w-4 h-4 text-green-700" />
              <a href={`tel:${CREATOR_PHONE}`} className="hover:underline">
                {CREATOR_PHONE}
              </a>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={`tel:${CREATOR_PHONE}`}
              className="min-h-[40px] px-3 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold text-xs inline-flex items-center gap-1.5"
            >
              <Phone className="w-3.5 h-3.5" />
              {tr(language, 'Call', 'कल गर्नुहोस्')}
            </a>
            <a
              href={`https://wa.me/${CREATOR_PHONE_DIGITS}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3 rounded-xl border border-green-700 bg-white hover:bg-green-50 text-green-800 font-bold text-xs inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </a>
            <button
              type="button"
              onClick={handleCopyPhone}
              className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiedPhone
                ? tr(language, 'Copied!', 'कपी भयो!')
                : tr(language, 'Copy Number', 'नम्बर कपी')}
            </button>
          </div>
        </div>

        {/* How to Use Tutorial Video (Real App Screens, 9:16 HD MP4) */}
        <div
          data-testid="promo-video-card"
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-extrabold text-slate-900">
                {tr(
                  language,
                  'How to Use Video Guide (9:16 HD MP4)',
                  'एप कसरी चलाउने? भिडियो गाइड (9:16 HD MP4)',
                )}
              </div>
              <div className="text-xs text-slate-500">
                1080×1920 Full HD • 50s • 2.7 MB • Real App Screens
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowPromoVideo((prev) => !prev)}
                className="min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs inline-flex items-center gap-1.5"
              >
                <PlayCircle className="w-4 h-4 text-green-700" />
                {showPromoVideo
                  ? tr(language, 'Hide Video', 'भिडियो लुकाउनुहोस्')
                  : tr(language, 'Watch Guide', 'भिडियो हेर्नुहोस्')}
              </button>
              <a
                href="/promo/MY-KIRANA-BILL-How-To-Use-HD.mp4"
                download="MY-KIRANA-BILL-How-To-Use-HD.mp4"
                className="min-h-[38px] px-3 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold text-xs inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                {tr(language, 'Download MP4', 'MP4 डाउनलोड')}
              </a>
            </div>
          </div>

          {showPromoVideo && (
            <div className="flex justify-center pt-1">
              <video
                src="/promo/MY-KIRANA-BILL-How-To-Use-HD.mp4"
                controls
                playsInline
                preload="metadata"
                className="w-full max-w-[260px] aspect-[9/16] rounded-xl border border-slate-300 bg-black shadow-sm"
              />
            </div>
          )}
        </div>
      </section>
    </main>
  );
};
