// Clue Helper checks. Run with: npm test, or node tests/deduce.test.js
// The odds are checked against a plain search written here from scratch: list every way
// the cards could lie, and count where each one ends up.
"use strict";
const { check, eq, section, done } = require("./check.js").suite();
const D = require("../deduce.js");
const Random = require("playset/utils").random;

const card = (name) => D.NAMES.indexOf(name);
const cards = (text) => text.split(", ").map(card);
const close = (a, b) => Math.abs(a - b) < 1e-9;

/** Deal a game: who holds each card (the envelope is the last place), and your view of it. */
function start(n, rng) {
  const sizes = D.deal(n);
  const envelope = [0, 1, 2].map((k) => Random.pick(D.cardsOf(k), rng));
  const rest = Random.shuffle([...Array(D.CARDS).keys()].filter((c) => !envelope.includes(c)), rng);
  const holder = Array(D.CARDS).fill(n);
  let i = 0;
  sizes.forEach((s, p) => { for (let k = 0; k < s; k++) holder[rest[i++]] = p; });
  return { holder, envelope, game: { sizes, mine: rest.slice(0, sizes[0]), log: [] } };
}

/** What happens when someone makes a suggestion. */
const ask = ({ holder, game }, by, three, rng) => D.respond(holder, game.sizes.length, by, three, rng);
const anyThree = (rng) => [0, 1, 2].map((k) => Random.pick(D.cardsOf(k), rng));

/** Does a full deal agree with everything in the log? */
function agrees(places, { sizes, mine, log }) {
  const n = sizes.length;
  return sizes.every((s, p) => places.filter((x) => x === p).length === s) &&
    [0, 1, 2].every((k) => D.cardsOf(k).filter((c) => places[c] === n).length === 1) &&
    mine.every((c) => places[c] === 0) &&
    log.every((e) => {
      for (let k = 1; k < n; k++) {
        const p = (e.by + k) % n;
        if (p === e.shower) return e.shown >= 0 ? places[e.shown] === p : e.cards.some((c) => places[c] === p);
        if (e.cards.some((c) => places[c] === p)) return false;
      }
      return e.shower < 0;
    });
}

/** Every deal that agrees, the plain way, or null past `most` of them. */
function brute(game, most) {
  const n = game.sizes.length, places = Array(D.CARDS).fill(-1), left = [...game.sizes], out = [];
  const could = places.map((_, c) => Array.from({ length: n + 1 }, (_, p) => p).filter((p) =>
    (p === 0) === game.mine.includes(c) &&
    !game.log.some((e) => e.cards.includes(c) && p < n && D.passed(e, n).includes(p)) &&
    !game.log.some((e) => e.shown === c && p !== e.shower)));
  const order = [...places.keys()].sort((a, b) => could[a].length - could[b].length);
  const inside = [0, 0, 0];
  let steps = 0;
  (function put(i) {
    if (out.length > most || ++steps > 3e6) return;
    if (i === order.length) { if (agrees(places, game)) out.push([...places]); return; }
    const c = order[i], k = D.kindOf(c);
    for (const p of could[c]) {
      if (p === n ? inside[k] : !left[p]) continue;
      if (p === n) inside[k]++; else left[p]--;
      places[c] = p;
      put(i + 1);
      if (p === n) inside[k]--; else left[p]++;
    }
    places[c] = -1;
  })(0);
  return out.length > most || steps > 3e6 ? null : out;
}

section("the cards", () => {
  eq("six suspects, six weapons, nine rooms", [0, 1, 2].map((k) => D.cardsOf(k).length), [6, 6, 9]);
  eq("the deal", [2, 3, 4, 5, 6].map(D.deal), [[9, 9], [6, 6, 6], [5, 5, 4, 4], [4, 4, 4, 3, 3], [3, 3, 3, 3, 3, 3]]);
  eq("who a suggestion passed by", [D.passed({ by: 1, shower: 0 }, 4), D.passed({ by: 1, shower: 2 }, 4), D.passed({ by: 3, shower: -1 }, 4)], [[2, 3], [], [0, 1, 2]]);
});

section("one fact at a time", () => {
  const base = { sizes: [6, 6, 6], mine: cards("Green, Mustard, Rope, Wrench, Hall, Study"), log: [] };
  const n = 3, at = (d, name) => d.odds[card(name)];
  const d = D.deduce(base);
  check("before anything, your cards are yours", at(d, "Green")[0] === 1 && at(d, "Green")[n] === 0);
  check("and the rest are even", close(at(d, "Plum")[n], 1 / 4) && close(at(d, "Dagger")[n], 1 / 4) && close(at(d, "Library")[n], 1 / 7) && close(at(d, "Plum")[1], 3 / 8));
  const seen = D.deduce({ ...base, log: [{ by: 0, cards: cards("Plum, Dagger, Library"), shower: 2, shown: card("Dagger") }] });
  check("a card you see is theirs", D.certain(at(seen, "Dagger")[2]));
  check("and whoever was passed has none of them", [..."Plum, Library".split(", ")].every((c) => at(seen, c)[1] === 0));
  const none = D.deduce({ ...base, log: [{ by: 0, cards: cards("Plum, Dagger, Library"), shower: -1, shown: -1 }] });
  check("nobody shows and none are yours: that's the answer", none.sure && none.answer.map((a) => a.card).join() === cards("Plum, Dagger, Library").join());
  const one = D.deduce({ ...base, log: [{ by: 1, cards: cards("Plum, Rope, Hall"), shower: 2, shown: -1 }] });
  check("two of the three are yours, so they showed the other", D.certain(at(one, "Plum")[2]));
  const chain = D.deduce({ ...base, log: [
    { by: 1, cards: cards("Plum, Dagger, Hall"), shower: 2, shown: -1 },
    { by: 0, cards: cards("Plum, Rope, Study"), shower: 1, shown: card("Plum") },
  ] });
  check("a later card settles an earlier suggestion", D.certain(at(chain, "Dagger")[2]));
});

