// 45-town.js — 煙雨鎮 (lane B 'build'): the mortal Jiangnan water town below the 雲夢山門.
// Contract: docs/modules/town.md (§2 buildings, §3.4 NPC bodies, §7.3 XX.town). Layout data: XX.world.town (lane A).
//
// · Static town = arch builder (XX.arch.addBuilder): meshed once into arch's buffer, 6 cells × {shell, detail} = 12 chunks
//   ('town:<cell>:shell|detail'), frustum + distance culled by arch's draw (shell far 700 m + reflections, detail far
//   150 m / 90 m at quality low). Same shader (fog, shadows, AO, tile / stone / lattice / plaster / willow / float).
// · Collision: XX.colliders (tag town:1); one XX.groundFns entry 'town:ground' (bbox early-out): bridge decks and
//   treads, 河埠頭 steps, quay copings, 望鎮台 terrace, pier, porches.
// · People + the two moving boats: one instanced program 'xtFolk' (2 draws; reflection pass only at quality high).
// · River mist cards + pickup glints: one instanced draw in XX.drawFxLate (quality ≥ med for the mist).
// Never throws in a tick (every list callback is guarded by core; everything else is try/catch'd and logged once).

const XX = window.XX;
if (!XX) return;
const TD = XX.world && XX.world.town;
const PI = Math.PI, TAU = PI * 2, hyp = Math.hypot;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TY = TD ? TD.y : 1.6;
function hs(s, k) { let h = 2166136261 ^ ((k || 0) * 374761393); s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return (h >>> 0) / 4294967296; }
const logOnce = {}; function err(label, e) { if (logOnce[label]) return; logOnce[label] = 1; try { XX.logErr('town:' + label, e); } catch (e2) { } }

// ====================================================================================================
// 0. XX.town — runtime object (created at load with ready:false so lane C can integrate early)
// ====================================================================================================
const TN = XX.town = Object.assign(XX.town || {}, {
  ready: false,
  cfg: { enabled: true, folk: true, folkDist: 90, folkDistLow: 60, detailDist: 150, detailDistLow: 90, mist: true, drizzle: false, boatSpeed: 1.2, glints: true },
  stats: { tris: 0, verts: 0, chunks: 0, colliders: 0, ground: 0, lights: 0, pools: 0, folk: 0, folkDrawn: 0, buildMs: 0, drawn: 0 },
  layout: TD || null,
  sites: [], npcs: [], props: [], boats: [], buildings: []
});
const byNpc = {}, bySite = {}, byProp = {}, byBoat = {};
let CLK = 0;   // town clock (s), advanced in folkTick
const NS = {};   // B-internal NPC state (never on the record: C owns the record's other fields)
function resolveY(x, z, from) {
  try { const g = XX.groundY(x, z, from === undefined ? Math.max(hAt(x, z), TY) + 3.2 : from); return isFinite(g) ? g : TY; } catch (e) { return TY; }
}
if (TD) {
  for (const s of TD.sites || []) { const r = { id: s.id, name: s.name, npc: s.npc, x: s.x, y: TY, z: s.z, door: [s.door[0], TY, s.door[1]], r: 2.4, icon: s.icon }; TN.sites.push(r); bySite[s.id] = r; }
  for (const n of TD.npcs || []) {
    const r = { id: n.id, name: n.name, title: n.title || '', role: n.role, site: n.site || null, x: n.x, y: n.id === 'yunshang' ? 8 : TY,   /* [XX route] 雲裳 waits at the 問道坪 (y 8) */ z: n.z, yaw: n.yaw || 0, r: 2.4, scale: n.scale || 1,
      look: n.look || '', anim: n.anim || 'idle', ambient: !!n.ambient, walker: !!n.walker, hidden: false };
    if (n.route) r.route = n.route.map(p => p.slice());
    if (n.day) r.day = true; if (n.night) r.night = true; if (n.boat) r.boat = n.boat;
    TN.npcs.push(r); byNpc[n.id] = r;
  }
  for (const p of TD.props || []) { const r = { id: p.id, name: p.name, kind: p.kind, site: p.site || null, x: p.x, y: TY, z: p.z, yaw: p.yaw || 0, r: p.r || 1.8, glint: p.kind === 'pickup' || p.kind === 'quest' }; TN.props.push(r); byProp[p.id] = r; }
  for (const b of TD.boats || []) { const r = { id: b.id, kind: b.kind, x: b.x, y: 0, z: b.z, yaw: b.yaw || 0, moving: !b.moored }; TN.boats.push(r); byBoat[b.id] = r; }
}
TN.npc = id => byNpc[id] || null;
TN.site = id => bySite[id] || null;
TN.prop = id => byProp[id] || null;
TN.boat = id => byBoat[id] || null;
TN.face = function (id, x, z, sec) { const s = NS[id]; if (!s || !isFinite(x) || !isFinite(z)) return; s.faceX = x; s.faceZ = z; s.faceUntil = CLK + (sec === undefined ? 4 : sec); };
TN.setAnim = function (id, anim) { const r = byNpc[id]; if (r && typeof anim === 'string') r.anim = anim; };
TN.emote = function (id, kind) { const s = NS[id]; if (!s) return; s.emote = String(kind || 'nod'); s.emoteT = 0; };
TN.setHidden = function (id, on) { const r = byNpc[id]; if (r) r.hidden = !!on; };
TN.setPos = function (id, x, z, yaw) {
  const r = byNpc[id]; if (!r || !isFinite(x) || !isFinite(z)) return;
  r.x = x; r.z = z; if (isFinite(yaw)) r.yaw = yaw; r.y = resolveY(x, z); const s = NS[id]; if (s) { s.yaw = r.yaw; s.pinned = true; }
};
TN.headPos = function (id, out) {
  const r = byNpc[id]; out = out || [0, 0, 0]; if (!r) { out[0] = out[1] = out[2] = 0; return out; }
  const s = NS[id]; out[0] = r.x; out[1] = r.y + 1.78 * (r.scale || 1) - (s && s.sit ? .45 * (r.scale || 1) : 0); out[2] = r.z; return out;
};
TN.lamp = function () { try { return XX.arch && XX.arch.lamp ? XX.arch.lamp() : 0; } catch (e) { return 0; } };
// ferryRide: the ferry boat leaves its pier for ~3 s, onDone fires, then the boat waits at the other pier. Never throws;
// onDone is called exactly once even if nothing can be animated.
TN.ferryRide = function (fromId, toId, onDone) {
  let done = false; const fin = () => { if (done) return; done = true; try { if (typeof onDone === 'function') onDone(); } catch (e) { err('ferryDone', e); } };
  try {
    const b = byBoat.b3; if (!b || !TN.ready) { setTimeout(fin, 0); return; }
    const north = (toId === 'northPier' || toId === 'gate' || toId === 'north');
    FERRY.t = 0; FERRY.dur = 3; FERRY.from = [b.x, b.z, b.yaw]; FERRY.to = north ? FERRY.north : FERRY.south; FERRY.cb = fin; FERRY.on = true;
    setTimeout(fin, 4500);   // safety: the tick may be paused (menus)
  } catch (e) { err('ferry', e); setTimeout(fin, 0); }
};
const FERRY = { on: false, t: 0, dur: 3, from: null, to: null, cb: null, south: [-2, -353, -PI / 2], north: [12.6, -212.2, PI * .5] };

if (!TD) { XX.logErr('town:layout', new Error('XX.world.town missing — town not built')); return; }

// ====================================================================================================
// 1. build helpers (kit = XX.arch.kit; all geometry lot-local: +Z = front / forward, +X = left, y relative to TY)
// ====================================================================================================
const PMISS = [];
let K = null, M = null, SH = true, GPL = [], LIT = 0, POOLS = 0;
const P = {
  plaster: [.88, .86, .81], plasterW: [.84, .83, .79], plasterG: [.70, .70, .68], granite: [.53, .53, .51], quay: [.50, .52, .52], coping: [.55, .56, .55], graniteLt: [.60, .60, .57], graniteDk: [.43, .44, .43],
  tile: [.165, .175, .185], tileDk: [.12, .125, .13], timber: [.24, .16, .11], timberLt: [.40, .28, .18], timberRed: [.36, .17, .11], lacquer: [.075, .065, .06],
  red: [.62, .12, .08], ochre: [.64, .44, .27], straw: [.66, .56, .34], bamboo: [.56, .60, .34], brick: [.38, .34, .31], paper: [.88, .82, .66],
  iron: [.20, .20, .21], bronze: [.36, .30, .20], jar: [.30, .20, .13], jarGlaze: [.18, .14, .11], cloth1: [.20, .28, .48], cloth2: [.72, .62, .40], cloth3: [.66, .22, .16],
  leaf: [.30, .45, .20], soil: [.30, .23, .16], willow: [.45, .55, .35], water: [.20, .30, .30]
};
const ST = {   // plaque styles (arch atlas; [XX town] styled cells)
  sign: { key: 'sign', bg: '#2a1a10', bg2: '#150d08', fg: '#ecc864', border: '#8d6a30' },
  signv: { key: 'signv', bg: '#2a1a10', bg2: '#150d08', fg: '#ecc864', border: '#8d6a30', v: true },
  gate: { key: 'gate', bg: '#3a4048', bg2: '#2a2f36', fg: '#f1e2b8', border: '#9aa0a6' },
  dang: { key: 'dang', bg: '#d2cdc2', bg2: '#c8c3b8', fg: '#161412', sq: true, shadow: false },
  cl: (key, bg, fg) => ({ key, bg, bg2: bg, fg: fg || '#f0ead8', v: true, cloth: true, shadow: 'rgba(0,0,0,.3)' })
};
const shell = fn => { if (SH) fn(); };
const detail = fn => { if (!SH) fn(); };
const sub = (x, y, z, yaw, fn) => K.sub(x, y, z, yaw, fn);
function st(c, m, jit, p1, p2) { K.style(c, m === undefined ? M.PLAIN : m, jit || 0, p1, p2); }
function bx(cx, y0, cz, sx, sy, sz, o) { K.box(cx, y0, cz, sx, sy, sz, o); }
// world-space collider / ground helpers (shell pass only)
const col = (x, z, hw, hd, a, y0, y1) => { if (SH) K.colBox(x, z, hw, hd, a, y0, y1); };
const colC = (x, z, r, y0, y1) => { if (SH) K.colCircle(x, z, r, y0, y1); };
const gB = (x, z, hw, hd, y) => { if (SH) K.gBox(x, z, hw, hd, y); };
const gR = (x, z, hw, hd, a, ya, yb, n, arch) => { if (SH) K.gRamp(x, z, hw, hd, a, ya, yb, n, arch); };
function lantern(x, y, z, s, pool) {   // red hanging lantern (detail pass), registers a light
  if (SH) return; K.noPool(!pool); K.hangLantern(x, y, z, s || .9); K.noPool(false); LIT++; if (pool) POOLS++;
}
function lampMesh(x, y, z, s) {   // red lantern mesh without a light (interiors): glows with the lamp level only
  if (SH) return; s = s || 1;
  sub(x, y, z, 0, () => {
    st([.12, .1, .09], M.PLAIN); bx(0, -.3 * s, 0, .03, .3 * s, .03);
    st([.75, .58, .25], M.GOLD, 0, 1); K.lathe(0, -.36 * s, 0, [[.1 * s, 0], [.12 * s, .06 * s], [.05 * s, .08 * s]], 6);
    st([.86, .2, .1], M.GLOW, 0, 0); K.setEmis(255); K.lathe(0, -.82 * s, 0, [[.1 * s, 0], [.2 * s, .1 * s], [.23 * s, .23 * s], [.2 * s, .37 * s], [.1 * s, .46 * s]], 7); K.setEmis(0);
    st([.75, .58, .25], M.GOLD, 0, 1); K.lathe(0, -.88 * s, 0, [[.05 * s, 0], [.11 * s, .06 * s]], 6);
  });
}
function bracketLantern(x, y, z, dir, s, pool) {   // timber arm out of a wall (dir: local +1 = +Z) + lantern
  if (SH) return; st(P.timber, M.WOOD); K.sweep([[x, y, z], [x, y + .12, z + dir * .32], [x, y + .05, z + dir * .55]], .06, .06, { bot: 1 });
  lantern(x, y + .02, z + dir * .52, s || .8, pool);
}
// textured sign (lacquer board / cloth): quad facing local +Z centred at (x,y,z); v = vertical column
function sign(x, y, z, w, h, text, sty, o) {
  if (SH) return; o = o || {};
  const id = K.plaqueTry(text, sty); if (id < 0) PMISS.push(text);
  sub(x, y, z, o.yaw || 0, () => {
    if (!o.noFrame) { st(o.frame || P.timber, M.WOOD); bx(0, -h / 2 - .06, -.05, w + .12, h + .12, .08, { bot: 1 }); }
    if (id < 0) { st(o.blank || P.lacquer, M.PLAIN); K.face([-w / 2, -h / 2, .01], [w / 2, -h / 2, .01], [w / 2, h / 2, .01], [-w / 2, h / 2, .01]); return; }
    K.style([1, 1, 1], M.PLAQUE, 0, id, sty && sty.v ? 1 : 0);
    K.face([-w / 2, -h / 2, .012], [w / 2, -h / 2, .012], [w / 2, h / 2, .012], [-w / 2, h / 2, .012], 0, 0, 1, 1);
    if (o.back) { K.face([w / 2, -h / 2, -.11], [-w / 2, -h / 2, -.11], [-w / 2, h / 2, -.11], [w / 2, h / 2, -.11], 0, 0, 1, 1); }
  });
}
// 幌子: shop banner hanging from a timber arm at (x,y,z) projecting along local +X*side; glyph cloth both faces
function huangzi(x, y, z, side, glyph, bg, fg) {
  if (SH) return;
  st(P.timber, M.WOOD); K.sweep([[x, y, z], [x + side * 1.0, y + .08, z]], .07, .07, { bot: 1 });
  st(P.bamboo, M.WOOD); bx(x + side * .95, y - .05, z, .04, .1, .04);
  const id = K.plaqueTry(glyph, ST.cl('h' + glyph, bg, fg)); if (id < 0) PMISS.push(glyph);
  sub(x + side * .62, y - .95, z, PI / 2, () => {   // cloth plane faces local +X of the parent (along the street)
    if (id < 0) return;
    K.style([1, 1, 1], M.PLAQUE, 0, id, 1);
    K.face([-.3, -.8, 0], [.3, -.8, 0], [.3, .8, 0], [-.3, .8, 0], 0, 0, 1, 1);
    K.face([.3, -.8, -.01], [-.3, -.8, -.01], [-.3, .8, -.01], [.3, .8, -.01], 0, 0, 1, 1);
    st([.6, .1, .08], M.PLAIN); bx(0, .78, 0, .66, .06, .04);
  });
}
// plaster walls of a rect (band); skip(k): 0 left(+X) 1 back(-Z) 2 right(-X) 3 front(+Z)
function walls(x0, x1, z0, z1, y0, y1, o) {
  o = o || {};
  st(o.col || P.plaster, M.PLASTER, .015, o.seed || 0, clamp((y1 - y0) * 20, 0, 255));
  K.band(K.rectPoly((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2), y0, y1, 0, 0, { skip: o.skip, ao0: .9, ao1: o.ao1 === undefined ? .62 : o.ao1 });
}
function plasterQuad(p0, p1, p2, p3, base, top, seed) {   // one plaster face; v = metres above `base`
  st(P.plaster, M.PLASTER, .015, seed || 0, clamp((top - base) * 20, 0, 255));
  const len = hyp(p1[0] - p0[0], p1[2] - p0[2]);
  K.face(p0, p1, p2, p3, 0, p0[1] - base, len, p3[1] - base, .9, .65);
}
function plinth(x0, x1, z0, z1, h) { st(P.granite, M.STONE, .03, 0); bx((x0 + x1) / 2, -.6, (z0 + z1) / 2, x1 - x0, h + .6, z1 - z0, { ao0: .7 }); }
// double-pitch 硬山 roof, ridge along local X. zF > zB eave lines, yE eave height, yR ridge.
// o: sag, up (end lift), ridge (bool), orn ('wen'|'buji'|null), endsCap (close gable triangles with plaster), hipEnds
function gableRoof(x0, x1, zF, zB, yE, yR, o) {
  o = o || {};
  const zc = (zF + zB) / 2, hd = (zF - zB) / 2, sag = o.sag === undefined ? .42 : o.sag, up = o.up || 0, nx = Math.max(3, Math.round((x1 - x0) / 1.6));
  const rows = [0, .2, .42, .64, .84, 1], prof = v => v * (1 - sag) + sag * (1 - (1 - v) * (1 - v));
  const Y = (u, v) => yR - (yR - yE) * prof(v) + up * Math.pow(Math.abs(2 * u - 1), 4) * v * v;
  const slopeLen = hyp(hd, yR - yE);
  for (const sg of [1, -1]) {
    st(o.tile || P.tile, M.TILE, .03, 0, 1); const base = K.nv;
    for (let i = 0; i <= nx; i++) for (const v of rows) {
      const u = i / nx, x = lerp(x0, x1, u), z = zc + sg * hd * v, y = Y(u, v);
      const e = .01, dy = (Y(u, Math.min(v + e, 1)) - Y(u, Math.max(v - e, 0))) / (Math.min(v + e, 1) - Math.max(v - e, 0)) / hd;
      const l = hyp(1, dy); K.V(x, y, z, 0, 1 / l, -dy * sg / l, x, v * slopeLen, lerp(.82, 1, clamp(v * 2, 0, 1)));
    }
    const nr = rows.length;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nr - 1; j++) { const q = base + i * nr + j; K.Q(q, q + nr, q + nr + 1, q + 1); }
    // drip-tile fascia
    st(P.tileDk, M.EAVE, 0, 1);
    for (let i = 0; i < nx; i++) {
      const ua = i / nx, ub = (i + 1) / nx, xa = lerp(x0, x1, ua), xb = lerp(x0, x1, ub), z = zc + sg * hd, ya = Y(ua, 1), yb = Y(ub, 1);
      K.face([xa, ya - .16, z], [xb, yb - .16, z], [xb, yb + .02, z], [xa, ya + .02, z], xa, 0, xb, 1);
    }
  }
  if (o.ridge !== false) {
    st(P.tileDk, M.PLAIN, .02);
    K.sweep([[x0 + .05, yR - .06, zc], [x1 - .05, yR - .06, zc]], .3, .3, { vert: 1 });
    st(P.plasterW, M.PLAIN); K.sweep([[x0 + .1, yR + .06, zc], [x1 - .1, yR + .06, zc]], .32, .05, { vert: 1, noCap: 1 });
    if (o.orn !== null) for (const sx of [-1, 1]) {
      const xe = sx > 0 ? x1 - .05 : x0 + .05;
      st(P.tileDk, M.PLAIN);
      K.sweep([[xe - sx * .35, yR + .1, zc], [xe, yR + .16, zc], [xe + sx * .18, yR + .42, zc], [xe + sx * .08, yR + .62, zc]], .2, .2, { taper: t => 1 - t * .45 });
    }
  }
  if (o.endsCap) for (const sx of [-1, 1]) {   // plaster gable triangle (plain 硬山 flush ends)
    const xe = sx > 0 ? x1 - (o.capIn || .2) : x0 + (o.capIn || .2), pts = [];
    for (let k = 0; k <= 8; k++) { const v = Math.abs(1 - k / 4); pts.push([xe, Y(sx > 0 ? 1 : 0, v) - .02, zc + (k / 4 - 1) * hd]); }
    st(P.plaster, M.PLASTER, .01, 0, 60);
    for (let k = 0; k < 8; k++) { const a = pts[k], b = pts[k + 1]; K.face([xe, yE - .3, a[2]], [xe, yE - .3, b[2]], b, a, a[2], a[1] - yE + 3, b[2], b[1] - yE + 3); }
  }
  return Y;
}
// single-slope pent roof (腰簷 / 披簷 / awning) along local X from zIn (yIn) out to zOut (yOut)
function pentRoof(x0, x1, zIn, zOut, yIn, yOut, o) {
  o = o || {}; const nx = Math.max(2, Math.round((x1 - x0) / 1.8)), rows = [0, .5, 1], len = hyp(zOut - zIn, yIn - yOut), sg = Math.sign(zOut - zIn) || 1;
  st(o.tile || P.tile, M.TILE, .03, 0, 1); const base = K.nv;
  const dy = (yIn - yOut) / Math.abs(zOut - zIn), l = hyp(1, dy);
  for (let i = 0; i <= nx; i++) for (const v of rows) { const x = lerp(x0, x1, i / nx), y = lerp(yIn, yOut, v) - .06 * Math.sin(v * PI); K.V(x, y, lerp(zIn, zOut, v), 0, 1 / l, sg * dy / l, x, v * len, lerp(.75, 1, v)); }
  for (let i = 0; i < nx; i++) for (let j = 0; j < 2; j++) { const q = base + i * 3 + j; K.Q(q, q + 3, q + 4, q + 1); }
  st(P.tileDk, M.EAVE, 0, 1); const zo = zOut;
  K.face([x0, yOut - .14, zo], [x1, yOut - .14, zo], [x1, yOut + .02, zo], [x0, yOut + .02, zo], 0, 0, x1 - x0, 1);
  if (o.ridge !== false) { st(P.tileDk, M.PLAIN); K.sweep([[x0, yIn - .04, zIn + sg * .06], [x1, yIn - .04, zIn + sg * .06]], .16, .14, { vert: 1 }); }
}
// gable wall slab at x = xw (outer side sgx), between zF..zB, from yB up to the profile; type 'mt2'|'mt3'|'plain'|'guan'
function gable(xw, sgx, zF, zB, yB, yE, yR, type, Yroof) {
  const t = .34, zc = (zF + zB) / 2, hd = (zF - zB) / 2 + .12, prof = [];
  if (type === 'mt2' || type === 'mt3') {
    const n = type === 'mt3' ? 3 : 2, top = yR + .75, low = yE + .62, dh = (top - low) / (n - 1), e = [];
    for (let i = 0; i < n; i++) e.push(hd * (i + 1) / n);
    // levels: L_i = top - i*dh on |z-zc| in (e_{i-1}, e_i]
    const pts = [];
    for (let i = n - 1; i >= 0; i--) { const L = top - i * dh; pts.push([zc + e[i], L]); pts.push([zc + (i ? e[i - 1] : 0), L]); }
    for (let i = 0; i < n; i++) { const L = top - i * dh; if (i === 0) { pts.push([zc - 0, L]); } pts.push([zc - (i ? e[i - 1] : 0), L]); pts.push([zc - e[i], L]); }
    // de-dup consecutive equal points
    for (const q of pts) { const l = prof[prof.length - 1]; if (!l || Math.abs(l[0] - q[0]) > 1e-4 || Math.abs(l[1] - q[1]) > 1e-4) prof.push(q); }
  } else if (type === 'guan') {
    for (let k = 0; k <= 14; k++) { const z = zF + .12 - (zF - zB + .24) * k / 14, a = Math.abs(z - zc) / hd; prof.push([z, yE + .45 + (yR + 1.05 - yE - .45) * Math.pow(Math.cos(a * PI / 2), 1.25)]); }
  } else {
    for (let k = 0; k <= 8; k++) { const v = Math.abs(1 - k / 4); prof.push([zc + (1 - k / 4) * hd, Yroof ? Yroof(.5, v) + .16 : lerp(yR, yE, v) + .16]); }
  }
  const xo = xw + sgx * t / 2, xi = xw - sgx * t / 2, seed = Math.round(hs(xw * 7 + zF, 3) * 200);
  st(P.plaster, M.PLASTER, .012, seed, clamp((yR + 1 - yB) * 20, 0, 255));
  for (let k = 0; k < prof.length - 1; k++) {
    const a = prof[k], b = prof[k + 1]; if (Math.abs(a[0] - b[0]) < 1e-4) {   // riser
      const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      K.face([xo, y0, a[0]], [xi, y0, a[0]], [xi, y1, a[0]], [xo, y1, a[0]], 0, y0 - 1.9, t, y1 - 1.9); continue;
    }
    for (const xx of [xo, xi]) K.face([xx, yB, a[0]], [xx, yB, b[0]], [xx, b[1], b[0]], [xx, a[1], a[0]], a[0], yB - .3, b[0], b[1] - .3 + (yB - yB), .9, .8);
  }
  const f = prof[0], l = prof[prof.length - 1];
  for (const q of [f, l]) K.face([xo, yB, q[0]], [xi, yB, q[0]], [xi, q[1], q[0]], [xo, q[1], q[0]], 0, yB - .3, t, q[1] - .3);
  // coping: tile cap on every run (horizontal or sloped), 座頭 at the outer ends of horizontal steps
  st(P.tileDk, M.PLAIN, .02);
  for (let k = 0; k < prof.length - 1; k++) {
    const a = prof[k], b = prof[k + 1]; if (Math.abs(a[0] - b[0]) < 1e-4) continue;
    const dz = Math.sign(b[0] - a[0]), ext = .14;
    K.sweep([[xw, a[1], a[0] - dz * ext], [xw, b[1], b[0] + dz * ext]], t + .3, .1, { vert: 1 });
    K.sweep([[xw, a[1] + .1, a[0] - dz * ext * .5], [xw, b[1] + .1, b[0] + dz * ext * .5]], .12, .1, { vert: 1 });
  }
  if (type === 'mt2' || type === 'mt3') {
    for (let k = 0; k < prof.length - 1; k++) {
      const a = prof[k], b = prof[k + 1]; if (Math.abs(a[0] - b[0]) < 1e-4 || Math.abs(a[1] - b[1]) > 1e-3) continue;
      // outer end = the end farther from zc
      const outer = Math.abs(a[0] - zc) > Math.abs(b[0] - zc) ? a : b, d = Math.sign(outer[0] - zc) || 1;
      K.sweep([[xw, outer[1] + .08, outer[0] - d * .1], [xw, outer[1] + .2, outer[0] + d * .16], [xw, outer[1] + .42, outer[0] + d * .3]], .34, .12, { taper: q => 1 - q * .5 });
    }
  }
  return prof;
}
// lattice window panel (lit at night) on a facade plane z (facing +Z)
function windowPanel(cx, y0, z, w, h, o) {
  o = o || {};
  st(o.frame || P.timber, M.WOOD); bx(cx, y0 - .08, z + .02, w + .16, .08, .1); bx(cx, y0 + h, z + .02, w + .16, .08, .1);
  bx(cx - w / 2 - .04, y0, z + .02, .08, h, .1); bx(cx + w / 2 + .04, y0, z + .02, .08, h, .1);
  K.style(o.col || P.timberRed, M.LATTICE, .02, o.type === undefined ? 2 : o.type, clamp(h * 20, 0, 255));
  const n = Math.max(1, Math.round(w / .5));
  K.face([cx + w / 2, y0, z + .03], [cx - w / 2, y0, z + .03], [cx - w / 2, y0 + h, z + .03], [cx + w / 2, y0 + h, z + .03], 0, 0, n, 1);
  if (o.sill !== false) { st(P.granite, M.PLAIN); bx(cx, y0 - .16, z + .06, w + .3, .08, .18); }
}
// door on a facade plane (facing +Z): stone frame, lacquer leaves, 春聯, step; o.open = leaves swung in
function door(cx, z, w, h, o) {
  o = o || {};
  st(P.granite, M.STONE, .02, 0); bx(cx - w / 2 - .09, 0, z + .03, .18, h + .02, .16); bx(cx + w / 2 + .09, 0, z + .03, .18, h + .02, .16); bx(cx, h, z + .03, w + .4, .2, .18);
  if (o.open) { st([.05, .045, .045], M.PLAIN); K.face([cx + w / 2, 0, z - .05], [cx - w / 2, 0, z - .05], [cx - w / 2, h, z - .05], [cx + w / 2, h, z - .05]); st(P.lacquer, M.WOOD); bx(cx + w / 2 - .05, 0, z - .45, .06, h, .8); bx(cx - w / 2 + .05, 0, z - .45, .06, h, .8); }
  else { st(o.col || P.lacquer, M.WOOD); K.face([cx + w / 2, 0, z + .01], [cx - w / 2, 0, z + .01], [cx - w / 2, h, z + .01], [cx + w / 2, h, z + .01]); st(P.bronze, M.GOLD, 0, 1); bx(cx - .12, h * .48, z + .02, .06, .1, .04); bx(cx + .12, h * .48, z + .02, .06, .1, .04); }
  if (o.couplets !== false) { st(P.red, M.PLAIN, .03); bx(cx - w / 2 - .34, h * .25, z + .02, .24, h * .62, .02); bx(cx + w / 2 + .34, h * .25, z + .02, .24, h * .62, .02); bx(cx, h + .24, z + .02, w * .8, .22, .02); }
  st(P.granite, M.STONE, .02, 3); bx(cx, -.5, z + .25, w + .5, .5 + (o.step || 0), .5);
}
// 門罩: small tile hood over a door
function hood(cx, y, z, w) { st(P.timber, M.WOOD); bx(cx - w / 2 + .1, y - .25, z + .25, .08, .25, .5); bx(cx + w / 2 - .1, y - .25, z + .25, .08, .25, .5); pentRoof(cx - w / 2, cx + w / 2, z, z + .62, y + .28, y - .02, { ridge: true }); }
function contact(x, z, rx, rz, k) { if (SH) K.blob(x, z, rx, rz, k || .5); }

