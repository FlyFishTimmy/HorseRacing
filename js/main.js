// Game flow: lobby → betting → race → results → betting → …

const app = {
  players: [],       // { id, name, drunk, given }
  bets: {},          // playerId -> { horseId, stake }
  activeId: null,    // player currently placing a bet
  draft: { horseId: null, stake: DEFAULT_STAKE },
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
  app.draft = existing ? { ...existing } : { horseId: null, stake: DEFAULT_STAKE };
  $('#stake-input').value = app.draft.stake;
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
    const h = horseById(app.draft.horseId);
    const stakeOk = app.draft.stake >= 1;
    $('#lock-bet').disabled = !h || !stakeOk;
    $('#bet-summary').innerHTML = !stakeOk
      ? 'Enter how many sips you\'re betting'
      : h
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
$('#stake-input').addEventListener('input', (e) => {
  const n = Math.floor(Number(e.target.value));
  app.draft.stake = Number.isFinite(n) && n >= 1 ? n : null;
  renderBetting();
});
$('#stake-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !$('#lock-bet').disabled) $('#lock-bet').click();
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
  if (next) $('#stake-input').select();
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
  app.race.interactive = true;
  app.choosing = null;
  $('#choice').hidden = true;
  app.race.prerace(CHAOS.preraceMax);
  app.racing = false;
  app.renderer.resize();
  app.renderer.reset();
  app.watch = {
    logSeen: 0, leaderId: null, lastCall: -10, halfway: false, stretch: false, photo: false,
    winnerCalled: false, standingsKey: '', top3: new Set(), neck: -99,
  };
  app.cine = null;
  app.timeScale = 1;
  $('.track-frame').classList.remove('cinematic');
  $('#toasts').innerHTML = '';
  app.banners = [];
  app.bannerBusy = false;
  $('#breaking').hidden = true;
  buildMinimap();
  const news = app.race.log.length;
  ticker(news ? '📰 Breaking news from the paddock…' : 'The horses are in the gate…');

  const token = ++app.runToken;
  let last = performance.now();
  let doneAt = null;
  const loop = (now) => {
    if (token !== app.runToken) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (app.cine && now >= app.cine.until) endCine();
    app.timeScale += ((app.cine ? app.cine.scale : 1) - app.timeScale) * Math.min(1, dt * 8);
    const dtRace = dt * app.timeScale;
    if (app.racing) app.race.step(dtRace);
    if (app.racing) forceTestEvent();
    if (app.race.pendingChoice && app.choosing !== app.race.pendingChoice) openChoice(app.race.pendingChoice);
    processLog(now);
    if (app.racing) watchRace(now);
    app.race.chaosPaused = !!app.cine;
    app.renderer.draw(app.race, dt, dtRace, app.cine);
    updateHud();
    if (app.race.done && doneAt === null) doneAt = now;
    if (doneAt !== null && now - doneAt > 2200) return showResults();
    app.rafId = requestAnimationFrame(loop);
  };
  app.rafId = requestAnimationFrame(loop);
  // Paddock news gets its moment before the countdown starts.
  setTimeout(() => {
    if (token !== app.runToken) return;
    ticker('The horses are in the gate…');
    countdown(3, token, () => {
      app.racing = true;
      ticker("And they're off!");
    });
  }, news ? news * BANNER_MS + 300 : 0);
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
// Commentary, plus slow-mo for the big moments at the end.
function watchRace(now) {
  const race = app.race;
  const w = app.watch;
  const order = race.standings();
  const leader = order[0];
  const runners = order.filter((h) => race.isRunning(h));
  const lead = race.state[leader.id];
  const canCall = race.time - w.lastCall > 2.5 && !race.finishOrder.length;
  const call = (text) => { ticker(text); w.lastCall = race.time; };

  if (leader.id !== w.leaderId) {
    if (w.leaderId && canCall) call(`${leader.name} takes the lead!`);
    w.leaderId = leader.id;
  }
  const top3 = new Set(order.slice(0, 3).map((h) => h.id));
  if (race.time > 6 && canCall) {
    const climber = order.slice(1, 3).find((h) => !w.top3.has(h.id) && race.isRunning(h));
    if (climber) call(`${climber.name} storms into the top three!`);
  }
  w.top3 = top3;

  if (!w.halfway && lead.position > 0.5) {
    w.halfway = true;
    const second = order[1] && race.state[order[1].id];
    const lengths = second ? Math.max(0, Math.round((lead.position - second.position) * 130)) : 0;
    call(lengths ? `Halfway! ${leader.name} leads by ${lengths} length${lengths === 1 ? '' : 's'}` : `Halfway and it's neck and neck!`);
  }
  if (!w.stretch && lead.position > 0.8) {
    w.stretch = true;
    call('Into the final stretch!');
  }
  if (runners.length > 1 && lead.position > 0.6 && race.time - w.neck > 6 && canCall) {
    const [a, b] = runners;
    if (Math.abs(race.state[a.id].position - race.state[b.id].position) < 0.004) {
      w.neck = race.time;
      call(`${a.name} and ${b.name}: NECK AND NECK!`);
    }
  }
  // Photo finish: slow everything down right at the line.
  if (!w.photo && !race.finishOrder.length && runners.length > 1) {
    const p1 = race.state[runners[0].id].position, p2 = race.state[runners[1].id].position;
    if (p1 > 0.96 && p1 - p2 < 0.012) {
      w.photo = true;
      ticker('📸 PHOTO FINISH!');
      startCine({ horseId: runners[0].id, zoom: 1.6, scale: 0.2, ms: 2600 }, now);
    }
  }
  if (!w.winnerCalled && race.finishOrder.length) {
    w.winnerCalled = true;
    ticker(`🏆 ${race.finishOrder[0].name} wins it!`);
    if (!w.photo) startCine({ horseId: race.finishOrder[0].id, zoom: 1.5, scale: 0.35, ms: 1800 }, now);
  }
}

// ---------- Choice events: the horse's backers pick target horses ----------
function openChoice(choice) {
  app.choosing = choice;
  endCine();   // zoom out so everyone can see the field
  const h = choice.horse;
  const backers = backersOf(h);
  const who = backers.length ? joinNames(backers.map((p) => esc(p.name))) : `Nobody backed ${esc(h.name)}, so the table`;
  const picked = new Set();
  const el = $('#choice');
  el.style.setProperty('--horse', h.color);
  el.innerHTML = `
    <div class="choice-icon">${choice.icon}</div>
    <div class="choice-title">${esc(choice.prompt)}</div>
    <div class="choice-who">${who} ${backers.length === 1 ? 'chooses' : 'choose'}</div>
    <div class="choice-grid">${choice.options.map((o) => `
      <button class="choice-horse" data-id="${o.id}" style="--horse:${o.color}">
        <span class="ch-no">${horseNo(o)}</span>${esc(o.name)}
      </button>`).join('')}
    </div>
    <button class="btn btn-gold choice-go" disabled>${esc(choice.verb)}</button>`;
  const go = el.querySelector('.choice-go');
  const refresh = () => {
    go.disabled = picked.size !== choice.count;
    go.textContent = `${choice.verb} (${picked.size}/${choice.count})`;
    el.querySelectorAll('.choice-horse').forEach((b) => b.classList.toggle('picked', picked.has(b.dataset.id)));
  };
  el.querySelectorAll('.choice-horse').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.id;
    if (picked.has(id)) picked.delete(id);
    else if (choice.count === 1) { picked.clear(); picked.add(id); }
    else if (picked.size < choice.count) picked.add(id);
    refresh();
  }));
  go.addEventListener('click', () => {
    if (app.race.pendingChoice !== choice) return;
    el.hidden = true;
    app.choosing = null;
    app.race.resolveChoice(choice, choice.options.filter((o) => picked.has(o.id)));
  });
  refresh();
  el.hidden = false;
  restartAnim(el, 'slam');
}

