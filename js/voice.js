// Race commentator: reads the action aloud with the browser's built-in speech
// (speechSynthesis). Everything calls Commentator.say(text, level) or
// Commentator.call(key, vars, level); if speech isn't supported it does nothing.
//
// Levels:
//   chatter  lead changes and the like; dropped if anything else is playing
//   event    chaos events; queued (at most VOICE.maxQueue waiting, stale ones skipped)
//   big      breaking news, winner, ceremony; jumps the queue and drops waiting
//            smaller lines. Nothing is ever cut off mid-sentence: the line playing
//            finishes its current sentence first.
// say(text, level, { maxAge }) : maxAge (ms) skips a line that couldn't start in time,
// e.g. countdown numbers, which are useless if they come late.

const VOICE = {
  maxQueue: 2,         // event lines allowed to wait behind the one playing
  staleMs: 4500,       // queued lines older than this are skipped (the race moved on)
  // Preferred voices, best first. Anything English is the fallback.
  prefer: ['Daniel', 'Arthur', 'Oliver', 'Google UK English Male', 'Microsoft Ryan', 'Samantha', 'Alex', 'Google US English'],
  // How each level sounds.
  style: {
    chatter: { rate: 1.08, pitch: 1.0 },
    event: { rate: 1.1, pitch: 1.05 },
    big: { rate: 1.15, pitch: 1.15 },
  },
};

// Chattiness modes the sound button cycles through.
const VOICE_MODES = [
  { id: 'normal', icon: '🔊', label: 'Commentator on' },
  { id: 'all', icon: '📢', label: 'Commentator: non-stop' },
  { id: 'big', icon: '🔉', label: 'Commentator: big moments only' },
  { id: 'off', icon: '🔇', label: 'Commentator off' },
];

// Several ways to say the regular race calls, so it doesn't repeat itself.
const CALLS = {
  gate: ['The horses are in the gate.', 'Here we go, they are loading into the gate.'],
  paddock: ['Breaking news from the paddock!', 'Hold on, news from the paddock!'],
  off: ["And they're off!", "And they're OFF!", 'The gates open, and they are away!'],
  lead: ['{a} takes the lead!', '{a} hits the front!', "And now it's {a} in front!", '{a} grabs the lead!'],
  top3: ['{a} storms into the top three!', 'Here comes {a}!', '{a} is flying up the field!'],
  halfway: ['Halfway, and {a} leads by {n}.', 'At the halfway mark, {a} is {n} clear.'],
  halfwayClose: ["Halfway, and it's neck and neck!", 'Halfway, and there is nothing in it!'],
  stretch: ['Into the final stretch!', 'Here comes the home straight!', 'They turn for home!'],
  neck: ['{a} and {b}, neck and neck!', "It's {a} and {b}, nothing between them!"],
  photo: ['Photo finish!', "It's too close to call! Photo finish!"],
  winner: ['{a} wins it!', '{a} takes the race!', 'And {a} wins!'],
};

const PRIORITY = { chatter: 0, event: 1, big: 2 };

