<?php
/**
 * Router REST API CBT Pro 2026 — Edisi Hosting Berbayar (PHP + MySQL)
 */

declare(strict_types=1);

$cfg = require __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

// CORS untuk rute publik (portal / Google Sites) dan preflight
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$routeRaw = trim((string)($_GET['_route'] ?? ''));
if ($routeRaw === '' && !empty($_SERVER['PATH_INFO'])) {
  $routeRaw = (string)$_SERVER['PATH_INFO'];
}
if ($routeRaw === '') {
  $candidateUri = (string)($_SERVER['REQUEST_URI'] ?? ($_SERVER['REDIRECT_URL'] ?? ''));
  if ($candidateUri !== '') {
    $uriPath = parse_url($candidateUri, PHP_URL_PATH) ?: '';
    if (preg_match('#/api(?:/index\.php)?/?(.*)$#', $uriPath, $m)) {
      $routeRaw = $m[1];
    }
  }
}
$route = trim($routeRaw, '/');
if ($route === 'index.php') {
  $route = '';
}

if ($route === 'public' || strpos($route, 'public/') === 0) {
  header('Access-Control-Allow-Origin: *');
  header('Access-Control-Allow-Methods: GET, OPTIONS');
  header('Access-Control-Allow-Headers: Content-Type');
  if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
  }
}

if ($method === 'OPTIONS') {
  http_response_code(204);
  exit;
}

$isPlaceholderConfig =
  trim((string)($cfg['db_name'] ?? '')) === '' ||
  (string)($cfg['db_name'] ?? '') === 'NAMA_DATABASE_ANDA' ||
  in_array((string)($cfg['db_pass'] ?? ''), ['PASSWORD_DATABASE_ANDA', 'GANTI_PASSWORD_MYSQL_ANDA'], true);

// Endpoint tanpa database
if ($method === 'GET' && ($route === 'health' || $route === '')) {
  $tablesReady = false;
  $dbConnected = false;
  if (!$isPlaceholderConfig) {
    try {
      $pdoCheck = cbt_pdo($cfg);
      $dbConnected = true;
      cbt_ensure_schema($pdoCheck);
      $tablesReady = true;
    } catch (Throwable $e) {
      $tablesReady = false;
    }
  }
  cbt_json([
    'ok' => true,
    'engine' => 'php-mysql',
    'configured' => !$isPlaceholderConfig,
    'dbConnected' => $dbConnected,
    'tablesReady' => $tablesReady,
    'message' => $isPlaceholderConfig
      ? 'API aktif, namun database di api/config.php belum diisi. Buka /setup.php untuk konfigurasi.'
      : ($route === '' ? 'API PHP CBT Pro 2026 aktif. Gunakan /api/health untuk cek status.' : 'OK'),
    'timestamp' => cbt_now_iso()
  ]);
}

if ($method === 'POST' && $route === 'crypto/handshake') {
  cbt_json([
    'success' => true,
    'disabled' => true
  ]);
}

if ($isPlaceholderConfig) {
  cbt_json([
    'success' => false,
    'error' => 'Database MySQL belum dikonfigurasi. Silakan buka halaman setup.php atau lengkapi file api/config.php.'
  ], 503);
}

// Koneksi MySQL PDO
try {
  $pdo = cbt_pdo($cfg);
} catch (Throwable $e) {
  cbt_json([
    'success' => false,
    'error' => 'Koneksi MySQL gagal. Periksa host, nama database, username, dan password di api/config.php. (' . $e->getMessage() . ')'
  ], 500);
}

$secret = (string)($cfg['app_secret'] ?? 'cbt_default_secret_change_me');

// Auth helpers
$getSession = function () use ($secret): ?array {
  $tok = cbt_get_request_token();
  if ($tok === '') return null;
  $payload = cbt_verify_token($tok, $secret);
  if (!$payload || empty($payload['role']) || empty($payload['user'])) return null;
  return [
    'token' => $tok,
    'role' => (string)$payload['role'],
    'user' => $payload['user'],
    'exp' => (int)($payload['exp'] ?? 0)
  ];
};

$requireStaffRead = function () use ($getSession): array {
  $sess = $getSession();
  if (!$sess || !in_array($sess['role'], ['admin', 'guru'], true)) {
    cbt_json(['success' => false, 'error' => 'Akses ditolak. Silakan login sebagai Admin atau Guru/Karyawan.'], 401);
  }
  return $sess;
};

$requireAdmin = function () use ($getSession): array {
  $sess = $getSession();
  if (!$sess) {
    cbt_json(['success' => false, 'error' => 'Sesi berakhir. Silakan login kembali.'], 401);
  }
  if ($sess['role'] !== 'admin') {
    cbt_json(['success' => false, 'error' => 'Hanya Super Admin yang diizinkan melakukan perubahan ini.'], 403);
  }
  return $sess;
};

$requireStudent = function () use ($getSession): array {
  $sess = $getSession();
  if (!$sess || $sess['role'] !== 'siswa') {
    cbt_json(['success' => false, 'error' => 'Sesi siswa tidak valid. Silakan login ulang.'], 401);
  }
  return $sess;
};

// Helper batch load
$fetchAllSiswa = function () use ($pdo): array {
  $rows = $pdo->query("SELECT * FROM siswa ORDER BY tingkat ASC, kelas ASC, nama ASC")->fetchAll();
  return array_map('cbt_map_siswa', $rows);
};

$fetchAllMapel = function () use ($pdo): array {
  $rows = $pdo->query("SELECT * FROM mapel ORDER BY tingkat ASC, nama_mapel ASC")->fetchAll();
  return array_map('cbt_map_mapel', $rows);
};

$fetchAllSoal = function (?string $mapelId = null) use ($pdo): array {
  if ($mapelId !== null && $mapelId !== '') {
    $st = $pdo->prepare("SELECT * FROM soal WHERE id_mapel = ? ORDER BY no_urut ASC, id ASC");
    $st->execute([$mapelId]);
    return array_map('cbt_map_soal', $st->fetchAll());
  }
  $rows = $pdo->query("SELECT * FROM soal ORDER BY id_mapel ASC, no_urut ASC, id ASC")->fetchAll();
  return array_map('cbt_map_soal', $rows);
};

$fetchConfig = function () use ($pdo): array {
  $row = $pdo->query("SELECT * FROM config WHERE id = 1 LIMIT 1")->fetch();
  if (!$row) {
    $pdo->exec("INSERT IGNORE INTO config (id) VALUES (1)");
    $row = $pdo->query("SELECT * FROM config WHERE id = 1 LIMIT 1")->fetch() ?: [];
  }
  return cbt_map_config($row);
};

$getProjectInfo = function () use ($pdo, $cfg): array {
  $row = $pdo->query("SELECT meta_json FROM config WHERE id = 1 LIMIT 1")->fetch();
  $meta = ($row && !empty($row['meta_json'])) ? json_decode((string)$row['meta_json'], true) : [];
  if (!is_array($meta)) $meta = [];
  return [
    'projectRef' => (string)($cfg['db_name'] ?? 'mysql_cbt'),
    'projectUrl' => (string)($cfg['db_host'] ?? 'localhost'),
    'projectName' => (string)($meta['projectName'] ?? ($cfg['hosting_label'] ?? 'MySQL Hosting')),
    'ownerEmail' => (string)($meta['ownerEmail'] ?? ($cfg['owner_email'] ?? '')),
    'updatedAt' => $meta['updatedAt'] ?? null
  ];
};

$getStaffSummary = function () use ($pdo, $cfg): array {
  $c = cbt_get_staff_creds($pdo, $cfg);
  return [
    'adminUsername' => $c['adminUsername'],
    'karyawanUsername' => $c['guruUsername'],
    'hasCustomAdmin' => !empty($c['stored']['admin']),
    'hasCustomKaryawan' => !empty($c['stored']['karyawan']),
    'adminUpdatedAt' => $c['adminUpdatedAt'],
    'karyawanUpdatedAt' => $c['guruUpdatedAt']
  ];
};

$serveEssayImageFile = function (string $imageId): void {
  if (!preg_match('/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.(jpg|png|webp)$/', $imageId, $m)) {
    http_response_code(400);
    echo 'ID gambar tidak valid.';
    exit;
  }
  $ext = $m[4];
  $mime = $ext === 'png' ? 'image/png' : ($ext === 'webp' ? 'image/webp' : 'image/jpeg');
  $path = dirname(__DIR__) . '/uploads/essay/' . $imageId;
  if (!is_file($path)) {
    http_response_code(404);
    echo 'Gambar jawaban tidak ditemukan di penyimpanan.';
    exit;
  }
  header('Content-Type: ' . $mime);
  header('Content-Disposition: inline');
  header('X-Content-Type-Options: nosniff');
  header('Cache-Control: public, max-age=86400');
  header('Content-Length: ' . filesize($path));
  readfile($path);
  exit;
};

// =========================================================================
// 1. AUTHENTICATION ROUTES
// =========================================================================

if ($method === 'POST' && $route === 'auth/login') {
  $body = cbt_read_json();
  $cleanUser = trim((string)($body['username'] ?? ''));
  $cleanPass = trim((string)($body['password'] ?? ''));
  $roleReq = trim((string)($body['role'] ?? ''));

  if ($cleanUser === '' || $cleanPass === '') {
    cbt_json(['success' => false, 'message' => 'Username/NIS dan kata sandi wajib diisi.'], 400);
  }

  $creds = cbt_get_staff_creds($pdo, $cfg);

  $issueSession = function (string $role, array $userObj) use ($secret): void {
    $ttl = 43200; // 12 jam
    $token = cbt_sign_token([
      'role' => $role,
      'user' => $userObj,
      'iat' => time(),
      'exp' => time() + $ttl
    ], $secret);
    cbt_set_session_cookie($token, $ttl);
    cbt_json(['success' => true, 'token' => $token, 'user' => $userObj]);
  };

  if ($roleReq === 'admin') {
    if (cbt_verify_admin($creds, $cleanUser, $cleanPass)) {
      $issueSession('admin', ['name' => 'Super Admin', 'role' => 'admin', 'username' => $creds['adminUsername']]);
    }
    cbt_json(['success' => false, 'message' => 'Username atau password admin salah!'], 401);
  }

  if ($roleReq === 'guru') {
    if (cbt_verify_guru($creds, $cleanUser, $cleanPass)) {
      $issueSession('guru', ['name' => 'Karyawan / Guru', 'role' => 'guru', 'username' => $creds['guruUsername']]);
    }
    cbt_json(['success' => false, 'message' => 'Username atau password karyawan/guru salah!'], 401);
  }

  if ($roleReq === '') {
    if (cbt_verify_admin($creds, $cleanUser, $cleanPass)) {
      $issueSession('admin', ['name' => 'Super Admin', 'role' => 'admin', 'username' => $creds['adminUsername']]);
    }
    if (cbt_verify_guru($creds, $cleanUser, $cleanPass)) {
      $issueSession('guru', ['name' => 'Karyawan / Guru', 'role' => 'guru', 'username' => $creds['guruUsername']]);
    }
    if (
      hash_equals($creds['adminUsername'], $cleanUser) ||
      hash_equals(strtolower($creds['guruUsername']), strtolower($cleanUser))
    ) {
      cbt_json(['success' => false, 'message' => 'Username/NIS atau kata sandi salah!'], 401);
    }
  }

  // Autentikasi Siswa
  $st = $pdo->prepare("SELECT * FROM siswa WHERE nis = ? LIMIT 1");
  $st->execute([$cleanUser]);
  $row = $st->fetch();
  if (!$row) {
    cbt_json(['success' => false, 'message' => 'Username/NIS tidak terdaftar atau kata sandi salah!'], 401);
  }

  $storedPass = (string)($row['password'] ?? '');
  $passValid = false;
  if ($storedPass === '') {
    $passValid = hash_equals((string)$row['nis'], $cleanPass);
  } elseif (strpos($storedPass, '$2y$') === 0 || strpos($storedPass, '$2a$') === 0 || strpos($storedPass, '$argon2') === 0) {
    $passValid = password_verify($cleanPass, $storedPass);
  } else {
    $passValid = hash_equals($storedPass, $cleanPass);
  }

  if (!$passValid) {
    cbt_json(['success' => false, 'message' => 'Kata sandi salah! Periksa kembali NIS/Username dan password Anda.'], 401);
  }

  $cfgData = $fetchConfig();
  $sessAccess = cbt_resolve_student_session_access($pdo, $cfgData, $row);
  if (!$sessAccess['allowed']) {
    cbt_json([
      'success' => false,
      'message' => $sessAccess['reason'],
      'sessionInfo' => $sessAccess
    ], 403);
  }

  $userObj = array_merge(cbt_map_siswa($row), ['role' => 'siswa', 'sessionInfo' => $sessAccess]);
  $issueSession('siswa', $userObj);
}

if ($method === 'GET' && $route === 'auth/me') {
  $sess = $getSession();
  if (!$sess) {
    cbt_json(['authenticated' => false], 401);
  }
  cbt_json([
    'authenticated' => true,
    'token' => $sess['token'],
    'user' => $sess['user']
  ]);
}

if ($method === 'POST' && $route === 'auth/logout') {
  cbt_clear_session_cookie();
  cbt_json(['success' => true]);
}

// =========================================================================
// 2. PUBLIC ROUTES
// =========================================================================

if ($method === 'GET' && $route === 'public/settings') {
  try {
    cbt_json($fetchConfig());
  } catch (PDOException $e) {
    if ($e->getCode() === '42S02' || strpos($e->getMessage(), "doesn't exist") !== false) {
      cbt_ensure_schema($pdo);
      cbt_json($fetchConfig());
    }
    throw $e;
  }
}

if ($method === 'GET' && $route === 'public/tingkat') {
  header('Cache-Control: public, max-age=10');
  cbt_json(['success' => true, 'data' => cbt_get_master_tingkat($pdo)]);
}

if ($method === 'GET' && $route === 'public/today-schedule') {
  cbt_sync_auto_schedules($pdo);
  $cfgData = $fetchConfig();
  $allMapel = $fetchAllMapel();
  $nowTs = time();
  $todayWibDate = date('Y-m-d', $nowTs);
  $schedules = [];

  foreach ($allMapel as $m) {
    $startTs = cbt_parse_wib_ts($m['jadwal'] ?? '');
    $endTs = cbt_parse_wib_ts($m['jadwalSelesai'] ?? '');
    $isToday =
      ($startTs !== null && date('Y-m-d', $startTs) === $todayWibDate) ||
      ($endTs !== null && date('Y-m-d', $endTs) === $todayWibDate) ||
      ($m['aktif'] === true);

    if (!$isToday) continue;

    $status = 'selesai';
    if ($m['aktif']) {
      $status = 'berlangsung';
    } elseif ($startTs !== null && $nowTs < $startTs) {
      $status = 'akan_datang';
    }

    $schedules[] = [
      'id' => $m['id'],
      'nama' => $m['nama'],
      'tingkat' => $m['tingkat'],
      'jadwal' => $m['jadwal'] ?? '',
      'jadwalSelesai' => $m['jadwalSelesai'] ?? '',
      'durasi' => $m['durasi'],
      'aktif' => $m['aktif'],
      'autoJadwal' => $m['autoJadwal'] ?? 'Manual',
      'status' => $status,
      '_sortTs' => $startTs ?? PHP_INT_MAX
    ];
  }

  usort($schedules, function ($a, $b) {
    if ($a['_sortTs'] !== $b['_sortTs']) return $a['_sortTs'] <=> $b['_sortTs'];
    $t = strcmp($a['tingkat'], $b['tingkat']);
    return $t !== 0 ? $t : strcmp($a['nama'], $b['nama']);
  });
  foreach ($schedules as &$sc) {
    unset($sc['_sortTs']);
  }

  header('Cache-Control: public, max-age=5');
  cbt_json([
    'serverTimeIso' => cbt_now_iso(),
    'todayWibDate' => $todayWibDate,
    'namaSekolah' => $cfgData['namaSekolah'],
    'judulKegiatan' => $cfgData['judulKegiatan'],
    'schedules' => $schedules
  ]);
}

