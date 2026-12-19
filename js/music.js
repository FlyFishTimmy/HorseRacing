// Music and sound effects, synthesized with Web Audio (no audio files).
//
//   Music.play('lobby' | 'race' | 'suspense' | 'anthem' | null)  switch song
//   Music.setIntensity(0 | 1)   race song speeds up and adds hats in the final stretch
//   Music.setSlowmo(on)         muffled, slower and lower while the camera is in slow-mo
//   Music.duck(on)              quieter while the commentator talks
//   Music.sting(kind)           one-shot: boom, fanfare, sad, coins, beep, go
//
// Songs are written as text below. Melody tokens are one `unit` of 16th steps each:
// a note (C5, F#4, Bb3), '-' to hold the previous note, '.' for a rest.
// chords: one chord per bar (or 'Dm/G' to split a bar). bass/stabs/drum patterns
// are 16 steps per bar and repeat every bar: bass r=root f=fifth o=octave up.

const SONGS = {
  // Honky-tonk saloon shuffle for the lobby, betting and results.
  lobby: {
    bpm: 112, swing: 0.18, bars: 8, unit: 2, lead: 'piano', gain: 0.9,
    melody: `
      E5 - G5 - E5 D5 C5 -   A4 - C5 - E5 - D5 -   C5 - F5 - A5 G5 F5 -   D5 - G5 - B4 - . .
      E5 - G5 - C6 - B5 A5   A5 - E5 - C5 - E5 -   D5 F5 A5 - G5 F5 E5 D5   C5 - - - . . G4 -`,
    chords: 'C Am F G C Am Dm/G C',
    bass: 'r.......f.......',
    stabs: '....x.......x...',
    kick: 'x.......x.......',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
  },
  // The race: a driving galop with clip-clop hooves.
  race: {
    bpm: 150, swing: 0, bars: 8, unit: 2, lead: 'brass', gain: 0.85,
    melody: `
      A4 - C5 E5 A5 - G5 E5   A5 G5 E5 C5 D5 E5 C5 A4   F5 - A5 F5 C6 - A5 F5   G5 - B5 G5 D6 - B5 G5
      A5 - E5 - A5 - C6 B5   A5 G5 F5 E5 F5 G5 A5 -   G#5 - B5 - E6 - D6 B5   G#5 E5 B4 G#4 E4 - . .`,
    chords: 'Am Am F G Am F E E',
    bass: 'r.o.r.o.r.o.r.o.',
    stabs: '..x...x...x...x.',
    kick: 'x.......x.......',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.x.',
    clop: 'x.xx..x.x.xx..x.',
    // Final stretch: faster, busier.
    intense: { bpm: 168, hat: 'xxxxxxxxxxxxxxxx', kick: 'x...x...x...x...' },
  },
  // Tense pulse: before the gates open, and while players pick targets.
  suspense: {
    bpm: 116, swing: 0, bars: 2, unit: 4, lead: 'pluck', gain: 0.8,
    melody: `E5 . . D#5   E5 . G5 F#5`,
    chords: 'Em Em',
    bass: 'r.r.r.r.r.r.r.r.',
    stabs: 'x...............',
    kick: 'x.......x.......',
    snare: '................',
    hat: '..x...x...x...x.',
  },
  // Grand Prix final: slow and triumphant.
  anthem: {
    bpm: 88, swing: 0, bars: 8, unit: 2, lead: 'brass', gain: 0.95,
    melody: `
      G4 - C5 - E5 - G5 -   A5 - G5 - F5 - E5 -   D5 - E5 - F5 - D5 -   G5 - - - - - . .
      G4 - C5 - E5 - G5 -   C6 - B5 - A5 - G5 -   F5 - A5 - G5 - B4 -   C5 - - - - - - -`,
    chords: 'C F Dm G C F Dm/G C',
    bass: 'r.......f.......',
    stabs: 'x...x...x...x...',
    timp: 'x.......x.......',
    kick: '................',
    snare: '................',
    hat: '................',
  },
};

const NOTE_INDEX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function noteFreq(name) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) return null;
  const semi = NOTE_INDEX[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
  return 440 * 2 ** ((semi - 69) / 12);
}

