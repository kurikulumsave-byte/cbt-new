/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { HasilUjian, MataPelajaran, Soal, Siswa, TingkatKelas } from '../types';
import { apiFetch, getApiBaseUrl, resolveApiUrl } from '../utils/api';
import { realtimeClient } from '../utils/realtime';
import { buildTingkatOptions, fetchMasterTingkat, getCachedTingkatList, subscribeTingkatUpdates } from '../utils/tingkat';
import * as XLSX from 'xlsx';
import {
  Search,
  FileSpreadsheet,
  Filter,
  RefreshCw,
  Award,
  Trash2,
  AlertTriangle,
  X,
  CheckSquare,
  Eye,
  EyeOff,
  Users,
  ExternalLink,
  Image as ImageIcon
} from 'lucide-react';

interface AdminHasilUjianProps {
  onShowNotification: (type: 'success' | 'error' | 'info' | 'realtime', text: string) => void;
  userRole?: 'admin' | 'guru';
}

const getResultKey = (r: Pick<HasilUjian, 'NIS' | 'mapelId'>) => `${r.NIS}::${r.mapelId}`;

function extractEssayAnswer(rawAns: any): {
  isEssayObj: boolean;
  text: string;
  hasPhoto: boolean;
  previewSrc: string;
} {
  if (
    rawAns &&
    typeof rawAns === 'object' &&
    !Array.isArray(rawAns) &&
    ('text' in rawAns || 'imageUrl' in rawAns || 'imageData' in rawAns || 'imageId' in rawAns)
  ) {
    const text = typeof rawAns.text === 'string' ? rawAns.text.trim() : '';
    const rawUrl = typeof rawAns.imageUrl === 'string' ? rawAns.imageUrl.trim() : '';
    const resolvedRawUrl = rawUrl && rawUrl.startsWith('/') ? resolveApiUrl(rawUrl) : rawUrl;
    const rawData = typeof rawAns.imageData === 'string' ? rawAns.imageData.trim() : '';
    const previewSrc = resolvedRawUrl || rawData;
    return { isEssayObj: true, text, hasPhoto: Boolean(previewSrc), previewSrc };
  }
  return { isEssayObj: false, text: '', hasPhoto: false, previewSrc: '' };
}

