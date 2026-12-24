# Clue Helper

A detective's notebook for Clue (Cluedo) that does the deducing: log each suggestion, and it works out who must hold what, the odds for every card, and what to ask next.

1. Go here: https://bracketdash.github.io/clue/
2. Under **Players and your cards**, choose how many are playing, add names if you like (in the order they sit, starting on your left) and tap the cards you were dealt. Tap **Start**.
3. After each suggestion at the table, tap the suspect, the weapon and the room, then who showed a card. That's four taps: whose turn it is moves on by itself, and you can change it. If you saw the card, or showed one and had a choice, tap which one it was.
4. See the likeliest answer, and a table of who has what: a tick is certain, a dot is ruled out, and the numbers are chances in 100.
5. When it's your turn to ask, **What to ask next** lists the best suggestion for each room, most useful first. Tap one, then tap who showed a card. To see it early, tap **You** under **Who's asking**.

When the log can't be true, it points to the first suggestion that doesn't fit, so you can take it out. Everything logged is under **Suggestions so far**, folded away on a phone. **Undo** takes back any change, and the game is saved in your browser. The **example game** link makes up a game a few turns in.

The names are from the North American game. In newer sets Orchid takes White's place, so use White for that card. When the cards don't divide evenly, tap a number of cards to change who got the extra ones.

## How it works

Three kinds of fact come from a suggestion. Anyone who passed has none of the three cards. A card you see belongs to whoever showed it. And when someone shows a card to somebody else, they have at least one of the three.

Every way of dealing the cards that fits all of those is as likely as any other, so the odds for a card are the share of deals that have it in each place. There can be billions of deals, so they aren't listed. The helper goes through the cards one at a time, and all that matters for the rest is how many cards each player still needs, which kinds are in the envelope already, and which "at least one of these" facts are still waiting for a card. Deals that agree on those are counted together. The odds are exact, and take a few thousandths of a second.

For the advice, it deals out 1,500 of those possibilities at random. For each suggestion it sees who would show what in every one, and measures how much less there'd be left to guess about the envelope (its entropy). In a test of 20 made-up games, following the advice solved them in about half as many turns as asking at random.

It goes only by what's been shown, not by why people ask what they do, and it doesn't know which rooms you can reach.

## Built with

[Playset](https://bracketdash.github.io/playset/) draws the page: its stylesheet, the help window and the light / dark / system switch. Its utils plugin saves the game with its undo history. All of it loads from jsDelivr, so the folder is just the page, `app.js` (the page's code), `deduce.js` (the deductions, odds and advice) and `styles.css`. Open `index.html` straight from disk, or see it live.

Tests: `npm install`, then `npm test`. `tests/deduce.test.js` checks each kind of fact, logs that can't be true, that the odds match a plain search that lists every deal, that whole made-up games never rule out what's really there, that the advice beats asking at random, and old saves. `tests/page.test.js` checks that `index.html` asks for the newest copy of each file. Run `npm run stamp` after changing one, so nobody's browser mixes the new page with an old file it had saved.
