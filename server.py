"""LaxTrack shared-game API (FastAPI + SQLite). Runs on port 8000."""
import json
import re, os, secrets, sqlite3, string, threading, time
from typing import Any, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data.db")
db = sqlite3.connect(DB_PATH, check_same_thread=False)
db.row_factory = sqlite3.Row
lock = threading.Lock()
with lock:
    db.executescript("""
    CREATE TABLE IF NOT EXISTS games (code TEXT PRIMARY KEY, key TEXT, setup TEXT, setup_v INTEGER DEFAULT 1,
      state TEXT, final INTEGER DEFAULT 0, created REAL, updated REAL);
    CREATE TABLE IF NOT EXISTS trackers (id TEXT PRIMARY KEY, code TEXT, name TEXT, role TEXT, token TEXT UNIQUE,
      joined REAL, last_seen REAL);
    CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, code TEXT, rev INTEGER, by TEXT, data TEXT, deleted INTEGER DEFAULT 0);
    CREATE INDEX IF NOT EXISTS ev_code_rev ON events(code, rev);
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER);
    INSERT OR IGNORE INTO meta VALUES ('rev', 0);
    """)
    db.commit()

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

ROLES = {"all", "clock", "shots_home", "shots_away", "fo_gb", "to_pen"}
ROLE_TYPES = {"shots_home": ({"shot"}, "home"), "shots_away": ({"shot"}, "away"),
              "fo_gb": ({"fo", "gb"}, None), "to_pen": ({"to", "pen"}, None), "clock": ({"tmo"}, None)}
CLOCK_ROLES = {"all", "clock"}


def now() -> float:
    return time.time()


def next_rev() -> int:
    db.execute("UPDATE meta SET v = v + 1 WHERE k='rev'")
    return db.execute("SELECT v FROM meta WHERE k='rev'").fetchone()[0]


def new_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        c = "".join(secrets.choice(alphabet) for _ in range(6))
        if not db.execute("SELECT 1 FROM games WHERE code=?", (c,)).fetchone():
            return c


def get_game(code: str):
    row = db.execute("SELECT * FROM games WHERE code=?", (code.upper(),)).fetchone()
    if not row:
        raise HTTPException(404, "Game not found. Check the code and try again.")
    return row


def get_tracker(code: str, token: Optional[str]):
    if not token:
        raise HTTPException(401, "Missing tracker token")
    row = db.execute("SELECT * FROM trackers WHERE token=? AND code=?", (token, code.upper())).fetchone()
    if not row:
        raise HTTPException(401, "Unknown tracker for this game")
    db.execute("UPDATE trackers SET last_seen=? WHERE id=?", (now(), row["id"]))
    return row


BAD = str.maketrans("", "", "<>\"'`&")
COLOR = re.compile(r"^#[0-9a-fA-F]{3,8}$")


def clean(v, depth=0):
    if depth > 8:
        raise HTTPException(400, "Data too deep")
    if isinstance(v, str):
        return v.translate(BAD)[:120]
    if isinstance(v, dict):
        return {clean(k, depth + 1) if isinstance(k, str) else k: clean(x, depth + 1) for k, x in list(v.items())[:80]}
    if isinstance(v, list):
        return [clean(x, depth + 1) for x in v[:300]]
    return v


def clean_setup(setup: dict) -> dict:
    if len(json.dumps(setup)) > 100_000:
        raise HTTPException(413, "Setup too large")
    s = clean(setup)
    for t in ("home", "away"):
        team = s.get("teams", {}).get(t)
        if not isinstance(team, dict):
            raise HTTPException(400, "Bad teams")
        if not COLOR.match(str(team.get("color", ""))):
            team["color"] = "#4f8cff" if t == "home" else "#ff9f43"
    return s


def clean_event(ev: dict) -> dict:
    if len(json.dumps(ev)) > 4000:
        raise HTTPException(413, "Event too large")
    return clean(ev)


def is_coach(tr) -> bool:
    return str(tr["id"]).startswith("c")


