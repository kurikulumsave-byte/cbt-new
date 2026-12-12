/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { MataPelajaran, TingkatKelas } from '../types';
import { apiFetch } from '../utils/api';
import { buildTingkatOptions, fetchMasterTingkat, getCachedTingkatList, subscribeTingkatUpdates } from '../utils/tingkat';
import { Plus, Edit, Trash2, Search, BookOpen, Calendar, Clock, RefreshCw, Filter, CalendarClock, List, LayoutGrid } from 'lucide-react';
import { motion } from 'motion/react';

interface AdminMapelProps {
  onShowNotification: (type: 'success' | 'error' | 'info', text: string) => void;
  userRole?: 'admin' | 'guru';
  initialFilterTingkat?: string;
}

function getCurrentWIBLocalInput(): string {
  const now = new Date();
  // Format in Asia/Jakarta (UTC+7) YYYY-MM-DDTHH:mm
  const wibTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return wibTime.toISOString().slice(0, 16);
}

function formatWIBDisplay(dtStr?: string): string {
  if (!dtStr) return 'Belum diatur';
  const normalized = dtStr.length === 16 ? `${dtStr}:00+07:00` : dtStr;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dtStr;
  return (
    parsed.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }) + ' WIB'
  );
}

export const AdminMapel: React.FC<AdminMapelProps> = ({ onShowNotification, userRole = 'admin', initialFilterTingkat }) => {
  const isReadOnlyGuru = userRole === 'guru';
  const [mapelList, setMapelList] = useState<MataPelajaran[]>([]);
  const [tingkatList, setTingkatList] = useState<TingkatKelas[]>(() => getCachedTingkatList());
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filterTingkat, setFilterTingkat] = useState(initialFilterTingkat || 'Semua');
  const [viewMode, setViewMode] = useState<'list' | 'thumbnail'>(() => {
    if (typeof window === 'undefined') return 'thumbnail';
    try {
      return window.localStorage.getItem('cbt_mapel_view_mode') === 'list' ? 'list' : 'thumbnail';
    } catch {
      return 'thumbnail';
    }
  });

  const handleChangeViewMode = (mode: 'list' | 'thumbnail') => {
    setViewMode(mode);
    try {
      window.localStorage.setItem('cbt_mapel_view_mode', mode);
    } catch {
      // Ignore storage write errors
    }
  };

  // Form State
  const [editingMapel, setEditingMapel] = useState<MataPelajaran | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formNama, setFormNama] = useState('');
  const [formTingkat, setFormTingkat] = useState('10');
  const [formAktif, setFormAktif] = useState(true);
  const [formAutoJadwal, setFormAutoJadwal] = useState<'Manual' | 'Otomatis'>('Otomatis');
  const [formJadwal, setFormJadwal] = useState('');
  const [formJadwalSelesai, setFormJadwalSelesai] = useState('');
  const [formDurasi, setFormDurasi] = useState(60);
  const [formAcak, setFormAcak] = useState(false);

  const fetchMapel = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/mapel');
      const data = await res.json();
      setMapelList(Array.isArray(data) ? data : []);
    } catch {
      onShowNotification('error', 'Gagal memuat mata pelajaran');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialFilterTingkat) {
      setFilterTingkat(initialFilterTingkat);
    }
  }, [initialFilterTingkat]);

  useEffect(() => {
    fetchMapel();
    fetchMasterTingkat().then(setTingkatList);
    return subscribeTingkatUpdates(setTingkatList);
  }, []);

  const tingkatFilterOptions = React.useMemo(
    () => buildTingkatOptions(tingkatList, mapelList.map((m) => m.tingkat), false),
    [tingkatList, mapelList]
  );

  const tingkatFormOptions = React.useMemo(
    () => buildTingkatOptions(tingkatList, editingMapel ? [editingMapel.tingkat] : [], true),
    [tingkatList, editingMapel]
  );

  const handleOpenAddForm = () => {
    setEditingMapel(null);
    setFormNama('');
    setFormTingkat(tingkatFormOptions[0]?.value || '10');
    setFormAktif(true);
    setFormAutoJadwal('Otomatis');
    setFormJadwal(getCurrentWIBLocalInput());
    setFormJadwalSelesai('');
    setFormDurasi(60);
    setFormAcak(false);
    setIsFormOpen(true);
  };

  const handleOpenEditForm = (mapel: MataPelajaran) => {
    setEditingMapel(mapel);
    setFormNama(mapel.nama);
    setFormTingkat(mapel.tingkat);
    setFormAktif(mapel.aktif);
    setFormAutoJadwal(mapel.autoJadwal === 'Otomatis' ? 'Otomatis' : 'Manual');
    setFormJadwal(mapel.jadwal ? mapel.jadwal.slice(0, 16) : '');
    setFormJadwalSelesai(mapel.jadwalSelesai ? mapel.jadwalSelesai.slice(0, 16) : '');
    setFormDurasi(mapel.durasi);
    setFormAcak(mapel.acakSoal);
    setIsFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formNama || !formJadwal || formDurasi <= 0) {
      onShowNotification('error', 'Silakan lengkapi nama mata pelajaran, jadwal mulai, dan durasi!');
      return;
    }

    if (formAutoJadwal === 'Otomatis' && formJadwalSelesai && formJadwalSelesai <= formJadwal) {
      onShowNotification('error', 'Waktu selesai otomatis harus lebih lambat dari waktu mulai!');
      return;
    }

    const payload = {
      nama: formNama.trim(),
      tingkat: formTingkat,
      aktif: formAktif,
      autoJadwal: formAutoJadwal,
      jadwal: formJadwal,
      jadwalSelesai: formJadwalSelesai,
      durasi: Number(formDurasi),
      acakSoal: formAcak
    };

    try {
      if (editingMapel) {
        const res = await apiFetch(`/api/admin/mapel/${editingMapel.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          onShowNotification('success', `Mata pelajaran ${formNama} berhasil diperbarui!`);
          fetchMapel();
          setIsFormOpen(false);
        } else {
          onShowNotification('error', 'Gagal memperbarui mata pelajaran');
        }
      } else {
        const res = await apiFetch('/api/admin/mapel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          onShowNotification('success', `Mata pelajaran ${formNama} berhasil ditambahkan!`);
          fetchMapel();
          setIsFormOpen(false);
        } else {
          onShowNotification('error', 'Gagal menambahkan mata pelajaran');
        }
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan.');
    }
  };

  const handleDelete = async (id: string, nama: string) => {
    if (!window.confirm(`Apakah Anda yakin ingin menghapus "${nama}"? Menghapus mapel ini juga akan menghapus semua butir soal di dalamnya secara permanen!`)) return;
    try {
      const res = await apiFetch(`/api/admin/mapel/${id}`, { method: 'DELETE' });
      if (res.ok) {
        onShowNotification('success', `Mata pelajaran ${nama} berhasil dihapus`);
        fetchMapel();
      } else {
        onShowNotification('error', 'Gagal menghapus mata pelajaran');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan.');
    }
  };

  const handleToggleAktif = async (mapel: MataPelajaran) => {
    if (mapel.autoJadwal === 'Otomatis') {
      onShowNotification('info', `Mapel "${mapel.nama}" menggunakan mode Jadwal Otomatis. Klik "Ubah" dan pilih mode Manual jika ingin menonaktifkan/aktifkan secara manual.`);
      return;
    }

    const updatedStatus = !mapel.aktif;
    try {
      const res = await apiFetch(`/api/admin/mapel/${mapel.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...mapel, aktif: updatedStatus })
      });
      if (res.ok) {
        onShowNotification('success', `Ujian ${mapel.nama} telah ${updatedStatus ? 'Diaktifkan' : 'Dinonaktifkan'}`);
        setMapelList((prev) => prev.map((m) => (m.id === mapel.id ? { ...m, aktif: updatedStatus } : m)));
      } else {
        onShowNotification('error', 'Gagal merubah status mata pelajaran');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan.');
    }
  };

  const filteredMapel = mapelList.filter((m) => {
    const matchesSearch = m.nama.toLowerCase().includes(search.toLowerCase());
    const matchesTingkat = filterTingkat === 'Semua' || m.tingkat === filterTingkat;
    return matchesSearch && matchesTingkat;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 font-display">Daftar Mata Pelajaran & Jadwal</h2>
          <p className="text-sm text-slate-500">
            {isReadOnlyGuru
              ? 'Mode Lihat Guru: Pantau daftar mata pelajaran, jadwal aktif (WIB), dan durasi ujian.'
              : 'Atur mata pelajaran, jadwal aktif otomatis (WIB), durasi ujian, dan pengacakan butir soal.'}
          </p>
        </div>
        {!isReadOnlyGuru && (
          <button
            id="btn-add-mapel"
            onClick={handleOpenAddForm}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-medium px-4 py-2.5 rounded-lg shadow transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Jadwalkan Mata Pelajaran</span>
          </button>
        )}
      </div>

      {/* Filter and Search */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-100 flex flex-col md:flex-row gap-4 items-center">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-3 top-3.5 text-slate-400 w-4 h-4" />
          <input
            id="search-mapel-input"
            type="text"
            placeholder="Cari mata pelajaran..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto shrink-0">
          <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
            <Filter className="w-4 h-4 text-slate-400" />
            <select
              id="filter-tingkat-mapel"
              value={filterTingkat}
              onChange={(e) => setFilterTingkat(e.target.value)}
              className="bg-transparent focus:outline-none text-xs text-slate-600 font-medium"
            >
              <option value="Semua">Tingkat: Semua</option>
              {tingkatFilterOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div
            className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-lg"
            role="group"
            aria-label="Pilihan tampilan mata pelajaran"
          >
            <button
              id="btn-view-mapel-list"
              type="button"
              onClick={() => handleChangeViewMode('list')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white text-blue-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
              title="Tampilan Daftar"
            >
              <List className="w-3.5 h-3.5" />
              <span>Daftar</span>
            </button>
            <button
              id="btn-view-mapel-thumbnail"
              type="button"
              onClick={() => handleChangeViewMode('thumbnail')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                viewMode === 'thumbnail'
                  ? 'bg-white text-blue-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
              title="Tampilan Thumbnail"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Thumbnail</span>
            </button>
          </div>

          <button
            id="refresh-mapel-btn"
            onClick={fetchMapel}
            className="p-2.5 border border-slate-200 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-50 transition cursor-pointer"
            title="Muat Ulang"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        </div>
      </div>

      {/* Mapel Form Modal */}
      {!isReadOnlyGuru && isFormOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-xl shadow-2xl border border-slate-100 max-w-lg w-full overflow-hidden my-auto"
          >
            <div className="bg-blue-600 p-4 text-white flex justify-between items-center">
              <h3 className="font-semibold text-lg font-display">
                {editingMapel ? 'Edit Mata Pelajaran' : 'Jadwalkan Mata Pelajaran Baru'}
              </h3>
              <button
                id="close-mapel-form"
                onClick={() => setIsFormOpen(false)}
                className="text-white/80 hover:text-white text-xl font-bold focus:outline-none cursor-pointer"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Nama Mata Pelajaran</label>
                <input
                  id="mapel-nama-input"
                  type="text"
                  placeholder="Contoh: Matematika Peminatan"
                  value={formNama}
                  onChange={(e) => setFormNama(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Tingkat Sasaran</label>
                  <select
                    id="mapel-tingkat-input"
                    value={formTingkat}
                    onChange={(e) => setFormTingkat(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
                  >
                    {tingkatFormOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Durasi Ujian (Menit)</label>
                  <input
                    id="mapel-durasi-input"
                    type="number"
                    min="1"
                    placeholder="Contoh: 60"
                    value={formDurasi}
                    onChange={(e) => setFormDurasi(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm tabular-nums"
                    required
                  />
                </div>
              </div>

              {/* Mode Jadwal: Otomatis vs Manual */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1.5">Mode Aktivasi Jadwal</label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setFormAutoJadwal('Otomatis')}
                    className={`py-2 px-3 rounded-md text-xs font-bold transition cursor-pointer ${
                      formAutoJadwal === 'Otomatis' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Otomatis Sesuai Jadwal
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormAutoJadwal('Manual')}
                    className={`py-2 px-3 rounded-md text-xs font-bold transition cursor-pointer ${
                      formAutoJadwal === 'Manual' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Kontrol Manual
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Waktu Mulai (WIB)</label>
                  <input
                    id="mapel-jadwal-input"
                    type="datetime-local"
                    value={formJadwal}
                    onChange={(e) => setFormJadwal(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-xs font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Waktu Selesai (Opsional)
                  </label>
                  <input
                    id="mapel-jadwal-selesai-input"
                    type="datetime-local"
                    value={formJadwalSelesai}
                    onChange={(e) => setFormJadwalSelesai(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-xs font-mono"
                  />
                </div>
              </div>

              {formAutoJadwal === 'Otomatis' && (
                <div className="p-3 bg-blue-50 border border-blue-100 rounded-lg text-[11px] text-blue-800 leading-relaxed">
                  <strong>Aktif Otomatis (WIB):</strong> Sistem otomatis mengaktifkan ujian ketika waktu <strong>Mulai</strong> tiba, dan menutupnya otomatis jika <strong>Waktu Selesai</strong> diisi dan telah terlewati.
                </div>
              )}

              <div className="space-y-3 bg-slate-50 p-4 rounded-lg border border-slate-100">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-sm font-semibold text-slate-700">Acak Urutan Soal</label>
                    <p className="text-[11px] text-slate-400">Setiap siswa akan mendapatkan urutan butir soal yang berbeda.</p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer select-none">
                    <input
                      id="mapel-acak-toggle"
                      type="checkbox"
                      checked={formAcak}
                      onChange={(e) => setFormAcak(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>

                {formAutoJadwal === 'Manual' && (
                  <>
                    <hr className="border-slate-100" />
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="text-sm font-semibold text-slate-700">Status Aktif Manual</label>
                        <p className="text-[11px] text-slate-400">Ujian hanya bisa dikerjakan oleh siswa jika status aktif.</p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer select-none">
                        <input
                          id="mapel-aktif-toggle"
                          type="checkbox"
                          checked={formAktif}
                          onChange={(e) => setFormAktif(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                      </label>
                    </div>
                  </>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  id="btn-cancel-mapel"
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-50 rounded-lg transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  id="btn-save-mapel"
                  type="submit"
                  className="px-5 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg shadow-sm transition cursor-pointer"
                >
                  {editingMapel ? 'Simpan Perubahan' : 'Jadwalkan Mapel'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Grid List of Scheduled Exams */}
      {loading ? (
        <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center gap-3">
          <RefreshCw className="w-8 h-8 animate-spin text-blue-600" />
          <p>Memuat daftar mata pelajaran...</p>
        </div>
      ) : filteredMapel.length === 0 ? (
        <div className="bg-white p-12 text-center text-slate-400 rounded-xl shadow-sm border border-slate-100">
          <BookOpen className="w-12 h-12 mx-auto text-slate-300 mb-2" />
          <p className="font-medium text-slate-500">Tidak ada jadwal ujian ditemukan</p>
          <p className="text-xs text-slate-400 mt-1">Gunakan saringan di atas atau daftarkan ujian baru.</p>
        </div>
      ) : viewMode === 'list' ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-3.5 px-4">Mata Pelajaran</th>
                  <th className="py-3.5 px-4">Tingkat</th>
                  <th className="py-3.5 px-4">Jadwal (WIB)</th>
                  <th className="py-3.5 px-4">Durasi & Soal</th>
                  <th className="py-3.5 px-4">Status</th>
                  {!isReadOnlyGuru && <th className="py-3.5 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredMapel.map((mapel) => {
                  const isAuto = mapel.autoJadwal === 'Otomatis';
                  return (
                    <tr key={mapel.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-bold text-slate-800">{mapel.nama}</div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">{mapel.id}</div>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 tabular-nums">
                          Kelas {mapel.tingkat}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 align-top text-xs">
                        <div className="font-medium text-slate-700 tabular-nums">{formatWIBDisplay(mapel.jadwal)}</div>
                        {mapel.jadwalSelesai && (
                          <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                            s.d. {formatWIBDisplay(mapel.jadwalSelesai)}
                          </div>
                        )}
                        <div className="mt-1">
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded border ${
                              isAuto
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                            }`}
                          >
                            {isAuto ? 'Aktif Otomatis' : 'Manual'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-slate-700">{mapel.durasi} Menit</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Soal: {mapel.acakSoal ? 'Diacak' : 'Urut'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        {isReadOnlyGuru ? (
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-bold border ${
                              mapel.aktif
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {mapel.aktif ? 'AKTIF' : 'NONAKTIF'}
                          </span>
                        ) : (
                          <button
                            id={`status-badge-mapel-list-${mapel.id}`}
                            onClick={() => handleToggleAktif(mapel)}
                            className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                              mapel.aktif
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                            }`}
                            title={isAuto ? 'Dikelola otomatis oleh jadwal WIB' : 'Klik untuk mengubah status aktif'}
                          >
                            {mapel.aktif ? 'AKTIF' : 'NONAKTIF'}
                          </button>
                        )}
                      </td>
                      {!isReadOnlyGuru && (
                        <td className="py-3.5 px-4 align-top whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              id={`btn-edit-mapel-list-${mapel.id}`}
                              onClick={() => handleOpenEditForm(mapel)}
                              className="flex items-center gap-1 text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-600 py-1.5 px-2.5 rounded-md transition cursor-pointer"
                            >
                              <Edit className="w-3.5 h-3.5" />
                              <span>Ubah</span>
                            </button>
                            <button
                              id={`btn-delete-mapel-list-${mapel.id}`}
                              onClick={() => handleDelete(mapel.id, mapel.nama)}
                              className="flex items-center gap-1 text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600 py-1.5 px-2.5 rounded-md transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredMapel.map((mapel) => {
            const isAuto = mapel.autoJadwal === 'Otomatis';
            return (
              <div
                key={mapel.id}
                className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 flex flex-col justify-between hover:shadow-md transition"
              >
                <div>
                  <div className="flex justify-between items-center gap-2 mb-3">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider tabular-nums">
                      Tingkat {mapel.tingkat} · {mapel.id}
                    </span>
                    {isReadOnlyGuru ? (
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold border ${
                          mapel.aktif
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {mapel.aktif ? 'AKTIF' : 'NONAKTIF'}
                      </span>
                    ) : (
                      <button
                        id={`status-badge-mapel-${mapel.id}`}
                        onClick={() => handleToggleAktif(mapel)}
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                          mapel.aktif
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                        }`}
                        title={isAuto ? 'Dikelola otomatis oleh jadwal WIB' : 'Klik untuk mengubah status aktif'}
                      >
                        {mapel.aktif ? 'AKTIF' : 'NONAKTIF'}
                      </button>
                    )}
                  </div>

                  <h4 className="text-base font-bold text-slate-800 line-clamp-1 mb-3">{mapel.nama}</h4>

                  <div className="space-y-2 text-xs text-slate-500">
                    <div className="flex items-start gap-2">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                      <div className="tabular-nums">
                        <span className="block text-slate-700 font-medium">{formatWIBDisplay(mapel.jadwal)}</span>
                        {mapel.jadwalSelesai && (
                          <span className="block text-[11px] text-slate-400">s.d. {formatWIBDisplay(mapel.jadwalSelesai)}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <CalendarClock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        Jadwal: <strong className={isAuto ? 'text-blue-700' : 'text-slate-700'}>{isAuto ? 'Aktif Otomatis' : 'Manual'}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 tabular-nums">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>Durasi: <strong className="text-slate-700">{mapel.durasi} Menit</strong></span>
                    </div>
                    <div className="flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>Acak Soal: <strong className="text-slate-700">{mapel.acakSoal ? 'Ya' : 'Tidak'}</strong></span>
                    </div>
                  </div>
                </div>

                {!isReadOnlyGuru && (
                  <div className="flex gap-2 justify-end mt-5 pt-4 border-t border-slate-100">
                    <button
                      id={`btn-edit-mapel-${mapel.id}`}
                      onClick={() => handleOpenEditForm(mapel)}
                      className="flex items-center gap-1 text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-600 py-1.5 px-3 rounded-md transition cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>Ubah</span>
                    </button>
                    <button
                      id={`btn-delete-mapel-${mapel.id}`}
                      onClick={() => handleDelete(mapel.id, mapel.nama)}
                      className="flex items-center gap-1 text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600 py-1.5 px-3 rounded-md transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
