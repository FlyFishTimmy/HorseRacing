// Race events. Each tick of the race, every event gets a chance to fire for
// every horse. Add new events by pushing objects into RACE_EVENTS.
//
//   id         – unique key
//   icon       – emoji shown on the pop-up
//   chance     – probability per horse per tick (ticks run ~60/sec, so keep it small)
//   luckScaled – true: lucky horses trigger it more; 'inverse': unlucky ones do
//   when       – optional (horse, state) => bool, extra condition to be eligible
//   apply      – (horse, state, time) => text | null. Mutate state.mods / state.position etc.
//                Return the pop-up message (or null to stay silent).
//   drink      – optional { kind: 'give' | 'drink', sips } for everyone who bet on
//                that horse (or a function (horse, state) returning one).
//
// `state` per horse has: position (0..1), velocity, mods ([{ speedMul, until }]),
// finished, and anything else you want to stash.

const RACE_EVENTS = [
  {
    id: 'burst',
    icon: '🔥',
    chance: 0.0005,
    luckScaled: true,
    when: (h, s) => s.position > 0.2 && s.position < 0.9,
    apply: (h, s, t) => {
      s.mods.push({ speedMul: 1.6, until: t + 1.2 });
      return `${h.name} finds another gear!`;
    },
    drink: { kind: 'give', sips: 1 },
  },
  {
    id: 'stumble',
    icon: '😵',
    chance: 0.0003,
    luckScaled: 'inverse',
    when: (h, s) => s.position > 0.1,
    apply: (h, s, t) => {
      s.mods.push({ speedMul: 0.3, until: t + 1.0 });
      return `${h.name} stumbles!`;
    },
    drink: { kind: 'drink', sips: 1 },
  },
];