// Chord name -> semitone offsets from its root, plus the root's index.
function chordNotes(name) {
  const m = /^([A-G][#b]?)(m7|m|7|maj7)?$/.exec(name);
  if (!m) return null;
  const root = NOTE_INDEX[m[1][0]] + (m[1][1] === '#' ? 1 : m[1][1] === 'b' ? -1 : 0);
  const shape = { m: [0, 3, 7], m7: [0, 3, 7, 10], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11] }[m[2]] || [0, 4, 7];
  return { root, shape };
}
const midiFreq = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Turns a song's text into per-step event lists.
function compileSong(song, overrides = {}) {
  const s = { ...song, ...overrides };
  const steps = s.bars * 16;
  const ev = Array.from({ length: steps }, () => []);
  // Melody
  const tokens = s.melody.trim().split(/\s+/);
  let last = null;
  tokens.forEach((tok, k) => {
    const at = k * s.unit;
    if (at >= steps) return;
    if (tok === '-' && last) last.len += s.unit;
    else if (tok === '.') last = null;
    else {
      const f = noteFreq(tok);
      if (f) { last = { inst: s.lead, freq: f, len: s.unit }; ev[at].push(last); }
    }
  });
  // Chords: one per bar, 'A/B' splits the bar in half.
  const chordAt = [];
  s.chords.trim().split(/\s+/).forEach((bar, b) => {
    const parts = bar.split('/');
    parts.forEach((c, k) => {
      const start = b * 16 + (k * 16) / parts.length;
      for (let i = 0; i < 16 / parts.length; i++) chordAt[start + i] = chordNotes(c);
    });
  });
  const pat = (p, i) => p && p[i % 16];
  for (let i = 0; i < steps; i++) {
    const ch = chordAt[i];
    if (!ch) continue;
    const b = pat(s.bass, i);
    if (b && b !== '.') {
      const off = b === 'f' ? 7 : b === 'o' ? 12 : 0;
      ev[i].push({ inst: 'bass', freq: midiFreq(36 + ch.root + off), len: 2 });
    }
    if (pat(s.stabs, i) === 'x') ev[i].push({ inst: 'stab', freqs: ch.shape.map((o) => midiFreq(60 + ch.root + o)), len: 2 });
    if (pat(s.timp, i) === 'x') ev[i].push({ inst: 'timp', freq: midiFreq(36 + ch.root), len: 8 });
    for (const d of ['kick', 'snare', 'hat', 'clop']) {
      if (pat(s[d], i) === 'x') ev[i].push({ inst: d, alt: (i >> 1) % 2 });
    }
  }
  return { bpm: s.bpm, swing: s.swing || 0, steps, ev, gain: s.gain ?? 1 };
}

const Music = {
  supported: typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext),
  enabled: true,
  ctx: null,
  want: null,          // song name the game wants playing
  song: null,          // compiled song
  songName: null,
  intensity: 0,
  step: 0,
  nextTime: 0,
  timer: null,
  tempoMul: 1,
  pitchMul: 1,
  ducked: false,

  init() {
    try { this.enabled = localStorage.getItem('derby-music') !== 'off'; } catch { /* ignore */ }
    if (!this.supported) return;
    // Browsers only allow audio after a user gesture.
    const start = () => this.start();
    window.addEventListener('pointerdown', start);
    window.addEventListener('keydown', start);
    // Silent whenever the page isn't the focused window (another tab, app or window).
    const check = () => this.applyFocus();
    window.addEventListener('focus', check);
    window.addEventListener('blur', check);
    document.addEventListener('visibilitychange', check);
  },

  focused() {
    return document.visibilityState !== 'hidden' && document.hasFocus();
  },

  // Pauses all audio (music and effects) while unfocused; picks up where it left off.
  applyFocus() {
    if (!this.ctx) return;
    if (this.focused()) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } else if (this.ctx.state === 'running') {
      this.ctx.suspend();
    }
  },

  start() {
    if (!this.supported) return;
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = (this.ctx = new Ctx());
      this.master = ctx.createGain();
      this.master.gain.value = this.enabled ? 0.55 : 0;
      const comp = ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(ctx.destination);
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.5;
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 18000;
      this.musicBus.connect(this.filter).connect(this.master);
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 0.7;
      this.sfxBus.connect(this.master);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    this.applyFocus();
    if (!this.timer) this.timer = setInterval(() => this.tick(), 25);
    if (this.want !== this.songName) this.switchTo(this.want);
  },

  setEnabled(on) {
    this.enabled = on;
    try { localStorage.setItem('derby-music', on ? 'on' : 'off'); } catch { /* ignore */ }
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.1);
  },

  play(name) {
    this.want = name;
    if (this.ctx && name !== this.songName) this.switchTo(name);
  },

  switchTo(name) {
    this.songName = name;
    this.song = name ? compileSong(SONGS[name], this.intensity && SONGS[name].intense ? SONGS[name].intense : {}) : null;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.06;
  },

  setIntensity(level) {
    if (this.intensity === level) return;
    this.intensity = level;
    if (this.ctx && this.songName === 'race') {
      // Keep the position in the song, just recompile with the faster settings.
      const step = this.step;
      this.song = compileSong(SONGS.race, level ? SONGS.race.intense : {});
      this.step = step % this.song.steps;
    }
  },

  setSlowmo(on) {
    this.tempoMul = on ? 0.6 : 1;
    this.pitchMul = on ? 0.84 : 1;
    if (this.ctx) this.filter.frequency.setTargetAtTime(on ? 700 : 18000, this.ctx.currentTime, 0.15);
  },

  duck(on) {
    if (this.ducked === on) return;
    this.ducked = on;
    if (this.ctx) this.musicBus.gain.setTargetAtTime(on ? 0.2 : 0.5, this.ctx.currentTime, 0.2);
  },

  // Scheduler: queues notes a little ahead of the audio clock.
  tick() {
    const ctx = this.ctx;
    if (!ctx || !this.song) return;
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.02;   // tab was asleep
    while (this.nextTime < ctx.currentTime + 0.12) {
      const s = this.song;
      const base = 60 / (s.bpm * this.tempoMul) / 4;
      const dur = base * (this.step % 2 ? 1 - s.swing : 1 + s.swing);
      for (const e of s.ev[this.step]) this.voice(e, this.nextTime, base, s.gain);
      this.nextTime += dur;
      this.step = (this.step + 1) % s.steps;
    }
  },

  // ---------- Instruments ----------
  env(t, peak, attack, hold, release, dest = this.musicBus) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    g.connect(dest);
    return g;
  },

  osc(type, freq, t, stop, dest, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.detune.value = detune;
    o.connect(dest);
    o.start(t);
    o.stop(stop);
    return o;
  },

  noiseHit(t, { gain, decay, type, freq, q = 1, dest = this.musicBus }) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.env(t, gain, 0.002, 0, decay, dest);
    src.connect(f).connect(g);
    src.start(t, Math.random() * 0.5);
    src.stop(t + decay + 0.05);
  },

  voice(e, t, stepLen, songGain) {
    const p = this.pitchMul;
    const len = (e.len || 1) * stepLen;
    switch (e.inst) {
      case 'piano': {
        const g = this.env(t, 0.11 * songGain, 0.005, 0.02, Math.min(0.9, len + 0.3));
        this.osc('triangle', e.freq * p, t, t + len + 0.4, g);
        this.osc('sine', e.freq * 2 * p, t, t + len + 0.2, this.env(t, 0.025 * songGain, 0.003, 0, 0.25));
        break;
      }
      case 'brass': {
        const f = this.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(900, t);
        f.frequency.linearRampToValueAtTime(2600, t + 0.06);
        f.connect(this.env(t, 0.075 * songGain, 0.02, Math.max(0, len - 0.06), 0.08));
        this.osc('sawtooth', e.freq * p, t, t + len + 0.12, f);
        this.osc('sawtooth', e.freq * p, t, t + len + 0.12, f, 8);
        break;
      }
      case 'pluck': {
        const g = this.env(t, 0.09 * songGain, 0.003, 0, 0.35);
        this.osc('square', e.freq * p, t, t + 0.4, g);
        break;
      }
      case 'bass': {
        const f = this.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 500;
        f.connect(this.env(t, 0.16 * songGain, 0.005, len * 0.5, 0.12));
        this.osc('sawtooth', e.freq * p, t, t + len + 0.15, f);
        break;
      }
      case 'stab':
        for (const fr of e.freqs) this.osc('triangle', fr * p, t, t + 0.25, this.env(t, 0.04 * songGain, 0.004, 0.04, 0.14));
        break;
      case 'timp': {
        const o = this.osc('sine', e.freq * 2 * p, t, t + 1.2, this.env(t, 0.3 * songGain, 0.005, 0, 1.0));
        o.frequency.exponentialRampToValueAtTime(e.freq * 1.9 * p, t + 0.3);
        this.noiseHit(t, { gain: 0.05, decay: 0.15, type: 'lowpass', freq: 400 });
        break;
      }
      case 'kick': {
        const o = this.osc('sine', 150 * p, t, t + 0.25, this.env(t, 0.5 * songGain, 0.002, 0, 0.2));
        o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
        break;
      }
      case 'snare':
        this.noiseHit(t, { gain: 0.22 * songGain, decay: 0.13, type: 'bandpass', freq: 1800, q: 0.7 });
        this.osc('triangle', 190 * p, t, t + 0.08, this.env(t, 0.08 * songGain, 0.002, 0, 0.07));
        break;
      case 'hat':
        this.noiseHit(t, { gain: 0.06 * songGain, decay: 0.04, type: 'highpass', freq: 7500 });
        break;
      case 'clop': {
        // Woodblock-ish hoof: alternating clip and clop.
        const fr = (e.alt ? 760 : 1020) * p;
        const o = this.osc('sine', fr, t, t + 0.08, this.env(t, 0.22 * songGain, 0.001, 0, 0.05));
        o.frequency.exponentialRampToValueAtTime(fr * 0.7, t + 0.05);
        break;
      }
    }
  },

  // ---------- One-shot effects ----------
  sting(kind) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + 0.01;
    const sfx = this.sfxBus;
    const note = (type, freq, at, len, gain, dest = sfx) =>
      this.osc(type, freq, at, at + len + 0.1, this.env(at, gain, 0.01, len * 0.6, len * 0.4 + 0.05, dest));
    switch (kind) {
      case 'boom': {   // breaking news hit: low drop, crash, minor stab
        const o = note('sine', 110, t, 0.9, 0.6);
        o.frequency.exponentialRampToValueAtTime(35, t + 0.8);
        this.noiseHit(t, { gain: 0.35, decay: 0.9, type: 'highpass', freq: 3000, dest: sfx });
        for (const m of [57, 60, 64, 69]) note('sawtooth', midiFreq(m), t, 0.35, 0.05);
        break;
      }
      case 'fanfare':  // winner: bright brass arpeggio
        [60, 64, 67, 72, 67, 72].forEach((m, i) => {
          const at = t + i * 0.11;
          const len = i === 5 ? 0.7 : 0.1;
          note('sawtooth', midiFreq(m), at, len, 0.07);
          note('sawtooth', midiFreq(m + 12), at, len, 0.03);
        });
        this.noiseHit(t + 0.55, { gain: 0.25, decay: 1.0, type: 'highpass', freq: 4000, dest: sfx });
        break;
      case 'sad': {    // wah wah wah waaah
        [67, 66, 65, 64].forEach((m, i) => {
          const at = t + i * 0.42;
          const len = i === 3 ? 1.1 : 0.34;
          const o = note('sawtooth', midiFreq(m - 12), at, len, 0.09);
          if (i === 3) {
            const lfo = this.ctx.createOscillator();
            const depth = this.ctx.createGain();
            lfo.frequency.value = 6;
            depth.gain.value = 6;
            lfo.connect(depth).connect(o.frequency);
            lfo.start(at);
            lfo.stop(at + len + 0.1);
          }
        });
        break;
      }
      case 'coins':    // slots win: bright plinks
        for (let i = 0; i < 8; i++) note('square', midiFreq(84 + [0, 4, 7, 12][i % 4]), t + i * 0.07, 0.08, 0.05);
        break;
      case 'beep':     // countdown number
        note('square', 660, t, 0.12, 0.08);
        break;
      case 'go':
        note('square', 1320, t, 0.35, 0.09);
        note('square', 660, t, 0.35, 0.05);
        break;
    }
  },
};
