// Audio manager: crossfades real tracks per station when present,
// otherwise plays a colorful generative Provençal musette waltz (3/4)
// using a Chris-Wilson lookahead scheduler. Respects iOS gesture unlock.

const PALETTE_TRANSPOSE = {
  night: 0,    // C major / A minor
  home: -3,    // A major / F# minor (warm & cozy)
  sea: 2,      // D major / B minor (bright breeze)
  sunset: 7,   // G major (golden)
  dawn: 5,     // F major (soft morning)
  wedding: 5,  // F major (ceremonial, tender)
  spring: 4,   // E major (fresh)
};

// 16-bar progression: 8 bars verse + 8 bars bridge
const PROGRESSION = [
  { root: 48, notes: [60, 64, 67] }, // C
  { root: 45, notes: [57, 60, 64] }, // Am
  { root: 41, notes: [57, 60, 65] }, // F
  { root: 43, notes: [59, 62, 67] }, // G
  { root: 48, notes: [60, 64, 67] }, // C
  { root: 45, notes: [57, 60, 64] }, // Am
  { root: 50, notes: [57, 62, 65] }, // Dm
  { root: 43, notes: [59, 62, 67] }, // G
  // Bridge
  { root: 41, notes: [57, 60, 65] }, // F
  { root: 43, notes: [59, 62, 67] }, // G
  { root: 40, notes: [59, 64, 67] }, // Em
  { root: 45, notes: [57, 60, 64] }, // Am
  { root: 41, notes: [57, 60, 65] }, // F
  { root: 43, notes: [59, 62, 67] }, // G
  { root: 48, notes: [60, 64, 67] }, // C
  { root: 48, notes: [60, 64, 67] }, // C
];

const PENTATONIC = [72, 74, 76, 79, 81, 84, 86, 88]; // C5..E6
const RHYTHMS = [
  [1, 1, 1],
  [2, 1],
  [1, 2],
  [3],
];

