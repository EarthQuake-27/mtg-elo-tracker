/** Shared by the two ways of adding a tournament: roster, scores, deck editor, saved match format. */
(function (App) {
  const { html, render, load, colorIcon, COLORS, COLOR_META, CONFIG: cfg } = App;
  const SCORES = [["2-0", "2-1", "1-0"], ["1-1", "0-0"], ["0-2", "1-2", "0-1"]];

  let loaded;
  /** Saved players (most recently active first) and every archetype tag seen so far. */
  const roster = () => (loaded ||= load().then(({ players, matches, matchLog }) => {
    const last = {};
    matchLog.forEach((m) => { last[m.playerA] = last[m.playerB] = m.date; });
    const known = players.map((p) => ({ id: p.id, name: p.name }))
      .sort((a, b) => (last[b.id] || "").localeCompare(last[a.id] || "") || a.name.localeCompare(b.name));
    const used = matches.flatMap((m) => [...(m.archetypesA || []), ...(m.archetypesB || [])]);
    const tagNames = [...new Map([...used, ...cfg.DEFAULT_ARCHETYPES].map((t) => [t.toLowerCase(), t])).values()]
      .sort((a, b) => a.localeCompare(b));
    return { known, tagNames };
  }));

  const clean = (name) => name.trim().replace(/\s+/g, " ");
  /** The player with this name, whatever the capitals, in any of the lists. */
  const byName = (name, ...lists) => lists.flat().find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
  const person = ({ id, name, isNew }) => ({ id, name, isNew: !!isNew, main: [], splash: [], tags: [] });

  /** Toggle chips: saved players, then the newcomers of this tournament. */
  const chips = (known, people) =>
    [...known, ...people.filter((p) => !known.some((k) => k.id === p.id))].map((p) => html`
      <label class="chip"><input type="checkbox" name="who" value="${p.id}" ${people.some((x) => x.id === p.id) && html`checked`}><span>${p.name}</span></label>`);

  /** Score buttons. The score reads first player - second player. */
  const scores = (group, chosen, first, second) => html`<div class="scores">
    ${[`${first} wins`, "Draw", `${second} wins`].map((title, i) => html`<div><span class="muted">${title}</span><div>
      ${SCORES[i].map((s) => html`<label class="chip"><input type="radio" name="${group}" value="${s}" ${chosen === s && html`checked`}><span>${s}</span></label>`)}
    </div></div>`)}</div>`;

  /**
   * Colors, splash and archetypes for each person, edited in place. `el` needs an id.
   * Listeners are assigned (not added), so drawing again does not double them.
   */
  function deckEditor(el, people, tagNames, onChange) {
    const tagList = (p) => p.tags.map((t) => html`
      <button type="button" class="chip" data-untag="${t}" aria-label="Remove ${t}">${t} <span aria-hidden="true">×</span></button>`);
    const colorRow = (p, key, legend) => html`<fieldset class="colors" data-colors="${key}"><legend>${legend}</legend>
      ${COLORS.map((c) => html`<label title="${COLOR_META[c].name}">
        <input type="checkbox" value="${c}" ${p[key].includes(c) && html`checked`}>${colorIcon(c)}<span class="sr-only">${COLOR_META[c].name}</span></label>`)}
    </fieldset>`;

    render(el, html`${people.map((p) => html`
      <section class="deck" data-person="${p.id}">
        <h3>${p.name} ${p.isNew && html`<span class="badge">new player</span>`}</h3>
        ${colorRow(p, "main", "Colors")}
        ${colorRow(p, "splash", `Splash (up to ${cfg.MAX_SPLASH_COLORS})`)}
        <div class="tagging">
          <label>Archetypes <input list="${el.id}-tags" maxlength="40" data-tag placeholder="e.g. Control, then Enter"></label>
          <div class="chips">${tagList(p)}</div>
        </div>
      </section>`)}
      <datalist id="${el.id}-tags">${tagNames.map((t) => html`<option value="${t}"></option>`)}</datalist>`);

    const personOf = (target) => people.find((p) => p.id === target.closest("[data-person]").dataset.person);

    /** A color is either main or splash, and splash is capped. */
    function lock(section) {
      const p = personOf(section);
      section.querySelectorAll("[data-colors=splash] input").forEach((box) => {
        box.checked = p.splash.includes(box.value);
        box.disabled = p.main.includes(box.value) || (!box.checked && p.splash.length >= cfg.MAX_SPLASH_COLORS);
      });
    }

    function addTags(input) {
      const p = personOf(input);
      input.value.split(",").map((t) => t.trim()).filter(Boolean).forEach((typed) => {
        const t = tagNames.find((x) => x.toLowerCase() === typed.toLowerCase()) || typed;
        if (p.tags.length < 5 && !p.tags.some((x) => x.toLowerCase() === t.toLowerCase())) p.tags.push(t);
      });
      input.value = "";
      // Redraw only the tags: replacing the whole form here would swallow the click that caused the blur.
      render(input.closest(".tagging").querySelector(".chips"), tagList(p));
      onChange();
    }

    el.querySelectorAll("[data-person]").forEach(lock);

    el.onclick = (e) => {
      const button = e.target.closest("[data-untag]");
      if (!button) return;
      const p = personOf(button);
      p.tags = p.tags.filter((t) => t !== button.dataset.untag);
      render(button.parentElement, tagList(p));
      onChange();
    };
    el.onchange = (e) => {
      if (e.target.matches("[data-tag]")) return addTags(e.target);
      const colors = e.target.closest("[data-colors]");
      if (!colors) return;
      const p = personOf(colors);
      const key = colors.dataset.colors;
      const chosen = new Set(p[key]);
      e.target.checked ? chosen.add(e.target.value) : chosen.delete(e.target.value);
      p[key] = COLORS.filter((c) => chosen.has(c));
      if (key === "main") p.splash = p.splash.filter((c) => !p.main.includes(c));
      lock(colors.closest("[data-person]"));
      onChange();
    };
    el.onkeydown = (e) => {
      if (e.key !== "Enter" || !e.target.matches("[data-tag]")) return;
      e.preventDefault();
      addTags(e.target);
    };
  }

  /** One row of data/matches.json. `n` counts matches across the whole tournament. */
  function record(tournament, round, n, a, b, score) {
    const [scoreA, scoreB] = score.split("-").map(Number);
    return {
      id: `${tournament.tid}_r${round}_${n}`,
      date: tournament.date,
      tournamentId: tournament.tid,
      tournamentName: tournament.name.trim(),
      round,
      playerA: a.id,
      playerB: b.id,
      scoreA,
      scoreB,
      colorsA: a.main,
      colorsB: b.main,
      splashA: a.splash,
      splashB: b.splash,
      archetypesA: a.tags,
      archetypesB: b.tags,
      note: "",
    };
  }

  App.form = { roster, clean, byName, person, chips, scores, deckEditor, record };
})(window.EloApp);
