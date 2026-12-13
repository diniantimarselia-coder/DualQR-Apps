import QRCode from 'qrcode';

export type QrDotStyle = 'square' | 'rounded' | 'dots';
export type QrFrameStyle = 'none' | 'card' | 'banner' | 'poster';

export const GPN_LOGO_URL = '/assets/aistudio/npv60sdohfmukj1fuxgd_b97105b4.jpg';

export interface QrDesignOptions {
  dotStyle: QrDotStyle;
  fgColor: string;
  bgColor: string;
  frameStyle: QrFrameStyle;
  frameLabel: string;
  logoDataUrl: string | null;
  size: number;
}

export const QR_COLOR_PRESETS = [
  { label: 'Hitam', hex: '#0F172A' },
  { label: 'Biru', hex: '#1D4ED8' },
  { label: 'Hijau', hex: '#047857' },
  { label: 'Marun', hex: '#9F1239' },
  { label: 'Ungu', hex: '#5B21B6' },
  { label: 'Kopi', hex: '#78350F' },
] as const;

export const QR_BG_PRESETS = [
  { label: 'Putih', hex: '#FFFFFF' },
  { label: 'Krem', hex: '#FFFBEB' },
  { label: 'Biru Lembut', hex: '#EFF6FF' },
] as const;

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function isFinderZone(row: number, col: number, count: number): boolean {
  const topLeft = row < 7 && col < 7;
  const topRight = row < 7 && col >= count - 7;
  const bottomLeft = row >= count - 7 && col < 7;
  return topLeft || topRight || bottomLeft;
}

function drawFinderEye(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  cell: number,
  dotStyle: QrDotStyle,
  fgColor: string,
  bgColor: string
) {
  const outerSize = cell * 7;
  const midSize = cell * 5;
  const innerSize = cell * 3;

  const outerRadius = dotStyle === 'dots' ? cell * 1.45 : dotStyle === 'rounded' ? cell * 0.95 : 0;
  const midRadius = dotStyle === 'dots' ? cell * 0.95 : dotStyle === 'rounded' ? cell * 0.6 : 0;
  const innerRadius = dotStyle === 'dots' ? cell * 0.8 : dotStyle === 'rounded' ? cell * 0.45 : 0;

  ctx.fillStyle = fgColor;
  drawRoundedRectPath(ctx, originX, originY, outerSize, outerSize, outerRadius);
  ctx.fill();

  ctx.fillStyle = bgColor;
  drawRoundedRectPath(ctx, originX + cell, originY + cell, midSize, midSize, midRadius);
  ctx.fill();

  ctx.fillStyle = fgColor;
  drawRoundedRectPath(
    ctx,
    originX + cell * 2,
    originY + cell * 2,
    innerSize,
    innerSize,
    innerRadius
  );
  ctx.fill();
}

function loadImgElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar logo QR.'));
    img.src = src;
  });
}

const trimmedLogoCache = new Map<string, HTMLCanvasElement>();

