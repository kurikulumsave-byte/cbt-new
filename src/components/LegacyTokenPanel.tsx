/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck
} from 'lucide-react';
import { NotificationType } from './Notification';

interface LegacyTokenPanelProps {
  legacyDevToken: string;
  onClose: () => void;
  onShowNotification: (type: NotificationType, text: string) => void;
}

export const LegacyTokenPanel: React.FC<LegacyTokenPanelProps> = ({
  legacyDevToken,
  onClose,
  onShowNotification
}) => {
  const [loading, setLoading] = useState(true);
  const [tokenCode, setTokenCode] = useState('------');
  const [intervalSeconds, setIntervalSeconds] = useState(300);
  const [expiresAtMs, setExpiresAtMs] = useState(0);
  const [remainingSecs, setRemainingSecs] = useState(0);
  const [copied, setCopied] = useState(false);

  // Manual duration input controls
  const [durationUnit, setDurationUnit] = useState<'minutes' | 'seconds'>('minutes');
  const [durationInput, setDurationInput] = useState('5');
  const [savingDuration, setSavingDuration] = useState(false);
  const [rotatingNow, setRotatingNow] = useState(false);

  const fetchCurrentToken = async () => {
    try {
      const res = await apiFetch('/api/legacy/token', {
        headers: { 'X-Dev-Token': legacyDevToken }
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onShowNotification('error', data.error || 'Sesi Legacy kedaluwarsa.');
        onClose();
        return;
      }
      setTokenCode(data.code || '------');
      const sec = Number(data.intervalSeconds || 300);
      setIntervalSeconds(sec);
      setExpiresAtMs(Number(data.expiresAt || Date.now() + sec * 1000));
      if (sec >= 60 && sec % 60 === 0) {
        setDurationUnit('minutes');
        setDurationInput(String(sec / 60));
      } else {
        setDurationUnit('seconds');
        setDurationInput(String(sec));
      }
    } catch {
      onShowNotification('error', 'Gagal mengambil token Legacy dari server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCurrentToken();
  }, [legacyDevToken]);

  // Live countdown + auto-refresh when token rotates
  useEffect(() => {
    if (!expiresAtMs) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setRemainingSecs(rem);
      if (rem === 0) {
        fetchCurrentToken();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [expiresAtMs]);

  const handleCopyToken = async () => {
    if (!/^\d{6}$/.test(tokenCode)) return;
    try {
      await navigator.clipboard.writeText(tokenCode);
      setCopied(true);
      onShowNotification('success', 'Token 6 digit Legacy berhasil disalin.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onShowNotification('error', 'Gagal menyalin token.');
    }
  };

  const applyDurationConfig = async (nextSeconds: number, rotateNow = false) => {
    if (nextSeconds < 15 || nextSeconds > 3600) {
      onShowNotification('error', 'Durasi pergantian token harus antara 15 detik hingga 60 menit.');
      return;
    }
    if (rotateNow) setRotatingNow(true);
    else setSavingDuration(true);

    try {
      const res = await apiFetch('/api/legacy/token-config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Dev-Token': legacyDevToken
        },
        body: JSON.stringify({ intervalSeconds: nextSeconds, rotateNow })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onShowNotification('error', data.error || 'Gagal menyimpan durasi token.');
        return;
      }
      setTokenCode(data.code || '------');
      setIntervalSeconds(Number(data.intervalSeconds || nextSeconds));
      setExpiresAtMs(Number(data.expiresAt || Date.now() + nextSeconds * 1000));
      onShowNotification(
        'success',
        rotateNow
          ? 'Token baru 6 digit berhasil dibuat!'
          : `Durasi rotasi token diatur menjadi ${nextSeconds >= 60 && nextSeconds % 60 === 0 ? `${nextSeconds / 60} menit` : `${nextSeconds} detik`}.`
      );
    } catch {
      onShowNotification('error', 'Gagal memperbarui pengaturan token Legacy.');
    } finally {
      setRotatingNow(false);
      setSavingDuration(false);
    }
  };

  const handleSaveManualDuration = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(durationInput);
    if (!Number.isFinite(val) || val <= 0) {
      onShowNotification('error', 'Masukkan angka durasi yang valid.');
      return;
    }
    const seconds = durationUnit === 'minutes' ? Math.round(val * 60) : Math.round(val);
    applyDurationConfig(seconds, false);
  };

  const mm = String(Math.floor(remainingSecs / 60)).padStart(2, '0');
  const ss = String(remainingSecs % 60).padStart(2, '0');

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-600 block">
              Otorisasi Internal Admin
            </span>
            <h2 className="text-lg font-black text-slate-900 font-display">
              Halaman Legacy — Token Setup Developer
            </h2>
          </div>
        </div>

        <button
          id="btn-legacy-back-settings"
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 transition cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Pengaturan</span>
        </button>
      </div>

      {/* Main 6-Digit Token Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 text-white shadow-xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold">
            <ShieldCheck className="w-4 h-4" />
            <span>Token Dinamis 6 Digit (Untuk Membuka Tombol Setup di Halaman Dev)</span>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-300 tabular-nums bg-slate-950/80 border border-slate-800 px-3 py-1 rounded-lg">
            <Clock className="w-3.5 h-3.5" />
            <span>Berganti dalam {mm}:{ss}</span>
          </div>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2.5 text-slate-400 text-sm">
            <RefreshCw className="w-5 h-5 animate-spin text-blue-400" />
            <span>Memuat token aktif...</span>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-4 space-y-5">
            <div className="px-8 py-5 rounded-2xl bg-slate-950 border border-slate-800 shadow-inner">
              <span
                id="legacy-active-token-code"
                className="text-4xl sm:text-5xl font-black font-mono tracking-[0.35em] text-amber-300 tabular-nums select-all"
              >
                {tokenCode}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                id="btn-copy-legacy-token"
                type="button"
                onClick={handleCopyToken}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Token Tersalin!' : 'Salin 6 Digit Token'}</span>
              </button>

              <button
                id="btn-rotate-legacy-now"
                type="button"
                disabled={rotatingNow}
                onClick={() => applyDurationConfig(intervalSeconds, true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${rotatingNow ? 'animate-spin' : ''}`} />
                <span>Acak Token Sekarang</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Manual Interval Setting Card */}
      <form
        onSubmit={handleSaveManualDuration}
        className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4"
      >
        <div>
          <h3 className="text-sm font-bold text-slate-900 font-display">
            Pengaturan Waktu Pergantian Token (Default: 5 Menit)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Atur secara manual seberapa cepat token 6 digit akan berganti otomatis (15 detik – 60 menit).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { label: '1 Menit', sec: 60 },
            { label: '2 Menit', sec: 120 },
            { label: '5 Menit (Default)', sec: 300 },
            { label: '10 Menit', sec: 600 },
            { label: '15 Menit', sec: 900 },
            { label: '30 Menit', sec: 1800 }
          ].map((preset) => (
            <button
              key={preset.sec}
              type="button"
              onClick={() => {
                setDurationUnit('minutes');
                setDurationInput(String(preset.sec / 60));
                applyDurationConfig(preset.sec, false);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                intervalSeconds === preset.sec
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 pt-2 border-t border-slate-100">
          <div className="flex-1">
            <label htmlFor="legacy-duration-input" className="block text-xs font-semibold text-slate-700 mb-1">
              Durasi Manual
            </label>
            <input
              id="legacy-duration-input"
              type="number"
              min={durationUnit === 'minutes' ? 1 : 15}
              max={durationUnit === 'minutes' ? 60 : 3600}
              value={durationInput}
              onChange={(e) => setDurationInput(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-600 text-sm font-bold tabular-nums"
            />
          </div>

          <div className="sm:w-36">
            <label htmlFor="legacy-duration-unit" className="block text-xs font-semibold text-slate-700 mb-1">
              Satuan
            </label>
            <select
              id="legacy-duration-unit"
              value={durationUnit}
              onChange={(e) => setDurationUnit(e.target.value as 'minutes' | 'seconds')}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-600 text-sm font-semibold"
            >
              <option value="minutes">Menit</option>
              <option value="seconds">Detik</option>
            </select>
          </div>

          <button
            id="btn-save-legacy-duration"
            type="submit"
            disabled={savingDuration}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer shrink-0"
          >
            <Save className="w-4 h-4" />
            <span>{savingDuration ? 'Menyimpan...' : 'Simpan Durasi'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
