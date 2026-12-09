import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const phpSrcDir = path.join(rootDir, 'php-infinityfree');
const outDir = path.join(rootDir, 'dist-infinityfree-php');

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
  console.error('Folder dist-infinityfree-php belum tersedia. Jalankan vite build terlebih dahulu.');
  process.exit(1);
}

copyRecursive(path.join(phpSrcDir, '.htaccess'), path.join(outDir, '.htaccess'));
copyRecursive(path.join(phpSrcDir, 'schema.sql'), path.join(outDir, 'schema.sql'));
copyRecursive(path.join(phpSrcDir, 'api'), path.join(outDir, 'api'));
copyRecursive(path.join(phpSrcDir, 'uploads'), path.join(outDir, 'uploads'));
fs.mkdirSync(path.join(outDir, 'uploads', 'essay'), { recursive: true });

console.log('Paket siap upload InfinityFree (PHP + MySQL) selesai dibuat di: dist-infinityfree-php/');
