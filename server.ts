/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import http from 'http';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import {
  Siswa,
  MataPelajaran,
  Soal,
  HasilUjian,
  Pengaturan,
  SusulanItem,
  TipeSoal,
  DashboardAnalyticsData,
  ScoreDistributionBucket,
  MapelScoreSummary
} from './src/types';

const PORT = Number(process.env.PORT) || 3000;

// --- SUPABASE INITIALIZATION ---
function resolveSupabaseConfig(): { url: string; key: string; anonKey: string } {
  const url = process.env.SUPABASE_URL?.trim() || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.SUPABASE_ANON_KEY?.trim() || '';
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim() || '';

  if (!url || !key) {
    throw new Error('Konfigurasi Supabase (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) belum tersedia.');
  }
  return { url, key, anonKey };
}

let sbConfig = resolveSupabaseConfig();
let supabase: SupabaseClient = createClient(sbConfig.url, sbConfig.key, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { params: { eventsPerSecond: 20 } }
});
let activeRealtimeChannel: any = null;
let realtimeGeneration = 0;
let realtimeRetryTimer: ReturnType<typeof setTimeout> | null = null;
let realtimeRetryCount = 0;
const REALTIME_MAX_RETRIES = 2;

// --- CLUSTER-STATELESS SERVER SESSION & ENCRYPTION ENGINE ---
type UserRole = 'admin' | 'guru' | 'siswa';

interface AuthSession {
  token: string;
  role: UserRole;
  user: any;
  expiresAt: number;
  jti?: string;
  issuedAt?: number;
}

const authSessions = new Map<string, AuthSession>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const PROCESS_FALLBACK_SECRET = crypto.randomBytes(32);
const revokedSessionJtis = new Map<string, number>();
const revokedStudentBefore = new Map<string, number>();
let globalStudentResetAt = 0;

// Smart Ticket Queue (50 student logins/sec global pacer, stateless across instances)
const LOGIN_QUEUE_CAPACITY_PER_SEC = 50;
const LOGIN_QUEUE_MAX_WAIT_SEC = 60;
const loginSlotCounts = new Map<number, number>();
const consumedQueueJtis = new Map<string, number>();

// Ephemeral ECDH P-256 + HKDF-SHA256 + AES-256-GCM transport session store
interface TransportKeyEntry {
  aesKey: Buffer;
  expiresAt: number;
  seenNonces: Set<string>;
}
const transportKeys = new Map<string, TransportKeyEntry>();
const TRANSPORT_KEY_TTL_MS = 6 * 60 * 60 * 1000;
const TRANSPORT_SALT = Buffer.from('CBT-PRO-2026-TRANSPORT-V1', 'utf8');

function getClusterMasterSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(`SESSION:${envSecret}`, 'utf8').digest();
  }
  if (sbConfig?.key) {
    return crypto.createHash('sha256').update(`SB:${sbConfig.url}:${sbConfig.key}`, 'utf8').digest();
  }
  return PROCESS_FALLBACK_SECRET;
}

function getSessionSigningKey(): Buffer {
  return Buffer.from(
    crypto.hkdfSync('sha256', getClusterMasterSecret(), TRANSPORT_SALT, Buffer.from('AUTH_SESSION_V2', 'utf8'), 32)
  );
}

function getLoginQueueSigningKey(): Buffer {
  return Buffer.from(
    crypto.hkdfSync('sha256', getClusterMasterSecret(), TRANSPORT_SALT, Buffer.from('LOGIN_QUEUE_V2', 'utf8'), 32)
  );
}

function allocateLoginSlot(): { waitSeconds: number; position: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  for (let offset = 0; offset <= LOGIN_QUEUE_MAX_WAIT_SEC; offset++) {
    const bucket = nowSec + offset;
    const used = loginSlotCounts.get(bucket) || 0;
    if (used < LOGIN_QUEUE_CAPACITY_PER_SEC) {
      loginSlotCounts.set(bucket, used + 1);
      const position = offset === 0 ? used + 1 : offset * LOGIN_QUEUE_CAPACITY_PER_SEC + used + 1;
      return { waitSeconds: offset, position };
    }
  }
  return { waitSeconds: LOGIN_QUEUE_MAX_WAIT_SEC, position: LOGIN_QUEUE_MAX_WAIT_SEC * LOGIN_QUEUE_CAPACITY_PER_SEC + 1 };
}

function issueLoginQueueTicket(username: string, waitSeconds: number, position: number): string {
  const now = Date.now();
  const unlockAt = now + waitSeconds * 1000;
  const expiresAt = unlockAt + 90000;
  const jti = crypto.randomBytes(10).toString('hex');
  const payload = { jti, t: 'q', u: username.toLowerCase(), unlockAt, expiresAt, pos: position };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getLoginQueueSigningKey())
    .update(payloadB64, 'utf8')
    .digest('base64url');
  return `q2.${payloadB64}.${sigB64}`;
}

function issueLoginRetryPass(username: string): string {
  const now = Date.now();
  const expiresAt = now + 90000;
  const jti = crypto.randomBytes(10).toString('hex');
  const payload = { jti, t: 'r', u: username.toLowerCase(), expiresAt };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getLoginQueueSigningKey())
    .update(payloadB64, 'utf8')
    .digest('base64url');
  return `r2.${payloadB64}.${sigB64}`;
}

function verifyLoginTicket(
  token: string,
  expectedType: 'q' | 'r',
  username: string
): { valid: true; ready: boolean; remainSeconds: number; position: number; jti: string; expiresAt: number } | { valid: false } {
  if (!token) return { valid: false };
  const prefix = expectedType === 'q' ? 'q2.' : 'r2.';
  if (!token.startsWith(prefix)) return { valid: false };
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1] || !parts[2]) return { valid: false };
  try {
    const expectedSig = crypto.createHmac('sha256', getLoginQueueSigningKey()).update(parts[1], 'utf8').digest();
    const providedSig = Buffer.from(parts[2], 'base64url');
    if (expectedSig.length !== providedSig.length || !crypto.timingSafeEqual(expectedSig, providedSig)) {
      return { valid: false };
    }
    const parsed = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!parsed || parsed.t !== expectedType || parsed.u !== username.toLowerCase() || !parsed.jti) {
      return { valid: false };
    }
    const now = Date.now();
    const expiresAt = Number(parsed.expiresAt || 0);
    if (now > expiresAt || consumedQueueJtis.has(String(parsed.jti))) {
      return { valid: false };
    }
    if (expectedType === 'r') {
      return { valid: true, ready: true, remainSeconds: 0, position: 0, jti: String(parsed.jti), expiresAt };
    }
    const unlockAt = Number(parsed.unlockAt || 0);
    const ready = now >= unlockAt - 350;
    const remainSeconds = ready ? 0 : Math.max(1, Math.ceil((unlockAt - now) / 1000));
    return {
      valid: true,
      ready,
      remainSeconds,
      position: Number(parsed.pos || 1),
      jti: String(parsed.jti),
      expiresAt
    };
  } catch {
    return { valid: false };
  }
}

function getTransportWrapKey(): Buffer {
  return Buffer.from(
    crypto.hkdfSync('sha256', getClusterMasterSecret(), TRANSPORT_SALT, Buffer.from('TRANSPORT_KID_V2', 'utf8'), 32)
  );
}

function createSignedSessionToken(sessionRole: UserRole, userObj: any): AuthSession {
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const jti = crypto.randomBytes(12).toString('hex');
  const payloadObj = { jti, role: sessionRole, user: userObj, iat: now, exp: expiresAt };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(payloadB64, 'utf8')
    .digest('base64url');
  const token = `v2.${payloadB64}.${sigB64}`;
  const session: AuthSession = { token, role: sessionRole, user: userObj, expiresAt, jti, issuedAt: now };
  if (authSessions.size > 20000) {
    const oldest = authSessions.keys().next().value;
    if (oldest) authSessions.delete(oldest);
  }
  authSessions.set(token, session);
  return session;
}

function verifySignedSessionToken(token: string): AuthSession | null {
  if (!token.startsWith('v2.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
  const [, payloadB64, sigB64] = parts;
  try {
    const expectedSig = crypto.createHmac('sha256', getSessionSigningKey()).update(payloadB64, 'utf8').digest();
    const providedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== providedSig.length || !crypto.timingSafeEqual(expectedSig, providedSig)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || !parsed.role || !parsed.exp || Date.now() > Number(parsed.exp)) {
      return null;
    }
    if (parsed.jti && revokedSessionJtis.has(String(parsed.jti))) {
      return null;
    }
    const iat = Number(parsed.iat || 0);
    if (parsed.role === 'siswa') {
      if (globalStudentResetAt > 0 && iat <= globalStudentResetAt) return null;
      const nis = String(parsed.user?.NIS || '');
      const revokedTs = nis ? revokedStudentBefore.get(nis) : undefined;
      if (revokedTs && iat <= revokedTs) return null;
    }
    const session: AuthSession = {
      token,
      role: parsed.role,
      user: parsed.user,
      expiresAt: Number(parsed.exp),
      jti: parsed.jti ? String(parsed.jti) : undefined,
      issuedAt: iat
    };
    if (authSessions.size < 20000) {
      authSessions.set(token, session);
    }
    return session;
  } catch {
    return null;
  }
}

function wrapTransportKey(rawKid: string, aesKey: Buffer, expiresAt: number): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getTransportWrapKey(), iv);
  cipher.setAAD(Buffer.from(`KID:${rawKid}`, 'utf8'));
  const plain = JSON.stringify({ k: aesKey.toString('base64'), e: expiresAt });
  const ctWithTag = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return `v2.${rawKid}.${iv.toString('base64url')}.${ctWithTag.toString('base64url')}`;
}

function unwrapTransportKey(kid: string): TransportKeyEntry | null {
  if (!kid.startsWith('v2.')) return null;
  const parts = kid.split('.');
  if (parts.length !== 4) return null;
  const [, rawKid, ivB64, ctB64] = parts;
  try {
    const iv = Buffer.from(ivB64, 'base64url');
    const ctWithTag = Buffer.from(ctB64, 'base64url');
    if (iv.length !== 12 || ctWithTag.length < 16) return null;
    const ct = ctWithTag.subarray(0, ctWithTag.length - 16);
    const tag = ctWithTag.subarray(ctWithTag.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getTransportWrapKey(), iv);
    decipher.setAuthTag(tag);
    decipher.setAAD(Buffer.from(`KID:${rawKid}`, 'utf8'));
    const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain);
    const expiresAt = Number(parsed?.e || 0);
    if (!parsed?.k || !expiresAt || Date.now() > expiresAt) return null;
    const entry: TransportKeyEntry = {
      aesKey: Buffer.from(String(parsed.k), 'base64'),
      expiresAt,
      seenNonces: new Set<string>()
    };
    if (transportKeys.size < 20000) {
      transportKeys.set(kid, entry);
    }
    return entry;
  } catch {
    return null;
  }
}

// Deduplicate API + Supabase Realtime student:new notifications
const recentNotifiedNewNis = new Map<string, number>();

// In-memory cache + throttled durable cloud draft persistence for Android & multi-instance safety
const activeExamAnswers = new Map<string, Record<string, any>>();
const draftLastPersistedAt = new Map<string, number>();
const draftPersistInFlight = new Set<string>();
const DRAFT_PERSIST_INTERVAL_MS = 75000;
const MAX_STORAGE_DRAFT_CONCURRENCY = 10;
let activeStorageDraftUploads = 0;
const storageDraftWaitQueue: Array<() => void> = [];

function acquireStorageDraftSlot(): Promise<void> {
  if (activeStorageDraftUploads < MAX_STORAGE_DRAFT_CONCURRENCY) {
    activeStorageDraftUploads++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    storageDraftWaitQueue.push(() => {
      activeStorageDraftUploads++;
      resolve();
    });
  });
}

function releaseStorageDraftSlot() {
  activeStorageDraftUploads = Math.max(0, activeStorageDraftUploads - 1);
  const next = storageDraftWaitQueue.shift();
  if (next) next();
}

function sessionKey(nis: string, mapelId: string) {
  return `${nis}::${mapelId}`;
}

function buildDraftStoragePath(nis: string, mapelId: string): string {
  const safePart = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'item';
  return `drafts/${safePart(mapelId)}/${safePart(nis)}.json`;
}

function scheduleDurableDraftPersist(nis: string, mapelId: string, answers: Record<string, any>, force = false) {
  const key = sessionKey(nis, mapelId);
  if (draftPersistInFlight.has(key)) return;
  const now = Date.now();
  const lastAt = draftLastPersistedAt.get(key) || 0;
  if (!force && now - lastAt < DRAFT_PERSIST_INTERVAL_MS) return;

  draftLastPersistedAt.set(key, now);
  draftPersistInFlight.add(key);
  const pathStr = buildDraftStoragePath(nis, mapelId);

  Promise.resolve()
    .then(async () => {
      await acquireStorageDraftSlot();
      try {
        // Read latest answers from RAM; skip upload if session already submitted and cleared
        const latest = activeExamAnswers.get(key);
        if (!latest && !force) return;
        const payload = latest || answers;
        const body = Buffer.from(JSON.stringify({ updatedAt: Date.now(), answers: payload }), 'utf8');
        await supabase.storage.from('cbt-assets').upload(pathStr, body, { contentType: 'application/json', upsert: true });
      } finally {
        releaseStorageDraftSlot();
      }
    })
    .catch(() => {})
    .finally(() => {
      draftPersistInFlight.delete(key);
    });
}

async function loadExamDraftAnswers(nis: string, mapelId: string): Promise<Record<string, any>> {
  const key = sessionKey(nis, mapelId);
  const inRam = activeExamAnswers.get(key);
  if (inRam && Object.keys(inRam).length > 0) {
    return inRam;
  }
  try {
    const pathStr = buildDraftStoragePath(nis, mapelId);
    const { data, error } = await supabase.storage.from('cbt-assets').download(pathStr);
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text);
      if (parsed?.answers && typeof parsed.answers === 'object') {
        const merged = { ...(parsed.answers as Record<string, any>), ...(inRam || {}) };
        activeExamAnswers.set(key, merged);
        return merged;
      }
    }
  } catch {
    // Draft may not exist yet
  }
  return inRam || {};
}

function deleteDurableDraft(nis: string, mapelId: string) {
  const key = sessionKey(nis, mapelId);
  draftLastPersistedAt.delete(key);
  const pathStr = buildDraftStoragePath(nis, mapelId);
  supabase.storage
    .from('cbt-assets')
    .remove([pathStr])
    .catch(() => {});
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      cookies[k] = decodeURIComponent(v);
    }
  });
  return cookies;
}

function getSessionFromToken(token?: string | null): AuthSession | null {
  if (!token) return null;
  const sess = authSessions.get(token);
  if (sess) {
    if (Date.now() > sess.expiresAt) {
      authSessions.delete(token);
      return null;
    }
    if (sess.jti && revokedSessionJtis.has(sess.jti)) {
      authSessions.delete(token);
      return null;
    }
    if (sess.role === 'siswa') {
      const iat = sess.issuedAt || 0;
      const nis = String(sess.user?.NIS || '');
      const revokedTs = nis ? revokedStudentBefore.get(nis) : undefined;
      if ((globalStudentResetAt > 0 && iat <= globalStudentResetAt) || (revokedTs && iat <= revokedTs)) {
        authSessions.delete(token);
        return null;
      }
    }
    return sess;
  }
  return verifySignedSessionToken(token);
}

function getSessionFromRequest(req: Request): AuthSession | null {
  let token: string | undefined;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }
  if (!token) {
    const cookies = parseCookies(req.headers.cookie);
    token = cookies['cbt_session'];
  }
  return getSessionFromToken(token);
}

function isOriginValid(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      const parsed = new URL(origin);
      return parsed.host === host;
    } catch {
      return false;
    }
  }
  return Boolean(req.headers.authorization?.startsWith('Bearer '));
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const sess = getSessionFromRequest(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: 'Akses ditolak. Silakan login sebagai Admin/Proktor.' });
  }
  if (sess.role !== 'admin') {
    return res.status(403).json({ success: false, error: 'Akses ditolak. Fitur ini khusus Admin/Proktor.' });
  }
  if (!isOriginValid(req)) {
    return res.status(403).json({ success: false, error: 'Permintaan tidak valid (Origin check).' });
  }
  (req as any).session = sess;
  next();
}

function requireStaffRead(req: Request, res: Response, next: NextFunction) {
  const sess = getSessionFromRequest(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: 'Akses ditolak. Silakan login terlebih dahulu.' });
  }
  if (sess.role !== 'admin' && sess.role !== 'guru') {
    return res.status(403).json({ success: false, error: 'Akses ditolak. Khusus Admin/Proktor atau Guru.' });
  }
  if (!isOriginValid(req)) {
    return res.status(403).json({ success: false, error: 'Permintaan tidak valid (Origin check).' });
  }
  (req as any).session = sess;
  next();
}

function requireStudent(req: Request, res: Response, next: NextFunction) {
  const sess = getSessionFromRequest(req);
  if (!sess || sess.role !== 'siswa') {
    return res.status(401).json({ success: false, error: 'Sesi siswa tidak valid. Silakan login kembali.' });
  }
  if (!isOriginValid(req)) {
    return res.status(403).json({ success: false, error: 'Permintaan tidak valid (Origin check).' });
  }
  const requestedNis = req.params.nis || req.body?.NIS;
  if (requestedNis && String(requestedNis) !== String(sess.user.NIS)) {
    return res.status(403).json({ success: false, error: 'Akses ditolak untuk NIS siswa lain.' });
  }
  (req as any).session = sess;
  next();
}

function safeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// --- HIGH-CONCURRENCY CACHES & BOUNDED WRITE QUEUE (2,000+ STUDENTS) ---
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

let configCache: CacheEntry<Pengaturan> | null = null;
let configInFlight: Promise<Pengaturan> | null = null;

interface WaveScheduleConfig {
  gelombangAktif: boolean;
  jedaMenit: number;
  jumlahGelombang: number;
  offsetJenjangMenit: number;
}

const DEFAULT_WAVE_CONFIG: WaveScheduleConfig = {
  gelombangAktif: false,
  jedaMenit: 2,
  jumlahGelombang: 4,
  offsetJenjangMenit: 2
};

let waveConfigCache: CacheEntry<WaveScheduleConfig> | null = null;
let waveConfigInFlight: Promise<WaveScheduleConfig> | null = null;

interface SessionSplitConfig {
  sesiModeAktif: boolean;
  sesiPembagian: 'otomatis' | 'kelas';
  sesi1Kelas: string[];
  sesiKontrolMode: 'manual' | 'jadwal';
  sesiAktifManual: '1' | '2' | 'semua';
  sesi1JamMulai: string;
  sesi1JamSelesai: string;
  sesi2JamMulai: string;
  sesi2JamSelesai: string;
  antreanMuatDanKirimDetik: number;
}

const DEFAULT_SESSION_SPLIT_CONFIG: SessionSplitConfig = {
  sesiModeAktif: false,
  sesiPembagian: 'otomatis',
  sesi1Kelas: [],
  sesiKontrolMode: 'manual',
  sesiAktifManual: '1',
  sesi1JamMulai: '07:30',
  sesi1JamSelesai: '09:30',
  sesi2JamMulai: '10:00',
  sesi2JamSelesai: '12:00',
  antreanMuatDanKirimDetik: 10
};

let sessionSplitCache: CacheEntry<SessionSplitConfig> | null = null;
let sessionSplitInFlight: Promise<SessionSplitConfig> | null = null;

let mapelCache: CacheEntry<MataPelajaran[]> | null = null;
let mapelInFlight: Promise<MataPelajaran[]> | null = null;

const soalCacheByMapel = new Map<string, CacheEntry<Soal[]>>();
const soalInFlightByMapel = new Map<string, Promise<Soal[]>>();
let allSoalCache: CacheEntry<Soal[]> | null = null;
let allSoalInFlight: Promise<Soal[]> | null = null;

let siswaCache: CacheEntry<{ list: Siswa[]; byNis: Map<string, Siswa> }> | null = null;
let siswaInFlight: Promise<Siswa[]> | null = null;

let sesiCache: CacheEntry<any[]> | null = null;
let sesiInFlight: Promise<any[]> | null = null;

let hasilRawCache: CacheEntry<any[]> | null = null;
let hasilRawInFlight: Promise<any[]> | null = null;

let hasilSummaryCache: CacheEntry<any[]> | null = null;
let hasilSummaryInFlight: Promise<any[]> | null = null;

const essayImageCache = new Map<string, { buf: Buffer; mime: string; expiresAt: number }>();
const ESSAY_IMAGE_KEY_REGEX = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.(jpg|png|webp)$/;

function invalidateConfigCache() {
  configCache = null;
}
function invalidateWaveConfigCache() {
  waveConfigCache = null;
  sessionSplitCache = null;
  configCache = null;
}
function invalidateMapelCache() {
  mapelCache = null;
}
function invalidateSoalCache(mapelId?: string) {
  allSoalCache = null;
  if (mapelId) {
    soalCacheByMapel.delete(mapelId);
  } else {
    soalCacheByMapel.clear();
  }
}
function invalidateSiswaCache() {
  siswaCache = null;
}
function invalidateSesiCache() {
  sesiCache = null;
}
function invalidateHasilCache() {
  hasilRawCache = null;
  hasilSummaryCache = null;
}

function patchSiswaInCache(nis: string, patch: Partial<Siswa>) {
  if (!siswaCache) return;
  const key = String(nis);
  const existing = siswaCache.data.byNis.get(key);
  if (existing) {
    Object.assign(existing, patch);
  }
}

// Timeout + separate Read/Write concurrency pools so no single slow request can hold a lock/slot forever
const MAX_DB_WRITE_CONCURRENCY = 40;
const MAX_DB_READ_CONCURRENCY = 80;
const SLOT_WAIT_TIMEOUT_MS = 45000;
const DB_OP_TIMEOUT_MS = 20000;

let activeDbWrites = 0;
const dbWriteWaitQueue: Array<() => void> = [];
let activeDbReads = 0;
const dbReadWaitQueue: Array<() => void> = [];

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function withSlot<T>(
  kind: 'read' | 'write',
  task: () => Promise<T>
): Promise<T> {
  const max = kind === 'write' ? MAX_DB_WRITE_CONCURRENCY : MAX_DB_READ_CONCURRENCY;
  const isBusy = () => (kind === 'write' ? activeDbWrites >= max : activeDbReads >= max);
  const queue = kind === 'write' ? dbWriteWaitQueue : dbReadWaitQueue;

  if (isBusy()) {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        const idx = queue.indexOf(onGrant);
        if (idx >= 0) queue.splice(idx, 1);
        reject(new Error(`Antrean ${kind} database penuh (timeout)`));
      }, SLOT_WAIT_TIMEOUT_MS);

      const onGrant = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      queue.push(onGrant);
    });
  }

  if (kind === 'write') activeDbWrites++;
  else activeDbReads++;

  try {
    return await withTimeout(task(), DB_OP_TIMEOUT_MS, `Supabase ${kind}`);
  } finally {
    if (kind === 'write') activeDbWrites--;
    else activeDbReads--;
    const next = queue.shift();
    if (next) next();
  }
}

async function runWithRetryKind<T>(
  kind: 'read' | 'write',
  fn: () => Promise<T>,
  retries = 5
): Promise<T> {
  let lastErr: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await withSlot(kind, fn);
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err || '');
      const status = Number(err?.status || err?.code || 0);
      const isTransient =
        status === 429 ||
        status === 408 ||
        status >= 500 ||
        /timeout|network|fetch failed|econnreset|etimedout|rate|too many|connection|lock|antrean/i.test(msg);
      if (!isTransient || attempt === retries) {
        throw err;
      }
      const delayMs = Math.min(3500, 150 * Math.pow(2, attempt) + Math.floor(Math.random() * 180));
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

function runWithRetry<T>(fn: () => Promise<T>, retries = 5): Promise<T> {
  return runWithRetryKind('write', fn, retries);
}

function runReadWithRetry<T>(fn: () => Promise<T>, retries = 4): Promise<T> {
  return runWithRetryKind('read', fn, retries);
}

// Per-student exam submission dedup lock (prevents double-submit races between timer/exit/manual/ws/auto-finalize)
const inFlightSubmissions = new Map<string, Promise<HasilUjian>>();
const recentCompletedResults = new Map<string, { result: HasilUjian; expiresAt: number }>();

// Track closed mapel timestamps & Server-Side Auto-Finalize Draft (90s grace after close/expiry)
const mapelClosedAt = new Map<string, number>();
const AUTO_FINALIZE_GRACE_MS = 90 * 1000;
let autoFinalizeInFlight = false;

// --- WEBSOCKET REALTIME HUB ---
interface TrackedSocket {
  ws: WebSocket;
  role: UserRole;
  nis?: string;
  isAlive: boolean;
}

const trackedSockets = new Set<TrackedSocket>();

export interface RealtimePayload {
  type:
    | 'connected'
    | 'db:config'
    | 'db:mapel'
    | 'db:soal'
    | 'db:siswa'
    | 'db:hasil'
    | 'db:sesi'
    | 'exam:closed'
    | 'student:new';
  table?: string;
  mapelId?: string;
  nis?: string;
  nama?: string;
  kelas?: string;
  tingkat?: string;
  count?: number;
  action?: string;
  aktif?: boolean;
  timestamp?: string;
}

function broadcastRealtime(
  event: RealtimePayload,
  target: 'all' | 'admin' | 'staff' | { nis: string } = 'all'
) {
  const payload = JSON.stringify({
    ...event,
    timestamp: event.timestamp || new Date().toISOString()
  });

  for (const client of trackedSockets) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;

    if (target === 'admin' && client.role !== 'admin') continue;
    if (target === 'staff' && client.role !== 'admin' && client.role !== 'guru') continue;
    if (typeof target === 'object' && target !== null) {
      if (client.role !== 'admin' && client.role !== 'guru' && client.nis !== target.nis) continue;
    }

    try {
      client.ws.send(payload);
    } catch {
      // Ignore broken socket
    }
  }
}

function markRecentNewNis(nisList: string[]) {
  const exp = Date.now() + 8000;
  for (const n of nisList) {
    if (n) recentNotifiedNewNis.set(String(n), exp);
  }
}

function wasRecentlyNotifiedNewNis(nis?: string): boolean {
  if (!nis) return false;
  const exp = recentNotifiedNewNis.get(String(nis));
  if (!exp) return false;
  if (Date.now() > exp) {
    recentNotifiedNewNis.delete(String(nis));
    return false;
  }
  return true;
}

// --- TIMEZONE & AUTO-SCHEDULE HELPERS (Asia/Jakarta WIB UTC+7) ---
function parseWIBTimestamp(dtStr?: string | null): number | null {
  if (!dtStr || !dtStr.trim()) return null;
  const clean = dtStr.trim();
  if (/([zZ]|[+-]\d{2}:\d{2})$/.test(clean)) {
    const t = Date.parse(clean);
    return Number.isNaN(t) ? null : t;
  }
  const normalized = clean.length === 16 ? `${clean}:00+07:00` : `${clean}+07:00`;
  const t = Date.parse(normalized);
  return Number.isNaN(t) ? null : t;
}

let scheduleSyncInFlight: Promise<void> | null = null;
let lastScheduleSyncAt = 0;

async function syncAutoSchedules(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastScheduleSyncAt < 3500) {
    return;
  }
  if (scheduleSyncInFlight) {
    return scheduleSyncInFlight;
  }

  scheduleSyncInFlight = withTimeout(
    (async () => {
      try {
        lastScheduleSyncAt = Date.now();
        const { data: mapels, error } = await supabase
          .from('mapel')
          .select('*')
          .eq('auto_jadwal', 'Otomatis');

        if (error || !mapels || mapels.length === 0) return;

        const nowMs = Date.now();
        for (const m of mapels) {
          const startMs = parseWIBTimestamp(m.jadwal);
          if (startMs === null) continue;

          const endMs = parseWIBTimestamp(m.jadwal_selesai);
          let shouldBeActive = false;
          if (endMs !== null) {
            shouldBeActive = nowMs >= startMs && nowMs <= endMs;
          } else {
            shouldBeActive = nowMs >= startMs;
          }

          const targetStatus = shouldBeActive ? 'Aktif' : 'Tidak Aktif';
          if (m.status_aktif !== targetStatus) {
            await supabase
              .from('mapel')
              .update({ status_aktif: targetStatus, updated_at: new Date().toISOString() })
              .eq('id_mapel', m.id_mapel);

            invalidateMapelCache();
            if (targetStatus === 'Tidak Aktif') {
              mapelClosedAt.set(String(m.id_mapel), Date.now());
              broadcastRealtime({ type: 'exam:closed', table: 'mapel', mapelId: String(m.id_mapel), aktif: false }, 'all');
            } else {
              mapelClosedAt.delete(String(m.id_mapel));
            }
            broadcastRealtime({ type: 'db:mapel', table: 'mapel', mapelId: String(m.id_mapel), aktif: targetStatus === 'Aktif' }, 'all');
          }
        }
      } catch (err) {
        console.warn('[AutoJadwal] Sync warning:', err);
      } finally {
        scheduleSyncInFlight = null;
      }
    })(),
    10000,
    'AutoJadwal'
  ).catch((err) => {
    scheduleSyncInFlight = null;
    console.warn('[AutoJadwal] Timeout warning:', err);
  });

  return scheduleSyncInFlight;
}

