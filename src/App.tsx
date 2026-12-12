/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import {
  LogOut,
  User,
  BookOpen,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  Settings as SettingsIcon,
  Plus,
  Activity,
  ArrowRight,
  Home,
  Users,
  Layers,
  FileSpreadsheet,
  Grid,
  Lock,
  UserCheck,
  AlertOctagon,
  ClipboardList,
  Clock,
  GraduationCap,
  ShieldCheck,
  Award,
  Eye,
  EyeOff,
  Sparkles,
  Menu,
  X
} from 'lucide-react';

// Type definitions
import { Siswa, MataPelajaran, Soal, Pengaturan } from './types';
import { apiFetch, setMemoryAuthToken } from './utils/api';
import { fetchMasterTingkat, subscribeTingkatUpdates } from './utils/tingkat';
import { realtimeClient } from './utils/realtime';

// Lightweight core notification UI (needed on login screen)
import { NotificationContainer, NotificationMsg, NotificationType } from './components/Notification';
import type { ExamFinishReason } from './components/StudentCBT';

// Lazy-loaded heavy modules (kept out of the initial login bundle for fast Exambro boot)
const DashboardAnalytics = lazy(() =>
  import('./components/DashboardAnalytics').then((m) => ({ default: m.DashboardAnalytics }))
);
const AdminSiswa = lazy(() => import('./components/AdminSiswa').then((m) => ({ default: m.AdminSiswa })));
const AdminTingkat = lazy(() => import('./components/AdminTingkat').then((m) => ({ default: m.AdminTingkat })));
const AdminMapel = lazy(() => import('./components/AdminMapel').then((m) => ({ default: m.AdminMapel })));
const AdminInputSoal = lazy(() => import('./components/AdminInputSoal').then((m) => ({ default: m.AdminInputSoal })));
const AdminAiSoal = lazy(() => import('./components/AdminAiSoal').then((m) => ({ default: m.AdminAiSoal })));
const AdminBankSoal = lazy(() => import('./components/AdminBankSoal').then((m) => ({ default: m.AdminBankSoal })));
const AdminHasilUjian = lazy(() => import('./components/AdminHasilUjian').then((m) => ({ default: m.AdminHasilUjian })));
const AdminSusulan = lazy(() => import('./components/AdminSusulan').then((m) => ({ default: m.AdminSusulan })));
const AdminPengaturan = lazy(() =>
  import('./components/AdminPengaturan').then((m) => ({ default: m.AdminPengaturan }))
);
const StudentCBT = lazy(() => import('./components/StudentCBT').then((m) => ({ default: m.StudentCBT })));

const PUBLIC_BRANDING_CACHE_KEY = 'cbt_public_branding_v1';
const SESSION_HINT_KEY = 'cbt_session_hint_v1';

function readSessionHint(): 'yes' | 'no' | 'unknown' {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === '1' ? 'yes' : 'no';
  } catch {
    return 'unknown';
  }
}

function writeSessionHint(active: boolean) {
  try {
    if (active) {
      localStorage.setItem(SESSION_HINT_KEY, '1');
    } else {
      localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage restriction
  }
}

const DEFAULT_BRANDING: Pengaturan = {
  namaSekolah: 'SMK NEGERI INDONESIA',
  judulKegiatan: 'ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT',
  logoSekolah: '',
  antiKecuranganAktif: true,
  layarPenuhAktif: true,
  tampilNilai: false,
  autoSubmitExit: false
};

function readCachedPublicBranding(): Pengaturan {
  try {
    const raw = localStorage.getItem(PUBLIC_BRANDING_CACHE_KEY);
    if (!raw) return DEFAULT_BRANDING;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.namaSekolah === 'string') {
      return { ...DEFAULT_BRANDING, ...parsed };
    }
  } catch {
    // Ignore storage error
  }
  return DEFAULT_BRANDING;
}

function writeCachedPublicBranding(cfg: Pengaturan) {
  try {
    localStorage.setItem(PUBLIC_BRANDING_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota / restriction
  }
}

function clearStudentLocalCaches(nis?: string) {
  try {
    const keys = Object.keys(localStorage);
    for (const k of keys) {
      if (
        (nis && (k.startsWith(`cbt_draft_${nis}_`) || k === `cbt_pending_submit_${nis}` || k.startsWith(`cbt_cache_${nis}`))) ||
        k.startsWith('cbt_exam_cache_')
      ) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage restriction
  }
  try {
    const sKeys = Object.keys(sessionStorage);
    for (const k of sKeys) {
      if (k.startsWith('cbt_')) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore sessionStorage error
  }
  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      window.caches.keys().then((names) => {
        names.forEach((name) => {
          if (name.toLowerCase().includes('cbt') || name.toLowerCase().includes('student')) {
            window.caches.delete(name).catch(() => {});
          }
        });
      }).catch(() => {});
    }
  } catch {
    // Ignore Cache API error
  }
}

function formatStudentScheduleWIB(dtStr?: string): string {
  if (!dtStr) return '-';
  const normalized = dtStr.length === 16 ? `${dtStr}:00+07:00` : dtStr;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dtStr;
  return (
    parsed.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    }) + ' WIB'
  );
}

const LOGIN_QUEUE_STORAGE_KEY = 'cbt_login_queue_v2';

interface LoginQueueState {
  queueToken: string;
  targetUnlockLocalMs: number;
  totalWaitSeconds: number;
  remainingSeconds: number;
  position: number;
  username: string;
}

