/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { TingkatKelas } from '../types';
import { apiFetch } from '../utils/api';
import { setCachedTingkatList } from '../utils/tingkat';
import {
  Layers,
  Plus,
  Edit,
  Trash2,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Users,
  BookOpen,
  FileText,
  Filter,
  Sparkles,
  AlertTriangle,
  ArrowRight
} from 'lucide-react';
import { motion } from 'motion/react';

export interface TingkatEnriched extends TingkatKelas {
  jumlahSiswa: number;
  jumlahMapel: number;
  jumlahSoal: number;
}

interface AdminTingkatProps {
  onShowNotification: (type: 'success' | 'error' | 'info', text: string) => void;
  userRole?: 'admin' | 'guru';
  onNavigateWithFilter?: (targetView: string, tingkatId: string) => void;
}

export const AdminTingkat: React.FC<AdminTingkatProps> = ({
  onShowNotification,
  userRole = 'admin',
  onNavigateWithFilter
}) => {
  const isReadOnlyGuru = userRole === 'guru';
  const [tingkatList, setTingkatList] = useState<TingkatEnriched[]>([]);
  const [extraCodes, setExtraCodes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Filter & Search
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'Semua' | 'Aktif' | 'Nonaktif'>('Semua');

  // Form Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TingkatEnriched | null>(null);
  const [formId, setFormId] = useState('');
  const [formNama, setFormNama] = useState('');
  const [formUrutan, setFormUrutan] = useState(1);
  const [formStatus, setFormStatus] = useState<'Aktif' | 'Nonaktif'>('Aktif');
  const [cascadeRename, setCascadeRename] = useState(true);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState<TingkatEnriched | null>(null);

  const applyServerResponse = (json: any) => {
    const rows: TingkatEnriched[] = Array.isArray(json?.data) ? json.data : [];
    setTingkatList(rows);
    setExtraCodes(Array.isArray(json?.detectedExtraTingkat) ? json.detectedExtraTingkat : []);
    setCachedTingkatList(rows);
  };

  const fetchTingkat = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/tingkat');
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Gagal memuat Master Tingkat');
      applyServerResponse(json);
    } catch (err: any) {
      onShowNotification('error', err?.message || 'Gagal memuat data Master Tingkat.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTingkat();
  }, []);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tingkatList.filter((item) => {
      const matchesSearch =
        !q ||
        item.id_tingkat.toLowerCase().includes(q) ||
        item.nama_tingkat.toLowerCase().includes(q);
      const isAktif = String(item.status || 'Aktif').toLowerCase() !== 'nonaktif';
      const matchesStatus =
        filterStatus === 'Semua' ||
        (filterStatus === 'Aktif' && isAktif) ||
        (filterStatus === 'Nonaktif' && !isAktif);
      return matchesSearch && matchesStatus;
    });
  }, [tingkatList, search, filterStatus]);

  const stats = useMemo(() => {
    const total = tingkatList.length;
    const aktif = tingkatList.filter((t) => String(t.status || 'Aktif').toLowerCase() !== 'nonaktif').length;
    const totalSiswa = tingkatList.reduce((acc, t) => acc + (t.jumlahSiswa || 0), 0);
    const totalMapel = tingkatList.reduce((acc, t) => acc + (t.jumlahMapel || 0), 0);
    return { total, aktif, totalSiswa, totalMapel };
  }, [tingkatList]);

  const handleOpenAdd = (prefillId = '') => {
    setEditingItem(null);
    setFormId(prefillId);
    setFormNama(prefillId ? `Tingkat ${prefillId}` : '');
    const maxUrutan = tingkatList.reduce((acc, t) => Math.max(acc, Number(t.urutan) || 0), 0);
    setFormUrutan(maxUrutan + 1);
    setFormStatus('Aktif');
    setCascadeRename(true);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (item: TingkatEnriched) => {
    setEditingItem(item);
    setFormId(item.id_tingkat);
    setFormNama(item.nama_tingkat);
    setFormUrutan(Number(item.urutan) || 1);
    setFormStatus(String(item.status || 'Aktif').toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif');
    setCascadeRename(true);
    setIsFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = formId.trim();
    const cleanNama = formNama.trim() || `Tingkat ${cleanId}`;
    if (!cleanId) {
      onShowNotification('error', 'Kode / ID Tingkat wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const url = editingItem
        ? `/api/admin/tingkat/${encodeURIComponent(editingItem.id_tingkat)}`
        : '/api/admin/tingkat';
      const res = await apiFetch(url, {
        method: editingItem ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id_tingkat: cleanId,
          nama_tingkat: cleanNama,
          urutan: Math.max(1, Number(formUrutan) || 1),
          status: formStatus,
          cascadeRename
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Gagal menyimpan data tingkat');
      applyServerResponse(json);
      setIsFormOpen(false);
      onShowNotification('success', json?.message || 'Master Tingkat berhasil disimpan.');
    } catch (err: any) {
      onShowNotification('error', err?.message || 'Gagal menyimpan data tingkat.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (item: TingkatEnriched) => {
    if (isReadOnlyGuru) return;
    const currentActive = String(item.status || 'Aktif').toLowerCase() !== 'nonaktif';
    const nextStatus = currentActive ? 'Nonaktif' : 'Aktif';
    try {
      const res = await apiFetch(`/api/admin/tingkat/${encodeURIComponent(item.id_tingkat)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Gagal mengubah status');
      applyServerResponse(json);
      onShowNotification('info', `Tingkat "${item.nama_tingkat}" diubah menjadi ${nextStatus}.`);
    } catch (err: any) {
      onShowNotification('error', err?.message || 'Gagal mengubah status tingkat.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/api/admin/tingkat/${encodeURIComponent(deleteTarget.id_tingkat)}`, {
        method: 'DELETE'
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Gagal menghapus tingkat');
      applyServerResponse(json);
      setDeleteTarget(null);
      onShowNotification('success', json?.message || 'Tingkat berhasil dihapus.');
    } catch (err: any) {
      onShowNotification('error', err?.message || 'Gagal menghapus tingkat.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyPreset = async (preset: 'sma_smk' | 'smk4' | 'smp' | 'sd') => {
    setSaving(true);
    try {
      const res = await apiFetch('/api/admin/tingkat/preset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Gagal menerapkan preset');
      applyServerResponse(json);
      onShowNotification('success', json?.message || 'Preset jenjang berhasil diterapkan.');
    } catch (err: any) {
      onShowNotification('error', err?.message || 'Gagal menerapkan preset jenjang.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickRegisterExtra = async (code: string) => {
    setSaving(true);
    try {
      const maxUrutan = tingkatList.reduce((acc, t) => Math.max(acc, Number(t.urutan) || 0), 0);
      const res = await apiFetch('/api/admin/tingkat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id_tingkat: code,
          nama_tingkat: `Kelas ${code}`,
          urutan: maxUrutan + 1,
          status: 'Aktif'
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Gagal mendaftarkan tingkat');
      applyServerResponse(json);
      onShowNotification('success', `Tingkat "${code}" berhasil didaftarkan ke Master Tingkat.`);
    } catch (err: any) {
      onShowNotification('error', err?.message || 'Gagal mendaftarkan tingkat.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 font-display flex items-center gap-2.5">
            <Layers className="w-6 h-6 text-blue-600" />
            <span>Master Tingkat / Jenjang</span>
          </h2>
          <p className="text-sm text-slate-500">
            Kelola daftar tingkat kelas. Perubahan di sini otomatis memperbarui seluruh filter dan pilihan tingkat di Siswa, Mapel, Soal, Susulan, dan Rekap Nilai.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <button
            type="button"
            onClick={fetchTingkat}
            disabled={loading}
            className="px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {!isReadOnlyGuru && (
            <button
              id="btn-add-tingkat"
              type="button"
              onClick={() => handleOpenAdd('')}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Tingkat</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Ringkas */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center gap-3.5">
          <div className="bg-blue-50 text-blue-600 p-2.5 rounded-lg shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Tingkat</span>
            <span className="text-xl font-black text-slate-900 font-display tabular-nums">{stats.total}</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center gap-3.5">
          <div className="bg-emerald-50 text-emerald-600 p-2.5 rounded-lg shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Tingkat Aktif</span>
            <span className="text-xl font-black text-emerald-700 font-display tabular-nums">{stats.aktif}</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center gap-3.5">
          <div className="bg-indigo-50 text-indigo-600 p-2.5 rounded-lg shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Siswa Terpetakan</span>
            <span className="text-xl font-black text-slate-900 font-display tabular-nums">
              {stats.totalSiswa.toLocaleString('id-ID')}
            </span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center gap-3.5">
          <div className="bg-amber-50 text-amber-600 p-2.5 rounded-lg shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Mapel Terpetakan</span>
            <span className="text-xl font-black text-slate-900 font-display tabular-nums">{stats.totalMapel}</span>
          </div>
        </div>
      </div>

      {/* Detected Extra Tingkat Warning */}
      {!isReadOnlyGuru && extraCodes.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-amber-900">
                Terdeteksi kode tingkat di database yang belum masuk daftar Master Tingkat:
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Klik kode berikut untuk langsung menambahkannya agar ikut muncul rapi di semua dropdown dan filter.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {extraCodes.map((code) => (
              <button
                key={code}
                type="button"
                disabled={saving}
                onClick={() => handleQuickRegisterExtra(code)}
                className="px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Daftarkan "{code}"</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search, Filter & Quick Preset Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode atau nama tingkat..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 bg-slate-50/60"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              aria-label="Filter status tingkat"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as 'Semua' | 'Aktif' | 'Nonaktif')}
              className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg bg-slate-50/60 text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="Semua">Semua Status</option>
              <option value="Aktif">Hanya Aktif</option>
              <option value="Nonaktif">Hanya Nonaktif</option>
            </select>
          </div>
        </div>

        {!isReadOnlyGuru && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1 mr-1">
              <Sparkles className="w-3.5 h-3.5 text-blue-500" />
              Preset:
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleApplyPreset('sma_smk')}
              className="px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 rounded-lg border border-slate-200 transition cursor-pointer"
            >
              SMA/SMK (10–12)
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleApplyPreset('smk4')}
              className="px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 rounded-lg border border-slate-200 transition cursor-pointer"
            >
              SMK 4 Th (10–13)
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleApplyPreset('smp')}
              className="px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 rounded-lg border border-slate-200 transition cursor-pointer"
            >
              SMP (7–9)
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleApplyPreset('sd')}
              className="px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 rounded-lg border border-slate-200 transition cursor-pointer"
            >
              SD (1–6)
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4 w-16 text-center">Urut</th>
                <th className="py-3 px-4">Kode Tingkat</th>
                <th className="py-3 px-4">Nama Tampilan</th>
                <th className="py-3 px-4 text-center">Jumlah Data Terkait</th>
                <th className="py-3 px-4 text-center">Status</th>
                {onNavigateWithFilter && <th className="py-3 px-4 text-center">Filter Cepat</th>}
                {!isReadOnlyGuru && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading && filteredList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Memuat data Master Tingkat...
                  </td>
                </tr>
              ) : filteredList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Tidak ada tingkat yang cocok dengan pencarian atau filter.
                  </td>
                </tr>
              ) : (
                filteredList.map((item) => {
                  const isAktif = String(item.status || 'Aktif').toLowerCase() !== 'nonaktif';
                  return (
                    <tr key={item.id_tingkat} className="hover:bg-slate-50/70 transition">
                      <td className="py-3 px-4 text-center font-mono font-bold text-slate-500 tabular-nums">
                        #{item.urutan}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono font-bold text-slate-800">
                          {item.id_tingkat}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900">
                        {item.nama_tingkat}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-100 tabular-nums">
                            <Users className="w-3 h-3" />
                            {item.jumlahSiswa} Siswa
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100 tabular-nums">
                            <BookOpen className="w-3 h-3" />
                            {item.jumlahMapel} Mapel
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 tabular-nums">
                            <FileText className="w-3 h-3" />
                            {item.jumlahSoal} Soal
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          disabled={isReadOnlyGuru}
                          onClick={() => handleToggleStatus(item)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold border transition ${
                            isAktif
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                          } ${isReadOnlyGuru ? 'cursor-default' : 'cursor-pointer'}`}
                        >
                          {isAktif ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                          <span>{isAktif ? 'Aktif' : 'Nonaktif'}</span>
                        </button>
                      </td>
                      {onNavigateWithFilter && (
                        <td className="py-3 px-4 text-center">
                          <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onNavigateWithFilter('siswa', item.id_tingkat)}
                              className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-blue-50 text-blue-700 border border-slate-200 rounded-md inline-flex items-center gap-1 transition cursor-pointer"
                              title={`Filter Master Siswa untuk tingkat ${item.id_tingkat}`}
                            >
                              <span>Siswa</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigateWithFilter('mapel', item.id_tingkat)}
                              className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-indigo-50 text-indigo-700 border border-slate-200 rounded-md inline-flex items-center gap-1 transition cursor-pointer"
                              title={`Filter Mata Pelajaran untuk tingkat ${item.id_tingkat}`}
                            >
                              <span>Mapel</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigateWithFilter('bank_soal', item.id_tingkat)}
                              className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-amber-50 text-amber-700 border border-slate-200 rounded-md inline-flex items-center gap-1 transition cursor-pointer"
                              title={`Filter Bank Soal untuk tingkat ${item.id_tingkat}`}
                            >
                              <span>Soal</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      )}
                      {!isReadOnlyGuru && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(item)}
                              className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                              title="Edit Tingkat"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                              title="Hapus Tingkat"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tambah / Edit Tingkat */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900 font-display">
                {editingItem ? `Edit Tingkat: ${editingItem.nama_tingkat}` : 'Tambah Master Tingkat Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-xs font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Kode Tingkat *
                  </label>
                  <input
                    type="text"
                    maxLength={16}
                    required
                    value={formId}
                    onChange={(e) => setFormId(e.target.value)}
                    placeholder="Contoh: 10 / 7 / XIII"
                    className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                  <span className="text-[10px] text-slate-400 mt-1 block">
                    Cocok dengan kolom tingkat di Excel siswa.
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Urutan Tampil
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    required
                    value={formUrutan}
                    onChange={(e) => setFormUrutan(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Nama Tampilan Tingkat *
                </label>
                <input
                  type="text"
                  required
                  value={formNama}
                  onChange={(e) => setFormNama(e.target.value)}
                  placeholder="Contoh: Kelas X (10) atau Kelas VII"
                  className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Status
                </label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as 'Aktif' | 'Nonaktif')}
                  className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 bg-white"
                >
                  <option value="Aktif">Aktif (tampil di pilihan tambah & filter)</option>
                  <option value="Nonaktif">Nonaktif (disembunyikan dari input baru)</option>
                </select>
              </div>

              {editingItem && formId.trim() !== editingItem.id_tingkat && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50 border border-blue-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cascadeRename}
                    onChange={(e) => setCascadeRename(e.target.checked)}
                    className="mt-0.5 rounded border-blue-300 text-blue-600"
                  />
                  <span className="text-[11px] text-blue-900 leading-relaxed">
                    Perbarui otomatis semua data Siswa, Mapel, Soal, dan Hasil yang memakai kode{' '}
                    <strong>{editingItem.id_tingkat}</strong> menjadi <strong>{formId.trim()}</strong>.
                  </span>
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : editingItem ? 'Simpan Perubahan' : 'Tambah Tingkat'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-xl p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-red-50 text-red-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Hapus Tingkat "{deleteTarget.nama_tingkat}"?</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Tingkat ini akan dihapus dari daftar pilihan Master Tingkat.
                  {(deleteTarget.jumlahSiswa > 0 || deleteTarget.jumlahMapel > 0 || deleteTarget.jumlahSoal > 0) && (
                    <span className="block mt-1.5 text-amber-700 font-semibold">
                      Catatan: Masih ada {deleteTarget.jumlahSiswa} siswa, {deleteTarget.jumlahMapel} mapel, dan{' '}
                      {deleteTarget.jumlahSoal} soal yang memakai kode "{deleteTarget.id_tingkat}". Data mereka tetap aman dan tidak ikut terhapus.
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg transition cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Menghapus...' : 'Ya, Hapus Tingkat'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
};
