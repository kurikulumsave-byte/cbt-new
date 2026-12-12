<?php
/**
 * Setup Wizard Otomatis CBT Pro 2026 (Hosting PHP + MySQL / Virtualmin / cPanel / XAMPP)
 * Setelah selesai, klik tombol "Hapus setup.php & Buka Aplikasi" demi keamanan.
 */

declare(strict_types=1);

$configPath = __DIR__ . '/api/config.php';
$helpersPath = __DIR__ . '/api/helpers.php';
$essayDir = __DIR__ . '/uploads/essay';

if (!is_file($configPath) || !is_file($helpersPath)) {
  http_response_code(500);
  exit('File api/config.php atau api/helpers.php tidak ditemukan. Pastikan seluruh isi folder dist-hosting sudah diupload.');
}

require_once $helpersPath;
$cfg = require $configPath;

function h(string $s): string {
  return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
}

function is_placeholder_cfg(array $c): bool {
  $name = trim((string)($c['cbt_sekolah'] ?? ''));
  $user = trim((string)($c['mahika'] ?? ''));
  $pass = (string)($c['tkbyrgv7jseBh03v0QjMepiGR'] ?? '');
  return $name === ''
    || $user === ''
    || $name === ''
    || $user === ''
    || in_array($pass, ['', ''], true);
}

$isPlaceholder = is_placeholder_cfg($cfg);
$dbConnected = false;
$tablesReady = false;
$dbCheckError = '';

if (!$isPlaceholder) {
  try {
    $pdo = cbt_pdo($cfg);
    $dbConnected = true;
    $stmt = $pdo->query("SHOW TABLES LIKE 'config'");
    $tablesReady = (bool)($stmt && $stmt->fetch());
  } catch (Throwable $e) {
    $dbCheckError = $e->getMessage();
  }
}

$locked = !$isPlaceholder && $dbConnected && $tablesReady;
$errorMsg = '';
$successMsg = '';

// Aksi hapus setup.php sendiri setelah selesai
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'self_delete' && $locked) {
  @unlink(__FILE__);
  header('Location: ./');
  exit;
}

