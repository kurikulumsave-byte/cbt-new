/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MataPelajaran, Pengaturan, SusulanCellStat, SusulanCompletedItem, SusulanItem, TingkatKelas } from '../types';
import { apiFetch } from '../utils/api';
import { realtimeClient } from '../utils/realtime';
import { buildTingkatOptions, fetchMasterTingkat, getCachedTingkatList, subscribeTingkatUpdates } from '../utils/tingkat';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Search,
  Filter,
  RefreshCw,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  ClipboardList,
  Users,
  CheckCircle,
  AlertTriangle,
  Clock,
  X,
  BookOpen,
  Layers
} from 'lucide-react';

interface AdminSusulanProps {
  onShowNotification: (type: 'success' | 'error' | 'info' | 'realtime', text: string) => void;
  userRole?: 'admin' | 'guru';
}

interface RecapMapelRow {
  mapelId: string;
  namaMapel: string;
  tingkat: string;
  jadwal?: string;
  aktif: boolean;
  totalWajib: number;
  sudahSelesai: number;
  belumMengerjakan: number;
  curang: number;
  kehabisanWaktu: number;
  sedangMengerjakan: number;
  totalSusulan: number;
}

interface RecapKelasRow {
  kelas: string;
  tingkat: string;
  konsentrasiKeahlian: string;
  totalWajib: number;
  sudahSelesai: number;
  belumMengerjakan: number;
  curang: number;
  kehabisanWaktu: number;
  sedangMengerjakan: number;
  totalSusulan: number;
}

type ModalRowItem = SusulanItem | SusulanCompletedItem;

interface StudentModalTarget {
  title: string;
  subtitle: string;
  mapelId?: string;
  tingkat?: string;
  kelas?: string;
  statuses: ModalRowItem['statusSusulan'][] | 'all';
}

const STATUS_LABELS: Record<ModalRowItem['statusSusulan'], string> = {
  belum_mengerjakan: 'Belum Mengerjakan',
  curang: 'Terkunci / Curang',
  kehabisan_waktu: 'Waktu Habis',
  sedang_mengerjakan: 'Sesi Terputus / Aktif',
  sudah_selesai: 'Sudah Selesai'
};

function parseTimestampMs(raw?: string): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const normalized = trimmed.length === 16 ? `${trimmed}:00+07:00` : trimmed;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? 0 : ms;
}

function pickLatestActiveMapelId(mapels: MataPelajaran[]): string {
  if (!Array.isArray(mapels) || mapels.length === 0) return 'Semua';
  const activePool = mapels.filter((m) => m.aktif);
  const pool = activePool.length > 0 ? activePool : mapels;
  let best = pool[pool.length - 1];
  let bestScore = Math.max(
    parseTimestampMs(best.updatedAt),
    parseTimestampMs(best.jadwal),
    parseTimestampMs(best.jadwalSelesai)
  );
  for (let i = 0; i < pool.length; i++) {
    const candidate = pool[i];
    const score = Math.max(
      parseTimestampMs(candidate.updatedAt),
      parseTimestampMs(candidate.jadwal),
      parseTimestampMs(candidate.jadwalSelesai)
    );
    if (score > bestScore || (score === bestScore && i === pool.length - 1)) {
      best = candidate;
      bestScore = score;
    }
  }
  return best?.id || 'Semua';
}

function formatScheduleWIB(dtStr?: string): string {
  if (!dtStr) return '-';
  const normalized = dtStr.length === 16 ? `${dtStr}:00+07:00` : dtStr;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dtStr;
  return (
    parsed.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }) + ' WIB'
  );
}

