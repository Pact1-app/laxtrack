/* LaxTrack — iPad lacrosse stat tracker (boys/girls · field/box) */
(() => {
'use strict';

// ---------------------------------------------------------------- storage (guarded)
const store = (() => { try { const k = '__lt'; window.localStorage.setItem(k, k); window.localStorage.removeItem(k); return window.localStorage; } catch (e) { return null; } })();
const KEY = 'laxtrack.games.v1';
const loadGames = () => { if (!store) return []; try { return JSON.parse(store.getItem(KEY) || '[]'); } catch (e) { return []; } };
const persist = () => { if (!store) return; try { store.setItem(KEY, JSON.stringify(S.games)); } catch (e) {} };

// ---------------------------------------------------------------- config
const MODES = {
  bf: { name: 'Boys Field', surf: 'field', girls: false, periods: 4, len: 12, ot: 4, sc: 0, fo: 'Face-off', fmt: '10 v 10 · 4 × 12:00', blurb: '110×60 yd field, restraining box, releasable fouls, EMO tracking.' },
  gf: { name: 'Girls Field', surf: 'field', girls: true, periods: 2, len: 25, ot: 3, sc: 0, fo: 'Draw', fmt: '12 v 12 · 2 × 25:00', blurb: '8m arc and 12m fan, draw controls, cards, free-position shots.' },
  bb: { name: 'Boys Box', surf: 'box', girls: false, periods: 3, len: 20, ot: 5, sc: 30, fo: 'Face-off', fmt: '6 v 6 · 3 × 20:00', blurb: 'Rink with boards, 30-second shot clock, minors/majors, PIM.' },
  gb: { name: 'Girls Box', surf: 'box', girls: true, periods: 3, len: 15, ot: 5, sc: 30, fo: 'Draw', fmt: '6 v 6 · 3 × 15:00', blurb: 'Box rink, shot clock, draws, penalty minutes and power plays.' },
};
const COLORS = ['#2f80ed', '#e5484d', '#f2994a', '#ffd23f', '#30a46c', '#12a594', '#8e4ec6', '#d6409f', '#f4f7f2', '#5d6c76', '#1b2a4a', '#7a1f2b'];
const FOULS = {
  field: ['Slash', 'Cross-check', 'Trip', 'Illegal body check', 'Unnecessary roughness', 'Unsportsmanlike', 'Holding', 'Push', 'Interference', 'Offsides', 'Warding', 'Crease', 'Illegal procedure', 'Delay of game', 'Other'],
  girls: ['Major foul', 'Minor foul', 'Shooting space', 'Dangerous shot', 'Check to head', 'Slash', '3 seconds', 'Obstruction', 'Crease', 'Push', 'Holding', 'Dangerous propelling', 'Delay of game', 'Other'],
  box: ['Slashing', 'Cross-checking', 'Hooking', 'Holding', 'Interference', 'Tripping', 'Roughing', 'Boarding', 'Spearing', 'Charging', 'Fighting', 'Too many players', 'Delay of game', 'Other'],
};
const DURS = {
  field: [{ k: 't30', l: 'Technical 0:30', d: 30, rel: true }, { k: 'p1', l: 'Personal 1:00', d: 60, rel: true }, { k: 'p2', l: 'Personal 2:00', d: 120, rel: true }, { k: 'p3', l: 'Personal 3:00', d: 180, rel: true }, { k: 'nr1', l: 'NR 1:00', d: 60, rel: false }, { k: 'nr3', l: 'NR 3:00 / Eject', d: 180, rel: false }],
  girls: [{ k: 'foul', l: 'Foul · no card', d: 0, rel: false }, { k: 'green', l: 'Green card', d: 0, rel: false, card: 'green' }, { k: 'yellow', l: 'Yellow 2:00', d: 120, rel: false, card: 'yellow' }, { k: 'red', l: 'Red 4:00', d: 240, rel: false, card: 'red' }],
  box: [{ k: 'min', l: 'Minor 2:00', d: 120, rel: true }, { k: 'dmin', l: 'Double minor 4:00', d: 240, rel: true }, { k: 'maj', l: 'Major 5:00', d: 300, rel: false }, { k: 'mis', l: 'Misconduct 10:00', d: 600, rel: false, nmd: true }, { k: 'gm', l: 'Game misconduct', d: 600, rel: false, nmd: true }],
};
const RES = { goal: { l: 'Goal', c: 'var(--goal)', hex: '#ffd23f' }, save: { l: 'Saved', c: 'var(--save)', hex: '#4fc3f7' }, miss: { l: 'Missed', c: 'var(--miss)', hex: '#ffffff' }, block: { l: 'Blocked', c: 'var(--block)', hex: '#ff6b6b' }, post: { l: 'Pipe', c: 'var(--post)', hex: '#c084fc' } };

// ---------------------------------------------------------------- helpers
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
const opp = (t) => (t === 'home' ? 'away' : 'home');
const fmtClock = (s) => { s = Math.max(0, s); if (s < 60) return s.toFixed(1); const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };
const fmtMS = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
const cfg = (g) => MODES[g.mode];
const perName = (g, p) => { const n = g.rules.periods; if (p > n) return `OT${p - n > 1 ? p - n : ''}`; return (n === 4 ? 'Q' : n === 2 ? 'H' : 'P') + p; };
const perLen = (g, p) => (p > g.rules.periods ? g.rules.ot : g.rules.len) * 60;
const penKind = (g) => (cfg(g).surf === 'box' ? 'box' : cfg(g).girls ? 'girls' : 'field');
const player = (g, team, id) => g.teams[team].roster.find((p) => p.id === id);
const pLabel = (g, team, id) => { const p = player(g, team, id); return p ? `#${p.num}${p.name ? ' ' + p.name : ''}` : 'Team'; };
const pShort = (g, team, id) => { const p = player(g, team, id); return p ? `#${p.num}` : 'Team'; };

const I = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>',
  ball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M7 17c3-1 7-5 10-10" stroke-dasharray="2 2.5"/></svg>',
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
  fo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l6 6M20 4l-6 6M4 20l6-6M20 20l-6-6"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  time: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0 5-5m-5 5-5-5M4 21h16"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5l8 7-8 7M17 5v14"/></svg>',
};

// ---------------------------------------------------------------- surfaces (SVG)
// Field half: 10 units per yard. End line y=0, goal line y=150, midfield y=550. Width 600.
// Box half:   10 units per foot. End boards y=0, goal line y=140, center line y=1000. Width 850.
const SURF = {
  field: { vb: [-24, -24, 648, 598], goal: [300, 150], unit: 10, w: 600, h: 550 },
  box: { vb: [-30, -30, 910, 1050], goal: [425, 140], unit: 10, w: 850, h: 1000 },
};
function surfaceSVG(mode, { dots = [], id = '', tap = false, pulse = null } = {}) {
  const c = MODES[mode], s = SURF[c.surf], L = 'rgba(244,247,242,.92)';
  let g = '';
  if (c.surf === 'field') {
    g += `<rect x="-24" y="-24" width="648" height="598" fill="#14432a"/>`;
    for (let i = 0; i < 11; i++) g += `<rect x="0" y="${i * 50}" width="600" height="50" fill="${i % 2 ? '#1a5233' : '#174a2e'}"/>`;
    g += `<g fill="none" stroke="${L}" stroke-width="3.2">`;
    g += `<rect x="0" y="0" width="600" height="550"/>`;
    if (!c.girls) {
      g += `<line x1="0" y1="350" x2="600" y2="350"/><line x1="100" y1="0" x2="100" y2="350"/><line x1="500" y1="0" x2="500" y2="350"/>`;
      g += `<line x1="100" y1="450" x2="100" y2="550"/><line x1="500" y1="450" x2="500" y2="550"/>`;
      g += `<path d="M285 535 L315 565 M315 535 L285 565" stroke-width="3"/>`;
      g += `<circle cx="300" cy="150" r="30"/>`;
    } else {
      g += `<line x1="0" y1="450" x2="600" y2="450"/>`;
      g += `<path d="M168 150 A131 131 0 0 0 432 150" stroke-width="2.6"/>`;
      g += `<path d="M212.5 150 L212.5 165 A87.5 87.5 0 0 0 387.5 165 L387.5 150" />`;
      for (const a of [-60, -30, 0, 30, 60]) { const r = 87.5 + 6, x = 300 + Math.sin(a * Math.PI / 180) * r, y = 165 + Math.cos(a * Math.PI / 180) * r; g += `<line x1="${x}" y1="${y}" x2="${x + Math.sin(a * Math.PI / 180) * 10}" y2="${y + Math.cos(a * Math.PI / 180) * 10}" stroke-width="2.4"/>`; }
      g += `<circle cx="300" cy="150" r="29"/>`;
      g += `<path d="M200 550 A100 100 0 0 1 400 550"/><line x1="270" y1="550" x2="330" y2="550" stroke-width="5"/>`;
    }
    g += `<line x1="0" y1="150" x2="600" y2="150" stroke-dasharray="5 9" stroke-width="1.4" opacity=".45"/>`;
    g += `</g>`;
    g += `<path d="M290 150 L300 131 L310 150 Z" fill="rgba(255,255,255,.22)" stroke="#ff6b4a" stroke-width="3"/><line x1="290" y1="150" x2="310" y2="150" stroke="#ff6b4a" stroke-width="4"/>`;
    g += `<text x="300" y="${c.girls ? 440 : 340}" text-anchor="middle" fill="rgba(244,247,242,.35)" font-family="Satoshi,sans-serif" font-size="15" font-weight="700" letter-spacing="3">RESTRAINING LINE</text>`;
    g += `<text x="300" y="530" text-anchor="middle" fill="rgba(244,247,242,.3)" font-family="Satoshi,sans-serif" font-size="15" font-weight="700" letter-spacing="3">MIDFIELD</text>`;
    if (c.girls) g += `<text x="300" y="${150 + 131 + 22}" text-anchor="middle" fill="rgba(244,247,242,.35)" font-family="Satoshi,sans-serif" font-size="13" font-weight="700" letter-spacing="2">12M FAN</text><text x="300" y="${150 + 87.5 + 42}" text-anchor="middle" fill="rgba(244,247,242,.35)" font-family="Satoshi,sans-serif" font-size="12" font-weight="700" letter-spacing="2">8M</text>`;
  } else {
    const r = 280;
    g += `<rect x="-30" y="-30" width="910" height="1050" fill="#0d1418"/>`;
    g += `<path d="M0 1000 V${r} A${r} ${r} 0 0 1 ${r} 0 H${850 - r} A${r} ${r} 0 0 1 850 ${r} V1000 Z" fill="#1d4d36" stroke="#cfd8dc" stroke-width="14"/>`;
    g += `<path d="M30 1000 V${r} A${r - 30} ${r - 30} 0 0 1 ${r} 30 H${850 - r} A${r - 30} ${r - 30} 0 0 1 820 ${r} V1000" fill="none" stroke="rgba(255,255,255,.05)" stroke-width="2"/>`;
    g += `<g fill="none" stroke="${L}" stroke-width="4">`;
    g += `<line x1="0" y1="997" x2="850" y2="997" stroke="#e5484d" stroke-width="6"/>`;
    g += `<path d="M305 1000 A120 120 0 0 1 545 1000" stroke="#4fc3f7"/>`;
    g += `<line x1="0" y1="620" x2="850" y2="620" stroke="#4fc3f7" stroke-width="5" opacity=".85"/>`;
    g += `<path d="M${425 - 92.5} 140 A92.5 92.5 0 1 0 ${425 + 92.5} 140 A92.5 92.5 0 1 0 ${425 - 92.5} 140" fill="rgba(79,195,247,.14)" stroke="#e5484d"/>`;
    g += `<line x1="${425 - 92.5}" y1="140" x2="${425 + 92.5}" y2="140" stroke="#e5484d" stroke-width="3"/>`;
    g += `</g>`;
    g += `<path d="M401 140 L410 112 L440 112 L449 140 Z" fill="rgba(255,255,255,.22)" stroke="#ff6b4a" stroke-width="4"/><line x1="401" y1="140" x2="449" y2="140" stroke="#ff6b4a" stroke-width="5"/>`;
    g += `<rect x="-8" y="740" width="16" height="150" fill="#0d1418"/><rect x="842" y="740" width="16" height="150" fill="#0d1418"/>`;
    g += `<text x="425" y="600" text-anchor="middle" fill="rgba(244,247,242,.35)" font-family="Satoshi,sans-serif" font-size="22" font-weight="700" letter-spacing="4">OFFENSIVE ZONE</text>`;
    g += `<text x="425" y="975" text-anchor="middle" fill="rgba(244,247,242,.3)" font-family="Satoshi,sans-serif" font-size="22" font-weight="700" letter-spacing="4">CENTER</text>`;
  }
  const dr = c.surf === 'box' ? 15 : 10;
  let d = '';
  for (const s2 of dots) {
    const R = RES[s2.res];
    if (s2.res === 'miss') d += `<circle cx="${s2.x}" cy="${s2.y}" r="${dr}" fill="rgba(0,0,0,.25)" stroke="#fff" stroke-width="3"/>`;
    else if (s2.res === 'block') d += `<g stroke="#ff6b6b" stroke-width="5" stroke-linecap="round"><path d="M${s2.x - dr} ${s2.y - dr}L${s2.x + dr} ${s2.y + dr}M${s2.x + dr} ${s2.y - dr}L${s2.x - dr} ${s2.y + dr}"/></g>`;
    else d += `<circle cx="${s2.x}" cy="${s2.y}" r="${s2.res === 'goal' ? dr + 2 : dr}" fill="${R.hex}" stroke="rgba(0,0,0,.55)" stroke-width="2.5"/>`;
  }
  if (pulse) d += `<circle class="ripple" cx="${pulse.x}" cy="${pulse.y}" r="${dr * 1.6}" fill="none" stroke="#d4ff3a" stroke-width="4"/>`;
  return `<svg ${id ? `id="${id}"` : ''} class="${tap ? 'tap' : ''}" viewBox="${s.vb.join(' ')}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${c.name} ${tap ? 'tap to record shot location' : 'shot chart'}">${g}<g>${d}</g></svg>`;
}
function zoneOf(mode, x, y) {
  const s = SURF[MODES[mode].surf], dx = (x - s.goal[0]) / s.unit, dy = (y - s.goal[1]) / s.unit, dist = Math.hypot(dx, dy);
  if (y < s.goal[1] - 2) return 'Behind (X)';
  if (MODES[mode].surf === 'box') return dist <= 15 ? 'Crease / Doorstep' : dist <= 30 ? 'Slot' : 'Perimeter';
  return dist <= 6 ? 'Crease' : dist <= 12 ? 'Inside' : 'Outside';
}
const ZONES = { field: ['Crease', 'Inside', 'Outside', 'Behind (X)'], box: ['Crease / Doorstep', 'Slot', 'Perimeter', 'Behind (X)'] };

// ---------------------------------------------------------------- game model
function newTeam(name, abbr, color, prefix) { return { name, abbr, color, roster: [], goalie: null, prefix }; }
function parseRoster(text, prefix) {
  const out = []; const seen = new Set();
  for (const raw of String(text || '').split(/\n|,/)) {
    const line = raw.trim(); if (!line) continue;
    const m = line.match(/^#?(\d{1,3})\s*[-.:]?\s*(.*)$/); if (!m) continue;
    if (seen.has(m[1])) continue; seen.add(m[1]);
    let name = m[2].trim(), pos = '';
    const pm = name.match(/\s*\(?\b(G|GK|A|M|D|LSM|FO|SSDM|MF|DEF|ATT|C|T)\)?$/i);
    if (pm) { pos = pm[1].toUpperCase(); name = name.slice(0, pm.index).trim(); }
    out.push({ id: prefix + m[1], num: m[1], name, pos });
  }
  return out.sort((a, b) => +a.num - +b.num);
}
const rosterText = (r) => r.map((p) => `${p.num} ${p.name}${p.pos ? ' ' + p.pos : ''}`.trim()).join('\n');
function createGame(d) {
  const g = {
    id: uid(), created: Date.now(), mode: d.mode, date: d.date, venue: d.venue,
    rules: { ...d.rules },
    teams: { home: { ...d.home }, away: { ...d.away } },
    clock: { period: 1, remaining: d.rules.len * 60, running: false },
    elapsed: 0, poss: null, top: { home: 0, away: 0 }, sc: d.rules.sc, events: [], final: false,
  };
  for (const t of ['home', 'away']) {
    g.teams[t].roster = parseRoster(d[t + 'Roster'], t[0]);
    const gk = g.teams[t].roster.find((p) => p.pos === 'G' || p.pos === 'GK');
    g.teams[t].goalie = gk ? gk.id : null;
  }
  return g;
}

// penalties: returns {home:[{ev,rem}], away:[...]} active at elapsed `at`
function penaltyState(g, at, inclusive) {
  const pens = g.events.filter((e) => e.t === 'pen' && e.dur > 0 && !e.nmd).sort((a, b) => a.el - b.el);
  const goals = g.events.filter((e) => e.t === 'shot' && e.res === 'goal').sort((a, b) => a.el - b.el);
  const rel = new Map();
  const activeAt = (team, t, incl) => pens.filter((p) => p.team === team && p.el <= t && t < p.el + p.dur && (!rel.has(p.id) || (incl ? t <= rel.get(p.id) : t < rel.get(p.id))));
  for (const gl of goals) {
    const o = opp(gl.team), oa = activeAt(o, gl.el, false), ow = activeAt(gl.team, gl.el, false);
    if (oa.length > ow.length) { const r = oa.filter((p) => p.rel).sort((a, b) => a.el + a.dur - (b.el + b.dur))[0]; if (r) rel.set(r.id, gl.el); }
  }
  const res = { home: [], away: [] };
  for (const t of ['home', 'away']) for (const p of activeAt(t, at, inclusive)) res[t].push({ ev: p, rem: p.el + p.dur - at });
  return res;
}
function strength(g, ev) { const ps = penaltyState(g, ev.el, true); const a = ps[ev.team].length, b = ps[opp(ev.team)].length; return b > a ? 'emo' : a > b ? 'mdo' : 'even'; }

function computeStats(g) {
  const blank = () => ({ goals: 0, assists: 0, shots: 0, sog: 0, miss: 0, block: 0, post: 0, saves: 0, ga: 0, gb: 0, to: 0, ct: 0, fow: 0, fol: 0, pens: 0, pim: 0, emoG: 0, emoS: 0, mdoG: 0, fpG: 0, fpS: 0, tmo: 0 });
  const T = { home: blank(), away: blank() }, P = {}, per = { home: {}, away: {} };
  const pp = (team, id) => { if (!id) return null; const k = team + ':' + id; return (P[k] ||= { team, id, g: 0, a: 0, sh: 0, sog: 0, gb: 0, to: 0, ct: 0, fow: 0, fol: 0, pen: 0, pim: 0, sv: 0, ga: 0 }); };
  for (const e of g.events) {
    const t = T[e.team], o = T[opp(e.team)];
    if (e.t === 'shot') {
      t.shots++; const p = pp(e.team, e.shooter); if (p) p.sh++;
      const st = strength(g, e); if (st === 'emo') t.emoS++;
      if (e.fp) t.fpS++;
      if (e.res === 'goal' || e.res === 'save') { t.sog++; if (p) p.sog++; }
      if (e.res === 'goal') {
        t.goals++; o.ga++; if (p) p.g++; if (st === 'emo') t.emoG++; if (st === 'mdo') t.mdoG++; if (e.fp) t.fpG++;
        per[e.team][e.period] = (per[e.team][e.period] || 0) + 1;
        if (e.assist) { t.assists++; const a = pp(e.team, e.assist); if (a) a.a++; }
        const gk = pp(opp(e.team), e.goalie); if (gk) gk.ga++;
      } else if (e.res === 'save') { o.saves++; const gk = pp(opp(e.team), e.goalie); if (gk) gk.sv++; }
      else if (e.res === 'miss') t.miss++; else if (e.res === 'block') t.block++; else if (e.res === 'post') t.post++;
    } else if (e.t === 'gb') { t.gb++; const p = pp(e.team, e.player); if (p) p.gb++; }
    else if (e.t === 'to') { t.to++; const p = pp(e.team, e.player); if (p) p.to++; if (e.forced) { o.ct++; const c = pp(opp(e.team), e.causer); if (c) c.ct++; } }
    else if (e.t === 'fo') { t.fow++; o.fol++; const w = pp(e.team, e.player); if (w) w.fow++; const l = pp(opp(e.team), e.loser); if (l) l.fol++; }
    else if (e.t === 'pen') { t.pens++; t.pim += e.dur / 60; const p = pp(e.team, e.player); if (p) { p.pen++; p.pim += e.dur / 60; } }
    else if (e.t === 'tmo') t.tmo++;
  }
  return { T, P, per };
}
function describe(g, e) {
  const tn = g.teams[e.team].abbr;
  if (e.t === 'shot') {
    const st = strength(g, e);
    let s = `${RES[e.res].l === 'Saved' ? 'Shot saved' : e.res === 'goal' ? 'GOAL' : 'Shot ' + RES[e.res].l.toLowerCase()} · ${pShort(g, e.team, e.shooter)}`;
    if (e.res === 'goal' && e.assist) s += ` (A ${pShort(g, e.team, e.assist)})`;
    if (e.res === 'save' && e.goalie) s += ` · save ${pShort(g, opp(e.team), e.goalie)}`;
    if (st === 'emo') s += ` · ${cfg(g).surf === 'box' ? 'PP' : 'EMO'}`; if (st === 'mdo') s += ' · SH';
    if (e.fp) s += ' · FP'; if (e.trans) s += ' · transition';
    return `${tn} ${s}`;
  }
  if (e.t === 'gb') return `${tn} ground ball · ${pShort(g, e.team, e.player)}`;
  if (e.t === 'to') return `${tn} turnover · ${pShort(g, e.team, e.player)}${e.forced ? ` (caused by ${pShort(g, opp(e.team), e.causer)})` : ''}`;
  if (e.t === 'fo') return `${tn} wins ${g.rules.foLabel === 'Draw' ? 'draw' : 'face-off'} · ${pShort(g, e.team, e.player)}${e.viol ? ' (violation)' : ''}`;
  if (e.t === 'pen') return `${tn} ${e.card ? e.card + ' card' : 'penalty'} · ${pShort(g, e.team, e.player)} · ${e.foul}${e.dur ? ' ' + fmtMS(e.dur) : ''}${e.dur && !e.rel && !e.card ? ' NR' : ''}`;
  if (e.t === 'tmo') return `${tn} timeout`;
  return tn;
}
const evColor = (g, e) => (e.t === 'shot' && e.res === 'goal' ? 'var(--goal)' : g.teams[e.team].color);

// ---------------------------------------------------------------- app state
const S = { view: 'home', games: loadGames(), cur: null, actor: 'home', draft: null, chartF: { team: 'all', res: 'all', per: 'all' }, M: null, statTeam: 'home', pulse: null };
const save = () => { if (S.cur) { const i = S.games.findIndex((x) => x.id === S.cur.id); if (i >= 0) S.games[i] = S.cur; else S.games.unshift(S.cur); } persist(); };

// ---------------------------------------------------------------- rendering
function topbar() {
  const g = S.cur, inGame = g && ['live', 'stats', 'chart', 'log'].includes(S.view);
  const tabs = inGame ? `<nav class="tabs" aria-label="Game views">${[['live', 'Live'], ['stats', 'Box score'], ['chart', 'Shot chart'], ['log', 'Play-by-play']].map(([k, l]) => `<button class="tab ${S.view === k ? 'on' : ''}" data-act="view" data-v="${k}">${l}</button>`).join('')}</nav>` : '';
  return `<header class="topbar"><button class="iconbtn" data-act="go-home" aria-label="All games">${I.home}</button>
  <div class="brand">LaxTrack <small>${inGame ? esc(cfg(g).name) : 'Field + Box'}</small></div>${tabs}
  ${inGame ? `<button class="iconbtn" data-act="edit-game" aria-label="Edit rosters and rules">${I.edit}</button>` : ''}</header>`;
}

function render() {
  const app = $('#app');
  let html = topbar();
  if (S.view === 'home') html += viewHome();
  else if (S.view === 'setup') html += viewSetup();
  else if (S.view === 'live') html += viewLive();
  else if (S.view === 'stats') html += viewStats();
  else if (S.view === 'chart') html += viewChart();
  else if (S.view === 'log') html += viewLog();
  app.innerHTML = html;
  if (S.view === 'live') updateLive();
  renderSheet();
}

function viewHome() {
  const sample = sampleDots();
  const list = S.games.length ? `<div class="games">${S.games.map((g) => {
    const st = computeStats(g).T; const h = g.teams.home, a = g.teams.away;
    return `<button class="gcard" data-act="open" data-v="${g.id}">
      <div class="meta"><span class="chip-mode">${esc(MODES[g.mode].name)}</span><span>${esc(g.date || new Date(g.created).toLocaleDateString())} · ${g.final ? 'Final' : perName(g, g.clock.period)}</span></div>
      <div class="line"><span style="display:flex;gap:10px;align-items:center"><i class="dot" style="background:${h.color}"></i>${esc(h.name)}</span><b>${st.home.goals}</b></div>
      <div class="line"><span style="display:flex;gap:10px;align-items:center"><i class="dot" style="background:${a.color}"></i>${esc(a.name)}</span><b>${st.away.goals}</b></div>
    </button>`; }).join('')}</div>` : `<div class="empty">No games yet. Start one, or load the sample game to see every screen filled in.</div>`;
  return `<main class="home">
    <section class="hero"><div>
      <h1>Every shot, save and ground ball. <em>Charted live.</em></h1>
      <p>Built for the sideline on iPad. Boys and girls, field and box: shot locations, saves, goals, ground balls, turnovers, ${'face-offs and draws'}, penalty minutes and time of possession in real time.</p>
      <div class="cta"><button class="btn primary" data-act="new">${I.play} New game</button><button class="btn" data-act="sample">Load sample game</button><button class="btn ghost" data-act="import">Import backup</button></div>
    </div><div class="hero-art">${surfaceSVG('bf', { dots: sample })}</div></section>
    <div class="sect-h"><h2>Games</h2><span>${store ? 'Saved on this device' : 'Session only in preview — export to keep a copy'}</span></div>
    ${list}
    <p class="note">Tip: in Safari tap Share → Add to Home Screen to run LaxTrack full-screen like a native app. Landscape gives the field and the action pad side by side.</p>
    <input type="file" id="importfile" accept="application/json" hidden>
  </main>`;
}
function sampleDots() { let s = 7; const r = () => (s = (s * 9301 + 49297) % 233280) / 233280; const out = []; const res = ['goal', 'save', 'save', 'miss', 'miss', 'block', 'goal', 'post']; for (let i = 0; i < 26; i++) { const a = (r() - 0.5) * 2.4, d = 60 + r() * 230; out.push({ x: 300 + Math.sin(a) * d, y: 150 + Math.abs(Math.cos(a)) * d, res: res[Math.floor(r() * res.length)] }); } return out; }

function defaultDraft(mode = 'bf') {
  const c = MODES[mode];
  return { mode, date: new Date().toLocaleDateString(), venue: '', rules: { periods: c.periods, len: c.len, ot: c.ot, sc: c.sc, foLabel: c.fo },
    home: newTeam('Home', 'HOM', COLORS[0], 'h'), away: newTeam('Away', 'AWY', COLORS[2], 'a'), homeRoster: '', awayRoster: '', editing: false };
}
function viewSetup() {
  const d = S.draft;
  const modes = Object.entries(MODES).map(([k, m]) => `<button class="mode ${d.mode === k ? 'on' : ''}" data-act="d-mode" data-v="${k}" ${d.editing ? 'disabled style="opacity:' + (d.mode === k ? 1 : .35) + '"' : ''}>
      <div class="thumb">${surfaceSVG(k)}</div><b>${m.name}</b><span>${m.fmt}<br>${m.blurb}</span></button>`).join('');
  const team = (t) => { const T = d[t]; return `<div class="tcard" style="--c:${T.color}">
      <h3>${t === 'home' ? 'Home' : 'Away'} team <span class="dot" style="background:${T.color};width:14px;height:14px"></span></h3>
      <div class="row"><div class="fld" style="flex:2"><label>Team name</label><input class="inp" data-in="${t}.name" value="${esc(T.name)}" maxlength="28"></div>
      <div class="fld"><label>Short</label><input class="inp" data-in="${t}.abbr" value="${esc(T.abbr)}" maxlength="4" style="text-transform:uppercase"></div></div>
      <div class="fld"><label>Color</label><div class="swatches">${COLORS.map((c) => `<button class="sw ${T.color === c ? 'on' : ''}" style="background:${c}" data-act="d-color" data-t="${t}" data-v="${c}" aria-label="Color ${c}"></button>`).join('')}</div></div>
      <div class="fld"><label style="display:flex;justify-content:space-between">Roster — one per line: number, name, position (add G for goalie)<button class="btn sm" data-act="d-nums" data-t="${t}">Fill #1–30</button></label>
      <textarea class="inp" data-in="${t}Roster" placeholder="1 Jake Miller G\n4 Cole Peters A\n12 Ryan Ortiz M\n21 Luke Shaw FO\n33 Sam Hale D">${esc(d[t + 'Roster'])}</textarea></div></div>`; };
  const stepper = (k, label, min, max, unit = '') => `<div class="fld"><label>${label}</label><div class="stepper"><button data-act="d-step" data-k="${k}" data-v="-1" aria-label="Decrease">−</button><span class="num">${d.rules[k] === 0 && k === 'sc' ? 'Off' : d.rules[k] + unit}</span><button data-act="d-step" data-k="${k}" data-v="1" aria-label="Increase">+</button></div></div>`;
  return `<main class="setup">
    <h1>${d.editing ? 'Edit game' : 'New game'}</h1><p class="sub">${d.editing ? 'Update team names, colors, rosters and rules. Stats already recorded are kept.' : 'Pick the game, set up both teams, and you are ready for the opening ' + (d.rules.foLabel === 'Draw' ? 'draw' : 'face-off') + '.'}</p>
    <div class="step"><i>1</i>Game type</div><div class="modes">${modes}</div>
    <div class="step"><i>2</i>Teams and rosters</div><div class="teams">${team('home')}${team('away')}</div>
    <div class="step"><i>3</i>Rules</div><div class="rules">
      ${stepper('periods', 'Periods', 1, 4)}${stepper('len', 'Period length', 1, 30, ' min')}${stepper('ot', 'Overtime length', 1, 10, ' min')}${stepper('sc', 'Shot clock', 0, 90, ' s')}
      <div class="fld"><label>Restart called</label><div class="seg">${['Face-off', 'Draw'].map((x) => `<button class="opt ${d.rules.foLabel === x ? 'on' : ''}" data-act="d-fo" data-v="${x}">${x}</button>`).join('')}</div></div>
      <div class="fld"><label>Date</label><input class="inp" data-in="date" value="${esc(d.date)}"></div>
      <div class="fld" style="grid-column:span 2"><label>Location</label><input class="inp" data-in="venue" value="${esc(d.venue)}" placeholder="Field or arena"></div>
    </div>
    <div class="startbar"><button class="btn" data-act="${d.editing ? 'view' : 'go-home'}" data-v="live">Cancel</button><button class="btn primary" data-act="${d.editing ? 'd-apply' : 'd-start'}">${d.editing ? 'Save changes' : I.play + ' Start game'}</button></div>
  </main>`;
}

function viewLive() {
  const g = S.cur, st = computeStats(g).T, ps = penaltyState(g, g.elapsed, false), H = g.teams.home, A = g.teams.away;
  const side = (t) => { const T = g.teams[t]; return `<div class="side ${t}" style="--c:${T.color}">
      <div class="score" id="score-${t}">${st[t].goals}</div>
      <div class="tn"><b>${esc(T.name)}</b><small>SOG ${st[t].sog} · ${esc(g.rules.foLabel === 'Draw' ? 'DC' : 'FO')} ${st[t].fow}</small><div class="pen-badges" id="pens-${t}"></div></div></div>`; };
  const sc = g.rules.sc ? `<button class="sc" id="sc" data-act="sc-reset" aria-label="Reset shot clock"><small>SC</small><span>${Math.ceil(g.sc)}</span></button>` : '';
  const sel = S.actor, fo = g.rules.foLabel;
  const mini = [['Goals', 'goals'], ['Shots', 'shots'], ['On goal', 'sog'], ['Saves', 'saves'], ['Ground balls', 'gb'], ['Turnovers', 'to'], [fo === 'Draw' ? 'Draws' : 'Face-offs', 'fow'], ['PIM', 'pim']];
  const feed = g.events.slice(-14).reverse().map((e) => `<div class="ev" style="--c:${evColor(g, e)}"><span class="t">${perName(g, e.period)} ${fmtMS(e.clock)}</span>${esc(describe(g, e))}</div>`).join('') || '<span class="hint">Start the clock, set possession, and tap the field to log a shot.</span>';
  return `<main class="live">
    <section class="board">${side('home')}
      <div class="clockbox"><div class="per"><button data-act="clock-edit">${perName(g, g.clock.period)} · edit</button></div>
        <button class="clock ${g.clock.running ? 'run' : 'stop'} num" id="clk" data-act="clock-toggle" aria-label="Start or stop game clock">${fmtClock(g.clock.remaining)}</button>
        <div class="clockctl"><button class="playbtn ${g.clock.running ? 'run' : ''}" data-act="clock-toggle">${g.clock.running ? I.pause + ' Stop' : I.play + ' Start'}</button>${sc}<button class="sc" data-act="next-period" aria-label="Next period">${I.next.replace('<svg', '<svg width="16" height="16"')}</button></div></div>
      ${side('away')}</section>
    <section class="possbar"><div class="possbtns">
        <button class="pos ${g.poss === 'home' ? 'on' : ''}" style="--c:${H.color}" data-act="poss" data-v="home"><i class="dot" style="background:${H.color}"></i>${esc(H.abbr)} ball</button>
        <button class="pos loose ${!g.poss ? 'on' : ''}" data-act="poss" data-v="">Loose</button>
        <button class="pos ${g.poss === 'away' ? 'on' : ''}" style="--c:${A.color}" data-act="poss" data-v="away"><i class="dot" style="background:${A.color}"></i>${esc(A.abbr)} ball</button></div>
      <div class="topwrap"><div class="toplabel"><span>${esc(H.abbr)} <b id="toph">${fmtMS(g.top.home)}</b></span><span>Time of possession</span><span><b id="topa">${fmtMS(g.top.away)}</b> ${esc(A.abbr)}</span></div>
      <div class="topmeter"><i id="topmh" style="background:${H.color}"></i><i id="topma" style="background:${A.color};margin-left:auto"></i></div></div>
      <button class="btn sm" data-act="end-game">${g.final ? 'Reopen' : 'Final'}</button></section>
    <section class="stage">
      <div class="surface-wrap"><div class="surface-head"><span>Tap the spot of the shot · <b style="color:${g.teams[sel].color}">${esc(g.teams[sel].name)}</b> shooting</span><span>${MODES[g.mode].name}</span></div>
        <div class="surface" id="surface">${surfaceSVG(g.mode, { id: 'surf', tap: true, dots: g.events.filter((e) => e.t === 'shot' && e.team === sel && e.x != null && e.period === g.clock.period), pulse: S.pulse })}</div></div>
      <div class="panel">
        <div class="actor" role="group" aria-label="Team making the play">${['home', 'away'].map((t) => `<button class="${sel === t ? 'on' : ''}" style="--c:${g.teams[t].color}" data-act="actor" data-v="${t}"><i class="dot" style="background:${g.teams[t].color}"></i>${esc(g.teams[t].name)}</button>`).join('')}</div>
        <div class="actions">
          <button class="act big" data-act="m-open" data-v="shot">${I.target}<span><b>Shot without a spot</b><small>Log a shot fast — add the location later on the field</small></span></button>
          <button class="act" data-act="m-open" data-v="gb">${I.ball}<b>Ground ball</b></button>
          <button class="act" data-act="m-open" data-v="to">${I.swap}<b>Turnover</b></button>
          <button class="act" data-act="m-open" data-v="fo">${I.fo}<b>${fo === 'Draw' ? 'Draw control' : 'Face-off'}</b></button>
          <button class="act" data-act="m-open" data-v="pen">${I.flag}<b>${cfg(g).girls && cfg(g).surf === 'field' ? 'Foul / card' : 'Penalty'}</b></button>
          <button class="act" data-act="tmo">${I.time}<b>Timeout</b></button>
          <button class="act" data-act="undo">${I.undo}<b>Undo last</b></button>
        </div>
        <div class="mini"><table><thead><tr><td class="n" style="color:${H.color}">${esc(H.abbr)}</td><td class="l">Live stats</td><td class="n r" style="color:${A.color}">${esc(A.abbr)}</td></tr></thead><tbody>
          ${mini.map(([l, k]) => `<tr><td class="n">${k === 'fow' ? st.home.fow + '-' + st.home.fol : +st.home[k].toFixed(1)}</td><td class="l">${l}</td><td class="n r">${k === 'fow' ? st.away.fow + '-' + st.away.fol : +st.away[k].toFixed(1)}</td></tr>`).join('')}
        </tbody></table></div>
      </div></section>
    <footer class="feed"><div class="list">${feed}</div></footer>
  </main>`;
}

function kpi(label, h, a) { return `<div class="kpi"><small>${label}</small><div><span>${h}</span><i>vs</i><span>${a}</span></div></div>`; }
function viewStats() {
  const g = S.cur, { T, P, per } = computeStats(g), H = g.teams.home, A = g.teams.away, fo = g.rules.foLabel === 'Draw' ? 'Draw controls' : 'Face-offs';
  const box = cfg(g).surf === 'box', emo = box ? 'Power play' : 'Man-up (EMO)';
  const totTop = g.top.home + g.top.away;
  const rows = [
    ['Goals', T.home.goals, T.away.goals], ['Assists', T.home.assists, T.away.assists], ['Shots', T.home.shots, T.away.shots], ['Shots on goal', T.home.sog, T.away.sog],
    ['Shooting %', pct(T.home.goals, T.home.shots), pct(T.away.goals, T.away.shots), T.home.goals / (T.home.shots || 1), T.away.goals / (T.away.shots || 1)],
    ['Saves', T.home.saves, T.away.saves], ['Save %', pct(T.home.saves, T.home.saves + T.home.ga), pct(T.away.saves, T.away.saves + T.away.ga), T.home.saves / ((T.home.saves + T.home.ga) || 1), T.away.saves / ((T.away.saves + T.away.ga) || 1)],
    ['Ground balls', T.home.gb, T.away.gb], ['Turnovers', T.home.to, T.away.to], ['Caused turnovers', T.home.ct, T.away.ct],
    [fo + ' won', T.home.fow, T.away.fow], [fo + ' %', pct(T.home.fow, T.home.fow + T.home.fol), pct(T.away.fow, T.away.fow + T.away.fol), T.home.fow / ((T.home.fow + T.home.fol) || 1), T.away.fow / ((T.away.fow + T.away.fol) || 1)],
    [emo + ' goals', `${T.home.emoG}/${T.home.emoS}`, `${T.away.emoG}/${T.away.emoS}`, T.home.emoG, T.away.emoG],
    ...(cfg(g).girls && !box ? [['Free-position goals', `${T.home.fpG}/${T.home.fpS}`, `${T.away.fpG}/${T.away.fpS}`, T.home.fpG, T.away.fpG]] : []),
    ['Penalties', T.home.pens, T.away.pens], ['Penalty minutes', +T.home.pim.toFixed(1), +T.away.pim.toFixed(1)],
    ['Time of possession', fmtMS(g.top.home), fmtMS(g.top.away), g.top.home, g.top.away], ['Timeouts', T.home.tmo, T.away.tmo],
  ];
  const cmp = rows.map(([l, h, a, hv, av]) => { hv = hv ?? +h; av = av ?? +a; const m = Math.max(hv, av) || 1; return `<div class="cmp"><span class="v">${h}</span><div class="mid"><span>${l}</span><div class="bars"><div class="half l"><i style="width:${(hv / m) * 100}%;background:${H.color}"></i></div><div class="half"><i style="width:${(av / m) * 100}%;background:${A.color}"></i></div></div></div><span class="v r">${a}</span></div>`; }).join('');
  const maxP = Math.max(g.clock.period, g.rules.periods), pcols = Array.from({ length: maxP }, (_, i) => i + 1);
  const line = `<table class="linescore"><thead><tr><th>Team</th>${pcols.map((p) => `<th>${perName(g, p)}</th>`).join('')}<th>T</th></tr></thead><tbody>${['home', 'away'].map((t) => `<tr><td><span style="display:flex;gap:8px;align-items:center"><i class="dot" style="background:${g.teams[t].color}"></i>${esc(g.teams[t].name)}</span></td>${pcols.map((p) => `<td>${per[t][p] || 0}</td>`).join('')}<td class="t">${T[t].goals}</td></tr>`).join('')}</tbody></table>`;
  const t = S.statTeam, team = g.teams[t];
  const plist = team.roster.map((p) => ({ p, s: P[t + ':' + p.id] })).filter((x) => x.s || g.events.length === 0 || true);
  const cell = (v) => `<td class="${v ? '' : 'z'}">${v ? +(+v).toFixed(1) : 0}</td>`;
  const prow = plist.map(({ p, s = {} }) => `<tr><td>${esc(p.num)}</td><td>${esc(p.name || '—')}${p.pos ? ` <small style="color:var(--mut)">${esc(p.pos)}</small>` : ''}</td>${cell(s.g)}${cell(s.a)}${cell((s.g || 0) + (s.a || 0))}${cell(s.sh)}${cell(s.sog)}${cell(s.gb)}${cell(s.to)}${cell(s.ct)}<td class="${(s.fow || s.fol) ? '' : 'z'}">${s.fow || 0}-${s.fol || 0}</td>${cell(s.pim)}${cell(s.sv)}${cell(s.ga)}</tr>`).join('');
  const tt = T[t];
  const goalies = team.roster.map((p) => ({ p, s: P[t + ':' + p.id] })).filter((x) => x.s && (x.s.sv || x.s.ga));
  return `<main class="page"><div class="page-h"><h1>${esc(H.name)} ${T.home.goals} – ${T.away.goals} ${esc(A.name)}</h1>
    <span class="chip-mode">${esc(cfg(g).name)} · ${g.final ? 'Final' : perName(g, g.clock.period) + ' ' + fmtMS(g.clock.remaining)}</span>
    <button class="btn sm" data-act="export-csv">${I.dl} CSV</button><button class="btn sm" data-act="export-json">${I.dl} Backup</button></div>
    <div class="kpis">${kpi('Shooting %', pct(T.home.goals, T.home.shots), pct(T.away.goals, T.away.shots))}${kpi('Save %', pct(T.home.saves, T.home.saves + T.home.ga), pct(T.away.saves, T.away.saves + T.away.ga))}${kpi(fo + ' %', pct(T.home.fow, T.home.fow + T.home.fol), pct(T.away.fow, T.away.fow + T.away.fol))}${kpi('Possession', totTop ? pct(g.top.home, totTop) : '—', totTop ? pct(g.top.away, totTop) : '—')}</div>
    <div class="cards"><div class="card"><h3><span style="color:${H.color}">${esc(H.abbr)}</span>Team comparison<span style="color:${A.color}">${esc(A.abbr)}</span></h3>${cmp}</div>
    <div style="display:flex;flex-direction:column;gap:14px"><div class="card"><h3>Scoring by period</h3>${line}</div>
    <div class="card"><h3>Goalies</h3>${['home', 'away'].map((tm) => { const gs = g.teams[tm].roster.map((p) => ({ p, s: P[tm + ':' + p.id] })).filter((x) => x.s && (x.s.sv || x.s.ga)); return gs.map(({ p, s }) => `<div class="cmp" style="grid-template-columns:1fr auto auto auto"><span><i class="dot" style="background:${g.teams[tm].color}"></i> #${esc(p.num)} ${esc(p.name)}</span><span class="v">${s.sv} SV</span><span class="v">${s.ga} GA</span><span class="v r">${pct(s.sv, s.sv + s.ga)}</span></div>`).join(''); }).join('') || '<p class="hint">Saves and goals against show here once a goalie is assigned. Add G after a player in the roster.</p>'}</div></div></div>
    <div class="card" style="margin-top:14px"><h3>Player box score<span class="filters">${['home', 'away'].map((x) => `<button class="fchip ${t === x ? 'on' : ''}" data-act="stat-team" data-v="${x}"><i class="dot" style="background:${g.teams[x].color}"></i>${esc(g.teams[x].name)}</button>`).join('')}</span></h3>
    <div class="scroller"><table class="box"><thead><tr><th>#</th><th>Player</th><th>G</th><th>A</th><th>Pts</th><th>Sh</th><th>SOG</th><th>GB</th><th>TO</th><th>CT</th><th>${g.rules.foLabel === 'Draw' ? 'DC' : 'FO'} W-L</th><th>PIM</th><th>SV</th><th>GA</th></tr></thead>
    <tbody>${prow || `<tr><td colspan="14" style="text-align:left;font-family:var(--fb);color:var(--mut)">No roster yet — tap the edit icon to add players.</td></tr>`}
    <tr class="tot"><td></td><td>Team totals</td><td>${tt.goals}</td><td>${tt.assists}</td><td>${tt.goals + tt.assists}</td><td>${tt.shots}</td><td>${tt.sog}</td><td>${tt.gb}</td><td>${tt.to}</td><td>${tt.ct}</td><td>${tt.fow}-${tt.fol}</td><td>${+tt.pim.toFixed(1)}</td><td>${tt.saves}</td><td>${tt.ga}</td></tr></tbody></table></div></div>
  </main>`;
}

function viewChart() {
  const g = S.cur, F = S.chartF, H = g.teams.home, A = g.teams.away;
  const shots = g.events.filter((e) => e.t === 'shot' && e.x != null && (F.team === 'all' || e.team === F.team) && (F.res === 'all' || e.res === F.res) && (F.per === 'all' || e.period === +F.per));
  const surf = cfg(g).surf, zs = ZONES[surf];
  const z = {}; zs.forEach((k) => (z[k] = { s: 0, g: 0, sog: 0 }));
  shots.forEach((e) => { const k = zoneOf(g.mode, e.x, e.y); z[k].s++; if (e.res === 'goal') z[k].g++; if (e.res === 'goal' || e.res === 'save') z[k].sog++; });
  const maxP = Math.max(g.clock.period, g.rules.periods);
  const chip = (k, v, l, extra = '') => `<button class="fchip ${F[k] === v ? 'on' : ''}" data-act="cf" data-k="${k}" data-v="${v}">${extra}${l}</button>`;
  const noSpot = g.events.filter((e) => e.t === 'shot' && e.x == null).length;
  return `<main class="page"><div class="page-h"><h1>Shot chart</h1><span class="hint">${shots.length} shot${shots.length === 1 ? '' : 's'} plotted${noSpot ? ` · ${noSpot} logged without a spot` : ''}</span></div>
    <div class="card" style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px">
      <div class="filters">${chip('team', 'all', 'Both teams')}${chip('team', 'home', esc(H.name), `<i class="dot" style="background:${H.color}"></i>`)}${chip('team', 'away', esc(A.name), `<i class="dot" style="background:${A.color}"></i>`)}</div>
      <div class="filters">${chip('res', 'all', 'All results')}${Object.entries(RES).map(([k, r]) => chip('res', k, r.l, `<i class="dot" style="background:${r.hex}"></i>`)).join('')}</div>
      <div class="filters">${chip('per', 'all', 'All periods')}${Array.from({ length: maxP }, (_, i) => chip('per', String(i + 1), perName(g, i + 1))).join('')}</div></div>
    <div class="chartgrid"><div class="card"><div class="chartsvg">${surfaceSVG(g.mode, { dots: shots })}</div>
      <div class="legend">${Object.entries(RES).map(([k, r]) => `<span><i class="dot" style="background:${k === 'miss' ? 'transparent' : r.hex};border:2px solid ${r.hex}"></i>${r.l}</span>`).join('')}</div></div>
      <div class="card"><h3>Shooting by zone</h3><table class="box zones"><thead><tr><th>Zone</th><th></th><th>Shots</th><th>SOG</th><th>Goals</th><th>Sh%</th></tr></thead><tbody>
      ${zs.map((k) => `<tr><td colspan="2" style="font-family:var(--fb);font-weight:700">${k}</td><td>${z[k].s}</td><td>${z[k].sog}</td><td>${z[k].g}</td><td>${pct(z[k].g, z[k].s)}</td></tr>`).join('')}</tbody></table>
      <p class="hint" style="margin-top:12px">${surf === 'box' ? 'Zones measured from the goal: doorstep within 15 ft, slot within 30 ft, perimeter beyond.' : 'Zones measured from the goal: crease within 6 yd, inside within 12 yd, outside beyond.'} Shots from behind the goal line count as X.</p></div></div>
  </main>`;
}

function viewLog() {
  const g = S.cur; let html = '', last = null;
  const evs = [...g.events].sort((a, b) => b.el - a.el);
  for (const e of evs) {
    if (e.period !== last) { html += `<div class="logp">${perName(g, e.period)}</div>`; last = e.period; }
    html += `<div class="logrow"><span class="t">${fmtMS(e.clock)}</span><i class="dot" style="background:${evColor(g, e)}"></i><span class="d">${esc(describe(g, e))}${e.t === 'shot' && e.x != null ? ` <small>· ${zoneOf(g.mode, e.x, e.y)}</small>` : ''}</span><button class="btn sm danger" data-act="del" data-v="${e.id}" aria-label="Delete event">${I.trash}</button></div>`;
  }
  return `<main class="page"><div class="page-h"><h1>Play-by-play</h1><span class="hint">${g.events.length} events · newest first</span>
    <button class="btn sm danger" data-act="del-game">${I.trash} Delete game</button></div><div class="card loglist">${html || '<p class="hint">Nothing logged yet.</p>'}</div></main>`;
}

// ---------------------------------------------------------------- sheets (modals)
function picker(g, team, key, selected, { none = 'Team', exclude = null } = {}) {
  const c = g.teams[team].color;
  return `<div class="pick" style="--c:${c}">${g.teams[team].roster.filter((p) => p.id !== exclude).map((p) => `<button class="pk ${selected === p.id ? 'on' : ''}" data-act="m-set" data-k="${key}" data-v="${p.id}"><b>${esc(p.num)}</b><small>${esc(p.name || p.pos || '')}</small></button>`).join('')}
    ${none ? `<button class="pk none ${!selected ? 'on' : ''}" data-act="m-set" data-k="${key}" data-v=""><b>${none}</b></button>` : ''}
    <div class="pk add"><div class="addnum"><input class="inp" id="add-${key}" inputmode="numeric" placeholder="#" maxlength="3" aria-label="Add jersey number"></div><button class="btn sm" style="margin-top:4px;min-height:28px" data-act="m-add" data-k="${key}" data-t="${team}">Add</button></div></div>`;
}
const teamTag = (g, t) => `<span class="tagteam" style="--c:${g.teams[t].color}"><i class="dot" style="background:${g.teams[t].color}"></i>${esc(g.teams[t].name)}</span>`;
const tog = (k, on, l) => `<button class="opt ${on ? 'on' : ''}" data-act="m-tog" data-k="${k}">${on ? '✓ ' : ''}${l}</button>`;
function renderSheet() {
  const root = $('#sheet-root'), M = S.M, g = S.cur;
  if (!M) { root.innerHTML = ''; return; }
  const scroll = root.querySelector('.sheet')?.scrollTop || 0;
  let body = '', title = '', canSave = true, saveL = 'Save';
  if (M.kind === 'shot') {
    title = 'Shot'; const o = opp(M.team);
    body += `<div style="display:flex;gap:16px;align-items:flex-start">${M.x != null ? `<div class="mapmini">${surfaceSVG(g.mode, { dots: [{ x: M.x, y: M.y, res: M.res || 'goal' }] })}</div>` : ''}<div style="flex:1">
      <div class="lbl">Result</div><div class="seg">${Object.entries(RES).map(([k, r]) => `<button class="opt res-${k} ${M.res === k ? 'on' : ''}" data-act="m-set" data-k="res" data-v="${k}"><i class="dot" style="background:${r.hex}"></i>${r.l}</button>`).join('')}</div>
      ${M.x != null ? `<p class="hint" style="margin-top:10px">Zone: <b>${zoneOf(g.mode, M.x, M.y)}</b></p>` : ''}</div></div>
      <div class="lbl">Shooter</div>${picker(g, M.team, 'shooter', M.shooter)}`;
    if (M.res === 'goal') body += `<div class="lbl">Assist</div>${picker(g, M.team, 'assist', M.assist, { none: 'None', exclude: M.shooter })}`;
    if (M.res === 'goal' || M.res === 'save') body += `<div class="lbl">${esc(g.teams[o].name)} goalie</div>${picker(g, o, 'goalie', M.goalie, { none: 'Unknown' })}`;
    body += `<div class="lbl">Tags</div><div class="seg">${cfg(g).girls && cfg(g).surf === 'field' ? tog('fp', M.fp, 'Free position') : ''}${tog('trans', M.trans, 'Transition')}</div>`;
    canSave = !!M.res; saveL = M.res === 'goal' ? 'Save goal' : 'Save shot';
  } else if (M.kind === 'gb') {
    title = 'Ground ball'; body += `<p class="hint">Tap the player who picked it up — it saves instantly.</p><div class="lbl">Player</div>${picker(g, M.team, 'player', M.player)}`; saveL = 'Save';
  } else if (M.kind === 'to') {
    title = 'Turnover'; body += `<div class="lbl">Turned over by</div>${picker(g, M.team, 'player', M.player)}<div class="lbl">Type</div><div class="seg"><button class="opt ${!M.forced ? 'on' : ''}" data-act="m-set" data-k="forced" data-v="">Unforced</button><button class="opt ${M.forced ? 'on' : ''}" data-act="m-set" data-k="forced" data-v="1">Forced — caused turnover</button></div>`;
    if (M.forced) body += `<div class="lbl">Caused by (${esc(g.teams[opp(M.team)].name)})</div>${picker(g, opp(M.team), 'causer', M.causer)}`;
  } else if (M.kind === 'fo') {
    const L = g.rules.foLabel; title = L === 'Draw' ? 'Draw control' : 'Face-off';
    body += `<div class="lbl">Won by</div><div class="seg">${['home', 'away'].map((t) => `<button class="opt ${M.team === t ? 'on' : ''}" data-act="m-team" data-v="${t}"><i class="dot" style="background:${g.teams[t].color}"></i>${esc(g.teams[t].name)}</button>`).join('')}</div>
      <div class="lbl">${L === 'Draw' ? 'Gained control' : 'Winner'} (${esc(g.teams[M.team].abbr)})</div>${picker(g, M.team, 'player', M.player)}
      <div class="lbl">${L === 'Draw' ? 'Opposing draw taker' : 'Opposing face-off man'} (${esc(g.teams[opp(M.team)].abbr)})</div>${picker(g, opp(M.team), 'loser', M.loser, { none: 'Unknown' })}
      <div class="lbl">Options</div><div class="seg">${tog('viol', M.viol, 'Won on violation')}${tog('gb', M.gb, 'Credit ground ball to winner')}</div>`;
  } else if (M.kind === 'pen') {
    const pk = penKind(g); title = pk === 'girls' ? 'Foul / card' : 'Penalty';
    body += `<div class="lbl">Player</div>${picker(g, M.team, 'player', M.player)}
      <div class="lbl">${pk === 'girls' ? 'Card' : 'Penalty time'}</div><div class="seg">${DURS[pk].map((d) => `<button class="opt ${M.dk === d.k ? 'on' : ''}" data-act="m-dur" data-v="${d.k}">${d.l}</button>`).join('')}</div>
      <div class="lbl">Foul</div><div class="seg">${FOULS[pk].map((f) => `<button class="opt ${M.foul === f ? 'on' : ''}" data-act="m-set" data-k="foul" data-v="${esc(f)}" style="min-height:44px">${esc(f)}</button>`).join('')}</div>
      ${M.dur ? `<div class="lbl">Release</div><div class="seg">${tog('rel', M.rel, 'Releasable on a goal')}</div>` : ''}`;
    canSave = !!M.dk;
  } else if (M.kind === 'clock') {
    title = 'Game clock';
    const maxP = g.rules.periods + 3;
    body += `<div class="lbl">Period</div><div class="seg">${Array.from({ length: maxP }, (_, i) => `<button class="opt ${M.period === i + 1 ? 'on' : ''}" data-act="m-per" data-v="${i + 1}">${perName(g, i + 1)}</button>`).join('')}</div>
      <div class="lbl">Time remaining</div><div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap"><span class="num" style="font-size:48px;font-weight:700;min-width:170px">${fmtMS(M.remaining)}</span>
      <div class="seg">${[[-60, '−1m'], [-10, '−10s'], [-1, '−1s'], [1, '+1s'], [10, '+10s'], [60, '+1m']].map(([v, l]) => `<button class="opt" data-act="m-adj" data-v="${v}">${l}</button>`).join('')}</div></div>
      ${g.rules.sc ? `<div class="lbl">Shot clock</div><div class="seg"><button class="opt" data-act="m-sc" data-v="${g.rules.sc}">Reset to ${g.rules.sc}</button></div>` : ''}`;
    saveL = 'Set clock';
  }
  const team = M.kind === 'shot' || M.kind === 'gb' || M.kind === 'to' || M.kind === 'pen' ? teamTag(g, M.team) : '';
  root.innerHTML = `<div class="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="${title}" data-stop>
    <div class="sheet-h"><h2>${title}</h2>${team}${['shot', 'gb', 'to', 'pen'].includes(M.kind) ? `<button class="btn sm" data-act="m-flip">${I.swap} Other team</button>` : ''}<button class="iconbtn" data-act="m-close" aria-label="Close">${I.x}</button></div>
    ${body}
    <div class="sheet-f"><button class="btn" data-act="m-close">Cancel</button><button class="btn primary" data-act="m-save" ${canSave ? '' : 'disabled style="opacity:.4"'}>${saveL}</button></div></div></div>`;
  const sh = root.querySelector('.sheet'); if (sh) sh.scrollTop = scroll;
}
function openSheet(kind, extra = {}) {
  const g = S.cur, t = S.actor;
  const base = { kind, team: t };
  if (kind === 'shot') Object.assign(base, { x: null, y: null, res: null, shooter: null, assist: null, goalie: g.teams[opp(t)].goalie, fp: false, trans: false });
  if (kind === 'fo') Object.assign(base, { player: null, loser: null, viol: false, gb: false });
  if (kind === 'pen') Object.assign(base, { player: null, foul: FOULS[penKind(g)][0], dk: null, dur: 0, rel: false });
  if (kind === 'to') Object.assign(base, { player: null, forced: false, causer: null });
  if (kind === 'clock') Object.assign(base, { period: g.clock.period, remaining: g.clock.remaining });
  S.M = Object.assign(base, extra); renderSheet();
}

// ---------------------------------------------------------------- recording
function stamp(g) { return { id: uid(), period: g.clock.period, clock: g.clock.remaining, el: g.elapsed + 0.0001 * g.events.length }; }
function setPoss(g, t) { if (g.poss !== t) { g.poss = t; if (g.rules.sc && t) g.sc = g.rules.sc; } }
function record(ev) {
  const g = S.cur; Object.assign(ev, stamp(g), ev.el ? {} : {}); g.events.push(ev);
  // possession logic
  if (ev.t === 'shot') {
    if (ev.res === 'goal') { setPoss(g, cfg(g).surf === 'box' ? opp(ev.team) : null); if (g.rules.sc) g.sc = g.rules.sc; bump(ev.team); }
    else if (ev.res === 'save') setPoss(g, opp(ev.team));
    else if (g.rules.sc && (ev.res === 'post')) g.sc = g.rules.sc;
    else if (ev.res === 'miss' || ev.res === 'block') setPoss(g, null);
  } else if (ev.t === 'gb' || ev.t === 'fo') setPoss(g, ev.team);
  else if (ev.t === 'to') setPoss(g, opp(ev.team));
  if (ev.t === 'fo' && ev.gb) g.events.push({ t: 'gb', team: ev.team, player: ev.player, ...stamp(g) });
  save(); S.M = null; render();
  toast(describe(g, ev), true);
}
function bump(t) { setTimeout(() => { const el = $('#score-' + t); if (el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); } }, 30); }
function commitSheet() {
  const M = S.M, g = S.cur;
  if (M.kind === 'shot') { if (!M.res) return; record({ t: 'shot', team: M.team, res: M.res, x: M.x, y: M.y, shooter: M.shooter || null, assist: M.res === 'goal' ? M.assist || null : null, goalie: M.res === 'goal' || M.res === 'save' ? M.goalie || null : null, fp: !!M.fp, trans: !!M.trans }); }
  else if (M.kind === 'gb') record({ t: 'gb', team: M.team, player: M.player || null });
  else if (M.kind === 'to') record({ t: 'to', team: M.team, player: M.player || null, forced: !!M.forced, causer: M.forced ? M.causer || null : null });
  else if (M.kind === 'fo') record({ t: 'fo', team: M.team, player: M.player || null, loser: M.loser || null, viol: !!M.viol, gb: !!M.gb });
  else if (M.kind === 'pen') { if (!M.dk) return; const d = DURS[penKind(g)].find((x) => x.k === M.dk); record({ t: 'pen', team: M.team, player: M.player || null, foul: M.foul, dur: d.d, rel: !!M.rel && d.d > 0, nmd: !!d.nmd, card: d.card || null }); }
  else if (M.kind === 'clock') { g.clock.period = M.period; g.clock.remaining = M.remaining; S.M = null; save(); render(); }
}

// ---------------------------------------------------------------- clock tick
let lastT = performance.now();
function tick() {
  const now = performance.now(), dt = Math.min(0.5, (now - lastT) / 1000); lastT = now;
  const g = S.cur; if (!g || !g.clock.running) return;
  g.clock.remaining -= dt; g.elapsed += dt;
  if (g.poss) g.top[g.poss] += dt;
  if (g.rules.sc && g.poss) g.sc = Math.max(0, g.sc - dt);
  if (g.clock.remaining <= 0) { g.clock.remaining = 0; g.clock.running = false; save(); if (S.view === 'live') render(); toast(`End of ${perName(g, g.clock.period)}`); return; }
  if (S.view === 'live') updateLive();
}
function updateLive() {
  const g = S.cur; if (!g) return;
  const c = $('#clk'); if (c) c.textContent = fmtClock(g.clock.remaining);
  const sc = $('#sc'); if (sc) { sc.querySelector('span').textContent = Math.ceil(g.sc); sc.classList.toggle('low', g.sc <= 10); }
  const tot = g.top.home + g.top.away;
  const th = $('#toph'), ta = $('#topa'); if (th) th.textContent = fmtMS(g.top.home); if (ta) ta.textContent = fmtMS(g.top.away);
  const mh = $('#topmh'), ma = $('#topma'); if (mh) { mh.style.width = tot ? (g.top.home / tot) * 100 - 0.5 + '%' : '0%'; ma.style.width = tot ? (g.top.away / tot) * 100 - 0.5 + '%' : '0%'; }
  const ps = penaltyState(g, g.elapsed, false);
  for (const t of ['home', 'away']) {
    const el = $('#pens-' + t); if (!el) continue;
    const mine = ps[t], theirs = ps[opp(t)];
    let h = mine.map((p) => `<span class="pb">${pShort(g, t, p.ev.player)} ${fmtMS(p.rem)}${p.ev.rel ? '' : ' NR'}</span>`).join('');
    if (theirs.length > mine.length) h = `<span class="pb emo">${cfg(g).surf === 'box' ? 'POWER PLAY' : 'MAN UP'} ${theirs.length - mine.length}</span>` + h;
    el.innerHTML = h;
  }
}
setInterval(tick, 100);

// ---------------------------------------------------------------- toast
let toastT;
function toast(msg, undo) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-act="undo">Undo</button>' : ''}`;
  t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------------------------------------------------------------- export
function download(name, text, type) {
  try { const b = new Blob([text], { type }); const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); toast('Downloaded ' + name); }
  catch (e) { toast('Download blocked in this preview'); }
}
function csv(g) {
  const { T, P } = computeStats(g), q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, L = [];
  L.push(['LaxTrack', cfg(g).name, g.date, g.venue].map(q).join(','));
  L.push(['Team', 'Goals', 'Assists', 'Shots', 'SOG', 'Saves', 'GA', 'GB', 'TO', 'CT', 'FO/DC W', 'FO/DC L', 'Penalties', 'PIM', 'EMO G', 'EMO Att', 'TOP (s)'].map(q).join(','));
  for (const t of ['home', 'away']) { const s = T[t]; L.push([g.teams[t].name, s.goals, s.assists, s.shots, s.sog, s.saves, s.ga, s.gb, s.to, s.ct, s.fow, s.fol, s.pens, s.pim, s.emoG, s.emoS, Math.round(g.top[t])].map(q).join(',')); }
  L.push(''); L.push(['Team', '#', 'Player', 'Pos', 'G', 'A', 'Pts', 'Sh', 'SOG', 'GB', 'TO', 'CT', 'FO W', 'FO L', 'Pen', 'PIM', 'SV', 'GA'].map(q).join(','));
  for (const t of ['home', 'away']) for (const p of g.teams[t].roster) { const s = P[t + ':' + p.id] || {}; L.push([g.teams[t].name, p.num, p.name, p.pos, s.g || 0, s.a || 0, (s.g || 0) + (s.a || 0), s.sh || 0, s.sog || 0, s.gb || 0, s.to || 0, s.ct || 0, s.fow || 0, s.fol || 0, s.pen || 0, s.pim || 0, s.sv || 0, s.ga || 0].map(q).join(',')); }
  L.push(''); L.push(['Period', 'Clock', 'Team', 'Event', 'X', 'Y', 'Zone'].map(q).join(','));
  for (const e of g.events) L.push([perName(g, e.period), fmtMS(e.clock), g.teams[e.team].name, describe(g, e), e.x != null ? Math.round(e.x) : '', e.y != null ? Math.round(e.y) : '', e.t === 'shot' && e.x != null ? zoneOf(g.mode, e.x, e.y) : ''].map(q).join(','));
  return L.join('\n');
}
const fileBase = (g) => `${g.teams.home.abbr}-vs-${g.teams.away.abbr}-${(g.date || '').replace(/\W+/g, '-')}`.toLowerCase();

// ---------------------------------------------------------------- sample game
function buildSample() {
  const d = defaultDraft('bf');
  Object.assign(d.home, { name: 'Columbus Patriots', abbr: 'CLB', color: '#2f80ed' });
  Object.assign(d.away, { name: 'Dayton Ridgebacks', abbr: 'DAY', color: '#f2994a' });
  d.homeRoster = '1 Ethan Cole G\n3 Ryland Wilson FO\n5 Mason Reed A\n7 Tyler Brooks A\n9 Jack Owens A\n11 Luke Hart M\n14 Owen Grant M\n18 Caleb Price M\n22 Nate Ford LSM\n27 Ben Ward D\n31 Max Hill D\n40 Sam Kerr D';
  d.awayRoster = '2 Aiden Ross G\n4 Liam Fox A\n6 Noah Pike A\n8 Eli Stone A\n10 Gavin Moss M\n13 Cole Dean M\n15 Drew Lane FO\n19 Jace Lowe M\n24 Hunter Shaw LSM\n28 Ty Banks D\n33 Wes Long D\n44 Reed Cruz D';
  d.venue = 'Sample data'; const g = createGame(d);
  let s = 11; const r = () => (s = (s * 9301 + 49297) % 233280) / 233280, pick = (a) => a[Math.floor(r() * a.length)];
  const field = (t) => g.teams[t].roster.filter((p) => p.pos !== 'G'), atk = (t) => g.teams[t].roster.filter((p) => ['A', 'M', 'FO'].includes(p.pos));
  const len = g.rules.len * 60; let el = 0;
  for (let p = 1; p <= 3; p++) {
    for (let k = 0; k < 22; k++) {
      el = (p - 1) * len + (k / 22) * len + r() * 20; const clock = len - (el - (p - 1) * len);
      const t = r() < 0.54 ? 'home' : 'away', base = { id: uid(), period: p, clock, el, team: t }, x = r();
      if (x < 0.5) {
        const a = (r() - 0.5) * 2.6, dist = 40 + r() * 240, res = pick(['goal', 'goal', 'save', 'save', 'save', 'miss', 'miss', 'block', 'post']);
        const sh = pick(atk(t)), as = r() < 0.55 ? pick(atk(t).filter((q) => q.id !== sh.id)) : null;
        g.events.push({ ...base, t: 'shot', res, x: 300 + Math.sin(a) * dist, y: Math.max(100, 150 + Math.cos(a) * dist * (Math.cos(a) < 0 ? 0.4 : 1)), shooter: sh.id, assist: res === 'goal' && as ? as.id : null, goalie: res === 'goal' || res === 'save' ? g.teams[opp(t)].goalie : null, fp: false, trans: r() < 0.2 });
      } else if (x < 0.72) g.events.push({ ...base, t: 'gb', player: pick(field(t)).id });
      else if (x < 0.86) { const f = r() < 0.5; g.events.push({ ...base, t: 'to', player: pick(field(t)).id, forced: f, causer: f ? pick(field(opp(t))).id : null }); }
      else if (x < 0.97) g.events.push({ ...base, t: 'fo', player: g.teams[t].roster.find((q) => q.pos === 'FO').id, loser: g.teams[opp(t)].roster.find((q) => q.pos === 'FO').id, viol: r() < 0.1 });
      else g.events.push({ ...base, t: 'pen', player: pick(field(t)).id, foul: pick(FOULS.field.slice(0, 6)), dur: pick([30, 60, 60]), rel: true, nmd: false, card: null });
    }
  }
  g.events.sort((a, b) => a.el - b.el);
  g.clock = { period: 3, remaining: 4 * 60 + 12, running: false }; g.elapsed = 2 * len + (len - 252); g.top = { home: 1092, away: 948 }; g.poss = 'home';
  return g;
}

// ---------------------------------------------------------------- events
function surfacePoint(svg, ev) {
  const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
  const p = pt.matrixTransform(svg.getScreenCTM().inverse());
  const s = SURF[cfg(S.cur).surf];
  return { x: Math.max(0, Math.min(s.w, p.x)), y: Math.max(0, Math.min(s.h, p.y)) };
}
document.addEventListener('pointerup', (ev) => {
  const svg = ev.target.closest && ev.target.closest('#surf'); if (!svg || S.M) return;
  const p = surfacePoint(svg, ev); S.pulse = p;
  openSheet('shot', { x: p.x, y: p.y });
  const holder = $('#surface'); if (holder) { const g = S.cur; holder.innerHTML = surfaceSVG(g.mode, { id: 'surf', tap: true, dots: g.events.filter((e) => e.t === 'shot' && e.team === S.actor && e.x != null && e.period === g.clock.period), pulse: p }); }
  S.pulse = null;
});
document.addEventListener('input', (ev) => {
  const k = ev.target.dataset && ev.target.dataset.in; if (!k || !S.draft) return;
  const [a, b] = k.split('.'); if (b) S.draft[a][b] = a && b === 'abbr' ? ev.target.value.toUpperCase() : ev.target.value; else S.draft[a] = ev.target.value;
});
document.addEventListener('change', (ev) => {
  if (ev.target.id !== 'importfile') return; const f = ev.target.files[0]; if (!f) return;
  f.text().then((txt) => { try { const data = JSON.parse(txt); const arr = Array.isArray(data) ? data : [data]; arr.forEach((g) => { if (g && g.teams && g.events) { g.id = g.id || uid(); S.games = S.games.filter((x) => x.id !== g.id); S.games.unshift(g); } }); persist(); render(); toast(`Imported ${arr.length} game${arr.length > 1 ? 's' : ''}`); } catch (e) { toast('That file is not a LaxTrack backup'); } });
});
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, v = el.dataset.v, g = S.cur;
  if (act === 'm-close' && ev.target.closest('[data-stop]') && !el.closest('.sheet-h,.sheet-f')) return; // clicks inside sheet don't close via scrim
  const sh = ev.target.closest('[data-stop]'); if (act === 'm-close' && el.classList.contains('scrim') && sh) return;
  switch (act) {
    case 'go-home': if (g) g.clock.running = false; save(); S.view = 'home'; S.cur = null; S.M = null; render(); break;
    case 'new': S.draft = defaultDraft(); S.view = 'setup'; render(); break;
    case 'sample': { const sg = buildSample(); S.games.unshift(sg); S.cur = sg; persist(); S.view = 'live'; render(); break; }
    case 'import': $('#importfile').click(); break;
    case 'open': S.cur = S.games.find((x) => x.id === v); S.actor = 'home'; S.view = 'live'; render(); break;
    case 'view': S.view = v; S.M = null; render(); break;
    case 'd-mode': { const m = MODES[v]; S.draft.mode = v; Object.assign(S.draft.rules, { periods: m.periods, len: m.len, ot: m.ot, sc: m.sc, foLabel: m.fo }); render(); break; }
    case 'd-color': S.draft[el.dataset.t].color = v; render(); break;
    case 'd-nums': { const t = el.dataset.t; const cur = S.draft[t + 'Roster'].trim(); const have = new Set(parseRoster(cur, 'x').map((p) => p.num)); const add = []; for (let i = 1; i <= 30; i++) if (!have.has(String(i))) add.push(String(i)); S.draft[t + 'Roster'] = (cur ? cur + '\n' : '') + add.join('\n'); render(); break; }
    case 'd-step': { const k = el.dataset.k, lim = { periods: [1, 4], len: [1, 30], ot: [1, 10], sc: [0, 90] }[k]; const step = k === 'sc' ? 5 : 1; S.draft.rules[k] = Math.max(lim[0], Math.min(lim[1], S.draft.rules[k] + step * +v)); render(); break; }
    case 'd-fo': S.draft.rules.foLabel = v; render(); break;
    case 'd-start': { const ng = createGame(S.draft); S.games.unshift(ng); S.cur = ng; S.actor = 'home'; persist(); S.view = 'live'; render(); toast('Game created — start the clock when play begins'); break; }
    case 'edit-game': { const d = defaultDraft(g.mode); Object.assign(d, { editing: true, date: g.date, venue: g.venue, rules: { ...g.rules }, home: { ...g.teams.home }, away: { ...g.teams.away }, homeRoster: rosterText(g.teams.home.roster), awayRoster: rosterText(g.teams.away.roster) }); g.clock.running = false; S.draft = d; S.view = 'setup'; render(); break; }
    case 'd-apply': {
      const d = S.draft; g.date = d.date; g.venue = d.venue; const oldLen = g.rules.len; g.rules = { ...d.rules };
      for (const t of ['home', 'away']) {
        const old = g.teams[t].roster, next = parseRoster(d[t + 'Roster'], t[0]);
        const used = new Set(g.events.flatMap((e) => [e.shooter, e.assist, e.goalie, e.player, e.causer, e.loser]).filter(Boolean));
        old.forEach((p) => { if (used.has(p.id) && !next.find((n) => n.id === p.id)) next.push(p); });
        const gk = next.find((p) => p.pos === 'G' || p.pos === 'GK');
        g.teams[t] = { ...g.teams[t], name: d[t].name, abbr: d[t].abbr, color: d[t].color, roster: next.sort((a, b) => +a.num - +b.num), goalie: gk ? gk.id : g.teams[t].goalie };
      }
      if (g.elapsed === 0 && oldLen !== g.rules.len) g.clock.remaining = g.rules.len * 60;
      save(); S.view = 'live'; render(); toast('Game updated'); break;
    }
    case 'clock-toggle': if (g.final) { toast('Game is final — tap Reopen to continue'); break; } if (g.clock.remaining <= 0) { toast('Period over — tap next period'); break; } g.clock.running = !g.clock.running; lastT = performance.now(); save(); render(); break;
    case 'next-period': g.clock.running = false; g.clock.period++; g.clock.remaining = perLen(g, g.clock.period); g.poss = null; if (g.rules.sc) g.sc = g.rules.sc; save(); render(); toast(`${perName(g, g.clock.period)} ready`); break;
    case 'clock-edit': g.clock.running = false; render(); openSheet('clock'); break;
    case 'sc-reset': g.sc = g.rules.sc; updateLive(); break;
    case 'poss': setPoss(g, v || null); save(); render(); break;
    case 'actor': S.actor = v; render(); break;
    case 'end-game': g.final = !g.final; g.clock.running = false; save(); render(); toast(g.final ? 'Marked final' : 'Game reopened'); break;
    case 'tmo': record({ t: 'tmo', team: S.actor }); g.clock.running = false; render(); break;
    case 'undo': { const e = g && g.events.pop(); if (e) { save(); render(); toast('Removed: ' + describe(g, e)); } else toast('Nothing to undo'); break; }
    case 'del': g.events = g.events.filter((e) => e.id !== v); save(); render(); break;
    case 'del-game': if (el.dataset.confirm) { S.games = S.games.filter((x) => x.id !== g.id); persist(); S.cur = null; S.view = 'home'; render(); toast('Game deleted'); } else { el.dataset.confirm = '1'; el.innerHTML = I.trash + ' Tap again to delete'; } break;
    case 'stat-team': S.statTeam = v; render(); break;
    case 'cf': S.chartF[el.dataset.k] = v; render(); break;
    case 'export-csv': download(fileBase(g) + '.csv', csv(g), 'text/csv'); break;
    case 'export-json': download(fileBase(g) + '.json', JSON.stringify(g, null, 1), 'application/json'); break;
    // sheet
    case 'm-open': openSheet(v); break;
    case 'm-close': S.M = null; renderSheet(); break;
    case 'm-save': commitSheet(); break;
    case 'm-flip': { const M = S.M; M.team = opp(M.team); ['shooter', 'assist', 'player', 'causer'].forEach((k) => (M[k] = null)); if (M.kind === 'shot') M.goalie = g.teams[opp(M.team)].goalie; renderSheet(); break; }
    case 'm-team': S.M.team = v; S.M.player = null; S.M.loser = null; renderSheet(); break;
    case 'm-set': { const k = el.dataset.k; S.M[k] = k === 'forced' ? !!v : (v || null); if (k === 'res' && v === 'goal' && S.M.assist === S.M.shooter) S.M.assist = null; if (S.M.kind === 'gb' && k === 'player') { commitSheet(); break; } renderSheet(); break; }
    case 'm-tog': S.M[el.dataset.k] = !S.M[el.dataset.k]; renderSheet(); break;
    case 'm-dur': { const d = DURS[penKind(g)].find((x) => x.k === v); Object.assign(S.M, { dk: v, dur: d.d, rel: d.rel }); renderSheet(); break; }
    case 'm-per': S.M.period = +v; S.M.remaining = perLen(g, +v); renderSheet(); break;
    case 'm-adj': S.M.remaining = Math.max(0, Math.min(perLen(g, S.M.period), S.M.remaining + +v)); renderSheet(); break;
    case 'm-sc': g.sc = g.rules.sc; toast('Shot clock reset'); break;
    case 'm-add': {
      const k = el.dataset.k, t = el.dataset.t, inp = $('#add-' + k), num = (inp.value || '').replace(/\D/g, ''); if (!num) { inp.focus(); break; }
      const id = t[0] + num; if (!g.teams[t].roster.find((p) => p.id === id)) { g.teams[t].roster.push({ id, num, name: '', pos: '' }); g.teams[t].roster.sort((a, b) => +a.num - +b.num); }
      S.M[k] = id; save(); if (S.M.kind === 'gb' && k === 'player') { commitSheet(); break; } renderSheet(); break;
    }
  }
});
// scrim click outside sheet closes
document.addEventListener('pointerdown', (ev) => { if (ev.target.classList && ev.target.classList.contains('scrim')) { S.M = null; renderSheet(); } });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && S.M) { S.M = null; renderSheet(); } if (ev.key === 'Enter' && ev.target.id && ev.target.id.startsWith('add-')) { const b = ev.target.closest('.pk').querySelector('[data-act="m-add"]'); b && b.click(); } });

render();
})();
