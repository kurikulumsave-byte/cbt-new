import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const phpSrcDir = path.join(rootDir, 'php-hosting');
const outDir = path.join(rootDir, 'dist-hosting');
const fullZipPath = path.join(rootDir, 'cbt-public_html.zip');
const updateZipPath = path.join(rootDir, 'cbt-update-hosting.zip');

if (process.argv.includes('--with-build')) {
  const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(viteBin)) {
    console.log('Folder node_modules belum tersedia. Menjalankan "npm install" otomatis...');
    const installResult = spawnSync('npm install', {
      cwd: rootDir,
      stdio: 'inherit',
      shell: true
    });
    if (installResult.status !== 0 || !fs.existsSync(viteBin)) {
      console.error('Gagal menginstall dependensi. Pastikan koneksi internet aktif lalu jalankan "npm install" secara manual.');
      process.exit(installResult.status ?? 1);
    }
  }

  // Bersihkan dist-hosting agar tidak ada file assets lama atau dev chunk yang tertinggal
  fs.rmSync(outDir, { recursive: true, force: true });

  const buildResult = spawnSync(
    process.execPath,
    [viteBin, 'build', '--mode', 'production', '--outDir', 'dist-hosting', '--emptyOutDir'],
    {
      cwd: rootDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        VITE_DISABLE_WS: 'true',
        VITE_BASE_PATH: './'
      }
    }
  );
  if (buildResult.status !== 0) {
    process.exit(buildResult.status ?? 1);
  }
}

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

if (!fs.existsSync(outDir)) {
  console.error('Folder dist-hosting belum tersedia. Jalankan build terlebih dahulu.');
  process.exit(1);
}

copyRecursive(path.join(phpSrcDir, '.htaccess'), path.join(outDir, '.htaccess'));
copyRecursive(path.join(phpSrcDir, 'setup.php'), path.join(outDir, 'setup.php'));
copyRecursive(path.join(phpSrcDir, 'schema.sql'), path.join(outDir, 'schema.sql'));
copyRecursive(path.join(phpSrcDir, 'api'), path.join(outDir, 'api'));
copyRecursive(path.join(phpSrcDir, 'uploads'), path.join(outDir, 'uploads'));
fs.mkdirSync(path.join(outDir, 'uploads', 'essay'), { recursive: true });

// Buat file ZIP siap upload ke public_html (paket lengkap & paket update aman tanpa menimpa api/config.php)
const pyScript = `
import os, zipfile

out_dir = r'''${outDir}'''
full_zip = r'''${fullZipPath}'''
update_zip = r'''${updateZipPath}'''

def build_zip(dest_path, skip_rel_paths):
    with zipfile.ZipFile(dest_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for root, dirs, files in os.walk(out_dir):
            dirs.sort()
            files.sort()
            rel_root = os.path.relpath(root, out_dir)
            if rel_root != '.':
                norm_dir = rel_root.replace(os.sep, '/')
                if norm_dir in skip_rel_paths:
                    continue
            for fname in files:
                abs_file = os.path.join(root, fname)
                rel_file = os.path.relpath(abs_file, out_dir).replace(os.sep, '/')
                if rel_file in skip_rel_paths:
                    continue
                zf.write(abs_file, rel_file)

build_zip(full_zip, set())
build_zip(update_zip, {'api/config.php', 'setup.php'})
`;

const pyRes = spawnSync('python3', ['-c', pyScript], { cwd: rootDir, stdio: 'inherit' });
if (pyRes.status !== 0) {
  console.warn('Peringatan: python3 tidak tersedia untuk membuat arsip .zip otomatis.');
} else {
  const fullMb = (fs.statSync(fullZipPath).size / (1024 * 1024)).toFixed(2);
  const updateMb = (fs.statSync(updateZipPath).size / (1024 * 1024)).toFixed(2);
  console.log(`Arsip upload dibuat: cbt-public_html.zip (${fullMb} MB) & cbt-update-hosting.zip (${updateMb} MB)`);
}

console.log('Paket siap upload hosting (PHP + MySQL) selesai dibuat di: dist-hosting/');