function buildDurableEssayPhotoUrl(hasilId: string, soalId: string, fallbackUrl?: string): string {
  const apiBase = getApiBaseUrl();
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  if (hasilId && soalId) {
    const resolved = resolveApiUrl(`/api/public/essay-image/hasil/${encodeURIComponent(hasilId)}/${encodeURIComponent(soalId)}`);
    if (apiBase || /^https?:\/\//i.test(resolved)) return resolved;
    return `${origin}${resolved}`;
  }
  if (fallbackUrl && fallbackUrl.startsWith('/')) {
    const resolvedFallback = resolveApiUrl(fallbackUrl);
    if (apiBase || /^https?:\/\//i.test(resolvedFallback)) return resolvedFallback;
    return `${origin}${resolvedFallback}`;
  }
  return fallbackUrl || '';
}

function stripHtmlTags(raw: string): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const AdminHasilUjian: React.FC<AdminHasilUjianProps> = ({
  onShowNotification,
  userRole = 'admin'
}) => {
  const isReadOnlyGuru = userRole === 'guru';

  const [results, setResults] = useState<HasilUjian[]>([]);
  const [mapelList, setMapelList] = useState<MataPelajaran[]>([]);
  const [siswaList, setSiswaList] = useState<Siswa[]>([]);
  const [tingkatList, setTingkatList] = useState<TingkatKelas[]>(() => getCachedTingkatList());
  const [soalList, setSoalList] = useState<Soal[]>([]);
  const [loading, setLoading] = useState(false);

  // Filters
  const [filterMapel, setFilterMapel] = useState<string>('');
  const [filterTingkat, setFilterTingkat] = useState('Semua');
  const [selectedClasses, setSelectedClasses] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [displayLimit, setDisplayLimit] = useState(200);

  // Single & bulk delete states (Admin only)
  const [deleteTarget, setDeleteTarget] = useState<HasilUjian | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [detailTarget, setDetailTarget] = useState<HasilUjian | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; label: string } | null>(null);
  const [showStudents, setShowStudents] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const headerCheckboxRef = useRef<HTMLInputElement>(null);
  const showStudentsRef = useRef(false);
  const dirtyRealtimeRef = useRef(false);
  const hasFullDataRef = useRef(false);
  const loadedDetailIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    showStudentsRef.current = showStudents;
  }, [showStudents]);

  useEffect(() => {
    fetchMasterTingkat().then(setTingkatList);
    return subscribeTingkatUpdates(setTingkatList);
  }, []);

  const tingkatFilterOptions = React.useMemo(
    () =>
      buildTingkatOptions(
        tingkatList,
        [...mapelList.map((m) => m.tingkat), ...siswaList.map((s) => s.tingkat), ...results.map((r) => r.tingkatSiswa)],
        false
      ),
    [tingkatList, mapelList, siswaList, results]
  );

  const fetchResultsData = async (mode: 'summary' | 'full' = 'summary'): Promise<{
    results: HasilUjian[];
    mapels: MataPelajaran[];
    siswas: Siswa[];
    soals: Soal[];
  } | null> => {
    setLoading(true);
    try {
      const requests: Array<Promise<Response>> = [
        apiFetch(`/api/admin/results?mode=${mode}`),
        apiFetch('/api/admin/mapel'),
        apiFetch('/api/admin/siswa')
      ];
      if (mode === 'full') {
        requests.push(apiFetch('/api/admin/soal'));
      }
      const responses = await Promise.all(requests);
      const dataRes = await responses[0].json();
      const dataMapel = await responses[1].json();
      const dataSiswa = await responses[2].json();
      const dataSoal = mode === 'full' && responses[3] ? await responses[3].json() : soalList;

      const nextResults: HasilUjian[] = Array.isArray(dataRes) ? dataRes : [];
      const nextMapels: MataPelajaran[] = Array.isArray(dataMapel) ? dataMapel : [];
      const nextSiswas: Siswa[] = Array.isArray(dataSiswa) ? dataSiswa : [];
      const nextSoals: Soal[] = Array.isArray(dataSoal) ? dataSoal : [];

      setResults(nextResults);
      setMapelList(nextMapels);
      setSiswaList(nextSiswas);
      if (mode === 'full') {
        setSoalList(nextSoals);
        hasFullDataRef.current = true;
      } else {
        hasFullDataRef.current = false;
        loadedDetailIdsRef.current.clear();
      }
      dirtyRealtimeRef.current = false;

      return {
        results: nextResults,
        mapels: nextMapels,
        siswas: nextSiswas,
        soals: nextSoals
      };
    } catch {
      onShowNotification('error', 'Gagal memuat hasil ujian');
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchResultsData('summary');
    const unsub = realtimeClient.subscribeDebounced(
      (ev) => ev.type === 'db:hasil' || ev.type === 'db:mapel' || ev.type === 'db:soal',
      () => {
        if (!showStudentsRef.current) {
          dirtyRealtimeRef.current = true;
          return;
        }
        fetchResultsData('summary');
      },
      6000
    );
    return () => unsub();
  }, []);

  const handleSetShowStudents = (nextVisible: boolean) => {
    setShowStudents(nextVisible);
    if (nextVisible && dirtyRealtimeRef.current) {
      fetchResultsData('summary');
    }
  };

  const handleOpenDetail = async (item: HasilUjian) => {
    setDetailTarget(item);
    const needsDetail = !hasFullDataRef.current && !loadedDetailIdsRef.current.has(item.id);
    const needsSoal = soalList.length === 0;
    if (!needsDetail && !needsSoal) return;

    setDetailLoading(true);
    try {
      const [detailRes, soalRes] = await Promise.all([
        needsDetail ? apiFetch(`/api/admin/results/${encodeURIComponent(item.id)}/detail`) : Promise.resolve(null),
        needsSoal ? apiFetch('/api/admin/soal') : Promise.resolve(null)
      ]);

      if (soalRes && soalRes.ok) {
        const sData = await soalRes.json();
        if (Array.isArray(sData)) {
          setSoalList(sData);
        }
      }

      if (detailRes) {
        const dData = await detailRes.json().catch(() => ({}));
        if (detailRes.ok && dData?.result) {
          const fullItem: HasilUjian = dData.result;
          loadedDetailIdsRef.current.add(item.id);
          setDetailTarget((prev) => (prev && prev.id === item.id ? fullItem : prev));
          setResults((prev) => prev.map((r) => (r.id === item.id ? fullItem : r)));
        } else {
          onShowNotification('error', dData?.error || 'Gagal memuat rincian jawaban siswa.');
        }
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan saat mengambil rincian jawaban.');
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    setDisplayLimit(200);
  }, [search, filterMapel, filterTingkat, selectedClasses]);

  const getDynamicClasses = (): string[] => {
    const matchedSiswa = siswaList.filter((s) => filterTingkat === 'Semua' || s.tingkat === filterTingkat);
    return Array.from(new Set<string>(matchedSiswa.map((s) => s.kelas))).sort();
  };

  const handleClassToggle = (cls: string) => {
    setSelectedClasses((prev) => ({
      ...prev,
      [cls]: !prev[cls]
    }));
  };

  const activeClassList = getDynamicClasses();
  const checkedClasses = Object.keys(selectedClasses).filter((k) => selectedClasses[k] && activeClassList.includes(k));

  const filteredResults = results.filter((r) => {
    const matchesSearch = r.namaSiswa.toLowerCase().includes(search.toLowerCase()) || r.NIS.includes(search);
    const matchesMapel = !filterMapel || r.mapelId === filterMapel;
    const matchesTingkat = filterTingkat === 'Semua' || r.tingkatSiswa === filterTingkat;
    const matchesClass = checkedClasses.length === 0 || checkedClasses.includes(r.kelasSiswa);
    return matchesSearch && matchesMapel && matchesTingkat && matchesClass;
  });

  const visibleResults = filteredResults.slice(0, displayLimit);
  const selectedSet = new Set(selectedKeys);
  const visibleAllSelected =
    !isReadOnlyGuru && visibleResults.length > 0 && visibleResults.every((r) => selectedSet.has(getResultKey(r)));
  const visibleSomeSelected =
    !isReadOnlyGuru && visibleResults.some((r) => selectedSet.has(getResultKey(r))) && !visibleAllSelected;

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = visibleSomeSelected;
    }
  }, [visibleSomeSelected]);

  const toggleSelectOne = (key: string) => {
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const toggleSelectVisible = () => {
    const visibleKeys = visibleResults.map(getResultKey);
    if (visibleAllSelected) {
      const vSet = new Set(visibleKeys);
      setSelectedKeys((prev) => prev.filter((k) => !vSet.has(k)));
    } else {
      setSelectedKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])));
    }
  };

  const selectAllFiltered = () => {
    setSelectedKeys(Array.from(new Set([...selectedKeys, ...filteredResults.map(getResultKey)])));
  };

  const getStatusLabel = (status: string) => {
    if (status === 'selesai') return <span className="text-emerald-700 text-xs font-bold">Selesai</span>;
    if (status === 'curang') return <span className="text-red-700 text-xs font-bold uppercase">Terdeteksi Curang</span>;
    if (status === 'kehabisan_waktu') return <span className="text-amber-700 text-xs font-bold">Kehabisan Waktu</span>;
    return <span className="text-slate-600 text-xs font-semibold">{status}</span>;
  };

  const handleOpenDeleteModal = (item: HasilUjian) => {
    setDeleteTarget(item);
  };

  const handleConfirmDeleteSingle = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiFetch('/api/admin/results/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          NIS: deleteTarget.NIS,
          mapelId: deleteTarget.mapelId
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onShowNotification(
          'success',
          `Data hasil ujian ${deleteTarget.namaSiswa} (${deleteTarget.namaMapel}) berhasil dihapus.`
        );
        const removedKey = getResultKey(deleteTarget);
        setSelectedKeys((prev) => prev.filter((k) => k !== removedKey));
        setDeleteTarget(null);
        await fetchResultsData();
      } else {
        onShowNotification('error', data.error || 'Gagal menghapus data hasil ujian.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan saat menghapus data hasil ujian.');
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedKeys.length === 0) return;
    setDeleting(true);
    try {
      const items = selectedKeys
        .map((key) => {
          const idx = key.indexOf('::');
          if (idx <= 0) return null;
          return { NIS: key.slice(0, idx), mapelId: key.slice(idx + 2) };
        })
        .filter(Boolean);

      const res = await apiFetch('/api/admin/results/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onShowNotification('success', `${data.deletedCount} data hasil ujian terpilih berhasil dihapus.`);
        setSelectedKeys([]);
        setShowBulkDeleteModal(false);
        await fetchResultsData();
      } else {
        onShowNotification('error', data.error || 'Gagal menghapus hasil ujian terpilih.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan saat menghapus hasil ujian.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadExcel = async () => {
    let exportSourceResults = results;
    let exportSourceMapel = mapelList;
    let exportSourceSiswa = siswaList;
    let exportSourceSoal = soalList;

    if (!hasFullDataRef.current || dirtyRealtimeRef.current || exportSourceResults.length === 0 || exportSourceSoal.length === 0) {
      setExportingExcel(true);
      try {
        const fresh = await fetchResultsData('full');
        if (fresh) {
          exportSourceResults = fresh.results;
          exportSourceMapel = fresh.mapels;
          exportSourceSiswa = fresh.siswas;
          exportSourceSoal = fresh.soals;
        }
      } finally {
        setExportingExcel(false);
      }
    }

    const exportClassList = Array.from(
      new Set<string>(
        exportSourceSiswa
          .filter((s) => filterTingkat === 'Semua' || s.tingkat === filterTingkat)
          .map((s) => s.kelas)
      )
    ).sort();
    const exportCheckedClasses = Object.keys(selectedClasses).filter(
      (k) => selectedClasses[k] && exportClassList.includes(k)
    );

    const exportResults = exportSourceResults.filter((r) => {
      const matchesSearch = r.namaSiswa.toLowerCase().includes(search.toLowerCase()) || r.NIS.includes(search);
      const matchesMapel = !filterMapel || r.mapelId === filterMapel;
      const matchesTingkat = filterTingkat === 'Semua' || r.tingkatSiswa === filterTingkat;
      const matchesClass = exportCheckedClasses.length === 0 || exportCheckedClasses.includes(r.kelasSiswa);
      return matchesSearch && matchesMapel && matchesTingkat && matchesClass;
    });

    if (exportResults.length === 0) {
      onShowNotification('error', 'Tidak ada data hasil ujian untuk diunduh!');
      return;
    }

    const currentMapelId = filterMapel;
    const mapelQuestions = exportSourceSoal
      .filter((q) => q.mapelId === currentMapelId)
      .sort((a, b) => (a.noUrut || 0) - (b.noUrut || 0));

    const questionMeta: Array<{ id: string; label: string; isEssay?: boolean }> = mapelQuestions.map((q, idx) => ({
      id: q.id,
      label: `Soal ${q.noUrut || idx + 1}`,
      isEssay: q.tipe === 'essay'
    }));

    if (questionMeta.length === 0) {
      const ids = new Set<string>();
      exportResults.forEach((r) => {
        Object.keys(r.jawabanSiswa || {}).forEach((k) => ids.add(k));
      });
      const soalById = new Map<string, Soal>(exportSourceSoal.map((q) => [q.id, q]));
      Array.from(ids)
        .sort()
        .forEach((id, idx) => {
          const matchedSoal = soalById.get(id);
          questionMeta.push({
            id,
            label: matchedSoal?.noUrut ? `Soal ${matchedSoal.noUrut}` : `Soal ${idx + 1}`,
            isEssay: matchedSoal?.tipe === 'essay'
          });
        });
    }

    // Build dynamic columns: include dedicated "Link Foto (Soal X)" column whenever a question has uploaded photos
    const dynamicAnswerCols: Array<{
      qm: { id: string; label: string; isEssay?: boolean };
      kind: 'answer' | 'photo';
      header: string;
    }> = [];

    for (const qm of questionMeta) {
      const anyPhoto = exportResults.some((r) => extractEssayAnswer(r.jawabanSiswa?.[qm.id]).hasPhoto);
      dynamicAnswerCols.push({ qm, kind: 'answer', header: qm.label });
      if (anyPhoto) {
        dynamicAnswerCols.push({ qm, kind: 'photo', header: `Link Foto (${qm.label})` });
      }
    }

    const header = [
      'No',
      'NIS',
      'Nama Siswa',
      'Kelas',
      'Tingkat',
      'Konsentrasi Keahlian',
      'Mata Pelajaran',
      'Nilai Akhir',
      'Status Ujian',
      'Waktu Selesai',
      ...dynamicAnswerCols.map((c) => c.header)
    ];

    const pendingHyperlinks: Array<{ r: number; c: number; url: string; tooltip: string }> = [];
    const headerRowOffset = 4; // 0: title, 1: meta, 2: blank, 3: header, 4+: rows

    const rows = exportResults.map((r, rowIdx) => {
      const excelRowIdx = headerRowOffset + rowIdx;
      const baseColCount = 10;

      const answersList = dynamicAnswerCols.map((col, dynIdx) => {
        const rawAns = r.jawabanSiswa?.[col.qm.id];
        const essayInfo = extractEssayAnswer(rawAns);

        if (col.kind === 'photo') {
          if (!essayInfo.hasPhoto) return '-';
          const photoAbsUrl = buildDurableEssayPhotoUrl(r.id, col.qm.id, essayInfo.previewSrc);
          pendingHyperlinks.push({
            r: excelRowIdx,
            c: baseColCount + dynIdx,
            url: photoAbsUrl,
            tooltip: `Klik untuk membuka foto jawaban ${col.qm.label} (${r.namaSiswa})`
          });
          return photoAbsUrl;
        }

        if (rawAns === undefined || rawAns === null || rawAns === '') return '-';

        if (essayInfo.isEssayObj) {
          if (essayInfo.hasPhoto && !essayInfo.text) {
            const photoAbsUrl = buildDurableEssayPhotoUrl(r.id, col.qm.id, essayInfo.previewSrc);
            pendingHyperlinks.push({
              r: excelRowIdx,
              c: baseColCount + dynIdx,
              url: photoAbsUrl,
              tooltip: `Klik untuk membuka foto jawaban ${col.qm.label} (${r.namaSiswa})`
            });
            return photoAbsUrl;
          }
          if (essayInfo.hasPhoto && essayInfo.text) {
            const photoAbsUrl = buildDurableEssayPhotoUrl(r.id, col.qm.id, essayInfo.previewSrc);
            pendingHyperlinks.push({
              r: excelRowIdx,
              c: baseColCount + dynIdx,
              url: photoAbsUrl,
              tooltip: `Klik untuk membuka foto jawaban ${col.qm.label} (${r.namaSiswa})`
            });
            return `${essayInfo.text} [Lihat Foto di Kolom Sebelah]`;
          }
          return essayInfo.text || '-';
        }

        if (typeof rawAns === 'object') {
          if (Array.isArray(rawAns)) return rawAns.join('; ');
          return Object.entries(rawAns)
            .map(([k, v]) => `${k}:${v}`)
            .join('; ');
        }
        return String(rawAns);
      });

      return [
        rowIdx + 1,
        r.NIS,
        r.namaSiswa,
        r.kelasSiswa,
        r.tingkatSiswa,
        r.konsentrasiKeahlian,
        r.namaMapel,
        r.nilai,
        r.status,
        new Date(r.waktuSelesai).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB',
        ...answersList
      ];
    });

    const activeMapel = exportSourceMapel.find((m) => m.id === currentMapelId);
    const mapelName = activeMapel ? activeMapel.nama : 'HasilUjian';

    const aoa: any[][] = [
      [`REKAP NILAI & JAWABAN UJIAN - ${mapelName.toUpperCase()}`],
      [`Dicetak: ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB | Total Peserta: ${exportResults.length}`],
      [],
      header,
      ...rows
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(header.length - 1, 0) } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: Math.max(header.length - 1, 0) } }
    ];
    ws['!cols'] = [
      { wch: 5 },
      { wch: 14 },
      { wch: 26 },
      { wch: 14 },
      { wch: 10 },
      { wch: 24 },
      { wch: 24 },
      { wch: 11 },
      { wch: 16 },
      { wch: 22 },
      ...dynamicAnswerCols.map((c) => ({ wch: c.kind === 'photo' ? 48 : c.qm.isEssay ? 28 : 18 }))
    ];

    // Preserve NIS as string
    for (let r = headerRowOffset; r < headerRowOffset + rows.length; r++) {
      const nisRef = XLSX.utils.encode_cell({ r, c: 1 });
      if (ws[nisRef]) {
        ws[nisRef].t = 's';
        ws[nisRef].z = '@';
      }
    }

    // Attach clickable hyperlinks to Essay photo cells
    for (const link of pendingHyperlinks) {
      const cellRef = XLSX.utils.encode_cell({ r: link.r, c: link.c });
      if (ws[cellRef]) {
        ws[cellRef].l = { Target: link.url, Tooltip: link.tooltip };
      }
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap Nilai');
    XLSX.writeFile(wb, `Hasil_Ujian_${mapelName.replace(/\s+/g, '_')}.xlsx`);
    onShowNotification('success', 'File rekap hasil ujian (.xlsx) beserta link foto esai berhasil diunduh!');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 font-display">Hasil & Rekap Nilai Ujian</h2>
          <p className="text-sm text-slate-500">Lihat rekap nilai siswa, saring data kelas, dan unduh laporan Excel (.xlsx) lengkap dengan rincian jawaban per soal.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1 shadow-xs">
            <button
              id="btn-tampilkan-siswa-hasil"
              type="button"
              onClick={() => handleSetShowStudents(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                showStudents
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Tampilkan Siswa</span>
            </button>
            <button
              id="btn-sembunyikan-siswa-hasil"
              type="button"
              onClick={() => handleSetShowStudents(false)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                !showStudents
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Sembunyikan Siswa</span>
            </button>
          </div>

          <button
            id="btn-excel-download"
            type="button"
            disabled={exportingExcel}
            onClick={handleDownloadExcel}
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold px-4 py-2.5 rounded-lg shadow-md transition cursor-pointer text-sm whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{exportingExcel ? 'Menyiapkan Excel...' : 'Unduh Rekap Excel (.xlsx)'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* Left Side: Filter Panel */}
        <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-5 space-y-5">
          <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-2">
            <Filter className="w-4 h-4 text-slate-500" />
            <span>Saring Hasil</span>
          </h3>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-500 uppercase">Mata Pelajaran</label>
            <select
              id="hasil-filter-mapel"
              value={filterMapel}
              onChange={(e) => setFilterMapel(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700 focus:outline-none focus:border-blue-500 font-semibold"
            >
              <option value="">-- Semua Mata Pelajaran --</option>
              {mapelList.map((m) => (
                <option key={m.id} value={m.id}>{m.nama}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-500 uppercase">Tingkat Kelas</label>
            <select
              id="hasil-filter-tingkat"
              value={filterTingkat}
              onChange={(e) => {
                setFilterTingkat(e.target.value);
                setSelectedClasses({});
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700 focus:outline-none focus:border-blue-500 font-semibold"
            >
              <option value="Semua">Semua Tingkat</option>
              {tingkatFilterOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-500 uppercase">
              Pilih Kelas (Multi-pilih)
            </label>
            <div className="border border-slate-200 bg-slate-50 rounded-lg p-3 overflow-x-auto max-h-56 overflow-y-auto">
              {activeClassList.length === 0 ? (
                <span className="text-xs text-slate-400 italic">Tidak ada kelas terdaftar</span>
              ) : (
                <div className="space-y-1.5">
                  {activeClassList.map((cls) => (
                    <label key={cls} className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-700 font-medium hover:text-slate-900 transition">
                      <input
                        id={`hasil-chk-class-${cls}`}
                        type="checkbox"
                        checked={!!selectedClasses[cls]}
                        onChange={() => handleClassToggle(cls)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4"
                      />
                      <span>{cls}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            {checkedClasses.length > 0 && (
              <button
                id="hasil-clear-classes"
                onClick={() => setSelectedClasses({})}
                className="text-[10px] font-bold text-red-500 hover:text-red-700 underline block mt-1 cursor-pointer"
              >
                Kosongkan Pilihan Kelas
              </button>
            )}
          </div>
        </div>

        {/* Right Side: Results List */}
        <div className="lg:col-span-3 space-y-4">
          <div className="relative bg-white rounded-xl shadow-sm border border-slate-100 p-3 flex gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3.5 text-slate-400 w-4 h-4" />
              <input
                id="search-hasil-input"
                type="text"
                placeholder="Cari nilai berdasarkan nama atau NIS..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm bg-slate-50/50"
              />
            </div>

            <button
              id="hasil-btn-refresh"
              onClick={() => fetchResultsData(hasFullDataRef.current ? 'full' : 'summary')}
              className="p-3 border border-slate-200 rounded-lg hover:bg-slate-50 transition cursor-pointer"
              title="Refresh Data"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Selection Bulk Action Bar (Admin Only) */}
          {!isReadOnlyGuru && showStudents && selectedKeys.length > 0 && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-blue-900">
                <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="font-bold tabular-nums">
                  {selectedKeys.length.toLocaleString('id-ID')} hasil ujian dipilih
                </span>
                {filteredResults.some((r) => !selectedSet.has(getResultKey(r))) && (
                  <button
                    type="button"
                    onClick={selectAllFiltered}
                    className="text-blue-700 hover:text-blue-900 underline font-semibold cursor-pointer"
                  >
                    Pilih semua {filteredResults.length.toLocaleString('id-ID')} data terfilter
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedKeys([])}
                  className="px-3 py-1.5 rounded-lg border border-blue-200 bg-white hover:bg-blue-100/60 text-xs font-semibold text-slate-600 transition cursor-pointer whitespace-nowrap"
                >
                  Batalkan Pilihan
                </button>
                <button
                  id="btn-bulk-delete-hasil"
                  type="button"
                  disabled={deleting}
                  onClick={() => setShowBulkDeleteModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Terpilih ({selectedKeys.length})</span>
                </button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
            {loading && results.length === 0 ? (
              <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center gap-3">
                <RefreshCw className="w-8 h-8 animate-spin text-blue-600" />
                <p>Membaca data rekap nilai dari database...</p>
              </div>
            ) : !showStudents ? (
              <div className="p-10 text-center flex flex-col items-center justify-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
                  <Users className="w-6 h-6" />
                </div>
                <div className="space-y-1 max-w-md">
                  <p className="font-bold text-slate-700 text-sm">
                    Daftar Siswa Disembunyikan untuk Meringankan Tampilan
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Tersedia <strong className="text-slate-700 tabular-nums">{filteredResults.length.toLocaleString('id-ID')}</strong> data hasil ujian sesuai filter aktif. Seluruh data siswa tetap ikut diekspor saat Anda mengunduh Rekap Excel (.xlsx).
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleSetShowStudents(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Tampilkan Siswa ({filteredResults.length.toLocaleString('id-ID')})</span>
                  </button>
                </div>
              </div>
            ) : filteredResults.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Award className="w-12 h-12 mx-auto text-slate-200 mb-2" />
                <p className="font-semibold text-slate-500">Tidak ada rekap nilai yang ditemukan</p>
                <p className="text-xs text-slate-400 mt-1">Siswa mungkin belum menyerahkan jawaban untuk filter mata pelajaran yang dipilih.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-100">
                      {!isReadOnlyGuru && (
                        <th className="p-4 w-10 text-center">
                          <input
                            ref={headerCheckboxRef}
                            id="chk-select-all-hasil"
                            type="checkbox"
                            checked={visibleAllSelected}
                            onChange={toggleSelectVisible}
                            title="Pilih semua hasil ujian di tampilan ini"
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                          />
                        </th>
                      )}
                      <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Siswa</th>
                      <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Kelas</th>
                      <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Mata Pelajaran</th>
                      <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Nilai</th>
                      <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Status</th>
                      <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Waktu Selesai</th>
                      <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleResults.map((res) => {
                      const rowKey = getResultKey(res);
                      const isChecked = selectedSet.has(rowKey);
                      const hasEssayPhoto = Object.values(res.jawabanSiswa || {}).some(
                        (ans) => extractEssayAnswer(ans).hasPhoto
                      );

                      return (
                        <tr key={res.id} className={`hover:bg-slate-50/50 transition ${isChecked ? 'bg-blue-50/40' : ''}`}>
                          {!isReadOnlyGuru && (
                            <td className="p-4 text-center">
                              <input
                                id={`chk-hasil-${res.NIS}-${res.mapelId}`}
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleSelectOne(rowKey)}
                                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                              />
                            </td>
                          )}
                          <td className="p-4">
                            <div className="flex flex-col">
                              <span className="text-sm font-bold text-slate-800">{res.namaSiswa}</span>
                              <span className="text-xs font-mono text-slate-400 tabular-nums">NIS: {res.NIS}</span>
                            </div>
                          </td>
                          <td className="p-4 text-sm font-semibold text-slate-600">{res.kelasSiswa}</td>
                          <td className="p-4 text-sm font-semibold text-slate-700">{res.namaMapel}</td>
                          <td className="p-4 text-center tabular-nums">
                            <span
                              className={`text-base font-bold px-3 py-1 rounded-lg inline-block ${
                                res.nilai >= 75
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                                  : 'bg-red-50 text-red-600 border border-red-100'
                              }`}
                            >
                              {res.nilai}
                            </span>
                          </td>
                          <td className="p-4">{getStatusLabel(res.status)}</td>
                          <td className="p-4 text-xs font-semibold text-slate-500 tabular-nums">
                            {new Date(res.waktuSelesai).toLocaleString('id-ID', {
                              timeZone: 'Asia/Jakarta',
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </td>
                          <td className="p-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                id={`btn-detail-hasil-${res.NIS}-${res.mapelId}`}
                                type="button"
                                onClick={() => handleOpenDetail(res)}
                                className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-white hover:bg-blue-600 border border-blue-200 px-2.5 py-1.5 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
                                title="Lihat rincian jawaban & foto esai siswa"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{hasEssayPhoto ? 'Jawaban & Foto' : 'Lihat Jawaban'}</span>
                              </button>
                              {!isReadOnlyGuru && (
                                <button
                                  id={`btn-hapus-hasil-${res.NIS}-${res.mapelId}`}
                                  type="button"
                                  onClick={() => handleOpenDeleteModal(res)}
                                  className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:text-white hover:bg-red-600 border border-red-200 px-2.5 py-1.5 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
                                  title="Hapus data hasil ujian siswa ini"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Hapus</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredResults.length > displayLimit && (
                  <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="tabular-nums">
                      Menampilkan <strong className="text-slate-700">{Math.min(displayLimit, filteredResults.length).toLocaleString('id-ID')}</strong> dari{' '}
                      <strong className="text-slate-700">{filteredResults.length.toLocaleString('id-ID')}</strong> rekap nilai
                    </span>
                    <button
                      type="button"
                      onClick={() => setDisplayLimit((prev) => prev + 200)}
                      className="px-3.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Tampilkan 200 Berikutnya
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Confirm Single Delete Student Result Modal (Admin Only, without permanent Master Siswa delete checkbox) */}
      {!isReadOnlyGuru && deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-student-result-modal-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-red-600 text-white">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 id="delete-student-result-modal-title" className="font-bold text-sm font-display">
                  Konfirmasi Hapus Hasil Ujian
                </h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="p-1 rounded-lg hover:bg-red-700/80 text-white/90 hover:text-white transition cursor-pointer"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
                <div className="font-bold text-slate-800 text-sm">{deleteTarget.namaSiswa}</div>
                <div className="text-slate-500 font-mono tabular-nums">
                  NIS: {deleteTarget.NIS} · Kelas {deleteTarget.kelasSiswa}
                </div>
                <div className="text-blue-700 font-semibold pt-1">
                  Mata Pelajaran: {deleteTarget.namaMapel} (Nilai saat ini: {deleteTarget.nilai})
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Tindakan ini akan menghapus data hasil ujian, nilai, dan jawaban siswa ini pada mata pelajaran tersebut dari rekap ujian (akun siswa di Master Siswa tetap aman).
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  id="btn-confirm-hapus-hasil"
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDeleteSingle}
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
                      <span>Ya, Hapus Hasil</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Bulk Delete Results Modal (Admin Only) */}
      {!isReadOnlyGuru && showBulkDeleteModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-red-600 text-white">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="font-bold text-sm font-display">Konfirmasi Hapus Hasil Terpilih</h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setShowBulkDeleteModal(false)}
                className="p-1 rounded-lg hover:bg-red-700/80 text-white/90 hover:text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Anda akan menghapus <strong className="text-slate-900">{selectedKeys.length} data hasil ujian</strong> terpilih dari rekap ujian. Siswa yang dihapus hasilnya akan dapat mengikuti ujian kembali bila jadwal masih aktif.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setShowBulkDeleteModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  id="btn-confirm-bulk-delete-hasil"
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmBulkDelete}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deleting ? 'Menghapus...' : `Ya, Hapus ${selectedKeys.length} Data`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Detail Jawaban & Foto Essay Modal */}
      {detailTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-slate-900 text-white">
              <div>
                <h3 className="font-bold text-sm font-display">Rincian Jawaban &amp; Foto Esai Siswa</h3>
                <p className="text-[11px] text-slate-300">
                  {detailTarget.namaSiswa} (NIS: {detailTarget.NIS}) &bull; {detailTarget.kelasSiswa} &bull; {detailTarget.namaMapel}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-bold tabular-nums">
                  Nilai: {detailTarget.nilai}
                </span>
                <button
                  type="button"
                  onClick={() => setDetailTarget(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
                  aria-label="Tutup rincian jawaban"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              {detailLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500 text-xs">
                  <RefreshCw className="w-6 h-6 animate-spin text-blue-600" />
                  <span>Memuat rincian jawaban siswa dari server...</span>
                </div>
              ) : (() => {
                const relatedSoal = soalList
                  .filter((q) => q.mapelId === detailTarget.mapelId)
                  .sort((a, b) => (a.noUrut || 0) - (b.noUrut || 0));

                const items: Array<{ id: string; noLabel: string; tipe: string; promptText: string }> =
                  relatedSoal.length > 0
                    ? relatedSoal.map((q, idx) => ({
                        id: q.id,
                        noLabel: `Soal ${q.noUrut || idx + 1}`,
                        tipe: q.tipe,
                        promptText: stripHtmlTags(q.pertanyaan)
                      }))
                    : Object.keys(detailTarget.jawabanSiswa || {}).map((id, idx) => ({
                        id,
                        noLabel: `Soal ${idx + 1}`,
                        tipe: 'essay',
                        promptText: `ID Soal: ${id}`
                      }));

                if (items.length === 0) {
                  return <div className="text-center py-8 text-xs text-slate-400">Tidak ada rincian jawaban tersimpan.</div>;
                }

                return items.map((item) => {
                  const rawAns = detailTarget.jawabanSiswa?.[item.id];
                  const essayInfo = extractEssayAnswer(rawAns);
                  const photoUrl = essayInfo.hasPhoto
                    ? buildDurableEssayPhotoUrl(detailTarget.id, item.id, essayInfo.previewSrc)
                    : '';

                  return (
                    <div key={item.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-white text-[10px] font-bold">
                            {item.noLabel}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-bold uppercase">
                            {item.tipe.replace('_', ' ')}
                          </span>
                        </div>
                      </div>

                      {item.promptText && (
                        <p className="text-xs text-slate-600 line-clamp-2">{item.promptText}</p>
                      )}

                      <div className="bg-white rounded-lg border border-slate-200 p-2.5 text-xs text-slate-800">
                        {rawAns === undefined || rawAns === null || rawAns === '' ? (
                          <span className="text-slate-400 italic">Tidak dijawab</span>
                        ) : essayInfo.isEssayObj ? (
                          <div className="space-y-2.5">
                            {essayInfo.text ? (
                              <div className="whitespace-pre-wrap leading-relaxed">{essayInfo.text}</div>
                            ) : (
                              !essayInfo.hasPhoto && <span className="text-slate-400 italic">Tidak dijawab</span>
                            )}
                            {essayInfo.hasPhoto && photoUrl && (
                              <div className="pt-1 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setZoomPhoto({
                                      url: photoUrl,
                                      label: `${item.noLabel} — ${detailTarget.namaSiswa}`
                                    })
                                  }
                                  className="group relative w-28 h-20 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shrink-0 cursor-pointer"
                                  title="Klik untuk memperbesar foto jawaban"
                                >
                                  <img
                                    src={essayInfo.previewSrc.startsWith('data:') ? essayInfo.previewSrc : photoUrl}
                                    alt={`Foto jawaban ${item.noLabel}`}
                                    className="w-full h-full object-cover group-hover:scale-105 transition"
                                  />
                                </button>
                                <div className="space-y-1.5 min-w-0">
                                  <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                                    <span>Foto Jawaban Esai Terlampir</span>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setZoomPhoto({
                                          url: essayInfo.previewSrc.startsWith('data:') ? essayInfo.previewSrc : photoUrl,
                                          label: `${item.noLabel} — ${detailTarget.namaSiswa}`
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-[11px] border border-blue-200 transition cursor-pointer"
                                    >
                                      <Eye className="w-3 h-3" />
                                      <span>Perbesar Foto</span>
                                    </button>
                                    <a
                                      href={photoUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-[11px] border border-emerald-200 transition"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>Buka Link Foto</span>
                                    </a>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : typeof rawAns === 'object' ? (
                          Array.isArray(rawAns) ? (
                            <span className="font-mono font-semibold">{rawAns.join(', ')}</span>
                          ) : (
                            <span className="font-mono font-semibold">
                              {Object.entries(rawAns)
                                .map(([k, v]) => `${k}: ${v}`)
                                .join(' | ')}
                            </span>
                          )
                        ) : (
                          <span className="font-semibold">{String(rawAns)}</span>
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Zoom Photo Modal */}
      {zoomPhoto && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-slate-900 text-white">
              <span className="text-xs font-bold truncate pr-4">{zoomPhoto.label}</span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={zoomPhoto.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold transition"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Tab Baru</span>
                </a>
                <button
                  type="button"
                  onClick={() => setZoomPhoto(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Tutup foto"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-slate-100 overflow-auto flex items-center justify-center flex-1">
              <img src={zoomPhoto.url} alt={zoomPhoto.label} className="max-h-[76vh] max-w-full rounded-lg shadow-md object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
