import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { computeMasterRegistryId, normalizePersonName } from '../lib/masterRegistry.js';

dotenv.config();

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

function getCurrentModuleDir(): string | null {
  try {
    if (typeof __dirname === 'string' && __dirname.length > 0) {
      return __dirname;
    }
  } catch {
    // __dirname is unavailable in pure ESM
  }
  try {
    if (
      typeof import.meta !== 'undefined' &&
      typeof import.meta.url === 'string' &&
      import.meta.url.length > 0
    ) {
      return path.dirname(fileURLToPath(import.meta.url));
    }
  } catch {
    // import.meta.url is unavailable in CommonJS bundles
  }
  return null;
}

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  const currentDir = getCurrentModuleDir();
  const candidatePaths = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ...(currentDir
      ? [
          path.resolve(currentDir, '../../firebase-applet-config.json'),
          path.resolve(currentDir, '../firebase-applet-config.json'),
          path.resolve(currentDir, 'firebase-applet-config.json'),
        ]
      : []),
    '/var/task/firebase-applet-config.json',
  ];

  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      return JSON.parse(fs.readFileSync(candidate, 'utf8')) as FirebaseAppletConfig;
    }
  }

  return null;
}

const firebaseConfig: FirebaseAppletConfig | null = loadFirebaseConfig();

interface ClaimedGateCredential {
  username: string;
  salt: string;
  passwordHash: string;
  claimedAt: number;
}

interface RateLimitBucket {
  failures: number;
  lockedUntil: number;
}

interface GateTokenPayload {
  uid: string;
  jti: string;
  iat: number;
  exp: number;
}

interface CaptchaTokenPayload {
  jti: string;
  iat: number;
  exp: number;
  answerHash: string;
}

interface CaptchaGlyph {
  ch: string;
  x: number;
  y: number;
  rotate: number;
}

interface CaptchaLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const CAPTCHA_TTL_MS = 5 * 60 * 1000; // 5 minutes per captcha challenge
const CAPTCHA_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ATTEMPTS = 5;
const LOCK_DURATION_MS = 60 * 1000; // 60 seconds cooldown

// Signing key lives in server memory; env overrides if provided (required on stateless platforms like Vercel).
const SESSION_SIGNING_KEY =
  (process.env.ADMIN_GATE_SESSION_SECRET || '').trim() ||
  crypto.randomBytes(32).toString('hex');

let claimedCredential: ClaimedGateCredential | null = null;
const revokedTokenIds = new Map<string, number>();
const usedCaptchaIds = new Map<string, number>();
const rateLimitMap = new Map<string, RateLimitBucket>();

function pruneExpiredMaps(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedTokenIds.entries()) {
    if (exp <= now) revokedTokenIds.delete(jti);
  }
  for (const [jti, exp] of usedCaptchaIds.entries()) {
    if (exp <= now) usedCaptchaIds.delete(jti);
  }
  for (const [key, bucket] of rateLimitMap.entries()) {
    if (bucket.lockedUntil > 0 && bucket.lockedUntil <= now) {
      rateLimitMap.delete(key);
    }
  }
}

function getEnvCredentials(): { username: string; password: string } | null {
  const username = (process.env.ADMIN_GATE_USERNAME || '').trim();
  const password = process.env.ADMIN_GATE_PASSWORD || '';
  if (username.length > 0 && password.length > 0) {
    return { username, password };
  }
  return null;
}