def snap(st: dict, t: float) -> dict:
    """Advance a running clock state to time t (seconds)."""
    if st.get("running"):
        dt = max(0.0, min(t - st["ts"], st["remaining"]))
        st["remaining"] -= dt
        st["elapsed"] += dt
        if st.get("poss"):
            st["top"][st["poss"]] = st["top"].get(st["poss"], 0) + dt
            if st.get("sc"):
                st["sc"] = max(0.0, st["sc"] - dt)
        if st["remaining"] <= 0:
            st["remaining"] = 0
            st["running"] = False
    st["ts"] = t
    return st


# ------------------------------------------------------------------ models
class CreateBody(BaseModel):
    setup: dict
    state: dict
    events: list = []


class JoinBody(BaseModel):
    name: str
    role: str


class EventBody(BaseModel):
    token: str
    event: dict


class TokenBody(BaseModel):
    token: str


class OpBody(BaseModel):
    token: str
    op: dict


class SetupBody(BaseModel):
    key: str
    setup: dict


class RosterBody(BaseModel):
    token: str
    team: str
    num: str


class KeyBody(BaseModel):
    key: str


class FinalBody(BaseModel):
    key: str
    final: bool


# ------------------------------------------------------------------ routes
@app.get("/api/health")
def health():
    return {"ok": True, "now": now()}


@app.post("/api/games")
def create_game(b: CreateBody):
    with lock:
        if len(b.events) > 3000:
            raise HTTPException(413, "Too many events")
        setup_c = clean_setup(b.setup)
        code, key, t = new_code(), secrets.token_urlsafe(18), now()
        st = dict(b.state)
        st.setdefault("top", {"home": 0, "away": 0})
        st["ts"] = t
        st["running"] = False
        db.execute("INSERT INTO games(code,key,setup,state,created,updated) VALUES(?,?,?,?,?,?)",
                   (code, key, json.dumps(setup_c), json.dumps(clean(st)), t, t))
        tid, tok = "c" + secrets.token_hex(4), secrets.token_urlsafe(18)
        db.execute("INSERT INTO trackers VALUES(?,?,?,?,?,?,?)", (tid, code, "Coach", "all", tok, t, t))
        for ev in b.events:
            ev = clean_event(dict(ev))
            ev["by"] = tid
            if not ev.get("id") or db.execute("SELECT 1 FROM events WHERE id=?", (ev["id"],)).fetchone():
                ev["id"] = secrets.token_hex(6)
            db.execute("INSERT OR REPLACE INTO events(id,code,rev,by,data) VALUES(?,?,?,?,?)",
                       (ev["id"], code, next_rev(), ev["by"], json.dumps(ev)))
        db.commit()
        return {"code": code, "key": key, "tracker": {"id": tid, "name": "Coach", "role": "all", "token": tok}}


@app.get("/api/games/{code}")
def game_info(code: str):
    g = get_game(code)
    s = json.loads(g["setup"])
    return {"code": g["code"], "final": bool(g["final"]), "mode": s.get("mode"),
            "teams": {t: {"name": s["teams"][t]["name"], "abbr": s["teams"][t]["abbr"], "color": s["teams"][t]["color"]} for t in ("home", "away")}}


@app.post("/api/games/{code}/join")
def join(code: str, b: JoinBody):
    with lock:
        g = get_game(code)
        role = b.role if b.role in ROLES else "all"
        name = (b.name or "Parent").translate(BAD).strip()[:24] or "Parent"
        if name.lower() == "coach":
            name = "Parent (Coach)"
        tid, tok, t = "t" + secrets.token_hex(4), secrets.token_urlsafe(18), now()
        db.execute("INSERT INTO trackers VALUES(?,?,?,?,?,?,?)", (tid, g["code"], name, role, tok, t, t))
        db.commit()
        return {"tracker": {"id": tid, "name": name, "role": role, "token": tok}}


