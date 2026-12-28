import type { Bill, PrinterConnectionType, ShopSettings } from '../types';
import { renderReceiptToEscPosRaster, uint8ArrayToBase64 } from './escpos';
import {
  isNativeAndroid,
  ThermalPrinter,
  type BluetoothPrinterDevice,
} from './nativeBluetoothPlugin';
import { createSampleTestBill, formatReceiptText } from './receiptFormatter';
import { loadThermalPrinterSettings } from '../services/thermalPrinterConfigService';

export type { BluetoothPrinterDevice };

export interface PlatformPrintCapabilities {
  isAndroidNative: boolean;
  supportsBluetoothDirect: boolean;
  supportsBrowserPrint: boolean;
  supportsNetworkPrint: boolean;
  browserBluetoothNoteEn: string;
  browserBluetoothNoteNe: string;
}

export interface PrintResult {
  success: boolean;
  method: PrinterConnectionType;
  message: string;
}

export function getPlatformPrintCapabilities(): PlatformPrintCapabilities {
  const androidNative = isNativeAndroid();
  return {
    isAndroidNative: androidNative,
    supportsBluetoothDirect: androidNative,
    supportsBrowserPrint: typeof window !== 'undefined' && typeof window.print === 'function',
    supportsNetworkPrint: typeof fetch === 'function',
    browserBluetoothNoteEn:
      'Direct Bluetooth ESC/POS thermal printing requires the Android APK. In web browsers, use Browser Print / PDF (works with USB/OS thermal drivers) or a LAN network print bridge.',
    browserBluetoothNoteNe:
      'प्रत्यक्ष ब्लुटुथ (Bluetooth ESC/POS) थर्मल प्रिन्टिङका लागि Android APK आवश्यक पर्छ। वेब ब्राउजरमा Browser Print / PDF वा नेटवर्क प्रिन्ट ब्रिज प्रयोग गर्नुहोस्।',
  };
}

export async function listBluetoothPrinters(): Promise<BluetoothPrinterDevice[]> {
  if (!isNativeAndroid()) {
    throw new Error(
      'Direct Bluetooth ESC/POS printing requires the Android APK. Please use Browser Print on web.'
    );
  }

  const perm = await ThermalPrinter.requestPermissions();
  if (!perm.granted) {
    throw new Error('Bluetooth permission was denied. Please grant Bluetooth access in Android settings.');
  }

  const availability = await ThermalPrinter.isAvailable();
  if (!availability.available) {
    throw new Error('Bluetooth hardware is not available on this device.');
  }
  if (!availability.bluetoothEnabled) {
    throw new Error('Bluetooth is turned off. Please enable Bluetooth and try again.');
  }

  const result = await ThermalPrinter.listPairedDevices();
  return result.devices ?? [];
}

export async function connectBluetoothPrinter(
  address: string
): Promise<{ connected: boolean; name?: string; address: string }> {
  if (!isNativeAndroid()) {
    throw new Error(
      'Direct Bluetooth ESC/POS connection requires the Android APK. Please use Browser Print on web.'
    );
  }
  if (!address.trim()) {
    throw new Error('Bluetooth printer MAC address is required.');
  }

  const perm = await ThermalPrinter.requestPermissions();
  if (!perm.granted) {
    throw new Error('Bluetooth permission was denied.');
  }

  return ThermalPrinter.connect({ address: address.trim() });
}

export async function disconnectBluetoothPrinter(): Promise<void> {
  if (!isNativeAndroid()) return;
  await ThermalPrinter.disconnect();
}

export async function getPrinterConnectionStatus(): Promise<{
  connected: boolean;
  address?: string;
  name?: string;
}> {
  if (!isNativeAndroid()) {
    return { connected: false };
  }
  try {
    return await ThermalPrinter.getConnectionStatus();
  } catch {
    return { connected: false };
  }
}

