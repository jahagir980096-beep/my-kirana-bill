import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ShopSettingsPage } from '../pages/ShopSettingsPage';
import { getShopSettings, initDatabase } from '../db/database';
import {
  CREATOR_NAME,
  CREATOR_PHONE,
  compareVersions,
  computeSha256Hex,
  inspectExeUpdateFile,
  inspectZipUpdateFile,
  validateUpdateEntryPath,
} from '../utils/offlineUpdater';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return buf;
}

describe('Real Offline ZIP & EXE Updater Verification', () => {
  it('compares semver versions accurately', () => {
    expect(compareVersions('1.2.0', '1.0.0')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.1')).toBe(-1);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('2.0.0', '1.9.9')).toBe(1);
  });

  it('blocks Zip-Slip and unsafe archive entry paths', () => {
    expect(validateUpdateEntryPath('assets/index.js')).toBe('assets/index.js');
    expect(validateUpdateEntryPath('../evil.js')).toBeNull();
    expect(validateUpdateEntryPath('assets/../../evil.js')).toBeNull();
    expect(validateUpdateEntryPath('/etc/passwd')).toBeNull();
    expect(validateUpdateEntryPath('C:\\Windows\\cmd.exe')).toBeNull();
    expect(validateUpdateEntryPath('assets\\file.js')).toBeNull();
  });

  it('verifies a genuine offline ZIP update package with real SHA-256 checksums', async () => {
    const html = '<!doctype html><html><body>Updated v1.1.0</body></html>';
    const htmlBytes = new TextEncoder().encode(html);
    const htmlHash = await computeSha256Hex(htmlBytes);

    const zip = new JSZip();
    zip.file('index.html', htmlBytes);
    zip.file(
      'update-manifest.json',
      JSON.stringify({
        app: 'MY_KIRANA_BILL',
        version: '1.1.0',
        releaseNotes: 'Bug fixes and speed improvements',
        files: { 'index.html': htmlHash },
      }),
    );

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const res = await inspectZipUpdateFile(
      toArrayBuffer(bytes),
      'My-Kirana-Bill-Update-1.1.0.zip',
      '1.0.0',
    );

    expect(res.valid).toBe(true);
    expect(res.version).toBe('1.1.0');
    expect(res.comparison).toBe('newer');
    expect(res.checksumVerified).toBe(true);
    expect(res.checksumCheckedCount).toBe(1);
    expect(res.errors).toHaveLength(0);
  });

  it('rejects a tampered ZIP update package when SHA-256 does not match', async () => {
    const zip = new JSZip();
    zip.file('index.html', '<!doctype html><html><body>TAMPERED!</body></html>');
    zip.file(
      'update-manifest.json',
      JSON.stringify({
        app: 'MY_KIRANA_BILL',
        version: '1.2.0',
        files: { 'index.html': '0'.repeat(64) },
      }),
    );

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const res = await inspectZipUpdateFile(
      toArrayBuffer(bytes),
      'tampered-update.zip',
      '1.0.0',
    );

    expect(res.valid).toBe(false);
    expect(res.checksumVerified).toBe(false);
    expect(res.errors.some((e) => e.includes('SHA-256 mismatch'))).toBe(true);
  });

  it('detects a shop data backup ZIP and tells the user to use Restore instead', async () => {
    const zip = new JSZip();
    zip.file('backup.json', JSON.stringify({ app: 'MY_KIRANA_BILL', bills: [] }));
    const bytes = await zip.generateAsync({ type: 'uint8array' });

    const res = await inspectZipUpdateFile(
      toArrayBuffer(bytes),
      'my-kirana-bill-auto-backup.zip',
      '1.0.0',
    );

    expect(res.valid).toBe(false);
    expect(res.isBackupZip).toBe(true);
  });

  it('accepts genuine PE MZ .exe header and rejects fake renamed files', async () => {
    const validExe = new Uint8Array(128);
    validExe[0] = 0x4d; // 'M'
    validExe[1] = 0x5a; // 'Z'
    const okRes = await inspectExeUpdateFile(
      toArrayBuffer(validExe),
      'My-Kirana-Bill-Setup-1.3.0.exe',
      '1.0.0',
    );
    expect(okRes.valid).toBe(true);
    expect(okRes.peHeaderValid).toBe(true);
    expect(okRes.detectedVersion).toBe('1.3.0');
    expect(okRes.comparison).toBe('newer');
    expect(okRes.sha256).toHaveLength(64);

    const fakeExe = new TextEncoder().encode('not really an executable file at all just plain text padding to pass size check 1234567890');
    const badRes = await inspectExeUpdateFile(
      toArrayBuffer(fakeExe),
      'fake-setup.exe',
      '1.0.0',
    );
    expect(badRes.valid).toBe(false);
    expect(badRes.peHeaderValid).toBe(false);
  });
});

describe('About Software & Offline Update UI in ShopSettingsPage', () => {
  it('renders Created by Jahagir, +9779800961009, and Offline ZIP/EXE update controls', async () => {
    await initDatabase();
    const settings = await getShopSettings();
    render(
      <I18nProvider>
        <ShopSettingsPage
          settings={settings}
          onSettingsSaved={() => {}}
          onDataRestored={() => {}}
          onNavigate={() => {}}
        />
      </I18nProvider>,
    );

    const aboutCard = screen.getByTestId('about-software-card');
    expect(aboutCard.textContent).toContain(`Created by ${CREATOR_NAME}`);
    expect(aboutCard.textContent).toContain(CREATOR_PHONE);
    expect(screen.getAllByRole('link', { name: /9779800961009|call/i }).length).toBeGreaterThanOrEqual(1);

    expect(screen.getByTestId('offline-update-card')).toBeTruthy();
    expect(screen.getByTestId('select-zip-update-btn')).toBeTruthy();
    expect(screen.getByTestId('select-exe-update-btn')).toBeTruthy();
  });
});
