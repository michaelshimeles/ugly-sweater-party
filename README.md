# Ugly Sweater Party

Eleven Christmas games for 2 to 24 people: Reindeer Race, Snowball Fight, Present Slice, Snowball Flick, Quick Draw, Tug of War, Elf Impostor, Wordle Race, Reverse Charades, Sketch-Off and Christmas Bible Trivia. One computer shows the big screen, and everyone plays on their phone.

## Start

Double-click `Start Party.command`, or run `npm start`. The big screen opens in your browser. After about 15 seconds the QR code appears.

The game runs on this computer, so plug it in and leave the lid open. Closing the lid puts it to sleep and pauses the party. Close the window (or press Ctrl+C) to stop. The link changes each time you start, and scores reset.

## If phones cannot load the page

On the big screen, click "Not loading? Use the Wi-Fi code". Phones then need to be on the same Wi-Fi as the computer.

## Online version

It also runs on Railway, so no computer has to stay on. Phones use the plain address, and the big screen uses `/host?key=...` with the `HOST_KEY` variable from the Railway project. Run `npm run deploy` in this folder to publish changes. It waits for the lobby, then carries players, scores and the admin over. Plain `railway up` works too, but brings back whatever party was saved last (up to 12 hours old).

Pick the admin from the menu on the big screen. They keep the job until you change it there. Keep it at one replica, because the party lives in that server's memory.

## Change the questions

Edit `content.js`, then restart. It holds the secret words, Wordle answers, charades, drawing prompts and Bible trivia.

## Checks

- `npm test` checks the rules and scoring.
- `npm run e2e` plays every game in real browsers and saves screenshots to `.artifacts/`. It needs Google Chrome.

`words5.txt` is the list of guesses Wordle Race accepts. It comes from the MIT-licensed `an-array-of-english-words` package.