if ($method === 'GET' && preg_match('#^public/essay-image/hasil/([^/]+)/([^/]+)$#', $route, $m)) {
  $hasilId = urldecode($m[1]);
  $soalId = urldecode($m[2]);
  $st = $pdo->prepare("SELECT jawaban_detail FROM hasil WHERE id = ? LIMIT 1");
  $st->execute([$hasilId]);
  $row = $st->fetch();
  if (!$row) {
    http_response_code(404);
    echo 'Data jawaban tidak ditemukan.';
    exit;
  }
  $detail = json_decode((string)($row['jawaban_detail'] ?? '{}'), true);
  if (!is_array($detail)) $detail = [];
  $answers = array_key_exists('answers', $detail) ? ($detail['answers'] ?? []) : $detail;
  $ans = $answers[$soalId] ?? null;
  if (!is_array($ans)) {
    http_response_code(404);
    echo 'Gambar jawaban esai tidak ditemukan.';
    exit;
  }
  if (!empty($ans['imageUrl']) && is_string($ans['imageUrl']) && strpos($ans['imageUrl'], '/api/public/essay-image/') === 0) {
    $imgKey = substr($ans['imageUrl'], strlen('/api/public/essay-image/'));
    $serveEssayImageFile($imgKey);
  }
  if (!empty($ans['imageData']) && is_string($ans['imageData'])) {
    if (preg_match('/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+\/=]+)$/i', trim($ans['imageData']), $dm)) {
      $mime = strtolower($dm[1]) === 'image/jpg' ? 'image/jpeg' : strtolower($dm[1]);
      $bin = base64_decode($dm[2], true);
      if ($bin !== false) {
        header('Content-Type: ' . $mime);
        header('Content-Disposition: inline');
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: public, max-age=86400');
        echo $bin;
        exit;
      }
    }
  }
  http_response_code(404);
  echo 'Gambar jawaban esai tidak tersedia.';
  exit;
}

if ($method === 'GET' && preg_match('#^public/essay-image/([^/]+)$#', $route, $m)) {
  $serveEssayImageFile(urldecode($m[1]));
}

// =========================================================================
// 3. ADMIN SETTINGS, STAFF CREDENTIALS, DB STATS & RESET
// =========================================================================

if ($method === 'GET' && $route === 'admin/settings') {
  $requireStaffRead();
  cbt_json($fetchConfig());
}

