import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const apiSrcDir = path.join(rootDir, 'api');
const distApiDir = path.join(distDir, 'api');

function copyRecursive(src, dest) {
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

if (!fs.existsSync(distDir)) {
  console.error('Erreur : dist/ introuvable. Lancez d’abord "vite build".');
  process.exit(1);
}

// 1. Copy production PHP files into dist/api/ (excluding local dev router.php)
fs.rmSync(distApiDir, { recursive: true, force: true });
fs.mkdirSync(distApiDir, { recursive: true });
fs.copyFileSync(path.join(apiSrcDir, 'index.php'), path.join(distApiDir, 'index.php'));
fs.copyFileSync(path.join(apiSrcDir, 'migrate.php'), path.join(distApiDir, 'migrate.php'));
copyRecursive(path.join(apiSrcDir, 'src'), path.join(distApiDir, 'src'));

// 2. Copy .env.example into dist/.env.example for easy first-time manual setup
const envExample = path.join(rootDir, '.env.example');
if (fs.existsSync(envExample)) {
  fs.copyFileSync(envExample, path.join(distDir, '.env.example'));
}

console.log('✓ Dossier prêt à déployer assemblé dans dist/ (PWA statique + API PHP + .htaccess)');

const CRC_TABLE = makeCrcTable();

// 3. Optional cross-platform pure-Node .zip creation (npm run package)
if (process.argv.includes('--zip')) {
  const zipPath = path.join(rootDir, 'nakama-php-deploy.zip');
  createZipFromDirectory(distDir, zipPath);
  const sizeKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
  console.log(`✓ Archive prête à téléverser sur Infomaniak : nakama-php-deploy.zip (${sizeKb} Ko)`);
}

function collectFiles(baseDir, relDir = '') {
  const entries = [];
  const fullDir = path.join(baseDir, relDir);
  for (const item of fs.readdirSync(fullDir)) {
    const relPath = relDir ? `${relDir}/${item}` : item;
    const fullPath = path.join(baseDir, relPath);
    const st = fs.statSync(fullPath);
    if (st.isDirectory()) {
      entries.push(...collectFiles(baseDir, relPath));
    } else {
      entries.push({ relPath, fullPath, mtime: st.mtime });
    }
  }
  return entries;
}

function makeCrcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipFromDirectory(sourceDir, outZipPath) {
  const files = collectFiles(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.relPath.replace(/\\/g, '/'), 'utf8');
    const rawData = fs.readFileSync(file.fullPath);
    const crc = crc32(rawData);
    const compressed = zlib.deflateRawSync(rawData, { level: 9 });
    const useDeflate = compressed.length < rawData.length;
    const body = useDeflate ? compressed : rawData;
    const method = useDeflate ? 8 : 0;

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x0021, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(body.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, body);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x0021, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(body.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + body.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(outZipPath, Buffer.concat([...localParts, ...centralParts, eocd]));
}