// ---------- Slow-mo camera ----------
// Every event gets a slow-motion zoom; big ones get a longer, slower, closer shot.
// An event can tweak its shot with a `cine` field ({ zoom, scale, ms }).
function cineFor(entry) {
  const shot = !entry.horse
    ? { horseId: null, zoom: 1, scale: entry.big ? 0.3 : 0.4, ms: entry.big ? 5000 : 3800 }
    : entry.big
      ? { horseId: entry.horse.id, zoom: 2.1, scale: 0.2, ms: 6500 }
      : { horseId: entry.horse.id, zoom: 1.75, scale: 0.3, ms: 4200 };
  return entry.cine ? { ...shot, ...entry.cine } : shot;
}

function startCine(c, now) {
  app.cine = { horseId: c.horseId, zoom: c.zoom, scale: c.scale, until: now + c.ms };
  $('.track-frame').classList.add('cinematic');
}

function endCine() {
  app.cine = null;
  $('.track-frame').classList.remove('cinematic');
}

function processLog(now) {
  const w = app.watch;
  while (w.logSeen < app.race.log.length) {
    const entry = app.race.log[w.logSeen++];
    const lines = resolveDrinks(entry);
    if (app.racing) startCine(cineFor(entry), now);
    if (entry.big || !app.racing) queueBanner(entry, lines);
    else eventToast(entry, lines);
  }
}

