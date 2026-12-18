// Game flow: lobby → betting → race → results → betting → …

const app = {
  players: [],       // { id, name, drunk, given }
  bets: {},          // playerId -> { horseId, stake }
  activeId: null,    // player currently placing a bet
  draft: { horseId: null, stake: STAKES[0] },
  raceNo: 1,
  race: null,
  renderer: null,
  racing: false,
  rafId: null,
  runToken: 0,       // bumped per race so stale loops/countdowns stop
  nextId: 1,
  watch: null,       // per-race commentary state
};

const $ = (sel) => document.querySelector(sel);
const horseById = (id) => HORSES.find((h) => h.id === id);
const horseNo = (h) => HORSES.indexOf(h) + 1;
const playerById = (id) => app.players.find((p) => p.id === id);
const backersOf = (h) => app.players.filter((p) => app.bets[p.id]?.horseId === h.id);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function joinNames(names) {
  return names.length <= 1 ? names[0] || '' : names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1];
}
function restartAnim(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

function showScreen(name) {
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== `screen-${name}`;
  window.scrollTo(0, 0);
}

function tallyTable() {
  const rows = [...app.players].sort((a, b) => b.drunk - a.drunk);
  return `<table class="tally">
    <thead><tr><th>Player</th><th>🍺 Drunk</th><th>🫵 Handed out</th></tr></thead>
    <tbody>${rows.map((p, i) => `
      <tr><td>${i === 0 && p.drunk > 0 ? '🥴 ' : ''}${esc(p.name)}</td><td>${p.drunk}</td><td>${p.given}</td></tr>`).join('')}
    </tbody></table>`;
}

// ================= Lobby =================
function renderLobby() {
  $('#lobby-players').innerHTML = app.players.map((p) => `
    <li class="chip">${esc(p.name)}<button data-remove="${p.id}" title="Remove">✕</button></li>`).join('')
    || '<li class="hint">Add at least one player to start.</li>';
  $('#to-betting').disabled = app.players.length === 0;
  const played = app.raceNo > 1;
  $('#lobby-scores').hidden = !played;
  if (played) $('#lobby-scores').innerHTML = `<h3>Session tally</h3>${tallyTable()}`;
}

$('#add-player').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#player-name');
  const name = input.value.trim();
  if (!name) return;
  app.players.push({ id: app.nextId++, name, drunk: 0, given: 0 });
  input.value = '';
  input.focus();
  renderLobby();
});

$('#lobby-players').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-remove]');
  if (!btn) return;
  const id = +btn.dataset.remove;
  app.players = app.players.filter((p) => p.id !== id);
  delete app.bets[id];
  renderLobby();
});

$('#to-betting').addEventListener('click', startBetting);

// ================= Betting =================
const STATS = [['speed', 'SPD'], ['stamina', 'STA'], ['acceleration', 'ACC'], ['luck', 'LCK']];

function startBetting() {
  app.bets = {};
  $('#bet-race-no').textContent = app.raceNo;
  showScreen('betting');
  selectBettor(app.players[0]?.id ?? null);
}

function selectBettor(id) {
  app.activeId = id;
  const existing = app.bets[id];
  app.draft = existing ? { ...existing } : { horseId: null, stake: STAKES[0] };
  renderBetting();
}

function renderBetting() {
  $('#bettors').innerHTML = app.players.map((p) => {
    const b = app.bets[p.id];
    const h = b && horseById(b.horseId);
    return `
      <button class="bettor${p.id === app.activeId ? ' active' : ''}${b ? ' done' : ''}" data-player="${p.id}">
        <span class="bname">${esc(p.name)}</span>
        <span class="bstatus">${h ? `<i style="background:${h.color}">${horseNo(h)}</i>${plural(b.stake, 'sip')}` : 'thinking…'}</span>
      </button>`;
  }).join('');

  const active = playerById(app.activeId);
  $('#bet-panel').hidden = !active;
  $('#bets-done').hidden = !!active;
  if (active) {
    $('#bettor-name').textContent = active.name;
    $('#stakes').innerHTML = STAKES.map((s) =>
      `<button class="stake${s === app.draft.stake ? ' active' : ''}" data-stake="${s}">${s}</button>`).join('');
    const h = horseById(app.draft.horseId);
    $('#lock-bet').disabled = !h;
    $('#bet-summary').innerHTML = h
      ? `<b style="color:${h.color}">#${horseNo(h)} ${h.name}</b> for ${plural(app.draft.stake, 'sip')}
         <span class="pays">Win pays: hand out <b>${winPayout(h, app.draft.stake)}</b></span>`
      : 'Pick a horse below 👇';
  }

  const allIn = app.players.length > 0 && app.players.every((p) => app.bets[p.id]);
  $('#start-race').disabled = !allIn;
  $('#start-race').classList.toggle('pulse', allIn);
  renderField();
}

