import React, { useEffect, useMemo, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Globe,
  Info,
  Printer,
  RefreshCw,
  Save,
  Settings,
  Unplug,
  Wifi,
} from 'lucide-react';
import type { PaperSize, PrinterConnectionType, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { saveShopSettings } from '../db/database';
import { createSampleTestBill } from '../printer/receiptFormatter';
import {
  connectBluetoothPrinter,
  disconnectBluetoothPrinter,
  getPlatformPrintCapabilities,
  getPrinterConnectionStatus,
  listBluetoothPrinters,
  testPrint,
  type BluetoothPrinterDevice,
} from '../printer/printerService';
import { ReceiptView } from '../components/ReceiptView';
import type { AppPage } from '../components/uiHelpers';
import { tr } from '../components/uiHelpers';

interface PrinterSettingsPageProps {
  settings: ShopSettings;
  onSettingsSaved: (updated: ShopSettings) => void;
  onNavigate: (page: AppPage) => void;
}

export const PrinterSettingsPage: React.FC<PrinterSettingsPageProps> = ({
  settings,
  onSettingsSaved,
  onNavigate,
}) => {
  const { language } = useI18n();
  const capabilities = useMemo(() => getPlatformPrintCapabilities(), []);

  const [paperSize, setPaperSize] = useState<PaperSize>(settings.printer.paperSize);
  const [connectionType, setConnectionType] = useState<PrinterConnectionType>(
    settings.printer.connectionType,
  );
  const [bluetoothAddress, setBluetoothAddress] = useState(
    settings.printer.bluetoothAddress ?? '',
  );
  const [bluetoothName, setBluetoothName] = useState(
    settings.printer.bluetoothName ?? '',
  );
  const [networkHost, setNetworkHost] = useState(settings.printer.networkHost ?? '');
  const [networkPort, setNetworkPort] = useState(
    String(settings.printer.networkPort ?? 9100),
  );
  const [autoPrint, setAutoPrint] = useState(settings.printer.autoPrint);

  const [btDevices, setBtDevices] = useState<BluetoothPrinterDevice[]>([]);
  const [btStatus, setBtStatus] = useState<{
    connected: boolean;
    address?: string;
    name?: string;
  }>({ connected: false });
  const [btLoading, setBtLoading] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setPaperSize(settings.printer.paperSize);
    setConnectionType(settings.printer.connectionType);
    setBluetoothAddress(settings.printer.bluetoothAddress ?? '');
    setBluetoothName(settings.printer.bluetoothName ?? '');
    setNetworkHost(settings.printer.networkHost ?? '');
    setNetworkPort(String(settings.printer.networkPort ?? 9100));
    setAutoPrint(settings.printer.autoPrint);
  }, [settings]);

  useEffect(() => {
    if (capabilities.supportsBluetoothDirect) {
      getPrinterConnectionStatus()
        .then(setBtStatus)
        .catch(() => setBtStatus({ connected: false }));
    }
  }, [capabilities.supportsBluetoothDirect]);

  const draftSettings: ShopSettings = useMemo(() => {
    const parsedPort = Number.parseInt(networkPort, 10);
    return {
      ...settings,
      printer: {
        paperSize,
        connectionType,
        bluetoothAddress: bluetoothAddress.trim() || undefined,
        bluetoothName: bluetoothName.trim() || undefined,
        networkHost: networkHost.trim() || undefined,
        networkPort: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 9100,
        autoPrint,
      },
    };
  }, [
    settings,
    paperSize,
    connectionType,
    bluetoothAddress,
    bluetoothName,
    networkHost,
    networkPort,
    autoPrint,
  ]);

  const sampleBill = useMemo(
    () => createSampleTestBill(draftSettings),
    [draftSettings],
  );

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveShopSettings(draftSettings);
      onSettingsSaved(saved);
      setFeedback({
        type: 'success',
        message: tr(language, 'Printer settings saved.', 'प्रिन्टर सेटिङ सुरक्षित भयो।'),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(language, 'Failed to save printer settings.', 'प्रिन्टर सेटिङ सुरक्षित गर्न सकिएन।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleScanBluetooth = async () => {
    setBtLoading(true);
    setFeedback(null);
    try {
      const devices = await listBluetoothPrinters();
      setBtDevices(devices);
      if (devices.length === 0) {
        setFeedback({
          type: 'error',
          message: tr(
            language,
            'No paired Bluetooth devices found. Pair your thermal printer in Android Bluetooth settings first.',
            'कुनै पेयर गरिएको ब्लुटुथ प्रिन्टर भेटिएन। पहिले मोबाइलको ब्लुटुथ सेटिङमा प्रिन्टर पेयर गर्नुहोस्।',
          ),
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(language, 'Could not list Bluetooth printers.', 'ब्लुटुथ प्रिन्टर खोज्न सकिएन।'),
      });
    } finally {
      setBtLoading(false);
    }
  };

  const handleConnectBluetooth = async (device: BluetoothPrinterDevice) => {
    setBtLoading(true);
    setFeedback(null);
    try {
      const res = await connectBluetoothPrinter(device.address);
      setBtStatus(res);
      setBluetoothAddress(device.address);
      setBluetoothName(device.name);
      const updated: ShopSettings = {
        ...draftSettings,
        printer: {
          ...draftSettings.printer,
          connectionType: 'bluetooth',
          bluetoothAddress: device.address,
          bluetoothName: device.name,
        },
      };
      const saved = await saveShopSettings(updated);
      onSettingsSaved(saved);
      setFeedback({
        type: 'success',
        message: tr(
          language,
          `Connected to ${device.name} (${device.address}).`,
          `${device.name} (${device.address}) मा जडान भयो।`,
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(language, 'Bluetooth connection failed.', 'ब्लुटुथ जडान असफल भयो।'),
      });
    } finally {
      setBtLoading(false);
    }
  };

  const handleDisconnectBluetooth = async () => {
    setBtLoading(true);
    try {
      await disconnectBluetoothPrinter();
      setBtStatus({ connected: false });
      setFeedback({
        type: 'success',
        message: tr(language, 'Disconnected Bluetooth printer.', 'ब्लुटुथ प्रिन्टर विच्छेद भयो।'),
      });
    } finally {
      setBtLoading(false);
    }
  };

  const handleTestPrint = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const saved = await saveShopSettings(draftSettings);
      onSettingsSaved(saved);
      const res = await testPrint(saved);
      setFeedback({
        type: res.success ? 'success' : 'error',
        message: res.message,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : tr(language, 'Test print failed.', 'परीक्षण प्रिन्ट असफल भयो।'),
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-3 sm:px-4 py-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {tr(language, 'Printer Settings', 'प्रिन्टर सेटिङ')}
          </h1>
          <p className="text-sm text-slate-600">
            {tr(
              language,
              'Configure 58mm / 80mm thermal receipts & printing mode',
              '५८mm / ८०mm थर्मल रसिद र प्रिन्टर मोड सेट गर्नुहोस्',
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('shop-settings')}
          className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-green-50 text-slate-800 font-bold text-sm inline-flex items-center gap-2"
        >
          <Settings className="w-4 h-4 text-green-700" />
          {tr(language, 'Shop Settings', 'पसल सेटिङ')}
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-xl text-sm font-semibold border flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-green-50 text-green-900 border-green-200'
              : 'bg-red-50 text-red-900 border-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" />
          ) : (
            <Info className="w-5 h-5 text-red-600 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Printer Controls */}
        <div className="lg:col-span-7 space-y-4">
          {/* Paper Size Selector */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h2 className="font-bold text-slate-900 text-base">
              {tr(language, 'Receipt Paper Size', 'रसिद कागजको साइज')}
            </h2>
            <div className="grid grid-cols-3 gap-2.5">
              {(['58mm', '80mm', 'A4'] as PaperSize[]).map((size) => {
                const active = paperSize === size;
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setPaperSize(size)}
                    data-testid={`paper-size-${size}`}
                    className={`min-h-[64px] p-3 rounded-xl border-2 text-left ${
                      active
                        ? 'bg-green-50 border-green-700 text-green-900'
                        : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="font-extrabold text-base">{size}</div>
                    <div className="text-[11px] text-slate-600">
                      {size === '58mm'
                        ? tr(language, 'Compact thermal', 'सानो थर्मल रोल')
                        : size === '80mm'
                          ? tr(language, 'Wide thermal', 'चौडा थर्मल रोल')
                          : tr(language, 'Full page invoice', 'पूरा पेज बिल / PDF')}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Connection Type */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h2 className="font-bold text-slate-900 text-base">
              {tr(language, 'Printer Connection Mode', 'प्रिन्टर जडान विधि')}
            </h2>

            <div className="space-y-2.5">
              {/* Browser Print / PDF */}
              <button
                type="button"
                onClick={() => setConnectionType('browser')}
                data-testid="conn-browser"
                className={`w-full p-3.5 rounded-xl border-2 text-left flex items-start gap-3 ${
                  connectionType === 'browser'
                    ? 'bg-green-50 border-green-700'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <Globe className="w-5 h-5 text-green-700 mt-0.5 shrink-0" />
                <div>
                  <div className="font-bold text-slate-900">
                    {tr(language, 'Browser Print / PDF (Recommended on Web)', 'ब्राउजर प्रिन्ट / PDF (वेबमा उत्तम)')}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {tr(
                      language,
                      'Works on desktop & mobile browsers with USB/OS thermal printers or Save as PDF.',
                      'USB/OS थर्मल प्रिन्टर वा PDF सुरक्षित गर्न सबै ब्राउजरमा चल्छ।',
                    )}
                  </div>
                </div>
              </button>

              {/* Bluetooth ESC/POS */}
              <button
                type="button"
                onClick={() => setConnectionType('bluetooth')}
                data-testid="conn-bluetooth"
                className={`w-full p-3.5 rounded-xl border-2 text-left flex items-start gap-3 ${
                  connectionType === 'bluetooth'
                    ? 'bg-green-50 border-green-700'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <Bluetooth className="w-5 h-5 text-green-700 mt-0.5 shrink-0" />
                <div>
                  <div className="font-bold text-slate-900">
                    {tr(language, 'Bluetooth ESC/POS (Android APK)', 'ब्लुटुथ ESC/POS (Android APK)')}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {tr(
                      language,
                      'Direct Bluetooth SPP thermal printing with full Nepali Unicode raster support in the Android app.',
                      'Android एपबाट नेपाली युनिकोड सहित सिधै ब्लुटुथ थर्मल प्रिन्ट।',
                    )}
                  </div>
                </div>
              </button>

              {/* Network LAN */}
              <button
                type="button"
                onClick={() => setConnectionType('network')}
                data-testid="conn-network"
                className={`w-full p-3.5 rounded-xl border-2 text-left flex items-start gap-3 ${
                  connectionType === 'network'
                    ? 'bg-green-50 border-green-700'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <Wifi className="w-5 h-5 text-green-700 mt-0.5 shrink-0" />
                <div>
                  <div className="font-bold text-slate-900">
                    {tr(language, 'Network Thermal Printer (LAN HTTP Bridge)', 'नेटवर्क थर्मल प्रिन्टर (LAN HTTP)')}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {tr(
                      language,
                      'Sends ESC/POS payload to a local shop print relay on Wi-Fi / LAN.',
                      'स्थानीय Wi-Fi / LAN प्रिन्ट रिलेमा सिधै रसिद पठाउँछ।',
                    )}
                  </div>
                </div>
              </button>
            </div>

            {/* Mode-Specific Panel: Bluetooth */}
            {connectionType === 'bluetooth' && (
              <div className="mt-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                {!capabilities.supportsBluetoothDirect ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm space-y-1">
                    <div className="font-bold">
                      {tr(
                        language,
                        'Web Browser Notice',
                        'वेब ब्राउजर जानकारी',
                      )}
                    </div>
                    <p>
                      {language === 'ne'
                        ? capabilities.browserBluetoothNoteNe
                        : capabilities.browserBluetoothNoteEn}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm">
                        <span className="font-semibold text-slate-700">
                          {tr(language, 'Status:', 'अवस्था:')}{' '}
                        </span>
                        <span
                          className={`font-bold ${
                            btStatus.connected ? 'text-green-700' : 'text-slate-600'
                          }`}
                        >
                          {btStatus.connected
                            ? `${tr(language, 'Connected', 'जडित')} (${btStatus.name || btStatus.address})`
                            : bluetoothName || bluetoothAddress
                              ? `${tr(language, 'Saved', 'सुरक्षित')}: ${bluetoothName || bluetoothAddress}`
                              : tr(language, 'Not connected', 'जडान छैन')}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleScanBluetooth}
                          disabled={btLoading}
                          className="min-h-[40px] px-3 rounded-lg bg-green-700 text-white font-bold text-xs inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className="w-4 h-4" />
                          {tr(language, 'Scan Paired Printers', 'पेयर प्रिन्टर खोज्नुहोस्')}
                        </button>
                        {btStatus.connected && (
                          <button
                            type="button"
                            onClick={handleDisconnectBluetooth}
                            disabled={btLoading}
                            className="min-h-[40px] px-3 rounded-lg border border-red-300 bg-white text-red-700 font-bold text-xs inline-flex items-center gap-1"
                          >
                            <Unplug className="w-4 h-4" />
                            {tr(language, 'Disconnect', 'विच्छेद')}
                          </button>
                        )}
                      </div>
                    </div>

                    {btDevices.length > 0 && (
                      <div className="space-y-1.5">
                        {btDevices.map((dev) => (
                          <div
                            key={dev.address}
                            className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                          >
                            <div>
                              <div className="font-bold text-sm text-slate-900">
                                {dev.name}
                              </div>
                              <div className="text-xs text-slate-500 font-mono">
                                {dev.address}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleConnectBluetooth(dev)}
                              disabled={btLoading}
                              className="min-h-[38px] px-3 rounded-lg bg-green-700 text-white font-bold text-xs"
                            >
                              {tr(language, 'Connect', 'जडान गर्नुहोस्')}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Mode-Specific Panel: Network */}
            {connectionType === 'network' && (
              <div className="mt-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="printer-net-host"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    {tr(language, 'Printer Bridge Host / IP', 'प्रिन्टर होस्ट / IP')}
                  </label>
                  <input
                    id="printer-net-host"
                    type="text"
                    value={networkHost}
                    onChange={(e) => setNetworkHost(e.target.value)}
                    placeholder="192.168.1.100"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="printer-net-port"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    {tr(language, 'Port', 'पोर्ट')}
                  </label>
                  <input
                    id="printer-net-port"
                    type="number"
                    value={networkPort}
                    onChange={(e) => setNetworkPort(e.target.value)}
                    placeholder="9100"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-sm"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Auto-print Toggle */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-4">
            <div>
              <div className="font-bold text-slate-900">
                {tr(
                  language,
                  'Auto-print after bill creation',
                  'बिल बनेपछि स्वचालित प्रिन्ट',
                )}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                {tr(
                  language,
                  'Automatically send receipt to printer when Save Bill is tapped.',
                  'बिल सुरक्षित गर्नेबित्तिकै स्वतः रसिद प्रिन्ट गर्नुहोस्।',
                )}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoPrint}
              onClick={() => setAutoPrint((prev) => !prev)}
              data-testid="autoprint-toggle"
              className={`min-w-[64px] h-9 rounded-full p-1 transition-colors flex items-center ${
                autoPrint ? 'bg-green-700 justify-end' : 'bg-slate-300 justify-start'
              }`}
            >
              <span className="w-7 h-7 rounded-full bg-white shadow-xs block" />
            </button>
          </section>

          {/* Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              data-testid="save-printer-settings-btn"
              className="min-h-[52px] px-4 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold text-base inline-flex items-center justify-center gap-2"
            >
              <Save className="w-5 h-5" />
              {saving
                ? tr(language, 'Saving...', 'सुरक्षित हुँदैछ...')
                : tr(language, 'Save Printer Settings', 'प्रिन्टर सेटिङ सुरक्षित गर्नुहोस्')}
            </button>

            <button
              type="button"
              onClick={handleTestPrint}
              disabled={testing}
              data-testid="test-printer-btn"
              className="min-h-[52px] px-4 rounded-xl border-2 border-green-700 bg-white hover:bg-green-50 disabled:opacity-60 text-green-800 font-bold text-base inline-flex items-center justify-center gap-2"
            >
              <Printer className="w-5 h-5" />
              {testing
                ? tr(language, 'Testing...', 'परीक्षण हुँदैछ...')
                : tr(language, 'Test Printer', 'प्रिन्टर परीक्षण गर्नुहोस्')}
            </button>
          </div>
        </div>

        {/* Right: Live Print Preview */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-900 text-base">
              {tr(language, 'Live Receipt Preview', 'रसिद पूर्वावलोकन')}
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-green-100 text-green-800 text-xs font-bold">
              {paperSize}
            </span>
          </div>
          <div className="p-4 rounded-xl bg-slate-100 border border-slate-200">
            <ReceiptView
              bill={sampleBill}
              settings={draftSettings}
              paperSize={paperSize}
              printable={true}
            />
          </div>
          <p className="text-xs text-slate-500 text-center">
            {tr(
              language,
              'Sample preview only (not saved to sales history).',
              'यो नमुना पूर्वावलोकन मात्र हो (बिक्री इतिहासमा सुरक्षित हुँदैन)।',
            )}
          </p>
        </section>
      </div>
    </main>
  );
};
