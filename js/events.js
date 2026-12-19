// ============================================================================
// RACE EVENTS: the chaos. Add, remove or tune entries freely.
// ============================================================================
//
// How often things happen:
const CHAOS = {
  perSecond: 0.3,    // chance per second of an event, once the gap below has passed
  minGap: 3,         // race-seconds between events, so each one gets its moment
  preraceMax: 2,     // most paddock events before a single race
  repeat: 0.3,       // each time an event fires, its chance of firing again in the
                     // same race is multiplied by this (0.3 → 30%, then 9%…). 'once' events never repeat.
  catchup: 6,        // how hard 'bad' events aim at the leaders and 'good' ones at the
                     // stragglers: the front runner is (1 + catchup) times as likely to be hit
                     // by a bad event as the horse in last, mid-pack about 1 + catchup/4.
                     // 0 turns it off.
  level: 7,          // chaos level from the lobby slider (see CHAOS_LEVELS)
};

// The lobby's Chaos level slider, 0-10. Each level sets perSecond, minGap and
// preraceMax above. Level 7 is the default and matches the values above.
// A race lasts about 40 s; level 7 gives about 5-6 events.
const CHAOS_DEFAULT = 7;
const CHAOS_LEVELS = [
  // perSecond, minGap, preraceMax     one event every ~N race-seconds
  [0, 0, 0],          // 0  no events at all
  [0.05, 10, 1],      // 1  ~30 s
  [0.08, 7.5, 1],     // 2  ~20 s
  [0.11, 6, 1],       // 3  ~15 s
  [0.15, 5.3, 2],     // 4  ~12 s
  [0.2, 5, 2],        // 5  ~10 s
  [0.25, 4, 2],       // 6  ~8 s
  [0.3, 3, 2],        // 7  ~6.3 s (default)
  [0.4, 2.5, 2],      // 8  ~5 s
  [0.55, 2.2, 3],     // 9  ~4 s
  [0.8, 1.75, 3],     // 10 ~3 s
];
const CHAOS_NAMES = ['No events', 'Sleepy', 'Sleepy', 'Calm', 'Calm', 'Lively', 'Lively', 'Classic', 'Wild', 'Mayhem', 'TOTAL CHAOS'];

function setChaosLevel(level) {
  const l = Math.max(0, Math.min(10, Math.round(Number(level))));
  if (Number.isNaN(l)) return;
  [CHAOS.perSecond, CHAOS.minGap, CHAOS.preraceMax] = CHAOS_LEVELS[l];
  CHAOS.level = l;
}
//
// Event fields
//   id        unique key
//   icon      emoji on the pop-up
//   phase     'prerace' (rolled once before the gates open) or 'race' (default)
//   chance    prerace only: probability the event happens before a race
//   weight    race only: how likely it is to be the one picked (default 1)
//   target    'horse' (default) or 'global' (whole track; apply gets h = null)
//   luck      'good' / 'bad': whether the event helps or hurts the horse. Bad events aim
//             at the front of the field and good ones at the back (CHAOS.catchup);
//             lucky horses also attract good events, unlucky ones bad
//   once      at most once per race
//   eliminates  can knock the horse out (only fires while >4 horses can finish)
//   big       full "BREAKING" banner plus a longer, slower slow-mo zoom
//   when      (h, s, race) => bool   extra condition (global: (race) => bool)
//   apply     (h, s, race) => text | { text, drink?, other?, icon?, say? }
//   sting     optional sound effect when it fires: boom fanfare sad coins beep go (js/music.js)
//   say       optional line for the commentator instead of the text: a string or (h, s, race) => string
//   cine      optional camera override for the slow-mo shot: { zoom, scale, ms }
//   drink     drinking prompt(s), a spec or array of specs: { who, kind: 'drink'|'give', sips }
//             who: 'backers' (default), 'other' (backers of the `other` horse
//             returned by apply), 'everyone', 'nonbackers', 'random', 'random2'
//
// Race helpers (see js/race.js):
//   race.addMod(h, { mul, dur, badge, pose, onEnd })  temporary effect;
//        mul 0 freezes the horse, negative runs it backwards
//        poses: wobble sleep tiltup flip shake float tiny giant spin fallen bounce
//               backflip launched ball frozen hidden matrix
//   race.knockOut(h, 'dnf'|'dq'|'scratched', { label, pose, badge, note })
//        out poses: fallen, gone (vanishes), stand, squashed, and ones that animate
//        the horse away: carried (eagle), sink (into the ground), twister (spun up
//        into the sky), yanked (dragged to the edge of the track), balloon (floats off)
//   race.fx(kind, h, opts)  animation, see ANIMS in js/anims.js:
//        comic {text, color}  pop {emoji}  rising {emoji}  orbit {emoji}
//        projectile {emoji}  arc {emoji, other?}
//        flyby {emoji}  bolt  vortex  portal {pos, lane, delay, life}  disco  lead {emoji}  camflash  drivein {emoji}
//        sniper  swoop  meteor  piano  tornado  lasso  dragon  tentacle  inflate  siren
//        cameo {who, dx, dy, rot, prop, delay, life}  (a CREW member by the horse)
//        cannon {pos, lane}  bullets  rainbow  clones  timestop  drone  paw  slots {result}
//        global: streaker fireworks quake flock wind moon jumbotron {icon, text} stampede
//   race.warp(h, toPos, { dur, style: 'arc'|'slide'|'wormhole', onLand })  move a horse
//        to a new spot and show the trip (never set s.position directly for big jumps)
//   race.decal(h, emoji)  leave something on the track
//   race.addWeather('rain'|'dark'|'flash'|'matrix'|'timestop', secs)  race.shake(secs)
//   race.choose(h, { count, icon, prompt, verb, apply(targets) })  the horse's backers pick
//        `count` other horses (the race pauses meanwhile); apply returns { text, drink, cine }
//        and drinks can go to who: 'targets' (backers of the picked horses)
//   race.announce(h, { icon, text, drink, big, cine })
//   race.later(secs, fn)  run something a bit later (handy for global events)  follow-up news, e.g. a delayed result
//   race.randomOther(h, filter?)  race.active()  race.rng()  race.time
//   s.position (0..1), s.sprite (emoji override), s.dqOnFinish = 'reason'
//
// Timings are in race seconds. During an event the game plays in slow motion,
// so 1 race second is roughly 3-4 real seconds.

const sip = (sips, who = 'backers') => ({ who, kind: 'drink', sips });
const hand = (sips, who = 'backers') => ({ who, kind: 'give', sips });
const clampPos = (p) => Math.max(0, Math.min(0.97, p));
const freeze = (race, h, dur, badge, pose = null, onEnd = null) => race.addMod(h, { mul: 0, dur, badge, pose, onEnd });
const comic = (race, h, text, color) => race.fx('comic', h, { text, color });
const names = (hs) => (hs.length < 2 ? hs.map((x) => x.name).join('') : `${hs.slice(0, -1).map((x) => x.name).join(', ')} and ${hs[hs.length - 1].name}`);
const after = (race, h, dur, fn) => race.addMod(h, { mul: 1, dur, onEnd: fn });   // run fn later
const WIDE = { horseId: null, zoom: 1, scale: 0.35, ms: 4500 };                  // wide slow-mo shot

