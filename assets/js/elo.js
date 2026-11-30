/**
 * Elo calculation engine. Pure JS, no dependencies.
 *
 * Rules:
 * - Match score: win = 1, draw (1-1 or 0-0) = 0.5, loss = 0.
 * - Standard K-factor (CONFIG.BASE_K), reduced to 90%
 *   (SINGLE_GAME_K_MULTIPLIER) when a match ends 1-0 / 0-1 (a single game
 *   played, less representative than a full Bo3).
 * - Players who join after the very first event have no rating during
 *   their first event: at its end they get an estimated level
 *   (CONFIG.NEW_PLAYER_PRIOR_SD controls how far it can stray from
 *   BASE_ELO) and are flagged "provisional" until their second event.
 * - Elo is NEVER stored: it is always recomputed from scratch by replaying
 *   the whole match history in chronological order. This guarantees that
 *   the standings and stats are always consistent with data/matches.json.
 */
(function (window) {
  const COLORS = ["W", "U", "B", "R", "G"];

  const COLOR_META = {
    W: { name: "White", hex: "#f8f6d8", text: "#3a3a2a" },
    U: { name: "Blue", hex: "#0e68ab", text: "#ffffff" },
    B: { name: "Black", hex: "#26221f", text: "#ffffff" },
    R: { name: "Red", hex: "#d3202a", text: "#ffffff" },
    G: { name: "Green", hex: "#00733e", text: "#ffffff" },
  };

  // Simple original glyphs (not Wizards' official mana symbol artwork) that
  // evoke each color the way the real mana symbols do: a sun, a droplet, a
  // skull, a flame, a tree. `fg` is the icon color (COLOR_META.text, chosen
  // for contrast against the color's own background), `bg` is that same
  // background, used to punch "holes" (skull eyes/teeth) through the icon.
  const COLOR_ICON_BUILDERS = {
    W: (fg) => `
      <circle cx="50" cy="50" r="13" fill="${fg}"/>
      <g stroke="${fg}" stroke-width="7" stroke-linecap="round">
        <line x1="50" y1="9" x2="50" y2="25"/>
        <line x1="50" y1="9" x2="50" y2="25" transform="rotate(45 50 50)"/>
        <line x1="50" y1="9" x2="50" y2="25" transform="rotate(90 50 50)"/>
        <line x1="50" y1="9" x2="50" y2="25" transform="rotate(135 50 50)"/>
        <line x1="50" y1="9" x2="50" y2="25" transform="rotate(180 50 50)"/>
        <line x1="50" y1="9" x2="50" y2="25" transform="rotate(225 50 50)"/>
        <line x1="50" y1="9" x2="50" y2="25" transform="rotate(270 50 50)"/>
        <line x1="50" y1="9" x2="50" y2="25" transform="rotate(315 50 50)"/>
      </g>`,
    U: (fg) => `<path d="M50 13 C64 34 74 48 74 62 C74 79 63 90 50 90 C37 90 26 79 26 62 C26 48 36 34 50 13 Z" fill="${fg}"/>`,
    B: (fg, bg) => `
      <ellipse cx="50" cy="42" rx="27" ry="24" fill="${fg}"/>
      <rect x="33" y="56" width="34" height="26" rx="9" fill="${fg}"/>
      <circle cx="39" cy="40" r="7" fill="${bg}"/>
      <circle cx="61" cy="40" r="7" fill="${bg}"/>
      <rect x="44" y="64" width="4" height="10" fill="${bg}"/>
      <rect x="52" y="64" width="4" height="10" fill="${bg}"/>`,
    R: (fg) => `<path d="M50 8 C66 26 74 42 74 58 C74 78 64 92 50 92 C36 92 26 78 26 58 C26 46 32 36 40 28 C40 40 46 42 46 34 C46 24 44 16 50 8 Z" fill="${fg}"/>`,
    G: (fg) => `<circle cx="50" cy="39" r="26" fill="${fg}"/><rect x="44" y="59" width="12" height="27" rx="3" fill="${fg}"/>`,
  };

  /** Returns a self-contained <svg> (circular color background + glyph) for
   *  a WUBRG color code, ready to drop into any fixed-size wrapper. */
  function colorIconSvg(code) {
    const meta = COLOR_META[code];
    if (!meta) return "";
    const builder = COLOR_ICON_BUILDERS[code];
    const icon = builder ? builder(meta.text, meta.hex) : "";
    // White's fill is so close to the page background that a faint border
    // leaves its circle with no visible edge, making it look different
    // from the vividly-colored circles (which look crisply bounded from
    // their fill color alone). Darken white's border color for visibility
    // -- but keep stroke-width IDENTICAL for every color, since SVG draws
    // a stroke straddling the path: a thicker stroke on the same radius
    // would bleed further outward and make that circle a hair bigger than
    // the rest, which is exactly the kind of mismatch we're trying to fix.
    // A pure-black stroke would itself vanish against a dark background
    // for the Black icon, so every color uses a theme-neutral mid-gray
    // ring instead (white gets a stronger, darker one -- see above).
    const strokeColor = code === "W" ? "rgba(0,0,0,0.45)" : "rgba(128,128,128,0.55)";
    return `<svg viewBox="0 0 100 100" width="100%" height="100%" style="display:block;" aria-hidden="true">
      <circle cx="50" cy="50" r="47" fill="${meta.hex}" stroke="${strokeColor}" stroke-width="3"></circle>
      ${icon}
    </svg>`;
  }

  function expectedScore(ra, rb) {
    return 1 / (1 + Math.pow(10, (rb - ra) / 400));
  }

  function matchOutcome(scoreA, scoreB) {
    if (scoreA > scoreB) return { sa: 1, sb: 0 };
    if (scoreA < scoreB) return { sa: 0, sb: 1 };
    return { sa: 0.5, sb: 0.5 };
  }

  function kFactorForMatch(scoreA, scoreB, cfg) {
    const totalGames = scoreA + scoreB;
    if (totalGames === 1) return cfg.BASE_K * cfg.SINGLE_GAME_K_MULTIPLIER;
    return cfg.BASE_K;
  }

  function sortMatches(matches) {
    return [...matches].sort((a, b) => {
      const da = new Date(a.date).getTime();
      const db = new Date(b.date).getTime();
      if (da !== db) return da - db;
      return (a.id || "").localeCompare(b.id || "");
    });
  }

  function emptyColorCounts() {
    return { W: 0, U: 0, B: 0, R: 0, G: 0 };
  }

  const LN10_OVER_400 = Math.log(10) / 400;

  /** An "event" is one tournament; a legacy match without a tournamentId is its own event. */
  function eventKeyOf(m) {
    return m.tournamentId || `standalone:${m.id}`;
  }

  /**
   * Estimates the level of players who are playing their FIRST event, from
   * the results of that event alone: the rating that best explains their
   * score given the strength of the opponents they faced, pulled towards
   * BASE_ELO (a Gaussian prior with standard deviation NEW_PLAYER_PRIOR_SD),
   * because a handful of games says little. Debutants facing each other are
   * estimated jointly. Opponents who are not debutants count with the
   * rating they had when the event started (nobody has been updated yet).
   */
  function estimateDebutRatings(debutants, eventMatches, statsById, cfg) {
    const base = cfg.BASE_ELO;
    const sigma = cfg.NEW_PLAYER_PRIOR_SD > 0 ? cfg.NEW_PLAYER_PRIOR_SD : 100;
    const priorPrecision = 1 / (sigma * sigma);

    const rows = {};
    const est = {};
    debutants.forEach((id) => {
      est[id] = base;
      rows[id] = [];
    });
    eventMatches.forEach((m) => {
      const w = kFactorForMatch(m.scoreA, m.scoreB, cfg) / cfg.BASE_K; // 1, or the single-game multiplier
      const { sa, sb } = matchOutcome(m.scoreA, m.scoreB);
      if (debutants.has(m.playerA)) rows[m.playerA].push({ opp: m.playerB, s: sa, w });
      if (debutants.has(m.playerB)) rows[m.playerB].push({ opp: m.playerA, s: sb, w });
    });
    const oppRating = (id) => (debutants.has(id) ? est[id] : statsById[id].elo);

    for (let sweep = 0; sweep < 50; sweep++) {
      let maxMove = 0;
      debutants.forEach((id) => {
        let v = est[id];
        for (let it = 0; it < 30; it++) {
          let grad = -(v - base) * priorPrecision;
          let hess = priorPrecision;
          rows[id].forEach(({ opp, s, w }) => {
            const e = expectedScore(v, oppRating(opp));
            grad += w * (s - e) * LN10_OVER_400;
            hess += w * e * (1 - e) * LN10_OVER_400 * LN10_OVER_400;
          });
          const step = grad / hess;
          v += step;
          if (Math.abs(step) < 1e-7) break;
        }
        maxMove = Math.max(maxMove, Math.abs(v - est[id]));
        est[id] = v;
      });
      if (maxMove < 1e-6) break;
    }
    return est;
  }

  /**
   * Recomputes standings, stats and Elo history for every player from the
   * player list and the match history.
   *
   * Founders (everyone who played the very first event) start at BASE_ELO
   * and are rated match by match. Anyone who joins later is a "debutant"
   * during their first event: they have no rating while it is being played;
   * at the end of the event they are assigned an estimated level (see
   * estimateDebutRatings) and flagged `provisional` (shown as "new ±100")
   * until they have played a second event, after which they are rated like
   * everybody else. Veterans facing a debutant are updated against that
   * estimated level, not against a blind BASE_ELO.
   */
  function computeStandings(players, matches, cfg) {
    const statsById = {};

    players.forEach((p) => {
      statsById[p.id] = {
        id: p.id,
        name: p.name,
        joined: p.joined || null,
        elo: cfg.BASE_ELO,
        wins: 0,
        losses: 0,
        draws: 0,
        matches: 0,
        events: 0, // distinct tournaments played (a legacy standalone match counts as one)
        provisional: false, // true while the rating is only an estimate (first event played, no second yet)
        gamesWon: 0,
        gamesLost: 0,
        history: [{ date: p.joined || null, elo: cfg.BASE_ELO, matchId: null, delta: 0 }],
      };
    });

    const matchLog = [];
    const skipped = [];
    const valid = [];
    sortMatches(matches).forEach((m) => {
      if (statsById[m.playerA] && statsById[m.playerB]) valid.push(m);
      else skipped.push(m);
    });

    // Group into events (in chronological order of their first match);
    // inside an event the rounds are played in order.
    const eventMap = new Map();
    valid.forEach((m) => {
      const key = eventKeyOf(m);
      if (!eventMap.has(key)) eventMap.set(key, []);
      eventMap.get(key).push(m);
    });
    const eventList = Array.from(eventMap.values()).map((list) =>
      list.slice().sort((a, b) => (a.round || 0) - (b.round || 0))
    );

    // Index of each player's first event (0 = the very first event of the group).
    const firstEvent = {};
    eventList.forEach((list, ei) => {
      list.forEach((m) => {
        [m.playerA, m.playerB].forEach((id) => {
          if (firstEvent[id] === undefined) firstEvent[id] = ei;
        });
      });
    });

    eventList.forEach((evMatches, ei) => {
      const debutants = new Set();
      evMatches.forEach((m) => {
        [m.playerA, m.playerB].forEach((id) => {
          if (ei > 0 && firstEvent[id] === ei) debutants.add(id);
        });
      });
      const est = debutants.size ? estimateDebutRatings(debutants, evMatches, statsById, cfg) : {};

      // The round at which each debutant's estimated rating is assigned.
      const lastRound = {};
      evMatches.forEach((m, i) => {
        if (debutants.has(m.playerA)) lastRound[m.playerA] = i;
        if (debutants.has(m.playerB)) lastRound[m.playerB] = i;
      });

      evMatches.forEach((m, i) => {
        const stA = statsById[m.playerA];
        const stB = statsById[m.playerB];
        const debA = debutants.has(m.playerA);
        const debB = debutants.has(m.playerB);

        // Level each side is "worth" in this match: the estimate for debutants.
        const levelA = debA ? est[m.playerA] : stA.elo;
        const levelB = debB ? est[m.playerB] : stB.elo;
        const ea = expectedScore(levelA, levelB);
        const eb = 1 - ea;
        const { sa, sb } = matchOutcome(m.scoreA, m.scoreB);
        const k = kFactorForMatch(m.scoreA, m.scoreB, cfg);

        // before/after as displayed: a debutant stays at BASE_ELO until their
        // last round of the event, where the estimated rating is assigned.
        function side(id, st, isDebutant, s, e) {
          if (!isDebutant) {
            const d = k * (s - e);
            return { before: st.elo, after: st.elo + d, delta: d };
          }
          const after = lastRound[id] === i ? est[id] : st.elo;
          return { before: st.elo, after, delta: after - st.elo };
        }
        const A = side(m.playerA, stA, debA, sa, ea);
        const B = side(m.playerB, stB, debB, sb, eb);

        if (!debA) stA.elo = A.after;
        if (!debB) stB.elo = B.after;

        stA.matches++;
        stB.matches++;
        stA.gamesWon += m.scoreA;
        stA.gamesLost += m.scoreB;
        stB.gamesWon += m.scoreB;
        stB.gamesLost += m.scoreA;

        if (sa === 1) {
          stA.wins++;
          stB.losses++;
        } else if (sa === 0) {
          stA.losses++;
          stB.wins++;
        } else {
          stA.draws++;
          stB.draws++;
        }

        stA.history.push({ date: m.date, elo: A.after, matchId: m.id, delta: A.delta });
        stB.history.push({ date: m.date, elo: B.after, matchId: m.id, delta: B.delta });

        matchLog.push({
          ...m,
          nameA: stA.name,
          nameB: stB.name,
          deltaA: A.delta,
          deltaB: B.delta,
          eloABefore: A.before,
          eloBBefore: B.before,
          eloAAfter: A.after,
          eloBAfter: B.after,
          estA: debA, // true: A is a debutant (first event) -> no per-match delta, rating assigned at event end
          estB: debB,
        });
      });

      // The estimated rating becomes the debutants' current rating.
      debutants.forEach((id) => {
        statsById[id].elo = est[id];
      });
      // Count the event for everyone who played it.
      const played = new Set();
      evMatches.forEach((m) => {
        played.add(m.playerA);
        played.add(m.playerB);
      });
      played.forEach((id) => {
        statsById[id].events++;
      });
    });

    Object.values(statsById).forEach((s) => {
      s.provisional = firstEvent[s.id] > 0 && s.events === 1;
    });

    const standings = Object.values(statsById).sort((a, b) => b.elo - a.elo);

    return { standings, matchLog, skipped };
  }

  /**
   * Deck stats must be computed per DECK, not per game: in a tournament the
   * same player uses the same deck across several rounds, and counting
   * colors once per round would weight that deck more heavily than a
   * player who only played one round with theirs.
   *
   * A "deck" is identified by (tournamentId, playerId); matches without a
   * tournamentId (legacy, entered one at a time) each count as their own
   * deck.
   *
   * Splash colors are tracked separately from main colors: the "colors per
   * deck" distribution (mono/2-color/3-color/...) is based on main colors
   * only, so a 2-color deck with a splash is still counted as a 2-color
   * deck, distinct from an actual 3-color deck.
   *
   * Archetypes are tags, not a single label: a deck can carry several
   * (e.g. "Reanimator" + "Control"), and each tag is counted on its own so
   * archetypes stay comparable across decks instead of every combination
   * forming its own one-off category.
   */
  function computeDeckStats(playerId, matches) {
    const deckMap = new Map();

    matches.forEach((m) => {
      let main = null;
      let splash = null;
      let archetypes = null;
      if (m.playerA === playerId) {
        main = m.colorsA;
        splash = m.splashA;
        archetypes = m.archetypesA;
      } else if (m.playerB === playerId) {
        main = m.colorsB;
        splash = m.splashB;
        archetypes = m.archetypesB;
      } else {
        return;
      }

      const key = m.tournamentId ? `t:${m.tournamentId}` : `m:${m.id}`;
      if (!deckMap.has(key)) {
        deckMap.set(key, {
          main: Array.from(new Set(main || [])),
          splash: Array.from(new Set(splash || [])),
          // Each archetype tag is tracked independently: a "Reanimator +
          // Control" deck counts once toward Reanimator AND once toward
          // Control, rather than forming its own "Reanimator-Control"
          // bucket that couldn't be compared to either.
          archetypes: Array.from(new Set((archetypes || []).map((a) => a.trim()).filter(Boolean))),
        });
      }
    });

    const decks = Array.from(deckMap.values());
    const totalDecks = decks.length;
    const colorPresenceMain = emptyColorCounts();
    const colorPresenceSplash = emptyColorCounts();
    const colorCountHist = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const archetypeCounts = {};
    let splashDeckCount = 0;

    decks.forEach(({ main, splash, archetypes }) => {
      main.forEach((c) => {
        if (colorPresenceMain[c] != null) colorPresenceMain[c]++;
      });
      splash.forEach((c) => {
        if (colorPresenceSplash[c] != null) colorPresenceSplash[c]++;
      });
      if (splash.length > 0) splashDeckCount++;
      const n = Math.min(main.length, 5);
      colorCountHist[n]++;

      if (archetypes.length === 0) {
        archetypeCounts.Unspecified = (archetypeCounts.Unspecified || 0) + 1;
      } else {
        archetypes.forEach((a) => {
          archetypeCounts[a] = (archetypeCounts[a] || 0) + 1;
        });
      }
    });

    return { totalDecks, colorPresenceMain, colorPresenceSplash, colorCountHist, splashDeckCount, archetypeCounts };
  }

  /**
   * Win rate per color: unlike deck presence (deduped per tournament),
   * this counts every ROUND actually played, since each round is an
   * independent game result. A color counts toward a round if it was
   * either a main or a splash color of that player's deck for that match.
   */
  function computeColorWinStats(playerId, matches) {
    const byColor = {};
    COLORS.forEach((c) => {
      byColor[c] = { wins: 0, draws: 0, losses: 0, matches: 0 };
    });

    matches.forEach((m) => {
      let myColors = null;
      let sa = null;
      if (m.playerA === playerId) {
        myColors = [...(m.colorsA || []), ...(m.splashA || [])];
        sa = m.scoreA > m.scoreB ? 1 : m.scoreA < m.scoreB ? 0 : 0.5;
      } else if (m.playerB === playerId) {
        myColors = [...(m.colorsB || []), ...(m.splashB || [])];
        sa = m.scoreB > m.scoreA ? 1 : m.scoreB < m.scoreA ? 0 : 0.5;
      } else {
        return;
      }

      Array.from(new Set(myColors)).forEach((c) => {
        const st = byColor[c];
        if (!st) return;
        st.matches++;
        if (sa === 1) st.wins++;
        else if (sa === 0) st.losses++;
        else st.draws++;
      });
    });

    const winRate = {};
    const matchCounts = {};
    COLORS.forEach((c) => {
      const st = byColor[c];
      matchCounts[c] = st.matches;
      winRate[c] = st.matches > 0 ? ((st.wins + st.draws * 0.5) / st.matches) * 100 : null;
    });

    return { byColor, winRate, matchCounts };
  }

  /**
   * One row per tournament a player took part in (most recent first),
   * aggregating that tournament's rounds into a single record (e.g.
   * "3-0") plus the Elo the player had right before the tournament and
   * right after it -- reusing the before/after Elo already attached to
   * each match by computeStandings, so no extra history lookup is needed.
   * Matches without a tournamentId (legacy, entered one at a time) each
   * form their own one-round "tournament".
   */
  function computeTournamentSummaries(playerId, matchLog) {
    const groups = new Map();

    matchLog.forEach((m) => {
      let isA;
      if (m.playerA === playerId) isA = true;
      else if (m.playerB === playerId) isA = false;
      else return;

      const key = m.tournamentId || `standalone:${m.id}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          tournamentId: m.tournamentId || null,
          tournamentName: m.tournamentName || "",
          date: m.date,
          colors: isA ? m.colorsA : m.colorsB,
          splash: isA ? m.splashA : m.splashB,
          archetypes: isA ? m.archetypesA : m.archetypesB,
          wins: 0,
          draws: 0,
          losses: 0,
          matches: 0,
          eloBefore: isA ? m.eloABefore : m.eloBBefore,
          eloAfter: isA ? m.eloAAfter : m.eloBAfter,
        });
      }
      const g = groups.get(key);
      const myScore = isA ? m.scoreA : m.scoreB;
      const oppScore = isA ? m.scoreB : m.scoreA;
      g.matches++;
      if (myScore > oppScore) g.wins++;
      else if (myScore < oppScore) g.losses++;
      else g.draws++;
      // matchLog is chronological, so the running eloAfter always ends up
      // as the value after this tournament's LAST round for the player.
      g.eloAfter = isA ? m.eloAAfter : m.eloBAfter;
      if (m.date > g.date) g.date = m.date;
    });

    return Array.from(groups.values()).sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  /**
   * Group-wide archetype stats: how many decks (across every player)
   * carried each archetype tag, and the win rate across every round
   * played with that tag in the deck. Same per-tag counting as the
   * per-player version (a "Reanimator + Control" deck counts once toward
   * each tag), just aggregated over the whole group instead of one player.
   */
  function computeGlobalArchetypeStats(matches) {
    const deckMap = new Map();
    const winStats = {};

    function bumpWin(name, s) {
      if (!winStats[name]) winStats[name] = { wins: 0, draws: 0, losses: 0, matches: 0 };
      const st = winStats[name];
      st.matches++;
      if (s === 1) st.wins++;
      else if (s === 0) st.losses++;
      else st.draws++;
    }

    matches.forEach((m) => {
      const sa = m.scoreA > m.scoreB ? 1 : m.scoreA < m.scoreB ? 0 : 0.5;
      const sides = [
        { playerId: m.playerA, archetypes: m.archetypesA, s: sa, tKey: m.tournamentId || m.id },
        { playerId: m.playerB, archetypes: m.archetypesB, s: 1 - sa, tKey: m.tournamentId || m.id },
      ];
      sides.forEach(({ playerId, archetypes, s, tKey }) => {
        const uniq = Array.from(new Set(archetypes || []));
        const deckKey = `${playerId}|${tKey}`;
        if (!deckMap.has(deckKey)) deckMap.set(deckKey, uniq);
        uniq.forEach((a) => bumpWin(a, s));
        if (uniq.length === 0) bumpWin("Unspecified", s);
      });
    });

    const occurrences = {};
    deckMap.forEach((archetypes) => {
      const list = archetypes.length === 0 ? ["Unspecified"] : archetypes;
      list.forEach((a) => {
        occurrences[a] = (occurrences[a] || 0) + 1;
      });
    });

    const names = new Set([...Object.keys(occurrences), ...Object.keys(winStats)]);
    return Array.from(names)
      .map((name) => {
        const w = winStats[name] || { wins: 0, draws: 0, losses: 0, matches: 0 };
        return {
          name,
          occurrences: occurrences[name] || 0,
          matches: w.matches,
          winRate: w.matches > 0 ? ((w.wins + w.draws * 0.5) / w.matches) * 100 : null,
        };
      })
      .sort((a, b) => b.occurrences - a.occurrences);
  }

  /**
   * One entry per tournament ever played (most recent first): its rounds
   * (raw matchLog entries, in round order) plus a final standings list for
   * that tournament alone -- every participant's deck, combined record and
   * Elo right before/after the tournament, ranked the same way the
   * homepage's per-tournament summary is (wins, then draws, then final
   * Elo). Reuses the before/after Elo already attached to each match by
   * computeStandings. Matches without a tournamentId (legacy, entered one
   * at a time) each form their own one-round "tournament".
   */
  function computeAllTournaments(matchLog) {
    const groups = new Map();

    matchLog.forEach((m) => {
      const key = m.tournamentId || `standalone:${m.id}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          tournamentId: m.tournamentId || null,
          name: m.tournamentName || "",
          date: m.date,
          rounds: [],
          participants: new Map(),
        });
      }
      const g = groups.get(key);
      g.rounds.push(m);
      if (m.date > g.date) g.date = m.date;

      [true, false].forEach((isA) => {
        const playerId = isA ? m.playerA : m.playerB;
        if (!g.participants.has(playerId)) {
          g.participants.set(playerId, {
            id: playerId,
            name: isA ? m.nameA : m.nameB,
            colors: isA ? m.colorsA : m.colorsB,
            splash: isA ? m.splashA : m.splashB,
            archetypes: isA ? m.archetypesA : m.archetypesB,
            wins: 0,
            draws: 0,
            losses: 0,
            matches: 0,
            eloBefore: isA ? m.eloABefore : m.eloBBefore,
            eloAfter: isA ? m.eloAAfter : m.eloBAfter,
          });
        }
        const p = g.participants.get(playerId);
        const myScore = isA ? m.scoreA : m.scoreB;
        const oppScore = isA ? m.scoreB : m.scoreA;
        p.matches++;
        if (myScore > oppScore) p.wins++;
        else if (myScore < oppScore) p.losses++;
        else p.draws++;
        // matchLog is chronological, so the running eloAfter always ends
        // up as the value after this participant's LAST round.
        p.eloAfter = isA ? m.eloAAfter : m.eloBAfter;
      });
    });

    return Array.from(groups.values())
      .map((g) => ({
        key: g.key,
        tournamentId: g.tournamentId,
        name: g.name,
        date: g.date,
        rounds: g.rounds.sort((a, b) => (a.round || 0) - (b.round || 0)),
        participants: Array.from(g.participants.values()).sort(
          (a, b) => b.wins - a.wins || b.draws - a.draws || b.eloAfter - a.eloAfter
        ),
      }))
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  window.EloApp.COLORS = COLORS;
  window.EloApp.COLOR_META = COLOR_META;
  window.EloApp.colorIconSvg = colorIconSvg;
  window.EloApp.computeStandings = computeStandings;
  window.EloApp.computeDeckStats = computeDeckStats;
  window.EloApp.computeColorWinStats = computeColorWinStats;
  window.EloApp.computeTournamentSummaries = computeTournamentSummaries;
  window.EloApp.computeGlobalArchetypeStats = computeGlobalArchetypeStats;
  window.EloApp.computeAllTournaments = computeAllTournaments;
  window.EloApp.sortMatches = sortMatches;
})(window);
