// Game flow: lobby → betting → race → results → betting → …
// Grand Prix: the same loop for app.gp.rounds races with points, then the final ceremony.

const app = {
  players: [],       // { id, name, drunk, given, phone? } phone: the phone's id if they joined by phone
  phase: 'lobby',    // which screen is showing (phones follow it)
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
  gpRounds: GP_ROUNDS, // chosen Grand Prix length
  gp: null,          // Grand Prix in progress: { round, rounds, points, wins, podiums, coin, last, prevRank }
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

const SCREEN_MUSIC = { lobby: 'lobby', betting: 'lobby', results: 'lobby', race: 'suspense', final: 'anthem' };

function showScreen(name) {
  app.phase = name;
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== `screen-${name}`;
  phonesDirty();
  Music.play(SCREEN_MUSIC[name] ?? null);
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
    <li class="chip${p.phone && !Online.connected(p.id) ? ' away' : ''}">${p.phone ? '📱 ' : ''}${esc(p.name)}<button data-remove="${p.id}" title="Remove">✕</button></li>`).join('')
    || `<li class="hint">Add at least one player to start${Online.active ? ', or join by phone' : ''}.</li>`;
  renderPhonePanel();
  const none = app.players.length === 0;
  $('#to-betting').disabled = none;
  $('#start-gp').disabled = none;
  $('#to-betting').hidden = !!app.gp;
  $('#quit-gp').hidden = !app.gp;
  $('#gp-length').hidden = !!app.gp;
  $('#gp-len').textContent = app.gpRounds;
  $('#start-gp').textContent = !app.gp ? `🏆 Grand Prix (${plural(app.gpRounds, 'race')})`
    : gpOver() ? '🏆 See the final standings'
    : `🏆 Continue the Grand Prix (race ${app.gp.round} of ${app.gp.rounds})`;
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
  if (playerById(id)?.phone) Online.kick(id);
  app.players = app.players.filter((p) => p.id !== id);
  delete app.bets[id];
  renderLobby();
});

$('#to-betting').addEventListener('click', startBetting);
$('#start-gp').addEventListener('click', () => {
  if (!app.gp) startGrandPrix();
  else if (gpOver()) showFinal();
  else startBetting();
});
// Chaos level slider: how often events happen (CHAOS_LEVELS in events.js).
function renderChaos() {
  $('#chaos').value = CHAOS.level;
  $('#chaos-val').textContent = CHAOS.level;
  $('#chaos-word').textContent = CHAOS_NAMES[CHAOS.level];
  $('#chaos').style.setProperty('--fill', `${CHAOS.level * 10}%`);
}
$('#chaos').addEventListener('input', (e) => {
  setChaosLevel(e.target.value);
  updateOdds();
  try { localStorage.setItem('derby-chaos', CHAOS.level); } catch { /* ignore */ }
  renderChaos();
});

$('#gp-length').addEventListener('click', (e) => {
  const b = e.target.closest('[data-step]');
  if (!b) return;
  app.gpRounds = Math.max(GP_MIN_ROUNDS, Math.min(GP_MAX_ROUNDS, app.gpRounds + Number(b.dataset.step)));
  try { localStorage.setItem('derby-gp-rounds', app.gpRounds); } catch { /* ignore */ }
  renderLobby();
});
$('#quit-gp').addEventListener('click', () => {
  if (!confirm('Quit the Grand Prix? All points are lost.')) return;
  app.gp = null;
  renderLobby();
});

// ================= Betting =================
const STATS = [['speed', 'SPD'], ['stamina', 'STA'], ['acceleration', 'ACC'], ['luck', 'LCK']];

function startBetting() {
  app.bets = {};
  $('#bet-race-no').textContent = raceLabel();
  showScreen('betting');
  selectBettor(nextLocalBettor());
}

// Next player still to bet on the laptop (phone players bet on their phones).
function nextLocalBettor() {
  return app.players.find((p) => !app.bets[p.id] && !(p.phone && Online.connected(p.id)))?.id ?? null;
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
        <span class="bname">${p.phone ? '📱 ' : ''}${esc(p.name)}</span>
        <span class="bstatus">${h ? `<i style="background:${h.color}">${horseNo(h)}</i>${plural(b.stake, 'sip')}` : p.phone && Online.connected(p.id) ? 'betting on phone…' : 'thinking…'}</span>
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

  phonesDirty();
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
  const next = nextLocalBettor();
  selectBettor(next);
  if (next) $('#stake-input').select();
});
$('#bet-back').addEventListener('click', () => {
  Commentator.stop();
  renderLobby();
  showScreen('lobby');
});
$('#start-race').addEventListener('click', startRace);

// ================= Race =================
function startRace() {
  showScreen('race');
  $('#race-no').textContent = raceLabel();
  Commentator.stop();
  Music.setIntensity(0);
  app.race = new Race(HORSES, RACE_EVENTS);
  app.race.interactive = true;
  app.race.hasChooser = (h) => backersOf(h).length > 0;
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
    if (now - (app.lastRacePush || 0) > 250) { app.lastRacePush = now; pushRace(); }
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
      Music.play('race');
      Commentator.call('off', {}, 'big', { maxAge: 2500 });
    });
  }, news ? news * BANNER_MS + 300 : 0);
}

function countdown(n, token, done) {
  const el = $('#countdown');
  if (token !== app.runToken) return (el.hidden = true);
  el.hidden = false;
  el.textContent = n || 'GO!';
  restartAnim(el, 'pop');
  if (n) Commentator.say(String(n), 'big', { maxAge: 600 });
  Music.sting(n ? 'beep' : 'go');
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
  const call = (text, key, vars = {}, level = 'chatter') => {
    ticker(text);
    w.lastCall = race.time;
    Commentator.call(key, vars, level);
  };

  if (leader.id !== w.leaderId) {
    if (w.leaderId && canCall) call(`${leader.name} takes the lead!`, 'lead', { a: leader.name });
    w.leaderId = leader.id;
  }
  const top3 = new Set(order.slice(0, 3).map((h) => h.id));
  if (race.time > 6 && canCall) {
    const climber = order.slice(1, 3).find((h) => !w.top3.has(h.id) && race.isRunning(h));
    if (climber) call(`${climber.name} storms into the top three!`, 'top3', { a: climber.name });
  }
  w.top3 = top3;

  if (!w.halfway && lead.position > 0.5) {
    w.halfway = true;
    const second = order[1] && race.state[order[1].id];
    const lengths = second ? Math.max(0, Math.round((lead.position - second.position) * 130)) : 0;
    const len = `${lengths} length${lengths === 1 ? '' : 's'}`;
    if (lengths) call(`Halfway! ${leader.name} leads by ${len}`, 'halfway', { a: leader.name, n: len }, 'event');
    else call(`Halfway and it's neck and neck!`, 'halfwayClose', {}, 'event');
  }
  if (!w.stretch && lead.position > 0.8) {
    w.stretch = true;
    call('Into the final stretch!', 'stretch', {}, 'event');
    Music.setIntensity(1);
  }
  if (runners.length > 1 && lead.position > 0.6 && race.time - w.neck > 6 && canCall) {
    const [a, b] = runners;
    if (Math.abs(race.state[a.id].position - race.state[b.id].position) < 0.004) {
      w.neck = race.time;
      call(`${a.name} and ${b.name}: NECK AND NECK!`, 'neck', { a: a.name, b: b.name }, 'event');
    }
  }
  // Photo finish: slow everything down right at the line.
  if (!w.photo && !race.finishOrder.length && runners.length > 1) {
    const p1 = race.state[runners[0].id].position, p2 = race.state[runners[1].id].position;
    if (p1 > 0.96 && p1 - p2 < 0.012) {
      w.photo = true;
      ticker('📸 PHOTO FINISH!');
      Commentator.call('photo', {}, 'big', { maxAge: 1500 });
      startCine({ horseId: runners[0].id, zoom: 1.6, scale: 0.2, ms: 2600 }, now);
    }
  }
  if (!w.winnerCalled && race.finishOrder.length) {
    w.winnerCalled = true;
    ticker(`🏆 ${race.finishOrder[0].name} wins it!`);
    Commentator.call('winner', { a: race.finishOrder[0].name }, 'big');
    Music.sting('fanfare');
    if (!w.photo) startCine({ horseId: race.finishOrder[0].id, zoom: 1.5, scale: 0.35, ms: 1800 }, now);
  }
}

