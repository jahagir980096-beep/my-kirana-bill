# MY KIRANA BILL — Offline-First Nepal Grocery Shop Billing POS (v1.0.6)

**MY KIRANA BILL** is a fast, simple, 100% offline-first Point-of-Sale (POS) billing app built specifically for Nepal–India border grocery (*Kirana*) shops. Available as a **Windows Desktop App (`.exe`)**, **Android Mobile App (`.apk`)**, and **Installable Web App (PWA)**, it supports **English and Nepali (नेपाली)** bilingual billing, **Smart Weight & Quantity Calculation** (Gram/KG, ML/Liter, Piece, Packet) with exact NPR/INR math, **58mm / 80mm / A4 receipt printing** (including Devanagari Unicode raster printing on Android Bluetooth printers), **Direct WhatsApp Billing**, **Customer Credit / Udhar Khata**, and **Username + Password Secured Local Wi-Fi Sync**.

> **Created by Jahagir** • WhatsApp / Call: **+977 9800961009**
>
> **Promo Video (TikTok 9:16 Full HD MP4):** [`public/promo/MY-KIRANA-BILL-TikTok-HD.mp4`](public/promo/MY-KIRANA-BILL-TikTok-HD.mp4) (`1080×1920`, H.264 + AAC, showcasing Web App, Windows `.exe`, and Android `.apk`).

> **Focused & Safe by Design**
> - **Zero bloat:** No subscriptions, no mandatory cloud server, and no dummy sales data.
> - **Bills are never auto-deleted:** Saved bills remain permanently in local IndexedDB storage, support **in-place editing (keeping the same Bill No.)**, and are safely merged (never overwritten or wiped) during JSON backup restore.
> - **Automated GitHub Releases:** Pushing to `main`/`master` (or tagging `v*`) triggers `.github/workflows/release-exe-apk.yml` to build and publish `My-Kirana-Bill-Setup-<ver>.exe`, `My-Kirana-Bill-<ver>.apk`, and `My-Kirana-Bill-Update-<ver>.zip` (with `.sha256` checksum).

---

## Features (v1.0.6)

- **Clean Billing Dashboard:** `New Bill`, `Today's Total Sales (आजको कुल बिक्री)`, `Today's Total Bills`, `Today's Cash Sales`, `Bill History`, `Manage Items`, `Credit / Udhar Khata`, and `Printer Settings`.
- **In-Place Bill Edit:** Edit any saved bill from `Bill History` or the receipt viewer while keeping the original Bill No., date, and sequence intact.
- **Compact Mobile Receipt Viewer:** Clean mobile-friendly receipt preview with quick `58mm` / `80mm` / `A4` switching, `Reprint`, `Save PDF`, `Save PNG`, `Copy`, and **1-click Direct WhatsApp Bill Send**.
- **Username + Password Local Wi-Fi Sync:** Sync bills, items, customers, and settings across your Windows PC and Android phones directly over shop Wi-Fi with scrypt-hashed username + password authentication (no cloud required).
- **Dual B.S. / A.D. Date & NPR ↔ INR Batta:** Full Bikram Sambat and Gregorian calendar support plus Nepal–India currency conversion.
- **Smart Weight Calculator:** Instant one-tap presets (`100g`, `250g`, `500g`, `750g`, `1 KG`, `1.5 KG`, `2 KG`, `5 KG`; `100ml`–`2 Liter`) and decimal entry (`0.25`, `0.50`, `0.75`, `1.25 KG`) using exact integer minor-unit arithmetic (no floating-point rounding bugs).
- **12 Preloaded Nepali Grocery Items:** Rice (`चामल`), Dal (`दाल`), Wheat Flour (`आटा`), Sugar (`चिनी`), Salt (`नुन`), Cooking Oil (`तेल`), Potato (`आलु`), Onion (`प्याज`), Tomato (`टमाटर`), Gram (`चना`), Tea (`चिया`), and Spices (`मसला`) — fully editable, plus one-off manual custom items during billing.
- **Payment Methods & Daily Sales Report:** Tracks `CASH`, `QR`, `CARD`, `CREDIT`, and `OTHER` payments plus total discounts, VAT (`13%`), and daily bill counts.
- **Auto-Backup & Safe Close:** Automatic JSON + Excel + ZIP backup support with close confirmation prompt so shop data stays protected.
- **Bilingual UI & Receipts:** Instant `EN / नेपाली` switch across all screens, with bilingual receipts (`Rice (चामल)`, `धन्यवाद! फेरि आउनुहोला।`).
- **100% Offline Ready:** Works with zero internet connection via IndexedDB and Service Worker / PWA caching.

