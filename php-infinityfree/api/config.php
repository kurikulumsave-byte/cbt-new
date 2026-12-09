<?php
/**
 * Konfigurasi Koneksi MySQL & Pengaturan Server PHP (InfinityFree Edition)
 *
 * PETUNJUK PENGISIAN:
 * Ambil data MySQL dari Control Panel InfinityFree -> menu "MySQL Databases"
 * dan ganti nilai di bawah sebelum atau sesudah upload ke htdocs/api/config.php.
 */

return [
  // Kredensial MySQL InfinityFree (Contoh Host: sql102.infinityfree.com)
  'db_host' => 'localhost',
  'db_port' => '3306',
  'db_name' => 'if0_xxxxxxxx_cbt',
  'db_user' => 'if0_xxxxxxxx',
  'db_pass' => 'GANTI_PASSWORD_MYSQL_ANDA',

  // Kunci rahasia untuk menandatangani token sesi login (wajib diganti teks acak panjang)
  'app_secret' => 'GANTI_DENGAN_TEKS_ACAK_PANJANG_MIN_32_KARAKTER_2026',

  // Akun login default Admin & Guru/Pengawas (bisa diubah lagi di menu Pengaturan aplikasi)
  'admin_username' => 'admin',
  'admin_password' => 'admin123',
  'guru_username'  => 'guru',
  'guru_password'  => 'guru123',

  // PIN Developer Console (klik tulisan "dev." 7 kali di halaman login)
  'developer_pin'  => '123456',

  // Opsional: API Key Gemini untuk fitur Generator Soal AI (kosongkan jika tidak dipakai)
  'gemini_api_key' => '',

  // Info Identitas Database (ditampilkan di Pengaturan > Basis Data)
  'hosting_label'  => 'MySQL InfinityFree',
  'owner_email'    => ''
];
