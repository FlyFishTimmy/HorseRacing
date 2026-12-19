// Bauble Bandits: big screen (bauble.html). The rules are in bauble-logic.js; this file
// runs the turns, plays each spin back step by step, and talks to the phones.

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const joinNames = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const DISPLAY_FONT = '"Luckiest Guy","Impact",sans-serif';
const COLOR = Object.fromEntries(BAUBLE.colors.map((c) => [c.id, c]));

// How long each kind of step takes to play (ms); long spins play faster.
const STEP_MS = { init: 1500, tick: 560, refill: 800, expand: 1400, upgrade: 1500, star: 1300, skal: 2600, cracker: 1600, sleigh: 1900, cookie: 1500, level: 1400 };
const RESULT_MS = 3800;

// ---------- State ----------
const B = {
  screen: 'lobby',
  phase: 'stake',      // stake | spinning | result
  players: [],         // { id, name, drunk, given, phone? }
  nextId: 1,
  turnIdx: 0,
  turnNo: 1,
  lastStake: {},
  stake: BAUBLE.defaultStake,
  turn: null,          // playTurn() result for the current turn
  spinIdx: 0, stepIdx: -1, stepAt: 0, stepMs: 0, speed: 1,
  V: null,             // what the board shows right now
  points: 0,           // this turn's points so far
  result: null,
  history: [],
};

const playerById = (id) => B.players.find((p) => p.id === id);
const current = () => B.players.length ? B.players[B.turnIdx % B.players.length] : null;

// ---------- Lobby ----------
function renderLobby() {
  $('#lobby-players').innerHTML = B.players.map((p) => `
    <li class="chip${p.phone && !Online.connected(p.id) ? ' away' : ''}">${p.phone ? '📱 ' : ''}${esc(p.name)}<button data-remove="${p.id}" title="Remove">✕</button></li>`).join('')
    || `<li class="hint">Add players here${Online.active ? ', or join by phone' : ''}.</li>`;
  $('#to-game').disabled = B.players.length === 0;
  renderPhonePanel();
}

$('#add-player').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#player-name').value.trim();
  if (!name || B.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return;
  B.players.push({ id: B.nextId++, name, drunk: 0, given: 0 });
  $('#player-name').value = '';
  renderLobby();
  phonesDirty();
});
$('#lobby-players').addEventListener('click', (e) => {
  const b = e.target.closest('[data-remove]');
  if (!b) return;
  const id = +b.dataset.remove;
  if (playerById(id)?.phone) Online.kick(id);
  const wasBefore = B.players.findIndex((p) => p.id === id) < B.turnIdx % Math.max(1, B.players.length);
  B.players = B.players.filter((p) => p.id !== id);
  if (wasBefore) B.turnIdx--;
  renderLobby();
  phonesDirty();
});
$('#to-game').addEventListener('click', () => { showScreen('game'); beginTurn(); });
$('#bb-lobby').addEventListener('click', () => {
  if (B.phase === 'spinning') return;
  Commentator.stop();
  showScreen('lobby');
  renderLobby();
});

function showScreen(name) {
  B.screen = name;
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== `screen-${name}`;
  if (name === 'game') resize();
  Music.play('lobby');
  phonesDirty();
}

// ---------- Turns ----------
function beginTurn() {
  const p = current();
  if (!p) return;
  B.phase = 'stake';
  B.stake = B.lastStake[p.id] ?? BAUBLE.defaultStake;
  B.result = null;
  B.points = 0;
  $('#bb-reveal').hidden = true;
  $('#bb-turn').textContent = `Turn ${B.turnNo}`;
  Music.play('lobby');
  Commentator.say(`${p.name}, your turn!`, 'big', { maxAge: 3000 });
  render();
}

function spin(stake) {
  const p = current();
  if (B.phase !== 'stake' || !p || !BAUBLE.stakes.includes(stake)) return;
  B.stake = stake;
  B.lastStake[p.id] = stake;
  B.turn = playTurn();
  B.phase = 'spinning';
  B.spinIdx = 0;
  B.points = 0;
  B.speed = 1;
  Music.play('race');
  Music.sting('go');
  startSpin();
  render();
}

function startSpin() {
  B.stepIdx = -1;
  const s = B.turn.spins[B.spinIdx];
  const names = s.steps[0].bandits.map((b) => b.name);
  if (B.spinIdx === 0) Commentator.say(`Let loose: ${joinNames(names)}!`, 'event', { maxAge: 3000 });
  else Commentator.say(`Bonus spin ${B.spinIdx}! ${joinNames(names)} are back for more!`, 'big', { maxAge: 3500 });
  nextStep(performance.now());
}

function nextStep(now) {
  const spinData = B.turn.spins[B.spinIdx];
  B.stepIdx++;
  const step = spinData.steps[B.stepIdx];
  if (!step) {
    if (B.spinIdx + 1 < B.turn.spins.length) {
      B.spinIdx++;
      return startSpin();
    }
    return finishTurn();
  }
  const long = spinData.steps.length > 90 ? 0.7 : spinData.steps.length > 55 ? 0.85 : 1;
  B.stepAt = now;
  B.stepMs = (step.t === 'init' ? reelMs(step.size) : STEP_MS[step.t] * long) * B.speed;
  applyStep(step, now);
}

