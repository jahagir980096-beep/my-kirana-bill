#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const androidRoot = path.join(projectRoot, 'android');
const javaPackageDir = path.join(
  androidRoot,
  'app',
  'src',
  'main',
  'java',
  'np',
  'com',
  'mykiranabill',
  'app'
);
const manifestPath = path.join(androidRoot, 'app', 'src', 'main', 'AndroidManifest.xml');
const pluginSrcPath = path.join(__dirname, 'ThermalPrinterPlugin.java');
const pluginDestPath = path.join(javaPackageDir, 'ThermalPrinterPlugin.java');
const mainActivityPath = path.join(javaPackageDir, 'MainActivity.java');

function ensureAndroidPlatformExists() {
  if (!fs.existsSync(androidRoot)) {
    console.error(
      'Error: android/ directory not found. Run `npx cap add android` before running apply-android-config.mjs.'
    );
    process.exit(1);
  }
}

function copyThermalPrinterPlugin() {
  if (!fs.existsSync(pluginSrcPath)) {
    console.error(`Error: Source plugin not found at ${pluginSrcPath}`);
    process.exit(1);
  }
  fs.mkdirSync(javaPackageDir, { recursive: true });
  fs.copyFileSync(pluginSrcPath, pluginDestPath);
  console.log(`Copied ThermalPrinterPlugin.java -> ${path.relative(projectRoot, pluginDestPath)}`);
}

function updateMainActivity() {
  if (!fs.existsSync(mainActivityPath)) {
    const generated = `package np.com.mykiranabill.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ThermalPrinterPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`;
    fs.writeFileSync(mainActivityPath, generated, 'utf8');
    console.log(`Created MainActivity.java with ThermalPrinterPlugin registered.`);
    return;
  }

  let content = fs.readFileSync(mainActivityPath, 'utf8');
  let modified = false;

  if (!content.includes('import android.os.Bundle;')) {
    content = content.replace(
      /(package\s+[^;]+;\s*)/,
      `$1\nimport android.os.Bundle;\n`
    );
    modified = true;
  }

  if (!content.includes('registerPlugin(ThermalPrinterPlugin.class)')) {
    if (/super\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;/.test(content)) {
      content = content.replace(
        /([ \t]*)super\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;/,
        `$1registerPlugin(ThermalPrinterPlugin.class);\n$1super.onCreate(savedInstanceState);`
      );
      modified = true;
    } else if (/public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/.test(content)) {
      content = content.replace(
        /(public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)/,
        `$1\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(ThermalPrinterPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n`
      );
      modified = true;
    } else {
      console.warn(
        `Warning: Could not automatically patch MainActivity.java. Please register ThermalPrinterPlugin.class before super.onCreate(savedInstanceState).`
      );
    }
  }

  if (modified) {
    fs.writeFileSync(mainActivityPath, content, 'utf8');
    console.log(`Updated MainActivity.java to register ThermalPrinterPlugin.`);
  } else {
    console.log(`MainActivity.java already registers ThermalPrinterPlugin (no changes needed).`);
  }
}

