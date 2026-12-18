// Event animations. Events start one with race.fx(kind, horse, opts).
// Each entry: { dur, draw(ctx, t, anim, r, race) }
//   t     race-seconds since it started (runs slower during slow-mo)
//   anim  { kind, horseId, otherId, opts }
//   r     the TrackRenderer (W, H, STANDS, camX, time, laneMid, displayX, horses)
// Drawing happens in screen space with the camera zoom already applied.

function animHorse(r, race, id) {
  if (!id) return null;
  const i = r.horses.findIndex((h) => h.id === id);
  if (i < 0) return null;
  return { x: r.displayX(r.horses[i], race) - r.camX - 24, y: r.laneMid(i), i };
}

// Nearest edge of the track to a lane: the stands above, or the infield below.
function edgeY(r, lane) {
  return lane < r.horses.length / 2 ? r.STANDS - 12 : r.H - 14;
}

function emoji(ctx, ch, x, y, size, { rot = 0, flip = false, alpha = 1 } = {}) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, alpha);
  ctx.translate(x, y);
  ctx.rotate(rot);
  if (flip) ctx.scale(-1, 1);
  ctx.font = `${Math.round(size)}px ${EMOJI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, 0, 0);
  ctx.restore();
}

const lerp = (a, b, p) => a + (b - a) * p;
const clamp01 = (p) => Math.max(0, Math.min(1, p));

// Comic-book burst: spiky bubble with chunky text.
function drawComic(ctx, x, y, text, color, t, dur = 0.9) {
  const p = t / dur;
  const scale = t < 0.08 ? (t / 0.08) * 1.35 : 1 + 0.35 * Math.max(0, 1 - (t - 0.08) * 7);
  ctx.save();
  ctx.globalAlpha = p > 0.75 ? (1 - p) / 0.25 : 1;
  ctx.translate(x, y - p * 8);
  ctx.rotate(-0.12);
  ctx.scale(scale, scale);
  ctx.font = `24px ${DISPLAY_FONT}`;
  const w = ctx.measureText(text).width;
  const spikes = 14;
  ctx.beginPath();
  for (let k = 0; k < spikes * 2; k++) {
    const a = (k / (spikes * 2)) * Math.PI * 2;
    const outer = k % 2 === 0;
    const rx = w / 2 + (outer ? 26 : 12);
    const ry = outer ? 32 : 20;
    ctx.lineTo(Math.cos(a) * rx, Math.sin(a) * ry);
  }
  ctx.closePath();
  ctx.fillStyle = color || '#ffc83d';
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 3;
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.strokeText(text, 0, 2);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, 0, 2);
  ctx.restore();
}

const ANIMS = {
  // ---------------- Horse effects ----------------
  pop: {
    dur: 0.6,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const p = t / 0.6;
      emoji(ctx, a.opts.emoji, h.x, h.y - 6 - p * 30, 26 + p * 40, { alpha: 1 - p });
    },
  },

  comic: {
    dur: 0.9,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (h) drawComic(ctx, h.x + 22, h.y - 50, a.opts.text, a.opts.color, t);
    },
  },

  // Something thrown/fired at the horse from the nearest edge of the track.
  projectile: {
    dur: 0.35,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const p = clamp01(t / 0.35);
      const sx = h.x + 170, sy = edgeY(r, h.i);
      const x = lerp(sx, h.x, p);
      const y = lerp(sy, h.y, p) - Math.sin(p * Math.PI) * 40;
      emoji(ctx, a.opts.emoji, x, y, 28, { rot: p * 8, alpha: p < 0.95 ? 1 : 0 });
    },
  },

  // Flies off the horse in an arc: to another horse, or tumbling to the ground behind.
  arc: {
    dur: 0.8,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const to = animHorse(r, race, a.otherId) || { x: h.x - 110, y: h.y + 14 };
      const p = clamp01(t / 0.8);
      const x = lerp(h.x, to.x, p);
      const y = lerp(h.y - 20, to.y - 10, p) - Math.sin(p * Math.PI) * 90;
      emoji(ctx, a.opts.emoji, x, y, 28, { rot: t * 12, alpha: p > 0.9 ? (1 - p) * 10 : 1 });
    },
  },

  orbit: {
    dur: 2,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const ang = t * 9;
      emoji(ctx, a.opts.emoji, h.x + Math.cos(ang) * 36, h.y - 8 + Math.sin(ang) * 16, 20, {
        flip: Math.sin(ang) < 0, alpha: Math.min(1, (2 - t) * 3),
      });
    },
  },

  rising: {
    dur: 1.8,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      for (let i = 0; i < 5; i++) {
        const tt = t - i * 0.18;
        const p = tt / 1;
        if (p < 0 || p > 1) continue;
        emoji(ctx, a.opts.emoji, h.x + Math.sin(i * 2.3 + tt * 5) * 16 + (i - 2) * 8, h.y - 22 - p * 64, 18, { alpha: 1 - p });
      }
    },
  },

  flyby: {
    dur: 1.2,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const p = t / 1.2;
      emoji(ctx, a.opts.emoji, h.x - 130 + p * 260, h.y - 22 + Math.sin(p * 12) * 12, 36, {
        flip: true, alpha: Math.sin(p * Math.PI) * 1.4,
      });
    },
  },

  bolt: {
    dur: 0.5,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const rng = seededRng(Math.floor(t / 0.05) + 7);
      ctx.save();
      ctx.globalAlpha = Math.floor(t * 30) % 2 ? 1 : 0.55;
      ctx.beginPath();
      let x = h.x + 40, y = -10;
      ctx.moveTo(x, y);
      for (let k = 1; k <= 8; k++) {
        x = lerp(h.x + 40, h.x, k / 8) + (k < 8 ? (rng() - 0.5) * 36 : 0);
        y = lerp(-10, h.y - 12, k / 8);
        ctx.lineTo(x, y);
      }
      ctx.shadowColor = '#ffe14d';
      ctx.shadowBlur = 24;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = '#ffe14d';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    },
  },

  vortex: {
    dur: 0.9,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const s = Math.sin((t / 0.9) * Math.PI) * 1.5;
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(-t * 14);
      ctx.scale(s, s * 0.6);
      ctx.beginPath();
      for (let k = 0; k < 70; k++) ctx.lineTo(Math.cos(k * 0.35) * k * 0.5, Math.sin(k * 0.35) * k * 0.5);
      ctx.strokeStyle = '#c38bff';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#c38bff';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();
    },
  },

  disco: {
    dur: 2.5,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const fade = Math.min(1, t * 4, (2.5 - t) * 4);
      const bx = h.x + Math.sin(t * 3) * 6, by = h.y - 78;
      ctx.save();
      ctx.globalAlpha = 0.3 * fade;
      ['#ff4fd8', '#4fd8ff', '#ffe14d'].forEach((c, k) => {
        const ang = Math.sin(t * 4 + k * 2) * 0.6;
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.sin(ang - 0.25) * 120, by + 120);
        ctx.lineTo(bx + Math.sin(ang + 0.25) * 120, by + 120);
        ctx.fill();
      });
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.moveTo(bx, by - 40);
      ctx.lineTo(bx, by - 12);
      ctx.stroke();
      emoji(ctx, '🪩', bx, by, 28, { rot: t * 2, alpha: fade });
      emoji(ctx, '🎶', h.x + 30, h.y - 40 - (t * 30) % 30, 18, { alpha: fade });
    },
  },

  // Carrot on a stick, dangled in front of the horse's nose.
  lead: {
    dur: 3,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const fade = Math.min(1, (3 - t) * 4);
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.strokeStyle = '#7a4b22';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(h.x + 4, h.y - 30);
      ctx.lineTo(h.x + 62, h.y - 40);
      ctx.stroke();
      const sway = Math.sin(t * 7) * 5;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(h.x + 62, h.y - 40);
      ctx.lineTo(h.x + 60 + sway, h.y - 14);
      ctx.stroke();
      ctx.restore();
      emoji(ctx, a.opts.emoji, h.x + 60 + sway, h.y - 8, 20, { rot: 0.4 + sway * 0.05, alpha: fade });
    },
  },

  camflash: {
    dur: 0.35,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const g = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, 140);
      g.addColorStop(0, `rgba(255,255,255,${1 - t / 0.35})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(h.x - 140, h.y - 140, 280, 280);
    },
  },

  // Vehicle that drives in and parks next to the horse (ambulance).
  drivein: {
    dur: 6,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const p = clamp01((t - 0.3) / 0.6);
      const x = lerp(h.x + 320, h.x + 52, 1 - (1 - p) * (1 - p));
      emoji(ctx, a.opts.emoji, x, h.y - 4, 36, { alpha: Math.min(1, (6 - t) * 2) });
      if (t > 0.3) {
        ctx.fillStyle = Math.floor(r.time * 6) % 2 ? '#ff3030' : '#3080ff';
        ctx.beginPath();
        ctx.arc(x, h.y - 26, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  },

  // The agent: pops up at the edge of the track, aims, fires, ducks.
  sniper: {
    dur: 1.1,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const top = h.i < r.horses.length / 2;
      const sx = h.x + 170;
      const base = edgeY(r, h.i) + (top ? 6 : 4);
      const rise = t < 0.12 ? t / 0.12 : t > 0.85 ? Math.max(0, 1 - (t - 0.85) / 0.2) : 1;
      const sy = base - rise * 26;
      const gun = { x: sx - 22, y: sy + 2 };
      if (t > 0.12 && t < 0.38) {
        ctx.strokeStyle = 'rgba(255,30,30,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(gun.x, gun.y);
        ctx.lineTo(h.x, h.y - 6);
        ctx.stroke();
        ctx.fillStyle = '#ff2020';
        ctx.beginPath();
        ctx.arc(h.x, h.y - 6, 3 + Math.sin(t * 60), 0, Math.PI * 2);
        ctx.fill();
      }
      if (t >= 0.38 && t < 0.46) {
        ctx.strokeStyle = '#ffe14d';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(gun.x, gun.y);
        ctx.lineTo(h.x, h.y - 6);
        ctx.stroke();
        emoji(ctx, '💥', gun.x - 8, gun.y, 22);
      }
      emoji(ctx, '🕴️', sx, sy, 32, { alpha: rise * 1.5 });
      if (rise > 0.6) emoji(ctx, '🔫', gun.x, gun.y, 20, { alpha: rise });
    },
  },

  // Eagle diving onto the horse (the carry-off itself is the 'carried' pose).
  swoop: {
    dur: 0.5,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const p = clamp01(t / 0.45);
      const e = 1 - (1 - p) * (1 - p);
      const x = lerp(h.x - 280, h.x, e);
      const y = lerp(h.y - 300, h.y - 34, e) + Math.sin(p * Math.PI) * 40;
      emoji(ctx, '🦅', x, y, lerp(30, 44, p), { flip: true, rot: (1 - p) * 0.5 });
    },
  },

  // ---------------- Whole-track effects ----------------
  streaker: {
    dur: 1.6,
    draw(ctx, t, a, r) {
      const p = t / 1.6;
      const x = r.W * 0.55 + Math.sin(t * 30) * 4;
      const y = lerp(r.H - 10, r.STANDS - 10, p);
      emoji(ctx, '🏃', x, y, 40, { rot: Math.sin(t * 30) * 0.1 });
      ctx.fillStyle = '#000';
      ctx.fillRect(x - 24, y - 2, 48, 13);
      ctx.fillStyle = '#fff';
      ctx.font = `9px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CENSORED', x, y + 5);
      emoji(ctx, '😱', x + 26, y - 26, 18);
    },
  },

  fireworks: {
    dur: 1.8,
    draw(ctx, t, a, r) {
      for (let k = 0; k < 6; k++) {
        const tt = t - k * 0.18;
        if (tt < 0 || tt > 1.2) continue;
        const bx = r.W * (0.12 + k * 0.15), by = 30 + (k % 2) * 28;
        const hue = (k * 67) % 360;
        if (tt < 0.2) {
          ctx.strokeStyle = `hsl(${hue},100%,75%)`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(bx, r.STANDS + 20);
          ctx.lineTo(bx, lerp(r.STANDS + 20, by, tt / 0.2));
          ctx.stroke();
          continue;
        }
        const q = (tt - 0.2) / 1;
        ctx.fillStyle = `hsla(${hue},100%,65%,${1 - q})`;
        for (let j = 0; j < 18; j++) {
          const ang = (j / 18) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(bx + Math.cos(ang) * q * 70, by + Math.sin(ang) * q * 70 + q * q * 20, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
  },

  quake: {
    dur: 1.8,
    draw(ctx, t, a, r) {
      const p = clamp01(t / 0.8);
      const top = r.STANDS + r.RAIL, bottom = top + r.LANE * r.horses.length;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1.8 - t) * 3);
      ctx.strokeStyle = '#2b1709';
      ctx.lineWidth = 4;
      for (let k = 0; k < 5; k++) {
        const rng = seededRng(k + 99);
        let x = r.W * (0.1 + k * 0.2);
        ctx.beginPath();
        ctx.moveTo(x, top);
        const steps = Math.ceil(10 * p);
        for (let j = 1; j <= steps; j++) {
          x += (rng() - 0.5) * 40;
          ctx.lineTo(x, top + ((bottom - top) * j) / 10);
        }
        ctx.stroke();
      }
      ctx.restore();
      drawComic(ctx, r.W / 2, r.STANDS + 40, 'RUMBLE!', '#ff9d00', t, 1.8);
    },
  },

  flock: {
    dur: 1.6,
    draw(ctx, t, a, r) {
      const p = t / 1.6;
      for (let k = 0; k < 12; k++) {
        const x = -60 - (k % 4) * 30 + p * (r.W + 200);
        const y = 70 + (k % 6) * 62 + Math.sin(t * 9 + k) * 10;
        emoji(ctx, '🐦', x, y, 22, { flip: true });
      }
    },
  },

  wind: {
    dur: 1.6,
    draw(ctx, t, a, r) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 4, (1.6 - t) * 4) * 0.55;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 36; k++) {
        const x = ((k * 137 + t * 1100) % (r.W + 200)) - 100;
        const y = r.STANDS + 10 + ((k * 53) % (r.H - r.STANDS - 20));
        ctx.moveTo(x, y);
        ctx.lineTo(x - 70, y);
      }
      ctx.stroke();
      ctx.restore();
    },
  },

  moon: {
    dur: 5,
    draw(ctx, t, a, r) {
      const y = lerp(150, 46, clamp01(t / 0.8));
      ctx.save();
      ctx.shadowColor = '#fff6c2';
      ctx.shadowBlur = 40;
      emoji(ctx, '🌕', r.W * 0.82, y, 70, { alpha: Math.min(1, (5 - t) * 2) });
      ctx.restore();
    },
  },

  // Big screen that drops into the stands for table challenges.
  jumbotron: {
    dur: 2.6,
    draw(ctx, t, a, r) {
      const w = 300, hgt = 86;
      const drop = t < 0.25 ? t / 0.25 : t > 2.3 ? Math.max(0, 1 - (t - 2.3) / 0.3) : 1;
      const x = r.W / 2 - w / 2, y = lerp(-hgt - 10, 8, 1 - (1 - drop) * (1 - drop));
      ctx.fillStyle = '#0c0c14';
      roundRect(ctx, x, y, w, hgt, 10);
      ctx.fill();
      ctx.strokeStyle = '#ffc83d';
      ctx.lineWidth = 4;
      ctx.stroke();
      for (let k = 0; k < 16; k++) {
        ctx.fillStyle = (k + Math.floor(r.time * 8)) % 2 ? '#ffc83d' : '#5a4100';
        ctx.beginPath();
        ctx.arc(x + 12 + k * ((w - 24) / 15), y + hgt - 7, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      emoji(ctx, a.opts.icon, x + 46, y + 38, 44, { rot: Math.sin(r.time * 6) * 0.15 });
      ctx.fillStyle = '#ffc83d';
      ctx.font = `28px ${DISPLAY_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(a.opts.text, x + 84, y + 40);
    },
  },

  // Mexican wave rolling through the stands.
  wave: {
    dur: 2.4,
    draw(ctx, t, a, r) {
      const wx = (t / 2.4) * (r.W + 240) - 120;
      for (let k = -4; k <= 4; k++) {
        const x = wx + k * 22;
        const lift = Math.cos((k / 4) * (Math.PI / 2)) * 16;
        emoji(ctx, '🙌', x, r.STANDS - 30 - lift, 20);
      }
    },
  },
};