function finishTurn() {
  const p = current();
  const sips = baublePayout(B.points, B.stake);
  const kind = sips > 0 ? 'give' : 'drink';
  if (p) {
    if (kind === 'give') p.given += sips; else p.drunk += B.stake;
    Online.send(p.id, { t: 'alert', [kind]: kind === 'give' ? sips : B.stake, icon: kind === 'give' ? '🎁' : '🍺', text: `${B.points} points${B.turn.bonus ? ' with the Juleaften bonus' : ''}` });
  }
  B.result = { name: p?.name || '?', kind, sips: kind === 'give' ? sips : B.stake, points: B.points, bonus: B.turn.bonus };
  B.history.unshift(B.result);
  B.history.length = Math.min(B.history.length, 10);
  B.phase = 'result';
  Music.play('lobby');
  if (kind === 'give') {
    Music.sting(sips >= 8 ? 'fanfare' : 'coins');
    Commentator.say(`${B.points} points! ${p?.name} hands out ${sips}!`, 'big');
  } else {
    Music.sting('sad');
    Commentator.say(`Only ${B.points} points. ${p?.name}, drink ${B.stake}!`, 'big');
  }
  const r = B.result;
  $('#bb-reveal').innerHTML = `
    <div class="rk-card ${kind}${sips >= 8 ? ' top' : ''}">
      ${r.bonus ? '<div class="what">🌟 With the Juleaften bonus!</div>' : ''}
      <div class="who">${esc(r.name)}</div>
      <div class="what">${r.points} points with ${plural(B.stake, 'sip')} at stake</div>
      <div class="verdict">${kind === 'give' ? `HAND OUT ${sips} 🫵` : `DRINK ${B.stake} 🍺`}</div>
      <div class="step">click to continue</div>
    </div>`;
  $('#bb-reveal').hidden = false;
  render();
  clearTimeout(finishTurn.timer);
  finishTurn.timer = setTimeout(nextTurn, RESULT_MS);
}

function nextTurn() {
  clearTimeout(finishTurn.timer);
  if (B.phase !== 'result') return;
  B.turnIdx = (B.turnIdx + 1) % Math.max(1, B.players.length);
  B.turnNo++;
  beginTurn();
}
$('#bb-reveal').addEventListener('click', nextTurn);

$('#bb-spin').addEventListener('click', () => spin(B.stake));
$('#bb-skip').addEventListener('click', () => {
  if (B.phase !== 'stake') return;
  B.turnIdx = (B.turnIdx + 1) % Math.max(1, B.players.length);
  beginTurn();
});
$('#bb-fast').addEventListener('click', () => { B.speed = 0.3; });
$('#bb-stake').addEventListener('click', (e) => {
  const b = e.target.closest('[data-stake]');
  if (!b || B.phase !== 'stake') return;
  B.stake = Number(b.dataset.stake);
  render();
});

// The spin starts like a slot machine: the columns roll, stop one by one from the left,
// then the bandits drop in. Times in ms from the start of the spin.
const REEL = { spin: 900, perColumn: 330, dropGap: 260, drop: 380 };
const reelStop = (c) => REEL.spin + c * REEL.perColumn;
const banditDrop = (n, i) => reelStop(n - 1) + 250 + i * REEL.dropGap;
const reelMs = (n) => banditDrop(n, BAUBLE.bandits - 1) + REEL.drop + 450;

// Points needed before the current stake hands out at least 1 sip.
function pointsToWin() {
  let p = B.points;
  while (baublePayout(p, B.stake) === 0) p++;
  return p;
}

