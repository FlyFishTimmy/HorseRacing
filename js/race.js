// Race simulation. No DOM in here: it just advances horse state over time.
// Events (js/events.js) act on the race through the helper methods below:
// addMod, knockOut, fx, pop, decal, addWeather, shake, randomOther, canEliminate, announce.

// Overall pace. Lower = longer race (0.42 ≈ 40 seconds).
const RACE_PACE = 0.42;

function weightedPick(items, weightOf, rng) {
  const total = items.reduce((sum, it) => sum + weightOf(it), 0);
  if (total <= 0) return null;
  let r = rng() * total;
  for (const it of items) {
    r -= weightOf(it);
    if (r < 0) return it;
  }
  return items[items.length - 1];
}

class Race {
  constructor(horses, events = [], rng = Math.random) {
    this.horses = horses;
    this.events = events;
    this.rng = rng;
    this.time = 0;
    this.finishOrder = [];   // horses that crossed the line legally, in order
    this.log = [];           // { time, id, icon, text, drink, horse, other, big }
    this.anims = [];         // { kind, horseId, otherId, opts, time } visual effects (see render.js)
    this.decals = [];        // { lane, position, emoji } things left lying on the track
    this.weather = [];       // { type, start, until } track-wide visuals
    this.shakeUntil = 0;
    this.timers = [];        // { at, fn } callbacks from race.later()
    this.used = new Set();   // ids of events that already fired
    this.fired = {};         // id -> times fired this race
    this.lastEventAt = -99;
    this.chaosPaused = false; // the game pauses chaos while the camera is busy with an event
    this.interactive = false; // true in the real game: players pick targets for choice events
    this.hasChooser = () => true; // set by the game: does anyone back this horse (and so get to pick)?
    this.pendingChoice = null; // a choice the players are making; the race is paused meanwhile
    this.state = {};
    for (const h of horses) {
      this.state[h.id] = {
        position: 0,         // 0 = start, 1 = finish line
        velocity: 0,
        wobble: 0,           // slow random drift so horses jostle
        mods: [],            // temporary effects: { speedMul, start, until, badge, pose, onEnd }
        finished: false,
        finishTime: null,
        out: null,           // { reason: 'dnf'|'dq'|'scratched', label, pose, badge, time, note }
        sprite: null,        // emoji override, e.g. riderless horse
        dqOnFinish: null,    // reason text: horse is disqualified when it crosses the line
        warp: null,          // { from, to, start, dur, style } while travelling to a new spot
      };
    }
  }

  get done() {
    return this.horses.every((h) => this.state[h.id].finished || this.state[h.id].out);
  }

  // ---------- Helpers for events ----------
  isRunning(h) {
    const s = this.state[h.id];
    return !s.finished && !s.out;
  }

  active() {
    return this.horses.filter((h) => this.isRunning(h));
  }

  // Knock-outs are only allowed while more than 4 horses can still finish,
  // so there is always a podium and a last place.
  canEliminate() {
    return this.horses.filter((h) => !this.state[h.id].out && !this.state[h.id].dqOnFinish).length > 4;
  }

  randomOther(h, filter = () => true) {
    const others = this.active().filter((o) => o !== h && filter(o, this.state[o.id]));
    return others.length ? others[Math.floor(this.rng() * others.length)] : null;
  }

  addMod(h, { mul = 1, dur, badge = null, pose = null, onEnd = null }) {
    const m = { speedMul: mul, start: this.time, until: this.time + dur, badge, pose, onEnd };
    this.state[h.id].mods.push(m);
    return m;
  }

  knockOut(h, reason, { label, pose = 'fallen', badge = null, note = null } = {}) {
    const s = this.state[h.id];
    const defaults = { dnf: 'DNF', dq: 'DQ', scratched: 'SCRATCHED' };
    s.out = { reason, label: label || defaults[reason], pose, badge, note, time: this.time };
    s.mods = [];
    s.warp = null;
    s.velocity = 0;
  }

  // Moves a horse to a new spot on the track. The race state jumps at once, but the
  // horse is held for `dur` while the renderer shows the trip: 'arc' (leaps over),
  // 'slide' (dashes along the ground) or 'wormhole' (shrinks away, pops out there).
  warp(h, to, { dur = 0.8, style = 'arc', onLand = null } = {}) {
    const s = this.state[h.id];
    to = Math.max(0, Math.min(0.97, to));
    s.warp = { from: s.position, to, start: this.time, dur, style };
    s.position = to;
    s.velocity = 0;
    this.addMod(h, { mul: 0, dur, onEnd: onLand });
  }

  // Visual effect; kinds are listed in ANIMS in js/render.js.
  fx(kind, h = null, opts = {}) {
    this.anims.push({ kind, horseId: h ? h.id : null, otherId: opts.other ? opts.other.id : null, opts, time: this.time });
  }

  pop(h, emoji) {
    this.fx('pop', h, { emoji });
  }

