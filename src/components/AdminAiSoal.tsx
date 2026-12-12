/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Sparkles,
  BookOpen,
  CheckCircle,
  AlertTriangle,
  Plus,
  CheckSquare,
  Square,
  Trash2,
  Edit3,
  Save,
  X,
  ArrowRight,
  RefreshCw,
  Layers,
  Sliders,
  FileText,
  ListChecks,
  CheckCircle2,
  ArrowLeftRight,
  AlignLeft,
  Loader2,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { MataPelajaran, Soal, TipeSoal, TingkatKelas } from '../types';
import { apiFetch } from '../utils/api';
import { fetchMasterTingkat, getCachedTingkatList, subscribeTingkatUpdates } from '../utils/tingkat';
import { toPlainReadableMath } from '../utils/mathRender';
import { MathContent } from './MathContent';
import { NotificationType } from './Notification';

const LAST_SAVED_MAPEL_STORAGE_KEY = 'cbt_last_saved_soal_mapel_id';

type DifficultyLevel = 'mudah' | 'sedang' | 'sulit';

export interface AiGeneratedSoalDraft {
  tempId: string;
  noUrut: number;
  mapelId: string;
  tingkat: string;
  tipe: TipeSoal;
  pertanyaan: string;
  opsiPG?: string[];
  opsiPGKompleks?: string[];
  opsiPGKategori?: { id: string; pernyataan: string }[];
  opsiMenjodohkan?: { kiri: string[]; kanan: string[] };
  kunciJawaban: any;
  bobot: number;
  tingkatKesulitan: DifficultyLevel;
  pembahasan?: string;
  rubrikSingkat?: string;
  taksonomi?: string;
  saved?: boolean;
}

interface AdminAiSoalProps {
  onShowNotification: (type: NotificationType, text: string) => void;
  onNavigateToBankSoal?: () => void;
}

const TIPE_SOAL_META: {
  id: TipeSoal;
  label: string;
  shortDesc: string;
  icon: React.ReactNode;
}[] = [
  {
    id: 'pg',
    label: 'Pilihan Ganda',
    shortDesc: '5 opsi (A–E), 1 kunci benar',
    icon: <ListChecks className="w-4 h-4" />
  },
  {
    id: 'pg_kompleks',
    label: 'PG Kompleks',
    shortDesc: 'Multi-jawaban benar (A–E)',
    icon: <CheckSquare className="w-4 h-4" />
  },
  {
    id: 'pg_kategori',
    label: 'PG Kategori',
    shortDesc: 'Pernyataan Benar / Salah',
    icon: <CheckCircle2 className="w-4 h-4" />
  },
  {
    id: 'menjodohkan',
    label: 'Menjodohkan',
    shortDesc: 'Pasangan Kiri ⇄ Kanan + pengecoh',
    icon: <ArrowLeftRight className="w-4 h-4" />
  },
  {
    id: 'essay',
    label: 'Uraian / Esai',
    shortDesc: 'Jawaban terbuka + rubrik skor',
    icon: <AlignLeft className="w-4 h-4" />
  }
];

const DIFFICULTY_META: {
  id: DifficultyLevel;
  label: string;
  badge: string;
  bloomHint: string;
  defaultBobot: number;
  activeClass: string;
  badgeClass: string;
}[] = [
  {
    id: 'mudah',
    label: 'Mudah',
    badge: 'C1–C2 Dasar',
    bloomHint: 'Mengingat & memahami konsep dasar',
    defaultBobot: 2,
    activeClass: 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-500/20',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200'
  },
  {
    id: 'sedang',
    label: 'Sedang',
    badge: 'C3 Aplikasi',
    bloomHint: 'Menerapkan konsep & pemecahan masalah',
    defaultBobot: 3,
    activeClass: 'border-amber-600 bg-amber-50 text-amber-900 ring-2 ring-amber-500/20',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200'
  },
  {
    id: 'sulit',
    label: 'Sulit (HOTS)',
    badge: 'C4–C6 HOTS',
    bloomHint: 'Analisis, evaluasi & studi kasus kompleks',
    defaultBobot: 4,
    activeClass: 'border-rose-600 bg-rose-50 text-rose-900 ring-2 ring-rose-500/20',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200'
  }
];

const BLOOM_OPTIONS = [
  { value: '', label: 'Otomatis sesuai kategori kesulitan' },
  { value: 'C1 - Mengingat', label: 'C1 - Mengingat (Recall)' },
  { value: 'C2 - Memahami', label: 'C2 - Memahami (Comprehension)' },
  { value: 'C3 - Menerapkan', label: 'C3 - Menerapkan (Application)' },
  { value: 'C4 - Menganalisis', label: 'C4 - Menganalisis (Analysis)' },
  { value: 'C5 - Mengevaluasi', label: 'C5 - Mengevaluasi (Evaluation)' },
  { value: 'C6 - Mencipta', label: 'C6 - Mencipta (Creation)' }
];

function toCleanSoalPayload(
  draft: AiGeneratedSoalDraft,
  overrideMapelId?: string,
  overrideTingkat?: string
): Partial<Soal> {
  return {
    mapelId: overrideMapelId || draft.mapelId,
    tingkat: overrideTingkat || draft.tingkat,
    tipe: draft.tipe,
    pertanyaan: draft.pertanyaan,
    opsiPG: draft.opsiPG,
    opsiPGKompleks: draft.opsiPGKompleks,
    opsiPGKategori: draft.opsiPGKategori,
    opsiMenjodohkan: draft.opsiMenjodohkan,
    kunciJawaban: draft.kunciJawaban,
    bobot: Number(draft.bobot) > 0 ? Number(draft.bobot) : 2
  };
}

