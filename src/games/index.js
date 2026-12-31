// Station mini-games: all touch-friendly (>= 44px targets), framed, zero-scroll sizing, Turkish UI

export function mountRubReveal(container, { imageUrl, label, onComplete }) {
  container.innerHTML = `
    <p class="hint">${label || 'Parmağınla sürterek tabloyu ortaya çıkar'}</p>
    <div class="rub-stage">
      <div class="rub-wrap frame">
        <img src="${imageUrl}" alt="Anı tablosu" draggable="false" />
        <canvas></canvas>
      </div>
    </div>
  `;
  const wrap = container.querySelector('.rub-wrap');
  const canvas = container.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  let done = false;
  let drawing = false;
  let lastMoveCheck = 0;

  const probe = new Image();
  probe.onload = () => {
    const aspect = probe.naturalWidth / Math.max(1, probe.naturalHeight);
    wrap.style.aspectRatio = `${probe.naturalWidth} / ${probe.naturalHeight}`;
    wrap.style.width = `min(100%, calc(min(36vh, 300px) * ${aspect.toFixed(3)}))`;
    resize();
  };
  probe.src = imageUrl;

  function resize() {
    const r = wrap.getBoundingClientRect();
    canvas.width = Math.max(260, Math.round(r.width));
    canvas.height = Math.max(180, Math.round(r.height));
    const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    g.addColorStop(0, '#12294d');
    g.addColorStop(0.55, '#1d3e6e');
    g.addColorStop(1, '#2f4858');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = i % 7 === 0 ? 'rgba(242,201,76,0.28)' : 'rgba(130,170,220,0.16)';
      ctx.save();
      ctx.translate(Math.random() * canvas.width, Math.random() * canvas.height);
      ctx.rotate(Math.random() * Math.PI);
      ctx.fillRect(-20, -4, 40, 8);
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(245,235,209,0.85)';
    ctx.font = 'italic 22px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('Parmağınla aç', canvas.width / 2, canvas.height / 2);
  }
  resize();

  function scratch(e) {
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * canvas.width;
    const y = ((e.clientY - r.top) / r.height) * canvas.height;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(28, canvas.width * 0.085), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }

  function checkProgress() {
    const now = performance.now();
    if (done || now - lastMoveCheck < 250) return;
    lastMoveCheck = now;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let clear = 0;
    const total = data.length / 4 / 16;
    for (let i = 3; i < data.length; i += 64) {
      if (data[i] < 60) clear++;
    }
    if (clear / total > 0.45) {
      done = true;
      canvas.style.transition = 'opacity 500ms ease';
      canvas.style.opacity = '0';
      setTimeout(() => onComplete(), 520);
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    scratch(e);
    checkProgress();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    scratch(e);
    checkProgress();
  });
  canvas.addEventListener('pointerup', () => { drawing = false; });
  canvas.addEventListener('pointercancel', () => { drawing = false; });
}

// Pixel-exact canvas-sliced 3x3 swap jigsaw: zero aspect distortion + reference thumbnail + clear status
export function mountJigsaw(container, { imageUrl, label, onComplete }) {
  container.innerHTML = `
    <p class="hint" id="jgHint">${label || 'Yer değiştirmek istediğin 2 parçaya sırayla dokun'}</p>
    <div class="jigsaw-layout">
      <div class="jigsaw-grid frame" id="jgGrid"></div>
      <div class="jigsaw-ref-col">
        <div class="jigsaw-ref frame"><img src="${imageUrl}" alt="Örnek tablo" /></div>
        <span class="jigsaw-status" id="jgStatus">1. parçaya dokun</span>
      </div>
    </div>
  `;
  const grid = container.querySelector('#jgGrid');
  const statusEl = container.querySelector('#jgStatus');

  const order = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  // Create a solvable, friendly shuffle (swap 5 pairs so it's fun & not overwhelming)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (order.every((v, idx) => v === idx)) {
    [order[0], order[4]] = [order[4], order[0]];
  }

  let selected = null;
  let sourceImg = null;
  let sliceUrls = [];

  function buildSlices(img) {
    const natW = img.naturalWidth || 900;
    const natH = img.naturalHeight || 675;
    const aspect = natW / Math.max(1, natH);
    grid.style.aspectRatio = `${natW} / ${natH}`;
    grid.style.width = `min(74vw, calc(min(34vh, 270px) * ${aspect.toFixed(3)}))`;

    const tileW = Math.floor(natW / 3);
    const tileH = Math.floor(natH / 3);
    const outW = Math.min(260, tileW);
    const outH = Math.round(outW / (tileW / Math.max(1, tileH)));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');

    sliceUrls = [];
    for (let piece = 0; piece < 9; piece++) {
      const col = piece % 3;
      const row = Math.floor(piece / 3);
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(img, col * tileW, row * tileH, tileW, tileH, 0, 0, outW, outH);
      sliceUrls.push(canvas.toDataURL('image/jpeg', 0.9));
    }
    render();
  }

  function render() {
    if (!sliceUrls.length) return;
    const solvedCount = order.filter((v, idx) => v === idx).length;
    if (selected !== null) {
      statusEl.textContent = 'Şimdi yer değişecek 2. parçaya dokun';
    } else {
      statusEl.textContent = `${solvedCount}/9 yerinde · 2 parçaya dokun`;
    }

    grid.innerHTML = '';
    order.forEach((piece, slot) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isCorrect = piece === slot;
      btn.className =
        'jigsaw-tile' +
        (selected === slot ? ' selected' : '') +
        (isCorrect ? ' correct' : '');
      btn.setAttribute('aria-label', `Parça ${slot + 1}`);
      btn.innerHTML = `<img src="${sliceUrls[piece]}" alt="" draggable="false" />`;
      btn.addEventListener('click', () => {
        if (selected === null) {
          selected = slot;
        } else if (selected === slot) {
          selected = null;
        } else {
          [order[selected], order[slot]] = [order[slot], order[selected]];
          selected = null;
          if (order.every((v, idx) => v === idx)) {
            render();
            statusEl.textContent = 'Tamamlandı!';
            setTimeout(() => onComplete(), 520);
            return;
          }
        }
        render();
      });
      grid.appendChild(btn);
    });
  }

  sourceImg = new Image();
  sourceImg.onload = () => buildSlices(sourceImg);
  sourceImg.src = imageUrl;
}

