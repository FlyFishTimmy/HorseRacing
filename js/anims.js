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

// Exit poses (render.js) and the anims that go with them share these, so ropes,
// tentacles and balloons stay attached to the horse as it leaves.
function sinkDepth(t) { return 64 * clamp01(t / 0.8) ** 2; }

function yankOffset(r, lane, t) {
  const q = clamp01(t / 0.8);
  const e = q * q * (3 - 2 * q);
  const dy = (edgeY(r, lane) - r.laneMid(lane)) * e;
  return { dx: 90 * e, dy, rot: Math.sin(t * 30) * 0.25 * (1 - e) + (dy < 0 ? -0.5 : 0.5) * e, alpha: 1 - clamp01((t - 0.8) / 0.4) };
}

// A bunch of balloons tied to a point (the saddle).
function drawBalloons(ctx, x, y, scale, time) {
  if (scale <= 0) return;
  const spots = [[0, -40], [-17, -32], [17, -33], [-9, -55], [10, -57], [-25, -50], [24, -49]];
  const pos = spots.map(([bx, by], k) => [x + bx * scale + Math.sin(time * 2 + k) * 2, y + by * scale]);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1;
  for (const [bx, by] of pos) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(bx, by + 11 * scale);
    ctx.stroke();
  }
  pos.forEach(([bx, by], k) => {
    ctx.save();
    ctx.filter = `hue-rotate(${k * 51}deg)`;
    emoji(ctx, '🎈', bx, by, 26 * scale);
    ctx.restore();
  });
  ctx.restore();
}

function bezierAt(p0, p1, p2, p3, u) {
  const v = 1 - u;
  return {
    x: v * v * v * p0.x + 3 * v * v * u * p1.x + 3 * v * u * u * p2.x + u * u * u * p3.x,
    y: v * v * v * p0.y + 3 * v * v * u * p1.y + 3 * v * u * u * p2.y + u * u * u * p3.y,
  };
}

function ellipse(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
}

function drawVortex(ctx, x, y, s, t) {
  if (s <= 0) return;
  ctx.save();
  ctx.translate(x, y);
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
}

