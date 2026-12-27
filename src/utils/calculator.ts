import type {
  Bill,
  BillLineItem,
  CustomerPayment,
  DailySalesSummary,
  UnitType,
} from '../types';

export interface QuickQuantityOption {
  labelEn: string;
  labelNe: string;
  quantity: number;
  unit: UnitType;
}

interface ScaledDecimal {
  digits: bigint;
  scale: number;
}

/**
 * Parses a finite JS number into an exact base-10 scaled BigInt representation
 * (`digits * 10^(-scale)`), eliminating binary IEEE-754 dust beyond 15 significant digits.
 */
function parseDecimal(value: number): ScaledDecimal {
  if (!Number.isFinite(value) || value === 0) {
    return { digits: 0n, scale: 0 };
  }

  const normalized = Number(value.toPrecision(15)).toString();
  const isNegative = normalized.startsWith('-');
  const unsigned = isNegative ? normalized.slice(1) : normalized;

  const [mantissa, expPart] = unsigned.split(/[eE]/);
  const exponent = expPart ? parseInt(expPart, 10) : 0;

  const [intPart, fracPart = ''] = mantissa.split('.');
  const combinedDigits = `${intPart}${fracPart}`.replace(/^0+(?=\d)/, '') || '0';
  let scale = fracPart.length - exponent;
  let digits = BigInt(combinedDigits);

  if (scale < 0) {
    digits *= 10n ** BigInt(-scale);
    scale = 0;
  }

  if (isNegative && digits !== 0n) {
    digits = -digits;
  }

  return { digits, scale };
}

/**
 * Rounds a scaled decimal half-away-from-zero (standard commercial half-up for positives)
 * to `targetScale` decimal places and returns integer minor units (e.g. paisa for targetScale=2).
 */
function roundScaledToMinorUnits(dec: ScaledDecimal, targetScale: number): bigint {
  if (dec.digits === 0n) {
    return 0n;
  }

  if (dec.scale <= targetScale) {
    return dec.digits * 10n ** BigInt(targetScale - dec.scale);
  }

  const shift = dec.scale - targetScale;
  const divisor = 10n ** BigInt(shift);
  const isNegative = dec.digits < 0n;
  const absDigits = isNegative ? -dec.digits : dec.digits;

  const quotient = absDigits / divisor;
  const remainder = absDigits % divisor;

  // Half-up: if remainder >= divisor / 2 (i.e. remainder * 2 >= divisor), increment quotient
  const roundedAbs = remainder * 2n >= divisor ? quotient + 1n : quotient;
  return isNegative ? -roundedAbs : roundedAbs;
}

function paisaToNumber(paisa: bigint): number {
  if (paisa === 0n) {
    return 0;
  }
  const isNegative = paisa < 0n;
  const absPaisa = isNegative ? -paisa : paisa;
  const whole = absPaisa / 100n;
  const frac = (absPaisa % 100n).toString().padStart(2, '0');
  const num = Number(`${isNegative ? '-' : ''}${whole}.${frac}`);
  return Object.is(num, -0) ? 0 : num;
}

function toPaisa(value: number): bigint {
  return roundScaledToMinorUnits(parseDecimal(value), 2);
}

/**
 * Accurate commercial half-up rounding to 2 decimal places avoiding IEEE-754 float errors
 * (e.g., 1.005 -> 1.01, 0.1 + 0.2 -> 0.30).
 */
export function roundCurrency(value: number): number {
  if (!Number.isFinite(value) || value === 0) {
    return 0;
  }
  return paisaToNumber(toPaisa(value));
}

/**
 * Returns compatible quantity units for a given rate unit.
 */
export function getCompatibleUnits(rateUnit: UnitType): UnitType[] {
  switch (rateUnit) {
    case 'KG':
    case 'Gram':
      return ['KG', 'Gram'];
    case 'Liter':
    case 'ML':
      return ['Liter', 'ML'];
    case 'Piece':
      return ['Piece'];
    case 'Packet':
      return ['Packet'];
    case 'Box':
      return ['Box', 'Piece'];
  }
}

/**
 * Calculates the exact per-piece cost/rate from a Box/Carton price and pieces per box
 * (e.g., 580 / 30 = 19.33).
 */
export function calculateBoxPieceRate(boxPrice: number, piecesPerBox: number): number {
  if (!Number.isFinite(boxPrice) || !Number.isFinite(piecesPerBox) || boxPrice <= 0 || piecesPerBox <= 0) {
    return 0;
  }
  return roundCurrency(boxPrice / piecesPerBox);
}

/**
 * Returns quick tap quantity presets for fast grocery billing.
 */