---

## 1. Quick Start — Instant Zero-Setup Offline Web App (`standalone/`)

Want to run **MY KIRANA BILL** immediately without installing Node.js or any packages?

1. Open `standalone/index.html` directly in any modern browser (Chrome, Edge, Safari, Firefox), **or** serve the `standalone/` folder over a local HTTP server:
   ```bash
   cd standalone
   python3 -m http.server 8080
   ```
   Then open `http://localhost:8080` in your browser.
2. All items, bills, and shop settings are saved automatically in your browser's **IndexedDB** (`my-kirana-bill-db`) and persist across reloads and offline restarts.
3. No external dependencies, CDNs, or internet connection are required.

---

## 2. React + TypeScript Web & PWA Development

The full source codebase lives in `src/` and uses **React 19, TypeScript, Tailwind CSS v4, Vite 6, `vite-plugin-pwa`, `idb`, and Capacitor 7**.

### Prerequisites
- **Node.js 20+** (Node 22+ recommended for running the zero-dependency verification script)
- **npm 10+**

### Install & Run Locally
```bash
# 1. Install dependencies
npm install

# 2. Start local development server
npm run dev

# 3. Type-check and run unit + UI integration tests (Vitest)
npm run typecheck
npm test

# 4. Run zero-dependency verification suite (Node 22+, works even without node_modules)
node --experimental-strip-types scripts/verify-all.mjs

# 5. Build production Web + PWA bundle into dist/
npm run build

# 6. Preview the production PWA build locally
npm run preview
```

### Installing as a PWA
1. Deploy `dist/` to any HTTPS static host (or run `npm run preview` locally).
2. Open the site in Chrome/Edge (Desktop or Android) or Safari (iOS) and choose **Install App / Add to Home Screen**.
3. Workbox caches the app shell (`**/*.{js,css,html,ico,png,svg,woff2}`) so billing continues seamlessly offline.

---

## 3. Windows Desktop `.exe` App & Installer

**MY KIRANA BILL** includes **two** ways to run as a dedicated Windows desktop application (outside any regular browser tab):

### Option A: Ready-to-Use Compiled Windows 64-bit `.exe` (Zero Build Needed)
The precompiled Windows 64-bit GUI executable lives in `desktop-windows/`:
- `desktop-windows/MyKiranaBill.exe` (~6.4 MB, standalone offline 64-bit Windows GUI binary with the complete POS embedded inside)
- `desktop-windows/Install-MyKiranaBill.bat` (one-click installer)
- `desktop-windows/Uninstall-MyKiranaBill.bat` (safe uninstaller that preserves all saved bills)

**How to install on Windows 10 / 11:**
1. Copy the `desktop-windows/` folder to your Windows PC.
2. Double-click **`Install-MyKiranaBill.bat`**:
   - Installs `MyKiranaBill.exe` to `%LOCALAPPDATA%\MyKiranaBill\`.
   - Creates a **Desktop shortcut** (`My Kirana Bill`) and **Start Menu shortcut**.
   - Launches **MY KIRANA BILL** immediately in a dedicated native desktop window (no browser tabs or address bar) on fixed local port `127.0.0.1:48921`, storing all IndexedDB bills permanently in `%LOCALAPPDATA%\MyKiranaBill\Profile`.
3. *(Optional)* Or double-click `MyKiranaBill.exe` directly for portable launch.
4. **Safe Uninstall:** Running `Uninstall-MyKiranaBill.bat` removes the shortcuts and `.exe` while **preserving** `%LOCALAPPDATA%\MyKiranaBill\Profile` so past bills are never deleted.

*(To recompile `MyKiranaBill.exe` from source after editing `standalone/index.html`, copy the updated file to `desktop-windows/embedded/index.html` and run:)*
```bash
cd desktop-windows
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -ldflags="-s -w -H=windowsgui" -o MyKiranaBill.exe .
```

### Option B: Build Full Electron NSIS Setup `.exe` Installer (`electron/`)
For a full self-contained Electron desktop app with native Windows silent USB thermal printing (`window.kiranaDesktop.listPrinters()` / `silentPrint()`):
```bash
# 1. Build the React web bundle into dist/ (or Electron falls back to standalone/index.html)
npm install
npm run build

# 2. Install Electron & electron-builder inside electron/
cd electron
npm install

# 3. Run the Electron desktop app directly
npm start

# 4. Build the Windows NSIS one-click Setup .exe (electron/release/My-Kirana-Bill-Setup-1.0.0.exe)
npm run build:win

