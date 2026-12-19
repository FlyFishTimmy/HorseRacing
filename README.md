# Derby Drinks 🏇🍺

A horse racing drinking game. Open `index.html` in a browser, no build step needed.

1. **Lobby:** add the players.
2. **Betting:** each player in turn picks a horse and a stake (1, 2, 3 or 5 sips) and locks it in.
3. **Race:** paddock news first (doping tests, drunk jockeys…), then the race itself. Chaos events
   (snipers, meteors, dragons, tornadoes, a slot machine and about 70 more) tell players to drink or hand out
   sips on the spot. Some hand the backers a power (spider webs, a frog wand, bananas…) and pause
   the race while they pick which horses to hit.
4. **Results:** podium, payouts per player and a running session tally. Then on to the next race.

**Commentator:** a race caller reads the action aloud with the browser's built-in speech. The 🔊 button
(bottom right) cycles on / non-stop / big moments only / off; **M** mutes. Lines and voices are in `js/voice.js`,
and events can have their own spoken line (`say` in `js/events.js`).

**Music:** original tunes synthesized in the browser (no audio files): a saloon shuffle in the lobby, a
galloping race theme that speeds up in the final stretch, suspense while players pick, and an anthem for the
Grand Prix final, plus effects for breaking news, the countdown and the winner. It muffles in slow-mo and
dips when the commentator talks. 🎵 (bottom right) turns it off. Songs are written as text in `js/music.js`.

**Grand Prix mode:** a series of races (5 by default; pick 1-20 in the lobby). On top of the sips, each player scores points every race for
where their horse finishes (10-7-5-3-2-1). After the last race comes the ceremony: the champion hands out a
shotgun, second-to-last chooses an akevitt shot or a shotgun, and last place takes the other one.
Points, rounds and prizes are set in `js/rules.js`.

Shortcuts for testing: `index.html?demo` skips to betting with three players already in;
`index.html?demo=race` goes straight to a race,
`?demo=gp` starts a Grand Prix and `?demo=final` jumps to the Grand Prix ceremony. Add `&event=<id>` (e.g. `&event=slots`) to fire that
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
| `js/music.js` | Music and sound effects: songs as text (`SONGS`), synth instruments, `Music.sting()` |
| `js/voice.js` | Commentator: speech queue, priorities, race-call phrasings (`CALLS`) |
| `js/main.js` | Game flow and screens: lobby, betting, race HUD, commentary, slow-mo director (`cineFor`), results |
| `styles.css` | Styles |
