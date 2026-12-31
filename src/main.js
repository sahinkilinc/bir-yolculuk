import './ui/styles.css';
import gsap from 'gsap';
import { Vault } from './crypto.js';
import { SceneEngine } from './scenes/engine.js';
import { AudioManager } from './audio.js';
import { loadState, saveState, markCompleted, resetState } from './state.js';
import { mountClockIntro, renderWatchSVG } from './ui/watch.js';
import {
  mountRubReveal,
  mountJigsaw,
  mountQuoteFill,
  mountOrderGame,
  mountMemoryMatch,
  mountFindHidden,
  mountThenNow,
  mountLanterns,
} from './games/index.js';
import { mountLetterStage } from './scenes/letterStage.js';

// Register relative-safe URL for the gilded frame asset (works with Vite base: './')
document.documentElement.style.setProperty(
  '--frame-img',
  `url("${new URL('frames/frame_gilt.png', document.baseURI).href}")`
);

const canvas = document.getElementById('stage');
const ui = document.getElementById('ui-root');

const vault = new Vault();
const engine = new SceneEngine(canvas);
const audio = new AudioManager(vault);
let state = loadState();
let content = null;
let letterText = '';
let currentStation = null;
let stationIdx = 0;

const PLAY_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><polygon points="6,4 20,12 6,20" fill="#f5ebd1"/></svg>`;

function isReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

// Optional FPS overlay for QA (?debug=1)
if (new URLSearchParams(location.search).get('debug') === '1') {
  const badge = document.createElement('div');
  badge.className = 'fps-badge';
  document.body.appendChild(badge);
  let frames = 0;
  let last = performance.now();
  const tick = (now) => {
    frames++;
    if (now - last >= 500) {
      const fps = Math.round((frames * 1000) / (now - last));
      const panel = ui.querySelector('.station-panel');
      const scrollTxt = panel
        ? `${panel.scrollHeight}/${panel.clientHeight}${panel.scrollHeight <= panel.clientHeight + 1 ? 'OK' : 'OVER'}`
        : '-';
      let maxDist = 0;
      ui.querySelectorAll('.memory-tile img, .viewer-frame img, .letter-cue-frame img').forEach((im) => {
        if (im.naturalWidth && im.naturalHeight && im.clientWidth && im.clientHeight) {
          const nat = im.naturalWidth / im.naturalHeight;
          const ren = im.clientWidth / im.clientHeight;
          maxDist = Math.max(maxDist, Math.abs(ren / nat - 1) * 100);
        }
      });
      const aud = `${audio.ctx?.state || 'none'}:${audio.waltzActive ? 'waltz' : audio.currentName || 'idle'}:${audio.moodName}:${audio.waltzTempo}:${audio.waltzTranspose}`;
      badge.textContent = `${fps}fps ${engine.quality} | sh/ch:${scrollTxt} | dist:${maxDist.toFixed(1)}% | ${aud}`;
      frames = 0;
      last = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Expose read-only audio status for QA
window.__audioDebug = () => ({
  state: audio.ctx?.state || 'none',
  waltzActive: audio.waltzActive,
  waltzTempo: audio.waltzTempo,
  waltzTranspose: audio.waltzTranspose,
  mood: audio.moodName,
  track: audio.currentName,
});

function showPasscode() {
  engine.setMode('intro');
  engine.setPalette('night');
  ui.innerHTML = `
    <div class="passcode-wrap">
      <div class="card-painted passcode-card">
        <h1>Bir Yolculuk</h1>
        <p class="subtitle">Zamanın başlangıcını gir</p>
        <form id="pw-form" autocomplete="off">
          <input
            id="pw-input"
            class="passcode-input"
            type="text"
            inputmode="numeric"
            placeholder="GGAAYYYY"
            maxlength="12"
            aria-label="Şifre"
          />
          <div style="margin-top:16px;">
            <button type="submit" class="btn-primary btn-gold" style="width:100%;">Aç</button>
          </div>
          <div class="error-msg" id="pw-err"></div>
        </form>
      </div>
    </div>
  `;

  const form = ui.querySelector('#pw-form');
  const input = ui.querySelector('#pw-input');
  const err = ui.querySelector('#pw-err');
  const card = ui.querySelector('.passcode-card');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    audio.unlock();
    const val = input.value.trim();
    if (!val) return;
    err.textContent = 'Anılar çözülüyor…';
    try {
      await vault.unlock(val);
      await bootAfterUnlock();
    } catch {
      err.textContent = 'Başlangıç tarihini hatırlamıyor musun?';
      card.classList.remove('shake');
      void card.offsetWidth;
      card.classList.add('shake');
      input.select();
    }
  });
}

async function bootAfterUnlock() {
  ui.innerHTML = `<div class="passcode-wrap"><p class="loader-msg">Anılar hazırlanıyor…</p></div>`;
  try {
    content = await vault.getJSON('content.json');
    if (vault.has('letter.md')) letterText = await vault.getText('letter.md');
  } catch (e) {
    console.error(e);
    ui.innerHTML = `<div class="passcode-wrap"><div class="card-painted passcode-card"><p>İçerik yüklenemedi.</p></div></div>`;
    return;
  }

  const fg = {};
  if (content.foreground?.cypress && vault.has(content.foreground.cypress)) {
    fg.cypressUrl = await vault.getBlobURL(content.foreground.cypress, 'fg');
  }
  if (content.foreground?.lamp && vault.has(content.foreground.lamp)) {
    fg.lampUrl = await vault.getBlobURL(content.foreground.lamp, 'fg');
  }
  engine.setForeground(fg);

  audio.setMuted(state.muted);
  audio.setFallbackMood('night', { seedKey: 'intro' });
  audio.play(content.introMusic || content.music?.piano);

  const params = new URLSearchParams(location.search);
  if (params.get('debug') === '1' && params.get('jump') === 'letter') {
    showFinal();
    return;
  }

  if (state.finalUnlocked) {
    showStation(Math.min(state.currentIndex || 0, content.stations.length - 1));
  } else {
    showClockIntro();
  }
}

function showClockIntro() {
  engine.setMode('intro');
  engine.setPalette('night');
  audio.setFallbackMood('night', { seedKey: 'intro' });
  mountClockIntro(ui, {
    audio,
    title: content?.title || '',
    subtitle: content?.subtitle || '',
    onDepart: () => runTransit(0),
  });
}

function renderHUD() {
  const hud = document.createElement('div');
  hud.className = 'hud-bar';
  hud.innerHTML = `
    <div class="watch-hud" id="watchBtn" title="İstasyonları gör">
      ${renderWatchSVG(state.completed.length)}
      <div class="watch-label">
        <span>${state.completed.length} / 13</span>
        <small>${currentStation ? currentStation.year : '09:23'}</small>
      </div>
    </div>
    <div class="hud-actions">
      <button type="button" class="btn-ghost" id="galleryBtn" aria-label="Anı Defteri">Anı Defteri</button>
      <button type="button" class="btn-ghost" id="muteBtn" aria-label="Sesi aç/kapat">${state.muted ? 'Sessiz' : '♪'}</button>
    </div>
  `;
  hud.querySelector('#muteBtn').addEventListener('click', (e) => {
    state.muted = !state.muted;
    saveState(state);
    audio.setMuted(state.muted);
    e.currentTarget.textContent = state.muted ? 'Sessiz' : '♪';
  });
  hud.querySelector('#galleryBtn').addEventListener('click', () => openAlbumModal());
  hud.querySelector('#watchBtn').addEventListener('click', () => openStationMap());
  return hud;
}

async function runTransit(targetIdx) {
  const target = content.stations[targetIdx];
  if (!target) return showFinal();
  vault.releaseGroup('station');
  engine.setMode('transit');
  engine.setPalette(target.palette || 'night');
  audio.setFallbackMood(target.palette || 'night', { seedKey: target.id });
  if (target.music) audio.play(target.music);

  ui.innerHTML = `
    <div class="transit-caption">
      <div class="transit-year">${target.year}</div>
      <div class="transit-line">← ${target.transitLine || target.title}</div>
    </div>
  `;
  ui.appendChild(renderHUD());
  await new Promise((r) => setTimeout(r, isReducedMotion() ? 600 : 2200));
  showStation(targetIdx);
}

async function showStation(idx) {
  stationIdx = idx;
  state.currentIndex = idx;
  saveState(state);
  const st = content.stations[idx];
  if (!st) return showFinal();
  currentStation = st;
  engine.setMode('station');
  engine.setPalette(st.palette || 'night');
  audio.setFallbackMood(st.palette || 'night', { seedKey: st.id });
  if (st.music) audio.play(st.music);

  if (st.plate && vault.has(st.plate)) {
    const plateUrl = await vault.getBlobURL(st.plate, 'station');
    const depthUrl = st.depth && vault.has(st.depth) ? await vault.getBlobURL(st.depth, 'station') : null;
    engine.setPlate(plateUrl, depthUrl);
  } else {
    engine.setPlate(null);
  }

  const photos = [];
  for (const p of st.photos || []) {
    if (vault.has(p.file)) {
      photos.push({ ...p, kind: 'photo', url: await vault.getBlobURL(p.file, 'station') });
    }
  }
  const videos = [];
  for (const v of st.videos || []) {
    if (vault.has(v.file)) {
      videos.push({ ...v, kind: 'video', url: await vault.getBlobURL(v.file, 'station') });
    }
  }

  if (photos[0]) {
    engine.setHeroImage(photos[0].url, photos[0].painted ? 0.0 : 0.45);
  } else {
    engine.setHeroImage(null);
  }

  ui.innerHTML = '';
  ui.appendChild(renderHUD());

  const banner = document.createElement('div');
  banner.className = 'station-banner';
  banner.innerHTML = `
    <div class="station-year">${st.year}</div>
    <div class="station-title">${st.title}</div>
    <div class="station-place">${st.place || ''}</div>
  `;
  ui.appendChild(banner);

  const panel = document.createElement('div');
  panel.className = 'card-painted station-panel';
  ui.appendChild(panel);

  const orderItems = [];
  if (st.game?.type === 'orderGame' && Array.isArray(st.game.items)) {
    for (const it of st.game.items) {
      if (vault.has(it.file)) {
        orderItems.push({ ...it, url: await vault.getBlobURL(it.file, 'station') });
      }
    }
  }

  const alreadyDone = state.completed.includes(st.id);
  if (alreadyDone) {
    renderStationComplete(panel, st, photos, videos, idx);
  } else {
    renderStationGame(panel, st, photos, videos, idx, orderItems);
  }
}

function renderStationGame(panel, st, photos, videos, idx, orderItems = []) {
  const onComplete = () => {
    audio.playChime(783.99);
    markCompleted(state, st.id);
    const oldHud = ui.querySelector('.hud-bar');
    if (oldHud) oldHud.replaceWith(renderHUD());
    renderStationComplete(panel, st, photos, videos, idx);
  };

  panel.classList.remove('panel-complete');
  panel.innerHTML = `<h2>${st.title}</h2><div class="game-mount"></div>`;
  const mount = panel.querySelector('.game-mount');
  const g = st.game || { type: 'rubReveal' };
  const heroUrl = photos[0]?.url || '';

  if (g.type === 'rubReveal' && heroUrl) {
    mountRubReveal(mount, { imageUrl: heroUrl, label: g.label, onComplete });
  } else if (g.type === 'jigsaw' && heroUrl) {
    mountJigsaw(mount, { imageUrl: heroUrl, label: g.label, onComplete });
  } else if (g.type === 'quoteFill') {
    mountQuoteFill(mount, { ...g, onComplete });
  } else if (g.type === 'orderGame' && (orderItems.length >= 2 || photos.length >= 2)) {
    mountOrderGame(mount, { items: orderItems.length >= 2 ? orderItems : photos.slice(0, 3), label: g.label, onComplete });
  } else if (g.type === 'memoryMatch' && photos.length >= 2) {
    mountMemoryMatch(mount, { urls: photos.map((p) => p.url), label: g.label, onComplete });
  } else if (g.type === 'findHidden' && heroUrl) {
    mountFindHidden(mount, { imageUrl: heroUrl, targets: g.targets || [{ x: 0.5, y: 0.5, r: 0.25, name: 'Anı' }], label: g.label, onComplete });
  } else if (g.type === 'thenNow' && photos.length >= 2) {
    mountThenNow(mount, { beforeUrl: photos[0].url, afterUrl: photos[1].url, label: g.label, onComplete });
  } else if (g.type === 'lanterns') {
    mountLanterns(mount, { moments: g.moments || [], label: g.label, onComplete });
  } else {
    mount.innerHTML = `<p class="hint">Bu durağın anılarını açmaya hazır mısın?</p>
      <button type="button" class="btn-primary btn-gold">Tabloyu Aç</button>`;
    mount.querySelector('button').addEventListener('click', onComplete);
  }
}

function renderStationComplete(panel, st, photos, videos, idx) {
  const isLast = idx === content.stations.length - 1;
  const mediaItems = [...photos, ...videos];
  const maxVisible = 5;
  const hasOverflow = mediaItems.length > maxVisible;
  const visibleItems = hasOverflow ? mediaItems.slice(0, maxVisible - 1) : mediaItems.slice(0, maxVisible);
  const remainingCount = hasOverflow ? mediaItems.length - (maxVisible - 1) : 0;

  panel.classList.add('panel-complete');
  panel.innerHTML = `
    <div class="row-between station-head">
      <h2>${st.year} · ${st.title}</h2>
      <span class="sealed-badge">Mühürlendi</span>
    </div>
    ${st.story ? `<p class="station-story">${st.story}</p>` : ''}
    ${mediaItems.length ? `
      <div class="memory-tiles">
        ${visibleItems.map((m, i) => m.kind === 'video' ? `
          <button class="memory-tile memory-tile-video frame" data-i="${i}" type="button" aria-label="${m.caption || 'Video'}">
            <video preload="metadata" muted playsinline src="${m.url}#t=0.1"></video>
            <span class="tile-play-badge">${PLAY_SVG}</span>
          </button>
        ` : `
          <button class="memory-tile frame" data-i="${i}" type="button" aria-label="${m.caption || 'Fotoğraf'}">
            <img src="${m.url}" alt="${m.caption || ''}" />
          </button>
        `).join('')}
        ${hasOverflow ? `
          <button class="memory-tile memory-tile-more frame" data-i="${maxVisible - 1}" type="button" aria-label="${remainingCount} anı daha">
            <span>+${remainingCount}</span>
          </button>
        ` : ''}
      </div>
    ` : ''}
    ${st.quote ? `<blockquote class="quote-box station-quote">“${st.quote.text}”<cite>— ${st.quote.by || ''}${st.quote.date ? ', ' + st.quote.date : ''}</cite></blockquote>` : ''}
    <div class="row-between station-nav">
      <button type="button" class="btn-ghost btn-ghost-dark" id="prevBtn" ${idx === 0 ? 'disabled' : ''}>← Daha yakın</button>
      <button type="button" class="btn-primary btn-gold" id="nextBtn">${isLast ? 'Mektubu Aç' : 'Bir yıl geriye →'}</button>
    </div>
  `;

  // Subtle staggered tile entrance respecting reduced motion
  const tiles = panel.querySelectorAll('.memory-tile');
  if (tiles.length && !isReducedMotion()) {
    gsap.fromTo(
      tiles,
      { autoAlpha: 0, y: 10 },
      { autoAlpha: 1, y: 0, duration: 0.28, stagger: { amount: 0.16 }, ease: 'power2.out', clearProps: 'transform' }
    );
  }

  tiles.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mi = Number(btn.dataset.i);
      const item = mediaItems[mi];
      if (item && item.kind === 'photo') {
        engine.setHeroImage(item.url, item.painted ? 0.0 : 0.45);
      }
      openMediaViewer(mediaItems, mi, (cur) => {
        if (cur && cur.kind === 'photo') {
          engine.setHeroImage(cur.url, cur.painted ? 0.0 : 0.45);
        }
      });
    });
  });

  panel.querySelector('#prevBtn')?.addEventListener('click', () => {
    if (idx > 0) runTransit(idx - 1);
  });
  panel.querySelector('#nextBtn').addEventListener('click', () => {
    audio.setDucked(false);
    if (isLast) showFinal();
    else runTransit(idx + 1);
  });
}

function openMediaViewer(items, startIndex = 0, onNavigate = null) {
  if (!items || !items.length) return;
  let curIdx = Math.max(0, Math.min(items.length - 1, startIndex));
  const reduceMotion = isReducedMotion();

  const backdrop = document.createElement('div');
  backdrop.className = 'viewer-backdrop';
  backdrop.innerHTML = `
    <div class="viewer-shell">
      <div class="viewer-top">
        <span class="viewer-counter" id="vwCount"></span>
        <button type="button" class="btn-ghost" id="vwClose" aria-label="Kapat">Kapat ✕</button>
      </div>
      <div class="viewer-stage" id="vwStage">
        <button type="button" class="viewer-nav viewer-prev" id="vwPrev" aria-label="Önceki">‹</button>
        <div class="viewer-media-wrap" id="vwMediaWrap"></div>
        <button type="button" class="viewer-nav viewer-next" id="vwNext" aria-label="Sonraki">›</button>
      </div>
      <div class="viewer-caption" id="vwCaption"></div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const countEl = backdrop.querySelector('#vwCount');
  const capEl = backdrop.querySelector('#vwCaption');
  const mediaWrap = backdrop.querySelector('#vwMediaWrap');
  const prevBtn = backdrop.querySelector('#vwPrev');
  const nextBtn = backdrop.querySelector('#vwNext');
  const stageEl = backdrop.querySelector('#vwStage');

  const showNav = items.length > 1;
  prevBtn.style.visibility = showNav ? 'visible' : 'hidden';
  nextBtn.style.visibility = showNav ? 'visible' : 'hidden';

  function renderSlide(animate = false) {
    const item = items[curIdx];
    audio.setDucked(item.kind === 'video');
    countEl.textContent = `${curIdx + 1} / ${items.length}`;
    capEl.textContent = item.caption || '';

    const mountContent = () => {
      if (item.kind === 'video') {
        mediaWrap.innerHTML = `<div class="viewer-frame frame"><video playsinline controls autoplay src="${item.url}"></video></div>`;
      } else {
        mediaWrap.innerHTML = `<div class="viewer-frame frame"><img src="${item.url}" alt="${item.caption || ''}" /></div>`;
      }
      if (onNavigate) onNavigate(item);
      if (animate && !reduceMotion) {
        gsap.fromTo(mediaWrap, { autoAlpha: 0, scale: 0.97 }, { autoAlpha: 1, scale: 1, duration: 0.24, ease: 'power2.out' });
      }
    };

    if (animate && !reduceMotion) {
      gsap.to(mediaWrap, { autoAlpha: 0, duration: 0.14, ease: 'power2.in', onComplete: mountContent });
    } else {
      mountContent();
    }
  }

  function step(delta) {
    if (items.length <= 1) return;
    curIdx = (curIdx + delta + items.length) % items.length;
    renderSlide(true);
  }

  function close() {
    window.removeEventListener('keydown', onKey);
    audio.setDucked(false);
    const activeVid = mediaWrap.querySelector('video');
    if (activeVid) activeVid.pause();
    if (reduceMotion) {
      backdrop.remove();
    } else {
      gsap.to(backdrop, { autoAlpha: 0, duration: 0.18, ease: 'power2.in', onComplete: () => backdrop.remove() });
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
  }

  // Horizontal swipe gesture (|dx| > 50px)
  let ptrX = null;
  stageEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, video')) return;
    ptrX = e.clientX;
  });
  stageEl.addEventListener('pointerup', (e) => {
    if (ptrX === null) return;
    const dx = e.clientX - ptrX;
    ptrX = null;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
  });

  prevBtn.addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
  nextBtn.addEventListener('click', (e) => { e.stopPropagation(); step(1); });
  backdrop.querySelector('#vwClose').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target === stageEl) close();
  });
  window.addEventListener('keydown', onKey);

  renderSlide(false);
  if (!reduceMotion) {
    gsap.fromTo(backdrop, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.24, ease: 'power2.out' });
    gsap.fromTo(mediaWrap, { scale: 0.94 }, { scale: 1, duration: 0.26, ease: 'power2.out' });
  }
}

