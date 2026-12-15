// 05-world-early.js — 雲夢仙山: terrain height function + XX.world site / zone / path data.
// Runs BEFORE the engine script (and also in #dev mode): data and hooks only, nothing here may touch engine
// globals at load time. Engine helpers (fbm, sstep, siteCarve) are referenced lazily, at call time.
// Public contract: docs/modules/world.md

const XX = window.XX;
if (!XX) return;

// ------------------------------------------------------------------ tiny math (no engine dependency)
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hyp = Math.hypot;
// engine noise (exists by the time the height field is baked); cheap fallback keeps node tests / odd load orders alive
const N2 = (x, z, o) => (typeof fbm === 'function' ? fbm(x, z, o) : Math.sin(x * 1.7 + z * 2.3) * Math.cos(z * 1.3 - x * .7) * .5);

const CLOUD_Y = -12;      // top of the cloud sea (atmosphere renders it; terrain outside the mountain lies far below)
const FLOOR = -64;        // abyss floor under the clouds
const TERR_Y = 40;        // 宗門廣場

// ------------------------------------------------------------------ layout data
// yaw convention (engine): forward = (sin yaw, cos yaw). yaw 0 faces +Z, PI faces -Z, PI/2 faces +X, -PI/2 faces -X.
const PI = Math.PI;

// flat pads carved into the terrain: {x,z,r,y,b(blend metres)}
const PADS = [
  { id: 'terrace', x: 0, z: 0, r: 46, y: TERR_Y, b: 7, paved: 1 },
  { id: 'gatePlaza', x: 0, z: -174, r: 23, y: 6, b: 10, paved: 1 },
  { id: 'landing', x: 4, z: -101, r: 12, y: 24, b: 5, paved: 1 },
  { id: 'pagodaE', x: 112, z: 14, r: 17, y: 46, b: 7, paved: 1 },
  { id: 'pagodaW', x: -70, z: 87, r: 14, y: 52, b: 6, paved: 1 },
  { id: 'lakePav', x: -85, z: -14, r: 8, y: 3, b: 5, paved: 1 },
  { id: 'maplePav', x: 177, z: -71, r: 9, y: 24, b: 7, paved: 1 },
  { id: 'arena', x: 150, z: 182, r: 24, y: 70, b: 7, paved: 1 },
  { id: 'arenaRim', x: 150, z: 182, r: 40, y: 70, b: 12, soft: .8 },
  { id: 'bridgeW', x: 53, z: 6, r: 6, y: TERR_Y, b: 4, paved: 1 },
  { id: 'bridgeE', x: 87, z: 6, r: 6, y: TERR_Y, b: 4, paved: 1 },
  { id: 'tower', x: -224, z: -24, r: 11, y: 118, b: 5, paved: 1 },
  { id: 'fork', x: -32, z: 99, r: 6.5, y: 38, b: 5, paved: 1 },
  { id: 'shrine', x: -181, z: -86, r: 7, y: 5, b: 6, paved: 1 },
  { id: 'coldShore', x: -70, z: 162, r: 14, y: 2.6, b: 10, soft: .95 },
  { id: 'coldShore2', x: -84, z: 146, r: 13, y: 3, b: 10, soft: .9 },
  { id: 'coldShore3', x: -66, z: 184, r: 12, y: 3.4, b: 10, soft: .9 }
];