function shuffled(list) {
  return [...list].sort(() => Math.random() - 0.5);
}

function drinkGroup(who, entry) {
  switch (who) {
    case 'everyone': return app.players;
    case 'other': return entry.other ? backersOf(entry.other) : [];
    case 'targets': return app.players.filter((p) => (entry.targets || []).some((t) => app.bets[p.id]?.horseId === t.id));
    case 'nonbackers': return entry.horse ? app.players.filter((p) => app.bets[p.id]?.horseId !== entry.horse.id) : [];
    case 'random': return shuffled(app.players).slice(0, 1);
    case 'random2': return shuffled(app.players).slice(0, 2);
    default: return entry.horse ? backersOf(entry.horse) : [];
  }
}

// Turns an event's drink specs into lines of text, and adds the sips to the tally.
function resolveDrinks(entry) {
  const specs = [].concat(entry.drink || []);
  return specs.map((spec) => {
    const who = spec.who || 'backers';
    const group = drinkGroup(who, entry);
    if (!group.length) {
      const horse = who === 'other' ? entry.other : entry.horse;
      if (who === 'targets') return { kind: 'none', text: `Nobody backed ${joinNames((entry.targets || []).map((t) => esc(t.name)))}` };
      return (who === 'backers' || who === 'other') && horse ? { kind: 'none', text: `Nobody backed ${horse.name}` } : null;
    }
    const names = who === 'everyone' ? 'Everyone' : joinNames(group.map((p) => esc(p.name)));
    for (const p of group) p[spec.kind === 'give' ? 'given' : 'drunk'] += spec.sips;
    return { kind: spec.kind, text: `${names} ${spec.kind === 'give' ? 'hand out' : 'drink'} ${plural(spec.sips, 'sip')}` };
  }).filter(Boolean);
}

function drinkLinesHtml(lines) {
  return lines.map((l) => `<div class="drink-line ${l.kind}">${l.text}</div>`).join('');
}

function eventToast(entry, lines) {
  const el = document.createElement('div');
  el.className = 'toast';
  if (entry.horse) el.style.setProperty('--horse', entry.horse.color);
  el.innerHTML = `
    <span class="toast-icon">${entry.icon || '⚡'}</span>
    <div><div class="toast-text">${esc(entry.text)}</div>${drinkLinesHtml(lines)}</div>`;
  $('#toasts').prepend(el);
  while ($('#toasts').children.length > 4) $('#toasts').lastElementChild.remove();
  setTimeout(() => el.classList.add('out'), 5600);
  setTimeout(() => el.remove(), 6000);
}

// Big moments get a full-width banner, one at a time.
const BANNER_MS = 5000;
function queueBanner(entry, lines) {
  app.banners.push({ entry, lines, token: app.runToken });
  if (!app.bannerBusy) nextBanner();
}