function openStationMap() {
  const m = document.createElement('div');
  m.className = 'modal-backdrop';
  m.innerHTML = `
    <div class="card-painted modal-content">
      <div class="row-between">
        <h2 style="margin:0;color:#1d3e6e;">İstasyonlar</h2>
        <button type="button" class="btn-primary" id="closeMap">Kapat</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:14px;">
        ${content.stations.map((s, i) => `
          <button type="button" class="btn-primary ${state.completed.includes(s.id) ? 'btn-gold' : ''}" data-idx="${i}" style="font-size:0.95rem;padding:10px 12px;">
            ${s.year} · ${state.completed.includes(s.id) ? '✓' : '○'}
          </button>
        `).join('')}
      </div>
    </div>
  `;
  m.querySelector('#closeMap').addEventListener('click', () => m.remove());
  m.querySelectorAll('[data-idx]').forEach((b) => {
    b.addEventListener('click', () => {
      m.remove();
      runTransit(Number(b.dataset.idx));
    });
  });
  document.body.appendChild(m);
}

async function openAlbumModal() {
  const m = document.createElement('div');
  m.className = 'modal-backdrop';
  m.innerHTML = `<div class="card-painted modal-content"><p class="loader-msg" style="color:#1d3e6e;">Anı Defteri açılıyor…</p></div>`;
  document.body.appendChild(m);
  const mc = m.querySelector('.modal-content');
  const thumbs = [];
  for (const s of content.stations) {
    const p = s.photos?.[0];
    if (p && vault.has(p.file)) {
      const url = await vault.getBlobURL(p.file, 'album');
      thumbs.push({ year: s.year, title: s.title, url, caption: `${s.year} · ${s.title}${p.caption ? ' — ' + p.caption : ''}`, kind: 'photo' });
    }
  }
  mc.innerHTML = `
    <div class="row-between">
      <h2 style="margin:0;color:#1d3e6e;">Anı Defteri (2014–2026)</h2>
      <button type="button" class="btn-primary" id="closeAlb">Kapat</button>
    </div>
    <div class="album-grid">
      ${thumbs.map((t, i) => `
        <button type="button" class="album-item" data-i="${i}">
          <div class="album-img-wrap frame"><img src="${t.url}" alt="${t.title}" /></div>
          <div class="album-cap"><strong>${t.year}</strong> · ${t.title}</div>
        </button>
      `).join('')}
    </div>
  `;
  mc.querySelectorAll('.album-item').forEach((btn) => {
    btn.addEventListener('click', () => openMediaViewer(thumbs, Number(btn.dataset.i)));
  });
  mc.querySelector('#closeAlb').addEventListener('click', () => {
    vault.releaseGroup('album');
    m.remove();
  });
}

