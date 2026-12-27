import React, { useState } from 'react';
import { CheckCircle2, Copy, FileDown, MessageCircle, PlusCircle, Printer, X } from 'lucide-react';
import type { Bill, PaperSize, ShopSettings } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { printBill } from '../printer/printerService';
import {
  formatDateDDMMYYYY,
  formatNPR,
  formatQuantity,
  formatRs,
  formatTimeHHMM,
} from '../utils/formatters';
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

function formatWhatsAppPhone(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10 && digits.startsWith('9')) {
    return `977${digits}`;
  }
  if (digits.startsWith('00977')) {
    return digits.slice(2);
  }
  return digits;
}

function formatRateCompact(rate: number): string {
  const fixed = rate.toFixed(2);
  return fixed.endsWith('.00') ? rate.toFixed(0) : fixed;
}

function buildWhatsAppBillText(bill: Bill, settings: ShopSettings): string {
  const lines: string[] = [];
  const shopHeader = [settings.shopNameNe, settings.shopNameEn].filter(Boolean).join(' / ');
  lines.push(`*${shopHeader || 'MY KIRANA STORE'}*`);
  if (settings.address) lines.push(settings.address);
  if (settings.phone) lines.push(`फोन / Phone: ${settings.phone}`);
  if (settings.panVatNumber) lines.push(`PAN/VAT: ${settings.panVatNumber}`);
  lines.push('------------------------');
  lines.push(`बिल नं. / Bill No: *#${bill.billNumber}*`);
  lines.push(`मिति / Date: ${formatDateDDMMYYYY(bill.createdAt)} ${formatTimeHHMM(bill.createdAt)}`);
  if (bill.customerName) lines.push(`खरीददार / Customer: ${bill.customerName}`);
  if (bill.customerPhone) lines.push(`फोन / Phone: ${bill.customerPhone}`);
  lines.push('------------------------');
  bill.items.forEach((item, idx) => {
    const name =
      item.nameEn && item.nameNe && item.nameEn !== item.nameNe
        ? `${item.nameEn} (${item.nameNe})`
        : item.nameEn || item.nameNe;
    const qty = formatQuantity(item.quantity, item.quantityUnit, 'en');
    const rate = `Rs.${formatRateCompact(item.rate)}/${item.rateUnit}`;
    lines.push(`${idx + 1}. *${name}*`);
    lines.push(`   ${qty} × ${rate} = ${formatRs(item.amount)}`);
  });
  lines.push('------------------------');
  lines.push(`कुल जम्मा / Subtotal: ${formatRs(bill.subtotal)}`);
  if (bill.discount > 0) {
    const discLabel =
      bill.discountType === 'percent' && bill.discountValue
        ? `छुट / Discount (${bill.discountValue}%)`
        : 'छुट / Discount';
    lines.push(`${discLabel}: -${formatRs(bill.discount)}`);
  }
  lines.push(`*जम्मा रकम / TOTAL: ${formatNPR(bill.total)}*`);
  lines.push(`भुक्तानी / Payment: ${bill.paymentMethod}`);
  lines.push('------------------------');
  lines.push('धन्यवाद! फेरि आउनुहोला।');
  lines.push('Thank you! Visit again.');
  return lines.join('\n');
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
  const [paperSize, setPaperSize] = useState<PaperSize>(settings.printer.paperSize || '58mm');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(initialPrintFeedback);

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

  const handleSendWhatsApp = () => {
    const phone = formatWhatsAppPhone(bill.customerPhone);
    const text = encodeURIComponent(buildWhatsAppBillText(bill, effectiveSettings));
    const url = phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
    try {
      window.open(url, '_blank', 'noopener,noreferrer');
      setFeedback({
        type: 'success',
        message: tr(
          language,
          phone ? 'Opening WhatsApp for customer...' : 'Opening WhatsApp...',
          'WhatsApp खुल्दैछ...',
        ),
      });
    } catch {
      setFeedback({
        type: 'error',
        message: tr(
          language,
          'Could not open WhatsApp. Please use Copy Bill.',
          'WhatsApp खोल्न सकिएन। बिल कपी गर्नुहोस्।',
        ),
      });
    }
  };

  const handleCopyBillText = async () => {
    const text = buildWhatsAppBillText(bill, effectiveSettings);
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
          'Bill copied! Paste it in WhatsApp.',
          'बिल कपी भयो! WhatsApp मा पेस्ट गर्नुहोस्।',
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
              className="min-h-[48px] px-4 rounded-xl bg-green-700 hover:bg-green-800 active:bg-green-900 disabled:opacity-60 text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2"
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
              className="min-h-[48px] px-4 rounded-xl border-2 border-green-700 bg-white hover:bg-green-50 active:bg-green-100 disabled:opacity-60 text-green-800 font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2"
            >
              <FileDown className="w-5 h-5" />
              {tr(language, 'Print / Save PDF', 'प्रिन्ट / PDF सुरक्षित')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={handleSendWhatsApp}
              data-testid="receipt-whatsapp-btn"
              className="sm:col-span-2 min-h-[46px] px-4 rounded-xl bg-[#25D366] hover:brightness-95 text-white font-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-5 h-5" />
              {tr(language, 'Send on WhatsApp', 'WhatsApp मा पठाउनुहोस्')}
            </button>

            <button
              type="button"
              onClick={handleCopyBillText}
              data-testid="receipt-copy-btn"
              className="min-h-[46px] px-4 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2"
            >
              <Copy className="w-4 h-4" />
              {tr(language, 'Copy Bill', 'बिल कपी')}
            </button>
          </div>

          {isNewBillSuccess && onStartNewBill ? (
            <button
              type="button"
              onClick={onStartNewBill}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-base inline-flex items-center justify-center gap-2"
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
