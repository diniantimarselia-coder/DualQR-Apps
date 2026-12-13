import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Binary,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  MessageCircle,
  MoveHorizontal,
  Palette,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Upload,
  VideoOff,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import {
  CipherMode,
  MODULE_NAMES,
  SYSTEM_MASTER_KEY,
  estimateEncryptedByteLength,
  sha256Hex,
} from '../lib/crypto';
import {
  ImageEncodeResult,
  LoadedImageInfo,
  calculateImageCapacityBytes,
  decodeImageLSB,
  encodeImageLSB,
  inspectImageHeader,
  loadImageFromFile,
} from '../lib/imageStego';
import {
  GPN_LOGO_URL,
  QR_BG_PRESETS,
  QR_COLOR_PRESETS,
  QrDesignOptions,
  QrDotStyle,
  QrFrameStyle,
  getStyledQrDimensions,
  renderStyledQrToDataUrl,
} from '../lib/qrRenderer';
import { DetectedQrInfo, detectQrFromDataUrl } from '../lib/qrisParser';
import { CapacityMeter } from './CapacityMeter';
import { CipherPasswordFields } from './CipherPasswordFields';

interface DualQrPayload {
  type: 'dualqr';
  publicText: string;
  secretMessage: string;
  qrRawHash?: string;
  accessMode?: 'public-auto' | 'password';
  createdAt: string;
}

type QrContentType = 'url' | 'whatsapp' | 'wifi' | 'text';
type AccessMode = 'public-auto' | 'password';

type SourceMode = 'qris-image' | 'generate-qr';
type InspectMode = 'qr' | 'compare' | 'diff' | 'bits';

type VerificationVerdict =
  | 'VERIFIED_DUALQR'
  | 'VERIFIED_INFO_QR'
  | 'VALID_STANDARD_QRIS'
  | 'UNREADABLE_QR'
  | 'INVALID_OR_FAKE_QRIS'
  | 'CORRUPTED_OR_INVALID_KEY'
  | 'TAMPERED_QR'
  | 'MERCHANT_MISMATCH';

type StageState = 'pass' | 'fail' | 'skipped' | 'info';

interface VerificationReport {
  verdict: VerificationVerdict;
  emvLayer: {
    status: StageState;
    label: string;
    detail: string;
  };
  stage1: {
    status: StageState;
    magicLabel?: 'DUALQR' | 'STEG';
    packetBytes?: number;
    detail: string;
  };
  stage2: {
    status: StageState;
    cipherLabel?: string;
    detail: string;
    usedCustomKey?: boolean;
  };
  stage3: {
    status: StageState;
    visualHash?: string;
    sealedHash?: string;
    visualLabel?: string;
    detail: string;
  };
  stage4: {
    status: 'pass' | 'info' | 'fail';
    headline: string;
    detail: string;
  };
}

interface SealedQrRecord {
  id: string;
  label: string;
  info: LoadedImageInfo;
  accessMode: AccessMode;
  createdAt: string;
}

