import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Info,
  Printer,
  Save,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { Language, PaperSize, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { saveShopSettings } from '../db/database';
import { exportBackupJson, restoreBackupJson } from '../db/backup';
import { toLocalDateKey } from '../utils/formatters';
import type { AppPage } from '../components/uiHelpers';
import { tr } from '../components/uiHelpers';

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
  const [phone, setPhone] = useState(settings.phone);
  const [panVatNumber, setPanVatNumber] = useState(settings.panVatNumber);
  const [paperSize, setPaperSize] = useState<PaperSize>(settings.printer.paperSize);
  const [defaultLanguage, setDefaultLanguage] = useState<Language>(
    settings.defaultLanguage,
  );
  const [autoPrint, setAutoPrint] = useState(settings.printer.autoPrint);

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

  useEffect(() => {
    setShopNameEn(settings.shopNameEn);
    setShopNameNe(settings.shopNameNe);
    setAddress(settings.address);
    setPhone(settings.phone);
    setPanVatNumber(settings.panVatNumber);
    setPaperSize(settings.printer.paperSize);
    setDefaultLanguage(settings.defaultLanguage);
    setAutoPrint(settings.printer.autoPrint);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const updated: ShopSettings = {
        ...settings,
        shopNameEn: shopNameEn.trim() || 'MY KIRANA STORE',
        shopNameNe: shopNameNe.trim(),
        address: address.trim(),
        phone: phone.trim(),
        panVatNumber: panVatNumber.trim(),
        currency: 'NPR',
        defaultLanguage,
        printer: {
          ...settings.printer,
          paperSize,
          autoPrint,
        },
      };
      const saved = await saveShopSettings(updated);
      onSettingsSaved(saved);
      setLanguage(defaultLanguage);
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

  const handleExportBackup = async () => {
    setBackupMsg(null);
    try {
      const json = await exportBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `my-kirana-bill-backup-${toLocalDateKey()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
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
      const text = await file.text();
      const result = await restoreBackupJson(text, 'merge');
      await onDataRestored();
      setBackupMsg({
        type: 'success',
        message: tr(
          language,
          `Backup restored: ${result.itemsRestored} items synced, ${result.billsRestored} new bills imported, ${result.billsPreserved} existing bills preserved.`,
          `ब्याकअप रिस्टोर भयो: ${result.itemsRestored} सामान, ${result.billsRestored} नयाँ बिल थपिए, ${result.billsPreserved} पुराना बिल सुरक्षित रहे।`,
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
              onChange={(e) => setShopNameEn(e.target.value)}
              placeholder="MY KIRANA STORE"
              className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
              required
            />
          </div>

          <div>
            <label
              htmlFor="shop-name-ne"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
            >
              {tr(language, 'Shop Name (नेपाली)', 'पसलको नाम (नेपाली)')}
            </label>
            <input
              id="shop-name-ne"
              type="text"
              value={shopNameNe}
              onChange={(e) => setShopNameNe(e.target.value)}
              placeholder="किराना पसल"
              className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="shop-address"
            className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
          >
            {tr(language, 'Address', 'ठेगाना')}
          </label>
          <input
            id="shop-address"
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder={tr(language, 'e.g. Kathmandu, Nepal', 'जस्तै: काठमाडौँ, नेपाल')}
            className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none text-base"
          />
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
              onChange={(e) => setPaperSize(e.target.value as PaperSize)}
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
              onChange={(e) => setDefaultLanguage(e.target.value as Language)}
              className="w-full min-h-[46px] px-3 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white font-bold"
            >
              <option value="en">English</option>
              <option value="ne">नेपाली (Nepali)</option>
            </select>
          </div>
        </div>

        {/* Auto-print toggle */}
        <div className="pt-1 flex items-center justify-between gap-4 border-t border-slate-100">
          <div>
            <div className="font-bold text-slate-900 text-sm">
              {tr(language, 'Auto-print receipt after saving bill', 'बिल सुरक्षित भएपछि स्वचालित प्रिन्ट')}
            </div>
            <div className="text-xs text-slate-500">
              {tr(
                language,
                'Turn ON to print immediately after completing a bill.',
                'बिल पूरा हुनेबित्तिकै प्रिन्ट गर्न अन गर्नुहोस्।',
              )}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoPrint}
            onClick={() => setAutoPrint((prev) => !prev)}
            className={`min-w-[60px] h-8 rounded-full p-1 transition-colors flex items-center ${
              autoPrint ? 'bg-green-700 justify-end' : 'bg-slate-300 justify-start'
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

      {/* Data Backup & Restore Section */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-green-100 text-green-800 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-bold text-slate-900 text-base">
              {tr(language, 'Data Backup & Restore (Offline JSON)', 'डेटा ब्याकअप र रिस्टोर (अफलाइन JSON)')}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {tr(
                language,
                'Save all your items, bills, and shop settings to a JSON file. Restoring merges bills safely and NEVER deletes existing bills.',
                'आफ्ना सबै सामान, बिल र सेटिङ JSON फाइलमा सुरक्षित राख्नुहोस्। रिस्टोर गर्दा पुराना बिल कहिल्यै मेटिँदैनन्।',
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleExportBackup}
            data-testid="export-backup-btn"
            className="min-h-[48px] px-4 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
          >
            <Download className="w-5 h-5" />
            {tr(language, 'Download JSON Backup', 'JSON ब्याकअप डाउनलोड गर्नुहोस्')}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={restoring}
            data-testid="restore-backup-btn"
            className="min-h-[48px] px-4 rounded-xl border-2 border-green-700 bg-white hover:bg-green-50 disabled:opacity-60 text-green-800 font-bold text-sm inline-flex items-center justify-center gap-2"
          >
            <Upload className="w-5 h-5" />
            {restoring
              ? tr(language, 'Restoring...', 'रिस्टोर हुँदैछ...')
              : tr(language, 'Restore from JSON Backup', 'JSON ब्याकअप रिस्टोर गर्नुहोस्')}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleRestoreFileChange}
            className="hidden"
          />
        </div>
      </section>
    </main>
  );
};