// ---------- Choice events: the horse's backers pick target horses ----------
// From the laptop or a backer's phone; whoever is first.
function submitChoice(choice, targets) {
  if (app.race.pendingChoice !== choice || targets.length !== choice.count) return;
  $('#choice').hidden = true;
  app.choosing = null;
  app.race.resolveChoice(choice, targets);
  Music.play('race');
  phonesDirty();
}

// Who may pick for a choice: the horse's backers. (Unbacked horses never pause the
// race: Race.choose picks at random, leaning towards the leaders.)
function choosersOf(choice) {
  return backersOf(choice.horse);
}

function openChoice(choice) {
  app.choosing = choice;
  endCine();   // zoom out so everyone can see the field
  Music.play('suspense');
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
  go.addEventListener('click', () => submitChoice(choice, choice.options.filter((o) => picked.has(o.id))));
  refresh();
  el.hidden = false;
  restartAnim(el, 'slam');
  Commentator.say(`${choice.prompt}. ${backers.length ? `${who}, you choose.` : 'The table chooses.'}`, 'big');
  phonesDirty();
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
  Music.setSlowmo(true);
  $('.track-frame').classList.add('cinematic');
}

function endCine() {
  app.cine = null;
  Music.setSlowmo(false);
  $('.track-frame').classList.remove('cinematic');
}