// Proses simpan & buat tabel jika belum locked
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'install' && !$locked) {
  $dbHost = trim((string)($_POST['db_host'] ?? 'localhost'));
  $dbPort = trim((string)($_POST['db_port'] ?? '3306'));
  $dbName = trim((string)($_POST['db_name'] ?? ''));
  $dbUser = trim((string)($_POST['db_user'] ?? ''));
  $dbPass = (string)($_POST['db_pass'] ?? '');

  $adminUser = trim((string)($_POST['admin_username'] ?? 'admin'));
  $adminPass = trim((string)($_POST['admin_password'] ?? 'admin123'));
  $guruUser = trim((string)($_POST['guru_username'] ?? 'guru'));
  $guruPass = trim((string)($_POST['guru_password'] ?? 'guru123'));
  $devPin = trim((string)($_POST['developer_pin'] ?? '123456'));
  $geminiKey = trim((string)($_POST['gemini_api_key'] ?? ''));
  $hostingQuotaGb = max(1, min(500, (int)($_POST['hosting_quota_gb'] ?? 5)));

  if ($dbHost === '' || $dbName === '' || $dbUser === '') {
    $errorMsg = 'Host Database, Nama Database, dan Username Database wajib diisi.';
  } elseif ($adminUser === '' || strlen($adminPass) < 4) {
    $errorMsg = 'Username admin wajib diisi dan password minimal 4 karakter.';
  } else {
    try {
      $dsn = "mysql:host={$dbHost};port={$dbPort};dbname={$dbName};charset=utf8mb4";
      $testPdo = new PDO($dsn, $dbUser, $dbPass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false
      ]);
      $testPdo->exec("SET time_zone = '+07:00'");
      cbt_ensure_schema($testPdo);

      $existingSecret = (string)($cfg['app_secret'] ?? '');
      $isPlaceholderSecret = $existingSecret === '' || strpos($existingSecret, 'GANTI_DENGAN_TEKS_ACAK') !== false;
      $appSecret = $isPlaceholderSecret ? bin2hex(random_bytes(24)) : $existingSecret;

      $newConfig = [
        'db_host' => $dbHost,
        'db_port' => $dbPort !== '' ? $dbPort : '3306',
        'db_name' => $dbName,
        'db_user' => $dbUser,
        'db_pass' => $dbPass,
        'app_secret' => $appSecret,
        'admin_username' => $adminUser,
        'admin_password' => $adminPass,
        'guru_username' => $guruUser !== '' ? $guruUser : 'guru',
        'guru_password' => $guruPass !== '' ? $guruPass : 'guru123',
        'developer_pin' => $devPin !== '' ? $devPin : '123456',
        'gemini_api_key' => $geminiKey,
        'hosting_quota_gb' => $hostingQuotaGb,
        'hosting_label' => 'MySQL Hosting',
        'owner_email' => ''
      ];

      $phpContent = "<?php\n/**\n * Konfigurasi Koneksi MySQL & Pengaturan Server PHP\n * Dibuat otomatis oleh Setup Wizard CBT Pro 2026\n */\n\nreturn " . var_export($newConfig, true) . ";\n";

      if (!is_writable($configPath) && !is_writable(dirname($configPath))) {
        throw new RuntimeException('File api/config.php tidak memiliki izin tulis (chmod). Ubah izin file api/config.php ke 644/664 di File Manager atau isi manual.');
      }

      if (@file_put_contents($configPath, $phpContent, LOCK_EX) === false) {
        throw new RuntimeException('Gagal menulis file api/config.php. Periksa permission folder api/.');
      }

      if (!is_dir($essayDir)) {
        @mkdir($essayDir, 0755, true);
      }

      $locked = true;
      $dbConnected = true;
      $tablesReady = true;
      $successMsg = 'Koneksi database berhasil, 6 tabel otomatis dibuat, dan api/config.php tersimpan!';
    } catch (Throwable $e) {
      $errorMsg = 'Gagal menghubungkan ke MySQL: ' . $e->getMessage();
    }
  }
}