section("a log that can't be true", () => {
  const base = { sizes: [6, 6, 6], mine: cards("Green, Mustard, Rope, Wrench, Hall, Study") };
  const good = { by: 0, cards: cards("Plum, Dagger, Library"), shower: 2, shown: card("Plum") };
  eq("the entry to look at is pointed out", D.deduce({ ...base, log: [good, { by: 0, cards: cards("Plum, Rope, Hall"), shower: 1, shown: card("Plum") }, good] }).error, 1);
  eq("you didn't show a card you had", D.deduce({ ...base, log: [good, good, { by: 2, cards: cards("Green, Dagger, Library"), shower: 1, shown: -1 }] }).error, 2);
  eq("hands that don't add up", D.deduce({ sizes: [2, 8, 8], mine: base.mine, log: [] }).error, -1);
});

section("the same odds as listing every deal", () => {
  const rng = Random.seeded("clue");
  let tried = 0;
  const wrong = [];
  for (let g = 0; g < 60; g++) {
    const n = 2 + (g % 5), table = start(n, rng);
    for (let t = 0; t < 24; t++) table.game.log.push(ask(table, t % n, anyThree(rng), rng));
    // Only the games far enough along for their deals to be listed.
    const all = brute(table.game, 20000);
    if (!all) continue;
    tried++;
    const got = D.count(table.game);
    if (got.total !== all.length) wrong.push([g, got.total, all.length]);
    for (let c = 0; c < D.CARDS; c++) for (let p = 0; p <= n; p++) {
      if (!close(got.odds[c][p], all.filter((x) => x[c] === p).length / all.length)) wrong.push([g, D.NAMES[c], p]);
    }
    for (let i = 0; i < 20; i++) if (!agrees(got.sample(rng), table.game)) wrong.push([g, "sample"]);
  }
  eq("every card, in every game", wrong.slice(0, 5), []);
  check("in plenty of games", tried >= 25, tried);
});

section("whole games", () => {
  const rng = Random.seeded("whole games");
  const wrong = [];
  let slowest = 0;
  /** Play until you know, with your own suggestions picked by `choose`; the others ask at random. */
  const play = (table, choose) => {
    const n = table.game.sizes.length;
    for (let t = 0; t < 200; t++) {
      const from = Date.now(), d = D.deduce(table.game);
      slowest = Math.max(slowest, Date.now() - from);
      if (d.error !== undefined || table.holder.some((p, c) => D.impossible(d.odds[c][p]))) { wrong.push(table.game.log.length); return t; }
      if (d.sure) { if (d.answer.some((a, k) => a.card !== table.envelope[k])) wrong.push("answer"); return t; }
      table.game.log.push(ask(table, t % n, t % n ? anyThree(rng) : choose(table.game, d), rng));
    }
    return 200;
  };
  let guided = 0, blind = 0;
  for (let g = 0; g < 20; g++) {
    const table = start(2 + (g % 5), rng);
    const again = { ...table, game: { ...table.game, log: [] } };
    guided += play(table, (game, d) => D.advise(game, d, rng, 400)[0].cards);
    blind += play(again, () => anyThree(rng));
  }
  eq("what's really true is never ruled out", wrong, []);
  check("the advice gets there in fewer turns than asking at random", guided < blind * 0.8, [guided, blind]);
  check("each answer takes under a quarter of a second", slowest < 250, `${slowest} ms`);
  console.log(`  turns to solve 20 games: ${guided} with the advice, ${blind} at random; slowest ${slowest} ms`);
});

section("advice", () => {
  const { game } = start(4, Random.seeded("advice"));
  const list = D.advise(game, D.deduce(game), Random.seeded(1));
  eq("one for each room", list.map((a) => a.cards[2]).sort((a, b) => a - b), D.cardsOf(2));
  check("best first", list.every((a, i) => !i || a.gain <= list[i - 1].gain));
});

section("the example game", () => {
  const rng = Random.seeded("example");
  const games = Array.from({ length: 30 }, () => D.example(rng));
  check("a full hand, and nothing that can't be true", games.every((g) => g.mine.length === g.sizes[0] && D.deduce(g).error === undefined));
  eq("it saves as it is", D.normalize(games[0]), games[0]);
});

section("saves", () => {
  const fresh = { names: ["", "", "", ""], sizes: [5, 5, 4, 4], mine: [], log: [] };
  for (const junk of [null, 5, "x", [], { names: 3, sizes: "a", mine: {}, log: 9 }, { names: ["", "", "", ""], sizes: [1, 1, 1, 1], mine: [99, -1, "a"], log: [null, { by: 9 }] }]) eq(`${JSON.stringify(junk)} is a fresh game`, D.normalize(junk), fresh);
  const game = { names: ["", "Ann", "Bo"], sizes: [6, 6, 6], mine: [0, 1], log: [{ by: 0, cards: [2, 7, 13], shower: 1, shown: 7 }] };
  eq("a good one comes back", D.normalize(JSON.parse(JSON.stringify(game))), game);
});

done();