function isGateReady(): boolean {
  return getEnvCredentials() !== null || claimedCredential !== null;
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function safeEqualStrings(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

function hashPasswordWithSalt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPasswordWithSalt(
  password: string,
  salt: string,
  expectedHashHex: string
): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signPayload<T extends object>(payload: T): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

function verifySignedPayload<T>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function signGateToken(uid: string): { token: string; expiresAt: number } {
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;
  const payload: GateTokenPayload = {
    uid,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: expiresAt,
  };
  return { token: signPayload(payload), expiresAt };
}

function verifyGateToken(token: string): GateTokenPayload | null {
  const parsed = verifySignedPayload<Partial<GateTokenPayload>>(token);
  if (
    !parsed ||
    typeof parsed.uid !== 'string' ||
    typeof parsed.jti !== 'string' ||
    typeof parsed.exp !== 'number'
  ) {
    return null;
  }
  if (revokedTokenIds.has(parsed.jti)) return null;
  if (Date.now() > parsed.exp) return null;
  return parsed as GateTokenPayload;
}

function createCaptchaChallenge(): {
  captchaToken: string;
  width: number;
  height: number;
  glyphs: CaptchaGlyph[];
  lines: CaptchaLine[];
} {
  pruneExpiredMaps();
  const now = Date.now();
  const jti = crypto.randomBytes(12).toString('hex');
  const exp = now + CAPTCHA_TTL_MS;

  let code = '';
  const glyphs: CaptchaGlyph[] = [];
  for (let i = 0; i < 5; i += 1) {
    const ch = CAPTCHA_ALPHABET[crypto.randomInt(0, CAPTCHA_ALPHABET.length)];
    code += ch;
    glyphs.push({
      ch,
      x: 24 + i * 30 + crypto.randomInt(-3, 4),
      y: 35 + crypto.randomInt(-5, 6),
      rotate: crypto.randomInt(-18, 19),
    });
  }

  const lines: CaptchaLine[] = [];
  for (let i = 0; i < 4; i += 1) {
    lines.push({
      x1: crypto.randomInt(4, 30),
      y1: crypto.randomInt(6, 48),
      x2: crypto.randomInt(140, 166),
      y2: crypto.randomInt(6, 48),
    });
  }

  const answerHash = crypto
    .createHash('sha256')
    .update(`${code}:${jti}`, 'utf8')
    .digest('hex');

  const captchaToken = signPayload<CaptchaTokenPayload>({
    jti,
    iat: now,
    exp,
    answerHash,
  });

  return {
    captchaToken,
    width: 170,
    height: 54,
    glyphs,
    lines,
  };
}

function verifyAndConsumeCaptcha(
  captchaToken: unknown,
  captchaAnswer: unknown
): { ok: true } | { ok: false; error: string } {
  if (typeof captchaToken !== 'string' || typeof captchaAnswer !== 'string') {
    return { ok: false, error: 'Kaptcha wajib diisi dengan benar.' };
  }

  const normalized = captchaAnswer.trim().toUpperCase();
  if (normalized.length < 4 || normalized.length > 10) {
    return { ok: false, error: 'Kode kaptcha tidak sesuai.' };
  }

  const parsed = verifySignedPayload<Partial<CaptchaTokenPayload>>(captchaToken);
  if (
    !parsed ||
    typeof parsed.jti !== 'string' ||
    typeof parsed.exp !== 'number' ||
    typeof parsed.answerHash !== 'string'
  ) {
    const missingVercelSecret =
      Boolean(process.env.VERCEL) &&
      !(process.env.ADMIN_GATE_SESSION_SECRET || '').trim();
    return {
      ok: false,
      error: missingVercelSecret
        ? 'Sesi kaptcha tidak valid di server serverless. Pastikan ADMIN_GATE_SESSION_SECRET sudah diatur di Environment Variables Vercel, lalu muat ulang kaptcha.'
        : 'Sesi kaptcha tidak valid. Muat ulang kaptcha.',
    };
  }

  if (Date.now() > parsed.exp || usedCaptchaIds.has(parsed.jti)) {
    return {
      ok: false,
      error: 'Kaptcha sudah kedaluwarsa atau telah digunakan. Muat ulang kaptcha.',
    };
  }

  // Single-use: consume immediately to prevent replay or brute-force against the same challenge
  usedCaptchaIds.set(parsed.jti, parsed.exp);

  const expectedHash = crypto
    .createHash('sha256')
    .update(`${normalized}:${parsed.jti}`, 'utf8')
    .digest('hex');

  if (!safeEqualStrings(expectedHash, parsed.answerHash)) {
    return { ok: false, error: 'Kode kaptcha tidak sesuai. Silakan coba kode baru.' };
  }

  return { ok: true };
}

function isValidUid(uid: unknown): uid is string {
  return (
    typeof uid === 'string' &&
    uid.length >= 1 &&
    uid.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(uid)
  );
}

function getRateLimitKey(req: Request, uid: string): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return `${ip}:${uid}`;
}

function checkRateLimit(key: string): number {
  const bucket = rateLimitMap.get(key);
  if (!bucket) return 0;
  if (bucket.lockedUntil > Date.now()) {
    return Math.ceil((bucket.lockedUntil - Date.now()) / 1000);
  }
  if (bucket.lockedUntil > 0 && bucket.lockedUntil <= Date.now()) {
    rateLimitMap.delete(key);
  }
  return 0;
}

function recordFailure(key: string): number {
  const existing = rateLimitMap.get(key) || { failures: 0, lockedUntil: 0 };
  const failures = existing.failures + 1;
  if (failures >= MAX_ATTEMPTS) {
    const lockedUntil = Date.now() + LOCK_DURATION_MS;
    rateLimitMap.set(key, { failures, lockedUntil });
    return Math.ceil(LOCK_DURATION_MS / 1000);
  }
  rateLimitMap.set(key, { failures, lockedUntil: 0 });
  return 0;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.header('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

// --- Firebase ID Token Verification & Firestore REST Client ---

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  name: string;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
  lastFetchedAt: number;
}

interface SearchThrottleBucket {
  count: number;
  resetAt: number;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let certCache: CertCache | null = null;
const onboardingSearchBuckets = new Map<string, SearchThrottleBucket>();

function checkSlidingThrottle(
  key: string,
  maxRequests: number,
  windowMs: number
): number {
  const now = Date.now();
  if (onboardingSearchBuckets.size > 5000) {
    for (const [k, b] of onboardingSearchBuckets.entries()) {
      if (b.resetAt <= now) onboardingSearchBuckets.delete(k);
    }
  }
  const existing = onboardingSearchBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    onboardingSearchBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return 0;
  }
  if (existing.count >= maxRequests) {
    return Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  }
  existing.count += 1;
  return 0;
}

async function fetchGoogleSecureTokenCerts(
  forceRefresh = false
): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && now < certCache.expiresAt) {
    return certCache.certs;
  }
  if (forceRefresh && certCache && now - certCache.lastFetchedAt < 10_000) {
    return certCache.certs;
  }

  const res = await fetch(GOOGLE_CERTS_URL, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Gagal mengambil sertifikat verifikasi otentikasi Google.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheHeader = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheHeader);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  certCache = {
    certs,
    expiresAt: now + Math.max(60, maxAgeSec) * 1000,
    lastFetchedAt: now,
  };
  return certs;
}

async function verifyFirebaseIdToken(
  idToken: string
): Promise<VerifiedFirebaseUser | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  let header: { alg?: unknown; kid?: unknown };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: unknown;
      kid?: unknown;
    };
    payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  let certs = await fetchGoogleSecureTokenCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGoogleSecureTokenCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`, 'utf8');
  verifier.end();

  let signatureValid = false;
  try {
    signatureValid = verifier.verify(pem, Buffer.from(sigB64, 'base64url'));
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) return null;

  if (!firebaseConfig) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;

  if (
    payload.aud !== firebaseConfig.projectId ||
    payload.iss !== expectedIssuer ||
    !isValidUid(payload.sub) ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300 ||
    typeof payload.auth_time !== 'number' ||
    payload.auth_time > nowSec + 300 ||
    payload.email_verified !== true ||
    typeof payload.email !== 'string' ||
    payload.email.trim().length < 3
  ) {
    return null;
  }

  return {
    uid: payload.sub,
    email: payload.email.trim().toLowerCase(),
    name: typeof payload.name === 'string' ? payload.name.trim().slice(0, 120) : '',
  };
}

type FirestoreRestField =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { nullValue: null };

interface FirestoreRestDoc {
  name: string;
  fields?: Record<string, FirestoreRestField>;
  updateTime?: string;
}

function firestoreDatabaseRoot(): string {
  if (!firebaseConfig) {
    throw new Error('Konfigurasi Firebase server belum tersedia.');
  }
  return `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
}

