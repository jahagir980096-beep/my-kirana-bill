import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUT_DIR = path.join(ROOT_DIR, 'release-updates');
const PKG_PATH = path.join(ROOT_DIR, 'package.json');

function readPackageVersion() {
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
  return pkg.version || '1.0.0';
}

function collectFiles(dir, baseDir = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    const rel = path.relative(baseDir, fullPath).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      if (rel === 'promo' || rel.startsWith('promo/')) continue;
      results.push(...collectFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      results.push({ fullPath, rel });
    }
  }
  return results;
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    console.error('Error: dist/index.html not found. Run "npm run build" first.');
    process.exit(1);
  }

  const version = process.argv[2] || readPackageVersion();
  const releaseNotes =
    process.argv[3] ||
    `MY KIRANA BILL v${version} offline update package (Created by Jahagir, +9779800961009)`;

  const files = collectFiles(DIST_DIR);
  const zip = new JSZip();
  const manifestFiles = {};

  for (const file of files) {
    const buf = fs.readFileSync(file.fullPath);
    zip.file(file.rel, buf);
    manifestFiles[file.rel] = sha256Hex(buf);
  }

  const manifest = {
    app: 'MY_KIRANA_BILL',
    version,
    releasedAt: new Date().toISOString(),
    entry: 'index.html',
    releaseNotes,
    files: manifestFiles,
  };

  zip.file('update-manifest.json', JSON.stringify(manifest, null, 2));

  const zipBytes = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const zipFileName = `My-Kirana-Bill-Update-${version}.zip`;
  const zipOutPath = path.join(OUT_DIR, zipFileName);
  fs.writeFileSync(zipOutPath, zipBytes);

  const packageSha256 = sha256Hex(zipBytes);
  fs.writeFileSync(
    `${zipOutPath}.sha256`,
    `${packageSha256}  ${zipFileName}\n`,
    'utf8',
  );

  console.log(`Created offline update package: ${zipOutPath}`);
  console.log(`Version: ${version}`);
  console.log(`Files: ${files.length}`);
  console.log(`SHA-256: ${packageSha256}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
