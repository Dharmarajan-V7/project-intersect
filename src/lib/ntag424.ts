/**
 * NXP NTAG 424 DNA — Secure Dynamic Messaging (SDM) verification & test vector generator.
 * Implements NXP Application Note AN12196 §4.1 (PICCData decryption, SV2 session MAC key
 * derivation, RFC 4493 AES-CMAC, and odd-indexed 8-byte SDMMAC truncation).
 *
 * SERVER-ONLY: Never import this module or expose SDM keys in client components.
 */
import crypto from 'node:crypto';

const ZERO_IV = Buffer.alloc(16, 0);
const RB_128 = 0x87;

function parseHexKey16(hex: string, label: string): Buffer {
  const cleaned = hex.trim();
  if (!/^[0-9a-fA-F]{32}$/.test(cleaned)) {
    throw new Error(`${label} must be exactly 32 hex characters (16 bytes)`);
  }
  return Buffer.from(cleaned, 'hex');
}

function aes128EcbEncryptBlock(key: Buffer, block: Buffer): Buffer {
  const cipher = crypto.createCipheriv('aes-128-ecb', key, null);
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(block), cipher.final()]);
}

function leftShiftOneBit(input: Buffer): Buffer {
  const out = Buffer.alloc(input.length, 0);
  let overflow = 0;
  for (let i = input.length - 1; i >= 0; i--) {
    const cur = input[i];
    out[i] = ((cur << 1) | overflow) & 0xff;
    overflow = (cur & 0x80) !== 0 ? 1 : 0;
  }
  return out;
}

function xorBlock(a: Buffer, b: Buffer): Buffer {
  const out = Buffer.alloc(16, 0);
  for (let i = 0; i < 16; i++) {
    out[i] = a[i] ^ b[i];
  }
  return out;
}

/**
 * RFC 4493 AES-128-CMAC.
 */
export function aesCmac128(key: Buffer, message: Buffer): Buffer {
  if (key.length !== 16) throw new Error('AES-CMAC key must be 16 bytes');

  const L = aes128EcbEncryptBlock(key, ZERO_IV);
  const K1 = leftShiftOneBit(L);
  if ((L[0] & 0x80) !== 0) K1[15] ^= RB_128;

  const K2 = leftShiftOneBit(K1);
  if ((K1[0] & 0x80) !== 0) K2[15] ^= RB_128;

  const blockCount = message.length === 0 ? 1 : Math.ceil(message.length / 16);
  const lastBlockComplete = message.length > 0 && message.length % 16 === 0;

  let mLast: Buffer;
  if (lastBlockComplete) {
    const last = message.subarray((blockCount - 1) * 16, blockCount * 16);
    mLast = xorBlock(last, K1);
  } else {
    const padded = Buffer.alloc(16, 0);
    const start = (blockCount - 1) * 16;
    message.copy(padded, 0, start);
    padded[message.length - start] = 0x80;
    mLast = xorBlock(padded, K2);
  }

  let x: Buffer = Buffer.alloc(16, 0);
  for (let i = 0; i < blockCount - 1; i++) {
    const block = message.subarray(i * 16, (i + 1) * 16);
    x = aes128EcbEncryptBlock(key, xorBlock(x, block));
  }

  return aes128EcbEncryptBlock(key, xorBlock(x, mLast));
}

/**
 * AN12196 §4.1: Derive Session MAC Key K_SesSDMFileReadMAC using SV2.
 * SV2 = 3C C3 00 01 00 80 || UID (7 bytes) || SDMReadCtr (3 bytes LSB-first)
 */
export function deriveSdmMacSessionKey(
  sdmFileReadKey: Buffer,
  uid: Buffer,
  readCounterBytesLe: Buffer
): Buffer {
  if (uid.length !== 7) throw new Error('UID must be 7 bytes');
  if (readCounterBytesLe.length !== 3) throw new Error('SDMReadCtr must be 3 bytes');

  const sv2 = Buffer.concat([
    Buffer.from([0x3c, 0xc3, 0x00, 0x01, 0x00, 0x80]),
    uid,
    readCounterBytesLe,
  ]);
  return aesCmac128(sdmFileReadKey, sv2);
}

/**
 * AN12196 truncation: take odd-indexed bytes (0-based indices 1,3,5,7,9,11,13,15).
 */
export function truncateSdmMac(fullMac16: Buffer): Buffer {
  if (fullMac16.length !== 16) throw new Error('Full CMAC must be 16 bytes');
  return Buffer.from([
    fullMac16[1],
    fullMac16[3],
    fullMac16[5],
    fullMac16[7],
    fullMac16[9],
    fullMac16[11],
    fullMac16[13],
    fullMac16[15],
  ]);
}

export interface SdmServerKeys {
  metaReadKeyHex: string;
  fileReadKeyHex: string;
}

export function getSdmServerKeysFromEnv(): SdmServerKeys | null {
  const metaReadKeyHex = process.env.SDM_META_READ_KEY;
  const fileReadKeyHex = process.env.SDM_FILE_READ_KEY;
  if (!metaReadKeyHex || !fileReadKeyHex) return null;
  return { metaReadKeyHex, fileReadKeyHex };
}