export function getQuickQuantities(unit: UnitType): QuickQuantityOption[] {
  switch (unit) {
    case 'KG':
    case 'Gram':
      return [
        { labelEn: '100g', labelNe: '१०० ग्राम', quantity: 100, unit: 'Gram' },
        { labelEn: '250g', labelNe: '२५० ग्राम', quantity: 250, unit: 'Gram' },
        { labelEn: '500g', labelNe: '५०० ग्राम', quantity: 500, unit: 'Gram' },
        { labelEn: '750g', labelNe: '७५० ग्राम', quantity: 750, unit: 'Gram' },
        { labelEn: '1 KG', labelNe: '१ केजी', quantity: 1, unit: 'KG' },
        { labelEn: '1.5 KG', labelNe: '१.५ केजी', quantity: 1.5, unit: 'KG' },
        { labelEn: '2 KG', labelNe: '२ केजी', quantity: 2, unit: 'KG' },
        { labelEn: '5 KG', labelNe: '५ केजी', quantity: 5, unit: 'KG' },
      ];
    case 'Liter':
    case 'ML':
      return [
        { labelEn: '100ml', labelNe: '१०० एमएल', quantity: 100, unit: 'ML' },
        { labelEn: '250ml', labelNe: '२५० एमएल', quantity: 250, unit: 'ML' },
        { labelEn: '500ml', labelNe: '५०० एमएल', quantity: 500, unit: 'ML' },
        { labelEn: '1 Liter', labelNe: '१ लिटर', quantity: 1, unit: 'Liter' },
        { labelEn: '2 Liter', labelNe: '२ लिटर', quantity: 2, unit: 'Liter' },
      ];
    case 'Piece':
      return [
        { labelEn: '1', labelNe: '१', quantity: 1, unit: 'Piece' },
        { labelEn: '2', labelNe: '२', quantity: 2, unit: 'Piece' },
        { labelEn: '3', labelNe: '३', quantity: 3, unit: 'Piece' },
        { labelEn: '5', labelNe: '५', quantity: 5, unit: 'Piece' },
        { labelEn: '10', labelNe: '१०', quantity: 10, unit: 'Piece' },
      ];
    case 'Packet':
      return [
        { labelEn: '1', labelNe: '१', quantity: 1, unit: 'Packet' },
        { labelEn: '2', labelNe: '२', quantity: 2, unit: 'Packet' },
        { labelEn: '3', labelNe: '३', quantity: 3, unit: 'Packet' },
        { labelEn: '5', labelNe: '५', quantity: 5, unit: 'Packet' },
        { labelEn: '10', labelNe: '१०', quantity: 10, unit: 'Packet' },
      ];
    case 'Box':
      return [
        { labelEn: '1 Box', labelNe: '१ बक्स', quantity: 1, unit: 'Box' },
        { labelEn: '2 Box', labelNe: '२ बक्स', quantity: 2, unit: 'Box' },
        { labelEn: '3 Box', labelNe: '३ बक्स', quantity: 3, unit: 'Box' },
        { labelEn: '5 Box', labelNe: '५ बक्स', quantity: 5, unit: 'Box' },
        { labelEn: '10 Box', labelNe: '१० बक्स', quantity: 10, unit: 'Box' },
      ];
  }
}

/**
 * Returns the base-10 scale delta for unit conversion:
 * converted = quantity * 10^(-scaleDelta).
 * Throws a clear Error if units are incompatible.
 */
function getUnitConversionScaleDelta(quantityUnit: UnitType, rateUnit: UnitType): number {
  if (quantityUnit === rateUnit) {
    return 0;
  }
  if (quantityUnit === 'Gram' && rateUnit === 'KG') {
    return 3; // divide by 1000
  }
  if (quantityUnit === 'KG' && rateUnit === 'Gram') {
    return -3; // multiply by 1000
  }
  if (quantityUnit === 'ML' && rateUnit === 'Liter') {
    return 3; // divide by 1000
  }
  if (quantityUnit === 'Liter' && rateUnit === 'ML') {
    return -3; // multiply by 1000
  }
  throw new Error(`Incompatible units: cannot convert ${quantityUnit} to ${rateUnit}`);
}

/**
 * Converts a quantity from `quantityUnit` into `rateUnit`.
 * Supports Gram <-> KG (factor 1000) and ML <-> Liter (factor 1000).
 * Throws a clear Error for incompatible units.
 */
