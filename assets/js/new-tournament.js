/**
 * Records a tournament already played. Everything typed lives in `draft`, kept in
 * localStorage after every change, so a reload or a closed tab loses nothing.
 */
(async function () {
  const App = window.EloApp;
  const { html, render, say, KEYS, store, today, newId, mode, save, form } = App;
  const main = document.querySelector("#record");
  const $ = (selector) => main.querySelector(selector);

  const blank = () => ({ tid: newId("t"), step: 1, name: "", date: today(), rounds: 3, people: [], matches: [] });
  let draft = blank();
  let known = []; // saved players, most recently active first
  let tagNames = [];

  const persist = () => store.set(KEYS.draft, draft.people.length || draft.name ? JSON.stringify(draft) : "");
  const person = (id) => draft.people.find((p) => p.id === id);

  // --- Step 1: who played what ---
  const renderDecks = () => form.deckEditor($("#decks"), draft.people, tagNames, persist);

  function renderSetup() {
    render(main, html`<h1>New tournament</h1>
      <p class="muted">Step 1 of 2: who played, and with what. Colors and archetypes are optional.</p>
      <div id="notice" role="status"></div>
      <form id="setup" novalidate>
        <div class="fields">
          <label>Tournament name (optional) <input name="tname" maxlength="80" value="${draft.name}" placeholder="e.g. Friday Night Magic"></label>
          <label>Date <input type="date" name="date" value="${draft.date}" required></label>
          <label>Rounds <input type="number" name="rounds" min="1" max="12" inputmode="numeric" value="${draft.rounds}"></label>
        </div>
        <fieldset><legend>Who played</legend><div class="chips" id="roster">${form.chips(known, draft.people)}</div></fieldset>
        <div class="add-row">
          <label>Someone new <input id="new-name" maxlength="40" autocomplete="off" placeholder="Name"></label>
          <button type="button" class="btn" data-act="add-player">Add player</button>
        </div>
        <div id="decks"></div>
        <div id="errors" role="alert"></div>
        <div class="actions"><button class="btn primary">Enter results</button>
          <button type="button" class="btn danger" data-act="discard">Discard draft</button></div>
      </form>`);
    renderDecks();
  }

  function setPlaying(p, playing) {
    if (playing && !person(p.id)) draft.people.push(form.person(p));
    if (!playing) {
      draft.people = draft.people.filter((x) => x.id !== p.id);
      draft.matches.flat().forEach((m) => {
        if (m.a === p.id) m.a = "";
        if (m.b === p.id) m.b = "";
      });
    }
  }

  function addPlayer() {
    const input = $("#new-name");
    const name = form.clean(input.value);
    if (!name) return input.focus();
    setPlaying(form.byName(name, known, draft.people) || { id: newId("p"), name, isNew: true }, true);
    input.value = "";
    render($("#roster"), form.chips(known, draft.people));
    renderDecks();
    persist();
    input.focus();
  }

  // --- Step 2: results ---
  /** One list of matchups per round, pre-filled with enough empty rows. */
  function fitMatches() {
    const rows = Math.max(1, Math.floor(draft.people.length / 2));
    draft.matches = Array.from({ length: draft.rounds }, (_, r) => {
      const list = draft.matches[r] || [];
      while (list.length < rows) list.push({ a: "", b: "", score: "" });
      return list;
    });
  }

  function renderResults() {
    const options = (chosen) => html`<option value="">Choose a player</option>
      ${draft.people.map((p) => html`<option value="${p.id}" ${p.id === chosen && html`selected`}>${p.name}</option>`)}`;
    render(main, html`<h1>${draft.name || "New tournament"}</h1>
      <p class="muted">Step 2 of 2: results. Scores read as Player A, then Player B.</p>
      <div id="notice" role="status"></div>
      <form id="results" novalidate>
        ${draft.matches.map((list, r) => html`<section><h2>Round ${r + 1}</h2>
          ${list.map((m, i) => html`<fieldset class="match" data-r="${r}" data-i="${i}">
            <legend class="sr-only">Round ${r + 1}, match ${i + 1}</legend>
            <div class="pair">
              <label>Player A <select name="a">${options(m.a)}</select></label>
              <label>Player B <select name="b">${options(m.b)}</select></label>
            </div>
            ${form.scores(`score-${r}-${i}`, m.score, "A", "B")}
            <button type="button" class="btn" data-act="remove-match">Remove match</button>
          </fieldset>`)}
          <button type="button" class="btn" data-act="add-match" data-r="${r}">Add match</button>
        </section>`)}
        <div id="errors" role="alert"></div>
        <div class="actions"><button type="button" class="btn" data-act="back">Back to players</button>
          <button class="btn primary" id="save">Save tournament</button></div>
      </form>`);
  }

  const show = () => (draft.step === 2 ? renderResults() : renderSetup());

  function fail(errors) {
    render($("#errors"), html`<div class="msg error"><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>`);
    $("#errors").scrollIntoView({ block: "nearest" });
  }

  function toResults() {
    const errors = [];
    if (draft.people.length < 2) errors.push("Pick at least two players.");
    if (!draft.date) errors.push("Enter the tournament date.");
    if (!Number.isInteger(draft.rounds) || draft.rounds < 1 || draft.rounds > 12) errors.push("Rounds must be between 1 and 12.");
    if (errors.length) return fail(errors);
    fitMatches();
    draft.step = 2;
    persist();
    renderResults();
    scrollTo(0, 0);
  }

  /** Returns the filled-in matches, or the list of problems. */
  function collect() {
    const errors = [];
    const matches = [];
    draft.matches.forEach((list, r) => {
      const busy = new Set();
      list.forEach((m, i) => {
        if (!m.a && !m.b && !m.score) return;
        const where = `Round ${r + 1}, match ${i + 1}`;
        if (!m.a || !m.b || !m.score) return errors.push(`${where}: choose both players and a score.`);
        if (m.a === m.b) return errors.push(`${where}: the two players must be different.`);
        if (busy.has(m.a) || busy.has(m.b)) return errors.push(`${where}: a player already has a match in this round.`);
        busy.add(m.a).add(m.b);
        const [a, b] = [person(m.a), person(m.b)];
        matches.push(form.record(draft, r + 1, matches.length, a, b, m.score));
      });
    });
    if (!errors.length && !matches.length) errors.push("Enter at least one result.");
    return { errors, matches };
  }

  async function submit() {
    const { errors, matches } = collect();
    if (errors.length) return fail(errors);
    if (!mode()) {
      return fail([html`This browser can't save yet. Add the group password or a token in <a href="settings.html">Settings</a>. Your draft is kept.`]);
    }
    const players = draft.people.filter((p) => p.isNew).map((p) => ({ id: p.id, name: p.name, joined: draft.date }));
    const buttons = main.querySelectorAll("button");
    buttons.forEach((b) => (b.disabled = true));
    $("#save").textContent = "Saving…";
    try {
      await save({ players, matches });
    } catch (err) {
      buttons.forEach((b) => (b.disabled = false));
      $("#save").textContent = "Save tournament";
      return fail([err.message]);
    }
    // The published files lag behind the commit: remember new names for a second tournament.
    known.unshift(...players);
    tagNames = [...new Set([...tagNames, ...draft.people.flatMap((p) => p.tags)])].sort();
    draft = blank();
    persist();
    renderSetup();
    say($("#notice"), "success", html`Tournament saved, ${matches.length} matches. <a href="index.html">See the standings</a> (they update in a minute or two).`);
    scrollTo(0, 0);
  }

  main.addEventListener("click", (e) => {
    const { act } = e.target.closest("button")?.dataset || {};
    if (act === "add-player") return addPlayer();
    if (act === "discard") {
      if (!confirm("Discard everything entered for this tournament?")) return;
      draft = blank();
      renderSetup();
    }
    if (act === "back") {
      draft.step = 1;
      renderSetup();
    }
    if (act === "add-match") {
      draft.matches[e.target.dataset.r].push({ a: "", b: "", score: "" });
      renderResults();
    }
    if (act === "remove-match") {
      const { r, i } = e.target.closest(".match").dataset;
      draft.matches[r].splice(i, 1);
      renderResults();
    }
    persist();
  });

  main.addEventListener("input", (e) => {
    const field = { tname: "name", date: "date", rounds: "rounds" }[e.target.name];
    if (!field) return;
    draft[field] = field === "rounds" ? Number(e.target.value) : e.target.value;
    persist();
  });

  main.addEventListener("change", (e) => {
    const el = e.target;
    if (el.name === "who") {
      setPlaying(known.find((k) => k.id === el.value) || person(el.value), el.checked);
      if (!el.checked) render($("#roster"), form.chips(known, draft.people));
      renderDecks();
    }
    const match = el.closest(".match");
    if (match) draft.matches[match.dataset.r][match.dataset.i][el.name.startsWith("score") ? "score" : el.name] = el.value;
    persist();
  });

  main.addEventListener("keydown", (e) => {
    // Enter on a score must not publish the tournament: saving takes the Save button.
    if (e.key === "Enter" && e.target.matches("#results input")) return e.preventDefault();
    if (e.key !== "Enter" || e.target.id !== "new-name") return;
    e.preventDefault();
    addPlayer();
  });

  main.addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.id === "results") return submit();
    if ($("#new-name").value.trim()) addPlayer(); // don't drop a name left in the field
    toResults();
  });

  try {
    ({ known, tagNames } = await form.roster());

    let restored = false;
    try {
      const stored = JSON.parse(store.get(KEYS.draft) || "null");
      if (Array.isArray(stored?.people) && Array.isArray(stored.matches)) {
        draft = stored;
        // A newcomer already saved (e.g. by a half-finished save) is no longer new.
        draft.people.forEach((p) => { if (known.some((k) => k.id === p.id)) p.isNew = false; });
        restored = true;
      }
    } catch { /* unreadable draft: start clean */ }

    show();
    if (restored) say($("#notice"), "info", "Your unsaved tournament was restored.");
  } catch (err) {
    say(main, "error", `${err.message} Reload the page to try again.`);
  }
})();
