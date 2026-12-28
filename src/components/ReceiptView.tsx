import React from 'react';
import type { Bill, PaperSize, ShopSettings } from '../types';
import {
  formatNPR,
  formatQuantity,
  formatRs,
  formatRsNe,
  formatUnitLabel,
  toNepaliDigits,
} from '../utils/formatters';
import { formatDualDateTime } from '../utils/nepaliDate';
import {
  formatProductNameForThermal,
} from '../services/thermalFontService';
import {
  getThermalCssVariables,
  loadThermalPrinterSettings,
  paperSizeToThermalWidth,
  type ThermalPrinterSettings,
} from '../services/thermalPrinterConfigService';

interface ReceiptViewProps {
  bill: Bill;
  settings: ShopSettings;
  paperSize?: PaperSize;
  /** Optional live thermal printer settings override for settings preview */
  thermalSettings?: ThermalPrinterSettings;
  /** When true, marks this receipt as the active target for @media print */
  printable?: boolean;
  className?: string;
}

const PAYMENT_LABELS_NE: Record<Bill['paymentMethod'], string> = {
  CASH: 'नगद',
  QR: 'क्यूआर',
  CARD: 'कार्ड',
  CREDIT: 'बाँकी',
  OTHER: 'अन्य',
};

function formatRateCompact(rate: number): string {
  const fixed = rate.toFixed(2);
  return fixed.endsWith('.00') ? rate.toFixed(0) : fixed;
}