export default function App() {
  // In-memory auth session state (restored via HttpOnly cookie on /api/auth/me when session hint exists)
  const [authReady, setAuthReady] = useState(() => readSessionHint() !== 'yes');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<any | null>(null);
  const [currentView, setCurrentView] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('cbt_current_view') || 'dashboard';
      return saved === 'monitoring' ? 'dashboard' : saved;
    } catch {
      return 'dashboard';
    }
  });
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [pendingFilterTingkat, setPendingFilterTingkat] = useState<{ view: string; tingkat: string } | null>(null);

  // Active student exam states (in-memory only; server persists progress)
  const [activeExamSubject, setActiveExamSubject] = useState<MataPelajaran | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<Soal[]>([]);
  const [activeExamSession, setActiveExamSession] = useState<{
    sisaWaktuDetik?: number;
    jawaban?: Record<string, any>;
    cheatAttempts?: number;
    isNewSession?: boolean;
    serverTimeIso?: string;
  } | null>(null);
  const [examEndInfo, setExamEndInfo] = useState<{ status: ExamFinishReason; score?: number } | null>(null);
  const [pendingSubmitMapelId, setPendingSubmitMapelId] = useState<string | null>(null);
  const [pendingSyncNowLoading, setPendingSyncNowLoading] = useState(false);
  const pendingFlushInFlightRef = useRef(false);

  // Global branding state (initialized from localStorage for instant Exambro first paint)
  const [branding, setBranding] = useState<Pengaturan>(() => readCachedPublicBranding());
  const skipInitialBrandingFetchRef = useRef(true);

  // Dashboard metrics & mapel list for Analytics filter
  const [dashboardStats, setDashboardStats] = useState({
    totalSiswa: 0,
    totalMapel: 0,
    mapelAktif: 0,
    jumlahTingkat: 3,
    jumlahKelas: 0
  });
  const [adminMapelList, setAdminMapelList] = useState<MataPelajaran[]>([]);

  // Single Login Form States
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  // Smart Ticket Login Queue States (50 siswa/detik, NEVER stores password in storage)
  const [loginQueue, setLoginQueue] = useState<LoginQueueState | null>(null);
  const [retryPassToken, setRetryPassToken] = useState<string | null>(null);
  const autoAttemptedQueueTokenRef = useRef<string | null>(null);

  // Student portal data & clock
  const [studentSessionData, setStudentSessionData] = useState<any>(null);
  const [studentPortalLoading, setStudentPortalLoading] = useState(false);
  const [startingExamMapelId, setStartingExamMapelId] = useState<string | null>(null);
  const [liveWibClock, setLiveWibClock] = useState('');
  const [liveNowMs, setLiveNowMs] = useState(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState(0);

  // Toast notifications state
  const [notifications, setNotifications] = useState<NotificationMsg[]>([]);

  // Custom confirmation modal state
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmText: string;
    cancelText: string;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('cbt_current_view', currentView);
    } catch {
      // Ignore storage restrictions inside third-party iframes
    }
  }, [currentView]);

  // Live WIB Clock
  useEffect(() => {
    const updateClock = () => {
      setLiveNowMs(Date.now());
      setLiveWibClock(
        new Date().toLocaleTimeString('id-ID', {
          timeZone: 'Asia/Jakarta',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        }) + ' WIB'
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  // Restore active queue ticket on mount (ticket + unlock timestamp + username only; password is never persisted)
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(LOGIN_QUEUE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.queueToken === 'string' &&
        typeof parsed.targetUnlockLocalMs === 'number' &&
        typeof parsed.username === 'string'
      ) {
        if (Date.now() < parsed.targetUnlockLocalMs + 45000) {
          const rem = Math.max(0, Math.ceil((parsed.targetUnlockLocalMs - Date.now()) / 1000));
          setLoginQueue({
            queueToken: parsed.queueToken,
            targetUnlockLocalMs: parsed.targetUnlockLocalMs,
            totalWaitSeconds: Math.max(1, Number(parsed.totalWaitSeconds) || rem || 1),
            remainingSeconds: rem,
            position: Math.max(1, Number(parsed.position) || 1),
            username: parsed.username
          });
          setUsername((prev) => prev || parsed.username);
        } else {
          sessionStorage.removeItem(LOGIN_QUEUE_STORAGE_KEY);
        }
      }
    } catch {
      // Ignore sessionStorage restrictions
    }
  }, []);

  // Restore HttpOnly cookie session & public school branding on boot (instant login render on fresh Exambro)
  useEffect(() => {
    let active = true;
    const hint = readSessionHint();
    if (hint !== 'no') {
      const bootstrap = async () => {
        try {
          const resMe = await apiFetch('/api/auth/me', { timeoutMs: 4500, retries: 0 });
          if (active && resMe.ok) {
            const meData = await resMe.json().catch(() => null);
            if (meData && meData.authenticated && meData.token && meData.user) {
              setMemoryAuthToken(meData.token);
              setToken(meData.token);
              setUser(meData.user);
              writeSessionHint(true);
            } else {
              writeSessionHint(false);
            }
          } else if (active && resMe.status === 401) {
            writeSessionHint(false);
          }
        } catch {
          // Ignore network failure during initial boot
        } finally {
          if (active) setAuthReady(true);
        }
      };
      bootstrap();
    }

    // Load latest public branding in background without blocking the login screen
    apiFetch('/api/public/settings', { timeoutMs: 6000, retries: 0 })
      .then((resPublic) => (resPublic.ok ? resPublic.json().catch(() => null) : null))
      .then((bData) => {
        if (active && bData && typeof bData === 'object' && !Array.isArray(bData) && typeof bData.namaSekolah === 'string') {
          setBranding(bData);
          writeCachedPublicBranding(bData);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  // Maintain WebSocket Real-Time Connection while authenticated
  useEffect(() => {
    if (token) {
      realtimeClient.connect(token);
      if (user?.role === 'siswa') {
        import('./components/StudentCBT').catch(() => {});
      }
    } else {
      realtimeClient.disconnect();
    }
    return () => {
      if (!token) realtimeClient.disconnect();
    };
  }, [token, user?.role]);

  const fetchBrandingAndDashboard = async (forceBranding = true) => {
    try {
      if (forceBranding) {
        const resBranding = await apiFetch('/api/public/settings', { timeoutMs: 8000, retries: 1 });
        if (resBranding.ok) {
          const data = await resBranding.json().catch(() => null);
          if (data && typeof data === 'object' && !Array.isArray(data) && typeof data.namaSekolah === 'string') {
            setBranding(data);
            writeCachedPublicBranding(data);
          }
        }
      }

      if (user && (user.role === 'admin' || user.role === 'guru') && token) {
        const [resSiswa, resMapel, masterTingkat] = await Promise.all([
          apiFetch('/api/admin/siswa'),
          apiFetch('/api/admin/mapel'),
          fetchMasterTingkat(true)
        ]);
        const rawSiswa = resSiswa.ok ? await resSiswa.json().catch(() => []) : [];
        const rawMapel = resMapel.ok ? await resMapel.json().catch(() => []) : [];
        const dataSiswa: Siswa[] = Array.isArray(rawSiswa) ? rawSiswa : [];
        const dataMapel: MataPelajaran[] = Array.isArray(rawMapel) ? rawMapel : [];

        const uniqueClasses = Array.from(new Set(dataSiswa.map((s) => s.kelas))).length;
        const levelSet = new Set<string>([
          ...masterTingkat.map((t) => t.id_tingkat),
          ...dataSiswa.map((s) => s.tingkat).filter(Boolean),
          ...dataMapel.map((m) => m.tingkat).filter(Boolean)
        ]);
        const uniqueLevels = levelSet.size || masterTingkat.length || 3;

        setAdminMapelList(dataMapel);
        setDashboardStats({
          totalSiswa: dataSiswa.length,
          totalMapel: dataMapel.length,
          mapelAktif: dataMapel.filter((m) => m.aktif).length,
          jumlahTingkat: uniqueLevels,
          jumlahKelas: uniqueClasses
        });
      }
    } catch {
      console.warn('Failed to load dashboard metadata.');
    }
  };

  useEffect(() => {
    if (!authReady) return;
    if (skipInitialBrandingFetchRef.current) {
      skipInitialBrandingFetchRef.current = false;
      if (user && (user.role === 'admin' || user.role === 'guru') && token) {
        fetchBrandingAndDashboard(false);
      }
      return;
    }
    fetchBrandingAndDashboard(true);
  }, [authReady, user, token]);

  useEffect(() => {
    if (!(user && (user.role === 'admin' || user.role === 'guru') && token)) return;
    return subscribeTingkatUpdates((list) => {
      setDashboardStats((prev) => ({
        ...prev,
        jumlahTingkat: Math.max(list.length, 1)
      }));
    });
  }, [user, token]);

  useEffect(() => {
    if (user?.role === 'guru' && !['dashboard', 'mapel', 'susulan', 'hasil_ujian'].includes(currentView)) {
      setCurrentView('dashboard');
    }
  }, [user, currentView]);

  const fetchStudentSession = async (nis: string) => {
    setStudentPortalLoading(true);
    try {
      const res = await apiFetch(`/api/student/session/${nis}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.serverTimeIso) {
          const srvMs = Date.parse(data.serverTimeIso);
          if (Number.isFinite(srvMs)) {
            setServerOffsetMs(srvMs - Date.now());
          }
        }
        setStudentSessionData(data);
      } else {
        showNotification('error', 'Gagal memuat status ujian Anda.');
      }
    } catch {
      showNotification('error', 'Terjadi gangguan jaringan.');
    } finally {
      setStudentPortalLoading(false);
    }
  };

  const syncPendingSubmit = async (manualTrigger = false) => {
    if (!(user && user.role === 'siswa' && token)) return;
    const pendingKey = `cbt_pending_submit_${user.NIS}`;
    let payload: any = null;
    try {
      const raw = localStorage.getItem(pendingKey);
      if (!raw) {
        setPendingSubmitMapelId(null);
        return;
      }
      payload = JSON.parse(raw);
    } catch {
      return;
    }

    if (!payload?.NIS || !payload?.mapelId) return;
    setPendingSubmitMapelId(String(payload.mapelId));

    if (pendingFlushInFlightRef.current) return;
    pendingFlushInFlightRef.current = true;
    if (manualTrigger) setPendingSyncNowLoading(true);

    try {
      const res = await apiFetch('/api/student/submit-exam', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          NIS: payload.NIS,
          mapelId: payload.mapelId,
          status: payload.status || 'selesai',
          jawaban: payload.jawaban || {},
          packetHash: payload.packetHash
        }),
        timeoutMs: 12000,
        retries: 1
      });
      if (res.ok) {
        clearStudentLocalCaches(user.NIS);
        if (payload.draftStorageKey) localStorage.removeItem(payload.draftStorageKey);
        setPendingSubmitMapelId(null);
        const json = await res.json();
        const finalReason: ExamFinishReason =
          payload.finishReason && payload.finishReason !== 'background_sync'
            ? payload.finishReason
            : 'selesai';
        setExamEndInfo({ status: finalReason, score: json?.result?.nilai });
        showNotification('success', 'Ujian Berhasil Diserahkan! Jawaban berhasil disinkronkan ke server.');
        fetchStudentSession(user.NIS);
      } else if (manualTrigger) {
        showNotification('info', 'Server masih sibuk, sistem terus mencoba mengirim di latar belakang.');
      }
    } catch {
      if (manualTrigger) {
        showNotification('info', 'Koneksi belum stabil, sistem otomatis mencoba lagi setiap beberapa detik.');
      }
    } finally {
      pendingFlushInFlightRef.current = false;
      if (manualTrigger) setPendingSyncNowLoading(false);
    }
  };

  useEffect(() => {
    if (!(user && user.role === 'siswa' && token)) return;

    syncPendingSubmit();
    fetchStudentSession(user.NIS);
    const onOnline = () => {
      syncPendingSubmit();
    };
    window.addEventListener('online', onOnline);
    const retryInterval = setInterval(() => {
      try {
        if (localStorage.getItem(`cbt_pending_submit_${user.NIS}`)) {
          syncPendingSubmit();
        }
      } catch {
        // Ignore storage error
      }
    }, 3500);

    return () => {
      window.removeEventListener('online', onOnline);
      clearInterval(retryInterval);
    };
  }, [user, token, examEndInfo?.status]);

  // Warn student before closing tab while background-sync submission is still awaiting server confirmation
  useEffect(() => {
    if (!(user && user.role === 'siswa')) return;
    if (!pendingSubmitMapelId && examEndInfo?.status !== 'background_sync') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [user, pendingSubmitMapelId, examEndInfo?.status]);

  // Global Realtime Event Listener (Config, Mapel schedule updates, Admin stats, Student portal)
  useEffect(() => {
    if (!token) return;
    let studentRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    let adminRefreshTimer: ReturnType<typeof setTimeout> | null = null;

    const unsub = realtimeClient.subscribe((ev) => {
      if (ev.type === 'db:config') {
        apiFetch('/api/public/settings')
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d) setBranding(d);
          })
          .catch(() => {});
      }

      if (user?.role === 'admin' || user?.role === 'guru') {
        if (ev.type === 'student:new') {
          const notifBody =
            ev.action === 'bulk' && (ev.count || 0) > 1
              ? `${ev.count} data siswa baru masuk ke sistem${ev.kelas ? ` (termasuk kelas ${ev.kelas})` : ''}.`
              : `${ev.nama || 'Siswa baru'} (NIS: ${ev.nis || '-'}, Kelas ${ev.kelas || '-'}) baru masuk ke sistem.`;
          showNotification('realtime', notifBody, 'Siswa Baru Masuk');
        }

        if (ev.type === 'db:mapel' || ev.type === 'db:siswa' || ev.type === 'student:new') {
          if (!adminRefreshTimer) {
            adminRefreshTimer = setTimeout(() => {
              adminRefreshTimer = null;
              fetchBrandingAndDashboard();
            }, 1200);
          }
        }
      } else if (user?.role === 'siswa' && !activeExamSubject) {
        if (ev.type === 'db:mapel' || ev.type === 'db:hasil' || ev.type === 'db:siswa') {
          if (!studentRefreshTimer) {
            const jitterMs = ev.type === 'db:mapel' ? 400 + Math.floor(Math.random() * 4600) : 250;
            studentRefreshTimer = setTimeout(() => {
              studentRefreshTimer = null;
              fetchStudentSession(user.NIS);
            }, jitterMs);
          }
        }
      }
    });

    return () => {
      if (studentRefreshTimer) clearTimeout(studentRefreshTimer);
      if (adminRefreshTimer) clearTimeout(adminRefreshTimer);
      unsub();
    };
  }, [token, user, activeExamSubject]);

  const showNotification = (type: NotificationType, text: string, title?: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setNotifications((prev) => [...prev.slice(-4), { id, type, text, title }]);
    const durationMs = type === 'realtime' ? 6500 : type === 'error' ? 5500 : 4500;
    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, durationMs);
  };

  const removeNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  const clearLoginQueue = () => {
    autoAttemptedQueueTokenRef.current = null;
    setLoginQueue(null);
    try {
      sessionStorage.removeItem(LOGIN_QUEUE_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
  };

  const executeLoginAttempt = async (
    targetUser: string,
    targetPass: string,
    opts?: { queueToken?: string; retryPassToken?: string }
  ) => {
    setLoginError('');
    setLoginLoading(true);

    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: targetUser,
          password: targetPass,
          ...(opts?.queueToken ? { queueToken: opts.queueToken } : {}),
          ...(opts?.retryPassToken ? { retryPassToken: opts.retryPassToken } : {})
        })
      });

      const data = await res.json();

      if (res.status === 202 && data?.queued && typeof data.queueToken === 'string') {
        const waitSec = Math.max(1, Number(data.waitSeconds) || 1);
        const targetUnlockLocalMs = Date.now() + waitSec * 1000;
        const nextPos = Math.max(1, Number(data.position) || 1);

        setLoginQueue((prev) => {
          const sameTicket = prev?.queueToken === data.queueToken;
          const totalWait = sameTicket
            ? Math.max(prev.totalWaitSeconds, waitSec)
            : waitSec;
          const nextState: LoginQueueState = {
            queueToken: data.queueToken,
            targetUnlockLocalMs,
            totalWaitSeconds: totalWait,
            remainingSeconds: waitSec,
            position: nextPos,
            username: targetUser
          };
          try {
            sessionStorage.setItem(
              LOGIN_QUEUE_STORAGE_KEY,
              JSON.stringify({
                queueToken: nextState.queueToken,
                targetUnlockLocalMs: nextState.targetUnlockLocalMs,
                totalWaitSeconds: nextState.totalWaitSeconds,
                position: nextState.position,
                username: nextState.username
              })
            );
          } catch {
            // Ignore storage restrictions
          }
          return nextState;
        });
        if (!opts?.queueToken || data.queueToken !== opts.queueToken) {
          autoAttemptedQueueTokenRef.current = null;
        }
        setRetryPassToken(null);
        return;
      }

      if (res.ok && data.success) {
        clearLoginQueue();
        setRetryPassToken(null);
        writeSessionHint(true);
        setMemoryAuthToken(data.token);
        setToken(data.token);
        setUser(data.user);
        showNotification(
          'success',
          `Selamat datang kembali, ${data.user.nama || data.user.name || (data.user.role === 'guru' ? 'Guru' : 'Admin')}!`
        );

        if (data.user.role === 'admin' || data.user.role === 'guru') {
          setCurrentView('dashboard');
        } else {
          setCurrentView('siswa_portal');
          setExamEndInfo(null);
        }
      } else {
        clearLoginQueue();
        setRetryPassToken(typeof data?.retryPassToken === 'string' ? data.retryPassToken : null);
        setLoginError(data?.message || 'Login gagal! Periksa kembali kredensial Anda.');
        showNotification('error', data?.message || 'Login gagal!');
      }
    } catch {
      if (opts?.queueToken) {
        setLoginError('Koneksi sempat terganggu saat giliran tiba. Tekan Masuk Sekarang untuk melanjutkan tiket antrean Anda.');
      } else {
        setLoginError('Koneksi server gagal! Mohon periksa jaringan.');
      }
      showNotification('error', 'Tidak dapat terhubung ke server.');
    } finally {
      setLoginLoading(false);
    }
  };

  // Relative countdown ticker (resilient to Android sleep/screen lock because it checks Date.now())
  useEffect(() => {
    if (token || !loginQueue) return;

    const tick = () => {
      const rem = Math.max(0, Math.ceil((loginQueue.targetUnlockLocalMs - Date.now()) / 1000));
      setLoginQueue((prev) => {
        if (!prev || prev.queueToken !== loginQueue.queueToken) return prev;
        if (prev.remainingSeconds === rem) return prev;
        return { ...prev, remainingSeconds: rem };
      });
    };

    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [token, loginQueue?.queueToken, loginQueue?.targetUnlockLocalMs]);

  // Auto-redeem ticket once countdown hits 0 with random 50-300ms jitter
  useEffect(() => {
    if (token || !loginQueue || loginQueue.remainingSeconds > 0 || loginLoading) return;
    if (!password.trim()) return;
    const activeTicket = loginQueue.queueToken;
    if (autoAttemptedQueueTokenRef.current === activeTicket) return;

    const jitterMs = 50 + Math.floor(Math.random() * 250);
    const timer = setTimeout(() => {
      if (autoAttemptedQueueTokenRef.current === activeTicket) return;
      autoAttemptedQueueTokenRef.current = activeTicket;
      executeLoginAttempt(loginQueue.username, password.trim(), { queueToken: activeTicket });
    }, jitterMs);

    return () => clearTimeout(timer);
  }, [token, loginQueue?.queueToken, loginQueue?.remainingSeconds, loginQueue?.username, password, loginLoading]);

  // Auth Submit Action
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    const cleanPass = password.trim();
    if (!cleanUser || !cleanPass) return;

    if (loginQueue) {
      if (loginQueue.remainingSeconds > 0) return;
      await executeLoginAttempt(loginQueue.username || cleanUser, cleanPass, {
        queueToken: loginQueue.queueToken
      });
      return;
    }

    await executeLoginAttempt(cleanUser, cleanPass, {
      ...(retryPassToken ? { retryPassToken } : {})
    });
  };

  const handleLogout = () => {
    if (user?.role === 'siswa' && activeExamSubject) {
      setConfirmModal({
        title: 'Konfirmasi Keluar Sesi Ujian',
        message:
          'PERINGATAN: Anda sedang dalam sesi ujian aktif! Keluar sekarang akan mengakhiri sesi lokal Anda. Lanjutkan logout?',
        confirmText: 'Ya, Keluar',
        cancelText: 'Kembali Mengerjakan',
        onConfirm: () => {
          setConfirmModal(null);
          executeLogout();
        }
      });
    } else if (user?.role === 'siswa' && (pendingSubmitMapelId || examEndInfo?.status === 'background_sync')) {
      setConfirmModal({
        title: 'Jawaban Masih Disimpan ke Server',
        message:
          'DILARANG keluar atau menutup aplikasi sebelum muncul tanda Ujian Berhasil Diserahkan! Paket jawaban Anda masih sedang dikirim di latar belakang. Tunggu sebentar?',
        confirmText: 'Tetap Keluar',
        cancelText: 'Tunggu Pengiriman',
        onConfirm: () => {
          setConfirmModal(null);
          executeLogout();
        }
      });
    } else {
      executeLogout();
    }
  };

  const executeLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Proceed clearing local state regardless
    }
    realtimeClient.disconnect();
    clearLoginQueue();
    writeSessionHint(false);
    setRetryPassToken(null);
    setPendingSubmitMapelId(null);
    setMemoryAuthToken(null);
    setToken(null);
    setUser(null);
    setUsername('');
    setPassword('');
    setShowPassword(false);
    setLoginError('');
    setCurrentView('dashboard');
    setActiveExamSubject(null);
    setActiveQuestions([]);
    setActiveExamSession(null);
    setExamEndInfo(null);
    setStudentSessionData(null);
    try {
      localStorage.removeItem('cbt_current_view');
    } catch {
      // Ignore storage restrictions
    }
    showNotification('info', 'Anda telah berhasil keluar dari sistem CBT.');
  };

  const handleStartExam = (mapel: MataPelajaran, isResuming = false) => {
    const exitNote = branding.autoSubmitExit
      ? '\n\nMode Auto-Submit Keluar Tab Aktif: Jika Anda keluar tab atau meminimalkan jendela browser, jawaban yang sudah Anda isi akan otomatis dikirim dan dinilai.'
      : branding.antiKecuranganAktif !== false
        ? '\n\nSistem proteksi anti-kecurangan aktif: DILARANG meninggalkan tab/layar ujian atau berpindah aplikasi agar ujian tidak dikunci otomatis.'
        : '';

    setConfirmModal({
      title: isResuming ? 'Lanjutkan Sesi Ujian' : 'Konfirmasi Mulai Ujian',
      message: isResuming
        ? `Anda memiliki sesi aktif untuk "${mapel.nama}". Klik Ya untuk melanjutkan dengan sisa waktu dan jawaban tersimpan.${exitNote}`
        : `Anda akan mulai mengerjakan "${mapel.nama}" dengan durasi ${mapel.durasi} menit.${exitNote}\n\nApakah Anda siap untuk mulai?`,
      confirmText: isResuming ? 'Ya, Lanjutkan' : 'Ya, Mulai Kerjakan',
      cancelText: 'Batal',
      onConfirm: async () => {
        setConfirmModal(null);
        setStartingExamMapelId(mapel.id);
        try {
          const antreanDetik = branding.sesiModeAktif ? Number(branding.antreanMuatDanKirimDetik ?? 10) : 0;
          if (!isResuming && antreanDetik > 0) {
            const capMs = Math.min(8000, Math.max(1500, antreanDetik * 1000));
            const digits = String(user?.NIS || '').replace(/\D/g, '');
            const lastDigit = digits ? parseInt(digits[digits.length - 1], 10) : 0;
            const half = Math.floor(capMs / 2);
            const loadDelayMs =
              lastDigit % 2 === 0
                ? 150 + Math.floor(Math.random() * half)
                : half + Math.floor(Math.random() * Math.max(250, capMs - half));
            showNotification('info', 'Menyiapkan antrean muat soal sesuai sesi Anda...');
            await new Promise((r) => setTimeout(r, loadDelayMs));
          }

          const res = await apiFetch('/api/student/start-exam', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ NIS: user.NIS, mapelId: mapel.id })
          });
          if (res.ok) {
            const data = await res.json();
            if (!data.questions || data.questions.length === 0) {
              showNotification('error', 'Gagal memulai ujian: Bank soal untuk mata pelajaran ini masih kosong. Silakan hubungi admin/proktor.');
              return;
            }
            setActiveExamSubject(mapel);
            setActiveQuestions(data.questions);
            setActiveExamSession(
              data.session
                ? {
                    ...data.session,
                    serverTimeIso: data.serverTimeIso || data.session.serverTimeIso
                  }
                : null
            );
            setExamEndInfo(null);
            showNotification('success', isResuming ? 'Sesi ujian dilanjutkan!' : 'Ujian dimulai! Semoga sukses.');
          } else {
            const errData = await res.json();
            showNotification('error', errData.error || 'Gagal memulai ujian.');
          }
        } catch {
          showNotification('error', 'Gangguan jaringan saat memuat paket soal.');
        } finally {
          setStartingExamMapelId(null);
        }
      }
    });
  };

  const handleFinishExamCallback = (status: ExamFinishReason, earnedScore?: number) => {
    if (status === 'background_sync' && user?.NIS) {
      try {
        const raw = localStorage.getItem(`cbt_pending_submit_${user.NIS}`);
        const parsed = raw ? JSON.parse(raw) : null;
        setPendingSubmitMapelId(parsed?.mapelId ? String(parsed.mapelId) : '__pending__');
      } catch {
        setPendingSubmitMapelId('__pending__');
      }
    } else {
      setPendingSubmitMapelId(null);
    }
    setExamEndInfo({ status, score: earnedScore });
    setActiveExamSubject(null);
    setActiveQuestions([]);
    setActiveExamSession(null);
    if (user?.NIS) {
      fetchStudentSession(user.NIS);
    }
  };

  const renderConfirmModal = () => {
    if (!confirmModal) return null;
    return (
      <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 z-[9999]">
        <div className="cbt-fade-in bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-100 overflow-hidden text-left">
          <div className="p-6 space-y-3">
            <h3 className="text-sm font-black text-slate-900 font-display">{confirmModal.title}</h3>
            <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line font-semibold">{confirmModal.message}</p>
          </div>
          <div className="bg-slate-50 px-6 py-3.5 flex justify-end gap-2.5 border-t border-slate-100">
            <button
              id="confirm-modal-cancel"
              type="button"
              onClick={() => setConfirmModal(null)}
              className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-lg transition cursor-pointer"
            >
              {confirmModal.cancelText}
            </button>
            <button
              id="confirm-modal-ok"
              type="button"
              onClick={confirmModal.onConfirm}
              className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer"
            >
              {confirmModal.confirmText}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderAdminView = () => {
    const staffRole: 'admin' | 'guru' = user?.role === 'guru' ? 'guru' : 'admin';
    const isGuru = staffRole === 'guru';
    const activeTab = isGuru && !['dashboard', 'mapel', 'susulan', 'hasil_ujian'].includes(currentView) ? 'dashboard' : currentView;

    switch (activeTab) {
      case 'dashboard':
        return (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <h2 className="text-2xl font-bold text-slate-900 font-display">Dashboard Analitik</h2>
                <p className="text-sm text-slate-500">
                  Ringkasan peserta, jadwal aktif, dan analitik nilai siswa di {branding.namaSekolah}.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-600 bg-white border border-slate-200 px-3.5 py-2 rounded-lg tabular-nums">
                <Clock className="w-3.5 h-3.5 text-blue-600" />
                <span>{liveWibClock}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center gap-4">
                <div className="bg-blue-50 text-blue-600 p-3 rounded-lg shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider leading-none mb-1.5">Peserta Siswa</span>
                  <span className="text-2xl font-black text-slate-900 font-display leading-none tabular-nums">
                    {dashboardStats.totalSiswa.toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center gap-4">
                <div className="bg-indigo-50 text-indigo-600 p-3 rounded-lg shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider leading-none mb-1.5">Total Mapel</span>
                  <span className="text-2xl font-black text-slate-900 font-display leading-none tabular-nums">{dashboardStats.totalMapel}</span>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center gap-4">
                <div className="bg-emerald-50 text-emerald-600 p-3 rounded-lg shrink-0">
                  <Activity className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider leading-none mb-1.5">Mapel Aktif</span>
                  <span className="text-2xl font-black text-emerald-700 font-display leading-none tabular-nums">{dashboardStats.mapelAktif}</span>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center gap-4">
                <div className="bg-amber-50 text-amber-600 p-3 rounded-lg shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider leading-none mb-1.5">Jumlah Tingkat</span>
                  <span className="text-2xl font-black text-slate-900 font-display leading-none tabular-nums">{dashboardStats.jumlahTingkat}</span>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center gap-4">
                <div className="bg-sky-50 text-sky-600 p-3 rounded-lg shrink-0">
                  <Grid className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider leading-none mb-1.5">Jumlah Kelas</span>
                  <span className="text-2xl font-black text-slate-900 font-display leading-none tabular-nums">{dashboardStats.jumlahKelas}</span>
                </div>
              </div>
            </div>

            {/* Aesthetic Student Score Analytics Charts */}
            <DashboardAnalytics mapelList={adminMapelList} />

            {/* Quick Operational Shortcuts */}
            <div className="bg-slate-900 rounded-2xl p-6 text-white relative overflow-hidden border border-slate-950 flex flex-col md:flex-row gap-6 items-center justify-between">
              <div className="space-y-1.5 relative z-10">
                <span className="text-[10px] font-bold tracking-widest text-blue-400 uppercase">PUSAT OPERASIONAL UJIAN</span>
                <h3 className="text-lg font-bold font-display leading-snug">
                  {isGuru ? 'Pantau Daftar Susulan & Unduh Rekap Nilai Siswa' : 'Kelola Jadwal Otomatis, Bank Soal Multi-Sheet & Peserta Susulan'}
                </h3>
                <p className="text-xs text-slate-400 max-w-xl leading-relaxed">
                  Terhubung langsung dengan server database ujian dan perlindungan keamanan transmisi.
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5 shrink-0 z-10">
                <button
                  id="btn-quick-mapel"
                  onClick={() => setCurrentView('mapel')}
                  className="bg-white/10 hover:bg-white/20 text-white font-semibold text-xs px-4 py-2.5 rounded-lg transition border border-white/15 cursor-pointer whitespace-nowrap"
                >
                  {isGuru ? 'Lihat Jadwal Mapel' : 'Atur Jadwal Mapel'}
                </button>
                <button
                  id="btn-quick-susulan"
                  onClick={() => setCurrentView('susulan')}
                  className="bg-blue-600 hover:bg-blue-700 font-semibold text-xs px-4 py-2.5 rounded-lg tracking-wide transition border border-blue-500 cursor-pointer whitespace-nowrap"
                >
                  Buka Daftar Susulan
                </button>
                <button
                  id="btn-quick-hasil"
                  onClick={() => setCurrentView('hasil_ujian')}
                  className="bg-emerald-600 hover:bg-emerald-700 font-semibold text-xs px-4 py-2.5 rounded-lg tracking-wide transition border border-emerald-500 cursor-pointer whitespace-nowrap"
                >
                  Lihat Hasil & Rekap
                </button>
              </div>
            </div>
          </div>
        );
      case 'siswa':
        return (
          <AdminSiswa
            onShowNotification={showNotification}
            initialFilterTingkat={pendingFilterTingkat?.view === 'siswa' ? pendingFilterTingkat.tingkat : undefined}
          />
        );
      case 'tingkat':
        return (
          <AdminTingkat
            onShowNotification={showNotification}
            userRole={staffRole}
            onNavigateWithFilter={(view, tingkat) => {
              setPendingFilterTingkat({ view, tingkat });
              setCurrentView(view);
            }}
          />
        );
      case 'mapel':
        return (
          <AdminMapel
            onShowNotification={showNotification}
            userRole={staffRole}
            initialFilterTingkat={pendingFilterTingkat?.view === 'mapel' ? pendingFilterTingkat.tingkat : undefined}
          />
        );
      case 'input_soal':
        return <AdminInputSoal onShowNotification={showNotification} />;
      case 'ai_soal':
        return (
          <AdminAiSoal
            onShowNotification={showNotification}
            onNavigateToBankSoal={() => {
              setPendingFilterTingkat(null);
              setCurrentView('bank_soal');
            }}
          />
        );
      case 'bank_soal':
        return (
          <AdminBankSoal
            onShowNotification={showNotification}
            initialFilterTingkat={pendingFilterTingkat?.view === 'bank_soal' ? pendingFilterTingkat.tingkat : undefined}
          />
        );
      case 'susulan':
        return <AdminSusulan onShowNotification={showNotification} userRole={staffRole} />;
      case 'hasil_ujian':
        return <AdminHasilUjian onShowNotification={showNotification} userRole={staffRole} />;
      case 'pengaturan':
        return <AdminPengaturan onShowNotification={showNotification} onUpdateBranding={fetchBrandingAndDashboard} />;
      default:
        return <div>Sub-layar tidak ditemukan</div>;
    }
  };

  const lazyFallback = (
    <div className="py-12 flex items-center justify-center gap-2.5 text-slate-500 text-xs font-semibold">
      <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
      <span>Memuat modul...</span>
    </div>
  );

  const renderStudentView = () => {
    const latestResult =
      studentSessionData?.results && studentSessionData.results.length > 0
        ? studentSessionData.results[0]
        : null;

    const availableExams: MataPelajaran[] = studentSessionData?.availableExams || [];
    const completedIds: string[] = studentSessionData?.completedExamIds || [];
    const completedCount = availableExams.filter((m) => completedIds.includes(m.id)).length;
    const pendingCount = availableExams.length - completedCount;

    const isPendingSyncBanner = examEndInfo?.status === 'background_sync' || Boolean(pendingSubmitMapelId);

    const getEndBannerCopy = () => {
      if (isPendingSyncBanner) {
        return {
          isError: false,
          isPendingSync: true,
          title: 'Menyimpan Jawaban di Latar Belakang...',
          desc: 'Server sedang padat atau menunggu koneksi stabil. Proses menyimpan ke server sedang berjalan otomatis — DILARANG menutup aplikasi sebelum muncul tanda Ujian Berhasil Diserahkan.'
        };
      }
      if (!examEndInfo) return null;
      if (examEndInfo.status === 'curang') {
        return {
          isError: true,
          isPendingSync: false,
          title: 'Sesi Ujian Dikunci Sistem Keamanan',
          desc: 'Sistem mendeteksi pelanggaran meninggalkan halaman ujian melebihi batas. Hubungi proktor atau pengawas untuk melakukan reset.'
        };
      }
      if (examEndInfo.status === 'auto_exit') {
        return {
          isError: false,
          isPendingSync: false,
          title: 'Ujian Berhasil Diserahkan! (Otomatis Keluar Layar)',
          desc: 'Anda meninggalkan tab atau meminimalkan jendela ujian. Jawaban yang sudah Anda kerjakan telah diterima, dinilai otomatis, dan tersimpan di database.'
        };
      }
      if (examEndInfo.status === 'schedule_closed') {
        return {
          isError: false,
          isPendingSync: false,
          title: 'Ujian Berhasil Diserahkan! (Jadwal Berakhir)',
          desc: 'Waktu jadwal pelaksanaan ujian telah ditutup. Jawaban yang sudah Anda kerjakan telah diterima server sehingga nilai Anda tersimpan.'
        };
      }
      if (examEndInfo.status === 'kehabisan_waktu') {
        return {
          isError: false,
          isPendingSync: false,
          title: 'Ujian Berhasil Diserahkan! (Waktu Habis)',
          desc: 'Durasi pengerjaan ujian telah berakhir. Jawaban yang sudah Anda kerjakan telah diterima server dan dinilai.'
        };
      }
      return {
        isError: false,
        isPendingSync: false,
        title: 'Ujian Berhasil Diserahkan!',
        desc: 'Terima kasih telah mengerjakan ujian dengan jujur. Lembar jawaban Anda telah tersimpan aman di server.'
      };
    };

    const endBanner = getEndBannerCopy();
    const displayScore = examEndInfo?.score ?? latestResult?.nilai;

    return (
      <div className="max-w-5xl mx-auto space-y-6">
        {endBanner && (
          <div
            id="student-exam-status-banner"
            className={`cbt-fade-in p-5 rounded-2xl border flex items-start gap-4 shadow-sm ${
              endBanner.isError
                ? 'bg-red-50 border-red-200 text-red-900'
                : endBanner.isPendingSync
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-950'
            }`}
          >
            <div className="shrink-0 mt-0.5">
              {endBanner.isError ? (
                <AlertOctagon className="w-6 h-6 text-red-600" />
              ) : endBanner.isPendingSync ? (
                <RefreshCw className="w-6 h-6 text-amber-600 animate-spin" />
              ) : (
                <CheckCircle className="w-6 h-6 text-emerald-600" />
              )}
            </div>
            <div className="flex-1">
              <h4 className="font-bold text-sm">{endBanner.title}</h4>
              <p className="text-xs text-slate-700 mt-1 leading-relaxed font-medium">{endBanner.desc}</p>
              {endBanner.isPendingSync && (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button
                    id="btn-retry-background-sync"
                    type="button"
                    disabled={pendingSyncNowLoading}
                    onClick={() => syncPendingSubmit(true)}
                    className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold text-xs px-3.5 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${pendingSyncNowLoading ? 'animate-spin' : ''}`} />
                    <span>{pendingSyncNowLoading ? 'Mengirim Ulang...' : 'Coba Kirim Sekarang'}</span>
                  </button>
                  <span className="text-[11px] font-semibold text-amber-800">
                    Otomatis mengirim ulang setiap 3–4 detik...
                  </span>
                </div>
              )}
              {branding.tampilNilai && !endBanner.isError && !endBanner.isPendingSync && displayScore !== undefined && (
                <div className="mt-2.5 inline-flex items-center gap-2 bg-white border border-emerald-200 rounded-lg px-3 py-1.5 text-xs font-bold text-emerald-800 tabular-nums">
                  <Award className="w-4 h-4 text-emerald-600" />
                  <span>Nilai Diperoleh: {displayScore}</span>
                </div>
              )}
            </div>
            {!endBanner.isPendingSync && (
              <button
                id="btn-close-end-status"
                onClick={() => setExamEndInfo(null)}
                className="text-xs font-bold text-slate-600 hover:text-slate-900 underline cursor-pointer shrink-0"
              >
                Tutup
              </button>
            )}
          </div>
        )}

        {/* Modern Student Identity Header Card */}
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="bg-slate-900 px-6 sm:px-8 py-6 text-white flex flex-col md:flex-row gap-6 items-center justify-between">
            <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
              <div className="w-16 h-16 rounded-2xl bg-blue-600 border border-blue-500 flex items-center justify-center text-white font-black font-display text-xl uppercase shrink-0">
                {user.nama?.slice(0, 2) || 'PS'}
              </div>
              <div>
                <span className="text-[10px] font-bold text-blue-300 uppercase tracking-widest block mb-1">
                  Identitas Peserta Ujian
                </span>
                <h2 className="text-xl sm:text-2xl font-bold font-display leading-tight text-white">{user.nama}</h2>
                <div className="flex flex-wrap justify-center sm:justify-start items-center gap-x-4 gap-y-1 mt-1.5 text-xs text-slate-300">
                  <span className="font-mono tabular-nums">NIS: {user.NIS}</span>
                  <span className="text-slate-600">•</span>
                  <span>Kelas {user.kelas}</span>
                  <span className="text-slate-600">•</span>
                  <span>Tingkat {user.tingkat}</span>
                  <span className="text-slate-600">•</span>
                  <span>{user.konsentrasiKeahlian}</span>
                </div>
              </div>
            </div>

            <button
              id="student-logout-top-btn"
              onClick={handleLogout}
              className="flex items-center gap-2 text-xs font-bold text-slate-200 hover:text-white bg-white/10 hover:bg-red-600 border border-white/15 hover:border-red-500 px-4 py-2.5 rounded-xl transition shrink-0 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar Akun</span>
            </button>
          </div>

          {/* 3-Column Student Summary Strip */}
          <div className="grid grid-cols-3 divide-x divide-slate-200 bg-slate-50/70 tabular-nums">
            <div className="p-4 sm:px-6">
              <span className="text-[11px] font-semibold text-slate-500 block">Agenda Aktif</span>
              <span className="text-xl font-black text-slate-900 font-display mt-0.5 block">{availableExams.length}</span>
            </div>
            <div className="p-4 sm:px-6">
              <span className="text-[11px] font-semibold text-slate-500 block">Sudah Selesai</span>
              <span className="text-xl font-black text-emerald-700 font-display mt-0.5 block">{completedCount}</span>
            </div>
            <div className="p-4 sm:px-6">
              <span className="text-[11px] font-semibold text-slate-500 block">Belum Dikerjakan</span>
              <span className="text-xl font-black text-blue-700 font-display mt-0.5 block">{pendingCount}</span>
            </div>
          </div>
        </section>

        {/* Policy Notice Strip */}
        <div className="bg-white rounded-xl border border-slate-200 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex items-center gap-2.5 flex-wrap">
            <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              {branding.autoSubmitExit
                ? 'Kebijakan Ujian: Keluar tab atau meminimalkan jendela browser akan mengirimkan jawaban secara otomatis dan tetap memberi nilai.'
                : 'Kebijakan Ujian: Tetap berada di layar ujian hingga menekan tombol selesai.'}
            </span>
            {studentSessionData?.sessionInfo?.sesiModeAktif && (
              <span className="inline-flex items-center gap-1.5 bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold px-2.5 py-0.5 rounded-md">
                <Layers className="w-3.5 h-3.5 text-indigo-600" />
                <span>
                  Terdaftar: Sesi {studentSessionData.sessionInfo.sessionNumber} ({studentSessionData.sessionInfo.windowLabel})
                </span>
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">{liveWibClock}</span>
        </div>

        {/* Exams Available Panel */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-5">
          <div className="flex justify-between items-center border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900 font-display">Daftar Ujian Tingkat {user.tingkat}</h3>
                <p className="text-xs text-slate-500">Pilih mata pelajaran aktif di bawah ini untuk memulai atau melanjutkan ujian.</p>
              </div>
            </div>
            <button
              id="student-refresh-mapel"
              onClick={() => fetchStudentSession(user.NIS)}
              className="flex items-center gap-1.5 px-3 py-2 border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-600 transition cursor-pointer shrink-0"
              title="Muat Ulang Jadwal"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${studentPortalLoading ? 'animate-spin text-blue-600' : ''}`} />
              <span className="hidden sm:inline">Muat Ulang</span>
            </button>
          </div>

          {studentPortalLoading && !studentSessionData ? (
            <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center gap-3">
              <RefreshCw className="w-8 h-8 animate-spin text-blue-600" />
              <p className="text-sm font-medium">Menyiapkan daftar jadwal ujian Anda...</p>
            </div>
          ) : !studentSessionData || availableExams.length === 0 ? (
            <div className="p-12 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
              <BookOpen className="w-11 h-11 mx-auto text-slate-300 mb-2.5" />
              <p className="font-semibold text-slate-600 text-sm">Belum ada jadwal ujian aktif saat ini</p>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Mata pelajaran akan muncul secara otomatis begitu waktu jadwal mulai tiba atau diaktifkan oleh proktor.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {availableExams.map((mapel: MataPelajaran) => {
                const isAlreadyCompleted = completedIds.includes(mapel.id);
                const isResuming = studentSessionData.activeSession?.mapelId === mapel.id;
                const matchingResult = studentSessionData.results?.find((r: any) => r.mapelId === mapel.id);
                const effectiveNowMs = liveNowMs + serverOffsetMs;
                const waveUnlockMs = mapel.waveUnlockAt ? Date.parse(mapel.waveUnlockAt) : NaN;
                const isWaitingWave =
                  !isAlreadyCompleted &&
                  !isResuming &&
                  Number.isFinite(waveUnlockMs) &&
                  effectiveNowMs < waveUnlockMs;
                const waitRemainSecs = isWaitingWave ? Math.max(1, Math.ceil((waveUnlockMs - effectiveNowMs) / 1000)) : 0;
                const waitMm = String(Math.floor(waitRemainSecs / 60)).padStart(2, '0');
                const waitSs = String(waitRemainSecs % 60).padStart(2, '0');
                const waveUnlockLabel = Number.isFinite(waveUnlockMs)
                  ? new Date(waveUnlockMs).toLocaleTimeString('id-ID', {
                      timeZone: 'Asia/Jakarta',
                      hour: '2-digit',
                      minute: '2-digit'
                    }) + ' WIB'
                  : '';

                return (
                  <div
                    key={mapel.id}
                    className={`p-5 rounded-2xl border flex flex-col justify-between transition ${
                      isAlreadyCompleted
                        ? 'bg-slate-50/80 border-slate-200 text-slate-500'
                        : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-sm'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-xs font-mono font-bold text-blue-700 tabular-nums">
                          Durasi {mapel.durasi} Menit
                        </span>

                        {isAlreadyCompleted ? (
                          <span className="flex items-center gap-1 text-xs font-bold text-emerald-700">
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Selesai</span>
                          </span>
                        ) : isWaitingWave ? (
                          <span className="flex items-center gap-1 text-xs font-bold text-amber-700">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Gelombang {mapel.waveNumber || 1} ({waveUnlockLabel})</span>
                          </span>
                        ) : (
                          <span className="text-xs font-bold text-emerald-700">
                            {isResuming
                              ? 'Sedang Berlangsung'
                              : mapel.waveNumber && (mapel.totalWaves || 1) > 1
                                ? `Aktif • Gelombang ${mapel.waveNumber}`
                                : 'Aktif'}
                          </span>
                        )}
                      </div>

                      <div>
                        <h4 className="font-bold text-base text-slate-900 font-display leading-snug">{mapel.nama}</h4>
                        <div className="text-xs text-slate-500 mt-1.5 space-y-0.5 font-mono tabular-nums">
                          <div>Mulai: {formatStudentScheduleWIB(mapel.jadwal)}</div>
                          {mapel.jadwalSelesai && <div>Tutup: {formatStudentScheduleWIB(mapel.jadwalSelesai)}</div>}
                          {mapel.waveNumber && (mapel.totalWaves || 1) > 1 && waveUnlockLabel && (
                            <div className="text-indigo-700 font-sans font-semibold">
                              Jadwal Masuk Kelas Anda: Gelombang {mapel.waveNumber}/{mapel.totalWaves} (Pukul {waveUnlockLabel})
                            </div>
                          )}
                        </div>
                      </div>

                      {branding.tampilNilai && isAlreadyCompleted && matchingResult && (
                        <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-xs tabular-nums">
                          <span className="font-semibold text-slate-600">Nilai Diperoleh</span>
                          <span className="text-base font-black text-blue-700 font-display">{matchingResult.nilai}</span>
                        </div>
                      )}
                    </div>

                    <div className="mt-5 pt-3.5 border-t border-slate-100">
                      {isAlreadyCompleted ? (
                        <button
                          id={`student-btn-taken-${mapel.id}`}
                          disabled
                          className="w-full bg-slate-100 border border-slate-200 text-slate-400 font-bold text-xs py-2.5 rounded-xl cursor-not-allowed"
                        >
                          Sudah Mengikuti Ujian
                        </button>
                      ) : pendingSubmitMapelId === mapel.id ? (
                        <button
                          id={`student-btn-syncing-${mapel.id}`}
                          disabled
                          className="w-full bg-amber-50 border border-amber-200 text-amber-800 font-bold text-xs py-2.5 rounded-xl cursor-not-allowed flex items-center justify-center gap-2"
                        >
                          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                          <span>Menyimpan Jawaban di Latar Belakang...</span>
                        </button>
                      ) : isWaitingWave ? (
                        <button
                          id={`student-btn-waiting-${mapel.id}`}
                          disabled
                          className="w-full bg-amber-50 border border-amber-200 text-amber-800 font-bold text-xs py-2.5 rounded-xl cursor-not-allowed flex items-center justify-center gap-2 tabular-nums"
                        >
                          <Clock className="w-4 h-4 shrink-0" />
                          <span>Masuk Gelombang {mapel.waveNumber} dalam {waitMm}:{waitSs}</span>
                        </button>
                      ) : (
                        <button
                          id={`student-btn-start-${mapel.id}`}
                          disabled={startingExamMapelId === mapel.id}
                          onClick={() => handleStartExam(mapel, isResuming)}
                          className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-70 text-white font-bold text-xs py-2.5 rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          {startingExamMapelId === mapel.id ? (
                            <>
                              <RefreshCw className="w-4 h-4 animate-spin" />
                              <span>Menyiapkan Soal...</span>
                            </>
                          ) : (
                            <>
                              <span>{isResuming ? 'Lanjutkan Mengerjakan' : 'Mulai Kerjakan Soal'}</span>
                              <ArrowRight className="w-4 h-4" />
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-500 text-sm font-semibold">
          <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
          <span>Memuat Sistem CBT...</span>
        </div>
      </div>
    );
  }

  // --- LOGIN SCREEN ---
  if (!token) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 relative">
        <NotificationContainer notifications={notifications} onClose={removeNotification} />

        <div className="cbt-fade-in sm:mx-auto sm:w-full sm:max-w-md">
          <div className="flex flex-col items-center">
            {branding.logoSekolah ? (
              <img src={branding.logoSekolah} alt="Logo" className="h-20 w-20 object-contain bg-white rounded-2xl border border-slate-200 shadow-xs p-1.5 mb-4" />
            ) : (
              <div className="h-16 w-16 bg-slate-900 rounded-2xl flex items-center justify-center text-white font-black text-2xl font-display shadow-xs mb-4">
                CBT
              </div>
            )}

            <h2 className="text-center text-lg font-black text-slate-900 font-display leading-snug uppercase max-w-sm px-4">
              {branding.namaSekolah}
            </h2>
            <p className="mt-1 text-center text-xs font-bold text-slate-500 tracking-wider uppercase leading-snug max-w-sm">
              {branding.judulKegiatan}
            </p>
          </div>

          <div className="mt-8 bg-white py-8 px-6 shadow-[0_8px_30px_-12px_rgba(15,23,42,0.12)] rounded-2xl border border-slate-200/90 sm:px-10 space-y-6">
            <div className="border-b border-slate-100 pb-4">
              <h3 className="text-base font-bold text-slate-900 font-display">Masuk Akun CBT</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Gunakan NIS siswa atau username staf dalam satu pintu login
              </p>
            </div>

            {loginQueue && (
              <div
                id="login-queue-card"
                className="bg-blue-50 border border-blue-200 rounded-xl p-4 space-y-3"
                role="status"
                aria-live="polite"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Antrean Masuk Ruang Ujian (Posisi #{loginQueue.position})
                      </p>
                      <p className="text-[11px] font-semibold text-blue-700 tabular-nums">
                        {loginQueue.remainingSeconds > 0
                          ? `Otomatis masuk dalam ${loginQueue.remainingSeconds} detik`
                          : password.trim()
                            ? 'Giliran Anda tiba, memproses masuk...'
                            : 'Giliran Anda siap! Masukkan kata sandi di bawah'}
                      </p>
                    </div>
                  </div>

                  <button
                    id="btn-cancel-login-queue"
                    type="button"
                    onClick={() => {
                      clearLoginQueue();
                      setLoginError('');
                    }}
                    className="text-[11px] font-bold text-slate-500 hover:text-red-600 transition cursor-pointer shrink-0 underline"
                  >
                    Batalkan
                  </button>
                </div>

                <div className="w-full h-2 bg-blue-100 rounded-full overflow-hidden">
                  {(() => {
                    const pct = Math.min(
                      100,
                      Math.max(
                        6,
                        Math.round(
                          ((loginQueue.totalWaitSeconds - loginQueue.remainingSeconds) /
                            Math.max(1, loginQueue.totalWaitSeconds)) *
                            100
                        )
                      )
                    );
                    const widthClass =
                      pct >= 100
                        ? 'w-full'
                        : pct >= 90
                          ? 'w-11/12'
                          : pct >= 80
                            ? 'w-5/6'
                            : pct >= 70
                              ? 'w-3/4'
                              : pct >= 60
                                ? 'w-2/3'
                                : pct >= 50
                                  ? 'w-1/2'
                                  : pct >= 35
                                    ? 'w-2/5'
                                    : pct >= 25
                                      ? 'w-1/4'
                                      : pct >= 15
                                        ? 'w-1/6'
                                        : 'w-1/12';
                    return <div className={`h-full bg-blue-600 rounded-full transition-all duration-300 ${widthClass}`} />;
                  })()}
                </div>

                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {loginQueue.remainingSeconds > 0
                    ? 'Lalu lintas masuk dibatasi 50 siswa/detik agar verifikasi berjalan lancar. Jangan tutup halaman ini — sistem akan memasukkan Anda secara otomatis.'
                    : !password.trim()
                      ? 'Tiket antrean Anda masih aktif. Silakan masukkan kata sandi lalu tekan tombol Masuk Sekarang.'
                      : 'Tiket antrean siap digunakan untuk verifikasi akun Anda.'}
                </p>
              </div>
            )}

            {loginError && (
              <div className="bg-red-50 border border-red-200 p-4 rounded-xl flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
                <span className="text-xs font-semibold text-red-800">{loginError}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="login-username-input" className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                  NIS / Username
                </label>
                <div className="relative">
                  <User className="absolute left-3.5 top-3 text-slate-400 w-4 h-4" />
                  <input
                    id="login-username-input"
                    type="text"
                    autoComplete="username"
                    required
                    readOnly={Boolean(loginQueue)}
                    placeholder="Masukkan NIS siswa atau username"
                    value={username}
                    onChange={(e) => {
                      const nextUser = e.target.value;
                      setUsername(nextUser);
                      if (retryPassToken && nextUser.trim() !== username.trim()) {
                        setRetryPassToken(null);
                      }
                    }}
                    className={`w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-600 text-sm font-semibold ${
                      loginQueue ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''
                    }`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password-input" className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                  Kata Sandi (Password)
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 text-slate-400 w-4 h-4" />
                  <input
                    id="login-password-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    readOnly={Boolean(loginQueue && loginQueue.remainingSeconds > 0)}
                    placeholder="Masukkan kata sandi..."
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-600 text-sm font-mono ${
                      loginQueue && loginQueue.remainingSeconds > 0 ? 'bg-slate-50 text-slate-500' : ''
                    }`}
                  />
                  <button
                    id="btn-toggle-login-password"
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-2.5 p-0.5 text-slate-400 hover:text-slate-600 transition cursor-pointer"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <span className="text-[11px] text-slate-400 mt-1.5 block">
                  Peserta ujian masuk memakai NIS &amp; password kartu ujian; Guru dan Proktor memakai akun staf.
                </span>
              </div>

              <button
                id="btn-login-submit"
                type="submit"
                disabled={loginLoading || Boolean(loginQueue && loginQueue.remainingSeconds > 0)}
                className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-bold py-2.5 rounded-xl text-sm shadow-xs transition duration-200 cursor-pointer tabular-nums"
              >
                {loginLoading
                  ? 'Memproses Masuk...'
                  : loginQueue && loginQueue.remainingSeconds > 0
                    ? `Menunggu Antrean (${loginQueue.remainingSeconds} dtk)...`
                    : loginQueue
                      ? 'MASUK SEKARANG (GILIRAN SIAP)'
                      : 'MASUK SEKARANG'}
              </button>
            </form>
          </div>

          <footer className="mt-6 text-center flex flex-col items-center gap-1">
            <span className="text-[11px] font-semibold tracking-wide text-slate-400">
              create by mahika tech
            </span>
          </footer>
        </div>

        {renderConfirmModal()}
      </div>
    );
  }

  // --- ADMIN / GURU SHELL LAYOUT (FROZEN LEFT SIDEBAR + INDEPENDENT SCROLLING WORKSPACE) ---
  if (user && (user.role === 'admin' || user.role === 'guru')) {
    const isGuru = user.role === 'guru';
    const allSidebarItems = [
      { id: 'dashboard', label: 'Dashboard', icon: <Home className="w-4 h-4" /> },
      { id: 'siswa', label: 'Master Siswa', icon: <Users className="w-4 h-4" /> },
      { id: 'tingkat', label: 'Master Tingkat', icon: <Layers className="w-4 h-4" /> },
      { id: 'mapel', label: 'Mata Pelajaran', icon: <BookOpen className="w-4 h-4" /> },
      { id: 'input_soal', label: 'Input Soal Baru', icon: <Plus className="w-4 h-4" /> },
      { id: 'ai_soal', label: 'AI Pembuat Soal', icon: <Sparkles className="w-4 h-4" /> },
      { id: 'bank_soal', label: 'Bank Soal', icon: <Grid className="w-4 h-4" /> },
      { id: 'susulan', label: 'Daftar Susulan', icon: <ClipboardList className="w-4 h-4" /> },
      { id: 'hasil_ujian', label: 'Hasil & Rekap', icon: <FileSpreadsheet className="w-4 h-4" /> },
      { id: 'pengaturan', label: 'Pengaturan', icon: <SettingsIcon className="w-4 h-4" /> }
    ];
    const sidebarItems = isGuru
      ? allSidebarItems.filter((item) => ['dashboard', 'mapel', 'susulan', 'hasil_ujian'].includes(item.id))
      : allSidebarItems;

    return (
      <div className="h-screen overflow-hidden bg-slate-50 flex flex-row relative">
        <NotificationContainer notifications={notifications} onClose={removeNotification} />

        {/* Frozen Left Sidebar (Toggleable via 3-line button) */}
        <aside
          className={`h-screen bg-slate-900 text-slate-300 flex flex-col shrink-0 relative z-30 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] overflow-hidden ${
            sidebarOpen ? 'w-16 md:w-64 border-r border-slate-950' : 'w-0 border-r-0 pointer-events-none'
          }`}
          aria-hidden={!sidebarOpen}
        >
          <div className="p-3 md:p-4 border-b border-slate-950 flex items-center justify-center md:justify-start gap-2.5 bg-slate-950 shrink-0">
            {branding.logoSekolah ? (
              <img src={branding.logoSekolah} alt="Logo" className="h-8 w-8 object-contain bg-white rounded-lg p-0.5 shrink-0" />
            ) : (
              <div className="h-8 w-8 bg-blue-600 rounded-lg flex items-center justify-center text-white font-black text-xs shrink-0">CBT</div>
            )}
            <div className="overflow-hidden hidden md:block">
              <span className="block text-xs font-black text-white truncate uppercase tracking-wider font-display leading-tight">{branding.namaSekolah}</span>
              <span className="text-[9px] text-slate-500 font-bold uppercase tracking-wider block mt-0.5 leading-none truncate">{branding.judulKegiatan}</span>
            </div>
          </div>

          <nav className="flex-1 p-2 md:p-3.5 space-y-1 overflow-y-auto">
            {sidebarItems.map((item) => {
              const isActive = currentView === item.id;
              return (
                <button
                  id={`sidebar-item-${item.id}`}
                  key={item.id}
                  onClick={() => {
                    setPendingFilterTingkat(null);
                    setCurrentView(item.id);
                  }}
                  title={item.label}
                  className={`relative flex items-center justify-center md:justify-start gap-3 w-full px-2 md:px-3 py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-all duration-150 cursor-pointer ${
                    isActive
                      ? 'text-white shadow-xs'
                      : 'hover:bg-slate-800/80 text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {isActive && (
                    <span className="absolute inset-0 bg-blue-600 rounded-xl shadow-[0_2px_10px_-2px_rgba(37,99,235,0.5)] transition-all duration-150" />
                  )}
                  <span className="shrink-0 relative z-10">{item.icon}</span>
                  <span className="hidden md:inline truncate relative z-10">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-3 md:p-4 border-t border-slate-950 bg-slate-950/60 flex flex-col md:flex-row items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 overflow-hidden">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 font-bold text-xs uppercase ${isGuru ? 'bg-indigo-900 text-indigo-200' : 'bg-slate-800 text-slate-400'}`}>
                {isGuru ? 'GU' : 'AD'}
              </div>
              <div className="overflow-hidden hidden md:block">
                <span className="block text-xs font-bold text-slate-200 leading-none truncate">
                  {isGuru ? 'Guru Pengajar' : 'Proktor Utama'}
                </span>
                <span className="text-[10px] text-slate-500 uppercase font-mono block mt-0.5 leading-none">
                  {isGuru ? 'Lihat & Unduh' : 'Super Admin'}
                </span>
              </div>
            </div>

            <button
              id="admin-logout-btn"
              onClick={handleLogout}
              className="p-1.5 rounded-lg hover:bg-red-500/20 text-red-500 hover:text-red-400 transition-colors duration-150 cursor-pointer"
              title="Keluar"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </aside>

        {/* Scrollable Right Workspace */}
        <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
          <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200/90 px-4 md:px-6 py-3.5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shrink-0 relative z-20">
            <div className="flex items-center gap-3 min-w-0">
              <button
                id="btn-toggle-sidebar"
                type="button"
                onClick={() => setSidebarOpen((prev) => !prev)}
                title={sidebarOpen ? 'Sembunyikan Sidebar' : 'Tampilkan Sidebar'}
                aria-label={sidebarOpen ? 'Sembunyikan Sidebar' : 'Tampilkan Sidebar'}
                className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition-colors duration-150 cursor-pointer shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-sm font-black text-slate-800 tracking-wider uppercase font-display leading-tight truncate">{branding.judulKegiatan}</h1>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mt-0.5 truncate">{branding.namaSekolah}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-bold text-blue-700 shrink-0">
              <UserCheck className="w-4 h-4 shrink-0" />
              <span>{isGuru ? 'Guru Aktif (Akses Lihat & Unduh)' : 'Proktor Aktif'}</span>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto relative z-10">
            <div className="p-4 md:p-8 max-w-7xl w-full mx-auto">
              <div key={currentView} className="cbt-fade-in">
                <Suspense fallback={lazyFallback}>
                  {renderAdminView()}
                </Suspense>
              </div>
            </div>
            <footer className="px-4 md:px-8 pb-6 pt-2 max-w-7xl w-full mx-auto text-center">
              <span className="text-[11px] font-semibold tracking-wide text-slate-400">
                create by mahika tech
              </span>
            </footer>
          </main>
        </div>
        {renderConfirmModal()}
      </div>
    );
  }

  // --- SISWA ACTIVE EXAM VIEW (FULLSCREEN, NO TRANSFORM CONTAINING-BLOCK WRAPPER) ---
  if (activeExamSubject && activeQuestions && activeQuestions.length > 0) {
    return (
      <div className="min-h-screen bg-slate-100 relative">
        <NotificationContainer notifications={notifications} onClose={removeNotification} />
        <Suspense
          fallback={
            <div className="min-h-screen bg-slate-100 flex items-center justify-center gap-3 text-slate-600 text-sm font-semibold">
              <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
              <span>Menyiapkan Lembar Soal Ujian...</span>
            </div>
          }
        >
          <StudentCBT
            siswa={user}
            mapel={activeExamSubject}
            initialQuestions={activeQuestions}
            initialSession={activeExamSession || undefined}
            onFinishExam={handleFinishExamCallback}
            onShowNotification={showNotification}
            logoSekolah={branding.logoSekolah}
            namaSekolah={branding.namaSekolah}
            antiKecuranganAktif={branding.antiKecuranganAktif}
            layarPenuhAktif={branding.layarPenuhAktif}
            autoSubmitExit={branding.autoSubmitExit}
            submitSpreadMaxSec={branding.sesiModeAktif ? (branding.antreanMuatDanKirimDetik ?? 10) : 0}
          />
        </Suspense>
        {renderConfirmModal()}
      </div>
    );
  }

  // --- SISWA PORTAL VIEW ---
  const todayWIB = new Date().toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col relative">
      <NotificationContainer notifications={notifications} onClose={removeNotification} />

      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4 flex justify-between items-center shrink-0 relative z-30">
        <div className="flex items-center gap-3 min-w-0">
          {branding.logoSekolah ? (
            <img src={branding.logoSekolah} alt="Logo" className="h-9 w-9 object-contain bg-slate-100 rounded-lg p-0.5 shrink-0" />
          ) : (
            <div className="h-9 w-9 bg-slate-900 text-white font-bold rounded-lg flex items-center justify-center shrink-0 text-xs font-display">
              CBT
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-sm font-black text-slate-900 font-display leading-tight uppercase truncate">{branding.judulKegiatan}</h1>
            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block mt-0.5 truncate">{branding.namaSekolah}</span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-mono text-slate-500 font-semibold hidden sm:inline tabular-nums">{todayWIB}</span>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-8 overflow-y-auto relative z-10">
        <div key="portal" className="cbt-fade-in">
          {renderStudentView()}
        </div>
      </main>
      <footer className="py-4 px-4 text-center border-t border-slate-200/70 bg-white/60 shrink-0">
        <span className="text-[11px] font-semibold tracking-wide text-slate-400">
          create by mahika tech
        </span>
      </footer>
      {renderConfirmModal()}
    </div>
  );
}
