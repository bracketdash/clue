/* Clue Helper: the page. The deductions live in deduce.js. */
(() => {
  "use strict";
  const D = window.ClueDeduce;
  const STORAGE_KEY = "clue";
  const HISTORY_LIMIT = 200;
  const KIND_TITLES = ["Suspect", "Weapon", "Room"];
  const TOP_ASKS = 3;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const name = (card) => D.NAMES[card];

  /* ---------- the game: { names, sizes, mine, log }, saved with an undo history ---------- */

  const saved = Playset.store.read(STORAGE_KEY) || {};
  let state = D.normalize(saved.state);
  let history = Playset.store.history(HISTORY_LIMIT, saved.history, D.normalize);
  let draft = null;    // the suggestion being logged: { by, cards, shower }
  let found = null;    // what the game says so far
  let asks = [];       // what to ask next, best first
  let allRooms = false;
  let pending = 0;     // so answers for a game since changed are never shown

  const players = () => state.names.length;
  const ready = () => state.mine.length === state.sizes[0];
  const who = (p) => (p === 0 ? "You" : state.names[p] || `Player ${p + 1}`);
  const short = (p) => (p === 0 ? "You" : state.names[p] ? state.names[p].slice(0, 3) : `P${p + 1}`);

  /** A blank suggestion, by whoever's turn is next. */
  const nextDraft = () => {
    const last = state.log[state.log.length - 1];
    return { by: last ? (last.by + 1) % players() : 0, cards: [-1, -1, -1], shower: null };
  };

  const save = () => Playset.store.write(STORAGE_KEY, { state, history: history.list }, { shrink: () => history.halve() });

  function change(next) {
    history.push(state);
    state = D.normalize(next);
    draft = nextDraft();
    update();
  }

  /* ---------- rows of chips ----------
     Tab goes to one chip in each row, and the arrow keys to the others. */

  /** Draw a row: each chip is { value, text, on, off, label }. The focus stays on the same chip. */
  function chips(box, list) {
    const had = box.contains(document.activeElement) ? document.activeElement.dataset.value : null;
    box.innerHTML = list.map(({ value, text, on, off, label }) =>
      `<button type="button" class="ps-chip" data-value="${value}" aria-pressed="${!!on}"${off ? " disabled" : ""}${label ? ` aria-label="${esc(label)}"` : ""}>${esc(text)}</button>`).join("");
    const all = [...box.children];
    const free = all.filter((b) => !b.disabled);
    const stop = free.find((b) => b.dataset.value === had) || free.find((b) => b.getAttribute("aria-pressed") === "true") || free[0];
    all.forEach((b) => { b.tabIndex = b === stop ? 0 : -1; });
    if (had !== null && stop) stop.focus({ preventScroll: true });
  }

  document.addEventListener("keydown", (e) => {
    const box = e.target.closest && e.target.closest(".chips");
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!box || !step) return;
    e.preventDefault();
    const free = [...box.children].filter((b) => !b.disabled);
    const to = free[(free.indexOf(e.target) + step + free.length) % free.length];
    free.forEach((b) => { b.tabIndex = b === to ? 0 : -1; });
    to.focus();
  });

  const onChip = (box, fn) => box.addEventListener("click", (e) => {
    const b = e.target.closest(".ps-chip");
    if (b) fn(+b.dataset.value);
  });

  /** A row for each kind of card, in `box`. */
  function cardRows(box, id, fn) {
    box.innerHTML = KIND_TITLES.map((t, k) => `<div class="cards"><h3 id="${id}-${k}-label">${t}</h3><div class="chips" id="${id}-${k}" role="group" aria-labelledby="${id}-${k}-label"></div></div>`).join("");
    KIND_TITLES.forEach((_, k) => onChip($(`${id}-${k}`), fn));
  }

  /* ---------- setting up ---------- */

  function drawSetup() {
    const n = players();
    $("count").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.n === n)));
    const extras = 18 % n > 0;
    $("extra").hidden = !extras;
    $("players").innerHTML = state.names.map((text, p) => {
      const size = `${state.sizes[p]} cards`;
      return `<div class="player">${p ? `<input type="text" data-p="${p}" value="${esc(text)}" placeholder="Player ${p + 1}" aria-label="Name of player ${p + 1}" maxlength="12" autocomplete="off" />` : "<span>You</span>"}` +
        (extras ? `<button type="button" data-p="${p}" aria-label="${esc(who(p))}: ${size}, tap to change">${size}</button>` : `<span class="size">${size}</span>`) + "</div>";
    }).join("");
    $("mine-count").textContent = `(${state.mine.length} of ${state.sizes[0]})`;
    KIND_TITLES.forEach((_, k) => chips($(`mine-${k}`), D.cardsOf(k).map((c) => {
      const on = state.mine.includes(c);
      return { value: c, text: name(c), on, off: ready() && !on };
    })));
    $("start").disabled = !ready();
    $("start").textContent = state.log.length ? "Back to the game" : "Start";
  }

  $("count").innerHTML = [2, 3, 4, 5, 6].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join("");
  $("count").addEventListener("click", (e) => {
    const b = e.target.closest("[data-n]"), n = b && +b.dataset.n;
    if (!n || n === players()) return;
    // The log is about who sat where, so it can't carry over.
    change({ names: Array.from({ length: n }, (_, p) => state.names[p] || ""), sizes: D.deal(n), mine: state.mine, log: [] });
  });

  /** Do this once nothing is being pressed. Tapping something else is what ends typing a name, and a redraw in the middle of that tap would lose it. */
  let pressing = false;
  document.addEventListener("pointerdown", () => { pressing = true; }, true);
  for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => { pressing = false; }, true);
  function afterTap(job) {
    if (!pressing) return void setTimeout(job);
    const done = new AbortController();
    for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => { done.abort(); setTimeout(job); }, { signal: done.signal });
  }

  $("players").addEventListener("change", (e) => {
    const p = +e.target.dataset.p;
    if (!p) return;
    const names = state.names.slice();
    names[p] = e.target.value.trim();
    // A name changes nothing else, so an unfinished suggestion stays.
    const kept = draft;
    history.push(state);
    state = D.normalize({ ...state, names });
    draft = kept;
    save();
    $("undo").disabled = false;
    // Wait for the focus to move on, so drawing the row again doesn't take it away.
    afterTap(() => {
      $("players").querySelectorAll("button").forEach((b) => b.setAttribute("aria-label", `${who(+b.dataset.p)}: ${state.sizes[b.dataset.p]} cards, tap to change`));
      drawNotebook();
      drawResults();
    });
  });

  /** Give someone an extra card, from the last player who has one, or pass theirs on. */
  $("players").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const p = +b.dataset.p, n = players(), low = Math.floor(18 / n), sizes = state.sizes.slice();
    const up = sizes[p] === low;
    let q = -1;
    for (let k = 1; k < n && q < 0; k++) {
      const x = up ? (p - k + n) % n : (p + k) % n;
      if ((sizes[x] > low) === up) q = x;
    }
    [sizes[p], sizes[q]] = [sizes[q], sizes[p]];
    change({ ...state, sizes });
    $("players").querySelector(`button[data-p="${p}"]`).focus();
  });

  cardRows($("mine"), "mine", (c) => change({ ...state, mine: state.mine.includes(c) ? state.mine.filter((x) => x !== c) : [...state.mine, c] }));

  $("start").addEventListener("click", () => {
    $("setup").open = false;
    placeSetup(false);
    $("by").querySelector('[tabindex="0"]').focus();
  });

  /* ---------- logging a suggestion ---------- */

  /** The cards that could have been the one shown, if you got to see it; null if you didn't. */
  function visible({ by, cards, shower }) {
    if (shower === null || shower < 0 || (by && shower)) return null;
    return cards.filter((c) => (shower === 0) === state.mine.includes(c));
  }

  /** Who showed what, in a few words. */
  const reply = (e) => (e.shower < 0 ? "nobody had one" : e.shown < 0 ? `${who(e.shower)} showed a card`
    : e.shower === 0 ? `you showed ${name(e.shown)}` : `${who(e.shower)} showed you ${name(e.shown)}`);

  /** What to ask, by the question it answers: only while it's your turn to ask. */
  function drawAdvice() {
    $("advice").hidden = draft.by !== 0 || !asks.length;
    const list = allRooms ? asks : asks.slice(0, TOP_ASKS);
    const top = asks.length ? asks[0].gain || 1 : 1;
    $("asks").innerHTML = list.map((a, i) => `<button type="button" data-i="${i}"><span><b>${name(a.cards[2])}</b>: ${name(a.cards[0])}, ${name(a.cards[1])}</span><span class="gain" aria-hidden="true"><i style="width:${Math.max(4, Math.round(a.gain / top * 100))}%"></i></span></button>`).join("");
    $("more").textContent = allRooms ? "Show fewer rooms" : "Show every room";
  }

  function drawNotebook() {
    $("notebook").hidden = !ready();
    drawAdvice();
    if (!ready()) { $("latest").textContent = ""; $("log-box").hidden = true; return; }
    const { by, cards, shower } = draft;
    const full = cards.every((c) => c >= 0);
    chips($("by"), state.names.map((_, p) => ({ value: p, text: who(p), on: p === by })));
    KIND_TITLES.forEach((_, k) => chips($(`card-${k}`), D.cardsOf(k).map((c) => ({ value: c, text: name(c), on: cards[k] === c }))));

    // In the order they were asked. You're left out when you couldn't have shown one, and so is
    // everyone after you when you'd have had to.
    const mine = cards.some((c) => state.mine.includes(c));
    const list = [];
    let past = false;
    for (let k = 1; k < players(); k++) {
      const p = (by + k) % players();
      list.push({ value: p, text: who(p), on: p === shower, off: !full || past || (p === 0 && !mine) });
      if (p === 0 && mine) past = true;
    }
    list.push({ value: -1, text: "Nobody", on: shower === -1, off: !full || past });
    chips($("shower"), list);

    const seen = visible(draft);
    $("which").hidden = !seen;
    $("which-label").textContent = shower === 0 ? "Which card you showed" : seen ? `Which card ${who(shower)} showed you` : "";
    chips($("shown"), (seen || []).map((c) => ({ value: c, text: name(c) })));
    $("hint").textContent = seen && !seen.length ? "All three are your own cards, so nobody else could have shown one."
      : seen ? "Tap the card to log the suggestion."
      : !full ? "Tap a suspect, a weapon and a room."
      : "Tap who showed a card to log the suggestion.";

    $("log-count").textContent = state.log.length ? `(${state.log.length})` : "";
    const bad = found && found.error !== undefined ? found.error : -1;
    const last = state.log[state.log.length - 1];
    $("latest").textContent = last ? `Last logged: ${who(last.by)}, ${last.cards.map(name).join(", ")}: ${reply(last)}.` : "";
    $("log-box").hidden = !last;
    if (bad >= 0) $("log-box").open = true;
    $("log").innerHTML = state.log.map((e, i) =>
      `<li class="${i === bad ? "is-bad" : ""}"><span><b>${esc(who(e.by))}</b>: ${e.cards.map(name).join(", ")}<br /><span class="reply">${esc(reply(e))}</span></span>` +
        `<button type="button" data-i="${i}" aria-label="Take out suggestion ${i + 1}">✕</button></li>`).reverse().join("");
  }

  /** Change the unfinished suggestion, and log it once there's nothing left to say. */
  function setDraft(next) {
    draft = { ...draft, ...next };
    if (draft.shower === null) return drawNotebook();
    const seen = visible(draft);
    if (!seen) return log(-1);
    if (seen.length === 1) return log(seen[0]);
    drawNotebook();
    const first = $("shown").querySelector("button");
    if (first) first.focus({ preventScroll: true });
  }

  function log(shown) {
    const { by, cards, shower } = draft;
    change({ ...state, log: [...state.log, { by, cards, shower, shown }] });
    $("card-0").querySelector('[tabindex="0"]').focus({ preventScroll: true });
    // Back up to the next suggestion, where the advice is if it's yours. On a phone the answer is just above it.
    $(wide.matches ? "by-label" : "envelope").scrollIntoView({ block: "nearest" });
  }

  cardRows($("cards"), "card", (c) => {
    const cards = draft.cards.slice(), k = D.kindOf(c);
    cards[k] = cards[k] === c ? -1 : c;
    setDraft({ cards, shower: null });
  });
  onChip($("by"), (p) => setDraft({ by: p, shower: null }));
  onChip($("shower"), (p) => setDraft({ shower: p }));
  onChip($("shown"), log);

  $("log").addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]");
    if (!b) return;
    const i = +b.dataset.i;
    change({ ...state, log: state.log.filter((_, k) => k !== i) });
    ($("log").querySelector(`[data-i="${Math.min(i, state.log.length - 1)}"]`) || $("undo")).focus();
  });

  /* ---------- what it all means ---------- */

  const percent = (x) => Math.min(99, Math.max(1, Math.round(x * 100)));

  function drawResults() {
    const say = (text, how = "is-quiet") => { $("status").className = `ps-status ${how}`; $("status").textContent = text; };
    $("results").hidden = $("answer").hidden = !found || found.error !== undefined;
    if (!ready()) return say(`Add your ${state.sizes[0]} cards to start.`);
    if (!found) return;
    if (found.error !== undefined) return say("Something doesn't add up: the marked suggestion can't be true along with the ones before it. Check them, and take out any that's wrong.", "is-error");
    const { odds, answer, sure } = found, n = players();
    say(sure ? `It was ${name(answer[0].card)}, with the ${name(answer[1].card)}, in the ${name(answer[2].card)}. Make your accusation!`
      : state.log.length ? "The likeliest answer so far:" : "Nothing to go on yet. Log a suggestion to start.", sure ? "is-done" : "is-quiet");
    $("answer").hidden = !state.log.length;
    $("answer").innerHTML = answer.map((a, k) => `<div class="${D.certain(a.chance) ? "is-sure" : ""}"><span>${KIND_TITLES[k]}</span><b>${name(a.card)}</b><span>${D.certain(a.chance) ? "Certain" : `${percent(a.chance)}%`}</span></div>`).join("");

    const cell = (x, place) => {
      const whose = place === n ? "in the envelope" : place ? `${who(place)} has it` : "you have it";
      if (D.certain(x)) return `<td class="yes"><span aria-hidden="true">✓</span><span class="ps-sr-only">certain: ${esc(whose)}</span></td>`;
      if (D.impossible(x)) return '<td class="no"><span aria-hidden="true">·</span><span class="ps-sr-only">no</span></td>';
      return `<td>${percent(x)}</td>`;
    };
    $("odds").innerHTML = "<thead><tr><td></td>" + state.names.map((_, p) => `<th scope="col"><abbr title="${esc(who(p))}">${esc(short(p))}</abbr></th>`).join("") + '<th scope="col" class="env">Answer</th></tr></thead>' +
      KIND_TITLES.map((t, k) => `<tbody><tr><th scope="rowgroup" colspan="${n + 2}" class="kind">${t}s</th></tr>` +
        D.cardsOf(k).map((c) => `<tr class="${D.certain(odds[c][n]) ? "is-answer" : D.impossible(odds[c][n]) ? "is-out" : ""}"><th scope="row">${name(c)}</th>${odds[c].map(cell).join("")}</tr>`).join("") + "</tbody>").join("");
  }

  $("asks").addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]");
    if (!b) return;
    draft = { by: 0, cards: asks[+b.dataset.i].cards.slice(), shower: null };
    drawNotebook();
    $("shower-label").scrollIntoView({ block: "center" });
    $("shower").querySelector('[tabindex="0"]').focus({ preventScroll: true });
  });
  $("more").addEventListener("click", () => { allRooms = !allRooms; drawAdvice(); });

  /** Redraw, save, and work out what's known now. */
  function update() {
    save();
    found = ready() ? D.deduce(state) : null;
    asks = [];
    drawSetup();
    drawNotebook();
    drawResults();
    if (ready() && !$("setup").open) placeSetup(false);
    $("undo").disabled = !history.canUndo();
    const mine = ++pending;
    if (!found || found.error !== undefined || found.sure) return;
    setTimeout(() => {
      if (mine !== pending) return;
      // The same game always gets the same advice.
      asks = D.advise(state, found, Playset.random.seeded(JSON.stringify(state.log) + state.mine));
      drawAdvice();
    }, 60);
  }

  /* ---------- where things go ---------- */

  // On a wide screen, the answer is at the top of the second column, over the table. On a phone
  // it comes first of all, so it can be seen without scrolling past the questions.
  const wide = window.matchMedia("(min-width: 960px)");
  const placeAnswer = () => (wide.matches ? $("results").before($("envelope")) : $("notebook").before($("envelope")));
  wide.addEventListener("change", placeAnswer);

  /** The players and your cards come first until the game starts, then go under the log, out of the way. */
  function placeSetup(first) {
    if (first) $("notebook").parentNode.prepend($("setup"));
    else $("log-box").after($("setup"));
  }

  /* ---------- everything else ---------- */

  $("undo").addEventListener("click", () => {
    if (!history.canUndo()) return;
    state = D.normalize(history.undo());
    draft = nextDraft();
    update();
    if (!ready()) { $("setup").open = true; placeSetup(true); }
    else if (state.log.length) { $("setup").open = false; placeSetup(false); }
    if ($("undo").disabled) $("new").focus();
  });
  $("new").addEventListener("click", () => {
    change({ ...state, mine: [], log: [] });
    $("setup").open = true;
    placeSetup(true);
    $("setup").scrollIntoView({ block: "nearest" });
  });
  $("example").addEventListener("click", () => {
    change(D.example());
    $("setup").open = false;
    placeSetup(false);
  });

  draft = nextDraft();
  // There's room for the log beside the table on a wide screen; on a phone it stays folded.
  $("log-box").open = wide.matches;
  $("setup").open = !ready();
  placeAnswer();
  placeSetup(!ready());
  update();
  window.ClueApp = { get state() { return state; }, get found() { return found; }, get asks() { return asks; }, get draft() { return draft; }, set: change };
})();
