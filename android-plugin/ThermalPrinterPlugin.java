package np.com.mykiranabill.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native Android Bluetooth Classic (SPP / RFCOMM) Thermal Printer Plugin for Capacitor.
 * Supports 58mm and 80mm ESC/POS thermal receipt printers (including 1-bit raster Devanagari).
 */
@CapacitorPlugin(
    name = "ThermalPrinter",
    permissions = {
        @Permission(
            alias = "bluetooth",
            strings = {
                Manifest.permission.BLUETOOTH,
                Manifest.permission.BLUETOOTH_ADMIN
            }
        ),
        @Permission(
            alias = "bluetoothAndroid12",
            strings = {
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_SCAN
            }
        )
    }
)
public class ThermalPrinterPlugin extends Plugin {

    private static final UUID SPP_UUID =
        UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final int WRITE_CHUNK_BYTES = 512;
    private static final long CHUNK_DELAY_MS = 15L;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();

    private BluetoothSocket bluetoothSocket;
    private OutputStream outputStream;
    private String connectedAddress;
    private String connectedName;

    @Override
    protected void handleOnDestroy() {
        closeSocketQuietly();
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    private BluetoothAdapter getBluetoothAdapter() {
        Context context = getContext();
        if (context != null) {
            BluetoothManager manager =
                (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
            if (manager != null && manager.getAdapter() != null) {
                return manager.getAdapter();
            }
        }
        return BluetoothAdapter.getDefaultAdapter();
    }

    private boolean hasBluetoothPermissions() {
        Context context = getContext();
        if (context == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return (
                ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) ==
                    PackageManager.PERMISSION_GRANTED &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_SCAN) ==
                    PackageManager.PERMISSION_GRANTED
            );
        }
        return (
            ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH) ==
                PackageManager.PERMISSION_GRANTED &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_ADMIN) ==
                PackageManager.PERMISSION_GRANTED
        );
    }

    private synchronized void closeSocketQuietly() {
        if (outputStream != null) {
            try {
                outputStream.flush();
            } catch (IOException ignored) {
                // Ignore flush failures on closing socket
            }
            try {
                outputStream.close();
            } catch (IOException ignored) {
                // Ignore close failures
            }
            outputStream = null;
        }

        if (bluetoothSocket != null) {
            try {
                bluetoothSocket.close();
            } catch (IOException ignored) {
                // Ignore close failures
            }
            bluetoothSocket = null;
        }

        connectedAddress = null;
        connectedName = null;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        BluetoothAdapter adapter = getBluetoothAdapter();
        JSObject result = new JSObject();
        result.put("available", adapter != null);
        result.put("bluetoothEnabled", adapter != null && adapter.isEnabled());
        call.resolve(result);
    }

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        if (hasBluetoothPermissions()) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }

        String alias = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            ? "bluetoothAndroid12"
            : "bluetooth";
        requestPermissionForAlias(alias, call, "bluetoothPermissionsCallback");
    }

    @PermissionCallback
    private void bluetoothPermissionsCallback(PluginCall call) {
        String alias = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            ? "bluetoothAndroid12"
            : "bluetooth";
        boolean granted =
            getPermissionState(alias) == PermissionState.GRANTED || hasBluetoothPermissions();
        JSObject result = new JSObject();
        result.put("granted", granted);
        call.resolve(result);
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void listPairedDevices(PluginCall call) {
        if (!hasBluetoothPermissions()) {
            call.reject("Bluetooth permission not granted.");
            return;
        }

        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            call.reject("Bluetooth hardware is not available on this device.");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("Bluetooth is disabled. Please turn on Bluetooth.");
            return;
        }

        try {
            Set<BluetoothDevice> bondedDevices = adapter.getBondedDevices();
            JSArray devices = new JSArray();
            if (bondedDevices != null) {
                for (BluetoothDevice device : bondedDevices) {
                    JSObject item = new JSObject();
                    String name = device.getName();
                    item.put(
                        "name",
                        (name != null && !name.trim().isEmpty()) ? name.trim() : device.getAddress()
                    );
                    item.put("address", device.getAddress());
                    devices.put(item);
                }
            }
            JSObject result = new JSObject();
            result.put("devices", devices);
            call.resolve(result);
        } catch (SecurityException ex) {
            call.reject("Bluetooth permission error: " + ex.getMessage());
        }
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void connect(PluginCall call) {
        final String address = call.getString("address");
        if (address == null || address.trim().isEmpty()) {
            call.reject("Bluetooth printer MAC address is required.");
            return;
        }

        if (!hasBluetoothPermissions()) {
            call.reject("Bluetooth permission not granted.");
            return;
        }

        final BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Bluetooth is unavailable or turned off.");
            return;
        }

        final String trimmedAddress = address.trim();
        ioExecutor.execute(() -> {
            closeSocketQuietly();

            try {
                if (adapter.isDiscovering()) {
                    adapter.cancelDiscovery();
                }
            } catch (SecurityException ignored) {
                // Continue even if discovery cancel is restricted
            }

            BluetoothDevice device;
            try {
                device = adapter.getRemoteDevice(trimmedAddress);
            } catch (IllegalArgumentException ex) {
                call.reject("Invalid Bluetooth MAC address: " + trimmedAddress);
                return;
            }

            BluetoothSocket sock = null;
            try {
                sock = device.createRfcommSocketToServiceRecord(SPP_UUID);
                sock.connect();
            } catch (IOException primaryEx) {
                if (sock != null) {
                    try {
                        sock.close();
                    } catch (IOException ignored) {
                        // Ignore cleanup error
                    }
                }
                // Fallback to insecure RFCOMM for budget 58mm/80mm thermal printers
                try {
                    sock = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
                    sock.connect();
                } catch (IOException fallbackEx) {
                    if (sock != null) {
                        try {
                            sock.close();
                        } catch (IOException ignored) {
                            // Ignore cleanup error
                        }
                    }
                    call.reject("Failed to connect to printer: " + fallbackEx.getMessage());
                    return;
                }
            } catch (SecurityException secEx) {
                call.reject("Bluetooth security error: " + secEx.getMessage());
                return;
            }

            try {
                OutputStream stream = sock.getOutputStream();
                String deviceName = device.getName();
                synchronized (ThermalPrinterPlugin.this) {
                    bluetoothSocket = sock;
                    outputStream = stream;
                    connectedAddress = trimmedAddress;
                    connectedName =
                        (deviceName != null && !deviceName.trim().isEmpty())
                            ? deviceName.trim()
                            : trimmedAddress;
                }

                JSObject result = new JSObject();
                result.put("connected", true);
                result.put("address", connectedAddress);
                result.put("name", connectedName);
                call.resolve(result);
            } catch (IOException ex) {
                closeSocketQuietly();
                call.reject("Connected but failed to open printer stream: " + ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        ioExecutor.execute(() -> {
            closeSocketQuietly();
            JSObject result = new JSObject();
            result.put("disconnected", true);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void getConnectionStatus(PluginCall call) {
        JSObject result = new JSObject();
        synchronized (this) {
            boolean connected =
                bluetoothSocket != null && bluetoothSocket.isConnected() && outputStream != null;
            result.put("connected", connected);
            if (connected) {
                result.put("address", connectedAddress);
                result.put("name", connectedName);
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void printRawBase64(PluginCall call) {
        final String data = call.getString("data");
        if (data == null || data.trim().isEmpty()) {
            call.reject("Print data (base64) is required.");
            return;
        }

        final byte[] payload;
        try {
            payload = Base64.decode(data, Base64.DEFAULT);
        } catch (IllegalArgumentException ex) {
            call.reject("Invalid Base64 print payload: " + ex.getMessage());
            return;
        }

        if (payload.length == 0) {
            call.reject("Decoded print payload is empty.");
            return;
        }

        ioExecutor.execute(() -> {
            OutputStream stream;
            BluetoothSocket sock;
            synchronized (ThermalPrinterPlugin.this) {
                sock = bluetoothSocket;
                stream = outputStream;
            }

            if (sock == null || !sock.isConnected() || stream == null) {
                call.reject("Printer is not connected. Connect to a Bluetooth printer first.");
                return;
            }

            try {
                int offset = 0;
                while (offset < payload.length) {
                    int length = Math.min(WRITE_CHUNK_BYTES, payload.length - offset);
                    stream.write(payload, offset, length);
                    stream.flush();
                    offset += length;

                    if (offset < payload.length) {
                        try {
                            Thread.sleep(CHUNK_DELAY_MS);
                        } catch (InterruptedException interrupted) {
                            Thread.currentThread().interrupt();
                            break;
                        }
                    }
                }

                JSObject result = new JSObject();
                result.put("printed", true);
                result.put("bytesWritten", payload.length);
                call.resolve(result);
            } catch (IOException ex) {
                closeSocketQuietly();
                call.reject("Failed while writing to thermal printer: " + ex.getMessage());
            }
        });
    }
}
