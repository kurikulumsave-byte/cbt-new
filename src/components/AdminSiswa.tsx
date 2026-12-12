/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Siswa, TingkatKelas } from '../types';
import { apiFetch } from '../utils/api';
import { realtimeClient } from '../utils/realtime';
import { buildTingkatOptions, fetchMasterTingkat, getCachedTingkatList, subscribeTingkatUpdates } from '../utils/tingkat';
import { Plus, Edit, Trash2, Search, User, Filter, RefreshCw, Download, Upload, FileSpreadsheet, ChevronLeft, ChevronRight, AlertTriangle, X, CheckSquare } from 'lucide-react';
import { motion } from 'motion/react';
import * as XLSX from 'xlsx';

interface SiswaImportIssue {
  row: number;
  reason: string;
  solution: string;
}

interface ParsedSiswaResult {
  students: Siswa[];
  issues: SiswaImportIssue[];
}

function normalizeTingkatValue(raw: string): string {
  const cleaned = raw.trim();
  const t = cleaned.toLowerCase();
  if (!t) return getCachedTingkatList()[0]?.id_tingkat || '10';
  if (t.includes('xiii') || t === '13') return '13';
  if (t.includes('xii') || t === '12') return '12';
  if (t.includes('xi') || t === '11') return '11';
  if (t === 'x' || t.startsWith('x ') || t === '10') return '10';
  if (t.includes('ix') || t === '9') return '9';
  if (t.includes('viii') || t === '8') return '8';
  if (t.includes('vii') || t === '7') return '7';
  const matchedMaster = getCachedTingkatList().find(
    (m) => m.id_tingkat.toLowerCase() === t || m.nama_tingkat.toLowerCase() === t
  );
  if (matchedMaster) return matchedMaster.id_tingkat;
  return cleaned.slice(0, 16);
}

