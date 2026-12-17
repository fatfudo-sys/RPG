// 47-route-build.js — 登仙之路, lane B (build): the 千級天梯 (1000 real treads, balustrades, lanterns, landing steles,
// formation barriers), the new 山門 surroundings, the 選拔 plaza props, the camp and the 青冥林 dressing (landmarks,
// undergrowth, fireflies, god rays, mushroom rings), the shared route figure batch (XX.route.fig) and the B <-> L API.
// Binding spec: docs/modules/route.md §3, §4.1, §5.1-5.2, §6.3, §9, §10 (B <-> L contract).
//
// · Static geometry = arch builder (XX.arch.addBuilder): meshed once into arch's buffer, chunked per ≈ 60 m of stairway
//   (core: treads / stringers / paving / steles, far 3000 m · detail: balustrades + lanterns, 160 m (110 m at low) ·
//   far LOD: rail silhouettes + lantern housings, drawn only while the detail chunk is not), colliders in XX.colliders,
//   walkable surfaces as arch ground prims (stepped gRamp per flight: tread k top = 8 + .142·k exactly).
// · Dynamic: one instanced additive FX pass (barrier curtains + ropes, talisman glows, stele bands, light pillars, ring
//   glow, god rays, fireflies, mushroom glow) + one multiply pass (figure blob shadows), one opaque marker pass (carved
//   text / numbers / medallions from a canvas atlas), one undergrowth draw, the figure batch (outline + body).
// · B never decides gameplay state: barriers start CLOSED, figures idle, until lane L calls the API.

const XX = window.XX;
if (!XX) return;
const RW = XX.route && XX.route.world;
const PI = Math.PI, TAU = PI * 2, hyp = Math.hypot;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const H = (x, z) => { try { return hAt(x, z); } catch (e) { return 0; } };
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
function hs(s, k) { let h = 2166136261 ^ ((k || 0) * 374761393); s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return (h >>> 0) / 4294967296; }
function qTier() { try { const t = qName === 'low' ? 0 : qName === 'med' ? 1 : 2; return (AQ.on && AQ.lvl >= 3) ? 0 : t; } catch (e) { return 1; } }

XX.route = XX.route || {};
const BLD = XX.route.build = Object.assign(XX.route.build || {}, {
  ready: false,
  lights: [],          // stair lanterns: references into XX.arch.lights (read-only)
  crowd: {},           // ambient figure ids B adds: plaza disciples / candidates, camp candidates, gate guardians
  cfg: { enabled: true, figs: true, figDist: 90, figDistLow: 60, figMax: 24, figRig: 'v2', under: true, underDist: 70, underDistLow: 40, underMax: 3500,
    fireflies: true, godRays: true, markers: true, fx: true, markerDist: 60 },
  stats: { tris: 0, chunks: 0, colliders: 0, lights: 0, pools: 0, buildMs: 0, under: 0, underDrawn: 0, figs: 0, figDrawn: 0, fx: 0, markers: 0 }
});
if (!RW || !RW.stair) { XX.logErr('route:build', new Error('XX.route.world missing — route build skipped')); return; }
const ST = RW.stair, W = XX.world;
const LAND = ST.landings || [];
const LANDBY = {}; for (const l of LAND) LANDBY[l.id] = l;
const RISE = ST.rise || .142, FOOT_Y = ST.FOOT_Y || 8, SW = ST.w || 7;

// ====================================================================================================
// 1. barriers (state + colliders exist from load: closed by default; L opens them)
// ====================================================================================================
const BAR = {};
const BAR_LIST = [];
for (const L of LAND) {
  if (!L.barrier) continue;
  const a = L.barrier.a, b = L.barrier.b, dx = b[0] - a[0], dz = b[1] - a[1], l = hyp(dx, dz) || 1, k = +L.id.slice(1);
  const gate = L.id === 'L10', h = gate ? 7.2 : 2.6;
  const hue = gate ? [1.0, .78, .32] : [lerp(.35, 1.0, sst(1, 9, k)), lerp(1.0, .82, sst(1, 9, k)), lerp(.78, .38, sst(1, 9, k))];
  // (W-1) the collider runs 2.4 m past each post into the rock / over the drop and stands 6 m high, so neither a walk along the
  // bilinear bank beside the posts nor a double jump at the ends gets round a closed barrier
  const col = { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, hw: l / 2 + (gate ? .6 : 2.4), hd: .32, yaw: Math.atan2(-dz, dx), bot: L.barrier.y - 1.2, top: L.barrier.y + (gate ? 8 : 6), off: false, routeBarrier: L.id };
  const rec = { id: L.id, a, b, y: L.barrier.y, len: l, dx: dx / l, dz: dz / l, h, hue, gate, open: false, t: 0, anim: 0, col, seed: hs(L.id, 3) * 10 };
  BAR[L.id] = rec; BAR_LIST.push(rec);
  try { XX.colliders.push(col); } catch (e) { XX.logErr('route:barrierCol', e); }
}
function setBarrier(id, open, instant) {
  const b = BAR[id]; if (!b) return false;
  open = !!open;
  const changed = b.open !== open;
  if (!changed && !instant) return true;
  b.open = open; b.col.off = open;
  if (instant) { b.t = open ? 1 : 0; b.anim = 0; }
  else { b.anim = open ? 1 : -1; if (open) { try { fxBarrierBreak(id); } catch (e) { XX.logErr('route:barrierFx', e); } } }
  if (changed) XX.emit('barrierChanged', id, open);
  return true;
}
BLD.setBarrier = setBarrier;
BLD.barrierOpen = id => !!(BAR[id] && BAR[id].open);
BLD.barriers = BAR;

// ====================================================================================================
// 2. text atlas for carved markers (stele inscriptions, riser numbers, floor medallions) — own canvas, own pass
// ====================================================================================================
const CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
function cnNum(n) {   // 1..999
  const h = Math.floor(n / 100), t = Math.floor(n / 10) % 10, o = n % 10; let s = '';
  if (h) s += CN[h] + '百';
  if (t) s += (t === 1 && !h ? '' : CN[t]) + '十'; else if (h && o) s += '零';
  if (o) s += CN[o];
  return s;
}
BLD.cnNum = cnNum;
const ATL = { W: 1024, H: 1024, cell: 64, items: [], x: 0, y: 0, rowH: 0, tex: null };
// text item: vertical (v) column or horizontal row of glyphs; kind 'cloud' = 雲紋 medallion, 'claw' = claw marks
function atlasItem(text, o) {
  o = o || {};
  const key = text + '|' + (o.v ? 'v' : 'h') + '|' + (o.kind || '');
  for (const it of ATL.items) if (it.key === key) return it;
  const n = Math.max(1, text.length), c = ATL.cell;
  let w = o.kind ? c * 2 : (o.v ? c : c * n), h = o.kind ? c * 2 : (o.v ? c * n : c);
  if (ATL.x + w > ATL.W) { ATL.x = 0; ATL.y += ATL.rowH; ATL.rowH = 0; }
  if (ATL.y + h > ATL.H) return null;
  const it = { key, text, v: !!o.v, kind: o.kind || '', x: ATL.x, y: ATL.y, w, h, u0: ATL.x / ATL.W, v0: ATL.y / ATL.H, u1: (ATL.x + w) / ATL.W, v1: (ATL.y + h) / ATL.H };
  ATL.x += w; ATL.rowH = Math.max(ATL.rowH, h);
  ATL.items.push(it);
  return it;
}
function paintAtlas() {
  const cv = document.createElement('canvas'); cv.width = ATL.W; cv.height = ATL.H; const g = cv.getContext('2d');
  g.clearRect(0, 0, ATL.W, ATL.H);
  const font = fs => '900 ' + fs + 'px "Noto Serif TC","Noto Serif CJK TC","Songti TC","PMingLiU",serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  const c = ATL.cell;
  for (const it of ATL.items) {
    g.save();
    if (it.kind === 'cloud') {   // 雲紋 medallion: ring + four scroll clouds + centre boss
      const cx = it.x + it.w / 2, cy = it.y + it.h / 2, R = it.w / 2 - 3;
      g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke();
      g.lineWidth = 2.5; g.beginPath(); g.arc(cx, cy, R - 7, 0, TAU); g.stroke();
      for (let k = 0; k < 4; k++) {
        const a = k * PI / 2 + PI / 4, px = cx + Math.cos(a) * R * .52, py = cy + Math.sin(a) * R * .52;
        g.lineWidth = 3.2; g.beginPath(); for (let t = 0; t < 1; t += .02) { const r = R * .3 * (1 - t), q = a + t * 9; const xx = px + Math.cos(q) * r, yy = py + Math.sin(q) * r; t ? g.lineTo(xx, yy) : g.moveTo(xx, yy); } g.stroke();
      }
      g.beginPath(); g.arc(cx, cy, R * .16, 0, TAU); g.fill();
    } else if (it.kind === 'claw') {
      g.lineWidth = 5; g.lineCap = 'round';
      for (let k = 0; k < 4; k++) { const x0 = it.x + 22 + k * 24; g.beginPath(); g.moveTo(x0, it.y + 14); g.quadraticCurveTo(x0 + 10, it.y + 60, x0 - 4, it.y + it.h - 12); g.stroke(); }
    } else if (it.v) {
      const fs = c * .86;
      g.font = font(fs);
      for (let k = 0; k < it.text.length; k++) g.fillText(it.text[k], it.x + c / 2, it.y + c * (k + .5) + 2);
    } else {
      const fs = c * .86;
      g.font = font(fs);
      for (let k = 0; k < it.text.length; k++) g.fillText(it.text[k], it.x + c * (k + .5), it.y + c / 2 + 2);
    }
    g.restore();
  }
  return cv;
}
// marker instances (world quads): centre, half axes U (text x) and V (text up), atlas rect, colour, mode
const MK = [];
function marker(it, x, y, z, ux, uy, uz, vx, vy, vz, col, far) {
  if (!it) return;
  MK.push({ x, y, z, ux, uy, uz, vx, vy, vz, u0: it.u0, v0: it.v0, u1: it.u1, v1: it.v1, c: col || [.16, .15, .14], far: far || BLD.cfg.markerDist });
}
// a text item on a vertical face facing yaw (forward = (sin yaw, cos yaw)); w x h metres
function markerFace(it, x, y, z, yaw, w, h, col, far) {
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);   // the face's local +X: a viewer looking at the face has it on the right
  marker(it, x, y, z, rx * w / 2, 0, rz * w / 2, 0, h / 2, 0, col, far);
}
function markerFloor(it, x, y, z, yaw, w, h, col, far) {   // lying flat; text "up" points along forward
  const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  marker(it, x, y, z, -rx * w / 2, 0, -rz * w / 2, fx * h / 2, 0, fz * h / 2, col, far);
}

// ====================================================================================================
// 3. stairway layout (from W.route.stair + the world's rect pads)
// ====================================================================================================
const ND = (function () {
  const Ly = W._int && W._int.stairLay;
  if (Ly && Ly.nodes) return Ly.nodes.map(n => ({ x: n.x, y: n.y, z: n.z, step: n.step, kind: n.kind, id: n.id, s: n.s }));
  let s = 0; const P = ST.nodes || [];
  return P.map((p, i) => { if (i) s += hyp(p[0] - P[i - 1][0], p[2] - P[i - 1][2]); return { x: p[0], y: p[1], z: p[2], step: Math.round((p[1] - FOOT_Y) / RISE), kind: '', id: null, s }; });
})();
const RPAD = {}; for (const p of (W.pads || [])) if (p.rect) RPAD[p.id] = p;
function rectD(p, x, z) { const r = p.rect, dx = x - p.x, dz = z - p.z, a = Math.abs(dx * r.ux + dz * r.uz) - r.hl, b = Math.abs(dx * r.uz - dz * r.ux) - r.hw; return a > 0 || b > 0 ? hyp(Math.max(a, 0), Math.max(b, 0)) : Math.max(a, b); }
const CPADS = ['padL2', 'padL9', 'padt2', 'padt3'].map(id => RPAD[id]).filter(Boolean);
const FC = RW.forecourt || { x: 0, y: 150, z: -56, r: 10 }, FOOT = RW.foot || { x: -42, y: 8, z: -166, r: 7 };
const SEGS = [];
for (let i = 0; i < ND.length - 1; i++) {
  const a = ND[i], b = ND[i + 1], L = hyp(b.x - a.x, b.z - a.z); if (L < .01) continue;
  const dx = (b.x - a.x) / L, dz = (b.z - a.z) / L, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
  let px = -dz, pz = dx; if (pz > 0) { px = -px; pz = -pz; }         // p: the OUTER side (toward the rift / the town)
  const flight = b.step > a.step, pad = CPADS.find(p => rectD(p, mx, mz) < -.2) || null;
  const zone = pad ? 'pad' : (a.id === 'foot' && b.id === 'foot') ? 'foot' : (hyp(mx - FC.x, mz - FC.z) < FC.r) ? 'fc' : flight ? 'flight' : 'land';
  SEGS.push({ i, a, b, L, dx, dz, px, pz, flight, n: b.step - a.step, zone, pad, land: !flight && zone === 'land' ? (b.id || a.id) : null });
}
// legs: maximal runs of flight / land segments; each leg split into pieces of ≤ ~48 m (one chunk set per piece)
const PIECES = [];
{
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    let len = 0; for (const s of cur) len += s.L;
    const nP = Math.max(1, Math.round(len / 84)); let acc = 0, part = [], k = 1;
    for (const s of cur) { part.push(s); acc += s.L; if (acc >= len * k / nP - 4 && k < nP) { PIECES.push(part); part = []; k++; } }
    if (part.length) PIECES.push(part);
    cur = [];
  };
  for (const s of SEGS) { if (s.zone === 'flight' || s.zone === 'land') cur.push(s); else flush(); }
  flush();
}
function segPointAt(sg, t, side, off, yAdd) { return [sg.a.x + (sg.b.x - sg.a.x) * t + sg.px * side * off, sg.a.y + (sg.b.y - sg.a.y) * t + (yAdd || 0), sg.a.z + (sg.b.z - sg.a.z) * t + sg.pz * side * off]; }
function distToLegs(x, z) {   // distance to the stair centreline outside the pads / forecourt / foot
  let d = 1e9;
  for (const s of SEGS) {
    if (s.zone !== 'flight' && s.zone !== 'land') continue;
    const ax = s.a.x, az = s.a.z, ex = s.b.x - ax, ez = s.b.z - az, l2 = ex * ex + ez * ez || 1;
    let t = ((x - ax) * ex + (z - az) * ez) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const e = hyp(x - ax - ex * t, z - az - ez * t); if (e < d) d = e;
  }
  return d;
}
BLD.layout = { segs: SEGS, pieces: PIECES, nodes: ND };