export const ReceiptView: React.FC<ReceiptViewProps> = ({
  bill,
  settings,
  paperSize,
  thermalSettings,
  printable = true,
  className = '',
}) => {
  const effectivePaper: PaperSize = paperSize ?? settings.printer.paperSize ?? '58mm';

  if (effectivePaper === 'A4') {
    const splitRP = (val: number) => {
      const [rs, ps] = val.toFixed(2).split('.');
      return { rs, ps };
    };
    const toWordsInt = (n: number): string => {
      const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
        'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
      const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
      if (n === 0) return 'Zero';
      if (n < 20) return ones[n];
      if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ` ${ones[n % 10]}` : '');
      if (n < 1000) return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${toWordsInt(n % 100)}` : ''}`;
      if (n < 100000) return `${toWordsInt(Math.floor(n / 1000))} Thousand${n % 1000 ? ` ${toWordsInt(n % 1000)}` : ''}`;
      if (n < 10000000) return `${toWordsInt(Math.floor(n / 100000))} Lakh${n % 100000 ? ` ${toWordsInt(n % 100000)}` : ''}`;
      return `${toWordsInt(Math.floor(n / 10000000))} Crore${n % 10000000 ? ` ${toWordsInt(n % 10000000)}` : ''}`;
    };
    const totalRP = splitRP(bill.total);
    const subRP = splitRP(bill.subtotal);
    const discRP = splitRP(bill.discount);
    const hasVat = Boolean(bill.vatEnabled) && (bill.vatAmount ?? 0) >= 0;
    const vatRate = bill.vatRate ?? 13;
    const taxableRP = splitRP(bill.taxableAmount ?? Math.max(0, bill.subtotal - bill.discount));
    const vatRP = splitRP(bill.vatAmount ?? 0);
    const hasRoundOff = typeof bill.roundOff === 'number' && bill.roundOff !== 0;
    const roundOffAbs = hasRoundOff ? Math.abs(bill.roundOff!) : 0;
    const roundOffRP = splitRP(roundOffAbs);
    const footerRowSpan = 3 + (hasVat ? 2 : 0) + (hasRoundOff ? 1 : 0);
    const rsNum = parseInt(totalRP.rs, 10) || 0;
    const psNum = parseInt(totalRP.ps, 10) || 0;
    const words = `Rupees ${toWordsInt(rsNum)}${psNum > 0 ? ` and ${toWordsInt(psNum)} Paisa` : ''} Only`;
    const panDigits = (settings.panVatNumber || '').replace(/\s+/g, '').slice(0, 9);
    const blankCount = Math.max(0, 6 - bill.items.length);
    const shopPrimary = settings.shopNameNe || settings.shopNameEn || 'MY KIRANA STORE';
    const shopSecondary =
      settings.shopNameNe && settings.shopNameEn && settings.shopNameNe !== settings.shopNameEn
        ? settings.shopNameEn
        : '';
    const dualDate = formatDualDateTime(bill.createdAt);

    return (
      <div
        data-paper="A4"
        data-testid="receipt-view"
        className={[
          printable ? 'thermal-receipt-print' : '',
          'mx-auto w-full max-w-[720px] bg-white text-gray-900 font-sans text-xs leading-snug border-2 border-gray-800 rounded p-5 select-text',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="flex justify-between items-center gap-3 text-[11px] font-semibold mb-1.5 flex-wrap">
          <span>
            फोन / Phone: {settings.phone ? `${settings.phone} (${toNepaliDigits(settings.phone)})` : '—'}
          </span>
          <span data-testid="a4-top-proprietor">
            प्रोप्राइटर / Prop.: {settings.proprietorName?.trim() || '—'}
          </span>
        </div>

        <div className="text-center border-b-2 border-gray-800 pb-2 mb-2.5">
          <div className="text-xl font-black leading-tight text-gray-900">{shopPrimary}</div>
          {shopSecondary && (
            <div className="text-sm font-bold text-gray-800">{shopSecondary}</div>
          )}
          {settings.address && (
            <div className="text-xs text-gray-700 mt-0.5">{settings.address}</div>
          )}
          {settings.addressNe && settings.addressNe !== settings.address && (
            <div className="text-xs text-gray-700">{settings.addressNe}</div>
          )}
          {hasVat && (
            <div className="inline-block mt-1 px-2.5 py-0.5 border border-gray-900 font-black text-[11px] uppercase tracking-wider">
              कर बीजक / TAX INVOICE
            </div>
          )}
        </div>

        <div className="flex justify-between items-start gap-3 mb-2 flex-wrap">
          <span>
            चलानी / बिल नं. (Bill No):{' '}
            <strong>
              {bill.billNumber} / {toNepaliDigits(bill.billNumber)}
            </strong>
          </span>
          <span className="text-right" data-testid="receipt-date-dual">
            कारोबार मिति (Date):{' '}
            <strong>
              {dualDate.lineEn} {dualDate.timeEn}
            </strong>
            <div className="text-[11px] text-gray-700 font-semibold">
              {dualDate.lineNe} {dualDate.timeNe}
            </div>
          </span>
        </div>

        <div className="flex items-center gap-2 mb-2.5 flex-wrap font-bold">
          <span>स्थायी लेखा नम्बर (PAN):</span>
          <div className="inline-flex border border-gray-900" aria-label="PAN Number Boxes">
            {Array.from({ length: 9 }, (_, i) => (
              <span
                key={i}
                className="w-6 h-7 inline-flex flex-col items-center justify-center border-r last:border-r-0 border-gray-900 font-extrabold text-[10px] leading-none"
              >
                <span>{panDigits[i] || ''}</span>
                {panDigits[i] && (
                  <span className="text-[9px] font-semibold text-gray-600">
                    {toNepaliDigits(panDigits[i])}
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-baseline gap-2 mb-1.5">
          <span className="whitespace-nowrap font-semibold">
            खरीददारको नाम (Buyer&apos;s Name):
          </span>
          <span className="flex-1 border-b border-dotted border-gray-800 min-h-[18px] px-1 font-bold">
            {bill.customerName || ''}
          </span>
        </div>
        <div className="flex items-baseline gap-2 mb-1.5">
          <span className="whitespace-nowrap font-semibold">
            ठेगाना / फोन (Address / Phone):
          </span>
          <span className="flex-1 border-b border-dotted border-gray-800 min-h-[18px] px-1 font-bold">
            {bill.customerPhone
              ? `${bill.customerPhone} (${toNepaliDigits(bill.customerPhone)})`
              : ''}
          </span>
        </div>
        <div
          data-testid="a4-buyer-pan-row"
          className="flex items-baseline gap-2 mb-2.5"
        >
          <span className="whitespace-nowrap font-semibold">
            खरीददारको पान/भ्याट (Buyer&apos;s PAN/VAT):
          </span>
          <span className="flex-1 border-b border-dotted border-gray-800 min-h-[18px] px-1 font-extrabold font-mono">
            {bill.customerPanVat
              ? `${bill.customerPanVat} (${toNepaliDigits(bill.customerPanVat)})`
              : ''}
          </span>
        </div>

        <table className="w-full border-collapse border-2 border-gray-900 text-xs">
          <thead>
            <tr className="bg-gray-100">
              <th rowSpan={2} className="border border-gray-800 px-1.5 py-1.5 w-12 text-center">
                क्र.सं.
                <br />
                <span className="font-normal text-[10px]">S.N.</span>
              </th>
              <th rowSpan={2} className="border border-gray-800 px-2 py-1.5 text-center">
                विवरण
                <br />
                <span className="font-normal text-[10px]">Particulars</span>
              </th>
              <th rowSpan={2} className="border border-gray-800 px-1.5 py-1.5 w-28 text-center">
                परिमाण
                <br />
                <span className="font-normal text-[10px]">Qty / Wt.</span>
              </th>
              <th rowSpan={2} className="border border-gray-800 px-1.5 py-1.5 w-28 text-center">
                दर
                <br />
                <span className="font-normal text-[10px]">Rate</span>
              </th>
              <th colSpan={2} className="border border-gray-800 px-1.5 py-1 text-center w-36">
                जम्मा रकम / Amount
              </th>
            </tr>
            <tr className="bg-gray-100">
              <th className="border border-gray-800 px-1.5 py-1 w-22 text-center">रु. (Rs.)</th>
              <th className="border border-gray-800 px-1 py-1 w-14 text-center">पै. (Ps.)</th>
            </tr>
          </thead>
          <tbody>
            {bill.items.map((item, idx) => {
              const displayName =
                item.nameEn && item.nameNe && item.nameEn !== item.nameNe
                  ? `${item.nameEn} (${item.nameNe})`
                  : item.nameEn || item.nameNe;
              const qtyEn = formatQuantity(item.quantity, item.quantityUnit, 'en');
              const qtyNe = toNepaliDigits(formatQuantity(item.quantity, item.quantityUnit, 'ne'));
              const boxPiecesNote =
                item.quantityUnit === 'Box' && item.piecesPerBox && item.piecesPerBox > 0
                  ? {
                      en: `(${item.quantity * item.piecesPerBox} pcs)`,
                      ne: `(${toNepaliDigits(item.quantity * item.piecesPerBox)} पिस)`,
                    }
                  : null;
              const rateCompact = formatRateCompact(item.rate);
              const rateEn = `Rs.${rateCompact}/${item.rateUnit}`;
              const rateNe = `रु.${toNepaliDigits(rateCompact)}/${formatUnitLabel(item.rateUnit, 'ne')}`;
              const rp = splitRP(item.amount);
              return (
                <tr key={item.id}>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-center leading-tight">
                    <div>{idx + 1}</div>
                    <div className="text-[10px] text-gray-600">{toNepaliDigits(idx + 1)}</div>
                  </td>
                  <td className="border border-gray-800 px-2 py-1.5 font-semibold">
                    {displayName}
                  </td>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-center whitespace-nowrap leading-tight">
                    <div>
                      {qtyEn} {boxPiecesNote?.en ?? ''}
                    </div>
                    <div className="text-[10px] text-gray-600">
                      {qtyNe} {boxPiecesNote?.ne ?? ''}
                    </div>
                  </td>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-right whitespace-nowrap leading-tight">
                    <div>{rateEn}</div>
                    <div className="text-[10px] text-gray-600">{rateNe}</div>
                  </td>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-right font-bold whitespace-nowrap leading-tight">
                    <div>{rp.rs}</div>
                    <div className="text-[10px] font-semibold text-gray-600">
                      {toNepaliDigits(rp.rs)}
                    </div>
                  </td>
                  <td className="border border-gray-800 px-1 py-1.5 text-center leading-tight">
                    <div>{rp.ps}</div>
                    <div className="text-[10px] text-gray-600">{toNepaliDigits(rp.ps)}</div>
                  </td>
                </tr>
              );
            })}
            {Array.from({ length: blankCount }, (_, i) => (
              <tr key={`blank-${i}`} className="h-5">
                <td className="border border-gray-800" />
                <td className="border border-gray-800" />
                <td className="border border-gray-800" />
                <td className="border border-gray-800" />
                <td className="border border-gray-800" />
                <td className="border border-gray-800" />
              </tr>
            ))}
            <tr>
              <td
                colSpan={3}
                rowSpan={footerRowSpan}
                className="border border-gray-800 p-2 align-top"
              >
                <div className="font-bold">जम्मा रकम शब्दमा (In Words):</div>
                <div className="mt-1 border-b border-dotted border-gray-600 pb-1 font-bold">
                  <div>{words}</div>
                  <div className="text-[11px] font-semibold text-gray-700 mt-0.5">
                    जम्मा रकम: {formatRsNe(bill.total, !Number.isInteger(bill.total))} मात्र
                  </div>
                </div>
                <div className="mt-2 text-[11px] space-y-0.5">
                  <div>
                    भुक्तानी (Payment):{' '}
                    <strong>
                      {bill.paymentMethod} / {PAYMENT_LABELS_NE[bill.paymentMethod]}
                    </strong>
                  </div>
                  {bill.paymentMethod === 'CREDIT' && (
                    <>
                      {(bill.paidAmount ?? 0) > 0 && (
                        <div>
                          बुझाएको (Paid):{' '}
                          <strong>
                            {formatNPR(bill.paidAmount ?? 0)} ({formatRsNe(bill.paidAmount ?? 0)})
                          </strong>
                        </div>
                      )}
                      <div className="text-red-700 font-bold">
                        बाँकी रकम (Due): {formatNPR(bill.dueAmount ?? bill.total)} (
                        {formatRsNe(bill.dueAmount ?? bill.total)})
                      </div>
                    </>
                  )}
                  {bill.paymentMethod !== 'CREDIT' &&
                    typeof bill.cashReceived === 'number' &&
                    bill.cashReceived > 0 && (
                      <>
                        <div>
                          दिएको (Given):{' '}
                          <strong>
                            {bill.receivedCurrency === 'INR' && bill.receivedInrAmount
                              ? `₹${bill.receivedInrAmount} INR = ${formatNPR(bill.cashReceived)}`
                              : formatNPR(bill.cashReceived)}
                          </strong>
                        </div>
                        <div>
                          फिर्ता (Return):{' '}
                          <strong>{formatNPR(bill.changeReturned ?? 0)}</strong>
                        </div>
                      </>
                    )}
                </div>
              </td>
              <td className="border border-gray-800 px-2 py-1.5 text-right font-bold whitespace-nowrap">
                उप-जम्मा
                <br />
                <span className="font-normal text-[10px]">Subtotal</span>
              </td>
              <td className="border border-gray-800 px-1.5 py-1.5 text-right font-bold whitespace-nowrap leading-tight">
                <div>{subRP.rs}</div>
                <div className="text-[10px] font-semibold text-gray-600">
                  {toNepaliDigits(subRP.rs)}
                </div>
              </td>
              <td className="border border-gray-800 px-1 py-1.5 text-center leading-tight">
                <div>{subRP.ps}</div>
                <div className="text-[10px] text-gray-600">{toNepaliDigits(subRP.ps)}</div>
              </td>
            </tr>
            <tr>
              <td className="border border-gray-800 px-2 py-1.5 text-right font-bold whitespace-nowrap leading-tight">
                {bill.discountType === 'percent' && bill.discountValue
                  ? `${bill.discountValue}% (${toNepaliDigits(bill.discountValue)}%) छुट`
                  : 'छुट'}
                <br />
                <span className="font-normal text-[10px]">Discount</span>
              </td>
              <td className="border border-gray-800 px-1.5 py-1.5 text-right whitespace-nowrap leading-tight">
                <div>{discRP.rs}</div>
                <div className="text-[10px] text-gray-600">{toNepaliDigits(discRP.rs)}</div>
              </td>
              <td className="border border-gray-800 px-1 py-1.5 text-center leading-tight">
                <div>{discRP.ps}</div>
                <div className="text-[10px] text-gray-600">{toNepaliDigits(discRP.ps)}</div>
              </td>
            </tr>
            {hasVat && (
              <>
                <tr>
                  <td className="border border-gray-800 px-2 py-1.5 text-right font-bold whitespace-nowrap leading-tight">
                    करयोग्य रकम
                    <br />
                    <span className="font-normal text-[10px]">Taxable</span>
                  </td>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-right whitespace-nowrap leading-tight">
                    <div>{taxableRP.rs}</div>
                    <div className="text-[10px] text-gray-600">{toNepaliDigits(taxableRP.rs)}</div>
                  </td>
                  <td className="border border-gray-800 px-1 py-1.5 text-center leading-tight">
                    <div>{taxableRP.ps}</div>
                    <div className="text-[10px] text-gray-600">{toNepaliDigits(taxableRP.ps)}</div>
                  </td>
                </tr>
                <tr>
                  <td className="border border-gray-800 px-2 py-1.5 text-right font-bold whitespace-nowrap leading-tight">
                    {toNepaliDigits(vatRate)}% भ्याट
                    <br />
                    <span className="font-normal text-[10px]">{vatRate}% VAT</span>
                  </td>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-right whitespace-nowrap leading-tight">
                    <div>{vatRP.rs}</div>
                    <div className="text-[10px] text-gray-600">{toNepaliDigits(vatRP.rs)}</div>
                  </td>
                  <td className="border border-gray-800 px-1 py-1.5 text-center leading-tight">
                    <div>{vatRP.ps}</div>
                    <div className="text-[10px] text-gray-600">{toNepaliDigits(vatRP.ps)}</div>
                  </td>
                </tr>
              </>
            )}
            {hasRoundOff && (
              <tr>
                <td className="border border-gray-800 px-2 py-1.5 text-right font-bold whitespace-nowrap leading-tight">
                  राउन्डिङ
                  <br />
                  <span className="font-normal text-[10px]">Round Off</span>
                </td>
                <td className="border border-gray-800 px-1.5 py-1.5 text-right whitespace-nowrap leading-tight">
                  <div>{bill.roundOff! > 0 ? `+${roundOffRP.rs}` : `-${roundOffRP.rs}`}</div>
                  <div className="text-[10px] text-gray-600">
                    {bill.roundOff! > 0
                      ? `+${toNepaliDigits(roundOffRP.rs)}`
                      : `-${toNepaliDigits(roundOffRP.rs)}`}
                  </div>
                </td>
                <td className="border border-gray-800 px-1 py-1.5 text-center leading-tight">
                  <div>{roundOffRP.ps}</div>
                  <div className="text-[10px] text-gray-600">{toNepaliDigits(roundOffRP.ps)}</div>
                </td>
              </tr>
            )}
            <tr className="bg-gray-100 font-black">
              <td className="border border-gray-800 px-2 py-1.5 text-right whitespace-nowrap leading-tight">
                कुल जम्मा
                <br />
                <span className="text-[10px]">TOTAL (NPR / रु.)</span>
              </td>
              <td className="border border-gray-800 px-1.5 py-1.5 text-right whitespace-nowrap leading-tight">
                <div>{totalRP.rs}</div>
                <div className="text-[11px]">{toNepaliDigits(totalRP.rs)}</div>
              </td>
              <td className="border border-gray-800 px-1 py-1.5 text-center leading-tight">
                <div>{totalRP.ps}</div>
                <div className="text-[11px]">{toNepaliDigits(totalRP.ps)}</div>
              </td>
            </tr>
          </tbody>
        </table>

        <div className="flex justify-between items-end gap-4 mt-6">
          <div>
            <div className="font-bold">धन्यवाद! फेरि आउनुहोला।</div>
            <div className="text-gray-600 text-[11px]">Thank you! Visit again.</div>
          </div>
          <div className="text-center min-w-[150px]">
            <div className="h-6" />
            <div className="border-t border-gray-900 pt-1 font-bold">विक्रेता (Seller)</div>
          </div>
        </div>
      </div>
    );
  }

  const widthClass = effectivePaper === '80mm' ? 'max-w-[340px]' : 'max-w-[270px]';
  const dualDate = formatDualDateTime(bill.createdAt);
  const activeThermal: ThermalPrinterSettings = {
    ...(thermalSettings ?? loadThermalPrinterSettings()),
    paperWidthMm: paperSizeToThermalWidth(effectivePaper),
  };
  const thermalVars = getThermalCssVariables(activeThermal) as React.CSSProperties;

  return (
    <div
      data-paper={effectivePaper}
      data-testid="receipt-view"
      style={thermalVars}
      className={[
        printable ? 'thermal-receipt-print' : '',
        'thermal-receipt mx-auto w-full bg-white text-black leading-snug border border-slate-300 rounded-lg shadow-sm select-text',
        widthClass,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="thermal-receipt-inner">
      {/* Shop Header */}
      <div className="thermal-divider text-center space-y-0.5 pb-2 border-b border-dashed border-black">
        {settings.shopNameEn && (
          <div className="font-extrabold text-[1.18em] tracking-wide uppercase">
            {settings.shopNameEn}
          </div>
        )}
        {settings.shopNameNe && (
          <div className="product-name-ne font-bold text-[1.08em]">{settings.shopNameNe}</div>
        )}
        {settings.address && (
          <div className="text-black break-words">{settings.address}</div>
        )}
        {settings.addressNe && settings.addressNe !== settings.address && (
          <div className="product-name-ne text-black break-words">{settings.addressNe}</div>
        )}
        {settings.phone && (
          <div className="text-black">
            <div>Tel: {settings.phone}</div>
            <div className="thermal-subline product-name-ne">फोन: {toNepaliDigits(settings.phone)}</div>
          </div>
        )}
        {settings.panVatNumber && (
          <div className="text-black">
            <div>PAN/VAT: {settings.panVatNumber}</div>
            <div className="thermal-subline product-name-ne">पान/भ्याट: {toNepaliDigits(settings.panVatNumber)}</div>
          </div>
        )}
        {settings.proprietorName?.trim() && (
          <div className="text-black">
            <div className="thermal-subline product-name-ne">
              प्रोप्राइटर / Prop.: {settings.proprietorName.trim()}
            </div>
          </div>
        )}
        {bill.vatEnabled && (
          <div className="font-extrabold text-[0.95em] uppercase tracking-wider pt-0.5">
            कर बीजक / TAX INVOICE
          </div>
        )}
      </div>

      {/* Bill Metadata */}
      <div className="thermal-divider py-2 border-b border-dashed border-black space-y-0.5">
        <div className="flex justify-between gap-2">
          <span className="font-bold">Bill No / बिल नं:</span>
          <span className="font-extrabold text-right">
            {bill.billNumber} / {toNepaliDigits(bill.billNumber)}
          </span>
        </div>
        <div className="flex justify-between gap-2" data-testid="receipt-date-dual">
          <span className="font-semibold">Date / मिति:</span>
          <span className="text-right">
            <div className="font-semibold">
              {dualDate.bsEn} {dualDate.timeEn}
            </div>
            <div className="thermal-subline">
              {dualDate.adEn}
            </div>
            <div className="thermal-subline product-name-ne">
              {dualDate.lineNe} {dualDate.timeNe}
            </div>
          </span>
        </div>
        {bill.customerName && (
          <div className="flex justify-between gap-2">
            <span>Customer / ग्राहक:</span>
            <span className="text-right font-semibold break-words">{bill.customerName}</span>
          </div>
        )}
        {bill.customerPhone && (
          <div className="flex justify-between gap-2">
            <span>Phone / फोन:</span>
            <span className="text-right">
              <div>{bill.customerPhone}</div>
              <div className="thermal-subline product-name-ne">
                {toNepaliDigits(bill.customerPhone)}
              </div>
            </span>
          </div>
        )}
        {bill.customerPanVat && (
          <div className="flex justify-between gap-2 font-bold">
            <span>Buyer PAN / पान:</span>
            <span className="text-right">
              <div className="font-extrabold">{bill.customerPanVat}</div>
              <div className="thermal-subline product-name-ne">
                {toNepaliDigits(bill.customerPanVat)}
              </div>
            </span>
          </div>
        )}
      </div>

      {/* Line Items */}
      <div className="thermal-divider py-2 border-b border-dashed border-black space-y-2">
        {bill.items.map((item) => {
          const { enUpper, neOriginal } = formatProductNameForThermal(
            item.nameEn,
            item.nameNe,
          );
          const hasDistinctNe = Boolean(neOriginal && neOriginal !== item.nameEn?.trim());
          const qtyEn = formatQuantity(item.quantity, item.quantityUnit, 'en');
          const qtyNe = toNepaliDigits(formatQuantity(item.quantity, item.quantityUnit, 'ne'));
          const rateCompact = formatRateCompact(item.rate);
          const rateEn = `Rs.${rateCompact}/${item.rateUnit}`;
          const rateNe = `रु.${toNepaliDigits(rateCompact)}/${formatUnitLabel(item.rateUnit, 'ne')}`;
          const amountEn = formatRs(item.amount);
          const amountNe = formatRsNe(item.amount);
          const boxNote =
            item.quantityUnit === 'Box' && item.piecesPerBox && item.piecesPerBox > 0
              ? {
                  en: `(${item.quantity * item.piecesPerBox} pcs)`,
                  ne: `(${toNepaliDigits(item.quantity * item.piecesPerBox)} पिस)`,
                }
              : null;

          return (
            <div key={item.id} className="space-y-0.5">
              <div className="font-bold text-black break-words">
                {enUpper ? (
                  <span className="product-name-en">{enUpper}</span>
                ) : null}
                {hasDistinctNe ? (
                  <>
                    {enUpper ? ' (' : ''}
                    <span className="product-name-ne">{neOriginal}</span>
                    {enUpper ? ')' : ''}
                  </>
                ) : !enUpper && neOriginal ? (
                  <span className="product-name-ne">{neOriginal}</span>
                ) : null}
              </div>
              <div className="flex justify-between gap-2 text-black">
                <span>
                  {qtyEn} {boxNote?.en ?? ''} × {rateEn}
                </span>
                <span className="thermal-amount font-bold whitespace-nowrap">
                  = {amountEn}
                </span>
              </div>
              <div className="thermal-subline flex justify-between gap-2 text-black">
                <span className="product-name-ne">
                  {qtyNe} {boxNote?.ne ?? ''} × {rateNe}
                </span>
                <span className="thermal-amount product-name-ne whitespace-nowrap">
                  = {amountNe}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Totals */}
      <div className="thermal-divider py-2 border-b border-dashed border-black space-y-1">
        <div className="flex justify-between gap-2">
          <span>Subtotal / उप-जम्मा:</span>
          <span className="text-right">
            <div className="thermal-amount font-semibold">{formatRs(bill.subtotal)}</div>
            <div className="thermal-subline product-name-ne thermal-amount">{formatRsNe(bill.subtotal)}</div>
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span>
            Discount / छुट
            {bill.discountType === 'percent' && bill.discountValue
              ? ` (${bill.discountValue}% / ${toNepaliDigits(bill.discountValue)}%)`
              : ''}
            :
          </span>
          <span className="text-right">
            <div className="thermal-amount font-semibold">{formatRs(bill.discount)}</div>
            <div className="thermal-subline product-name-ne thermal-amount">{formatRsNe(bill.discount)}</div>
          </span>
        </div>
        {bill.vatEnabled && (
          <>
            <div className="flex justify-between gap-2">
              <span>Taxable / करयोग्य:</span>
              <span className="text-right">
                <div className="thermal-amount">
                  {formatRs(bill.taxableAmount ?? Math.max(0, bill.subtotal - bill.discount))}
                </div>
                <div className="thermal-subline product-name-ne thermal-amount">
                  {formatRsNe(bill.taxableAmount ?? Math.max(0, bill.subtotal - bill.discount))}
                </div>
              </span>
            </div>
            <div className="flex justify-between gap-2 font-bold">
              <span>
                VAT / भ्याट ({bill.vatRate ?? 13}% / {toNepaliDigits(bill.vatRate ?? 13)}%):
              </span>
              <span className="text-right">
                <div className="thermal-amount">+{formatRs(bill.vatAmount ?? 0)}</div>
                <div className="thermal-subline product-name-ne thermal-amount">
                  +{formatRsNe(bill.vatAmount ?? 0)}
                </div>
              </span>
            </div>
          </>
        )}
        {typeof bill.roundOff === 'number' && bill.roundOff !== 0 && (
          <div className="flex justify-between gap-2">
            <span>Round Off / राउन्डिङ:</span>
            <span className="text-right">
              <div className="thermal-amount">
                {bill.roundOff > 0 ? '+' : '-'}
                {formatRs(Math.abs(bill.roundOff))}
              </div>
              <div className="thermal-subline product-name-ne thermal-amount">
                {bill.roundOff > 0 ? '+' : '-'}
                {formatRsNe(Math.abs(bill.roundOff))}
              </div>
            </span>
          </div>
        )}
        <div className="thermal-divider flex justify-between gap-2 pt-1.5 text-[1.14em] font-extrabold border-t border-dashed border-black">
          <span>
            TOTAL
            <div className="product-name-ne text-[0.92em] font-bold">कुल जम्मा:</div>
          </span>
          <span className="text-right">
            <div className="thermal-amount">{formatNPR(bill.total, false)}</div>
            <div className="product-name-ne thermal-amount text-[0.92em] font-bold">
              {formatRsNe(bill.total, !Number.isInteger(bill.total))}
            </div>
          </span>
        </div>
        <div className="flex justify-between gap-2 pt-0.5">
          <span>Payment / भुक्तानी:</span>
          <span className="font-bold">
            {bill.paymentMethod} / {PAYMENT_LABELS_NE[bill.paymentMethod]}
          </span>
        </div>
        {bill.paymentMethod === 'CREDIT' && (
          <>
            {(bill.paidAmount ?? 0) > 0 && (
              <div className="flex justify-between gap-2">
                <span>Paid / बुझाएको:</span>
                <span className="text-right">
                  <div className="thermal-amount font-semibold">{formatRs(bill.paidAmount ?? 0)}</div>
                  <div className="thermal-subline product-name-ne thermal-amount">
                    {formatRsNe(bill.paidAmount ?? 0)}
                  </div>
                </span>
              </div>
            )}
            <div className="flex justify-between gap-2 font-extrabold">
              <span>Due / बाँकी रकम:</span>
              <span className="text-right">
                <div className="thermal-amount">{formatRs(bill.dueAmount ?? bill.total)}</div>
                <div className="thermal-subline product-name-ne thermal-amount">
                  {formatRsNe(bill.dueAmount ?? bill.total)}
                </div>
              </span>
            </div>
          </>
        )}
        {bill.paymentMethod !== 'CREDIT' &&
          typeof bill.cashReceived === 'number' &&
          bill.cashReceived > 0 && (
            <>
              <div className="flex justify-between gap-2">
                <span>Given / दिएको:</span>
                <span className="text-right font-semibold">
                  {bill.receivedCurrency === 'INR' && bill.receivedInrAmount ? (
                    <>
                      <div className="thermal-amount">₹{bill.receivedInrAmount} INR</div>
                      <div className="thermal-subline thermal-amount">
                        = {formatRs(bill.cashReceived)}
                      </div>
                    </>
                  ) : (
                    <div className="thermal-amount">{formatRs(bill.cashReceived)}</div>
                  )}
                </span>
              </div>
              <div className="flex justify-between gap-2 font-bold">
                <span>Return / फिर्ता:</span>
                <span className="thermal-amount">{formatRs(bill.changeReturned ?? 0)}</span>
              </div>
            </>
          )}
      </div>

      {/* Footer */}
      <div className="pt-2 text-center space-y-0.5 text-black">
        <div className="font-bold product-name-ne text-[1.05em]">धन्यवाद!</div>
        <div className="product-name-ne font-semibold">फेरि आउनुहोला।</div>
        <div className="thermal-subline pt-0.5 font-semibold">
          Thank you &amp; visit again
        </div>
      </div>
      </div>
    </div>
  );
};
