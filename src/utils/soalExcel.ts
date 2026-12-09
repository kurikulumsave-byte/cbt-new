/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as XLSX from 'xlsx';
import { MataPelajaran, Soal, OpsiPGKategoriItem } from '../types';

export interface SoalImportIssue {
  sheet: string;
  row: number;
  reason: string;
  solution: string;
}

export interface ParsedSoalImportResult {
  items: Partial<Soal>[];
  countsByType: {
    pg: number;
    pg_kompleks: number;
    pg_kategori: number;
    menjodohkan: number;
    essay: number;
  };
  warnings: string[];
  issues: SoalImportIssue[];
  usedFallbackMapel: boolean;
}

/**
 * Generates an Excel (.xlsx) question template Workbook matching the exact 6-sheet structure
 * plus a 7th sheet "Panduan Matematika" (auto-skipped during import) and 5 Mathematics examples
 * covering fractions, mixed fractions, exponents, roots, inequalities, trig, logs, limits,
 * integrals, sigma, matrices, systems of equations, sets, and HTML formatting.
 *
 * 1. Pilihan Ganda: Pertanyaan | Jawaban A | Jawaban B | Jawaban C | Jawaban D | Jawaban E | Kunci
 * 2. Pilihan Ganda Kompleks: Pertanyaan | Jawaban A | Jawaban B | Jawaban C | Jawaban D | Jawaban E | Kunci
 * 3. PG Kategori: Pertanyaan | Kunci
 * 4. Menjodohkan: Pertanyaan | Kunci
 * 5. Pilihan Jawaban Menjodohkan: Kode Opsi | Pilihan
 * 6. Uraian: Pertanyaan | Kunci
 * 7. Panduan Matematika (panduan penulisan rumus $...$ & $$...$$)
 */
