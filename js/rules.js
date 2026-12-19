// Betting and drinking rules. Edit freely.

const DEFAULT_STAKE = 1;       // pre-filled stake; players can bet any whole number of sips
const MAX_PAYOUT = 15;          // cap on sips a winner hands out (big bets can still win double their stake)

// Grand Prix: a series of races. Each race, players score points for where the
// horse they backed finishes (index 0 = 1st). DNF, DQ and scratched horses score 0.
const GP_ROUNDS = 5;               // default length; players can pick 1-20 in the lobby
const GP_MIN_ROUNDS = 1, GP_MAX_ROUNDS = 20;
const GP_POINTS = [10, 7, 5, 3, 2, 1, 0, 0];
const GP_PRIZES = {
  winner: '1 shotgun 🍺💥',
  choices: [
    { id: 'akevitt', icon: '🥃', label: 'Akevitt shot', verb: 'takes an AKEVITT SHOT' },
    { id: 'shotgun', icon: '🍺💥', label: 'Shotgun a beer', verb: 'SHOTGUNS a beer' },
  ],
};

const RULES_TEXT = [
  '🏆 Your horse wins: hand out stake × odds (max 15, or double your stake if you bet big)',
  '🥈 Your horse finishes 2nd or 3rd: you\'re safe',
  '🍺 Anywhere else: drink your stake',
  '🐌 Dead last: drink double your stake',
  '💉 Scratched before the start: drink your stake. No refunds!',
  '🚑 Horse never finishes (or gets DQ\'d): drink double your stake',
  '🎲 Chaos events: drink or hand out sips on the spot',
  `🏆 Grand Prix: a set number of races (you choose). Points each race for where your horse finishes (${GP_POINTS.filter(Boolean).join('-')}). ` +
    'Champion hands out a shotgun, second-to-last picks an akevitt shot or a shotgun, last place takes the other',
];

// Grand Prix points for a bet. place: 0-based finishing place, or -1 if the horse never finished.
function gpPoints(place) {
  return place >= 0 ? GP_POINTS[place] || 0 : 0;
}

function winPayout(horse, stake) {
  return Math.min(stake * horseOdds(horse).n, Math.max(MAX_PAYOUT, stake * 2));
}

// bet: { horseId, stake }, state: the horse's race state.
// Returns { kind: 'give'|'safe'|'drink', sips, headline, note }.
function settleBet(bet, finishOrder, state) {
  if (state && state.out) {
    if (state.out.reason === 'scratched') {
      return { kind: 'drink', sips: bet.stake, headline: `Drink ${bet.stake}`, note: `${state.out.note || 'Scratched'}. No refunds!` };
    }
    const sips = bet.stake * 2;
    const note = state.out.reason === 'dq' ? `Disqualified (${state.out.note}). Shameful.` : `${state.out.note || 'Never finished'} 🪦`;
    return { kind: 'drink', sips, headline: `Drink ${sips}`, note };
  }
  const place = finishOrder.findIndex((h) => h.id === bet.horseId);
  const horse = finishOrder[place];
  if (place === 0) {
    const sips = winPayout(horse, bet.stake);
    return { kind: 'give', sips, headline: `Hand out ${sips}`, note: 'Winner winner! 🏆' };
  }
  if (place <= 2) return { kind: 'safe', sips: 0, headline: 'Safe', note: 'Made the podium. Phew.' };
  if (place === finishOrder.length - 1) {
    return { kind: 'drink', sips: bet.stake * 2, headline: `Drink ${bet.stake * 2}`, note: 'Dead last. Double trouble 🐌' };
  }
  return { kind: 'drink', sips: bet.stake, headline: `Drink ${bet.stake}`, note: 'Lost your stake' };
}
