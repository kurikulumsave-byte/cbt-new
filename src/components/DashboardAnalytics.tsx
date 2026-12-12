/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { DashboardAnalyticsData, MataPelajaran, TingkatKelas } from '../types';
import { apiFetch } from '../utils/api';
import { realtimeClient } from '../utils/realtime';
import { buildTingkatOptions, fetchMasterTingkat, getCachedTingkatList, subscribeTingkatUpdates } from '../utils/tingkat';
import { BarChart3, TrendingUp, Award, AlertTriangle, CheckCircle2, RefreshCw, Filter } from 'lucide-react';

interface DashboardAnalyticsProps {
  mapelList: MataPelajaran[];
}

const BIN_COLORS: Record<string, { bar: string; hover: string; text: string; bg: string }> = {
  danger: { bar: '#dc2626', hover: '#b91c1c', text: 'text-red-700', bg: 'bg-red-50' },
  warn: { bar: '#ea580c', hover: '#c2410c', text: 'text-orange-700', bg: 'bg-orange-50' },
  amber: { bar: '#d97706', hover: '#b45309', text: 'text-amber-700', bg: 'bg-amber-50' },
  info: { bar: '#0284c7', hover: '#0369a1', text: 'text-sky-700', bg: 'bg-sky-50' },
  success: { bar: '#059669', hover: '#047857', text: 'text-emerald-700', bg: 'bg-emerald-50' }
};