export const AdminAiSoal: React.FC<AdminAiSoalProps> = ({
  onShowNotification,
  onNavigateToBankSoal
}) => {
  const [mapelList, setMapelList] = useState<MataPelajaran[]>([]);
  const [tingkatList, setTingkatList] = useState<TingkatKelas[]>(() => getCachedTingkatList());
  const [loadingMapel, setLoadingMapel] = useState(true);
  const [existingSoalCount, setExistingSoalCount] = useState<number | null>(null);

  useEffect(() => {
    fetchMasterTingkat().then(setTingkatList);
    return subscribeTingkatUpdates(setTingkatList);
  }, []);

  // Generator configuration state
  const [mapelMode, setMapelMode] = useState<'menu' | 'custom'>('menu');
  const [selectedMapelId, setSelectedMapelId] = useState('');
  const [customMapelNama, setCustomMapelNama] = useState('');
  const [customTingkat, setCustomTingkat] = useState('');
  const [saveTargetMapelId, setSaveTargetMapelId] = useState('');
  const [tipeSoal, setTipeSoal] = useState<TipeSoal>('pg');
  const [tingkatKesulitan, setTingkatKesulitan] = useState<DifficultyLevel>('sedang');
  const [topik, setTopik] = useState('');
  const [taksonomiBloom, setTaksonomiBloom] = useState('');
  const [konteksStimulus, setKonteksStimulus] = useState('');
  const [jumlah, setJumlah] = useState<number>(5);
  const [bobot, setBobot] = useState<number>(3);
  const [bahasa, setBahasa] = useState<'Indonesia' | 'Inggris'>('Indonesia');

  // Results & Actions state
  const [generating, setGenerating] = useState(false);
  const [savingBulk, setSavingBulk] = useState(false);
  const [savingSingleId, setSavingSingleId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<AiGeneratedSoalDraft[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedPembahasan, setExpandedPembahasan] = useState<Record<string, boolean>>({});
  const [editingDraft, setEditingDraft] = useState<AiGeneratedSoalDraft | null>(null);
  const [lastMetaInfo, setLastMetaInfo] = useState<{
    mapelNama: string;
    tingkat: string;
    kesulitan: DifficultyLevel;
    tipe: TipeSoal;
    mapelMode: 'menu' | 'custom';
  } | null>(null);

  const fetchMapelList = async () => {
    setLoadingMapel(true);
    try {
      const res = await apiFetch('/api/admin/mapel');
      const data = await res.json().catch(() => []);
      if (!res.ok) throw new Error(data?.error || 'Gagal memuat daftar mata pelajaran.');
      const arr: MataPelajaran[] = Array.isArray(data) ? data : [];
      setMapelList(arr);
      if (arr.length > 0) {
        if (!arr.some((m) => m.id === selectedMapelId)) {
          setSelectedMapelId(arr[0].id);
        }
        if (!arr.some((m) => m.id === saveTargetMapelId)) {
          setSaveTargetMapelId(arr[0].id);
        }
      }
    } catch (err: any) {
      onShowNotification('error', err.message || 'Gagal memuat daftar mata pelajaran.');
    } finally {
      setLoadingMapel(false);
    }
  };

  const fetchSoalCountForMapel = async (mapelId: string) => {
    if (!mapelId) {
      setExistingSoalCount(null);
      return;
    }
    try {
      const res = await apiFetch(`/api/admin/soal?mapelId=${encodeURIComponent(mapelId)}`);
      if (!res.ok) {
        setExistingSoalCount(null);
        return;
      }
      const data = await res.json().catch(() => []);
      setExistingSoalCount(Array.isArray(data) ? data.length : 0);
    } catch {
      setExistingSoalCount(null);
    }
  };

  const checkAiAvailability = async () => {
    try {
      const res = await apiFetch('/api/admin/ai/status');
      if (res.status === 404) {
        setErrorBanner(
          'Endpoint AI di server belum aktif pada versi ini. Jika Anda membuka Shared App URL (ais-pre), lakukan Publish/Share ulang agar backend terbaru ikut terpasang.'
        );
        return;
      }
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.configured === false) {
        setErrorBanner(
          'GEMINI_API_KEY belum aktif di server. Pastikan API Key sudah terpasang pada panel Settings > Secrets.'
        );
      }
    } catch {
      // Ignore transient boot check failure
    }
  };

  useEffect(() => {
    fetchMapelList();
    checkAiAvailability();
  }, []);

  useEffect(() => {
    if (selectedMapelId) {
      fetchSoalCountForMapel(selectedMapelId);
      setSaveTargetMapelId((prev) => prev || selectedMapelId);
    }
  }, [selectedMapelId]);

  const selectedMapel = useMemo(
    () => mapelList.find((m) => m.id === selectedMapelId) || null,
    [mapelList, selectedMapelId]
  );

  const unsavedDrafts = useMemo(() => drafts.filter((d) => !d.saved), [drafts]);
  const savedCount = useMemo(() => drafts.filter((d) => d.saved).length, [drafts]);
  const hasCustomUnsaved = useMemo(
    () => unsavedDrafts.some((d) => !d.mapelId),
    [unsavedDrafts]
  );

  const selectedUnsavedIds = useMemo(
    () => selectedIds.filter((id) => unsavedDrafts.some((d) => d.tempId === id)),
    [selectedIds, unsavedDrafts]
  );

  const handleSelectDifficulty = (level: DifficultyLevel) => {
    setTingkatKesulitan(level);
    const meta = DIFFICULTY_META.find((d) => d.id === level);
    if (meta) setBobot(meta.defaultBobot);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);

    if (mapelMode === 'menu' && !selectedMapelId) {
      onShowNotification('error', 'Pilih mata pelajaran terlebih dahulu.');
      return;
    }
    if (mapelMode === 'custom' && !customMapelNama.trim()) {
      onShowNotification('error', 'Masukkan nama mata pelajaran custom terlebih dahulu.');
      return;
    }
    if (mapelMode === 'custom' && !customTingkat.trim()) {
      onShowNotification('error', 'Masukkan kelas / tingkat custom terlebih dahulu.');
      return;
    }
    if (!topik.trim()) {
      onShowNotification('error', 'Masukkan Topik / Materi / Capaian Pembelajaran terlebih dahulu.');
      return;
    }

    setGenerating(true);
    try {
      const res = await apiFetch('/api/admin/ai/generate-soal', {
        method: 'POST',
        timeoutMs: 120000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mapelMode,
          mapelId: mapelMode === 'menu' ? selectedMapelId : '',
          customMapelNama: mapelMode === 'custom' ? customMapelNama.trim() : '',
          customTingkat: mapelMode === 'custom' ? customTingkat.trim() : '',
          tipe: tipeSoal,
          tingkatKesulitan,
          jumlah,
          topik: topik.trim(),
          taksonomiBloom,
          konteksStimulus: konteksStimulus.trim(),
          bahasa,
          bobot
        })
      });
      const resp = await res.json().catch(() => ({}));
      if (!res.ok) {
        const rawErr = resp?.error || resp?.message || 'Gagal membuat soal dengan AI.';
        if (res.status === 404 && String(rawErr).toLowerCase().includes('endpoint')) {
          throw new Error(
            'Endpoint API tidak ditemukan di server yang sedang berjalan. Muat ulang halaman (hard refresh) atau lakukan Share/Publish ulang jika menggunakan URL pratinjau bersama.'
          );
        }
        throw new Error(rawErr);
      }

      const generated: AiGeneratedSoalDraft[] = Array.isArray(resp?.questions)
        ? resp.questions.map((q: AiGeneratedSoalDraft) => ({ ...q, saved: false }))
        : [];

      if (generated.length === 0) {
        throw new Error('AI tidak menghasilkan butir soal. Coba perjelas topik atau ulangi.');
      }

      setDrafts(generated);
      setSelectedIds(generated.map((g) => g.tempId));
      const initialExpanded: Record<string, boolean> = {};
      generated.forEach((g) => {
        initialExpanded[g.tempId] = true;
      });
      setExpandedPembahasan(initialExpanded);
      setLastMetaInfo({
        mapelNama:
          resp?.mapelNama ||
          (mapelMode === 'custom' ? customMapelNama.trim() : selectedMapel?.nama || ''),
        tingkat:
          resp?.tingkat ||
          (mapelMode === 'custom' ? customTingkat.trim() : selectedMapel?.tingkat || ''),
        kesulitan: tingkatKesulitan,
        tipe: tipeSoal,
        mapelMode
      });
      onShowNotification(
        'success',
        `${generated.length} soal ${TIPE_SOAL_META.find((t) => t.id === tipeSoal)?.label} (${tingkatKesulitan.toUpperCase()}) berhasil dibuat oleh AI.`
      );
    } catch (err: any) {
      const msg = err?.message || 'Gagal membuat soal dengan AI.';
      setErrorBanner(msg);
      onShowNotification('error', msg);
    } finally {
      setGenerating(false);
    }
  };

  const toggleSelectOne = (tempId: string) => {
    setSelectedIds((prev) =>
      prev.includes(tempId) ? prev.filter((id) => id !== tempId) : [...prev, tempId]
    );
  };

  const toggleSelectAllUnsaved = () => {
    if (unsavedDrafts.length === 0) return;
    if (selectedUnsavedIds.length === unsavedDrafts.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(unsavedDrafts.map((d) => d.tempId));
    }
  };

  const resolveTargetForDraft = (draft: AiGeneratedSoalDraft) => {
    const resolvedMapelId = draft.mapelId || saveTargetMapelId || selectedMapelId;
    if (!resolvedMapelId) {
      return null;
    }
    const targetMapelObj = mapelList.find((m) => m.id === resolvedMapelId);
    const resolvedTingkat = draft.mapelId
      ? draft.tingkat
      : targetMapelObj?.tingkat || draft.tingkat || '10';
    return { resolvedMapelId, resolvedTingkat };
  };

  const rememberSavedMapel = (mapelId: string) => {
    if (!mapelId) return;
    try {
      window.localStorage.setItem(LAST_SAVED_MAPEL_STORAGE_KEY, mapelId);
    } catch {
      // ignore storage errors
    }
  };

  const handleAddSingleToBank = async (draft: AiGeneratedSoalDraft) => {
    if (draft.saved) return;
    const target = resolveTargetForDraft(draft);
    if (!target) {
      onShowNotification('error', 'Pilih mata pelajaran tujuan di Bank Soal terlebih dahulu.');
      return;
    }

    setSavingSingleId(draft.tempId);
    try {
      const res = await apiFetch('/api/admin/soal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          toCleanSoalPayload(draft, target.resolvedMapelId, target.resolvedTingkat)
        )
      });
      const resp = await res.json().catch(() => ({}));
      if (!res.ok || !resp?.success) {
        throw new Error(resp?.error || 'Gagal menyimpan soal ke Bank Soal.');
      }
      const savedNoUrut = resp?.data?.noUrut;
      setDrafts((prev) =>
        prev.map((d) =>
          d.tempId === draft.tempId
            ? {
                ...d,
                saved: true,
                mapelId: target.resolvedMapelId,
                tingkat: target.resolvedTingkat,
                noUrut: savedNoUrut || d.noUrut
              }
            : d
        )
      );
      setSelectedIds((prev) => prev.filter((id) => id !== draft.tempId));
      rememberSavedMapel(target.resolvedMapelId);
      if (target.resolvedMapelId === selectedMapelId) {
        fetchSoalCountForMapel(target.resolvedMapelId);
      }
      onShowNotification(
        'success',
        `Soal berhasil ditambahkan ke Bank Soal${savedNoUrut ? ` (No. ${savedNoUrut})` : ''}.`
      );
    } catch (err: any) {
      onShowNotification('error', err.message || 'Gagal menyimpan soal ke Bank Soal.');
    } finally {
      setSavingSingleId(null);
    }
  };

  const handleBulkAddToBank = async (targets: AiGeneratedSoalDraft[], modeLabel: string) => {
    const validTargets = targets.filter((d) => !d.saved);
    if (validTargets.length === 0) {
      onShowNotification('info', 'Semua soal tersebut sudah tersimpan di Bank Soal.');
      return;
    }

    const payloads: Partial<Soal>[] = [];
    for (const item of validTargets) {
      const target = resolveTargetForDraft(item);
      if (!target) {
        onShowNotification('error', 'Pilih mata pelajaran tujuan di Bank Soal sebelum menyimpan.');
        return;
      }
      payloads.push(toCleanSoalPayload(item, target.resolvedMapelId, target.resolvedTingkat));
    }

    setSavingBulk(true);
    try {
      const res = await apiFetch('/api/admin/soal/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: payloads })
      });
      const resp = await res.json().catch(() => ({}));
      if (!res.ok || !resp?.success) {
        throw new Error(resp?.error || 'Gagal menambahkan soal ke Bank Soal.');
      }

      const savedIdSet = new Set(validTargets.map((d) => d.tempId));
      const insertedRows: Soal[] = Array.isArray(resp?.data) ? resp.data : [];
      let rowCursor = 0;

      setDrafts((prev) =>
        prev.map((d) => {
          if (!savedIdSet.has(d.tempId)) return d;
          const matchingInserted = insertedRows[rowCursor++];
          const target = resolveTargetForDraft(d);
          return {
            ...d,
            saved: true,
            mapelId: target?.resolvedMapelId || d.mapelId,
            tingkat: target?.resolvedTingkat || d.tingkat,
            noUrut: matchingInserted?.noUrut || d.noUrut
          };
        })
      );
      setSelectedIds((prev) => prev.filter((id) => !savedIdSet.has(id)));
      const firstMapelId = payloads[0]?.mapelId || '';
      if (firstMapelId) {
        rememberSavedMapel(firstMapelId);
        if (firstMapelId === selectedMapelId) {
          fetchSoalCountForMapel(firstMapelId);
        }
      }

      const count = resp?.insertedCount ?? validTargets.length;
      onShowNotification('success', `${count} soal (${modeLabel}) berhasil dimasukkan ke Bank Soal!`);
    } catch (err: any) {
      onShowNotification('error', err.message || 'Gagal menambahkan soal ke Bank Soal.');
    } finally {
      setSavingBulk(false);
    }
  };

  const handleDiscardDraft = (tempId: string) => {
    setDrafts((prev) => prev.filter((d) => d.tempId !== tempId));
    setSelectedIds((prev) => prev.filter((id) => id !== tempId));
  };

  const handleSaveInlineEdit = () => {
    if (!editingDraft) return;
    if (!editingDraft.pertanyaan.trim()) {
      onShowNotification('error', 'Teks pertanyaan tidak boleh kosong.');
      return;
    }
    setDrafts((prev) =>
      prev.map((d) => (d.tempId === editingDraft.tempId ? { ...editingDraft } : d))
    );
    setEditingDraft(null);
    onShowNotification('success', 'Perubahan draf soal disimpan.');
  };

  const getTipeLabel = (t: TipeSoal) =>
    TIPE_SOAL_META.find((item) => item.id === t)?.label || t.toUpperCase();

  const getDiffMeta = (lvl: DifficultyLevel) =>
    DIFFICULTY_META.find((d) => d.id === lvl) || DIFFICULTY_META[1];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-slate-900 font-display leading-tight">
                AI Pembuat Soal Profesional
              </h2>
              <p className="text-sm text-slate-500">
                Susun butir soal CBT berkualitas tinggi dalam 5 tipe soal &amp; 3 level kesulitan, lalu masukkan ke Bank Soal satu per satu, dipilih, atau sekaligus.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={fetchMapelList}
            disabled={loadingMapel}
            className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold px-3.5 py-2 rounded-lg text-xs border border-slate-200 shadow-xs transition cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMapel ? 'animate-spin' : ''}`} />
            <span>Sinkronkan Mapel</span>
          </button>
          {onNavigateToBankSoal && (
            <button
              type="button"
              onClick={onNavigateToBankSoal}
              className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold px-3.5 py-2 rounded-lg text-xs shadow-xs transition cursor-pointer whitespace-nowrap"
            >
              <span>Buka Bank Soal</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Two-Column Studio Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Studio Controls (5 cols on xl) */}
        <form
          onSubmit={handleGenerate}
          className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
        >
          <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Sliders className="w-4 h-4 text-blue-400" />
              <span className="text-xs font-bold uppercase tracking-wider">Konfigurasi Generator AI</span>
            </div>
            <span className="text-[11px] font-semibold text-blue-300">5 Tipe CBT</span>
          </div>

          <div className="p-5 space-y-5">
            {/* 1. Mata Pelajaran: Pilihan Sesuai Menu Mapel (Default) atau Custom */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  1. Mata Pelajaran
                </label>
                {mapelMode === 'menu' && selectedMapel && (
                  <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                    Tingkat {selectedMapel.tingkat}
                    {existingSoalCount !== null ? ` · ${existingSoalCount} soal ada` : ''}
                  </span>
                )}
                {mapelMode === 'custom' && (
                  <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                    Mode Custom{customTingkat.trim() ? ` · ${customTingkat.trim()}` : ''}
                  </span>
                )}
              </div>

              {/* Mode Selector: Sesuai Menu Mapel (Default) vs Custom */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  id="btn-ai-mapel-mode-menu"
                  type="button"
                  onClick={() => setMapelMode('menu')}
                  className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    mapelMode === 'menu'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Sesuai Menu Mapel (Default)
                </button>
                <button
                  id="btn-ai-mapel-mode-custom"
                  type="button"
                  onClick={() => setMapelMode('custom')}
                  className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    mapelMode === 'custom'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Custom
                </button>
              </div>

              <AnimatePresence mode="wait">
                {mapelMode === 'menu' ? (
                  <motion.div
                    key="ai-mapel-menu"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="relative"
                  >
                    <BookOpen className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <select
                      id="ai-mapel-select"
                      value={selectedMapelId}
                      onChange={(e) => setSelectedMapelId(e.target.value)}
                      disabled={loadingMapel || mapelList.length === 0}
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 focus:bg-white transition"
                    >
                      {mapelList.length === 0 ? (
                        <option value="">Belum ada Mata Pelajaran terdaftar</option>
                      ) : (
                        mapelList.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.nama} — Kelas {m.tingkat} {m.aktif ? '(Aktif)' : '(Nonaktif)'}
                          </option>
                        ))
                      )}
                    </select>
                  </motion.div>
                ) : (
                  <motion.div
                    key="ai-mapel-custom"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                  >
                    <div className="sm:col-span-2 relative">
                      <BookOpen className="w-4 h-4 text-blue-500 absolute left-3 top-2.5 pointer-events-none" />
                      <input
                        id="ai-custom-mapel-input"
                        type="text"
                        value={customMapelNama}
                        onChange={(e) => setCustomMapelNama(e.target.value)}
                        placeholder="Nama mapel custom (misal: Informatika)..."
                        className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 transition"
                      />
                    </div>
                    <div>
                      <input
                        id="ai-custom-tingkat-input"
                        type="text"
                        list="ai-tingkat-datalist"
                        value={customTingkat}
                        onChange={(e) => setCustomTingkat(e.target.value)}
                        placeholder={`Tingkat (misal: ${tingkatList[0]?.id_tingkat || '10'} / ${tingkatList[1]?.nama_tingkat || 'Kelas 11'})...`}
                        aria-label="Kelas atau Tingkat Custom"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 transition"
                      />
                      <datalist id="ai-tingkat-datalist">
                        {tingkatList.map((t) => (
                          <option key={t.id_tingkat} value={t.id_tingkat}>
                            {t.nama_tingkat}
                          </option>
                        ))}
                      </datalist>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* 2. Tipe Butir Soal (5 Tipe persis Input Soal) */}
            <div>
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-2">
                2. Tipe Butir Soal (5 Format CBT)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {TIPE_SOAL_META.map((item) => {
                  const active = tipeSoal === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTipeSoal(item.id)}
                      className={`text-left p-2.5 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
                        item.id === 'essay' ? 'sm:col-span-2' : ''
                      } ${
                        active
                          ? 'border-blue-600 bg-blue-50/80 text-blue-950 ring-2 ring-blue-500/20'
                          : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div
                        className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                          active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {item.icon}
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-bold block leading-tight">{item.label}</span>
                        <span className="text-[11px] text-slate-500 block mt-0.5 leading-snug">
                          {item.shortDesc}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Kategori Tingkat Kesulitan */}
            <div>
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-2">
                3. Kategori Tingkat Kesulitan
              </label>
              <div className="grid grid-cols-3 gap-2">
                {DIFFICULTY_META.map((d) => {
                  const active = tingkatKesulitan === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => handleSelectDifficulty(d.id)}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        active ? d.activeClass : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span className="text-xs font-bold block leading-tight">{d.label}</span>
                      <span className="text-[10px] font-semibold opacity-80 block mt-0.5">{d.badge}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5">
                {getDiffMeta(tingkatKesulitan).bloomHint}
              </p>
            </div>

            {/* 4. Topik / Materi / CP */}
            <div>
              <label htmlFor="ai-topik-input" className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1.5">
                4. Topik / Materi / Capaian Pembelajaran <span className="text-red-500">*</span>
              </label>
              <input
                id="ai-topik-input"
                type="text"
                required
                value={topik}
                onChange={(e) => setTopik(e.target.value)}
                placeholder="Contoh: Jaringan Komputer OSI Layer, Hukum Newton, atau Kewirausahaan..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-600"
              />
            </div>

            {/* 5. Jumlah, Bobot, Ranah Bloom & Bahasa */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ai-jumlah-input" className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1.5">
                  Jumlah Soal (1–15)
                </label>
                <input
                  id="ai-jumlah-input"
                  type="number"
                  min={1}
                  max={15}
                  value={jumlah}
                  onChange={(e) => setJumlah(Math.max(1, Math.min(15, Number(e.target.value) || 1)))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 tabular-nums focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label htmlFor="ai-bobot-input" className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1.5">
                  Bobot per Soal
                </label>
                <input
                  id="ai-bobot-input"
                  type="number"
                  min={1}
                  max={100}
                  value={bobot}
                  onChange={(e) => setBobot(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 tabular-nums focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label htmlFor="ai-bloom-select" className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1.5">
                  Ranah Kognitif Bloom
                </label>
                <select
                  id="ai-bloom-select"
                  value={taksonomiBloom}
                  onChange={(e) => setTaksonomiBloom(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 bg-white focus:outline-none focus:border-blue-600"
                >
                  {BLOOM_OPTIONS.map((opt) => (
                    <option key={opt.value || 'auto'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ai-bahasa-select" className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1.5">
                  Bahasa Soal
                </label>
                <select
                  id="ai-bahasa-select"
                  value={bahasa}
                  onChange={(e) => setBahasa(e.target.value === 'Inggris' ? 'Inggris' : 'Indonesia')}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 bg-white focus:outline-none focus:border-blue-600"
                >
                  <option value="Indonesia">Bahasa Indonesia</option>
                  <option value="Inggris">Bahasa Inggris</option>
                </select>
              </div>
            </div>

            {/* 6. Stimulus / Konteks Khusus */}
            <div>
              <label htmlFor="ai-stimulus-textarea" className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1.5">
                Stimulus / Konteks Khusus (Opsional)
              </label>
              <textarea
                id="ai-stimulus-textarea"
                rows={3}
                value={konteksStimulus}
                onChange={(e) => setKonteksStimulus(e.target.value)}
                placeholder="Misal: Gunakan studi kasus dunia kerja SMK, sertakan perhitungan sederhana, atau fokus pada literasi AKM..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-600 resize-y"
              />
            </div>

            {errorBanner && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="leading-relaxed">{errorBanner}</div>
              </div>
            )}

            <button
              id="btn-generate-ai-soal"
              type="submit"
              disabled={
                generating ||
                (mapelMode === 'menu'
                  ? !selectedMapelId
                  : !customMapelNama.trim() || !customTingkat.trim())
              }
              className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-bold py-3 px-4 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>AI Sedang Menyusun {jumlah} Soal...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Buat {jumlah} Soal dengan AI</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right Workspace: Generated Questions & Transfer Actions (7 cols on xl) */}
        <div className="xl:col-span-7 space-y-4">
          {drafts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-4 shadow-xs">
              <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center mx-auto">
                <Sparkles className="w-7 h-7" />
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h3 className="text-base font-bold text-slate-900 font-display">
                  Siap Membuat Butir Soal Otomatis
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Pilih Mata Pelajaran, Tipe Butir Soal, dan Tingkat Kesulitan (Mudah, Sedang, atau Sulit) di panel kiri. Hasil soal dapat ditinjau, diedit, lalu dimasukkan ke Bank Soal secara:
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-lg mx-auto text-left pt-2">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-bold text-slate-800 block">1. Satu per Satu</span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Klik tombol tambah pada kartu soal yang diinginkan.
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-bold text-slate-800 block">2. Dipilih-Pilih</span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Centang beberapa soal pilihan lalu klik Tambahkan Terpilih.
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-bold text-slate-800 block">3. Semuanya</span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Kirim seluruh hasil AI langsung ke Bank Soal sekali klik.
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Sticky Bulk Action Bar */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900 font-display">
                        Hasil Draf Soal AI ({drafts.length} Butir)
                      </h3>
                      {lastMetaInfo && (
                        <span className="text-[11px] font-semibold bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded-md border border-slate-200">
                          {lastMetaInfo.mapelNama} ·{' '}
                          {lastMetaInfo.mapelMode === 'custom'
                            ? lastMetaInfo.tingkat
                            : `Kls ${lastMetaInfo.tingkat}`}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {unsavedDrafts.length} belum masuk Bank Soal · {savedCount} sudah tersimpan
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      id="btn-ai-add-selected"
                      type="button"
                      disabled={
                        savingBulk ||
                        selectedUnsavedIds.length === 0 ||
                        (hasCustomUnsaved && !saveTargetMapelId)
                      }
                      onClick={() =>
                        handleBulkAddToBank(
                          drafts.filter((d) => selectedUnsavedIds.includes(d.tempId)),
                          `${selectedUnsavedIds.length} Soal Terpilih`
                        )
                      }
                      className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold px-3.5 py-2 rounded-xl text-xs transition cursor-pointer whitespace-nowrap"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>Tambahkan Terpilih ({selectedUnsavedIds.length})</span>
                    </button>

                    <button
                      id="btn-ai-add-all"
                      type="button"
                      disabled={
                        savingBulk ||
                        unsavedDrafts.length === 0 ||
                        (hasCustomUnsaved && !saveTargetMapelId)
                      }
                      onClick={() => handleBulkAddToBank(unsavedDrafts, 'Semua Soal')}
                      className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold px-3.5 py-2 rounded-xl text-xs transition cursor-pointer whitespace-nowrap"
                    >
                      {savingBulk ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Layers className="w-3.5 h-3.5" />
                      )}
                      <span>Tambahkan Semua ({unsavedDrafts.length})</span>
                    </button>
                  </div>
                </div>

                {hasCustomUnsaved && (
                  <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <span className="text-[11px] font-bold text-blue-900">
                      Target Mapel Bank Soal untuk draf Custom:
                    </span>
                    {mapelList.length === 0 ? (
                      <span className="text-[11px] font-semibold text-red-700">
                        Belum ada Mata Pelajaran di Bank Soal. Buat mapel terlebih dahulu sebelum menyimpan.
                      </span>
                    ) : (
                      <select
                        id="ai-save-target-mapel"
                        value={saveTargetMapelId}
                        onChange={(e) => setSaveTargetMapelId(e.target.value)}
                        className="px-3 py-1.5 rounded-lg border border-blue-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600"
                      >
                        {mapelList.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.nama} — Kelas {m.tingkat}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {unsavedDrafts.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={toggleSelectAllUnsaved}
                      className="flex items-center gap-2 font-semibold text-slate-700 hover:text-blue-700 cursor-pointer"
                    >
                      {selectedUnsavedIds.length === unsavedDrafts.length ? (
                        <CheckSquare className="w-4 h-4 text-blue-600" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400" />
                      )}
                      <span>
                        {selectedUnsavedIds.length === unsavedDrafts.length
                          ? 'Batalkan Pilih Semua'
                          : `Pilih Semua Draf (${unsavedDrafts.length})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDrafts([]);
                        setSelectedIds([]);
                      }}
                      className="text-slate-400 hover:text-red-600 font-semibold cursor-pointer"
                    >
                      Bersihkan Daftar
                    </button>
                  </div>
                )}
              </div>

              {/* Generated Question Cards */}
              <div className="space-y-4">
                {drafts.map((draft, idx) => {
                  const isSelected = selectedIds.includes(draft.tempId);
                  const diffMeta = getDiffMeta(draft.tingkatKesulitan);
                  const isEditing = editingDraft?.tempId === draft.tempId;
                  const showPembahasan = !!expandedPembahasan[draft.tempId];

                  return (
                    <div
                      key={draft.tempId}
                      className={`bg-white rounded-2xl border transition overflow-hidden shadow-xs ${
                        draft.saved
                          ? 'border-emerald-300 bg-emerald-50/15'
                          : isSelected
                            ? 'border-blue-400 ring-2 ring-blue-500/10'
                            : 'border-slate-200'
                      }`}
                    >
                      {/* Card Header */}
                      <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={draft.saved}
                            onClick={() => toggleSelectOne(draft.tempId)}
                            className={`flex items-center justify-center p-0.5 rounded transition ${
                              draft.saved ? 'cursor-default opacity-50' : 'cursor-pointer hover:bg-slate-200'
                            }`}
                            title={draft.saved ? 'Sudah tersimpan di Bank Soal' : 'Pilih soal ini'}
                          >
                            {draft.saved ? (
                              <CheckCircle className="w-4 h-4 text-emerald-600" />
                            ) : isSelected ? (
                              <CheckSquare className="w-4 h-4 text-blue-600" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400" />
                            )}
                          </button>

                          <span className="text-xs font-black text-slate-800 bg-white border border-slate-200 px-2 py-0.5 rounded-md tabular-nums">
                            Draf #{idx + 1}
                          </span>

                          <span className="text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-md">
                            {getTipeLabel(draft.tipe)}
                          </span>

                          <span className={`text-[11px] font-bold border px-2 py-0.5 rounded-md ${diffMeta.badgeClass}`}>
                            {diffMeta.label}
                          </span>

                          {draft.taksonomi && (
                            <span className="text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-md">
                              {draft.taksonomi}
                            </span>
                          )}

                          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                            Bobot {draft.bobot}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {draft.saved ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-lg">
                              <CheckCircle className="w-3.5 h-3.5" />
                              Tersimpan (No. {draft.noUrut})
                            </span>
                          ) : (
                            <>
                              {!isEditing && (
                                <button
                                  type="button"
                                  onClick={() => setEditingDraft({ ...draft })}
                                  className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                                  title="Edit draf soal"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDiscardDraft(draft.tempId)}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                                title="Hapus dari draf"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={savingSingleId === draft.tempId || savingBulk}
                                onClick={() => handleAddSingleToBank(draft)}
                                className="flex items-center gap-1 bg-slate-900 hover:bg-blue-600 disabled:bg-slate-400 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] transition cursor-pointer whitespace-nowrap"
                              >
                                {savingSingleId === draft.tempId ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Plus className="w-3.5 h-3.5" />
                                )}
                                <span>Tambah ke Bank Soal</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Card Body: Inline Edit or Structured Read View */}
                      <div className="p-5 space-y-4">
                        {isEditing && editingDraft ? (
                          <div className="space-y-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                              <div className="sm:col-span-3">
                                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                                  Pertanyaan
                                </label>
                                <textarea
                                  rows={3}
                                  value={editingDraft.pertanyaan}
                                  onChange={(e) =>
                                    setEditingDraft({ ...editingDraft, pertanyaan: e.target.value })
                                  }
                                  className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:border-blue-600"
                                />
                              </div>
                              <div>
                                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                                  Bobot
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={100}
                                  value={editingDraft.bobot}
                                  onChange={(e) =>
                                    setEditingDraft({
                                      ...editingDraft,
                                      bobot: Math.max(1, Number(e.target.value) || 1)
                                    })
                                  }
                                  className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
                                />
                              </div>
                            </div>

                            {editingDraft.tipe === 'pg' && editingDraft.opsiPG && (
                              <div className="space-y-2">
                                <span className="text-[11px] font-bold text-slate-600 uppercase block">
                                  Opsi &amp; Kunci Jawaban (Klik radio untuk kunci)
                                </span>
                                {editingDraft.opsiPG.map((opt, oIdx) => {
                                  const isKey = editingDraft.kunciJawaban === opt && opt.trim() !== '';
                                  return (
                                    <div key={oIdx} className="flex items-center gap-2">
                                      <input
                                        type="radio"
                                        name={`edit-pg-${editingDraft.tempId}`}
                                        checked={isKey}
                                        onChange={() =>
                                          setEditingDraft({ ...editingDraft, kunciJawaban: opt })
                                        }
                                        className="w-4 h-4 text-blue-600"
                                      />
                                      <span className="text-xs font-bold text-slate-500 w-5">
                                        {String.fromCharCode(65 + oIdx)}.
                                      </span>
                                      <input
                                        type="text"
                                        value={opt}
                                        onChange={(e) => {
                                          const nextOpts = [...(editingDraft.opsiPG || [])];
                                          const oldVal = nextOpts[oIdx];
                                          nextOpts[oIdx] = e.target.value;
                                          setEditingDraft({
                                            ...editingDraft,
                                            opsiPG: nextOpts,
                                            kunciJawaban:
                                              editingDraft.kunciJawaban === oldVal
                                                ? e.target.value
                                                : editingDraft.kunciJawaban
                                          });
                                        }}
                                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {editingDraft.tipe === 'pg_kompleks' && editingDraft.opsiPGKompleks && (
                              <div className="space-y-2">
                                <span className="text-[11px] font-bold text-slate-600 uppercase block">
                                  Opsi &amp; Kunci Jawaban Ganda
                                </span>
                                {editingDraft.opsiPGKompleks.map((opt, oIdx) => {
                                  const keyArr: string[] = Array.isArray(editingDraft.kunciJawaban)
                                    ? editingDraft.kunciJawaban
                                    : [];
                                  const checked = keyArr.includes(opt);
                                  return (
                                    <div key={oIdx} className="flex items-center gap-2">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          const nextKeys = checked
                                            ? keyArr.filter((k) => k !== opt)
                                            : [...keyArr, opt];
                                          setEditingDraft({ ...editingDraft, kunciJawaban: nextKeys });
                                        }}
                                        className="w-4 h-4 text-blue-600"
                                      />
                                      <span className="text-xs font-bold text-slate-500 w-5">
                                        {String.fromCharCode(65 + oIdx)}.
                                      </span>
                                      <input
                                        type="text"
                                        value={opt}
                                        onChange={(e) => {
                                          const nextOpts = [...(editingDraft.opsiPGKompleks || [])];
                                          const oldVal = nextOpts[oIdx];
                                          nextOpts[oIdx] = e.target.value;
                                          const nextKeys = keyArr.map((k) =>
                                            k === oldVal ? e.target.value : k
                                          );
                                          setEditingDraft({
                                            ...editingDraft,
                                            opsiPGKompleks: nextOpts,
                                            kunciJawaban: nextKeys
                                          });
                                        }}
                                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {editingDraft.tipe === 'pg_kategori' && editingDraft.opsiPGKategori && (
                              <div className="space-y-2">
                                <span className="text-[11px] font-bold text-slate-600 uppercase block">
                                  Pernyataan &amp; Kunci Benar/Salah
                                </span>
                                {editingDraft.opsiPGKategori.map((item, sIdx) => {
                                  const curKey =
                                    editingDraft.kunciJawaban?.[item.id] === 'Salah' ? 'Salah' : 'Benar';
                                  return (
                                    <div key={item.id} className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        value={item.pernyataan}
                                        onChange={(e) => {
                                          const nextList = [...(editingDraft.opsiPGKategori || [])];
                                          nextList[sIdx] = { ...item, pernyataan: e.target.value };
                                          setEditingDraft({ ...editingDraft, opsiPGKategori: nextList });
                                        }}
                                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                                      />
                                      <select
                                        value={curKey}
                                        onChange={(e) =>
                                          setEditingDraft({
                                            ...editingDraft,
                                            kunciJawaban: {
                                              ...(editingDraft.kunciJawaban || {}),
                                              [item.id]: e.target.value === 'Salah' ? 'Salah' : 'Benar'
                                            }
                                          })
                                        }
                                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700"
                                      >
                                        <option value="Benar">Benar</option>
                                        <option value="Salah">Salah</option>
                                      </select>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {editingDraft.tipe === 'menjodohkan' && editingDraft.opsiMenjodohkan && (
                              <div className="space-y-2">
                                <span className="text-[11px] font-bold text-slate-600 uppercase block">
                                  Pasangan Kiri ⇄ Jawaban Kanan
                                </span>
                                {editingDraft.opsiMenjodohkan.kiri.map((kText, kIdx) => {
                                  const curRight = editingDraft.kunciJawaban?.[kText] || '';
                                  return (
                                    <div key={kIdx} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      <input
                                        type="text"
                                        value={kText}
                                        onChange={(e) => {
                                          const nextKiri = [...(editingDraft.opsiMenjodohkan?.kiri || [])];
                                          const oldK = nextKiri[kIdx];
                                          nextKiri[kIdx] = e.target.value;
                                          const nextMap = { ...(editingDraft.kunciJawaban || {}) };
                                          if (oldK !== e.target.value) {
                                            nextMap[e.target.value] = nextMap[oldK] || '';
                                            delete nextMap[oldK];
                                          }
                                          setEditingDraft({
                                            ...editingDraft,
                                            opsiMenjodohkan: {
                                              ...(editingDraft.opsiMenjodohkan || { kiri: [], kanan: [] }),
                                              kiri: nextKiri
                                            },
                                            kunciJawaban: nextMap
                                          });
                                        }}
                                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                                      />
                                      <select
                                        value={curRight}
                                        onChange={(e) =>
                                          setEditingDraft({
                                            ...editingDraft,
                                            kunciJawaban: {
                                              ...(editingDraft.kunciJawaban || {}),
                                              [kText]: e.target.value
                                            }
                                          })
                                        }
                                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-blue-800"
                                      >
                                        <option value="">Pilih pasangan kanan...</option>
                                         {editingDraft.opsiMenjodohkan.kanan.map((rOpt, rIdx) => (
                                          <option key={rIdx} value={rOpt}>
                                            {String.fromCharCode(65 + rIdx)}. {toPlainReadableMath(rOpt)}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {editingDraft.tipe === 'essay' && (
                              <div>
                                <label className="text-[11px] font-bold text-slate-600 uppercase block mb-1">
                                  Kata Kunci Penilaian Esai
                                </label>
                                <input
                                  type="text"
                                  value={String(editingDraft.kunciJawaban || '')}
                                  onChange={(e) =>
                                    setEditingDraft({ ...editingDraft, kunciJawaban: e.target.value })
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                                />
                              </div>
                            )}

                            <div className="flex justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setEditingDraft(null)}
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                Batal
                              </button>
                              <button
                                type="button"
                                onClick={handleSaveInlineEdit}
                                className="flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                              >
                                <Save className="w-3.5 h-3.5" />
                                Simpan Edit
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <MathContent
                              text={draft.pertanyaan}
                              allowHtml={true}
                              preserveNewlines={true}
                              className="text-sm font-medium text-slate-900"
                            />

                            {/* PG */}
                            {draft.tipe === 'pg' && draft.opsiPG && (
                              <div className="grid grid-cols-1 gap-2">
                                {draft.opsiPG.map((opt, oIdx) => {
                                  const isKey = draft.kunciJawaban === opt;
                                  return (
                                    <div
                                      key={oIdx}
                                      className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                                        isKey
                                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-semibold'
                                          : 'bg-slate-50/60 border-slate-200 text-slate-700'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                        <span
                                          className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold text-[11px] shrink-0 ${
                                            isKey
                                              ? 'bg-emerald-600 text-white'
                                              : 'bg-white border border-slate-200 text-slate-600'
                                          }`}
                                        >
                                          {String.fromCharCode(65 + oIdx)}
                                        </span>
                                        <MathContent text={opt} inline allowHtml={false} className="flex-1" />
                                      </div>
                                      {isKey && (
                                        <span className="text-[10px] font-bold uppercase text-emerald-700 shrink-0">
                                          Kunci
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* PG Kompleks */}
                            {draft.tipe === 'pg_kompleks' && draft.opsiPGKompleks && (
                              <div className="grid grid-cols-1 gap-2">
                                {draft.opsiPGKompleks.map((opt, oIdx) => {
                                  const isKey =
                                    Array.isArray(draft.kunciJawaban) &&
                                    draft.kunciJawaban.includes(opt);
                                  return (
                                    <div
                                      key={oIdx}
                                      className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                                        isKey
                                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-semibold'
                                          : 'bg-slate-50/60 border-slate-200 text-slate-700'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                        <span
                                          className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold text-[11px] shrink-0 ${
                                            isKey
                                              ? 'bg-emerald-600 text-white'
                                              : 'bg-white border border-slate-200 text-slate-600'
                                          }`}
                                        >
                                          {String.fromCharCode(65 + oIdx)}
                                        </span>
                                        <MathContent text={opt} inline allowHtml={false} className="flex-1" />
                                      </div>
                                      {isKey && (
                                        <span className="text-[10px] font-bold uppercase text-emerald-700 shrink-0">
                                          Benar
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* PG Kategori */}
                            {draft.tipe === 'pg_kategori' && draft.opsiPGKategori && (
                              <div className="border border-slate-200 rounded-xl overflow-hidden">
                                <table className="w-full text-xs">
                                  <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase">
                                    <tr>
                                      <th className="px-3 py-2 text-left font-bold">Pernyataan</th>
                                      <th className="px-3 py-2 text-right font-bold w-24">Kunci</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {draft.opsiPGKategori.map((st) => {
                                      const val = draft.kunciJawaban?.[st.id] || 'Benar';
                                      return (
                                        <tr key={st.id}>
                                          <td className="px-3 py-2 text-slate-800">
                                            <MathContent text={st.pernyataan} inline allowHtml={false} />
                                          </td>
                                          <td className="px-3 py-2 text-right">
                                            <span
                                              className={`inline-block px-2 py-0.5 rounded-md font-bold text-[11px] ${
                                                val === 'Benar'
                                                  ? 'bg-emerald-100 text-emerald-800'
                                                  : 'bg-rose-100 text-rose-800'
                                              }`}
                                            >
                                              {val}
                                            </span>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {/* Menjodohkan */}
                            {draft.tipe === 'menjodohkan' && draft.opsiMenjodohkan && (
                              <div className="space-y-3">
                                <div className="space-y-1.5">
                                  {draft.opsiMenjodohkan.kiri.map((kStr, kIdx) => {
                                    const rightAnswer = draft.kunciJawaban?.[kStr] || '';
                                    const rIdx = draft.opsiMenjodohkan!.kanan.indexOf(rightAnswer);
                                    return (
                                      <div
                                        key={kIdx}
                                        className="flex flex-col sm:flex-row sm:items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs"
                                      >
                                        <div className="flex-1 font-medium text-slate-800 flex items-center gap-1.5 min-w-0">
                                          <span className="shrink-0">{kIdx + 1}.</span>
                                          <MathContent text={kStr} inline allowHtml={false} className="flex-1" />
                                        </div>
                                        <span className="text-slate-400 font-bold hidden sm:inline shrink-0">⇄</span>
                                        <div className="flex-1 bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 min-w-0">
                                          {rIdx >= 0 && <span className="shrink-0">{String.fromCharCode(65 + rIdx)}.</span>}
                                          <MathContent
                                            text={rightAnswer || 'Belum ditentukan'}
                                            inline
                                            allowHtml={false}
                                            className="flex-1"
                                          />
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                                <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1">
                                  <span className="font-bold text-slate-700 block">
                                    Bank Opsi Kanan ({draft.opsiMenjodohkan.kanan.length}):
                                  </span>
                                  <div className="flex flex-wrap gap-2">
                                    {draft.opsiMenjodohkan.kanan.map((opt, rIdx) => (
                                      <span
                                        key={rIdx}
                                        className="inline-flex items-center gap-1 bg-white border border-slate-200 px-2 py-1 rounded-md text-slate-700"
                                      >
                                        <strong>{String.fromCharCode(65 + rIdx)}.</strong>
                                        <MathContent text={opt} inline allowHtml={false} />
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Essay */}
                            {draft.tipe === 'essay' && (
                              <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
                                <div>
                                  <span className="text-[11px] font-bold text-slate-500 uppercase block">
                                    Kata Kunci Penilaian
                                  </span>
                                  <MathContent
                                    text={String(draft.kunciJawaban || '-')}
                                    allowHtml={false}
                                    className="font-semibold text-slate-800"
                                  />
                                </div>
                                {draft.rubrikSingkat && (
                                  <div className="pt-1.5 border-t border-slate-200">
                                    <span className="text-[11px] font-bold text-slate-500 uppercase block">
                                      Rubrik Singkat
                                    </span>
                                    <MathContent
                                      text={draft.rubrikSingkat}
                                      allowHtml={false}
                                      preserveNewlines={true}
                                      className="text-slate-700"
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        )}

                        {/* Collapsible Pembahasan AI */}
                        {draft.pembahasan && (
                          <div className="border border-blue-100 bg-blue-50/50 rounded-xl overflow-hidden">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPembahasan((prev) => ({
                                  ...prev,
                                  [draft.tempId]: !prev[draft.tempId]
                                }))
                              }
                              className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-bold text-blue-900 hover:bg-blue-50 cursor-pointer"
                            >
                              <span className="flex items-center gap-1.5">
                                <FileText className="w-3.5 h-3.5 text-blue-600" />
                                Pembahasan &amp; Kunci Ideal AI
                              </span>
                              {showPembahasan ? (
                                <ChevronUp className="w-3.5 h-3.5 text-blue-600" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-blue-600" />
                              )}
                            </button>
                            {showPembahasan && (
                              <div className="px-3.5 pb-3 text-xs text-slate-700">
                                <MathContent
                                  text={draft.pembahasan}
                                  allowHtml={true}
                                  preserveNewlines={true}
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
