// Canvas track renderer: side-scrolling camera that follows the leader,
// crowd in the stands, dust, galloping horses. Reads Race state, never changes it.

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const DISPLAY_FONT = '"Luckiest Guy","Impact",sans-serif';

// Track theme: 'christmas' (snow, candy canes, lights, reindeer) or 'classic'.
// Add ?theme=classic to the URL for the old dirt track.
const TRACK_THEME = (() => {
  try { return new URLSearchParams(location.search).get('theme') || 'christmas'; } catch { return 'christmas'; }
})();
const XMAS = TRACK_THEME === 'christmas';

// Knock-out poses that animate the horse off the track (they skip the grey-out).
const EXIT_POSES = new Set(['carried', 'sink', 'twister', 'yanked', 'balloon']);

class TrackRenderer {
  constructor(canvas, horses) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.horses = horses;

    // Layout (logical px).
    this.STANDS = 96;
    this.RAIL = 16;
    this.LANE = 46;
    this.INFIELD = 28;
    this.H = this.STANDS + this.RAIL * 2 + this.LANE * horses.length + this.INFIELD;

    this.startX = 150;
    this.trackLen = 8000;

    this.buildCrowd();
    this.dirtPattern = this.ctx.createPattern(this.makeDirt(), 'repeat');
    this.reset();
  }

  // Called again once the display font has loaded, so the banner uses it.
  buildCrowd() {
    this.crowdPatterns = [0, 1].map((f) => this.ctx.createPattern(this.makeCrowd(f), 'repeat-x'));
  }

  get finishX() { return this.startX + this.trackLen; }
  worldX(pos) { return this.startX + pos * this.trackLen; }
  laneMid(i) { return this.STANDS + this.RAIL + i * this.LANE + this.LANE / 2; }

  reset() {
    this.camX = 0;
    this.zoom = 1;
    this.focusX = null;  // world-ish screen point the zoom centres on
    this.focusY = null;
    this.time = 0;
    this.particles = [];
    this.fx = {};
    for (const h of this.horses) this.fx[h.id] = { phase: Math.random() * 6, spawn: 0 };
  }

  resize() {
    const cssW = this.canvas.parentElement.clientWidth;
    const scale = Math.min(1, cssW / 820);
    const dpr = window.devicePixelRatio || 1;
    this.W = cssW / scale;
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = this.H * scale + 'px';
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(this.H * scale * dpr);
    this.pxScale = scale * dpr;
  }

  // Where a horse's nose is in world space (finished horses coast past the line).
  displayX(h, race) {
    const s = race.state[h.id];
    const w = s.warp;
    let pos = s.position;
    if (w && race.time < w.start + w.dur) {
      const p = clamp01((race.time - w.start) / w.dur);
      const q = w.style === 'wormhole' ? clamp01((p - 0.35) / 0.3) : p;
      pos = lerp(w.from, w.to, q * q * (3 - 2 * q));
    }
    let x = this.worldX(pos);
    if (s.finished && !(s.out && s.out.reason === 'dq')) x += 150 * (1 - Math.exp(-(race.time - s.finishTime) * 1.3));
    else if (s.finished) x += 60 * (1 - Math.exp(-(race.time - s.finishTime) * 1.3));
    return x;
  }

  // dt: real seconds since last frame; dtRace: race seconds (smaller in slow-mo).
  // focus: { horseId, zoom } to zoom in on a horse, or null.
  draw(race, dt, dtRace = dt, focus = null) {
    const ctx = this.ctx;
    this.time += dt;
    if (this.focusX === null) { this.focusX = this.W / 2; this.focusY = this.H / 2; }

    // Camera: follow the focused horse, otherwise the leader.
    const fi = focus ? this.horses.findIndex((h) => h.id === focus.horseId) : -1;
    let target;
    if (fi >= 0) {
      target = this.displayX(this.horses[fi], race) - 24 - this.W / 2;
    } else {
      let lead = 0;
      for (const h of this.horses) {
        const s = race.state[h.id];
        if (!s.out || s.finished) lead = Math.max(lead, this.displayX(h, race));
      }
      target = lead - this.W * 0.62;
    }
    target = Math.max(0, Math.min(target, this.finishX + 260 - this.W));
    this.camX += (target - this.camX) * Math.min(1, dt * (fi >= 0 ? 5 : 3));

    // Zoom eases in and out; the view centre is kept inside the canvas.
    this.zoom += ((focus ? focus.zoom : 1) - this.zoom) * Math.min(1, dt * 4);
    if (Math.abs(this.zoom - 1) < 0.002) this.zoom = 1;
    const fx = fi >= 0 ? this.displayX(this.horses[fi], race) - 24 - this.camX : this.W / 2;
    const fy = fi >= 0 ? this.laneMid(fi) : this.H / 2;
    this.focusX += (fx - this.focusX) * Math.min(1, dt * 6);
    this.focusY += (fy - this.focusY) * Math.min(1, dt * 6);
    const hw = this.W / (2 * this.zoom), hh = this.H / (2 * this.zoom);
    const cx = Math.max(hw, Math.min(this.W - hw, this.focusX));
    const cy = Math.max(hh, Math.min(this.H - hh, this.focusY));

    ctx.setTransform(this.pxScale, 0, 0, this.pxScale, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    ctx.save();
    if (race.time < race.shakeUntil) ctx.translate(Math.random() * 12 - 6, Math.random() * 8 - 4);
    ctx.translate(this.W / 2, this.H / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-cx, -cy);

    this.drawStands();
    this.drawTrack();
    this.drawMarkers();
    this.drawGate(race);
    this.drawFinish();
    this.drawDecals(race);
    this.updateParticles(race, dtRace);
    this.drawParticles();
    this.drawWeatherUnder(race);
    this.drawHorses(race, dtRace);
    this.drawAnims(race);
    ctx.restore();

    this.drawWeather(race);
    if (this.zoom < 1.05) this.drawOffscreen(race);
  }

  drawDecals(race) {
    for (const d of race.decals) {
      const x = this.worldX(d.position) - this.camX - 30;
      if (x < -30 || x > this.W + 30) continue;
      emoji(this.ctx, d.emoji, x, this.laneMid(d.lane) + 13, 18);
    }
  }

  drawAnims(race) {
    for (const a of race.anims) {
      const def = ANIMS[a.kind];
      const t = race.time - a.time;
      if (!def || t < 0 || t > def.dur) continue;
      this.ctx.save();
      def.draw(this.ctx, t, a, this, race);
      this.ctx.restore();
    }
  }

  // ---------- Scenery ----------
  makeCrowd(frame) {
    const c = document.createElement('canvas');
    c.width = 312; c.height = this.STANDS;
    const g = c.getContext('2d');
    const rng = seededRng(42);
    const grad = g.createLinearGradient(0, 0, 0, this.STANDS);
    grad.addColorStop(0, XMAS ? '#0f2342' : '#2a1838');
    grad.addColorStop(1, XMAS ? '#1d3b63' : '#43294f');
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);

    // Banner along the top.
    g.fillStyle = XMAS ? '#16612f' : '#b3241d';
    g.fillRect(0, 0, c.width, 18);
    g.fillStyle = '#ffc83d';
    g.font = `13px ${DISPLAY_FONT}`;
    g.textBaseline = 'middle';
    g.fillText(XMAS ? '★ MERRY DERBY DRINKS ★' : '★ DERBY DRINKS ★', 10, 10);
    g.fillText(XMAS ? 'HO HO HOLD MY DRINK' : '★ BET RESPONSIBLY-ISH', XMAS ? 176 : 160, 10);
    if (XMAS) {   // snow piled on the banner edge
      g.fillStyle = '#f4f8ff';
      for (let x = 0; x < c.width; x += 6) g.fillRect(x, 17, 6, 2 + Math.round(rng() * 2));
    }

    const shirts = XMAS
      ? ['#c0392b', '#e74c3c', '#1e8449', '#27ae60', '#a93226', '#f1c40f', '#c0392b', '#1e8449', '#196f3d']
      : ['#e74c3c', '#f1c40f', '#3498db', '#ecf0f1', '#2ecc71', '#e67e22', '#9b59b6', '#1abc9c', '#fd79a8'];
    const skins = ['#f5cba7', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
    for (let row = 0; row < 4; row++) {
      const y = 32 + row * 17;
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(0, y + 9, c.width, 3);
      for (let x = 4 + (row % 2) * 6; x < c.width - 4; x += 12) {
        const jitter = rng() * 3;
        const cheer = rng() < 0.45;
        const shirt = shirts[Math.floor(rng() * shirts.length)];
        const skin = skins[Math.floor(rng() * skins.length)];
        const yy = y - (frame === 1 && cheer ? 4 : 0);
        g.fillStyle = shirt;
        g.fillRect(x + jitter - 4, yy + 1, 9, 9);
        if (frame === 1 && cheer) g.fillRect(x + jitter - 6, yy - 6, 2, 7), g.fillRect(x + jitter + 5, yy - 6, 2, 7);
        g.fillStyle = skin;
        g.beginPath();
        g.arc(x + jitter, yy - 2, 3.6, 0, Math.PI * 2);
        g.fill();
        if (XMAS && rng() < 0.45) {   // Santa hat
          const hx = x + jitter;
          g.fillStyle = '#d42a20';
          g.beginPath();
          g.moveTo(hx - 4, yy - 4);
          g.lineTo(hx + 4, yy - 4);
          g.lineTo(hx + 3, yy - 10);
          g.closePath();
          g.fill();
          g.fillStyle = '#fff';
          g.fillRect(hx - 4.5, yy - 5, 9, 2);
          g.beginPath();
          g.arc(hx + 3.2, yy - 10, 1.5, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    return c;
  }

  makeDirt() {
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = XMAS ? '#e8eff8' : '#c08552';
    g.fillRect(0, 0, 160, 160);
    const specks = XMAS
      ? ['#ffffff', '#d7e2f0', '#f5f9ff', '#c9d7ea', '#dfe8f4']
      : ['#a96f3e', '#d49a64', '#b57a47', '#dcae7c', '#9c6538'];
    for (let i = 0; i < 1100; i++) {
      g.fillStyle = specks[i % specks.length];
      const s = 1 + Math.random() * 2;
      g.fillRect(Math.random() * 160, Math.random() * 160, s, s);
    }
    return c;
  }

  drawStands() {
    const ctx = this.ctx;
    const pat = this.crowdPatterns[Math.floor(this.time * 4) % 2];
    pat.setTransform(new DOMMatrix([1, 0, 0, 1, -this.camX * 0.5, 0]));
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, this.W, this.STANDS);
    ctx.fillStyle = XMAS ? '#0b1730' : '#1b0f24';
    ctx.fillRect(0, this.STANDS - 6, this.W, 6);
    if (XMAS) this.drawLights(this.STANDS - 13);
  }

  // A drooping string of blinking Christmas lights across the screen (world-anchored).
  drawLights(y) {
    const ctx = this.ctx;
    const gap = 52, sag = 6;
    const colors = ['#ff3b30', '#ffd60a', '#34c759', '#0a84ff', '#ff9f0a'];
    const first = Math.floor(this.camX / gap) - 1;
    ctx.strokeStyle = '#123018';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let k = first; k * gap < this.camX + this.W + gap; k++) {
      const x0 = k * gap - this.camX;
      ctx.moveTo(x0, y);
      ctx.quadraticCurveTo(x0 + gap / 2, y + sag * 2, x0 + gap, y);
    }
    ctx.stroke();
    for (let k = first; k * gap < this.camX + this.W + gap; k++) {
      for (const f of [0.3, 0.7]) {
        const x = k * gap + f * gap - this.camX;
        const yy = y + sag * 2 * 2 * f * (1 - f) * 2 * 0.5 + 3;
        const idx = (k * 2 + (f > 0.5 ? 1 : 0)) & 0xffff;
        const on = Math.floor(this.time * 2 + idx * 0.37) % 3 !== 0;
        const col = colors[idx % colors.length];
        if (on) {
          ctx.fillStyle = col + '55';
          ctx.beginPath();
          ctx.arc(x, yy, 8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = on ? col : '#3a3a3a';
        ctx.beginPath();
        ctx.ellipse(x, yy, 3.4, 4.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawRail(y) {
    const ctx = this.ctx;
    if (XMAS) return this.drawCandyRail(y);
    ctx.fillStyle = '#2e7d3b';
    ctx.fillRect(0, y, this.W, this.RAIL);
    ctx.fillStyle = '#f4f1e8';
    const step = 60;
    for (let wx = Math.floor(this.camX / step) * step; wx < this.camX + this.W + step; wx += step) {
      ctx.fillRect(wx - this.camX, y + 3, 3, this.RAIL - 4);
    }
    ctx.fillRect(0, y + 3, this.W, 3);
  }

  // Garland hedge with candy-cane posts and a red-and-white striped top rail.
  drawCandyRail(y) {
    const ctx = this.ctx;
    ctx.fillStyle = '#1d5e30';
    ctx.fillRect(0, y, this.W, this.RAIL);
    ctx.fillStyle = '#2a7a40';
    for (let wx = Math.floor(this.camX / 10) * 10; wx < this.camX + this.W + 10; wx += 10) {
      ctx.beginPath();
      ctx.arc(wx - this.camX, y + this.RAIL - 3, 5, Math.PI, 0);
      ctx.fill();
    }
    const step = 60;
    for (let wx = Math.floor(this.camX / step) * step; wx < this.camX + this.W + step; wx += step) {
      const x = wx - this.camX;
      ctx.fillStyle = '#fff';
      ctx.fillRect(x, y + 3, 4, this.RAIL - 4);
      ctx.fillStyle = '#d42a20';
      for (let sy = y + 4; sy < y + this.RAIL - 2; sy += 4) ctx.fillRect(x, sy, 4, 2);
      ctx.fillStyle = (wx / step) % 3 === 0 ? '#ffd60a' : '#d42a20';   // ornaments
      ctx.beginPath();
      ctx.arc(x + 30, y + 10, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    const seg = 10;
    for (let wx = Math.floor(this.camX / seg) * seg; wx < this.camX + this.W + seg; wx += seg) {
      ctx.fillStyle = (wx / seg) % 2 ? '#d42a20' : '#fff';
      ctx.fillRect(wx - this.camX, y + 2, seg, 4);
    }
  }

  drawTrack() {
    const ctx = this.ctx;
    const top = this.STANDS + this.RAIL;
    const h = this.LANE * this.horses.length;

    this.drawRail(this.STANDS);
    this.dirtPattern.setTransform(new DOMMatrix([1, 0, 0, 1, -this.camX, 0]));
    ctx.fillStyle = this.dirtPattern;
    ctx.fillRect(0, top, this.W, h);

    const shade = ctx.createLinearGradient(0, top, 0, top + h);
    shade.addColorStop(0, 'rgba(0,0,0,0.22)');
    shade.addColorStop(0.15, 'rgba(0,0,0,0)');
    shade.addColorStop(0.85, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, top, this.W, h);

    ctx.fillStyle = XMAS ? 'rgba(110,140,185,0.22)' : 'rgba(255,255,255,0.13)';
    for (let i = 1; i < this.horses.length; i++) ctx.fillRect(0, top + i * this.LANE, this.W, 1);

    this.drawRail(top + h);

    // Infield grass with mowing stripes.
    const iy = top + h + this.RAIL;
    const stripe = 80;
    for (let wx = Math.floor(this.camX / stripe) * stripe; wx < this.camX + this.W; wx += stripe) {
      ctx.fillStyle = XMAS ? ((wx / stripe) % 2 ? '#f3f7fc' : '#e9f0f8') : ((wx / stripe) % 2 ? '#3b9149' : '#358442');
      ctx.fillRect(wx - this.camX, iy, stripe, this.INFIELD);
    }
    if (XMAS) {   // trees, snowmen and presents in the infield
      const gap = 170, deco = ['🎄', '🎄', '☃️', '🎁', '🎄', '🦌', '🎁', '⛄'];
      for (let k = Math.floor(this.camX / gap) - 1; k * gap < this.camX + this.W + gap; k++) {
        const hsh = Math.abs(Math.sin(k * 12.9898) * 43758.5453) % 1;
        const x = k * gap + hsh * 90 - this.camX;
        emoji(ctx, deco[Math.floor(hsh * 997) % deco.length], x, iy + this.INFIELD / 2 + 1, 22);
      }
    }
  }

  drawMarkers() {
    const ctx = this.ctx;
    for (let k = 1; k < 8; k++) {
      const q = k / 8;
      const x = this.worldX(q) - this.camX;
      if (x < -40 || x > this.W + 40) continue;
      ctx.fillStyle = '#f4f1e8';
      ctx.fillRect(x - 2, this.STANDS - 30, 4, 30 + this.RAIL);
      if (XMAS) {
        ctx.fillStyle = '#d42a20';
        for (let sy = this.STANDS - 28; sy < this.STANDS + this.RAIL; sy += 6) ctx.fillRect(x - 2, sy, 4, 3);
      }
      ctx.fillStyle = XMAS ? '#1d6b35' : '#d6301f';
      ctx.beginPath();
      ctx.arc(x, this.STANDS - 38, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = XMAS ? '#0f4a22' : '#fff';
      ctx.lineWidth = 3;
      ctx.stroke();
      if (XMAS) {   // wreath berries and bow
        ctx.fillStyle = '#ff3b30';
        for (let a = 0; a < 6; a++) {
          ctx.beginPath();
          ctx.arc(x + Math.cos(a + 0.5) * 13, this.STANDS - 38 + Math.sin(a + 0.5) * 13, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#d42a20';
        ctx.beginPath();
        ctx.moveTo(x, this.STANDS - 24);
        ctx.lineTo(x - 7, this.STANDS - 29);
        ctx.lineTo(x - 7, this.STANDS - 19);
        ctx.lineTo(x + 7, this.STANDS - 29);
        ctx.lineTo(x + 7, this.STANDS - 19);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#fff';
      ctx.font = `16px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${8 - k}F`, x, this.STANDS - 36);
    }
  }

  drawGate(race) {
    const ctx = this.ctx;
    const x = this.startX - this.camX;
    if (x < -80) return;
    const top = this.STANDS + this.RAIL;
    const h = this.LANE * this.horses.length;
    ctx.fillStyle = '#5f6f7d';
    ctx.fillRect(x - 64, top - 8, 72, 8);
    ctx.fillRect(x - 64, top + h, 72, 6);
    for (let i = 0; i <= this.horses.length; i++) {
      ctx.fillStyle = '#7c8c99';
      ctx.fillRect(x - 64, top + i * this.LANE - 2, 72, 4);
    }
    if (race.time === 0) {
      // Closed stall doors in each horse's colour.
      this.horses.forEach((hr, i) => {
        ctx.fillStyle = hr.color;
        ctx.fillRect(x + 4, top + i * this.LANE + 3, 6, this.LANE - 6);
        if (XMAS) {   // wrapped like presents
          ctx.fillStyle = '#ffd60a';
          ctx.fillRect(x + 4, this.laneMid(i) - 1.5, 6, 3);
          ctx.beginPath();
          ctx.arc(x + 7, this.laneMid(i) - 4, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#fff';
        ctx.font = `13px ${DISPLAY_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(i + 1, x - 56, this.laneMid(i));
      });
    }
  }

  drawFinish() {
    const ctx = this.ctx;
    const x = this.finishX - this.camX;
    if (x < -60 || x > this.W + 60) return;
    const top = this.STANDS + this.RAIL;
    const h = this.LANE * this.horses.length;
    const sq = 7;
    for (let y = 0; y < h; y += sq) {
      for (let c = 0; c < 2; c++) {
        ctx.fillStyle = ((y / sq + c) % 2) ? (XMAS ? '#c0221a' : '#111') : '#fff';
        ctx.fillRect(x + c * sq, top + y, sq, Math.min(sq, h - y));
      }
    }
    // Finish post and banner.
    ctx.fillStyle = '#f4f1e8';
    ctx.fillRect(x + 5, 20, 4, this.STANDS - 20 + this.RAIL);
    if (XMAS) {
      ctx.fillStyle = '#d42a20';
      for (let sy = 50; sy < this.STANDS + this.RAIL; sy += 7) ctx.fillRect(x + 5, sy, 4, 3);
    }
    ctx.fillStyle = XMAS ? '#16612f' : '#d6301f';
    ctx.fillRect(x - 36, 22, 76, 26);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 36, 22, 76, 26);
    ctx.fillStyle = '#fff';
    ctx.font = `17px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FINISH', x + 2, 37);
    if (XMAS) {
      emoji(ctx, '⭐', x + 7, 14, 18);
      ctx.fillStyle = '#f4f8ff';
      ctx.fillRect(x - 37, 20, 78, 3);
    }
  }

  // ---------- Dust ----------
  updateParticles(race, dt) {
    this.horses.forEach((h, i) => {
      const s = race.state[h.id];
      const fx = this.fx[h.id];
      const coasting = s.finished ? Math.exp(-(race.time - s.finishTime) * 1.5) : 1;
      if (s.out && !s.finished) return;
      fx.spawn += dt * (Math.abs(s.velocity) / RACE_PACE) * 600 * coasting;
      while (fx.spawn >= 1 && this.particles.length < 450) {
        fx.spawn -= 1;
        const life = 0.5 + Math.random() * 0.4;
        this.particles.push({
          x: this.displayX(h, race) - 40 + Math.random() * 8,
          y: this.laneMid(i) + 15 + Math.random() * 4,
          vx: -(20 + Math.random() * 50),
          vy: -(10 + Math.random() * 25),
          r: 2 + Math.random() * 3,
          life, max: life,
        });
      }
      fx.spawn = Math.min(fx.spawn, 3);
    });
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 40 * dt;
      p.r += dt * 5;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  drawParticles() {
    const ctx = this.ctx;
    for (const p of this.particles) {
      ctx.fillStyle = XMAS ? `rgba(245,250,255,${(p.life / p.max) * 0.8})` : `rgba(214,170,120,${(p.life / p.max) * 0.55})`;
      ctx.beginPath();
      ctx.arc(p.x - this.camX, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---------- Horses ----------
  drawHorses(race, dt) {
    const ctx = this.ctx;
    this.horses.forEach((h, i) => {
      const s = race.state[h.id];
      const fx = this.fx[h.id];
      const knocked = s.out && !s.finished;   // DNF / scratched (DQ'd horses did finish)
      const poseMod = s.mods.findLast((m) => m.pose);
      const warping = !s.out && s.warp && race.time < s.warp.start + s.warp.dur;
      const pose = s.out ? s.out.pose : warping ? 'warp' : poseMod?.pose || null;
      const x = this.displayX(h, race) - this.camX; // nose
      const y = this.laneMid(i);
      if (pose === 'hidden') return;
      if (pose === 'gone') {
        if (x > -90 && x < this.W + 90) this.labelPill(x - 60, y, s.out.label, '#b3241d', '#fff');
        return;
      }
      const coasting = s.finished ? Math.exp(-(race.time - s.finishTime) * 1.5) : 1;
      const gait = knocked ? 0 : Math.min(1, (Math.abs(s.velocity) / RACE_PACE) * 14) * coasting;
      const boosted = s.mods.some((m) => m.speedMul > 1.2);

      fx.phase += dt * (2 + gait * 16);
      if (x < -90 || x > this.W + 90) return;

      // Pose → transform
      let bob = -Math.abs(Math.sin(fx.phase)) * (1 + 5 * gait);
      let rot = Math.sin(fx.phase * 2) * 0.05 * gait;
      let dx = 0, size = 1, sy = 1, face = -1, alpha = 1, shadow = true, gray = false, clipGround = false;
      const exiting = knocked && EXIT_POSES.has(pose);
      const outFor = s.out ? race.time - s.out.time : 0;
      const since = (t) => race.time - t;
      switch (pose) {
        case 'wobble': rot = Math.sin(this.time * 8) * 0.3; break;
        case 'sleep': rot = 0.18; bob = 0; break;
        case 'tiltup': rot = -0.35; break;
        case 'flip': face = 1; break;
        case 'shake': dx = Math.random() * 6 - 3; break;
        case 'float': bob = -Math.min(45, since(poseMod.start) * 40) + Math.sin(this.time * 4) * 3; shadow = false; break;
        case 'tiny': size = 0.5; break;
        case 'giant': size = 1.8; break;
        case 'spin': rot = this.time * 14; break;
        case 'fallen': rot = Math.PI / 2; bob = 4; break;
        case 'bounce': bob = -Math.abs(Math.sin(this.time * 6)) * 22; break;
        case 'stand': bob = 0; rot = 0; break;
        case 'carried':
          bob = -outFor * 70;
          alpha = Math.max(0, 1 - outFor / 2.5);
          shadow = false;
          break;
        case 'squashed': sy = 0.28; bob = 14; rot = 0; size = 1.15; break;
        case 'sink':
          bob = sinkDepth(outFor);
          rot = Math.sin(this.time * 22) * 0.1;
          alpha = 1 - clamp01((outFor - 0.9) / 0.3);
          shadow = false;
          clipGround = true;
          break;
        case 'twister':
          bob = -outFor * 150;
          dx = Math.sin(outFor * 7) * 26;
          rot = outFor * 14;
          size = Math.max(0.25, 1 - outFor * 0.4);
          alpha = 1 - outFor / 1.4;
          shadow = false;
          break;
        case 'yanked': {
          const o = yankOffset(this, i, outFor);
          dx = o.dx; bob = o.dy; rot = o.rot; alpha = o.alpha;
          break;
        }
        case 'balloon':
          bob = -outFor * 42 - 6;
          dx = Math.sin(outFor * 2) * 12;
          rot = Math.sin(outFor * 2) * 0.12;
          alpha = 1 - clamp01((outFor - 4) / 1);
          shadow = false;
          break;
        case 'backflip': {
          const p = clamp01(since(poseMod.start) / (poseMod.until - poseMod.start));
          bob = -Math.sin(p * Math.PI) * 62;
          rot = -p * Math.PI * 2;
          break;
        }
        case 'launched': {
          const p = clamp01(since(poseMod.start) / (poseMod.until - poseMod.start));
          bob = -Math.sin(p * Math.PI) * 140;
          rot = p * Math.PI * 2;
          shadow = p < 0.1 || p > 0.9;
          break;
        }
        case 'ball': size = 0.6; bob = 6; rot = since(poseMod.start) * 25; break;
        case 'frozen': bob = 0; rot = 0; gray = true; break;
        case 'webbed': bob = 0; rot = Math.sin(this.time * 12) * 0.05; break;
        case 'warp': {
          const w = s.warp, p = clamp01((race.time - w.start) / w.dur), fwd = w.to >= w.from ? 1 : -1;
          if (w.style === 'wormhole') {
            size = p < 0.35 ? 1 - p / 0.35 : p > 0.65 ? (p - 0.65) / 0.35 : 0;
            rot = (1 - size) * 9 * fwd;
            alpha = size > 0.03 ? 1 : 0;
            shadow = size > 0.4;
          } else if (w.style === 'slide') {
            rot = -0.18 * fwd;
            bob = 0;
            dx = Math.random() * 2 - 1;
          } else {
            const dist = Math.abs(w.to - w.from) * this.trackLen;
            bob = -Math.sin(p * Math.PI) * Math.min(130, 40 + dist * 0.12);
            rot = p * Math.PI * 2 * fwd;
          }
          break;
        }
      }
      if (knocked && !EXIT_POSES.has(pose)) alpha = 0.65;
      if (alpha <= 0) {
        if (exiting) this.labelPill(x - 60, y, s.out.label, '#b3241d', '#fff');
        return;
      }
      const cx = x - 24 + dx;

      ctx.save();
      ctx.globalAlpha = alpha;
      if (clipGround) {
        ctx.beginPath();
        ctx.rect(cx - 120, y - 400, 240, 416);
        ctx.clip();
      }

      if (shadow) {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath();
        ctx.ellipse(cx, y + 17, Math.max(6, (20 + bob) * size), 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // UFO tractor beam
      if (pose === 'float') {
        ctx.fillStyle = 'rgba(140,255,170,0.25)';
        ctx.beginPath();
        ctx.moveTo(cx - 8, y - 70);
        ctx.lineTo(cx + 8, y - 70);
        ctx.lineTo(cx + 30, y + 20);
        ctx.lineTo(cx - 30, y + 20);
        ctx.fill();
      }

      if (pose === 'float') {
        const descend = Math.max(0, 1 - since(poseMod.start) * 4) * 140;
        emoji(ctx, '🛸', cx, y - 76 - descend + Math.sin(this.time * 5) * 3, 46);
      }
      if (pose === 'tiltup') {
        const flick = 1 + Math.sin(this.time * 40) * 0.15;
        emoji(ctx, '🔥', cx - 36, y + 8 + bob, 26 * flick, { rot: -Math.PI / 2 - 0.35 });
      }

      if (boosted) {
        ctx.strokeStyle = 'rgba(255,240,200,0.85)';
        ctx.lineWidth = 2;
        for (let k = -1; k <= 1; k++) {
          const off = (this.time * 300 + k * 40) % 30;
          ctx.beginPath();
          ctx.moveTo(cx - 30 * size - off, y + k * 9);
          ctx.lineTo(cx - 62 * size - off, y + k * 9);
          ctx.stroke();
        }
      }

      // Horse + number cloth, transformed together
      ctx.save();
      ctx.translate(cx, y + bob);
      ctx.rotate(rot);
      ctx.scale(size, size * sy);
      ctx.save();
      ctx.scale(face, 1);
      if (boosted) { ctx.shadowColor = '#ff9d00'; ctx.shadowBlur = 18; }
      if (gray) ctx.filter = 'grayscale(1) brightness(1.1)';
      else if (knocked && !exiting) ctx.filter = 'grayscale(0.7)';
      ctx.font = `42px ${EMOJI_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.sprite || '🏇', 0, 2);
      if (XMAS && !s.sprite) drawReindeerKit(ctx, this.time + i);
      ctx.restore();
      ctx.fillStyle = h.color;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(face * 20, -12, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `12px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(i + 1, face * 20, -11);
      if (pose === 'ball') {
        ctx.globalAlpha *= 0.7;
        const g = ctx.createRadialGradient(-10, -12, 3, 0, 0, 40);
        g.addColorStop(0, '#7f9bff');
        g.addColorStop(1, '#14205a');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 38, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0a0f2e';
        for (const [hx, hy] of [[-8, -18], [6, -20], [-1, -6]]) {
          ctx.beginPath();
          ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      if (pose === 'balloon') drawBalloons(ctx, cx, y + bob - 16, 1, this.time);
      if (pose === 'webbed') drawWeb(ctx, cx, y - 4, 36);

      if (pose === 'carried') {
        ctx.font = `40px ${EMOJI_FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('🦅', cx, y + bob - 34);
      }

      // Status badge above the horse
      const badge = s.out ? s.out.badge : s.mods.findLast((m) => m.badge)?.badge;
      if (badge && !exiting) {
        ctx.font = `20px ${EMOJI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge, cx + 6, y + bob - 28 * Math.max(1, size * 0.9) + Math.sin(this.time * 5) * 2);
      }
      ctx.restore();

      // Labels: finishing place or knock-out reason
      const place = race.finishOrder.indexOf(h);
      if (s.out && !exiting) {
        this.labelPill(x + 4, y, s.out.label, '#b3241d', '#fff');
      } else if (place >= 0) {
        const label = ['1st', '2nd', '3rd'][place] || `${place + 1}th`;
        this.labelPill(x + 4, y, label, place === 0 ? '#ffc83d' : 'rgba(15,20,25,0.85)', place === 0 ? '#3a2500' : '#fff');
      }
    });
  }

  labelPill(x, y, text, bg, fg) {
    const ctx = this.ctx;
    ctx.font = `14px ${DISPLAY_FONT}`;
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = bg;
    roundRect(ctx, x, y - 11, w, 22, 6);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + 1);
  }

  // Time stop: greys out the track and crowd, drawn under the horses so the
  // one horse still moving keeps its colour (frozen horses use the 'frozen' pose).
  drawWeatherUnder(race) {
    const ctx = this.ctx;
    for (const w of race.weather) {
      if (w.type !== 'timestop' || race.time > w.until) continue;
      const fade = Math.min(1, (race.time - w.start) * 4, (w.until - race.time) * 4);
      ctx.save();
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = `rgba(128,128,128,${fade})`;
      ctx.fillRect(-2000, -2000, this.W + 4000, this.H + 4000);
      ctx.restore();
      ctx.fillStyle = `rgba(60,90,170,${0.2 * fade})`;
      ctx.fillRect(-2000, -2000, this.W + 4000, this.H + 4000);
    }
  }

  // Track-wide effects: rain, blackout, lightning flash, bullet-time tint.
  drawWeather(race) {
    const ctx = this.ctx;
    if (XMAS) this.drawSnowfall();
    for (const w of race.weather) {
      if (race.time > w.until) continue;
      const t = race.time - w.start;
      const left = w.until - race.time;
      const fade = Math.min(1, t * 3, left * 3);
      if (w.type === 'rain') {
        ctx.fillStyle = `rgba(30,45,80,${0.3 * fade})`;
        ctx.fillRect(0, 0, this.W, this.H);
        ctx.strokeStyle = `rgba(200,220,255,${0.55 * fade})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let k = 0; k < 160; k++) {
          const rx = ((k * 97.3 + this.time * 260) % (this.W + 60)) - 30;
          const ry = (k * 53.7 + this.time * 900) % this.H;
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 6, ry + 16);
        }
        ctx.stroke();
      } else if (w.type === 'dark') {
        ctx.fillStyle = `rgba(0,0,8,${0.9 * fade})`;
        ctx.fillRect(0, 0, this.W, this.H);
        if (Math.floor(this.time * 2.5) % 4 !== 0) {
          this.horses.forEach((h, i) => {
            if (!race.isRunning(h)) return;
            emoji(ctx, '👀', this.displayX(h, race) - this.camX - 14, this.laneMid(i) - 6, 16, { alpha: fade });
          });
        }
      } else if (w.type === 'matrix') {
        ctx.fillStyle = `rgba(0,255,120,${0.13 * fade})`;
        ctx.fillRect(0, 0, this.W, this.H);
        const v = ctx.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.3, this.W / 2, this.H / 2, this.W * 0.7);
        v.addColorStop(0, 'rgba(0,0,0,0)');
        v.addColorStop(1, `rgba(0,10,0,${0.6 * fade})`);
        ctx.fillStyle = v;
        ctx.fillRect(0, 0, this.W, this.H);
      } else if (w.type === 'flash') {
        ctx.fillStyle = `rgba(255,255,255,${0.85 * (left / (w.until - w.start))})`;
        ctx.fillRect(0, 0, this.W, this.H);
      }
    }
  }

  // Gentle snow over the whole track, drifting with the camera.
  drawSnowfall() {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let k = 0; k < 90; k++) {
      const depth = 0.4 + (k % 5) * 0.15;   // nearer flakes fall faster and move more with the camera
      const fall = 18 + depth * 26;
      const x = (((k * 137.3 - this.camX * depth * 0.6 + Math.sin(this.time * 0.8 + k) * 12) % (this.W + 20)) + this.W + 20) % (this.W + 20) - 10;
      const y = (k * 71.9 + this.time * fall) % (this.H + 10) - 5;
      ctx.beginPath();
      ctx.arc(x, y, 0.8 + depth * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Arrows at the left edge for horses that dropped off screen.
  drawOffscreen(race) {
    const ctx = this.ctx;
    this.horses.forEach((h, i) => {
      if (race.state[h.id].out) return;
      const x = this.displayX(h, race) - this.camX;
      if (x > 20) return;
      const y = this.laneMid(i);
      ctx.fillStyle = h.color;
      roundRect(ctx, 4, y - 12, 40, 24, 12);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `13px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`◀ ${i + 1}`, 24, y + 1);
    });
  }
}

// Antlers and a red nose for the horse, a Santa hat for the jockey. Drawn in the 🏇
// emoji's own (unflipped) coordinates: the horse faces left, centred on (0, 2) at 42px.
function drawReindeerKit(ctx, t) {
  ctx.save();
  ctx.shadowBlur = 0;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#74471f';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (const d of [0, 2.5]) {
    const ax = -16.8 + d, ay = -7;
    ctx.moveTo(ax, ay); ctx.lineTo(ax + 1, ay - 7);
    ctx.moveTo(ax + 0.4, ay - 3); ctx.lineTo(ax - 2.2, ay - 5.5);
    ctx.moveTo(ax + 0.8, ay - 5.2); ctx.lineTo(ax + 3, ay - 8);
  }
  ctx.stroke();
  const glow = 0.3 + 0.15 * Math.sin(t * 5);
  ctx.fillStyle = `rgba(255,50,50,${glow})`;
  ctx.beginPath(); ctx.arc(-20.4, -1.2, 2.8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f0140f';
  ctx.beginPath(); ctx.arc(-20.4, -1.2, 1.6, 0, Math.PI * 2); ctx.fill();
  const hx = -7.4, hy = -11.2;
  ctx.fillStyle = '#d42a20';
  ctx.beginPath();
  ctx.moveTo(hx - 3.6, hy);
  ctx.quadraticCurveTo(hx - 1, hy - 7, hx + 4.5, hy - 4);
  ctx.lineTo(hx + 3.4, hy);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(hx - 4, hy - 0.6, 8, 2);
  ctx.beginPath(); ctx.arc(hx + 4.6, hy - 4, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
