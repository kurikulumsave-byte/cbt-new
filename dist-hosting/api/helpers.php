<?php
/**
 * Helper PDO, Keamanan Sesi, Penjadwalan WIB, Mapper, dan Penilaian Otomatis (PHP + MySQL)
 */

date_default_timezone_set('Asia/Jakarta');

function cbt_json($data, int $status = 200): void {
  http_response_code($status);
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function cbt_read_json(): array {
  $raw = file_get_contents('php://input');
  if (!$raw) return [];
  $decoded = json_decode($raw, true);
  return is_array($decoded) ? $decoded : [];
}

function cbt_pdo(array $cfg): PDO {
  static $pdo = null;
  if ($pdo instanceof PDO) return $pdo;

  $host = $cfg['db_host'] ?? 'localhost';
  $port = $cfg['db_port'] ?? '3306';
  $name = $cfg['db_name'] ?? '';
  $user = $cfg['db_user'] ?? '';
  $pass = $cfg['db_pass'] ?? '';

  $dsn = "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4";
  $pdo = new PDO($dsn, $user, $pass, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false
  ]);
  $pdo->exec("SET time_zone = '+07:00'");
  return $pdo;
}

function cbt_ensure_schema(PDO $pdo): void {
  $statements = [
    "CREATE TABLE IF NOT EXISTS `config` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    "INSERT IGNORE INTO `config` (`id`, `nama_sekolah`, `judul_kegiatan`, `anti_cheat`, `fullscreen`, `tampil_nilai`, `auto_submit_exit`)
     VALUES (1, 'SMK NEGERI INDONESIA', 'ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT', 'On', 'On', 'Off', 'Off')",
    "CREATE TABLE IF NOT EXISTS `siswa` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `mapel` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `soal` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `sesi_ujian` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `hasil` (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  ];
  foreach ($statements as $sql) {
    $pdo->exec($sql);
  }
}

function cbt_b64u_encode(string $raw): string {
  return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
}

function cbt_b64u_decode(string $b64): string {
  $pad = strlen($b64) % 4;
  if ($pad > 0) $b64 .= str_repeat('=', 4 - $pad);
  $res = base64_decode(strtr($b64, '-_', '+/'), true);
  return $res === false ? '' : $res;
}

function cbt_sign_token(array $payload, string $secret): string {
  $body = cbt_b64u_encode(json_encode($payload, JSON_UNESCAPED_UNICODE));
  $sig = cbt_b64u_encode(hash_hmac('sha256', $body, $secret, true));
  return $body . '.' . $sig;
}

function cbt_verify_token(string $token, string $secret): ?array {
  $parts = explode('.', trim($token));
  if (count($parts) !== 2) return null;
  [$body, $sig] = $parts;
  if ($body === '' || $sig === '') return null;
  $expected = cbt_b64u_encode(hash_hmac('sha256', $body, $secret, true));
  if (!hash_equals($expected, $sig)) return null;
  $decoded = json_decode(cbt_b64u_decode($body), true);
  if (!is_array($decoded)) return null;
  if (isset($decoded['exp']) && time() > (int)$decoded['exp']) return null;
  return $decoded;
}

function cbt_get_request_token(): string {
  $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
  if (!$auth && function_exists('apache_request_headers')) {
    $headers = apache_request_headers();
    foreach ($headers as $k => $v) {
      if (strtolower($k) === 'authorization') {
        $auth = $v;
        break;
      }
    }
  }
  if ($auth && stripos($auth, 'Bearer ') === 0) {
    return trim(substr($auth, 7));
  }
  if (!empty($_COOKIE['cbt_session'])) {
    return trim((string)$_COOKIE['cbt_session']);
  }
  return '';
}

function cbt_is_https(): bool {
  if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') return true;
  if (!empty($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string)$_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https') return true;
  return (int)($_SERVER['SERVER_PORT'] ?? 80) === 443;
}

function cbt_set_session_cookie(string $token, int $ttlSeconds = 43200): void {
  $isHttps = cbt_is_https();
  setcookie('cbt_session', $token, [
    'expires' => time() + $ttlSeconds,
    'path' => '/',
    'secure' => $isHttps,
    'httponly' => true,
    'samesite' => 'Lax'
  ]);
}

function cbt_clear_session_cookie(): void {
  $isHttps = cbt_is_https();
  setcookie('cbt_session', '', [
    'expires' => time() - 3600,
    'path' => '/',
    'secure' => $isHttps,
    'httponly' => true,
    'samesite' => 'Lax'
  ]);
}

function cbt_parse_wib_ts(?string $dtStr): ?int {
  if ($dtStr === null) return null;
  $clean = trim($dtStr);
  if ($clean === '') return null;
  if (preg_match('/([zZ]|[+-]\d{2}:\d{2})$/', $clean)) {
    $ts = strtotime($clean);
    return $ts === false ? null : $ts;
  }
  $normalized = strlen($clean) === 16 ? ($clean . ':00+07:00') : ($clean . '+07:00');
  $ts = strtotime($normalized);
  return $ts === false ? null : $ts;
}

function cbt_now_iso(): string {
  return gmdate('Y-m-d\TH:i:s.000\Z');
}

function cbt_sync_auto_schedules(PDO $pdo): void {
  try {
    $stmt = $pdo->query("SELECT id_mapel, status_aktif, jadwal, jadwal_selesai FROM mapel WHERE auto_jadwal = 'Otomatis'");
    $rows = $stmt->fetchAll();
    if (!$rows) return;
    $now = time();
    $upd = $pdo->prepare("UPDATE mapel SET status_aktif = ?, updated_at = NOW() WHERE id_mapel = ?");
    foreach ($rows as $m) {
      $startTs = cbt_parse_wib_ts($m['jadwal'] ?? '');
      if ($startTs === null) continue;
      $endTs = cbt_parse_wib_ts($m['jadwal_selesai'] ?? '');
      $active = $endTs !== null ? ($now >= $startTs && $now <= $endTs) : ($now >= $startTs);
      $target = $active ? 'Aktif' : 'Tidak Aktif';
      if (($m['status_aktif'] ?? '') !== $target) {
        $upd->execute([$target, $m['id_mapel']]);
      }
    }
  } catch (Throwable $e) {
    // Abaikan jika tabel belum dibuat
  }
}

function cbt_default_session_split(): array {
  return [
    'sesiModeAktif' => false,
    'sesiPembagian' => 'otomatis',
    'sesi1Kelas' => [],
    'sesiKontrolMode' => 'manual',
    'sesiAktifManual' => '1',
    'sesi1JamMulai' => '07:30',
    'sesi1JamSelesai' => '09:30',
    'sesi2JamMulai' => '10:00',
    'sesi2JamSelesai' => '12:00',
    'antreanMuatDanKirimDetik' => 10
  ];
}

function cbt_clean_hhmm(?string $val, string $fallback): string {
  $s = trim((string)$val);
  if (preg_match('/^([01]?\d|2[0-3]):([0-5]\d)$/', $s, $m)) {
    return str_pad($m[1], 2, '0', STR_PAD_LEFT) . ':' . $m[2];
  }
  return $fallback;
}

function cbt_normalize_session_split(?array $raw): array {
  $def = cbt_default_session_split();
  if (!is_array($raw)) return $def;

  $pembagian = (($raw['sesiPembagian'] ?? '') === 'kelas') ? 'kelas' : 'otomatis';
  $kontrol = (($raw['sesiKontrolMode'] ?? '') === 'jadwal') ? 'jadwal' : 'manual';
  $manualRaw = (string)($raw['sesiAktifManual'] ?? '1');
  $manual = in_array($manualRaw, ['1', '2', 'semua'], true) ? $manualRaw : '1';

  $kelasList = [];
  if (is_array($raw['sesi1Kelas'] ?? null)) {
    $seen = [];
    foreach ($raw['sesi1Kelas'] as $k) {
      $ck = trim((string)$k);
      if ($ck !== '' && !isset($seen[strtolower($ck)])) {
        $seen[strtolower($ck)] = true;
        $kelasList[] = $ck;
      }
    }
  }

  $antrean = isset($raw['antreanMuatDanKirimDetik'])
    ? max(0, min(30, (int)$raw['antreanMuatDanKirimDetik']))
    : $def['antreanMuatDanKirimDetik'];

  return [
    'sesiModeAktif' => !empty($raw['sesiModeAktif']),
    'sesiPembagian' => $pembagian,
    'sesi1Kelas' => $kelasList,
    'sesiKontrolMode' => $kontrol,
    'sesiAktifManual' => $manual,
    'sesi1JamMulai' => cbt_clean_hhmm($raw['sesi1JamMulai'] ?? null, $def['sesi1JamMulai']),
    'sesi1JamSelesai' => cbt_clean_hhmm($raw['sesi1JamSelesai'] ?? null, $def['sesi1JamSelesai']),
    'sesi2JamMulai' => cbt_clean_hhmm($raw['sesi2JamMulai'] ?? null, $def['sesi2JamMulai']),
    'sesi2JamSelesai' => cbt_clean_hhmm($raw['sesi2JamSelesai'] ?? null, $def['sesi2JamSelesai']),
    'antreanMuatDanKirimDetik' => $antrean
  ];
}

function cbt_get_session_split_from_row(?array $row): array {
  $meta = ($row && !empty($row['meta_json'])) ? json_decode((string)$row['meta_json'], true) : [];
  if (!is_array($meta)) $meta = [];
  $raw = isset($meta['sessionSplit']) && is_array($meta['sessionSplit']) ? $meta['sessionSplit'] : [];
  return cbt_normalize_session_split($raw);
}

function cbt_hhmm_to_minutes(string $hhmm, int $fallback): int {
  if (preg_match('/^(\d{2}):(\d{2})$/', trim($hhmm), $m)) {
    return ((int)$m[1] * 60) + (int)$m[2];
  }
  return $fallback;
}

function cbt_resolve_student_session_access(PDO $pdo, array $cfgData, array $siswaRow): array {
  $ss = cbt_normalize_session_split($cfgData);
  $nis = (string)($siswaRow['nis'] ?? '');
  $kelas = trim((string)($siswaRow['kelas'] ?? ''));

  // Hitung apakah siswa masuk Sesi 1 atau Sesi 2
  $sessionNumber = 1;
  if ($ss['sesiPembagian'] === 'kelas' && count($ss['sesi1Kelas']) > 0) {
    $lowerS1 = array_map('strtolower', $ss['sesi1Kelas']);
    $sessionNumber = ($kelas !== '' && in_array(strtolower($kelas), $lowerS1, true)) ? 1 : 2;
  } else {
    $kelasRows = $pdo->query("SELECT DISTINCT kelas FROM siswa WHERE kelas IS NOT NULL AND kelas <> ''")->fetchAll(PDO::FETCH_COLUMN);
    $uniqueClasses = [];
    foreach ($kelasRows as $kr) {
      $ck = trim((string)$kr);
      if ($ck !== '') $uniqueClasses[] = $ck;
    }
    $uniqueClasses = array_values(array_unique($uniqueClasses));
    natcasesort($uniqueClasses);
    $uniqueClasses = array_values($uniqueClasses);

    if (count($uniqueClasses) >= 2 && $kelas !== '') {
      $half = (int)ceil(count($uniqueClasses) / 2);
      $idx = array_search($kelas, $uniqueClasses, true);
      if ($idx === false) {
        foreach ($uniqueClasses as $i => $uc) {
          if (strcasecmp($uc, $kelas) === 0) {
            $idx = $i;
            break;
          }
        }
      }
      $sessionNumber = ($idx !== false && $idx >= $half) ? 2 : 1;
    } else {
      $nisRows = $pdo->query("SELECT nis FROM siswa ORDER BY nis ASC")->fetchAll(PDO::FETCH_COLUMN);
      $totalNis = count($nisRows);
      if ($totalNis >= 2) {
        $halfNis = (int)ceil($totalNis / 2);
        $nisIdx = array_search($nis, array_map('strval', $nisRows), true);
        $sessionNumber = ($nisIdx !== false && $nisIdx >= $halfNis) ? 2 : 1;
      }
    }
  }

  $myWindow = $sessionNumber === 1
    ? ($ss['sesi1JamMulai'] . ' - ' . $ss['sesi1JamSelesai'] . ' WIB')
    : ($ss['sesi2JamMulai'] . ' - ' . $ss['sesi2JamSelesai'] . ' WIB');

  if (!$ss['sesiModeAktif']) {
    return [
      'sesiModeAktif' => false,
      'sessionNumber' => $sessionNumber,
      'allowed' => true,
      'activeLabel' => 'Semua Sesi',
      'windowLabel' => 'Tanpa Pembatasan Sesi',
      'reason' => ''
    ];
  }

  if ($ss['sesiKontrolMode'] === 'manual') {
    $manual = $ss['sesiAktifManual'];
    if ($manual === 'semua') {
      return [
        'sesiModeAktif' => true,
        'sessionNumber' => $sessionNumber,
        'allowed' => true,
        'activeLabel' => 'Sesi 1 & 2 Dibuka',
        'windowLabel' => $myWindow,
        'reason' => ''
      ];
    }
    $activeNum = $manual === '2' ? 2 : 1;
    $allowed = ($sessionNumber === $activeNum);
    return [
      'sesiModeAktif' => true,
      'sessionNumber' => $sessionNumber,
      'allowed' => $allowed,
      'activeLabel' => 'Sesi ' . $activeNum . ' Aktif',
      'windowLabel' => $myWindow,
      'reason' => $allowed
        ? ''
        : "Saat ini ujian sedang dibuka khusus Sesi {$activeNum}. Akun Anda (Kelas {$kelas}) terdaftar di Sesi {$sessionNumber}. Silakan login kembali saat Sesi {$sessionNumber} dibuka oleh proktor."
    ];
  }

  // Mode Jadwal WIB otomatis
  $nowMins = ((int)date('G') * 60) + (int)date('i');
  $nowClock = date('H:i');

  $s1Start = cbt_hhmm_to_minutes($ss['sesi1JamMulai'], 450);
  $s1End = cbt_hhmm_to_minutes($ss['sesi1JamSelesai'], 570);
  $s2Start = cbt_hhmm_to_minutes($ss['sesi2JamMulai'], 600);
  $s2End = cbt_hhmm_to_minutes($ss['sesi2JamSelesai'], 720);

  $inS1 = ($s1End >= $s1Start) ? ($nowMins >= $s1Start && $nowMins <= $s1End) : ($nowMins >= $s1Start || $nowMins <= $s1End);
  $inS2 = ($s2End >= $s2Start) ? ($nowMins >= $s2Start && $nowMins <= $s2End) : ($nowMins >= $s2Start || $nowMins <= $s2End);

  $activeLabel = ($inS1 && $inS2)
    ? 'Sesi 1 & 2 Berjalan'
    : ($inS1 ? 'Jadwal Sesi 1 Aktif' : ($inS2 ? 'Jadwal Sesi 2 Aktif' : 'Di Luar Jam Sesi'));

  $allowed = ($sessionNumber === 1) ? $inS1 : $inS2;
  return [
    'sesiModeAktif' => true,
    'sessionNumber' => $sessionNumber,
    'allowed' => $allowed,
    'activeLabel' => $activeLabel,
    'windowLabel' => $myWindow,
    'reason' => $allowed
      ? ''
      : "Akun Anda (Kelas {$kelas}) terdaftar pada Sesi {$sessionNumber} (jadwal {$myWindow}). Saat ini pukul {$nowClock} WIB sehingga akses login & muat soal Sesi {$sessionNumber} belum dibuka atau sudah selesai."
  ];
}

function cbt_measure_dir_stats(string $dir, array $excludeSubdirs = []): array {
  $bytes = 0;
  $files = 0;
  if (!is_dir($dir)) return ['bytes' => 0, 'files' => 0];

  $normExcludes = [];
  foreach ($excludeSubdirs as $ex) {
    $normExcludes[] = rtrim(str_replace('\\', '/', $ex), '/');
  }

  $it = new RecursiveIteratorIterator(
    new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
    RecursiveIteratorIterator::SELF_FIRST
  );
  foreach ($it as $fileInfo) {
    if (!$fileInfo->isFile()) continue;
    $path = str_replace('\\', '/', $fileInfo->getPathname());
    $skip = false;
    foreach ($normExcludes as $ex) {
      if ($ex !== '' && (strpos($path, $ex . '/') === 0 || $path === $ex)) {
        $skip = true;
        break;
      }
    }
    if ($skip) continue;
    $bytes += (int)$fileInfo->getSize();
    $files++;
  }
  return ['bytes' => $bytes, 'files' => $files];
}

function cbt_map_config(array $row): array {
  $ss = cbt_get_session_split_from_row($row);
  return array_merge([
    'namaSekolah' => $row['nama_sekolah'] ?: 'SMK NEGERI INDONESIA',
    'judulKegiatan' => $row['judul_kegiatan'] ?: 'ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT',
    'logoSekolah' => $row['logo_id'] ?: '',
    'antiKecuranganAktif' => strtolower((string)($row['anti_cheat'] ?? 'On')) === 'on',
    'layarPenuhAktif' => strtolower((string)($row['fullscreen'] ?? 'On')) === 'on',
    'tampilNilai' => strtolower((string)($row['tampil_nilai'] ?? 'Off')) === 'on',
    'autoSubmitExit' => strtolower((string)($row['auto_submit_exit'] ?? 'Off')) === 'on'
  ], $ss);
}

function cbt_map_siswa(array $row): array {
  return [
    'NIS' => (string)$row['nis'],
    'nama' => (string)($row['nama'] ?? ''),
    'kelas' => (string)($row['kelas'] ?? ''),
    'tingkat' => (string)($row['tingkat'] ?? '10'),
    'konsentrasiKeahlian' => (string)($row['konsentrasi'] ?? 'Umum'),
    'statusBlokir' => (string)($row['status_blokir'] ?? ''),
    'cheatAttempts' => (int)($row['pelanggaran'] ?? 0)
  ];
}

function cbt_map_mapel(array $row): array {
  $isAuto = ($row['auto_jadwal'] ?? '') === 'Otomatis';
  $aktif = ($row['status_aktif'] ?? '') === 'Aktif';
  if ($isAuto) {
    $startTs = cbt_parse_wib_ts($row['jadwal'] ?? '');
    if ($startTs !== null) {
      $endTs = cbt_parse_wib_ts($row['jadwal_selesai'] ?? '');
      $now = time();
      $aktif = $endTs !== null ? ($now >= $startTs && $now <= $endTs) : ($now >= $startTs);
    }
  }
  return [
    'id' => (string)$row['id_mapel'],
    'nama' => (string)($row['nama_mapel'] ?? ''),
    'tingkat' => (string)($row['tingkat'] ?? '10'),
    'aktif' => $aktif,
    'jadwal' => (string)($row['jadwal'] ?? ''),
    'jadwalSelesai' => (string)($row['jadwal_selesai'] ?? ''),
    'autoJadwal' => $isAuto ? 'Otomatis' : 'Manual',
    'durasi' => (int)($row['durasi'] ?? 60) ?: 60,
    'acakSoal' => ($row['acak_soal'] ?? '') === 'Acak',
    'updatedAt' => $row['updated_at'] ?? null
  ];
}

function cbt_db_tipe_to_app(string $dbTipe): string {
  $t = strtolower($dbTipe);
  if (strpos($t, 'benar/salah') !== false || strpos($t, 'kategori') !== false) return 'pg_kategori';
  if (strpos($t, 'kompleks') !== false) return 'pg_kompleks';
  if (strpos($t, 'jodoh') !== false) return 'menjodohkan';
  if (strpos($t, 'esai') !== false || strpos($t, 'essay') !== false || strpos($t, 'uraian') !== false) return 'essay';
  return 'pg';
}

function cbt_app_tipe_to_db(string $appTipe): string {
  switch ($appTipe) {
    case 'pg': return 'Pilihan Ganda';
    case 'pg_kompleks': return 'PG Kompleks';
    case 'pg_kategori': return 'PG Kompleks Benar/Salah';
    case 'menjodohkan': return 'Menjodohkan';
    case 'essay': return 'Esai';
    default: return 'Pilihan Ganda';
  }
}

function cbt_sort_numeric_key(array &$arr): void {
  uksort($arr, function ($a, $b) {
    $na = (int)preg_replace('/\D/', '', (string)$a);
    $nb = (int)preg_replace('/\D/', '', (string)$b);
    if ($na !== $nb) return $na <=> $nb;
    return strcmp((string)$a, (string)$b);
  });
}

function cbt_is_list_array(array $arr): bool {
  if ($arr === []) return true;
  return array_keys($arr) === range(0, count($arr) - 1);
}

function cbt_map_soal(array $row): array {
  $tipe = cbt_db_tipe_to_app((string)($row['tipe'] ?? ''));
  $rawOpsi = is_string($row['opsi'] ?? null) ? json_decode($row['opsi'], true) : ($row['opsi'] ?? []);
  if (!is_array($rawOpsi)) $rawOpsi = [];
  $rawKunci = $row['kunci'] ?? '';

  $opsiPG = null;
  $opsiPGKompleks = null;
  $opsiPGKategori = null;
  $opsiMenjodohkan = null;
  $kunciJawaban = $rawKunci;

  if ($tipe === 'pg') {
    if (cbt_is_list_array($rawOpsi)) {
      $opsiPG = array_map('strval', $rawOpsi);
    } else {
      ksort($rawOpsi);
      $opsiPG = array_values(array_map('strval', $rawOpsi));
      if (is_string($rawKunci) && array_key_exists($rawKunci, $rawOpsi)) {
        $kunciJawaban = (string)$rawOpsi[$rawKunci];
      }
    }
  } elseif ($tipe === 'pg_kompleks') {
    if (cbt_is_list_array($rawOpsi)) {
      $opsiPGKompleks = array_map('strval', $rawOpsi);
    } else {
      ksort($rawOpsi);
      $opsiPGKompleks = array_values(array_map('strval', $rawOpsi));
      if (is_string($rawKunci)) {
        $parts = array_values(array_filter(array_map('trim', explode(',', $rawKunci)), fn($x) => $x !== ''));
        $kunciJawaban = array_map(fn($p) => array_key_exists($p, $rawOpsi) ? (string)$rawOpsi[$p] : $p, $parts);
      } elseif (is_array($rawKunci)) {
        $kunciJawaban = array_map('strval', $rawKunci);
      }
    }
  } elseif ($tipe === 'pg_kategori') {
    $opsiPGKategori = [];
    if (cbt_is_list_array($rawOpsi)) {
      foreach ($rawOpsi as $idx => $item) {
        if (is_string($item)) {
          $opsiPGKategori[] = ['id' => 'S' . ($idx + 1), 'pernyataan' => $item];
        } elseif (is_array($item)) {
          $opsiPGKategori[] = ['id' => (string)($item['id'] ?? ('S' . ($idx + 1))), 'pernyataan' => (string)($item['pernyataan'] ?? '')];
        }
      }
    } else {
      cbt_sort_numeric_key($rawOpsi);
      foreach ($rawOpsi as $k => $v) {
        $opsiPGKategori[] = ['id' => (string)$k, 'pernyataan' => (string)$v];
      }
    }
    if (is_string($rawKunci)) {
      $decoded = json_decode($rawKunci, true);
      $kunciJawaban = is_array($decoded) ? $decoded : new stdClass();
    } elseif (is_array($rawKunci)) {
      $kunciJawaban = $rawKunci ?: new stdClass();
    } else {
      $kunciJawaban = new stdClass();
    }
  } elseif ($tipe === 'menjodohkan') {
    if (isset($rawOpsi['premis']) && isset($rawOpsi['respons']) && is_array($rawOpsi['premis']) && is_array($rawOpsi['respons'])) {
      $premis = $rawOpsi['premis'];
      $respons = $rawOpsi['respons'];
      cbt_sort_numeric_key($premis);
      cbt_sort_numeric_key($respons);
      $opsiMenjodohkan = [
        'kiri' => array_values(array_map('strval', $premis)),
        'kanan' => array_values(array_map('strval', $respons))
      ];
      $parsedKey = is_string($rawKunci) ? json_decode($rawKunci, true) : (is_array($rawKunci) ? $rawKunci : []);
      if (!is_array($parsedKey)) $parsedKey = [];
      $mappedKey = [];
      foreach ($parsedKey as $pKey => $rKey) {
        $leftText = $premis[$pKey] ?? $pKey;
        $rightText = $respons[$rKey] ?? $rKey;
        $mappedKey[(string)$leftText] = (string)$rightText;
      }
      $kunciJawaban = $mappedKey ?: new stdClass();
    } elseif (isset($rawOpsi['kiri']) && isset($rawOpsi['kanan'])) {
      $opsiMenjodohkan = $rawOpsi;
      $decoded = is_string($rawKunci) ? json_decode($rawKunci, true) : $rawKunci;
      $kunciJawaban = is_array($decoded) ? ($decoded ?: new stdClass()) : new stdClass();
    }
  }

  $item = [
    'id' => (string)$row['id'],
    'noUrut' => (int)($row['no_urut'] ?? 1) ?: 1,
    'mapelId' => (string)$row['id_mapel'],
    'tingkat' => (string)($row['tingkat'] ?? '10'),
    'tipe' => $tipe,
    'pertanyaan' => (string)($row['pertanyaan'] ?? ''),
    'kunciJawaban' => $kunciJawaban,
    'bobot' => (float)($row['bobot'] ?? 1) ?: 1
  ];
  if ($opsiPG !== null) $item['opsiPG'] = $opsiPG;
  if ($opsiPGKompleks !== null) $item['opsiPGKompleks'] = $opsiPGKompleks;
  if ($opsiPGKategori !== null) $item['opsiPGKategori'] = $opsiPGKategori;
  if ($opsiMenjodohkan !== null) $item['opsiMenjodohkan'] = $opsiMenjodohkan;
  if (!empty($row['gambar'])) $item['image'] = (string)$row['gambar'];
  return $item;
}

function cbt_app_soal_to_db(array $soal, int $fallbackNoUrut): array {
  $tipe = (string)($soal['tipe'] ?? 'pg');
  $dbTipe = cbt_app_tipe_to_db($tipe);
  $opsi = [];
  $kunci = '';
  $letters = ['A', 'B', 'C', 'D', 'E', 'F'];

  if ($tipe === 'pg') {
    $arr = is_array($soal['opsiPG'] ?? null) ? $soal['opsiPG'] : [];
    $matched = '';
    foreach ($arr as $idx => $val) {
      $letter = $letters[$idx] ?? ('O' . ($idx + 1));
      $opsi[$letter] = (string)$val;
      if ((string)$val === (string)($soal['kunciJawaban'] ?? '')) {
        $matched = $letter;
      }
    }
    $kunci = $matched !== '' ? $matched : (string)($soal['kunciJawaban'] ?? '');
  } elseif ($tipe === 'pg_kompleks') {
    $arr = is_array($soal['opsiPGKompleks'] ?? null) ? $soal['opsiPGKompleks'] : [];
    $ansArr = is_array($soal['kunciJawaban'] ?? null) ? array_map('strval', $soal['kunciJawaban']) : [];
    $matchedLetters = [];
    foreach ($arr as $idx => $val) {
      $letter = $letters[$idx] ?? ('O' . ($idx + 1));
      $opsi[$letter] = (string)$val;
      if (in_array((string)$val, $ansArr, true)) {
        $matchedLetters[] = $letter;
      }
    }
    $kunci = implode(',', $matchedLetters);
  } elseif ($tipe === 'pg_kategori') {
    $items = is_array($soal['opsiPGKategori'] ?? null) ? $soal['opsiPGKategori'] : [];
    $rawKey = is_array($soal['kunciJawaban'] ?? null) ? $soal['kunciJawaban'] : [];
    $keyObj = [];
    foreach ($items as $idx => $item) {
      $sid = (string)($item['id'] ?? ('S' . ($idx + 1)));
      $opsi[$sid] = (string)($item['pernyataan'] ?? '');
      $keyObj[$sid] = (($rawKey[$sid] ?? '') === 'Salah') ? 'Salah' : 'Benar';
    }
    $kunci = json_encode($keyObj, JSON_UNESCAPED_UNICODE);
  } elseif ($tipe === 'menjodohkan') {
    $rawKey = is_array($soal['kunciJawaban'] ?? null) ? $soal['kunciJawaban'] : [];
    $kiriList = is_array($soal['opsiMenjodohkan']['kiri'] ?? null) ? $soal['opsiMenjodohkan']['kiri'] : array_keys($rawKey);
    $kananList = is_array($soal['opsiMenjodohkan']['kanan'] ?? null) ? $soal['opsiMenjodohkan']['kanan'] : array_values($rawKey);
    $premis = [];
    $respons = [];
    $keyMap = [];
    foreach ($kananList as $idx => $rText) {
      $respons['R' . ($idx + 1)] = (string)$rText;
    }
    foreach ($kiriList as $idx => $lText) {
      $pKey = 'P' . ($idx + 1);
      $premis[$pKey] = (string)$lText;
      $targetRight = $rawKey[(string)$lText] ?? null;
      if ($targetRight !== null) {
        $rIdx = array_search((string)$targetRight, array_map('strval', $kananList), true);
        if ($rIdx === false) {
          $cleanTarget = trim((string)$targetRight);
          foreach ($kananList as $ri => $rv) {
            if (trim((string)$rv) === $cleanTarget) {
              $rIdx = $ri;
              break;
            }
          }
        }
        if ($rIdx !== false) {
          $keyMap[$pKey] = 'R' . ((int)$rIdx + 1);
        }
      }
    }
    $opsi = ['premis' => $premis, 'respons' => $respons];
    $kunci = json_encode($keyMap, JSON_UNESCAPED_UNICODE);
  } else {
    $kunci = (string)($soal['kunciJawaban'] ?? '');
  }

  return [
    'no_urut' => ((int)($soal['noUrut'] ?? 0) > 0) ? (int)$soal['noUrut'] : $fallbackNoUrut,
    'id_mapel' => (string)($soal['mapelId'] ?? ''),
    'tingkat' => (string)($soal['tingkat'] ?? '10'),
    'tipe' => $dbTipe,
    'pertanyaan' => (string)($soal['pertanyaan'] ?? ''),
    'opsi' => json_encode($opsi ?: new stdClass(), JSON_UNESCAPED_UNICODE),
    'kunci' => $kunci,
    'bobot' => ((float)($soal['bobot'] ?? 0) > 0) ? (float)$soal['bobot'] : 1,
    'gambar' => (string)($soal['image'] ?? '')
  ];
}

function cbt_map_hasil(array $row, array $mapelMap, array $siswaMap, bool $includeAnswers = true): array {
  $detail = is_string($row['jawaban_detail'] ?? null)
    ? json_decode($row['jawaban_detail'], true)
    : ($row['jawaban_detail'] ?? []);
  if (!is_array($detail)) $detail = [];

  $isWrapped = array_key_exists('answers', $detail) || array_key_exists('status', $detail);
  $answers = $includeAnswers ? ($isWrapped ? ($detail['answers'] ?? []) : $detail) : new stdClass();
  if ($includeAnswers && is_array($answers) && $answers === []) {
    $answers = new stdClass();
  }
  $statusRaw = ($isWrapped && !empty($detail['status'])) ? (string)$detail['status'] : 'selesai';
  $idMapel = (string)$row['id_mapel'];
  $nis = (string)$row['nis'];
  $mapel = $mapelMap[$idMapel] ?? null;
  $siswa = $siswaMap[$nis] ?? null;

  return [
    'id' => (string)$row['id'],
    'NIS' => $nis,
    'namaSiswa' => (string)($row['nama'] ?: ($siswa['nama'] ?? $nis)),
    'kelasSiswa' => (string)($row['kelas'] ?: ($siswa['kelas'] ?? '-')),
    'tingkatSiswa' => (string)($row['tingkat'] ?: ($siswa['tingkat'] ?? '-')),
    'konsentrasiKeahlian' => (string)(($isWrapped ? ($detail['konsentrasi'] ?? '') : '') ?: ($siswa['konsentrasiKeahlian'] ?? '-')),
    'mapelId' => $idMapel,
    'namaMapel' => (string)($mapel['nama'] ?? $idMapel),
    'jawabanSiswa' => $answers,
    'nilai' => (int)($row['skor'] ?? 0),
    'status' => $statusRaw,
    'waktuSelesai' => (string)($row['waktu_selesai'] ?? cbt_now_iso())
  ];
}

function cbt_calculate_score(array $questions, array $studentAnswers): int {
  $totalScore = 0.0;
  $maxWeight = 0.0;

  foreach ($questions as $q) {
    $bobot = (float)($q['bobot'] ?? 1);
    $maxWeight += $bobot;
    $qId = (string)$q['id'];
    $ans = $studentAnswers[$qId] ?? null;
    $tipe = (string)($q['tipe'] ?? 'pg');
    $kunci = $q['kunciJawaban'] ?? null;

    if ($tipe === 'pg') {
      if ($ans !== null && (string)$ans === (string)$kunci) {
        $totalScore += $bobot;
      }
    } elseif ($tipe === 'pg_kompleks') {
      if (is_array($ans) && is_array($kunci) && count($kunci) > 0) {
        $kStr = array_map('strval', $kunci);
        $aStr = array_map('strval', $ans);
        $matchCount = count(array_filter($aStr, fn($x) => in_array($x, $kStr, true)));
        $excessCount = count(array_filter($aStr, fn($x) => !in_array($x, $kStr, true)));
        if ($matchCount === count($kStr) && $excessCount === 0) {
          $totalScore += $bobot;
        } elseif ($matchCount > 0 && $excessCount === 0) {
          $totalScore += $bobot * ($matchCount / count($kStr));
        }
      }
    } elseif ($tipe === 'pg_kategori') {
      $kArr = is_object($kunci) ? (array)$kunci : (is_array($kunci) ? $kunci : []);
      if (is_array($ans) && count($kArr) > 0) {
        $correctStmts = 0;
        foreach ($kArr as $sk => $sv) {
          if (($ans[$sk] ?? null) === $sv) $correctStmts++;
        }
        $totalScore += $bobot * ($correctStmts / count($kArr));
      }
    } elseif ($tipe === 'menjodohkan') {
      $kArr = is_object($kunci) ? (array)$kunci : (is_array($kunci) ? $kunci : []);
      if (is_array($ans) && !cbt_is_list_array($ans) && count($kArr) > 0) {
        $correctPairs = 0;
        foreach ($kArr as $k => $v) {
          if (($ans[$k] ?? null) === $v) $correctPairs++;
        }
        $totalScore += $bobot * ($correctPairs / count($kArr));
      }
    } elseif ($tipe === 'essay') {
      $ansText = '';
      $hasImage = false;
      if (is_string($ans)) {
        $ansText = $ans;
      } elseif (is_array($ans)) {
        $ansText = (string)($ans['text'] ?? '');
        $hasImage = !empty($ans['imageUrl']) || !empty($ans['imageData']);
      }
      if (strlen(trim($ansText)) > 3) {
        $words = preg_split('/\s+/', strtolower((string)$kunci)) ?: [];
        $keywords = array_values(array_filter($words, fn($w) => strlen($w) > 4));
        $ansLower = strtolower($ansText);
        if (count($keywords) > 0) {
          $matches = count(array_filter($keywords, fn($kw) => strpos($ansLower, $kw) !== false));
          $ratio = $matches / count($keywords);
          $totalScore += $bobot * max(0.4, min(1.0, $ratio));
        } else {
          $totalScore += $bobot;
        }
      } elseif ($hasImage) {
        $totalScore += $bobot * 0.6;
      }
    }
  }

  return $maxWeight > 0 ? (int)round(($totalScore / $maxWeight) * 100) : 100;
}

function cbt_safe_essay_part(string $s): string {
  $clean = substr(preg_replace('/[^A-Za-z0-9_-]/', '_', $s), 0, 48);
  return $clean !== '' ? $clean : 'item';
}

function cbt_delete_essay_files(?array $mapelIds = null, ?array $nisList = null, ?array $soalIds = null, ?array $pairs = null): int {
  $dir = dirname(__DIR__) . '/uploads/essay';
  if (!is_dir($dir)) {
    return 0;
  }
  $files = glob($dir . '/*') ?: [];
  if (!$files) {
    return 0;
  }

  $deleteAll = ($mapelIds === null && $nisList === null && $soalIds === null && $pairs === null);

  $mapelSet = null;
  if ($mapelIds !== null) {
    $mapelSet = [];
    foreach ($mapelIds as $m) {
      $mapelSet[cbt_safe_essay_part((string)$m)] = true;
    }
  }

  $nisSet = null;
  if ($nisList !== null) {
    $nisSet = [];
    foreach ($nisList as $n) {
      $nisSet[cbt_safe_essay_part((string)$n)] = true;
    }
  }

  $soalPrefixes = null;
  if ($soalIds !== null) {
    $soalPrefixes = [];
    foreach ($soalIds as $sid) {
      $soalPrefixes[] = cbt_safe_essay_part((string)$sid);
    }
  }

  $pairSet = null;
  if ($pairs !== null) {
    $pairSet = [];
    foreach ($pairs as $pair) {
      $pNis = cbt_safe_essay_part((string)($pair[0] ?? ''));
      $pMapel = cbt_safe_essay_part((string)($pair[1] ?? ''));
      $pairSet[$pMapel . '::' . $pNis] = true;
    }
  }

  $deleted = 0;
  foreach ($files as $f) {
    if (!is_file($f)) continue;
    $base = basename($f);
    if ($base === '.htaccess' || $base === 'index.html') continue;

    if ($deleteAll) {
      if (@unlink($f)) $deleted++;
      continue;
    }

    $parts = explode('.', $base);
    if (count($parts) < 4) continue;
    $fMapel = $parts[0];
    $fNis = $parts[1];
    $fSoalPart = $parts[2];

    if ($pairSet !== null && !isset($pairSet[$fMapel . '::' . $fNis])) {
      continue;
    }
    if ($mapelSet !== null && !isset($mapelSet[$fMapel])) {
      continue;
    }
    if ($nisSet !== null && !isset($nisSet[$fNis])) {
      continue;
    }
    if ($soalPrefixes !== null) {
      $matchedSoal = false;
      foreach ($soalPrefixes as $sp) {
        if ($fSoalPart === $sp || strpos($fSoalPart, $sp . '_') === 0) {
          $matchedSoal = true;
          break;
        }
      }
      if (!$matchedSoal) continue;
    }

    if (@unlink($f)) {
      $deleted++;
    }
  }

  return $deleted;
}

function cbt_save_essay_image_data(string $nis, string $mapelId, string $soalId, string $rawData): ?array {
  if (!preg_match('/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+\/=]+)$/i', trim($rawData), $m)) {
    return null;
  }
  $mime = strtolower($m[1]) === 'image/jpg' ? 'image/jpeg' : strtolower($m[1]);
  $ext = $mime === 'image/png' ? 'png' : ($mime === 'image/webp' ? 'webp' : 'jpg');
  $bin = base64_decode($m[2], true);
  if ($bin === false || strlen($bin) === 0 || strlen($bin) > 3 * 1024 * 1024) {
    return null;
  }
  $pMapel = cbt_safe_essay_part($mapelId);
  $pNis = cbt_safe_essay_part($nis);
  $pSoal = cbt_safe_essay_part($soalId);

  // Hapus file foto lama untuk soal yang sama agar tidak menumpuk di hosting
  cbt_delete_essay_files([$mapelId], [$nis], [$soalId]);

  $filePart = $pSoal . '_' . round(microtime(true) * 1000) . '_' . bin2hex(random_bytes(4));
  $imageId = "{$pMapel}.{$pNis}.{$filePart}.{$ext}";

  $dir = dirname(__DIR__) . '/uploads/essay';
  if (!is_dir($dir)) {
    @mkdir($dir, 0755, true);
  }
  $target = $dir . '/' . $imageId;
  if (@file_put_contents($target, $bin) === false) {
    return null;
  }
  return [
    'imageId' => $imageId,
    'imageUrl' => "/api/public/essay-image/{$imageId}"
  ];
}

function cbt_finalize_exam(PDO $pdo, string $nis, string $mapelId, string $status = 'selesai', ?array $bodyJawaban = null): array {
  $stmtSiswa = $pdo->prepare("SELECT * FROM siswa WHERE nis = ? LIMIT 1");
  $stmtSiswa->execute([$nis]);
  $siswaRow = $stmtSiswa->fetch();

  $stmtMapel = $pdo->prepare("SELECT * FROM mapel WHERE id_mapel = ? LIMIT 1");
  $stmtMapel->execute([$mapelId]);
  $mapelRow = $stmtMapel->fetch();

  if (!$siswaRow || !$mapelRow) {
    throw new RuntimeException('Siswa atau mapel tidak ditemukan');
  }

  $siswa = cbt_map_siswa($siswaRow);
  $mapel = cbt_map_mapel($mapelRow);

  $stmtSesi = $pdo->prepare("SELECT * FROM sesi_ujian WHERE nis = ? AND id_mapel = ? LIMIT 1");
  $stmtSesi->execute([$nis, $mapelId]);
  $sesiRow = $stmtSesi->fetch();
  $draftAnswers = [];
  if ($sesiRow && !empty($sesiRow['jawaban_draft'])) {
    $parsedDraft = json_decode((string)$sesiRow['jawaban_draft'], true);
    if (is_array($parsedDraft)) $draftAnswers = $parsedDraft;
  }

  $studentAnswers = array_merge($draftAnswers, is_array($bodyJawaban) ? $bodyJawaban : []);

  foreach ($studentAnswers as $qId => $ansVal) {
    if (is_array($ansVal) && !empty($ansVal['imageData']) && is_string($ansVal['imageData'])) {
      $savedImg = cbt_save_essay_image_data($nis, $mapelId, (string)$qId, $ansVal['imageData']);
      if ($savedImg) {
        $studentAnswers[$qId] = [
          'text' => (string)($ansVal['text'] ?? ''),
          'imageId' => $savedImg['imageId'],
          'imageUrl' => $savedImg['imageUrl']
        ];
      }
    }
  }

  $stmtSoal = $pdo->prepare("SELECT * FROM soal WHERE id_mapel = ? ORDER BY no_urut ASC, id ASC");
  $stmtSoal->execute([$mapelId]);
  $questions = array_map('cbt_map_soal', $stmtSoal->fetchAll());

  $finalGrade = cbt_calculate_score($questions, $studentAnswers);
  $nowIso = cbt_now_iso();
  $detailJson = json_encode([
    'answers' => $studentAnswers ?: new stdClass(),
    'status' => $status,
    'konsentrasi' => $siswa['konsentrasiKeahlian']
  ], JSON_UNESCAPED_UNICODE);

  $stmtCheck = $pdo->prepare("SELECT id FROM hasil WHERE nis = ? AND id_mapel = ? LIMIT 1");
  $stmtCheck->execute([$nis, $mapelId]);
  $existing = $stmtCheck->fetch();

  if ($existing) {
    $upd = $pdo->prepare("UPDATE hasil SET nama = ?, kelas = ?, tingkat = ?, skor = ?, waktu_selesai = ?, jawaban_detail = ? WHERE id = ?");
    $upd->execute([$siswa['nama'], $siswa['kelas'], $siswa['tingkat'], $finalGrade, $nowIso, $detailJson, $existing['id']]);
    $hasilId = $existing['id'];
  } else {
    $ins = $pdo->prepare("INSERT INTO hasil (nis, nama, kelas, tingkat, id_mapel, skor, waktu_selesai, jawaban_detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    $ins->execute([$nis, $siswa['nama'], $siswa['kelas'], $siswa['tingkat'], $mapelId, $finalGrade, $nowIso, $detailJson]);
    $hasilId = $pdo->lastInsertId();
  }

  $sesiStatus = $status === 'kehabisan_waktu' ? 'Kehabisan Waktu' : 'Selesai';
  $updSesi = $pdo->prepare("UPDATE sesi_ujian SET status = ?, waktu_selesai = ? WHERE nis = ? AND id_mapel = ?");
  $updSesi->execute([$sesiStatus, $nowIso, $nis, $mapelId]);

  $stmtSaved = $pdo->prepare("SELECT * FROM hasil WHERE id = ? LIMIT 1");
  $stmtSaved->execute([$hasilId]);
  $savedRow = $stmtSaved->fetch();

  return cbt_map_hasil($savedRow, [$mapel['id'] => $mapel], [$siswa['NIS'] => $siswa], true);
}

function cbt_auto_finalize_expired(PDO $pdo): void {
  try {
    $stmtSesi = $pdo->query("SELECT * FROM sesi_ujian WHERE status = 'Sedang Mengerjakan' LIMIT 30");
    $openSessions = $stmtSesi->fetchAll();
    if (!$openSessions) return;

    $mapelsRaw = $pdo->query("SELECT * FROM mapel")->fetchAll();
    $mapels = [];
    foreach ($mapelsRaw as $mr) {
      $m = cbt_map_mapel($mr);
      $mapels[$m['id']] = $m;
    }

    $hasilPairs = [];
    foreach ($pdo->query("SELECT nis, id_mapel FROM hasil")->fetchAll() as $hr) {
      $hasilPairs[$hr['nis'] . '::' . $hr['id_mapel']] = true;
    }

    $now = time();
    $grace = 12;
    foreach ($openSessions as $s) {
      $nis = (string)$s['nis'];
      $mapelId = (string)$s['id_mapel'];
      if (isset($hasilPairs[$nis . '::' . $mapelId])) {
        $pdo->prepare("UPDATE sesi_ujian SET status = 'Selesai', waktu_selesai = ? WHERE id = ?")
            ->execute([cbt_now_iso(), $s['id']]);
        continue;
      }
      $m = $mapels[$mapelId] ?? null;
      if (!$m) continue;
      $mulaiTs = strtotime((string)$s['waktu_mulai']);
      $personalExp = ($mulaiTs !== false) && ($now >= $mulaiTs + ((int)$m['durasi'] * 60) + $grace);
      $schedEndTs = ($m['autoJadwal'] === 'Otomatis') ? cbt_parse_wib_ts($m['jadwalSelesai'] ?? '') : null;
      $schedExp = ($schedEndTs !== null) && ($now >= $schedEndTs + $grace);
      $manualExp = (!$m['aktif'] && !empty($m['updatedAt'])) ? ($now >= (strtotime((string)$m['updatedAt']) ?: $now) + $grace) : false;

      if ($personalExp || $schedExp || $manualExp) {
        $st = ($personalExp && !$schedExp && !$manualExp) ? 'kehabisan_waktu' : 'selesai';
        cbt_finalize_exam($pdo, $nis, $mapelId, $st, null);
      }
    }
  } catch (Throwable $e) {
    // Non-fatal lazy sweep
  }
}

function cbt_get_staff_creds(PDO $pdo, array $cfg): array {
  $stmt = $pdo->query("SELECT staff_creds_json FROM config WHERE id = 1 LIMIT 1");
  $row = $stmt ? $stmt->fetch() : false;
  $stored = ($row && !empty($row['staff_creds_json'])) ? json_decode((string)$row['staff_creds_json'], true) : [];
  if (!is_array($stored)) $stored = [];
  return [
    'stored' => $stored,
    'adminUsername' => $stored['admin']['username'] ?? ($cfg['admin_username'] ?? 'admin'),
    'adminPasswordPlain' => $cfg['admin_password'] ?? 'admin123',
    'adminPasswordHash' => $stored['admin']['passwordHash'] ?? null,
    'adminUpdatedAt' => $stored['admin']['updatedAt'] ?? null,
    'guruUsername' => $stored['karyawan']['username'] ?? ($cfg['guru_username'] ?? 'guru'),
    'guruPasswordPlain' => $cfg['guru_password'] ?? 'guru123',
    'guruPasswordHash' => $stored['karyawan']['passwordHash'] ?? null,
    'guruUpdatedAt' => $stored['karyawan']['updatedAt'] ?? null
  ];
}

function cbt_verify_admin(array $creds, string $user, string $pass): bool {
  if (!hash_equals($creds['adminUsername'], $user)) return false;
  if (!empty($creds['adminPasswordHash'])) {
    return password_verify($pass, $creds['adminPasswordHash']);
  }
  return hash_equals($creds['adminPasswordPlain'], $pass);
}

function cbt_verify_admin_pass_only(array $creds, string $pass): bool {
  if (!empty($creds['adminPasswordHash'])) {
    return password_verify($pass, $creds['adminPasswordHash']);
  }
  return hash_equals($creds['adminPasswordPlain'], $pass);
}

function cbt_verify_guru(array $creds, string $user, string $pass): bool {
  if (!hash_equals(strtolower($creds['guruUsername']), strtolower($user))) return false;
  if (!empty($creds['guruPasswordHash'])) {
    return password_verify($pass, $creds['guruPasswordHash']);
  }
  return hash_equals($creds['guruPasswordPlain'], $pass);
}

function cbt_default_master_tingkat(): array {
  return [
    ['id_tingkat' => '10', 'nama_tingkat' => 'Kelas X (10)', 'urutan' => 1, 'status' => 'Aktif'],
    ['id_tingkat' => '11', 'nama_tingkat' => 'Kelas XI (11)', 'urutan' => 2, 'status' => 'Aktif'],
    ['id_tingkat' => '12', 'nama_tingkat' => 'Kelas XII (12)', 'urutan' => 3, 'status' => 'Aktif']
  ];
}

function cbt_get_tingkat_preset(string $preset): array {
  switch ($preset) {
    case 'smk4':
      return [
        ['id_tingkat' => '10', 'nama_tingkat' => 'Kelas X (10)', 'urutan' => 1, 'status' => 'Aktif'],
        ['id_tingkat' => '11', 'nama_tingkat' => 'Kelas XI (11)', 'urutan' => 2, 'status' => 'Aktif'],
        ['id_tingkat' => '12', 'nama_tingkat' => 'Kelas XII (12)', 'urutan' => 3, 'status' => 'Aktif'],
        ['id_tingkat' => '13', 'nama_tingkat' => 'Kelas XIII (13)', 'urutan' => 4, 'status' => 'Aktif']
      ];
    case 'smp':
      return [
        ['id_tingkat' => '7', 'nama_tingkat' => 'Kelas VII (7)', 'urutan' => 1, 'status' => 'Aktif'],
        ['id_tingkat' => '8', 'nama_tingkat' => 'Kelas VIII (8)', 'urutan' => 2, 'status' => 'Aktif'],
        ['id_tingkat' => '9', 'nama_tingkat' => 'Kelas IX (9)', 'urutan' => 3, 'status' => 'Aktif']
      ];
    case 'sd':
      return [
        ['id_tingkat' => '1', 'nama_tingkat' => 'Kelas 1', 'urutan' => 1, 'status' => 'Aktif'],
        ['id_tingkat' => '2', 'nama_tingkat' => 'Kelas 2', 'urutan' => 2, 'status' => 'Aktif'],
        ['id_tingkat' => '3', 'nama_tingkat' => 'Kelas 3', 'urutan' => 3, 'status' => 'Aktif'],
        ['id_tingkat' => '4', 'nama_tingkat' => 'Kelas 4', 'urutan' => 4, 'status' => 'Aktif'],
        ['id_tingkat' => '5', 'nama_tingkat' => 'Kelas 5', 'urutan' => 5, 'status' => 'Aktif'],
        ['id_tingkat' => '6', 'nama_tingkat' => 'Kelas 6', 'urutan' => 6, 'status' => 'Aktif']
      ];
    default:
      return cbt_default_master_tingkat();
  }
}

function cbt_normalize_master_tingkat($raw): array {
  if (!is_array($raw) || count($raw) === 0) {
    return cbt_default_master_tingkat();
  }
  $seen = [];
  $out = [];
  foreach ($raw as $idx => $item) {
    if (!is_array($item)) continue;
    $id = substr(trim((string)($item['id_tingkat'] ?? '')), 0, 16);
    if ($id === '' || isset($seen[strtolower($id)])) continue;
    $seen[strtolower($id)] = true;
    $nama = trim((string)($item['nama_tingkat'] ?? ''));
    if ($nama === '') $nama = 'Tingkat ' . $id;
    $urutan = isset($item['urutan']) && is_numeric($item['urutan']) ? (int)$item['urutan'] : ($idx + 1);
    $status = (strtolower(trim((string)($item['status'] ?? 'Aktif'))) === 'nonaktif') ? 'Nonaktif' : 'Aktif';
    $out[] = [
      'id_tingkat' => $id,
      'nama_tingkat' => $nama,
      'urutan' => max(1, $urutan),
      'status' => $status
    ];
  }
  if (count($out) === 0) {
    return cbt_default_master_tingkat();
  }
  usort($out, function ($a, $b) {
    if ($a['urutan'] !== $b['urutan']) return $a['urutan'] <=> $b['urutan'];
    return strnatcasecmp($a['id_tingkat'], $b['id_tingkat']);
  });
  return array_values($out);
}

function cbt_get_master_tingkat(PDO $pdo): array {
  $stmt = $pdo->query("SELECT meta_json FROM config WHERE id = 1 LIMIT 1");
  $row = $stmt ? $stmt->fetch() : false;
  $meta = ($row && !empty($row['meta_json'])) ? json_decode((string)$row['meta_json'], true) : [];
  if (!is_array($meta) || empty($meta['masterTingkat'])) {
    return cbt_default_master_tingkat();
  }
  return cbt_normalize_master_tingkat($meta['masterTingkat']);
}

function cbt_save_master_tingkat(PDO $pdo, array $list): array {
  $normalized = cbt_normalize_master_tingkat($list);
  $pdo->exec("INSERT IGNORE INTO config (id) VALUES (1)");
  $stmt = $pdo->query("SELECT meta_json FROM config WHERE id = 1 LIMIT 1");
  $row = $stmt ? $stmt->fetch() : false;
  $meta = ($row && !empty($row['meta_json'])) ? json_decode((string)$row['meta_json'], true) : [];
  if (!is_array($meta)) $meta = [];
  $meta['masterTingkat'] = $normalized;
  $metaJson = json_encode($meta, JSON_UNESCAPED_UNICODE);
  $upd = $pdo->prepare("UPDATE config SET meta_json = ?, updated_at = NOW() WHERE id = 1");
  $upd->execute([$metaJson]);
  return $normalized;
}

