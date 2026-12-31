import gsap from 'gsap';

// Letter Stage: plays the bundled voice recording (when supplied) and blooms the final painting in sync,
// or advances smoothly by tap when no voice recording is bundled yet. No microphone needed.
export function splitLetterLines(markdown) {
  const paragraphs = markdown
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const lines = [];
  paragraphs.forEach((p, pIdx) => {
    const parts = p
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    parts.forEach((text) => {
      const words = Math.max(1, text.split(/\s+/).length);
      lines.push({ text, words, pIdx, duration: Math.max(1.6, words / 2.0) });
    });
  });
  return lines;
}

export function mountLetterStage(root, {
  letterText,
  cues = [],
  vault,
  audio,
  engine,
  plateUrl,
  letterVoiceUrl = null,
  constellationUrls = [],
  onFinish,
  onOpenAlbum,
  onReplay,
}) {
  const lines = splitLetterLines(letterText);
  const totalWords = lines.reduce((a, b) => a + b.words, 0) || 1;
  let active = 0;
  let partial = 0;
  let mode = 'choose'; // 'choose' | 'voice' | 'tap' | 'done'
  let paused = false;
  let rafId = null;
  let endCardTimer = null;
  let voiceEl = null;
  let activeCueEl = null;

  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  engine.setLetterStage(plateUrl, 0);
  audio.setDucked(true);

  // Pre-decrypt all cue photos up front so framed memories show synchronously on exact lines
  const cueUrls = new Map();
  Promise.all(
    cues.map(async (c) => {
      if (c.photo && vault.has(c.photo) && !cueUrls.has(c.photo)) {
        try {
          cueUrls.set(c.photo, await vault.getBlobURL(c.photo, 'letter'));
        } catch {}
      }
    })
  );

  function cleanupVoice() {
    if (voiceEl) {
      try {
        voiceEl.pause();
        voiceEl.src = '';
      } catch {}
      voiceEl = null;
    }
  }

  function clearEndTimer() {
    if (endCardTimer) {
      clearTimeout(endCardTimer);
      endCardTimer = null;
    }
  }

  function showIntroCard() {
    const hasVoice = Boolean(letterVoiceUrl);
    root.innerHTML = `
      <div class="passcode-wrap" style="background:rgba(8,15,26,0.52);">
        <div class="card-painted passcode-card" style="width:min(460px,100%);">
          <h1 style="font-size:2.1rem;">Bir Mektup</h1>
          <p class="subtitle" style="font-size:1.35rem;line-height:1.4;">
            ${hasVoice ? 'Ses kaydını dinlemek için hazır mısın?' : 'Okumak için hazır mısın?'}
          </p>
          <div style="display:flex;flex-direction:column;gap:12px;margin-top:16px;">
            ${hasVoice ? `<button type="button" class="btn-primary btn-gold" id="btnVoice">Dinlemeye Başla</button>` : ''}
            <button type="button" class="btn-primary ${hasVoice ? '' : 'btn-gold'}" id="btnTap">${hasVoice ? 'Sessiz Oku (Dokunarak)' : 'Mektubu Aç'}</button>
          </div>
        </div>
      </div>
    `;

    root.querySelector('#btnVoice')?.addEventListener('click', () => {
      audio.unlock();
      mode = 'voice';
      voiceEl = new Audio(letterVoiceUrl);
      voiceEl.playsInline = true;
      voiceEl.play().catch(() => {
        mode = 'tap';
      });
      renderReadingStage();
    });

    root.querySelector('#btnTap').addEventListener('click', () => {
      audio.unlock();
      mode = 'tap';
      renderReadingStage();
    });
  }

  function renderReadingStage() {
    let lastP = -1;
    const html = lines
      .map((ln, idx) => {
        const gap = idx > 0 && ln.pIdx !== lastP ? '<div class="letter-gap"></div>' : '';
        lastP = ln.pIdx;
        return `${gap}<span class="l-line" data-i="${idx}">${ln.text} </span>`;
      })
      .join('');

    root.innerHTML = `
      <div class="letter-stage" id="letterStage">
        <div class="letter-stage-top" id="letterTop">
          <span class="letter-mode-pill" id="modePill">
            ${mode === 'voice' ? 'Ses kaydı çalıyor…' : 'Her cümleden sonra ekrana dokun'}
          </span>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn-ghost" id="btnPause">Duraklat</button>
            <button type="button" class="btn-ghost" id="btnNextLine">Sonraki cümle →</button>
          </div>
        </div>
        <div class="letter-scroll" id="letterScroll">
          <div class="letter-flow">${html}</div>
        </div>
        <div class="letter-cue-slot" id="cueSlot"></div>
      </div>
    `;

    const spans = [...root.querySelectorAll('.l-line')];
    const scrollEl = root.querySelector('#letterScroll');
    const modePill = root.querySelector('#modePill');
    const pauseBtn = root.querySelector('#btnPause');
    const cueSlot = root.querySelector('#cueSlot');

    // Cumulative word fraction for each line to map voice currentTime/duration -> active line
    const lineBounds = [];
    let acc = 0;
    for (const ln of lines) {
      const start = acc / totalWords;
      acc += ln.words;
      lineBounds.push({ start, end: acc / totalWords });
    }

    function updateClasses() {
      spans.forEach((sp, i) => {
        sp.classList.remove('past', 'current', 'future');
        if (i < active) sp.classList.add('past');
        else if (i === active) sp.classList.add('current');
        else sp.classList.add('future');
      });
      const cur = spans[active];
      if (cur) {
        cur.style.setProperty('--line-p', `${Math.round(partial * 100)}%`);
        cur.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
      }
      const reveal = Math.min(1, (active + partial) / Math.max(1, lines.length));
      engine.setLetterReveal(reveal);
    }

    const shownCues = new Set();
    const cueQueue = [];

    function showFramedCue(cue) {
      const url = cue && cueUrls.get(cue.photo);
      if (!url) return;
      if (activeCueEl) activeCueEl.remove();
      const card = document.createElement('div');
      card.className = 'letter-cue-card';
      card.innerHTML =
        `<div class="letter-cue-frame frame"><img src="${url}" alt="${cue.caption || ''}" /></div>` +
        (cue.caption ? `<span class="letter-cue-plaque">${cue.caption}</span>` : '');
      cueSlot.appendChild(card);
      activeCueEl = card;
      if (!reduceMotion) {
        gsap.fromTo(card, { autoAlpha: 0, y: 16, scale: 0.94 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.35, ease: 'power2.out' });
      }
      setTimeout(() => {
        card.classList.add('fade-out');
        setTimeout(() => card.remove(), 600);
      }, 4200);
    }

    function maybeShowCue(idx) {
      const lineText = (lines[idx]?.text || '').toLocaleLowerCase('tr');
      const matchedNow = [];
      cues.forEach((c, ci) => {
        if (shownCues.has(ci)) return;
        const hit = c.match
          ? lineText.includes(String(c.match).toLocaleLowerCase('tr'))
          : c.line === idx;
        if (hit) {
          shownCues.add(ci);
          matchedNow.push(c);
        }
      });
      if (matchedNow.length > 0) {
        const first = matchedNow.shift();
        cueQueue.push(...matchedNow);
        showFramedCue(first);
      } else if (cueQueue.length > 0) {
        showFramedCue(cueQueue.shift());
      }
    }

    function formatTime(sec) {
      if (!isFinite(sec) || sec < 0) return '0:00';
      const s = Math.floor(sec);
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }

    function advanceLine() {
      if (mode === 'done') return;
      if (mode === 'voice' && voiceEl && voiceEl.duration > 0 && isFinite(voiceEl.duration)) {
        const nextIdx = active + 1;
        if (nextIdx >= lines.length) {
          finishStage();
          return;
        }
        voiceEl.currentTime = lineBounds[nextIdx].start * voiceEl.duration;
        active = nextIdx;
        partial = 0;
        updateClasses();
        maybeShowCue(active);
        return;
      }
      active++;
      partial = 0;
      if (active >= lines.length) {
        finishStage();
        return;
      }
      updateClasses();
      maybeShowCue(active);
    }

    if (voiceEl) {
      voiceEl.addEventListener('ended', () => {
        if (mode !== 'done') finishStage();
      });
    }

    function loop() {
      if (mode === 'done') return;
      rafId = requestAnimationFrame(loop);
      if (paused) return;

      if (mode === 'voice' && voiceEl && voiceEl.duration > 0 && isFinite(voiceEl.duration)) {
        const frac = Math.min(1, voiceEl.currentTime / voiceEl.duration);
        engine.setLetterReveal(frac);
        modePill.textContent = `Dinleniyor · ${formatTime(voiceEl.currentTime)} / ${formatTime(voiceEl.duration)}`;
        let idx = lineBounds.findIndex((b) => frac < b.end);
        if (idx === -1) idx = lines.length - 1;
        if (idx !== active) {
          active = idx;
          partial = 0;
          updateClasses();
          maybeShowCue(active);
        }
      }
    }

    // Allow tapping any line in voice mode to seek right to it
    spans.forEach((sp, i) => {
      sp.addEventListener('click', (e) => {
        if (mode === 'voice' && voiceEl && voiceEl.duration > 0 && isFinite(voiceEl.duration)) {
          e.stopPropagation();
          voiceEl.currentTime = lineBounds[i].start * voiceEl.duration;
          active = i;
          partial = 0;
          updateClasses();
          maybeShowCue(active);
        }
      });
    });

    scrollEl.addEventListener('click', () => {
      if (mode === 'tap' && !paused) advanceLine();
    });
    root.querySelector('#btnNextLine').addEventListener('click', (e) => {
      e.stopPropagation();
      advanceLine();
    });
    pauseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      paused = !paused;
      pauseBtn.textContent = paused ? 'Devam Et' : 'Duraklat';
      if (voiceEl) {
        if (paused) {
          voiceEl.pause();
          modePill.textContent = 'Duraklatıldı';
        } else {
          voiceEl.play().catch(() => {});
          modePill.textContent = 'Ses kaydı çalıyor…';
        }
      }
    });

    updateClasses();
    maybeShowCue(0);
    rafId = requestAnimationFrame(loop);
  }

  function finishStage() {
    mode = 'done';
    if (rafId) cancelAnimationFrame(rafId);
    cleanupVoice();
    engine.setLetterReveal(1.0);
    audio.setDucked(false);
    audio.playChime(659.25);
    setTimeout(() => audio.playChime(880.0), 320);

    // Disable pointer-events on letter-stage overlay so the player can drag photos directly in the 3D sky!
    const stageEl = root.querySelector('#letterStage');
    if (stageEl) {
      stageEl.classList.add('finished');
      stageEl.style.pointerEvents = 'none';
    }

    const stageTop = root.querySelector('#letterTop');
    const scrollEl = root.querySelector('#letterScroll');
    const cueSlot = root.querySelector('#cueSlot');
    const targets = [stageTop, scrollEl, cueSlot].filter(Boolean);
    if (reduceMotion) {
      gsap.set(targets, { autoAlpha: 0 });
      if (stageEl) stageEl.remove();
    } else {
      gsap.to(targets, {
        autoAlpha: 0,
        duration: 1.2,
        ease: 'power2.in',
        onComplete: () => { if (stageEl) stageEl.remove(); },
      });
    }

    if (constellationUrls.length) {
      engine.releaseSkyMemories(constellationUrls);
    }
    onFinish?.();

    clearEndTimer();
    endCardTimer = setTimeout(() => {
      if (mode !== 'done') return;
      const card = document.createElement('div');
      card.className = 'card-painted letter-end-card';
      card.innerHTML = `
        <div class="letter-end-text">
          <h2>1 Ocak 2027 · 00:00</h2>
          <p class="hint">13. yılımız kutlu olsun.</p>
          <p class="drag-tip">Gökyüzündeki fotoğrafları dokunup sürükleyerek yerlerini değiştirebilirsin</p>
        </div>
        <div class="letter-end-actions">
          <button type="button" class="btn-primary" id="btnReread">Mektubu Yeniden Oku</button>
          <button type="button" class="btn-primary btn-gold" id="btnAlbum">Anı Defteri</button>
          <button type="button" class="btn-primary" id="btnReplay">Baştan Gez</button>
        </div>
      `;
      card.querySelector('#btnReread').addEventListener('click', () => {
        clearEndTimer();
        engine.hideConstellation();
        mountLetterStage(root, { letterText, cues, vault, audio, engine, plateUrl, letterVoiceUrl, constellationUrls, onFinish, onOpenAlbum, onReplay });
      });
      card.querySelector('#btnAlbum').addEventListener('click', () => onOpenAlbum?.());
      card.querySelector('#btnReplay').addEventListener('click', () => {
        clearEndTimer();
        engine.hideConstellation();
        onReplay?.();
      });
      root.appendChild(card);
      if (!reduceMotion) {
        gsap.fromTo(card, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.55, ease: 'power2.out' });
      }
    }, 6000);
  }

  showIntroCard();
  return () => {
    mode = 'done';
    clearEndTimer();
    if (rafId) cancelAnimationFrame(rafId);
    cleanupVoice();
    audio.setDucked(false);
  };
}
