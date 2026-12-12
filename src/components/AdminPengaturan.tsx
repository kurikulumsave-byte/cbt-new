/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { apiFetch, getApiBaseUrl, getAppMountBasePath } from '../utils/api';
import { realtimeClient } from '../utils/realtime';
import { TingkatKelas } from '../types';
import { fetchMasterTingkat, getCachedTingkatList, subscribeTingkatUpdates } from '../utils/tingkat';
import {
  Settings,
  Save,
  Upload,
  RefreshCw,
  Database,
  Users,
  BookOpen,
  Grid,
  Award,
  Activity,
  Trash2,
  ShieldAlert,
  X,
  Lock,
  User,
  Globe,
  Copy,
  Check,
  Code2,
  KeyRound,
  Eye,
  EyeOff,
  UserCog,
  HardDrive,
  Info,
  Clock,
  Layers,
  Download,
  Package
} from 'lucide-react';

interface AdminPengaturanProps {
  onShowNotification: (type: 'success' | 'error' | 'info', text: string) => void;
  onUpdateBranding: () => void;
}

interface DbTableUsage {
  key: string;
  label: string;
  rows: number;
  bytes: number;
  color: string;
}

interface DbMemoryStats {
  dbUsedBytes: number;
  dbQuotaBytes: number;
  dbRemainingBytes: number;
  dbPercentUsed: number;
  storageUsedBytes: number;
  storageQuotaBytes: number;
  storageRemainingBytes: number;
  storagePercentUsed: number;
  storageFileCount: number;
  tables: DbTableUsage[];
  insights: {
    soalWithImagesCount: number;
    soalImagesBytes: number;
    avgBytesPerSoal: number;
    avgBytesPerHasil: number;
    largestTableLabel: string;
    largestTableBytes: number;
    healthStatus: 'optimal' | 'perhatian' | 'kritis';
    notes: string[];
  };
}

interface DbStats {
  connected: boolean;
  siswa: number;
  mapel: number;
  soal: number;
  hasil: number;
  sesiAktif: number;
  availableClasses?: string[];
  memory?: DbMemoryStats;
}

interface StaffCredentialsSummary {
  adminUsername: string;
  karyawanUsername: string;
  hasCustomAdmin: boolean;
  hasCustomKaryawan: boolean;
  adminUpdatedAt: string | null;
  karyawanUpdatedAt: string | null;
}