export const DashboardAnalytics: React.FC<DashboardAnalyticsProps> = ({ mapelList }) => {
  const [data, setData] = useState<DashboardAnalyticsData | null>(null);
  const [tingkatList, setTingkatList] = useState<TingkatKelas[]>(() => getCachedTingkatList());
  const [loading, setLoading] = useState(false);
  const [filterMapel, setFilterMapel] = useState('Semua');
  const [filterTingkat, setFilterTingkat] = useState('Semua');

  useEffect(() => {
    fetchMasterTingkat().then(setTingkatList);
    return subscribeTingkatUpdates(setTingkatList);
  }, []);

  const tingkatFilterOptions = React.useMemo(
    () => buildTingkatOptions(tingkatList, mapelList.map((m) => m.tingkat), false),
    [tingkatList, mapelList]
  );
  const [hoveredBinIdx, setHoveredBinIdx] = useState<number | null>(null);
  const [hoveredMapelId, setHoveredMapelId] = useState<string | null>(null);

  const fetchAnalytics = async (mapelParam = filterMapel, tingkatParam = filterTingkat) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (mapelParam !== 'Semua') qs.set('mapelId', mapelParam);
      if (tingkatParam !== 'Semua') qs.set('tingkat', tingkatParam);
      const res = await apiFetch(`/api/admin/analytics?${qs.toString()}`);
      if (res.ok) {
        const json: DashboardAnalyticsData = await res.json();
        setData(json);
      }
    } catch {
      // Ignore silent fetch error
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics(filterMapel, filterTingkat);
  }, [filterMapel, filterTingkat]);

  useEffect(() => {
    const unsub = realtimeClient.subscribeDebounced(
      (ev) => ev.type === 'db:hasil' || ev.type === 'db:sesi' || ev.type === 'db:mapel',
      () => fetchAnalytics(filterMapel, filterTingkat),
      5000
    );
    return () => unsub();
  }, [filterMapel, filterTingkat]);

  const maxBinCount = data
    ? Math.max(1, ...data.distribution.map((d) => d.count))
    : 1;

  // Compute SVG donut ring segments for exam status breakdown
  const totalStatus = data
    ? data.statusCounts.selesai + data.statusCounts.kehabisanWaktu + data.statusCounts.curang
    : 0;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;

  const pctSelesai = totalStatus > 0 && data ? data.statusCounts.selesai / totalStatus : 0;
  const pctTimeout = totalStatus > 0 && data ? data.statusCounts.kehabisanWaktu / totalStatus : 0;
  const pctCurang = totalStatus > 0 && data ? data.statusCounts.curang / totalStatus : 0;

  const lenSelesai = pctSelesai * circumference;
  const lenTimeout = pctTimeout * circumference;
  const lenCurang = pctCurang * circumference;

  return (
    <div className="space-y-6">
      {/* Section Header + Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 font-display">Analitik Nilai & Performa Ujian</h3>
            <p className="text-xs text-slate-500">Distribusi skor siswa, rata-rata per mata pelajaran, dan tingkat ketuntasan (KKM 75) secara real-time.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              id="analytics-filter-tingkat"
              value={filterTingkat}
              onChange={(e) => setFilterTingkat(e.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="Semua">Semua Tingkat</option>
              {tingkatFilterOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <select
            id="analytics-filter-mapel"
            value={filterMapel}
            onChange={(e) => setFilterMapel(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer"
          >
            <option value="Semua">Semua Mata Pelajaran</option>
            {mapelList.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nama} (X{m.tingkat})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => fetchAnalytics(filterMapel, filterTingkat)}
            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 transition cursor-pointer"
            title="Segarkan Analitik Nilai"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        </div>
      </div>

      {/* 4 Key Score KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-400 tracking-wider block">Rata-Rata Nilai</span>
            <span className="text-2xl font-black text-slate-900 font-display mt-1 block">
              {data && data.totalHasil > 0 ? data.avgScore.toFixed(1) : '—'}
            </span>
            <span className="text-[11px] text-slate-500 mt-0.5 block">
              Dari {data?.totalHasil.toLocaleString('id-ID') || 0} ujian selesai
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-400 tracking-wider block">Ketuntasan (≥ 75)</span>
            <span className="text-2xl font-black text-emerald-700 font-display mt-1 block">
              {data && data.totalHasil > 0 ? `${data.passRate}%` : '—'}
            </span>
            <span className="text-[11px] text-slate-500 mt-0.5 block">
              {data?.passCount.toLocaleString('id-ID') || 0} tuntas · {data?.remedialCount.toLocaleString('id-ID') || 0} remedial
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-400 tracking-wider block">Nilai Tertinggi</span>
            <span className="text-2xl font-black text-blue-700 font-display mt-1 block">
              {data && data.totalHasil > 0 ? data.maxScore : '—'}
            </span>
            <span className="text-[11px] text-slate-500 mt-0.5 block">
              Terendah: {data && data.totalHasil > 0 ? data.minScore : '—'}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Award className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-400 tracking-wider block">Pelanggaran / Waktu Habis</span>
            <span className="text-2xl font-black text-slate-900 font-display mt-1 block">
              {data ? (data.statusCounts.curang + data.statusCounts.kehabisanWaktu).toLocaleString('id-ID') : '—'}
            </span>
            <span className="text-[11px] text-slate-500 mt-0.5 block">
              {data?.statusCounts.curang || 0} dikunci · {data?.statusCounts.kehabisanWaktu || 0} waktu habis
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Main Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: Score Distribution Histogram (7 cols) */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
          <div className="flex justify-between items-start gap-4 mb-5">
            <div>
              <h4 className="text-sm font-bold text-slate-900 font-display">Distribusi Rentang Nilai Siswa</h4>
              <p className="text-xs text-slate-500 mt-0.5">Sebaran jumlah siswa pada 5 kategori rentang skor (batas tuntas 75).</p>
            </div>
            {hoveredBinIdx !== null && data?.distribution[hoveredBinIdx] && (
              <div className="text-right bg-slate-900 text-white px-3 py-1.5 rounded-lg text-xs tabular-nums shrink-0">
                <span className="font-bold block">Rentang {data.distribution[hoveredBinIdx].range}</span>
                <span className="text-[11px] text-slate-300">
                  {data.distribution[hoveredBinIdx].count} siswa ({data.distribution[hoveredBinIdx].percentage}%)
                </span>
              </div>
            )}
          </div>

          {!data || data.totalHasil === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/60 px-6">
              <BarChart3 className="w-9 h-9 text-slate-300 mb-2" />
              <p className="text-sm font-semibold text-slate-600">Belum Ada Nilai Ujian Masuk</p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm">
                Grafik batang distribusi nilai siswa akan tampil secara otomatis dan real-time begitu peserta mengirimkan lembar ujian.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-56 flex items-end gap-3 sm:gap-5 pt-6 pb-2 px-2 border-b border-slate-200 relative">
                {/* Horizontal reference gridlines */}
                <div className="absolute inset-x-0 top-6 bottom-2 flex flex-col justify-between pointer-events-none">
                  {[100, 75, 50, 25, 0].map((g) => (
                    <div key={g} className="border-t border-slate-100 w-full"></div>
                  ))}
                </div>

                {data.distribution.map((bucket, idx) => {
                  const palette = BIN_COLORS[bucket.colorKey];
                  const barHeightPct = Math.max(bucket.count > 0 ? 10 : 3, Math.round((bucket.count / maxBinCount) * 100));
                  const isHovered = hoveredBinIdx === idx;

                  return (
                    <div
                      key={bucket.label}
                      onMouseEnter={() => setHoveredBinIdx(idx)}
                      onMouseLeave={() => setHoveredBinIdx(null)}
                      className="flex-1 h-full flex flex-col justify-end items-center relative z-10 group cursor-pointer"
                    >
                      <span className="text-[11px] font-bold text-slate-700 mb-1.5 font-mono tabular-nums">
                        {bucket.count}
                      </span>
                      <div
                        style={{
                          height: `${barHeightPct}%`,
                          backgroundColor: isHovered ? palette.hover : palette.bar
                        }}
                        className="w-full max-w-[54px] rounded-t-lg transition-all duration-300 shadow-xs"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-5 gap-3 sm:gap-5 px-2 text-center tabular-nums">
                {data.distribution.map((bucket) => {
                  const palette = BIN_COLORS[bucket.colorKey];
                  return (
                    <div key={bucket.label}>
                      <span className={`block text-xs font-bold ${palette.text}`}>{bucket.label}</span>
                      <span className="block text-[10px] font-mono text-slate-400">{bucket.percentage}%</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: Completion Status Donut + Summary (5 cols) */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <h4 className="text-sm font-bold text-slate-900 font-display">Komposisi Status Penyerahan</h4>
            <p className="text-xs text-slate-500 mt-0.5">Perbandingan hasil selesai normal, habis waktu, dan terkunci.</p>
          </div>

          <div className="my-5 flex flex-col sm:flex-row items-center justify-center gap-6">
            <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke="#f1f5f9"
                  strokeWidth="16"
                />
                {totalStatus > 0 && (
                  <>
                    <circle
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="none"
                      stroke="#059669"
                      strokeWidth="16"
                      strokeDasharray={`${lenSelesai} ${circumference}`}
                      strokeDashoffset={0}
                      strokeLinecap="butt"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="none"
                      stroke="#d97706"
                      strokeWidth="16"
                      strokeDasharray={`${lenTimeout} ${circumference}`}
                      strokeDashoffset={-lenSelesai}
                      strokeLinecap="butt"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="none"
                      stroke="#dc2626"
                      strokeWidth="16"
                      strokeDasharray={`${lenCurang} ${circumference}`}
                      strokeDashoffset={-(lenSelesai + lenTimeout)}
                      strokeLinecap="butt"
                    />
                  </>
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center tabular-nums">
                <span className="text-xl font-black text-slate-900 font-display leading-none">{totalStatus}</span>
                <span className="text-[10px] font-bold uppercase text-slate-400 mt-1">Total Data</span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2.5 tabular-nums">
              <div className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-100">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 shrink-0"></span>
                  <span className="font-semibold text-slate-700">Selesai Normal</span>
                </div>
                <span className="font-bold text-emerald-800">{data?.statusCounts.selesai || 0}</span>
              </div>

              <div className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-amber-50/70 border border-amber-100">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 shrink-0"></span>
                  <span className="font-semibold text-slate-700">Waktu Habis</span>
                </div>
                <span className="font-bold text-amber-800">{data?.statusCounts.kehabisanWaktu || 0}</span>
              </div>

              <div className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-red-50/70 border border-red-100">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-xs bg-red-600 shrink-0"></span>
                  <span className="font-semibold text-slate-700">Dikunci / Curang</span>
                </div>
                <span className="font-bold text-red-700">{data?.statusCounts.curang || 0}</span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed border-t border-slate-100 pt-3">
            Grafik diperbarui otomatis saat peserta menyerahkan jawaban atau proktor mereset sesi.
          </p>
        </div>
      </div>

      {/* Bottom: Per-Mapel Mean & Score Range Chart */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900 font-display">Perbandingan Rata-Rata & Rentang Nilai per Mata Pelajaran</h4>
            <p className="text-xs text-slate-500">Menampilkan skor rata-rata, rentang nilai terendah–tertinggi, dan persentase tuntas setiap mapel.</p>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-semibold text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-2 rounded-xs bg-emerald-600 inline-block"></span>
              Rata-rata ≥ 75
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-2 rounded-xs bg-amber-500 inline-block"></span>
              Rata-rata &lt; 75
            </span>
          </div>
        </div>

        {!data || data.perMapel.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
            Belum ada mata pelajaran untuk ditampilkan pada filter ini.
          </div>
        ) : (
          <div className="space-y-3 tabular-nums">
            {data.perMapel.map((item) => {
              const isHover = hoveredMapelId === item.mapelId;
              const isPassing = item.avg >= 75;
              const barColor = item.peserta === 0 ? '#cbd5e1' : isPassing ? '#059669' : '#f59e0b';

              return (
                <div
                  key={item.mapelId}
                  onMouseEnter={() => setHoveredMapelId(item.mapelId)}
                  onMouseLeave={() => setHoveredMapelId(null)}
                  className={`p-3.5 rounded-xl border transition ${
                    isHover ? 'border-blue-300 bg-blue-50/20' : 'border-slate-100 bg-slate-50/50'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                    <div>
                      <span className="text-xs font-bold text-slate-800">{item.namaMapel}</span>
                      <span className="text-[11px] font-mono text-slate-400 ml-2">Tingkat {item.tingkat}</span>
                    </div>
                    <div className="flex items-center gap-4 text-xs">
                      <span className="text-slate-500">
                        Peserta: <strong className="text-slate-800">{item.peserta}</strong>
                      </span>
                      <span className="text-slate-500">
                        Min–Maks: <strong className="text-slate-800">{item.peserta > 0 ? `${item.min}–${item.max}` : '—'}</strong>
                      </span>
                      <span className="text-slate-500">
                        Tuntas: <strong className="text-emerald-700">{item.peserta > 0 ? `${item.passRate}%` : '—'}</strong>
                      </span>
                      <span className={`font-mono font-bold ${item.peserta > 0 ? (isPassing ? 'text-emerald-700' : 'text-amber-700') : 'text-slate-400'}`}>
                        Avg: {item.peserta > 0 ? item.avg.toFixed(1) : '—'}
                      </span>
                    </div>
                  </div>

                  {/* Visual Scale Bar 0-100 with 75 KKM Marker */}
                  <div className="relative h-3 bg-slate-200/80 rounded-full overflow-hidden">
                    {/* KKM 75 Reference line */}
                    <div className="absolute top-0 bottom-0 left-[75%] w-0.5 bg-slate-900/30 z-10" title="KKM 75"></div>
                    <div
                      style={{
                        width: `${Math.min(100, Math.max(0, item.avg))}%`,
                        backgroundColor: barColor
                      }}
                      className="h-full rounded-full transition-all duration-500"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
