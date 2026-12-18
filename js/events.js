// ============================================================================
// RACE EVENTS: the chaos. Add, remove or tune entries freely.
// ============================================================================
//
// How often things happen:
const CHAOS = {
  perSecond: 0.3,    // chance per second of an event, once the gap below has passed
  minGap: 3,         // race-seconds between events, so each one gets its moment
  preraceMax: 2,     // most paddock events before a single race
};
//
// Event fields
//   id        unique key
//   icon      emoji on the pop-up
//   phase     'prerace' (rolled once before the gates open) or 'race' (default)
//   chance    prerace only: probability the event happens before a race
//   weight    race only: how likely it is to be the one picked (default 1)
//   target    'horse' (default) or 'global' (whole track; apply gets h = null)
//   luck      'good' / 'bad': lucky horses attract good events, unlucky ones bad
//   once      at most once per race
//   eliminates  can knock the horse out (only fires while >4 horses can finish)
//   big       full "BREAKING" banner plus a longer, slower slow-mo zoom
//   when      (h, s, race) => bool   extra condition (global: (race) => bool)
//   apply     (h, s, race) => text | { text, drink?, other?, icon? }
//   drink     drinking prompt(s), a spec or array of specs:
//               { who, kind: 'drink'|'give', sips }  or  { who, dare: 'text' }
//             who: 'backers' (default), 'other' (backers of the `other` horse
//             returned by apply), 'everyone', 'nonbackers', 'random', 'random2'
//
// Race helpers (see js/race.js):
//   race.addMod(h, { mul, dur, badge, pose, onEnd })  temporary effect;
//        mul 0 freezes the horse, negative runs it backwards
//        poses: wobble sleep tiltup flip shake float tiny giant spin fallen bounce
//   race.knockOut(h, 'dnf'|'dq'|'scratched', { label, pose, badge, note })
//        out poses: fallen, gone (vanishes), carried (lifted away), stand
//   race.fx(kind, h, opts)  animation, see ANIMS in js/anims.js:
//        comic {text, color}  pop {emoji}  rising {emoji}  orbit {emoji}
//        projectile {emoji}  arc {emoji, other?}
//        flyby {emoji}  bolt  vortex  disco  lead {emoji}  camflash  drivein {emoji}
//        sniper  swoop   global: streaker fireworks quake flock wind moon jumbotron {icon, text}
//   race.decal(h, emoji)  leave something on the track
//   race.addWeather('rain'|'dark'|'flash', secs)  race.shake(secs)
//   race.randomOther(h, filter?)  race.active()  race.rng()  race.time
//   s.position (0..1), s.sprite (emoji override), s.dqOnFinish = 'reason'
//
// Timings are in race seconds. During an event the game plays in slow motion,
// so 1 race second is roughly 3-4 real seconds.

const sip = (sips, who = 'backers') => ({ who, kind: 'drink', sips });
const hand = (sips, who = 'backers') => ({ who, kind: 'give', sips });
const dare = (text, who = 'backers') => ({ who, dare: text });
const clampPos = (p) => Math.max(0, Math.min(0.97, p));
const freeze = (race, h, dur, badge, pose = null, onEnd = null) => race.addMod(h, { mul: 0, dur, badge, pose, onEnd });
const comic = (race, h, text, color) => race.fx('comic', h, { text, color });