function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const AdminPengaturan: React.FC<AdminPengaturanProps> = ({ onShowNotification, onUpdateBranding }) => {
  const [loading, setLoading] = useState(false);

  // Branding & Exam Config states
  const [namaSekolah, setNamaSekolah] = useState('');
  const [judulKegiatan, setJudulKegiatan] = useState('');
  const [logoSekolah, setLogoSekolah] = useState('');
  const [antiKecuranganAktif, setAntiKecuranganAktif] = useState(true);
  const [layarPenuhAktif, setLayarPenuhAktif] = useState(true);
  const [tampilNilai, setTampilNilai] = useState(false);
  const [autoSubmitExit, setAutoSubmitExit] = useState(false);

  // Pengaturan 2 Sesi (Login, Muat Soal & Kirim Jawaban)
  const [sesiModeAktif, setSesiModeAktif] = useState(false);
  const [sesiPembagian, setSesiPembagian] = useState<'otomatis' | 'kelas'>('otomatis');
  const [sesi1Kelas, setSesi1Kelas] = useState<string[]>([]);
  const [sesiKontrolMode, setSesiKontrolMode] = useState<'manual' | 'jadwal'>('manual');
  const [sesiAktifManual, setSesiAktifManual] = useState<'1' | '2' | 'semua'>('1');
  const [sesi1JamMulai, setSesi1JamMulai] = useState('07:30');
  const [sesi1JamSelesai, setSesi1JamSelesai] = useState('09:30');
  const [sesi2JamMulai, setSesi2JamMulai] = useState('10:00');
  const [sesi2JamSelesai, setSesi2JamSelesai] = useState('12:00');
  const [antreanMuatDanKirimDetik, setAntreanMuatDanKirimDetik] = useState(10);

  // Admin & Karyawan Account Management State
  const [staffSummary, setStaffSummary] = useState<StaffCredentialsSummary | null>(null);
  const [credTarget, setCredTarget] = useState<'admin' | 'karyawan'>('admin');
  const credTargetRef = useRef<'admin' | 'karyawan'>('admin');
  credTargetRef.current = credTarget;
  const [credNewUsername, setCredNewUsername] = useState('');
  const [credNewPassword, setCredNewPassword] = useState('');
  const [credCurrentAdminPassword, setCredCurrentAdminPassword] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [savingCred, setSavingCred] = useState(false);

  // Database Record & Memory Chart State
  const [dbStats, setDbStats] = useState<DbStats | null>(null);
  const [memoryChartTab, setMemoryChartTab] = useState<'database' | 'storage'>('database');
  const [hoveredTableKey, setHoveredTableKey] = useState<string | null>(null);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetUsername, setResetUsername] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resettingDb, setResettingDb] = useState(false);

  // Google Sites Embed Helper State
  const [siteUrl, setSiteUrl] = useState<string>(() => {
    const fallbackSharedUrl = 'https://ais-pre-lxg4f4stetkr3ntw77gbvm-705052598858.asia-southeast1.run.app';
    if (typeof window === 'undefined') return fallbackSharedUrl;
    const origin = window.location.origin;
    if (origin.includes('localhost') || origin.includes('127.0.0.1')) return fallbackSharedUrl;
    return `${origin.replace('://ais-dev-', '://ais-pre-')}${getAppMountBasePath()}`;
  });
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [embedMode, setEmbedMode] = useState<'portal' | 'iframe'>(() => {
    if (typeof window === 'undefined') return 'portal';
    const host = window.location.hostname;
    if (host.includes('localhost') || host.includes('127.0.0.1') || host.startsWith('ais-dev-') || host.startsWith('ais-pre-')) {
      return 'portal';
    }
    return 'iframe';
  });

  const [tingkatList, setTingkatList] = useState<TingkatKelas[]>(() => getCachedTingkatList());
  const [downloadingZip, setDownloadingZip] = useState<'update' | 'full' | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const isPreviewNodeEnvironment =
    typeof window !== 'undefined' &&
    (window.location.hostname.startsWith('ais-') ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  const handleDownloadHostingZip = async (type: 'update' | 'full') => {
    setDownloadingZip(type);
    const filename = type === 'full' ? 'cbt-public_html.zip' : 'cbt-update-hosting.zip';
    try {
      const res = await apiFetch(`/api/admin/download-hosting-zip?type=${type}`, { timeoutMs: 60000, retries: 0 });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        onShowNotification('error', err?.error || 'Paket ZIP hosting belum tersedia.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      onShowNotification('success', `File ${filename} berhasil diunduh.`);
    } catch {
      onShowNotification('error', 'Gagal mengunduh file paket hosting.');
    } finally {
      setDownloadingZip(null);
    }
  };

  const fetchSettingsAndStats = async () => {
    setLoading(true);
    try {
      const [resSettings, resStats, resCreds] = await Promise.all([
        apiFetch('/api/admin/settings'),
        apiFetch('/api/admin/db-stats'),
        apiFetch('/api/admin/staff-credentials')
      ]);
      if (resSettings.ok) {
        const data = await resSettings.json();
        setNamaSekolah(data.namaSekolah || '');
        setJudulKegiatan(data.judulKegiatan || '');
        setLogoSekolah(data.logoSekolah || '');
        setAntiKecuranganAktif(data.antiKecuranganAktif !== false);
        setLayarPenuhAktif(data.layarPenuhAktif !== false);
        setTampilNilai(!!data.tampilNilai);
        setAutoSubmitExit(!!data.autoSubmitExit);
        setSesiModeAktif(Boolean(data.sesiModeAktif));
        setSesiPembagian(data.sesiPembagian === 'kelas' ? 'kelas' : 'otomatis');
        setSesi1Kelas(Array.isArray(data.sesi1Kelas) ? data.sesi1Kelas : []);
        setSesiKontrolMode(data.sesiKontrolMode === 'jadwal' ? 'jadwal' : 'manual');
        setSesiAktifManual(
          data.sesiAktifManual === '2' || data.sesiAktifManual === 'semua' ? data.sesiAktifManual : '1'
        );
        setSesi1JamMulai(data.sesi1JamMulai || '07:30');
        setSesi1JamSelesai(data.sesi1JamSelesai || '09:30');
        setSesi2JamMulai(data.sesi2JamMulai || '10:00');
        setSesi2JamSelesai(data.sesi2JamSelesai || '12:00');
        setAntreanMuatDanKirimDetik(
          typeof data.antreanMuatDanKirimDetik === 'number' ? data.antreanMuatDanKirimDetik : 10
        );
      }
      if (resStats.ok) {
        const stats = await resStats.json();
        setDbStats(stats);
      }
      if (resCreds.ok) {
        const creds = await resCreds.json();
        setStaffSummary(creds);
        const activeTarget = credTargetRef.current;
        setCredNewUsername((prev) =>
          prev ? prev : activeTarget === 'admin' ? creds.adminUsername || 'admin' : creds.karyawanUsername || 'guru'
        );
      }
    } catch {
      onShowNotification('error', 'Gagal memuat pengaturan dari server database.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettingsAndStats();
    fetchMasterTingkat().then(setTingkatList);
    const unsubTingkat = subscribeTingkatUpdates(setTingkatList);
    const unsub = realtimeClient.subscribeDebounced(
      (ev) =>
        ev.type === 'db:config' ||
        ev.type === 'db:hasil' ||
        ev.type === 'db:sesi' ||
        ev.type === 'db:siswa' ||
        ev.type === 'db:mapel' ||
        ev.type === 'db:soal',
      () => fetchSettingsAndStats(),
      1800
    );
    return () => {
      unsub();
      unsubTingkat();
    };
  }, []);

  const handleSwitchCredTarget = (nextTarget: 'admin' | 'karyawan') => {
    setCredTarget(nextTarget);
    setCredNewPassword('');
    setCredCurrentAdminPassword('');
    if (staffSummary) {
      setCredNewUsername(
        nextTarget === 'admin' ? staffSummary.adminUsername || 'admin' : staffSummary.karyawanUsername || 'guru'
      );
    }
  };

  const handleSaveStaffCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = credNewUsername.trim();
    const cleanNewPass = credNewPassword.trim();
    const cleanCurAdminPass = credCurrentAdminPassword.trim();

    if (!cleanUser || cleanUser.length < 3) {
      onShowNotification('error', 'Username minimal 3 karakter (huruf/angka/._-).');
      return;
    }
    if (cleanNewPass && cleanNewPass.length < 6) {
      onShowNotification('error', 'Password baru minimal 6 karakter.');
      return;
    }
    if (!cleanCurAdminPass) {
      onShowNotification('error', 'Masukkan password admin saat ini untuk mengonfirmasi perubahan akun.');
      return;
    }

    setSavingCred(true);
    try {
      const res = await apiFetch('/api/admin/staff-credentials', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: credTarget,
          currentAdminPassword: cleanCurAdminPass,
          newUsername: cleanUser,
          newPassword: cleanNewPass
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        onShowNotification('error', data.error || 'Gagal menyimpan perubahan akun.');
        return;
      }
      setStaffSummary(data);
      setCredNewPassword('');
      setCredCurrentAdminPassword('');
      setCredNewUsername(credTarget === 'admin' ? data.adminUsername : data.karyawanUsername);
      onShowNotification('success', data.message || 'Kredensial akun berhasil diperbarui.');
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan saat menyimpan kredensial.');
    } finally {
      setSavingCred(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!namaSekolah || !judulKegiatan) {
      onShowNotification('error', 'Nama Sekolah dan Judul Kegiatan wajib diisi!');
      return;
    }

    try {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          namaSekolah: namaSekolah.trim(),
          judulKegiatan: judulKegiatan.trim(),
          logoSekolah,
          antiKecuranganAktif,
          layarPenuhAktif,
          tampilNilai,
          autoSubmitExit,
          sesiModeAktif,
          sesiPembagian,
          sesi1Kelas,
          sesiKontrolMode,
          sesiAktifManual,
          sesi1JamMulai,
          sesi1JamSelesai,
          sesi2JamMulai,
          sesi2JamSelesai,
          antreanMuatDanKirimDetik
        })
      });

      if (res.ok) {
        onShowNotification('success', 'Pengaturan identitas, keamanan & pembagian 2 sesi berhasil disimpan!');
        onUpdateBranding();
      } else {
        onShowNotification('error', 'Gagal menyimpan pengaturan.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan.');
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 1 * 1024 * 1024) {
      onShowNotification('error', 'Logo terlalu besar! Maksimal ukuran file logo adalah 1 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoSekolah(reader.result);
        onShowNotification('success', 'Logo sekolah berhasil diunggah.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleOpenResetModal = () => {
    setResetUsername('');
    setResetPassword('');
    setResetError('');
    setShowResetModal(true);
  };

  const handleConfirmResetDatabase = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');

    if (!resetUsername.trim() || !resetPassword.trim()) {
      setResetError('Username dan password admin wajib diisi untuk konfirmasi.');
      return;
    }

    setResettingDb(true);
    try {
      const res = await apiFetch('/api/admin/database/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: resetUsername.trim(),
          password: resetPassword.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setResetError(data.error || 'Username atau password admin tidak sesuai!');
        return;
      }

      setShowResetModal(false);
      setResetUsername('');
      setResetPassword('');
      setResetError('');
      onShowNotification('success', data.message || 'Seluruh data database berhasil dihapus.');
      await fetchSettingsAndStats();
      onUpdateBranding();
    } catch {
      setResetError('Terjadi kesalahan jaringan saat mereset database.');
    } finally {
      setResettingDb(false);
    }
  };

  const cleanSiteUrl = (siteUrl || '').trim().replace(/\/+$/, '');
  const cleanApiBaseUrl = getApiBaseUrl() || cleanSiteUrl;
  const isAiStudioProxyUrl = /:\/\/ais-(pre|dev)-/i.test(cleanSiteUrl);
  const escapeHtmlAttr = (val: string) =>
    val.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const safeSchoolName = escapeHtmlAttr(namaSekolah.trim() || 'PORTAL UJIAN CBT SEKOLAH');
  const safeActivityTitle = escapeHtmlAttr(judulKegiatan.trim() || 'Asesmen Berbasis Komputer (CBT Online)');

  const googleSitesPortalCode = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root {
      --obsidian: #08101f;
      --navy: #0f1e38;
      --royal: #1a3668;
      --gold: #d4a738;
      --gold-soft: #f5e6b8;
      --emerald: #059669;
      --emerald-bright: #10b981;
      --surface: #ffffff;
      --canvas: #f6f8fb;
      --ink: #0f172a;
      --muted: #475569;
      --subtle: #64748b;
      --line: #e2e8f0;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: transparent;
      color: var(--ink);
      padding: 14px;
      -webkit-font-smoothing: antialiased;
      line-height: 1.55;
    }
    .portal-shell {
      max-width: 1020px;
      margin: 0 auto;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 22px;
      overflow: hidden;
      box-shadow: 0 24px 60px -18px rgba(8, 16, 31, 0.16);
    }
    /* Luxury Executive Hero */
    .hero {
      position: relative;
      padding: 34px 36px 36px;
      color: #ffffff;
      background:
        radial-gradient(circle at 88% 12%, rgba(212, 167, 56, 0.18), transparent 36%),
        radial-gradient(circle at 12% 90%, rgba(16, 185, 129, 0.16), transparent 42%),
        linear-gradient(135deg, var(--obsidian) 0%, var(--navy) 55%, var(--royal) 100%);
      overflow: hidden;
    }
    .hero::before {
      content: '';
      position: absolute;
      inset: 0;
      background-image:
        linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
      background-size: 32px 32px;
      pointer-events: none;
    }
    .hero-top {
      position: relative;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 24px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      margin-bottom: 26px;
    }
    .brand-kicker {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--gold-soft);
    }
    .live-clock-box {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 10px 16px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.14);
      backdrop-filter: blur(8px);
    }
    .clock-date {
      font-size: 12px;
      color: #cbd5e1;
      text-align: right;
    }
    .clock-time {
      font-family: 'JetBrains Mono', monospace;
      font-size: 20px;
      font-weight: 700;
      color: #ffffff;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.03em;
      white-space: nowrap;
    }
    .clock-zone {
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
      font-weight: 700;
      color: var(--gold-soft);
      margin-left: 4px;
    }
    .hero-main {
      position: relative;
      display: grid;
      grid-template-columns: 1.45fr 1fr;
      gap: 28px;
      align-items: center;
    }
    .hero-title {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: clamp(24px, 3.4vw, 34px);
      font-weight: 800;
      line-height: 1.18;
      letter-spacing: -0.02em;
      color: #ffffff;
      margin-bottom: 10px;
      text-wrap: balance;
    }
    .hero-desc {
      font-size: 14.5px;
      color: #cbd5e1;
      max-width: 54ch;
      margin-bottom: 24px;
    }
    .hero-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px;
    }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 14px 28px;
      border-radius: 12px;
      background: linear-gradient(135deg, var(--emerald-bright) 0%, var(--emerald) 100%);
      color: #ffffff;
      text-decoration: none;
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.01em;
      border: 1px solid rgba(255, 255, 255, 0.22);
      box-shadow: 0 14px 30px -8px rgba(16, 185, 129, 0.5);
      transition: transform 0.16s ease, box-shadow 0.16s ease;
      white-space: nowrap;
    }
    .btn-primary:hover {
      transform: translateY(-2px);
      box-shadow: 0 18px 36px -8px rgba(16, 185, 129, 0.62);
    }
    .hero-anchors {
      display: flex;
      align-items: center;
      gap: 18px;
      font-size: 13px;
      font-weight: 600;
    }
    .hero-anchors a {
      color: #e2e8f0;
      text-decoration: none;
      border-bottom: 1px solid rgba(226, 232, 240, 0.3);
      padding-bottom: 2px;
      transition: color 0.15s ease, border-color 0.15s ease;
      white-space: nowrap;
    }
    .hero-anchors a:hover {
      color: var(--gold-soft);
      border-color: var(--gold-soft);
    }
    .hero-summary-card {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 16px;
      padding: 20px 22px;
      display: grid;
      gap: 14px;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.09);
      font-size: 13px;
    }
    .summary-row:last-child {
      padding-bottom: 0;
      border-bottom: 0;
    }
    .summary-label { color: #cbd5e1; }
    .summary-val {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-weight: 700;
      color: #ffffff;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    /* Body Sections */
    .section {
      padding: 30px 36px;
      border-top: 1px solid var(--line);
    }
    .section-muted {
      background: var(--canvas);
    }
    .section-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 20px;
    }
    .section-kicker {
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #1d4ed8;
      margin-bottom: 4px;
    }
    .section-title {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 20px;
      font-weight: 800;
      letter-spacing: -0.015em;
      color: var(--ink);
    }
    .schedule-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .seg-group {
      display: inline-flex;
      background: #e2e8f0;
      padding: 3px;
      border-radius: 10px;
      gap: 2px;
    }
    .seg-btn {
      border: 0;
      background: transparent;
      color: var(--muted);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      padding: 6px 12px;
      border-radius: 8px;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
      white-space: nowrap;
    }
    .seg-btn.active {
      background: #ffffff;
      color: var(--ink);
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
    }
    .btn-refresh {
      border: 1px solid var(--line);
      background: #ffffff;
      color: var(--ink);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      padding: 7px 14px;
      border-radius: 10px;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
      white-space: nowrap;
    }
    .btn-refresh:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
    }
    .schedule-table-wrap {
      border: 1px solid var(--line);
      border-radius: 14px;
      overflow-x: auto;
      background: #ffffff;
    }
    table.sched-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 13.5px;
    }
    .sched-table th {
      padding: 12px 16px;
      background: #f8fafc;
      border-bottom: 1px solid var(--line);
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--subtle);
      white-space: nowrap;
    }
    .sched-table td {
      padding: 14px 16px;
      border-bottom: 1px solid #f1f5f9;
      vertical-align: middle;
      font-variant-numeric: tabular-nums;
    }
    .sched-table tr:last-child td { border-bottom: 0; }
    .mapel-name {
      font-weight: 700;
      color: var(--ink);
    }
    .mono-cell {
      font-family: 'JetBrains Mono', monospace;
      font-size: 12.5px;
      color: var(--muted);
      white-space: nowrap;
    }
    .status-text {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      font-weight: 700;
      white-space: nowrap;
    }
    .status-live { color: #047857; }
    .status-upcoming { color: #b45309; }
    .status-done { color: #64748b; }
    .sched-state {
      padding: 28px 20px;
      text-align: center;
      color: var(--subtle);
      font-size: 13.5px;
    }
    /* Tata Tertib Editorial Grid */
    .rules-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }
    .rule-item {
      background: #ffffff;
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 18px 20px;
      display: flex;
      gap: 14px;
      align-items: flex-start;
    }
    .rule-num {
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      font-weight: 700;
      color: #1d4ed8;
      background: #eff6ff;
      border: 1px solid #dbeafe;
      width: 34px;
      height: 34px;
      border-radius: 9px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      font-variant-numeric: tabular-nums;
    }
    .rule-title {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 14px;
      font-weight: 700;
      color: var(--ink);
      margin-bottom: 4px;
    }
    .rule-body {
      font-size: 13px;
      color: var(--muted);
      line-height: 1.55;
    }
    .portal-footer {
      padding: 18px 36px;
      background: #ffffff;
      border-top: 1px solid var(--line);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12.5px;
      color: var(--subtle);
    }
    .portal-footer strong { color: var(--ink); }
    @media (max-width: 820px) {
      .hero { padding: 26px 20px 28px; }
      .hero-main { grid-template-columns: 1fr; gap: 20px; }
      .section { padding: 24px 20px; }
      .rules-grid { grid-template-columns: 1fr; }
      .portal-footer { padding: 16px 20px; }
      .clock-date { text-align: left; }
    }
    @media (max-width: 520px) {
      .btn-primary { width: 100%; }
      .live-clock-box { width: 100%; justify-content: space-between; }
    }
  </style>
</head>
<body>
  <div class="portal-shell">
    <header class="hero">
      <div class="hero-top">
        <div class="brand-kicker" id="school-kicker">${safeSchoolName}</div>
        <div class="live-clock-box" aria-live="polite">
          <div>
            <div class="clock-date" id="live-date-id">Memuat tanggal...</div>
          </div>
          <div>
            <span class="clock-time" id="live-clock-id">00:00:00</span><span class="clock-zone">WIB</span>
          </div>
        </div>
      </div>

      <div class="hero-main">
        <div>
          <h1 class="hero-title" id="activity-title">${safeActivityTitle}</h1>
          <p class="hero-desc" id="activity-desc">Pastikan perangkat terhubung ke internet stabil dan ikuti tata tertib resmi sebelum memasuki ruang ujian.</p>
          <div class="hero-actions">
            <a class="btn-primary" href="${cleanSiteUrl}" target="_blank" rel="noopener noreferrer">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
              <span>Masuk Ruang Ujian CBT</span>
            </a>
            <div class="hero-anchors">
              <a href="#jadwal-hari-ini">Jadwal Hari Ini</a>
              <a href="#tata-tertib">Tata Tertib</a>
            </div>
          </div>
        </div>

        <aside class="hero-summary-card" aria-label="Ringkasan Sesi Hari Ini">
          <div class="summary-row">
            <span class="summary-label">Jadwal Hari Ini</span>
            <span class="summary-val" id="summary-total-mapel">Memuat...</span>
          </div>
          <div class="summary-row">
            <span class="summary-label">Sedang Berlangsung</span>
            <span class="summary-val" id="summary-active-mapel">—</span>
          </div>
          <div class="summary-row">
            <span class="summary-label">Keamanan Ujian</span>
            <span class="summary-val">AES-256 &amp; Auto-Save</span>
          </div>
        </aside>
      </div>
    </header>

    <section class="section" id="jadwal-hari-ini">
      <div class="section-head">
        <div>
          <div class="section-kicker">Agenda Pelaksanaan</div>
          <h2 class="section-title">Jadwal Ujian Hari Ini</h2>
        </div>
        <div class="schedule-controls">
          <div class="seg-group" role="tablist" aria-label="Filter Jenjang">
            <button type="button" class="seg-btn active" data-tingkat="all">Semua</button>
${(tingkatList.filter((t) => String(t.status || 'Aktif').toLowerCase() !== 'nonaktif').length > 0
  ? tingkatList.filter((t) => String(t.status || 'Aktif').toLowerCase() !== 'nonaktif')
  : tingkatList)
  .map(
    (t) =>
      `            <button type="button" class="seg-btn" data-tingkat="${escapeHtmlAttr(t.id_tingkat)}">${escapeHtmlAttr(t.nama_tingkat)}</button>`
  )
  .join('\n')}
          </div>
          <button type="button" class="btn-refresh" id="btn-reload-schedule">Muat Ulang</button>
        </div>
      </div>

      <div class="schedule-table-wrap">
        <div id="schedule-container" class="sched-state">Mengambil jadwal ujian terbaru dari server...</div>
      </div>
    </section>

    <section class="section section-muted" id="tata-tertib">
      <div class="section-head">
        <div>
          <div class="section-kicker">Pedoman Resmi Peserta</div>
          <h2 class="section-title">Tata Tertib Ujian Online</h2>
        </div>
      </div>

      <div class="rules-grid">
        <div class="rule-item">
          <div class="rule-num">01</div>
          <div>
            <h3 class="rule-title">Autentikasi Kartu Peserta</h3>
            <p class="rule-body">Login menggunakan <strong>NIS</strong> dan password resmi yang tertera pada kartu ujian. Periksa nama, NIS, dan kelas sebelum memulai soal.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">02</div>
          <div>
            <h3 class="rule-title">Kesiapan Perangkat &amp; Jadwal</h3>
            <p class="rule-body">Pastikan perangkat memiliki daya baterai cukup, koneksi internet stabil, dan login sesuai jadwal mata pelajaran masing-masing kelas.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">03</div>
          <div>
            <h3 class="rule-title">Wajib Mode Layar Penuh</h3>
            <p class="rule-body">Selama ujian berlangsung, perangkat wajib tetap berada dalam mode layar penuh (fullscreen) menggunakan browser Google Chrome atau Safari terbaru.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">04</div>
          <div>
            <h3 class="rule-title">Larangan Berpindah Tab atau Aplikasi</h3>
            <p class="rule-body">Dilarang berpindah tab, meminimalkan layar, menyalin soal, atau mengambil tangkapan layar. Sistem mencatat pelanggaran secara otomatis.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">05</div>
          <div>
            <h3 class="rule-title">Penyimpanan Lokal &amp; Kirim Jawaban</h3>
            <p class="rule-body">Jawaban tersimpan otomatis di perangkat saat koneksi terganggu dan terenkripsi ke server. Pastikan menekan tombol <strong>Serahkan</strong> hingga muncul konfirmasi selesai.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">06</div>
          <div>
            <h3 class="rule-title">Sanksi &amp; Prosedur Susulan</h3>
            <p class="rule-body">Pelanggaran berulang atau melewati batas maksimal mengunci sesi ujian. Peserta wajib melapor kepada pengawas ruang untuk tindak lanjut.</p>
          </div>
        </div>
      </div>
    </section>

    <footer class="portal-footer">
      <span>Dikelola oleh Panitia Ujian · <strong id="footer-school-name">${safeSchoolName}</strong></span>
      <span>Waktu sinkronisasi otomatis mengikuti zona <strong>WIB (UTC+7)</strong></span>
    </footer>
  </div>

  <script>
    (function () {
      var API_BASE = '${cleanApiBaseUrl}';
      var serverOffsetMs = 0;
      var allSchedules = [];
      var activeTingkat = 'all';

      var hariList = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      var bulanList = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

      function getNowWibParts() {
        var now = new Date(Date.now() + serverOffsetMs);
        var wib = new Date(now.getTime() + 7 * 3600 * 1000);
        return {
          hari: hariList[wib.getUTCDay()],
          tgl: wib.getUTCDate(),
          bulan: bulanList[wib.getUTCMonth()],
          tahun: wib.getUTCFullYear(),
          hh: String(wib.getUTCHours()).padStart(2, '0'),
          mm: String(wib.getUTCMinutes()).padStart(2, '0'),
          ss: String(wib.getUTCSeconds()).padStart(2, '0')
        };
      }

      function tickClock() {
        var p = getNowWibParts();
        var dateEl = document.getElementById('live-date-id');
        var clockEl = document.getElementById('live-clock-id');
        if (dateEl) dateEl.textContent = p.hari + ', ' + p.tgl + ' ' + p.bulan + ' ' + p.tahun;
        if (clockEl) clockEl.textContent = p.hh + ':' + p.mm + ':' + p.ss;
      }

      function escapeHtml(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function extractTime(str) {
        if (!str) return '—';
        var m = String(str).match(/(\\d{2}:\\d{2})/);
        return m ? m[1] : String(str);
      }

      function renderScheduleTable() {
        var container = document.getElementById('schedule-container');
        if (!container) return;

        var filtered = allSchedules.filter(function (item) {
          return activeTingkat === 'all' || String(item.tingkat) === String(activeTingkat);
        });

        if (filtered.length === 0) {
          container.className = 'sched-state';
          container.textContent = activeTingkat === 'all'
            ? 'Belum ada jadwal ujian yang dijadwalkan untuk hari ini.'
            : 'Tidak ada jadwal ujian hari ini untuk Kelas ' + activeTingkat + '.';
          return;
        }

        var rowsHtml = filtered.map(function (item) {
          var mulai = extractTime(item.jadwal);
          var selesai = extractTime(item.jadwalSelesai);
          var rentang = item.jadwal ? (selesai !== '—' ? mulai + ' – ' + selesai + ' WIB' : mulai + ' WIB') : 'Sesuai Pengawas';
          var statusCls = item.status === 'berlangsung' ? 'status-live' : (item.status === 'akan_datang' ? 'status-upcoming' : 'status-done');
          var statusLabel = item.status === 'berlangsung' ? 'Sedang Berlangsung' : (item.status === 'akan_datang' ? 'Belum Dimulai' : 'Selesai');

          return '<tr>' +
            '<td class="mapel-name">' + escapeHtml(item.nama) + '</td>' +
            '<td class="mono-cell">Kelas ' + escapeHtml(item.tingkat) + '</td>' +
            '<td class="mono-cell">' + escapeHtml(rentang) + '</td>' +
            '<td class="mono-cell">' + escapeHtml(item.durasi) + ' Menit</td>' +
            '<td><span class="status-text ' + statusCls + '">' + statusLabel + '</span></td>' +
          '</tr>';
        }).join('');

        container.className = '';
        container.innerHTML =
          '<table class="sched-table">' +
            '<thead><tr><th>Mata Pelajaran</th><th>Jenjang</th><th>Waktu (WIB)</th><th>Durasi</th><th>Status</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>';
      }

      function loadTodaySchedule() {
        var container = document.getElementById('schedule-container');
        if (container && allSchedules.length === 0) {
          container.className = 'sched-state';
          container.textContent = 'Mengambil jadwal ujian terbaru dari server...';
        }
        fetch(API_BASE + '/api/public/today-schedule', { cache: 'no-store' })
          .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
          })
          .then(function (data) {
            if (data.serverTimeIso) {
              var srvMs = Date.parse(data.serverTimeIso);
              if (!isNaN(srvMs)) serverOffsetMs = srvMs - Date.now();
            }
            if (data.namaSekolah) {
              var sk = document.getElementById('school-kicker');
              var fs = document.getElementById('footer-school-name');
              if (sk) sk.textContent = data.namaSekolah;
              if (fs) fs.textContent = data.namaSekolah;
            }
            if (data.judulKegiatan) {
              var at = document.getElementById('activity-title');
              if (at) at.textContent = data.judulKegiatan;
            }
            allSchedules = Array.isArray(data.schedules) ? data.schedules : [];
            var activeCount = allSchedules.filter(function (s) { return s.status === 'berlangsung'; }).length;
            var totalEl = document.getElementById('summary-total-mapel');
            var activeEl = document.getElementById('summary-active-mapel');
            if (totalEl) totalEl.textContent = allSchedules.length + ' Mata Pelajaran';
            if (activeEl) activeEl.textContent = activeCount + ' Aktif';
            tickClock();
            renderScheduleTable();
          })
          .catch(function () {
            var totalEl = document.getElementById('summary-total-mapel');
            var activeEl = document.getElementById('summary-active-mapel');
            if (totalEl) totalEl.textContent = 'Cek di Ruang CBT';
            if (activeEl) activeEl.textContent = 'Terhubung ke Portal';
            if (container) {
              container.className = 'sched-state';
              container.textContent = 'Jadwal langsung dapat dilihat setelah masuk ke Ruang Ujian CBT atau klik Muat Ulang.';
            }
          });
      }

      var filterBtns = document.querySelectorAll('.seg-btn[data-tingkat]');
      filterBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeTingkat = btn.getAttribute('data-tingkat') || 'all';
          filterBtns.forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          renderScheduleTable();
        });
      });

      var reloadBtn = document.getElementById('btn-reload-schedule');
      if (reloadBtn) reloadBtn.addEventListener('click', loadTodaySchedule);

      tickClock();
      setInterval(tickClock, 1000);
      loadTodaySchedule();
      setInterval(loadTodaySchedule, 60000);
    })();
  </script>
