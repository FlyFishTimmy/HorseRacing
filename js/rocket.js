// Reindeer Rocket: big screen (rocket.html). A separate game from the horse racing;
// it reuses the phone rooms (online.js), music (music.js) and commentator (voice.js).
//
// A round: everyone stakes sips → countdown → the rocket climbs, its multiplier
// growing until a random crash point → players cash out on their phones (or with
// the buttons under the screen) → after the crash, results are revealed one by one
// from the biggest loser up to the biggest winner.

const ROCKET = {
  prefix: 'derbyrocket-v1-',  // room ids, separate from the horse racing's
  growth: 0.11,      // multiplier = e^(growth · seconds): ×2 at 6.3 s, ×5 at 14.6 s, ×10 at 21 s
  houseEdge: 0.04,   // crash point = (1 − houseEdge) / (1 − random): 4% of rounds crash at ×1.00,
                     // half of them by ×1.9, one in ten survives past ×9.6
  maxCrash: 50,
  rushRate: 4,       // once everyone has cashed out, the rocket climbs this much faster to its crash
  stakes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  defaultStake: 2,
  countdown: 3,      // seconds
  crashPause: 2.6,   // seconds of explosion before the reveal
  revealMs: 2600,    // per player in the reveal
};

const RK_EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const RK_DISPLAY_FONT = '"Luckiest Guy","Impact",sans-serif';

// ---------- Rules (no DOM, tested on their own) ----------
function crashPoint(rng = Math.random) {
  const c = (1 - ROCKET.houseEdge) / (1 - rng());
  return Math.min(ROCKET.maxCrash, Math.max(1, Math.floor(c * 100) / 100));
}

// Sips a player hands out for cashing out a stake at multiplier m.
const rocketPayout = (stake, m) => Math.max(0, Math.round(stake * (m - 1)));

// Each bettor's result, ordered for the reveal: losers (biggest stake first), then the
// safe ones (cashed out too early to win anything), then winners from smallest to biggest.
function rocketResults(players, bets) {
  const rows = players.filter((p) => bets[p.id]?.stake > 0).map((p) => {
    const b = bets[p.id];
    if (b.cashedAt == null) return { p, stake: b.stake, kind: 'drink', sips: b.stake, at: null };
    const sips = rocketPayout(b.stake, b.cashedAt);
    return { p, stake: b.stake, kind: sips > 0 ? 'give' : 'safe', sips, at: b.cashedAt };
  });
  const rank = { drink: 0, safe: 1, give: 2 };
  return rows.sort((a, b) => rank[a.kind] - rank[b.kind]
    || (a.kind === 'drink' ? b.sips - a.sips : a.sips - b.sips)
    || (a.at ?? 0) - (b.at ?? 0)
    || a.p.name.localeCompare(b.p.name));
}

