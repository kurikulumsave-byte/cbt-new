/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Siswa, Soal, MataPelajaran } from '../types';
import { apiFetch, resolveApiUrl } from '../utils/api';
import { isWebCryptoAvailable, sha256Hex } from '../utils/cryptoTransport';
import { toPlainReadableMath } from '../utils/mathRender';
import { MathContent } from './MathContent';
import { realtimeClient } from '../utils/realtime';
import {
  Clock,
  Check,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Shield,
  AlertOctagon,
  Grid,
  X,
  Send,
  Type,
  Flag,
  CheckCircle2,
  WifiOff,
  RefreshCw,
  Lock,
  Cloud,
  CloudOff,
  Camera,
  Image as ImageIcon,
  Trash2,
  ZoomIn
} from 'lucide-react';

export type ExamFinishReason = 'selesai' | 'curang' | 'kehabisan_waktu' | 'auto_exit' | 'schedule_closed' | 'background_sync';

export type SyncStatus = 'synced' | 'syncing' | 'local_only' | 'offline';

interface LocalDraftPacket {
  answers: Record<string, any>;
  raguRagu: Record<string, boolean>;
  currentIndex: number;
}

function parseLocalDraftPacket(raw: string | null): LocalDraftPacket | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.version === 2 && parsed.answers && typeof parsed.answers === 'object') {
      return {
        answers: parsed.answers,
        raguRagu: parsed.raguRagu && typeof parsed.raguRagu === 'object' ? parsed.raguRagu : {},
        currentIndex: typeof parsed.currentIndex === 'number' && parsed.currentIndex >= 0 ? parsed.currentIndex : 0
      };
    }
    return {
      answers: parsed,
      raguRagu: {},
      currentIndex: 0
    };
  } catch {
    return null;
  }
}

async function clearStudentCachesAfterSubmit(nis: string, specificDraftKey?: string) {
  try {
    if (specificDraftKey) {
      localStorage.removeItem(specificDraftKey);
    }
    const keys = Object.keys(localStorage);
    for (const k of keys) {
      if (
        k.startsWith(`cbt_draft_${nis}_`) ||
        k === `cbt_pending_submit_${nis}` ||
        k.startsWith(`cbt_cache_${nis}`) ||
        k.startsWith('cbt_exam_cache_')
      ) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage access errors
  }
  try {
    const sKeys = Object.keys(sessionStorage);
    for (const k of sKeys) {
      if (k.startsWith('cbt_')) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore sessionStorage errors
  }
  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const cacheNames = await window.caches.keys();
      await Promise.all(
        cacheNames
          .filter((n) => n.toLowerCase().includes('cbt') || n.toLowerCase().includes('student'))
          .map((n) => window.caches.delete(n))
      );
    }
  } catch {
    // Ignore Cache API errors
  }
}

function formatWibClockTime(d = new Date()): string {
  try {
    return (
      d.toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }) + ' WIB'
    );
  } catch {
    return d.toTimeString().slice(0, 8);
  }
}

interface StudentCBTProps {
  siswa: Siswa;
  mapel: MataPelajaran;
  initialQuestions: Soal[];
  initialSession?: {
    sisaWaktuDetik?: number;
    jawaban?: Record<string, any>;
    cheatAttempts?: number;
    isNewSession?: boolean;
    serverTimeIso?: string;
  };
  onFinishExam: (status: ExamFinishReason, earnedScore?: number) => void;
  onShowNotification: (type: 'success' | 'error' | 'info' | 'realtime', text: string) => void;
  logoSekolah?: string;
  namaSekolah?: string;
  antiKecuranganAktif?: boolean;
  layarPenuhAktif?: boolean;
  autoSubmitExit?: boolean;
  submitSpreadMaxSec?: number;
}

function getEssayText(raw: any): string {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return typeof raw.text === 'string' ? raw.text : '';
  }
  return '';
}

function getEssayImageSrc(raw: any, localPreview?: string): string {
  if (localPreview) return localPreview;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (typeof raw.imageData === 'string' && raw.imageData) return raw.imageData;
    if (typeof raw.imageUrl === 'string' && raw.imageUrl) {
      return raw.imageUrl.startsWith('/') ? resolveApiUrl(raw.imageUrl) : raw.imageUrl;
    }
  }
  return '';
}