function pips(n) {
  return Array.from({ length: 10 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
}

function renderField() {
  const picking = !!app.activeId;
  $('#field').classList.toggle('locked', !picking);
  $('#field').innerHTML = HORSES.map((h) => {
    const odds = horseOdds(h);
    const selected = picking && app.draft.horseId === h.id;
    const backers = backersOf(h);
    return `
      <div class="horse-card${selected ? ' selected' : ''}" data-horse="${h.id}" role="button" tabindex="0" style="--horse:${h.color}">
        <div class="hc-top">
          <span class="hc-no">${horseNo(h)}</span>
          <span class="hc-odds">${odds.label}</span>
        </div>
        <div class="hc-emoji">🏇</div>
        <div class="hc-name">${h.name}</div>
        <div class="hc-trait">${h.trait} · ${Math.round(odds.chance * 100)}% to win</div>
        <div class="hc-stats">${STATS.map(([k, l]) => `
          <div class="hc-stat"><span>${l}</span><span class="pips">${pips(h[k])}</span></div>`).join('')}
        </div>
        <div class="hc-backers">${backers.map((p) =>
          `<span>${esc(p.name)} · ${app.bets[p.id].stake}🍺</span>`).join('') || '<em>No bets yet</em>'}</div>
      </div>`;
  }).join('');
}

function pickHorse(id) {
  if (!app.activeId) return;
  app.draft.horseId = id;
  renderBetting();
}

$('#bettors').addEventListener('click', (e) => {
  const b = e.target.closest('[data-player]');
  if (b) selectBettor(+b.dataset.player);
});
$('#stakes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-stake]');
  if (!b) return;
  app.draft.stake = +b.dataset.stake;
  renderBetting();
});
$('#field').addEventListener('click', (e) => {
  const c = e.target.closest('[data-horse]');
  if (c) pickHorse(c.dataset.horse);
});
$('#field').addEventListener('keydown', (e) => {
  const c = e.target.closest('[data-horse]');
  if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickHorse(c.dataset.horse); }
});
$('#random-pick').addEventListener('click', () => {
  pickHorse(HORSES[Math.floor(Math.random() * HORSES.length)].id);
});
$('#lock-bet').addEventListener('click', () => {
  if (!app.draft.horseId) return;
  app.bets[app.activeId] = { ...app.draft };
  const next = app.players.find((p) => !app.bets[p.id]);
  selectBettor(next ? next.id : null);
});
$('#bet-back').addEventListener('click', () => {
  renderLobby();
  showScreen('lobby');
});
$('#start-race').addEventListener('click', startRace);

// ================= Race =================
function startRace() {
  showScreen('race');
  $('#race-no').textContent = app.raceNo;
  app.race = new Race(HORSES, RACE_EVENTS);
  app.racing = false;
  app.renderer.resize();
  app.renderer.reset();
  app.watch = { logSeen: 0, leaderId: null, lastLeadCall: -10, stretch: false, winnerCalled: false, standingsKey: '' };
  $('#toasts').innerHTML = '';
  buildMinimap();
  ticker('The horses are in the gate…');

  const token = ++app.runToken;
  let last = performance.now();
  let doneAt = null;
  const loop = (now) => {
    if (token !== app.runToken) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (app.racing) {
      app.race.step(dt);
      watchRace();
    }
    app.renderer.draw(app.race, dt);
    updateHud();
    if (app.race.done && doneAt === null) doneAt = now;
    if (doneAt !== null && now - doneAt > 2200) return showResults();
    app.rafId = requestAnimationFrame(loop);
  };
  app.rafId = requestAnimationFrame(loop);
  countdown(3, token, () => {
    app.racing = true;
    ticker("And they're off!");
  });
}

function countdown(n, token, done) {
  const el = $('#countdown');
  if (token !== app.runToken) return (el.hidden = true);
  el.hidden = false;
  el.textContent = n || 'GO!';
  restartAnim(el, 'pop');
  if (n === 0) {
    setTimeout(() => (el.hidden = true), 700);
    return done();
  }
  setTimeout(() => countdown(n - 1, token, done), 800);
}

function ticker(text) {
  const el = $('#ticker');
  el.textContent = text;
  restartAnim(el, 'flash');
}

// Commentary and event pop-ups.
function watchRace() {
  const race = app.race;
  const w = app.watch;
  while (w.logSeen < race.log.length) eventToast(race.log[w.logSeen++]);

  const leader = race.standings()[0];
  if (leader.id !== w.leaderId) {
    if (w.leaderId && race.time - w.lastLeadCall > 1.5 && !race.finishOrder.length) {
      ticker(`${leader.name} takes the lead!`);
      w.lastLeadCall = race.time;
    }
    w.leaderId = leader.id;
  }
  if (!w.stretch && race.state[leader.id].position > 0.75) {
    w.stretch = true;
    ticker('Into the final stretch!');
  }
  if (!w.winnerCalled && race.finishOrder.length) {
    w.winnerCalled = true;
    ticker(`🏆 ${race.finishOrder[0].name} wins it!`);
  }
}

