// Horse roster. Each attribute is 1-10.
//   speed        – top speed on the straight
//   stamina      – how long the horse holds its top speed before tiring
//   acceleration – how quickly it gets up to speed out of the gate
//   luck         – chance of a random burst (and of dodging bad events)
// Add, remove or tweak horses here; everything else reads from this list.
const HORSES = [
  { id: 'thunder',  name: 'Thunder Hooves',    color: '#c0392b', speed: 9, stamina: 4, acceleration: 7, luck: 4, trait: 'Sprinter' },
  { id: 'whiskey',  name: 'Whiskey Business',  color: '#d68910', speed: 7, stamina: 8, acceleration: 5, luck: 6, trait: 'Steady' },
  { id: 'tipsy',    name: 'Tipsy Tornado',     color: '#8e44ad', speed: 6, stamina: 6, acceleration: 6, luck: 9, trait: 'Wildcard' },
  { id: 'hangover', name: 'Hangover Hank',     color: '#7f8c8d', speed: 6, stamina: 9, acceleration: 4, luck: 5, trait: 'Slow starter' },
  { id: 'shotgun',  name: 'Shotgun Sally',     color: '#27ae60', speed: 8, stamina: 4, acceleration: 9, luck: 5, trait: 'Fast out the gate' },
  { id: 'lastcall', name: 'Last Call Larry',   color: '#2471a3', speed: 7, stamina: 7, acceleration: 6, luck: 3, trait: 'Closer' },
  { id: 'chaser',   name: 'Beer Chaser',       color: '#e67e22', speed: 6, stamina: 7, acceleration: 7, luck: 7, trait: 'All-rounder' },
  { id: 'neat',     name: 'Neat & Neighty',    color: '#16a085', speed: 8, stamina: 6, acceleration: 4, luck: 6, trait: 'Late bloomer' },
];

// Overall rating 0-100, shown on the cards.
function horseRating(h) {
  return Math.round(((h.speed * 0.4 + h.stamina * 0.25 + h.acceleration * 0.2 + h.luck * 0.15) / 10) * 100);
}
