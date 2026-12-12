<?php
/**
 * Konfigurasi Koneksi MySQL & Pengaturan Server PHP
 *
 * CARA PENGISIAN MUDAH:
 * 1. Cara otomatis (disarankan): Upload semua file lalu buka https://domain-anda.com/setup.php
 * 2. Cara manual: Buat database di menu "Edit Databases" Virtualmin,
 *    lalu isi db_name, db_user, dan db_pass di bawah ini.
 */

return [
  // Kredensial MySQL Hosting (di Virtualmin / cPanel / XAMPP biasanya 'localhost')
  'db_host' => 'localhost',
  'db_port' => '3306',
  'db_name' => 'NAMA_DATABASE_ANDA',
  'db_user' => 'USER_DATABASE_ANDA',
  'db_pass' => 'PASSWORD_DATABASE_ANDA',

  // Kunci rahasia token login (otomatis dibuatkan oleh setup.php, atau ganti teks acak 32+ karakter)
  'app_secret' => 'GANTI_DENGAN_TEKS_ACAK_PANJANG_MIN_32_KARAKTER_2026',

  // Akun login awal Admin & Guru/Pengawas (bisa diubah lagi dari menu Pengaturan aplikasi)
  'admin_username' => 'admin',
  'admin_password' => 'admin123',
  'guru_username'  => 'guru',
  'guru_password'  => 'guru123',

  // Opsional: API Key Gemini untuk fitur AI Pembuat Soal (kosongkan jika tidak dipakai)
  'gemini_api_key' => '',

  // Kuota disk hosting dalam GB (sesuaikan dengan paket hosting, misal 5 GB di Virtualmin)
  'hosting_quota_gb' => 5,

  // Label info server
  'hosting_label'  => 'MySQL Hosting',
  'owner_email'    => ''
];