// ====================================================================================================
// 4. static build (arch builder): stairway, landings, barriers' posts, steles, lanterns
// ====================================================================================================
const COL = {
  tread: [.60, .59, .56], treadWorn: [.53, .52, .50], wall: [.46, .47, .45], coping: [.70, .69, .65], rail: [.72, .71, .67], panel: [.66, .65, .61],
  pave: [.56, .56, .53], paveDk: [.45, .46, .44], jade: [.42, .66, .56], jadeDk: [.24, .42, .36], talisman: [.95, .82, .42], timber: [.30, .20, .13],
  timberLt: [.46, .33, .21], straw: [.64, .55, .34], canvas: [.80, .74, .62], red: [.62, .13, .09], earth: [.33, .26, .19], bark: [.27, .21, .16], moss: [.30, .40, .22],
  bone: [.84, .80, .70], rock: [.42, .43, .40], gold: [.84, .64, .26]
};
let K = null;   // arch kit while building
function P3(sg, s, l, y) { return [sg.a.x + sg.dx * s + sg.px * l, y, sg.a.z + sg.dz * s + sg.pz * l]; }
function buildTreads(sg) {
  const n = sg.n, run = sg.L / n, hw = SW / 2, M = K.M;
  for (let j = 0; j < n; j++) {
    const yt = sg.a.y + RISE * (j + 1), yb = yt - RISE - .04, s0 = j * run, s1 = (j + 1) * run, uo = (j * .53) % 1.6;
    K.style(COL.tread, M.STONE, .045, 2);
    K.face(P3(sg, s0, -hw, yb), P3(sg, s0, hw, yb), P3(sg, s0, hw, yt - .035), P3(sg, s0, -hw, yt - .035), uo, 0, uo + SW, RISE, .5, .88);   // riser
    K.face(P3(sg, s0, -hw, yt - .035), P3(sg, s0, hw, yt - .035), P3(sg, s0 + .035, hw, yt), P3(sg, s0 + .035, -hw, yt), uo, 0, uo + SW, .05, .9, 1);   // bevel
    const strip = (l0, l1, worn) => { if (worn) K.col(COL.treadWorn, .03); K.face(P3(sg, s0 + .035, l0, yt), P3(sg, s0 + .035, l1, yt), P3(sg, s1, l1, yt), P3(sg, s1, l0, yt), uo + l0 + hw, 0, uo + l1 + hw, run, 1, .96); };
    strip(-hw, -hw * .42, false); strip(-hw * .42, hw * .42, true); K.col(COL.tread, .045); strip(hw * .42, hw, false);
  }
  // walkable: tread j top = a.y + rise·(j+1) (gRamp stepped form: lo + Δ/(n+1)·(floor(q·n)+1), Δ = rise·(n+1))
  const cx = (sg.a.x + sg.b.x) / 2, cz = (sg.a.z + sg.b.z) / 2;
  K.gRamp(cx, cz, hw + .02, sg.L / 2, Math.atan2(sg.dx, sg.dz), sg.a.y, sg.a.y + RISE * (n + 1), n);
}
// side walls (垂帶 / retaining wall) for a piece: outer side drops to the shelf below, inner side is a low kerb on the rock
function buildWalls(piece) {
  const M = K.M, off = SW / 2 + .25;
  for (const sg of piece) {
    for (const side of [1, -1]) {
      if (side < 0 && sg.zone === 'land') continue;     // landings open to the notch on the inner side
      const deep = side > 0 ? 7.5 : 1.3;
      K.style(COL.wall, M.STONE, .03, 0);
      K.sweep([P3(sg, 0, side * off, sg.a.y - deep), P3(sg, sg.L, side * off, sg.b.y - deep)], .5, deep + .2, { vert: 1, bot: 0 });
      K.style(COL.coping, M.PLAIN, .02);
      K.sweep([P3(sg, 0, side * off, sg.a.y + .2), P3(sg, sg.L, side * off, sg.b.y + .2)], .6, .1, { vert: 1, bot: 1 });
    }
  }
}
// rail polylines of a piece: outer continuous; inner broken at the landings (rail base = coping top, line + .3)
function railLines(piece) {
  const off = SW / 2 + .25, out = [], inn = []; let cur = null;
  for (const sg of piece) {
    if (!out.length) out.push(P3(sg, 0, off, sg.a.y + .3));
    out.push(P3(sg, sg.L, off, sg.b.y + .3));
    if (sg.zone === 'land') { cur = null; continue; }
    if (!cur) { cur = [P3(sg, 0, -off, sg.a.y + .3)]; inn.push(cur); }
    cur.push(P3(sg, sg.L, -off, sg.b.y + .3));
  }
  return { out, inn };
}
function resample(pl, step) {   // points every ~step along a polyline (keeps the ends)
  const r = [pl[0]];
  for (let i = 0; i < pl.length - 1; i++) {
    const a = pl[i], b = pl[i + 1], l = hyp(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(l / step));
    for (let k = 1; k <= n; k++) { const t = k / n; r.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]); }
  }
  return r;
}
let nColB = 0;
// (AD9) rails round the duel grounds (landings, corner pads, forecourt) stand 3 m taller as colliders: the chase camera's
// collision march then stops inside the landing instead of hovering behind the balustrade (and nobody vaults off a landing)
function railColliders(pl, step, h, duel) {
  const P = resample(pl, step);
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], dx = b[0] - a[0], dz = b[2] - a[2], l = hyp(dx, dz); if (l < .05) continue;
    const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
    let tall = duel === true; if (duel === undefined) { const q = ST.stepAt(mx, mz); tall = !!q.landing && q.d < 9; }
    XX.colliders.push({ x: mx, z: mz, hw: .16, hd: l / 2 + .06, yaw: Math.atan2(dx, dz), bot: Math.min(a[1], b[1]) - 1.2, top: Math.max(a[1], b[1]) + (h || 1.05) + (tall ? 3 : 0), route: 1 });
    nColB++;
  }
}
function railFar(pl) {   // far LOD: a plain rail bar + post stubs every ~4.4 m
  const M = K.M;
  K.style(COL.rail, M.PLAIN, .02);
  for (let i = 0; i < pl.length - 1; i++) { const a = pl[i], b = pl[i + 1]; K.sweep([[a[0], a[1] + .78, a[2]], [b[0], b[1] + .78, b[2]]], .16, .2, { vert: 1, bot: 1, noCap: 1 }); }
  for (const p of resample(pl, 4.4)) K.box(p[0], p[1] - .05, p[2], .2, 1.1, .2, { noTop: 0 });
}
// lanterns: every ~14 m of stairway, alternating sides, on a small bump-out plinth just outside the rail
const LANTS = [];
{
  let side = 1, next = 10;
  for (const sg of SEGS) {
    if (sg.zone !== 'flight' && sg.zone !== 'land') continue;
    while (next < sg.b.s) {
      const s = next - sg.a.s; next += 14;
      if (s < 0) continue;
      if (BAR_LIST.some(b => hyp((b.a[0] + b.b[0]) / 2 - (sg.a.x + sg.dx * s), (b.a[1] + b.b[1]) / 2 - (sg.a.z + sg.dz * s)) < 3.5)) continue;
      const t = s / sg.L, y = sg.a.y + (sg.b.y - sg.a.y) * t;
      LANTS.push({ sg, s, side, y, x: sg.a.x + sg.dx * s + sg.px * side * (SW / 2 + .95), z: sg.a.z + sg.dz * s + sg.pz * side * (SW / 2 + .95) });
      side = -side;
    }
  }
}
function buildLanternFull(L, pool) {
  const M = K.M, yb = L.y + .3;
  K.style(COL.wall, M.STONE, .03, 0); K.box(L.x, L.y - (L.side > 0 ? 6 : 1.2), L.z, .78, (L.side > 0 ? 6 : 1.2) + .3, .78, { ao0: .6 });
  K.style(COL.coping, M.PLAIN, .02); K.box(L.x, yb - .1, L.z, .9, .1, .9);
  const n0 = XX.arch.lights.length;
  K.noPool(!pool);
  K.stoneLantern(L.x, yb, L.z, Math.atan2(L.sg.dx, L.sg.dz), 1.05);
  K.noPool(false);
  for (let i = n0; i < XX.arch.lights.length; i++) { XX.arch.lights[i].upOnly = true; BLD.lights.push(XX.arch.lights[i]); }   // (AD8) pools on up-facing surfaces only
}
function buildLanternFar(L) {
  const M = K.M, yb = L.y + .3;
  K.style(COL.wall, M.STONE, .03, 0); K.box(L.x, yb - 1.2, L.z, .7, 1.2 + .9, .7);
  K.style([1, .7, .4], M.GLOW); K.emis(1); K.box(L.x, yb + .9, L.z, .34, .34, .34); K.emis(0);
  K.style(COL.wall, M.PLAIN); K.box(L.x, yb + 1.24, L.z, .62, .16, .62);
}
// landing paving (rect pads): large slabs + a darker kerb; walkable 2 cm above the terrain pad
function paveRect(p, y, medal) {
  const r = p.rect, M = K.M, ax = [r.ux, r.uz], bx = [r.uz, -r.ux];
  const Pt = (a, b, yy) => [p.x + ax[0] * a + bx[0] * b, yy, p.z + ax[1] * a + bx[1] * b];
  const hl = r.hl, hw = r.hw, yt = y + .02;
  K.style(COL.pave, M.STONE, .03, 2);
  K.face(Pt(-hl + .35, -hw + .35, yt), Pt(hl - .35, -hw + .35, yt), Pt(hl - .35, hw - .35, yt), Pt(-hl + .35, hw - .35, yt), 0, 0, 2 * hl, 2 * hw, 1, 1);
  K.style(COL.paveDk, M.STONE, .03, 4);
  const ring = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]];
  for (let k = 0; k < 4; k++) {
    const a = ring[k], b = ring[(k + 1) % 4], ia = [a[0] - Math.sign(a[0]) * .35, a[1] - Math.sign(a[1]) * .35], ib = [b[0] - Math.sign(b[0]) * .35, b[1] - Math.sign(b[1]) * .35];
    K.face(Pt(a[0], a[1], yt), Pt(b[0], b[1], yt), Pt(ib[0], ib[1], yt), Pt(ia[0], ia[1], yt), 0, 0, 4, .35, 1, 1);
    K.face(Pt(b[0], b[1], yt - .45), Pt(a[0], a[1], yt - .45), Pt(a[0], a[1], yt), Pt(b[0], b[1], yt), 0, 0, 4, .45, .6, 1);
  }
  K.gRamp(p.x, p.z, hw, hl, Math.atan2(r.ux, r.uz), yt, yt, 0);
  if (medal) markerFloor(atlasItem('', { kind: 'cloud' }), p.x, yt + .012, p.z, Math.atan2(r.ux, r.uz), 3.2, 3.2, [.30, .31, .30], 45);
}
// landing stele 「第N百級」
function stele(x, y, z, yaw, text, o) {
  o = o || {}; const M = K.M, s = o.s || 1;
  K.sub(x, y, z, yaw, () => {
    K.style(COL.paveDk, M.STONE, .03, 3); K.box(0, -.5, 0, 1.5, .8, .9, { ao0: .7 });
    K.style(COL.coping, M.PLAIN, .02); K.box(0, .3, 0, 1.3, .12, .76);
    K.style(o.col || [.62, .62, .59], M.STONE, .025, 3); K.box(0, .42, 0, .98, 2.25, .3);
    K.sweep([[-.49, 2.62, 0], [-.3, 2.82, 0], [0, 2.9, 0], [.3, 2.82, 0], [.49, 2.62, 0]], .3, .14, {});
    K.style([.40, .41, .40], M.PLAIN, .02); K.box(0, .62, .151, .7, 1.95, .01);
  }, { scale: s });
  const it = atlasItem(text, { v: true }), fx = Math.sin(yaw), fz = Math.cos(yaw);
  const h = Math.min(1.85, .44 * text.length) * s;
  markerFace(it, x + fx * .162 * s, y + (.62 + .975) * s, z + fz * .162 * s, yaw, .42 * s, h, o.ink || [.80, .62, .26], 70);
  K.colBox(x, z, .55 * s, .5 * s, yaw, y - 1, y + 3 * s);
}
// barrier posts (jade, with talisman plaques); the curtain / rope / glows are dynamic (FX pass)
function barrierPosts(b) {
  if (b.gate) return;
  const M = K.M;
  for (const e of [b.a, b.b]) {
    const x = e[0], z = e[1], y = b.y, yaw = Math.atan2(b.dx, b.dz);
    K.sub(x, y, z, yaw, () => {
      K.style(COL.paveDk, M.STONE, .03, 3); K.box(0, -.4, 0, .7, .55, .7, { ao0: .7 });
      K.style(COL.jade, M.GOLD, .03, 0); K.lathe(0, .15, 0, [[.2, 0], [.17, .1], [.15, 1.85], [.2, 1.95], [.12, 2.12], [0, 2.22]], 8);
      K.style(COL.talisman, M.GLOW, 0, 90); K.emis(.4);
      for (const sz of [-1, 1]) K.face([-.07, 1.05, sz * .172], [.07, 1.05, sz * .172], [.07, 1.62, sz * .172], [-.07, 1.62, sz * .172]);
      K.emis(0);
    });
    K.colCircle(x, z, .3, y - 1, y + 2.4); nColB++;
  }
}
function buildCore(piece) {
  for (const sg of piece) if (sg.flight) buildTreads(sg);
  buildWalls(piece);
  for (const sg of piece) {
    if (sg.zone !== 'land' || !sg.land) continue;
    const L = LANDBY[sg.land], p = RPAD['pad' + sg.land]; if (!L) continue;
    if (p) paveRect(p, L.y, true);
    const off = SW / 2 + 1.05, ux = sg.dx, uz = sg.dz;
    const sx = L.x - sg.px * off - ux * (L.l / 2 - 1.3), sz = L.z - sg.pz * off - uz * (L.l / 2 - 1.3);
    stele(sx, L.y + .02, sz, Math.atan2(-ux * .55 + sg.px, -uz * .55 + sg.pz), L.name);
    if (BAR[sg.land]) barrierPosts(BAR[sg.land]);
  }
}
function buildStairway() {
  const A = XX.arch, M = K.M;
  const chunkNamed = name => { const c = A.chunks[A.chunks.length - 1]; return c && c.name === name ? c : null; };
  // core (treads, walls, landing paving, steles, barrier posts): two chunks for the whole stairway (always in range)
  const half = Math.ceil(PIECES.length / 2);
  for (let g = 0; g < 2; g++) {
    K.beginChunk('tianti:c' + (g + 1), { far: 3200 });
    for (let q = g * half; q < Math.min(PIECES.length, (g + 1) * half); q++) buildCore(PIECES[q]);
    K.endChunk();
  }
  let pi = 0;
  for (const piece of PIECES) {
    pi++;
    const lines = railLines(piece);
    // detail: balustrades + lanterns
    const dName = 'tianti:d' + pi;
    K.beginChunk(dName, { far: 160, farLow: 110 });
    K.balustrade(lines.out, { h: .95, sp: 2.2, col: COL.rail, panel: COL.panel, sink: .1 });
    for (const pl of lines.inn) K.balustrade(pl, { h: .95, sp: 2.2, col: COL.rail, panel: COL.panel, sink: .1 });
    const myL = LANTS.filter(L => piece.indexOf(L.sg) >= 0);
    myL.forEach((L, k) => buildLanternFull(L, k % 2 === 0));
    K.endChunk();
    const det = chunkNamed(dName);
    // far LOD
    const fName = 'tianti:f' + pi;
    K.beginChunk(fName, { far: 3200 });
    railFar(lines.out); for (const pl of lines.inn) railFar(pl);
    for (const L of myL) buildLanternFar(L);
    K.endChunk();
    const far = chunkNamed(fName); if (far && det) far.farOf = det;
    railColliders(lines.out, 4.4, 1.05); for (const pl of lines.inn) railColliders(pl, 8.8, 1.05);
  }
}
// perimeter rails of a pad: walk the outline, leave openings where a leg enters; returns polylines (y = rail base)
function perimeterRuns(pts, closed, openFn) {
  const runs = []; let cur = null; const n = pts.length;
  const lim = closed ? n : n - 1;
  for (let i = 0; i < lim; i++) {
    const a = pts[i], b = pts[(i + 1) % n], l = hyp(b[0] - a[0], b[2] - a[2]), m = Math.max(1, Math.ceil(l / .5));
    for (let k = (i && cur ? 1 : 0); k <= m; k++) {
      const t = k / m, p = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
      if (openFn(p[0], p[2])) { cur = null; continue; }
      if (!cur) { cur = [p]; runs.push(cur); } else {
        const q = cur[cur.length - 1]; if (hyp(q[0] - p[0], q[2] - p[2]) > .01) cur.push(p);
      }
    }
  }
  // thin collinear points
  return runs.filter(r => r.length > 1).map(r => {
    const o = [r[0]];
    for (let i = 1; i < r.length - 1; i++) { const a = o[o.length - 1], b = r[i], c = r[i + 1]; const cr = (b[0] - a[0]) * (c[2] - b[2]) - (b[2] - a[2]) * (c[0] - b[0]); if (Math.abs(cr) > 1e-3) o.push(b); }
    o.push(r[r.length - 1]); return o;
  }).filter(r => { let l = 0; for (let i = 0; i < r.length - 1; i++) l += hyp(r[i + 1][0] - r[i][0], r[i + 1][2] - r[i][2]); return l > 1.2; });
}
// (AD6) overlook balconies: a corbelled slab projecting past the rim with a low, open rail (posts + two bars, no panels) so
// the town and the forest canopy can be seen straight down from the top of the climb (天門回首 at the forecourt, 第九百級)
const BALC = [];
{
  const fcR = FC.r + .25;
  BALC.push({ id: 'tianmen', x: FC.x, z: FC.z - fcR + .1, nx: 0, nz: -1, w: 6.4, d: 3.4, y: FC.y, text: '天門回首' });
  const p9 = RPAD && RPAD.padL9;
  if (p9) BALC.push({ id: 'L9', x: p9.x - 2, z: p9.z - p9.rect.hw - .4, nx: 0, nz: -1, w: 6, d: 3.2, y: p9.y, text: '回望' });
}
const inBalcMouth = (x, z) => BALC.some(b => Math.abs((x - b.x) * -b.nz + (z - b.z) * b.nx) < b.w / 2 - .1 && Math.abs((x - b.x) * b.nx + (z - b.z) * b.nz) < 1.2);
function buildBalcony(b) {
  const M = K.M, y = b.y, ux = -b.nz, uz = b.nx, Cw = (a, d, yy) => [b.x + ux * a + b.nx * d, yy, b.z + uz * a + b.nz * d];
  const yaw = Math.atan2(b.nx, b.nz);
  K.sub(b.x + b.nx * b.d / 2, y, b.z + b.nz * b.d / 2, yaw, () => {
    K.style(COL.pave || [.62, .62, .6], M.STONE, .03, 2); K.box(0, -.5, 0, b.w, .52, b.d + .2, { ao0: .8 });
    K.style(COL.wall, M.STONE, .03, 0); K.box(0, -.75, 0, b.w + .3, .25, b.d + .3);
    for (const sx of [-1, 0, 1]) for (let j = 0; j < 3; j++) K.box(sx * (b.w / 2 - .6), -1.3 - j * .55, -b.d / 2 + .6 + (2 - j) * .45, .42, .55, .9 + j * .9);   // stepped corbels
  });
  const pl = [Cw(-b.w / 2 + .15, .1, y), Cw(-b.w / 2 + .15, b.d - .15, y), Cw(b.w / 2 - .15, b.d - .15, y), Cw(b.w / 2 - .15, .1, y)];
  K.style(COL.rail, M.PLAIN, .03);
  for (const q of resample(pl, 1.5)) { K.box(q[0], y - .02, q[2], .16, .86, .16); K.box(q[0], y + .84, q[2], .22, .08, .22); }
  for (const hh of [.8, .4]) { K.style(hh > .5 ? COL.coping : COL.rail, M.PLAIN, .02); for (let i = 0; i < pl.length - 1; i++) K.sweep([[pl[i][0], y + hh, pl[i][2]], [pl[i + 1][0], y + hh, pl[i + 1][2]]], hh > .5 ? .14 : .06, hh > .5 ? .09 : .06, { vert: 1, bot: 1 }); }
  const gx = b.x + b.nx * b.d / 2, gz = b.z + b.nz * b.d / 2;
  K.gBox(gx, gz, Math.abs(ux) * b.w / 2 + Math.abs(b.nx) * b.d / 2, Math.abs(uz) * b.w / 2 + Math.abs(b.nz) * b.d / 2, y + .02);
  if (b.text) markerFloor(atlasItem(b.text), gx, y + .03, gz, yaw + PI, .55 * b.text.length, .55, [.32, .30, .28], 50);
  railColliders(pl.map(q => [q[0], y, q[2]]), 1.5, .85, true);
}
function buildPads() {
  const A = XX.arch, M = K.M;
  const chunkNamed = name => { const c = A.chunks[A.chunks.length - 1]; return c && c.name === name ? c : null; };
  const open = (x, z) => distToLegs(x, z) < SW / 2 + .45 || inBalcMouth(x, z);
  let k = 0;
  K.beginChunk('tianti:pads', { far: 3200 });   // the four corner pads (core + rails + lanterns): one draw
  for (const p of CPADS) {
    k++;
    const r = p.rect, y = p.y, off = .25, hl = r.hl + off, hw = r.hw + off, ax = [r.ux, r.uz], bx = [r.uz, -r.ux];
    const Pt = (a, b) => [p.x + ax[0] * a + bx[0] * b, y + .02 + .3, p.z + ax[1] * a + bx[1] * b];
    const outline = [Pt(-hl, -hw), Pt(hl, -hw), Pt(hl, hw), Pt(-hl, hw)];
    const runs = perimeterRuns(outline, true, open);
    const landId = p.id.slice(3);
    paveRect(p, y, /^L/.test(landId));
    // the pad's rim: a low wall under the rail (outer faces drop to the shelf)
    for (const run of runs) {
      K.style(COL.wall, M.STONE, .03, 0);
      for (let i = 0; i < run.length - 1; i++) K.sweep([[run[i][0], y - 6, run[i][2]], [run[i + 1][0], y - 6, run[i + 1][2]]], .5, 6.32, { vert: 1 });
      K.style(COL.coping, M.PLAIN, .02);
      for (let i = 0; i < run.length - 1; i++) K.sweep([[run[i][0], y + .22, run[i][2]], [run[i + 1][0], y + .22, run[i + 1][2]]], .6, .1, { vert: 1, bot: 1 });
    }
    const L = LANDBY[landId];
    if (L && L.turn) {   // corner landing: stele at the outer end, barrier posts across the upper leg's start
      const sx = Math.sign(p.x - (L.back ? L.back.x : p.x)) || 1, ex = p.x + r.ux * (r.hl - 1.3) * sx;
      const C2 = [p.x + (L.x > 0 ? 1 : -1) * (r.hl - 1.4), p.z];
      stele(C2[0], y + .02, C2[1], L.x > 0 ? -PI / 2 : PI / 2, L.name);
      if (BAR[landId]) barrierPosts(BAR[landId]);
    }
    if (landId === 't2' || landId === 't3') {   // turning pads: a stone bench facing the view
      const bxp = p.x + (landId === 't2' ? -1 : 1) * (r.hl - 1.6) + (landId === 't3' ? -6 : 0), bz = p.z - r.hw + 1.4;
      K.style(COL.coping, M.STONE, .03, 3); K.box(bxp, y, bz, 2.4, .42, .6); K.style(COL.wall, M.PLAIN); for (const sx of [-1, 1]) K.box(bxp + sx * 1.0, y, bz, .3, .4, .5);
      K.gBox(bxp, bz, 1.2, .3, y + .44); K.colBox(bxp, bz, 1.2, .3, 0, y - 1, y + .3);
    }
    for (const run of runs) K.balustrade(run, { h: .95, sp: 2.2, col: COL.rail, panel: COL.panel, sink: .1 });
    // two lanterns on the outer corners
    const oc = [Pt(hl, -hw), Pt(-hl, -hw)].filter(q => !open(q[0], q[2]));
    for (const q of oc.slice(0, 2)) {
      const n0 = XX.arch.lights.length; K.noPool(true); K.stoneLantern(q[0] + (p.x - q[0]) * .06, y + .02, q[2] + (p.z - q[2]) * .06, 0, 1.15); K.noPool(false);
      for (let i = n0; i < XX.arch.lights.length; i++) BLD.lights.push(XX.arch.lights[i]);
    }
    for (const run of runs) railColliders(run, 4.4, 1.05, true);
  }
  for (const b of BALC) if (b.id !== 'tianmen') buildBalcony(b);
  K.endChunk();
  // forecourt 山門前: balustrade on the south arc (open where the stairway arrives), floor inscription 「千級」
  {
    const R = FC.r + .25, y = FC.y, pts = [];
    for (let a = PI / 2 + .06; a <= 3 * PI / 2 - .06 + 1e-6; a += .05) pts.push([FC.x + R * Math.sin(a), y + .3, FC.z + R * Math.cos(a)]);
    const runs = perimeterRuns(pts, false, (x, z) => distToLegs(x, z) < SW / 2 + 2.2 || Math.abs(x) > 10.3 || inBalcMouth(x, z));   // (AD3) a wide mouth where the stair arrives; (AD6) the balcony
    K.beginChunk('tianti:fc', { far: 3200 });
    for (const run of runs) {
      K.style(COL.wall, M.STONE, .03, 0); for (let i = 0; i < run.length - 1; i++) K.sweep([[run[i][0], y - 8, run[i][2]], [run[i + 1][0], y - 8, run[i + 1][2]]], .5, 8.3, { vert: 1 });
      K.style(COL.coping, M.PLAIN, .02); for (let i = 0; i < run.length - 1; i++) K.sweep([[run[i][0], y + .22, run[i][2]], [run[i + 1][0], y + .22, run[i + 1][2]]], .6, .1, { vert: 1, bot: 1 });
    }
    markerFloor(atlasItem('千級'), FC.x, y + .03, FC.z - 3.5, 0, 3.0, 1.5, [.30, .30, .29], 60);
    markerFloor(atlasItem('', { kind: 'cloud' }), FC.x, y + .025, FC.z + .5, 0, 4.2, 4.2, [.32, .33, .32], 60);
    // (AD3) a heavy stone parapet instead of the picket rhythm: square piers every ~3.4 m with block caps, solid carved panels
    // between them, and tall end piers flanking the stair's mouth
    for (const run of runs) {
      const ps = resample(run, 3.4);
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i], end = i === 0 || i === ps.length - 1, w = end ? .62 : .4, h = end ? 1.45 : 1.02;
        K.style(COL.wall, M.STONE, .03, 0); K.box(p[0], p[1] - .12, p[2], w, h + .12, w, { ao0: .7 });
        K.style(COL.coping, M.PLAIN, .02); K.box(p[0], p[1] + h, p[2], w + .14, .12, w + .14); K.box(p[0], p[1] + h + .12, p[2], w * .55, end ? .3 : .14, w * .55);
        if (i < ps.length - 1) {
          const q = ps[i + 1];
          K.style(COL.panel, M.STONE, .03, 1); K.sweep([[p[0], p[1] - .05, p[2]], [q[0], q[1] - .05, q[2]]], .2, .72, { vert: 1, bot: 1, noCap: 1 });
          K.style(COL.coping, M.PLAIN, .02); K.sweep([[p[0], p[1] + .67, p[2]], [q[0], q[1] + .67, q[2]]], .3, .16, { vert: 1, bot: 1, noCap: 1 });
        }
      }
    }
    for (const b of BALC) if (b.id === 'tianmen') buildBalcony(b);
    K.endChunk();
    for (const run of runs) railColliders(run, 4.4, 1.05, true);
  }
}
// riser numerals every 50 steps (「五十」「一百五十」…) on the tread fronts
function riserMarks() {
  for (let k = 50; k < 1000; k += 100) {
    const sg = SEGS.find(s => s.flight && s.a.step < k && s.b.step >= k); if (!sg) continue;
    const run = sg.L / sg.n, j = k - sg.a.step - 1, s0 = j * run, yt = sg.a.y + RISE * (j + 1);
    const it = atlasItem(cnNum(k)), w = .12 * it.text.length;
    const yaw = Math.atan2(-sg.dx, -sg.dz);
    markerFace(it, sg.a.x + sg.dx * (s0 - .006), yt - RISE * .5 - .015, sg.a.z + sg.dz * (s0 - .006), yaw, w, .105, [.26, .26, .25], 28);
  }
}

