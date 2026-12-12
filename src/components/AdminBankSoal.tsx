/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Soal, MataPelajaran, TipeSoal, OpsiPGKategoriItem, Pengaturan, TingkatKelas } from '../types';
import { apiFetch } from '../utils/api';
import { realtimeClient } from '../utils/realtime';
import { buildTingkatOptions, fetchMasterTingkat, getCachedTingkatList, subscribeTingkatUpdates } from '../utils/tingkat';
import {
  downloadTemplateSoalExcel,
  exportSoalToTemplateExcel,
  parseSoalExcelFile,
  ParsedSoalImportResult
} from '../utils/soalExcel';
import { exportSoalToWordDocx } from '../utils/soalWordExport';
import { extractImageFromClipboardEvent } from '../utils/clipboardImage';
import { toPlainReadableMath } from '../utils/mathRender';
import { MathContent } from './MathContent';
import { ActiveMathTarget, FormulaBuilderModal, MathQuickBar, insertLatexIntoTarget } from './MathEditorHelper';
import { Search, HelpCircle, Trash2, Filter, ChevronDown, ChevronUp, RefreshCw, Eye, EyeOff, Edit, X, Save, Upload, Plus, Trash, FileSpreadsheet, FileText, Download, CheckCircle, CheckSquare, AlertTriangle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface AdminBankSoalProps {
  onShowNotification: (type: 'success' | 'error' | 'info' | 'realtime', text: string) => void;
  initialFilterTingkat?: string;
}

export const AdminBankSoal: React.FC<AdminBankSoalProps> = ({ onShowNotification, initialFilterTingkat }) => {
  const [soalList, setSoalList] = useState<Soal[]>([]);
  const [mapelList, setMapelList] = useState<MataPelajaran[]>([]);
  const [tingkatList, setTingkatList] = useState<TingkatKelas[]>(() => getCachedTingkatList());
  const [branding, setBranding] = useState<Pengaturan | null>(null);
  const [loading, setLoading] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);

  // Filters
  const [filterMapel, setFilterMapel] = useState('Semua');
  const [filterTingkat, setFilterTingkat] = useState(initialFilterTingkat || 'Semua');
  const [search, setSearch] = useState('');

  // Expandable row state
  const [expandedSoalId, setExpandedSoalId] = useState<string | null>(null);

  // Edit Question modal states
  const [editingSoal, setEditingSoal] = useState<Soal | null>(null);
  const [editNoUrut, setEditNoUrut] = useState<number>(1);
  const [editPertanyaan, setEditPertanyaan] = useState('');
  const [editMapelId, setEditMapelId] = useState('');
  const [editTingkat, setEditTingkat] = useState('');
  const [editTipe, setEditTipe] = useState<TipeSoal>('pg');
  const [editBobot, setEditBobot] = useState<number>(2);
  const [editImage, setEditImage] = useState<string>('');

  // Option states for editing
  const [editOpsiPG, setEditOpsiPG] = useState<string[]>(['', '', '', '', '']);
  const [editKunciPG, setEditKunciPG] = useState<string>('');
  const [editKunciEssay, setEditKunciEssay] = useState('');
  const [editOpsiPGKompleks, setEditOpsiPGKompleks] = useState<string[]>(['', '', '', '']);
  const [editKunciKompleks, setEditKunciKompleks] = useState<string[]>([]);
  const [editOpsiPGKategori, setEditOpsiPGKategori] = useState<OpsiPGKategoriItem[]>([
    { id: 'S1', pernyataan: '' },
    { id: 'S2', pernyataan: '' }
  ]);
  const [editKunciPGKategori, setEditKunciPGKategori] = useState<Record<string, 'Benar' | 'Salah'>>({
    S1: 'Benar',
    S2: 'Salah'
  });
  const [editMatchKiri, setEditMatchKiri] = useState<string[]>(['', '']);
  const [editMatchKanan, setEditMatchKanan] = useState<string[]>(['', '']);
  const [editMatchKunci, setEditMatchKunci] = useState<Record<number, number>>({});
  const [editActiveField, setEditActiveField] = useState<{
    kind: 'pertanyaan' | 'pg' | 'pg_kompleks' | 'pg_kategori' | 'match_kiri' | 'match_kanan' | 'essay';
    idx?: number;
    elId: string;
    label: string;
  }>({
    kind: 'pertanyaan',
    elId: 'edit-pertanyaan-textarea',
    label: 'Pertanyaan'
  });
  const [editFormulaModalOpen, setEditFormulaModalOpen] = useState(false);
  const [showEditPreview, setShowEditPreview] = useState(true);

  // Bulk Excel Import states
  const excelImportRef = useRef<HTMLInputElement>(null);
  const [importPreview, setImportPreview] = useState<ParsedSoalImportResult | null>(null);
  const [importTargetMapelId, setImportTargetMapelId] = useState<string>('');
  const [importingBulk, setImportingBulk] = useState(false);

  // Bulk selection & delete states
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [showSoal, setShowSoal] = useState(false);
  const headerCheckboxRef = useRef<HTMLInputElement>(null);
  const showSoalRef = useRef(false);
  const dirtyRealtimeRef = useRef(false);

  useEffect(() => {
    showSoalRef.current = showSoal;
  }, [showSoal]);

  const fetchSoalAndMapel = async (): Promise<{
    soals: Soal[];
    mapels: MataPelajaran[];
    settings: Pengaturan | null;
  } | null> => {
    setLoading(true);
    try {
      const [resSoal, resMapel, resSettings] = await Promise.all([
        apiFetch('/api/admin/soal'),
        apiFetch('/api/admin/mapel'),
        apiFetch('/api/admin/settings')
      ]);
      const dataSoal = await resSoal.json();
      const dataMapel = await resMapel.json();
      const dataSettings = resSettings.ok ? await resSettings.json().catch(() => null) : null;
      const nextSoals: Soal[] = Array.isArray(dataSoal) ? dataSoal : [];
      const nextMapels: MataPelajaran[] = Array.isArray(dataMapel) ? dataMapel : [];
      setSoalList(nextSoals);
      setMapelList(nextMapels);
      if (dataSettings && typeof dataSettings === 'object') {
        setBranding(dataSettings);
      }
      dirtyRealtimeRef.current = false;
      return {
        soals: nextSoals,
        mapels: nextMapels,
        settings: dataSettings && typeof dataSettings === 'object' ? dataSettings : branding
      };
    } catch {
      onShowNotification('error', 'Gagal memuat bank soal');
      return null;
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
    fetchSoalAndMapel();
    fetchMasterTingkat().then(setTingkatList);
    const unsubTingkat = subscribeTingkatUpdates(setTingkatList);
    const unsub = realtimeClient.subscribeDebounced(
      (ev) => ev.type === 'db:soal' || ev.type === 'db:mapel',
      () => {
        if (!showSoalRef.current) {
          dirtyRealtimeRef.current = true;
          return;
        }
        fetchSoalAndMapel();
      },
      1200
    );
    return () => {
      unsub();
      unsubTingkat();
    };
  }, []);

  const tingkatFilterOptions = React.useMemo(
    () =>
      buildTingkatOptions(
        tingkatList,
        [...mapelList.map((m) => m.tingkat), ...soalList.map((s) => s.tingkat)],
        false
      ),
    [tingkatList, mapelList, soalList]
  );

  const tingkatEditOptions = React.useMemo(
    () => buildTingkatOptions(tingkatList, editTingkat ? [editTingkat] : [], false),
    [tingkatList, editTingkat]
  );

  const handleSetShowSoal = (nextVisible: boolean) => {
    setShowSoal(nextVisible);
    if (nextVisible && dirtyRealtimeRef.current) {
      fetchSoalAndMapel();
    }
  };

  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const fallbackMapel = filterMapel !== 'Semua' ? filterMapel : mapelList[0]?.id || '';
      setImportTargetMapelId(fallbackMapel);
      const parsed = await parseSoalExcelFile(file, mapelList, fallbackMapel);
      setImportPreview(parsed);
      if (parsed.items.length === 0) {
        onShowNotification(
          'error',
          parsed.issues[0]
            ? `Impor gagal (${parsed.issues[0].sheet} baris ${parsed.issues[0].row}): ${parsed.issues[0].reason}`
            : 'Tidak ada baris soal valid ditemukan di file Excel.'
        );
      } else if (parsed.issues.length > 0) {
        onShowNotification(
          'info',
          `${parsed.items.length} soal valid siap diimpor, ${parsed.issues.length} baris bermasalah dilewati. Periksa rincian solusi di jendela pratinjau.`
        );
      }
    } catch {
      onShowNotification('error', 'Gagal membaca file Excel (.xlsx). Pastikan format file valid dan tidak terproteksi password.');
    } finally {
      if (excelImportRef.current) excelImportRef.current.value = '';
    }
  };

  const handleConfirmBulkImport = async () => {
    if (!importPreview || importPreview.items.length === 0) return;
    const chosenMapel = mapelList.find((m) => m.id === importTargetMapelId);
    if (importPreview.usedFallbackMapel && !chosenMapel) {
      onShowNotification('error', 'Pilih Mata Pelajaran tujuan terlebih dahulu!');
      return;
    }

    const payloadItems = importPreview.items.map((item) => {
      if (importPreview.usedFallbackMapel && chosenMapel) {
        return {
          ...item,
          mapelId: chosenMapel.id,
          tingkat: chosenMapel.tingkat
        };
      }
      return item;
    });

    setImportingBulk(true);
    try {
      const res = await apiFetch('/api/admin/soal/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: payloadItems })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        onShowNotification('success', `${data.insertedCount} butir soal berhasil diimpor ke bank soal!`);
        setImportPreview(null);
        fetchSoalAndMapel();
      } else {
        onShowNotification('error', data.error || 'Gagal mengimpor soal.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan saat mengimpor soal.');
    } finally {
      setImportingBulk(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus butir soal ini dari Bank Soal?')) return;
    try {
      const res = await apiFetch(`/api/admin/soal/${id}`, { method: 'DELETE' });
      if (res.ok) {
        onShowNotification('success', 'Butir soal berhasil dihapus dari Bank Soal.');
        setSoalList((prev) => prev.filter((q) => q.id !== id));
      } else {
        onShowNotification('error', 'Gagal menghapus soal.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan.');
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedSoalId((prev) => (prev === id ? null : id));
  };

  const getMapelName = (mapelId: string) => {
    const mapel = mapelList.find((m) => m.id === mapelId);
    return mapel ? mapel.nama : mapelId || 'Mata Pelajaran';
  };

  const getTipeLabel = (tipe: TipeSoal | string) => {
    if (tipe === 'pg') return 'Pilihan Ganda';
    if (tipe === 'essay') return 'Uraian / Esai';
    if (tipe === 'menjodohkan') return 'Menjodohkan';
    if (tipe === 'pg_kompleks') return 'PG Kompleks';
    if (tipe === 'pg_kategori') return 'PG Kategori (B/S)';
    return tipe;
  };

  const filteredSoal = soalList
    .filter((q) => {
      const matchesSearch =
        q.pertanyaan.toLowerCase().includes(search.toLowerCase()) ||
        String(q.noUrut || '').includes(search.trim());
      const matchesMapel = filterMapel === 'Semua' || q.mapelId === filterMapel;
      const matchesTingkat = filterTingkat === 'Semua' || q.tingkat === filterTingkat;
      return matchesSearch && matchesMapel && matchesTingkat;
    })
    .sort((a, b) => a.mapelId.localeCompare(b.mapelId) || (a.noUrut || 0) - (b.noUrut || 0));

  const selectedSet = new Set(selectedIds);
  const allFilteredSelected = filteredSoal.length > 0 && filteredSoal.every((q) => selectedSet.has(q.id));
  const someFilteredSelected = filteredSoal.some((q) => selectedSet.has(q.id)) && !allFilteredSelected;

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const getFilteredExportSource = async () => {
    let sourceSoal = soalList;
    let sourceMapel = mapelList;
    let sourceBranding = branding;
    if (dirtyRealtimeRef.current) {
      const fresh = await fetchSoalAndMapel();
      if (fresh) {
        sourceSoal = fresh.soals;
        sourceMapel = fresh.mapels;
        sourceBranding = fresh.settings;
      }
    }
    const items = sourceSoal
      .filter((q) => {
        const matchesSearch =
          q.pertanyaan.toLowerCase().includes(search.toLowerCase()) ||
          String(q.noUrut || '').includes(search.trim());
        const matchesMapel = filterMapel === 'Semua' || q.mapelId === filterMapel;
        const matchesTingkat = filterTingkat === 'Semua' || q.tingkat === filterTingkat;
        return matchesSearch && matchesMapel && matchesTingkat;
      })
      .sort((a, b) => a.mapelId.localeCompare(b.mapelId) || (a.noUrut || 0) - (b.noUrut || 0));

    const filterMapelLabel =
      filterMapel === 'Semua'
        ? 'Semua Mata Pelajaran'
        : sourceMapel.find((m) => m.id === filterMapel)?.nama || filterMapel;
    const filterTingkatLabel =
      filterTingkat === 'Semua' ? 'Semua Tingkat' : `Kelas ${filterTingkat}`;
    return { items, sourceMapel, sourceBranding, filterMapelLabel, filterTingkatLabel };
  };

  const handleExportWord = async () => {
    setExportingWord(true);
    try {
      const { items, sourceMapel, sourceBranding, filterMapelLabel, filterTingkatLabel } =
        await getFilteredExportSource();
      if (items.length === 0) {
        onShowNotification('error', 'Tidak ada soal yang sesuai filter untuk diekspor ke Word.');
        return;
      }
      await exportSoalToWordDocx(items, {
        mapelList: sourceMapel,
        branding: sourceBranding,
        filterMapelLabel,
        filterTingkatLabel,
        includeAnswerKey: true
      });
      onShowNotification('success', `Naskah Word resmi (${items.length} soal) berhasil diunduh!`);
    } catch {
      onShowNotification('error', 'Gagal membuat file Word (.docx). Coba ulangi beberapa saat lagi.');
    } finally {
      setExportingWord(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      const { items, filterMapelLabel, filterTingkatLabel } = await getFilteredExportSource();
      if (items.length === 0) {
        onShowNotification('error', 'Tidak ada soal yang sesuai filter untuk diekspor ke Excel.');
        return;
      }
      exportSoalToTemplateExcel(items, { filterMapelLabel, filterTingkatLabel });
      onShowNotification('success', `File Excel sesuai templat (${items.length} soal) berhasil diunduh!`);
    } catch {
      onShowNotification('error', 'Gagal mengekspor soal ke Excel (.xlsx).');
    }
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredSoal.map((q) => q.id);
    if (allFilteredSelected) {
      const fSet = new Set(filteredIds);
      setSelectedIds((prev) => prev.filter((id) => !fSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setBulkDeleting(true);
    try {
      const res = await apiFetch('/api/admin/soal/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onShowNotification('success', `${data.deletedCount} butir soal terpilih berhasil dihapus.`);
        const deletedSet = new Set(selectedIds);
        setSoalList((prev) => prev.filter((q) => !deletedSet.has(q.id)));
        setSelectedIds([]);
        setShowBulkDeleteModal(false);
      } else {
        onShowNotification('error', data.error || 'Gagal menghapus soal terpilih.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan saat menghapus soal.');
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleEditClick = (soal: Soal) => {
    setEditingSoal(soal);
    setEditNoUrut(soal.noUrut || 1);
    setEditPertanyaan(soal.pertanyaan);
    setEditMapelId(soal.mapelId);
    setEditTingkat(soal.tingkat);
    setEditTipe(soal.tipe);
    setEditBobot(soal.bobot);
    setEditImage(soal.image || '');

    if (soal.tipe === 'pg') {
      const padded = [...(soal.opsiPG || [])];
      while (padded.length < 5) padded.push('');
      setEditOpsiPG(padded.slice(0, 5));
      setEditKunciPG(soal.kunciJawaban || '');
    } else if (soal.tipe === 'essay') {
      setEditKunciEssay(String(soal.kunciJawaban || ''));
    } else if (soal.tipe === 'pg_kompleks') {
      setEditOpsiPGKompleks(soal.opsiPGKompleks && soal.opsiPGKompleks.length > 0 ? soal.opsiPGKompleks : ['', '', '', '']);
      setEditKunciKompleks(Array.isArray(soal.kunciJawaban) ? soal.kunciJawaban : []);
    } else if (soal.tipe === 'pg_kategori') {
      const items = soal.opsiPGKategori && soal.opsiPGKategori.length > 0
        ? soal.opsiPGKategori
        : [
            { id: 'S1', pernyataan: '' },
            { id: 'S2', pernyataan: '' }
          ];
      setEditOpsiPGKategori(items);
      const rawKey = (soal.kunciJawaban && typeof soal.kunciJawaban === 'object') ? soal.kunciJawaban : {};
      const keyMap: Record<string, 'Benar' | 'Salah'> = {};
      items.forEach((it) => {
        keyMap[it.id] = rawKey[it.id] === 'Salah' ? 'Salah' : 'Benar';
      });
      setEditKunciPGKategori(keyMap);
    } else if (soal.tipe === 'menjodohkan') {
      const keyObj = soal.kunciJawaban && typeof soal.kunciJawaban === 'object' ? soal.kunciJawaban : {};
      const kiriArr =
        soal.opsiMenjodohkan?.kiri && soal.opsiMenjodohkan.kiri.length > 0
          ? [...soal.opsiMenjodohkan.kiri]
          : Object.keys(keyObj);
      const kananArr =
        soal.opsiMenjodohkan?.kanan && soal.opsiMenjodohkan.kanan.length > 0
          ? [...soal.opsiMenjodohkan.kanan]
          : Array.from(new Set(Object.values(keyObj).map(String)));

      const nextKiri = kiriArr.length >= 2 ? kiriArr : [...kiriArr, ...(kiriArr.length === 0 ? ['', ''] : [''])];
      const nextKanan = kananArr.length >= 2 ? kananArr : [...kananArr, ...(kananArr.length === 0 ? ['', ''] : [''])];
      const keyIdxMap: Record<number, number> = {};
      nextKiri.forEach((kText, idx) => {
        const expectedRight = keyObj[kText];
        if (expectedRight !== undefined) {
          const rIdx = nextKanan.findIndex((r) => r === expectedRight || r.trim() === String(expectedRight).trim());
          keyIdxMap[idx] = rIdx;
        } else {
          keyIdxMap[idx] = -1;
        }
      });
      setEditMatchKiri(nextKiri);
      setEditMatchKanan(nextKanan);
      setEditMatchKunci(keyIdxMap);
    }
  };

  const handleEditImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      onShowNotification('error', 'Berkas gambar terlalu besar! Maksimal 2 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setEditImage(reader.result);
        onShowNotification('success', 'Gambar ilustrasi soal berhasil diunggah.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleEditClipboardPaste = async (e: React.ClipboardEvent) => {
    const res = await extractImageFromClipboardEvent(e);
    if (!res.handled) return;
    if (res.dataUrl) {
      setEditImage(res.dataUrl);
      onShowNotification('success', 'Gambar berhasil ditempel dari clipboard!');
    } else if (res.error) {
      onShowNotification('error', res.error);
    }
  };

  const resolveEditMathTarget = (): ActiveMathTarget => {
    const idx = editActiveField.idx ?? 0;
    const getElement = () =>
      document.getElementById(editActiveField.elId) as HTMLInputElement | HTMLTextAreaElement | null;

    if (editActiveField.kind === 'pg') {
      return {
        id: editActiveField.elId,
        label: editActiveField.label,
        getValue: () => editOpsiPG[idx] || '',
        setValue: (newVal) => {
          const oldVal = editOpsiPG[idx];
          setEditOpsiPG((prev) => {
            const updated = [...prev];
            updated[idx] = newVal;
            return updated;
          });
          if (oldVal !== '' && editKunciPG === oldVal) {
            setEditKunciPG(newVal);
          }
        },
        getElement
      };
    }
    if (editActiveField.kind === 'pg_kompleks') {
      return {
        id: editActiveField.elId,
        label: editActiveField.label,
        getValue: () => editOpsiPGKompleks[idx] || '',
        setValue: (newVal) => {
          const oldVal = editOpsiPGKompleks[idx];
          setEditOpsiPGKompleks((prev) => {
            const updated = [...prev];
            updated[idx] = newVal;
            return updated;
          });
          if (oldVal !== '' && editKunciKompleks.includes(oldVal)) {
            setEditKunciKompleks((prev) => prev.map((o) => (o === oldVal ? newVal : o)));
          }
        },
        getElement
      };
    }
    if (editActiveField.kind === 'pg_kategori') {
      return {
        id: editActiveField.elId,
        label: editActiveField.label,
        getValue: () => editOpsiPGKategori[idx]?.pernyataan || '',
        setValue: (val) =>
          setEditOpsiPGKategori((prev) => prev.map((p, i) => (i === idx ? { ...p, pernyataan: val } : p))),
        getElement
      };
    }
    if (editActiveField.kind === 'match_kiri') {
      return {
        id: editActiveField.elId,
        label: editActiveField.label,
        getValue: () => editMatchKiri[idx] || '',
        setValue: (val) =>
          setEditMatchKiri((prev) => prev.map((it, i) => (i === idx ? val : it))),
        getElement
      };
    }
    if (editActiveField.kind === 'match_kanan') {
      return {
        id: editActiveField.elId,
        label: editActiveField.label,
        getValue: () => editMatchKanan[idx] || '',
        setValue: (val) =>
          setEditMatchKanan((prev) => prev.map((it, i) => (i === idx ? val : it))),
        getElement
      };
    }
    if (editActiveField.kind === 'essay') {
      return {
        id: editActiveField.elId,
        label: editActiveField.label,
        getValue: () => editKunciEssay,
        setValue: (val) => setEditKunciEssay(val),
        getElement
      };
    }
    return {
      id: 'edit-pertanyaan-textarea',
      label: 'Pertanyaan',
      getValue: () => editPertanyaan,
      setValue: (val) => setEditPertanyaan(val),
      getElement: () => document.getElementById('edit-pertanyaan-textarea') as HTMLTextAreaElement | null
    };
  };

  const currentEditMathTarget = resolveEditMathTarget();

  const toggleEditComplexKey = (optionText: string) => {
    setEditKunciKompleks((prev) =>
      prev.includes(optionText) ? prev.filter((o) => o !== optionText) : [...prev, optionText]
    );
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSoal) return;

    if (!editPertanyaan.trim()) {
      onShowNotification('error', 'Teks pertanyaan wajib diisi!');
      return;
    }

    let finalKunciJawaban: any = '';
    let finalOpsiPG: string[] | undefined = undefined;
    let finalOpsiPGKompleks: string[] | undefined = undefined;
    let finalOpsiPGKategori: OpsiPGKategoriItem[] | undefined = undefined;
    let finalOpsiMenjodohkan: any = undefined;

    if (editTipe === 'pg') {
      if (editOpsiPG.some((o) => !o.trim())) {
        onShowNotification('error', 'Semua 5 opsi Pilihan Ganda wajib diisi!');
        return;
      }
      if (!editKunciPG) {
        onShowNotification('error', 'Pilih salah satu opsi sebagai kunci jawaban!');
        return;
      }
      finalOpsiPG = editOpsiPG.map((o) => o.trim());
      finalKunciJawaban = editKunciPG;
    } else if (editTipe === 'essay') {
      if (!editKunciEssay.trim()) {
        onShowNotification('error', 'Isi kriteria penilaian esai!');
        return;
      }
      finalKunciJawaban = editKunciEssay.trim();
    } else if (editTipe === 'pg_kompleks') {
      if (editOpsiPGKompleks.some((o) => !o.trim())) {
        onShowNotification('error', 'Semua opsi PG Kompleks wajib diisi!');
        return;
      }
      if (editKunciKompleks.length === 0) {
        onShowNotification('error', 'Pilih minimal satu opsi benar untuk PG Kompleks!');
        return;
      }
      finalOpsiPGKompleks = editOpsiPGKompleks.map((o) => o.trim());
      finalKunciJawaban = editKunciKompleks;
    } else if (editTipe === 'pg_kategori') {
      if (editOpsiPGKategori.some((item) => !item.pernyataan.trim())) {
        onShowNotification('error', 'Semua pernyataan pada PG Kategori wajib diisi!');
        return;
      }
      finalOpsiPGKategori = editOpsiPGKategori.map((item, idx) => ({
        id: item.id || `S${idx + 1}`,
        pernyataan: item.pernyataan.trim()
      }));
      const keyObj: Record<string, 'Benar' | 'Salah'> = {};
      finalOpsiPGKategori.forEach((item) => {
        keyObj[item.id] = editKunciPGKategori[item.id] === 'Salah' ? 'Salah' : 'Benar';
      });
      finalKunciJawaban = keyObj;
    } else if (editTipe === 'menjodohkan') {
      const cleanKiri = editMatchKiri.map((k) => k.trim());
      const cleanKanan = editMatchKanan.map((r) => r.trim());
      if (cleanKiri.length < 2 || cleanKiri.some((k) => !k)) {
        onShowNotification('error', 'Harap isi minimal 2 pernyataan kiri menjodohkan!');
        return;
      }
      if (cleanKanan.length < 2 || cleanKanan.some((r) => !r)) {
        onShowNotification('error', 'Harap isi semua pilihan jawaban kanan menjodohkan (minimal 2)!');
        return;
      }
      const pairMap: Record<string, string> = {};
      for (let i = 0; i < cleanKiri.length; i++) {
        const rIdx = editMatchKunci[i];
        if (rIdx === undefined || rIdx < 0 || !cleanKanan[rIdx]) {
          onShowNotification('error', `Harap pilih Kunci Pasangan untuk Pernyataan Kiri ${i + 1}!`);
          return;
        }
        pairMap[cleanKiri[i]] = cleanKanan[rIdx];
      }
      finalOpsiMenjodohkan = {
        kiri: cleanKiri,
        kanan: cleanKanan
      };
      finalKunciJawaban = pairMap;
    }

    const payload: Partial<Soal> = {
      noUrut: Number(editNoUrut) > 0 ? Number(editNoUrut) : 1,
      pertanyaan: editPertanyaan,
      mapelId: editMapelId,
      tingkat: editTingkat,
      tipe: editTipe,
      bobot: Number(editBobot) || 1,
      image: editImage || undefined,
      opsiPG: finalOpsiPG,
      opsiPGKompleks: finalOpsiPGKompleks,
      opsiPGKategori: finalOpsiPGKategori,
      opsiMenjodohkan: finalOpsiMenjodohkan,
      kunciJawaban: finalKunciJawaban
    };

    try {
      const res = await apiFetch(`/api/admin/soal/${editingSoal.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        onShowNotification('success', 'Soal berhasil diperbarui!');
        setSoalList((prev) => prev.map((q) => (q.id === editingSoal.id ? (data.data || ({ ...q, ...payload } as Soal)) : q)));
        setEditingSoal(null);
      } else {
        onShowNotification('error', data.error || 'Gagal memperbarui soal.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 font-display">Bank Soal Ujian</h2>
          <p className="text-sm text-slate-500">Lihat, impor via templat Excel per tipe soal, urutkan nomor, dan kelola seluruh butir soal di database.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1 shadow-xs">
            <button
              id="btn-tampilkan-soal-bank"
              type="button"
              onClick={() => handleSetShowSoal(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                showSoal
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Tampilkan Soal</span>
            </button>
            <button
              id="btn-sembunyikan-soal-bank"
              type="button"
              onClick={() => handleSetShowSoal(false)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                !showSoal
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Sembunyikan Soal</span>
            </button>
          </div>
          <button
            id="btn-export-word-soal"
            type="button"
            disabled={exportingWord}
            onClick={handleExportWord}
            title="Ekspor soal yang sedang tampil sebagai Naskah Ujian Resmi (.docx)"
            className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold px-3.5 py-2 rounded-lg text-xs shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileText className={`w-4 h-4 ${exportingWord ? 'animate-pulse' : ''}`} />
            <span>{exportingWord ? 'Menyusun Word...' : 'Ekspor Word (.docx)'}</span>
          </button>

          <button
            id="btn-export-excel-soal"
            type="button"
            onClick={handleExportExcel}
            title="Ekspor soal yang sedang tampil sesuai format Templat Excel 6 Sheet (.xlsx)"
            className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-3.5 py-2 rounded-lg text-xs shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Ekspor Excel (.xlsx)</span>
          </button>

          <button
            id="btn-download-template-soal"
            type="button"
            onClick={() => {
              downloadTemplateSoalExcel(mapelList);
              onShowNotification('success', 'Templat Excel Soal (6 Sheet + 5 Contoh Matematika) berhasil diunduh!');
            }}
            className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold px-3.5 py-2 rounded-lg text-xs border border-slate-200 shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-emerald-600" />
            <span>Unduh Templat Excel (.xlsx)</span>
          </button>

          <button
            id="btn-import-excel-soal"
            type="button"
            onClick={() => excelImportRef.current?.click()}
            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3.5 py-2 rounded-lg text-xs shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Impor Soal Excel</span>
          </button>
          <input
            ref={excelImportRef}
            id="input-excel-soal-file"
            type="file"
            accept=".xlsx,.xls"
            onChange={handleExcelFileSelected}
            className="hidden"
          />

          <button
            id="btn-refresh-bank"
            onClick={fetchSoalAndMapel}
            className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium px-3.5 py-2 rounded-lg text-xs border border-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {/* Filter and Search */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-100 flex flex-col md:flex-row gap-4 items-center">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-3 top-3.5 text-slate-400 w-4 h-4" />
          <input
            id="search-bank-input"
            type="text"
            placeholder="Cari berdasarkan nomor soal atau teks pertanyaan..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
          />
        </div>

        <div className="flex flex-wrap gap-3 w-full md:w-auto shrink-0">
          <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
            <Filter className="w-4 h-4 text-slate-400" />
            <select
              id="filter-bank-mapel"
              value={filterMapel}
              onChange={(e) => setFilterMapel(e.target.value)}
              className="bg-transparent focus:outline-none text-xs text-slate-600 font-medium cursor-pointer"
            >
              <option value="Semua">Mapel: Semua</option>
              {mapelList.map((m) => (
                <option key={m.id} value={m.id}>{m.nama}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
            <Filter className="w-4 h-4 text-slate-400" />
            <select
              id="filter-bank-tingkat"
              value={filterTingkat}
              onChange={(e) => setFilterTingkat(e.target.value)}
              className="bg-transparent focus:outline-none text-xs text-slate-600 font-medium cursor-pointer"
            >
              <option value="Semua">Tingkat: Semua</option>
              {tingkatFilterOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Selection Bulk Action Bar */}
      {showSoal && selectedIds.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-blue-900">
            <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
            <span className="font-bold tabular-nums">
              {selectedIds.length.toLocaleString('id-ID')} soal dipilih
            </span>
            {!allFilteredSelected && filteredSoal.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                className="text-blue-700 hover:text-blue-900 underline font-semibold cursor-pointer"
              >
                Pilih semua {filteredSoal.length.toLocaleString('id-ID')} soal terfilter
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-3 py-1.5 rounded-lg border border-blue-200 bg-white hover:bg-blue-100/60 text-xs font-semibold text-slate-600 transition cursor-pointer whitespace-nowrap"
            >
              Batalkan Pilihan
            </button>
            <button
              id="btn-bulk-delete-soal"
              type="button"
              disabled={bulkDeleting}
              onClick={() => setShowBulkDeleteModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Terpilih ({selectedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Questions List Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
        {loading && soalList.length === 0 ? (
          <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center gap-3">
            <RefreshCw className="w-8 h-8 animate-spin text-blue-600" />
            <p>Memuat bank soal dari database...</p>
          </div>
        ) : !showSoal ? (
          <div className="p-10 text-center flex flex-col items-center justify-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
              <EyeOff className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-md">
              <p className="font-bold text-slate-700 text-sm">
                Daftar Soal Disembunyikan untuk Meringankan Tampilan
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Tersedia <strong className="text-slate-700 tabular-nums">{filteredSoal.length.toLocaleString('id-ID')}</strong> butir soal sesuai filter aktif. Tombol Ekspor Word, Ekspor Excel, dan Impor Soal tetap berfungsi penuh.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSetShowSoal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Tampilkan Soal ({filteredSoal.length.toLocaleString('id-ID')})</span>
            </button>
          </div>
        ) : filteredSoal.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <HelpCircle className="w-12 h-12 mx-auto text-slate-300 mb-2" />
            <p className="font-medium text-slate-500">Tidak ada butir soal yang ditemukan</p>
            <p className="text-xs text-slate-400 mt-1">Coba gunakan saringan lain atau tambahkan soal baru di menu Input Soal Baru.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="p-4 w-10 text-center">
                    <input
                      ref={headerCheckboxRef}
                      id="chk-select-all-soal"
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      title="Pilih semua soal"
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                    />
                  </th>
                  <th className="p-4 w-10"></th>
                  <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center w-16">No.</th>
                  <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Mata Pelajaran</th>
                  <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Tingkat</th>
                  <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Jenis Soal</th>
                  <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider">Pertanyaan</th>
                  <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider text-center">Bobot</th>
                  <th className="p-4 text-xs font-semibold uppercase text-slate-500 tracking-wider text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSoal.map((soal) => {
                  const isExpanded = expandedSoalId === soal.id;
                  const cleanTextPreview = toPlainReadableMath(soal.pertanyaan);
                  const isChecked = selectedSet.has(soal.id);

                  return (
                    <React.Fragment key={soal.id}>
                      <tr
                        className={`hover:bg-slate-50/60 transition cursor-pointer ${isChecked ? 'bg-blue-50/40' : ''}`}
                        onClick={() => toggleExpand(soal.id)}
                      >
                        <td className="p-4 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            id={`chk-soal-${soal.id}`}
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectOne(soal.id)}
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer accent-blue-600"
                          />
                        </td>
                        <td className="p-4">
                          {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                        </td>
                        <td className="p-4 text-sm font-mono font-bold text-blue-700 text-center tabular-nums">
                          {soal.noUrut || '-'}
                        </td>
                        <td className="p-4 text-sm font-semibold text-slate-700">
                          {getMapelName(soal.mapelId)}
                        </td>
                        <td className="p-4 text-xs font-semibold text-slate-600 tabular-nums">
                          Kelas {soal.tingkat}
                        </td>
                        <td className="p-4 text-xs font-semibold text-slate-600">
                          {getTipeLabel(soal.tipe)}
                        </td>
                        <td className="p-4 text-sm text-slate-600 max-w-xs truncate">
                          {cleanTextPreview}
                        </td>
                        <td className="p-4 text-sm text-center font-bold text-slate-800 tabular-nums">
                          {soal.bobot}
                        </td>
                        <td className="p-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-2">
                            <button
                              id={`btn-view-soal-${soal.id}`}
                              onClick={() => toggleExpand(soal.id)}
                              className="p-1.5 rounded hover:bg-slate-100 text-slate-500 cursor-pointer"
                              title="Tinjau Detail"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              id={`btn-edit-soal-${soal.id}`}
                              onClick={() => handleEditClick(soal)}
                              className="p-1.5 rounded hover:bg-blue-50 text-blue-500 hover:text-blue-600 cursor-pointer"
                              title="Ubah Soal"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              id={`btn-delete-soal-${soal.id}`}
                              onClick={() => handleDelete(soal.id)}
                              className="p-1.5 rounded hover:bg-red-50 text-red-500 hover:text-red-600 cursor-pointer"
                              title="Hapus Soal"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Question Card Drawer */}
                      {isExpanded && (
                        <tr className="bg-slate-50/50">
                          <td colSpan={9} className="p-6">
                            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4 max-w-4xl">
                              <div className="flex flex-col sm:flex-row justify-between pb-3 border-b border-slate-100 gap-2">
                                <span className="text-xs font-bold text-blue-600 uppercase tracking-wide">
                                  Detail Struktur Soal No. {soal.noUrut} ({getTipeLabel(soal.tipe)})
                                </span>
                                <span className="text-xs font-mono text-slate-400">ID: {soal.id}</span>
                              </div>

                              {soal.image && (
                                <div className="p-3 bg-slate-50 border border-slate-100 rounded inline-block max-h-48 overflow-hidden">
                                  <img src={soal.image} alt="Pertanyaan" className="max-h-40 object-contain" />
                                </div>
                              )}

                              <div className="space-y-1">
                                <h5 className="text-xs font-bold text-slate-400 uppercase">Teks Pertanyaan</h5>
                                <MathContent
                                  text={soal.pertanyaan}
                                  allowHtml={true}
                                  preserveNewlines={true}
                                  className="text-sm text-slate-800 font-medium"
                                />
                              </div>

                              {soal.tipe === 'pg' && soal.opsiPG && (
                                <div className="space-y-1.5">
                                  <h5 className="text-xs font-bold text-slate-400 uppercase">Opsi Jawaban (Pilihan Ganda)</h5>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {soal.opsiPG.map((o, idx) => (
                                      <div
                                        key={idx}
                                        className={`p-2.5 rounded-lg border text-xs font-medium flex justify-between items-center gap-2 ${
                                          o === soal.kunciJawaban
                                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-bold'
                                            : 'bg-slate-50 border-slate-200 text-slate-600'
                                        }`}
                                      >
                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                          <span className="font-mono font-bold text-slate-400 shrink-0">
                                            {String.fromCharCode(65 + idx)}.
                                          </span>
                                          <MathContent text={o} inline allowHtml={false} className="flex-1" />
                                        </div>
                                        {o === soal.kunciJawaban && (
                                          <span className="text-[10px] bg-emerald-200 text-emerald-800 px-1.5 py-0.5 rounded font-bold uppercase shrink-0">Kunci</span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {soal.tipe === 'pg_kompleks' && soal.opsiPGKompleks && (
                                <div className="space-y-1.5">
                                  <h5 className="text-xs font-bold text-slate-400 uppercase">Opsi Pilihan Ganda Kompleks</h5>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {soal.opsiPGKompleks.map((o, idx) => {
                                      const isCorrect = Array.isArray(soal.kunciJawaban) && soal.kunciJawaban.includes(o);
                                      return (
                                        <div
                                          key={idx}
                                          className={`p-2.5 rounded-lg border text-xs font-medium flex justify-between items-center gap-2 ${
                                            isCorrect
                                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-bold'
                                              : 'bg-slate-50 border-slate-200 text-slate-600'
                                          }`}
                                        >
                                          <MathContent text={o} inline allowHtml={false} className="flex-1" />
                                          {isCorrect && (
                                            <span className="text-[10px] bg-emerald-200 text-emerald-800 px-1.5 py-0.5 rounded font-bold uppercase shrink-0">Benar</span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              {soal.tipe === 'pg_kategori' && soal.opsiPGKategori && (
                                <div className="space-y-1.5">
                                  <h5 className="text-xs font-bold text-slate-400 uppercase">Pernyataan & Kunci PG Kategori (Benar/Salah)</h5>
                                  <div className="overflow-hidden border border-slate-200 rounded-lg">
                                    <table className="w-full text-left border-collapse text-xs">
                                      <thead>
                                        <tr className="bg-slate-50 border-b border-slate-200">
                                          <th className="p-2.5 w-14 text-slate-500 font-bold">Kode</th>
                                          <th className="p-2.5 text-slate-500 font-bold">Pernyataan</th>
                                          <th className="p-2.5 w-24 text-center text-slate-500 font-bold">Kunci</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {soal.opsiPGKategori.map((item) => {
                                          const ans = (soal.kunciJawaban || {})[item.id] || 'Benar';
                                          return (
                                            <tr key={item.id}>
                                              <td className="p-2.5 font-mono font-bold text-slate-500">{item.id}</td>
                                              <td className="p-2.5 text-slate-700 font-medium">
                                                <MathContent text={item.pernyataan} inline allowHtml={false} />
                                              </td>
                                              <td className="p-2.5 text-center">
                                                <span className={`font-bold ${ans === 'Benar' ? 'text-emerald-700' : 'text-red-600'}`}>
                                                  {ans}
                                                </span>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}

                              {soal.tipe === 'menjodohkan' && soal.opsiMenjodohkan && (
                                <div className="space-y-1.5">
                                  <h5 className="text-xs font-bold text-slate-400 uppercase">Kunci Jawaban Menjodohkan</h5>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                    {Object.entries(soal.kunciJawaban || {}).map(([kiri, kanan]: [string, any], idx) => (
                                      <div key={idx} className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 flex justify-between items-center text-xs font-medium gap-2">
                                        <MathContent text={kiri} inline allowHtml={false} className="text-slate-600 flex-1" />
                                        <span className="text-slate-400 font-bold shrink-0">⇄</span>
                                        <MathContent text={String(kanan)} inline allowHtml={false} className="text-blue-700 font-bold flex-1 text-right" />
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {soal.tipe === 'essay' && (
                                <div className="space-y-1 bg-emerald-50 border border-emerald-100 p-3 rounded-lg text-xs text-emerald-800">
                                  <h5 className="font-bold uppercase mb-0.5">Kriteria / Kata Kunci Penilaian Otomatis</h5>
                                  <MathContent text={String(soal.kunciJawaban || '')} allowHtml={false} className="font-medium" />
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Question Modal Overlay */}
      <AnimatePresence>
        {editingSoal && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
            >
              {/* Header */}
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50 shrink-0">
                <div>
                  <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2 font-display">
                    <Edit className="w-5 h-5 text-blue-600" />
                    <span>Ubah Butir Pertanyaan (No. {editNoUrut})</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">ID Soal: {editingSoal.id}</p>
                </div>
                <button
                  onClick={() => setEditingSoal(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-400 hover:text-slate-600 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Form Content */}
              <form onSubmit={handleSaveEdit} className="p-6 overflow-y-auto space-y-6 flex-1">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">No. Soal</label>
                    <input
                      type="number"
                      min={1}
                      value={editNoUrut}
                      onChange={(e) => setEditNoUrut(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-sm font-mono font-bold focus:outline-none focus:border-blue-500 tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Mata Pelajaran</label>
                    <select
                      value={editMapelId}
                      onChange={(e) => setEditMapelId(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      {mapelList.map((m) => (
                        <option key={m.id} value={m.id}>{m.nama}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Tingkat</label>
                    <select
                      value={editTingkat}
                      onChange={(e) => setEditTingkat(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      {tingkatEditOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Bobot Nilai</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={editBobot}
                      onChange={(e) => setEditBobot(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-blue-500 tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Tipe Soal</label>
                  <select
                    value={editTipe}
                    onChange={(e) => setEditTipe(e.target.value as TipeSoal)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    <option value="pg">Pilihan Ganda (5 Opsi)</option>
                    <option value="pg_kompleks">Pilihan Ganda Kompleks (Multi Ceklis)</option>
                    <option value="pg_kategori">PG Kategori (Benar / Salah)</option>
                    <option value="menjodohkan">Menjodohkan Pasangan</option>
                    <option value="essay">Uraian / Esai</option>
                  </select>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-100 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 uppercase">Teks Pertanyaan (HTML, Rumus &amp; Paste Gambar Ctrl+V)</label>
                    <button
                      type="button"
                      onClick={() => setShowEditPreview((v) => !v)}
                      className="text-[11px] font-bold text-blue-700 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{showEditPreview ? 'Sembunyikan Pratinjau' : 'Lihat Pratinjau Rumus'}</span>
                    </button>
                  </div>
                  <MathQuickBar
                    compact
                    activeTarget={currentEditMathTarget}
                    activeTargetLabel={editActiveField.label}
                    onOpenVisualBuilder={() => setEditFormulaModalOpen(true)}
                  />
                  <div className="p-3 bg-white space-y-3">
                    <textarea
                      id="edit-pertanyaan-textarea"
                      rows={4}
                      value={editPertanyaan}
                      onFocus={() =>
                        setEditActiveField({
                          kind: 'pertanyaan',
                          elId: 'edit-pertanyaan-textarea',
                          label: 'Pertanyaan'
                        })
                      }
                      onPaste={handleEditClipboardPaste}
                      onChange={(e) => setEditPertanyaan(e.target.value)}
                      placeholder="Ketikkan teks pertanyaan di sini... (Bisa langsung Ctrl+V untuk tempel gambar)"
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-blue-500 font-mono"
                    />
                    {showEditPreview && editPertanyaan.trim() && (
                      <div className="bg-blue-50/40 border border-blue-100 rounded-lg p-3">
                        <span className="block text-[10px] font-bold uppercase text-blue-700 mb-1">
                          Pratinjau Tampilan Matematika Siswa
                        </span>
                        <MathContent
                          text={editPertanyaan}
                          allowHtml={true}
                          preserveNewlines={true}
                          className="text-sm text-slate-800 font-medium"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Upload Image Section */}
                <div
                  onPaste={handleEditClipboardPaste}
                  className="flex gap-4 items-center bg-slate-50 p-4 rounded-lg border border-slate-100"
                >
                  <div className="w-20 h-20 bg-white border border-slate-200 rounded-lg shrink-0 flex items-center justify-center overflow-hidden p-1">
                    {editImage ? (
                      <img src={editImage} alt="Soal" className="w-full h-full object-contain" />
                    ) : (
                      <span className="text-[10px] text-slate-300 font-bold text-center">No Image</span>
                    )}
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-slate-700">Gambar Ilustrasi Soal (Opsional)</span>
                    <p className="text-[10px] text-slate-400 mb-2">Unggah file JPG/PNG (Maks. 2MB) atau tekan <strong>Ctrl+V</strong> dari screenshot.</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => document.getElementById('edit-soal-file-upload')?.click()}
                        className="flex items-center gap-1 bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 text-[11px] font-bold px-3 py-1.5 rounded transition cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-slate-400" />
                        <span>Pilih Gambar</span>
                      </button>
                      {editImage && (
                        <button
                          type="button"
                          onClick={() => setEditImage('')}
                          className="text-[11px] font-bold text-red-500 hover:text-red-700 underline cursor-pointer"
                        >
                          Hapus Gambar
                        </button>
                      )}
                    </div>
                    <input
                      id="edit-soal-file-upload"
                      type="file"
                      accept="image/*"
                      onChange={handleEditImageUpload}
                      className="hidden"
                    />
                  </div>
                </div>

                {/* Interactive Options based on Tipe Soal */}
                <div className="border-t border-slate-100 pt-4 space-y-4">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Opsi Jawaban & Kunci Jawaban</h4>

                  {editTipe === 'pg' && (
                    <div className="space-y-3">
                      {editOpsiPG.map((opsi, idx) => {
                        const optionLetter = String.fromCharCode(65 + idx);
                        return (
                          <div key={idx} className="flex gap-3 items-center">
                            <label className="flex items-center gap-2 cursor-pointer shrink-0 select-none">
                              <input
                                type="radio"
                                name="editKunciPG"
                                checked={editKunciPG === opsi && opsi !== ''}
                                onChange={() => setEditKunciPG(opsi)}
                                disabled={!opsi.trim()}
                                className="w-4 h-4 text-emerald-600 border-slate-300 focus:ring-emerald-500"
                              />
                              <span className="text-sm font-bold text-slate-500">{optionLetter}</span>
                            </label>
                            <input
                              id={`edit-pg-option-${idx}`}
                              type="text"
                              value={opsi}
                              onFocus={() =>
                                setEditActiveField({
                                  kind: 'pg',
                                  idx,
                                  elId: `edit-pg-option-${idx}`,
                                  label: `Opsi ${optionLetter}`
                                })
                              }
                              onChange={(e) => {
                                const newVal = e.target.value;
                                setEditOpsiPG((prev) => {
                                  const updated = [...prev];
                                  updated[idx] = newVal;
                                  return updated;
                                });
                                if (editKunciPG === opsi) {
                                  setEditKunciPG(newVal);
                                }
                              }}
                              placeholder={`Ketik opsi ${optionLetter} di sini...`}
                              className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-medium focus:outline-none focus:border-blue-500"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {editTipe === 'pg_kompleks' && (
                    <div className="space-y-3">
                      {editOpsiPGKompleks.map((opsi, idx) => {
                        const optionNum = idx + 1;
                        const isChecked = editKunciKompleks.includes(opsi) && opsi !== '';
                        return (
                          <div key={idx} className="flex gap-3 items-center">
                            <label className="flex items-center gap-2 cursor-pointer shrink-0 select-none">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleEditComplexKey(opsi)}
                                disabled={!opsi.trim()}
                                className="w-4 h-4 text-emerald-600 border-slate-300 focus:ring-emerald-500 rounded"
                              />
                              <span className="text-sm font-bold text-slate-500">{optionNum}</span>
                            </label>
                            <input
                              id={`edit-pgk-option-${idx}`}
                              type="text"
                              value={opsi}
                              onFocus={() =>
                                setEditActiveField({
                                  kind: 'pg_kompleks',
                                  idx,
                                  elId: `edit-pgk-option-${idx}`,
                                  label: `Opsi Kompleks ${optionNum}`
                                })
                              }
                              onChange={(e) => {
                                const newVal = e.target.value;
                                setEditOpsiPGKompleks((prev) => {
                                  const updated = [...prev];
                                  updated[idx] = newVal;
                                  return updated;
                                });
                                if (editKunciKompleks.includes(opsi)) {
                                  setEditKunciKompleks((prev) => prev.map((o) => (o === opsi ? newVal : o)));
                                }
                              }}
                              placeholder={`Opsi Kompleks ${optionNum}`}
                              className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-medium focus:outline-none focus:border-blue-500"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {editTipe === 'pg_kategori' && (
                    <div className="space-y-3">
                      {editOpsiPGKategori.map((item, idx) => {
                        const kVal = editKunciPGKategori[item.id] === 'Salah' ? 'Salah' : 'Benar';
                        return (
                          <div key={item.id} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                            <span className="text-xs font-mono font-bold text-slate-500 w-8 text-center shrink-0">{item.id}</span>
                            <input
                              id={`edit-pgcat-statement-${idx}`}
                              type="text"
                              value={item.pernyataan}
                              onFocus={() =>
                                setEditActiveField({
                                  kind: 'pg_kategori',
                                  idx,
                                  elId: `edit-pgcat-statement-${idx}`,
                                  label: `Pernyataan ${item.id}`
                                })
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditOpsiPGKategori((prev) => prev.map((p, i) => (i === idx ? { ...p, pernyataan: val } : p)));
                              }}
                              placeholder={`Pernyataan ${idx + 1}...`}
                              className="flex-1 bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-medium focus:outline-none focus:border-blue-500"
                            />
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setEditKunciPGKategori((prev) => ({ ...prev, [item.id]: 'Benar' }))}
                                className={`px-3 py-1.5 rounded-md text-xs font-bold border transition cursor-pointer ${
                                  kVal === 'Benar' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'
                                }`}
                              >
                                Benar
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditKunciPGKategori((prev) => ({ ...prev, [item.id]: 'Salah' }))}
                                className={`px-3 py-1.5 rounded-md text-xs font-bold border transition cursor-pointer ${
                                  kVal === 'Salah' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-slate-600 border-slate-200'
                                }`}
                              >
                                Salah
                              </button>
                              <button
                                type="button"
                                disabled={editOpsiPGKategori.length <= 2}
                                onClick={() => {
                                  const remaining = editOpsiPGKategori.filter((_, i) => i !== idx);
                                  const reindexed: OpsiPGKategoriItem[] = [];
                                  const newKeys: Record<string, 'Benar' | 'Salah'> = {};
                                  remaining.forEach((it, i) => {
                                    const newId = `S${i + 1}`;
                                    reindexed.push({ id: newId, pernyataan: it.pernyataan });
                                    newKeys[newId] = editKunciPGKategori[it.id] === 'Salah' ? 'Salah' : 'Benar';
                                  });
                                  setEditOpsiPGKategori(reindexed);
                                  setEditKunciPGKategori(newKeys);
                                }}
                                className="p-2 text-red-500 hover:bg-red-50 rounded transition disabled:opacity-35 cursor-pointer"
                              >
                                <Trash className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          const nextId = `S${editOpsiPGKategori.length + 1}`;
                          setEditOpsiPGKategori((prev) => [...prev, { id: nextId, pernyataan: '' }]);
                          setEditKunciPGKategori((prev) => ({ ...prev, [nextId]: 'Benar' }));
                        }}
                        className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah Pernyataan</span>
                      </button>
                    </div>
                  )}

                  {editTipe === 'menjodohkan' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                          <div className="flex justify-between items-center">
                            <span className="text-[11px] font-bold uppercase text-slate-700">1. Pernyataan Kiri</span>
                            <button
                              type="button"
                              onClick={() => {
                                const nextIdx = editMatchKiri.length;
                                setEditMatchKiri((prev) => [...prev, '']);
                                setEditMatchKunci((prev) => ({ ...prev, [nextIdx]: -1 }));
                              }}
                              className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                            >
                              + Tambah Kiri
                            </button>
                          </div>
                          {editMatchKiri.map((kVal, idx) => (
                            <div key={idx} className="flex gap-2 items-center">
                              <span className="text-xs font-mono font-bold text-slate-400 w-5 text-center shrink-0">{idx + 1}.</span>
                              <input
                                id={`edit-match-left-${idx}`}
                                type="text"
                                value={kVal}
                                onFocus={() =>
                                  setEditActiveField({
                                    kind: 'match_kiri',
                                    idx,
                                    elId: `edit-match-left-${idx}`,
                                    label: `Kolom Kiri ${idx + 1}`
                                  })
                                }
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditMatchKiri((prev) => prev.map((it, i) => (i === idx ? val : it)));
                                }}
                                placeholder={`Pernyataan Kiri ${idx + 1}`}
                                className="flex-1 bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-sm font-medium focus:outline-none focus:border-blue-500"
                              />
                              <button
                                type="button"
                                disabled={editMatchKiri.length <= 2}
                                onClick={() => {
                                  setEditMatchKiri((prev) => prev.filter((_, i) => i !== idx));
                                  setEditMatchKunci((prev) => {
                                    const next: Record<number, number> = {};
                                    let nIdx = 0;
                                    for (let i = 0; i < editMatchKiri.length; i++) {
                                      if (i === idx) continue;
                                      next[nIdx] = prev[i] ?? -1;
                                      nIdx++;
                                    }
                                    return next;
                                  });
                                }}
                                className="p-1.5 text-red-500 hover:bg-red-50 rounded transition disabled:opacity-35 cursor-pointer"
                              >
                                <Trash className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>

                        <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                          <div className="flex justify-between items-center">
                            <span className="text-[11px] font-bold uppercase text-slate-700">2. Pilihan Jawaban Kanan</span>
                            <button
                              type="button"
                              onClick={() => setEditMatchKanan((prev) => [...prev, ''])}
                              className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                            >
                              + Tambah Kanan
                            </button>
                          </div>
                          {editMatchKanan.map((rVal, idx) => {
                            const letter = String.fromCharCode(65 + idx);
                            return (
                              <div key={idx} className="flex gap-2 items-center">
                                <span className="text-xs font-mono font-bold text-blue-600 w-5 text-center shrink-0">{letter}.</span>
                                <input
                                  id={`edit-match-right-${idx}`}
                                  type="text"
                                  value={rVal}
                                  onFocus={() =>
                                    setEditActiveField({
                                      kind: 'match_kanan',
                                      idx,
                                      elId: `edit-match-right-${idx}`,
                                      label: `Opsi Kanan ${letter}`
                                    })
                                  }
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setEditMatchKanan((prev) => prev.map((it, i) => (i === idx ? val : it)));
                                  }}
                                  placeholder={`Pilihan Kanan ${letter}`}
                                  className="flex-1 bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-sm font-medium focus:outline-none focus:border-blue-500"
                                />
                                <button
                                  type="button"
                                  disabled={editMatchKanan.length <= 2}
                                  onClick={() => {
                                    setEditMatchKanan((prev) => prev.filter((_, i) => i !== idx));
                                    setEditMatchKunci((prev) => {
                                      const next: Record<number, number> = {};
                                      Object.entries(prev).forEach(([kStr, rIdx]) => {
                                        const kNum = Number(kStr);
                                        const rNum = Number(rIdx);
                                        if (rNum === idx) next[kNum] = -1;
                                        else if (rNum > idx) next[kNum] = rNum - 1;
                                        else next[kNum] = rNum;
                                      });
                                      return next;
                                    });
                                  }}
                                  className="p-1.5 text-red-500 hover:bg-red-50 rounded transition disabled:opacity-35 cursor-pointer"
                                >
                                  <Trash className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="bg-blue-50/50 p-3.5 rounded-xl border border-blue-200 space-y-2">
                        <span className="block text-[11px] font-bold uppercase text-blue-800">3. Kunci Jawaban Menjodohkan</span>
                        {editMatchKiri.map((kVal, idx) => (
                          <div key={idx} className="flex flex-col sm:flex-row sm:items-center gap-2 bg-white p-2 rounded-lg border border-slate-200">
                            <span className="flex-1 text-xs font-semibold text-slate-700 truncate">
                              {idx + 1}. {kVal.trim() ? toPlainReadableMath(kVal) : `Pernyataan Kiri ${idx + 1}`}
                            </span>
                            <span className="hidden sm:inline text-xs font-bold text-slate-400">⇄</span>
                            <select
                              value={editMatchKunci[idx] ?? -1}
                              onChange={(e) => setEditMatchKunci((prev) => ({ ...prev, [idx]: Number(e.target.value) }))}
                              className="w-full sm:w-64 bg-slate-50 border border-blue-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-blue-900 focus:outline-none focus:border-blue-600 cursor-pointer"
                            >
                              <option value={-1}>-- Pilih Kunci Pasangan --</option>
                              {editMatchKanan.map((rVal, rIdx) => (
                                <option key={rIdx} value={rIdx} disabled={!rVal.trim()}>
                                  {String.fromCharCode(65 + rIdx)}. {rVal.trim() ? toPlainReadableMath(rVal) : `(Opsi ${String.fromCharCode(65 + rIdx)} kosong)`}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {editTipe === 'essay' && (
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-slate-500">Kata Kunci / Kriteria Jawaban Penilaian</label>
                      <input
                        id="edit-essay-kunci"
                        type="text"
                        value={editKunciEssay}
                        onFocus={() =>
                          setEditActiveField({
                            kind: 'essay',
                            elId: 'edit-essay-kunci',
                            label: 'Kata Kunci Esai'
                          })
                        }
                        onChange={(e) => setEditKunciEssay(e.target.value)}
                        placeholder="contoh: fotosintesis, klorofil, matahari, daun"
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-medium focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  )}
                </div>
              </form>

              {/* Footer */}
              <div className="p-6 border-t border-slate-100 flex justify-end gap-3 bg-slate-50 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingSoal(null)}
                  className="bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold px-4 py-2 rounded-lg text-sm transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 py-2.5 rounded-lg text-sm shadow transition cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Simpan Perubahan</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Visual Formula Builder Modal for Edit Soal */}
      <FormulaBuilderModal
        open={editFormulaModalOpen}
        targetLabel={editActiveField.label}
        onClose={() => setEditFormulaModalOpen(false)}
        onInsert={(latex, displayMode) => {
          insertLatexIntoTarget(currentEditMathTarget, latex, { displayMode });
          setEditFormulaModalOpen(false);
        }}
      />
      {/* Bulk Excel Import Summary & Error/Solution Modal */}
      {importPreview && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-2xl w-full overflow-hidden">
            <div
              className={`p-5 border-b border-slate-100 flex justify-between items-center ${
                importPreview.items.length === 0 ? 'bg-red-600 text-white' : 'bg-slate-50 text-slate-800'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {importPreview.items.length === 0 ? (
                  <AlertTriangle className="w-5 h-5 text-white shrink-0" />
                ) : (
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600 shrink-0" />
                )}
                <div>
                  <h3 className="text-sm font-bold font-display">
                    {importPreview.items.length === 0 ? 'Impor Soal Excel Gagal' : 'Konfirmasi Impor Soal Excel'}
                  </h3>
                  <p className={`text-[11px] ${importPreview.items.length === 0 ? 'text-red-100' : 'text-slate-500'}`}>
                    {importPreview.items.length === 0
                      ? 'Tidak ada soal valid ditemukan. Perbaiki kendala di bawah lalu coba lagi.'
                      : 'Ringkasan butir soal yang siap disimpan ke database'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  importPreview.items.length === 0 ? 'hover:bg-red-700 text-white' : 'hover:bg-slate-200 text-slate-400'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              {importPreview.items.length > 0 && importPreview.usedFallbackMapel && (
                <div className="p-3.5 rounded-xl bg-blue-50/80 border border-blue-200 space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase text-blue-900">
                    Mata Pelajaran Tujuan Impor
                  </label>
                  <select
                    id="import-target-mapel-select"
                    value={importTargetMapelId}
                    onChange={(e) => setImportTargetMapelId(e.target.value)}
                    className="w-full bg-white border border-blue-200 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500"
                  >
                    {mapelList.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nama} (Tingkat {m.tingkat})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 tabular-nums">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Pilihan Ganda</span>
                  <span className="text-lg font-black text-slate-800">{importPreview.countsByType.pg}</span>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">PG Kompleks</span>
                  <span className="text-lg font-black text-slate-800">{importPreview.countsByType.pg_kompleks}</span>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">PG Kategori</span>
                  <span className="text-lg font-black text-slate-800">{importPreview.countsByType.pg_kategori}</span>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Menjodohkan</span>
                  <span className="text-lg font-black text-slate-800">{importPreview.countsByType.menjodohkan}</span>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Uraian</span>
                  <span className="text-lg font-black text-slate-800">{importPreview.countsByType.essay}</span>
                </div>
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                  <span className="text-[10px] font-bold uppercase text-blue-600 block">Total Valid</span>
                  <span className="text-lg font-black text-blue-800">{importPreview.items.length}</span>
                </div>
              </div>

              {importPreview.issues && importPreview.issues.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-bold text-amber-800 block">
                    Kendala & Baris Dilewati ({importPreview.issues.length}):
                  </span>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {importPreview.issues.map((iss, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-0.5">
                        <div className="font-bold text-slate-900">
                          Sheet "{iss.sheet}" · Baris {iss.row}
                        </div>
                        <div className="text-red-700 font-semibold">Alasan: {iss.reason}</div>
                        <div className="text-emerald-800 font-medium">Solusi: {iss.solution}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                {importPreview.items.length === 0 ? 'Tutup' : 'Batal'}
              </button>
              {importPreview.items.length > 0 && (
                <button
                  id="btn-confirm-bulk-import-soal"
                  type="button"
                  disabled={importingBulk}
                  onClick={handleConfirmBulkImport}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 rounded-lg shadow-xs cursor-pointer"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>{importingBulk ? 'Mengimpor...' : `Simpan ${importPreview.items.length} Soal ke Bank Soal`}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Bulk Delete Questions Modal */}
      {showBulkDeleteModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-red-600 text-white">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="font-bold text-sm font-display">Konfirmasi Hapus Soal Terpilih</h3>
              </div>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setShowBulkDeleteModal(false)}
                className="p-1 rounded-lg hover:bg-red-700/80 text-white/90 hover:text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Anda akan menghapus <strong className="text-slate-900">{selectedIds.length} butir soal</strong> terpilih secara permanen dari Bank Soal. Tindakan ini tidak dapat dibatalkan.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => setShowBulkDeleteModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  id="btn-confirm-bulk-delete-soal"
                  type="button"
                  disabled={bulkDeleting}
                  onClick={handleConfirmBulkDelete}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{bulkDeleting ? 'Menghapus...' : `Ya, Hapus ${selectedIds.length} Soal`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