function mapRowsToSiswa(rows: any[][]): ParsedSiswaResult {
  const indexedNonEmpty = rows
    .map((r, idx) => ({ row: r, rowNum: idx + 1 }))
    .filter(({ row }) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== ''));

  if (indexedNonEmpty.length < 2) {
    return {
      students: [],
      issues: [
        {
          row: 1,
          reason: 'File kosong atau hanya berisi header tanpa baris data siswa.',
          solution: 'Isi minimal 1 baris data siswa di bawah baris header (NIS, Nama, Kelas, Tingkat, KonsentrasiKeahlian).'
        }
      ]
    };
  }

  const headerIdxInList = indexedNonEmpty.findIndex(({ row }) => {
    const joined = row.map((c) => String(c ?? '').trim().toLowerCase()).join('|');
    return joined.includes('nis') && joined.includes('nama');
  });
  if (headerIdxInList === -1) {
    throw new Error(
      'Format kolom tidak dikenali! Pastikan baris header memiliki kolom: NIS, Nama, Kelas, Tingkat, KonsentrasiKeahlian.'
    );
  }

  const headers = indexedNonEmpty[headerIdxInList].row.map((h) =>
    String(h ?? '')
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase()
  );

  const nisIdx = headers.findIndex((h) => h.includes('nis'));
  const namaIdx = headers.findIndex((h) => h.includes('nama'));
  const kelasIdx = headers.findIndex((h) => h.includes('kelas'));
  const tingkatIdx = headers.findIndex((h) => h.includes('tingkat'));
  const konsentrasiIdx = headers.findIndex(
    (h) => h.includes('konsentrasi') || h.includes('jurusan') || h.includes('keahlian')
  );

  if (nisIdx === -1 || namaIdx === -1 || kelasIdx === -1 || tingkatIdx === -1) {
    throw new Error(
      'Format kolom kurang lengkap! Wajib memiliki kolom: NIS, Nama, Kelas, Tingkat, dan KonsentrasiKeahlian.'
    );
  }

  const dedupByNis = new Map<string, Siswa>();
  const issues: SiswaImportIssue[] = [];

  for (let i = headerIdxInList + 1; i < indexedNonEmpty.length; i++) {
    const { row, rowNum } = indexedNonEmpty[i];
    // IMPORTANT: Keep apostrophes (', ’), quotes ("), commas, and punctuation intact without stripping
    const readCell = (idx: number) => {
      if (idx === -1) return '';
      return String(row[idx] ?? '').replace(/\u00A0/g, ' ').trim();
    };

    const NIS = readCell(nisIdx);
    const nama = readCell(namaIdx);
    const kelas = readCell(kelasIdx);
    const rawTingkat = readCell(tingkatIdx);
    const konsentrasiKeahlian = readCell(konsentrasiIdx);

    if (NIS.toLowerCase() === 'nis' || NIS.toLowerCase() === 'contoh') continue;

    if (!NIS || !nama || !kelas) {
      const missingFields = [
        !NIS ? 'NIS' : '',
        !nama ? 'Nama' : '',
        !kelas ? 'Kelas' : ''
      ].filter(Boolean);
      issues.push({
        row: rowNum,
        reason: `Kolom wajib kosong: ${missingFields.join(', ')}.`,
        solution: `Lengkapi kolom ${missingFields.join(', ')} pada baris ${rowNum} lalu impor ulang.`
      });
      continue;
    }

    if (dedupByNis.has(NIS)) {
      issues.push({
        row: rowNum,
        reason: `NIS "${NIS}" duplikat di dalam file impor.`,
        solution: `Pastikan setiap siswa memiliki NIS unik; data baris ${rowNum} menimpa baris sebelumnya.`
      });
    }

    if (!rawTingkat) {
      issues.push({
        row: rowNum,
        reason: `Kolom Tingkat kosong untuk ${nama} (otomatis diisi 10).`,
        solution: 'Isi kolom Tingkat dengan 10, 11, atau 12 (atau X, XI, XII).'
      });
    }

    dedupByNis.set(NIS, {
      NIS,
      nama,
      kelas,
      tingkat: normalizeTingkatValue(rawTingkat),
      konsentrasiKeahlian: konsentrasiKeahlian || 'Umum'
    });
  }

  return {
    students: Array.from(dedupByNis.values()),
    issues
  };
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cols: string[] = [];
  let inDoubleQuotes = false;
  let current = '';

  for (let j = 0; j < line.length; j++) {
    const char = line[j];
    // IMPORTANT: Never treat single quote / apostrophe (') as quote delimiter so names like Ma'ruf, A'isyah, Syafi'i stay intact!
    if (char === '"') {
      if (inDoubleQuotes && line[j + 1] === '"') {
        current += '"';
        j++;
      } else {
        inDoubleQuotes = !inDoubleQuotes;
      }
    } else if (char === delimiter && !inDoubleQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cols.push(current.trim());
  return cols;
}

const parseCSV = (rawText: string): ParsedSiswaResult => {
  const text = rawText.replace(/^\uFEFF/, '');
  const rawLines = text.split(/\r?\n/);
  const nonEmptyLines = rawLines.filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length < 2) return mapRowsToSiswa([]);

  // Auto-detect delimiter from likely header line (supports ',' ';' and tab)
  const headerSample =
    nonEmptyLines.find((l) => {
      const lower = l.toLowerCase();
      return lower.includes('nis') && lower.includes('nama');
    }) || nonEmptyLines[0];

  let delimiter = ',';
  const semiCount = (headerSample.match(/;/g) || []).length;
  const commaCount = (headerSample.match(/,/g) || []).length;
  const tabCount = (headerSample.match(/\t/g) || []).length;
  if (tabCount > commaCount && tabCount > semiCount) delimiter = '\t';
  else if (semiCount > commaCount) delimiter = ';';

  const rows = rawLines.map((line) => (line.trim().length > 0 ? splitDelimitedLine(line, delimiter) : []));
  return mapRowsToSiswa(rows);
};

const parseExcelWorkbook = (buffer: ArrayBuffer): ParsedSiswaResult => {
  const workbook = XLSX.read(buffer, { type: 'array', cellText: true, codepage: 65001 });
  const targetSheetName =
    workbook.SheetNames.find((name) => name.toLowerCase().includes('data')) ||
    workbook.SheetNames.find((name) => !name.toLowerCase().includes('panduan')) ||
    workbook.SheetNames[0];
  if (!targetSheetName) return mapRowsToSiswa([]);
  const sheet = workbook.Sheets[targetSheetName];
  const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '', raw: false });
  return mapRowsToSiswa(rows);
};

interface AdminSiswaProps {
  onShowNotification: (type: 'success' | 'error' | 'info', text: string) => void;
  initialFilterTingkat?: string;
}

const PAGE_SIZE = 50;