export type SdmVerifyResult =
  | {
      ok: true;
      uidHex: string;
      readCounter: number;
      piccDataTag: number;
    }
  | {
      ok: false;
      reason: 'malformed_params' | 'invalid_picc_tag' | 'bad_signature' | 'missing_keys';
    };

/**
 * Verifies an NTAG 424 DNA SDM tap link (picc_data + cmac) per AN12196.
 * Returns decoded UID (14 uppercase hex chars) and 24-bit monotonic read counter.
 */
export function verifySdmTap(params: {
  piccDataHex: string;
  cmacHex: string;
  keys: SdmServerKeys | null;
  macInput?: Buffer;
}): SdmVerifyResult {
  const { piccDataHex, cmacHex, keys, macInput = Buffer.alloc(0) } = params;
  if (!keys) return { ok: false, reason: 'missing_keys' };

  const dClean = piccDataHex.trim();
  const mClean = cmacHex.trim();
  if (!/^[0-9a-fA-F]{32}$/.test(dClean) || !/^[0-9a-fA-F]{16}$/.test(mClean)) {
    return { ok: false, reason: 'malformed_params' };
  }

  let metaKey: Buffer;
  let fileKey: Buffer;
  try {
    metaKey = parseHexKey16(keys.metaReadKeyHex, 'SDM_META_READ_KEY');
    fileKey = parseHexKey16(keys.fileReadKeyHex, 'SDM_FILE_READ_KEY');
  } catch {
    return { ok: false, reason: 'missing_keys' };
  }

  // Decrypt 16-byte PICCData with AES-128-CBC (zero IV, no padding)
  const encPicc = Buffer.from(dClean, 'hex');
  const decipher = crypto.createDecipheriv('aes-128-cbc', metaKey, ZERO_IV);
  decipher.setAutoPadding(false);
  const plainPicc = Buffer.concat([decipher.update(encPicc), decipher.final()]);

  const piccDataTag = plainPicc[0];
  // 0xC7 = UID mirrored (bit 7) + ReadCtr mirrored (bit 6) + 7-byte UID length (0x07)
  if (piccDataTag !== 0xc7) {
    return { ok: false, reason: 'invalid_picc_tag' };
  }

  const uid = plainPicc.subarray(1, 8);
  const ctrLe = plainPicc.subarray(8, 11);
  const readCounter = ctrLe[0] | (ctrLe[1] << 8) | (ctrLe[2] << 16);

  const sessionMacKey = deriveSdmMacSessionKey(fileKey, uid, ctrLe);
  const expectedFullMac = aesCmac128(sessionMacKey, macInput);
  const expectedTruncMac = truncateSdmMac(expectedFullMac);
  const providedMac = Buffer.from(mClean, 'hex');

  if (!crypto.timingSafeEqual(expectedTruncMac, providedMac)) {
    return { ok: false, reason: 'bad_signature' };
  }

  return {
    ok: true,
    uidHex: uid.toString('hex').toUpperCase(),
    readCounter,
    piccDataTag,
  };
}

/**
 * Generates an AN12196-compliant signed SDM query string (picc_data + cmac)
 * for unit tests and the development-only tap simulator.
 */
export function signSimulatedSdmTap(params: {
  uidHex: string;
  readCounter: number;
  keys: SdmServerKeys;
  macInput?: Buffer;
}): { piccDataHex: string; cmacHex: string; queryString: string } {
  const uidClean = params.uidHex.trim();
  if (!/^[0-9a-fA-F]{14}$/.test(uidClean)) {
    throw new Error('UID must be exactly 14 hex characters (7 bytes)');
  }
  if (!Number.isInteger(params.readCounter) || params.readCounter < 0 || params.readCounter > 0xffffff) {
    throw new Error('readCounter must be an integer between 0 and 16777215');
  }

  const metaKey = parseHexKey16(params.keys.metaReadKeyHex, 'SDM_META_READ_KEY');
  const fileKey = parseHexKey16(params.keys.fileReadKeyHex, 'SDM_FILE_READ_KEY');

  const uid = Buffer.from(uidClean, 'hex');
  const ctrLe = Buffer.from([
    params.readCounter & 0xff,
    (params.readCounter >> 8) & 0xff,
    (params.readCounter >> 16) & 0xff,
  ]);
  const plainPicc = Buffer.concat([
    Buffer.from([0xc7]),
    uid,
    ctrLe,
    crypto.randomBytes(5),
  ]);

  const cipher = crypto.createCipheriv('aes-128-cbc', metaKey, ZERO_IV);
  cipher.setAutoPadding(false);
  const encPicc = Buffer.concat([cipher.update(plainPicc), cipher.final()]);

  const sessionMacKey = deriveSdmMacSessionKey(fileKey, uid, ctrLe);
  const fullMac = aesCmac128(sessionMacKey, params.macInput ?? Buffer.alloc(0));
  const truncMac = truncateSdmMac(fullMac);

  const piccDataHex = encPicc.toString('hex').toUpperCase();
  const cmacHex = truncMac.toString('hex').toUpperCase();

  return {
    piccDataHex,
    cmacHex,
    queryString: `picc_data=${piccDataHex}&cmac=${cmacHex}`,
  };
}