async function compressImageFileToJpeg(file: File, maxDim = 1200, quality = 0.74): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memuat gambar'));
      el.src = objectUrl;
    });
    const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * ratio));
    const h = Math.max(1, Math.round((img.height || 1) * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function parseScheduleEndMs(dtStr?: string): number | null {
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

export const StudentCBT: React.FC<StudentCBTProps> = ({
  siswa,
  mapel,
  initialQuestions,
  initialSession,
  onFinishExam,
  onShowNotification,
  logoSekolah,
  namaSekolah,
  antiKecuranganAktif,
  layarPenuhAktif,
  autoSubmitExit,
  submitSpreadMaxSec = 0
}) => {
  const getStaggeredSubmitDelayMs = (minFallbackMs = 0): number => {
    const capMs = Math.min(30000, Math.max(minFallbackMs, Math.round((submitSpreadMaxSec || 0) * 1000)));
    if (capMs <= 0) return 0;
    const digits = String(siswa.NIS || '').replace(/\D/g, '');
    const lastDigit = digits ? parseInt(digits[digits.length - 1], 10) : 0;
    const half = Math.max(250, Math.floor(capMs / 2));
    if (lastDigit % 2 === 0) {
      return 150 + Math.floor(Math.random() * half);
    }
    return half + Math.floor(Math.random() * Math.max(250, capMs - half));
  };
  const draftStorageKey = `cbt_draft_${siswa.NIS}_${mapel.id}`;

  const [questions] = useState<Soal[]>(initialQuestions);
  const [currentIndex, setCurrentIndex] = useState(() => {
    if (initialSession?.isNewSession) return 0;
    try {
      const pkt = parseLocalDraftPacket(localStorage.getItem(draftStorageKey));
      if (pkt && pkt.currentIndex < initialQuestions.length) {
        return pkt.currentIndex;
      }
    } catch {
      // Ignore storage read error
    }
    return 0;
  });
  const serverOffsetMsRef = useRef<number>((() => {
    const parsed = initialSession?.serverTimeIso ? Date.parse(initialSession.serverTimeIso) : NaN;
    return Number.isFinite(parsed) ? parsed - Date.now() : 0;
  })());

  const [sisaWaktu, setSisaWaktu] = useState(() => {
    const baseSecs =
      initialSession?.sisaWaktuDetik && initialSession.sisaWaktuDetik > 0
        ? initialSession.sisaWaktuDetik
        : mapel.durasi * 60;
    if (mapel.autoJadwal === 'Otomatis' && mapel.jadwalSelesai) {
      const endMs = parseScheduleEndMs(mapel.jadwalSelesai);
      if (endMs) {
        const syncedNowMs = Date.now() + serverOffsetMsRef.current;
        const remain = Math.max(15, Math.floor((endMs - syncedNowMs) / 1000));
        return Math.min(baseSecs, remain);
      }
    }
    return baseSecs;
  });

  // Load merged answers (server session + local resilient draft backup; local draft preserves unsynced offline edits)
  const [jawaban, setJawaban] = useState<Record<string, any>>(() => {
    const serverAns = initialSession?.jawaban || {};
    if (initialSession?.isNewSession) {
      try {
        localStorage.removeItem(draftStorageKey);
      } catch {
        // Ignore storage error
      }
      return serverAns;
    }
    try {
      const pkt = parseLocalDraftPacket(localStorage.getItem(draftStorageKey));
      if (pkt && pkt.answers) {
        return { ...serverAns, ...pkt.answers };
      }
    } catch {
      // Ignore storage error
    }
    return serverAns;
  });

  const [raguRagu, setRaguRagu] = useState<Record<string, boolean>>(() => {
    if (initialSession?.isNewSession) return {};
    try {
      const pkt = parseLocalDraftPacket(localStorage.getItem(draftStorageKey));
      return pkt?.raguRagu || {};
    } catch {
      return {};
    }
  });
  const [fontSize, setFontSize] = useState<'sm' | 'base' | 'lg'>('base');
  const [showDaftarNo, setShowDaftarNo] = useState(false);
  const [isSubmittingOverlay, setIsSubmittingOverlay] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'synced'
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const encryptionActive = isWebCryptoAvailable();

  const [confirmSubmitModal, setConfirmSubmitModal] = useState<{ isOpen: boolean; message: string } | null>(null);
  const [cheatAttempts, setCheatAttempts] = useState(initialSession?.cheatAttempts || 0);
  const [cheatWarningModal, setCheatWarningModal] = useState<{
    isOpen: boolean;
    attempts: number;
    limitReached: boolean;
  } | null>(null);

  // Essay Camera & Photo Upload States
  const [essayLocalPreviews, setEssayLocalPreviews] = useState<Record<string, string>>({});
  const [essayUploadingMap, setEssayUploadingMap] = useState<Record<string, boolean>>({});
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState('');
  const [zoomPhotoSrc, setZoomPhotoSrc] = useState<string | null>(null);

  const safeIndex = questions.length > 0 ? Math.min(Math.max(0, currentIndex), questions.length - 1) : 0;
  const activeQuestion = questions[safeIndex];
  const isSubmittingRef = useRef(false);
  const dirtyRef = useRef(false);
  const progressDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isUsingCameraRef = useRef(false);
  const lastFullscreenActionAtRef = useRef(Date.now());
  const lastStrikeAtRef = useRef(0);
  const essayGalleryInputRef = useRef<HTMLInputElement>(null);
  const cameraVideoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const stateRef = useRef({ sisaWaktu, jawaban, cheatAttempts });
  useEffect(() => {
    stateRef.current = { sisaWaktu, jawaban, cheatAttempts };
  }, [sisaWaktu, jawaban, cheatAttempts]);

  // Continuously persist full structured draft packet to localStorage (auto-cleaned after submit)
  useEffect(() => {
    if (isSubmittingRef.current) return;
    try {
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          version: 2,
          nis: siswa.NIS,
          mapelId: mapel.id,
          answers: jawaban,
          raguRagu,
          currentIndex,
          updatedAt: Date.now()
        })
      );
    } catch {
      // Ignore quota exceeded
    }
  }, [jawaban, raguRagu, currentIndex, draftStorageKey, siswa.NIS, mapel.id]);

  const flushProgressToServer = async (notifyRecovery = false): Promise<boolean> => {
    if (isSubmittingRef.current) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncStatus('offline');
      return false;
    }

    setSyncStatus('syncing');
    try {
      let mergedAnswers = { ...stateRef.current.jawaban };
      try {
        const diskPacket = parseLocalDraftPacket(localStorage.getItem(draftStorageKey));
        if (diskPacket?.answers) {
          mergedAnswers = { ...diskPacket.answers, ...mergedAnswers };
        }
      } catch {
        // Ignore storage error
      }

      const res = await apiFetch('/api/student/update-progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          NIS: siswa.NIS,
          mapelId: mapel.id,
          sisaWaktuDetik: stateRef.current.sisaWaktu,
          jawaban: mergedAnswers
        })
      });

      if (res.ok) {
        dirtyRef.current = false;
        setSyncStatus('synced');
        setLastSyncedAt(formatWibClockTime());
        if (notifyRecovery) {
          onShowNotification('success', 'Koneksi pulih! Progres jawaban lokal berhasil disinkronkan ke server.');
        }
        return true;
      }

      setSyncStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'local_only');
      return false;
    } catch {
      setSyncStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'local_only');
      return false;
    }
  };

  const syncProgressToServer = (_updatedAnswers?: Record<string, any>) => {
    dirtyRef.current = true;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncStatus('offline');
    } else {
      setSyncStatus('syncing');
    }

    if (progressDebounceRef.current) {
      clearTimeout(progressDebounceRef.current);
    }
    progressDebounceRef.current = setTimeout(() => {
      progressDebounceRef.current = null;
      flushProgressToServer(false);
    }, 2500);
  };

  // Monitor browser network status for real-time sync indicator & instant recovery
  useEffect(() => {
    const handleOnline = () => {
      flushProgressToServer(dirtyRef.current);
    };
    const handleOffline = () => {
      setSyncStatus('offline');
      onShowNotification(
        'error',
        'Koneksi internet terputus! Jawaban Anda tetap aman tersimpan di penyimpanan lokal perangkat.'
      );
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [siswa.NIS, mapel.id]);

  // Try direct fast-path submit (3-5s window) so normal traffic syncs immediately with instant score;
  // if server is busy > 4.8s or offline, hand off cleanly to locked local backup + background sync.
  const submitExamDirectFastPath = async (
    serverStatus: 'selesai' | 'kehabisan_waktu',
    answersPayload: Record<string, any>,
    packetHash: string
  ): Promise<{ ok: boolean; score?: number }> => {
    const bodyStr = JSON.stringify({
      NIS: siswa.NIS,
      mapelId: mapel.id,
      status: serverStatus,
      jawaban: answersPayload,
      packetHash,
      answeredCount: Object.keys(answersPayload).length
    });
    const canKeepAlive = bodyStr.length < 60000;

    const fastAttempt = (async (): Promise<{ ok: boolean; score?: number }> => {
      for (let attempt = 0; attempt <= 1; attempt++) {
        try {
          const res = await apiFetch('/api/student/submit-exam', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: bodyStr,
            keepalive: canKeepAlive,
            timeoutMs: 4200,
            retries: 0
          });
          if (res.ok) {
            const json = await res.json();
            return { ok: true, score: json?.result?.nilai };
          }
          if (res.status < 500 && res.status !== 429 && res.status !== 408) {
            break;
          }
        } catch {
          // Transient timeout/network error -> quick 1x retry if time remains
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 350));
        }
      }
      return { ok: false };
    })();

    const deadline = new Promise<{ ok: boolean; score?: number }>((resolve) => {
      setTimeout(() => resolve({ ok: false }), 4800);
    });

    return Promise.race([fastAttempt, deadline]);
  };

  const handleAutoSubmit = async (finishReason: ExamFinishReason, notifyMsg?: string, spreadDelayMs = 0) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    if (progressDebounceRef.current) {
      clearTimeout(progressDebounceRef.current);
      progressDebounceRef.current = null;
    }
    setIsSubmittingOverlay(true);
    setConfirmSubmitModal(null);
    setCheatWarningModal(null);

    if (notifyMsg) {
      onShowNotification('info', notifyMsg);
    }

    // Merge disk localStorage draft + latest React state so zero answers can ever be lost
    let diskAnswers: Record<string, any> = {};
    try {
      const diskPkt = parseLocalDraftPacket(localStorage.getItem(draftStorageKey));
      if (diskPkt?.answers) {
        diskAnswers = diskPkt.answers;
      }
    } catch {
      // Ignore storage error
    }
    const finalAnswers: Record<string, any> = {
      ...diskAnswers,
      ...stateRef.current.jawaban
    };
    const packetHash = await sha256Hex(JSON.stringify(finalAnswers));

    const backendStatus: 'selesai' | 'kehabisan_waktu' =
      finishReason === 'kehabisan_waktu' ? 'kehabisan_waktu' : 'selesai';

    // CRITICAL: Lock complete submission packet in localStorage BEFORE any spread delay starts
    // so answers stay safe and auto-retry even if browser/screen closes during jitter.
    try {
      localStorage.setItem(
        `cbt_pending_submit_${siswa.NIS}`,
        JSON.stringify({
          NIS: siswa.NIS,
          mapelId: mapel.id,
          mapelNama: mapel.nama,
          status: backendStatus,
          finishReason,
          jawaban: finalAnswers,
          packetHash,
          draftStorageKey,
          queuedAt: Date.now()
        })
      );
    } catch {
      // Ignore storage quota error
    }

    // Best-effort non-blocking server draft sync if dirty & waiting spread delay (protects Exam Browser auto-clear cache)
    if (spreadDelayMs > 0 && dirtyRef.current && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      const syncBody = JSON.stringify({
        NIS: siswa.NIS,
        mapelId: mapel.id,
        sisaWaktuDetik: stateRef.current.sisaWaktu,
        jawaban: finalAnswers
      });
      apiFetch('/api/student/update-progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: syncBody,
        keepalive: syncBody.length < 60000,
        timeoutMs: 3500,
        retries: 0
      }).catch(() => {});
    }

    if (spreadDelayMs > 0) {
      await new Promise((r) => setTimeout(r, spreadDelayMs));
    }

    const result = await submitExamDirectFastPath(backendStatus, finalAnswers, packetHash);

    if (result.ok) {
      await clearStudentCachesAfterSubmit(siswa.NIS, draftStorageKey);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      onFinishExam(finishReason, result.score);
      return;
    }

    // Server busy (>4.8s) or offline: hand off to guaranteed background-sync banner (cbt_pending_submit remains locked)
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    onFinishExam('background_sync');
  };

  // Enter fullscreen on mount if enabled (record grace timestamp so browser dialog never triggers blur strike)
  useEffect(() => {
    if (layarPenuhAktif === false) return;
    lastFullscreenActionAtRef.current = Date.now();
    const enterFullscreen = async () => {
      try {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
          lastFullscreenActionAtRef.current = Date.now();
        }
      } catch {
        // Browsers/iframes may block auto-fullscreen without gesture
      }
    };
    enterFullscreen();
  }, [layarPenuhAktif]);

  // Warn before accidental browser refresh/close while exam is in progress
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isSubmittingRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Block context menu, copy-paste, print, and inspect shortcuts during active exam
  useEffect(() => {
    const preventAction = (e: Event) => {
      e.preventDefault();
      onShowNotification('info', 'Klik kanan, salin, tempel, dan potong dinonaktifkan selama ujian.');
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (isCtrl && (key === 'c' || key === 'v' || key === 'x' || key === 'p' || key === 's')) {
        e.preventDefault();
        onShowNotification('error', 'Tombol pintas dinonaktifkan selama ujian!');
        return;
      }

      if (e.key === 'PrintScreen' || e.keyCode === 44) {
        e.preventDefault();
        onShowNotification('error', 'Pengambilan tangkapan layar dilarang saat ujian!');
        return;
      }

      if (e.key === 'F12' || (isCtrl && e.shiftKey && (key === 'i' || key === 'j' || key === 'c'))) {
        e.preventDefault();
        onShowNotification('info', 'Akses inspeksi halaman dinonaktifkan!');
      }
    };

    window.addEventListener('contextmenu', preventAction);
    window.addEventListener('copy', preventAction);
    window.addEventListener('paste', preventAction);
    window.addEventListener('cut', preventAction);
    window.addEventListener('keydown', handleKeyDown);

    const style = document.createElement('style');
    style.id = 'exam-anti-cheat-styles';
    style.innerHTML = `
      body, html, #root {
        -webkit-user-select: none !important;
        -moz-user-select: none !important;
        -ms-user-select: none !important;
        user-select: none !important;
      }
      textarea, input {
        -webkit-user-select: text !important;
        user-select: text !important;
      }
    `;
    document.head.appendChild(style);

    return () => {
      window.removeEventListener('contextmenu', preventAction);
      window.removeEventListener('copy', preventAction);
      window.removeEventListener('paste', preventAction);
      window.removeEventListener('cut', preventAction);
      window.removeEventListener('keydown', handleKeyDown);
      const styleEl = document.getElementById('exam-anti-cheat-styles');
      if (styleEl) styleEl.remove();
    };
  }, []);

  // Real-Time WebSocket schedule-close listener + Countdown Timer + Periodic Progress Sync
  useEffect(() => {
    let wsCheckTimer: ReturnType<typeof setTimeout> | null = null;
    let wsSubmitTimer: ReturnType<typeof setTimeout> | null = null;

    const unsubWs = realtimeClient.subscribe((ev) => {
      if (ev.type === 'exam:closed' && ev.mapelId === mapel.id) {
        if (!wsSubmitTimer && !isSubmittingRef.current) {
          const spreadMs = getStaggeredSubmitDelayMs(7500);
          handleAutoSubmit(
            'schedule_closed',
            'Jadwal ujian telah ditutup/dinonaktifkan oleh pengawas. Jawaban yang sudah dikerjakan otomatis dikirim dan tetap dinilai!',
            spreadMs
          );
        }
      } else if (ev.type === 'db:mapel') {
        // Ignore updates for other subjects so 2,000 active students don't flood the server
        if (ev.mapelId && ev.mapelId !== mapel.id) return;
        if (ev.mapelId === mapel.id && ev.aktif === true) return;
        if (ev.mapelId === mapel.id && ev.aktif === false) {
          if (!wsSubmitTimer && !isSubmittingRef.current) {
            const spreadMs = getStaggeredSubmitDelayMs(7500);
            handleAutoSubmit(
              'schedule_closed',
              'Jadwal ujian berakhir. Jawaban Anda yang sudah terisi otomatis dikirim dan dinilai!',
              spreadMs
            );
          }
          return;
        }
        if (!wsCheckTimer && !isSubmittingRef.current) {
          const jitter = 600 + Math.floor(Math.random() * 4000);
          wsCheckTimer = setTimeout(async () => {
            wsCheckTimer = null;
            try {
              const res = await apiFetch(`/api/student/session/${siswa.NIS}`);
              if (res.ok) {
                const data = await res.json();
                if (!Array.isArray(data?.availableExams)) return;
                const isStillActive = data.availableExams.some((m: any) => m.id === mapel.id && m.aktif);
                if (!isStillActive) {
                  await handleAutoSubmit(
                    'schedule_closed',
                    'Jadwal ujian berakhir. Jawaban Anda yang sudah terisi otomatis dikirim dan dinilai!',
                    getStaggeredSubmitDelayMs(3500)
                  );
                }
              }
            } catch {
              // Ignore transient network check
            }
          }, jitter);
        }
      }
    });

    const timer = setInterval(() => {
      // Check if schedule end timestamp reached using server-synced clock
      if (mapel.autoJadwal === 'Otomatis' && mapel.jadwalSelesai) {
        const endMs = parseScheduleEndMs(mapel.jadwalSelesai);
        const syncedNowMs = Date.now() + serverOffsetMsRef.current;
        if (endMs && syncedNowMs >= endMs) {
          clearInterval(timer);
          const spreadMs = getStaggeredSubmitDelayMs(7500);
          handleAutoSubmit(
            'schedule_closed',
            'Batas waktu jadwal ujian telah berakhir. Jawaban Anda otomatis dikirim dan dinilai!',
            spreadMs
          );
          return;
        }
      }

      setSisaWaktu((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          const spreadMs = getStaggeredSubmitDelayMs(4500);
          handleAutoSubmit(
            'kehabisan_waktu',
            'Waktu pengerjaan telah habis! Jawaban yang sudah Anda kerjakan dikirim otomatis dan dinilai.',
            spreadMs
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    // Sync answers smoothly every ~30-40s (spread load with jitter + update sync indicator)
    const autoSave = setInterval(() => {
      flushProgressToServer(false);
    }, 30000 + Math.floor(Math.random() * 10000));

    return () => {
      unsubWs();
      clearInterval(timer);
      clearInterval(autoSave);
      if (wsCheckTimer) clearTimeout(wsCheckTimer);
      if (wsSubmitTimer) clearTimeout(wsSubmitTimer);
      if (progressDebounceRef.current) {
        clearTimeout(progressDebounceRef.current);
        progressDebounceRef.current = null;
      }
    };
  }, [mapel.id, mapel.autoJadwal, mapel.jadwalSelesai, siswa.NIS]);

  // STABILIZED ANTI-CHEAT / AUTO-SUBMIT ON SUSTAINED TAB EXIT (Prevents false triggers from dropdowns, camera picker, virtual keyboard, or fullscreen prompts)
  useEffect(() => {
    const shouldWatchTabExit = Boolean(autoSubmitExit) || antiKecuranganAktif !== false;
    if (!shouldWatchTabExit) return;

    let leaveConfirmTimer: ReturnType<typeof setTimeout> | null = null;

    const clearPendingLeave = () => {
      if (leaveConfirmTimer) {
        clearTimeout(leaveConfirmTimer);
        leaveConfirmTimer = null;
      }
    };

    const handleLeaveTrigger = async () => {
      if (isSubmittingRef.current || isUsingCameraRef.current) return;
      const now = Date.now();
      if (now - lastFullscreenActionAtRef.current < 4500) return;
      if (now - lastStrikeAtRef.current < 5000) return;
      lastStrikeAtRef.current = now;

      // Priority 1: If autoSubmitExit is enabled -> immediately submit earned answers and return to Identity portal
      if (autoSubmitExit) {
        await handleAutoSubmit(
          'auto_exit',
          'Anda keluar dari tab atau meminimalkan jendela ujian. Jawaban Anda dikirim otomatis dengan nilai yang diperoleh.'
        );
        return;
      }

      // Priority 2: Standard 3-strike anti-cheat monitoring
      if (antiKecuranganAktif === false) return;
      if (stateRef.current.cheatAttempts >= 3) return;

      const currentAttempts = stateRef.current.cheatAttempts;
      const newAttempts = currentAttempts + 1;
      setCheatAttempts(newAttempts);

      try {
        await apiFetch('/api/student/log-cheat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ NIS: siswa.NIS, mapelId: mapel.id })
        });
      } catch {
        // Ignore silent failure
      }

      if (newAttempts >= 3) {
        setCheatWarningModal({ isOpen: true, attempts: newAttempts, limitReached: true });
        onShowNotification('error', 'Batas pelanggaran keluar tab dilewati! Sesi ujian Anda telah dikunci.');

        try {
          await apiFetch('/api/student/trigger-cheat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              NIS: siswa.NIS,
              mapelId: mapel.id,
              jawaban: stateRef.current.jawaban
            })
          });
          await clearStudentCachesAfterSubmit(siswa.NIS, draftStorageKey);
        } catch {
          // Ignore silent failure
        }
      } else {
        setCheatWarningModal({ isOpen: true, attempts: newAttempts, limitReached: false });
        onShowNotification('error', `Peringatan! Anda terdeteksi keluar dari layar ujian (${newAttempts}/3).`);
      }
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        clearPendingLeave();
        return;
      }
      if (isSubmittingRef.current || isUsingCameraRef.current) return;
      if (Date.now() - lastFullscreenActionAtRef.current < 4500) return;

      clearPendingLeave();
      leaveConfirmTimer = setTimeout(() => {
        leaveConfirmTimer = null;
        if (document.hidden && !isSubmittingRef.current && !isUsingCameraRef.current) {
          handleLeaveTrigger();
        }
      }, 1800);
    };

    const onBlur = () => {
      if (window.self !== window.top) return;
      if (isSubmittingRef.current || isUsingCameraRef.current) return;
      if (Date.now() - lastFullscreenActionAtRef.current < 4500) return;

      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'SELECT' || activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

      clearPendingLeave();
      leaveConfirmTimer = setTimeout(() => {
        leaveConfirmTimer = null;
        if (!document.hasFocus() && !isSubmittingRef.current && !isUsingCameraRef.current) {
          handleLeaveTrigger();
        }
      }, 2500);
    };

    const onFocus = () => {
      clearPendingLeave();
    };

    window.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);

    return () => {
      clearPendingLeave();
      window.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [antiKecuranganAktif, autoSubmitExit]);

  const handleManualSubmit = () => {
    const unansweredCount = questions.filter((q) => !isQuestionAnswered(q)).length;
    let confirmMsg =
      'Apakah Anda yakin ingin mengakhiri ujian dan mengirimkan seluruh lembar jawaban Anda sekarang?';
    if (unansweredCount > 0) {
      confirmMsg = `Masih terdapat ${unansweredCount} butir soal yang belum terisi lengkap.\n\nApakah Anda tetap yakin ingin mengakhiri ujian dan menyerahkan jawaban sekarang?`;
    }
    setConfirmSubmitModal({ isOpen: true, message: confirmMsg });
  };

  const selectSingleOption = (ans: string) => {
    const updated = { ...jawaban, [activeQuestion.id]: ans };
    setJawaban(updated);
    syncProgressToServer(updated);
  };

  const toggleComplexOption = (option: string) => {
    let current: string[] = jawaban[activeQuestion.id] || [];
    if (!Array.isArray(current)) current = [];
    const updatedList = current.includes(option) ? current.filter((x) => x !== option) : [...current, option];
    const updated = { ...jawaban, [activeQuestion.id]: updatedList };
    setJawaban(updated);
    syncProgressToServer(updated);
  };

  const handlePGKategoriSelect = (statementId: string, val: 'Benar' | 'Salah') => {
    const current: Record<string, string> =
      jawaban[activeQuestion.id] && typeof jawaban[activeQuestion.id] === 'object' && !Array.isArray(jawaban[activeQuestion.id])
        ? jawaban[activeQuestion.id]
        : {};
    const updatedMap = { ...current, [statementId]: val };
    const updated = { ...jawaban, [activeQuestion.id]: updatedMap };
    setJawaban(updated);
    syncProgressToServer(updated);
  };

  const handleMatchingChange = (leftItem: string, chosenRightItem: string) => {
    const current: Record<string, string> = jawaban[activeQuestion.id] || {};
    const updatedPair = { ...current, [leftItem]: chosenRightItem };
    const updated = { ...jawaban, [activeQuestion.id]: updatedPair };
    setJawaban(updated);
    syncProgressToServer(updated);
  };

  const handleEssayChange = (val: string) => {
    const qId = activeQuestion.id;
    const prev = jawaban[qId];
    const nextVal =
      prev && typeof prev === 'object' && !Array.isArray(prev)
        ? { ...prev, text: val }
        : val;
    const updated = { ...jawaban, [qId]: nextVal };
    setJawaban(updated);
    syncProgressToServer(updated);
  };

  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  const startLiveCamera = async (facing: 'environment' | 'user') => {
    stopCameraStream();
    setCameraError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Browser atau koneksi saat ini tidak mendukung kamera langsung. Gunakan tombol "Pilih File / Kamera HP".');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false
      });
      cameraStreamRef.current = stream;
      if (cameraVideoRef.current) {
        cameraVideoRef.current.srcObject = stream;
        await cameraVideoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError('Izin kamera ditolak atau kamera tidak tersedia. Anda tetap dapat mengunggah foto melalui tombol "Pilih File / Kamera HP".');
    }
  };

  const openEssayCameraModal = () => {
    isUsingCameraRef.current = true;
    setCameraModalOpen(true);
    setTimeout(() => {
      startLiveCamera(cameraFacingMode);
    }, 80);
  };

  const closeEssayCameraModal = () => {
    stopCameraStream();
    setCameraModalOpen(false);
    setCameraError('');
    lastFullscreenActionAtRef.current = Date.now();
    setTimeout(() => {
      isUsingCameraRef.current = false;
    }, 600);
  };

  const saveCompressedEssayPhoto = async (soalId: string, dataUrl: string) => {
    setEssayLocalPreviews((prev) => ({ ...prev, [soalId]: dataUrl }));
    setEssayUploadingMap((prev) => ({ ...prev, [soalId]: true }));

    const currentText = getEssayText(stateRef.current.jawaban[soalId]);
    try {
      const res = await apiFetch('/api/student/essay-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          NIS: siswa.NIS,
          mapelId: mapel.id,
          soalId,
          imageData: dataUrl
        })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success && json?.imageUrl) {
        const updatedVal = {
          text: currentText,
          imageId: json.imageId,
          imageUrl: json.imageUrl,
          ...(json.storedInBucket ? {} : { imageData: dataUrl })
        };
        const nextAnswers = { ...stateRef.current.jawaban, [soalId]: updatedVal };
        setJawaban(nextAnswers);
        syncProgressToServer(nextAnswers);
        onShowNotification('success', 'Foto jawaban esai berhasil diunggah & tersimpan!');
        return;
      }
      throw new Error(json?.error || 'Upload gagal');
    } catch {
      // Offline/transient fallback: keep compressed data URL inside answer object so submit-exam delivers it
      const fallbackVal = {
        text: currentText,
        imageData: dataUrl
      };
      const nextAnswers = { ...stateRef.current.jawaban, [soalId]: fallbackVal };
      setJawaban(nextAnswers);
      syncProgressToServer(nextAnswers);
      onShowNotification('info', 'Foto jawaban disimpan di perangkat dan akan ikut terkirim saat submit.');
    } finally {
      setEssayUploadingMap((prev) => ({ ...prev, [soalId]: false }));
    }
  };

  const handleCaptureCameraFrame = async () => {
    const video = cameraVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      onShowNotification('error', 'Kamera belum siap. Tunggu sebentar lalu coba lagi.');
      return;
    }
    const maxDim = 1200;
    const ratio = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.max(1, Math.round(video.videoWidth * ratio));
    const h = Math.max(1, Math.round(video.videoHeight * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.74);
    const targetSoalId = activeQuestion.id;
    closeEssayCameraModal();
    await saveCompressedEssayPhoto(targetSoalId, dataUrl);
  };

  const handleEssayFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setTimeout(() => {
      lastFullscreenActionAtRef.current = Date.now();
      isUsingCameraRef.current = false;
    }, 800);
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onShowNotification('error', 'Pilih file gambar (JPG, PNG, atau WEBP).');
      return;
    }
    try {
      const targetSoalId = activeQuestion.id;
      const compressed = await compressImageFileToJpeg(file, 1200, 0.74);
      await saveCompressedEssayPhoto(targetSoalId, compressed);
    } catch {
      onShowNotification('error', 'Gagal memproses foto jawaban. Coba ambil ulang gambar.');
    } finally {
      if (essayGalleryInputRef.current) essayGalleryInputRef.current.value = '';
    }
  };

  const handleRemoveEssayPhoto = (soalId: string) => {
    const currentText = getEssayText(jawaban[soalId]);
    const nextAnswers = { ...jawaban, [soalId]: currentText };
    setJawaban(nextAnswers);
    setEssayLocalPreviews((prev) => {
      const copy = { ...prev };
      delete copy[soalId];
      return copy;
    });
    syncProgressToServer(nextAnswers);
    onShowNotification('info', 'Foto jawaban dihapus dari soal ini.');
  };

  const handleToggleDoubtful = () => {
    setRaguRagu((prev) => ({
      ...prev,
      [activeQuestion.id]: !prev[activeQuestion.id]
    }));
  };

  const formatTimer = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const pad = (num: number) => String(num).padStart(2, '0');
    return `${h > 0 ? pad(h) + ':' : ''}${pad(m)}:${pad(s)}`;
  };

  const isQuestionAnswered = (q: Soal): boolean => {
    const ans = jawaban[q.id];
    if (ans === undefined || ans === null) return false;
    if (typeof ans === 'string') return ans.trim() !== '';
    if (Array.isArray(ans)) return ans.length > 0;
    if (typeof ans === 'object') {
      if (q.tipe === 'essay') {
        return getEssayText(ans).trim() !== '' || Boolean(getEssayImageSrc(ans, essayLocalPreviews[q.id]));
      }
      if (q.tipe === 'pg_kategori' && q.opsiPGKategori && q.opsiPGKategori.length > 0) {
        return q.opsiPGKategori.every((stmt) => ans[stmt.id] === 'Benar' || ans[stmt.id] === 'Salah');
      }
      return Object.values(ans).filter((v) => v !== '').length > 0;
    }
    return false;
  };

  const answeredCount = questions.filter((q) => isQuestionAnswered(q)).length;
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;
  const isCriticalTime = sisaWaktu <= 60;
  const isWarningTime = sisaWaktu <= 300 && sisaWaktu > 60;

  const getTipeDisplay = (tipe: Soal['tipe']) => {
    switch (tipe) {
      case 'pg':
        return 'Pilihan Ganda';
      case 'pg_kompleks':
        return 'PG Kompleks (Multi Jawaban)';
      case 'pg_kategori':
        return 'PG Kategori (Benar / Salah)';
      case 'menjodohkan':
        return 'Menjodohkan';
      case 'essay':
        return 'Uraian / Esai';
      default:
        return tipe;
    }
  };

  const getNavButtonClass = (idx: number, q: Soal) => {
    const isActive = idx === currentIndex;
    const isDoubtful = !!raguRagu[q.id];
    const answered = isQuestionAnswered(q);

    let base =
      'w-10 h-10 font-bold rounded-xl text-xs flex items-center justify-center border transition-all tabular-nums cursor-pointer ';

    if (isActive) {
      base += 'ring-2 ring-slate-900 ring-offset-1 ';
    }

    if (isDoubtful) {
      base += 'bg-amber-500 border-amber-600 text-white hover:bg-amber-600';
    } else if (answered) {
      base += 'bg-blue-600 border-blue-700 text-white hover:bg-blue-700';
    } else {
      base += isActive
        ? 'bg-slate-100 border-slate-400 text-slate-900'
        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50';
    }

    return base;
  };

  const questionTextSizeClass =
    fontSize === 'sm'
      ? 'text-sm sm:text-base leading-relaxed'
      : fontSize === 'lg'
        ? 'text-lg sm:text-xl leading-relaxed'
        : 'text-base sm:text-[17px] leading-relaxed';

  if (!activeQuestion) {
    return (
      <div className="fixed inset-0 bg-slate-100 flex items-center justify-center p-6 z-40">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 max-w-sm w-full text-center space-y-3">
          <p className="text-sm font-bold text-slate-800">Soal belum siap ditampilkan.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer"
          >
            Muat Ulang Halaman
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-slate-100 flex flex-col z-40 overflow-hidden select-none">
      {/* Sleek Modern Exam Header */}
      <header className="bg-slate-900 border-b border-slate-800 text-white px-4 sm:px-6 py-3 flex justify-between items-center shrink-0 gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {logoSekolah ? (
            <img src={logoSekolah} alt="Logo" className="h-9 w-9 object-contain bg-white rounded-lg p-1 shrink-0" />
          ) : (
            <div className="h-9 w-9 bg-blue-600 text-white font-black rounded-lg flex items-center justify-center shrink-0 text-xs font-display">
              CBT
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold font-display tracking-tight truncate uppercase">
              {mapel.nama}
            </h1>
            <div className="flex items-center gap-2 text-[11px] text-slate-400 truncate">
              <span className="truncate">{namaSekolah || 'SMK NEGERI INDONESIA'}</span>
              {autoSubmitExit && (
                <span className="hidden md:inline text-amber-300 font-semibold">
                  · Auto-Submit Keluar Tab Aktif
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center Progress Indicator */}
        <div className="hidden xl:flex flex-col w-60 gap-1">
          <div className="flex justify-between text-[11px] font-semibold text-slate-300 tabular-nums">
            <span>Progres Pengerjaan</span>
            <span>
              {answeredCount}/{questions.length} Soal ({progressPct}%)
            </span>
          </div>
          <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Right Controls: Font Size + Daftar No Toggle + Countdown + Submit + Top-Right Student Identity */}
        <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap justify-end shrink-0">
          <div className="hidden lg:flex items-center bg-slate-800 border border-slate-700 rounded-lg p-0.5 text-[11px] font-bold">
            <Type className="w-3.5 h-3.5 text-slate-400 mx-1.5" />
            {(['sm', 'base', 'lg'] as const).map((sz, idx) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontSize(sz)}
                className={`px-2 py-1 rounded-md transition cursor-pointer ${
                  fontSize === sz ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
                title={`Ukuran huruf ${sz === 'sm' ? 'Kecil' : sz === 'lg' ? 'Besar' : 'Normal'}`}
              >
                {idx === 0 ? 'A-' : idx === 1 ? 'A' : 'A+'}
              </button>
            ))}
          </div>

          <button
            id="btn-toggle-daftar-no"
            type="button"
            onClick={() => setShowDaftarNo((prev) => !prev)}
            className={`flex items-center gap-1.5 border px-3 py-2 rounded-lg text-xs font-bold transition cursor-pointer tabular-nums whitespace-nowrap ${
              showDaftarNo
                ? 'bg-blue-600 border-blue-500 text-white shadow-xs'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
            }`}
            title="Klik untuk menampilkan atau menyembunyikan daftar nomor soal"
          >
            <Grid className="w-4 h-4 shrink-0" />
            <span>Daftar No</span>
            <span className="hidden sm:inline text-[10px] font-mono opacity-85">
              ({answeredCount}/{questions.length})
            </span>
          </button>

          <div
            className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-lg font-mono font-bold text-xs sm:text-sm border tabular-nums transition-colors ${
              isCriticalTime
                ? 'bg-red-600 border-red-500 text-white'
                : isWarningTime
                  ? 'bg-amber-600 border-amber-500 text-white'
                  : 'bg-slate-800 border-slate-700 text-emerald-400'
            }`}
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>{formatTimer(sisaWaktu)}</span>
          </div>

          <button
            id="btn-manual-submit"
            onClick={handleManualSubmit}
            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm px-3 sm:px-4 py-2 rounded-lg shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Serahkan</span>
            <span className="sm:hidden">Kirim</span>
          </button>

          {/* Top-Right Student Identity Badge (Nama, NIS, Kelas) */}
          <div
            id="student-header-identity"
            className="bg-slate-800/95 border border-slate-700 rounded-lg px-3 py-1.5 text-right max-w-[210px] shrink-0"
          >
            <span className="block text-xs font-bold text-white truncate leading-tight">
              {siswa.nama}
            </span>
            <span className="block text-[10px] font-mono text-blue-300 truncate mt-0.5 tabular-nums">
              {siswa.NIS} · {siswa.kelas}
            </span>
          </div>
        </div>
      </header>

      {/* Real-Time Sync Status & AES-256 Encryption Security Bar */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2 shrink-0">
        <div className="max-w-[1440px] w-full mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span
              className={`inline-flex items-center gap-1.5 font-bold px-2.5 py-1 rounded-lg border ${
                encryptionActive
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{encryptionActive ? 'Enkripsi AES-256-GCM Aktif' : 'Cadangan Lokal Terproteksi'}</span>
            </span>

            <span className="hidden sm:inline text-slate-400">|</span>

            <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
              Draft Lokal Aman: <strong className="text-slate-900">{answeredCount}/{questions.length}</strong> Soal
            </span>
          </div>

          <div className="flex items-center gap-2">
            {syncStatus === 'synced' && (
              <span
                id="sync-status-indicator"
                className="inline-flex items-center gap-1.5 font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg"
              >
                <Cloud className="w-3.5 h-3.5 shrink-0" />
                <span>Tersinkron ke Server</span>
                {lastSyncedAt && <span className="hidden md:inline text-[10px] font-mono text-emerald-600">({lastSyncedAt})</span>}
              </span>
            )}

            {syncStatus === 'syncing' && (
              <span
                id="sync-status-indicator"
                className="inline-flex items-center gap-1.5 font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
                <span>Menyinkronkan Data...</span>
              </span>
            )}

            {(syncStatus === 'local_only' || syncStatus === 'offline') && (
              <div className="flex items-center gap-1.5">
                <span
                  id="sync-status-indicator"
                  className={`inline-flex items-center gap-1.5 font-bold px-2.5 py-1 rounded-lg border ${
                    syncStatus === 'offline'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {syncStatus === 'offline' ? (
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <CloudOff className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {syncStatus === 'offline'
                      ? 'Offline — Tersimpan Aman di Lokal'
                      : 'Tersimpan di Lokal (Menunggu Koneksi)'}
                  </span>
                </span>
                <button
                  id="btn-retry-sync"
                  type="button"
                  onClick={() => flushProgressToServer(false)}
                  className="inline-flex items-center gap-1 bg-slate-900 hover:bg-slate-800 text-white font-bold px-2.5 py-1 rounded-lg transition cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Sinkronkan</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <main className="flex-1 flex overflow-hidden p-3 sm:p-5 gap-5 max-w-[1440px] w-full mx-auto">
        {/* Left: Question Stage */}
        <div className="flex-1 flex flex-col overflow-hidden bg-white rounded-2xl border border-slate-200 shadow-xs">
          {/* Question Top Bar */}
          <div className="bg-slate-50/80 border-b border-slate-200 px-5 py-3 flex flex-wrap justify-between items-center gap-2 shrink-0">
            <div className="flex items-center gap-3 tabular-nums">
              <span className="text-xs sm:text-sm font-bold text-slate-800">
                Soal <strong className="text-blue-600 font-display text-base">{safeIndex + 1}</strong> /{' '}
                {questions.length}
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-xs font-semibold text-slate-600">{getTipeDisplay(activeQuestion.tipe)}</span>
            </div>

            <div className="flex items-center gap-3 text-xs font-semibold text-slate-500 tabular-nums">
              <span>Bobot {activeQuestion.bobot} poin</span>
              {autoSubmitExit ? (
                <span className="hidden sm:inline-flex items-center gap-1 text-amber-700">
                  <Shield className="w-3.5 h-3.5" />
                  Keluar Tab = Auto-Submit
                </span>
              ) : (
                antiKecuranganAktif !== false && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-slate-600">
                    <Shield className="w-3.5 h-3.5 text-blue-600" />
                    Pengawasan Aktif
                  </span>
                )
              )}
            </div>
          </div>

          {/* Question Body & Options Scrollable Area */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-8 space-y-6">
            {activeQuestion.image && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 inline-block max-w-xl overflow-hidden">
                <img
                  src={activeQuestion.image}
                  alt={`Ilustrasi Soal ${safeIndex + 1}`}
                  className="max-h-72 object-contain rounded-lg"
                />
              </div>
            )}

            <MathContent
              text={activeQuestion.pertanyaan}
              allowHtml={true}
              preserveNewlines={true}
              className={`font-medium text-slate-900 font-sans ${questionTextSizeClass}`}
            />

            <hr className="border-slate-100" />

            <div className="space-y-3">
              {/* Type: Single Choice (PG) */}
              {activeQuestion.tipe === 'pg' && activeQuestion.opsiPG && (
                <div className="grid grid-cols-1 gap-2.5">
                  {activeQuestion.opsiPG.map((option, idx) => {
                    const isSelected = jawaban[activeQuestion.id] === option;
                    const letter = String.fromCharCode(65 + idx);
                    return (
                      <button
                        id={`btn-cbt-option-${idx}`}
                        key={idx}
                        type="button"
                        onClick={() => selectSingleOption(option)}
                        className={`w-full text-left p-4 rounded-xl border text-sm font-medium transition-all flex items-center gap-3.5 cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50/90 border-blue-600 text-blue-950 ring-1 ring-blue-600 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg font-mono font-bold text-xs shrink-0 flex items-center justify-center border transition ${
                            isSelected
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          {letter}
                        </div>
                        <MathContent text={option} inline allowHtml={false} className="flex-1 text-left" />
                        {isSelected && <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Type: Multiple Choice (PG Kompleks) */}
              {activeQuestion.tipe === 'pg_kompleks' && activeQuestion.opsiPGKompleks && (
                <div className="space-y-2.5">
                  <span className="block text-xs font-semibold text-slate-500">
                    Pilih lebih dari satu jawaban yang benar:
                  </span>
                  <div className="grid grid-cols-1 gap-2.5">
                    {activeQuestion.opsiPGKompleks.map((option, idx) => {
                      const isChecked =
                        Array.isArray(jawaban[activeQuestion.id]) && jawaban[activeQuestion.id].includes(option);
                      return (
                        <button
                          id={`btn-cbt-complex-${idx}`}
                          key={idx}
                          type="button"
                          onClick={() => toggleComplexOption(option)}
                          className={`w-full text-left p-4 rounded-xl border text-sm font-medium transition-all flex items-center gap-3.5 cursor-pointer ${
                            isChecked
                              ? 'bg-blue-50/90 border-blue-600 text-blue-950 ring-1 ring-blue-600'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-md border shrink-0 flex items-center justify-center ${
                              isChecked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'
                            }`}
                          >
                            {isChecked && <Check className="w-3.5 h-3.5" />}
                          </div>
                          <MathContent text={option} inline allowHtml={false} className="flex-1 text-left" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Type: PG Kategori (Benar / Salah) */}
              {activeQuestion.tipe === 'pg_kategori' && activeQuestion.opsiPGKategori && (
                <div className="space-y-3">
                  <span className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Tentukan nilai Benar atau Salah untuk setiap pernyataan berikut:
                  </span>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="p-3.5 text-xs font-bold uppercase text-slate-500 w-12 text-center">No</th>
                          <th className="p-3.5 text-xs font-bold uppercase text-slate-500">Pernyataan</th>
                          <th className="p-3.5 text-xs font-bold uppercase text-emerald-700 text-center w-28">Benar</th>
                          <th className="p-3.5 text-xs font-bold uppercase text-red-700 text-center w-28">Salah</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeQuestion.opsiPGKategori.map((stmt, idx) => {
                          const currentMap =
                            jawaban[activeQuestion.id] && typeof jawaban[activeQuestion.id] === 'object'
                              ? jawaban[activeQuestion.id]
                              : {};
                          const chosen = currentMap[stmt.id];

                          return (
                            <tr key={stmt.id} className="bg-white hover:bg-slate-50/50 transition">
                              <td className="p-3.5 text-xs font-mono font-bold text-slate-400 text-center tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="p-3.5 text-sm font-medium text-slate-800 leading-relaxed">
                                <MathContent text={stmt.pernyataan} inline allowHtml={false} />
                              </td>
                              <td className="p-3.5 text-center">
                                <button
                                  id={`btn-pgcat-${stmt.id}-benar`}
                                  type="button"
                                  onClick={() => handlePGKategoriSelect(stmt.id, 'Benar')}
                                  className={`w-full py-2 px-3 rounded-lg text-xs font-bold border transition cursor-pointer ${
                                    chosen === 'Benar'
                                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50 hover:border-emerald-300'
                                  }`}
                                >
                                  Benar
                                </button>
                              </td>
                              <td className="p-3.5 text-center">
                                <button
                                  id={`btn-pgcat-${stmt.id}-salah`}
                                  type="button"
                                  onClick={() => handlePGKategoriSelect(stmt.id, 'Salah')}
                                  className={`w-full py-2 px-3 rounded-lg text-xs font-bold border transition cursor-pointer ${
                                    chosen === 'Salah'
                                      ? 'bg-red-600 text-white border-red-600 shadow-xs'
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-red-50 hover:border-red-300'
                                  }`}
                                >
                                  Salah
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Type: Menjodohkan */}
              {activeQuestion.tipe === 'menjodohkan' && activeQuestion.opsiMenjodohkan && (
                <div className="space-y-3">
                  <span className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Pasangkan setiap pernyataan di sisi kiri dengan pilihan jawaban di sisi kanan:
                  </span>

                  {/* Visual KaTeX Reference Cards for Right Options */}
                  <div className="max-w-2xl bg-blue-50/60 border border-blue-100 rounded-xl p-3.5 space-y-2">
                    <span className="block text-[11px] font-bold uppercase text-blue-800">
                      Daftar Pilihan Jawaban (Kolom Kanan):
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {activeQuestion.opsiMenjodohkan.kanan.map((rightItem, rIdx) => (
                        <div
                          key={rIdx}
                          className="flex items-center gap-2 bg-white border border-blue-200/80 rounded-lg px-2.5 py-2 text-xs text-slate-800"
                        >
                          <span className="w-6 h-6 rounded-md bg-blue-100 text-blue-800 font-mono font-bold flex items-center justify-center shrink-0">
                            {String.fromCharCode(65 + rIdx)}
                          </span>
                          <MathContent text={rightItem} inline allowHtml={false} className="flex-1" />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3 max-w-2xl bg-slate-50 p-4 rounded-xl border border-slate-200">
                    {activeQuestion.opsiMenjodohkan.kiri.map((leftItem, idx) => {
                      const selectedRight = (jawaban[activeQuestion.id] || {})[leftItem] || '';
                      return (
                        <div key={idx} className="flex flex-col sm:flex-row items-start sm:items-center gap-3 bg-white p-3 rounded-lg border border-slate-200">
                          <div className="flex-1 flex items-center gap-2 min-w-0 w-full">
                            <span className="text-xs font-mono font-bold text-slate-400 shrink-0">{idx + 1}.</span>
                            <MathContent text={leftItem} inline allowHtml={false} className="flex-1 text-sm font-semibold text-slate-800" />
                          </div>
                          <span className="hidden sm:block text-slate-400 font-bold shrink-0">⇄</span>
                          <select
                            id={`matching-pair-select-${idx}`}
                            value={selectedRight}
                            onChange={(e) => handleMatchingChange(leftItem, e.target.value)}
                            className="w-full sm:w-64 bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 cursor-pointer shrink-0"
                          >
                            <option value="">-- Pilih Pasangan --</option>
                            {activeQuestion.opsiMenjodohkan!.kanan.map((rightItem, rIdx) => (
                              <option key={rIdx} value={rightItem}>
                                {String.fromCharCode(65 + rIdx)}. {toPlainReadableMath(rightItem)}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Type: Essay (Text + Camera Photo Upload) */}
              {activeQuestion.tipe === 'essay' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <span className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                      Tuliskan jawaban uraian Anda secara jelas dan lengkap:
                    </span>
                    <textarea
                      id="essay-textarea-student"
                      rows={5}
                      value={getEssayText(jawaban[activeQuestion.id])}
                      onChange={(e) => handleEssayChange(e.target.value)}
                      placeholder="Ketik jawaban esai Anda di sini (atau unggah foto lembar jawaban tulisan tangan di bawah)..."
                      className="w-full p-4 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-600 text-sm font-medium leading-relaxed bg-slate-50/40"
                    />
                  </div>

                  {/* Camera / Photo Upload Panel */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold text-slate-800 block">
                          Foto Lembar Jawaban Esai (Kamera / Galeri)
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Gunakan kamera untuk memotret jawaban hitungan, gambar, atau tulisan tangan Anda.
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          id="btn-essay-open-camera"
                          type="button"
                          disabled={!!essayUploadingMap[activeQuestion.id]}
                          onClick={openEssayCameraModal}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
                        >
                          <Camera className="w-4 h-4" />
                          <span>Buka Kamera</span>
                        </button>

                        <button
                          id="btn-essay-pick-file"
                          type="button"
                          disabled={!!essayUploadingMap[activeQuestion.id]}
                          onClick={() => {
                            isUsingCameraRef.current = true;
                            setTimeout(() => {
                              if (!essayGalleryInputRef.current?.files?.length) {
                                // Safety reset if user cancels picker without firing change
                                setTimeout(() => {
                                  if (!cameraModalOpen) isUsingCameraRef.current = false;
                                }, 15000);
                              }
                            }, 500);
                            essayGalleryInputRef.current?.click();
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 border border-slate-300 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                        >
                          <ImageIcon className="w-4 h-4 text-emerald-600" />
                          <span>Pilih File / Kamera HP</span>
                        </button>
                        <input
                          ref={essayGalleryInputRef}
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handleEssayFileSelected}
                          className="hidden"
                        />
                      </div>
                    </div>

                    {essayUploadingMap[activeQuestion.id] && (
                      <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-2 rounded-lg">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>Mengompres dan mengunggah foto jawaban...</span>
                      </div>
                    )}

                    {(() => {
                      const imgSrc = getEssayImageSrc(
                        jawaban[activeQuestion.id],
                        essayLocalPreviews[activeQuestion.id]
                      );
                      if (!imgSrc) return null;
                      return (
                        <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setZoomPhotoSrc(imgSrc)}
                            className="w-32 h-24 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden shrink-0 cursor-pointer relative group"
                            title="Klik untuk memperbesar foto"
                          >
                            <img src={imgSrc} alt="Foto jawaban esai" className="w-full h-full object-cover" />
                            <span className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition text-white">
                              <ZoomIn className="w-5 h-5" />
                            </span>
                          </button>
                          <div className="flex-1 space-y-1">
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                              <CheckCircle2 className="w-4 h-4" />
                              Foto Jawaban Terlampir
                            </span>
                            <p className="text-[11px] text-slate-500">
                              Foto jawaban ini akan dikirim ke guru/admin saat ujian diserahkan.
                            </p>
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setZoomPhotoSrc(imgSrc)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                              >
                                <ZoomIn className="w-3.5 h-3.5" />
                                <span>Lihat Penuh</span>
                              </button>
                              <span className="text-slate-300">|</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveEssayPhoto(activeQuestion.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:text-red-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus Foto</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Control Strip (Swapped: Left = Ragu-ragu, Center = Back/Sebelumnya, Right = Selanjutnya) */}
          <div className="bg-slate-50 border-t border-slate-200 px-4 sm:px-6 py-3.5 flex justify-between items-center gap-2 shrink-0">
            <label
              className={`flex items-center gap-2 cursor-pointer select-none border font-bold text-xs px-4 py-2.5 rounded-xl transition whitespace-nowrap ${
                raguRagu[activeQuestion.id]
                  ? 'border-amber-500 bg-amber-500 text-white'
                  : 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800'
              }`}
            >
              <input
                id="cbt-doubtful-checkbox"
                type="checkbox"
                checked={!!raguRagu[activeQuestion.id]}
                onChange={handleToggleDoubtful}
                className="sr-only"
              />
              <Flag className="w-3.5 h-3.5" />
              <span>Ragu-ragu</span>
            </label>

            <button
              id="btn-cbt-prev"
              type="button"
              onClick={() => setCurrentIndex(Math.max(0, safeIndex - 1))}
              disabled={safeIndex === 0}
              className="flex items-center gap-1.5 bg-white hover:bg-slate-100 disabled:opacity-45 disabled:hover:bg-white text-slate-700 border border-slate-200 px-4 py-2.5 rounded-xl font-semibold text-xs transition cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Sebelumnya</span>
            </button>

            <button
              id="btn-cbt-next"
              type="button"
              onClick={() => {
                if (safeIndex < questions.length - 1) {
                  setCurrentIndex(safeIndex + 1);
                } else {
                  handleManualSubmit();
                }
              }}
              className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl font-bold text-xs shadow-xs transition cursor-pointer whitespace-nowrap"
            >
              <span>{safeIndex === questions.length - 1 ? 'Selesai Ujian' : 'Selanjutnya'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Desktop Collapsible Question Grid (Shown/Hidden via Top-Right "Daftar No" Button) */}
        {showDaftarNo && (
          <aside className="w-72 hidden md:flex flex-col gap-4 shrink-0 h-full overflow-hidden">
            <div className="flex-1 bg-white rounded-2xl border border-slate-200 p-4 flex flex-col overflow-hidden shadow-sm">
              <div className="flex justify-between items-center pb-2.5 border-b border-slate-100 shrink-0 mb-3">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Daftar Nomor Soal</span>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-emerald-700 tabular-nums">
                    {answeredCount}/{questions.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowDaftarNo(false)}
                    className="p-1 rounded-md hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
                    title="Tutup Daftar Nomor"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto grid grid-cols-5 gap-2 pr-1 content-start">
                {questions.map((q, idx) => (
                  <button
                    id={`nav-btn-${idx}`}
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={getNavButtonClass(idx, q)}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>

              <div className="shrink-0 pt-3 mt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-[10px] font-semibold text-slate-500">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-blue-600 shrink-0"></span>
                  <span>Isi</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-amber-500 shrink-0"></span>
                  <span>Ragu</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-white border border-slate-300 shrink-0"></span>
                  <span>Kosong</span>
                </div>
              </div>
            </div>
          </aside>
        )}
      </main>

      {/* Mobile Collapsible Question Navigator Drawer */}
      {showDaftarNo && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-50 flex justify-end md:hidden">
          <div className="bg-white w-80 max-w-full h-full p-5 flex flex-col justify-between shadow-2xl">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900 font-display">Daftar Nomor Soal</h3>
                <p className="text-xs text-slate-500 tabular-nums">
                  Terjawab {answeredCount} dari {questions.length} soal
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDaftarNo(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-5 gap-2.5 py-4 content-start">
              {questions.map((q, idx) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    setCurrentIndex(idx);
                    setShowDaftarNo(false);
                  }}
                  className={getNavButtonClass(idx, q)}
                >
                  {idx + 1}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setShowDaftarNo(false);
                handleManualSubmit();
              }}
              className="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-xs cursor-pointer"
            >
              Serahkan Jawaban
            </button>
          </div>
        </div>
      )}

      {/* Confirm Manual Submit Modal */}
      {confirmSubmitModal && (
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 z-[9999]">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden text-left">
            <div className="p-6 space-y-3">
              <h3 className="text-sm font-black text-slate-900 font-display flex items-center gap-2">
                <Shield className="w-4 h-4 text-blue-600 shrink-0" />
                <span>Konfirmasi Selesaikan Ujian</span>
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line font-semibold">
                {confirmSubmitModal.message}
              </p>
            </div>
            <div className="bg-slate-50 px-6 py-3.5 flex justify-end gap-2.5 border-t border-slate-100">
              <button
                id="student-submit-cancel"
                type="button"
                onClick={() => setConfirmSubmitModal(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Lanjutkan Ujian
              </button>
              <button
                id="student-submit-confirm"
                type="button"
                onClick={async () => {
                  const spreadMs = getStaggeredSubmitDelayMs(0);
                  await handleAutoSubmit(
                    'selesai',
                    spreadMs > 0 ? 'Mengumpulkan jawaban secara bertahap agar server tetap ringan...' : undefined,
                    spreadMs
                  );
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition shadow-xs cursor-pointer"
              >
                Ya, Kumpulkan Sekarang
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Anti-Cheat Modal (when autoSubmitExit is OFF) */}
      {cheatWarningModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 z-[10000]">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden text-left">
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                {cheatWarningModal.limitReached ? (
                  <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center text-red-600 shrink-0">
                    <AlertOctagon className="w-6 h-6" />
                  </div>
                ) : (
                  <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 shrink-0">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                )}
                <div>
                  <h3 className="text-sm font-black text-slate-900 font-display">
                    {cheatWarningModal.limitReached ? 'Ujian Anda Dikunci!' : 'Peringatan Pelanggaran!'}
                  </h3>
                  <p className="text-xs text-slate-500">Sistem Keamanan CBT</p>
                </div>
              </div>

              <div className="space-y-2 bg-slate-50 p-4 rounded-xl border border-slate-100 text-xs text-slate-700 leading-relaxed">
                {cheatWarningModal.limitReached ? (
                  <p className="font-bold text-red-600">
                    Anda melebihi batas meninggalkan layar ujian (3 kali). Sesi ujian dikunci otomatis. Hubungi pengawas untuk reset.
                  </p>
                ) : (
                  <>
                    <p className="font-bold text-slate-800">
                      Anda terdeteksi meninggalkan layar ujian (pindah tab, minimize, atau membuka aplikasi lain).
                    </p>
                    <p className="font-semibold text-amber-600 tabular-nums">
                      Pelanggaran: {cheatWarningModal.attempts} / 3 Kali
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="bg-slate-50 px-6 py-3.5 flex justify-end gap-2.5 border-t border-slate-100">
              <button
                id="btn-close-cheat-modal"
                type="button"
                onClick={() => {
                  if (cheatWarningModal.limitReached) {
                    if (document.exitFullscreen) {
                      document.exitFullscreen().catch(() => {});
                    }
                    onFinishExam('curang');
                  } else {
                    lastFullscreenActionAtRef.current = Date.now();
                    setCheatWarningModal(null);
                    if (layarPenuhAktif !== false && document.documentElement.requestFullscreen) {
                      document.documentElement.requestFullscreen().catch(() => {});
                    }
                  }
                }}
                className={`px-5 py-2.5 text-xs font-bold rounded-lg transition shadow-xs cursor-pointer ${
                  cheatWarningModal.limitReached
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-amber-500 hover:bg-amber-600 text-white'
                }`}
              >
                {cheatWarningModal.limitReached ? 'Tutup & Kembali' : 'Mengerti & Lanjutkan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Camera Capture Modal for Essay */}
      {cameraModalOpen && (
        <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4 z-[10002]">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-blue-400" />
                <h4 className="text-sm font-bold font-display">Ambil Foto Jawaban Esai</h4>
              </div>
              <button
                type="button"
                onClick={closeEssayCameraModal}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 bg-slate-950">
              {cameraError ? (
                <div className="p-6 text-center text-xs text-amber-200 bg-slate-900 rounded-xl border border-slate-800 space-y-3">
                  <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
                  <p className="leading-relaxed">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      closeEssayCameraModal();
                      isUsingCameraRef.current = true;
                      essayGalleryInputRef.current?.click();
                    }}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs cursor-pointer"
                  >
                    Buka Pemilih File / Kamera HP
                  </button>
                </div>
              ) : (
                <div className="rounded-xl overflow-hidden bg-black aspect-[4/3] flex items-center justify-center">
                  <video ref={cameraVideoRef} autoPlay playsInline muted className="w-full h-full object-contain" />
                </div>
              )}
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = cameraFacingMode === 'environment' ? 'user' : 'environment';
                  setCameraFacingMode(next);
                  startLiveCamera(next);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Balik Kamera</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeEssayCameraModal}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                {!cameraError && (
                  <button
                    id="btn-capture-essay-photo"
                    type="button"
                    onClick={handleCaptureCameraFrame}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Jepret & Simpan</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {zoomPhotoSrc && (
        <div
          onClick={() => setZoomPhotoSrc(null)}
          className="fixed inset-0 bg-slate-950/90 flex items-center justify-center p-4 z-[10003] cursor-pointer"
        >
          <div onClick={(e) => e.stopPropagation()} className="relative max-w-4xl max-h-[90vh] bg-white rounded-2xl p-2 shadow-2xl">
            <button
              type="button"
              onClick={() => setZoomPhotoSrc(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={zoomPhotoSrc} alt="Pratinjau foto jawaban" className="max-h-[82vh] max-w-full object-contain rounded-xl" />
          </div>
        </div>
      )}

      {/* Submitting Progress Overlay */}
      {isSubmittingOverlay && (
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 z-[10001]">
          <div className="bg-white rounded-2xl px-8 py-6 max-w-sm w-full text-center shadow-2xl space-y-3 border border-slate-200">
            <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <h4 className="text-sm font-bold text-slate-900 font-display">Menyimpan &amp; Menilai Jawaban...</h4>
            <p className="text-xs font-semibold text-amber-700 leading-relaxed">
              Proses menyimpan ke server — DILARANG menutup aplikasi sebelum muncul tanda Ujian Berhasil Diserahkan.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
