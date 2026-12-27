import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileDown,
  MessageCircle,
  PlusCircle,
  Printer,
  X,
} from 'lucide-react';
import type { Bill, PaperSize, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { printBill } from '../printer/printerService';
import {
  buildWhatsAppBillText,
  renderBillImageBlob,
  renderBillPdfBlob,
} from '../utils/receiptImageGenerator';
import { ReceiptView } from './ReceiptView';
import { tr } from './uiHelpers';

interface BillReceiptModalProps {
  bill: Bill;
  settings: ShopSettings;
  onClose: () => void;
  /** Shown after creating a new bill so user can start next bill immediately */
  isNewBillSuccess?: boolean;
  onStartNewBill?: () => void;
  initialPrintFeedback?: { type: 'success' | 'error'; message: string } | null;
}

interface KiranaDesktopExternalBridge {
  isDesktop?: boolean;
  openExternalUrl?: (url: string) => Promise<{ ok: boolean; error?: string }>;
}

function getDesktopExternalBridge(): KiranaDesktopExternalBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { kiranaDesktop?: KiranaDesktopExternalBridge })
    .kiranaDesktop;
  return bridge && bridge.isDesktop ? bridge : null;
}

export function formatWhatsAppPhone(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00977') || digits.startsWith('0091')) {
    return digits.slice(2);
  }
  if (digits.startsWith('977') && digits.length >= 12) {
    return digits;
  }
  if (digits.startsWith('91') && digits.length === 12) {
    return digits;
  }
  if (digits.length === 10 && digits.startsWith('9')) {
    return `977${digits}`;
  }
  return digits;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function openWhatsAppExternalUrl(url: string): Promise<boolean> {
  const desktop = getDesktopExternalBridge();
  if (desktop?.openExternalUrl) {
    try {
      const res = await desktop.openExternalUrl(url);
      if (res?.ok) {
        return true;
      }
    } catch {
      // fall through to anchor fallback (handled by Electron setWindowOpenHandler)
    }
  }

  try {
    const cap = (window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    }).Capacitor;
    if (cap?.isNativePlatform?.()) {
      window.location.assign(url);
      return true;
    }
  } catch {
    // ignore native check
  }

  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return true;
}