export function buildTemplateSoalWorkbook(_mapelList?: MataPelajaran[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // 1. Sheet: Pilihan Ganda (+ Contoh Matematika 1: Pecahan, Pecahan Campuran, Pangkat, Akar)
  const pgSheetData = [
    ['Pertanyaan', 'Jawaban A', 'Jawaban B', 'Jawaban C', 'Jawaban D', 'Jawaban E', 'Kunci'],
    ['Ikan bernapas dengan ...', 'Paru paru', 'hidung', 'ekor', 'kepala', 'insang', 'E'],
    ["Hasil dari (15 + 5) x 2 - 10% x 100 adalah ...", '20', '30', '35', '40', '45', 'B'],
    [
      '<b>[Contoh Matematika 1 - Pecahan, Pangkat & Akar]</b><br/>Tentukan nilai sederhana dari bentuk aljabar berikut:<br/>$$\\frac{2^3 \\times \\sqrt{25} - \\sqrt[3]{64}}{1\\frac{1}{2} + \\left(\\frac{1}{2}\\right)^{-1}}$$',
      '$8\\frac{1}{7}$',
      '$10\\frac{2}{7}$',
      '$12\\sqrt{2}$',
      '$\\frac{36}{5}$',
      '$14$',
      'B'
    ]
  ];
  const wsPG = XLSX.utils.aoa_to_sheet(pgSheetData);
  wsPG['!cols'] = [
    { wch: 68 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 10 }
  ];
  XLSX.utils.book_append_sheet(wb, wsPG, 'Pilihan Ganda');

  // 2. Sheet: Pilihan Ganda Kompleks (+ Contoh Matematika 2: Pertidaksamaan, Himpunan, Logaritma & Trigonometri)
  const pgkSheetData = [
    ['Pertanyaan', 'Jawaban A', 'Jawaban B', 'Jawaban C', 'Jawaban D', 'Jawaban E', 'Kunci'],
    [
      'Hewan di bawah ini yang termasuk kelompok burung (unggas) adalah ...',
      'sapi',
      'lele',
      'merpati',
      'katak',
      'elang',
      'CE'
    ],
    [
      "Pilih perangkat keras 'input device' pada komputer!",
      'Keyboard',
      'Monitor LCD',
      'Mouse',
      'Printer Laser',
      'Scanner',
      'ACE'
    ],
    [
      '<b>[Contoh Matematika 2 - Pertidaksamaan, Himpunan, Logaritma & Trigonometri]</b><br/>Manakah pernyataan matematika berikut yang bernilai <b>benar</b> untuk $x \\in \\mathbb{R}$?',
      'Himpunan penyelesaian $2x - 4 \\ge 6$ adalah $\\{x \\mid x \\ge 5,\\; x \\in \\mathbb{R}\\}$',
      'Nilai dari $^2\\log 8 + \\log_{10} 100$ adalah $6$',
      'Pada segitiga siku-siku berlaku $\\sin 30^\\circ + \\cos 60^\\circ = 1$ dan $\\tan 45^\\circ \\ne 0$',
      'Jika $A = \\{1, 2, 3\\}$ dan $B = \\{3, 4\\}$, maka $A \\cap B = \\{1, 2, 3, 4\\}$',
      'Keliling lingkaran berjari-jari $r = 7\\text{ cm}$ ($\\pi \\approx \\frac{22}{7}$) adalah $K = 44\\text{ cm}$',
      'ACE'
    ]
  ];
  const wsPGK = XLSX.utils.aoa_to_sheet(pgkSheetData);
  wsPGK['!cols'] = [
    { wch: 68 },
    { wch: 46 },
    { wch: 34 },
    { wch: 48 },
    { wch: 46 },
    { wch: 48 },
    { wch: 12 }
  ];
  XLSX.utils.book_append_sheet(wb, wsPGK, 'Pilihan Ganda Kompleks');

  // 3. Sheet: PG Kategori (+ Contoh Matematika 3: Limit, Sigma, Integral & Barisan Subskrip)
  const pgCatSheetData = [
    ['Pertanyaan', 'Kunci'],
    ['Sapi adalah hewan mamalia', 'Benar'],
    ['Ikan dapat hidup di darat', 'Salah'],
    ['', ''],
    ["Kata 'Jum'at' merupakan bentuk baku menurut KBBI", 'Salah'],
    ["Penulisan 'al-Qur'an' menggunakan tanda hubung & apostrof", 'Benar'],
    ['', ''],
    [
      '<b>[Contoh Matematika 3 - Limit, Sigma, Integral & Barisan]</b><br/>Tentukan nilai kebenaran (<b>Benar</b> atau <b>Salah</b>) dari setiap pernyataan matematika berikut:',
      ''
    ],
    ['Nilai limit fungsi aljabar $\\lim_{x \\to 2} \\frac{x^2 - 4}{x - 2}$ adalah $4$.', 'Benar'],
    ['Hasil deret $\\sum_{k=1}^{4} (2k - 1)$ sama dengan $16$.', 'Benar'],
    ['Nilai integral tentu $\\int_{0}^{2} 3x^2\\,dx$ adalah $6$.', 'Salah'],
    [
      'Pada barisan aritmetika dengan $U_1 = 3$ dan beda $b = 4$, suku ke-5 ($U_5$) bernilai $19$ dan memenuhi $U_5 \\le 20$.',
      'Benar'
    ]
  ];
  const wsPGCat = XLSX.utils.aoa_to_sheet(pgCatSheetData);
  wsPGCat['!cols'] = [{ wch: 80 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsPGCat, 'PG Kategori');

  // 4. Sheet: Menjodohkan (+ Contoh Matematika 4: Matriks, SPLDV, Trigonometri Radian & Kuadrat)
  const matchSheetData = [
    ['Pertanyaan', 'Kunci'],
    ['Hewan berkaki empat', 'B'],
    ['Hewan yang hidup di air', 'A'],
    ['', ''],
    [
      '<b>[Contoh Matematika 4 - Matriks, SPLDV, Trigonometri & Kuadrat]</b><br/>Pasangkan soal matematika di kiri dengan hasil yang tepat di kanan:',
      ''
    ],
    ['Determinan matriks $A = \\begin{pmatrix} 5 & 2 \\\\ 3 & 4 \\end{pmatrix}$', 'B'],
    ['Nilai $x + y$ dari sistem persamaan $\\begin{cases} 2x + y = 11 \\\\ x - y = 1 \\end{cases}$', 'A'],
    ['Nilai dari $\\sin\\left(\\frac{\\pi}{6}\\right) + \\cos\\left(\\frac{\\pi}{3}\\right)$', 'D'],
    ['Hasil kali akar $x_1 \\cdot x_2$ dari $x^2 - 5x + 6 = 0$', 'C']
  ];
  const wsMatch = XLSX.utils.aoa_to_sheet(matchSheetData);
  wsMatch['!cols'] = [{ wch: 74 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, wsMatch, 'Menjodohkan');

  // 5. Sheet: Pilihan Jawaban Menjodohkan (blok 1 = contoh hewan, blok 2 = contoh matematika 4)
  const matchOptSheetData = [
    ['Kode Opsi', 'Pilihan'],
    ['A', 'Ikan'],
    ['B', 'Sapi'],
    ['C', 'Burung'],
    ['', ''],
    ['A', '$7$'],
    ['B', '$\\det(A) = 14$'],
    ['C', '$6$'],
    ['D', '$1$'],
    ['E', '$\\frac{1}{2}\\sqrt{3}$']
  ];
  const wsMatchOpt = XLSX.utils.aoa_to_sheet(matchOptSheetData);
  wsMatchOpt['!cols'] = [{ wch: 14 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(wb, wsMatchOpt, 'Pilihan Jawaban Menjodohkan');

  // 6. Sheet: Uraian (+ Contoh Matematika 5: Soal Cerita, Persamaan Blok $$...$$, Subskrip & Pecahan)
  const essaySheetData = [
    ['Pertanyaan', 'Kunci'],
    [
      'Proses penerapan pemetaan potensi, kekuatan, dan bakat individu agar tepat dalam menempati posisi kerja tim usaha adalah . . .',
      'Pemetaan potensi dan penempatan kerja tim usaha'
    ],
    [
      'Tuliskan langkah penyelesaian persamaan berikut: 2x + 5 = 15',
      '2x = 10, x = 5'
    ],
    [
      '<b>[Contoh Matematika 5 - Soal Cerita, Fungsi Kuadrat & Laju Perubahan]</b><br/>Sebuah roket mainan diluncurkan vertikal ke atas dengan persamaan ketinggian (meter) terhadap waktu $t$ (detik):<br/>$$h(t) = -5t^2 + 40t + 15$$<br/>Tentukan:<br/>a) Ketinggian maksimum $h_{\\text{maks}}$ yang dicapai roket.<br/>b) Laju perubahan rata-rata pada selang $t_1 = 1$ hingga $t_2 = 3$ detik menggunakan $\\frac{h(t_2) - h(t_1)}{t_2 - t_1}$.',
      'a) t_puncak = -40/(2(-5)) = 4 detik, h_maks = -5(4)^2 + 40(4) + 15 = 95 meter; b) h(1) = 50, h(3) = 90, laju rata-rata = (90 - 50)/(3 - 1) = 20 m/detik'
    ]
  ];
  const wsEssay = XLSX.utils.aoa_to_sheet(essaySheetData);
  wsEssay['!cols'] = [{ wch: 82 }, { wch: 56 }];
  XLSX.utils.book_append_sheet(wb, wsEssay, 'Uraian');

  // 7. Sheet: Panduan Matematika (otomatis dilewati saat impor)
  const guideSheetData = [
    ['Kategori Rumus', 'Contoh Penulisan di Excel', 'Hasil Tampilan di CBT'],
    ['Rumus Sebaris ($...$)', 'Nilai $\\frac{3}{4} + 2^3$ adalah...', 'Pecahan & pangkat rapi di dalam kalimat'],
    ['Rumus Blok ($$...$$)', '$$x_{1,2} = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$', 'Rumus besar terpusat di tengah baris'],
    ['Pecahan & Campuran', '$1\\frac{1}{2} + \\frac{2x + 1}{x - 3}$', 'Pecahan campuran & aljabar bertumpuk'],
    ['Akar Kuadrat & Akar Pangkat n', '$\\sqrt{81}$ dan $\\sqrt[3]{64}$', 'Akar kuadrat dan akar pangkat 3'],
    ['Pangkat & Indeks (Subskrip)', '$2^{x+1}$, $(1/2)^{-1}$, $U_n$, $\\log_2 8$', 'Pangkat kompleks & indeks bawah'],
    ['Pertidaksamaan & Simbol', '$\\le$, $\\ge$, $\\ne$, $\\approx$, $\\pm$, $\\times$, $\\div$', 'Simbol matematika standar (≤, ≥, ≠, ≈, ±, ×, ÷)'],
    ['Trigonometri & Sudut', '$\\sin 30^\\circ + \\cos\\left(\\frac{\\pi}{3}\\right)$', 'Simbol derajat (°) dan pi (π)'],
    ['Himpunan & Bilangan', '$\\{x \\mid x \\in \\mathbb{R}\\}$, $A \\cap B$, $A \\cup B$', 'Notasi himpunan dan bilangan real (ℝ)'],
    ['Limit, Sigma & Integral', '$\\lim_{x \\to 2}$, $\\sum_{k=1}^{4}$, $\\int_{0}^{2} 3x^2\\,dx$', 'Notasi kalkulus lengkap dengan batas'],
    ['Matriks 2x2', '$\\begin{pmatrix} 5 & 2 \\\\ 3 & 4 \\end{pmatrix}$', 'Matriks kurung lengkung 2 baris x 2 kolom'],
    ['Sistem Persamaan (SPLDV)', '$\\begin{cases} 2x + y = 11 \\\\ x - y = 1 \\end{cases}$', 'Kurung kurawal besar 2 baris persamaan'],
    ['Format Teks & Baris Baru', '<b>Tebal</b>, <i>Miring</i>, <br/> (baris baru)', 'Mendukung tag HTML dasar di Excel'],
    ['Catatan Gambar Soal', 'Gambar/diagram tidak bisa disisipkan lewat Excel', 'Tempel langsung via menu Input/Edit Soal (Ctrl+V)']
  ];
  const wsGuide = XLSX.utils.aoa_to_sheet(guideSheetData);
  wsGuide['!cols'] = [{ wch: 30 }, { wch: 48 }, { wch: 44 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan Matematika');

  return wb;
}

export function downloadTemplateSoalExcel(mapelList?: MataPelajaran[]) {
  const wb = buildTemplateSoalWorkbook(mapelList);
  XLSX.writeFile(wb, 'Template_Soal.xlsx');
}

function normalizeTextCell(val: any): string {
  if (val === undefined || val === null) return '';
  return String(val).replace(/\r\n/g, '\n').trim();
}

function resolveMapelFromCell(
  rawCell: any,
  rawTingkat: any,
  mapelList: MataPelajaran[],
  fallbackMapelId?: string
): { mapel?: MataPelajaran; unmatchedName?: string; usedFallback: boolean } {
  const val = normalizeTextCell(rawCell);
  const tingkatStr = normalizeTextCell(rawTingkat);

  if (!val) {
    return {
      mapel: mapelList.find((m) => m.id === fallbackMapelId) || mapelList[0],
      usedFallback: true
    };
  }

  const lower = val.toLowerCase();
  const byId = mapelList.find((m) => m.id.toLowerCase() === lower);
  if (byId) return { mapel: byId, usedFallback: false };

  if (tingkatStr) {
    const exactBoth = mapelList.find((m) => m.nama.trim().toLowerCase() === lower && m.tingkat === tingkatStr);
    if (exactBoth) return { mapel: exactBoth, usedFallback: false };
  }

  const byName = mapelList.find((m) => m.nama.trim().toLowerCase() === lower);
  if (byName) return { mapel: byName, usedFallback: false };

  const compact = lower.replace(/\s+/g, ' ');
  const byCompact = mapelList.find((m) => m.nama.trim().toLowerCase().replace(/\s+/g, ' ') === compact);
  if (byCompact) return { mapel: byCompact, usedFallback: false };

  return { unmatchedName: val, usedFallback: false };
}

function parseBoolKey(val: any): 'Benar' | 'Salah' | null {
  const clean = normalizeTextCell(val).toLowerCase();
  if (!clean) return null;
  if (clean === 's' || clean === 'salah' || clean === 'false' || clean === '0') {
    return 'Salah';
  }
  if (clean === 'b' || clean === 'benar' || clean === 'true' || clean === '1') {
    return 'Benar';
  }
  return null;
}

function getRowField(row: Record<string, any>, candidates: string[]): any {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const found = keys.find((k) => k.trim().toLowerCase() === cand.toLowerCase());
    if (found !== undefined) return row[found];
  }
  for (const cand of candidates) {
    const found = keys.find((k) => k.trim().toLowerCase().includes(cand.toLowerCase()));
    if (found !== undefined) return row[found];
  }
  return undefined;
}

function hasAnyColumn(keys: string[], candidates: string[]): boolean {
  const lowered = keys.map((k) => k.trim().toLowerCase());
  return candidates.some((cand) => lowered.some((k) => k === cand.toLowerCase() || k.includes(cand.toLowerCase())));
}

function isGuidanceSheet(sheetName: string): boolean {
  const s = sheetName.trim().toLowerCase();
  return s.includes('panduan') || s.includes('petunjuk') || s.includes('guide') || s === 'info';
}

function isMatchOptionsSheet(sheetName: string): boolean {
  const s = sheetName.trim().toLowerCase();
  return (s.includes('pilihan') || s.includes('opsi') || s.includes('jawaban')) && s.includes('jodoh');
}

interface ParsedMatchOptionEntry {
  rowNum: number;
  kode: string;
  pilihan: string;
}

interface ParsedMatchOptionsData {
  blocks: ParsedMatchOptionEntry[][];
  globalMap: Map<string, string>;
  globalOrderedList: string[];
  sheetFound: boolean;
}

/**
 * Parses Sheet "Pilihan Jawaban Menjodohkan" (Kode Opsi | Pilihan)
 */
function parseMatchOptionsSheet(
  workbook: XLSX.WorkBook,
  pushIssue: (sheet: string, row: number, reason: string, solution: string) => void
): ParsedMatchOptionsData {
  const optSheetName = workbook.SheetNames.find((name) => isMatchOptionsSheet(name));
  if (!optSheetName) {
    return { blocks: [], globalMap: new Map(), globalOrderedList: [], sheetFound: false };
  }

  const sheet = workbook.Sheets[optSheetName];
  if (!sheet) {
    return { blocks: [], globalMap: new Map(), globalOrderedList: [], sheetFound: true };
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '', raw: false });
  const blocks: ParsedMatchOptionEntry[][] = [];
  let currentBlock: ParsedMatchOptionEntry[] = [];
  const globalMap = new Map<string, string>();
  const globalOrderedList: string[] = [];

  rows.forEach((row, rIdx) => {
    const rowNum = rIdx + 2;
    const kodeRaw = normalizeTextCell(getRowField(row, ['Kode Opsi', 'Kode', 'Opsi', 'Huruf']));
    const pilihan = normalizeTextCell(getRowField(row, ['Pilihan', 'Jawaban', 'Opsi Jawaban', 'Teks Pilihan']));

    if (!kodeRaw && !pilihan) {
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
        currentBlock = [];
      }
      return;
    }

    if (!kodeRaw || !pilihan) {
      pushIssue(
        optSheetName,
        rowNum,
        !kodeRaw
          ? `Kolom "Kode Opsi" pada baris ${rowNum} masih kosong.`
          : `Kolom "Pilihan" untuk Kode Opsi "${kodeRaw}" masih kosong.`,
        'Lengkapi kolom "Kode Opsi" (misal A, B, C) dan kolom "Pilihan" pada baris tersebut.'
      );
      return;
    }

    const kodeUpper = kodeRaw.toUpperCase();
    currentBlock.push({ rowNum, kode: kodeUpper, pilihan });
    globalMap.set(kodeUpper, pilihan);
    if (!globalOrderedList.includes(pilihan)) {
      globalOrderedList.push(pilihan);
    }
  });

  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  return { blocks, globalMap, globalOrderedList, sheetFound: true };
}

/**
 * Parses multi-sheet question Excel workbook (Template_Soal.xlsx) into validated Soal payloads
 * with detailed per-row failure reasons & solutions.
 */
export async function parseSoalExcelFile(
  file: File,
  mapelList: MataPelajaran[],
  fallbackMapelId?: string
): Promise<ParsedSoalImportResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellText: true, codepage: 65001 });

  const items: Partial<Soal>[] = [];
  const countsByType = {
    pg: 0,
    pg_kompleks: 0,
    pg_kategori: 0,
    menjodohkan: 0,
    essay: 0
  };
  const issues: SoalImportIssue[] = [];
  const warnings: string[] = [];
  let usedFallbackMapel = false;

  const pushIssue = (sheet: string, row: number, reason: string, solution: string) => {
    issues.push({ sheet, row, reason, solution });
    warnings.push(`Sheet "${sheet}" baris ${row}: ${reason} Solusi: ${solution}`);
  };

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    pushIssue(
      file.name,
      1,
      'File Excel tidak memiliki sheet data.',
      'Unduh ulang Template Excel (.xlsx) resmi lalu isi soal pada sheet yang tersedia.'
    );
    return { items, countsByType, warnings, issues, usedFallbackMapel };
  }

  // Pre-parse "Pilihan Jawaban Menjodohkan" first so "Menjodohkan" can cross-reference Kode Opsi -> Pilihan
  const matchOptionsData = parseMatchOptionsSheet(workbook, pushIssue);

  let dataSheetCount = 0;

  for (const sheetName of workbook.SheetNames) {
    if (isGuidanceSheet(sheetName) || isMatchOptionsSheet(sheetName)) continue;

    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '', raw: false });
    if (!rows || rows.length === 0) continue;

    const firstRowKeys = Object.keys(rows[0] || {}).map((k) => k.trim().toLowerCase());
    const hasPertanyaanHeader = firstRowKeys.some(
      (k) => k === 'pertanyaan' || k.includes('pertanyaan') || k === 'soal' || k === 'teks pertanyaan'
    );
    if (!hasPertanyaanHeader) {
      pushIssue(
        sheetName,
        1,
        'Kolom header "Pertanyaan" tidak ditemukan di baris pertama sheet ini.',
        'Pastikan baris ke-1 menggunakan nama kolom resmi templat (Pertanyaan, Jawaban A..E / Kunci).'
      );
      continue;
    }

    const sLower = sheetName.toLowerCase();
    const hasAnyRowContent = rows.some((row) => Object.values(row).some((v) => normalizeTextCell(v) !== ''));
    if (!hasAnyRowContent) continue;

    dataSheetCount++;

    // Helper to resolve target mapel/tingkat/bobot from row or active UI selection
    const resolveRowMeta = (row: Record<string, any>, rowNum: number) => {
      const rawNo = normalizeTextCell(getRowField(row, ['No Soal', 'Nomor', 'No']));
      const noUrut = rawNo ? Number(rawNo) || 0 : 0;
      const rawBobot = normalizeTextCell(getRowField(row, ['Bobot']));
      const parsedBobot = rawBobot ? Number(rawBobot) : 0;
      if (rawBobot && (!Number.isFinite(parsedBobot) || parsedBobot <= 0)) {
        pushIssue(
          sheetName,
          rowNum,
          `Nilai Bobot "${rawBobot}" tidak valid.`,
          'Isi kolom Bobot dengan angka positif (misal: 2 atau 4) atau hapus kolom opsional tersebut.'
        );
        return null;
      }

      const rawTingkat = normalizeTextCell(getRowField(row, ['Tingkat', 'Kelas']));
      const resolvedMapel = resolveMapelFromCell(
        getRowField(row, ['Mata Pelajaran', 'Mapel', 'ID Mapel']),
        rawTingkat,
        mapelList,
        fallbackMapelId
      );

      if (resolvedMapel.usedFallback) {
        usedFallbackMapel = true;
      }

      if (!resolvedMapel.mapel) {
        const missingName = resolvedMapel.unmatchedName;
        pushIssue(
          sheetName,
          rowNum,
          missingName
            ? `Mata pelajaran "${missingName}" tidak ditemukan di database.`
            : 'Belum ada Mata Pelajaran terdaftar di sistem.',
          missingName
            ? `Samakan nama Mata Pelajaran dengan data di menu Mata Pelajaran (misal: ${mapelList[0]?.nama || 'Matematika'}).`
            : 'Tambahkan minimal 1 Mata Pelajaran terlebih dahulu di menu Mata Pelajaran.'
        );
        return null;
      }

      return {
        noUrut,
        bobot: parsedBobot > 0 ? parsedBobot : 2,
        mapelObj: resolvedMapel.mapel,
        tingkat: rawTingkat || resolvedMapel.mapel.tingkat
      };
    };

    // --- SHEET TYPE 1: PG KATEGORI ---
    if (sLower.includes('kategori') || sLower.includes('b-s') || sLower.includes('benar')) {
      const isWideStatementFormat = hasAnyColumn(firstRowKeys, ['Pernyataan 1']);

      if (isWideStatementFormat) {
        rows.forEach((row, rIdx) => {
          const rowNum = rIdx + 2;
          if (!Object.values(row).some((v) => normalizeTextCell(v) !== '')) return;
          const pertanyaan = normalizeTextCell(getRowField(row, ['Pertanyaan', 'Teks Pertanyaan', 'Soal']));
          if (!pertanyaan) {
            pushIssue(
              sheetName,
              rowNum,
              'Kolom "Pertanyaan" kosong padahal baris ini berisi data.',
              'Isi kolom Pertanyaan atau hapus baris yang tidak terpakai.'
            );
            return;
          }
          const meta = resolveRowMeta(row, rowNum);
          if (!meta) return;

          const statements: OpsiPGKategoriItem[] = [];
          const keyMap: Record<string, 'Benar' | 'Salah'> = {};
          let invalidBoolReason = '';
          for (let i = 1; i <= 6; i++) {
            const stmt = normalizeTextCell(getRowField(row, [`Pernyataan ${i}`]));
            if (!stmt) continue;
            const sid = `S${statements.length + 1}`;
            const rawKey = getRowField(row, [`Kunci ${i} (Benar/Salah)`, `Kunci ${i}`]);
            const parsedBool = parseBoolKey(rawKey);
            if (!parsedBool) {
              invalidBoolReason = `Kunci untuk Pernyataan ${i} ("${normalizeTextCell(rawKey) || 'kosong'}") tidak valid.`;
              break;
            }
            statements.push({ id: sid, pernyataan: stmt });
            keyMap[sid] = parsedBool;
          }
          if (invalidBoolReason) {
            pushIssue(
              sheetName,
              rowNum,
              invalidBoolReason,
              'Isi Kunci dengan kata "Benar" atau "Salah" pada setiap pernyataan.'
            );
            return;
          }
          if (statements.length < 1) {
            pushIssue(
              sheetName,
              rowNum,
              'Belum ada pernyataan yang terisi untuk PG Kategori.',
              'Isi minimal 1 pernyataan beserta kunci Benar/Salah-nya.'
            );
            return;
          }
          items.push({
            noUrut: meta.noUrut,
            mapelId: meta.mapelObj.id,
            tingkat: meta.tingkat,
            tipe: 'pg_kategori',
            pertanyaan,
            opsiPGKategori: statements,
            kunciJawaban: keyMap,
            bobot: meta.bobot || 4
          });
          countsByType.pg_kategori++;
        });
      } else {
        // Exact Template_Soal format: Columns [Pertanyaan, Kunci] grouped by blank rows
        const blocks: Array<{ rowNum: number; row: Record<string, any>; pertanyaan: string; rawKunci: string }[]> = [];
        let curBlock: Array<{ rowNum: number; row: Record<string, any>; pertanyaan: string; rawKunci: string }> = [];

        rows.forEach((row, rIdx) => {
          const rowNum = rIdx + 2;
          const pText = normalizeTextCell(getRowField(row, ['Pertanyaan', 'Teks Pertanyaan', 'Soal']));
          const kText = normalizeTextCell(getRowField(row, ['Kunci']));

          if (!pText && !kText) {
            if (curBlock.length > 0) {
              blocks.push(curBlock);
              curBlock = [];
            }
            return;
          }

          if (!pText && kText) {
            pushIssue(
              sheetName,
              rowNum,
              `Kolom "Pertanyaan" kosong padahal kolom Kunci bernilai "${kText}".`,
              'Isi teks pernyataan pada kolom Pertanyaan di baris tersebut.'
            );
            return;
          }

          curBlock.push({ rowNum, row, pertanyaan: pText, rawKunci: kText });
        });
        if (curBlock.length > 0) blocks.push(curBlock);

        blocks.forEach((block) => {
          if (block.length === 0) return;
          const firstRow = block[0];
          const meta = resolveRowMeta(firstRow.row, firstRow.rowNum);
          if (!meta) return;

          // If the first row of a multi-row block has empty Kunci, treat it as question stem
          let startIndex = 0;
          let stem = 'Tentukan apakah pernyataan berikut Benar atau Salah:';
          if (block.length > 1 && !firstRow.rawKunci) {
            stem = firstRow.pertanyaan;
            startIndex = 1;
          }

          const statements: OpsiPGKategoriItem[] = [];
          const keyMap: Record<string, 'Benar' | 'Salah'> = {};
          let blockFailed = false;

          for (let i = startIndex; i < block.length; i++) {
            const entry = block[i];
            const parsedBool = parseBoolKey(entry.rawKunci);
            if (!parsedBool) {
              pushIssue(
                sheetName,
                entry.rowNum,
                `Kunci PG Kategori "${entry.rawKunci || 'kosong'}" untuk "${entry.pertanyaan}" tidak valid.`,
                'Isi kolom Kunci dengan kata "Benar" atau "Salah" pada setiap baris pernyataan.'
              );
              blockFailed = true;
              continue;
            }
            const sid = `S${statements.length + 1}`;
            statements.push({ id: sid, pernyataan: entry.pertanyaan });
            keyMap[sid] = parsedBool;
          }

          if (statements.length === 0 && !blockFailed) {
            pushIssue(
              sheetName,
              firstRow.rowNum,
              'Blok PG Kategori belum memiliki pernyataan dengan kunci Benar/Salah.',
              'Tambahkan baris pernyataan beserta kolom Kunci (Benar/Salah).'
            );
            return;
          }

          if (statements.length > 0) {
            items.push({
              noUrut: meta.noUrut,
              mapelId: meta.mapelObj.id,
              tingkat: meta.tingkat,
              tipe: 'pg_kategori',
              pertanyaan: stem,
              opsiPGKategori: statements,
              kunciJawaban: keyMap,
              bobot: meta.bobot || 4
            });
            countsByType.pg_kategori++;
          }
        });
      }
      continue;
    }

    // --- SHEET TYPE 2: MENJODOHKAN ---
    if (sLower.includes('jodoh')) {
      const hasInlineOptions =
        hasAnyColumn(firstRowKeys, ['Kiri 1', 'Kanan A', 'Kanan 1']);

      if (hasInlineOptions) {
        // Backward compatibility for Kiri 1..4 / Kanan A..D / Kunci 1..4
        rows.forEach((row, rIdx) => {
          const rowNum = rIdx + 2;
          if (!Object.values(row).some((v) => normalizeTextCell(v) !== '')) return;
          const pertanyaan = normalizeTextCell(getRowField(row, ['Pertanyaan', 'Teks Pertanyaan', 'Soal']));
          if (!pertanyaan) {
            pushIssue(
              sheetName,
              rowNum,
              'Kolom "Pertanyaan" kosong.',
              'Isi teks pertanyaan pada kolom Pertanyaan.'
            );
            return;
          }
          const meta = resolveRowMeta(row, rowNum);
          if (!meta) return;

          const rightLetters = ['A', 'B', 'C', 'D', 'E', 'F'];
          const kiriEntries: { idx: number; text: string }[] = [];
          for (let i = 1; i <= 6; i++) {
            const kText = normalizeTextCell(getRowField(row, [`Kiri ${i}`]));
            if (kText) kiriEntries.push({ idx: i, text: kText });
          }

          const kananMap = new Map<string, string>();
          const kananArr: string[] = [];
          rightLetters.forEach((l, idx) => {
            const rVal = normalizeTextCell(getRowField(row, [`Kanan ${l}`, `Kanan ${idx + 1}`]));
            if (rVal) {
              kananMap.set(l, rVal);
              kananMap.set(String(idx + 1), rVal);
              kananArr.push(rVal);
            }
          });

          if (kiriEntries.length < 2 || kananArr.length < 2) {
            pushIssue(
              sheetName,
              rowNum,
              'Soal Menjodohkan membutuhkan minimal 2 item Kiri dan 2 opsi Kanan.',
              'Lengkapi kolom Kiri 1-2, Kanan A-B, dan Kunci 1-2.'
            );
            return;
          }

          const keyMap: Record<string, string> = {};
          let keyErrorMsg = '';
          for (const kEntry of kiriEntries) {
            const rawKunci = normalizeTextCell(
              getRowField(row, [`Kunci ${kEntry.idx} (A/B/C/D)`, `Kunci ${kEntry.idx}`])
            );
            if (!rawKunci) {
              keyErrorMsg = `Kolom Kunci ${kEntry.idx} masih kosong.`;
              break;
            }
            const resolvedRight =
              kananMap.get(rawKunci.toUpperCase()) ||
              kananMap.get(rawKunci) ||
              kananArr.find((r) => r.toLowerCase() === rawKunci.toLowerCase());
            if (!resolvedRight) {
              keyErrorMsg = `Kunci ${kEntry.idx} ("${rawKunci}") tidak cocok dengan opsi Kanan yang terisi.`;
              break;
            }
            keyMap[kEntry.text] = resolvedRight;
          }

          if (keyErrorMsg) {
            pushIssue(sheetName, rowNum, keyErrorMsg, 'Pastikan Kunci merujuk huruf opsi Kanan (A/B/C/D).');
            return;
          }

          items.push({
            noUrut: meta.noUrut,
            mapelId: meta.mapelObj.id,
            tingkat: meta.tingkat,
            tipe: 'menjodohkan',
            pertanyaan,
            opsiMenjodohkan: { kiri: kiriEntries.map((e) => e.text), kanan: kananArr },
            kunciJawaban: keyMap,
            bobot: meta.bobot || 4
          });
          countsByType.menjodohkan++;
        });
      } else {
        // Exact Template_Soal format:
        // Sheet "Menjodohkan" (Pertanyaan | Kunci) cross-referenced against Sheet "Pilihan Jawaban Menjodohkan" (Kode Opsi | Pilihan)
        const matchBlocks: Array<{ rowNum: number; row: Record<string, any>; pertanyaan: string; rawKunci: string }[]> = [];
        let curBlock: Array<{ rowNum: number; row: Record<string, any>; pertanyaan: string; rawKunci: string }> = [];

        rows.forEach((row, rIdx) => {
          const rowNum = rIdx + 2;
          const pText = normalizeTextCell(getRowField(row, ['Pertanyaan', 'Teks Pertanyaan', 'Soal']));
          const kText = normalizeTextCell(getRowField(row, ['Kunci']));

          if (!pText && !kText) {
            if (curBlock.length > 0) {
              matchBlocks.push(curBlock);
              curBlock = [];
            }
            return;
          }

          if (!pText && kText) {
            pushIssue(
              sheetName,
              rowNum,
              `Kolom "Pertanyaan" kosong padahal Kunci bernilai "${kText}".`,
              'Isi pernyataan soal pada kolom Pertanyaan di baris tersebut.'
            );
            return;
          }

          curBlock.push({ rowNum, row, pertanyaan: pText, rawKunci: kText });
        });
        if (curBlock.length > 0) matchBlocks.push(curBlock);

        if (matchBlocks.length > 0 && (!matchOptionsData.sheetFound || matchOptionsData.globalMap.size === 0)) {
          pushIssue(
            sheetName,
            matchBlocks[0][0].rowNum,
            'Sheet "Pilihan Jawaban Menjodohkan" belum ditemukan atau masih kosong.',
            'Isi kolom "Kode Opsi" (A, B, C...) dan "Pilihan" di sheet "Pilihan Jawaban Menjodohkan" agar kunci menjodohkan dapat dicocokkan.'
          );
          continue;
        }

        const hasPerBlockOptions =
          matchOptionsData.blocks.length > 1 && matchOptionsData.blocks.length === matchBlocks.length;

        matchBlocks.forEach((block, blockIdx) => {
          if (block.length === 0) return;
          const firstRow = block[0];
          const meta = resolveRowMeta(firstRow.row, firstRow.rowNum);
          if (!meta) return;

          const activeOptMap = new Map<string, string>();
          const activeKananArr: string[] = [];
          if (hasPerBlockOptions) {
            matchOptionsData.blocks[blockIdx].forEach((opt) => {
              activeOptMap.set(opt.kode, opt.pilihan);
              if (!activeKananArr.includes(opt.pilihan)) activeKananArr.push(opt.pilihan);
            });
          } else {
            matchOptionsData.globalMap.forEach((val, key) => activeOptMap.set(key, val));
            activeKananArr.push(...matchOptionsData.globalOrderedList);
          }

          let startIndex = 0;
          let stem = 'Pasangkan pernyataan di sebelah kiri dengan pilihan jawaban yang tepat di sebelah kanan:';
          if (block.length > 1 && !firstRow.rawKunci) {
            stem = firstRow.pertanyaan;
            startIndex = 1;
          }

          const kiriList: string[] = [];
          const keyMap: Record<string, string> = {};

          for (let i = startIndex; i < block.length; i++) {
            const entry = block[i];
            if (!entry.rawKunci) {
              pushIssue(
                sheetName,
                entry.rowNum,
                `Kolom "Kunci" untuk "${entry.pertanyaan}" masih kosong.`,
                'Isi kolom Kunci dengan Kode Opsi (misal A, B, C) yang ada pada sheet "Pilihan Jawaban Menjodohkan".'
              );
              continue;
            }

            const codeUpper = entry.rawKunci.toUpperCase();
            const resolvedRight =
              activeOptMap.get(codeUpper) ||
              activeKananArr.find((p) => p.toLowerCase() === entry.rawKunci.toLowerCase());

            if (!resolvedRight) {
              pushIssue(
                sheetName,
                entry.rowNum,
                `Kode Kunci "${entry.rawKunci}" untuk "${entry.pertanyaan}" tidak ditemukan di sheet "Pilihan Jawaban Menjodohkan".`,
                `Tambahkan Kode Opsi "${codeUpper}" pada sheet "Pilihan Jawaban Menjodohkan", atau ubah Kunci ke salah satu kode yang tersedia (${Array.from(activeOptMap.keys()).join(', ') || '-'}).`
              );
              continue;
            }

            kiriList.push(entry.pertanyaan);
            keyMap[entry.pertanyaan] = resolvedRight;
          }

          if (kiriList.length === 0) {
            return;
          }

          items.push({
            noUrut: meta.noUrut,
            mapelId: meta.mapelObj.id,
            tingkat: meta.tingkat,
            tipe: 'menjodohkan',
            pertanyaan: stem,
            opsiMenjodohkan: {
              kiri: kiriList,
              kanan: activeKananArr
            },
            kunciJawaban: keyMap,
            bobot: meta.bobot || 4
          });
          countsByType.menjodohkan++;
        });
      }
      continue;
    }

    // --- SHEET TYPE 3, 4, 5: PG, PG KOMPLEKS, URAIAN / ESAI ---
    rows.forEach((row, rIdx) => {
      const rowNum = rIdx + 2;
      const allCellValues = Object.values(row).map((v) => normalizeTextCell(v));
      if (!allCellValues.some((v) => v !== '')) return;

      const pertanyaan = normalizeTextCell(getRowField(row, ['Pertanyaan', 'Teks Pertanyaan', 'Soal']));
      if (!pertanyaan) {
        pushIssue(
          sheetName,
          rowNum,
          'Kolom "Pertanyaan" masih kosong padahal baris ini berisi data.',
          'Isi teks pertanyaan pada kolom Pertanyaan atau hapus baris yang tidak diperlukan.'
        );
        return;
      }

      const meta = resolveRowMeta(row, rowNum);
      if (!meta) return;

      if (sLower.includes('kompleks')) {
        const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
        const letterToOption = new Map<string, string>();
        const opsiArr: string[] = [];

        letters.forEach((l) => {
          const val = normalizeTextCell(getRowField(row, [`Jawaban ${l}`, `Opsi ${l}`]));
          if (val !== '') {
            letterToOption.set(l, val);
            opsiArr.push(val);
          }
        });

        if (opsiArr.length < 2) {
          pushIssue(
            sheetName,
            rowNum,
            `Pilihan Ganda Kompleks hanya memiliki ${opsiArr.length} jawaban terisi (minimal 2).`,
            'Isi minimal kolom Jawaban A dan Jawaban B.'
          );
          return;
        }

        const rawKey = normalizeTextCell(getRowField(row, ['Kunci (Misal: A,C)', 'Kunci']));
        if (!rawKey) {
          pushIssue(
            sheetName,
            rowNum,
            'Kolom "Kunci" Pilihan Ganda Kompleks kosong.',
            'Isi kolom Kunci dengan huruf jawaban yang benar (contoh: CE atau C,E).'
          );
          return;
        }

        // Parse both "CE" and "C,E" / "C;E" / "C E"
        const tokens = /[,;\s]+/.test(rawKey)
          ? rawKey.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean)
          : /^[A-Fa-f]{1,6}$/.test(rawKey)
            ? rawKey.split('')
            : [rawKey];

        const selectedKeys: string[] = [];
        const invalidTokens: string[] = [];
        tokens.forEach((token) => {
          const upper = token.toUpperCase();
          if (letterToOption.has(upper)) {
            const optText = letterToOption.get(upper)!;
            if (!selectedKeys.includes(optText)) selectedKeys.push(optText);
          } else if (opsiArr.includes(token)) {
            if (!selectedKeys.includes(token)) selectedKeys.push(token);
          } else {
            invalidTokens.push(token);
          }
        });

        if (selectedKeys.length === 0 || invalidTokens.length > 0) {
          pushIssue(
            sheetName,
            rowNum,
            `Kunci "${rawKey}" tidak cocok dengan Jawaban A..E yang terisi (${invalidTokens.join(', ') || 'kosong'}).`,
            'Pastikan huruf pada kolom Kunci (misal CE atau A,C) merujuk ke kolom Jawaban A..E yang terisi.'
          );
          return;
        }

        items.push({
          noUrut: meta.noUrut,
          mapelId: meta.mapelObj.id,
          tingkat: meta.tingkat,
          tipe: 'pg_kompleks',
          pertanyaan,
          opsiPGKompleks: opsiArr,
          kunciJawaban: selectedKeys,
          bobot: meta.bobot || 3
        });
        countsByType.pg_kompleks++;
      } else if (sLower.includes('esai') || sLower.includes('essay') || sLower.includes('uraian')) {
        const kunciEssay = normalizeTextCell(getRowField(row, ['Kunci', 'Kata Kunci Penilaian', 'Kata Kunci']));
        items.push({
          noUrut: meta.noUrut,
          mapelId: meta.mapelObj.id,
          tingkat: meta.tingkat,
          tipe: 'essay',
          pertanyaan,
          kunciJawaban: kunciEssay,
          bobot: meta.bobot || 5
        });
        countsByType.essay++;
      } else {
        // Default: Pilihan Ganda
        const letters = ['A', 'B', 'C', 'D', 'E'];
        const letterMap = new Map<string, string>();
        const opsiArr: string[] = [];

        letters.forEach((l) => {
          const val = normalizeTextCell(getRowField(row, [`Jawaban ${l}`, `Opsi ${l}`]));
          if (val !== '') {
            letterMap.set(l, val);
            opsiArr.push(val);
          }
        });

        if (opsiArr.length < 2) {
          pushIssue(
            sheetName,
            rowNum,
            `Pilihan Ganda hanya memiliki ${opsiArr.length} jawaban terisi (minimal 2).`,
            'Isi minimal kolom Jawaban A dan Jawaban B pada sheet Pilihan Ganda.'
          );
          return;
        }

        const rawKey = normalizeTextCell(getRowField(row, ['Kunci (A/B/C/D/E)', 'Kunci']));
        if (!rawKey) {
          pushIssue(
            sheetName,
            rowNum,
            'Kolom "Kunci" masih kosong.',
            'Isi kolom Kunci dengan huruf A, B, C, D, atau E sesuai kolom jawaban.'
          );
          return;
        }

        const resolvedKey = letterMap.get(rawKey.toUpperCase()) || (opsiArr.includes(rawKey) ? rawKey : '');
        if (!resolvedKey) {
          pushIssue(
            sheetName,
            rowNum,
            `Kunci jawaban "${rawKey}" tidak cocok dengan kolom Jawaban A..E yang terisi.`,
            'Isi kolom Kunci dengan huruf (A, B, C, D, atau E) yang kolom jawabannya tidak kosong.'
          );
          return;
        }

        items.push({
          noUrut: meta.noUrut,
          mapelId: meta.mapelObj.id,
          tingkat: meta.tingkat,
          tipe: 'pg',
          pertanyaan,
          opsiPG: opsiArr,
          kunciJawaban: resolvedKey,
          bobot: meta.bobot || 2
        });
        countsByType.pg++;
      }
    });
  }

  if (dataSheetCount === 0 && issues.length === 0) {
    pushIssue(
      file.name,
      1,
      'Tidak ditemukan baris soal di dalam sheet mana pun.',
      'Unduh Template_Soal.xlsx resmi dan isi soal mulai baris ke-2 di bawah judul kolom.'
    );
  } else if (items.length === 0 && issues.length === 0) {
    pushIssue(
      file.name,
      2,
      'Semua baris pada file Excel kosong atau belum berisi Pertanyaan.',
      'Tambahkan minimal 1 butir soal di baris ke-2 atau berikutnya pada sheet tipe soal yang diinginkan.'
    );
  }

  return { items, countsByType, warnings, issues, usedFallbackMapel };
}