// ---------- Board state as shown ----------
function applyStep(step, now) {
  const V = B.V;
  switch (step.t) {
    case 'init': {
      const n = step.size;
      const sp = B.speed;
      const stops = Array.from({ length: n }, (_, c) => now + reelStop(c) * sp);
      B.V = {
        size: n,
        cells: step.grid.map((row) => row.map((x) => x && { sym: x, born: -1e9 })),
        bandits: step.bandits.map((b, i) => ({ ...b, fx: b.c, fy: b.r, tx: b.c, ty: b.r, got: 0, mult: 1, count: 0, dropAt: now + banditDrop(n, i) * sp })),
        stars: 0, pops: [], banner: null, bornAt: now, blast: null, sleigh: null, shake: 0,
        // What rolls past on each reel: random baubles (and the odd special) for show.
        reel: { start: now, stops, stopped: 0, strips: Array.from({ length: n }, () => Array.from({ length: 14 }, () => randomSymbol(Math.random))) },
      };
      break;
    }
    case 'tick': {
      // Bandits that sit this step out stay put (no replaying their last hop).
      for (const b of V.bandits) { b.fx = b.tx; b.fy = b.ty; }
      const lands = now + B.stepMs * 0.75;   // when a hopping bandit touches down
      for (const m of step.moves) {
        const b = V.bandits[m.i];
        b.tx = m.c; b.ty = m.r;
        const cell = V.cells[m.r][m.c];
        if (cell) {
          // The bauble stays until the bandit lands on it, then pops.
          cell.takenAt = lands;
          V.pops.push({ sym: cell.sym, r: m.r, c: m.c, at: lands, gain: m.gain, color: b.color });
        }
        if (m.gain) { B.points += m.gain; b.got += m.gain; b.count++; }
        if (m.special === 'wild') {
          V.banner = { text: `🦌 RUDOLPH! +${m.gain} TO ${b.name.toUpperCase()}`, color: '#ffb3a8', at: now };
          Music.sting('coins');
        }
      }
      liveDirty();
      break;
    }
    case 'cracker': {
      const b = V.bandits[step.i];
      V.blast = { r: step.r, c: step.c, at: now };
      V.shake = 1;
      for (const [r, c, gain, bi] of step.hits) {
        const cell = V.cells[r][c];
        if (cell) V.pops.push({ sym: cell.sym, r, c, at: now, gain, color: bi >= 0 ? V.bandits[bi].color : null });
        V.cells[r][c] = null;
        if (bi >= 0) { B.points += gain; V.bandits[bi].got += gain; V.bandits[bi].count++; }
      }
      const total = step.hits.reduce((t, h) => t + h[2], 0);
      V.banner = { text: `🧨 CRACKER! +${total}`, color: '#ffb35c', at: now };
      Music.sting('boom');
      Commentator.say(`${b.name} pulls a Christmas cracker! Boom!`, 'event', { maxAge: 2500 });
      liveDirty();
      break;
    }
    case 'sleigh': {
      const b = V.bandits[step.i];
      V.sleigh = { row: step.row, at: now, color: b.color };
      const n = V.size;
      for (const [r, c, sym] of step.cells) {
        const cell = V.cells[r][c];
        V.cells[r][c] = { sym, born: cell?.born ?? now, prev: cell?.sym.color, paintAt: now + 300 + (c / n) * 1200 };
      }
      V.banner = { text: `🛷 SANTA PAINTS A ROW ${COLOR[b.color].name.toUpperCase()}!`, color: COLOR[b.color].light, at: now };
      Music.sting('fanfare');
      Commentator.say(`Santa's sleigh! A whole row turns ${COLOR[b.color].name} for ${b.name}!`, 'event', { maxAge: 3000 });
      break;
    }
    case 'cookie': {
      const b = V.bandits[step.i];
      for (const [r, c, sym] of step.cells) {
        const cell = V.cells[r][c];
        V.cells[r][c] = { sym, born: cell?.born ?? now, glowAt: now };
      }
      V.banner = { text: `🍪 GINGERBREAD! ${COLOR[step.color].name.toUpperCase()} +1`, color: COLOR[step.color].light, at: now };
      Music.sting('coins');
      Commentator.say(`Gingerbread! Every ${COLOR[step.color].name} bauble is worth one more!`, 'event', { maxAge: 3000 });
      break;
    }
    case 'level': {
      const b = V.bandits[step.i];
      b.level = step.level;
      b.levelAt = now;
      V.banner = { text: `⬆️ ${b.name.toUpperCase()} LEVEL ${step.level}!`, color: COLOR[b.color].light, at: now };
      Music.sting('fanfare');
      Commentator.say(`${b.name} levels up! ${COLOR[b.color].name} baubles now count ${step.level} times!`, 'event', { maxAge: 3000 });
      break;
    }
    case 'refill':
    case 'expand':
      for (const [r, c, sym] of step.cells) V.cells[r][c] = { sym, born: now + Math.random() * 120 };
      if (step.t === 'expand') {
        V.size = step.size;
        V.banner = { text: 'THE GRID GROWS! ❄️', color: '#8cd8ff', at: now };
        Music.sting('coins');
      }
      break;
    case 'upgrade': {
      const b = V.bandits[step.i];
      b.mult = step.mult;
      V.banner = { text: `🎁 ${b.name.toUpperCase()}'S ${COLOR[step.color].name.toUpperCase()} ×${step.mult}!`, color: COLOR[step.color].light, at: now };
      Music.sting('coins');
      Commentator.say(`A present! ${b.name}'s ${COLOR[step.color].name} baubles are worth ${step.mult === 2 ? 'double' : `${step.mult} times`}!`, 'event', { maxAge: 3000 });
      break;
    }
    case 'star':
      V.stars = step.stars;
      V.banner = { text: step.stars >= BAUBLE.starsForBonus ? '🌟 JULEAFTEN BONUS! 🌟' : `🌟 STAR ${step.stars} of ${BAUBLE.starsForBonus}`, color: '#ffe08a', at: now };
      Music.sting(step.stars >= BAUBLE.starsForBonus ? 'fanfare' : 'beep');
      if (step.stars === BAUBLE.starsForBonus) Commentator.say(`Three stars! Juleaften bonus: ${BAUBLE.bonusSpins} free spins on the big grid!`, 'big');
      break;
    case 'skal':
      V.banner = { text: '🍺 SKÅL! EVERYONE DRINKS 1 🍺', color: '#ffd76a', at: now, big: true };
      for (const p of B.players) p.drunk += 1;
      Online.broadcast({ t: 'alert', drink: 1, icon: '🍺', text: 'SKÅL! Everyone drinks 1' });
      Music.sting('fanfare');
      Commentator.say('SKÅL! Everyone drinks one!', 'big');
      render();
      break;
  }
}