export function convertQuantityToRateUnit(
  quantity: number,
  quantityUnit: UnitType,
  rateUnit: UnitType,
): number {
  const scaleDelta = getUnitConversionScaleDelta(quantityUnit, rateUnit);
  if (!Number.isFinite(quantity)) {
    return 0;
  }
  if (scaleDelta === 0) {
    return quantity;
  }
  const dec = parseDecimal(quantity);
  let targetScale = dec.scale + scaleDelta;
  let digits = dec.digits;

  if (targetScale < 0) {
    digits *= 10n ** BigInt(-targetScale);
    targetScale = 0;
  }

  if (targetScale === 0) {
    return Number(digits);
  }

  const isNegative = digits < 0n;
  const absStr = (isNegative ? -digits : digits).toString().padStart(targetScale + 1, '0');
  const intPart = absStr.slice(0, absStr.length - targetScale);
  const fracPart = absStr.slice(absStr.length - targetScale);
  return Number(`${isNegative ? '-' : ''}${intPart}.${fracPart}`);
}

/**
 * Calculates the exact monetary line amount for a quantity/weight and rate.
 * Uses scaled integer decimal multiplication before commercial half-up rounding to 2 decimals.
 * Returns 0 for <= 0 quantity or rate. Throws for incompatible units.
 */
export function calculateLineAmount(
  quantity: number,
  quantityUnit: UnitType,
  rate: number,
  rateUnit: UnitType,
  piecesPerBox?: number,
): number {
  if ((quantityUnit === 'Piece' && rateUnit === 'Box') || (quantityUnit === 'Box' && rateUnit === 'Piece')) {
    const ppb = typeof piecesPerBox === 'number' && Number.isFinite(piecesPerBox) && piecesPerBox > 0
      ? piecesPerBox
      : 0;
    if (ppb <= 0) {
      throw new Error(`piecesPerBox is required to convert between ${quantityUnit} and ${rateUnit}`);
    }
    if (!Number.isFinite(quantity) || !Number.isFinite(rate) || quantity <= 0 || rate <= 0) {
      return 0;
    }
    if (quantityUnit === 'Piece' && rateUnit === 'Box') {
      return roundCurrency((quantity * rate) / ppb);
    }
    return roundCurrency(quantity * ppb * rate);
  }

  const scaleDelta = getUnitConversionScaleDelta(quantityUnit, rateUnit);

  if (!Number.isFinite(quantity) || !Number.isFinite(rate) || quantity <= 0 || rate <= 0) {
    return 0;
  }

  const qtyDec = parseDecimal(quantity);
  const rateDec = parseDecimal(rate);

  let productDigits = qtyDec.digits * rateDec.digits;
  let totalScale = qtyDec.scale + rateDec.scale + scaleDelta;

  if (totalScale < 0) {
    productDigits *= 10n ** BigInt(-totalScale);
    totalScale = 0;
  }

  const paisa = roundScaledToMinorUnits({ digits: productDigits, scale: totalScale }, 2);
  return paisaToNumber(paisa);
}

/**
 * Rounds a raw payable total to the nearest whole rupee using standard commercial
 * half-up rounding (e.g. 250.35 -> 250 with roundOff -0.35; 250.50 -> 251 with roundOff +0.50).
 * Guarantees: rawTotal + roundOff === roundedTotal exactly in paisa.
 */
export function computeRoundOff(rawTotal: number): {
  rawTotal: number;
  roundOff: number;
  roundedTotal: number;
} {
  const rawPaisa = toPaisa(rawTotal);
  if (rawPaisa <= 0n) {
    return { rawTotal: 0, roundOff: 0, roundedTotal: 0 };
  }
  const rupees = rawPaisa / 100n;
  const remPaisa = rawPaisa % 100n;
  const roundedRupees = remPaisa >= 50n ? rupees + 1n : rupees;
  const roundedPaisa = roundedRupees * 100n;
  const roundOffPaisa = roundedPaisa - rawPaisa;

  return {
    rawTotal: paisaToNumber(rawPaisa),
    roundOff: paisaToNumber(roundOffPaisa),
    roundedTotal: paisaToNumber(roundedPaisa),
  };
}

/**
 * Sums line amounts cleanly in exact minor units (paisa), applies discount
 * (either flat 'amount' in NPR or 'percent' of subtotal), clamps discount to [0, subtotal],
 * and returns `{ subtotal, discount, total }` all rounded to 2 decimals.
 */