@app.post("/api/games/{code}/coach")
def coach_resume(code: str, b: KeyBody):
    with lock:
        g = get_game(code)
        if b.key != g["key"]:
            raise HTTPException(403, "Coach key does not match")
        row = db.execute("SELECT * FROM trackers WHERE code=? AND id LIKE 'c%' ORDER BY joined LIMIT 1", (g["code"],)).fetchone()
        return {"tracker": {"id": row["id"], "name": row["name"], "role": row["role"], "token": row["token"]}}


@app.get("/api/games/{code}/sync")
def sync(code: str, since: int = 0, setup_v: int = 0, token: Optional[str] = None):
    with lock:
        g = get_game(code)
        me = None
        if token:
            r = db.execute("SELECT id FROM trackers WHERE token=?", (token,)).fetchone()
            if r:
                me = r["id"]
                db.execute("UPDATE trackers SET last_seen=? WHERE id=?", (now(), me))
                db.commit()
        me_obj = None
        if me:
            r2 = db.execute("SELECT id,name,role FROM trackers WHERE id=?", (me,)).fetchone()
            me_obj = {"id": r2["id"], "name": r2["name"], "role": r2["role"]}
        rows = db.execute("SELECT id, rev, by, data, deleted FROM events WHERE code=? AND rev>? ORDER BY rev", (g["code"], since)).fetchall()
        evs = []
        for r in rows:
            d = json.loads(r["data"])
            d["by"] = r["by"]
            evs.append({"rev": r["rev"], "deleted": bool(r["deleted"]), "ev": d})
        rev = max([since] + [r["rev"] for r in rows])
        trackers = []
        for t in db.execute("SELECT id,name,role,last_seen FROM trackers WHERE code=? ORDER BY joined", (g["code"],)).fetchall():
            n = db.execute("SELECT COUNT(*) FROM events WHERE code=? AND by=? AND deleted=0", (g["code"], t["id"])).fetchone()[0]
            trackers.append({"id": t["id"], "name": t["name"], "role": t["role"], "last_seen": t["last_seen"], "count": n})
        out = {"now": now(), "rev": rev, "events": evs, "state": json.loads(g["state"]), "final": bool(g["final"]),
               "setup_v": g["setup_v"], "trackers": trackers, "me": me_obj}
        if g["setup_v"] != setup_v:
            out["setup"] = json.loads(g["setup"])
        return out


@app.post("/api/games/{code}/events")
def add_event(code: str, b: EventBody):
    with lock:
        g = get_game(code)
        if g["final"]:
            raise HTTPException(409, "This game is final")
        tr = get_tracker(code, b.token)
        ev = clean_event(dict(b.event))
        if tr["role"] in ROLE_TYPES:
            types, team = ROLE_TYPES[tr["role"]]
            if ev.get("t") not in types or (team and ev.get("team") != team):
                raise HTTPException(403, "That stat is outside your tracking job")
        ev["by"] = tr["id"]
        if not ev.get("id"):
            ev["id"] = secrets.token_hex(6)
        old = db.execute("SELECT code, by FROM events WHERE id=?", (ev["id"],)).fetchone()
        if old and (old["code"] != g["code"] or (old["by"] != tr["id"] and not is_coach(tr))):
            raise HTTPException(409, "That stat id is already used")
        rev = next_rev()
        db.execute("INSERT OR REPLACE INTO events(id,code,rev,by,data,deleted) VALUES(?,?,?,?,?,0)",
                   (ev["id"], g["code"], rev, tr["id"], json.dumps(ev)))
        db.execute("UPDATE games SET updated=? WHERE code=?", (now(), g["code"]))
        db.commit()
        return {"rev": rev, "id": ev["id"]}


@app.post("/api/games/{code}/events/{eid}/delete")
def del_event(code: str, eid: str, b: TokenBody):
    with lock:
        g = get_game(code)
        tr = get_tracker(code, b.token)
        row = db.execute("SELECT by FROM events WHERE id=? AND code=?", (eid, g["code"])).fetchone()
        if not row:
            raise HTTPException(404, "Event not found")
        if row["by"] != tr["id"] and not is_coach(tr):
            raise HTTPException(403, "Only the coach can remove someone else's stat")
        db.execute("UPDATE events SET deleted=1, rev=? WHERE id=?", (next_rev(), eid))
        db.commit()
        return {"ok": True}