$phpOk = version_compare(PHP_VERSION, '8.0.0', '>=');
$pdoOk = extension_loaded('pdo_mysql');
$mbOk = extension_loaded('mbstring');
$curlOk = extension_loaded('curl');
$configWritable = is_writable($configPath);
if (!is_dir($essayDir)) {
  @mkdir($essayDir, 0755, true);
}
$uploadWritable = is_dir($essayDir) && is_writable($essayDir);
$memLimit = ini_get('memory_limit') ?: '-';
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Setup Hosting — Aplikasi Ujian CBT</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f1f5f9;
      color: #0f172a;
      line-height: 1.5;
      padding: 24px 16px;
    }
    .wrap { max-width: 720px; margin: 0 auto; }
    .card {
      background: #fff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 24px;
      box-shadow: 0 4px 20px rgba(15, 23, 42, .05);
      margin-bottom: 16px;
    }
    h1 { margin: 0 0 6px; font-size: 20px; font-weight: 800; }
    p.sub { margin: 0; font-size: 13px; color: #64748b; }
    .checks { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-top: 16px; }
    .chk {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      font-size: 12px;
    }
    .ok { color: #15803d; font-weight: 700; }
    .warn { color: #b45309; font-weight: 700; }
    .bad { color: #dc2626; font-weight: 700; }
    .alert {
      padding: 12px 14px;
      border-radius: 10px;
      font-size: 13px;
      margin-bottom: 16px;
    }
    .alert-err { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
    .alert-ok { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; }
    .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    label { display: block; font-size: 12px; font-weight: 700; color: #334155; margin-bottom: 4px; }
    input {
      width: 100%;
      padding: 9px 11px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 13px;
      background: #fff;
    }
    input:focus { outline: none; border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, .12); }
    .sec-title {
      font-size: 13px;
      font-weight: 800;
      color: #1e293b;
      margin: 18px 0 10px;
      padding-bottom: 6px;
      border-bottom: 1px solid #e2e8f0;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 11px 18px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 700;
      border: 0;
      cursor: pointer;
      text-decoration: none;
    }
    .btn-primary { background: #2563eb; color: #fff; width: 100%; margin-top: 16px; }
    .btn-primary:hover { background: #1d4ed8; }
    .btn-danger { background: #dc2626; color: #fff; }
    .btn-outline { background: #fff; color: #0f172a; border: 1px solid #cbd5e1; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
    code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-size: 12px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>Setup Hosting CBT Pro 2026 (PHP + MySQL)</h1>
      <p class="sub">Siapkan database dari menu <strong>Edit Databases</strong> di Virtualmin, lalu isi form di bawah ini sekali saja.</p>

      <div class="checks">
        <div class="chk">PHP <?= h(PHP_VERSION) ?>: <span class="<?= $phpOk ? 'ok' : 'bad' ?>"><?= $phpOk ? 'OK' : 'Minimal PHP 8.0' ?></span></div>
        <div class="chk">Ekstensi PDO MySQL: <span class="<?= $pdoOk ? 'ok' : 'bad' ?>"><?= $pdoOk ? 'Aktif' : 'Tidak Aktif' ?></span></div>
        <div class="chk">Izin <code>api/config.php</code>: <span class="<?= $configWritable ? 'ok' : 'warn' ?>"><?= $configWritable ? 'Siap Tulis' : 'Read-only' ?></span></div>
        <div class="chk">Folder <code>uploads/essay</code>: <span class="<?= $uploadWritable ? 'ok' : 'warn' ?>"><?= $uploadWritable ? 'Siap Tulis' : 'Periksa Izin' ?></span></div>
        <div class="chk">PHP <code>memory_limit</code>: <span class="ok"><?= h($memLimit) ?></span></div>
        <div class="chk">Ekstensi cURL / mbstring: <span class="<?= ($curlOk && $mbOk) ? 'ok' : 'warn' ?>"><?= ($curlOk && $mbOk) ? 'Aktif' : 'Sebagian' ?></span></div>
      </div>
    </div>

    <?php if ($errorMsg !== ''): ?>
      <div class="alert alert-err"><strong>Error:</strong> <?= h($errorMsg) ?></div>
    <?php endif; ?>

    <?php if ($dbCheckError !== '' && !$isPlaceholder): ?>
      <div class="alert alert-err">
        <strong>Koneksi di <code>api/config.php</code> belum terhubung:</strong> <?= h($dbCheckError) ?><br />
        Periksa kembali detail database di bawah atau perbaiki file <code>api/config.php</code>.
      </div>
    <?php endif; ?>

    <?php if ($locked): ?>
      <div class="card">
        <div class="alert alert-ok" style="margin-bottom:0">
          <strong><?= h($successMsg !== '' ? $successMsg : 'Aplikasi CBT sudah terhubung ke MySQL dan semua tabel siap digunakan!') ?></strong><br />
          Demi keamanan, hapus file <code>setup.php</code> agar tidak bisa diakses pihak lain.
        </div>
        <div class="actions">
          <form method="post" style="margin:0">
            <input type="hidden" name="action" value="self_delete" />
            <button type="submit" class="btn btn-danger">Hapus setup.php &amp; Buka Aplikasi CBT</button>
          </form>
          <a href="./" class="btn btn-outline">Buka Aplikasi Sekarang</a>
        </div>
      </div>
    <?php else: ?>
      <form method="post" class="card">
        <input type="hidden" name="action" value="install" />

        <div class="sec-title" style="margin-top:0">1. Koneksi Database MySQL (dari Virtualmin &rarr; Edit Databases)</div>
        <div class="grid2">
          <div>
            <label for="db_host">Host Database</label>
            <input id="db_host" name="db_host" type="text" value="<?= h((string)($_POST['db_host'] ?? $cfg['db_host'] ?? 'localhost')) ?>" required />
          </div>
          <div>
            <label for="db_port">Port MySQL</label>
            <input id="db_port" name="db_port" type="text" value="<?= h((string)($_POST['db_port'] ?? $cfg['db_port'] ?? '3306')) ?>" required />
          </div>
          <div>
            <label for="db_name">Nama Database *</label>
            <input id="db_name" name="db_name" type="text" placeholder="Contoh: cbt_sekolah" value="<?= h((string)($_POST['db_name'] ?? ($isPlaceholder ? '' : ($cfg['db_name'] ?? '')))) ?>" required />
          </div>
          <div>
            <label for="db_user">Username Database *</label>
            <input id="db_user" name="db_user" type="text" placeholder="Contoh: user_cbt" value="<?= h((string)($_POST['db_user'] ?? ($isPlaceholder ? '' : ($cfg['db_user'] ?? '')))) ?>" required />
          </div>
        </div>
        <div style="margin-top:12px">
          <label for="db_pass">Password Database</label>
          <input id="db_pass" name="db_pass" type="password" placeholder="Masukkan password database MySQL" value="<?= h((string)($_POST['db_pass'] ?? '')) ?>" />
        </div>

        <div class="sec-title">2. Akun Admin &amp; Guru Awal</div>
        <div class="grid2">
          <div>
            <label for="admin_username">Username Admin</label>
            <input id="admin_username" name="admin_username" type="text" value="<?= h((string)($_POST['admin_username'] ?? $cfg['admin_username'] ?? 'admin')) ?>" required />
          </div>
          <div>
            <label for="admin_password">Password Admin</label>
            <input id="admin_password" name="admin_password" type="text" value="<?= h((string)($_POST['admin_password'] ?? $cfg['admin_password'] ?? 'admin123')) ?>" required />
          </div>
          <div>
            <label for="guru_username">Username Guru / Pengawas</label>
            <input id="guru_username" name="guru_username" type="text" value="<?= h((string)($_POST['guru_username'] ?? $cfg['guru_username'] ?? 'guru')) ?>" />
          </div>
          <div>
            <label for="guru_password">Password Guru / Pengawas</label>
            <input id="guru_password" name="guru_password" type="text" value="<?= h((string)($_POST['guru_password'] ?? $cfg['guru_password'] ?? 'guru123')) ?>" />
          </div>
        </div>

        <div class="sec-title">3. Kuota Hosting &amp; Opsional</div>
        <div class="grid2">
          <div>
            <label for="hosting_quota_gb">Kuota Disk Hosting (GB)</label>
            <input id="hosting_quota_gb" name="hosting_quota_gb" type="number" min="1" max="500" value="<?= h((string)($_POST['hosting_quota_gb'] ?? $cfg['hosting_quota_gb'] ?? 5)) ?>" required />
          </div>
          <div>
            <label for="developer_pin">PIN Developer (klik "dev." 7x di login)</label>
            <input id="developer_pin" name="developer_pin" type="text" value="<?= h((string)($_POST['developer_pin'] ?? $cfg['developer_pin'] ?? '123456')) ?>" />
          </div>
        </div>
        <div style="margin-top:12px">
          <label for="gemini_api_key">Gemini API Key (Opsional — untuk AI Pembuat Soal)</label>
          <input id="gemini_api_key" name="gemini_api_key" type="text" placeholder="Kosongkan jika tidak memakai AI" value="<?= h((string)($_POST['gemini_api_key'] ?? '')) ?>" />
        </div>

        <button type="submit" class="btn btn-primary">Tes Koneksi, Simpan Konfigurasi &amp; Buat Tabel Otomatis</button>
      </form>
    <?php endif; ?>
  </div>
</body>
</html>
