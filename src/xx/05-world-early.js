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
  { id: 'gatePlaza', x: 0, z: -174, r: 23, y: 6, b: 10, paved: 1, carve: 1 },   // [XX route] old 山門 plaza: terrain only (keeps the town shelf identical), not exported
  { id: 'landing', x: 4, z: -101, r: 12, y: 24, b: 5, paved: 1, gone: 1 },          // [XX route] gone (pre-route decisions only)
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
  { id: 'stairsMainLo', name: '登仙階（下）', stairs: true, w: 10, pts: [[0, 6, -152], [0, 24, -110]], gone: 1 },
  { id: 'stairsMainUp', name: '登仙階（上）', stairs: true, w: 10, pts: [[0, 24, -92], [0, 40, -46]], gone: 1 },
  { id: 'gateRoad', name: '山門道', w: 7, pts: [[0, 6, -197], [0, 6, -152]], gone: 1 },
  { id: 'stairsLake', name: '觀瀑階', stairs: true, w: 5, pts: [[-36, 40, -28], [-58, 28, -44], [-82, 14, -50], [-100, 4.5, -44], [-98, 2.6, -30]], gone: 1 },
  { id: 'lakeShore', name: '湖畔徑', w: 3.5, pts: [[-98, 2.6, -30], [-90, 3, -21], [-85, 3, -14], [-81, 2.6, 2], [-83, 2.4, 24], [-90, 2.4, 40]] },
  { id: 'bambooRoad', name: '竹林徑', w: 3.5, pts: [[-22, 6, -174], [-58, 8, -163], [-98, 6.5, -142], [-128, 3.6, -113], [-142, 2.2, -105]], gone: 1 },
  { id: 'bambooLake', name: '竹溪徑', w: 3.5, pts: [[-98, 6.5, -142], [-103, 8, -112], [-104, 7, -80], [-100, 4.5, -44]] },
  { id: 'shrineRoad', name: '溪西徑', w: 3.5, pts: [[-160, 2.2, -99], [-172, 4, -92], [-181, 5, -86]] },
  { id: 'mapleRoad0', name: '楓谷徑', w: 3.5, pts: [[22, 6, -174], [60, 8, -166], [100, 10, -142], [140, 12, -112], [165, 18, -86], [177, 24, -71]], gone: 1 },
  { id: 'mapleRoad', name: '楓谷徑', w: 3.5, pts: [[100, 10, -142], [140, 12, -112], [165, 18, -86], [177, 24, -71]], nopre: 1 },   // [XX route] loses its first three nodes
  { id: 'mapleClimb', name: '楓嶺階', stairs: true, w: 4, pts: [[165, 18, -86], [152, 30, -46], [130, 42, -8], [118, 46, 4]] },
  { id: 'bridgeAppW', name: '橋西', w: 5, pts: [[42, 40, 6], [53, 40, 6]] },
  { id: 'bridgeAppE', name: '橋東階', stairs: true, w: 5, pts: [[87, 40, 6], [100, 46, 10]] },
  { id: 'swordRoad', name: '劍冢道', stairs: true, w: 4.5, pts: [[112, 46, 28], [118, 52, 68], [124, 60, 112], [137, 68, 148], [144, 70, 159]] },
  { id: 'northRoad', name: '後山徑', w: 3.5, pts: [[-30, 40, 34], [-35, 40, 62], [-31, 38, 98]] },
  { id: 'pagodaWRoad', name: '藏經階', stairs: true, w: 4, pts: [[-37, 38, 97], [-50, 46, 93], [-60, 52, 89]] },
  { id: 'coldStairs', name: '寒潭階', stairs: true, w: 4, pts: [[-33, 38, 104], [-44, 26, 127], [-58, 12, 147], [-70, 2.6, 160]], gone: 1 }
];

// real water (the engine water plane is y = 0): capsules {x0,z0,x1,z1,r}. Everything outside is dry (cloud sea below).
const LAKE = { x: -128, z: 8, r: 38 };
const POOL = { x: -108, z: 176, r: 25 };
const CREEK0 = [[-134, -24], [-136, -62], [-151, -102], [-176, -134], [-203, -156]];
const CREEK = CREEK0.concat([[-205, -178]]);     // [XX route] one more node: 竹溪 spills into the SW cloud inlet
const WATER = [
  { x0: LAKE.x, z0: LAKE.z, x1: LAKE.x, z1: LAKE.z, r: LAKE.r + 12 },
  { x0: POOL.x, z0: POOL.z, x1: POOL.x, z1: POOL.z, r: POOL.r + 10 }
];
for (let i = 0; i < CREEK0.length - 1; i++) WATER.push({ x0: CREEK[i][0], z0: CREEK[i][1], x1: CREEK[i + 1][0], z1: CREEK[i + 1][1], r: 9 });

// back peak 雲夢主峰 (west of the lake) with the hanging valley that feeds the great waterfall
const PEAK = { x: -232, z: 6, rx: 62, rz: 86, top: 90 };
const WFALL = { z: 8, top: 66, lipX: -173.4, v0: 3.1, width: 12 };   // old coordinates (height() body); exported top = 66 + LIFT
const WF_IX0 = WFALL.lipX + WFALL.v0 * Math.sqrt(2 * (WFALL.top + .2) / 9.81);
const WF_TOP = WFALL.top + 110;     // [XX route] the lip is lifted with the peak: 雲夢飛瀑 falls 176 m into the lake
const WF_IX = WFALL.lipX + WFALL.v0 * Math.sqrt(2 * (WF_TOP + .2) / 9.81);

const COLD_FALL = { px: -120.7, pz: 195.1 };

// the chasm 斷雲澗 between the main terrace and the east peak (crossed by 渡雲橋)
const CHASM = [[76, -62], [67, -22], [71, 22], [63, 64], [70, 104], [57, 150], [60, 200], [44, 252]];

// island footprint: union of discs (signed distance, noise-warped)
const BLOBS = [[0, -12, 202], [-150, -62, 112], [-196, 8, 100], [150, -104, 104], [142, 128, 110], [-98, 160, 92], [-20, 120, 120],
  [0, -288, 100], [-56, -240, 50], [58, -246, 44], [0, -220, 70],
  [-150, -292, 60], [-205, -264, 52], [-250, -218, 40], [-258, -172, 26], [-282, -246, 24], [-112, -320, 40], [-92, -258, 26], [-230, -136, 28]];   // (the last two: town connector, isthmus north shoulder)   // [XX route] 青冥林 west lobe, 鷹嘴脊 isthmus, 虎嘯岩 den, town connector   // [XX town] the low shelf of 煙雨鎮 south of the 山門 (docs/modules/town.md §1.1);
  // the 4th disc (not in the spec) closes the noise-warped gap between the main disc and the shelf under the 望鎮台 scarp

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
  // [XX town] the outer spires right behind the 煙雨鎮 harbour walled the town in: push them out to z ≈ −460…−480, smaller,
  // so they frame the town from the plaza instead of filling its sky (a spire that would land on another one is sunk)
  const moved = [];
  for (let k = N_INNER; k < SPIRES.length; k++) {
    const s = SPIRES[k], dx = s.x + 6, dz = s.z + 300, D = hyp(dx, dz);
    if (s.z > -330 || D > 175) continue;
    const nd = 170 + (D - 100) * .45, ux = dx / D, uz = dz / D;
    s.r *= .62; s.top *= .68; s.x = -6 + ux * nd; s.z = Math.max(-300 + uz * nd, -486 + s.r);
    if (moved.some(m => hyp(m.x - s.x, m.z - s.z) < (m.r + s.r) * 1.1)) s.top = FLOOR; else moved.push(s);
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
  [-232, 6, 70, 1],
  [0, -288, 1.6, 1.6], [-40, -300, 1.8, 1], [36, -290, 1.8, 1], [0, -240, 2, 1]     // [XX town] keep the shelf low (faded out north of z -150)
];
const N_ANCH0 = ANCH.length - 4, N_BLOB0 = 7, N_BLOB1 = 11;   // N_BLOB1: [XX route] the post-town, pre-route set   // [XX town] the pre-town sets (see heightPre: decisions that must not change outside the town)

