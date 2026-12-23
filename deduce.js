/* Clue Helper: the deductions. Works as a plain <script> (window.ClueDeduce) and in Node.

   Cards are numbers: 0 to 5 are the suspects, 6 to 11 the weapons and 12 to 20 the rooms.
   One of each kind is in the envelope and the rest are dealt out.

   A game is { sizes, mine, log }. Players are numbers in the order they sit, and you are 0:
   `sizes` is how many cards each holds, and `mine` your own cards. Each entry in `log` is a
   suggestion, { by, cards: [suspect, weapon, room], shower, shown }: who made it, who showed
   a card (-1 for nobody), and the card if you saw it (-1 if not). */
(function (root) {
  "use strict";

  const KINDS = ["suspect", "weapon", "room"];
  const NAMES = [
    "Green", "Mustard", "Peacock", "Plum", "Scarlet", "White",
    "Candlestick", "Dagger", "Lead Pipe", "Revolver", "Rope", "Wrench",
    "Ballroom", "Billiard Room", "Conservatory", "Dining Room", "Hall", "Kitchen", "Library", "Lounge", "Study",
  ];
  const CARDS = NAMES.length;
  const FIRST = [0, 6, 12, CARDS]; // where each kind starts
  const kindOf = (card) => (card < 6 ? 0 : card < 12 ? 1 : 2);
  const cardsOf = (kind) => Array.from({ length: FIRST[kind + 1] - FIRST[kind] }, (_, i) => FIRST[kind] + i);

  /** How the 18 cards usually fall: evenly, with any extra going to the first players. */
  const deal = (players) => Array.from({ length: players }, (_, i) => Math.floor(18 / players) + (i < 18 % players ? 1 : 0));

  /** The players a suggestion passed by: those after the one who made it, up to whoever showed a card. */
  function passed({ by, shower }, players) {
    const out = [];
    for (let k = 1; k < players; k++) {
      const p = (by + k) % players;
      if (p === shower) break;
      out.push(p);
    }
    return out;
  }

  /**
   * What the game says outright: `where`, a bit for each place a card could be (players, then
   * the envelope), and `either`, the [player, cards] of which that player has at least one.
   * null if it can't all be true.
   */
  function facts({ sizes, mine, log }) {
    const n = sizes.length, ENVELOPE = 1 << n;
    const where = new Array(CARDS).fill((ENVELOPE << 1) - 1);
    where.forEach((_, c) => { where[c] = mine.includes(c) ? 1 : where[c] & ~1; });
    let either = [];
    for (const entry of log) {
      for (const p of passed(entry, n)) for (const c of entry.cards) where[c] &= ~(1 << p);
      if (entry.shower < 0) continue;
      if (entry.shown >= 0) where[entry.shown] &= 1 << entry.shower;
      else either.push([entry.shower, entry.cards]);
    }
    // One fact can settle another, so go round until nothing changes.
    for (let changed = true; changed;) {
      changed = false;
      const next = [];
      for (const [p, cards] of either) {
        const could = cards.filter((c) => where[c] >> p & 1);
        if (!could.length) return null;
        if (could.some((c) => where[c] === 1 << p)) continue; // they have one for sure
        if (could.length === 1) { where[could[0]] = 1 << p; changed = true; } else next.push([p, could]);
      }
      either = next;
    }
    if (where.some((w) => !w)) return null;
    // Knowing "one of these two" makes "one of these three" no news.
    either = either.filter(([p, cards], i) => !either.some(([q, few], j) => p === q && i !== j &&
      few.every((c) => cards.includes(c)) && (few.length < cards.length || j < i)));
    return { where, either };
  }

  /* ---------- counting ----------
     Every way the cards could lie is as likely as any other, so the odds come from counting
     them. There can be billions, but they needn't be listed: going through the cards one at a
     time, all that matters for the rest is how many cards each player still needs, which
     kinds are in the envelope, and which "one of these" facts still wait for a card. */

  /**
   * Count the ways: { total, odds, sample }, or null if there are none. odds[card][place] is
   * the chance of a card being there (the envelope is the last place), and sample(rng) picks
   * one of the ways at random, as each card's place.
   */
  function count(game) {
    const known = facts(game);
    if (!known) return null;
    const { sizes } = game, n = sizes.length;
    const { where, either } = known;

    // Take the cards that share facts together, so few facts are waiting at once.
    const order = [], waiting = new Set(), left = new Set(where.map((_, c) => c));
    const inFact = where.map((_, c) => either.map((e, i) => (e[1].includes(c) ? i : -1)).filter((i) => i >= 0));
    while (left.size) {
      let best = -1, bestCost = Infinity;
      for (const c of left) {
        const opens = inFact[c].filter((i) => !waiting.has(i)).length;
        const closes = inFact[c].filter((i) => either[i][1].every((x) => x === c || !left.has(x))).length;
        const cost = inFact[c].length ? (opens - closes) * 100 - inFact[c].length : where[c] & (where[c] - 1) ? 500 : -1000;
        if (cost < bestCost) { bestCost = cost; best = c; }
      }
      order.push(best);
      left.delete(best);
      for (const i of inFact[best]) if (either[i][1].some((x) => left.has(x))) waiting.add(i); else waiting.delete(i);
    }

    // A place in the count, as one number: cards each player still needs, a bit for each kind
    // not in the envelope yet, then a bit for each waiting fact that's been met.
    const worth = [];
    let unit = 1;
    for (const s of sizes) { worth.push(unit); unit *= s + 1; }
    const kindUnit = KINDS.map((_, k) => unit * 2 ** k);
    unit *= 8;
    const start = sizes.reduce((s, size, p) => s + size * worth[p], 0) + kindUnit[0] + kindUnit[1] + kindUnit[2];

    const free = [], slot = new Map();
    let slots = 0;
    const steps = order.map((card, at) => {
      const opens = [], closes = [];
      for (const i of inFact[card]) {
        if (!slot.has(i)) { slot.set(i, free.length ? free.pop() : slots++); opens.push(i); }
        if (!either[i][1].some((c) => order.indexOf(c) > at)) closes.push(i);
      }
      const step = { card, bits: inFact[card].map((i) => [either[i][0], unit * 2 ** slot.get(i), closes.includes(i)]) };
      for (const i of closes) free.push(slot.get(i));
      return step;
    });

    /** Where a card can go from one place in the count, as [place, next key]. */
    function ways(key, { card, bits }) {
      const out = [];
      for (let p = 0; p <= n; p++) {
        if (!(where[card] >> p & 1)) continue;
        let next = key;
        if (p === n) {
          const k = kindUnit[kindOf(card)];
          if (Math.floor(key / k) % 2 === 0) continue;
          next -= k;
        } else {
          if (Math.floor(key / worth[p]) % (sizes[p] + 1) === 0) continue;
          next -= worth[p];
        }
        let fine = true;
        for (const [who, bit, last] of bits) {
          const met = Math.floor(key / bit) % 2 === 1;
          if (last) {
            if (!met && who !== p) { fine = false; break; }
            if (met) next -= bit;
          } else if (who === p && !met) next += bit;
        }
        if (fine) out.push([p, next]);
      }
      return out;
    }

    const layers = [new Map([[start, 1]])];
    for (const step of steps) {
      const next = new Map();
      for (const [key, times] of layers[layers.length - 1]) for (const [, to] of ways(key, step)) next.set(to, (next.get(to) || 0) + times);
      layers.push(next);
    }
    const total = layers[CARDS].get(0) || 0;
    if (!total) return null;

    // Back again, counting the ways to finish from each place.
    const finish = [];
    finish[CARDS] = new Map([[0, 1]]);
    const odds = where.map(() => new Array(n + 1).fill(0));
    for (let i = CARDS - 1; i >= 0; i--) {
      finish[i] = new Map();
      for (const [key, times] of layers[i]) {
        let sum = 0;
        for (const [p, to] of ways(key, steps[i])) {
          const on = finish[i + 1].get(to);
          if (!on) continue;
          sum += on;
          odds[steps[i].card][p] += times * on / total;
        }
        if (sum) finish[i].set(key, sum);
      }
    }

    function sample(rng = Math.random) {
      const places = new Array(CARDS);
      let key = start;
      steps.forEach((step, i) => {
        let pick = rng() * finish[i].get(key), chosen = null;
        for (const [p, to] of ways(key, step)) {
          const on = finish[i + 1].get(to) || 0;
          if (!on) continue;
          chosen = [p, to];
          if ((pick -= on) < 0) break;
        }
        [places[step.card], key] = chosen;
      });
      return places;
    }
    return { total, odds, sample };
  }

  /**
   * Everything the game says so far: { odds, answer, sure, sample } where `answer` is the
   * likeliest card of each kind, as { card, chance }, and `sure` is true once all three are
   * certain. If the log can't be true, { error: i }, the first entry that can't fit with the
   * ones before it (-1 if your cards and the hand sizes don't add up).
   */
  function deduce(game) {
    const found = count(game);
    if (!found) {
      let i = 0;
      while (i < game.log.length && count({ ...game, log: game.log.slice(0, i) })) i++;
      return { error: i - 1 };
    }
    const n = game.sizes.length;
    const answer = KINDS.map((_, k) => cardsOf(k).map((card) => ({ card, chance: found.odds[card][n] })).reduce((a, b) => (b.chance > a.chance ? b : a)));
    return { odds: found.odds, answer, sure: answer.every((a) => certain(a.chance)), sample: found.sample };
  }

  // The odds are sums of fractions, so allow for rounding.
  const certain = (chance) => chance > 1 - 1e-9;
  const impossible = (chance) => chance < 1e-9;

  /**
   * What to suggest next: for each room, the suspect and weapon that should narrow the
   * envelope down most, best room first, as { cards, gain }. It deals out many ways the cards
   * could lie, sees who would show what, and measures how much less there'd be left to guess.
   */
  function advise(game, found, rng = Math.random, deals = 1500) {
    const n = game.sizes.length;
    const samples = Array.from({ length: deals }, () => found.sample(rng));
    const envelopes = samples.map((places) => KINDS.map((_, k) => cardsOf(k).find((c) => places[c] === n) - FIRST[k]));
    const luck = samples.map(() => rng()); // which card they show, if they have a choice
    const log2 = (x) => (x > 0 ? x * Math.log2(x) : 0);
    // How unsure a group of deals leaves the envelope: the number of deals times the entropy.
    const doubt = (tally, size) => {
      let sum = 3 * log2(size), different = 0;
      for (const t of tally) if (t) { sum -= log2(t); different++; }
      return sum + (different - 3) / 2 / Math.LN2; // a small group always looks surer than it is
    };
    const all = new Uint16Array(CARDS);
    for (const e of envelopes) e.forEach((x, k) => all[FIRST[k] + x]++);
    const before = doubt(all, deals);
    const best = [];
    const tallies = Array.from({ length: n * 3 + 1 }, () => new Uint16Array(CARDS));
    const sizes = new Uint16Array(n * 3 + 1);
    for (const room of cardsOf(2)) {
      let top = null;
      for (const suspect of cardsOf(0)) for (const weapon of cardsOf(1)) {
        const cards = [suspect, weapon, room];
        for (const t of tallies) t.fill(0);
        sizes.fill(0);
        samples.forEach((places, i) => {
          let result = 0; // nobody
          for (let p = 1; p < n; p++) {
            const has = [0, 1, 2].filter((k) => places[cards[k]] === p);
            if (has.length) { result = p * 3 + has[Math.floor(luck[i] * has.length)] - 2; break; }
          }
          sizes[result]++;
          for (let k = 0; k < 3; k++) tallies[result][FIRST[k] + envelopes[i][k]]++;
        });
        let after = 0;
        tallies.forEach((t, r) => { if (sizes[r]) after += doubt(t, sizes[r]); });
        const gain = Math.max(0, (before - after) / deals);
        if (!top || gain > top.gain) top = { cards, gain };
      }
      best.push(top);
    }
    return best.sort((a, b) => b.gain - a.gain);
  }

  /** What happens in a game where holder[card] is who has each card: who shows one, and which if you'd see it. */
  function respond(holder, players, by, cards, rng = Math.random) {
    for (let k = 1; k < players; k++) {
      const p = (by + k) % players, has = cards.filter((c) => holder[c] === p);
      if (has.length) return { by, cards, shower: p, shown: by === 0 || p === 0 ? has[Math.floor(rng() * has.length)] : -1 };
    }
    return { by, cards, shower: -1, shown: -1 };
  }

  /** A made-up game, a few turns in, to see how the page works. */
  function example(rng = Math.random) {
    const names = ["", "Ann", "Ben", "Cara"], sizes = deal(4);
    const pick = (list) => list[Math.floor(rng() * list.length)];
    const holder = new Array(CARDS).fill(4);
    let left = holder.map((_, c) => c);
    for (const k of [0, 1, 2]) { const hidden = pick(cardsOf(k)); left = left.filter((c) => c !== hidden); }
    sizes.forEach((size, p) => { for (let i = 0; i < size; i++) holder[left.splice(Math.floor(rng() * left.length), 1)[0]] = p; });
    const log = [];
    for (let t = 0; t < 10; t++) log.push(respond(holder, 4, t % 4, [0, 1, 2].map((k) => pick(cardsOf(k))), rng));
    return { names, sizes, mine: cardsOf(0).concat(cardsOf(1), cardsOf(2)).filter((c) => holder[c] === 0), log };
  }

  /** A saved game, or a fresh one: { names, sizes, mine, log }, whatever comes in. */
  function normalize(s) {
    const list = (x) => (Array.isArray(x) ? x : []);
    const whole = (x, from, to) => Number.isInteger(x) && x >= from && x <= to;
    s = s && typeof s === "object" ? s : {};
    const n = whole(list(s.names).length, 2, 6) ? s.names.length : 4;
    const names = Array.from({ length: n }, (_, i) => (typeof list(s.names)[i] === "string" ? s.names[i].slice(0, 12) : ""));
    const good = list(s.sizes).length === n && s.sizes.every((x) => whole(x, 0, 18)) && s.sizes.reduce((a, b) => a + b, 0) === 18;
    const sizes = good ? s.sizes.slice() : deal(n);
    const mine = [...new Set(list(s.mine).filter((c) => whole(c, 0, CARDS - 1)))].sort((a, b) => a - b).slice(0, sizes[0]);
    const log = list(s.log).filter((e) => e && whole(e.by, 0, n - 1) && whole(e.shower, -1, n - 1) && e.shower !== e.by &&
      list(e.cards).length === 3 && e.cards.every((c, k) => whole(c, FIRST[k], FIRST[k + 1] - 1)) && (e.shown === -1 || (e.shower >= 0 && e.cards.includes(e.shown))))
      .map(({ by, cards, shower, shown }) => ({ by, cards: cards.slice(), shower, shown }));
    return { names, sizes, mine, log };
  }

  const api = { KINDS, NAMES, CARDS, FIRST, kindOf, cardsOf, deal, passed, facts, count, deduce, advise, certain, impossible, respond, example, normalize };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ClueDeduce = api;
})(typeof window !== "undefined" ? window : this);