// walkable ramps. pts: [x, y, z]. w = full width (m). stairs:true => the arch module meshes steps on top.
const PATHS = [
  { id: 'stairsMainLo', name: '登仙階（下）', stairs: true, w: 10, pts: [[0, 6, -152], [0, 24, -110]] },
  { id: 'stairsMainUp', name: '登仙階（上）', stairs: true, w: 10, pts: [[0, 24, -92], [0, 40, -46]] },
  { id: 'gateRoad', name: '山門道', w: 7, pts: [[0, 6, -197], [0, 6, -152]] },
  { id: 'stairsLake', name: '觀瀑階', stairs: true, w: 5, pts: [[-36, 40, -28], [-58, 28, -44], [-82, 14, -50], [-100, 4.5, -44], [-98, 2.6, -30]] },
  { id: 'lakeShore', name: '湖畔徑', w: 3.5, pts: [[-98, 2.6, -30], [-90, 3, -21], [-85, 3, -14], [-81, 2.6, 2], [-83, 2.4, 24], [-90, 2.4, 40]] },
  { id: 'bambooRoad', name: '竹林徑', w: 3.5, pts: [[-22, 6, -174], [-58, 8, -163], [-98, 6.5, -142], [-128, 3.6, -113], [-142, 2.2, -105]] },
  { id: 'bambooLake', name: '竹溪徑', w: 3.5, pts: [[-98, 6.5, -142], [-103, 8, -112], [-104, 7, -80], [-100, 4.5, -44]] },
  { id: 'shrineRoad', name: '溪西徑', w: 3.5, pts: [[-160, 2.2, -99], [-172, 4, -92], [-181, 5, -86]] },
  { id: 'mapleRoad', name: '楓谷徑', w: 3.5, pts: [[22, 6, -174], [60, 8, -166], [100, 10, -142], [140, 12, -112], [165, 18, -86], [177, 24, -71]] },
  { id: 'mapleClimb', name: '楓嶺階', stairs: true, w: 4, pts: [[165, 18, -86], [152, 30, -46], [130, 42, -8], [118, 46, 4]] },
  { id: 'bridgeAppW', name: '橋西', w: 5, pts: [[42, 40, 6], [53, 40, 6]] },
  { id: 'bridgeAppE', name: '橋東階', stairs: true, w: 5, pts: [[87, 40, 6], [100, 46, 10]] },
  { id: 'swordRoad', name: '劍冢道', stairs: true, w: 4.5, pts: [[112, 46, 28], [118, 52, 68], [124, 60, 112], [137, 68, 148], [144, 70, 159]] },
  { id: 'northRoad', name: '後山徑', w: 3.5, pts: [[-30, 40, 34], [-35, 40, 62], [-31, 38, 98]] },
  { id: 'pagodaWRoad', name: '藏經階', stairs: true, w: 4, pts: [[-37, 38, 97], [-50, 46, 93], [-60, 52, 89]] },
  { id: 'coldStairs', name: '寒潭階', stairs: true, w: 4, pts: [[-33, 38, 104], [-44, 26, 127], [-58, 12, 147], [-70, 2.6, 160]] }
];

// real water (the engine water plane is y = 0): capsules {x0,z0,x1,z1,r}. Everything outside is dry (cloud sea below).
const LAKE = { x: -128, z: 8, r: 38 };
const POOL = { x: -108, z: 176, r: 25 };
const CREEK = [[-134, -24], [-136, -62], [-151, -102], [-176, -134], [-203, -156]];
const WATER = [
  { x0: LAKE.x, z0: LAKE.z, x1: LAKE.x, z1: LAKE.z, r: LAKE.r + 12 },
  { x0: POOL.x, z0: POOL.z, x1: POOL.x, z1: POOL.z, r: POOL.r + 10 }
];
for (let i = 0; i < CREEK.length - 1; i++) WATER.push({ x0: CREEK[i][0], z0: CREEK[i][1], x1: CREEK[i + 1][0], z1: CREEK[i + 1][1], r: 9 });

// back peak 雲夢主峰 (west of the lake) with the hanging valley that feeds the great waterfall
const PEAK = { x: -232, z: 6, rx: 62, rz: 86, top: 90 };
const WFALL = { z: 8, top: 66, lipX: -173.4, v0: 3.1, width: 12 };
const WF_IX = WFALL.lipX + WFALL.v0 * Math.sqrt(2 * (WFALL.top + .2) / 9.81);

const COLD_FALL = { px: -120.7, pz: 195.1 };

// the chasm 斷雲澗 between the main terrace and the east peak (crossed by 渡雲橋)
const CHASM = [[76, -62], [67, -22], [71, 22], [63, 64], [70, 104], [57, 150], [60, 200], [44, 252]];

// island footprint: union of discs (signed distance, noise-warped)
const BLOBS = [[0, -12, 202], [-150, -62, 112], [-196, 8, 100], [150, -104, 104], [142, 128, 110], [-98, 160, 92], [-20, 120, 120]];