const fmtMult = (m) => `×${m.toFixed(2)}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel) => document.querySelector(sel);

// ---------- State ----------
const R = {
  screen: 'lobby',
  phase: 'betting',   // betting | countdown | flight | crashed | reveal | summary
  players: [],        // { id, name, drunk, given, phone? }
  nextId: 1,
  bets: {},           // playerId -> { stake, cashedAt }
  lastStake: {},      // playerId -> stake, so laptop players keep theirs between rounds
  round: 1,
  history: [],        // past crash points, newest first
  t: 0, m: 1, rate: ROCKET.growth, crash: 1,
  path: [],           // [t, m] points of this flight
  phaseAt: 0,         // performance.now() when the phase began
  results: [], revealIdx: -1,
  milestones: new Set(),
  shake: 0,
  sparks: [],
  out: new Set(),      // phone players who chose to sit this round out
  autoAt: null,        // when everyone's in: the time the rocket launches by itself
  waitSince: 0,
};

const playerById = (id) => R.players.find((p) => p.id === id);

// ---------- Lobby ----------
function renderLobby() {
  $('#lobby-players').innerHTML = R.players.map((p) => `
    <li class="chip${p.phone && !Online.connected(p.id) ? ' away' : ''}">${p.phone ? '📱 ' : ''}${esc(p.name)}<button data-remove="${p.id}" title="Remove">✕</button></li>`).join('')
    || `<li class="hint">Add players here${Online.active ? ', or join by phone' : ''}.</li>`;
  $('#to-game').disabled = R.players.length === 0;
  renderPhonePanel();
}

$('#add-player').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#player-name').value.trim();
  if (!name || R.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return;
  R.players.push({ id: R.nextId++, name, drunk: 0, given: 0 });
  $('#player-name').value = '';
  renderLobby();
  phonesDirty();
});
$('#lobby-players').addEventListener('click', (e) => {
  const b = e.target.closest('[data-remove]');
  if (!b) return;
  const id = +b.dataset.remove;
  if (playerById(id)?.phone) Online.kick(id);
  R.players = R.players.filter((p) => p.id !== id);
  delete R.bets[id];
  renderLobby();
  phonesDirty();
});
$('#to-game').addEventListener('click', () => { showScreen('game'); startBetting(); });
$('#rk-lobby').addEventListener('click', () => {
  if (R.phase !== 'betting' && R.phase !== 'summary') return;
  Commentator.stop();
  showScreen('lobby');
  renderLobby();
});

function showScreen(name) {
  R.screen = name;
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== `screen-${name}`;
  if (name === 'lobby') Music.play('lobby');
  if (name === 'game') resize();
  phonesDirty();
}

// ---------- Round flow ----------
const DEMO = new URLSearchParams(location.search).has('demo');
// Players who stake on their own: phones, and the demo's pretend phones (bots).
const onPhone = (p) => !!p.bot || !!(p.phone && Online.connected(p.id));
const waitingFor = () => R.players.filter((p) => onPhone(p) && !R.bets[p.id] && !R.out.has(p.id));
const hasPhones = () => R.players.some(onPhone);

// Once every phone has staked or sat out, launch by itself after a short pause.
function checkAllIn() {
  const ready = R.phase === 'betting' && R.screen === 'game' && hasPhones() && !waitingFor().length
    && Object.values(R.bets).some((b) => b.stake > 0);
  if (ready && !R.autoAt) {
    R.autoAt = performance.now() + 2500;
    Commentator.say("Everyone's in! Here we go!", 'event', { maxAge: 2000 });
  }
  if (!ready) R.autoAt = null;
}

function setPhase(phase) {
  R.phase = phase;
  R.phaseAt = performance.now();
  renderControls();
  renderBets();
  phonesDirty();
}

function startBetting() {
  R.bets = {};
  R.out.clear();
  R.autoAt = null;
  R.waitSince = performance.now();
  for (const p of R.players) {
    // Laptop players start in with their last stake; phone players bet on their phones.
    if (!onPhone(p)) R.bets[p.id] = { stake: R.lastStake[p.id] ?? ROCKET.defaultStake, cashedAt: null };
  }
  R.t = 0; R.m = 1; R.rate = ROCKET.growth; R.path = [[0, 1]];
  R.results = []; R.revealIdx = -1; R.milestones.clear(); R.sparks = [];
  $('#rk-round').textContent = `Round ${R.round}`;
  $('#rk-reveal').hidden = true;
  $('#rk-summary').hidden = true;
  Music.play('lobby');
  Music.setIntensity(0);
  setPhase('betting');
  Commentator.say(`Round ${R.round}. Place your stakes!`, 'big', { maxAge: 3000 });
  if (DEMO) demoBotsBet();
}

function launch() {
  const bettors = R.players.filter((p) => R.bets[p.id]?.stake > 0);
  if (!bettors.length) return;
  if (R.phase !== 'betting') return;
  for (const p of R.players) if (R.bets[p.id] && !(R.bets[p.id].stake > 0)) delete R.bets[p.id];
  R.autoAt = null;
  R.crash = crashPoint();
  const fixed = Number(new URLSearchParams(location.search).get('crash'));   // demo: &crash=3 for a fixed crash point
  if (DEMO && fixed >= 1) R.crash = fixed;
  setPhase('countdown');
  Music.play('suspense');
}

function liftOff() {
  setPhase('flight');
  Music.play('race');
  Music.sting('go');
  Commentator.say('Lift off!', 'big', { maxAge: 1500 });
  Online.broadcast({ t: 'tick', m: R.m, rate: R.rate });
  // Demo bots each pick a point to cash out at (some get greedy and ride to the crash).
  for (const p of R.players) if (p.bot) p.target = 1.1 + -Math.log(1 - Math.random()) * 1.4;
}

// Cash out a player at the current multiplier (from a phone, or a button on the big screen).
function cashOut(id) {
  const b = R.bets[id];
  if (R.phase !== 'flight' || !b || b.cashedAt != null) return;
  b.cashedAt = Math.floor(R.m * 100) / 100;
  const p = playerById(id);
  R.sparks.push({ name: p.name, t: R.t, m: b.cashedAt });
  Music.sting('coins');
  Commentator.say(`${p.name} cashes out at ${b.cashedAt.toFixed(1)}!`, 'event', { maxAge: 2500 });
  // Everyone's out: hurry up to the crash.
  if (Object.values(R.bets).every((x) => x.cashedAt != null)) {
    R.rate = ROCKET.growth * ROCKET.rushRate;
    Commentator.say("Everyone's off! Let's see where it would have gone.", 'event', { maxAge: 3000 });
  }
  renderBets();
  phonesDirty();
}

function crash() {
  R.m = R.crash;
  R.history.unshift(R.crash);
  R.history.length = Math.min(R.history.length, 14);
  R.shake = 1;
  Music.setIntensity(0);
  Music.play('suspense');
  Music.sting('boom');
  const riders = R.players.filter((p) => R.bets[p.id] && R.bets[p.id].cashedAt == null);
  Commentator.say(`BOOM! It crashed at ${R.crash.toFixed(2)}!${riders.length ? ` ${riders.length === 1 ? 'One rider' : `${riders.length} riders`} still on board!` : ' Everyone got off in time!'}`, 'big');
  renderHistory();
  setPhase('crashed');
}

function startReveal() {
  R.results = rocketResults(R.players, R.bets);
  R.revealIdx = -1;
  setPhase('reveal');
  nextReveal();
}

function nextReveal() {
  clearTimeout(nextReveal.timer);
  if (R.phase !== 'reveal') return;
  R.revealIdx++;
  const r = R.results[R.revealIdx];
  if (!r) return showSummary();
  const p = r.p;
  if (r.kind === 'drink') p.drunk += r.sips;
  if (r.kind === 'give') p.given += r.sips;
  const last = R.revealIdx === R.results.length - 1;
  const top = last && r.kind === 'give';
  const what = r.kind === 'drink' ? `Stayed on board with ${plural(r.stake, 'sip')} 💥`
    : `Cashed out at ${fmtMult(r.at)} with ${plural(r.stake, 'sip')}`;
  const verdict = r.kind === 'drink' ? `DRINK ${r.sips} 🍺` : r.kind === 'give' ? `HAND OUT ${r.sips} 🫵` : 'SAFE 😮‍💨';
  const el = $('#rk-reveal');
  el.innerHTML = `
    <div class="rk-card ${r.kind}${top ? ' top' : ''}">
      ${top ? '<div class="what">👑 Biggest winner</div>' : R.revealIdx === 0 && r.kind === 'drink' ? '<div class="what">💀 Biggest loser</div>' : ''}
      <div class="who">${esc(p.name)}</div>
      <div class="what">${what}</div>
      <div class="verdict">${verdict}</div>
      <div class="step">${R.revealIdx + 1} of ${R.results.length} · click to skip</div>
    </div>`;
  el.hidden = false;
  if (r.kind === 'drink') Music.sting(R.revealIdx === 0 ? 'sad' : 'beep');
  else if (r.kind === 'give') Music.sting(top ? 'fanfare' : 'coins');
  const said = r.kind === 'drink' ? `${R.revealIdx === 0 ? 'Biggest loser: ' : ''}${p.name} stayed on board. Drink ${r.sips}!`
    : r.kind === 'safe' ? `${p.name} bailed at ${r.at.toFixed(2)}. Safe, but nothing to hand out.`
    : `${top ? 'And the biggest winner: ' : ''}${p.name} cashed out at ${r.at.toFixed(2)}. Hand out ${r.sips}!`;
  Commentator.say(said, 'big');
  if (r.kind !== 'safe') {
    Online.send(p.id, { t: 'alert', [r.kind]: r.sips, icon: r.kind === 'drink' ? '💥' : '🚀', text: r.kind === 'drink' ? `Crashed at ${fmtMult(R.crash)} with you on board` : `Cashed out at ${fmtMult(r.at)}` });
  }
  phonesDirty();
  nextReveal.timer = setTimeout(nextReveal, ROCKET.revealMs);
}
$('#rk-reveal').addEventListener('click', () => nextReveal());

function showSummary() {
  clearTimeout(nextReveal.timer);
  $('#rk-reveal').hidden = true;
  const rows = [...R.players].sort((a, b) => (b.given - b.drunk) - (a.given - a.drunk));
  $('#rk-summary').innerHTML = `
    <h3>Round ${R.round} done · crashed at ${fmtMult(R.crash)}</h3>
    <table>
      <tr><th>Player</th><th>This round</th><th>Drunk</th><th>Handed out</th></tr>
      ${rows.map((p) => {
        const r = R.results.find((x) => x.p === p);
        const now = !r ? '<span class="hint">sat out</span>' : r.kind === 'drink' ? `🍺 drink ${r.sips}` : r.kind === 'give' ? `🫵 hand out ${r.sips}` : 'safe';
        return `<tr><td>${p.phone ? '📱 ' : ''}${esc(p.name)}</td><td>${now}</td><td class="num">${p.drunk}</td><td class="num">${p.given}</td></tr>`;
      }).join('')}
    </table>`;
  $('#rk-summary').hidden = false;
  Music.play('lobby');
  setPhase('summary');
}

$('#rk-launch').addEventListener('click', launch);
$('#rk-skip').addEventListener('click', () => {
  if (R.phase === 'crashed') startReveal();
  else if (R.phase === 'reveal') showSummary();
});
$('#rk-next').addEventListener('click', () => { R.round++; startBetting(); });

// ---------- Bets row under the screen ----------
function renderControls() {
  const ph = R.phase;
  const n = Object.values(R.bets).filter((b) => b.stake > 0).length;
  checkAllIn();
  const waiting = waitingFor().length;
  // With phones the round launches by itself once everyone is in. The button is there
  // in the demo, in laptop-only games, and (as "launch anyway") after a long wait.
  const longWait = performance.now() - R.waitSince > 20000;
  const btn = $('#rk-launch');
  btn.hidden = ph !== 'betting' || !!R.autoAt || !(DEMO || !hasPhones() || longWait);
  btn.disabled = n === 0;
  btn.classList.toggle('btn-gold', !waiting);
  btn.classList.toggle('btn-ghost', !!waiting);
  btn.textContent = waiting ? `🚀 Launch without ${waiting === 1 ? waitingFor()[0].name : `${waiting} players`}` : '🚀 Launch';
  $('#rk-skip').hidden = ph !== 'crashed' && ph !== 'reveal';
  $('#rk-next').hidden = ph !== 'summary';
  $('#rk-lobby').disabled = ph !== 'betting' && ph !== 'summary';
}

function renderBets() {
  const ph = R.phase;
  $('#rk-bets').innerHTML = R.players.map((p) => {
    const b = R.bets[p.id];
    const phone = onPhone(p);
    const name = `<span class="n">${p.bot ? '🤖 ' : phone ? '📱 ' : ''}${esc(p.name)}</span>`;
    if (ph === 'betting') {
      if (phone) {
        if (R.out.has(p.id)) return `<div class="rk-bet out">${name}<span class="s">sitting out</span></div>`;
        return `<div class="rk-bet${b ? ' ready' : ' waiting'}">${name}<span class="s">${b ? `${plural(b.stake, 'sip')} ✓` : '⏳ not in yet'}</span></div>`;
      }
      const stake = b?.stake ?? 0;
      return `<div class="rk-bet${stake ? ' ready' : ' out'}">${name}
        <span class="stepper"><button class="btn btn-ghost" data-stake="${p.id}" data-d="-1">−</button><b>${stake || 'out'}</b><button class="btn btn-ghost" data-stake="${p.id}" data-d="1">+</button></span></div>`;
    }
    if (!b) return `<div class="rk-bet out">${name}<span class="s">watching</span></div>`;
    if (b.cashedAt != null) return `<div class="rk-bet cashed">${name}<span class="s">${fmtMult(b.cashedAt)} → ${rocketPayout(b.stake, b.cashedAt)} 🫵</span></div>`;
    if (ph === 'flight' && !phone) return `<div class="rk-bet">${name}<button class="btn btn-gold cash" data-cash="${p.id}">CASH OUT</button></div>`;
    if (ph === 'flight' || ph === 'countdown') return `<div class="rk-bet">${name}<span class="s">${plural(b.stake, 'sip')} riding…</span></div>`;
    return `<div class="rk-bet busted">${name}<span class="s">💥 ${plural(b.stake, 'sip')}</span></div>`;
  }).join('');
}

$('#rk-bets').addEventListener('click', (e) => {
  const s = e.target.closest('[data-stake]');
  const c = e.target.closest('[data-cash]');
  if (s && R.phase === 'betting') {
    const id = +s.dataset.stake;
    const stake = Math.max(0, Math.min(10, (R.bets[id]?.stake ?? 0) + Number(s.dataset.d)));
    if (stake) { R.bets[id] = { stake, cashedAt: null }; R.lastStake[id] = stake; } else delete R.bets[id];
    renderControls();
    renderBets();
  } else if (c) cashOut(+c.dataset.cash);
});

function renderHistory() {
  $('#rk-history').innerHTML = R.history.map((c) => `<span class="${c < 1.5 ? 'low' : c < 5 ? 'mid' : 'high'}">${fmtMult(c)}</span>`).join('');
}

// ---------- Phones ----------
let phonesPending = false;
function phonesDirty() {
  if (phonesPending || !Online.conns.size) return;
  phonesPending = true;
  setTimeout(() => {
    phonesPending = false;
    for (const p of R.players) if (Online.connected(p.id)) Online.send(p.id, phoneState(p));
  }, 30);
}

function phoneState(p) {
  const b = R.bets[p.id] || null;
  const shown = R.phase === 'reveal' ? R.results.slice(0, R.revealIdx + 1) : R.phase === 'summary' ? R.results : [];
  const mine = shown.find((r) => r.p === p);
  return {
    t: 'state',
    screen: R.screen,
    phase: R.phase,
    round: R.round,
    me: { name: p.name, drunk: p.drunk, given: p.given },
    stakes: ROCKET.stakes,
    bet: b && { stake: b.stake, cashedAt: b.cashedAt, payout: b.cashedAt != null ? rocketPayout(b.stake, b.cashedAt) : null },
    lastStake: R.lastStake[p.id] ?? ROCKET.defaultStake,
    m: R.m, rate: R.rate,
    crash: ['crashed', 'reveal', 'summary'].includes(R.phase) ? R.crash : null,
    countdown: R.phase === 'countdown' ? Math.max(0, ROCKET.countdown - (performance.now() - R.phaseAt) / 1000) : null,
    result: mine ? { kind: mine.kind, sips: mine.sips, at: mine.at } : null,
    players: R.players.map((x) => ({ name: x.name, ready: !!R.bets[x.id] || R.out.has(x.id), me: x === p })),
  };
}

Online.prefix = ROCKET.prefix;
Online.phonePage = 'rocket-phone.html';
Online.handlers = {
  hello(msg) {
    const pid = String(msg.pid || '').slice(0, 64);
    let name = String(msg.name || '').trim().slice(0, 16);
    if (!pid || !name) return null;
    let p = R.players.find((x) => x.phone === pid);
    if (p) return p;
    const taken = (n) => R.players.some((x) => x.name.toLowerCase() === n.toLowerCase());
    for (let k = 2; taken(name); k++) name = `${String(msg.name).trim().slice(0, 13)} ${k}`;
    p = { id: R.nextId++, name, drunk: 0, given: 0, phone: pid };
    R.players.push(p);
    return p;
  },
  joined(p) {
    // A laptop-made bet for someone who has now picked up their phone stays as it is.
    if (R.screen === 'lobby') renderLobby(); else { renderControls(); renderBets(); }
    Online.send(p.id, phoneState(p));
    phonesDirty();
  },
  left() {
    if (R.screen === 'lobby') renderLobby(); else { renderControls(); renderBets(); }
  },
  message(id, msg) {
    const p = playerById(id);
    if (!p) return;
    if (msg.t === 'bet' && R.phase === 'betting' && R.screen === 'game') {
      const stake = Math.floor(Number(msg.stake));
      if (stake === 0) { delete R.bets[id]; R.out.add(id); }
      else if (ROCKET.stakes.includes(stake)) { R.bets[id] = { stake, cashedAt: null }; R.lastStake[id] = stake; R.out.delete(id); } else return;
      renderControls();
      renderBets();
      phonesDirty();
    } else if (msg.t === 'cash') {
      cashOut(id);
    }
  },
  status() { renderPhonePanel(); },
};

function renderPhonePanel() {
  const el = $('#phone-panel');
  $('#rk-room').innerHTML = Online.status === 'open' ? `Join: <b>${Online.code}</b>` : '';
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
  const n = R.players.filter((p) => p.phone && Online.connected(p.id)).length;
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

// ---------- Loop ----------
let lastFrame = performance.now(), lastTick = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  update(dt, now);
  draw(now);
  requestAnimationFrame(frame);
}

function update(dt, now) {
  const since = (now - R.phaseAt) / 1000;
  if (R.phase === 'betting') {
    if (R.autoAt && now >= R.autoAt) launch();
    else if (!update.longWaitShown && now - R.waitSince > 20000) { update.longWaitShown = true; renderControls(); }
    if (now - R.waitSince < 20000) update.longWaitShown = false;
  } else if (R.phase === 'countdown') {
    const n = Math.ceil(ROCKET.countdown - since);
    if (n !== update.lastCount && n > 0) {
      update.lastCount = n;
      Music.sting('beep');
      Commentator.say(String(n), 'big', { maxAge: 600 });
    }
    if (since >= ROCKET.countdown) { update.lastCount = null; liftOff(); }
  } else if (R.phase === 'flight') {
    R.t += dt;
    R.m = Math.min(R.crash, R.m * Math.exp(R.rate * dt));
    R.path.push([R.t, R.m]);
    for (const [at, line] of [[2, 'Two times!'], [3, 'Three times, getting warm!'], [5, 'Five times! Who dares stay on?'], [10, 'TEN TIMES! This is madness!'], [20, 'Twenty times! The reindeer has left the solar system!']]) {
      if (R.m >= at && !R.milestones.has(at)) {
        R.milestones.add(at);
        if (Object.values(R.bets).some((b) => b.cashedAt == null)) Commentator.say(line, 'event', { maxAge: 2000 });
        if (at === 3) Music.setIntensity(1);
      }
    }
    for (const p of R.players) if (p.bot && R.bets[p.id]?.cashedAt == null && R.bets[p.id] && R.m >= p.target) cashOut(p.id);
    if (now - lastTick > 150) { lastTick = now; Online.broadcast({ t: 'tick', m: R.m, rate: R.rate }); }
    if (R.m >= R.crash) crash();
  } else if (R.phase === 'crashed' && since >= ROCKET.crashPause) {
    startReveal();
  }
  R.shake = Math.max(0, R.shake - dt * 1.6);
}

// ---------- Drawing ----------
const canvas = $('#rk-canvas');
const ctx = canvas.getContext('2d');
const W = 960, H = 500;
const STARS = Array.from({ length: 90 }, (_, i) => [(i * 137.5) % W, (i * 71.3) % (H * 0.75), 0.6 + (i % 4) * 0.35, i]);

function resize() {
  const cssW = canvas.parentElement.clientWidth;
  const dpr = window.devicePixelRatio || 1;
  canvas.style.height = `${(cssW * H) / W}px`;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(((cssW * H) / W) * dpr);
}
window.addEventListener('resize', resize);

function emojiAt(ch, x, y, size, rot = 0, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.font = `${Math.round(size)}px ${RK_EMOJI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';   // Safari tints emoji with the current fill (e.g. a see-through gradient)
  ctx.fillText(ch, 0, 0);
  ctx.restore();
}

