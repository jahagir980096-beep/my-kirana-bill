import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/share/bun-global/node_modules/playwright-core/index.js');

const CHROME_EXEC =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';
const APP_URL = process.env.TUTORIAL_APP_URL || 'http://127.0.0.1:3000';
const OUT_DIR = path.resolve(process.cwd(), 'public', 'promo');
const OUT_MP4 = path.join(OUT_DIR, 'MY-KIRANA-BILL-How-To-Use-HD.mp4');

const VIDEO_W = 1080;
const VIDEO_H = 1920;
const FPS = 30;
const TRANSITION_SEC = 0.45;

function runFfmpeg(args) {
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: 'inherit',
  });
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildComposerHtml(slide, imgDataUrl, stepIndex, totalSteps) {
  const progressPct = Math.round(((stepIndex + 1) / totalSteps) * 100);
  const bulletsHtml = (slide.bullets || [])
    .map(
      (b) => `
      <div class="bullet">
        <span class="dot">✓</span>
        <span>${escapeHtml(b)}</span>
      </div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="hi">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'NotoDeva';
    src: url('file:///usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf') format('truetype');
    font-weight: 400;
  }
  @font-face {
    font-family: 'NotoDeva';
    src: url('file:///usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf') format('truetype');
    font-weight: 700;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${VIDEO_W}px;
    height: ${VIDEO_H}px;
    overflow: hidden;
    font-family: 'Liberation Sans', 'NotoDeva', 'DejaVu Sans', sans-serif;
    background: linear-gradient(165deg, #064e3b 0%, #0f172a 55%, #052e16 100%);
    color: #ffffff;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 58px 56px 56px;
    position: relative;
  }
  .glow {
    position: absolute;
    width: 780px;
    height: 780px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(34,197,94,0.22) 0%, rgba(16,185,129,0) 70%);
    top: 380px;
    left: 150px;
    pointer-events: none;
  }
  .header {
    width: 100%;
    z-index: 2;
    text-align: center;
  }
  .brand-row {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 18px;
    background: rgba(255,255,255,0.1);
    border: 1.5px solid rgba(134,239,172,0.45);
    padding: 10px 24px;
    border-radius: 999px;
    font-size: 26px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: #bbf7d0;
  }
  .badge {
    display: inline-block;
    background: #22c55e;
    color: #052e16;
    font-size: 26px;
    font-weight: 800;
    padding: 8px 24px;
    border-radius: 999px;
    margin-bottom: 16px;
    letter-spacing: 0.02em;
  }
  .title {
    font-size: 54px;
    font-weight: 800;
    line-height: 1.18;
    color: #ffffff;
    text-shadow: 0 4px 18px rgba(0,0,0,0.45);
    margin-bottom: 10px;
  }
  .subtitle {
    font-size: 31px;
    font-weight: 600;
    line-height: 1.3;
    color: #dcfce7;
  }
  .phone-wrap {
    z-index: 2;
    width: 576px;
    height: 1120px;
    border-radius: 48px;
    padding: 14px;
    background: linear-gradient(180deg, #334155 0%, #0f172a 100%);
    border: 3px solid rgba(255,255,255,0.28);
    box-shadow: 0 36px 80px rgba(0,0,0,0.65), 0 0 0 6px rgba(34,197,94,0.18);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    position: relative;
  }
  .notch {
    position: absolute;
    top: 14px;
    left: 50%;
    transform: translateX(-50%);
    width: 146px;
    height: 22px;
    border-bottom-left-radius: 14px;
    border-bottom-right-radius: 14px;
    background: #0f172a;
    z-index: 5;
  }
  .screen {
    width: 100%;
    height: 100%;
    border-radius: 36px;
    overflow: hidden;
    background: #f8fafc;
  }
  .screen img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    display: block;
  }
  .footer {
    width: 100%;
    z-index: 2;
    background: rgba(15,23,42,0.78);
    border: 2px solid rgba(74,222,128,0.45);
    border-radius: 28px;
    padding: 24px 32px 22px;
    backdrop-filter: blur(8px);
  }
  .bullets {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .bullet {
    display: flex;
    align-items: center;
    gap: 14px;
    font-size: 29px;
    font-weight: 700;
    line-height: 1.25;
    color: #f8fafc;
  }
  .dot {
    width: 34px;
    height: 34px;
    border-radius: 999px;
    background: #22c55e;
    color: #052e16;
    font-size: 22px;
    font-weight: 900;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .progress-wrap {
    margin-top: 18px;
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .progress-bar {
    flex: 1;
    height: 10px;
    background: rgba(255,255,255,0.18);
    border-radius: 999px;
    overflow: hidden;
  }
  .progress-fill {
    height: 100%;
    width: ${progressPct}%;
    background: linear-gradient(90deg, #4ade80, #22c55e);
    border-radius: 999px;
  }
  .progress-label {
    font-size: 22px;
    font-weight: 700;
    color: #bbf7d0;
    min-width: 96px;
    text-align: right;
  }
</style>
</head>
<body>
  <div class="glow"></div>
  <div class="header">
    ${
      slide.badge
        ? `<div class="badge">${escapeHtml(slide.badge)}</div>`
        : `<div class="brand-row">MY KIRANA BILL • कैसे चलाएँ</div>`
    }
    <div class="title">${escapeHtml(slide.title)}</div>
    <div class="subtitle">${escapeHtml(slide.subtitle)}</div>
  </div>

  <div class="phone-wrap">
    <div class="notch"></div>
    <div class="screen">
      <img src="${imgDataUrl}" alt="App Screen" />
    </div>
  </div>

  <div class="footer">
    <div class="bullets">${bulletsHtml}</div>
    <div class="progress-wrap">
      <div class="progress-bar"><div class="progress-fill"></div></div>
      <div class="progress-label">${stepIndex + 1} / ${totalSteps}</div>
    </div>
  </div>
</body>
</html>`;
}

async function captureAppScreens(tmpDir) {
  console.log('Launching Chromium to record real app screens...');
  const browser = await chromium.launch({
    executablePath: CHROME_EXEC,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu-sandbox'],
  });

  const shots = [];
  const take = async (page, name) => {
    const filePath = path.join(tmpDir, `${name}.png`);
    await page.waitForTimeout(350);
    await page.screenshot({ path: filePath, fullPage: false });
    console.log(`  Captured ${name}`);
    return filePath;
  };

  try {
    const context = await browser.newContext({
      viewport: { width: 412, height: 820 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();

    // Load fresh app
    await page.goto(APP_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('button:has-text("New Bill")', { timeout: 15000 });
    await page.waitForTimeout(600);

    // 1. Intro - Real Home Dashboard
    shots.push({
      img: await take(page, '01-dashboard'),
      duration: 4.0,
      badge: 'HOW TO USE GUIDE',
      title: 'MY KIRANA BILL कैसे चलाएँ?',
      subtitle: 'स्टेप-बाय-स्टेप असली ऐप ट्यूटोरियल (Nepal POS)',
      bullets: [
        '100% ऑफलाइन किराना बिलिंग ऐप (मोबाइल + कंप्यूटर)',
        '58mm, 80mm थर्मल और A4 पक्का बिल तैयार करें',
      ],
    });

    // 2. Step 1 - Shop Settings (Name, Phone, Seller PAN, Proprietor Name)
    await page.locator('button[aria-label="Shop Settings"], button:has-text("Shop Settings")').first().click();
    await page.waitForSelector('#shop-name-en', { timeout: 10000 });
    await page.fill('#shop-name-en', 'Shree Ganesh Kirana');
    await page.fill('#shop-phone', '9841000000');
    await page.fill('#shop-pan', '601234567');
    await page.fill('#shop-proprietor', 'Ram Bahadur Thapa');
    await page.locator('#shop-proprietor').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    shots.push({
      img: await take(page, '02-shop-settings'),
      duration: 5.0,
      badge: 'STEP 1 • दुकान सेटिंग',
      title: 'दुकान, PAN और प्रोप्राइटर नाम',
      subtitle: 'Shop Settings में एक बार सेव करें',
      bullets: [
        'अंग्रेजी नाम लिखें, नेपाली नाम अपने आप बनेगा',
        'अपना फिक्स PAN और Proprietor नाम डालें',
      ],
    });
    await page.click('[data-testid="save-shop-settings-btn"]');
    await page.waitForTimeout(500);

    // 3. Step 2 - Manage Items (Wholesale Box vs Retail Piece + Profit)
    await page.locator('header button').first().click();
    await page.waitForSelector('button:has-text("Manage Items")', { timeout: 10000 });
    await page.click('button:has-text("Manage Items")');
    await page.waitForSelector('[data-testid="add-new-item-btn"]', { timeout: 10000 });
    await page.click('[data-testid="add-new-item-btn"]');
    await page.waitForSelector('#item-name-en', { timeout: 10000 });
    await page.fill('#item-name-en', 'Rum Pum Noodles');
    await page.selectOption('#item-unit', 'Box');
    await page.fill('#item-price', '500');
    await page.fill('#item-piece-price', '20');
    await page.fill('#item-cost-price', '490');
    await page.locator('[data-testid="item-auto-piece-summary"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    shots.push({
      img: await take(page, '03-items-wholesale-retail'),
      duration: 6.0,
      badge: 'STEP 2 • होलसेल व खुदरा',
      title: 'एक ही सामान: बक्स और खुल्ला रेट',
      subtitle: 'उदाहरण: Rum Pum (30 पिस/बक्स)',
      bullets: [
        'खरीद 490 • होलसेल बक्स 500 (+Rs.10 मुनाफा)',
        'खुदरा बिक्री Rs.20/पिस (+Rs.110 मुनाफा)',
      ],
    });
    await page.click('button[type="submit"]:has-text("Save Item")');
    await page.waitForTimeout(600);

    // 4. Step 3 - New Bill: Select Rum Pum & switch Wholesale/Retail
    await page.locator('header button').first().click();
    await page.waitForSelector('button:has-text("New Bill")', { timeout: 10000 });
    await page.click('button:has-text("New Bill")');
    await page.waitForSelector('button:has-text("Rum Pum Noodles")', { timeout: 10000 });
    await page.click('button:has-text("Rum Pum Noodles")');
    await page.waitForSelector('[data-testid="unit-toggle-Piece"]', { timeout: 10000 });
    await page.waitForTimeout(300);
    shots.push({
      img: await take(page, '04-smart-modal-wholesale'),
      duration: 5.0,
      badge: 'STEP 3 • बिल में सामान जोड़ें',
      title: 'होलसेल (Box) या खुदरा (Piece)',
      subtitle: 'बटन दबाकर तुरंत रेट बदलें',
      bullets: [
        'पूरा कार्टून बेचना हो तो Wholesale (Box) Rs.500',
        'खुल्ला बेचना हो तो Retail (Piece) Rs.20/pc',
      ],
    });

    await page.click('[data-testid="unit-toggle-Piece"]');
    await page.fill('[data-testid="smart-qty-input"]', '2');
    await page.waitForTimeout(300);
    shots.push({
      img: await take(page, '05-smart-modal-retail'),
      duration: 4.5,
      badge: 'STEP 4 • खुदरा बिक्री',
      title: '1-टैप में Retail / Wholesale पिस दर',
      subtitle: 'बिना हाथ से हिसाब किए सही टोटल',
      bullets: [
        '2 पिस × Rs.20 = NPR 40.00 अपने आप जुड़ा',
        'जरूरत हो तो Wholesale Rs.16.67/pc चुनें',
      ],
    });
    await page.click('[data-testid="confirm-smart-item-btn"]');
    await page.waitForTimeout(400);

    // 5. Step 5 - Buyer Shop PAN/VAT & Save Bill
    await page.locator('[data-testid="customer-pan-vat-input"]').scrollIntoViewIfNeeded();
    await page.fill('[data-testid="quick-bill-customer-name"]', 'Sita Kirana Store');
    await page.fill('[data-testid="quick-bill-customer-phone"]', '9801234567');
    await page.fill('[data-testid="customer-pan-vat-input"]', '301234567');
    await page.waitForTimeout(300);
    shots.push({
      img: await take(page, '06-buyer-pan-payment'),
      duration: 5.5,
      badge: 'STEP 5 • खरीददार का PAN',
      title: 'दूसरी दुकान का PAN/VAT लिखें',
      subtitle: 'सीधे न्यू बिल में सामने उपलब्ध',
      bullets: [
        'ग्राहक का नाम, WhatsApp नंबर और PAN डालें',
        'Cash / QR / Credit चुनकर Save & Print दबाएँ',
      ],
    });

    await page.locator('[data-testid="save-bill-btn"]').scrollIntoViewIfNeeded();
    await page.click('[data-testid="save-bill-btn"]');
    await page.waitForSelector('[data-testid="receipt-view"]', { timeout: 10000 });
    await page.waitForTimeout(450);

    // 6. Step 6 - 58mm Thermal Receipt Preview
    shots.push({
      img: await take(page, '07-receipt-58mm'),
      duration: 5.0,
      badge: 'STEP 6 • 58mm थर्मल बिल',
      title: 'साफ 58mm / 80mm थर्मल रसीद',
      subtitle: 'अंग्रेजी CAPITAL + असली नेपाली नाम',
      bullets: [
        'आपका PAN, प्रोप्राइटर और खरीददार का PAN साफ दिखता है',
        'Bluetooth, Wi-Fi या ब्राउज़र से तुरंत प्रिंट करें',
      ],
    });

    // 7. Step 7 - A4 Full Page Invoice Preview
    await page.locator('[role="dialog"] button:has-text("A4")').first().click();
    await page.waitForTimeout(450);
    shots.push({
      img: await take(page, '08-receipt-a4'),
      duration: 5.5,
      badge: 'STEP 7 • A4 पूरा बिल',
      title: 'A4 इनवॉइस में दोनों PAN अलग-अलग',
      subtitle: 'ऊपर प्रोप्राइटर नाम • 9-बॉक्स आपका PAN',
      bullets: [
        'डुप्लीकेट PAN हटाया गया — खरीददार PAN अलग लाइन में',
        'A4 PDF / WhatsApp शेयर और Reprint तुरंत उपलब्ध',
      ],
    });

    // Close modal & capture Bill History
    await page.locator('[role="dialog"] button[aria-label="Close"], [role="dialog"] button:has-text("Close")').first().click();
    await page.waitForTimeout(300);
    await page.locator('header button').first().click();
    await page.waitForSelector('button:has-text("Bill History")', { timeout: 10000 });
    await page.click('button:has-text("Bill History")');
    await page.waitForTimeout(500);
    shots.push({
      img: await take(page, '09-bill-history'),
      duration: 4.5,
      badge: 'STEP 8 • बिल हिस्ट्री व एडिट',
      title: 'पुराने बिल देखें, एडिट और रिप्रिंट करें',
      subtitle: 'Bill History में खरीददार का PAN भी दिखेगा',
      bullets: [
        'गलत बिल हो तो Edit बटन से तुरंत सुधारें',
        'तारीख, बिल नंबर और नाम से खोजें',
      ],
    });

    // 8. Printer Settings
    await page.locator('header button').first().click();
    await page.waitForSelector('button:has-text("Printer Settings")', { timeout: 10000 });
    await page.click('button:has-text("Printer Settings")');
    await page.waitForSelector('[data-testid="thermal-printer-settings-section"]', { timeout: 10000 });
    await page.locator('[data-testid="thermal-printer-settings-section"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(350);
    shots.push({
      img: await take(page, '10-printer-settings'),
      duration: 5.0,
      badge: 'STEP 9 • प्रिंटर सेटिंग',
      title: '58mm / 80mm थर्मल प्रिंटर और फॉन्ट',
      subtitle: 'Verdana डिफॉल्ट • 12 फॉन्ट • मार्जिन सेटिंग',
      bullets: [
        'लाइव प्रिव्यू में 58mm और 80mm की तुलना करें',
        'लोकल बैकअप और Restore हमेशा सुरक्षित',
      ],
    });

    // 9. Outro - Updated Dashboard
    await page.locator('header button').first().click();
    await page.waitForSelector('button:has-text("New Bill")', { timeout: 10000 });
    await page.waitForTimeout(450);
    shots.push({
      img: await take(page, '11-outro-dashboard'),
      duration: 4.5,
      badge: 'MY KIRANA BILL • नेपाल किराना POS',
      title: 'आज की बिक्री लाइव डैशबोर्ड पर',
      subtitle: 'Created by Jahagir • +9779800961009',
      bullets: [
        'Cash, QR, Credit रिपोर्ट और बाँकी खाता एक ही जगह',
        'Web • Android APK • Windows EXE (ऑफलाइन रेडी)',
      ],
    });

    // Compose every shot into a razor-sharp 1080x1920 Full HD PNG slide
    console.log('Composing 1080x1920 Full HD tutorial slides...');
    const composerCtx = await browser.newContext({
      viewport: { width: VIDEO_W, height: VIDEO_H },
      deviceScaleFactor: 1,
    });
    const composerPage = await composerCtx.newPage();

    const composedSlides = [];
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i];
      const b64 = fs.readFileSync(s.img).toString('base64');
      const dataUrl = `data:image/png;base64,${b64}`;
      const html = buildComposerHtml(s, dataUrl, i, shots.length);
      await composerPage.setContent(html, { waitUntil: 'load' });
      await composerPage.waitForTimeout(120);
      const slidePath = path.join(tmpDir, `slide-${String(i + 1).padStart(2, '0')}.png`);
      await composerPage.screenshot({ path: slidePath, fullPage: false });
      composedSlides.push({ path: slidePath, duration: s.duration });
      console.log(`  Slide ${i + 1}/${shots.length} composed`);
    }

    await composerCtx.close();
    await context.close();
    return composedSlides;
  } finally {
    await browser.close();
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kirana-tutorial-'));

  try {
    const slides = await captureAppScreens(tmpDir);

    // Build individual H.264 clips
    console.log('Encoding video clips...');
    const clipPaths = [];
    for (let i = 0; i < slides.length; i++) {
      const outClip = path.join(tmpDir, `clip-${String(i + 1).padStart(2, '0')}.mp4`);
      runFfmpeg([
        '-loop', '1',
        '-i', slides[i].path,
        '-t', String(slides[i].duration),
        '-r', String(FPS),
        '-vf', 'scale=1080:1920,format=yuv420p',
        '-c:v', 'libx264',
        '-preset', 'medium',
        '-crf', '22',
        '-pix_fmt', 'yuv420p',
        outClip,
      ]);
      clipPaths.push(outClip);
    }

    // Total duration accounting for xfade overlaps
    const totalDuration =
      slides.reduce((sum, s) => sum + s.duration, 0) -
      TRANSITION_SEC * (slides.length - 1);

    // Gentle, pleasant royalty-free background music bed (low volume so easy to watch)
    const audioPath = path.join(tmpDir, 'tutorial-music.m4a');
    console.log(`Generating gentle background soundtrack (${totalDuration.toFixed(1)}s)...`);
    const chordExpr = [
      '0.07*sin(2*PI*(if(lt(mod(t,8),2),220,if(lt(mod(t,8),4),174.61,if(lt(mod(t,8),6),261.63,196))))*t)',
      '0.05*sin(2*PI*(if(lt(mod(t,8),2),261.63,if(lt(mod(t,8),4),220,if(lt(mod(t,8),6),329.63,246.94))))*t)',
      '0.04*sin(2*PI*(if(lt(mod(t,8),2),329.63,if(lt(mod(t,8),4),261.63,if(lt(mod(t,8),6),392,293.66))))*t)',
      '0.06*exp(-7*mod(t,0.75))*sin(2*PI*(if(lt(mod(t,8),2),440,if(lt(mod(t,8),4),349.23,if(lt(mod(t,8),6),523.25,392))))*t)',
    ].join('+');
    runFfmpeg([
      '-f', 'lavfi',
      '-i', `aevalsrc='${chordExpr}|${chordExpr}':s=44100:d=${totalDuration.toFixed(2)}`,
      '-af', `lowpass=f=2400,afade=t=in:st=0:d=1.5,afade=t=out:st=${(totalDuration - 2.0).toFixed(2)}:d=2.0,volume=0.75`,
      '-c:a', 'aac',
      '-b:a', '128k',
      audioPath,
    ]);

    // Chain xfade transitions
    console.log('Stitching final 1080x1920 How-to-Use HD MP4...');
    const inputs = [];
    for (const clip of clipPaths) {
      inputs.push('-i', clip);
    }
    inputs.push('-i', audioPath);

    const filterParts = [];
    let prevLabel = '0:v';
    let offset = slides[0].duration - TRANSITION_SEC;
    for (let i = 1; i < slides.length; i++) {
      const nextLabel = i === slides.length - 1 ? 'vout' : `v${i}`;
      const tr = i % 2 === 0 ? 'smoothleft' : 'fade';
      filterParts.push(
        `[${prevLabel}][${i}:v]xfade=transition=${tr}:duration=${TRANSITION_SEC}:offset=${offset.toFixed(3)}[${nextLabel}]`,
      );
      prevLabel = nextLabel;
      offset += slides[i].duration - TRANSITION_SEC;
    }

    runFfmpeg([
      ...inputs,
      '-filter_complex', filterParts.join(';'),
      '-map', '[vout]',
      '-map', `${slides.length}:a`,
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '23',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'copy',
      '-movflags', '+faststart',
      '-shortest',
      OUT_MP4,
    ]);

    const stat = fs.statSync(OUT_MP4);
    console.log(
      `DONE! ${OUT_MP4} | ${(stat.size / (1024 * 1024)).toFixed(2)} MB | ${totalDuration.toFixed(1)}s`,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