// unreachable karst spires. in-island ones first (hand placed), the outer ring is generated.
const SPIRES = [
  { x: -146, z: 44, r: 8, top: 44 }, { x: -134, z: 54, r: 5.5, top: 27 },         // rising out of the lake
  { x: -40, z: -196, r: 9, top: 62 }, { x: 44, z: -200, r: 11, top: 78 }, { x: 60, z: -212, r: 7, top: 50 },   // flanking the gate
  { x: 226, z: -150, r: 13, top: 88 }, { x: 240, z: -64, r: 10, top: 70 }, { x: 214, z: -176, r: 8, top: 56 }, // maple valley rim
  { x: 208, z: 150, r: 12, top: 124 }, { x: 196, z: 226, r: 10, top: 112 }, { x: 108, z: 226, r: 9, top: 104 }, { x: 222, z: 190, r: 7, top: 96 }, // sword tomb
  { x: -166, z: 222, r: 12, top: 96 }, { x: -52, z: 236, r: 10, top: 80 },      // cold pool
  { x: 30, z: 156, r: 12, top: 76 }, { x: 14, z: 212, r: 9, top: 66 },          // north wilds
  { x: -216, z: -112, r: 9, top: 58 },                                            // bamboo west
  { x: 2, z: 86, r: 21, top: 84 }, { x: 22, z: 106, r: 12, top: 66 }, { x: -12, z: 112, r: 9, top: 58 },     // 後山 crags behind the hall
  { x: -33, z: -122, r: 9, top: 47 }, { x: 37, z: -128, r: 10, top: 52 }, { x: -44, z: -76, r: 7, top: 50 }, // stair flanks
  { x: -252, z: 42, r: 17, top: 156 }, { x: -266, z: -30, r: 13, top: 136 }, { x: -214, z: 62, r: 10, top: 124 }, { x: -244, z: -60, r: 9, top: 118 }, { x: -198, z: -50, r: 7, top: 104 }, // main-peak pinnacles
  { x: 96, z: -40, r: 9, top: 62 }, { x: 176, z: 96, r: 11, top: 92 }, { x: -108, z: 108, r: 10, top: 74 }, { x: -150, z: -40, r: 8, top: 40 }
];
const N_INNER = SPIRES.length;
{
  const r = XX.rng ? XX.rng(20261) : Math.random;
  const R = (a, b) => a + r() * (b - a);
  let n = 0, guard = 0;
  while (n < 46 && guard++ < 4000) {
    const a = R(0, 6.2832), d = R(325, 498), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.abs(x) > 486 || Math.abs(z) > 486) continue;
    const big = r() < .3, rr = big ? R(20, 34) : R(9, 18), top = big ? R(110, 200) : R(40, 120);
    let ok = true;
    for (let k = N_INNER; k < SPIRES.length; k++) { const s = SPIRES[k]; if (hyp(s.x - x, s.z - z) < (s.r + rr) * .55) { ok = false; break; } }
    if (!ok) continue;
    SPIRES.push({ x, z, r: rr, top, outer: 1 }); n++;
    if (big && r() < .7) { const a2 = R(0, 6.2832), d2 = rr * R(.9, 1.3); SPIRES.push({ x: x + Math.cos(a2) * d2, z: z + Math.sin(a2) * d2, r: rr * R(.4, .6), top: top * R(.5, .8), outer: 1 }); }
  }
  for (let i = 0; i < SPIRES.length; i++) SPIRES[i].seed = (i * 7.31) % 17;
}

// elevation anchors (inverse-distance blend) — the broad shape between the hand-built pieces
const ANCH = [
  [0, 0, 40, 1.5], [0, 72, 50, 1], [-28, 104, 37, 1], [-70, 87, 52, 1], [20, 150, 44, 1], [-20, 200, 40, 1],
  [-128, 8, 1, 1.4], [-100, -46, 4, 1], [-82, 10, 4, 1], [-60, 30, 30, .6],
  [-112, -138, 6.5, 1.6], [-160, -112, 4, 1], [-184, -84, 6, 1], [-62, -160, 8, 1], [-150, -160, 7, 1],
  [0, -174, 6, 1.4], [0, -101, 24, 1], [-48, -96, 25, .8], [48, -100, 24, .8], [36, -40, 36, .7], [-70, -72, 15, .7],
  [140, -112, 12, 1.6], [100, -142, 10, 1], [186, -120, 14, 1], [200, -60, 24, 1], [165, -84, 18, 1], [110, -72, 20, .8], [150, -160, 12, 1],
  [112, 14, 46, 1.3], [160, 40, 54, 1], [118, 70, 52, 1], [200, 80, 58, .8],
  [150, 182, 70, 1.6], [124, 112, 60, 1], [190, 140, 72, .8],
  [-108, 176, 1, 1.3], [-74, 160, 3, 1.2], [-60, 190, 10, .8], [-152, 206, 58, 1], [-166, 160, 56, 1], [-112, 220, 54, 1], [-140, 120, 44, .8],
  [-232, 6, 70, 1]
];

