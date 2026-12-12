-- =========================================================================
-- SKEMA DATABASE MYSQL / MARIADB (CBT PRO 2026 - HOSTING PHP)
-- Otomatis dibuat saat buka setup.php atau akses pertama kali,
-- atau bisa diimpor manual di Virtualmin (Edit Databases) / phpMyAdmin.
-- =========================================================================

SET NAMES utf8mb4;
SET time_zone = '+07:00';

CREATE TABLE IF NOT EXISTS `config` (
  `id` INT NOT NULL PRIMARY KEY DEFAULT 1,
  `nama_sekolah` VARCHAR(255) NOT NULL DEFAULT 'SMK NEGERI INDONESIA',
  `judul_kegiatan` VARCHAR(255) NOT NULL DEFAULT 'ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT',
  `logo_id` LONGTEXT NULL,
  `anti_cheat` VARCHAR(16) NOT NULL DEFAULT 'On',
  `fullscreen` VARCHAR(16) NOT NULL DEFAULT 'On',
  `tampil_nilai` VARCHAR(16) NOT NULL DEFAULT 'Off',
  `auto_submit_exit` VARCHAR(16) NOT NULL DEFAULT 'Off',
  `staff_creds_json` LONGTEXT NULL,
  `meta_json` LONGTEXT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `config` (`id`, `nama_sekolah`, `judul_kegiatan`, `anti_cheat`, `fullscreen`, `tampil_nilai`, `auto_submit_exit`)
VALUES (1, 'SMK NEGERI INDONESIA', 'ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT', 'On', 'On', 'Off', 'Off');

CREATE TABLE IF NOT EXISTS `siswa` (
  `nis` VARCHAR(64) NOT NULL PRIMARY KEY,
  `nama` VARCHAR(255) NOT NULL,
  `kelas` VARCHAR(64) NOT NULL DEFAULT '',
  `tingkat` VARCHAR(16) NOT NULL DEFAULT '10',
  `konsentrasi` VARCHAR(128) NOT NULL DEFAULT 'Umum',
  `password` VARCHAR(255) NOT NULL DEFAULT '',
  `status_blokir` VARCHAR(64) NOT NULL DEFAULT '',
  `pelanggaran` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_siswa_tingkat_kelas` (`tingkat`, `kelas`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mapel` (
  `id_mapel` VARCHAR(64) NOT NULL PRIMARY KEY,
  `nama_mapel` VARCHAR(255) NOT NULL,
  `tingkat` VARCHAR(16) NOT NULL DEFAULT '10',
  `status_aktif` VARCHAR(32) NOT NULL DEFAULT 'Tidak Aktif',
  `jadwal` VARCHAR(64) NOT NULL DEFAULT '',
  `jadwal_selesai` VARCHAR(64) NOT NULL DEFAULT '',
  `auto_jadwal` VARCHAR(32) NOT NULL DEFAULT 'Otomatis',
  `durasi` INT NOT NULL DEFAULT 60,
  `acak_soal` VARCHAR(16) NOT NULL DEFAULT 'Urut',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_mapel_tingkat_aktif` (`tingkat`, `status_aktif`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `soal` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `no_urut` INT NOT NULL DEFAULT 1,
  `id_mapel` VARCHAR(64) NOT NULL,
  `tingkat` VARCHAR(16) NOT NULL DEFAULT '10',
  `tipe` VARCHAR(64) NOT NULL DEFAULT 'Pilihan Ganda',
  `pertanyaan` LONGTEXT NOT NULL,
  `opsi` LONGTEXT NULL,
  `kunci` LONGTEXT NULL,
  `bobot` DOUBLE NOT NULL DEFAULT 1,
  `gambar` LONGTEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_soal_mapel_urut` (`id_mapel`, `no_urut`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sesi_ujian` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `nis` VARCHAR(64) NOT NULL,
  `id_mapel` VARCHAR(64) NOT NULL,
  `status` VARCHAR(64) NOT NULL DEFAULT 'Sedang Mengerjakan',
  `waktu_mulai` VARCHAR(64) NOT NULL,
  `waktu_selesai` VARCHAR(64) NULL,
  `jawaban_draft` LONGTEXT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_sesi_nis_mapel` (`nis`, `id_mapel`),
  INDEX `idx_sesi_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `hasil` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `nis` VARCHAR(64) NOT NULL,
  `nama` VARCHAR(255) NOT NULL DEFAULT '',
  `kelas` VARCHAR(64) NOT NULL DEFAULT '',
  `tingkat` VARCHAR(16) NOT NULL DEFAULT '10',
  `id_mapel` VARCHAR(64) NOT NULL,
  `skor` INT NOT NULL DEFAULT 0,
  `waktu_selesai` VARCHAR(64) NOT NULL,
  `jawaban_detail` LONGTEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_hasil_nis_mapel` (`nis`, `id_mapel`),
  INDEX `idx_hasil_mapel` (`id_mapel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