// --- DATA MAPPERS (SUPABASE <-> APP TYPES) ---
function mapConfigRow(row: any): Pengaturan {
  return {
    namaSekolah: row?.nama_sekolah || 'SMK NEGERI INDONESIA',
    judulKegiatan: row?.judul_kegiatan || 'ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT',
    logoSekolah: row?.logo_id || '',
    antiKecuranganAktif: (row?.anti_cheat || 'On').toLowerCase() === 'on',
    layarPenuhAktif: (row?.fullscreen || 'On').toLowerCase() === 'on',
    tampilNilai: (row?.tampil_nilai || 'Off').toLowerCase() === 'on',
    autoSubmitExit: (row?.auto_submit_exit || 'Off').toLowerCase() === 'on'
  };
}

function mapSiswaRow(row: any): Siswa {
  return {
    NIS: String(row.nis),
    nama: row.nama || '',
    kelas: row.kelas || '',
    tingkat: String(row.tingkat || '10'),
    konsentrasiKeahlian: row.konsentrasi || 'Umum',
    statusBlokir: row.status_blokir || '',
    cheatAttempts: Number(row.pelanggaran || 0)
  };
}

function mapMapelRow(row: any): MataPelajaran {
  const isAuto = row.auto_jadwal === 'Otomatis';
  let aktif = row.status_aktif === 'Aktif';
  if (isAuto) {
    const startMs = parseWIBTimestamp(row.jadwal);
    if (startMs !== null) {
      const endMs = parseWIBTimestamp(row.jadwal_selesai);
      const nowMs = Date.now();
      aktif = endMs !== null ? nowMs >= startMs && nowMs <= endMs : nowMs >= startMs;
    }
  }
  return {
    id: String(row.id_mapel),
    nama: row.nama_mapel || '',
    tingkat: String(row.tingkat || '10'),
    aktif,
    jadwal: row.jadwal || '',
    jadwalSelesai: row.jadwal_selesai || '',
    autoJadwal: isAuto ? 'Otomatis' : 'Manual',
    durasi: Number(row.durasi) || 60,
    acakSoal: row.acak_soal === 'Acak',
    updatedAt: row.updated_at || undefined
  };
}

function dbTipeToAppTipe(dbTipe: string): TipeSoal {
  const t = (dbTipe || '').toLowerCase();
  if (t.includes('benar/salah') || t.includes('kategori')) return 'pg_kategori';
  if (t.includes('kompleks')) return 'pg_kompleks';
  if (t.includes('jodoh')) return 'menjodohkan';
  if (t.includes('esai') || t.includes('essay') || t.includes('uraian')) return 'essay';
  return 'pg';
}

function appTipeToDbTipe(appTipe: TipeSoal): string {
  switch (appTipe) {
    case 'pg':
      return 'Pilihan Ganda';
    case 'pg_kompleks':
      return 'PG Kompleks';
    case 'pg_kategori':
      return 'PG Kompleks Benar/Salah';
    case 'menjodohkan':
      return 'Menjodohkan';
    case 'essay':
      return 'Esai';
    default:
      return 'Pilihan Ganda';
  }
}

function mapSoalRow(row: any): Soal {
  const tipe = dbTipeToAppTipe(row.tipe);
  const rawOpsi = row.opsi || {};
  const rawKunci = row.kunci ?? '';

  let opsiPG: string[] | undefined;
  let opsiPGKompleks: string[] | undefined;
  let opsiPGKategori: { id: string; pernyataan: string }[] | undefined;
  let opsiMenjodohkan: { kiri: string[]; kanan: string[] } | undefined;
  let kunciJawaban: any = rawKunci;

  if (tipe === 'pg') {
    if (Array.isArray(rawOpsi)) {
      opsiPG = rawOpsi.map(String);
    } else if (typeof rawOpsi === 'object') {
      const keys = Object.keys(rawOpsi).sort();
      opsiPG = keys.map((k) => String(rawOpsi[k]));
      if (typeof rawKunci === 'string' && rawOpsi[rawKunci] !== undefined) {
        kunciJawaban = String(rawOpsi[rawKunci]);
      }
    }
  } else if (tipe === 'pg_kompleks') {
    if (Array.isArray(rawOpsi)) {
      opsiPGKompleks = rawOpsi.map(String);
    } else if (typeof rawOpsi === 'object') {
      const keys = Object.keys(rawOpsi).sort();
      opsiPGKompleks = keys.map((k) => String(rawOpsi[k]));
      if (typeof rawKunci === 'string') {
        const parts = rawKunci.split(',').map((s) => s.trim()).filter(Boolean);
        kunciJawaban = parts.map((p) => (rawOpsi[p] !== undefined ? String(rawOpsi[p]) : p));
      } else if (Array.isArray(rawKunci)) {
        kunciJawaban = rawKunci.map(String);
      }
    }
  } else if (tipe === 'pg_kategori') {
    if (Array.isArray(rawOpsi)) {
      opsiPGKategori = rawOpsi.map((item: any, idx: number) =>
        typeof item === 'string'
          ? { id: `S${idx + 1}`, pernyataan: item }
          : { id: item.id || `S${idx + 1}`, pernyataan: String(item.pernyataan || '') }
      );
    } else if (typeof rawOpsi === 'object') {
      const keys = Object.keys(rawOpsi).sort((a, b) => {
        const na = parseInt(a.replace(/\D/g, ''), 10) || 0;
        const nb = parseInt(b.replace(/\D/g, ''), 10) || 0;
        return na - nb || a.localeCompare(b);
      });
      opsiPGKategori = keys.map((k) => ({ id: k, pernyataan: String(rawOpsi[k]) }));
    }
    if (typeof rawKunci === 'string') {
      try {
        kunciJawaban = JSON.parse(rawKunci);
      } catch {
        kunciJawaban = {};
      }
    } else if (typeof rawKunci === 'object' && rawKunci !== null) {
      kunciJawaban = rawKunci;
    } else {
      kunciJawaban = {};
    }
  } else if (tipe === 'menjodohkan') {
    if (rawOpsi && rawOpsi.premis && rawOpsi.respons) {
      const pKeys = Object.keys(rawOpsi.premis).sort((a, b) => {
        const na = parseInt(a.replace(/\D/g, ''), 10) || 0;
        const nb = parseInt(b.replace(/\D/g, ''), 10) || 0;
        return na - nb || a.localeCompare(b);
      });
      const rKeys = Object.keys(rawOpsi.respons).sort((a, b) => {
        const na = parseInt(a.replace(/\D/g, ''), 10) || 0;
        const nb = parseInt(b.replace(/\D/g, ''), 10) || 0;
        return na - nb || a.localeCompare(b);
      });
      opsiMenjodohkan = {
        kiri: pKeys.map((k) => String(rawOpsi.premis[k])),
        kanan: rKeys.map((k) => String(rawOpsi.respons[k]))
      };
      let parsedKey: Record<string, string> = {};
      if (typeof rawKunci === 'string') {
        try {
          parsedKey = JSON.parse(rawKunci);
        } catch {
          parsedKey = {};
        }
      } else if (typeof rawKunci === 'object' && rawKunci !== null) {
        parsedKey = rawKunci;
      }
      const mappedKey: Record<string, string> = {};
      Object.entries(parsedKey).forEach(([pKey, rKey]) => {
        const leftText = rawOpsi.premis[pKey] ?? pKey;
        const rightText = rawOpsi.respons[rKey] ?? rKey;
        mappedKey[String(leftText)] = String(rightText);
      });
      kunciJawaban = mappedKey;
    } else if (rawOpsi && rawOpsi.kiri && rawOpsi.kanan) {
      opsiMenjodohkan = rawOpsi;
      if (typeof rawKunci === 'string') {
        try {
          kunciJawaban = JSON.parse(rawKunci);
        } catch {
          kunciJawaban = {};
        }
      }
    }
  }

  return {
    id: String(row.id),
    noUrut: Number(row.no_urut) || 1,
    mapelId: String(row.id_mapel),
    tingkat: String(row.tingkat || '10'),
    tipe,
    pertanyaan: row.pertanyaan || '',
    opsiPG,
    opsiPGKompleks,
    opsiPGKategori,
    opsiMenjodohkan,
    kunciJawaban,
    bobot: Number(row.bobot) || 1,
    image: row.gambar || undefined
  };
}

function appSoalToDbPayload(soal: Partial<Soal>, fallbackNoUrut: number) {
  const tipe = soal.tipe || 'pg';
  const dbTipe = appTipeToDbTipe(tipe);
  let opsi: any = {};
  let kunci = '';

  if (tipe === 'pg') {
    const arr = soal.opsiPG || [];
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const obj: Record<string, string> = {};
    let matchedLetter = '';
    arr.forEach((val, idx) => {
      const letter = letters[idx] || `O${idx + 1}`;
      obj[letter] = val;
      if (val === soal.kunciJawaban) {
        matchedLetter = letter;
      }
    });
    opsi = obj;
    kunci = matchedLetter || String(soal.kunciJawaban || '');
  } else if (tipe === 'pg_kompleks') {
    const arr = soal.opsiPGKompleks || [];
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const obj: Record<string, string> = {};
    const matchedLetters: string[] = [];
    const ansArr = Array.isArray(soal.kunciJawaban) ? soal.kunciJawaban : [];
    arr.forEach((val, idx) => {
      const letter = letters[idx] || `O${idx + 1}`;
      obj[letter] = val;
      if (ansArr.includes(val)) {
        matchedLetters.push(letter);
      }
    });
    opsi = obj;
    kunci = matchedLetters.join(',');
  } else if (tipe === 'pg_kategori') {
    const items = soal.opsiPGKategori || [];
    const obj: Record<string, string> = {};
    const keyObj: Record<string, string> = {};
    const rawKey = soal.kunciJawaban && typeof soal.kunciJawaban === 'object' ? soal.kunciJawaban : {};
    items.forEach((item, idx) => {
      const sid = item.id || `S${idx + 1}`;
      obj[sid] = item.pernyataan;
      keyObj[sid] = rawKey[sid] === 'Salah' ? 'Salah' : 'Benar';
    });
    opsi = obj;
    kunci = JSON.stringify(keyObj);
  } else if (tipe === 'menjodohkan') {
    const rawKey = soal.kunciJawaban && typeof soal.kunciJawaban === 'object' ? soal.kunciJawaban : {};
    const kiriList = soal.opsiMenjodohkan?.kiri || Object.keys(rawKey);
    const kananList = soal.opsiMenjodohkan?.kanan || Object.values(rawKey).map(String);

    const premis: Record<string, string> = {};
    const respons: Record<string, string> = {};
    const keyMap: Record<string, string> = {};

    kananList.forEach((rText, idx) => {
      respons[`R${idx + 1}`] = String(rText);
    });

    kiriList.forEach((lText, idx) => {
      const pKey = `P${idx + 1}`;
      premis[pKey] = String(lText);
      const targetRight = rawKey[lText];
      let rIdx = kananList.findIndex((r) => r === targetRight);
      if (rIdx === -1 && targetRight !== undefined) {
        const cleanTarget = String(targetRight).trim();
        rIdx = kananList.findIndex((r) => String(r).trim() === cleanTarget);
      }
      if (rIdx !== -1) {
        keyMap[pKey] = `R${rIdx + 1}`;
      }
    });

    opsi = { premis, respons };
    kunci = JSON.stringify(keyMap);
  } else {
    opsi = {};
    kunci = String(soal.kunciJawaban || '');
  }

  return {
    no_urut: Number(soal.noUrut) > 0 ? Number(soal.noUrut) : fallbackNoUrut,
    id_mapel: soal.mapelId,
    tingkat: soal.tingkat || '10',
    tipe: dbTipe,
    pertanyaan: soal.pertanyaan || '',
    opsi,
    kunci,
    bobot: Number(soal.bobot) || 1,
    gambar: soal.image || ''
  };
}

function mapHasilRow(row: any, mapelMap: Map<string, MataPelajaran>, siswaMap: Map<string, Siswa>): HasilUjian {
  const detail = row.jawaban_detail || {};
  const isWrapped = detail && typeof detail === 'object' && ('answers' in detail || 'status' in detail);
  const answers = isWrapped ? (detail.answers || {}) : detail;
  const statusRaw = isWrapped && detail.status ? detail.status : 'selesai';
  const mapel = mapelMap.get(String(row.id_mapel));
  const siswa = siswaMap.get(String(row.nis));

  return {
    id: String(row.id),
    NIS: String(row.nis),
    namaSiswa: row.nama || siswa?.nama || String(row.nis),
    kelasSiswa: row.kelas || siswa?.kelas || '-',
    tingkatSiswa: String(row.tingkat || siswa?.tingkat || '-'),
    konsentrasiKeahlian: (isWrapped && detail.konsentrasi) || siswa?.konsentrasiKeahlian || '-',
    mapelId: String(row.id_mapel),
    namaMapel: mapel?.nama || String(row.id_mapel),
    jawabanSiswa: answers,
    nilai: Number(row.skor || 0),
    status: statusRaw,
    waktuSelesai: row.waktu_selesai || new Date().toISOString()
  };
}

// --- PAGINATED + COALESCED + CACHED SUPABASE READ HELPERS (SAFE FOR 2,000+ STUDENTS) ---
async function getCachedWaveConfig(): Promise<WaveScheduleConfig> {
  if (waveConfigCache && Date.now() < waveConfigCache.expiresAt) {
    return waveConfigCache.data;
  }
  if (waveConfigInFlight) return waveConfigInFlight;
  waveConfigInFlight = (async () => {
    try {
      const { data, error } = await supabase.storage.from('cbt-assets').download('system/wave-schedule.json');
      if (!error && data) {
        const text = await data.text();
        const parsed = JSON.parse(text);
        const normalized: WaveScheduleConfig = {
          gelombangAktif: false,
          jedaMenit: Math.max(1, Math.min(15, Number(parsed?.jedaMenit) || 2)),
          jumlahGelombang: Math.max(1, Math.min(8, Number(parsed?.jumlahGelombang) || 4)),
          offsetJenjangMenit: Math.max(0, Math.min(15, Number(parsed?.offsetJenjangMenit ?? 2)))
        };
        waveConfigCache = { data: normalized, expiresAt: Date.now() + 60000 };
        return normalized;
      }
    } catch {
      // File may not exist yet; use default config silently
    } finally {
      waveConfigInFlight = null;
    }
    waveConfigCache = { data: { ...DEFAULT_WAVE_CONFIG }, expiresAt: Date.now() + 60000 };
    return { ...DEFAULT_WAVE_CONFIG };
  })();
  return waveConfigInFlight;
}

async function saveWaveConfig(nextCfg: WaveScheduleConfig): Promise<void> {
  const normalized: WaveScheduleConfig = {
    gelombangAktif: Boolean(nextCfg.gelombangAktif),
    jedaMenit: Math.max(1, Math.min(15, Math.round(Number(nextCfg.jedaMenit) || 2))),
    jumlahGelombang: Math.max(1, Math.min(8, Math.round(Number(nextCfg.jumlahGelombang) || 4))),
    offsetJenjangMenit: Math.max(0, Math.min(15, Math.round(Number(nextCfg.offsetJenjangMenit ?? 0))))
  };
  const bodyBuf = Buffer.from(JSON.stringify(normalized), 'utf8');
  const { error } = await supabase.storage
    .from('cbt-assets')
    .upload('system/wave-schedule.json', bodyBuf, { contentType: 'application/json', upsert: true });
  if (error) {
    console.warn('[WaveConfig] Storage upload warning:', error.message);
  }
  waveConfigCache = { data: normalized, expiresAt: Date.now() + 60000 };
  invalidateConfigCache();
}

function normalizeHhmm(val: unknown, fallback: string): string {
  const s = String(val ?? '').trim();
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s);
  if (!m) return fallback;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function normalizeSessionSplitConfig(raw: any): SessionSplitConfig {
  const def = DEFAULT_SESSION_SPLIT_CONFIG;
  if (!raw || typeof raw !== 'object') return { ...def, sesi1Kelas: [] };
  const rawKelas = Array.isArray(raw.sesi1Kelas) ? raw.sesi1Kelas : [];
  const seen = new Set<string>();
  const sesi1Kelas: string[] = [];
  for (const item of rawKelas) {
    const ck = String(item || '').trim();
    if (ck && !seen.has(ck.toLowerCase())) {
      seen.add(ck.toLowerCase());
      sesi1Kelas.push(ck);
    }
  }
  const antrean =
    raw.antreanMuatDanKirimDetik !== undefined
      ? Math.max(0, Math.min(30, Math.round(Number(raw.antreanMuatDanKirimDetik) || 0)))
      : def.antreanMuatDanKirimDetik;
  return {
    sesiModeAktif: Boolean(raw.sesiModeAktif),
    sesiPembagian: raw.sesiPembagian === 'kelas' ? 'kelas' : 'otomatis',
    sesi1Kelas,
    sesiKontrolMode: raw.sesiKontrolMode === 'jadwal' ? 'jadwal' : 'manual',
    sesiAktifManual: raw.sesiAktifManual === '2' || raw.sesiAktifManual === 'semua' ? raw.sesiAktifManual : '1',
    sesi1JamMulai: normalizeHhmm(raw.sesi1JamMulai, def.sesi1JamMulai),
    sesi1JamSelesai: normalizeHhmm(raw.sesi1JamSelesai, def.sesi1JamSelesai),
    sesi2JamMulai: normalizeHhmm(raw.sesi2JamMulai, def.sesi2JamMulai),
    sesi2JamSelesai: normalizeHhmm(raw.sesi2JamSelesai, def.sesi2JamSelesai),
    antreanMuatDanKirimDetik: antrean
  };
}

async function getCachedSessionSplitConfig(): Promise<SessionSplitConfig> {
  if (sessionSplitCache && Date.now() < sessionSplitCache.expiresAt) {
    return sessionSplitCache.data;
  }
  if (sessionSplitInFlight) return sessionSplitInFlight;
  sessionSplitInFlight = (async () => {
    try {
      const { data, error } = await supabase.storage.from('cbt-assets').download('system/session-split.json');
      if (!error && data) {
        const text = await data.text();
        const normalized = normalizeSessionSplitConfig(JSON.parse(text));
        sessionSplitCache = { data: normalized, expiresAt: Date.now() + 30000 };
        return normalized;
      }
    } catch {
      // File may not exist yet
    } finally {
      sessionSplitInFlight = null;
    }
    const def = { ...DEFAULT_SESSION_SPLIT_CONFIG, sesi1Kelas: [] };
    sessionSplitCache = { data: def, expiresAt: Date.now() + 30000 };
    return def;
  })();
  return sessionSplitInFlight;
}

async function saveSessionSplitConfig(nextCfg: SessionSplitConfig): Promise<SessionSplitConfig> {
  const normalized = normalizeSessionSplitConfig(nextCfg);
  const bodyBuf = Buffer.from(JSON.stringify(normalized), 'utf8');
  const { error } = await supabase.storage
    .from('cbt-assets')
    .upload('system/session-split.json', bodyBuf, { contentType: 'application/json', upsert: true });
  if (error) {
    console.warn('[SessionSplitConfig] Storage upload warning:', error.message);
  }
  sessionSplitCache = { data: normalized, expiresAt: Date.now() + 30000 };
  invalidateConfigCache();
  return normalized;
}

export interface MasterTingkatItem {
  id_tingkat: string;
  nama_tingkat: string;
  urutan: number;
  status: 'Aktif' | 'Nonaktif';
}

const DEFAULT_MASTER_TINGKAT: MasterTingkatItem[] = [
  { id_tingkat: '10', nama_tingkat: 'Kelas X (10)', urutan: 1, status: 'Aktif' },
  { id_tingkat: '11', nama_tingkat: 'Kelas XI (11)', urutan: 2, status: 'Aktif' },
  { id_tingkat: '12', nama_tingkat: 'Kelas XII (12)', urutan: 3, status: 'Aktif' }
];

let masterTingkatCache: { data: MasterTingkatItem[]; expiresAt: number } | null = null;
let masterTingkatInFlight: Promise<MasterTingkatItem[]> | null = null;

function getTingkatPreset(preset: string): MasterTingkatItem[] {
  if (preset === 'smk4') {
    return [
      { id_tingkat: '10', nama_tingkat: 'Kelas X (10)', urutan: 1, status: 'Aktif' },
      { id_tingkat: '11', nama_tingkat: 'Kelas XI (11)', urutan: 2, status: 'Aktif' },
      { id_tingkat: '12', nama_tingkat: 'Kelas XII (12)', urutan: 3, status: 'Aktif' },
      { id_tingkat: '13', nama_tingkat: 'Kelas XIII (13)', urutan: 4, status: 'Aktif' }
    ];
  }
  if (preset === 'smp') {
    return [
      { id_tingkat: '7', nama_tingkat: 'Kelas VII (7)', urutan: 1, status: 'Aktif' },
      { id_tingkat: '8', nama_tingkat: 'Kelas VIII (8)', urutan: 2, status: 'Aktif' },
      { id_tingkat: '9', nama_tingkat: 'Kelas IX (9)', urutan: 3, status: 'Aktif' }
    ];
  }
  if (preset === 'sd') {
    return [1, 2, 3, 4, 5, 6].map((n) => ({
      id_tingkat: String(n),
      nama_tingkat: `Kelas ${n}`,
      urutan: n,
      status: 'Aktif' as const
    }));
  }
  return DEFAULT_MASTER_TINGKAT.map((x) => ({ ...x }));
}

function normalizeMasterTingkat(raw: any): MasterTingkatItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_MASTER_TINGKAT.map((x) => ({ ...x }));
  }
  const seen = new Set<string>();
  const out: MasterTingkatItem[] = [];
  raw.forEach((item: any, idx: number) => {
    if (!item || typeof item !== 'object') return;
    const id = String(item.id_tingkat || '').trim().slice(0, 16);
    if (!id || seen.has(id.toLowerCase())) return;
    seen.add(id.toLowerCase());
    const nama = String(item.nama_tingkat || '').trim() || `Tingkat ${id}`;
    const urutanRaw = Number(item.urutan);
    const urutan = Number.isFinite(urutanRaw) && urutanRaw >= 1 ? Math.round(urutanRaw) : idx + 1;
    const status = String(item.status || 'Aktif').trim().toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif';
    out.push({ id_tingkat: id, nama_tingkat: nama, urutan, status });
  });
  if (out.length === 0) return DEFAULT_MASTER_TINGKAT.map((x) => ({ ...x }));
  return out.sort((a, b) => a.urutan - b.urutan || a.id_tingkat.localeCompare(b.id_tingkat, 'id', { numeric: true }));
}

async function getCachedMasterTingkat(): Promise<MasterTingkatItem[]> {
  if (masterTingkatCache && Date.now() < masterTingkatCache.expiresAt) {
    return masterTingkatCache.data;
  }
  if (masterTingkatInFlight) return masterTingkatInFlight;
  masterTingkatInFlight = (async () => {
    try {
      const { data, error } = await supabase.storage.from('cbt-assets').download('system/master-tingkat.json');
      if (!error && data) {
        const text = await data.text();
        const normalized = normalizeMasterTingkat(JSON.parse(text));
        masterTingkatCache = { data: normalized, expiresAt: Date.now() + 30000 };
        return normalized;
      }
    } catch {
      // Ignore missing storage file on first run
    } finally {
      masterTingkatInFlight = null;
    }
    const def = DEFAULT_MASTER_TINGKAT.map((x) => ({ ...x }));
    masterTingkatCache = { data: def, expiresAt: Date.now() + 30000 };
    return def;
  })();
  return masterTingkatInFlight;
}

async function saveMasterTingkat(list: MasterTingkatItem[]): Promise<MasterTingkatItem[]> {
  const normalized = normalizeMasterTingkat(list);
  const bodyBuf = Buffer.from(JSON.stringify(normalized), 'utf8');
  const { error } = await supabase.storage
    .from('cbt-assets')
    .upload('system/master-tingkat.json', bodyBuf, { contentType: 'application/json', upsert: true });
  if (error) {
    console.warn('[MasterTingkat] Storage upload warning:', error.message);
  }
  masterTingkatCache = { data: normalized, expiresAt: Date.now() + 30000 };
  return normalized;
}