// Spider web over a point (webbed horses).
function drawWeb(ctx, x, y, rad, alpha = 1) {
  if (rad <= 0 || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1.3;
  const spokes = 10;
  ctx.beginPath();
  for (let k = 0; k < spokes; k++) {
    const an = (k / spokes) * Math.PI * 2;
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(an) * rad, y + Math.sin(an) * rad * 0.8);
  }
  for (let ring = 1; ring <= 4; ring++) {
    const rr = (ring / 4) * rad;
    for (let k = 0; k <= spokes; k++) {
      const an = (k / spokes) * Math.PI * 2;
      const sag = k % 2 ? 0.9 : 1;
      const px = x + Math.cos(an) * rr * sag, py = y + Math.sin(an) * rr * 0.8 * sag;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
  }
  ctx.stroke();
  ctx.restore();
}

// A crew member: their face emoji, optional gear and prop, and a name tag.
//   gear: 'shades' (agent), 'cowboy' (hat), 'cop' (cap)
function drawPerson(ctx, who, x, y, size, { alpha = 1, rot = 0, gear = null, prop = null, tag = true } = {}) {
  if (!who || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, alpha);
  ctx.translate(x, y);
  ctx.rotate(rot);
  emoji(ctx, who.face, 0, 0, size);
  if (gear === 'shades') emoji(ctx, '🕶️', 0, -size * 0.08, size * 0.62);
  if (gear === 'beanie') {   // a battered knit cap
    const top = -size * 0.34;
    ctx.fillStyle = '#6b4f3a';
    ctx.beginPath();
    ctx.arc(0, top + size * 0.06, size * 0.3, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#4a3627';
    ctx.fillRect(-size * 0.32, top + size * 0.02, size * 0.64, size * 0.1);
  }
  if (gear === 'cowboy' || gear === 'cop') {
    const top = -size * 0.36;
    ctx.fillStyle = gear === 'cowboy' ? '#8b5a2b' : '#1d2a6b';
    ellipse(ctx, 0, top, size * (gear === 'cowboy' ? 0.56 : 0.36), size * 0.09);
    ctx.fill();
    roundRect(ctx, -size * 0.24, top - size * 0.28, size * 0.48, size * 0.3, size * 0.08);
    ctx.fill();
    ctx.fillStyle = gear === 'cowboy' ? '#3a2410' : '#ffc83d';
    ctx.fillRect(-size * 0.24, top - size * 0.07, size * 0.48, size * 0.06);
  }
  if (prop) emoji(ctx, prop, size * 0.5, size * 0.28, size * 0.55);
  ctx.restore();
  if (tag) {
    ctx.save();
    ctx.globalAlpha *= Math.min(1, alpha);
    ctx.font = `11px ${DISPLAY_FONT}`;
    const label = who.name.toUpperCase();
    const w = ctx.measureText(label).width + 10;
    ctx.fillStyle = 'rgba(15,20,25,0.85)';
    roundRect(ctx, x - w / 2, y + size * 0.55, w, 15, 5);
    ctx.fill();
    ctx.fillStyle = '#ffc83d';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + size * 0.55 + 8);
    ctx.restore();
  }
}

const easeOut = (p) => 1 - (1 - p) * (1 - p);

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
      if (a.opts.who) drawPerson(ctx, a.opts.who, x, y, 30, { rot: -0.9, alpha: p < 0.95 ? 1 : 0 });
      else emoji(ctx, a.opts.emoji, x, y, 28, { rot: p * 8, alpha: p < 0.95 ? 1 : 0 });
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
      if (h) drawVortex(ctx, h.x, h.y, Math.sin((t / 0.9) * Math.PI) * 1.5, t);
    },
  },

  // Vortex at a fixed spot on the track (opts.pos, opts.lane), opening after
  // opts.delay for opts.life race seconds. Used for wormhole entry and exit.
  portal: {
    dur: 2,
    draw(ctx, t, a, r) {
      const { pos, lane, delay = 0, life = 0.5 } = a.opts;
      const local = t - delay;
      if (local < 0 || local > life) return;
      const x = r.worldX(pos) - r.camX - 24, y = r.laneMid(lane);
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 50);
      const k = Math.sin((local / life) * Math.PI);
      glow.addColorStop(0, `rgba(20,0,40,${0.8 * k})`);
      glow.addColorStop(1, 'rgba(195,139,255,0)');
      ctx.fillStyle = glow;
      ellipse(ctx, x, y, 50, 30);
      ctx.fill();
      drawVortex(ctx, x, y, k * 1.6, local);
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
      if (a.opts.who) drawPerson(ctx, a.opts.who, sx, sy - 4, 32, { alpha: rise * 1.5, gear: 'shades', tag: rise > 0.6 });
      else emoji(ctx, '🕴️', sx, sy, 32, { alpha: rise * 1.5 });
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
      emoji(ctx, a.opts.who ? '🏃🏻‍♂️' : '🏃', x, y, 40, { rot: Math.sin(t * 30) * 0.1 });
      if (a.opts.who) drawPerson(ctx, a.opts.who, x - 2, y - 26, 26, { rot: Math.sin(t * 30) * 0.15, tag: false });
      ctx.fillStyle = '#000';
      ctx.fillRect(x - 24, y - 2, 48, 13);
      ctx.fillStyle = '#fff';
      ctx.font = `9px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CENSORED', x, y + 5);
      emoji(ctx, '😱', x + 26, y - 26, 18);
      if (a.opts.who) {
        ctx.font = `12px ${DISPLAY_FONT}`;
        const label = a.opts.who.name.toUpperCase();
        const w = ctx.measureText(label).width + 10;
        ctx.fillStyle = 'rgba(15,20,25,0.85)';
        roundRect(ctx, x - w / 2, y + 22, w, 16, 5);
        ctx.fill();
        ctx.fillStyle = '#ffc83d';
        ctx.fillText(label, x, y + 30);
      }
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
      drawComic(ctx, r.W / 2, r.STANDS + 40, a.opts.text || 'RUMBLE!', '#ff9d00', t, 1.8);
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

  // ---------------- Crew ----------------
  // A crew member standing next to a horse (opts: who, dx, dy, rot, prop, gear, delay, life).
  cameo: {
    dur: 4,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      const { who, dx = 36, dy = -2, rot = 0, prop = null, gear = null, delay = 0, life = 2 } = a.opts;
      const local = t - delay;
      if (!h || local < 0 || local > life) return;
      const fade = Math.min(1, local * 6, (life - local) * 4);
      const hop = rot ? 0 : -Math.abs(Math.sin(r.time * 7)) * 3;
      drawPerson(ctx, who, h.x + dx, h.y + dy + hop, 30, { alpha: fade, rot, prop, gear });
    },
  },

  // Herman O: runs off the grandstand roof, plummets, lands mid-track (impact at 0.8).
  bigjump: {
    dur: 2.6,
    draw(ctx, t, a, r) {
      const x = r.W * 0.5, land = r.STANDS + r.RAIL + (r.LANE * r.horses.length) / 2;
      const roofY = 18;
      const who = a.opts.who;
      if (t < 0.3) {
        const p = t / 0.3;
        drawPerson(ctx, who, lerp(x - 140, x - 30, p), roofY - Math.abs(Math.sin(p * 12)) * 4, 40, { prop: '🍺' });
        return;
      }
      if (t < 0.8) {
        const p = (t - 0.3) / 0.5;
        const y = lerp(roofY, land, p * p) - Math.sin(p * Math.PI) * 70;
        ctx.fillStyle = `rgba(0,0,0,${0.15 + p * 0.35})`;
        ellipse(ctx, x, land + 22, 10 + p * 40, 4 + p * 10);
        ctx.fill();
        drawPerson(ctx, who, lerp(x - 30, x, p), y, 40 + p * 34, { rot: p * Math.PI * 2, tag: false });
        emoji(ctx, '😱', x + 40, y - 30, 22 * (1 - p));
        return;
      }
      const q = clamp01((t - 0.8) / 1.8);
      for (let k = 0; k < 2; k++) {
        const qq = clamp01(q * 2.2 - k * 0.3);
        if (qq <= 0 || qq >= 1) continue;
        ctx.strokeStyle = `rgba(255,230,170,${1 - qq})`;
        ctx.lineWidth = 3 + 9 * (1 - qq);
        ellipse(ctx, x, land + 22, qq * 420, qq * 120);
        ctx.stroke();
      }
      for (let k = -4; k <= 4; k++) {
        ctx.fillStyle = `rgba(214,170,120,${0.65 * (1 - q)})`;
        ellipse(ctx, x + k * 22 * (1 + q * 4), land + 20 - Math.abs(k) * 3 - q * 30, 12 + q * 26, 9 + q * 16);
        ctx.fill();
      }
      const squash = 1 - Math.sin(Math.min(1, q * 6) * Math.PI) * 0.35;
      ctx.save();
      ctx.translate(x, land + 14);
      ctx.scale(2 - squash, squash);
      drawPerson(ctx, who, 0, -14, 70, { tag: false, alpha: 1 - clamp01((q - 0.8) / 0.2) });
      ctx.restore();
      if (q < 0.8) {
        emoji(ctx, '💫', x + Math.cos(r.time * 6) * 30, land - 44, 22);
        ctx.font = `14px ${DISPLAY_FONT}`;
        const label = who.name.toUpperCase();
        const w = ctx.measureText(label).width + 12;
        ctx.fillStyle = 'rgba(15,20,25,0.85)';
        roundRect(ctx, x - w / 2, land + 44, w, 20, 6);
        ctx.fill();
        ctx.fillStyle = '#ffc83d';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x, land + 55);
      }
    },
  },

  // ---------------- Choice events ----------------
  // Web strand from the horse (horseId) to a target (other), then a net on the target.
  web: {
    dur: 1,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId), o = animHorse(r, race, a.otherId);
      if (!h || !o) return;
      const shoot = clamp01(t / 0.25);
      const fade = 1 - clamp01((t - 0.5) / 0.5);
      const sx = h.x + 18, sy = h.y - 14;
      const ex = lerp(sx, o.x, shoot), ey = lerp(sy, o.y - 6, shoot) - Math.sin(shoot * Math.PI) * 30;
      ctx.strokeStyle = `rgba(255,255,255,${0.9 * fade})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo((sx + ex) / 2, Math.min(sy, ey) - 30 * (1 - shoot), ex, ey);
      ctx.stroke();
      if (shoot < 1) emoji(ctx, '🕸️', ex, ey, 18, { rot: t * 20 });
      else drawWeb(ctx, o.x, o.y - 4, 10 + 26 * easeOut(clamp01((t - 0.25) / 0.15)), fade);
    },
  },

  // Sparkling magic bolt from the horse to a target, with a puff of smoke on arrival.
  zap: {
    dur: 0.9,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId), o = animHorse(r, race, a.otherId);
      if (!h || !o) return;
      const p = clamp01(t / 0.35);
      if (p < 1) {
        for (let k = 0; k < 6; k++) {
          const q = Math.max(0, p - k * 0.05);
          const x = lerp(h.x + 16, o.x, q), y = lerp(h.y - 24, o.y - 6, q) - Math.sin(q * Math.PI) * 50;
          emoji(ctx, k ? '✨' : '🌟', x, y, k ? 14 - k : 24, { rot: t * 15 + k, alpha: 1 - k * 0.14 });
        }
        return;
      }
      const q = (t - 0.35) / 0.55;
      for (let k = 0; k < 7; k++) {
        const an = (k / 7) * Math.PI * 2;
        ctx.fillStyle = `rgba(200,160,255,${0.6 * (1 - q)})`;
        ellipse(ctx, o.x + Math.cos(an) * q * 34, o.y - 4 + Math.sin(an) * q * 22, 8 + q * 12, 8 + q * 12);
        ctx.fill();
      }
    },
  },

  // ---------------- Big set pieces ----------------
  // Fireball from the sky; impact at 0.55, then shockwave, debris and smoke.
  meteor: {
    dur: 1.8,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const T = 0.55;
      if (t < T) {
        const p = t / T, e = p * p;
        const sx = h.x - 340, sy = h.y - 440;
        const x = lerp(sx, h.x, e), y = lerp(sy, h.y - 6, e);
        ctx.fillStyle = `rgba(0,0,0,${0.15 + p * 0.4})`;
        ellipse(ctx, h.x, h.y + 16, 10 + p * 46, 4 + p * 11);
        ctx.fill();
        const tail = ctx.createLinearGradient(lerp(sx, x, 0.4), lerp(sy, y, 0.4), x, y);
        tail.addColorStop(0, 'rgba(255,90,0,0)');
        tail.addColorStop(1, 'rgba(255,220,140,0.95)');
        ctx.strokeStyle = tail;
        ctx.lineCap = 'round';
        ctx.lineWidth = 18 + p * 10;
        ctx.beginPath();
        ctx.moveTo(lerp(sx, x, 0.4), lerp(sy, y, 0.4));
        ctx.lineTo(x, y);
        ctx.stroke();
        const core = ctx.createRadialGradient(x, y, 0, x, y, 22 + p * 14);
        core.addColorStop(0, '#fff');
        core.addColorStop(0.35, '#ffe14d');
        core.addColorStop(0.7, '#ff6a00');
        core.addColorStop(1, 'rgba(255,60,0,0)');
        ctx.fillStyle = core;
        ellipse(ctx, x, y, 22 + p * 14, 22 + p * 14);
        ctx.fill();
        emoji(ctx, '🪨', x, y, 18 + p * 8, { rot: t * 20 });
        if (Math.floor(r.time * 6) % 2) emoji(ctx, '❗', h.x, h.y - 44, 22);
        return;
      }
      const q = (t - T) / (1.8 - T);
      const fire = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, 40 + q * 110);
      fire.addColorStop(0, `rgba(255,255,230,${1 - q})`);
      fire.addColorStop(0.4, `rgba(255,170,40,${0.9 * (1 - q)})`);
      fire.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = fire;
      ellipse(ctx, h.x, h.y, 40 + q * 110, 40 + q * 110);
      ctx.fill();
      for (let k = 0; k < 2; k++) {
        const qq = clamp01(q * 1.6 - k * 0.25);
        if (qq <= 0 || qq >= 1) continue;
        ctx.strokeStyle = `rgba(255,230,170,${1 - qq})`;
        ctx.lineWidth = 2 + 8 * (1 - qq);
        ellipse(ctx, h.x, h.y + 14, qq * 260, qq * 70);
        ctx.stroke();
      }
      const rng = seededRng(31);
      for (let k = 0; k < 12; k++) {
        const ang = 0.25 + rng() * 2.6, v = 130 + rng() * 160;
        const x = h.x + Math.cos(ang) * v * q;
        const y = h.y - Math.sin(ang) * v * q * 1.3 + 260 * q * q;
        emoji(ctx, k % 3 ? '🪨' : '🔥', x, y, 12 + rng() * 12, { rot: q * 12 + k, alpha: 1 - q });
      }
      for (let k = 0; k < 6; k++) {
        ctx.fillStyle = `rgba(70,60,60,${0.5 * (1 - q)})`;
        ellipse(ctx, h.x + (k - 2.5) * 16 * (1 + q), h.y - q * (60 + k * 12), 12 + q * 28, 12 + q * 28);
        ctx.fill();
      }
    },
  },

  // Piano drops on the horse at 0.5: shadow grows, then squash, notes and dust.
  piano: {
    dur: 1.6,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const T = 0.5;
      if (t < T) {
        const p = t / T;
        ctx.fillStyle = `rgba(0,0,0,${0.15 + p * 0.4})`;
        ellipse(ctx, h.x, h.y + 16, 8 + p * 34, 3 + p * 7);
        ctx.fill();
        emoji(ctx, '🎹', h.x, lerp(h.y - 400, h.y - 16, p * p), 78, { rot: Math.sin(t * 9) * 0.15 });
        if (Math.floor(r.time * 6) % 2) emoji(ctx, '❗', h.x + 18, h.y - 44, 22);
        return;
      }
      const q = (t - T) / (1.6 - T);
      const squash = 1 - Math.sin(Math.min(1, q * 5) * Math.PI) * 0.3;
      ctx.save();
      ctx.globalAlpha = 1 - clamp01((q - 0.75) / 0.25);
      ctx.translate(h.x, h.y + 14);
      ctx.scale(2 - squash, squash);
      emoji(ctx, '🎹', 0, -26, 78);
      ctx.restore();
      ['🎵', '🎶', '🎼', '🎵', '🎶', '🎵', '🎶', '🎼'].forEach((n, k) => {
        const ang = Math.PI * (0.1 + (k / 7) * 0.8);
        emoji(ctx, n, h.x + Math.cos(ang) * q * 130, h.y - 20 - Math.sin(ang) * q * 110, 20, { rot: Math.sin(q * 8 + k) * 0.4, alpha: 1 - q });
      });
      for (let k = -3; k <= 3; k++) {
        ctx.fillStyle = `rgba(214,170,120,${0.6 * (1 - q)})`;
        ellipse(ctx, h.x + k * 14 * (1 + q * 3), h.y + 14 - Math.abs(k) * 2, 8 + q * 14, 6 + q * 8);
        ctx.fill();
      }
    },
  },

  // Funnel cloud spinning on the horse; leaves up and to the right at the end.
  tornado: {
    dur: 2.2,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const grow = easeOut(clamp01(t / 0.35));
      const leave = clamp01((t - 1.5) / 0.7);
      const bx = h.x + leave * 180, by = h.y + 16 - leave * 40;
      ctx.save();
      ctx.globalAlpha = 1 - leave;
      for (let k = 14; k >= 0; k--) {
        const yy = by - k * 15 * grow;
        const w = (8 + k * 2 + k * k * 0.5) * (0.4 + 0.6 * grow);
        const sx = bx + Math.sin(r.time * 6 + k * 0.5) * k * 1.5;
        const c = 150 - k * 3;
        ctx.fillStyle = `rgba(${c},${c},${c + 15},0.4)`;
        ellipse(ctx, sx, yy, w, 4 + k * 0.7);
        ctx.fill();
        const st = r.time * 9 + k;
        ctx.strokeStyle = 'rgba(235,235,245,0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(sx, yy, w, 4 + k * 0.7, 0, st, st + 2.2);
        ctx.stroke();
      }
      const junk = ['🍃', '🪵', '🥕', '🍺', '🎩', '🍃', '🌿', '🧢'];
      junk.forEach((j, i) => {
        const k = (i / junk.length) * 14;
        const ang = r.time * 7 + i * 1.7;
        const w = 12 + k * 2 + k * k * 0.5;
        emoji(ctx, j, bx + Math.cos(ang) * w, by - k * 15 * grow + Math.sin(ang) * 4, 16, { rot: ang, alpha: grow });
      });
      ctx.restore();
    },
  },

  // Cowboy at the edge of the track: spins the lasso, throws it, hauls the horse in.
  lasso: {
    dur: 2.4,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const top = h.i < r.horses.length / 2;
      const ex = h.x + 90, ey = edgeY(r, h.i) + (top ? -4 : 6);
      const fade = clamp01((2.4 - t) / 0.3);
      const rise = clamp01(t / 0.15);
      const hand = { x: ex - 16, y: ey - 8 };
      ctx.strokeStyle = '#e2c08d';
      ctx.lineWidth = 2.5;
      if (t < 0.4) {
        const ang = r.time * 14;
        const lx = hand.x + Math.cos(ang) * 6, ly = hand.y - 28;
        ctx.globalAlpha = rise;
        ctx.beginPath();
        ctx.moveTo(hand.x, hand.y);
        ctx.lineTo(lx + Math.cos(ang) * 20, ly + Math.sin(ang) * 6);
        ctx.stroke();
        ellipse(ctx, lx, ly, 20, 6);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        const s = race.state[a.horseId];
        const p = clamp01((t - 0.4) / 0.2);
        let tx = h.x + 10, ty = h.y - 10, ropeA = 1;
        if (s.out) {
          const o = yankOffset(r, h.i, race.time - s.out.time);
          tx += o.dx; ty += o.dy; ropeA = o.alpha;
        }
        const lx = lerp(hand.x, tx, p), ly = lerp(hand.y - 28, ty, p) - Math.sin(p * Math.PI) * 40;
        ctx.globalAlpha = ropeA;
        ctx.beginPath();
        ctx.moveTo(hand.x, hand.y);
        ctx.quadraticCurveTo((hand.x + lx) / 2, (hand.y + ly) / 2 + (s.out ? 0 : 16), lx, ly);
        ctx.stroke();
        ellipse(ctx, lx, ly, lerp(20, 11, p), lerp(6, 13, p), 0.3 * p);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (a.opts.who) drawPerson(ctx, a.opts.who, ex, ey + (1 - rise) * 20 - 4, 34, { alpha: rise * fade, gear: 'cowboy' });
      else emoji(ctx, '🤠', ex, ey + (1 - rise) * 20, 36, { alpha: rise * fade });
    },
  },

  // Dragon flies in, breathes fire 0.4-1.15, flies off.
  dragon: {
    dur: 2.1,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const hx = h.x + 130, hy = h.y - 80;
      let x, y;
      if (t < 0.4) {
        const e = easeOut(t / 0.4);
        x = lerp(h.x + 420, hx, e); y = lerp(h.y - 320, hy, e);
      } else if (t < 1.3) {
        x = hx + Math.sin(r.time * 6) * 4; y = hy + Math.sin(r.time * 9) * 6;
      } else {
        const p = (t - 1.3) / 0.8;
        x = lerp(hx, hx + 320, p * p); y = lerp(hy, hy - 280, p * p);
      }
      if (t > 0.4 && t < 1.15) {
        const f = Math.min(1, (t - 0.4) * 8, (1.15 - t) * 8);
        const mouth = { x: x - 36, y: y + 6 };
        const g = ctx.createLinearGradient(mouth.x, mouth.y, h.x, h.y);
        g.addColorStop(0, `rgba(255,245,170,${0.85 * f})`);
        g.addColorStop(1, `rgba(255,80,0,${0.45 * f})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(mouth.x, mouth.y - 4);
        ctx.lineTo(h.x - 26, h.y - 34);
        ctx.lineTo(h.x - 26, h.y + 24);
        ctx.lineTo(mouth.x, mouth.y + 4);
        ctx.closePath();
        ctx.fill();
        for (let i = 0; i < 16; i++) {
          const u = (r.time * 1.8 + i / 16) % 1;
          const fx = lerp(mouth.x, h.x, u) + Math.sin(i * 7.3 + r.time * 20) * 6 * u;
          const fy = lerp(mouth.y, h.y - 4, u) + Math.cos(i * 3.1 + r.time * 17) * 16 * u;
          emoji(ctx, '🔥', fx, fy, 12 + u * 26, { alpha: f * (u < 0.9 ? 1 : (1 - u) * 10) });
        }
        const glow = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, 80);
        glow.addColorStop(0, `rgba(255,140,0,${0.55 * f})`);
        glow.addColorStop(1, 'rgba(255,80,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(h.x - 80, h.y - 80, 160, 160);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ellipse(ctx, x, h.y + 18, 40, 6);
      ctx.fill();
      emoji(ctx, '🐉', x, y, 80, { rot: Math.sin(r.time * 5) * 0.06 });
    },
  },

  // The ground cracks, a tentacle rises, wraps the horse and pulls it under.
  tentacle: {
    dur: 2.4,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const gy = h.y + 15;
      const open = easeOut(clamp01(t / 0.25)) * (1 - clamp01((t - 2.0) / 0.4));
      if (open <= 0) return;
      const rng = seededRng(77);
      ctx.strokeStyle = '#3a210f';
      ctx.lineWidth = 2;
      for (let k = 0; k < 7; k++) {
        const ang = rng() * Math.PI * 2, len = (40 + rng() * 40) * open;
        ctx.beginPath();
        ctx.moveTo(h.x, gy);
        ctx.lineTo(h.x + Math.cos(ang) * len * 0.5 + (rng() - 0.5) * 10, gy + Math.sin(ang) * len * 0.12);
        ctx.lineTo(h.x + Math.cos(ang) * len, gy + Math.sin(ang) * len * 0.25);
        ctx.stroke();
      }
      ctx.fillStyle = '#140b05';
      ellipse(ctx, h.x, gy, 38 * open, 10 * open);
      ctx.fill();
      ctx.strokeStyle = '#5a3418';
      ctx.lineWidth = 3;
      ctx.stroke();

      const s = race.state[a.horseId];
      const depth = s.out ? sinkDepth(race.time - s.out.time) : 0;
      const rise = easeOut(clamp01((t - 0.2) / 0.3));
      const wrap = clamp01((t - 0.5) / 0.25);
      const retreat = clamp01((t - 1.3) / 0.5);
      if (rise <= 0 || retreat >= 1) return;
      const base = { x: h.x + 22, y: gy + 4 };
      const crest = { x: h.x + 40 - wrap * 30, y: lerp(gy, h.y - 60, rise) + depth + retreat * 100 };
      const tip = { x: lerp(crest.x, h.x - 16, wrap), y: lerp(crest.y, h.y - 6, wrap) + depth * wrap + retreat * 100 };
      const c1 = { x: base.x + 30, y: base.y - 30 * rise };
      ctx.save();
      ctx.beginPath();
      ctx.rect(h.x - 200, h.y - 300, 400, gy - h.y + 300);
      ctx.clip();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.bezierCurveTo(c1.x, c1.y, crest.x + 20, crest.y, tip.x, tip.y);
      ctx.strokeStyle = '#5b2378';
      ctx.lineWidth = 15;
      ctx.stroke();
      ctx.strokeStyle = '#a45bd1';
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.fillStyle = '#f1d6ff';
      for (let u = 0.2; u < 0.95; u += 0.12) {
        const pt = bezierAt(base, c1, { x: crest.x + 20, y: crest.y }, tip, u);
        ellipse(ctx, pt.x, pt.y + 3, 2.5, 2.5);
        ctx.fill();
      }
      ctx.restore();
    },
  },

  // Balloons inflating on the saddle (the 'balloon' exit pose carries them away).
  inflate: {
    dur: 0.8,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const p = clamp01(t / 0.7);
      const back = 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
      drawBalloons(ctx, h.x, h.y - 16, back, r.time);
    },
  },

  // Drunk hobo Fredrik staggers in, winds up and sneezes on the horse (0–1.7 s);
  // then a hazmat team seals it in a containment bubble.
  sneeze: {
    dur: 9,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const who = a.opts.who;
      const fx = h.x + 46, fy = h.y - 30;          // where Fredrik ends up
      const fade = Math.min(1, (9 - t) * 1.5);
      if (t < 3.4) {
        // Stagger in from the right, swaying, bottle in hand
        const p = clamp01(t / 0.9);
        const x = lerp(h.x + 230, fx, easeOut(p));
        const sway = Math.sin(r.time * 5) * 0.25 * (t < 1.0 ? 1 : 0.4);
        const windup = t > 1.0 && t < 1.6 ? (t - 1.0) / 0.6 : 0;
        const recoil = t >= 1.6 && t < 2.0 ? Math.sin(((t - 1.6) / 0.4) * Math.PI) * 14 : 0;
        const leave = t > 2.6 ? (t - 2.6) / 0.8 : 0;
        drawPerson(ctx, who, x + recoil + leave * 200, fy - windup * 6, 32,
          { rot: sway - windup * 0.35 + recoil * 0.02, gear: 'beanie', prop: '🍾', alpha: 1 - leave });
        if (t > 0.5 && t < 1.0) emoji(ctx, '💭', x + 22, fy - 34, 18, { alpha: 0.8 });
        if (t > 1.0 && t < 1.6) {
          const said = windup < 0.5 ? 'AH…' : 'AH… AH…';
          ctx.font = `${14 + windup * 10}px ${DISPLAY_FONT}`;
          ctx.textAlign = 'center';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 5;
          ctx.strokeStyle = '#1a2a10';
          ctx.strokeText(said, x, fy - 36);
          ctx.fillStyle = '#b6ff3c';
          ctx.fillText(said, x, fy - 36);
        }
        if (t >= 1.6 && t < 2.5) drawComic(ctx, x + 6, fy - 46, 'ACHOO!', '#b6ff3c', t - 1.6, 0.9);
      }
      // The sneeze cloud: green spray and germs flying onto the horse
      if (t >= 1.6 && t < 3.2) {
        const q = (t - 1.6) / 1.6;
        for (let k = 0; k < 14; k++) {
          const u = clamp01(q * 1.6 - k * 0.04);
          if (u <= 0) continue;
          const ang = Math.PI + (k / 13 - 0.5) * 1.1;
          const d = u * 70;
          ctx.fillStyle = `rgba(150,230,60,${0.5 * (1 - q)})`;
          ctx.beginPath();
          ctx.arc(fx - 10 + Math.cos(ang) * d, fy + 10 + Math.sin(ang) * d * 0.6 + 14 * u, 6 + u * 12, 0, Math.PI * 2);
          ctx.fill();
        }
        for (let k = 0; k < 5; k++) emoji(ctx, '🦠', lerp(fx - 6, h.x + (k - 2) * 10, clamp01(q * 2)), lerp(fy + 6, h.y - 8 + (k % 2) * 10, clamp01(q * 2)), 14, { alpha: 1 - q });
      }
      // Containment: a sealed bubble, hazard tape and the hazmat team
      if (t >= 1.9) {
        const p = clamp01((t - 1.9) / 0.5);
        const grow = 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;   // overshoot pop-in
        ctx.save();
        ctx.globalAlpha *= fade;
        ctx.fillStyle = 'rgba(180,255,120,0.18)';
        ctx.strokeStyle = 'rgba(200,255,150,0.85)';
        ctx.lineWidth = 2.5;
        ellipse(ctx, h.x, h.y - 6, 40 * grow, 34 * grow);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ellipse(ctx, h.x - 16 * grow, h.y - 24 * grow, 8 * grow, 4 * grow, -0.6);
        ctx.fill();
        // Yellow and black tape around the base
        if (p >= 1) {
          for (let k = 0; k < 12; k++) {
            ctx.fillStyle = k % 2 ? '#111' : '#ffd400';
            ctx.fillRect(h.x - 48 + k * 8, h.y + 22, 8, 6);
          }
          emoji(ctx, '☣️', h.x, h.y - 46, 20 + Math.sin(r.time * 6) * 2);
          // The hazmat team arrives
          const w = clamp01((t - 2.4) / 0.7);
          emoji(ctx, '🧑‍🔬', lerp(h.x - 150, h.x - 56, easeOut(w)), h.y - 4, 26);
          emoji(ctx, '🧑‍🚒', lerp(h.x + 170, h.x + 58, easeOut(w)), h.y - 2, 26);
          if (t > 3.1) emoji(ctx, '🧴', h.x - 44, h.y - 22 - Math.abs(Math.sin(r.time * 8)) * 6, 14);
        }
        ctx.restore();
      }
    },
  },

  // Police lights washing over the horse.
  siren: {
    dur: 3,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const fade = Math.min(1, t * 4, (3 - t) * 2);
      const on = Math.floor(r.time * 6) % 2;
      const g = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, 170);
      g.addColorStop(0, on ? `rgba(255,40,40,${0.5 * fade})` : `rgba(40,110,255,${0.5 * fade})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(h.x - 170, h.y - 170, 340, 340);
      if (t > 0.9) {
        if (a.opts.who) drawPerson(ctx, a.opts.who, h.x - 38, h.y - 6, 28, { alpha: fade, gear: 'cop', prop: '🚨' });
        else emoji(ctx, '👮', h.x - 36, h.y - 4, 28, { alpha: fade });
      }
    },
  },

  // Cannon parked on the track (opts.pos, opts.lane). Fuse until 0.55, then BOOM.
  cannon: {
    dur: 1.8,
    draw(ctx, t, a, r) {
      const x = r.worldX(a.opts.pos) - r.camX - 24, y = r.laneMid(a.opts.lane);
      const T = 0.55;
      const recoil = t > T ? Math.max(0, 1 - (t - T) * 6) * 14 : 0;
      const ang = -0.45;
      const mx = x - 8 + Math.cos(ang) * 14, my = y + 6 + Math.sin(ang) * 14;
      ctx.globalAlpha = clamp01((1.8 - t) / 0.4);
      ctx.save();
      ctx.translate(x - 8, y + 6);
      ctx.rotate(ang);
      ctx.fillStyle = '#2b2b33';
      roundRect(ctx, -48 - recoil, -13, 62, 26, 9);
      ctx.fill();
      ctx.fillStyle = '#4a4a56';
      roundRect(ctx, 8 - recoil, -15, 9, 30, 3);
      ctx.fill();
      ctx.fillStyle = '#ffc83d';
      ctx.fillRect(-30 - recoil, -13, 5, 26);
      ctx.restore();
      ctx.fillStyle = '#7a4b22';
      ctx.strokeStyle = '#3a2410';
      ctx.lineWidth = 2;
      ellipse(ctx, x - 22, y + 15, 12, 12);
      ctx.fill();
      ctx.stroke();
      for (let k = 0; k < 4; k++) {
        const sa = k * (Math.PI / 4) + recoil * 0.1;
        ctx.beginPath();
        ctx.moveTo(x - 22 - Math.cos(sa) * 11, y + 15 - Math.sin(sa) * 11);
        ctx.lineTo(x - 22 + Math.cos(sa) * 11, y + 15 + Math.sin(sa) * 11);
        ctx.stroke();
      }
      if (t < T) {
        const fx = x - 8 - Math.cos(ang) * 46, fy = y + 6 - Math.sin(ang) * 46;
        emoji(ctx, '✨', fx - 4, fy + 2, 14 + Math.sin(r.time * 40) * 5);
        if (Math.floor(r.time * 4) % 2) emoji(ctx, '😬', mx + 6, my - 26, 20);
        return;
      }
      const q = (t - T) / (1.8 - T);
      const flash = ctx.createRadialGradient(mx, my, 0, mx, my, 20 + 70 * (1 - q));
      flash.addColorStop(0, `rgba(255,255,220,${1 - q})`);
      flash.addColorStop(1, 'rgba(255,150,0,0)');
      ctx.fillStyle = flash;
      ellipse(ctx, mx, my, 20 + 70 * (1 - q), 20 + 70 * (1 - q));
      ctx.fill();
      for (let k = 0; k < 7; k++) {
        const d = q * (30 + k * 14);
        ctx.fillStyle = `rgba(225,225,225,${0.65 * (1 - q)})`;
        ellipse(ctx, mx + Math.cos(ang) * d + Math.sin(k) * 8, my + Math.sin(ang) * d - q * 20, 8 + q * 22, 8 + q * 22);
        ctx.fill();
      }
      if (q < 0.3) emoji(ctx, '💥', mx + 10, my - 6, 56 * (1 - q));
    },
  },

  // Bullets crossing in extreme slow-mo with ripple trails (horse backflips over them).
  bullets: {
    dur: 1.0,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      for (let k = 0; k < 3; k++) {
        const p = (t - 0.05 - k * 0.1) / 0.6;
        if (p < 0 || p > 1) continue;
        const bx = lerp(h.x + 300, h.x - 300, p), by = h.y + 2 + k * 6 - 6;
        for (let j = 1; j <= 5; j++) {
          ctx.strokeStyle = `rgba(255,255,255,${0.55 - j * 0.1})`;
          ctx.lineWidth = 1.5;
          ellipse(ctx, bx + j * 20, by, 2 + j * 1.5, 5 + j * 3);
          ctx.stroke();
        }
        ctx.fillStyle = '#c9a227';
        ellipse(ctx, bx, by, 8, 3.5);
        ctx.fill();
        ctx.fillStyle = '#fff3b0';
        ellipse(ctx, bx - 2, by - 1, 3, 1.2);
        ctx.fill();
      }
    },
  },

  // Rainbow trail and sparkles behind a fresh unicorn.
  rainbow: {
    dur: 2.4,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const grow = easeOut(clamp01(t / 0.4)), fade = clamp01((2.4 - t) / 0.5);
      const len = 240 * grow;
      ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#0a84ff', '#af52de'].forEach((c, k) => {
        ctx.strokeStyle = c;
        ctx.globalAlpha = 0.8 * fade;
        ctx.lineWidth = 5;
        ctx.beginPath();
        for (let d = 0; d <= len; d += 8) {
          ctx.lineTo(h.x - 18 - d, h.y - 14 + k * 5 + Math.sin(d / 35 - r.time * 8) * 4);
        }
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
      for (let i = 0; i < 9; i++) {
        const d = (i * 37 + r.time * 160) % 240;
        if (d > len) continue;
        emoji(ctx, '✨', h.x - 24 - d, h.y - 28 + ((i * 13) % 44), 10 + (i % 3) * 5, { alpha: fade * (1 - d / 240) });
      }
    },
  },

  // Three glowing copies of the horse running alongside.
  clones: {
    dur: 3,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const grow = easeOut(clamp01(t / 0.3)), fade = clamp01((3 - t) / 0.4);
      const spots = [[36, -14], [-38, 13], [-70, -9]];
      const glows = ['#4fd8ff', '#ff4fd8', '#ffe14d'];
      spots.forEach(([ox, oy], k) => {
        ctx.save();
        ctx.shadowColor = glows[k];
        ctx.shadowBlur = 16;
        const x = h.x + ox * grow + Math.sin(r.time * 9 + k) * 3;
        const y = h.y + oy * grow - Math.abs(Math.sin(r.time * 14 + k * 2)) * 5;
        emoji(ctx, '🏇', x, y + 2, 42, { flip: true, alpha: (0.5 + 0.15 * Math.sin(r.time * 20 + k)) * fade });
        ctx.restore();
      });
    },
  },

  // Shockwave rings and a stopping clock (the 'timestop' weather greys the world).
  timestop: {
    dur: 2.8,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      for (let k = 0; k < 3; k++) {
        const q = (t - k * 0.12) / 0.9;
        if (q <= 0 || q >= 1) continue;
        ctx.strokeStyle = `rgba(220,235,255,${(1 - q) * 0.9})`;
        ctx.lineWidth = 2 + (1 - q) * 6;
        ellipse(ctx, h.x, h.y, q * 650, q * 450);
        ctx.stroke();
      }
      const pop = easeOut(clamp01(t / 0.25)) * clamp01((2.8 - t) / 0.3);
      if (pop <= 0) return;
      const cx = h.x, cy = h.y - 72;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(pop, pop);
      ctx.fillStyle = '#fffbe8';
      ctx.strokeStyle = '#222';
      ctx.lineWidth = 3;
      ellipse(ctx, 0, 0, 22, 22);
      ctx.fill();
      ctx.stroke();
      for (let k = 0; k < 12; k++) {
        const an = (k / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(an) * 17, Math.sin(an) * 17);
        ctx.lineTo(Math.cos(an) * 20, Math.sin(an) * 20);
        ctx.stroke();
      }
      const hand = -Math.PI / 2 + Math.min(t, 0.35) * 14;
      ctx.strokeStyle = '#d33';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(hand) * 16, Math.sin(hand) * 16);
      ctx.stroke();
      ctx.restore();
    },
  },

  // A drone flies down, drops an energy drink, flies off.
  drone: {
    dur: 1.6,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      let x, y;
      if (t < 0.5) {
        const e = easeOut(t / 0.5);
        x = lerp(h.x + 200, h.x + 8, e); y = lerp(h.y - 260, h.y - 80, e);
      } else if (t < 0.85) {
        x = h.x + 8; y = h.y - 80 + Math.sin(r.time * 20) * 2;
      } else {
        const p = (t - 0.85) / 0.75;
        x = h.x + 8 + p * p * 320; y = h.y - 80 - p * p * 260;
      }
      if (t < 0.5) emoji(ctx, '🥤', x, y + 20, 18);
      else if (t < 0.8) {
        const p = (t - 0.5) / 0.3;
        emoji(ctx, '🥤', lerp(h.x + 8, h.x + 4, p), lerp(h.y - 60, h.y - 16, p * p), 18, { rot: p * 4 });
      }
      emoji(ctx, '🚁', x, y, 36, { flip: t > 0.85 });
    },
  },

  // A giant cat peeks over the edge and swats the horse backwards.
  paw: {
    dur: 1.4,
    draw(ctx, t, a, r, race) {
      const h = animHorse(r, race, a.horseId);
      if (!h) return;
      const top = h.i < r.horses.length / 2;
      const ey = edgeY(r, h.i);
      const rise = t < 0.25 ? easeOut(t / 0.25) : t > 1.1 ? Math.max(0, 1 - (t - 1.1) / 0.3) : 1;
      emoji(ctx, '😼', h.x + 80, top ? ey + 10 - 46 * rise : ey + 60 - 60 * rise, 110, { alpha: rise });
      if (t < 0.3 || t > 0.9) return;
      const out = t < 0.55 ? easeOut((t - 0.3) / 0.25) : 1 - (t - 0.55) / 0.35;
      const sx = h.x + 140, sy = h.y + (top ? -80 : 80);
      const px = lerp(sx, h.x - 30, out), py = lerp(sy, h.y - 4, out);
      if (t < 0.6) {
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 3;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.moveTo(px + 20 + k * 18, py + (top ? -1 : 1) * (8 + k * 10));
          ctx.lineTo(px + 60 + k * 26, py + (top ? -1 : 1) * (26 + k * 16));
          ctx.stroke();
        }
      }
      emoji(ctx, '🐾', px, py, 52, { rot: -0.6 });
    },
  },

  // Whole track: a herd of cows thundering from the infield into the stands.
  stampede: {
    dur: 2,
    draw(ctx, t, a, r) {
      for (let k = 0; k < 16; k++) {
        const rng = seededRng(k + 5);
        const start = rng() * 0.6;
        const p = (t - start) / 1.1;
        if (p < 0 || p > 1) continue;
        const x = r.W * (0.08 + rng() * 0.84) + Math.sin(t * 20 + k) * 3;
        const y = lerp(r.H + 30, r.STANDS - 40, p);
        ctx.fillStyle = 'rgba(214,170,120,0.4)';
        ellipse(ctx, x, y + 26, 22, 10);
        ctx.fill();
        emoji(ctx, '🐄', x, y - Math.abs(Math.sin(t * 25 + k)) * 7, 40, { flip: k % 2 === 0 });
      }
    },
  },

  // Slot machine overlay (screen space, so it sits still while the camera zooms).
  // opts.result comes from spinSlots(): reels stop one by one, then the wins light up.
  slots: {
    dur: 3.2,
    draw(ctx, t, a, r) {
      const { grid, wins, total } = a.opts.result;
      ctx.setTransform(r.pxScale, 0, 0, r.pxScale, 0, 0);
      const W = 340, H = 214, cell = 46, gap = 6;
      const slide = t < 0.2 ? easeOut(t / 0.2) : t > 2.9 ? 1 - (t - 2.9) / 0.3 : 1;
      const x0 = r.W / 2 - W / 2, y0 = lerp(-H - 20, 14, slide);
      const stops = [0.5, 0.68, 0.86, 1.04, 1.22];
      const done = t > 1.35;

      // Cabinet
      const body = ctx.createLinearGradient(0, y0, 0, y0 + H);
      body.addColorStop(0, '#3b1a5c');
      body.addColorStop(1, '#1a0b2e');
      ctx.fillStyle = body;
      roundRect(ctx, x0, y0, W, H, 16);
      ctx.fill();
      ctx.strokeStyle = '#ffc83d';
      ctx.lineWidth = 5;
      ctx.stroke();
      for (let k = 0; k < 22; k++) {
        const lx = x0 + 14 + k * ((W - 28) / 21);
        ctx.fillStyle = (k + Math.floor(r.time * 10)) % 2 ? '#ffe98a' : '#6b4a00';
        ellipse(ctx, lx, y0 + 9, 2.6, 2.6);
        ctx.fill();
      }
      ctx.font = `22px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#2a0f00';
      ctx.strokeText('🐴 HOOF FORTUNE 🐴', x0 + W / 2, y0 + 30);
      ctx.fillStyle = '#ffc83d';
      ctx.fillText('🐴 HOOF FORTUNE 🐴', x0 + W / 2, y0 + 30);

      // Reels
      const gx = x0 + (W - (5 * cell + 4 * gap)) / 2, gy = y0 + 48;
      const strip = SLOT_SYMBOLS.map((x) => x.s);
      for (let c = 0; c < 5; c++) {
        const rx = gx + c * (cell + gap);
        ctx.fillStyle = '#fff8e6';
        roundRect(ctx, rx, gy, cell, cell * 3, 8);
        ctx.fill();
        ctx.save();
        roundRect(ctx, rx, gy, cell, cell * 3, 8);
        ctx.clip();
        if (t < stops[c]) {
          const roll = r.time * 1400 + c * 97;
          const off = roll % cell;
          for (let k = -1; k < 4; k++) {
            const sym = strip[(Math.floor(roll / cell) + k * 5 + c) % strip.length];
            emoji(ctx, sym, rx + cell / 2, gy + k * cell + off - cell / 2 + cell, 30, { alpha: 0.7 });
          }
          ctx.fillStyle = 'rgba(255,248,230,0.35)';
          ctx.fillRect(rx, gy, cell, cell * 3);
        } else {
          const since = t - stops[c];
          const bounce = since < 0.15 ? Math.sin((since / 0.15) * Math.PI) * 7 : 0;
          for (let row = 0; row < 3; row++) {
            const win = done && wins.some((w) => w.row === row && c < w.n);
            const cy = gy + row * cell + cell / 2 + bounce;
            if (win) {
              ctx.fillStyle = Math.floor(r.time * 8) % 2 ? '#ffe14d' : '#ffb000';
              ctx.fillRect(rx, gy + row * cell, cell, cell);
            }
            const pulse = win ? 1 + Math.sin(r.time * 14) * 0.12 : 1;
            emoji(ctx, grid[row][c], rx + cell / 2, cy, 30 * pulse);
          }
        }
        ctx.restore();
      }
      if (done) {
        for (const w of wins) {
          const ly = gy + w.row * cell + cell / 2;
          ctx.strokeStyle = '#ff3b6b';
          ctx.lineWidth = 4;
          ctx.shadowColor = '#ff3b6b';
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.moveTo(gx - 4, ly);
          ctx.lineTo(gx + w.n * (cell + gap) - gap + 4, ly);
          ctx.stroke();
          ctx.shadowBlur = 0;
        }
      }

      // Footer: stake, then the result
      const fy = y0 + H - 18;
      ctx.font = `18px ${DISPLAY_FONT}`;
      if (!done) {
        ctx.fillStyle = '#fff';
        ctx.fillText('BET: 3 SIPS 🍺', x0 + W / 2, fy);
      } else {
        const pop = 1 + 0.4 * Math.max(0, 1 - (t - 1.35) * 5);
        ctx.save();
        ctx.translate(x0 + W / 2, fy);
        ctx.scale(pop, pop);
        ctx.font = `22px ${DISPLAY_FONT}`;
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#000';
        const txt = total > 0 ? `WIN! HAND OUT ${total} 🍺` : 'BUST! −3 SIPS 💸';
        ctx.strokeText(txt, 0, 0);
        ctx.fillStyle = total > 0 ? '#3ddc84' : '#ff5a4e';
        ctx.fillText(txt, 0, 0);
        ctx.restore();
        if (total > 0) {
          for (let k = 0; k < 14; k++) {
            const rng = seededRng(k + 3);
            const q = ((t - 1.35) * 0.8 + rng()) % 1;
            emoji(ctx, k % 2 ? '🪙' : '💰', x0 + rng() * W, y0 + q * (H + 60) - 20, 16 + rng() * 8, { rot: q * 6, alpha: slide });
          }
        }
      }
    },
  },
};
