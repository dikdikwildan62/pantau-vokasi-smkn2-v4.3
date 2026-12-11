import type {
  MasterSiswaPKL,
  MitraDudi,
  PklSettings,
  UserRole,
} from '../types/pkl';

// ============================================================================
// 1. INPUT SANITIZATION & ANTI-INJECTION HELPERS
// ============================================================================

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const HTML_SCRIPT_RE = /<\s*\/?\s*(script|iframe|object|embed|style|link|meta)[^>]*>/gi;
const EVENT_HANDLER_RE = /\bon[a-z]+\s*=/gi;
const JS_URI_RE = /\b(?:javascript|vbscript|data:text\/html)\s*:/gi;
const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]+/;

/**
 * Detects suspicious spreadsheet formula payloads (e.g. =CMD, =HYPERLINK, +cmd, @SUM).
 */
export function isSuspiciousFormulaInput(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^[=@\t\r]/.test(trimmed)) return true;
  // Allow negative numbers like "-15" or phone prefixes only if strictly numeric/phone
  if (/^[+-]/.test(trimmed) && !/^[+-]?\d+([.,]\d+)?$/.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Strips control chars, dangerous HTML/script constructs, and neutralizes formula triggers
 * for safe form storage and spreadsheet import.
 */
export function sanitizeSafeText(raw: unknown, maxLen: number): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw)
    .replace(CONTROL_CHARS_RE, '')
    .replace(HTML_SCRIPT_RE, '')
    .replace(EVENT_HANDLER_RE, '')
    .replace(JS_URI_RE, '')
    .trim();

  if (isSuspiciousFormulaInput(str)) {
    str = str.replace(FORMULA_TRIGGER_RE, '').trim();
  }

  return str.slice(0, maxLen);
}

/**
 * Neutralizes spreadsheet cells on export (CSV / Excel) so spreadsheet readers
 * never evaluate user-supplied strings as formulas.
 */
export function sanitizeSpreadsheetExportCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw)
    .replace(CONTROL_CHARS_RE, '')
    .replace(HTML_SCRIPT_RE, '')
    .trim();

  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return str;
}

/**
 * Strips prototype-pollution keys and NoSQL operator keys (e.g. $gt, __proto__, constructor)
 * from parsed spreadsheet row objects.
 */
export function sanitizeParsedObjectKeys(
  raw: Record<string, unknown>
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const cleanKey = k.trim();
    if (!cleanKey) continue;
    if (
      cleanKey === '__proto__' ||
      cleanKey === 'constructor' ||
      cleanKey === 'prototype' ||
      cleanKey.startsWith('$')
    ) {
      continue;
    }
    safe[cleanKey] = v;
  }
  return safe;
}

// ============================================================================
// 2. PERSONAL DATA PROTECTION & AUTOMATIC MASKING
// ============================================================================

/**
 * Determines whether a viewer role is authorized to inspect unmasked student PII
 * (full NIS/NISN, student phone, and parent/guardian name & phone).
 * Full PII is revealed ONLY to Admin Sekolah, the assigned Guru Pembimbing, or the student themselves.
 */
export function canViewFullStudentPii(params: {
  viewerRole: UserRole;
  viewerUid?: string;
  record?: Pick<MasterSiswaPKL, 'siswaUid' | 'guruUid' | 'dudiUid'>;
  isAssignedGuru?: boolean;
}): boolean {
  if (params.viewerRole === 'admin') return true;
  if (params.viewerRole === 'guru') {
    if (params.isAssignedGuru) return true;
    if (params.viewerUid && params.record?.guruUid === params.viewerUid) {
      return true;
    }
    return false;
  }
  if (params.viewerRole === 'siswa') {
    if (params.viewerUid && params.record?.siswaUid === params.viewerUid) {
      return true;
    }
    return false;
  }
  // Public, DUDI, or unassigned accounts receive masked PII
  return false;
}

/**
 * Masks phone numbers into high-readability privacy pattern (e.g. "0812-****-0001").
 */