// ---- small timber / stone kit pieces ---------------------------------------------------------------
function logH(x, y, z, yaw, len, r, o) {   // horizontal log along local +Z (yaw), centre at (x, y + r, z)
  const M = K.M; o = o || {};
  K.sub(x, y + r, z, yaw, () => {
    K.sub(0, 0, -len / 2, 0, () => {
      K.style(o.col || COL.bark, M.WOOD, .06);
      K.sub(0, 0, 0, 0, () => K.lathe(0, 0, 0, [[r * .95, 0], [r, len * .1], [r * .92, len * .55], [r * .82, len], [r * .5, len + .02], [0, len + .02]], 7), { tx: PI / 2 });
    });
    if (o.moss !== false) { K.style(COL.moss, M.PLAIN, .08); K.box(0, r * .55, 0, r * 1.1, r * .36, len * .7, { noTop: 0 }); }
  });
}
function plaqueQuad(x, y, z, yaw, w, h, text, st) {   // arch atlas plaque (styled cell); silently skipped when the atlas is full
  const id = K.plaqueTry(text, st); if (id < 0) return false;
  const M = K.M;
  K.sub(x, y, z, yaw, () => {
    K.style(COL.gold, M.GOLD); K.box(0, -h / 2 - .06, -.05, w + .12, h + .12, .1, { bot: 1 });
    K.style([1, 1, 1], M.PLAQUE, 0, id, st && st.v ? 1 : 0);
    K.face([-w / 2, -h / 2, .012], [w / 2, -h / 2, .012], [w / 2, h / 2, .012], [-w / 2, h / 2, .012], 0, 0, 1, 1);
  });
  return true;
}
const PST = {
  tianti: { key: 'rt1', bg: '#16222e', bg2: '#0c141c', fg: '#e8c870', border: '#b8954a' },
  forest: { key: 'rt2', bg: '#2a1e14', bg2: '#1a120c', fg: '#d8c49a', border: '#6a5236', shadow: 'rgba(0,0,0,.7)' },
  pen: { key: 'rt3', bg: '#8a1c12', bg2: '#6a140c', fg: '#f4d47c', cloth: true },
  sect: { key: 'rt4', bg: '#eef2f2', bg2: '#d4e2ea', fg: '#a01c14', border: '#c8a040', cloth: true }   // (AD5) sect white-azure silk, crimson script
};
// stone 牌坊 (two pillars, two beams, a hipped cap, plaque both faces)
function paifang(x, z, yaw, w, h, front, back, o) {
  o = o || {}; const M = K.M, y = o.y !== undefined ? o.y : Math.min(H(x - Math.cos(yaw) * w / 2, z + Math.sin(yaw) * w / 2), H(x + Math.cos(yaw) * w / 2, z - Math.sin(yaw) * w / 2));
  const wood = !!o.wood, cp = wood ? COL.timber : [.58, .58, .55];
  K.sub(x, y, z, yaw, () => {
    for (const sx of [-1, 1]) {
      K.style(wood ? COL.paveDk : [.47, .48, .46], M.STONE, .03, 3); K.box(sx * w / 2, -.8, 0, .95, 1.5, 1.2, { ao0: .7 });
      K.style(cp, wood ? M.WOOD : M.STONE, .04, 3); K.box(sx * w / 2, .7, 0, .5, h - .7, .5, { ao0: .8 });
      K.colBox(sx * w / 2, 0, .5, .62, 0, -1, h);
    }
    K.style(cp, wood ? M.WOOD : M.STONE, .03, 3); K.box(0, h - .95, 0, w + 1.6, .42, .5, { bot: 1 }); K.box(0, h - 2.05, 0, w + .6, .32, .42, { bot: 1 });
    if (!wood) { K.style([.42, .44, .43], M.PLAIN, .02); K.box(0, h - 1.73, 0, .5, .78, .38, { bot: 1 }); }
    K.hipRoof(0, 0, w / 2 + 1.3, .75, h - .5, .85, { up: .45, upLen: 1.1, swp: .25, tipLen: .35, hipW: .14, tile: wood ? [.30, .26, .22] : K.C.tileStone, ridge: wood ? [.22, .18, .15] : K.C.stoneDk });
    if (front) plaqueQuad(0, h - 1.36, .27, 0, Math.min(w - .4, .62 * front.length + .3), .62, front, o.st || PST.tianti);
    if (back) plaqueQuad(0, h - 1.36, -.27, PI, Math.min(w - .4, .62 * back.length + .3), .62, back, o.st || PST.tianti);
    if (o.moss) { K.style(COL.moss, M.PLAIN, .1); K.box(0, h - .53, 0, w + 1.3, .05, .55); }
  });
}
function tent(x, z, yaw, w, l, h) {
  const M = K.M, y = H(x, z);
  K.sub(x, y, z, yaw, () => {
    K.style(COL.canvas, M.CLOTH, .03, 0, 3);
    const hw = w / 2, hl = l / 2;
    K.face([-hw, 0, -hl], [-hw, 0, hl], [0, h, hl], [0, h, -hl], 0, 0, 1, 1);   // left slope
    K.face([hw, 0, hl], [hw, 0, -hl], [0, h, -hl], [0, h, hl], 0, 0, 1, 1);     // right slope
    K.face([-hw, 0, -hl], [0, h, -hl], [hw, 0, -hl], [hw, 0, -hl], 0, 0, 1, 1);  // back
    K.style([.72, .66, .55], M.CLOTH, .03, 0, 3);
    K.face([-hw, 0, hl], [-hw * .4, 0, hl + .6], [0, h, hl], [0, h, hl], 0, 0, 1, 1);   // door flaps folded open
    K.face([hw * .4, 0, hl + .6], [hw, 0, hl], [0, h, hl], [0, h, hl], 0, 0, 1, 1);
    K.style(COL.timber, M.WOOD, .04); K.box(0, 0, hl + .05, .08, h + .25, .08); K.box(0, 0, -hl - .05, .08, h + .25, .08);
    K.sweep([[0, h, -hl - .1], [0, h, hl + .1]], .07, .07, {});
    K.style([.34, .30, .24], M.CLOTH, .05, 0, 3); K.face([-hw + .2, .02, -hl + .2], [hw - .2, .02, -hl + .2], [hw - .2, .02, hl - .2], [-hw + .2, .02, hl - .2]);   // bedroll mat
  });
  K.colBox(x, z, w / 2, l / 2, yaw, y - 1, y + h);
}
function campfire(x, z, s, glowK) {
  const M = K.M, y = H(x, z); s = s || 1;
  K.sub(x, y, z, 0, () => {
    K.style(COL.rock, M.STONE, .08, 5);
    for (let k = 0; k < 9; k++) { const a = k / 9 * TAU, r = .62; K.sub(Math.sin(a) * r, 0, Math.cos(a) * r, a, () => K.box(0, -.06, 0, .3, .24, .22)); }
    K.style([.16, .12, .09], M.WOOD, .05);
    for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + .3; K.sub(0, .12, 0, a, () => K.box(0, -.06, 0, .12, .12, 1.0), { tx: .35 }); }
    K.style([1, .62, .25], M.FLAME, 0, 140); K.lathe(0, .1, 0, [[.36, 0], [.26, .4], [.1, .8], [0, 1.1]], 7);
  }, { scale: s });
  K.light(x, y + .6 * s, z, 2.6 * s, [1, .55, .2], glowK || 1.1, 'fire', true);
  K.colCircle(x, z, .75 * s, y - 1, y + .5);
}
function seat(x, z, yaw, kind) {
  const M = K.M, y = H(x, z);
  if (kind === 'stump') { K.style(COL.bark, M.WOOD, .06); K.lathe(x, y - .2, z, [[.32, 0], [.3, .62], [.27, .64], [0, .64]], 7); K.gCirc(x, z, .3, y + .44); K.colCircle(x, z, .3, y - 1, y + .2); }
  else { logH(x, y, z, yaw, 1.8, .22, { moss: false }); K.gRamp(x, z, .25, .9, yaw, y + .44, y + .44, 0, 0); }
}

