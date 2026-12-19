// Phone controller (phone.html). Joins the host's room (see js/online.js), shows this
// player's view of the game and sends their actions. The host decides everything;
// the phone just draws the latest `state` it got.

const $p = (sel) => document.querySelector(sel);
const escP = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const P = {
  pid: store.get('derby-pid') || (() => {
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    store.set('derby-pid', id);
    return id;
  })(),
  name: store.get('derby-name') || '',
  code: (new URLSearchParams(location.search).get('room') || store.get('derby-room') || '').toUpperCase(),
  peer: null,
  conn: null,
  status: 'join',      // join | connecting | connected | lost | error | kicked
  error: '',
  view: null,          // last state from the host
  race: null,          // [[horseId, position, label]] live positions
  draft: { horseId: null, stake: 1 },
  editingBet: false,
  picks: new Set(),
  pickSent: false,
  alerts: [],
  retryTimer: null,
  wakeLock: null,
};

// ---------- Connection ----------
function connect() {
  clearTimeout(P.retryTimer);
  if (typeof Peer === 'undefined') {
    P.status = 'error';
    P.error = 'Could not load the connection library. Check your internet connection.';
    return render();
  }
  P.status = P.view ? 'lost' : 'connecting';
  render();
  if (!P.peer || P.peer.destroyed) {
    P.peer = new Peer();
    P.peer.on('error', onPeerError);
    P.peer.on('disconnected', () => { if (!P.peer.destroyed) P.peer.reconnect(); });
  }
  const go = () => {
    P.conn?.close();
    const conn = P.peer.connect(ONLINE.prefix + P.code, { reliable: true });
    P.conn = conn;
    conn.on('open', () => {
      if (P.conn !== conn) return;
      P.status = 'connected';
      conn.send({ t: 'hello', pid: P.pid, name: P.name });
      keepAwake();
      render();
    });
    conn.on('data', (msg) => P.conn === conn && onMessage(msg));
    conn.on('close', () => P.conn === conn && lost());
    conn.on('error', () => P.conn === conn && lost());
    // No answer at all: try again.
    P.retryTimer = setTimeout(() => { if (P.conn === conn && P.status !== 'connected') lost(); }, 9000);
  };
  if (P.peer.open) go();
  else P.peer.once('open', go);
}

function lost() {
  if (P.status === 'kicked' || P.status === 'join' || P.status === 'error') return;
  P.status = P.view ? 'lost' : 'connecting';
  render();
  clearTimeout(P.retryTimer);
  P.retryTimer = setTimeout(connect, 2500);
}

function onPeerError(e) {
  if (e.type === 'peer-unavailable') {
    if (P.view) return lost();   // the host was there before: keep trying
    P.status = 'error';
    P.error = `No game found with code ${P.code}. Check the code on the big screen.`;
    clearTimeout(P.retryTimer);
    return render();
  }
  lost();
}

function send(msg) {
  if (P.conn && P.status === 'connected') P.conn.send(msg);
}

function onMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.t) {
    case 'welcome':
      P.name = msg.name;
      store.set('derby-name', P.name);
      break;
    case 'state': {
      const before = P.view;
      P.view = msg;
      if (msg.phase !== 'betting') P.editingBet = false;
      if (msg.phase === 'betting' && before?.phase !== 'betting') P.draft = { horseId: null, stake: msg.bet?.stake || P.draft.stake || 1 };
      if (!msg.choice) { P.picks.clear(); P.pickSent = false; }
      if (msg.phase !== 'race') P.race = null;
      render();
      break;
    }
    case 'race':
      P.race = msg.horses;
      drawTrack();
      break;
    case 'alert':
      P.alerts.push(msg);
      if (P.alerts.length === 1) showAlert();
      break;
    case 'error':
      P.status = 'error';
      P.error = msg.text;
      render();
      break;
    case 'kicked':
      P.status = 'kicked';
      P.conn?.close();
      render();
      break;
  }
}

// Keep the screen on while connected (where supported).
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && !P.wakeLock) {
      P.wakeLock = await navigator.wakeLock.request('screen');
      P.wakeLock.addEventListener('release', () => { P.wakeLock = null; });
    }
  } catch { /* not allowed: fine */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (P.status === 'connected') keepAwake();
  if ((P.status === 'connected' && P.conn && !P.conn.open) || P.status === 'lost') connect();
});

// ---------- Drawing ----------
function render() {
  const app = $p('#app');
  app.innerHTML = screenHtml();
  drawTrack();
}