export async function shareBillDirectToWhatsApp(
  bill: Bill,
  settings: ShopSettings,
  paperSize: PaperSize,
  language: 'en' | 'ne',
): Promise<{ type: 'success' | 'error'; message: string } | null> {
  const isA4Selected = paperSize === 'A4';
  const effectiveSettings: ShopSettings = {
    ...settings,
    printer: { ...settings.printer, paperSize },
  };
  const formatLabel = isA4Selected ? 'A4' : paperSize;
  const textBody = buildWhatsAppBillText(bill, effectiveSettings, paperSize);
  const isPdfShare = isA4Selected;
  const filename = isPdfShare
    ? `Bill-${bill.billNumber}-A4.pdf`
    : `Bill-${bill.billNumber}-${formatLabel}.png`;
  const mimeType = isPdfShare ? 'application/pdf' : 'image/png';

  const phone = formatWhatsAppPhone(bill.customerPhone);
  const encodedText = encodeURIComponent(textBody);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;

  const isElectronDesktop = Boolean(getDesktopExternalBridge()?.isDesktop);

  // Check synchronously inside click gesture whether OS native file sharing is supported (Android/iOS browsers)
  let supportsFileShare = false;
  if (
    !isElectronDesktop &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  ) {
    try {
      const probe = new File(['k'], filename, { type: mimeType });
      supportsFileShare = navigator.canShare({ files: [probe] });
    } catch {
      supportsFileShare = false;
    }
  }

  try {
    // 1. Mobile browsers with native file-share support: send real PDF/PNG + bill text directly
    if (supportsFileShare) {
      const blob = isPdfShare
        ? await renderBillPdfBlob(bill, effectiveSettings, 'A4')
        : await renderBillImageBlob(bill, effectiveSettings, paperSize);
      if (blob) {
        try {
          const file = new File([blob], filename, { type: mimeType });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: `Bill #${bill.billNumber} (${formatLabel})`,
              text: textBody,
              files: [file],
            });
            return {
              type: 'success',
              message: tr(
                language,
                isPdfShare ? 'A4 PDF bill shared on WhatsApp!' : `${formatLabel} bill image shared!`,
                isPdfShare ? 'A4 PDF बिल WhatsApp मा सेयर भयो!' : `${formatLabel} बिल फोटो सेयर भयो!`,
              ),
            };
          }
        } catch (shareErr) {
          if (shareErr instanceof Error && shareErr.name === 'AbortError') {
            return null;
          }
          // Non-abort share failure falls back cleanly to opening WhatsApp directly below
        }
      }
    }

    // 2. Windows Desktop (.exe), PC Browsers & APK fallback:
    // Open WhatsApp directly with customer number + full itemized bill text WITHOUT unwanted PDF download!
    // (Save A4 PDF / Save PNG button remains right beside WhatsApp if user ever wants the file.)
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(textBody).catch(() => {});
    }

    const opened = await openWhatsAppExternalUrl(waUrl);
    if (!opened) {
      return {
        type: 'error',
        message: tr(
          language,
          'Could not open WhatsApp. Please use Copy Bill.',
          'WhatsApp खोल्न सकिएन। बिल कपी गर्नुहोस्।',
        ),
      };
    }

    return {
      type: 'success',
      message: phone
        ? tr(
            language,
            `Opening WhatsApp for ${bill.customerName || phone} with full bill!`,
            `${bill.customerName || phone} को WhatsApp मा पूरा बिल खुल्दैछ!`,
          )
        : tr(
            language,
            `Opening WhatsApp with ${formatLabel} bill! (Copied too for quick paste)`,
            `${formatLabel} बिलसहित WhatsApp खुल्दैछ! (कपी पनि भयो)`,
          ),
    };
  } catch {
    return {
      type: 'error',
      message: tr(
        language,
        'Could not open WhatsApp. Please use Copy Bill.',
        'WhatsApp खोल्न सकिएन। बिल कपी गर्नुहोस्।',
      ),
    };
  }
}