function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class AudioManager {
  constructor(vault) {
    this.vault = vault;
    this.ctx = null;
    this.masterGain = null;
    this.synthBus = null;
    this.tracks = new Map();
    this.currentName = null;
    this.currentSource = null;
    this.currentGain = null;
    this.muted = false;
    this.ducked = false;
    this.targetVolume = 0.58;

    // Generative waltz state
    this.waltzActive = false;
    this.waltzTimer = null;
    this.waltzTempo = 92;
    this.waltzTranspose = 0;
    this.waltzRng = mulberry32(20140101);
    this.nextBeatTime = 0;
    this.beatIndex = 0;
    this.barMelodyQueue = [];
    this.melodyPitchIdx = 2;
    this.moodName = 'night';
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.targetVolume;
      this.masterGain.connect(this.ctx.destination);
      this._buildSynthBus();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _buildSynthBus() {
    const ctx = this.ctx;
    this.synthBus = ctx.createGain();
    this.synthBus.gain.value = 0.9;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;

    const dry = ctx.createGain();
    dry.gain.value = 0.78;
    const wet = ctx.createGain();
    wet.gain.value = 0.25;

    const convolver = ctx.createConvolver();
    convolver.buffer = this._createReverbImpulse(2.2, 2.8);

    this.synthBus.connect(comp);
    comp.connect(dry);
    comp.connect(convolver);
    convolver.connect(wet);
    dry.connect(this.masterGain);
    wet.connect(this.masterGain);
  }

  _createReverbImpulse(duration = 2.2, decay = 2.8) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * duration);
    const impulse = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }

  setMuted(muted) {
    this.muted = muted;
    if (!this.masterGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.linearRampToValueAtTime(
      muted ? 0 : this.ducked ? 0.14 : this.targetVolume,
      now + 0.35
    );
  }

  setDucked(ducked) {
    this.ducked = ducked;
    if (!this.masterGain || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.linearRampToValueAtTime(
      ducked ? 0.12 : this.targetVolume,
      now + 0.4
    );
  }

  setFallbackMood(paletteName = 'night', opts = {}) {
    this.moodName = paletteName;
    this.waltzTranspose = PALETTE_TRANSPOSE[paletteName] ?? 0;
    this.waltzTempo = opts.tempo ?? (paletteName === 'wedding' ? 80 : 92);
    if (opts.seedKey) {
      this.waltzRng = mulberry32(hashSeed(String(opts.seedKey)));
    }
  }

  async play(relPath) {
    if (!relPath || !this.vault.has(relPath)) {
      this.playAmbientFallback();
      return;
    }
    if (this.currentName === relPath) return;
    this.unlock();

    let buf = this.tracks.get(relPath);
    if (!buf) {
      try {
        const { buffer } = await this.vault.getBuffer(relPath);
        buf = await this.ctx.decodeAudioData(buffer.slice(0));
        this.tracks.set(relPath, buf);
      } catch (e) {
        console.warn('Audio decode failed:', relPath, e);
        this.playAmbientFallback();
        return;
      }
    }

    // Fade out generative waltz smoothly when a real track starts
    this.stopFallback(1.5);

    const now = this.ctx.currentTime;
    if (this.currentGain) {
      const oldGain = this.currentGain;
      const oldSrc = this.currentSource;
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.setValueAtTime(oldGain.gain.value, now);
      oldGain.gain.linearRampToValueAtTime(0, now + 1.8);
      setTimeout(() => {
        try { oldSrc.stop(); } catch {}
      }, 2000);
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 1.8);
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start(0);

    this.currentName = relPath;
    this.currentSource = src;
    this.currentGain = gain;
  }

  playAmbientFallback() {
    this.unlock();
    if (this.waltzActive) {
      // Ensure bus is audible if previously faded down
      if (this.synthBus && this.ctx) {
        const now = this.ctx.currentTime;
        this.synthBus.gain.cancelScheduledValues(now);
        this.synthBus.gain.linearRampToValueAtTime(0.9, now + 0.6);
      }
      return;
    }
    this.waltzActive = true;
    this.nextBeatTime = this.ctx.currentTime + 0.08;
    this.beatIndex = 0;
    this.barMelodyQueue = [];
    if (this.synthBus) {
      const now = this.ctx.currentTime;
      this.synthBus.gain.cancelScheduledValues(now);
      this.synthBus.gain.setValueAtTime(0.001, now);
      this.synthBus.gain.linearRampToValueAtTime(0.9, now + 0.8);
    }
    this.waltzTimer = setInterval(() => this._scheduler(), 25);
  }

  stopFallback(fadeSec = 1.5) {
    if (!this.waltzActive) return;
    this.waltzActive = false;
    if (this.waltzTimer) {
      clearInterval(this.waltzTimer);
      this.waltzTimer = null;
    }
    if (this.synthBus && this.ctx) {
      const now = this.ctx.currentTime;
      this.synthBus.gain.cancelScheduledValues(now);
      this.synthBus.gain.setValueAtTime(this.synthBus.gain.value, now);
      this.synthBus.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    }
  }

  _scheduler() {
    if (!this.ctx || !this.waltzActive) return;
    if (this.ctx.state !== 'running') {
      this.nextBeatTime = this.ctx.currentTime + 0.08;
      return;
    }
    const lookahead = 0.12;
    while (this.nextBeatTime < this.ctx.currentTime + lookahead) {
      this._scheduleBeat(this.beatIndex, this.nextBeatTime);
      const secPerBeat = 60 / this.waltzTempo;
      this.nextBeatTime += secPerBeat;
      this.beatIndex++;
    }
  }

  _planBarMelody(chord) {
    const pattern = RHYTHMS[Math.floor(this.waltzRng() * RHYTHMS.length)];
    const events = [];
    let beatCursor = 0;
    for (const durBeats of pattern) {
      if (this.waltzRng() < 0.15) {
        // Rest
        beatCursor += durBeats;
        continue;
      }
      // Random walk within pentatonic scale biased toward chord tones
      const step = Math.floor(this.waltzRng() * 3) - 1;
      this.melodyPitchIdx = Math.max(0, Math.min(PENTATONIC.length - 1, this.melodyPitchIdx + step));
      let note = PENTATONIC[this.melodyPitchIdx];
      // 45% nudge to nearest chord tone in octave 5
      if (this.waltzRng() < 0.45) {
        const ct = chord.notes[Math.floor(this.waltzRng() * chord.notes.length)] + 12;
        note = ct;
      }
      events.push({ beatOffset: beatCursor, durBeats, midi: note });
      beatCursor += durBeats;
    }
    this.barMelodyQueue = events;
  }

  _scheduleBeat(beatIdx, time) {
    const barIdx = Math.floor(beatIdx / 3) % PROGRESSION.length;
    const beatInBar = beatIdx % 3;
    const chord = PROGRESSION[barIdx];
    const secPerBeat = 60 / this.waltzTempo;
    const tr = this.waltzTranspose;

    if (beatInBar === 0) {
      this._playBass(midiToFreq(chord.root + tr), time, 0.52);
      this._planBarMelody(chord);
    } else {
      this._playAccordionStab(
        chord.notes.map((n) => midiToFreq(n + tr)),
        time,
        0.22
      );
    }

    // Melody events starting on this beat
    for (const ev of this.barMelodyQueue) {
      if (ev.beatOffset === beatInBar) {
        const freq = midiToFreq(ev.midi + tr);
        this._playMelody(freq, time, ev.durBeats * secPerBeat * 0.92);
        // Glockenspiel sparkle (12% of beats)
        if (this.waltzRng() < 0.12) {
          this._playGlock(freq * 2, time, 0.6);
        }
      }
    }
  }

  _playBass(freq, time, dur) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.16, time + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(g);
    g.connect(this.synthBus);
    osc.start(time);
    osc.stop(time + dur + 0.04);
  }

  _playAccordionStab(freqs, time, dur) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, time);
    filter.Q.value = 1.2;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.035, time + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    filter.connect(env);
    env.connect(this.synthBus);

    for (const freq of freqs) {
      for (const cents of [-7, 7]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, time);
        osc.detune.setValueAtTime(cents, time);
        osc.connect(filter);
        osc.start(time);
        osc.stop(time + dur + 0.04);
      }
    }
  }

  _playMelody(freq, time, dur) {
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const g = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.5, time);
    lfoGain.gain.setValueAtTime(freq * 0.0029, time); // ~±5 cents vibrato
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.07, time + 0.045);
    g.gain.setValueAtTime(0.058, time + Math.min(dur * 0.55, 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(0.18, dur));

    osc.connect(g);
    g.connect(this.synthBus);

    lfo.start(time);
    osc.start(time);
    const stopAt = time + Math.max(0.22, dur + 0.05);
    lfo.stop(stopAt);
    osc.stop(stopAt);
  }

  _playGlock(freq, time, dur) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.03, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(g);
    g.connect(this.synthBus);
    osc.start(time);
    osc.stop(time + dur + 0.04);
  }

  playChime(freq = 587.33) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.9);
  }

  playTick() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.04);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }
}