function formatTimestampId(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

function escapeWifiField(val: string): string {
  return val.replace(/([\\;,:"])/g, '\\$1');
}

function normalizeWaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

function normalizeStoreText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(qris|toko|warung|kedai|store|shop|official|pt|cv|tbk|ud)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function doesMerchantNameMatch(expectedInput: string, actualMerchant?: string): boolean {
  const expectedNorm = normalizeStoreText(expectedInput);
  if (!expectedNorm) return true;
  if (!actualMerchant) return false;
  const actualNorm = normalizeStoreText(actualMerchant);
  if (!actualNorm) return false;
  if (actualNorm.includes(expectedNorm) || expectedNorm.includes(actualNorm)) return true;

  const expectedWords = expectedNorm.split(' ').filter((w) => w.length >= 2);
  const actualWords = actualNorm.split(' ').filter((w) => w.length >= 2);
  if (expectedWords.length === 0 || actualWords.length === 0) {
    return actualNorm.includes(expectedNorm);
  }
  const matchedWords = expectedWords.filter((ew) =>
    actualWords.some((aw) => aw.includes(ew) || ew.includes(aw))
  );
  return matchedWords.length >= Math.ceil(expectedWords.length * 0.6);
}

interface DualQrModuleProps {
  activeTab: 'encode' | 'decode';
  onTabChange: (tab: 'encode' | 'decode') => void;
  demoTrigger: number;
}

export function DualQrModule({ activeTab, onTabChange, demoTrigger }: DualQrModuleProps) {
  // Source mode: existing QRIS/QR image (default) vs generate fresh QR
  const [sourceMode, setSourceMode] = useState<SourceMode>('qris-image');

  // Existing QRIS/QR image state
  const [uploadedQrImg, setUploadedQrImg] = useState<LoadedImageInfo | null>(null);
  const [qrImageLabel, setQrImageLabel] = useState<string>('');
  const [detectedUploadQr, setDetectedUploadQr] = useState<DetectedQrInfo | null>(null);
  const [uploadAlreadyHasStego, setUploadAlreadyHasStego] = useState<boolean>(false);
  const [uploadDragOver, setUploadDragOver] = useState<boolean>(false);

  // Generate QR state (benchmarked real-world QR generator types)
  const [qrContentType, setQrContentType] = useState<QrContentType>('url');
  const [urlInput, setUrlInput] = useState('');
  const [waPhone, setWaPhone] = useState('');
  const [waMessage, setWaMessage] = useState('');
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [wifiSecurity, setWifiSecurity] = useState<'WPA' | 'nopass'>('WPA');
  const [plainTextInput, setPlainTextInput] = useState('');
  const [liveQrPreviewUrl, setLiveQrPreviewUrl] = useState<string | null>(null);
  const [qrSize, setQrSize] = useState<512 | 768>(512);
  const [qrDotStyle, setQrDotStyle] = useState<QrDotStyle>('rounded');
  const [qrColor, setQrColor] = useState<string>('#0F172A');
  const [qrBgColor, setQrBgColor] = useState<string>('#FFFFFF');
  const [qrFrameStyle, setQrFrameStyle] = useState<QrFrameStyle>('poster');
  const [qrFrameLabel, setQrFrameLabel] = useState<string>('SCAN QR');
  const [qrLogoDataUrl, setQrLogoDataUrl] = useState<string | null>(null);
  const [qrLogoFileName, setQrLogoFileName] = useState<string | null>(null);

  // Shared Encode state
  const [secretMessage, setSecretMessage] = useState('');
  const [cipherMode, setCipherMode] = useState<CipherMode>('aes-gcm');
  const [encodeBusy, setEncodeBusy] = useState(false);
  const [encodeError, setEncodeError] = useState<string | null>(null);
  const [encodeResult, setEncodeResult] = useState<ImageEncodeResult | null>(null);
  const [inspectMode, setInspectMode] = useState<InspectMode>('qr');
  const [sliderPos, setSliderPos] = useState(50);

  // Shared live integration between Buat DualQR -> Cek QR
  const [sealedRegistry, setSealedRegistry] = useState<SealedQrRecord[]>([]);

  // Decode state (Mode Pembeli — Cek Otomatis)
  const [decodeInputMethod, setDecodeInputMethod] = useState<'upload' | 'camera'>('upload');
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraStarting, setCameraStarting] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [decodeImg, setDecodeImg] = useState<LoadedImageInfo | null>(null);
  const [decodeDetectedQr, setDecodeDetectedQr] = useState<DetectedQrInfo | null>(null);
  const [expectedStoreName, setExpectedStoreName] = useState<string>('');
  const [decodeInspecting, setDecodeInspecting] = useState<boolean>(false);
  const [verificationReport, setVerificationReport] = useState<VerificationReport | null>(null);
  const [showCustomKeyPanel, setShowCustomKeyPanel] = useState<boolean>(false);
  const [decodePassword, setDecodePassword] = useState('');
  const [decodeBusy, setDecodeBusy] = useState(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [decodedSecret, setDecodedSecret] = useState<{
    parsed: DualQrPayload | null;
    rawText: string;
    originModule: string;
    cipherLabel: string;
    fingerprint: string;
    packetBytes: number;
    qrBindingStatus: 'matched' | 'mismatch' | 'unverified';
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const uploadQrInputRef = useRef<HTMLInputElement>(null);
  const qrLogoInputRef = useRef<HTMLInputElement>(null);
  const decodeInputRef = useRef<HTMLInputElement>(null);
  const cameraVideoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraIntervalRef = useRef<number | null>(null);
  const cameraBusyRef = useRef<boolean>(false);

  const computedGeneratedQrContent = useMemo(() => {
    if (qrContentType === 'url') {
      const raw = urlInput.trim();
      if (!raw) return '';
      if (/^https?:\/\//i.test(raw)) return raw;
      return `https://${raw}`;
    }
    if (qrContentType === 'whatsapp') {
      const phone = normalizeWaPhone(waPhone);
      if (!phone) return '';
      const msg = waMessage.trim();
      return msg
        ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/${phone}`;
    }
    if (qrContentType === 'wifi') {
      const ssid = wifiSsid.trim();
      if (!ssid) return '';
      const sec = wifiSecurity === 'nopass' ? 'nopass' : 'WPA';
      const pwdPart = wifiSecurity === 'nopass' ? '' : `P:${escapeWifiField(wifiPassword)};`;
      return `WIFI:T:${sec};S:${escapeWifiField(ssid)};${pwdPart};`;
    }
    return plainTextInput.trim();
  }, [qrContentType, urlInput, waPhone, waMessage, wifiSsid, wifiPassword, wifiSecurity, plainTextInput]);

  const qrDesignOptions: QrDesignOptions = useMemo(
    () => ({
      dotStyle: qrDotStyle,
      fgColor: qrColor,
      bgColor: qrBgColor,
      frameStyle: qrFrameStyle,
      frameLabel: qrFrameLabel,
      logoDataUrl: qrLogoDataUrl,
      size: qrSize,
    }),
    [qrDotStyle, qrColor, qrBgColor, qrFrameStyle, qrFrameLabel, qrLogoDataUrl, qrSize]
  );

  // Live styled QR preview while typing or customizing in Generate QR Baru mode
  useEffect(() => {
    if (sourceMode !== 'generate-qr') {
      setLiveQrPreviewUrl(null);
      return;
    }
    if (!computedGeneratedQrContent) {
      setLiveQrPreviewUrl(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const dataUrl = await renderStyledQrToDataUrl(computedGeneratedQrContent, {
          ...qrDesignOptions,
          size: 440,
        });
        if (active) setLiveQrPreviewUrl(dataUrl);
      } catch {
        if (active) setLiveQrPreviewUrl(null);
      }
    }, 90);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [sourceMode, computedGeneratedQrContent, qrDesignOptions]);

  const activePublicContext =
    sourceMode === 'qris-image' ? qrImageLabel.trim() : computedGeneratedQrContent;

  const serializedPayload = useMemo(() => {
    const payload: DualQrPayload = {
      type: 'dualqr',
      publicText: activePublicContext || 'QR Code',
      secretMessage: secretMessage.trim(),
      createdAt: new Date().toISOString(),
    };
    return JSON.stringify(payload);
  }, [activePublicContext, secretMessage]);

  const capacityBytes = useMemo(() => {
    if (sourceMode === 'qris-image') {
      return uploadedQrImg?.capacityBytes ?? 0;
    }
    const dims = getStyledQrDimensions(qrSize, qrFrameStyle);
    return calculateImageCapacityBytes(dims.width, dims.height);
  }, [sourceMode, uploadedQrImg, qrSize, qrFrameStyle]);

  const estimatedBytes = useMemo(
    () => estimateEncryptedByteLength(serializedPayload, cipherMode),
    [serializedPayload, cipherMode]
  );

  const uploadQrisStatus: 'empty' | 'valid-qris' | 'fake-or-non-qris' | 'unreadable' = !uploadedQrImg
    ? 'empty'
    : !detectedUploadQr
      ? 'unreadable'
      : detectedUploadQr.emvValidation.isValidStandardQris
        ? 'valid-qris'
        : 'fake-or-non-qris';

  const embedIntoExistingImage = async (
    imgInfo: LoadedImageInfo,
    secret: string,
    cipher: CipherMode,
    detectedQr: DetectedQrInfo | null
  ) => {
    if (!detectedQr) {
      setEncodeError(
        'Kotak QRIS di gambar ini belum terbaca. Coba pakai gambar QRIS yang lebih jelas ya.'
      );
      return;
    }
    if (!detectedQr.emvValidation.isValidStandardQris) {
      const reason = detectedQr.emvValidation.isPhishingOrUrl
        ? 'isinya link website, bukan QRIS pembayaran'
        : detectedQr.emvValidation.issues[0] || 'format QRIS-nya nggak valid';
      setEncodeError(`Gambar ini nggak bisa disegel karena bukan QRIS resmi (${reason}).`);
      return;
    }
    if (!secret.trim()) {
      setEncodeError('Tulis dulu info toko yang mau disimpan di dalam segel ya.');
      return;
    }

    setEncodeBusy(true);
    setEncodeError(null);
    try {
      const effectiveMode: AccessMode = 'public-auto';
      const lockedMerchantName = detectedQr.merchantName?.trim() || 'Merchant QRIS';
      const qrRawHash = await sha256Hex(detectedQr.rawText.trim());
      const createdAt = new Date().toISOString();
      const payloadStr = JSON.stringify({
        type: 'dualqr',
        publicText: lockedMerchantName,
        secretMessage: secret.trim(),
        accessMode: effectiveMode,
        qrRawHash,
        createdAt,
      } satisfies DualQrPayload);

      const res = await encodeImageLSB(imgInfo.dataUrl, payloadStr, SYSTEM_MASTER_KEY, 2, cipher);
      setEncodeResult(res);
      setInspectMode('qr');

      // Integrasi langsung: simpan ke daftar sesi & langsung sinkronkan hasil verifikasi ke tab Cek QR
      const sealedFileName = `dualqr_${imgInfo.fileName.replace(/\.[^.]+$/, '')}.png`;
      const sealedInfo: LoadedImageInfo = {
        dataUrl: res.stegoDataUrl,
        width: res.width,
        height: res.height,
        capacityBytes: res.capacityBytes,
        fileName: sealedFileName,
      };
      const record: SealedQrRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label: lockedMerchantName,
        info: sealedInfo,
        accessMode: effectiveMode,
        createdAt,
      };
      setSealedRegistry((prev) => [record, ...prev].slice(0, 5));
      void runFourStageVerification(sealedInfo);
    } catch (err) {
      setEncodeError(err instanceof Error ? err.message : 'Gagal menyegel gambar QR. Coba lagi ya.');
    } finally {
      setEncodeBusy(false);
    }
  };

  const generateFreshDualQr = async (
    pub: string,
    sec: string,
    design: QrDesignOptions,
    cipher: CipherMode
  ) => {
    if (!pub.trim()) {
      setEncodeError('Isi link atau teks tujuan QR dulu ya.');
      return;
    }
    if (!sec.trim()) {
      setEncodeError('Isi dulu info yang mau disimpan di dalam segel ya.');
      return;
    }

    setEncodeBusy(true);
    setEncodeError(null);
    try {
      const cleanPub = pub.trim();
      const effectiveMode: AccessMode = 'public-auto';
      const [baseQrDataUrl, qrRawHash] = await Promise.all([
        renderStyledQrToDataUrl(cleanPub, design),
        sha256Hex(cleanPub),
      ]);
      const createdAt = new Date().toISOString();
      const payloadStr = JSON.stringify({
        type: 'dualqr',
        publicText: cleanPub,
        secretMessage: sec.trim(),
        accessMode: effectiveMode,
        qrRawHash,
        createdAt,
      } satisfies DualQrPayload);

      const res = await encodeImageLSB(baseQrDataUrl, payloadStr, SYSTEM_MASTER_KEY, 2, cipher);
      setEncodeResult(res);
      setInspectMode('qr');

      // Integrasi langsung: simpan ke daftar sesi & langsung sinkronkan hasil verifikasi ke tab Cek QR
      const sealedFileName = `dualqr_${qrContentType}.png`;
      const sealedInfo: LoadedImageInfo = {
        dataUrl: res.stegoDataUrl,
        width: res.width,
        height: res.height,
        capacityBytes: res.capacityBytes,
        fileName: sealedFileName,
      };
      const record: SealedQrRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label: design.frameLabel.trim() || cleanPub,
        info: sealedInfo,
        accessMode: effectiveMode,
        createdAt,
      };
      setSealedRegistry((prev) => [record, ...prev].slice(0, 5));
      void runFourStageVerification(sealedInfo);
    } catch (err) {
      setEncodeError(err instanceof Error ? err.message : 'Gagal membuat gambar DualQR.');
    } finally {
      setEncodeBusy(false);
    }
  };

  // Reset workspace cleanly when user clicks "Mulai Baru"
  useEffect(() => {
    if (demoTrigger === 0) return;
    setSourceMode('qris-image');
    setUploadedQrImg(null);
    setDetectedUploadQr(null);
    setUploadAlreadyHasStego(false);
    setQrImageLabel('');
    setUrlInput('');
    setWaPhone('');
    setWaMessage('');
    setWifiSsid('');
    setWifiPassword('');
    setPlainTextInput('');
    setSecretMessage('');
    setCipherMode('aes-gcm');
    setEncodeError(null);
    setEncodeResult(null);
    setSealedRegistry([]);
    setDecodeImg(null);
    setDecodeDetectedQr(null);
    setExpectedStoreName('');
    setVerificationReport(null);
    setShowCustomKeyPanel(false);
    setDecodePassword('');
    setDecodeError(null);
    setDecodedSecret(null);
  }, [demoTrigger]);

  const loadCustomQrFileObject = async (file: File) => {
    setEncodeError(null);
    try {
      const info = await loadImageFromFile(file);
      const [detected, stegoCheck] = await Promise.all([
        detectQrFromDataUrl(info.dataUrl),
        inspectImageHeader(info.dataUrl),
      ]);

      setUploadedQrImg(info);
      setDetectedUploadQr(detected);
      setUploadAlreadyHasStego(stegoCheck.hasStego);

      const lockedName =
        detected?.emvValidation.isValidStandardQris && detected.merchantName
          ? detected.merchantName
          : '';
      const nextTemplate =
        detected?.emvValidation.isValidStandardQris
          ? detected.suggestedSecretTemplate
          : '';

      setQrImageLabel(lockedName);
      setSecretMessage(nextTemplate);
      setEncodeResult(null);
    } catch (err) {
      setEncodeError(err instanceof Error ? err.message : 'Fotonya nggak bisa dibuka. Coba pilih file PNG atau JPG lain ya.');
    }
  };

  const handleUploadCustomQr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await loadCustomQrFileObject(file);
    e.target.value = '';
  };

  const handleDropCustomQr = async (e: React.DragEvent) => {
    e.preventDefault();
    setUploadDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await loadCustomQrFileObject(file);
    }
  };

  const handleSwitchSourceMode = async (next: SourceMode) => {
    setSourceMode(next);
    setEncodeError(null);
    setEncodeResult(null);
    if (next === 'generate-qr') {
      setUrlInput('');
      setWaPhone('');
      setWaMessage('');
      setWifiSsid('');
      setWifiPassword('');
      setPlainTextInput('');
      setSecretMessage('');
    }
  };

  const handleUploadQrLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setQrLogoDataUrl(reader.result);
        setQrLogoFileName(file.name);
        setEncodeResult(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleEncodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sourceMode === 'qris-image') {
      if (!uploadedQrImg) {
        setEncodeError('Upload foto QRIS dulu ya.');
        return;
      }
      await embedIntoExistingImage(
        uploadedQrImg,
        secretMessage,
        cipherMode,
        detectedUploadQr
      );
    } else {
      await generateFreshDualQr(
        computedGeneratedQrContent,
        secretMessage,
        qrDesignOptions,
        cipherMode
      );
    }
  };

  const downloadFileName =
    sourceMode === 'qris-image'
      ? `dualqr_${(uploadedQrImg?.fileName ?? 'qris').replace(/\.[^.]+$/, '')}.png`
      : `dualqr_${qrContentType}.png`;

  const handleDownloadPng = () => {
    if (!encodeResult) return;
    const link = document.createElement('a');
    link.href = encodeResult.stegoDataUrl;
    link.download = downloadFileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const runFourStageVerification = async (
    info: LoadedImageInfo,
    overrideKey?: string,
    sourceKind: 'upload' | 'camera' = 'upload'
  ) => {
    const isCustomRetry = Boolean(overrideKey);
    if (isCustomRetry) {
      setDecodeBusy(true);
    } else {
      setDecodeImg(info);
      setDecodeInspecting(true);
      setShowCustomKeyPanel(false);
      setDecodePassword('');
      setDecodeDetectedQr(null);
    }
    setDecodeError(null);
    setDecodedSecret(null);
    if (!isCustomRetry) {
      setVerificationReport(null);
    }

    try {
      const [inspected, detected] = await Promise.all([
        inspectImageHeader(info.dataUrl),
        detectQrFromDataUrl(info.dataUrl),
      ]);
      setDecodeDetectedQr(detected);

      const visualLabel = detected
        ? detected.isQris
          ? `${detected.merchantName || 'Merchant QRIS'}${detected.merchantCity ? ` (${detected.merchantCity})` : ''}`
          : detected.suggestedLabel
        : undefined;

      const emv = detected?.emvValidation;
      const emvLayer: VerificationReport['emvLayer'] = !detected
        ? {
            status: 'fail',
            label: 'Belum terbaca',
            detail: 'Kotak QR di gambar ini belum terbaca. Coba foto lebih dekat, terang, dan jangan kepotong ya.',
          }
        : emv?.isValidStandardQris
          ? {
              status: 'pass',
              label: `Resmi (${emv.declaredCrc})`,
              detail: `QRIS resmi atas nama ${detected.merchantName}${
                detected.merchantCity ? ` (${detected.merchantCity})` : ''
              }${emv.acquirerName ? ` lewat ${emv.acquirerName}` : ''}${
                emv.qrisType ? `, ${emv.qrisType}` : ''
              }.`,
            }
          : emv?.isEmvQris
            ? {
                status: 'fail',
                label: 'Format bermasalah',
                detail: emv.issues.join(' '),
              }
            : emv?.isPhishingOrUrl
              ? {
                  status: 'info',
                  label: 'Link web',
                  detail: `QR ini mengarah ke link website (${detected.suggestedLabel}), bukan QRIS buat bayar.`,
                }
              : {
                  status: 'info',
                  label: 'QR biasa',
                  detail: `QR ini berisi teks atau info biasa (${detected.suggestedLabel}), bukan QRIS buat bayar.`,
                };

      // LAPISAN 2 - TAHAP 1: Deteksi Magic Header LSB ("DUALQR")
      if (!inspected.hasStego || !inspected.moduleId) {
        // HYBRID LOGIC: Jika standar EMVCo QRIS & CRC-16 VALID meski belum bersegel DualQR -> KUNING
        if (emv?.isValidStandardQris && detected) {
          const isCamera = sourceKind === 'camera';
          setVerificationReport({
            verdict: 'VALID_STANDARD_QRIS',
            emvLayer,
            stage1: {
              status: 'info',
              detail: isCamera
                ? 'Scan kamera mengecek format QRIS dan nama penerima. Kalau mau cek segel piksel DualQR, upload file PNG aslinya.'
                : 'Belum ada segel DualQR di gambar ini.',
            },
            stage2: {
              status: 'skipped',
              detail: isCamera
                ? 'Perlu file PNG asli buat cek segel.'
                : 'Belum ada segel untuk dicek.',
            },
            stage3: {
              status: 'skipped',
              detail: isCamera
                ? 'Cocokkan dulu nama penerima di bawah sebelum bayar.'
                : 'Belum ada segel untuk dicocokkan.',
            },
            stage4: {
              status: 'info',
              headline: isCamera
                ? 'QRIS resmi bank, cek nama penerimanya ya'
                : 'QRIS resmi bank, tapi belum ada segel DualQR',
              detail: isCamera
                ? `QRIS ini terdaftar resmi atas nama "${detected.merchantName}". Pastikan nama ini sama dengan toko tempat kamu belanja (atau ketik nama tokonya di sebelah kiri) sebelum bayar.`
                : `QRIS ini resmi atas nama "${detected.merchantName}", cuma belum dipasangi segel DualQR. Pastikan lagi nama penerima di aplikasi e-wallet sesuai sebelum bayar ya.`,
            },
          });
          return;
        }

        // Jika QR sama sekali tidak terbaca (blur/gelap/kepotong/terlalu kecil) -> JANGAN dibilang PALSU!
        if (!detected) {
          setVerificationReport({
            verdict: 'UNREADABLE_QR',
            emvLayer: {
              status: 'info',
              label: 'Belum terbaca',
              detail:
                'Kotak QR di gambar ini belum terbaca. Bisa jadi fotonya blur, kejauhan, miring, atau kepotong.',
            },
            stage1: {
              status: 'info',
              detail: 'Belum ditemukan segel DualQR di gambar ini.',
            },
            stage2: {
              status: 'skipped',
              detail: 'Belum ada segel untuk dicek.',
            },
            stage3: {
              status: 'skipped',
              detail: 'Kotak QR-nya belum terbaca.',
            },
            stage4: {
              status: 'info',
              headline: 'QR-nya belum terbaca jelas',
              detail:
                'Ini belum tentu palsu kok. Mungkin fotonya agak blur, terlalu jauh, atau kepotong. Coba foto lebih dekat dan jelas, lalu cek lagi ya.',
            },
          });
          return;
        }

        // QR berhasil dibaca, tapi BUKAN QRIS EMVCo yang valid -> MERAH PALSU
        const fakeReason = emv?.isEmvQris
          ? `Format QRIS-nya rusak atau ada yang nggak sesuai (${emv.issues[0] || 'kode cek QRIS nggak cocok'}) dan nggak ada segel DualQR.`
          : emv?.isPhishingOrUrl
            ? `QR ini mengarah ke link website (${detected.suggestedLabel}), bukan buat bayar QRIS. Sebaiknya jangan dibuka atau dipakai bayar ya.`
            : `Isi QR ini bukan QRIS pembayaran (${detected.suggestedLabel}) dan nggak punya segel DualQR.`;

        setVerificationReport({
          verdict: 'INVALID_OR_FAKE_QRIS',
          emvLayer: {
            ...emvLayer,
            status: 'fail',
          },
          stage1: {
            status: 'fail',
            detail: 'Nggak ada segel DualQR di gambar ini.',
          },
          stage2: {
            status: 'skipped',
            detail: 'Nggak ada segel untuk dicek.',
          },
          stage3: {
            status: 'skipped',
            detail: 'Nggak ada segel untuk dicocokkan.',
          },
          stage4: {
            status: 'fail',
            headline: 'Ini bukan QRIS pembayaran yang resmi',
            detail: fakeReason,
          },
        });
        return;
      }

      const magicLabel = inspected.magicLabel ?? 'DUALQR';
      const cipherLabel = inspected.cipherMode === 'aes-gcm' ? 'AES-256-GCM' : 'XOR-SHA256 + MAC';
      const stage1Pass = {
        status: 'pass' as const,
        magicLabel,
        packetBytes: inspected.packetBytes,
        detail: `Segel DualQR ditemukan utuh di gambar ini (${inspected.packetBytes?.toLocaleString('id-ID')} byte, ${cipherLabel}).`,
      };

      // LAPISAN 2 — TAHAP 2: Ekstraksi & Dekripsi Otomatis AES-256-GCM (Kunci Sistem di Latar Belakang)
      let decrypted: Awaited<ReturnType<typeof decodeImageLSB>> | null = null;
      let usedLegacyV1Key = false;

      if (overrideKey?.trim()) {
        try {
          decrypted = await decodeImageLSB(info.dataUrl, overrideKey.trim());
        } catch {
          decrypted = null;
        }
      } else {
        // 1. Coba Master Key resmi sistem (format DUALQR v2)
        try {
          decrypted = await decodeImageLSB(info.dataUrl, SYSTEM_MASTER_KEY);
        } catch {
          decrypted = null;
        }

        // 2. Kompatibilitas file DualQR resmi versi sebelumnya (header STEG v1)
        if (!decrypted && magicLabel === 'STEG') {
          const legacyCandidates: string[] = [];
          if (detected?.rawText) {
            const digest = await sha256Hex(detected.rawText.trim());
            legacyCandidates.push(`DUALQR_AUTO_VERIFIER_V1::${digest}`);
          }
          legacyCandidates.push('DUALQR_AUTO_VERIFIER_V1::GENERIC_QR');

          for (const candidateKey of legacyCandidates) {
            try {
              decrypted = await decodeImageLSB(info.dataUrl, candidateKey);
              usedLegacyV1Key = true;
              break;
            } catch {
              decrypted = null;
            }
          }
        }
      }

      if (!decrypted) {
        setVerificationReport({
          verdict: 'CORRUPTED_OR_INVALID_KEY',
          emvLayer,
          stage1: stage1Pass,
          stage2: {
            status: 'fail',
            cipherLabel,
            usedCustomKey: isCustomRetry,
            detail: isCustomRetry
              ? 'Password yang kamu masukkan belum cocok sama segel di gambar ini.'
              : magicLabel === 'STEG'
                ? 'Segel versi lama ini nggak terbuka otomatis. Mungkin dulu dikunci password atau gambarnya sudah terkompres.'
                : 'Segelnya nggak bisa dibuka. Bisa jadi gambarnya sudah diedit, terkompres waktu dikirim lewat chat, atau bukan segel resmi.',
          },
          stage3: {
            status: 'skipped',
            detail: 'Segelnya nggak bisa dibuka, jadi belum bisa dicocokkan.',
          },
          stage4: {
            status: 'fail',
            headline: 'Segelnya rusak atau nggak valid',
            detail:
              'Ada segel di gambar ini, tapi nggak cocok sama kunci resmi DualQR. Sebaiknya jangan bayar dulu dan tanya langsung ke kasir ya.',
          },
        });
        if (isCustomRetry) {
          setDecodeError('Password belum cocok, atau gambarnya sudah rusak/terkompres.');
        }
        return;
      }

      let parsed: DualQrPayload | null = null;
      try {
        const candidate = JSON.parse(decrypted.plaintext);
        if (candidate && candidate.type === 'dualqr') {
          parsed = candidate as DualQrPayload;
        }
      } catch {
        parsed = null;
      }

      const fingerprint = await sha256Hex(decrypted.plaintext);
      const stage2Pass = {
        status: 'pass' as const,
        cipherLabel,
        usedCustomKey: isCustomRetry,
        detail: isCustomRetry
          ? `Segel berhasil dibuka pakai password (${cipherLabel}).`
          : usedLegacyV1Key
            ? `Segel versi lama masih utuh dan terbuka otomatis (${cipherLabel}).`
            : `Segel masih utuh dan terbuka otomatis (${cipherLabel}).`,
      };

      // LAPISAN 2 - TAHAP 3: Cross-Check QR Visual vs. Segel LSB
      const visualHash = detected?.rawText ? await sha256Hex(detected.rawText.trim()) : undefined;
      const sealedHash = parsed?.qrRawHash;

      let qrBindingStatus: 'matched' | 'mismatch' | 'unverified' = 'unverified';
      if (sealedHash) {
        if (visualHash && visualHash === sealedHash) {
          qrBindingStatus = 'matched';
        } else {
          qrBindingStatus = 'mismatch';
        }
      }

      setDecodedSecret({
        parsed,
        rawText: decrypted.plaintext,
        originModule: MODULE_NAMES[decrypted.moduleId],
        cipherLabel,
        fingerprint: fingerprint.slice(0, 20).toUpperCase(),
        packetBytes: decrypted.packetBytes,
        qrBindingStatus,
      });

      if (qrBindingStatus === 'mismatch') {
        setVerificationReport({
          verdict: 'TAMPERED_QR',
          emvLayer,
          stage1: stage1Pass,
          stage2: stage2Pass,
          stage3: {
            status: 'fail',
            visualHash,
            sealedHash,
            visualLabel,
            detail: visualHash
              ? 'Kode QR di gambar berbeda sama data yang tersimpan di segel. Kemungkinan QR-nya sudah diganti.'
              : 'Kode QR di gambar nggak terbaca jelas, jadi nggak cocok sama segel aslinya.',
          },
          stage4: {
            status: 'fail',
            headline: 'Kode QR ini nggak cocok sama segelnya',
            detail:
              'Segelnya memang punya toko asli, tapi kode QR di atasnya sudah diganti dengan QR lain. Jangan lanjut bayar ke sini ya.',
          },
        });
        return;
      }

      // Jangan pernah kasih status HIJAU kalau format EMVCo QRIS-nya rusak/palsu!
      if (emv?.isEmvQris && !emv.isValidStandardQris) {
        setVerificationReport({
          verdict: 'INVALID_OR_FAKE_QRIS',
          emvLayer,
          stage1: stage1Pass,
          stage2: stage2Pass,
          stage3: {
            status: 'pass',
            visualHash,
            sealedHash,
            visualLabel,
            detail: 'Segelnya terbaca, tapi format QRIS di dalamnya bermasalah.',
          },
          stage4: {
            status: 'fail',
            headline: 'Format QRIS-nya bermasalah',
            detail: `Format QRIS di gambar ini nggak valid (${emv.issues[0] || 'kode cek QRIS nggak cocok'}). Jangan dipakai buat bayar ya.`,
          },
        });
        return;
      }

      // KEPUTUSAN AKHIR:
      // HIJAU hanya untuk QRIS EMVCo resmi + segel resmi + nama merchant klop!
      if (emv?.isValidStandardQris && detected) {
        if (
          parsed?.publicText &&
          detected.merchantName &&
          !doesMerchantNameMatch(parsed.publicText, detected.merchantName)
        ) {
          setVerificationReport({
            verdict: 'TAMPERED_QR',
            emvLayer,
            stage1: stage1Pass,
            stage2: stage2Pass,
            stage3: {
              status: 'fail',
              visualHash,
              sealedHash,
              visualLabel,
              detail: `Nama toko di segel ("${parsed.publicText}") beda dengan nama penerima di QRIS bank ("${detected.merchantName}").`,
            },
            stage4: {
              status: 'fail',
              headline: 'Nama toko di segel nggak sesuai',
              detail: `Di segel tertulis "${parsed.publicText}", tapi QRIS ini terdaftar atas nama "${detected.merchantName}". Sebaiknya jangan bayar dulu ya.`,
            },
          });
          return;
        }

        setVerificationReport({
          verdict: 'VERIFIED_DUALQR',
          emvLayer,
          stage1: stage1Pass,
          stage2: stage2Pass,
          stage3: {
            status: 'pass',
            visualHash,
            sealedHash,
            visualLabel,
            detail:
              qrBindingStatus === 'matched'
                ? 'Cocok. Kode QR di gambar sama persis dengan yang tersimpan di segel.'
                : 'Segelnya utuh dan asli.',
          },
          stage4: {
            status: 'pass',
            headline: 'QRIS ini asli dan bersegel',
            detail: `Format QRIS-nya resmi dan segel milik "${detected.merchantName || parsed?.publicText}" cocok. Gambarnya belum pernah diubah, jadi aman buat lanjut bayar.`,
          },
        });
        return;
      }

      // Sealed non-QRIS (Link / WhatsApp / Wi-Fi / Teks) -> BIRU (JANGAN PERNAH HIJAU QRIS!)
      setVerificationReport({
        verdict: 'VERIFIED_INFO_QR',
        emvLayer,
        stage1: stage1Pass,
        stage2: stage2Pass,
        stage3: {
          status: 'pass',
          visualHash,
          sealedHash,
          visualLabel,
          detail:
            qrBindingStatus === 'matched'
              ? 'Cocok. Isi QR info sesuai sama segelnya.'
              : 'Segelnya utuh dan asli.',
        },
        stage4: {
          status: 'info',
          headline: 'QR info bersegel (bukan buat bayar)',
          detail: `Segel DualQR milik "${parsed?.publicText || visualLabel || 'Resmi'}" memang asli, tapi ini bukan QRIS pembayaran. Jangan dipakai buat transfer ya.`,
        },
      });
    } finally {
      setDecodeInspecting(false);
      setDecodeBusy(false);
    }
  };

  const stopCamera = useCallback(() => {
    if (cameraIntervalRef.current !== null) {
      window.clearInterval(cameraIntervalRef.current);
      cameraIntervalRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    cameraBusyRef.current = false;
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  const captureCameraFrameInfo = (): LoadedImageInfo | null => {
    const video = cameraVideoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }
    const maxDim = 960;
    let w = video.videoWidth;
    let h = video.videoHeight;
    if (Math.max(w, h) > maxDim) {
      const scale = maxDim / Math.max(w, h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/png');
    return {
      dataUrl,
      width: w,
      height: h,
      capacityBytes: calculateImageCapacityBytes(w, h),
      fileName: `scan-kamera-${new Date().toLocaleTimeString('id-ID').replace(/[:.]/g, '-')}.png`,
    };
  };

  const handleManualCameraCapture = async () => {
    const captured = captureCameraFrameInfo();
    if (!captured) {
      setCameraError('Kameranya masih siap-siap, tunggu sebentar lalu coba jepret lagi ya.');
      return;
    }
    stopCamera();
    await runFourStageVerification(captured, undefined, 'camera');
  };

  const startCamera = async () => {
    stopCamera();
    setCameraError(null);
    setCameraStarting(true);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraStarting(false);
      setCameraError('Browser atau perangkat ini nggak dukung kamera langsung. Pakai Upload Foto aja ya!');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      cameraStreamRef.current = stream;
      setCameraActive(true);
      setCameraStarting(false);

      // Wait one tick for video element to mount, then attach stream & start auto-scan
      window.setTimeout(() => {
        const video = cameraVideoRef.current;
        if (!video) return;
        video.srcObject = stream;
        void video.play().catch(() => {});

        cameraIntervalRef.current = window.setInterval(() => {
          if (cameraBusyRef.current) return;
          const v = cameraVideoRef.current;
          if (!v || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) return;
          cameraBusyRef.current = true;
          try {
            const scanW = Math.min(v.videoWidth, 640);
            const scanH = Math.round((v.videoHeight / v.videoWidth) * scanW);
            const scanCanvas = document.createElement('canvas');
            scanCanvas.width = scanW;
            scanCanvas.height = scanH;
            const ctx = scanCanvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, scanW, scanH);
              const imgData = ctx.getImageData(0, 0, scanW, scanH);
              const hit = jsQR(imgData.data, scanW, scanH, { inversionAttempts: 'dontInvert' });
              if (hit?.data) {
                const fullFrame = captureCameraFrameInfo();
                if (fullFrame) {
                  stopCamera();
                  void runFourStageVerification(fullFrame, undefined, 'camera');
                }
              }
            }
          } finally {
            cameraBusyRef.current = false;
          }
        }, 320);
      }, 60);
    } catch {
      stopCamera();
      setCameraError(
        'Kamera nggak bisa dibuka (izin kamera ditolak atau perangkat nggak ada kamera). Kamu tetap bisa pakai Upload Foto di sebelah!'
      );
    }
  };

  useEffect(() => {
    if (activeTab !== 'decode') {
      stopCamera();
    }
  }, [activeTab, stopCamera]);

  useEffect(() => {
    if (demoTrigger > 0) {
      stopCamera();
      setDecodeInputMethod('upload');
      setCameraError(null);
    }
  }, [demoTrigger, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const prepareDecodeImage = async (info: LoadedImageInfo) => {
    stopCamera();
    setDecodeInputMethod('upload');
    await runFourStageVerification(info, undefined, 'upload');
  };

  const handleDecodeFileObject = async (file: File) => {
    try {
      const info = await loadImageFromFile(file);
      await prepareDecodeImage(info);
    } catch (err) {
      setDecodeError(err instanceof Error ? err.message : 'Fotonya nggak bisa dibaca. Coba pilih file lain ya.');
    }
  };

  const handleDecodeFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await handleDecodeFileObject(file);
    e.target.value = '';
  };

  const handleDropFile = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await handleDecodeFileObject(file);
    }
  };

  const handleSendToDecode = async () => {
    if (!encodeResult) return;
    const info: LoadedImageInfo = {
      dataUrl: encodeResult.stegoDataUrl,
      width: encodeResult.width,
      height: encodeResult.height,
      capacityBytes: encodeResult.capacityBytes,
      fileName: downloadFileName,
    };
    onTabChange('decode');
    await runFourStageVerification(info);
  };

  const handleDecodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decodeImg) {
      setDecodeError('Upload foto QR yang mau dicek dulu ya.');
      return;
    }
    if (!decodePassword.trim()) {
      setDecodeError('Isi password tes dulu buat nyoba buka segelnya.');
      return;
    }
    await runFourStageVerification(decodeImg, decodePassword);
  };

  const copySecret = async () => {
    if (!decodedSecret) return;
    const text = decodedSecret.parsed ? decodedSecret.parsed.secretMessage : decodedSecret.rawText;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const psnrDisplay =
    encodeResult && encodeResult.psnr >= 99
      ? '> 99 dB'
      : encodeResult
        ? `${encodeResult.psnr.toFixed(2)} dB`
        : '—';

  const modifiedPct =
    encodeResult && encodeResult.totalPixels > 0
      ? ((encodeResult.modifiedPixels / encodeResult.totalPixels) * 100).toFixed(2)
      : '0.00';

  const effectiveReport = useMemo<VerificationReport | null>(() => {
    if (!verificationReport) return null;
    const expected = expectedStoreName.trim();
    if (!expected) return verificationReport;

    if (
      verificationReport.verdict === 'VERIFIED_DUALQR' ||
      verificationReport.verdict === 'VALID_STANDARD_QRIS'
    ) {
      const actualMerchant =
        decodeDetectedQr?.merchantName ||
        decodedSecret?.parsed?.publicText ||
        decodeDetectedQr?.suggestedLabel ||
        '';

      if (!doesMerchantNameMatch(expected, actualMerchant)) {
        return {
          ...verificationReport,
          verdict: 'MERCHANT_MISMATCH',
          stage4: {
            status: 'fail',
            headline: 'Nama penerima beda sama toko tujuanmu',
            detail: `Kamu mau bayar ke "${expected}", tapi QRIS ini terdaftar atas nama "${actualMerchant || 'penerima nggak dikenal'}". Jangan bayar dulu dan coba tanya ke kasir ya.`,
          },
        };
      }

      if (verificationReport.verdict === 'VALID_STANDARD_QRIS') {
        return {
          ...verificationReport,
          stage4: {
            status: 'info',
            headline: 'QRIS resmi bank, tapi belum ada segel DualQR',
            detail: `Nama penerimanya ("${actualMerchant}") sudah cocok sama "${expected}", cuma gambar ini belum dipasangi segel DualQR. Pastikan lagi nama penerima di aplikasi e-wallet sebelum bayar ya.`,
          },
        };
      }
    }

    return verificationReport;
  }, [verificationReport, expectedStoreName, decodeDetectedQr, decodedSecret]);

  const actualReceiverName =
    decodeDetectedQr?.merchantName ||
    decodedSecret?.parsed?.publicText ||
    decodeDetectedQr?.suggestedLabel ||
    'Tidak terbaca';

  return (
    <div className="space-y-7 sm:space-y-9">
      <div className="grid grid-cols-1 lg:grid-cols-12 lg:items-end gap-6 lg:gap-10 border-b border-slate-200 pb-6">
        <div className="lg:col-span-7">
          <p className="text-sm font-semibold text-blue-700 tracking-wide">
            Cek QRIS sebelum bayar
          </p>
          <h1 className="text-[30px] sm:text-4xl font-bold text-navy tracking-tight leading-[1.12] mt-2">
            Cek QRIS tanpa ribet.
          </h1>
          <p className="text-base text-slate-600 mt-3 max-w-xl leading-relaxed">
            Nggak perlu daftar. Buka kamera atau upload gambar, hasilnya langsung keluar.
          </p>
          <ol className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl text-sm">
            <li className="flex items-center gap-2.5 text-slate-700">
              <span className="w-7 h-7 rounded-full bg-[#F2D22E] text-navy font-bold flex items-center justify-center shrink-0">1</span>
              <span>Scan atau upload QRIS</span>
            </li>
            <li className="flex items-center gap-2.5 text-slate-700">
              <span className="w-7 h-7 rounded-full bg-[#F2D22E] text-navy font-bold flex items-center justify-center shrink-0">2</span>
              <span>Isi nama toko tujuanmu</span>
            </li>
            <li className="flex items-center gap-2.5 text-slate-700">
              <span className="w-7 h-7 rounded-full bg-[#4DB36A] text-white font-bold flex items-center justify-center shrink-0">3</span>
              <span>Lihat hasilnya, baru bayar</span>
            </li>
          </ol>
        </div>

        <div className="lg:col-span-5 lg:flex lg:justify-end">
        <div className="flex w-full items-center gap-1 p-1 bg-slate-100 rounded-xl self-start lg:max-w-md" role="tablist" aria-label="Pilih alat DualQR">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'encode'}
            onClick={() => onTabChange('encode')}
            className={`min-h-11 flex-1 px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'encode'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Buat Segel
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'decode'}
            onClick={() => onTabChange('decode')}
            className={`min-h-11 flex-1 px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'decode'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Cek QRIS
          </button>
        </div>
        </div>
      </div>

      {activeTab === 'encode' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Sisi Merchant */}
          <form onSubmit={handleEncodeSubmit} className="lg:col-span-5 bg-white border-2 border-blue-700 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="pb-3 border-b border-slate-100">
              <div className="text-xs font-semibold text-blue-700">Untuk Pemilik Toko</div>
              <p className="text-xs text-slate-500 mt-0.5">
                Pasang segel di gambar QRIS tokomu biar gampang dicek keasliannya sama pembeli.
              </p>
            </div>

            {/* Source Mode Switcher */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-800">1. Pilih QR</div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => void handleSwitchSourceMode('qris-image')}
                  className={`px-2.5 py-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    sourceMode === 'qris-image'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Upload QRIS
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchSourceMode('generate-qr')}
                  className={`px-2.5 py-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    sourceMode === 'generate-qr'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  Bikin QR Baru
                </button>
              </div>
            </div>

            {sourceMode === 'qris-image' ? (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <input
                  ref={uploadQrInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadCustomQr}
                  className="hidden"
                />

                {uploadedQrImg ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <img
                        src={uploadedQrImg.dataUrl}
                        alt="Pratinjau gambar QRIS sumber"
                        referrerPolicy="no-referrer"
                        className="w-12 h-16 object-contain rounded border border-slate-200 bg-white shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-medium text-slate-900 truncate">
                            {uploadedQrImg.fileName}
                          </div>
                          <button
                            type="button"
                            onClick={() => uploadQrInputRef.current?.click()}
                            className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Ganti Foto
                          </button>
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          {uploadedQrImg.width} × {uploadedQrImg.height} px · Maks{' '}
                          {uploadedQrImg.capacityBytes.toLocaleString('id-ID')} B
                        </div>
                        {uploadQrisStatus === 'valid-qris' && detectedUploadQr ? (
                          <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 truncate">
                            QRIS resmi bank: {detectedUploadQr.merchantName}
                            {detectedUploadQr.merchantCity ? ` (${detectedUploadQr.merchantCity})` : ''}
                          </div>
                        ) : uploadQrisStatus === 'fake-or-non-qris' ? (
                          <div className="text-[11px] text-red-700 font-semibold mt-0.5 truncate">
                            Ditolak · Bukan QRIS resmi pembayaran
                          </div>
                        ) : (
                          <div className="text-[11px] text-amber-700 font-medium mt-0.5">
                            Kotak QRIS belum kebaca di foto ini
                          </div>
                        )}
                      </div>
                    </div>

                    {uploadQrisStatus === 'fake-or-non-qris' && detectedUploadQr && (
                      <div className="p-3 rounded-lg bg-red-50 border border-red-300 space-y-1 text-xs text-red-900">
                        <div className="font-semibold flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                          Gambar ini bukan QRIS resmi
                        </div>
                        <p className="text-[11px] text-red-800 leading-relaxed">
                          {detectedUploadQr.emvValidation.isPhishingOrUrl
                            ? `Isi gambar ini link website (${detectedUploadQr.suggestedLabel}), bukan QRIS pembayaran, jadi nggak bisa disegel.`
                            : detectedUploadQr.emvValidation.issues[0] ||
                              'Format QRIS-nya nggak valid atau rusak, jadi nggak bisa dipasangi segel.'}
                        </p>
                      </div>
                    )}

                    {uploadQrisStatus === 'unreadable' && (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 space-y-1 text-xs text-amber-950">
                        <div className="font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          QRIS-nya Belum Kebaca
                        </div>
                        <p className="text-[11px] text-amber-900 leading-relaxed">
                          Cuma QRIS resmi bank yang terbaca jelas yang bisa disegel. Coba upload foto yang lebih tajam atau crop lebih dekat ke kotak QR-nya ya.
                        </p>
                      </div>
                    )}

                    {uploadQrisStatus === 'valid-qris' && (
                      uploadAlreadyHasStego ? (
                        <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between gap-2 text-xs text-blue-900">
                          <span>Foto ini udah ada segel DualQR-nya.</span>
                          <button
                            type="button"
                            onClick={async () => {
                              onTabChange('decode');
                              await prepareDecodeImage(uploadedQrImg);
                            }}
                            className="font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Lihat di Cek QR
                          </button>
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-900">
                          <span>Format QRIS resmi cocok! Siap dipasangi segel.</span>
                          <button
                            type="button"
                            onClick={async () => {
                              onTabChange('decode');
                              await prepareDecodeImage(uploadedQrImg);
                            }}
                            className="font-semibold text-emerald-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Cek dulu
                          </button>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setUploadDragOver(true);
                    }}
                    onDragLeave={() => setUploadDragOver(false)}
                    onDrop={handleDropCustomQr}
                    onClick={() => uploadQrInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') uploadQrInputRef.current?.click();
                    }}
                    className={`w-full py-7 px-4 border border-dashed rounded-lg text-center transition-colors cursor-pointer ${
                      uploadDragOver
                        ? 'border-blue-600 bg-blue-50/60'
                        : 'border-slate-300 hover:border-blue-500 hover:bg-blue-50/30'
                    }`}
                  >
                    <Upload className="w-5 h-5 text-slate-400 mx-auto mb-1.5" />
                    <p className="text-sm font-medium text-slate-800">
                      Taruh foto QRIS tokomu di sini
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Klik atau tarik fotonya ke sini (PNG / JPG)
                    </p>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label htmlFor="qris-label" className="block text-xs font-medium text-slate-700">
                      Nama Toko (Terkunci dari Bank)
                    </label>
                    <span className="text-[11px] text-slate-500 flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      Otomatis
                    </span>
                  </div>
                  <input
                    id="qris-label"
                    type="text"
                    readOnly
                    value={qrImageLabel}
                    placeholder="Otomatis terisi dari data QRIS resmi bank..."
                    className="w-full px-3 py-2 text-sm bg-slate-100 text-slate-800 border border-slate-200 rounded-lg cursor-not-allowed"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Dikunci langsung dari isi QRIS bank biar nggak ada yang bisa memalsukan nama toko lain.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4 pt-2 border-t border-slate-100">
                {/* Real-world QR Content Type Selector */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Mau bikin QR buat apa?
                  </label>
                  <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'url', label: 'Link', icon: Link2 },
                        { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
                        { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
                        { id: 'text', label: 'Teks', icon: FileText },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      const active = qrContentType === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setQrContentType(item.id);
                            setEncodeResult(null);
                            setEncodeError(null);
                          }}
                          className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {qrContentType === 'url' && (
                  <div>
                    <label htmlFor="qr-url" className="block text-xs font-medium text-slate-700 mb-1">
                      Link Tujuan (Menu, IG, Google Maps)
                    </label>
                    <input
                      id="qr-url"
                      type="text"
                      value={urlInput}
                      onChange={(e) => {
                        setUrlInput(e.target.value);
                        setEncodeResult(null);
                      }}
                      placeholder="https://instagram.com/nama-toko"
                      className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                )}

                {qrContentType === 'whatsapp' && (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="qr-wa-phone" className="block text-xs font-medium text-slate-700 mb-1">
                        Nomor WhatsApp
                      </label>
                      <input
                        id="qr-wa-phone"
                        type="tel"
                        value={waPhone}
                        onChange={(e) => {
                          setWaPhone(e.target.value);
                          setEncodeResult(null);
                        }}
                        placeholder="081234567890"
                        className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="qr-wa-msg" className="block text-xs font-medium text-slate-700 mb-1">
                        Pesan Otomatis (Opsional)
                      </label>
                      <input
                        id="qr-wa-msg"
                        type="text"
                        value={waMessage}
                        onChange={(e) => {
                          setWaMessage(e.target.value);
                          setEncodeResult(null);
                        }}
                        placeholder="Halo, saya ingin bertanya tentang menu..."
                        className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>
                  </div>
                )}

                {qrContentType === 'wifi' && (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="qr-wifi-ssid" className="block text-xs font-medium text-slate-700 mb-1">
                        Nama Wi-Fi (SSID)
                      </label>
                      <input
                        id="qr-wifi-ssid"
                        type="text"
                        value={wifiSsid}
                        onChange={(e) => {
                          setWifiSsid(e.target.value);
                          setEncodeResult(null);
                        }}
                        placeholder="Contoh: FreeWiFi_Toko"
                        className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Keamanan</label>
                        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                          <button
                            type="button"
                            onClick={() => {
                              setWifiSecurity('WPA');
                              setEncodeResult(null);
                            }}
                            className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                              wifiSecurity === 'WPA' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                            }`}
                          >
                            WPA/WPA2
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setWifiSecurity('nopass');
                              setEncodeResult(null);
                            }}
                            className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                              wifiSecurity === 'nopass' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                            }`}
                          >
                            Terbuka
                          </button>
                        </div>
                      </div>
                      <div>
                        <label htmlFor="qr-wifi-pass" className="block text-xs font-medium text-slate-700 mb-1">
                          Password Wi-Fi
                        </label>
                        <input
                          id="qr-wifi-pass"
                          type="text"
                          disabled={wifiSecurity === 'nopass'}
                          value={wifiPassword}
                          onChange={(e) => {
                            setWifiPassword(e.target.value);
                            setEncodeResult(null);
                          }}
                          placeholder={wifiSecurity === 'nopass' ? 'Tanpa password' : 'Masukin password Wi-Fi'}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {qrContentType === 'text' && (
                  <div>
                    <label htmlFor="qr-plain-text" className="block text-xs font-medium text-slate-700 mb-1">
                      Teks yang Muncul Saat Di-scan
                    </label>
                    <textarea
                      id="qr-plain-text"
                      rows={2}
                      value={plainTextInput}
                      onChange={(e) => {
                        setPlainTextInput(e.target.value);
                        setEncodeResult(null);
                      }}
                      placeholder="Tulis info singkat, nomor meja, atau catatan..."
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-none"
                    />
                  </div>
                )}

                {/* QR Visual Customization Controls */}
                <div className="pt-3 border-t border-slate-100 space-y-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Palette className="w-3.5 h-3.5 text-blue-700" />
                    <span>Atur Tampilan QR</span>
                  </div>

                  {/* Frame Style (Full-width 4 options including Poster GPN) */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Model Bingkai
                    </label>
                    <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                      {(
                        [
                          { id: 'poster', label: 'Poster GPN' },
                          { id: 'banner', label: 'Banner' },
                          { id: 'card', label: 'Kartu' },
                          { id: 'none', label: 'Polos' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setQrFrameStyle(opt.id);
                            setEncodeResult(null);
                          }}
                          className={`py-1.5 px-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            qrFrameStyle === opt.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Frame caption / Poster Title input */}
                  {qrFrameStyle !== 'none' && (
                    <div>
                      <label htmlFor="qr-frame-label" className="block text-xs font-medium text-slate-700 mb-1">
                        {qrFrameStyle === 'poster' ? 'Nama Toko / Judul Poster' : 'Teks di Bawah QR'}
                      </label>
                      <input
                        id="qr-frame-label"
                        type="text"
                        maxLength={28}
                        value={qrFrameLabel}
                        onChange={(e) => {
                          setQrFrameLabel(e.target.value);
                          setEncodeResult(null);
                        }}
                        placeholder={
                          qrFrameStyle === 'poster'
                            ? 'Contoh: Kedai Kopi · Toko Kita'
                            : 'Contoh: SCAN ME · MENU KAFE · WIFI'
                        }
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>
                  )}

                  {/* Center Logo Preset (None / Logo GPN / Custom Upload) */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Logo di Tengah QR
                    </label>
                    <input
                      ref={qrLogoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={handleUploadQrLogo}
                      className="hidden"
                    />
                    <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => {
                          setQrLogoDataUrl(null);
                          setQrLogoFileName(null);
                          setEncodeResult(null);
                        }}
                        className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          !qrLogoDataUrl
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Tanpa
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQrLogoDataUrl(GPN_LOGO_URL);
                          setQrLogoFileName('Logo GPN');
                          setEncodeResult(null);
                        }}
                        className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                          qrLogoDataUrl === GPN_LOGO_URL
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <img
                          src={GPN_LOGO_URL}
                          alt="Logo GPN"
                          className="w-4 h-4 object-contain rounded-xs shrink-0"
                        />
                        <span>Logo GPN</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => qrLogoInputRef.current?.click()}
                        className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                          qrLogoDataUrl && qrLogoDataUrl !== GPN_LOGO_URL
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Upload className="w-3.5 h-3.5 shrink-0" />
                        <span>Unggah</span>
                      </button>
                    </div>
                    {qrLogoDataUrl && qrLogoDataUrl !== GPN_LOGO_URL && (
                      <div className="mt-1.5 flex items-center gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                        <img
                          src={qrLogoDataUrl}
                          alt="Logo kustom QR"
                          className="w-5 h-5 object-contain rounded shrink-0 bg-white"
                        />
                        <span className="text-xs text-slate-700 truncate flex-1">
                          {qrLogoFileName || 'Logo Kustom'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setQrLogoDataUrl(null);
                            setQrLogoFileName(null);
                            setEncodeResult(null);
                          }}
                          aria-label="Hapus logo tengah"
                          className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Dot Style + Resolution */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Bentuk Kotak QR
                      </label>
                      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                        {(
                          [
                            { id: 'square', label: 'Kotak' },
                            { id: 'rounded', label: 'Halus' },
                            { id: 'dots', label: 'Titik' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setQrDotStyle(opt.id);
                              setEncodeResult(null);
                            }}
                            className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                              qrDotStyle === opt.id
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Ukuran Gambar
                      </label>
                      <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                        <button
                          type="button"
                          onClick={() => {
                            setQrSize(512);
                            setEncodeResult(null);
                          }}
                          className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                            qrSize === 512
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          512 px
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setQrSize(768);
                            setEncodeResult(null);
                          }}
                          className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                            qrSize === 768
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          768 px
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Foreground Color Swatches + Background */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Warna QR
                      </label>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {QR_COLOR_PRESETS.map((preset) => {
                          const selected = qrColor.toLowerCase() === preset.hex.toLowerCase();
                          return (
                            <button
                              key={preset.hex}
                              type="button"
                              title={preset.label}
                              aria-label={`Warna QR ${preset.label}`}
                              onClick={() => {
                                setQrColor(preset.hex);
                                setEncodeResult(null);
                              }}
                              className={`w-6 h-6 rounded-full border transition-transform cursor-pointer ${
                                selected
                                  ? 'ring-2 ring-offset-2 ring-blue-600 border-white scale-105'
                                  : 'border-slate-300 hover:scale-105'
                              }`}
                              style={{ backgroundColor: preset.hex }}
                            />
                          );
                        })}
                        <label
                          title="Pilih warna kustom"
                          className="w-6 h-6 rounded-full border border-slate-300 bg-white flex items-center justify-center cursor-pointer overflow-hidden relative"
                        >
                          <input
                            type="color"
                            value={qrColor}
                            onChange={(e) => {
                              setQrColor(e.target.value);
                              setEncodeResult(null);
                            }}
                            aria-label="Pilih warna QR kustom"
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                          />
                          <span className="text-[10px] font-bold text-slate-600">+</span>
                        </label>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Warna Latar
                      </label>
                      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                        {QR_BG_PRESETS.map((bg) => (
                          <button
                            key={bg.hex}
                            type="button"
                            onClick={() => {
                              setQrBgColor(bg.hex);
                              setEncodeResult(null);
                            }}
                            className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                              qrBgColor === bg.hex
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {bg.label === 'Biru Lembut' ? 'Biru' : bg.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Hidden LSB Content */}
            <div className="space-y-1.5 pt-3 border-t border-slate-100">
              <label htmlFor="dualqr-secret" className="block text-xs font-semibold text-slate-800">
                2. Info Toko di Dalam Segel
              </label>
              <textarea
                id="dualqr-secret"
                rows={5}
                value={secretMessage}
                onChange={(e) => setSecretMessage(e.target.value)}
                placeholder="Tulis nama toko, cabang, atau catatan yang bakal muncul pas pembeli ngecek QRIS ini..."
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-y"
              />
            </div>

            {capacityBytes > 0 && estimatedBytes > capacityBytes && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>Catatan terlalu panjang buat ukuran foto QR ini. Coba disingkat sedikit ya.</span>
              </div>
            )}

            {encodeError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{encodeError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={
                encodeBusy ||
                (sourceMode === 'qris-image' && uploadQrisStatus !== 'valid-qris') ||
                (capacityBytes > 0 && estimatedBytes > capacityBytes)
              }
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
            >
              {encodeBusy
                ? 'Lagi pasang segel...'
                : sourceMode === 'qris-image'
                  ? uploadQrisStatus === 'fake-or-non-qris'
                    ? 'Bukan QRIS Resmi'
                    : 'Pasang Segel Sekarang'
                  : 'Bikin & Pasang Segel'}
            </button>
          </form>

          {/* RIGHT: Live Scannable Stage & Integrity Verification */}
          <div className="lg:col-span-7">
            {encodeResult ? (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* Inspection Mode Header */}
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Siap, QRIS sudah disegel
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {encodeResult.width} × {encodeResult.height} px · Siap dipakai
                    </p>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inspectMode === 'qr'}
                      onClick={() => setInspectMode('qr')}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                        inspectMode === 'qr'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      Hasil QR
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inspectMode === 'compare'}
                      onClick={() => setInspectMode('compare')}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                        inspectMode === 'compare'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <MoveHorizontal className="w-3.5 h-3.5" />
                      Bandingin
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inspectMode === 'diff'}
                      onClick={() => setInspectMode('diff')}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                        inspectMode === 'diff'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Letak Segel
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inspectMode === 'bits'}
                      onClick={() => setInspectMode('bits')}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                        inspectMode === 'bits'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Binary className="w-3.5 h-3.5" />
                      Info Teknis
                    </button>
                  </div>
                </div>

                {/* Stage Content */}
                <div className="p-5 bg-slate-50/70">
                  {inspectMode === 'qr' && (
                    <div className="flex flex-col items-center space-y-4">
                      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
                        <img
                          src={encodeResult.stegoDataUrl}
                          alt="Hasil DualQR siap di-scan pakai HP"
                          referrerPolicy="no-referrer"
                          className="max-h-[420px] w-auto max-w-full object-contain rounded"
                        />
                      </div>

                      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg p-3.5 flex items-start gap-3">
                        <Smartphone className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                        <div className="text-xs text-slate-600 leading-relaxed min-w-0">
                          <span className="font-semibold text-slate-900">Bisa langsung di-scan: </span>
                          {sourceMode === 'qris-image' ? (
                            <>
                              QRIS <span className="font-medium text-slate-900">{qrImageLabel}</span> tetap normal dipakai bayar di semua e-wallet &amp; m-banking. Bedanya, sekarang udah ada segel rahasia di dalam gambarnya.
                            </>
                          ) : (
                            <>
                              Kalau di-scan kamera HP, yang kebaca tetap tujuan aslinya:{' '}
                              <span className="font-mono text-blue-700 break-all">
                                {computedGeneratedQrContent}
                              </span>
                              . Info tokonya aman tersimpan di dalam segel.
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {inspectMode === 'compare' && (
                    <div className="space-y-3 max-w-md mx-auto">
                      <div
                        className="relative w-full bg-white rounded-lg overflow-hidden border border-slate-200 select-none flex items-center justify-center mx-auto"
                        style={{
                          aspectRatio: `${encodeResult.width} / ${encodeResult.height}`,
                          maxHeight: '420px',
                          width: 'auto',
                        }}
                      >
                        <img
                          src={encodeResult.stegoDataUrl}
                          alt="Foto QR sesudah disegel"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                        <div
                          className="absolute inset-0 overflow-hidden"
                          style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                        >
                          <img
                            src={encodeResult.originalDataUrl}
                            alt="Foto QR asli"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-blue-600 pointer-events-none"
                          style={{ left: `${sliderPos}%` }}
                        >
                          <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-white border border-blue-600 shadow-xs flex items-center justify-center text-blue-700">
                            <MoveHorizontal className="w-3.5 h-3.5" />
                          </div>
                        </div>
                        <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-slate-900/80 text-white text-xs font-medium pointer-events-none">
                          Asli
                        </div>
                        <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-blue-900/85 text-white text-xs font-medium pointer-events-none">
                          Sudah Disegel
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-xs text-slate-500 whitespace-nowrap">Geser buat bandingin</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={sliderPos}
                          onChange={(e) => setSliderPos(Number(e.target.value))}
                          aria-label="Geser buat bandingin foto asli dan hasil segel"
                          className="studio-range flex-1"
                        />
                        <span className="text-xs font-mono text-slate-600 tabular-nums w-10 text-right">
                          {sliderPos}%
                        </span>
                      </div>
                    </div>
                  )}

                  {inspectMode === 'diff' && (
                    <div className="flex flex-col items-center space-y-3">
                      <div className="bg-slate-900 rounded-lg overflow-hidden border border-slate-200 flex items-center justify-center p-2">
                        <img
                          src={encodeResult.diffDataUrl}
                          alt="Letak segel yang disimpan di dalam foto QR"
                          referrerPolicy="no-referrer"
                          className="max-h-[400px] w-auto max-w-full object-contain"
                        />
                      </div>
                      <p className="text-xs text-slate-600 max-w-lg text-center leading-relaxed">
                        Garis biru tipis di paling atas itu tempat segelnya disimpan. Bagian kotak QR-nya nggak berubah sama sekali, jadi tetap gampang di-scan.
                      </p>
                    </div>
                  )}

                  {inspectMode === 'bits' && (
                    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-700">
                          Sampel Perubahan Piksel LSB (9 Kanal RGB Pertama)
                        </span>
                        <span className="text-xs text-slate-500 font-mono">Header &quot;DUALQR&quot;</span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                              <th className="py-2 px-3 font-medium">Piksel</th>
                              <th className="py-2 px-3 font-medium">Kanal</th>
                              <th className="py-2 px-3 font-medium">Biner Asli</th>
                              <th className="py-2 px-3 font-medium">Bit</th>
                              <th className="py-2 px-3 font-medium">Biner Hasil</th>
                              <th className="py-2 px-3 font-medium text-right">Selisih</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {encodeResult.sampleBitTrace.map((row, idx) => (
                              <tr key={idx} className="hover:bg-slate-50/80">
                                <td className="py-2 px-3 text-slate-600">#{row.pixelIndex}</td>
                                <td className="py-2 px-3 font-semibold text-slate-800">{row.channel}</td>
                                <td className="py-2 px-3 text-slate-600">
                                  {row.originalBin.slice(0, 7)}
                                  <span className="text-slate-400">{row.originalBin.slice(7)}</span>
                                  <span className="text-slate-400 ml-1">({row.originalVal})</span>
                                </td>
                                <td className="py-2 px-3 font-semibold text-blue-700">{row.embeddedBit}</td>
                                <td className="py-2 px-3 text-slate-800">
                                  {row.modifiedBin.slice(0, 7)}
                                  <span className="font-bold text-blue-700 underline decoration-blue-400">
                                    {row.modifiedBin.slice(7)}
                                  </span>
                                  <span className="text-slate-500 ml-1">({row.modifiedVal})</span>
                                </td>
                                <td className="py-2 px-3 text-right text-slate-600">
                                  {row.changed ? `${row.modifiedVal - row.originalVal > 0 ? '+1' : '-1'}` : '0'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>

                <div className="px-5 py-4 border-t border-slate-200 bg-white">
                  <CapacityMeter
                    usedBytes={encodeResult.payloadBytes}
                    maxBytes={encodeResult.capacityBytes}
                    mediaLabel="foto QR"
                  />
                </div>

                {/* Tabular Integrity Strip */}
                <div className="px-5 py-4 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <div className="text-xs text-slate-500">Kualitas Foto</div>
                    <div className="text-base font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">
                      {psnrDisplay}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Sama persis di mata</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Beda Warna</div>
                    <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                      {encodeResult.mse.toFixed(5)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Nggak kelihatan (±1)</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Bagian Tersegel</div>
                    <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                      {modifiedPct}%
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {encodeResult.modifiedPixels.toLocaleString('id-ID')} piksel
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Ukuran Segel</div>
                    <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                      {encodeResult.payloadBytes.toLocaleString('id-ID')} B
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {encodeResult.usagePercent.toFixed(3)}% dari foto
                    </div>
                  </div>
                </div>

                {/* Output Action Bar */}
                <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleDownloadPng}
                    className="min-h-11 px-4 py-2 text-sm font-semibold text-blue-700 bg-white border border-blue-700 hover:bg-blue-50 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Unduh gambar bersegel
                  </button>

                  <button
                    type="button"
                    onClick={handleSendToDecode}
                    className="px-3.5 py-2 text-sm font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Langsung Tes di Cek QR
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : sourceMode === 'qris-image' && uploadedQrImg ? (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Foto Udah Masuk
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {uploadedQrImg.fileName} · {uploadedQrImg.width} × {uploadedQrImg.height} px
                  </p>
                </div>
                <div className="p-6 bg-slate-50/70 flex flex-col items-center space-y-4">
                  <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
                    <img
                      src={uploadedQrImg.dataUrl}
                      alt="Foto QR yang baru diupload"
                      referrerPolicy="no-referrer"
                      className="max-h-[380px] w-auto max-w-full object-contain rounded"
                    />
                  </div>
                  <p className="text-xs text-slate-600 text-center max-w-md leading-relaxed">
                    Cek lagi <strong>Info Toko</strong> di sebelah kiri, terus tinggal klik <strong>Segel QRIS</strong>.
                  </p>
                </div>
              </div>
            ) : sourceMode === 'generate-qr' && liveQrPreviewUrl ? (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Preview QR (Belum Disegel)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 truncate font-mono">
                    {computedGeneratedQrContent}
                  </p>
                </div>
                <div className="p-6 bg-slate-50/70 flex flex-col items-center space-y-4">
                  <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
                    <img
                      src={liveQrPreviewUrl}
                      alt="Preview QR yang lagi dibikin"
                      referrerPolicy="no-referrer"
                      className="max-h-[340px] w-auto max-w-full object-contain rounded"
                    />
                  </div>
                  <p className="text-xs text-slate-600 text-center max-w-md leading-relaxed">
                    QR-nya udah jadi dan bisa dicoba scan. Isi <strong>Info Toko</strong> di sebelah kiri, terus klik <strong>Bikin &amp; Segel QR</strong>.
                  </p>
                </div>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2.5">
                <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mx-auto">
                  <QrCode className="w-5 h-5" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">Preview QR</h2>
                <p className="text-xs text-slate-600 max-w-sm mx-auto leading-relaxed">
                  {sourceMode === 'qris-image'
                    ? 'Upload foto QRIS di sebelah kiri buat mulai pasang segel resmi.'
                    : 'Pilih jenis QR (Link, WhatsApp, Wi-Fi, atau Teks) di sebelah kiri, nanti preview-nya langsung muncul di sini.'}
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* DECODE WORKSPACE — MODE PEMBELI */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleDecodeSubmit} className="lg:col-span-5 bg-white border-2 border-blue-700 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="pb-3 border-b border-slate-100">
              <div className="text-xs font-semibold text-blue-700">Untuk Pembeli</div>
              <p className="text-xs text-slate-500 mt-0.5">
                Scan pakai kamera atau upload gambar QRIS buat cek keaslian dan nama penerimanya sebelum bayar.
              </p>
            </div>

            <div className="space-y-3">
              {/* Switcher: Upload Foto PNG vs Scan Langsung Kamera */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setCameraError(null);
                    setDecodeInputMethod('upload');
                  }}
                  className={`min-h-11 py-2 px-2.5 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    decodeInputMethod === 'upload'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload gambar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDecodeInputMethod('camera');
                    setCameraError(null);
                    void startCamera();
                  }}
                  className={`min-h-11 py-2 px-2.5 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    decodeInputMethod === 'camera'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  Buka kamera
                </button>
              </div>

              <input
                ref={decodeInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleDecodeFileInput}
                className="hidden"
              />

              {decodeInputMethod === 'camera' && (cameraActive || cameraStarting || cameraError) ? (
                <div className="space-y-2.5">
                  {cameraActive ? (
                    <div className="space-y-2.5">
                      <div className="relative rounded-lg overflow-hidden bg-slate-950 border border-slate-300 aspect-[4/3] flex items-center justify-center">
                        <video
                          ref={cameraVideoRef}
                          playsInline
                          muted
                          autoPlay
                          className="w-full h-full object-cover"
                        />
                        {/* Clean Corner Viewfinder Guide */}
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <div className="w-44 h-44 relative">
                            <span className="absolute top-0 left-0 w-6 h-6 border-t-[3px] border-l-[3px] border-white rounded-tl-md" />
                            <span className="absolute top-0 right-0 w-6 h-6 border-t-[3px] border-r-[3px] border-white rounded-tr-md" />
                            <span className="absolute bottom-0 left-0 w-6 h-6 border-b-[3px] border-l-[3px] border-white rounded-bl-md" />
                            <span className="absolute bottom-0 right-0 w-6 h-6 border-b-[3px] border-r-[3px] border-white rounded-br-md" />
                          </div>
                        </div>
                        <div className="absolute bottom-2.5 inset-x-3 text-center">
                          <span className="inline-block px-2.5 py-1 rounded bg-slate-950/75 text-[11px] font-medium text-white">
                            Arahkan kamera ke kotak QRIS
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => void handleManualCameraCapture()}
                          className="py-2 px-3 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Jepret &amp; Cek
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            stopCamera();
                            if (!decodeImg) {
                              setDecodeInputMethod('upload');
                            }
                          }}
                          className="py-2 px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <VideoOff className="w-3.5 h-3.5" />
                          Matikan
                        </button>
                      </div>
                    </div>
                  ) : cameraStarting ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 py-10 px-4 text-center space-y-2">
                      <Camera className="w-6 h-6 text-blue-600 mx-auto" />
                      <p className="text-xs font-medium text-slate-700">Lagi nyiapin kamera...</p>
                    </div>
                  ) : cameraError ? (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-2.5 text-xs text-amber-950">
                      <p className="leading-relaxed">{cameraError}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void startCamera()}
                          className="px-3 py-1.5 rounded-md bg-white border border-amber-300 text-amber-950 font-medium hover:bg-amber-100 cursor-pointer"
                        >
                          Coba Lagi
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCameraError(null);
                            setDecodeInputMethod('upload');
                          }}
                          className="px-3 py-1.5 rounded-md bg-blue-700 text-white font-medium hover:bg-blue-800 cursor-pointer"
                        >
                          Pakai Upload File
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : decodeImg ? (
                <div className="space-y-2.5">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-center">
                    <img
                      src={decodeImg.dataUrl}
                      alt="Foto QRIS yang lagi dicek"
                      referrerPolicy="no-referrer"
                      className="max-h-56 w-auto object-contain bg-white rounded border border-slate-200 p-1"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-medium text-slate-800 truncate">{decodeImg.fileName}</span>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setDecodeInputMethod('camera');
                          void startCamera();
                        }}
                        className="text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Scan Lagi
                      </button>
                      <button
                        type="button"
                        onClick={() => decodeInputRef.current?.click()}
                        className="text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Ganti File
                      </button>
                    </div>
                  </div>
                  {decodeDetectedQr && (
                    <div className="text-xs rounded-lg px-3 py-2 border border-slate-200 bg-slate-50 text-slate-700">
                      {decodeDetectedQr.isQris ? (
                        <>
                          <span className="font-semibold text-slate-900">Kebaca: </span>
                          {decodeDetectedQr.merchantName || 'Toko'}
                          {decodeDetectedQr.merchantCity ? ` · ${decodeDetectedQr.merchantCity}` : ''}
                        </>
                      ) : (
                        <>
                          <span className="font-semibold text-slate-900">Isi QR: </span>
                          <span className="font-mono break-all">{decodeDetectedQr.suggestedLabel}</span>
                        </>
                      )}
                    </div>
                  )}
                  {decodeInspecting ? (
                    <div className="text-xs rounded-lg px-3 py-2 border border-slate-200 bg-slate-50 text-slate-600">
                      Lagi ngecek QRIS...
                    </div>
                  ) : effectiveReport ? (
                    <div
                      className={`text-xs rounded-lg px-3 py-2.5 border flex items-start gap-2 font-medium ${
                        effectiveReport.verdict === 'VERIFIED_DUALQR'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : effectiveReport.verdict === 'VERIFIED_INFO_QR'
                            ? 'bg-blue-50 border-blue-200 text-blue-900'
                            : effectiveReport.verdict === 'VALID_STANDARD_QRIS'
                              ? 'bg-amber-50 border-amber-300 text-amber-950'
                              : effectiveReport.verdict === 'UNREADABLE_QR'
                                ? 'bg-slate-100 border-slate-300 text-slate-800'
                                : 'bg-red-50 border-red-300 text-red-900'
                      }`}
                    >
                      {effectiveReport.verdict === 'VERIFIED_DUALQR' ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : effectiveReport.verdict === 'VERIFIED_INFO_QR' ? (
                        <QrCode className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                      ) : effectiveReport.verdict === 'VALID_STANDARD_QRIS' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      ) : effectiveReport.verdict === 'UNREADABLE_QR' ? (
                        <AlertCircle className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <span>{effectiveReport.stage4.headline}</span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDropFile}
                  onClick={() => decodeInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') decodeInputRef.current?.click();
                  }}
                  className={`w-full py-10 px-4 border border-dashed rounded-lg text-center transition-colors cursor-pointer ${
                    dragOver
                      ? 'border-blue-600 bg-blue-50/60'
                      : 'border-slate-300 hover:border-blue-500 hover:bg-blue-50/30'
                  }`}
                >
                  <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-800">
                    Taruh foto QRIS yang mau dicek
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Cek lengkap 2 lapis (format QRIS + segel PNG DualQR) tanpa password
                  </p>
                </div>
              )}

              {/* Optional Store Name Check to catch valid-EMVCo scammer QRIS stickers */}
              <div className="pt-2 space-y-1.5">
                <label
                  htmlFor="expected-store-input"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Lagi jajan di toko apa?{' '}
                  <span className="font-normal text-slate-500">(opsional)</span>
                </label>
                <div className="relative">
                  <input
                    id="expected-store-input"
                    type="text"
                    value={expectedStoreName}
                    onChange={(e) => setExpectedStoreName(e.target.value)}
                    placeholder="Ketik nama tokonya, misal: Kopi Kenangan"
                    className="w-full px-3 py-2 pr-8 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 placeholder:text-slate-400"
                  />
                  {expectedStoreName && (
                    <button
                      type="button"
                      onClick={() => setExpectedStoreName('')}
                      aria-label="Hapus nama toko"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Biar kalau stikernya ditukar rekening penipu, langsung ketahuan merah!
                </p>
              </div>
            </div>

            {/* Integrated Quick-Check List of Recently Sealed QRs from Buat DualQR */}
            {sealedRegistry.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Baru Dibuat di Buat DualQR ({sealedRegistry.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => decodeInputRef.current?.click()}
                    className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Upload Foto Lain
                  </button>
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden bg-slate-50/60">
                  {sealedRegistry.map((item) => {
                    const isActive = decodeImg?.dataUrl === item.info.dataUrl;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void runFourStageVerification(item.info)}
                        className={`w-full px-3 py-2 text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                          isActive ? 'bg-blue-50/90' : 'hover:bg-white'
                        }`}
                      >
                        <img
                          src={item.info.dataUrl}
                          alt={item.label}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 object-contain rounded border border-slate-200 bg-white shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-slate-900 truncate">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                            {item.accessMode === 'public-auto' ? 'Segel Resmi' : 'Tes Palsu'} ·{' '}
                            {formatTimestampId(item.createdAt)}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                            isActive ? 'text-blue-700' : 'text-slate-500'
                          }`}
                        >
                          {isActive ? 'Lagi dibuka' : 'Cek'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Optional Admin Custom-Key Disclosure ONLY when Stage 2 fails */}
            {decodeImg && verificationReport?.verdict === 'CORRUPTED_OR_INVALID_KEY' && !decodeInspecting && (
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <button
                  type="button"
                  onClick={() => setShowCustomKeyPanel((prev) => !prev)}
                  className="w-full flex items-center justify-between text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    Mau coba buka pakai password tes?
                  </span>
                  {showCustomKeyPanel ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {showCustomKeyPanel && (
                  <div className="space-y-3 pt-1">
                    <CipherPasswordFields
                      password={decodePassword}
                      onPasswordChange={setDecodePassword}
                      showCipherToggle={false}
                      passwordLabel="Password Tes"
                      passwordPlaceholder="Masukin password yang tadi dipakai"
                    />

                    {decodeError && (
                      <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{decodeError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={decodeBusy}
                      className="w-full py-2 px-4 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                    >
                      {decodeBusy ? 'Lagi nyoba buka...' : 'Coba Buka'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </form>

          {/* RIGHT: Hybrid Verification Verdict & Evidence */}
          <div className="lg:col-span-7">
            {decodeImg && decodeInspecting ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-900">Sebentar ya, lagi dicek...</p>
                <p className="text-xs text-slate-500">
                  Lagi ngecek format QRIS resmi sama segel DualQR-nya.
                </p>
              </div>
            ) : effectiveReport ? (
              <div
                className={`bg-white rounded-xl overflow-hidden ${
                  effectiveReport.verdict === 'VERIFIED_DUALQR'
                    ? 'border-2 border-emerald-400'
                    : effectiveReport.verdict === 'VERIFIED_INFO_QR'
                      ? 'border-2 border-blue-400'
                      : effectiveReport.verdict === 'VALID_STANDARD_QRIS'
                        ? 'border-2 border-amber-400'
                        : effectiveReport.verdict === 'UNREADABLE_QR'
                          ? 'border-2 border-slate-300'
                          : 'border-2 border-red-400'
                }`}
              >
                {/* Verdict Banner */}
                <div
                  className={`px-5 py-5 flex flex-wrap items-start justify-between gap-3 ${
                    effectiveReport.verdict === 'VERIFIED_DUALQR'
                      ? 'bg-emerald-50 text-emerald-950'
                      : effectiveReport.verdict === 'VERIFIED_INFO_QR'
                        ? 'bg-blue-50 text-blue-950'
                        : effectiveReport.verdict === 'VALID_STANDARD_QRIS'
                          ? 'bg-amber-50 text-amber-950'
                          : effectiveReport.verdict === 'UNREADABLE_QR'
                            ? 'bg-slate-100 text-slate-900'
                            : 'bg-red-50 text-red-950'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`w-11 h-11 rounded-full bg-white flex items-center justify-center shrink-0 ${
                        effectiveReport.verdict === 'VERIFIED_DUALQR'
                          ? 'text-emerald-700'
                          : effectiveReport.verdict === 'VERIFIED_INFO_QR'
                            ? 'text-blue-700'
                            : effectiveReport.verdict === 'VALID_STANDARD_QRIS'
                              ? 'text-amber-700'
                              : effectiveReport.verdict === 'UNREADABLE_QR'
                                ? 'text-slate-700'
                                : 'text-red-700'
                      }`}
                    >
                      {effectiveReport.verdict === 'VERIFIED_DUALQR' ? (
                        <ShieldCheck className="w-5 h-5" />
                      ) : effectiveReport.verdict === 'VERIFIED_INFO_QR' ? (
                        <QrCode className="w-5 h-5" />
                      ) : effectiveReport.verdict === 'VALID_STANDARD_QRIS' ? (
                        <AlertTriangle className="w-5 h-5" />
                      ) : effectiveReport.verdict === 'UNREADABLE_QR' ? (
                        <AlertCircle className="w-5 h-5" />
                      ) : (
                        <ShieldAlert className="w-5 h-5" />
                      )}
                    </span>
                    <div>
                      <div className="text-xs font-bold tracking-wide text-slate-600">
                        {effectiveReport.verdict === 'VERIFIED_DUALQR'
                          ? 'TERVERIFIKASI · ASLI & BERSEGEL'
                          : effectiveReport.verdict === 'VERIFIED_INFO_QR'
                            ? 'QR INFO BERSEGEL · BUKAN BUAT BAYAR'
                            : effectiveReport.verdict === 'VALID_STANDARD_QRIS'
                              ? 'PERLU DICEK · BELUM ADA SEGEL'
                              : effectiveReport.verdict === 'UNREADABLE_QR'
                                ? 'BELUM TERBACA'
                                : effectiveReport.verdict === 'MERCHANT_MISMATCH'
                                  ? 'HATI-HATI · NAMA TOKO BEDA'
                                  : effectiveReport.verdict === 'TAMPERED_QR'
                                    ? 'HATI-HATI · QR SUDAH BERUBAH'
                                    : effectiveReport.verdict === 'CORRUPTED_OR_INVALID_KEY'
                                      ? 'HATI-HATI · SEGEL BERMASALAH'
                                      : 'HATI-HATI · BUKAN QRIS RESMI'}
                      </div>
                      <h2
                        className={`text-xl sm:text-2xl font-bold tracking-tight leading-tight mt-1 ${
                          effectiveReport.verdict === 'VALID_STANDARD_QRIS'
                            ? 'text-amber-950'
                            : effectiveReport.verdict === 'VERIFIED_DUALQR'
                              ? 'text-emerald-950'
                              : effectiveReport.verdict === 'VERIFIED_INFO_QR'
                                ? 'text-blue-950'
                                : effectiveReport.verdict === 'UNREADABLE_QR'
                                  ? 'text-slate-900'
                                  : 'text-red-950'
                        }`}
                      >
                        {effectiveReport.stage4.headline}
                      </h2>
                      <p className="text-sm mt-2 leading-relaxed text-slate-700">
                        {effectiveReport.stage4.detail}
                      </p>
                    </div>
                  </div>

                  {(effectiveReport.verdict === 'VERIFIED_DUALQR' ||
                    effectiveReport.verdict === 'VERIFIED_INFO_QR') &&
                    decodedSecret && (
                    <button
                      type="button"
                      onClick={copySecret}
                      className="min-h-11 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copied ? 'Udah disalin' : 'Salin Info'}
                    </button>
                  )}
                </div>

                {/* Merchant Mismatch Evidence Comparison */}
                {effectiveReport.verdict === 'MERCHANT_MISMATCH' && (
                  <div className="p-5 space-y-4 bg-red-50/70 border-b border-red-200 text-xs">
                    <div className="font-semibold text-red-900">
                      Nama Toko yang Kamu Cari Beda sama Penerima di QRIS Ini
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
                        <div className="text-slate-500">Toko yang Kamu Cari</div>
                        <div className="text-sm font-semibold text-slate-900 break-words">
                          {expectedStoreName.trim()}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-white border-2 border-red-300 space-y-1">
                        <div className="text-red-700 font-semibold">Uang di QRIS Ini Masuk ke</div>
                        <div className="text-sm font-bold text-red-900 break-words">
                          {actualReceiverName}
                        </div>
                        {decodeDetectedQr?.merchantCity && (
                          <div className="text-[11px] text-red-700">
                            Kota: {decodeDetectedQr.merchantCity}
                            {decodeDetectedQr.nmid ? ` · NMID ${decodeDetectedQr.nmid}` : ''}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Detail Pengecekan */}
                <div id="verification-details" className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 scroll-mt-24">
                  <div className="text-xs font-semibold text-slate-800 mb-3">
                    Ringkasan Cek
                  </div>
                  <ol className="divide-y divide-slate-200/80 text-xs">
                    {/* Langkah 1: Validasi EMVCo & CRC-16 */}
                    <li className="py-2.5 first:pt-0 flex items-start gap-2.5">
                      {effectiveReport.emvLayer.status === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : effectiveReport.emvLayer.status === 'info' ? (
                        <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            1. Cek Asli Nggaknya QRIS
                          </span>
                          <span
                            className={`font-medium ${
                              effectiveReport.emvLayer.status === 'pass'
                                ? 'text-emerald-700'
                                : effectiveReport.emvLayer.status === 'info'
                                  ? 'text-blue-700'
                                  : 'text-red-700'
                            }`}
                          >
                            {effectiveReport.emvLayer.label}
                          </span>
                        </div>
                        <p className="text-slate-600 mt-0.5 leading-relaxed">
                          {effectiveReport.emvLayer.detail}
                        </p>
                      </div>
                    </li>

                    {/* Langkah 2: Deteksi Segel */}
                    <li className="py-2.5 flex items-start gap-2.5">
                      {effectiveReport.stage1.status === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : effectiveReport.stage1.status === 'info' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            2. Cek Ada Segel DualQR
                          </span>
                          <span
                            className={`font-medium ${
                              effectiveReport.stage1.status === 'pass'
                                ? 'text-emerald-700'
                                : effectiveReport.stage1.status === 'info'
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                            }`}
                          >
                            {effectiveReport.stage1.status === 'pass'
                              ? 'Ada segel'
                              : effectiveReport.stage1.status === 'info'
                                ? 'Belum disegel'
                                : 'Nggak ada'}
                          </span>
                        </div>
                        <p className="text-slate-600 mt-0.5 leading-relaxed">
                          {effectiveReport.stage1.detail}
                        </p>
                      </div>
                    </li>

                    {/* Langkah 3: Keaslian Segel */}
                    <li className="py-2.5 flex items-start gap-2.5">
                      {effectiveReport.stage2.status === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : effectiveReport.stage2.status === 'fail' ? (
                        <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      ) : (
                        <span className="w-4 h-4 flex items-center justify-center text-slate-400 font-mono shrink-0 mt-0.5">
                          —
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`font-semibold ${
                              effectiveReport.stage2.status === 'skipped'
                                ? 'text-slate-400'
                                : 'text-slate-900'
                            }`}
                          >
                            3. Cek Keutuhan Segel
                          </span>
                          <span
                            className={`font-medium ${
                              effectiveReport.stage2.status === 'pass'
                                ? 'text-emerald-700'
                                : effectiveReport.stage2.status === 'fail'
                                  ? 'text-red-700'
                                  : 'text-slate-400'
                            }`}
                          >
                            {effectiveReport.stage2.status === 'pass'
                              ? 'Utuh & Ori'
                              : effectiveReport.stage2.status === 'fail'
                                ? 'Rusak / Palsu'
                                : '—'}
                          </span>
                        </div>
                        <p
                          className={`mt-0.5 leading-relaxed ${
                            effectiveReport.stage2.status === 'skipped'
                              ? 'text-slate-400'
                              : 'text-slate-600'
                          }`}
                        >
                          {effectiveReport.stage2.detail}
                        </p>
                      </div>
                    </li>

                    {/* Langkah 4: Cocokin QR & Segel */}
                    <li className="pt-2.5 flex items-start gap-2.5">
                      {effectiveReport.stage3.status === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : effectiveReport.stage3.status === 'fail' ? (
                        <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      ) : (
                        <span className="w-4 h-4 flex items-center justify-center text-slate-400 font-mono shrink-0 mt-0.5">
                          —
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`font-semibold ${
                              effectiveReport.stage3.status === 'skipped'
                                ? 'text-slate-400'
                                : 'text-slate-900'
                            }`}
                          >
                            4. Cocokin QR sama Segelnya
                          </span>
                          <span
                            className={`font-medium ${
                              effectiveReport.stage3.status === 'pass'
                                ? 'text-emerald-700'
                                : effectiveReport.stage3.status === 'fail'
                                  ? 'text-red-700'
                                  : 'text-slate-400'
                            }`}
                          >
                            {effectiveReport.stage3.status === 'pass'
                              ? 'Cocok'
                              : effectiveReport.stage3.status === 'fail'
                                ? 'Nggak cocok'
                                : '—'}
                          </span>
                        </div>
                        <p
                          className={`mt-0.5 leading-relaxed ${
                            effectiveReport.stage3.status === 'skipped'
                              ? 'text-slate-400'
                              : 'text-slate-600'
                          }`}
                        >
                          {effectiveReport.stage3.detail}
                        </p>
                      </div>
                    </li>
                  </ol>
                </div>

                {/* Standard Valid QRIS Details (Amber Warning — Unsealed) */}
                {effectiveReport.verdict === 'VALID_STANDARD_QRIS' && decodeDetectedQr && decodeImg && (
                  <div className="p-5 space-y-4">
                    <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 space-y-1">
                      <div className="text-xs font-semibold text-amber-900">
                        Pastikan uangnya beneran masuk ke toko ini:
                      </div>
                      <div className="text-base font-bold text-slate-950">
                        {decodeDetectedQr.merchantName || 'Nama toko tidak terbaca'}
                      </div>
                      <div className="text-xs text-amber-900/90">
                        Kalau nama di atas beda sama nama toko tempat kamu jajan, jangan dibayar!
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div>
                        <div className="text-slate-500">Kota</div>
                        <div className="text-sm font-medium text-slate-900 mt-0.5">
                          {decodeDetectedQr.merchantCity || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Aplikasi / Bank</div>
                        <div className="text-sm font-medium text-slate-900 mt-0.5">
                          {decodeDetectedQr.emvValidation.acquirerName || decodeDetectedQr.acquirer || 'QRIS Nasional'}
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <div className="text-slate-500">NMID &amp; Tipe</div>
                        <div className="text-sm font-mono tabular-nums text-slate-800 mt-0.5 break-all">
                          {decodeDetectedQr.nmid || '—'}
                          {decodeDetectedQr.emvValidation.qrisType
                            ? ` · ${decodeDetectedQr.emvValidation.qrisType}`
                            : ''}
                        </div>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="text-slate-600 leading-relaxed">
                        <span className="font-semibold text-slate-900">Ini QRIS tokomu? </span>
                        Yuk pasang segel DualQR biar langsung tampil hijau aman dan nggak bisa ditimpa orang.
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSourceMode('qris-image');
                          setUploadedQrImg(decodeImg);
                          setDetectedUploadQr(decodeDetectedQr);
                          setUploadAlreadyHasStego(false);
                          setQrImageLabel(decodeDetectedQr.merchantName || '');
                          setSecretMessage(decodeDetectedQr.suggestedSecretTemplate);
                          setEncodeResult(null);
                          onTabChange('encode');
                        }}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        Pasang Segel
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Invalid / Fake QRIS Evidence */}
                {effectiveReport.verdict === 'INVALID_OR_FAKE_QRIS' && decodeDetectedQr && (
                  <div className="p-5 bg-red-50/40 text-xs space-y-2">
                    <div className="font-semibold text-red-900">Isi QR yang Kebaca</div>
                    <div className="p-3 rounded-lg bg-white border border-red-200 font-mono text-red-900 break-all">
                      {decodeDetectedQr.rawText}
                    </div>
                  </div>
                )}

                {/* Tampered QR Evidence Comparison */}
                {effectiveReport.verdict === 'TAMPERED_QR' && decodedSecret?.parsed && (
                  <div className="p-5 space-y-4 bg-red-50/40 text-xs">
                    <div className="font-semibold text-red-900">
                      Beda antara QR di Foto vs. Segel Aslinya
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <div className="text-slate-500">Toko Asli di Segel</div>
                        <div className="font-semibold text-slate-900 break-all">
                          {decodedSecret.parsed.publicText}
                        </div>
                        {effectiveReport.stage3.sealedHash && (
                          <div className="font-mono text-[11px] text-slate-600 tabular-nums break-all">
                            Kode asli: {effectiveReport.stage3.sealedHash.slice(0, 24).toUpperCase()}...
                          </div>
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="text-red-700 font-medium">QR yang Ada di Foto Ini</div>
                        <div className="font-semibold text-red-900 break-all">
                          {effectiveReport.stage3.visualLabel || 'QR nggak kebaca / udah berubah'}
                        </div>
                        <div className="font-mono text-[11px] text-red-700 tabular-nums break-all">
                          {effectiveReport.stage3.visualHash
                            ? `Kode di foto: ${effectiveReport.stage3.visualHash.slice(0, 24).toUpperCase()}...`
                            : 'Kode di foto: Nggak ketemu'}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Verified DualQR Full Certificate Details */}
                {(effectiveReport.verdict === 'VERIFIED_DUALQR' ||
                  effectiveReport.verdict === 'VERIFIED_INFO_QR') &&
                  decodedSecret && (
                  <div className="p-5 space-y-4">
                    {decodedSecret.parsed ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <div className="text-xs text-slate-500">
                              {effectiveReport.verdict === 'VERIFIED_DUALQR' ? 'Nama Toko' : 'Tujuan QR'}
                            </div>
                            <div className="text-sm font-semibold text-slate-900 mt-1 break-all">
                              {decodedSecret.parsed.publicText}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-slate-500">Waktu Disegel</div>
                            <div className="text-sm font-mono tabular-nums text-slate-800 mt-1">
                              {formatTimestampId(decodedSecret.parsed.createdAt)}
                            </div>
                          </div>
                        </div>

                        {decodeDetectedQr?.emvValidation.isValidStandardQris && (
                          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div>
                              <span className="text-slate-500">Aplikasi / Bank: </span>
                              <span className="font-medium text-slate-900">
                                {decodeDetectedQr.emvValidation.acquirerName || decodeDetectedQr.acquirer || 'QRIS Nasional'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500">NMID &amp; CRC: </span>
                              <span className="font-mono tabular-nums text-slate-800">
                                {decodeDetectedQr.nmid || '—'} · {decodeDetectedQr.emvValidation.declaredCrc}
                              </span>
                            </div>
                          </div>
                        )}

                        <div className="pt-4 border-t border-slate-100">
                          <div className="text-xs font-semibold text-blue-700">
                            Info dari Pemilik Toko
                          </div>
                          <div className="mt-2 p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 whitespace-pre-wrap leading-relaxed">
                            {decodedSecret.parsed.secretMessage}
                          </div>
                        </div>

                        <div className="pt-4 border-t border-slate-100 space-y-1.5 text-xs text-slate-500">
                          {decodedSecret.parsed.qrRawHash && (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span>Kode Unik QR (SHA-256)</span>
                              <span className="font-mono tabular-nums text-emerald-700">
                                {decodedSecret.parsed.qrRawHash.slice(0, 24).toUpperCase()}...
                              </span>
                            </div>
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>Kode Bukti Segel</span>
                            <span className="font-mono tabular-nums text-slate-700">
                              {decodedSecret.fingerprint} · {decodedSecret.packetBytes.toLocaleString('id-ID')} B
                            </span>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 whitespace-pre-wrap">
                        {decodedSecret.rawText}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-4 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => decodeInputRef.current?.click()}
                        className="min-h-11 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
                      >
                        Cek QRIS lain
                      </button>
                      <a
                        href="#verification-details"
                        className="min-h-11 px-4 py-2.5 text-sm font-semibold text-blue-700 bg-white border border-blue-700 hover:bg-blue-50 rounded-lg transition-colors flex items-center justify-center"
                      >
                        Lihat detail teknis
                      </a>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl p-7 space-y-5">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Cara baca hasil cek
                    </h2>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Scan lewat kamera atau upload gambar QRIS di sebelah kiri. Hasilnya langsung muncul otomatis.
                    </p>
                  </div>
                </div>

                <ol className="divide-y divide-slate-100 border-t border-slate-100 text-xs">
                  <li className="py-3 flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-emerald-800">Hijau: Aman buat bayar</div>
                      <p className="text-slate-600 mt-0.5">
                        QRIS resmi, punya segel DualQR yang asli, dan datanya cocok.
                      </p>
                    </div>
                  </li>
                  <li className="py-3 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-amber-800">Kuning: Cek nama penerima dulu</div>
                      <p className="text-slate-600 mt-0.5">
                        QRIS resmi dari bank, tapi belum ada segel DualQR. Pastikan nama penerimanya sama dengan toko tempat kamu belanja.
                      </p>
                    </div>
                  </li>
                  <li className="pt-3 flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-red-800">Merah: Jangan bayar dulu</div>
                      <p className="text-slate-600 mt-0.5">
                        Muncul kalau QR berisi link web, formatnya rusak, segelnya bermasalah, atau nama penerimanya beda sama toko tujuanmu.
                      </p>
                    </div>
                  </li>
                </ol>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