function text(str, x, y, size, color, align = 'center', font = RK_DISPLAY_FONT) {
  ctx.font = `${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillText(str, x, y + size * 0.08);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function multColor(m) {
  return m < 2 ? '#7dffb0' : m < 5 ? '#ffd76a' : m < 10 ? '#ff9f5c' : '#ff5a8a';
}

function draw(now) {
  if (!canvas.width) resize();
  const s = canvas.width / W;
  const time = now / 1000;
  ctx.setTransform(s, 0, 0, s, 0, 0);
  ctx.save();
  if (R.shake > 0) ctx.translate((Math.random() - 0.5) * 22 * R.shake, (Math.random() - 0.5) * 16 * R.shake);

  // Sky, stars, aurora
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#050b1f');
  sky.addColorStop(0.7, '#122a52');
  sky.addColorStop(1, '#1f3d6e');
  ctx.fillStyle = sky;
  ctx.fillRect(-20, -20, W + 40, H + 40);
  const drift = R.t * 18;
  for (const [x, y, r, i] of STARS) {
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(time * 2 + i);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(((x - drift * (0.3 + r * 0.2)) % W + W) % W, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Northern lights: soft ribbons (wide and faint, then narrower; no canvas shadows, which
  // Safari draws at full strength).
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let k = 0; k < 3; k++) {
    const rgb = ['61,255,176', '90,209,255', '176,125,255'][k];
    for (const [w, a] of [[46, 0.035], [26, 0.05], [10, 0.07]]) {
      ctx.strokeStyle = `rgba(${rgb},${a})`;
      ctx.lineWidth = w - k * 4;
      ctx.beginPath();
      for (let x = -20; x <= W + 20; x += 30) {
        const y = 70 + k * 22 + Math.sin(x / 140 + time * 0.5 + k * 1.7) * 26 + Math.sin(x / 47 + time) * 5;
        x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  ctx.restore();

  // Plot area
  const ox = 70, oy = H - 60, pw = W - 130, ph = H - 130;
  const xMax = Math.max(8, R.t * 1.2), yMax = Math.max(2, R.m * 1.25);
  const X = (t) => ox + (t / xMax) * pw;
  const Y = (m) => oy - ((m - 1) / (yMax - 1)) * ph;

  // Snowy hills
  ctx.fillStyle = '#dfe9f7';
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W + 20; x += 20) ctx.lineTo(x, oy + 8 + Math.sin((x + drift * 2) / 90) * 7);
  ctx.lineTo(W, H);
  ctx.fill();
  for (let k = 0; k < 7; k++) {
    const x = ((k * 160 - drift * 2) % (W + 160) + W + 160) % (W + 160) - 60;
    emojiAt('🎄', x, oy + 2, 30);
  }

  // Grid
  const step = yMax <= 3 ? 0.5 : yMax <= 6 ? 1 : yMax <= 15 ? 2 : yMax <= 40 ? 5 : 10;
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 1;
  for (let m = 1; m <= yMax; m += step) {
    ctx.beginPath();
    ctx.moveTo(ox, Y(m));
    ctx.lineTo(ox + pw, Y(m));
    ctx.stroke();
    text(`×${m % 1 ? m.toFixed(1) : m}`, ox - 10, Y(m), 14, 'rgba(255,255,255,0.55)', 'right', RK_DISPLAY_FONT);
  }

  const flying = R.phase === 'flight';
  const crashed = ['crashed', 'reveal', 'summary'].includes(R.phase);

  // Curve
  if (R.path.length > 1 && R.phase !== 'betting' && R.phase !== 'countdown') {
    const col = crashed ? '#ff5a4e' : multColor(R.m);
    const grad = ctx.createLinearGradient(0, oy, 0, Y(R.m));
    grad.addColorStop(0, col + '00');
    grad.addColorStop(1, col + '55');
    ctx.beginPath();
    ctx.moveTo(X(0), oy);
    for (const [t, m] of R.path) ctx.lineTo(X(t), Y(m));
    ctx.lineTo(X(R.t), oy);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    R.path.forEach(([t, m], i) => (i ? ctx.lineTo(X(t), Y(m)) : ctx.moveTo(X(t), Y(m))));
    ctx.strokeStyle = col;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Cash-out markers
  const placed = [];   // [x, row] of earlier tags, so tags close together stack instead of overlapping
  R.sparks.forEach((c) => {
    const x = X(c.t), y = Y(c.m);
    let row = 0;
    while (placed.some(([px, r]) => r === row && Math.abs(px - x) < 110)) row++;
    placed.push([x, row]);
    ctx.fillStyle = '#7dffb0';
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    const label = `${c.name} ${fmtMult(c.m)}`;
    ctx.font = `15px ${RK_DISPLAY_FONT}`;
    const w = ctx.measureText(label).width + 16;
    const ly = y + 22 + row * 22;
    ctx.fillStyle = 'rgba(10,40,25,0.85)';
    roundRect(x - w / 2, ly - 11, w, 22, 11);
    ctx.fill();
    text(label, x, ly + 1, 15, '#7dffb0');
  });

  // The rocket
  const tipX = R.phase === 'betting' || R.phase === 'countdown' ? X(0) + 10 : X(R.t);
  const tipY = R.phase === 'betting' || R.phase === 'countdown' ? oy - 22 : Y(R.m);
  let ang = -0.5;
  if (R.path.length > 3) {
    const [t1, m1] = R.path[Math.max(0, R.path.length - 6)];
    ang = Math.atan2(Y(R.m) - Y(m1), X(R.t) - X(t1));
  }
  if (!crashed) {
    const wobble = flying ? Math.sin(time * 30) * 1.5 : R.phase === 'countdown' ? (Math.random() - 0.5) * 3 : 0;
    if (flying || R.phase === 'countdown') {
      for (let k = 0; k < 6; k++) {   // flame
        const back = 26 + k * 9 + Math.random() * 6;
        emojiAt(k < 2 ? '🔥' : '💨', tipX - Math.cos(ang) * back, tipY - Math.sin(ang) * back + wobble, 26 - k * 2.5, 0, 1 - k * 0.14);
      }
    }
    emojiAt('🚀', tipX, tipY + wobble, 44, ang + Math.PI / 4);
    emojiAt('🦌', tipX - Math.cos(ang) * 6 + 2, tipY - Math.sin(ang) * 6 - 26 + wobble, 30);
  } else {
    const since = (now - R.phaseAt) / 1000;
    const k = R.phase === 'crashed' ? Math.min(1, since * 2) : 1;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + i;
      emojiAt(i % 3 ? '💥' : '✨', tipX + Math.cos(a) * 60 * k, tipY + Math.sin(a) * 45 * k, 40 - i * 2, 0, R.phase === 'crashed' ? 1 : 0.5);
    }
    emojiAt('🦌', tipX + 40 + since * 90, tipY - 40 - since * 60 + since * since * 40, 30, since * 6, Math.max(0, 1 - since / 3));
  }

  // Big number
  if (R.phase === 'betting') {
    text('PLACE YOUR STAKES', W / 2, H * 0.32, 54, '#ffd76a');
    const n = Object.values(R.bets).filter((b) => b.stake > 0).length;
    text(`${plural(n, 'rider')} on board`, W / 2, H * 0.32 + 52, 22, 'rgba(255,255,255,0.75)', 'center', '"Rubik",sans-serif');
    const waiting = waitingFor();
    if (R.autoAt) {
      text("EVERYONE'S IN! LAUNCHING…", W / 2, H * 0.32 + 100, 30, '#7dffb0');
    } else if (waiting.length) {
      text('⏳ WAITING FOR', W / 2, H * 0.32 + 96, 20, 'rgba(255,255,255,0.6)');
      const names = waiting.map((p) => p.name).join(' · ');
      text(names, W / 2, H * 0.32 + 128, names.length > 40 ? 22 : 30, '#ff9f9f');
    }
  } else if (R.phase === 'countdown') {
    const n = Math.ceil(ROCKET.countdown - (now - R.phaseAt) / 1000);
    text(n > 0 ? String(n) : 'LIFT OFF!', W / 2, H * 0.38, 120, '#ffd76a');
  } else if (crashed) {
    text(`CRASHED`, W / 2, H * 0.26, 70, '#ff5a4e');
    text(`@ ${fmtMult(R.crash)}`, W / 2, H * 0.26 + 66, 50, '#ff9f9f');
  } else {
    text(fmtMult(R.m), W / 2, H * 0.3, 96, multColor(R.m));
    if (R.rate > ROCKET.growth) {   // everyone has cashed out: the rocket rushes to its crash
      const label = "EVERYONE'S OFF! FAST-FORWARDING TO THE CRASH ⏩";
      ctx.font = `22px ${RK_DISPLAY_FONT}`;
      const w = ctx.measureText(label).width + 36;
      ctx.globalAlpha = 0.75 + 0.25 * Math.sin(time * 8);
      ctx.fillStyle = 'rgba(10,20,45,0.85)';
      roundRect(W / 2 - w / 2, H * 0.3 + 56, w, 36, 18);
      ctx.fill();
      ctx.globalAlpha = 1;
      text(label, W / 2, H * 0.3 + 75, 22, '#7dd8ff');
    }
  }
  ctx.restore();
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

// Try it without phones: rocket.html?demo adds two laptop players (Ana, Ben) and three
// pretend phone players (🤖 Cy, Dag, Eva) who stake after a few seconds, sometimes sit out,
// and cash out on their own. Launch with the button, or wait for everyone to be in.
function demoBotsBet() {
  const round = R.round;
  for (const p of R.players.filter((x) => x.bot)) {
    setTimeout(() => {
      if (R.round !== round || R.phase !== 'betting') return;
      const stake = Math.random() < 0.15 ? 0 : 1 + Math.floor(Math.random() * 5);
      Online.handlers.message(p.id, { t: 'bet', stake });
    }, 2000 + Math.random() * 7000);
  }
}
if (DEMO) {
  for (const name of ['Ana', 'Ben']) R.players.push({ id: R.nextId++, name, drunk: 0, given: 0 });
  for (const name of ['Cy', 'Dag', 'Eva']) R.players.push({ id: R.nextId++, name, drunk: 0, given: 0, bot: true });
  showScreen('game');
  startBetting();
}
