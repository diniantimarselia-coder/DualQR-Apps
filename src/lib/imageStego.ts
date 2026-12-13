import {
  CipherMode,
  DecryptedPacketResult,
  PACKET_HEADER_BYTES,
  StegoModuleId,
  decryptPacketBody,
  encryptPayloadToPacket,
  parsePacketHeader,
} from './crypto';

export interface PixelBitTrace {
  pixelIndex: number;
  channel: 'R' | 'G' | 'B';
  originalVal: number;
  modifiedVal: number;
  originalBin: string;
  modifiedBin: string;
  embeddedBit: number;
  changed: boolean;
}

export interface ImageEncodeResult {
  stegoDataUrl: string;
  originalDataUrl: string;
  diffDataUrl: string;
  width: number;
  height: number;
  totalPixels: number;
  capacityBytes: number;
  payloadBytes: number;
  payloadBits: number;
  usagePercent: number;
  modifiedChannels: number;
  modifiedPixels: number;
  mse: number;
  psnr: number;
  sampleBitTrace: PixelBitTrace[];
}

export interface LoadedImageInfo {
  dataUrl: string;
  width: number;
  height: number;
  capacityBytes: number;
  fileName: string;
  fileSize?: number;
}

export function calculateImageCapacityBytes(width: number, height: number): number {
  return Math.max(0, Math.floor((width * height * 3) / 8));
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Fotonya gagal dibuka. Pastiin formatnya PNG atau JPG ya.'));
    img.src = src;
  });
}

export async function loadImageFromFile(file: File): Promise<LoadedImageInfo> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Fotonya nggak bisa dibaca. Coba pilih file lain ya.'));
    reader.readAsDataURL(file);
  });

  const img = await loadImageElement(dataUrl);
  return {
    dataUrl,
    width: img.naturalWidth,
    height: img.naturalHeight,
    capacityBytes: calculateImageCapacityBytes(img.naturalWidth, img.naturalHeight),
    fileName: file.name,
    fileSize: file.size,
  };
}

export async function loadImageFromUrl(url: string, fileName: string): Promise<LoadedImageInfo> {
  const img = await loadImageElement(url);
  // Render onto canvas to produce a stable local dataUrl for smooth before/after comparison
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak didukung oleh browser ini.');
  ctx.drawImage(img, 0, 0);
  const dataUrl = canvas.toDataURL('image/png');
  return {
    dataUrl,
    width: img.naturalWidth,
    height: img.naturalHeight,
    capacityBytes: calculateImageCapacityBytes(img.naturalWidth, img.naturalHeight),
    fileName,
  };
}

/**
 * Loads a QRIS poster image and cleanly trims the bottom payment amount footer
 * ("Total Pembayaran Rp...") right below the red QRIS frame border.
 */