// Spoken text: no emoji or symbols, no shouting in all caps, short sentences.
const KEEP_CAPS = new Set(['UFO', 'DQ', 'DNF', 'GP', 'OK']);
function speakable(text) {
  return String(text)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, ' and ').replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]/gu, '')
    .replace(/[▲▼★•·|]/g, ' ')
    .replace(/(\w)'s jockey\b/g, '$1')
    .replace(/#(\d+)/g, 'number $1')
    .replace(/\s&\s/g, ' and ')
    .replace(/…/g, ', ')
    .replace(/\b[A-Z][A-Z'-]+\b/g, (w) => (KEEP_CAPS.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()))
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// Splits into sentences, so no single utterance is long (Chrome cuts off long ones).
function sentences(text) {
  return text.match(/[^.!?]+[.!?]*/g)?.map((s) => s.trim()).filter(Boolean) || [];
}

const Commentator = {
  supported: typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined',
  mode: 'normal',
  voice: null,
  queue: [],          // { parts, level, at }
  current: null,      // item being spoken
  unlocked: false,
  watchdog: null,

  init() {
    try { this.mode = localStorage.getItem('derby-voice') || 'normal'; } catch { /* private mode */ }
    if (!VOICE_MODES.some((m) => m.id === this.mode)) this.mode = 'normal';
    if (!this.supported) return;
    this.pickVoice();
    speechSynthesis.addEventListener?.('voiceschanged', () => this.pickVoice());
    // Safari/iOS only allow speech after a user gesture: speak something silent on the first one.
    const unlock = () => {
      if (this.unlocked) return;
      this.unlocked = true;
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  },

  pickVoice() {
    const voices = speechSynthesis.getVoices();
    if (!voices.length) return;
    const english = voices.filter((v) => /^en/i.test(v.lang));
    this.voice = VOICE.prefer.map((name) => english.find((v) => v.name.includes(name))).find(Boolean)
      || english.find((v) => v.lang === 'en-GB') || english[0] || voices[0];
  },

  get on() { return this.supported && this.mode !== 'off'; },
  get modeInfo() { return VOICE_MODES.find((m) => m.id === this.mode); },

  setMode(id) {
    this.mode = id;
    try { localStorage.setItem('derby-voice', id); } catch { /* ignore */ }
    if (id === 'off') this.stop();
  },

  cycle() {
    const i = VOICE_MODES.findIndex((m) => m.id === this.mode);
    this.setMode(VOICE_MODES[(i + 1) % VOICE_MODES.length].id);
    if (this.on) this.say(this.modeInfo.label, 'big');
  },

  toggleMute() {
    this.setMode(this.mode === 'off' ? 'normal' : 'off');
  },

  // A random phrasing of a race call, e.g. call('lead', { a: 'Thunder Hooves' }).
  call(key, vars = {}, level = 'chatter', opts = {}) {
    const options = CALLS[key];
    if (!options) return;
    const line = options[Math.floor(Math.random() * options.length)];
    this.say(line.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? ''), level, opts);
  },

  say(text, level = 'event', { maxAge = null } = {}) {
    if (!this.on) return;
    if (this.mode === 'big' && level !== 'big') return;
    const parts = sentences(speakable(text));
    if (!parts.length) return;
    const item = { parts, level, at: Date.now(), maxAge, i: 0 };
    const busy = this.current || this.queue.length;

    if (level === 'big') {
      // Jump the queue (behind other big lines) and drop the small stuff waiting.
      // A smaller line that's playing stops after the sentence it's on.
      this.queue = this.queue.filter((q) => q.level === 'big');
      this.queue.push(item);
      if (this.current && this.current.level !== 'big') this.current.parts.length = this.current.i + 1;
    } else if (level === 'chatter' && busy && this.mode !== 'all') {
      return;
    } else {
      this.queue.push(item);
      // Keep the queue short: throw away the oldest, least important lines.
      while (this.queue.filter((q) => q.level !== 'big').length > VOICE.maxQueue) {
        const drop = this.queue.findIndex((q) => q.level === 'chatter') >= 0
          ? this.queue.findIndex((q) => q.level === 'chatter')
          : this.queue.findIndex((q) => q.level !== 'big');
        this.queue.splice(drop, 1);
      }
    }
    if (!this.current) this.next();
  },

  // Stops talking (leaving a screen, muting).
  stop() {
    this.queue = [];
    this.cutCurrent();
    Music.duck(false);
  },

  cutCurrent() {
    this.current = null;
    clearTimeout(this.watchdog);
    if (this.supported) {
      speechSynthesis.cancel();
      this.cutAt = Date.now();
    }
  },

  next() {
    clearTimeout(this.watchdog);
    this.current = null;
    let item;
    while ((item = this.queue.shift())) {
      const limit = item.maxAge ?? (item.level === 'big' ? Infinity : VOICE.staleMs);
      if (Date.now() - item.at < limit) break;
    }
    if (!item) return Music.duck(false);
    this.current = item;
    Music.duck(true);
    this.speakPart(item, 0);
  },

  speakPart(item, i) {
    if (this.current !== item) return;
    if (i >= item.parts.length) return this.next();
    item.i = i;
    const u = new SpeechSynthesisUtterance(item.parts[i]);
    const style = VOICE.style[item.level];
    u.rate = style.rate;
    u.pitch = style.pitch;
    if (this.voice) { u.voice = this.voice; u.lang = this.voice.lang; }
    let finished = false;
    const done = () => {
      if (finished || this.current !== item) return;
      finished = true;
      clearTimeout(this.watchdog);
      this.speakPart(item, i + 1);
    };
    u.onend = done;
    u.onerror = done;
    // Some browsers occasionally never fire onend: move on once speech has really
    // stopped (checked after a generous estimate), never while it's still talking.
    const check = () => {
      if (finished || this.current !== item) return;
      if (speechSynthesis.speaking) this.watchdog = setTimeout(check, 500);
      else done();
    };
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(check, 2000 + item.parts[i].split(' ').length * 500);
    // Chrome can swallow a line spoken right after cancel(), so give it a moment.
    if (Date.now() - (this.cutAt || 0) < 120) setTimeout(() => this.current === item && speechSynthesis.speak(u), 120);
    else speechSynthesis.speak(u);
  },
};
