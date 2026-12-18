// Race simulation. No DOM in here: it just advances horse state over time.

class Race {
  constructor(horses, events = [], rng = Math.random) {
    this.horses = horses;
    this.rng = rng;
    this.events = events;
    this.time = 0;
    this.finishOrder = [];
    this.log = []; // { time, id, icon, text, drink, horse }
    this.state = {};
    for (const h of horses) {
      this.state[h.id] = {
        position: 0,          // 0 = start, 1 = finish line
        velocity: 0,
        wobble: 0,            // slow random drift so horses jostle
        mods: [],             // temporary speed modifiers from events
        finished: false,
        finishTime: null,
      };
    }
  }

  get done() {
    return this.finishOrder.length === this.horses.length;
  }

  step(dt) {
    this.time += dt;
    for (const h of this.horses) {
      const s = this.state[h.id];
      if (s.finished) continue;

      // Target speed from the speed stat (fraction of track per second).
      let target = 0.055 + h.speed * 0.0022;

      // Fatigue: past a stamina-dependent point the horse slows down.
      const fatigueStart = 0.35 + h.stamina * 0.06;
      if (s.position > fatigueStart) target *= 1 - (s.position - fatigueStart) * 0.7;

      // Random jostling.
      s.wobble += (this.rng() - 0.5) * dt * 0.8;
      s.wobble = Math.max(-0.14, Math.min(0.14, s.wobble));
      target *= 1 + s.wobble;

      // Active event modifiers.
      s.mods = s.mods.filter((m) => m.until > this.time);
      for (const m of s.mods) target *= m.speedMul;

      // Acceleration toward target.
      const k = 0.3 + h.acceleration * 0.12;
      s.velocity += (target - s.velocity) * Math.min(1, k * dt);
      s.position += s.velocity * dt;

      this.rollEvents(h, s);

      if (s.position >= 1) {
        s.position = 1;
        s.finished = true;
        s.finishTime = this.time;
        this.finishOrder.push(h);
      }
    }
  }

  rollEvents(h, s) {
    for (const ev of this.events) {
      if (ev.when && !ev.when(h, s)) continue;
      let chance = ev.chance;
      if (ev.luckScaled === true) chance *= h.luck / 5;
      if (ev.luckScaled === 'inverse') chance *= (11 - h.luck) / 5;
      if (this.rng() >= chance) continue;
      const text = ev.apply(h, s, this.time);
      if (!text) continue;
      const drink = typeof ev.drink === 'function' ? ev.drink(h, s) : ev.drink || null;
      this.log.push({ time: this.time, id: ev.id, icon: ev.icon, text, drink, horse: h });
    }
  }

  // Horses sorted by current position (leader first).
  standings() {
    return [...this.horses].sort((a, b) => {
      const sa = this.state[a.id], sb = this.state[b.id];
      if (sa.finished && sb.finished) return sa.finishTime - sb.finishTime;
      return sb.position - sa.position;
    });
  }
}