let cleanupLetter = null;

async function showFinal() {
  if (cleanupLetter) {
    cleanupLetter();
    cleanupLetter = null;
  }
  currentStation = { year: '00:00' };
  audio.setFallbackMood('wedding', { seedKey: 'final', tempo: 80 });
  if (content.finalMusic) audio.play(content.finalMusic);

  const plateRel = content.letterPlate || 'painted/plate_canakkale_2015.jpg';
  const plateUrl = vault.has(plateRel) ? await vault.getBlobURL(plateRel, 'letter') : null;
  const letterVoiceUrl =
    content.letterVoice && vault.has(content.letterVoice)
      ? await vault.getBlobURL(content.letterVoice, 'letter')
      : null;

  const heroUrls = [];
  for (const s of content.stations) {
    const p = s.photos?.[0];
    if (p && vault.has(p.file)) {
      heroUrls.push(await vault.getBlobURL(p.file, 'letter'));
    }
  }

  cleanupLetter = mountLetterStage(ui, {
    letterText: letterText || '13. yılımız kutlu olsun.',
    cues: content.letterCues || [],
    vault,
    audio,
    engine,
    plateUrl,
    letterVoiceUrl,
    constellationUrls: heroUrls,
    onFinish: () => {
      state.finalUnlocked = true;
      saveState(state);
    },
    onOpenAlbum: () => openAlbumModal(),
    onReplay: () => {
      if (cleanupLetter) { cleanupLetter(); cleanupLetter = null; }
      vault.releaseGroup('letter');
      state = resetState();
      showClockIntro();
    },
  });
}

// Boot: support QR direct unlock via URL fragment (#k=...), never sent to server
(async function init() {
  const hashKey = new URLSearchParams(location.hash.replace(/^#/, '')).get('k');
  if (hashKey) {
    ui.innerHTML = `<div class="passcode-wrap"><p class="loader-msg">Anılar hazırlanıyor…</p></div>`;
    try {
      await vault.unlock(hashKey);
      history.replaceState(null, '', location.pathname + location.search);
      await bootAfterUnlock();
      return;
    } catch {
      showPasscode();
      return;
    }
  }

  const saved = vault.getSavedPassword();
  if (saved) {
    try {
      await vault.unlock(saved);
      await bootAfterUnlock();
      return;
    } catch {
      vault.clearSaved();
    }
  }
  showPasscode();
})();
