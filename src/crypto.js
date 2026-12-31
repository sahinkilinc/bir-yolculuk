// PBKDF2-SHA256 + AES-GCM-256 client-side decryption
const STORE_KEY = 'bv_pass_ok_v1';

function fromB64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export class Vault {
  constructor() {
    this.meta = null;
    this.key = null;
    this.manifest = null;
    this.blobCache = new Map();
  }

  async loadMeta() {
    if (this.meta) return this.meta;
    const res = await fetch('./enc/meta.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('Arşiv bulunamadı.');
    this.meta = await res.json();
    return this.meta;
  }

  async deriveKey(password) {
    const meta = await this.loadMeta();
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(password.trim()), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: fromB64(meta.salt),
        iterations: meta.iterations,
        hash: 'SHA-256',
      },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
  }

  async unlock(password) {
    const meta = await this.loadMeta();
    const key = await this.deriveKey(password);
    const res = await fetch('./enc/index.bin', { cache: 'no-store' });
    if (!res.ok) throw new Error('Arşiv dizini yüklenemedi.');
    const buf = await res.arrayBuffer();
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64(meta.indexIv) },
      key,
      buf
    );
    this.key = key;
    this.manifest = JSON.parse(new TextDecoder().decode(plain));
    try {
      localStorage.setItem(STORE_KEY, password.trim());
    } catch {}
    return this.manifest;
  }

  getSavedPassword() {
    try {
      return localStorage.getItem(STORE_KEY) || '';
    } catch {
      return '';
    }
  }

  clearSaved() {
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {}
  }

  has(relPath) {
    return Boolean(this.manifest && this.manifest[relPath]);
  }

  async getBuffer(relPath) {
    const entry = this.manifest?.[relPath];
    if (!entry) throw new Error(`Eksik öğe: ${relPath}`);
    const res = await fetch(`./enc/${entry.id}.bin`);
    if (!res.ok) throw new Error(`Yüklenemedi: ${relPath}`);
    const ct = await res.arrayBuffer();
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64(entry.iv) },
      this.key,
      ct
    );
    return { buffer: plain, mime: entry.mime };
  }

  async getJSON(relPath) {
    const { buffer } = await this.getBuffer(relPath);
    return JSON.parse(new TextDecoder().decode(buffer));
  }

  async getText(relPath) {
    const { buffer } = await this.getBuffer(relPath);
    return new TextDecoder().decode(buffer);
  }

  async getBlobURL(relPath, group = 'global') {
    if (this.blobCache.has(relPath)) return this.blobCache.get(relPath).url;
    const { buffer, mime } = await this.getBuffer(relPath);
    const url = URL.createObjectURL(new Blob([buffer], { type: mime }));
    this.blobCache.set(relPath, { url, group });
    return url;
  }

  releaseGroup(group) {
    for (const [k, v] of this.blobCache.entries()) {
      if (v.group === group) {
        URL.revokeObjectURL(v.url);
        this.blobCache.delete(k);
      }
    }
  }
}
