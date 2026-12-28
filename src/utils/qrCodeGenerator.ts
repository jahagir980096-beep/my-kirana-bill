/**
 * Zero-dependency ISO/IEC 18004 QR Code SVG Generator (Byte mode, ECC Level L, Versions 1–6).
 * Works 100% offline in Electron, Android APK, and Web browsers without any external API or package.
 * Supports up to 134 UTF-8 bytes — plenty for local Wi-Fi pairing URLs like:
 *   http://192.168.1.100:3000/?kirana_pair=<32-hex-code>
 */

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecCodewords: number;
  numBlocks: number;
  alignment: number[];
}

// ISO/IEC 18004 Table 9 (ECC Level L, single-block for V1-5, 2-block for V6)
const VERSION_SPECS: QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecCodewords: 7, numBlocks: 1, alignment: [] },
  { version: 2, size: 25, dataCodewords: 34, ecCodewords: 10, numBlocks: 1, alignment: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, ecCodewords: 15, numBlocks: 1, alignment: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, ecCodewords: 20, numBlocks: 1, alignment: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, ecCodewords: 26, numBlocks: 1, alignment: [6, 30] },
  { version: 6, size: 41, dataCodewords: 136, ecCodewords: 18, numBlocks: 2, alignment: [6, 34] },
];

// GF(256) exp/log tables using primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function encodeUtf8(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(bytes);
}

function selectSpec(byteLen: number): QrVersionSpec {
  // Byte mode overhead: 4-bit mode + 8-bit length = 12 bits (2 bytes total worst case)
  for (const spec of VERSION_SPECS) {
    if (byteLen + 2 <= spec.dataCodewords) return spec;
  }
  throw new Error(`QR payload too long (${byteLen} bytes; max 134 bytes).`);
}

function buildCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };

  // Mode indicator 0100 (Byte mode)
  pushBits(0b0100, 4);
  // Character count indicator (8 bits for Versions 1–9)
  pushBits(bytes.length, 8);
  // Payload bytes
  for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);

  const maxBits = spec.dataCodewords * 8;
  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  // Align to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  let pos = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    data[pos++] = b;
  }
  // Pad codewords alternating 0xEC, 0x11
  let padToggle = true;
  while (pos < spec.dataCodewords) {
    data[pos++] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }

  // Split into RS blocks & interleave
  const blockDataLen = Math.floor(spec.dataCodewords / spec.numBlocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.numBlocks; b += 1) {
    const start = b * blockDataLen;
    const block = data.slice(start, start + blockDataLen);
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEcc(block, spec.ecCodewords));
  }

  const out: number[] = [];
  for (let i = 0; i < blockDataLen; i += 1) {
    for (const db of dataBlocks) out.push(db[i]);
  }
  for (let i = 0; i < spec.ecCodewords; i += 1) {
    for (const eb of ecBlocks) out.push(eb[i]);
  }
  return new Uint8Array(out);
}

// Precomputed BCH(15,5) format bits for ECC Level L (01) and Mask 0 (000) XOR 0x5412 = 0x77C4
const FORMAT_BITS_L_MASK0 = 0x77c4;

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = encodeUtf8(text);
  const spec = selectSpec(bytes.length);
  const n = spec.size;
  const codewords = buildCodewords(bytes, spec);

  const modules: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const isFunc: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setModule = (r: number, c: number, dark: boolean, func = true) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r][c] = dark;
    if (func) isFunc[r][c] = true;
  };

  // Finder patterns + 1-module white separator
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setModule(r, c, inOuter && (onBorder || inCenter), true);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    const dark = i % 2 === 0;
    setModule(6, i, dark, true);
    setModule(i, 6, dark, true);
  }

  // Alignment patterns (skip corners overlapping finder patterns)
  for (const ar of spec.alignment) {
    for (const ac of spec.alignment) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === n - 7) || (ar === n - 7 && ac === 6)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setModule(ar + dr, ac + dc, dist !== 1, true);
        }
      }
    }
  }

  // Dark module
  setModule(n - 8, 8, true, true);

  // Reserve format info modules
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    isFunc[8][n - 1 - i] = true;
  }
  for (let i = 0; i < 7; i += 1) {
    isFunc[n - 1 - i][8] = true;
  }

  // Zig-zag placement of data + ECC bits with Mask 0: (r + c) % 2 === 0
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1; // Skip vertical timing column
    for (let step = 0; step < n; step += 1) {
      const r = upward ? n - 1 - step : step;
      for (let d = 0; d < 2; d += 1) {
        const c = col - d;
        if (isFunc[r][c]) continue;
        let bit = 0;
        if (bitIndex < totalBits) {
          const cw = codewords[bitIndex >> 3];
          bit = (cw >> (7 - (bitIndex & 7))) & 1;
          bitIndex += 1;
        }
        const masked = (r + c) % 2 === 0 ? bit ^ 1 : bit;
        modules[r][c] = masked === 1;
      }
    }
    upward = !upward;
  }

  // Write Format Information (ECC L, Mask 0)
  for (let i = 0; i < 15; i += 1) {
    const bit = ((FORMAT_BITS_L_MASK0 >> i) & 1) === 1;
    // Copy 1 around top-left finder
    if (i < 6) setModule(i, 8, bit, true);
    else if (i < 8) setModule(i + 1, 8, bit, true);
    else setModule(8, 14 - i, bit, true);

    // Copy 2 around bottom-left and top-right finders
    if (i < 8) setModule(8, n - 1 - i, bit, true);
    else setModule(n - 15 + i, 8, bit, true);
  }

  return modules;
}

export function generateQrSvg(
  text: string,
  options: { quietZone?: number; darkColor?: string; lightColor?: string } = {},
): string {
  const quiet = options.quietZone ?? 4;
  const dark = options.darkColor ?? '#0f172a';
  const light = options.lightColor ?? '#ffffff';
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const total = n + quiet * 2;

  const rects: string[] = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (matrix[r][c]) {
        rects.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${total}" height="${total}" fill="${light}"/><path d="${rects.join('')}" fill="${dark}"/></svg>`;
}
