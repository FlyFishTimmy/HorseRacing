// Reindeer Rocket phone (rocket-phone.html). Joins the big screen's room, places the
// stake and has the CASH OUT button. The big screen decides everything; the phone
// draws the latest `state` and runs the multiplier smoothly between `tick`s.

const ROCKET_PREFIX = 'derbyrocket-v1-';   // must match ROCKET.prefix in rocket.js
const $p = (sel) => document.querySelector(sel);
const escP = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const fmt = (m) => `×${m.toFixed(2)}`;
const payout = (stake, m) => Math.max(0, Math.round(stake * (m - 1)));   // same rule as rocket.js

const P = {
  pid: store.get('derby-pid') || (() => {
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    store.set('derby-pid', id);
    return id;
  })(),
  name: store.get('derby-name') || '',
  code: (new URLSearchParams(location.search).get('room') || store.get('rocket-room') || '').toUpperCase(),
  peer: null, conn: null,
  status: 'join',      // join | connecting | connected | lost | error | kicked
  error: '',
  view: null,
  stake: null, editing: false, cashing: false,
  m: 1, rate: 0, tickAt: 0,
  alerts: [], retryTimer: null, wakeLock: null,
};

// ---------- Connection (same pattern as the horse racing phone) ----------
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
    const conn = P.peer.connect(ROCKET_PREFIX + P.code, { reliable: true });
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
    if (P.view) return lost();
    P.status = 'error';
    P.error = `No Reindeer Rocket game found with code ${P.code}. Check the code on the big screen.`;
    clearTimeout(P.retryTimer);
    return render();
  }
  lost();
}

const send = (msg) => { if (P.conn && P.status === 'connected') P.conn.send(msg); };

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
      P.m = msg.m; P.rate = msg.phase === 'flight' ? msg.rate : 0; P.tickAt = performance.now();
      if (msg.phase !== 'betting') P.editing = false;
      if (msg.phase === 'betting' && before?.phase !== 'betting') P.stake = msg.lastStake;
      if (msg.bet?.cashedAt != null || msg.phase !== 'flight') P.cashing = false;
      render();
      break;
    }
    case 'tick':
      P.m = msg.m; P.rate = msg.rate; P.tickAt = performance.now();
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

async function keepAwake() {
  try {
    if ('wakeLock' in navigator && !P.wakeLock) {
      P.wakeLock = await navigator.wakeLock.request('screen');
      P.wakeLock.addEventListener('release', () => { P.wakeLock = null; });
    }
  } catch { /* fine */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (P.status === 'connected') keepAwake();
  if ((P.status === 'connected' && P.conn && !P.conn.open) || P.status === 'lost') connect();
});

// ---------- Drawing ----------
// The multiplier keeps climbing on the phone between ticks (at most half a second
// ahead, so a missed tick can't run it far past a crash the phone hasn't heard of).
function liveMult() {
  const ahead = Math.min(0.5, (performance.now() - P.tickAt) / 1000);
  return P.m * Math.exp(P.rate * ahead);
}

function render() {
  $p('#app').innerHTML = screenHtml();
}

function screenHtml() {
  switch (P.status) {
    case 'join': return joinHtml();
    case 'connecting': return `<div class="ph-center"><div class="ph-spin">🚀</div><p>Joining room <b>${escP(P.code)}</b>…</p>
      <button class="btn btn-ghost" data-act="cancel">Cancel</button></div>`;
    case 'error': return `<div class="ph-center"><div class="ph-big-icon">😕</div><p>${escP(P.error)}</p>
      <button class="btn btn-gold" data-act="rejoin">Try again</button></div>`;
    case 'kicked': return `<div class="ph-center"><div class="ph-big-icon">👋</div><p>The host removed you from the game.</p>
      <button class="btn btn-gold" data-act="rejoin">Join again</button></div>`;
  }
  const v = P.view;
  if (!v) return '<div class="ph-center"><div class="ph-spin">🚀</div><p>Connected, waiting for the game…</p></div>';
  const lostBar = P.status === 'lost' ? '<div class="ph-lost">Reconnecting…</div>' : '';
  return lostBar + `
    <header class="ph-head">
      <div class="ph-me">${escP(v.me.name)}</div>
      <div class="ph-tally"><span>🍺 ${v.me.drunk}</span><span>🫵 ${v.me.given}</span></div>
    </header>` + phaseHtml(v);
}

