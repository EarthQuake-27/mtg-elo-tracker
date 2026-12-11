/** Every page except the tournament form. <body data-page="..."> picks the function. */
(function () {
  const App = window.EloApp;
  const {
    html, render, say, KEYS, store, today, day, newId, load, mode, github, save, deck, colorIcon,
    playerLink, newBadge, delta, record, winRate, bar, eloAfter, tournament, tournamentFacts, COLORS, COLOR_META,
  } = App;
  const cfg = App.CONFIG;
  const main = document.querySelector("main");
  const $ = (selector) => main.querySelector(selector);
  const params = new URLSearchParams(location.search);
  const noTournaments = html`<p class="empty">No tournament recorded yet. <a href="new-tournament.html">Record the first one</a>.</p>`;

  // --- Small drawn pieces ---
  const signed = (n) => `${n > 0 ? "+" : ""}${n.toFixed(1)}`;

  /** Last five results, oldest to newest. */
  const form = (results) => html`<span class="form" role="img" aria-label="Last results: ${results.slice(-5).join(" ") || "none"}">
    ${results.slice(-5).map((r) => html`<i class="${r}">${r}</i>`)}</span>`;

  /** The player's three most played main colors. */
  const favourites = (colors) => {
    const top = COLORS.filter((c) => colors[c]).sort((a, b) => colors[b] - colors[a]).slice(0, 3);
    return top.length ? html`<span class="pips">${top.map((c) => colorIcon(c))}</span>` : "";
  };

  /** Color identity: one segment per main color, sized by how often it was played. */
  function identity(colors) {
    const total = COLORS.reduce((n, c) => n + colors[c], 0);
    if (!total) return "";
    const label = COLORS.filter((c) => colors[c]).map((c) => `${COLOR_META[c].name} ${Math.round((colors[c] / total) * 100)}%`).join(", ");
    return html`<span title="${label}">${bar(...COLORS.map((c) => [(colors[c] / total) * 100, `mana-${c}`]))}<span class="sr-only">Colors played: ${label}</span></span>`;
  }

  /** Rating history in miniature, with the starting rating as a baseline. */
  function spark(history) {
    const values = history.map((h) => h.elo);
    const low = Math.min(cfg.BASE_ELO, ...values) - 5;
    const high = Math.max(cfg.BASE_ELO, ...values) + 5;
    const y = (v) => (24 - ((v - low) / (high - low)) * 24).toFixed(1);
    const line = values.map((v, i) => `${i ? "L" : "M"}${((i / Math.max(1, values.length - 1)) * 100).toFixed(1)} ${y(v)}`).join("");
    return html`<svg class="spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" x2="100" y1="${y(cfg.BASE_ELO)}" y2="${y(cfg.BASE_ELO)}"/><path d="${line}"/></svg>`;
  }

  /** Everyone's rating after each tournament; one player stands out. Percent coordinates keep text undistorted. */
  function race(timeline, standings, chosen) {
    const all = timeline.flatMap((t) => Object.values(t.elo));
    const low = Math.floor((Math.min(...all) - 5) / 50) * 50;
    const high = Math.ceil((Math.max(...all) + 5) / 50) * 50;
    const x = (i) => `${timeline.length > 1 ? 6 + (i / (timeline.length - 1)) * 86 : 50}%`;
    const y = (v) => `${4 + ((high - v) / (high - low)) * 92}%`;
    const segments = (id, cls) => timeline.slice(1).map((t, i) => id in timeline[i].elo
      && html`<line class="${cls}" x1="${x(i)}" y1="${y(timeline[i].elo[id])}" x2="${x(i + 1)}" y2="${y(t.elo[id])}"/>`);
    const me = standings.find((s) => s.id === chosen);
    const points = timeline.flatMap((t, i) => (chosen in t.elo ? [{ i, t, elo: t.elo[chosen] }] : []));
    return html`<svg class="race" role="img" aria-label="${me.name}'s rating after each tournament, compared with the other players">
      ${Array.from({ length: (high - low) / 50 + 1 }, (_, i) => low + i * 50).map((v) => html`
        <line class="${v === cfg.BASE_ELO ? "baseline" : "grid"}" x1="0" x2="100%" y1="${y(v)}" y2="${y(v)}"/>
        <text x="0" y="${y(v)}" dy="-4">${v}</text>`)}
      ${standings.map((s) => s.id !== chosen && segments(s.id, "other"))}
      ${segments(chosen, "chosen")}
      ${points.map(({ i, t, elo }) => html`<g><title>${t.name || day(t.date)}: ${Math.round(elo)}</title>
        <circle class="hit" cx="${x(i)}" cy="${y(elo)}" r="12"/><circle class="point" cx="${x(i)}" cy="${y(elo)}" r="4"/></g>`)}
      ${points.length > 0 && html`<text class="end" x="${x(points.at(-1).i)}" y="${y(points.at(-1).elo)}" dy="-12">${Math.round(points.at(-1).elo)}</text>`}
    </svg>`;
  }

  async function index() {
    const { players, matches, standings, matchLog } = await load();
    const events = App.computeAllTournaments(matchLog);
    const info = App.insights(players, matches, standings, matchLog, events);
    const lastPlayed = {};
    matchLog.forEach((m) => { lastPlayed[m.playerA] = lastPlayed[m.playerB] = m.date; }); // matchLog is chronological
    const latest = events[0];
    let months = Number(store.get(KEYS.months)) || 0;
    const active = standings.filter((s) => s.matches);
    const names = (ids) => ids.slice(0, 3).map((id, i) => html`${i > 0 && ", "}${playerLink(id, info.by[id].name)}`);
    const { peak, gain, streak, firsts } = info.records;
    const busiest = info.records.matches;
    const record_ = (label, value, who) => html`<div><dt>${label}</dt><dd class="big">${value}</dd><dd>${who}</dd></div>`;
    const maxDecks = Math.max(1, ...info.colors.map((c) => c.decks));

    main.className = "bleed";
    render(main, html`
      <div class="felt"><div class="wrap">
        <div class="title-row">
          <h1>Standings</h1>
          <fieldset class="segmented">
            <legend class="sr-only">Show players active in</legend>
            ${[[0, "All"], [3, "Last 3 months"], [6, "Last 6 months"]].map(([n, label]) => html`
              <label><input type="radio" name="months" value="${n}" ${n === months && html`checked`}><span>${label}</span></label>`)}
          </fieldset>
        </div>
        <p class="lede">${latest ? `${events.length} tournaments and ${matchLog.length} matches played. Last up: ${latest.name || "a tournament"}, ${day(latest.date)}.` : "No tournament recorded yet."}</p>
        <ol class="podium" aria-label="Top three"></ol>
      </div></div>

      <div class="wrap">
        <p class="muted" id="count" aria-live="polite"></p>
        <table class="ladder">
          <thead><tr><th class="num">#</th><th>Player</th><th class="num">Elo</th><th class="wide">Trend</th><th>Form</th>
            <th class="wide">W-D-L</th><th class="num wide">Matches</th><th class="num">Win %</th></tr></thead>
          <tbody></tbody>
        </table>
        <p class="note">Everyone starts at ${cfg.BASE_ELO}, with K-factor ${cfg.BASE_K} (reduced for 1-0 results).
          Players in their first event get an estimated rating at its end, official after the second one.</p>

        ${latest ? html`
        <section>
          <div class="title-row"><h2>The race so far</h2>
            <label class="inline">Highlight <select id="chosen">${active.map((s) => html`<option value="${s.id}">${s.name}</option>`)}</select></label></div>
          <div id="race"></div>
          <p class="axis muted"><span>${day(info.timeline[0].date)}</span><span>Rating after each tournament</span><span>${day(latest.date)}</span></p>
        </section>

        <section><h2>Records</h2>
          <dl class="records">
            ${record_("Highest rating", Math.round(peak.value), names(peak.ids))}
            ${gain && record_("Best tournament", signed(gain.value), html`${playerLink(gain.id, info.by[gain.id].name)}, ${gain.event}`)}
            ${record_("Longest winning streak", streak.value, names(streak.ids))}
            ${record_("Tournaments topped", firsts.value, names(firsts.ids))}
            ${record_("Most matches", busiest.value, names(busiest.ids))}
          </dl>
        </section>

        <section><h2>Colors in the group</h2>
          <table>
            <thead><tr><th>Color</th><th>Decks</th><th class="num">Win rate</th></tr></thead>
            <tbody>${info.colors.map((c) => html`<tr>
              <td class="nowrap">${colorIcon(c.code)} ${COLOR_META[c.code].name}</td>
              <td class="meter">${bar([(c.decks / maxDecks) * 100, `mana-${c.code}`])}<span class="num">${c.decks}</span></td>
              <td class="num">${c.winRate == null ? "—" : `${Math.round(c.winRate)}%`}</td></tr>`)}</tbody>
          </table>
        </section>

        <section>
          <h2>Latest tournament</h2>
          <p class="muted">${latest.name && html`<strong>${latest.name}</strong>, `}${tournamentFacts(latest)}</p>
          ${tournament(latest, true)}
        </section>` : noTournaments}
      </div>`);

    function rows() {
      const since = new Date();
      since.setMonth(since.getMonth() - months);
      const cutoff = since.toLocaleDateString("sv");
      const shown = months ? standings.filter((s) => lastPlayed[s.id] >= cutoff) : standings;
      $("#count").textContent = months ? `${shown.length} of ${standings.length} players` : "";
      const change = (id) => info.by[id].lastChange != null && html`<span class="change">${delta(info.by[id].lastChange)}</span>`;

      render($(".podium"), shown.slice(0, 3).map((s, i) => html`<li class="place-${i + 1}">
        <p class="rank">${i + 1}</p>
        <h2>${playerLink(s.id, s.name)}</h2>
        <p class="score">${Math.round(s.elo)} ${info.by[s.id].lastChange != null && delta(info.by[s.id].lastChange)}</p>
        <p class="muted">${record(s)}, ${winRate(s)} won</p>
        ${identity(info.by[s.id].colors)}
      </li>`));

      render($(".ladder tbody"), shown.length ? shown.map((s, i) => html`<tr class="${i < 3 && "podium-row"}">
          <td class="num rank">${i + 1}</td>
          <td>${playerLink(s.id, s.name)}${newBadge(s)}${favourites(info.by[s.id].colors)}</td>
          <td class="num elo">${Math.round(s.elo)}${change(s.id)}</td>
          <td class="wide">${spark(s.history)}</td><td>${form(info.by[s.id].form)}</td>
          <td class="nowrap wide">${record(s)}</td><td class="num wide">${s.matches}</td><td class="num">${winRate(s)}</td></tr>`)
        : html`<tr><td colspan="8" class="empty">${months ? `No one has played in the last ${months} months.` : "No players yet."}</td></tr>`);
    }
    main.addEventListener("change", (e) => {
      if (e.target.id === "chosen") return render($("#race"), race(info.timeline, standings, e.target.value));
      if (e.target.name !== "months") return;
      months = Number(e.target.value);
      store.set(KEYS.months, months ? String(months) : "");
      rows();
    });
    rows();
    if (latest) render($("#race"), race(info.timeline, standings, $("#chosen").value));
  }

  async function tournaments() {
    const { matchLog } = await load();
    const list = App.computeAllTournaments(matchLog);
    render(main, html`<h1>Tournaments</h1>
      ${list.length ? list.map((t, i) => html`<details class="event" ${i === 0 && html`open`}>
        <summary><h2>${t.name || "Untitled tournament"}</h2> <span class="muted">${tournamentFacts(t)}, topped by ${t.participants[0].name}</span></summary>
        ${tournament(t)}
      </details>`) : noTournaments}`);
  }

  async function players() {
    let data = await load();
    function table() {
      render($("tbody"), data.standings.length ? data.standings.map((s) => html`<tr>
          <td>${playerLink(s.id, s.name)}${newBadge(s)}</td><td class="num">${Math.round(s.elo)}</td>
          <td class="num">${s.matches}</td><td class="nowrap">${day(s.joined)}</td></tr>`)
        : html`<tr><td colspan="4" class="empty">No players yet.</td></tr>`);
    }
    render(main, html`<h1>Players</h1>
      <p class="muted">Pick a name to see their stats.</p>
      <table><thead><tr><th>Player</th><th class="num">Elo</th><th class="num">Matches</th><th>Since</th></tr></thead><tbody></tbody></table>
      <details>
        <summary>Add a player without a tournament (needs the admin token)</summary>
        <form class="stack">
          <label>Name <input name="name" maxlength="40" required></label>
          <label>Date joined <input type="date" name="joined" value="${today()}" required></label>
          <button class="btn">Add player</button>
          <div role="status"></div>
        </form>
      </details>`);
    table();

    $("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const out = form.querySelector("[role=status]");
      const name = form.elements.name.value.trim();
      if (!name) return;
      if (mode() !== "github") return say(out, "error", html`No admin token in this browser. Add one in <a href="settings.html">Settings</a>.`);
      if (data.players.some((p) => p.name.trim().toLowerCase() === name.toLowerCase())) {
        return say(out, "error", "A player with this name already exists.");
      }
      const button = form.querySelector("button");
      button.disabled = true;
      say(out, "info", "Saving…");
      try {
        const player = { id: newId("p"), name, joined: form.elements.joined.value };
        await save({ players: [player] });
        const list = [...data.players, player]; // the published file lags behind the commit
        data = { ...data, players: list, ...App.computeStandings(list, data.matches, cfg) };
        table();
        form.elements.name.value = "";
        say(out, "success", `${name} was added. The published site updates in a minute or two.`);
      } catch (err) {
        say(out, "error", err.message);
      } finally {
        button.disabled = false;
      }
    });
  }

  /** Rating after each match, one step per match (several share a date). */
  function eloChart(history) {
    const values = history.map((h) => h.elo);
    const low = Math.min(cfg.BASE_ELO, ...values) - 10;
    const high = Math.max(cfg.BASE_ELO, ...values) + 10;
    const x = (i) => (history.length > 1 ? (i / (history.length - 1)) * 620 + 10 : 320);
    const y = (v) => 200 - ((v - low) / (high - low)) * 200;
    const line = history.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(h.elo).toFixed(1)}`).join("");
    return html`<figure class="chart">
      <svg viewBox="0 0 640 200" preserveAspectRatio="none" role="img" aria-label="Elo after each match, from ${Math.round(values[0])} to ${Math.round(values.at(-1))}">
        <line class="baseline" x1="0" x2="640" y1="${y(cfg.BASE_ELO)}" y2="${y(cfg.BASE_ELO)}"/>
        <path class="line" d="${line}"/>
        ${history.map((h, i) => html`<path class="dot" d="M${x(i).toFixed(1)} ${y(h.elo).toFixed(1)}h0"><title>${h.date ? day(h.date) : "Start"}: ${Math.round(h.elo)}</title></path>`)}
      </svg>
      <figcaption><span>${day(history[0].date)}</span>
        <span>low ${Math.round(Math.min(...values))}, high ${Math.round(Math.max(...values))}, dashed line ${cfg.BASE_ELO}</span>
        <span>${day(history.at(-1).date)}</span></figcaption>
    </figure>`;
  }

  /** Label, bar and count rows, as percentages of `total`. */
  const shares = (entries, total) => html`<ul class="shares">${entries.map(([label, count]) => {
    const pct = Math.round((count / total) * 100);
    return html`<li><span>${label}</span>${bar([pct])}<span class="num">${pct}% (${count})</span></li>`;
  })}</ul>`;

  async function player() {
    const { players, matches, standings, matchLog } = await load();
    const id = params.get("id");
    const stats = standings.find((s) => s.id === id);
    if (!stats) return say(main, "error", html`Player not found. See <a href="players.html">all players</a>.`);

    document.title = `${stats.name} – ${cfg.SITE_NAME}`;
    const decks = App.computeDeckStats(id, matches);
    const colors = App.computeColorWinStats(id, matches);
    const mine = matchLog.filter((m) => m.playerA === id || m.playerB === id).reverse();
    const mineInfo = App.insights(players, matches, standings, matchLog, App.computeAllTournaments(matchLog)).by[id];
    const rivals = Object.entries(mineInfo.opponents)
      .map(([opp, o]) => ({ id: opp, ...o, matches: o.W + o.D + o.L }))
      .sort((a, b) => b.matches - a.matches || b.W - a.W);
    const events = App.computeAllTournaments(matchLog).flatMap((t) => {
      const me = t.participants.find((p) => p.id === id);
      return me ? [{ ...me, date: t.date, name: t.name }] : [];
    });
    const share = (count) => (count ? `${Math.round((count / decks.totalDecks) * 100)}% (${count})` : "—");
    const pct = (n) => (stats.matches ? Math.round((n / stats.matches) * 100) : 0);
    const sizes = ["Colorless", "Mono-color", "Two-color", "Three-color", "Four-color", "Five-color"];
    const empty = html`<p class="empty">Nothing recorded yet.</p>`;

    render(main, html`
      <div class="title-row">
        <h1>${stats.name}${newBadge(stats)}</h1>
        <a class="btn" href="head-to-head.html?a=${encodeURIComponent(id)}">Compare head to head</a>
      </div>
      <p class="muted">${stats.joined && `In the group since ${day(stats.joined)}`}</p>
      ${identity(decks.colorPresenceMain)}
      <dl class="figures">
        <div><dt>Elo</dt><dd>${Math.round(stats.elo)}</dd></div>
        <div><dt>Peak</dt><dd>${Math.round(mineInfo.peak)}</dd></div>
        <div><dt>Best winning streak</dt><dd>${mineInfo.bestStreak}</dd></div>
        <div><dt>Form</dt><dd>${form(mineInfo.form)}</dd></div>
        <div><dt>Rank</dt><dd>${standings.indexOf(stats) + 1} of ${standings.length}</dd></div>
        <div><dt>Matches</dt><dd>${stats.matches}</dd></div>
        <div><dt>W-D-L</dt><dd>${record(stats)}</dd></div>
        <div><dt>Win rate</dt><dd>${winRate(stats)}</dd></div>
        <div><dt>Games won-lost</dt><dd>${stats.gamesWon}-${stats.gamesLost}</dd></div>
        <div><dt>Decks with a splash</dt><dd>${decks.totalDecks ? `${Math.round((decks.splashDeckCount / decks.totalDecks) * 100)}%` : "—"}</dd></div>
      </dl>
      ${stats.matches > 0 && html`${bar([pct(stats.wins), "win"], [pct(stats.draws), "drawn"], [pct(stats.losses), "loss"])}
        <p class="muted">Won ${pct(stats.wins)}%, drawn ${pct(stats.draws)}%, lost ${pct(stats.losses)}%</p>`}

      <section><h2>Elo over time</h2>${eloChart(stats.history)}</section>

      ${rivals.length > 0 && html`<section><h2>Opponents</h2>
        <table>
          <thead><tr><th>Opponent</th><th class="num">Matches</th><th>W-D-L</th><th class="num">Win %</th><th></th></tr></thead>
          <tbody>${rivals.map((o) => html`<tr>
            <td>${playerLink(o.id, o.name)}</td><td class="num">${o.matches}</td><td>${o.W}-${o.D}-${o.L}</td>
            <td class="num">${winRate({ wins: o.W, draws: o.D, matches: o.matches })}</td>
            <td class="num"><a href="head-to-head.html?a=${encodeURIComponent(id)}&b=${encodeURIComponent(o.id)}">Compare</a></td></tr>`)}</tbody>
        </table>
      </section>`}

      <section><h2>Colors</h2>
        <p class="muted">${decks.totalDecks} decks (one per tournament). Win rate counts every round with that color, main or splash.</p>
        <table>
          <thead><tr><th>Color</th><th class="num">Main</th><th class="num">Splash</th><th class="num">Win rate</th></tr></thead>
          <tbody>${COLORS.map((c) => html`<tr>
            <td>${colorIcon(c)} ${COLOR_META[c].name}</td>
            <td class="num">${share(decks.colorPresenceMain[c])}</td><td class="num">${share(decks.colorPresenceSplash[c])}</td>
            <td class="num">${colors.winRate[c] == null ? "—" : `${Math.round(colors.winRate[c])}%`}</td></tr>`)}</tbody>
        </table>
      </section>

      <section><h2>Colors per deck</h2>
        <p class="muted">Main colors only: a two-color deck with a splash still counts as two-color.</p>
        ${decks.totalDecks ? shares(sizes.map((label, n) => [label, decks.colorCountHist[n]]).filter(([, count]) => count), decks.totalDecks) : empty}
      </section>

      <section><h2>Archetypes</h2>
        <p class="muted">A deck can carry several tags, so the shares can add up to more than 100%.</p>
        ${decks.totalDecks ? shares(Object.entries(decks.archetypeCounts).sort((a, b) => b[1] - a[1]), decks.totalDecks) : empty}
      </section>

      <section><h2>Tournaments</h2>
        <div class="scroll"><table>
          <thead><tr><th>Date</th><th>Tournament</th><th>Deck</th><th>Record</th><th class="num">Elo</th></tr></thead>
          <tbody>${events.map((t) => html`<tr>
            <td class="nowrap">${day(t.date)}</td><td>${t.name || "—"}</td><td>${deck(t.colors, t.splash, t.archetypes)}</td>
            <td>${record(t)}</td><td class="num">${eloAfter(t)}</td></tr>`)}</tbody>
        </table></div>
      </section>

      <details><summary>All ${mine.length} matches</summary>
        <div class="scroll"><table>
          <thead><tr><th>Date</th><th>Tournament</th><th>Opponent</th><th>Score</th><th>Deck</th><th>Their deck</th><th class="num">Elo change</th></tr></thead>
          <tbody>${mine.map((m) => {
            const [me, them] = m.playerA === id ? ["A", "B"] : ["B", "A"];
            const mineScore = m[`score${me}`], theirs = m[`score${them}`];
            return html`<tr>
              <td class="nowrap">${day(m.date)}</td><td>${m.tournamentName || "—"}${m.round && `, round ${m.round}`}</td>
              <td>${playerLink(m[`player${them}`], m[`name${them}`])}</td>
              <td class="nowrap ${mineScore > theirs ? "up" : mineScore < theirs ? "down" : ""}">${mineScore > theirs ? "Win" : mineScore < theirs ? "Loss" : "Draw"} ${mineScore}-${theirs}</td>
              <td>${deck(m[`colors${me}`], m[`splash${me}`], m[`archetypes${me}`])}</td>
              <td>${deck(m[`colors${them}`], m[`splash${them}`], m[`archetypes${them}`])}</td>
              <td class="num">${delta(m[`delta${me}`], m[`est${me}`])}</td></tr>`;
          })}</tbody>
        </table></div>
      </details>`);
  }

  async function headToHead() {
    const { players, matches, standings, matchLog } = await load();
    const { rivalries, by } = App.insights(players, matches, standings, matchLog, App.computeAllTournaments(matchLog));
    const names = [...players].sort((a, b) => a.name.localeCompare(b.name));
    const select = (key, label) => html`<label>${label}
      <select name="${key}"><option value="">Choose a player</option>
        ${names.map((p) => html`<option value="${p.id}" ${params.get(key) === p.id && html`selected`}>${p.name}</option>`)}</select></label>`;
    render(main, html`<h1>Head to head</h1>
      <form class="pair">${select("a", "Player A")}${select("b", "Player B")}</form>
      <div id="result" aria-live="polite"></div>`);

    function compare() {
      const out = $("#result");
      const [a, b] = ["a", "b"].map((k) => standings.find((s) => s.id === $(`[name=${k}]`).value));
      if (!a || !b || a === b) return render(out, html`<p class="muted">Pick two different players to see their record, or start from a rivalry.</p>
        <section><h2>Most played rivalries</h2><table>
          <thead><tr><th>Players</th><th class="num">Matches</th><th>Score</th><th></th></tr></thead>
          <tbody>${rivalries.slice(0, 8).map((r) => html`<tr>
            <td>${by[r.a].name} vs ${by[r.b].name}</td><td class="num">${r.matches}</td><td class="nowrap">${r.aWins}-${r.bWins}</td>
            <td class="num"><a href="head-to-head.html?a=${encodeURIComponent(r.a)}&b=${encodeURIComponent(r.b)}">Compare</a></td></tr>`)}</tbody>
        </table></section>`);
      history.replaceState(null, "", `?a=${encodeURIComponent(a.id)}&b=${encodeURIComponent(b.id)}`);

      // Every match between the two, seen from A's side.
      const rows = matchLog.flatMap((m) => {
        const sides = m.playerA === a.id && m.playerB === b.id ? ["A", "B"]
          : m.playerB === a.id && m.playerA === b.id ? ["B", "A"] : null;
        if (!sides) return [];
        const [x, y] = sides.map((k) => ({ score: m[`score${k}`], delta: m[`delta${k}`], est: m[`est${k}`],
          deck: deck(m[`colors${k}`], m[`splash${k}`], m[`archetypes${k}`]) }));
        return [{ m, x, y }];
      }).reverse();
      const aWins = rows.filter((r) => r.x.score > r.y.score).length;
      const bWins = rows.filter((r) => r.x.score < r.y.score).length;
      const draws = rows.length - aWins - bWins;
      const games = rows.reduce(([p, q], r) => [p + r.x.score, q + r.y.score], [0, 0]);
      const side = (s, wins) => html`<div><p>${playerLink(s.id, s.name)}</p><p class="big">${wins}</p>
        <p class="muted">Elo ${Math.round(s.elo)}</p></div>`;

      render(out, html`
        <div class="versus">${side(a, aWins)}${side(b, bWins)}</div>
        ${rows.length ? html`
          ${bar([(aWins / rows.length) * 100, "win"], [(draws / rows.length) * 100, "drawn"], [(bWins / rows.length) * 100, "loss"])}
          <p class="muted">${rows.length} ${rows.length === 1 ? "match" : "matches"}, ${draws} drawn, games ${games[0]}-${games[1]}</p>
          <div class="scroll"><table>
            <thead><tr><th>Date</th><th>Score</th><th>${a.name}'s deck</th><th>${b.name}'s deck</th><th class="num">Elo change</th></tr></thead>
            <tbody>${rows.map(({ m, x, y }) => html`<tr>
              <td>${day(m.date)}${m.tournamentName && html`<br><span class="muted">${m.tournamentName}${m.round && `, round ${m.round}`}</span>`}</td>
              <td class="nowrap">${x.score}-${y.score}</td><td>${x.deck}</td><td>${y.deck}</td>
              <td class="num">${delta(x.delta, x.est)} / ${delta(y.delta, y.est)}</td></tr>`)}</tbody>
          </table></div>` : html`<p class="empty">These two haven't played each other yet.</p>`}`);
    }
    $("form").addEventListener("change", compare);
    compare();
  }

  async function archetypes() {
    const { matches } = await load();
    const stats = App.computeGlobalArchetypeStats(matches);
    render(main, html`<h1>Archetypes</h1>
      <p class="muted">A deck with several tags counts once toward each. Win rate counts every round.</p>
      <fieldset class="segmented"><legend class="sr-only">Sort by</legend>
        <label><input type="radio" name="sort" value="occurrences" checked><span>Most played</span></label>
        <label><input type="radio" name="sort" value="winRate"><span>Best win rate</span></label>
      </fieldset>
      <table><thead><tr><th>Archetype</th><th class="num">Decks</th><th class="num">Matches</th><th class="wide"></th><th class="num">Win rate</th></tr></thead><tbody></tbody></table>`);
    function rows(key) {
      const sorted = [...stats].sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1));
      render($("tbody"), sorted.length ? sorted.map((s) => html`<tr>
          <td>${s.name}</td><td class="num">${s.occurrences}</td><td class="num">${s.matches}</td>
          <td class="wide">${bar([s.winRate || 0])}</td><td class="num">${s.winRate == null ? "—" : `${Math.round(s.winRate)}%`}</td></tr>`)
        : html`<tr><td colspan="5" class="empty">No tournament recorded yet.</td></tr>`);
    }
    $(".segmented").addEventListener("change", (e) => rows(e.target.value));
    rows("occurrences");
  }

  async function settings() {
    const SAVED = "Saved in this browser (hidden)";
    render(main, html`<h1>Settings</h1>
      <p class="muted">Only people who record results need this. Reading the standings needs nothing.</p>
      <section>
        <h2>Group password</h2>
        <p>Ask the group admin for it. It stays in this browser only.</p>
        <form class="stack" data-key="password">
          <label>Password <input type="password" name="secret" autocomplete="current-password" placeholder="${store.get(KEYS.password) && SAVED}"></label>
          <div class="actions"><button class="btn primary">Save password</button><button type="button" class="btn danger" data-remove>Remove</button></div>
          <div role="status"></div>
        </form>
        ${!cfg.SUBMIT_URL && html`<p class="msg info">The password saving service is not set up on this site yet (SUBMIT_URL in config.js).</p>`}
      </section>
      <details>
        <summary>Admin: GitHub token</summary>
        <p>A token lets this browser write straight to the repository, and takes priority over the password.
          Don't enter it on a shared computer.</p>
        <form class="stack" data-key="token">
          <label>Personal access token <input type="password" name="secret" autocomplete="off" placeholder="${store.get(KEYS.token) ? SAVED : "github_pat_…"}"></label>
          <div class="actions"><button class="btn primary">Save token</button><button type="button" class="btn" data-test>Test connection</button>
            <button type="button" class="btn danger" data-remove>Remove</button></div>
          <div role="status"></div>
        </form>
        <h3>How to create it</h3>
        <ol>
          <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub's fine-grained token page</a>.</li>
          <li>Under "Repository access" choose only <code>${cfg.GITHUB_REPO}</code>.</li>
          <li>Under "Repository permissions" set "Contents" to "Read and write", and nothing else.</li>
          <li>Set an expiry date, generate it, paste it above and save.</li>
        </ol>
      </details>`);

    main.addEventListener("submit", (e) => {
      e.preventDefault();
      const { secret } = e.target.elements;
      const out = e.target.querySelector("[role=status]");
      const value = secret.value.trim();
      if (!value) return say(out, "error", "Type it in first.");
      if (!store.set(KEYS[e.target.dataset.key], value)) return say(out, "error", "This browser blocks storage, so it can't be saved.");
      secret.value = "";
      secret.placeholder = SAVED;
      say(out, "success", html`Saved. You can now <a href="new-tournament.html">record a tournament</a>.`);
    });
    main.addEventListener("click", async (e) => {
      const form = e.target.closest("form");
      if (!form) return;
      const out = form.querySelector("[role=status]");
      if (e.target.matches("[data-remove]")) {
        store.set(KEYS[form.dataset.key], "");
        form.elements.secret.placeholder = "";
        say(out, "info", "Removed from this browser.");
      }
      if (e.target.matches("[data-test]")) {
        if (!store.get(KEYS.token)) return say(out, "error", "Save a token first.");
        e.target.disabled = true;
        say(out, "info", "Testing…");
        try {
          await github("/contents/data/players.json");
          say(out, "success", `The token can read ${cfg.GITHUB_OWNER}/${cfg.GITHUB_REPO}. Write access is only confirmed by the first save.`);
        } catch (err) {
          say(out, "error", err.message);
        }
        e.target.disabled = false;
      }
    });
  }

  const page = { index, tournaments, players, player, "head-to-head": headToHead, archetypes, settings }[document.body.dataset.page];
  page().catch((err) => say(main, "error", `${err.message} Reload the page to try again.`));
})();