export const BillReceiptModal: React.FC<BillReceiptModalProps> = ({
  bill,
  settings,
  onClose,
  isNewBillSuccess = false,
  onStartNewBill,
  initialPrintFeedback = null,
}) => {
  const { language } = useI18n();
  const [printing, setPrinting] = useState(false);
  const [sharingWa, setSharingWa] = useState(false);
  const defaultThermalSize: PaperSize =
    settings.printer.paperSize === '80mm' ? '80mm' : '58mm';
  const [paperSize, setPaperSize] = useState<PaperSize>(settings.printer.paperSize || '58mm');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(initialPrintFeedback);

  const isA4Selected = paperSize === 'A4';

  const effectiveSettings: ShopSettings = {
    ...settings,
    printer: { ...settings.printer, paperSize },
  };

  const handlePrintConfigured = async () => {
    setPrinting(true);
    setFeedback(null);
    try {
      const result = await printBill(bill, effectiveSettings);
      setFeedback({
        type: result.success ? 'success' : 'error',
        message: result.message,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : tr(language, 'Printing failed.', 'प्रिन्ट असफल भयो।'),
      });
    } finally {
      setPrinting(false);
    }
  };

  const handleBrowserPrintPdf = async () => {
    setPrinting(true);
    setFeedback(null);
    try {
      const browserSettings: ShopSettings = {
        ...effectiveSettings,
        printer: {
          ...effectiveSettings.printer,
          connectionType: 'browser',
        },
      };
      const result = await printBill(bill, browserSettings);
      setFeedback({
        type: result.success ? 'success' : 'error',
        message: result.message,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : tr(language, 'Browser print failed.', 'ब्राउजर प्रिन्ट असफल भयो।'),
      });
    } finally {
      setPrinting(false);
    }
  };

  const handleSendWhatsApp = async () => {
    setSharingWa(true);
    setFeedback(null);
    try {
      const result = await shareBillDirectToWhatsApp(bill, settings, paperSize, language);
      if (result) {
        setFeedback(result);
      }
    } finally {
      setSharingWa(false);
    }
  };

  const handleDownloadBillFile = async () => {
    setSharingWa(true);
    const formatLabel = isA4Selected ? 'A4' : paperSize;
    const isPdf = isA4Selected;
    const filename = isPdf
      ? `Bill-${bill.billNumber}-A4.pdf`
      : `Bill-${bill.billNumber}-${formatLabel}.png`;
    try {
      const blob = isPdf
        ? await renderBillPdfBlob(bill, effectiveSettings, 'A4')
        : await renderBillImageBlob(bill, effectiveSettings, paperSize);
      if (!blob) {
        setFeedback({
          type: 'error',
          message: tr(
            language,
            'Could not create bill file in this browser.',
            'यस ब्राउजरमा बिल फाइल बनाउन सकिएन।',
          ),
        });
        return;
      }
      triggerBlobDownload(blob, filename);
      setFeedback({
        type: 'success',
        message: tr(
          language,
          `Saved ${filename}! Ready to send on WhatsApp.`,
          `${filename} डाउनलोड भयो! अब WhatsApp मा पठाउन सक्नुहुन्छ।`,
        ),
      });
    } finally {
      setSharingWa(false);
    }
  };

  const handleCopyBillText = async () => {
    const text = buildWhatsAppBillText(bill, effectiveSettings, paperSize);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setFeedback({
        type: 'success',
        message: tr(
          language,
          `${isA4Selected ? 'A4' : paperSize} bill copied! Paste it in WhatsApp.`,
          `${isA4Selected ? 'A4' : paperSize} बिल कपी भयो! WhatsApp मा पेस्ट गर्नुहोस्।`,
        ),
      });
    } catch {
      setFeedback({
        type: 'error',
        message: tr(language, 'Could not copy bill text.', 'बिल कपी गर्न सकिएन।'),
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={tr(language, 'Bill Receipt', 'बिल रसिद')}
    >
      <div
        className={`bg-white w-full rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 max-h-[94vh] flex flex-col overflow-hidden ${
          paperSize === 'A4' ? 'sm:max-w-3xl' : 'sm:max-w-lg'
        }`}
      >
        {/* Modal Header (hidden in print) */}
        <div className="no-print flex items-center justify-between px-4 py-3.5 border-b border-slate-200 bg-green-50">
          <div className="flex items-center gap-2">
            {isNewBillSuccess && (
              <CheckCircle2 className="w-6 h-6 text-green-700 shrink-0" />
            )}
            <div>
              <h2 className="font-bold text-slate-900 text-base sm:text-lg">
                {isNewBillSuccess
                  ? tr(language, `Bill #${bill.billNumber} Saved!`, `बिल #${bill.billNumber} सुरक्षित भयो!`)
                  : tr(language, `Bill #${bill.billNumber}`, `बिल #${bill.billNumber}`)}
              </h2>
              <p className="text-xs text-slate-600">
                {tr(
                  language,
                  paperSize === 'A4' ? 'A4 Full Page Invoice' : `Thermal Receipt (${paperSize})`,
                  paperSize === 'A4' ? 'A4 पूरा पेज बिल' : `थर्मल रसिद (${paperSize})`,
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(language, 'Close', 'बन्द गर्नुहोस्')}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-white hover:text-slate-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Receipt Body */}
        <div className="p-4 overflow-y-auto bg-slate-50 flex-1">
          <div className="no-print flex flex-wrap gap-2 mb-3">
            {(['58mm', '80mm', 'A4'] as PaperSize[]).map((size) => (
              <button
                key={size}
                type="button"
                data-testid={`receipt-paper-${size}`}
                onClick={() => setPaperSize(size)}
                className={`px-3 py-1 rounded-full text-xs font-bold border ${
                  paperSize === size
                    ? 'bg-green-700 border-green-700 text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {size === 'A4' ? 'A4 Full Page' : size}
              </button>
            ))}
          </div>

          {feedback && (
            <div
              role="status"
              className={`no-print mb-3 px-3 py-2.5 rounded-xl text-sm font-medium border ${
                feedback.type === 'success'
                  ? 'bg-green-50 text-green-800 border-green-200'
                  : 'bg-red-50 text-red-800 border-red-200'
              }`}
            >
              {feedback.message}
            </div>
          )}

          <div className="overflow-x-auto">
            <ReceiptView
              bill={bill}
              settings={effectiveSettings}
              paperSize={paperSize}
              printable={true}
            />
          </div>
        </div>

        {/* Modal Actions (hidden in print) */}
        <div className="no-print p-4 border-t border-slate-200 bg-white space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handlePrintConfigured}
              disabled={printing}
              className="min-h-[46px] px-4 rounded-xl bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:opacity-60 text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2"
            >
              <Printer className="w-5 h-5" />
              {isNewBillSuccess
                ? tr(language, 'Print Receipt', 'रसिद प्रिन्ट गर्नुहोस्')
                : tr(language, 'Reprint Bill', 'बिल पुन: प्रिन्ट गर्नुहोस्')}
            </button>

            <button
              type="button"
              onClick={handleBrowserPrintPdf}
              disabled={printing}
              className="min-h-[46px] px-4 rounded-xl border-2 border-green-700 bg-white hover:bg-green-50 active:bg-green-100 disabled:opacity-60 text-green-800 font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2"
            >
              <FileDown className="w-5 h-5" />
              {tr(language, 'Print / Save PDF', 'प्रिन्ट / PDF सुरक्षित')}
            </button>
          </div>

          {/* WhatsApp Format Selection (A4 Size vs Thermal 58mm/80mm) */}
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-950">
                {tr(language, 'WhatsApp Bill Format:', 'WhatsApp बिल साइज छान्नुहोस्:')}
              </span>
              <div className="inline-flex rounded-lg bg-white border border-emerald-200 p-0.5 gap-1">
                <button
                  type="button"
                  data-testid="whatsapp-format-A4"
                  onClick={() => setPaperSize('A4')}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                    isA4Selected
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-700 hover:bg-emerald-50'
                  }`}
                >
                  {tr(language, 'A4 PDF Bill', 'A4 PDF बिल')}
                </button>
                <button
                  type="button"
                  data-testid="whatsapp-format-thermal"
                  onClick={() => setPaperSize(defaultThermalSize)}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                    !isA4Selected
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-700 hover:bg-emerald-50'
                  }`}
                >
                  {tr(language, `Thermal (${isA4Selected ? defaultThermalSize : paperSize})`, `थर्मल (${isA4Selected ? defaultThermalSize : paperSize})`)}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={handleSendWhatsApp}
                disabled={sharingWa}
                data-testid="receipt-whatsapp-btn"
                className="sm:col-span-2 min-h-[44px] px-4 rounded-xl bg-[#25D366] hover:brightness-95 disabled:opacity-60 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-5 h-5" />
                {isA4Selected
                  ? tr(language, 'Send A4 PDF on WhatsApp', 'A4 PDF WhatsApp मा पठाउनुहोस्')
                  : tr(language, `Send ${paperSize} Bill on WhatsApp`, `${paperSize} बिल WhatsApp मा पठाउनुहोस्`)}
              </button>

              <button
                type="button"
                onClick={handleDownloadBillFile}
                disabled={sharingWa}
                data-testid="receipt-download-image-btn"
                className="min-h-[44px] px-3 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100/60 text-emerald-900 font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                {isA4Selected
                  ? tr(language, 'Save A4 PDF', 'A4 PDF सेभ')
                  : tr(language, 'Save PNG', 'फोटो सेभ')}
              </button>

              <button
                type="button"
                onClick={handleCopyBillText}
                data-testid="receipt-copy-btn"
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"
              >
                <Copy className="w-4 h-4" />
                {tr(language, 'Copy Bill', 'बिल कपी')}
              </button>
            </div>
          </div>

          {isNewBillSuccess && onStartNewBill ? (
            <button
              type="button"
              onClick={onStartNewBill}
              className="w-full min-h-[46px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-base inline-flex items-center justify-center gap-2"
            >
              <PlusCircle className="w-5 h-5" />
              {tr(language, 'Start New Bill', 'नयाँ बिल सुरु गर्नुहोस्')}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-sm"
            >
              {tr(language, 'Close', 'बन्द गर्नुहोस्')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
