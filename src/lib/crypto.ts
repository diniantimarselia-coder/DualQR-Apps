/**
 * Cryptographic & Stego Packet Engine
 * Supports AES-256-GCM (Web Crypto PBKDF2-SHA256) and XOR-SHA256 stream cipher with integrity MAC.
 */

export type CipherMode = 'aes-gcm' | 'xor-sha256';
export type StegoModuleId = 1 | 2 | 3 | 4;

export const MODULE_NAMES: Record<StegoModuleId, string> = {
  1: 'VeriMark',
  2: 'DualQR',
  3: 'SafeVault',
  4: 'AudioCloak',
};

const MAGIC_DUALQR = new Uint8Array([0x44, 0x55, 0x41, 0x4c, 0x51, 0x52]); // "DUALQR"
const MAGIC_LEGACY_STEG = new Uint8Array([0x53, 0x54, 0x45, 0x47]); // "STEG" (legacy v1)
const FORMAT_VERSION_V2 = 2;
const FORMAT_VERSION_V1 = 1;
export const PACKET_HEADER_BYTES = 14;
export const CRYPTO_OVERHEAD_BYTES = 58; // Conservative overhead reserve for UI capacity meter
export const SYSTEM_MASTER_KEY = 'DUALQR-OFFICIAL-MASTER-KEY-2026::AES256GCM';
export const MERCHANT_DEMO_PIN = 'DUALQR-RESMI-2026';

export function isOfficialMerchantKey(input: string): boolean {
  const trimmed = input.trim();
  return trimmed.toUpperCase() === MERCHANT_DEMO_PIN || trimmed === SYSTEM_MASTER_KEY;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const buffer = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return new Uint8Array(buffer);
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await sha256(textEncoder.encode(text));
  return Array.from(digest)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function xorKeystream(password: string, salt: Uint8Array, length: number): Promise<Uint8Array> {
  const passBytes = textEncoder.encode(password);
  const output = new Uint8Array(length);
  const counterBytes = new Uint8Array(4);
  const counterView = new DataView(counterBytes.buffer);

  let offset = 0;
  let blockIndex = 0;
  while (offset < length) {
    counterView.setUint32(0, blockIndex, false);
    const block = await sha256(concatBytes(passBytes, salt, counterBytes));
    const take = Math.min(block.length, length - offset);
    output.set(block.subarray(0, take), offset);
    offset += take;
    blockIndex++;
  }
  return output;
}

export async function encryptPayloadToPacket(
  plaintext: string,
  password: string,
  moduleId: StegoModuleId,
  cipherMode: CipherMode
): Promise<Uint8Array> {
  if (!password.trim()) {
    throw new Error('Kunci enkripsi wajib diisi sebelum menyegel QR.');
  }

  const plainBytes = textEncoder.encode(plaintext);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  let body: Uint8Array;
  let cipherCode: number;

  if (cipherMode === 'aes-gcm') {
    cipherCode = 1;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(password, salt);
    const encryptedBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      plainBytes as BufferSource
    );
    body = concatBytes(salt, iv, new Uint8Array(encryptedBuffer));
  } else {
    cipherCode = 2;
    const passBytes = textEncoder.encode(password);
    const macTag = await sha256(concatBytes(passBytes, salt, plainBytes));
    const stream = await xorKeystream(password, salt, plainBytes.length);
    const cipherBytes = new Uint8Array(plainBytes.length);
    for (let i = 0; i < plainBytes.length; i++) {
      cipherBytes[i] = plainBytes[i] ^ stream[i];
    }
    body = concatBytes(salt, macTag, cipherBytes);
  }

  const header = new Uint8Array(PACKET_HEADER_BYTES);
  header.set(MAGIC_DUALQR, 0);
  header[6] = FORMAT_VERSION_V2;
  header[7] = moduleId;
  header[8] = cipherCode;
  header[9] = 0;
  const view = new DataView(header.buffer);
  view.setUint32(10, body.length, false);

  return concatBytes(header, body);
}

export interface DecodedPacketHeader {
  magicLabel: 'DUALQR' | 'STEG';
  headerLength: number;
  version: number;
  moduleId: StegoModuleId;
  cipherMode: CipherMode;
  bodyLength: number;
}