// ------------------------------------------------------------------ geometry helpers
function segDist(px, pz, ax, az, bx, bz, out) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  if (out) out.t = t;
  return hyp(px - ax - dx * t, pz - az - dz * t);
}
function polyDist(px, pz, P) { let d = 1e9; for (let i = 0; i < P.length - 1; i++) { const e = segDist(px, pz, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]); if (e < d) d = e; } return d; }
// bounding boxes for the ramps
for (const p of PATHS) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const q of p.pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]); }
  const m = p.w * .5 + 12; p.bb = [x0 - m, x1 + m, z0 - m, z1 + m];
  let len = 0; for (let i = 0; i < p.pts.length - 1; i++) len += hyp(p.pts[i + 1][0] - p.pts[i][0], p.pts[i + 1][2] - p.pts[i][2]); p.len = len;
}
const RAMPS = PATHS.filter(p => !p.stairs).concat(PATHS.filter(p => p.stairs));   // stairs are carved last: they win at junctions
const PATH = {}; for (const p of PATHS) PATH[p.id] = p;
// nearest point on a ramp: returns distance, writes path height into rampY
let rampY = 0;
function rampDist(p, x, z) {
  let best = 1e9; const P = p.pts;
  for (let i = 0; i < P.length - 1; i++) {
    const ax = P[i][0], az = P[i][2], dx = P[i + 1][0] - ax, dz = P[i + 1][2] - az, l2 = dx * dx + dz * dz || 1;
    const tr = ((x - ax) * dx + (z - az) * dz) / l2, L = Math.sqrt(l2);
    // butt ends (no round cap) at the first / last node so a ramp never smears over the pad or ramp it joins
    if ((i === 0 && tr * L < -.75) || (i === P.length - 2 && (tr - 1) * L > .75)) continue;
    const t = tr < 0 ? 0 : tr > 1 ? 1 : tr, d = hyp(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; rampY = lerp(P[i][1], P[i + 1][1], t); }
  }
  return best;
}
function waterDist(x, z) { // <0 inside a water region (by the capsule radius)
  let d = 1e9;
  for (const c of WATER) { const e = segDist(x, z, c.x0, c.z0, c.x1, c.z1) - c.r; if (e < d) d = e; }
  return d;
}
function blobSD(x, z) { // signed distance to the island footprint (<0 inside)
  let d = 1e9;
  for (const b of BLOBS) { const e = hyp(x - b[0], z - b[1]) - b[2]; if (e < d) d = e; }
  return d + 16 * N2(x * .011 + 4.1, z * .011 - 2.7, 3) + 7 * N2(x * .075, z * .075 + 9, 2);
}