function screenHtml() {
  switch (P.status) {
    case 'join': return joinHtml();
    case 'connecting': return `<div class="ph-center"><div class="ph-spin">🏇</div><p>Joining room <b>${escP(P.code)}</b>…</p>
      <button class="btn btn-ghost" data-act="cancel">Cancel</button></div>`;
    case 'error': return `<div class="ph-center"><div class="ph-big-icon">😕</div><p>${escP(P.error)}</p>
      <button class="btn btn-gold" data-act="rejoin">Try again</button></div>`;
    case 'kicked': return `<div class="ph-center"><div class="ph-big-icon">👋</div><p>The host removed you from the game.</p>
      <button class="btn btn-gold" data-act="rejoin">Join again</button></div>`;
  }
  const v = P.view;
  if (!v) return `<div class="ph-center"><div class="ph-spin">🏇</div><p>Connected, waiting for the game…</p></div>`;
  const lostBar = P.status === 'lost' ? '<div class="ph-lost">Reconnecting…</div>' : '';
  return lostBar + headerHtml(v) + phaseHtml(v) + (v.choice ? choiceHtml(v.choice) : '');
}

function joinHtml() {
  return `
    <div class="ph-join">
      <div class="ph-logo">🏇<h1>Derby<br>Drinks</h1></div>
      <form id="join-form" class="panel ph-join-form">
        <label class="label" for="room">Room code</label>
        <input id="room" class="ph-code-input" maxlength="${ONLINE.codeLength}" autocomplete="off" autocapitalize="characters" value="${escP(P.code)}" placeholder="ABCD">
        <label class="label" for="name">Your name</label>
        <input id="name" maxlength="16" autocomplete="off" value="${escP(P.name)}" placeholder="Name">
        <button class="btn btn-big btn-gold">Join ▶</button>
      </form>
    </div>`;
}

function headerHtml(v) {
  const pts = v.me.points != null ? `<span>🏆 ${v.me.points} pts</span>` : '';
  return `
    <header class="ph-head">
      <div class="ph-me">${escP(v.me.name)}</div>
      <div class="ph-tally"><span>🍺 ${v.me.drunk}</span><span>🫵 ${v.me.given}</span>${pts}</div>
    </header>`;
}

function phaseHtml(v) {
  switch (v.phase) {
    case 'lobby': return `
      <section class="ph-card">
        <div class="ph-big-icon">🍻</div>
        <h2>You're in!</h2>
        <p class="ph-muted">Waiting for the host to start…</p>
        ${playersHtml(v)}
      </section>`;
    case 'betting': return bettingHtml(v);
    case 'race': return `
      <section class="ph-card">
        <h2>Race ${escP(v.label)}</h2>
        ${v.bet ? `<p class="ph-muted">Your horse: <b>${escP(horse(v, v.bet.horseId)?.name || '')}</b> · ${v.bet.stake} 🍺</p>` : '<p class="ph-muted">You\'re watching this one. Bet next race!</p>'}
        <div id="ph-track" class="ph-track"></div>
      </section>`;
    case 'results': return resultsHtml(v);
    case 'final': return finalHtml(v);
    default: return '';
  }
}

const horse = (v, id) => v.horses.find((h) => h.id === id);

function playersHtml(v, showReady = false) {
  return `<ul class="ph-players">${v.players.map((p) => `
    <li class="${p.me ? 'me' : ''}">${p.phone ? '📱' : '💻'} ${escP(p.name)}${showReady ? (p.ready ? ' <span class="ok">✓</span>' : ' <span class="wait">…</span>') : ''}</li>`).join('')}</ul>`;
}

function bettingHtml(v) {
  if (!v.canBet) return '';
  if (v.bet && !P.editingBet) {
    const h = horse(v, v.bet.horseId);
    return `
      <section class="ph-card">
        <h2>Race ${escP(v.label)}</h2>
        <div class="ph-locked" style="--horse:${h.color}">
          <span class="ph-no">${h.no}</span>
          <div><div class="ph-hname">${escP(h.name)}</div><div class="ph-muted">${v.bet.stake} sip${v.bet.stake === 1 ? '' : 's'} · ${h.odds}</div></div>
          <span class="ph-check">✓</span>
        </div>
        <button class="btn btn-ghost" data-act="edit-bet">Change bet</button>
        <p class="ph-muted">Waiting for everyone…</p>
        ${playersHtml(v, true)}
      </section>`;
  }
  const d = P.draft;
  return `
    <section class="ph-card">
      <h2>Race ${escP(v.label)} · Place your bet</h2>
      <div class="ph-horses">${v.horses.map((h) => `
        <button class="ph-horse${d.horseId === h.id ? ' picked' : ''}" data-horse="${h.id}" style="--horse:${h.color}">
          <span class="ph-no">${h.no}</span>
          <span class="ph-hname">${escP(h.name)}<small>${escP(h.trait)} · ${h.chance}% to win</small></span>
          <span class="ph-odds">${h.odds}</span>
        </button>`).join('')}
      </div>
      <div class="ph-stake">
        <span class="label">Stake</span>
        <button class="btn btn-ghost ph-step" data-stake="-1">−</button>
        <b>${d.stake}</b>
        <button class="btn btn-ghost ph-step" data-stake="1">+</button>
        <span class="label">sip${d.stake === 1 ? '' : 's'}</span>
      </div>
      <button class="btn btn-big btn-gold ph-lock" data-act="bet" ${d.horseId ? '' : 'disabled'}>Lock it in ✓</button>
    </section>`;
}

