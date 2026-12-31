// Pocket watch HUD SVG (12 hour ticks + center heart = 13 marks)
export function renderWatchSVG(completedCount = 0) {
  const ticks = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const x = 50 + Math.cos(a) * 36;
    const y = 50 + Math.sin(a) * 36;
    const lit = i < completedCount;
    ticks.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${lit ? 4.4 : 2.6}" fill="${lit ? '#f2c94c' : 'rgba(245,235,209,0.32)'}" />`
    );
  }
  const heartLit = completedCount >= 13;
  return `
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="46" fill="#0d1b2a" stroke="#f2c94c" stroke-width="4" />
      <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(242,201,76,0.35)" stroke-width="1" />
      ${ticks.join('')}
      <path d="M50 58 C50 58 40 51 40 44 C40 40 44 37 47 40 L50 43 L53 40 C56 37 60 40 60 44 C60 51 50 58 50 58 Z"
        fill="${heartLit ? '#f2c94c' : 'rgba(245,235,209,0.28)'}" />
    </svg>
  `;
}

// Interactive pocket watch intro: drag hands to 09:23 -> train departs!
export function mountClockIntro(root, { onDepart, audio, title = '', subtitle = '' }) {
  let hour = 12;
  let minute = 0;
  let dragging = null;
  let departed = false;

  root.innerHTML = `
    <div class="clock-overlay">
      ${title ? `<div class="intro-title-block"><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ''}</div>` : ''}
      <div class="clock-hint">Zamanı geri saralım… 09:23</div>
      <svg class="clock-dial" viewBox="0 0 240 240" aria-label="Cep saati">
        <defs>
          <radialGradient id="dialGrad" cx="40%" cy="35%">
            <stop offset="0%" stop-color="#fbf3dc" />
            <stop offset="100%" stop-color="#dec792" />
          </radialGradient>
        </defs>
        <circle cx="120" cy="120" r="112" fill="#0d1b2a" stroke="#d99b38" stroke-width="8" />
        <circle cx="120" cy="120" r="101" fill="url(#dialGrad)" stroke="#1d3e6e" stroke-width="3" />
        <g id="ticks"></g>
        <line id="hourHand" x1="120" y1="120" x2="120" y2="68" stroke="#1d3e6e" stroke-width="9" stroke-linecap="round" />
        <line id="minHand" x1="120" y1="120" x2="120" y2="42" stroke="#0d1b2a" stroke-width="5.5" stroke-linecap="round" />
        <circle cx="120" cy="120" r="8" fill="#d99b38" stroke="#0d1b2a" stroke-width="2" />
      </svg>
      <div class="clock-readout" id="readout">12:00</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
        <button type="button" class="btn-ghost" id="btnH">Akrep +</button>
        <button type="button" class="btn-ghost" id="btnM">Yelkovan +</button>
        <button type="button" class="btn-primary btn-gold" id="btnGo">09:23'e Ayarla & Kalk</button>
      </div>
    </div>
  `;

  const svg = root.querySelector('.clock-dial');
  const ticksG = root.querySelector('#ticks');
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isH = i % 5 === 0;
    const r1 = isH ? 82 : 91;
    const r2 = 96;
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', 120 + Math.cos(a) * r1);
    line.setAttribute('y1', 120 + Math.sin(a) * r1);
    line.setAttribute('x2', 120 + Math.cos(a) * r2);
    line.setAttribute('y2', 120 + Math.sin(a) * r2);
    line.setAttribute('stroke', isH ? '#1d3e6e' : 'rgba(29,62,110,0.45)');
    line.setAttribute('stroke-width', isH ? 4 : 1.5);
    ticksG.appendChild(line);
  }
  const hourHand = root.querySelector('#hourHand');
  const minHand = root.querySelector('#minHand');
  const readout = root.querySelector('#readout');

  function update() {
    const hAngle = (((hour % 12) + minute / 60) / 12) * Math.PI * 2 - Math.PI / 2;
    const mAngle = (minute / 60) * Math.PI * 2 - Math.PI / 2;
    hourHand.setAttribute('x2', 120 + Math.cos(hAngle) * 56);
    hourHand.setAttribute('y2', 120 + Math.sin(hAngle) * 56);
    minHand.setAttribute('x2', 120 + Math.cos(mAngle) * 82);
    minHand.setAttribute('y2', 120 + Math.sin(mAngle) * 82);
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    readout.textContent = `${hh}:${mm}`;

    if (!departed && hour === 9 && Math.abs(minute - 23) <= 2) {
      departed = true;
      audio?.playChime(659.25);
      readout.textContent = '09:23 ✨';
      setTimeout(() => onDepart(), 700);
    }
  }
  update();

  function pointerToAngle(e) {
    const r = svg.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dist = Math.hypot(e.clientX - cx, e.clientY - cy) / (r.width / 2);
    let ang = Math.atan2(e.clientY - cy, e.clientX - cx) + Math.PI / 2;
    if (ang < 0) ang += Math.PI * 2;
    return { ang, dist };
  }

  svg.addEventListener('pointerdown', (e) => {
    const { dist } = pointerToAngle(e);
    dragging = dist < 0.52 ? 'hour' : 'minute';
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!dragging || departed) return;
    const { ang } = pointerToAngle(e);
    if (dragging === 'hour') {
      const next = Math.round((ang / (Math.PI * 2)) * 12) % 12 || 12;
      if (next !== hour) {
        hour = next;
        audio?.playTick();
      }
    } else {
      const next = Math.round((ang / (Math.PI * 2)) * 60) % 60;
      if (next !== minute) {
        minute = next;
        if (next % 5 === 0) audio?.playTick();
      }
    }
    update();
  });
  svg.addEventListener('pointerup', () => { dragging = null; });

  root.querySelector('#btnH').addEventListener('click', () => {
    hour = (hour % 12) + 1;
    audio?.playTick();
    update();
  });
  root.querySelector('#btnM').addEventListener('click', () => {
    minute = (minute + 1) % 60;
    audio?.playTick();
    update();
  });
  root.querySelector('#btnGo').addEventListener('click', () => {
    hour = 9;
    minute = 23;
    update();
  });
}
