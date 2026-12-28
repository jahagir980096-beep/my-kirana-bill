import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const ASSETS_DIR = path.join(ROOT_DIR, 'src', 'assets', 'images');
const OUT_DIR = path.join(ROOT_DIR, 'public', 'promo');
const OUT_MP4 = path.join(OUT_DIR, 'MY-KIRANA-BILL-TikTok-HD.mp4');
const FONT_BOLD = '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf';
const FONT_REG = '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf';
const FALLBACK_FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const PKG_VERSION = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'),
).version || '1.0.6';

const WIDTH = 1080;
const HEIGHT = 1920;
const FPS = 30;
const SCENE_DURATION = 5.8;
const TRANSITION_DURATION = 0.55;

function findAsset(prefix) {
  const files = fs.readdirSync(ASSETS_DIR).filter((f) => f.startsWith(prefix) && /\.(jpg|jpeg|png)$/i.test(f));
  if (files.length === 0) {
    throw new Error(`Missing promo scene asset matching ${prefix}`);
  }
  return path.join(ASSETS_DIR, files[0]);
}

function escapeDrawText(str) {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

function pickFont(preferred) {
  return fs.existsSync(preferred) ? preferred : FALLBACK_FONT;
}

const boldFont = pickFont(FONT_BOLD);
const regFont = pickFont(FONT_REG);

function alphaExpr(start, end) {
  const fade = 0.35;
  return `if(lt(t,${start}),0,if(lt(t,${(start + fade).toFixed(2)}),(t-${start})/${fade},if(lt(t,${(end - fade).toFixed(2)}),1,if(lt(t,${end}),(${end}-t)/${fade},0))))`;
}

function makeTextFilter({
  text,
  y,
  size = 48,
  color = 'white',
  font = boldFont,
  start = 0.2,
  end = SCENE_DURATION - 0.15,
  box = false,
  boxColor = '0x0f172a@0.72',
  boxPad = 18,
  borderW = 2,
  borderColor = '0x15803d@0.75',
}) {
  const parts = [
    `fontfile='${font}'`,
    `text='${escapeDrawText(text)}'`,
    `expansion=none`,
    `fontsize=${size}`,
    `fontcolor=${color}`,
    `x=(w-text_w)/2`,
    `y=${y}`,
    `alpha='${alphaExpr(start, end)}'`,
    `shadowcolor=0x000000@0.65`,
    `shadowx=0`,
    `shadowy=4`,
  ];
  if (box) {
    parts.push(`box=1`, `boxcolor=${boxColor}`, `boxborderw=${boxPad}`);
  }
  if (borderW > 0 && !box) {
    parts.push(`borderw=${borderW}`, `bordercolor=${borderColor}`);
  }
  return `drawtext=${parts.join(':')}`;
}

const SCENES = [
  {
    prefix: 'tiktok_scene1_hero',
    zoomDir: 'in',
    topScrim: 0.72,
    bottomScrim: 0.80,
    overlays: [
      { text: 'MY KIRANA BILL', y: 185, size: 96, color: 'white', start: 0.15, borderW: 4, borderColor: '0x052e16@0.9' },
      { text: `v${PKG_VERSION}  |  OFFICIAL RELEASE`, y: 312, size: 36, color: '0xfde047', font: boldFont, start: 0.35, box: true, boxColor: '0x064e3b@0.88', boxPad: 14 },
      { text: 'SMART GROCERY BILLING POS', y: 410, size: 40, color: '0xecfdf5', start: 0.55, borderW: 2, borderColor: '0x064e3b@0.8' },
      { text: 'Windows EXE  •  Android APK  •  Web', y: 1460, size: 42, color: 'white', start: 0.65, box: true, boxColor: '0x15803d@0.90', boxPad: 22 },
      { text: '100% Offline Ready  •  No Monthly Fee', y: 1585, size: 36, color: '0xfef9c3', font: regFont, start: 0.85, borderW: 2, borderColor: '0x022c22@0.9' },
      { text: 'Created by Jahagir  •  +977 9800961009', y: 1690, size: 32, color: '0xd1fae5', font: boldFont, start: 1.0, borderW: 1, borderColor: '0x022c22@0.85' },
    ],
  },
  {
    prefix: 'tiktok_scene2_billing',
    zoomDir: 'out',
    topScrim: 0.76,
    bottomScrim: 0.82,
    overlays: [
      { text: 'FAST & SMART BILLING', y: 175, size: 74, color: 'white', start: 0.15, borderW: 3, borderColor: '0x022c22@0.9' },
      { text: 'Built for Nepal & India Kirana Shops', y: 278, size: 36, color: '0x86efac', font: regFont, start: 0.35, borderW: 2, borderColor: '0x022c22@0.85' },
      { text: 'KG / Gram / Liter / Box / Piece', y: 1320, size: 42, color: 'white', start: 0.55, box: true, boxColor: '0x064e3b@0.88', boxPad: 20 },
      { text: 'English + Nepali  •  Auto 13% VAT', y: 1445, size: 40, color: '0xfde047', start: 0.85, box: true, boxColor: '0x0f172a@0.84', boxPad: 18 },
      { text: 'Edit Saved Bills  (Same Bill No!)', y: 1565, size: 38, color: 'white', start: 1.15, box: true, boxColor: '0x15803d@0.88', boxPad: 18 },
      { text: 'Fast Search  •  12+ Preloaded Items', y: 1685, size: 32, color: '0xe2e8f0', font: regFont, start: 1.35, borderW: 1, borderColor: '0x022c22@0.9' },
    ],
  },
  {
    prefix: 'tiktok_scene3_devices',
    zoomDir: 'in',
    topScrim: 0.76,
    bottomScrim: 0.82,
    overlays: [
      { text: 'PC  +  MOBILE  +  PRINTER', y: 175, size: 70, color: 'white', start: 0.15, borderW: 3, borderColor: '0x022c22@0.9' },
      { text: 'Direct Shop Wi-Fi Sync  (No Cloud Needed)', y: 276, size: 34, color: '0x6ee7b7', font: boldFont, start: 0.35, borderW: 2, borderColor: '0x022c22@0.9' },
      { text: 'Windows Setup (.exe)  •  Portable', y: 1320, size: 40, color: 'white', start: 0.55, box: true, boxColor: '0x0f172a@0.84', boxPad: 18 },
      { text: 'Android Mobile App (.apk)  •  PWA', y: 1435, size: 40, color: '0x86efac', start: 0.85, box: true, boxColor: '0x064e3b@0.88', boxPad: 18 },
      { text: 'Username + Password Secured Sync', y: 1550, size: 38, color: '0xfde047', start: 1.15, box: true, boxColor: '0x0f172a@0.84', boxPad: 18 },
      { text: '58mm  •  80mm  •  A4 Thermal Printing', y: 1675, size: 34, color: 'white', font: boldFont, start: 1.35, borderW: 2, borderColor: '0x022c22@0.9' },
    ],
  },
  {
    prefix: 'tiktok_scene4_whatsapp',
    zoomDir: 'out',
    topScrim: 0.74,
    bottomScrim: 0.82,
    overlays: [
      { text: 'POWERFUL SHOP TOOLS', y: 175, size: 72, color: 'white', start: 0.15, borderW: 3, borderColor: '0x022c22@0.9' },
      { text: 'Everything Your Counter Needs', y: 276, size: 36, color: '0xfef08a', font: regFont, start: 0.35, borderW: 2, borderColor: '0x022c22@0.9' },
      { text: '1-Click Direct WhatsApp Bill Send', y: 1320, size: 40, color: 'white', start: 0.55, box: true, boxColor: '0x15803d@0.90', boxPad: 18 },
      { text: 'Customer Credit / Udhar Khata', y: 1435, size: 40, color: '0xfde047', start: 0.85, box: true, boxColor: '0x0f172a@0.84', boxPad: 18 },
      { text: 'Dual B.S. / A.D. Date  •  NPR-INR Batta', y: 1550, size: 36, color: 'white', start: 1.15, box: true, boxColor: '0x064e3b@0.88', boxPad: 18 },
      { text: 'Auto JSON + Excel + ZIP Safe Backup', y: 1670, size: 34, color: '0xd1fae5', font: boldFont, start: 1.35, borderW: 2, borderColor: '0x022c22@0.9' },
    ],
  },
  {
    prefix: 'tiktok_scene5_outro',
    zoomDir: 'in',
    topScrim: 0.40,
    bottomScrim: 0.55,
    overlays: [
      { text: 'UPGRADE YOUR SHOP TODAY', y: 395, size: 38, color: '0xfde047', start: 0.15, borderW: 2, borderColor: '0x022c22@0.8' },
      { text: 'MY KIRANA BILL', y: 495, size: 102, color: 'white', start: 0.30, borderW: 5, borderColor: '0x064e3b@0.95' },
      { text: `VERSION ${PKG_VERSION}  •  FREE PUBLIC RELEASE`, y: 640, size: 34, color: '0x86efac', start: 0.50, box: true, boxColor: '0x064e3b@0.88', boxPad: 14 },
      { text: 'WINDOWS  (.EXE)', y: 815, size: 48, color: 'white', start: 0.70, box: true, boxColor: '0x0f172a@0.82', boxPad: 22 },
      { text: 'ANDROID  (.APK)', y: 950, size: 48, color: 'white', start: 0.90, box: true, boxColor: '0x15803d@0.88', boxPad: 22 },
      { text: 'WEB APP  (PWA)', y: 1085, size: 48, color: '0xfde047', start: 1.10, box: true, boxColor: '0x0f172a@0.82', boxPad: 22 },
      { text: '100% Offline  •  Safe Bills  •  Fast Print', y: 1270, size: 36, color: '0xecfdf5', font: regFont, start: 1.25, borderW: 2, borderColor: '0x022c22@0.9' },
      { text: 'Created by Jahagir', y: 1450, size: 52, color: 'white', start: 1.35, borderW: 3, borderColor: '0x064e3b@0.9' },
      { text: 'WhatsApp / Call: +977 9800961009', y: 1545, size: 42, color: '0xfde047', start: 1.45, box: true, boxColor: '0x064e3b@0.92', boxPad: 18 },
      { text: 'GitHub Public Release Ready', y: 1685, size: 32, color: '0x6ee7b7', font: regFont, start: 1.55, borderW: 1, borderColor: '0x022c22@0.9' },
    ],
  },
];

function runFfmpeg(args) {
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: 'inherit',
  });
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kirana-tiktok-'));
  const clipPaths = [];
  const totalFrames = Math.round(SCENE_DURATION * FPS);

  try {
    console.log('Rendering 5 Full HD 9:16 vertical scenes...');
    for (let i = 0; i < SCENES.length; i += 1) {
      const scene = SCENES[i];
      const imgPath = findAsset(scene.prefix);
      const outClip = path.join(tmpDir, `scene-${i}.mp4`);

      const zoomExpr =
        scene.zoomDir === 'in'
          ? `min(zoom+0.00055,1.10)`
          : `if(eq(on,1),1.10,max(1.0,zoom-0.00055))`;

      const filters = [
        `scale=1200:2134:force_original_aspect_ratio=increase`,
        `crop=1200:2134`,
        `zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${WIDTH}x${HEIGHT}:fps=${FPS}`,
        ...(scene.prefix === 'tiktok_scene5_outro'
          ? [`drawbox=x=0:y=0:w=iw:h=ih:color=0x02170e@0.32:t=fill`]
          : [
              `drawbox=x=0:y=0:w=iw:h=520:color=0x02170e@${scene.topScrim}:t=fill`,
              `drawbox=x=0:y=518:w=iw:h=3:color=0x34d399@0.55:t=fill`,
              `drawbox=x=0:y=1240:w=iw:h=680:color=0x02170e@${scene.bottomScrim}:t=fill`,
              `drawbox=x=0:y=1238:w=iw:h=3:color=0x34d399@0.55:t=fill`,
            ]),
        ...scene.overlays.map(makeTextFilter),
        `format=yuv420p`,
      ];

      runFfmpeg([
        '-loop', '1',
        '-i', imgPath,
        '-vf', filters.join(','),
        '-t', String(SCENE_DURATION),
        '-r', String(FPS),
        '-c:v', 'libx264',
        '-preset', 'medium',
        '-crf', '18',
        '-pix_fmt', 'yuv420p',
        outClip,
      ]);
      clipPaths.push(outClip);
      console.log(`  Scene ${i + 1}/5 complete`);
    }

    // Calculate total duration with overlapping xfade transitions
    const totalDuration =
      SCENE_DURATION * SCENES.length - TRANSITION_DURATION * (SCENES.length - 1);

    // Synthesize a clean, copyright-free upbeat background music bed (stereo 44.1 kHz)
    const audioPath = path.join(tmpDir, 'promo-music.m4a');
    console.log(`Generating upbeat royalty-free soundtrack (${totalDuration.toFixed(1)}s)...`);
    const chordExpr = [
      // Gentle energetic pulsing pad cycling Am - F - C - G every 2 seconds
      '0.11*sin(2*PI*(if(lt(mod(t,8),2),220,if(lt(mod(t,8),4),174.61,if(lt(mod(t,8),6),261.63,196))))*t)',
      '0.08*sin(2*PI*(if(lt(mod(t,8),2),261.63,if(lt(mod(t,8),4),220,if(lt(mod(t,8),6),329.63,246.94))))*t)',
      '0.07*sin(2*PI*(if(lt(mod(t,8),2),329.63,if(lt(mod(t,8),4),261.63,if(lt(mod(t,8),6),392,293.66))))*t)',
      // Soft rhythmic plucks at 120 BPM (every 0.5s)
      '0.10*exp(-8*mod(t,0.5))*sin(2*PI*(if(lt(mod(t,8),2),440,if(lt(mod(t,8),4),349.23,if(lt(mod(t,8),6),523.25,392))))*t)',
      // Soft kick thump every 0.5s
      '0.14*exp(-18*mod(t,0.5))*sin(2*PI*(65+90*exp(-30*mod(t,0.5)))*t)',
    ].join('+');

    const stereoRight = chordExpr.replaceAll('0.08*sin', '0.09*sin');
    runFfmpeg([
      '-f', 'lavfi',
      '-i', `aevalsrc='${chordExpr}|${stereoRight}':s=44100:d=${totalDuration.toFixed(2)}`,
      '-af', `lowpass=f=3200,afade=t=in:st=0:d=1.2,afade=t=out:st=${(totalDuration - 2.0).toFixed(2)}:d=2.0,volume=0.85`,
      '-c:a', 'aac',
      '-b:a', '192k',
      audioPath,
    ]);

    // Stitch clips with smooth xfade transitions + soundtrack
    console.log('Stitching final 1080x1920 Full HD TikTok MP4...');
    const transitions = ['fade', 'smoothleft', 'smoothup', 'smoothleft'];
    const inputs = [];
    for (const c of clipPaths) {
      inputs.push('-i', c);
    }
    inputs.push('-i', audioPath);

    const filterParts = [];
    let lastLabel = '0:v';
    for (let i = 1; i < clipPaths.length; i += 1) {
      const offset = Number((i * (SCENE_DURATION - TRANSITION_DURATION)).toFixed(2));
      const outLabel = i === clipPaths.length - 1 ? 'vout' : `vx${i}`;
      filterParts.push(
        `[${lastLabel}][${i}:v]xfade=transition=${transitions[i - 1]}:duration=${TRANSITION_DURATION}:offset=${offset}[${outLabel}]`,
      );
      lastLabel = outLabel;
    }

    runFfmpeg([
      ...inputs,
      '-filter_complex', filterParts.join(';'),
      '-map', '[vout]',
      '-map', `${clipPaths.length}:a`,
      '-c:v', 'libx264',
      '-profile:v', 'high',
      '-level', '4.1',
      '-preset', 'medium',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-shortest',
      OUT_MP4,
    ]);

    const stats = fs.statSync(OUT_MP4);
    console.log(`SUCCESS: ${OUT_MP4} (${(stats.size / (1024 * 1024)).toFixed(2)} MB)`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