export function maskPhoneNumber(raw: string | undefined | null): string {
  const clean = (raw || '').trim();
  if (!clean) return '-';
  const digits = clean.replace(/\D/g, '');
  if (digits.length < 6) {
    return `${clean.slice(0, 2)}****`;
  }
  const prefix = digits.slice(0, 4);
  const suffix = digits.slice(-4);
  return `${prefix}-****-${suffix}`;
}

/**
 * Masks NIS / NISN while preserving minimal verification anchors (e.g. "0084-****-01").
 */
export function maskNisNisn(raw: string | undefined | null): string {
  const clean = (raw || '').trim();
  if (!clean || clean === '-') return '-';
  if (clean.length <= 4) return '****';
  const head = clean.slice(0, Math.min(4, clean.length - 2));
  const tail = clean.slice(-2);
  return `${head}-****-${tail}`;
}

function maskPersonName(rawName: string): string {
  const parts = rawName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '***';
  return parts
    .map((part) => {
      if (part.length <= 1) return '*';
      return `${part[0]}${'*'.repeat(Math.min(4, part.length - 1))}`;
    })
    .join(' ');
}

/**
 * Masks Parent / Guardian contact strings such as "Budi Saputra (0812-3401-9001)"
 * into "B**** S**** (0812-****-9001)".
 */
export function maskParentContact(raw: string | undefined | null): string {
  const clean = (raw || '').trim();
  if (!clean) return '-';

  // Extract phone-like digit sequence if present
  const phoneMatch = /(\+?\d[\d\s\-()]{5,}\d)/.exec(clean);
  if (phoneMatch) {
    const maskedPhone = maskPhoneNumber(phoneMatch[1]);
    const namePart = clean
      .replace(phoneMatch[1], '')
      .replace(/[()·\-|]/g, ' ')
      .trim();
    const maskedName = namePart ? maskPersonName(namePart) : 'Wali';
    return `${maskedName} (${maskedPhone})`;
  }

  return maskPersonName(clean);
}

export function formatMasterPiiFields(
  row: Pick<MasterSiswaPKL, 'nisNisn' | 'noHpSiswa' | 'kontakOrtu' | 'siswaUid' | 'guruUid' | 'dudiUid'>,
  viewerRole: UserRole,
  viewerUid?: string,
  isAssignedGuru?: boolean
): {
  nisNisn: string;
  noHpSiswa: string;
  kontakOrtu: string;
  isMasked: boolean;
} {
  const allowed = canViewFullStudentPii({
    viewerRole,
    viewerUid,
    record: row,
    isAssignedGuru,
  });

  if (allowed) {
    return {
      nisNisn: row.nisNisn || '-',
      noHpSiswa: row.noHpSiswa || '-',
      kontakOrtu: row.kontakOrtu || '-',
      isMasked: false,
    };
  }

  return {
    nisNisn: maskNisNisn(row.nisNisn),
    noHpSiswa: maskPhoneNumber(row.noHpSiswa),
    kontakOrtu: maskParentContact(row.kontakOrtu),
    isMasked: true,
  };
}

// ============================================================================
// 3. PASSWORD-PROTECTED ENCRYPTED BACKUP & RECOVERY (PBKDF2 + AES-256-GCM)
// ============================================================================

export interface PantauVokasiBackupData {
  app: 'PantauVokasi';
  formatVersion: 1;
  exportedAt: string;
  exportedBy: string;
  masterSiswa: Omit<MasterSiswaPKL, 'createdAt' | 'updatedAt'>[];
  mitraDudi: Omit<MitraDudi, 'createdAt' | 'updatedAt'>[];
  settings: Omit<PklSettings, 'updatedAt'>;
}

export interface EncryptedBackupEnvelope {
  app: 'PantauVokasi';
  kind: 'encrypted-backup';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  saltB64: string;
  ivB64: string;
  checksumSha256: string;
  ciphertextB64: string;
  createdAt: string;
  recordSummary: {
    siswaCount: number;
    dudiCount: number;
  };
}