function eventToast(entry) {
  let drinkLine = '';
  if (entry.drink) {
    const { kind, sips } = entry.drink;
    const backers = backersOf(entry.horse);
    for (const p of backers) p[kind === 'give' ? 'given' : 'drunk'] += sips;
    drinkLine = backers.length
      ? `${joinNames(backers.map((p) => esc(p.name)))} ${kind === 'give' ? 'hand out' : 'drink'} ${plural(sips, 'sip')}`
      : `Nobody backed ${entry.horse.name}`;
  }
  const el = document.createElement('div');
  el.className = `toast ${entry.drink ? entry.drink.kind : ''}`;
  el.style.setProperty('--horse', entry.horse.color);
  el.innerHTML = `
    <span class="toast-icon">${entry.icon || '⚡'}</span>
    <div><div class="toast-text">${esc(entry.text)}</div>${drinkLine ? `<div class="toast-drink">${drinkLine}</div>` : ''}</div>`;
  $('#toasts').prepend(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3600);
}

let minimapDots = [];
function buildMinimap() {
  $('#minimap').innerHTML = '<div class="mm-line"></div><span class="mm-flag">🏁</span>' +
    HORSES.map((h, i) => `<span class="mm-dot" style="--horse:${h.color};top:${i % 2 ? 18 : 2}px">${i + 1}</span>`).join('');
  minimapDots = [...document.querySelectorAll('.mm-dot')];
}

function updateHud() {
  const race = app.race;
  const clock = race.done ? race.state[race.finishOrder[race.finishOrder.length - 1].id].finishTime : race.time;
  $('#clock').textContent = clock.toFixed(1);

  HORSES.forEach((h, i) => (minimapDots[i].style.left = `${race.state[h.id].position * 100}%`));

  const order = race.standings();
  const key = order.map((h) => h.id).join();
  if (key === app.watch.standingsKey) return;
  app.watch.standingsKey = key;
  $('#standings').innerHTML = order.map((h, i) => `
    <li style="--horse:${h.color}">
      <span class="st-pos">${i + 1}</span>
      <span class="st-no">${horseNo(h)}</span>
      <span class="st-name">${h.name}</span>
      ${backersOf(h).map((p) => `<span class="st-backer">${esc(p.name)}</span>`).join('')}
    </li>`).join('');
}

// ================= Results =================
function showResults() {
  const race = app.race;
  const order = race.finishOrder;
  $('#res-race-no').textContent = app.raceNo;

  $('#podium').innerHTML = [1, 0, 2].map((i) => {
    const h = order[i];
    return `
      <div class="podium-slot p${i + 1}" style="--horse:${h.color}">
        ${i === 0 ? '<span class="crown">👑</span>' : ''}
        <span class="podium-horse">🏇</span>
        <span class="podium-name">${h.name}</span>
        <div class="podium-block">${i + 1}</div>
      </div>`;
  }).join('');

  $('#payouts').innerHTML = app.players.map((p) => {
    const bet = app.bets[p.id];
    const h = horseById(bet.horseId);
    const r = settleBet(bet, order);
    if (r.kind === 'give') p.given += r.sips;
    if (r.kind === 'drink') p.drunk += r.sips;
    return `
      <div class="payout ${r.kind}" style="--horse:${h.color}">
        <div class="po-name">${esc(p.name)}</div>
        <div class="po-bet">${plural(bet.stake, 'sip')} on #${horseNo(h)} ${h.name} · finished ${ordinal(order.indexOf(h) + 1)}</div>
        <div class="po-verdict">${r.headline}</div>
        <div class="po-note">${r.note}</div>
      </div>`;
  }).join('');

  $('#full-order').innerHTML = order.map((h, i) => `
    <li style="--horse:${h.color}">
      <span class="fo-pos">${ordinal(i + 1)}</span>
      <span class="fo-name">#${horseNo(h)} ${h.name}</span>
      <span class="fo-time">${race.state[h.id].finishTime.toFixed(2)}s</span>
    </li>`).join('');

  $('#tally').innerHTML = tallyTable();
  app.raceNo++;
  showScreen('results');
}

$('#next-race').addEventListener('click', startBetting);
$('#to-lobby').addEventListener('click', () => {
  renderLobby();
  showScreen('lobby');
});

window.addEventListener('resize', () => {
  if (!$('#screen-race').hidden) app.renderer.resize();
});

// ================= Init =================
app.renderer = new TrackRenderer($('#track'), HORSES);
document.fonts?.ready.then(() => app.renderer.buildCrowd());
$('#rules-list').innerHTML = RULES_TEXT.map((r) => `<li>${r}</li>`).join('');
renderLobby();
showScreen('lobby');
$('#player-name').focus();

// Open index.html?demo to skip setup: three players with random bets.
if (new URLSearchParams(location.search).has('demo')) {
  ['Alice', 'Bob', 'Charlie'].forEach((name) => app.players.push({ id: app.nextId++, name, drunk: 0, given: 0 }));
  startBetting();
  for (const p of app.players) {
    app.bets[p.id] = { horseId: HORSES[Math.floor(Math.random() * HORSES.length)].id, stake: STAKES[Math.floor(Math.random() * STAKES.length)] };
  }
  selectBettor(null);
  if (new URLSearchParams(location.search).get('demo') === 'race') startRace();
}