# Or build a standalone portable .exe
npm run build:win-portable
```
`electron/electron-builder.yml` is preconfigured with `deleteAppDataOnUninstall: false` so reinstalling or uninstalling never deletes saved bills.

---

## 4. Android APK Build Instructions (Capacitor + Native Bluetooth Printer)

The repository includes a ready-to-use native Android Capacitor plugin at `android-plugin/ThermalPrinterPlugin.java` (`np.com.mykiranabill.app`) and an idempotent setup script `android-plugin/apply-android-config.mjs`.

### Prerequisites
- **Node.js 20+** and **npm**
- **JDK 17 or JDK 21** (`JAVA_HOME` configured)
- **Android SDK** (via Android Studio or Android Command-Line Tools, `ANDROID_HOME` configured)

### Step-by-Step Debug APK Build
```bash
# 1. Install npm dependencies (if not already installed)
npm install

# 2. Build the production web assets into dist/
npm run build

# 3. Add the Capacitor Android project (first time only)
npx cap add android

# 4. Copy ThermalPrinterPlugin.java, register it in MainActivity.java, and
#    add Android 12+ (BLUETOOTH_CONNECT, BLUETOOTH_SCAN) & legacy Bluetooth +
#    cleartext LAN permissions to AndroidManifest.xml (safe to re-run anytime)
node android-plugin/apply-android-config.mjs

# 5. Sync web assets and Capacitor plugins into android/
npx cap sync android

# 6. Build the Debug APK
cd android
./gradlew assembleDebug
```

The debug APK will be generated at:
```text
android/app/build/outputs/apk/debug/app-debug.apk
```

You can also open the Android project in Android Studio with `npx cap open android` to run directly on a connected Android phone.

### Release APK / Play Store Signing Notes
To build a signed release APK or Android App Bundle (`.aab`):
1. Generate a release keystore (keep this file and passwords private — never commit it to git):
   ```bash
   keytool -genkey -v -keystore my-kirana-release.keystore \
     -alias mykiranabill -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Configure `signingConfigs.release` in `android/app/build.gradle` (loading passwords from environment variables or `keystore.properties`), then run:
   ```bash
   cd android
   ./gradlew assembleRelease   # Signed APK -> app/build/outputs/apk/release/app-release.apk
   ./gradlew bundleRelease     # Play Store AAB -> app/build/outputs/bundle/release/app-release.aab
   ```

---

## 5. Thermal Printer Setup Guide (58mm & 80mm)

Open **Printer Settings** from the Dashboard to choose paper width (`58mm` or `80mm`), connection mode, auto-print behavior, and run a **Test Printer** preview (sample previews are never saved to sales history).

### A. Android Bluetooth ESC/POS Thermal Printer (Recommended for Android APK)
- Supports standard **58mm (384px / 32 chars)** and **80mm (576px / 48 chars)** Bluetooth Classic (SPP / RFCOMM, UUID `00001101-0000-1000-8000-00805F9B34FB`) printers with automatic fallback to insecure RFCOMM for budget thermal printers.
- **Full Nepali Devanagari Printing:** Most thermal printers lack built-in Devanagari firmware fonts. The app renders receipts onto an offscreen canvas (using `Noto Sans Devanagari` / system Devanagari fonts), converts it to a crisp 1-bit monochrome bitmap, and sends standard **`GS v 0` ESC/POS raster commands** in 512-byte chunks — so `चामल`, `दाल`, and `धन्यवाद! फेरि आउनुहोला।` print sharply on any 58mm/80mm ESC/POS printer.
- **Setup steps:**
  1. Pair your thermal printer once in **Android Settings → Bluetooth**.
  2. Open **MY KIRANA BILL (Android APK) → Printer Settings → Bluetooth ESC/POS (Android APK)**.
  3. Tap **Scan Paired Printers**, select your printer, and tap **Connect** (grant Bluetooth permission when prompted on Android 12+).
  4. Select **58mm** or **80mm** and tap **Test Printer**.

### B. Web Browser Print / USB Thermal Printer / Save as PDF (Recommended on Web & Windows Desktop)
- > **Honest Browser Note:** Standard web browsers cannot open raw Bluetooth Classic (SPP/RFCOMM) sockets directly. **Direct Bluetooth ESC/POS printing requires the Android APK.**
- On desktop or mobile browsers (and Windows Desktop `.exe`), select **Browser Print / PDF**. The app uses dedicated `@media print` thermal rules (`.thermal-receipt-print[data-paper="58mm"|"80mm"]`) to hide all navigation/UI chrome and print only the exact 58mm or 80mm receipt to any OS-installed USB/Bluetooth thermal printer driver or **Save as PDF**.
- In the Electron desktop build, `window.kiranaDesktop.listPrinters()` and `window.kiranaDesktop.silentPrint(deviceName, paperSize)` also support silent printing directly to Windows USB thermal printers.