// ------------------------------------------------------------------ the height function
function height(x, z) {
  // 0. far outside: only spires on the abyss floor
  const sd = blobSD(x, z);
  let h;
  if (sd > 40) h = FLOOR;
  else {
    // 1. broad shape: inverse-distance blend of anchors + noise
    let sw = 0, sh = 0;
    for (let i = 0; i < ANCH.length; i++) { const a = ANCH[i], dx = x - a[0], dz = z - a[1], d2 = dx * dx + dz * dz + 260; const w = a[3] / (d2 * d2); sw += w; sh += w * a[2]; }
    h = sh / sw;
    const rough = 4.2 * N2(x * .018 + 7, z * .018 - 3, 4) + 1.6 * N2(x * .06, z * .06 + 5, 2);
    // 2. benches and cliffs: partial terracing in the high wilds (kept off the low zone floors)
    const tk = ss(18, 30, h) * (.45 + .35 * N2(x * .007 - 11, z * .007 + 6, 2));
    h += rough * (.55 + .45 * ss(10, 26, h));
    { const st = 11, k = (h + 3 * N2(x * .012, z * .012 + 30, 2)) / st, f = k - Math.floor(k); h = lerp(h, (Math.floor(k) + ss(.5, .92, f)) * st, clamp(tk, 0, .8)); }
    // 2b. crags: rocky outcrops with steep sides in the high wilds (paths carve through them afterwards)
    if (h > 24) { const cn = N2(x * .021 + 70, z * .021 - 13, 3) + .25 * N2(x * .09, z * .09 + 3, 2); h += ss(24, 32, h) * ss(.2, .3, cn) * (7 + 9 * ss(.3, .6, cn) + 3 * N2(x * .07, z * .07, 2)); }

    // 3. cold-pool cirque: high cliffs on the north and west sides
    {
      const dx = x - POOL.x, dz = z - POOL.z, d = hyp(dx, dz) + 5 * N2(x * .05 + 3, z * .05, 2);
      if (d < 110) {
        const dir = (dx * -.55 + dz * .83) / (hyp(dx, dz) + 1e-3);       // +1 towards NNW
        const wA = ss(-.38, .2, dir), wall = ss(POOL.r + 3, POOL.r + 11, d) * (1 - ss(70, 108, d)) * wA;
        h = Math.max(h, lerp(h, 50 + 9 * N2(x * .03, z * .03 + 8, 3) + 8 * ss(34, 60, d), wall));
      }
    }
    // 4. lake, cold pool and creek basins
    {
      const dx = x - LAKE.x, dz = z - LAKE.z, d0 = hyp(dx, dz);
      if (d0 < LAKE.r + 40) {
        const ang = Math.atan2(dz, dx), t = d0 - LAKE.r - 5 * Math.sin(ang * 3 + 1.2) - 3 * Math.sin(ang * 5 - .7);
        const bed = t < 0 ? lerp(-4.2, .1, ss(-17, 0, t)) : lerp(.1, 2.3, ss(0, 8, t));
        h = Math.min(h, lerp(bed, h, ss(5, 19, t)));
        const pd = hyp(x - WF_IX, z - WFALL.z);                    // plunge pool under the great waterfall
        if (pd < 13) h = Math.min(h, lerp(-3.6, h, ss(6, 13, pd)));
      }
    }
    {
      const dx = x - POOL.x, dz = z - POOL.z, d0 = hyp(dx, dz);
      if (d0 < POOL.r + 34) {
        const ang = Math.atan2(dz, dx), t = d0 - POOL.r - 3 * Math.sin(ang * 3 + .4);
        const bed = t < 0 ? lerp(-5.5, .1, ss(-11, 0, t)) : lerp(.1, 2.2, ss(0, 7, t));
        h = Math.min(h, lerp(bed, h, ss(4, 15, t)));
        const pd = hyp(x - COLD_FALL.px, z - COLD_FALL.pz);         // plunge pool of the cold fall
        if (pd < 9) h = Math.min(h, lerp(-2.8, h, ss(3.5, 9, pd)));
      }
    }
    if (x < -110 && x > -225 && z < 0 && z > -175) {
      const d = polyDist(x, z, CREEK);
      if (d < 26) { const bed = d < 4.5 ? lerp(-1.5, .1, ss(1, 4.5, d)) : lerp(.1, 1.8, ss(4.5, 9, d)); h = Math.min(h, lerp(bed, h, ss(7, 20, d))); }
    }
    // 5. back peak with the hanging valley of the great waterfall
    {
      const dx = x - PEAK.x, dz = z - PEAK.z;
      if (Math.abs(dx) < PEAK.rx * 1.3 && Math.abs(dz) < PEAK.rz * 1.3) {
        const ax = Math.abs(dx) / PEAK.rx, az = Math.abs(dz) / PEAK.rz;
        const nearFall = 1 - ss(10, 34, Math.abs(z - WFALL.z));
        const e = Math.pow(ax * ax * ax + az * az * az, 1 / 3) * (1 + (.09 * N2(x * .03 + 2, z * .03 - 4, 3) + .05 * N2(x * .1, z * .1 + 7, 2)) * (1 - nearFall * (dx > 0 ? 1 : 0)));
        if (e < 1.05) {
          let top = PEAK.top + 50 * Math.pow(Math.max(1 - e, 0), 1.15) + 13 * N2(x * .025, z * .025 + 14, 3) + 5 * N2(x * .08, z * .08, 2);
          top = lerp(top, (Math.floor(top / 15) + ss(.4, .9, top / 15 - Math.floor(top / 15))) * 15, .55);
          let pk = FLOOR + (top - FLOOR) * (1 - ss(.9, 1, e));
          // hanging valley: a gully from the heart of the peak to the lip
          if (dx > -8) { const g = Math.abs(z - WFALL.z), gw = ss(-8, 6, dx); pk = lerp(pk, Math.min(pk, lerp(WFALL.top - .6, pk, ss(5.5, 12, g))), gw); }
          h = Math.max(h, pk);
        }
      }
    }
    // 6. the chasm
    if (x > 24 && x < 100 && z > -90) {
      const d = polyDist(x, z, CHASM) + 4 * N2(x * .05, z * .05 + 20, 2);
      const hw = lerp(1.5, 8.5, ss(-62, -14, z)) + 3 * ss(120, 220, z);   // tapers shut at its south end, widens to the north
      if (d < hw + 8) h = Math.min(h, lerp(lerp(h - 30, FLOOR + 8, ss(-60, -30, z)), h, ss(hw, hw + 5.5, d)));
    }
    // 7. flat pads
    for (let i = 0; i < PADS.length; i++) {
      const p = PADS[i], d = hyp(x - p.x, z - p.z);
      if (d < p.r + p.b) { const w = 1 - ss(p.r, p.r + p.b, d); h = lerp(h, p.y, p.soft ? w * p.soft : w); }
    }
    // 8. ramps (stairs / paths): the terrain is set to the path height within the width and blended out beyond
    for (let i = 0; i < RAMPS.length; i++) {
      const p = RAMPS[i], bb = p.bb;
      if (x < bb[0] || x > bb[1] || z < bb[2] || z > bb[3]) continue;
      const d = rampDist(p, x, z), hw = p.w * .5;
      if (d < hw + 9) h = lerp(rampY, h, ss(hw + .5, hw + (p.stairs ? 6 : 8.5), d));
    }
    // 9. in-island spires are added below; island rim: plunge to the abyss
    if (sd > -30) {
      const rim = ss(-26, 2, sd);                 // 0 inside … 1 at the edge
      const ledge = 6 * N2(x * .03 + 50, z * .03, 3);
      h = lerp(h, Math.min(h, FLOOR + (h - FLOOR) * (1 - ss(-9 + ledge, 3 + ledge, sd))), 1);
      h -= rim * 3 * (1 - ss(0, 6, sd));
      if (sd > 0) h = lerp(h, FLOOR, ss(0, 14, sd));
    }
  }
  // 10. spires
  for (let i = 0; i < SPIRES.length; i++) {
    const s = SPIRES[i], dx = x - s.x, dz = z - s.z, R = s.r * 1.25;
    if (dx > R || dx < -R || dz > R || dz < -R) continue;
    const a = Math.atan2(dz, dx);
    const e = hyp(dx, dz) / (s.r * (1 + .16 * Math.sin(a * 3 + s.seed) + .09 * Math.sin(a * 7 - s.seed * 2))) * (1 + .13 * N2(x * .1 + s.seed, z * .1, 2));
    if (e >= 1.15) continue;
    // shaft with a domed crown + a lower shoulder on some sides (ledges for pines), near-vertical flanks
    const es = e / .72, es2 = es * es, shaft = es < 1 ? 1 - es2 * es2 * es2 : 0;
    const sf = clamp(.42 + .9 * N2(Math.cos(a) * 1.3 + s.seed, Math.sin(a) * 1.3 - s.seed, 2), 0, .72), e4 = e * e * e * e, shoulder = sf * Math.max(1 - e4 * e4, 0);
    const col = Math.max(shaft * (.84 + .16 * Math.cos(es * 1.5)), shoulder);
    const top = s.top + (s.r > 14 ? 12 * N2(x * .05 + s.seed, z * .05, 2) : 4 * N2(x * .09 + s.seed, z * .09, 2));
    const y = FLOOR + (top - FLOOR) * col - 6 * ss(1, 1.15, e);
    if (y > h) h = y;
  }
  // world border: always the abyss floor so the clamped far terrain is flat
  const bd = Math.max(Math.abs(x), Math.abs(z));
  if (bd > 496) h = lerp(h, FLOOR, ss(496, 508, bd));
  return h;
}
window.XX_heightFn = function (x, z) { return height(x, z); };