function updateAndroidManifest() {
  if (!fs.existsSync(manifestPath)) {
    console.error(`Error: AndroidManifest.xml not found at ${manifestPath}`);
    process.exit(1);
  }

  let manifest = fs.readFileSync(manifestPath, 'utf8');
  let modified = false;

  const entries = [
    {
      key: 'android.permission.INTERNET',
      xml: '    <uses-permission android:name="android.permission.INTERNET" />',
    },
    {
      key: 'android.permission.ACCESS_NETWORK_STATE',
      xml: '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    },
    {
      key: 'android.permission.BLUETOOTH"',
      xml: '    <uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />',
    },
    {
      key: 'android.permission.BLUETOOTH_ADMIN',
      xml: '    <uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />',
    },
    {
      key: 'android.permission.BLUETOOTH_CONNECT',
      xml: '    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />',
    },
    {
      key: 'android.permission.BLUETOOTH_SCAN',
      xml: '    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />',
    },
    {
      key: 'android.hardware.bluetooth',
      xml: '    <uses-feature android:name="android.hardware.bluetooth" android:required="false" />',
    },
  ];

  const missingLines = entries
    .filter((entry) => !manifest.includes(entry.key))
    .map((entry) => entry.xml);

  if (missingLines.length > 0) {
    const injection = `${missingLines.join('\n')}\n\n    <application`;
    if (manifest.includes('<application')) {
      manifest = manifest.replace(/([ \t]*)<application/, injection);
      modified = true;
    } else {
      console.warn('Warning: <application> tag not found in AndroidManifest.xml');
    }
  }

  // Ensure android:usesCleartextTraffic="true" for local LAN thermal printer bridges
  if (/android:usesCleartextTraffic\s*=\s*"false"/.test(manifest)) {
    manifest = manifest.replace(
      /android:usesCleartextTraffic\s*=\s*"false"/,
      'android:usesCleartextTraffic="true"'
    );
    modified = true;
  } else if (!manifest.includes('android:usesCleartextTraffic')) {
    manifest = manifest.replace(
      /<application(\s)/,
      '<application\n        android:usesCleartextTraffic="true"$1'
    );
    modified = true;
  }

  if (modified) {
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log(`Updated AndroidManifest.xml with Bluetooth, Network permissions, and cleartext traffic.`);
  } else {
    console.log(`AndroidManifest.xml already configured (no changes needed).`);
  }
}

function updateAndroidVersion() {
  const pkgPath = path.join(projectRoot, 'package.json');
  const gradlePath = path.join(androidRoot, 'app', 'build.gradle');
  if (!fs.existsSync(pkgPath) || !fs.existsSync(gradlePath)) {
    return;
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const rawVer = String(pkg.version || '1.0.0').trim().replace(/^v/i, '');
  const parts = rawVer.split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const major = parts[0] ?? 1;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;
  const versionCode = Math.max(1, major * 10000 + minor * 100 + patch);

  let gradle = fs.readFileSync(gradlePath, 'utf8');
  let modified = false;
  if (/versionCode\s+\d+/.test(gradle)) {
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
    modified = true;
  }
  if (/versionName\s+"[^"]*"/.test(gradle)) {
    gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${rawVer}"`);
    modified = true;
  }
  if (modified) {
    fs.writeFileSync(gradlePath, gradle, 'utf8');
    console.log(`Synced Android APK version -> versionName "${rawVer}" (versionCode ${versionCode}).`);
  }
}

function updateAndroidIcons() {
  const iconsSrcRoot = path.join(__dirname, 'icons');
  const resRoot = path.join(androidRoot, 'app', 'src', 'main', 'res');
  if (!fs.existsSync(iconsSrcRoot) || !fs.existsSync(resRoot)) {
    return;
  }

  let copiedCount = 0;
  for (const entry of fs.readdirSync(iconsSrcRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('mipmap-')) continue;
    const srcDir = path.join(iconsSrcRoot, entry.name);
    const destDir = path.join(resRoot, entry.name);
    fs.mkdirSync(destDir, { recursive: true });
    for (const file of fs.readdirSync(srcDir)) {
      if (!file.endsWith('.png')) continue;
      fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
      copiedCount += 1;
    }
  }

  // Ensure adaptive icon background matches the white logo ring cleanly
  const valuesDir = path.join(resRoot, 'values');
  const bgXmlPath = path.join(valuesDir, 'ic_launcher_background.xml');
  fs.mkdirSync(valuesDir, { recursive: true });
  const whiteBgXml = `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFFFFF</color>\n</resources>\n`;
  if (fs.existsSync(bgXmlPath)) {
    const existing = fs.readFileSync(bgXmlPath, 'utf8');
    if (/<color name="ic_launcher_background">[^<]*<\/color>/.test(existing)) {
      const updated = existing.replace(
        /<color name="ic_launcher_background">[^<]*<\/color>/,
        '<color name="ic_launcher_background">#FFFFFF</color>'
      );
      if (updated !== existing) {
        fs.writeFileSync(bgXmlPath, updated, 'utf8');
      }
    } else {
      fs.writeFileSync(bgXmlPath, whiteBgXml, 'utf8');
    }
  } else {
    fs.writeFileSync(bgXmlPath, whiteBgXml, 'utf8');
  }

  console.log(`Updated Android launcher icons (${copiedCount} PNG files) and white adaptive background.`);
}

ensureAndroidPlatformExists();
copyThermalPrinterPlugin();
updateMainActivity();
updateAndroidManifest();
updateAndroidVersion();
updateAndroidIcons();
console.log('Android Capacitor thermal printer configuration applied successfully.');
