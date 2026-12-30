export type Language = 'en' | 'ne';

export type UnitType = 'KG' | 'Gram' | 'Liter' | 'ML' | 'Piece' | 'Packet' | 'Box';

export type PaymentMethod = 'CASH' | 'QR' | 'CARD' | 'OTHER' | 'CREDIT';

export type PaperSize = '58mm' | '80mm' | 'A4';

export type PrinterConnectionType = 'browser' | 'bluetooth' | 'network';

export interface Customer {
  id: string;
  nameEn: string;
  nameNe: string;
  phone?: string;
  address?: string;
  panVat?: string;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CustomerPayment {
  id: string;
  customerId: string;
  amount: number;
  method: 'CASH' | 'QR' | 'CARD' | 'OTHER';
  dateKey: string;
  createdAt: number;
  note?: string;
}

export interface GroceryItem {
  id: string;
  nameEn: string;
  nameNe: string;
  price: number;
  unit: UnitType;
  /** Number of individual pieces inside 1 Box/Carton (e.g., 30 pcs for Rum Pum) */
  piecesPerBox?: number;
  /** Optional custom selling price per piece (if omitted, auto-calculates price / piecesPerBox) */
  piecePrice?: number;
  /** Optional internal purchase/cost price per Box or unit (never printed on customer bills) */
  costPrice?: number;
  barcode?: string;
  createdAt: number;
  updatedAt: number;
}

export interface BillLineItem {
  id: string;
  itemId?: string;
  nameEn: string;
  nameNe: string;
  quantity: number;
  quantityUnit: UnitType;
  rate: number;
  rateUnit: UnitType;
  /** Retained when billing a Box/Carton item so edits can switch between Box & Piece */
  piecesPerBox?: number;
  amount: number;
  isCustom?: boolean;
}

export interface Bill {
  id: string;
  billNumber: string;
  billSequence: number;
  createdAt: number;
  updatedAt?: number;
  dateKey: string;
  items: BillLineItem[];
  subtotal: number;
  discount: number;
  discountType?: 'amount' | 'percent';
  discountValue?: number;
  vatEnabled?: boolean;
  vatRate?: number;
  taxableAmount?: number;
  vatAmount?: number;
  roundOff?: number;
  total: number;
  paymentMethod: PaymentMethod;
  customerId?: string;
  paidAmount?: number;
  dueAmount?: number;
  /** Total NPR equivalent tendered by customer for CASH payment */
  cashReceived?: number;
  /** Change returned to customer in NPR */
  changeReturned?: number;
  /** Currency handed over by customer ('NPR' or 'INR') */
  receivedCurrency?: 'NPR' | 'INR';
  /** Original Indian Rupee amount handed over if receivedCurrency === 'INR' */
  receivedInrAmount?: number;
  /** Batta (बट्टा) applied in NPR when receivedCurrency === 'INR' */
  exchangeBatta?: number;
  customerName?: string;
  customerPhone?: string;
  customerPanVat?: string;
  language: Language;
}

export interface PrinterConfig {
  paperSize: PaperSize;
  connectionType: PrinterConnectionType;
  bluetoothAddress?: string;
  bluetoothName?: string;
  networkHost?: string;
  networkPort?: number;
  autoPrint: boolean;
}

export interface ShopSettings {
  id: 'shop_settings';
  shopNameEn: string;
  shopNameNe: string;
  address: string;
  addressNe?: string;
  phone: string;
  panVatNumber: string;
  proprietorName?: string;
  currency: 'NPR';
  defaultLanguage: Language;
  defaultVatEnabled?: boolean;
  printer: PrinterConfig;
  updatedAt?: number;
}

export interface DailySalesSummary {
  dateKey: string;
  totalSales: number;
  totalBills: number;
  cashSales: number;
  qrSales: number;
  cardSales: number;
  otherSales: number;
  creditSales?: number;
  totalDiscounts: number;
  bills: Bill[];
}

export interface BackupPayload {
  app: 'MY_KIRANA_BILL';
  version: number;
  exportedAt: string;
  settings: ShopSettings;
  items: GroceryItem[];
  bills: Bill[];
  customers?: Customer[];
  customerPayments?: CustomerPayment[];
  lastBillSequence: number;
}
