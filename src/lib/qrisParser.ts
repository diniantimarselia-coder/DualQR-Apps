import jsQR from 'jsqr';
import {
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HybridBinarizer,
  QRCodeReader,
  RGBLuminanceSource,
} from '@zxing/library';
import { loadImageElement } from './imageStego';

export interface QrisEmvValidation {
  isEmvQris: boolean;
  isValidStandardQris: boolean;
  crcValid: boolean;
  declaredCrc?: string;
  computedCrc?: string;
  qrisType?: 'Statis' | 'Dinamis';
  countryCode?: string;
  currencyCode?: string;
  acquirerName?: string;
  isPhishingOrUrl: boolean;
  issues: string[];
}

export interface DetectedQrInfo {
  rawText: string;
  isQris: boolean;
  merchantName?: string;
  merchantCity?: string;
  nmid?: string;
  acquirer?: string;
  amount?: string;
  emvValidation: QrisEmvValidation;
  suggestedLabel: string;
  suggestedSecretTemplate: string;
}

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

/**
 * Standard EMVCo QRIS CRC-16/CCITT-FALSE (polynomial 0x1021, init 0xFFFF) over UTF-8 bytes
 */
export function computeEmvCrc16(input: string): string {
  const bytes = utf8Encoder.encode(input);
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= (bytes[i] & 0xff) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseEmvTlvChars(payload: string): { tags: Record<string, string>; complete: boolean } {
  const tags: Record<string, string> = {};
  let i = 0;
  while (i + 4 <= payload.length) {
    const tag = payload.slice(i, i + 2);
    const lenStr = payload.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
      return { tags, complete: false };
    }
    const len = parseInt(lenStr, 10);
    const valStart = i + 4;
    const valEnd = valStart + len;
    if (valEnd > payload.length) {
      return { tags, complete: false };
    }
    tags[tag] = payload.slice(valStart, valEnd);
    i = valEnd;
  }
  return { tags, complete: i === payload.length && Object.keys(tags).length > 0 };
}

function parseEmvTlvBytes(payload: string): { tags: Record<string, string>; complete: boolean } {
  const bytes = utf8Encoder.encode(payload);
  const tags: Record<string, string> = {};
  let i = 0;
  while (i + 4 <= bytes.length) {
    const tag = utf8Decoder.decode(bytes.subarray(i, i + 2));
    const lenStr = utf8Decoder.decode(bytes.subarray(i + 2, i + 4));
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
      return { tags, complete: false };
    }
    const len = parseInt(lenStr, 10);
    const valStart = i + 4;
    const valEnd = valStart + len;
    if (valEnd > bytes.length) {
      return { tags, complete: false };
    }
    tags[tag] = utf8Decoder.decode(bytes.subarray(valStart, valEnd));
    i = valEnd;
  }
  return { tags, complete: i === bytes.length && Object.keys(tags).length > 0 };
}

function parseEmvTlv(payload: string): { tags: Record<string, string>; complete: boolean } {
  const byChars = parseEmvTlvChars(payload);
  if (byChars.complete) return byChars;
  const byBytes = parseEmvTlvBytes(payload);
  if (byBytes.complete) return byBytes;
  return Object.keys(byBytes.tags).length > Object.keys(byChars.tags).length ? byBytes : byChars;
}