if ($method === 'PUT' && $route === 'admin/settings') {
  $requireAdmin();
  $body = cbt_read_json();

  $curRow = $pdo->query("SELECT meta_json FROM config WHERE id = 1 LIMIT 1")->fetch();
  $meta = ($curRow && !empty($curRow['meta_json'])) ? json_decode((string)$curRow['meta_json'], true) : [];
  if (!is_array($meta)) $meta = [];
  $curSplit = isset($meta['sessionSplit']) && is_array($meta['sessionSplit']) ? $meta['sessionSplit'] : [];
  $sessionKeys = [
    'sesiModeAktif', 'sesiPembagian', 'sesi1Kelas', 'sesiKontrolMode', 'sesiAktifManual',
    'sesi1JamMulai', 'sesi1JamSelesai', 'sesi2JamMulai', 'sesi2JamSelesai', 'antreanMuatDanKirimDetik'
  ];
  $hasSessionPatch = false;
  foreach ($sessionKeys as $sk) {
    if (array_key_exists($sk, $body)) {
      $curSplit[$sk] = $body[$sk];
      $hasSessionPatch = true;
    }
  }
  if ($hasSessionPatch) {
    $meta['sessionSplit'] = cbt_normalize_session_split($curSplit);
  }
  $metaJson = json_encode($meta ?: new stdClass(), JSON_UNESCAPED_UNICODE);

  $st = $pdo->prepare("
    UPDATE config SET
      nama_sekolah = ?,
      judul_kegiatan = ?,
      logo_id = ?,
      anti_cheat = ?,
      fullscreen = ?,
      tampil_nilai = ?,
      auto_submit_exit = ?,
      meta_json = ?,
      updated_at = NOW()
    WHERE id = 1
  ");
  $st->execute([
    trim((string)($body['namaSekolah'] ?? 'SMK NEGERI INDONESIA')),
    trim((string)($body['judulKegiatan'] ?? 'ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT')),
    (string)($body['logoSekolah'] ?? ''),
    ($body['antiKecuranganAktif'] ?? true) !== false ? 'On' : 'Off',
    ($body['layarPenuhAktif'] ?? true) !== false ? 'On' : 'Off',
    !empty($body['tampilNilai']) ? 'On' : 'Off',
    !empty($body['autoSubmitExit']) ? 'On' : 'Off',
    $metaJson
  ]);
  cbt_json([
    'success' => true,
    'message' => 'Pengaturan sekolah & sesi berhasil diperbarui',
    'data' => $fetchConfig()
  ]);
}

if ($method === 'GET' && $route === 'admin/staff-credentials') {
  $requireAdmin();
  cbt_json(array_merge(['success' => true], $getStaffSummary()));
}

if ($method === 'PUT' && $route === 'admin/staff-credentials') {
  $requireAdmin();
  $body = cbt_read_json();
  $target = trim((string)($body['target'] ?? ''));
  $currentAdminPass = trim((string)($body['currentAdminPassword'] ?? ''));
  $newUsername = trim((string)($body['newUsername'] ?? ''));
  $newPassword = trim((string)($body['newPassword'] ?? ''));

  if ($target !== 'admin' && $target !== 'karyawan') {
    cbt_json(['success' => false, 'error' => 'Target akun tidak valid (admin atau karyawan).'], 400);
  }
  if ($currentAdminPass === '') {
    cbt_json(['success' => false, 'error' => 'Password admin saat ini wajib diisi untuk verifikasi keamanan.'], 400);
  }

  $creds = cbt_get_staff_creds($pdo, $cfg);
  if (!cbt_verify_admin_pass_only($creds, $currentAdminPass)) {
    cbt_json(['success' => false, 'error' => 'Password admin saat ini tidak sesuai. Perubahan akun ditolak.'], 403);
  }

  if (strlen($newUsername) < 3 || strlen($newUsername) > 50 || !preg_match('/^[a-zA-Z0-9._-]+$/', $newUsername)) {
    cbt_json(['success' => false, 'error' => 'Username harus 3-50 karakter dan hanya berisi huruf, angka, titik, _ atau -.'], 400);
  }
  if ($newPassword !== '' && (strlen($newPassword) < 6 || strlen($newPassword) > 100)) {
    cbt_json(['success' => false, 'error' => 'Password baru minimal 6 karakter (maksimal 100 karakter).'], 400);
  }

  $otherUsername = $target === 'admin' ? $creds['guruUsername'] : $creds['adminUsername'];
  if (strtolower($newUsername) === strtolower($otherUsername)) {
    cbt_json(['success' => false, 'error' => 'Username sudah dipakai oleh akun lain. Gunakan username berbeda.'], 400);
  }

  $stored = $creds['stored'];
  $nowIso = cbt_now_iso();
  if ($target === 'admin') {
    $existingHash = $stored['admin']['passwordHash'] ?? null;
    $hash = $newPassword !== ''
      ? password_hash($newPassword, PASSWORD_DEFAULT)
      : ($existingHash ?: password_hash($creds['adminPasswordPlain'], PASSWORD_DEFAULT));
    $stored['admin'] = ['username' => $newUsername, 'passwordHash' => $hash, 'updatedAt' => $nowIso];
  } else {
    $existingHash = $stored['karyawan']['passwordHash'] ?? null;
    $hash = $newPassword !== ''
      ? password_hash($newPassword, PASSWORD_DEFAULT)
      : ($existingHash ?: password_hash($creds['guruPasswordPlain'], PASSWORD_DEFAULT));
    $stored['karyawan'] = ['username' => $newUsername, 'passwordHash' => $hash, 'updatedAt' => $nowIso];
  }

  $upd = $pdo->prepare("UPDATE config SET staff_creds_json = ?, updated_at = NOW() WHERE id = 1");
  $upd->execute([json_encode($stored, JSON_UNESCAPED_UNICODE)]);

  cbt_json(array_merge([
    'success' => true,
    'message' => 'Akun ' . ($target === 'admin' ? 'Admin' : 'Karyawan (Guru)') . ' berhasil diperbarui.'
  ], $getStaffSummary()));
}

if ($method === 'GET' && $route === 'admin/db-stats') {
  $requireAdmin();

  $siswaRows = $pdo->query("SELECT nis, nama, kelas, konsentrasi FROM siswa")->fetchAll();
  $mapelRows = $pdo->query("SELECT id_mapel, nama_mapel, jadwal, jadwal_selesai FROM mapel")->fetchAll();
  $soalRows = $pdo->query("SELECT id, pertanyaan, opsi, kunci, gambar FROM soal")->fetchAll();
  $hasilRows = $pdo->query("SELECT id, nis, nama, kelas, jawaban_detail FROM hasil")->fetchAll();
  $sesiRows = $pdo->query("SELECT id, nis, id_mapel, waktu_mulai, jawaban_draft FROM sesi_ujian")->fetchAll();

  $classMap = [];
  foreach ($siswaRows as $sr) {
    $ck = trim((string)($sr['kelas'] ?? ''));
    if ($ck !== '') $classMap[$ck] = true;
  }
  $availableClasses = array_keys($classMap);
  natcasesort($availableClasses);
  $availableClasses = array_values($availableClasses);

  $soalBytesEst = 0;
  $soalImagesBytes = 0;
  $soalWithImagesCount = 0;
  foreach ($soalRows as $s) {
    $imgB = strlen((string)($s['gambar'] ?? ''));
    if ($imgB > 0) {
      $soalWithImagesCount++;
      $soalImagesBytes += $imgB;
    }
    $soalBytesEst += 120 + strlen((string)$s['pertanyaan']) + strlen((string)($s['opsi'] ?? '')) + strlen((string)($s['kunci'] ?? '')) + $imgB;
  }

  $hasilBytesEst = 0;
  foreach ($hasilRows as $h) {
    $hasilBytesEst += 120 + strlen((string)$h['nis']) + strlen((string)$h['nama']) + strlen((string)$h['kelas']) + strlen((string)($h['jawaban_detail'] ?? ''));
  }

  $siswaBytesEst = 0;
  foreach ($siswaRows as $st) {
    $siswaBytesEst += 95 + strlen((string)$st['nis']) + strlen((string)$st['nama']) + strlen((string)$st['kelas']) + strlen((string)($st['konsentrasi'] ?? ''));
  }

  $sesiBytesEst = 0;
  foreach ($sesiRows as $se) {
    $sesiBytesEst += 100 + strlen((string)$se['nis']) + strlen((string)$se['id_mapel']) + strlen((string)$se['waktu_mulai']) + strlen((string)($se['jawaban_draft'] ?? ''));
  }

  $mapelConfigBytesEst = 512;
  foreach ($mapelRows as $m) {
    $mapelConfigBytesEst += 110 + strlen((string)$m['nama_mapel']) + strlen((string)$m['jadwal']) + strlen((string)$m['jadwal_selesai']);
  }

  // Ambil ukuran aktual MySQL dari information_schema (Virtualmin: Space used by databases)
  $realTableBytes = [];
  try {
    $infoStmt = $pdo->query("SELECT TABLE_NAME, (COALESCE(DATA_LENGTH, 0) + COALESCE(INDEX_LENGTH, 0)) AS total_bytes FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()");
    foreach ($infoStmt->fetchAll() as $tr) {
      $tName = strtolower((string)($tr['TABLE_NAME'] ?? ''));
      $realTableBytes[$tName] = (int)($tr['total_bytes'] ?? 0);
    }
  } catch (Throwable $e) {
    $realTableBytes = [];
  }

  $soalBytes = max($soalBytesEst, (int)($realTableBytes['soal'] ?? 0));
  $hasilBytes = max($hasilBytesEst, (int)($realTableBytes['hasil'] ?? 0));
  $siswaBytes = max($siswaBytesEst, (int)($realTableBytes['siswa'] ?? 0));
  $sesiBytes = max($sesiBytesEst, (int)($realTableBytes['sesi_ujian'] ?? 0));
  $mapelConfigBytes = max($mapelConfigBytesEst, (int)($realTableBytes['mapel'] ?? 0) + (int)($realTableBytes['config'] ?? 0));

  $realMySqlTotal = array_sum($realTableBytes);
  $dbUsedBytes = $realMySqlTotal > 0 ? $realMySqlTotal : ($soalBytes + $hasilBytes + $siswaBytes + $sesiBytes + $mapelConfigBytes);

  // Ukur pemakaian file aplikasi web + unggahan foto esai di hosting (Home disk space used)
  $rootDir = dirname(__DIR__);
  $essayDir = $rootDir . '/uploads/essay';
  $appStats = cbt_measure_dir_stats($rootDir, [$essayDir]);
  $essayStats = cbt_measure_dir_stats($essayDir);

  $hostingQuotaGb = max(1.0, (float)($cfg['hosting_quota_gb'] ?? 5));
  $hostingQuotaBytes = (int)round($hostingQuotaGb * 1024 * 1024 * 1024);

  $dbQuotaBytes = $hostingQuotaBytes;
  $dbRemainingBytes = max(0, $dbQuotaBytes - $dbUsedBytes);
  $dbPercentUsed = round(min(100, ($dbUsedBytes / $dbQuotaBytes) * 100), 2);

  // Total pemakaian disk hosting = MySQL DB + file aplikasi + foto jawaban esai
  $storageUsedBytes = $dbUsedBytes + $appStats['bytes'] + $essayStats['bytes'];
  $storageFileCount = $appStats['files'] + $essayStats['files'];
  $storageQuotaBytes = $hostingQuotaBytes;
  $storageRemainingBytes = max(0, $storageQuotaBytes - $storageUsedBytes);
  $storagePercentUsed = round(min(100, ($storageUsedBytes / $storageQuotaBytes) * 100), 2);

  $tables = [
    ['key' => 'soal', 'label' => 'Bank Soal & Gambar', 'rows' => count($soalRows), 'bytes' => $soalBytes, 'color' => '#2563eb'],
    ['key' => 'hasil', 'label' => 'Hasil & Jawaban', 'rows' => count($hasilRows), 'bytes' => $hasilBytes, 'color' => '#059669'],
    ['key' => 'siswa', 'label' => 'Data Siswa', 'rows' => count($siswaRows), 'bytes' => $siswaBytes, 'color' => '#4f46e5'],
    ['key' => 'sesi', 'label' => 'Sesi Ujian Aktif', 'rows' => count($sesiRows), 'bytes' => $sesiBytes, 'color' => '#d97706'],
    ['key' => 'mapel_config', 'label' => 'Mapel & Pengaturan', 'rows' => count($mapelRows) + 1, 'bytes' => $mapelConfigBytes, 'color' => '#0284c7']
  ];

  $largest = $tables[0];
  foreach ($tables as $tb) {
    if ($tb['bytes'] > $largest['bytes']) $largest = $tb;
  }

  $healthStatus = ($dbPercentUsed >= 85 || $storagePercentUsed >= 85)
    ? 'kritis'
    : (($dbPercentUsed >= 65 || $storagePercentUsed >= 65) ? 'perhatian' : 'optimal');

  $fmtMb = fn(int $b): string => number_format($b / (1024 * 1024), 2) . ' MB';
  $notes = [
    'Kuota hosting dikonfigurasi ' . $hostingQuotaGb . ' GB (Database MySQL: ' . ($cfg['db_name'] ?? 'MySQL') . ').',
    'Pemakaian real hosting: Database MySQL ' . $fmtMb($dbUsedBytes) . ' + File Web ' . $fmtMb($appStats['bytes']) . ' (' . $appStats['files'] . ' berkas) + Foto Esai ' . $fmtMb($essayStats['bytes']) . ' (' . $essayStats['files'] . ' foto).'
  ];
  if ($soalWithImagesCount > 0) {
    $notes[] = $soalWithImagesCount . ' soal memiliki gambar tertanam (' . $fmtMb($soalImagesBytes) . ').';
  }

  cbt_json([
    'connected' => true,
    'siswa' => count($siswaRows),
    'mapel' => count($mapelRows),
    'soal' => count($soalRows),
    'hasil' => count($hasilRows),
    'sesiAktif' => count($sesiRows),
    'availableClasses' => $availableClasses,
    'memory' => [
      'dbUsedBytes' => $dbUsedBytes,
      'dbQuotaBytes' => $dbQuotaBytes,
      'dbRemainingBytes' => $dbRemainingBytes,
      'dbPercentUsed' => $dbPercentUsed,
      'storageUsedBytes' => $storageUsedBytes,
      'storageQuotaBytes' => $storageQuotaBytes,
      'storageRemainingBytes' => $storageRemainingBytes,
      'storagePercentUsed' => $storagePercentUsed,
      'storageFileCount' => $storageFileCount,
      'tables' => $tables,
      'insights' => [
        'soalWithImagesCount' => $soalWithImagesCount,
        'soalImagesBytes' => $soalImagesBytes,
        'avgBytesPerSoal' => count($soalRows) > 0 ? (int)round($soalBytes / count($soalRows)) : 0,
        'avgBytesPerHasil' => count($hasilRows) > 0 ? (int)round($hasilBytes / count($hasilRows)) : 0,
        'largestTableLabel' => $largest['label'],
        'largestTableBytes' => $largest['bytes'],
        'healthStatus' => $healthStatus,
        'notes' => $notes
      ]
    ]
  ]);
}

if ($method === 'PUT' && $route === 'admin/supabase-meta') {
  $requireAdmin();
  $body = cbt_read_json();
  $projectName = substr(trim((string)($body['projectName'] ?? '')), 0, 100);
  $ownerEmail = substr(trim((string)($body['ownerEmail'] ?? '')), 0, 120);
  if ($ownerEmail !== '' && !filter_var($ownerEmail, FILTER_VALIDATE_EMAIL)) {
    cbt_json(['success' => false, 'error' => 'Format email tidak valid.'], 400);
  }
  $curRow = $pdo->query("SELECT meta_json FROM config WHERE id = 1 LIMIT 1")->fetch();
  $existingMeta = ($curRow && !empty($curRow['meta_json'])) ? json_decode((string)$curRow['meta_json'], true) : [];
  if (!is_array($existingMeta)) $existingMeta = [];
  $existingMeta['projectName'] = $projectName;
  $existingMeta['ownerEmail'] = $ownerEmail;
  $existingMeta['updatedAt'] = cbt_now_iso();
  $meta = json_encode($existingMeta, JSON_UNESCAPED_UNICODE);
  $pdo->prepare("UPDATE config SET meta_json = ?, updated_at = NOW() WHERE id = 1")->execute([$meta]);
  cbt_json(['success' => true, 'projectInfo' => $getProjectInfo(), 'message' => 'Informasi database berhasil disimpan.']);
}

if ($method === 'POST' && $route === 'admin/database/reset') {
  $requireAdmin();
  $body = cbt_read_json();
  $cleanUser = trim((string)($body['username'] ?? ''));
  $cleanPass = trim((string)($body['password'] ?? ''));
  if ($cleanUser === '' || $cleanPass === '') {
    cbt_json(['success' => false, 'error' => 'Username dan password admin wajib diisi untuk konfirmasi reset database.'], 400);
  }
  $creds = cbt_get_staff_creds($pdo, $cfg);
  if (!cbt_verify_admin($creds, $cleanUser, $cleanPass)) {
    cbt_json(['success' => false, 'error' => 'Konfirmasi gagal: Username atau password admin tidak sesuai!'], 403);
  }

  $pdo->exec("DELETE FROM sesi_ujian");
  $pdo->exec("DELETE FROM hasil");
  $pdo->exec("DELETE FROM soal");
  $pdo->exec("DELETE FROM mapel");
  $pdo->exec("DELETE FROM siswa");

  cbt_delete_essay_files();

  cbt_json([
    'success' => true,
    'message' => 'Seluruh isi data (Siswa, Mapel, Bank Soal, Hasil Ujian, dan Sesi Ujian) berhasil dihapus. Struktur tabel dan pengaturan sekolah tetap utuh.'
  ]);
}

// =========================================================================
// 4. ADMIN ANALYTICS
// =========================================================================

if ($method === 'GET' && $route === 'admin/analytics') {
  $requireStaffRead();
  $mapelFilter = trim((string)($_GET['mapelId'] ?? 'Semua'));
  $tingkatFilter = trim((string)($_GET['tingkat'] ?? 'Semua'));

  $allMapel = $fetchAllMapel();
  $siswas = $fetchAllSiswa();
  $mapelMap = [];
  foreach ($allMapel as $m) $mapelMap[$m['id']] = $m;
  $siswaMap = [];
  foreach ($siswas as $s) $siswaMap[$s['NIS']] = $s;

  $hasilRows = $pdo->query("SELECT id, nis, nama, kelas, tingkat, id_mapel, skor, waktu_selesai, jawaban_detail FROM hasil")->fetchAll();
  $allHasil = array_map(fn($r) => cbt_map_hasil($r, $mapelMap, $siswaMap, false), $hasilRows);

  $filtered = array_values(array_filter($allHasil, function ($h) use ($mapelFilter, $tingkatFilter) {
    $mOk = ($mapelFilter === '' || $mapelFilter === 'Semua' || $h['mapelId'] === $mapelFilter);
    $tOk = ($tingkatFilter === '' || $tingkatFilter === 'Semua' || $h['tingkatSiswa'] === $tingkatFilter);
    return $mOk && $tOk;
  }));

  $totalHasil = count($filtered);
  $sum = 0;
  $maxScore = 0;
  $minScore = $totalHasil > 0 ? 100 : 0;
  $passCount = 0;
  $selesaiCount = 0;
  $timeoutCount = 0;
  $cheatCount = 0;

  $bins = [
    ['label' => '< 50', 'range' => '0 - 49', 'count' => 0, 'colorKey' => 'danger'],
    ['label' => '50 - 69', 'range' => '50 - 69', 'count' => 0, 'colorKey' => 'warn'],
    ['label' => '70 - 74', 'range' => '70 - 74', 'count' => 0, 'colorKey' => 'amber'],
    ['label' => '75 - 84', 'range' => '75 - 84', 'count' => 0, 'colorKey' => 'info'],
    ['label' => '85 - 100', 'range' => '85 - 100', 'count' => 0, 'colorKey' => 'success']
  ];
  $mapelAgg = [];

  foreach ($filtered as $h) {
    $val = (int)$h['nilai'];
    $sum += $val;
    if ($val > $maxScore) $maxScore = $val;
    if ($val < $minScore) $minScore = $val;
    if ($val >= 75) $passCount++;

    if ($h['status'] === 'curang') $cheatCount++;
    elseif ($h['status'] === 'kehabisan_waktu') $timeoutCount++;
    else $selesaiCount++;

    if ($val < 50) $bins[0]['count']++;
    elseif ($val < 70) $bins[1]['count']++;
    elseif ($val < 75) $bins[2]['count']++;
    elseif ($val < 85) $bins[3]['count']++;
    else $bins[4]['count']++;

    $mid = $h['mapelId'];
    if (!isset($mapelAgg[$mid])) {
      $mapelAgg[$mid] = ['scores' => [], 'pass' => 0];
    }
    $mapelAgg[$mid]['scores'][] = $val;
    if ($val >= 75) $mapelAgg[$mid]['pass']++;
  }

  $distribution = array_map(function ($b) use ($totalHasil) {
    $b['percentage'] = $totalHasil > 0 ? (int)round(($b['count'] / $totalHasil) * 100) : 0;
    return $b;
  }, $bins);

  $perMapel = [];
  foreach ($allMapel as $m) {
    if ($mapelFilter !== '' && $mapelFilter !== 'Semua' && $m['id'] !== $mapelFilter) continue;
    if ($tingkatFilter !== '' && $tingkatFilter !== 'Semua' && $m['tingkat'] !== $tingkatFilter) continue;
    $agg = $mapelAgg[$m['id']] ?? null;
    if (!$agg || count($agg['scores']) === 0) {
      $perMapel[] = [
        'mapelId' => $m['id'],
        'namaMapel' => $m['nama'],
        'tingkat' => $m['tingkat'],
        'peserta' => 0,
        'avg' => 0,
        'min' => 0,
        'max' => 0,
        'passCount' => 0,
        'passRate' => 0
      ];
    } else {
      $cnt = count($agg['scores']);
      $perMapel[] = [
        'mapelId' => $m['id'],
        'namaMapel' => $m['nama'],
        'tingkat' => $m['tingkat'],
        'peserta' => $cnt,
        'avg' => round(array_sum($agg['scores']) / $cnt, 1),
        'min' => min($agg['scores']),
        'max' => max($agg['scores']),
        'passCount' => $agg['pass'],
        'passRate' => (int)round(($agg['pass'] / $cnt) * 100)
      ];
    }
  }

  cbt_json([
    'totalHasil' => $totalHasil,
    'avgScore' => $totalHasil > 0 ? round($sum / $totalHasil, 1) : 0,
    'maxScore' => $maxScore,
    'minScore' => $minScore,
    'passCount' => $passCount,
    'passRate' => $totalHasil > 0 ? (int)round(($passCount / $totalHasil) * 100) : 0,
    'remedialCount' => $totalHasil - $passCount,
    'statusCounts' => [
      'selesai' => $selesaiCount,
      'kehabisanWaktu' => $timeoutCount,
      'curang' => $cheatCount
    ],
    'distribution' => $distribution,
    'perMapel' => $perMapel
  ]);
}

// =========================================================================
// 5. ADMIN SISWA CRUD
// =========================================================================

if ($method === 'GET' && $route === 'admin/siswa') {
  $requireStaffRead();
  cbt_json($fetchAllSiswa());
}

if ($method === 'POST' && $route === 'admin/siswa') {
  $requireAdmin();
  $body = cbt_read_json();
  $nis = trim((string)($body['NIS'] ?? ''));
  if ($nis === '') cbt_json(['error' => 'NIS wajib diisi'], 400);

  $chk = $pdo->prepare("SELECT nis FROM siswa WHERE nis = ? LIMIT 1");
  $chk->execute([$nis]);
  if ($chk->fetch()) {
    cbt_json(['error' => 'Siswa dengan NIS tersebut sudah terdaftar'], 400);
  }

  $st = $pdo->prepare("INSERT INTO siswa (nis, nama, kelas, tingkat, konsentrasi, password, status_blokir, pelanggaran) VALUES (?, ?, ?, ?, ?, '', '', 0)");
  $st->execute([
    $nis,
    trim((string)($body['nama'] ?? '')),
    trim((string)($body['kelas'] ?? '')),
    trim((string)($body['tingkat'] ?? '10')) ?: '10',
    trim((string)($body['konsentrasiKeahlian'] ?? 'Umum')) ?: 'Umum'
  ]);

  $sel = $pdo->prepare("SELECT * FROM siswa WHERE nis = ? LIMIT 1");
  $sel->execute([$nis]);
  cbt_json(['success' => true, 'data' => cbt_map_siswa($sel->fetch())]);
}

if ($method === 'POST' && $route === 'admin/siswa/bulk') {
  $requireAdmin();
  $body = cbt_read_json();
  if (!is_array($body)) cbt_json(['error' => 'Data harus berupa list/array siswa'], 400);

  $normalizeTingkat = function ($raw): string {
    $t = strtolower(trim((string)($raw ?? '10')));
    if (strpos($t, 'xii') !== false || $t === '12') return '12';
    if (strpos($t, 'xi') !== false || $t === '11') return '11';
    if ($t === 'x' || $t === '10') return '10';
    return trim((string)($raw ?? '10')) ?: '10';
  };

  $dedup = [];
  foreach ($body as $s) {
    if (!is_array($s)) continue;
    $nis = trim((string)($s['NIS'] ?? ''));
    $nama = trim((string)($s['nama'] ?? ''));
    $kelas = trim((string)($s['kelas'] ?? ''));
    if ($nis === '' || $nama === '' || $kelas === '') continue;
    $dedup[$nis] = [
      'nis' => $nis,
      'nama' => $nama,
      'kelas' => $kelas,
      'tingkat' => $normalizeTingkat($s['tingkat'] ?? '10'),
      'konsentrasi' => trim((string)($s['konsentrasiKeahlian'] ?? 'Umum')) ?: 'Umum'
    ];
  }

  $existingRows = $pdo->query("SELECT nis FROM siswa")->fetchAll();
  $existingSet = array_flip(array_map(fn($r) => (string)$r['nis'], $existingRows));

  $addedCount = 0;
  $updatedCount = 0;

  $pdo->beginTransaction();
  try {
    $ins = $pdo->prepare("
      INSERT INTO siswa (nis, nama, kelas, tingkat, konsentrasi, password, status_blokir, pelanggaran)
      VALUES (?, ?, ?, ?, ?, '', '', 0)
      ON DUPLICATE KEY UPDATE
        nama = VALUES(nama),
        kelas = VALUES(kelas),
        tingkat = VALUES(tingkat),
        konsentrasi = VALUES(konsentrasi),
        updated_at = NOW()
    ");
    foreach ($dedup as $item) {
      if (isset($existingSet[$item['nis']])) $updatedCount++;
      else $addedCount++;
      $ins->execute([$item['nis'], $item['nama'], $item['kelas'], $item['tingkat'], $item['konsentrasi']]);
    }
    $pdo->commit();
  } catch (Throwable $e) {
    $pdo->rollBack();
    cbt_json(['error' => $e->getMessage()], 500);
  }

  cbt_json(['success' => true, 'addedCount' => $addedCount, 'updatedCount' => $updatedCount]);
}

if ($method === 'POST' && $route === 'admin/siswa/bulk-delete') {
  $requireAdmin();
  $body = cbt_read_json();
  $rawList = $body['nisList'] ?? null;
  if (!is_array($rawList) || count($rawList) === 0) {
    cbt_json(['success' => false, 'error' => 'Pilih minimal satu siswa untuk dihapus.'], 400);
  }
  $uniqueNis = array_values(array_unique(array_filter(array_map(fn($n) => trim((string)$n), $rawList))));
  if (count($uniqueNis) === 0) {
    cbt_json(['success' => false, 'error' => 'Daftar NIS tidak valid.'], 400);
  }

  foreach (array_chunk($uniqueNis, 200) as $chunk) {
    $ph = implode(',', array_fill(0, count($chunk), '?'));
    $pdo->prepare("DELETE FROM sesi_ujian WHERE nis IN ($ph)")->execute($chunk);
    $pdo->prepare("DELETE FROM hasil WHERE nis IN ($ph)")->execute($chunk);
    $pdo->prepare("DELETE FROM siswa WHERE nis IN ($ph)")->execute($chunk);
  }
  cbt_delete_essay_files(null, $uniqueNis);
  cbt_json(['success' => true, 'deletedCount' => count($uniqueNis)]);
}

if ($method === 'POST' && $route === 'admin/siswa/delete-all') {
  $requireAdmin();
  $pdo->exec("DELETE FROM sesi_ujian");
  $pdo->exec("DELETE FROM hasil");
  $pdo->exec("DELETE FROM siswa");
  cbt_delete_essay_files();
  cbt_json(['success' => true, 'message' => 'Seluruh data siswa berhasil dihapus dari database.']);
}

if ($method === 'PUT' && preg_match('#^admin/siswa/([^/]+)$#', $route, $m)) {
  $requireAdmin();
  $nis = urldecode($m[1]);
  $body = cbt_read_json();
  $upd = $pdo->prepare("UPDATE siswa SET nama = ?, kelas = ?, tingkat = ?, konsentrasi = ?, updated_at = NOW() WHERE nis = ?");
  $upd->execute([
    trim((string)($body['nama'] ?? '')),
    trim((string)($body['kelas'] ?? '')),
    trim((string)($body['tingkat'] ?? '10')),
    trim((string)($body['konsentrasiKeahlian'] ?? 'Umum')),
    $nis
  ]);
  $sel = $pdo->prepare("SELECT * FROM siswa WHERE nis = ? LIMIT 1");
  $sel->execute([$nis]);
  $row = $sel->fetch();
  if (!$row) cbt_json(['error' => 'Siswa tidak ditemukan'], 404);
  cbt_json(['success' => true, 'data' => cbt_map_siswa($row)]);
}

if ($method === 'DELETE' && preg_match('#^admin/siswa/([^/]+)$#', $route, $m)) {
  $requireAdmin();
  $nis = urldecode($m[1]);
  $pdo->prepare("DELETE FROM sesi_ujian WHERE nis = ?")->execute([$nis]);
  $pdo->prepare("DELETE FROM hasil WHERE nis = ?")->execute([$nis]);
  $pdo->prepare("DELETE FROM siswa WHERE nis = ?")->execute([$nis]);
  cbt_delete_essay_files(null, [$nis]);
  cbt_json(['success' => true]);
}

// =========================================================================
// 6. ADMIN MATA PELAJARAN CRUD
// =========================================================================

if ($method === 'GET' && $route === 'admin/mapel') {
  $requireStaffRead();
  cbt_sync_auto_schedules($pdo);
  cbt_json($fetchAllMapel());
}

if ($method === 'POST' && $route === 'admin/mapel') {
  $requireAdmin();
  $body = cbt_read_json();
  $nama = trim((string)($body['nama'] ?? 'MAPEL'));
  $tingkat = trim((string)($body['tingkat'] ?? '10'));
  $slug = substr(preg_replace('/[^A-Z0-9]+/', '', strtoupper($nama ?: 'MAPEL')), 0, 6) ?: 'MAPEL';
  $idMapel = $slug . '-' . $tingkat . '-' . substr((string)round(microtime(true) * 1000), -4);

  $autoJadwal = (($body['autoJadwal'] ?? 'Manual') === 'Otomatis') ? 'Otomatis' : 'Manual';
  $statusAktif = !empty($body['aktif']) ? 'Aktif' : 'Tidak Aktif';
  if ($autoJadwal === 'Otomatis') {
    $startTs = cbt_parse_wib_ts((string)($body['jadwal'] ?? ''));
    $endTs = cbt_parse_wib_ts((string)($body['jadwalSelesai'] ?? ''));
    if ($startTs !== null) {
      $now = time();
      $open = $endTs !== null ? ($now >= $startTs && $now <= $endTs) : ($now >= $startTs);
      $statusAktif = $open ? 'Aktif' : 'Tidak Aktif';
    }
  }

  $ins = $pdo->prepare("
    INSERT INTO mapel (id_mapel, nama_mapel, tingkat, status_aktif, jadwal, jadwal_selesai, auto_jadwal, durasi, acak_soal)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ");
  $ins->execute([
    $idMapel,
    $nama,
    $tingkat,
    $statusAktif,
    (string)($body['jadwal'] ?? ''),
    (string)($body['jadwalSelesai'] ?? ''),
    $autoJadwal,
    ((int)($body['durasi'] ?? 60)) ?: 60,
    !empty($body['acakSoal']) ? 'Acak' : 'Urut'
  ]);

  $sel = $pdo->prepare("SELECT * FROM mapel WHERE id_mapel = ? LIMIT 1");
  $sel->execute([$idMapel]);
  cbt_json(['success' => true, 'data' => cbt_map_mapel($sel->fetch())]);
}

if ($method === 'PUT' && preg_match('#^admin/mapel/([^/]+)$#', $route, $m)) {
  $requireAdmin();
  $id = urldecode($m[1]);
  $body = cbt_read_json();

  $autoJadwal = (($body['autoJadwal'] ?? 'Manual') === 'Otomatis') ? 'Otomatis' : 'Manual';
  $statusAktif = !empty($body['aktif']) ? 'Aktif' : 'Tidak Aktif';
  if ($autoJadwal === 'Otomatis') {
    $startTs = cbt_parse_wib_ts((string)($body['jadwal'] ?? ''));
    $endTs = cbt_parse_wib_ts((string)($body['jadwalSelesai'] ?? ''));
    if ($startTs !== null) {
      $now = time();
      $open = $endTs !== null ? ($now >= $startTs && $now <= $endTs) : ($now >= $startTs);
      $statusAktif = $open ? 'Aktif' : 'Tidak Aktif';
    }
  }

  $upd = $pdo->prepare("
    UPDATE mapel SET
      nama_mapel = ?,
      tingkat = ?,
      jadwal = ?,
      jadwal_selesai = ?,
      durasi = ?,
      acak_soal = ?,
      status_aktif = ?,
      auto_jadwal = ?,
      updated_at = NOW()
    WHERE id_mapel = ?
  ");
  $upd->execute([
    trim((string)($body['nama'] ?? '')),
    trim((string)($body['tingkat'] ?? '10')),
    (string)($body['jadwal'] ?? ''),
    (string)($body['jadwalSelesai'] ?? ''),
    ((int)($body['durasi'] ?? 60)) ?: 60,
    !empty($body['acakSoal']) ? 'Acak' : 'Urut',
    $statusAktif,
    $autoJadwal,
    $id
  ]);

  $sel = $pdo->prepare("SELECT * FROM mapel WHERE id_mapel = ? LIMIT 1");
  $sel->execute([$id]);
  $row = $sel->fetch();
  if (!$row) cbt_json(['error' => 'Mata pelajaran tidak ditemukan'], 404);
  cbt_json(['success' => true, 'data' => cbt_map_mapel($row)]);
}

if ($method === 'DELETE' && preg_match('#^admin/mapel/([^/]+)$#', $route, $m)) {
  $requireAdmin();
  $id = urldecode($m[1]);
  $pdo->prepare("DELETE FROM soal WHERE id_mapel = ?")->execute([$id]);
  $pdo->prepare("DELETE FROM sesi_ujian WHERE id_mapel = ?")->execute([$id]);
  $pdo->prepare("DELETE FROM hasil WHERE id_mapel = ?")->execute([$id]);
  $pdo->prepare("DELETE FROM mapel WHERE id_mapel = ?")->execute([$id]);
  cbt_delete_essay_files([$id]);
  cbt_json(['success' => true]);
}

// =========================================================================
// 6B. ADMIN MASTER TINGKAT CRUD
// =========================================================================

$buildAdminTingkatPayload = function () use ($pdo): array {
  $list = cbt_get_master_tingkat($pdo);
  $siswaCounts = [];
  foreach ($pdo->query("SELECT tingkat, COUNT(*) AS cnt FROM siswa GROUP BY tingkat")->fetchAll() as $r) {
    $siswaCounts[(string)$r['tingkat']] = (int)$r['cnt'];
  }
  $mapelCounts = [];
  foreach ($pdo->query("SELECT tingkat, COUNT(*) AS cnt FROM mapel GROUP BY tingkat")->fetchAll() as $r) {
    $mapelCounts[(string)$r['tingkat']] = (int)$r['cnt'];
  }
  $soalCounts = [];
  foreach ($pdo->query("SELECT tingkat, COUNT(*) AS cnt FROM soal GROUP BY tingkat")->fetchAll() as $r) {
    $soalCounts[(string)$r['tingkat']] = (int)$r['cnt'];
  }

  $knownKeys = [];
  $enriched = [];
  foreach ($list as $t) {
    $k = $t['id_tingkat'];
    $knownKeys[strtolower($k)] = true;
    $enriched[] = array_merge($t, [
      'jumlahSiswa' => $siswaCounts[$k] ?? 0,
      'jumlahMapel' => $mapelCounts[$k] ?? 0,
      'jumlahSoal' => $soalCounts[$k] ?? 0
    ]);
  }

  $extraKeys = [];
  foreach (array_unique(array_merge(array_keys($siswaCounts), array_keys($mapelCounts), array_keys($soalCounts))) as $ek) {
    $ekTrim = trim((string)$ek);
    if ($ekTrim !== '' && !isset($knownKeys[strtolower($ekTrim)])) {
      $extraKeys[] = $ekTrim;
    }
  }
  sort($extraKeys, SORT_NATURAL | SORT_FLAG_CASE);

  return [
    'success' => true,
    'data' => $enriched,
    'detectedExtraTingkat' => $extraKeys
  ];
};

if ($method === 'GET' && $route === 'admin/tingkat') {
  $requireStaffRead();
  cbt_json($buildAdminTingkatPayload());
}

if ($method === 'POST' && $route === 'admin/tingkat/preset') {
  $requireAdmin();
  $body = cbt_read_json();
  $preset = trim((string)($body['preset'] ?? 'sma_smk'));
  $saved = cbt_save_master_tingkat($pdo, cbt_get_tingkat_preset($preset));
  cbt_json(array_merge($buildAdminTingkatPayload(), ['message' => 'Preset tingkat berhasil diterapkan.', 'saved' => $saved]));
}

if ($method === 'POST' && $route === 'admin/tingkat') {
  $requireAdmin();
  $body = cbt_read_json();
  $idTingkat = substr(trim((string)($body['id_tingkat'] ?? '')), 0, 16);
  $namaTingkat = trim((string)($body['nama_tingkat'] ?? ''));
  if ($idTingkat === '' || preg_match('#[/?\\\\]#', $idTingkat)) {
    cbt_json(['success' => false, 'error' => 'Kode/ID Tingkat wajib diisi (maks 16 karakter tanpa / atau ?).'], 400);
  }
  if ($namaTingkat === '') {
    $namaTingkat = 'Tingkat ' . $idTingkat;
  }
  $list = cbt_get_master_tingkat($pdo);
  foreach ($list as $existing) {
    if (strcasecmp($existing['id_tingkat'], $idTingkat) === 0) {
      cbt_json(['success' => false, 'error' => "Kode Tingkat \"{$idTingkat}\" sudah terdaftar."], 400);
    }
  }
  $maxUrutan = 0;
  foreach ($list as $existing) {
    if ((int)$existing['urutan'] > $maxUrutan) $maxUrutan = (int)$existing['urutan'];
  }
  $urutan = isset($body['urutan']) && is_numeric($body['urutan']) ? max(1, (int)$body['urutan']) : ($maxUrutan + 1);
  $status = (strtolower(trim((string)($body['status'] ?? 'Aktif'))) === 'nonaktif') ? 'Nonaktif' : 'Aktif';
  $list[] = [
    'id_tingkat' => $idTingkat,
    'nama_tingkat' => $namaTingkat,
    'urutan' => $urutan,
    'status' => $status
  ];
  cbt_save_master_tingkat($pdo, $list);
  cbt_json(array_merge($buildAdminTingkatPayload(), ['message' => "Tingkat \"{$namaTingkat}\" berhasil ditambahkan."]));
}

if ($method === 'PUT' && preg_match('#^admin/tingkat/([^/]+)$#', $route, $m)) {
  $requireAdmin();
  $oldId = urldecode($m[1]);
  $body = cbt_read_json();
  $list = cbt_get_master_tingkat($pdo);

  $foundIdx = -1;
  foreach ($list as $idx => $item) {
    if ($item['id_tingkat'] === $oldId) {
      $foundIdx = $idx;
      break;
    }
  }
  if ($foundIdx < 0) {
    cbt_json(['success' => false, 'error' => 'Data tingkat tidak ditemukan.'], 404);
  }

  $newId = isset($body['id_tingkat']) ? substr(trim((string)$body['id_tingkat']), 0, 16) : $oldId;
  if ($newId === '' || preg_match('#[/?\\\\]#', $newId)) {
    cbt_json(['success' => false, 'error' => 'Kode/ID Tingkat tidak valid.'], 400);
  }
  if (strcasecmp($newId, $oldId) !== 0) {
    foreach ($list as $idx => $item) {
      if ($idx !== $foundIdx && strcasecmp($item['id_tingkat'], $newId) === 0) {
        cbt_json(['success' => false, 'error' => "Kode Tingkat \"{$newId}\" sudah digunakan oleh data lain."], 400);
      }
    }
  }

  $namaTingkat = trim((string)($body['nama_tingkat'] ?? $list[$foundIdx]['nama_tingkat']));
  if ($namaTingkat === '') $namaTingkat = 'Tingkat ' . $newId;
  $urutan = isset($body['urutan']) && is_numeric($body['urutan']) ? max(1, (int)$body['urutan']) : (int)$list[$foundIdx]['urutan'];
  $status = isset($body['status'])
    ? ((strtolower(trim((string)$body['status'])) === 'nonaktif') ? 'Nonaktif' : 'Aktif')
    : $list[$foundIdx]['status'];

  $list[$foundIdx] = [
    'id_tingkat' => $newId,
    'nama_tingkat' => $namaTingkat,
    'urutan' => $urutan,
    'status' => $status
  ];

  $cascade = ($body['cascadeRename'] ?? true) !== false;
  if ($newId !== $oldId && $cascade) {
    $pdo->prepare("UPDATE siswa SET tingkat = ?, updated_at = NOW() WHERE tingkat = ?")->execute([$newId, $oldId]);
    $pdo->prepare("UPDATE mapel SET tingkat = ?, updated_at = NOW() WHERE tingkat = ?")->execute([$newId, $oldId]);
    $pdo->prepare("UPDATE soal SET tingkat = ? WHERE tingkat = ?")->execute([$newId, $oldId]);
    $pdo->prepare("UPDATE hasil SET tingkat = ? WHERE tingkat = ?")->execute([$newId, $oldId]);
  }

  cbt_save_master_tingkat($pdo, $list);
  cbt_json(array_merge($buildAdminTingkatPayload(), ['message' => "Tingkat \"{$namaTingkat}\" berhasil diperbarui."]));
}

if ($method === 'DELETE' && preg_match('#^admin/tingkat/([^/]+)$#', $route, $m)) {
  $requireAdmin();
  $targetId = urldecode($m[1]);
  $list = cbt_get_master_tingkat($pdo);
  if (count($list) <= 1) {
    cbt_json(['success' => false, 'error' => 'Minimal harus ada 1 Master Tingkat yang tersisa.'], 400);
  }
  $nextList = array_values(array_filter($list, fn($item) => $item['id_tingkat'] !== $targetId));
  if (count($nextList) === count($list)) {
    cbt_json(['success' => false, 'error' => 'Data tingkat tidak ditemukan.'], 404);
  }
  cbt_save_master_tingkat($pdo, $nextList);
  cbt_json(array_merge($buildAdminTingkatPayload(), ['message' => "Tingkat \"{$targetId}\" berhasil dihapus dari daftar Master Tingkat."]));
}

// =========================================================================
// 7. ADMIN SOAL CRUD & BULK
// =========================================================================

if ($method === 'GET' && $route === 'admin/soal') {
  $sess = $requireStaffRead();
  $mapelId = isset($_GET['mapelId']) ? trim((string)$_GET['mapelId']) : null;
  $list = $fetchAllSoal($mapelId);
  if ($sess['role'] === 'guru') {
    foreach ($list as &$q) {
      unset($q['kunciJawaban']);
    }
  }
  cbt_json($list);
}

if ($method === 'POST' && $route === 'admin/soal') {
  $requireAdmin();
  $body = cbt_read_json();
  if (empty($body['mapelId'])) cbt_json(['error' => 'Mata pelajaran wajib dipilih'], 400);

  $stMax = $pdo->prepare("SELECT MAX(no_urut) AS max_no FROM soal WHERE id_mapel = ?");
  $stMax->execute([(string)$body['mapelId']]);
  $maxRow = $stMax->fetch();
  $nextNo = ((int)($maxRow['max_no'] ?? 0)) + 1;
  $p = cbt_app_soal_to_db($body, $nextNo);

  $ins = $pdo->prepare("
    INSERT INTO soal (no_urut, id_mapel, tingkat, tipe, pertanyaan, opsi, kunci, bobot, gambar)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ");
  $ins->execute([
    $p['no_urut'],
    $p['id_mapel'],
    $p['tingkat'],
    $p['tipe'],
    $p['pertanyaan'],
    $p['opsi'],
    $p['kunci'],
    $p['bobot'],
    $p['gambar']
  ]);
  $newId = $pdo->lastInsertId();
  $sel = $pdo->prepare("SELECT * FROM soal WHERE id = ? LIMIT 1");
  $sel->execute([$newId]);
  cbt_json(['success' => true, 'data' => cbt_map_soal($sel->fetch())]);
}

if ($method === 'POST' && $route === 'admin/soal/bulk') {
  $requireAdmin();
  $body = cbt_read_json();
  $items = (isset($body['items']) && is_array($body['items'])) ? $body['items'] : $body;
  if (!is_array($items) || count($items) === 0) {
    cbt_json(['error' => 'Daftar soal untuk diimpor kosong.'], 400);
  }

  $mapels = $fetchAllMapel();
  $mapelMap = [];
  foreach ($mapels as $m) $mapelMap[$m['id']] = $m;

  $maxNoByMapel = [];
  foreach ($items as $item) {
    $mid = trim((string)($item['mapelId'] ?? ''));
    if ($mid !== '' && !isset($maxNoByMapel[$mid])) {
      $stMax = $pdo->prepare("SELECT MAX(no_urut) AS max_no FROM soal WHERE id_mapel = ?");
      $stMax->execute([$mid]);
      $r = $stMax->fetch();
      $maxNoByMapel[$mid] = (int)($r['max_no'] ?? 0);
    }
  }

  $inserted = [];
  $pdo->beginTransaction();
  try {
    $ins = $pdo->prepare("
      INSERT INTO soal (no_urut, id_mapel, tingkat, tipe, pertanyaan, opsi, kunci, bobot, gambar)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ");
    $sel = $pdo->prepare("SELECT * FROM soal WHERE id = ? LIMIT 1");
    foreach ($items as $item) {
      if (!is_array($item)) continue;
      $mid = trim((string)($item['mapelId'] ?? ''));
      $pert = trim((string)($item['pertanyaan'] ?? ''));
      if ($mid === '' || !isset($mapelMap[$mid]) || $pert === '') continue;

      $curMax = $maxNoByMapel[$mid] ?? 0;
      $explicitNo = (int)($item['noUrut'] ?? 0);
      $assignedNo = $explicitNo > 0 ? $explicitNo : ($curMax + 1);
      $maxNoByMapel[$mid] = max($curMax, $assignedNo);

      $item['mapelId'] = $mid;
      if (empty($item['tingkat'])) $item['tingkat'] = $mapelMap[$mid]['tingkat'];
      $p = cbt_app_soal_to_db($item, $assignedNo);

      $ins->execute([
        $p['no_urut'],
        $p['id_mapel'],
        $p['tingkat'],
        $p['tipe'],
        $p['pertanyaan'],
        $p['opsi'],
        $p['kunci'],
        $p['bobot'],
        $p['gambar']
      ]);
      $sel->execute([$pdo->lastInsertId()]);
      $inserted[] = cbt_map_soal($sel->fetch());
    }
    $pdo->commit();
  } catch (Throwable $e) {
    $pdo->rollBack();
    cbt_json(['error' => $e->getMessage()], 500);
  }

  if (count($inserted) === 0) {
    cbt_json(['error' => 'Tidak ada baris soal valid yang cocok dengan Mata Pelajaran terdaftar.'], 400);
  }

  cbt_json(['success' => true, 'insertedCount' => count($inserted), 'data' => $inserted]);
}

if ($method === 'POST' && $route === 'admin/soal/bulk-delete') {
  $requireAdmin();
  $body = cbt_read_json();
  $rawIds = $body['ids'] ?? null;
  if (!is_array($rawIds) || count($rawIds) === 0) {
    cbt_json(['success' => false, 'error' => 'Pilih minimal satu butir soal untuk dihapus.'], 400);
  }
  $uniqueIds = array_values(array_unique(array_filter(array_map('intval', $rawIds), fn($n) => $n > 0)));
  if (count($uniqueIds) === 0) {
    cbt_json(['success' => false, 'error' => 'Daftar ID soal tidak valid.'], 400);
  }
  foreach (array_chunk($uniqueIds, 200) as $chunk) {
    $ph = implode(',', array_fill(0, count($chunk), '?'));
    $pdo->prepare("DELETE FROM soal WHERE id IN ($ph)")->execute($chunk);
  }
  cbt_delete_essay_files(null, null, array_map('strval', $uniqueIds));
  cbt_json(['success' => true, 'deletedCount' => count($uniqueIds)]);
}

if ($method === 'PUT' && preg_match('#^admin/soal/(\d+)$#', $route, $m)) {
  $requireAdmin();
  $id = (int)$m[1];
  $body = cbt_read_json();
  $p = cbt_app_soal_to_db($body, ((int)($body['noUrut'] ?? 1)) ?: 1);

  $upd = $pdo->prepare("
    UPDATE soal SET
      no_urut = ?,
      id_mapel = ?,
      tingkat = ?,
      tipe = ?,
      pertanyaan = ?,
      opsi = ?,
      kunci = ?,
      bobot = ?,
      gambar = ?
    WHERE id = ?
  ");
  $upd->execute([
    $p['no_urut'],
    $p['id_mapel'],
    $p['tingkat'],
    $p['tipe'],
    $p['pertanyaan'],
    $p['opsi'],
    $p['kunci'],
    $p['bobot'],
    $p['gambar'],
    $id
  ]);

  $sel = $pdo->prepare("SELECT * FROM soal WHERE id = ? LIMIT 1");
  $sel->execute([$id]);
  $row = $sel->fetch();
  if (!$row) cbt_json(['error' => 'Soal tidak ditemukan'], 404);
  cbt_json(['success' => true, 'data' => cbt_map_soal($row)]);
}

if ($method === 'DELETE' && preg_match('#^admin/soal/(\d+)$#', $route, $m)) {
  $requireAdmin();
  $id = (int)$m[1];
  $pdo->prepare("DELETE FROM soal WHERE id = ?")->execute([$id]);
  cbt_delete_essay_files(null, null, [(string)$id]);
  cbt_json(['success' => true]);
}

// =========================================================================
// 8. ADMIN AI PEMBUAT SOAL (OPSIONAL VIA cURL KE GEMINI REST API)
// =========================================================================

if ($method === 'GET' && $route === 'admin/ai/status') {
  $requireStaffRead();
  $key = trim((string)($cfg['gemini_api_key'] ?? ''));
  cbt_json([
    'success' => true,
    'configured' => $key !== '',
    'primaryModel' => 'gemini-4-hydrogen',
    'fallbackModel' => 'gemini-3.5-flash-lite'
  ]);
}

if ($method === 'POST' && $route === 'admin/ai/generate-soal') {
  $requireAdmin();
  @set_time_limit(90);
  $apiKey = trim((string)($cfg['gemini_api_key'] ?? ''));
  if ($apiKey === '') {
    cbt_json([
      'success' => false,
      'error' => 'API Key Gemini belum diisi. Buka file api/config.php dan isi gemini_api_key jika ingin memakai Generator Soal AI.'
    ], 500);
  }
  if (!function_exists('curl_init')) {
    cbt_json([
      'success' => false,
      'error' => 'Ekstensi PHP cURL tidak aktif di server ini sehingga Generator Soal AI tidak tersedia.'
    ], 500);
  }

  $body = cbt_read_json();
  $mapelMode = (trim((string)($body['mapelMode'] ?? 'menu')) === 'custom') ? 'custom' : 'menu';
  $mapelId = trim((string)($body['mapelId'] ?? ''));
  $customMapelNama = trim((string)($body['customMapelNama'] ?? ''));
  $customTingkat = trim((string)($body['customTingkat'] ?? ''));
  $isCustom = ($mapelMode === 'custom') || ($mapelId === '' && $customMapelNama !== '');
  $tipe = trim((string)($body['tipe'] ?? 'pg'));
  $diff = strtolower(trim((string)($body['tingkatKesulitan'] ?? 'sedang')));
  if (!in_array($diff, ['mudah', 'sedang', 'sulit'], true)) $diff = 'sedang';
  $jumlah = max(1, min(15, (int)($body['jumlah'] ?? 5)));
  $topik = trim((string)($body['topik'] ?? ''));
  $bloom = trim((string)($body['taksonomiBloom'] ?? ''));
  $stimulus = trim((string)($body['konteksStimulus'] ?? ''));
  $bahasa = trim((string)($body['bahasa'] ?? 'Indonesia')) === 'Inggris' ? 'Inggris' : 'Indonesia';
  $defaultBobot = $diff === 'mudah' ? 2 : ($diff === 'sulit' ? 4 : 3);
  $bobot = ((int)($body['bobot'] ?? 0) > 0) ? min(100, (int)$body['bobot']) : $defaultBobot;

  if (!$isCustom && $mapelId === '') cbt_json(['success' => false, 'error' => 'Mata pelajaran wajib dipilih.'], 400);
  if ($isCustom && ($customMapelNama === '' || $customTingkat === '')) cbt_json(['success' => false, 'error' => 'Nama mapel & tingkat custom wajib diisi.'], 400);
  if (!in_array($tipe, ['pg', 'pg_kompleks', 'pg_kategori', 'menjodohkan', 'essay'], true)) cbt_json(['success' => false, 'error' => 'Tipe soal tidak valid.'], 400);
  if ($topik === '') cbt_json(['success' => false, 'error' => 'Topik wajib diisi.'], 400);

  $startNoUrut = 1;
  if ($isCustom) {
    $mapelObj = ['id' => '', 'nama' => $customMapelNama, 'tingkat' => $customTingkat];
  } else {
    $stM = $pdo->prepare("SELECT * FROM mapel WHERE id_mapel = ? LIMIT 1");
    $stM->execute([$mapelId]);
    $mr = $stM->fetch();
    if (!$mr) cbt_json(['success' => false, 'error' => 'Mata pelajaran tidak ditemukan.'], 404);
    $mapelObj = ['id' => $mr['id_mapel'], 'nama' => $mr['nama_mapel'], 'tingkat' => $mr['tingkat']];
    $stMax = $pdo->prepare("SELECT MAX(no_urut) AS max_no FROM soal WHERE id_mapel = ?");
    $stMax->execute([$mapelId]);
    $startNoUrut = ((int)($stMax->fetch()['max_no'] ?? 0)) + 1;
  }

  switch ($tipe) {
    case 'pg':
      $formatDesc = '{"questions":[{"pertanyaan":"...","opsiA":"...","opsiB":"...","opsiC":"...","opsiD":"...","opsiE":"...","kunciHuruf":"A","taksonomi":"C2","pembahasan":"..."}]}';
      break;
    case 'pg_kompleks':
      $formatDesc = '{"questions":[{"pertanyaan":"...","opsiA":"...","opsiB":"...","opsiC":"...","opsiD":"...","opsiE":"...","kunciHurufList":["A","C"],"taksonomi":"C3","pembahasan":"..."}]}';
      break;
    case 'pg_kategori':
      $formatDesc = '{"questions":[{"pertanyaan":"...","pernyataanList":[{"pernyataan":"...","kunci":"Benar"},{"pernyataan":"...","kunci":"Salah"}],"taksonomi":"C4","pembahasan":"..."}]}';
      break;
    case 'menjodohkan':
      $formatDesc = '{"questions":[{"pertanyaan":"...","pasangan":[{"kiri":"...","kanan":"..."}],"pengecohKanan":["..."],"taksonomi":"C3","pembahasan":"..."}]}';
      break;
    default:
      $formatDesc = '{"questions":[{"pertanyaan":"...","kataKunciPenilaian":"...","rubrikSingkat":"...","taksonomi":"C4","pembahasan":"..."}]}';
      break;
  }

  $prompt = "Buatlah tepat {$jumlah} butir soal ujian CBT tingkat SMA/SMK dalam format JSON persis seperti contoh ini:\n{$formatDesc}\n"
    . "Mata Pelajaran: {$mapelObj['nama']}\nTingkat/Kelas: {$mapelObj['tingkat']}\nTopik: {$topik}\nKesulitan: {$diff}\nBahasa: {$bahasa}\n"
    . ($bloom !== '' ? "Taksonomi: {$bloom}\n" : '')
    . ($stimulus !== '' ? "Konteks: {$stimulus}\n" : '')
    . "Jangan sertakan nomor soal di awal pertanyaan. Kembalikan hanya JSON valid.";

  if ($tipe === 'pg') {
    $itemSchema = [
      'type' => 'OBJECT',
      'properties' => [
        'pertanyaan' => ['type' => 'STRING'],
        'opsiA' => ['type' => 'STRING'],
        'opsiB' => ['type' => 'STRING'],
        'opsiC' => ['type' => 'STRING'],
        'opsiD' => ['type' => 'STRING'],
        'opsiE' => ['type' => 'STRING'],
        'kunciHuruf' => ['type' => 'STRING'],
        'taksonomi' => ['type' => 'STRING'],
        'pembahasan' => ['type' => 'STRING']
      ],
      'required' => ['pertanyaan', 'opsiA', 'opsiB', 'opsiC', 'opsiD', 'opsiE', 'kunciHuruf', 'pembahasan']
    ];
  } elseif ($tipe === 'pg_kompleks') {
    $itemSchema = [
      'type' => 'OBJECT',
      'properties' => [
        'pertanyaan' => ['type' => 'STRING'],
        'opsiA' => ['type' => 'STRING'],
        'opsiB' => ['type' => 'STRING'],
        'opsiC' => ['type' => 'STRING'],
        'opsiD' => ['type' => 'STRING'],
        'opsiE' => ['type' => 'STRING'],
        'kunciHurufList' => ['type' => 'ARRAY', 'items' => ['type' => 'STRING']],
        'taksonomi' => ['type' => 'STRING'],
        'pembahasan' => ['type' => 'STRING']
      ],
      'required' => ['pertanyaan', 'opsiA', 'opsiB', 'opsiC', 'opsiD', 'opsiE', 'kunciHurufList', 'pembahasan']
    ];
  } elseif ($tipe === 'pg_kategori') {
    $itemSchema = [
      'type' => 'OBJECT',
      'properties' => [
        'pertanyaan' => ['type' => 'STRING'],
        'pernyataanList' => [
          'type' => 'ARRAY',
          'items' => [
            'type' => 'OBJECT',
            'properties' => [
              'pernyataan' => ['type' => 'STRING'],
              'kunci' => ['type' => 'STRING']
            ],
            'required' => ['pernyataan', 'kunci']
          ]
        ],
        'taksonomi' => ['type' => 'STRING'],
        'pembahasan' => ['type' => 'STRING']
      ],
      'required' => ['pertanyaan', 'pernyataanList', 'pembahasan']
    ];
  } elseif ($tipe === 'menjodohkan') {
    $itemSchema = [
      'type' => 'OBJECT',
      'properties' => [
        'pertanyaan' => ['type' => 'STRING'],
        'pasangan' => [
          'type' => 'ARRAY',
          'items' => [
            'type' => 'OBJECT',
            'properties' => [
              'kiri' => ['type' => 'STRING'],
              'kanan' => ['type' => 'STRING']
            ],
            'required' => ['kiri', 'kanan']
          ]
        ],
        'pengecohKanan' => ['type' => 'ARRAY', 'items' => ['type' => 'STRING']],
        'taksonomi' => ['type' => 'STRING'],
        'pembahasan' => ['type' => 'STRING']
      ],
      'required' => ['pertanyaan', 'pasangan', 'pengecohKanan', 'pembahasan']
    ];
  } else {
    $itemSchema = [
      'type' => 'OBJECT',
      'properties' => [
        'pertanyaan' => ['type' => 'STRING'],
        'kataKunciPenilaian' => ['type' => 'STRING'],
        'rubrikSingkat' => ['type' => 'STRING'],
        'taksonomi' => ['type' => 'STRING'],
        'pembahasan' => ['type' => 'STRING']
      ],
      'required' => ['pertanyaan', 'kataKunciPenilaian', 'rubrikSingkat', 'pembahasan']
    ];
  }

  $responseSchema = [
    'type' => 'OBJECT',
    'properties' => [
      'questions' => [
        'type' => 'ARRAY',
        'items' => $itemSchema
      ]
    ],
    'required' => ['questions']
  ];

  $extractQuestionList = static function (string $rawText): array {
    $clean = trim($rawText);
    $clean = preg_replace('/^\xEF\xBB\xBF/', '', $clean) ?? $clean;
    if (preg_match('/^```(?:json)?\s*([\s\S]*?)\s*```$/i', $clean, $m)) {
      $clean = trim($m[1]);
    }
    $decoded = json_decode($clean, true);
    if (!is_array($decoded)) {
      $firstObj = strpos($clean, '{');
      $lastObj = strrpos($clean, '}');
      if ($firstObj !== false && $lastObj !== false && $lastObj > $firstObj) {
        $decoded = json_decode(substr($clean, $firstObj, $lastObj - $firstObj + 1), true);
      }
    }
    if (!is_array($decoded)) {
      $firstArr = strpos($clean, '[');
      $lastArr = strrpos($clean, ']');
      if ($firstArr !== false && $lastArr !== false && $lastArr > $firstArr) {
        $decoded = json_decode(substr($clean, $firstArr, $lastArr - $firstArr + 1), true);
      }
    }
    if (!is_array($decoded)) {
      return [];
    }
    foreach (['questions', 'soal', 'items', 'data'] as $key) {
      if (isset($decoded[$key]) && is_array($decoded[$key])) {
        return array_values(array_filter($decoded[$key], 'is_array'));
      }
    }
    if (isset($decoded[0]) && is_array($decoded[0])) {
      return array_values(array_filter($decoded, 'is_array'));
    }
    return [];
  };

  $modelConfigs = [
    [
      'model' => 'gemini-4-hydrogen',
      'attempts' => 2,
      'generationConfig' => [
        'responseMimeType' => 'application/json',
        'responseSchema' => $responseSchema,
        'thinkingConfig' => ['thinkingLevel' => ($diff === 'sulit' ? 'MEDIUM' : 'LOW')]
      ]
    ],
    [
      'model' => 'gemini-3.5-flash-lite',
      'attempts' => 2,
      'generationConfig' => [
        'responseMimeType' => 'application/json',
        'responseSchema' => $responseSchema
      ]
    ]
  ];

  $usedModel = $modelConfigs[0]['model'];
  $respRaw = false;
  $httpCode = 0;
  $curlErr = '';
  $lastApiMsg = '';
  $lastFinishReason = '';
  $rawList = [];

  foreach ($modelConfigs as $candidateCfg) {
    $candidateModel = $candidateCfg['model'];
    $maxAttempts = max(1, (int)($candidateCfg['attempts'] ?? 1));
    $stopAll = false;

    for ($attempt = 0; $attempt < $maxAttempts; $attempt++) {
      if ($attempt > 0) {
        usleep((int)(1200000 * $attempt));
      }
      $ch = curl_init("https://generativelanguage.googleapis.com/v1beta/models/{$candidateModel}:generateContent?key=" . urlencode($apiKey));
      curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 35,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode([
          'contents' => [['parts' => [['text' => $prompt]]]],
          'generationConfig' => $candidateCfg['generationConfig']
        ], JSON_UNESCAPED_UNICODE)
      ]);
      $respRaw = curl_exec($ch);
      $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
      $curlErr = curl_error($ch);
      curl_close($ch);

      if ($respRaw === false || $curlErr !== '') {
        $stopAll = true;
        break;
      }

      if ($httpCode >= 200 && $httpCode < 300) {
        $apiJson = json_decode((string)$respRaw, true);
        $candidate0 = is_array($apiJson['candidates'][0] ?? null) ? $apiJson['candidates'][0] : [];
        $lastFinishReason = (string)($candidate0['finishReason'] ?? '');
        $parts = is_array($candidate0['content']['parts'] ?? null) ? $candidate0['content']['parts'] : [];
        $nonThoughtChunks = [];
        $allTextChunks = [];
        foreach ($parts as $part) {
          if (!is_array($part) || !isset($part['text'])) continue;
          $t = (string)$part['text'];
          $allTextChunks[] = $t;
          if (empty($part['thought'])) {
            $nonThoughtChunks[] = $t;
          }
        }
        $textOut = count($nonThoughtChunks) > 0
          ? implode("\n", $nonThoughtChunks)
          : implode("\n", $allTextChunks);

        $parsedList = $extractQuestionList($textOut);
        if (count($parsedList) > 0) {
          $rawList = $parsedList;
          $usedModel = $candidateModel;
          $stopAll = true;
          break;
        }
        $lastApiMsg = $lastFinishReason !== ''
          ? "Respons AI belum berformat daftar soal (finishReason: {$lastFinishReason})"
          : 'Respons AI belum berformat daftar soal JSON yang valid';
        break;
      }

      $errParsed = is_string($respRaw) ? json_decode($respRaw, true) : null;
      $lastApiMsg = (string)($errParsed['error']['message'] ?? '');

      if ($httpCode === 401 || $httpCode === 403) {
        $stopAll = true;
        break;
      }

      $isTransient = in_array($httpCode, [429, 500, 502, 503, 504], true);
      if (!$isTransient) {
        break;
      }
    }

    if ($stopAll) {
      break;
    }
    usleep(800000);
  }

  if (count($rawList) === 0) {
    if ($curlErr !== '') {
      cbt_json([
        'success' => false,
        'error' => 'Server hosting memblokir atau gagal menjangkau Gemini API (' . $curlErr . '). Periksa ekstensi php-curl atau firewall outbound pada hosting Anda, atau gunakan fitur Import Excel/Word.'
      ], 502);
    }
    if ($httpCode === 503) {
      cbt_json([
        'success' => false,
        'error' => 'Server Gemini AI sedang mengalami lonjakan antrean sementara (HTTP 503). Sistem sudah mencoba ulang otomatis namun server AI masih sibuk—tunggu 15–30 detik lalu klik Buat Soal lagi, atau kurangi jumlah soal menjadi 3–5 butir.'
      ], 503);
    }
    if ($httpCode === 429) {
      cbt_json([
        'success' => false,
        'error' => 'Batas permintaan (kuota/rate limit) API Key Gemini tercapai sementara (HTTP 429). Tunggu 1 menit lalu coba lagi atau periksa kuota API Key Anda.'
      ], 429);
    }
    if ($httpCode >= 400) {
      $detail = $lastApiMsg !== '' ? "HTTP {$httpCode}: {$lastApiMsg}" : "HTTP {$httpCode}";
      cbt_json(['success' => false, 'error' => 'Gagal menghubungi Gemini API (' . $detail . ').'], 502);
    }
    $reasonSuffix = $lastApiMsg !== '' ? " ({$lastApiMsg})" : '';
    cbt_json([
      'success' => false,
      'error' => 'AI tidak mengembalikan daftar soal yang valid' . $reasonSuffix . '. Coba perjelas topik atau kurangi jumlah soal per generate (misal 5 soal).'
    ], 500);
  }
  $model = $usedModel;

  $letters = ['A', 'B', 'C', 'D', 'E'];
  $drafts = [];
  foreach ($rawList as $idx => $raw) {
    $tempId = 'ai-' . time() . '-' . $idx . '-' . bin2hex(random_bytes(3));
    $noUrut = $startNoUrut + $idx;
    $pert = trim((string)($raw['pertanyaan'] ?? ''));
    $pembahasan = trim((string)($raw['pembahasan'] ?? ''));
    $taksonomi = trim((string)($raw['taksonomi'] ?? ''));
    if ($tipe === 'pg') {
      $opsiPG = [
        trim((string)($raw['opsiA'] ?? '')),
        trim((string)($raw['opsiB'] ?? '')),
        trim((string)($raw['opsiC'] ?? '')),
        trim((string)($raw['opsiD'] ?? '')),
        trim((string)($raw['opsiE'] ?? ''))
      ];
      $kIdx = max(0, (int)array_search(strtoupper(trim((string)($raw['kunciHuruf'] ?? 'A'))), $letters, true));
      $drafts[] = [
        'tempId' => $tempId, 'noUrut' => $noUrut, 'mapelId' => $mapelObj['id'], 'tingkat' => $mapelObj['tingkat'],
        'tipe' => 'pg', 'pertanyaan' => $pert, 'opsiPG' => $opsiPG, 'kunciJawaban' => $opsiPG[$kIdx] ?? ($opsiPG[0] ?? ''),
        'bobot' => $bobot, 'tingkatKesulitan' => $diff, 'pembahasan' => $pembahasan, 'taksonomi' => $taksonomi
      ];
    } elseif ($tipe === 'pg_kompleks') {
      $opsiPGK = array_values(array_filter([
        trim((string)($raw['opsiA'] ?? '')),
        trim((string)($raw['opsiB'] ?? '')),
        trim((string)($raw['opsiC'] ?? '')),
        trim((string)($raw['opsiD'] ?? '')),
        trim((string)($raw['opsiE'] ?? ''))
      ]));
      $kunci = [];
      foreach ((array)($raw['kunciHurufList'] ?? []) as $h) {
        $li = array_search(strtoupper(trim((string)$h)), $letters, true);
        if ($li !== false && isset($opsiPGK[$li])) $kunci[] = $opsiPGK[$li];
      }
      if (!$kunci && isset($opsiPGK[0])) $kunci[] = $opsiPGK[0];
      $drafts[] = [
        'tempId' => $tempId, 'noUrut' => $noUrut, 'mapelId' => $mapelObj['id'], 'tingkat' => $mapelObj['tingkat'],
        'tipe' => 'pg_kompleks', 'pertanyaan' => $pert, 'opsiPGKompleks' => $opsiPGK, 'kunciJawaban' => array_values(array_unique($kunci)),
        'bobot' => $bobot, 'tingkatKesulitan' => $diff, 'pembahasan' => $pembahasan, 'taksonomi' => $taksonomi
      ];
    } elseif ($tipe === 'pg_kategori') {
      $opsiKat = [];
      $kunciKat = [];
      foreach ((array)($raw['pernyataanList'] ?? []) as $si => $st) {
        $sid = 'S' . ($si + 1);
        $opsiKat[] = ['id' => $sid, 'pernyataan' => trim((string)($st['pernyataan'] ?? ''))];
        $kunciKat[$sid] = (strtolower(trim((string)($st['kunci'] ?? ''))) === 'salah') ? 'Salah' : 'Benar';
      }
      $drafts[] = [
        'tempId' => $tempId, 'noUrut' => $noUrut, 'mapelId' => $mapelObj['id'], 'tingkat' => $mapelObj['tingkat'],
        'tipe' => 'pg_kategori', 'pertanyaan' => $pert, 'opsiPGKategori' => $opsiKat, 'kunciJawaban' => $kunciKat,
        'bobot' => $bobot, 'tingkatKesulitan' => $diff, 'pembahasan' => $pembahasan, 'taksonomi' => $taksonomi
      ];
    } elseif ($tipe === 'menjodohkan') {
      $kiri = [];
      $kananPool = [];
      $kunciMap = [];
      foreach ((array)($raw['pasangan'] ?? []) as $p) {
        $kl = trim((string)($p['kiri'] ?? ''));
        $kr = trim((string)($p['kanan'] ?? ''));
        if ($kl !== '' && $kr !== '') {
          $kiri[] = $kl;
          if (!in_array($kr, $kananPool, true)) $kananPool[] = $kr;
          $kunciMap[$kl] = $kr;
        }
      }
      foreach ((array)($raw['pengecohKanan'] ?? []) as $d) {
        $ds = trim((string)$d);
        if ($ds !== '' && !in_array($ds, $kananPool, true)) $kananPool[] = $ds;
      }
      shuffle($kananPool);
      $drafts[] = [
        'tempId' => $tempId, 'noUrut' => $noUrut, 'mapelId' => $mapelObj['id'], 'tingkat' => $mapelObj['tingkat'],
        'tipe' => 'menjodohkan', 'pertanyaan' => $pert, 'opsiMenjodohkan' => ['kiri' => $kiri, 'kanan' => $kananPool],
        'kunciJawaban' => $kunciMap, 'bobot' => $bobot, 'tingkatKesulitan' => $diff, 'pembahasan' => $pembahasan, 'taksonomi' => $taksonomi
      ];
    } else {
      $drafts[] = [
        'tempId' => $tempId, 'noUrut' => $noUrut, 'mapelId' => $mapelObj['id'], 'tingkat' => $mapelObj['tingkat'],
        'tipe' => 'essay', 'pertanyaan' => $pert, 'kunciJawaban' => trim((string)($raw['kataKunciPenilaian'] ?? '')),
        'bobot' => $bobot, 'tingkatKesulitan' => $diff, 'pembahasan' => $pembahasan,
        'rubrikSingkat' => trim((string)($raw['rubrikSingkat'] ?? '')), 'taksonomi' => $taksonomi
      ];
    }
  }

  cbt_json([
    'success' => true,
    'model' => $model,
    'mapelMode' => $isCustom ? 'custom' : 'menu',
    'mapelNama' => $mapelObj['nama'],
    'tingkat' => $mapelObj['tingkat'],
    'questions' => $drafts
  ]);
}

// =========================================================================
// 9. ADMIN RESULTS & RESET + SUSULAN
// =========================================================================

if ($method === 'GET' && $route === 'admin/results') {
  $requireStaffRead();
  $mode = strtolower(trim((string)($_GET['mode'] ?? 'full')));
  $includeAnswers = ($mode !== 'summary');

  $mapelMap = [];
  foreach ($fetchAllMapel() as $m) $mapelMap[$m['id']] = $m;
  $siswaMap = [];
  foreach ($fetchAllSiswa() as $s) $siswaMap[$s['NIS']] = $s;

  $rows = $pdo->query("SELECT id, nis, nama, kelas, tingkat, id_mapel, skor, waktu_selesai, jawaban_detail FROM hasil ORDER BY id DESC")->fetchAll();
  $out = array_map(fn($r) => cbt_map_hasil($r, $mapelMap, $siswaMap, $includeAnswers), $rows);
  cbt_json($out);
}

if ($method === 'GET' && preg_match('#^admin/results/([^/]+)/detail$#', $route, $m)) {
  $requireStaffRead();
  $hasilId = urldecode($m[1]);
  $st = $pdo->prepare("SELECT id, nis, nama, kelas, tingkat, id_mapel, skor, waktu_selesai, jawaban_detail FROM hasil WHERE id = ? LIMIT 1");
  $st->execute([$hasilId]);
  $row = $st->fetch();
  if (!$row) cbt_json(['success' => false, 'error' => 'Data hasil ujian tidak ditemukan.'], 404);

  $mapelMap = [];
  foreach ($fetchAllMapel() as $mp) $mapelMap[$mp['id']] = $mp;
  $siswaMap = [];
  foreach ($fetchAllSiswa() as $sw) $siswaMap[$sw['NIS']] = $sw;
  cbt_json(['success' => true, 'result' => cbt_map_hasil($row, $mapelMap, $siswaMap, true)]);
}

if ($method === 'POST' && $route === 'admin/results/reset') {
  $requireAdmin();
  $body = cbt_read_json();
  $nis = trim((string)($body['NIS'] ?? ''));
  $mapelId = trim((string)($body['mapelId'] ?? ''));
  if ($nis === '') cbt_json(['error' => 'NIS wajib disertakan'], 400);

  if ($mapelId !== '') {
    $pdo->prepare("DELETE FROM hasil WHERE nis = ? AND id_mapel = ?")->execute([$nis, $mapelId]);
    $pdo->prepare("DELETE FROM sesi_ujian WHERE nis = ? AND id_mapel = ?")->execute([$nis, $mapelId]);
    cbt_delete_essay_files([$mapelId], [$nis]);
  } else {
    $pdo->prepare("DELETE FROM hasil WHERE nis = ?")->execute([$nis]);
    $pdo->prepare("DELETE FROM sesi_ujian WHERE nis = ?")->execute([$nis]);
    cbt_delete_essay_files(null, [$nis]);
  }
  $pdo->prepare("UPDATE siswa SET status_blokir = '', pelanggaran = 0, updated_at = NOW() WHERE nis = ?")->execute([$nis]);
  cbt_json(['success' => true, 'message' => "Status ujian siswa NIS {$nis} berhasil direset."]);
}

if ($method === 'POST' && $route === 'admin/results/delete') {
  $requireAdmin();
  $body = cbt_read_json();
  $nis = trim((string)($body['NIS'] ?? ''));
  $mapelId = trim((string)($body['mapelId'] ?? ''));
  $alsoDeleteStudent = !empty($body['alsoDeleteStudent']);
  if ($nis === '') cbt_json(['success' => false, 'error' => 'NIS wajib disertakan'], 400);

  if ($alsoDeleteStudent) {
    $pdo->prepare("DELETE FROM sesi_ujian WHERE nis = ?")->execute([$nis]);
    $pdo->prepare("DELETE FROM hasil WHERE nis = ?")->execute([$nis]);
    $pdo->prepare("DELETE FROM siswa WHERE nis = ?")->execute([$nis]);
    cbt_delete_essay_files(null, [$nis]);
    cbt_json(['success' => true, 'message' => "Data siswa NIS {$nis} beserta seluruh hasil ujiannya berhasil dihapus."]);
  }

  if ($mapelId !== '') {
    $pdo->prepare("DELETE FROM hasil WHERE nis = ? AND id_mapel = ?")->execute([$nis, $mapelId]);
    $pdo->prepare("DELETE FROM sesi_ujian WHERE nis = ? AND id_mapel = ?")->execute([$nis, $mapelId]);
    cbt_delete_essay_files([$mapelId], [$nis]);
  } else {
    $pdo->prepare("DELETE FROM hasil WHERE nis = ?")->execute([$nis]);
    $pdo->prepare("DELETE FROM sesi_ujian WHERE nis = ?")->execute([$nis]);
    cbt_delete_essay_files(null, [$nis]);
  }
  $pdo->prepare("UPDATE siswa SET status_blokir = '', pelanggaran = 0, updated_at = NOW() WHERE nis = ?")->execute([$nis]);
  cbt_json(['success' => true, 'message' => "Data hasil ujian siswa NIS {$nis} berhasil dihapus."]);
}

if ($method === 'POST' && $route === 'admin/results/bulk-delete') {
  $requireAdmin();
  $body = cbt_read_json();
  $rawItems = $body['items'] ?? null;
  if (!is_array($rawItems) || count($rawItems) === 0) {
    cbt_json(['success' => false, 'error' => 'Pilih minimal satu data hasil ujian untuk dihapus.'], 400);
  }

  $pairs = [];
  $affectedNis = [];
  foreach ($rawItems as $it) {
    $n = trim((string)($it['NIS'] ?? ''));
    $m = trim((string)($it['mapelId'] ?? ''));
    if ($n !== '' && $m !== '') {
      $pairs[$n . '::' . $m] = [$n, $m];
      $affectedNis[$n] = true;
    }
  }
  if (count($pairs) === 0) {
    cbt_json(['success' => false, 'error' => 'Daftar data hasil ujian tidak valid.'], 400);
  }

  $delH = $pdo->prepare("DELETE FROM hasil WHERE nis = ? AND id_mapel = ?");
  $delS = $pdo->prepare("DELETE FROM sesi_ujian WHERE nis = ? AND id_mapel = ?");
  foreach ($pairs as [$n, $m]) {
    $delH->execute([$n, $m]);
    $delS->execute([$n, $m]);
  }
  cbt_delete_essay_files(null, null, null, array_values($pairs));
  $updSiswa = $pdo->prepare("UPDATE siswa SET status_blokir = '', pelanggaran = 0, updated_at = NOW() WHERE nis = ?");
  foreach (array_keys($affectedNis) as $n) {
    $updSiswa->execute([$n]);
  }
  cbt_json(['success' => true, 'deletedCount' => count($pairs)]);
}

if ($method === 'GET' && $route === 'admin/susulan') {
  $requireStaffRead();
  cbt_sync_auto_schedules($pdo);
  cbt_auto_finalize_expired($pdo);

  $mapelIdParam = trim((string)($_GET['mapelId'] ?? ''));
  $siswas = $fetchAllSiswa();
  $mapels = $fetchAllMapel();
  $targetMapels = ($mapelIdParam !== '' && $mapelIdParam !== 'Semua')
    ? array_values(array_filter($mapels, fn($m) => $m['id'] === $mapelIdParam))
    : $mapels;

  $hasilMap = [];
  foreach ($pdo->query("SELECT nis, id_mapel, skor, waktu_selesai FROM hasil")->fetchAll() as $hr) {
    $hasilMap[$hr['nis'] . '::' . $hr['id_mapel']] = [
      'nilai' => (int)($hr['skor'] ?? 0),
      'waktuSelesai' => (string)($hr['waktu_selesai'] ?? '')
    ];
  }
  $sesiMap = [];
  foreach ($pdo->query("SELECT nis, id_mapel, status FROM sesi_ujian")->fetchAll() as $sr) {
    $sesiMap[$sr['nis'] . '::' . $sr['id_mapel']] = $sr;
  }

  $items = [];
  $completedItems = [];
  $cellStatMap = [];
  $totalWajib = 0;
  $sudahSelesai = 0;
  $belumMengerjakan = 0;
  $curang = 0;
  $kehabisanWaktu = 0;
  $sedangMengerjakan = 0;

  foreach ($targetMapels as $mapel) {
    foreach ($siswas as $siswa) {
      if ($siswa['tingkat'] !== $mapel['tingkat']) continue;
      $totalWajib++;
      $cellKey = $mapel['id'] . '::' . $siswa['tingkat'] . '::' . $siswa['kelas'];
      if (!isset($cellStatMap[$cellKey])) {
        $cellStatMap[$cellKey] = [
          'mapelId' => $mapel['id'],
          'namaMapel' => $mapel['nama'],
          'tingkat' => $siswa['tingkat'],
          'kelas' => $siswa['kelas'],
          'konsentrasiKeahlian' => $siswa['konsentrasiKeahlian'],
          'totalWajib' => 0,
          'sudahSelesai' => 0
        ];
      }
      $cellStatMap[$cellKey]['totalWajib']++;

      $key = $siswa['NIS'] . '::' . $mapel['id'];
      if (isset($hasilMap[$key])) {
        $sudahSelesai++;
        $cellStatMap[$cellKey]['sudahSelesai']++;
        $h = $hasilMap[$key];
        $completedItems[] = [
          'NIS' => $siswa['NIS'],
          'nama' => $siswa['nama'],
          'kelas' => $siswa['kelas'],
          'tingkat' => $siswa['tingkat'],
          'konsentrasiKeahlian' => $siswa['konsentrasiKeahlian'],
          'mapelId' => $mapel['id'],
          'namaMapel' => $mapel['nama'],
          'jadwal' => $mapel['jadwal'],
          'statusSusulan' => 'sudah_selesai',
          'pelanggaran' => $siswa['cheatAttempts'],
          'keterangan' => 'Sudah Selesai Ujian (Nilai: ' . $h['nilai'] . ')',
          'waktuSelesai' => $h['waktuSelesai'],
          'skor' => $h['nilai']
        ];
        continue;
      }

      $sesi = $sesiMap[$key] ?? null;
      $sesiSt = strtolower((string)($sesi['status'] ?? ''));

      if (strpos($sesiSt, 'curang') !== false || (!empty($siswa['statusBlokir']) && $sesi)) {
        $curang++;
        $items[] = [
          'NIS' => $siswa['NIS'], 'nama' => $siswa['nama'], 'kelas' => $siswa['kelas'],
          'tingkat' => $siswa['tingkat'], 'konsentrasiKeahlian' => $siswa['konsentrasiKeahlian'],
          'mapelId' => $mapel['id'], 'namaMapel' => $mapel['nama'], 'jadwal' => $mapel['jadwal'],
          'statusSusulan' => 'curang',
          'pelanggaran' => $siswa['cheatAttempts'] ?: 3,
          'keterangan' => 'Terkunci / Pelanggaran (Belum Ada di Hasil — Perlu Reset)'
        ];
      } elseif (strpos($sesiSt, 'habis') !== false) {
        $kehabisanWaktu++;
        $items[] = [
          'NIS' => $siswa['NIS'], 'nama' => $siswa['nama'], 'kelas' => $siswa['kelas'],
          'tingkat' => $siswa['tingkat'], 'konsentrasiKeahlian' => $siswa['konsentrasiKeahlian'],
          'mapelId' => $mapel['id'], 'namaMapel' => $mapel['nama'], 'jadwal' => $mapel['jadwal'],
          'statusSusulan' => 'kehabisan_waktu',
          'pelanggaran' => $siswa['cheatAttempts'],
          'keterangan' => 'Waktu Ujian Habis & Belum Masuk Hasil'
        ];
      } elseif ($sesi && strpos($sesiSt, 'sedang') !== false) {
        $sedangMengerjakan++;
        $items[] = [
          'NIS' => $siswa['NIS'], 'nama' => $siswa['nama'], 'kelas' => $siswa['kelas'],
          'tingkat' => $siswa['tingkat'], 'konsentrasiKeahlian' => $siswa['konsentrasiKeahlian'],
          'mapelId' => $mapel['id'], 'namaMapel' => $mapel['nama'], 'jadwal' => $mapel['jadwal'],
          'statusSusulan' => 'sedang_mengerjakan',
          'pelanggaran' => $siswa['cheatAttempts'],
          'keterangan' => 'Sesi Belum Selesai / Belum Masuk Hasil'
        ];
      } else {
        $belumMengerjakan++;
        $items[] = [
          'NIS' => $siswa['NIS'], 'nama' => $siswa['nama'], 'kelas' => $siswa['kelas'],
          'tingkat' => $siswa['tingkat'], 'konsentrasiKeahlian' => $siswa['konsentrasiKeahlian'],
          'mapelId' => $mapel['id'], 'namaMapel' => $mapel['nama'], 'jadwal' => $mapel['jadwal'],
          'statusSusulan' => 'belum_mengerjakan',
          'pelanggaran' => $siswa['cheatAttempts'],
          'keterangan' => 'Belum Ada di Data Hasil Ujian'
        ];
      }
    }
  }

  cbt_json([
    'summary' => [
      'totalWajib' => $totalWajib,
      'sudahSelesai' => $sudahSelesai,
      'belumMengerjakan' => $belumMengerjakan,
      'curang' => $curang,
      'kehabisanWaktu' => $kehabisanWaktu,
      'sedangMengerjakan' => $sedangMengerjakan,
      'totalSusulan' => count($items)
    ],
    'items' => $items,
    'completedItems' => $completedItems,
    'cellStats' => array_values($cellStatMap)
  ]);
}

// =========================================================================
// 10. STUDENT ROUTES
// =========================================================================

if ($method === 'GET' && preg_match('#^student/session/([^/]+)$#', $route, $m)) {
  $sess = $requireStudent();
  $nis = urldecode($m[1]);
  if ((string)($sess['user']['NIS'] ?? '') !== $nis) {
    cbt_json(['error' => 'Akses sesi siswa tidak sah.'], 403);
  }

  cbt_sync_auto_schedules($pdo);
  cbt_auto_finalize_expired($pdo);

  $stSiswa = $pdo->prepare("SELECT * FROM siswa WHERE nis = ? LIMIT 1");
  $stSiswa->execute([$nis]);
  $siswaRow = $stSiswa->fetch();
  if (!$siswaRow) cbt_json(['error' => 'Siswa tidak ditemukan'], 404);
  $siswa = cbt_map_siswa($siswaRow);

  $mapels = $fetchAllMapel();
  $mapelMap = [];
  foreach ($mapels as $mp) $mapelMap[$mp['id']] = $mp;

  $stHasil = $pdo->prepare("SELECT * FROM hasil WHERE nis = ?");
  $stHasil->execute([$nis]);
  $results = array_map(fn($r) => cbt_map_hasil($r, $mapelMap, [$siswa['NIS'] => $siswa], true), $stHasil->fetchAll());

  $availableExams = array_values(array_filter($mapels, fn($mp) => $mp['tingkat'] === $siswa['tingkat'] && $mp['aktif']));

  $stSesi = $pdo->prepare("SELECT * FROM sesi_ujian WHERE nis = ? AND LOWER(status) LIKE '%sedang%' LIMIT 1");
  $stSesi->execute([$nis]);
  $activeSesi = $stSesi->fetch();
  $activeSession = null;
  if ($activeSesi) {
    $mp = $mapelMap[$activeSesi['id_mapel']] ?? null;
    $totalSecs = (($mp['durasi'] ?? 60) * 60);
    $mulaiTs = strtotime((string)$activeSesi['waktu_mulai']) ?: time();
    $elapsed = max(0, time() - $mulaiTs);
    $draft = json_decode((string)($activeSesi['jawaban_draft'] ?? '{}'), true);
    $activeSession = [
      'NIS' => $siswa['NIS'],
      'mapelId' => (string)$activeSesi['id_mapel'],
      'sisaWaktuDetik' => max(15, $totalSecs - $elapsed),
      'cheatAttempts' => $siswa['cheatAttempts'],
      'jawaban' => is_array($draft) && $draft !== [] ? $draft : new stdClass(),
      'lastActive' => (string)$activeSesi['waktu_mulai']
    ];
  }

  $sessionInfo = cbt_resolve_student_session_access($pdo, $fetchConfig(), $siswaRow);

  cbt_json([
    'serverTimeIso' => cbt_now_iso(),
    'siswa' => $siswa,
    'sessionInfo' => $sessionInfo,
    'activeSession' => $activeSession,
    'completedExamIds' => array_map(fn($r) => $r['mapelId'], $results),
    'availableExams' => $availableExams,
    'results' => $results
  ]);
}

if ($method === 'POST' && $route === 'student/start-exam') {
  $sess = $requireStudent();
  $body = cbt_read_json();
  $nis = trim((string)($body['NIS'] ?? ''));
  $mapelId = trim((string)($body['mapelId'] ?? ''));
  if ((string)($sess['user']['NIS'] ?? '') !== $nis) {
    cbt_json(['error' => 'Akses siswa tidak sesuai dengan sesi login.'], 403);
  }

  cbt_sync_auto_schedules($pdo);

  $stSiswa = $pdo->prepare("SELECT * FROM siswa WHERE nis = ? LIMIT 1");
  $stSiswa->execute([$nis]);
  $siswaRow = $stSiswa->fetch();

  $stMapel = $pdo->prepare("SELECT * FROM mapel WHERE id_mapel = ? LIMIT 1");
  $stMapel->execute([$mapelId]);
  $mapelRow = $stMapel->fetch();

  if (!$siswaRow || !$mapelRow) {
    cbt_json(['error' => 'Siswa atau Mata Pelajaran tidak valid!'], 400);
  }
  $siswa = cbt_map_siswa($siswaRow);
  $mapel = cbt_map_mapel($mapelRow);

  if (!$mapel['aktif']) {
    cbt_json(['error' => 'Ujian untuk mata pelajaran ini belum aktif atau sudah ditutup.'], 400);
  }
  if (!empty($siswa['statusBlokir'])) {
    cbt_json(['error' => 'Akun Anda sedang diblokir sementara karena pelanggaran ujian. Hubungi proktor untuk reset.'], 403);
  }

  $stHasil = $pdo->prepare("SELECT id FROM hasil WHERE nis = ? AND id_mapel = ? LIMIT 1");
  $stHasil->execute([$nis, $mapelId]);
  if ($stHasil->fetch()) {
    cbt_json(['error' => 'Anda sudah menyelesaikan ujian untuk mata pelajaran ini!'], 400);
  }

  $stSesi = $pdo->prepare("SELECT * FROM sesi_ujian WHERE nis = ? AND id_mapel = ? LIMIT 1");
  $stSesi->execute([$nis, $mapelId]);
  $existingSesi = $stSesi->fetch();

  if (!$existingSesi) {
    $sessAccess = cbt_resolve_student_session_access($pdo, $fetchConfig(), $siswaRow);
    if (!$sessAccess['allowed']) {
      cbt_json(['error' => $sessAccess['reason'], 'sessionInfo' => $sessAccess], 403);
    }
  }

  $sisaWaktuDetik = (int)$mapel['durasi'] * 60;
  if ($mapel['autoJadwal'] === 'Otomatis' && !empty($mapel['jadwalSelesai'])) {
    $endTs = cbt_parse_wib_ts($mapel['jadwalSelesai']);
    if ($endTs !== null) {
      if (!$existingSesi && time() >= $endTs) {
        cbt_json(['error' => 'Batas waktu jadwal ujian telah berakhir.'], 400);
      }
      $sisaWaktuDetik = min($sisaWaktuDetik, max(15, $endTs - time()));
    }
  }

  $waktuMulai = cbt_now_iso();
  $restoredDraft = [];
  if (!$existingSesi) {
    $pdo->prepare("INSERT INTO sesi_ujian (nis, id_mapel, status, waktu_mulai, jawaban_draft) VALUES (?, ?, 'Sedang Mengerjakan', ?, '{}')")
        ->execute([$nis, $mapelId, $waktuMulai]);
  } else {
    $waktuMulai = (string)$existingSesi['waktu_mulai'];
    $mulaiTs = strtotime($waktuMulai) ?: time();
    $elapsed = max(0, time() - $mulaiTs);
    $sisaWaktuDetik = min($sisaWaktuDetik, max(15, ((int)$mapel['durasi'] * 60) - $elapsed));
    if (($existingSesi['status'] ?? '') !== 'Sedang Mengerjakan') {
      $pdo->prepare("UPDATE sesi_ujian SET status = 'Sedang Mengerjakan', waktu_selesai = NULL WHERE id = ?")
          ->execute([$existingSesi['id']]);
    }
    $parsedDraft = json_decode((string)($existingSesi['jawaban_draft'] ?? '{}'), true);
    if (is_array($parsedDraft)) $restoredDraft = $parsedDraft;
  }

  $questions = $fetchAllSoal($mapelId);
  if (!empty($mapel['acakSoal']) && count($questions) > 1) {
    shuffle($questions);
  }

  $safeQuestions = array_map(function ($q) {
    unset($q['kunciJawaban']);
    return $q;
  }, $questions);

  cbt_json([
    'serverTimeIso' => cbt_now_iso(),
    'session' => [
      'NIS' => $nis,
      'mapelId' => $mapelId,
      'sisaWaktuDetik' => $sisaWaktuDetik,
      'cheatAttempts' => $siswa['cheatAttempts'],
      'jawaban' => $restoredDraft !== [] ? $restoredDraft : new stdClass(),
      'lastActive' => $waktuMulai,
      'isNewSession' => !$existingSesi,
      'serverTimeIso' => cbt_now_iso()
    ],
    'questions' => $safeQuestions
  ]);
}

if ($method === 'POST' && $route === 'student/essay-image') {
  $sess = $requireStudent();
  $body = cbt_read_json();
  $nis = trim((string)($body['NIS'] ?? ''));
  $mapelId = trim((string)($body['mapelId'] ?? ''));
  $soalId = trim((string)($body['soalId'] ?? ''));
  $rawData = trim((string)($body['imageData'] ?? ''));
  if ((string)($sess['user']['NIS'] ?? '') !== $nis) {
    cbt_json(['success' => false, 'error' => 'Akses tidak sah.'], 403);
  }
  if ($nis === '' || $mapelId === '' || $soalId === '' || $rawData === '') {
    cbt_json(['success' => false, 'error' => 'Data foto jawaban esai tidak lengkap.'], 400);
  }
  $saved = cbt_save_essay_image_data($nis, $mapelId, $soalId, $rawData);
  if (!$saved) {
    cbt_json(['success' => false, 'error' => 'Format gambar harus JPG/PNG/WEBP dengan ukuran maksimal 3 MB.'], 400);
  }
  cbt_json([
    'success' => true,
    'storedInBucket' => true,
    'imageId' => $saved['imageId'],
    'imageUrl' => $saved['imageUrl']
  ]);
}

if ($method === 'POST' && $route === 'student/update-progress') {
  $sess = $requireStudent();
  $body = cbt_read_json();
  $nis = trim((string)($body['NIS'] ?? ''));
  $mapelId = trim((string)($body['mapelId'] ?? ''));
  $jawaban = is_array($body['jawaban'] ?? null) ? $body['jawaban'] : [];
  if ((string)($sess['user']['NIS'] ?? '') !== $nis) {
    cbt_json(['error' => 'Akses tidak sah'], 403);
  }
  if ($nis === '' || $mapelId === '') {
    cbt_json(['error' => 'Data tidak lengkap'], 400);
  }

  $st = $pdo->prepare("SELECT id, jawaban_draft FROM sesi_ujian WHERE nis = ? AND id_mapel = ? LIMIT 1");
  $st->execute([$nis, $mapelId]);
  $row = $st->fetch();
  if ($row) {
    $prev = json_decode((string)($row['jawaban_draft'] ?? '{}'), true);
    if (!is_array($prev)) $prev = [];
    $removedSoalIds = [];
    foreach ($jawaban as $qKey => $newVal) {
      if (isset($prev[$qKey]) && is_array($prev[$qKey]) && (!empty($prev[$qKey]['imageId']) || !empty($prev[$qKey]['imageUrl']))) {
        $hasImageNow = is_array($newVal) && (!empty($newVal['imageId']) || !empty($newVal['imageUrl']) || !empty($newVal['imageData']));
        if (!$hasImageNow) {
          $removedSoalIds[] = (string)$qKey;
        }
      }
    }
    if ($removedSoalIds) {
      cbt_delete_essay_files([$mapelId], [$nis], $removedSoalIds);
    }
    $merged = array_merge($prev, $jawaban);
    $pdo->prepare("UPDATE sesi_ujian SET jawaban_draft = ?, updated_at = NOW() WHERE id = ?")
        ->execute([json_encode($merged ?: new stdClass(), JSON_UNESCAPED_UNICODE), $row['id']]);
  }
  cbt_json(['success' => true]);
}

if ($method === 'POST' && $route === 'student/submit-exam') {
  $sess = $requireStudent();
  $body = cbt_read_json();
  $nis = trim((string)($body['NIS'] ?? ''));
  $mapelId = trim((string)($body['mapelId'] ?? ''));
  $status = (string)($body['status'] ?? 'selesai');
  if (!in_array($status, ['selesai', 'curang', 'kehabisan_waktu'], true)) $status = 'selesai';
  $jawaban = is_array($body['jawaban'] ?? null) ? $body['jawaban'] : null;

  if ((string)($sess['user']['NIS'] ?? '') !== $nis) {
    cbt_json(['error' => 'Akses tidak sah'], 403);
  }
  if ($nis === '' || $mapelId === '') {
    cbt_json(['error' => 'NIS dan mapelId wajib diisi'], 400);
  }

  try {
    $res = cbt_finalize_exam($pdo, $nis, $mapelId, $status, $jawaban);
    cbt_json(['success' => true, 'result' => $res]);
  } catch (Throwable $e) {
    cbt_json(['error' => $e->getMessage()], 500);
  }
}

if ($method === 'POST' && $route === 'student/log-cheat') {
  $sess = $requireStudent();
  $body = cbt_read_json();
  $nis = trim((string)($body['NIS'] ?? ''));
  if ((string)($sess['user']['NIS'] ?? '') !== $nis) {
    cbt_json(['error' => 'Akses tidak sah'], 403);
  }
  $st = $pdo->prepare("SELECT pelanggaran FROM siswa WHERE nis = ? LIMIT 1");
  $st->execute([$nis]);
  $r = $st->fetch();
  $nextCount = ((int)($r['pelanggaran'] ?? 0)) + 1;
  $pdo->prepare("UPDATE siswa SET pelanggaran = ?, updated_at = NOW() WHERE nis = ?")->execute([$nextCount, $nis]);
  cbt_json(['success' => true, 'cheatAttempts' => $nextCount]);
}

if ($method === 'POST' && $route === 'student/trigger-cheat') {
  $sess = $requireStudent();
  $body = cbt_read_json();
  $nis = trim((string)($body['NIS'] ?? ''));
  $mapelId = trim((string)($body['mapelId'] ?? ''));
  $jawaban = is_array($body['jawaban'] ?? null) ? $body['jawaban'] : [];
  if ((string)($sess['user']['NIS'] ?? '') !== $nis) {
    cbt_json(['error' => 'Akses tidak sah'], 403);
  }

  $stS = $pdo->prepare("SELECT * FROM siswa WHERE nis = ? LIMIT 1");
  $stS->execute([$nis]);
  $siswaRow = $stS->fetch();
  $stM = $pdo->prepare("SELECT * FROM mapel WHERE id_mapel = ? LIMIT 1");
  $stM->execute([$mapelId]);
  $mapelRow = $stM->fetch();
  if (!$siswaRow || !$mapelRow) {
    cbt_json(['error' => 'Data siswa atau mapel tidak ditemukan'], 400);
  }
  $siswa = cbt_map_siswa($siswaRow);
  $mapel = cbt_map_mapel($mapelRow);

  $stSesi = $pdo->prepare("SELECT jawaban_draft FROM sesi_ujian WHERE nis = ? AND id_mapel = ? LIMIT 1");
  $stSesi->execute([$nis, $mapelId]);
  $sr = $stSesi->fetch();
  $draft = ($sr && !empty($sr['jawaban_draft'])) ? json_decode((string)$sr['jawaban_draft'], true) : [];
  if (!is_array($draft)) $draft = [];
  $studentAnswers = array_merge($draft, $jawaban);
  $nowIso = cbt_now_iso();

  $detailJson = json_encode([
    'answers' => $studentAnswers ?: new stdClass(),
    'status' => 'curang',
    'konsentrasi' => $siswa['konsentrasiKeahlian']
  ], JSON_UNESCAPED_UNICODE);

  $pdo->prepare("DELETE FROM hasil WHERE nis = ? AND id_mapel = ?")->execute([$nis, $mapelId]);
  $pdo->prepare("INSERT INTO hasil (nis, nama, kelas, tingkat, id_mapel, skor, waktu_selesai, jawaban_detail) VALUES (?, ?, ?, ?, ?, 0, ?, ?)")
      ->execute([$nis, $siswa['nama'], $siswa['kelas'], $siswa['tingkat'], $mapelId, $nowIso, $detailJson]);
  $hid = $pdo->lastInsertId();

  $pdo->prepare("UPDATE siswa SET status_blokir = 'Curang', pelanggaran = 3, updated_at = NOW() WHERE nis = ?")->execute([$nis]);
  $pdo->prepare("UPDATE sesi_ujian SET status = 'Curang', waktu_selesai = ? WHERE nis = ? AND id_mapel = ?")->execute([$nowIso, $nis, $mapelId]);

  $selH = $pdo->prepare("SELECT * FROM hasil WHERE id = ? LIMIT 1");
  $selH->execute([$hid]);
  cbt_json([
    'success' => true,
    'message' => 'Kecurangan terdeteksi! Jawaban diriset dan ujian dibatalkan.',
    'result' => cbt_map_hasil($selH->fetch(), [$mapel['id'] => $mapel], [$siswa['NIS'] => $siswa], true)
  ]);
}

// =========================================================================
// FALLBACK 404 JSON
// =========================================================================

cbt_json(['success' => false, 'error' => 'Endpoint API tidak ditemukan: ' . $route], 404);
