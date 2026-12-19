// Bauble Bandits: the rules, with no drawing or DOM (so they can be simulated and tuned).
//
// A spin: a square grid of baubles in six colours (plus specials). Four bandits (picked
// from the crew) each hunt one colour. They land on the grid and, in turns, step onto a
// touching bauble of their colour, grabbing its points. When nobody can move, the empty
// spots refill with new baubles and the grab goes on, until nobody can move after a
// refill (or the refill limit is reached).
//
// Specials anyone can grab:
//   🦌 Rudolph: a wild bauble worth 3 to whoever grabs it
//   ❄️ the grid grows by one row and column
//   🎁 doubles the points of that bandit's colour for the rest of the spin
//   🧨 Christmas cracker: blows up the 3×3 around it; every bandit gets their colour's baubles in the blast
//   🛷 Santa's sleigh flies over a row and paints every bauble in it the grabber's colour
//   🍪 gingerbread: every bauble of the grabber's colour on the board is worth 1 more
//   🌟 three of them start the Juleaften bonus (free spins on a big grid, everyone levelled up)
//   🍺 SKÅL: everyone at the table drinks 1
// Bandits also level up: every few baubles grabbed, their colour is worth one step more.
//
// spinBaubles() returns the whole spin as a list of steps for the big screen to play back.

const BAUBLE = {
  prefix: 'derbybauble-v1-',   // room ids, separate from the other games
  stakes: [1, 2, 3, 4, 5],
  defaultStake: 2,
  startSize: 5,
  maxSize: 7,
  bandits: 4,
  diagonal: false,     // bandits step up, down, left and right only
  colorCount: 5,       // how many of the colours below are in play
  colors: [
    { id: 'red', name: 'red', fill: '#e0352b', light: '#ff8a7a' },
    { id: 'green', name: 'green', fill: '#1f9d4d', light: '#7ee8a2' },
    { id: 'gold', name: 'gold', fill: '#e8a917', light: '#ffe08a' },
    { id: 'blue', name: 'blue', fill: '#2a72d8', light: '#8cc0ff' },
    { id: 'silver', name: 'silver', fill: '#9aa7b5', light: '#f1f5f9' },
    { id: 'purple', name: 'purple', fill: '#8e44c9', light: '#d6a6ff' },
  ],
  values: [[1, 70], [2, 22], [3, 8]],       // bauble points and their weights
  // chance per new cell
  specials: { wild: 0.048, snow: 0.045, gift: 0.029, cracker: 0.032, sleigh: 0.019, cookie: 0.022, star: 0.023, skal: 0.0033 },
  wildValue: 3,
  levelEvery: 7,       // baubles a bandit grabs to level up
  maxLevel: 3,
  bonusLevel: 2,       // bandits start the bonus spins at this level
  maxRefills: 8,
  freePoints: 12,      // the first points of a turn pay nothing
  pointsPerSip: 10,    // sips handed out = floor((points − freePoints) × stake / pointsPerSip)
  maxPayout: 20,
  starsForBonus: 3,
  bonusSpins: 3,
  bonusSize: 7,
};

// The crew. Face emoji: light skin; red, blond, curly or flat brown hair.
const BANDITS = [
  { id: 'jonatan', name: 'Jonatan', face: '👨🏻‍🦰' },
  { id: 'hermanS', name: 'Herman S', face: '👨🏻' },
  { id: 'hermanO', name: 'Herman O', face: '👱🏻‍♂️' },
  { id: 'noah', name: 'Noah', face: '👨🏻' },
  { id: 'adrian', name: 'Adrian', face: '👨🏻‍🦱' },
  { id: 'simen', name: 'Simen', face: '👱🏻‍♂️' },
  { id: 'filip', name: 'Filip', face: '👨🏻' },
  { id: 'sander', name: 'Sander', face: '👱🏻‍♂️' },
  { id: 'victor', name: 'Victor', face: '👨🏻' },
  { id: 'jonas', name: 'Jonas', face: '👱🏻‍♂️' },
];

const SPECIAL_ICON = { wild: '🦌', snow: '❄️', gift: '🎁', cracker: '🧨', sleigh: '🛷', cookie: '🍪', star: '🌟', skal: '🍺' };

function pickWeighted(pairs, rng) {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [v, w] of pairs) if ((r -= w) < 0) return v;
  return pairs[pairs.length - 1][0];
}

