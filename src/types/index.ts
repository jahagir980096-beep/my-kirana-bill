export type Language = 'en' | 'ne';

export type UnitType = 'KG' | 'Gram' | 'Liter' | 'ML' | 'Piece' | 'Packet';

export type PaymentMethod = 'CASH' | 'QR' | 'CARD' | 'OTHER';

export type PaperSize = '58mm' | '80mm' | 'A4';

export type PrinterConnectionType = 'browser' | 'bluetooth' | 'network';

export interface GroceryItem {
  id: string;
  nameEn: string;
  nameNe: string;
  price: number;
  unit: UnitType;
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
  amount: number;
  isCustom?: boolean;
}

export interface Bill {
  id: string;
  billNumber: string;
  billSequence: number;
  createdAt: number;
  dateKey: string;
  items: BillLineItem[];
  subtotal: number;
  discount: number;
  discountType?: 'amount' | 'percent';
  discountValue?: number;
  total: number;
  paymentMethod: PaymentMethod;
  customerName?: string;
  customerPhone?: string;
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
  phone: string;
  panVatNumber: string;
  currency: 'NPR';
  defaultLanguage: Language;
  printer: PrinterConfig;
}

export interface DailySalesSummary {
  dateKey: string;
  totalSales: number;
  totalBills: number;
  cashSales: number;
  qrSales: number;
  cardSales: number;
  otherSales: number;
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
  lastBillSequence: number;
}
