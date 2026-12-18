// Betting and drinking rules. Edit freely.

const STAKES = [1, 2, 3, 5];   // sip amounts a player can bet
const MAX_PAYOUT = 15;          // cap on sips a winner hands out

const RULES_TEXT = [
  '🏆 Your horse wins: hand out stake × odds (max 15)',
  '🥈 Your horse finishes 2nd or 3rd: you\'re safe',
  '🍺 Anywhere else: drink your stake',
  '🐌 Dead last: drink double your stake',
  '🔥 / 😵 Mid-race events: backers hand out or drink on the spot',
];

function winPayout(horse, stake) {
  return Math.min(MAX_PAYOUT, stake * horseOdds(horse).n);
}

// bet: { horseId, stake }. Returns { kind: 'give'|'safe'|'drink', sips, headline, note }.
function settleBet(bet, finishOrder) {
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