export function mountQuoteFill(container, { prompt, answer, choices, onComplete }) {
  container.innerHTML = `
    <div class="quote-box" style="text-align:center;font-size:1.25rem;">${prompt}</div>
    <div class="quote-choices"></div>
    <div class="error-msg" style="text-align:center;"></div>
  `;
  const box = container.querySelector('.quote-choices');
  const err = container.querySelector('.error-msg');
  choices.forEach((c) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-primary';
    btn.textContent = c;
    btn.addEventListener('click', () => {
      if (c === answer) {
        btn.classList.add('btn-gold');
        err.textContent = 'Doğru!';
        err.style.color = '#1d3e6e';
        setTimeout(() => onComplete(), 650);
      } else {
        btn.classList.add('shake');
        err.textContent = 'Tekrar dene...';
        setTimeout(() => btn.classList.remove('shake'), 400);
      }
    });
    box.appendChild(btn);
  });
}

export function mountOrderGame(container, { items, label, onComplete }) {
  const shuffled = items.map((it, idx) => ({ ...it, correct: idx }));
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  let picks = [];
  container.innerHTML = `
    <p class="hint">${label || 'Fotoğraflara en eskiden en yeniye sırayla dokun'}</p>
    <div class="order-grid"></div>
    <div class="error-msg" style="text-align:center;"></div>
  `;
  const grid = container.querySelector('.order-grid');
  const err = container.querySelector('.error-msg');

  function render() {
    grid.innerHTML = '';
    shuffled.forEach((item, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const pickPos = picks.indexOf(i);
      btn.className = 'order-card frame' + (pickPos >= 0 ? ' picked' : '');
      btn.innerHTML = `<img src="${item.url}" alt="${item.caption || ''}" />` +
        (pickPos >= 0 ? `<span class="order-badge">${pickPos + 1}</span>` : '');
      btn.addEventListener('click', () => {
        if (pickPos >= 0) {
          picks = picks.slice(0, pickPos);
        } else {
          picks.push(i);
        }
        render();
        if (picks.length === shuffled.length) {
          const ok = picks.every((p, idx) => shuffled[p].correct === idx);
          if (ok) {
            err.textContent = 'Tam sırasıyla!';
            err.style.color = '#1d3e6e';
            setTimeout(() => onComplete(), 650);
          } else {
            err.textContent = 'Sıra karıştı, tekrar dene.';
            setTimeout(() => { picks = []; render(); }, 650);
          }
        }
      });
      grid.appendChild(btn);
    });
  }
  render();
}

export function mountMemoryMatch(container, { urls, label, onComplete }) {
  const unique = [...new Set(urls)].slice(0, 6);
  const deck = [...unique, ...unique].map((url, idx) => ({ url, pair: idx % unique.length }));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const matched = new Set();
  let open = [];
  let lock = false;
  let moves = 0;

  const cols = deck.length >= 8 ? 4 : deck.length >= 6 ? 3 : 2;
  container.innerHTML = `
    <p class="hint" id="mmHint">${label || 'Kartları aç ve aynı fotoğrafları eşleştir'} (0/${unique.length})</p>
    <div class="memory-grid ${deck.length >= 10 ? 'memory-grid-lg' : ''}" style="grid-template-columns:repeat(${cols}, 1fr);"></div>
  `;
  const grid = container.querySelector('.memory-grid');
  const hint = container.querySelector('#mmHint');

  function render() {
    hint.textContent = `Eşleşen: ${matched.size / 2}/${unique.length}${moves ? ` · ${moves} hamle` : ''}`;
    grid.innerHTML = '';
    deck.forEach((card, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isMatched = matched.has(i);
      const show = open.includes(i) || isMatched;
      btn.className = 'memory-card frame' + (isMatched ? ' matched' : '') + (show ? ' revealed' : '');
      btn.innerHTML = show ? `<img src="${card.url}" alt="" />` : '<span class="memory-star">★</span>';
      btn.addEventListener('click', () => {
        if (lock || show) return;
        open.push(i);
        render();
        if (open.length === 2) {
          moves++;
          const [a, b] = open;
          if (deck[a].pair === deck[b].pair) {
            matched.add(a);
            matched.add(b);
            open = [];
            render();
            if (matched.size === deck.length) {
              setTimeout(() => onComplete(), 550);
            }
          } else {
            lock = true;
            setTimeout(() => {
              open = [];
              lock = false;
              render();
            }, 650);
          }
        }
      });
      grid.appendChild(btn);
    });
  }
  render();
}