// ---------- Bottom row and buttons ----------
function render() {
  const p = current();
  const ph = B.phase;
  const local = p && !(p.phone && Online.connected(p.id));
  $('#bb-stake').hidden = ph !== 'stake' || !p;
  $('#bb-stake').innerHTML = `<span class="label">Stake</span>${BAUBLE.stakes.map((s) => `<button class="btn ${s === B.stake ? 'btn-gold' : 'btn-ghost'}" data-stake="${s}">${s}</button>`).join('')}`;
  $('#bb-spin').hidden = ph !== 'stake';
  $('#bb-spin').textContent = local ? `🎰 SPIN (${plural(B.stake, 'sip')})` : `🎰 Spin for ${p?.name} (${B.stake})`;
  $('#bb-skip').hidden = ph !== 'stake';
  $('#bb-fast').hidden = ph !== 'spinning';
  $('#bb-lobby').disabled = ph === 'spinning';
  $('#bb-players').innerHTML = B.players.map((x) => `
    <div class="rk-bet${x === p ? ' bb-current' : ''}">
      <span class="n">${x.phone ? '📱 ' : ''}${esc(x.name)}</span>
      <span class="s">🍺 ${x.drunk} · 🫵 ${x.given}</span>
    </div>`).join('');
  $('#bb-history').innerHTML = B.history.map((r) => `<span class="${r.kind === 'give' ? 'high' : 'low'}">${esc(r.name)} ${r.kind === 'give' ? `+${r.sips}` : `🍺${r.sips}`}</span>`).join('');
  phonesDirty();
}

// ---------- Phones ----------
let phonesPending = false;
function phonesDirty() {
  if (phonesPending || !Online.conns.size) return;
  phonesPending = true;
  setTimeout(() => {
    phonesPending = false;
    for (const p of B.players) if (Online.connected(p.id)) Online.send(p.id, phoneState(p));
  }, 30);
}
let liveAt = 0;
function liveDirty() {
  const now = performance.now();
  if (now - liveAt < 200 || !Online.conns.size) return;
  liveAt = now;
  Online.broadcast({ t: 'live', points: B.points, sips: baublePayout(B.points, B.stake) });
}

function phoneState(p) {
  const cur = current();
  return {
    t: 'state',
    screen: B.screen,
    phase: B.phase,
    turnNo: B.turnNo,
    me: { name: p.name, drunk: p.drunk, given: p.given },
    current: cur ? { name: cur.name, me: cur === p } : null,
    stakes: BAUBLE.stakes,
    stake: B.lastStake[p.id] ?? BAUBLE.defaultStake,
    curStake: B.stake,
    points: B.points,
    sips: baublePayout(B.points, B.stake),
    result: B.phase === 'result' ? { ...B.result, me: cur === p } : null,
    upNext: B.players.length > 1 ? B.players[(B.turnIdx + 1) % B.players.length].name : null,
  };
}

Online.prefix = BAUBLE.prefix;
Online.phonePage = 'bauble-phone.html';
Online.handlers = {
  hello(msg) {
    const pid = String(msg.pid || '').slice(0, 64);
    let name = String(msg.name || '').trim().slice(0, 16);
    if (!pid || !name) return null;
    let p = B.players.find((x) => x.phone === pid);
    if (p) return p;
    const taken = (n) => B.players.some((x) => x.name.toLowerCase() === n.toLowerCase());
    for (let k = 2; taken(name); k++) name = `${String(msg.name).trim().slice(0, 13)} ${k}`;
    p = { id: B.nextId++, name, drunk: 0, given: 0, phone: pid };
    B.players.push(p);
    return p;
  },
  joined(p) {
    if (B.screen === 'lobby') renderLobby(); else render();
    Online.send(p.id, phoneState(p));
  },
  left() { if (B.screen === 'lobby') renderLobby(); else render(); },
  message(id, msg) {
    const p = playerById(id);
    if (!p || B.screen !== 'game' || p !== current() || B.phase !== 'stake') return;
    const stake = Math.floor(Number(msg.stake));
    if (!BAUBLE.stakes.includes(stake)) return;
    if (msg.t === 'stake') { B.stake = stake; render(); }
    if (msg.t === 'spin') spin(stake);
  },
  status() { renderPhonePanel(); },
};

function renderPhonePanel() {
  const el = $('#phone-panel');
  $('#bb-room').innerHTML = Online.status === 'open' ? `Join: <b>${Online.code}</b>` : '';
  if (!el) return;
  if (!Online.active && Online.status !== 'error' && Online.status !== 'unavailable') {
    el.innerHTML = '<button id="phones-on" class="btn">📱 Let phones join</button>';
    return;
  }
  if (Online.status !== 'open') {
    el.innerHTML = Online.status === 'starting'
      ? '<div class="hint">Opening a room…</div>'
      : `<div class="hint">${esc(Online.error)}</div><button id="phones-on" class="btn">Try again</button>`;
    return;
  }
  const url = Online.joinUrl();
  let qr = '';
  if (typeof qrcode !== 'undefined') {
    const q = qrcode(0, 'M');
    q.addData(url);
    q.make();
    qr = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  }
  const n = B.players.filter((p) => p.phone && Online.connected(p.id)).length;
  el.innerHTML = `
    <div class="join-box">
      <div class="join-qr">${qr}</div>
      <div class="join-info">
        <div class="label">Room code</div>
        <div class="join-code">${Online.code}</div>
        <div class="join-url">${esc(url.replace(/^https?:\/\//, ''))}</div>
        <div class="hint">${plural(n, 'phone')} connected</div>
        ${location.protocol === 'file:' ? '<div class="join-warn">Phones can only open the join page once the game is online (e.g. GitHub Pages).</div>' : ''}
        <button id="phones-off" class="btn btn-ghost">Close the room</button>
      </div>
    </div>`;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#phones-on')) { Online.stop(); Online.start(); renderPhonePanel(); }
  if (e.target.closest('#phones-off')) {
    if (!confirm('Close the room? Phones will be disconnected.')) return;
    Online.stop();
    renderLobby();
  }
});