function mapAcquirerDisplayName(domain?: string): string | undefined {
  if (!domain) return undefined;
  const upper = domain.toUpperCase();
  if (upper.includes('GOPAY') || upper.includes('GO-JEK') || upper.includes('GOJEK')) return 'GoPay';
  if (upper.includes('SHOPEE') || upper.includes('AIRPAY')) return 'ShopeePay';
  if (upper.includes('DANA')) return 'DANA';
  if (upper.includes('OVO') || upper.includes('VISIONET')) return 'OVO';
  if (upper.includes('LINKAJA') || upper.includes('FINTEK')) return 'LinkAja';
  if (upper.includes('BCA')) return 'BCA';
  if (upper.includes('BRI')) return 'BRI';
  if (upper.includes('MANDIRI')) return 'Bank Mandiri';
  if (upper.includes('BNI')) return 'BNI';
  if (upper.includes('CIMB')) return 'CIMB Niaga';
  if (upper.includes('BSI') || upper.includes('SYARIAH')) return 'BSI';
  if (upper.includes('PERMATA')) return 'Bank Permata';
  if (upper.includes('DANAMON')) return 'Bank Danamon';
  if (upper.includes('NOBU')) return 'Bank Nobu';
  if (upper.includes('BTN')) return 'BTN';
  if (upper.includes('MEGA')) return 'Bank Mega';
  if (upper.includes('SINARMAS')) return 'Bank Sinarmas';
  if (upper.includes('MAYBANK')) return 'Maybank';
  if (upper.includes('OCBC')) return 'OCBC';
  if (upper.includes('SEABANK')) return 'SeaBank';
  if (upper.includes('JAGO')) return 'Bank Jago';
  if (upper.includes('QRIS') || upper.includes('GPN') || upper.includes('ASPI')) {
    return 'QRIS Nasional (GPN)';
  }
  return domain;
}

