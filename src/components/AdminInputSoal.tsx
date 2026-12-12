/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { MataPelajaran, Soal, TipeSoal, OpsiPGKategoriItem, TingkatKelas } from '../types';
import { apiFetch } from '../utils/api';
import { buildTingkatOptions, fetchMasterTingkat, getCachedTingkatList, subscribeTingkatUpdates } from '../utils/tingkat';
import { downloadTemplateSoalExcel, parseSoalExcelFile, ParsedSoalImportResult } from '../utils/soalExcel';
import { extractImageFromClipboardEvent } from '../utils/clipboardImage';
import { MathContent } from './MathContent';
import { ActiveMathTarget, FormulaBuilderModal, MathQuickBar, insertLatexIntoTarget } from './MathEditorHelper';
import { BookOpen, Upload, Eye, Save, Sparkles, Plus, Trash2, Download, FileSpreadsheet, AlertTriangle, X, CheckCircle } from 'lucide-react';

const LAST_SAVED_MAPEL_STORAGE_KEY = 'cbt_last_saved_soal_mapel_id';

interface AdminInputSoalProps {
  onShowNotification: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const AdminInputSoal: React.FC<AdminInputSoalProps> = ({ onShowNotification }) => {
  const [mapelList, setMapelList] = useState<MataPelajaran[]>([]);
  const [tingkatList, setTingkatList] = useState<TingkatKelas[]>(() => getCachedTingkatList());
  const [loading, setLoading] = useState(false);

  // Persistent inputs (do not reset on successful save)
  const [selectedMapelId, setSelectedMapelId] = useState<string>('');
  const [selectedTingkat, setSelectedTingkat] = useState<string>('10');

  useEffect(() => {
    fetchMasterTingkat().then(setTingkatList);
    return subscribeTingkatUpdates(setTingkatList);
  }, []);

  const tingkatOptions = React.useMemo(
    () => buildTingkatOptions(tingkatList, [selectedTingkat], false),
    [tingkatList, selectedTingkat]
  );

  // Question specifications
  const [noUrut, setNoUrut] = useState<number>(1);
  const [tipeSoal, setTipeSoal] = useState<TipeSoal>('pg');
  const [pertanyaan, setPertanyaan] = useState('');
  const [bobot, setBobot] = useState(2);
  const [imageBase64, setImageBase64] = useState<string>('');

  // 1. PG State (5 options)
  const [opsiPG, setOpsiPG] = useState<string[]>(['', '', '', '', '']);
  const [kunciPG, setKunciPG] = useState<string>('');

  // 2. Essay State (key phrases)
  const [kunciEssay, setKunciEssay] = useState<string>('');

  // 3. Menjodohkan State (Separate Left Statements, Right Options A/B/C..., and Explicit Key Mapping)
  const [matchKiri, setMatchKiri] = useState<string[]>(['', '', '']);
  const [matchKanan, setMatchKanan] = useState<string[]>(['', '', '', '']);
  const [matchKunci, setMatchKunci] = useState<Record<number, number>>({ 0: 0, 1: 1, 2: 2 });
  const [importReport, setImportReport] = useState<{
    parsed: ParsedSoalImportResult;
    insertedCount?: number;
  } | null>(null);

  // 4. PG Kompleks State (Multiple checkboxes)
  const [opsiPGKompleks, setOpsiPGKompleks] = useState<string[]>(['', '', '', '']);
  const [kunciKompleks, setKunciKompleks] = useState<Record<number, boolean>>({});

  // 5. PG Kategori (Benar/Salah) State
  const [opsiPGKategori, setOpsiPGKategori] = useState<OpsiPGKategoriItem[]>([
    { id: 'S1', pernyataan: '' },
    { id: 'S2', pernyataan: '' },
    { id: 'S3', pernyataan: '' }
  ]);
  const [kunciPGKategori, setKunciPGKategori] = useState<Record<string, 'Benar' | 'Salah'>>({
    S1: 'Benar',
    S2: 'Salah',
    S3: 'Benar'
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const excelUploadRef = useRef<HTMLInputElement>(null);

  // Active Math insertion target & Visual Formula Builder state
  const [activeField, setActiveField] = useState<{
    kind: 'pertanyaan' | 'pg' | 'pg_kompleks' | 'pg_kategori' | 'match_kiri' | 'match_kanan' | 'essay';
    idx?: number;
    elId: string;
    label: string;
  }>({
    kind: 'pertanyaan',
    elId: 'pertanyaan-textarea',
    label: 'Pertanyaan'
  });
  const [formulaModalOpen, setFormulaModalOpen] = useState(false);

  const handleQuickExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    try {
      const parsed = await parseSoalExcelFile(file, mapelList, selectedMapelId);
      if (parsed.items.length === 0) {
        setImportReport({ parsed });
        onShowNotification(
          'error',
          parsed.issues[0]
            ? `Impor gagal (${parsed.issues[0].sheet} baris ${parsed.issues[0].row}): ${parsed.issues[0].reason}`
            : 'Tidak ada baris soal valid ditemukan dalam file Excel.'
        );
        return;
      }
      const res = await apiFetch('/api/admin/soal/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: parsed.items })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const lastSavedId = parsed.items[parsed.items.length - 1]?.mapelId || selectedMapelId;
        if (lastSavedId) {
          try {
            localStorage.setItem(LAST_SAVED_MAPEL_STORAGE_KEY, lastSavedId);
          } catch {
            // Ignore localStorage unavailability
          }
        }
        if (parsed.issues.length > 0) {
          setImportReport({ parsed, insertedCount: data.insertedCount });
          onShowNotification(
            'info',
            `${data.insertedCount} soal berhasil diimpor, namun ${parsed.issues.length} baris dilewati. Lihat rincian alasan & solusi.`
          );
        } else {
          onShowNotification('success', `${data.insertedCount} soal dari file Excel berhasil diimpor ke bank soal!`);
        }
        if (selectedMapelId) fetchNextNoUrut(selectedMapelId);
      } else {
        onShowNotification('error', data.error || 'Gagal mengimpor file soal Excel.');
      }
    } catch {
      onShowNotification('error', 'Format file Excel tidak dikenali atau rusak. Gunakan Templat Excel (.xlsx) resmi.');
    } finally {
      setLoading(false);
      if (excelUploadRef.current) excelUploadRef.current.value = '';
    }
  };

  const fetchNextNoUrut = async (mapelId: string) => {
    if (!mapelId) return;
    try {
      const res = await apiFetch(`/api/admin/soal?mapelId=${encodeURIComponent(mapelId)}`);
      if (res.ok) {
        const list: Soal[] = await res.json();
        const maxNo = list.reduce((max, item) => Math.max(max, Number(item.noUrut) || 0), 0);
        setNoUrut(maxNo + 1);
      }
    } catch {
      // Ignore silent auto-numbering error
    }
  };

  useEffect(() => {
    const fetchMapel = async () => {
      try {
        const res = await apiFetch('/api/admin/mapel');
        const data: MataPelajaran[] = await res.json();
        setMapelList(data);
        if (data.length > 0) {
          let lastSavedMapelId = '';
          try {
            lastSavedMapelId = localStorage.getItem(LAST_SAVED_MAPEL_STORAGE_KEY) || '';
          } catch {
            lastSavedMapelId = '';
          }
          const preferredMapel =
            (lastSavedMapelId && data.find((m) => m.id === lastSavedMapelId)) || data[0];
          setSelectedMapelId(preferredMapel.id);
          setSelectedTingkat(preferredMapel.tingkat);
          fetchNextNoUrut(preferredMapel.id);
        }
      } catch {
        onShowNotification('error', 'Gagal memuat mata pelajaran');
      }
    };
    fetchMapel();
  }, []);

  // Update selectedTingkat & next question number automatically when mapel is selected
  const handleMapelChange = (id: string) => {
    setSelectedMapelId(id);
    const mapel = mapelList.find((m) => m.id === id);
    if (mapel) {
      setSelectedTingkat(mapel.tingkat);
    }
    fetchNextNoUrut(id);
  };

  // Convert uploaded image to Base64
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      onShowNotification('error', 'Gambar terlalu besar! Maksimal ukuran file adalah 2 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageBase64(reader.result);
        onShowNotification('success', 'Gambar berhasil diunggah.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveImage = () => {
    setImageBase64('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClipboardPaste = async (e: React.ClipboardEvent) => {
    const res = await extractImageFromClipboardEvent(e);
    if (!res.handled) return;
    if (res.dataUrl) {
      setImageBase64(res.dataUrl);
      onShowNotification('success', 'Gambar berhasil ditempel dari clipboard!');
    } else if (res.error) {
      onShowNotification('error', res.error);
    }
  };

  // PG option helper (keeps selected key synced when option text changes)
  const handlePGOptionChange = (idx: number, val: string) => {
    const oldVal = opsiPG[idx];
    const updated = [...opsiPG];
    updated[idx] = val;
    setOpsiPG(updated);
    if (oldVal !== '' && kunciPG === oldVal) {
      setKunciPG(val);
    }
  };

  // Complex PG option helper
  const handlePGKOptionChange = (idx: number, val: string) => {
    const updated = [...opsiPGKompleks];
    updated[idx] = val;
    setOpsiPGKompleks(updated);
  };

  const toggleKunciKompleks = (idx: number) => {
    setKunciKompleks((prev) => ({
      ...prev,
      [idx]: !prev[idx]
    }));
  };

  // PG Kategori (Benar/Salah) helpers
  const handlePGKategoriTextChange = (idx: number, val: string) => {
    setOpsiPGKategori((prev) => {
      const updated = [...prev];
      updated[idx] = { ...updated[idx], pernyataan: val };
      return updated;
    });
  };

  const handlePGKategoriKeyChange = (id: string, val: 'Benar' | 'Salah') => {
    setKunciPGKategori((prev) => ({ ...prev, [id]: val }));
  };

  const addPGKategoriRow = () => {
    setOpsiPGKategori((prev) => {
      const nextIdx = prev.length + 1;
      const nextId = `S${nextIdx}`;
      setKunciPGKategori((kPrev) => ({ ...kPrev, [nextId]: 'Benar' }));
      return [...prev, { id: nextId, pernyataan: '' }];
    });
  };

  const removePGKategoriRow = (idx: number) => {
    if (opsiPGKategori.length <= 2) {
      onShowNotification('error', 'PG Kategori minimal memiliki 2 pernyataan!');
      return;
    }
    const oldList = opsiPGKategori.filter((_, i) => i !== idx);
    const reindexed: OpsiPGKategoriItem[] = [];
    const newKeys: Record<string, 'Benar' | 'Salah'> = {};
    oldList.forEach((item, i) => {
      const newId = `S${i + 1}`;
      reindexed.push({ id: newId, pernyataan: item.pernyataan });
      newKeys[newId] = kunciPGKategori[item.id] === 'Salah' ? 'Salah' : 'Benar';
    });
    setOpsiPGKategori(reindexed);
    setKunciPGKategori(newKeys);
  };

  // Matching options & explicit keys helpers
  const handleMatchKiriChange = (idx: number, val: string) => {
    setMatchKiri((prev) => prev.map((item, i) => (i === idx ? val : item)));
  };

  const handleMatchKananChange = (idx: number, val: string) => {
    setMatchKanan((prev) => prev.map((item, i) => (i === idx ? val : item)));
  };

  const handleMatchKeyChange = (kiriIdx: number, kananIdx: number) => {
    setMatchKunci((prev) => ({ ...prev, [kiriIdx]: kananIdx }));
  };

  const addMatchKiri = () => {
    setMatchKiri((prev) => {
      const nextIdx = prev.length;
      setMatchKunci((kPrev) => ({ ...kPrev, [nextIdx]: -1 }));
      return [...prev, ''];
    });
  };

  const removeMatchKiri = (idx: number) => {
    if (matchKiri.length <= 2) {
      onShowNotification('error', 'Minimal harus terdapat 2 pernyataan di kolom kiri!');
      return;
    }
    setMatchKiri((prev) => prev.filter((_, i) => i !== idx));
    setMatchKunci((prev) => {
      const next: Record<number, number> = {};
      let nIdx = 0;
      for (let i = 0; i < matchKiri.length; i++) {
        if (i === idx) continue;
        next[nIdx] = prev[i] ?? -1;
        nIdx++;
      }
      return next;
    });
  };

  const addMatchKanan = () => {
    setMatchKanan((prev) => [...prev, '']);
  };

  const removeMatchKanan = (idx: number) => {
    if (matchKanan.length <= 2) {
      onShowNotification('error', 'Minimal harus terdapat 2 pilihan jawaban di kolom kanan!');
      return;
    }
    setMatchKanan((prev) => prev.filter((_, i) => i !== idx));
    setMatchKunci((prev) => {
      const next: Record<number, number> = {};
      Object.entries(prev).forEach(([kStr, rVal]) => {
        const kIdx = Number(kStr);
        const rNum = Number(rVal);
        if (rNum === idx) next[kIdx] = -1;
        else if (rNum > idx) next[kIdx] = rNum - 1;
        else next[kIdx] = rNum;
      });
      return next;
    });
  };

  const resetFormValuesOnly = (incrementNo = false) => {
    setPertanyaan('');
    setBobot(2);
    setImageBase64('');
    setOpsiPG(['', '', '', '', '']);
    setKunciPG('');
    setKunciEssay('');
    setMatchKiri(['', '', '']);
    setMatchKanan(['', '', '', '']);
    setMatchKunci({ 0: 0, 1: 1, 2: 2 });
    setOpsiPGKompleks(['', '', '', '']);
    setKunciKompleks({});
    setOpsiPGKategori([
      { id: 'S1', pernyataan: '' },
      { id: 'S2', pernyataan: '' },
      { id: 'S3', pernyataan: '' }
    ]);
    setKunciPGKategori({ S1: 'Benar', S2: 'Salah', S3: 'Benar' });
    if (incrementNo) {
      setNoUrut((prev) => (Number(prev) || 0) + 1);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSaveQuestion = async () => {
    if (!selectedMapelId) {
      onShowNotification('error', 'Silakan pilih Mata Pelajaran terlebih dahulu!');
      return;
    }
    if (!pertanyaan.trim()) {
      onShowNotification('error', 'Teks pertanyaan tidak boleh kosong!');
      return;
    }

    let kunciJawaban: any = null;
    let finalOpsiPG: string[] | undefined = undefined;
    let finalOpsiPGKompleks: string[] | undefined = undefined;
    let finalOpsiPGKategori: OpsiPGKategoriItem[] | undefined = undefined;
    let finalOpsiMenjodohkan: any = undefined;

    if (tipeSoal === 'pg') {
      if (opsiPG.some((o) => !o.trim())) {
        onShowNotification('error', 'Harap isi kelima pilihan jawaban untuk Pilihan Ganda!');
        return;
      }
      if (!kunciPG) {
        onShowNotification('error', 'Harap tentukan satu opsi sebagai Kunci Jawaban!');
        return;
      }
      finalOpsiPG = opsiPG.map((o) => o.trim());
      kunciJawaban = kunciPG;
    } else if (tipeSoal === 'essay') {
      if (!kunciEssay.trim()) {
        onShowNotification('error', 'Harap isi kriteria kunci jawaban / kata kunci esai!');
        return;
      }
      kunciJawaban = kunciEssay.trim();
    } else if (tipeSoal === 'pg_kompleks') {
      if (opsiPGKompleks.some((o) => !o.trim())) {
        onShowNotification('error', 'Harap isi semua opsi pilihan ganda kompleks!');
        return;
      }
      const selectedAnswers = opsiPGKompleks.filter((_, idx) => kunciKompleks[idx]).map((o) => o.trim());
      if (selectedAnswers.length === 0) {
        onShowNotification('error', 'Pilih minimal satu jawaban benar untuk Pilihan Ganda Kompleks!');
        return;
      }
      finalOpsiPGKompleks = opsiPGKompleks.map((o) => o.trim());
      kunciJawaban = selectedAnswers;
    } else if (tipeSoal === 'pg_kategori') {
      if (opsiPGKategori.some((item) => !item.pernyataan.trim())) {
        onShowNotification('error', 'Harap isi semua teks pernyataan pada PG Kategori (Benar/Salah)!');
        return;
      }
      finalOpsiPGKategori = opsiPGKategori.map((item, idx) => ({
        id: item.id || `S${idx + 1}`,
        pernyataan: item.pernyataan.trim()
      }));
      const keyObj: Record<string, 'Benar' | 'Salah'> = {};
      finalOpsiPGKategori.forEach((item) => {
        keyObj[item.id] = kunciPGKategori[item.id] === 'Salah' ? 'Salah' : 'Benar';
      });
      kunciJawaban = keyObj;
    } else if (tipeSoal === 'menjodohkan') {
      const cleanKiri = matchKiri.map((k) => k.trim());
      const cleanKanan = matchKanan.map((r) => r.trim());
      if (cleanKiri.length < 2 || cleanKiri.some((k) => !k)) {
        onShowNotification('error', 'Harap isi minimal 2 pernyataan di kolom kiri Menjodohkan (tanpa baris kosong)!');
        return;
      }
      if (cleanKanan.length < 2 || cleanKanan.some((r) => !r)) {
        onShowNotification('error', 'Harap isi semua pilihan jawaban di kolom kanan Menjodohkan (minimal 2 opsi)!');
        return;
      }

      const keyMap: Record<string, string> = {};
      for (let i = 0; i < cleanKiri.length; i++) {
        const chosenRightIdx = matchKunci[i];
        if (chosenRightIdx === undefined || chosenRightIdx < 0 || !cleanKanan[chosenRightIdx]) {
          onShowNotification('error', `Harap pilih Kunci Jawaban untuk Pernyataan Kiri ${i + 1}!`);
          return;
        }
        keyMap[cleanKiri[i]] = cleanKanan[chosenRightIdx];
      }

      finalOpsiMenjodohkan = {
        kiri: cleanKiri,
        kanan: cleanKanan
      };
      kunciJawaban = keyMap;
    }

    const payload: Soal = {
      id: '',
      noUrut: Number(noUrut) > 0 ? Number(noUrut) : 1,
      mapelId: selectedMapelId,
      tingkat: selectedTingkat,
      tipe: tipeSoal,
      pertanyaan: pertanyaan.trim(),
      opsiPG: finalOpsiPG,
      opsiPGKompleks: finalOpsiPGKompleks,
      opsiPGKategori: finalOpsiPGKategori,
      opsiMenjodohkan: finalOpsiMenjodohkan,
      kunciJawaban,
      bobot: Number(bobot) || 1,
      image: imageBase64 || undefined
    };

    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/soal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        try {
          localStorage.setItem(LAST_SAVED_MAPEL_STORAGE_KEY, selectedMapelId);
        } catch {
          // Ignore localStorage unavailability
        }
        onShowNotification('success', `Soal No. ${payload.noUrut} berhasil disimpan ke Bank Soal!`);
        resetFormValuesOnly(true);
      } else {
        const err = await res.json().catch(() => ({}));
        onShowNotification('error', err.error || 'Gagal menyimpan soal.');
      }
    } catch {
      onShowNotification('error', 'Terjadi kesalahan jaringan.');
    } finally {
      setLoading(false);
    }
  };

  const resolveActiveMathTarget = (): ActiveMathTarget => {
    const idx = activeField.idx ?? 0;
    const getElement = () =>
      document.getElementById(activeField.elId) as HTMLInputElement | HTMLTextAreaElement | null;

    if (activeField.kind === 'pg') {
      return {
        id: activeField.elId,
        label: activeField.label,
        getValue: () => opsiPG[idx] || '',
        setValue: (v) => handlePGOptionChange(idx, v),
        getElement
      };
    }
    if (activeField.kind === 'pg_kompleks') {
      return {
        id: activeField.elId,
        label: activeField.label,
        getValue: () => opsiPGKompleks[idx] || '',
        setValue: (v) => handlePGKOptionChange(idx, v),
        getElement
      };
    }
    if (activeField.kind === 'pg_kategori') {
      return {
        id: activeField.elId,
        label: activeField.label,
        getValue: () => opsiPGKategori[idx]?.pernyataan || '',
        setValue: (v) => handlePGKategoriTextChange(idx, v),
        getElement
      };
    }
    if (activeField.kind === 'match_kiri') {
      return {
        id: activeField.elId,
        label: activeField.label,
        getValue: () => matchKiri[idx] || '',
        setValue: (v) => handleMatchKiriChange(idx, v),
        getElement
      };
    }
    if (activeField.kind === 'match_kanan') {
      return {
        id: activeField.elId,
        label: activeField.label,
        getValue: () => matchKanan[idx] || '',
        setValue: (v) => handleMatchKananChange(idx, v),
        getElement
      };
    }
    if (activeField.kind === 'essay') {
      return {
        id: activeField.elId,
        label: activeField.label,
        getValue: () => kunciEssay,
        setValue: (v) => setKunciEssay(v),
        getElement
      };
    }
    return {
      id: 'pertanyaan-textarea',
      label: 'Pertanyaan',
      getValue: () => pertanyaan,
      setValue: (v) => setPertanyaan(v),
      getElement: () => document.getElementById('pertanyaan-textarea') as HTMLTextAreaElement | null
    };
  };

  const currentMathTarget = resolveActiveMathTarget();

  const insertFormatting = (tag: string) => {
    const element = document.getElementById('pertanyaan-textarea') as HTMLTextAreaElement;
    if (!element) return;
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const text = element.value;
    const selected = text.substring(start, end);
    let replacement = '';

    if (tag === 'bold') replacement = `<b>${selected || 'teks tebal'}</b>`;
    else if (tag === 'italic') replacement = `<i>${selected || 'teks miring'}</i>`;
    else if (tag === 'underline') replacement = `<u>${selected || 'garis bawah'}</u>`;
    else if (tag === 'sup') replacement = `<sup>${selected || '2'}</sup>`;
    else if (tag === 'sub') replacement = `<sub>${selected || '1'}</sub>`;
    else if (tag === 'code') replacement = `<code class="bg-slate-100 p-1 rounded text-xs font-mono">${selected || 'kode'}</code>`;
    else if (tag === 'p') replacement = `<p>${selected || 'paragraf'}</p>`;
    else if (tag === 'br') replacement = `<br/>`;

    setPertanyaan(text.substring(0, start) + replacement + text.substring(end));
    element.focus();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 font-display">Input Butir Soal Baru</h2>
          <p className="text-sm text-slate-500">Buat butir soal satu per satu atau impor massal menggunakan templat Excel multi-sheet per tipe soal.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            id="btn-input-download-template"
            type="button"
            onClick={() => {
              downloadTemplateSoalExcel(mapelList);
              onShowNotification('success', 'Template_Soal.xlsx (6 Sheet + 5 Contoh Matematika) berhasil diunduh!');
            }}
            className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold px-3.5 py-2 rounded-lg text-xs border border-slate-200 shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-emerald-600" />
            <span>Templat Excel (.xlsx)</span>
          </button>

          <button
            id="btn-input-import-excel"
            type="button"
            disabled={loading}
            onClick={() => excelUploadRef.current?.click()}
            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white font-semibold px-3.5 py-2 rounded-lg text-xs shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Impor Excel</span>
          </button>
          <input
            ref={excelUploadRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleQuickExcelImport}
            className="hidden"
          />
        </div>
      </div>

      {/* Top Full-Width Context Header: Grup Soal & Target Tingkat */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200/90 px-5 py-4 flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center transition-shadow duration-200">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <BookOpen className="w-4.5 h-4.5" />
          </div>
          <div>
            <span className="text-sm font-bold text-slate-800 block leading-tight font-display">Grup Soal &amp; Target Tingkat</span>
            <span className="text-[11px] text-slate-400 block mt-0.5">Otomatis mengingat mata pelajaran terakhir yang disimpan</span>
          </div>
        </div>
        <div className="flex gap-2.5 w-full sm:w-auto">
          <div className="flex-1 sm:w-72">
            <select
              id="input-soal-mapel"
              value={selectedMapelId}
              onChange={(e) => handleMapelChange(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 transition-all duration-150 cursor-pointer"
            >
              <option value="" disabled>Pilih Mata Pelajaran...</option>
              {mapelList.map((m) => (
                <option key={m.id} value={m.id}>{m.nama} (Kelas {m.tingkat})</option>
              ))}
            </select>
          </div>
          <div>
            <select
              id="input-soal-tingkat"
              value={selectedTingkat}
              onChange={(e) => setSelectedTingkat(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 focus:outline-none focus:border-blue-500"
              disabled
            >
              {tingkatOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Split: Butir Pertanyaan Editor (Left 7 cols) + Tinjauan Lembar Siswa directly beside it (Right 5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Form Editor */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200/90 overflow-hidden">
            {/* Formatting Toolbar */}
            <div className="border-b border-slate-100 px-5 py-2.5 bg-slate-50/70 flex flex-wrap gap-1.5 items-center">
              <button type="button" onClick={() => insertFormatting('bold')} className="p-1.5 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors duration-150 min-w-[28px] text-center cursor-pointer" title="Tebal (B)">B</button>
              <button type="button" onClick={() => insertFormatting('italic')} className="p-1.5 text-sm italic text-slate-600 hover:bg-slate-200 rounded-lg transition-colors duration-150 min-w-[28px] text-center cursor-pointer" title="Miring (I)">I</button>
              <button type="button" onClick={() => insertFormatting('underline')} className="p-1.5 text-sm underline text-slate-600 hover:bg-slate-200 rounded-lg transition-colors duration-150 min-w-[28px] text-center cursor-pointer" title="Garis Bawah (U)">U</button>
              <button type="button" onClick={() => insertFormatting('sup')} className="p-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors duration-150 cursor-pointer" title="Pangkat Teks (x²)">x²</button>
              <button type="button" onClick={() => insertFormatting('sub')} className="p-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors duration-150 cursor-pointer" title="Subskrip Teks (x₁)">x₁</button>
              <div className="w-[1px] h-5 bg-slate-200 mx-1"></div>
              <button type="button" onClick={() => insertFormatting('code')} className="p-1.5 text-xs font-mono text-slate-600 hover:bg-slate-200 rounded-lg transition-colors duration-150 cursor-pointer" title="Kode">&lt;code&gt;</button>
              <button type="button" onClick={() => insertFormatting('p')} className="p-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors duration-150 cursor-pointer" title="Paragraf HTML">&lt;p&gt;</button>
              <button type="button" onClick={() => insertFormatting('br')} className="p-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors duration-150 cursor-pointer" title="Garis Baru">Baris Baru</button>
              <div className="ml-auto flex items-center gap-2">
                <span className="text-[10px] text-slate-400 font-medium">Mendukung HTML, Rumus Matematika &amp; Paste Gambar (Ctrl+V)</span>
              </div>
            </div>

            {/* 1-Click Math Formula & Symbol Bar */}
            <MathQuickBar
              activeTarget={currentMathTarget}
              activeTargetLabel={activeField.label}
              onOpenVisualBuilder={() => setFormulaModalOpen(true)}
            />

            {/* Question body */}
            <div className="p-5 sm:p-6 space-y-5">
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5">Butir Pertanyaan</label>
                <textarea
                  id="pertanyaan-textarea"
                  rows={6}
                  value={pertanyaan}
                  onFocus={() => setActiveField({ kind: 'pertanyaan', elId: 'pertanyaan-textarea', label: 'Pertanyaan' })}
                  onPaste={handleClipboardPaste}
                  onChange={(e) => setPertanyaan(e.target.value)}
                  placeholder="Ketik butir pertanyaan ujian di sini... (Bisa langsung tempel gambar Ctrl+V atau sisipkan rumus lewat toolbar biru di atas)"
                  className="w-full p-4 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-sm font-sans leading-relaxed transition-all duration-150"
                />
              </div>

              {/* Photo Upload */}
              <div
                onPaste={handleClipboardPaste}
                className="flex flex-col sm:flex-row gap-4 items-start bg-slate-50 p-4 rounded-lg border border-slate-100"
              >
                <div className="flex-1">
                  <span className="block text-xs font-bold text-slate-700 mb-1">Gambar / Foto Pendukung Soal</span>
                  <p className="text-[11px] text-slate-400 mb-2">Unggah gambar diagram/grafik/bangun ruang (maks. 2MB), atau tekan <strong>Ctrl+V</strong> langsung dari screenshot.</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-1 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 px-3 py-2 rounded-md transition cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-slate-500" />
                      <span>{imageBase64 ? 'Ganti Gambar' : 'Unggah Gambar'}</span>
                    </button>
                    {imageBase64 && (
                      <button
                        type="button"
                        onClick={handleRemoveImage}
                        className="text-xs font-semibold text-red-500 hover:text-red-700 hover:bg-red-50 px-3 py-2 rounded-md transition"
                      >
                        Hapus Gambar
                      </button>
                    )}
                  </div>
                  <input
                    id="soal-image-file"
                    type="file"
                    ref={fileInputRef}
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </div>
                {imageBase64 && (
                  <div className="w-32 h-20 bg-slate-100 rounded border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                    <img src={imageBase64} alt="Preview upload" className="w-full h-full object-contain" />
                  </div>
                )}
              </div>

              {/* No. Soal, Tipe Soal & Bobot Score */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">No. Soal</label>
                  <input
                    id="soal-no-urut-input"
                    type="number"
                    min="1"
                    value={noUrut}
                    onChange={(e) => setNoUrut(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm font-mono font-bold text-slate-700 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Tipe Butir Soal</label>
                  <select
                    id="soal-tipe-select"
                    value={tipeSoal}
                    onChange={(e) => setTipeSoal(e.target.value as TipeSoal)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm font-semibold text-slate-700"
                  >
                    <option value="pg">Pilihan Ganda (5 Opsi)</option>
                    <option value="pg_kompleks">Pilihan Ganda Kompleks (Multi Jawaban)</option>
                    <option value="pg_kategori">PG Kategori (Benar / Salah)</option>
                    <option value="menjodohkan">Menjodohkan (Matching Pair)</option>
                    <option value="essay">Uraian / Esai</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Bobot Nilai Soal</label>
                  <input
                    id="soal-bobot-input"
                    type="number"
                    min="1"
                    value={bobot}
                    onChange={(e) => setBobot(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm font-medium text-slate-700 tabular-nums"
                  />
                </div>
              </div>

              {/* Interactive Inputs based on Selected Question Type */}
              <div className="p-4 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-4">
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  <span>Isi Opsi & Kunci Jawaban</span>
                </h4>
                <AnimatePresence mode="wait">
                  <motion.div
                    key={tipeSoal}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  >

                {/* 1. PG OPTION INPUTS */}
                {tipeSoal === 'pg' && (
                  <div className="space-y-3">
                    <span className="block text-[11px] text-slate-400">Tuliskan 5 pilihan jawaban. Pilih radio di kanan untuk menetapkan <strong>Kunci Jawaban</strong>.</span>
                    {opsiPG.map((opsi, idx) => (
                      <div key={idx} className="flex gap-2 items-center">
                        <span className="text-xs font-bold text-slate-400 shrink-0 w-12">Opsi {String.fromCharCode(65 + idx)}</span>
                        <input
                          id={`pg-option-input-${idx}`}
                          type="text"
                          value={opsi}
                          onFocus={() =>
                            setActiveField({
                              kind: 'pg',
                              idx,
                              elId: `pg-option-input-${idx}`,
                              label: `Opsi ${String.fromCharCode(65 + idx)}`
                            })
                          }
                          placeholder={`Ketik teks pilihan jawaban ${String.fromCharCode(65 + idx)}...`}
                          onChange={(e) => handlePGOptionChange(idx, e.target.value)}
                          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm focus:outline-none focus:border-blue-500"
                        />
                        <label className="flex items-center gap-1 bg-white border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-blue-50 transition cursor-pointer select-none">
                          <input
                            id={`pg-key-radio-${idx}`}
                            type="radio"
                            name="kunci_pg"
                            checked={kunciPG === opsi && opsi !== ''}
                            onChange={() => setKunciPG(opsi)}
                            disabled={!opsi.trim()}
                            className="text-blue-600"
                          />
                          <span className="text-xs font-semibold text-slate-600">Kunci</span>
                        </label>
                      </div>
                    ))}
                  </div>
                )}

                {/* 2. ESSAY OPTION INPUT */}
                {tipeSoal === 'essay' && (
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-600 uppercase">Kriteria Penilaian Esai (Kata Kunci)</label>
                    <textarea
                      id="essay-kunci-input"
                      rows={3}
                      value={kunciEssay}
                      onFocus={() =>
                        setActiveField({
                          kind: 'essay',
                          elId: 'essay-kunci-input',
                          label: 'Kata Kunci Esai'
                        })
                      }
                      onChange={(e) => setKunciEssay(e.target.value)}
                      placeholder="Masukkan kata kunci atau penjelasan yang harus ada dalam jawaban esai siswa..."
                      className="w-full p-3 rounded-lg border border-slate-200 bg-white text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}

                {/* 3. PG KATEGORI (BENAR / SALAH) */}
                {tipeSoal === 'pg_kategori' && (
                  <div className="space-y-3">
                    <span className="block text-[11px] text-slate-500">
                      Tambahkan beberapa pernyataan dan tentukan apakah setiap pernyataan bernilai <strong>Benar</strong> atau <strong>Salah</strong>. Penilaian dihitung proporsional per pernyataan yang tepat.
                    </span>
                    <div className="space-y-2">
                      {opsiPGKategori.map((item, idx) => {
                        const keyVal = kunciPGKategori[item.id] === 'Salah' ? 'Salah' : 'Benar';
                        return (
                          <div key={item.id} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center bg-white p-2.5 rounded-lg border border-slate-200">
                            <span className="text-xs font-mono font-bold text-slate-500 shrink-0 w-8 text-center">{item.id}</span>
                            <input
                              id={`pgcat-statement-${idx}`}
                              type="text"
                              value={item.pernyataan}
                              onFocus={() =>
                                setActiveField({
                                  kind: 'pg_kategori',
                                  idx,
                                  elId: `pgcat-statement-${idx}`,
                                  label: `Pernyataan ${item.id}`
                                })
                              }
                              onChange={(e) => handlePGKategoriTextChange(idx, e.target.value)}
                              placeholder={`Ketik pernyataan ${idx + 1}...`}
                              className="flex-1 px-3 py-1.5 rounded-md border border-slate-200 text-sm focus:outline-none focus:border-blue-500"
                            />
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handlePGKategoriKeyChange(item.id, 'Benar')}
                                className={`px-3 py-1.5 rounded-md text-xs font-bold border transition cursor-pointer ${
                                  keyVal === 'Benar'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-emerald-50'
                                }`}
                              >
                                Benar
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePGKategoriKeyChange(item.id, 'Salah')}
                                className={`px-3 py-1.5 rounded-md text-xs font-bold border transition cursor-pointer ${
                                  keyVal === 'Salah'
                                    ? 'bg-red-600 text-white border-red-600'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-red-50'
                                }`}
                              >
                                Salah
                              </button>
                              <button
                                type="button"
                                onClick={() => removePGKategoriRow(idx)}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition cursor-pointer"
                                title="Hapus pernyataan"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <button
                      id="btn-pgcat-add"
                      type="button"
                      onClick={addPGKategoriRow}
                      className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 px-3 py-1.5 rounded-md transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Pernyataan</span>
                    </button>
                  </div>
                )}

                {/* 4. MATCHING OPTION INPUTS + EXPLICIT KEY SELECTOR */}
                {tipeSoal === 'menjodohkan' && (
                  <div className="space-y-4">
                    <span className="block text-[11px] text-slate-500 leading-relaxed">
                      Isi daftar pernyataan di <strong>Kolom Kiri</strong>, daftar pilihan jawaban di <strong>Kolom Kanan</strong> (boleh memiliki opsi pengecoh), lalu tentukan <strong>Kunci Jawaban</strong> untuk setiap pernyataan kiri.
                    </span>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Left items */}
                      <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5">
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">1. Pernyataan Kiri</span>
                          <button
                            id="btn-matching-add-left"
                            type="button"
                            onClick={addMatchKiri}
                            className="text-[11px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
                          >
                            + Tambah Kiri
                          </button>
                        </div>
                        {matchKiri.map((kVal, idx) => (
                          <div key={idx} className="flex gap-1.5 items-center">
                            <span className="text-xs font-mono font-bold text-slate-400 w-5 text-center shrink-0">{idx + 1}.</span>
                            <input
                              id={`matching-left-${idx}`}
                              type="text"
                              placeholder={`Pernyataan Kiri ${idx + 1}...`}
                              value={kVal}
                              onFocus={() =>
                                setActiveField({
                                  kind: 'match_kiri',
                                  idx,
                                  elId: `matching-left-${idx}`,
                                  label: `Kolom Kiri ${idx + 1}`
                                })
                              }
                              onChange={(e) => handleMatchKiriChange(idx, e.target.value)}
                              className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/60 text-sm focus:outline-none focus:border-blue-500"
                            />
                            <button
                              id={`matching-remove-left-${idx}`}
                              type="button"
                              onClick={() => removeMatchKiri(idx)}
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                              title="Hapus pernyataan kiri"
                            >
                              &times;
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Right items */}
                      <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5">
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">2. Pilihan Jawaban Kanan</span>
                          <button
                            id="btn-matching-add-right"
                            type="button"
                            onClick={addMatchKanan}
                            className="text-[11px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
                          >
                            + Tambah Opsi Kanan
                          </button>
                        </div>
                        {matchKanan.map((rVal, idx) => {
                          const letter = String.fromCharCode(65 + idx);
                          return (
                            <div key={idx} className="flex gap-1.5 items-center">
                              <span className="text-xs font-mono font-bold text-blue-600 w-5 text-center shrink-0">{letter}.</span>
                              <input
                                id={`matching-right-${idx}`}
                                type="text"
                                placeholder={`Pilihan Kanan ${letter}...`}
                                value={rVal}
                                onFocus={() =>
                                  setActiveField({
                                    kind: 'match_kanan',
                                    idx,
                                    elId: `matching-right-${idx}`,
                                    label: `Opsi Kanan ${letter}`
                                  })
                                }
                                onChange={(e) => handleMatchKananChange(idx, e.target.value)}
                                className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/60 text-sm focus:outline-none focus:border-blue-500"
                              />
                              <button
                                id={`matching-remove-right-${idx}`}
                                type="button"
                                onClick={() => removeMatchKanan(idx)}
                                className="p-1.5 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                                title="Hapus pilihan kanan"
                              >
                                &times;
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Explicit Kunci Jawaban Mapping */}
                    <div className="bg-white p-3.5 rounded-xl border border-blue-200 space-y-2.5">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-blue-800">
                        3. Kunci Jawaban Menjodohkan
                      </span>
                      <div className="space-y-2">
                        {matchKiri.map((kVal, idx) => {
                          const selectedRightIdx = matchKunci[idx] ?? -1;
                          return (
                            <div key={idx} className="flex flex-col sm:flex-row sm:items-center gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                              <span className="flex-1 text-xs font-semibold text-slate-700 truncate">
                                <span className="font-mono text-slate-400 mr-1.5">{idx + 1}.</span>
                                {kVal.trim() || `Pernyataan Kiri ${idx + 1}`}
                              </span>
                              <span className="hidden sm:inline text-slate-400 font-bold">⇄</span>
                              <select
                                id={`matching-key-select-${idx}`}
                                value={selectedRightIdx}
                                onChange={(e) => handleMatchKeyChange(idx, Number(e.target.value))}
                                className="w-full sm:w-64 bg-white border border-blue-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-blue-900 focus:outline-none focus:border-blue-600 cursor-pointer"
                              >
                                <option value={-1}>-- Pilih Kunci Pasangan --</option>
                                {matchKanan.map((rVal, rIdx) => (
                                  <option key={rIdx} value={rIdx} disabled={!rVal.trim()}>
                                    {String.fromCharCode(65 + rIdx)}. {rVal.trim() || `(Opsi Kanan ${String.fromCharCode(65 + rIdx)} kosong)`}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* 5. COMPLEX PG OPTION INPUTS */}
                {tipeSoal === 'pg_kompleks' && (
                  <div className="space-y-3">
                    <span className="block text-[11px] text-slate-400">Centang checkbox di kanan untuk opsi yang <strong>Benar</strong> (bisa lebih dari satu).</span>
                    {opsiPGKompleks.map((opsi, idx) => (
                      <div key={idx} className="flex gap-2 items-center">
                        <span className="text-xs font-bold text-slate-400 shrink-0 w-12">Opsi {idx + 1}</span>
                        <input
                          id={`pgk-option-input-${idx}`}
                          type="text"
                          value={opsi}
                          onFocus={() =>
                            setActiveField({
                              kind: 'pg_kompleks',
                              idx,
                              elId: `pgk-option-input-${idx}`,
                              label: `Opsi Kompleks ${idx + 1}`
                            })
                          }
                          placeholder={`Ketik opsi jawaban ${idx + 1}...`}
                          onChange={(e) => handlePGKOptionChange(idx, e.target.value)}
                          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm focus:outline-none focus:border-blue-500"
                        />
                        <label className="flex items-center gap-2 bg-white border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-blue-50 transition cursor-pointer select-none">
                          <input
                            id={`pgk-key-checkbox-${idx}`}
                            type="checkbox"
                            checked={!!kunciKompleks[idx]}
                            onChange={() => toggleKunciKompleks(idx)}
                            disabled={!opsi.trim()}
                            className="text-blue-600 w-4 h-4 rounded"
                          />
                          <span className="text-xs font-semibold text-slate-600">Benar</span>
                        </label>
                      </div>
                    ))}
                  </div>
                )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {/* Action Bar */}
            <div className="bg-slate-50/90 px-6 py-4 border-t border-slate-100 flex justify-end gap-3">
              <button
                id="btn-soal-reset"
                type="button"
                onClick={() => resetFormValuesOnly(false)}
                className="px-4 py-2 text-sm font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors duration-150 cursor-pointer"
              >
                Kosongkan Form
              </button>
              <button
                id="btn-soal-save"
                type="button"
                onClick={handleSaveQuestion}
                disabled={loading}
                className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold px-5 py-2.5 rounded-xl shadow-xs transition-all duration-150 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{loading ? 'Menyimpan...' : 'Simpan ke Bank Soal'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Live Student View Preview Panel directly beside Butir Pertanyaan */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200/90 overflow-hidden">
            <div className="bg-slate-900 px-5 py-3.5 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-blue-400" />
                <span className="font-bold text-xs font-display tracking-wide uppercase">Tinjauan Lembar Siswa</span>
              </div>
              <span className="text-[10px] font-mono text-slate-300 uppercase">Live Preview</span>
            </div>

            <div className="p-5 space-y-4 bg-slate-50/60 min-h-[340px]">
              <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-xs space-y-3">
                <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                  <span className="text-[11px] font-bold text-blue-700 uppercase tabular-nums">Soal No. {noUrut}</span>
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums">Bobot: {bobot} Poin</span>
                </div>

                {imageBase64 && (
                  <div className="bg-slate-50 rounded border border-slate-100 p-2 max-h-40 overflow-hidden flex justify-center">
                    <img src={imageBase64} alt="Pertanyaan" className="max-h-36 object-contain" />
                  </div>
                )}

                {pertanyaan.trim() ? (
                  <MathContent
                    text={pertanyaan}
                    allowHtml={true}
                    preserveNewlines={true}
                    className="text-sm font-medium text-slate-800"
                  />
                ) : (
                  <p className="text-sm text-slate-300 italic">
                    Ketik teks pertanyaan Anda di kolom formulir sebelah kiri untuk melihat pratinjau di sini...
                  </p>
                )}

                <hr className="border-slate-50" />

                <div className="space-y-2 pt-1">
                  {tipeSoal === 'pg' && (
                    <div className="space-y-1.5">
                      {opsiPG.map((o, idx) => (
                        <div
                          key={idx}
                          className={`w-full text-left p-2.5 rounded-lg border text-xs font-medium transition flex items-center justify-between gap-2 ${
                            o.trim() === kunciPG && o.trim() !== ''
                              ? 'bg-blue-50 border-blue-300 text-blue-700 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="font-mono font-bold text-slate-400 shrink-0">
                              {String.fromCharCode(65 + idx)}.
                            </span>
                            <MathContent
                              text={o.trim() || `Pilihan Opsi ${idx + 1}`}
                              inline
                              allowHtml={false}
                              className="flex-1"
                            />
                          </div>
                          {o.trim() === kunciPG && o.trim() !== '' && (
                            <span className="text-[10px] font-bold text-blue-600 bg-blue-100 px-1.5 py-0.5 rounded shrink-0">Kunci</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {tipeSoal === 'essay' && (
                    <div className="space-y-2">
                      <textarea
                        disabled
                        rows={3}
                        placeholder="Lembar jawaban esai siswa..."
                        className="w-full text-xs p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-not-allowed"
                      />
                      <div className="p-2.5 bg-emerald-50 border border-emerald-100 rounded text-[11px] text-emerald-800">
                        <strong>Kata Kunci:</strong>{' '}
                        <MathContent text={kunciEssay || 'Belum diisi'} inline allowHtml={false} />
                      </div>
                    </div>
                  )}

                  {tipeSoal === 'pg_kompleks' && (
                    <div className="space-y-1.5">
                      {opsiPGKompleks.map((o, idx) => (
                        <div
                          key={idx}
                          className={`w-full p-2.5 rounded-lg border text-xs font-medium transition flex items-center justify-between gap-2 ${
                            kunciKompleks[idx] && o.trim() !== ''
                              ? 'bg-blue-50 border-blue-200 text-blue-700 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <div className={`w-3.5 h-3.5 border rounded shrink-0 flex items-center justify-center ${kunciKompleks[idx] ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'}`}>
                              {kunciKompleks[idx] && '✓'}
                            </div>
                            <MathContent
                              text={o.trim() || `Opsi Pilihan ${idx + 1}`}
                              inline
                              allowHtml={false}
                              className="flex-1"
                            />
                          </div>
                          {kunciKompleks[idx] && o.trim() !== '' && (
                            <span className="text-[10px] font-bold text-blue-600 bg-blue-100 px-1.5 py-0.5 rounded shrink-0">Benar</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {tipeSoal === 'pg_kategori' && (
                    <div className="overflow-hidden border border-slate-200 rounded-lg">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-100 border-b border-slate-200">
                            <th className="p-2 font-bold text-slate-600">Pernyataan</th>
                            <th className="p-2 font-bold text-emerald-700 text-center w-14">Benar</th>
                            <th className="p-2 font-bold text-red-700 text-center w-14">Salah</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {opsiPGKategori.map((item, idx) => {
                            const k = kunciPGKategori[item.id] === 'Salah' ? 'Salah' : 'Benar';
                            return (
                              <tr key={item.id} className="bg-white">
                                <td className="p-2 text-slate-700">
                                  <MathContent
                                    text={item.pernyataan.trim() || `Pernyataan ${idx + 1}`}
                                    inline
                                    allowHtml={false}
                                  />
                                </td>
                                <td className="p-2 text-center font-bold text-emerald-600">{k === 'Benar' ? '✓' : '—'}</td>
                                <td className="p-2 text-center font-bold text-red-600">{k === 'Salah' ? '✓' : '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {tipeSoal === 'menjodohkan' && (
                    <div className="space-y-2">
                      <span className="text-[10px] block text-slate-400 uppercase font-bold mb-1">Pasangan &amp; Kunci Menjodohkan</span>
                      {matchKiri.map((kVal, idx) => {
                        const rIdx = matchKunci[idx] ?? -1;
                        const rText = rIdx >= 0 ? matchKanan[rIdx] : '';
                        return (
                          <div key={idx} className="flex items-center gap-1.5 text-xs">
                            <div className="flex-1 bg-slate-100 p-2 rounded text-[11px] font-medium text-slate-700 min-w-0">
                              <MathContent
                                text={kVal.trim() || `Pernyataan ${idx + 1}`}
                                inline
                                allowHtml={false}
                              />
                            </div>
                            <span className="text-slate-400 font-bold font-mono shrink-0">⇄</span>
                            <div className="flex-1 bg-blue-50 border border-blue-100 p-2 rounded text-[11px] font-bold text-blue-800 min-w-0">
                              {rText?.trim() ? (
                                <MathContent
                                  text={`${String.fromCharCode(65 + rIdx)}. ${rText.trim()}`}
                                  inline
                                  allowHtml={false}
                                />
                              ) : (
                                'Belum dipilih'
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Visual Formula Builder Modal */}
      <FormulaBuilderModal
        open={formulaModalOpen}
        targetLabel={activeField.label}
        onClose={() => setFormulaModalOpen(false)}
        onInsert={(latex, displayMode) => {
          insertLatexIntoTarget(currentMathTarget, latex, { displayMode });
          setFormulaModalOpen(false);
        }}
      />

      {/* Detailed Import Issue / Report Modal */}
      {importReport && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden">
            <div className={`p-5 flex justify-between items-center text-white ${importReport.insertedCount ? 'bg-amber-600' : 'bg-red-600'}`}>
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold font-display">
                    {importReport.insertedCount ? 'Laporan Impor Soal (Ada Baris Dilewati)' : 'Impor Soal Excel Gagal'}
                  </h3>
                  <p className="text-[11px] text-white/90">
                    {importReport.insertedCount
                      ? `${importReport.insertedCount} soal berhasil masuk, ${importReport.parsed.issues.length} baris bermasalah dilewati.`
                      : `Ditemukan ${importReport.parsed.issues.length} kendala pada file Excel Anda.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportReport(null)}
                className="p-1.5 rounded-lg hover:bg-black/15 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[65vh] overflow-y-auto">
              {importReport.insertedCount && (
                <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 rounded-lg font-semibold">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{importReport.insertedCount} butir soal valid sudah tersimpan ke Bank Soal.</span>
                </div>
              )}

              {importReport.parsed.issues.map((iss, idx) => (
                <div key={idx} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="font-bold text-slate-900">
                    Sheet "{iss.sheet}" · Baris {iss.row}
                  </div>
                  <div className="text-red-700 font-semibold">Alasan: {iss.reason}</div>
                  <div className="text-emerald-800 font-medium">Solusi: {iss.solution}</div>
                </div>
              ))}
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setImportReport(null)}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Tutup Laporan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