// ====================================================================================================
// 2. buildings (lot-local; front = +Z at z = d/2)
// ====================================================================================================
const PL = .3;   // plinth / floor height above the street
// generic Jiangnan house. o: floors, h1, h2, gable, front ('door'|'shop'|'open'|'wall'), balcony, lanterns, upperPlaster, wall,
// noWaist, doorX, wide (door width), sign [text, sty], huang [glyph, bg, fg], winBack
function house(L, o) {
  o = o || {};
  const id = L.id, r = k => hs(id, k), w = o.w || L.w, d = o.d || L.d, hx = w / 2, hz = d / 2;
  const fl = o.floors || L.floors || 1, h1 = o.h1 || (3.1 + r(1) * .4), h2 = fl > 1 ? (o.h2 || 2.7 + r(2) * .3) : 0;
  const yF2 = PL + h1, yE = PL + h1 + h2, rise = Math.min(hz * .58, 2.5), yR = yE + rise, ov = .72;
  const gt = o.gable || (r(3) < .42 ? 'mt3' : r(3) < .74 ? 'mt2' : 'plain');
  const mt = gt !== 'plain', front = o.front || 'door';
  const zF = hz + ov, zB = -hz - ov, yEave = yE - ov * rise / hz * .7;
  const proj = fl > 1 && front !== 'shop' && !o.balcony && !o.upperPlaster ? .32 : 0;
  const rx0 = mt || gt === 'guan' ? -hx + .17 : -hx - .28, rx1 = -rx0;
  const rec = front === 'shop' ? 1.7 : 0;
  shell(() => {
    plinth(-hx - .08, hx + .08, -hz - .08, hz + .08, PL);
    // walls: ground storey all round except an open front; upper storey: sides + back (+ front when plastered)
    const openF = front === 'shop' || front === 'open';
    walls(-hx, hx, -hz, hz, PL, fl > 1 ? yF2 : yE, { skip: openF ? (k => k === 3) : null, seed: r(4) * 200, ao1: fl > 1 ? .85 : .62 });
    if (fl > 1) walls(-hx, hx, -hz, hz, yF2, yE, { skip: o.upperPlaster ? null : (k => k === 3), seed: r(5) * 200 });
    if (openF) {   // lintel band over the open front
      const yl = fl > 1 ? yF2 : yE; plasterQuad([hx, yl - .45, hz], [-hx, yl - .45, hz], [-hx, yl, hz], [hx, yl, hz], PL, yl);
      // recessed back wall + ceiling + floor of the shop bay / open hall
      const zb = front === 'shop' ? hz - rec : -hz + .02;
      if (front === 'shop') { st([.30, .26, .22], M.WOOD, .02); K.face([hx, PL, zb], [-hx, PL, zb], [-hx, yl - .4, zb], [hx, yl - .4, zb], 0, 0, w, yl); }
      st(P.timber, M.WOOD); K.face([-hx, yl - .44, hz], [hx, yl - .44, hz], [hx, yl - .44, zb], [-hx, yl - .44, zb]);
      st(P.graniteLt, M.STONE, .02, 3); K.face([-hx, PL + .01, zb], [hx, PL + .01, zb], [hx, PL + .01, hz], [-hx, PL + .01, hz], 0, 0, w, hz - zb);
      for (const sx of [-1, 1]) { st(P.timber, M.WOOD, .03); bx(sx * (hx - .12), PL, hz - .12, .2, yl - .45 - PL, .2); }
      gB(0, (zb + hz) / 2, hx - .2, (hz - zb) / 2, PL);
    }
    // gables (stepped 馬頭牆 / 觀音兜 / plain)
    if (gt === 'plain') gableRoof(rx0, rx1, zF, zB, yEave, yR, { endsCap: true, capIn: .45, up: .12 });
    else gableRoof(rx0, rx1, zF, zB, yEave, yR, { orn: null });
    if (mt || gt === 'guan') for (const sx of [-1, 1]) gable(sx * hx, sx, zF - .55, zB + .55, yE - .35, yE, yR, gt);
    contact(0, 0, hx + .9, hz + .9, .42);
    if (front === 'open') {   // open hall: walls + front posts only (the floor is walkable)
      col(0, -hz, hx + .05, .2, 0, -1, yE + 1.5); for (const sx of [-1, 1]) { col(sx * hx, 0, .2, hz + .05, 0, -1, yE + 1.5); colC(sx * (hx - .12), hz - .12, .18, -1, yE); }
      st(P.timber, M.WOOD, .03); for (const sx of [-1, 1]) { bx(sx * hx / 3, PL, hz - .3, .24, yE - PL - .4, .24); colC(sx * hx / 3, hz - .3, .16, -1, yE); }
    } else col(0, -rec / 2, hx + .05, hz - rec / 2 + .05, 0, -1, yE + 1.5);
  });
  // ---- front facade ----
  const lit = o.lanterns === undefined ? r(6) < .23 : o.lanterns;
  if (front === 'door' || front === 'wall') {
    detail(() => {
      const dx = o.doorX === undefined ? (w > 6 ? 0 : (r(7) - .5) * (w - 2.4) * .6) : o.doorX, dw = o.wide || 1.3;
      if (front === 'door') sub(0, PL, 0, 0, () => { door(dx, hz, dw, 2.25, { open: o.open, couplets: true }); });
      if (front === 'door' && !o.noHood) hood(dx, PL + 2.62, hz, dw + .9);
      const shut = o.shutters !== undefined ? o.shutters : (front === 'door' && !L.site && isFinite(L.x) && TD.canalDist(L.x + Math.sin(L.yaw) * (hz + 3), L.z + Math.cos(L.yaw) * (hz + 3)) < 6.5);
      if (shut) {   // 門板: plank shutters across the street front (canal-side trades), a few boards taken down
        const yT = Math.min(PL + 2.45, (fl > 1 ? yF2 : yE) - .35), x0 = -hx + .35, x1 = hx - .35, n = Math.max(4, Math.round((x1 - x0) / .32));
        st(P.timber, M.WOOD, .02); bx(0, yT, hz + .02, x1 - x0 + .2, .14, .16); bx(0, PL, hz + .02, x1 - x0 + .2, .1, .16);
        for (let k = 0; k < n; k++) {
          const xa = lerp(x0, x1, k / n), xb = lerp(x0, x1, (k + 1) / n), xm = (xa + xb) / 2;
          if (Math.abs(xm - dx) < dw / 2 + .05) continue;
          const off = hs(id + 'mb', k) < .22;
          st(off ? [.10, .08, .07] : (k % 2 ? [.40, .29, .19] : [.36, .26, .17]), M.WOOD, .03); bx(xm, PL + .1, hz + (off ? -.25 : .03), xb - xa - .025, yT - PL - .1, .05);
        }
      } else {
        const nwin = Math.floor((w - dw - 1.2) / 2.2);
        for (let k = 0; k < nwin; k++) for (const sx of [-1, 1]) { const x = dx + sx * (dw / 2 + 1.0 + k * 2.1); if (Math.abs(x) < hx - .8) windowPanel(x, PL + 1.0, hz, 1.1, 1.15, { type: 2 }); }
      }
      if (fl === 1 && w > 5) windowPanel(0, yE - .9, -hz - .04, 1.0, .5, { type: 2, sill: false });
    });
  }
  if (front === 'shop') detail(() => shopInterior(hx, hz, rec, PL, fl > 1 ? yF2 : yE, o.goods || 'general'));
  if (fl > 1) {
    if (!o.upperPlaster) {
      shell(() => {   // timber upper facade (projecting 挑樓)
        const zf = hz + proj;
        st(P.timber, M.WOOD, .03); bx(0, yF2 - .12, hz + proj / 2, w, .22, proj + .12);
        const n = Math.max(2, Math.round(w / 1.7));
        for (let k = 0; k <= n; k++) { const x = -hx + .1 + (w - .2) * k / n; bx(x, yF2, zf, .14, yE - yF2, .14); }
        if (proj > 0) for (const sx of [-1, 1]) { st(P.timber, M.WOOD); K.face([sx * (hx - .03), yF2, hz], [sx * (hx - .03), yF2, zf], [sx * (hx - .03), yE, zf], [sx * (hx - .03), yE, hz]); }
        K.style(P.timberRed, M.LATTICE, .02, 0, clamp((yE - yF2 - .1) * 20, 0, 255));
        K.face([hx - .1, yF2 + .1, zf], [-hx + .1, yF2 + .1, zf], [-hx + .1, yE - .02, zf], [hx - .1, yE - .02, zf], 0, 0, n * 2, 1);
      });
    } else detail(() => { for (const sx of [-1, 1]) windowPanel(sx * w * .24, yF2 + .7, hz, 1.0, 1.1, { type: 2 }); });
    if (!o.noSideWin) detail(() => { for (const sx of [-1, 1]) if (r(10 + sx) < .7) sub(sx * (hx + .01), 0, (r(12) - .5) * hz * .5, sx * PI / 2, () => windowPanel(0, yF2 + .75, 0, .8, .85, { type: 2 })); });
    if (o.balcony) shell(() => {   // cantilevered balcony with 美人靠
      const bz = hz + 1.05;
      st(P.timber, M.WOOD, .03); bx(0, yF2 - .16, hz + .55, w - .3, .18, 1.1);
      for (let k = 0; k <= 4; k++) { const x = -hx + .3 + (w - .6) * k / 4; K.sweep([[x, yF2 - 1.0, hz], [x, yF2 - .55, hz + .55], [x, yF2 - .16, bz - .05]], .1, .1, { bot: 1 }); bx(x, yF2, bz - .05, .1, 1.0, .1); }
      bx(0, yF2 + .42, bz - .05, w - .3, .06, .08);
      sub(0, yF2 + .44, bz - .05, 0, () => { K.style(P.timberRed, M.LATTICE, .02, 2, 12); K.face([hx - .15, 0, 0], [-hx + .15, 0, 0], [-hx + .15, .6, .18], [hx - .15, .6, .18], 0, 0, Math.round(w * 2.5), 1); });
      st(P.timber, M.WOOD); K.sweep([[-hx + .15, yF2 + 1.04, bz + .13], [hx - .15, yF2 + 1.04, bz + .13]], .08, .06, { vert: 1 });
    });
    if (!o.noWaist) shell(() => pentRoof(-hx - .05, hx + .05, hz + proj, hz + proj + .95, yF2 + .45, yF2 + .02));
  }
  if (lit) {
    const ly = fl > 1 ? yF2 - .05 : yE - .3, lz = hz + (fl > 1 ? proj + .95 : .45);
    detail(() => { for (const sx of [-1, 1]) lantern(sx * (Math.min(hx - .7, 2.2)), ly, lz, .8, o.pool !== false && sx > 0); });
  }
  if (o.sign) { const sy = o.signY || (fl > 1 ? yF2 - .55 : yE - .62); sign(0, sy, hz + .1, Math.min(w * .5, o.sign[0].length * .62 + .5), .62, o.sign[0], o.sign[1] || ST.sign); }
  if (o.huang) huangzi(hx - .35, (fl > 1 ? yF2 - .2 : yE - .35), hz + .5, 1, o.huang[0], o.huang[1], o.huang[2]);
  if (r(8) < .3 && !L.site) detail(() => pots(hx - .6, hz + .35));
  return { yE, yR, yF2, hx, hz };
}
function pots(x, z) {   // potted plants by the door
  st(P.jar, M.PLAIN, .05); K.lathe(x, PL, z, [[.12, 0], [.2, .12], [.2, .34], [.24, .38]], 7);
  st(P.leaf, M.PLAIN, .12); K.lathe(x, PL + .36, z, [[.22, 0], [.34, .18], [.22, .42], [0, .52]], 6);
}
function shopInterior(hx, hz, rec, y0, yl, goods) {
  const zb = hz - rec;
  st(P.timberLt, M.WOOD, .03); bx(-.6, y0, hz - .55, 2 * hx - 2.4, .95, .5);   // counter (gap at +X side)
  st(P.timber, M.WOOD); bx(-.6, y0 + .95, hz - .55, 2 * hx - 2.3, .06, .62);
  for (let k = 0; k < 3; k++) { st(P.timber, M.WOOD); bx(0, y0 + .9 + k * .65, zb + .18, 2 * hx - .6, .05, .34); }
  if (goods === 'herbs') {   // 藥櫃: drawer wall
    st([.42, .28, .17], M.WOOD, .02); bx(0, y0, zb + .2, 2 * hx - 1.2, yl - y0 - .7, .36);
    st([.20, .13, .08], M.PLAIN); for (let i = 1; i < 6; i++) bx(-hx + .6 + (2 * hx - 1.2) * i / 6, y0, zb + .39, .03, yl - y0 - .7, .02);
    for (let j = 1; j < 5; j++) bx(0, y0 + (yl - y0 - .7) * j / 5, zb + .39, 2 * hx - 1.2, .03, .02);
  } else {
    for (let k = 0; k < 7; k++) { const x = -hx + .7 + k * (2 * hx - 1.4) / 6, y = y0 + .95 + (k % 3) * .65; st(k % 2 ? P.jar : P.straw, M.PLAIN, .08); K.lathe(x, y, zb + .2, [[.1, 0], [.15, .12], [.13, .26], [.08, .3]], 6); }
  }
  if (goods === 'general') for (let k = 0; k < 3; k++) { st(P.straw, M.PLAIN, .06); K.lathe(-hx + .8 + k * .9, yl - 1.25, hz - .3, [[.04, 0], [.22, .12], [.26, .3], [.02, .32]], 7); st(P.timber, M.PLAIN); bx(-hx + .8 + k * .9, yl - .93, hz - .3, .02, .5, .02); }
}
function stools(x, z, n, rad) { for (let k = 0; k < n; k++) { const a = k / n * TAU + .4; st(P.timberLt, M.WOOD, .05); K.lathe(x + Math.sin(a) * rad, 0, z + Math.cos(a) * rad, [[.16, 0], [.12, .2], [.16, .42], [.18, .45], [0, .46]], 6); } }
function table(x, z, rr, h) { st(P.timberLt, M.WOOD, .04); bx(x, (h || .78) - .06, z, rr * 2, .06, rr * 2); st(P.timber, M.WOOD); for (const a of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) bx(x + a[0] * (rr - .1), 0, z + a[1] * (rr - .1), .07, (h || .78) - .06, .07); }
function jars(x, z, n, sc) { for (let k = 0; k < n; k++) { const a = hs(x * 3 + z, k) * TAU, rr = k ? .55 : 0, s = (sc || 1) * (.8 + hs(z, k) * .4); st(k % 2 ? P.jarGlaze : P.jar, M.GOLD, .04, 1); K.lathe(x + Math.sin(a) * rr, 0, z + Math.cos(a) * rr, [[.2 * s, 0], [.34 * s, .22 * s], [.36 * s, .45 * s], [.24 * s, .72 * s], [.2 * s, .78 * s], [.22 * s, .82 * s], [0, .8 * s]], 8); } }
function sacks(x, z, n) { for (let k = 0; k < n; k++) { st([.80, .74, .60], M.CLOTH, .04, 0, 3); K.lathe(x + (k % 3) * .5, (k > 2 ? .55 : 0), z + (k % 2) * .1, [[.2, 0], [.27, .18], [.25, .45], [.12, .58], [0, .6]], 7); } }
function laundry(x0, z0, x1, z1, cols) {   // bamboo pole on two crossed posts with cloth
  st(P.bamboo, M.WOOD); for (const p of [[x0, z0], [x1, z1]]) { K.sweep([[p[0] - .3, 0, p[1]], [p[0] + .05, 2.1, p[1]]], .05, .05, {}); K.sweep([[p[0] + .3, 0, p[1]], [p[0] - .05, 2.1, p[1]]], .05, .05, {}); }
  K.sweep([[x0, 2.02, z0], [x1, 2.02, z1]], .05, .05, { vert: 1 });
  const n = cols.length;
  for (let k = 0; k < n; k++) {
    const t0 = (k + .2) / n, t1 = (k + .85) / n, a = [lerp(x0, x1, t0), lerp(z0, z1, t0)], b = [lerp(x0, x1, t1), lerp(z0, z1, t1)], ln = .8 + hs(x0, k) * .6;
    K.style(cols[k], M.CLOTH, .03); K.setP(0, 3);   // plain cloth (no sect emblem)
    const rows = 4;
    for (let j = 0; j < rows; j++) {
      const v0 = j / rows, v1 = (j + 1) / rows;
      K.setP(v0 * 255); const A = K.V(a[0], 2.0 - ln * v0, a[1], 0, 0, 1, 0, v0), B = K.V(b[0], 2.0 - ln * v0, b[1], 0, 0, 1, 1, v0);
      K.setP(v1 * 255); const Cc = K.V(b[0], 2.0 - ln * v1, b[1], 0, 0, 1, 1, v1), D = K.V(a[0], 2.0 - ln * v1, a[1], 0, 0, 1, 0, v1);
      K.Q(A, B, Cc, D);
    }
  }
}
// enclosure wall segment (local), plaster with tile coping, collider
function wallSeg(x0, z0, x1, z1, h, o) {
  o = o || {};
  const dx = x1 - x0, dz = z1 - z0, l = hyp(dx, dz), a = Math.atan2(dx, dz), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  shell(() => {
    sub(mx, 0, mz, a, () => {
      st(P.granite, M.STONE, .02, 0); bx(0, -.5, 0, .42, .8, l + .1);
      st(P.plaster, M.PLASTER, .015, hs(x0 + z0, 1) * 200, clamp(h * 20, 0, 255)); bx(0, .3, 0, .32, h - .3, l, { noTop: 1, ao1: .75 });
      st(P.tileDk, M.PLAIN, .02); K.sweep([[0, h, -l / 2 - .12], [0, h, l / 2 + .12]], .66, .1, { vert: 1 });
      K.sweep([[0, h + .1, -l / 2 - .05], [0, h + .1, l / 2 + .05]], .14, .12, { vert: 1 });
      if (o.lou) for (let k = 1; k < Math.floor(l / 1.6); k++) if (k % 2) {   // 漏窗: grey tile tracery in a stone frame (not a black hole)
        const zc = -l / 2 + k * 1.6, yc = h - .95;
        st([.60, .60, .58], M.STONE, .02, 3); bx(0, yc - .38, zc, .38, .08, .82); bx(0, yc + .3, zc, .38, .08, .82); bx(0, yc - .3, zc - .37, .38, .6, .08); bx(0, yc - .3, zc + .37, .38, .6, .08);
        st([.22, .23, .24], M.PLAIN); bx(0, yc - .3, zc, .335, .6, .66);
        st([.52, .53, .53], M.PLAIN); for (const q of [-.18, 0, .18]) { bx(0, yc - .3, zc + q, .35, .6, .035); bx(0, yc - .03 + q * .9 - .1, zc, .35, .035, .66); }
      }
    });
    col(mx, mz, .2, l / 2, a, -1, h + .1);
  });
}
// 門樓 gate house at local front z (facing +Z), opening width gw
function gateHouse(z, gw, h, text, o) {
  o = o || {};
  const hw = gw / 2 + 1.0;
  shell(() => {
    st(P.plaster, M.PLASTER, .015, 40, clamp((h + .4) * 20, 0, 255));
    for (const sx of [-1, 1]) bx(sx * (gw / 2 + .5), 0, z, 1.0, h + .3, .6);
    st(P.granite, M.STONE, .02, 0); for (const sx of [-1, 1]) bx(sx * (gw / 2 + .1), 0, z + .2, .2, h - .45, .3); bx(0, h - .5, z + .2, gw + .6, .25, .3);
    st(P.timber, M.WOOD); bx(0, h - .25, z, gw + 2.2, .3, 1.0);
    gableRoof(-hw - .3, hw + .3, z + 1.05, z - 1.05, h + .25, h + 1.15, { endsCap: true, capIn: .3, up: .18 });
    col(-(gw / 2 + .5), z, .5, .32, 0, -1, h + 1); col(gw / 2 + .5, z, .5, .32, 0, -1, h + 1);
    if (o.wings) for (const sx of [-1, 1]) {   // 八字牆
      sub(sx * (gw / 2 + 1.0), 0, z, sx * -.55, () => {
        st(P.granite, M.STONE, .02, 1); bx(sx * 1.2, -.3, .15, 2.56, .75, .46);                                             // plinth
        st(P.plaster, M.PLASTER, .015, 77, clamp(h * 20, 0, 255)); bx(sx * 1.2, .45, .15, 2.4, h - .95, .34, { noTop: 1 });
        st(P.tileDk, M.PLAIN); K.sweep([[sx * 2.5, h - .5, .15], [sx * -.1, h - .5, .15]], .78, .1, { vert: 1 });           // tiled coping
        st(P.tile, M.TILE, .02, 0); for (const sz of [-1, 1]) K.face([sx * 2.5, h - .4, .15 + sz * .39], [sx * -.1, h - .4, .15 + sz * .39], [sx * -.1, h - .26, .15], [sx * 2.5, h - .26, .15], 0, 0, 2.6, .4);
        st(P.tileDk, M.PLAIN); K.sweep([[sx * 2.55, h - .26, .15], [sx * -.15, h - .26, .15]], .14, .12, { vert: 1 });
        st([.36, .35, .34], M.STONE, .02, 0); bx(sx * 1.2, h * .22, .33, 1.55, 1.5, .05);                                    // 磚雕 panel: brick frame
        st([.64, .62, .58], M.STONE, .02, 3); bx(sx * 1.2, h * .22 + .14, .36, 1.25, 1.22, .03);
        st([.44, .43, .41], M.PLAIN); bx(sx * 1.2, h * .22 + .5, .38, .5, .5, .02); bx(sx * 1.2, h * .22 + .72, .39, .7, .06, .01); bx(sx * 1.2, h * .22 + .48, .39, .06, .55, .01);
      });
      col(sx * (gw / 2 + 2.0), z + .55, 1.2, .2, sx * -.55 + PI / 2, -1, h);
    }
  });
  detail(() => {
    st(P.lacquer, M.WOOD); for (const sx of [-1, 1]) bx(sx * (gw / 2 - .1), 0, z - .55, .08, h - .55, gw / 2 - .1 > .9 ? .9 : gw / 2 - .1);
    st(P.granite, M.STONE, .02, 3); bx(0, -.4, z + .5, gw + .8, .55, .6);
    st(P.red, M.PLAIN, .03); for (const sx of [-1, 1]) bx(sx * (gw / 2 + .55), .9, z + .31, .26, 1.5, .02);
    for (const sx of [-1, 1]) lantern(sx * (gw / 2 + .35), h - .5, z + .75, .85, sx > 0);
  });
  if (text) sign(0, h + .02, z + .52, Math.min(gw + .6, text.length * .6 + .5), .58, text, o.sty || ST.sign);
}