const BACKUP_PBKDF2_ITERATIONS = 150000;

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKeyFromPassword(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function createEncryptedDatabaseBackup(params: {
  password: string;
  exportedBy: string;
  masterSiswa: MasterSiswaPKL[];
  mitraDudi: MitraDudi[];
  settings: PklSettings;
}): Promise<{
  envelope: EncryptedBackupEnvelope;
  jsonString: string;
}> {
  if (!params.password || params.password.length < 6) {
    throw new Error('Kata sandi cadangan minimal terdiri dari 6 karakter.');
  }

  const cleanSiswa = params.masterSiswa.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest);
  const cleanDudi = params.mitraDudi.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest);
  const { updatedAt: _su, ...cleanSettings } = params.settings;

  const payload: PantauVokasiBackupData = {
    app: 'PantauVokasi',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    exportedBy: sanitizeSafeText(params.exportedBy, 120) || 'Admin Sekolah',
    masterSiswa: cleanSiswa,
    mitraDudi: cleanDudi,
    settings: cleanSettings,
  };

  const plaintextBytes = new TextEncoder().encode(JSON.stringify(payload));
  const checksumSha256 = await computeSha256Hex(plaintextBytes);

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKeyFromPassword(params.password, salt, BACKUP_PBKDF2_ITERATIONS);

  const cipherBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintextBytes)
  );

  const envelope: EncryptedBackupEnvelope = {
    app: 'PantauVokasi',
    kind: 'encrypted-backup',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: BACKUP_PBKDF2_ITERATIONS,
    cipher: 'AES-256-GCM',
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    checksumSha256,
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuffer)),
    createdAt: payload.exportedAt,
    recordSummary: {
      siswaCount: cleanSiswa.length,
      dudiCount: cleanDudi.length,
    },
  };

  return {
    envelope,
    jsonString: JSON.stringify(envelope, null, 2),
  };
}

export async function decryptEncryptedDatabaseBackup(
  rawFileText: string,
  password: string
): Promise<PantauVokasiBackupData> {
  if (!password) {
    throw new Error('Masukkan kata sandi pembuka cadangan.');
  }

  let parsed: Partial<EncryptedBackupEnvelope>;
  try {
    parsed = JSON.parse(rawFileText) as Partial<EncryptedBackupEnvelope>;
  } catch {
    throw new Error('Format berkas cadangan tidak valid (harus berupa .pvbackup.json).');
  }

  if (
    parsed.app !== 'PantauVokasi' ||
    parsed.kind !== 'encrypted-backup' ||
    parsed.version !== 1 ||
    !parsed.saltB64 ||
    !parsed.ivB64 ||
    !parsed.ciphertextB64 ||
    !parsed.checksumSha256
  ) {
    throw new Error('Struktur berkas cadangan PantauVokasi tidak dikenali.');
  }

  const iterations =
    typeof parsed.iterations === 'number' && parsed.iterations >= 50000
      ? parsed.iterations
      : BACKUP_PBKDF2_ITERATIONS;

  const salt = base64ToBytes(parsed.saltB64);
  const iv = base64ToBytes(parsed.ivB64);
  const ciphertext = base64ToBytes(parsed.ciphertextB64);
  const key = await deriveAesKeyFromPassword(password, salt, iterations);

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext)
    );
  } catch {
    throw new Error('Kata sandi cadangan salah atau berkas telah rusak.');
  }

  const decryptedBytes = new Uint8Array(decryptedBuffer);
  const actualHash = await computeSha256Hex(decryptedBytes);
  if (actualHash !== parsed.checksumSha256) {
    throw new Error('Integritas berkas cadangan gagal diverifikasi.');
  }

  const data = JSON.parse(new TextDecoder().decode(decryptedBytes)) as PantauVokasiBackupData;
  if (
    data.app !== 'PantauVokasi' ||
    !Array.isArray(data.masterSiswa) ||
    !Array.isArray(data.mitraDudi) ||
    !data.settings
  ) {
    throw new Error('Isi cadangan terdekripsi tidak sesuai skema PantauVokasi.');
  }

  return data;
}