export function parseQrisText(rawText: string): DetectedQrInfo {
  const cleaned = rawText.replace(/[\u0000-\u001F\u007F\uFEFF]/g, '').trim();
  const isPhishingOrUrl = /^(https?:\/\/|www\.|bit\.ly\/|tinyurl\.com\/)/i.test(cleaned);
  const looksLikeEmv = cleaned.startsWith('000201');

  if (!looksLikeEmv) {
    const shortPreview = cleaned.length > 56 ? `${cleaned.slice(0, 56)}…` : cleaned;
    return {
      rawText: cleaned,
      isQris: false,
      emvValidation: {
        isEmvQris: false,
        isValidStandardQris: false,
        crcValid: false,
        isPhishingOrUrl,
        issues: [
          isPhishingOrUrl
            ? 'QR ini isinya link website, bukan QRIS pembayaran.'
            : 'Isi QR ini bukan format QRIS pembayaran.',
        ],
      },
      suggestedLabel: shortPreview || 'Foto QR',
      suggestedSecretTemplate: `Info QR Resmi\nTujuan: ${shortPreview}\nCatatan: `,
    };
  }

  const parsedRoot = parseEmvTlv(cleaned);
  const root = parsedRoot.tags;
  const merchantName = root['59']?.trim();
  const merchantCity = root['60']?.trim();
  const amount = root['54']?.trim();
  const countryCode = root['58']?.trim().toUpperCase();
  const currencyCode = root['53']?.trim();
  const mcc = root['52']?.trim();
  const poi = root['01']?.trim();
  const qrisType: 'Statis' | 'Dinamis' | undefined =
    poi === '11' ? 'Statis' : poi === '12' ? 'Dinamis' : undefined;

  // Verify EMVCo CRC-16/CCITT-FALSE at Tag 6304XXXX
  let crcValid = false;
  let declaredCrc: string | undefined;
  let computedCrc: string | undefined;
  const crcTagIdx = cleaned.lastIndexOf('6304');
  if (crcTagIdx !== -1 && crcTagIdx + 8 === cleaned.length) {
    declaredCrc = cleaned.slice(crcTagIdx + 4).toUpperCase();
    computedCrc = computeEmvCrc16(cleaned.slice(0, crcTagIdx + 4));
    crcValid = /^[0-9A-F]{4}$/.test(declaredCrc) && declaredCrc === computedCrc;
  }

  // Extract NMID (Tag 51 -> subtag 02) and Acquirer domain (Tags 02..51 -> subtag 00)
  let nmid: string | undefined;
  let acquirer: string | undefined;
  let hasMerchantAccountTag = false;

  if (root['51']) {
    hasMerchantAccountTag = true;
    const sub51 = parseEmvTlv(root['51']).tags;
    if (sub51['02']) nmid = sub51['02'].trim();
    if (!acquirer && sub51['00']) acquirer = sub51['00'].trim();
  }

  for (let t = 2; t <= 50; t++) {
    const key = String(t).padStart(2, '0');
    if (root[key]) {
      hasMerchantAccountTag = true;
      if (t >= 26) {
        const sub = parseEmvTlv(root[key]).tags;
        if (sub['00'] && (!acquirer || acquirer.toUpperCase().includes('QRIS'))) {
          acquirer = sub['00'].trim();
        }
        if (!nmid && sub['02']) {
          nmid = sub['02'].trim();
        }
      }
    }
  }

  const issues: string[] = [];
  if (!parsedRoot.complete) issues.push('Struktur data QRIS rusak atau kepotong.');
  if (poi && poi !== '11' && poi !== '12') issues.push('Kode tipe QRIS (statis/dinamis) nggak valid.');
  if (mcc && !/^\d{4}$/.test(mcc)) issues.push('Kode kategori merchant nggak valid.');
  if (countryCode !== 'ID') issues.push('Kode negaranya bukan Indonesia.');
  if (currencyCode && currencyCode !== '360') issues.push('Mata uangnya bukan Rupiah.');
  if (!hasMerchantAccountTag) issues.push('Data rekening tokonya nggak lengkap.');
  if (!merchantName) issues.push('Nama tokonya kosong.');
  if (!crcValid) {
    issues.push(
      declaredCrc && computedCrc
        ? `Kode cek QRIS (CRC-16) nggak cocok (tertulis ${declaredCrc}, harusnya ${computedCrc}).`
        : 'Kode cek QRIS (CRC-16) hilang atau kepotong.'
    );
  }

  const isEmvQris =
    countryCode === 'ID' ||
    Boolean(nmid) ||
    cleaned.includes('ID.CO.') ||
    cleaned.includes('ID.QRIS') ||
    cleaned.startsWith('000201');
  const isValidStandardQris =
    parsedRoot.complete &&
    isEmvQris &&
    crcValid &&
    (!poi || poi === '11' || poi === '12') &&
    (!mcc || /^\d{4}$/.test(mcc)) &&
    countryCode === 'ID' &&
    (!currencyCode || currencyCode === '360') &&
    hasMerchantAccountTag &&
    Boolean(merchantName);

  const acquirerName = mapAcquirerDisplayName(acquirer);
  const label = merchantName ? `QRIS ${merchantName}` : 'QRIS Toko';
  const lines = [
    `QRIS Resmi ${merchantName || 'Toko'}`,
    merchantCity ? `Lokasi: ${merchantCity}` : null,
    acquirerName ? `Aplikasi / Bank: ${acquirerName}` : null,
    nmid ? `NMID: ${nmid}` : null,
    'Catatan: QRIS asli milik toko ini',
  ].filter(Boolean);

  return {
    rawText: cleaned,
    isQris: isEmvQris,
    merchantName,
    merchantCity,
    nmid,
    acquirer,
    amount,
    emvValidation: {
      isEmvQris,
      isValidStandardQris,
      crcValid,
      declaredCrc,
      computedCrc,
      qrisType,
      countryCode,
      currencyCode,
      acquirerName,
      isPhishingOrUrl,
      issues,
    },
    suggestedLabel: label,
    suggestedSecretTemplate: lines.join('\n'),
  };
}

interface CropRect {
  xFrac: number;
  yFrac: number;
  wFrac: number;
  hFrac: number;
}

interface CanvasBuffer {
  canvas: HTMLCanvasElement;
  data: Uint8ClampedArray;
  w: number;
  h: number;
}

/**
 * Draws the requested crop onto a canvas with a generous white quiet-zone border
 * so tight-cropped QRIS screenshots always decode cleanly.
 */