// ------------------------------------------------------------------ [XX town] 煙雨鎮 — the mortal water town below the 山門
// Canonical layout (docs/modules/town.md). Terrain: flatten (7b) + canal carve (8b) in height(); water: WATER capsules;
// streets / quays: PATHS (town:true); everything else is static data in XX.world.town for the build / life modules.
const TOWN_Y = 1.6, TOWN_BED = -1.8, HARBOUR_BED = -2.4;
const E_ = PI / 2, W_ = -PI / 2, N_ = 0, S_ = PI, SE_ = PI * .75;
// flatten region: superellipse (n 4) round (cx, cz); the north half uses a longer radius so the 山門 scarp (z -199 … -205)
// alone shapes the north edge.
const TOWN_REG = { cx: -6, cz: -288, rx: 64, rz: 86, rzN: 110, n: 4, north: -205, scarp: [-205, -199] };
const townE = (x, z) => { const u = Math.abs(x - TOWN_REG.cx) / TOWN_REG.rx, v = Math.abs(z - TOWN_REG.cz) / (z > TOWN_REG.cz ? TOWN_REG.rzN : TOWN_REG.rz), u2 = u * u, v2 = v * v; return Math.sqrt(Math.sqrt(u2 * u2 + v2 * v2)); };
const TOWN_BB = [-74, 62, -378, -196];
const CANALS = [
  { id: 'main', name: '玉帶河', hw: 3.5, pts: [[16, -209], [14, -222], [8, -250], [2, -278], [-2, -302], [-5, -326], [-8, -342]] },
  { id: 'west', name: '小西河', hw: 2.6, pts: [[2, -270], [-22, -273], [-34, -286], [-37, -312], [-34, -332], [-21, -345]] }
];
const BASINS = [
  { id: 'head', name: '鎮口潭', x: 16, z: -208.5, r: 4 },          // nudged 0.5 m south of the spec (16,-209) so the cascade lands in it
  { id: 'harbour', name: '南湖', x: -8, z: -350, r: 15 },
  { id: 'lotusBay', name: '荷灣', x: -19.5, z: -358.5, r: 8.5 }   // [XX town] an elongated lobe toward the lotus: the harbour is no longer a perfect circle
];
// [XX town] natural earth / reed bank (no stone revetment) on the south and west of 南湖 and round the lotus lobe: 1 = natural
const bankNatural = (x, z) => z > -330 || x > 12 ? 0 : clamp(Math.max(ss(-352, -356.5, z), ss(-16, -19, x) * ss(-349, -352, z)), 0, 1);
for (const c of CANALS) for (let i = 0; i < c.pts.length - 1; i++) WATER.push({ x0: c.pts[i][0], z0: c.pts[i][1], x1: c.pts[i + 1][0], z1: c.pts[i + 1][1], r: c.hw + 2.5, g: 1 });
for (const b of BASINS) WATER.push({ x0: b.x, z0: b.z, x1: b.x, z1: b.z, r: b.r + (b.id === 'head' ? 3 : 4), g: 1 });   // g:1 = town group (bbox early-out in GLSL)
// signed distance to the open water of the town (<0 = water; the water line sits ~0.25 m land-side of it)
function canalDist(x, z) {
  if (x < TOWN_BB[0] || x > TOWN_BB[1] || z < TOWN_BB[2] || z > TOWN_BB[3]) return 1e9;
  let d = 1e9;
  for (const c of CANALS) { const e = polyDist(x, z, c.pts) - c.hw; if (e < d) d = e; }
  for (const b of BASINS) { const e = hyp(x - b.x, z - b.z) - b.r; if (e < d) d = e; }
  return d;
}
// polyline offset (miter, 2D) — used for the quays and the back street
function offsetLine(P, off) {
  const out = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[Math.max(i - 1, 0)], b = P[Math.min(i + 1, P.length - 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const l = hyp(tx, tz) || 1; tx /= l; tz /= l;
    // miter: offset along the bisector normal, scaled so the distance to both neighbouring segments is |off|
    let k = 1;
    if (i > 0 && i < P.length - 1) { const p = P[i - 1], q = P[i], r = P[i + 1]; const ax = q[0] - p[0], az = q[1] - p[1], bx = r[0] - q[0], bz = r[1] - q[1]; const la = hyp(ax, az), lb = hyp(bx, bz); const cs = (ax * bx + az * bz) / (la * lb); k = 1 / Math.max(Math.sqrt((1 + cs) / 2), .5); }
    out.push([P[i][0] + tz * off * k, P[i][1] - tx * off * k]);      // +off = right of the direction of travel
  }
  return out;
}
// lots: [id, style, x, z, yaw, w (frontage), d (depth), floors, site]   (§2.2; 38 structures)
const TOWN_LOTS = [
  ['inn', 'inn', 24.7, -239.5, W_, 13, 11, 2, 'inn'], ['clinic', 'shop', 20.6, -251.5, W_, 8, 9, 1, 'clinic'], ['e3', 'house', 18.4, -257.75, W_, 4.5, 8, 2],
  ['tea', 'tea', 17.6, -270, W_, 12, 10, 1, 'tea'], ['e5', 'house', 14.4, -279.5, W_, 6, 9, 2], ['smith', 'smith', 13.3, -287, W_, 8, 9, 1, 'smith'],
  ['shop', 'shop', 10.0, -307.5, W_, 9, 9, 1, 'shop'], ['e9', 'house', 8.8, -315.5, W_, 6, 9, 2], ['pawn', 'pawn', 8.5, -323.5, W_, 9, 10, 2, 'pawn'],
  ['e11', 'house', 5.6, -331, W_, 5, 7, 1],
  ['r1', 'house', 36.6, -240, E_, 9, 9, 1], ['r2', 'house', 31.6, -252, E_, 9, 9, 2], ['r3', 'house', 27.7, -270, E_, 9, 9, 1], ['r4', 'house', 21.5, -306, E_, 9, 9, 2], ['r5', 'house', 19.5, -322, E_, 8, 9, 1],
  ['w1', 'house', -2.1, -237, E_, 7, 9, 1], ['w2', 'house', -3.7, -244.5, E_, 7, 9, 1], ['w3', 'house', -5.2, -251.5, E_, 7, 9, 2], ['w4', 'house', -5.7, -257.75, E_, 4.5, 8, 2],
  ['board', 'escort', -20, -246, E_, 14, 14, 1, 'board'], ['temple', 'temple', -17, -218, E_, 5, 4.5, 1, 'temple'],
  ['n1', 'house', -28, -225, S_, 8, 9, 2], ['n2', 'house', -38, -227, S_, 7, 8, 1],
  ['wq2', 'house', -26, -259.8, S_, 7, 8, 1], ['wq3', 'house', -17.5, -259.8, S_, 7, 8, 2], ['wq1', 'house', -46, -262, SE_, 8, 9, 1], ['wq4', 'house', -40, -247, E_, 7, 8, 1],
  ['dojo', 'dojo', -16.3, -290.5, E_, 13, 15, 1, 'dojo'], ['hall', 'hall', -19.6, -315, E_, 14, 15, 1, 'hall'], ['i1', 'house', -16.6, -329, E_, 5, 6, 1],
  ['home', 'court', -51.5, -306, E_, 12, 16, 1, 'home'], ['farm2', 'farm', -49, -286, E_, 9, 12, 1, 'farm2'], ['farm1', 'farm', -50, -322, E_, 9, 11, 1, 'farm1'],
  ['farm3', 'farm', -40, -344, SE_, 8, 8, 1, 'farm3'],
  ['gate', 'paifang', 0, -214, N_, 9, 2.4, 1, 'gate'], ['ferry', 'ferryShed', 13, -350, W_, 4.5, 4.5, 1, 'ferry'], ['pav', 'waterPav', -18, -334, S_, 4.5, 4.5, 1]
].map(a => ({ id: a[0], style: a[1], x: a[2], z: a[3], yaw: a[4], w: a[5], d: a[6], floors: a[7], site: a[8] || null }));
for (const L of TOWN_LOTS) {   // footprint helpers: forward f = (sin yaw, cos yaw), right r = (cos yaw, -sin yaw)
  L.fx = Math.sin(L.yaw); L.fz = Math.cos(L.yaw);
  const hx = Math.abs(L.fx) * L.d * .5 + Math.abs(L.fz) * L.w * .5, hz = Math.abs(L.fz) * L.d * .5 + Math.abs(L.fx) * L.w * .5;
  L.bb = [L.x - hx, L.x + hx, L.z - hz, L.z + hz];
}
// distance (m) from a point to a lot footprint (0 inside)
function lotDist(L, x, z) {
  const dx = x - L.x, dz = z - L.z, a = Math.abs(dx * L.fx + dz * L.fz) - L.d * .5, b = Math.abs(dx * L.fz - dz * L.fx) - L.w * .5;
  return hyp(Math.max(a, 0), Math.max(b, 0));
}
// town PATHS (town:true; paved by the road field, drawn on the map). Quays are generated from the canals.
const MAINX = z => { const P = CANALS[0].pts; for (let i = 0; i < P.length - 1; i++) if (z <= P[i][1] && z >= P[i + 1][1]) return lerp(P[i][0], P[i + 1][0], (P[i][1] - z) / (P[i][1] - P[i + 1][1])); return P[z > P[0][1] ? 0 : P.length - 1][0]; };
const TOWN_PATHS = [
  { id: 'xiashan', name: '下山道', stairs: true, w: 6, pts: [[0, 6, -197], [0, TOWN_Y, -211]] },
  // [XX route] the old 鎮西道 climbed north to the 山門 plaza: terrain only now (the town shelf stays byte-identical); the new one
  // leaves 鎮西街 for the 西柵門 and the 青冥林 (road field only: no carve, so the town ground is untouched)
  { id: 'zhenxiRoad0', name: '鎮西道', w: 3.5, carve: 1, pts: [[-44, TOWN_Y, -236], [-54, 2.3, -222], [-56, 4.8, -204], [-55, 7, -184], [-58, 8, -164]] },
  { id: 'zhenxiRoad', name: '鎮西道', w: 3.5, noCarve: 1, trail: 1, pts: [[-44, TOWN_Y, -236], [-58, 1.8, -241], [-72, 2, -247]] },
  { id: 'zhenxi', name: '鎮西街', w: 4, pts: [[-9, TOWN_Y, -233.5], [-44, TOWN_Y, -236]] },
  { id: 'zhenqian', name: '鎮前街', w: 3.2, pts: [[-11.35, TOWN_Y, -231], [-11.35, TOWN_Y, -264]] },   // spec x -10.5 w 3.5: nudged between 鏢局 (x ≤ -13) and w3/w4 (x ≥ -9.7)
  { id: 'zhongzhou', name: '中洲橫街', w: 3, pts: [[-28.8, TOWN_Y, -300], [-9.2, TOWN_Y, -300]] },
  // 後街: main canal + 31.8 m (spec +30.5 overlapped r2-r4 by ~0.5 m), out to x 44 behind r1 (r1's east wall is at x 41.1)
  { id: 'houjie', name: '後街', w: 3, pts: [[44, TOWN_Y, -232], [44, TOWN_Y, -246]].concat([-256, -270, -290, -310, -326].map(z => [MAINX(z) + 31.8, TOWN_Y, z])) },
  { id: 'yudaiLane', name: '玉帶巷', w: 3, pts: [[14.4, TOWN_Y, -262], [30, TOWN_Y, -262]] },
  { id: 'langLane', name: '廊橋巷', w: 3, pts: [[5.8, TOWN_Y, -300], [26, TOWN_Y, -300]] }
];
for (const c of CANALS) for (const side of [1, -1]) {
  const o = offsetLine(c.pts, side * (c.hw + 1.75));
  TOWN_PATHS.push({ id: 'quay_' + c.id + (side > 0 ? 'R' : 'L'), name: '河岸', w: 3.5, quay: c.id, pts: o.map(p => [p[0], TOWN_Y, p[1]]) });
}
{ const h = BASINS[1], q = []; for (let k = 0; k <= 10; k++) { const a = k / 12 * PI; q.push([h.x + Math.cos(a) * (h.r + 1.75), TOWN_Y, h.z + Math.sin(a) * (h.r + 1.75)]); } TOWN_PATHS.push({ id: 'harbourQuay', name: '南湖岸', w: 3.5, quay: 'harbour', pts: q }); }
for (const p of TOWN_PATHS) { p.town = true; PATHS.push(p); }
// paved pads (also scatter-free); y = town level
PADS.push({ id: 'townSquare', x: 0, z: -222, r: 9, y: TOWN_Y, b: 4, paved: 1, town: 1 }, { id: 'dojoYard', x: -12.8, z: -290.5, r: 5.5, y: TOWN_Y, b: 3, paved: 1, town: 1 },
  { id: 'hallYard', x: -14.5, z: -315, r: 4, y: TOWN_Y, b: 3, paved: 1, town: 1 }, { id: 'ferryQuay', x: 11, z: -350, r: 4, y: TOWN_Y, b: 3, paved: 1, town: 1 });
const TOWN_PADS = PADS.filter(p => p.town);
// town ground: TOWN_Y on lots / streets / quays / pads (+3 m), gentle garden undulation elsewhere (≤ +0.6 m)
function townGround(x, z) {
  let d = 1e9;
  for (const L of TOWN_LOTS) { if (x < L.bb[0] - 8 || x > L.bb[1] + 8 || z < L.bb[2] - 8 || z > L.bb[3] + 8) continue; const e = lotDist(L, x, z); if (e < d) d = e; }
  if (d > 3) for (const p of TOWN_PATHS) { if (p.id === 'zhenxiRoad' || p.id === 'zhenxiRoad0' || p.id === 'xiashan') continue; const e = polyDist3(x, z, p.pts) - p.w * .5; if (e < d) d = e; }
  if (d > 3) for (const p of TOWN_PADS) { const e = hyp(x - p.x, z - p.z) - p.r; if (e < d) d = e; }
  if (d > 3) { const e = canalDist(x, z) - 3.5; if (e < d) d = e; }
  const g = ss(3, 8, d);
  return g > 0 ? TOWN_Y + g * .6 * clamp(.5 + N2(x * .07 + 13, z * .07 - 8, 2), 0, 1) : TOWN_Y;
}
function polyDist3(px, pz, P) { let d = 1e9; for (let i = 0; i < P.length - 1; i++) { const e = segDist(px, pz, P[i][0], P[i][2], P[i + 1][0], P[i + 1][2]); if (e < d) d = e; } return d; }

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
let PRE_F = false;          // [XX town] true while heightPre() runs: the terrain as it was before the town
let OLDR = false;           // [XX route] true while heightPre() or heightPrt() runs: the terrain as it was before the route
const PRE_ON = () => { PRE_F = OLDR = true; }, PRE_OFF = () => { PRE_F = OLDR = false; };
function blobSD(x, z) { // signed distance to the island footprint (<0 inside)
  let d = 1e9;
  const nb = PRE_F ? N_BLOB0 : OLDR ? N_BLOB1 : BLOBS.length;
  for (let i = 0; i < nb; i++) { const b = BLOBS[i], e = hyp(x - b[0], z - b[1]) - b[2]; if (e < d) d = e; }
  return d + 16 * N2(x * .011 + 4.1, z * .011 - 2.7, 3) + 7 * N2(x * .075, z * .075 + 9, 2);
}

// ------------------------------------------------------------------ [XX route] 登仙之路 (docs/modules/route.md §2)
// The sect massif is lifted by LIFT through one mask M(x,z) (1 = massif, 0 = lowland: 青冥林 / creek / lake / town / cold pit);
// all old data stays in OLD coordinates inside height(), every exported y of lifted data is old y + LIFT. A cloud rift 雲隙
// cuts the town off from the massif; the only land route is town → 西林 lobe → 鷹嘴脊 isthmus → creek → bamboo → 問道坪 →
// 千級天梯 (switchbacks up the south face, box FACE) → 山門 → plaza. heightPre() (PRE_F) skips every route term.
const LIFT = 110;
// west lowland polygon (x,z): bamboo, creek, shrine, lake basin, camp belt, west lobe (spec WL, vertices moved ≤ 10 m:
// lake shore path / 觀瀑亭 kept low, great-fall lip lifted, den rim low)
const WL = [[-62, -176], [-60, -150], [-62, -120], [-66, -90], [-72, -60], [-74, -30], [-76, 0], [-78, 30], [-94, 52], [-122, 60], [-150, 58],
  [-166, 44], [-167, 20], [-166, -6], [-176, -30], [-200, -48], [-240, -62], [-275, -110], [-292, -170], [-308, -260], [-282, -322], [-200, -352],
  [-120, -347], [-90, -300], [-75, -240], [-70, -200]];
const WL_BB = [-310, -58, -355, 62];
const RIFT = [[-140, -187], [-112, -186], [-70, -185.5], [-30, -185.5], [10, -185.3], [45, -188], [80, -196], [122, -206], [150, -212]];
const RIFT_HW = 8, RIFT_LIP = 3.3;
const riftZ = x => { const P = RIFT; if (x <= P[0][0]) return P[0][1]; for (let i = 0; i < P.length - 1; i++) if (x <= P[i + 1][0]) return lerp(P[i][1], P[i + 1][1], (x - P[i][0]) / (P[i + 1][0] - P[i][0])); return P[P.length - 1][1]; };
const PIT = { x: POOL.x, z: POOL.z, r: 46 };
const FACE = { x0: -62, x1: 64, z0: -200, z1: -52 };     // the stair face box (face field instead of M)
// signed distance to a closed polygon [[x,z]…] (<0 inside)
function polySD(x, z, P) {
  let d = 1e9, inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[j], b = P[i];
    const e = segDist(x, z, a[0], a[1], b[0], b[1]); if (e < d) d = e;
    if (((b[1] > z) !== (a[1] > z)) && (x < (a[0] - b[0]) * (z - b[1]) / (a[1] - b[1]) + b[0])) inside = !inside;
  }
  return inside ? -d : d;
}
// distance (m) from the LOW set into the lifted side (≤ 0 inside the lowland)
function lowDist(x, z) {
  let d = 1e9;
  if (x > WL_BB[0] - 40 && x < WL_BB[1] + 40 && z > WL_BB[2] - 40 && z < WL_BB[3] + 40) d = polySD(x, z, WL);
  if (d <= 0) return d;
  if (x >= -112 && x <= 150 && z < -140) { const e = z - (riftZ(x) - 5); if (e < d) d = e; if (d <= 0) return d; }   // everything south of the rift (town side)
  { const dx = x - PIT.x, dz = z - PIT.z; if (dx > -90 && dx < 90 && dz > -90 && dz < 90) { const e = hyp(dx, dz) - PIT.r - 5 * N2(x * .04 + 9, z * .04, 2); if (e < d) d = e; } }
  return d;
}
// lift mask: 0 in the lowland, a cliff band (talus then a sheer wall) on the lifted side, 1 beyond
function liftM(x, z) {
  const d = lowDist(x, z);
  if (d > 30) return 1;
  // near the great fall the band is narrow so the lip (x -173.4) is fully lifted while the lake shore (x ≥ -166) is low
  const nf = (x < -150 && x > -190 && z > -24 && z < 40) ? 1 - ss(14, 30, Math.abs(z - WFALL.z)) : 0;
  const band = lerp(14, 5.5, nf), t = (d + lerp(4 * N2(x * .045 + 21, z * .045 - 7, 2), .3, nf)) / band;
  if (t <= 0) return 0;
  return t < .3 ? .05 * ss(0, .3, t) : t >= 1 ? 1 : .05 + .95 * ss(.3, 1, t);
}
// ---- 千級天梯 layout (exactly 1000 steps; numbered landings every 100; turning pads at the corners; spec §2.4) ----
const ST = { FOOT_Y: 8, TOP_Y: 150, STEPS: 1000, W: 7, LAND_L: 10, LAND_W: 14 };
ST.RISE = (ST.TOP_Y - ST.FOOT_Y) / ST.STEPS;
// corners (spec K moved ≤ 4 m and re-solved: L2 = turn 1 and L9 = turn 4 are merged corner landings)
const ST_K = [[-44, -166], [43, -150], [-48, -120], [48, -104], [-43, -76], [0, -56]];
const ST_PAD = [null, { hx: 7, land: 'L2' }, { hx: 4.5 }, { hx: 4.5, bulge: 6 }, { hx: 7, land: 'L9' }];   // legs attach 5 m either side of the pad centre
const ST_FC = { x: 0, z: -56, r: 10, y: ST.TOP_Y };          // 山門前 forecourt (L10)
const LAND_NAME = ['', '第一百級', '第二百級', '第三百級', '第四百級', '第五百級', '第六百級', '第七百級', '第八百級', '第九百級', '山門前'];
const stairLay = (function () {
  const K = ST_K, A = [], B = [];
  for (let i = 1; i <= 4; i++) { const sx = i % 2 ? 1 : -1, hx = ST_PAD[i].hx; A[i] = [K[i][0] - sx * hx, K[i][1] - 5]; B[i] = [K[i][0] - sx * hx, K[i][1] + 5]; }
  const len = (a, b) => hyp(b[0] - a[0], b[1] - a[1]);
  const F = K[0], fd = [A[1][0] - F[0], A[1][1] - F[1]], fl = hyp(fd[0], fd[1]), F4 = [F[0] + fd[0] / fl * 4, F[1] + fd[1] / fl * 4];
  const l1 = len(F4, A[1]), l2 = len(B[1], A[2]), l3 = len(B[2], A[3]), l4 = len(B[3], A[4]);
  const r = (l2 + l3 + l4 - 60) / 700, n5 = Math.round((l2 - 20) / r - 200), n7 = Math.round(300 - (l4 - 20) / r);
  const fcd = [ST_FC.x - B[4][0], ST_FC.z - B[4][1]], fcl = hyp(fcd[0], fcd[1]), E = [ST_FC.x - fcd[0] / fcl * ST_FC.r, ST_FC.z - fcd[1] / fcl * ST_FC.r];
  // legs: start, end, items ('f' n = flight of n steps, 'L' k = numbered landing k)
  const legs = [
    { a: F4, b: A[1], it: [['f', 100], ['L', 1], ['f', 100]] },
    { a: B[1], b: A[2], it: [['f', 100], ['L', 3], ['f', 100], ['L', 4], ['f', n5]] },
    { a: B[2], b: A[3], it: [['f', 100 - n5], ['L', 5], ['f', 100], ['L', 6], ['f', n7]] },
    { a: B[3], b: A[4], it: [['f', 100 - n7], ['L', 7], ['f', 100], ['L', 8], ['f', 100]] },
    { a: B[4], b: E, it: [['f', 100]] }
  ];
  const nodes = [], seg = [], lands = [], turns = [], runs = [];
  let step = 0, y = ST.FOOT_Y;
  const node = (x, z, kind, id) => { nodes.push({ x, z, y, step, kind, id: id || null }); };
  node(F[0], F[1], 'foot', 'foot'); node(F4[0], F4[1], 'flat', 'foot');
  legs.forEach((g, li) => {
    const L = len(g.a, g.b), dx = (g.b[0] - g.a[0]) / L, dz = (g.b[1] - g.a[1]) / L;
    let flats = 0, nSteps = 0; for (const t of g.it) if (t[0] === 'L') flats += ST.LAND_L; else nSteps += t[1];
    const run = (L - flats) / nSteps; g.run = run; g.len = L; g.dir = [dx, dz];
    let s = 0;
    for (const t of g.it) {
      if (t[0] === 'f') { const n = t[1]; if (n <= 0) continue; runs.push(+run.toFixed(4)); s += n * run; step += n; y = ST.FOOT_Y + step * ST.RISE; node(g.a[0] + dx * s, g.a[1] + dz * s, 'flight', null); }
      else { const k = t[1]; const s0 = s; s += ST.LAND_L; node(g.a[0] + dx * s, g.a[1] + dz * s, 'land', 'L' + k); lands.push({ k, leg: li, s0, s1: s, dir: [dx, dz], a: [g.a[0] + dx * s0, g.a[1] + dz * s0], b: [g.a[0] + dx * s, g.a[1] + dz * s] }); }
    }
    if (li < 4) {   // corner pad: lower attach A → centre → upper attach B
      const i = li + 1, C = K[i], p = ST_PAD[i];
      nodes[nodes.length - 1].kind = p.land ? 'land' : 'turn'; nodes[nodes.length - 1].id = p.land || 't' + i;
      node(C[0], C[1], p.land ? 'land' : 'turn', p.land || 't' + i); node(B[i][0], B[i][1], p.land ? 'land' : 'turn', p.land || 't' + i);
      if (p.land) lands.push({ k: +p.land.slice(1), corner: i, pad: true }); else turns.push({ id: 't' + i, step, x: C[0], z: C[1], y, hx: p.hx, hz: 8.5, bulge: p.bulge || 0 });
    }
  });
  node(ST_FC.x, ST_FC.z, 'land', 'L10'); nodes[nodes.length - 2].kind = 'land'; nodes[nodes.length - 2].id = 'L10'; lands.push({ k: 10, fc: true });
  let S = 0; for (let i = 0; i < nodes.length; i++) { if (i) S += hyp(nodes[i].x - nodes[i - 1].x, nodes[i].z - nodes[i - 1].z); nodes[i].s = S; }
  return { K, A, B, F, F4, E, legs, nodes, lands, turns, runs, n5, n7, len: S };
})();
// landing records (spec §2.10) and rect pads for the landings / pads
const ST_LAND = [], RPADS = [];
{
  const Lr = stairLay;
  const yawOf = (dx, dz) => Math.atan2(dx, dz);
  for (const q of Lr.lands) {
    const k = q.k, id = 'L' + k, y = ST.FOOT_Y + k * 100 * ST.RISE;
    let rec;
    if (q.fc) {        // 山門前 forecourt: the barrier is the gate opening
      rec = { id, step: 1000, name: LAND_NAME[k], x: ST_FC.x, y: ST_FC.y, z: ST_FC.z, yaw: 0, w: 20, l: 20, turn: false, r: ST_FC.r,
        guard: [{ x: 0, z: -53.5, yaw: PI }], barrier: { a: [-10.6, -51], b: [10.6, -51], y: ST_FC.y }, arenaR: 8, back: { x: -3, z: -62.5, yaw: .35 } };
    } else if (q.pad) {   // merged corner landing: barrier across the upper leg's start
      const i = q.corner, C = Lr.K[i], p = ST_PAD[i], up = Lr.legs[i].dir, Bp = Lr.B[i], Ap = Lr.A[i], sx = i % 2 ? 1 : -1;
      const yaw = yawOf(up[0], up[1]), rx = up[1], rz = -up[0], bx = Bp[0] + up[0] * .5, bz = Bp[1] + up[1] * .5, hw = ST.W / 2 + 1.1;
      rec = { id, step: k * 100, name: LAND_NAME[k], x: C[0], y, z: C[1], yaw, w: 17, l: p.hx * 2, turn: true,
        guard: [{ x: C[0] - sx * 3, z: C[1] + 4.2, yaw: yawOf(-up[0], -up[1]) }, { x: C[0] + sx * 1.5, z: C[1] + 3, yaw: yawOf(-up[0], -up[1]) }, { x: C[0] + sx * 1.5, z: C[1] + 6.2, yaw: yawOf(-up[0], -up[1]) }],
        barrier: { a: [bx - rx * hw, bz - rz * hw], b: [bx + rx * hw, bz + rz * hw], y }, arenaR: 7.5, back: { x: Ap[0] + sx * 3, z: Ap[1] - 1, yaw: yawOf(sx, 0) } };
      RPADS.push({ id: 'pad' + id, land: id, x: C[0], z: C[1], ux: 1, uz: 0, hl: p.hx, hw: 8.5, y, b: .05 });
    } else {
      const dx = q.dir[0], dz = q.dir[1], cx = (q.a[0] + q.b[0]) / 2, cz = (q.a[1] + q.b[1]) / 2, rx = dz, rz = -dx, w = k === 6 ? 16 : ST.LAND_W, hw = ST.W / 2 + 1.1;
      const bx = q.b[0] + dx * .5, bz = q.b[1] + dz * .5, gy = yawOf(-dx, -dz);
      rec = { id, step: k * 100, name: LAND_NAME[k], x: cx, y, z: cz, yaw: yawOf(dx, dz), w, l: ST.LAND_L, turn: false,
        guard: [-1, 0, 1].map(o => ({ x: cx + dx * 2.6 + rx * o * 3.4, z: cz + dz * 2.6 + rz * o * 3.4, yaw: gy })).sort((a, b) => hyp(a.x - cx - dx * 2.6, a.z - cz - dz * 2.6) - hyp(b.x - cx - dx * 2.6, b.z - cz - dz * 2.6)),
        barrier: { a: [bx - rx * hw, bz - rz * hw], b: [bx + rx * hw, bz + rz * hw], y }, arenaR: 8, back: { x: cx - dx * 2.8, z: cz - dz * 2.8, yaw: yawOf(dx, dz) } };
      // the bulge is a notch cut into the rock on the uphill (north) side; a south bulge would sit over the rock shelf below,
      // whose top rises along the leg to within a step of the landing. The notch keeps ≥ 3 m of rock to the next leg up.
      const sg = rz < 0 ? -1 : 1, rh = ST.W / 2 + .35, up = Lr.legs[q.leg + 1];
      const segD = (px, pz) => up ? segDist(px, pz, up.a[0], up.a[1], up.b[0], up.b[1]) : 1e9;
      let ext = w - 2 * rh;
      while (ext > 0 && Math.min(segD(q.a[0] + sg * rx * (rh + ext), q.a[1] + sg * rz * (rh + ext)), segD(q.b[0] + sg * rx * (rh + ext), q.b[1] + sg * rz * (rh + ext))) < rh + 3) ext -= .25;
      ext = Math.max(ext, 0); rec.w = 2 * rh + ext;
      RPADS.push({ id: 'pad' + id, land: id, x: cx + sg * rx * ext / 2, z: cz + sg * rz * ext / 2, ux: dx, uz: dz, hl: ST.LAND_L / 2, hw: rh + ext / 2, y, b: .05 });
    }
    ST_LAND.push(rec);
  }
  ST_LAND.sort((a, b) => a.step - b.step);
  RPADS.push({ id: 'padGate', x: 0, z: -49, ux: 0, uz: 1, hl: 5, hw: 10.6, y: ST.TOP_Y, b: 2 });     // forecourt → 山門 opening → plaza, level
  for (const t of stairLay.turns) RPADS.push({ id: 'pad' + t.id, turn: t.id, x: t.x + (t.bulge ? t.bulge / 2 : 0), z: t.z, ux: 1, uz: 0, hl: t.hx + (t.bulge ? t.bulge / 2 : 0), hw: t.hz, y: t.y, b: .05 });
  for (const r of RPADS) { const e = Math.abs(r.ux) * r.hl + Math.abs(r.uz) * r.hw, f = Math.abs(r.uz) * r.hl + Math.abs(r.ux) * r.hw; r.bb = [r.x - e - 3, r.x + e + 3, r.z - f - 3, r.z + f + 3]; r.rr = hyp(r.hl, r.hw); }
}
const rectDist = (r, x, z) => { const dx = x - r.x, dz = z - r.z, a = Math.abs(dx * r.ux + dz * r.uz) - r.hl, b = Math.abs(dx * r.uz - dz * r.ux) - r.hw; return a > 0 || b > 0 ? hyp(Math.max(a, 0), Math.max(b, 0)) : Math.max(a, b); };
// the 千級天梯 path (one node at every flight end / landing end: rampY is exact everywhere)
const TIANTI = { id: 'tianti', name: '千級天梯', stairs: true, tianti: true, w: ST.W, blend: 1.6, pts: stairLay.nodes.map(n => [n.x, n.y, n.z]) };
// face rungs: legs (strips), corner pads, foot pad and forecourt, as functions of x (spec §2.4: legs on ledges cut into sheer rock)
const RUNGS = (function () {
  const R = [], nd = stairLay.nodes;
  // split the node list into straight legs at the pads (pad nodes belong to the pads)
  const legNodes = []; let cur = [];
  for (let i = 1; i < nd.length - 1; i++) {   // skip the foot centre and the forecourt centre
    const n = nd[i]; cur.push(n);
    if ((n.kind === 'turn' || (n.kind === 'land' && /^L(2|9)$/.test(n.id))) && cur.length > 1) { legNodes.push(cur); cur = []; i += 2; cur.push(nd[i]); }
  }
  if (cur.length > 1) legNodes.push(cur);
  legNodes.forEach((L, li) => {
    const P = L.slice().sort((a, b) => a.x - b.x), a = P[0], b = P[P.length - 1], ang = Math.atan2(b.z - a.z, b.x - a.x);
    R.push({ id: 'leg' + (li + 1), low: li === 0, xa: a.x, xb: b.x, hz: ST.W / 2 / Math.cos(ang) + .3, P,
      zAt(x) { const t = (x - this.xa) / (this.xb - this.xa); return lerp(this.P[0].z, this.P[this.P.length - 1].z, t); },
      yAt(x) { const P = this.P; for (let i = 0; i < P.length - 1; i++) if (x <= P[i + 1].x) return lerp(P[i].y, P[i + 1].y, (x - P[i].x) / (P[i + 1].x - P[i].x || 1)); return P[P.length - 1].y; } });
  });
  for (let i = 1; i <= 4; i++) {
    const C = stairLay.K[i], p = ST_PAD[i], y = ST.FOOT_Y + stairLay.nodes.find(n => n.id === (p.land || 't' + i)).step * ST.RISE;
    const xa = i % 2 ? C[0] - p.hx : -52.5, xb = i % 2 ? 52.5 : C[0] + p.hx;     // west pads share x ≥ -52.5, east pads x ≤ 52.5
    R.push({ id: p.land || 't' + i, low: i === 1, xa, xb, hz: 8.5, zc: C[1], y, zAt() { return this.zc; }, yAt() { return this.y; } });
  }
  R.push({ id: 'foot', low: true, xa: -50, xb: -37, hz: 7, zAt() { return -166; }, yAt() { return ST.FOOT_Y; } });
  R.push({ id: 'L10', xa: -ST_FC.r, xb: ST_FC.r, hz: ST_FC.r, zAt() { return ST_FC.z; }, yAt() { return ST_FC.y; } });
  return R;
})();
// face field inside FACE: h0 = old (unlifted) terrain, hl = lifted terrain
function faceH(x, z, h0, hl) {
  let lo = null, loZ = -1e9, hi = null, hiZ = 1e9, loY = 0;
  for (let i = 0; i < RUNGS.length; i++) {
    const r = RUNGS[i]; if (x < r.xa || x > r.xb) continue;
    const zc = r.zAt(x), hz = r.id === 'L10' ? Math.sqrt(Math.max(ST_FC.r * ST_FC.r - x * x, 0)) : r.hz;
    if (z >= zc - hz && z <= zc + hz) return r.yAt(x);
    if (zc + hz < z) { if (zc > loZ) { loZ = zc; lo = r; } }
    else if (zc < hiZ) { hiZ = zc; hi = r; }
  }
  if (!lo) return !hi ? (x < 0 ? h0 : hl) : (x < 0 || hi.low ? h0 : hl);
  // between two legs: a rock shelf 6.5 m below the upper leg and ≥ 10 m above the lower one, so each leg runs along the
  // top of a sheer band (seen from the town) and there is no way up but the treads (≥ 2 walk / jump steps over the 2 m
  // grid); above the top rung the rock stands 9.5 m over it and only connects to the plaza.
  const n = N2(x * .13 + 3, z * .13 - 5, 2);
  if (!hi) return lo.yAt(x) + 9.5 + .7 * n;
  return Math.max(hi.yAt(x) - 6.5, lo.yAt(x) + 10) + .6 * n;
}
// new pads (final heights): camp, foot, forecourt, den, hut, 千年古樟 clearing (+ the rect landing pads)
const PADS2 = [
  { id: 'camp', name: '問道坪', x: -70, z: -158, r: 11, y: 8, b: 4, pave: 5, trailPave: 11 },
  { id: 'foot', name: '天梯腳', x: -42, z: -166, r: 7, y: 8, b: 3, pave: 7 },
  { id: 'forecourt', name: '山門前', x: 0, z: -56, r: 10, y: ST.TOP_Y, b: 1.2, pave: 10 },
  { id: 'den', name: '虎嘯岩', x: -284, z: -246, r: 13, y: 14, b: 5, trailPave: 9 },
  { id: 'hut', name: '獵戶棚', x: -226, z: -258, r: 6, y: null, b: 4, trailPave: 6 },
  { id: 'treeHollow', name: '千年古樟', x: -168, z: -296, r: 10, y: null, b: 6 }
];
// forest trails (w 3, earth look) and the side trails; y are snapped to the terrain at the first bake (routeInit)
const PATHS2 = [TIANTI,
  { id: 'xilinRoad', name: '西林道', w: 3, trail: true, pts: [[-72, 2, -247], [-102, 3, -256], [-132, 4, -272], [-165, 5, -280], [-198, 6, -268], [-228, 7, -246], [-252, 8, -212], [-258, 8, -180], [-246, 7, -152], [-228, 6, -138], [-206, 5, -122], [-196, 5, -104], [-181, 5, -86]] },
  { id: 'zhuxiRoad', name: '竹林徑', w: 3.5, trail: true, pts: [[-142, 2.2, -105], [-128, 3.6, -113], [-98, 6.5, -142], [-80, 8, -155], [-70, 8, -158], [-50, 8, -164.5], [-44, 8, -166]] },
  { id: 'pondPath', name: '墨潭徑', w: 2.5, trail: true, pts: [[-165, 5, -280], [-180, 5, -292], [-189, 4, -298]] },
  { id: 'denPath', name: '虎嘯徑', w: 2.5, trail: true, pts: [[-228, 7, -246], [-250, 9, -250], [-268, 13, -247]] },
  { id: 'cratePath', name: '林口小徑', w: 2.5, trail: true, pts: [[-102, 3, -256], [-111, 3, -263], [-116, 3, -266]] }
];
for (const p of PATHS2) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const q of p.pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]); }
  const m = p.w * .5 + 12; p.bb = [x0 - m, x1 + m, z0 - m, z1 + m]; p.route = true;
  let len = 0; for (let i = 0; i < p.pts.length - 1; i++) len += hyp(p.pts[i + 1][0] - p.pts[i][0], p.pts[i + 1][2] - p.pts[i][2]); p.len = len;
}
const POND = { x: -199, z: -309, r: 12, bed: -1.6 };   // [XX route] (AD17) r 9 → 12, centre moved 5 m SW so the tortoise stele keeps its bank
WATER.push({ x0: POND.x, z0: POND.z, x1: POND.x, z1: POND.z, r: POND.r + 3, g: 2, route: 1 });
WATER.push({ x0: CREEK0[CREEK0.length - 1][0], z0: CREEK0[CREEK0.length - 1][1], x1: CREEK[CREEK.length - 1][0], z1: CREEK[CREEK.length - 1][1], r: 9, g: 2, route: 1 });
// rocky knolls in the forest (break the sight lines; one steep side): [x, z, r, h, steep-side angle]
const KNOLLS = [[-140, -306, 15, 9, 2.2], [-232, -290, 13, 8, -1.2], [-182, -252, 11, 6, .4], [-118, -292, 10, 7, 3.4], [-262, -270, 9, 6, 1.3], [-210, -330, 12, 7, -2.6], [-218, -150, 10, 7, .8], [-236, -112, 11, 8, -2]];
// spires inside the stair face are removed (they stood beside the old 登仙階); lifted tops are filled lazily (liftM needs the engine noise)
const SPIRE_LIFT = new Float32Array(SPIRES.length).fill(NaN);
for (const s of SPIRES) s.inFace = !s.outer && s.x > FACE.x0 - 4 && s.x < FACE.x1 + 4 && s.z > FACE.z0 + 30 && s.z < FACE.z1;
{ // outer spires above the plaza's horizon: taller (the sect now stands 110 m higher); the south sector (the town's sky) stays
  for (let i = N_INNER; i < SPIRES.length; i++) { const s = SPIRES[i], a = Math.atan2(s.x, s.z); if (s.top > 110 && Math.abs(Math.abs(a) - PI) > .62) s.boost = 55; }
}
// lazy route init (needs the engine noise): trail node heights snapped to the terrain and smoothed (slope ≤ .35)
let ROUTE_OK = false, ROUTE_BUSY = false;
function routeInit() {
  if (ROUTE_OK || ROUTE_BUSY || typeof fbm !== 'function') return;
  ROUTE_BUSY = true;
  try {
    for (const p of PATHS2) {
      if (!p.trail) continue;
      const src = p.pts, out = [];
      for (let i = 0; i < src.length - 1; i++) {
        const a = src[i], b = src[i + 1], L = hyp(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.ceil(L / 8));
        for (let k = 0; k < n; k++) { const t = k / n; out.push([lerp(a[0], b[0], t), 0, lerp(a[2], b[2], t)]); }
      }
      out.push([src[src.length - 1][0], 0, src[src.length - 1][2]]);
      for (const q of out) { let s = 0; for (const o of [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) s += height(q[0] + o[0], q[2] + o[1]); q[1] = s / 5; }
      for (let it = 0; it < 3; it++) for (let i = 1; i < out.length - 1; i++) out[i][1] = (out[i - 1][1] + 2 * out[i][1] + out[i + 1][1]) / 4;
      if (p.id === 'zhuxiRoad') { out[0][1] = 2.2; for (const q of out) if (hyp(q[0] + 70, q[2] + 158) < 12 || hyp(q[0] + 44, q[2] + 166) < 4) q[1] = 8; }
      if (p.id === 'denPath' || p.id === 'pondPath' || p.id === 'cratePath') {     // side trails: from the main trail's height to their end, straight
        const X = PATHS2[1], a = out[0]; let best = 1e9, y0 = a[1];
        for (const q of X.pts) { const d = hyp(q[0] - a[0], q[2] - a[2]); if (d < best) { best = d; y0 = q[1]; } }
        const y1 = p.id === 'denPath' ? 14 : out[out.length - 1][1], L = p.len;
        let s = 0; for (let i = 0; i < out.length; i++) { if (i) s += hyp(out[i][0] - out[i - 1][0], out[i][2] - out[i - 1][2]); out[i][1] = lerp(y0, y1, s / L); }
        p.pts.length = 0; for (const q of out) p.pts.push(q); continue;
      }
      for (let it = 0; it < 4; it++) {
        for (let i = 1; i < out.length; i++) { const L = hyp(out[i][0] - out[i - 1][0], out[i][2] - out[i - 1][2]), m = .3 * L; out[i][1] = clamp(out[i][1], out[i - 1][1] - m, out[i - 1][1] + m); }
        for (let i = out.length - 2; i >= 0; i--) { const L = hyp(out[i][0] - out[i + 1][0], out[i][2] - out[i + 1][2]), m = .3 * L; out[i][1] = clamp(out[i][1], out[i + 1][1] - m, out[i + 1][1] + m); }
      }
      p.pts.length = 0; for (const q of out) p.pts.push(q);
    }
    for (const pd of PADS2) if (pd.y == null) pd.y = height(pd.x, pd.z);
    for (let i = 0; i < SPIRES.length; i++) { const s = SPIRES[i]; SPIRE_LIFT[i] = s.outer ? (s.boost || 0) : s.inFace ? 0 : LIFT * liftM(s.x, s.z); }
    ROUTE_OK = true;
  } catch (e) { if (XX.logErr) XX.logErr('world:routeInit', e); }
  ROUTE_BUSY = false;
}
// route terms (after the old body, before the spires): lift, chasm core, face, pads, knolls, pond, den rim, trails, bastions, rift
function routeTerms(x, z, h0) {
  let h = h0 + LIFT * liftM(x, z) * ss(FLOOR + 1, FLOOR + 24, h0);      // the abyss floor round the island is not lifted
  // the chasm keeps its floor in the abyss (the old carve lifted with both rims)
  if (x > 24 && x < 100 && z > -60 && h < 75 && h0 < -20) h = h0;
  // stair face
  if (x > FACE.x0 && x < FACE.x1 && z > FACE.z0 && z < FACE.z1) {
    const w = Math.min(ss(FACE.x0, FACE.x0 + 4, x), 1 - ss(FACE.x1 - 4, FACE.x1, x), ss(FACE.z0, FACE.z0 + 4, z));
    if (w > 0) { const hf = faceH(x, z, h0, h); h = w >= 1 ? hf : lerp(h, hf, w); }
  }
  // forest knolls (rolling forest floor with rocky outcrops)
  if (x < -100 && z < -100) for (let i = 0; i < KNOLLS.length; i++) {
    const k = KNOLLS[i], dx = x - k[0], dz = z - k[1]; if (dx > k[2] || dx < -k[2] || dz > k[2] || dz < -k[2]) continue;
    const d = hyp(dx, dz) / k[2]; if (d >= 1) continue;
    const side = (dx * Math.cos(k[4]) + dz * Math.sin(k[4])) / k[2];
    h += k[3] * ss(1, lerp(.55, .82, ss(-.2, .6, side)), d) * (.85 + .3 * N2(x * .2 + i, z * .2, 2));
  }
  // pads (round, then the rect landings / turning pads)
  for (let i = 0; i < PADS2.length; i++) {
    const p = PADS2[i]; if (p.y == null) continue; const d = hyp(x - p.x, z - p.z);
    if (d < p.r + p.b) { const w = 1 - ss(p.r, p.r + p.b, d); h = lerp(h, p.y, w); }
  }
  if (x > FACE.x0 && x < FACE.x1 && z > FACE.z0 && z < FACE.z1 + 12) for (let i = 0; i < RPADS.length; i++) {
    const r = RPADS[i]; if (x < r.bb[0] || x > r.bb[1] || z < r.bb[2] || z > r.bb[3]) continue;
    const d = rectDist(r, x, z); if (d < r.b) h = lerp(r.y, h, ss(0, r.b, d));
  }
  // 墨潭 pond basin + the 虎嘯岩 den rim (one entrance from the east)
  { const d = hyp(x - POND.x, z - POND.z) - POND.r; if (d < 6) h = Math.min(h, d < 0 ? lerp(POND.bed, .1, ss(-6, 0, d)) : lerp(.1, h, ss(0, 6, d))); }
  { const dx = x + 284, dz = z + 246, d = hyp(dx, dz); if (d > 12 && d < 21) { const ent = 1 - ss(.35, .6, Math.abs(Math.atan2(dz, dx))); h += (1 - ent) * 5.5 * ss(12.8, 14.5, d) * (1 - ss(18, 21, d)) * (.8 + .4 * N2(x * .3, z * .3, 2)); } }
  // ramps (stairs / trails), same carve as the old body (butt ends); the 千級天梯 has a 1.6 m blend so the walls stay sheer
  if (ROUTE_OK) for (let i = 0; i < PATHS2.length; i++) {
    const p = PATHS2[i], bb = p.bb; if (p.tianti || x < bb[0] || x > bb[1] || z < bb[2] || z > bb[3]) continue;
    const d = rampDist(p, x, z), hw = p.w * .5;
    if (d < hw + 9) h = lerp(rampY, h, ss(hw + .5, hw + (p.stairs ? 6 : 8.5), d));
  }
  // (the 千級天梯 itself is not ramp-carved: the face field's rungs are its exact tread line with hard edges — a blend band
  // along a slanted leg would be a walkable ramp up to the rock between the legs)
  // 山門 bastions: rock walls flank the gate so the forecourt reaches the plaza only through the gate
  if (z > -60 && z < -43 && x > -24 && x < 24) { const ax = Math.abs(x); if (ax > 10.6) { const k = ss(10.6, 11.2, ax) * (1 - ss(21, 23, ax)) * ss(-60.5, -59.8, z) * (1 - ss(-44.6, -44, z)); h = Math.max(h, lerp(h, ST.TOP_Y + 13 + 1.5 * N2(x * .3, z * .3, 2), k)); } }
  // the rift 雲隙 (last: nothing fills it)
  if (x > -150 && x < 160 && z < -150 && z > -240 && !(z < -199 && x > TOWN_BB[0] && x < TOWN_BB[1] && townE(x, z) < 1)) {   // (the town shelf stays byte-identical)
    const rz = riftZ(x), dz = z - rz; let hw = RIFT_HW + 1.6 * N2(x * .06 + 7, z * .06, 2);
    if (dz < 0 && x > -40 && x < 40) hw = Math.min(hw, RIFT_HW);           // the 望鎮台 deck (back wall z -198.6) stays whole
    const d = Math.abs(dz) * (x > 60 ? Math.cos(Math.atan2(10, 42)) : 1);
    if (d < hw + RIFT_LIP) h = lerp(FLOOR, h, ss(hw, hw + RIFT_LIP, d));
  }
  return h;
}

// ------------------------------------------------------------------ the height function
function height(x, z) {
  if (!OLDR && !ROUTE_OK) routeInit();
  // 0. far outside: only spires on the abyss floor
  const sd = blobSD(x, z);
  let h;
  if (sd > 40) h = FLOOR;
  else {
    // 1. broad shape: inverse-distance blend of anchors + noise
    let sw = 0, sh = 0;
    for (let i = 0; i < N_ANCH0; i++) { const a = ANCH[i], dx = x - a[0], dz = z - a[1], d2 = dx * dx + dz * dz + 260; const w = a[3] / (d2 * d2); sw += w; sh += w * a[2]; }
    if (!PRE_F && z < -150 && x > -125 && x < 120) { const f = ss(-150, -185, z) * (1 - ss(80, 120, hyp(x + 4, z + 284))); for (let i = N_ANCH0; i < ANCH.length; i++) { const a = ANCH[i], dx = x - a[0], dz = z - a[1], d2 = dx * dx + dz * dz + 260; const w = f * a[3] / (d2 * d2); sw += w; sh += w * a[2]; } }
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
        const pd = hyp(x - (OLDR ? WF_IX0 : WF_IX), z - WFALL.z);  // plunge pool under the great waterfall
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
    if (x < -110 && x > -225 && z < 0 && z > (OLDR ? -175 : -192)) {
      const d = polyDist(x, z, OLDR ? CREEK0 : CREEK);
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
      const p = PADS[i]; if (PRE_F ? p.town : !OLDR && p.gone) continue;
      const d = hyp(x - p.x, z - p.z);
      if (d < p.r + p.b) { const w = 1 - ss(p.r, p.r + p.b, d); h = lerp(h, p.y, p.soft ? w * p.soft : w); }
    }
    // 7b. [XX town] flatten the town shelf (superellipse) below the 山門 scarp
    const inTown = !PRE_F && x > TOWN_BB[0] && x < TOWN_BB[1] && z > TOWN_BB[2] && z < TOWN_BB[3];
    if (inTown) {
      const w = (1 - ss(.86, 1, townE(x, z))) * (1 - ss(TOWN_REG.scarp[0], TOWN_REG.scarp[1], z));
      if (w > 0) h = lerp(h, townGround(x, z), w);
    }
    // 8. ramps (stairs / paths): the terrain is set to the path height within the width and blended out beyond
    for (let i = 0; i < RAMPS.length; i++) {
      const p = RAMPS[i], bb = p.bb;
      if (x < bb[0] || x > bb[1] || z < bb[2] || z > bb[3] || (PRE_F ? (p.town || p.nopre) : OLDR ? (p.nopre || p.noCarve) : (p.gone || p.noCarve))) continue;
      const d = rampDist(p, x, z), hw = p.w * .5;
      if (d < hw + 9) h = lerp(rampY, h, ss(hw + .5, hw + (p.stairs ? 6 : 8.5), d));
    }
    // 8b. [XX town] canals and basins, carved after the ramps so a quay street can never fill them
    if (inTown) {
      for (const c of CANALS) {
        const d = polyDist(x, z, c.pts) - c.hw;
        if (d < 1.2) h = Math.min(h, d <= -.8 ? TOWN_BED : lerp(TOWN_BED, TOWN_Y, (d + .8) / 2));
      }
      for (const b of BASINS) {
        const r0 = hyp(x - b.x, z - b.z), d = r0 - b.r;
        if (d >= 4.5) continue;
        const bed = b.id === 'harbour' ? lerp(HARBOUR_BED, TOWN_BED, clamp(r0 / b.r, 0, 1)) : b.id === 'lotusBay' ? lerp(-1.3, -.9, clamp(r0 / b.r, 0, 1)) : TOWN_BED;
        const nf = b.id === 'head' ? 0 : bankNatural(x, z);
        const stone = d >= 1.2 ? 1e9 : d <= -.8 ? bed : lerp(bed, TOWN_Y, (d + .8) / 2);
        const soft = d >= 4.5 ? 1e9 : d >= 0 ? lerp(.06, TOWN_Y, ss(0, 4.5, d)) : lerp(bed, .06, ss(-4, 0, d));   // shelving earth bank
        const v = lerp(Math.min(stone, 9), Math.min(soft, 9), nf); if (v < 8.9) h = Math.min(h, v);
      }
    }
    // 9. in-island spires are added below; island rim: plunge to the abyss
    if (sd > -30) {
      // [XX town] south shore of 煙雨鎮: a rock lip (flat to the edge, then a sheer drop) instead of a rounded grass dome
      const tS = !PRE_F && z < -318 && x > -100 && x < 90 ? ss(-318, -336, z) * (1 - ss(70, 95, Math.abs(x + 6))) : 0;
      const rim = ss(-26, 2, sd) * (1 - tS);      // 0 inside … 1 at the edge
      const ledge = lerp(6 * N2(x * .03 + 50, z * .03, 3), 8, tS);
      h = lerp(h, Math.min(h, FLOOR + (h - FLOOR) * (1 - ss(-9 + ledge, 3 + ledge, sd))), 1);
      h -= rim * 3 * (1 - ss(0, 6, sd));
      if (tS > 0) h = Math.min(h, lerp(h, TOWN_Y + .25 + .3 * N2(x * .06 - 7, z * .06, 2), tS));   // keep the shore low and level up to the lip
      if (tS > 0) { const ln = 1.5 * N2(x * .08 + 3, z * .08, 2); h = lerp(h, Math.min(h, -11 + 3 * N2(x * .05, z * .05 + 5, 2)), ss(-6.5 + ln, -3.2 + ln, sd) * tS); }
      if (sd > 0) h = lerp(h, FLOOR, ss(0, 14, sd));
    }
    // [XX route] 登仙之路: lift, stair face, forest, rift (docs/modules/route.md §2)
    if (!OLDR) h = routeTerms(x, z, h);
  }
  // 10. spires
  for (let i = 0; i < SPIRES.length; i++) {
    const s = SPIRES[i], dx = x - s.x, dz = z - s.z, R = s.r * 1.25;
    if (dx > R || dx < -R || dz > R || dz < -R) continue;
    let sl = 0; if (!OLDR) { if (s.inFace) continue; sl = SPIRE_LIFT[i]; if (sl !== sl) sl = 0; }
    const a = Math.atan2(dz, dx);
    const e = hyp(dx, dz) / (s.r * (1 + .16 * Math.sin(a * 3 + s.seed) + .09 * Math.sin(a * 7 - s.seed * 2))) * (1 + .13 * N2(x * .1 + s.seed, z * .1, 2));
    if (e >= 1.15) continue;
    // shaft with a domed crown + a lower shoulder on some sides (ledges for pines), near-vertical flanks
    const es = e / .72, es2 = es * es, shaft = es < 1 ? 1 - es2 * es2 * es2 : 0;
    const sf = clamp(.42 + .9 * N2(Math.cos(a) * 1.3 + s.seed, Math.sin(a) * 1.3 - s.seed, 2), 0, .72), e4 = e * e * e * e, shoulder = sf * Math.max(1 - e4 * e4, 0);
    const col = Math.max(shaft * (.84 + .16 * Math.cos(es * 1.5)), shoulder);
    const top = sl + s.top + (s.r > 14 ? 12 * N2(x * .05 + s.seed, z * .05, 2) : 4 * N2(x * .09 + s.seed, z * .09, 2));
    const y = FLOOR + (top - FLOOR) * col - 6 * ss(1, 1.15, e);
    if (y > h) h = y;
  }
  // world border: always the abyss floor so the clamped far terrain is flat
  const bd = Math.max(Math.abs(x), Math.abs(z));
  if (bd > 496) h = lerp(h, FLOOR, ss(496, 508, bd));
  return h;
}
window.XX_heightFn = function (x, z) { return height(x, z); };
// [XX town] the terrain without the town (blobs, anchors, pads, paths, flatten, canals) — used by 30-world so that every
// tree / rock decision outside the town is made exactly as before (the scatter RNG sequences stay identical).
function heightPre(x, z) { PRE_ON(); try { return height(x, z); } finally { PRE_OFF(); } }
window.XX_heightPre = heightPre;
// the pre-town footprint / water / pads / paths, for the same decisions (30-world, engine cliff boulders)
const PRE_WIN = [-118, 112, -398, -158];      // x0, x1, z0, z1: outside it height() === heightPre() (checked offline, 2 m grid)
// [XX route] the route changes the terrain everywhere (lift): PRE now describes the pre-town AND pre-route world on the whole map
const PRE_N = 512, PRE_CELL = 2, PRE_HALF = 512, preNodes = new Float32Array((PRE_N + 1) * (PRE_N + 1)).fill(NaN); let preCount = 0;
const preNode = (i, j) => { const k = j * (PRE_N + 1) + i; let v = preNodes[k]; if (v !== v) { v = preNodes[k] = heightPre(-PRE_HALF + i * PRE_CELL, -PRE_HALF + j * PRE_CELL); preCount++; } return v; };
const PRE = {
  win: PRE_WIN,
  inWin: (x, z) => x > -510 && x < 510 && z > -510 && z < 510,     // [XX route] everywhere (was the town window PRE_WIN)
  // bilinear like the engine's hBase over the baked grid, nodes evaluated lazily (only where a decision asks)
  hAt(x, z) {
    const tx = clamp((x + PRE_HALF) / PRE_CELL, 0, PRE_N - 1.001), tz = clamp((z + PRE_HALF) / PRE_CELL, 0, PRE_N - 1.001), i = Math.floor(tx), j = Math.floor(tz), fx = tx - i, fz = tz - j;
    return lerp(lerp(preNode(i, j), preNode(i + 1, j), fx), lerp(preNode(i, j + 1), preNode(i + 1, j + 1), fx), fz);
  },
  blobSD(x, z) { PRE_ON(); try { return blobSD(x, z); } finally { PRE_OFF(); } },
  waterDist(x, z) { let d = 1e9; for (const c of WATER) { if (c.g) continue; const e = segDist(x, z, c.x0, c.z0, c.x1, c.z1) - c.r; if (e < d) d = e; } return d; },
  padAt(x, z, margin) { for (const p of PADS) if (!p.soft && !p.town && hyp(x - p.x, z - p.z) < p.r + (margin || 0)) return p; return null; },
  pathDist(x, z, stairsOnly) {
    let best = 1e9;
    for (const p of PATHS) { if (p.town || p.nopre || (stairsOnly && !p.stairs)) continue; const bb = p.bb; if (x < bb[0] - 30 || x > bb[1] + 30 || z < bb[2] - 30 || z > bb[3] + 30) continue; const d = rampDist(p, x, z) - p.w * .5; if (d < best) best = d; }
    return Math.max(best, 0);
  },
  nodes: () => preCount
};
// [XX route] the post-town, pre-route terrain (town window only): 30-world's town new-land pass decides on it, so the trees /
// rocks it adds round the town stay exactly as before the route
function heightPrt(x, z) { OLDR = true; try { return height(x, z); } finally { OLDR = false; } }
const prtNodes = new Map();
const prtNode = (i, j) => { const k = j * (PRE_N + 1) + i; let v = prtNodes.get(k); if (v === undefined) { v = heightPrt(-PRE_HALF + i * PRE_CELL, -PRE_HALF + j * PRE_CELL); prtNodes.set(k, v); } return v; };
const PRT = {
  win: PRE_WIN,
  hAt(x, z) {
    const tx = clamp((x + PRE_HALF) / PRE_CELL, 0, PRE_N - 1.001), tz = clamp((z + PRE_HALF) / PRE_CELL, 0, PRE_N - 1.001), i = Math.floor(tx), j = Math.floor(tz), fx = tx - i, fz = tz - j;
    return lerp(lerp(prtNode(i, j), prtNode(i + 1, j), fx), lerp(prtNode(i, j + 1), prtNode(i + 1, j + 1), fx), fz);
  },
  inIsland(x, z) { OLDR = true; try { return blobSD(x, z) < -6; } finally { OLDR = false; } },
  isWater(x, z) { let d = 1e9; for (const c of WATER) { if (c.route) continue; const e = segDist(x, z, c.x0, c.z0, c.x1, c.z1) - c.r; if (e < d) d = e; } return d < 0; },
  padAt(x, z, margin) { for (const p of PADS) if (!p.soft && hyp(x - p.x, z - p.z) < p.r + (margin || 0)) return p; return null; },
  pathDist(x, z) {
    let best = 1e9;
    for (const p of PATHS) { if (p.nopre || p.route || (p.town && p.trail)) continue; const bb = p.bb; if (x < bb[0] - 30 || x > bb[1] + 30 || z < bb[2] - 30 || z > bb[3] + 30) continue; const d = rampDist(p, x, z) - p.w * .5; if (d < best) best = d; }
    return Math.max(best, 0);
  }
};
window.XX_hPre = function (x, z) { return PRE.inWin(x, z) ? PRE.hAt(x, z) : null; };
window.XX_liftAt = function (x, z) { return liftAt(x, z); };   // [XX route] engine cliff boulders: placed y = pre-route decision height + lift   // engine cliff boulders (null = use the baked terrain)

// ------------------------------------------------------------------ engine set pieces
// SITES = engine pond basins (aquatic plants): two shallow lily coves on the jade lake.
XX.worldData = {
  MESAS: [],
  SITES: [
    { kind: 'A', x: -88, z: 8, rot: 1.5, along: 13, across: 6, D: .7, seed: 3.1 },
    { kind: 'B', x: -112, z: -29, rot: .3, along: 11, across: 7, D: 1.1, seed: 7.7 },
    { kind: 'A', x: -17, z: -353, rot: .4, along: 8, across: 5, D: 1.0, seed: 5.3, iso: true }      // [XX town] lotus in the 南湖 west bay (iso: own duckweed box)
  ],
  WF: { x: WFALL.lipX + 13.5, z: WFALL.z, top: WF_TOP, lipX: WFALL.lipX, v0: WFALL.v0, width: WFALL.width },   // [XX route] lip lifted: 176 m fall
  WATER,                 // [XX world] real-water capsules (engine waterH / water shader gate)
  CLOUD_Y, FLOOR
};
Object.assign(XX.flags, { noRiver: true, noSea: true, noRaft: true, noWaterfall: false });

// ------------------------------------------------------------------ XX.world
// [XX route] exports: every lifted y = old y + LIFT (old data stays in old coordinates inside height()); gone / carve-only
// entries are not exported; PATHS2 / PADS2 / RPADS (final y) are appended.
const LIFTED_PADS = new Set(['terrace', 'pagodaE', 'pagodaW', 'maplePav', 'arena', 'arenaRim', 'bridgeW', 'bridgeE', 'tower', 'fork']);
const LIFTED_PATHS = new Set(['mapleClimb', 'bridgeAppW', 'bridgeAppE', 'swordRoad', 'northRoad', 'pagodaWRoad', 'mapleRoad']);
const liveOld = p => !p.gone && !p.carve;
const EXP_PATHS = PATHS.filter(liveOld).map(p => LIFTED_PATHS.has(p.id) ? Object.assign({}, p, { pts: p.pts.map(q => [q[0], q[1] + LIFT, q[2]]), lifted: true }) : p).concat(PATHS2);
const EXP_PATH = {}; for (const p of EXP_PATHS) EXP_PATH[p.id] = p;
const EXP_PADS = PADS.filter(p => liveOld(p)).map(p => LIFTED_PADS.has(p.id) ? Object.assign({}, p, { y: p.y + LIFT, lifted: true }) : p);
const ALL_PADS = EXP_PADS.filter(p => !p.soft).concat(PADS2);
const site = (id, kind, name, x, z, y, yaw, pad, extra) => Object.assign({ id, kind, name, x, z, y, yaw, scale: 1, pad }, extra || {});
const T3 = stairLay.turns.find(t => t.id === 't3');
const sites = [
  site('gate', 'gate', '雲夢山門', 0, -51, ST.TOP_Y, PI, 10, { w: 16, scale: 1.6 }),          // [XX route] on the terrace's south rim, facing down the 千級天梯
  site('hall', 'hall', '雲夢大殿', 0, 25, TERR_Y + LIFT, PI, 19, { scale: 1.15 }),
  site('pagodaE', 'pagoda', '聽濤塔', 112, 14, 46 + LIFT, -PI / 2, 13, { floors: 7 }),
  site('pagodaW', 'pagoda', '藏經塔', -70, 87, 52 + LIFT, PI * .75, 11, { floors: 5, scale: .85 }),
  site('pavLake', 'pavilion', '觀瀑亭', -85, -14, 3, -PI / 2, 7),
  site('pavStair', 'pavilion', '半山亭', T3.x + T3.bulge + 1, T3.z, T3.y, -PI / 2, 5.5, { scale: .85 }),   // [XX route] on turn 3 of the 千級天梯 (bulge east)
  site('pavMaple', 'pavilion', '落霞亭', 177, -71, 24 + LIFT, -PI * .75, 8),
  site('bridgeYun', 'bridge', '渡雲橋', 70, 6, TERR_Y + LIFT, PI / 2, 5, { len: 34, w: 5, a: [53, TERR_Y + LIFT, 6], b: [87, TERR_Y + LIFT, 6], arch: 2.2 }),
  site('bridgeXi', 'bridge', '竹溪橋', -151, -102, 2.2, PI / 2 + .12, 3, { len: 19, w: 3.2, a: [-142, 2.2, -105], b: [-160, 2.2, -99], arch: 1.2, scale: .7 }),
  site('tower', 'tower', '摘星樓', -224, -24, 118 + LIFT, PI / 2, 10, { note: '主峰之巔，唯御劍可達' }),
  site('altar', 'altar', '劍冢祭壇', 150, 182, 70 + LIFT, PI, 6, { arena: 24 }),
  site('shrine', 'altar', '溪畔石龕', -181, -86, 5, PI / 2, 4, { scale: .5, minor: true })
];
for (const p of EXP_PATHS) {
  if (p.stairs && !p.town) sites.push(site(p.id, 'stairs', p.name, p.pts[0][0], p.pts[0][2], p.pts[0][1], 0, p.w * .5, { path: p.id, w: p.w, pts: p.pts, tianti: !!p.tianti }));
}
sites.push(site('lanSword', 'lanternPath', '劍冢道燈列', 112, 28, 46 + LIFT, 0, 0, { path: 'swordRoad', pts: EXP_PATH.swordRoad.pts, w: EXP_PATH.swordRoad.w, offset: 3.2, spacing: 14, both: false }));

// [realms STEP 4] zone `lv` = float power range P [p0, p1] (realms.md §7.1); spawn P uniform in it, night +0.5 (70)
const zones = [
  { id: 'sect', name: '雲夢宗', kind: 'safe', x: 0, z: 0, r: 52, lv: [1, 1], safe: true, prio: 5 },
  { id: 'town', name: '煙雨鎮', kind: 'town', x: -4, z: -284, r: 92, lv: [1, 1], safe: true, prio: 5 },
  { id: 'camp', name: '問道坪', kind: 'safe', x: -66, z: -160, r: 18, lv: [1, 1], safe: true, prio: 6 },
  { id: 'tianti', name: '千級天梯', kind: 'trial', x0: FACE.x0, z0: -172, x1: 54, z1: -52, lv: [2.7, 7.9], noSpawn: true, prio: 4 },
  { id: 'forestEdge', name: '林口', kind: 'wild', x: -112, z: -262, r: 36, lv: [2.2, 3.0], element: 'wood', prio: 2 },
  { id: 'den', name: '虎嘯岩', kind: 'boss', x: -284, z: -246, r: 30, lv: [6.6, 6.6], element: 'earth', arena: { x: -284, z: -246, r: 13, y: 14 }, prio: 3 },
  { id: 'forestDeep', name: '古林深處', kind: 'wild', x: -248, z: -196, r: 48, lv: [4.3, 5.8], element: 'wood', prio: 1 },
  { id: 'forestW', name: '青冥林', kind: 'wild', x: -190, z: -278, r: 62, lv: [2.7, 4.2], element: 'wood' },
  { id: 'shrineWood', name: '溪西林', kind: 'wild', x: -214, z: -118, r: 42, lv: [3.4, 4.9], element: 'wood' },
  { id: 'bamboo', name: '靈竹林', kind: 'wild', x: -118, z: -122, r: 52, lv: [3.9, 5.3], element: 'wood' },
  { id: 'maple', name: '落霞楓谷', kind: 'wild', x: 146, z: -112, r: 74, lv: [8.5, 11], element: 'fire' },
  { id: 'lake', name: '碧玉湖', kind: 'scenic', x: -116, z: 4, r: 56, lv: [4.9, 6.4], element: 'water' },
  { id: 'coldPool', name: '寒潭', kind: 'wild', x: -84, z: 166, r: 48, lv: [10.5, 15], element: 'water' },
  { id: 'swordRoad', name: '劍冢古道', kind: 'wild', x: 122, z: 96, r: 46, lv: [12, 16], element: 'metal' },
  { id: 'swordTomb', name: '劍冢', kind: 'boss', x: 150, z: 182, r: 44, lv: [15, 20], element: 'metal', arena: { x: 150, z: 182, r: 24, y: 70 + LIFT }, prio: 3 },
  { id: 'north', name: '後山', kind: 'wild', x: -6, z: 150, r: 60, lv: [9, 12], element: 'earth' },
  { id: 'pagodaE', name: '聽濤峰', kind: 'scenic', x: 112, z: 14, r: 24, lv: [1, 1], safe: true, prio: 4 },
  // [realms] 凡人境 hare meadows (realms.md §3.1, RC-5): the open strips between the town shelf and the town safe circle,
  // re-probed for STEP 2 (walkable, dry, slope < .6, reachable on foot from 後街 / the 許家 farm; edges ≥ 30 m from every
  // wild zone). Not `safe`: 70 lets only `mundane` animals stand here (the town circle stays safe for monsters).
  { id: 'meadowE', name: '東郊草坡', kind: 'meadow', x: 72, z: -292, r: 13, lv: [1, 1], prio: 6 },
  { id: 'meadowW', name: '西園荒地', kind: 'meadow', x: -76, z: -332, r: 9, lv: [1, 1], prio: 6 }
];
const safeZone = { x: 0, z: 0, r: 52 };
let XX_TOWN = null;
// [XX town] XX.world.town — static layout (A writes, B / C read)
{
  const P3 = (a) => a.map(q => q.slice());
  const bridges = [   // §1.6 — walkable decks are lane B's ground functions; the terrain under them is canal
    { id: 'yingxian', name: '迎仙橋', over: 'main', kind: 'arch', a: [5.3, -230], b: [19.3, -230], w: 3.2, rise: 1.8 },
    { id: 'yudai', name: '玉帶橋', over: 'main', kind: 'archHigh', a: [-3.6, -262], b: [14.4, -262], w: 3.6, rise: 2.8 },
    { id: 'lang', name: '廊橋', over: 'main', kind: 'covered', a: [-9.2, -300], b: [5.8, -300], w: 3.4, rise: .5 },
    { id: 'xiaoxi', name: '小西橋', over: 'west', kind: 'slab', a: [-10, -264.5], b: [-10, -278.5], w: 3.0, rise: 1.2 },
    { id: 'guijia', name: '歸家橋', over: 'west', kind: 'arch', a: [-42.4, -300], b: [-28.8, -300], w: 3.0, rise: 1.6 },
    { id: 'pier', name: '南渡口碼頭', over: 'harbour', kind: 'pier', a: [12, -350], b: [-1, -350], w: 3.0, rise: 0, deckY: .9 }
  ].map(b => Object.assign(b, { y: TOWN_Y, len: hyp(b.b[0] - b.a[0], b.b[1] - b.a[1]) }));
  // §3.1 functional sites (door = interaction point)
  const S3 = [
    ['home', '沈家小院', 'shenShen', 'home', [-43.5, -306], 'home'], ['hall', '沈氏祠堂', 'elder', 'hall', [-12.1, -315], 'hall'],
    ['dojo', '青竹武館', 'qin', 'dojo', [-8.8, -290.5], 'dojo'], ['board', '順水鏢局', 'awu', 'board', [-13, -246], 'board'],
    ['inn', '臨水客棧', 'xu', 'inn', [17.8, -237.5], 'inn'], ['smith', '周記鐵匠鋪', 'zhou', 'smith', [7.4, -289], 'smith'],
    ['clinic', '回春堂', 'ye', 'clinic', [14.7, -251.5], 'clinic'], ['shop', '萬用雜貨鋪', 'wu', 'shop', [4.1, -306], 'shop'],
    ['tea', '聽雨茶館', 'lian', 'tea', [11.6, -272], 'tea'], ['pawn', '永和當鋪', 'qian', 'pawn', [2.1, -323.5], 'pawn'],
    ['temple', '土地廟', 'xubo', 'temple', [-12.4, -220.4], 'temple'], ['farm1', '許家農舍', 'xuDaniang', 'farm1', [-42.9, -324], 'farm'],
    ['farm2', '織布人家', 'linDaniang', 'farm2', [-41.4, -284], 'farm'], ['farm3', '河邊民居', 'ashun', 'farm3', [-36, -348], 'farm'],
    ['gate', '鎮口牌坊', 'zhao', 'gate', [4, -218.5], 'gate'], ['ferry', '南渡口', 'boatman', 'ferry', [9, -351.2], 'ferry'],
    ['sectGate', '問道坪', 'yunshang', null, [-66, -156], 'sect']   // [XX route] 雲裳 waits at the camp below the 千級天梯
  ];
  const lotById = {}; for (const L of TOWN_LOTS) lotById[L.id] = L;
  const sites = S3.map(a => { const L = a[3] && lotById[a[3]]; return { id: a[0], name: a[1], npc: a[2], lot: a[3], x: L ? L.x : a[4][0], z: L ? L.z : a[4][1], door: a[4].slice(), icon: a[5] }; });
  // §3.2 NPCs
  const F = (id, name, title, role, site, x, z, yaw, look, anim, ex) => Object.assign({ id, name, title, role, site, x, z, yaw, look, anim }, ex || {});
  const npcs = [
    F('shenShen', '沈嬸', '', 'family', 'home', -49.5, -308, E_, 'woman,indigo,apron,bun', 'idle'),
    F('elder', '沈族長', '族長', 'elder', 'hall', -19, -315, E_, 'oldman,darkbrown,beard,cane', 'idle'),
    F('qin', '秦師父', '退隱鏢頭', 'master', 'dojo', -16.3, -290.5, E_, 'man,stocky,grey,redsash,staff', 'idle'),
    F('awu', '阿武', '鏢師', 'escort', 'board', -17, -246, E_, 'man,young,blue,headband,sabre', 'idle'),
    F('xu', '許掌櫃', '掌櫃', 'innkeeper', 'inn', 17.8, -237.5, W_, 'man,portly,brown,cap', 'abacus'),
    F('zhou', '周鐵匠', '鐵匠', 'smith', 'smith', 7.4, -289, W_, 'man,big,leatherapron,barearms', 'hammer'),
    F('ye', '葉郎中', '郎中', 'doctor', 'clinic', 14.7, -251.5, W_, 'man,thin,palegreen,fangjin', 'idle'),
    F('wu', '吳貨郎', '貨郎', 'merchant', 'shop', 4.1, -306, W_, 'man,ochre,strawhat', 'idle'),
    F('lian', '阿蓮', '茶博士', 'tea', 'tea', 11.3, -271.05, N_, 'woman,young,white,teal,kettle', 'pour'),
    F('qian', '錢朝奉', '朝奉', 'pawn', 'pawn', 2.1, -323.5, W_, 'oldman,black', 'idle'),
    F('xubo', '徐伯', '廟祝', 'priest', 'temple', -12.4, -220.4, E_, 'oldman,ochre', 'bow'),
    F('xuDaniang', '許大娘', '', 'farmer', 'farm1', -42.9, -324, E_, 'woman,brown,headscarf', 'work'),
    F('linDaniang', '林大娘', '織布', 'weaver', 'farm2', -41.4, -284, E_, 'woman,lilacgrey,bun', 'idle'),
    F('ashun', '阿順', '放雞', 'kid', 'farm3', -36, -348, SE_, 'boy,patched', 'idle', { scale: .75 }),
    F('zhao', '老趙', '守鎮民兵', 'guard', 'gate', 4, -218.5, N_, 'man,brown,spear', 'idle'),
    F('boatman', '老船夫', '', 'ferry', 'ferry', 9, -351.2, W_, 'oldman,douli,suoyi', 'idle'),
    F('yunshang', '雲裳', '接引弟子', 'sect', 'sectGate', -66, -156, W_, 'woman,young,sect', 'idle'),
    // ambient (short barks only)
    F('washer', '洗衣婦', '', 'ambient', null, 5.0, -247, E_, 'woman,blue,headscarf', 'wash', { ambient: true }),
    F('fisher', '漁翁', '', 'ambient', null, -17, -352, S_, 'oldman,douli', 'fish', { ambient: true }),
    F('kid1', '孩童', '', 'ambient', null, -5, -219, 0, 'kid', 'idle', { ambient: true, walker: true, day: true, scale: .65, route: [[-5, -219], [5, -219], [5, -227], [-5, -227]] }),
    F('kid2', '孩童', '', 'ambient', null, 5, -227, 0, 'kid', 'idle', { ambient: true, walker: true, day: true, scale: .65, route: [[5, -227], [-5, -227], [-5, -219], [5, -219]] }),
    F('peddler', '挑擔貨郎', '', 'ambient', null, MAINX(-236) + 5.2, -236, S_, 'man,pole', 'idle', { ambient: true, walker: true, route: [[MAINX(-236) + 5.2, -236], [MAINX(-262) + 5.2, -262], [MAINX(-300) + 5.2, -300], [MAINX(-330) + 5.2, -330]] }),
    F('scholar', '書生', '', 'ambient', null, 5.4, -262, S_, 'man,young,scholar', 'idle', { ambient: true }),
    F('chess1', '下棋老者', '', 'ambient', null, 12.5, -265.2, S_, 'oldman,grey', 'sit', { ambient: true }),
    F('chess2', '下棋老者', '', 'ambient', null, 12.5, -266.8, N_, 'oldman,brown', 'sit', { ambient: true }),
    F('flower', '賣花姑娘', '', 'ambient', null, -6, -224, E_, 'woman,young,pink', 'idle', { ambient: true, day: true }),
    F('umbrella', '撐傘女子', '', 'ambient', null, MAINX(-280) - 5.2, -280, S_, 'woman,young,umbrella', 'idle', { ambient: true, walker: true, route: [[MAINX(-280) - 5.2, -280], [MAINX(-305) - 5.2, -305], [MAINX(-330) - 5.2, -330]] }),
    F('trainee1', '武館弟子', '', 'ambient', null, -15, -286, S_, 'man,young,grey', 'spar', { ambient: true }),
    F('trainee2', '武館弟子', '', 'ambient', null, -15, -295, N_, 'man,young,grey', 'spar', { ambient: true }),
    F('watchman', '更夫', '', 'ambient', null, -10.5, -262, N_, 'man,lantern', 'idle', { ambient: true, walker: true, night: true, route: [[-10.5, -262], [-10.5, -234], [-20, -234.6], [-10, -233.5], [0, -224], [MAINX(-236) + 5.2, -236], [MAINX(-262) + 5.2, -262]] }),
    F('boatPoler', '艄公', '', 'ambient', null, 2, -270, 0, 'oldman,douli', 'pole', { ambient: true, boat: 'mover' }),
    // [AD-13] daily life: more polers, washerwomen at the 河埠頭, stall keepers, strollers over the bridges, tea
    // customers, children at the well, a night roster (lantern carriers, people under the inn / tea-house eaves).
    // `bk` = bark group (85-town-life BARKS). Walker routes are closed loops (the last point joins the first).
    F('boatPoler2', '艄公', '', 'ambient', null, 14, -222, 0, 'man,douli,brown', 'pole', { ambient: true, boat: 'mover2', bk: 'boatPoler' }),
    F('boatPoler3', '船娘', '', 'ambient', null, -8, -345, 0, 'woman,douli,blue', 'pole', { ambient: true, boat: 'mover3', bk: 'boatGirl' }),
    F('washer2', '洗衣婦', '', 'ambient', null, -1.7, -282.8, E_, 'woman,indigo,headscarf', 'wash', { ambient: true, bk: 'washer' }),
    F('washer3', '洗菜的阿婆', '', 'ambient', null, 13.4, -238.5, W_, 'woman,brown,headscarf', 'wash', { ambient: true, day: true, bk: 'washer2' }),
    F('washer4', '洗衣婦', '', 'ambient', null, -38.7, -311.6, E_, 'woman,lilacgrey,headscarf', 'wash', { ambient: true, day: true, bk: 'washer' }),
    F('fruitSeller', '賣果子的大嫂', '', 'ambient', null, -3.5, -231.2, N_, 'woman,brown,headscarf,apron', 'idle', { ambient: true, day: true, stall: 'fruit', bk: 'fruit' }),
    F('umbrellaSeller', '賣傘的老漢', '', 'ambient', null, -7.9, -216.5, E_, 'oldman,grey', 'idle', { ambient: true, day: true, stall: 'umbrella', bk: 'umbrellaSell' }),
    F('fanSeller', '賣扇的姑娘', '', 'ambient', null, 29.5, -258.2, S_, 'woman,young,lilacgrey', 'idle', { ambient: true, day: true, stall: 'fan', bk: 'fan' }),
    F('bunSeller', '賣包子的', '', 'ambient', null, 16, -295.7, S_, 'man,white,cap', 'idle', { ambient: true, day: true, stall: 'bun', bk: 'bun' }),
    F('stroll1', '遊人', '', 'ambient', null, -5, -261.3, S_, 'man,young,blue', 'idle', { ambient: true, walker: true, day: true, bk: 'stroll', route: [[-5, -261.3], [5.4, -261.3], [23, -261.3], [23, -262.7], [5.4, -262.7], [-5, -262.7]] }),
    F('stroll2', '撐傘的姑娘', '', 'ambient', null, 2.5, -226, S_, 'woman,young,pink,umbrella', 'idle', { ambient: true, walker: true, day: true, bk: 'umbrella', route: [[2.5, -226], [5.3, -229.4], [19.3, -229.4], [16.6, -236], [19.3, -230.6], [5.3, -230.6]] }),
    F('stroll3', '過橋的漢子', '', 'ambient', null, -11, -299.4, E_, 'man,ochre', 'idle', { ambient: true, walker: true, day: true, bk: 'stroll', route: [[-11, -299.4], [5.8, -299.4], [18, -299.4], [18, -300.6], [5.8, -300.6], [-11, -300.6]] }),
    F('stroll4', '回娘家的媳婦', '', 'ambient', null, -43, -299.2, E_, 'woman,blue,headscarf', 'idle', { ambient: true, walker: true, day: true, bk: 'stroll2', route: [[-43, -299.2], [-28.8, -299.4], [-24, -299.4], [-24, -300.6], [-28.8, -300.6], [-43, -300.8]] }),
    F('teaGuest1', '茶客', '', 'ambient', null, 10.73, -272.96, 1.97, 'man,blue', 'sit', { ambient: true, bk: 'teaGuest' }),
    F('teaGuest2', '茶客', '', 'ambient', null, 11.87, -273.44, -1.17, 'oldman,brown,fangjin', 'sit', { ambient: true, bk: 'teaGuest' }),
    F('teaGuest3', '說書的', '', 'ambient', null, 11.54, -269.43, -2.74, 'man,scholar,fangjin', 'sit', { ambient: true, bk: 'storyteller' }),
    F('kid3', '孩童', '', 'ambient', null, 7.3, -296.6, -1.14, 'kid', 'idle', { ambient: true, day: true, scale: .65, bk: 'wellKid' }),
    F('kid4', '孩童', '', 'ambient', null, 6.6, -294.7, -2.71, 'kid,blue', 'idle', { ambient: true, day: true, scale: .62, bk: 'wellKid' }),
    F('porter', '挑夫', '', 'ambient', null, 8.6, -221, S_, 'man,pole,brown', 'idle', { ambient: true, walker: true, day: true, bk: 'porter', route: [[8.6, -221], [2.9, -248.9], [-3.2, -277], [-7.2, -301.2], [-6.7, -301.2], [-2.7, -277], [3.4, -248.9], [9.1, -221]] }),
    F('farmer', '下田的農夫', '', 'ambient', null, -9, -233.3, W_, 'man,brown,douli', 'idle', { ambient: true, walker: true, day: true, bk: 'farmer', route: [[-9, -233.3], [-43, -235.7], [-43, -236.5], [-9, -234.1]] }),
    F('westWalker', '提籃的婦人', '', 'ambient', null, -20.1, -277.2, W_, 'woman,indigo,bun', 'idle', { ambient: true, walker: true, day: true, bk: 'stroll2', route: [[-20.1, -277.2], [-29.7, -287.6], [-32.6, -312], [-29.9, -330], [-29.4, -330], [-32.1, -312], [-29.2, -287.6], [-19.6, -277.2]] }),
    F('oldWalker', '拄杖的老翁', '', 'ambient', null, 44, -234, S_, 'oldman,brown,cane', 'idle', { ambient: true, walker: true, bk: 'oldman', route: [[44, -234], [44, -246], [38.5, -256], [35.5, -270], [31.8, -290], [32.3, -290], [36, -270], [39, -256], [44.5, -246], [44.5, -234]] }),
    F('night1', '晚歸的客人', '', 'ambient', null, 18.4, -242.4, S_, 'man,brown', 'talk', { ambient: true, night: true, bk: 'nightGuest' }),
    F('night2', '跑堂', '', 'ambient', null, 18.4, -243.8, N_, 'man,white,apron', 'talk', { ambient: true, night: true, bk: 'waiter' }),
    F('night3', '夜坐的老者', '', 'ambient', null, 10.4, -274.4, S_, 'oldman,grey', 'talk', { ambient: true, night: true, bk: 'nightGuest' }),
    F('night4', '賞雨的書生', '', 'ambient', null, 10.4, -275.7, N_, 'man,young,scholar', 'idle', { ambient: true, night: true, bk: 'scholar' }),
    F('lamp1', '提燈人', '', 'ambient', null, 8.6, -222, S_, 'man,lantern,grey', 'idle', { ambient: true, walker: true, night: true, bk: 'lamp', route: [[8.6, -222], [2.9, -248.9], [-2.6, -275], [3.3, -248.9], [9, -222]] }),
    F('lamp2', '提燈的姑娘', '', 'ambient', null, 7.2, -280, S_, 'woman,young,lantern,indigo', 'idle', { ambient: true, walker: true, night: true, bk: 'lamp2', route: [[7.2, -280], [3.2, -302.8], [.2, -326.8], [.7, -326.8], [3.7, -302.8], [7.7, -280]] })
  ];
  // §3.3 props with gameplay
  const props = [
    { id: 'woodshed', name: '柴房', kind: 'pickup', site: 'home', x: -47, z: -301.5, r: 1.8 },
    { id: 'vegPlot', name: '菜畦', kind: 'pickup', site: 'farm1', x: -58, z: -322, r: 3 },
    { id: 'basket', name: '竹籃', kind: 'pickup', site: 'farm2', x: -41.8, z: -288.5, r: 1.8 },
    { id: 'waterJar', name: '水缸', kind: 'pickup', site: 'farm3', x: -34.9, z: -346.3, r: 1.8 },
    { id: 'noticeboard', name: '鏢局告示', kind: 'board', site: 'board', x: -12, z: -250.5, r: 1.8 },
    { id: 'post1', name: '木人樁', kind: 'dummyPost', site: 'dojo', x: -12.8, z: -287.5, yaw: W_, r: 1 },
    { id: 'post2', name: '木人樁', kind: 'dummyPost', site: 'dojo', x: -12.8, z: -290.5, yaw: W_, r: 1 },
    { id: 'post3', name: '木人樁', kind: 'dummyPost', site: 'dojo', x: -12.8, z: -293.5, yaw: W_, r: 1 },
    { id: 'incense', name: '香爐', kind: 'incense', site: 'temple', x: -13.2, z: -218, r: 1.8 },
    { id: 'crate', name: '吳貨郎的貨箱', kind: 'quest', site: null, x: -118, z: -268, r: 1.8 },        // [XX route] 林口竹叢 at the forest edge (cratePath)        // spec (-84,-158) is inside a bamboo clump: nearest open ground 4 m off 竹林徑
    { id: 'northPier', name: '北碼頭', kind: 'ferry', site: 'gate', x: 11, z: -213, r: 1.8 },
    { id: 'well', name: '水井', kind: 'well', site: null, x: 6, z: -296, r: 1.2 }
  ];
  // [realms] §3.2 gather nodes (木材 枯枝堆 ×8 / 青竹 竹叢 ×7 / 花草 野花草 ×9): probed open ground (dry, slope < .45, ≥ 1.5 m from
  // lots and buildings, off the paved paths), ≥ 6.5 m apart. Drawn by 70's primitive batch (XX.enemySys.figures), used by 85.
  [['wood', [[64, -246], [80, -252], [62, -320], [80, -326], [-84, -316], [-72, -346], [-50.9, -292.4], [-56.7, -283.3]]],
    ['bamboo', [[79, -276], [60, -272], [84, -302], [-86, -328], [-68, -312], [58, -338], [-82, -304]]],
    ['herb', [[70, -262], [66, -298], [76, -312], [72, -236], [-78, -340], [-74, -322], [-58, -316], [-20, -212], [-52, -332]]]
  ].forEach(([res, L]) => L.forEach((q, i) => props.push({ id: 'g_' + res + (i + 1), name: res === 'wood' ? '枯枝堆' : res === 'bamboo' ? '竹叢' : '野花草', kind: 'gather', res, site: null, x: q[0], z: q[1], r: 1.6 })));
  const willows = [[15.5, -236], [12.8, -248], [6.1, -280], [4.1, -292], [.6, -316], [5.3, -242], [2.7, -254], [-3.1, -282], [-7.4, -310], [-9.2, -324],
    [-4, -267.8], [-18, -268.3], [-16, -276.4], [-2, -275], [-31.2, -292], [-32, -322], [-39.4, -290], [-39.6, -318], [-20, -340], [4, -341], [-12, -365.5]];
  const boats = [
    { id: 'b1', kind: 'sampan', x: 7.2, z: -246, yaw: Math.atan2(8 - 14, -250 + 222), moored: true },
    { id: 'b2', kind: 'sampan', x: -5.8, z: -318, yaw: Math.atan2(-5 + 2, -326 + 302), moored: true },
    { id: 'b3', kind: 'ferry', x: -2, z: -353, yaw: W_, moored: true },
    { id: 'b4', kind: 'fishing', x: -17, z: -352, yaw: .4, moored: true },
    { id: 'mover', kind: 'sampan', x: -8, z: -345, yaw: 0, moored: false,
      route: [[-8, -345], [-21, -343], ...CANALS[1].pts.slice(0, -1).reverse().map(p => p.slice()), ...CANALS[0].pts.slice(3).map(p => p.slice()), [-8, -345]] },
    // [AD-13] two more poled boats: mover3 follows the same loop half a lap behind (same speed: they never meet);
    // mover2 plies the north reach (鎮口潭 ⇄ above the 玉帶橋, exclusive to it) in two lanes east of the moored b1
    { id: 'mover3', kind: 'sampan', x: -8, z: -345, yaw: 0, moored: false, phase: .5, route: null },
    { id: 'mover2', kind: 'sampan', x: 16, z: -212, yaw: PI, moored: false, phase: 0,
      route: [[17.6, -210.5], [MAINX(-222) + 2.4, -222], [MAINX(-234) + 2.4, -234], [MAINX(-246) + 2.4, -246], [MAINX(-254) + 2.4, -254], [MAINX(-256.5) + 1.3, -256.8],
        [MAINX(-254) + .2, -254], [MAINX(-246) + .2, -246], [MAINX(-234) + .2, -234], [MAINX(-222) + .2, -222], [14.2, -210.5], [16, -208.6]] }
  ];
  boats[5].route = boats[4].route.map(p => p.slice());
  const T = {
    name: '煙雨鎮', y: TOWN_Y, bed: TOWN_BED, harbourBed: HARBOUR_BED, waterY: 0,
    region: { cx: TOWN_REG.cx, cz: TOWN_REG.cz, rx: TOWN_REG.rx, rz: TOWN_REG.rz, rzN: TOWN_REG.rzN, n: 4, north: TOWN_REG.north, scarp: TOWN_REG.scarp.slice() },
    bbox: TOWN_BB.slice(),
    scarp: { z0: -205, z1: -199, wallZ: -201, x0: -36, x1: 36, topY: 6, gap: [-3.5, 3.5], notch: [14.5, 17.5] },
    canals: CANALS.map(c => ({ id: c.id, name: c.name, hw: c.hw, pts: c.pts.map(p => p.slice()) })),
    basins: BASINS.map(b => Object.assign({}, b)),
    bridges,
    streets: TOWN_PATHS.filter(p => !p.carve).map(p => ({ id: p.id, name: p.name, w: p.w, stairs: !!p.stairs, quay: p.quay || null, pts: P3(p.pts) })),
    pads: TOWN_PADS.map(p => ({ id: p.id, x: p.x, z: p.z, r: p.r, y: p.y })),
    lots: TOWN_LOTS.map(L => ({ id: L.id, style: L.style, x: L.x, z: L.z, yaw: L.yaw, w: L.w, d: L.d, floors: L.floors, site: L.site, bb: L.bb.slice() })),
    sites, npcs, props, willows, boats,
    spawns: { home: { x: -45.5, z: -305.5, yaw: -PI / 2 }, temple: { x: -11.5, z: -221, yaw: PI * .85 } },
    lotus: { x: -17, z: -353 },
    cascade: 'gateS',
    trees: null,     // filled by 30-world (hand-placed hero trees in the town)
    isTown(x, z) { return x > TOWN_BB[0] && x < TOWN_BB[1] && z > TOWN_BB[2] && z < -199 && townE(x, z) < 1; },
    canalDist(x, z) { return canalDist(x, z); },
    bankNatural(x, z) { return bankNatural(x, z); },
    lotAt(x, z, m) { for (const L of TOWN_LOTS) if (lotDist(L, x, z) <= (m || 0)) return L; return null; },
    lotDist(id, x, z) { const L = lotById[id]; return L ? lotDist(L, x, z) : 1e9; },
    // reserved for structures: a lot (+m), a bridge corridor, a pad, a street (+m) or the open water
    reserved(x, z, m) {
      m = m || 0;
      if (canalDist(x, z) < m + .5) return 'water';
      for (const L of TOWN_LOTS) if (lotDist(L, x, z) <= m) return 'lot';
      for (const b of bridges) if (segDist(x, z, b.a[0], b.a[1], b.b[0], b.b[1]) < b.w * .5 + m) return 'bridge';
      for (const p of TOWN_PADS) if (hyp(x - p.x, z - p.z) < p.r + m) return 'pad';
      for (const p of TOWN_PATHS) if (!p.carve && polyDist3(x, z, p.pts) < p.w * .5 + m) return 'street';
      return null;
    }
  };
  XX_TOWN = T;
}


// ------------------------------------------------------------------ [XX route] XX.world.route (static; docs/modules/route.md §2.8)
const LIVE_PATHS = PATHS.filter(liveOld).concat(PATHS2);
function liftAt(x, z) { return LIFT * liftM(x, z); }
const TRAILS = PATHS2.filter(p => p.trail);
function trailDist(x, z) {
  let best = 1e9;
  for (let i = 0; i < TRAILS.length; i++) { const p = TRAILS[i], bb = p.bb; if (x < bb[0] - 20 || x > bb[1] + 20 || z < bb[2] - 20 || z > bb[3] + 20) continue; const d = rampDist(p, x, z) - p.w * .5; if (d < best) best = d; }
  return Math.max(best, 0);
}
const FOREST_ZONES = ['forestEdge', 'forestW', 'forestDeep', 'den', 'shrineWood'];
const FOREST_CIRC = zones.filter(q => FOREST_ZONES.indexOf(q.id) >= 0);
const CLEARINGS = [
  { id: 'camp', name: '問道坪', x: -70, z: -158, r: 13 }, { id: 'hut', name: '獵戶棚', x: -226, z: -258, r: 7 },
  { id: 'treeHollow', name: '千年古樟', x: -168, z: -296, r: 8 }, { id: 'den', name: '虎嘯岩', x: -284, z: -246, r: 14 },
  { id: 'pond', name: '墨潭', x: POND.x, z: POND.z, r: POND.r + 3 }, { id: 'shrine', name: '溪畔石龕', x: -181, z: -86, r: 8 }
];
// canopy density 0..1: the forest zones + the west lowland south of the lake, minus trails / clearings / water
function forestMask(x, z) {
  if (x > -60 || z > -40 || z < -360 || x < -320) return 0;
  let f = 0;
  for (let i = 0; i < FOREST_CIRC.length; i++) { const q = FOREST_CIRC[i], d = hyp(x - q.x, z - q.z); if (d < q.r + 12) { const v = 1 - ss(q.r * .75, q.r + 12, d); if (v > f) f = v; } }
  if (f < 1 && z < -60 && x < -90) {
    // the west lowland: dark wood thins out toward the 靈竹林 (keeps the grove airy and its view cheap)
    const b = zones[9], v = (1 - ss(-14, 2, lowDist(x, z))) * .85 * ss(b.r + 8, b.r + 48, hyp(x - b.x, z - b.z));
    if (v > f) f = v;
  }
  if (f <= 0) return 0;
  if (x < -100) { const b = zones[9]; const bd = hyp(x - b.x, z - b.z); if (bd < b.r) f *= ss(b.r * .6, b.r, bd) * .6 + .4; }   // 靈竹林: bamboo, lighter canopy
  for (let i = 0; i < CLEARINGS.length; i++) { const c = CLEARINGS[i], d = hyp(x - c.x, z - c.z); if (d < c.r + 4) f *= ss(c.r - 2, c.r + 4, d); }
  if (f > 0) f *= ss(1, 5, trailDist(x, z));
  return f;
}
const ROUTE_API = {
  LIFT, liftAt, unlift: (x, z, y) => y - liftAt(x, z),
  rift: { pts: RIFT, hw: RIFT_HW },
  face: { x0: FACE.x0, z0: -172, x1: 54, z1: -52 },
  camp: { x: -70, y: 8, z: -158, r: 11 }, foot: { x: -42, y: ST.FOOT_Y, z: -166, r: 7 },
  gate: { x: 0, y: ST.TOP_Y, z: -51, yaw: PI }, forecourt: { x: 0, y: ST.TOP_Y, z: -56, r: 10 },
  plaza: { x: 0, y: TERR_Y + LIFT, z: 0, r: 46, stele: { x: -15, z: -20, yaw: PI }, ring: { x: 17, z: -18, r: 8, y: TERR_Y + LIFT + 1 }, elder: { x: 0, z: 8, yaw: PI }, yunshang: { x: -6, z: -34, yaw: PI } },
  forest: {
    zones: FOREST_ZONES.slice(), trail: 'xilinRoad', clearings: CLEARINGS,
    landmarks: [{ id: 'guzhang', name: '千年古樟', x: -168, z: -300 }, { id: 'yingzui', name: '鷹嘴脊', x: -258, z: -176 }, { id: 'motan', name: '墨潭', x: POND.x, z: POND.z }, { id: 'huxiao', name: '虎嘯岩', x: -284, z: -246 }, { id: 'linkou', name: '林口', x: -102, z: -256 }],
    den: { x: -284, y: 14, z: -246, r: 13 }, pond: { x: POND.x, y: 0, z: POND.z, r: POND.r }
  },
  forestMask, trailDist,
  isRouteLocked(x, z) { return (x >= FACE.x0 && x <= 54 && z >= -172 && z <= -52 && !(hyp(x + 42, z + 166) < 9)) || (blobSD(x, z) < 4 && liftM(x, z) > .5 && !(x >= FACE.x0 && x <= 54 && z >= -200 && z <= -52)); },
  stair: (function () {
    const nd = stairLay.nodes, n = nd.length;
    const out = { FOOT_Y: ST.FOOT_Y, TOP_Y: ST.TOP_Y, STEPS: ST.STEPS, steps: ST.STEPS, rise: ST.RISE, RISE: ST.RISE, w: ST.W, nodes: TIANTI.pts, landings: ST_LAND, turns: stairLay.turns, len: stairLay.len, runs: stairLay.runs };
    const bb = []; for (let i = 0; i < n - 1; i++) { const a = nd[i], b = nd[i + 1]; bb.push([Math.min(a.x, b.x) - 12, Math.max(a.x, b.x) + 12, Math.min(a.z, b.z) - 12, Math.max(a.z, b.z) + 12]); }
    const landOf = (a, b) => a.step === b.step ? (a.id && a.id[0] === 'L' ? a.id : b.id && b.id[0] === 'L' ? b.id : null) : null;
    out.posAt = function (step) {
      step = clamp(Math.round(step), 0, ST.STEPS);
      const L = ST_LAND.find(q => q.step === step); if (L) return { x: L.x, y: L.y, z: L.z, yaw: L.yaw };
      for (let i = 0; i < n - 1; i++) {
        const a = nd[i], b = nd[i + 1]; if (b.step === a.step || step < a.step || step > b.step) continue;
        const t = (step - a.step - .5) / (b.step - a.step), tc = clamp(t, 0, 1);    // the centre of tread k
        return { x: lerp(a.x, b.x, tc), y: ST.FOOT_Y + step * ST.RISE, z: lerp(a.z, b.z, tc), yaw: Math.atan2(b.x - a.x, b.z - a.z) };
      }
      const f = nd[0]; return { x: f.x, y: f.y, z: f.z, yaw: Math.atan2(nd[1].x - f.x, nd[1].z - f.z) };
    };
    const R = { step: 0, s: 0, d: 1e9, landing: null };
    out.stepAt = function (x, z) {
      let best = 1e9, bi = -1, bt = 0;
      for (let i = 0; i < n - 1; i++) {
        const b = bb[i]; if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
        const A = nd[i], B = nd[i + 1], dx = B.x - A.x, dz = B.z - A.z, l2 = dx * dx + dz * dz || 1;
        let t = ((x - A.x) * dx + (z - A.z) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = hyp(x - A.x - dx * t, z - A.z - dz * t); if (d < best) { best = d; bi = i; bt = t; }
      }
      if (bi < 0) { R.step = z > -100 ? ST.STEPS : 0; R.s = z > -100 ? stairLay.len : 0; R.d = 1e9; R.landing = null; return R; }
      const A = nd[bi], B = nd[bi + 1];
      R.d = best; R.s = lerp(A.s, B.s, bt); R.landing = landOf(A, B);
      R.step = A.step === B.step ? A.step : clamp(Math.floor(A.step + bt * (B.step - A.step) + 1e-6) + 1, A.step + 1, B.step);
      if (bt <= 0 && A.step !== B.step) R.step = A.step;
      return R;
    };
    return out;
  })()
};
XX.route = Object.assign(XX.route || {}, { world: ROUTE_API });

XX.world = {
  name: '雲夢仙山',
  spawn: { x: -37, z: -3, yaw: -1.42, pitch: -.12, dist: 7 },
  safeZone,
  cloudSea: { y: CLOUD_Y, floor: FLOOR, thickness: 14, color: [.93, .95, .98], note: 'terrain outside the mountain is below y; the engine water plane only exists inside XX.world.water' },
  sites, zones,
  // the 千級天梯 is not in W.stairs: arch's generic 0.5 m stair builder rounds the switchback corners into the rock; its
  // 1000 real treads are built by the route build lane from W.route.stair (docs/modules/route.md §3)
  stairs: EXP_PATHS.filter(p => p.stairs && !p.tianti).map(p => ({ id: p.id, name: p.name, w: p.w, pts: p.pts, tianti: !!p.tianti })),
  paths: EXP_PATHS.map(p => ({ id: p.id, name: p.name, w: p.w, stairs: !!p.stairs, town: !!p.town, trail: !!p.trail, tianti: !!p.tianti, quay: p.quay || null, pts: p.pts, len: p.len })),
  pads: ALL_PADS.map(p => ({ id: p.id, x: p.x, z: p.z, r: p.r, get y() { return p.y; } })).concat(RPADS.map(r => ({ id: r.id, x: r.x, z: r.z, r: Math.max(r.hl, r.hw), y: r.y, rect: { ux: r.ux, uz: r.uz, hl: r.hl, hw: r.hw } }))),
  unsafe: [],            // [XX route] {x,z,r,on()} holes in the safe zones, checked first (L: the duel ring)
  water: WATER, lake: Object.assign({ y: 0, name: '碧玉湖' }, LAKE), pool: Object.assign({ y: 0, name: '寒潭' }, POOL), creek: CREEK,
  chasm: CHASM, spires: SPIRES, peak: PEAK,
  town: XX_TOWN,         // [XX town] 煙雨鎮 static layout (docs/modules/town.md §1.5)
  waterfalls: [
    { id: 'main', name: '雲夢飛瀑', engine: true, x: WFALL.lipX, z: WFALL.z, top: WF_TOP, base: 0, yaw: PI / 2, width: WFALL.width, v0: WFALL.v0 },
    // the falls below are resolved against the baked terrain at ready (x, z, top, v0 are filled in; ok:true when found)
    { id: 'cold', name: '寒潭瀑', kind: 'plunge', px: COLD_FALL.px, pz: COLD_FALL.pz, yaw: 2.556, top: 154, base: 0, width: 5 },
    { id: 'creek', name: '竹溪落雲', kind: 'spill', ax: -203, az: -160, yaw: -3.05, top: -.1, base: CLOUD_Y - 32, width: 6.5, v0: 2.4 },
    { id: 'chasm', name: '斷雲瀑', kind: 'spill', ax: 50, az: -24, yaw: PI / 2, base: CLOUD_Y - 32, width: 2.8, v0: 1.8 },
    // [visual] thin rim falls so that water is visible from the hall, the bridge and the gate as well (resolved at ready; skipped when no ledge is found)
    { id: 'chasmN', name: '斷雲細瀑', kind: 'spill', ax: 50, az: 34, yaw: PI / 2, base: CLOUD_Y - 32, width: 1.8, v0: 1.5 },
    { id: 'rimW', name: '西崖垂瀑', kind: 'spill', ax: -40, az: 20, yaw: -PI / 2, base: 1, width: 2.4, v0: 1.6 },   // [XX route] a 150 m veil into the lake lowland
    // [XX town] 登仙垂瀑 now spills from the 望鎮台 rim into 鎮口潭, the source of the 玉帶河 (fixed lip: the scarp is too low for 'spill')
    { id: 'gateS', name: '登仙垂瀑', kind: 'fixed', x: 16, z: -201.2, top: 5.85, base: 0, yaw: PI, width: 2.2, v0: 3.4, town: true },
    { id: 'terrS', name: '南崖垂瀑', kind: 'spill', ax: -46, az: -36, yaw: -PI * .8, base: 6, width: 1.8, v0: 1.5 },   // [XX route] into the bamboo lowland (west of the face)
    { id: 'tianS', name: '天垂瀑', kind: 'spill', ax: 64, az: -172, yaw: PI, base: CLOUD_Y - 32, width: 3, v0: 2 }       // [XX route] from the massif's south cliff into the rift
  ],
  pois: [
    { id: 'vista', name: '觀瀑台', x: -40, z: -4, y: TERR_Y + LIFT, note: '宗門廣場西緣，正對雲夢飛瀑' },
    { id: 'lotus', name: '蓮灣', x: -88, z: 8, y: 0 },
    { id: 'spirePair', name: '雙筍峰', x: -146, z: 44, y: 44 },
    { id: 'townView', name: '望鎮台', x: 7.75, z: -207, y: 6, note: '望鎮台：隔著雲隙，可見千級天梯' },
    { id: 'summit', name: '主峰之巔', x: -224, z: -24, y: 118 + LIFT },
    // [XX route]
    { id: 'camp', name: '問道坪', x: -70, z: -158, y: 8, note: '天梯腳下的林間空地，求仙者在此登記' },
    { id: 'huiwang', name: '回望台', x: ST_LAND[1].x, z: ST_LAND[1].z, y: ST_LAND[1].y, note: '第二百級：回望雲隙對岸的煙雨鎮' },
    { id: 'yunzhong', name: '雲中', x: ST_LAND[4].x, z: ST_LAND[4].z, y: ST_LAND[4].y, note: '第五百級：山嵐自階前漫過' },
    { id: 'banshan', name: '半山亭', x: T3.x + T3.bulge + 1, z: T3.z, y: T3.y, note: '天梯半途的歇腳亭' },
    { id: 'tianmen', name: '天門回首', x: 0, z: -58, y: ST.TOP_Y, note: '山門前：千級天梯盡在腳下' },
    { id: 'guzhang', name: '千年古樟', x: -168, z: -300, y: 6, note: '青冥林深處的千年古樟' },
    { id: 'huxiao', name: '虎嘯岩', x: -284, z: -246, y: 14 },
    { id: 'motan', name: '墨潭', x: POND.x, z: POND.z, y: 0 },
    { id: 'yingzui', name: '鷹嘴脊', x: -258, z: -176, y: 8, note: '林海與竹溪之間唯一的山脊' }
  ],
  // helpers (pure functions of the layout; valid before the engine exists)
  isSafe(x, z) {
    const U = XX.world.unsafe; for (let i = 0; i < U.length; i++) { const u = U[i]; if (hyp(x - u.x, z - u.z) < u.r && (!u.on || u.on())) return false; }   // [XX route]
    if (XX_TOWN && XX_TOWN.isTown(x, z)) return true;          // [XX town] the whole shelf, also its corners outside the zone circle
    if (x >= FACE.x0 && x <= 54 && z >= -172 && z <= -52 && hyp(x, z) > 52) return false;   // [XX route] the 千級天梯 is a trial, never safe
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
    for (let i = 0; i < LIVE_PATHS.length; i++) { const p = LIVE_PATHS[i]; if (stairsOnly && !p.stairs) continue; const bb = p.bb; if (x < bb[0] - 30 || x > bb[1] + 30 || z < bb[2] - 30 || z > bb[3] + 30) continue; const d = rampDist(p, x, z) - p.w * .5; if (d < best) best = d; }
    return Math.max(best, 0);
  },
  padAt(x, z, margin) {
    const m = margin || 0;
    for (let i = 0; i < ALL_PADS.length; i++) { const p = ALL_PADS[i]; if (hyp(x - p.x, z - p.z) < p.r + m) return p; }
    for (let i = 0; i < RPADS.length; i++) { const r = RPADS[i]; if (x > r.bb[0] - m && x < r.bb[1] + m && z > r.bb[2] - m && z < r.bb[3] + m && rectDist(r, x, z) < m) return r; }
    return null;
  },
  chasmDist(x, z) { return (x > 10 && x < 115 && z > -95) ? polyDist(x, z, CHASM) : 1e9; },
  heightFn: height,
  route: ROUTE_API,
  _int: { LIVE_PATHS, LIVE_PADS: ALL_PADS, LIFT, liftAt, rectDist, PADS, PATHS, rampDist, getRampY: () => rampY, waterDist, blobSD, polyDist, segDist, ss, lerp, clamp, townE, canalDist, townGround, TOWN_LOTS, TOWN_PATHS, heightPre, PRE, PRT, PATHS2, PADS2, RPADS, stairLay, ST_LAND, liftM, lowDist, routeInit }
};