// ------------------------------------------------------------------ engine set pieces
// SITES = engine pond basins (aquatic plants): two shallow lily coves on the jade lake.
XX.worldData = {
  MESAS: [],
  SITES: [
    { kind: 'A', x: -88, z: 8, rot: 1.5, along: 13, across: 6, D: .7, seed: 3.1 },
    { kind: 'B', x: -112, z: -29, rot: .3, along: 11, across: 7, D: 1.1, seed: 7.7 }
  ],
  WF: { x: WFALL.lipX + 13.5, z: WFALL.z, top: WFALL.top, lipX: WFALL.lipX, v0: WFALL.v0, width: WFALL.width },
  WATER,                 // [XX world] real-water capsules (engine waterH / water shader gate)
  CLOUD_Y, FLOOR
};
Object.assign(XX.flags, { noRiver: true, noSea: true, noRaft: true, noWaterfall: false });

// ------------------------------------------------------------------ XX.world
const site = (id, kind, name, x, z, y, yaw, pad, extra) => Object.assign({ id, kind, name, x, z, y, yaw, scale: 1, pad }, extra || {});
const sites = [
  site('gate', 'gate', '雲夢山門', 0, -154, 6, PI, 12, { w: 14 }),
  site('hall', 'hall', '雲夢大殿', 0, 25, TERR_Y, PI, 19, { scale: 1.15 }),
  site('pagodaE', 'pagoda', '聽濤塔', 112, 14, 46, -PI / 2, 13, { floors: 7 }),
  site('pagodaW', 'pagoda', '藏經塔', -70, 87, 52, PI * .75, 11, { floors: 5, scale: .85 }),
  site('pavLake', 'pavilion', '觀瀑亭', -85, -14, 3, -PI / 2, 7),
  site('pavStair', 'pavilion', '半山亭', 11, -101, 24, -PI / 2, 5.5, { scale: .85 }),
  site('pavMaple', 'pavilion', '落霞亭', 177, -71, 24, -PI * .75, 8),
  site('bridgeYun', 'bridge', '渡雲橋', 70, 6, TERR_Y, PI / 2, 5, { len: 34, w: 5, a: [53, TERR_Y, 6], b: [87, TERR_Y, 6], arch: 2.2 }),
  site('bridgeXi', 'bridge', '竹溪橋', -151, -102, 2.2, PI / 2 + .12, 3, { len: 19, w: 3.2, a: [-142, 2.2, -105], b: [-160, 2.2, -99], arch: 1.2, scale: .7 }),
  site('tower', 'tower', '摘星樓', -224, -24, 118, PI / 2, 10, { note: '主峰之巔，唯御劍可達' }),
  site('altar', 'altar', '劍冢祭壇', 150, 182, 70, PI, 6, { arena: 24 }),
  site('shrine', 'altar', '溪畔石龕', -181, -86, 5, PI / 2, 4, { scale: .5, minor: true })
];
for (const p of PATHS) {
  if (p.stairs) sites.push(site(p.id, 'stairs', p.name, p.pts[0][0], p.pts[0][2], p.pts[0][1], 0, p.w * .5, { path: p.id, w: p.w, pts: p.pts }));
}
sites.push(site('lanMainLo', 'lanternPath', '登仙階燈列', 0, -152, 6, 0, 0, { path: 'stairsMainLo', pts: PATH.stairsMainLo.pts, w: PATH.stairsMainLo.w, offset: 6, spacing: 8, both: true }));
sites.push(site('lanMainUp', 'lanternPath', '登仙階燈列', 0, -92, 24, 0, 0, { path: 'stairsMainUp', pts: PATH.stairsMainUp.pts, w: PATH.stairsMainUp.w, offset: 6, spacing: 8, both: true }));
sites.push(site('lanGate', 'lanternPath', '山門道燈列', 0, -197, 6, 0, 0, { path: 'gateRoad', pts: PATH.gateRoad.pts, w: PATH.gateRoad.w, offset: 4.5, spacing: 9, both: true }));
sites.push(site('lanLake', 'lanternPath', '觀瀑階燈列', -36, -28, 40, 0, 0, { path: 'stairsLake', pts: PATH.stairsLake.pts, w: PATH.stairsLake.w, offset: 3.4, spacing: 11, both: false }));
sites.push(site('lanSword', 'lanternPath', '劍冢道燈列', 112, 28, 46, 0, 0, { path: 'swordRoad', pts: PATH.swordRoad.pts, w: PATH.swordRoad.w, offset: 3.2, spacing: 14, both: false }));