// ---- sites -------------------------------------------------------------------------------------------
const RING = (RW.plaza && RW.plaza.ring) || { x: 17, z: -18, r: 8, y: 151 };
const STELE = (RW.plaza && RW.plaza.stele) || { x: -15, z: -20, yaw: PI };
const PLAZA_Y = (RW.plaza && RW.plaza.y) || 150;
const MUSH = [];          // glowing mushrooms (fx glow at night)
const FIRES = [];         // campfire spark emitters
function buildFoot() {
  K.beginChunk('route:foot', { far: 1600 });
  // 天梯 牌坊 on the trail just before the foot pad, its face toward the camp; back side read when looking down the stairs
  const gx = -47.6, gz = -165.1, toCamp = Math.atan2(-70 - gx, -158 - gz);
  paifang(gx, gz, toCamp, 5.2, 6.4, '天梯', '回頭是岸', { y: 8 });
  for (const sx of [-1, 1]) { const n0 = XX.arch.lights.length; K.stoneLantern(-40.5 + sx * 0, 8, -166 + sx * 5.6, 0, 1.3); for (let i = n0; i < XX.arch.lights.length; i++) BLD.lights.push(XX.arch.lights[i]); }
  K.endChunk();
}
function buildCamp() {
  const M = K.M;
  K.beginChunk('route:camp', { far: 700, farLow: 420 });
  tent(-76.5, -150.2, .35, 3.0, 3.4, 2.3);
  tent(-64.2, -149.6, -.25, 2.8, 3.2, 2.2);
  // registration table in front of 雲裳 (she stands at (-66,-156) facing west)
  {
    const tx = -67.5, tz = -156, y = H(tx, tz);
    K.sub(tx, y, tz, PI / 2, () => {
      K.style([.36, .17, .10], M.WOOD, .03); K.box(0, .72, 0, 1.7, .07, .72);
      K.style(COL.timber, M.WOOD, .04); for (const a of [[-.75, -.3], [.75, -.3], [.75, .3], [-.75, .3]]) K.box(a[0], 0, a[1], .07, .72, .07);
      K.style([.86, .82, .70], M.PLAIN, .02); K.box(-.3, .79, 0, .5, .05, .36); K.style([.45, .16, .12], M.PLAIN); K.box(-.3, .78, 0, .52, .02, .38);   // 名冊
      K.style([.12, .12, .13], M.PLAIN); K.box(.35, .79, .05, .22, .04, .16);   // ink stone
      K.style(COL.timberLt, M.WOOD); K.sweep([[.35, .84, -.2], [.55, .84, -.12]], .02, .02, {});   // brush
    });
    K.colBox(tx, tz, .4, .9, 0, y - 1, y + .8);
  }
  // banner 「雲夢宗・開山收徒」 (cloth pennant from the arch atlas) + a second plain one
  {
    const id = K.plaqueTry('雲夢宗開山收徒', PST.sect);
    const y = H(-61.8, -153.2);
    K.banner(-61.8, y, -153.2, -PI / 2 - .3, { col: [.36, .30, .62], h: 5.6, w: .95, len: 3.6, variant: id >= 0 ? 10 + id : 1 });
    K.banner(-78.2, H(-78.2, -155.4), -155.4, PI / 2 + .2, { col: [.36, .30, .62], h: 5.0, w: .85, len: 3.0, variant: 1 });
  }
  campfire(-70.4, -151.6, 1);
  FIRES.push({ x: -70.4, y: H(-70.4, -151.6) + .6, z: -151.6 });
  seat(-72.6, -151.0, .3, 'log'); seat(-68.4, -153.2, 1.2, 'log'); seat(-71.4, -153.9, 0, 'stump'); seat(-69.2, -149.6, 0, 'stump');
  // a weapon rack and luggage of the candidates
  {
    const x = -79, z = -160.5, y = H(x, z);
    K.sub(x, y, z, 1.1, () => {
      K.style(COL.timber, M.WOOD, .04); for (const sx of [-1, 1]) K.box(sx * .8, 0, 0, .08, 1.4, .08); K.box(0, 1.25, 0, 1.8, .06, .06); K.box(0, .5, 0, 1.8, .05, .05);
      K.style([.55, .57, .6], M.PLAIN); for (let k = 0; k < 4; k++) K.sweep([[-.6 + k * .4, .45, .02], [-.6 + k * .4, 1.75, .02]], .03, .02, {});
    });
    K.colBox(x, z, .95, .2, 1.1, y - 1, y + 1.6);
    K.style([.50, .38, .24], M.CLOTH, .05, 0, 3); for (const p of [[-60.6, -158.8], [-61.2, -159.6]]) K.lathe(p[0], H(p[0], p[1]), p[1], [[.25, 0], [.32, .2], [.26, .45], [.1, .55], [0, .56]], 7);
  }
  K.endChunk();
}
function buildTownGate() {
  const M = K.M;
  K.beginChunk('route:xizha', { far: 900, farLow: 500 });
  // 西柵門: timber gate on the re-routed 鎮西道, leaves swung open, palisade either side
  const gx = -70.4, gz = -246.2, dir = Math.atan2(-72 - -58, -247 - -241), y = H(gx, gz);
  K.sub(gx, y, gz, dir, () => {
    for (const sx of [-1, 1]) {
      K.style([.33, .22, .14], M.WOOD, .05); K.box(sx * 2.1, -.5, 0, .32, 4.3, .32);
      K.style([.30, .20, .13], M.WOOD, .05);
      K.sub(sx * 1.95, 0, .15, sx * 1.35, () => { for (let k = 0; k < 7; k++) K.box(sx * (.13 + k * .26), .05, 0, .2, 2.45 + (k % 2) * .12, .06); K.box(sx * .92, .5, .04, 1.8, .12, .05); K.box(sx * .92, 1.9, .04, 1.8, .12, .05); });
    }
    K.style([.30, .20, .13], M.WOOD, .04); K.box(0, 3.55, 0, 5.2, .28, .34, { bot: 1 });
    K.hipRoof(0, 0, 2.95, .7, 3.85, .7, { up: .3, upLen: .8, swp: .2, tipLen: .25, hipW: .12, tile: [.17, .18, .19], ridge: [.12, .12, .13] });
    plaqueQuad(0, 3.2, .2, 0, 1.4, .46, '西柵', PST.forest); plaqueQuad(0, 3.2, -.2, PI, 1.4, .46, '西柵', PST.forest);
    // palisade
    K.style([.36, .26, .17], M.WOOD, .06);
    for (const sx of [-1, 1]) for (let k = 0; k < 14; k++) { const xx = sx * (2.5 + k * .34); K.box(xx, -.4, 0, .22, 2.5 + .25 * Math.sin(k * 1.7), .22); }
    K.box(-4.8, 1.6, 0, 4.6, .1, .08); K.box(4.8, 1.6, 0, 4.6, .1, .08);
  });
  for (const sx of [-1, 1]) K.colCircle(gx + Math.cos(dir) * sx * 2.1, gz - Math.sin(dir) * sx * 2.1, .3, y - 1, y + 4);
  for (const sx of [-1, 1]) { const cx = gx + Math.cos(dir) * sx * 4.8, cz = gz - Math.sin(dir) * sx * 4.8; K.colBox(cx, cz, 2.4, .2, dir, y - 1, y + 2.4); }
  K.endChunk();
  // 林口: weathered wooden 牌坊 「青冥林」 + the warning stele
  K.beginChunk('route:linkou', { far: 900, farLow: 500 });
  const lx = -97.2, lz = -254.6, ld = Math.atan2(-72 - -102, -247 - -256);   // faces the town (east-north-east)
  paifang(lx, lz, ld, 4.4, 5.2, '青冥林', '青冥林', { wood: true, st: PST.forest, moss: true });
  {
    const sx = -94.6, sz = -258.8, y = H(sx, sz), yaw = ld + .5;
    K.sub(sx, y, sz, yaw, () => {
      K.style([.40, .41, .38], M.STONE, .05, 5); K.box(0, -.5, 0, 1.6, .75, .8, { ao0: .7 });
      K.style([.50, .51, .48], M.STONE, .04, 5); K.box(0, .25, 0, 1.25, 2.0, .28);
      K.sweep([[-.62, 2.25, 0], [0, 2.45, 0], [.62, 2.25, 0]], .28, .12, {});
    });
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    // two columns, read right to left: 「林深多猛獸」 (right), 「日落莫入山」 (left)
    markerFace(atlasItem('林深多猛獸', { v: true }), sx + fx * .145 + rx * .26, y + 1.28, sz + fz * .145 + rz * .26, yaw, .36, 1.75, [.62, .12, .08], 50);
    markerFace(atlasItem('日落莫入山', { v: true }), sx + fx * .145 - rx * .26, y + 1.28, sz + fz * .145 - rz * .26, yaw, .36, 1.75, [.62, .12, .08], 50);
    K.colBox(sx, sz, .65, .42, yaw, y - 1, y + 2.5);
  }
  K.endChunk();
  // [realms STEP 4] 萬劍碑 (realms.md §5.1): a 2.6 m stele with sword glyphs at the 劍冢古道 entrance, inside the safe
  // 聽濤峰 circle (RC-17d); 62 owns its 〔F〕「觀想」 interaction (劍意). Faces the pagoda terrace (south-west).
  K.beginChunk('route:wanjian', { far: 600, farLow: 350 });
  {
    const sx = 117.6, sz = 34.2, y = H(sx, sz) - .05, yaw = Math.atan2(112 - sx, 14 - sz);
    K.sub(sx, y, sz, yaw, () => {
      K.style([.36, .37, .36], M.STONE, .05, 5); K.box(0, -.45, 0, 1.9, .8, 1.0, { ao0: .7 });
      K.style([.30, .31, .31], M.STONE, .04, 5); K.box(0, .35, 0, 1.45, 2.35, .34);
      K.sweep([[-.72, 2.7, 0], [0, 2.95, 0], [.72, 2.7, 0]], .34, .14, {});
      K.style([.22, .22, .24], M.PLAIN, .02); K.box(0, .55, .172, 1.12, 1.9, .01);
      // carved sword glyphs: six thin blades fanned across the face
      K.style([.62, .62, .64], M.STONE, .02, 2);
      for (let k = 0; k < 6; k++) { const ox = -.45 + k * .18; K.sub(ox, 1.15 + (k % 2) * .18, .18, 0, () => { K.box(0, 0, 0, .035, .9, .02); K.box(0, -.32, 0, .16, .03, .02); }, { tz: (k - 2.5) * .06 }); }
      // a broken sword thrust into the plinth
      K.style([.55, .56, .6], M.GOLD, .03, 0); K.sub(.62, .2, .45, 0, () => { K.box(0, 0, 0, .06, 1.05, .02); K.box(0, -.4, 0, .26, .05, .05); }, { tz: -.12 });
    });
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    markerFace(atlasItem('萬劍碑', { v: true }), sx + fx * .19, y + 2.1, sz + fz * .19, yaw, .42, 1.2, [.86, .74, .4], 60);
    K.colBox(sx, sz, .95, .5, yaw, y - 1, y + 3);
  }
  K.endChunk();
  // [realms STEP 5] 洗靈池 (realms.md §6.1): a round stone basin of spirit water east of the 大殿 on the sect terrace
  // (probed open ground (22, 14); the spec's (14, 30) lies inside the hall's collider). 62 owns its 〔F〕 and glints.
  K.beginChunk('route:xiling', { far: 500, farLow: 300 });
  {
    const px = 22, pz = 14, y = H(px, pz) - .02;
    K.style([.62, .62, .6], M.STONE, .05, 5);
    K.lathe(px, y, pz, [[2.75, -.3], [2.75, .42], [2.62, .52], [2.3, .52], [2.22, .44], [2.22, .2]], 28);
    K.style([.30, .56, .62], M.PLAIN, .02);
    K.lathe(px, y, pz, [[2.24, .3], [1.2, .3], [0, .3]], 28);
    K.style([.42, .44, .44], M.STONE, .05, 5);
    for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + .2, cx = px + Math.sin(a) * 2.95, cz = pz + Math.cos(a) * 2.95; K.sub(cx, y, cz, a, () => K.box(0, -.15, 0, .55, .42, .32, { ao0: .7 })); }
    // a low stele with the name, on the hall side, facing the gate (south)
    const sx = px - 3.6, sz = pz + 2.6, sy = H(sx, sz), yaw = Math.PI * .8;
    K.sub(sx, sy, sz, yaw, () => { K.style([.36, .37, .36], M.STONE, .05, 5); K.box(0, -.3, 0, 1.1, .5, .6, { ao0: .7 }); K.style([.42, .43, .42], M.STONE, .04, 5); K.box(0, .55, 0, .8, 1.3, .2); });
    markerFace(atlasItem('洗靈池', { v: true }), sx + Math.sin(yaw) * .11, sy + .62, sz + Math.cos(yaw) * .11, yaw, .3, .9, [.86, .74, .4], 60);
    K.colCircle(px, pz, 2.75, y - 1, y + .55);
    K.colBox(sx, sz, .5, .32, yaw, sy - 1, sy + 1.3);
  }
  K.endChunk();
}
function rockLump(x, y, z, sx, sy, sz, yaw, tilt) {   // a rough boulder from three jittered boxes
  const M = K.M;
  K.sub(x, y, z, yaw || 0, () => {
    K.style(COL.rock, M.STONE, .07, 5);
    K.box(0, -sy * .3, 0, sx, sy * 1.1, sz, { ao0: .6 });
    K.sub(sx * .12, sy * .55, -sz * .1, .5, () => K.box(0, 0, 0, sx * .8, sy * .45, sz * .75), { tx: .1 });
    K.sub(-sx * .2, sy * .2, sz * .15, -.4, () => K.box(0, 0, 0, sx * .6, sy * .5, sz * .7), { tz: .12 });
  }, { tz: tilt || 0 });
}
function buildForest() {
  const M = K.M, RT = W.route || RW;
  K.beginChunk('route:forestA', { far: 650, farLow: 380 });
  // 千年古樟: red prayer ribbons on a straw rope, surface roots, a small offering altar
  {
    let tx = -168, tz = -300, ts = 3.4;
    try { let bd = 12; for (const t of trees) { const d = hyp(t.x - tx, t.z - tz); if (d < bd && t.s > 2.4) { bd = d; tx = t.x; tz = t.z; ts = t.s; } } } catch (e) { /* engine trees not readable */ }
    const y = H(tx, tz), R = .42 * ts;
    K.style(COL.straw, M.WOOD, .05); K.lathe(tx, y + 2.35, tz, [[R + .08, 0], [R + .13, .08], [R + .08, .16]], 14);
    for (let k = 0; k < 11; k++) {
      const a = k / 11 * TAU + .2, x0 = tx + Math.sin(a) * (R + .14), z0 = tz + Math.cos(a) * (R + .14), l = .9 + hs('rib', k) * .7;
      K.style(COL.red, M.CLOTH, .08, 0, 3);
      K.sub(x0, y + 2.38, z0, a, () => { const pv = []; K.face([-.07, -l, .01], [.07, -l, .01], [.07, 0, .01], [-.07, 0, .01], 0, 0, 1, 1); });
    }
    K.style(COL.bark, M.WOOD, .06);
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * TAU + hs('root', k) * .6, l = 3.2 + hs('rootl', k) * 2.6, pts = [];
      for (let i = 0; i <= 4; i++) { const t = i / 4, r = R * .8 + l * t, x = tx + Math.sin(a + t * .25) * r, z = tz + Math.cos(a + t * .25) * r; pts.push([x, H(x, z) - .25 + .55 * (1 - t), z]); }
      K.sweep(pts, .55, .42, { taper: t => 1 - t * .8 });
    }
    // offering altar toward the clearing
    const ax = tx + (-168 - tx) * .0 + 0, az = tz + 4.6, ay = H(ax, az);
    K.style([.46, .47, .44], M.STONE, .05, 5); K.box(ax, ay - .3, az, 1.2, .95, .6); K.style([.36, .30, .20], M.GOLD, .03, 1); K.lathe(ax, ay + .65, az, [[.16, 0], [.2, .12], [.17, .22], [0, .22]], 8);
    K.style([1, .6, .3], M.GLOW, 0, 255); K.emis(.8); for (const dx of [-.05, 0, .05]) K.box(ax + dx, ay + .86, az, .012, .22, .012); K.emis(0);
    K.colBox(ax, az, .62, .32, 0, ay - 1, ay + .6);
  }
  // 獵戶棚: lean-to hunter's shed with pelts, a chopping block and a campfire
  {
    const hx = -226, hz = -258, y = H(hx, hz), yaw = Math.atan2(-228 - hx, -246 - hz);   // opens toward the trail
    K.sub(hx, y, hz, yaw, () => {
      K.style([.30, .21, .13], M.WOOD, .06);
      for (const p of [[-1.8, -1.3, 2.3], [1.8, -1.3, 2.3], [-1.8, 1.3, 1.6], [1.8, 1.3, 1.6]]) K.box(p[0], -.3, p[1] * -1, .16, p[2] + .3, .16);
      K.style(COL.straw, M.TILE, .06); K.face([-2.2, 2.35, 1.6], [2.2, 2.35, 1.6], [2.2, 1.45, -1.75], [-2.2, 1.45, -1.75], 0, 0, 4.4, 3.6);
      K.style([.26, .18, .12], M.WOOD, .07); for (let k = 0; k < 9; k++) K.box(-2 + k * .5, -.2, 1.35, .48, 2.4, .08);   // back planks
      K.style([.55, .42, .28], M.CLOTH, .1, 0, 3); K.face([-1.4, .9, 1.28], [-.5, .9, 1.28], [-.5, 2.0, 1.28], [-1.4, 2.0, 1.28]); K.style([.62, .58, .52], M.CLOTH, .1, 0, 3); K.face([.4, 1.0, 1.28], [1.3, 1.0, 1.28], [1.3, 1.9, 1.28], [.4, 1.9, 1.28]);
      K.style(COL.bark, M.WOOD, .05); K.lathe(1.2, -.1, -.4, [[.34, 0], [.32, .55], [0, .55]], 7);
      K.style([.45, .35, .25], M.WOOD, .05); for (let k = 0; k < 5; k++) K.box(-1.3 + k * .15, 0, .9, .12, .7, .12);
    });
    K.colBox(hx, hz, 2.2, 1.5, yaw, y - 1, y + 2.3);
    const fx = hx + Math.sin(yaw) * 3.2, fz = hz + Math.cos(yaw) * 3.2;
    campfire(fx, fz, .8, .9); FIRES.push({ x: fx, y: H(fx, fz) + .5, z: fz });
  }
  // 墨潭: a stone tortoise (贔屭) carrying the 「墨潭」 stele at the end of the pond path
  {
    const P0 = (RT.forest && RT.forest.pond) || { x: -196, z: -305, r: 9 };
    const bx = -187.6, bz = -300.4, y = H(bx, bz), yaw = Math.atan2(-165 - bx, -280 - bz);   // faces the arriving path
    K.sub(bx, y, bz, yaw, () => {
      K.style([.34, .36, .34], M.STONE, .05, 5); K.lathe(0, -.2, 0, [[1.25, 0], [1.3, .3], [1.05, .75], [.55, 1.0], [0, 1.05]], 10);
      K.lathe(0, .25, 1.35, [[.0, -.2], [.28, -.1], [.3, .15], [.18, .35], [0, .4]], 8);
      for (const p of [[-.9, .8], [.9, .8], [-.9, -.8], [.9, -.8]]) K.box(p[0], -.2, p[1], .34, .4, .44);
      K.style([.50, .51, .49], M.STONE, .04, 3); K.box(0, .8, -.1, .8, 1.75, .24);
      K.sweep([[-.4, 2.55, -.1], [0, 2.7, -.1], [.4, 2.55, -.1]], .24, .1, {});
    });
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    markerFace(atlasItem('墨潭', { v: true }), bx - Math.sin(yaw) * .1 + fx * .125, y + 1.75, bz - Math.cos(yaw) * .1 + fz * .125, yaw, .4, .82, [.85, .72, .35], 40);
    K.colCircle(bx, bz, 1.3, y - 1, y + 2.5);
    // (AD17) lily pads on the dark water and reed beds along the far bank
    for (let k = 0; k < 22; k++) {
      const a = hs('lily', k) * TAU, r = 2.5 + hs('lilr', k) * (P0.r - 4), x = P0.x + Math.cos(a) * r, z = P0.z + Math.sin(a) * r, s2 = .28 + hs('lils', k) * .3;
      K.style(k % 5 ? [.20, .36, .16] : [.26, .40, .18], M.PLAIN, .05);
      K.sub(x, .03, z, hs('lila', k) * TAU, () => K.lathe(0, 0, 0, [[s2, 0], [s2, .015], [0, .02]], 9));
      if (k % 6 === 0) { K.style([.92, .86, .90], M.PLAIN, .03); K.lathe(x + .08, .04, z, [[.09, 0], [.12, .07], [0, .1]], 6); }
    }
    K.style([.40, .46, .24], M.PLAIN, .08);
    for (let k = 0; k < 26; k++) {
      const a = -2.9 + hs('reed', k) * 3.4, rr = P0.r - .6 + hs('reedr', k) * 1.4, x0 = P0.x + Math.cos(a) * rr, z0 = P0.z + Math.sin(a) * rr;
      for (let j = 0; j < 7; j++) {
        const q = hs('rq' + k, j) * TAU, r2 = hs('rr' + k, j) * .5, px = x0 + Math.cos(q) * r2, pz = z0 + Math.sin(q) * r2, h = 1.0 + hs('rh' + k, j) * .9, yw = hs('ry' + k, j) * PI;
        const lx = Math.cos(yw) * .07, lz = Math.sin(yw) * .07, y0 = Math.min(H(px, pz), -.2), b = (hs('rb' + k, j) - .5) * .4;
        K.face([px - lx, y0, pz - lz], [px + lx, y0, pz + lz], [px + Math.cos(q) * b + lx * .15, h, pz + Math.sin(q) * b + lz * .15], [px + Math.cos(q) * b - lx * .15, h, pz + Math.sin(q) * b - lz * .15], 0, 0, 1, 1);
      }
    }
  }
  K.endChunk();
  K.beginChunk('route:forestB', { far: 650, farLow: 380 });
  // 虎嘯岩: a natural rock arch over the den entrance, bones inside, claw marks on the rock
  {
    const den = (RT.forest && RT.forest.den) || { x: -284, y: 14, z: -246, r: 13 };
    const ex = den.x + 14.2, ez = den.z - 1.2, ey = H(ex, ez), yaw = PI / 2;   // the entrance faces east (the den path)
    // (AD16) irregular stacked rock pillars leaning in, a toppled lintel and an overhanging tiger-head crag; big bone piles,
    // claw scores readable at 8 m, two braziers lit at dusk
    K.sub(ex, ey, ez, yaw, () => {
      for (const sx of [-1, 1]) {
        rockLump(sx * 3.7, 0, .2, 2.5, 2.7, 2.7, sx * .35, sx * .05);
        rockLump(sx * 3.35, 2.4, -.1, 2.1, 2.3, 2.4, -sx * .55, sx * .13);
        rockLump(sx * 2.95, 4.4, .15, 1.9, 1.6, 2.2, sx * .85, sx * .22);
      }
      K.sub(-.3, 5.7, 0, .12, () => { K.style(COL.rock, M.STONE, .07, 5); K.box(0, -.5, 0, 8.6, 1.4, 2.7, { ao0: .55 }); K.box(1.3, .7, -.3, 4.4, 1.0, 2.1); }, { tz: .09 });
      K.sub(.7, 6.9, .9, 0, () => {   // the tiger head looking east down the den path, nose dipped
        K.style([.46, .44, .40], M.STONE, .07, 5);
        K.box(0, 0, 0, 3.1, 2.1, 2.5, { ao0: .6 }); K.box(0, .25, 1.5, 1.9, 1.15, 1.5); K.box(0, -.55, 1.35, 1.7, .55, 1.3);
        for (const sx of [-1, 1]) { K.sub(sx * 1.15, 1.95, -.25, sx * .3, () => K.box(0, 0, 0, .75, .85, .6), { tz: -sx * .25 }); K.box(sx * .72, 1.35, 1.0, .95, .35, .5); }
        K.style([.10, .09, .08], M.PLAIN, .02); for (const sx of [-1, 1]) K.box(sx * .62, .95, 1.27, .42, .24, .06);
        K.box(0, -.12, 2.26, 1.1, .16, .06);
        K.style(COL.moss, M.PLAIN, .1); K.box(0, 2.08, -.2, 2.6, .12, 2.0);
      }, { tx: .22 });
      K.style(COL.moss, M.PLAIN, .1); K.box(0, 6.55, -.4, 7.8, .12, 2.1);
      // braziers
      for (const sx of [-1, 1]) { K.style(COL.timber, M.WOOD, .04); K.box(sx * 5.6, 0, 2.4, .16, 1.6, .16); K.style([.24, .20, .16], M.GOLD, .03, 1); K.lathe(sx * 5.6, 1.55, 2.4, [[.12, 0], [.34, .22], [.36, .32], [0, .32]], 8); K.style([1, .62, .25], M.FLAME, 0, 140); K.lathe(sx * 5.6, 1.82, 2.4, [[.24, 0], [.14, .34], [0, .62]], 6); }
    });
    for (const sx of [-1, 1]) { const lx = ex + 2.4, lz = ez + Math.sin(yaw) * sx * 5.6; K.light(lx, ey + 2.3, lz, 3.2, [1, .55, .2], 1.0, 'fire', true); FIRES.push({ x: lx, y: ey + 2, z: lz }); }
    for (const sx of [-1, 1]) K.colBox(ex - Math.cos(yaw) * sx * 3.5, ez + Math.sin(yaw) * sx * 3.5, 1.3, 1.35, yaw, ey - 1, ey + 6);
    for (const [dz, dy, sz] of [[3.6, 2.4, 1.9], [-3.2, 1.7, 1.7], [3.9, 4.1, 1.5], [-3.5, 3.6, 1.6]]) markerFace(atlasItem('', { kind: 'claw' }), ex + 1.45, ey + dy, ez + dz, PI / 2, sz, sz, [.13, .11, .10], 45);
    K.style(COL.bone, M.PLAIN, .06);
    for (let k = 0; k < 9; k++) {
      const a = hs('bone', k) * TAU, r = 3 + hs('boner', k) * 7, x = den.x + Math.sin(a) * r, z = den.z + Math.cos(a) * r, y = H(x, z);
      K.sub(x, y + .06, z, a, () => { K.box(0, 0, 0, .08, .08, .7 + hs('bl', k) * .5); K.lathe(0, 0, .45, [[.08, -.06], [.1, .02], [0, .08]], 5); if (k % 3 === 0) K.lathe(.3, 0, 0, [[.0, 0], [.16, .06], [.15, .2], [0, .26]], 7); });
    }
    for (const [px, pz] of [[ex - 2.2, ez + 1.6], [ex - 1.6, ez - 2.2], [den.x + 4, den.z + 5]]) {   // bone piles: skulls, ribs, long bones
      const y = H(px, pz);
      for (let k = 0; k < 7; k++) { const a = hs('bp' + px, k) * TAU, r = hs('bpr' + pz, k) * .7; K.sub(px + Math.sin(a) * r, y + .05 + (k % 3) * .07, pz + Math.cos(a) * r, a, () => K.box(0, 0, 0, .1, .1, .9 + hs('bpl', k) * .5)); }
      K.lathe(px + .3, y, pz - .2, [[.0, 0], [.27, .08], [.25, .3], [.14, .42], [0, .44]], 8);
      K.sub(px - .4, y + .05, pz + .3, hs('rib', px) * TAU, () => { for (let r = 0; r < 4; r++) K.sub(0, 0, r * .16 - .24, 0, () => K.lathe(0, 0, 0, [[.3, 0], [.32, .08], [.26, .2]], 7)); });
    }
  }
  // 鷹嘴脊: rope rail posts along the narrow ridge
  {
    const tr = (W.paths || []).find(p => p.id === 'xilinRoad');
    if (tr) {
      const pts = tr.pts, posts = [[], []];
      let acc = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], l = hyp(b[0] - a[0], b[2] - a[2]), dx = (b[0] - a[0]) / l, dz = (b[2] - a[2]) / l;
        for (let s = (4 - acc % 4); s < l; s += 4) {
          const x = a[0] + dx * s, z = a[2] + dz * s;
          if (z < -206 || z > -158) continue;
          for (let side = 0; side < 2; side++) { const sg = side ? 1 : -1, px = x - dz * sg * 2.3, pz = z + dx * sg * 2.3; posts[side].push([px, H(px, pz), pz]); }
        }
        acc += l;
      }
      for (const side of posts) {
        K.style([.32, .23, .15], M.WOOD, .06);
        for (const p of side) K.lathe(p[0], p[1] - .4, p[2], [[.09, 0], [.08, 1.45], [.05, 1.55], [0, 1.58]], 6);
        K.style([.60, .52, .34], M.WOOD, .05);
        for (let i = 0; i < side.length - 1; i++) {
          const a = side[i], b = side[i + 1]; if (hyp(b[0] - a[0], b[2] - a[2]) > 6) continue;
          const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + .78, (a[2] + b[2]) / 2];
          K.sweep([[a[0], a[1] + .95, a[2]], m, [b[0], b[1] + .95, b[2]]], .04, .04, {});
          XX.colliders.push({ x: (a[0] + b[0]) / 2, z: (a[2] + b[2]) / 2, hw: .08, hd: hyp(b[0] - a[0], b[2] - a[2]) / 2, yaw: Math.atan2(b[0] - a[0], b[2] - a[2]), bot: Math.min(a[1], b[1]) - 1, top: Math.max(a[1], b[1]) + 1, route: 1 }); nColB++;
        }
      }
    }
  }
  K.endChunk();
  // fallen logs (with colliders and a walkable top) and two glowing mushroom rings
  K.beginChunk('route:forestC', { far: 420, farLow: 260 });
  {
    const tr = (W.paths || []).find(p => p.id === 'xilinRoad'); let n = 0;
    if (tr && RT.forestMask) {
      const pts = tr.pts; let s = 0;
      for (let i = 0; i < pts.length - 1 && n < 9; i++) {
        const a = pts[i], b = pts[i + 1], l = hyp(b[0] - a[0], b[2] - a[2]), dx = (b[0] - a[0]) / l, dz = (b[2] - a[2]) / l;
        for (let t = 9; t < l - 6 && n < 9; t += 23) {
          const sg = (n % 2) ? 1 : -1, off = 5.2 + hs('log', n) * 2.5, x = a[0] + dx * t - dz * sg * off, z = a[2] + dz * t + dx * sg * off;
          const yaw = Math.atan2(dx, dz) + (hs('logy', n) - .5) * .9, len = 4.5 + hs('logl', n) * 2.5, r = .32 + hs('logr', n) * .16;
          const e1 = [x + Math.sin(yaw) * len / 2, z + Math.cos(yaw) * len / 2], e2 = [x - Math.sin(yaw) * len / 2, z - Math.cos(yaw) * len / 2];
          if (RT.trailDist(e1[0], e1[1]) < 1.6 || RT.trailDist(e2[0], e2[1]) < 1.6 || RT.forestMask(x, z) < .2 || W.isWater(x, z)) continue;
          const y = Math.min(H(e1[0], e1[1]), H(e2[0], e2[1]), H(x, z)) - r * .35;
          if (Math.abs(H(e1[0], e1[1]) - H(e2[0], e2[1])) > 1.6) continue;
          logH(x, y, z, yaw, len, r);
          XX.colliders.push({ x, z, hw: r * .95, hd: len / 2, yaw, bot: y - 1, top: y + r * 2, route: 1 }); nColB++;
          K.gRamp(x, z, r * .7, len / 2, yaw, y + r * 1.9, y + r * 1.9, 0);
          n++;
        }
      }
    }
  }
  for (const R0 of [[-150.5, -291, 1.7, 12], [-236, -213, 1.35, 10]]) {
    for (let k = 0; k < R0[3]; k++) {
      const a = k / R0[3] * TAU + hs('mu', k) * .4, rr = R0[2] * (.9 + hs('mur', k) * .25), x = R0[0] + Math.sin(a) * rr, z = R0[1] + Math.cos(a) * rr, y = H(x, z), s = .7 + hs('mus', k + R0[3]) * .6;
      K.style([.86, .84, .76], M.PLAIN, .05); K.lathe(x, y - .03, z, [[.025 * s, 0], [.02 * s, .16 * s], [0, .16 * s]], 5);
      K.style([.55, .86, .92], M.GLOW, 0, 0); K.emis(.55); K.lathe(x, y + .14 * s, z, [[.0, 0], [.09 * s, .01], [.08 * s, .04 * s], [0, .07 * s]], 6); K.emis(0);
      MUSH.push([x, y + .17 * s, z, s]);
    }
  }
  K.endChunk();
}
// ---- 選拔 plaza: 測靈碑, 比武台, the elder's table, 問心台, banners -------------------------------------------
const STELE_BANDS = [];   // world rects of the five rune bands (glow quads): {y, el}
const EL_NAMES = ['metal', 'wood', 'water', 'fire', 'earth'];
const EL_COL = { metal: [1.0, .86, .45], wood: [.45, 1.0, .55], water: [.4, .7, 1.0], fire: [1.0, .42, .22], earth: [.95, .72, .38] };
const EL_ZH = { metal: '金', wood: '木', water: '水', fire: '火', earth: '土' };
function buildPlaza() {
  const M = K.M, y0 = PLAZA_Y;
  K.beginChunk('route:plaza', { far: 1400 });
  // 測靈碑: 3.2 m jade-white stele on a lotus base, five rune bands (金木水火土 from the top)
  {
    const sx = STELE.x, sz = STELE.z, yaw = STELE.yaw === undefined ? PI : STELE.yaw, y = H(sx, sz);
    K.sub(sx, y, sz, yaw, () => {
      K.style([.50, .51, .49], M.STONE, .03, 3); K.box(0, -.4, 0, 2.2, .62, 1.3, { ao0: .7 });
      K.style([.80, .80, .76], M.PLAIN, .02);
      for (let k = 0; k < 12; k++) { const a = k / 12 * TAU; K.sub(Math.sin(a) * .78, .22, Math.cos(a) * .48, a, () => K.lathe(0, 0, 0, [[.0, 0], [.2, .08], [.16, .3], [0, .42]], 5), { tx: -.35 }); }   // lotus petals
      K.lathe(0, .2, 0, [[.9, 0], [.86, .3], [.62, .42], [0, .42]], 12);
      // (AD5) a carved spirit stele: weathered jade-grey stone body, raised frame, dark rune grooves (they glow only while
      // 測靈 runs — FX quads), a stepped plinth and a cloud-scroll crown with a pearl
      K.style([.38, .40, .38], M.STONE, .03, 3); K.box(0, .42, 0, 1.5, .2, .62, { ao0: .7 });
      K.style([.60, .66, .62], M.STONE, .03, 3); K.box(0, .6, 0, 1.05, 3.2, .36, { ao0: .75 });
      K.style([.70, .75, .70], M.STONE, .02, 3);
      for (const sx of [-1, 1]) K.box(sx * .47, .6, 0, .11, 3.2, .4);                 // side frame
      K.box(0, 3.7, 0, 1.15, .12, .42); K.box(0, .6, 0, 1.15, .1, .42);
      K.style([.56, .61, .57], M.STONE, .03, 3); K.box(0, 3.82, 0, 1.25, .16, .48);   // crown: stepped cap + cloud scrolls + pearl
      K.box(0, 3.98, 0, .9, .14, .4);
      for (const sx of [-1, 1]) K.lathe(sx * .38, 4.12, 0, [[.17, 0], [.2, .1], [.14, .24], [0, .28]], 8);
      K.style([.78, .82, .74], M.GOLD, .02, 0); K.lathe(0, 4.12, 0, [[.0, 0], [.13, .1], [.15, .24], [.1, .36], [0, .4]], 10);
      for (let k = 0; k < 5; k++) {
        const by = 3.35 - k * .62;
        K.style([.20, .22, .21], M.STONE, .02, 1);
        for (const fz of [.183, -.183]) K.face([-.4, by - .11, fz], [.4, by - .11, fz], [.4, by + .11, fz], [-.4, by + .11, fz]);
        K.style([.46, .40, .26], M.GOLD, .02, 0);
        for (const fz of [.184, -.184]) for (const ex of [-.36, .36]) K.face([ex - .02, by - .09, fz], [ex + .02, by - .09, fz], [ex + .02, by + .09, fz], [ex - .02, by + .09, fz]);
        STELE_BANDS.push({ y: y + by, el: EL_NAMES[k] });
      }
    });
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (let k = 0; k < 5; k++) markerFace(atlasItem(EL_ZH[EL_NAMES[k]]), sx + fx * .19 - Math.cos(yaw) * .32, y + 3.35 - k * .62, sz + fz * .19 + Math.sin(yaw) * .32, yaw, .2, .2, [.80, .64, .30], 40);
    markerFace(atlasItem('測靈'), sx + fx * .19, y + 3.585, sz + fz * .19, yaw, .34, .17, [.80, .64, .30], 40);
    K.colBox(sx, sz, 1.1, .66, yaw, y - 1, y + 4);
    STELE.y = y;
  }
  // 比武台: 16 m round dais, 1 m high, 太極 floor, steps north and south, four 「比武」 banners
  {
    const cx = RING.x, cz = RING.z, R = RING.r, top = RING.y, yb = top - 1, N = 32;
    K.style([.50, .51, .49], M.STONE, .03, 0);
    for (let k = 0; k < N; k++) {
      const a0 = k / N * TAU, a1 = (k + 1) / N * TAU;
      K.face([cx + Math.sin(a0) * R, yb - .8, cz + Math.cos(a0) * R], [cx + Math.sin(a1) * R, yb - .8, cz + Math.cos(a1) * R], [cx + Math.sin(a1) * R, top - .16, cz + Math.cos(a1) * R], [cx + Math.sin(a0) * R, top - .16, cz + Math.cos(a0) * R], k * R * TAU / N, 0, (k + 1) * R * TAU / N, 1.0, .65, 1);
    }
    K.style([.70, .69, .65], M.PLAIN, .02);
    for (let k = 0; k < N; k++) {
      const a0 = k / N * TAU, a1 = (k + 1) / N * TAU, Ro = R + .12;
      K.face([cx + Math.sin(a0) * Ro, top - .18, cz + Math.cos(a0) * Ro], [cx + Math.sin(a1) * Ro, top - .18, cz + Math.cos(a1) * Ro], [cx + Math.sin(a1) * Ro, top, cz + Math.cos(a1) * Ro], [cx + Math.sin(a0) * Ro, top, cz + Math.cos(a0) * Ro]);
    }
    // 太極 floor as a coloured polar grid (light / dark stone), outer band of slate
    const taiji = (u, v) => {   // u, v in [-1, 1]: true = dark
      const r = hyp(u, v); if (r > .86) return 2;
      const s = 1 / .86, x = u * s, z = v * s;
      if (hyp(x, z - .5) < .13) return 1; if (hyp(x, z + .5) < .13) return 0;
      if (hyp(x, z - .5) < .5) return 0; if (hyp(x, z + .5) < .5) return 1;
      return x < 0 ? 1 : 0;
    };
    const NR = 10, NA = 48, Ro = R + .12;
    for (let i = 0; i < NR; i++) for (let k = 0; k < NA; k++) {
      const r0 = i / NR * Ro, r1 = (i + 1) / NR * Ro, a0 = k / NA * TAU, a1 = (k + 1) / NA * TAU, rm = (r0 + r1) / 2 / Ro, am = (a0 + a1) / 2;
      const t = taiji(Math.sin(am) * rm, Math.cos(am) * rm);
      K.style(t === 2 ? [.46, .36, .24] : t === 1 ? [.12, .13, .15] : [.90, .89, .84], M.STONE, .02, 3);   // (AD5) high-contrast 太極 inlay, bronze outer band
      const P = (r, a) => [cx + Math.sin(a) * r, top + .002, cz + Math.cos(a) * r];
      K.face(P(r0, a0), P(r0, a1), P(r1, a1), P(r1, a0), 0, 0, 1, 1);
    }
    K.gCirc(cx, cz, Ro, top);
    XX.colliders.push({ x: cx, z: cz, r: Ro, bot: yb - 1, top: top - .08, route: 1 }); nColB++;
    for (const dir of [0, PI]) {   // step flights: 4 risers of .2 m
      const ex = cx + Math.sin(dir) * Ro, ez = cz + Math.cos(dir) * Ro;
      K.stepsBlock(ex, ez, dir, 3.2, yb, top, 4, .42, { drums: false });
    }
    const id = K.plaqueTry('比武', PST.pen);
    for (let k = 0; k < 4; k++) {
      const a = k * PI / 2 + PI / 4, bx = cx + Math.sin(a) * (R + 1.2), bz = cz + Math.cos(a) * (R + 1.2);
      K.banner(bx, H(bx, bz), bz, a + PI / 2, { col: [.68, .14, .10], h: 4.8, w: .85, len: 2.6, variant: id >= 0 ? 10 + id : 1 });
    }
  }
  // the elder's table: incense, the 名冊, a scroll; 問心台: a round stone with a bronze burner
  {
    const el = (RW.plaza && RW.plaza.elder) || { x: 0, z: 8 }, tx = el.x, tz = el.z - 2.2, y = H(tx, tz);
    K.sub(tx, y, tz, 0, () => {
      K.style([.40, .14, .09], M.WOOD, .03); K.box(0, .74, 0, 2.6, .08, .9);
      K.style([.28, .10, .07], M.WOOD, .03); for (const sx of [-1, 1]) K.box(sx * 1.15, 0, 0, .14, .74, .8);
      K.style(COL.gold, M.GOLD); K.box(0, .62, 0, 2.6, .04, .92);
      K.style([.86, .82, .70], M.PLAIN, .02); K.box(-.6, .82, 0, .55, .06, .38); K.style([.45, .16, .12], M.PLAIN); K.box(-.6, .81, 0, .57, .02, .4);
      K.style([.32, .27, .18], M.GOLD, .02, 1); K.lathe(.55, .82, 0, [[.1, 0], [.14, .1], [.12, .2], [0, .2]], 8);
      K.style([1, .6, .3], M.GLOW, 0, 255); K.emis(.8); for (const dx of [-.04, 0, .04]) K.box(.55 + dx, 1.0, 0, .01, .24, .01); K.emis(0);
      K.style([.86, .80, .62], M.PLAIN, .02); K.sub(.05, .86, .1, 0, () => K.lathe(0, 0, 0, [[.05, -.3], [.05, .3]], 6), { tz: PI / 2 });
    });
    K.colBox(tx, tz, 1.35, .5, 0, y - 1, y + .8);
    const wx = -20, wz = 4, wy = H(wx, wz);
    K.style([.50, .51, .48], M.STONE, .03, 3); K.lathe(wx, wy - .3, wz, [[1.25, 0], [1.25, .7], [1.1, .78], [0, .78]], 14);
    K.style([.30, .26, .17], M.GOLD, .02, 1); K.lathe(wx, wy + .48, wz, [[.28, 0], [.36, .2], [.3, .42], [.34, .46], [0, .46]], 10);
    K.style([1, .6, .3], M.GLOW, 0, 255); K.emis(.8); for (const dx of [-.06, 0, .06]) K.box(wx + dx, wy + .94, wz, .012, .3, .012); K.emis(0);
    K.gCirc(wx, wz, 1.2, wy + .48); K.colCircle(wx, wz, .45, wy - 1, wy + 1.1);
  }
  // 12 banners 「雲夢收徒」 round the plaza rim
  {
    const id = K.plaqueTry('雲夢收徒', PST.sect); let n = 0;
    const avoid = [[STELE.x, STELE.z, 5], [RING.x, RING.z, RING.r + 4], [-40.9, -11.9, 7], [-37, -3, 6], [0, -3, 4]];
    for (let k = 0; k < 36 && n < 12; k++) {
      const a = (k * 47 % 360) * PI / 180, R = 34, x = Math.sin(a) * R, z = Math.cos(a) * R;
      if (Math.abs(x) < 13 && z < 0) continue; if (z > -2 && Math.abs(x) < 30) continue;
      if (avoid.some(q => hyp(x - q[0], z - q[1]) < q[2])) continue;
      if (Math.abs(H(x, z) - y0) > .6) continue;
      K.banner(x, H(x, z), z, Math.atan2(-x, -z) + PI / 2, { col: [.92, .95, .97], h: 6.2, w: .95, len: 3.4, variant: id >= 0 ? 10 + id : 1 });
      n++;
    }
  }
  K.endChunk();
  // 寒潭觀景台: the old 寒潭階 head (lifted) becomes a balustraded viewing point over the cold-pool pit
  K.beginChunk('route:hantan', { far: 700 });
  {
    const P0 = W.pool || { x: -108, z: 176 }, cx = -33, cz = 104, d = Math.atan2(P0.x - cx, P0.z - cz), pts = [];
    for (let k = -5; k <= 5; k++) { const a = d + k * .14, x = cx + Math.sin(a) * 4.5, z = cz + Math.cos(a) * 4.5; pts.push([x, H(x, z), z]); }
    K.balustrade(pts, { h: 1.0, sp: 2.0, col: COL.rail, panel: COL.panel, sink: .6 });
    railColliders(pts, 4, 1.1);
    for (const p of [pts[0], pts[pts.length - 1]]) K.stoneLantern(p[0] + (cx - p[0]) * .15, H(p[0], p[2]), p[2] + (cz - p[2]) * .15, d, 1.1);
  }
  K.endChunk();
}