// world <-> lot-local
function toLocal(L, wx, wz) { const dx = wx - L.x, dz = wz - L.z, f = [Math.sin(L.yaw), Math.cos(L.yaw)], l = [Math.cos(L.yaw), -Math.sin(L.yaw)]; return [dx * l[0] + dz * l[1], dx * f[0] + dz * f[1]]; }
const fake = (id, w, d, floors) => ({ id, w, d, floors: floors || 1 });

function buildInn(L) {
  const h = house(L, { floors: 2, balcony: true, gable: 'mt3', front: 'door', wide: 1.8, open: true, lanterns: true, sign: ['臨水客棧'], huang: ['酒', '#7a1f14'], h1: 3.4 });
  detail(() => { for (const x of [-4, 4]) lantern(x, h.yF2 - .2, h.hz + 1.0, .75, false); table(-4.2, h.hz + 1.3, .45); stools(-4.2, h.hz + 1.3, 3, .7); jars(5.4, h.hz + .7, 3, .9); });
}
function buildTea(L) {
  const h = house(L, { front: 'open', h1: 3.7, gable: 'mt3', lanterns: true, sign: ['聽雨茶館'], huang: ['茶', '#2b3f63'] });
  // deep awning over the quay on posts
  shell(() => {
    const z0 = h.hz + .05, z1 = h.hz + 2.7;
    pentRoof(-h.hx + .3, h.hx - .3, z0, z1, h.yE - .4, h.yE - 1.05);
    st(P.timber, M.WOOD, .03); for (const x of [-h.hx + .5, -1.6, 1.6, h.hx - .5]) { bx(x, 0, z1 - .25, .16, h.yE - 1.05, .16); colC(x, z1 - .25, .12, -1, 3); }
    bx(0, h.yE - 1.2, z1 - .25, 2 * h.hx - .8, .16, .16);
  });
  detail(() => {
    for (const x of [-3.2, 0, 3.2]) { table(x, h.hz + 1.3, .42); stools(x, h.hz + 1.3, 4, .62); }
    { const c = toLocal(L, 11.3, -270.25); st([.86, .84, .78], M.GOLD, .02, 1); K.lathe(c[0], .78, c[1], [[.035, 0], [.05, .05], [.045, .07], [0, .065]], 7); K.lathe(c[0] + .25, .78, c[1] - .1, [[.035, 0], [.05, .05], [.045, .07], [0, .065]], 7); }   // cups under 阿蓮's kettle
    for (const x of [-3, 0, 3]) { table(x, -1, .5); stools(x, -1, 4, .75); }
    st(P.timber, M.WOOD); bx(0, PL, -h.hz + .5, 2 * h.hx - 1.2, 1.0, .6);   // tea counter
    jars(-h.hx + .9, -h.hz + .8, 2, .8);
    for (let k = 0; k < 4; k++) { st(k % 2 ? P.bronze : [.30, .26, .22], M.GOLD, .03, 1); K.lathe(-2.4 + k * 1.3, PL + 1.0, -h.hz + .5, [[.1, 0], [.15, .08], [.14, .18], [.07, .24], [0, .26]], 8); }   // kettles on the counter
    st(P.brick, M.STONE, .04, 4); bx(h.hx - 1.3, PL, -h.hz + .75, 1.1, .8, .9); st([1, .5, .2], M.GLOW, 0, 255); K.setEmis(170); bx(h.hx - 1.3, PL + .8, -h.hz + .75, .5, .02, .4); K.setEmis(0);   // stove
    st(P.bronze, M.GOLD, .02, 1); K.lathe(h.hx - 1.3, PL + .82, -h.hz + .75, [[.16, 0], [.2, .12], [.12, .26], [0, .28]], 8);
    for (let k = 0; k < 3; k++) { const x = -3 + k * 3; st([.24, .17, .12], M.WOOD); bx(x, PL + 1.6, -h.hz + .13, .9, 1.7, .03); st([.86, .82, .70], M.PLAIN, .03); bx(x, PL + 1.72, -h.hz + .15, .76, 1.46, .01); st([.28, .30, .30], M.PLAIN); bx(x + (k - 1) * .05, PL + 2.0, -h.hz + .158, .4, .6, .005); }   // hanging scrolls
    for (const x of [-3, 3]) { table(x, -3.1, .45); stools(x, -3.1, 4, .7); }
    for (const x of [-4.5, -1.5, 1.5, 4.5]) lantern(x, h.yE - 1.25, h.hz + 2.4, .7, false);
    // chess table (下棋老者) on the quay
    const c = toLocal(L, 12.5, -266); table(c[0], c[1], .38, .7); st(P.paper, M.PLAIN); bx(c[0], .7, c[1], .55, .01, .55);
    const s1 = toLocal(L, 12.5, -265.2), s2 = toLocal(L, 12.5, -266.8); for (const q of [s1, s2]) { st(P.granite, M.PLAIN, .05); K.lathe(q[0], 0, q[1], [[.2, 0], [.17, .42], [0, .44]], 7); }
  });
}
function buildSmith(L) {
  const h = house(L, { front: 'open', h1: 3.3, gable: 'plain', lanterns: true, sign: ['周記鐵匠鋪'], huang: ['鐵', '#3b3936'] });
  shell(() => {   // brick hearth + chimney through the roof (back-left corner)
    st(P.brick, M.STONE, .04, 4); bx(2.0, PL, -2.2, 2.2, 1.0, 1.8); bx(2.6, PL + 1.0, -3.2, 1.0, h.yR + 1.4 - PL - 1.0, 1.0);
    st(P.tileDk, M.PLAIN); bx(2.6, h.yR + 1.4, -3.2, 1.3, .12, 1.3);
    col(2.0, -2.4, 1.15, 1.1, 0, -1, 3);
  });
  detail(() => {
    st([1, .62, .25], M.FLAME, 0, 90); K.setEmis(255); for (let k = 0; k < 4; k++) K.lathe(1.5 + k * .34, PL + 1.06, -2.0 + (k % 2 ? .18 : -.15), [[.24, 0], [.2, .16], [.13, .34], [.06, .5], [0, .62 + .08 * (k % 3)]], 8); K.setEmis(0);   // broad licking hearth fire (p1: flame height scale)
    K.light(2.0, PL + 1.5, -2.0, 1.4, [1, .55, .2], 1.3, 'fire', true); LIT++; POOLS++;
    { const av = toLocal(L, 6.55, -289), g = H(6.55, -289) > 1.2 ? 1.65 - TY : 0;   // anvil in front of 周鐵匠 (his hammer lands on it)
      st(P.timber, M.WOOD, .04); K.lathe(av[0], g, av[1], [[.3, 0], [.28, .42], [.3, .48], [0, .48]], 8);
      st(P.iron, M.GOLD, 0, 1); bx(av[0], g + .48, av[1], .3, .22, .5); bx(av[0], g + .7, av[1], .34, .12, .78); K.sweep([[av[0], g + .76, av[1] + .39], [av[0], g + .74, av[1] + .58]], .12, .08, {});
      colC(av[0], av[1], .4, -1, 1.2); }
    st(P.brick, M.GLOW, 0, 255); K.setEmis(150); bx(2.0, PL + 1.0, -2.0, 1.5, .1, 1.1); K.setEmis(0);   // ember bed (always glowing)
    st([.9, .45, .15], M.GLOW, 0, 255); K.setEmis(200); bx(2.6, h.yR + 1.38, -3.2, .5, .03, .5); K.setEmis(0);   // glow at the chimney mouth
    st(P.timberLt, M.WOOD); bx(-2.6, PL, -2.4, .8, .9, 1.6);   // bellows
    st(P.iron, M.PLAIN); for (let k = 0; k < 4; k++) bx(-h.hx + .6, PL + .6 + k * .4, -1 + k * .5, .06, .9, .06);
    jars(h.hx - .8, h.hz + .5, 1, .8);
  });
}
function buildPawn(L) {
  const h = house(L, { floors: 2, upperPlaster: true, front: 'door', h1: 3.6, h2: 3.1, gable: 'mt3', wide: 1.6, open: true, lanterns: true, noWaist: true, sign: ['永和當鋪'] });
  sign(-h.hx * .52, h.yF2 + 1.55, h.hz + .03, 2.0, 2.0, '當', ST.dang, { noFrame: true });
  detail(() => { st([.07, .06, .06], M.PLAIN); bx(2.45, PL + 1.15, h.hz + .005, 1.42, 1.25, .03); st(P.granite, M.STONE, .02, 0); bx(2.45, PL + 1.05, h.hz + .01, 1.7, .1, .2);   // recessed opening + sill behind the grille
    st(P.iron, M.PLAIN); for (let k = 0; k < 6; k++) bx(1.9 + k * .22, PL + 1.2, h.hz + .05, .04, 1.1, .04); st(P.timber, M.WOOD); bx(2.45, PL + 1.15, h.hz + .05, 1.5, .08, .1); bx(2.45, PL + 2.32, h.hz + .05, 1.5, .08, .1); });
}
function buildShop(L, o) {
  const h = house(L, Object.assign({ front: 'shop', lanterns: true, gable: 'mt2' }, o));
  if (o.goods === 'general') detail(() => { sacks(h.hx - 1.6, h.hz + .5, 5); st(P.straw, M.PLAIN, .06); K.lathe(-h.hx + .7, 0, h.hz + .6, [[.3, 0], [.34, .32], [.36, .4], [0, .38]], 8); });
  if (o.goods === 'herbs') detail(() => { st(P.straw, M.PLAIN, .05); for (let k = 0; k < 2; k++) { bx(h.hx - .9 - k * 1.1, 0, h.hz + .7, .8, .6, .6); st([.55, .62, .38], M.PLAIN, .15); bx(h.hx - .9 - k * 1.1, .6, h.hz + .7, .7, .06, .5); st(P.straw, M.PLAIN, .05); } });
}
function buildTemple(L) {
  const hx = L.w / 2, hz = L.d / 2, yE = 2.9, yR = 4.1;
  shell(() => {
    st(P.granite, M.STONE, .03, 0); bx(0, -.6, 0, L.w + .5, 1.05, L.d + .5);
    st(P.ochre, M.PLAIN, .03); K.band(K.rectPoly(0, 0, hx, hz), .45, yE, 0, 0, { skip: k => k === 3, ao0: .8, ao1: .6 });
    for (const sx of [-1, 1]) { bx(sx * (hx - .45), .45, hz - .2, .9, yE - .45, .4); }
    gableRoof(-hx - .35, hx + .35, hz + .75, -hz - .75, yE - .2, yR, { endsCap: true, capIn: .5, up: .3, sag: .5 });
    col(0, -.3, hx + .25, hz - .1, 0, -1, yR);
    contact(0, 0, hx + 1, hz + 1, .4);
  });
  detail(() => {
    st([.30, .14, .09], M.PLAIN); K.face([hx - .5, .45, -hz + .5], [-hx + .5, .45, -hz + .5], [-hx + .5, yE - .1, -hz + .5], [hx - .5, yE - .1, -hz + .5]);   // warm dark niche wall (behind the figure)
    st([.42, .18, .12], M.WOOD); bx(0, .45, -.95, 1.5, .35, .7);                                                     // seat
    st([.70, .52, .22], M.GOLD); K.lathe(0, .8, -.85, [[.36, 0], [.38, .35], [.27, .42], [.24, .78], [.13, .86], [.17, 1.0], [.15, 1.12], [0, 1.15]], 8);   // seated 土地公
    st([.92, .90, .86], M.PLAIN); K.lathe(0, 1.55, -.67, [[.1, 0], [.12, .12], [0, .2]], 6);                       // white beard
    st([.20, .16, .12], M.PLAIN); bx(0, 1.94, -.85, .36, .12, .3);                                                     // hat
    st(P.red, M.PLAIN); bx(0, .45, -.1, 1.4, .8, .6); st([.78, .62, .25], M.PLAIN); bx(0, 1.0, .205, 1.42, .06, .01);   // altar + red cloth with a gold hem
    st([1, .72, .35], M.GLOW, 0, 255); K.setEmis(255); for (const sx of [-1, 1]) K.lathe(sx * .45, 1.25, -.05, [[.035, 0], [.035, .18], [0, .21]], 5); K.setEmis(0);   // candles (always lit)
    st(P.red, M.PLAIN, .03); for (const sx of [-1, 1]) bx(sx * (hx - .45), .9, hz + .01, .3, 1.5, .02);
    for (const sx of [-1, 1]) lantern(sx * (hx - .5), yE - .25, hz + .35, .75, sx > 0);
    const c = toLocal(L, -13.2, -218);   // 香爐 (prop incense)
    st(P.granite, M.STONE, .02, 1); bx(c[0], 0, c[1], .9, .35, .9);
    st(P.bronze, M.GOLD, 0, 1); K.lathe(c[0], .35, c[1], [[.25, 0], [.4, .12], [.42, .45], [.36, .52], [.44, .58], [0, .56]], 8); colC(c[0], c[1], .55, -1, 1.1);
    for (const sx of [-1, 1]) { st(P.bronze, M.GOLD, 0, 1); bx(c[0] + sx * .32, .9, c[1], .06, .2, .06); }
  });
  sign(0, yE - .55, hz + .02, 1.5, .5, '土地廟', ST.sign);
}
function buildPaifang(L) {
  const xs = [-4.3, -1.9, 1.9, 4.3], hIn = 5.4, hOut = 4.3;
  shell(() => {
    for (const x of xs) {
      const h = Math.abs(x) < 3 ? hIn : hOut;
      st(P.granite, M.STONE, .03, 1); bx(x, -.5, 0, .52, h + .5, .52, { ao0: .8 });
      st(P.graniteDk, M.STONE, .02, 0); bx(x, -.5, 0, .9, .85, 1.9);
      for (const sz of [-1, 1]) { st(P.graniteLt, M.PLAIN, .02); K.lathe(x, .35, sz * .72, [[.3, 0], [.36, .2], [.3, .5], [0, .55]], 8); }
      col(x, 0, .45, .95, 0, -1, h);
    }
    st(P.granite, M.STONE, .02, 1);
    bx(0, 3.55, 0, 3.8, .38, .44); bx(0, 4.98, 0, 4.4, .38, .44);
    for (const sx of [-1, 1]) { bx(sx * 3.1, 2.85, 0, 2.4, .3, .4); bx(sx * 3.1, 3.75, 0, 2.6, .3, .4); st(P.graniteLt, M.STONE, .02, 1); bx(sx * 3.1, 3.15, 0, 2.3, .6, .3); st(P.granite, M.STONE, .02, 1); }
    const roof = (cx, y, hw) => K.hipRoof(cx, 0, hw, .78, y, .75, { tile: P.tile, ridge: P.tileDk, up: .28, upLen: .8, swp: .12, hipW: .12, tipLen: .2, fh: .1, chiwen: .32, p2: 1, aoTop: .9 });
    roof(0, hIn + .02, 2.55); for (const sx of [-1, 1]) roof(sx * 3.1, hOut + .02, 1.55);
    contact(0, 0, 5.2, 1.6, .4);
  });
  sign(0, 4.43, .25, 2.6, .78, '煙雨鎮', ST.gate);
  sign(0, 4.43, -.25, 2.6, .78, '雲夢山下', ST.gate, { yaw: PI });
  detail(() => { for (const sx of [-1, 1]) lantern(sx * 3.1, 2.82, 0, .85, true); });
}
function buildEscort(L) {
  const hx = L.w / 2, hz = L.d / 2, gw = 2.6, h = 2.7;
  wallSeg(-hx, -hz, hx, -hz, h, { lou: 1 }); wallSeg(-hx, -hz, -hx, hz, h, { lou: 1 }); wallSeg(hx, -hz, hx, hz, h, { lou: 1 });
  wallSeg(-hx, hz, -gw / 2 - 1.05, hz, h); wallSeg(gw / 2 + 1.05, hz, hx, hz, h);
  gateHouse(hz, gw, 3.2, '順水鏢局');
  sub(0, 0, -hz + 3.1, 0, () => house(fake('board_hall', 2 * hx - .8, 5.6, 1), { front: 'open', h1: 3.5, gable: 'mt2', lanterns: true }));
  detail(() => {
    { const bid = K.plaqueTry('鏢', ST.cl('biao', '#8a1c12', '#f4d47c')); for (const sx of [-1, 1]) K.banner(sx * 3.6, 0, 2.6, PI / 2, { col: [.70, .16, .10], h: 6.0, w: .9, len: 2.6, variant: bid >= 0 ? 10 + bid : 1 }); }   // 「鏢」 pennants
    st(P.timber, M.WOOD); bx(-hx + .5, 0, -1, .5, 1.8, 3.2); st(P.iron, M.PLAIN); for (let k = 0; k < 5; k++) bx(-hx + .7, .5, -2.2 + k * .6, .04, 1.6, .04);
    sacks(hx - 1.4, -.5, 4); jars(hx - 1.2, 2.5, 2, .9);
    // 告示牌 noticeboard (prop) outside the front wall
    const c = toLocal(L, -12, -250.5);
    sub(c[0], 0, c[1], 0, () => {
      st(P.timber, M.WOOD); for (const sx of [-1, 1]) bx(sx * .85, 0, 0, .12, 2.3, .12);
      st(P.timberLt, M.WOOD, .03); bx(0, .9, 0, 1.6, 1.15, .08);
      st(P.paper, M.PLAIN, .06); for (let k = 0; k < 4; k++) bx(-.55 + k * .36, 1.05 + (k % 2) * .25, .05, .3, .45, .01);
      pentRoof(-1.05, 1.05, -.3, .35, 2.45, 2.2); pentRoof(-1.05, 1.05, .3, -.35, 2.45, 2.2, { ridge: false });
    });
    colC(c[0], c[1], .5, -1, 2.4);
  });
}
function buildDojo(L) {
  const hx = L.w / 2, hz = L.d / 2, gw = 2.6, h = 2.7;
  wallSeg(-hx, -hz, hx, -hz, h); wallSeg(-hx, -hz, -hx, hz, h, { lou: 1 }); wallSeg(hx, -hz, hx, hz, h, { lou: 1 });
  wallSeg(-hx, hz, -gw / 2 - 1.05, hz, h); wallSeg(gw / 2 + 1.05, hz, hx, hz, h);
  gateHouse(hz, gw, 3.2, '青竹武館');
  sub(0, 0, -4.0, 0, () => house(fake('dojo_hall', 2 * hx - .8, 6.6, 1), { front: 'open', h1: 3.8, gable: 'mt3', lanterns: true }));
  detail(() => {
    for (const sx of [-1, 1]) {   // weapon racks + stone weights
      sub(sx * (hx - .6), 0, 3.2, 0, () => { st(P.timber, M.WOOD); bx(0, 0, 0, .3, 1.9, 2.6); st(P.timberLt, M.WOOD); bx(0, 1.7, 0, .35, .1, 2.7); bx(0, .5, 0, .35, .08, 2.7); st(P.iron, M.PLAIN); for (let k = 0; k < 6; k++) bx(sx * -.08, .4, -1.1 + k * .44, .03, 1.75, .03); });
      col(sx * (hx - .6), 3.2, .2, 1.3, 0, -1, 2);
      st(P.granite, M.PLAIN, .05); for (let k = 0; k < 2; k++) K.lathe(sx * (hx - 1.3), 0, 6.2 - k * .8, [[.3, 0], [.34, .18], [.3, .34], [0, .36]], 8);
    }
    for (const id of ['post1', 'post2', 'post3']) { const p = byProp[id]; if (!p) continue; const c = toLocal(L, p.x, p.z); st(P.graniteDk, M.STONE, .02, 3); K.lathe(c[0], -.05, c[1], [[.5, 0], [.5, .1], [.42, .14], [0, .14]], 10); }
  });
}
function buildHall(L) {
  const hx = L.w / 2, hz = L.d / 2, gw = 2.4, h = 3.0;
  wallSeg(-hx, -hz, hx, -hz, h); wallSeg(-hx, -hz, -hx, hz - 1.0, h); wallSeg(hx, -hz, hx, hz - 1.0, h);
  gateHouse(hz - .9, gw, 3.6, '沈氏祠堂', { wings: true });
  shell(() => {   // 享堂 platform with steps
    st(P.granite, M.STONE, .03, 1); bx(0, -.5, -2.6, 2 * hx - .6, 1.1, 9.6, { ao0: .8 });
    st(P.graniteLt, M.STONE, .02, 3); bx(0, .6, -2.6, 2 * hx - .5, .02, 9.7);
    gB(0, -2.6, hx - .3, 4.8, .6);
    st(P.granite, M.STONE, .02, 2); bx(0, -.3, 2.45, 4, .6, .7); bx(0, -.3, 2.95, 4, .3, .35);
    gB(0, 2.6, 2, .38, .3); gB(0, 3.0, 2, .15, .15);
    col(0, -2.6, hx - .3, 4.8, 0, -1, .35);   // the raised platform edge (top .35 < .6 - .25: you step over at the stairs)
  });
  sub(0, .6, -2.9, 0, () => house(fake('hall_main', 2 * hx - 1.4, 8.4, 1), { front: 'open', h1: 4.3, gable: 'mt3', lanterns: true, sign: ['敦本堂'], noHood: true }));
  detail(() => {
    st(P.timber, M.WOOD); bx(0, .9, -6.4, 4.5, 1.1, .9);   // tiered altar with ancestral tablets (神龕)
    st(P.timberRed, M.WOOD); bx(0, 2.0, -6.7, 3.6, .45, .55); bx(0, 2.45, -6.95, 2.6, .42, .4);
    st(P.red, M.PLAIN); bx(0, 1.0, -5.93, 4.3, .95, .02); st([.80, .62, .26], M.PLAIN); bx(0, 1.9, -5.92, 4.32, .08, .02);   // red altar cloth, gold hem
    for (let k = 0; k < 5; k++) { st(P.lacquer, M.WOOD); bx(-1.4 + k * .7, 2.45, -6.6, .32, .55 + (k === 2 ? .2 : 0), .06); st([.72, .56, .24], M.GOLD, 0, 1); bx(-1.4 + k * .7, 2.55, -6.565, .2, .36, .01); }
    for (let k = 0; k < 3; k++) { st(P.lacquer, M.WOOD); bx(-.75 + k * .75, 2.87, -6.85, .3, .6, .06); st([.72, .56, .24], M.GOLD, 0, 1); bx(-.75 + k * .75, 2.97, -6.815, .18, .4, .01); }
    st([1, .72, .35], M.GLOW, 0, 255); K.setEmis(255); for (const x of [-2.0, -1.65, 1.65, 2.0]) K.lathe(x, 2.0, -6.05, [[.05, 0], [.05, .3], [0, .33]], 5); K.setEmis(0);   // candles (always lit)
    st(P.lacquer, M.WOOD); bx(0, 3.55, -6.98, 2.6, .8, .05); st([.75, .58, .25], M.GOLD, 0, 1); bx(0, 3.62, -6.95, 2.3, .66, .01); st(P.lacquer, M.WOOD); bx(0, 3.67, -6.94, 2.1, .56, .01);   // plaque board
    st(P.red, M.PLAIN); for (const sx of [-1, 1]) bx(sx * 3.0, 1.0, -6.97, .4, 2.4, .02);   // couplet strips
    for (const sx of [-1, 1]) lampMesh(sx * 2.6, 4.2, -4.6, 1.25);
    const c = toLocal(L, -14.5, -315);   // big bronze burner in the 天井
    st(P.granite, M.STONE, .02, 1); bx(c[0], 0, c[1], 1.3, .4, 1.3);
    st(P.bronze, M.GOLD, 0, 1); K.lathe(c[0], .4, c[1], [[.4, 0], [.62, .2], [.66, .7], [.5, .82], [.62, .9], [0, .88]], 10);
    for (const a of [0, 2.1, 4.2]) bx(c[0] + Math.sin(a) * .35, 0, c[1] + Math.cos(a) * .35, .1, .4, .1);
    colC(c[0], c[1], .8, -1, 1.4);
  });
}
function buildHome(L) {
  const hx = L.w / 2, hz = L.d / 2, gw = 1.8, h = 2.5;
  wallSeg(-hx, -hz, hx, -hz, h); wallSeg(-hx, -hz, -hx, hz, h); wallSeg(hx, -hz, hx, hz, h);
  wallSeg(-hx, hz, -gw / 2 - 1.05, hz, h, { lou: 1 }); wallSeg(gw / 2 + 1.05, hz, hx, hz, h, { lou: 1 });
  gateHouse(hz, gw, 2.9, null);
  sub(0, 0, -3.7, 0, () => house(fake('home_main', 2 * hx - .6, 8.2, 1), { front: 'door', gable: 'mt2', lanterns: true, h1: 3.2 }));
  const ws = toLocal(L, -47, -301.5);
  shell(() => {   // 柴房 lean-to against the wall
    sub(ws[0] - .3, 0, ws[1], 0, () => {
      st(P.timber, M.WOOD, .04); for (const p of [[-1.2, -1.0], [-1.2, 1.0]]) bx(p[0], 0, p[1], .14, 2.0, .14);
      pentRoof(-1.4, 1.4, 1.3, -1.3, 2.25, 1.9, { ridge: false });
      st(P.timberLt, M.WOOD, .05); bx(0, 0, 1.15, 2.2, 1.9, .08);
    });
    col(ws[0], ws[1], 1.3, 1.1, 0, -1, 2);
  });
  detail(() => {
    for (let k = 0; k < 5; k++) { st(P.timberLt, M.WOOD, .08); bx(ws[0] - .5, k * .22, ws[1] - .6 + (k % 2) * .5, .9, .2, .9); }
    st([.40, .30, .20], M.WOOD); bx(ws[0] + 1.6, 0, ws[1] + .4, .5, .45, .5); st(P.iron, M.PLAIN); bx(ws[0] + 1.6, .45, ws[1] + .4, .05, .5, .05);
    laundry(-hx + 1.2, 1.4, -hx + 1.2, 5.4, [P.cloth1, [.84, .82, .76], [.50, .62, .70]]);
    jars(hx - 1.1, 1.6, 2, .85);
  });
}
function buildFarm(L) {
  const hx = L.w / 2, hz = L.d / 2;
  const dz = L.id === 'farm3' ? -.8 : -(hz - 3.3);
  sub(0, 0, dz, 0, () => house(fake(L.id + '_h', 2 * hx - .4, 6.2, 1), { front: 'door', gable: L.id === 'farm1' ? 'mt2' : 'plain', h1: 3.0, lanterns: L.id === 'farm2' }));
  detail(() => {
    if (L.id === 'farm2') {   // loom shed + cloth on poles
      sub(-1.8, 0, 3.0, 0, () => {
        st(P.timber, M.WOOD); for (const p of [[-1.3, -1], [1.3, -1], [-1.3, 1], [1.3, 1]]) bx(p[0], 0, p[1], .12, 2.3, .12);
        pentRoof(-1.6, 1.6, -1.3, 1.3, 2.6, 2.2);
        st(P.timberLt, M.WOOD); bx(0, .5, 0, 1.6, .08, 1.0); bx(-.7, 0, -.4, .08, 1.5, .08); bx(.7, 0, -.4, .08, 1.5, .08); bx(0, 1.4, -.4, 1.5, .08, .08);
        st(P.cloth1, M.PLAIN); bx(0, .58, .1, 1.2, .01, .8);
      });
      laundry(2.0, 1.0, 2.0, 5.4, [P.cloth1, [.28, .36, .58], P.cloth1, [.62, .58, .70]]);
      const b = byProp.basket; if (b) { const c = toLocal(L, b.x, b.z); st(P.straw, M.PLAIN, .05); K.lathe(c[0], 0, c[1], [[.22, 0], [.32, .1], [.36, .34], [.38, .38], [0, .3]], 9); st(P.bamboo, M.WOOD); K.sweep([[c[0] - .32, .36, c[1]], [c[0], .7, c[1]], [c[0] + .32, .36, c[1]]], .04, .04, {}); }
    }
    if (L.id === 'farm1') { jars(hx - .9, hz - .8, 2, .8); laundry(-hx + .8, hz - 3.8, -hx + .8, hz - .6, [[.60, .52, .40], P.cloth1]); }
    if (L.id === 'farm3') {   // chicken coop + water jars
      sub(-2.4, 0, 2.4, 0, () => { st(P.timberLt, M.WOOD, .05); bx(0, 0, 0, 1.4, .9, 1.0); pentRoof(-.8, .8, -.6, .6, 1.15, .9, { ridge: false }); });
      for (let k = 0; k < 5; k++) { const a = hs('ch', k) * TAU, x = -1 + Math.sin(a) * 1.6, z = 3.4 + Math.cos(a) * 1.2; st(k % 2 ? [.86, .82, .72] : [.55, .34, .18], M.PLAIN); K.lathe(x, 0, z, [[.0, .05], [.11, .1], [.12, .2], [.07, .3], [0, .32]], 5); st(P.red, M.PLAIN); bx(x, .3, z + .05, .03, .05, .05); }
    }
  });
  if (L.id === 'farm3') detail(() => { const j = byProp.waterJar; if (!j) return; const c = toLocal(L, j.x, j.z); st(P.jarGlaze, M.GOLD, .03, 1); K.lathe(c[0], 0, c[1], [[.3, 0], [.5, .25], [.55, .55], [.48, .82], [.5, .86], [.35, .84]], 10); st(P.water, M.PLAIN); K.face([c[0] - .4, .8, c[1] - .4], [c[0] + .4, .8, c[1] - .4], [c[0] + .4, .8, c[1] + .4], [c[0] - .4, .8, c[1] + .4]); colC(c[0], c[1], .55, -1, .9); jars(c[0] + 1.2, c[1] - .3, 2, .7); });
}
function buildFerryShed(L) {
  const hx = L.w / 2, hz = L.d / 2;
  shell(() => {
    st(P.granite, M.STONE, .02, 3); bx(0, -.5, 0, L.w, .7, L.d);
    st(P.timber, M.WOOD, .03); for (const p of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { bx(p[0] * (hx - .25), .2, p[1] * (hz - .25), .18, 2.8, .18); colC(p[0] * (hx - .25), p[1] * (hz - .25), .14, -1, 3); }
    K.hipRoof(0, 0, hx + .55, hz + .55, 2.95, 1.25, { tile: P.tile, ridge: P.tileDk, up: .3, upLen: 1, swp: .12, hipW: .14, tipLen: .2, fh: .12, chiwen: .3, p2: 1 });
    gB(0, 0, hx, hz, .2);
  });
  detail(() => { st(P.timberLt, M.WOOD); bx(0, .2, -hz + .5, L.w - 1, .45, .4); bx(0, .65, -hz + .3, L.w - 1, .5, .06); for (const sx of [-1, 1]) lantern(sx * (hx - .3), 2.85, hz - .25, .8, sx > 0); });
  sign(0, 2.55, hz - .1, 1.6, .5, '南渡口', ST.sign);
}
function buildWaterPav(L) {
  const R = 2.3, h = .55;
  shell(() => {
    st(P.granite, M.STONE, .03, 1); bx(0, -2.2, 0, 2 * R + .6, 2.2 + h, 2 * R + .6, { ao0: .7 });
    st(P.graniteLt, M.STONE, .02, 3); bx(0, h, 0, 2 * R + .7, .02, 2 * R + .7);
    gB(0, 0, R + .3, R + .3, h); st(P.granite, M.STONE, .02, 2); bx(0, -.3, R + .55, 1.6, .58, .5); gB(0, R + .55, .8, .25, .28);
    st(P.timberRed, M.WOOD, .03); for (const p of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { bx(p[0] * (R - .2), h, p[1] * (R - .2), .2, 2.7, .2); colC(p[0] * (R - .2), p[1] * (R - .2), .14, -1, 3.5); }
    K.xieshan(0, 0, R + .75, R + .75, h + 2.75, 1.0, .95, { tile: P.tile, ridge: P.tileDk, up: .5, upLen: 1.2, swp: .25, hipW: .14, tipLen: .25, fh: .12, chiwen: .3, maxRidge: .9, gable: P.plaster, p2: 1 });
    for (const sd of [[1, 0], [-1, 0], [0, -1]]) {   // 美人靠 on three sides (front open)
      sub(sd[0] * (R - .2), h, sd[1] * (R - .2), Math.atan2(sd[0], sd[1]), () => {
        st(P.timberRed, M.WOOD); bx(0, .4, 0, 2 * R - .5, .07, .45);
        K.style(P.timberRed, M.LATTICE, .02, 2, 10); K.face([R - .25, .45, .2], [-R + .25, .45, .2], [-R + .25, .95, .38], [R - .25, .95, .38], 0, 0, 9, 1);
      });
      col(sd[0] * (R - .1), sd[1] * (R - .1), Math.abs(sd[1]) * R + .15, Math.abs(sd[0]) * R + .15, 0, -1, h + 1);
    }
  });
  detail(() => lantern(0, h + 2.65, 0, .9, true));
}

// ====================================================================================================
// 3. infrastructure (world space: called with the identity transform, absolute y)
// ====================================================================================================
const H = (x, z) => { try { return hAt(x, z); } catch (e) { return TY; } };
const CD = (x, z) => TD.canalDist(x, z);
const NAT = (x, z) => TD.bankNatural ? TD.bankNatural(x, z) : 0;
const MAINX = z => { const Pt = TD.canals[0].pts; for (let i = 0; i < Pt.length - 1; i++) if (z <= Pt[i][1] && z >= Pt[i + 1][1]) return lerp(Pt[i][0], Pt[i + 1][0], (Pt[i][1] - z) / (Pt[i][1] - Pt[i + 1][1])); return Pt[z > Pt[0][1] ? 0 : Pt.length - 1][0]; };
function offsetLine(Pt, off) {
  const out = [];
  for (let i = 0; i < Pt.length; i++) {
    const a = Pt[Math.max(i - 1, 0)], b = Pt[Math.min(i + 1, Pt.length - 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const l = hyp(tx, tz) || 1; tx /= l; tz /= l;
    let k = 1;
    if (i > 0 && i < Pt.length - 1) { const p = Pt[i - 1], q = Pt[i], r = Pt[i + 1]; const ax = q[0] - p[0], az = q[1] - p[1], bxx = r[0] - q[0], bz = r[1] - q[1]; const cs = (ax * bxx + az * bz) / (hyp(ax, az) * hyp(bxx, bz)); k = 1 / Math.max(Math.sqrt((1 + cs) / 2), .5); }
    out.push([Pt[i][0] + tz * off * k, Pt[i][1] - tx * off * k]);
  }
  return out;
}
function resample(pts, step) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], l = hyp(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / step));
    for (let k = 0; k < n; k++) out.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]);
  }
  out.push(pts[pts.length - 1].slice()); return out;
}
// water boundary runs: [{pts:[[x,z,nx,nz]...], kind}] — n points to the water; clipped where another water body continues
let RUNS = null, FLIGHTS = [];
function boundaryRuns() {
  if (RUNS) return RUNS;
  const runs = [], push = (samples, kind) => {
    let cur = null;
    for (const s of samples) {
      const ok = CD(s[0], s[1]) > -.2 && s[1] < -205.6 && H(s[0] - s[2] * 1.6, s[1] - s[3] * 1.6) < 2.7 && NAT(s[0], s[1]) < .5;   // natural banks: no revetment
      if (ok) { if (!cur) { cur = { pts: [], kind }; runs.push(cur); } cur.pts.push(s); } else cur = null;
    }
  };
  for (const c of TD.canals) for (const side of [1, -1]) {
    const line = resample(offsetLine(c.pts, side * c.hw), 1.0), sm = [];
    for (let i = 0; i < line.length; i++) {
      const a = line[Math.max(i - 1, 0)], b = line[Math.min(i + 1, line.length - 1)]; let tx = b[0] - a[0], tz = b[1] - a[1]; const l = hyp(tx, tz) || 1; tx /= l; tz /= l;
      sm.push([line[i][0], line[i][1], -side * tz, side * tx]);   // right normal r = (tz, -tx); water = -side * r
    }
    push(sm, c.id);
  }
  for (const b of TD.basins) {
    const n = Math.ceil(TAU * b.r / 1.0), sm = [];
    for (let k = 0; k <= n; k++) { const a = k / n * TAU; sm.push([b.x + Math.cos(a) * b.r, b.z + Math.sin(a) * b.r, -Math.cos(a), -Math.sin(a)]); }
    push(sm, b.id);
  }
  for (const r of runs) { r.len = [0]; for (let i = 1; i < r.pts.length; i++) r.len.push(r.len[i - 1] + hyp(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1])); }
  RUNS = runs.filter(r => r.pts.length > 1);
  // 河埠頭 flights: every ~24 m of canal / basin quay, clear of bridges and moorings (+ one under the 洗衣婦)
  const near = (x, z, m) => {
    for (const b of TD.bridges) { const dx = b.b[0] - b.a[0], dz = b.b[1] - b.a[1], l2 = dx * dx + dz * dz; let t = ((x - b.a[0]) * dx + (z - b.a[1]) * dz) / l2; t = clamp(t, 0, 1); if (hyp(x - b.a[0] - dx * t, z - b.a[1] - dz * t) < b.w / 2 + m) return true; }
    for (const b of TD.boats) if (b.moored && hyp(x - b.x, z - b.z) < 5) return true;
    for (const f of FLIGHTS) if (hyp(x - f.x, z - f.z) < 9) return true;
    return false;
  };
  const wsh = byNpc.washer;
  const tryAt = (r, i) => {
    let j = i; while (j < r.pts.length - 1 && r.len[j] - r.len[i] < 4.2) j++;
    if (r.len[j] - r.len[i] < 4.0) return false;
    const a = r.pts[i], b = r.pts[j]; if (near(a[0], a[1], 3.5) || near(b[0], b[1], 3.5)) return false;
    // straight enough?
    const m = r.pts[(i + j) >> 1], dx = b[0] - a[0], dz = b[1] - a[1], l = hyp(dx, dz);
    if (Math.abs((m[0] - a[0]) * dz - (m[1] - a[1]) * dx) / l > .25) return false;
    FLIGHTS.push({ x: a[0], z: a[1], yaw: Math.atan2(dx, dz), nx: a[2], nz: a[3], run: r.kind, len: l, cx: (a[0] + b[0]) / 2 + a[2] * .65, cz: (a[1] + b[1]) / 2 + a[3] * .65 });
    return true;
  };
  if (wsh) for (const r of RUNS) for (let i = 0; i < r.pts.length; i++) { const p = r.pts[i]; if (hyp(p[0] - wsh.x, p[1] - (wsh.z + 2.6)) < .8 && !FLIGHTS.length) tryAt(r, i); }
  for (const r of RUNS) { let next = 6; for (let i = 0; i < r.pts.length; i++) if (r.len[i] >= next) { if (tryAt(r, i)) next = r.len[i] + 24; else next = r.len[i] + 1.5; } }
  return RUNS;
}
function quayGeometry(cell) {
  for (const r of boundaryRuns()) {
    const Pp = r.pts;
    for (let i = 0; i < Pp.length - 1; i++) {
      const a = Pp[i], b = Pp[i + 1]; if (cellOf((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) !== cell) continue;
      const ua = r.len[i], ub = r.len[i + 1];
      st(P.granite, M.STONE, .03, 0, 1); K.face([a[0], -1.0, a[1]], [b[0], -1.0, b[1]], [b[0], 1.62, b[1]], [a[0], 1.62, a[1]], ua, 0, ub, 2.62, .7, 1);   // p2 1: town revetment (small courses, wet line, moss)
      const oa = [a[0] + a[2] * .16, a[1] + a[3] * .16], ob = [b[0] + b[2] * .16, b[1] + b[3] * .16], qa = [a[0] - a[2] * 1.2, a[1] - a[3] * 1.2], qb = [b[0] - b[2] * 1.2, b[1] - b[3] * 1.2];
      st(P.coping, M.STONE, .025, 3); K.face([oa[0], 1.65, oa[1]], [ob[0], 1.65, ob[1]], [qb[0], 1.65, qb[1]], [qa[0], 1.65, qa[1]], ua, 0, ub, 1.36);
      st(P.granite, M.STONE, .02, 1); K.face([oa[0], 1.42, oa[1]], [ob[0], 1.42, ob[1]], [ob[0], 1.65, ob[1]], [oa[0], 1.65, oa[1]], ua, 0, ub, .23);
      // quay street deck (條石 laid across the street) over the band the 2 m terrain grid smears (d 1.2 … ≤ 3.6)
      const ea = deckExt(r, i), eb = deckExt(r, i + 1);
      if (ea > 1.5 && eb > 1.5) {
        const fa = [a[0] - a[2] * ea, a[1] - a[3] * ea], fb = [b[0] - b[2] * eb, b[1] - b[3] * eb];
        st(P.quay, M.STONE, .035, 4); K.face([qa[0], 1.65, qa[1]], [qb[0], 1.65, qb[1]], [fb[0], 1.65, fb[1]], [fa[0], 1.65, fa[1]], ua, 0, ub, ea - 1.2);
        st(P.granite, M.STONE, .02, 1); K.face([fa[0], 1.5, fa[1]], [fb[0], 1.5, fb[1]], [fb[0], 1.65, fb[1]], [fa[0], 1.65, fa[1]], ua, 0, ub, .15);
      }
    }
  }
}
function deckExt(r, i) {   // how far (from the water line) the deck may reach at run point i: ≤ 3.6, stops at lots, other water, low ground
  if (!r.ext) r.ext = [];
  if (r.ext[i] !== undefined) return r.ext[i];
  const p = r.pts[i]; let e = 1.2;
  for (let t = 1.4; t <= 3.61; t += .2) { const x = p[0] - p[2] * t, z = p[1] - p[3] * t; if (CD(x, z) < 1.1 || H(x, z) < 1.25 || TD.lotAt(x, z, .05) || z > -206) break; e = t; }
  return (r.ext[i] = e);
}
function quayDetail(cell) {
  for (const f of FLIGHTS) {
    if (cellOf(f.cx, f.cz) !== cell) continue;
    const Xw = [Math.cos(f.yaw), -Math.sin(f.yaw)], sx = Math.sign(f.nx * Xw[0] + f.nz * Xw[1]) || 1, L4 = 4.0, n = 8, hi = 1.65, lo = -1.2;
    sub(f.x, 0, f.z, f.yaw, () => {
      shell(() => {
        for (let j = 0; j < n; j++) {
          const y = lo + (hi - lo) / (n + 1) * (j + 1), z0 = L4 * (1 - (j + 1) / n), z1 = L4 * (1 - j / n);
          st(j % 2 ? P.granite : P.graniteLt, M.STONE, .03, 2); bx(sx * .66, -1.8, (z0 + z1) / 2, 1.22, y + 1.8, z1 - z0 + .01, { ao0: .6 });
        }
        gR(sx * .66, L4 / 2, .62, L4 / 2, 0, hi, lo, n);
      });
    });
  }
  // lantern posts (every ~22 m) + mooring stones (every ~13 m) on the canal copings
  for (const r of boundaryRuns()) {
    if (r.kind === 'head') continue;
    let nextL = 14, nextM = 5;
    for (let i = 0; i < r.pts.length; i++) {
      const p = r.pts[i]; if (cellOf(p[0], p[1]) !== cell) continue;
      const busy = FLIGHTS.some(f => hyp(f.cx - p[0], f.cz - p[1]) < 4) || TD.bridges.some(b => { const dx = b.b[0] - b.a[0], dz = b.b[1] - b.a[1], l2 = dx * dx + dz * dz, t = clamp(((p[0] - b.a[0]) * dx + (p[1] - b.a[1]) * dz) / l2, 0, 1); return hyp(p[0] - b.a[0] - dx * t, p[1] - b.a[1] - dz * t) < b.w / 2 + 2.5; });
      if (r.len[i] >= nextL && !busy && r.kind !== 'harbour') {
        nextL = r.len[i] + 42;
        const x = p[0] - p[2] * .4, z = p[1] - p[3] * .4, yaw = Math.atan2(p[2], p[3]);
        shell(() => colC(x, z, .14, 0, 4.4));
        detail(() => sub(x, 1.65, z, yaw, () => { st(P.granite, M.STONE, .02, 0); bx(0, 0, 0, .36, .3, .36); st(P.timber, M.WOOD, .04); bx(0, .3, 0, .13, 2.6, .13); K.sweep([[0, 2.7, -.05], [0, 2.82, .4], [0, 2.76, .75]], .07, .07, { bot: 1 }); lantern(0, 2.76, .72, .8, false); }));
      }
      if (r.len[i] >= nextM && !busy) { nextM = r.len[i] + 13; detail(() => { const x = p[0] - p[2] * .3, z = p[1] - p[3] * .3; st(P.graniteDk, M.STONE, .05, 1); K.lathe(x, 1.62, z, [[.15, 0], [.165, .2], [.15, .36], [.11, .44], [0, .47]], 8); st([.13, .12, .11], M.PLAIN); K.lathe(x, 1.9, z, [[.168, 0], [.168, .05], [0, .05]], 8); }); }   // 纜石: rounded post, worn rope groove
    }
  }
}
// ---- bridges -----------------------------------------------------------------------------------------
function bridgeSpan(b) {   // crossing of the water along a -> b: [s0, s1] in metres from a
  let s0 = null, s1 = null;
  for (let s = 0; s <= b.len; s += .2) { const t = s / b.len, x = lerp(b.a[0], b.b[0], t), z = lerp(b.a[1], b.b[1], t); if (CD(x, z) < 0) { if (s0 === null) s0 = s; s1 = s; } }
  if (s0 === null) { s0 = b.len * .35; s1 = b.len * .65; }
  return [s0, s1];
}
function buildBridge(b) {
  const yaw = Math.atan2(b.b[0] - b.a[0], b.b[1] - b.a[1]), len = b.len, hw = b.w / 2, rise = b.rise || 0;
  const deck = s => TY + rise * 4 * (s / len) * (1 - s / len);
  const sp = bridgeSpan(b), sc = (sp[0] + sp[1]) / 2, S = (sp[1] - sp[0]) / 2 + .45;
  const stepped = b.kind === 'arch' || b.kind === 'archHigh', crownI = deck(len / 2) - (b.kind === 'covered' ? .5 : .55);
  const intr = s => { const u = (s - sc) / S; return Math.abs(u) >= 1 ? -1.9 : -.4 + (crownI + .4) * Math.pow(1 - u * u, b.kind === 'archHigh' ? .5 : .62); };
  sub(b.a[0], 0, b.a[1], yaw, () => {
    shell(() => {
      const N = Math.ceil(len / .5);
      // spandrels (both faces) + vault
      st(P.granite, M.STONE, .03, b.kind === 'covered' || b.kind === 'slab' ? 1 : 0);
      for (let i = 0; i < N; i++) {
        const s0 = i / N * len, s1 = (i + 1) / N * len, t0 = deck(s0) - (stepped ? .05 : .02), t1 = deck(s1) - (stepped ? .05 : .02);
        const flat = b.kind === 'slab' || b.kind === 'covered';
        const b0 = flat ? (Math.abs(s0 - sc) < S ? t0 - .5 : -1.9) : intr(s0), b1 = flat ? (Math.abs(s1 - sc) < S ? t1 - .5 : -1.9) : intr(s1);
        for (const sx of [-1, 1]) K.face([sx * hw, b0, s0], [sx * hw, b1, s1], [sx * hw, t1, s1], [sx * hw, t0, s0], s0, b0, s1, t0, .85, 1);
        if (b0 > -1.8 || b1 > -1.8) { st(P.graniteDk, M.STONE, .02, 1); K.face([-hw, b0, s0], [hw, b0, s0], [hw, b1, s1], [-hw, b1, s1], 0, s0, b.w, s1, .5, .5); st(P.granite, M.STONE, .03, flat ? 1 : 0); }
        if (!stepped) { st(b.kind === 'covered' ? P.timberLt : P.graniteLt, b.kind === 'covered' ? M.WOOD : M.STONE, .02, 2); K.face([-hw, t0 + .02, s0], [hw, t0 + .02, s0], [hw, t1 + .02, s1], [-hw, t1 + .02, s1], 0, s0, b.w, s1); st(P.granite, M.STONE, .03, flat ? 1 : 0); }
      }
      if (!(b.kind === 'slab' || b.kind === 'covered')) {   // arch ring + keystone on both faces
        const ring = []; for (let k = 0; k <= 20; k++) { const s = sc - S + 2 * S * k / 20; ring.push([0, intr(s), s]); }
        st(P.graniteLt, M.STONE, .02, 4);
        for (const sx of [-1, 1]) { K.sweep(ring.map(q => [sx * hw, q[1], q[2]]), .3, .38, {}); bx(sx * hw, crownI + .05, sc, .34, .6, .5); }
      } else {   // piers at the canal walls
        st(P.graniteDk, M.STONE, .03, 1); for (const s of [sc - S + .3, sc + S - .3]) bx(0, -1.9, s, b.w + .3, deck(s) - .5 + 1.9, .7);
      }
      if (stepped) {   // stepped treads (visual + ground)
        const run = b.kind === 'archHigh' ? .5 : .56, n = Math.round(len / run), rr = len / n;
        for (let k = 0; k < n; k++) {
          const s = (k + .5) * rr, y = Math.round((deck(s) - TY) / .02) * .02 + TY;
          st(k % 2 ? P.graniteLt : P.granite, M.STONE, .02, 2); bx(0, y - .32, s, b.w - .1, .32, rr + .015, { ao0: .8 });
          gB(0, s, hw - .12, rr / 2 + .005, y);
        }
      } else gR(0, len / 2, hw - .12, len / 2, 0, TY, TY, 0, rise);
      // balustrades (rails with colliders) / benches
      if (b.kind !== 'covered') {
        for (const sx of [-1, 1]) {
          const pts = []; for (let k = 0; k <= 8; k++) { const s = lerp(.35, len - .35, k / 8); pts.push([sx * (hw - .1), deck(s) - .02, s]); }
          K.balustrade(pts, { h: b.kind === 'slab' ? .55 : .78, sp: b.kind === 'archHigh' ? 1.3 : 1.6, col: P.granite, panel: b.kind === 'archHigh' ? P.graniteLt : P.granite, sink: .3 });
          railCol(pts, b.kind === 'slab' ? .55 : .78, 8);
          for (const s of [.2, len - .2]) { st(P.graniteLt, M.PLAIN, .02); K.lathe(sx * (hw - .1), TY - .1, s + (s < 1 ? -.35 : .35), [[.26, 0], [.3, .25], [.24, .55], [0, .62]], 8); }
        }
      } else {   // 廊橋: columns, benches, roof
        const nC = Math.max(3, Math.round(len / 2.6)), yE = TY + rise + 2.7;
        for (let k = 0; k <= nC; k++) for (const sx of [-1, 1]) {
          const s = lerp(.4, len - .4, k / nC); st(P.timberRed, M.WOOD, .03); bx(sx * (hw - .15), deck(s), s, .2, yE - deck(s), .2); colC(sx * (hw - .15), s, .14, 0, yE);
        }
        for (const sx of [-1, 1]) {
          const s0 = lerp(.4, len - .4, 1 / nC), s1 = lerp(.4, len - .4, (nC - 1) / nC);
          sub(sx * (hw - .3), 0, 0, 0, () => {
            st(P.timberRed, M.WOOD); K.sweep([[0, deck(s0) + .42, s0], [0, deck(sc) + .42, sc], [0, deck(s1) + .42, s1]], .4, .06, { vert: 1 });
            K.style(P.timberRed, M.LATTICE, .02, 2, 10);
            K.face([sx * .2, deck(s0) + .46, s0], [sx * .2, deck(s1) + .46, s1], [sx * .38, deck(s1) + .98, s1], [sx * .38, deck(s0) + .98, s0], 0, 0, Math.round((s1 - s0) * 2.5), 1);
          });
          col(sx * (hw - .2), (s0 + s1) / 2, .2, (s1 - s0) / 2, 0, TY - 1, TY + rise + 1.1);
        }
        sub(0, 0, len / 2, PI / 2, () => gableRoof(-len / 2 - .7, len / 2 + .7, hw + .85, -hw - .85, yE - .1, yE + 1.15, { endsCap: true, capIn: .55, up: .35 }));
        st(P.timber, M.WOOD); for (const sx of [-1, 1]) bx(sx * (hw - .15), yE - .25, len / 2, .2, .25, len - .4);
      }
      contact(0, len / 2, hw + .6, len / 2, .25);
    });
    detail(() => {
      if (b.kind === 'covered') { const yE = TY + rise + 2.7; for (const s of [len * .3, len * .7]) lantern(0, yE - .2, s, .85, true); }
      else for (const e of [[1, .5], [-1, len - .5]]) {   // lantern posts at both ends
        const x = e[0] * (hw + .35), s = e[1];
        st(P.timber, M.WOOD); bx(x, TY - .1, s, .14, 2.6, .14); K.sweep([[x, TY + 2.35, s], [x - e[0] * .35, TY + 2.45, s]], .06, .06, { bot: 1 });
        lantern(x - e[0] * .33, TY + 2.4, s, .8, e[0] > 0);
      }
    });
  });
}
function buildPier(b) {   // timber pier at deck y .9 from the quay steps out over the harbour
  const yaw = Math.atan2(b.b[0] - b.a[0], b.b[1] - b.a[1]), len = b.len, hw = b.w / 2, dY = b.deckY || .9;
  const sp = bridgeSpan(b), s0 = sp[0] - 1.4;   // steps start 1.4 m before the water line
  sub(b.a[0], 0, b.a[1], yaw, () => {
    shell(() => {
      st(P.timberLt, M.WOOD, .04); bx(0, dY - .18, (s0 + 1.4 + len) / 2, b.w, .18, len - s0 - 1.4);
      gB(0, (s0 + 1.4 + len) / 2, hw, (len - s0 - 1.4) / 2, dY);
      st(P.timber, M.WOOD, .04); for (let s = s0 + 2; s <= len; s += 2.2) for (const sx of [-1, 1]) { bx(sx * (hw - .1), -1.8, s, .2, dY - .18 + 1.8 + (sx > 0 ? .9 : 0), .2); }
      for (let k = 0; k < 3; k++) { const y = TY + .05 - (k + 1) * (TY + .05 - dY) / 4; st(P.granite, M.STONE, .02, 2); bx(0, -1.8, s0 + .25 + k * .45, b.w, y + 1.8, .46); gB(0, s0 + .25 + k * .45, hw, .23, y); }
      col(-hw - .05, (s0 + len) / 2 + .7, .08, (len - s0) / 2 - .5, 0, dY - .5, dY + .1);
    });
    detail(() => { st(P.timber, M.WOOD); bx(hw - .1, dY + .7, (s0 + len) / 2 + 1, .08, .08, len - s0 - 3); for (const s of [len - .5]) lantern(hw - .1, dY + 1.6, s, .8, true); });
  });
}
// two small slab bridges where the canal mouths cut the 南湖岸 quay
function mouthBridges() {
  const h = TD.basins.find(b => b.id === 'harbour'); if (!h) return [];
  const R = h.r + 1.75, out = []; let cur = null;
  for (let k = 0; k <= 180; k++) {
    const a = k / 180 * PI, x = h.x + Math.cos(a) * R, z = h.z + Math.sin(a) * R, wet = CD(x, z) < .6;
    if (wet) { if (!cur) cur = { a0: a }; cur.a1 = a; } else if (cur) { out.push(cur); cur = null; }
  }
  return out.map((c, i) => {
    const a0 = c.a0 - 2.2 / R, a1 = c.a1 + 2.2 / R, A = [h.x + Math.cos(a0) * R, h.z + Math.sin(a0) * R], B = [h.x + Math.cos(a1) * R, h.z + Math.sin(a1) * R];
    return { id: 'mouth' + i, name: '南湖岸石板橋', kind: 'slab', a: A, b: B, w: 3.2, rise: .4, y: TY, len: hyp(B[0] - A[0], B[1] - A[1]) };
  });
}
// 望鎮台: retaining wall + terrace deck at plaza level along the scarp, balustrade with the 下山道 gap and the cascade notch
function buildTerrace() {
  const sc = TD.scarp || { x0: -36, x1: 36, topY: 6, gap: [-3.5, 3.5], notch: [14.5, 17.5] };
  const zF = -204.7, zBk = -198.6, top = sc.topY || 6, segs = [];
  let cur = null;
  for (let x = sc.x0; x <= sc.x1 + 1e-6; x += 1) {
    const inGap = x > sc.gap[0] - .1 && x < sc.gap[1] + .1, inNotch = x > sc.notch[0] - .1 && x < sc.notch[1] + .1, ok = !inGap && !inNotch && H(x, -199.5) > 5.2;
    if (ok) { if (!cur) { cur = [x, x]; segs.push(cur); } cur[1] = x; } else cur = null;
  }
  const rail = [];
  for (const sgm of segs) {
    const x0 = sgm[0] - .5 * (sgm[0] > sc.x0 ? 0 : 1) + (sgm[0] > sc.x0 ? -.4 : .5), x1 = sgm[1] + (sgm[1] < sc.x1 ? .4 : -.5);
    if (x1 - x0 < 1) continue;
    for (let x = x0; x < x1 - 1e-6; x += 1) {
      const xa = x, xb = Math.min(x + 1, x1), fa = Math.min(H(xa, zF - .5), H(xa, zF - 1.5)) - .5, fb = Math.min(H(xb, zF - .5), H(xb, zF - 1.5)) - .5;
      st(P.granite, M.STONE, .03, 1); K.face([xa, fa, zF], [xb, fb, zF], [xb, top - .25, zF], [xa, top - .25, zF], xa, fa, xb, top - .25, .7, 1);
      st(P.graniteLt, M.STONE, .02, 0); K.face([xa, top - .25, zF - .1], [xb, top - .25, zF - .1], [xb, top + .02, zF - .1], [xa, top + .02, zF - .1], xa, 0, xb, .27);
      st(P.graniteLt, M.STONE, .025, 3); K.face([xa, top + .02, zF - .1], [xb, top + .02, zF - .1], [xb, top + .02, zBk], [xa, top + .02, zBk], xa, zF, xb, zBk);
    }
    for (const xe of [x0, x1]) { const f = Math.min(H(xe, zF - .5), H(xe, -201)) - .5; st(P.granite, M.STONE, .03, 1); K.face([xe, f, zF - .1], [xe, f, zBk], [xe, top + .02, zBk], [xe, top + .02, zF - .1], zF, f, zBk, top); }
    gB((x0 + x1) / 2, (zF + zBk) / 2 - .05, (x1 - x0) / 2, (zBk - zF) / 2 + .05, top + .02);
    rail.push([x0 + .15, x1 - .15]);
  }
  // 望鎮台 balcony: a terrace jutting 5 m over the scarp with a low open balustrade — the vista point over the roofs and the canal
  const B0 = 4.5, B1 = 11, BZ = zF - 5, BY = top + .02;
  const rail2 = [];
  for (const r of rail) { if (r[1] <= B0 || r[0] >= B1) { rail2.push(r); continue; } if (r[0] < B0 - .6) rail2.push([r[0], B0 - .05]); if (r[1] > B1 + .6) rail2.push([B1 + .05, r[1]]); }
  for (const r of rail2) { const pts = []; const n = Math.max(1, Math.round((r[1] - r[0]) / 2)); for (let k = 0; k <= n; k++) pts.push([lerp(r[0], r[1], k / n), top + .02, zF + .18]); K.balustrade(pts, { h: .75, sp: 2.0, col: P.granite, panel: P.graniteLt, sink: .1 }); railCol(pts, .75, 99); }
  {
    const cx = (B0 + B1) / 2, cz = (zF + BZ) / 2, w = B1 - B0, d = zF - BZ;
    st(P.graniteLt, M.STONE, .025, 3); bx(cx, BY - .45, cz, w, .45, d + .1, { ao0: .8 });
    st(P.granite, M.STONE, .03, 1); bx(cx, BY - .7, BZ + .25, w - .2, .25, .5);                       // fascia
    for (const x of [B0 + .45, cx, B1 - .45]) { const g = H(x, BZ + .5); st(P.granite, M.STONE, .03, 2); bx(x, g - .3, BZ + .5, .7, BY - .45 - g + .3, .7); colC(x, BZ + .5, .4, g - 1, BY); }   // piers
    for (const x of [B0 + .45, cx, B1 - .45]) { st(P.granite, M.STONE, .02, 0); bx(x, BY - 1.05, BZ + 1.6, .5, .6, 2.6); }   // corbels under the deck
    const pts = [[B0 + .15, BY, zF - .05], [B0 + .15, BY, BZ + .15], [cx, BY, BZ + .15], [B1 - .15, BY, BZ + .15], [B1 - .15, BY, zF - .05]];
    K.balustrade(pts, { h: .6, sp: 1.6, col: P.granite, panel: P.graniteLt, sink: .1 }); railCol(pts, .6, 99);
    gB(cx, cz, w / 2, d / 2 + .05, BY);
    detail(() => { lantern(B0 + .15, BY + 1.9, BZ + .15, .8, false); lampMesh(B1 - .15, BY + 1.9, BZ + .15, .8); /* budget: ≤ 90 lights / ≤ 40 pools */ st(P.timber, M.WOOD, .03); for (const x of [B0 + .15, B1 - .15]) { bx(x, BY + .6, BZ + .15, .1, 1.5, .1); K.sweep([[x, BY + 2.05, BZ + .15], [x, BY + 2.1, BZ + .1]], .05, .05, {}); } });
  }
  // 界碑 stele at the stair head: the threshold between the sect and the mortal town
  shell(() => {
    const x = -5.6, z = -198.4;
    st(P.graniteDk, M.STONE, .04, 2); bx(x, top - .15, z, 1.3, .38, .8); bx(x, top + .23, z, 1.05, .12, .62);   // plinth
    st(P.granite, M.STONE, .03, 3); bx(x, top + .35, z, .78, 1.75, .2);                                              // slab
    K.sweep([[x - .39, top + 2.1, z], [x - .2, top + 2.27, z], [x, top + 2.32, z], [x + .2, top + 2.27, z], [x + .39, top + 2.1, z]], .2, .2, {});   // rounded head
    st([.20, .20, .21], M.PLAIN); bx(x, top + .6, z + .102, .44, 1.2, .01);                                         // dark inscribed field
    colC(x, z, .65, top - 1, top + 3);
  });
  // notch channel walls (the cascade spills between them)
  for (const x of sc.notch) { st(P.granite, M.STONE, .03, 1); K.face([x, H(x, -203) - .5, zF], [x, H(x, -203) - .5, zBk], [x, top + .02, zBk], [x, top + .02, zF], zF, 0, zBk, 2); }
  contact(0, -205.6, 34, 1.4, .3);
  detail(() => { K.noPool(false); for (const sx of [-1, 1]) { K.stoneLantern(sx * 4.1, top + .02, -199.4, 0, 1.05); LIT++; POOLS++; } });
  // [XX route] the old 下山道 / gate plaza is the 雲隙 now: a stone parapet along the deck's back edge, over the rift
  // (docs/modules/route.md §2.3: the deck's back wall is at z -198.6; the rift's south rim stays north of z -195)
  if (XX.route && XX.route.world) {
    const zP = zBk + .75, pts = [];
    for (let x = sc.x0 + .4; x <= sc.x1 - .4 + 1e-6; x += (sc.x1 - sc.x0 - .8) / 24) pts.push([x, top + .02, zP]);
    st(P.granite, M.STONE, .03, 1);
    for (let i = 0; i < pts.length - 1; i++) {   // coping beam under the rail: hides the rim where the ground falls away into the rift
      const a = pts[i], b = pts[i + 1], f = Math.min(H(a[0], zP + .5), H(b[0], zP + .5), top) - 1.4;
      K.face([a[0], f, zP + .32], [b[0], f, zP + .32], [b[0], top + .12, zP + .32], [a[0], top + .12, zP + .32], a[0], f, b[0], top, .6, 1);
      K.face([b[0], f, zP - .32], [a[0], f, zP - .32], [a[0], top + .12, zP - .32], [b[0], top + .12, zP - .32], a[0], f, b[0], top, .6, 1);
    }
    st(P.graniteLt, M.STONE, .02, 0); bx(0, top + .02, zP, sc.x1 - sc.x0, .12, .7);
    K.balustrade(pts.map(q => [q[0], q[1] + .12, q[2]]), { h: .85, sp: 2.2, col: P.granite, panel: P.graniteLt, sink: .1 });
    railCol(pts, 1, 3);
    gB(0, zP, (sc.x1 - sc.x0) / 2, .36, top + .14);
  }
}

// ---- willows (WILLOW material: hanging lacy strands sway in the VS) ------------------------------------
function tube(pts, r0, r1, n) {   // round tube along a 3D polyline (local), tapering r0 -> r1
  const base = K.nv, m = pts.length;
  for (let i = 0; i < m; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, m - 1)]; let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = hyp(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let ux = 0, uy = 0, uz = 1; if (Math.abs(tz) > .9) { ux = 1; uz = 0; }
    let sx = ty * uz - tz * uy, sy = tz * ux - tx * uz, sz = tx * uy - ty * ux; const sl = hyp(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const vx = ty * sz - tz * sy, vy = tz * sx - tx * sz, vz = tx * sy - ty * sx, r = lerp(r0, r1, i / (m - 1));
    for (let k = 0; k <= n; k++) { const q = k / n * TAU, c = Math.cos(q), s = Math.sin(q), nx = sx * c + vx * s, ny = sy * c + vy * s, nz = sz * c + vz * s; K.V(pts[i][0] + nx * r, pts[i][1] + ny * r, pts[i][2] + nz * r, nx, ny, nz, k / n * r * 6, i * .7); }
  }
  for (let i = 0; i < m - 1; i++) for (let k = 0; k < n; k++) { const q = base + i * (n + 1) + k; K.Q(q, q + 1, q + n + 2, q + n + 1); }
}
function willow(x, z, k) {   // 垂柳: leaning trunk over the water, arching limbs, a soft crown and ~100 fine hanging strands
  const r = j => hs('willow' + k, j), g = [CD(x + .6, z) - CD(x - .6, z), CD(x, z + .6) - CD(x, z - .6)], gl = hyp(g[0], g[1]) || 1, lx = -g[0] / gl, lz = -g[1] / gl;
  const h = 3.4 + r(1) * 1.0, lean = 1.0 + r(2) * .45, y0 = H(x, z) - .1, tx = lx * lean, tz = lz * lean;
  sub(x, y0, z, 0, () => {
    shell(() => colC(0, 0, .34, -1, 3));
    detail(() => {
      st([.25, .21, .17], M.WOOD, .06);
      const trunk = [[0, 0, 0], [tx * .15, h * .3, tz * .15], [tx * .55, h * .68, tz * .55], [tx, h, tz]];
      tube(trunk, .27, .15, 7);
      const limbs = 7, roots = [], wbase = H(x, z);
      for (let i = 0; i < limbs; i++) {   // limbs arch up and out, then droop (weeping habit); biased towards the water
        const a = i / limbs * TAU + r(3) * 3, rr = 1.3 + r(10 + i) * 1.1, bias = .55 + .45 * Math.max(0, Math.sin(a) * lx + Math.cos(a) * lz);
        const R = rr * (.6 + .6 * bias), ex = tx + Math.sin(a) * R, ez = tz + Math.cos(a) * R, ey = h + .55 + r(20 + i) * .5;
        const mx = tx + Math.sin(a) * R * .45, mz = tz + Math.cos(a) * R * .45, my = ey + .45;
        const lp = [[tx * .9, h - .35, tz * .9], [mx, my, mz], [ex, ey, ez], [ex + Math.sin(a) * .35, ey - .45, ez + Math.cos(a) * .35]];
        tube(lp, .11, .03, 5);
        for (let q = 0; q < 3; q++) { const t = .35 + q * .3, A = lp[1], B = lp[2]; roots.push([lerp(A[0], B[0], t), lerp(A[1], B[1], t) + .05, lerp(A[2], B[2], t)]); }
        roots.push(lp[3]);
      }
      // crown: a soft dome of short, dense strands over the limbs (reads as foliage, not twigs)
      const N = 116;
      for (let i = 0; i < N; i++) {
        let ax, ay, az; const crown = i < 42;
        if (crown) { const a = r(100 + i) * TAU, rr = Math.sqrt(r(200 + i)) * 1.9; ax = tx + Math.sin(a) * rr; az = tz + Math.cos(a) * rr; ay = h + 1.25 - .2 * rr * rr + r(300 + i) * .35; }
        else { const R0 = roots[i % roots.length], jj = r(600 + i); ax = R0[0] + (r(700 + i) - .5) * .7; az = R0[2] + (r(800 + i) - .5) * .7; ay = R0[1] - jj * .25; }
        const wx = x + ax, wz = z + az, cd = CD(wx, wz), overW = cd < -.2;
        // over the water the strands reach ~0.5 m above it; over a quay or street they stop above head height (2.3 m)
        const floor = crown ? y0 + ay - (.7 + r(900 + i) * .6) : overW ? .45 + r(400 + i) * .5 : Math.max(wbase, TY) + 2.3 + r(400 + i) * .5;
        const len = Math.max(.5, y0 + ay - floor), a2 = Math.atan2(ax - tx, az - tz), radx = Math.sin(a2), radz = Math.cos(a2), tgx = Math.cos(a2), tgz = -Math.sin(a2), wd = crown ? .3 : .22;
        K.style(P.willow, M.WILLOW, .12, Math.floor(r(500 + i) * 255), 0);
        const base = K.nv, seg = len > 2.5 ? 6 : 4;
        for (let j = 0; j <= seg; j++) {
          const t = j / seg, out = .3 * t * t, px = ax + radx * out, pz = az + radz * out, py = ay - len * t, w2 = wd * (1 - .4 * t) / 2;
          K.V(px - tgx * w2, py, pz - tgz * w2, radx, .3, radz, 0, len * t); K.V(px + tgx * w2, py, pz + tgz * w2, radx, .3, radz, 1, len * t);
        }
        for (let j = 0; j < seg; j++) { const q = base + j * 2; K.Q(q, q + 1, q + 3, q + 2); }
      }
    });
  });
}
// ---- boats: one mesh generator, emitted statically (FLOAT material) or into the folk renderer ---------------
// returns {pos:[], nor:[], slot:[]} triangles (local: +Z bow, y 0 = waterline)
function boatMesh(kind) {
  const out = { pos: [], nor: [], slot: [] };
  const tri = (a, b, c, s) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = hyp(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; for (const p of [a, b, c]) { out.pos.push(p[0], p[1], p[2]); out.nor.push(nx, ny, nz); out.slot.push(s); } };
  const quad = (a, b, c, d, s) => { tri(a, b, c, s); tri(a, c, d, s); };
  const big = kind === 'ferry', Lh = big ? 3.3 : 2.85, W = big ? .78 : .62;
  const hwf = z => W * Math.max(.06, 1 - Math.pow(Math.abs(z / (Lh + .1)), 2.3)), top = z => .42 + .3 * Math.pow(Math.abs(z) / Lh, 3), bot = z => -.24 * (1 - Math.pow(z / (Lh + .1), 2));
  const NZ = 12, prof = z => { const w = hwf(z), t = top(z), b = bot(z); return [[w, t], [w * .95, t * .45 + b * .55], [w * .58, b * .92], [0, b], [-w * .58, b * .92], [-w * .95, t * .45 + b * .55], [-w, t]]; };
  for (let i = 0; i < NZ; i++) {
    const z0 = -Lh + 2 * Lh * i / NZ, z1 = -Lh + 2 * Lh * (i + 1) / NZ, A = prof(z0), B = prof(z1);
    for (let k = 0; k < A.length - 1; k++) quad([A[k][0], A[k][1], z0], [B[k][0], B[k][1], z1], [B[k + 1][0], B[k + 1][1], z1], [A[k + 1][0], A[k + 1][1], z0], (k === 0 || k === A.length - 2) ? 5 : 15);   // [XX town] two-tone: oiled timber sheer strake over the dark hull
    // gunwale rail + inner deck
    for (const sx of [-1, 1]) quad([sx * hwf(z0), top(z0), z0], [sx * hwf(z1), top(z1), z1], [sx * hwf(z1) * .82, top(z1) + .02, z1], [sx * hwf(z0) * .82, top(z0) + .02, z0], 5);
    if (Math.abs(z0) < Lh * .85 && Math.abs(z1) < Lh * .85) quad([-hwf(z0) * .86, .12, z0], [hwf(z0) * .86, .12, z0], [hwf(z1) * .86, .12, z1], [-hwf(z1) * .86, .12, z1], 5);
  }
  for (const zz of [-Lh, Lh]) { const A = prof(zz * .999); for (let k = 0; k < A.length - 1; k++) tri([0, top(zz), zz], [A[k][0], A[k][1], zz], [A[k + 1][0], A[k + 1][1], zz], 15); }
  if (kind !== 'fishing') {   // 烏篷: black woven-mat half barrels
    const shells = big ? [[-1.6, .9, .7]] : [[-1.25, .25, .6], [.4, 1.05, .52]];
    for (const s of shells) {
      const R = s[2], n = 9, yc = .3;
      for (let k = 0; k < n; k++) {
        const a0 = k / n * PI, a1 = (k + 1) / n * PI, p = a => [Math.cos(a) * R, yc + Math.sin(a) * R * 1.05];
        const q0 = p(a0), q1 = p(a1);
        quad([q0[0], q0[1], s[0]], [q1[0], q1[1], s[0]], [q1[0], q1[1], s[1]], [q0[0], q0[1], s[1]], k % 2 ? 15 : 10);   // woven-mat strips
        for (const zz of [s[0], s[1]]) quad([q0[0], q0[1], zz], [q1[0], q1[1], zz], [q1[0] * 1.06, q1[1] + .04, zz], [q0[0] * 1.06, q0[1] + .04, zz], 4);
      }
    }
  }
  // bamboo punt pole (篙) lying along the gunwale
  { const px = W * .62, py = .5, a = -Lh * .75, b = Lh * .95, r = .03;
    quad([px - r, py + r, a], [px + r, py + r, a], [px + r, py + r, b], [px - r, py + r, b], 4); quad([px + r, py + r, a], [px + r, py - r, a], [px + r, py - r, b], [px + r, py + r, b], 4);
    quad([px - r, py - r, a], [px - r, py + r, a], [px - r, py + r, b], [px - r, py - r, b], 4); }
  // stern oar (櫓)
  quad([.05, .5, -Lh + .3], [-.05, .5, -Lh + .3], [-.05, -.1, -Lh - 1.3], [.05, -.1, -Lh - 1.3], 5);
  return out;
}
function emitBoat(kind, x, z, yaw) {
  const m = boatMesh(kind), cols = { 4: P.straw, 5: [.36, .26, .17], 10: [.085, .08, .075], 15: [.13, .11, .09] };
  sub(x, 0, z, yaw, () => {
    for (let i = 0; i < m.slot.length; i += 3) {
      K.style(cols[m.slot[i]] || P.timber, M.FLOAT, .02);
      const ids = [];
      for (let j = 0; j < 3; j++) { const o = (i + j) * 3, px = m.pos[o], py = m.pos[o + 1], pz = m.pos[o + 2], w = K.toW(px, py, pz), ux = w[0] - x, uz = w[2] - z; ids.push(K.V(px, py, pz, m.nor[o], m.nor[o + 1], m.nor[o + 2], ux, uz)); }
      K.TRI(ids[0], ids[1], ids[2]);
    }
  });
}
// ---- props ---------------------------------------------------------------------------------------------
function buildWell(x, z) {
  sub(x, H(x, z), z, .3, () => {
    shell(() => { st(P.granite, M.STONE, .03, 1); K.lathe(0, 0, 0, [[.75, 0], [.78, .55], [.66, .62], [.5, .62], [.5, .5], [0, .5]], 10); colC(0, 0, .8, -1, 1); });
    detail(() => {
      st(P.timber, M.WOOD); for (const sx of [-1, 1]) bx(sx * .7, 0, 0, .12, 2.1, .12); bx(0, 1.95, 0, 1.6, .1, .1);
      st(P.timberLt, M.WOOD); K.lathe(0, 1.72, 0, [[.13, 0], [.13, .18], [0, .18]], 7); st(P.jar, M.PLAIN); K.lathe(.3, .62, .25, [[.12, 0], [.16, .3], [0, .3]], 6);
      pentRoof(-.95, .95, -.75, .3, 2.5, 2.08, {}); pentRoof(-.95, .95, .75, -.3, 2.5, 2.08, { ridge: false });
    });
  });
}
function vegPlot(cx, cz, w, d) {
  const y = H(cx, cz);
  sub(cx, y, cz, 0, () => {
    detail(() => {
      const rows = Math.round(w / 1.1);
      for (let i = 0; i < rows; i++) {
        const x = -w / 2 + (i + .5) * w / rows; st(P.soil, M.PLAIN, .06); bx(x, -.1, 0, .7, .32, d);
        for (let j = 0; j < Math.round(d / .55); j++) { const z = -d / 2 + (j + .5) * .55, s = .7 + hs('veg' + i, j) * .5; st(i % 3 === 1 ? [.42, .58, .26] : P.leaf, M.PLAIN, .12); K.lathe(x, .2, z, [[.04, 0], [.2 * s, .1 * s], [.16 * s, .24 * s], [0, .28 * s]], 5); }
      }
      st(P.bamboo, M.WOOD); for (const sx of [-1, 1]) K.sweep([[sx * (w / 2 + .3), .55, -d / 2 - .3], [sx * (w / 2 + .3), .55, d / 2 + .3]], .04, .04, { vert: 1 });
    });
  });
}
function crateProp(x, z) {
  sub(x, H(x, z), z, .5, () => {
    shell(() => { st(P.timberLt, M.WOOD, .05); bx(0, 0, 0, 1.0, .7, .75); bx(.2, .7, .1, .6, .45, .5); st(P.timber, M.WOOD); for (const sx of [-1, 1]) bx(sx * .32, -.01, 0, .07, .72, .77); colC(0, 0, .55, -1, 1); });
    detail(() => { st([.62, .14, .10], M.CLOTH, .03); bx(0, .69, 0, 1.02, .03, .12); st(P.straw, M.PLAIN); K.lathe(-.75, 0, .2, [[.2, 0], [.3, .25], [.32, .42], [0, .38]], 7); });
  });
}
function northLanding() {   // 北碼頭: timber landing stage on the 玉帶河 head (ferry quick travel)
  const pr = byProp.northPier; if (!pr) return;
  const x = pr.x, z = pr.z, yaw = PI / 2;
  sub(x, 0, z, yaw, () => {
    shell(() => {
      st(P.timberLt, M.WOOD, .04); bx(0, .72, 2.6, 2.4, .18, 2.2); gB(0, 2.6, 1.2, 1.1, .9);
      for (let k = 0; k < 3; k++) { const y = TY + .05 - (k + 1) * (TY + .05 - .9) / 4; st(P.granite, M.STONE, .02, 2); bx(0, -1.8, 1.05 + k * .0 - .45 + k * .3, 2.4, y + 1.8, .32); gB(0, .6 + k * .3, 1.2, .15, y); }
      st(P.timber, M.WOOD); for (const sx of [-1, 1]) bx(sx * 1.1, -1.8, 3.55, .18, 3.1, .18);
    });
    detail(() => { st(P.timber, M.WOOD); bx(1.1, .9, 3.55, .08, 1.6, .08); lantern(1.1, 2.45, 3.62, .8, true); });
  });
}
function squareDetail() {
  detail(() => {
    for (const sx of [-1, 1]) sub(sx * 3.9, H(sx * 3.9, -210.6), -210.6, 0, () => { st(P.granite, M.STONE, .02, 0); bx(0, 0, 0, .4, .3, .4); st(P.timberRed, M.WOOD); bx(0, .3, 0, .14, 2.8, .14); K.sweep([[0, 2.95, 0], [-sx * .4, 3.05, 0]], .06, .06, { bot: 1 }); lantern(-sx * .38, 3.0, 0, .85, true); });
    const f = byNpc.flower; if (f) sub(f.x - 1.2, TY, f.z - .4, PI / 2, () => {   // flower cart
      st(P.timberLt, M.WOOD, .04); bx(0, .55, 0, 1.4, .1, .8); bx(0, .65, -.38, 1.4, .25, .04); bx(0, .65, .38, 1.4, .25, .04);
      st(P.timber, M.WOOD); for (const sx of [-1, 1]) K.lathe(sx * .5, .38, 0, [[.38, -.38], [.38, -.34], [0, -.34]], 10);
      for (let k = 0; k < 9; k++) { st([[.92, .52, .62], [.95, .86, .55], [.86, .30, .30], [.94, .94, .90]][k % 4], M.PLAIN, .1); K.lathe(-.5 + (k % 3) * .5, .65, -.25 + Math.floor(k / 3) * .25, [[.0, 0], [.14, .08], [.12, .18], [0, .2]], 5); }
    });
  });
}
// [AD-13] street stalls of the ambient stall keepers (W.town.npcs[].stall): low table + goods + an oil-paper parasol.
// Static (detail chunk of the cell); one collider per table (shell pass).
function stall(n) {
  const fx = Math.sin(n.yaw), fz = Math.cos(n.yaw), tx = n.x + fx * 1.1, tz = n.z + fz * 1.1, y = H(tx, tz) > TY - .3 ? TY : H(tx, tz);
  col(tx, tz, .82, .42, n.yaw, y - .2, y + .75);
  detail(() => sub(tx, y, tz, n.yaw, () => {
    // table: board on trestles, blue cloth skirt
    st(P.timberLt, M.WOOD, .04); bx(0, .56, 0, 1.6, .06, .76);
    st(P.timber, M.WOOD); for (const a of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) bx(a[0] * .7, 0, a[1] * .3, .06, .56, .06);
    st([.20, .30, .50], M.CLOTH, .03, 0, 3); bx(0, .2, .39, 1.6, .36, .01);
    const T0 = .62;
    if (n.stall === 'fruit') {
      for (let k = 0; k < 3; k++) {
        const bxp = -.5 + k * .5; st(P.straw, M.PLAIN, .06); K.lathe(bxp, T0, 0, [[.13, 0], [.22, .08], [.24, .14], [0, .1]], 8);
        const c = [[.95, .55, .15], [.92, .70, .55], [.55, .72, .25]][k]; st(c, M.PLAIN, .08);
        for (let j = 0; j < 5; j++) { const a = j / 5 * TAU + k; K.lathe(bxp + Math.sin(a) * .1 * (j ? 1 : 0), T0 + .12, Math.cos(a) * .1 * (j ? 1 : 0), [[0, 0], [.055, .03], [.06, .06], [.04, .1], [0, .11]], 6); }
      }
      st(P.straw, M.PLAIN, .06); K.lathe(-1.15, 0, -.2, [[.18, 0], [.26, .3], [.28, .42], [0, .38]], 8);   // basket on the ground
      st([.95, .55, .15], M.PLAIN, .08); for (let j = 0; j < 3; j++) K.lathe(-1.15 + (j - 1) * .1, .4, -.2, [[0, 0], [.06, .03], [.065, .07], [0, .12]], 6);
    } else if (n.stall === 'umbrella') {
      const cols = [[.78, .30, .18], [.86, .66, .34], [.30, .40, .55], [.62, .20, .22]];
      for (let k = 0; k < 5; k++) { st(cols[k % 4], M.PLAIN, .05); K.sweep([[-.6, T0 + .05 + (k % 2) * .08, -.25 + k * .12], [.62, T0 + .05 + (k % 2) * .08, -.25 + k * .12]], .055, .055, {}); }
      for (let k = 0; k < 3; k++) {   // half-open umbrellas standing beside the table
        sub(.95 + k * .28, 0, -.15 + k * .2, k, () => { st(P.bamboo, M.WOOD); bx(0, 0, 0, .025, 1.0, .025); st(cols[(k + 1) % 4], M.PLAIN, .04); K.lathe(0, .55, 0, [[.04, 0], [.32, .3], [.05, .42], [0, .43]], 8); });
      }
    } else if (n.stall === 'fan') {
      const cols = [[.92, .88, .76], [.86, .62, .55], [.62, .72, .70], [.95, .90, .80]];
      for (let k = 0; k < 6; k++) {
        const x = -.62 + k * .25, t = k % 2 ? -.12 : .1;
        st(P.bamboo, M.WOOD); bx(x, T0, t, .02, .18, .02);
        sub(x, T0 + .34, t, 0, () => { st(cols[k % 4], M.PLAIN, .03); K.face([-.16, -.16, 0], [.16, -.16, 0], [.16, .16, 0], [-.16, .16, 0]); K.face([.16, -.16, -.005], [-.16, -.16, -.005], [-.16, .16, -.005], [.16, .16, -.005]); });
      }
      // folding fans laid open on the cloth
      for (let k = 0; k < 2; k++) { st(cols[(k + 2) % 4], M.PLAIN, .03); K.lathe(-.35 + k * .6, T0 + .01, .25, [[.28, 0], [.28, .005], [0, .006]], 7); }
    } else if (n.stall === 'bun') {
      for (let k = 0; k < 2; k++) { st(P.bamboo, M.WOOD, .05); for (let j = 0; j < 3; j++) K.lathe(-.35 + k * .7, T0 + j * .13, 0, [[.25, 0], [.25, .12], [0, .13]], 10); st(P.straw, M.PLAIN); K.lathe(-.35 + k * .7, T0 + .39, 0, [[.26, 0], [.12, .08], [0, .1]], 10); }
      st(P.brick, M.STONE, .04, 4); bx(1.2, 0, -.1, .55, .55, .55); st([1, .5, .2], M.GLOW, 0, 255); K.setEmis(150); bx(1.2, .55, -.1, .3, .02, .3); K.setEmis(0);
      st(P.bronze, M.GOLD, .02, 1); K.lathe(1.2, .57, -.1, [[.22, 0], [.24, .12], [0, .14]], 8);
    }
    // oil-paper parasol on a bamboo pole behind the keeper's shoulder
    const pc = n.stall === 'fruit' ? [.30, .44, .52] : n.stall === 'bun' ? [.70, .52, .30] : n.stall === 'fan' ? [.82, .62, .58] : [.74, .28, .18];
    sub(-.95, 0, -1.25, 0, () => {
      st(P.bamboo, M.WOOD); bx(0, 0, 0, .05, 2.45, .05);
      st(pc, M.PLAIN, .03); K.lathe(0, 2.05, 0, [[1.35, 0], [1.0, .2], [.5, .36], [0, .44]], 16); K.lathe(0, 2.03, 0, [[0, .42], [.5, .34], [1.0, .18], [1.33, -.01]], 16);
      st(P.timberLt, M.WOOD); for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; K.sweep([[0, 1.75, 0], [Math.sin(a) * 1.1, 2.08, Math.cos(a) * 1.1]], .012, .012, {}); }
    });
  }));
}
// merged rail colliders: one oriented box per `g` balustrade segments (K.balustrade's own are one per segment)
function railCol(pts, h, g) {
  for (let i = 0; i < pts.length - 1; i += g) {
    const a = pts[i], b = pts[Math.min(i + g, pts.length - 1)], dx = b[0] - a[0], dz = b[2] - a[2], l = hyp(dx, dz);
    let y0 = 1e9, y1 = -1e9; for (let k = i; k <= Math.min(i + g, pts.length - 1); k++) { y0 = Math.min(y0, pts[k][1]); y1 = Math.max(y1, pts[k][1]); }
    col((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, .15, l / 2 + .08, Math.atan2(dx, dz), y0 - .6, y1 + h + .15);
  }
}
function seaWall() {   // 望雲堤: a balustrade along the whole south lip of the island (above the cloud sea)
  const runs = []; let cur = null, pz = null;
  for (let x = -74; x <= 62; x += 2) {
    let zE = null;
    for (let z = -338; z > -398; z -= .5) { if (CD(x, z) < 4.5) continue; const y = H(x, z); if (y < TY - .7) { zE = z; break; } if (y > TY + 1.2) break; }
    const zz = zE === null ? null : zE + 2.2, ok = zz !== null && CD(x, zz) > 2.5 && !TD.lotAt(x, zz, 1.5) && Math.abs(H(x, zz) - TY) < .9 && (pz === null || Math.abs(zz - pz) < 2.6);
    if (ok) { if (!cur) runs.push(cur = []); cur.push([x, H(x, zz), zz]); pz = zz; } else { cur = null; pz = null; }
  }
  for (const pts of runs) {
    if (pts.length < 3) continue;
    for (let k = 1; k < pts.length - 1; k++) pts[k][2] = (pts[k - 1][2] + pts[k][2] * 2 + pts[k + 1][2]) / 4;   // smooth the line
    K.balustrade(pts, { h: .8, sp: 2.0, col: P.granite, panel: P.graniteLt, sink: .4 }); railCol(pts, .8, 3);
    pts.forEach((q, k) => { if (k % 7 === 3) detail(() => { st(P.granite, M.STONE, .02, 0); bx(q[0], q[1], q[2] + .5, .5, .45, .5); }); });
  }
}
// natural banks of 南湖 / 荷灣: reeds (蘆葦) in the shallows, a few rocks at the waterline
function reeds() {
  const bs = TD.basins.filter(b => b.id !== 'head');
  let n = 0;
  for (const b of bs) {
    const m = Math.ceil(TAU * b.r / .9);
    for (let k = 0; k < m; k++) {
      const a = k / m * TAU, rr = b.r - .4 + (hs('rd' + b.id, k) - .5) * 1.6, x = b.x + Math.cos(a) * rr, z = b.z + Math.sin(a) * rr;
      if (NAT(x, z) < .6 || CD(x, z) > .8 || CD(x, z) < -2.2 || hs('rdk' + b.id, k) < .25) continue;
      const cl = 8 + Math.floor(hs('rdn', k + n) * 8);
      for (let j = 0; j < cl; j++) {
        const q = hs('rq' + k, j) * TAU, r2 = hs('rr' + k, j) * .7, px = x + Math.cos(q) * r2, pz = z + Math.sin(q) * r2, h = 1.2 + hs('rh' + k, j) * 1.1, yaw = hs('ry' + k, j) * PI;
        const lx = Math.cos(yaw) * .085, lz = Math.sin(yaw) * .085, bend = (hs('rb' + k, j) - .5) * .5, y0 = Math.min(H(px, pz), -.3);
        st(j % 3 ? [.60, .64, .38] : [.72, .66, .44], M.PLAIN, .08);
        const tipx = px + Math.cos(q) * bend, tipz = pz + Math.sin(q) * bend;
        K.face([px - lx, y0, pz - lz], [px + lx, y0, pz + lz], [tipx + lx * .15, h, tipz + lz * .15], [tipx - lx * .15, h, tipz - lz * .15], 0, 0, 1, 1);
        if (j % 4 === 0) { st([.42, .30, .18], M.PLAIN, .06); bx(tipx, h - .28, tipz, .05, .22, .05); }   // seed head
      }
      n++;
    }
    // a few weathered stones half in the water
    for (let k = 0; k < 7; k++) {
      const a = hs('rk' + b.id, k) * TAU, x = b.x + Math.cos(a) * (b.r + .3), z = b.z + Math.sin(a) * (b.r + .3);
      if (NAT(x, z) < .6) continue;
      const s2 = .35 + hs('rks', k) * .5; st(P.graniteDk, M.STONE, .05, 5); K.lathe(x, -.4, z, [[s2, 0], [s2 * 1.1, s2 * .45], [s2 * .7, s2 * .85], [0, s2 * .95]], 7);
    }
  }
}
// ====================================================================================================
// 4. orchestration: 6 cells × {shell, detail} chunks
// ====================================================================================================
const CELLS = ['north', 'eastN', 'isle', 'eastS', 'west', 'harbour'];
const LOTCELL = { n2: 'west', wq1: 'west', wq4: 'west', ferry: 'eastS', pav: 'isle', farm3: 'west', i1: 'isle', e11: 'eastS' };
function cellOf(x, z) {
  if (z > -236) return 'north';
  if (z < -338) return 'harbour';
  if (x > MAINX(z)) return z > -282 ? 'eastN' : 'eastS';
  if (x < -30) return 'west';
  if (z > -268) return 'north';
  return 'isle';
}
function lotBuilder(L) {
  switch (L.style) {
    case 'inn': return buildInn(L);
    case 'tea': return buildTea(L);
    case 'smith': return buildSmith(L);
    case 'pawn': return buildPawn(L);
    case 'shop': return L.id === 'clinic' ? buildShop(L, { goods: 'herbs', sign: ['回春堂'], huang: ['藥', '#2f5e4c'] }) : buildShop(L, { goods: 'general', sign: ['萬用雜貨鋪'] });
    case 'temple': return buildTemple(L);
    case 'paifang': return buildPaifang(L);
    case 'escort': return buildEscort(L);
    case 'dojo': return buildDojo(L);
    case 'hall': return buildHall(L);
    case 'court': return buildHome(L);
    case 'farm': return buildFarm(L);
    case 'ferryShed': return buildFerryShed(L);
    case 'waterPav': return buildWaterPav(L);
    default: return house(L, L.id === 'w2' ? { gable: 'guan' } : L.id === 'e3' ? { front: 'shop', goods: 'general', lanterns: false } : {});
  }
}
function buildTown(kit) {
  const t0 = performance.now();
  K = kit; M = kit.M; GPL = []; LIT = 0; POOLS = 0;
  const ni0 = K.ni, nv0 = K.nv, nc0 = (XX.arch.chunks || []).length, col0 = XX.colliders.length, li0 = XX.arch.lights.length;
  K.colTag('town'); K.groundTarget(GPL);
  const items = [], add = (cell, label, fn) => items.push({ cell, label, fn });
  for (const L of TD.lots) add(LOTCELL[L.id] || cellOf(L.x, L.z), 'lot:' + L.id, () => sub(L.x, TY, L.z, L.yaw, () => lotBuilder(L)));
  const bridges = TD.bridges.filter(b => b.kind !== 'pier').concat(mouthBridges());
  for (const b of bridges) add(cellOf((b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2), 'bridge:' + b.id, () => buildBridge(b));
  const pier = TD.bridges.find(b => b.kind === 'pier'); if (pier) add('eastS', 'pier', () => buildPier(pier));
  add('north', 'terrace', buildTerrace); add('north', 'landing', northLanding); add('north', 'square', squareDetail);
  for (const c of CELLS) add(c, 'quays:' + c, () => { shell(() => quayGeometry(c)); quayDetail(c); });
  TD.willows.forEach((w, k) => add(cellOf(w[0], w[1]), 'willow' + k, () => willow(w[0], w[1], k)));
  for (const b of TD.boats) if (b.moored && b.id !== 'b3') add(cellOf(b.x, b.z), 'boat:' + b.id, () => detail(() => emitBoat(b.kind, b.x, b.z, b.yaw)));
  const well = byProp.well; if (well) add(cellOf(well.x, well.z), 'well', () => buildWell(well.x, well.z));
  for (const n of TD.npcs) if (n.stall) add(cellOf(n.x, n.z), 'stall:' + n.id, () => stall(n));
  const veg = byProp.vegPlot; if (veg) add('west', 'veg', () => vegPlot(veg.x, veg.z, 6, 5.5));
  add('harbour', 'seawall', () => shell(seaWall));
  add('harbour', 'reeds', () => detail(reeds));
  boundaryRuns();
  const run = (it) => { try { it.fn(); } catch (e) { err('build:' + it.label, e); } };
  for (const c of CELLS) {
    K.beginChunk('town:' + c + ':shell', { far: 700, refl: true }); SH = true; for (const it of items) if (it.cell === c) run(it);
    K.beginChunk('town:' + c + ':detail', { far: TN.cfg.detailDist, farLow: TN.cfg.detailDistLow }); SH = false; for (const it of items) if (it.cell === c) run(it);
  }
  const crate = byProp.crate;
  if (crate) { K.beginChunk('town:crate', { far: 140, farLow: 90 }); SH = true; run({ label: 'crate', fn: () => crateProp(crate.x, crate.z) }); SH = false; run({ label: 'crate', fn: () => crateProp(crate.x, crate.z) }); }
  K.endChunk(); SH = true;
  K.groundTarget(null); K.colTag(null); K.noPool(false);
  const st2 = TN.stats;
  st2.tris = (K.ni - ni0) / 3; st2.verts = K.nv - nv0; st2.chunks = (XX.arch.chunks || []).length - nc0; st2.colliders = XX.colliders.length - col0;
  st2.ground = GPL.length; st2.lights = XX.arch.lights.length - li0; st2.pools = XX.arch.lights.slice(li0).filter(l => l.pool !== false).length; st2.flights = FLIGHTS.length;
  st2.buildMs = Math.round(performance.now() - t0); st2.plaqueMiss = PMISS.length; TN.plaqueMiss = PMISS;
  TN.chunks = (XX.arch.chunks || []).filter(c => c.name.startsWith('town:'));
  TN.debugFlights = FLIGHTS.map(f => ({ x: f.cx, z: f.cz, nx: f.nx, nz: f.nz }));   // test hook (河埠頭 centres + water normal)
  BUILT = true;
}
let BUILT = false;
if (XX.arch && typeof XX.arch.addBuilder === 'function') XX.arch.addBuilder('town', buildTown);
else XX.logErr('town:arch', new Error('XX.arch.addBuilder missing — town buildings not built'));

// ---- ground: bridge decks / treads / steps / terrace / porches (prims) + quay copings (analytic band) ----
const BB = [TD.bbox[0] - 2, TD.bbox[1] + 2, TD.bbox[2] - 2, TD.bbox[3] + 2];
function townGround(x, z, curY) {
  if (x < BB[0] || x > BB[1] || z < BB[2] || z > BB[3] || !BUILT) return null;
  const lim = (curY === undefined || curY === null) ? 1e9 : curY + .5001;
  let best = K ? K.groundEval(GPL, x, z, curY) : null;
  if (z < -205.4) { const d = CD(x, z); if (d > -.16 && (d < 1.22 || (d < 3.62 && H(x, z) > 1.25)) && 1.65 <= lim && (best === null || 1.65 > best) && NAT(x, z) < .5) best = 1.65; }   // coping + quay deck (not on the natural banks)
  return best;
}
townGround.label = 'town:ground';

// ====================================================================================================
// 5. folk: instanced rigid-part figures + the two moving boats (program xtFolk)
// ====================================================================================================
// bits (instance variant): what parts a figure shows
const B_ = { LONG: 1, FEMALE: 2, BUN: 4, DOULI: 8, FANGJIN: 16, SCARF: 32, BEARD: 64, APRON: 128, STAFF: 256, SABRE: 512, KETTLE: 1024, HAMMER: 2048,
  UMBRELLA: 4096, POLE: 8192, LANTERN: 16384, SUOYI: 32768, CANE: 65536, SPEAR: 131072, CAP: 262144, HEADBAND: 524288, STRAWBACK: 1048576, OLD: 2097152, SASH: 4194304, TOPKNOT: 8388608 };
const HATS = B_.DOULI | B_.FANGJIN | B_.SCARF | B_.CAP;
const ANIM = { idle: 0, walk: 1, talk: 2, bow: 3, wave: 4, swing: 5, wash: 6, fish: 7, pour: 8, hammer: 9, sweep: 10, spar: 11, pole: 12, sit: 13, work: 14, abacus: 15, nod: 16, cheer: 17, boat: 99 };
const COLS = { indigo: [.20, .25, .42], darkbrown: [.27, .18, .12], grey: [.46, .46, .45], blue: [.24, .36, .56], brown: [.44, .31, .20], palegreen: [.60, .70, .56],
  ochre: [.70, .52, .26], white: [.86, .84, .78], teal: [.18, .46, .46], black: [.11, .11, .12], lilacgrey: [.58, .54, .63], pink: [.88, .58, .62], patched: [.50, .43, .33],
  sect: [.90, .88, .95], scholar: [.80, .84, .88], suoyi: [.52, .44, .28] };
// figure mesh (local metres, man ~1.72 m): parts 0 root, 1 torso, 2 head, 3 arm L(+X), 4 arm R(-X), 5 leg L, 6 leg R, 7 skirt, 8 item R (arm R), 9 item L (arm L)
// slots: 0 c1, 1 c2, 2 skin, 3 hair, 4 straw, 5 wood, 6 metal, 7 cream, 8 red, 9 umbrella paper, 10 black, 11 lantern glow, 12 apron, 13 skirt (c2 if FEMALE else c1), 14 sash (red if SASH else c2)
function folkMesh() {
  const pos = [], nor = [], inf = [], idx = [];
  const v = (p, n, part, slot, req, exc) => { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); inf.push(part, slot, req || 0, exc || 0); return pos.length / 3 - 1; };
  const lathe = (part, slot, req, exc, prof, n, cx, cz, sx, sz) => {
    sx = sx || 1; sz = sz || 1; const base = pos.length / 3;
    for (let j = 0; j < prof.length; j++) {
      const a = prof[Math.max(j - 1, 0)], b = prof[Math.min(j + 1, prof.length - 1)]; let nr = b[1] - a[1], ny = -(b[0] - a[0]); const l = hyp(nr, ny) || 1; nr /= l; ny /= l;
      for (let i = 0; i <= n; i++) { const q = i / n * TAU, s = Math.sin(q), c = Math.cos(q); v([cx + s * prof[j][0] * sx, prof[j][1], cz + c * prof[j][0] * sz], [s * nr, ny, c * nr], part, slot, req, exc); }
    }
    for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < n; i++) { const q = base + j * (n + 1) + i; idx.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1); }
  };
  const tubeF = (part, slot, req, exc, a, b, r0, r1, n) => {
    n = n || 5; const base = pos.length / 3; let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = hyp(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let ux = 0, uy = 0, uz = 1; if (Math.abs(tz) > .9) { ux = 1; uz = 0; }
    let sx = ty * uz - tz * uy, sy = tz * ux - tx * uz, sz = tx * uy - ty * ux; const sl = hyp(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const wx = ty * sz - tz * sy, wy = tz * sx - tx * sz, wz = tx * sy - ty * sx;
    for (const [p, r] of [[a, r0], [b, r1]]) for (let i = 0; i <= n; i++) { const q = i / n * TAU, c = Math.cos(q), s = Math.sin(q), nx = sx * c + wx * s, ny = sy * c + wy * s, nz = sz * c + wz * s; v([p[0] + nx * r, p[1] + ny * r, p[2] + nz * r], [nx, ny, nz], part, slot, req, exc); }
    for (let i = 0; i < n; i++) { const q = base + i; idx.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1); }
    // caps
    const ca = v(a, [-tx, -ty, -tz], part, slot, req, exc), cb = v(b, [tx, ty, tz], part, slot, req, exc);
    for (let i = 0; i < n; i++) { idx.push(ca, base + i + 1, base + i); idx.push(cb, base + n + 1 + i, base + n + 2 + i); }
  };
  const sphere = (part, slot, req, exc, c, r, ry, n, m, yMin) => {
    const prof = []; for (let j = 0; j <= m; j++) { const a = -PI / 2 + PI * j / m, y = Math.sin(a) * ry; if (yMin !== undefined && y < yMin) continue; prof.push([Math.cos(a) * r + 1e-4, c[1] + y]); }
    if (prof.length > 1) lathe(part, slot, req, exc, prof, n, c[0], c[2]);
  };
  const quadF = (part, slot, req, exc, a, b, c, d) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2]; let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = hyp(nx, ny, nz) || 1; const n = [nx / l, ny / l, nz / l]; const i0 = v(a, n, part, slot, req, exc), i1 = v(b, n, part, slot, req, exc), i2 = v(c, n, part, slot, req, exc), i3 = v(d, n, part, slot, req, exc); idx.push(i0, i1, i2, i0, i2, i3); };
  const L = B_.LONG;
  // legs / trousers (short clothes) + shoes
  for (const sx of [1, -1]) {
    const part = sx > 0 ? 5 : 6;
    tubeF(part, 1, 0, L, [sx * .095, .96, 0], [sx * .1, .1, .01], .085, .06, 5);
    tubeF(part, 10, 0, 0, [sx * .1, .09, -.03], [sx * .1, .07, .12], .055, .045, 5);
  }
  // long robe / skirt
  lathe(7, 13, L, 0, [[.3, .05], [.28, .3], [.22, .65], [.18, .95]], 8, 0, 0, 1, .86);
  // short tunic skirt
  lathe(0, 0, 0, L, [[.235, .62], [.21, .8], [.18, .96]], 8, 0, 0, 1, .86);
  // torso
  lathe(1, 0, 0, 0, [[.17, .93], [.165, 1.1], [.19, 1.33], [.2, 1.4], [.12, 1.46], [.06, 1.49]], 8, 0, 0, 1, .74);
  lathe(1, 14, 0, 0, [[.182, .9], [.182, 1.0]], 8, 0, 0, 1, .78);                 // belt / sash
  quadF(1, 7, 0, 0, [.1, 1.44, .11], [.14, 1.4, .1], [0, 1.15, .135], [-.02, 1.2, .14]);   // 交領 collar
  quadF(1, 7, 0, 0, [-.02, 1.2, .14], [0, 1.15, .135], [-.14, 1.4, .1], [-.1, 1.44, .11]);
  // apron
  quadF(1, 12, B_.APRON, 0, [-.19, .45, .17], [.19, .45, .17], [.17, 1.28, .145], [-.17, 1.28, .145]);
  quadF(1, 12, B_.APRON, 0, [.19, .45, .17], [-.19, .45, .17], [-.17, 1.28, .145], [.17, 1.28, .145]);
  // straw cape
  lathe(1, 4, B_.SUOYI, 0, [[.38, .72], [.33, 1.0], [.26, 1.3], [.16, 1.47]], 8, 0, -.01, 1, .9);
  // head
  lathe(2, 2, 0, 0, [[.05, 1.44], [.05, 1.55]], 6, 0, .01);
  sphere(2, 2, 0, 0, [0, 1.645, .015], .1, .118, 8, 5);
  sphere(2, 3, 0, 0, [0, 1.665, -.008], .108, .12, 8, 5, -.02);          // hair cap (top + back)
  sphere(2, 3, B_.BUN, HATS, [0, 1.73, -.1], .065, .06, 7, 4);
  sphere(2, 3, B_.TOPKNOT, HATS, [0, 1.79, -.015], .045, .045, 6, 4);
  lathe(2, 4, B_.DOULI, 0, [[.36, 1.71], [.2, 1.78], [.05, 1.88], [0, 1.9]], 9, 0, 0);
  lathe(2, 10, B_.FANGJIN, 0, [[.115, 1.68], [.12, 1.8], [.11, 1.86], [0, 1.86]], 4, 0, -.01);
  sphere(2, 1, B_.SCARF, 0, [0, 1.67, -.012], .118, .13, 7, 4, -.035);
  sphere(2, 1, B_.SCARF, 0, [0, 1.62, -.12], .05, .05, 5, 3);
  sphere(2, 10, B_.CAP, 0, [0, 1.68, -.005], .116, .095, 7, 3, 0);
  sphere(2, 8, B_.CAP, 0, [0, 1.78, -.005], .02, .02, 5, 2);
  lathe(2, 8, B_.HEADBAND, HATS, [[.115, 1.67], [.115, 1.71]], 7, 0, -.005);
  tubeF(2, 3, B_.BEARD, 0, [0, 1.58, .09], [0, 1.4, .1], .045, .01, 5);
  // [XX town] face: eyes, brows and a mouth line (small quads on the front of the head; read at conversation distance)
  const fq = (slot, x0, x1, y0, y1, z) => quadF(2, slot, 0, 0, [x0, y0, z], [x1, y0, z], [x1, y1, z + .001], [x0, y1, z + .001]);
  for (const sx of [1, -1]) {
    fq(10, sx > 0 ? .024 : -.046, sx > 0 ? .046 : -.024, 1.65, 1.663, .112);                   // eye
    fq(3, sx > 0 ? .02 : -.052, sx > 0 ? .052 : -.02, 1.674, 1.681, .109);                     // brow
  }
  fq(8, -.014, .014, 1.598, 1.604, .111);                                                       // mouth
  // arms (shoulder pivot ±.19, 1.42) + hands; wide sleeves for long robes
  for (const sx of [1, -1]) {
    const part = sx > 0 ? 3 : 4;
    tubeF(part, 0, 0, 0, [sx * .2, 1.43, 0], [sx * .235, 1.12, 0], .065, .06, 5);
    tubeF(part, 0, 0, L, [sx * .235, 1.12, 0], [sx * .245, .9, .02], .058, .055, 5);
    tubeF(part, 0, L, 0, [sx * .235, 1.12, 0], [sx * .25, .9, .02], .07, .11, 6);
    sphere(part, 2, 0, 0, [sx * .245, .83, .025], .04, .05, 6, 4);
  }
  // items in the right hand (part 8) / left hand (part 9) / on the body
  tubeF(8, 5, B_.STAFF, 0, [-.245, -.05, .03], [-.245, 1.95, .03], .022, .02, 5);
  tubeF(8, 5, B_.SPEAR, 0, [-.245, -.05, .03], [-.245, 2.1, .03], .022, .02, 5);
  tubeF(8, 6, B_.SPEAR, 0, [-.245, 2.1, .03], [-.245, 2.42, .03], .035, .004, 4);
  sphere(8, 8, B_.SPEAR, 0, [-.245, 2.08, .03], .04, .06, 5, 3);
  tubeF(8, 5, B_.CANE, 0, [-.245, .86, .06], [-.27, .02, .14], .02, .02, 5);
  lathe(8, 6, B_.KETTLE, 0, [[.0, .62], [.08, .64], [.09, .72], [.06, .78], [0, .8]], 6, -.245, .1);
  tubeF(8, 6, B_.KETTLE, 0, [-.245, .7, .17], [-.245, .76, .26], .015, .01, 4);
  tubeF(8, 5, B_.HAMMER, 0, [-.245, .83, .0], [-.245, .83, .34], .018, .018, 4);
  tubeF(8, 10, B_.HAMMER, 0, [-.245, .78, .34], [-.245, .9, .34], .04, .04, 5);
  tubeF(9, 5, B_.LANTERN, 0, [.245, .84, .02], [.245, .95, .42], .015, .012, 4);
  lathe(9, 11, B_.LANTERN, 0, [[.0, .62], [.08, .66], [.1, .73], [.08, .8], [0, .84]], 6, .245, .42);
  tubeF(1, 5, B_.UMBRELLA, 0, [-.2, 1.05, .3], [-.07, 2.05, .12], .014, .014, 4);
  lathe(1, 9, B_.UMBRELLA, 0, [[.6, 1.86], [.45, 1.98], [.25, 2.05], [0, 2.1]], 9, -.08, .13);
  tubeF(1, 5, B_.POLE, 0, [-.17, 1.48, .85], [-.17, 1.48, -.85], .022, .022, 4);
  for (const zz of [.82, -.82]) { tubeF(1, 4, B_.POLE, 0, [-.17, 1.47, zz], [-.17, .55, zz], .006, .006, 3); lathe(1, 4, B_.POLE, 0, [[.0, .3], [.17, .32], [.2, .5], [.21, .56], [0, .54]], 5, -.17, zz); }
  tubeF(0, 10, B_.SABRE, 0, [.2, .98, .08], [.27, .3, -.14], .025, .02, 4);
  tubeF(0, 8, B_.SABRE, 0, [.19, 1.0, .09], [.17, 1.16, .15], .02, .02, 4);
  sphere(1, 4, B_.STRAWBACK, B_.DOULI, [0, 1.2, -.2], .27, .04, 8, 2);
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), inf: new Float32Array(inf), idx: new Uint16Array(idx) };
}
const FVS = `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec4 aInf;
layout(location=3) in vec4 iA; layout(location=4) in vec4 iB; layout(location=5) in vec4 iC; layout(location=6) in vec4 iD;
out vec3 vW; out vec3 vN; flat out vec3 vCol; flat out float vEm;
vec3 rx(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x,v.y*c-v.z*s,v.y*s+v.z*c);}
vec3 rz(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x*c-v.y*s,v.x*s+v.y*c,v.z);}
vec3 ry(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x*c+v.z*s,v.y,-v.x*s+v.z*c);}
void main(){
  uint bits=uint(iC.w+.5), req=uint(aInf.z+.5), exc=uint(aInf.w+.5);
  bool on=(req==0u||(bits&req)!=0u)&&((bits&exc)==0u);
  int part=int(aInf.x+.5), slot=int(aInf.y+.5); float an=iB.y, t=uTime*1.0+iB.z;
  vec3 p=aPos, n=aNor;
  if(an>98.5){                                                       // boat: bob + roll
    float ph=iB.z; p.y+=sin(uTime*1.3+ph)*.03; p=rz(p,sin(uTime*1.1+ph)*.025); p=rx(p,sin(uTime*.9+ph*2.)*.012); n=rz(n,sin(uTime*1.1+ph)*.025);
  }else{
    bool old=(bits&2097152u)!=0u, longR=(bits&1u)!=0u;
    float g=iD.w; if(part==1||part==7||(part==0&&slot!=10)){ p.x*=g; p.z*=mix(1.,g,.7); }
    if(part==3||part==4||part==8||part==9){ p.x+=sign(p.x+1e-4)*(g-1.)*.17; }
    float tP=old?.16:0., tY=0., hP=old?-.12:0., hY=clamp(iB.w,-1.1,1.1), aLp=.05, aRp=.05, aLr=.06, aRr=-.06, lLp=0., lRp=0., sk=0., dy=0.;
    float br=sin(t*1.7)*.018;
    tP+=br;
    if(an<.5){ aLp+=sin(t*.9)*.03; aRp+=sin(t*.9+1.)*.03; hY+=sin(t*.23)*.25; }
    else if(an<1.5){ float w=sin(t*6.4); lLp=w*.42; lRp=-w*.42; aLp=-w*.32; aRp=w*.32; dy=abs(cos(t*6.4))*.035; sk=w*.08; }
    else if(an<2.5){ aRp=.55+.3*sin(t*2.3); aRr=-.25; hP+=sin(t*3.1)*.06; }
    else if(an<3.5){ float b=smoothstep(0.,.4,sin(t*1.1)); tP+=.5*b; hP+=.1*b; aLp=.55; aRp=.55; aLr=-.25; aRr=.25; }
    else if(an<4.5){ aRr=-2.5+sin(t*9.)*.3; aRp=.2; }
    else if(an<5.5){ float s=sin(t*2.6); aRp=1.2+1.1*s; aLp=.4+.4*s; tY=s*.25; tP+=.1; }
    else if(an<6.5){ dy=-.5; lLp=1.4; lRp=1.4; sk=1.2; tP+=.55; aLp=1.0+.25*sin(t*3.); aRp=1.0+.25*sin(t*3.+1.5); }
    else if(an<7.5){ dy=-.62; lLp=1.45; lRp=1.45; sk=1.25; aRp=1.05+.04*sin(t*.7); aLp=.9; }
    else if(an<8.5){ aRp=.95+.25*sin(t*1.4); aLp=.6; aLr=-.2; }
    else if(an<9.5){ float s=pow(abs(sin(t*2.2)),.6); aRp=.3+2.*s; tP+=.18+.08*s; aLp=.5; }
    else if(an<10.5){ aLp=.7; aRp=.55; aLr=sin(t*2.)*.3; aRr=sin(t*2.)*.3; tP+=.28; tY=sin(t*2.)*.2; }
    else if(an<11.5){ float s=sin(t*3.2); aRp=1.5*max(0.,s)+.3; aLp=1.5*max(0.,-s)+.3; tY=s*.3; lLp=.25; lRp=-.25; }
    else if(an<12.5){ float s=sin(t*1.2); aRp=1.1+.5*s; aLp=1.0+.5*s; tP+=.3+.2*s; }
    else if(an<13.5){ dy=-.47; lLp=1.5; lRp=1.5; sk=1.3; aLp=.6; aRp=.6+.15*max(0.,sin(t*.8)); }
    else if(an<14.5){ float s=sin(t*2.5); tP+=.85+.08*s; aLp=1.3+.3*s; aRp=1.3-.3*s; hP-=.3; }
    else if(an<15.5){ aLp=.95; aRp=.95; aRr=-.12+.08*sin(t*9.); hP+=.25; }
    else if(an<16.5){ hP+=.25*max(0.,sin(t*5.)); }
    else { aLr=2.6+sin(t*7.)*.2; aRr=-2.6-sin(t*7.)*.2; dy=abs(sin(t*7.))*.05; }
    if((bits&65536u)!=0u&&an<.5){ aRp=.25; aLp=-.4; }                // elder: cane + hand behind
    if((bits&4096u)!=0u){ aRp=.95; aRr=-.1; }                          // umbrella
    if((bits&8192u)!=0u){ aRp=2.4; aRr=-.15; }                         // shoulder pole
    if((bits&16384u)!=0u){ aLp=max(aLp,.5); }
    // assemble: limbs -> torso -> root
    vec3 hip=vec3(0.,.95,0.);
    if(part==3||part==9){ vec3 sh=vec3(.19,1.42,0.); p=sh+rz(rx(p-sh,-aLp),aLr); n=rz(rx(n,-aLp),aLr); }
    if(part==4||part==8){ vec3 sh=vec3(-.19,1.42,0.); p=sh+rz(rx(p-sh,-aRp),aRr); n=rz(rx(n,-aRp),aRr); }
    if(part==5||part==6){ float a=part==5?lLp:lRp; vec3 hp=vec3(0.,.95,0.); p=hp+rx(p-hp,-a); n=rx(n,-a); }
    if(part==7){ p=hip+rx(p-hip,-sk*.8); n=rx(n,-sk*.8); }
    if(part==2){ vec3 nk=vec3(0.,1.5,0.); p=nk+ry(rx(p-nk,hP),hY); n=ry(rx(n,hP),hY); }
    if(part==1||part==2||part==3||part==4||part==8||part==9){ p=hip+ry(rx(p-hip,tP),tY); n=ry(rx(n,tP),tY); }
    p.y+=dy;
  }
  p*=iB.x; vec3 w=iA.xyz+ry(p,iA.w); vN=ry(n,iA.w); vW=w;
  vec3 c1=iC.xyz, c2=iD.xyz;
  vec3 col=slot==0?c1:slot==1?c2:slot==2?vec3(.86,.68,.54):slot==3?(((bits&2097152u)!=0u)?vec3(.80,.79,.76):vec3(.06,.055,.05)):slot==4?vec3(.62,.52,.32):
    slot==5?vec3(.34,.24,.15):slot==6?vec3(.58,.6,.62):slot==7?vec3(.88,.85,.78):slot==8?vec3(.66,.13,.09):slot==9?vec3(.80,.40,.24):slot==10?vec3(.07,.07,.075):
    slot==11?vec3(1.,.42,.16):slot==12?(((bits&2048u)!=0u)?vec3(.36,.24,.15):vec3(.66,.62,.54)):slot==13?(((bits&2u)!=0u)?c2:c1):slot==14?(((bits&4194304u)!=0u)?vec3(.66,.13,.09):c2*.8):vec3(.13,.11,.09);
  vCol=col; vEm=slot==11?1.:0.;
  gl_Position=on?uVP*vec4(w,1.):vec4(2.,2.,2.,1.);
}`;
const FFS = `in vec3 vW; in vec3 vN; flat in vec3 vCol; flat in float vEm; out vec4 o; uniform vec4 xtL;
void main(){
  if(vW.y<uClipY)discard;
  vec3 N=normalize(vN); vec3 Vd=normalize(uCam-vW); if(dot(N,Vd)<0.)N=-N;
  float sh=treeSh(vW,N); float ndl=dot(N,uL); float toon=smoothstep(-.1,.38,ndl);
  vec3 am=uAmb*(.62+.38*N.y);
  vec3 col=vCol*(am+uSunC*toon*sh*.88);
  col+=pow(1.-max(dot(N,Vd),0.),3.)*uHor*.2;
  col+=vCol*vEm*(.25+2.4*xtL.x);
  o=vec4(fog(col,vW),1.);
}`;
let fProg = null, fVAO = null, fIB = null, fN = 0, bVAO = null, bIB = null, bN = 0, fInst = null, bInst = null, fCount = 0, bCount = 0, fPrev = null;
const MAXF = 64;   // [AD-13] ambient roster ~59 (≤ ~45 visible at once: day/night rosters are exclusive)
function parseLook(r) {
  const t = String(r.look || '').split(',').map(s => s.trim()), has = k => t.indexOf(k) >= 0;
  let bits = 0, c1 = null, c2 = null, g = 1;
  const fem = has('woman'), old = has('oldman'), kid = has('kid') || has('boy');
  if (fem) bits |= B_.FEMALE | B_.LONG | B_.BUN;
  if (old) bits |= B_.OLD;
  for (const k of t) if (COLS[k]) { if (!c1) c1 = COLS[k]; else if (!c2) c2 = COLS[k]; }
  if (has('apron')) bits |= B_.APRON; if (has('headscarf')) bits |= B_.SCARF; if (has('douli')) bits |= B_.DOULI; if (has('fangjin')) bits |= B_.FANGJIN; if (has('cap')) bits |= B_.CAP;
  if (has('beard')) bits |= B_.BEARD; if (has('cane')) bits |= B_.CANE; if (has('staff')) bits |= B_.STAFF; if (has('sabre')) bits |= B_.SABRE; if (has('kettle')) bits |= B_.KETTLE;
  if (has('spear')) bits |= B_.SPEAR; if (has('umbrella')) bits |= B_.UMBRELLA; if (has('pole')) bits |= B_.POLE; if (has('lantern')) bits |= B_.LANTERN; if (has('suoyi')) bits |= B_.SUOYI | B_.DOULI;
  if (has('headband')) bits |= B_.HEADBAND; if (has('strawhat')) bits |= B_.STRAWBACK; if (has('redsash')) bits |= B_.SASH;
  if (has('stocky') || has('portly')) g = 1.22; if (has('big')) g = 1.3; if (has('thin')) g = .88;
  // role-based robes: elders, the doctor, scholars, the innkeeper, the pawnbroker, the temple keeper, the sect disciple
  if (['elder', 'doctor', 'innkeeper', 'pawn', 'priest', 'sect'].indexOf(r.role) >= 0 || has('scholar')) bits |= B_.LONG;
  if (has('leatherapron')) { bits |= B_.APRON | B_.HAMMER; c1 = [.80, .60, .46]; c2 = [.28, .22, .17]; }
  if (has('sect')) { c1 = COLS.sect; c2 = [.70, .58, .88]; bits |= B_.SASH; }
  if (r.id === 'zhou') bits |= B_.HAMMER;
  if (r.id === 'xu') bits |= B_.CAP;
  if (r.id === 'qin' || r.id === 'trainee1' || r.id === 'trainee2') bits |= B_.HEADBAND * (r.id === 'qin' ? 0 : 1);
  if (r.boat || r.id === 'fisher') bits |= B_.STAFF;
  if (r.id === 'wu') bits |= B_.STRAWBACK;
  if (r.id === 'peddler') bits |= B_.DOULI;
  if (r.anim === 'wash') bits |= B_.SCARF;
  if (kid) { c1 = c1 || [.70, .40, .30]; }
  if (!(bits & (B_.FEMALE)) && !(bits & HATS) && !(bits & B_.DOULI)) bits |= B_.TOPKNOT;
  if (fem && !c2) c2 = [.30, .34, .40];
  c1 = c1 || (fem ? COLS.indigo : COLS.brown); c2 = c2 || (fem ? [.36, .30, .38] : [.22, .20, .18]);
  if (has('white') && has('teal')) { c1 = COLS.white; c2 = COLS.teal; }
  if (has('patched')) { c1 = COLS.patched; c2 = [.36, .32, .26]; }
  return { bits, c1, c2, g, kid };
}
function initFolk() {
  if (!TN.cfg.folk) return;
  try {
    fProg = program(FVS, FFS, 'xtFolk');
    const m = folkMesh(); fN = m.idx.length;
    const mk = (mesh, n, inst) => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      attr(0, buf(mesh.pos), 3, 12, 0); attr(1, buf(mesh.nor), 3, 12, 0); attr(2, buf(mesh.inf), 4, 16, 0);
      if (mesh.idx) { const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW); }
      const ib2 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib2); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
      for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(3 + k); gl.vertexAttribPointer(3 + k, 4, gl.FLOAT, false, 64, k * 16); gl.vertexAttribDivisor(3 + k, 1); }
      gl.bindVertexArray(null); return { vao, ib: ib2 };
    };
    fInst = new Float32Array(MAXF * 16); fPrev = new Float32Array(MAXF * 16);
    const f = mk(m, fN, fInst); fVAO = f.vao; fIB = f.ib;
    // boats (non-indexed triangle list from the shared generator; slot only, part 0)
    const bm = boatMesh('sampan'), bf = boatMesh('ferry');
    const merge = [bm, bf], kinds = [];
    const all = { pos: [], nor: [], inf: [] };
    // two boat meshes in one VBO: the ferry uses the second range
    for (const q of merge) { kinds.push([all.pos.length / 3, q.pos.length / 3]); for (let i = 0; i < q.slot.length; i++) { all.pos.push(q.pos[i * 3], q.pos[i * 3 + 1], q.pos[i * 3 + 2]); all.nor.push(q.nor[i * 3], q.nor[i * 3 + 1], q.nor[i * 3 + 2]); all.inf.push(0, q.slot[i], 0, 0); } }
    BOATK = kinds;
    bInst = new Float32Array(Math.max(2, FOLK_BOATS.length) * 16);
    const b = mk({ pos: new Float32Array(all.pos), nor: new Float32Array(all.nor), inf: new Float32Array(all.inf) }, 0, bInst); bVAO = b.vao; bIB = b.ib;
    // per-NPC state
    for (const r of TN.npcs) {
      const L = parseLook(r), s = NS[r.id] = { bits: L.bits, c1: L.c1, c2: L.c2, g: L.g, yaw: r.yaw, head: 0, faceUntil: -1, routeI: 0, routeT: 0, phase: hs(r.id, 9) * 50, emote: null, emoteT: 0, vis: true, speed: (r.id === 'umbrella' || /umbrella|cane/.test(r.look)) ? .75 : (r.scale || 1) < .8 ? 1.25 : /pole/.test(r.look) ? .9 : 1.05, sit: r.anim === 'sit' || r.anim === 'fish', acc: 0 };
      if (r.anim === 'wash') { const fl = nearestFlight(r.x, r.z); if (fl) { const p = flightPoint(fl, .62); r.x = p[0]; r.z = p[1]; r.yaw = Math.atan2(fl.nx, fl.nz); s.yaw = r.yaw; r.y = p[2]; s.pinnedY = true; } }
      if (r.anim === 'fish') { r.y = .3; s.pinnedY = true; }
      if (r.boat) { s.pinnedY = true; }
      if (!s.pinnedY) r.y = resolveY(r.x, r.z, r.id === 'yunshang' ? 11 : undefined);
      if (r.walker && r.route && r.route.length > 1) { s.routeI = 0; s.routeT = 0; }
    }
    // [AD-13] every non-moored boat with a route is a mover (poled by the ambient NPC whose `boat` names it)
    MOVERS.length = 0;
    for (const bd of TD.boats || []) {
      if (bd.moored || !bd.route || bd.route.length < 2) continue;
      const M2 = { id: bd.id, route: bd.route, cum: [0], len: 0, d: 0, poler: null };
      for (let i = 1; i < bd.route.length; i++) M2.cum.push(M2.cum[i - 1] + hyp(bd.route[i][0] - bd.route[i - 1][0], bd.route[i][1] - bd.route[i - 1][1]));
      M2.len = M2.cum[M2.cum.length - 1]; M2.d = (+bd.phase || 0) * M2.len;
      for (const r of TN.npcs) if (r.boat === bd.id) M2.poler = r;
      if (M2.len > 0) MOVERS.push(M2);
    }
    TN.stats.folk = TN.npcs.length;
    XX.lateTick.push(folkTick);
    XX.draw.push(folkDraw);
  } catch (e) { XX.logErr('town:folk', e); fProg = null; }
}
let BOATK = null;
// [XX route] the folk figure kit, shared with the route figure batch (47-route-build.js; docs/modules/route.md §4.1).
// Read-only: the town keeps its own program and instances; the route lane builds its own extended copy.
TN.folkKit = { mesh: folkMesh, VS: FVS, FS: FFS, parseLook, ANIM, bits: B_, COLS, HATS };
// sampans first (one instanced draw), the ferry last (a second draw)
const FOLK_BOATS = (TD && TD.boats ? TD.boats.filter(b => !b.moored && b.kind !== 'ferry').map(b => b.id) : ['mover']).concat(['b3']);
const MOVERS = [];
function byBoatData(id) { return (TD.boats || []).find(b => b.id === id) || null; }
function nearestFlight(x, z) { let best = null, bd = 1e9; for (const f of FLIGHTS) { const d = hyp(f.cx - x, f.cz - z); if (d < bd) { bd = d; best = f; } } return bd < 12 ? best : null; }
function flightPoint(f, q) {   // q 0 top .. 1 bottom along the flight; returns [x,z,y]
  const Xw = [Math.cos(f.yaw), -Math.sin(f.yaw)], sx = Math.sign(f.nx * Xw[0] + f.nz * Xw[1]) || 1, zz = 4 * q, fw = [Math.sin(f.yaw), Math.cos(f.yaw)];
  const x = f.x + fw[0] * zz + Xw[0] * sx * .66, z = f.z + fw[1] * zz + Xw[1] * sx * .66;
  const n = 8, j = Math.min(Math.floor((1 - q) * n), n - 1), y = -1.2 + 2.85 / (n + 1) * (j + 1);
  return [x, z, y];
}
function routePos(route, d, out) {
  let tot = 0; const n = route.length;
  for (let i = 0; i < n; i++) { const a = route[i], b = route[(i + 1) % n]; tot += hyp(b[0] - a[0], b[1] - a[1]); }
  d = ((d % tot) + tot) % tot;
  for (let i = 0; i < n; i++) { const a = route[i], b = route[(i + 1) % n], l = hyp(b[0] - a[0], b[1] - a[1]); if (d <= l || i === n - 1) { const t = l > 0 ? d / l : 0; out[0] = lerp(a[0], b[0], t); out[1] = lerp(a[1], b[1], t); out[2] = Math.atan2(b[0] - a[0], b[1] - a[1]); return out; } d -= l; }
  return out;
}
const RP = [0, 0, 0];
let walkAcc = 0;
function isNight() { const t = (typeof S !== 'undefined' && S && isFinite(S.tod)) ? S.tod : 12; return t >= 19.5 || t < 5.5; }
function folkTick(dt) {
  if (!TN.ready || !fProg || !TN.cfg.enabled || !TN.cfg.folk) return;
  dt = Math.min(dt || 0, .1); CLK += dt;
  const night = isNight(), P0 = S.player;
  // moving boat + poler
  for (const MV of MOVERS) {
    MV.d = (MV.d + dt * TN.cfg.boatSpeed) % MV.len;
    let i = 0; while (i < MV.cum.length - 2 && MV.cum[i + 1] < MV.d) i++;
    const a = MV.route[i], b = MV.route[i + 1], l = MV.cum[i + 1] - MV.cum[i], t = l > 0 ? (MV.d - MV.cum[i]) / l : 0;
    const mb = byBoat[MV.id]; if (mb) { const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]); mb.x = lerp(a[0], b[0], t); mb.z = lerp(a[1], b[1], t); mb.yaw = mb.yaw + clamp(XX.angDiff ? XX.angDiff(yaw, mb.yaw) : yaw - mb.yaw, -dt * 1.6, dt * 1.6); }
    const pr = MV.poler; if (pr && mb && NS[pr.id]) { pr.x = mb.x - Math.sin(mb.yaw) * 2.0; pr.z = mb.z - Math.cos(mb.yaw) * 2.0; pr.y = .26; pr.yaw = mb.yaw + .4; NS[pr.id].yaw = pr.yaw; }
  }
  if (FERRY.on) {
    const b = byBoat.b3; FERRY.t += dt; const q = clamp(FERRY.t / FERRY.dur, 0, 1);
    if (b && FERRY.from) { const f = FERRY.from, yaw = f[2]; b.x = f[0] + Math.sin(yaw) * 6 * q * q; b.z = f[1] + Math.cos(yaw) * 6 * q * q; }
    if (q >= 1) { FERRY.on = false; if (b && FERRY.to) { b.x = FERRY.to[0]; b.z = FERRY.to[1]; b.yaw = FERRY.to[2]; } const cb = FERRY.cb; FERRY.cb = null; if (cb) cb(); }
  }
  // walkers at 30 Hz
  walkAcc += dt; const step = walkAcc >= 1 / 30 ? walkAcc : 0; if (step) walkAcc = 0;
  for (const r of TN.npcs) {
    const s = NS[r.id]; if (!s) continue;
    s.vis = !r.hidden && !(r.day && night) && !(r.night && !night);
    if (s.emote) { s.emoteT += dt; if (s.emoteT > 1.8) s.emote = null; }
    if (step && r.walker && r.route && s.vis && !s.pinned) {
      const talking = s.faceUntil > CLK;
      if (!talking) {
        s.routeT += step * s.speed; routePos(r.route, s.routeT, RP); r.x = RP[0]; r.z = RP[1]; s.yaw = s.yaw + clamp(XX.angDiff(RP[2], s.yaw), -step * 4, step * 4); r.yaw = s.yaw;
        // [AD-13] ground only for walkers near the camera (the roster doubled); a far walker re-grounds from above when it comes back
        const cp = S.cam.pos, dx = r.x - cp[0], dz = r.z - cp[2];
        s.gk = ((s.gk | 0) + 1) % 3;   // ground at 10 Hz per walker (staggered by the walker's phase), every step when it was far
        if (dx * dx + dz * dz < 100 * 100 && (s.yFar || s.gk === (s.phase | 0) % 3)) {
          const y0 = r.y; let y = resolveY(r.x, r.z, s.yFar ? undefined : Math.max(y0, TY) + .6);
          if (!s.yFar && y < y0 - .8) { const y2 = resolveY(r.x, r.z, y0 + 1.5); if (y2 > y + .5 && y2 < y0 + 1.2) y = y2; }   // never drop off a bridge deck
          r.y = y; s.yFar = false;
        } else if (dx * dx + dz * dz >= 100 * 100) s.yFar = true;
      }
    }
    // head / body turn: requested face() or the player within 5 m (standing NPCs)
    let tx = null, tz = null;
    if (s.faceUntil > CLK) { tx = s.faceX; tz = s.faceZ; }
    else if (P0 && !r.walker && !s.sit && r.anim !== 'wash' && r.anim !== 'pole' && hyp(P0.x - r.x, P0.z - r.z) < 5) { tx = P0.x; tz = P0.z; }
    let want = 0;
    if (tx !== null) {
      const a = Math.atan2(tx - r.x, tz - r.z), d = XX.angDiff(a, s.yaw);
      if (Math.abs(d) > 1.05 && s.faceUntil > CLK) { s.yaw += clamp(d, -dt * 3, dt * 3); }
      want = clamp(XX.angDiff(a, s.yaw), -1.0, 1.0);
    } else if (!r.walker && !s.pinned && Math.abs(XX.angDiff(r.yaw, s.yaw)) > .01) s.yaw += clamp(XX.angDiff(r.yaw, s.yaw), -dt * 1.5, dt * 1.5);
    s.head = lerp(s.head, want, 1 - Math.exp(-dt * 6));
  }
}
function animId(r, s) {
  if (s.emote) return ANIM[s.emote === 'nod' ? 'nod' : s.emote] !== undefined ? ANIM[s.emote] : ANIM.nod;
  if (r.walker && !(s.faceUntil > CLK)) return ANIM.walk;
  const a = ANIM[r.anim]; return a === undefined ? 0 : a;
}
function qTierT() { try { return qName === 'low' ? 0 : qName === 'med' ? 1 : 2; } catch (e) { return 1; } }
function folkDraw(refl) {
  if (!TN.ready || !fProg || !TN.cfg.enabled || !TN.cfg.folk) return;
  if (refl && qTierT() < 2) return;
  const cam = S.cam.pos, fd = qTierT() === 0 ? TN.cfg.folkDistLow : TN.cfg.folkDist;
  let n = 0;
  if (!refl) {
    for (const r of TN.npcs) {
      const s = NS[r.id]; if (!s || !s.vis || n >= MAXF) continue;
      const sc = r.scale || 1, dx = r.x - cam[0], dz = r.z - cam[2]; if (dx * dx + dz * dz > fd * fd) continue;
      if (!XX.sphereVisible(r.x, r.y + .9 * sc, r.z, 1.4 * sc)) continue;
      const o = n * 16, a = animId(r, s);
      fInst[o] = r.x; fInst[o + 1] = r.y; fInst[o + 2] = r.z; fInst[o + 3] = s.yaw;
      fInst[o + 4] = sc; fInst[o + 5] = a; fInst[o + 6] = s.emote ? -s.emoteT : s.phase; fInst[o + 7] = s.head;
      fInst[o + 8] = s.c1[0]; fInst[o + 9] = s.c1[1]; fInst[o + 10] = s.c1[2]; fInst[o + 11] = s.bits;
      fInst[o + 12] = s.c2[0]; fInst[o + 13] = s.c2[1]; fInst[o + 14] = s.c2[2]; fInst[o + 15] = s.g;
      n++;
    }
    fCount = n;
    // boats: mover + ferry
    let m = 0; bCount = 0;
    for (const id of FOLK_BOATS) {
      const b = byBoat[id]; if (!b) continue; const dx = b.x - cam[0], dz = b.z - cam[2]; if (dx * dx + dz * dz > 250 * 250 || !XX.sphereVisible(b.x, .3, b.z, 3.5)) continue;
      const o = m * 16; bInst[o] = b.x; bInst[o + 1] = 0; bInst[o + 2] = b.z; bInst[o + 3] = b.yaw; bInst[o + 4] = 1; bInst[o + 5] = 99; bInst[o + 6] = hs(id, 3) * 6; bInst[o + 7] = id === 'b3' ? 1 : 0;
      for (let k = 8; k < 16; k++) bInst[o + k] = 0; bInst[o + 11] = 0; bInst[o + 15] = 1; m++;
    }
    bCount = m;
  }
  if (!refl) townChunksTick();
  if (!fCount && !bCount) return;
  gl.useProgram(fProg); setCommon(fProg);
  gl.uniform4f(fProg.u('xtL'), TN.lamp(), 0, 0, 0);
  if (fCount) {
    gl.bindVertexArray(fVAO);
    if (!refl) { gl.bindBuffer(gl.ARRAY_BUFFER, fIB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, fInst, 0, fCount * 16); }
    gl.drawElementsInstanced(gl.TRIANGLES, fN, gl.UNSIGNED_SHORT, 0, fCount);
  }
  if (bCount && BOATK) {
    gl.bindVertexArray(bVAO); gl.bindBuffer(gl.ARRAY_BUFFER, bIB);
    if (!refl) gl.bufferSubData(gl.ARRAY_BUFFER, 0, bInst, 0, bCount * 16);
    // all instances draw the sampan range; the ferry flag (iB.w) is not used for geometry — draw ferry separately when present
    // [AD-13] instances are ordered sampans first, the ferry last: one instanced draw per hull kind
    let i0 = 0;
    while (i0 < bCount) {
      const fer = bInst[i0 * 16 + 7] > .5; let i1 = i0 + 1; while (i1 < bCount && (bInst[i1 * 16 + 7] > .5) === fer) i1++;
      const kr = BOATK[fer ? 1 : 0];
      for (let k = 0; k < 4; k++) gl.vertexAttribPointer(3 + k, 4, gl.FLOAT, false, 64, i0 * 64 + k * 16);
      gl.drawArraysInstanced(gl.TRIANGLES, kr[0], kr[1], i1 - i0);
      i0 = i1;
    }
    for (let k = 0; k < 4; k++) gl.vertexAttribPointer(3 + k, 4, gl.FLOAT, false, 64, k * 16);
  }
  if (!refl) TN.stats.folkDrawn = fCount;
}
// visibility of the quest crate chunk (lane C: prop.off / prop.glint) + town chunk draw count for stats
function townChunksTick() {
  const ch = TN.chunks; if (!ch) return;
  const cr = byProp.crate, cam = S.cam.pos; let drawn = 0;
  for (const c of ch) {
    if (c.name === 'town:crate') c.hidden = !!(cr && cr.off && !cr.glint);
    if (!c.hidden && hyp(c.x - cam[0], c.z - cam[2]) - c.r <= (c.farLow && qTierT() === 0 ? c.farLow : c.far) * ((XX.arch.cfg && XX.arch.cfg.drawDist) || 1) && XX.sphereVisible(c.x, c.y, c.z, c.r)) drawn++;
  }
  TN.stats.drawn = drawn;
}
folkDraw.label = 'town:folk';
folkTick.label = 'town:folkTick';

