import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOTS = ['src/assets', 'public'];
const EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function getMaxWidth(relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  if (normalized.includes('/members/')) return 512;
  if (normalized.includes('/collective/')) return 840;
  if (normalized.startsWith('public/')) return 1200;
  return 1600;
}

async function collectFiles(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(full)));
    } else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push(full);
    }
  }
  return files;
}

async function compressFile(absPath, relPath) {
  const ext = path.extname(absPath).toLowerCase();
  const orig = await fs.readFile(absPath);
  const maxWidth = getMaxWidth(relPath);

  let pipeline = sharp(orig, { failOn: 'none' }).rotate();
  const meta = await pipeline.metadata();
  if (meta.width && meta.width > maxWidth) {
    pipeline = pipeline.resize({ width: maxWidth, withoutEnlargement: true });
  }

  let out;
  if (ext === '.png') {
    out = await pipeline
      .png({ compressionLevel: 9, palette: true, quality: 82, effort: 10 })
      .toBuffer();
  } else if (ext === '.webp') {
    out = await pipeline.webp({ quality: 82, effort: 6 }).toBuffer();
  } else {
    out = await pipeline.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  }

  // Only overwrite when compressed output saves meaningfully (>= 15% and > 8 KB), making re-runs idempotent
  if (out.length < orig.length * 0.85 && orig.length - out.length > 8192) {
    await fs.writeFile(absPath, out);
    return { relPath, before: orig.length, after: out.length, changed: true };
  }
  return { relPath, before: orig.length, after: orig.length, changed: false };
}

async function main() {
  const cwd = process.cwd();
  const targets = [];
  for (const root of ROOTS) {
    const absRoot = path.join(cwd, root);
    const list = await collectFiles(absRoot);
    for (const f of list) {
      targets.push({ abs: f, rel: path.relative(cwd, f) });
    }
  }

  let totalBefore = 0;
  let totalAfter = 0;
  let compressedCount = 0;

  for (const item of targets) {
    const res = await compressFile(item.abs, item.rel);
    totalBefore += res.before;
    totalAfter += res.after;
    if (res.changed) {
      compressedCount += 1;
      const pct = Math.round(((res.before - res.after) / res.before) * 100);
      console.log(
        `Compressed ${res.relPath}: ${(res.before / 1024).toFixed(0)} KB -> ${(res.after / 1024).toFixed(0)} KB (-${pct}%)`
      );
    }
  }

  if (compressedCount === 0) {
    console.log(`All ${targets.length} image(s) already optimized.`);
  } else {
    const totalSaved = ((totalBefore - totalAfter) / 1024 / 1024).toFixed(2);
    console.log(`Compressed ${compressedCount}/${targets.length} image(s), saved ${totalSaved} MB.`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