// ====================================================================================================
// 5. GL: carved markers (opaque, atlas text), FX quads (additive / multiply)
// ====================================================================================================
const MVS = `layout(location=0) in vec2 aQ; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB; layout(location=3) in vec4 iC; layout(location=4) in vec4 iD;
out vec3 vW; out vec2 vUV; flat out vec3 vN; flat out vec3 vCol;
void main(){ vec3 C=iA.xyz, U=vec3(iA.w,iB.x,iB.y), V=vec3(iB.z,iB.w,iC.x);
  vec3 N=normalize(cross(U,V)); vec3 w=C+U*aQ.x+V*aQ.y;
  vUV=vec2(mix(iC.y,iC.w,aQ.x*.5+.5), mix(iD.x,iC.z,aQ.y*.5+.5));
  vW=w; vN=N; vCol=iD.yzw; gl_Position=uVP*vec4(w,1.); }`;
const MFS = `in vec3 vW; in vec2 vUV; flat in vec3 vN; flat in vec3 vCol; out vec4 o; uniform sampler2D xrTex;
void main(){ if(vW.y<uClipY)discard;
  float a=texture(xrTex,vUV).a; if(a<.45)discard;
  vec3 N=normalize(vN); vec3 Vd=normalize(uCam-vW); if(dot(N,Vd)<0.)N=-N;
  float sh=treeSh1(vW,N); float toon=smoothstep(-.12,.32,dot(N,uL));
  vec3 c=vCol*(uAmb*(.62+.38*N.y)+uSunC*toon*sh*.9);
  o=vec4(fog(c,vW),1.); }`;
const FVS2 = `layout(location=0) in vec4 iA; layout(location=1) in vec4 iB; layout(location=2) in vec4 iC; layout(location=3) in vec4 iD;
uniform float xrT;
out vec2 vQ; out vec4 vCol; flat out vec4 vP; out vec3 vW; flat out float vLen;
void main(){
  int seg=gl_VertexID/6, cn=gl_VertexID-seg*6;
  vec2 cq[6]=vec2[6](vec2(0,-1),vec2(1,-1),vec2(1,1),vec2(0,-1),vec2(1,1),vec2(0,1));
  vec2 c=cq[cn]; vec2 q=vec2(-1.+2.*(float(seg)+c.x)/8.,c.y);
  int k=int(iA.w+.5); vec3 C=iA.xyz, U=iB.xyz, V=iC.xyz; float t=iB.w, sd=iC.w;
  if(k==7||k==8||k==9){ float s=iB.x; if(k==8){ float ph=sd*6.283;
      C+=vec3(sin(xrT*.31+ph*3.)*1.9+sin(xrT*.83+ph)*.5, .55+.45*sin(xrT*.47+ph*2.)+sin(xrT*1.3+ph*5.)*.15, cos(xrT*.27+ph*4.)*1.9+cos(xrT*.71+ph*2.)*.5); }
    vec3 tc=normalize(uCam-C+vec3(1e-4,0.,0.)); vec3 rt=cross(vec3(0.,1.,0.),tc); rt=length(rt)>1e-3?normalize(rt):vec3(1.,0.,0.); U=rt*s; V=cross(tc,rt)*s; }
  else if(k==3||k==4){ vec3 tc=normalize(C-uCam); vec3 side=cross(V,tc); float l=length(side); U=(l>1e-4?side/l:vec3(1.,0.,0.))*iB.x; }
  vec3 w=C+U*q.x+V*q.y;
  if(k==1){ w.y-=.22*(1.-q.x*q.x)+t*t*2.6; }
  if(k==0){ vec3 N=normalize(cross(U,V)); w+=N*sin(q.x*7.+xrT*2.3+sd)*.05*(q.y*.5+.5); }
  vQ=q; vCol=iD; vP=vec4(float(k),t,sd,length(U)*2.); vW=w; vLen=length(V)*2.;
  gl_Position=uVP*vec4(w,1.); }`;
const FFS2 = `in vec2 vQ; in vec4 vCol; flat in vec4 vP; in vec3 vW; flat in float vLen; out vec4 o; uniform highp sampler2D uSceneD; uniform float xrT; uniform float xrMul;
float xrLin(float d){return 2.*.08*5000./(5000.08-(d*2.-1.)*4999.92);}
float xrH(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float xrVN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(xrH(i),xrH(i+vec2(1,0)),f.x),mix(xrH(i+vec2(0,1)),xrH(i+vec2(1,1)),f.x),f.y);}
void main(){
  float sd=texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r;
  int k=int(vP.x+.5); float t=vP.y, seed=vP.z, wl=vP.w; vec2 q=vQ;
  float soft=clamp((xrLin(sd)-xrLin(gl_FragCoord.z))/(k==2?.25:k==10?12.:.6),0.,1.);
  if(soft<=0.)discard;
  if(xrMul>.5){ float r=length(q); float d=(1.-smoothstep(.25,1.,r))*vCol.a*soft; o=vec4(vec3(1.-d*.62),1.); return; }
  float a=0.; vec3 c=vCol.rgb;
  if(k==0){   // formation curtain
    float xm=(q.x*.5+.5)*wl, ym=(q.y*.5+.5)*vLen;
    float edge=(1.-smoothstep(.86,1.,abs(q.x)))*smoothstep(-1.,-.9,q.y)*(1.-smoothstep(.15,1.,q.y));
    float streak=pow(.5+.5*sin(xm*5.3+xrT*1.4+sin(xm*1.3-xrT*.7)*2.),7.);
    vec2 gp=vec2(xm/.34,ym/.34-xrT*.3); vec2 cell=floor(gp); vec2 f=fract(gp)-.5;
    float h=xrH(cell+seed); float rune=0.;
    if(h>.42){ for(int s=0;s<3;s++){ float hs=xrH(cell+seed+float(s)*7.13), hv=xrH(cell+seed+float(s)*3.71+1.), off=(hv-.5)*.5, len=.12+.22*hs;
      float st=hs<.5?(1.-smoothstep(.02,.045,abs(f.y-off)))*(1.-smoothstep(len-.03,len,abs(f.x))):(1.-smoothstep(.02,.045,abs(f.x-off)))*(1.-smoothstep(len-.03,len,abs(f.y)));
      rune=max(rune,st); } }
    rune*=.35+.4*(.5+.5*sin(xrT*2.+h*20.));
    float shim=.55+.45*sin(ym*3.-xrT*2.+xm*.8);
    float hole=abs(q.x)-t*1.3+.18*(xrH(vec2(floor(q.y*7.),seed))-.5)+.1;
    float burn=t>0.?exp(-max(hole,0.)*9.)*(1.-smoothstep(.8,1.,t)):0.;
    if(hole<0.&&t>0.)discard;
    a=edge*(.15*shim+.3*streak+.5*rune)+burn*1.6;
    a*=1.-smoothstep(.85,1.,t);
    c=mix(c,vec3(1.,.95,.8),.25*streak+.5*burn);
  }else if(k==1){ a=exp(-q.y*q.y*9.)*(1.-smoothstep(.0,1.,t))*(.8+.2*sin(xrT*5.+q.x*9.)); c*=1.4; }
  else if(k==3){ float y=q.y*.5+.5; a=exp(-q.x*q.x*4.5)*(smoothstep(0.,.08,y))*(1.-smoothstep(.35,1.,y))*(.8+.2*sin(y*30.-xrT*6.))*t; a+=exp(-q.x*q.x*30.)*(1.-y)*.6*t; }
  else if(k==4){ float y=q.y*.5+.5; a=exp(-q.x*q.x*2.6)*smoothstep(0.,.25,y)*(1.-smoothstep(.55,1.,y))*t*(.8+.2*sin(xrT*.6+seed*9.+q.x*2.)); float dust=step(.985,xrH(floor(vec2(q.x*30.,y*60.-xrT*1.5)+seed))); a+=dust*.5*t*exp(-q.x*q.x*2.); }
  else if(k==5){ float r=length(q); a=exp(-pow((r-.93)*26.,2.))*.9+exp(-pow((r-.86)*60.,2.))*.4*(.5+.5*sin(atan(q.y,q.x)*24.+xrT*3.)); a*=t*(.8+.2*sin(xrT*4.)); }
  else if(k==6){ a=(1.-smoothstep(.55,1.,abs(q.x)))*(1.-smoothstep(.3,1.,abs(q.y)))*t; a+=exp(-dot(q,q)*1.5)*.25*t; }
  else if(k==10){   // (AD7) a thin cloud band drifting across the stair face (seen from the town; fades near the climber / edge-on)
    float xm=(q.x*.5+.5)*wl; float n1=xrVN(vec2(xm*.03+xrT*.015+seed,q.y*1.2+seed*3.)), n2=xrVN(vec2(xm*.09-xrT*.03,q.y*2.6+seed*7.));
    a=(1.-smoothstep(.2,1.,abs(q.y+(n1-.5)*.7)))*(1.-smoothstep(.62,1.,abs(q.x)))*(.2+.8*smoothstep(.3,.78,n1*.65+n2*.35));
    vec3 vd=normalize(vW-uCam); a*=smoothstep(.12,.45,abs(vd.z))*smoothstep(35.,110.,distance(uCam,vW)); }
  else { float r2=dot(q,q); a=exp(-r2*(k==8?7.:4.)); if(k==8)a*=.25+.75*pow(.5+.5*sin(xrT*2.1+seed*40.),2.); }
  a*=vCol.a*soft; if(a<.003)discard;
  o=vec4(c*a,1.); }`;
let mProg = null, mVAO = null, mIB = null, mTex = null, mData = null, mN = 0;
let fProg = null, fVAO = null, fIB = null, fData = null, fN = 0, fMulN = 0;
const FXMAX = 420;
function initMarkersGL() {
  if (!MK.length) return;
  const cv = paintAtlas();
  gl.activeTexture(gl.TEXTURE7); mTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, mTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
  mProg = program(MVS, MFS, 'xrMark');
  mVAO = gl.createVertexArray(); gl.bindVertexArray(mVAO);
  attr(0, buf(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])), 2, 8, 0);
  mData = new Float32Array(MK.length * 16);
  mIB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, mIB); gl.bufferData(gl.ARRAY_BUFFER, mData.byteLength, gl.DYNAMIC_DRAW);
  for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(1 + k); gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, 64, k * 16); gl.vertexAttribDivisor(1 + k, 1); }
  gl.bindVertexArray(null);
}
function initFxGL() {
  fProg = program(FVS2, FFS2, 'xrFx');
  fVAO = gl.createVertexArray(); gl.bindVertexArray(fVAO);
  fData = new Float32Array(FXMAX * 16);
  fIB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, fIB); gl.bufferData(gl.ARRAY_BUFFER, fData.byteLength, gl.DYNAMIC_DRAW);
  for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 64, k * 16); gl.vertexAttribDivisor(k, 1); }
  gl.bindVertexArray(null);
}
function drawMarkers(refl) {
  if (refl || !mProg || !BLD.cfg.markers) return;
  const cam = S.cam.pos; let n = 0;
  for (const m of MK) {
    const dx = m.x - cam[0], dy = m.y - cam[1], dz = m.z - cam[2]; if (dx * dx + dy * dy + dz * dz > m.far * m.far) continue;
    if (!XX.sphereVisible(m.x, m.y, m.z, Math.max(hyp(m.ux, m.uy, m.uz), hyp(m.vx, m.vy, m.vz)) + .1)) continue;
    const o = n * 16;
    mData[o] = m.x; mData[o + 1] = m.y; mData[o + 2] = m.z; mData[o + 3] = m.ux; mData[o + 4] = m.uy; mData[o + 5] = m.uz; mData[o + 6] = m.vx; mData[o + 7] = m.vy;
    mData[o + 8] = m.vz; mData[o + 9] = m.u0; mData[o + 10] = m.v0; mData[o + 11] = m.u1; mData[o + 12] = m.v1; mData[o + 13] = m.c[0]; mData[o + 14] = m.c[1]; mData[o + 15] = m.c[2];
    n++;
  }
  BLD.stats.markers = n; if (!n) return;
  gl.useProgram(mProg); setCommon(mProg);
  XX.bindTex(mTex, 7); gl.uniform1i(mProg.u('xrTex'), 7);
  gl.bindBuffer(gl.ARRAY_BUFFER, mIB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, mData, 0, n * 16);
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -4);
  gl.bindVertexArray(mVAO); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
  gl.disable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(0, 0);
}
drawMarkers.label = 'route:markers';