export function calculateBillTotals(
  items: BillLineItem[],
  discountValue: number = 0,
  discountType: 'amount' | 'percent' = 'amount',
): { subtotal: number; discount: number; total: number } {
  let subtotalPaisa = 0n;
  for (const item of items) {
    if (Number.isFinite(item.amount) && item.amount > 0) {
      subtotalPaisa += toPaisa(item.amount);
    }
  }

  let discountPaisa = 0n;
  if (Number.isFinite(discountValue) && discountValue > 0 && subtotalPaisa > 0n) {
    if (discountType === 'percent') {
      const pctDec = parseDecimal(discountValue);
      // subtotal = subtotalPaisa * 10^-2; percent factor = pctDec.digits * 10^-(pctDec.scale + 2)
      const productDigits = subtotalPaisa * pctDec.digits;
      const totalScale = 2 + pctDec.scale + 2;
      discountPaisa = roundScaledToMinorUnits({ digits: productDigits, scale: totalScale }, 2);
    } else {
      discountPaisa = toPaisa(discountValue);
    }
  }

  if (discountPaisa < 0n) {
    discountPaisa = 0n;
  }
  if (discountPaisa > subtotalPaisa) {
    discountPaisa = subtotalPaisa;
  }

  const totalPaisa = subtotalPaisa - discountPaisa;

  return {
    subtotal: paisaToNumber(subtotalPaisa),
    discount: paisaToNumber(discountPaisa),
    total: paisaToNumber(totalPaisa),
  };
}

/**
 * Computes complete Nepal billing totals with optional VAT (default 13%) and
 * optional whole-rupee Round Off using exact BigInt paisa math.
 * Guarantees: subtotal - discount + vatAmount + roundOff === total exactly.
 */
export function calculateBillTotalsWithTax(
  items: BillLineItem[],
  discountValue: number = 0,
  discountType: 'amount' | 'percent' = 'amount',
  vatEnabled: boolean = false,
  vatRate: number = 13,
  roundToWhole: boolean = true,
): {
  subtotal: number;
  discount: number;
  taxableAmount: number;
  vatEnabled: boolean;
  vatRate: number;
  vatAmount: number;
  rawTotal: number;
  roundOff: number;
  total: number;
} {
  const base = calculateBillTotals(items, discountValue, discountType);
  const taxablePaisa = toPaisa(base.total);

  let vatPaisa = 0n;
  const effectiveVatRate = vatEnabled && Number.isFinite(vatRate) && vatRate > 0 ? vatRate : 0;
  if (vatEnabled && effectiveVatRate > 0 && taxablePaisa > 0n) {
    const rateDec = parseDecimal(effectiveVatRate);
    // taxable = taxablePaisa * 10^-2; rate factor = rateDec.digits * 10^-(rateDec.scale + 2)
    vatPaisa = roundScaledToMinorUnits(
      { digits: taxablePaisa * rateDec.digits, scale: 2 + rateDec.scale + 2 },
      2,
    );
  }

  const rawTotalPaisa = taxablePaisa + vatPaisa;
  const rawTotal = paisaToNumber(rawTotalPaisa);
  const rounded = roundToWhole
    ? computeRoundOff(rawTotal)
    : { rawTotal, roundOff: 0, roundedTotal: rawTotal };

  return {
    subtotal: base.subtotal,
    discount: base.discount,
    taxableAmount: paisaToNumber(taxablePaisa),
    vatEnabled,
    vatRate: effectiveVatRate,
    vatAmount: paisaToNumber(vatPaisa),
    rawTotal: rounded.rawTotal,
    roundOff: rounded.roundOff,
    total: rounded.roundedTotal,
  };
}

/**
 * Computes the Daily Sales Summary for a specific local `YYYY-MM-DD` dateKey
 * across all payment methods using exact minor-unit accumulation.
 */
export function computeDailySalesSummary(bills: Bill[], dateKey: string): DailySalesSummary {
  const matchingBills = bills.filter((bill) => bill.dateKey === dateKey);

  let totalSalesPaisa = 0n;
  let cashSalesPaisa = 0n;
  let qrSalesPaisa = 0n;
  let cardSalesPaisa = 0n;
  let otherSalesPaisa = 0n;
  let creditSalesPaisa = 0n;
  let totalDiscountsPaisa = 0n;

  for (const bill of matchingBills) {
    const billTotalPaisa = toPaisa(bill.total);
    const billDiscountPaisa = toPaisa(bill.discount);

    totalSalesPaisa += billTotalPaisa;
    totalDiscountsPaisa += billDiscountPaisa;

    switch (bill.paymentMethod) {
      case 'CASH':
        cashSalesPaisa += billTotalPaisa;
        break;
      case 'QR':
        qrSalesPaisa += billTotalPaisa;
        break;
      case 'CARD':
        cardSalesPaisa += billTotalPaisa;
        break;
      case 'OTHER':
        otherSalesPaisa += billTotalPaisa;
        break;
      case 'CREDIT':
        creditSalesPaisa += billTotalPaisa;
        break;
    }
  }

  return {
    dateKey,
    totalSales: paisaToNumber(totalSalesPaisa),
    totalBills: matchingBills.length,
    cashSales: paisaToNumber(cashSalesPaisa),
    qrSales: paisaToNumber(qrSalesPaisa),
    cardSales: paisaToNumber(cardSalesPaisa),
    otherSales: paisaToNumber(otherSalesPaisa),
    creditSales: paisaToNumber(creditSalesPaisa),
    totalDiscounts: paisaToNumber(totalDiscountsPaisa),
    bills: matchingBills,
  };
}

