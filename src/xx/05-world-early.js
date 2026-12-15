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
const BLOBS = [[0, -12, 202], [-150, -62, 112], [-196, 8, 100], [150, -104, 104], [142, 128, 110], [-98, 160, 92], [-20, 120, 120],
  [0, -288, 100], [-56, -240, 50], [58, -246, 44], [0, -220, 70]];   // [XX town] the low shelf of 煙雨鎮 south of the 山門 (docs/modules/town.md §1.1);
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
const N_ANCH0 = ANCH.length - 4, N_BLOB0 = 7;   // [XX town] the pre-town sets (see heightPre: decisions that must not change outside the town)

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
  { id: 'zhenxiRoad', name: '鎮西道', w: 3.5, pts: [[-44, TOWN_Y, -236], [-54, 2.3, -222], [-56, 4.8, -204], [-55, 7, -184], [-58, 8, -164]] },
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
  if (d > 3) for (const p of TOWN_PATHS) { if (p.id === 'zhenxiRoad' || p.id === 'xiashan') continue; const e = polyDist3(x, z, p.pts) - p.w * .5; if (e < d) d = e; }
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
const PRE_ON = () => { PRE_F = true; }, PRE_OFF = () => { PRE_F = false; };
function blobSD(x, z) { // signed distance to the island footprint (<0 inside)
  let d = 1e9;
  const nb = PRE_F ? N_BLOB0 : BLOBS.length;
  for (let i = 0; i < nb; i++) { const b = BLOBS[i], e = hyp(x - b[0], z - b[1]) - b[2]; if (e < d) d = e; }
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
      const p = PADS[i]; if (PRE_F && p.town) continue;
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
      if (x < bb[0] || x > bb[1] || z < bb[2] || z > bb[3] || (PRE_F && p.town)) continue;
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
// [XX town] the terrain without the town (blobs, anchors, pads, paths, flatten, canals) — used by 30-world so that every
// tree / rock decision outside the town is made exactly as before (the scatter RNG sequences stay identical).
function heightPre(x, z) { PRE_ON(); try { return height(x, z); } finally { PRE_OFF(); } }
window.XX_heightPre = heightPre;
// the pre-town footprint / water / pads / paths, for the same decisions (30-world, engine cliff boulders)
const PRE_WIN = [-118, 112, -398, -158];      // x0, x1, z0, z1: outside it height() === heightPre() (checked offline, 2 m grid)
const PRE_N = 512, PRE_CELL = 2, PRE_HALF = 512, preNodes = new Map();
const preNode = (i, j) => { const k = j * PRE_N + i; let v = preNodes.get(k); if (v === undefined) { v = heightPre(-PRE_HALF + i * PRE_CELL, -PRE_HALF + j * PRE_CELL); preNodes.set(k, v); } return v; };
const PRE = {
  win: PRE_WIN,
  inWin: (x, z) => x > PRE_WIN[0] && x < PRE_WIN[1] && z > PRE_WIN[2] && z < PRE_WIN[3],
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
    for (const p of PATHS) { if (p.town || (stairsOnly && !p.stairs)) continue; const bb = p.bb; if (x < bb[0] - 30 || x > bb[1] + 30 || z < bb[2] - 30 || z > bb[3] + 30) continue; const d = rampDist(p, x, z) - p.w * .5; if (d < best) best = d; }
    return Math.max(best, 0);
  },
  nodes: () => preNodes.size
};
window.XX_hPre = function (x, z) { return PRE.inWin(x, z) ? PRE.hAt(x, z) : null; };   // engine cliff boulders (null = use the baked terrain)

// ------------------------------------------------------------------ engine set pieces
// SITES = engine pond basins (aquatic plants): two shallow lily coves on the jade lake.
XX.worldData = {
  MESAS: [],
  SITES: [
    { kind: 'A', x: -88, z: 8, rot: 1.5, along: 13, across: 6, D: .7, seed: 3.1 },
    { kind: 'B', x: -112, z: -29, rot: .3, along: 11, across: 7, D: 1.1, seed: 7.7 },
    { kind: 'A', x: -17, z: -353, rot: .4, along: 8, across: 5, D: 1.0, seed: 5.3, iso: true }      // [XX town] lotus in the 南湖 west bay (iso: own duckweed box)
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
  { id: 'town', name: '煙雨鎮', kind: 'town', x: -4, z: -284, r: 92, lv: [1, 1], safe: true, prio: 5 },   // [XX town] (after 'gate': the plaza keeps its banner)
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
    ['sectGate', '雲夢山門', 'yunshang', null, [2.5, -160], 'sect']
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
    F('yunshang', '雲裳', '接引弟子', 'sect', 'sectGate', 2.5, -160, S_, 'woman,young,sect', 'idle'),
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
    { id: 'crate', name: '吳貨郎的貨箱', kind: 'quest', site: null, x: -90, z: -153, r: 1.8 },        // spec (-84,-158) is inside a bamboo clump: nearest open ground 4 m off 竹林徑
    { id: 'northPier', name: '北碼頭', kind: 'ferry', site: 'gate', x: 11, z: -213, r: 1.8 },
    { id: 'well', name: '水井', kind: 'well', site: null, x: 6, z: -296, r: 1.2 }
  ];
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
    streets: TOWN_PATHS.map(p => ({ id: p.id, name: p.name, w: p.w, stairs: !!p.stairs, quay: p.quay || null, pts: P3(p.pts) })),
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
      for (const p of TOWN_PATHS) if (polyDist3(x, z, p.pts) < p.w * .5 + m) return 'street';
      return null;
    }
  };
  XX_TOWN = T;
}


