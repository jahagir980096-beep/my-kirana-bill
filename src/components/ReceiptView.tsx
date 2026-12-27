import React from 'react';
import type { Bill, PaperSize, ShopSettings } from '../types';
import {
  formatDateDDMMYYYY,
  formatNPR,
  formatQuantity,
  formatRs,
  formatTimeHHMM,
} from '../utils/formatters';

interface ReceiptViewProps {
  bill: Bill;
  settings: ShopSettings;
  paperSize?: PaperSize;
  /** When true, marks this receipt as the active target for @media print */
  printable?: boolean;
  className?: string;
}

function formatRateCompact(rate: number): string {
  const fixed = rate.toFixed(2);
  return fixed.endsWith('.00') ? rate.toFixed(0) : fixed;
}

export const ReceiptView: React.FC<ReceiptViewProps> = ({
  bill,
  settings,
  paperSize,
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
          <span>फोन / Phone: {settings.phone || '—'}</span>
          <span>
            {settings.panVatNumber
              ? `PAN/VAT: ${settings.panVatNumber}`
              : 'मुद्रा / Currency: NPR'}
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
        </div>

        <div className="flex justify-between items-center gap-3 mb-2 flex-wrap">
          <span>
            चलानी / बिल नं. (Bill No): <strong>{bill.billNumber}</strong>
          </span>
          <span>
            कारोबार मिति (Date):{' '}
            <strong>
              {formatDateDDMMYYYY(bill.createdAt)} {formatTimeHHMM(bill.createdAt)}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2 mb-2.5 flex-wrap font-bold">
          <span>स्थायी लेखा नम्बर (PAN):</span>
          <div className="inline-flex border border-gray-900" aria-label="PAN Number Boxes">
            {Array.from({ length: 9 }, (_, i) => (
              <span
                key={i}
                className="w-6 h-6 inline-flex items-center justify-center border-r last:border-r-0 border-gray-900 font-extrabold text-xs"
              >
                {panDigits[i] || ''}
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
        <div className="flex items-baseline gap-2 mb-2.5">
          <span className="whitespace-nowrap font-semibold">
            ठेगाना / फोन (Address / Phone):
          </span>
          <span className="flex-1 border-b border-dotted border-gray-800 min-h-[18px] px-1 font-bold">
            {bill.customerPhone || ''}
          </span>
        </div>

        <table className="w-full border-collapse border-2 border-gray-900 text-xs">
          <thead>
            <tr className="bg-gray-100">
              <th rowSpan={2} className="border border-gray-800 px-1.5 py-1.5 w-11 text-center">
                क्र.सं.
                <br />
                <span className="font-normal text-[10px]">S.N.</span>
              </th>
              <th rowSpan={2} className="border border-gray-800 px-2 py-1.5 text-center">
                विवरण
                <br />
                <span className="font-normal text-[10px]">Particulars</span>
              </th>
              <th rowSpan={2} className="border border-gray-800 px-1.5 py-1.5 w-24 text-center">
                परिमाण
                <br />
                <span className="font-normal text-[10px]">Qty / Wt.</span>
              </th>
              <th rowSpan={2} className="border border-gray-800 px-1.5 py-1.5 w-24 text-center">
                दर
                <br />
                <span className="font-normal text-[10px]">Rate</span>
              </th>
              <th colSpan={2} className="border border-gray-800 px-1.5 py-1 text-center w-32">
                जम्मा रकम / Amount
              </th>
            </tr>
            <tr className="bg-gray-100">
              <th className="border border-gray-800 px-1.5 py-1 w-20 text-center">रु. (Rs.)</th>
              <th className="border border-gray-800 px-1 py-1 w-12 text-center">पै. (Ps.)</th>
            </tr>
          </thead>
          <tbody>
            {bill.items.map((item, idx) => {
              const displayName =
                item.nameEn && item.nameNe && item.nameEn !== item.nameNe
                  ? `${item.nameEn} (${item.nameNe})`
                  : item.nameEn || item.nameNe;
              const qtyLabel = formatQuantity(item.quantity, item.quantityUnit, 'en');
              const rateLabel = `Rs.${formatRateCompact(item.rate)}/${item.rateUnit}`;
              const rp = splitRP(item.amount);
              return (
                <tr key={item.id}>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-center">{idx + 1}</td>
                  <td className="border border-gray-800 px-2 py-1.5 font-semibold">
                    {displayName}
                  </td>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-center whitespace-nowrap">
                    {qtyLabel}
                  </td>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-right whitespace-nowrap">
                    {rateLabel}
                  </td>
                  <td className="border border-gray-800 px-1.5 py-1.5 text-right font-bold whitespace-nowrap">
                    {rp.rs}
                  </td>
                  <td className="border border-gray-800 px-1 py-1.5 text-center">{rp.ps}</td>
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
                rowSpan={3}
                className="border border-gray-800 p-2 align-top"
              >
                <div className="font-bold">जम्मा रकम शब्दमा (In Words):</div>
                <div className="mt-1.5 border-b border-dotted border-gray-600 pb-1 font-bold">
                  {words}
                </div>
                <div className="mt-2 text-[11px]">
                  भुक्तानी (Payment): <strong>{bill.paymentMethod}</strong>
                </div>
              </td>
              <td className="border border-gray-800 px-2 py-1.5 text-right font-bold whitespace-nowrap">
                कुल जम्मा
                <br />
                <span className="font-normal text-[10px]">Subtotal</span>
              </td>
              <td className="border border-gray-800 px-1.5 py-1.5 text-right font-bold whitespace-nowrap">
                {subRP.rs}
              </td>
              <td className="border border-gray-800 px-1 py-1.5 text-center">{subRP.ps}</td>
            </tr>
            <tr>
              <td className="border border-gray-800 px-2 py-1.5 text-right font-bold whitespace-nowrap">
                {bill.discountType === 'percent' && bill.discountValue
                  ? `${bill.discountValue}% छुट (Discount)`
                  : 'छुट (Discount)'}
              </td>
              <td className="border border-gray-800 px-1.5 py-1.5 text-right whitespace-nowrap">
                {discRP.rs}
              </td>
              <td className="border border-gray-800 px-1 py-1.5 text-center">{discRP.ps}</td>
            </tr>
            <tr className="bg-gray-100 font-black">
              <td className="border border-gray-800 px-2 py-1.5 text-right whitespace-nowrap">
                जम्मा रकम
                <br />
                <span className="text-[10px]">TOTAL (NPR)</span>
              </td>
              <td className="border border-gray-800 px-1.5 py-1.5 text-right whitespace-nowrap">
                {totalRP.rs}
              </td>
              <td className="border border-gray-800 px-1 py-1.5 text-center">{totalRP.ps}</td>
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

  const widthClass = effectivePaper === '80mm' ? 'max-w-[320px]' : 'max-w-[240px]';
  const fontSizeClass = effectivePaper === '80mm' ? 'text-xs' : 'text-[11px]';

  return (
    <div
      data-paper={effectivePaper}
      data-testid="receipt-view"
      className={[
        printable ? 'thermal-receipt-print' : '',
        'mx-auto w-full bg-white text-slate-950 font-mono leading-snug border border-slate-200 rounded-lg shadow-sm p-3.5 select-text',
        widthClass,
        fontSizeClass,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Shop Header */}
      <div className="text-center space-y-0.5 pb-2 border-b border-dashed border-slate-400">
        {settings.shopNameEn && (
          <div className="font-bold text-sm tracking-wide uppercase">
            {settings.shopNameEn}
          </div>
        )}
        {settings.shopNameNe && (
          <div className="font-semibold text-sm">{settings.shopNameNe}</div>
        )}
        {settings.address && (
          <div className="text-slate-700 break-words">{settings.address}</div>
        )}
        {settings.phone && (
          <div className="text-slate-700">Tel: {settings.phone}</div>
        )}
        {settings.panVatNumber && (
          <div className="text-slate-700">PAN/VAT: {settings.panVatNumber}</div>
        )}
      </div>

      {/* Bill Metadata */}
      <div className="py-2 border-b border-dashed border-slate-400 space-y-0.5">
        <div className="flex justify-between gap-2">
          <span className="font-semibold">Bill No:</span>
          <span className="font-bold">{bill.billNumber}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Date:</span>
          <span>
            {formatDateDDMMYYYY(bill.createdAt)} {formatTimeHHMM(bill.createdAt)}
          </span>
        </div>
        {bill.customerName && (
          <div className="flex justify-between gap-2">
            <span>Customer:</span>
            <span className="text-right break-words">{bill.customerName}</span>
          </div>
        )}
        {bill.customerPhone && (
          <div className="flex justify-between gap-2">
            <span>Phone:</span>
            <span>{bill.customerPhone}</span>
          </div>
        )}
      </div>

      {/* Line Items */}
      <div className="py-2 border-b border-dashed border-slate-400 space-y-2">
        {bill.items.map((item) => {
          const displayName =
            item.nameEn && item.nameNe && item.nameEn !== item.nameNe
              ? `${item.nameEn} (${item.nameNe})`
              : item.nameEn || item.nameNe;
          const qtyLabel = formatQuantity(item.quantity, item.quantityUnit, 'en');
          const rateLabel = `Rs.${formatRateCompact(item.rate)}/${item.rateUnit}`;
          const amountLabel = formatRs(item.amount);

          return (
            <div key={item.id} className="space-y-0.5">
              <div className="font-semibold text-slate-900 break-words">
                {displayName}
              </div>
              <div className="flex justify-between gap-2 text-slate-800">
                <span>
                  {qtyLabel} × {rateLabel}
                </span>
                <span className="font-semibold whitespace-nowrap">= {amountLabel}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Totals */}
      <div className="py-2 border-b border-dashed border-slate-400 space-y-1">
        <div className="flex justify-between gap-2">
          <span>Subtotal:</span>
          <span>{formatRs(bill.subtotal)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>
            Discount
            {bill.discountType === 'percent' && bill.discountValue
              ? ` (${bill.discountValue}%)`
              : ''}
            :
          </span>
          <span>{formatRs(bill.discount)}</span>
        </div>
        <div className="flex justify-between gap-2 pt-1 text-sm font-extrabold border-t border-dotted border-slate-300">
          <span>TOTAL:</span>
          <span>{formatNPR(bill.total)}</span>
        </div>
        <div className="flex justify-between gap-2 pt-0.5">
          <span>Payment:</span>
          <span className="font-bold">{bill.paymentMethod}</span>
        </div>
      </div>

      {/* Footer */}
      <div className="pt-2 text-center space-y-0.5">
        <div className="font-semibold">धन्यवाद!</div>
        <div>फेरि आउनुहोला।</div>
        <div className="text-[10px] text-slate-600 pt-0.5">
          Thank you! Visit again.
        </div>
      </div>
    </div>
  );
};
