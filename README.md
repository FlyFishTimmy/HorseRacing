# Derby Drinks 🏇🍺

A horse racing drinking game. Open `index.html` in a browser, no build step needed.

1. **Lobby:** add the players.
2. **Betting:** each player in turn picks a horse and a stake (1, 2, 3 or 5 sips) and locks it in.
3. **Race:** paddock news first (doping tests, drunk jockeys…), then the race itself. Chaos events
   (snipers, meteors, dragons, tornadoes, a slot machine and about 70 more) tell players to drink or hand out
   sips on the spot. Some hand the backers a power (spider webs, a frog wand, bananas…) and pause
   the race while they pick which horses to hit.
4. **Results:** podium, payouts per player and a running session tally. Then on to the next race.

Shortcuts for testing: `index.html?demo` skips to betting with three players already in;
`index.html?demo=race` goes straight to a race. Add `&event=<id>` (e.g. `&event=slots`) to fire that
event about 4 seconds in.

## Project layout

| File | What it holds |
| --- | --- |
| `js/horses.js` | The horse roster and stats (speed, stamina, acceleration, luck) |
| `js/events.js` | All chaos events (`RACE_EVENTS`) and how often they happen (`CHAOS`). The header documents every field and helper |
| `js/rules.js` | Stakes, payouts and bet settlement (`settleBet`), house rules text |
| `js/race.js` | Race simulation, no DOM code. `RACE_PACE` sets race length |
| `js/odds.js` | Odds, worked out by simulating 400 seeded races |
| `js/render.js` | Canvas track: camera (follow + slow-mo zoom), crowd, dust, horses, weather |
| `js/anims.js` | Event animations (`ANIMS`): comic bursts, sniper, eagle, lightning, jumbotron… |
| `js/main.js` | Game flow and screens: lobby, betting, race HUD, commentary, slow-mo director (`cineFor`), results |
| `styles.css` | Styles |
