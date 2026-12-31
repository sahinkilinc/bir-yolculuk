#!/usr/bin/env node
import { webcrypto } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const crypto = webcrypto;
const ITERATIONS = 310000;
const PASSWORD = process.env.GAME_PASS || '01012014';

const ROOT = process.cwd();
const PRIVATE = path.join(ROOT, 'private');
const OUT = path.join(ROOT, 'public', 'enc');

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
};

function toB64(buf) {
  return Buffer.from(buf).toString('base64');
}

function hashId(relPath) {
  return createHash('sha256').update(relPath).digest('hex').slice(0, 16);
}

async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
}

async function walk(dir) {
  let entries = [];
  try {
    const items = await fs.readdir(dir, { withFileTypes: true });
    for (const item of items) {
      if (item.name.startsWith('.')) continue;
      const full = path.join(dir, item.name);
      if (item.isDirectory()) entries.push(...(await walk(full)));
      else entries.push(full);
    }
  } catch {
    return [];
  }
  return entries;
}

async function main() {
  await fs.rm(OUT, { recursive: true, force: true });
  await fs.mkdir(OUT, { recursive: true });

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(PASSWORD, salt);

  const includeDirs = ['painted', 'depth', 'layers', 'clips', 'music', 'ready'];
  const files = [];
  for (const d of includeDirs) {
    files.push(...(await walk(path.join(PRIVATE, d))));
  }
  for (const single of ['content.json', 'letter.md']) {
    const p = path.join(PRIVATE, single);
    try {
      await fs.access(p);
      files.push(p);
    } catch {}
  }

  const manifest = {};
  let totalBytes = 0;

  for (const file of files) {
    const rel = path.relative(PRIVATE, file).split(path.sep).join('/');
    const ext = path.extname(file).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    const data = await fs.readFile(file);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
    const id = hashId(rel);
    await fs.writeFile(path.join(OUT, `${id}.bin`), Buffer.from(ct));
    manifest[rel] = { id, iv: toB64(iv), mime, size: data.byteLength };
    totalBytes += ct.byteLength;
  }

  // Encrypt the manifest itself so filenames/captions stay hidden
  const manifestIv = crypto.getRandomValues(new Uint8Array(12));
  const manifestCt = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: manifestIv },
    key,
    new TextEncoder().encode(JSON.stringify(manifest))
  );
  await fs.writeFile(path.join(OUT, 'index.bin'), Buffer.from(manifestCt));

  const meta = {
    v: 1,
    iterations: ITERATIONS,
    salt: toB64(salt),
    indexIv: toB64(manifestIv),
    count: files.length,
    totalMB: +(totalBytes / 1048576).toFixed(2),
  };
  await fs.writeFile(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2));
  console.log(`Encrypted ${files.length} files -> ${meta.totalMB} MB in public/enc/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