function nextBanner() {
  const el = $('#breaking');
  const item = app.banners.shift();
  if (!item || item.token !== app.runToken) {
    app.bannerBusy = false;
    el.hidden = true;
    return;
  }
  app.bannerBusy = true;
  const { entry, lines } = item;
  if (entry.horse) el.style.setProperty('--horse', entry.horse.color);
  else el.style.removeProperty('--horse');
  el.innerHTML = `
    <div class="breaking-tag">${app.racing ? 'Breaking' : 'Paddock news'}</div>
    <div class="breaking-icon">${entry.icon || '⚡'}</div>
    <div class="breaking-text">${esc(entry.text)}</div>
    ${drinkLinesHtml(lines)}`;
  const lane = entry.horse ? HORSES.indexOf(entry.horse) : -1;
  el.classList.toggle('low', app.racing && lane >= 0 && lane < HORSES.length / 2);
  el.hidden = false;
  restartAnim(el, 'slam');
  setTimeout(nextBanner, BANNER_MS);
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

  HORSES.forEach((h, i) => {
    const s = race.state[h.id];
    minimapDots[i].style.left = `${s.position * 100}%`;
    minimapDots[i].classList.toggle('out', !!s.out);
  });

  const order = race.standings();
  const key = order.map((h) => h.id + (race.state[h.id].out ? '!' : '')).join();
  if (key === app.watch.standingsKey) return;
  app.watch.standingsKey = key;
  $('#standings').innerHTML = order.map((h, i) => `
    <li style="--horse:${h.color}" class="${race.state[h.id].out ? 'out' : ''}">
      <span class="st-pos">${race.state[h.id].out ? race.state[h.id].out.label : i + 1}</span>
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
    const st = race.state[h.id];
    const r = settleBet(bet, order, st);
    if (r.kind === 'give') p.given += r.sips;
    if (r.kind === 'drink') p.drunk += r.sips;
    return `
      <div class="payout ${r.kind}" style="--horse:${h.color}">
        <div class="po-name">${esc(p.name)}</div>
        <div class="po-bet">${plural(bet.stake, 'sip')} on #${horseNo(h)} ${h.name} · ${st.out ? st.out.label : `finished ${ordinal(order.indexOf(h) + 1)}`}</div>
        <div class="po-verdict">${r.headline}</div>
        <div class="po-note">${r.note}</div>
      </div>`;
  }).join('');

  const outHorses = HORSES.filter((h) => race.state[h.id].out);
  $('#full-order').innerHTML = order.map((h, i) => `
    <li style="--horse:${h.color}">
      <span class="fo-pos">${ordinal(i + 1)}</span>
      <span class="fo-name">#${horseNo(h)} ${h.name}</span>
      <span class="fo-time">${race.state[h.id].finishTime.toFixed(2)}s</span>
    </li>`).join('') + outHorses.map((h) => `
    <li style="--horse:${h.color}" class="out">
      <span class="fo-pos">${race.state[h.id].out.label}</span>
      <span class="fo-name">#${horseNo(h)} ${h.name}</span>
      <span class="fo-time">${race.state[h.id].out.note || ''}</span>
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

// Testing: index.html?demo=race&event=meteor fires that event about 4 seconds in.
const FORCE_EVENT = new URLSearchParams(location.search).get('event');
function forceTestEvent() {
  const race = app.race;
  if (!FORCE_EVENT || race.forced || race.time < 4 || app.cine) return;
  const ev = RACE_EVENTS.find((e) => e.id === FORCE_EVENT);
  race.forced = true;
  if (!ev) return console.warn(`No event with id "${FORCE_EVENT}"`);
  const h = ev.target === 'global' ? null : race.pickHorse(ev);
  if (ev.target === 'global' || h) race.fire(ev, h);
}

// Open index.html?demo to skip setup: three players with random bets.
if (new URLSearchParams(location.search).has('demo')) {
  ['Alice', 'Bob', 'Charlie'].forEach((name) => app.players.push({ id: app.nextId++, name, drunk: 0, given: 0 }));
  startBetting();
  for (const p of app.players) {
    app.bets[p.id] = { horseId: HORSES[Math.floor(Math.random() * HORSES.length)].id, stake: 1 + Math.floor(Math.random() * 5) };
  }
  selectBettor(null);
  if (new URLSearchParams(location.search).get('demo') === 'race') startRace();
}
