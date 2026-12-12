/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Siswa {
  NIS: string;
  nama: string;
  kelas: string;
  tingkat: string; // "10" | "11" | "12"
  konsentrasiKeahlian: string;
  password?: string;
  statusBlokir?: string;
  statusUjian?: 'belum' | 'mengerjakan' | 'selesai';
  mapelSedangDikerjakan?: string;
  sisaWaktuDetik?: number;
  cheatAttempts?: number;
}

export interface MataPelajaran {
  id: string;
  nama: string;
  tingkat: string; // "10" | "11" | "12"
  aktif: boolean;
  jadwal: string; // ISO string or datetime-local value (WIB)
  jadwalSelesai?: string; // Optional end datetime-local value (WIB)
  autoJadwal?: 'Otomatis' | 'Manual';
  durasi: number; // in minutes
  acakSoal: boolean;
  waveNumber?: number;
  totalWaves?: number;
  waveUnlockAt?: string;
  waveOffsetMinutes?: number;
  updatedAt?: string;
}

export type TipeSoal = 'pg' | 'pg_kompleks' | 'pg_kategori' | 'menjodohkan' | 'essay';

export interface OpsiMenjodohkan {
  kiri: string[];
  kanan: string[];
}

export interface OpsiPGKategoriItem {
  id: string; // "S1", "S2", ...
  pernyataan: string;
}

export interface Soal {
  id: string;
  noUrut: number;
  mapelId: string;
  tingkat: string; // "10" | "11" | "12"
  tipe: TipeSoal;
  pertanyaan: string; // supports HTML/text
  opsiPG?: string[]; // exactly 5 items if PG
  opsiMenjodohkan?: OpsiMenjodohkan;
  opsiPGKompleks?: string[];
  opsiPGKategori?: OpsiPGKategoriItem[];
  kunciJawaban: any; // string for PG/Essay, string[] for complex, Record<string, string> for matching & pg_kategori
  bobot: number;
  image?: string; // Base64 or URL
}

export interface HasilUjian {
  id: string;
  NIS: string;
  namaSiswa: string;
  kelasSiswa: string;
  tingkatSiswa: string;
  konsentrasiKeahlian: string;
  mapelId: string;
  namaMapel: string;
  jawabanSiswa: Record<string, any>; // questionId -> answer
  nilai: number;
  status: 'selesai' | 'curang' | 'kehabisan_waktu';
  waktuSelesai: string;
}

export interface Pengaturan {
  namaSekolah: string;
  judulKegiatan: string;
  logoSekolah: string; // Base64 representation or URL
  antiKecuranganAktif?: boolean;
  layarPenuhAktif?: boolean;
  tampilNilai?: boolean;
  autoSubmitExit?: boolean;
  gelombangAktif?: boolean;
  gelombangJedaMenit?: number;
  gelombangJumlah?: number;
  gelombangOffsetJenjangMenit?: number;
  // Pengaturan 2 Sesi (Login, Muat Soal & Kirim Jawaban)
  sesiModeAktif?: boolean;
  sesiPembagian?: 'otomatis' | 'kelas';
  sesi1Kelas?: string[];
  sesiKontrolMode?: 'manual' | 'jadwal';
  sesiAktifManual?: '1' | '2' | 'semua';
  sesi1JamMulai?: string;
  sesi1JamSelesai?: string;
  sesi2JamMulai?: string;
  sesi2JamSelesai?: string;
  antreanMuatDanKirimDetik?: number;
}

export interface TingkatKelas {
  id_tingkat: string;
  nama_tingkat: string;
  urutan: number;
  status: string;
}

export interface MonitoringSession {
  NIS: string;
  nama: string;
  kelas: string;
  tingkat: string;
  mapelId: string;
  namaMapel: string;
  status: 'belum' | 'mengerjakan' | 'selesai' | 'curang' | 'kehabisan_waktu';
  sisaWaktuDetik: number;
  cheatAttempts: number;
  lastActive: string;
}

export interface SusulanItem {
  NIS: string;
  nama: string;
  kelas: string;
  tingkat: string;
  konsentrasiKeahlian: string;
  mapelId: string;
  namaMapel: string;
  jadwal: string;
  statusSusulan: 'belum_mengerjakan' | 'curang' | 'kehabisan_waktu' | 'sedang_mengerjakan';
  pelanggaran: number;
  keterangan: string;
}

export interface SusulanCompletedItem {
  NIS: string;
  nama: string;
  kelas: string;
  tingkat: string;
  konsentrasiKeahlian: string;
  mapelId: string;
  namaMapel: string;
  jadwal: string;
  statusSusulan: 'sudah_selesai';
  pelanggaran: number;
  keterangan: string;
  waktuSelesai?: string;
  skor?: number;
}

export interface SusulanCellStat {
  mapelId: string;
  namaMapel: string;
  tingkat: string;
  kelas: string;
  konsentrasiKeahlian: string;
  totalWajib: number;
  sudahSelesai: number;
}

export interface ScoreDistributionBucket {
  label: string;
  range: string;
  count: number;
  percentage: number;
  colorKey: 'danger' | 'warn' | 'amber' | 'info' | 'success';
}

export interface MapelScoreSummary {
  mapelId: string;
  namaMapel: string;
  tingkat: string;
  peserta: number;
  avg: number;
  min: number;
  max: number;
  passCount: number;
  passRate: number;
}

export interface DashboardAnalyticsData {
  totalHasil: number;
  avgScore: number;
  maxScore: number;
  minScore: number;
  passCount: number;
  passRate: number;
  remedialCount: number;
  statusCounts: {
    selesai: number;
    kehabisanWaktu: number;
    curang: number;
  };
  distribution: ScoreDistributionBucket[];
  perMapel: MapelScoreSummary[];
}
