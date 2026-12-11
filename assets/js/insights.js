/** Extra statistics, all derived from the match history. Pure functions, no page code. */
(function () {
  const App = window.EloApp;

  /** "W" | "D" | "L" for the player on side "A" or "B". */
  function result(m, side) {
    const diff = side === "A" ? m.scoreA - m.scoreB : m.scoreB - m.scoreA;
    return diff > 0 ? "W" : diff < 0 ? "L" : "D";
  }

  /**
   * `matchLog` and `events` come from the Elo engine; matchLog is oldest
   * first, events newest first.
   */
  function insights(players, matches, standings, matchLog, events) {
    const by = {};
    standings.forEach((s) => {
      by[s.id] = {
        id: s.id,
        name: s.name,
        form: [],
        bestStreak: 0,
        winRun: 0,
        lastChange: null,
        peak: Math.max(...s.history.map((h) => h.elo)),
        firsts: 0,
        matches: s.matches,
        opponents: {},
        colors: App.computeDeckStats(s.id, matches).colorPresenceMain,
      };
    });

    matchLog.forEach((m) => {
      [["A", "B"], ["B", "A"]].forEach(([me, them]) => {
        const p = by[m[`player${me}`]];
        const r = result(m, me);
        p.form.push(r);
        p.winRun = r === "W" ? p.winRun + 1 : 0;
        p.bestStreak = Math.max(p.bestStreak, p.winRun);
        const o = (p.opponents[m[`player${them}`]] ||= { name: m[`name${them}`], W: 0, D: 0, L: 0 });
        o[r]++;
      });
    });

    // Rating of everyone after each tournament, oldest first.
    const current = {};
    let gain = null;
    const timeline = [...events].reverse().map((t, i) => {
      t.participants.forEach((p) => {
        // A debutant's first change is an estimate from the base rating, not a real gain.
        const debut = i > 0 && !(p.id in current);
        const change = p.eloAfter - p.eloBefore;
        if (!debut && (!gain || change > gain.value)) gain = { value: change, id: p.id, event: t.name || t.date };
        current[p.id] = p.eloAfter;
        by[p.id].lastChange = change;
      });
      by[t.participants[0].id].firsts++;
      return { name: t.name, date: t.date, elo: { ...current } };
    });

    /** Everyone tied for the highest value of `key`. */
    function leaders(key) {
      const list = Object.values(by);
      const value = Math.max(0, ...list.map((p) => p[key]));
      return { value, ids: value ? list.filter((p) => p[key] === value).map((p) => p.id) : [] };
    }

    const colors = App.COLORS.map((code) => {
      let decks = 0, points = 0, played = 0;
      Object.values(by).forEach((p) => {
        const st = App.computeColorWinStats(p.id, matches).byColor[code];
        decks += p.colors[code];
        points += st.wins + st.draws / 2;
        played += st.matches;
      });
      return { code, decks, winRate: played ? (points / played) * 100 : null };
    });

    const pairs = {};
    matchLog.forEach((m) => {
      const [a, b] = [m.playerA, m.playerB].sort();
      const pair = (pairs[`${a} ${b}`] ||= { a, b, matches: 0, aWins: 0, bWins: 0 });
      const winner = m.scoreA > m.scoreB ? m.playerA : m.scoreB > m.scoreA ? m.playerB : null;
      pair.matches++;
      if (winner === a) pair.aWins++;
      if (winner === b) pair.bWins++;
    });

    return {
      by,
      timeline,
      colors,
      rivalries: Object.values(pairs).sort((x, y) => y.matches - x.matches),
      records: {
        peak: leaders("peak"),
        gain,
        streak: leaders("bestStreak"),
        firsts: leaders("firsts"),
        matches: leaders("matches"),
      },
    };
  }

  App.insights = insights;
})();
