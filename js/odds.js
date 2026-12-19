// Betting odds, worked out by simulating many races with a fixed seed so they
// match the real win chances (and stay the same on every page load).
// The odds also set how many sips a winning backer hands out.

function seededRng(seed) {
  return function () { // mulberry32
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simulateWinChances(horses, events, runs = 300) {
  const rng = seededRng(1234);
  const wins = Object.fromEntries(horses.map((h) => [h.id, 0]));
  for (let i = 0; i < runs; i++) {
    const race = new Race(horses, events, rng);
    race.prerace(CHAOS.preraceMax);
    while (!race.done) race.step(1 / 15);
    wins[race.finishOrder[0].id]++;
  }
  return Object.fromEntries(horses.map((h) => [h.id, wins[h.id] / runs]));
}

// Odds depend on the chaos level (calmer races favour the favourites), so they're
// worked out per level when the slider moves, and cached.
const ODDS_BY_LEVEL = {};
let WIN_CHANCE = (ODDS_BY_LEVEL[CHAOS.level] = simulateWinChances(HORSES, RACE_EVENTS));

function updateOdds() {
  WIN_CHANCE = ODDS_BY_LEVEL[CHAOS.level] ||= simulateWinChances(HORSES, RACE_EVENTS);
}

function horseOdds(h) {
  const p = WIN_CHANCE[h.id];
  const n = p > 0 ? Math.min(50, Math.max(1, Math.round((1 - p) / p))) : 50;
  return { n, chance: p, label: `${n}/1` };
}