async function printViaBluetooth(bill: Bill, settings: ShopSettings): Promise<PrintResult> {
  if (!isNativeAndroid()) {
    return {
      success: false,
      method: 'bluetooth',
      message:
        'Direct Bluetooth ESC/POS printing requires the Android APK. Please switch to Browser Print / PDF in Printer Settings or install the Android APK.',
    };
  }

  try {
    const perm = await ThermalPrinter.requestPermissions();
    if (!perm.granted) {
      return {
        success: false,
        method: 'bluetooth',
        message: 'Bluetooth permission denied. Allow Bluetooth permission to print.',
      };
    }

    const availability = await ThermalPrinter.isAvailable();
    if (!availability.available || !availability.bluetoothEnabled) {
      return {
        success: false,
        method: 'bluetooth',
        message: 'Bluetooth is unavailable or turned off. Please turn on Bluetooth.',
      };
    }

    const targetAddress = settings.printer.bluetoothAddress?.trim();
    const status = await ThermalPrinter.getConnectionStatus();

    if (!status.connected || (targetAddress && status.address !== targetAddress)) {
      if (!targetAddress) {
        return {
          success: false,
          method: 'bluetooth',
          message: 'No Bluetooth printer selected. Pair and select a printer in Printer Settings.',
        };
      }
      const conn = await ThermalPrinter.connect({ address: targetAddress });
      if (!conn.connected) {
        return {
          success: false,
          method: 'bluetooth',
          message: `Could not connect to Bluetooth printer (${targetAddress}).`,
        };
      }
    }

    const escPosBytes = await renderReceiptToEscPosRaster(bill, settings);
    const data = uint8ArrayToBase64(escPosBytes);
    const printResult = await ThermalPrinter.printRawBase64({ data });

    if (!printResult.printed) {
      return {
        success: false,
        method: 'bluetooth',
        message: 'Thermal printer failed to accept print data.',
      };
    }

    return {
      success: true,
      method: 'bluetooth',
      message: `Receipt printed via Bluetooth (${printResult.bytesWritten} bytes).`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      method: 'bluetooth',
      message: `Bluetooth print failed: ${detail}`,
    };
  }
}

async function printViaNetwork(bill: Bill, settings: ShopSettings): Promise<PrintResult> {
  const host = settings.printer.networkHost?.trim();
  const port = settings.printer.networkPort || 9100;

  if (!host) {
    return {
      success: false,
      method: 'network',
      message: 'Network printer host/IP is not configured. Enter Host IP in Printer Settings.',
    };
  }

  const endpoint = `http://${host}:${port}/print`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const escPosBytes = await renderReceiptToEscPosRaster(bill, settings);
    const base64Data = uint8ArrayToBase64(escPosBytes);
    const plainText = formatReceiptText(bill, settings);

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        data: base64Data,
        encoding: 'base64',
        text: plainText,
        paperSize: settings.printer.paperSize,
        billNumber: bill.billNumber,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        success: false,
        method: 'network',
        message: `Network printer responded with HTTP ${response.status} (${endpoint}).`,
      };
    }

    return {
      success: true,
      method: 'network',
      message: `Receipt sent to network printer (${host}:${port}).`,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const detail = isAbort
      ? 'Connection timed out after 8 seconds'
      : err instanceof Error
        ? err.message
        : String(err);
    return {
      success: false,
      method: 'network',
      message: `Network printer unreachable at ${endpoint}: ${detail}`,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

function ensureDynamicPrintPageStyle(paperSize: ShopSettings['printer']['paperSize']): void {
  if (typeof document === 'undefined' || !document.head) return;
  const styleId = 'kirana-dynamic-page-style';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }
  if (paperSize === 'A4') {
    styleEl.textContent = '@page { size: A4 portrait; margin: 8mm; }';
    return;
  }
  const thermal = loadThermalPrinterSettings();
  const widthMm = paperSize === '80mm' ? 80 : 58;
  const margins = `${thermal.marginTopMm}mm ${thermal.marginRightMm}mm ${thermal.marginBottomMm}mm ${thermal.marginLeftMm}mm`;
  styleEl.textContent = `@page { size: ${widthMm}mm auto; margin: ${margins}; }`;
}

function printViaBrowser(settings: ShopSettings): PrintResult {
  if (typeof document !== 'undefined' && document.body) {
    document.body.dataset.printPaper = settings.printer.paperSize;
    ensureDynamicPrintPageStyle(settings.printer.paperSize);
  }

  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    return {
      success: false,
      method: 'browser',
      message: 'Browser printing is not supported in this environment.',
    };
  }

  try {
    window.print();
    return {
      success: true,
      method: 'browser',
      message: `Browser print dialog opened (${settings.printer.paperSize}).`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      method: 'browser',
      message: `Browser print failed: ${detail}`,
    };
  }
}

export async function printBill(bill: Bill, settings: ShopSettings): Promise<PrintResult> {
  const method = settings.printer.connectionType;
  if (method === 'bluetooth') {
    return printViaBluetooth(bill, settings);
  }
  if (method === 'network') {
    return printViaNetwork(bill, settings);
  }
  return printViaBrowser(settings);
}

export async function testPrint(settings: ShopSettings): Promise<PrintResult> {
  const sampleBill = createSampleTestBill(settings);
  return printBill(sampleBill, settings);
}
