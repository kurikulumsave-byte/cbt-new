/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Eye,
  EyeOff,
  RefreshCw,
  Save,
  Sparkles,
  Terminal,
  AlertTriangle
} from 'lucide-react';
import { NotificationType } from './Notification';

interface SchemaDiagnostics {
  connected: boolean;
  tablesReady: boolean;
  missingTables: string[];
  bucketReady: boolean;
}

interface DeveloperPortalProps {
  devToken: string;
  onClose: () => void;
  onShowNotification: (type: NotificationType, text: string) => void;
  onDatabaseConfigured?: () => void;
}

export const DeveloperPortal: React.FC<DeveloperPortalProps> = ({
  devToken,
  onClose,
  onShowNotification,
  onDatabaseConfigured
}) => {
  const [loadingSql, setLoadingSql] = useState(true);
  const [sqlLoadError, setSqlLoadError] = useState('');
  const [sqlSchema, setSqlSchema] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);

  // 1-Click Config States
  const [oneClickLoading, setOneClickLoading] = useState(false);
  const [oneClickLoaded, setOneClickLoaded] = useState(false);
  const [loadedUrl, setLoadedUrl] = useState('');
  const [loadedServiceKey, setLoadedServiceKey] = useState('');
  const [loadedAnonKey, setLoadedAnonKey] = useState('');
  const [showOneClickKeys, setShowOneClickKeys] = useState(false);
  const [savingOneClick, setSavingOneClick] = useState(false);

  // Manual Config States (hidden by default)
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualUrl, setManualUrl] = useState('');
  const [manualServiceKey, setManualServiceKey] = useState('');
  const [manualAnonKey, setManualAnonKey] = useState('');
  const [showManualKeys, setShowManualKeys] = useState(false);
  const [savingManual, setSavingManual] = useState(false);

  const [diagnostics, setDiagnostics] = useState<SchemaDiagnostics | null>(null);

  const fetchSqlSchema = async () => {
    setLoadingSql(true);
    setSqlLoadError('');
    try {
      const res = await apiFetch('/api/dev/sql-schema', {
        headers: {
          'X-Dev-Token': devToken
        }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setSqlLoadError(data.error || 'Sesi Developer tidak valid atau kedaluwarsa.');
        return;
      }
      setSqlSchema(data.sqlSchema || '');
    } catch {
      setSqlLoadError('Gagal terhubung ke server untuk memuat halaman Setup.');
    } finally {
      setLoadingSql(false);
    }
  };

  useEffect(() => {
    fetchSqlSchema();
  }, [devToken]);

  const handleCopySql = async () => {
    if (!sqlSchema) return;
    try {
      await navigator.clipboard.writeText(sqlSchema);
      setCopiedSql(true);
      onShowNotification('success', 'Kode SQL Supabase berhasil disalin.');
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      onShowNotification('error', 'Gagal menyalin otomatis. Silakan blok dan salin manual.');
    }
  };

  const handleLoadOneClickConfig = async () => {
    setOneClickLoading(true);
    try {
      const res = await apiFetch('/api/dev/one-click-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Dev-Token': devToken
        },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onShowNotification('error', data.error || 'Gagal memuat konfigurasi Supabase 1-Klik.');
        return;
      }
      setLoadedUrl(data.supabaseUrl || '');
      setLoadedServiceKey(data.serviceRoleKey || '');
      setLoadedAnonKey(data.anonKey || '');
      setOneClickLoaded(true);
      if (data.diagnostics) {
        setDiagnostics(data.diagnostics);
      }
      onShowNotification('success', 'Konfigurasi URL & Key Supabase berhasil dimuat. Klik Simpan untuk mengaktifkan.');
    } catch {
      onShowNotification('error', 'Gangguan koneksi saat memuat konfigurasi Supabase.');
    } finally {
      setOneClickLoading(false);
    }
  };

  const saveSupabaseConfig = async (
    payload: { supabaseUrl: string; serviceRoleKey: string; anonKey: string },
    source: 'one-click' | 'manual'
  ) => {
    if (source === 'one-click') setSavingOneClick(true);
    else setSavingManual(true);

    try {
      const res = await apiFetch('/api/dev/save-supabase-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Dev-Token': devToken
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onShowNotification('error', data.error || 'Gagal menyimpan konfigurasi Supabase.');
        return;
      }
      if (data.diagnostics) {
        setDiagnostics(data.diagnostics);
      }
      onShowNotification('success', data.message || 'Konfigurasi Supabase berhasil disimpan!');
      onDatabaseConfigured?.();
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan saat menyimpan konfigurasi.');
    } finally {
      if (source === 'one-click') setSavingOneClick(false);
      else setSavingManual(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Header */}
        <header className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-blue-600/20 border border-blue-500/40 text-blue-400 flex items-center justify-center shrink-0">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest text-blue-400 block">
                Developer Console
              </span>
              <h1 className="text-lg sm:text-xl font-black text-white font-display">
                Setup Database Supabase Baru
              </h1>
            </div>
          </div>

          <button
            id="btn-dev-back-login"
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Login</span>
          </button>
        </header>

        {loadingSql ? (
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-10 shadow-xl flex flex-col items-center justify-center gap-3 text-slate-400">
            <RefreshCw className="w-6 h-6 animate-spin text-blue-400" />
            <span className="text-xs font-semibold">Memuat halaman Setup Database...</span>
          </section>
        ) : sqlLoadError ? (
          <section className="bg-slate-900 border border-red-900/70 rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3 text-red-300 text-xs font-medium">
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
              <span>{sqlLoadError}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={fetchSqlSchema}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Muat Ulang</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition cursor-pointer"
              >
                Kembali ke Login
              </button>
            </div>
          </section>
        ) : (
          /* SETUP WORKSPACE */
          <div className="space-y-6">
            {/* Diagnostics Banner if checked */}
            {diagnostics && (
              <div
                className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  diagnostics.tablesReady && diagnostics.bucketReady
                    ? 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200'
                    : 'bg-amber-950/40 border-amber-800/70 text-amber-200'
                }`}
              >
                <div className="flex items-start gap-3">
                  {diagnostics.tablesReady && diagnostics.bucketReady ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <div className="text-xs space-y-1">
                    <p className="font-bold">
                      {diagnostics.tablesReady
                        ? 'Semua tabel inti Supabase (config, siswa, mapel, soal, sesi_ujian, hasil) siap digunakan.'
                        : `Tabel belum ditemukan di Supabase: ${diagnostics.missingTables.join(', ')}`}
                    </p>
                    <p className="text-slate-300">
                      Status Storage Bucket (<code>cbt-assets</code>):{' '}
                      <strong>{diagnostics.bucketReady ? 'Aktif & Siap' : 'Belum aktif (jalankan SQL atau cek izin storage)'}</strong>
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* 1. SQL SETUP CODE CARD */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <div className="px-5 sm:px-6 py-4 bg-slate-950/60 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-indigo-600/20 border border-indigo-500/40 text-indigo-400 flex items-center justify-center shrink-0">
                    <Database className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white font-display">
                      1. Kode SQL Setup Database Supabase
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Salin lalu tempel ke menu <strong>SQL Editor &gt; New Query</strong> di dashboard project Supabase baru Anda, kemudian klik <strong>Run</strong>.
                    </p>
                  </div>
                </div>

                <button
                  id="btn-copy-setup-sql"
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer shrink-0"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSql ? 'SQL Tersalin!' : 'Salin Kode SQL'}</span>
                </button>
              </div>

              <div className="p-5 sm:p-6">
                <textarea
                  id="textarea-supabase-setup-sql"
                  readOnly
                  rows={14}
                  value={sqlSchema}
                  onClick={(e) => (e.target as HTMLTextAreaElement).select()}
                  className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-emerald-300 font-mono text-[11px] leading-relaxed focus:outline-none resize-y"
                />
              </div>
            </section>

            {/* 2. ONE-CLICK CONFIG CARD */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-white font-display flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-blue-400" />
                    <span>2. Konfigurasi 1 Kali Klik</span>
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Muat otomatis URL &amp; kunci koneksi Supabase optimal dari konfigurasi server agar aplikasi langsung siap dipakai secara maksimal, lalu klik <strong>Save</strong>.
                  </p>
                </div>

                <button
                  id="btn-dev-one-click-config"
                  type="button"
                  onClick={handleLoadOneClickConfig}
                  disabled={oneClickLoading}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer shrink-0"
                >
                  {oneClickLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>{oneClickLoading ? 'Memuat Konfigurasi...' : 'Konfigurasi 1 Kali Klik'}</span>
                </button>
              </div>

              {oneClickLoaded && (
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-400">
                      Parameter Koneksi Supabase Terdeteksi:
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowOneClickKeys((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {showOneClickKeys ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showOneClickKeys ? 'Sembunyikan Key' : 'Tampilkan Key'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">Supabase Project URL</label>
                      <input
                        type="text"
                        value={loadedUrl}
                        onChange={(e) => setLoadedUrl(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">Service Role Key (Secret)</label>
                      <input
                        type={showOneClickKeys ? 'text' : 'password'}
                        value={loadedServiceKey}
                        onChange={(e) => setLoadedServiceKey(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">Anon Key (Opsional)</label>
                      <input
                        type={showOneClickKeys ? 'text' : 'password'}
                        value={loadedAnonKey}
                        onChange={(e) => setLoadedAnonKey(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2 border-t border-slate-800">
                    <button
                      id="btn-save-one-click-config"
                      type="button"
                      disabled={savingOneClick}
                      onClick={() =>
                        saveSupabaseConfig(
                          {
                            supabaseUrl: loadedUrl,
                            serviceRoleKey: loadedServiceKey,
                            anonKey: loadedAnonKey
                          },
                          'one-click'
                        )
                      }
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer"
                    >
                      {savingOneClick ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      <span>{savingOneClick ? 'Menyimpan...' : 'Save Konfigurasi'}</span>
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* 3. MANUAL INPUT TOGGLE BUTTON (HIDDEN BY DEFAULT) */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white font-display">
                    3. Kode Isi Manual
                  </h2>
                  <p className="text-xs text-slate-400">
                    Gunakan opsi ini jika ingin memasukkan URL dan kunci project Supabase baru secara manual.
                  </p>
                </div>

                <button
                  id="btn-toggle-manual-supabase"
                  type="button"
                  onClick={() => setShowManualForm((prev) => !prev)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 transition cursor-pointer shrink-0"
                >
                  <span>Kode Isi Manual</span>
                  {showManualForm ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              </div>

              {showManualForm && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveSupabaseConfig(
                      {
                        supabaseUrl: manualUrl,
                        serviceRoleKey: manualServiceKey,
                        anonKey: manualAnonKey
                      },
                      'manual'
                    );
                  }}
                  className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-300">Input Kredensial Supabase Manual</span>
                    <button
                      type="button"
                      onClick={() => setShowManualKeys((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {showManualKeys ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showManualKeys ? 'Sembunyikan' : 'Lihat Key'}</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label htmlFor="manual-supabase-url" className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Supabase URL (HTTPS) *
                      </label>
                      <input
                        id="manual-supabase-url"
                        type="url"
                        required
                        placeholder="https://nama-project.supabase.co"
                        value={manualUrl}
                        onChange={(e) => setManualUrl(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-supabase-service-key" className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Service Role Key *
                      </label>
                      <input
                        id="manual-supabase-service-key"
                        type={showManualKeys ? 'text' : 'password'}
                        required
                        placeholder="sb_secret_... atau eyJhbGciOi..."
                        value={manualServiceKey}
                        onChange={(e) => setManualServiceKey(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-supabase-anon-key" className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Anon / Publishable Key (Opsional)
                      </label>
                      <input
                        id="manual-supabase-anon-key"
                        type={showManualKeys ? 'text' : 'password'}
                        placeholder="sb_publishable_... atau eyJhbGciOi..."
                        value={manualAnonKey}
                        onChange={(e) => setManualAnonKey(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2 border-t border-slate-800">
                    <button
                      id="btn-save-manual-supabase"
                      type="submit"
                      disabled={savingManual}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer"
                    >
                      {savingManual ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      <span>{savingManual ? 'Menyimpan...' : 'Save Konfigurasi Manual'}</span>
                    </button>
                  </div>
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