// Slot machine for the 'slots' event: 5 reels x 3 rows, each row pays a
// left-to-right run of 3, 4 or 5 matching symbols. Rolled when the event fires,
// the 'slots' animation then plays it out.
const SLOT_SYMBOLS = [
  { s: '🍒', pay: [1, 2, 3], w: 5 },
  { s: '🍋', pay: [1, 2, 3], w: 5 },
  { s: '🔔', pay: [2, 3, 4], w: 4 },
  { s: '🍀', pay: [2, 3, 5], w: 3 },
  { s: '🐴', pay: [3, 5, 8], w: 2 },
  { s: '💎', pay: [4, 6, 10], w: 1 },
];
const SLOT_WIN_CHANCE = 0.45;  // roughly how often a spin lands a winning row
const SLOT_MAX_PAYOUT = 12;

function spinSlots(rng) {
  const pick = () => weightedPick(SLOT_SYMBOLS, (x) => x.w, rng).s;
  const grid = [0, 1, 2].map(() => [0, 1, 2, 3, 4].map(pick));   // grid[row][reel]
  if (rng() < SLOT_WIN_CHANCE) {
    const row = Math.floor(rng() * 3), sym = pick();
    const n = 3 + Math.floor(rng() * rng() * 3);
    for (let c = 0; c < n; c++) grid[row][c] = sym;
  }
  const wins = [];
  grid.forEach((row, r) => {
    let n = 1;
    while (n < 5 && row[n] === row[0]) n++;
    if (n >= 3) wins.push({ row: r, n, sym: row[0], pay: SLOT_SYMBOLS.find((x) => x.s === row[0]).pay[n - 3] });
  });
  return { grid, wins, total: Math.min(SLOT_MAX_PAYOUT, wins.reduce((sum, w) => sum + w.pay, 0)) };
}

// The crew: real people who show up in some events. face is the emoji drawn for
// them (skin tone + hair); name tags are drawn under it.
const CREW = {
  jonatan: { name: 'Jonatan', face: '👨🏻‍🦰' },   // red hair
  hermanS: { name: 'Herman S', face: '👨🏻' },
  hermanO: { name: 'Herman O', face: '👱🏻‍♂️' },  // very blond
  noah:    { name: 'Noah', face: '👨🏻' },
  adrian:  { name: 'Adrian', face: '👨🏻‍🦱' },    // curly brown hair
  simen:   { name: 'Simen', face: '👱🏻‍♂️' },     // very blond
  filip:   { name: 'Filip', face: '👨🏻' },
  sander:  { name: 'Sander', face: '👱🏻‍♂️' },   // blond
  victor:  { name: 'Victor', face: '👨🏻' },
  fredrik: { name: 'Fredrik', face: '🧔🏻' },     // the track's resident drunk hobo
};