export const AdminSiswa: React.FC<AdminSiswaProps> = ({ onShowNotification, initialFilterTingkat }) => {
  const [siswaList, setSiswaList] = useState<Siswa[]>([]);
  const [tingkatList, setTingkatList] = useState<TingkatKelas[]>(() => getCachedTingkatList());
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filterKelas, setFilterKelas] = useState('Semua');
  const [filterTingkat, setFilterTingkat] = useState(initialFilterTingkat || 'Semua');
  const [page, setPage] = useState(1);

  // Selection, Import Preview & Bulk Delete States
  const [selectedNis, setSelectedNis] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteModal, setDeleteModal] = useState<{
    mode: 'single' | 'selected' | 'all';
    nis?: string;
    nama?: string;
    count: number;
  } | null>(null);
  const [importPreviewModal, setImportPreviewModal] = useState<{
    fileName: string;
    students: Siswa[];
    issues: SiswaImportIssue[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const headerCheckboxRef = useRef<HTMLInputElement>(null);

  // Form State
  const [editingSiswa, setEditingSiswa] = useState<Siswa | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formNIS, setFormNIS] = useState('');
  const [formNama, setFormNama] = useState('');
  const [formKelas, setFormKelas] = useState('');
  const [formTingkat, setFormTingkat] = useState('10');
  const [formKonsentrasi, setFormKonsentrasi] = useState('');

  const fetchSiswa = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/siswa');
      const data = await res.json();
      const nextList: Siswa[] = Array.isArray(data) ? data : [];
      setSiswaList(nextList);
      const validNisSet = new Set(nextList.map((s) => s.NIS));
      setSelectedNis((prev) => prev.filter((n) => validNisSet.has(n)));
    } catch {
      onShowNotification('error', 'Gagal memuat data siswa');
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
    fetchSiswa();
    fetchMasterTingkat().then(setTingkatList);
    const unsubTingkat = subscribeTingkatUpdates(setTingkatList);
    const unsub = realtimeClient.subscribeDebounced(
      (ev) => ev.type === 'db:siswa',
      () => fetchSiswa(),
      1200
    );
    return () => {
      unsub();
      unsubTingkat();
    };
  }, []);

  useEffect(() => {
    setPage(1);
  }, [search, filterKelas, filterTingkat]);

  const tingkatFilterOptions = React.useMemo(
    () => buildTingkatOptions(tingkatList, siswaList.map((s) => s.tingkat), false),
    [tingkatList, siswaList]
  );

  const tingkatFormOptions = React.useMemo(
    () => buildTingkatOptions(tingkatList, editingSiswa ? [editingSiswa.tingkat] : [], true),
    [tingkatList, editingSiswa]
  );

  const handleOpenAddForm = () => {
    setEditingSiswa(null);
    setFormNIS('');
    setFormNama('');
    setFormKelas('');
    setFormTingkat(tingkatFormOptions[0]?.value || '10');
    setFormKonsentrasi('');
    setIsFormOpen(true);
  };

  const handleOpenEditForm = (siswa: Siswa) => {
    setEditingSiswa(siswa);
    setFormNIS(siswa.NIS);
    setFormNama(siswa.nama);
    setFormKelas(siswa.kelas);
    setFormTingkat(siswa.tingkat);
    setFormKonsentrasi(siswa.konsentrasiKeahlian);
    setIsFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formNIS || !formNama || !formKelas || !formKonsentrasi) {
      onShowNotification('error', 'Semua bidang wajib diisi!');
      return;
    }

    const payload: Siswa = {
      NIS: formNIS.trim(),
      nama: formNama.trim(),
      kelas: formKelas.trim(),
      tingkat: formTingkat,
      konsentrasiKeahlian: formKonsentrasi.trim()
    };

    try {
      if (editingSiswa) {
        const res = await apiFetch(`/api/admin/siswa/${editingSiswa.NIS}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          onShowNotification('success', `Data siswa ${formNama} berhasil diperbarui!`);
          fetchSiswa();
          setIsFormOpen(false);
        } else {
          const errData = await res.json();
          onShowNotification('error', errData.error || 'Gagal memperbarui data siswa');
        }
      } else {
        const res = await apiFetch('/api/admin/siswa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          onShowNotification('success', `Siswa ${formNama} berhasil ditambahkan!`);
          fetchSiswa();
          setIsFormOpen(false);
        } else {
          const errData = await res.json();
          onShowNotification('error', errData.error || 'Gagal menambahkan siswa');
        }
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan.');
    }
  };

  const handleDelete = (nis: string, nama: string) => {
    setDeleteModal({ mode: 'single', nis, nama, count: 1 });
  };

  const handleConfirmDeleteModal = async () => {
    if (!deleteModal) return;
    setDeleting(true);
    try {
      if (deleteModal.mode === 'single' && deleteModal.nis) {
        const res = await apiFetch(`/api/admin/siswa/${encodeURIComponent(deleteModal.nis)}`, { method: 'DELETE' });
        if (res.ok) {
          onShowNotification('success', `Siswa ${deleteModal.nama || deleteModal.nis} berhasil dihapus.`);
          setSelectedNis((prev) => prev.filter((n) => n !== deleteModal.nis));
          setDeleteModal(null);
          await fetchSiswa();
        } else {
          const err = await res.json().catch(() => ({}));
          onShowNotification('error', err.error || 'Gagal menghapus siswa.');
        }
      } else if (deleteModal.mode === 'selected') {
        const res = await apiFetch('/api/admin/siswa/bulk-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nisList: selectedNis })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          onShowNotification('success', `${data.deletedCount} siswa terpilih berhasil dihapus.`);
          setSelectedNis([]);
          setDeleteModal(null);
          await fetchSiswa();
        } else {
          onShowNotification('error', data.error || 'Gagal menghapus siswa terpilih.');
        }
      } else if (deleteModal.mode === 'all') {
        const res = await apiFetch('/api/admin/siswa/delete-all', { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          onShowNotification('success', data.message || 'Seluruh data siswa berhasil dihapus.');
          setSelectedNis([]);
          setDeleteModal(null);
          await fetchSiswa();
        } else {
          onShowNotification('error', data.error || 'Gagal menghapus seluruh data siswa.');
        }
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan saat menghapus data siswa.');
    } finally {
      setDeleting(false);
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isExcel = /\.(xlsx|xls)$/i.test(file.name);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const buf = event.target?.result as ArrayBuffer;
        if (!buf) return;

        let parsed: ParsedSiswaResult;
        if (isExcel) {
          parsed = parseExcelWorkbook(buf);
        } else {
          let text = new TextDecoder('utf-8').decode(buf);
          // Fallback to Windows-1252 / ANSI if CSV from desktop Excel contains replacement characters
          if (text.includes('\uFFFD')) {
            text = new TextDecoder('windows-1252').decode(buf);
          }
          parsed = parseCSV(text);
        }

        if (parsed.students.length === 0 && parsed.issues.length === 0) {
          onShowNotification(
            'error',
            'Tidak ada data siswa ditemukan. Solusi: unduh Template Excel dan isi data mulai baris ke-2.'
          );
          return;
        }

        if (parsed.students.length === 0) {
          onShowNotification(
            'error',
            `Impor gagal (${parsed.issues.length} baris bermasalah). Periksa alasan & solusi pada jendela pratinjau.`
          );
        }

        setImportPreviewModal({
          fileName: file.name,
          students: parsed.students,
          issues: parsed.issues
        });
      } catch (err: any) {
        onShowNotification(
          'error',
          'Kesalahan membaca file impor: ' + (err?.message || 'Format tidak valid. Gunakan Template Excel yang tersedia.')
        );
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };

    reader.readAsArrayBuffer(file);
  };

  const handleConfirmImportSiswa = async () => {
    if (!importPreviewModal || importPreviewModal.students.length === 0) return;
    const students = importPreviewModal.students;
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/siswa/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(students)
      });

      if (res.ok) {
        const result = await res.json();
        setImportPreviewModal(null);
        onShowNotification(
          'success',
          `Berhasil mengimpor! Ditambahkan: ${result.addedCount}, Diperbarui: ${result.updatedCount}`
        );
        await fetchSiswa();
      } else {
        const errData = await res.json().catch(() => ({}));
        onShowNotification('error', errData.error || 'Gagal mengimpor siswa.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan saat mengimpor data siswa.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportExcel = () => {
    if (siswaList.length === 0) {
      onShowNotification('error', 'Tidak ada data siswa untuk diekspor!');
      return;
    }

    const aoa = [
      ['NIS', 'Nama', 'Kelas', 'Tingkat', 'KonsentrasiKeahlian'],
      ...siswaList.map((s) => [s.NIS, s.nama, s.kelas, s.tingkat, s.konsentrasiKeahlian])
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 16 }, { wch: 30 }, { wch: 16 }, { wch: 12 }, { wch: 30 }];
    // Format NIS cells as plain text so Excel keeps leading zeros
    for (let r = 1; r <= siswaList.length; r++) {
      const cellRef = XLSX.utils.encode_cell({ r, c: 0 });
      if (ws[cellRef]) {
        ws[cellRef].t = 's';
        ws[cellRef].z = '@';
      }
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data_Siswa');
    XLSX.writeFile(wb, 'Data_Siswa_CBT.xlsx');
    onShowNotification('success', 'Data siswa berhasil diekspor per kolom ke Excel (.xlsx)!');
  };

  const handleDownloadTemplate = () => {
    const aoa = [
      ['NIS', 'Nama', 'Kelas', 'Tingkat', 'KonsentrasiKeahlian'],
      ['1001', "Muhammad Ma'ruf", 'XII-RPL-1', '12', 'Rekayasa Perangkat Lunak'],
      ['1002', "Siti A'isyah Putri", 'XI-TKJ-2', '11', 'Teknik Komputer dan Jaringan'],
      ['1003', 'Budi Santoso, S.Pd. / "Ana"', 'X-AK-3', '10', 'Akuntansi & Keuangan']
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 16 }, { wch: 32 }, { wch: 16 }, { wch: 12 }, { wch: 34 }];
    for (let r = 1; r <= 3; r++) {
      const cellRef = XLSX.utils.encode_cell({ r, c: 0 });
      if (ws[cellRef]) {
        ws[cellRef].t = 's';
        ws[cellRef].z = '@';
      }
    }

    const guideAoa = [
      ['Kolom', 'Wajib', 'Keterangan & Contoh Pengisian'],
      ['NIS', 'Ya', 'Nomor Induk Siswa unik (otomatis menjadi username & password awal). Contoh: 1001'],
      ['Nama', 'Ya', "Nama lengkap siswa. Aman memakai tanda baca seperti petik satu ('), koma (,), titik (.), atau kutip (\") — contoh: Muhammad Ma'ruf"],
      ['Kelas', 'Ya', 'Nama rombel/kelas siswa. Contoh: XII-RPL-1 atau X.1'],
      ['Tingkat', 'Ya', 'Isi angka tingkat: 10, 11, atau 12 (bisa juga X, XI, XII)'],
      ['KonsentrasiKeahlian', 'Opsional', 'Nama jurusan/keahlian siswa (jika dikosongkan otomatis diisi Umum)']
    ];
    const guideWs = XLSX.utils.aoa_to_sheet(guideAoa);
    guideWs['!cols'] = [{ wch: 24 }, { wch: 12 }, { wch: 84 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data_Siswa');
    XLSX.utils.book_append_sheet(wb, guideWs, 'Panduan_Impor');
    XLSX.writeFile(wb, 'Template_Impor_Siswa_CBT.xlsx');
    onShowNotification('info', 'Template Excel per kolom berhasil diunduh!');
  };

  const listKelas = Array.from(new Set(siswaList.map((s) => s.kelas))).sort();

  const filteredSiswa = siswaList.filter((s) => {
    const matchesSearch = s.nama.toLowerCase().includes(search.toLowerCase()) || s.NIS.includes(search);
    const matchesKelas = filterKelas === 'Semua' || s.kelas === filterKelas;
    const matchesTingkat = filterTingkat === 'Semua' || s.tingkat === filterTingkat;
    return matchesSearch && matchesKelas && matchesTingkat;
  });

  const totalPages = Math.max(1, Math.ceil(filteredSiswa.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedSiswa = filteredSiswa.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectedSet = new Set(selectedNis);
  const pageAllSelected = paginatedSiswa.length > 0 && paginatedSiswa.every((s) => selectedSet.has(s.NIS));
  const pageSomeSelected = paginatedSiswa.some((s) => selectedSet.has(s.NIS)) && !pageAllSelected;

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = pageSomeSelected;
    }
  }, [pageSomeSelected]);

  const toggleSelectOne = (nis: string) => {
    setSelectedNis((prev) => (prev.includes(nis) ? prev.filter((item) => item !== nis) : [...prev, nis]));
  };

  const toggleSelectPage = () => {
    const pageNis = paginatedSiswa.map((s) => s.NIS);
    if (pageAllSelected) {
      const pageSet = new Set(pageNis);
      setSelectedNis((prev) => prev.filter((n) => !pageSet.has(n)));
    } else {
      setSelectedNis((prev) => Array.from(new Set([...prev, ...pageNis])));
    }
  };

  const selectAllFiltered = () => {
    setSelectedNis(Array.from(new Set([...selectedNis, ...filteredSiswa.map((s) => s.NIS)])));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 font-display">Data Master Siswa</h2>
          <p className="text-sm text-slate-500 tabular-nums">
            Kelola informasi peserta ujian ({siswaList.length.toLocaleString('id-ID')} siswa terdaftar di database).
          </p>
        </div>
        <div className="flex flex-wrap gap-2 w-full lg:w-auto">
          <button
            id="btn-add-siswa"
            onClick={handleOpenAddForm}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-medium px-4 py-2.5 rounded-lg shadow-sm transition duration-200 text-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Siswa</span>
          </button>

          <button
            id="btn-import-siswa"
            onClick={() => fileInputRef.current?.click()}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-medium px-4 py-2.5 rounded-lg shadow-sm transition duration-200 text-xs cursor-pointer whitespace-nowrap shrink-0"
            title="Impor siswa massal via Excel (.xlsx) atau CSV"
          >
            <Upload className="w-4 h-4" />
            <span>Impor Excel / CSV</span>
          </button>
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImportFile}
            accept=".xlsx,.xls,.csv"
            className="hidden"
          />

          <button
            id="btn-export-siswa"
            onClick={handleExportExcel}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-slate-600 hover:bg-slate-700 text-white font-medium px-4 py-2.5 rounded-lg shadow-sm transition duration-200 text-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor Excel</span>
          </button>

          <button
            id="btn-template-siswa"
            onClick={handleDownloadTemplate}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-600 text-white font-medium px-4 py-2.5 rounded-lg shadow-sm transition duration-200 text-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Template Excel</span>
          </button>

          <button
            id="btn-delete-all-siswa"
            type="button"
            disabled={siswaList.length === 0 || deleting}
            onClick={() => setDeleteModal({ mode: 'all', count: siswaList.length })}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg shadow-sm transition duration-200 text-xs cursor-pointer whitespace-nowrap shrink-0"
            title="Hapus permanen seluruh data siswa dari database"
          >
            <Trash2 className="w-4 h-4" />
            <span>Hapus Semua Siswa</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-100 flex flex-col md:flex-row gap-4 items-center">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-3 top-3.5 text-slate-400 w-4 h-4" />
          <input
            id="search-siswa-input"
            type="text"
            placeholder="Cari berdasarkan nama atau NIS..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
          />
        </div>

        <div className="flex gap-3 w-full md:w-auto shrink-0">
          <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
            <Filter className="w-4 h-4 text-slate-400" />
            <select
              id="filter-tingkat-siswa"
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

          <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
            <Filter className="w-4 h-4 text-slate-400" />
            <select
              id="filter-kelas-siswa"
              value={filterKelas}
              onChange={(e) => setFilterKelas(e.target.value)}
              className="bg-transparent focus:outline-none text-xs text-slate-600 font-medium"
            >
              <option value="Semua">Kelas: Semua</option>
              {listKelas.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
          </div>

          <button
            id="refresh-siswa-btn"
            onClick={fetchSiswa}
            className="p-2.5 border border-slate-200 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-50 transition cursor-pointer"
            title="Muat Ulang"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        </div>
      </div>

      {/* Form Dialog Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-xl shadow-2xl border border-slate-100 max-w-lg w-full overflow-hidden"
          >
            <div className="bg-blue-600 p-4 text-white flex justify-between items-center">
              <h3 className="font-semibold text-lg font-display">
                {editingSiswa ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
              </h3>
              <button
                id="close-siswa-form"
                onClick={() => setIsFormOpen(false)}
                className="text-white/80 hover:text-white text-xl font-bold focus:outline-none cursor-pointer"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Nomor Induk Siswa (NIS)</label>
                <input
                  id="siswa-nis-input"
                  type="text"
                  placeholder="Contoh: 1001"
                  value={formNIS}
                  onChange={(e) => setFormNIS(e.target.value)}
                  disabled={!!editingSiswa}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm disabled:bg-slate-100 font-mono"
                  required
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">NIS juga berfungsi sebagai password default login siswa</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Nama Lengkap Siswa</label>
                <input
                  id="siswa-nama-input"
                  type="text"
                  placeholder="Contoh: Ahmad Dani"
                  value={formNama}
                  onChange={(e) => setFormNama(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Tingkat</label>
                  <select
                    id="siswa-tingkat-input"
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
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Nama Kelas</label>
                  <input
                    id="siswa-kelas-input"
                    type="text"
                    placeholder="Contoh: XII-RPL-1"
                    value={formKelas}
                    onChange={(e) => setFormKelas(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Konsentrasi Keahlian (Jurusan)</label>
                <input
                  id="siswa-konsentrasi-input"
                  type="text"
                  placeholder="Contoh: Rekayasa Perangkat Lunak"
                  value={formKonsentrasi}
                  onChange={(e) => setFormKonsentrasi(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
                  required
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  id="btn-cancel-siswa"
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-50 rounded-lg transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  id="btn-save-siswa"
                  type="submit"
                  className="px-5 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg shadow-sm transition cursor-pointer"
                >
                  {editingSiswa ? 'Simpan Perubahan' : 'Tambahkan Siswa'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Selection Bulk Action Bar */}
      {selectedNis.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-blue-900">
            <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
            <span className="font-bold tabular-nums">
              {selectedNis.length.toLocaleString('id-ID')} siswa dipilih
            </span>
            {filteredSiswa.some((s) => !selectedSet.has(s.NIS)) && (
              <button
                type="button"
                onClick={selectAllFiltered}
                className="underline font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
              >
                Pilih semua {filteredSiswa.length.toLocaleString('id-ID')} hasil filter
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedNis([])}
              className="px-3 py-1.5 rounded-lg border border-blue-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              Batalkan Pilihan
            </button>
            <button
              id="btn-delete-selected-siswa"
              type="button"
              disabled={deleting}
              onClick={() => setDeleteModal({ mode: 'selected', count: selectedNis.length })}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Terpilih ({selectedNis.length.toLocaleString('id-ID')})</span>
            </button>
          </div>
        </div>
      )}

      {/* Table List of Students */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center gap-3">
            <RefreshCw className="w-8 h-8 animate-spin text-blue-600" />
            <p>Memuat data siswa dari database...</p>
          </div>
        ) : filteredSiswa.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <User className="w-12 h-12 mx-auto text-slate-300 mb-2" />
            <p className="font-medium text-slate-500">Tidak ada siswa yang ditemukan</p>
            <p className="text-xs text-slate-400 mt-1">Gunakan kata kunci lain atau tambahkan siswa baru.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-100">
                    <th className="p-4 w-11 text-center">
                      <input
                        id="checkbox-select-all-siswa"
                        ref={headerCheckboxRef}
                        type="checkbox"
                        checked={pageAllSelected}
                        onChange={toggleSelectPage}
                        aria-label="Pilih semua siswa di halaman ini"
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                      />
                    </th>
                    <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">NIS</th>
                    <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Nama Lengkap</th>
                    <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Tingkat / Kelas</th>
                    <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Konsentrasi Keahlian</th>
                    <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Status Akun</th>
                    <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedSiswa.map((siswa) => {
                    const isChecked = selectedSet.has(siswa.NIS);
                    return (
                      <tr
                        key={siswa.NIS}
                        className={`transition ${isChecked ? 'bg-blue-50/50 hover:bg-blue-50/80' : 'hover:bg-slate-50/50'}`}
                      >
                        <td className="p-4 text-center">
                          <input
                            id={`checkbox-siswa-${siswa.NIS}`}
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectOne(siswa.NIS)}
                            aria-label={`Pilih siswa ${siswa.nama}`}
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                          />
                        </td>
                        <td className="p-4 text-sm font-mono font-semibold text-slate-700 tabular-nums">{siswa.NIS}</td>
                        <td className="p-4 text-sm font-semibold text-slate-800">{siswa.nama}</td>
                        <td className="p-4 text-xs font-semibold text-blue-700">
                          Tingkat {siswa.tingkat} · {siswa.kelas}
                        </td>
                        <td className="p-4 text-sm text-slate-600">{siswa.konsentrasiKeahlian}</td>
                        <td className="p-4 text-xs font-semibold">
                          {siswa.statusBlokir ? (
                            <span className="text-red-600">Terkunci ({siswa.statusBlokir})</span>
                          ) : (
                            <span className="text-emerald-700">Aktif</span>
                          )}
                        </td>
                        <td className="p-4 text-right">
                          <div className="flex justify-end gap-1.5">
                            <button
                              id={`btn-edit-siswa-${siswa.NIS}`}
                              onClick={() => handleOpenEditForm(siswa)}
                              className="p-1.5 rounded-md hover:bg-blue-50 text-blue-600 hover:text-blue-700 transition cursor-pointer"
                              title="Edit Siswa"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              id={`btn-delete-siswa-${siswa.NIS}`}
                              onClick={() => handleDelete(siswa.NIS, siswa.nama)}
                              className="p-1.5 rounded-md hover:bg-red-50 text-red-500 hover:text-red-600 transition cursor-pointer"
                              title="Hapus Siswa"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredSiswa.length > PAGE_SIZE && (
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row justify-between items-center gap-3 text-xs text-slate-600">
                <span className="tabular-nums">
                  Menampilkan <strong>{(safePage - 1) * PAGE_SIZE + 1}</strong>–<strong>{Math.min(safePage * PAGE_SIZE, filteredSiswa.length)}</strong> dari{' '}
                  <strong>{filteredSiswa.length.toLocaleString('id-ID')}</strong> siswa
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <span className="font-mono font-bold tabular-nums px-2">
                    Hal {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-siswa-modal-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-red-600 text-white">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 id="delete-siswa-modal-title" className="font-bold text-sm font-display">
                  {deleteModal.mode === 'all'
                    ? 'Konfirmasi Hapus Semua Siswa'
                    : deleteModal.mode === 'selected'
                      ? 'Konfirmasi Hapus Siswa Terpilih'
                      : 'Konfirmasi Hapus Siswa'}
                </h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteModal(null)}
                className="p-1 rounded-lg hover:bg-red-700/80 text-white/90 hover:text-white transition cursor-pointer"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-900 space-y-1.5">
                {deleteModal.mode === 'all' ? (
                  <>
                    <p className="font-bold">
                      Anda akan menghapus SELURUH {deleteModal.count.toLocaleString('id-ID')} siswa dari database!
                    </p>
                    <p className="text-red-800 leading-relaxed">
                      Seluruh akun siswa, sesi ujian aktif, serta riwayat nilai ujian milik siswa akan ikut terhapus permanen. Data Mata Pelajaran dan Bank Soal tetap aman.
                    </p>
                  </>
                ) : deleteModal.mode === 'selected' ? (
                  <>
                    <p className="font-bold">
                      Anda akan menghapus {deleteModal.count.toLocaleString('id-ID')} siswa yang diceklis.
                    </p>
                    <p className="text-red-800 leading-relaxed">
                      Sesi ujian dan hasil ujian milik siswa yang dipilih juga akan dihapus permanen.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-bold">
                      Hapus siswa {deleteModal.nama} (NIS: {deleteModal.nis})?
                    </p>
                    <p className="text-red-800 leading-relaxed">
                      Data siswa beserta sesi dan hasil ujiannya akan dihapus permanen.
                    </p>
                  </>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  id="btn-cancel-delete-siswa-modal"
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  id="btn-confirm-delete-siswa-modal"
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDeleteModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  {deleting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menghapus...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {deleteModal.mode === 'all'
                          ? 'Ya, Hapus Semua Siswa'
                          : deleteModal.mode === 'selected'
                            ? `Hapus ${deleteModal.count.toLocaleString('id-ID')} Siswa`
                            : 'Ya, Hapus Siswa'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Import Preview Confirmation Modal (Iframe-safe replacement for window.confirm) */}
      {importPreviewModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-emerald-600 text-white">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 shrink-0" />
                <div>
                  <h3 className="font-bold text-sm font-display">Konfirmasi Impor Data Siswa</h3>
                  <p className="text-[11px] text-emerald-100 truncate max-w-md">{importPreviewModal.fileName}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => setImportPreviewModal(null)}
                className="p-1 rounded-lg hover:bg-emerald-700/80 text-white/90 hover:text-white transition cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div
                className={`rounded-xl border px-4 py-3 text-xs ${
                  importPreviewModal.students.length > 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {importPreviewModal.students.length > 0 ? (
                  <>
                    Terbaca <strong>{importPreviewModal.students.length.toLocaleString('id-ID')}</strong> data siswa siap impor. Nama bertanda kutip/tanda baca (seperti <code>Ma&apos;ruf</code>) tetap terbaca utuh, dan NIS yang sama akan diperbarui otomatis.
                  </>
                ) : (
                  <>
                    <strong>Tidak ada baris siswa valid</strong> yang dapat diimpor dari file ini. Periksa catatan alasan &amp; solusi di bawah.
                  </>
                )}
              </div>

              {importPreviewModal.issues.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
                  <div className="text-xs font-bold text-amber-900">
                    Catatan / Baris Bermasalah ({importPreviewModal.issues.length})
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {importPreviewModal.issues.slice(0, 30).map((iss, i) => (
                      <div key={i} className="bg-white/90 border border-amber-200/80 rounded-lg px-2.5 py-1.5 text-[11px] space-y-0.5">
                        <div className="font-bold text-amber-950">Baris {iss.row}: {iss.reason}</div>
                        <div className="text-emerald-800">Solusi: {iss.solution}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {importPreviewModal.students.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                        <th className="p-2.5">NIS</th>
                        <th className="p-2.5">Nama</th>
                        <th className="p-2.5">Kelas</th>
                        <th className="p-2.5">Tingkat</th>
                        <th className="p-2.5">Konsentrasi Keahlian</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {importPreviewModal.students.slice(0, 5).map((s, idx) => (
                        <tr key={idx}>
                          <td className="p-2.5 font-mono font-semibold text-slate-700">{s.NIS}</td>
                          <td className="p-2.5 font-semibold text-slate-900">{s.nama}</td>
                          <td className="p-2.5 text-blue-700 font-medium">{s.kelas}</td>
                          <td className="p-2.5 text-slate-600">{s.tingkat}</td>
                          <td className="p-2.5 text-slate-600">{s.konsentrasiKeahlian}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {importPreviewModal.students.length > 5 && (
                    <div className="px-3 py-2 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 text-center">
                      ... dan {(importPreviewModal.students.length - 5).toLocaleString('id-ID')} baris siswa lainnya
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  id="btn-cancel-import-siswa"
                  type="button"
                  disabled={loading}
                  onClick={() => setImportPreviewModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold transition cursor-pointer"
                >
                  {importPreviewModal.students.length > 0 ? 'Batal' : 'Tutup'}
                </button>
                {importPreviewModal.students.length > 0 && (
                  <button
                    id="btn-confirm-import-siswa"
                    type="button"
                    disabled={loading}
                    onClick={handleConfirmImportSiswa}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Mengimpor...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        <span>Ya, Impor {importPreviewModal.students.length.toLocaleString('id-ID')} Siswa</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