export function parsePacketHeader(headerBytes: Uint8Array): DecodedPacketHeader | null {
  if (headerBytes.length >= PACKET_HEADER_BYTES) {
    let matchesDualQr = true;
    for (let i = 0; i < MAGIC_DUALQR.length; i++) {
      if (headerBytes[i] !== MAGIC_DUALQR[i]) {
        matchesDualQr = false;
        break;
      }
    }
    if (matchesDualQr) {
      const version = headerBytes[6];
      const moduleId = headerBytes[7] as StegoModuleId;
      const cipherCode = headerBytes[8];
      if (
        version === FORMAT_VERSION_V2 &&
        [1, 2, 3, 4].includes(moduleId) &&
        (cipherCode === 1 || cipherCode === 2)
      ) {
        const view = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength);
        const bodyLength = view.getUint32(10, false);
        return {
          magicLabel: 'DUALQR',
          headerLength: PACKET_HEADER_BYTES,
          version,
          moduleId,
          cipherMode: cipherCode === 1 ? 'aes-gcm' : 'xor-sha256',
          bodyLength,
        };
      }
    }
  }

  // Backwards-compatible legacy v1 "STEG" header (12 bytes)
  if (headerBytes.length >= 12) {
    let matchesLegacy = true;
    for (let i = 0; i < MAGIC_LEGACY_STEG.length; i++) {
      if (headerBytes[i] !== MAGIC_LEGACY_STEG[i]) {
        matchesLegacy = false;
        break;
      }
    }
    if (matchesLegacy) {
      const version = headerBytes[4];
      const moduleId = headerBytes[5] as StegoModuleId;
      const cipherCode = headerBytes[6];
      if (
        version === FORMAT_VERSION_V1 &&
        [1, 2, 3, 4].includes(moduleId) &&
        (cipherCode === 1 || cipherCode === 2)
      ) {
        const view = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength);
        const bodyLength = view.getUint32(8, false);
        return {
          magicLabel: 'STEG',
          headerLength: 12,
          version,
          moduleId,
          cipherMode: cipherCode === 1 ? 'aes-gcm' : 'xor-sha256',
          bodyLength,
        };
      }
    }
  }

  return null;
}

export interface DecryptedPacketResult {
  plaintext: string;
  magicLabel: 'DUALQR' | 'STEG';
  moduleId: StegoModuleId;
  cipherMode: CipherMode;
  packetBytes: number;
}

export async function decryptPacketBody(
  header: DecodedPacketHeader,
  body: Uint8Array,
  password: string
): Promise<DecryptedPacketResult> {
  if (!password.trim()) {
    throw new Error('Kunci dekripsi tidak boleh kosong.');
  }

  if (header.cipherMode === 'aes-gcm') {
    if (body.length < 16 + 12 + 16) {
      throw new Error('Struktur data terenkripsi rusak atau tidak lengkap.');
    }
    const salt = body.subarray(0, 16);
    const iv = body.subarray(16, 28);
    const cipherAndTag = body.subarray(28);
    try {
      const key = await deriveAesKey(password, salt);
      const plainBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        cipherAndTag as BufferSource
      );
      return {
        plaintext: textDecoder.decode(plainBuffer),
        magicLabel: header.magicLabel,
        moduleId: header.moduleId,
        cipherMode: header.cipherMode,
        packetBytes: header.headerLength + body.length,
      };
    } catch {
      throw new Error('Dekripsi & Auth Tag AES-256-GCM gagal (segel rusak, terkompresi, atau disegel dengan kunci tidak resmi).');
    }
  } else {
    if (body.length < 16 + 32) {
      throw new Error('Struktur data terenkripsi XOR rusak atau tidak lengkap.');
    }
    const salt = body.subarray(0, 16);
    const storedMac = body.subarray(16, 48);
    const cipherBytes = body.subarray(48);
    const stream = await xorKeystream(password, salt, cipherBytes.length);
    const plainBytes = new Uint8Array(cipherBytes.length);
    for (let i = 0; i < cipherBytes.length; i++) {
      plainBytes[i] = cipherBytes[i] ^ stream[i];
    }
    const passBytes = textEncoder.encode(password);
    const computedMac = await sha256(concatBytes(passBytes, salt, plainBytes));
    if (!constantTimeEqual(storedMac, computedMac)) {
      throw new Error('Verifikasi integritas segel gagal (kunci tidak cocok atau gambar telah dimodifikasi).');
    }
    return {
      plaintext: textDecoder.decode(plainBytes),
      magicLabel: header.magicLabel,
      moduleId: header.moduleId,
      cipherMode: header.cipherMode,
      packetBytes: header.headerLength + body.length,
    };
  }
}

export function estimateEncryptedByteLength(plaintext: string, cipherMode: CipherMode): number {
  const plainBytes = textEncoder.encode(plaintext).length;
  const overhead = cipherMode === 'aes-gcm' ? 16 + 12 + 16 : 16 + 32;
  return PACKET_HEADER_BYTES + overhead + plainBytes;
}
