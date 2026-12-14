/** Shared by every page: safe markup, data loading and saving, header, small view pieces. */
(function () {
  const App = window.EloApp;
  const cfg = App.CONFIG;

  // --- Markup: every ${} in html`` is escaped unless it is itself html``. ---
  class Markup {
    constructor(s) { this.s = s; }
    toString() { return this.s; }
  }
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const part = (v) =>
    v instanceof Markup ? v.s : Array.isArray(v) ? v.map(part).join("") : v == null || v === false ? "" : esc(v);
  const html = (strings, ...values) =>
    new Markup(strings.reduce((out, s, i) => out + part(values[i - 1]) + s));
  const render = (el, content) => { el.innerHTML = part(content); };
  const say = (el, type, content) => render(el, html`<p class="msg ${type}">${content}</p>`);

  // --- Browser storage (it can be unavailable, e.g. blocked by the browser). ---
  const KEYS = {
    token: "mtgelo_gh_token",
    password: "mtgelo_group_password",
    months: "elo.standings.activeMonths",
    draft: "mtgelo_draft",
    event: "mtgelo_event",
  };
  const store = {
    get(key) { try { return localStorage.getItem(key) || ""; } catch { return ""; } },
    set(key, value) {
      try {
        if (value) localStorage.setItem(key, value);
        else localStorage.removeItem(key);
        return true;
      } catch { return false; }
    },
  };

  // --- Dates ---
  const today = () => new Date().toLocaleDateString("sv"); // local YYYY-MM-DD
  const day = (d) =>
    d ? new Date(`${d}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";
  const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  // --- Data ---
  async function load() {
    const [players, matches] = await Promise.all(
      ["players", "matches"].map(async (name) => {
        const res = await fetch(`data/${name}.json`, { cache: "no-store" });
        if (!res.ok) throw new Error(`Could not load data/${name}.json (status ${res.status}).`);
        return res.json();
      })
    );
    return { players, matches, ...App.computeStandings(players, matches, cfg) };
  }

  // --- Saving ---
  /** "github" (token in this browser) | "worker" (group password) | null */
  const mode = () =>
    store.get(KEYS.token) ? "github" : cfg.SUBMIT_URL && store.get(KEYS.password) ? "worker" : null;

  async function github(path, init) {
    const res = await fetch(`https://api.github.com/repos/${cfg.GITHUB_OWNER}/${cfg.GITHUB_REPO}${path}`, {
      ...init,
      cache: "no-store",
      headers: { Authorization: `Bearer ${store.get(KEYS.token)}`, Accept: "application/vnd.github+json" },
    });
    if (res.ok) return res.json();
    if (res.status === 401 || res.status === 403) throw new Error("Invalid token or missing permissions. Check Settings.");
    if (res.status === 409 || res.status === 422) throw new Error("The data changed while saving. Press Save again.");
    throw new Error(`GitHub answered with status ${res.status}. Check the token and config.js.`);
  }

  /** Appends the items not stored yet, so saving again after a half-finished save is safe. */
  async function append(file, items, message, check) {
    const path = `/contents/data/${file}.json`;
    const { content, sha } = await github(`${path}?ref=${encodeURIComponent(cfg.GITHUB_BRANCH)}`);
    const bytes = Uint8Array.from(atob(content.replace(/\s/g, "")), (c) => c.charCodeAt(0));
    const stored = JSON.parse(new TextDecoder().decode(bytes));
    const byId = new Map(stored.map((x) => [x.id, JSON.stringify(x)]));
    const fresh = items.filter((x) => {
      if (!byId.has(x.id)) return true;
      if (byId.get(x.id) !== JSON.stringify(x)) throw new Error("This was already saved with different data. Fix it on GitHub.");
      return false;
    });
    if (!fresh.length) return;
    check?.(stored, fresh);
    const out = new TextEncoder().encode(JSON.stringify([...stored, ...fresh], null, 2) + "\n");
    await github(path, {
      method: "PUT",
      body: JSON.stringify({
        message,
        sha,
        branch: cfg.GITHUB_BRANCH,
        content: btoa(Array.from(out, (b) => String.fromCharCode(b)).join("")),
      }),
    });
  }

  function noSameName(stored, fresh) {
    const names = new Set(stored.map((p) => p.name.trim().toLowerCase()));
    const twin = fresh.find((p) => names.has(p.name.toLowerCase()));
    if (twin) throw new Error(`A player named "${twin.name}" already exists. Reload the page and pick them from the list.`);
  }

  async function save({ players = [], matches = [] }) {
    if (mode() === "github") {
      if (players.length) {
        const names = players.map((p) => p.name).join(", ");
        await append("players", players, `New players: ${names}`, noSameName);
      }
      if (matches.length) {
        const m = matches[0];
        const rounds = new Set(matches.map((x) => x.round)).size;
        const label = m.tournamentName ? ` "${m.tournamentName}"` : "";
        await append("matches", matches, `Tournament${label} on ${m.date}: ${matches.length} matches, ${rounds} rounds`);
      }
      return;
    }
    let res;
    try {
      res = await fetch(cfg.SUBMIT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: store.get(KEYS.password), newPlayers: players, newMatches: matches }),
      });
    } catch {
      throw new Error("Could not reach the saving service. Check your connection and try again.");
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error("Wrong group password. Change it in Settings.");
    if (!res.ok || !data.ok) throw new Error(data.error || `Save failed (status ${res.status}).`);
  }

  // --- Mana colors. Original glyphs, not Wizards' artwork. ---
  const COLOR_META = {
    W: { name: "White", hex: "#f8f6d8", fg: "#3a3a2a" },
    U: { name: "Blue", hex: "#0e68ab", fg: "#ffffff" },
    B: { name: "Black", hex: "#26221f", fg: "#ffffff" },
    R: { name: "Red", hex: "#d3202a", fg: "#ffffff" },
    G: { name: "Green", hex: "#00733e", fg: "#ffffff" },
  };
  const GLYPHS = {
    W: () => html`<circle cx="50" cy="50" r="13"/>${[0, 45, 90, 135, 180, 225, 270, 315].map(
      (a) => html`<rect x="46.5" y="9" width="7" height="17" rx="3.5" transform="rotate(${a} 50 50)"/>`)}`,
    U: () => html`<path d="M50 13C64 34 74 48 74 62C74 79 63 90 50 90C37 90 26 79 26 62C26 48 36 34 50 13Z"/>`,
    B: (m) => html`<ellipse cx="50" cy="42" rx="27" ry="24"/><rect x="33" y="56" width="34" height="26" rx="9"/>
      <g fill="${m.hex}"><circle cx="39" cy="40" r="7"/><circle cx="61" cy="40" r="7"/>
      <rect x="44" y="64" width="4" height="10"/><rect x="52" y="64" width="4" height="10"/></g>`,
    R: () => html`<path d="M50 8C66 26 74 42 74 58C74 78 64 92 50 92C36 92 26 78 26 58C26 46 32 36 40 28C40 40 46 42 46 34C46 24 44 16 50 8Z"/>`,
    G: () => html`<circle cx="50" cy="39" r="26"/><rect x="44" y="59" width="12" height="27" rx="3"/>`,
  };
  function colorIcon(code, splash) {
    const m = COLOR_META[code];
    if (!m) return "";
    const name = splash ? `${m.name} (splash)` : m.name;
    return html`<svg class="pip${splash ? " splash" : ""}" viewBox="0 0 100 100" role="img" aria-label="${name}">
      <title>${name}</title><circle class="pip-ring" cx="50" cy="50" r="47" fill="${m.hex}"/><g fill="${m.fg}">${GLYPHS[code](m)}</g></svg>`;
  }

  // --- View pieces ---
  function deck(main = [], splash = [], tags = []) {
    return html`<span class="pips">${main.map((c) => colorIcon(c))}${splash.map((c) => colorIcon(c, true))}</span>
      ${tags.length ? html`<span class="tags">${tags.join(" + ")}</span>` : !main.length && !splash.length && "—"}`;
  }

  const playerLink = (id, name) => html`<a href="player.html?id=${encodeURIComponent(id)}">${name}</a>`;

  function newBadge(stats) {
    if (!stats?.provisional) return "";
    const margin = cfg.NEW_PLAYER_PRIOR_SD > 0 ? cfg.NEW_PLAYER_PRIOR_SD : 100;
    return html` <span class="badge" title="First event only: an estimate (±${margin}), official after the second event">new ±${margin}</span>`;
  }

  /** Signed Elo change. `estimated`: a debutant's match, which has no per-match change. */
  function delta(value, estimated) {
    if (estimated) return html`<span class="muted" title="First event: rated once the tournament is over">est.</span>`;
    const n = Math.round(value * 10) / 10;
    return html`<span class="${n > 0 ? "up" : n < 0 ? "down" : "muted"}">${n > 0 ? "+" : ""}${n.toFixed(1)}</span>`;
  }

  const record = (x) => `${x.wins}-${x.draws}-${x.losses}`;
  const winRate = (x) => (x.matches ? `${Math.round(((x.wins + x.draws / 2) / x.matches) * 100)}%` : "—");

  /** Rating after a tournament, with the change under it. */
  const eloAfter = (x) => html`${Math.round(x.eloAfter)}<span class="change">${delta(x.eloAfter - x.eloBefore)}</span>`;

  /** Stacked horizontal bar: segments are [percent, className]. */
  function bar(...segments) {
    let x = 0;
    return html`<svg class="bar" aria-hidden="true">${segments.map(([pct, cls = ""]) => {
      const rect = html`<rect class="${cls}" x="${x}%" width="${pct}%" height="100%"/>`;
      x += pct;
      return rect;
    })}</svg>`;
  }

  /** One tournament: final standings plus round-by-round results. */
  function tournament(t, roundsOpen) {
    return html`
      <div class="scroll"><table>
        <thead><tr><th class="num">#</th><th>Player</th><th>Deck</th><th>Record</th><th class="num">Elo</th></tr></thead>
        <tbody>${t.participants.map((p, i) => html`<tr>
          <td class="num">${i + 1}</td><td>${playerLink(p.id, p.name)}</td>
          <td>${deck(p.colors, p.splash, p.archetypes)}</td><td>${record(p)}</td>
          <td class="num">${eloAfter(p)}</td></tr>`)}</tbody>
      </table></div>
      <details ${roundsOpen && html`open`}>
        <summary>Round by round</summary>
        <div class="scroll"><table>
          <thead><tr><th class="num">Round</th><th>Match</th><th>Score</th><th class="num">Elo change</th></tr></thead>
          <tbody>${t.rounds.map((m) => html`<tr>
            <td class="num">${m.round || "—"}</td>
            <td><span class="${m.scoreA > m.scoreB && "winner"}">${playerLink(m.playerA, m.nameA)}</span>
              vs <span class="${m.scoreB > m.scoreA && "winner"}">${playerLink(m.playerB, m.nameB)}</span></td>
            <td class="nowrap">${m.scoreA}-${m.scoreB}</td>
            <td class="num">${delta(m.deltaA, m.estA)} / ${delta(m.deltaB, m.estB)}</td></tr>`)}</tbody>
        </table></div>
      </details>`;
  }

  const tournamentFacts = (t) => {
    const rounds = new Set(t.rounds.map((r) => r.round)).size;
    return `${day(t.date)}, ${t.participants.length} players, ${rounds} ${rounds === 1 ? "round" : "rounds"}`;
  };

  // --- Header ---
  const NAV = [
    ["index", "Standings"], ["tournaments", "Tournaments"], ["players", "Players"],
    ["head-to-head", "Head to head"], ["archetypes", "Archetypes"], ["settings", "Settings"],
  ];
  const page = document.body.dataset.page;
  const current = (id) => (id === page || (id === "players" && page === "player")) && html`aria-current="page"`;
  render(document.querySelector("header"), html`
    <a class="brand" href="index.html"><span class="pips" aria-hidden="true">${Object.keys(COLOR_META).map((c) => colorIcon(c))}</span>${cfg.SITE_NAME}</a>
    <a class="btn primary" href="new-tournament.html" ${current("new-tournament")}>New tournament</a>
    <nav aria-label="Main">${NAV.map(([id, label]) => html`<a href="${id}.html" ${current(id)}>${label}</a>`)}</nav>`);

  Object.assign(App, {
    html, render, say, KEYS, store, today, day, newId, load, mode, github, save,
    COLOR_META, colorIcon, deck, playerLink, newBadge, delta, record, winRate, bar, eloAfter, tournament, tournamentFacts,
  });
  document.querySelector("nav [aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
})();