export function mountFindHidden(container, { imageUrl, targets, label, onComplete }) {
  const found = new Set();
  container.innerHTML = `
    <p class="hint">${label || 'Tablodaki gizli dostlara dokun'} (${found.size}/${targets.length})</p>
    <div class="rub-stage">
      <div class="find-wrap frame"><img src="${imageUrl}" alt="Bulmaca" draggable="false" /></div>
    </div>
  `;
  const hint = container.querySelector('.hint');
  const wrap = container.querySelector('.find-wrap');
  const img = wrap.querySelector('img');

  img.addEventListener('click', (e) => {
    const r = img.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width;
    const ny = (e.clientY - r.top) / r.height;
    targets.forEach((t, idx) => {
      if (found.has(idx)) return;
      const dist = Math.hypot(nx - t.x, ny - t.y);
      if (dist <= (t.r || 0.14)) {
        found.add(idx);
        const m = document.createElement('div');
        m.className = 'find-marker';
        m.style.left = `${t.x * 100}%`;
        m.style.top = `${t.y * 100}%`;
        wrap.appendChild(m);
        hint.textContent = `${t.name} bulundu! (${found.size}/${targets.length})`;
        if (found.size === targets.length) {
          setTimeout(() => onComplete(), 650);
        }
      }
    });
  });
}

export function mountThenNow(container, { beforeUrl, afterUrl, label, onComplete }) {
  let done = false;
  container.innerHTML = `
    <p class="hint">${label || 'Kaydırıcıyı çek'}</p>
    <div class="rub-stage">
      <div class="thennow-wrap frame">
        <img src="${afterUrl}" alt="Sonra" />
        <img class="before-img" src="${beforeUrl}" alt="Önce" style="clip-path: inset(0 50% 0 0);" />
      </div>
    </div>
    <input class="thennow-range" type="range" min="0" max="100" value="50" aria-label="Zaman kaydırıcı" />
    <div style="text-align:center;margin-top:6px;">
      <button type="button" class="btn-primary btn-gold continue-btn">İlerle</button>
    </div>
  `;
  const wrap = container.querySelector('.thennow-wrap');
  const before = container.querySelector('.before-img');
  const range = container.querySelector('.thennow-range');
  const btn = container.querySelector('.continue-btn');

  const probe = new Image();
  probe.onload = () => {
    const aspect = probe.naturalWidth / Math.max(1, probe.naturalHeight);
    wrap.style.aspectRatio = `${probe.naturalWidth} / ${probe.naturalHeight}`;
    wrap.style.width = `min(100%, calc(min(30vh, 260px) * ${aspect.toFixed(3)}))`;
  };
  probe.src = afterUrl;

  range.addEventListener('input', () => {
    const v = Number(range.value);
    before.style.clipPath = `inset(0 ${100 - v}% 0 0)`;
    if (!done && (v > 85 || v < 15)) {
      done = true;
    }
  });
  btn.addEventListener('click', () => onComplete());
}

export function mountLanterns(container, { moments, label, onComplete }) {
  const lit = new Set();
  container.innerHTML = `
    <p class="hint">${label || 'Her fenere dokun, bir ânı aydınlat'}</p>
    <div class="lantern-grid"></div>
    <div class="quote-box lantern-note" style="display:none;text-align:center;"></div>
  `;
  const grid = container.querySelector('.lantern-grid');
  const note = container.querySelector('.lantern-note');

  moments.forEach((m, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lantern-btn';
    btn.innerHTML = `<span class="lantern-icon" aria-hidden="true">✦</span><span>${m.title}</span>`;
    btn.addEventListener('click', () => {
      if (!lit.has(idx)) {
        lit.add(idx);
        btn.classList.add('lit');
        btn.innerHTML = `<span class="lantern-icon" aria-hidden="true">☀</span><span>${m.title}</span>`;
      }
      note.style.display = 'block';
      note.textContent = m.caption;
      if (lit.size === moments.length) {
        setTimeout(() => onComplete(), 1100);
      }
    });
    grid.appendChild(btn);
  });
}