// ---------- Drawing ----------
const canvas = $('#bb-canvas');
const ctx = canvas.getContext('2d');
const W = 960, H = 560;
const BOARD = { x: 40, y: 40, size: 480 };
const FLAKES = Array.from({ length: 70 }, (_, i) => [(i * 131.7) % W, (i * 57.3) % H, 0.8 + (i % 4) * 0.5, i]);

function resize() {
  const cssW = canvas.parentElement.clientWidth;
  const dpr = window.devicePixelRatio || 1;
  canvas.style.height = `${(cssW * H) / W}px`;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(((cssW * H) / W) * dpr);
}
window.addEventListener('resize', resize);

function emoji(ch, x, y, size, alpha = 1, rot = 0) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.font = `${Math.round(size)}px ${EMOJI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';   // Safari tints emoji with the current fill
  ctx.fillText(ch, 0, 0);
  ctx.restore();
}

function text(str, x, y, size, color, align = 'center', font = DISPLAY_FONT) {
  ctx.font = `${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillText(str, x, y + Math.max(1, size * 0.07));
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const ease = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

function drawBauble(x, y, rad, color, value, alpha = 1, scale = 1) {
  const c = COLOR[color];
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#c9b27a';   // cap and loop
  ctx.fillRect(-rad * 0.22, -rad * 1.12, rad * 0.44, rad * 0.26);
  ctx.strokeStyle = '#c9b27a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, -rad * 1.2, rad * 0.14, 0, Math.PI * 2);
  ctx.stroke();
  const g = ctx.createRadialGradient(-rad * 0.35, -rad * 0.35, rad * 0.1, 0, 0, rad);
  g.addColorStop(0, c.light);
  g.addColorStop(0.55, c.fill);
  g.addColorStop(1, shade(c.fill));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rad, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';   // shine
  ctx.beginPath();
  ctx.ellipse(-rad * 0.38, -rad * 0.42, rad * 0.22, rad * 0.13, -0.7, 0, Math.PI * 2);
  ctx.fill();
  if (value > 1) text(String(value), 0, rad * 0.12, rad * 0.95, '#fff');
  ctx.restore();
}

function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(v * 0.45);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function drawHat(x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = '#d42a20';
  ctx.beginPath();
  ctx.moveTo(-10, 0);
  ctx.quadraticCurveTo(-3, -20, 12, -12);
  ctx.lineTo(9, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff';
  roundRect(-11.5, -2, 23, 6, 3);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(12.5, -12, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function draw(now) {
  if (!canvas.width) resize();
  const s = canvas.width / W;
  const time = now / 1000;
  ctx.setTransform(s, 0, 0, s, 0, 0);

  // Cosy night background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1a0f2e');
  bg.addColorStop(1, '#0d2a22');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  for (const [x, y, r, i] of FLAKES) {
    ctx.beginPath();
    ctx.arc((x + Math.sin(time * 0.7 + i) * 14 + W) % W, (y + time * (14 + r * 8)) % H, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Garland with lights along the top
  for (let x = -10; x < W + 20; x += 26) {
    ctx.fillStyle = '#1d5e30';
    ctx.beginPath();
    ctx.arc(x, 6 + Math.sin(x / 60) * 3, 14, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let k = 0; k < 24; k++) {
    const x = 20 + k * 40;
    const on = Math.floor(time * 2 + k * 0.6) % 3 !== 0;
    const col = ['#ff3b30', '#ffd60a', '#34c759', '#0a84ff', '#ff9f0a'][k % 5];
    if (on) { ctx.fillStyle = col + '55'; ctx.beginPath(); ctx.arc(x, 20, 8, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = on ? col : '#3a3a3a';
    ctx.beginPath();
    ctx.ellipse(x, 20, 3.4, 4.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const V = B.V;
  const p = current();
  // Board (shakes when a cracker goes off)
  ctx.save();
  if (V?.shake > 0) {
    V.shake = Math.max(0, V.shake - 0.04);
    ctx.translate((Math.random() - 0.5) * 14 * V.shake, (Math.random() - 0.5) * 14 * V.shake);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  roundRect(BOARD.x - 10, BOARD.y - 10, BOARD.size + 20, BOARD.size + 20, 18);
  ctx.fill();
  if (V) {
    const n = V.size, cs = BOARD.size / n;
    const cx = (c) => BOARD.x + c * cs + cs / 2, cy = (r) => BOARD.y + r * cs + cs / 2;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      ctx.fillStyle = (r + c) % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.09)';
      roundRect(BOARD.x + c * cs + 2, BOARD.y + r * cs + 2, cs - 4, cs - 4, 8);
      ctx.fill();
    }
    const reel = V.reel;
    if (reel) {
      // Click as each reel stops.
      const reels = reel.stops.length;   // the grid can grow later; new columns have no reel
      while (reel.stopped < reels && now >= reel.stops[reel.stopped]) {
        reel.stopped++;
        Music.sting('beep');
        if (reel.stopped === reels) Music.sting('coins');
      }
      ctx.save();
      roundRect(BOARD.x, BOARD.y, BOARD.size, BOARD.size, 12);
      ctx.clip();
      for (let c = 0; c < reels; c++) {
        if (now >= reel.stops[c]) continue;
        // A rolling column: symbols scroll down fast, slightly stretched and faded.
        const el = (now - reel.start) / 55;
        const off = (el % 1) * cs;
        const strip = reel.strips[c];
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(BOARD.x + c * cs + 2, BOARD.y, cs - 4, BOARD.size);
        for (let r = -1; r <= n; r++) {
          const sym = strip[(((r - Math.floor(el)) % strip.length) + strip.length * 100) % strip.length];
          const y = cy(r) + off;
          ctx.save();
          ctx.translate(cx(c), y);
          ctx.scale(0.9, 1.35);
          if (sym.kind === 'bauble') drawBauble(0, 0, cs * 0.3, sym.color, 0, 0.75);
          else emoji(SPECIAL_ICON[sym.kind], 0, 0, cs * 0.5, 0.75);
          ctx.restore();
        }
      }
      // Shading at the top and bottom, like a slot window
      const g = ctx.createLinearGradient(0, BOARD.y, 0, BOARD.y + BOARD.size);
      g.addColorStop(0, 'rgba(0,0,0,0.45)');
      g.addColorStop(0.12, 'rgba(0,0,0,0)');
      g.addColorStop(0.88, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = g;
      ctx.fillRect(BOARD.x, BOARD.y, BOARD.size, BOARD.size);
      ctx.restore();
    }
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const cell = V.cells[r][c];
      if (!cell) continue;
      const stopAt = reel && c < reel.stops.length ? reel.stops[c] : -1e9;
      if (now < stopAt) continue;          // this reel is still rolling
      if (cell.takenAt && now >= cell.takenAt) continue;   // grabbed
      const k = ease((now - cell.born) / 380);
      // A stopping reel overshoots a little and bounces back.
      const bt = (now - stopAt) / 320;
      const bounce = bt < 1 ? Math.sin(bt * Math.PI) * cs * 0.16 * (1 - bt) : 0;
      const y = cy(r) - (1 - k) * cs * 1.2 + bounce;
      const a = Math.max(0, Math.min(1, (now - cell.born) / 150 + 0.2));
      if (cell.sym.kind === 'bauble') {
        const b = V.bandits.find((x) => x.color === cell.sym.color);
        const painting = cell.paintAt && now < cell.paintAt;
        const color = painting ? cell.prev : cell.sym.color;
        const owner = V.bandits.find((x) => x.color === color);
        const glow = cell.glowAt ? Math.max(0, 1 - (now - cell.glowAt) / 900) : 0;
        if (glow) {
          ctx.fillStyle = `rgba(255,224,138,${glow * 0.6})`;
          ctx.beginPath(); ctx.arc(cx(c), y, cs * 0.46, 0, Math.PI * 2); ctx.fill();
        }
        if (cell.paintAt && !painting && now - cell.paintAt < 400) {
          ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - (now - cell.paintAt) / 400)})`;
          ctx.beginPath(); ctx.arc(cx(c), y, cs * 0.44, 0, Math.PI * 2); ctx.fill();
        }
        drawBauble(cx(c), y + cs * 0.06, cs * 0.3, color, cell.sym.value * (owner ? owner.level * owner.mult : 1), a, 1 + glow * 0.25);
      } else if (cell.sym.kind === 'wild') {
        ctx.fillStyle = `hsla(${(time * 120 + r * 40 + c * 40) % 360},90%,60%,0.55)`;
        ctx.beginPath(); ctx.arc(cx(c), y, cs * 0.36, 0, Math.PI * 2); ctx.fill();
        emoji('🦌', cx(c), y, cs * 0.5, a);
      } else {
        emoji(SPECIAL_ICON[cell.sym.kind], cx(c), y, cs * 0.55 * (1 + 0.06 * Math.sin(time * 4 + r + c)), a);
      }
    }
    // Grabbed baubles: pop and a floating "+N"
    V.pops = V.pops.filter((pp) => now - pp.at < 900);
    for (const pp of V.pops) {
      if (now < pp.at) continue;
      const t = (now - pp.at) / 900;
      if (pp.sym.kind === 'bauble' && pp.sym.color) drawBauble(cx(pp.c), cy(pp.r) - t * 12, cs * 0.3, pp.sym.color, 0, Math.max(0, 1 - t * 2), 1 + t * 0.35);
      else if (pp.sym.kind === 'dust') emoji('💨', cx(pp.c) + cs * 0.3, cy(pp.r) + cs * 0.25, cs * 0.4 * (1 + t), 1 - t);
      else emoji(SPECIAL_ICON[pp.sym.kind], cx(pp.c), cy(pp.r) - t * 30, cs * 0.55 * (1 + t), 1 - t);
      if (pp.gain) text(`+${pp.gain}`, cx(pp.c), cy(pp.r) - 10 - t * 34, 22, COLOR[pp.color]?.light || '#fff');
    }
    // Cracker blast
    if (V.blast && now - V.blast.at < 900) {
      const t = (now - V.blast.at) / 900;
      const bx = cx(V.blast.c), by = cy(V.blast.r);
      ctx.fillStyle = `rgba(255,190,80,${0.55 * (1 - t)})`;
      ctx.beginPath(); ctx.arc(bx, by, cs * (0.5 + t * 1.3), 0, Math.PI * 2); ctx.fill();
      for (let k = 0; k < 10; k++) {
        const a2 = (k / 10) * Math.PI * 2;
        emoji(k % 2 ? '✨' : '💥', bx + Math.cos(a2) * cs * 1.3 * t, by + Math.sin(a2) * cs * 1.3 * t, cs * 0.4 * (1 - t * 0.5), 1 - t);
      }
    }
    // Santa's sleigh flying over a row
    if (V.sleigh && now - V.sleigh.at < 1800) {
      const t = (now - V.sleigh.at) / 1500;
      const sx = BOARD.x - 80 + t * (BOARD.size + 160);
      const sy = cy(V.sleigh.row) - cs * 0.55 + Math.sin(t * 10) * 4;
      ctx.fillStyle = COLOR[V.sleigh.color].light + '55';
      ctx.fillRect(BOARD.x, cy(V.sleigh.row) - cs / 2, Math.max(0, Math.min(BOARD.size, sx - BOARD.x)), cs);
      for (let k = 1; k < 6; k++) emoji('✨', sx - k * 26, sy + Math.sin(k + time * 9) * 8, 14, 1 - k / 6);
      emoji('🦌', sx + 58, sy, cs * 0.5);
      emoji('🛷', sx, sy, cs * 0.6);
      emoji('🎅', sx - 2, sy - cs * 0.28, cs * 0.42);
    }
    // Bandits
    const k = Math.min(1, (now - B.stepAt) / Math.max(60, B.stepMs * 0.75));
    for (const b of V.bandits) {
      const step = B.turn?.spins[B.spinIdx]?.steps[B.stepIdx];
      const moving = step?.t === 'tick';
      if (b.dropAt && now < b.dropAt) continue;   // not dropped in yet
      const dt = b.dropAt ? (now - b.dropAt) / REEL.drop : 2;
      if (dt < 1.6 && !b.thud && dt >= 1) { b.thud = true; V.pops.push({ sym: { kind: 'dust' }, r: b.ty, c: b.tx, at: now, gain: 0 }); }
      const drop = dt < 1 ? (1 - dt * dt) * cs * 3.2 : 0;
      const x = cx(moving ? b.fx + (b.tx - b.fx) * k : b.tx);
      const y = cy(moving ? b.fy + (b.ty - b.fy) * k : b.ty) - (moving ? Math.sin(k * Math.PI) * cs * 0.18 : 0) - drop;
      const rad = cs * 0.4;
      ctx.fillStyle = COLOR[b.color].fill;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      emoji(b.face, x, y + rad * 0.06, rad * 1.25);
      drawHat(x - rad * 0.02, y - rad * 0.5, rad / 24);
      if (b.levelAt && now - b.levelAt < 1000) {
        const t = (now - b.levelAt) / 1000;
        ctx.strokeStyle = `rgba(255,224,138,${1 - t})`;
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(x, y, rad * (1 + t), 0, Math.PI * 2); ctx.stroke();
      }
      if (b.level > 1) {
        ctx.fillStyle = '#ffc83d';
        ctx.beginPath(); ctx.arc(x + rad * 0.78, y + rad * 0.5, rad * 0.32, 0, Math.PI * 2); ctx.fill();
        text(String(b.level), x + rad * 0.78, y + rad * 0.52, rad * 0.42, '#3a2500');
      }
      ctx.font = `${Math.max(10, Math.round(cs * 0.17))}px ${DISPLAY_FONT}`;
      const w = ctx.measureText(b.name).width + 10;
      ctx.fillStyle = 'rgba(10,15,25,0.85)';
      roundRect(x - w / 2, y + rad - 4, w, cs * 0.22, 6);
      ctx.fill();
      text(b.name, x, y + rad - 4 + cs * 0.11, Math.max(10, Math.round(cs * 0.17)), '#fff');
    }
  } else {
    emoji('🎁', BOARD.x + BOARD.size / 2, BOARD.y + BOARD.size / 2 - 30, 110);
  }
  ctx.restore();

  // Side panel
  const px = 560, pw = 370;
  ctx.fillStyle = 'rgba(8,14,24,0.65)';
  roundRect(px, 30, pw, H - 60, 18);
  ctx.fill();
  if (p) {
    text(B.turn && B.spinIdx > 0 && B.phase === 'spinning' ? `BONUS SPIN ${B.spinIdx} of ${BAUBLE.bonusSpins}` : B.phase === 'stake' ? 'YOUR TURN' : 'SPINNING', px + pw / 2, 62, 20, B.spinIdx > 0 && B.phase === 'spinning' ? '#ffe08a' : 'rgba(255,255,255,0.6)');
    text(p.name, px + pw / 2, 100, 40, '#ffc83d');
    text(`${plural(B.stake, 'sip')} at stake`, px + pw / 2, 136, 18, 'rgba(255,255,255,0.75)', 'center', '"Rubik",sans-serif');
  }
  if (B.phase === 'stake') {
    text('Pick a stake and', px + pw / 2, 230, 26, '#fff');
    text('hit SPIN!', px + pw / 2, 266, 34, '#7dffb0');
    emoji('🎰', px + pw / 2, 350, 80 + Math.sin(time * 3) * 4);
  } else if (V) {
    text(String(B.points), px + pw / 2, 196, 64, '#fff');
    text('POINTS', px + pw / 2, 236, 18, 'rgba(255,255,255,0.6)');
    const sips = baublePayout(B.points, B.stake);
    text(sips > 0 ? `HAND OUT ${sips}` : `${pointsToWin() - B.points} more to win`, px + pw / 2, 270, 24, sips > 0 ? '#7dffb0' : '#ff9f9f');
    // Stars
    for (let i = 0; i < BAUBLE.starsForBonus; i++) {
      emoji('⭐', px + pw / 2 + (i - 1) * 40, 310, 28, B.spinIdx > 0 || i < V.stars ? 1 : 0.2);
    }
    // Bandit list
    V.bandits.forEach((b, i) => {
      const y = 360 + i * 40;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      roundRect(px + 16, y - 17, pw - 32, 34, 10);
      ctx.fill();
      ctx.fillStyle = COLOR[b.color].fill;
      ctx.beginPath();
      ctx.arc(px + 38, y, 13, 0, Math.PI * 2);
      ctx.fill();
      emoji(b.face, px + 38, y + 1, 18);
      text(b.name, px + 60, y - 4, 17, '#fff', 'left');
      // progress to the next level
      const per = BAUBLE.levelEvery;
      const prog = b.level >= BAUBLE.maxLevel ? 1 : Math.min(1, (b.count - per * (b.level - 1)) / per);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      roundRect(px + 60, y + 9, 120, 5, 2.5); ctx.fill();
      ctx.fillStyle = COLOR[b.color].light;
      roundRect(px + 60, y + 9, 120 * Math.max(0, prog), 5, 2.5); ctx.fill();
      text(`Lv${b.level}`, px + 190, y + 11, 12, 'rgba(255,255,255,0.7)', 'left');
      const mult = b.level * b.mult;
      if (mult > 1) text(`×${mult}`, px + pw - 80, y + 1, 18, COLOR[b.color].light, 'right');
      text(String(b.got), px + pw - 30, y + 1, 20, COLOR[b.color].light, 'right');
    });
  }

  // Banner over the board
  if (V?.banner) {
    const t = (now - V.banner.at) / 1000;
    if (t < (V.banner.big ? 2.2 : 1.4)) {
      const sc = 1 + Math.max(0, 0.4 - t) * 1.2;
      ctx.save();
      ctx.translate(BOARD.x + BOARD.size / 2, BOARD.y + 44);
      ctx.scale(sc, sc);
      ctx.font = `${V.banner.big ? 34 : 28}px ${DISPLAY_FONT}`;
      const w = ctx.measureText(V.banner.text).width + 40;
      ctx.fillStyle = 'rgba(10,12,24,0.88)';
      roundRect(-w / 2, -30, w, 60, 18);
      ctx.fill();
      text(V.banner.text, 0, 1, V.banner.big ? 34 : 28, V.banner.color);
      ctx.restore();
    }
  }
}

// ---------- Loop ----------
function frame(now) {
  if (B.phase === 'spinning' && B.turn && now - B.stepAt >= B.stepMs) nextStep(now);
  draw(now);
  requestAnimationFrame(frame);
}

// ---------- Sound and voice buttons ----------
function renderVoiceBtn() {
  const btn = $('#voice-btn');
  btn.hidden = !Commentator.supported;
  btn.textContent = Commentator.modeInfo.icon;
  btn.title = `${Commentator.modeInfo.label} (click to change)`;
}
function renderMusicBtn() {
  const btn = $('#music-btn');
  btn.hidden = !Music.supported;
  btn.classList.toggle('off', !Music.enabled);
}
$('#voice-btn').addEventListener('click', () => { Commentator.cycle(); renderVoiceBtn(); });
$('#music-btn').addEventListener('click', () => { Music.setEnabled(!Music.enabled); renderMusicBtn(); });

// ---------- Start ----------
Music.init();
Commentator.init();
renderVoiceBtn();
renderMusicBtn();
renderLobby();
showScreen('lobby');
resize();
requestAnimationFrame(frame);

// Try it alone: bauble.html?demo adds two laptop players and spins.
if (new URLSearchParams(location.search).has('demo')) {
  for (const name of ['Ana', 'Ben']) B.players.push({ id: B.nextId++, name, drunk: 0, given: 0 });
  showScreen('game');
  beginTurn();
  setTimeout(() => spin(B.stake), 800);
}
