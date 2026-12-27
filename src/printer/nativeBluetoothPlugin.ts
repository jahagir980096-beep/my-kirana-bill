import { Capacitor, registerPlugin } from '@capacitor/core';

export interface BluetoothPrinterDevice {
  name: string;
  address: string;
}

export interface ThermalPrinterPlugin {
  isAvailable(): Promise<{ available: boolean; bluetoothEnabled: boolean }>;
  requestPermissions(): Promise<{ granted: boolean }>;
  listPairedDevices(): Promise<{ devices: BluetoothPrinterDevice[] }>;
  connect(options: {
    address: string;
  }): Promise<{ connected: boolean; name?: string; address: string }>;
  disconnect(): Promise<{ disconnected: boolean }>;
  getConnectionStatus(): Promise<{
    connected: boolean;
    address?: string;
    name?: string;
  }>;
  printRawBase64(options: {
    data: string;
  }): Promise<{ printed: boolean; bytesWritten: number }>;
}

export const ThermalPrinter = registerPlugin<ThermalPrinterPlugin>('ThermalPrinter');

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}
