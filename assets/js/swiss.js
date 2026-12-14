/**
 * Draft tournament logic, no DOM: table sizes, random seats, Swiss pairings, standings.
 * A round is { matches: [{ a, b, score }], byes: [id] }; score is "2-1" (a's games first) or "".
 */
(function (App) {
  const WIN = 3, DRAW = 1;
  const CROSS_FROM_ROUND = 4; // from this round on, everyone plays someone from another table

  /** Even tables wherever possible: 14 -> 8+6, 12 -> 6+6, 13 -> 7+6. */
  function tableSizes(players, max = 8) {
    const tables = Math.ceil(players / max);
    if (tables <= 1) return [players];
    const pairs = Math.floor(players / 2);
    const sizes = Array.from({ length: tables }, (_, i) => 2 * (Math.floor(pairs / tables) + (i < pairs % tables ? 1 : 0)));
    if (players % 2) sizes[tables - 1] += 1;
    return sizes.sort((a, b) => b - a);
  }

  function shuffle(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** Random seating: one list of player ids per table, in seat order. */
  function drawSeats(ids, max) {
    const deck = shuffle(ids);
    return tableSizes(ids.length, max).map((size) => deck.splice(0, size));
  }

  /**
   * Ranked by points, then opponents' match-win %, game-win % and opponents' game-win %
   * (the usual Magic tiebreakers, with the 1/3 floor). A bye is worth a win in points only.
   */
  function standings(ids, rounds) {
    const rows = new Map(ids.map((id) => [id, { id, points: 0, wins: 0, draws: 0, losses: 0, byes: 0, won: 0, lost: 0, opponents: [] }]));
    const add = (id, opponent, mine, theirs) => {
      const r = rows.get(id);
      if (mine > theirs) { r.wins++; r.points += WIN; }
      else if (mine < theirs) r.losses++;
      else { r.draws++; r.points += DRAW; }
      r.won += mine;
      r.lost += theirs;
      r.opponents.push(opponent);
    };
    rounds.forEach(({ matches, byes }) => {
      byes.forEach((id) => { rows.get(id).byes++; rows.get(id).points += WIN; });
      matches.forEach(({ a, b, score }) => {
        if (!score) return;
        const [x, y] = score.split("-").map(Number);
        add(a, b, x, y);
        add(b, a, y, x);
      });
    });

    const floor = (v) => Math.max(v, 1 / 3);
    const matchWin = (r) => {
      const played = r.wins + r.draws + r.losses;
      return played ? floor((WIN * r.wins + DRAW * r.draws) / (WIN * played)) : 1 / 3;
    };
    const gameWin = (r) => (r.won + r.lost ? floor(r.won / (r.won + r.lost)) : 1 / 3);
    const average = (r, of) =>
      r.opponents.length ? r.opponents.reduce((sum, id) => sum + of(rows.get(id)), 0) / r.opponents.length : 1 / 3;

    return [...rows.values()]
      .map((r) => ({ ...r, omw: average(r, matchWin), gw: gameWin(r), ogw: average(r, gameWin) }))
      .sort((a, b) => b.points - a.points || b.omw - a.omw || b.gw - a.gw || b.ogw - a.ogw);
  }

  /** The cheapest way to pair everybody in `nodes` (null is the bye). */
  function bestMatching(nodes, cost) {
    const table = nodes.map((a, i) => nodes.map((b, j) => (j > i ? cost(a, b) : 0)));
    let best = [];
    let bestCost = Infinity;
    let budget = 100000; // enough to be exact for a few tables, and never freezes the page
    (function search(rest, pairs, total) {
      if (total >= bestCost || (--budget < 0 && bestCost < Infinity)) return;
      if (!rest.length) {
        best = pairs;
        bestCost = total;
        return;
      }
      const [i, ...others] = rest;
      [...others].sort((x, y) => table[i][x] - table[i][y])
        .forEach((j) => search(others.filter((k) => k !== j), [...pairs, [i, j]], total + table[i][j]));
    })(nodes.map((_, i) => i), [], 0);
    return best.map(([i, j]) => [nodes[i], nodes[j]]);
  }

  /**
   * Round 1: you play whoever sits opposite you at the draft table.
   * Later rounds are Swiss: within your own table, unless `cross` lets tables mix.
   * From round 4 the tables mix for everyone, and the two leaders meet.
   */
  function nextRound({ people, tables, cross, schedule }) {
    const number = schedule.length + 1;
    if (number === 1) {
      return {
        matches: tables.flatMap((seats) => {
          const half = Math.floor(seats.length / 2);
          return seats.slice(0, half).map((a, i) => ({ a, b: seats[i + half], score: "" }));
        }),
        byes: tables.filter((seats) => seats.length % 2).map((seats) => seats[seats.length - 1]),
      };
    }

    const tableOf = new Map(tables.flatMap((seats, t) => seats.map((id) => [id, t])));
    const ranked = standings(people.map((p) => p.id), schedule);
    const several = tables.length > 1;
    const forced = several && number >= CROSS_FROM_ROUND;
    const pools = several && !forced && !cross
      ? tables.map((_, t) => ranked.filter((r) => tableOf.get(r.id) === t))
      : [ranked];
    const played = new Set(schedule.flatMap((r) => r.matches.flatMap((m) => [`${m.a} ${m.b}`, `${m.b} ${m.a}`])));

    const pairs = pools.flatMap((pool) => {
      const fixed = [];
      let rest = pool;
      const [first, second] = pool;
      if (forced && second && !played.has(`${first.id} ${second.id}`)) {
        fixed.push([first, second]);
        rest = pool.slice(2);
      }
      const nodes = rest.length % 2 ? [...rest, null] : rest;
      // Priorities, strongest first: no rematch, cross-table when forced, closest points, then luck.
      const cost = (a, b) => {
        if (!b) return (a.byes ? 1e10 : 0) + a.points ** 2 * 1000 + (rest.length - rest.indexOf(a));
        return (played.has(`${a.id} ${b.id}`) ? 1e9 : 0)
          + (forced && tableOf.get(a.id) === tableOf.get(b.id) ? 1e7 : 0)
          + (a.points - b.points) ** 2 * 1000
          + Math.random();
      };
      return [...fixed, ...bestMatching(nodes, cost)];
    });

    const where = ([a, b]) => (tableOf.get(a.id) === tableOf.get(b.id) ? tableOf.get(a.id) : tables.length);
    return {
      matches: pairs.filter(([, b]) => b).sort((x, y) => where(x) - where(y))
        .map(([a, b]) => ({ a: a.id, b: b.id, score: "" })),
      byes: pairs.filter(([, b]) => !b).map(([a]) => a.id),
    };
  }

  App.Swiss = { CROSS_FROM_ROUND, tableSizes, drawSeats, standings, nextRound };
})(window.EloApp);