  // Leaves something on the track where the horse is now (banana peel, dung…).
  decal(h, emoji) {
    this.decals.push({ lane: this.horses.indexOf(h), position: this.state[h.id].position, emoji });
  }

  addWeather(type, dur) {
    this.weather.push({ type, start: this.time, until: this.time + dur });
  }

  shake(dur) {
    this.shakeUntil = Math.max(this.shakeUntil, this.time + dur);
  }

  // ---------- Simulation ----------
  // Rolls the paddock events once, before the gates open.
  prerace(maxEvents = 2) {
    const pool = this.events.filter((ev) => ev.phase === 'prerace');
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    let fired = 0;
    for (const ev of pool) {
      if (fired >= maxEvents) break;
      if (this.rng() >= ev.chance) continue;
      const h = this.pickHorse(ev);
      if (!h) continue;
      this.fire(ev, h);
      fired++;
    }
  }

  step(dt) {
    if (this.pendingChoice) return;   // frozen while the players pick
    this.time += dt;
    if (this.timers.length) {
      const due = this.timers.filter((tm) => tm.at <= this.time);
      this.timers = this.timers.filter((tm) => tm.at > this.time);
      for (const tm of due) tm.fn(this);
    }
    for (const h of this.horses) {
      const s = this.state[h.id];
      if (s.finished || s.out) continue;

      // Expire effects (and run their follow-ups).
      const expired = s.mods.filter((m) => m.until <= this.time);
      if (expired.length) {
        s.mods = s.mods.filter((m) => m.until > this.time);
        for (const m of expired) m.onEnd?.(h, s, this);
        if (s.out) continue;
      }

      // Target speed from the speed stat (fraction of track per second).
      let target = (0.055 + h.speed * 0.0022) * RACE_PACE;

      // Fatigue: past a stamina-dependent point the horse slows down.
      const fatigueStart = 0.35 + h.stamina * 0.06;
      if (s.position > fatigueStart) target *= 1 - (s.position - fatigueStart) * 0.7;

      // Random jostling.
      s.wobble += (this.rng() - 0.5) * dt * 0.8;
      s.wobble = Math.max(-0.14, Math.min(0.14, s.wobble));
      target *= 1 + s.wobble;

      // Active effects. A multiplier of 0 freezes the horse on the spot.
      let frozen = false;
      for (const m of s.mods) {
        if (m.speedMul === 0) frozen = true;
        else target *= m.speedMul;
      }
      if (frozen) {
        s.velocity = 0;
        continue;
      }

      // Acceleration toward target.
      const k = 0.3 + h.acceleration * 0.12;
      s.velocity += (target - s.velocity) * Math.min(1, k * dt);
      s.position = Math.max(0, s.position + s.velocity * dt);

      if (s.position >= 1) this.crossLine(h, s);
    }
    this.rollEvents(dt);
  }

  crossLine(h, s) {
    s.position = 1;
    s.finished = true;
    s.finishTime = this.time;
    s.mods = [];
    if (!s.dqOnFinish) {
      this.finishOrder.push(h);
      return;
    }
    s.out = { reason: 'dq', label: 'DQ', pose: 'stand', badge: '🚩', note: s.dqOnFinish, time: this.time };
    this.log.push({
      time: this.time, id: 'dq', icon: '🚩', big: true, horse: h, other: null,
      text: `${h.name} crosses the line… and is DISQUALIFIED! (${s.dqOnFinish})`,
      drink: { who: 'backers', kind: 'drink', sips: 2 },
    });
  }

  // Chaos: on average CHAOS.perSecond events a second, picked by weight.
  rollEvents(dt) {
    if (this.time < 3 || this.chaosPaused || this.finishOrder.length || this.done) return;
    if (this.time - this.lastEventAt < CHAOS.minGap) return;
    if (this.rng() >= CHAOS.perSecond * dt) return;
    const options = this.events.filter((ev) => {
      if (ev.phase === 'prerace') return false;
      if (ev.once && this.used.has(ev.id)) return false;
      if (ev.target === 'global') return !ev.when || ev.when(this);
      return this.candidates(ev).length > 0;
    });
    const ev = weightedPick(options, (e) => (e.weight ?? 1) * CHAOS.repeat ** (this.fired[e.id] || 0), this.rng);
    if (ev) this.fire(ev, ev.target === 'global' ? null : this.pickHorse(ev));
  }

  candidates(ev) {
    return this.horses.filter((h) => {
      const s = this.state[h.id];
      if (ev.phase === 'prerace' ? s.out : !this.isRunning(h)) return false;
      if (ev.eliminates && !this.canEliminate()) return false;
      return !ev.when || ev.when(h, s, this);
    });
  }