XX.world = {
  name: '雲夢仙山',
  spawn: { x: -37, z: -3, yaw: -1.42, pitch: -.12, dist: 7 },
  safeZone,
  cloudSea: { y: CLOUD_Y, floor: FLOOR, thickness: 14, color: [.93, .95, .98], note: 'terrain outside the mountain is below y; the engine water plane only exists inside XX.world.water' },
  sites, zones,
  stairs: PATHS.filter(p => p.stairs).map(p => ({ id: p.id, name: p.name, w: p.w, pts: p.pts })),
  paths: PATHS.map(p => ({ id: p.id, name: p.name, w: p.w, stairs: !!p.stairs, town: !!p.town, quay: p.quay || null, pts: p.pts, len: p.len })),
  pads: PADS.filter(p => !p.soft).map(p => ({ id: p.id, x: p.x, z: p.z, r: p.r, y: p.y })),
  water: WATER, lake: Object.assign({ y: 0, name: '碧玉湖' }, LAKE), pool: Object.assign({ y: 0, name: '寒潭' }, POOL), creek: CREEK,
  chasm: CHASM, spires: SPIRES, peak: PEAK,
  town: XX_TOWN,         // [XX town] 煙雨鎮 static layout (docs/modules/town.md §1.5)
  waterfalls: [
    { id: 'main', name: '雲夢飛瀑', engine: true, x: WFALL.lipX, z: WFALL.z, top: WFALL.top, base: 0, yaw: PI / 2, width: WFALL.width, v0: WFALL.v0 },
    // the falls below are resolved against the baked terrain at ready (x, z, top, v0 are filled in; ok:true when found)
    { id: 'cold', name: '寒潭瀑', kind: 'plunge', px: COLD_FALL.px, pz: COLD_FALL.pz, yaw: 2.556, top: 44, base: 0, width: 5 },
    { id: 'creek', name: '竹溪落雲', kind: 'spill', ax: -176, az: -134, yaw: -2.255, top: -.1, base: CLOUD_Y - 32, width: 6.5, v0: 2.4 },
    { id: 'chasm', name: '斷雲瀑', kind: 'spill', ax: 50, az: -24, yaw: PI / 2, base: CLOUD_Y - 32, width: 2.8, v0: 1.8 },
    // [visual] thin rim falls so that water is visible from the hall, the bridge and the gate as well (resolved at ready; skipped when no ledge is found)
    { id: 'chasmN', name: '斷雲細瀑', kind: 'spill', ax: 50, az: 34, yaw: PI / 2, base: CLOUD_Y - 32, width: 1.8, v0: 1.5 },
    { id: 'rimW', name: '西崖垂瀑', kind: 'spill', ax: -34, az: 20, yaw: -PI / 2, base: 1, width: 2.0, v0: 1.5 },
    // [XX town] 登仙垂瀑 now spills from the 望鎮台 rim into 鎮口潭, the source of the 玉帶河 (fixed lip: the scarp is too low for 'spill')
    { id: 'gateS', name: '登仙垂瀑', kind: 'fixed', x: 16, z: -201.2, top: 5.85, base: 0, yaw: PI, width: 2.2, v0: 3.4, town: true },
    { id: 'terrS', name: '南崖垂瀑', kind: 'spill', ax: -24, az: -30, yaw: PI * .8, base: CLOUD_Y - 32, width: 1.8, v0: 1.5 }
  ],
  pois: [
    { id: 'vista', name: '觀瀑台', x: -40, z: -4, y: TERR_Y, note: '宗門廣場西緣，正對雲夢飛瀑' },
    { id: 'lotus', name: '蓮灣', x: -88, z: 8, y: 0 },
    { id: 'spirePair', name: '雙筍峰', x: -146, z: 44, y: 44 },
    { id: 'cliffEdge', name: '登仙台', x: 0, z: -196, y: 6 },
    { id: 'townView', name: '望鎮台', x: 7.75, z: -207, y: 6, note: '山門廣場南緣的觀景台，俯瞰煙雨鎮' },
    { id: 'summit', name: '主峰之巔', x: -224, z: -24, y: 118 }
  ],
  // helpers (pure functions of the layout; valid before the engine exists)
  isSafe(x, z) {
    if (XX_TOWN && XX_TOWN.isTown(x, z)) return true;          // [XX town] the whole shelf, also its corners outside the zone circle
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
  _int: { PADS, PATHS, rampDist, getRampY: () => rampY, waterDist, blobSD, polyDist, segDist, ss, lerp, clamp, townE, canalDist, townGround, TOWN_LOTS, TOWN_PATHS, heightPre, PRE }
};