function getCanvasData(
  img: HTMLImageElement,
  crop: CropRect,
  maxDim?: number,
  addQuietZone = true
): CanvasBuffer | null {
  const sx = Math.floor(img.naturalWidth * crop.xFrac);
  const sy = Math.floor(img.naturalHeight * crop.yFrac);
  const sw = Math.max(1, Math.floor(img.naturalWidth * crop.wFrac));
  const sh = Math.max(1, Math.floor(img.naturalHeight * crop.hFrac));

  let dw = sw;
  let dh = sh;
  if (maxDim && Math.max(dw, dh) > maxDim) {
    const scale = maxDim / Math.max(dw, dh);
    dw = Math.max(1, Math.round(dw * scale));
    dh = Math.max(1, Math.round(dh * scale));
  }

  const pad = addQuietZone ? Math.max(16, Math.round(Math.min(dw, dh) * 0.06)) : 0;
  const w = dw + pad * 2;
  const h = dh + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, sx, sy, sw, sh, pad, pad, dw, dh);
  const imageData = ctx.getImageData(0, 0, w, h);
  return { canvas, data: imageData.data, w, h };
}

function tryJsQr(data: Uint8ClampedArray, w: number, h: number): string | null {
  try {
    const decoded = jsQR(data, w, h, { inversionAttempts: 'attemptBoth' });
    return decoded?.data ?? null;
  } catch {
    return null;
  }
}

const zxingHints = new Map<DecodeHintType, unknown>([[DecodeHintType.TRY_HARDER, true]]);

/**
 * Decodes dense, logo-embedded, or slightly shadowed QRIS posters via ZXing
 * using both HybridBinarizer (local adaptive) and GlobalHistogramBinarizer.
 */
function tryZxing(data: Uint8ClampedArray, w: number, h: number): string | null {
  try {
    const luminances = new Uint8ClampedArray(w * h);
    for (let p = 0, i = 0; p < w * h; p++, i += 4) {
      luminances[p] = (306 * data[i] + 601 * data[i + 1] + 117 * data[i + 2]) >> 10;
    }
    const source = new RGBLuminanceSource(luminances, w, h);
    const reader = new QRCodeReader();

    try {
      const result = reader.decode(new BinaryBitmap(new HybridBinarizer(source)), zxingHints);
      const txt = result?.getText()?.trim();
      if (txt) return txt;
    } catch {
      // Try GlobalHistogramBinarizer next
    }

    reader.reset();
    try {
      const result = reader.decode(
        new BinaryBitmap(new GlobalHistogramBinarizer(source)),
        zxingHints
      );
      const txt = result?.getText()?.trim();
      if (txt) return txt;
    } catch {
      // Try inverted image (dark mode QR)
    }

    reader.reset();
    try {
      const inverted = source.invert();
      const result = reader.decode(new BinaryBitmap(new HybridBinarizer(inverted)), zxingHints);
      const txt = result?.getText()?.trim();
      if (txt) return txt;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Computes Otsu's optimal luminance threshold for photos taken in dim or bright lighting,
 * optionally stripping bright red QRIS poster frame corners.
 */
function buildCleanedBinary(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  options: { stripRedAccent: boolean; dilate: boolean }
): Uint8ClampedArray {
  const pixelCount = w * h;
  const rawLum = new Uint8Array(pixelCount);
  const hist = new Uint32Array(256);

  for (let i = 0, p = 0; p < pixelCount; i += 4, p++) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    const isBrightRedAccent =
      options.stripRedAccent && r > 165 && g < 110 && b < 120 && r - g > 70;
    const lum = isBrightRedAccent ? 255 : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    rawLum[p] = lum;
    hist[lum]++;
  }

  // Otsu threshold
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 148;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = pixelCount - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  // Keep threshold within sensible range so nearly-white crops don't collapse
  threshold = Math.max(85, Math.min(205, threshold));

  const lumGrid = new Uint8Array(pixelCount);
  for (let p = 0; p < pixelCount; p++) {
    lumGrid[p] = rawLum[p] < threshold ? 0 : 255;
  }

  const finalGrid = options.dilate ? new Uint8Array(pixelCount) : lumGrid;
  if (options.dilate) {
    finalGrid.fill(255);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (
          lumGrid[idx] === 0 ||
          lumGrid[idx - 1] === 0 ||
          lumGrid[idx + 1] === 0 ||
          lumGrid[idx - w] === 0 ||
          lumGrid[idx + w] === 0
        ) {
          finalGrid[idx] = 0;
        }
      }
    }
  }

  const out = new Uint8ClampedArray(pixelCount * 4);
  for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
    const v = finalGrid[p];
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }
  return out;
}

