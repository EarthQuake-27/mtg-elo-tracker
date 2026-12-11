/**
 * Cloudflare Worker: lets people WITHOUT a GitHub account save tournaments.
 *
 * The site's "New Tournament" form sends the new players + matches here,
 * together with the group password. If the password is right, the Worker
 * appends the data to data/players.json and data/matches.json in the GitHub
 * repository, using a GitHub token that lives only inside the Worker (as a
 * secret) — it never reaches anybody's browser.
 *
 * It can only ADD data (never edit or delete existing entries), and every
 * submission is a normal Git commit, so anything wrong can be reverted.
 *
 * Settings (Cloudflare dashboard → your Worker → Settings → Variables and Secrets):
 *   GITHUB_TOKEN     (Secret)  fine-grained token, "Contents: Read and write" on the repo
 *   GROUP_PASSWORD   (Secret)  the password you share with the group
 *   GITHUB_OWNER     (Text)    e.g. EarthQuake-27
 *   GITHUB_REPO      (Text)    e.g. mtg-elo-tracker
 *   GITHUB_BRANCH    (Text)    e.g. main
 *   ALLOWED_ORIGINS  (Text)    comma-separated sites allowed to call the Worker,
 *                              e.g. https://earthquake-27.github.io
 *
 * See README.md ("Far inserire i risultati anche agli altri") for the guide.
 */

const COLORS = ["W", "U", "B", "R", "G"];
const MAX_BODY_BYTES = 200 * 1024;
const MAX_NEW_PLAYERS = 20;
const MAX_MATCHES = 100;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim().replace(/\/$/, ""))
      .filter(Boolean);
    const originOk = allowed.includes(origin);

    const cors = {
      "Access-Control-Allow-Origin": originOk ? origin : "null",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
    const reply = (status, body) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...cors, "Content-Type": "application/json" },
      });

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return reply(405, { ok: false, error: "Use POST." });
    if (!originOk) return reply(403, { ok: false, error: "This site is not allowed to use the Worker." });

    try {
      const raw = await request.text();
      if (raw.length > MAX_BODY_BYTES) throw new HttpError(413, "Request too large.");
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        throw new HttpError(400, "Invalid JSON.");
      }

      if (!(await passwordMatches(body && body.password, env.GROUP_PASSWORD))) {
        await new Promise((r) => setTimeout(r, 600)); // slows down password guessing
        throw new HttpError(401, "Wrong group password.");
      }

      const result = await saveSubmission(body, env);
      return reply(200, { ok: true, ...result });
    } catch (err) {
      if (err instanceof HttpError) return reply(err.status, { ok: false, error: err.message });
      console.error(err);
      return reply(500, { ok: false, error: "The saving service failed. Try again later." });
    }
  },
};

// ---------------------------------------------------------------------------
// Password check (constant time: compares SHA-256 digests)
// ---------------------------------------------------------------------------
async function passwordMatches(given, expected) {
  if (typeof given !== "string" || typeof expected !== "string" || expected.length === 0) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Validation (only known fields are kept; everything else is discarded)
// ---------------------------------------------------------------------------
const isStr = (v, max) => typeof v === "string" && v.length <= max;
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function isDate(v) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === v;
}

function cleanColors(v, max, label) {
  if (!Array.isArray(v) || v.length > max || new Set(v).size !== v.length || v.some((c) => !COLORS.includes(c))) {
    throw new HttpError(400, `Invalid ${label}.`);
  }
  return COLORS.filter((c) => v.includes(c));
}

function cleanArchetypes(v, label) {
  if (!Array.isArray(v) || v.length > 5 || v.some((a) => !isStr(a, 40) || a.trim() === "")) {
    throw new HttpError(400, `Invalid ${label}.`);
  }
  return v.map((a) => a.trim());
}

function cleanNewPlayers(list) {
  if (!Array.isArray(list) || list.length > MAX_NEW_PLAYERS) throw new HttpError(400, "Invalid new players list.");
  return list.map((p) => {
    if (!p || !isStr(p.id, 40) || !/^p_[a-z0-9]{6,30}$/.test(p.id) || !isStr(p.name, 40) || p.name.trim() === "" || !isDate(p.joined)) {
      throw new HttpError(400, "Invalid new player.");
    }
    return { id: p.id, name: p.name.trim().replace(/\s+/g, " "), joined: p.joined };
  });
}

/** Items not stored yet. Re-sending identical items is fine (a retry); reusing an id for something else is not. */
function unseen(items, existing) {
  const byId = new Map(existing.map((x) => [x.id, JSON.stringify(x)]));
  return items.filter((x) => {
    if (!byId.has(x.id)) {
      byId.set(x.id, JSON.stringify(x));
      return true;
    }
    if (byId.get(x.id) !== JSON.stringify(x)) throw new HttpError(409, "This was already saved with different data.");
    return false;
  });
}

function newPlayersOnly(players, existing) {
  const fresh = unseen(players, existing);
  const names = new Set(existing.map((p) => p.name.trim().toLowerCase()));
  for (const p of fresh) {
    if (names.has(p.name.toLowerCase())) throw new HttpError(409, `A player named "${p.name}" already exists.`);
    names.add(p.name.toLowerCase());
  }
  return fresh;
}