### C. Network LAN Thermal Printer (HTTP Print Bridge)
- Select **Network Thermal Printer (LAN HTTP Bridge)** and enter your local shop print relay host/IP (e.g., `192.168.1.100`) and port (default `9100`).
- When printing, the app sends an HTTP `POST http://<host>:<port>/print` JSON payload containing:
  - `data`: Base64-encoded ESC/POS byte stream (`GS v 0` raster or ASCII fallback)
  - `encoding`: `"base64"`
  - `text`: Plain UTF-8 formatted receipt text
  - `paperSize`: `"58mm"` or `"80mm"`
  - `billNumber`: Sequential bill number (e.g. `"0001"`)

---

## 6. Data Safety, Backup & Restore

- **Permanent Local Storage:** Every saved bill, grocery item, and shop setting is stored locally in IndexedDB (`my-kirana-bill-db`). There is **no automatic deletion**, **no retention expiry**, and **no delete button on saved bills**.
- **Sequential Bill Numbers:** Bill numbers increment monotonically (`0001`, `0002`, `0003`, ...) in a single atomic IndexedDB transaction.
- **JSON Backup & Restore:**
  1. Open **Shop Settings** (gear icon in the top bar) → **Data Backup & Restore**.
  2. Click **Download JSON Backup** to export a timestamped `my-kirana-bill-backup-YYYY-MM-DD.json` file containing all shop settings, grocery items, bills, and the bill sequence counter.
  3. To move to a new phone/PC/browser or recover data, click **Restore from JSON Backup** and select the JSON file.
  4. **Safe Merge Guarantee:** Restoring validates the backup format (`app: "MY_KIRANA_BILL"`) and **merges bills without ever deleting or overwriting existing bills**, advancing `lastBillSequence` safely so bill numbers never collide.

---

## Project Structure

```text
my-kirana-bill/
├── desktop-windows/
│   ├── MyKiranaBill.exe             # Ready-to-run 64-bit Windows offline GUI desktop .exe
│   ├── Install-MyKiranaBill.bat     # One-click Windows installer (Desktop + Start Menu shortcuts)
│   ├── Uninstall-MyKiranaBill.bat   # Safe uninstaller (preserves all saved bills)
│   ├── main.go                      # Go embedded localhost + native app-window launcher
│   └── embedded/index.html          # Embedded offline POS bundle
├── electron/
│   ├── main.cjs                     # Electron BrowserWindow + Windows USB silent printing IPC
│   ├── preload.cjs                  # Safe contextBridge API (window.kiranaDesktop)
│   ├── electron-builder.yml         # Windows NSIS Setup .exe & Portable .exe build config
│   └── package.json                 # Electron scripts (start, build:win, build:win-portable)
├── standalone/
│   └── index.html                   # Zero-setup 100% offline web app (open directly in browser)
├── src/
│   ├── types/index.ts               # Shared TypeScript contracts
│   ├── utils/calculator.ts          # Exact BigInt-backed weight & currency math
│   ├── utils/formatters.ts          # NPR/Rs, quantity, date/time, bill number formatters
│   ├── db/defaultItems.ts           # 12 preloaded Nepali grocery items + default settings
│   ├── db/database.ts               # IndexedDB persistence (idb) — zero auto-delete
│   ├── db/backup.ts                 # Validated JSON export & bill-preserving merge restore
│   ├── i18n/                        # Complete EN / नेपाली translations & context
│   ├── printer/                     # Receipt formatter, ESC/POS + GS v 0 raster, Capacitor bridge
│   ├── components/                  # TopBar, SmartWeightModal, CustomItemModal, ReceiptView
│   ├── pages/                       # Dashboard, NewBill, Items, BillHistory, DailyReport, Settings
│   └── __tests__/                   # Vitest unit & UI integration tests
├── android-plugin/
│   ├── ThermalPrinterPlugin.java    # Native Android Bluetooth SPP ESC/POS Capacitor plugin
│   └── apply-android-config.mjs     # Idempotent Android manifest & MainActivity setup script
├── scripts/
│   ├── verify-all.mjs               # Zero-dependency Node 22 verification suite
│   └── verify-e2e.py                # Headless Chromium Playwright E2E verification suite
├── capacitor.config.ts              # Capacitor app config (np.com.mykiranabill.app)
├── vite.config.ts                   # Vite + Tailwind v4 + Workbox PWA config
└── README.md
```