export async function loadCleanQrisFromUrl(url: string, fileName: string): Promise<LoadedImageInfo> {
  const img = await loadImageElement(url);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = srcW;
  tempCanvas.height = srcH;
  const tempCtx = tempCanvas.getContext('2d', { willReadFrequently: true });
  if (!tempCtx) throw new Error('Canvas 2D tidak didukung oleh browser ini.');
  tempCtx.drawImage(img, 0, 0);

  const { data } = tempCtx.getImageData(0, 0, srcW, srcH);

  // Locate the exact bottom edge of the red QRIS corner frame (above the Total Pembayaran text)
  let lastRedY = Math.floor(srcH * 0.835);
  let foundRed = false;
  for (let y = Math.floor(srcH * 0.65); y < Math.floor(srcH * 0.92); y++) {
    let redCount = 0;
    for (let x = 0; x < srcW; x++) {
      const idx = (y * srcW + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      if (r > 180 && g < 110 && b < 110) {
        redCount++;
      }
    }
    if (redCount >= 12) {
      lastRedY = y;
      foundRed = true;
    }
  }

  const contentCutY = foundRed ? lastRedY + 4 : Math.floor(srcH * 0.835);
  const bottomPadding = Math.round(srcH * 0.032);
  const outH = Math.min(srcH, contentCutY + bottomPadding);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = srcW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Canvas 2D tidak didukung oleh browser ini.');

  outCtx.fillStyle = '#FFFFFF';
  outCtx.fillRect(0, 0, srcW, outH);
  outCtx.drawImage(tempCanvas, 0, 0, srcW, contentCutY, 0, 0, srcW, contentCutY);

  const dataUrl = outCanvas.toDataURL('image/png');
  return {
    dataUrl,
    width: srcW,
    height: outH,
    capacityBytes: calculateImageCapacityBytes(srcW, outH),
    fileName,
  };
}

function toBin8(n: number): string {
  return n.toString(2).padStart(8, '0');
}

export async function encodeImageLSB(
  sourceDataUrl: string,
  plaintext: string,
  password: string,
  moduleId: StegoModuleId,
  cipherMode: CipherMode
): Promise<ImageEncodeResult> {
  const img = await loadImageElement(sourceDataUrl);
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  const totalPixels = width * height;
  const capacityBytes = calculateImageCapacityBytes(width, height);

  const packet = await encryptPayloadToPacket(plaintext, password, moduleId, cipherMode);
  if (packet.length > capacityBytes) {
    throw new Error(
      `Teksnya kepanjangan (${packet.length.toLocaleString('id-ID')} byte), sedangkan fotonya cuma muat ${capacityBytes.toLocaleString('id-ID')} byte. Singkat dikit atau pakai foto yang lebih besar ya.`
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  if (!ctx) throw new Error('Konteks Canvas 2D tidak tersedia.');

  ctx.drawImage(img, 0, 0);
  const originalDataUrl = canvas.toDataURL('image/png');
  const imageData = ctx.getImageData(0, 0, width, height);
  const origData = new Uint8ClampedArray(imageData.data);
  const stegoData = imageData.data;

  // Build diff visualization imageData (dimmed grayscale + vibrant blue marker where LSB changed)
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = width;
  diffCanvas.height = height;
  const diffCtx = diffCanvas.getContext('2d');
  if (!diffCtx) throw new Error('Konteks Canvas Diff tidak tersedia.');
  const diffImageData = diffCtx.createImageData(width, height);
  const diffBuf = diffImageData.data;

  const totalBits = packet.length * 8;
  let bitIdx = 0;
  let modifiedChannels = 0;
  let modifiedPixels = 0;
  let squaredErrorSum = 0;
  const sampleBitTrace: PixelBitTrace[] = [];

  for (let p = 0; p < totalPixels; p++) {
    const base = p * 4;
    const origR = origData[base];
    const origG = origData[base + 1];
    const origB = origData[base + 2];

    // Background dimmed grayscale for diff map
    const lum = Math.round(0.299 * origR + 0.587 * origG + 0.114 * origB);
    const dimmed = Math.round(lum * 0.28 + 18);

    let pixelTouched = false;
    let pixelChanged = false;

    if (bitIdx < totalBits) {
      // Force full opacity on modified pixels so premultiplied alpha never alters RGB during PNG export
      stegoData[base + 3] = 255;

      const channelNames: Array<'R' | 'G' | 'B'> = ['R', 'G', 'B'];
      for (let c = 0; c < 3; c++) {
        if (bitIdx >= totalBits) break;
        const byteIdx = bitIdx >> 3;
        const bitPos = 7 - (bitIdx & 7);
        const bit = (packet[byteIdx] >> bitPos) & 1;

        const origVal = origData[base + c];
        const newVal = (origVal & 0xfe) | bit;
        stegoData[base + c] = newVal;

        const delta = newVal - origVal;
        if (delta !== 0) {
          modifiedChannels++;
          squaredErrorSum += delta * delta;
          pixelChanged = true;
        }
        pixelTouched = true;

        if (sampleBitTrace.length < 9) {
          sampleBitTrace.push({
            pixelIndex: p,
            channel: channelNames[c],
            originalVal: origVal,
            modifiedVal: newVal,
            originalBin: toBin8(origVal),
            modifiedBin: toBin8(newVal),
            embeddedBit: bit,
            changed: delta !== 0,
          });
        }
        bitIdx++;
      }
    }

    if (pixelChanged) {
      modifiedPixels++;
      // Highlight modified pixels in crisp cobalt blue
      diffBuf[base] = 37;
      diffBuf[base + 1] = 99;
      diffBuf[base + 2] = 235;
      diffBuf[base + 3] = 255;
    } else if (pixelTouched) {
      // Touched by payload region, LSB happened to already match bit
      diffBuf[base] = 14;
      diffBuf[base + 1] = 165;
      diffBuf[base + 2] = 233;
      diffBuf[base + 3] = 255;
    } else {
      diffBuf[base] = dimmed;
      diffBuf[base + 1] = dimmed;
      diffBuf[base + 2] = dimmed + 4;
      diffBuf[base + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  const stegoDataUrl = canvas.toDataURL('image/png');

  diffCtx.putImageData(diffImageData, 0, 0);
  const diffDataUrl = diffCanvas.toDataURL('image/png');

  const totalChannels = totalPixels * 3;
  const mse = totalChannels > 0 ? squaredErrorSum / totalChannels : 0;
  const psnr = mse === 0 ? 99.99 : 10 * Math.log10((255 * 255) / mse);

  return {
    stegoDataUrl,
    originalDataUrl,
    diffDataUrl,
    width,
    height,
    totalPixels,
    capacityBytes,
    payloadBytes: packet.length,
    payloadBits: totalBits,
    usagePercent: capacityBytes > 0 ? (packet.length / capacityBytes) * 100 : 0,
    modifiedChannels,
    modifiedPixels,
    mse,
    psnr,
    sampleBitTrace,
  };
}

function readBytesFromImageData(data: Uint8ClampedArray, startByte: number, byteCount: number): Uint8Array {
  const out = new Uint8Array(byteCount);
  const totalPixels = data.length / 4;
  const totalAvailableBits = totalPixels * 3;
  const startBit = startByte * 8;
  const endBit = startBit + byteCount * 8;

  if (endBit > totalAvailableBits) {
    throw new Error('Ukuran gambar tidak mencukupi untuk membaca seluruh paket steganografi.');
  }

  for (let b = 0; b < byteCount; b++) {
    let val = 0;
    for (let bit = 0; bit < 8; bit++) {
      const globalBit = startBit + b * 8 + bit;
      const pixelIdx = Math.floor(globalBit / 3);
      const channelIdx = globalBit % 3;
      const lsb = data[pixelIdx * 4 + channelIdx] & 1;
      val = (val << 1) | lsb;
    }
    out[b] = val;
  }
  return out;
}

export async function inspectImageHeader(sourceDataUrl: string): Promise<{
  hasStego: boolean;
  magicLabel?: 'DUALQR' | 'STEG';
  moduleId?: StegoModuleId;
  cipherMode?: CipherMode;
  packetBytes?: number;
}> {
  const img = await loadImageElement(sourceDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  if (!ctx) return { hasStego: false };
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);

  try {
    const headerBytes = readBytesFromImageData(data, 0, PACKET_HEADER_BYTES);
    const header = parsePacketHeader(headerBytes);
    if (!header) return { hasStego: false };
    const capacity = calculateImageCapacityBytes(canvas.width, canvas.height);
    if (header.headerLength + header.bodyLength > capacity) return { hasStego: false };
    return {
      hasStego: true,
      magicLabel: header.magicLabel,
      moduleId: header.moduleId,
      cipherMode: header.cipherMode,
      packetBytes: header.headerLength + header.bodyLength,
    };
  } catch {
    return { hasStego: false };
  }
}

export async function decodeImageLSB(
  sourceDataUrl: string,
  password: string
): Promise<DecryptedPacketResult> {
  const img = await loadImageElement(sourceDataUrl);
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  const capacityBytes = calculateImageCapacityBytes(width, height);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  if (!ctx) throw new Error('Konteks Canvas 2D tidak tersedia.');

  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);

  const headerBytes = readBytesFromImageData(data, 0, PACKET_HEADER_BYTES);
  const header = parsePacketHeader(headerBytes);
  if (!header) {
    throw new Error(
      'Tidak ditemukan magic header DUALQR pada piksel LSB gambar ini.'
    );
  }

  if (header.headerLength + header.bodyLength > capacityBytes || header.bodyLength === 0) {
    throw new Error('Header steganografi rusak atau gambar telah terpotong/dikompresi.');
  }

  const bodyBytes = readBytesFromImageData(data, header.headerLength, header.bodyLength);
  return decryptPacketBody(header, bodyBytes, password);
}