  // Bad events hit the front of the field and good ones the back, which keeps
  // races close. Lucky horses also attract good events, unlucky ones bad events.
  pickHorse(ev) {
    const pos = this.active().map((h) => this.state[h.id].position);
    const lo = Math.min(...pos), spread = Math.max(...pos) - lo;
    const ahead = (h) => (spread > 0.005 ? Math.max(0, Math.min(1, (this.state[h.id].position - lo) / spread)) : 0.5);
    const weight = (h) => {
      if (ev.luck === 'good') return h.luck * (1 + CHAOS.catchup * (1 - ahead(h)) ** 2);
      if (ev.luck === 'bad') return (11 - h.luck) * (1 + CHAOS.catchup * ahead(h) ** 2);
      return 1;
    };
    return weightedPick(this.candidates(ev), weight, this.rng);
  }

  fire(ev, h) {
    this.used.add(ev.id);
    this.fired[ev.id] = (this.fired[ev.id] || 0) + 1;
    this.lastEventAt = this.time;
    const s = h ? this.state[h.id] : null;
    let res = ev.apply(h, s, this);
    if (!res) return;
    if (typeof res === 'string') res = { text: res };
    const say = res.say ?? (typeof ev.say === 'function' ? ev.say(h, s, this) : ev.say) ?? null;
    const sting = res.sting ?? ev.sting ?? null;
    const drink = res.drink !== undefined ? res.drink
      : typeof ev.drink === 'function' ? ev.drink(h, s, this) : ev.drink;
    this.log.push({
      time: this.time, id: ev.id, icon: res.icon || ev.icon, text: res.text,
      drink: drink || null, horse: h, other: res.other || null, big: !!ev.big, cine: ev.cine || null, say, sting,
    });
  }

  // Players pick target horses (backers of h choose). In the real game the race
  // pauses until they've picked; in the odds simulation it takes the horses
  // furthest ahead, which is what people tend to do. If nobody backs h in the real
  // game, fate picks: at random, but leaning towards the leaders (randomTargets).
  //   apply(targets) => { text, drink?, icon?, cine? }  drink can use who: 'targets'
  choose(h, { count, icon, prompt, verb = 'Go!', apply }) {
    if (!this.isRunning(h)) return;
    const options = this.active().filter((o) => o !== h);
    if (!options.length) return;
    const choice = { horse: h, count: Math.min(count, options.length), icon, prompt, verb, options, apply };
    if (this.interactive && this.hasChooser(h)) this.pendingChoice = choice;
    else if (this.interactive) {
      choice.auto = true;
      this.resolveChoice(choice, this.randomTargets(options, choice.count));
    } else {
      const best = [...options].sort((a, b) => this.state[b.id].position - this.state[a.id].position);
      this.resolveChoice(choice, best.slice(0, choice.count));
    }
  }

  // count different horses at random, the leader weighted (1 + CHAOS.catchup) times
  // as likely as the last-placed one (same curve as bad events in pickHorse).
  randomTargets(options, count) {
    const pos = options.map((h) => this.state[h.id].position);
    const lo = Math.min(...pos), spread = Math.max(...pos) - lo;
    const weight = (h) => 1 + CHAOS.catchup * (spread > 0.005 ? (this.state[h.id].position - lo) / spread : 0.5) ** 2;
    const pool = [...options], picked = [];
    while (picked.length < count && pool.length) {
      const h = weightedPick(pool, weight, this.rng);
      picked.push(h);
      pool.splice(pool.indexOf(h), 1);
    }
    return picked;
  }

  resolveChoice(choice, targets) {
    this.pendingChoice = null;
    const res = choice.apply(targets);
    if (!res) return;
    this.log.push({
      time: this.time, id: 'choice', icon: res.icon || choice.icon, drink: res.drink || null,
      text: choice.auto ? `🎲 Nobody backed ${choice.horse.name}, so fate picks: ${res.text}` : res.text,
      horse: choice.horse, other: targets[0] || null, targets, big: false, cine: res.cine || null,
      say: choice.auto && res.say ? `Nobody backed ${choice.horse.name}, so fate picks. ${res.say}` : res.say || null,
    });
  }

  // Runs fn after `secs` race seconds (for global events, which have no horse to hang a mod on).
  later(secs, fn) {
    this.timers.push({ at: this.time + secs, fn });
  }

  // Follow-up news from an event that plays out over time (e.g. the slot result).
  announce(h, { icon, text, drink = null, big = false, cine = null, sting = null }) {
    this.log.push({ time: this.time, id: 'announce', icon, text, drink, horse: h, other: null, big, cine, sting });
  }

  // Finished horses first (by time), then runners by position, then knocked-out horses.
  standings() {
    const rank = (s) => (s.out ? 2 : s.finished ? 0 : 1);
    return [...this.horses].sort((a, b) => {
      const sa = this.state[a.id], sb = this.state[b.id];
      const ra = rank(sa), rb = rank(sb);
      if (ra !== rb) return ra - rb;
      if (ra === 0) return sa.finishTime - sb.finishTime;
      return sb.position - sa.position;
    });
  }
}
