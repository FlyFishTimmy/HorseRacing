# Derby Drinks 🏇🍺

A horse racing drinking game. Open `index.html` in a browser, no build step needed.

1. **Lobby:** add the players.
2. **Betting:** each player in turn picks a horse and a stake (1, 2, 3 or 5 sips) and locks it in.
3. **Race:** paddock news first (doping tests, drunk jockeys…), then the race itself. Chaos events
   (snipers, meteors, dragons, tornadoes, a slot machine and about 70 more) tell players to drink or hand out
   sips on the spot. Some hand the backers a power (spider webs, a frog wand, bananas…) and pause
   the race while they pick which horses to hit.
4. **Results:** podium, payouts per player and a running session tally. Then on to the next race.

**Phones (optional):** press **📱 Let phones join** in the lobby. The big screen shows a QR code and a 4-letter
room code; players scan it (or open `phone.html` and type the code) and join with their name. Phone players bet
on their phones at the same time, get a buzzing **DRINK / HAND OUT** screen when an event hits them, follow the
race on a mini track, pick power targets (only the horse's backers get the picker), see their results and make
their Grand Prix ceremony choices. Players added on the laptop still bet on the laptop, so you can mix both, or
ignore phones completely. A phone that drops (screen lock, bad Wi-Fi) reconnects as the same player.
Phones need the game to be online (see below); a page opened from a `file://` link can't be reached by them.

**Chaos level:** the lobby slider (0-10, saved between visits) sets how often events happen: 0 is a straight
race, 7 is the classic default, 10 is total chaos. Odds are recalculated for the level. Tune each level in
`CHAOS_LEVELS` in `js/events.js`.

**Christmas track:** snow, candy-cane rails, string lights, wreath markers, a Santa-hat crowd and reindeer
horses (antlers, red noses, Santa-hat jockeys). The lobby gets snow, lights, a Santa hat and a
"Julebord 2027" ribbon. Add `?theme=classic` to the URL for the old look; the track's switch is `TRACK_THEME`
at the top of `js/render.js`, the pages' is the small script at the top of `index.html`.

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

## Reindeer Rocket 🦌🚀 (second game)

A separate phone game at `rocket.html` (linked from the Derby lobby; its phones open `rocket-phone.html`).
Everyone stakes 1-10 sips, the reindeer rocket lifts off and the multiplier climbs until it crashes at a random
point. Tap **CASH OUT** on your phone in time and you hand out stake × (multiplier − 1) sips, rounded; still on
board at the crash and you drink your stake. Results are revealed one by one, from the biggest loser up to the
biggest winner. Players can also be added on the laptop and cash out with the buttons under the screen.
Settings (growth speed, crash odds, stakes, reveal timing) are in `ROCKET` at the top of `js/rocket.js`.
With phones in the game, each round launches by itself once every phone has staked or sat out;
the big screen shows who it is still waiting for (after 20 seconds a "Launch without …" button appears).
Try it without phones with `rocket.html?demo`: two laptop players plus three pretend phone players (🤖)
who stake, sit out and cash out on their own; the Launch button is always there in the demo
(add `&crash=3` for a fixed crash point).

## Bauble Bandits 🎁 (third game)

A separate turn-based phone game at `bauble.html` (phones open `bauble-phone.html`); an original
Christmas "collector" slot. Players take turns: pick a stake (1-5) and SPIN. Four of the crew (Jonatan,
Herman S, Herman O, Noah, Adrian, Simen, Filip, Sander, Victor and Jonas) are let loose on a grid of
baubles, each hunting one colour, stepping (up, down, left, right) to touching baubles of their colour while new ones snow in.
Specials: 🦌 Rudolph (wild, 3 points), ❄️ grid grows, 🎁 doubles a colour, 🧨 cracker blows up the 3×3
around it, 🛷 Santa paints a row in the grabber's colour, 🍪 gingerbread makes a colour worth 1 more,
three 🌟 start the Juleaften bonus (3 free spins, bandits at level 2), 🍺 SKÅL makes everyone drink 1.
Bandits level up every 7 baubles (up to level 3). The first 12 points pay nothing; after that the spinner
hands out (points − 12) × stake ÷ 10 sips (max 20), otherwise they drink their stake. With stake 2 about
half the turns win (typically 3 sips) and a turn has about five special moments. Rules and odds are in
`js/bauble-logic.js`; try it with `bauble.html?demo`.

## Putting it online

The game is static files, so any static host works. The phones connect through PeerJS (a free public
service introduces each phone to the big screen, then they talk directly), so no server of our own is needed.
Both PeerJS and the QR code library load from unpkg.com, so the big screen needs internet for phones.

- **GitHub Pages:** repo **Settings → Pages → Deploy from a branch**, pick the branch and `/ (root)`. Free
  Pages needs a public repo (or a paid GitHub plan for a private one).
- **Netlify Drop** (keeps the repo private): drag the project folder onto https://app.netlify.com/drop.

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
| `js/online.js` | Phone rooms for the host: room codes, PeerJS connections, message types (`Online`) |
| `phone.html`, `js/phone.js`, `phone.css` | The phone controller page |
| `rocket.html`, `js/rocket.js`, `rocket-phone.html`, `js/rocket-phone.js`, `rocket.css` | Reindeer Rocket: big screen, phone, styles |
| `bauble.html`, `js/bauble.js`, `js/bauble-logic.js`, `bauble-phone.html`, `js/bauble-phone.js`, `bauble.css` | Bauble Bandits: big screen, rules, phone, styles |
| `js/main.js` | Game flow and screens: lobby, betting, race HUD, commentary, slow-mo director (`cineFor`), results, what each phone is sent (`phoneState`) |
| `styles.css` | Styles |

## License

All rights reserved, see [LICENSE](LICENSE). The code is public to read, not to reuse. Play responsibly: drink water, know your limits, and never drink and drive.