@app.post("/api/games/{code}/state")
def state_op(code: str, b: OpBody):
    with lock:
        g = get_game(code)
        tr = get_tracker(code, b.token)
        setup = json.loads(g["setup"])
        rules = setup.get("rules", {})
        st = snap(json.loads(g["state"]), now())
        op = b.op
        if len(json.dumps(op)) > 2000:
            raise HTTPException(413, "Op too large")
        clock_ops = {"run", "set_clock", "next_period"}
        if any(k in op for k in clock_ops) and tr["role"] not in CLOCK_ROLES:
            raise HTTPException(403, "Only the clock keeper or coach can run the clock")
        if "poss" in op:
            p = op["poss"] if op["poss"] in ("home", "away") else None
            if p != st.get("poss") and p and rules.get("sc"):
                st["sc"] = rules["sc"]
            st["poss"] = p
        if op.get("sc_reset") and rules.get("sc"):
            st["sc"] = rules["sc"]
        if "run" in op:
            st["running"] = bool(op["run"]) and st["remaining"] > 0 and not g["final"]
        if "set_clock" in op:
            try:
                st["period"] = max(1, min(20, int(op["set_clock"]["period"])))
                st["remaining"] = max(0.0, min(7200.0, float(op["set_clock"]["remaining"])))
            except Exception:
                raise HTTPException(400, "Bad clock value")
        if "next_period" in op:
            st["running"] = False
            st["period"] = int(st.get("period", 1)) + 1
            try:
                st["remaining"] = max(0.0, min(7200.0, float(op["next_period"]["remaining"])))
            except Exception:
                raise HTTPException(400, "Bad clock value")
            st["poss"] = None
            if rules.get("sc"):
                st["sc"] = rules["sc"]
        st["ts"] = now()
        db.execute("UPDATE games SET state=?, updated=? WHERE code=?", (json.dumps(st), now(), g["code"]))
        db.commit()
        return {"state": st, "now": now()}


@app.post("/api/games/{code}/setup")
def set_setup(code: str, b: SetupBody):
    with lock:
        g = get_game(code)
        if b.key != g["key"]:
            raise HTTPException(403, "Only the coach can edit the game")
        db.execute("UPDATE games SET setup=?, setup_v=setup_v+1, updated=? WHERE code=?", (json.dumps(clean_setup(b.setup)), now(), g["code"]))
        db.commit()
        return {"ok": True}


@app.post("/api/games/{code}/roster")
def add_roster(code: str, b: RosterBody):
    with lock:
        g = get_game(code)
        get_tracker(code, b.token)
        if b.team not in ("home", "away"):
            raise HTTPException(400, "Bad team")
        num = "".join(ch for ch in b.num if ch.isdigit())[:3]
        if not num:
            raise HTTPException(400, "Bad number")
        s = json.loads(g["setup"])
        roster = s["teams"][b.team]["roster"]
        pid = b.team[0] + num
        if not any(p["id"] == pid for p in roster):
            roster.append({"id": pid, "num": num, "name": "", "pos": ""})
            roster.sort(key=lambda p: int(p["num"]))
            db.execute("UPDATE games SET setup=?, setup_v=setup_v+1 WHERE code=?", (json.dumps(s), g["code"]))
            db.commit()
        return {"id": pid}


@app.post("/api/games/{code}/final")
def set_final(code: str, b: FinalBody):
    with lock:
        g = get_game(code)
        if b.key != g["key"]:
            raise HTTPException(403, "Only the coach can finalize the game")
        st = snap(json.loads(g["state"]), now())
        st["running"] = False
        db.execute("UPDATE games SET final=?, state=?, updated=? WHERE code=?", (1 if b.final else 0, json.dumps(st), now(), g["code"]))
        db.commit()
        return {"ok": True}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 8000)))