function hhmmToMinutes(hhmm: string, fallback: number): number {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return fallback;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function resolveStudentSessionAccess(
  siswa: Pick<Siswa, 'NIS' | 'kelas'>,
  allSiswas: Pick<Siswa, 'NIS' | 'kelas'>[],
  ssRaw: SessionSplitConfig
): {
  sesiModeAktif: boolean;
  sessionNumber: 1 | 2;
  allowed: boolean;
  activeLabel: string;
  windowLabel: string;
  reason: string;
} {
  const ss = normalizeSessionSplitConfig(ssRaw);
  const nis = String(siswa.NIS || '');
  const kelas = String(siswa.kelas || '').trim();

  let sessionNumber: 1 | 2 = 1;
  if (ss.sesiPembagian === 'kelas' && ss.sesi1Kelas.length > 0) {
    const lowerSet = new Set(ss.sesi1Kelas.map((k) => k.toLowerCase()));
    sessionNumber = kelas && lowerSet.has(kelas.toLowerCase()) ? 1 : 2;
  } else {
    const uniqueClasses = Array.from(
      new Set(allSiswas.map((s) => String(s.kelas || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }));

    if (uniqueClasses.length >= 2 && kelas) {
      const half = Math.ceil(uniqueClasses.length / 2);
      const idx = uniqueClasses.findIndex((c) => c.toLowerCase() === kelas.toLowerCase());
      sessionNumber = idx >= half ? 2 : 1;
    } else if (allSiswas.length >= 2) {
      const sortedNis = [...allSiswas].map((s) => String(s.NIS)).sort((a, b) => a.localeCompare(b));
      const halfNis = Math.ceil(sortedNis.length / 2);
      const idxNis = sortedNis.indexOf(nis);
      sessionNumber = idxNis >= halfNis ? 2 : 1;
    }
  }

  const myWindow =
    sessionNumber === 1
      ? `${ss.sesi1JamMulai} - ${ss.sesi1JamSelesai} WIB`
      : `${ss.sesi2JamMulai} - ${ss.sesi2JamSelesai} WIB`;

  if (!ss.sesiModeAktif) {
    return {
      sesiModeAktif: false,
      sessionNumber,
      allowed: true,
      activeLabel: 'Semua Sesi',
      windowLabel: 'Tanpa Pembatasan Sesi',
      reason: ''
    };
  }

  if (ss.sesiKontrolMode === 'manual') {
    if (ss.sesiAktifManual === 'semua') {
      return {
        sesiModeAktif: true,
        sessionNumber,
        allowed: true,
        activeLabel: 'Sesi 1 & 2 Dibuka',
        windowLabel: myWindow,
        reason: ''
      };
    }
    const activeNum: 1 | 2 = ss.sesiAktifManual === '2' ? 2 : 1;
    const allowed = sessionNumber === activeNum;
    return {
      sesiModeAktif: true,
      sessionNumber,
      allowed,
      activeLabel: `Sesi ${activeNum} Aktif`,
      windowLabel: myWindow,
      reason: allowed
        ? ''
        : `Saat ini ujian sedang dibuka khusus Sesi ${activeNum}. Akun Anda (Kelas ${kelas}) terdaftar di Sesi ${sessionNumber}. Silakan login kembali saat Sesi ${sessionNumber} dibuka oleh proktor.`
    };
  }

  const wibDate = new Date(Date.now() + 7 * 3600 * 1000);
  const nowMins = wibDate.getUTCHours() * 60 + wibDate.getUTCMinutes();
  const nowClock = `${String(wibDate.getUTCHours()).padStart(2, '0')}:${String(wibDate.getUTCMinutes()).padStart(2, '0')}`;

  const s1Start = hhmmToMinutes(ss.sesi1JamMulai, 450);
  const s1End = hhmmToMinutes(ss.sesi1JamSelesai, 570);
  const s2Start = hhmmToMinutes(ss.sesi2JamMulai, 600);
  const s2End = hhmmToMinutes(ss.sesi2JamSelesai, 720);

  const inS1 = s1End >= s1Start ? nowMins >= s1Start && nowMins <= s1End : nowMins >= s1Start || nowMins <= s1End;
  const inS2 = s2End >= s2Start ? nowMins >= s2Start && nowMins <= s2End : nowMins >= s2Start || nowMins <= s2End;

  const activeLabel =
    inS1 && inS2
      ? 'Sesi 1 & 2 Berjalan'
      : inS1
        ? 'Jadwal Sesi 1 Aktif'
        : inS2
          ? 'Jadwal Sesi 2 Aktif'
          : 'Di Luar Jam Sesi';

  const allowed = sessionNumber === 1 ? inS1 : inS2;
  return {
    sesiModeAktif: true,
    sessionNumber,
    allowed,
    activeLabel,
    windowLabel: myWindow,
    reason: allowed
      ? ''
      : `Akun Anda (Kelas ${kelas}) terdaftar pada Sesi ${sessionNumber} (jadwal ${myWindow}). Saat ini pukul ${nowClock} WIB sehingga akses login & muat soal Sesi ${sessionNumber} belum dibuka atau sudah selesai.`
  };
}

interface StoredAccountCredential {
  username: string;
  passwordHash: string;
  updatedAt: string;
}

interface StaffCredentialsFile {
  admin?: StoredAccountCredential;
  karyawan?: StoredAccountCredential;
}

let staffCredsCache: CacheEntry<StaffCredentialsFile> | null = null;
let staffCredsInFlight: Promise<StaffCredentialsFile> | null = null;

function hashScryptPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyScryptPassword(password: string, storedHash: string): boolean {
  try {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, hexDigest] = parts;
    if (!salt || !hexDigest) return false;
    const expectedBuf = Buffer.from(hexDigest, 'hex');
    const actualBuf = crypto.scryptSync(password, salt, 64);
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

function getFallbackAdminCreds() {
  return {
    username: (process.env.ADMIN_USERNAME || 'admin').trim(),
    password: (process.env.ADMIN_PASSWORD || 'admin123').trim()
  };
}

function getFallbackKaryawanCreds() {
  const envPass = process.env.GURU_PASSWORD?.trim();
  return {
    username: (process.env.GURU_USERNAME || 'guru').trim(),
    passwords: envPass ? [envPass] : ['guru 123', 'guru123']
  };
}

async function getCachedStaffCredentials(): Promise<StaffCredentialsFile> {
  if (staffCredsCache && Date.now() < staffCredsCache.expiresAt) {
    return staffCredsCache.data;
  }
  if (staffCredsInFlight) return staffCredsInFlight;
  staffCredsInFlight = (async () => {
    try {
      const { data, error } = await supabase.storage.from('cbt-assets').download('system/staff-credentials.json');
      if (!error && data) {
        const text = await data.text();
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') {
          staffCredsCache = { data: parsed as StaffCredentialsFile, expiresAt: Date.now() + 30000 };
          return parsed as StaffCredentialsFile;
        }
      }
    } catch {
      // File may not exist yet; use fallback env/default credentials
    } finally {
      staffCredsInFlight = null;
    }
    const empty: StaffCredentialsFile = {};
    staffCredsCache = { data: empty, expiresAt: Date.now() + 30000 };
    return empty;
  })();
  return staffCredsInFlight;
}

async function saveStaffCredentialsFile(nextCreds: StaffCredentialsFile): Promise<void> {
  const bodyBuf = Buffer.from(JSON.stringify(nextCreds), 'utf8');
  const { error } = await supabase.storage
    .from('cbt-assets')
    .upload('system/staff-credentials.json', bodyBuf, { contentType: 'application/json', upsert: true });
  if (error) {
    throw new Error(`Gagal menyimpan kredensial ke storage: ${error.message}`);
  }
  staffCredsCache = { data: nextCreds, expiresAt: Date.now() + 30000 };
}

async function getActiveStaffSummary() {
  const creds = await getCachedStaffCredentials();
  const fallbackAdmin = getFallbackAdminCreds();
  const fallbackKaryawan = getFallbackKaryawanCreds();
  return {
    adminUsername: creds.admin?.username || fallbackAdmin.username,
    karyawanUsername: creds.karyawan?.username || fallbackKaryawan.username,
    hasCustomAdmin: Boolean(creds.admin?.username && creds.admin?.passwordHash),
    hasCustomKaryawan: Boolean(creds.karyawan?.username && creds.karyawan?.passwordHash),
    adminUpdatedAt: creds.admin?.updatedAt || null,
    karyawanUpdatedAt: creds.karyawan?.updatedAt || null
  };
}

async function verifyAdminPasswordOnly(password: string): Promise<boolean> {
  const creds = await getCachedStaffCredentials();
  if (creds.admin?.passwordHash) {
    return verifyScryptPassword(password, creds.admin.passwordHash);
  }
  const fallback = getFallbackAdminCreds();
  return safeCompareStrings(password, fallback.password);
}

async function verifyAdminCredential(username: string, password: string): Promise<boolean> {
  const creds = await getCachedStaffCredentials();
  const fallback = getFallbackAdminCreds();
  const expectedUser = creds.admin?.username || fallback.username;
  if (!safeCompareStrings(username, expectedUser)) return false;
  if (creds.admin?.passwordHash) {
    return verifyScryptPassword(password, creds.admin.passwordHash);
  }
  return safeCompareStrings(password, fallback.password);
}

async function verifyKaryawanCredential(username: string, password: string): Promise<boolean> {
  const creds = await getCachedStaffCredentials();
  const fallback = getFallbackKaryawanCreds();
  const expectedUser = creds.karyawan?.username || fallback.username;
  if (!safeCompareStrings(username.toLowerCase(), expectedUser.toLowerCase())) return false;
  if (creds.karyawan?.passwordHash) {
    return verifyScryptPassword(password, creds.karyawan.passwordHash);
  }
  return fallback.passwords.some((p) => safeCompareStrings(password, p));
}

interface SupabaseProjectMeta {
  projectRef?: string;
  projectName?: string;
  ownerEmail?: string;
  updatedAt?: string;
}

let supabaseMetaCache: CacheEntry<SupabaseProjectMeta> | null = null;
let supabaseMetaInFlight: Promise<SupabaseProjectMeta> | null = null;

function extractSupabaseProjectRef(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname || '';
    const firstPart = host.split('.')[0] || '';
    return firstPart || host;
  } catch {
    return '';
  }
}

async function getCachedSupabaseProjectMeta(): Promise<{
  projectRef: string;
  projectUrl: string;
  projectName: string;
  ownerEmail: string;
  updatedAt: string | null;
}> {
  const currentRef = extractSupabaseProjectRef(sbConfig.url);
  const envName = (process.env.SUPABASE_PROJECT_NAME || '').trim();
  const envEmail = (process.env.SUPABASE_OWNER_EMAIL || process.env.SUPABASE_EMAIL || '').trim();

  if (supabaseMetaCache && Date.now() < supabaseMetaCache.expiresAt) {
    const c = supabaseMetaCache.data;
    const refMatches = !c.projectRef || !currentRef || c.projectRef === currentRef;
    return {
      projectRef: currentRef,
      projectUrl: sbConfig.url,
      projectName: (refMatches ? c.projectName : '') || envName,
      ownerEmail: (refMatches ? c.ownerEmail : '') || envEmail,
      updatedAt: refMatches ? c.updatedAt || null : null
    };
  }

  if (!supabaseMetaInFlight) {
    supabaseMetaInFlight = (async () => {
      try {
        const { data, error } = await supabase.storage.from('cbt-assets').download('system/supabase-meta.json');
        if (!error && data) {
          const text = await data.text();
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object') {
            supabaseMetaCache = { data: parsed as SupabaseProjectMeta, expiresAt: Date.now() + 60000 };
            return parsed as SupabaseProjectMeta;
          }
        }
      } catch {
        // Optional metadata file may not exist yet
      } finally {
        supabaseMetaInFlight = null;
      }
      const empty: SupabaseProjectMeta = {};
      supabaseMetaCache = { data: empty, expiresAt: Date.now() + 60000 };
      return empty;
    })();
  }

  const meta = await supabaseMetaInFlight;
  const refMatches = !meta.projectRef || !currentRef || meta.projectRef === currentRef;
  return {
    projectRef: currentRef,
    projectUrl: sbConfig.url,
    projectName: (refMatches ? meta.projectName : '') || envName,
    ownerEmail: (refMatches ? meta.ownerEmail : '') || envEmail,
    updatedAt: refMatches ? meta.updatedAt || null : null
  };
}

async function saveSupabaseProjectMeta(nextMeta: SupabaseProjectMeta): Promise<void> {
  const bodyBuf = Buffer.from(JSON.stringify(nextMeta), 'utf8');
  const { error } = await supabase.storage
    .from('cbt-assets')
    .upload('system/supabase-meta.json', bodyBuf, { contentType: 'application/json', upsert: true });
  if (error) {
    throw new Error(`Gagal menyimpan info projek ke storage: ${error.message}`);
  }
  supabaseMetaCache = { data: nextMeta, expiresAt: Date.now() + 60000 };
}

async function measureStoragePrefixUsage(prefix: string, maxSubfolders = 25): Promise<{ bytes: number; files: number }> {
  let bytes = 0;
  let files = 0;
  try {
    const { data, error } = await supabase.storage.from('cbt-assets').list(prefix, { limit: 1000 });
    if (error || !Array.isArray(data)) return { bytes, files };
    const subfolders: string[] = [];
    for (const item of data) {
      if (!item?.name) continue;
      if (item.metadata && typeof item.metadata.size === 'number') {
        bytes += Number(item.metadata.size) || 0;
        files += 1;
      } else if (!item.id) {
        subfolders.push(`${prefix}/${item.name}`);
      }
    }
    const targetFolders = subfolders.slice(0, maxSubfolders);
    if (targetFolders.length > 0) {
      const subResults = await Promise.all(
        targetFolders.map((sub) => measureStoragePrefixUsage(sub, 0))
      );
      for (const r of subResults) {
        bytes += r.bytes;
        files += r.files;
      }
    }
  } catch {
    // Graceful fallback if storage list fails
  }
  return { bytes, files };
}

function computeStudentWaveForMapel(
  siswa: Siswa,
  mapel: MataPelajaran,
  allSiswas: Siswa[],
  waveCfg: WaveScheduleConfig
): { waveNumber: number; totalWaves: number; waveOffsetMinutes: number; waveUnlockMs: number | null } {
  if (!waveCfg.gelombangAktif || mapel.autoJadwal !== 'Otomatis' || !mapel.jadwal) {
    return { waveNumber: 1, totalWaves: 1, waveOffsetMinutes: 0, waveUnlockMs: null };
  }
  const baseStartMs = parseWIBTimestamp(mapel.jadwal);
  if (baseStartMs === null) {
    return { waveNumber: 1, totalWaves: 1, waveOffsetMinutes: 0, waveUnlockMs: null };
  }

  const classesInTingkat = Array.from(
    new Set(allSiswas.filter((s) => s.tingkat === siswa.tingkat && s.kelas).map((s) => s.kelas))
  ).sort((a, b) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }));

  const totalWaves = Math.max(1, Math.min(8, Math.round(waveCfg.jumlahGelombang || 4)));
  let waveIndex = 0;

  const classIdx = classesInTingkat.indexOf(siswa.kelas);
  if (classIdx >= 0 && classesInTingkat.length > 0) {
    waveIndex = Math.min(totalWaves - 1, Math.floor((classIdx * totalWaves) / classesInTingkat.length));
  } else {
    const nisNum = parseInt(String(siswa.NIS).replace(/\D/g, ''), 10);
    waveIndex = Number.isFinite(nisNum) ? Math.abs(nisNum) % totalWaves : 0;
  }

  const tingkatNum = parseInt(String(siswa.tingkat).replace(/\D/g, ''), 10);
  const tingkatOrder = tingkatNum === 10 ? 0 : tingkatNum === 11 ? 1 : tingkatNum === 12 ? 2 : 0;

  const rawOffsetMinutes =
    waveIndex * Math.max(1, waveCfg.jedaMenit || 2) + tingkatOrder * Math.max(0, waveCfg.offsetJenjangMenit || 0);
  let waveUnlockMs = baseStartMs + rawOffsetMinutes * 60 * 1000;

  const endMs = parseWIBTimestamp(mapel.jadwalSelesai);
  if (endMs !== null && waveUnlockMs >= endMs) {
    waveUnlockMs = baseStartMs;
  }

  return {
    waveNumber: waveIndex + 1,
    totalWaves,
    waveOffsetMinutes: Math.max(0, Math.round((waveUnlockMs - baseStartMs) / 60000)),
    waveUnlockMs
  };
}

async function getCachedConfig(): Promise<Pengaturan> {
  if (configCache && Date.now() < configCache.expiresAt) {
    return configCache.data;
  }
  if (configInFlight) return configInFlight;
  configInFlight = (async () => {
    try {
      const [{ data, error }, waveCfg, sessionSplitCfg] = await Promise.all([
        runReadWithRetry(async () => supabase.from('config').select('*').eq('id', 1).maybeSingle()),
        getCachedWaveConfig(),
        getCachedSessionSplitConfig()
      ]);
      if (error) throw error;
      const mapped: Pengaturan = {
        ...mapConfigRow(data),
        gelombangAktif: waveCfg.gelombangAktif,
        gelombangJedaMenit: waveCfg.jedaMenit,
        gelombangJumlah: waveCfg.jumlahGelombang,
        gelombangOffsetJenjangMenit: waveCfg.offsetJenjangMenit,
        ...sessionSplitCfg
      };
      configCache = { data: mapped, expiresAt: Date.now() + 60000 };
      return mapped;
    } finally {
      configInFlight = null;
    }
  })();
  return configInFlight;
}

async function fetchAllSiswa(): Promise<Siswa[]> {
  if (siswaCache && Date.now() < siswaCache.expiresAt) {
    return siswaCache.data.list;
  }
  if (siswaInFlight) return siswaInFlight;
  siswaInFlight = (async () => {
    try {
      const allRows: any[] = [];
      const pageSize = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await runReadWithRetry(async () =>
          supabase
            .from('siswa')
            .select('nis, nama, kelas, tingkat, konsentrasi, status_blokir, pelanggaran')
            .order('tingkat', { ascending: true })
            .order('kelas', { ascending: true })
            .order('nama', { ascending: true })
            .range(from, from + pageSize - 1)
        );

        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
        from += pageSize;
      }
      const list = allRows.map(mapSiswaRow);
      const byNis = new Map(list.map((s) => [s.NIS, s]));
      siswaCache = { data: { list, byNis }, expiresAt: Date.now() + 300000 };
      return list;
    } finally {
      siswaInFlight = null;
    }
  })();
  return siswaInFlight;
}

async function getCachedSiswaByNis(nis: string): Promise<Siswa | null> {
  const cleanNis = String(nis);
  if (siswaCache && Date.now() < siswaCache.expiresAt) {
    return siswaCache.data.byNis.get(cleanNis) || null;
  }
  await fetchAllSiswa();
  if (siswaCache) {
    return siswaCache.data.byNis.get(cleanNis) || null;
  }
  const { data } = await runReadWithRetry(async () =>
    supabase
      .from('siswa')
      .select('nis, nama, kelas, tingkat, konsentrasi, status_blokir, pelanggaran')
      .eq('nis', cleanNis)
      .maybeSingle()
  );
  return data ? mapSiswaRow(data) : null;
}

async function fetchAllMapel(): Promise<MataPelajaran[]> {
  if (mapelCache && Date.now() < mapelCache.expiresAt) {
    return mapelCache.data;
  }
  if (mapelInFlight) return mapelInFlight;
  mapelInFlight = (async () => {
    try {
      const { data, error } = await runReadWithRetry(async () =>
        supabase
          .from('mapel')
          .select('*')
          .order('tingkat', { ascending: true })
          .order('nama_mapel', { ascending: true })
      );
      if (error) throw error;
      const mapped = (data || []).map(mapMapelRow);
      mapelCache = { data: mapped, expiresAt: Date.now() + 30000 };
      return mapped;
    } finally {
      mapelInFlight = null;
    }
  })();
  return mapelInFlight;
}

async function fetchAllSoal(filterMapelId?: string): Promise<Soal[]> {
  if (filterMapelId) {
    const cached = soalCacheByMapel.get(filterMapelId);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data;
    }
    const existing = soalInFlightByMapel.get(filterMapelId);
    if (existing) return existing;
  } else {
    if (allSoalCache && Date.now() < allSoalCache.expiresAt) {
      return allSoalCache.data;
    }
    if (allSoalInFlight) return allSoalInFlight;
  }

  const loader = (async () => {
    try {
      const allRows: any[] = [];
      const pageSize = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await runReadWithRetry(async () => {
          let query = supabase
            .from('soal')
            .select('*')
            .order('id_mapel', { ascending: true })
            .order('no_urut', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);

          if (filterMapelId) {
            query = query.eq('id_mapel', filterMapelId);
          }
          return query;
        });

        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
        from += pageSize;
      }

      const mapped = allRows.map(mapSoalRow);
      if (filterMapelId) {
        soalCacheByMapel.set(filterMapelId, { data: mapped, expiresAt: Date.now() + 120000 });
      } else {
        allSoalCache = { data: mapped, expiresAt: Date.now() + 120000 };
      }
      return mapped;
    } finally {
      if (filterMapelId) {
        soalInFlightByMapel.delete(filterMapelId);
      } else {
        allSoalInFlight = null;
      }
    }
  })();

  if (filterMapelId) {
    soalInFlightByMapel.set(filterMapelId, loader);
  } else {
    allSoalInFlight = loader;
  }
  return loader;
}

async function fetchAllSesiUjian(): Promise<any[]> {
  if (sesiCache && Date.now() < sesiCache.expiresAt) {
    return sesiCache.data;
  }
  if (sesiInFlight) return sesiInFlight;
  sesiInFlight = (async () => {
    try {
      const allRows: any[] = [];
      const pageSize = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await runReadWithRetry(async () =>
          supabase
            .from('sesi_ujian')
            .select('*')
            .order('waktu_mulai', { ascending: false })
            .range(from, from + pageSize - 1)
        );
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
        from += pageSize;
      }
      sesiCache = { data: allRows, expiresAt: Date.now() + 10000 };
      return allRows;
    } finally {
      sesiInFlight = null;
    }
  })();
  return sesiInFlight;
}

async function fetchAllHasilSummary(): Promise<any[]> {
  if (hasilSummaryCache && Date.now() < hasilSummaryCache.expiresAt) {
    return hasilSummaryCache.data;
  }
  if (hasilSummaryInFlight) return hasilSummaryInFlight;
  hasilSummaryInFlight = (async () => {
    try {
      const allRows: any[] = [];
      const pageSize = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await runReadWithRetry(async () =>
          supabase
            .from('hasil')
            .select('id, nis, nama, kelas, tingkat, id_mapel, skor, waktu_selesai')
            .order('waktu_selesai', { ascending: false })
            .range(from, from + pageSize - 1)
        );
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
        from += pageSize;
      }
      hasilSummaryCache = { data: allRows, expiresAt: Date.now() + 10000 };
      return allRows;
    } finally {
      hasilSummaryInFlight = null;
    }
  })();
  return hasilSummaryInFlight;
}

async function fetchAllHasilSummaryMapped(): Promise<HasilUjian[]> {
  const [summaryRows, mapels, siswas, sesiRows] = await Promise.all([
    fetchAllHasilSummary(),
    fetchAllMapel(),
    fetchAllSiswa(),
    fetchAllSesiUjian()
  ]);
  const mapelMap = new Map(mapels.map((m) => [m.id, m]));
  const siswaMap = new Map(siswas.map((s) => [s.NIS, s]));
  const sesiStatusMap = new Map<string, string>();
  sesiRows.forEach((s: any) => {
    sesiStatusMap.set(sessionKey(String(s.nis), String(s.id_mapel)), String(s.status || '').toLowerCase());
  });

  return summaryRows.map((row: any) => {
    const nis = String(row.nis || '');
    const mapelId = String(row.id_mapel || '');
    const mapelObj = mapelMap.get(mapelId);
    const siswaObj = siswaMap.get(nis);
    const sesiStatus = sesiStatusMap.get(sessionKey(nis, mapelId)) || '';
    const status: 'selesai' | 'curang' | 'kehabisan_waktu' = sesiStatus.includes('curang')
      ? 'curang'
      : sesiStatus.includes('habis')
        ? 'kehabisan_waktu'
        : 'selesai';

    return {
      id: String(row.id),
      NIS: nis,
      namaSiswa: siswaObj?.nama || row.nama || 'Unknown',
      kelasSiswa: siswaObj?.kelas || row.kelas || '-',
      tingkatSiswa: siswaObj?.tingkat || row.tingkat || '10',
      konsentrasiKeahlian: siswaObj?.konsentrasiKeahlian || 'Umum',
      mapelId,
      namaMapel: mapelObj ? mapelObj.nama : mapelId,
      jawabanSiswa: {},
      nilai: Number(row.skor) || 0,
      status,
      waktuSelesai: row.waktu_selesai || new Date().toISOString()
    };
  });
}

async function fetchAllHasilRaw(): Promise<any[]> {
  if (hasilRawCache && Date.now() < hasilRawCache.expiresAt) {
    return hasilRawCache.data;
  }
  if (hasilRawInFlight) return hasilRawInFlight;
  hasilRawInFlight = (async () => {
    try {
      const allRows: any[] = [];
      const pageSize = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await runReadWithRetry(async () =>
          supabase
            .from('hasil')
            .select('*')
            .order('waktu_selesai', { ascending: false })
            .range(from, from + pageSize - 1)
        );
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
        from += pageSize;
      }
      hasilRawCache = { data: allRows, expiresAt: Date.now() + 10000 };
      return allRows;
    } finally {
      hasilRawInFlight = null;
    }
  })();
  return hasilRawInFlight;
}

async function fetchAllHasil(): Promise<HasilUjian[]> {
  const [hasilRows, mapels, siswas] = await Promise.all([
    fetchAllHasilRaw(),
    fetchAllMapel(),
    fetchAllSiswa()
  ]);
  const mapelMap = new Map(mapels.map((m) => [m.id, m]));
  const siswaMap = new Map(siswas.map((s) => [s.NIS, s]));
  return hasilRows.map((row) => mapHasilRow(row, mapelMap, siswaMap));
}

// --- GRADING HELPER ---
function calculateExamScore(questions: Soal[], studentAnswers: Record<string, any>): number {
  let totalScore = 0;
  let maxWeight = 0;

  questions.forEach((q) => {
    maxWeight += q.bobot;
    const studentAns = studentAnswers[q.id];

    if (q.tipe === 'pg') {
      if (studentAns === q.kunciJawaban) {
        totalScore += q.bobot;
      }
    } else if (q.tipe === 'pg_kompleks') {
      if (Array.isArray(studentAns) && Array.isArray(q.kunciJawaban) && q.kunciJawaban.length > 0) {
        const matchCount = studentAns.filter((x) => q.kunciJawaban.includes(x)).length;
        const excessCount = studentAns.filter((x) => !q.kunciJawaban.includes(x)).length;
        if (matchCount === q.kunciJawaban.length && excessCount === 0) {
          totalScore += q.bobot;
        } else if (matchCount > 0 && excessCount === 0) {
          totalScore += q.bobot * (matchCount / q.kunciJawaban.length);
        }
      }
    } else if (q.tipe === 'pg_kategori') {
      if (studentAns && typeof studentAns === 'object' && q.kunciJawaban && typeof q.kunciJawaban === 'object') {
        const stmtKeys = Object.keys(q.kunciJawaban);
        if (stmtKeys.length > 0) {
          let correctStmts = 0;
          stmtKeys.forEach((sk) => {
            if (studentAns[sk] === q.kunciJawaban[sk]) {
              correctStmts++;
            }
          });
          totalScore += q.bobot * (correctStmts / stmtKeys.length);
        }
      }
    } else if (q.tipe === 'menjodohkan') {
      if (studentAns && typeof studentAns === 'object' && !Array.isArray(studentAns) && q.kunciJawaban) {
        const keys = Object.keys(q.kunciJawaban);
        let correctPairs = 0;
        keys.forEach((k) => {
          if (studentAns[k] === q.kunciJawaban[k]) {
            correctPairs++;
          }
        });
        if (keys.length > 0) {
          totalScore += q.bobot * (correctPairs / keys.length);
        }
      }
    } else if (q.tipe === 'essay') {
      const ansText =
        typeof studentAns === 'string'
          ? studentAns
          : studentAns && typeof studentAns === 'object'
            ? String(studentAns.text || '')
            : '';
      const hasImage = Boolean(
        studentAns &&
          typeof studentAns === 'object' &&
          (studentAns.imageUrl || studentAns.imageData)
      );

      if (ansText.trim().length > 3) {
        const keywords = String(q.kunciJawaban || '')
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length > 4);
        const ansLower = ansText.toLowerCase();
        const matches = keywords.filter((kw) => ansLower.includes(kw)).length;
        if (keywords.length > 0) {
          const ratio = matches / keywords.length;
          totalScore += q.bobot * Math.max(0.4, Math.min(1.0, ratio));
        } else {
          totalScore += q.bobot;
        }
      } else if (hasImage) {
        // Photo upload essay answer counts as submitted and earns baseline credit until manual review
        totalScore += q.bobot * 0.6;
      }
    }
  });

  return maxWeight > 0 ? Math.round((totalScore / maxWeight) * 100) : 100;
}

// --- SUPABASE REALTIME SUBSCRIPTION ---
function stopSupabaseRealtimeRetry() {
  if (realtimeRetryTimer) {
    clearTimeout(realtimeRetryTimer);
    realtimeRetryTimer = null;
  }
}

