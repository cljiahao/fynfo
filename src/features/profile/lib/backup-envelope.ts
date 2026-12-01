import {
  BACKUP_ITERATIONS,
  BACKUP_IV_BYTES,
  BACKUP_MAX_ITERATIONS,
  BACKUP_SALT_BYTES,
  KEY_LEN_BYTES,
} from '@/lib/crypto-constants';
import type { ExportEnvelope } from './export-data';

export const BACKUP_VERSION = 1;
export const BACKUP_AAD = 'fynfo-backup-v1';
export const BACKUP_MIN_PASSPHRASE_LENGTH = 12;

export interface BackupFile {
  v: number;
  app: 'fynfo';
  kdf: { alg: 'PBKDF2-SHA256'; iter: number; salt: string };
  cipher: { alg: 'AES-256-GCM'; iv: string };
  aad: string;
  ct: string;
}

export type BackupErrorCode =
  | 'unsupported-version'
  | 'invalid-file'
  | 'decrypt';

const MESSAGES: Record<BackupErrorCode, string> = {
  'unsupported-version': 'This backup was made by a newer version of Fynfo.',
  'invalid-file': 'This is not a Fynfo backup file.',
  // One message for wrong passphrase and tampering so neither is distinguishable.
  decrypt: 'Could not decrypt the backup. Check the passphrase and the file.',
};

export class BackupError extends Error {
  constructor(readonly code: BackupErrorCode) {
    super(MESSAGES[code]);
    this.name = 'BackupError';
  }
}

function toBase64(bytes: Uint8Array): string {
  // Chunked so large payloads do not overflow the call stack or go quadratic.
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK)
    parts.push(
      String.fromCharCode.apply(
        null,
        bytes.subarray(i, i + CHUNK) as unknown as number[]
      )
    );
  return btoa(parts.join(''));
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    // NFC so composed and decomposed forms of the same typed text derive one key.
    new TextEncoder().encode(passphrase.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: KEY_LEN_BYTES * 8 },
    false,
    ['encrypt', 'decrypt']
  );
}

/** Seals the export under a passphrase with a fresh salt and IV per file. */
export async function sealBackup(
  data: ExportEnvelope,
  passphrase: string
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(BACKUP_SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(BACKUP_IV_BYTES));
  const key = await deriveKey(passphrase, salt, BACKUP_ITERATIONS);
  const ct = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: new TextEncoder().encode(BACKUP_AAD),
    },
    key,
    new TextEncoder().encode(JSON.stringify(data))
  );
  const file: BackupFile = {
    v: BACKUP_VERSION,
    app: 'fynfo',
    kdf: {
      alg: 'PBKDF2-SHA256',
      iter: BACKUP_ITERATIONS,
      salt: toBase64(salt),
    },
    cipher: { alg: 'AES-256-GCM', iv: toBase64(iv) },
    aad: BACKUP_AAD,
    ct: toBase64(new Uint8Array(ct)),
  };
  return JSON.stringify(file);
}

function parseFile(fileText: string): BackupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(fileText);
  } catch {
    throw new BackupError('invalid-file');
  }
  if (typeof raw !== 'object' || raw === null)
    throw new BackupError('invalid-file');
  const f = raw as Record<string, unknown>;
  if (f.app !== 'fynfo' || typeof f.v !== 'number')
    throw new BackupError('invalid-file');
  if (f.v !== BACKUP_VERSION) throw new BackupError('unsupported-version');
  const kdf = f.kdf as Record<string, unknown> | null;
  const cipher = f.cipher as Record<string, unknown> | null;
  if (
    !kdf ||
    !cipher ||
    kdf.alg !== 'PBKDF2-SHA256' ||
    cipher.alg !== 'AES-256-GCM' ||
    !Number.isInteger(kdf.iter) ||
    (kdf.iter as number) < BACKUP_ITERATIONS ||
    (kdf.iter as number) > BACKUP_MAX_ITERATIONS ||
    typeof kdf.salt !== 'string' ||
    typeof cipher.iv !== 'string' ||
    f.aad !== BACKUP_AAD ||
    typeof f.ct !== 'string'
  )
    throw new BackupError('invalid-file');
  return f as unknown as BackupFile;
}

/** Decrypts a backup file. Any crypto failure surfaces as one opaque error. */
export async function openBackup(
  fileText: string,
  passphrase: string
): Promise<ExportEnvelope> {
  const file = parseFile(fileText);
  try {
    const key = await deriveKey(
      passphrase,
      fromBase64(file.kdf.salt),
      file.kdf.iter
    );
    const plain = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: fromBase64(file.cipher.iv),
        additionalData: new TextEncoder().encode(BACKUP_AAD),
      },
      key,
      fromBase64(file.ct)
    );
    const parsed: unknown = JSON.parse(new TextDecoder().decode(plain));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as Record<string, unknown>).app !== 'fynfo' ||
      typeof (parsed as Record<string, unknown>).version !== 'number'
    )
      throw new Error('bad-payload');
    return parsed as ExportEnvelope;
  } catch {
    throw new BackupError('decrypt');
  }
}

export function backupFileName(date: Date): string {
  return `fynfo-backup-${date.toISOString().slice(0, 10)}.fynfo`;
}

/** 0-4 from length and character variety; guidance only, the gate is length. */
export function passphraseStrength(passphrase: string): number {
  if (passphrase.length === 0) return 0;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) =>
    r.test(passphrase)
  ).length;
  let score = 0;
  if (passphrase.length >= BACKUP_MIN_PASSPHRASE_LENGTH) score++;
  if (passphrase.length >= 16) score++;
  if (passphrase.length >= 20) score++;
  if (classes >= 3) score++;
  return Math.min(score, 4);
}