async function loadTrimmedLogoCanvas(src: string, knockOutWhite: boolean): Promise<HTMLCanvasElement> {
  const cacheKey = `${src}::${knockOutWhite ? 'k' : 'raw'}`;
  const cached = trimmedLogoCache.get(cacheKey);
  if (cached) return cached;

  const img = await loadImgElement(src);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = img.naturalWidth;
  srcCanvas.height = img.naturalHeight;
  const sCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return srcCanvas;
  sCtx.drawImage(img, 0, 0);

  const imgData = sCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
  const data = imgData.data;
  let minX = srcCanvas.width;
  let minY = srcCanvas.height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < srcCanvas.height; y++) {
    for (let x = 0; x < srcCanvas.width; x++) {
      const idx = (y * srcCanvas.width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      const isNearWhite = r > 240 && g > 240 && b > 240;

      if (knockOutWhite && isNearWhite) {
        data[idx + 3] = 0;
      }

      if (a > 24 && !isNearWhite) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (knockOutWhite) {
    sCtx.putImageData(imgData, 0, 0);
  }

  if (!found) {
    trimmedLogoCache.set(cacheKey, srcCanvas);
    return srcCanvas;
  }

  const pad = 4;
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(srcCanvas.width - cropX, maxX - minX + 1 + pad * 2);
  const cropH = Math.min(srcCanvas.height - cropY, maxY - minY + 1 + pad * 2);

  const out = document.createElement('canvas');
  out.width = cropW;
  out.height = cropH;
  const oCtx = out.getContext('2d');
  if (oCtx) {
    oCtx.drawImage(srcCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  }

  trimmedLogoCache.set(cacheKey, out);
  return out;
}

export function getStyledQrDimensions(size: number, frameStyle: QrFrameStyle): {
  width: number;
  height: number;
} {
  if (frameStyle === 'none') {
    return { width: size, height: size };
  }
  if (frameStyle === 'poster') {
    return {
      width: size,
      height: Math.round(size * 1.28),
    };
  }
  return {
    width: size,
    height: Math.round(size * 1.19),
  };
}

export async function renderStyledQrToDataUrl(
  content: string,
  options: QrDesignOptions
): Promise<string> {
  const { dotStyle, fgColor, bgColor, frameStyle, frameLabel, logoDataUrl, size } = options;

  const qr = QRCode.create(content, { errorCorrectionLevel: 'H' });
  const moduleCount = qr.modules.size;
  const moduleData = qr.modules.data;

  const { width, height } = getStyledQrDimensions(size, frameStyle);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung rendering Canvas 2D.');

  // Solid opaque background so LSB steganography has clean pixels starting at (0, 0)
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);

  const cardInset = Math.round(size * 0.045);

  if (frameStyle === 'card' || frameStyle === 'banner') {
    const cardX = cardInset;
    const cardY = cardInset;
    const cardW = width - cardInset * 2;
    const cardH = height - cardInset * 2;
    const cardR = Math.round(size * 0.055);

    ctx.save();
    ctx.strokeStyle = fgColor;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = Math.max(2, Math.round(size * 0.005));
    drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, cardR);
    ctx.stroke();
    ctx.restore();
  }

  let qrAreaSize: number;
  let qrOffsetX: number;
  let qrOffsetY: number;

  if (frameStyle === 'poster') {
    const posterPadX = Math.round(size * 0.065);
    const accentRed = '#E11D48';

    // Subtle crisp outer border
    ctx.save();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = Math.max(2, Math.round(size * 0.004));
    drawRoundedRectPath(ctx, cardInset * 0.5, cardInset * 0.5, width - cardInset, height - cardInset, Math.round(size * 0.045));
    ctx.stroke();
    ctx.restore();

    // Left geometric red wing accent (kept cleanly outside the QR quiet zone)
    ctx.save();
    ctx.fillStyle = accentRed;
    const wingTop = Math.round(size * 0.18);
    const wingW = Math.round(size * 0.045);
    const wingBeak = Math.round(size * 0.09);
    const wingBottom = Math.round(height * 0.6);
    ctx.beginPath();
    ctx.moveTo(posterPadX * 0.6, wingTop);
    ctx.lineTo(posterPadX * 0.6 + wingBeak, wingTop + wingBeak);
    ctx.lineTo(posterPadX * 0.6 + wingW, wingTop + wingBeak);
    ctx.lineTo(posterPadX * 0.6 + wingW, wingBottom);
    ctx.lineTo(posterPadX * 0.6, wingBottom + wingW * 1.1);
    ctx.closePath();
    ctx.fill();

    // Bottom-right geometric red corner accent
    const brRight = width - posterPadX * 0.65;
    const brBottom = height - Math.round(size * 0.055);
    const brSize = Math.round(size * 0.22);
    const brThick = Math.round(size * 0.068);
    ctx.beginPath();
    ctx.moveTo(brRight, brBottom - brSize);
    ctx.lineTo(brRight, brBottom);
    ctx.lineTo(brRight - brSize, brBottom);
    ctx.lineTo(brRight - brSize + brThick, brBottom - brThick);
    ctx.lineTo(brRight - brThick, brBottom - brThick);
    ctx.lineTo(brRight - brThick, brBottom - brSize + brThick);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Top-left header: DualQR / QR Standar mark
    const headerTop = Math.round(size * 0.068);
    const leftX = Math.round(size * 0.088);

    ctx.save();
    // Small geometric bracket icon
    ctx.fillStyle = fgColor;
    ctx.font = `800 ${Math.round(size * 0.064)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('DualQR', leftX, headerTop);

    ctx.fillStyle = '#475569';
    ctx.font = `600 ${Math.round(size * 0.025)}px "DM Sans", system-ui, sans-serif`;
    ctx.fillText('QR Code Standar · Terverifikasi', leftX, headerTop + Math.round(size * 0.072));
    ctx.restore();

    // Top-right header: Attached GPN Logo (trimmed)
    try {
      const gpnCanvas = await loadTrimmedLogoCanvas(GPN_LOGO_URL, true);
      const maxH = Math.round(size * 0.115);
      const maxW = Math.round(size * 0.18);
      const scale = Math.min(maxW / gpnCanvas.width, maxH / gpnCanvas.height);
      const drawW = gpnCanvas.width * scale;
      const drawH = gpnCanvas.height * scale;
      const drawX = width - Math.round(size * 0.088) - drawW;
      const drawY = headerTop - Math.round(size * 0.006);
      ctx.drawImage(gpnCanvas, drawX, drawY, drawW, drawH);
    } catch {
      // Ignore if GPN image fails to load
    }

    // Merchant / Title text centered above the QR
    const titleText = (frameLabel.trim() || 'SCAN QR').slice(0, 28);
    ctx.save();
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 ${Math.round(size * 0.052)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(titleText, width / 2, Math.round(size * 0.255));
    ctx.restore();

    // QR placement below title with clean breathing room away from red accents
    qrAreaSize = Math.round(size * 0.72);
    qrOffsetX = Math.round((width - qrAreaSize) / 2);
    qrOffsetY = Math.round(size * 0.335);
  } else {
    const outerPad = Math.round(size * 0.085);
    qrAreaSize = width - outerPad * 2;
    qrOffsetX = outerPad;
    qrOffsetY = frameStyle === 'none' ? outerPad : Math.round(size * 0.09);
  }

  const cell = qrAreaSize / moduleCount;

  // Draw the three 7x7 finder eyes
  drawFinderEye(ctx, qrOffsetX, qrOffsetY, cell, dotStyle, fgColor, bgColor);
  drawFinderEye(
    ctx,
    qrOffsetX + (moduleCount - 7) * cell,
    qrOffsetY,
    cell,
    dotStyle,
    fgColor,
    bgColor
  );
  drawFinderEye(
    ctx,
    qrOffsetX,
    qrOffsetY + (moduleCount - 7) * cell,
    cell,
    dotStyle,
    fgColor,
    bgColor
  );

  // Optional center logo clearance bounds (safely within Error Correction Level H = 30%)
  const hasLogo = Boolean(logoDataUrl);
  const logoBadgeFrac = 0.2;
  const badgeSize = qrAreaSize * logoBadgeFrac;
  const badgeX = qrOffsetX + (qrAreaSize - badgeSize) / 2;
  const badgeY = qrOffsetY + (qrAreaSize - badgeSize) / 2;

  // Draw data modules
  ctx.fillStyle = fgColor;
  for (let row = 0; row < moduleCount; row++) {
    for (let col = 0; col < moduleCount; col++) {
      if (isFinderZone(row, col, moduleCount)) continue;
      if (!moduleData[row * moduleCount + col]) continue;

      const x = qrOffsetX + col * cell;
      const y = qrOffsetY + row * cell;

      if (hasLogo) {
        const cx = x + cell / 2;
        const cy = y + cell / 2;
        if (
          cx >= badgeX - cell * 0.22 &&
          cx <= badgeX + badgeSize + cell * 0.22 &&
          cy >= badgeY - cell * 0.22 &&
          cy <= badgeY + badgeSize + cell * 0.22
        ) {
          continue;
        }
      }

      if (dotStyle === 'square') {
        ctx.fillRect(x - 0.2, y - 0.2, cell + 0.4, cell + 0.4);
      } else if (dotStyle === 'rounded') {
        const inset = cell * 0.06;
        drawRoundedRectPath(
          ctx,
          x + inset,
          y + inset,
          cell - inset * 2,
          cell - inset * 2,
          cell * 0.34
        );
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x + cell / 2, y + cell / 2, cell * 0.43, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Draw center logo badge + logo image (trimmed automatically if GPN logo)
  if (logoDataUrl) {
    try {
      const isGpnLogo = logoDataUrl === GPN_LOGO_URL;
      const badgeRadius = Math.round(badgeSize * 0.22);

      ctx.save();
      ctx.fillStyle = bgColor;
      drawRoundedRectPath(ctx, badgeX, badgeY, badgeSize, badgeSize, badgeRadius);
      ctx.fill();

      ctx.strokeStyle = fgColor;
      ctx.globalAlpha = 0.16;
      ctx.lineWidth = Math.max(1.5, size * 0.003);
      drawRoundedRectPath(ctx, badgeX, badgeY, badgeSize, badgeSize, badgeRadius);
      ctx.stroke();
      ctx.restore();

      const logoPad = badgeSize * 0.13;
      const maxLogoW = badgeSize - logoPad * 2;
      const maxLogoH = badgeSize - logoPad * 2;

      if (isGpnLogo) {
        const trimmed = await loadTrimmedLogoCanvas(logoDataUrl, true);
        const scale = Math.min(maxLogoW / trimmed.width, maxLogoH / trimmed.height);
        const drawW = trimmed.width * scale;
        const drawH = trimmed.height * scale;
        const drawX = badgeX + (badgeSize - drawW) / 2;
        const drawY = badgeY + (badgeSize - drawH) / 2;
        ctx.drawImage(trimmed, drawX, drawY, drawW, drawH);
      } else {
        const logoImg = await loadImgElement(logoDataUrl);
        const scale = Math.min(maxLogoW / logoImg.naturalWidth, maxLogoH / logoImg.naturalHeight);
        const drawW = logoImg.naturalWidth * scale;
        const drawH = logoImg.naturalHeight * scale;
        const drawX = badgeX + (badgeSize - drawW) / 2;
        const drawY = badgeY + (badgeSize - drawH) / 2;

        ctx.save();
        drawRoundedRectPath(
          ctx,
          badgeX + logoPad * 0.6,
          badgeY + logoPad * 0.6,
          badgeSize - logoPad * 1.2,
          badgeSize - logoPad * 1.2,
          Math.round(badgeRadius * 0.72)
        );
        ctx.clip();
        ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
        ctx.restore();
      }
    } catch {
      // Skip logo if unreadable
    }
  }

  // Draw bottom frame caption for Card / Banner styles
  if (frameStyle === 'card' || frameStyle === 'banner') {
    const labelText = (frameLabel.trim() || 'SCAN ME').slice(0, 28);
    const footerTop = qrOffsetY + qrAreaSize + Math.round(size * 0.032);
    const footerH = height - footerTop - cardInset - Math.round(size * 0.028);

    if (frameStyle === 'banner') {
      const pillW = Math.min(qrAreaSize, Math.round(size * 0.72));
      const pillX = (width - pillW) / 2;
      const pillH = Math.max(Math.round(size * 0.095), footerH);
      const pillY = footerTop + (footerH - pillH) / 2;

      ctx.fillStyle = fgColor;
      drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, Math.round(pillH * 0.32));
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${Math.round(size * 0.044)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, width / 2, pillY + pillH / 2 + 1);
    } else {
      ctx.fillStyle = fgColor;
      ctx.font = `700 ${Math.round(size * 0.046)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, width / 2, footerTop + footerH / 2);
    }
  }

  return canvas.toDataURL('image/png');
}