const zones = [
  { id: 'sect', name: '雲夢宗', kind: 'safe', x: 0, z: 0, r: 52, lv: [1, 1], safe: true, prio: 5 },
  { id: 'gate', name: '山門', kind: 'safe', x: 0, z: -174, r: 26, lv: [1, 1], safe: true, prio: 5 },
  { id: 'stairs', name: '登仙階', kind: 'safe', x0: -9, z0: -152, x1: 9, z1: -44, lv: [1, 1], safe: true, prio: 4 },
  { id: 'bamboo', name: '靈竹林', kind: 'wild', x: -122, z: -128, r: 68, lv: [1, 5], element: 'wood' },
  { id: 'maple', name: '落霞楓谷', kind: 'wild', x: 146, z: -112, r: 74, lv: [5, 10], element: 'fire' },
  { id: 'lake', name: '碧玉湖', kind: 'scenic', x: -116, z: 4, r: 56, lv: [3, 6], element: 'water' },
  { id: 'coldPool', name: '寒潭', kind: 'wild', x: -84, z: 166, r: 48, lv: [10, 15], element: 'water' },
  { id: 'swordRoad', name: '劍冢古道', kind: 'wild', x: 122, z: 96, r: 46, lv: [12, 16], element: 'metal' },
  { id: 'swordTomb', name: '劍冢', kind: 'boss', x: 150, z: 182, r: 44, lv: [15, 20], element: 'metal', arena: { x: 150, z: 182, r: 24, y: 70 }, prio: 3 },
  { id: 'north', name: '後山', kind: 'wild', x: -6, z: 150, r: 60, lv: [8, 12], element: 'earth' },
  { id: 'pagodaE', name: '聽濤峰', kind: 'scenic', x: 112, z: 14, r: 24, lv: [1, 1], safe: true, prio: 4 }
];
const safeZone = { x: 0, z: 0, r: 52 };