function indexToExcelOptionCode(idx: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (idx < letters.length) return letters[idx];
  const first = Math.floor(idx / letters.length) - 1;
  const second = idx % letters.length;
  return `${letters[first] || 'Z'}${letters[second]}`;
}

/**
 * Builds an Excel Workbook matching the exact 6-sheet Template_Soal.xlsx format
 * from currently filtered/displayed Bank Soal questions so exported files can be edited
 * and re-imported via parseSoalExcelFile without data loss.
 */
export function buildBankSoalExportWorkbook(soalList: Soal[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const lettersPG = ['A', 'B', 'C', 'D', 'E', 'F'];

  // 1. Pilihan Ganda
  const pgRows: any[][] = [
    ['Pertanyaan', 'Jawaban A', 'Jawaban B', 'Jawaban C', 'Jawaban D', 'Jawaban E', 'Kunci']
  ];
  soalList
    .filter((s) => s.tipe === 'pg')
    .forEach((s) => {
      const opsi = Array.isArray(s.opsiPG) ? s.opsiPG : [];
      const keyStr = String(s.kunciJawaban || '').trim();
      let keyLetterIdx = opsi.findIndex((o) => o === keyStr || o.trim() === keyStr);
      if (keyLetterIdx === -1 && /^[A-Ea-e]$/.test(keyStr)) {
        keyLetterIdx = keyStr.toUpperCase().charCodeAt(0) - 65;
      }
      const keyLetter = keyLetterIdx >= 0 ? (lettersPG[keyLetterIdx] || 'A') : 'A';
      pgRows.push([
        s.pertanyaan || '',
        opsi[0] ?? '',
        opsi[1] ?? '',
        opsi[2] ?? '',
        opsi[3] ?? '',
        opsi[4] ?? '',
        keyLetter
      ]);
    });
  const wsPG = XLSX.utils.aoa_to_sheet(pgRows);
  wsPG['!cols'] = [{ wch: 64 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, wsPG, 'Pilihan Ganda');

  // 2. Pilihan Ganda Kompleks
  const pgkQuestions = soalList.filter((s) => s.tipe === 'pg_kompleks');
  const includeF = pgkQuestions.some((s) => (s.opsiPGKompleks?.length || 0) > 5);
  const pgkHeader = includeF
    ? ['Pertanyaan', 'Jawaban A', 'Jawaban B', 'Jawaban C', 'Jawaban D', 'Jawaban E', 'Jawaban F', 'Kunci']
    : ['Pertanyaan', 'Jawaban A', 'Jawaban B', 'Jawaban C', 'Jawaban D', 'Jawaban E', 'Kunci'];
  const pgkRows: any[][] = [pgkHeader];

  pgkQuestions.forEach((s) => {
    const opsi = Array.isArray(s.opsiPGKompleks) ? s.opsiPGKompleks : [];
    const kunciArr = Array.isArray(s.kunciJawaban) ? s.kunciJawaban.map((k) => String(k).trim()) : [];
    const matchedLetters: string[] = [];
    opsi.forEach((opt, idx) => {
      if (kunciArr.includes(opt.trim()) || kunciArr.includes(lettersPG[idx])) {
        if (lettersPG[idx]) matchedLetters.push(lettersPG[idx]);
      }
    });
    const row = [
      s.pertanyaan || '',
      opsi[0] ?? '',
      opsi[1] ?? '',
      opsi[2] ?? '',
      opsi[3] ?? '',
      opsi[4] ?? ''
    ];
    if (includeF) row.push(opsi[5] ?? '');
    row.push(matchedLetters.join('') || 'A');
    pgkRows.push(row);
  });
  const wsPGK = XLSX.utils.aoa_to_sheet(pgkRows);
  wsPGK['!cols'] = includeF
    ? [{ wch: 64 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 12 }]
    : [{ wch: 64 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, wsPGK, 'Pilihan Ganda Kompleks');

  // 3. PG Kategori
  const pgCatRows: any[][] = [['Pertanyaan', 'Kunci']];
  const pgCatQuestions = soalList.filter((s) => s.tipe === 'pg_kategori');
  pgCatQuestions.forEach((s, qIdx) => {
    if (qIdx > 0) pgCatRows.push(['', '']);
    pgCatRows.push([s.pertanyaan || 'Tentukan apakah pernyataan berikut Benar atau Salah:', '']);
    const statements = Array.isArray(s.opsiPGKategori) ? s.opsiPGKategori : [];
    const keyObj = s.kunciJawaban && typeof s.kunciJawaban === 'object' ? s.kunciJawaban : {};
    statements.forEach((st) => {
      const val = keyObj[st.id] === 'Salah' ? 'Salah' : 'Benar';
      pgCatRows.push([st.pernyataan || '', val]);
    });
  });
  const wsPGCat = XLSX.utils.aoa_to_sheet(pgCatRows);
  wsPGCat['!cols'] = [{ wch: 76 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsPGCat, 'PG Kategori');

  // 4 & 5. Menjodohkan + Pilihan Jawaban Menjodohkan (dipisah baris kosong per soal agar multi-soal round-trip presisi)
  const matchRows: any[][] = [['Pertanyaan', 'Kunci']];
  const matchOptRows: any[][] = [['Kode Opsi', 'Pilihan']];
  const matchQuestions = soalList.filter((s) => s.tipe === 'menjodohkan');
  matchQuestions.forEach((s, qIdx) => {
    if (qIdx > 0) {
      matchRows.push(['', '']);
      matchOptRows.push(['', '']);
    }
    const keyObj = s.kunciJawaban && typeof s.kunciJawaban === 'object' ? s.kunciJawaban : {};
    const kiriList =
      s.opsiMenjodohkan?.kiri && s.opsiMenjodohkan.kiri.length > 0
        ? s.opsiMenjodohkan.kiri
        : Object.keys(keyObj);
    const kananList =
      s.opsiMenjodohkan?.kanan && s.opsiMenjodohkan.kanan.length > 0
        ? s.opsiMenjodohkan.kanan
        : Array.from(new Set(Object.values(keyObj).map(String)));

    kananList.forEach((kananText, rIdx) => {
      matchOptRows.push([indexToExcelOptionCode(rIdx), kananText]);
    });

    matchRows.push([
      s.pertanyaan || 'Pasangkan pernyataan di sebelah kiri dengan pilihan jawaban yang tepat di sebelah kanan:',
      ''
    ]);
    kiriList.forEach((kiriText) => {
      const expectedRight = String(keyObj[kiriText] ?? '');
      const rightIdx = kananList.findIndex(
        (r) => r === expectedRight || r.trim() === expectedRight.trim()
      );
      const code = rightIdx >= 0 ? indexToExcelOptionCode(rightIdx) : expectedRight;
      matchRows.push([kiriText, code]);
    });
  });
  const wsMatch = XLSX.utils.aoa_to_sheet(matchRows);
  wsMatch['!cols'] = [{ wch: 68 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, wsMatch, 'Menjodohkan');

  const wsMatchOpt = XLSX.utils.aoa_to_sheet(matchOptRows);
  wsMatchOpt['!cols'] = [{ wch: 14 }, { wch: 44 }];
  XLSX.utils.book_append_sheet(wb, wsMatchOpt, 'Pilihan Jawaban Menjodohkan');

  // 6. Uraian
  const essayRows: any[][] = [['Pertanyaan', 'Kunci']];
  soalList
    .filter((s) => s.tipe === 'essay')
    .forEach((s) => {
      essayRows.push([s.pertanyaan || '', String(s.kunciJawaban ?? '')]);
    });
  const wsEssay = XLSX.utils.aoa_to_sheet(essayRows);
  wsEssay['!cols'] = [{ wch: 78 }, { wch: 52 }];
  XLSX.utils.book_append_sheet(wb, wsEssay, 'Uraian');

  return wb;
}

export function exportSoalToTemplateExcel(
  soalList: Soal[],
  options?: { filterMapelLabel?: string; filterTingkatLabel?: string }
) {
  const wb = buildBankSoalExportWorkbook(soalList);
  const safeSlug = (str: string) =>
    str
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'Semua';
  const mapelSlug = options?.filterMapelLabel ? safeSlug(options.filterMapelLabel) : 'Semua';
  const tingkatSlug = options?.filterTingkatLabel ? safeSlug(options.filterTingkatLabel) : 'Semua';
  const dateSlug = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Bank_Soal_${mapelSlug}_${tingkatSlug}_${dateSlug}.xlsx`);
}