// ---- fx state + API ----------------------------------------------------------------------------------
let CLK = 0;
const PILLARS = [], FLASH = [], BANDG = [0, 0, 0, 0, 0], BANDT = [0, 0, 0, 0, 0];
const RINGS = { x: RING.x, z: RING.z, r: RING.r, y: RING.y, on: false, k: 0 };
RINGS.active = function (on) { RINGS.on = !!on; return RINGS.on; };
BLD.ring = RINGS;
BLD.stele = {
  // glow(el, k): light rune band el ('metal'|'wood'|'water'|'fire'|'earth' or 0..4; 'all') to k 0..1 (eases ~0.4 s)
  glow(el, k) {
    k = clamp(+k || 0, 0, 1.5); if (el === 'all' || el == null) { for (let i = 0; i < 5; i++) BANDT[i] = k; return; }
    const i = typeof el === 'number' ? el | 0 : EL_NAMES.indexOf(el); if (i < 0 || i > 4) return;
    if (k >= .5 && BANDT[i] < .5 && STELE.y !== undefined) PILLARS.push({ x: STELE.x, y: STELE.y, z: STELE.z, c: EL_COL[EL_NAMES[i]], t: 0, life: 2.6 });   // the root answers: a light pillar from the stele (2 s rise)
    BANDT[i] = k;
  },
  get pos() { return { x: STELE.x, y: STELE.y || PLAZA_Y, z: STELE.z, yaw: STELE.yaw === undefined ? PI : STELE.yaw }; }
};
function chime(freqs, dur, gain) {
  try {
    if (typeof S === 'undefined' || !S.sfx) return;
    AC = AC || new AudioContext(); const t = AC.currentTime, g = AC.createGain(); g.connect(AC.destination);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain || .12, t + .01); g.gain.exponentialRampToValueAtTime(.0005, t + dur);
    for (const f of freqs) { const o = AC.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.connect(g); o.start(t); o.stop(t + dur + .05); }
  } catch (e) { /* audio optional */ }
}
function sparks(x, y, z, n, col, sp, up, g) {
  try { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = sp * (.3 + Math.random()); spawnPart(x, y, z, Math.cos(a) * v, up * (.4 + Math.random()), Math.sin(a) * v, Math.random() < .3 ? [1, 1, 1] : col, .03 + Math.random() * .04, 1, .6 + Math.random() * .7, 5); parts[parts.length - 1].g = g == null ? 0 : g; } } catch (e) { /* particles optional */ }
}
function fxBarrierBreak(id) {
  const b = BAR[id]; if (!b) return;
  const n = b.gate ? 70 : 44;
  for (let i = 0; i < n; i++) { const q = Math.random(), x = lerp(b.a[0], b.b[0], q), z = lerp(b.a[1], b.b[1], q); sparks(x, b.y + Math.random() * b.h, z, 1, b.hue, 2.2, 1.6, -1.2); }
  FLASH.push({ x: (b.a[0] + b.b[0]) / 2, y: b.y + b.h * .5, z: (b.a[1] + b.b[1]) / 2, s: b.len * .7, c: b.hue, t: 0, life: .9 });
  chime(b.gate ? [523.3, 659.3, 784, 1046.5] : [659.3, 987.8, 1318.5], b.gate ? 2.6 : 1.6, .09);
}
BLD.fx = {
  // a duellist yields: white puff, a soft flash and falling motes
  yield(x, y, z) { try { puff(x, y + .1, z, 10, 1.4, [.92, .92, .9]); } catch (e) { } sparks(x, y + 1.1, z, 18, [.9, .95, 1], 1.2, 1.4, -.6); FLASH.push({ x, y: y + 1, z, s: 1.6, c: [.85, .92, 1], t: 0, life: .7 }); },
  barrierBreak: fxBarrierBreak,
  // element-coloured light pillar (測靈: the candidate's root shows), ~2.6 s
  pillar(x, z, el) { const c = EL_COL[el] || (Array.isArray(el) ? el : [.8, .9, 1]); const y = XX.groundY ? XX.groundY(x, z, (PLAZA_Y || 150) + 3) : H(x, z); PILLARS.push({ x, y, z, c, t: 0, life: 2.6 }); sparks(x, y + .4, z, 26, c, 1.6, 3.2, -2.5); chime([392, 587.3], 1.8, .06); },
  petals(x, z) {
    try { const y = XX.groundY ? XX.groundY(x, z, (PLAZA_Y || 150) + 3) : H(x, z); for (let i = 0; i < 46; i++) { const a = Math.random() * TAU, r = Math.random() * 6; spawnPart(x + Math.cos(a) * r, y + 5 + Math.random() * 4, z + Math.sin(a) * r, (Math.random() - .5) * .8, -.6 - Math.random() * .5, (Math.random() - .5) * .8, Math.random() < .5 ? [1, .78, .84] : [.98, .9, .92], .07 + Math.random() * .05, .7, 4 + Math.random() * 2.5, 1); } } catch (e) { }
  },
  // the great bell of the sect (synthesised bronze strike: inharmonic partials, long decay)
  bell() { chime([110, 220 * 1.003, 293.7, 440 * 1.21, 660 * .99], 5.5, .16); }
};
// fireflies / god rays: fixed sites
const FFLY = [], RAYS = [];
function fxSites() {
  const F = RW.forest || {}, cl = F.clearings || [];
  for (const c of cl) {
    if (c.id === 'camp') continue;
    for (let k = 0; k < 10; k++) { const a = hs(c.id, k) * TAU, r = c.r * (.4 + .9 * hs(c.id, k + 40)); const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; FFLY.push([x, H(x, z) + .6, z, hs(c.id, k + 80)]); }
    if (c.id !== 'pond') for (let k = 0; k < 2; k++) { const a = hs(c.id, 7 + k) * TAU, x = c.x + Math.cos(a) * c.r * .3, z = c.z + Math.sin(a) * c.r * .3; RAYS.push([x, H(x, z), z, hs(c.id, 9 + k), c.r * .45 + 2]); }
  }
  // along the trail: every ~16 m a firefly swarm off to the side, a ray where the canopy opens
  try {
    const tr = (W.roads || []).find(r => r.id === (F.trail || 'xilinRoad'));
    if (tr && tr.pts) {
      let acc = 0;
      for (let i = 1; i < tr.pts.length; i++) {
        const a = tr.pts[i - 1], b = tr.pts[i], l = hyp(b[0] - a[0], b[1] - a[1]); acc += l;
        if (acc < 16) continue; acc = 0;
        const s = (hs('tr', i) < .5 ? -1 : 1) * (5 + 6 * hs('tr', i + 3)), nx = -(b[1] - a[1]) / (l || 1), nz = (b[0] - a[0]) / (l || 1);
        const x = b[0] + nx * s, z = b[1] + nz * s;
        if (RW.forestMask(x, z) > .3) { FFLY.push([x, H(x, z) + .7, z, hs('tr', i + 9)]); if (hs('ray', i) < .35) RAYS.push([b[0], H(b[0], b[1]), b[1], hs('ray', i + 1), 4]); }
      }
    }
  } catch (e) { XX.logErr('route:fxSites', e); }
}
function dayK() { const t = (typeof S !== 'undefined' && isFinite(S.tod)) ? S.tod : 12; return sst(5.6, 7.2, t) * (1 - sst(17.6, 19.0, t)); }
function nightK() { const t = (typeof S !== 'undefined' && isFinite(S.tod)) ? S.tod : 12; return Math.max(sst(18.2, 19.8, t), 1 - sst(4.6, 6.0, t)); }
const FX_BLOB = [];   // filled by the figure pass each frame: [x, y, z, r, a]
function fxPut(n, k, x, y, z, ux, uy, uz, t, vx, vy, vz, seed, r, g, b, a) {
  if (n >= FXMAX) return n; const o = n * 16;
  fData[o] = x; fData[o + 1] = y; fData[o + 2] = z; fData[o + 3] = k; fData[o + 4] = ux; fData[o + 5] = uy; fData[o + 6] = uz; fData[o + 7] = t;
  fData[o + 8] = vx; fData[o + 9] = vy; fData[o + 10] = vz; fData[o + 11] = seed; fData[o + 12] = r; fData[o + 13] = g; fData[o + 14] = b; fData[o + 15] = a;
  return n + 1;
}
const FACE_BANDS = [[-6, 58, -146, 70, 5.5, 1.3], [4, 110, -110, 62, 4.8, 4.1]];   // x, y, z, half width, half height, seed (in front of the rock at that height)
function fxDraw() {
  if (!fProg || !BLD.cfg.fx || !BLD.cfg.enabled) return;
  const cam = S.cam.pos, cx = cam[0], cz = cam[2], q = qTier(), day = dayK(), night = nightK();
  let n = 0;
  // barriers: curtain, rope, post glows
  for (const b of BAR_LIST) {
    if (b.t >= 1) continue;
    const mx = (b.a[0] + b.b[0]) / 2, mz = (b.a[1] + b.b[1]) / 2, d = hyp(mx - cx, mz - cz);
    if (d > 120 || !XX.sphereVisible(mx, b.y + b.h / 2, mz, b.len / 2 + b.h)) continue;
    const hx = (b.b[0] - b.a[0]) / 2, hz = (b.b[1] - b.a[1]) / 2, c = b.hue, al = (b.gate ? .75 : .62) * (1 - .35 * day);
    n = fxPut(n, 0, mx, b.y + b.h / 2 + (b.gate ? .05 : .02), mz, hx, 0, hz, b.t, 0, b.h / 2, 0, b.seed, c[0], c[1], c[2], al);
    if (!b.gate) {
      n = fxPut(n, 1, mx, b.y + 1.12, mz, hx, 0, hz, b.t, 0, .07, 0, b.seed, c[0], c[1], c[2], .55);
      for (const e of [b.a, b.b]) n = fxPut(n, 7, e[0], b.y + 2.3, e[1], .55, 0, 0, 0, 0, 0, 0, b.seed, c[0], c[1], c[2], (.5 + .4 * night) * (1 - b.t));
    }
  }
  // ring + stele bands + pillars + flashes
  if (RINGS.k > .01 && hyp(RINGS.x - cx, RINGS.z - cz) < 150) n = fxPut(n, 5, RINGS.x, RINGS.y + .03, RINGS.z, RINGS.r + .15, 0, 0, RINGS.k, 0, 0, RINGS.r + .15, 0, 1, .82, .45, .8);
  if (STELE.y !== undefined) {
    const yaw = STELE.yaw === undefined ? PI : STELE.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), ux = Math.cos(yaw) * .5, uz = -Math.sin(yaw) * .5;
    for (let i = 0; i < 5; i++) if (BANDG[i] > .01 && STELE_BANDS[i]) {
      const c = EL_COL[EL_NAMES[i]], y = STELE_BANDS[i].y;
      for (const s of [1, -1]) n = fxPut(n, 6, STELE.x + fx * .2 * s, y, STELE.z + fz * .2 * s, ux, 0, uz, BANDG[i], 0, .16, 0, i, c[0], c[1], c[2], .9);
      n = fxPut(n, 7, STELE.x + fx * .4, y, STELE.z + fz * .4, .9, 0, 0, 0, 0, 0, 0, i, c[0], c[1], c[2], .35 * BANDG[i]);
    }
  }
  for (const p of PILLARS) {
    const k = sst(0, .25, p.t) * (1 - sst(p.life - .8, p.life, p.t));
    n = fxPut(n, 3, p.x, p.y + 9, p.z, 1.2, 0, 0, k, 0, 9, 0, 0, p.c[0], p.c[1], p.c[2], .9);
    n = fxPut(n, 7, p.x, p.y + .3, p.z, 2.4, 0, 0, 0, 0, 0, 0, 0, p.c[0], p.c[1], p.c[2], .6 * k);
  }
  for (const f of FLASH) { const k = 1 - f.t / f.life; n = fxPut(n, 7, f.x, f.y, f.z, f.s * (1 + .4 * (1 - k)), 0, 0, 0, 0, 0, 0, 0, f.c[0], f.c[1], f.c[2], k * k * .9); }
  // forest: god rays by day, fireflies + mushrooms at dusk / night
  const inF = cx < -50 && cz < -30 && cz > -370 && cx > -330;
  if (inF) {
    if (BLD.cfg.godRays && q >= 1 && day > .05) {
      const sunUp = 1;
      let nr = 0;
      for (const r of RAYS) { if (nr >= 12) break; const d = hyp(r[0] - cx, r[2] - cz); if (d > 95 || d < 3) continue; if (!XX.sphereVisible(r[0], r[1] + 9, r[2], 12)) continue; n = fxPut(n, 4, r[0], r[1] + 9, r[2], r[4], 0, 0, day * sunUp * (1 - sst(70, 95, d)), .5, 10, .3, r[3], 1, .92, .7, .22); nr++; }
    }
    if (night > .05) {
      const dmax = q === 0 ? 40 : 60;
      if (BLD.cfg.fireflies) for (const f of FFLY) { const dx = f[0] - cx, dz = f[2] - cz; if (dx * dx + dz * dz > dmax * dmax) continue; for (let j = 0; j < (q === 0 ? 2 : 4); j++) n = fxPut(n, 8, f[0], f[1], f[2], .16, 0, 0, 0, 0, 0, 0, f[3] + j * .173, .8, 1, .5, 1.3 * night); }
      for (const m of MUSH) { const dx = m[0] - cx, dz = m[2] - cz; if (dx * dx + dz * dz > 50 * 50) continue; n = fxPut(n, 7, m[0], m[1] + .05, m[2], .45 * m[3], 0, 0, 0, 0, 0, 0, 0, .35, .85, 1, .45 * night); }
    }
  }
  // (AD7) two thin cloud bands across the stair face (y ≈ 60 and 112), for the views from the town / 望鎮台 / the camp
  if (BLD.cfg.fx && cz < -40 && hyp(cx, cz + 120) < 700) {
    const tint = lerp(.07, .26, day) + .04 * (1 - night);
    for (const B of FACE_BANDS) {
      if (!XX.sphereVisible(B[0], B[1], B[2], B[3])) continue;
      for (let j = 0; j < 2; j++) n = fxPut(n, 10, B[0] + j * 9 - 4, B[1] + j * 3.5, B[2] - j * 6, B[3], 0, 0, 0, 0, B[4], 0, B[5] + j * 2.7, tint * .96, tint, tint * 1.06, .8 - .25 * j);
    }
  }
  for (const f of FIRES) { const dx = f.x - cx, dz = f.z - cz; if (dx * dx + dz * dz > 60 * 60) continue; n = fxPut(n, 7, f.x, f.y + .2, f.z, 1.6, 0, 0, 0, 0, 0, 0, 0, 1, .55, .22, .22 + .5 * night); }
  fN = n; BLD.stats.fx = n;
  if (!n && !FX_BLOB.length) return;
  // camera right / up for billboards
  gl.useProgram(fProg); setCommon(fProg);
  gl.uniform1f(fProg.u('xrT'), CLK);
  gl.enable(gl.BLEND); gl.depthMask(false); gl.bindVertexArray(fVAO); gl.bindBuffer(gl.ARRAY_BUFFER, fIB);
  if (FX_BLOB.length) {   // blob shadows (multiply) first, after the opaque scene
    let m = 0; const base = n;
    for (const s of FX_BLOB) { if (base + m >= FXMAX) break; fxPut(base + m, 2, s[0], s[1] + .04, s[2], s[3], 0, 0, 0, 0, 0, s[3], 0, 0, 0, 0, s[4]); m++; }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, fData, base * 16, m * 16);
    gl.uniform1f(fProg.u('xrMul'), 1); gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 48, m);
  }
  if (n) {
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, fData, 0, n * 16);
    gl.uniform1f(fProg.u('xrMul'), 0); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 48, n);
  }
  gl.depthMask(true);
}
fxDraw.label = 'route:fx';
function fxTick(dt) {
  CLK += dt;
  for (let i = PILLARS.length - 1; i >= 0; i--) { PILLARS[i].t += dt; if (PILLARS[i].t >= PILLARS[i].life) PILLARS.splice(i, 1); }
  for (let i = FLASH.length - 1; i >= 0; i--) { FLASH[i].t += dt; if (FLASH[i].t >= FLASH[i].life) FLASH.splice(i, 1); }
  for (let i = 0; i < 5; i++) BANDG[i] += (BANDT[i] - BANDG[i]) * (1 - Math.exp(-dt * 6));
  RINGS.k += ((RINGS.on ? 1 : 0) - RINGS.k) * (1 - Math.exp(-dt * 3));
  for (const b of BAR_LIST) {
    if (b.anim > 0) { b.t = Math.min(1, b.t + dt / .9); if (b.t >= 1) b.anim = 0; }
    else if (b.anim < 0) { b.t = Math.max(0, b.t - dt / .6); if (b.t <= 0) b.anim = 0; }
  }
  // embers over the camp fires (cheap: one every ~0.25 s near the camera)
  if (Math.random() < dt * 4) for (const f of FIRES) { const dx = f.x - S.cam.pos[0], dz = f.z - S.cam.pos[2]; if (dx * dx + dz * dz < 30 * 30) { try { spawnPart(f.x + (Math.random() - .5) * .3, f.y + .4, f.z + (Math.random() - .5) * .3, (Math.random() - .5) * .3, 1 + Math.random(), (Math.random() - .5) * .3, [1, .6, .25], .025, 1, 1.2, 5); parts[parts.length - 1].g = -1.2; } catch (e) { } } }
}

// ====================================================================================================
// 6. figure batch XX.route.fig — the town folk rig + combat poses, items, glow, hit flash; ink outline
// ====================================================================================================
// spec / fields: {look, x, y, z, yaw, anim, animT, scale, glow:[r,g,b,a], hit, alpha, vis, head}
//   look: comma tokens — the town folk look tokens (woman, oldman, colours, douli, beard, staff, spear, sabre, ...)
//         plus: sword, sabre, spear, staff, fan, daggers2, flyingSword, topknot, headband, veil, mask, monkCap, robe, sect, outer
//   anim: a name (ANIM key) or id; animT: seconds since the move started (auto-advances; set 0 to restart)
//   attacks (atk1/atk2/atk3/leapSlam/throw): windup 0–0.6 s, strike 0.6–0.75 s, recover 0.75–1.1 s
const FANIM = { idle: 0, walk: 1, talk: 2, bow: 3, wave: 4, swing: 5, sit: 13, nod: 16, cheer: 17,
  guard: 18, run: 19, atk1: 20, atk2: 21, atk3: 22, cast: 23, dodge: 24, hurt: 25, kneel: 26, block: 27, leapSlam: 28, throw: 29, bowFist: 30, sitDefeated: 31, cheer2: 32 };
