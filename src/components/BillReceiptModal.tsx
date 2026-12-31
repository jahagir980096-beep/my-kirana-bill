import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileDown,
  MessageCircle,
  Pencil,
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
  onEditBill?: (bill: Bill) => void;
  initialPrintFeedback?: { type: 'success' | 'error'; message: string } | null;
}

interface KiranaDesktopExternalBridge {
  isDesktop?: boolean;
  openExternalUrl?: (url: string) => Promise<{ ok: boolean; error?: string }>;
  copyImageToClipboard?: (dataUrl: string) => Promise<{ ok: boolean; error?: string }>;
}

function getDesktopExternalBridge(): KiranaDesktopExternalBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { kiranaDesktop?: KiranaDesktopExternalBridge })
    .kiranaDesktop;
  return bridge && bridge.isDesktop ? bridge : null;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image blob.'));
    reader.readAsDataURL(blob);
  });
}

async function copyImageBlobToClipboard(blob: Blob): Promise<boolean> {
  const desktop = getDesktopExternalBridge();
  if (desktop?.copyImageToClipboard) {
    try {
      const dataUrl = await blobToDataUrl(blob);
      if (dataUrl.startsWith('data:image/png;base64,')) {
        const res = await desktop.copyImageToClipboard(dataUrl);
        if (res?.ok) {
          return true;
        }
      }
    } catch {
      // fall through to browser Clipboard API
    }
  }

  if (
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  ) {
    try {
      const item = new ClipboardItem({ 'image/png': blob });
      await navigator.clipboard.write([item]);
      return true;
    } catch {
      return false;
    }
  }

  return false;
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
  const filename = `Bill-${bill.billNumber}-${formatLabel}.png`;
  const mimeType = 'image/png';

  const phone = formatWhatsAppPhone(bill.customerPhone);
  // Open WhatsApp chat cleanly WITHOUT ?text=... so plain text is never sent instead of the bill image.
  const waUrl = phone ? `https://wa.me/${phone}` : 'https://wa.me/';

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
    const blob = await renderBillImageBlob(bill, effectiveSettings, paperSize);
    if (!blob) {
      return {
        type: 'error',
        message: tr(
          language,
          'Could not create bill photo in this browser. Please try Download PNG or Copy.',
          'यस ब्राउजरमा बिल फोटो बनाउन सकिएन। कृपया फोटो डाउनलोड वा कपी गर्नुहोस्।',
        ),
      };
    }

    // 1. Mobile browsers with native file-share support: send ONLY the exact PNG bill image directly
    if (supportsFileShare) {
      try {
        const file = new File([blob], filename, { type: mimeType });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `Bill #${bill.billNumber} (${formatLabel})`,
            files: [file],
          });
          return {
            type: 'success',
            message: tr(
              language,
              `${formatLabel} bill photo shared on WhatsApp!`,
              `${formatLabel} बिल फोटो WhatsApp मा सेयर भयो!`,
            ),
          };
        }
      } catch (shareErr) {
        if (shareErr instanceof Error && shareErr.name === 'AbortError') {
          return null;
        }
        // Non-abort share failure falls back cleanly to clipboard image / download below
      }
    }

    // 2. Windows Desktop (.exe) & PC Browsers:
    // Copy the crisp PNG bill photo directly to clipboard (never plain text!), then open WhatsApp chat.
    const imageCopied = await copyImageBlobToClipboard(blob);
    if (!imageCopied) {
      triggerBlobDownload(blob, filename);
    }

    const opened = await openWhatsAppExternalUrl(waUrl);
    if (!opened) {
      return {
        type: 'error',
        message: imageCopied
          ? tr(
              language,
              'Bill photo copied, but WhatsApp could not open. Paste (Ctrl+V) in WhatsApp.',
              'बिल फोटो कपी भयो, तर WhatsApp खोल्न सकिएन। WhatsApp मा Ctrl+V गरी पेस्ट गर्नुहोस्।',
            )
          : tr(
              language,
              `Bill photo saved (${filename}), but WhatsApp could not open.`,
              `बिल फोटो सेभ भयो (${filename}), तर WhatsApp खोल्न सकिएन।`,
            ),
      };
    }

    if (imageCopied) {
      return {
        type: 'success',
        message: phone
          ? tr(
              language,
              `Bill photo copied! WhatsApp opened for ${bill.customerName || phone} — press Ctrl+V then Enter.`,
              `बिल फोटो कपी भयो! ${bill.customerName || phone} को WhatsApp खुल्यो — Ctrl+V र Enter थिच्नुहोस्।`,
            )
          : tr(
              language,
              `Bill photo copied! WhatsApp opened — press Ctrl+V then Enter to send ${formatLabel} photo.`,
              `बिल फोटो कपी भयो! WhatsApp खुल्यो — ${formatLabel} फोटो पठाउन Ctrl+V र Enter थिच्नुहोस्।`,
            ),
      };
    }

    return {
      type: 'success',
      message: tr(
        language,
        `Bill photo (${filename}) saved! Attach it in WhatsApp to send.`,
        `बिल फोटो (${filename}) सेभ भयो! WhatsApp मा जोडेर पठाउनुहोस्।`,
      ),
    };
  } catch {
    return {
      type: 'error',
      message: tr(
        language,
        'Could not prepare bill photo for WhatsApp. Please try again.',
        'WhatsApp को लागि बिल फोटो तयार गर्न सकिएन। कृपया पुन: प्रयास गर्नुहोस्।',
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
  onEditBill,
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
    const filename = `Bill-${bill.billNumber}-${formatLabel}.png`;
    try {
      const blob = await renderBillImageBlob(bill, effectiveSettings, paperSize);
      if (!blob) {
        setFeedback({
          type: 'error',
          message: tr(
            language,
            'Could not create bill photo in this browser.',
            'यस ब्राउजरमा बिल फोटो बनाउन सकिएन।',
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
      className="mobile-modal-backdrop bg-slate-900/60 flex items-center justify-center p-1.5 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={tr(language, 'Bill Receipt', 'बिल रसिद')}
    >
      <div
        className={`mobile-modal-sheet bg-white w-full rounded-2xl shadow-xl border border-slate-200 h-full sm:h-auto flex flex-col overflow-hidden ${
          paperSize === 'A4' ? 'sm:max-w-3xl' : 'sm:max-w-lg'
        }`}
      >
        {/* Compact Modal Header (hidden in print) */}
        <div className="no-print shrink-0 flex items-center justify-between px-3 py-2 border-b border-slate-200 bg-green-50 gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {isNewBillSuccess && (
              <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="font-bold text-slate-900 text-sm sm:text-base leading-tight truncate">
                {isNewBillSuccess
                  ? tr(language, `Bill #${bill.billNumber} Saved!`, `बिल #${bill.billNumber} सुरक्षित!`)
                  : tr(language, `Bill #${bill.billNumber}`, `बिल #${bill.billNumber}`)}
              </h2>
              <p className="text-[11px] text-slate-600 leading-tight">
                {tr(
                  language,
                  paperSize === 'A4' ? 'A4 Full Page Invoice' : `Thermal (${paperSize})`,
                  paperSize === 'A4' ? 'A4 पूरा पेज बिल' : `थर्मल (${paperSize})`,
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {(['58mm', '80mm', 'A4'] as PaperSize[]).map((size) => (
              <button
                key={size}
                type="button"
                data-testid={`receipt-paper-${size}`}
                onClick={() => setPaperSize(size)}
                className={`px-2 py-1 rounded-md text-[11px] font-bold border ${
                  paperSize === size
                    ? 'bg-green-700 border-green-700 text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {size}
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(language, 'Close', 'बन्द गर्नुहोस्')}
              className="ml-0.5 h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-slate-900"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Receipt Body — gets maximum visible screen space */}
        <div className="p-2.5 sm:p-3.5 overflow-y-auto bg-slate-50 flex-1 min-h-0">
          {feedback && (
            <div
              role="status"
              className={`no-print mb-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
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

        {/* Compact Modal Actions (hidden in print) */}
        <div className="no-print shrink-0 px-2.5 py-2 sm:px-3.5 sm:py-2.5 border-t border-slate-200 bg-white space-y-1.5">
          {/* Row 1: Print & PDF */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handlePrintConfigured}
              disabled={printing}
              className="min-h-[36px] px-2.5 rounded-lg bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {isNewBillSuccess
                  ? tr(language, 'Print', 'प्रिन्ट')
                  : tr(language, 'Reprint', 'पुन: प्रिन्ट')}
              </span>
            </button>

            <button
              type="button"
              onClick={handleBrowserPrintPdf}
              disabled={printing}
              className="min-h-[36px] px-2.5 rounded-lg border border-green-700 bg-white hover:bg-green-50 active:bg-green-100 disabled:opacity-60 text-green-800 font-bold text-xs inline-flex items-center justify-center gap-1.5"
            >
              <FileDown className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {tr(language, 'Save PDF', 'PDF सेभ')}
              </span>
            </button>
          </div>

          {/* Row 2: Compact WhatsApp Format + Send / Save / Copy */}
          <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 p-1.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold text-emerald-950 uppercase tracking-wide">
                {tr(language, 'WhatsApp:', 'WhatsApp:')}
              </span>
              <div className="inline-flex rounded-md bg-white border border-emerald-200 p-0.5 gap-0.5">
                <button
                  type="button"
                  data-testid="whatsapp-format-A4"
                  onClick={() => setPaperSize('A4')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    isA4Selected
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-700 hover:bg-emerald-50'
                  }`}
                >
                  {tr(language, 'A4 Photo', 'A4 फोटो')}
                </button>
                <button
                  type="button"
                  data-testid="whatsapp-format-thermal"
                  onClick={() => setPaperSize(defaultThermalSize)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    !isA4Selected
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-700 hover:bg-emerald-50'
                  }`}
                >
                  {tr(
                    language,
                    `Thermal (${isA4Selected ? defaultThermalSize : paperSize})`,
                    `थर्मल (${isA4Selected ? defaultThermalSize : paperSize})`,
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={handleSendWhatsApp}
                disabled={sharingWa}
                data-testid="receipt-whatsapp-btn"
                className="min-h-[34px] px-2 rounded-lg bg-[#25D366] hover:brightness-95 disabled:opacity-60 text-white font-bold text-[11px] inline-flex items-center justify-center gap-1"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {tr(language, 'Send', 'पठाउनुहोस्')}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownloadBillFile}
                disabled={sharingWa}
                data-testid="receipt-download-image-btn"
                className="min-h-[34px] px-2 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100/60 text-emerald-900 font-bold text-[11px] inline-flex items-center justify-center gap-1"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {tr(language, 'PNG', 'फोटो')}
                </span>
              </button>

              <button
                type="button"
                onClick={handleCopyBillText}
                data-testid="receipt-copy-btn"
                className="min-h-[34px] px-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold text-[11px] inline-flex items-center justify-center gap-1"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {tr(language, 'Copy', 'कपी')}
                </span>
              </button>
            </div>
          </div>

          {/* Row 3: Edit & Close / New Bill */}
          <div className={onEditBill ? 'grid grid-cols-2 gap-1.5' : 'block'}>
            {onEditBill && (
              <button
                type="button"
                data-testid="receipt-edit-bill-btn"
                onClick={() => onEditBill(bill)}
                className="min-h-[34px] px-2.5 rounded-lg border border-amber-500 bg-amber-50 hover:bg-amber-100 text-amber-950 font-bold text-xs inline-flex items-center justify-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {tr(language, `Edit #${bill.billNumber}`, `एडिट #${bill.billNumber}`)}
                </span>
              </button>
            )}

            {isNewBillSuccess && onStartNewBill ? (
              <button
                type="button"
                onClick={onStartNewBill}
                aria-label={tr(language, 'Start New Bill', 'नयाँ बिल सुरु गर्नुहोस्')}
                className="w-full min-h-[34px] px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
              >
                <PlusCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {tr(language, 'New Bill', 'नयाँ बिल')}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[34px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs"
              >
                {tr(language, 'Close', 'बन्द')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
