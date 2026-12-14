/**
 * Runs a draft tournament live: players, random seats, Swiss rounds with a timer,
 * then decks and saving. All of it lives in `ev`, kept in localStorage after every
 * change. Nothing moves on by itself: every step takes a tap.
 */
(async function () {
  const App = window.EloApp;
  const { html, render, say, KEYS, store, today, newId, mode, record, Swiss, alerts, form } = App;
  const page = document.querySelector("main");
  const main = document.querySelector("#live");
  const $ = (selector) => main.querySelector(selector);
  const MINUTES = Array.from({ length: 15 }, (_, i) => 20 + i * 5); // 20 to 90

  const blank = () => ({
    tid: newId("t"), phase: "setup", name: "", date: today(), rounds: 3, minutes: 50,
    cross: null, bigTable: false, people: [], tables: [], schedule: [],
  });
  let ev = blank();
  let known = [];
  let tagNames = [];
  let warned = false;

  function persist() {
    const kept = ev.people.length || ev.name ? JSON.stringify(ev) : "";
    if (!store.set(KEYS.event, kept) && kept && !warned) {
      warned = true;
      alert("This browser can't keep the tournament: do not close or reload this page until it is saved.");
    }
  }

  const person = (id) => ev.people.find((p) => p.id === id);
  const nameOf = (id) => person(id).name;
  const round = () => ev.schedule[ev.schedule.length - 1];
  const tableSizes = () => Swiss.tableSizes(ev.people.length, ev.bigTable ? 10 : 8);
  const asksCross = () => tableSizes().length > 1 && ev.rounds > 1;
  const describe = (sizes) => (sizes.length === 1 ? `one table of ${sizes[0]}` : `${sizes.length} tables (${sizes.join(" + ")})`);
  const tableOf = (id) => ev.tables.findIndex((seats) => seats.includes(id)) + 1;

  const actions = (...buttons) => html`<div id="live-errors" role="alert"></div><div class="actions">${buttons}</div>`;
  const discardButton = html`<button type="button" class="btn danger" data-act="discard">Discard tournament</button>`;
  const minutesSelect = () => html`<select name="minutes">
    ${MINUTES.map((m) => html`<option value="${m}" ${m === ev.minutes && html`selected`}>${m} min</option>`)}</select>`;

  function fail(errors) {
    render($("#live-errors"), html`<div class="msg error"><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>`);
    $("#live-errors").scrollIntoView({ block: "nearest" });
  }

  // --- Players and settings ---
  function tableOptions() {
    const n = ev.people.length;
    if (!n) return "";
    return html`<p class="muted">${n} ${n === 1 ? "player" : "players"}: ${describe(tableSizes())}.</p>
      ${n > 8 && html`<label class="check"><input type="checkbox" name="bigTable" ${ev.bigTable && html`checked`}> Allow tables of 10</label>`}
      ${asksCross() && html`<fieldset>
        <legend>Cross-table pairings in ${ev.rounds === 2 ? "round 2" : "rounds 2 and 3"}? (against people you didn't draft with)</legend>
        <div class="chips">${[["yes", "Yes, across tables"], ["no", "No, same table only"]].map(([value, label]) => html`
          <label class="chip"><input type="radio" name="cross" value="${value}" ${ev.cross === (value === "yes") && html`checked`}><span>${label}</span></label>`)}</div>
        ${ev.rounds >= Swiss.CROSS_FROM_ROUND && html`<p class="note">From round 4 everyone plays someone from another table.</p>`}
      </fieldset>`}`;
  }

  const setupView = () => html`<h1>New tournament</h1>
    <p class="muted">Add the players: seats are drawn at random, colors are asked at the end.</p>
    ${!mode() && html`<p class="msg">This browser can't save to the site yet. You can run the tournament, but add your token or group password in <a href="settings.html">Settings</a> before saving.</p>`}
    <form id="live-setup" novalidate>
      <div class="fields">
        <label>Tournament name (optional) <input name="name" maxlength="80" value="${ev.name}" placeholder="e.g. Friday Night Magic"></label>
        <label>Date <input type="date" name="date" value="${ev.date}" required></label>
        <label>Rounds <input type="number" name="rounds" min="1" max="12" inputmode="numeric" value="${ev.rounds}"></label>
        <label>Time per round ${minutesSelect()}</label>
      </div>
      <fieldset><legend>Who's playing</legend><div class="chips" id="live-roster">${form.chips(known, ev.people)}</div></fieldset>
      <div class="add-row">
        <label>Someone new <input id="live-name" maxlength="40" autocomplete="off" placeholder="Name"></label>
        <button type="button" class="btn" data-act="add-player">Add player</button>
      </div>
      <div id="table-options">${tableOptions()}</div>
      ${actions(html`<button class="btn primary">Check the names</button>`, discardButton)}
    </form>`;

  function setPlaying(p, playing) {
    if (!playing) ev.people = ev.people.filter((x) => x.id !== p.id);
    else if (!person(p.id)) ev.people.push(form.person(p));
  }

  function refreshRoster() {
    render($("#live-roster"), form.chips(known, ev.people));
    render($("#table-options"), tableOptions());
    persist();
  }

  function addPlayer() {
    const input = $("#live-name");
    const name = form.clean(input.value);
    if (!name) return input.focus();
    setPlaying(form.byName(name, known, ev.people) || { id: newId("p"), name, isNew: true }, true);
    input.value = "";
    refreshRoster();
    input.focus();
  }

  function checkSetup() {
    if ($("#live-name").value.trim()) addPlayer(); // don't drop a name left in the field
    const errors = [];
    if (ev.people.length < 2) errors.push("Pick at least two players.");
    if (!ev.date) errors.push("Enter the tournament date.");
    if (!Number.isInteger(ev.rounds) || ev.rounds < 1 || ev.rounds > 12) errors.push("Rounds must be between 1 and 12.");
    else if (asksCross() && ev.cross === null) errors.push("Choose whether to allow cross-table pairings.");
    if (errors.length) return fail(errors);
    go("confirm");
  }

  function confirmView() {
    const sizes = tableSizes();
    const n = ev.people.length;
    const short = ev.rounds > n - 1
      || (sizes.length > 1 && !ev.cross && Math.min(ev.rounds, Swiss.CROSS_FROM_ROUND - 1) > Math.min(...sizes) - 1);
    return html`<h1>Check the names</h1>
      <p class="muted">New players are created when the tournament is saved, so fix any typo now.</p>
      <ol>${ev.people.map((p) => html`<li>${p.name} ${p.isNew && html`<span class="badge">new player</span>`}</li>`)}</ol>
      <p>${ev.rounds} ${ev.rounds === 1 ? "round" : "rounds"} of ${ev.minutes} minutes, ${describe(sizes)}.
        ${asksCross() && (ev.cross ? "Cross-table pairings are on." : "Pairings stay within each table" + (ev.rounds >= Swiss.CROSS_FROM_ROUND ? " until round 4." : "."))}</p>
      ${n % 2 === 1 && html`<p>Odd number of players: one bye per round.</p>`}
      ${short && html`<p class="msg">There aren't enough opponents for this many rounds: some players will meet twice.</p>`}
      ${actions(
        html`<button type="button" class="btn primary" data-act="draw">Names are right: draw seats</button>`,
        html`<button type="button" class="btn" data-act="to-setup">Back</button>`)}`;
  }

  // --- Seats ---
  /** The table seen from above. Dashed lines join round 1 opponents. */
  function tableMap(ids) {
    const at = (i, rx, ry) => {
      const angle = (i / ids.length) * 2 * Math.PI - Math.PI / 2;
      return [Math.round(230 + rx * Math.cos(angle)), Math.round(140 + ry * Math.sin(angle))];
    };
    const half = Math.floor(ids.length / 2);
    const short = (name) => (name.length > 12 ? `${name.slice(0, 11)}…` : name);
    return html`<svg class="table-map" viewBox="0 0 460 280" aria-hidden="true">
      <ellipse cx="230" cy="140" rx="112" ry="92"/>
      ${ids.slice(0, half).map((_, i) => {
        const [x1, y1] = at(i, 92, 74);
        const [x2, y2] = at(i + half, 92, 74);
        return html`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
      })}
      ${ids.map((id, i) => {
        const [x, y] = at(i, 92, 74);
        const [tx, ty] = at(i, 126, 110);
        const anchor = Math.abs(tx - 230) < 20 ? "middle" : tx > 230 ? "start" : "end";
        return html`<circle cx="${x}" cy="${y}" r="12"/>
          <text class="seat" x="${x}" y="${y + 4}" text-anchor="middle">${i + 1}</text>
          <text x="${tx}" y="${ty + 5}" text-anchor="${anchor}">${short(nameOf(id))}</text>`;
      })}
    </svg>`;
  }

  const seats = () => ev.tables.map((ids, t) => html`<div class="seating">
    <h2>${ev.tables.length > 1 ? `Table ${t + 1}` : "The table"}</h2>
    ${tableMap(ids)}
    <ol>${ids.map((id) => html`<li>${nameOf(id)}</li>`)}</ol>
  </div>`);

  const seatingView = () => html`<h1>Draft seats</h1>
    <p class="muted">Sit around the table in this order. The dashed lines are the round 1 matches.</p>
    ${seats()}
    ${actions(
      html`<button type="button" class="btn primary" data-act="first-round">Draft done: pair round 1</button>`,
      html`<button type="button" class="btn" data-act="to-setup">Back to players</button>`,
      discardButton)}`;

  function draw() {
    ev.tables = Swiss.drawSeats(ev.people.map((p) => p.id), ev.bigTable ? 10 : 8);
    ev.schedule = [];
    go("seating");
  }

  function backToSetup() {
    if (ev.phase === "seating" && !confirm("Go back? The seats will be drawn again.")) return;
    go("setup");
  }

  function firstRound() {
    ev.schedule = [Swiss.nextRound(ev)];
    go("round");
  }

  // --- Rounds ---
  function clock(ms) {
    const s = ms > 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000);
    return `${ms > 0 ? "" : "+"}${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function matchBox(m, n, i, where) {
    return html`<fieldset class="match" data-n="${n}" data-i="${i}">
      <legend class="sr-only">Round ${n + 1}, match ${i + 1}</legend>
      <p class="pairing"><strong>${nameOf(m.a)}</strong> vs <strong>${nameOf(m.b)}</strong> ${where && html`<span class="badge">${where}</span>`}</p>
      ${form.scores(`live-${n}-${i}`, m.score, nameOf(m.a), nameOf(m.b))}
    </fieldset>`;
  }

  function where(m) {
    if (ev.tables.length === 1) return "";
    const a = tableOf(m.a), b = tableOf(m.b);
    return a === b ? `Table ${a}` : `Table ${a} × table ${b}`;
  }

  function standingsTable() {
    const rows = Swiss.standings(ev.people.map((p) => p.id), ev.schedule.filter((r) => r.done));
    const percent = (v) => `${Math.round(v * 100)}%`;
    return html`<div class="scroll"><table>
      <thead><tr><th class="num">#</th><th>Player</th><th class="num">Points</th><th>Record</th>
        <th class="num" title="Opponents' match-win percentage">OMW</th><th class="num" title="Game-win percentage">GW</th></tr></thead>
      <tbody>${rows.map((p, i) => html`<tr>
        <td class="num">${i + 1}</td><td>${nameOf(p.id)}</td><td class="num">${p.points}</td>
        <td class="nowrap">${record(p)}${p.byes ? " + bye" : ""}</td>
        <td class="num">${percent(p.omw)}</td><td class="num">${percent(p.gw)}</td></tr>`)}</tbody>
    </table></div>`;
  }

  function roundView() {
    const r = round();
    const n = ev.schedule.length - 1;
    const started = r.endsAt > 0;
    const left = started ? r.endsAt - Date.now() : ev.minutes * 60000;
    return html`<h1>Round ${n + 1} of ${ev.rounds}</h1>
      ${r.reopened
        ? html`<p class="msg">Correcting the results of this round. The next pairings will be drawn again.</p>`
        : html`<div class="timer ${left <= 0 && "over"}">
          <p class="clock" id="clock" role="timer">${clock(left)}</p>
          <p class="time-up" role="alert">Time is up</p>
          ${started
            ? html`<button type="button" class="btn" data-act="start">Restart timer</button>`
            : html`<label>Time ${minutesSelect()}</label><button type="button" class="btn primary" data-act="start">Start round</button>`}
          <p class="note">Keep this page open: it rings when time is up.</p>
        </div>`}
      <form id="live-results" novalidate>
        ${r.matches.map((m, i) => matchBox(m, n, i, where(m)))}
        ${r.byes.map((id) => html`<p><strong>${nameOf(id)}</strong> has a bye: 3 points, no Elo change.</p>`)}
        ${actions(
          html`<button class="btn primary">${n + 1 < ev.rounds ? `OK: pair round ${n + 2}` : "OK: final standings"}</button>`,
          n > 0 && !started && !r.reopened && html`<button type="button" class="btn" data-act="reopen">Correct round ${n}</button>`,
          discardButton)}
      </form>
      ${ev.schedule.some((x) => x.done) && html`<section><h2>Standings</h2>${standingsTable()}</section>`}
      <details><summary>Draft seats</summary>${seats()}</details>`;
  }

  function startRound() {
    const r = round();
    if (r.endsAt && !confirm("Restart the timer from the beginning?")) return;
    alerts.ask();
    Object.assign(r, { endsAt: Date.now() + ev.minutes * 60000, alerted: false });
    persist();
    show();
  }

  function closeRound() {
    const r = round();
    const missing = r.matches.filter((m) => !m.score).length;
    if (missing) return fail([`${missing} ${missing === 1 ? "result is" : "results are"} still missing.`]);
    r.done = true;
    r.reopened = false;
    if (ev.schedule.length >= ev.rounds) return go("finish");
    ev.schedule.push(Swiss.nextRound(ev));
    go("round");
  }

  /** Back to the previous results, before the current round has started. */
  function reopen() {
    ev.schedule.pop();
    Object.assign(round(), { done: false, reopened: true });
    go("round");
  }

  function tick() {
    if (ev.phase !== "round") return;
    const r = round();
    if (!r.endsAt || r.done || r.reopened) return;
    const left = r.endsAt - Date.now();
    const el = $("#clock");
    if (el) {
      el.textContent = clock(left);
      el.parentElement.classList.toggle("over", left <= 0);
    }
    if (left <= 0 && !r.alerted) {
      r.alerted = true;
      persist();
      alerts.ring(`Round ${ev.schedule.length}: time is up`);
    }
  }

  // --- The end ---
  const finishView = () => html`<h1>Final standings</h1>
    <div id="final-standings">${standingsTable()}</div>
    <details><summary>Fix a result</summary>
      ${ev.schedule.map((r, n) => html`<h3>Round ${n + 1}</h3>${r.matches.map((m, i) => matchBox(m, n, i, where(m)))}`)}
    </details>
    <section><h2>Decks</h2><p class="muted">Colors and archetypes of each player.</p><div id="live-decks"></div></section>
    ${actions(html`<button type="button" class="btn primary" data-act="save">Save tournament</button>`, discardButton)}`;

  async function saveTournament() {
    if (!mode()) {
      return fail([html`This browser can't save yet. Add the group password or a token in <a href="settings.html">Settings</a>. The tournament is kept here.`]);
    }
    const matches = [];
    ev.schedule.forEach((r, n) => r.matches.forEach((m) => {
      matches.push(form.record(ev, n + 1, matches.length, person(m.a), person(m.b), m.score));
    }));
    const colorless = ev.people.filter((p) => !p.main.length).map((p) => p.name);
    if (colorless.length && !confirm(`No colors for ${colorless.join(", ")}. Save anyway?`)) return;
    const playing = new Set(matches.flatMap((m) => [m.playerA, m.playerB]));
    const players = ev.people.filter((p) => p.isNew && playing.has(p.id)).map((p) => ({ id: p.id, name: p.name, joined: ev.date }));

    const buttons = main.querySelectorAll("button");
    const button = $("[data-act=save]");
    buttons.forEach((b) => (b.disabled = true));
    button.textContent = "Saving…";
    try {
      await App.save({ players, matches });
    } catch (err) {
      buttons.forEach((b) => (b.disabled = false));
      button.textContent = "Save tournament";
      return fail([err.message]);
    }
    // The published files lag behind the commit: remember new names for a second tournament.
    known.unshift(...players);
    tagNames = [...new Set([...tagNames, ...ev.people.flatMap((p) => p.tags)])].sort();
    const table = standingsTable();
    ev = blank();
    persist();
    render(main, html`<h1>Saved</h1>
      <p class="msg success">${matches.length} matches saved. <a href="tournaments.html">See the tournament</a> (the site updates in a minute or two).</p>
      ${table}
      <div class="actions"><button type="button" class="btn" data-act="new">New tournament</button></div>`);
    scrollTo(0, 0);
  }

  function discard() {
    if (!confirm("Discard this tournament and every result entered?")) return;
    ev = blank();
    persist();
    show();
    scrollTo(0, 0);
  }

  // --- Drawing and events ---
  const VIEWS = { setup: setupView, confirm: confirmView, seating: seatingView, round: roundView, finish: finishView };

  function show() {
    render(main, VIEWS[ev.phase]());
    if (ev.phase === "finish") {
      const ranked = Swiss.standings(ev.people.map((p) => p.id), ev.schedule).map((r) => person(r.id));
      form.deckEditor($("#live-decks"), ranked, tagNames, persist);
    }
    alerts.keepAwake(ev.phase === "round" && round().endsAt > 0 && !round().reopened);
  }

  function go(phase) {
    ev.phase = phase;
    persist();
    show();
    scrollTo(0, 0);
  }

  const ACTS = {
    "add-player": addPlayer, "to-setup": backToSetup, draw, "first-round": firstRound, start: startRound,
    reopen, discard, save: saveTournament, new: () => go("setup"),
  };

  main.addEventListener("click", (e) => {
    alerts.unlock();
    ACTS[e.target.closest("button[data-act]")?.dataset.act]?.();
  });

  main.addEventListener("input", (e) => {
    const { name, value } = e.target;
    if (name === "name") ev.name = value;
    else if (name === "date") ev.date = value;
    else if (name === "rounds") {
      ev.rounds = Number(value);
      render($("#table-options"), tableOptions());
    } else return;
    persist();
  });

  main.addEventListener("change", (e) => {
    const el = e.target;
    if (el.name === "minutes") {
      ev.minutes = Number(el.value);
      if (ev.phase === "round") $("#clock").textContent = clock(ev.minutes * 60000);
    } else if (el.name === "who") {
      setPlaying(known.find((k) => k.id === el.value) || person(el.value), el.checked);
      return refreshRoster();
    } else if (el.name === "bigTable") {
      ev.bigTable = el.checked;
      render($("#table-options"), tableOptions());
    } else if (el.name === "cross") {
      ev.cross = el.value === "yes";
    } else {
      const box = el.closest(".match");
      if (!box) return;
      ev.schedule[box.dataset.n].matches[box.dataset.i].score = el.value;
      if (ev.phase === "finish") render($("#final-standings"), standingsTable());
    }
    persist();
  });

  main.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    if (e.target.id === "live-name") {
      e.preventDefault();
      addPlayer();
    } else if (e.target.matches("#live-results input")) e.preventDefault(); // closing a round takes the OK button
  });

  main.addEventListener("submit", (e) => {
    e.preventDefault();
    e.target.id === "live-setup" ? checkSetup() : closeRound();
  });

  // --- Which of the two forms is on screen ---
  function setMode(name) {
    page.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === name));
    main.hidden = name !== "live";
    page.querySelector("#record").hidden = name !== "record";
  }
  page.querySelector(".modes").addEventListener("click", (e) => {
    if (e.target.dataset.mode) setMode(e.target.dataset.mode);
  });

  function restore() {
    const text = store.get(KEYS.event);
    if (!text) return blank();
    try {
      const stored = JSON.parse(text);
      if (!VIEWS[stored.phase] || !Array.isArray(stored.people) || !Array.isArray(stored.schedule)) return blank();
      // A newcomer who got saved meanwhile (by a half-finished save, or from another device)
      // must keep the saved id, or the same person would exist twice.
      let fixed = text;
      stored.people.forEach((p) => {
        const saved = p.isNew && form.byName(p.name, known);
        if (saved && saved.id !== p.id) fixed = fixed.replaceAll(`"${p.id}"`, `"${saved.id}"`);
      });
      const out = JSON.parse(fixed);
      out.people.forEach((p) => { if (known.some((k) => k.id === p.id)) p.isNew = false; });
      return out;
    } catch {
      return blank(); // unreadable: start clean
    }
  }

  try {
    ({ known, tagNames } = await form.roster());
    ev = restore();
    show();
    // A finished tournament half typed in the other form opens that form.
    setMode(!store.get(KEYS.event) && store.get(KEYS.draft) ? "record" : "live");
    addEventListener("storage", (e) => {
      if (e.key !== KEYS.event) return;
      ev = restore();
      show();
    });
    document.addEventListener("visibilitychange", tick);
    setInterval(tick, 500);
  } catch (err) {
    say(main, "error", `${err.message} Reload the page to try again.`);
  }
})();