const B2 = { SWORD: 1, SABRE: 2, FAN: 4, DAGR: 8, DAGL: 16, FLYSW: 32, SPEARF: 64, VEIL: 128, MASK: 256, MONK: 512, SHEATH: 1024 };
const FIG_POSE = `
    tP=0.; tY=0.; hP=0.; aLp=.05; aRp=.05; aLr=.06; aRr=-.06; lLp=0.; lRp=0.; sk=0.; dy=0.;
    float brr=sin(uTime*1.9+iB.w)*.02;
    if(an<18.5){ aRp=.95+brr; aRr=-.32; aLp=.55; aLr=.38; lLp=.32; lRp=-.22; tY=-.3; dy=-.06; tP=.06; hY-=.2; }
    else if(an<19.5){ float w=sin(t*10.5); lLp=w*.8; lRp=-w*.8; aLp=-w*.65; aRp=w*.65; dy=abs(cos(t*10.5))*.07; tP=.2; sk=w*.12; }
    else if(an<20.5){ aRp=mix(mix(.95,2.7,wu),.35,stk); aRp=mix(aRp,.95,rc); aRr=-.3-.4*wu*(1.-stk); tY=-.3+.55*wu-1.0*stk+.45*rc; tP=.06+.25*stk*(1.-rc); lLp=.32+.35*stk*(1.-rc); lRp=-.22-.2*stk*(1.-rc); fz=.35*stk*(1.-rc); aLp=.55; aLr=.38; dy=-.06; }
    else if(an<21.5){ aRp=mix(mix(.95,.35,wu),1.6,stk); aRp=mix(aRp,.95,rc); aRr=-.3+.15*stk; tY=-.3+.5*wu-.75*stk+.25*rc; tP=.06+.2*stk*(1.-rc); lLp=.32+.6*stk*(1.-rc); lRp=-.22-.35*stk*(1.-rc); fz=.65*stk*(1.-rc)-.12*wu*(1.-stk); aLp=.3; aLr=.9*stk*(1.-rc)+.3; dy=-.06-.08*stk*(1.-rc); }
    else if(an<22.5){ aRp=1.55*wu; aRr=-1.25*wu; tY=-.6*wu*(1.-stk)+6.2832*stk*(1.-rc)+(1.-.0)*0.; aLp=.4; aLr=1.1*wu; dy=-.1*wu+.12*stk*(1.-rc); lLp=.3; lRp=-.3; if(u>.75){ aRp=mix(1.55,.95,rc); aRr=mix(-1.25,-.32,rc); tY=-.3*rc; } }
    else if(an<23.5){ float pu=.5+.5*sin(u*7.); aLp=1.35+.08*pu; aRp=1.35+.08*pu; aLr=-.25; aRr=.25; hP=-.08; tP=-.05; lLp=.2; lRp=-.15; dy=-.03; }
    else if(an<24.5){ float k=sin(clamp(u/.45,0.,1.)*3.1416); tP=.45*k; dy=-.32*k; lLp=1.0*k; lRp=.25*k; aLp=.8*k; aRp=.6*k; fx=-.9*k; tY=.3*k; }
    else if(an<25.5){ float k=exp(-u*5.)*(1.-smoothstep(.0,.04,-u)); tP=-.38*k; hP=-.35*k; aLp=.5*k+.1; aRp=.4*k+.1; aLr=.5*k; aRr=-.5*k; fz=-.18*k; dy=-.04*k; }
    else if(an<26.5){ dy=-.47; lLp=1.55; lRp=-.05; sk=.9; tP=.18; hP=.15; aLp=.35; aRp=.85; aRr=-.15; }
    else if(an<27.5){ aRp=1.25; aRr=-.95; aLp=1.05; aLr=.75; tP=-.08; lLp=.32; lRp=-.28; tY=-.15; dy=-.07; }
    else if(an<28.5){ float up=sin(clamp(u/.7,0.,1.)*3.1416); dy=1.15*up*(1.-stk); aRp=mix(mix(.9,2.9,wu),.25,stk); aRp=mix(aRp,.95,rc); aLp=mix(1.,2.6,wu)*(1.-stk)+.4*stk; lLp=.6*up+.7*stk*(1.-rc); lRp=.4*up-.2*stk; tP=.1+.45*stk*(1.-rc); sk=.4*up; dy-=.22*stk*(1.-rc); }
    else if(an<29.5){ aRp=mix(mix(.4,-.9,wu),1.7,stk); aRp=mix(aRp,.5,rc); aRr=-.25; tY=.5*wu-.9*stk+.4*rc; tP=.25*stk*(1.-rc); lLp=.4*stk; lRp=-.3*stk; aLp=.9*wu*(1.-stk)+.3; }
    else if(an<30.5){ float k=smoothstep(0.,.35,u)*(1.-smoothstep(1.6,2.,u)*.0); aLp=1.22*k+.05; aRp=1.22*k+.05; aLr=-.62*k+.06; aRr=.62*k-.06; tP=.22*smoothstep(.2,.6,u)*(1.-smoothstep(1.2,1.6,u)); hP=.15*k; }
    else if(an<31.5){ dy=-.76; lLp=1.45; lRp=1.25; sk=1.25; tP=-.28; hP=.28+.06*sin(t*.8); aLp=-.55; aRp=-.5; aLr=.25; aRr=-.25; }
    else { float s=abs(sin(t*6.)); aLr=2.5+.3*s; aRr=-2.5-.3*s; dy=s*.08; hP=-.12; }
`;
let FIG = null;
function figMesh(kit) {
  const m = kit.mesh();
  const pos = Array.from(m.pos), nor = Array.from(m.nor), inf = Array.from(m.inf), idx = Array.from(m.idx);
  const v = (p, n, part, slot, b2) => { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); inf.push(part, slot, -b2, 0); return pos.length / 3 - 1; };
  const tube = (part, slot, b2, a, b, r0, r1, n, flat) => {
    n = n || 4; const base = pos.length / 3; let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = hyp(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let ux = 0, uy = 1, uz = 0; if (Math.abs(ty) > .9) { ux = 1; uy = 0; }
    let sx = ty * uz - tz * uy, sy = tz * ux - tx * uz, sz = tx * uy - ty * ux; const sl = hyp(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const wx = ty * sz - tz * sy, wy = tz * sx - tx * sz, wz = tx * sy - ty * sx;
    for (const [p, r] of [[a, r0], [b, r1]]) for (let i = 0; i <= n; i++) { const q = i / n * TAU + PI / n, c = Math.cos(q), s = Math.sin(q) * (flat || 1), nx = sx * c + wx * s, ny = sy * c + wy * s, nz = sz * c + wz * s; v([p[0] + nx * r, p[1] + ny * r, p[2] + nz * r], [sx * Math.cos(q) + wx * Math.sin(q), sy * Math.cos(q) + wy * Math.sin(q), sz * Math.cos(q) + wz * Math.sin(q)], part, slot, b2); }
    for (let i = 0; i < n; i++) { const q = base + i; idx.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1); }
    const ca = v(a, [-tx, -ty, -tz], part, slot, b2), cb = v(b, [tx, ty, tz], part, slot, b2);
    for (let i = 0; i < n; i++) { idx.push(ca, base + i + 1, base + i); idx.push(cb, base + n + 1 + i, base + n + 2 + i); }
  };
  const quad = (part, slot, b2, a, b, c, d) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2]; let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = hyp(nx, ny, nz) || 1; const n = [nx / l, ny / l, nz / l]; const i0 = v(a, n, part, slot, b2), i1 = v(b, n, part, slot, b2), i2 = v(c, n, part, slot, b2), i3 = v(d, n, part, slot, b2); idx.push(i0, i1, i2, i0, i2, i3); };
  const hx = -.245, hy = .83, hz = .03;   // right hand
  // sword: grip, guard, blade (blade along local +Z, slightly raised)
  tube(8, 10, B2.SWORD, [hx, hy, hz - .1], [hx, hy + .01, hz + .1], .02, .02, 4);
  tube(8, 7, B2.SWORD, [hx - .08, hy + .01, hz + .11], [hx + .08, hy + .01, hz + .11], .018, .018, 4);
  tube(8, 6, B2.SWORD, [hx, hy + .012, hz + .12], [hx, hy + .05, hz + .98], .022, .004, 4, .3);
  sphere8(hx, hy - .005, hz - .12, .026, 8, B2.SWORD);
  // sabre (dao): broad curved blade
  tube(8, 10, B2.SABRE, [hx, hy, hz - .1], [hx, hy + .01, hz + .1], .022, .022, 4);
  tube(8, 7, B2.SABRE, [hx - .06, hy + .01, hz + .1], [hx + .06, hy + .01, hz + .1], .022, .022, 4);
  tube(8, 6, B2.SABRE, [hx, hy + .015, hz + .12], [hx, hy + .06, hz + .55], .045, .04, 4, .22);
  tube(8, 6, B2.SABRE, [hx, hy + .06, hz + .55], [hx, hy + .16, hz + .88], .04, .006, 4, .22);
  // forward spear (held level)
  tube(8, 5, B2.SPEARF, [hx, hy, hz - .75], [hx, hy + .06, hz + 1.55], .02, .02, 4);
  tube(8, 6, B2.SPEARF, [hx, hy + .06, hz + 1.55], [hx, hy + .08, hz + 1.85], .034, .003, 4, .4);
  sphere8(hx, hy + .06, hz + 1.53, .045, 8, B2.SPEARF);
  // fan (closed ribs + open paper)
  tube(8, 5, B2.FAN, [hx, hy - .02, hz], [hx, hy + .02, hz + .1], .015, .015, 3);
  for (let k = 0; k < 4; k++) { const a0 = -.75 + k * .375, a1 = a0 + .375, r = .3; quad(8, 7, B2.FAN, [hx, hy, hz + .05], [hx + Math.sin(a0) * r, hy + Math.cos(a0) * r * .3, hz + .05 + Math.cos(a0) * r], [hx + Math.sin(a1) * r, hy + Math.cos(a1) * r * .3, hz + .05 + Math.cos(a1) * r], [hx, hy + .001, hz + .051]); quad(8, 7, B2.FAN, [hx, hy + .001, hz + .051], [hx + Math.sin(a1) * r, hy + Math.cos(a1) * r * .3, hz + .05 + Math.cos(a1) * r], [hx + Math.sin(a0) * r, hy + Math.cos(a0) * r * .3, hz + .05 + Math.cos(a0) * r], [hx, hy, hz + .05]); }
  // daggers (right / left hands)
  tube(8, 6, B2.DAGR, [hx, hy, hz + .05], [hx, hy + .02, hz + .36], .02, .003, 4, .35); tube(8, 10, B2.DAGR, [hx, hy, hz - .06], [hx, hy, hz + .05], .018, .018, 4);
  tube(9, 6, B2.DAGL, [-hx, hy, hz + .05], [-hx, hy + .02, hz + .36], .02, .003, 4, .35); tube(9, 10, B2.DAGL, [-hx, hy, hz - .06], [-hx, hy, hz + .05], .018, .018, 4);
  // sheath on the back (flying-sword users / swordsmen)
  tube(1, 10, B2.SHEATH, [.16, .78, -.2], [-.24, 1.62, -.19], .032, .028, 4);
  // flying sword (part 10: hovers by the right shoulder, glows; slot 15)
  tube(10, 15, B2.FLYSW, [0, -.45, 0], [0, .45, 0], .026, .004, 4, .3);
  tube(10, 7, B2.FLYSW, [-.07, -.32, 0], [.07, -.32, 0], .016, .016, 3);
  // veil (帷帽: brim + gauze), mask, monk cap
  tube(2, 4, B2.VEIL, [0, 1.79, -.01], [0, 1.8, -.01], .26, .26, 9);
  tube(2, 16, B2.VEIL, [0, 1.79, -.01], [0, 1.36, -.01], .25, .28, 9);
  quad(2, 6, B2.MASK, [-.085, 1.58, .118], [.085, 1.58, .118], [.085, 1.71, .114], [-.085, 1.71, .114]);
  tube(2, 4, B2.MONK, [0, 1.66, -.005], [0, 1.77, -.005], .122, .1, 7);
  function sphere8(x, y, z, r, n, b2) { tube(8, 7, b2, [x, y - r, z], [x, y + r, z], r, r, 4); }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), inf: new Float32Array(inf), idx: new Uint32Array(idx) };
}
function figVS(kitVS) {
  // the town pose block (anims 0..17), re-used verbatim so ambient folk and route figures move alike
  let townPose = '';
  const i0 = kitVS.indexOf('    float tP=old'), i1 = kitVS.indexOf('    if((bits&65536u)');
  if (i0 > 0 && i1 > i0) townPose = kitVS.slice(i0, i1);
  else townPose = `    float tP=0., tY=0., hP=0., hY=clamp(iB.w,-1.1,1.1), aLp=.05, aRp=.05, aLr=.06, aRr=-.06, lLp=0., lRp=0., sk=0., dy=0.;\n`;
  return `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec4 aInf;
layout(location=3) in vec4 iA; layout(location=4) in vec4 iB; layout(location=5) in vec4 iC; layout(location=6) in vec4 iD; layout(location=7) in vec4 iE; layout(location=8) in vec4 iF;
uniform float xrOut;
out vec3 vW; out vec3 vN; flat out vec3 vCol; flat out float vEm; flat out vec4 vGl; flat out vec2 vHA; flat out float vGz;
vec3 rx(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x,v.y*c-v.z*s,v.y*s+v.z*c);}
vec3 rz(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x*c-v.y*s,v.x*s+v.y*c,v.z);}
vec3 ry(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x*c+v.z*s,v.y,-v.x*s+v.z*c);}
void main(){
  uint bits=uint(iC.w+.5), b2=uint(iF.z+.5);
  float rq=aInf.z; uint exc=uint(aInf.w+.5);
  bool on=rq<-.5?((b2&uint(-rq+.5))!=0u):((rq<.5||(bits&uint(rq+.5))!=0u)&&((bits&exc)==0u));
  int part=int(aInf.x+.5), slot=int(aInf.y+.5); float an=iB.y, t=uTime+iB.z*0.+iA.x*.37+iA.z*.21;
  vec3 p=aPos, n=aNor;
  // (AD2) bent normals: blend the box faces' normals toward the radial direction from the limb / body axis (head: from its
  // centre) so the rigid folk parts shade like cloth and flesh, not flat boxes; the ink outline also closes at the corners
  if(part<=7){ vec3 rd=part==2?aPos-vec3(0.,1.62,0.):vec3(aPos.x-(part==3?.19:part==4?-.19:0.),0.,aPos.z); float rl=length(rd); if(rl>.01) n=normalize(aNor*.55+rd/rl*.45); }
  bool old=(bits&2097152u)!=0u, longR=(bits&1u)!=0u;
  float g=iD.w; if(part==1||part==7||(part==0&&slot!=10)){ p.x*=g; p.z*=mix(1.,g,.7); }
  if(part==3||part==4||part==8||part==9){ p.x+=sign(p.x+1e-4)*(g-1.)*.17; }
  float fz=0., fx=0.;
  float hY=clamp(iB.w,-1.1,1.1);
  float u=iB.z, wu=smoothstep(0.,.6,u), stk=smoothstep(.6,.75,u), rc=smoothstep(.75,1.1,u);
${townPose.replace(/hY=clamp\(iB\.w,-1\.1,1\.1\), /, '')}
  if(an>17.5){
${FIG_POSE}
  }
  vec3 hip=vec3(0.,.95,0.);
  if(part==10){ float bob=sin(uTime*2.3+iA.x)*.06; p=ry(p,uTime*.0)+vec3(-.55,1.75+bob,-.25); if(an>19.5&&an<22.5){ p=vec3(aPos.x,aPos.z,-aPos.y)+vec3(-.25,1.25,.4+1.1*stk*(1.-rc)); } n=n; }
  if(part==3||part==9){ vec3 sh=vec3(.19,1.42,0.); p=sh+rz(rx(p-sh,-aLp),aLr); n=rz(rx(n,-aLp),aLr); }
  if(part==4||part==8){ vec3 sh=vec3(-.19,1.42,0.); p=sh+rz(rx(p-sh,-aRp),aRr); n=rz(rx(n,-aRp),aRr); }
  if(part==5||part==6){ float a=part==5?lLp:lRp; vec3 hp=vec3(0.,.95,0.); p=hp+rx(p-hp,-a); n=rx(n,-a); }
  if(part==7){ p=hip+rx(p-hip,-sk*.8); n=rx(n,-sk*.8); }
  if(part==2){ vec3 nk=vec3(0.,1.5,0.); p=nk+ry(rx(p-nk,hP),hY); n=ry(rx(n,hP),hY); }
  if(part==1||part==2||part==3||part==4||part==8||part==9){ p=hip+ry(rx(p-hip,tP),tY); n=ry(rx(n,tP),tY); }
  p.y+=dy; p.z+=fz; p.x+=fx;
  n=normalize(n);
  if(xrOut>.5) p+=n*(.022/max(iB.x,.3));
  p*=iB.x; vec3 w=iA.xyz+ry(p,iA.w); vN=ry(n,iA.w); vW=w;
  vec3 c1=iC.xyz, c2=iD.xyz;
  vec3 col=slot==0?c1:slot==1?c2:slot==2?vec3(.86,.68,.54):slot==3?(old?vec3(.80,.79,.76):vec3(.06,.055,.05)):slot==4?vec3(.62,.52,.32):
    slot==5?vec3(.34,.24,.15):slot==6?vec3(.70,.72,.76):slot==7?vec3(.88,.85,.78):slot==8?vec3(.66,.13,.09):slot==9?vec3(.80,.40,.24):slot==10?vec3(.07,.07,.075):
    slot==11?vec3(1.,.42,.16):slot==12?vec3(.66,.62,.54):slot==13?(((bits&2u)!=0u)?c2:c1):slot==14?(((bits&4194304u)!=0u)?vec3(.66,.13,.09):c2*.8):slot==15?(iE.a>.01?iE.rgb:vec3(.6,.9,1.)):slot==16?vec3(.92,.92,.9):vec3(.13,.11,.09);
  vCol=col; vEm=slot==11?1.:slot==15?1.4:slot==6?.06:0.; vGl=iE; vHA=iF.xy; vGz=slot==16?1.:0.;
  vec4 cp=uVP*vec4(w,1.);
  if(xrOut>.5) cp.z+=.00025*cp.w;
  gl_Position=on?cp:vec4(2.,2.,2.,1.);
}`;
}
const FIGFS = `in vec3 vW; in vec3 vN; flat in vec3 vCol; flat in float vEm; flat in vec4 vGl; flat in vec2 vHA; flat in float vGz; out vec4 o; uniform float xrOut; uniform float xrLamp;
void main(){
  if(vW.y<uClipY)discard;
  if(vGz>.5){ if(xrOut>.5)discard; ivec2 q=ivec2(gl_FragCoord.xy)&1; if(q.x==q.y)discard; }
  if(vHA.y<.995){ vec2 f=floor(gl_FragCoord.xy); float d=fract(sin(dot(f,vec2(12.9898,78.233)))*43758.5453); if(d>vHA.y)discard; }
  vec3 N=normalize(vN); vec3 Vd=normalize(uCam-vW);
  if(xrOut>.5){ if(dot(N,Vd)>.05)discard; o=vec4(fog(vec3(.035,.03,.04)+vGl.rgb*vGl.a*.6,vW),1.); return; }
  if(dot(N,Vd)<0.)N=-N;
  float sh=treeSh(vW,N); float ndl=dot(N,uL); float toon=smoothstep(-.1,.38,ndl);
  vec3 am=uAmb*(.62+.38*N.y);
  vec3 col=vCol*(am+uSunC*toon*sh*.88);
  float rim=pow(1.-max(dot(N,Vd),0.),3.);
  col+=rim*uHor*.2;
  col+=vCol*vEm*(.35+2.*xrLamp);
  col+=vGl.rgb*vGl.a*(.1+1.3*rim);
  col=mix(col,vec3(1.,.96,.9),clamp(vHA.x,0.,1.)*.75);
  o=vec4(fog(col,vW),1.);
}`;
const FIGS = [];          // slot array (null = free)
const FIGBY = {};
let figSeq = 1;
function lookBits(look) {
  const kit = FIG && FIG.kit; const t = String(look || '').split(',').map(s => s.trim()).filter(Boolean), has = k => t.indexOf(k) >= 0;
  let L = { bits: 0, c1: [.5, .5, .5], c2: [.3, .3, .3], g: 1 };
  const t2 = t.map(k => k === 'old' ? 'oldman' : k);
  try { L = kit.parseLook({ look: t2.join(','), role: has('robe') || has('sect') ? 'sect' : '' }); } catch (e) { }
  // colours: town palette + a few route ones, in token order (first = robe, second = trim / under-robe)
  if (!has('sect') && !has('patched')) { const C = kit ? kit.COLS : {}; const cs = t.map(k => C[k] || XCOL[k]).filter(Boolean); if (cs.length) { L.c1 = cs[0]; if (cs.length > 1) L.c2 = cs[1]; } }
  const BB = kit ? kit.bits : {}; let bits = L.bits, b2 = 0;
  if (has('sword')) { b2 |= B2.SWORD | B2.SHEATH; } if (has('sabre')) { b2 |= B2.SABRE; bits &= ~(BB.SABRE || 0); }
  if (has('spear')) { b2 |= B2.SPEARF; bits &= ~(BB.SPEAR || 0); } if (has('fan')) b2 |= B2.FAN; if (has('daggers2')) b2 |= B2.DAGR | B2.DAGL;
  if (has('flyingSword')) b2 |= B2.FLYSW | B2.SHEATH; if (has('sheath')) b2 |= B2.SHEATH;
  if (has('veil')) b2 |= B2.VEIL; if (has('mask')) b2 |= B2.MASK; if (has('monkCap')) { b2 |= B2.MONK; bits &= ~(BB.TOPKNOT || 0) & ~(BB.BUN || 0); }
  if (has('topknot') && BB.TOPKNOT) bits = (bits | BB.TOPKNOT) & ~(BB.BUN || 0); if (has('headband') && BB.HEADBAND) bits |= BB.HEADBAND;
  if ((has('robe') || !(has('short') || has('patched'))) && BB.LONG) bits |= BB.LONG;   // (AD2) route people wear long robes unless told otherwise
  if (b2 & (B2.VEIL | B2.MONK)) bits &= ~((BB.TOPKNOT || 0) | (BB.BUN || 0));
  return { bits, b2, c1: L.c1, c2: L.c2, g: L.g };
}
const XCOL = { lilac: [.62, .52, .74], silver: [.74, .75, .78], gold: [.80, .62, .26], red: [.62, .16, .12], green: [.30, .46, .30], purple: [.40, .28, .52], crimson: [.55, .10, .14] };
function animNum(a) { if (typeof a === 'number' && isFinite(a)) return a; const v = FANIM[a]; return v === undefined ? 0 : v; }
// figures.md §7: a figure whose who / look resolves to a figKit look draws with the v2 rig once baked; everything else stays folk
function figKey(f) {
  const K = XX.figKit; let key = null; try { key = K && K.ok ? K.resolve(f.who, f.look) : null; } catch (e) { key = null; }
  if (!f.fk || f.fk.key !== key) f.fk = { key, st: null, L: null };
  if (key && BLD.cfg.figRig === 'v2' && K.ready) { try { K.bake(key); } catch (e) { } }
}
const FKEYS = ['x', 'y', 'z', 'yaw', 'scale', 'hit', 'alpha', 'head', 'cmb'];      // hoisted: no per-call array (fig QA F4); cmb = 1: duelling (guard arms while moving)
function figApply(f, s) {
  if (!s) return;
  let rk = false;
  if (s.who !== undefined && s.who !== f.who) { f.who = s.who || null; rk = true; }
  if (s.look !== undefined && s.look !== f.look) { f.look = s.look; const L = lookBits(s.look); f.bits = L.bits; f.b2 = L.b2; f.c1 = L.c1; f.c2 = L.c2; f.g = L.g; rk = true; }
  if (rk || !f.fk) figKey(f);
  for (let i = 0; i < FKEYS.length; i++) { const k = FKEYS[i], v = s[k]; if (v !== undefined && isFinite(+v)) f[k] = +v; }
  if (s.vis !== undefined) f.vis = !!s.vis;
  if (s.glow !== undefined) { const g = s.glow; if (g && g.length >= 3) { f.gl[0] = +g[0] || 0; f.gl[1] = +g[1] || 0; f.gl[2] = +g[2] || 0; f.gl[3] = g.length > 3 ? +g[3] || 0 : 1; } else f.gl[3] = 0; }
  if (s.anim !== undefined) { const a = animNum(s.anim); if (a !== f.anim) { f.anim = a; f.animT = 0; } }
  if (s.animT !== undefined && isFinite(+s.animT)) f.animT = +s.animT;
  if (s.c1 && s.c1.length === 3) f.c1 = s.c1; if (s.c2 && s.c2.length === 3) f.c2 = s.c2;
}
const FIGAPI = BLD.fig = {
  add(spec) {
    spec = spec || {};
    let slot = FIGS.indexOf(null); if (slot < 0) slot = FIGS.length;
    const f = { id: 'f' + (figSeq++), slot, who: null, fk: null, look: null, bits: 0, b2: 0, c1: [.5, .5, .5], c2: [.3, .3, .3], g: 1, x: 0, y: 0, z: 0, yaw: 0, scale: 1, anim: 0, animT: 0, hit: 0, alpha: 1, head: 0, cmb: 0, vis: true, gl: [0, 0, 0, 0],
      d2: .5, fd: .5, blob: [0, 0, 0, 0, 0] };      // every per-frame field exists from the start (stable shape, double fields: no per-frame boxing)
    figApply(f, Object.assign({ look: spec.look || '' }, spec));
    if (spec.y === undefined) { try { f.y = XX.groundY(f.x, f.z, H(f.x, f.z) + 200); } catch (e) { f.y = H(f.x, f.z); } }
    FIGS[slot] = f; FIGBY[f.id] = f; FIGAPI.count = FIGS.filter(Boolean).length;
    return f.id;
  },
  set(id, fields) { const f = FIGBY[id]; if (!f) return false; figApply(f, fields); return true; },
  remove(id) { const f = FIGBY[id]; if (!f) return false; FIGS[f.slot] = null; delete FIGBY[id]; FIGAPI.count = FIGS.filter(Boolean).length; return true; },
  get(id) { return FIGBY[id] || null; },
  count: 0,
  ANIM: FANIM
};
let figProg = null, figVAO = null, figIB = null, figData = null, figN = 0, figCount = 0;
const FIG_SORT = [];
const byD2 = (a, b) => a.d2 - b.d2;
function initFigGL() {
  const kit = XX.town && XX.town.folkKit; if (!kit) { XX.logErr('route:fig', new Error('town folkKit missing — figures disabled')); return; }
  FIG = { kit };
  figProg = program(figVS(kit.VS), FIGFS, 'xrFig');
  const m = figMesh(kit); figN = m.idx.length;
  figVAO = gl.createVertexArray(); gl.bindVertexArray(figVAO);
  attr(0, buf(m.pos), 3, 12, 0); attr(1, buf(m.nor), 3, 12, 0); attr(2, buf(m.inf), 4, 16, 0);
  const eb = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
  figData = new Float32Array(BLD.cfg.figMax * 24);
  figIB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, figIB); gl.bufferData(gl.ARRAY_BUFFER, figData.byteLength, gl.DYNAMIC_DRAW);
  for (let k = 0; k < 6; k++) { gl.enableVertexAttribArray(3 + k); gl.vertexAttribPointer(3 + k, 4, gl.FLOAT, false, 96, k * 16); gl.vertexAttribDivisor(3 + k, 1); }
  gl.bindVertexArray(null);
  BLD.stats.figTris = figN / 3;
  figV2Init();
  // re-resolve looks of figures added before the kit existed
  for (const f of FIGS) if (f) { const lk = f.look; f.look = null; figApply(f, { look: lk }); }
}
function figTick(dt) {
  for (const f of FIGS) { if (!f) continue; f.animT += dt; if (f.hit > 0) f.hit = Math.max(0, f.hit - dt * 4); }
  const K = XX.figKit; if (K && K.ready && BLD.cfg.figRig === 'v2') { try { K.tick(dt); } catch (e) { } }
}
// v2 rig (46 figKit): init lazily in game mode only (#dev stays pristine), then queue bakes for every known key
function figV2Init() {
  const K = XX.figKit; if (!K || !K.ok || K.ready || BLD.cfg.figRig !== 'v2' || !XX.game) return;
  if (!K.init()) return;
  for (const f of FIGS) if (f) figKey(f);          // looks of live figures first, then every known look (spec §1.2)
  try { for (const k of K.keys()) if (k.indexOf('tok:') !== 0) K.bake(k); } catch (e) { }
}
const FIG_V2 = [];
function figDraw(refl) {
  if (refl || !figProg || !BLD.cfg.figs || !BLD.cfg.enabled) { if (!refl) FX_BLOB.length = 0; return; }
  const cam = S.cam.pos, fd = qTier() === 0 ? BLD.cfg.figDistLow : BLD.cfg.figDist, max = BLD.cfg.figMax;
  FIG_SORT.length = 0; FX_BLOB.length = 0;
  for (const f of FIGS) {
    if (!f || !f.vis || f.alpha <= .01) continue;
    const dx = f.x - cam[0], dz = f.z - cam[2], d2 = dx * dx + dz * dz; if (d2 > fd * fd) continue;
    if (!XX.sphereVisible(f.x, f.y + .9 * f.scale, f.z, 1.6 * f.scale + 1)) continue;
    f.d2 = d2; FIG_SORT.push(f);
  }
  if (FIG_SORT.length > max) FIG_SORT.sort(byD2);
  const K = XX.figKit, v2 = !!(K && BLD.cfg.figRig === 'v2' && XX.game);
  if (v2 && !K.ready) figV2Init();
  const v2on = v2 && K.ok && K.ready;
  let n = 0, m = 0; FIG_V2.length = 0;
  for (const f of FIG_SORT) {
    if (n + m >= max) break;
    if (f.d2 < 45 * 45) FX_BLOB.push(f.blob), f.blob[0] = f.x, f.blob[1] = f.y, f.blob[2] = f.z, f.blob[3] = ((f.fk && f.fk.L && f.fk.L.d.blob) || .55) * f.scale, f.blob[4] = .55 * f.alpha * (1 - sst(30, 45, Math.sqrt(f.d2)));
    if (v2on && f.fk && f.fk.key && K.isBaked(f.fk.key)) { FIG_V2.push(f); m++; continue; }
    const o = n * 24;
    figData[o] = f.x; figData[o + 1] = f.y; figData[o + 2] = f.z; figData[o + 3] = f.yaw;
    figData[o + 4] = f.scale; figData[o + 5] = f.anim; figData[o + 6] = f.animT; figData[o + 7] = f.head;
    figData[o + 8] = f.c1[0]; figData[o + 9] = f.c1[1]; figData[o + 10] = f.c1[2]; figData[o + 11] = f.bits;
    figData[o + 12] = f.c2[0]; figData[o + 13] = f.c2[1]; figData[o + 14] = f.c2[2]; figData[o + 15] = f.g;
    figData[o + 16] = f.gl[0]; figData[o + 17] = f.gl[1]; figData[o + 18] = f.gl[2]; figData[o + 19] = f.gl[3];
    figData[o + 20] = f.hit; figData[o + 21] = f.alpha; figData[o + 22] = f.b2; figData[o + 23] = 0;
    n++;
  }
  figCount = n + m; BLD.stats.figDrawn = n + m; BLD.stats.figs = FIGAPI.count; BLD.stats.figV2 = m;
  if (m) { let k = 0; try { k = K.draw(FIG_V2, m, false); } catch (e) { k = 0; } BLD.stats.figTrisV2 = K.stats.tris; if (!K.ok && k === 0) { /* kit failed this frame: next frame everything goes folk */ } }
  if (!n) return;
  gl.useProgram(figProg); setCommon(figProg);
  let lamp = 0; try { lamp = XX.town && XX.town.lamp ? XX.town.lamp() : nightK(); } catch (e) { }
  gl.uniform1f(figProg.u('xrLamp'), lamp);
  gl.bindVertexArray(figVAO); gl.bindBuffer(gl.ARRAY_BUFFER, figIB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, figData, 0, n * 24);
  gl.uniform1f(figProg.u('xrOut'), 0); gl.drawElementsInstanced(gl.TRIANGLES, figN, gl.UNSIGNED_INT, 0, n);
  gl.uniform1f(figProg.u('xrOut'), 1); gl.drawElementsInstanced(gl.TRIANGLES, figN, gl.UNSIGNED_INT, 0, n);
}
figDraw.label = 'route:fig';