XX.world = {
  name: '雲夢仙山',
  spawn: { x: -37, z: -3, yaw: -1.42, pitch: -.12, dist: 7 },
  safeZone,
  cloudSea: { y: CLOUD_Y, floor: FLOOR, thickness: 14, color: [.93, .95, .98], note: 'terrain outside the mountain is below y; the engine water plane only exists inside XX.world.water' },
  sites, zones,
  stairs: PATHS.filter(p => p.stairs).map(p => ({ id: p.id, name: p.name, w: p.w, pts: p.pts })),
  paths: PATHS.map(p => ({ id: p.id, name: p.name, w: p.w, stairs: !!p.stairs, pts: p.pts, len: p.len })),
  pads: PADS.filter(p => !p.soft).map(p => ({ id: p.id, x: p.x, z: p.z, r: p.r, y: p.y })),
  water: WATER, lake: Object.assign({ y: 0, name: '碧玉湖' }, LAKE), pool: Object.assign({ y: 0, name: '寒潭' }, POOL), creek: CREEK,
  chasm: CHASM, spires: SPIRES, peak: PEAK,
  waterfalls: [
    { id: 'main', name: '雲夢飛瀑', engine: true, x: WFALL.lipX, z: WFALL.z, top: WFALL.top, base: 0, yaw: PI / 2, width: WFALL.width, v0: WFALL.v0 },
    // the falls below are resolved against the baked terrain at ready (x, z, top, v0 are filled in; ok:true when found)
    { id: 'cold', name: '寒潭瀑', kind: 'plunge', px: COLD_FALL.px, pz: COLD_FALL.pz, yaw: 2.556, top: 44, base: 0, width: 5 },
    { id: 'creek', name: '竹溪落雲', kind: 'spill', ax: -176, az: -134, yaw: -2.255, top: -.1, base: CLOUD_Y - 32, width: 6.5, v0: 2.4 },
    { id: 'chasm', name: '斷雲瀑', kind: 'spill', ax: 50, az: -24, yaw: PI / 2, base: CLOUD_Y - 32, width: 2.8, v0: 1.8 },
    // [visual] thin rim falls so that water is visible from the hall, the bridge and the gate as well (resolved at ready; skipped when no ledge is found)
    { id: 'chasmN', name: '斷雲細瀑', kind: 'spill', ax: 50, az: 34, yaw: PI / 2, base: CLOUD_Y - 32, width: 1.8, v0: 1.5 },
    { id: 'rimW', name: '西崖垂瀑', kind: 'spill', ax: -34, az: 20, yaw: -PI / 2, base: 1, width: 2.0, v0: 1.5 },
    { id: 'gateS', name: '登仙垂瀑', kind: 'spill', ax: 12, az: -182, yaw: PI, base: CLOUD_Y - 32, width: 2.6, v0: 1.6 },
    { id: 'terrS', name: '南崖垂瀑', kind: 'spill', ax: -24, az: -30, yaw: PI * .8, base: CLOUD_Y - 32, width: 1.8, v0: 1.5 }
  ],
  pois: [
    { id: 'vista', name: '觀瀑台', x: -40, z: -4, y: TERR_Y, note: '宗門廣場西緣，正對雲夢飛瀑' },
    { id: 'lotus', name: '蓮灣', x: -88, z: 8, y: 0 },
    { id: 'spirePair', name: '雙筍峰', x: -146, z: 44, y: 44 },
    { id: 'cliffEdge', name: '登仙台', x: 0, z: -196, y: 6 },
    { id: 'summit', name: '主峰之巔', x: -224, z: -24, y: 118 }
  ],
  // helpers (pure functions of the layout; valid before the engine exists)
  isSafe(x, z) {
    for (const zn of zones) {
      if (!zn.safe) continue;
      if (zn.r != null ? hyp(x - zn.x, z - zn.z) < zn.r : (x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1)) return true;
    }
    return false;
  },
  isWater(x, z) { return waterDist(x, z) < 0; },
  inIsland(x, z) { return blobSD(x, z) < -6; },
  pathDist(x, z, stairsOnly) { // distance (m) to the nearest path edge (0 = on it)
    let best = 1e9;
    for (const p of PATHS) { if (stairsOnly && !p.stairs) continue; const bb = p.bb; if (x < bb[0] - 30 || x > bb[1] + 30 || z < bb[2] - 30 || z > bb[3] + 30) continue; const d = rampDist(p, x, z) - p.w * .5; if (d < best) best = d; }
    return Math.max(best, 0);
  },
  padAt(x, z, margin) { for (const p of PADS) if (!p.soft && hyp(x - p.x, z - p.z) < p.r + (margin || 0)) return p; return null; },
  chasmDist(x, z) { return (x > 10 && x < 115 && z > -95) ? polyDist(x, z, CHASM) : 1e9; },
  heightFn: height,
  _int: { PADS, PATHS, rampDist, getRampY: () => rampY, waterDist, blobSD, polyDist, segDist, ss, lerp, clamp }
};