function resultsHtml(v) {
  const r = v.result;
  const gp = v.gp ? `
    <h3>🏆 Grand Prix · race ${v.gp.round} of ${v.gp.rounds}</h3>
    <ol class="ph-table">${v.gp.table.map((x) => `<li class="${x.me ? 'me' : ''}"><span>${escP(x.name)}</span><b>${x.points}</b></li>`).join('')}</ol>` : '';
  return `
    <section class="ph-card">
      <h2>Race ${escP(v.label)} results</h2>
      ${r ? `
        <div class="ph-result ${r.kind}">
          <div class="ph-verdict">${escP(r.headline)}</div>
          <div>${escP(r.horse)} ${escP(r.finish)}</div>
          <div class="ph-muted">${escP(r.note)}</div>
          ${r.pts != null ? `<div class="po-points">+${r.pts} pts</div>` : ''}
        </div>` : '<p class="ph-muted">You sat this one out.</p>'}
      ${gp}
      <p class="ph-muted">Next race coming up…</p>
    </section>`;
}

function finalHtml(v) {
  const c = v.ceremony;
  const table = v.gp ? `<ol class="ph-table">${v.gp.table.map((x) => `<li class="${x.me ? 'me' : ''}"><span>${escP(x.name)}</span><b>${x.points}</b></li>`).join('')}</ol>` : '';
  if (!c) return `<section class="ph-card"><h2>🏆 Grand Prix over!</h2>${table}</section>`;
  const roleText = { champ: '👑 You are the CHAMPION!', second: '😬 Second to last…', loser: '💀 Dead last.' }[c.role] || `👑 ${escP(c.champ)} is the champion`;
  let action = '';
  if (c.canTarget) {
    action = `<p>Hand out your shotgun. Who gets it?</p>
      <div class="ph-buttons">${c.targets.map((t) => `<button class="btn" data-target="${t.id}">${escP(t.name)}</button>`).join('')}</div>`;
  } else if (c.canPick) {
    action = `<p>Choose your poison:</p>
      <div class="ph-buttons">${c.choices.map((x) => `<button class="btn ${x.id === 'akevitt' ? 'btn-gold' : 'btn-red'}" data-pick="${x.id}">${x.icon} ${escP(x.label)}</button>`).join('')}</div>`;
  } else if (c.role === 'loser' && !c.verdict) {
    action = '<p class="ph-muted">Waiting to hear what you get…</p>';
  }
  return `
    <section class="ph-card">
      <h2>${roleText}</h2>
      ${action}
      ${c.verdict ? `<div class="ph-result drink"><div class="ph-verdict">${escP(c.verdict)}</div></div>` : ''}
      ${c.target && !c.verdict ? `<p class="ph-muted">${escP(c.target)} has to shotgun a beer.</p>` : ''}
      ${table}
    </section>`;
}

function choiceHtml(c) {
  return `
    <div class="ph-choice">
      <div class="ph-big-icon">${c.icon}</div>
      <h2>${escP(c.prompt)}</h2>
      ${P.pickSent ? '<p class="ph-muted">Sent! ⏳</p>' : `
        <div class="ph-horses">${c.options.map((h) => `
          <button class="ph-horse${P.picks.has(h.id) ? ' picked' : ''}" data-pickhorse="${h.id}" style="--horse:${h.color}">
            <span class="ph-no">${h.no}</span><span class="ph-hname">${escP(h.name)}</span>
          </button>`).join('')}
        </div>
        <button class="btn btn-big btn-gold" data-act="pick" ${P.picks.size === c.count ? '' : 'disabled'}>${escP(c.verb)} (${P.picks.size}/${c.count})</button>`}
    </div>`;
}