function cleanMatches(list, playerIds) {
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_MATCHES) {
    throw new HttpError(400, "Invalid matches list.");
  }
  const usedIds = new Set();
  const tournamentIds = new Set(list.map((m) => m && m.tournamentId));
  if (tournamentIds.size !== 1) throw new HttpError(400, "All matches must belong to the same tournament.");

  return list.map((m) => {
    if (!m || typeof m !== "object") throw new HttpError(400, "Invalid match.");
    if (!isStr(m.tournamentId, 40) || !/^t_[a-z0-9]{6,30}$/.test(m.tournamentId)) throw new HttpError(400, "Invalid tournament id.");
    if (!isStr(m.id, 80) || !m.id.startsWith(m.tournamentId + "_r")) throw new HttpError(400, "Invalid match id.");
    if (usedIds.has(m.id)) throw new HttpError(400, "Duplicate match id.");
    usedIds.add(m.id);
    if (!isDate(m.date)) throw new HttpError(400, "Invalid date.");
    if (!isStr(m.tournamentName, 80)) throw new HttpError(400, "Invalid tournament name.");
    if (!isInt(m.round, 1, 12)) throw new HttpError(400, "Invalid round number.");
    if (!playerIds.has(m.playerA) || !playerIds.has(m.playerB) || m.playerA === m.playerB) {
      throw new HttpError(400, "Invalid players in a match.");
    }
    if (!isInt(m.scoreA, 0, 3) || !isInt(m.scoreB, 0, 3)) throw new HttpError(400, "Invalid score.");
    return {
      id: m.id,
      date: m.date,
      tournamentId: m.tournamentId,
      tournamentName: m.tournamentName.trim(),
      round: m.round,
      playerA: m.playerA,
      playerB: m.playerB,
      scoreA: m.scoreA,
      scoreB: m.scoreB,
      colorsA: cleanColors(m.colorsA, 5, "colors"),
      colorsB: cleanColors(m.colorsB, 5, "colors"),
      splashA: cleanColors(m.splashA, 2, "splash colors"),
      splashB: cleanColors(m.splashB, 2, "splash colors"),
      archetypesA: cleanArchetypes(m.archetypesA, "archetypes"),
      archetypesB: cleanArchetypes(m.archetypesB, "archetypes"),
      note: "",
    };
  });
}

// ---------------------------------------------------------------------------
// GitHub (Contents API)
// ---------------------------------------------------------------------------
function ghUrl(env, path) {
  return `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}`;
}

function ghHeaders(env) {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "mtg-elo-submit-worker",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

function b64decodeUtf8(b64) {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function b64encodeUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function ghRead(env, path) {
  const res = await fetch(`${ghUrl(env, path)}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`, {
    headers: ghHeaders(env),
  });
  if (!res.ok) throw new HttpError(502, `Could not read ${path} from GitHub (status ${res.status}).`);
  const data = await res.json();
  return { content: JSON.parse(b64decodeUtf8(data.content)), sha: data.sha };
}

/** Read, add what is missing, write. Retries if someone else committed in between. */
async function appendToFile(env, path, message, additions) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { content, sha } = await ghRead(env, path);
    const fresh = additions(content);
    if (!fresh.length) return 0;
    const res = await fetch(ghUrl(env, path), {
      method: "PUT",
      headers: ghHeaders(env),
      body: JSON.stringify({
        message,
        content: b64encodeUtf8(JSON.stringify([...content, ...fresh], null, 2) + "\n"),
        sha,
        branch: env.GITHUB_BRANCH,
      }),
    });
    if (res.ok) return fresh.length;
    if (res.status === 409 || res.status === 422) continue; // stale sha: read again and retry
    throw new HttpError(502, `GitHub refused the save of ${path} (status ${res.status}).`);
  }
  throw new HttpError(409, "Too many simultaneous changes, please try again.");
}

async function saveSubmission(body, env) {
  // Validate everything BEFORE writing anything, so a bad request can never
  // leave half of a tournament (e.g. only the players) saved.
  const players = cleanNewPlayers(body.newPlayers === undefined ? [] : body.newPlayers);
  const { content: storedPlayers } = await ghRead(env, "data/players.json");
  const { content: storedMatches } = await ghRead(env, "data/matches.json");
  const playerIds = new Set([...storedPlayers, ...players].map((p) => p.id));
  const matches = cleanMatches(body.newMatches, playerIds);
  newPlayersOnly(players, storedPlayers);
  unseen(matches, storedMatches);

  const { date, tournamentName } = matches[0];
  const addedPlayers = await appendToFile(
    env,
    "data/players.json",
    `New players from the ${date} tournament: ${players.map((p) => p.name).join(", ")} (via web form)`,
    (existing) => newPlayersOnly(players, existing)
  );
  const label = tournamentName ? ` "${tournamentName}"` : "";
  const rounds = new Set(matches.map((m) => m.round)).size;
  const addedMatches = await appendToFile(
    env,
    "data/matches.json",
    `Tournament${label} on ${date}: ${matches.length} matches, ${rounds} rounds (via web form)`,
    (existing) => unseen(matches, existing)
  );

  return { addedPlayers, addedMatches };
}