function firestoreDocPath(col: string, docId: string): string {
  return `${firestoreDatabaseRoot()}/${col}/${docId}`;
}

function firestoreRestEndpoint(suffix: string): string {
  return `https://firestore.googleapis.com/v1/${firestoreDatabaseRoot()}${suffix}`;
}

function getRestStr(
  fields: Record<string, FirestoreRestField> | undefined,
  key: string
): string {
  const f = fields?.[key];
  if (f && 'stringValue' in f && typeof f.stringValue === 'string') {
    return f.stringValue;
  }
  return '';
}

async function fetchFirestoreDocAsCaller(
  col: string,
  docId: string,
  idToken: string
): Promise<{ status: number; doc: FirestoreRestDoc | null }> {
  const url = firestoreRestEndpoint(
    `/${encodeURIComponent(col)}/${encodeURIComponent(docId)}`
  );
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    cache: 'no-store',
  });
  if (res.status === 404) {
    return { status: 404, doc: null };
  }
  if (!res.ok) {
    return { status: res.status, doc: null };
  }
  const doc = (await res.json()) as FirestoreRestDoc;
  return { status: 200, doc };
}

async function runFirestoreSingleFilterQuery(
  col: string,
  fieldPath: string,
  fieldValue: FirestoreRestField,
  limit: number,
  idToken: string
): Promise<FirestoreRestDoc[]> {
  const res = await fetch(firestoreRestEndpoint(':runQuery'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: col }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: 'EQUAL',
            value: fieldValue,
          },
        },
        limit,
      },
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    return [];
  }

  const rows = (await res.json().catch(() => [])) as Array<{
    document?: FirestoreRestDoc;
  }>;
  if (!Array.isArray(rows)) return [];
  return rows
    .map((r) => r.document)
    .filter((d): d is FirestoreRestDoc => Boolean(d && d.name && d.fields));
}

function getDocIdFromRestName(name: string): string {
  const parts = name.split('/');
  return parts[parts.length - 1] || '';
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function hasOnlyKeys(obj: Record<string, unknown>, allowed: string[]): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(obj).every((k) => allowedSet.has(k));
}

function sanitizeClampStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      service: 'PantauVokasi API',
      firebaseConfigLoaded: Boolean(firebaseConfig),
      projectId: firebaseConfig?.projectId || null,
      statelessGateReady: getEnvCredentials() !== null,
      sessionSecretConfigured: Boolean(
        (process.env.ADMIN_GATE_SESSION_SECRET || '').trim()
      ),
    });
  });

  const extractPublicClientIp = (req: Request): string => {
    const rawFwd = req.header('x-forwarded-for') || '';
    const candidates = [
      ...rawFwd.split(',').map((s) => s.trim()),
      (req.ip || '').trim(),
    ].filter(Boolean);
    for (const candidate of candidates) {
      const cleaned = candidate.replace(/^::ffff:/, '');
      const isPrivateOrLocal =
        cleaned === '127.0.0.1' ||
        cleaned === '::1' ||
        cleaned.startsWith('10.') ||
        cleaned.startsWith('192.168.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(cleaned) ||
        cleaned.startsWith('fc') ||
        cleaned.startsWith('fd') ||
        cleaned.startsWith('fe80');
      if (!isPrivateOrLocal && /^[0-9a-fA-F:.]{3,45}$/.test(cleaned)) {
        return cleaned;
      }
    }
    return '';
  };

  app.get('/api/geolocation/ip', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const idToken = extractBearerToken(req);
      if (!idToken) {
        res.status(401).json({ error: 'Token otentikasi tidak ditemukan.' });
        return;
      }
      const authUser = await verifyFirebaseIdToken(idToken);
      if (!authUser) {
        res.status(401).json({ error: 'Sesi login tidak valid.' });
        return;
      }

      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const retryAfter = checkSlidingThrottle(`geo_ip:${ip}:${authUser.uid}`, 30, 60_000);
      if (retryAfter > 0) {
        res.status(429).json({
          error: `Terlalu banyak permintaan lokasi jaringan. Coba lagi dalam ${retryAfter} detik.`,
        });
        return;
      }

      const clientIp = extractPublicClientIp(req);
      const primaryUrl = clientIp
        ? `https://ipwho.is/${encodeURIComponent(clientIp)}`
        : 'https://ipwho.is/';

      try {
        const resp = await fetch(primaryUrl, {
          method: 'GET',
          signal: AbortSignal.timeout(4000),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            success?: boolean;
            latitude?: unknown;
            longitude?: unknown;
            city?: unknown;
            region?: unknown;
          };
          if (
            data.success !== false &&
            typeof data.latitude === 'number' &&
            typeof data.longitude === 'number' &&
            Number.isFinite(data.latitude) &&
            Number.isFinite(data.longitude)
          ) {
            res.json({
              ok: true,
              lat: Number(data.latitude.toFixed(6)),
              lng: Number(data.longitude.toFixed(6)),
              city: typeof data.city === 'string' ? data.city : '',
              region: typeof data.region === 'string' ? data.region : '',
            });
            return;
          }
        }
      } catch {
        // Fall through to secondary provider
      }

      try {
        const fallbackUrl = clientIp
          ? `https://ipapi.co/${encodeURIComponent(clientIp)}/json/`
          : 'https://ipapi.co/json/';
        const resp2 = await fetch(fallbackUrl, {
          method: 'GET',
          headers: { 'User-Agent': 'PantauVokasi/1.0' },
          signal: AbortSignal.timeout(3500),
        });
        if (resp2.ok) {
          const data2 = (await resp2.json()) as {
            latitude?: unknown;
            longitude?: unknown;
            city?: unknown;
            region?: unknown;
          };
          if (
            typeof data2.latitude === 'number' &&
            typeof data2.longitude === 'number' &&
            Number.isFinite(data2.latitude) &&
            Number.isFinite(data2.longitude)
          ) {
            res.json({
              ok: true,
              lat: Number(data2.latitude.toFixed(6)),
              lng: Number(data2.longitude.toFixed(6)),
              city: typeof data2.city === 'string' ? data2.city : '',
              region: typeof data2.region === 'string' ? data2.region : '',
            });
            return;
          }
        }
      } catch {
        // Return graceful unavailable flag
      }

      res.json({ ok: false });
    } catch {
      res.json({ ok: false });
    }
  });

  app.get('/api/geolocation/search', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const idToken = extractBearerToken(req);
      if (!idToken) {
        res.status(401).json({ error: 'Token otentikasi tidak ditemukan.' });
        return;
      }
      const authUser = await verifyFirebaseIdToken(idToken);
      if (!authUser) {
        res.status(401).json({ error: 'Sesi login tidak valid.' });
        return;
      }

      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const retryAfter = checkSlidingThrottle(
        `geo_search:${ip}:${authUser.uid}`,
        30,
        60_000
      );
      if (retryAfter > 0) {
        res.status(429).json({
          error: `Terlalu banyak pencarian alamat. Coba lagi dalam ${retryAfter} detik.`,
        });
        return;
      }

      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (rawQ.length < 2 || rawQ.length > 140) {
        res.status(400).json({
          error: 'Kata kunci alamat harus terdiri dari 2 hingga 140 karakter.',
        });
        return;
      }

      const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=id&q=${encodeURIComponent(
        rawQ
      )}`;
      const resp = await fetch(nominatimUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'PantauVokasi/1.0 (monitoring-pkl-app)',
          'Accept-Language': 'id,en',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) {
        res.status(502).json({ error: 'Layanan pencarian peta sedang sibuk.' });
        return;
      }

      const rows = (await resp.json()) as Array<{
        display_name?: unknown;
        lat?: unknown;
        lon?: unknown;
      }>;
      const results = (Array.isArray(rows) ? rows : [])
        .map((r) => {
          const lat = Number(r.lat);
          const lng = Number(r.lon);
          if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            typeof r.display_name !== 'string'
          ) {
            return null;
          }
          return {
            displayName: r.display_name.slice(0, 180),
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
          };
        })
        .filter((x): x is { displayName: string; lat: number; lng: number } =>
          Boolean(x)
        );

      res.json({ results });
    } catch {
      res.status(502).json({ error: 'Gagal menghubungi layanan pencarian alamat.' });
    }
  });

  app.get('/api/admin-gate/status', (_req: Request, res: Response) => {
    const envConfigured = getEnvCredentials() !== null;
    const claimed = claimedCredential !== null;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      envConfigured,
      claimed,
      ready: envConfigured || claimed,
    });
  });

  app.get('/api/admin-gate/captcha', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(createCaptchaChallenge());
  });

  app.post('/api/admin-gate/claim', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (isGateReady()) {
      res.status(409).json({
        error: 'Kredensial Admin Sekolah sudah dikonfigurasi dan terkunci.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const uid = body?.uid;
    const username = body?.username;
    const password = body?.password;
    const captchaToken = body?.captchaToken;
    const captchaAnswer = body?.captchaAnswer;

    if (!isValidUid(uid)) {
      res.status(400).json({ error: 'Identitas pengguna tidak valid.' });
      return;
    }

    const rateKey = getRateLimitKey(req, uid);
    const retryAfter = checkRateLimit(rateKey);
    if (retryAfter > 0) {
      res.status(429).json({
        error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${retryAfter} detik.`,
      });
      return;
    }

    const captchaResult = verifyAndConsumeCaptcha(captchaToken, captchaAnswer);
    if (captchaResult.ok === false) {
      recordFailure(rateKey);
      res.status(400).json({ error: captchaResult.error });
      return;
    }

    if (
      typeof username !== 'string' ||
      username.trim().length < 2 ||
      username.trim().length > 64
    ) {
      res
        .status(400)
        .json({ error: 'Username harus terdiri dari 2 hingga 64 karakter.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 4 || password.length > 128) {
      res
        .status(400)
        .json({ error: 'Password harus terdiri dari 4 hingga 128 karakter.' });
      return;
    }

    rateLimitMap.delete(rateKey);
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPasswordWithSalt(password, salt);
    claimedCredential = {
      username: username.trim(),
      salt,
      passwordHash,
      claimedAt: Date.now(),
    };

    const issued = signGateToken(uid);
    res.status(201).json({
      token: issued.token,
      expiresAt: issued.expiresAt,
      mode: 'claimed',
    });
  });

  app.post('/api/admin-gate/verify', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as Record<string, unknown> | undefined;
    const uid = body?.uid;
    const username = body?.username;
    const password = body?.password;
    const captchaToken = body?.captchaToken;
    const captchaAnswer = body?.captchaAnswer;

    if (!isValidUid(uid)) {
      res.status(400).json({ error: 'Identitas pengguna tidak valid.' });
      return;
    }
    if (typeof username !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Username dan Password harus berupa teks.' });
      return;
    }

    const rateKey = getRateLimitKey(req, uid);
    const retryAfter = checkRateLimit(rateKey);
    if (retryAfter > 0) {
      res.status(429).json({
        error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${retryAfter} detik.`,
      });
      return;
    }

    const captchaResult = verifyAndConsumeCaptcha(captchaToken, captchaAnswer);
    if (captchaResult.ok === false) {
      const lockedFor = recordFailure(rateKey);
      res.status(lockedFor > 0 ? 429 : 400).json({
        error:
          lockedFor > 0
            ? `Terlalu banyak percobaan gagal. Terkunci selama ${lockedFor} detik.`
            : captchaResult.error,
      });
      return;
    }

    const envCreds = getEnvCredentials();
    let authenticated = false;

    if (envCreds) {
      const userMatch = safeEqualStrings(username.trim(), envCreds.username);
      const reqSalt = crypto.randomBytes(16).toString('hex');
      const expectedHash = hashPasswordWithSalt(envCreds.password, reqSalt);
      const passMatch = verifyPasswordWithSalt(password, reqSalt, expectedHash);
      authenticated = userMatch && passMatch;
    } else if (claimedCredential) {
      const userMatch = safeEqualStrings(username.trim(), claimedCredential.username);
      const passMatch = verifyPasswordWithSalt(
        password,
        claimedCredential.salt,
        claimedCredential.passwordHash
      );
      authenticated = userMatch && passMatch;
    } else {
      res.status(412).json({
        error: 'Kredensial Admin Sekolah belum ditetapkan.',
      });
      return;
    }

    if (!authenticated) {
      const lockedFor = recordFailure(rateKey);
      res.status(lockedFor > 0 ? 429 : 401).json({
        error:
          lockedFor > 0
            ? `Terlalu banyak percobaan gagal. Terkunci selama ${lockedFor} detik.`
            : 'Username atau Password Admin Sekolah salah.',
      });
      return;
    }

    rateLimitMap.delete(rateKey);
    const issued = signGateToken(uid);
    res.json({
      token: issued.token,
      expiresAt: issued.expiresAt,
      mode: envCreds ? 'env' : 'claimed',
    });
  });

  app.get('/api/admin-gate/session', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ valid: false });
      return;
    }
    const payload = verifyGateToken(token);
    if (!payload) {
      res.status(401).json({ valid: false });
      return;
    }
    res.json({ valid: true, uid: payload.uid, expiresAt: payload.exp });
  });

  app.post('/api/admin-gate/logout', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearerToken(req);
    if (token) {
      const payload = verifyGateToken(token);
      if (payload) {
        revokedTokenIds.set(payload.jti, payload.exp);
      }
    }
    res.json({ ok: true });
  });

  // --- Onboarding Master Data Verification (Siswa PKL & Guru Pembimbing) ---

  app.post('/api/onboarding/suggest', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const idToken = extractBearerToken(req);
      if (!idToken) {
        res.status(401).json({ error: 'Token otentikasi tidak ditemukan.' });
        return;
      }

      const authUser = await verifyFirebaseIdToken(idToken);
      if (!authUser) {
        res.status(401).json({
          error: 'Sesi login tidak valid atau email belum terverifikasi.',
        });
        return;
      }

      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const retryAfter = checkSlidingThrottle(
        `onb_suggest:${ip}:${authUser.uid}`,
        120,
        60_000
      );
      if (retryAfter > 0) {
        res.status(429).json({
          error: `Terlalu banyak permintaan saran nama. Coba lagi dalam ${retryAfter} detik.`,
        });
        return;
      }

      if (!isPlainRecord(req.body) || !hasOnlyKeys(req.body, ['role', 'query'])) {
        res.status(400).json({ error: 'Format permintaan autocomplete tidak valid.' });
        return;
      }

      const { role, query } = req.body;
      if (role !== 'siswa' && role !== 'guru') {
        res.status(400).json({
          error: 'Saran nama hanya berlaku untuk Siswa PKL dan Guru Pembimbing.',
        });
        return;
      }
      if (typeof query !== 'string') {
        res.status(400).json({ error: 'Kata kunci pencarian harus berupa teks.' });
        return;
      }

      const normalizedQuery = normalizePersonName(query);
      if (normalizedQuery.length < 2) {
        res.json({ suggestions: [] });
        return;
      }
      if (normalizedQuery.length > 120) {
        res.status(400).json({ error: 'Kata kunci pencarian maksimal 120 karakter.' });
        return;
      }

      const [dirDocsRes, userDirDocsRes] = await Promise.allSettled([
        runFirestoreSingleFilterQuery(
          'onboarding_directory',
          'role',
          { stringValue: role },
          1000,
          idToken
        ),
        runFirestoreSingleFilterQuery(
          'users_directory',
          'isActive',
          { booleanValue: true },
          500,
          idToken
        ),
      ]);

      const dirDocs = dirDocsRes.status === 'fulfilled' ? dirDocsRes.value : [];
      const userDirDocs =
        userDirDocsRes.status === 'fulfilled' ? userDirDocsRes.value : [];

      interface SuggestCandidate {
        id: string;
        role: 'siswa' | 'guru';
        fullName: string;
        fullNameLower: string;
        subtitle: string;
      }

      const candidateMap = new Map<string, SuggestCandidate>();

      for (const doc of dirDocs) {
        const docRole = getRestStr(doc.fields, 'role');
        if (docRole !== role) continue;
        const fullName = getRestStr(doc.fields, 'fullName').trim();
        const fullNameLower = normalizePersonName(
          getRestStr(doc.fields, 'fullNameLower') || fullName
        );
        if (fullName.length < 2 || fullNameLower.length < 2) continue;

        candidateMap.set(fullNameLower, {
          id:
            getDocIdFromRestName(doc.name) ||
            computeMasterRegistryId(role, fullNameLower),
          role,
          fullName,
          fullNameLower,
          subtitle: getRestStr(doc.fields, 'subtitle').trim(),
        });
      }

      for (const doc of userDirDocs) {
        const docRole = getRestStr(doc.fields, 'role');
        if (docRole !== role) continue;
        const fullName = getRestStr(doc.fields, 'displayName').trim();
        const fullNameLower = normalizePersonName(fullName);
        if (fullName.length < 2 || fullNameLower.length < 2) continue;

        if (!candidateMap.has(fullNameLower)) {
          candidateMap.set(fullNameLower, {
            id: computeMasterRegistryId(role, fullNameLower),
            role,
            fullName,
            fullNameLower,
            subtitle: getRestStr(doc.fields, 'organization').trim(),
          });
        }
      }

      const ranked: Array<{ score: number; item: SuggestCandidate }> = [];
      for (const item of candidateMap.values()) {
        const lower = item.fullNameLower;
        let score = -1;
        if (lower === normalizedQuery) {
          score = 0;
        } else if (lower.startsWith(normalizedQuery)) {
          score = 1;
        } else {
          const words = lower.split(' ');
          if (words.some((w) => w.startsWith(normalizedQuery))) {
            score = 2;
          } else if (lower.includes(normalizedQuery)) {
            score = 3;
          }
        }
        if (score >= 0) {
          ranked.push({ score, item });
        }
      }

      ranked.sort((a, b) => {
        if (a.score !== b.score) return a.score - b.score;
        return a.item.fullName.localeCompare(b.item.fullName, 'id');
      });

      const suggestions = ranked.slice(0, 10).map(({ item }) => ({
        id: item.id,
        role: item.role,
        fullName: item.fullName,
        subtitle: item.subtitle,
      }));

      res.json({ suggestions });
    } catch (err) {
      console.error('Onboarding suggest error:', err);
      res.status(500).json({
        error: 'Terjadi kesalahan saat memuat saran nama dari database.',
      });
    }
  });

  app.post('/api/onboarding/search', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const idToken = extractBearerToken(req);
      if (!idToken) {
        res.status(401).json({ error: 'Token otentikasi tidak ditemukan.' });
        return;
      }

      const authUser = await verifyFirebaseIdToken(idToken);
      if (!authUser) {
        res.status(401).json({
          error: 'Sesi login tidak valid atau email belum terverifikasi.',
        });
        return;
      }

      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const retryAfter = checkSlidingThrottle(
        `onb_search:${ip}:${authUser.uid}`,
        45,
        60_000
      );
      if (retryAfter > 0) {
        res.status(429).json({
          error: `Terlalu banyak pencarian. Coba lagi dalam ${retryAfter} detik.`,
        });
        return;
      }

      if (!isPlainRecord(req.body) || !hasOnlyKeys(req.body, ['role', 'fullName'])) {
        res.status(400).json({ error: 'Format permintaan pencarian tidak valid.' });
        return;
      }

      const { role, fullName } = req.body;
      if (role !== 'siswa' && role !== 'guru') {
        res.status(400).json({
          error:
            'Pencarian master data hanya berlaku untuk Siswa PKL dan Guru Pembimbing.',
        });
        return;
      }
      if (typeof fullName !== 'string') {
        res.status(400).json({ error: 'Nama Lengkap harus berupa teks.' });
        return;
      }

      const normalizedName = normalizePersonName(fullName);
      if (normalizedName.length < 2) {
        res.json({ status: 'not_found' });
        return;
      }
      if (normalizedName.length > 120) {
        res.status(400).json({ error: 'Nama Lengkap maksimal 120 karakter.' });
        return;
      }

      const masterId = computeMasterRegistryId(role, normalizedName);
      const { status, doc } = await fetchFirestoreDocAsCaller(
        'master_role_registry',
        masterId,
        idToken
      );

      if (status === 404 || !doc || !doc.fields) {
        res.json({ status: 'not_found' });
        return;
      }
      if (status !== 200) {
        res.status(502).json({
          error: 'Gagal memeriksa data master di database. Coba beberapa saat lagi.',
        });
        return;
      }

      const docRole = getRestStr(doc.fields, 'role');
      const docNameLower = getRestStr(doc.fields, 'fullNameLower');
      if (docRole !== role || docNameLower !== normalizedName) {
        res.json({ status: 'not_found' });
        return;
      }

      const claimedUid = getRestStr(doc.fields, 'claimedUid');
      if (claimedUid && claimedUid !== authUser.uid) {
        res.json({
          status: 'already_claimed',
          message:
            'Data master untuk Nama Lengkap ini sudah diklaim oleh akun pengguna lain. Silakan hubungi Admin Sekolah untuk verifikasi akun.',
        });
        return;
      }

      res.json({
        status: 'found',
        record: {
          masterId,
          role,
          fullName: getRestStr(doc.fields, 'fullName'),
          identifierNumber: getRestStr(doc.fields, 'identifierNumber'),
          kelas: getRestStr(doc.fields, 'kelas'),
          jurusan: getRestStr(doc.fields, 'jurusan'),
          angkatan: getRestStr(doc.fields, 'angkatan'),
          bidangKeahlian: getRestStr(doc.fields, 'bidangKeahlian'),
          jabatan: getRestStr(doc.fields, 'jabatan'),
          alreadyOwnedByMe: claimedUid === authUser.uid,
        },
      });
    } catch (err) {
      console.error('Onboarding search error:', err);
      res.status(500).json({
        error: 'Terjadi kesalahan saat mencari data master di server.',
      });
    }
  });

  app.post('/api/onboarding/claim', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const idToken = extractBearerToken(req);
      if (!idToken) {
        res.status(401).json({ error: 'Token otentikasi tidak ditemukan.' });
        return;
      }

      const authUser = await verifyFirebaseIdToken(idToken);
      if (!authUser) {
        res.status(401).json({
          error: 'Sesi login tidak valid atau email belum terverifikasi.',
        });
        return;
      }

      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const retryAfter = checkSlidingThrottle(
        `onb_claim:${ip}:${authUser.uid}`,
        12,
        60_000
      );
      if (retryAfter > 0) {
        res.status(429).json({
          error: `Terlalu banyak permintaan klaim profil. Coba lagi dalam ${retryAfter} detik.`,
        });
        return;
      }

      if (!isPlainRecord(req.body) || !hasOnlyKeys(req.body, ['role', 'masterId'])) {
        res.status(400).json({
          error:
            'Permintaan klaim ditolak: hanya parameter role dan masterId yang diizinkan.',
        });
        return;
      }

      const { role, masterId } = req.body;
      if (role !== 'siswa' && role !== 'guru') {
        res.status(400).json({
          error:
            'Klaim profil terverifikasi hanya berlaku untuk Siswa PKL dan Guru Pembimbing.',
        });
        return;
      }
      if (!isValidUid(masterId) || !masterId.startsWith(`mreg_${role}_`)) {
        res.status(400).json({ error: 'ID data master tidak valid.' });
        return;
      }

      const existingUserRes = await fetchFirestoreDocAsCaller(
        'users',
        authUser.uid,
        idToken
      );
      const existingRole =
        existingUserRes.status === 200 && existingUserRes.doc?.fields
          ? getRestStr(existingUserRes.doc.fields, 'role')
          : '';
      const isResetAccount =
        existingUserRes.status === 200 &&
        Boolean(existingUserRes.doc) &&
        (!existingRole || existingRole === 'unassigned');

      if (existingUserRes.status === 200 && existingUserRes.doc && !isResetAccount) {
        const roleLabelMap: Record<string, string> = {
          siswa: 'Siswa PKL',
          guru: 'Guru Pembimbing',
          dudi: 'Pembimbing Industri / DUDI',
          admin: 'Admin Sekolah',
        };
        const existingLabel = roleLabelMap[existingRole] || existingRole || 'peran lain';
        const attemptedLabel = roleLabelMap[role] || role;
        res.status(409).json({
          error: `Akses ditolak: Email Google ${authUser.email} sudah terdaftar secara permanen pada peran ${existingLabel} dan tidak dapat digunakan untuk mendaftar atau mengakses peran ${attemptedLabel}.`,
        });
        return;
      }
      if (existingUserRes.status !== 404 && !isResetAccount) {
        res.status(502).json({
          error: 'Gagal memeriksa status akun saat ini. Coba beberapa saat lagi.',
        });
        return;
      }

      const masterRes = await fetchFirestoreDocAsCaller(
        'master_role_registry',
        masterId,
        idToken
      );
      if (masterRes.status === 404 || !masterRes.doc || !masterRes.doc.fields) {
        res.status(404).json({
          error:
            'Data master tidak ditemukan. Hubungi Admin Sekolah untuk mendaftarkan data Anda.',
        });
        return;
      }
      if (masterRes.status !== 200 || !masterRes.doc.updateTime) {
        res.status(502).json({
          error: 'Gagal membaca data master dari database.',
        });
        return;
      }

      const fields = masterRes.doc.fields;
      const docRole = getRestStr(fields, 'role');
      if (docRole !== role) {
        res.status(400).json({
          error: 'Peran yang dipilih tidak sesuai dengan data master di database.',
        });
        return;
      }

      const claimedUid = getRestStr(fields, 'claimedUid');
      if (claimedUid && claimedUid !== authUser.uid) {
        res.status(409).json({
          error:
            'Data master ini sudah diklaim oleh akun pengguna lain. Hubungi Admin Sekolah untuk pengecekan.',
        });
        return;
      }

      const expectedMasterId = computeMasterRegistryId(
        role,
        getRestStr(fields, 'fullName')
      );
      if (expectedMasterId !== masterId) {
        res.status(400).json({ error: 'Integritas ID data master tidak valid.' });
        return;
      }

      const masterFullName = sanitizeClampStr(getRestStr(fields, 'fullName'), 120);
      const identifierNumber = sanitizeClampStr(
        getRestStr(fields, 'identifierNumber'),
        40
      );
      const sourceCollection = getRestStr(fields, 'sourceCollection');
      const sourceRecordId = sanitizeClampStr(
        getRestStr(fields, 'sourceRecordId'),
        128
      );
      const kelas = sanitizeClampStr(getRestStr(fields, 'kelas'), 40);
      const jurusan = sanitizeClampStr(getRestStr(fields, 'jurusan'), 100);
      const angkatan = sanitizeClampStr(getRestStr(fields, 'angkatan'), 16) || '2026';
      const bidangKeahlian = sanitizeClampStr(
        getRestStr(fields, 'bidangKeahlian'),
        120
      );
      const jabatan = sanitizeClampStr(getRestStr(fields, 'jabatan'), 100);

      const profileId = `prof_${authUser.uid}`;
      const organization =
        role === 'siswa'
          ? sanitizeClampStr(`${kelas} · ${jurusan}`, 160)
          : sanitizeClampStr(bidangKeahlian, 160);

      if (
        identifierNumber.length < 4 ||
        (role === 'siswa' &&
          (kelas.length < 2 || jurusan.length < 2 || angkatan.length < 4)) ||
        (role === 'guru' && (bidangKeahlian.length < 2 || jabatan.length < 2))
      ) {
        res.status(400).json({
          error:
            'Data master belum lengkap di database. Hubungi Admin Sekolah untuk melengkapi NISN/NIP dan detail kelas/keahlian.',
        });
        return;
      }

      const profileCollection =
        role === 'siswa' ? 'siswa_profiles' : 'guru_profiles';

      const [existingDirRes, existingProfileRes] = isResetAccount
        ? await Promise.all([
            fetchFirestoreDocAsCaller('users_directory', authUser.uid, idToken),
            fetchFirestoreDocAsCaller(profileCollection, profileId, idToken),
          ])
        : [null, null];

      const profileFields: Record<string, FirestoreRestField> =
        role === 'siswa'
          ? {
              uid: { stringValue: authUser.uid },
              nisn: { stringValue: identifierNumber.slice(0, 32) },
              fullName: { stringValue: masterFullName },
              kelas: { stringValue: kelas },
              jurusan: { stringValue: jurusan },
              angkatan: { stringValue: angkatan },
              masterRegistryId: { stringValue: masterId },
              masterRecordId: { stringValue: sourceRecordId },
              profileStatus: { stringValue: 'verified' },
              updatedBy: { stringValue: authUser.uid },
            }
          : {
              uid: { stringValue: authUser.uid },
              nip: { stringValue: identifierNumber },
              fullName: { stringValue: masterFullName },
              bidangKeahlian: { stringValue: bidangKeahlian },
              jabatan: { stringValue: jabatan },
              masterRegistryId: { stringValue: masterId },
              masterRecordId: { stringValue: sourceRecordId },
              profileStatus: { stringValue: 'verified' },
              updatedBy: { stringValue: authUser.uid },
            };

      const userWrite = isResetAccount
        ? {
            update: {
              name: firestoreDocPath('users', authUser.uid),
              fields: {
                displayName: { stringValue: masterFullName },
                role: { stringValue: role },
                isActive: { booleanValue: true },
                updatedBy: { stringValue: authUser.uid },
              },
            },
            updateMask: {
              fieldPaths: ['displayName', 'role', 'isActive', 'updatedBy'],
            },
            updateTransforms: [
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: {
              exists: true,
            },
          }
        : {
            update: {
              name: firestoreDocPath('users', authUser.uid),
              fields: {
                uid: { stringValue: authUser.uid },
                email: { stringValue: authUser.email },
                displayName: { stringValue: masterFullName },
                role: { stringValue: role },
                isActive: { booleanValue: true },
                updatedBy: { stringValue: authUser.uid },
              },
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: {
              exists: false,
            },
          };

      const dirWrite =
        existingDirRes?.status === 200
          ? {
              update: {
                name: firestoreDocPath('users_directory', authUser.uid),
                fields: {
                  displayName: { stringValue: masterFullName },
                  role: { stringValue: role },
                  organization: { stringValue: organization || 'SMK Vokasi' },
                  isActive: { booleanValue: true },
                  updatedBy: { stringValue: authUser.uid },
                },
              },
              updateMask: {
                fieldPaths: ['displayName', 'role', 'organization', 'isActive', 'updatedBy'],
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: {
                exists: true,
              },
            }
          : {
              update: {
                name: firestoreDocPath('users_directory', authUser.uid),
                fields: {
                  uid: { stringValue: authUser.uid },
                  displayName: { stringValue: masterFullName },
                  role: { stringValue: role },
                  organization: { stringValue: organization || 'SMK Vokasi' },
                  isActive: { booleanValue: true },
                  updatedBy: { stringValue: authUser.uid },
                },
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            };

      const existingProfileFieldsMask =
        role === 'siswa'
          ? [
              'nisn',
              'fullName',
              'kelas',
              'jurusan',
              'angkatan',
              'masterRegistryId',
              'masterRecordId',
              'profileStatus',
              'updatedBy',
            ]
          : [
              'nip',
              'fullName',
              'bidangKeahlian',
              'jabatan',
              'masterRegistryId',
              'masterRecordId',
              'profileStatus',
              'updatedBy',
            ];

      const profileWrite =
        existingProfileRes?.status === 200
          ? {
              update: {
                name: firestoreDocPath(profileCollection, profileId),
                fields: Object.fromEntries(
                  Object.entries(profileFields).filter(([k]) => k !== 'uid')
                ),
              },
              updateMask: {
                fieldPaths: existingProfileFieldsMask,
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: {
                exists: true,
              },
            }
          : {
              update: {
                name: firestoreDocPath(profileCollection, profileId),
                fields: profileFields,
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: {
                exists: false,
              },
            };

      const commitBody = {
        writes: [
          {
            update: {
              name: firestoreDocPath('master_role_registry', masterId),
              fields: {
                claimedUid: { stringValue: authUser.uid },
                verifiedStatus: { stringValue: 'verified' },
                updatedBy: { stringValue: authUser.uid },
              },
            },
            updateMask: {
              fieldPaths: ['claimedUid', 'verifiedStatus', 'updatedBy'],
            },
            updateTransforms: [
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: {
              updateTime: masterRes.doc.updateTime,
            },
          },
          userWrite,
          dirWrite,
          profileWrite,
        ],
      };

      const commitRes = await fetch(firestoreRestEndpoint(':commit'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(commitBody),
      });

      if (!commitRes.ok) {
        const errText = await commitRes.text().catch(() => '');
        if (
          commitRes.status === 409 ||
          commitRes.status === 412 ||
          errText.includes('FAILED_PRECONDITION') ||
          errText.includes('ALREADY_EXISTS')
        ) {
          res.status(409).json({
            error:
              'Data master baru saja diklaim oleh akun lain atau akun Anda sudah terdaftar.',
          });
          return;
        }
        console.error('Firestore claim commit rejected:', commitRes.status, errText);
        res.status(403).json({
          error:
            'Klaim profil ditolak oleh aturan keamanan database. Pastikan data master valid dan belum diklaim.',
        });
        return;
      }

      const followUpWrites: unknown[] = [
        {
          update: {
            name: firestoreDocPath(
              'security_audit_logs',
              `audit_claim_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
            ),
            fields: {
              actorUid: { stringValue: authUser.uid },
              actorName: { stringValue: masterFullName },
              actorRole: { stringValue: role },
              action: {
                stringValue: isResetAccount
                  ? 'REONBOARD_CLAIM_MASTER_PROFILE'
                  : 'CLAIM_VERIFIED_MASTER_PROFILE',
              },
              targetCollection: { stringValue: 'master_role_registry' },
              targetId: { stringValue: masterId },
              summary: {
                stringValue: sanitizeClampStr(
                  isResetAccount
                    ? `Pemilihan ulang peran ${role.toUpperCase()} melalui verifikasi master atas nama ${masterFullName} setelah reset akun.`
                    : `Verifikasi dan klaim data master ${role.toUpperCase()} atas nama ${masterFullName}.`,
                  300
                ),
              },
            },
          },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          ],
        },
      ];

      if (
        role === 'siswa' &&
        sourceCollection === 'database_pkl' &&
        isValidUid(sourceRecordId)
      ) {
        followUpWrites.push({
          update: {
            name: firestoreDocPath('database_pkl', sourceRecordId),
            fields: {
              siswaUid: { stringValue: authUser.uid },
              updatedBy: { stringValue: authUser.uid },
            },
          },
          updateMask: {
            fieldPaths: ['siswaUid', 'updatedBy'],
          },
          updateTransforms: [
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
        });
      }

      await fetch(firestoreRestEndpoint(':commit'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes: followUpWrites }),
      }).catch(() => {});

      res.status(201).json({
        ok: true,
        userAuth: {
          uid: authUser.uid,
          email: authUser.email,
          displayName: masterFullName,
          role,
          isActive: true,
        },
      });
    } catch (err) {
      console.error('Onboarding claim error:', err);
      res.status(500).json({
        error: 'Terjadi kesalahan saat memverifikasi dan menyimpan profil.',
      });
    }
  });

  return app;
}