function initSupabaseRealtime(resetAttempts = true) {
  if (resetAttempts) {
    realtimeRetryCount = 0;
  }
  stopSupabaseRealtimeRetry();
  const gen = ++realtimeGeneration;

  try {
    const channel = supabase
      .channel(`cbt-db-realtime-${gen}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'config' }, () => {
        invalidateConfigCache();
        broadcastRealtime({ type: 'db:config', table: 'config' }, 'all');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mapel' }, (payload: any) => {
        invalidateMapelCache();
        const row = payload?.new || payload?.old;
        const mapelId = row?.id_mapel ? String(row.id_mapel) : undefined;
        const isAktif = row?.status_aktif ? row.status_aktif === 'Aktif' : undefined;
        if (payload?.eventType === 'UPDATE' && row?.status_aktif && row.status_aktif !== 'Aktif' && mapelId) {
          broadcastRealtime({ type: 'exam:closed', table: 'mapel', mapelId, aktif: false }, 'all');
        }
        broadcastRealtime({ type: 'db:mapel', table: 'mapel', mapelId, aktif: isAktif }, 'all');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'soal' }, (payload: any) => {
        const row = payload?.new || payload?.old;
        const mapelId = row?.id_mapel ? String(row.id_mapel) : undefined;
        invalidateSoalCache(mapelId);
        broadcastRealtime({ type: 'db:soal', table: 'soal', mapelId }, 'staff');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'siswa' }, (payload: any) => {
        const row = payload?.new || payload?.old;
        const nis = row?.nis ? String(row.nis) : undefined;
        if (payload?.eventType === 'UPDATE' && nis && row) {
          patchSiswaInCache(nis, {
            nama: row.nama,
            kelas: row.kelas,
            tingkat: String(row.tingkat || '10'),
            konsentrasiKeahlian: row.konsentrasi || 'Umum',
            statusBlokir: row.status_blokir || '',
            cheatAttempts: Number(row.pelanggaran || 0)
          });
        } else {
          invalidateSiswaCache();
        }

        if (payload?.eventType === 'INSERT' && row && !wasRecentlyNotifiedNewNis(nis)) {
          if (nis) markRecentNewNis([nis]);
          broadcastRealtime(
            {
              type: 'student:new',
              table: 'siswa',
              nis,
              nama: row.nama ? String(row.nama) : undefined,
              kelas: row.kelas ? String(row.kelas) : undefined,
              tingkat: row.tingkat ? String(row.tingkat) : undefined,
              count: 1,
              action: 'realtime'
            },
            'staff'
          );
        }

        broadcastRealtime({ type: 'db:siswa', table: 'siswa', nis }, nis ? { nis } : 'staff');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hasil' }, (payload: any) => {
        invalidateHasilCache();
        const row = payload?.new || payload?.old;
        const nis = row?.nis ? String(row.nis) : undefined;
        const mapelId = row?.id_mapel ? String(row.id_mapel) : undefined;
        broadcastRealtime({ type: 'db:hasil', table: 'hasil', nis, mapelId }, nis ? { nis } : 'staff');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sesi_ujian' }, (payload: any) => {
        invalidateSesiCache();
        const row = payload?.new || payload?.old;
        const nis = row?.nis ? String(row.nis) : undefined;
        const mapelId = row?.id_mapel ? String(row.id_mapel) : undefined;
        broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian', nis, mapelId }, 'staff');
      })
      .subscribe((status) => {
        if (gen !== realtimeGeneration) return;

        if (status === 'SUBSCRIBED') {
          realtimeRetryCount = 0;
          console.log('[Supabase Realtime] Tersambung.');
          return;
        }

        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          try {
            supabase.removeChannel(channel).catch(() => {});
          } catch {
            // Ignore cleanup failure
          }
          if (activeRealtimeChannel === channel) {
            activeRealtimeChannel = null;
          }

          if (realtimeRetryCount < REALTIME_MAX_RETRIES) {
            realtimeRetryCount += 1;
            const delayMs = 15000 * realtimeRetryCount;
            stopSupabaseRealtimeRetry();
            realtimeRetryTimer = setTimeout(() => {
              realtimeRetryTimer = null;
              if (gen === realtimeGeneration) {
                activeRealtimeChannel = initSupabaseRealtime(false);
              }
            }, delayMs);
            if (typeof realtimeRetryTimer.unref === 'function') {
              realtimeRetryTimer.unref();
            }
          } else {
            console.log(
              '[Realtime Sync] Menggunakan WebSocket internal server (Supabase postgres_changes tidak aktif).'
            );
          }
        }
      });

    return channel;
  } catch (err) {
    console.warn('[Realtime Sync] Fallback ke WebSocket internal server:', err);
    return null;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', 'frame-ancestors *');
    res.setHeader('Permissions-Policy', 'fullscreen=*');
    next();
  });

  // Cross-origin API support (opsional jika frontend & backend berbeda domain/subdomain)
  const configuredCorsOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use('/api', (req, res, next) => {
    const reqOrigin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
    if (reqOrigin && configuredCorsOrigins.length > 0) {
      const allowAll = configuredCorsOrigins.includes('*');
      const isAllowed = allowAll || configuredCorsOrigins.includes(reqOrigin);
      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Requested-With, X-CBT-Encrypt, X-CBT-Kid, X-Dev-Token'
        );
        res.setHeader('Vary', 'Origin');
        if (req.method === 'OPTIONS') {
          return res.sendStatus(204);
        }
      }
    }
    next();
  });

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  // Lightweight health endpoint for connectivity checks
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // ECDH P-256 + HKDF-SHA256 Handshake for AES-256-GCM Payload Encryption
  app.post('/api/crypto/handshake', (req, res) => {
    try {
      const clientPublicJwk = req.body?.clientPublicJwk;
      if (
        !clientPublicJwk ||
        clientPublicJwk.kty !== 'EC' ||
        clientPublicJwk.crv !== 'P-256' ||
        typeof clientPublicJwk.x !== 'string' ||
        typeof clientPublicJwk.y !== 'string'
      ) {
        return res.status(400).json({ success: false, error: 'Kunci publik ECDH tidak valid.' });
      }

      const xBuf = Buffer.from(clientPublicJwk.x, 'base64url');
      const yBuf = Buffer.from(clientPublicJwk.y, 'base64url');
      if (xBuf.length !== 32 || yBuf.length !== 32) {
        return res.status(400).json({ success: false, error: 'Koordinat kurva P-256 tidak valid.' });
      }

      const ecdh = crypto.createECDH('prime256v1');
      ecdh.generateKeys();

      const clientPubRaw = Buffer.concat([Buffer.from([0x04]), xBuf, yBuf]);
      const sharedSecret = ecdh.computeSecret(clientPubRaw);

      const rawKid = crypto.randomBytes(12).toString('hex');
      const aesKey = Buffer.from(
        crypto.hkdfSync('sha256', sharedSecret, TRANSPORT_SALT, Buffer.from(rawKid, 'utf8'), 32)
      );

      const serverPub = ecdh.getPublicKey();
      const serverPublicJwk = {
        kty: 'EC',
        crv: 'P-256',
        x: serverPub.subarray(1, 33).toString('base64url'),
        y: serverPub.subarray(33, 65).toString('base64url')
      };

      const expiresAt = Date.now() + TRANSPORT_KEY_TTL_MS;
      const kid = wrapTransportKey(rawKid, aesKey, expiresAt);
      if (transportKeys.size > 20000) {
        const oldestKey = transportKeys.keys().next().value;
        if (oldestKey) transportKeys.delete(oldestKey);
      }
      transportKeys.set(kid, { aesKey, expiresAt, seenNonces: new Set<string>() });

      return res.json({ kid, hkdfInfo: rawKid, serverPublicJwk, expiresAt });
    } catch {
      return res.status(400).json({ success: false, error: 'Gagal membangun sesi enkripsi ECDH.' });
    }
  });

  // Transparent AES-256-GCM Request Decrypt & Response Encrypt Middleware
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/crypto/handshake') return next();
    const body = req.body;
    if (!body || body.encrypted !== true || body.alg !== 'ECDH-P256-AES-256-GCM') {
      return next();
    }

    try {
      const kid = String(body.kid || '');
      let entry = transportKeys.get(kid) || null;
      if (!entry && kid.startsWith('v2.')) {
        entry = unwrapTransportKey(kid);
      }
      if (!entry || Date.now() > entry.expiresAt) {
        return res.status(428).json({
          success: false,
          code: 'CRYPTO_KEY_EXPIRED',
          error: 'Sesi enkripsi diperbarui, silakan coba lagi.'
        });
      }

      const ts = Number(body.ts);
      const nonce = String(body.nonce || '');
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 300000) {
        return res.status(400).json({ success: false, error: 'Timestamp paket terenkripsi tidak valid atau kedaluwarsa.' });
      }
      if (!nonce || entry.seenNonces.has(nonce)) {
        return res.status(400).json({ success: false, error: 'Nonce paket tidak valid atau terdeteksi ulang (replay).' });
      }

      const iv = Buffer.from(String(body.iv || ''), 'base64');
      const ctWithTag = Buffer.from(String(body.ct || ''), 'base64');
      if (iv.length !== 12 || ctWithTag.length < 16) {
        return res.status(400).json({ success: false, error: 'Format cipher AES-GCM tidak valid.' });
      }

      const ciphertext = ctWithTag.subarray(0, ctWithTag.length - 16);
      const authTag = ctWithTag.subarray(ctWithTag.length - 16);
      const aad = Buffer.from(`${req.method.toUpperCase()}:${req.path}:${ts}:${nonce}`, 'utf8');

      const decipher = crypto.createDecipheriv('aes-256-gcm', entry.aesKey, iv);
      decipher.setAuthTag(authTag);
      decipher.setAAD(aad);
      const plainStr = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');

      if (entry.seenNonces.size > 500) {
        entry.seenNonces.clear();
      }
      entry.seenNonces.add(nonce);

      req.body = plainStr ? JSON.parse(plainStr) : {};

      if (req.headers['x-cbt-encrypt'] === '1') {
        const origJson = res.json.bind(res);
        (res as any).json = (payload: any) => {
          if (payload && payload.code === 'CRYPTO_KEY_EXPIRED') {
            return origJson(payload);
          }
          try {
            const rTs = Date.now();
            const rNonce = crypto.randomBytes(12).toString('hex');
            const rIv = crypto.randomBytes(12);
            const rAad = Buffer.from(`RES:${req.path}:${rTs}:${rNonce}`, 'utf8');
            const cipher = crypto.createCipheriv('aes-256-gcm', entry.aesKey, rIv);
            cipher.setAAD(rAad);
            const ctBuf = Buffer.concat([
              cipher.update(JSON.stringify(payload), 'utf8'),
              cipher.final(),
              cipher.getAuthTag()
            ]);
            return origJson({
              encrypted: true,
              alg: 'ECDH-P256-AES-256-GCM',
              kid,
              iv: rIv.toString('base64'),
              ct: ctBuf.toString('base64'),
              ts: rTs,
              nonce: rNonce
            });
          } catch {
            return origJson(payload);
          }
        };
      }

      return next();
    } catch {
      return res.status(400).json({ success: false, error: 'Gagal mendekripsi paket data terenkripsi.' });
    }
  });

  const httpServer = http.createServer(app);
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.requestTimeout = 120000;

  // --- WEBSOCKET SERVER (/ws-cbt ONLY) ---
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const host = req.headers.host || 'localhost';
      const parsedUrl = new URL(req.url || '/', `http://${host}`);
      if (parsedUrl.pathname !== '/ws-cbt') {
        // Ignore other paths (e.g., Vite HMR)
        return;
      }

      let token = parsedUrl.searchParams.get('token');
      if (!token) {
        const cookies = parseCookies(req.headers.cookie);
        token = cookies['cbt_session'];
      }

      const sess = getSessionFromToken(token);
      if (!sess) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, sess);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket, sess: AuthSession) => {
    const client: TrackedSocket = {
      ws,
      role: sess.role,
      nis: sess.role === 'siswa' ? String(sess.user?.NIS || '') : undefined,
      isAlive: true
    };
    trackedSockets.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      trackedSockets.delete(client);
    });

    ws.on('error', () => {
      trackedSockets.delete(client);
    });

    try {
      ws.send(JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() }));
    } catch {
      // Ignore send error
    }
  });

  const wsHeartbeatInterval = setInterval(() => {
    for (const client of trackedSockets) {
      if (!client.isAlive) {
        trackedSockets.delete(client);
        try {
          client.ws.terminate();
        } catch {
          // Ignore
        }
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        // Ignore
      }
    }
  }, 25000);
  wsHeartbeatInterval.unref();

  activeRealtimeChannel = initSupabaseRealtime();

  // --- AUTH ROUTES (Unified Single Login + Smart Ticket Queue 50/sec) ---
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { username, password, role, queueToken, retryPassToken } = req.body || {};
      const cleanUser = String(username || '').trim();
      const cleanPass = String(password || '').trim();

      if (!cleanUser || !cleanPass) {
        return res.status(400).json({ success: false, message: 'Username/NIS dan kata sandi wajib diisi.' });
      }

      const staffSummary = await getActiveStaffSummary();

      const issueSession = (sessionRole: UserRole, userObj: any) => {
        const sess = createSignedSessionToken(sessionRole, userObj);
        const token = sess.token;

        const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
        res.cookie('cbt_session', token, {
          httpOnly: true,
          secure: isHttps,
          sameSite: isHttps ? 'none' : 'lax',
          partitioned: isHttps,
          maxAge: SESSION_TTL_MS,
          path: '/'
        } as any);

        return res.json({ success: true, token, user: userObj });
      };

      const checkAdminCredentials = () => verifyAdminCredential(cleanUser, cleanPass);
      const checkGuruCredentials = () => verifyKaryawanCredential(cleanUser, cleanPass);

      const authenticateStudent = async (): Promise<{ ok: boolean; user?: any; status?: number; message?: string }> => {
        const { data: rpcData, error: rpcErr } = await runReadWithRetry(async () =>
          supabase.rpc('verify_student_login', {
            p_nis: cleanUser,
            p_password: cleanPass
          })
        );

        let loggedInStudent: Siswa | null = null;

        if (!rpcErr && rpcData?.success && rpcData?.userData) {
          loggedInStudent = {
            NIS: String(rpcData.userData.nis),
            nama: rpcData.userData.nama,
            kelas: rpcData.userData.kelas,
            tingkat: String(rpcData.userData.tingkat),
            konsentrasiKeahlian: rpcData.userData.konsentrasi || 'Umum'
          };
        } else {
          const { data: studentRow } = await runReadWithRetry(async () =>
            supabase
              .from('siswa')
              .select('nis, nama, kelas, tingkat, konsentrasi, password_hash, status_blokir')
              .eq('nis', cleanUser)
              .maybeSingle()
          );

          if (!studentRow) {
            return { ok: false, status: 401, message: 'Username/NIS tidak terdaftar atau kata sandi salah!' };
          }

          if (!studentRow.password_hash && safeCompareStrings(cleanPass, String(studentRow.nis))) {
            loggedInStudent = mapSiswaRow(studentRow);
          } else {
            return { ok: false, status: 401, message: 'Kata sandi salah! Periksa kembali NIS/Username dan password Anda.' };
          }
        }

        return { ok: true, user: { ...loggedInStudent, role: 'siswa' } };
      };

      const handleStudentLoginWithQueue = async () => {
        let canIssueRetryPass = false;

        if (typeof retryPassToken === 'string' && retryPassToken) {
          const rCheck = verifyLoginTicket(retryPassToken, 'r', cleanUser);
          if (rCheck.valid) {
            consumedQueueJtis.set(rCheck.jti, rCheck.expiresAt);
          } else {
            const slot = allocateLoginSlot();
            if (slot.waitSeconds > 0) {
              const newTicket = issueLoginQueueTicket(cleanUser, slot.waitSeconds, slot.position);
              return res.status(202).json({
                success: false,
                queued: true,
                queueToken: newTicket,
                waitSeconds: slot.waitSeconds,
                position: slot.position,
                maxWaitSeconds: LOGIN_QUEUE_MAX_WAIT_SEC,
                message: `Antrean masuk sedang diatur. Otomatis masuk dalam ${slot.waitSeconds} detik.`
              });
            }
          }
        } else if (typeof queueToken === 'string' && queueToken) {
          const qCheck = verifyLoginTicket(queueToken, 'q', cleanUser);
          if (qCheck.valid) {
            if (!qCheck.ready) {
              return res.status(202).json({
                success: false,
                queued: true,
                queueToken,
                waitSeconds: qCheck.remainSeconds,
                position: qCheck.position,
                maxWaitSeconds: LOGIN_QUEUE_MAX_WAIT_SEC,
                message: `Menunggu giliran antrean (${qCheck.remainSeconds} detik lagi)...`
              });
            }
            consumedQueueJtis.set(qCheck.jti, qCheck.expiresAt);
            canIssueRetryPass = true;
          } else {
            const slot = allocateLoginSlot();
            if (slot.waitSeconds > 0) {
              const newTicket = issueLoginQueueTicket(cleanUser, slot.waitSeconds, slot.position);
              return res.status(202).json({
                success: false,
                queued: true,
                queueToken: newTicket,
                waitSeconds: slot.waitSeconds,
                position: slot.position,
                maxWaitSeconds: LOGIN_QUEUE_MAX_WAIT_SEC,
                message: `Antrean masuk sedang diatur. Otomatis masuk dalam ${slot.waitSeconds} detik.`
              });
            }
          }
        } else {
          const slot = allocateLoginSlot();
          if (slot.waitSeconds > 0) {
            const newTicket = issueLoginQueueTicket(cleanUser, slot.waitSeconds, slot.position);
            return res.status(202).json({
              success: false,
              queued: true,
              queueToken: newTicket,
              waitSeconds: slot.waitSeconds,
              position: slot.position,
              maxWaitSeconds: LOGIN_QUEUE_MAX_WAIT_SEC,
              message: `Trafik masuk sedang padat (antrean ke-${slot.position}). Otomatis masuk dalam ${slot.waitSeconds} detik.`
            });
          }
        }

        const stuRes = await authenticateStudent();
        if (!stuRes.ok || !stuRes.user) {
          const nextRetryPass = canIssueRetryPass ? issueLoginRetryPass(cleanUser) : undefined;
          return res.status(stuRes.status || 401).json({
            success: false,
            message: stuRes.message || 'Username/NIS atau kata sandi salah!',
            ...(nextRetryPass ? { retryPassToken: nextRetryPass } : {})
          });
        }
        const [sessionSplitCfg, allSiswas] = await Promise.all([getCachedSessionSplitConfig(), fetchAllSiswa()]);
        const sessAccess = resolveStudentSessionAccess(stuRes.user, allSiswas, sessionSplitCfg);
        if (!sessAccess.allowed) {
          return res.status(403).json({
            success: false,
            message: sessAccess.reason,
            sessionInfo: sessAccess
          });
        }
        return issueSession('siswa', { ...stuRes.user, sessionInfo: sessAccess });
      };

      // Explicit role compatibility (Admin & Guru always bypass student queue)
      if (role === 'admin') {
        if (await checkAdminCredentials()) {
          return issueSession('admin', { name: 'Super Admin', role: 'admin', username: staffSummary.adminUsername });
        }
        return res.status(401).json({ success: false, message: 'Username atau password admin salah!' });
      }

      if (role === 'guru') {
        if (await checkGuruCredentials()) {
          return issueSession('guru', { name: 'Karyawan / Guru', role: 'guru', username: staffSummary.karyawanUsername });
        }
        return res.status(401).json({ success: false, message: 'Username atau password karyawan/guru salah!' });
      }

      if (role === 'siswa') {
        return handleStudentLoginWithQueue();
      }

      // Unified Single Login (Auto-detect Admin -> Guru -> Siswa)
      if (await checkAdminCredentials()) {
        return issueSession('admin', { name: 'Super Admin', role: 'admin', username: staffSummary.adminUsername });
      }

      if (await checkGuruCredentials()) {
        return issueSession('guru', { name: 'Karyawan / Guru', role: 'guru', username: staffSummary.karyawanUsername });
      }

      if (
        safeCompareStrings(cleanUser, staffSummary.adminUsername) ||
        safeCompareStrings(cleanUser.toLowerCase(), staffSummary.karyawanUsername.toLowerCase())
      ) {
        return res.status(401).json({ success: false, message: 'Username/NIS atau kata sandi salah!' });
      }

      return handleStudentLoginWithQueue();
    } catch (err: any) {
      console.error('Login error:', err);
      return res.status(500).json({ success: false, message: 'Gagal memproses login: ' + err.message });
    }
  });

  app.get('/api/auth/me', (req, res) => {
    const sess = getSessionFromRequest(req);
    if (!sess) {
      return res.status(401).json({ authenticated: false });
    }
    return res.json({ authenticated: true, token: sess.token, user: sess.user });
  });

  app.post('/api/auth/logout', (req, res) => {
    const sess = getSessionFromRequest(req);
    if (sess) {
      if (sess.jti) {
        revokedSessionJtis.set(sess.jti, sess.expiresAt);
      }
      authSessions.delete(sess.token);
    }
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.clearCookie('cbt_session', {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? 'none' : 'lax',
      partitioned: isHttps,
      path: '/'
    } as any);
    return res.json({ success: true });
  });

  // --- PUBLIC BRANDING & TODAY SCHEDULE ROUTES (CORS-enabled for Google Sites / Blogger Portal) ---
  app.use('/api/public', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  app.get('/api/public/settings', async (req, res) => {
    try {
      const cfg = await getCachedConfig();
      res.json(cfg);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/public/tingkat', async (_req, res) => {
    try {
      const list = await getCachedMasterTingkat();
      res.json({ success: true, data: list });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/public/today-schedule', async (_req, res) => {
    try {
      await syncAutoSchedules();
      const [cfg, allMapel] = await Promise.all([getCachedConfig(), fetchAllMapel()]);
      const nowMs = Date.now();
      const getWibDateKey = (ms: number) => new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10);
      const todayWibDate = getWibDateKey(nowMs);

      const todaySchedules = allMapel
        .map((m) => {
          const startMs = parseWIBTimestamp(m.jadwal);
          const endMs = parseWIBTimestamp(m.jadwalSelesai);
          const isToday =
            (startMs !== null && getWibDateKey(startMs) === todayWibDate) ||
            (endMs !== null && getWibDateKey(endMs) === todayWibDate) ||
            m.aktif === true;

          if (!isToday) return null;

          let status: 'berlangsung' | 'akan_datang' | 'selesai' = 'selesai';
          if (m.aktif) {
            status = 'berlangsung';
          } else if (startMs !== null && nowMs < startMs) {
            status = 'akan_datang';
          }

          return {
            id: m.id,
            nama: m.nama,
            tingkat: m.tingkat,
            jadwal: m.jadwal || '',
            jadwalSelesai: m.jadwalSelesai || '',
            durasi: m.durasi,
            aktif: m.aktif,
            autoJadwal: m.autoJadwal || 'Manual',
            status,
            startMs: startMs ?? Number.MAX_SAFE_INTEGER
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) => a.startMs - b.startMs || a.tingkat.localeCompare(b.tingkat) || a.nama.localeCompare(b.nama))
        .map(({ startMs: _ignore, ...rest }) => rest);

      res.setHeader('Cache-Control', 'public, max-age=5');
      res.json({
        serverTimeIso: new Date(nowMs).toISOString(),
        todayWibDate,
        namaSekolah: cfg.namaSekolah,
        judulKegiatan: cfg.judulKegiatan,
        schedules: todaySchedules
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Public essay answer image viewer (supports clickable links from exported Excel)
  app.get('/api/public/essay-image/hasil/:hasilId/:soalId', async (req, res) => {
    try {
      const hasilId = String(req.params.hasilId || '').trim();
      const soalId = String(req.params.soalId || '').trim();
      if (!hasilId || !soalId) {
        return res.status(400).send('Parameter gambar tidak valid.');
      }

      const { data: row, error } = await runReadWithRetry(async () =>
        supabase.from('hasil').select('jawaban_detail').eq('id', hasilId).maybeSingle()
      );
      if (error || !row) {
        return res.status(404).send('Data jawaban tidak ditemukan.');
      }

      const detail = row.jawaban_detail || {};
      const answers = detail && typeof detail === 'object' && 'answers' in detail ? detail.answers || {} : detail;
      const ans = answers?.[soalId];
      if (!ans || typeof ans !== 'object') {
        return res.status(404).send('Gambar jawaban esai tidak ditemukan.');
      }

      if (typeof ans.imageUrl === 'string' && ans.imageUrl.startsWith('/api/public/essay-image/')) {
        const keyPart = ans.imageUrl.slice('/api/public/essay-image/'.length);
        const match = ESSAY_IMAGE_KEY_REGEX.exec(keyPart);
        if (match) {
          const [, mId, nisPart, filePart, ext] = match;
          const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
          const cached = essayImageCache.get(keyPart);
          if (cached && Date.now() < cached.expiresAt) {
            res.setHeader('Content-Type', cached.mime);
            res.setHeader('Content-Disposition', 'inline');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.send(cached.buf);
          }
          const storagePath = `essay-answers/${mId}/${nisPart}/${filePart}.${ext}`;
          const { data: blobData, error: dlErr } = await supabase.storage.from('cbt-assets').download(storagePath);
          if (!dlErr && blobData) {
            const arrBuf = await blobData.arrayBuffer();
            const buf = Buffer.from(arrBuf);
            essayImageCache.set(keyPart, { buf, mime, expiresAt: Date.now() + 30 * 60 * 1000 });
            res.setHeader('Content-Type', mime);
            res.setHeader('Content-Disposition', 'inline');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.send(buf);
          }
        }
      }

      if (typeof ans.imageData === 'string') {
        const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(ans.imageData.trim());
        if (m) {
          const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
          const buf = Buffer.from(m[2], 'base64');
          res.setHeader('Content-Type', mime);
          res.setHeader('Content-Disposition', 'inline');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'public, max-age=86400');
          return res.send(buf);
        }
      }

      return res.status(404).send('Gambar jawaban esai tidak tersedia.');
    } catch {
      return res.status(500).send('Gagal memuat gambar jawaban.');
    }
  });

  app.get('/api/public/essay-image/:imageId', async (req, res) => {
    try {
      const imageId = String(req.params.imageId || '').trim();
      const match = ESSAY_IMAGE_KEY_REGEX.exec(imageId);
      if (!match) {
        return res.status(400).send('ID gambar tidak valid.');
      }

      const [, mId, nisPart, filePart, ext] = match;
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

      const cached = essayImageCache.get(imageId);
      if (cached && Date.now() < cached.expiresAt) {
        res.setHeader('Content-Type', cached.mime);
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(cached.buf);
      }

      const storagePath = `essay-answers/${mId}/${nisPart}/${filePart}.${ext}`;
      const { data: blobData, error } = await supabase.storage.from('cbt-assets').download(storagePath);
      if (error || !blobData) {
        return res.status(404).send('Gambar jawaban tidak ditemukan di penyimpanan.');
      }

      const arrBuf = await blobData.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      if (essayImageCache.size > 400) {
        const oldest = essayImageCache.keys().next().value;
        if (oldest) essayImageCache.delete(oldest);
      }
      essayImageCache.set(imageId, { buf, mime, expiresAt: Date.now() + 30 * 60 * 1000 });

      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(buf);
    } catch {
      return res.status(500).send('Gagal memuat gambar jawaban.');
    }
  });

  // --- ADMIN & STAFF READ SETTINGS ---
  app.get('/api/admin/settings', requireStaffRead, async (req, res) => {
    try {
      const cfg = await getCachedConfig();
      res.json(cfg);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/admin/settings', requireAdmin, async (req, res) => {
    try {
      const body: Pengaturan = req.body;
      const updatePayload = {
        nama_sekolah: body.namaSekolah,
        judul_kegiatan: body.judulKegiatan,
        logo_id: body.logoSekolah || '',
        anti_cheat: body.antiKecuranganAktif !== false ? 'On' : 'Off',
        fullscreen: body.layarPenuhAktif !== false ? 'On' : 'Off',
        tampil_nilai: body.tampilNilai ? 'On' : 'Off',
        auto_submit_exit: body.autoSubmitExit ? 'On' : 'Off',
        updated_at: new Date().toISOString()
      };

      const { data, error } = await supabase
        .from('config')
        .upsert({ id: 1, ...updatePayload })
        .select()
        .single();

      if (error) throw error;

      if (
        body.gelombangAktif !== undefined ||
        body.gelombangJedaMenit !== undefined ||
        body.gelombangJumlah !== undefined ||
        body.gelombangOffsetJenjangMenit !== undefined
      ) {
        const curWave = await getCachedWaveConfig();
        await saveWaveConfig({
          gelombangAktif: body.gelombangAktif !== undefined ? Boolean(body.gelombangAktif) : curWave.gelombangAktif,
          jedaMenit: body.gelombangJedaMenit !== undefined ? Number(body.gelombangJedaMenit) : curWave.jedaMenit,
          jumlahGelombang: body.gelombangJumlah !== undefined ? Number(body.gelombangJumlah) : curWave.jumlahGelombang,
          offsetJenjangMenit:
            body.gelombangOffsetJenjangMenit !== undefined
              ? Number(body.gelombangOffsetJenjangMenit)
              : curWave.offsetJenjangMenit
        });
      }

      if (
        body.sesiModeAktif !== undefined ||
        body.sesiPembagian !== undefined ||
        body.sesi1Kelas !== undefined ||
        body.sesiKontrolMode !== undefined ||
        body.sesiAktifManual !== undefined ||
        body.sesi1JamMulai !== undefined ||
        body.sesi1JamSelesai !== undefined ||
        body.sesi2JamMulai !== undefined ||
        body.sesi2JamSelesai !== undefined ||
        body.antreanMuatDanKirimDetik !== undefined
      ) {
        const curSplit = await getCachedSessionSplitConfig();
        await saveSessionSplitConfig(
          normalizeSessionSplitConfig({
            ...curSplit,
            ...body
          })
        );
      }

      invalidateConfigCache();
      broadcastRealtime({ type: 'db:config', table: 'config' }, 'all');

      const freshCfg = await getCachedConfig();
      res.json({ success: true, message: 'Pengaturan sekolah berhasil diperbarui', data: freshCfg });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/admin/staff-credentials', requireAdmin, async (_req, res) => {
    try {
      const summary = await getActiveStaffSummary();
      return res.json({ success: true, ...summary });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Gagal memuat informasi akun staf.' });
    }
  });

  app.put('/api/admin/staff-credentials', requireAdmin, async (req, res) => {
    try {
      const target = String(req.body?.target || '').trim();
      const currentAdminPassword = String(req.body?.currentAdminPassword || '').trim();
      const newUsername = String(req.body?.newUsername || '').trim();
      const newPassword = String(req.body?.newPassword || '').trim();

      if (target !== 'admin' && target !== 'karyawan') {
        return res.status(400).json({ success: false, error: 'Target akun tidak valid (admin atau karyawan).' });
      }

      if (!currentAdminPassword) {
        return res.status(400).json({
          success: false,
          error: 'Password admin saat ini wajib diisi untuk verifikasi keamanan.'
        });
      }

      const adminVerified = await verifyAdminPasswordOnly(currentAdminPassword);
      if (!adminVerified) {
        return res.status(403).json({
          success: false,
          error: 'Password admin saat ini tidak sesuai. Perubahan akun ditolak.'
        });
      }

      if (!newUsername || newUsername.length < 3 || newUsername.length > 50 || !/^[a-zA-Z0-9._-]+$/.test(newUsername)) {
        return res.status(400).json({
          success: false,
          error: 'Username harus 3–50 karakter dan hanya boleh berisi huruf, angka, titik, garis bawah (_), atau tanda hubung (-).'
        });
      }

      if (newPassword && (newPassword.length < 6 || newPassword.length > 100)) {
        return res.status(400).json({
          success: false,
          error: 'Password baru minimal 6 karakter (maksimal 100 karakter).'
        });
      }

      const currentFile = await getCachedStaffCredentials();
      const fallbackAdmin = getFallbackAdminCreds();
      const fallbackKaryawan = getFallbackKaryawanCreds();
      const otherUsername =
        target === 'admin'
          ? currentFile.karyawan?.username || fallbackKaryawan.username
          : currentFile.admin?.username || fallbackAdmin.username;

      if (newUsername.toLowerCase() === otherUsername.toLowerCase()) {
        return res.status(400).json({
          success: false,
          error: `Username "${newUsername}" sudah dipakai oleh akun ${target === 'admin' ? 'Karyawan/Guru' : 'Admin'}. Gunakan username yang berbeda.`
        });
      }

      const nowIso = new Date().toISOString();
      const nextFile: StaffCredentialsFile = { ...currentFile };

      if (target === 'admin') {
        const existingHash = currentFile.admin?.passwordHash;
        if (!newPassword && !existingHash) {
          nextFile.admin = {
            username: newUsername,
            passwordHash: hashScryptPassword(fallbackAdmin.password),
            updatedAt: nowIso
          };
        } else {
          nextFile.admin = {
            username: newUsername,
            passwordHash: newPassword ? hashScryptPassword(newPassword) : existingHash!,
            updatedAt: nowIso
          };
        }
      } else {
        const existingHash = currentFile.karyawan?.passwordHash;
        if (!newPassword && !existingHash) {
          nextFile.karyawan = {
            username: newUsername,
            passwordHash: hashScryptPassword(fallbackKaryawan.passwords[0]),
            updatedAt: nowIso
          };
        } else {
          nextFile.karyawan = {
            username: newUsername,
            passwordHash: newPassword ? hashScryptPassword(newPassword) : existingHash!,
            updatedAt: nowIso
          };
        }
      }

      await saveStaffCredentialsFile(nextFile);
      const summary = await getActiveStaffSummary();

      return res.json({
        success: true,
        message: `Akun ${target === 'admin' ? 'Admin' : 'Karyawan (Guru)'} berhasil diperbarui.`,
        ...summary
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Gagal memperbarui kredensial akun.'
      });
    }
  });

  app.get('/api/admin/download-hosting-zip', requireAdmin, (req, res) => {
    const type = String(req.query.type || 'update').toLowerCase() === 'full' ? 'full' : 'update';
    const fileName = type === 'full' ? 'cbt-public_html.zip' : 'cbt-update-hosting.zip';
    const zipPath = path.resolve(process.cwd(), fileName);
    if (!fs.existsSync(zipPath)) {
      return res.status(404).json({
        success: false,
        error: `Arsip ${fileName} belum tersedia. Jalankan build paket hosting terlebih dahulu.`
      });
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return res.sendFile(zipPath);
  });

  app.get('/api/admin/db-stats', requireAdmin, async (_req, res) => {
    try {
      const [
        siswaList,
        mapelList,
        soalList,
        hasilRows,
        sesiRows,
        cfgData,
        sysBucket,
        draftsBucket,
        essayBucket,
        projectInfo
      ] = await Promise.all([
        fetchAllSiswa(),
        fetchAllMapel(),
        fetchAllSoal(),
        fetchAllHasilRaw(),
        fetchAllSesiUjian(),
        getCachedConfig(),
        measureStoragePrefixUsage('system', 5),
        measureStoragePrefixUsage('drafts', 25),
        measureStoragePrefixUsage('essay-answers', 25),
        getCachedSupabaseProjectMeta()
      ]);

      const utf8Bytes = (val: unknown) => {
        if (val === undefined || val === null) return 0;
        const str = typeof val === 'string' ? val : JSON.stringify(val);
        return Buffer.byteLength(str, 'utf8');
      };

      const PG_OVERHEAD_MULTIPLIER = 1.35;

      let soalPayloadBytes = 0;
      let soalImagesBytes = 0;
      let soalWithImagesCount = 0;
      for (const s of soalList) {
        const imgBytes = s.image ? Buffer.byteLength(s.image, 'utf8') : 0;
        if (imgBytes > 0) {
          soalWithImagesCount += 1;
          soalImagesBytes += imgBytes;
        }
        soalPayloadBytes +=
          110 +
          utf8Bytes(s.pertanyaan) +
          utf8Bytes(s.opsiPG) +
          utf8Bytes(s.opsiPGKompleks) +
          utf8Bytes(s.opsiPGKategori) +
          utf8Bytes(s.opsiMenjodohkan) +
          utf8Bytes(s.kunciJawaban) +
          imgBytes;
      }

      let hasilPayloadBytes = 0;
      for (const h of hasilRows) {
        hasilPayloadBytes +=
          120 +
          utf8Bytes(h.nis) +
          utf8Bytes(h.nama) +
          utf8Bytes(h.kelas) +
          utf8Bytes(h.jawaban_detail);
      }

      let siswaPayloadBytes = 0;
      for (const st of siswaList) {
        siswaPayloadBytes +=
          95 +
          utf8Bytes(st.NIS) +
          utf8Bytes(st.nama) +
          utf8Bytes(st.kelas) +
          utf8Bytes(st.konsentrasiKeahlian);
      }

      let sesiPayloadBytes = 0;
      for (const se of sesiRows) {
        sesiPayloadBytes += 100 + utf8Bytes(se.nis) + utf8Bytes(se.id_mapel) + utf8Bytes(se.waktu_mulai);
      }

      let mapelConfigPayloadBytes = 250 + utf8Bytes(cfgData);
      for (const m of mapelList) {
        mapelConfigPayloadBytes += 100 + utf8Bytes(m.nama) + utf8Bytes(m.jadwal) + utf8Bytes(m.jadwalSelesai);
      }

      const soalBytes = Math.round(soalPayloadBytes * PG_OVERHEAD_MULTIPLIER);
      const hasilBytes = Math.round(hasilPayloadBytes * PG_OVERHEAD_MULTIPLIER);
      const siswaBytes = Math.round(siswaPayloadBytes * PG_OVERHEAD_MULTIPLIER);
      const sesiBytes = Math.round(sesiPayloadBytes * PG_OVERHEAD_MULTIPLIER);
      const mapelConfigBytes = Math.round(mapelConfigPayloadBytes * PG_OVERHEAD_MULTIPLIER);

      const dbUsedBytes = soalBytes + hasilBytes + siswaBytes + sesiBytes + mapelConfigBytes;
      const dbQuotaBytes = 500 * 1024 * 1024; // 500 MB (Supabase Free Plan Postgres quota)
      const dbRemainingBytes = Math.max(0, dbQuotaBytes - dbUsedBytes);
      const dbPercentUsed = Number(Math.min(100, (dbUsedBytes / dbQuotaBytes) * 100).toFixed(2));

      const storageUsedBytes = sysBucket.bytes + draftsBucket.bytes + essayBucket.bytes;
      const storageFileCount = sysBucket.files + draftsBucket.files + essayBucket.files;
      const storageQuotaBytes = 1024 * 1024 * 1024; // 1 GB (Supabase Free Plan Storage quota)
      const storageRemainingBytes = Math.max(0, storageQuotaBytes - storageUsedBytes);
      const storagePercentUsed = Number(Math.min(100, (storageUsedBytes / storageQuotaBytes) * 100).toFixed(2));

      const tables = [
        { key: 'soal', label: 'Bank Soal & Gambar', rows: soalList.length, bytes: soalBytes, color: '#2563eb' },
        { key: 'hasil', label: 'Hasil & Jawaban', rows: hasilRows.length, bytes: hasilBytes, color: '#059669' },
        { key: 'siswa', label: 'Data Siswa', rows: siswaList.length, bytes: siswaBytes, color: '#4f46e5' },
        { key: 'sesi', label: 'Sesi Ujian Aktif', rows: sesiRows.length, bytes: sesiBytes, color: '#d97706' },
        { key: 'mapel_config', label: 'Mapel & Pengaturan', rows: mapelList.length + 1, bytes: mapelConfigBytes, color: '#0284c7' }
      ];

      const largestTable = [...tables].sort((a, b) => b.bytes - a.bytes)[0] || tables[0];
      const healthStatus = dbPercentUsed >= 85 || storagePercentUsed >= 85
        ? 'kritis'
        : dbPercentUsed >= 65 || storagePercentUsed >= 65
          ? 'perhatian'
          : 'optimal';

      const availableClasses = Array.from(
        new Set(siswaList.map((s) => String(s.kelas || '').trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }));

      const notes: string[] = [];
      if (soalWithImagesCount > 0) {
        notes.push(
          `${soalWithImagesCount} soal memiliki gambar Base64 tertanam (${(soalImagesBytes / (1024 * 1024)).toFixed(2)} MB sebelum overhead indeks).`
        );
      } else {
        notes.push('Belum ada gambar Base64 di Bank Soal; ruang basis data masih sangat lega.');
      }
      if (hasilRows.length > 0) {
        notes.push(
          `Rata-rata 1 rekaman hasil ujian membutuhkan ~${(hasilBytes / hasilRows.length / 1024).toFixed(1)} KB ruang database.`
        );
      }
      if (draftsBucket.files > 0 || essayBucket.files > 0) {
        notes.push(
          `Penyimpanan berkas menampung ${draftsBucket.files} draf sesi aktif & ${essayBucket.files} foto jawaban esai.`
        );
      } else {
        notes.push('Estimasi kuota kapasitas basis data & ruang penyimpanan berkas aktif aplikasi CBT.');
      }

      res.json({
        connected: true,
        projectInfo,
        siswa: siswaList.length,
        mapel: mapelList.length,
        soal: soalList.length,
        hasil: hasilRows.length,
        sesiAktif: sesiRows.length,
        availableClasses,
        memory: {
          dbUsedBytes,
          dbQuotaBytes,
          dbRemainingBytes,
          dbPercentUsed,
          storageUsedBytes,
          storageQuotaBytes,
          storageRemainingBytes,
          storagePercentUsed,
          storageFileCount,
          tables,
          insights: {
            soalWithImagesCount,
            soalImagesBytes,
            avgBytesPerSoal: soalList.length > 0 ? Math.round(soalBytes / soalList.length) : 0,
            avgBytesPerHasil: hasilRows.length > 0 ? Math.round(hasilBytes / hasilRows.length) : 0,
            largestTableLabel: largestTable.label,
            largestTableBytes: largestTable.bytes,
            healthStatus,
            notes
          }
        }
      });
    } catch (err: any) {
      res.status(500).json({ connected: false, error: err.message });
    }
  });

  app.put('/api/admin/supabase-meta', requireAdmin, async (req, res) => {
    try {
      const projectName = String(req.body?.projectName || '').trim().slice(0, 100);
      const ownerEmail = String(req.body?.ownerEmail || '').trim().slice(0, 120);

      if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
        return res.status(400).json({ success: false, error: 'Format email akun Supabase tidak valid.' });
      }

      const currentRef = extractSupabaseProjectRef(sbConfig.url);
      await saveSupabaseProjectMeta({
        projectRef: currentRef,
        projectName,
        ownerEmail,
        updatedAt: new Date().toISOString()
      });

      const projectInfo = await getCachedSupabaseProjectMeta();
      return res.json({ success: true, projectInfo, message: 'Informasi projek Supabase berhasil disimpan.' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Gagal menyimpan info projek Supabase.' });
    }
  });

  app.post('/api/admin/database/reset', requireAdmin, async (req, res) => {
    try {
      const cleanUser = String(req.body?.username || '').trim();
      const cleanPass = String(req.body?.password || '').trim();

      if (!cleanUser || !cleanPass) {
        return res.status(400).json({
          success: false,
          error: 'Username dan password admin wajib diisi untuk konfirmasi reset database.'
        });
      }

      const adminOk = await verifyAdminCredential(cleanUser, cleanPass);
      if (!adminOk) {
        return res.status(403).json({
          success: false,
          error: 'Konfirmasi gagal: Username atau password admin tidak sesuai!'
        });
      }

      // Hanya hapus isi baris data (DML DELETE), JANGAN pernah menghapus struktur tabel atau tabel config.
      // Dengan demikian skema database, kolom, indeks, dan pengaturan sekolah tetap utuh tanpa perlu setup ulang.
      const delSesi = await supabase.from('sesi_ujian').delete().or('nis.not.is.null,nis.is.null');
      if (delSesi.error) throw delSesi.error;

      const delHasil = await supabase.from('hasil').delete().or('nis.not.is.null,nis.is.null');
      if (delHasil.error) throw delHasil.error;

      const delSoal = await supabase.from('soal').delete().or('id_mapel.not.is.null,id_mapel.is.null');
      if (delSoal.error) throw delSoal.error;

      const delMapel = await supabase.from('mapel').delete().or('id_mapel.not.is.null,id_mapel.is.null');
      if (delMapel.error) throw delMapel.error;

      const delSiswa = await supabase.from('siswa').delete().or('nis.not.is.null,nis.is.null');
      if (delSiswa.error) throw delSiswa.error;

      activeExamAnswers.clear();
      draftLastPersistedAt.clear();
      recentCompletedResults.clear();
      essayImageCache.clear();
      recentNotifiedNewNis.clear();
      globalStudentResetAt = Date.now();
      for (const [tok, sess] of Array.from(authSessions.entries())) {
        if (sess.role === 'siswa') authSessions.delete(tok);
      }
      invalidateMapelCache();
      invalidateSoalCache();
      invalidateSiswaCache();
      invalidateSesiCache();
      invalidateHasilCache();

      broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian' }, 'all');
      broadcastRealtime({ type: 'db:hasil', table: 'hasil' }, 'staff');
      broadcastRealtime({ type: 'db:soal', table: 'soal' }, 'staff');
      broadcastRealtime({ type: 'db:mapel', table: 'mapel' }, 'all');
      broadcastRealtime({ type: 'db:siswa', table: 'siswa' }, 'staff');

      return res.json({
        success: true,
        message: 'Seluruh isi data (Siswa, Mapel, Bank Soal, Hasil Ujian, dan Sesi Ujian) berhasil dihapus. Struktur tabel dan pengaturan sekolah tetap utuh tanpa perlu setup ulang.'
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Gagal mereset database Supabase.'
      });
    }
  });

  // --- ADMIN & GURU SCORE ANALYTICS FOR DASHBOARD ---
  app.get('/api/admin/analytics', requireStaffRead, async (req, res) => {
    try {
      const mapelFilter = req.query.mapelId ? String(req.query.mapelId) : 'Semua';
      const tingkatFilter = req.query.tingkat ? String(req.query.tingkat) : 'Semua';

      const [allHasil, allMapel] = await Promise.all([fetchAllHasil(), fetchAllMapel()]);

      const filteredHasil = allHasil.filter((h) => {
        const matchMapel = mapelFilter === 'Semua' || !mapelFilter || h.mapelId === mapelFilter;
        const matchTingkat = tingkatFilter === 'Semua' || !tingkatFilter || h.tingkatSiswa === tingkatFilter;
        return matchMapel && matchTingkat;
      });

      const totalHasil = filteredHasil.length;
      let sum = 0;
      let maxScore = totalHasil > 0 ? 0 : 0;
      let minScore = totalHasil > 0 ? 100 : 0;
      let passCount = 0;
      let selesaiCount = 0;
      let timeoutCount = 0;
      let cheatCount = 0;

      const bins = [
        { label: '< 50', range: '0 - 49', count: 0, colorKey: 'danger' as const },
        { label: '50 - 69', range: '50 - 69', count: 0, colorKey: 'warn' as const },
        { label: '70 - 74', range: '70 - 74', count: 0, colorKey: 'amber' as const },
        { label: '75 - 84', range: '75 - 84', count: 0, colorKey: 'info' as const },
        { label: '85 - 100', range: '85 - 100', count: 0, colorKey: 'success' as const }
      ];

      const mapelAgg = new Map<string, { scores: number[]; pass: number; nama: string; tingkat: string }>();

      filteredHasil.forEach((h) => {
        const val = Number(h.nilai) || 0;
        sum += val;
        if (val > maxScore) maxScore = val;
        if (val < minScore) minScore = val;
        if (val >= 75) passCount++;

        if (h.status === 'curang') cheatCount++;
        else if (h.status === 'kehabisan_waktu') timeoutCount++;
        else selesaiCount++;

        if (val < 50) bins[0].count++;
        else if (val < 70) bins[1].count++;
        else if (val < 75) bins[2].count++;
        else if (val < 85) bins[3].count++;
        else bins[4].count++;

        const existing = mapelAgg.get(h.mapelId) || {
          scores: [],
          pass: 0,
          nama: h.namaMapel,
          tingkat: h.tingkatSiswa
        };
        existing.scores.push(val);
        if (val >= 75) existing.pass++;
        mapelAgg.set(h.mapelId, existing);
      });

      const distribution: ScoreDistributionBucket[] = bins.map((b) => ({
        ...b,
        percentage: totalHasil > 0 ? Math.round((b.count / totalHasil) * 100) : 0
      }));

      const perMapel: MapelScoreSummary[] = allMapel
        .filter((m) => (mapelFilter === 'Semua' || !mapelFilter || m.id === mapelFilter) && (tingkatFilter === 'Semua' || !tingkatFilter || m.tingkat === tingkatFilter))
        .map((m) => {
          const agg = mapelAgg.get(m.id);
          if (!agg || agg.scores.length === 0) {
            return {
              mapelId: m.id,
              namaMapel: m.nama,
              tingkat: m.tingkat,
              peserta: 0,
              avg: 0,
              min: 0,
              max: 0,
              passCount: 0,
              passRate: 0
            };
          }
          const mSum = agg.scores.reduce((a, b) => a + b, 0);
          return {
            mapelId: m.id,
            namaMapel: m.nama,
            tingkat: m.tingkat,
            peserta: agg.scores.length,
            avg: Math.round((mSum / agg.scores.length) * 10) / 10,
            min: Math.min(...agg.scores),
            max: Math.max(...agg.scores),
            passCount: agg.pass,
            passRate: Math.round((agg.pass / agg.scores.length) * 100)
          };
        });

      const payload: DashboardAnalyticsData = {
        totalHasil,
        avgScore: totalHasil > 0 ? Math.round((sum / totalHasil) * 10) / 10 : 0,
        maxScore,
        minScore,
        passCount,
        passRate: totalHasil > 0 ? Math.round((passCount / totalHasil) * 100) : 0,
        remedialCount: totalHasil - passCount,
        statusCounts: {
          selesai: selesaiCount,
          kehabisanWaktu: timeoutCount,
          curang: cheatCount
        },
        distribution,
        perMapel
      };

      res.json(payload);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- ADMIN SISWA CRUD ---
  app.get('/api/admin/siswa', requireStaffRead, async (req, res) => {
    try {
      const list = await fetchAllSiswa();
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/siswa', requireAdmin, async (req, res) => {
    try {
      const data: Siswa = req.body;
      if (!data.NIS) return res.status(400).json({ error: 'NIS wajib diisi' });

      const { data: existing } = await supabase.from('siswa').select('nis').eq('nis', data.NIS).maybeSingle();
      if (existing) {
        return res.status(400).json({ error: 'Siswa dengan NIS tersebut sudah terdaftar' });
      }

      const { data: inserted, error } = await supabase
        .from('siswa')
        .insert({
          nis: data.NIS,
          nama: data.nama,
          kelas: data.kelas,
          tingkat: data.tingkat || '10',
          konsentrasi: data.konsentrasiKeahlian || 'Umum',
          status_blokir: '',
          pelanggaran: 0,
          password_hash: ''
        })
        .select()
        .single();

      if (error) throw error;
      invalidateSiswaCache();
      markRecentNewNis([String(data.NIS)]);
      broadcastRealtime(
        {
          type: 'student:new',
          table: 'siswa',
          nis: String(data.NIS),
          nama: String(data.nama || ''),
          kelas: String(data.kelas || ''),
          tingkat: String(data.tingkat || '10'),
          count: 1,
          action: 'single'
        },
        'staff'
      );
      broadcastRealtime({ type: 'db:siswa', table: 'siswa', nis: String(data.NIS) }, 'staff');
      res.json({ success: true, data: mapSiswaRow(inserted) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/siswa/bulk', requireAdmin, async (req, res) => {
    try {
      const list: Siswa[] = req.body;
      if (!Array.isArray(list)) {
        return res.status(400).json({ error: 'Data harus berupa list/array siswa' });
      }

      const normalizeTingkat = (raw: any) => {
        const t = String(raw || '10').trim().toLowerCase();
        if (t.includes('xii') || t === '12') return '12';
        if (t.includes('xi') || t === '11') return '11';
        if (t === 'x' || t === '10') return '10';
        return String(raw || '10').trim();
      };

      const dedupMap = new Map<string, Siswa>();
      for (const s of list) {
        const nis = String(s?.NIS || '').trim();
        const nama = String(s?.nama || '').trim();
        const kelas = String(s?.kelas || '').trim();
        if (!nis || !nama || !kelas) continue;
        dedupMap.set(nis, {
          NIS: nis,
          nama,
          kelas,
          tingkat: normalizeTingkat(s.tingkat),
          konsentrasiKeahlian: String(s.konsentrasiKeahlian || 'Umum').trim() || 'Umum'
        });
      }
      const cleanList = Array.from(dedupMap.values());
      const existingSiswa = await fetchAllSiswa();
      const existingNisSet = new Set(existingSiswa.map((s) => s.NIS));

      let addedCount = 0;
      let updatedCount = 0;
      const newStudentsPreview: Siswa[] = [];

      const upsertRows = cleanList.map((item) => {
        if (existingNisSet.has(item.NIS)) {
          updatedCount++;
        } else {
          addedCount++;
          newStudentsPreview.push(item);
        }
        return {
          nis: item.NIS,
          nama: item.nama,
          kelas: item.kelas,
          tingkat: item.tingkat,
          konsentrasi: item.konsentrasiKeahlian,
          updated_at: new Date().toISOString()
        };
      });

      for (let i = 0; i < upsertRows.length; i += 500) {
        const batch = upsertRows.slice(i, i + 500);
        const { error } = await supabase.from('siswa').upsert(batch, { onConflict: 'nis' });
        if (error) throw error;
      }

      invalidateSiswaCache();
      if (addedCount > 0) {
        markRecentNewNis(newStudentsPreview.map((s) => String(s.NIS)));
        broadcastRealtime(
          {
            type: 'student:new',
            table: 'siswa',
            count: addedCount,
            nama: newStudentsPreview[0]?.nama,
            kelas: newStudentsPreview[0]?.kelas,
            action: 'bulk'
          },
          'staff'
        );
      }
      broadcastRealtime({ type: 'db:siswa', table: 'siswa' }, 'staff');
      res.json({ success: true, addedCount, updatedCount });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/admin/siswa/:nis', requireAdmin, async (req, res) => {
    try {
      const nis = req.params.nis;
      const body = req.body;
      const { data, error } = await supabase
        .from('siswa')
        .update({
          nama: body.nama,
          kelas: body.kelas,
          tingkat: body.tingkat,
          konsentrasi: body.konsentrasiKeahlian,
          updated_at: new Date().toISOString()
        })
        .eq('nis', nis)
        .select()
        .maybeSingle();

      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Siswa tidak ditemukan' });
      invalidateSiswaCache();
      broadcastRealtime({ type: 'db:siswa', table: 'siswa', nis }, 'staff');
      res.json({ success: true, data: mapSiswaRow(data) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/admin/siswa/:nis', requireAdmin, async (req, res) => {
    try {
      const nis = String(req.params.nis || '').trim();
      await runWithRetry(async () => {
        await supabase.from('sesi_ujian').delete().eq('nis', nis);
        await supabase.from('hasil').delete().eq('nis', nis);
        const { error } = await supabase.from('siswa').delete().eq('nis', nis);
        if (error) throw error;
      });
      for (const k of Array.from(activeExamAnswers.keys())) {
        if (k.startsWith(`${nis}::`)) activeExamAnswers.delete(k);
      }
      for (const k of Array.from(recentCompletedResults.keys())) {
        if (k.startsWith(`${nis}::`)) recentCompletedResults.delete(k);
      }
      invalidateSiswaCache();
      invalidateSesiCache();
      invalidateHasilCache();
      broadcastRealtime({ type: 'db:siswa', table: 'siswa', nis }, 'staff');
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/siswa/bulk-delete', requireAdmin, async (req, res) => {
    try {
      const rawList = req.body?.nisList;
      if (!Array.isArray(rawList) || rawList.length === 0) {
        return res.status(400).json({ success: false, error: 'Pilih minimal satu siswa untuk dihapus.' });
      }

      const uniqueNis = Array.from(new Set(rawList.map((n: any) => String(n || '').trim()).filter(Boolean)));
      if (uniqueNis.length === 0) {
        return res.status(400).json({ success: false, error: 'Daftar NIS tidak valid.' });
      }

      for (let i = 0; i < uniqueNis.length; i += 200) {
        const chunk = uniqueNis.slice(i, i + 200);
        await runWithRetry(async () => {
          const delSesi = await supabase.from('sesi_ujian').delete().in('nis', chunk);
          if (delSesi.error) throw delSesi.error;
          const delHasil = await supabase.from('hasil').delete().in('nis', chunk);
          if (delHasil.error) throw delHasil.error;
          const delSiswa = await supabase.from('siswa').delete().in('nis', chunk);
          if (delSiswa.error) throw delSiswa.error;
        });
      }

      const deletedSet = new Set(uniqueNis);
      for (const k of Array.from(activeExamAnswers.keys())) {
        const nis = k.split('::')[0];
        if (deletedSet.has(nis)) activeExamAnswers.delete(k);
      }
      for (const k of Array.from(recentCompletedResults.keys())) {
        const nis = k.split('::')[0];
        if (deletedSet.has(nis)) recentCompletedResults.delete(k);
      }
      const revokeAt = Date.now();
      for (const delNis of uniqueNis) {
        revokedStudentBefore.set(delNis, revokeAt);
      }
      for (const [tok, sess] of Array.from(authSessions.entries())) {
        if (sess.role === 'siswa' && deletedSet.has(String(sess.user?.NIS || ''))) {
          authSessions.delete(tok);
        }
      }

      invalidateSiswaCache();
      invalidateSesiCache();
      invalidateHasilCache();
      broadcastRealtime({ type: 'db:siswa', table: 'siswa' }, 'staff');
      broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian' }, 'staff');
      broadcastRealtime({ type: 'db:hasil', table: 'hasil' }, 'staff');

      res.json({ success: true, deletedCount: uniqueNis.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/admin/siswa/delete-all', requireAdmin, async (req, res) => {
    try {
      await runWithRetry(async () => {
        const delSesi = await supabase.from('sesi_ujian').delete().not('nis', 'is', null);
        if (delSesi.error) throw delSesi.error;
        const delHasil = await supabase.from('hasil').delete().not('nis', 'is', null);
        if (delHasil.error) throw delHasil.error;
        const delSiswa = await supabase.from('siswa').delete().not('nis', 'is', null);
        if (delSiswa.error) throw delSiswa.error;
      });

      activeExamAnswers.clear();
      draftLastPersistedAt.clear();
      recentCompletedResults.clear();
      globalStudentResetAt = Date.now();
      for (const [tok, sess] of Array.from(authSessions.entries())) {
        if (sess.role === 'siswa') {
          authSessions.delete(tok);
        }
      }

      invalidateSiswaCache();
      invalidateSesiCache();
      invalidateHasilCache();
      broadcastRealtime({ type: 'db:siswa', table: 'siswa' }, 'staff');
      broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian' }, 'staff');
      broadcastRealtime({ type: 'db:hasil', table: 'hasil' }, 'staff');

      res.json({ success: true, message: 'Seluruh data siswa berhasil dihapus dari database.' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // --- ADMIN MATA PELAJARAN CRUD ---
  app.get('/api/admin/mapel', requireStaffRead, async (req, res) => {
    try {
      await syncAutoSchedules();
      const list = await fetchAllMapel();
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/mapel', requireAdmin, async (req, res) => {
    try {
      const data: MataPelajaran = req.body;
      const slug = (data.nama || 'MAPEL')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '')
        .slice(0, 6);
      const idMapel = `${slug}-${data.tingkat}-${Date.now().toString().slice(-4)}`;

      let statusAktif = data.aktif ? 'Aktif' : 'Tidak Aktif';
      if (data.autoJadwal === 'Otomatis') {
        const startMs = parseWIBTimestamp(data.jadwal);
        const endMs = parseWIBTimestamp(data.jadwalSelesai);
        const nowMs = Date.now();
        if (startMs !== null) {
          const isOpen = endMs !== null ? nowMs >= startMs && nowMs <= endMs : nowMs >= startMs;
          statusAktif = isOpen ? 'Aktif' : 'Tidak Aktif';
        }
      }

      const { data: inserted, error } = await supabase
        .from('mapel')
        .insert({
          id_mapel: idMapel,
          nama_mapel: data.nama,
          tingkat: data.tingkat,
          jadwal: data.jadwal || '',
          jadwal_selesai: data.jadwalSelesai || '',
          durasi: Number(data.durasi) || 60,
          acak_soal: data.acakSoal ? 'Acak' : 'Tidak',
          status_aktif: statusAktif,
          auto_jadwal: data.autoJadwal === 'Otomatis' ? 'Otomatis' : 'Manual'
        })
        .select()
        .single();

      if (error) throw error;
      invalidateMapelCache();
      broadcastRealtime({ type: 'db:mapel', table: 'mapel', mapelId: idMapel }, 'all');
      res.json({ success: true, data: mapMapelRow(inserted) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/admin/mapel/:id', requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const body: Partial<MataPelajaran> = req.body;

      let statusAktif = body.aktif ? 'Aktif' : 'Tidak Aktif';
      if (body.autoJadwal === 'Otomatis') {
        const startMs = parseWIBTimestamp(body.jadwal);
        const endMs = parseWIBTimestamp(body.jadwalSelesai);
        const nowMs = Date.now();
        if (startMs !== null) {
          const isOpen = endMs !== null ? nowMs >= startMs && nowMs <= endMs : nowMs >= startMs;
          statusAktif = isOpen ? 'Aktif' : 'Tidak Aktif';
        }
      }

      const { data, error } = await supabase
        .from('mapel')
        .update({
          nama_mapel: body.nama,
          tingkat: body.tingkat,
          jadwal: body.jadwal || '',
          jadwal_selesai: body.jadwalSelesai || '',
          durasi: Number(body.durasi) || 60,
          acak_soal: body.acakSoal ? 'Acak' : 'Tidak',
          status_aktif: statusAktif,
          auto_jadwal: body.autoJadwal === 'Otomatis' ? 'Otomatis' : 'Manual',
          updated_at: new Date().toISOString()
        })
        .eq('id_mapel', id)
        .select()
        .maybeSingle();

      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan' });

      invalidateMapelCache();
      if (statusAktif !== 'Aktif') {
        mapelClosedAt.set(String(id), Date.now());
        broadcastRealtime({ type: 'exam:closed', table: 'mapel', mapelId: id, aktif: false }, 'all');
      } else {
        mapelClosedAt.delete(String(id));
      }
      broadcastRealtime({ type: 'db:mapel', table: 'mapel', mapelId: id, aktif: statusAktif === 'Aktif' }, 'all');
      res.json({ success: true, data: mapMapelRow(data) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/admin/mapel/:id', requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      await supabase.from('soal').delete().eq('id_mapel', id);
      await supabase.from('sesi_ujian').delete().eq('id_mapel', id);
      await supabase.from('hasil').delete().eq('id_mapel', id);
      const { error } = await supabase.from('mapel').delete().eq('id_mapel', id);
      if (error) throw error;
      invalidateMapelCache();
      invalidateSoalCache(id);
      broadcastRealtime({ type: 'exam:closed', table: 'mapel', mapelId: id }, 'all');
      broadcastRealtime({ type: 'db:mapel', table: 'mapel', mapelId: id }, 'all');
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- ADMIN MASTER TINGKAT CRUD ---
  const buildAdminTingkatPayload = async () => {
    const [list, allSiswa, allMapel, allSoal] = await Promise.all([
      getCachedMasterTingkat(),
      fetchAllSiswa(),
      fetchAllMapel(),
      fetchAllSoal()
    ]);

    const siswaCounts: Record<string, number> = {};
    const mapelCounts: Record<string, number> = {};
    const soalCounts: Record<string, number> = {};

    for (const s of allSiswa) {
      const k = String(s.tingkat || '');
      if (k) siswaCounts[k] = (siswaCounts[k] || 0) + 1;
    }
    for (const m of allMapel) {
      const k = String(m.tingkat || '');
      if (k) mapelCounts[k] = (mapelCounts[k] || 0) + 1;
    }
    for (const q of allSoal) {
      const k = String(q.tingkat || '');
      if (k) soalCounts[k] = (soalCounts[k] || 0) + 1;
    }

    const knownLower = new Set(list.map((t) => t.id_tingkat.toLowerCase()));
    const enriched = list.map((t) => ({
      ...t,
      jumlahSiswa: siswaCounts[t.id_tingkat] || 0,
      jumlahMapel: mapelCounts[t.id_tingkat] || 0,
      jumlahSoal: soalCounts[t.id_tingkat] || 0
    }));

    const extraSet = new Set<string>();
    [...Object.keys(siswaCounts), ...Object.keys(mapelCounts), ...Object.keys(soalCounts)].forEach((k) => {
      const trimmed = k.trim();
      if (trimmed && !knownLower.has(trimmed.toLowerCase())) {
        extraSet.add(trimmed);
      }
    });
    const detectedExtraTingkat = Array.from(extraSet).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));

    return { success: true, data: enriched, detectedExtraTingkat };
  };

  app.get('/api/admin/tingkat', requireStaffRead, async (_req, res) => {
    try {
      res.json(await buildAdminTingkatPayload());
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/admin/tingkat/preset', requireAdmin, async (req, res) => {
    try {
      const preset = String(req.body?.preset || 'sma_smk').trim();
      await saveMasterTingkat(getTingkatPreset(preset));
      res.json({
        ...(await buildAdminTingkatPayload()),
        message: 'Preset tingkat berhasil diterapkan.'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/admin/tingkat', requireAdmin, async (req, res) => {
    try {
      const idTingkat = String(req.body?.id_tingkat || '').trim().slice(0, 16);
      let namaTingkat = String(req.body?.nama_tingkat || '').trim();
      if (!idTingkat || /[/?\\]/.test(idTingkat)) {
        return res.status(400).json({ success: false, error: 'Kode/ID Tingkat wajib diisi (maks 16 karakter tanpa / atau ?).' });
      }
      if (!namaTingkat) namaTingkat = `Tingkat ${idTingkat}`;
      const list = await getCachedMasterTingkat();
      if (list.some((item) => item.id_tingkat.toLowerCase() === idTingkat.toLowerCase())) {
        return res.status(400).json({ success: false, error: `Kode Tingkat "${idTingkat}" sudah terdaftar.` });
      }
      const maxUrutan = list.reduce((acc, item) => Math.max(acc, item.urutan), 0);
      const urutanNum = Number(req.body?.urutan);
      const urutan = Number.isFinite(urutanNum) && urutanNum >= 1 ? Math.round(urutanNum) : maxUrutan + 1;
      const status = String(req.body?.status || 'Aktif').trim().toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif';
      await saveMasterTingkat([...list, { id_tingkat: idTingkat, nama_tingkat: namaTingkat, urutan, status }]);
      res.json({
        ...(await buildAdminTingkatPayload()),
        message: `Tingkat "${namaTingkat}" berhasil ditambahkan.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/admin/tingkat/:id', requireAdmin, async (req, res) => {
    try {
      const oldId = decodeURIComponent(req.params.id || '');
      const list = await getCachedMasterTingkat();
      const idx = list.findIndex((item) => item.id_tingkat === oldId);
      if (idx < 0) {
        return res.status(404).json({ success: false, error: 'Data tingkat tidak ditemukan.' });
      }
      const newId = req.body?.id_tingkat !== undefined ? String(req.body.id_tingkat).trim().slice(0, 16) : oldId;
      if (!newId || /[/?\\]/.test(newId)) {
        return res.status(400).json({ success: false, error: 'Kode/ID Tingkat tidak valid.' });
      }
      if (newId.toLowerCase() !== oldId.toLowerCase()) {
        if (list.some((item, i) => i !== idx && item.id_tingkat.toLowerCase() === newId.toLowerCase())) {
          return res.status(400).json({ success: false, error: `Kode Tingkat "${newId}" sudah digunakan.` });
        }
      }
      const namaTingkat = String(req.body?.nama_tingkat ?? list[idx].nama_tingkat).trim() || `Tingkat ${newId}`;
      const urutanNum = Number(req.body?.urutan);
      const urutan = req.body?.urutan !== undefined && Number.isFinite(urutanNum) && urutanNum >= 1 ? Math.round(urutanNum) : list[idx].urutan;
      const status = req.body?.status !== undefined
        ? (String(req.body.status).trim().toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif')
        : list[idx].status;

      const updated = [...list];
      updated[idx] = { id_tingkat: newId, nama_tingkat: namaTingkat, urutan, status };

      const cascade = req.body?.cascadeRename !== false;
      if (newId !== oldId && cascade) {
        await Promise.all([
          supabase.from('siswa').update({ tingkat: newId }).eq('tingkat', oldId),
          supabase.from('mapel').update({ tingkat: newId }).eq('tingkat', oldId),
          supabase.from('soal').update({ tingkat: newId }).eq('tingkat', oldId),
          supabase.from('hasil').update({ tingkat: newId }).eq('tingkat', oldId)
        ]);
        invalidateSiswaCache();
        invalidateMapelCache();
        invalidateSoalCache();
      }

      await saveMasterTingkat(updated);
      res.json({
        ...(await buildAdminTingkatPayload()),
        message: `Tingkat "${namaTingkat}" berhasil diperbarui.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/admin/tingkat/:id', requireAdmin, async (req, res) => {
    try {
      const targetId = decodeURIComponent(req.params.id || '');
      const list = await getCachedMasterTingkat();
      if (list.length <= 1) {
        return res.status(400).json({ success: false, error: 'Minimal harus ada 1 Master Tingkat yang tersisa.' });
      }
      const nextList = list.filter((item) => item.id_tingkat !== targetId);
      if (nextList.length === list.length) {
        return res.status(404).json({ success: false, error: 'Data tingkat tidak ditemukan.' });
      }
      await saveMasterTingkat(nextList);
      res.json({
        ...(await buildAdminTingkatPayload()),
        message: `Tingkat "${targetId}" berhasil dihapus dari daftar Master Tingkat.`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // --- ADMIN SOAL CRUD + BULK EXCEL IMPORT ---
  app.get('/api/admin/soal', requireStaffRead, async (req, res) => {
    try {
      const mapelId = req.query.mapelId ? String(req.query.mapelId) : undefined;
      const list = await fetchAllSoal(mapelId);
      const sess: AuthSession | undefined = (req as any).session;
      if (sess?.role === 'guru') {
        return res.json(
          list.map((q) => ({
            ...q,
            kunciJawaban: undefined
          }))
        );
      }
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/soal', requireAdmin, async (req, res) => {
    try {
      const body: Partial<Soal> = req.body;
      if (!body.mapelId) return res.status(400).json({ error: 'Mata pelajaran wajib dipilih' });

      const { data: maxRow } = await supabase
        .from('soal')
        .select('no_urut')
        .eq('id_mapel', body.mapelId)
        .order('no_urut', { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextNoUrut = (Number(maxRow?.no_urut) || 0) + 1;
      const dbPayload = appSoalToDbPayload(body, nextNoUrut);

      const { data: inserted, error } = await supabase
        .from('soal')
        .insert(dbPayload)
        .select()
        .single();

      if (error) throw error;
      invalidateSoalCache(String(body.mapelId));
      broadcastRealtime({ type: 'db:soal', table: 'soal', mapelId: String(body.mapelId) }, 'staff');
      res.json({ success: true, data: mapSoalRow(inserted) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/soal/bulk', requireAdmin, async (req, res) => {
    try {
      const items: Partial<Soal>[] = req.body?.items || req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Daftar soal untuk diimpor kosong.' });
      }

      const mapels = await fetchAllMapel();
      const mapelMap = new Map(mapels.map((m) => [m.id, m]));

      // Track highest existing no_urut per mapel so missing noUrut values increment smoothly
      const maxNoByMapel = new Map<string, number>();
      const affectedMapels = new Set<string>();

      for (const item of items) {
        if (item.mapelId) affectedMapels.add(String(item.mapelId));
      }

      for (const mid of affectedMapels) {
        const { data: maxRow } = await supabase
          .from('soal')
          .select('no_urut')
          .eq('id_mapel', mid)
          .order('no_urut', { ascending: false })
          .limit(1)
          .maybeSingle();
        maxNoByMapel.set(mid, Number(maxRow?.no_urut) || 0);
      }

      const dbRows: any[] = [];
      for (const item of items) {
        const mid = String(item.mapelId || '').trim();
        if (!mid || !mapelMap.has(mid) || !String(item.pertanyaan || '').trim()) {
          continue;
        }
        const mapelObj = mapelMap.get(mid)!;
        const curMax = maxNoByMapel.get(mid) || 0;
        const explicitNo = Number(item.noUrut);
        const assignedNo = explicitNo > 0 ? explicitNo : curMax + 1;
        maxNoByMapel.set(mid, Math.max(curMax, assignedNo));

        dbRows.push(
          appSoalToDbPayload(
            {
              ...item,
              mapelId: mid,
              tingkat: item.tingkat || mapelObj.tingkat
            },
            assignedNo
          )
        );
      }

      if (dbRows.length === 0) {
        return res.status(400).json({ error: 'Tidak ada baris soal valid yang cocok dengan Mata Pelajaran terdaftar.' });
      }

      const insertedRows: any[] = [];
      for (let i = 0; i < dbRows.length; i += 200) {
        const batch = dbRows.slice(i, i + 200);
        const { data, error } = await supabase.from('soal').insert(batch).select();
        if (error) throw error;
        if (data) insertedRows.push(...data);
      }

      affectedMapels.forEach((mid) => invalidateSoalCache(mid));
      broadcastRealtime({ type: 'db:soal', table: 'soal' }, 'staff');
      res.json({
        success: true,
        insertedCount: insertedRows.length,
        data: insertedRows.map(mapSoalRow)
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/admin/soal/:id', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const body: Partial<Soal> = req.body;
      const dbPayload = appSoalToDbPayload(body, Number(body.noUrut) || 1);

      const { data, error } = await supabase
        .from('soal')
        .update({
          ...dbPayload,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)
        .select()
        .maybeSingle();

      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Soal tidak ditemukan' });
      invalidateSoalCache(String(data.id_mapel));
      broadcastRealtime({ type: 'db:soal', table: 'soal', mapelId: String(data.id_mapel) }, 'staff');
      res.json({ success: true, data: mapSoalRow(data) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/admin/soal/:id', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const { error } = await supabase.from('soal').delete().eq('id', id);
      if (error) throw error;
      invalidateSoalCache();
      broadcastRealtime({ type: 'db:soal', table: 'soal' }, 'staff');
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/soal/bulk-delete', requireAdmin, async (req, res) => {
    try {
      const rawIds = req.body?.ids;
      if (!Array.isArray(rawIds) || rawIds.length === 0) {
        return res.status(400).json({ success: false, error: 'Pilih minimal satu butir soal untuk dihapus.' });
      }
      const uniqueIds = Array.from(
        new Set(rawIds.map((id: any) => Number(id)).filter((n: number) => Number.isInteger(n) && n > 0))
      );
      if (uniqueIds.length === 0) {
        return res.status(400).json({ success: false, error: 'Daftar ID soal tidak valid.' });
      }

      for (let i = 0; i < uniqueIds.length; i += 200) {
        const chunk = uniqueIds.slice(i, i + 200);
        await runWithRetry(async () => {
          const { error } = await supabase.from('soal').delete().in('id', chunk);
          if (error) throw error;
        });
      }

      invalidateSoalCache();
      broadcastRealtime({ type: 'db:soal', table: 'soal' }, 'staff');
      res.json({ success: true, deletedCount: uniqueIds.length });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // --- ADMIN AI PEMBUAT SOAL (SERVER-SIDE @google/genai) ---
  app.get(['/api/admin/ai/status', '/api/admin/ai/status/'], requireStaffRead, (_req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.API_KEY?.trim();
    res.json({
      success: true,
      configured: Boolean(apiKey),
      primaryModel: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.5-flash-lite'
    });
  });

  app.post(['/api/admin/ai/generate-soal', '/api/admin/ai/generate-soal/'], requireAdmin, async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.API_KEY?.trim();
      if (!apiKey) {
        return res.status(500).json({
          success: false,
          error: 'API Key Gemini belum aktif di server. Periksa panel Settings > Secrets untuk memastikan GEMINI_API_KEY sudah tersedia.'
        });
      }

      const mapelMode = String(req.body?.mapelMode || 'menu').trim() === 'custom' ? 'custom' : 'menu';
      const mapelId = String(req.body?.mapelId || '').trim();
      const customMapelNama = String(req.body?.customMapelNama || '').trim();
      const customTingkat = String(req.body?.customTingkat || '').trim();
      const isCustomMapel = mapelMode === 'custom' || (!mapelId && Boolean(customMapelNama));

      const tipe = String(req.body?.tipe || 'pg').trim() as TipeSoal;
      const tingkatKesulitanRaw = String(req.body?.tingkatKesulitan || 'sedang').trim().toLowerCase();
      const tingkatKesulitan: 'mudah' | 'sedang' | 'sulit' =
        tingkatKesulitanRaw === 'mudah' || tingkatKesulitanRaw === 'sulit' ? tingkatKesulitanRaw : 'sedang';
      const jumlah = Math.max(1, Math.min(15, Math.round(Number(req.body?.jumlah) || 5)));
      const topik = String(req.body?.topik || '').trim();
      const taksonomiBloom = String(req.body?.taksonomiBloom || '').trim();
      const konteksStimulus = String(req.body?.konteksStimulus || '').trim();
      const bahasa = String(req.body?.bahasa || 'Indonesia').trim() === 'Inggris' ? 'Inggris' : 'Indonesia';
      const defaultBobotByDiff = tingkatKesulitan === 'mudah' ? 2 : tingkatKesulitan === 'sulit' ? 4 : 3;
      const customBobot = Number(req.body?.bobot);
      const bobot = Number.isFinite(customBobot) && customBobot > 0 ? Math.min(100, Math.round(customBobot)) : defaultBobotByDiff;

      if (!isCustomMapel && !mapelId) {
        return res.status(400).json({ success: false, error: 'Mata pelajaran wajib dipilih.' });
      }
      if (isCustomMapel && !customMapelNama) {
        return res.status(400).json({ success: false, error: 'Nama mata pelajaran custom wajib diisi.' });
      }
      if (isCustomMapel && !customTingkat) {
        return res.status(400).json({ success: false, error: 'Kelas / tingkat custom wajib diisi.' });
      }
      if (!['pg', 'pg_kompleks', 'pg_kategori', 'menjodohkan', 'essay'].includes(tipe)) {
        return res.status(400).json({ success: false, error: 'Tipe soal tidak valid.' });
      }
      if (!topik) {
        return res.status(400).json({ success: false, error: 'Topik / Materi / Capaian Pembelajaran wajib diisi.' });
      }

      let mapelObj: { id: string; nama: string; tingkat: string };
      let startNoUrut = 1;

      if (isCustomMapel) {
        mapelObj = {
          id: '',
          nama: customMapelNama,
          tingkat: customTingkat
        };
      } else {
        const mapels = await fetchAllMapel();
        const found = mapels.find((m) => m.id === mapelId);
        if (!found) {
          return res.status(404).json({ success: false, error: 'Mata pelajaran tidak ditemukan di database.' });
        }
        mapelObj = { id: found.id, nama: found.nama, tingkat: found.tingkat };

        const { data: maxRow } = await supabase
          .from('soal')
          .select('no_urut')
          .eq('id_mapel', mapelId)
          .order('no_urut', { ascending: false })
          .limit(1)
          .maybeSingle();
        startNoUrut = (Number(maxRow?.no_urut) || 0) + 1;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build'
          }
        }
      });

      const difficultyGuide =
        tingkatKesulitan === 'mudah'
          ? 'Tingkat Kesulitan MUDAH (C1-C2: mengingat, memahami konsep dasar, definisi langsung, perhitungan sederhana, pengecoh jelas).'
          : tingkatKesulitan === 'sulit'
            ? 'Tingkat Kesulitan SULIT / HOTS (C4-C6: menganalisis, mengevaluasi, studi kasus kontekstual, penalaran multi-langkah, pengecoh sangat logis dan mengecoh miskonsepsi).'
            : 'Tingkat Kesulitan SEDANG (C3: menerapkan konsep/rumus pada konteks nyata atau pemecahan masalah tingkat menengah).';

      const bloomLine = taksonomiBloom
        ? `Target Ranah Kognitif Bloom: ${taksonomiBloom}.`
        : '';

      const stimulusLine = konteksStimulus
        ? `Konteks / Stimulus / Instruksi Tambahan Guru: ${konteksStimulus}`
        : '';

      const languageLine =
        bahasa === 'Inggris'
          ? 'Gunakan Bahasa Inggris akademis yang baku, jelas, dan alami untuk seluruh soal, opsi jawaban, dan pembahasan (kecuali istilah khusus).'
          : 'Gunakan Bahasa Indonesia yang baik, baku sesuai PUEBI/EYD, jelas, tidak ambigu, serta bebas dari typo.';

      let typePromptDesc = '';
      let itemSchema: any = {};

      if (tipe === 'pg') {
        typePromptDesc =
          'Tipe Soal: PILIHAN GANDA TUNGGAL (5 opsi A, B, C, D, E dengan tepat 1 kunci jawaban benar). Pastikan panjang dan gaya opsi seragam serta pengecoh masuk akal.';
        itemSchema = {
          type: Type.OBJECT,
          properties: {
            pertanyaan: { type: Type.STRING, description: 'Teks butir pertanyaan lengkap tanpa nomor soal.' },
            opsiA: { type: Type.STRING },
            opsiB: { type: Type.STRING },
            opsiC: { type: Type.STRING },
            opsiD: { type: Type.STRING },
            opsiE: { type: Type.STRING },
            kunciHuruf: { type: Type.STRING, description: 'Satu huruf kunci jawaban benar: A, B, C, D, atau E.' },
            taksonomi: { type: Type.STRING, description: 'Level kognitif singkat misal C2, C3, C4.' },
            pembahasan: { type: Type.STRING, description: 'Penjelasan ringkas dan edukatif mengapa kunci tersebut benar.' }
          },
          required: ['pertanyaan', 'opsiA', 'opsiB', 'opsiC', 'opsiD', 'opsiE', 'kunciHuruf', 'pembahasan']
        };
      } else if (tipe === 'pg_kompleks') {
        typePromptDesc =
          'Tipe Soal: PILIHAN GANDA KOMPLEKS (5 opsi A, B, C, D, E dengan minimal 2 dan maksimal 4 jawaban benar). Sertakan instruksi singkat di akhir pertanyaan seperti "(Pilih lebih dari satu jawaban benar)".';
        itemSchema = {
          type: Type.OBJECT,
          properties: {
            pertanyaan: { type: Type.STRING, description: 'Teks pertanyaan PG Kompleks tanpa nomor soal.' },
            opsiA: { type: Type.STRING },
            opsiB: { type: Type.STRING },
            opsiC: { type: Type.STRING },
            opsiD: { type: Type.STRING },
            opsiE: { type: Type.STRING },
            kunciHurufList: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Daftar huruf jawaban benar (minimal 2 huruf, contoh ["A", "C", "E"]).'
            },
            taksonomi: { type: Type.STRING },
            pembahasan: { type: Type.STRING }
          },
          required: ['pertanyaan', 'opsiA', 'opsiB', 'opsiC', 'opsiD', 'opsiE', 'kunciHurufList', 'pembahasan']
        };
      } else if (tipe === 'pg_kategori') {
        typePromptDesc =
          'Tipe Soal: PG KATEGORI BENAR / SALAH (setiap soal memiliki kalimat pengantar di pertanyaan dan 3 sampai 4 pernyataan terpisah yang masing-masing bernilai "Benar" atau "Salah").';
        itemSchema = {
          type: Type.OBJECT,
          properties: {
            pertanyaan: { type: Type.STRING, description: 'Kalimat pengantar atau wacana singkat sebelum tabel Benar/Salah.' },
            pernyataanList: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  pernyataan: { type: Type.STRING },
                  kunci: { type: Type.STRING, description: 'Harus persis "Benar" atau "Salah".' }
                },
                required: ['pernyataan', 'kunci']
              },
              description: 'Berisi 3 hingga 4 butir pernyataan Benar/Salah.'
            },
            taksonomi: { type: Type.STRING },
            pembahasan: { type: Type.STRING }
          },
          required: ['pertanyaan', 'pernyataanList', 'pembahasan']
        };
      } else if (tipe === 'menjodohkan') {
        typePromptDesc =
          'Tipe Soal: MENJODOHKAN (Matching). Setiap soal memiliki kalimat pengantar, 3 sampai 4 pasangan tepat (kiri dan kanan), serta 1 atau 2 opsi pengecoh tambahan untuk kolom kanan agar menantang.';
        itemSchema = {
          type: Type.OBJECT,
          properties: {
            pertanyaan: { type: Type.STRING, description: 'Kalimat instruksi soal menjodohkan.' },
            pasangan: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  kiri: { type: Type.STRING, description: 'Pernyataan atau premis di kolom kiri.' },
                  kanan: { type: Type.STRING, description: 'Pasangan jawaban yang tepat di kolom kanan.' }
                },
                required: ['kiri', 'kanan']
              },
              description: 'Berisi 3 hingga 4 pasangan kiri dan kanan.'
            },
            pengecohKanan: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '1 hingga 2 pilihan jawaban pengecoh di kolom kanan yang tidak berpasangan dengan kolom kiri.'
            },
            taksonomi: { type: Type.STRING },
            pembahasan: { type: Type.STRING }
          },
          required: ['pertanyaan', 'pasangan', 'pengecohKanan', 'pembahasan']
        };
      } else {
        typePromptDesc =
          'Tipe Soal: URAIAN / ESAI. Sertakan pertanyaan terbuka yang terukur, daftar kata kunci penilaian untuk sistem koreksi otomatis, rubrik penskoran singkat, serta jawaban ideal di pembahasan.';
        itemSchema = {
          type: Type.OBJECT,
          properties: {
            pertanyaan: { type: Type.STRING, description: 'Pertanyaan uraian/esai yang jelas dan terukur.' },
            kataKunciPenilaian: {
              type: Type.STRING,
              description: 'Kata kunci atau frasa penting dipisah spasi/koma untuk pencocokan jawaban esai.'
            },
            rubrikSingkat: { type: Type.STRING, description: 'Panduan penilaian singkat untuk guru.' },
            taksonomi: { type: Type.STRING },
            pembahasan: { type: Type.STRING, description: 'Kunci jawaban uraian lengkap yang diharapkan dari siswa.' }
          },
          required: ['pertanyaan', 'kataKunciPenilaian', 'rubrikSingkat', 'pembahasan']
        };
      }

      const systemInstruction = [
        'Anda adalah Guru Senior & Spesialis Penyusun Instrumen Evaluasi Pembelajaran (CBT/AKM) yang profesional di Indonesia.',
        isCustomMapel
          ? 'Tugas Anda menyusun butir soal berkualitas tinggi sesuai kurikulum nasional di Indonesia dan jenjang kelas yang diminta, bebas bias, tidak menyinggung SARA, akurat secara keilmuan, dan langsung siap pakai.'
          : 'Tugas Anda menyusun butir soal berkualitas tinggi sesuai kurikulum nasional (SMA/SMK/MA), bebas bias, tidak menyinggung SARA, akurat secara keilmuan, dan langsung siap pakai.',
        languageLine,
        'JANGAN menulis nomor soal pada teks pertanyaan (misal jangan menulis "1. " di awal pertanyaan).'
      ].join('\n');

      const promptText = [
        `Buatlah tepat ${jumlah} butir soal ujian yang bervariasi dan tidak berulang.`,
        `Mata Pelajaran: ${mapelObj.nama}`,
        isCustomMapel
          ? `Jenjang / Kelas Target: ${mapelObj.tingkat}`
          : `Jenjang / Tingkat: Kelas ${mapelObj.tingkat} (SMA/SMK sederajat)`,
        `Topik / Materi Pokok: ${topik}`,
        difficultyGuide,
        bloomLine,
        stimulusLine,
        typePromptDesc
      ]
        .filter(Boolean)
        .join('\n');

      const modelCandidates: Array<{
        model: string;
        thinkingLevel: ThinkingLevel;
        timeoutMs: number;
        attempts: number;
      }> = [
        {
          model: 'gemini-4-hydrogen',
          thinkingLevel: tingkatKesulitan === 'sulit' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
          timeoutMs: 22000,
          attempts: 2
        },
        {
          model: 'gemini-3.5-flash-lite',
          thinkingLevel: ThinkingLevel.MINIMAL,
          timeoutMs: 35000,
          attempts: 2
        }
      ];

      let responseText = '';
      let usedModel = modelCandidates[0].model;
      let lastErr: any = null;

      for (const candidate of modelCandidates) {
        for (let attempt = 0; attempt < candidate.attempts; attempt++) {
          let timerId: ReturnType<typeof setTimeout> | null = null;
          try {
            const genPromise = ai.models.generateContent({
              model: candidate.model,
              contents: promptText,
              config: {
                systemInstruction,
                thinkingConfig: {
                  thinkingLevel: candidate.thinkingLevel
                },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    questions: {
                      type: Type.ARRAY,
                      items: itemSchema
                    }
                  },
                  required: ['questions']
                }
              }
            });

            const timeoutPromise = new Promise<never>((_, reject) => {
              timerId = setTimeout(() => {
                const tErr: any = new Error(`UNAVAILABLE: Model ${candidate.model} melebihi batas tunggu ${Math.round(candidate.timeoutMs / 1000)} detik.`);
                tErr.status = 503;
                reject(tErr);
              }, candidate.timeoutMs);
            });

            const aiResp = await Promise.race([genPromise, timeoutPromise]);
            if (timerId) clearTimeout(timerId);

            responseText = aiResp.text || '';
            if (responseText.trim()) {
              usedModel = candidate.model;
              break;
            }
          } catch (err: any) {
            if (timerId) clearTimeout(timerId);
            lastErr = err;
            const msg = String(err?.message || '').toUpperCase();
            const status = Number(err?.status || err?.statusCode || 0);
            const isKeyError =
              status === 401 ||
              status === 403 ||
              msg.includes('PERMISSION_DENIED') ||
              msg.includes('API_KEY_INVALID') ||
              msg.includes('API KEY');
            if (isKeyError) {
              throw err;
            }
            const isFailoverWorthy =
              status === 429 ||
              status === 503 ||
              status === 404 ||
              msg.includes('503') ||
              msg.includes('429') ||
              msg.includes('UNAVAILABLE') ||
              msg.includes('RESOURCE_EXHAUSTED') ||
              msg.includes('NOT_FOUND') ||
              msg.includes('DEADLINE') ||
              msg.includes('HIGH DEMAND');

            if (!isFailoverWorthy) {
              throw err;
            }
            if (attempt < candidate.attempts - 1) {
              await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt)));
            }
          }
        }
        if (responseText.trim()) break;
      }

      if (!responseText.trim()) {
        throw lastErr || new Error('Model AI tidak mengembalikan konten soal.');
      }

      let parsedJson: any = {};
      try {
        const cleaned = responseText
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        parsedJson = JSON.parse(cleaned);
      } catch {
        throw new Error('Format JSON respons AI tidak valid. Silakan coba buat ulang soal.');
      }

      const rawList = Array.isArray(parsedJson?.questions)
        ? parsedJson.questions
        : Array.isArray(parsedJson)
          ? parsedJson
          : [];
      if (rawList.length === 0) {
        throw new Error('AI menghasilkan 0 butir soal. Perjelas topik atau coba ulang.');
      }

      const generatedDrafts = rawList.map((raw, idx) => {
        const tempId = `ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
        const noUrut = startNoUrut + idx;
        const pertanyaan = String(raw.pertanyaan || '').trim();
        const pembahasan = String(raw.pembahasan || '').trim();
        const taksonomi = String(raw.taksonomi || '').trim();

        if (tipe === 'pg') {
          const opsiPG = [
            String(raw.opsiA || '').trim(),
            String(raw.opsiB || '').trim(),
            String(raw.opsiC || '').trim(),
            String(raw.opsiD || '').trim(),
            String(raw.opsiE || '').trim()
          ];
          const letters = ['A', 'B', 'C', 'D', 'E'];
          const kLetter = String(raw.kunciHuruf || 'A').trim().toUpperCase();
          const kIdx = Math.max(0, letters.indexOf(kLetter));
          return {
            tempId,
            noUrut,
            mapelId: mapelObj.id,
            tingkat: mapelObj.tingkat,
            tipe,
            pertanyaan,
            opsiPG,
            kunciJawaban: opsiPG[kIdx] || opsiPG[0],
            bobot,
            tingkatKesulitan,
            pembahasan,
            taksonomi
          };
        }

        if (tipe === 'pg_kompleks') {
          const opsiPGKompleks = [
            String(raw.opsiA || '').trim(),
            String(raw.opsiB || '').trim(),
            String(raw.opsiC || '').trim(),
            String(raw.opsiD || '').trim(),
            String(raw.opsiE || '').trim()
          ].filter(Boolean);
          const letters = ['A', 'B', 'C', 'D', 'E'];
          const rawHurufList: string[] = Array.isArray(raw.kunciHurufList) ? raw.kunciHurufList : ['A', 'B'];
          const kunciJawaban = Array.from(
            new Set(
              rawHurufList
                .map((h) => {
                  const lIdx = letters.indexOf(String(h).trim().toUpperCase());
                  return lIdx >= 0 ? opsiPGKompleks[lIdx] : '';
                })
                .filter(Boolean)
            )
          );
          if (kunciJawaban.length === 0 && opsiPGKompleks.length > 0) {
            kunciJawaban.push(opsiPGKompleks[0]);
          }
          return {
            tempId,
            noUrut,
            mapelId: mapelObj.id,
            tingkat: mapelObj.tingkat,
            tipe,
            pertanyaan,
            opsiPGKompleks,
            kunciJawaban,
            bobot,
            tingkatKesulitan,
            pembahasan,
            taksonomi
          };
        }

        if (tipe === 'pg_kategori') {
          const rawStmts: any[] = Array.isArray(raw.pernyataanList) ? raw.pernyataanList : [];
          const opsiPGKategori = rawStmts.map((st, sIdx) => ({
            id: `S${sIdx + 1}`,
            pernyataan: String(st?.pernyataan || '').trim()
          }));
          const kunciJawaban: Record<string, 'Benar' | 'Salah'> = {};
          rawStmts.forEach((st, sIdx) => {
            const k = String(st?.kunci || '').trim().toLowerCase();
            kunciJawaban[`S${sIdx + 1}`] = k === 'salah' ? 'Salah' : 'Benar';
          });
          return {
            tempId,
            noUrut,
            mapelId: mapelObj.id,
            tingkat: mapelObj.tingkat,
            tipe,
            pertanyaan,
            opsiPGKategori,
            kunciJawaban,
            bobot,
            tingkatKesulitan,
            pembahasan,
            taksonomi
          };
        }

        if (tipe === 'menjodohkan') {
          const pairs: any[] = Array.isArray(raw.pasangan) ? raw.pasangan : [];
          const distractors: string[] = Array.isArray(raw.pengecohKanan)
            ? raw.pengecohKanan.map((d: any) => String(d || '').trim()).filter(Boolean)
            : [];
          const kiri: string[] = [];
          const kananPool: string[] = [];
          const kunciJawaban: Record<string, string> = {};

          pairs.forEach((p) => {
            const kStr = String(p?.kiri || '').trim();
            const rStr = String(p?.kanan || '').trim();
            if (kStr && rStr) {
              kiri.push(kStr);
              if (!kananPool.includes(rStr)) kananPool.push(rStr);
              kunciJawaban[kStr] = rStr;
            }
          });
          distractors.forEach((d) => {
            if (!kananPool.includes(d)) kananPool.push(d);
          });
          // Shuffle kanan pool so answers aren't aligned 1-to-1 in order
          const kanan = [...kananPool].sort(() => Math.random() - 0.5);

          return {
            tempId,
            noUrut,
            mapelId: mapelObj.id,
            tingkat: mapelObj.tingkat,
            tipe,
            pertanyaan,
            opsiMenjodohkan: { kiri, kanan },
            kunciJawaban,
            bobot,
            tingkatKesulitan,
            pembahasan,
            taksonomi
          };
        }

        // Essay / Uraian
        return {
          tempId,
          noUrut,
          mapelId: mapelObj.id,
          tingkat: mapelObj.tingkat,
          tipe: 'essay' as TipeSoal,
          pertanyaan,
          kunciJawaban: String(raw.kataKunciPenilaian || '').trim(),
          bobot,
          tingkatKesulitan,
          pembahasan,
          rubrikSingkat: String(raw.rubrikSingkat || '').trim(),
          taksonomi
        };
      });

      return res.json({
        success: true,
        model: usedModel,
        mapelMode: isCustomMapel ? 'custom' : 'menu',
        mapelNama: mapelObj.nama,
        tingkat: mapelObj.tingkat,
        questions: generatedDrafts
      });
    } catch (err: any) {
      let rawMsg = String(err?.message || 'Gagal menghasilkan soal dengan AI.');
      try {
        const parsedErr = JSON.parse(rawMsg);
        if (parsedErr?.error?.message) {
          rawMsg = String(parsedErr.error.message);
        }
      } catch {
        // Keep rawMsg as-is
      }
      const upper = rawMsg.toUpperCase();
      const status = Number(err?.status || err?.statusCode || 0);
      if (status === 401 || status === 403 || upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID') || upper.includes('API KEY')) {
        return res.status(401).json({
          success: false,
          error: 'API Key Gemini tidak valid atau ditolak. Silakan periksa API key di panel Settings > Secrets.'
        });
      }
      if (status === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('QUOTA')) {
        return res.status(429).json({
          success: false,
          error: 'Kuota permintaan AI sedang padat/habis (429). Silakan tunggu sejenak atau periksa kuota API key di Settings > Secrets.'
        });
      }
      if (status === 503 || upper.includes('UNAVAILABLE') || upper.includes('HIGH DEMAND')) {
        return res.status(503).json({
          success: false,
          error: 'Server model AI sedang mengalami lonjakan trafik sementara (503). Silakan klik "Buat Soal dengan AI" lagi beberapa detik kemudian.'
        });
      }
      if (status === 404 || upper.includes('NOT_FOUND')) {
        return res.status(502).json({
          success: false,
          error: `Model AI tidak ditemukan atau belum tersedia (${rawMsg}).`
        });
      }
      console.error('[AI Generate Soal] Error:', rawMsg);
      return res.status(500).json({ success: false, error: rawMsg });
    }
  });

  // --- ADMIN & GURU RESULTS & RESET ---
  app.get('/api/admin/results', requireStaffRead, async (req, res) => {
    try {
      const mode = String(req.query.mode || 'full').trim().toLowerCase();
      const list = mode === 'summary' ? await fetchAllHasilSummaryMapped() : await fetchAllHasil();
      res.json(list);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/admin/results/:id/detail', requireStaffRead, async (req, res) => {
    try {
      const hasilId = String(req.params.id || '').trim();
      if (!hasilId) {
        return res.status(400).json({ success: false, error: 'ID hasil ujian tidak valid.' });
      }
      const [{ data: row, error }, mapels, siswas] = await Promise.all([
        runReadWithRetry(async () =>
          supabase
            .from('hasil')
            .select('id, nis, nama, kelas, tingkat, id_mapel, skor, waktu_selesai, jawaban_detail')
            .eq('id', hasilId)
            .maybeSingle()
        ),
        fetchAllMapel(),
        fetchAllSiswa()
      ]);
      if (error) throw error;
      if (!row) {
        return res.status(404).json({ success: false, error: 'Data hasil ujian tidak ditemukan.' });
      }
      const mapelMap = new Map(mapels.map((m) => [m.id, m]));
      const siswaMap = new Map(siswas.map((s) => [s.NIS, s]));
      return res.json({ success: true, result: mapHasilRow(row, mapelMap, siswaMap) });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Gagal memuat rincian jawaban.' });
    }
  });

  app.post('/api/admin/results/reset', requireAdmin, async (req, res) => {
    try {
      const { NIS, mapelId } = req.body;
      if (!NIS) return res.status(400).json({ error: 'NIS wajib disertakan' });

      if (mapelId) {
        await supabase.from('hasil').delete().eq('nis', NIS).eq('id_mapel', mapelId);
        await supabase.from('sesi_ujian').delete().eq('nis', NIS).eq('id_mapel', mapelId);
        activeExamAnswers.delete(sessionKey(NIS, mapelId));
        recentCompletedResults.delete(sessionKey(NIS, mapelId));
        deleteDurableDraft(NIS, mapelId);
      } else {
        await supabase.from('hasil').delete().eq('nis', NIS);
        await supabase.from('sesi_ujian').delete().eq('nis', NIS);
        for (const k of recentCompletedResults.keys()) {
          if (k.startsWith(`${NIS}::`)) recentCompletedResults.delete(k);
        }
      }

      await runWithRetry(async () => {
        await supabase
          .from('siswa')
          .update({ status_blokir: '', pelanggaran: 0, updated_at: new Date().toISOString() })
          .eq('nis', NIS);
      });

      patchSiswaInCache(String(NIS), { statusBlokir: '', cheatAttempts: 0 });
      invalidateSesiCache();
      invalidateHasilCache();
      broadcastRealtime({ type: 'db:hasil', table: 'hasil', nis: String(NIS), mapelId: mapelId ? String(mapelId) : undefined }, { nis: String(NIS) });
      broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian', nis: String(NIS), mapelId: mapelId ? String(mapelId) : undefined }, 'staff');
      res.json({ success: true, message: `Status ujian siswa NIS ${NIS} berhasil direset.` });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/results/delete', requireAdmin, async (req, res) => {
    try {
      const NIS = String(req.body?.NIS || '').trim();
      const mapelId = req.body?.mapelId ? String(req.body.mapelId).trim() : '';
      const alsoDeleteStudent = Boolean(req.body?.alsoDeleteStudent);

      if (!NIS) return res.status(400).json({ success: false, error: 'NIS wajib disertakan' });

      if (alsoDeleteStudent) {
        await runWithRetry(async () => {
          const dSesi = await supabase.from('sesi_ujian').delete().eq('nis', NIS);
          if (dSesi.error) throw dSesi.error;
          const dHasil = await supabase.from('hasil').delete().eq('nis', NIS);
          if (dHasil.error) throw dHasil.error;
          const dSiswa = await supabase.from('siswa').delete().eq('nis', NIS);
          if (dSiswa.error) throw dSiswa.error;
        });

        for (const k of Array.from(activeExamAnswers.keys())) {
          if (k.startsWith(`${NIS}::`)) activeExamAnswers.delete(k);
        }
        for (const k of Array.from(recentCompletedResults.keys())) {
          if (k.startsWith(`${NIS}::`)) recentCompletedResults.delete(k);
        }
        revokedStudentBefore.set(NIS, Date.now());
        for (const [tok, sess] of Array.from(authSessions.entries())) {
          if (sess.role === 'siswa' && String(sess.user?.NIS || '') === NIS) {
            authSessions.delete(tok);
          }
        }

        invalidateSiswaCache();
        invalidateSesiCache();
        invalidateHasilCache();
        broadcastRealtime({ type: 'db:siswa', table: 'siswa', nis: NIS }, 'staff');
        broadcastRealtime({ type: 'db:hasil', table: 'hasil', nis: NIS }, 'staff');
        broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian', nis: NIS }, 'staff');
        return res.json({
          success: true,
          message: `Data siswa NIS ${NIS} beserta seluruh hasil ujiannya berhasil dihapus.`
        });
      }

      await runWithRetry(async () => {
        if (mapelId) {
          const dHasil = await supabase.from('hasil').delete().eq('nis', NIS).eq('id_mapel', mapelId);
          if (dHasil.error) throw dHasil.error;
          const dSesi = await supabase.from('sesi_ujian').delete().eq('nis', NIS).eq('id_mapel', mapelId);
          if (dSesi.error) throw dSesi.error;
        } else {
          const dHasil = await supabase.from('hasil').delete().eq('nis', NIS);
          if (dHasil.error) throw dHasil.error;
          const dSesi = await supabase.from('sesi_ujian').delete().eq('nis', NIS);
          if (dSesi.error) throw dSesi.error;
        }

        await supabase
          .from('siswa')
          .update({ status_blokir: '', pelanggaran: 0, updated_at: new Date().toISOString() })
          .eq('nis', NIS);
      });

      if (mapelId) {
        activeExamAnswers.delete(sessionKey(NIS, mapelId));
        recentCompletedResults.delete(sessionKey(NIS, mapelId));
        deleteDurableDraft(NIS, mapelId);
      } else {
        for (const k of Array.from(activeExamAnswers.keys())) {
          if (k.startsWith(`${NIS}::`)) {
            activeExamAnswers.delete(k);
            const [, mid] = k.split('::');
            if (mid) deleteDurableDraft(NIS, mid);
          }
        }
        for (const k of Array.from(recentCompletedResults.keys())) {
          if (k.startsWith(`${NIS}::`)) recentCompletedResults.delete(k);
        }
      }

      patchSiswaInCache(NIS, { statusBlokir: '', cheatAttempts: 0 });
      invalidateSesiCache();
      invalidateHasilCache();
      broadcastRealtime({ type: 'db:hasil', table: 'hasil', nis: NIS, mapelId: mapelId || undefined }, { nis: NIS });
      broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian', nis: NIS, mapelId: mapelId || undefined }, 'staff');

      res.json({ success: true, message: `Data hasil ujian siswa NIS ${NIS} berhasil dihapus.` });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/admin/results/bulk-delete', requireAdmin, async (req, res) => {
    try {
      const rawItems = req.body?.items;
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        return res.status(400).json({ success: false, error: 'Pilih minimal satu data hasil ujian untuk dihapus.' });
      }

      const uniquePairs = new Map<string, { NIS: string; mapelId: string }>();
      for (const it of rawItems) {
        const nis = String(it?.NIS || '').trim();
        const mid = String(it?.mapelId || '').trim();
        if (nis && mid) {
          uniquePairs.set(sessionKey(nis, mid), { NIS: nis, mapelId: mid });
        }
      }

      if (uniquePairs.size === 0) {
        return res.status(400).json({ success: false, error: 'Daftar data hasil ujian tidak valid.' });
      }

      const nisByMapel = new Map<string, string[]>();
      const affectedNis = new Set<string>();
      for (const pair of uniquePairs.values()) {
        affectedNis.add(pair.NIS);
        const list = nisByMapel.get(pair.mapelId) || [];
        list.push(pair.NIS);
        nisByMapel.set(pair.mapelId, list);
      }

      for (const [mid, nisList] of nisByMapel.entries()) {
        for (let i = 0; i < nisList.length; i += 200) {
          const chunk = nisList.slice(i, i + 200);
          await runWithRetry(async () => {
            const dHasil = await supabase.from('hasil').delete().eq('id_mapel', mid).in('nis', chunk);
            if (dHasil.error) throw dHasil.error;
            const dSesi = await supabase.from('sesi_ujian').delete().eq('id_mapel', mid).in('nis', chunk);
            if (dSesi.error) throw dSesi.error;
          });
        }
      }

      const affectedArr = Array.from(affectedNis);
      for (let i = 0; i < affectedArr.length; i += 200) {
        const chunk = affectedArr.slice(i, i + 200);
        await runWithRetry(async () => {
          const upd = await supabase
            .from('siswa')
            .update({ status_blokir: '', pelanggaran: 0, updated_at: new Date().toISOString() })
            .in('nis', chunk);
          if (upd.error) throw upd.error;
        });
        chunk.forEach((n) => patchSiswaInCache(n, { statusBlokir: '', cheatAttempts: 0 }));
      }

      for (const [key, pair] of uniquePairs.entries()) {
        activeExamAnswers.delete(key);
        recentCompletedResults.delete(key);
        deleteDurableDraft(pair.NIS, pair.mapelId);
      }

      invalidateSesiCache();
      invalidateHasilCache();
      broadcastRealtime({ type: 'db:hasil', table: 'hasil' }, 'staff');
      broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian' }, 'staff');

      res.json({ success: true, deletedCount: uniquePairs.size });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // --- ADMIN & GURU MENU SUSULAN ---
  app.get('/api/admin/susulan', requireStaffRead, async (req, res) => {
    try {
      await syncAutoSchedules();
      const mapelIdParam = req.query.mapelId ? String(req.query.mapelId) : '';
      const [siswas, mapels, hasilSummaryRows, sesiRows] = await Promise.all([
        fetchAllSiswa(),
        fetchAllMapel(),
        fetchAllHasilSummary(),
        fetchAllSesiUjian()
      ]);

      const targetMapels =
        mapelIdParam && mapelIdParam !== 'Semua'
          ? mapels.filter((m) => m.id === mapelIdParam)
          : mapels;

      const hasilMap = new Map<string, { NIS: string; mapelId: string; nilai: number; waktuSelesai?: string }>();
      hasilSummaryRows.forEach((h: any) =>
        hasilMap.set(sessionKey(String(h.nis), String(h.id_mapel)), {
          NIS: String(h.nis),
          mapelId: String(h.id_mapel),
          nilai: Number(h.skor) || 0,
          waktuSelesai: h.waktu_selesai
        })
      );

      const sesiMap = new Map<string, any>();
      sesiRows.forEach((s: any) => sesiMap.set(sessionKey(String(s.nis), String(s.id_mapel)), s));

      const items: SusulanItem[] = [];
      const completedItems: Array<{
        NIS: string;
        nama: string;
        kelas: string;
        tingkat: string;
        konsentrasiKeahlian: string;
        mapelId: string;
        namaMapel: string;
        jadwal: string;
        statusSusulan: 'sudah_selesai';
        pelanggaran: number;
        keterangan: string;
        waktuSelesai?: string;
        skor?: number;
      }> = [];
      const cellStatMap = new Map<
        string,
        {
          mapelId: string;
          namaMapel: string;
          tingkat: string;
          kelas: string;
          konsentrasiKeahlian: string;
          totalWajib: number;
          sudahSelesai: number;
        }
      >();
      let totalWajib = 0;
      let sudahSelesai = 0;
      let belumMengerjakan = 0;
      let curang = 0;
      let kehabisanWaktu = 0;
      let sedangMengerjakan = 0;

      for (const mapel of targetMapels) {
        const eligibleStudents = siswas.filter((s) => s.tingkat === mapel.tingkat);
        for (const siswa of eligibleStudents) {
          totalWajib++;
          const cellKey = `${mapel.id}::${siswa.tingkat}::${siswa.kelas}`;
          let cellStat = cellStatMap.get(cellKey);
          if (!cellStat) {
            cellStat = {
              mapelId: mapel.id,
              namaMapel: mapel.nama,
              tingkat: siswa.tingkat,
              kelas: siswa.kelas,
              konsentrasiKeahlian: siswa.konsentrasiKeahlian,
              totalWajib: 0,
              sudahSelesai: 0
            };
            cellStatMap.set(cellKey, cellStat);
          }
          cellStat.totalWajib++;

          const key = sessionKey(siswa.NIS, mapel.id);
          const hasil = hasilMap.get(key);
          const sesi = sesiMap.get(key);

          // Sinkron 100% dengan tabel Hasil: jika siswa sudah memiliki data di tabel Hasil untuk mapel ini,
          // maka TIDAK masuk Susulan. Jika TIDAK ada di tabel Hasil, maka wajib masuk Susulan.
          if (hasil) {
            sudahSelesai++;
            cellStat.sudahSelesai++;
            completedItems.push({
              NIS: siswa.NIS,
              nama: siswa.nama,
              kelas: siswa.kelas,
              tingkat: siswa.tingkat,
              konsentrasiKeahlian: siswa.konsentrasiKeahlian,
              mapelId: mapel.id,
              namaMapel: mapel.nama,
              jadwal: mapel.jadwal,
              statusSusulan: 'sudah_selesai',
              pelanggaran: siswa.cheatAttempts || 0,
              keterangan: `Sudah Selesai Ujian (Nilai: ${hasil.nilai ?? 0})`,
              waktuSelesai: hasil.waktuSelesai,
              skor: hasil.nilai
            });
            continue;
          }

          const sesiStatusLower = String(sesi?.status || '').toLowerCase();
          if (sesiStatusLower.includes('curang') || (siswa.statusBlokir && sesi)) {
            curang++;
            items.push({
              NIS: siswa.NIS,
              nama: siswa.nama,
              kelas: siswa.kelas,
              tingkat: siswa.tingkat,
              konsentrasiKeahlian: siswa.konsentrasiKeahlian,
              mapelId: mapel.id,
              namaMapel: mapel.nama,
              jadwal: mapel.jadwal,
              statusSusulan: 'curang',
              pelanggaran: siswa.cheatAttempts || 3,
              keterangan: 'Terkunci / Pelanggaran (Belum Ada di Hasil — Perlu Reset)'
            });
          } else if (sesiStatusLower.includes('habis')) {
            kehabisanWaktu++;
            items.push({
              NIS: siswa.NIS,
              nama: siswa.nama,
              kelas: siswa.kelas,
              tingkat: siswa.tingkat,
              konsentrasiKeahlian: siswa.konsentrasiKeahlian,
              mapelId: mapel.id,
              namaMapel: mapel.nama,
              jadwal: mapel.jadwal,
              statusSusulan: 'kehabisan_waktu',
              pelanggaran: siswa.cheatAttempts || 0,
              keterangan: 'Waktu Ujian Habis & Belum Masuk Hasil'
            });
          } else if (sesi && sesiStatusLower.includes('sedang')) {
            sedangMengerjakan++;
            items.push({
              NIS: siswa.NIS,
              nama: siswa.nama,
              kelas: siswa.kelas,
              tingkat: siswa.tingkat,
              konsentrasiKeahlian: siswa.konsentrasiKeahlian,
              mapelId: mapel.id,
              namaMapel: mapel.nama,
              jadwal: mapel.jadwal,
              statusSusulan: 'sedang_mengerjakan',
              pelanggaran: siswa.cheatAttempts || 0,
              keterangan: 'Sesi Belum Selesai / Belum Masuk Hasil'
            });
          } else {
            belumMengerjakan++;
            items.push({
              NIS: siswa.NIS,
              nama: siswa.nama,
              kelas: siswa.kelas,
              tingkat: siswa.tingkat,
              konsentrasiKeahlian: siswa.konsentrasiKeahlian,
              mapelId: mapel.id,
              namaMapel: mapel.nama,
              jadwal: mapel.jadwal,
              statusSusulan: 'belum_mengerjakan',
              pelanggaran: siswa.cheatAttempts || 0,
              keterangan: 'Belum Ada di Data Hasil Ujian'
            });
          }
        }
      }

      res.json({
        summary: {
          totalWajib,
          sudahSelesai,
          belumMengerjakan,
          curang,
          kehabisanWaktu,
          sedangMengerjakan,
          totalSusulan: items.length
        },
        items,
        completedItems,
        cellStats: Array.from(cellStatMap.values())
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- STUDENT API ROUTES (CACHED & HIGH CONCURRENCY FOR 2,000+ SIMULTANEOUS EXAMINEES) ---
  app.get('/api/student/session/:nis', requireStudent, async (req, res) => {
    try {
      syncAutoSchedules().catch(() => {});
      const nis = req.params.nis;

      const [allSiswas, mapels, waveCfg, sessionSplitCfg, { data: hasilRows }, { data: sesiRows }] = await Promise.all([
        fetchAllSiswa(),
        fetchAllMapel(),
        getCachedWaveConfig(),
        getCachedSessionSplitConfig(),
        runReadWithRetry(async () => supabase.from('hasil').select('*').eq('nis', nis)),
        runReadWithRetry(async () => supabase.from('sesi_ujian').select('*').eq('nis', nis))
      ]);

      const siswa = allSiswas.find((s) => s.NIS === String(nis));
      if (!siswa) return res.status(404).json({ error: 'Siswa tidak ditemukan' });

      const sessionInfo = resolveStudentSessionAccess(siswa, allSiswas, sessionSplitCfg);

      const mapelMap = new Map(mapels.map((m) => [m.id, m]));
      const siswaMap = new Map([[siswa.NIS, siswa]]);
      const results = (hasilRows || []).map((r) => mapHasilRow(r, mapelMap, siswaMap));

      const availableExams = mapels
        .filter((m) => m.tingkat === siswa.tingkat && m.aktif)
        .map((m) => {
          const waveInfo = computeStudentWaveForMapel(siswa, m, allSiswas, waveCfg);
          return {
            ...m,
            waveNumber: waveInfo.waveNumber,
            totalWaves: waveInfo.totalWaves,
            waveOffsetMinutes: waveInfo.waveOffsetMinutes,
            waveUnlockAt: waveInfo.waveUnlockMs ? new Date(waveInfo.waveUnlockMs).toISOString() : undefined
          };
        });

      const activeSesi = (sesiRows || []).find((s: any) => String(s.status || '').toLowerCase().includes('sedang'));
      let activeSession = undefined;
      if (activeSesi) {
        const m = mapelMap.get(String(activeSesi.id_mapel));
        const totalSecs = (m?.durasi || 60) * 60;
        const elapsed = Math.max(0, Math.floor((Date.now() - new Date(activeSesi.waktu_mulai).getTime()) / 1000));
        const restoredJawaban = await loadExamDraftAnswers(siswa.NIS, String(activeSesi.id_mapel));
        activeSession = {
          NIS: siswa.NIS,
          mapelId: String(activeSesi.id_mapel),
          sisaWaktuDetik: Math.max(15, totalSecs - elapsed),
          cheatAttempts: siswa.cheatAttempts || 0,
          jawaban: restoredJawaban,
          lastActive: activeSesi.waktu_mulai
        };
      }

      res.json({
        serverTimeIso: new Date().toISOString(),
        siswa,
        sessionInfo,
        activeSession,
        completedExamIds: results.map((r) => r.mapelId),
        availableExams,
        results
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/student/start-exam', requireStudent, async (req, res) => {
    try {
      syncAutoSchedules().catch(() => {});
      const { NIS, mapelId } = req.body;
      const cleanNis = String(NIS || '');
      const cleanMapelId = String(mapelId || '');

      const [mapels, allQuestions, allSiswas, waveCfg, sessionSplitCfg, { data: existingHasil }, { data: existingSesi }] =
        await Promise.all([
          fetchAllMapel(),
          fetchAllSoal(cleanMapelId),
          fetchAllSiswa(),
          getCachedWaveConfig(),
          getCachedSessionSplitConfig(),
          runReadWithRetry(async () =>
            supabase.from('hasil').select('id').eq('nis', cleanNis).eq('id_mapel', cleanMapelId).maybeSingle()
          ),
          runReadWithRetry(async () =>
            supabase.from('sesi_ujian').select('*').eq('nis', cleanNis).eq('id_mapel', cleanMapelId).maybeSingle()
          )
        ]);

      const siswa = allSiswas.find((s) => s.NIS === cleanNis);
      const mapel = mapels.find((m) => m.id === cleanMapelId);
      if (!siswa || !mapel) {
        return res.status(400).json({ error: 'Siswa atau Mata Pelajaran tidak valid!' });
      }
      if (!mapel.aktif) {
        return res.status(400).json({ error: 'Ujian untuk mata pelajaran ini belum aktif atau sudah ditutup.' });
      }
      if (siswa.statusBlokir) {
        return res
          .status(403)
          .json({ error: 'Akun Anda sedang diblokir sementara karena pelanggaran ujian. Hubungi proktor untuk reset.' });
      }
      if (existingHasil) {
        return res.status(400).json({ error: 'Anda sudah menyelesaikan ujian untuk mata pelajaran ini!' });
      }

      if (!existingSesi) {
        const sessAccess = resolveStudentSessionAccess(siswa, allSiswas, sessionSplitCfg);
        if (!sessAccess.allowed) {
          return res.status(403).json({
            error: sessAccess.reason,
            sessionInfo: sessAccess
          });
        }
      }

      // Enforce staggered wave entry when starting a fresh session under Otomatis schedule
      if (!existingSesi) {
        const waveInfo = computeStudentWaveForMapel(siswa, mapel, allSiswas, waveCfg);
        if (waveInfo.waveUnlockMs !== null && Date.now() < waveInfo.waveUnlockMs) {
          const waitSeconds = Math.max(1, Math.ceil((waveInfo.waveUnlockMs - Date.now()) / 1000));
          const mins = Math.floor(waitSeconds / 60);
          const secs = waitSeconds % 60;
          const waitLabel = mins > 0 ? `${mins} menit ${secs} detik` : `${secs} detik`;
          const unlockWib = new Date(waveInfo.waveUnlockMs).toLocaleTimeString('id-ID', {
            timeZone: 'Asia/Jakarta',
            hour: '2-digit',
            minute: '2-digit'
          });
          return res.status(425).json({
            error: `Anda masuk pada Gelombang ${waveInfo.waveNumber} (buka pukul ${unlockWib} WIB). Mohon tunggu ${waitLabel} lagi agar akses masuk ruang ujian tetap lancar.`,
            waveNumber: waveInfo.waveNumber,
            waveUnlockAt: new Date(waveInfo.waveUnlockMs).toISOString(),
            waitSeconds
          });
        }
      }

      let sisaWaktuDetik = mapel.durasi * 60;
      if (mapel.autoJadwal === 'Otomatis' && mapel.jadwalSelesai) {
        const endMs = parseWIBTimestamp(mapel.jadwalSelesai);
        if (endMs) {
          if (!existingSesi && Date.now() >= endMs) {
            return res.status(400).json({ error: 'Batas waktu jadwal ujian telah berakhir.' });
          }
          const untilScheduleEnd = Math.max(15, Math.floor((endMs - Date.now()) / 1000));
          sisaWaktuDetik = Math.min(sisaWaktuDetik, untilScheduleEnd);
        }
      }

      let waktuMulai = new Date().toISOString();

      await runWithRetry(async () => {
        if (!existingSesi) {
          const { error } = await supabase.from('sesi_ujian').insert({
            nis: cleanNis,
            id_mapel: cleanMapelId,
            status: 'Sedang Mengerjakan',
            waktu_mulai: waktuMulai
          });
          if (error) throw error;
        } else {
          waktuMulai = existingSesi.waktu_mulai;
          const elapsed = Math.max(0, Math.floor((Date.now() - new Date(waktuMulai).getTime()) / 1000));
          sisaWaktuDetik = Math.min(sisaWaktuDetik, Math.max(15, mapel.durasi * 60 - elapsed));
          if (existingSesi.status !== 'Sedang Mengerjakan') {
            const { error } = await supabase
              .from('sesi_ujian')
              .update({ status: 'Sedang Mengerjakan', waktu_selesai: null })
              .eq('id', existingSesi.id);
            if (error) throw error;
          }
        }
      });

      invalidateSesiCache();
      broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian', nis: cleanNis, mapelId: cleanMapelId }, 'staff');

      let questions = allQuestions;
      if (mapel.acakSoal && questions.length > 1) {
        questions = [...questions];
        for (let i = questions.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [questions[i], questions[j]] = [questions[j], questions[i]];
        }
      }

      const restoredDraft = existingSesi ? await loadExamDraftAnswers(cleanNis, cleanMapelId) : {};

      res.json({
        serverTimeIso: new Date().toISOString(),
        session: {
          NIS: cleanNis,
          mapelId: cleanMapelId,
          sisaWaktuDetik,
          cheatAttempts: siswa.cheatAttempts || 0,
          jawaban: restoredDraft,
          lastActive: waktuMulai,
          isNewSession: !existingSesi,
          serverTimeIso: new Date().toISOString()
        },
        questions: questions.map((q) => ({
          id: q.id,
          noUrut: q.noUrut,
          mapelId: q.mapelId,
          tingkat: q.tingkat,
          tipe: q.tipe,
          pertanyaan: q.pertanyaan,
          opsiPG: q.opsiPG,
          opsiMenjodohkan: q.opsiMenjodohkan,
          opsiPGKompleks: q.opsiPGKompleks,
          opsiPGKategori: q.opsiPGKategori,
          bobot: q.bobot,
          image: q.image
        }))
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/student/essay-image', requireStudent, async (req, res) => {
    try {
      const { NIS, mapelId, soalId, imageData } = req.body || {};
      const cleanNis = String(NIS || '').trim();
      const cleanMapelId = String(mapelId || '').trim();
      const cleanSoalId = String(soalId || '').trim();
      const rawData = String(imageData || '').trim();

      if (!cleanNis || !cleanMapelId || !cleanSoalId || !rawData) {
        return res.status(400).json({ success: false, error: 'Data foto jawaban esai tidak lengkap.' });
      }

      const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(rawData);
      if (!match) {
        return res.status(400).json({ success: false, error: 'Format gambar harus JPG, PNG, atau WEBP.' });
      }

      const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
      const buf = Buffer.from(match[2], 'base64');
      if (buf.length === 0 || buf.length > 3 * 1024 * 1024) {
        return res.status(400).json({ success: false, error: 'Ukuran foto maksimal 3 MB.' });
      }

      const safePart = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'item';
      const pMapel = safePart(cleanMapelId);
      const pNis = safePart(cleanNis);
      const pSoal = safePart(cleanSoalId);
      const uniqueSuffix = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const filePart = `${pSoal}_${uniqueSuffix}`;
      const storagePath = `essay-answers/${pMapel}/${pNis}/${filePart}.${ext}`;
      const imageId = `${pMapel}.${pNis}.${filePart}.${ext}`;

      let storedInBucket = false;
      try {
        const { error: uploadErr } = await supabase.storage
          .from('cbt-assets')
          .upload(storagePath, buf, { contentType: mime, upsert: true });
        storedInBucket = !uploadErr;
        if (uploadErr) {
          console.warn('[EssayImage] Storage upload fallback:', uploadErr.message);
        }
      } catch (err) {
        console.warn('[EssayImage] Storage upload exception:', err);
      }

      if (essayImageCache.size > 400) {
        const oldest = essayImageCache.keys().next().value;
        if (oldest) essayImageCache.delete(oldest);
      }
      essayImageCache.set(imageId, { buf, mime, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });

      res.json({
        success: true,
        storedInBucket,
        imageId,
        imageUrl: `/api/public/essay-image/${imageId}`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Gagal mengunggah foto jawaban.' });
    }
  });

  app.post('/api/student/update-progress', requireStudent, async (req, res) => {
    const { NIS, mapelId, jawaban } = req.body;
    if (!NIS || !mapelId) return res.status(400).json({ error: 'Data tidak lengkap' });
    const cleanNis = String(NIS);
    const cleanMapelId = String(mapelId);
    const key = sessionKey(cleanNis, cleanMapelId);
    const prev = activeExamAnswers.get(key) || {};
    const merged = { ...prev, ...(jawaban || {}) };
    activeExamAnswers.set(key, merged);
    scheduleDurableDraftPersist(cleanNis, cleanMapelId, merged, false);
    res.json({ success: true });
  });

  async function executeFinalExamSubmission(
    cleanNis: string,
    cleanMapelId: string,
    status?: 'selesai' | 'curang' | 'kehabisan_waktu',
    bodyJawaban?: Record<string, any>,
    options?: { silentBroadcast?: boolean }
  ): Promise<HasilUjian> {
    const key = sessionKey(cleanNis, cleanMapelId);

    const recent = recentCompletedResults.get(key);
    if (recent && Date.now() < recent.expiresAt) {
      return recent.result;
    }

    const existingPromise = inFlightSubmissions.get(key);
    if (existingPromise) {
      return existingPromise;
    }

    const submissionPromise = (async (): Promise<HasilUjian> => {
      // Serve mapel, questions & student straight from coalesced server cache so 2,000 concurrent submits perform ZERO redundant reads!
      const [mapels, questions, cachedSiswa, cachedDraft] = await Promise.all([
        fetchAllMapel(),
        fetchAllSoal(cleanMapelId),
        getCachedSiswaByNis(cleanNis),
        loadExamDraftAnswers(cleanNis, cleanMapelId)
      ]);
      const siswa = cachedSiswa || undefined;

      const mapel = mapels.find((m) => m.id === cleanMapelId);
      if (!siswa || !mapel) {
        throw new Error('Siswa atau mapel tidak ditemukan');
      }

      const studentAnswers: Record<string, any> = {
        ...cachedDraft,
        ...(bodyJawaban || {})
      };

      // If any essay answer contains raw imageData without a bucket-backed imageUrl, try uploading cleanly to Storage
      for (const [qId, ansVal] of Object.entries(studentAnswers)) {
        if (ansVal && typeof ansVal === 'object' && !Array.isArray(ansVal) && typeof ansVal.imageData === 'string') {
          const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(ansVal.imageData.trim());
          if (match) {
            const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
            const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
            const buf = Buffer.from(match[2], 'base64');
            if (buf.length > 0 && buf.length <= 3 * 1024 * 1024) {
              const safePart = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'item';
              const pMapel = safePart(cleanMapelId);
              const pNis = safePart(cleanNis);
              const pSoal = safePart(qId);
              const filePart = `${pSoal}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
              const storagePath = `essay-answers/${pMapel}/${pNis}/${filePart}.${ext}`;
              const imageId = `${pMapel}.${pNis}.${filePart}.${ext}`;
              try {
                const { error: upErr } = await supabase.storage
                  .from('cbt-assets')
                  .upload(storagePath, buf, { contentType: mime, upsert: true });
                if (!upErr) {
                  essayImageCache.set(imageId, { buf, mime, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
                  studentAnswers[qId] = {
                    text: String(ansVal.text || ''),
                    imageId,
                    imageUrl: `/api/public/essay-image/${imageId}`
                  };
                }
              } catch {
                // Keep imageData inside jawaban_detail as durable fallback
              }
            }
          }
        }
      }

      const finalGrade = calculateExamScore(questions, studentAnswers);
      const finalStatus: 'selesai' | 'curang' | 'kehabisan_waktu' = status || 'selesai';
      const nowIso = new Date().toISOString();

      const hasilPayload = {
        nis: cleanNis,
        nama: siswa.nama,
        kelas: siswa.kelas,
        tingkat: siswa.tingkat,
        id_mapel: cleanMapelId,
        skor: finalGrade,
        waktu_selesai: nowIso,
        jawaban_detail: {
          answers: studentAnswers,
          status: finalStatus,
          konsentrasi: siswa.konsentrasiKeahlian
        }
      };

      // Write hasil and update sesi_ujian in parallel inside bounded write pool + backoff retry
      const savedHasilRow = await runWithRetry(async () => {
        const writeHasilPromise = (async () => {
          const { data: existingRow } = await supabase
            .from('hasil')
            .select('id')
            .eq('nis', cleanNis)
            .eq('id_mapel', cleanMapelId)
            .maybeSingle();

          if (existingRow?.id) {
            const { data: updated, error: updErr } = await supabase
              .from('hasil')
              .update(hasilPayload)
              .eq('id', existingRow.id)
              .select()
              .single();
            if (updErr) throw updErr;
            return updated;
          } else {
            const { data: inserted, error: insErr } = await supabase
              .from('hasil')
              .insert(hasilPayload)
              .select()
              .single();
            if (insErr) throw insErr;
            return inserted;
          }
        })();

        const updateSesiPromise = supabase
          .from('sesi_ujian')
          .update({
            status: finalStatus === 'kehabisan_waktu' ? 'Kehabisan Waktu' : 'Selesai',
            waktu_selesai: nowIso
          })
          .eq('nis', cleanNis)
          .eq('id_mapel', cleanMapelId);

        const [saved, sesiRes] = await Promise.all([writeHasilPromise, updateSesiPromise]);
        if (sesiRes.error) throw sesiRes.error;
        return saved;
      });

      activeExamAnswers.delete(key);
      deleteDurableDraft(cleanNis, cleanMapelId);

      const mapelMap = new Map([[mapel.id, mapel]]);
      const siswaMap = new Map([[siswa.NIS, siswa]]);
      const mappedResult = mapHasilRow(savedHasilRow, mapelMap, siswaMap);

      recentCompletedResults.set(key, { result: mappedResult, expiresAt: Date.now() + 60000 });
      if (!options?.silentBroadcast) {
        invalidateHasilCache();
        invalidateSesiCache();
        broadcastRealtime({ type: 'db:hasil', table: 'hasil', nis: cleanNis, mapelId: cleanMapelId }, 'staff');
        broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian', nis: cleanNis, mapelId: cleanMapelId }, 'staff');
      }

      return mappedResult;
    })();

    inFlightSubmissions.set(key, submissionPromise);
    try {
      return await submissionPromise;
    } finally {
      inFlightSubmissions.delete(key);
    }
  }

  async function autoFinalizeExpiredSessions() {
    if (autoFinalizeInFlight) return;
    if (!sbConfig?.url || !sbConfig?.key) return;
    autoFinalizeInFlight = true;
    try {
      const [sesiRows, mapels, hasilSummaryRows] = await Promise.all([
        fetchAllSesiUjian(),
        fetchAllMapel(),
        fetchAllHasilSummary()
      ]);

      const openSessions = sesiRows.filter((s) => s.status === 'Sedang Mengerjakan');
      if (openSessions.length === 0) return;

      const mapelById = new Map(mapels.map((m) => [m.id, m]));
      const completedKeys = new Set(hasilSummaryRows.map((h) => sessionKey(String(h.nis), String(h.id_mapel))));
      const nowMs = Date.now();

      const MAX_BATCH_PER_TICK = 45;
      const FINALIZE_CONCURRENCY = 6;
      const tasks: Array<() => Promise<void>> = [];
      let syncedHasilCount = 0;
      let finalizedCount = 0;

      for (const s of openSessions) {
        if (tasks.length >= MAX_BATCH_PER_TICK) break;
        const cleanNis = String(s.nis || '').trim();
        const cleanMapelId = String(s.id_mapel || '').trim();
        if (!cleanNis || !cleanMapelId) continue;

        const key = sessionKey(cleanNis, cleanMapelId);
        if (inFlightSubmissions.has(key) || recentCompletedResults.has(key)) continue;

        // If hasil already exists (e.g., partial write), sync sesi_ujian status without overwriting hasil
        if (completedKeys.has(key)) {
          tasks.push(async () => {
            await runWithRetry(async () => {
              await supabase
                .from('sesi_ujian')
                .update({ status: 'Selesai', waktu_selesai: new Date().toISOString() })
                .eq('nis', cleanNis)
                .eq('id_mapel', cleanMapelId);
            });
            syncedHasilCount++;
          });
          continue;
        }

        const mapel = mapelById.get(cleanMapelId);
        if (!mapel) continue;

        const waktuMulaiMs = Date.parse(String(s.waktu_mulai || ''));
        const personalEndMs = Number.isFinite(waktuMulaiMs)
          ? waktuMulaiMs + (Number(mapel.durasi) || 60) * 60_000
          : null;
        const scheduleEndMs = mapel.autoJadwal === 'Otomatis' ? parseWIBTimestamp(mapel.jadwalSelesai) : null;
        const updatedAtMs = mapel.updatedAt ? Date.parse(mapel.updatedAt) : NaN;
        const closedAtMs = !mapel.aktif
          ? mapelClosedAt.get(mapel.id) ?? (Number.isFinite(updatedAtMs) ? updatedAtMs : null)
          : null;

        const isPersonalExpired = personalEndMs !== null && nowMs >= personalEndMs + AUTO_FINALIZE_GRACE_MS;
        const isScheduleExpired = scheduleEndMs !== null && nowMs >= scheduleEndMs + AUTO_FINALIZE_GRACE_MS;
        const isManualClosedExpired =
          closedAtMs !== null &&
          nowMs >= closedAtMs + AUTO_FINALIZE_GRACE_MS &&
          (!Number.isFinite(waktuMulaiMs) || waktuMulaiMs <= closedAtMs + 5000);

        if (!isPersonalExpired && !isScheduleExpired && !isManualClosedExpired) {
          continue;
        }

        const autoStatus: 'selesai' | 'kehabisan_waktu' =
          isPersonalExpired && !isScheduleExpired && !isManualClosedExpired ? 'kehabisan_waktu' : 'selesai';

        tasks.push(async () => {
          await executeFinalExamSubmission(cleanNis, cleanMapelId, autoStatus, undefined, { silentBroadcast: true });
          finalizedCount++;
        });
      }

      if (tasks.length === 0) return;

      let cursor = 0;
      const workerCount = Math.min(FINALIZE_CONCURRENCY, tasks.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < tasks.length) {
            const idx = cursor++;
            try {
              await tasks[idx]();
            } catch {
              // Will retry on next 10s tick
            }
          }
        })
      );

      if (finalizedCount > 0 || syncedHasilCount > 0) {
        invalidateSesiCache();
        if (finalizedCount > 0) {
          invalidateHasilCache();
          broadcastRealtime({ type: 'db:hasil', table: 'hasil' }, 'staff');
        }
        broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian' }, 'staff');
      }
    } catch {
      // Non-fatal background sweep
    } finally {
      autoFinalizeInFlight = false;
    }
  }

  app.post('/api/student/submit-exam', requireStudent, async (req, res) => {
    const { NIS, mapelId, status, jawaban: bodyJawaban } = req.body;
    if (!NIS || !mapelId) {
      return res.status(400).json({ error: 'NIS dan mapelId wajib diisi' });
    }

    try {
      const result = await executeFinalExamSubmission(
        String(NIS),
        String(mapelId),
        status,
        bodyJawaban
      );
      return res.json({ success: true, result });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/student/log-cheat', requireStudent, async (req, res) => {
    try {
      const { NIS } = req.body;
      const cleanNis = String(NIS);
      const cached = await getCachedSiswaByNis(cleanNis);
      const nextCount = (cached?.cheatAttempts || 0) + 1;
      await runWithRetry(async () => {
        const { error } = await supabase
          .from('siswa')
          .update({ pelanggaran: nextCount, updated_at: new Date().toISOString() })
          .eq('nis', cleanNis);
        if (error) throw error;
      });
      patchSiswaInCache(cleanNis, { cheatAttempts: nextCount });
      broadcastRealtime({ type: 'db:sesi', table: 'siswa', nis: cleanNis }, 'staff');
      res.json({ success: true, cheatAttempts: nextCount });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/student/trigger-cheat', requireStudent, async (req, res) => {
    try {
      const { NIS, mapelId, jawaban: bodyJawaban } = req.body;
      const [mapels, { data: siswaRow }] = await Promise.all([
        fetchAllMapel(),
        supabase.from('siswa').select('nis, nama, kelas, tingkat, konsentrasi, status_blokir, pelanggaran').eq('nis', NIS).maybeSingle()
      ]);

      const mapel = mapels.find((m) => m.id === String(mapelId));
      if (!siswaRow || !mapel) {
        return res.status(400).json({ error: 'Data siswa atau mapel tidak ditemukan' });
      }

      const siswa = mapSiswaRow(siswaRow);
      const key = sessionKey(String(NIS), String(mapelId));
      const studentAnswers = { ...(activeExamAnswers.get(key) || {}), ...(bodyJawaban || {}) };
      const nowIso = new Date().toISOString();

      const savedHasil = await runWithRetry(async () => {
        await supabase.from('hasil').delete().eq('nis', NIS).eq('id_mapel', mapelId);
        const { data: insertedHasil, error: hasilErr } = await supabase
          .from('hasil')
          .insert({
            nis: NIS,
            nama: siswa.nama,
            kelas: siswa.kelas,
            tingkat: siswa.tingkat,
            id_mapel: mapelId,
            skor: 0,
            waktu_selesai: nowIso,
            jawaban_detail: {
              answers: studentAnswers,
              status: 'curang',
              konsentrasi: siswa.konsentrasiKeahlian
            }
          })
          .select()
          .single();
        if (hasilErr) throw hasilErr;
        return insertedHasil;
      });

      await Promise.all([
        runWithRetry(async () => {
          await supabase.from('siswa').update({ status_blokir: 'Curang', pelanggaran: 3, updated_at: nowIso }).eq('nis', NIS);
        }),
        runWithRetry(async () => {
          await supabase.from('sesi_ujian').update({ status: 'Curang', waktu_selesai: nowIso }).eq('nis', NIS).eq('id_mapel', mapelId);
        })
      ]);

      activeExamAnswers.delete(key);
      deleteDurableDraft(String(NIS), String(mapelId));
      patchSiswaInCache(String(NIS), { statusBlokir: 'Curang', cheatAttempts: 3 });
      invalidateHasilCache();
      invalidateSesiCache();
      broadcastRealtime({ type: 'db:hasil', table: 'hasil', nis: String(NIS), mapelId: String(mapelId) }, 'staff');
      broadcastRealtime({ type: 'db:sesi', table: 'sesi_ujian', nis: String(NIS), mapelId: String(mapelId) }, 'staff');

      const mapelMap = new Map([[mapel.id, mapel]]);
      const siswaMap = new Map([[siswa.NIS, siswa]]);
      res.json({
        success: true,
        message: 'Kecurangan terdeteksi! Jawaban diriset dan ujian dibatalkan.',
        result: mapHasilRow(savedHasil, mapelMap, siswaMap)
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Return structured 404 JSON for unknown /api/* routes instead of falling through to SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ success: false, error: 'Endpoint API tidak ditemukan.' });
  });

  // Vite development integration
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CBT Pro 2026 server (Supabase + Realtime WS) running on http://localhost:${PORT}`);
    // Pre-warm all read caches on startup & run schedule sync every 5 seconds
    Promise.all([syncAutoSchedules(true), fetchAllMapel(), fetchAllSiswa(), fetchAllSoal(), getCachedConfig()]).catch(() => {});
    setInterval(() => syncAutoSchedules(true), 5000).unref();
    const autoFinalizeTimer = setInterval(() => {
      autoFinalizeExpiredSessions().catch(() => {});
    }, 10000);
    autoFinalizeTimer.unref();
    // Periodic memory cleanup for expired sessions & completed results
    const cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [t, s] of authSessions.entries()) {
        if (now > s.expiresAt) authSessions.delete(t);
      }
      for (const [k, r] of recentCompletedResults.entries()) {
        if (now > r.expiresAt) recentCompletedResults.delete(k);
      }
      for (const [kid, kEntry] of transportKeys.entries()) {
        if (now > kEntry.expiresAt) transportKeys.delete(kid);
      }
      for (const [nis, exp] of recentNotifiedNewNis.entries()) {
        if (now > exp) recentNotifiedNewNis.delete(nis);
      }
      for (const [imgKey, imgEntry] of essayImageCache.entries()) {
        if (now > imgEntry.expiresAt) essayImageCache.delete(imgKey);
      }
      for (const [jti, exp] of revokedSessionJtis.entries()) {
        if (now > exp) revokedSessionJtis.delete(jti);
      }
      for (const [nis, ts] of revokedStudentBefore.entries()) {
        if (now - ts > SESSION_TTL_MS) revokedStudentBefore.delete(nis);
      }
      for (const [dKey, ts] of draftLastPersistedAt.entries()) {
        if (now - ts > SESSION_TTL_MS) draftLastPersistedAt.delete(dKey);
      }
      const nowSec = Math.floor(now / 1000);
      for (const [secBucket] of loginSlotCounts.entries()) {
        if (secBucket < nowSec - 10) loginSlotCounts.delete(secBucket);
      }
      for (const [qJti, exp] of consumedQueueJtis.entries()) {
        if (now > exp) consumedQueueJtis.delete(qJti);
      }
    }, 60000);
    cleanupTimer.unref();
  });
}

startServer();
