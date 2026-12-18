# Derby Drinks 🏇🍺

A horse racing drinking game. Open `index.html` in a browser, no build step needed.

1. **Lobby:** add the players.
2. **Betting:** each player in turn picks a horse and a stake (1, 2, 3 or 5 sips) and locks it in.
3. **Race:** watch it live. Pop-ups tell backers to drink or hand out sips when events hit their horse.
4. **Results:** podium, payouts per player and a running session tally. Then on to the next race.

Shortcuts for testing: `index.html?demo` skips to betting with three players already in;
`index.html?demo=race` goes straight to a race.

## Project layout

| File | What it holds |
| --- | --- |
| `js/horses.js` | The horse roster and stats (speed, stamina, acceleration, luck) |
| `js/events.js` | Random in-race events (`RACE_EVENTS`). Add new ones here |
| `js/rules.js` | Stakes, payouts and bet settlement (`settleBet`), house rules text |
| `js/race.js` | Race simulation, no DOM code |
| `js/odds.js` | Odds, worked out by simulating 400 seeded races |
| `js/render.js` | Canvas track: camera, crowd, dust, horses |
| `js/main.js` | Game flow and screens: lobby, betting, race HUD, results |
| `styles.css` | Styles |