function shuffled(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function randomSymbol(rng) {
  let r = rng();
  for (const [kind, p] of Object.entries(BAUBLE.specials)) {
    if (r < p) return { kind };
    r -= p;
  }
  return { kind: 'bauble', color: BAUBLE.colors[Math.floor(rng() * BAUBLE.colorCount)].id, value: pickWeighted(BAUBLE.values, rng) };
}

// One spin. size: starting grid size. Returns { steps, points, stars, skals, size }.
// Steps (played back in order):
//   init    { size, grid, bandits: [{ id, name, face, color, r, c, level }] }
//   tick    { moves: [{ i, r, c, gain, special }] }   bandits stepping at the same time
//   expand  { i, size, cells: [[r, c, symbol]] }       ❄️ grew the grid
//   upgrade { i, color, mult }                         🎁 doubled a colour
//   cracker { i, r, c, hits: [[r, c, gain, bandit]] }  🧨 blast (bandit −1: nobody's)
//   sleigh  { i, row, cells: [[r, c, symbol]] }        🛷 repainted row
//   cookie  { i, color, cells: [[r, c, symbol]] }      🍪 upgraded baubles
//   level   { i, level }                               a bandit levelled up
//   star    { stars }                                  🌟 collected
//   skal    {}                                         🍺 everyone drinks
//   refill  { cells: [[r, c, symbol]] }
function spinBaubles(rng = Math.random, size = BAUBLE.startSize, { stars = 0, level = 1 } = {}) {
  const steps = [];
  let n = size;
  const grid = Array.from({ length: BAUBLE.maxSize }, () => Array(BAUBLE.maxSize).fill(null));
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) grid[r][c] = randomSymbol(rng);

  const colors = shuffled(BAUBLE.colors.slice(0, BAUBLE.colorCount).map((x) => x.id), rng).slice(0, BAUBLE.bandits);
  const crew = shuffled(BANDITS, rng).slice(0, BAUBLE.bandits);
  const spots = shuffled(Array.from({ length: n * n }, (_, k) => [Math.floor(k / n), k % n]), rng).slice(0, BAUBLE.bandits);
  const bandits = crew.map((b, i) => ({ ...b, color: colors[i], r: spots[i][0], c: spots[i][1], got: 0, count: 0, level, gift: 1 }));
  for (const b of bandits) grid[b.r][b.c] = null;   // they land on (and squash) whatever was there
  const worth = (b) => b.level * b.gift;            // points multiplier of a bandit's colour
  const owner = (color) => bandits.findIndex((b) => b.color === color);
  let points = 0, skals = 0;
  steps.push({ t: 'init', size: n, grid: grid.map((row) => row.map((x) => x && { ...x })), bandits: bandits.map((b) => ({ ...b })) });

  const occupied = (r, c) => bandits.some((b) => b.r === r && b.c === c);
  const dirs = BAUBLE.diagonal ? [[-1, 0], [0, 1], [1, 0], [0, -1], [-1, -1], [-1, 1], [1, 1], [1, -1]] : [[-1, 0], [0, 1], [1, 0], [0, -1]];
  const target = (b) => {
    for (const [dr, dc] of shuffled(dirs, rng)) {
      const r = b.r + dr, c = b.c + dc;
      if (r < 0 || c < 0 || r >= n || c >= n || occupied(r, c)) continue;
      const x = grid[r][c];
      if (x && (x.kind !== 'bauble' || x.color === b.color)) return [r, c];
    }
    return null;
  };
  // Credit a bandit with baubles; returns the steps for any level-ups.
  const credit = (i, gain, baubles, out) => {
    const b = bandits[i];
    points += gain;
    b.got += gain;
    b.count += baubles;
    while (b.level < BAUBLE.maxLevel && b.count >= BAUBLE.levelEvery * b.level) {
      b.level++;
      out.push({ t: 'level', i, level: b.level });
    }
  };

  for (let refills = 0; ; refills++) {
    // Bandits step in turns until nobody can move.
    for (let guard = 0; guard < 400; guard++) {
      const moves = [];
      const after = [];
      for (let i = 0; i < bandits.length; i++) {
        const b = bandits[i];
        const to = target(b);
        if (!to) continue;
        const [r, c] = to;
        const x = grid[r][c];
        grid[r][c] = null;
        b.r = r; b.c = c;
        let gain = 0;
        const levelUps = [];
        if (x.kind === 'bauble' || x.kind === 'wild') {
          gain = (x.kind === 'wild' ? BAUBLE.wildValue : x.value) * worth(b);
          credit(i, gain, 1, levelUps);
        }
        moves.push({ i, r, c, gain, special: x.kind === 'bauble' ? null : x.kind });
        after.push(...levelUps);
        if (x.kind === 'snow' && n < BAUBLE.maxSize) {
          const cells = [];
          for (let k = 0; k <= n; k++) {
            grid[n][k] = randomSymbol(rng); cells.push([n, k, grid[n][k]]);
            if (k < n) { grid[k][n] = randomSymbol(rng); cells.push([k, n, grid[k][n]]); }
          }
          n++;
          after.push({ t: 'expand', i, size: n, cells });
        } else if (x.kind === 'gift') {
          b.gift = Math.min(4, b.gift * 2);
          after.push({ t: 'upgrade', i, color: b.color, mult: b.gift });
        } else if (x.kind === 'cracker') {
          const hits = [];
          const ups = [];
          for (const [dr, dc] of [[0, 0], [-1, 0], [0, 1], [1, 0], [0, -1], [-1, -1], [-1, 1], [1, 1], [1, -1]]) {   // 3×3
            const rr = r + dr, cc = c + dc;
            const y = rr >= 0 && cc >= 0 && rr < n && cc < n ? grid[rr][cc] : null;
            if (!y || (y.kind !== 'bauble' && y.kind !== 'wild')) continue;   // specials survive the blast
            const bi = y.kind === 'wild' ? i : owner(y.color);
            const g = bi < 0 ? 0 : (y.kind === 'wild' ? BAUBLE.wildValue : y.value) * worth(bandits[bi]);
            if (bi >= 0) credit(bi, g, 1, ups);
            grid[rr][cc] = null;
            hits.push([rr, cc, g, bi]);
          }
          after.push({ t: 'cracker', i, r, c, hits }, ...ups);
        } else if (x.kind === 'sleigh') {
          const row = Math.floor(rng() * n);
          const cells = [];
          for (let cc = 0; cc < n; cc++) {
            const y = grid[row][cc];
            if (y && y.kind === 'bauble' && y.color !== b.color) { y.color = b.color; cells.push([row, cc, { ...y }]); }
          }
          after.push({ t: 'sleigh', i, row, cells });
        } else if (x.kind === 'cookie') {
          const cells = [];
          for (let rr = 0; rr < n; rr++) for (let cc = 0; cc < n; cc++) {
            const y = grid[rr][cc];
            if (y && y.kind === 'bauble' && y.color === b.color) { y.value++; cells.push([rr, cc, { ...y }]); }
          }
          after.push({ t: 'cookie', i, color: b.color, cells });
        } else if (x.kind === 'star') {
          stars++;
          after.push({ t: 'star', stars });
        } else if (x.kind === 'skal') {
          skals++;
          after.push({ t: 'skal' });
        }
        // A special that changes the board ends this round of steps, so the others
        // only move once the change has been shown.
        if (['snow', 'cracker', 'sleigh', 'cookie'].includes(x.kind)) break;
      }
      if (!moves.length) break;
      steps.push({ t: 'tick', moves });
      steps.push(...after);
    }
    if (refills >= BAUBLE.maxRefills) break;
    const cells = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (!grid[r][c] && !occupied(r, c)) { grid[r][c] = randomSymbol(rng); cells.push([r, c, grid[r][c]]); }
    }
    if (!cells.length) break;
    steps.push({ t: 'refill', cells });
    if (!bandits.some((b) => target(b))) break;
  }
  return { steps, points, stars, skals, size: n, bandits: bandits.map((b) => ({ id: b.id, name: b.name, color: b.color, got: b.got })) };
}

// A full turn: the spin, plus the Juleaften bonus spins if it found enough stars.
function playTurn(rng = Math.random) {
  const spins = [spinBaubles(rng)];
  let bonus = false;
  if (spins[0].stars >= BAUBLE.starsForBonus) {
    bonus = true;
    for (let k = 0; k < BAUBLE.bonusSpins; k++) spins.push(spinBaubles(rng, BAUBLE.bonusSize, { stars: -99, level: BAUBLE.bonusLevel }));
  }
  const points = spins.reduce((s, x) => s + x.points, 0);
  const skals = spins.reduce((s, x) => s + x.skals, 0);
  return { spins, bonus, points, skals };
}

const baublePayout = (points, stake) =>
  Math.min(BAUBLE.maxPayout, Math.floor((Math.max(0, points - BAUBLE.freePoints) * stake) / BAUBLE.pointsPerSip));
