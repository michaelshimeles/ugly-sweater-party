<p align="center"><img src="docs/images/social.jpg" alt="Ugly Sweater Party. Eleven Christmas games. One TV. Everyone's phone." width="820"></p>

<p align="center">Christmas party games for 2 to 24 people.<br>The TV is the board, and everyone's phone is the controller.</p>

<p align="center">
  <a href="#the-games">The games</a> |
  <a href="#start-a-party">Start a party</a> |
  <a href="#put-it-online">Put it online</a> |
  <a href="#make-it-yours">Make it yours</a>
</p>

<p align="center"><img src="docs/images/play.webp" alt="Four games being played on a TV and phones: a reindeer race, a snowball fight, slicing presents and flicking snowballs" width="800"></p>

Open the big screen on a TV or laptop. People scan the code, type a name, and they are in. The phones install nothing, because everything runs in the browser.

Whoever you pick as admin starts the games from their own phone, and plays too. Points add up all night, until somebody wins Christmas.

## The games

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/race.jpg" alt="Reindeer Race on the TV, with a phone that says Santa saw that"><br><b>Reindeer Race</b> (2 or more)<br>Tap left, right, left, right. Freeze when Santa looks up, or you slide back.</td>
<td width="50%" valign="top"><img src="docs/images/snow.jpg" alt="Snowball Fight arena on the TV, with a phone as the controller"><br><b>Snowball Fight</b> (2 or more)<br>Drag to run and hold to throw, both at once. Three hits and you are out, and the storm keeps closing in.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/slice.jpg" alt="Present Slice scores on the TV, with presents being cut on a phone"><br><b>Present Slice</b> (2 or more)<br>Everyone gets the same presents at the same moment. Swipe through them and leave the coal alone.</td>
<td width="50%" valign="top"><img src="docs/images/flick.jpg" alt="Snowball Flick hills on the TV, with a snowball leaving a phone"><br><b>Snowball Flick</b> (2 or more)<br>Flick a snowball off your phone and it lands on the TV. Do not hit Santa.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/duel.jpg" alt="Quick Draw with Santa on the TV and on a phone"><br><b>Quick Draw</b> (2 or more)<br>A knockout tournament. Tap the moment Santa appears, and not at the decoys.</td>
<td width="50%" valign="top"><img src="docs/images/tug.jpg" alt="Tug of War rope on the TV, with a phone that says Perfect"><br><b>Tug of War</b> (4 or more)<br>Two teams, one rope. Pull on the beat. Mashing slows your team down.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/impostor.jpg" alt="Elf Impostor clue order on the TV, with a phone that says You are the impostor"><br><b>Elf Impostor</b> (3 or more)<br>Everyone knows the secret word except one person, who has to bluff.</td>
<td width="50%" valign="top"><img src="docs/images/wordle.jpg" alt="Wordle Race boards on the TV, with guesses on a phone"><br><b>Wordle Race</b> (2 or more)<br>Same word, own board, no clock. The first to solve it gets the most points.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/charades.jpg" alt="Reverse Charades on the TV, with a phone that says Santa stuck in a chimney"><br><b>Reverse Charades</b> (3 or more)<br>One person guesses. Everyone else acts out the word on their phone, together.</td>
<td width="50%" valign="top"><img src="docs/images/sketch.jpg" alt="Six drawings of a penguin DJ on the TV, with one being drawn on a phone"><br><b>Sketch-Off</b> (3 or more)<br>Everyone draws the same prompt. The drawings go up with no names, and you vote.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/trivia.jpg" alt="Christmas Bible Trivia progress on the TV, with a question on a phone"><br><b>Christmas Bible Trivia</b> (2 or more)<br>Ten questions at your own pace. How many wise men were there? It does not say.</td>
<td width="50%" valign="top"><img src="docs/images/lobby.jpg" alt="The lobby with a QR code on the TV, and the list of games on the admin's phone"><br><b>The lobby</b><br>Scan the code to join. The scores and the next game live here.</td>
</tr>
</table>

The names in these pictures are made up. The screens are from real games, played by a script.

## Start a party

You need [Node](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/michaelshimeles/ugly-sweater-party.git
cd ugly-sweater-party
npm ci
npm start
```

On a Mac the big screen opens by itself, and next time you can double-click `Start Party.command` instead. On Windows or Linux, open http://localhost:4477/host.

Phones join through a temporary public link, so they do not need your Wi-Fi. That link comes from `cloudflared` (`brew install cloudflared` on a Mac), and its QR code takes about 15 seconds to appear. Without `cloudflared`, phones have to be on the same Wi-Fi as the computer.

- The game runs on this computer, so plug it in and leave the lid open. Closing the lid pauses the party.
- Press Ctrl+C or close the window to stop. The link changes each time you start, and scores reset.
- If phones cannot load the page, click "Not loading? Use the Wi-Fi code" on the big screen.

## Put it online

Host it and no computer has to stay on. Any host that runs Node and allows WebSockets will do. The start command is `npm start`.

| Variable | What it does |
|---|---|
| `PUBLIC_URL` | The address phones use, such as `https://party.example.com`. Railway fills this in for you. |
| `HOST_KEY` | The password for the big screen. Without it, the server makes a new one each time it starts and prints it in the log. |
| `PORT` | The port to listen on. The default is 4477. |

Phones use the plain address (to enter a room code) or `/play/<CODE>` (direct join link, which is what the QR code uses). The Host Admin site is `/admin?key=` plus your `HOST_KEY`, where you can create new rooms while keeping previous rooms active, copy player-only links, and open each room's big screen at `/host/<CODE>?key=...`.

Each room holds up to 24 seats, and multiple rooms can run at once on the same server. Keep it at one replica, because the rooms live in that server's memory.

On Railway, name the service `party`, set `HOST_KEY`, link this folder to the project, and publish with `npm run deploy`. It waits for every active room to reach the lobby so it does not interrupt a game, then carries all rooms, players, scores and admins over. If a game is still going after 90 seconds, it publishes nothing. Plain `railway up` works too, but brings back whatever rooms were saved last, up to 12 hours old.

## Make it yours

Edit [`content.js`](content.js) and restart. It holds the secret words, Wordle answers, charades, drawing prompts and trivia questions.

## How it works

The server is plain Node with one WebSocket library, and there is no build step. The screens use Preact. The art is drawn as knit stitches on a canvas and the sounds are synthesised, so the game loads no image or audio files.

| File | What is in it |
|---|---|
| `server.js` | Rooms, pages, sockets, QR codes and the public link |
| `game.js` | One party room: players, scores, admin, and the slower games |
| `snow.js`, `duel.js`, `tug.js`, `slice.js`, `flick.js` | One fast game each |
| `public/admin.js` | Host Admin site for creating and managing rooms |
| `public/host.js` | The big screen for a room |
| `public/play.js` | The phones |
| `public/flight.js` | Motion and scoring that the server and both screens share |

## Checks

```sh
npm test        # rules and scoring
npm run e2e     # plays every game in real browsers, and needs Google Chrome
```

The browser checks save screenshots to `.artifacts/`. To run only some of them, name them: `sh test/all.sh "e2e flick" "crowd flick"`.

## Credits

`words5.txt` is the list of guesses Wordle Race accepts. It comes from the MIT-licensed `an-array-of-english-words` package. The fonts are Bowlby One and Familjen Grotesk, both under the SIL Open Font License. The tune is Jingle Bells, from 1857.