</body>
</html>`;

  const googleSitesIframeCode = `<div style="width: 100%; max-width: 100%; overflow: hidden; border-radius: 14px; border: 1px solid #cbd5e1; background: #f8fafc;">
  <iframe
    src="${cleanSiteUrl}"
    title="Aplikasi CBT Ujian Online"
    style="width: 100%; height: 85vh; min-height: 760px; border: 0; display: block;"
    allow="fullscreen *; autoplay; clipboard-read; clipboard-write"
    allowfullscreen
    loading="lazy"
    referrerpolicy="strict-origin-when-cross-origin"
  ></iframe>
</div>`;

  const activeGoogleSitesCode = embedMode === 'portal' ? googleSitesPortalCode : googleSitesIframeCode;

  const handleCopyText = async (text: string, type: 'url' | 'embed') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'url') {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
        onShowNotification('success', 'URL Aplikasi berhasil disalin ke clipboard!');
      } else {
        setCopiedEmbed(true);
        setTimeout(() => setCopiedEmbed(false), 2000);
        onShowNotification('success', 'Kode Embed Google Sites berhasil disalin ke clipboard!');
      }
    } catch {
      onShowNotification('error', 'Gagal menyalin otomatis. Silakan blok teks lalu tekan Ctrl+C.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-800 font-display">Pengaturan Sekolah & Ujian</h2>
        <p className="text-sm text-slate-500">Sesuaikan identitas instansi, unggah logo sekolah, dan atur kebijakan keamanan ujian pada sistem.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: Branding & Exam Policy */}
        <div className="xl:col-span-7 space-y-6">
          <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-800 font-display flex items-center gap-2 border-b border-slate-100 pb-2.5">
              <Settings className="w-5 h-5 text-blue-600" />
              <span>Identitas & Kebijakan Ujian</span>
            </h3>

            <form onSubmit={handleSaveBranding} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Nama Instansi / Sekolah</label>
                <input
                  id="settings-school-name"
                  type="text"
                  placeholder="SMK NEGERI INDONESIA JAYA"
                  value={namaSekolah}
                  onChange={(e) => setNamaSekolah(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm font-semibold"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Judul Agenda Kegiatan Ujian</label>
                <input
                  id="settings-activity-title"
                  type="text"
                  placeholder="ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT"
                  value={judulKegiatan}
                  onChange={(e) => setJudulKegiatan(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm font-semibold text-slate-700"
                  required
                />
              </div>

              {/* Logo Upload */}
              <div className="flex gap-4 items-center bg-slate-50 p-4 rounded-lg border border-slate-100">
                <div className="w-16 h-16 rounded-lg bg-white border border-slate-200 shrink-0 flex items-center justify-center overflow-hidden p-1">
                  {logoSekolah ? (
                    <img src={logoSekolah} alt="Logo Sekolah" className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-[10px] text-slate-300 font-semibold text-center">No Logo</span>
                  )}
                </div>
                <div>
                  <span className="block text-xs font-bold text-slate-700">Logo Instansi Sekolah</span>
                  <p className="text-[10px] text-slate-400 mb-2">Unggah file logo PNG/JPG (Maksimal 1MB, rasio ideal 1:1).</p>
                  <button
                    id="btn-upload-logo"
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="flex items-center gap-1.5 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 px-3 py-1.5 rounded-md transition cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-slate-400" />
                    <span>Pilih Berkas Logo</span>
                  </button>
                  <input
                    id="settings-logo-file"
                    type="file"
                    ref={logoInputRef}
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Anti Cheating Toggle */}
              <div className="bg-red-50/50 rounded-lg p-4 border border-red-100/80 space-y-2">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="block text-xs font-bold text-red-700 uppercase">Anti-Kecurangan Tingkat Tinggi</span>
                    <p className="text-[10px] text-slate-500">Mendeteksi siswa yang berpindah tab/jendela saat ujian berlangsung.</p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer select-none">
                    <input
                      id="settings-anti-cheat-toggle"
                      type="checkbox"
                      checked={antiKecuranganAktif}
                      onChange={(e) => setAntiKecuranganAktif(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-600"></div>
                  </label>
                </div>
              </div>

              {/* Enforce Fullscreen Toggle */}
              <div className="bg-blue-50/50 rounded-lg p-4 border border-blue-100/80 space-y-2">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="block text-xs font-bold text-blue-700 uppercase">Wajibkan Layar Penuh (Fullscreen)</span>
                    <p className="text-[10px] text-slate-500">Meminta browser siswa masuk ke mode layar penuh saat ujian dimulai.</p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer select-none">
                    <input
                      id="settings-fullscreen-toggle"
                      type="checkbox"
                      checked={layarPenuhAktif}
                      onChange={(e) => setLayarPenuhAktif(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>
              </div>

              {/* Show Score Toggle */}
              <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 flex justify-between items-center gap-4">
                <div>
                  <span className="block text-xs font-bold text-slate-700 uppercase">Tampilkan Nilai Setelah Ujian</span>
                  <p className="text-[10px] text-slate-500">Menampilkan ringkasan skor otomatis kepada siswa setelah menyerahkan jawaban.</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer select-none shrink-0">
                  <input
                    id="settings-tampil-nilai-toggle"
                    type="checkbox"
                    checked={tampilNilai}
                    onChange={(e) => setTampilNilai(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                </label>
              </div>

              {/* Auto-Submit on Tab Leave / Minimize Toggle */}
              <div className="bg-amber-50/70 rounded-lg p-4 border border-amber-200/80 flex justify-between items-center gap-4">
                <div>
                  <span className="block text-xs font-bold text-amber-800 uppercase">Auto-Submit Saat Keluar Tab / Minimize</span>
                  <p className="text-[10px] text-slate-600 leading-relaxed mt-0.5">
                    Jika diaktifkan, siswa yang berpindah tab atau meminimalkan jendela langsung disubmit otomatis dengan jawaban yang sudah diisi (tetap memperoleh nilai) dan kembali ke halaman identitas siswa.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer select-none shrink-0">
                  <input
                    id="settings-auto-submit-exit-toggle"
                    type="checkbox"
                    checked={autoSubmitExit}
                    onChange={(e) => setAutoSubmitExit(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
                </label>
              </div>

              {/* Pengaturan 2 Sesi (Login, Muat Soal & Kirim Jawaban) */}
              <div className="bg-indigo-50/50 rounded-xl p-4 border border-indigo-200/80 space-y-4">
                <div className="flex justify-between items-center gap-4">
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="block text-xs font-bold text-indigo-900 uppercase">
                        Pengaturan 2 Sesi (Login, Muat Soal &amp; Kirim Jawaban)
                      </span>
                      <p className="text-[11px] text-slate-600 leading-relaxed mt-0.5">
                        Membagi 1.000 siswa menjadi Sesi 1 dan Sesi 2 saat login &amp; muat soal, serta menyebar antrean pengiriman jawaban agar server hosting 5 GB tetap ringan.
                      </p>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer select-none shrink-0">
                    <input
                      id="settings-2sesi-toggle"
                      type="checkbox"
                      checked={sesiModeAktif}
                      onChange={(e) => setSesiModeAktif(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                  </label>
                </div>

                {sesiModeAktif && (
                  <div className="space-y-4 pt-3 border-t border-indigo-200/70">
                    {/* 1. Metode Pembagian Sesi 1 vs Sesi 2 */}
                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase">
                        1. Cara Pembagian Peserta (Sesi 1 &amp; Sesi 2)
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setSesiPembagian('otomatis')}
                          className={`px-3 py-2 rounded-lg border text-left text-xs transition cursor-pointer ${
                            sesiPembagian === 'otomatis'
                              ? 'bg-white border-indigo-600 text-indigo-900 font-bold shadow-xs'
                              : 'bg-white/60 border-slate-200 text-slate-600 hover:bg-white'
                          }`}
                        >
                          Otomatis 50:50 per Kelas
                          <span className="block text-[10px] font-normal text-slate-500 mt-0.5">
                            Separuh kelas awal Sesi 1, separuh akhir Sesi 2
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSesiPembagian('kelas')}
                          className={`px-3 py-2 rounded-lg border text-left text-xs transition cursor-pointer ${
                            sesiPembagian === 'kelas'
                              ? 'bg-white border-indigo-600 text-indigo-900 font-bold shadow-xs'
                              : 'bg-white/60 border-slate-200 text-slate-600 hover:bg-white'
                          }`}
                        >
                          Pilih Manual Kelas Sesi 1
                          <span className="block text-[10px] font-normal text-slate-500 mt-0.5">
                            Tentukan kelas Sesi 1, sisanya otomatis Sesi 2
                          </span>
                        </button>
                      </div>

                      {sesiPembagian === 'kelas' && (
                        <div className="bg-white rounded-lg border border-indigo-100 p-3 space-y-2">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-slate-700">
                              Klik kelas yang masuk <strong>Sesi 1</strong> ({sesi1Kelas.length} dipilih):
                            </span>
                            {sesi1Kelas.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setSesi1Kelas([])}
                                className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                              >
                                Reset Pilihan
                              </button>
                            )}
                          </div>
                          {dbStats?.availableClasses && dbStats.availableClasses.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                              {dbStats.availableClasses.map((kelasName) => {
                                const selected = sesi1Kelas.some((k) => k.toLowerCase() === kelasName.toLowerCase());
                                return (
                                  <button
                                    key={kelasName}
                                    type="button"
                                    onClick={() =>
                                      setSesi1Kelas((prev) =>
                                        selected
                                          ? prev.filter((k) => k.toLowerCase() !== kelasName.toLowerCase())
                                          : [...prev, kelasName]
                                      )
                                    }
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                                      selected
                                        ? 'bg-indigo-600 border-indigo-600 text-white'
                                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    {kelasName} {selected ? '(S1)' : '(S2)'}
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-400">
                              Daftar kelas akan muncul otomatis setelah data siswa diimpor.
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 2. Kontrol Sesi Aktif (Manual vs Jadwal Jam WIB) */}
                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase">
                        2. Kontrol Buka Sesi (Login &amp; Muat Soal)
                      </label>
                      <div className="inline-flex bg-white p-1 rounded-lg border border-slate-200 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() => setSesiKontrolMode('manual')}
                          className={`flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                            sesiKontrolMode === 'manual'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Kontrol Manual Proktor
                        </button>
                        <button
                          type="button"
                          onClick={() => setSesiKontrolMode('jadwal')}
                          className={`flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                            sesiKontrolMode === 'jadwal'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Jadwal Jam Otomatis (WIB)
                        </button>
                      </div>

                      {sesiKontrolMode === 'manual' ? (
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { val: '1' as const, label: 'Buka Sesi 1', sub: 'Sesi 2 ditahan' },
                            { val: '2' as const, label: 'Buka Sesi 2', sub: 'Sesi 1 selesai' },
                            { val: 'semua' as const, label: 'Buka Sesi 1 & 2', sub: 'Semua boleh masuk' }
                          ].map((opt) => (
                            <button
                              key={opt.val}
                              type="button"
                              onClick={() => setSesiAktifManual(opt.val)}
                              className={`p-2.5 rounded-lg border text-center transition cursor-pointer ${
                                sesiAktifManual === opt.val
                                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                                  : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-300'
                              }`}
                            >
                              <span className="block text-xs font-bold">{opt.label}</span>
                              <span
                                className={`block text-[10px] mt-0.5 ${
                                  sesiAktifManual === opt.val ? 'text-emerald-100' : 'text-slate-400'
                                }`}
                              >
                                {opt.sub}
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white rounded-lg border border-indigo-100 p-3">
                          <div className="space-y-1.5">
                            <span className="text-[11px] font-bold text-indigo-800 flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" />
                              Jam Login &amp; Muat Soal Sesi 1 (WIB)
                            </span>
                            <div className="flex items-center gap-2">
                              <input
                                type="time"
                                value={sesi1JamMulai}
                                onChange={(e) => setSesi1JamMulai(e.target.value)}
                                className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-mono"
                              />
                              <span className="text-xs text-slate-400">s/d</span>
                              <input
                                type="time"
                                value={sesi1JamSelesai}
                                onChange={(e) => setSesi1JamSelesai(e.target.value)}
                                className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-mono"
                              />
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <span className="text-[11px] font-bold text-indigo-800 flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" />
                              Jam Login &amp; Muat Soal Sesi 2 (WIB)
                            </span>
                            <div className="flex items-center gap-2">
                              <input
                                type="time"
                                value={sesi2JamMulai}
                                onChange={(e) => setSesi2JamMulai(e.target.value)}
                                className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-mono"
                              />
                              <span className="text-xs text-slate-400">s/d</span>
                              <input
                                type="time"
                                value={sesi2JamSelesai}
                                onChange={(e) => setSesi2JamSelesai(e.target.value)}
                                className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-mono"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 3. Sebaran Antrean Muat Soal & Kirim Jawaban */}
                    <div className="bg-white rounded-lg border border-indigo-100 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <label htmlFor="settings-antrean-detik" className="block text-[11px] font-bold text-slate-700 uppercase">
                          3. Sebaran Gelombang Muat Soal &amp; Kirim Jawaban
                        </label>
                        <p className="text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                          Menyebar klik Mulai Kerjakan &amp; Serahkan Jawaban ke dalam 2 gelombang jeda pendek agar CPU/RAM hosting tidak macet.
                        </p>
                      </div>
                      <select
                        id="settings-antrean-detik"
                        value={antreanMuatDanKirimDetik}
                        onChange={(e) => setAntreanMuatDanKirimDetik(Number(e.target.value))}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 bg-slate-50 shrink-0 cursor-pointer"
                      >
                        <option value={0}>0 detik (Langsung)</option>
                        <option value={5}>Sebar 5 detik</option>
                        <option value={10}>Sebar 10 detik (Disarankan)</option>
                        <option value={15}>Sebar 15 detik</option>
                        <option value={20}>Sebar 20 detik</option>
                        <option value={30}>Sebar 30 detik</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 flex justify-end">
                <button
                  id="btn-save-branding"
                  type="submit"
                  className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2.5 rounded-xl shadow-xs transition-all duration-150 text-sm cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Simpan Pengaturan</span>
                </button>
              </div>
            </form>
          </div>

          {/* Account Credentials Manager: Admin & Karyawan (Guru) */}
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200/90 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <UserCog className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 font-display leading-tight">
                    Ubah Akun Admin &amp; Karyawan
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Perbarui username dan password masuk untuk Proktor Admin maupun Karyawan/Guru
                  </p>
                </div>
              </div>

              <div className="inline-flex bg-slate-100 p-1 rounded-xl shrink-0">
                <button
                  id="btn-tab-cred-admin"
                  type="button"
                  onClick={() => handleSwitchCredTarget('admin')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer ${
                    credTarget === 'admin'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Akun Admin
                </button>
                <button
                  id="btn-tab-cred-karyawan"
                  type="button"
                  onClick={() => handleSwitchCredTarget('karyawan')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer ${
                    credTarget === 'karyawan'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Akun Karyawan
                </button>
              </div>
            </div>

            <AnimatePresence mode="wait">
              <motion.form
                key={credTarget}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                onSubmit={handleSaveStaffCredentials}
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs">
                  <span className="text-slate-600 font-medium">
                    {credTarget === 'admin' ? 'Username Admin Aktif:' : 'Username Karyawan / Guru Aktif:'}
                  </span>
                  <span className="font-mono font-bold text-slate-900">
                    {staffSummary
                      ? credTarget === 'admin'
                        ? staffSummary.adminUsername
                        : staffSummary.karyawanUsername
                      : '—'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="staff-cred-username" className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                      Username {credTarget === 'admin' ? 'Admin' : 'Karyawan'} Baru
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                      <input
                        id="staff-cred-username"
                        type="text"
                        required
                        minLength={3}
                        maxLength={50}
                        value={credNewUsername}
                        onChange={(e) => setCredNewUsername(e.target.value)}
                        placeholder={credTarget === 'admin' ? 'Misal: admin' : 'Misal: guru'}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-sm font-semibold text-slate-800 transition-all duration-150"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="staff-cred-new-password" className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                      Password Baru (Opsional)
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                      <input
                        id="staff-cred-new-password"
                        type={showNewPass ? 'text' : 'password'}
                        minLength={6}
                        maxLength={100}
                        value={credNewPassword}
                        onChange={(e) => setCredNewPassword(e.target.value)}
                        placeholder="Kosongkan jika tetap sama"
                        className="w-full pl-9 pr-9 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-sm font-mono text-slate-800 transition-all duration-150"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPass((p) => !p)}
                        className="absolute right-2.5 top-2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                        aria-label={showNewPass ? 'Sembunyikan password baru' : 'Tampilkan password baru'}
                      >
                        {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="staff-cred-current-password" className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Konfirmasi Password Admin Saat Ini <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      id="staff-cred-current-password"
                      type={showCurrentPass ? 'text' : 'password'}
                      required
                      value={credCurrentAdminPassword}
                      onChange={(e) => setCredCurrentAdminPassword(e.target.value)}
                      placeholder="Masukkan password admin aktif untuk menyimpan perubahan"
                      className="w-full pl-9 pr-9 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-sm font-mono text-slate-800 transition-all duration-150"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPass((p) => !p)}
                      className="absolute right-2.5 top-2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label={showCurrentPass ? 'Sembunyikan konfirmasi password' : 'Tampilkan konfirmasi password'}
                    >
                      {showCurrentPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Password disimpan terenkripsi menggunakan scrypt dan langsung berlaku pada login berikutnya.
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-100 flex justify-end">
                  <button
                    id="btn-save-staff-credentials"
                    type="submit"
                    disabled={savingCred}
                    className="flex items-center gap-1.5 bg-slate-900 hover:bg-blue-600 disabled:opacity-60 text-white font-semibold px-5 py-2.5 rounded-xl shadow-xs transition-all duration-150 text-xs cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {savingCred
                        ? 'Menyimpan...'
                        : credTarget === 'admin'
                          ? 'Simpan Akun Admin'
                          : 'Simpan Akun Karyawan'}
                    </span>
                  </button>
                </div>
              </motion.form>
            </AnimatePresence>
          </div>
        </div>

        {/* Right Column: Database Record Summary + Memory Usage Charts */}
        <div className="xl:col-span-5 space-y-6">
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200/90 p-6 space-y-5">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <Database className="w-5 h-5 text-emerald-600" />
                <div>
                  <h3 className="text-base font-bold text-slate-800 font-display">Status &amp; Statistik Basis Data</h3>
                  <p className="text-[11px] text-slate-400">Statistik entitas, penggunaan memori &amp; kapasitas hosting</p>
                </div>
              </div>
              <button
                type="button"
                onClick={fetchSettingsAndStats}
                className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-slate-50 transition-colors duration-150 cursor-pointer"
                title="Muat Ulang Statistik Database"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/70">
                <div className="flex items-center gap-2 text-blue-600 mb-1">
                  <Users className="w-4 h-4" />
                  <span className="text-[10px] font-bold uppercase text-slate-500">Data Siswa</span>
                </div>
                <span className="text-xl font-black text-slate-800 font-display">
                  {dbStats ? dbStats.siswa.toLocaleString('id-ID') : '—'}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/70">
                <div className="flex items-center gap-2 text-indigo-600 mb-1">
                  <BookOpen className="w-4 h-4" />
                  <span className="text-[10px] font-bold uppercase text-slate-500">Mata Pelajaran</span>
                </div>
                <span className="text-xl font-black text-slate-800 font-display">
                  {dbStats ? dbStats.mapel.toLocaleString('id-ID') : '—'}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/70">
                <div className="flex items-center gap-2 text-amber-600 mb-1">
                  <Grid className="w-4 h-4" />
                  <span className="text-[10px] font-bold uppercase text-slate-500">Butir Soal</span>
                </div>
                <span className="text-xl font-black text-slate-800 font-display">
                  {dbStats ? dbStats.soal.toLocaleString('id-ID') : '—'}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/70">
                <div className="flex items-center gap-2 text-emerald-600 mb-1">
                  <Award className="w-4 h-4" />
                  <span className="text-[10px] font-bold uppercase text-slate-500">Hasil Tersimpan</span>
                </div>
                <span className="text-xl font-black text-slate-800 font-display">
                  {dbStats ? dbStats.hasil.toLocaleString('id-ID') : '—'}
                </span>
              </div>
            </div>

            <div className="px-4 py-3 rounded-xl bg-blue-50/70 border border-blue-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Activity className="w-4 h-4 text-blue-600" />
                <span className="text-xs font-semibold text-blue-900">Sesi Ujian Tercatat</span>
              </div>
              <span className="text-sm font-black text-blue-700 font-mono tabular-nums">
                {dbStats ? dbStats.sesiAktif.toLocaleString('id-ID') : '—'}
              </span>
            </div>

            {/* Database & Storage Chart Section */}
            {dbStats?.memory && (() => {
              const mem = dbStats.memory;
              const isDbTab = memoryChartTab === 'database';
              const usedBytes = isDbTab ? mem.dbUsedBytes : mem.storageUsedBytes;
              const quotaBytes = isDbTab ? mem.dbQuotaBytes : mem.storageQuotaBytes;
              const remainBytes = isDbTab ? mem.dbRemainingBytes : mem.storageRemainingBytes;
              const pctUsed = isDbTab ? mem.dbPercentUsed : mem.storagePercentUsed;

              const ringRadius = 46;
              const ringCirc = 2 * Math.PI * ringRadius;
              const visualPct = usedBytes > 0 ? Math.max(1.5, pctUsed) : 0;
              const usedArc = (visualPct / 100) * ringCirc;
              const ringColor =
                pctUsed >= 85 ? '#dc2626' : pctUsed >= 65 ? '#d97706' : isDbTab ? '#2563eb' : '#059669';

              const totalTableBytes = Math.max(
                1,
                mem.tables.reduce((acc, t) => acc + t.bytes, 0)
              );

              return (
                <div className="pt-3 border-t border-slate-100 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <HardDrive className="w-4 h-4 text-blue-600" />
                      <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                        Kapasitas &amp; Memori Terpakai
                      </span>
                    </div>

                    <div className="inline-flex bg-slate-100 p-0.5 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setMemoryChartTab('database')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all duration-150 cursor-pointer ${
                          isDbTab ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Database ({formatBytes(mem.dbQuotaBytes)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setMemoryChartTab('storage')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all duration-150 cursor-pointer ${
                          !isDbTab ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Total Hosting ({formatBytes(mem.storageQuotaBytes)})
                      </button>
                    </div>
                  </div>

                  {/* Donut Ring Gauge + Memory Split Numbers */}
                  <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 flex flex-col sm:flex-row items-center gap-5 tabular-nums">
                    <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
                      <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                        <circle
                          cx="60"
                          cy="60"
                          r={ringRadius}
                          fill="none"
                          stroke="#e2e8f0"
                          strokeWidth="12"
                        />
                        <circle
                          cx="60"
                          cy="60"
                          r={ringRadius}
                          fill="none"
                          stroke={ringColor}
                          strokeWidth="12"
                          strokeDasharray={`${usedArc} ${ringCirc}`}
                          strokeDashoffset={0}
                          strokeLinecap="round"
                          className="transition-all duration-500"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-lg font-black text-slate-900 font-display leading-none">
                          {pctUsed < 0.01 && usedBytes > 0 ? '<0.01%' : `${pctUsed}%`}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-400 mt-1">
                          {isDbTab ? 'DB MySQL' : 'Hosting Terpakai'}
                        </span>
                      </div>
                    </div>

                    <div className="flex-1 w-full space-y-2.5 text-xs">
                      <div className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-200/80">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2.5 h-2.5 rounded-xs shrink-0 ${
                              pctUsed >= 85
                                ? 'bg-red-600'
                                : pctUsed >= 65
                                  ? 'bg-amber-600'
                                  : isDbTab
                                    ? 'bg-blue-600'
                                    : 'bg-emerald-600'
                            }`}
                          />
                          <span className="font-semibold text-slate-600">Sudah Terpakai</span>
                        </div>
                        <span className="font-bold text-slate-900 font-mono">{formatBytes(usedBytes)}</span>
                      </div>

                      <div className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-200/80">
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 shrink-0" />
                          <span className="font-semibold text-slate-600">Belum Terpakai</span>
                        </div>
                        <span className="font-bold text-emerald-700 font-mono">{formatBytes(remainBytes)}</span>
                      </div>

                      <div className="flex items-center justify-between px-1 text-[11px] text-slate-500">
                        <span>{isDbTab ? 'Kuota Disk Hosting' : `File Web & Esai (${mem.storageFileCount} berkas)`}</span>
                        <span className="font-mono font-semibold text-slate-700">{formatBytes(quotaBytes)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Per-Table Memory Distribution Bar Chart */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-700 uppercase tracking-wide">
                        Rincian Memori per Tabel
                      </span>
                      <span className="font-mono text-slate-400 tabular-nums">
                        Total {formatBytes(mem.dbUsedBytes)}
                      </span>
                    </div>

                    <div className="space-y-2 tabular-nums">
                      {mem.tables.map((tbl) => {
                        const sharePct = Math.round((tbl.bytes / totalTableBytes) * 100);
                        const barWidth = tbl.bytes > 0 ? Math.max(6, Math.round((tbl.bytes / totalTableBytes) * 200)) : 0;
                        const isHovered = hoveredTableKey === tbl.key;

                        return (
                          <div
                            key={tbl.key}
                            onMouseEnter={() => setHoveredTableKey(tbl.key)}
                            onMouseLeave={() => setHoveredTableKey(null)}
                            className={`p-2.5 rounded-xl border transition-colors duration-150 ${
                              isHovered ? 'border-blue-300 bg-blue-50/30' : 'border-slate-100 bg-slate-50/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-semibold text-slate-800 truncate">{tbl.label}</span>
                                <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                  ({tbl.rows.toLocaleString('id-ID')} baris)
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                                <span className="font-bold text-slate-800">{formatBytes(tbl.bytes)}</span>
                                <span className="text-slate-400 w-9 text-right">{sharePct}%</span>
                              </div>
                            </div>
                            <svg viewBox="0 0 200 6" className="w-full h-1.5 block" preserveAspectRatio="none">
                              <rect x="0" y="0" width="200" height="6" rx="3" fill="#e2e8f0" />
                              <rect x="0" y="0" width={barWidth} height="6" rx="3" fill={tbl.color} />
                            </svg>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Operational Insights ("Hal yang perlu diketahui") */}
                  <div className="rounded-xl bg-slate-900 text-slate-200 p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-white">
                        <Info className="w-4 h-4 text-blue-400 shrink-0" />
                        <span>Hal yang Perlu Diketahui</span>
                      </div>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                          mem.insights.healthStatus === 'kritis'
                            ? 'bg-red-500/20 text-red-300'
                            : mem.insights.healthStatus === 'perhatian'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        Kapasitas {mem.insights.healthStatus === 'kritis' ? 'Hampir Penuh' : mem.insights.healthStatus === 'perhatian' ? 'Sedang' : 'Optimal'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-800/80 rounded-lg p-2.5 tabular-nums">
                      <div>
                        <span className="text-slate-400 block">Tabel Terbesar</span>
                        <span className="font-bold text-white block truncate">{mem.insights.largestTableLabel}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Rata-rata / Soal</span>
                        <span className="font-bold text-blue-300 font-mono block">
                          {formatBytes(mem.insights.avgBytesPerSoal)}
                        </span>
                      </div>
                    </div>

                    <ul className="space-y-1 text-[11px] text-slate-300 leading-relaxed list-disc pl-4">
                      {mem.insights.notes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })()}

            {/* Danger Zone: Delete Database Row Data Only */}
            <div className="pt-4 border-t border-slate-100">
              <div className="rounded-xl border border-red-200 bg-red-50/60 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-bold text-red-800 uppercase tracking-wide">Hapus Semua Isi Data Database</h4>
                    <p className="text-[11px] text-red-700/80 leading-relaxed mt-0.5">
                      Hanya menghapus isi data Siswa, Mata Pelajaran, Bank Soal, Hasil Ujian, dan Sesi Ujian. <strong>Struktur tabel database dan pengaturan sekolah tetap utuh</strong> sehingga tidak perlu setup ulang.
                    </p>
                  </div>
                </div>
                <button
                  id="btn-open-reset-database"
                  type="button"
                  onClick={handleOpenResetModal}
                  className="w-full inline-flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 text-white font-semibold px-4 py-2.5 rounded-xl shadow-xs transition-colors duration-150 text-xs cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Hapus Isi Data Database</span>
                </button>
              </div>
            </div>
          </div>

          {isPreviewNodeEnvironment && (
            <div className="bg-white rounded-xl shadow-sm border border-emerald-200/80 p-6 space-y-4">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                <Package className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-slate-800 font-display">
                    Unduh File Upload Hosting (public_html)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Paket build produksi siap ekstrak ke folder <span className="font-mono font-semibold">public_html</span> di Virtualmin / cPanel
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  id="btn-download-hosting-update"
                  type="button"
                  disabled={downloadingZip !== null}
                  onClick={() => handleDownloadHostingZip('update')}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                >
                  {downloadingZip === 'update' ? (
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>Unduh Update Aman (Tanpa timpa config.php)</span>
                </button>

                <button
                  id="btn-download-hosting-full"
                  type="button"
                  disabled={downloadingZip !== null}
                  onClick={() => handleDownloadHostingZip('full')}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 text-slate-800 text-xs font-bold transition cursor-pointer"
                >
                  {downloadingZip === 'full' ? (
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>Unduh Paket Lengkap Instalasi Baru</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Untuk hosting yang sudah berjalan, gunakan tombol hijau (<strong>Update Aman</strong>): hapus folder <span className="font-mono">assets/</span> lama di <span className="font-mono">public_html</span>, lalu upload &amp; ekstrak <span className="font-mono">cbt-update-hosting.zip</span> agar <span className="font-mono">api/config.php</span> tidak tertimpa.
              </p>
            </div>
          )}

          {/* Blogger & Google Sites Integration Helper Card */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6 space-y-4">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <Globe className="w-5 h-5 text-blue-600 shrink-0" />
              <div>
                <h3 className="text-base font-bold text-slate-800 font-display">Integrasi Blogger & Google Sites</h3>
                <p className="text-[11px] text-slate-400">Salin URL atau kode HTML siap pakai untuk ditempel di Blogger maupun Google Sites</p>
              </div>
            </div>

            <div>
              <label htmlFor="google-sites-url-input" className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                URL Publik Aplikasi (Shared URL)
              </label>
              <div className="flex gap-2">
                <input
                  id="google-sites-url-input"
                  type="url"
                  value={siteUrl}
                  onChange={(e) => setSiteUrl(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-700 focus:outline-none focus:border-blue-500"
                />
                <button
                  id="btn-copy-gsites-url"
                  type="button"
                  onClick={() => handleCopyText(cleanSiteUrl, 'url')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                  <span>{copiedUrl ? 'Tersalin' : 'Salin URL'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setEmbedMode('portal')}
                className={`flex-1 px-3 py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  embedMode === 'portal' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                Kartu Portal Blogger/Sites (Pasti Muncul)
              </button>
              <button
                type="button"
                onClick={() => setEmbedMode('iframe')}
                className={`flex-1 px-3 py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  embedMode === 'iframe' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                Iframe Penuh (Hosting Sendiri)
              </button>
            </div>

            {isAiStudioProxyUrl && embedMode === 'iframe' && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-900 leading-relaxed">
                <strong>Catatan Penting Iframe:</strong> URL preview sementara terkadang dibatasi header iframe oleh browser pada blog pihak ketiga. Untuk Blogger HP &amp; Desktop tanpa kendala, gunakan tab <strong>Kartu Portal Blogger/Sites</strong>, atau gunakan domain hosting Anda sendiri pada kolom URL di atas.
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="google-sites-embed-code" className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 uppercase">
                  <Code2 className="w-3.5 h-3.5 text-blue-600" />
                  <span>{embedMode === 'portal' ? 'Kode HTML Portal (Blogger & Sites)' : 'Kode HTML Iframe Layar Penuh'}</span>
                </label>
                <button
                  id="btn-copy-gsites-embed"
                  type="button"
                  onClick={() => handleCopyText(activeGoogleSitesCode, 'embed')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedEmbed ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedEmbed ? 'Kode Tersalin!' : 'Salin Kode HTML'}</span>
                </button>
              </div>
              <textarea
                id="google-sites-embed-code"
                readOnly
                rows={8}
                value={activeGoogleSitesCode}
                onClick={(e) => (e.target as HTMLTextAreaElement).select()}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-900 text-emerald-300 font-mono text-[11px] leading-relaxed focus:outline-none resize-none"
              />
            </div>

            <div className="rounded-lg bg-blue-50/70 border border-blue-100 p-3 text-[11px] text-slate-600 space-y-1">
              <p className="font-bold text-blue-900">Cara Pasang di Google Sites &amp; Blogger:</p>
              <p><strong>Google Sites:</strong> Buka halaman Sites → klik <strong>Sisipkan (Insert) → Sematkan (Embed) → Sematkan Kode</strong> → tempel kode HTML di atas → klik <strong>Berikutnya → Sisipkan</strong>.</p>
              <p><strong>Blogger:</strong> Buka <strong>Halaman Baru</strong> → ubah ke <strong>Tampilan HTML (&lt;&gt;)</strong> → tempel kode HTML di atas → klik <strong>Publikasikan</strong>.</p>
            </div>
          </div>
        </div>
      </div>

      {/* Admin Credential Confirmation Modal for Deleting Database Data Only */}
      {showResetModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9990] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-db-modal-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
            >
              <div className="flex items-center justify-between px-5 py-4 bg-red-600 text-white">
                <div className="flex items-center gap-2.5">
                  <ShieldAlert className="w-5 h-5 shrink-0" />
                  <h3 id="reset-db-modal-title" className="font-bold text-sm font-display">
                    Konfirmasi Hapus Isi Data Database
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => !resettingDb && setShowResetModal(false)}
                  className="p-1 rounded-lg hover:bg-red-700/80 text-white/90 hover:text-white transition cursor-pointer"
                  aria-label="Tutup modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmResetDatabase} className="p-5 space-y-4">
                <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-900 space-y-1.5">
                  <p className="font-bold">Hanya isi data yang dihapus (tabel tetap utuh)!</p>
                  <p className="text-red-800 leading-relaxed">
                    Seluruh baris data pada <span className="font-semibold">Siswa</span>, <span className="font-semibold">Mata Pelajaran</span>, <span className="font-semibold">Bank Soal</span>, <span className="font-semibold">Hasil Ujian</span>, dan <span className="font-semibold">Sesi Ujian</span> akan dikosongkan. Struktur tabel database dan pengaturan sekolah tetap aman sehingga tidak perlu setup ulang.
                  </p>
                </div>

              <div className="space-y-3">
                <div>
                  <label htmlFor="reset-admin-username" className="block text-xs font-semibold text-slate-700 mb-1">
                    User Admin
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      id="reset-admin-username"
                      type="text"
                      autoComplete="username"
                      placeholder="Masukkan username admin"
                      value={resetUsername}
                      onChange={(e) => setResetUsername(e.target.value)}
                      disabled={resettingDb}
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-red-500 text-sm"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reset-admin-password" className="block text-xs font-semibold text-slate-700 mb-1">
                    Password Admin
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      id="reset-admin-password"
                      type="password"
                      autoComplete="current-password"
                      placeholder="Masukkan password admin"
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      disabled={resettingDb}
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-red-500 text-sm"
                      required
                    />
                  </div>
                </div>
              </div>

              {resetError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700">
                  {resetError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  id="btn-cancel-reset-database"
                  type="button"
                  disabled={resettingDb}
                  onClick={() => setShowResetModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  id="btn-confirm-reset-database"
                  type="submit"
                  disabled={resettingDb}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  {resettingDb ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menghapus Database...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Semua Data</span>
                    </>
                  )}
                </button>
              </div>
            </form>
            </motion.div>
        </div>,
        document.body
      )}
    </div>
  );
};