async function tryNativeBarcodeDetector(src: ImageBitmapSource): Promise<string | null> {
  try {
    const DetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => {
          detect: (input: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
        };
      }
    ).BarcodeDetector;
    if (!DetectorCtor) return null;
    const detector = new DetectorCtor({ formats: ['qr_code'] });
    const results = await detector.detect(src);
    const value = results?.[0]?.rawValue?.trim();
    return value || null;
  } catch {
    return null;
  }
}

export async function detectQrFromDataUrl(dataUrl: string): Promise<DetectedQrInfo | null> {
  try {
    const img = await loadImageElement(dataUrl);

    const fullRect: CropRect = { xFrac: 0, yFrac: 0, wFrac: 1, hFrac: 1 };
    const posterQrRect: CropRect = { xFrac: 0.06, yFrac: 0.2, wFrac: 0.88, hFrac: 0.72 };
    const centerQrRect: CropRect = { xFrac: 0.05, yFrac: 0.1, wFrac: 0.9, hFrac: 0.8 };
    const tightCenterRect: CropRect = { xFrac: 0.12, yFrac: 0.18, wFrac: 0.76, hFrac: 0.62 };
    const midTallRect: CropRect = { xFrac: 0.08, yFrac: 0.25, wFrac: 0.84, hFrac: 0.54 };
    const upperQrRect: CropRect = { xFrac: 0.05, yFrac: 0.05, wFrac: 0.9, hFrac: 0.65 };
    const lowerQrRect: CropRect = { xFrac: 0.05, yFrac: 0.28, wFrac: 0.9, hFrac: 0.68 };

    // Pass 0: Browser native BarcodeDetector on original image & padded canvas
    const nativeText = await tryNativeBarcodeDetector(img);
    if (nativeText) {
      return parseQrisText(nativeText);
    }

    const paddedFull1200 = getCanvasData(img, fullRect, 1200, true);
    if (paddedFull1200) {
      const nativePadded = await tryNativeBarcodeDetector(paddedFull1200.canvas);
      if (nativePadded) return parseQrisText(nativePadded);
    }

    // Pass 1: ZXing (handles logos, dense Version 10-16 QRIS, shadows, slight tilt) + jsQR
    const scanPlans: Array<[CropRect, number | undefined]> = [
      [fullRect, 1200],
      [fullRect, 800],
      [fullRect, undefined],
      [posterQrRect, 1000],
      [tightCenterRect, 900],
      [midTallRect, 900],
      [centerQrRect, 900],
      [lowerQrRect, 900],
      [upperQrRect, 900],
      [fullRect, 560],
    ];

    for (const [rect, maxDim] of scanPlans) {
      const buf =
        rect === fullRect && maxDim === 1200 && paddedFull1200
          ? paddedFull1200
          : getCanvasData(img, rect, maxDim, true);
      if (!buf) continue;

      const zxingHit = tryZxing(buf.data, buf.w, buf.h);
      if (zxingHit) return parseQrisText(zxingHit);

      const jsQrHit = tryJsQr(buf.data, buf.w, buf.h);
      if (jsQrHit) return parseQrisText(jsQrHit);
    }

    // Pass 2: Adaptive Otsu contrast cleaning (with & without red-border stripping) -> ZXing + jsQR
    for (const rect of [posterQrRect, tightCenterRect, fullRect, midTallRect, lowerQrRect]) {
      const buf = getCanvasData(img, rect, 820, true);
      if (!buf) continue;

      for (const opts of [
        { stripRedAccent: true, dilate: false },
        { stripRedAccent: false, dilate: false },
        { stripRedAccent: true, dilate: true },
      ]) {
        const cleaned = buildCleanedBinary(buf.data, buf.w, buf.h, opts);
        const zHit = tryZxing(cleaned, buf.w, buf.h);
        if (zHit) return parseQrisText(zHit);

        const jHit = tryJsQr(cleaned, buf.w, buf.h);
        if (jHit) return parseQrisText(jHit);
      }
    }

    return null;
  } catch {
    return null;
  }
}