const RACE_EVENTS = [
  // ===================== PADDOCK (before the gates open) =====================
  {
    id: 'doping', icon: '💉', phase: 'prerace', chance: 0.18, big: true,
    say: (h) => `Scandal in the paddock! ${h.name} has failed a doping test, and is out!`,
    apply: (h, s, race) => {
      race.knockOut(h, 'scratched', { badge: '💉', pose: 'gone', note: 'Failed doping test' });
      return `${h.name} fails a doping test and is SCRATCHED!`;
    },
    drink: sip(2),
  },
  {
    id: 'vetcheck', icon: '🩺', phase: 'prerace', chance: 0.07, big: true,
    apply: (h, s, race) => {
      race.knockOut(h, 'scratched', { badge: '🩺', pose: 'gone', note: 'Failed the vet check' });
      return `${h.name} fails the vet check with a "sore hoof". Scratched!`;
    },
    drink: sip(1),
  },
  {
    id: 'drunkjockey', icon: '🥴', phase: 'prerace', chance: 0.15,
    apply: (h, s, race) => {
      race.addMod(h, { mul: 0.9, dur: 999, badge: '🥴', pose: 'wobble' });
      return `${h.name}'s jockey shows up absolutely hammered`;
    },
    drink: sip(2),
  },
  {
    id: 'vitamins', icon: '💪', phase: 'prerace', chance: 0.12,
    apply: (h, s, race) => {
      race.addMod(h, { mul: 1.12, dur: 999, badge: '💪' });
      return `${h.name}'s "vitamins" somehow pass the test`;
    },
    drink: hand(1),
  },
  {
    id: 'gaterefusal', icon: '🙅', phase: 'prerace', chance: 0.12,
    apply: (h, s, race) => {
      freeze(race, h, 4, '🙅');
      return `${h.name} refuses to leave the gate!`;
    },
    drink: sip(1),
  },
  {
    id: 'childjockey', icon: '👶', phase: 'prerace', chance: 0.07,
    apply: (h, s, race) => {
      race.addMod(h, { mul: 1.08, dur: 999, badge: '👶' });
      return `${h.name} gets a last-minute jockey swap… it's a child. Very light, though.`;
    },
    drink: hand(1),
  },
  {
    id: 'prophecy', icon: '🔮', phase: 'prerace', chance: 0.08,
    apply: (h) => `A fortune teller in the stands predicts ${h.name} will win`,
    drink: sip(1, 'nonbackers'),
  },

  // ===================== DISASTERS (horse is out) =====================
  {
    id: 'brokenleg', icon: '🦴', weight: 2, luck: 'bad', eliminates: true, big: true,
    say: (h) => `Oh no, ${h.name} has gone down! That does not look good.`,
    when: (h, s) => s.position > 0.15,
    apply: (h, s, race) => {
      comic(race, h, 'CRACK!', '#ff5a4e');
      race.fx('arc', h, { emoji: '🦴' });
      race.shake(0.2);
      race.knockOut(h, 'dnf', { badge: '🚑', note: 'Broke a leg' });
      race.fx('drivein', h, { emoji: '🚑' });
      return `${h.name} breaks a leg and goes DOWN!`;
    },
    drink: sip(3),
  },
  {
    id: 'sniper', icon: '🔫', luck: 'bad', weight: 1.5, once: true, eliminates: true, big: true,
    say: (h) => `Wait, is that Agent ${CREW.jonatan.name}? He has a rifle! He shoots ${h.name}!`,
    when: (h, s) => s.position > 0.3,
    apply: (h, s, race) => {
      race.fx('sniper', h, { who: CREW.jonatan });
      freeze(race, h, 0.38, '😨', null, () => {
        race.pop(h, '💥');
        comic(race, h, 'BANG!', '#ffc83d');
        race.shake(0.35);
        race.addWeather('flash', 0.08);
        race.knockOut(h, 'dnf', { label: 'SHOT', badge: '💀', note: `Shot by Agent ${CREW.jonatan.name}` });
      });
      return `AGENT ${CREW.jonatan.name.toUpperCase()} stands up in the crowd and SHOOTS ${h.name}!`;
    },
    drink: [sip(3), sip(1, 'everyone')],
  },
  {
    id: 'eagle', icon: '🦅', luck: 'bad', weight: 1, once: true, eliminates: true, big: true,
    say: (h) => `What is that in the sky? A giant eagle! It has taken ${h.name}!`,
    when: (h, s) => s.position > 0.2,
    apply: (h, s, race) => {
      race.fx('swoop', h);
      freeze(race, h, 0.45, '😱', 'shake', () => {
        comic(race, h, 'SKRAAA!', '#ffc83d');
        race.knockOut(h, 'dnf', { label: 'TAKEN', pose: 'carried', badge: '🦅', note: 'Carried off by an eagle' });
      });
      return `A GIANT EAGLE swoops down and carries ${h.name} away!`;
    },
    drink: sip(3),
  },
  {
    id: 'heartbreak', icon: '💔', luck: 'bad', weight: 1, eliminates: true,
    sting: 'sad',
    when: (h, s) => s.position > 0.4,
    apply: (h, s, race) => {
      comic(race, h, 'SOB!', '#8fc7ff');
      race.fx('rising', h, { emoji: '💧' });
      race.knockOut(h, 'dnf', { label: 'QUIT', pose: 'stand', badge: '💔', note: 'Gave up on life' });
      return `${h.name} sees its ex in the crowd and just… gives up`;
    },
    drink: sip(3),
  },
  {
    id: 'throwjockey', icon: '🤸', luck: 'bad', weight: 2, eliminates: true,
    when: (h, s) => !s.sprite,
    apply: (h, s, race) => {
      comic(race, h, 'YEET!', '#ff9d00');
      race.fx('arc', h, { emoji: '🤸' });
      s.sprite = '🐎';
      s.dqOnFinish = 'Riderless';
      race.addMod(h, { mul: 1.25, dur: 999 });
      return `${h.name} throws its jockey! Riderless, faster, and getting DQ'd at the line`;
    },
    drink: sip(2),
  },
  {
    id: 'shortcut', icon: '🕳️', weight: 2, luck: 'good', eliminates: true,
    when: (h, s) => s.position < 0.7 && !s.dqOnFinish,
    apply: (h, s, race) => {
      race.pop(h, '💨');
      comic(race, h, 'SHORTCUT!', '#3ddc84');
      race.warp(h, s.position + 0.08, { dur: 0.7, style: 'slide' });
      if (race.rng() < 0.5) {
        s.dqOnFinish = 'Cut through the infield';
        return { text: `${h.name} cuts through the infield! The stewards saw that 👀`, drink: sip(2) };
      }
      return { text: `${h.name} cuts through the infield! Nobody noticed 🤫`, drink: hand(2) };
    },
  },

  {
    id: 'meteor', icon: '☄️', luck: 'bad', weight: 1, once: true, eliminates: true, big: true,
    say: (h) => `Something is falling from the sky. It's a meteor! Oh no. Oh no! ${h.name}!`,
    cine: { zoom: 1.6, ms: 7500 },
    when: (h, s) => s.position > 0.2,
    apply: (h, s, race) => {
      race.fx('meteor', h);
      freeze(race, h, 0.55, '😨', 'shake', () => {
        comic(race, h, 'KABOOM!', '#ff5a4e');
        race.shake(0.6);
        race.addWeather('flash', 0.12);
        race.decal(h, '🕳️');
        race.knockOut(h, 'dnf', { label: 'VAPORIZED', pose: 'gone', badge: '☄️', note: 'Hit by a meteor' });
      });
      return `A METEOR falls out of the sky… straight onto ${h.name}!`;
    },
    drink: [sip(3), sip(1, 'everyone')],
  },
  {
    id: 'piano', icon: '🎹', luck: 'bad', weight: 1, once: true, eliminates: true, big: true,
    say: (h) => `Look out below! A piano is falling on ${h.name}!`,
    cine: { zoom: 2, ms: 7000 },
    when: (h, s) => s.position > 0.15,
    apply: (h, s, race) => {
      race.fx('piano', h);
      freeze(race, h, 0.5, '❗', 'shake', () => {
        comic(race, h, 'KER-PLUNK!', '#ffc83d');
        race.shake(0.3);
        race.decal(h, '🎹');
        race.knockOut(h, 'dnf', { label: 'FLATTENED', pose: 'squashed', badge: '💫', note: 'Flattened by a falling piano' });
      });
      return `Movers drop a GRAND PIANO off the grandstand roof… right onto ${h.name}!`;
    },
    drink: sip(3),
  },
  {
    id: 'tornado', icon: '🌪️', luck: 'bad', weight: 1, once: true, eliminates: true, big: true,
    say: (h) => `A tornado has touched down! ${h.name} is going up, up and away!`,
    cine: { zoom: 1.5, ms: 8000 },
    when: (h, s) => s.position > 0.2,
    apply: (h, s, race) => {
      race.fx('tornado', h);
      race.fx('wind');
      freeze(race, h, 0.4, '😱', 'shake', () => {
        comic(race, h, 'WHOOOSH!', '#8fc7ff');
        race.knockOut(h, 'dnf', { label: 'BLOWN AWAY', pose: 'twister', badge: '🌪️', note: 'Sucked up by a tornado' });
      });
      return `A TORNADO touches down and sucks ${h.name} into the sky!`;
    },
    drink: [sip(3), sip(1, 'random')],
  },
  {
    id: 'lasso', icon: '🤠', luck: 'bad', weight: 1.2, once: true, eliminates: true, big: true,
    say: (h) => `Yee haw! Cowboy ${CREW.hermanS.name} has lassoed ${h.name}!`,
    cine: { zoom: 1.7, ms: 7500 },
    when: (h, s) => s.position > 0.15,
    apply: (h, s, race) => {
      race.fx('lasso', h, { who: CREW.hermanS });
      freeze(race, h, 0.6, '😳', null, () => {
        comic(race, h, 'YOINK!', '#ffc83d');
        race.knockOut(h, 'dnf', { label: 'RUSTLED', pose: 'yanked', badge: '🤠', note: `Lassoed by Cowboy ${CREW.hermanS.name}` });
      });
      return `YEEHAW! Cowboy ${CREW.hermanS.name} LASSOS ${h.name} and drags it off the track!`;
    },
    drink: sip(2),
  },
  {
    id: 'dragon', icon: '🐉', luck: 'bad', weight: 1, once: true, eliminates: true, big: true,
    say: (h) => `Is that a dragon? It IS a dragon! ${h.name} is toast!`,
    cine: { zoom: 1.6, ms: 8500 },
    when: (h, s) => s.position > 0.25,
    apply: (h, s, race) => {
      race.fx('dragon', h);
      freeze(race, h, 1.05, '😱', 'shake', () => {
        s.sprite = '🍖';
        race.fx('rising', h, { emoji: '💨' });
        comic(race, h, 'CRISPY!', '#ff9d00');
        race.knockOut(h, 'dnf', { label: 'ROASTED', pose: 'stand', badge: '🔥', note: 'Roasted by a dragon' });
      });
      return `A DRAGON swoops down and ROASTS ${h.name}! Smells like barbecue`;
    },
    drink: [sip(3), hand(1, 'nonbackers')],
  },
  {
    id: 'kraken', icon: '🐙', luck: 'bad', weight: 1, once: true, eliminates: true, big: true,
    say: (h) => `The track is cracking open! A tentacle has grabbed ${h.name}!`,
    cine: { zoom: 1.9, ms: 8000 },
    when: (h, s) => s.position > 0.2,
    apply: (h, s, race) => {
      race.fx('tentacle', h);
      race.shake(0.3);
      freeze(race, h, 0.75, '😱', 'shake', () => {
        comic(race, h, 'GLORP!', '#c38bff');
        race.decal(h, '🕳️');
        race.knockOut(h, 'dnf', { label: 'DRAGGED UNDER', pose: 'sink', badge: '🐙', note: 'Dragged underground by a tentacle' });
      });
      return `The track cracks open… a TENTACLE grabs ${h.name} and drags it under!`;
    },
    drink: [sip(3), sip(1, 'random')],
  },
  {
    id: 'balloons', icon: '🎈', luck: 'bad', weight: 1.2, once: true, eliminates: true, big: true,
    say: (h) => `${h.name} is floating away on balloons! Goodbye, ${h.name}!`,
    cine: { zoom: 1.6, scale: 0.3, ms: 7500 },
    apply: (h, s, race) => {
      race.fx('inflate', h);
      freeze(race, h, 0.8, '🎈', null, () => {
        comic(race, h, 'BYE!', '#ff8fd8');
        race.knockOut(h, 'dnf', { label: 'FLOATED OFF', pose: 'balloon', badge: '🎈', note: 'Floated away on balloons' });
      });
      return `${h.name}'s jockey ties 100 balloons to the saddle "for aerodynamics". Up, up and away!`;
    },
    drink: sip(2),
  },
  {
    id: 'arrest', icon: '🚓', luck: 'bad', weight: 1.2, once: true, eliminates: true, big: true,
    say: (h) => `Sirens on the track! Officer ${CREW.victor.name} is making an arrest!`,
    apply: (h, s, race) => {
      const crimes = ['tax fraud', 'smuggling carrots', 'an unpaid bar tab', 'impersonating a zebra', 'illegal betting'];
      const crime = crimes[Math.floor(race.rng() * crimes.length)];
      race.fx('drivein', h, { emoji: '🚓' });
      race.fx('siren', h, { who: CREW.victor });
      freeze(race, h, 0.9, '🚨', null, () => {
        comic(race, h, 'FREEZE!', '#4fa3ff');
        race.knockOut(h, 'dq', { label: 'ARRESTED', pose: 'stand', badge: '🚔', note: `Arrested for ${crime}` });
      });
      return `Officer ${CREW.victor.name} storms the track! ${h.name}'s jockey is wanted for ${crime}`;
    },
    drink: sip(2),
  },
  {
    id: 'sneeze', icon: '🤧', luck: 'bad', weight: 1.2, once: true, eliminates: true, big: true,
    say: (h) => `Oh no. Drunk hobo ${CREW.fredrik.name} has wandered onto the track. He's going to sneeze. He sneezes right on ${h.name}! Hazmat team! ${h.name} is in containment!`,
    cine: { zoom: 1.7, ms: 8500 },
    apply: (h, s, race) => {
      race.fx('sneeze', h, { who: CREW.fredrik });
      freeze(race, h, 1.75, '🤧', 'shake', () => {
        comic(race, h, 'CONTAINED!', '#b6ff3c');
        race.knockOut(h, 'dnf', { label: 'QUARANTINED', pose: 'stand', badge: '☣️', note: `Sneezed on by drunk hobo ${CREW.fredrik.name}` });
      });
      return `Drunk hobo ${CREW.fredrik.name} staggers onto the track and SNEEZES on ${h.name}. Hazmat team! ${h.name} is now in containment ☣️. Everyone takes a disinfectant sip`;
    },
    drink: [sip(2), sip(1, 'everyone')],
  },
  {
    id: 'strike', icon: '🪧', luck: 'bad', weight: 1, once: true, eliminates: true,
    sting: 'sad',
    when: (h, s) => s.position > 0.3,
    apply: (h, s, race) => {
      comic(race, h, 'UNION!', '#ff5a4e');
      race.pop(h, '🪧');
      race.fx('rising', h, { emoji: '✊' });
      race.knockOut(h, 'dnf', { label: 'ON STRIKE', pose: 'stand', badge: '🪧', note: 'Went on strike for better hay' });
      return `${h.name} stops dead and goes ON STRIKE for better hay!`;
    },
    drink: [sip(2), sip(1, 'everyone')],
  },

  // ===================== MAYHEM (horse stops or slows) =====================
  {
    id: 'stumble', icon: '😵', weight: 6, luck: 'bad',
    apply: (h, s, race) => {
      comic(race, h, 'OOF!', '#ffc83d');
      race.addMod(h, { mul: 0.3, dur: 1.5, badge: '💫', pose: 'wobble' });
      return `${h.name} stumbles!`;
    },
    drink: sip(1),
  },
  {
    id: 'tranq', icon: '🎯', weight: 3, luck: 'bad',
    apply: (h, s, race) => {
      race.fx('projectile', h, { emoji: '💉' });
      comic(race, h, 'THWIP!', '#8fc7ff');
      freeze(race, h, 4, '💤', 'sleep');
      race.fx('rising', h, { emoji: '💤' });
      return `${h.name} takes a tranquilizer dart to the butt`;
    },
    drink: sip(2),
  },
  {
    id: 'nap', icon: '😴', luck: 'bad', weight: 3,
    apply: (h, s, race) => {
      freeze(race, h, 3, '💤', 'sleep');
      race.fx('rising', h, { emoji: '💤' });
      return `${h.name} just… falls asleep mid-race`;
    },
    drink: sip(1),
  },
  {
    id: 'snack', icon: '🌿', luck: 'bad', weight: 4,
    apply: (h, s, race) => {
      comic(race, h, 'MUNCH!', '#3ddc84');
      race.fx('rising', h, { emoji: '🌿' });
      freeze(race, h, 2.5, '🌿');
      return `${h.name} stops for a grass snack`;
    },
    drink: sip(1),
  },
  {
    id: 'wrongway', icon: '🔄', weight: 3, luck: 'bad',
    when: (h, s) => s.position > 0.15,
    apply: (h, s, race) => {
      comic(race, h, '???', '#c38bff');
      race.addMod(h, { mul: -0.7, dur: 2.5, badge: '❓', pose: 'flip' });
      return `${h.name} turns around and runs the WRONG WAY!`;
    },
    drink: sip(2),
  },
  {
    id: 'ghost', icon: '👻', luck: 'bad', weight: 3,
    apply: (h, s, race) => {
      race.fx('flyby', h, { emoji: '👻' });
      comic(race, h, 'BOO!', '#e8e8ff');
      race.addMod(h, { mul: 0.5, dur: 2, badge: '😱', pose: 'shake' });
      return `${h.name} gets spooked by a ghost`;
    },
    drink: sip(1),
  },
  {
    id: 'banana', icon: '🍌', weight: 4, luck: 'bad',
    apply: (h, s, race) => {
      race.decal(h, '🍌');
      comic(race, h, 'SPLAT!', '#ffe14d');
      freeze(race, h, 1.5, '💫', 'spin');
      return `${h.name} slips on a banana peel!`;
    },
    drink: sip(1),
  },
  {
    id: 'tackle', icon: '🏃', luck: 'bad', weight: 2,
    apply: (h, s, race) => {
      race.fx('projectile', h, { emoji: CREW.noah.face, who: CREW.noah });
      race.fx('cameo', h, { who: CREW.noah, delay: 0.35, life: 2, dx: -34, dy: 10, rot: -1.4, prop: '🍺' });
      comic(race, h, 'POW!', '#ff5a4e');
      freeze(race, h, 2.2, '💫', 'fallen');
      return `A very drunk ${CREW.noah.name} runs onto the track and TACKLES ${h.name}!`;
    },
    drink: [sip(1), sip(1, 'random')],
  },
  {
    id: 'dance', icon: '💃', luck: 'bad', weight: 2,
    apply: (h, s, race) => {
      race.fx('disco', h);
      freeze(race, h, 2.5, '💃', 'bounce');
      return `${h.name} stops to show off some dance moves`;
    },
    drink: [sip(1), hand(1)],
  },
  {
    id: 'poop', icon: '💩', luck: 'bad', weight: 3,
    apply: (h, s, race) => {
      race.decal(h, '💩');
      comic(race, h, 'PLOP!', '#b07a4a');
      freeze(race, h, 2, '😌');
      return `${h.name} stops to take a majestic dump`;
    },
    drink: sip(1),
  },
  {
    id: 'phonecall', icon: '📱', luck: 'bad', weight: 2,
    apply: (h, s, race) => {
      comic(race, h, 'RING RING!', '#3ddc84');
      race.fx('orbit', h, { emoji: '🎵' });
      race.addMod(h, { mul: 0.4, dur: 2.5, badge: '📱' });
      return `${h.name}'s jockey answers a phone call mid-race`;
    },
    drink: sip(2),
  },
  {
    id: 'selfie', icon: '🤳', luck: 'bad', weight: 2,
    apply: (h, s, race) => {
      race.fx('cameo', h, { who: CREW.filip, life: 1.8, dx: 34, prop: '🤳' });
      race.fx('camflash', h);
      comic(race, h, 'CLICK!', '#ffffff');
      freeze(race, h, 1.8, '🤳');
      return `${CREW.filip.name} jumps the fence for a selfie with ${h.name}`;
    },
    drink: [sip(1), sip(1, 'random')],
  },
  {
    id: 'beertent', icon: '🍺', luck: 'bad', weight: 3,
    apply: (h, s, race) => {
      race.fx('projectile', h, { emoji: '🍺' });
      comic(race, h, 'HIC!', '#ffc83d');
      race.addMod(h, { mul: 0.7, dur: 4, badge: '🍺', pose: 'wobble' });
      return `${h.name} detours through the beer tent`;
    },
    drink: sip(3),
  },
  {
    id: 'proposal', icon: '💍', luck: 'bad', weight: 2,
    sting: 'fanfare',
    apply: (h, s, race) => {
      race.pop(h, '💍');
      race.fx('cameo', h, { who: CREW.adrian, life: 2.5, dx: 36, prop: '😍' });
      race.fx('rising', h, { emoji: '❤️' });
      freeze(race, h, 2.5, '💍');
      return `${h.name}'s jockey stops to propose to ${CREW.adrian.name}. He said YES!`;
    },
    drink: sip(2, 'everyone'),
  },
  {
    id: 'cramp', icon: '🦵', weight: 3, luck: 'bad',
    apply: (h, s, race) => {
      comic(race, h, 'OUCH!', '#ff5a4e');
      race.addMod(h, { mul: 0.5, dur: 3, badge: '🦵', pose: 'wobble' });
      return `${h.name} gets a nasty cramp`;
    },
    drink: sip(1),
  },
  {
    id: 'bribe', icon: '💰', luck: 'bad', weight: 2,
    apply: (h, s, race) => {
      race.fx('cameo', h, { who: CREW.sander, life: 1.6, dx: 36, prop: '💰' });
      race.fx('rising', h, { emoji: '💵' });
      comic(race, h, 'KA-CHING!', '#3ddc84');
      race.addMod(h, { mul: 0.4, dur: 3.5, badge: '💰' });
      return `${CREW.sander.name} slips ${h.name}'s jockey a fat envelope. It eases right off`;
    },
    drink: sip(2),
  },
  {
    id: 'shrink', icon: '🧪', luck: 'bad', weight: 2,
    apply: (h, s, race) => {
      race.fx('vortex', h);
      comic(race, h, 'SHRINK!', '#c38bff');
      race.addMod(h, { mul: 0.6, dur: 4, badge: '🧪', pose: 'tiny' });
      return `${h.name} drinks a mystery potion and SHRINKS!`;
    },
    drink: sip(1),
  },
  {
    id: 'crush', icon: '😍', luck: 'bad', weight: 2,
    sting: 'sad',
    when: (h, s, race) => !!race.randomOther(h, (o, os) => os.position < s.position - 0.03),
    apply: (h, s, race) => {
      const o = race.randomOther(h, (o2, os) => os.position < s.position - 0.03);
      race.fx('rising', h, { emoji: '❤️' });
      race.warp(h, race.state[o.id].position, {
        dur: 0.7, style: 'slide',
        onLand: () => race.addMod(h, { mul: 0.9, dur: 2.5, badge: '😍' }),
      });
      return { text: `${h.name} falls in love with ${o.name} and drops back to flirt`, other: o };
    },
    drink: [sip(1), sip(1, 'other')],
  },
  {
    id: 'zombie', icon: '🧟', weight: 1.5,
    when: (h, s) => s.position > 0.25,
    apply: (h, s, race) => {
      comic(race, h, 'THUD', '#9fb3a8');
      freeze(race, h, 2.5, '🪦', 'fallen', () => {
        race.addMod(h, { mul: 1.15, dur: 999, badge: '🧟' });
        race.pop(h, '🧟');
        comic(race, h, 'BRAINS!', '#7ddc5a');
      });
      return `${h.name} collapses… wait… it's RISING AGAIN as a zombie horse!`;
    },
    drink: [sip(1), sip(1, 'random')],
  },
  {
    id: 'ufo', icon: '🛸', weight: 1.5, once: true, big: true,
    say: (h) => `Unbelievable scenes! ${h.name} is being abducted by aliens!`,
    when: (h, s) => s.position > 0.2 && s.position < 0.8,
    apply: (h, s, race) => {
      freeze(race, h, 3, '😱', 'float', () => {
        const forward = race.rng() < 0.5;
        const lane = race.horses.indexOf(h), to = clampPos(s.position + (forward ? 0.1 : -0.1));
        race.fx('portal', h, { pos: s.position, lane, life: 0.3 });
        race.fx('portal', h, { pos: to, lane, delay: 0.3, life: 0.35 });
        race.warp(h, to, { dur: 0.6, style: 'wormhole', onLand: () => race.pop(h, '✨') });
        comic(race, h, forward ? 'BEAMED AHEAD!' : 'BEAMED BACK!', '#7dffb0');
      });
      return `${h.name} is ABDUCTED BY ALIENS! Where will it land?`;
    },
    drink: sip(1, 'everyone'),
  },
  {
    id: 'lightning', icon: '⚡', luck: 'good', weight: 2,
    apply: (h, s, race) => {
      race.fx('bolt', h);
      comic(race, h, 'ZAP!', '#ffe14d');
      race.addWeather('flash', 0.15);
      freeze(race, h, 1.5, '⚡', 'shake', () => race.addMod(h, { mul: 2, dur: 2.5, badge: '⚡' }));
      return `${h.name} is struck by lightning!… and is now SUPERCHARGED`;
    },
    drink: [sip(1), hand(1)],
  },

  // ===================== LUCKY BREAKS (horse speeds up) =====================
  {
    id: 'burst', icon: '🔥', weight: 6, luck: 'good',
    when: (h, s) => s.position > 0.2 && s.position < 0.9,
    apply: (h, s, race) => {
      comic(race, h, 'ZOOM!', '#ff9d00');
      race.addMod(h, { mul: 1.6, dur: 2, badge: '🔥' });
      return `${h.name} finds another gear!`;
    },
    drink: hand(1),
  },
  {
    id: 'rocket', icon: '🚀', weight: 2, luck: 'good',
    sting: 'go',
    apply: (h, s, race) => {
      race.pop(h, '💨');
      comic(race, h, 'WHOOSH!', '#ff9d00');
      race.addMod(h, { mul: 3, dur: 2, badge: '🚀', pose: 'tiltup' });
      return `${h.name} straps on a ROCKET!`;
    },
    drink: hand(2),
  },
  {
    id: 'bee', icon: '🐝', luck: 'good', weight: 4,
    apply: (h, s, race) => {
      race.fx('orbit', h, { emoji: '🐝' });
      comic(race, h, 'BZZZ!', '#ffe14d');
      race.addMod(h, { mul: 1.8, dur: 2.5, badge: '😖', pose: 'shake' });
      return `${h.name} gets stung by a bee and BOLTS!`;
    },
    drink: hand(1),
  },
  {
    id: 'mushroom', icon: '🍄', weight: 2, luck: 'good',
    apply: (h, s, race) => {
      race.fx('rising', h, { emoji: '⭐' });
      comic(race, h, 'POWER UP!', '#ff5a4e');
      race.addMod(h, { mul: 1.5, dur: 4, badge: '🍄', pose: 'giant' });
      return `${h.name} eats a power-up and goes GIANT!`;
    },
    drink: hand(1),
  },
  {
    id: 'carrot', icon: '🥕', weight: 3, luck: 'good',
    apply: (h, s, race) => {
      race.fx('lead', h, { emoji: '🥕' });
      race.addMod(h, { mul: 1.5, dur: 3, badge: '🤤' });
      return `Someone dangles a carrot in front of ${h.name}`;
    },
    drink: hand(1),
  },
  {
    id: 'sneeze', icon: '🤧', luck: 'good', weight: 3,
    apply: (h, s, race) => {
      race.pop(h, '💨');
      race.warp(h, s.position + 0.03, { dur: 0.35, style: 'slide' });
      comic(race, h, 'ACHOO!', '#8fc7ff');
      return `${h.name} sneezes so hard it shoots forward`;
    },
    drink: hand(1),
  },
  {
    id: 'wormhole', icon: '🌀', weight: 2,
    say: (h) => `${h.name} has fallen into a wormhole! Where will it come out?`,
    apply: (h, s, race) => {
      const from = s.position, to = clampPos(from + race.rng() * 0.2 - 0.08);
      const lane = race.horses.indexOf(h);
      race.fx('portal', h, { pos: from, lane, life: 0.45 });
      race.fx('portal', h, { pos: to, lane, delay: 0.55, life: 0.5 });
      race.warp(h, to, {
        dur: 1, style: 'wormhole',
        onLand: () => { race.pop(h, '✨'); comic(race, h, 'BLOOP!', '#c38bff'); },
      });
      return to > from
        ? { text: `${h.name} falls into a wormhole and pops out AHEAD!`, drink: hand(2) }
        : { text: `${h.name} falls into a wormhole and pops out BEHIND!`, drink: sip(2) };
    },
  },
  {
    id: 'swap', icon: '🔀', weight: 3,
    when: (h, s, race) => !!race.randomOther(h),
    apply: (h, s, race) => {
      const o = race.randomOther(h);
      const mine = s.position, theirs = race.state[o.id].position;
      const land = (x) => () => race.pop(x, '✨');
      race.warp(h, theirs, { dur: 0.9, style: 'arc', onLand: land(h) });
      race.warp(o, mine, { dur: 0.9, style: 'arc', onLand: land(o) });
      comic(race, h, 'SWAP!', '#c38bff');
      const gained = theirs > mine;
      return {
        text: `${h.name} and ${o.name} swap places by dark magic!`,
        other: o,
        drink: gained ? [hand(1), sip(1, 'other')] : [sip(1), hand(1, 'other')],
      };
    },
  },
  {
    id: 'hitchhike', icon: '🛞', luck: 'good', weight: 1.5,
    when: (h, s, race) => !!race.randomOther(h, (o, os) => os.position > s.position + 0.05),
    apply: (h, s, race) => {
      const o = race.randomOther(h, (o2, os) => os.position > s.position + 0.05);
      const os = race.state[o.id];
      race.warp(h, os.position + os.velocity * 0.8, { dur: 0.8, style: 'arc' });
      comic(race, h, 'HOP!', '#3ddc84');
      return { text: `${h.name}'s jockey hitches a ride on ${o.name}!`, other: o };
    },
    drink: [hand(1), sip(1, 'other')],
  },

  {
    id: 'cannon', icon: '💣', weight: 1.5, luck: 'good', once: true, big: true,
    say: (h) => `${h.name} is getting into a cannon. Three, two, one, FIRE!`,
    cine: { zoom: 1.5, scale: 0.3, ms: 7000 },
    when: (h, s) => s.position > 0.1 && s.position < 0.8,
    apply: (h, s, race) => {
      race.fx('cannon', h, { pos: s.position, lane: race.horses.indexOf(h) });
      freeze(race, h, 0.55, null, 'hidden', () => {
        comic(race, h, 'BOOM!', '#ff9d00');
        race.shake(0.25);
        s.velocity = 0.1;
        race.addMod(h, {
          mul: 3.5, dur: 0.8, badge: '🫨', pose: 'launched',
          onEnd: () => { race.pop(h, '💨'); race.shake(0.15); },
        });
      });
      return `${h.name} climbs into a CIRCUS CANNON… and fires itself down the track!`;
    },
    drink: hand(2),
  },
  {
    id: 'bullettime', icon: '🕶️', weight: 1.2, luck: 'good', once: true, big: true,
    say: (h) => `Shots fired at ${h.name}! It dodges them in slow motion!`,
    cine: { zoom: 2.3, scale: 0.12, ms: 8000 },
    apply: (h, s, race) => {
      race.fx('bullets', h);
      race.addWeather('matrix', 1.1);
      freeze(race, h, 0.95, null, 'backflip', () => {
        comic(race, h, 'WHOA.', '#3ddc84');
        race.addMod(h, { mul: 1.4, dur: 3, badge: '😎' });
      });
      return `Someone opens fire on ${h.name}… and it BACKFLIPS over the bullets in slow motion!`;
    },
    drink: hand(2),
  },
  {
    id: 'unicorn', icon: '🦄', weight: 1.2, luck: 'good', once: true,
    sting: 'coins',
    say: (h) => `Magic on the track! ${h.name} is a unicorn now!`,
    when: (h, s) => !s.sprite,
    apply: (h, s, race) => {
      race.fx('camflash', h);
      race.fx('rainbow', h);
      comic(race, h, 'SPARKLE!', '#ff8fd8');
      s.sprite = '🦄';
      race.addMod(h, { mul: 1.4, dur: 3.5, badge: '🌈' });
      return `${h.name} drinks from a magic puddle and turns into a UNICORN!`;
    },
    drink: hand(2),
  },
  {
    id: 'clones', icon: '🧬', luck: 'good', weight: 1.5,
    apply: (h, s, race) => {
      race.fx('clones', h);
      race.pop(h, '💨');
      comic(race, h, 'POOF!', '#4fd8ff');
      race.addMod(h, { mul: 1.4, dur: 3, badge: '🧬' });
      return `${h.name} splits into FOUR horses! Nobody knows which one is real`;
    },
    drink: [hand(1), sip(1, 'random')],
  },
  {
    id: 'timestop', icon: '⏱️', weight: 1, luck: 'good', once: true, big: true,
    say: (h) => `${h.name} has stopped time itself! Everyone else is frozen!`,
    cine: { zoom: 1.35, scale: 0.4, ms: 6000 },
    apply: (h, s, race) => {
      race.fx('timestop', h);
      race.addWeather('timestop', 3);
      for (const o of race.active()) if (o !== h) freeze(race, o, 3, '⏸️', 'frozen');
      race.addMod(h, { mul: 1.2, dur: 3, badge: '⏱️' });
      return `${h.name} STOPS TIME! Everyone else is frozen solid`;
    },
    drink: [hand(2), sip(1, 'nonbackers')],
  },
  {
    id: 'bowling', icon: '🎳', luck: 'good', weight: 1.5,
    when: (h, s, race) => !!race.randomOther(h, (o, os) => Math.abs(os.position - s.position) < 0.03),
    apply: (h, s, race) => {
      const pins = race.active()
        .filter((o) => o !== h && Math.abs(race.state[o.id].position - s.position) < 0.03)
        .slice(0, 3);
      comic(race, h, pins.length >= 3 ? 'STRIKE!' : 'BOWLED!', '#ff5a4e');
      race.addMod(h, { mul: 1.5, dur: 1.4, badge: '🎳', pose: 'ball' });
      for (const o of pins) {
        freeze(race, o, 0.3, '😨', null, () => {
          race.pop(o, '🎳');
          freeze(race, o, 1.6, '💫', 'fallen');
        });
      }
      const n = pins.length;
      return {
        text: `${h.name} curls into a ball and goes BOWLING through ${n} horse${n === 1 ? '' : 's'}!`,
        other: pins[0],
        drink: [hand(n), sip(1, 'other')],
      };
    },
  },
  {
    id: 'catpaw', icon: '🐈', weight: 1.5, luck: 'bad',
    when: (h, s) => s.position > 0.15,
    apply: (h, s, race) => {
      race.fx('paw', h);
      freeze(race, h, 0.5, '😨', 'shake', () => {
        comic(race, h, 'BAP!', '#ff8fd8');
        s.velocity = -0.07;
        race.addMod(h, { mul: -2.2, dur: 0.7, badge: '💫', pose: 'spin' });
      });
      return `A GIANT CAT spots ${h.name} and bats it around like a toy`;
    },
    drink: sip(2),
  },
  {
    id: 'drone', icon: '🚁', weight: 2, luck: 'good',
    apply: (h, s, race) => {
      race.fx('drone', h);
      race.addMod(h, {
        mul: 1, dur: 0.8,
        onEnd: () => {
          comic(race, h, 'GULP!', '#3ddc84');
          race.addMod(h, { mul: 1.8, dur: 2.5, badge: '⚡' });
        },
      });
      return `A sponsor drone drops an energy drink to ${h.name}`;
    },
    drink: hand(1),
  },
  {
    // The horse gambles 3 sips: the reels play out, then the result is announced.
    id: 'slots', icon: '🎰', luck: 'bad', weight: 2, once: true,
    say: (h) => `${h.name} has stopped to play the slots! Three sips on the line. Spin those reels!`,
    cine: { zoom: 1.3, scale: 0.3, ms: 7500 },
    apply: (h, s, race) => {
      const result = spinSlots(race.rng);
      race.fx('slots', h, { result });
      freeze(race, h, 2.1, '🎰', null, () => {
        const shot = { zoom: 1.6, scale: 0.5, ms: 2800 };
        if (result.total > 0) {
          race.pop(h, '💰');
          comic(race, h, 'JACKPOT!', '#3ddc84');
          race.announce(h, { icon: '🤑', text: `${h.name} WINS ${result.total} on the slots!`, drink: hand(result.total), cine: shot, sting: 'coins' });
        } else {
          comic(race, h, 'BUST!', '#ff5a4e');
          race.announce(h, { icon: '💸', text: `${h.name} loses the 3-sip stake on the slots`, drink: sip(3), cine: shot, sting: 'sad' });
        }
      });
      return { text: `${h.name} stops at the HOOF FORTUNE slot machine and bets 3 sips!`, drink: null };
    },
  },

  // ===================== POWERS (the backers pick who gets hit) =====================
  {
    id: 'spider', icon: '🕷️', weight: 1.5, luck: 'good', once: true,
    apply: (h, s, race) => {
      race.pop(h, '🕷️');
      race.fx('camflash', h);
      comic(race, h, 'CHOMP!', '#7dffb0');
      freeze(race, h, 0.6, '🕷️', 'shake', () => race.choose(h, {
        count: 2, icon: '🕸️', verb: 'Thwip!',
        prompt: `${h.name} has spider powers! Pick 2 horses to web up`,
        apply: (targets) => {
          for (const t of targets) {
            race.fx('web', h, { other: t });
            after(race, t, 0.25, () => freeze(race, t, 2.5, '🕸️', 'webbed'));
          }
          race.addMod(h, { mul: 1.2, dur: 2.5, badge: '🕷️' });
          return { text: `${h.name} webs up ${names(targets)}!`, drink: sip(2, 'targets'), cine: WIDE };
        },
      }));
      return `${h.name} gets bitten by a RADIOACTIVE SPIDER!`;
    },
  },
  {
    id: 'wand', icon: '🪄', weight: 1.5, luck: 'good', once: true,
    apply: (h, s, race) => {
      race.pop(h, '🪄');
      race.fx('rising', h, { emoji: '✨' });
      comic(race, h, 'ABRACADABRA!', '#c38bff');
      freeze(race, h, 0.6, '🪄', null, () => race.choose(h, {
        count: 1, icon: '🐸', verb: 'Zap!',
        prompt: `${h.name} found a magic wand! Pick a horse to turn into a frog`,
        apply: ([t]) => {
          const ts = race.state[t.id];
          race.fx('zap', h, { other: t });
          after(race, t, 0.35, () => {
            const prev = ts.sprite;
            ts.sprite = '🐸';
            comic(race, t, 'RIBBIT!', '#3ddc84');
            race.addMod(t, {
              mul: 0.35, dur: 3.5, badge: '🪄', pose: 'bounce',
              onEnd: () => { if (ts.sprite === '🐸') ts.sprite = prev; race.pop(t, '💨'); },
            });
          });
          return { text: `${h.name} turns ${t.name} into a FROG!`, drink: sip(2, 'targets'), cine: WIDE };
        },
      }));
      return `${h.name}'s jockey finds a MAGIC WAND lying on the track`;
    },
  },
  {
    id: 'remote', icon: '📺', weight: 1.2, luck: 'good', once: true,
    apply: (h, s, race) => {
      race.pop(h, '📺');
      comic(race, h, 'CLICK!', '#4fd8ff');
      freeze(race, h, 0.5, '📺', null, () => race.choose(h, {
        count: 1, icon: '🔀', verb: 'Swap!',
        prompt: `${h.name} found a universal remote! Pick a horse to swap places with`,
        apply: ([t]) => {
          const mine = s.position, theirs = race.state[t.id].position;
          race.warp(h, theirs, { dur: 0.9, style: 'arc', onLand: () => race.pop(h, '✨') });
          race.warp(t, mine, { dur: 0.9, style: 'arc', onLand: () => race.pop(t, '✨') });
          comic(race, h, 'SWAP!', '#4fd8ff');
          const cine = { zoom: 1.3, scale: 0.35, ms: 4500 };
          return theirs > mine
            ? { text: `${h.name} swaps places with ${t.name} and jumps AHEAD!`, drink: [hand(2), sip(2, 'targets')], cine }
            : { text: `${h.name} swaps with ${t.name}… and goes BACKWARDS?!`, drink: [sip(2), hand(1, 'targets')], cine };
        },
      }));
      return `${h.name}'s jockey picks up a mysterious UNIVERSAL REMOTE`;
    },
  },
  {
    id: 'bananas', icon: '🍌', weight: 1.5, luck: 'good', once: true,
    apply: (h, s, race) => {
      race.pop(h, '🍌');
      comic(race, h, 'AMMO!', '#ffe14d');
      freeze(race, h, 0.5, '🍌', null, () => race.choose(h, {
        count: 3, icon: '🍌', verb: 'Throw!',
        prompt: `${h.name} found a crate of banana peels! Pick 3 horses to hit`,
        apply: (targets) => {
          for (const t of targets) {
            race.fx('arc', h, { emoji: '🍌', other: t });
            after(race, t, 0.8, () => {
              race.decal(t, '🍌');
              comic(race, t, 'SPLAT!', '#ffe14d');
              freeze(race, t, 1.5, '💫', 'spin');
            });
          }
          return { text: `${h.name} pelts ${names(targets)} with banana peels!`, drink: sip(1, 'targets'), cine: WIDE };
        },
      }));
      return `${h.name}'s jockey finds a crate of BANANA PEELS`;
    },
  },

  // ===================== WHOLE TRACK =====================
  {
    id: 'rain', icon: '🌧️', target: 'global', weight: 2, once: true,
    apply: (h, s, race) => {
      race.addWeather('rain', 9);
      race.addWeather('flash', 0.12);
      for (const a of race.active()) race.addMod(a, { mul: 0.8, dur: 9 });
      return 'DOWNPOUR! The track turns to mud';
    },
    drink: sip(1, 'everyone'),
  },
  {
    id: 'streaker', icon: '🍑', target: 'global', weight: 2, once: true, big: true,
    say: () => `Oh dear. Oh dear me. It's ${CREW.simen.name}, and he is naked!`,
    apply: (h, s, race) => {
      race.fx('streaker', null, { who: CREW.simen });
      for (const a of race.active()) freeze(race, a, 1.6, '😳');
      return `${CREW.simen.name.toUpperCase()} STREAKS across the track! Every horse stops to stare`;
    },
    drink: sip(1, 'everyone'),
  },
  {
    // Herman O leaps off the grandstand roof and lands so hard the track cracks.
    id: 'earthquake', icon: '💥', target: 'global', weight: 1.5, once: true, big: true,
    say: () => `${CREW.hermanO.name} is on the grandstand roof. He jumps! And he lands, way, way too hard!`,
    cine: { scale: 0.3, ms: 7500 },
    apply: (h, s, race) => {
      race.fx('bigjump', null, { who: CREW.hermanO });
      race.later(0.8, () => {
        race.fx('quake', null, { text: 'STOMP!' });
        race.shake(1.5);
        race.addWeather('flash', 0.08);
        for (const a of race.active()) {
          const st = race.state[a.id];
          race.warp(a, st.position + (race.rng() - 0.5) * 0.06, { dur: 0.6, style: 'slide' });
        }
      });
      return `${CREW.hermanO.name} jumps off the grandstand roof and lands TOO HARD! The whole field gets shuffled`;
    },
    drink: sip(2, 'everyone'),
  },
  {
    id: 'tailwind', icon: '🌬️', target: 'global', weight: 2,
    apply: (h, s, race) => {
      race.fx('wind');
      for (const a of race.active()) race.addMod(a, { mul: 1.3, dur: 3, badge: '💨' });
      return 'A massive tailwind sweeps the track!';
    },
    drink: hand(2, 'random'),
  },
  {
    id: 'blackout', icon: '🌑', target: 'global', weight: 1.5, once: true,
    apply: (h, s, race) => {
      race.addWeather('dark', 3.5);
      return 'POWER OUTAGE! Nobody can see a thing';
    },
    drink: sip(1, 'everyone'),
  },
  {
    id: 'fireworks', icon: '🎆', target: 'global', weight: 1.5, once: true,
    apply: (h, s, race) => {
      race.fx('fireworks');
      const panicked = [...race.active()].sort(() => race.rng() - 0.5).slice(0, 3);
      for (const a of panicked) race.addMod(a, { mul: 0.4, dur: 2, badge: '😱', pose: 'shake' });
      return 'Someone sets off fireworks! Horses PANIC';
    },
    drink: sip(1, 'everyone'),
  },
  {
    id: 'moon', icon: '🌙', target: 'global', weight: 1.5, once: true,
    apply: (h, s, race) => {
      race.fx('moon');
      for (const a of race.active()) race.addMod(a, { mul: 0.85, dur: 5, pose: 'bounce' });
      return 'Gravity malfunction! Everyone bounces in slow motion';
    },
    drink: sip(1, 'everyone'),
  },
  {
    id: 'pigeons', icon: '🐦', target: 'global', weight: 2,
    apply: (h, s, race) => {
      race.fx('flock');
      const hit = [...race.active()].sort(() => race.rng() - 0.5).slice(0, 3);
      for (const a of hit) race.addMod(a, { mul: 0.6, dur: 2, badge: '🐦' });
      return 'A flock of pigeons swoops across the track';
    },
    drink: sip(1, 'random'),
  },
  {
    id: 'freeround', icon: '🥃', target: 'global', weight: 2,
    sting: 'fanfare',
    apply: (h, s, race) => {
      race.fx('jumbotron', null, { icon: '🥃', text: 'FREE ROUND!' });
      return 'The bar announces a FREE ROUND!';
    },
    drink: sip(1, 'everyone'),
  },
  {
    id: 'kisscam', icon: '💋', target: 'global', weight: 1.5, once: true,
    apply: (h, s, race) => {
      race.fx('jumbotron', null, { icon: '💋', text: 'KISS CAM!' });
      return 'The KISS CAM lands on two players! Pucker up or drink up';
    },
    drink: sip(2, 'random2'),
  },
  {
    id: 'neigh', icon: '🐴', target: 'global', weight: 2, once: true,
    apply: (h, s, race) => {
      race.fx('jumbotron', null, { icon: '🐴', text: 'NEIGH-OFF!' });
      return 'The commentator demands a NEIGH-OFF';
    },
    drink: [sip(1, 'everyone'), sip(1, 'random')],
  },
  {
    id: 'hydrate', icon: '💧', target: 'global', weight: 1, once: true,
    apply: (h, s, race) => {
      race.fx('jumbotron', null, { icon: '💧', text: 'HYDRATE!' });
      return 'Hydration break! (Make this sip a water. Stewards\' orders)';
    },
    drink: sip(1, 'everyone'),
  },
  {
    id: 'mexicanwave', icon: '🙌', target: 'global', weight: 1.5, once: true,
    apply: (h, s, race) => {
      race.fx('jumbotron', null, { icon: '🙌', text: 'DO THE WAVE!' });
      race.fx('wave');
      return 'The crowd starts a Mexican wave!';
    },
    drink: [sip(1, 'everyone'), sip(1, 'random')],
  },
  {
    id: 'stampede', icon: '🐄', target: 'global', weight: 1.5, once: true, big: true,
    say: () => `Is that a herd of cows? Stampede! Stampede on the track!`,
    apply: (h, s, race) => {
      race.fx('stampede');
      race.shake(1.2);
      const hit = [...race.active()].sort(() => race.rng() - 0.5).slice(0, 4);
      for (const a of hit) freeze(race, a, 1.8, '🐄', 'shake');
      return 'COW STAMPEDE! A herd thunders straight across the track';
    },
    drink: [sip(1, 'everyone'), sip(1, 'random')],
  },
];