function processLog(now) {
  const w = app.watch;
  while (w.logSeen < app.race.log.length) {
    const entry = app.race.log[w.logSeen++];
    const lines = resolveDrinks(entry);
    if (entry.sting) Music.sting(entry.sting);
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
  const perPhone = new Map();   // player -> { drink, give }: one phone alert per event, however many lines hit them
  const lines = specs.map((spec) => {
    const who = spec.who || 'backers';
    const group = drinkGroup(who, entry);
    if (!group.length) {
      const horse = who === 'other' ? entry.other : entry.horse;
      if (who === 'targets') return { kind: 'none', text: `Nobody backed ${joinNames((entry.targets || []).map((t) => esc(t.name)))}` };
      return (who === 'backers' || who === 'other') && horse ? { kind: 'none', text: `Nobody backed ${horse.name}` } : null;
    }
    const names = who === 'everyone' ? 'Everyone' : joinNames(group.map((p) => esc(p.name)));
    for (const p of group) {
      p[spec.kind === 'give' ? 'given' : 'drunk'] += spec.sips;
      const a = perPhone.get(p) || { drink: 0, give: 0 };
      a[spec.kind === 'give' ? 'give' : 'drink'] += spec.sips;
      perPhone.set(p, a);
    }
    return { kind: spec.kind, text: `${names} ${spec.kind === 'give' ? 'hand out' : 'drink'} ${plural(spec.sips, 'sip')}` };
  }).filter(Boolean);
  for (const [p, a] of perPhone) Online.send(p.id, { t: 'alert', ...a, icon: entry.icon || '⚡', text: entry.text });
  return lines;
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
  Commentator.say(entry.say || entry.text, 'event');
}

// What the commentator says for a breaking-news banner: the news, then who drinks.
function spokenBanner(entry, lines) {
  const drinks = lines.filter((l) => l.kind !== 'none').map((l) => l.text.replace(/:\s*/, ', ') + '.').join(' ');
  const intro = app.racing ? 'Breaking news!' : 'News from the paddock!';
  return `${intro} ${entry.say || entry.text}. ${drinks}`;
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
  Commentator.say(spokenBanner(entry, lines), 'big');
  if (!entry.sting) Music.sting('boom');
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
  $('#res-race-no').textContent = raceLabel();
  const gpRound = app.gp ? gpScoreRace(race) : null;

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

  const spoken = [`Results are in! ${order[0].name} wins.`];
  app.lastResults = {};
  $('#payouts').innerHTML = app.players.filter((p) => app.bets[p.id]).map((p) => {
    const bet = app.bets[p.id];
    const h = horseById(bet.horseId);
    const st = race.state[h.id];
    const r = settleBet(bet, order, st);
    spoken.push(r.kind === 'give' ? `${p.name} hands out ${r.sips}.` : r.kind === 'drink' ? `${p.name} drinks ${r.sips}.` : `${p.name} is safe.`);
    if (r.kind === 'give') p.given += r.sips;
    if (r.kind === 'drink') p.drunk += r.sips;
    const finish = st.out ? st.out.label : `finished ${ordinal(order.indexOf(h) + 1)}`;
    app.lastResults[p.id] = { kind: r.kind, headline: r.headline, note: r.note, horse: h.name, finish, pts: gpRound?.[p.id]?.pts ?? null };
    if (r.kind !== 'safe') Online.send(p.id, { t: 'alert', [r.kind]: r.sips, icon: r.kind === 'give' ? '🏆' : '🍺', text: `${h.name} ${finish}. ${r.note}` });
    return `
      <div class="payout ${r.kind}" style="--horse:${h.color}">
        <div class="po-name">${esc(p.name)}</div>
        <div class="po-bet">${plural(bet.stake, 'sip')} on #${horseNo(h)} ${h.name} · ${st.out ? st.out.label : `finished ${ordinal(order.indexOf(h) + 1)}`}</div>
        <div class="po-verdict">${r.headline}</div>
        <div class="po-note">${r.note}</div>
        ${gpRound ? `<div class="po-points">+${gpRound[p.id].pts} pts</div>` : ''}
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
  $('#gp-panel').hidden = !gpRound;
  if (gpRound) {
    $('#gp-panel').innerHTML = `<h3>🏆 Grand Prix standings after race ${app.gp.round} of ${app.gp.rounds}</h3>${gpTable(gpRound)}`;
    const top = gpRanking()[0];
    spoken.push(`After race ${app.gp.round} of ${app.gp.rounds}, ${top.name} leads the Grand Prix with ${app.gp.points[top.id] || 0} points.`);
    app.gp.round++;
  }
  const finished = gpOver();
  $('#next-race').textContent = finished ? '🏆 Final standings ▶' : app.gp ? `Race ${app.gp.round} of ${app.gp.rounds} ▶` : 'Next race ▶';
  showScreen('results');
  Commentator.say(spoken.join(' '), 'big');
}

$('#next-race').addEventListener('click', () => {
  if (gpOver()) showFinal();
  else startBetting();
});
$('#to-lobby').addEventListener('click', () => {
  Commentator.stop();
  renderLobby();
  showScreen('lobby');
});

// ================= Grand Prix =================
const gpOver = () => !!app.gp && app.gp.round > app.gp.rounds;

function raceLabel() {
  return app.gp ? `${app.gp.round} of ${app.gp.rounds}` : app.raceNo;
}

function startGrandPrix() {
  app.ceremony = null;
  app.gp = { round: 1, rounds: app.gpRounds, points: {}, wins: {}, podiums: {}, coin: {}, last: null, prevRank: null };
  startBetting();
}

// Adds this race's points. Returns { playerId: { pts, place } }.
function gpScoreRace(race) {
  const gp = app.gp;
  gp.prevRank = gpRanking().map((p) => p.id);
  const round = {};
  for (const p of app.players.filter((x) => app.bets[x.id])) {
    const h = horseById(app.bets[p.id].horseId);
    const place = race.state[h.id].out ? -1 : race.finishOrder.indexOf(h);
    const pts = gpPoints(place);
    round[p.id] = { pts, place };
    gp.points[p.id] = (gp.points[p.id] || 0) + pts;
    if (place === 0) gp.wins[p.id] = (gp.wins[p.id] || 0) + 1;
    if (place >= 0 && place <= 2) gp.podiums[p.id] = (gp.podiums[p.id] || 0) + 1;
  }
  gp.last = round;
  return round;
}

// Points, then race wins, then podiums, then a coin flip (fixed per Grand Prix).
function gpRanking() {
  const gp = app.gp;
  const v = (o, p) => o[p.id] || 0;
  for (const p of app.players) if (gp.coin[p.id] === undefined) gp.coin[p.id] = Math.random();
  return [...app.players].sort((a, b) =>
    v(gp.points, b) - v(gp.points, a) || v(gp.wins, b) - v(gp.wins, a) ||
    v(gp.podiums, b) - v(gp.podiums, a) || gp.coin[b.id] - gp.coin[a.id]);
}

function gpTable(round = null) {
  const gp = app.gp;
  const ranked = gpRanking();
  return `<table class="tally gp-table">
    <thead><tr><th>#</th><th>Player</th>${round ? '<th>This race</th>' : ''}<th>🏁 Wins</th><th>Points</th></tr></thead>
    <tbody>${ranked.map((p, i) => {
      const before = gp.prevRank ? gp.prevRank.indexOf(p.id) : -1;
      const move = !round || before < 0 || before === i ? '' : before > i ? '<span class="up">▲</span>' : '<span class="down">▼</span>';
      const pts = round?.[p.id]?.pts ?? 0;
      return `<tr class="${i === 0 ? 'leader' : ''}">
        <td>${i + 1}${move}</td><td>${i === 0 ? '👑 ' : ''}${esc(p.name)}</td>
        ${round ? `<td class="${pts ? 'gain' : ''}">+${pts}</td>` : ''}
        <td>${gp.wins[p.id] || 0}</td><td class="gp-pts">${gp.points[p.id] || 0}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function showFinal() {
  const ranked = gpRanking();
  const pts = (p) => app.gp.points[p.id] || 0;
  $('#gp-podium').innerHTML = [1, 0, 2].map((i) => {
    const p = ranked[i];
    if (!p) return '';
    return `
      <div class="podium-slot p${i + 1}" style="--horse:${['#d4a017', '#9aa4ad', '#b06a33'][i]}">
        ${i === 0 ? '<span class="crown">👑</span>' : ''}
        <span class="podium-medal">${['🥇', '🥈', '🥉'][i]}</span>
        <span class="podium-name">${esc(p.name)}</span>
        <div class="podium-block">${pts(p)}<small>pts</small></div>
      </div>`;
  }).join('');
  $('#gp-final-table').innerHTML = gpTable();
  renderCeremony(ranked);
  showScreen('final');
  const placings = [ranked[2] && `In third place, ${ranked[2].name}.`, ranked[1] && `In second, ${ranked[1].name}.`].filter(Boolean).join(' ');
  Commentator.say(`The Grand Prix is over! ${placings} And your champion, with ${app.gp.points[ranked[0].id] || 0} points, ${ranked[0].name}!`, 'big');
}

// Champion hands out a shotgun; second-to-last chooses akevitt or shotgun; last place gets the other.
function renderCeremony(ranked) {
  const el = $('#ceremony');
  const n = ranked.length;
  if (n < 2) {
    app.ceremony = null;
    el.innerHTML = `<div class="cer-card"><div class="cer-icon">🙃</div>
      <div class="cer-title">${esc(ranked[0]?.name || 'Nobody')} wins a Grand Prix against nobody</div>
      <div class="cer-text">Get some friends for the ceremony.</div></div>`;
    return;
  }
  const champ = ranked[0], loser = ranked[n - 1];
  const second = n >= 3 ? ranked[n - 2] : null;      // second-to-last picks; with 2 players the loser does
  const chooser = second || loser;
  const [c1, c2] = GP_PRIZES.choices;
  const st = { target: null, pick: null };
  app.ceremony = { champ, second, loser, chooser, st, act: null };

  const draw = () => {
    const others = ranked.filter((p) => p !== champ);
    const champCard = `
      <div class="cer-card champ">
        <div class="cer-icon">👑</div>
        <div class="cer-role">Champion · ${app.gp.points[champ.id] || 0} pts</div>
        <div class="cer-title">${esc(champ.name)}</div>
        <div class="cer-text">Hands out ${GP_PRIZES.winner}</div>
        ${st.target
          ? `<div class="cer-verdict">🎯 ${esc(st.target.name)} SHOTGUNS a beer!</div>`
          : `<div class="cer-label">Who gets it?</div>
             <div class="cer-buttons">${others.map((p) => `<button class="btn" data-target="${p.id}">${esc(p.name)}</button>`).join('')}</div>`}
      </div>`;
    const pickButtons = `<div class="cer-buttons">${[c1, c2].map((c) =>
      `<button class="btn ${c.id === 'akevitt' ? 'btn-gold' : 'btn-red'}" data-pick="${c.id}">${c.icon} ${c.label}</button>`).join('')}</div>`;
    const chosen = st.pick && GP_PRIZES.choices.find((c) => c.id === st.pick);
    const leftover = st.pick && GP_PRIZES.choices.find((c) => c.id !== st.pick);
    const secondCard = second ? `
      <div class="cer-card second">
        <div class="cer-icon">😬</div>
        <div class="cer-role">Second to last · ${app.gp.points[second.id] || 0} pts</div>
        <div class="cer-title">${esc(second.name)}</div>
        ${chosen
          ? `<div class="cer-verdict">${chosen.icon} ${esc(second.name)} ${chosen.verb}</div>`
          : `<div class="cer-text">Choose your poison. ${esc(loser.name)} gets the other one.</div>${pickButtons}`}
      </div>` : '';
    const loserCard = `
      <div class="cer-card loser">
        <div class="cer-icon">💀</div>
        <div class="cer-role">Dead last · ${app.gp.points[loser.id] || 0} pts</div>
        <div class="cer-title">${esc(loser.name)}</div>
        ${second
          ? (leftover
            ? `<div class="cer-verdict">${leftover.icon} ${esc(loser.name)} ${leftover.verb}</div>`
            : `<div class="cer-text">Takes whatever ${esc(second.name)} doesn't want…</div>`)
          : (chosen
            ? `<div class="cer-verdict">${chosen.icon} ${esc(loser.name)} ${chosen.verb}</div>`
            : `<div class="cer-text">Choose your poison.</div>${pickButtons}`)}
      </div>`;
    el.innerHTML = champCard + secondCard + loserCard;
  };

  // kind 'target' (champion picks a player) or 'pick' (akevitt/shotgun). by: the phone
  // player acting, or null for the laptop (which may act for anyone).
  const act = (kind, value, by = null) => {
    if (kind === 'target' && !st.target && (!by || by === champ) && playerById(+value) && +value !== champ.id) {
      st.target = playerById(+value);
      Commentator.say(`${champ.name} has chosen! ${st.target.name}, shotgun that beer!`, 'big');
      Music.sting('fanfare');
    } else if (kind === 'pick' && !st.pick && (!by || by === chooser) && GP_PRIZES.choices.some((c) => c.id === value)) {
      st.pick = value;
      const c = GP_PRIZES.choices.find((x) => x.id === value);
      const other = GP_PRIZES.choices.find((x) => x.id !== value);
      Commentator.say(second
        ? `${second.name} ${c.verb}! Which means ${loser.name} gets the leftovers: ${other.label}!`
        : `${loser.name} ${c.verb}!`, 'big');
      Music.sting('sad');
    } else return;
    draw();
    const card = el.querySelector(kind === 'target' ? '.champ' : chooser === loser ? '.loser' : '.second');
    if (card) restartAnim(card, 'slam');
    if (kind === 'pick' && second) restartAnim(el.querySelector('.loser'), 'slam');
    phonesDirty();
  };
  app.ceremony.act = act;

  el.onclick = (e) => {
    const t = e.target.closest('[data-target]');
    const pk = e.target.closest('[data-pick]');
    if (t) act('target', t.dataset.target);
    else if (pk) act('pick', pk.dataset.pick);
  };
  draw();
  phonesDirty();
}


$('#new-gp').addEventListener('click', startGrandPrix);
$('#final-lobby').addEventListener('click', () => {
  Commentator.stop();
  app.gp = null;
  renderLobby();
  showScreen('lobby');
});

window.addEventListener('resize', () => {
  if (!$('#screen-race').hidden) app.renderer.resize();
});

// ================= Phones =================
// The laptop runs the game; phones join a room and act as controllers (js/online.js).

// Phones get a fresh view whenever something changes (batched to once per frame).
let phonesPending = false;
function phonesDirty() {
  if (phonesPending || !Online.conns.size) return;
  phonesPending = true;
  setTimeout(() => {
    phonesPending = false;
    for (const p of app.players) if (Online.connected(p.id)) Online.send(p.id, phoneState(p));
  }, 30);
}

const horseInfo = (h) => ({
  id: h.id, no: horseNo(h), name: h.name, color: h.color, trait: h.trait,
  odds: horseOdds(h).label, chance: Math.round(horseOdds(h).chance * 100),
});

// Everything one phone needs to draw its screen.
function phoneState(p) {
  const gp = app.gp;
  const choice = app.choosing && app.race?.pendingChoice === app.choosing && choosersOf(app.choosing).includes(p)
    ? {
      icon: app.choosing.icon, prompt: app.choosing.prompt, verb: app.choosing.verb, count: app.choosing.count,
      options: app.choosing.options.map(horseInfo),
    }
    : null;
  let ceremony = null;
  if (app.phase === 'final' && app.ceremony) {
    const c = app.ceremony;
    const role = p === c.champ ? 'champ' : p === c.second ? 'second' : p === c.loser ? 'loser' : null;
    const chosen = c.st.pick && GP_PRIZES.choices.find((x) => x.id === c.st.pick);
    const leftover = c.st.pick && GP_PRIZES.choices.find((x) => x.id !== c.st.pick);
    let verdict = null;
    if (c.st.target === p) verdict = '🍺💥 You SHOTGUN a beer!';
    if (chosen && p === c.chooser) verdict = (verdict ? verdict + ' And ' : '') + `${chosen.icon} You ${chosen.label.toLowerCase()}!`;
    if (leftover && c.second && p === c.loser) verdict = (verdict ? verdict + ' And ' : '') + `${leftover.icon} You get the leftover: ${leftover.label.toLowerCase()}!`;
    ceremony = {
      role,
      champ: c.champ.name,
      target: c.st.target?.name || null,
      canTarget: role === 'champ' && !c.st.target,
      targets: app.players.filter((x) => x !== c.champ).map((x) => ({ id: x.id, name: x.name })),
      canPick: p === c.chooser && !c.st.pick,
      choices: GP_PRIZES.choices.map(({ id, icon, label }) => ({ id, icon, label })),
      verdict,
    };
  }
  return {
    t: 'state',
    phase: app.phase,
    label: String(raceLabel()),
    me: { name: p.name, drunk: p.drunk, given: p.given, points: gp ? gp.points[p.id] || 0 : null },
    players: app.players.map((x) => ({ name: x.name, ready: !!app.bets[x.id], me: x === p, phone: !!x.phone })),
    horses: HORSES.map(horseInfo),
    bet: app.bets[p.id] || null,
    canBet: app.phase === 'betting',
    choice,
    result: app.phase === 'results' ? app.lastResults?.[p.id] || null : null,
    gp: gp ? {
      round: Math.min(gp.round, gp.rounds), rounds: gp.rounds,
      table: gpRanking().map((x) => ({ name: x.name, points: gp.points[x.id] || 0, me: x === p })),
    } : null,
    ceremony,
  };
}

// Live positions for the phones' mini track.
function pushRace() {
  if (!Online.conns.size || !app.race || app.phase !== 'race') return;
  const race = app.race;
  Online.broadcast({
    t: 'race',
    horses: HORSES.map((h) => {
      const s = race.state[h.id];
      const place = race.finishOrder.indexOf(h);
      return [h.id, Math.round(s.position * 1000) / 1000, s.out ? s.out.label : place >= 0 ? ordinal(place + 1) : ''];
    }),
  });
}

Online.handlers = {
  // A phone says hello: the same phone gets its player back, a new one joins.
  hello(msg) {
    const pid = String(msg.pid || '').slice(0, 64);
    let name = String(msg.name || '').trim().slice(0, 16);
    if (!pid || !name) return null;
    let p = app.players.find((x) => x.phone === pid);
    if (p) return p;
    const taken = (n) => app.players.some((x) => x.name.toLowerCase() === n.toLowerCase());
    for (let k = 2; taken(name); k++) name = `${String(msg.name).trim().slice(0, 13)} ${k}`;
    p = { id: app.nextId++, name, drunk: 0, given: 0, phone: pid };
    app.players.push(p);
    return p;
  },
  joined(p) {
    if (app.phase === 'lobby') renderLobby();
    if (app.phase === 'betting') renderBetting();
    Online.send(p.id, phoneState(p));
    phonesDirty();
  },
  left() {
    if (app.phase === 'lobby') renderLobby();
    if (app.phase === 'betting') renderBetting();
  },
  message(playerId, msg) {
    const p = playerById(playerId);
    if (!p) return;
    if (msg.t === 'bet' && app.phase === 'betting') {
      const stake = Math.floor(Number(msg.stake));
      if (!horseById(msg.horseId) || !(stake >= 1 && stake <= 99)) return;
      app.bets[p.id] = { horseId: msg.horseId, stake };
      if (app.activeId === p.id) selectBettor(nextLocalBettor());
      else renderBetting();
    } else if (msg.t === 'pick' && app.choosing && choosersOf(app.choosing).includes(p)) {
      const ids = [...new Set([].concat(msg.targets || []))];
      submitChoice(app.choosing, app.choosing.options.filter((o) => ids.includes(o.id)));
    } else if (msg.t === 'ceremony' && app.phase === 'final' && app.ceremony) {
      app.ceremony.act(msg.kind, msg.value, p);
    }
  },
  status() {
    renderPhonePanel();
  },
};

// Lobby panel: button to open the room, then the QR code and code to join.
function renderPhonePanel() {
  const el = $('#phone-panel');
  if (!el) return;
  if (!Online.active && Online.status !== 'error' && Online.status !== 'unavailable') {
    el.innerHTML = `<button id="phones-on" class="btn">📱 Let phones join</button>`;
    return;
  }
  if (Online.status !== 'open') {
    el.innerHTML = Online.status === 'starting'
      ? '<div class="hint">Opening a room…</div>'
      : `<div class="hint">${esc(Online.error)}</div><button id="phones-on" class="btn">Try again</button>`;
    return;
  }
  const url = Online.joinUrl();
  const local = location.protocol === 'file:';
  let qr = '';
  if (typeof qrcode !== 'undefined') {
    const q = qrcode(0, 'M');
    q.addData(url);
    q.make();
    qr = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  }
  const n = app.players.filter((p) => p.phone && Online.connected(p.id)).length;
  el.innerHTML = `
    <div class="join-box">
      <div class="join-qr">${qr}</div>
      <div class="join-info">
        <div class="label">Room code</div>
        <div class="join-code">${Online.code}</div>
        <div class="join-url">${esc(url.replace(/^https?:\/\//, ''))}</div>
        <div class="hint">${plural(n, 'phone')} connected</div>
        ${local ? '<div class="join-warn">Phones can only open the join page once the game is online (e.g. GitHub Pages).</div>' : ''}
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

// ================= Commentator button =================
function renderVoiceBtn() {
  const btn = $('#voice-btn');
  btn.hidden = !Commentator.supported;
  btn.textContent = Commentator.modeInfo.icon;
  btn.title = `${Commentator.modeInfo.label} (click to change, M to mute)`;
}
$('#voice-btn').addEventListener('click', () => {
  Commentator.cycle();
  renderVoiceBtn();
});
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'm' || e.metaKey || e.ctrlKey || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  Commentator.toggleMute();
  renderVoiceBtn();
});

function renderMusicBtn() {
  const btn = $('#music-btn');
  btn.hidden = !Music.supported;
  btn.classList.toggle('off', !Music.enabled);
  btn.title = Music.enabled ? 'Music on (click to turn off)' : 'Music off (click to turn on)';
}
$('#music-btn').addEventListener('click', () => {
  Music.setEnabled(!Music.enabled);
  renderMusicBtn();
});

// ================= Init =================
try {
  const saved = Number(localStorage.getItem('derby-gp-rounds'));
  if (saved >= GP_MIN_ROUNDS && saved <= GP_MAX_ROUNDS) app.gpRounds = saved;
} catch { /* ignore */ }
try {
  const saved = localStorage.getItem('derby-chaos');
  if (saved !== null) { setChaosLevel(saved); updateOdds(); }
} catch { /* ignore */ }
renderChaos();
// Christmas lights across the top of the lobby.
for (const el of document.querySelectorAll('.xmas-lights')) {
  el.innerHTML = Array.from({ length: 36 }, (_, i) => `<i style="--d:${(i * 0.37) % 1.5}s"></i>`).join('');
}
Music.init();
Commentator.init();
renderVoiceBtn();
renderMusicBtn();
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
// demo=race starts the race, demo=gp starts a Grand Prix, demo=final jumps to the ceremony.
const DEMO = new URLSearchParams(location.search).get('demo');
if (DEMO === 'final') {
  ['Alice', 'Bob', 'Charlie', 'Dana'].forEach((name) => app.players.push({ id: app.nextId++, name, drunk: 0, given: 0 }));
  startGrandPrix();
  for (const p of app.players) {
    app.gp.points[p.id] = Math.floor(Math.random() * 40);
    app.gp.wins[p.id] = Math.floor(Math.random() * 3);
  }
  app.gp.round = app.gp.rounds + 1;
  showFinal();
} else if (DEMO !== null) {
  ['Alice', 'Bob', 'Charlie'].forEach((name) => app.players.push({ id: app.nextId++, name, drunk: 0, given: 0 }));
  if (DEMO === 'gp') startGrandPrix();
  else startBetting();
  for (const p of app.players) {
    app.bets[p.id] = { horseId: HORSES[Math.floor(Math.random() * HORSES.length)].id, stake: 1 + Math.floor(Math.random() * 5) };
  }
  selectBettor(null);
  if (DEMO === 'race') startRace();
}