const RACE_EVENTS = [
  // ===================== PADDOCK (before the gates open) =====================
  {
    id: 'doping', icon: '💉', phase: 'prerace', chance: 0.18, big: true,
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
    drink: [sip(1), dare('drink in solidarity with your jockey')],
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
    id: 'sniper', icon: '🔫', weight: 1.5, once: true, eliminates: true, big: true,
    when: (h, s) => s.position > 0.3,
    apply: (h, s, race) => {
      race.fx('sniper', h);
      freeze(race, h, 0.38, '😨', null, () => {
        race.pop(h, '💥');
        comic(race, h, 'BANG!', '#ffc83d');
        race.shake(0.35);
        race.addWeather('flash', 0.08);
        race.knockOut(h, 'dnf', { label: 'SHOT', badge: '💀', note: 'Shot by a man in the crowd' });
      });
      return `A shady agent in the crowd stands up and SHOOTS ${h.name}!`;
    },
    drink: [sip(3), sip(1, 'everyone')],
  },
  {
    id: 'eagle', icon: '🦅', weight: 1, once: true, eliminates: true, big: true,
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
    id: 'heartbreak', icon: '💔', weight: 1, eliminates: true,
    when: (h, s) => s.position > 0.4,
    apply: (h, s, race) => {
      comic(race, h, 'SOB!', '#8fc7ff');
      race.fx('rising', h, { emoji: '💧' });
      race.knockOut(h, 'dnf', { label: 'QUIT', pose: 'stand', badge: '💔', note: 'Gave up on life' });
      return `${h.name} sees its ex in the crowd and just… gives up`;
    },
    drink: [sip(2), dare('tell everyone about your worst ex, or drink 2 more')],
  },
  {
    id: 'throwjockey', icon: '🤸', weight: 2, eliminates: true,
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
      s.position = clampPos(s.position + 0.08);
      race.pop(h, '💨');
      comic(race, h, 'SHORTCUT!', '#3ddc84');
      if (race.rng() < 0.5) {
        s.dqOnFinish = 'Cut through the infield';
        return { text: `${h.name} cuts through the infield! The stewards saw that 👀`, drink: sip(2) };
      }
      return { text: `${h.name} cuts through the infield! Nobody noticed 🤫`, drink: hand(2) };
    },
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
    id: 'nap', icon: '😴', weight: 3,
    apply: (h, s, race) => {
      freeze(race, h, 3, '💤', 'sleep');
      race.fx('rising', h, { emoji: '💤' });
      return `${h.name} just… falls asleep mid-race`;
    },
    drink: sip(1),
  },
  {
    id: 'snack', icon: '🌿', weight: 4,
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
    id: 'ghost', icon: '👻', weight: 3,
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
    id: 'tackle', icon: '🏃', weight: 2,
    apply: (h, s, race) => {
      race.fx('projectile', h, { emoji: '🏃' });
      comic(race, h, 'POW!', '#ff5a4e');
      freeze(race, h, 2.2, '💫', 'fallen');
      return `A drunk fan runs onto the track and TACKLES ${h.name}!`;
    },
    drink: [sip(1), dare('the drunkest player at the table drinks 1 too', 'everyone')],
  },
  {
    id: 'dance', icon: '💃', weight: 2,
    apply: (h, s, race) => {
      race.fx('disco', h);
      freeze(race, h, 2.5, '💃', 'bounce');
      return `${h.name} stops to show off some dance moves`;
    },
    drink: dare('stand up and dance for 10 seconds, or drink 2'),
  },
  {
    id: 'poop', icon: '💩', weight: 3,
    apply: (h, s, race) => {
      race.decal(h, '💩');
      comic(race, h, 'PLOP!', '#b07a4a');
      freeze(race, h, 2, '😌');
      return `${h.name} stops to take a majestic dump`;
    },
    drink: sip(1),
  },
  {
    id: 'phonecall', icon: '📱', weight: 2,
    apply: (h, s, race) => {
      comic(race, h, 'RING RING!', '#3ddc84');
      race.fx('orbit', h, { emoji: '🎵' });
      race.addMod(h, { mul: 0.4, dur: 2.5, badge: '📱' });
      return `${h.name}'s jockey answers a phone call mid-race`;
    },
    drink: dare('text someone "neigh" right now, or drink 2'),
  },
  {
    id: 'selfie', icon: '🤳', weight: 2,
    apply: (h, s, race) => {
      race.fx('camflash', h);
      comic(race, h, 'CLICK!', '#ffffff');
      freeze(race, h, 1.8, '🤳');
      return `${h.name}'s jockey stops for a selfie`;
    },
    drink: dare('group selfie! Last one in the shot drinks 2', 'everyone'),
  },
  {
    id: 'beertent', icon: '🍺', weight: 3,
    apply: (h, s, race) => {
      race.fx('projectile', h, { emoji: '🍺' });
      comic(race, h, 'HIC!', '#ffc83d');
      race.addMod(h, { mul: 0.7, dur: 4, badge: '🍺', pose: 'wobble' });
      return `${h.name} detours through the beer tent`;
    },
    drink: [sip(2), dare('match your horse')],
  },
  {
    id: 'proposal', icon: '💍', weight: 2,
    apply: (h, s, race) => {
      race.pop(h, '💍');
      race.fx('rising', h, { emoji: '❤️' });
      freeze(race, h, 2.5, '💍');
      return `${h.name}'s jockey stops to propose to someone in the crowd. They said yes!`;
    },
    drink: [sip(1, 'everyone'), dare('raise a toast to the happy couple', 'everyone')],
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
    id: 'bribe', icon: '💰', weight: 2,
    apply: (h, s, race) => {
      race.fx('rising', h, { emoji: '💵' });
      comic(race, h, 'KA-CHING!', '#3ddc84');
      race.addMod(h, { mul: 0.4, dur: 3.5, badge: '💰' });
      return `${h.name}'s jockey takes a bribe and eases off`;
    },
    drink: sip(2),
  },
  {
    id: 'shrink', icon: '🧪', weight: 2,
    apply: (h, s, race) => {
      race.fx('vortex', h);
      comic(race, h, 'SHRINK!', '#c38bff');
      race.addMod(h, { mul: 0.6, dur: 4, badge: '🧪', pose: 'tiny' });
      return `${h.name} drinks a mystery potion and SHRINKS!`;
    },
    drink: sip(1),
  },
  {
    id: 'crush', icon: '😍', weight: 2,
    when: (h, s, race) => !!race.randomOther(h, (o, os) => os.position < s.position - 0.03),
    apply: (h, s, race) => {
      const o = race.randomOther(h, (o2, os) => os.position < s.position - 0.03);
      s.position = race.state[o.id].position;
      race.fx('rising', h, { emoji: '❤️' });
      race.addMod(h, { mul: 0.9, dur: 2.5, badge: '😍' });
      return { text: `${h.name} falls in love with ${o.name} and drops back to flirt`, other: o };
    },
    drink: [sip(1), dare('compliment the player on your left', 'other')],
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
    drink: [sip(1), dare('do your best zombie impression', 'random')],
  },
  {
    id: 'ufo', icon: '🛸', weight: 1.5, once: true, big: true,
    when: (h, s) => s.position > 0.2 && s.position < 0.8,
    apply: (h, s, race) => {
      freeze(race, h, 3, '😱', 'float', () => {
        const forward = race.rng() < 0.5;
        s.position = clampPos(s.position + (forward ? 0.1 : -0.1));
        race.pop(h, '✨');
        comic(race, h, forward ? 'BEAMED AHEAD!' : 'BEAMED BACK!', '#7dffb0');
      });
      return `${h.name} is ABDUCTED BY ALIENS! Where will it land?`;
    },
    drink: sip(1, 'everyone'),
  },
  {
    id: 'lightning', icon: '⚡', weight: 2,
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
    apply: (h, s, race) => {
      race.pop(h, '💨');
      comic(race, h, 'WHOOSH!', '#ff9d00');
      race.addMod(h, { mul: 3, dur: 2, badge: '🚀', pose: 'tiltup' });
      return `${h.name} straps on a ROCKET!`;
    },
    drink: hand(2),
  },
  {
    id: 'bee', icon: '🐝', weight: 4,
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
    id: 'sneeze', icon: '🤧', weight: 3,
    apply: (h, s, race) => {
      s.position = clampPos(s.position + 0.03);
      race.pop(h, '💨');
      comic(race, h, 'ACHOO!', '#8fc7ff');
      return `${h.name} sneezes so hard it shoots forward`;
    },
    drink: [hand(1), dare('everyone say "bless you"! Last one drinks 1', 'everyone')],
  },
  {
    id: 'wormhole', icon: '🌀', weight: 2,
    apply: (h, s, race) => {
      const delta = race.rng() * 0.2 - 0.08;
      s.position = clampPos(s.position + delta);
      race.fx('vortex', h);
      comic(race, h, 'BLOOP!', '#c38bff');
      return delta > 0
        ? { text: `${h.name} falls into a wormhole and pops out AHEAD!`, drink: hand(2) }
        : { text: `${h.name} falls into a wormhole and pops out BEHIND!`, drink: sip(2) };
    },
  },
  {
    id: 'swap', icon: '🔀', weight: 3,
    when: (h, s, race) => !!race.randomOther(h),
    apply: (h, s, race) => {
      const o = race.randomOther(h);
      const os = race.state[o.id];
      [s.position, os.position] = [os.position, s.position];
      race.fx('arc', h, { emoji: '✨', other: o });
      race.fx('arc', o, { emoji: '✨', other: h });
      comic(race, h, 'SWAP!', '#c38bff');
      const gained = s.position > os.position;
      return {
        text: `${h.name} and ${o.name} swap places by dark magic!`,
        other: o,
        drink: gained ? [hand(1), sip(1, 'other')] : [sip(1), hand(1, 'other')],
      };
    },
  },
  {
    id: 'hitchhike', icon: '🛞', weight: 1.5,
    when: (h, s, race) => !!race.randomOther(h, (o, os) => os.position > s.position + 0.05),
    apply: (h, s, race) => {
      const o = race.randomOther(h, (o2, os) => os.position > s.position + 0.05);
      race.fx('arc', h, { emoji: '🤸', other: o });
      s.position = race.state[o.id].position;
      comic(race, h, 'HOP!', '#3ddc84');
      return { text: `${h.name}'s jockey hitches a ride on ${o.name}!`, other: o };
    },
    drink: [hand(1), sip(1, 'other')],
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
    apply: (h, s, race) => {
      race.fx('streaker');
      for (const a of race.active()) freeze(race, a, 1.6, '😳');
      return 'A STREAKER runs across the track! Every horse stops to stare';
    },
    drink: sip(1, 'everyone'),
  },
  {
    id: 'earthquake', icon: '🌋', target: 'global', weight: 1.5, once: true, big: true,
    apply: (h, s, race) => {
      race.fx('quake');
      race.shake(1.5);
      for (const a of race.active()) {
        const st = race.state[a.id];
        st.position = clampPos(st.position + (race.rng() - 0.5) * 0.06);
        race.addMod(a, { mul: 0.5, dur: 1.5, pose: 'shake' });
      }
      return 'EARTHQUAKE! The whole field gets shuffled';
    },
    drink: dare('everyone switch seats. Last one seated drinks 2', 'everyone'),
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
    drink: dare('everyone do a slow-motion cheers', 'everyone'),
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
      return 'The KISS CAM lands on two players!';
    },
    drink: dare('kiss (a cheek works) or both drink 2', 'random2'),
  },
  {
    id: 'neigh', icon: '🐴', target: 'global', weight: 2, once: true,
    apply: (h, s, race) => {
      race.fx('jumbotron', null, { icon: '🐴', text: 'NEIGH-OFF!' });
      return 'The commentator demands a NEIGH-OFF';
    },
    drink: dare('everyone neigh like a horse! Last one drinks 2', 'everyone'),
  },
  {
    id: 'hydrate', icon: '💧', target: 'global', weight: 1, once: true,
    apply: (h, s, race) => {
      race.fx('jumbotron', null, { icon: '💧', text: 'HYDRATE!' });
      return 'Stewards order a hydration break';
    },
    drink: dare('everyone drink a glass of water. Seriously.', 'everyone'),
  },
  {
    id: 'mexicanwave', icon: '🙌', target: 'global', weight: 1.5, once: true,
    apply: (h, s, race) => {
      race.fx('jumbotron', null, { icon: '🙌', text: 'DO THE WAVE!' });
      race.fx('wave');
      return 'The crowd starts a Mexican wave!';
    },
    drink: dare('do the wave around the table. Whoever messes it up drinks 2', 'everyone'),
  },
];