export const AdminSusulan: React.FC<AdminSusulanProps> = ({ onShowNotification, userRole = 'admin' }) => {
  const isReadOnlyGuru = userRole === 'guru';
  const [items, setItems] = useState<SusulanItem[]>([]);
  const [completedItems, setCompletedItems] = useState<SusulanCompletedItem[]>([]);
  const [cellStats, setCellStats] = useState<SusulanCellStat[]>([]);
  const [mapelList, setMapelList] = useState<MataPelajaran[]>([]);
  const [tingkatList, setTingkatList] = useState<TingkatKelas[]>(() => getCachedTingkatList());
  const [branding, setBranding] = useState<Pengaturan | null>(null);
  const [loading, setLoading] = useState(false);

  // Default mode: Rekap per Mapel
  const [recapTab, setRecapTab] = useState<'mapel' | 'kelas'>('mapel');

  // Top Filter Bar (Default Mapel = mapel terakhir aktif)
  const [filterMapel, setFilterMapel] = useState<string>('Semua');
  const [filterTingkat, setFilterTingkat] = useState<string>('Semua');
  const [filterKelas, setFilterKelas] = useState<string>('Semua');
  const didInitDefaultMapel = useRef(false);

  // Popup Modal Daftar Siswa when clicking any count number
  const [studentModal, setStudentModal] = useState<StudentModalTarget | null>(null);
  const [modalSearch, setModalSearch] = useState('');
  const [modalClassFilter, setModalClassFilter] = useState('Semua');

  // Custom iframe-safe reset confirmation modal
  const [confirmResetItem, setConfirmResetItem] = useState<SusulanItem | null>(null);
  const [resettingItem, setResettingItem] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [resSusulan, resMapel, resSettings] = await Promise.all([
        apiFetch('/api/admin/susulan'),
        apiFetch('/api/admin/mapel'),
        apiFetch('/api/admin/settings')
      ]);

      if (resSusulan.ok) {
        const data = await resSusulan.json();
        setItems(Array.isArray(data.items) ? data.items : []);
        setCompletedItems(Array.isArray(data.completedItems) ? data.completedItems : []);
        setCellStats(Array.isArray(data.cellStats) ? data.cellStats : []);
      }
      if (resMapel.ok) {
        const dataMapel = await resMapel.json();
        const arr: MataPelajaran[] = Array.isArray(dataMapel) ? dataMapel : [];
        setMapelList(arr);
        if (!didInitDefaultMapel.current && arr.length > 0) {
          didInitDefaultMapel.current = true;
          setFilterMapel(pickLatestActiveMapelId(arr));
        }
      }
      if (resSettings.ok) {
        const dataSettings = await resSettings.json();
        setBranding(dataSettings);
      }
    } catch {
      onShowNotification('error', 'Gagal memuat data peserta susulan');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    fetchMasterTingkat().then(setTingkatList);
    const unsubTingkat = subscribeTingkatUpdates(setTingkatList);
    const unsub = realtimeClient.subscribeDebounced(
      (ev) => ev.type === 'db:hasil' || ev.type === 'db:sesi' || ev.type === 'db:siswa' || ev.type === 'db:mapel',
      () => fetchData(),
      6000
    );
    return () => {
      unsub();
      unsubTingkat();
    };
  }, []);

  // Available Tingkat options
  const uniqueTingkats = useMemo(() => {
    return buildTingkatOptions(
      tingkatList,
      [
        ...mapelList.map((m) => String(m.tingkat || '')),
        ...cellStats.map((c) => String(c.tingkat || ''))
      ],
      false
    );
  }, [tingkatList, mapelList, cellStats]);

  // Dynamic Kelas options constrained by selected Mapel & Tingkat
  const uniqueClasses = useMemo(() => {
    const source = cellStats.length > 0 ? cellStats : items;
    const matched = source.filter(
      (row) =>
        (filterMapel === 'Semua' || row.mapelId === filterMapel) &&
        (filterTingkat === 'Semua' || row.tingkat === filterTingkat)
    );
    return Array.from(new Set<string>(matched.map((r) => String(r.kelas)))).sort((a, b) =>
      a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
    );
  }, [cellStats, items, filterMapel, filterTingkat]);

  // Filtered Susulan items (for KPI, Recap tables, and Top Export)
  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      const matchesMapel = filterMapel === 'Semua' || it.mapelId === filterMapel;
      const matchesTingkat = filterTingkat === 'Semua' || it.tingkat === filterTingkat;
      const matchesKelas = filterKelas === 'Semua' || it.kelas === filterKelas;
      return matchesMapel && matchesTingkat && matchesKelas;
    });
  }, [items, filterMapel, filterTingkat, filterKelas]);

  // Filtered cellStats (for exact Target & Sudah Selesai counts under active filters)
  const filteredCellStats = useMemo(() => {
    return cellStats.filter((c) => {
      const matchesMapel = filterMapel === 'Semua' || c.mapelId === filterMapel;
      const matchesTingkat = filterTingkat === 'Semua' || c.tingkat === filterTingkat;
      const matchesKelas = filterKelas === 'Semua' || c.kelas === filterKelas;
      return matchesMapel && matchesTingkat && matchesKelas;
    });
  }, [cellStats, filterMapel, filterTingkat, filterKelas]);

  // Dynamic KPI Summary matching active filters
  const filteredSummary = useMemo(() => {
    let totalWajib = 0;
    let sudahSelesai = 0;
    for (const c of filteredCellStats) {
      totalWajib += c.totalWajib;
      sudahSelesai += c.sudahSelesai;
    }

    let belumMengerjakan = 0;
    let curang = 0;
    let kehabisanWaktu = 0;
    let sedangMengerjakan = 0;
    for (const it of filteredItems) {
      if (it.statusSusulan === 'belum_mengerjakan') belumMengerjakan++;
      else if (it.statusSusulan === 'curang') curang++;
      else if (it.statusSusulan === 'kehabisan_waktu') kehabisanWaktu++;
      else if (it.statusSusulan === 'sedang_mengerjakan') sedangMengerjakan++;
    }

    return {
      totalWajib,
      sudahSelesai,
      belumMengerjakan,
      curang,
      kehabisanWaktu,
      sedangMengerjakan,
      totalSusulan: filteredItems.length
    };
  }, [filteredCellStats, filteredItems]);

  // Recapitulation grouped by Mata Pelajaran (respecting Mapel, Tingkat & Kelas filters)
  const recapByMapel = useMemo<RecapMapelRow[]>(() => {
    const map = new Map<string, RecapMapelRow>();
    const mapelLookup = new Map<string, MataPelajaran>(mapelList.map((m) => [m.id, m]));

    for (const m of mapelList) {
      if (filterMapel !== 'Semua' && m.id !== filterMapel) continue;
      if (filterTingkat !== 'Semua' && m.tingkat !== filterTingkat) continue;
      map.set(m.id, {
        mapelId: m.id,
        namaMapel: m.nama,
        tingkat: m.tingkat,
        jadwal: m.jadwal,
        aktif: m.aktif,
        totalWajib: 0,
        sudahSelesai: 0,
        belumMengerjakan: 0,
        curang: 0,
        kehabisanWaktu: 0,
        sedangMengerjakan: 0,
        totalSusulan: 0
      });
    }

    for (const c of filteredCellStats) {
      const mInfo = mapelLookup.get(c.mapelId);
      const row = map.get(c.mapelId) || {
        mapelId: c.mapelId,
        namaMapel: c.namaMapel,
        tingkat: c.tingkat,
        jadwal: mInfo?.jadwal,
        aktif: Boolean(mInfo?.aktif),
        totalWajib: 0,
        sudahSelesai: 0,
        belumMengerjakan: 0,
        curang: 0,
        kehabisanWaktu: 0,
        sedangMengerjakan: 0,
        totalSusulan: 0
      };
      row.totalWajib += c.totalWajib;
      row.sudahSelesai += c.sudahSelesai;
      map.set(c.mapelId, row);
    }

    for (const it of filteredItems) {
      const mInfo = mapelLookup.get(it.mapelId);
      const row = map.get(it.mapelId) || {
        mapelId: it.mapelId,
        namaMapel: it.namaMapel,
        tingkat: it.tingkat,
        jadwal: it.jadwal,
        aktif: Boolean(mInfo?.aktif),
        totalWajib: 0,
        sudahSelesai: 0,
        belumMengerjakan: 0,
        curang: 0,
        kehabisanWaktu: 0,
        sedangMengerjakan: 0,
        totalSusulan: 0
      };
      row.totalSusulan++;
      if (it.statusSusulan === 'belum_mengerjakan') row.belumMengerjakan++;
      else if (it.statusSusulan === 'curang') row.curang++;
      else if (it.statusSusulan === 'kehabisan_waktu') row.kehabisanWaktu++;
      else if (it.statusSusulan === 'sedang_mengerjakan') row.sedangMengerjakan++;
      map.set(it.mapelId, row);
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        Number(b.aktif) - Number(a.aktif) ||
        a.tingkat.localeCompare(b.tingkat, 'id', { numeric: true }) ||
        a.namaMapel.localeCompare(b.namaMapel, 'id')
    );
  }, [mapelList, filteredCellStats, filteredItems, filterMapel, filterTingkat]);

  // Recapitulation grouped by Kelas (respecting Mapel, Tingkat & Kelas filters)
  const recapByKelas = useMemo<RecapKelasRow[]>(() => {
    const map = new Map<string, RecapKelasRow>();

    for (const c of filteredCellStats) {
      const key = `${c.tingkat}::${c.kelas}`;
      const row = map.get(key) || {
        kelas: c.kelas,
        tingkat: c.tingkat,
        konsentrasiKeahlian: c.konsentrasiKeahlian,
        totalWajib: 0,
        sudahSelesai: 0,
        belumMengerjakan: 0,
        curang: 0,
        kehabisanWaktu: 0,
        sedangMengerjakan: 0,
        totalSusulan: 0
      };
      row.totalWajib += c.totalWajib;
      row.sudahSelesai += c.sudahSelesai;
      map.set(key, row);
    }

    for (const it of filteredItems) {
      const key = `${it.tingkat}::${it.kelas}`;
      const row = map.get(key) || {
        kelas: it.kelas,
        tingkat: it.tingkat,
        konsentrasiKeahlian: it.konsentrasiKeahlian,
        totalWajib: 0,
        sudahSelesai: 0,
        belumMengerjakan: 0,
        curang: 0,
        kehabisanWaktu: 0,
        sedangMengerjakan: 0,
        totalSusulan: 0
      };
      row.totalSusulan++;
      if (it.statusSusulan === 'belum_mengerjakan') row.belumMengerjakan++;
      else if (it.statusSusulan === 'curang') row.curang++;
      else if (it.statusSusulan === 'kehabisan_waktu') row.kehabisanWaktu++;
      else if (it.statusSusulan === 'sedang_mengerjakan') row.sedangMengerjakan++;
      map.set(key, row);
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        a.tingkat.localeCompare(b.tingkat, 'id', { numeric: true }) ||
        a.kelas.localeCompare(b.kelas, 'id', { numeric: true, sensitivity: 'base' })
    );
  }, [filteredCellStats, filteredItems]);

  // Students shown inside Popup Modal when any numeric cell/KPI is clicked
  const modalBaseStudents = useMemo<ModalRowItem[]>(() => {
    if (!studentModal) return [];
    const source: ModalRowItem[] =
      studentModal.statuses !== 'all' && studentModal.statuses.includes('sudah_selesai')
        ? completedItems
        : items;
    return source.filter((it) => {
      const matchMapel = studentModal.mapelId
        ? it.mapelId === studentModal.mapelId
        : filterMapel === 'Semua' || it.mapelId === filterMapel;
      const matchTingkat = studentModal.tingkat
        ? it.tingkat === studentModal.tingkat
        : filterTingkat === 'Semua' || it.tingkat === filterTingkat;
      const matchKelas = studentModal.kelas
        ? it.kelas === studentModal.kelas
        : filterKelas === 'Semua' || it.kelas === filterKelas;
      const matchStatus =
        studentModal.statuses === 'all' || studentModal.statuses.includes(it.statusSusulan);
      return matchMapel && matchTingkat && matchKelas && matchStatus;
    });
  }, [items, completedItems, studentModal, filterMapel, filterTingkat, filterKelas]);

  const modalAvailableClasses = useMemo(() => {
    return Array.from(new Set<string>(modalBaseStudents.map((s) => s.kelas))).sort((a, b) =>
      a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
    );
  }, [modalBaseStudents]);

  const modalHasMultipleMapels = useMemo(() => {
    const mapelIds = new Set(modalBaseStudents.map((s) => s.mapelId));
    return mapelIds.size > 1;
  }, [modalBaseStudents]);

  const modalStudents = useMemo(() => {
    const q = modalSearch.trim().toLowerCase();
    return modalBaseStudents.filter((it) => {
      const matchClass = modalClassFilter === 'Semua' || it.kelas === modalClassFilter;
      if (!matchClass) return false;
      if (!q) return true;
      return (
        it.nama.toLowerCase().includes(q) ||
        it.NIS.toLowerCase().includes(q) ||
        it.kelas.toLowerCase().includes(q)
      );
    });
  }, [modalBaseStudents, modalSearch, modalClassFilter]);

  const openStudentModal = (target: StudentModalTarget) => {
    setModalSearch('');
    setModalClassFilter('Semua');
    setStudentModal(target);
  };

  const executeResetStudent = async () => {
    if (!confirmResetItem) return;
    const item = confirmResetItem;
    setResettingItem(true);
    try {
      const res = await apiFetch('/api/admin/results/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ NIS: item.NIS, mapelId: item.mapelId })
      });
      if (res.ok) {
        onShowNotification('success', `Sesi ${item.nama} berhasil direset dan siap mengikuti susulan.`);
        setConfirmResetItem(null);
        fetchData();
      } else {
        onShowNotification('error', 'Gagal mereset status peserta.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan.');
    } finally {
      setResettingItem(false);
    }
  };

  const getMapelFilterLabel = (targetMapelId = filterMapel) => {
    if (targetMapelId === 'Semua') return 'Semua Mata Pelajaran';
    const found = mapelList.find((m) => m.id === targetMapelId);
    return found ? `${found.nama} (Tingkat ${found.tingkat})` : targetMapelId;
  };

  // --- EXPORT LIST TO EXCEL (.xlsx) ---
  const exportStudentsExcel = (list: ModalRowItem[], contextLabel?: string) => {
    if (list.length === 0) {
      onShowNotification('error', 'Tidak ada data peserta pada pilihan saat ini untuk diekspor!');
      return;
    }

    const isCompletedOnly = list.every((it) => it.statusSusulan === 'sudah_selesai');
    const schoolName = (branding?.namaSekolah || 'SMK NEGERI INDONESIA').toUpperCase();
    const activityName = (branding?.judulKegiatan || 'ASESMEN SUMATIF BERBASIS CBT').toUpperCase();
    const printDate =
      new Date().toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }) + ' WIB';

    const metaLine = `${contextLabel ? `${contextLabel}  |  ` : ''}Mata Pelajaran: ${getMapelFilterLabel()}  |  Tingkat: ${
      filterTingkat === 'Semua' ? 'Semua' : `Kelas ${filterTingkat}`
    }  |  Kelas: ${filterKelas}  |  Dicetak: ${printDate}`;

    const headers = [
      'No',
      'NIS',
      'Nama Lengkap',
      'Kelas',
      'Tingkat',
      'Konsentrasi Keahlian',
      'Mata Pelajaran',
      'Jadwal Ujian',
      isCompletedOnly ? 'Status Ujian' : 'Status Susulan',
      'Keterangan'
    ];

    const dataRows = list.map((it, idx) => [
      idx + 1,
      it.NIS,
      it.nama,
      it.kelas,
      `Tingkat ${it.tingkat}`,
      it.konsentrasiKeahlian,
      it.namaMapel,
      formatScheduleWIB(it.jadwal),
      STATUS_LABELS[it.statusSusulan] || it.statusSusulan,
      it.keterangan
    ]);

    const aoa: any[][] = [
      [schoolName],
      [isCompletedOnly ? 'DAFTAR PESERTA SUDAH SELESAI UJIAN' : 'DAFTAR PESERTA UJIAN SUSULAN'],
      [activityName],
      [metaLine],
      [],
      headers,
      ...dataRows,
      [],
      [`Total Peserta: ${list.length} siswa`]
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 9 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: 9 } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: 9 } },
      { s: { r: 3, c: 0 }, e: { r: 3, c: 9 } }
    ];
    ws['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 28 },
      { wch: 14 },
      { wch: 12 },
      { wch: 28 },
      { wch: 28 },
      { wch: 22 },
      { wch: 22 },
      { wch: 36 }
    ];
    ws['!autofilter'] = { ref: `A6:J${6 + dataRows.length}` };

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isCompletedOnly ? 'Sudah Selesai' : 'Daftar Susulan');

    const dateSlug = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `${isCompletedOnly ? 'Daftar_Peserta_Sudah_Selesai' : 'Daftar_Peserta_Susulan'}_${dateSlug}.xlsx`);
    onShowNotification('success', 'Laporan Excel peserta berhasil diunduh!');
  };

  // --- EXPORT REKAPITULASI TO EXCEL (.xlsx) ---
  const handleExportRecapExcel = () => {
    const schoolName = (branding?.namaSekolah || 'SMK NEGERI INDONESIA').toUpperCase();
    const activityName = (branding?.judulKegiatan || 'ASESMEN SUMATIF BERBASIS CBT').toUpperCase();
    const printDate =
      new Date().toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }) + ' WIB';

    const isMapel = recapTab === 'mapel';
    const title = isMapel ? 'REKAPITULASI SUSULAN PER MATA PELAJARAN' : 'REKAPITULASI SUSULAN PER KELAS';
    const headers = isMapel
      ? ['No', 'Mata Pelajaran', 'Tingkat', 'Target', 'Selesai', 'Belum Ujian', 'Curang / Blokir', 'Waktu Habis / Aktif', 'Total Susulan']
      : ['No', 'Kelas', 'Tingkat', 'Konsentrasi Keahlian', 'Target', 'Selesai', 'Belum Ujian', 'Curang / Blokir', 'Waktu Habis / Aktif', 'Total Susulan'];

    const rows = isMapel
      ? recapByMapel.map((r, i) => [
          i + 1,
          r.namaMapel,
          `Tingkat ${r.tingkat}`,
          r.totalWajib,
          r.sudahSelesai,
          r.belumMengerjakan,
          r.curang,
          r.kehabisanWaktu + r.sedangMengerjakan,
          r.totalSusulan
        ])
      : recapByKelas.map((r, i) => [
          i + 1,
          r.kelas,
          `Tingkat ${r.tingkat}`,
          r.konsentrasiKeahlian,
          r.totalWajib,
          r.sudahSelesai,
          r.belumMengerjakan,
          r.curang,
          r.kehabisanWaktu + r.sedangMengerjakan,
          r.totalSusulan
        ]);

    if (rows.length === 0) {
      onShowNotification('error', 'Belum ada data rekapitulasi untuk diunduh.');
      return;
    }

    const colSpan = headers.length - 1;
    const aoa: any[][] = [
      [schoolName],
      [title],
      [activityName],
      [`Filter Mapel: ${getMapelFilterLabel()}  |  Tingkat: ${filterTingkat}  |  Kelas: ${filterKelas}  |  Dicetak: ${printDate}`],
      [],
      headers,
      ...rows
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: colSpan } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: colSpan } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: colSpan } },
      { s: { r: 3, c: 0 }, e: { r: 3, c: colSpan } }
    ];
    ws['!cols'] = isMapel
      ? [{ wch: 6 }, { wch: 30 }, { wch: 13 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 18 }, { wch: 15 }]
      : [{ wch: 6 }, { wch: 18 }, { wch: 13 }, { wch: 26 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 18 }, { wch: 15 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isMapel ? 'Rekap Per Mapel' : 'Rekap Per Kelas');
    const dateSlug = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `${isMapel ? 'Rekap_Susulan_Per_Mapel' : 'Rekap_Susulan_Per_Kelas'}_${dateSlug}.xlsx`);
    onShowNotification('success', `${title} berhasil diunduh (.xlsx)!`);
  };

  // --- EXPORT LIST TO PDF ---
  const exportStudentsPDF = (list: ModalRowItem[], contextLabel?: string) => {
    if (list.length === 0) {
      onShowNotification('error', 'Tidak ada data peserta pada pilihan saat ini untuk diekspor!');
      return;
    }

    const isCompletedOnly = list.every((it) => it.statusSusulan === 'sudah_selesai');
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    const schoolName = (branding?.namaSekolah || 'SMK NEGERI INDONESIA').toUpperCase();
    const activityName = (branding?.judulKegiatan || 'ASESMEN SUMATIF BERBASIS CBT').toUpperCase();
    const printDate =
      new Date().toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }) + ' WIB';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(schoolName, pageWidth / 2, 15, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(activityName, pageWidth / 2, 20.5, { align: 'center' });

    doc.setDrawColor(30, 58, 138);
    doc.setLineWidth(0.7);
    doc.line(14, 24, pageWidth - 14, 24);
    doc.setLineWidth(0.25);
    doc.line(14, 25.3, pageWidth - 14, 25.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(30, 58, 138);
    doc.text(
      isCompletedOnly ? 'DAFTAR PESERTA SUDAH SELESAI UJIAN' : 'DAFTAR PESERTA UJIAN SUSULAN',
      pageWidth / 2,
      32,
      { align: 'center' }
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(`Mata Pelajaran : ${getMapelFilterLabel()}`, 14, 38.5);
    doc.text(
      `Tingkat / Kelas : ${filterTingkat === 'Semua' ? 'Semua Tingkat' : `Kelas ${filterTingkat}`} / ${filterKelas}`,
      14,
      43
    );
    doc.text(`Kategori : ${contextLabel || (isCompletedOnly ? 'Sudah Selesai' : 'Semua Perlu Susulan')}`, pageWidth / 2 + 10, 38.5);
    doc.text(`Total Peserta : ${list.length} siswa   |   Dicetak: ${printDate}`, pageWidth / 2 + 10, 43);

    const tableRows = list.map((it, idx) => [
      String(idx + 1),
      it.NIS,
      it.nama,
      it.kelas,
      `Tingkat ${it.tingkat}`,
      it.konsentrasiKeahlian,
      it.namaMapel,
      STATUS_LABELS[it.statusSusulan] || it.statusSusulan,
      it.keterangan
    ]);

    autoTable(doc, {
      startY: 47,
      head: [['No', 'NIS', 'Nama Lengkap', 'Kelas', 'Tingkat', 'Konsentrasi Keahlian', 'Mata Pelajaran', isCompletedOnly ? 'Status Ujian' : 'Status Susulan', 'Keterangan']],
      body: tableRows,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
        valign: 'middle'
      },
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center'
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        1: { halign: 'center', cellWidth: 20 },
        2: { cellWidth: 42 },
        3: { halign: 'center', cellWidth: 22 },
        4: { halign: 'center', cellWidth: 18 },
        5: { cellWidth: 40 },
        6: { cellWidth: 42 },
        7: { halign: 'center', cellWidth: 30 },
        8: { cellWidth: 'auto' }
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 7) {
          const val = String(data.cell.raw || '');
          if (val.includes('Curang')) {
            data.cell.styles.textColor = [185, 28, 28];
            data.cell.styles.fontStyle = 'bold';
          } else if (val.includes('Waktu Habis')) {
            data.cell.styles.textColor = [180, 83, 9];
            data.cell.styles.fontStyle = 'bold';
          }
        }
      }
    });

    const finalY = (doc as any).lastAutoTable?.finalY || 140;
    let sigY = finalY + 10;
    if (sigY + 28 > pageHeight - 12) {
      doc.addPage();
      sigY = 20;
    }

    const sigDate = new Date().toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
    const sigX = pageWidth - 78;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`Dicetak tanggal ${sigDate}`, sigX, sigY);
    doc.text('Mengetahui,', sigX, sigY + 4.5);
    doc.setFont('helvetica', 'bold');
    doc.text('Panitia / Proktor Ujian CBT', sigX, sigY + 9);
    doc.setFont('helvetica', 'normal');
    doc.text('______________________________', sigX, sigY + 25);

    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(`${schoolName} — Daftar Peserta Ujian Susulan`, 14, pageHeight - 7);
      doc.text(`Halaman ${i} dari ${totalPages}`, pageWidth - 14, pageHeight - 7, { align: 'right' });
    }

    const dateSlug = new Date().toISOString().slice(0, 10);
    doc.save(`Daftar_Peserta_Susulan_${dateSlug}.pdf`);
    onShowNotification('success', 'Laporan PDF Daftar Susulan berhasil diunduh!');
  };

  const renderStatusCell = (status: ModalRowItem['statusSusulan']) => {
    if (status === 'sudah_selesai') {
      return <span className="text-xs font-bold text-emerald-700">Sudah Selesai</span>;
    }
    if (status === 'curang') {
      return <span className="text-xs font-bold text-red-700">Terkunci / Curang</span>;
    }
    if (status === 'kehabisan_waktu') {
      return <span className="text-xs font-bold text-amber-700">Waktu Habis</span>;
    }
    if (status === 'sedang_mengerjakan') {
      return <span className="text-xs font-bold text-blue-700">Sesi Terputus / Aktif</span>;
    }
    return <span className="text-xs font-semibold text-slate-600">Belum Mengerjakan</span>;
  };

  const renderClickableCount = (
    count: number,
    variant: 'neutral' | 'success' | 'danger' | 'amber' | 'primary',
    onClick: () => void,
    title: string
  ) => {
    const styleMap = {
      neutral:
        count > 0
          ? 'bg-slate-100 hover:bg-slate-800 text-slate-800 hover:text-white border-slate-300'
          : 'bg-slate-50 text-slate-400 border-slate-200',
      success:
        count > 0
          ? 'bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border-emerald-200'
          : 'bg-slate-50 text-slate-400 border-slate-200',
      danger:
        count > 0
          ? 'bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border-red-200'
          : 'bg-slate-50 text-slate-400 border-slate-200',
      amber:
        count > 0
          ? 'bg-amber-50 hover:bg-amber-600 text-amber-800 hover:text-white border-amber-200'
          : 'bg-slate-50 text-slate-400 border-slate-200',
      primary:
        count > 0
          ? 'bg-blue-100 hover:bg-blue-600 text-blue-800 hover:text-white border-blue-200 font-black'
          : 'bg-slate-50 text-slate-400 border-slate-200'
    };

    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        className={`inline-flex items-center justify-center min-w-[2.5rem] px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums transition cursor-pointer ${styleMap[variant]}`}
      >
        {count}
      </button>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 font-display flex items-center gap-2">
            <ClipboardList className="w-6 h-6 text-blue-600 shrink-0" />
            <span>Daftar Susulan &amp; Rekapitulasi Ujian</span>
          </h2>
          <p className="text-sm text-slate-500">
            Menampilkan rekapitulasi peserta selesai dan susulan. Klik angka pada tabel atau kartu untuk melihat daftar siswa.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 w-full lg:w-auto">
          <button
            id="btn-susulan-export-recap"
            type="button"
            onClick={handleExportRecapExcel}
            className="flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-900 text-white font-semibold px-3.5 py-2.5 rounded-lg shadow-sm transition text-xs cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Unduh Rekap</span>
          </button>

          <button
            id="btn-susulan-export-excel"
            type="button"
            onClick={() => exportStudentsExcel(filteredItems)}
            className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3.5 py-2.5 rounded-lg shadow-sm transition text-xs cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Ekspor Siswa (.xlsx)</span>
          </button>

          <button
            id="btn-susulan-export-pdf"
            type="button"
            onClick={() => exportStudentsPDF(filteredItems)}
            className="flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 text-white font-semibold px-3.5 py-2.5 rounded-lg shadow-sm transition text-xs cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>Ekspor PDF</span>
          </button>

          <button
            id="btn-susulan-refresh"
            type="button"
            onClick={fetchData}
            className="flex items-center justify-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold px-3.5 py-2.5 rounded-lg transition text-xs cursor-pointer"
            title="Muat Ulang Data Susulan"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {/* Filter Bar (Always visible: Mapel [default last active], Tingkat, Kelas) */}
      <div className="bg-white p-4 rounded-xl shadow-xs border border-slate-200">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label htmlFor="susulan-filter-mapel" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-1.5">
              <BookOpen className="w-3.5 h-3.5 text-blue-600" />
              <span>Filter Mata Pelajaran</span>
            </label>
            <select
              id="susulan-filter-mapel"
              value={filterMapel}
              onChange={(e) => {
                setFilterMapel(e.target.value);
                setFilterKelas('Semua');
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white"
            >
              <option value="Semua">Semua Mata Pelajaran</option>
              {mapelList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nama} — Tingkat {m.tingkat} {m.aktif ? '(Aktif)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="susulan-filter-tingkat" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span>Filter Tingkat</span>
            </label>
            <select
              id="susulan-filter-tingkat"
              value={filterTingkat}
              onChange={(e) => {
                setFilterTingkat(e.target.value);
                setFilterKelas('Semua');
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white"
            >
              <option value="Semua">Semua Tingkat</option>
              {uniqueTingkats.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="susulan-filter-kelas" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-1.5">
              <Filter className="w-3.5 h-3.5 text-emerald-600" />
              <span>Filter Kelas</span>
            </label>
            <select
              id="susulan-filter-kelas"
              value={filterKelas}
              onChange={(e) => setFilterKelas(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white"
            >
              <option value="Semua">Semua Kelas</option>
              {uniqueClasses.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-1">
            <button
              id="btn-susulan-reset-filter"
              type="button"
              onClick={() => {
                setFilterMapel('Semua');
                setFilterTingkat('Semua');
                setFilterKelas('Semua');
              }}
              className="w-full py-2 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-600 transition cursor-pointer whitespace-nowrap"
              title="Tampilkan semua mapel, tingkat, dan kelas"
            >
              Semua
            </button>
          </div>
        </div>
      </div>

      {/* KPI Summary Strip (Synced with Filter; clicking numbers opens Popup Modal) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex items-center gap-3">
          <div className="bg-blue-50 text-blue-600 p-2.5 rounded-lg shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Target</span>
            <span className="text-xl font-black text-slate-800 font-display tabular-nums">{filteredSummary.totalWajib}</span>
          </div>
        </div>

        <button
          id="btn-kpi-sudah-selesai"
          type="button"
          onClick={() =>
            openStudentModal({
              title: 'Daftar Siswa — Sudah Selesai',
              subtitle: `${getMapelFilterLabel()} · Tingkat ${filterTingkat} · Kelas ${filterKelas}`,
              statuses: ['sudah_selesai']
            })
          }
          className="text-left p-4 rounded-xl border border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/40 shadow-xs flex items-center justify-between gap-3 transition cursor-pointer group"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg shrink-0 bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition">
              <CheckCircle className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Sudah Selesai</span>
              <span className="text-xl font-black text-emerald-700 font-display tabular-nums underline decoration-dotted underline-offset-4">
                {filteredSummary.sudahSelesai}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            openStudentModal({
              title: 'Daftar Siswa — Belum Ujian',
              subtitle: `${getMapelFilterLabel()} · Tingkat ${filterTingkat} · Kelas ${filterKelas}`,
              statuses: ['belum_mengerjakan']
            })
          }
          className="text-left p-4 rounded-xl border border-slate-200 bg-white hover:border-blue-400 hover:bg-slate-50/80 shadow-xs flex items-center justify-between gap-3 transition cursor-pointer group"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg shrink-0 bg-slate-100 text-slate-600 group-hover:bg-blue-600 group-hover:text-white transition">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Belum Ujian</span>
              <span className="text-xl font-black font-display tabular-nums text-slate-800 group-hover:text-blue-700 underline decoration-dotted underline-offset-4">
                {filteredSummary.belumMengerjakan}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            openStudentModal({
              title: 'Daftar Siswa — Terkunci / Curang',
              subtitle: `${getMapelFilterLabel()} · Tingkat ${filterTingkat} · Kelas ${filterKelas}`,
              statuses: ['curang']
            })
          }
          className="text-left p-4 rounded-xl border border-slate-200 bg-white hover:border-red-400 hover:bg-red-50/40 shadow-xs flex items-center justify-between gap-3 transition cursor-pointer group"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg shrink-0 bg-red-50 text-red-600 group-hover:bg-red-600 group-hover:text-white transition">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Terkunci / Curang</span>
              <span className="text-xl font-black font-display tabular-nums text-red-600 underline decoration-dotted underline-offset-4">
                {filteredSummary.curang}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            openStudentModal({
              title: 'Semua Peserta Perlu Susulan',
              subtitle: `${getMapelFilterLabel()} · Tingkat ${filterTingkat} · Kelas ${filterKelas}`,
              statuses: 'all'
            })
          }
          className="text-left p-4 rounded-xl border bg-blue-900 border-blue-950 text-white hover:bg-blue-800 shadow-xs flex items-center justify-between gap-3 col-span-2 lg:col-span-1 transition cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="bg-blue-800 text-blue-200 p-2.5 rounded-lg shrink-0">
              <ClipboardList className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-blue-200 block">Total Susulan</span>
              <span className="text-xl font-black font-display tabular-nums underline decoration-dotted underline-offset-4">
                {filteredSummary.totalSusulan}
              </span>
            </div>
          </div>
        </button>
      </div>

      {/* Recapitulation Table Card (Default: Rekap per Mapel; NO student list below) */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-800 font-display">
              {recapTab === 'mapel'
                ? 'Rekapitulasi Susulan per Mata Pelajaran'
                : 'Rekapitulasi Susulan per Kelas'}
            </h3>
            <p className="text-xs text-slate-500">
              Klik pada angka di kolom Selesai, Belum Ujian, Curang / Blokir, Waktu Habis / Aktif, atau Total Susulan untuk memunculkan daftar siswanya.
            </p>
          </div>

          <div className="inline-flex bg-slate-200/70 p-1 rounded-lg self-start sm:self-auto">
            <button
              id="btn-recap-tab-mapel"
              type="button"
              onClick={() => setRecapTab('mapel')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                recapTab === 'mapel' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Rekap per Mapel</span>
            </button>
            <button
              id="btn-recap-tab-kelas"
              type="button"
              onClick={() => setRecapTab('kelas')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                recapTab === 'kelas' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Rekap per Kelas</span>
            </button>
          </div>
        </div>

        {loading && items.length === 0 && cellStats.length === 0 ? (
          <div className="p-10 text-center text-slate-400 flex flex-col items-center justify-center gap-3">
            <RefreshCw className="w-7 h-7 animate-spin text-blue-600" />
            <p className="text-xs font-medium">Menghitung rekapitulasi susulan...</p>
          </div>
        ) : recapTab === 'mapel' ? (
          recapByMapel.length === 0 ? (
            <div className="p-10 text-center text-slate-400 text-xs">
              Tidak ada data mata pelajaran yang cocok dengan filter yang dipilih.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center w-12">No</th>
                    <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider">Mata Pelajaran</th>
                    <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Tingkat</th>
                    <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Target</th>
                    <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Selesai</th>
                    <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Belum Ujian</th>
                    <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Curang / Blokir</th>
                    <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Waktu Habis / Aktif</th>
                    <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Total Susulan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recapByMapel.map((row, idx) => {
                    const otherCount = row.kehabisanWaktu + row.sedangMengerjakan;
                    const kelasNote = filterKelas === 'Semua' ? 'Semua Kelas' : `Kelas ${filterKelas}`;
                    return (
                      <tr key={row.mapelId} className="hover:bg-slate-50/80 transition">
                        <td className="p-3.5 text-xs font-mono text-slate-500 text-center tabular-nums">{idx + 1}</td>
                        <td className="p-3.5">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-800">{row.namaMapel}</span>
                            {row.aktif && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 border border-emerald-200">
                                Aktif
                              </span>
                            )}
                          </div>
                          <span className="block text-[11px] text-slate-400 tabular-nums mt-0.5">
                            {formatScheduleWIB(row.jadwal)}
                          </span>
                        </td>
                        <td className="p-3.5 text-center">
                          <span className="inline-block px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-bold">
                            Tingkat {row.tingkat}
                          </span>
                        </td>
                        <td className="p-3.5 text-center text-xs font-bold text-slate-600 tabular-nums">{row.totalWajib}</td>
                        <td className="p-3.5 text-center">
                          {renderClickableCount(
                            row.sudahSelesai,
                            'success',
                            () =>
                              openStudentModal({
                                title: `${row.namaMapel} — Sudah Selesai`,
                                subtitle: `Tingkat ${row.tingkat} · ${kelasNote}`,
                                mapelId: row.mapelId,
                                statuses: ['sudah_selesai']
                              }),
                            'Klik untuk melihat daftar siswa Sudah Selesai'
                          )}
                        </td>
                        <td className="p-3.5 text-center">
                          {renderClickableCount(
                            row.belumMengerjakan,
                            'neutral',
                            () =>
                              openStudentModal({
                                title: `${row.namaMapel} — Belum Ujian`,
                                subtitle: `Tingkat ${row.tingkat} · ${kelasNote}`,
                                mapelId: row.mapelId,
                                statuses: ['belum_mengerjakan']
                              }),
                            'Klik untuk melihat daftar siswa Belum Ujian'
                          )}
                        </td>
                        <td className="p-3.5 text-center">
                          {renderClickableCount(
                            row.curang,
                            'danger',
                            () =>
                              openStudentModal({
                                title: `${row.namaMapel} — Terkunci / Curang`,
                                subtitle: `Tingkat ${row.tingkat} · ${kelasNote}`,
                                mapelId: row.mapelId,
                                statuses: ['curang']
                              }),
                            'Klik untuk melihat daftar siswa Terkunci / Curang'
                          )}
                        </td>
                        <td className="p-3.5 text-center">
                          {renderClickableCount(
                            otherCount,
                            'amber',
                            () =>
                              openStudentModal({
                                title: `${row.namaMapel} — Waktu Habis / Sesi Terputus`,
                                subtitle: `Tingkat ${row.tingkat} · ${kelasNote}`,
                                mapelId: row.mapelId,
                                statuses: ['kehabisan_waktu', 'sedang_mengerjakan']
                              }),
                            'Klik untuk melihat daftar siswa Waktu Habis / Aktif'
                          )}
                        </td>
                        <td className="p-3.5 text-center">
                          {renderClickableCount(
                            row.totalSusulan,
                            'primary',
                            () =>
                              openStudentModal({
                                title: `${row.namaMapel} — Semua Peserta Susulan`,
                                subtitle: `Tingkat ${row.tingkat} · ${kelasNote}`,
                                mapelId: row.mapelId,
                                statuses: 'all'
                              }),
                            'Klik untuk melihat seluruh daftar siswa susulan mapel ini'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : recapByKelas.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            Tidak ada data kelas yang cocok dengan filter yang dipilih.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center w-12">No</th>
                  <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider">Kelas &amp; Konsentrasi</th>
                  <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Tingkat</th>
                  <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Target</th>
                  <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Selesai</th>
                  <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Belum Ujian</th>
                  <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Curang / Blokir</th>
                  <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Waktu Habis / Aktif</th>
                  <th className="p-3.5 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Total Susulan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recapByKelas.map((row, idx) => {
                  const otherCount = row.kehabisanWaktu + row.sedangMengerjakan;
                  const mapelNote = getMapelFilterLabel();
                  return (
                    <tr key={`${row.tingkat}-${row.kelas}`} className="hover:bg-slate-50/80 transition">
                      <td className="p-3.5 text-xs font-mono text-slate-500 text-center tabular-nums">{idx + 1}</td>
                      <td className="p-3.5">
                        <span className="block text-sm font-bold text-slate-800">{row.kelas}</span>
                        <span className="block text-[11px] text-slate-400">{row.konsentrasiKeahlian}</span>
                      </td>
                      <td className="p-3.5 text-center">
                        <span className="inline-block px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-bold">
                          Tingkat {row.tingkat}
                        </span>
                      </td>
                      <td className="p-3.5 text-center text-xs font-bold text-slate-600 tabular-nums">{row.totalWajib}</td>
                      <td className="p-3.5 text-center">
                        {renderClickableCount(
                          row.sudahSelesai,
                          'success',
                          () =>
                            openStudentModal({
                              title: `Kelas ${row.kelas} — Sudah Selesai`,
                              subtitle: `${mapelNote} · Tingkat ${row.tingkat}`,
                              tingkat: row.tingkat,
                              kelas: row.kelas,
                              statuses: ['sudah_selesai']
                            }),
                          'Klik untuk melihat daftar siswa Sudah Selesai'
                        )}
                      </td>
                      <td className="p-3.5 text-center">
                        {renderClickableCount(
                          row.belumMengerjakan,
                          'neutral',
                          () =>
                            openStudentModal({
                              title: `Kelas ${row.kelas} — Belum Ujian`,
                              subtitle: `${mapelNote} · Tingkat ${row.tingkat}`,
                              tingkat: row.tingkat,
                              kelas: row.kelas,
                              statuses: ['belum_mengerjakan']
                            }),
                          'Klik untuk melihat daftar siswa Belum Ujian'
                        )}
                      </td>
                      <td className="p-3.5 text-center">
                        {renderClickableCount(
                          row.curang,
                          'danger',
                          () =>
                            openStudentModal({
                              title: `Kelas ${row.kelas} — Terkunci / Curang`,
                              subtitle: `${mapelNote} · Tingkat ${row.tingkat}`,
                              tingkat: row.tingkat,
                              kelas: row.kelas,
                              statuses: ['curang']
                            }),
                          'Klik untuk melihat daftar siswa Terkunci / Curang'
                        )}
                      </td>
                      <td className="p-3.5 text-center">
                        {renderClickableCount(
                          otherCount,
                          'amber',
                          () =>
                            openStudentModal({
                              title: `Kelas ${row.kelas} — Waktu Habis / Sesi Terputus`,
                              subtitle: `${mapelNote} · Tingkat ${row.tingkat}`,
                              tingkat: row.tingkat,
                              kelas: row.kelas,
                              statuses: ['kehabisan_waktu', 'sedang_mengerjakan']
                            }),
                          'Klik untuk melihat daftar siswa Waktu Habis / Aktif'
                        )}
                      </td>
                      <td className="p-3.5 text-center">
                        {renderClickableCount(
                          row.totalSusulan,
                          'primary',
                          () =>
                            openStudentModal({
                              title: `Kelas ${row.kelas} — Semua Peserta Susulan`,
                              subtitle: `${mapelNote} · Tingkat ${row.tingkat}`,
                              tingkat: row.tingkat,
                              kelas: row.kelas,
                              statuses: 'all'
                            }),
                          'Klik untuk melihat seluruh daftar siswa susulan kelas ini'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Popup Modal Daftar Siswa (Mounted in document.body above sidebar/header) */}
      {studentModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 z-[9990]"
            onClick={() => setStudentModal(null)}
          >
            <div
              className="bg-white rounded-2xl max-w-4xl w-full max-h-[88vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-4 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-bold font-display leading-snug">
                    {studentModal.title}
                  </h3>
                  <span className="text-[11px] font-bold bg-blue-600 text-white px-2.5 py-0.5 rounded-full tabular-nums shrink-0">
                    {modalStudents.length} siswa
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1 truncate">{studentModal.subtitle}</p>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                <button
                  type="button"
                  onClick={() => exportStudentsExcel(modalStudents, studentModal.title)}
                  className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs transition cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportStudentsPDF(modalStudents, studentModal.title)}
                  className="inline-flex items-center gap-1.5 bg-red-600 hover:bg-red-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs transition cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
                <button
                  id="btn-close-susulan-modal"
                  type="button"
                  onClick={() => setStudentModal(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
                  aria-label="Tutup daftar siswa"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Search & Quick Class Filter Toolbar */}
            <div className="px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
              <div className="flex flex-col sm:flex-row gap-2 flex-1">
                <div className="relative flex-1 max-w-sm">
                  <Search className="absolute left-3 top-2.5 text-slate-400 w-4 h-4" />
                  <input
                    id="susulan-modal-search-input"
                    type="text"
                    placeholder="Cari Nama, NIS, atau Kelas..."
                    value={modalSearch}
                    onChange={(e) => setModalSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-600 text-xs font-medium"
                  />
                </div>

                {modalAvailableClasses.length > 1 && (
                  <select
                    value={modalClassFilter}
                    onChange={(e) => setModalClassFilter(e.target.value)}
                    className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-600"
                  >
                    <option value="Semua">Semua Kelas ({modalAvailableClasses.length})</option>
                    {modalAvailableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <span className="text-xs font-medium text-slate-500 tabular-nums shrink-0">
                Menampilkan <strong className="text-slate-800">{modalStudents.length}</strong> peserta
              </span>
            </div>

            {/* Modal Adaptive Body: Card list on narrow viewports, streamlined table on md+ */}
            <div className="flex-1 overflow-y-auto bg-white">
              {modalStudents.length === 0 ? (
                <div className="p-12 text-center text-slate-400">
                  <CheckCircle className="w-12 h-12 mx-auto text-emerald-300 mb-2" />
                  <p className="font-semibold text-slate-600">Tidak ada peserta susulan pada kategori ini</p>
                  <p className="text-xs text-slate-400 mt-1">Semua peserta pada rincian yang diklik telah menyelesaikan ujian dengan baik.</p>
                </div>
              ) : (
                <>
                  {/* Mobile / Narrow Screen Stacked Cards (Easy to read, zero horizontal scroll) */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {modalStudents.slice(0, 400).map((item, idx) => (
                      <div key={`m-${item.NIS}-${item.mapelId}`} className="p-4 space-y-2.5 hover:bg-slate-50/70">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-mono font-bold text-slate-400 tabular-nums">#{idx + 1}</span>
                              <span className="text-sm font-bold text-slate-900 leading-snug">{item.nama}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <span className="text-[11px] font-mono font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
                                NIS {item.NIS}
                              </span>
                              <span className="text-[11px] font-bold bg-blue-50 text-blue-800 border border-blue-100 px-2 py-0.5 rounded">
                                {item.kelas} · Kls {item.tingkat}
                              </span>
                            </div>
                          </div>
                          <div className="shrink-0">{renderStatusCell(item.statusSusulan)}</div>
                        </div>

                        {modalHasMultipleMapels && (
                          <div className="text-xs font-semibold text-slate-700">
                            Mapel: <span className="text-slate-900">{item.namaMapel}</span>
                          </div>
                        )}

                        {!isReadOnlyGuru &&
                          item.statusSusulan !== 'belum_mengerjakan' &&
                          item.statusSusulan !== 'sudah_selesai' && (
                            <button
                              type="button"
                              onClick={() => setConfirmResetItem(item)}
                              className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-bold text-blue-700 hover:text-white bg-blue-50 hover:bg-blue-600 border border-blue-200 px-3 py-2 rounded-lg transition cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Izinkan Susulan</span>
                            </button>
                          )}
                      </div>
                    ))}
                  </div>

                  {/* Desktop / Tablet Clean Streamlined Table */}
                  <div className="hidden md:block">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 z-10">
                        <tr className="bg-slate-100 border-b border-slate-200">
                          <th className="px-4 py-3 text-[11px] font-bold uppercase text-slate-500 tracking-wider text-center w-12">No</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase text-slate-500 tracking-wider">Peserta (Nama &amp; NIS)</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase text-slate-500 tracking-wider">Kelas</th>
                          {modalHasMultipleMapels && (
                            <th className="px-4 py-3 text-[11px] font-bold uppercase text-slate-500 tracking-wider">Mata Pelajaran</th>
                          )}
                          <th className="px-4 py-3 text-[11px] font-bold uppercase text-slate-500 tracking-wider">Status</th>
                          {!isReadOnlyGuru && (
                            <th className="px-4 py-3 text-[11px] font-bold uppercase text-slate-500 tracking-wider text-right">Aksi</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {modalStudents.slice(0, 400).map((item, idx) => (
                          <tr key={`${item.NIS}-${item.mapelId}`} className="hover:bg-blue-50/35 transition">
                            <td className="px-4 py-3 text-xs font-mono text-slate-400 text-center tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="px-4 py-3">
                              <span className="block text-sm font-bold text-slate-900 leading-snug">{item.nama}</span>
                              <span className="inline-block text-[11px] font-mono font-semibold text-slate-500 mt-0.5 tabular-nums">
                                NIS: {item.NIS}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <span className="inline-block text-xs font-bold text-slate-800 bg-slate-100 px-2.5 py-0.5 rounded-md">
                                {item.kelas}
                              </span>
                              <span className="block text-[11px] text-slate-400 mt-0.5 truncate max-w-[180px]">
                                {item.konsentrasiKeahlian}
                              </span>
                            </td>
                            {modalHasMultipleMapels && (
                              <td className="px-4 py-3 text-xs font-semibold text-slate-800">
                                {item.namaMapel}
                              </td>
                            )}
                            <td className="px-4 py-3">
                              <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200">
                                {renderStatusCell(item.statusSusulan)}
                              </div>
                            </td>
                            {!isReadOnlyGuru && (
                              <td className="px-4 py-3 text-right">
                                {item.statusSusulan === 'sudah_selesai' ? (
                                  <span className="text-[11px] text-emerald-700 font-bold">
                                    Tuntas{'skor' in item && typeof item.skor === 'number' ? ` (${item.skor})` : ''}
                                  </span>
                                ) : item.statusSusulan !== 'belum_mengerjakan' ? (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmResetItem(item)}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-white hover:bg-blue-600 border border-blue-200 px-3 py-1.5 rounded-lg transition cursor-pointer whitespace-nowrap"
                                    title="Reset status & izinkan peserta mengikuti susulan"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Izinkan Susulan</span>
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-400 font-medium">Siap Ujian</span>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {modalStudents.length > 400 && (
                <div className="p-3 bg-slate-50 border-t border-slate-200 text-center text-xs text-slate-500">
                  Menampilkan 400 baris pertama di layar. Gunakan filter atau klik <strong>Excel / PDF</strong> untuk mengunduh seluruh {modalStudents.length} baris.
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] text-slate-500">
                Total terdata: <strong className="text-slate-700">{modalStudents.length}</strong> siswa
              </span>
              <button
                type="button"
                onClick={() => setStudentModal(null)}
                className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
            </div>
          </div>,
          document.body
        )}

      {/* Custom Confirmation Modal for Susulan Reset (Mounted in document.body) */}
      {confirmResetItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 z-[10000]">
            <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-100 overflow-hidden">
              <div className="p-6 space-y-2.5">
                <h3 className="text-sm font-black text-slate-900 font-display">Konfirmasi Izin Ujian Susulan</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Reset sesi dan izinkan <strong className="text-slate-900">{confirmResetItem.nama}</strong> (NIS:{' '}
                  <strong className="font-mono text-slate-900">{confirmResetItem.NIS}</strong>) mengikuti ujian susulan{' '}
                  <strong className="text-slate-900">&ldquo;{confirmResetItem.namaMapel}&rdquo;</strong>? Status blokir/pelanggaran akan dibersihkan.
                </p>
              </div>
              <div className="bg-slate-50 px-6 py-3.5 flex justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  disabled={resettingItem}
                  onClick={() => setConfirmResetItem(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={resettingItem}
                  onClick={executeResetStudent}
                  className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition shadow-xs cursor-pointer"
                >
                  {resettingItem ? 'Memproses...' : 'Ya, Izinkan Susulan'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