export interface CustomerLedgerSummary {
  customerId: string;
  totalPurchased: number;
  totalCreditBilled: number;
  totalPaidAtBilling: number;
  totalPaymentsReceived: number;
  totalPaid: number;
  /** Positive = customer owes shop (बाँकी); Negative = advance (अग्रिम); 0 = clear */
  balanceDue: number;
  totalBills: number;
  totalCreditBills: number;
  totalItemsCount: number;
  lastActivityAt: number;
  bills: Bill[];
  payments: CustomerPayment[];
}

/**
 * Computes exact customer ledger totals using BigInt paisa math.
 * - Non-credit bills linked to the customer are counted in totalPurchased and totalPaidAtBilling.
 * - Credit bills count bill.total in totalPurchased, bill.paidAmount (default 0) in totalPaidAtBilling,
 *   and remaining (total - paidAmount) increases balanceDue.
 * - Subsequent CustomerPayment records reduce balanceDue.
 */
export function computeCustomerLedgerSummary(
  customerId: string,
  allBills: Bill[],
  allPayments: CustomerPayment[],
): CustomerLedgerSummary {
  const customerBills = allBills
    .filter((b) => b.customerId === customerId)
    .sort((a, b) => b.createdAt - a.createdAt || b.billSequence - a.billSequence);

  const customerPayments = allPayments
    .filter((p) => p.customerId === customerId)
    .sort((a, b) => b.createdAt - a.createdAt);

  let totalPurchasedPaisa = 0n;
  let totalCreditBilledPaisa = 0n;
  let totalPaidAtBillingPaisa = 0n;
  let totalPaymentsReceivedPaisa = 0n;
  let totalCreditBills = 0;
  let totalItemsCount = 0;
  let lastActivityAt = 0;

  for (const bill of customerBills) {
    const billTotalPaisa = toPaisa(bill.total);
    totalPurchasedPaisa += billTotalPaisa;
    totalItemsCount += bill.items.length;
    if (bill.createdAt > lastActivityAt) {
      lastActivityAt = bill.createdAt;
    }

    if (bill.paymentMethod === 'CREDIT') {
      totalCreditBills += 1;
      const paidNowPaisa =
        typeof bill.paidAmount === 'number' && Number.isFinite(bill.paidAmount) && bill.paidAmount > 0
          ? toPaisa(Math.min(bill.paidAmount, bill.total))
          : 0n;
      const creditDuePaisa = billTotalPaisa - paidNowPaisa;
      totalPaidAtBillingPaisa += paidNowPaisa;
      totalCreditBilledPaisa += creditDuePaisa;
    } else {
      totalPaidAtBillingPaisa += billTotalPaisa;
    }
  }

  for (const payment of customerPayments) {
    if (Number.isFinite(payment.amount) && payment.amount > 0) {
      totalPaymentsReceivedPaisa += toPaisa(payment.amount);
    }
    if (payment.createdAt > lastActivityAt) {
      lastActivityAt = payment.createdAt;
    }
  }

  const totalPaidPaisa = totalPaidAtBillingPaisa + totalPaymentsReceivedPaisa;
  const balanceDuePaisa = totalPurchasedPaisa - totalPaidPaisa;

  return {
    customerId,
    totalPurchased: paisaToNumber(totalPurchasedPaisa),
    totalCreditBilled: paisaToNumber(totalCreditBilledPaisa),
    totalPaidAtBilling: paisaToNumber(totalPaidAtBillingPaisa),
    totalPaymentsReceived: paisaToNumber(totalPaymentsReceivedPaisa),
    totalPaid: paisaToNumber(totalPaidPaisa),
    balanceDue: paisaToNumber(balanceDuePaisa),
    totalBills: customerBills.length,
    totalCreditBills,
    totalItemsCount,
    lastActivityAt,
    bills: customerBills,
    payments: customerPayments,
  };
}
