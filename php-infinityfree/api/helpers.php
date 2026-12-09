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

function cbt_map_config(array $row): array {
  return [
    'namaSekolah' => $row['nama_sekolah'] ?: 'SMK NEGERI INDONESIA',
    'judulKegiatan' => $row['judul_kegiatan'] ?: 'ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT',
    'logoSekolah' => $row['logo_id'] ?: '',
    'antiKecuranganAktif' => strtolower((string)($row['anti_cheat'] ?? 'On')) === 'on',
    'layarPenuhAktif' => strtolower((string)($row['fullscreen'] ?? 'On')) === 'on',
    'tampilNilai' => strtolower((string)($row['tampil_nilai'] ?? 'Off')) === 'on',
    'autoSubmitExit' => strtolower((string)($row['auto_submit_exit'] ?? 'Off')) === 'on'
  ];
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
  $safe = fn($s) => substr(preg_replace('/[^A-Za-z0-9_-]/', '_', $s), 0, 48) ?: 'item';
  $pMapel = $safe($mapelId);
  $pNis = $safe($nis);
  $pSoal = $safe($soalId);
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
