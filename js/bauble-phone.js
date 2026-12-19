// Bauble Bandits phone (bauble-phone.html). Joins the big screen's room; on your turn
// it picks the stake and has the SPIN button. The big screen decides everything.

const BAUBLE_PREFIX = 'derbybauble-v1-';   // must match BAUBLE.prefix in bauble-logic.js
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
  code: (new URLSearchParams(location.search).get('room') || store.get('bauble-room') || '').toUpperCase(),
  peer: null, conn: null,
  status: 'join',      // join | connecting | connected | lost | error | kicked
  error: '',
  view: null,
  stake: null, spinning: false, live: null,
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
    const conn = P.peer.connect(BAUBLE_PREFIX + P.code, { reliable: true });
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
    P.error = `No Bauble Bandits game found with code ${P.code}. Check the code on the big screen.`;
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
      if (msg.phase === 'stake' && (before?.phase !== 'stake' || before?.turnNo !== msg.turnNo)) {
        P.stake = msg.stake;
        if (msg.current?.me) navigator.vibrate?.([120, 80, 120]);   // your turn
      }
      if (msg.phase !== 'stake') P.spinning = false;
      P.live = null;
      render();
      break;
    }
    case 'live':
      P.live = msg;
      if ($p('#live-points')) {
        $p('#live-points').textContent = msg.points;
        $p('#live-sips').textContent = msg.sips > 0 ? `hand out ${msg.sips}` : 'no win yet';
      }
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
function render() {
  $p('#app').innerHTML = screenHtml();
}

function screenHtml() {
  switch (P.status) {
    case 'join': return joinHtml();
    case 'connecting': return `<div class="ph-center"><div class="ph-spin">🎁</div><p>Joining room <b>${escP(P.code)}</b>…</p>
      <button class="btn btn-ghost" data-act="cancel">Cancel</button></div>`;
    case 'error': return `<div class="ph-center"><div class="ph-big-icon">😕</div><p>${escP(P.error)}</p>
      <button class="btn btn-gold" data-act="rejoin">Try again</button></div>`;
    case 'kicked': return `<div class="ph-center"><div class="ph-big-icon">👋</div><p>The host removed you from the game.</p>
      <button class="btn btn-gold" data-act="rejoin">Join again</button></div>`;
  }
  const v = P.view;
  if (!v) return '<div class="ph-center"><div class="ph-spin">🎁</div><p>Connected, waiting for the game…</p></div>';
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
      <div class="ph-logo">🎄🦹<h1>Bauble<br>Bandits</h1></div>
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
    return `<section class="ph-card"><div class="ph-big-icon">🎁</div><h2>You're in!</h2>
      <p class="ph-muted">Waiting for the host to start…</p></section>`;
  }
  const mine = v.current?.me;
  const who = escP(v.current?.name || '');
  switch (v.phase) {
    case 'stake':
      if (!mine) {
        return `<section class="ph-card"><h2>${who}'s turn</h2><div class="ph-big-icon">🎰</div>
          <p class="ph-muted">Watch the big screen.${v.upNext === v.me.name ? ' <b>You\'re up next!</b>' : ''}</p></section>`;
      }
      return `<section class="ph-card"><h2>Your turn! 🎁</h2>
        <div class="rkp-stakes">${v.stakes.map((s) => `<button class="${P.stake === s ? 'picked' : ''}" data-stake="${s}">${s}</button>`).join('')}</div>
        <p class="ph-muted">Win nothing: drink your stake. Grab lots of baubles: hand out sips.</p>
        <button class="bbp-spin" data-act="spin" ${P.spinning ? 'disabled' : ''}>${P.spinning ? 'SPINNING…' : 'SPIN'}<small style="display:block;font-size:1.1rem">${P.stake} sip${P.stake === 1 ? '' : 's'} at stake</small></button></section>`;
    case 'spinning': {
      const live = P.live || v;
      return `<section class="ph-card"><h2>${mine ? 'Your spin!' : `${who} is spinning`}</h2>
        <div id="live-points" class="bbp-live">${live.points}</div><p class="ph-muted">points</p>
        <p id="live-sips" class="rkp-mult" style="font-size:1.6rem">${live.sips > 0 ? `hand out ${live.sips}` : 'no win yet'}</p>
        <p class="ph-muted">Stake: ${v.curStake}</p></section>`;
    }
    case 'result': {
      const r = v.result;
      return `<section class="ph-card"><h2>${mine ? 'Your result' : `${who}'s result`}</h2>
        <div class="ph-result ${r.kind}">
          <div class="ph-verdict">${r.kind === 'drink' ? `DRINK ${r.sips} 🍺` : `HAND OUT ${r.sips} 🫵`}</div>
          <div class="ph-muted">${r.points} points${r.bonus ? ' · 🌟 Juleaften bonus' : ''}</div></div>
        ${v.upNext === v.me.name ? '<p><b>You\'re up next!</b></p>' : ''}</section>`;
    }
  }
  return '';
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
  store.set('bauble-room', code);
  store.set('derby-name', name);
  connect();
});

document.addEventListener('click', (e) => {
  if (e.target.closest('#alert')) return nextAlert();
  let b;
  if ((b = e.target.closest('[data-stake]'))) {
    P.stake = Number(b.dataset.stake);
    send({ t: 'stake', stake: P.stake });   // shows on the big screen
    render();
  } else if ((b = e.target.closest('[data-act]'))) {
    switch (b.dataset.act) {
      case 'spin':
        if (P.spinning || !P.stake) break;
        P.spinning = true;
        send({ t: 'spin', stake: P.stake });
        navigator.vibrate?.(60);
        render();
        break;
      case 'cancel': clearTimeout(P.retryTimer); P.conn?.close(); P.status = 'join'; render(); break;
      case 'rejoin': P.status = 'join'; render(); break;
    }
  }
});

render();
if (P.code && P.name && new URLSearchParams(location.search).get('room')) connect();
