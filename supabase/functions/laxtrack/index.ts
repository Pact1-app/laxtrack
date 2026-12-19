// LaxTrack shared-game API on Supabase Edge Functions (port of server.py).
// Public endpoint; access is controlled by per-game coach keys and per-tracker tokens.
import postgres from "npm:postgres@3.4.4";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 5, prepare: false });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
};

class HttpError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}
const fail = (s: number, m: string): never => { throw new HttpError(s, m); };
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const ROLES = new Set(["all", "clock", "shots_home", "shots_away", "fo_gb", "to_pen"]);
const ROLE_TYPES: Record<string, [string[], string | null]> = {
  shots_home: [["shot"], "home"], shots_away: [["shot"], "away"],
  fo_gb: [["fo", "gb"], null], to_pen: [["to", "pen"], null], clock: [["tmo"], null],
};
const CLOCK_ROLES = new Set(["all", "clock"]);
const now = () => Date.now() / 1000;

const rand = (n: number) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
const hex = (n: number) => [...rand(n)].map((b) => b.toString(16).padStart(2, "0")).join("");
const tokenUrl = (n: number) => btoa(String.fromCharCode(...rand(n))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const strip = (s: string) => s.replace(/[<>"'`&]/g, "");
function clean(v: any, depth = 0): any {
  if (depth > 8) fail(400, "Data too deep");
  if (typeof v === "string") return strip(v).slice(0, 120);
  if (Array.isArray(v)) return v.slice(0, 300).map((x) => clean(x, depth + 1));
  if (v && typeof v === "object") {
    const o: any = {};
    for (const [k, x] of Object.entries(v).slice(0, 80)) o[strip(k).slice(0, 120)] = clean(x, depth + 1);
    return o;
  }
  return v;
}
const COLOR = /^#[0-9a-fA-F]{3,8}$/;
function cleanSetup(setup: any) {
  if (!setup || typeof setup !== "object") fail(400, "Bad setup");
  if (JSON.stringify(setup).length > 100_000) fail(413, "Setup too large");
  const s = clean(setup);
  for (const t of ["home", "away"]) {
    const team = s?.teams?.[t];
    if (!team || typeof team !== "object") fail(400, "Bad teams");
    if (!COLOR.test(String(team.color ?? ""))) team.color = t === "home" ? "#4f8cff" : "#ff9f43";
  }
  return s;
}
function cleanEvent(ev: any) {
  if (!ev || typeof ev !== "object" || Array.isArray(ev)) fail(400, "Bad event");
  if (JSON.stringify(ev).length > 4000) fail(413, "Event too large");
  return clean(ev);
}
const isCoach = (tr: any) => String(tr.id).startsWith("c");

function snap(st: any, t: number) {
  if (st.running) {
    const dt = Math.max(0, Math.min(t - st.ts, st.remaining));
    st.remaining -= dt;
    st.elapsed = (st.elapsed || 0) + dt;
    if (st.poss) {
      st.top = st.top || { home: 0, away: 0 };
      st.top[st.poss] = (st.top[st.poss] || 0) + dt;
      if (st.sc) st.sc = Math.max(0, st.sc - dt);
    }
    if (st.remaining <= 0) { st.remaining = 0; st.running = false; }
  }
  st.ts = t;
  return st;
}

type Tx = any;
async function getGame(tx: Tx, code: string, lock = false) {
  const c = String(code).toUpperCase().slice(0, 12);
  const rows = lock
    ? await tx`select * from games where code = ${c} for update`
    : await tx`select * from games where code = ${c}`;
  if (!rows.length) fail(404, "Game not found. Check the code and try again.");
  return rows[0];
}
async function getTracker(tx: Tx, code: string, token?: string) {
  if (!token) fail(401, "Missing tracker token");
  const rows = await tx`select * from trackers where token = ${String(token)} and code = ${code}`;
  if (!rows.length) fail(401, "Unknown tracker for this game");
  await tx`update trackers set last_seen = ${now()} where id = ${rows[0].id}`;
  return rows[0];
}
const nextRev = async (tx: Tx) => Number((await tx`select nextval('lax_rev') as v`)[0].v);

async function body(req: Request) {
  const t = await req.text();
  if (t.length > 400_000) fail(413, "Request too large");
  try { return t ? JSON.parse(t) : {}; } catch { return fail(400, "Bad JSON"); }
}

async function route(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const i = url.pathname.indexOf("/api/");
  const path = i >= 0 ? url.pathname.slice(i) : url.pathname;
  const m = req.method;

  if (path === "/api/health") return json({ ok: true, now: now() });

  if (path === "/api/games" && m === "POST") {
    const b = await body(req);
    const events: any[] = Array.isArray(b.events) ? b.events : [];
    if (events.length > 3000) fail(413, "Too many events");
    const setup = cleanSetup(b.setup);
    return await sql.begin(async (tx: Tx) => {
      let code = "";
      for (;;) {
        code = [...rand(6)].map((x) => ALPHA[x % ALPHA.length]).join("");
        if (!(await tx`select 1 from games where code = ${code}`).length) break;
      }
      const key = tokenUrl(18), t = now();
      const st = clean({ ...(b.state || {}) });
      st.top = st.top || { home: 0, away: 0 };
      st.ts = t; st.running = false;
      await tx`insert into games (code, key, setup, state, created, updated) values (${code}, ${key}, ${tx.json(setup)}, ${tx.json(st)}, ${t}, ${t})`;
      const tid = "c" + hex(4), tok = tokenUrl(18);
      await tx`insert into trackers values (${tid}, ${code}, 'Coach', 'all', ${tok}, ${t}, ${t})`;
      const evs = events.map((raw) => { const ev = cleanEvent(raw); ev.by = tid; ev.id = String(ev.id || hex(6)).slice(0, 40); return ev; });
      const seen = new Set<string>();
      const taken = new Set((evs.length ? await tx`select id from events where id = any(${evs.map((e) => e.id)})` : []).map((r: any) => r.id));
      for (const ev of evs) { while (taken.has(ev.id) || seen.has(ev.id)) ev.id = hex(6); seen.add(ev.id); }
      if (evs.length) {
        await tx`insert into events (id, code, rev, by, data)
          select x.el->>'id', ${code}, nextval('lax_rev'), ${tid}, x.el
          from jsonb_array_elements(${tx.json(evs)}) with ordinality as x(el, n)
          order by x.n`;
      }
      return json({ code, key, tracker: { id: tid, name: "Coach", role: "all", token: tok } });
    });
  }

  const gm = path.match(/^\/api\/games\/([A-Za-z0-9]{1,12})(\/.*)?$/);
  if (!gm) fail(404, "Not found");
  const code = gm![1].toUpperCase();
  const sub = gm![2] || "";

  if (sub === "" && m === "GET") {
    const g = await getGame(sql, code);
    const s = g.setup;
    const teams: any = {};
    for (const t of ["home", "away"]) teams[t] = { name: s.teams[t].name, abbr: s.teams[t].abbr, color: s.teams[t].color };
    return json({ code: g.code, final: g.final, mode: s.mode, teams });
  }

  if (sub === "/sync" && m === "GET") {
    const since = Number(url.searchParams.get("since") || 0) || 0;
    const setupV = Number(url.searchParams.get("setup_v") || 0);
    const token = url.searchParams.get("token");
    const g = await getGame(sql, code);
    let me: any = null;
    if (token) {
      const r = await sql`update trackers set last_seen = ${now()} where token = ${token} and code = ${g.code} returning id, name, role`;
      if (r.length) me = { id: r[0].id, name: r[0].name, role: r[0].role };
    }
    const rows = await sql`select id, rev, by, data, deleted from events where code = ${g.code} and rev > ${since} order by rev`;
    const evs = rows.map((r: any) => ({ rev: Number(r.rev), deleted: r.deleted, ev: { ...r.data, by: r.by } }));
    const rev = Math.max(since, ...rows.map((r: any) => Number(r.rev)));
    const trackers = await sql`select t.id, t.name, t.role, t.last_seen,
        (select count(*)::int from events e where e.code = t.code and e.by = t.id and not e.deleted) as count
      from trackers t where t.code = ${g.code} order by t.joined`;
    const out: any = {
      now: now(), rev, events: evs, state: g.state, final: g.final, setup_v: g.setup_v,
      trackers: trackers.map((t: any) => ({ id: t.id, name: t.name, role: t.role, last_seen: t.last_seen, count: t.count })), me,
    };
    if (g.setup_v !== setupV) out.setup = g.setup;
    return json(out);
  }

  if (m !== "POST") fail(405, "Method not allowed");
  const b = await body(req);

  return await sql.begin(async (tx: Tx) => {
    const g = await getGame(tx, code, true);

    if (sub === "/join") {
      const role = ROLES.has(b.role) ? b.role : "all";
      let name = strip(String(b.name || "Parent")).trim().slice(0, 24) || "Parent";
      if (name.toLowerCase() === "coach") name = "Parent (Coach)";
      const tid = "t" + hex(4), tok = tokenUrl(18), t = now();
      await tx`insert into trackers values (${tid}, ${g.code}, ${name}, ${role}, ${tok}, ${t}, ${t})`;
      return json({ tracker: { id: tid, name, role, token: tok } });
    }

    if (sub === "/coach") {
      if (String(b.key || "") !== g.key) fail(403, "Coach key does not match");
      const r = await tx`select * from trackers where code = ${g.code} and id like 'c%' order by joined limit 1`;
      return json({ tracker: { id: r[0].id, name: r[0].name, role: r[0].role, token: r[0].token } });
    }

    if (sub === "/events") {
      if (g.final) fail(409, "This game is final");
      const tr = await getTracker(tx, g.code, b.token);
      const ev = cleanEvent(b.event);
      if (ROLE_TYPES[tr.role]) {
        const [types, team] = ROLE_TYPES[tr.role];
        if (!types.includes(ev.t) || (team && ev.team !== team)) fail(403, "That stat is outside your tracking job");
      }
      ev.by = tr.id;
      ev.id = String(ev.id || hex(6)).slice(0, 40);
      const old = await tx`select code, by from events where id = ${ev.id}`;
      if (old.length && (old[0].code !== g.code || (old[0].by !== tr.id && !isCoach(tr)))) fail(409, "That stat id is already used");
      const rev = await nextRev(tx);
      await tx`insert into events (id, code, rev, by, data, deleted) values (${ev.id}, ${g.code}, ${rev}, ${tr.id}, ${tx.json(ev)}, false)
        on conflict (id) do update set rev = excluded.rev, by = excluded.by, data = excluded.data, deleted = false`;
      await tx`update games set updated = ${now()} where code = ${g.code}`;
      return json({ rev, id: ev.id });
    }

    const dm = sub.match(/^\/events\/([A-Za-z0-9_-]{1,40})\/delete$/);
    if (dm) {
      const tr = await getTracker(tx, g.code, b.token);
      const row = await tx`select by from events where id = ${dm[1]} and code = ${g.code}`;
      if (!row.length) fail(404, "Event not found");
      if (row[0].by !== tr.id && !isCoach(tr)) fail(403, "Only the coach can remove someone else's stat");
      await tx`update events set deleted = true, rev = ${await nextRev(tx)} where id = ${dm[1]}`;
      return json({ ok: true });
    }

    if (sub === "/state") {
      const tr = await getTracker(tx, g.code, b.token);
      const rules = g.setup?.rules || {};
      const st = snap({ ...g.state }, now());
      const op = b.op || {};
      if (JSON.stringify(op).length > 2000) fail(413, "Op too large");
      if (["run", "set_clock", "next_period"].some((k) => k in op) && !CLOCK_ROLES.has(tr.role))
        fail(403, "Only the clock keeper or coach can run the clock");
      if ("poss" in op) {
        const p = op.poss === "home" || op.poss === "away" ? op.poss : null;
        if (p !== st.poss && p && rules.sc) st.sc = rules.sc;
        st.poss = p;
      }
      if (op.sc_reset && rules.sc) st.sc = rules.sc;
      if ("run" in op) st.running = !!op.run && st.remaining > 0 && !g.final;
      const num = (v: any) => { const n = Number(v); if (!Number.isFinite(n)) fail(400, "Bad clock value"); return n; };
      if ("set_clock" in op) {
        st.period = Math.max(1, Math.min(20, Math.trunc(num(op.set_clock?.period))));
        st.remaining = Math.max(0, Math.min(7200, num(op.set_clock?.remaining)));
      }
      if ("next_period" in op) {
        st.running = false;
        st.period = Math.trunc(Number(st.period || 1)) + 1;
        st.remaining = Math.max(0, Math.min(7200, num(op.next_period?.remaining)));
        st.poss = null;
        if (rules.sc) st.sc = rules.sc;
      }
      st.ts = now();
      await tx`update games set state = ${tx.json(st)}, updated = ${now()} where code = ${g.code}`;
      return json({ state: st, now: now() });
    }

    if (sub === "/setup") {
      if (String(b.key || "") !== g.key) fail(403, "Only the coach can edit the game");
      await tx`update games set setup = ${tx.json(cleanSetup(b.setup))}, setup_v = setup_v + 1, updated = ${now()} where code = ${g.code}`;
      return json({ ok: true });
    }

    if (sub === "/roster") {
      await getTracker(tx, g.code, b.token);
      if (b.team !== "home" && b.team !== "away") fail(400, "Bad team");
      const num = String(b.num || "").replace(/\D/g, "").slice(0, 3);
      if (!num) fail(400, "Bad number");
      const s = g.setup;
      const roster = s.teams[b.team].roster || (s.teams[b.team].roster = []);
      const pid = b.team[0] + num;
      if (!roster.some((p: any) => p.id === pid)) {
        roster.push({ id: pid, num, name: "", pos: "" });
        roster.sort((a: any, c: any) => Number(a.num) - Number(c.num));
        await tx`update games set setup = ${tx.json(s)}, setup_v = setup_v + 1 where code = ${g.code}`;
      }
      return json({ id: pid });
    }

    if (sub === "/final") {
      if (String(b.key || "") !== g.key) fail(403, "Only the coach can finalize the game");
      const st = snap({ ...g.state }, now());
      st.running = false;
      await tx`update games set final = ${!!b.final}, state = ${tx.json(st)}, updated = ${now()} where code = ${g.code}`;
      return json({ ok: true });
    }

    return fail(404, "Not found");
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    return await route(req);
  } catch (e) {
    if (e instanceof HttpError) return json({ detail: e.message }, e.status);
    console.error(e);
    return json({ detail: "Server error" }, 500);
  }
});