// ====================================================================================================
// 7. forest undergrowth: ferns / bushes / grass tufts — one instanced draw, rebuilt per 8 m camera move
// ====================================================================================================
const UG = { x0: -320, z0: -360, x1: -56, z1: -40, cell: 8, nx: 0, nz: 0, start: null, cnt: null, data: null, inst: null, n: 0, lx: 1e9, lz: 1e9, lq: -1 };
const UVS = `layout(location=0) in vec3 aF; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB;
out vec3 vW; out vec3 vN; out float vT; flat out vec3 vCol;
void main(){
  float k=aF.x, t=aF.y, sd=aF.z; int ty=int(iB.y+.5); float sc=iB.x, seed=iB.w;
  float nf=ty==2?7.:6.; float a=iA.w+k/nf*6.2832+sin(seed*17.+k*3.1)*.35;
  vec2 dir=vec2(sin(a),cos(a));
  float L, hgt, wid, out0;
  if(ty==0){ L=.95+.25*sin(seed*9.+k); hgt=.55; wid=.13; out0=.08; }
  else if(ty==1){ L=.72+.2*sin(seed*7.+k*2.); hgt=.85; wid=.24; out0=.15; }
  else { L=.62+.3*fract(seed*13.+k*.37); hgt=1.; wid=.028; out0=.03; }
  float r=out0+t*L*(ty==2?.28:.95);
  float y=ty==2?t*L*hgt:sin(t*(ty==0?2.1:1.6))*hgt*L*.75;
  float w=wid*(ty==2?(1.-t):sin(min(t*3.1416*.95+.15,3.1416)))*sd;
  vec2 side=vec2(dir.y,-dir.x);
  vec3 p=vec3(dir.x*r+side.x*w, y, dir.y*r+side.y*w);
  float sway=(sin(uTime*1.7+iA.x*.31+iA.z*.27+k)*.06+sin(uTime*2.9+seed*11.)*.025)*t*t*(ty==2?1.6:1.);
  p.x+=sway*uWind.x*(.6+uWind.z); p.z+=sway*uWind.y*(.6+uWind.z);
  p*=sc; vec3 wp=iA.xyz+p;
  vW=wp; vT=t; vN=normalize(vec3(dir.x*.45,1.,dir.y*.45));
  float tn=iB.z; vCol=ty==0?mix(vec3(.16,.30,.10),vec3(.24,.36,.12),tn):ty==1?mix(vec3(.11,.22,.10),vec3(.18,.28,.12),tn):mix(vec3(.30,.38,.14),vec3(.40,.42,.18),tn);
  gl_Position=sc>.01?uVP*vec4(wp,1.):vec4(2.,2.,2.,1.);
}`;
const UFS = `in vec3 vW; in vec3 vN; in float vT; flat in vec3 vCol; out vec4 o; uniform vec4 uOccP;
void main(){
  if(vW.y<uClipY)discard;
  { vec3 dc=vW-uCam; float occ=smoothstep(1.6,3.4,length(dc)); vec3 sg=uOccP.xyz-uCam; float L2=dot(sg,sg);
    if(uOccP.w>.5&&L2>1.){ float tt=clamp(dot(dc,sg)/L2,0.,1.); occ=min(occ,max(smoothstep(.45,1.3,length(dc-sg*tt)),smoothstep(.8,.95,tt))); }
    if(occ<.999&&fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453)>occ)discard; }   // AD1: fronds by the camera dither out
  vec3 N=normalize(vN); float sh=treeSh1(vW,N);
  float ndl=max(dot(N,uL),0.)*.75+.25;
  vec3 c=vCol*(mix(.45,1.,vT))*(uAmb*.95+uSunC*ndl*sh*.75);
  c+=vCol*uSunC*sh*.12*vT;
  o=vec4(fog(c,vW),1.);
}`;
let uProg = null, uVAO = null, uIB = null, uIdxN = 0;
function ugBuild() {
  UG.nx = Math.ceil((UG.x1 - UG.x0) / UG.cell); UG.nz = Math.ceil((UG.z1 - UG.z0) / UG.cell);
  const all = []; UG.start = new Int32Array(UG.nx * UG.nz); UG.cnt = new Int32Array(UG.nx * UG.nz);
  for (let j = 0; j < UG.nz; j++) for (let i = 0; i < UG.nx; i++) {
    const c = j * UG.nx + i; UG.start[c] = all.length / 8;
    const cx = UG.x0 + (i + .5) * UG.cell, cz = UG.z0 + (j + .5) * UG.cell;
    const m0 = RW.forestMask(cx, cz); if (m0 <= .02 && RW.forestMask(cx - 3, cz - 3) <= .02 && RW.forestMask(cx + 3, cz + 3) <= .02) continue;
    const tries = 22;
    for (let k = 0; k < tries; k++) {
      const x = cx + (hs('ux', c * 31 + k) - .5) * UG.cell, z = cz + (hs('uz', c * 31 + k) - .5) * UG.cell;
      const m = RW.forestMask(x, z); if (m < .12 || hs('ud', c * 31 + k) > m * .85) continue;
      const td = RW.trailDist ? RW.trailDist(x, z) : 99; if (td < 2.2) continue;
      const y = H(x, z); if (!(y > .3)) continue;
      if (distToLegs(x, z) < 6) continue;
      const r = hs('ut', c * 31 + k), ty = r < .5 ? 0 : r < .78 ? 1 : 2;
      if (ty !== 2 && td < 4.2) continue;   // AD1: ferns / bushes keep a 4 m band either side of the trail clear (tufts only)
      all.push(x, y - .04, z, hs('uy', c * 31 + k) * TAU, (ty === 1 ? 1.15 : 1) * (.75 + .6 * hs('us', c * 31 + k)), ty, hs('uc', c * 31 + k), hs('ue', c * 31 + k) * 10);
    }
    UG.cnt[c] = all.length / 8 - UG.start[c];
  }
  UG.data = new Float32Array(all); BLD.stats.under = UG.data.length / 8;
}
function initUnderGL() {
  ugBuild();
  uProg = program(UVS, UFS, 'xrUnder');
  // tuft mesh: up to 7 fronds × 3 rows × 2 sides
  const v = [], idx = [];
  for (let k = 0; k < 7; k++) {
    const base = v.length / 3;
    for (let r = 0; r < 3; r++) { const t = r / 2; v.push(k, t, -1, k, t, 1); }
    for (let r = 0; r < 2; r++) { const q = base + r * 2; idx.push(q, q + 1, q + 3, q, q + 3, q + 2); }
  }
  uIdxN = idx.length;
  uVAO = gl.createVertexArray(); gl.bindVertexArray(uVAO);
  attr(0, buf(new Float32Array(v)), 3, 12, 0);
  const eb = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  UG.inst = new Float32Array(BLD.cfg.underMax * 8);
  uIB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, uIB); gl.bufferData(gl.ARRAY_BUFFER, UG.inst.byteLength, gl.DYNAMIC_DRAW);
  for (let k = 0; k < 2; k++) { gl.enableVertexAttribArray(1 + k); gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, 32, k * 16); gl.vertexAttribDivisor(1 + k, 1); }
  gl.bindVertexArray(null);
}
// gather the cells near the camera into the instance buffer (scale fades 0 over the last 20 m); every 8 m of camera move
function ugGather(cx, cz, dist) {
  const t0 = now(), D = UG.data, I = UG.inst, max = BLD.cfg.underMax, f0 = dist - 20, cs = UG.cell, dd2 = dist * dist, f02 = f0 * f0;
  const i0 = Math.max(0, Math.floor((cx - dist - UG.x0) / cs)), i1 = Math.min(UG.nx - 1, Math.floor((cx + dist - UG.x0) / cs));
  const j0 = Math.max(0, Math.floor((cz - dist - UG.z0) / cs)), j1 = Math.min(UG.nz - 1, Math.floor((cz + dist - UG.z0) / cs));
  let n = 0;
  for (let j = j0; j <= j1 && n < max; j++) for (let i = i0; i <= i1 && n < max; i++) {
    const c = j * UG.nx + i, ccx = UG.x0 + (i + .5) * cs - cx, ccz = UG.z0 + (j + .5) * cs - cz;
    if (ccx * ccx + ccz * ccz > (dist + 6) * (dist + 6)) continue;
    const s0 = UG.start[c], m = UG.cnt[c];
    if (!m) continue;
    const cd = Math.sqrt(ccx * ccx + ccz * ccz);
    if (cd + cs * .75 < f0 && n + m <= max) { for (let a = s0 * 8, b = n * 8, e = (s0 + m) * 8; a < e; a++, b++) I[b] = D[a]; n += m; continue; }   // wholly inside the full-size radius
    for (let q = 0; q < m && n < max; q++) {
      const o = (s0 + q) * 8, dx = D[o] - cx, dz = D[o + 2] - cz, d2 = dx * dx + dz * dz;
      if (d2 > dd2) continue;
      const fade = d2 < f02 ? 1 : 1 - (Math.sqrt(d2) - f0) / 20, w = n * 8;
      I[w] = D[o]; I[w + 1] = D[o + 1]; I[w + 2] = D[o + 2]; I[w + 3] = D[o + 3]; I[w + 4] = D[o + 4] * fade; I[w + 5] = D[o + 5]; I[w + 6] = D[o + 6]; I[w + 7] = D[o + 7];
      n++;
    }
  }
  UG.n = n; UG.lx = cx; UG.lz = cz;
  if (n) { gl.bindBuffer(gl.ARRAY_BUFFER, uIB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, I, 0, n * 8); }
  BLD.stats.underMs = +(now() - t0).toFixed(3);
}
function underDraw(refl) {
  if (refl || !uProg || !BLD.cfg.under || !BLD.cfg.enabled) return;
  const cam = S.cam.pos, q = qTier(), dist = q === 0 ? BLD.cfg.underDistLow : BLD.cfg.underDist;
  if (cam[0] - dist > UG.x1 || cam[0] + dist < UG.x0 || cam[2] - dist > UG.z1 || cam[2] + dist < UG.z0) { BLD.stats.underDrawn = 0; return; }
  if (hyp(cam[0] - UG.lx, cam[2] - UG.lz) > 8 || UG.lq !== q) { UG.lq = q; ugGather(cam[0], cam[2], dist); }
  BLD.stats.underDrawn = UG.n; if (!UG.n) return;
  gl.useProgram(uProg); setCommon(uProg);
  { const P = S.player, l = uProg.u('uOccP'); if (l) gl.uniform4f(l, P.x, P.y + 1.0, P.z, S.cam.dist > 0 ? 1 : 0); }
  gl.bindVertexArray(uVAO);
  gl.drawElementsInstanced(gl.TRIANGLES, uIdxN, gl.UNSIGNED_SHORT, 0, UG.n);
}
underDraw.label = 'route:under';

// ====================================================================================================
// 8. boot: builder (static geometry inside arch's build) → GL passes, crowd figures, tick → routeBuildReady
// ====================================================================================================
let BUILT = false;
XX.arch && XX.arch.addBuilder && XX.arch.addBuilder('route', function routeBuilder(K0) {
  K = K0; const t0 = now(), A = XX.arch, nv0 = K.ni, nl0 = A.lights.length, nc0 = (XX.colliders || []).length;
  const step = (name, fn) => { try { fn(); } catch (e) { XX.logErr('route:build:' + name, e); } };
  step('stairway', buildStairway); step('pads', buildPads); step('risers', riserMarks);
  step('foot', buildFoot); step('camp', buildCamp); step('townGate', buildTownGate);
  step('forest', buildForest); step('plaza', buildPlaza);
  try { K.endChunk(); } catch (e) { }
  BUILT = true;
  BLD.stats.tris = (K.ni - nv0) / 3; BLD.stats.lights = A.lights.length - nl0; BLD.stats.pools = A.lights.slice(nl0).filter(l => l.pool !== false).length;
  BLD.stats.colliders = (XX.colliders || []).length - nc0 + BAR_LIST.length; BLD.stats.railColliders = nColB; BLD.stats.buildMs = Math.round(now() - t0);
  K = null;
});
if (!XX.arch || !XX.arch.addBuilder) XX.logErr('route:build', new Error('XX.arch.addBuilder missing — static route geometry skipped'));

const CROWD_SPEC = [];
function crowdInit() {
  const PY = PLAZA_Y, sect = 'sect,robe,topknot', cand = ['blue,topknot', 'brown,headband', 'woman,teal', 'grey,topknot,sabre', 'indigo,headband,staff', 'ochre,topknot'];
  // plaza: eight disciples in two files flanking the approach (bowFist toward the centre), candidates waiting by the stele
  // (AD4 / AD5) six disciples line the 神道 facing the road, two stand at the 比武台's north steps; six candidates wait by the
  // stele and round the ring — with 玄松, 雲裳, 林岫 (lane L) and the two gate guardians ≈ 20 figures during the 選拔
  for (let i = 0; i < 6; i++) { const s = i < 3 ? -1 : 1, z = -45 + (i % 3) * 4.5; CROWD_SPEC.push(['disciple' + i, { who: 'disc:' + i, look: sect + (i % 2 ? ',sword' : ',spear'), x: s * 6.4, z, yaw: s > 0 ? -PI / 2 : PI / 2, anim: 'guard', y: undefined }]); }
  for (let i = 0; i < 2; i++) { const x = RING.x + (i ? 2.6 : -2.6), z = RING.z + RING.r + 2.6; CROWD_SPEC.push(['disciple' + (6 + i), { who: 'disc:' + (6 + i), look: sect + ',sword', x, z, yaw: PI, anim: 'idle', y: undefined }]); }
  for (let i = 0; i < 3; i++) CROWD_SPEC.push(['cand' + i, { who: 'cand:' + i, look: cand[i] + ',robe', x: STELE.x + 4 + i * 1.6, z: STELE.z - 10 - (i % 2) * 1.2, yaw: Math.atan2(STELE.x - (STELE.x + 4 + i * 1.6), STELE.z - (STELE.z - 10)), anim: i === 1 ? 'talk' : 'idle' }]);
  const candR = ['white,teal,topknot,sword', 'woman,lilac,veil', 'ochre,headband,sabre'];
  for (let i = 0; i < 3; i++) { const a = -PI * .62 + i * .5, x = RING.x + Math.sin(a) * (RING.r + 3.2), z = RING.z + Math.cos(a) * (RING.r + 3.2); CROWD_SPEC.push(['cand' + (3 + i), { who: 'cand:' + (3 + i), look: candR[i] + ',robe', x, z, yaw: Math.atan2(RING.x - x, RING.z - z), anim: i === 1 ? 'idle' : 'cheer', y: undefined }]); }
  // camp: three candidates by the fire / the registration table
  const CP = RW.camp || { x: -70, z: -158 };
  CROWD_SPEC.push(['campA', { who: 'camp:A', look: cand[3], x: -73.0, z: -153.4, yaw: .75, anim: 'idle' }]);
  // fig R2-03: the v2 sit pose drops the pelvis by its own seat height — stand the root on the terrain under the log (not on the log's walk ramp)
  // so the seat lands on the log and the feet on the ground in front of it
  CROWD_SPEC.push(['campB', { who: 'camp:B', look: cand[4], x: -72.6, y: H(-72.6, -151.0), z: -151.0, yaw: 1.86, anim: 'sit' }]);
  CROWD_SPEC.push(['campC', { who: 'camp:C', look: cand[5], x: -64.5, z: -154.1, yaw: -1.95, anim: 'talk' }]);   // ≥ 2 m from 雲裳 so his talk gesture never crosses her (fig fix F16)
  // 山門: two guardian disciples on their plinths, facing down the stairs (bow when L10 opens)
  CROWD_SPEC.push(['guardL', { who: 'guard', look: 'sect,robe,topknot,spear', x: -6, y: PY + .32, z: -53, yaw: PI, anim: 'guard' }]);
  CROWD_SPEC.push(['guardR', { who: 'guard:R', look: 'sect,robe,topknot,spear', x: 6, y: PY + .32, z: -53, yaw: PI, anim: 'guard' }]);
  for (const [k, s] of CROWD_SPEC) { const sp = Object.assign({}, s); if (sp.y === undefined) delete sp.y; BLD.crowd[k] = FIGAPI.add(sp); }
  XX.on('barrierChanged', (id, open) => {
    if (id !== 'L10') return;
    for (const k of ['guardL', 'guardR']) FIGAPI.set(BLD.crowd[k], { anim: open ? 'bowFist' : 'guard', animT: 0 });
  });
}
// figures.md §7.3: 雲裳 at the camp is handed from the town rig to the v2 figure batch (45 unchanged: setHidden + a mirror)
const YSM = { id: null, hid: false, yaw: 0, an: '', dead: false, sp: { x: 0, y: 0, z: 0, yaw: 0, anim: undefined } };
function ysMirror(dt) {
  const K = XX.figKit, T = XX.town, r = T && T.npc ? T.npc('yunshang') : null;
  const on = !!(r && K && K.ok && K.ready && BLD.cfg.figRig === 'v2' && XX.game && K.isBaked('雲裳'));
  if (!on) { if (YSM.id) { FIGAPI.remove(YSM.id); YSM.id = null; } if (YSM.hid && T && T.setHidden) { T.setHidden('yunshang', false); YSM.hid = false; } return; }
  if (!YSM.hid) { T.setHidden('yunshang', true); YSM.hid = true; }
  if (!YSM.id) { YSM.yaw = r.yaw || 0; YSM.an = ''; YSM.id = FIGAPI.add({ who: '雲裳', look: 'woman,young,sect', x: r.x, y: r.y, z: r.z, yaw: YSM.yaw, anim: 'idle', scale: r.scale || 1 }); }
  const P = S.player, d = Math.hypot(P.x - r.x, P.z - r.z), want = d < 6 ? Math.atan2(P.x - r.x, P.z - r.z) : (r.yaw || 0);
  let dy = want - YSM.yaw; while (dy > PI) dy -= 2 * PI; while (dy < -PI) dy += 2 * PI; YSM.yaw += clamp(dy, -3 * dt, 3 * dt);
  const an = typeof r.anim === 'string' && FANIM[r.anim] !== undefined ? r.anim : 'idle', sp = YSM.sp;     // one pooled spec object (fig QA F4)
  sp.x = r.x; sp.y = r.y; sp.z = r.z; sp.yaw = YSM.yaw; sp.anim = undefined;
  if (an !== YSM.an) { YSM.an = an; sp.anim = an; }
  FIGAPI.set(YSM.id, sp);
}
let fallbackT = -1;
function buildTick(dt) {
  if (!BLD.ready) return;
  dt = Math.min(dt || 0, .1);
  try { fxTick(dt); figTick(dt); } catch (e) { XX.logErr('route:tick', e); }
  if (!YSM.dead) try { ysMirror(dt); } catch (e) { XX.logErr('route:ysMirror', e); YSM.dead = true; try { if (YSM.id) FIGAPI.remove(YSM.id); if (YSM.hid) XX.town.setHidden('yunshang', false); } catch (e2) { } YSM.id = null; YSM.hid = false; }
  // fallback: no progression lane (XX.route.life) shortly after boot → open every barrier so the climb is never blocked
  if (fallbackT >= 0) { fallbackT += dt; if (fallbackT > 2.5) { fallbackT = -1; if (!(XX.route && XX.route.life)) { for (const b of BAR_LIST) setBarrier(b.id, true, true); BLD.fallbackOpen = true; } } }
}
XX.onReady(function routeBuildInit() {
  try {
    const t0 = now();
    const step = (name, fn) => { try { fn(); } catch (e) { XX.logErr('route:init:' + name, e); } };
    step('markers', initMarkersGL); step('fx', initFxGL); step('sites', fxSites); step('figs', initFigGL); step('under', initUnderGL); step('crowd', crowdInit);
    if (mProg) XX.draw.push(drawMarkers);
    if (figProg) XX.draw.push(figDraw);
    if (uProg) XX.draw.push(underDraw);
    if (fProg) XX.drawFxLate.push(fxDraw);
    XX.lateTick.push(buildTick);
    BLD.stats.initMs = Math.round(now() - t0);
    BLD.stats.markersTotal = MK.length; BLD.stats.barriers = BAR_LIST.length; BLD.stats.built = BUILT;
    BLD.ready = true; fallbackT = 0;
    XX.emit('routeBuildReady', BLD);
  } catch (e) { XX.logErr('route:init', e); }
}, 'route:build');
