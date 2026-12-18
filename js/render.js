// Canvas track renderer: side-scrolling camera that follows the leader,
// crowd in the stands, dust, galloping horses. Reads Race state, never changes it.

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const DISPLAY_FONT = '"Luckiest Guy","Impact",sans-serif';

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
    this.trackLen = 3600;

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
    let x = this.worldX(s.position);
    if (s.finished) x += 150 * (1 - Math.exp(-(race.time - s.finishTime) * 1.3));
    return x;
  }

  draw(race, dt) {
    const ctx = this.ctx;
    this.time += dt;

    let lead = 0;
    for (const h of this.horses) lead = Math.max(lead, this.displayX(h, race));
    const target = Math.max(0, Math.min(lead - this.W * 0.62, this.finishX + 260 - this.W));
    this.camX += (target - this.camX) * Math.min(1, dt * 4);

    ctx.setTransform(this.pxScale, 0, 0, this.pxScale, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    this.drawStands();
    this.drawTrack();
    this.drawMarkers();
    this.drawGate(race);
    this.drawFinish();
    this.updateParticles(race, dt);
    this.drawParticles();
    this.drawHorses(race, dt);
    this.drawOffscreen(race);
  }

  // ---------- Scenery ----------
  makeCrowd(frame) {
    const c = document.createElement('canvas');
    c.width = 312; c.height = this.STANDS;
    const g = c.getContext('2d');
    const rng = seededRng(42);
    const grad = g.createLinearGradient(0, 0, 0, this.STANDS);
    grad.addColorStop(0, '#2a1838');
    grad.addColorStop(1, '#43294f');
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);

    // Banner along the top.
    g.fillStyle = '#b3241d';
    g.fillRect(0, 0, c.width, 18);
    g.fillStyle = '#ffc83d';
    g.font = `13px ${DISPLAY_FONT}`;
    g.textBaseline = 'middle';
    g.fillText('★ DERBY DRINKS ★', 10, 10);
    g.fillText('★ BET RESPONSIBLY-ISH', 160, 10);

    const shirts = ['#e74c3c', '#f1c40f', '#3498db', '#ecf0f1', '#2ecc71', '#e67e22', '#9b59b6', '#1abc9c', '#fd79a8'];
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
      }
    }
    return c;
  }

  makeDirt() {
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#c08552';
    g.fillRect(0, 0, 160, 160);
    const specks = ['#a96f3e', '#d49a64', '#b57a47', '#dcae7c', '#9c6538'];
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
    ctx.fillStyle = '#1b0f24';
    ctx.fillRect(0, this.STANDS - 6, this.W, 6);
  }

  drawRail(y) {
    const ctx = this.ctx;
    ctx.fillStyle = '#2e7d3b';
    ctx.fillRect(0, y, this.W, this.RAIL);
    ctx.fillStyle = '#f4f1e8';
    const step = 60;
    for (let wx = Math.floor(this.camX / step) * step; wx < this.camX + this.W + step; wx += step) {
      ctx.fillRect(wx - this.camX, y + 3, 3, this.RAIL - 4);
    }
    ctx.fillRect(0, y + 3, this.W, 3);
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

    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    for (let i = 1; i < this.horses.length; i++) ctx.fillRect(0, top + i * this.LANE, this.W, 1);

    this.drawRail(top + h);

    // Infield grass with mowing stripes.
    const iy = top + h + this.RAIL;
    const stripe = 80;
    for (let wx = Math.floor(this.camX / stripe) * stripe; wx < this.camX + this.W; wx += stripe) {
      ctx.fillStyle = (wx / stripe) % 2 ? '#3b9149' : '#358442';
      ctx.fillRect(wx - this.camX, iy, stripe, this.INFIELD);
    }
  }

  drawMarkers() {
    const ctx = this.ctx;
    const labels = { 0.25: '¾', 0.5: '½', 0.75: '¼' };
    for (const q of [0.25, 0.5, 0.75]) {
      const x = this.worldX(q) - this.camX;
      if (x < -40 || x > this.W + 40) continue;
      ctx.fillStyle = '#f4f1e8';
      ctx.fillRect(x - 2, this.STANDS - 30, 4, 30 + this.RAIL);
      ctx.fillStyle = '#d6301f';
      ctx.beginPath();
      ctx.arc(x, this.STANDS - 38, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `16px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labels[q], x, this.STANDS - 36);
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
        ctx.fillStyle = ((y / sq + c) % 2) ? '#111' : '#fff';
        ctx.fillRect(x + c * sq, top + y, sq, Math.min(sq, h - y));
      }
    }
    // Finish post and banner.
    ctx.fillStyle = '#f4f1e8';
    ctx.fillRect(x + 5, 20, 4, this.STANDS - 20 + this.RAIL);
    ctx.fillStyle = '#d6301f';
    ctx.fillRect(x - 36, 22, 76, 26);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 36, 22, 76, 26);
    ctx.fillStyle = '#fff';
    ctx.font = `17px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FINISH', x + 2, 37);
  }

  // ---------- Dust ----------
  updateParticles(race, dt) {
    this.horses.forEach((h, i) => {
      const s = race.state[h.id];
      const fx = this.fx[h.id];
      const coasting = s.finished ? Math.exp(-(race.time - s.finishTime) * 1.5) : 1;
      fx.spawn += dt * s.velocity * 600 * coasting;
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
      ctx.fillStyle = `rgba(214,170,120,${(p.life / p.max) * 0.55})`;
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
      const x = this.displayX(h, race) - this.camX; // nose
      const y = this.laneMid(i);
      const coasting = s.finished ? Math.exp(-(race.time - s.finishTime) * 1.5) : 1;
      const gait = Math.min(1, s.velocity * 14) * coasting;
      const boosted = s.mods.some((m) => m.speedMul > 1);
      const slowed = s.mods.some((m) => m.speedMul < 1);

      fx.phase += dt * (2 + gait * 16);
      if (x < -70 || x > this.W + 70) return;

      const bob = -Math.abs(Math.sin(fx.phase)) * (1 + 5 * gait);
      const tilt = slowed ? Math.sin(this.time * 22) * 0.25 : Math.sin(fx.phase * 2) * 0.05 * gait;
      const cx = x - 24;

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(cx, y + 17, 20 - bob, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Speed lines when boosted
      if (boosted) {
        ctx.strokeStyle = 'rgba(255,240,200,0.85)';
        ctx.lineWidth = 2;
        for (let k = -1; k <= 1; k++) {
          const off = (this.time * 300 + k * 40) % 30;
          ctx.beginPath();
          ctx.moveTo(cx - 30 - off, y + k * 9);
          ctx.lineTo(cx - 62 - off, y + k * 9);
          ctx.stroke();
        }
      }

      // The horse (emoji faces left, so mirror it)
      ctx.save();
      ctx.translate(cx, y + bob);
      ctx.rotate(tilt);
      ctx.scale(-1, 1);
      if (boosted) { ctx.shadowColor = '#ff9d00'; ctx.shadowBlur = 18; }
      ctx.font = `42px ${EMOJI_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🏇', 0, 2);
      ctx.restore();

      // Number cloth
      ctx.fillStyle = h.color;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx - 20, y - 12 + bob, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `12px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(i + 1, cx - 20, y - 11 + bob);

      if (slowed) {
        ctx.font = `18px ${EMOJI_FONT}`;
        ctx.fillText('💫', cx + 4, y - 24 + bob);
      }

      // Finishing place
      const place = race.finishOrder.indexOf(h);
      if (place >= 0) {
        const label = ['1st', '2nd', '3rd'][place] || `${place + 1}th`;
        ctx.fillStyle = place === 0 ? '#ffc83d' : 'rgba(15,20,25,0.85)';
        roundRect(ctx, x + 4, y - 11, 38, 22, 6);
        ctx.fill();
        ctx.fillStyle = place === 0 ? '#3a2500' : '#fff';
        ctx.font = `14px ${DISPLAY_FONT}`;
        ctx.fillText(label, x + 23, y + 1);
      }
    });
  }

  // Arrows at the left edge for horses that dropped off screen.
  drawOffscreen(race) {
    const ctx = this.ctx;
    this.horses.forEach((h, i) => {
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

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