// ====================================================================================================
// 6. river mist cards + pickup glints: one instanced draw in drawFxLate (program xtFx, manual soft depth test)
// ====================================================================================================
const XVS = `layout(location=0) in vec2 aQ; layout(location=1) in vec4 iP; layout(location=2) in vec4 iK;
out vec2 vQ; out vec4 vK; out vec3 vW; out float vDepth;
void main(){
  vec3 c=iP.xyz; vec3 tc=uCam-c; tc.y=0.; tc=normalize(tc+vec3(1e-4,0.,0.));
  vec3 rt=vec3(tc.z,0.,-tc.x);
  float glint=step(.5,iK.z);
  vec3 up=glint>.5?normalize(cross(normalize(uCam-c),rt)):vec3(0.,1.,0.);
  if(glint>.5){ rt=normalize(cross(vec3(0.,1.,0.),normalize(uCam-c))); up=cross(normalize(uCam-c),rt); }
  vec3 w=c+rt*aQ.x*iP.w+up*aQ.y*iK.x;
  if(glint<.5) w.x+=sin(uTime*.05+iK.w)*2.;
  vec4 cp=uVP*vec4(w,1.); vQ=aQ; vK=iK; vW=w; vDepth=cp.z/cp.w*.5+.5;
  gl_Position=iK.y>.003&&cp.w>.1?cp:vec4(2.,2.,2.,1.);
}`;
const XFS = `in vec2 vQ; in vec4 vK; in vec3 vW; in float vDepth; out vec4 o; uniform highp sampler2D uSceneD;
float lz(float z){float n=.08,f=5000.;return 2.*n*f/(f+n-(z*2.-1.)*(f-n));}
void main(){
  float sd=texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r; float ls=lz(sd), lf=lz(vDepth);
  if(vK.z<.5){
    float soft=clamp((ls-lf)/2.5,0.,1.);
    float e=1.-smoothstep(.35,1.,abs(vQ.x)); float v=vQ.y*.5+.5; float vy=smoothstep(0.,.35,v)*(1.-smoothstep(.45,1.,v));
    float n=vnoise(vec2(vW.x*.09+uTime*.03+vK.w,vW.y*.25-uTime*.015))*.65+vnoise(vec2(vW.z*.21-uTime*.05,vW.y*.5+vK.w))*.35;
    float dc=distance(uCam,vW); float near=smoothstep(4.,14.,dc);
    float a=vK.y*e*vy*(.45+.75*n)*soft*near;
    vec3 col=mix(uHor,vec3(.92,.94,.96),.35)*(1.-.72*uNight)+uSunC*.06;
    col=fog(col,vW);
    o=vec4(col*a,a);
  }else{
    float vis=clamp((ls-lf)/.3+1.,0.,1.);
    float d=length(vQ); if(d>1.)discard;
    float tw=.65+.35*sin(uTime*5.+vK.w*7.);
    float star=max(1.-abs(vQ.x)*9.,0.)*max(1.-abs(vQ.y)*1.15,0.)+max(1.-abs(vQ.y)*9.,0.)*max(1.-abs(vQ.x)*1.15,0.);
    float a=(pow(1.-d,3.)*.9+star*.8)*tw*vK.y*vis;
    o=vec4(vec3(1.,.82,.42)*a,0.);
  }
}`;
let xProg = null, xVAO = null, xIB = null, xInst = null, xN = 0, MIST = [];
const MAXX = 24;
function initFx() {
  try {
    xProg = program(XVS, XFS, 'xtFx');
    xVAO = gl.createVertexArray(); gl.bindVertexArray(xVAO);
    attr(0, buf(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])), 2, 8, 0);
    xIB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, xIB); gl.bufferData(gl.ARRAY_BUFFER, MAXX * 32, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 2; k++) { gl.enableVertexAttribArray(1 + k); gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, 32, k * 16); gl.vertexAttribDivisor(1 + k, 1); }
    gl.bindVertexArray(null);
    xInst = new Float32Array(MAXX * 8);
    // mist cards: along the canals (every ~28 m) and over the harbour
    for (const c of TD.canals || []) { const pts = resample(c.pts.map(p => [p[0], p[1]]), 20); for (let i = 1; i < pts.length; i += 1) if (MIST.length < 16) MIST.push([pts[i][0], pts[i][1], 9 + hs(c.id, i) * 5]); }
    const hb = (TD.basins || []).find(b => b.id === 'harbour'); if (hb) for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + .4; MIST.push([hb.x + Math.cos(a) * hb.r * .45, hb.z + Math.sin(a) * hb.r * .45, 16]); }
    MIST = MIST.filter(m => TD.isTown(m[0], m[1]) || hyp(m[0] - (hb ? hb.x : 0), m[1] - (hb ? hb.z : 0)) < (hb ? hb.r + 5 : 0))
      .slice(0, 19);
    XX.drawFxLate.push(fxDraw);
  } catch (e) { XX.logErr('town:fx', e); xProg = null; }
}
function mistDensity() {
  const t = (typeof S !== 'undefined' && isFinite(S.tod)) ? S.tod : 12;
  let k = .07 + .36 * Math.exp(-Math.pow((t - 6.4) / 1.6, 2)) + .14 * Math.exp(-Math.pow((t - 19) / 1.6, 2));   // [XX town] dawn mist reads (AD-14)
  try { if (XX.atmo && XX.atmo.current === 'mist') k += .14; } catch (e) { }
  return k;
}
function fxDraw() {
  if (!TN.ready || !xProg || !TN.cfg.enabled) return;
  const cam = S.cam.pos; let n = 0;
  if (TN.cfg.mist && qTierT() >= 1) {
    const a = mistDensity();
    for (const m of MIST) {
      if (n >= MAXX) break; const dx = m[0] - cam[0], dz = m[1] - cam[2]; if (dx * dx + dz * dz > 220 * 220 || !XX.sphereVisible(m[0], 2, m[1], m[2])) continue;
      const o = n * 8; xInst[o] = m[0]; xInst[o + 1] = 2.2; xInst[o + 2] = m[1]; xInst[o + 3] = m[2]; xInst[o + 4] = 2.6; xInst[o + 5] = a; xInst[o + 6] = 0; xInst[o + 7] = m[0] * .37; n++;
    }
  }
  if (TN.cfg.glints) for (const p of TN.props) {
    if (n >= MAXX) break; if (!p.glint) continue; const dx = p.x - cam[0], dz = p.z - cam[2]; if (dx * dx + dz * dz > 45 * 45) continue;
    const o = n * 8; xInst[o] = p.x; xInst[o + 1] = p.y + .75; xInst[o + 2] = p.z; xInst[o + 3] = .45; xInst[o + 4] = .45; xInst[o + 5] = 1; xInst[o + 6] = 1; xInst[o + 7] = hs(p.id, 2) * 10; n++;
  }
  xN = n; if (!n) return;
  gl.useProgram(xProg); setCommon(xProg);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  gl.bindVertexArray(xVAO); gl.bindBuffer(gl.ARRAY_BUFFER, xIB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, xInst, 0, n * 8);
  gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
}
fxDraw.label = 'town:fx';

// ====================================================================================================
// 9. boot
// ====================================================================================================
XX.onReady(function townInit() {
  try {
    if (BUILT) XX.groundFns.push(townGround);
    for (const s of TN.sites) { s.y = resolveY(s.x, s.z); s.door[1] = resolveY(s.door[0], s.door[2]); }
    for (const p of TN.props) p.y = resolveY(p.x, p.z);
    initFolk();
    initFx();
    TN.ready = true;
    XX.emit('townReady', TN);
  } catch (e) { XX.logErr('town:init', e); }
}, 'town:init');