function joinHtml() {
  return `
    <div class="ph-join">
      <div class="ph-logo">🦌🚀<h1>Reindeer<br>Rocket</h1></div>
      <form id="join-form" class="panel ph-join-form">
        <label class="label" for="room">Room code</label>
        <input id="room" class="ph-code-input" maxlength="${ONLINE.codeLength}" autocomplete="off" autocapitalize="characters" value="${escP(P.code)}" placeholder="ABCD">
        <label class="label" for="name">Your name</label>
        <input id="name" maxlength="16" autocomplete="off" value="${escP(P.name)}" placeholder="Name">
        <button class="btn btn-big btn-gold">Join ▶</button>
      </form>
    </div>`;
}

function phaseHtml(v) {
  if (v.screen === 'lobby') {
    return `<section class="ph-card"><div class="ph-big-icon">🦌</div><h2>You're in!</h2>
      <p class="ph-muted">Waiting for the host to start…</p>${playersHtml(v)}</section>`;
  }
  const b = v.bet;
  switch (v.phase) {
    case 'betting': {
      if (b && !P.editing) {
        return `<section class="ph-card"><h2>Round ${v.round}</h2>
          <div class="rkp-mult">${b.stake} 🍺</div>
          <p>You're riding with <b>${b.stake} sip${b.stake === 1 ? '' : 's'}</b>.</p>
          <button class="btn btn-ghost" data-act="edit">Change stake</button>
          <p class="ph-muted">Waiting for the launch…</p>${playersHtml(v, true)}</section>`;
      }
      return `<section class="ph-card"><h2>Round ${v.round} · Your stake</h2>
        <div class="rkp-stakes">${v.stakes.map((s) => `<button class="${P.stake === s ? 'picked' : ''}" data-stake="${s}">${s}</button>`).join('')}</div>
        <p class="ph-muted">Crash with it on board: drink it. Cash out in time: hand out stake × (multiplier − 1).</p>
        <button class="btn btn-big btn-gold" data-act="bet" ${P.stake ? '' : 'disabled'}>Ride with ${P.stake || '…'} 🚀</button>
        <button class="btn btn-ghost" data-act="sitout">Sit this one out</button></section>`;
    }
    case 'countdown':
    case 'flight': {
      const counting = v.phase === 'countdown';
      if (!b) return `<section class="ph-card"><h2>Watching</h2><div id="mult" class="rkp-mult">${counting ? 'Get ready…' : fmt(liveMult())}</div>
        <p class="ph-muted">You're sitting this round out.</p></section>`;
      if (b.cashedAt != null) {
        return `<section class="ph-card"><h2>Cashed out! 😮‍💨</h2><div class="rkp-mult">${fmt(b.cashedAt)}</div>
          <p>${b.payout ? `You'll hand out <b>${b.payout}</b> at the reveal.` : 'Safe, but too early to win anything.'}</p>
          <div id="mult" class="ph-muted"></div></section>`;
      }
      return `<section class="ph-card"><div id="mult" class="rkp-mult">${counting ? 'Get ready…' : fmt(liveMult())}</div>
        <button id="cash" class="rkp-cash" ${counting || P.cashing ? 'disabled' : ''}>${P.cashing ? 'Cashing…' : 'CASH OUT'}<small id="cash-sub">${counting ? `Riding with ${b.stake}` : `hand out ${payout(b.stake, liveMult())}`}</small></button>
        <p class="ph-muted">Stake: ${b.stake} sip${b.stake === 1 ? '' : 's'}</p></section>`;
    }
    case 'crashed':
    case 'reveal':
    case 'summary': {
      const r = v.result;
      const mine = r ? `<div class="ph-result ${r.kind}">
          <div class="ph-verdict">${r.kind === 'drink' ? `DRINK ${r.sips} 🍺` : r.kind === 'give' ? `HAND OUT ${r.sips} 🫵` : 'SAFE 😮‍💨'}</div>
          <div class="ph-muted">${r.at ? `Cashed out at ${fmt(r.at)}` : 'Still on board at the crash'}</div></div>`
        : b ? '<p class="ph-muted">Your result is coming up… 🥁</p>' : '<p class="ph-muted">You sat this round out.</p>';
      return `<section class="ph-card"><h2>💥 Crashed at ${fmt(v.crash)}</h2>${mine}
        ${v.phase === 'summary' ? '<p class="ph-muted">Next round coming up…</p>' : ''}</section>`;
    }
  }
  return '';
}

function playersHtml(v, ready = false) {
  return `<ul class="ph-players">${v.players.map((p) => `<li class="${p.me ? 'me' : ''}">${escP(p.name)}${ready ? (p.ready ? ' <span class="ok">✓</span>' : ' <span class="wait">…</span>') : ''}</li>`).join('')}</ul>`;
}

// Smooth multiplier on the cash-out screen.
function animate() {
  const v = P.view;
  if (v && v.phase === 'flight' && P.status !== 'join') {
    const m = liveMult();
    const el = $p('#mult');
    if (el && el.classList.contains('rkp-mult')) {
      el.textContent = fmt(m);
      el.className = `rkp-mult${m >= 5 ? ' hot' : m >= 2 ? ' warm' : ''}`;
    }
    const sub = $p('#cash-sub');
    if (sub && v.bet && !P.cashing) sub.textContent = `hand out ${payout(v.bet.stake, m)}`;
  }
  requestAnimationFrame(animate);
}

function showAlert() {
  const a = P.alerts[0];
  const el = $p('#alert');
  if (!a) return (el.hidden = true);
  const drink = a.drink || 0, give = a.give || 0;
  el.className = `ph-alert ${drink ? 'drink' : 'give'}`;
  el.innerHTML = `
    <div class="ph-alert-icon">${a.icon || (drink ? '🍺' : '🫵')}</div>
    <div class="ph-alert-big">${drink ? `DRINK ${drink}` : `HAND OUT ${give}`}</div>
    <div class="ph-alert-text">${escP(a.text || '')}</div>
    <div class="ph-muted">Tap to close</div>`;
  el.hidden = false;
  navigator.vibrate?.(drink ? [250, 120, 250] : [80, 60, 80]);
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
  store.set('rocket-room', code);
  store.set('derby-name', name);
  connect();
});

// Cash out on touch-down: every millisecond counts.
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#cash') || P.cashing || P.view?.phase !== 'flight') return;
  e.preventDefault();
  P.cashing = true;
  send({ t: 'cash' });
  navigator.vibrate?.(60);
  const btn = $p('#cash');
  btn.disabled = true;
  btn.firstChild.textContent = 'Cashing…';
});

document.addEventListener('click', (e) => {
  if (e.target.closest('#alert')) return nextAlert();
  const v = P.view;
  let b;
  if ((b = e.target.closest('[data-stake]'))) { P.stake = Number(b.dataset.stake); render(); }
  else if ((b = e.target.closest('[data-act]'))) {
    switch (b.dataset.act) {
      case 'bet': if (P.stake) { send({ t: 'bet', stake: P.stake }); P.editing = false; } break;
      case 'sitout': send({ t: 'bet', stake: 0 }); P.editing = true; break;
      case 'edit': P.editing = true; P.stake = v?.bet?.stake ?? P.stake; render(); break;
      case 'cancel': clearTimeout(P.retryTimer); P.conn?.close(); P.status = 'join'; render(); break;
      case 'rejoin': P.status = 'join'; render(); break;
    }
  }
});

render();
requestAnimationFrame(animate);
if (P.code && P.name && new URLSearchParams(location.search).get('room')) connect();
