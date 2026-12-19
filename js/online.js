// Phones as controllers. The host page (index.html) runs the whole game; each
// phone (phone.html) joins a room with a 4-letter code, sends actions (bet, pick
// targets, ceremony choices) and gets its own view of the game back.
//
// Transport: PeerJS (WebRTC). A free public PeerJS server only introduces the
// phones to the host; after that they talk directly. The host's peer id is
// ONLINE.prefix + room code, so phones can find it from the code alone.
//
// Messages (all plain objects with a `t` type):
//   phone → host  hello {pid, name}   bet {horseId, stake}   pick {targets: [horseId]}
//                 ceremony {kind: 'target'|'pick', value}
//   host → phone  welcome {name}   state {...}   race {horses}   alert {kind, sips, text, icon}
//                 error {text}   kicked {}

const ONLINE = {
  prefix: 'derbydrinks-v1-',
  letters: 'ABCDEFGHJKLMNPQRSTUVWXYZ',   // no I/O, easy to read out loud
  codeLength: 4,
};

function newRoomCode() {
  let code = '';
  for (let i = 0; i < ONLINE.codeLength; i++) code += ONLINE.letters[Math.floor(Math.random() * ONLINE.letters.length)];
  return code;
}

// Host side.
const Online = {
  prefix: ONLINE.prefix,   // each game has its own, so a phone can't join the wrong game
  phonePage: 'phone.html', // the page the QR code opens
  peer: null,
  code: null,
  status: 'off',        // off | starting | open | error | unavailable
  error: '',
  conns: new Map(),     // playerId -> connection
  // Set by the game (main.js):
  //   hello(msg) -> player or null      joined(player)      left(playerId)
  //   message(playerId, msg)            status()
  handlers: {},

  get active() { return this.status === 'open' || this.status === 'starting'; },

  start() {
    if (typeof Peer === 'undefined') {
      this.setStatus('unavailable', 'Could not load the connection library (are you offline?)');
      return;
    }
    this.code = newRoomCode();
    this.setStatus('starting');
    const peer = (this.peer = new Peer(this.prefix + this.code));
    peer.on('open', () => this.setStatus('open'));
    peer.on('connection', (conn) => {
      conn.on('data', (msg) => this.receive(conn, msg));
      conn.on('close', () => this.dropped(conn));
      conn.on('error', () => this.dropped(conn));
    });
    peer.on('disconnected', () => {
      // Lost the introduction server (not the phones): reconnect quietly.
      if (this.peer === peer && !peer.destroyed) peer.reconnect();
    });
    peer.on('error', (e) => {
      if (this.peer !== peer) return;
      if (e.type === 'unavailable-id') {   // someone else has this code: pick another
        peer.destroy();
        this.start();
      } else if (e.type !== 'peer-unavailable') {
        this.setStatus('error', `Connection problem (${e.type || e.message || e})`);
      }
    });
  },

  stop() {
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    this.peer?.destroy();
    this.peer = null;
    this.code = null;
    this.setStatus('off');
  },

  setStatus(status, error = '') {
    this.status = status;
    this.error = error;
    this.handlers.status?.();
  },

  receive(conn, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') {
      const p = this.handlers.hello?.(msg);
      if (!p) return conn.send({ t: 'error', text: 'Could not join this game.' });
      const old = this.conns.get(p.id);
      if (old && old !== conn) old.close();
      conn.playerId = p.id;
      this.conns.set(p.id, conn);
      conn.send({ t: 'welcome', name: p.name });
      this.handlers.joined?.(p);
      return;
    }
    if (conn.playerId == null) return;
    this.handlers.message?.(conn.playerId, msg);
  },

  dropped(conn) {
    if (conn.playerId == null || this.conns.get(conn.playerId) !== conn) return;
    this.conns.delete(conn.playerId);
    this.handlers.left?.(conn.playerId);
  },

  connected(playerId) {
    return this.conns.has(playerId);
  },

  send(playerId, msg) {
    const c = this.conns.get(playerId);
    if (c && c.open !== false) c.send(msg);
  },

  broadcast(msg) {
    for (const c of this.conns.values()) if (c.open !== false) c.send(msg);
  },

  kick(playerId) {
    this.send(playerId, { t: 'kicked' });
    const c = this.conns.get(playerId);
    this.conns.delete(playerId);
    setTimeout(() => c?.close(), 300);
  },

  // Link the phones open: the phone page next to this page.
  joinUrl() {
    const base = location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
    return `${base}${this.phonePage}?room=${this.code}`;
  },
};