// Mini track: one bar per horse, leader on top, your horse highlighted.
function drawTrack() {
  const el = $p('#ph-track');
  const v = P.view;
  if (!el || !v) return;
  const rows = (P.race || v.horses.map((h) => [h.id, 0, ''])).map(([id, pos, label]) => ({ h: horse(v, id), pos, label }))
    .sort((a, b) => b.pos - a.pos);
  const mine = v.bet?.horseId;
  el.innerHTML = rows.map(({ h, pos, label }) => `
    <div class="ph-lane${h.id === mine ? ' mine' : ''}${/^\d/.test(label) || !label ? '' : ' out'}" style="--horse:${h.color}">
      <span class="ph-no">${h.no}</span>
      <div class="ph-bar"><div class="ph-fill" style="width:${Math.max(2, pos * 100)}%"><span>🏇</span></div></div>
      <span class="ph-lbl">${escP(label)}</span>
    </div>`).join('');
}

function showAlert() {
  const a = P.alerts[0];
  const el = $p('#alert');
  if (!a) return (el.hidden = true);
  // { drink, give } sips (older hosts sent { kind, sips }).
  const drink = a.drink ?? (a.kind === 'drink' ? a.sips : 0);
  const giveN = a.give ?? (a.kind === 'give' ? a.sips : 0);
  const give = !drink;
  el.className = `ph-alert ${give ? 'give' : 'drink'}`;
  el.innerHTML = `
    <div class="ph-alert-icon">${a.icon || (give ? '🫵' : '🍺')}</div>
    <div class="ph-alert-big">${drink ? `DRINK ${drink}` : `HAND OUT ${giveN}`}</div>
    ${drink && giveN ? `<div class="ph-alert-big ph-alert-also">+ HAND OUT ${giveN}</div>` : ''}
    <div class="ph-alert-text">${escP(a.text || '')}</div>
    <div class="ph-muted">Tap to close</div>`;
  el.hidden = false;
  navigator.vibrate?.(give ? [80, 60, 80] : [250, 120, 250]);
  clearTimeout(showAlert.timer);
  showAlert.timer = setTimeout(nextAlert, 5000);
}
function nextAlert() {
  P.alerts.shift();
  showAlert();
}

// ---------- Input ----------
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'join-form') return;
  e.preventDefault();
  const code = $p('#room').value.trim().toUpperCase();
  const name = $p('#name').value.trim();
  if (code.length !== ONLINE.codeLength || !name) return;
  P.code = code;
  P.name = name;
  store.set('derby-room', code);
  store.set('derby-name', name);
  connect();
});

document.addEventListener('click', (e) => {
  if (e.target.closest('#alert')) return nextAlert();
  const t = (sel) => e.target.closest(sel);
  const v = P.view;
  let b;
  if ((b = t('[data-horse]'))) { P.draft.horseId = b.dataset.horse; render(); }
  else if ((b = t('[data-stake]'))) { P.draft.stake = Math.max(1, Math.min(99, P.draft.stake + Number(b.dataset.stake))); render(); }
  else if ((b = t('[data-pickhorse]')) && v?.choice) {
    const id = b.dataset.pickhorse;
    if (P.picks.has(id)) P.picks.delete(id);
    else if (v.choice.count === 1) { P.picks.clear(); P.picks.add(id); }
    else if (P.picks.size < v.choice.count) P.picks.add(id);
    render();
  } else if ((b = t('[data-target]'))) send({ t: 'ceremony', kind: 'target', value: Number(b.dataset.target) });
  else if ((b = t('[data-pick]'))) send({ t: 'ceremony', kind: 'pick', value: b.dataset.pick });
  else if ((b = t('[data-act]'))) {
    switch (b.dataset.act) {
      case 'bet':
        if (!P.draft.horseId) return;
        send({ t: 'bet', horseId: P.draft.horseId, stake: P.draft.stake });
        P.editingBet = false;
        break;
      case 'edit-bet':
        P.editingBet = true;
        P.draft = { horseId: v.bet?.horseId || null, stake: v.bet?.stake || 1 };
        render();
        break;
      case 'pick':
        if (v?.choice && P.picks.size === v.choice.count) {
          send({ t: 'pick', targets: [...P.picks] });
          P.pickSent = true;
          render();
        }
        break;
      case 'cancel':
        clearTimeout(P.retryTimer);
        P.conn?.close();
        P.status = 'join';
        render();
        break;
      case 'rejoin':
        P.status = 'join';
        render();
        break;
    }
  }
});

// ---------- Start ----------
render();
if (P.code && P.name && new URLSearchParams(location.search).get('room')) connect();
