// 30-world.js — 雲夢仙山 scene dressing: path field, vegetation mask, tree / rock scatter, extra waterfalls,
// cloud-sea rescue. Terrain and data live in 05-world-early.js. Contract: docs/modules/world.md
const XX = window.XX;
const W = XX.world;
if (!W || !W._int) { console.warn('[world] XX.world layout missing — 30-world skipped'); return; }
const I = W._int, ss = I.ss, lerp = I.lerp, clamp = I.clamp, hyp = Math.hypot;
const CY = W.cloudSea.y;

// tuning knobs (XX.world.tune) — read at world build unless noted
const T = W.tune = {
  trees: 1,            // tree density multiplier (build time)
  rocks: 1,            // rock density multiplier (build time)
  autumn: .26,         // share of gold / red broadleaf trees in the general wilds
  fallMist: 1,         // mist particle rate at the cold-pool fall (live)
  grassH: .27,         // engine grass height S.gH (demo .75) — applied once at ready
  rockCool: .36,       // engine cliff shadow coolness S.rkCool (demo .55) — applied once at ready
  rescueDepth: 5,      // metres below the cloud top before a grounded player is carried back (live)
  paveTerrace: 31, paveGate: 16, pavePagoda: 11,  // paved radii inside the flat pads
  forest: 1, forestMax: 900                       // [XX route] 青冥林 density multiplier (1 = 1 tree / 38 m² of canopy) and cap
};
const SHENDAO = { hw: 4, z0: -46, z1: -24 };   // [XX route] (AD4) paved 神道 from the 山門 apron to the plaza paving (carved in 05 too)
const PAVE = { terrace: T.paveTerrace, forecourt: 10, camp: 5, foot: 7, pagodaE: T.pavePagoda, pagodaW: 9, lakePav: 6, maplePav: 6.5, arena: 24, bridgeW: 5, bridgeE: 5, tower: 8, shrine: 4.5, fork: 5,
  townSquare: 9, dojoYard: 5.5, hallYard: 4, ferryQuay: 4 };   // [XX town] 鎮口 square, 武館 yard, 祠堂 yard, 南渡口 quay
// [XX town] 煙雨鎮 (docs/modules/town.md §1.7): no random scatter inside the shelf (+4 m); hand-placed hero trees only
const TW = W.town || null;
const townNear = (x, z, m) => !!TW && x > TW.bbox[0] - m && x < TW.bbox[1] + m && z > TW.bbox[2] - m && z < TW.bbox[3] + m && z < -199 + m && I.townE(x, z) < 1 + m / 64;
const vegPlot = TW && TW.props.find(p => p.id === 'vegPlot');
// [XX town] pre-town decision world (see XX_scatter). [XX route] now everywhere (the uplift changes every height): OLD =
// the pre-town, pre-route world; a result is kept when it fits the new world (old height + lift = new height, not on a new
// path / pad / water); placement y is always the new terrain
const RT = W.route || null, liftAt = RT ? RT.liftAt : () => 0;
const PR = I.PRE || null, NEW = { hAt: (x, z) => hAt(x, z), inIsland: W.inIsland, isWater: W.isWater, padAt: W.padAt, pathDist: W.pathDist };
const OLD = PR ? { hAt: PR.hAt, inIsland: (x, z) => PR.blobSD(x, z) < -6, isWater: (x, z) => PR.waterDist(x, z) < 0, padAt: PR.padAt, pathDist: PR.pathDist } : NEW;
const PT = I.PRT || null, PRTW = PT ? { hAt: PT.hAt, inIsland: PT.inIsland, isWater: PT.isWater, padAt: PT.padAt, pathDist: PT.pathDist } : NEW;
const WD = (x, z) => PR && PR.inWin(x, z) ? OLD : NEW;
const fitsNew = (x, z) => Math.abs(PR.hAt(x, z) + liftAt(x, z) - hAt(x, z)) < .05;
const keepNew = (x, z, m) => !(PR && PR.inWin(x, z)) || (fitsNew(x, z) && !townNear(x, z, 4) && W.pathDist(x, z) >= (m || 1.5) && !W.padAt(x, z, 1) && !(hAt(x, z) < .9 && W.isWater(x, z)));
const FACE = RT ? RT.face : null, inFace = (x, z, m) => !!FACE && x > FACE.x0 - (m || 0) && x < FACE.x1 + (m || 0) && z > FACE.z0 - (m || 0) && z < FACE.z1 + (m || 0);
// hero trees: [x, z, type, tint, scale] — tint 0 jade, 1 ginkgo gold, 3 blossom pink, 4 bamboo (type 1)
// [XX town] Jiangnan palette: camphor domes (jade, type 0) instead of the sect's golden ginkgo, small plum / peach in two courtyards
const TOWN_TREES = [
  [-21.5, -213.5, 0, 0, 1.25], [-46, -311.5, 0, 3, .55], [24.5, -259, 0, 3, .6], [9, -294.5, 0, 0, 1.4], [-7.5, -213.5, 0, 0, 1.5],
  [46.5, -250, 0, 0, 1.0], [44, -276, 0, 0, 1.1], [40, -302, 0, 0, 1.0], [-48, -218, 0, 0, 1.0], [-60, -290, 0, 0, 1.1], [-62, -306, 0, 0, 1.0]
];
const TOWN_BAMBOO = [[-18.8, -280.6, 1.0], [-58, -278, 2.2], [-60, -330, 2.2], [-30, -214, 2.0]];   // clump centre, radius ((-20,-279) of the spec is quay: moved 1.8 m)

// meadows: flower-rich rings / patches {x,z,r0,r1,k}
const MEADOWS = [
  { x: 0, z: 0, r0: 31, r1: 47, k: .95, g: .62 }, { x: 112, z: 14, r0: 10, r1: 20, k: .9 }, { x: -70, z: 87, r0: 8, r1: 17, k: .9 },
  { x: -85, z: -14, r0: 5, r1: 16, k: .85 }, { x: -86, z: 30, r0: 0, r1: 14, k: .8 }, { x: 177, z: -71, r0: 6, r1: 15, k: .7 },
  { x: -104, z: -80, r0: 0, r1: 16, k: .6 }, { x: -70, z: 162, r0: 0, r1: 12, k: .4 }, { x: 4, z: -101, r0: 9, r1: 17, k: .7 },
  { x: -32, z: 70, r0: 0, r1: 14, k: .75 }, { x: 118, z: 70, r0: 0, r1: 12, k: .5 }
];
const zoneById = id => W.zones.find(z => z.id === id);
const inZone = (z, x, y, m) => z && hyp(x - z.x, y - z.z) < z.r + (m || 0);

// ------------------------------------------------------------------ hook 13: path / plaza distance field
window.XX_roadField = function worldRoadField(RF, RN, RHW) {
  const HALF = RN / 2, R = RHW || 1.75;
  const put = (x0, x1, z0, z1, fn) => {
    const i0 = Math.max(0, Math.floor(x0 + HALF)), i1 = Math.min(RN - 1, Math.ceil(x1 + HALF)), j0 = Math.max(0, Math.floor(z0 + HALF)), j1 = Math.min(RN - 1, Math.ceil(z1 + HALF));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = fn(i - HALF, j - HALF), k = (j * RN + i) * 2; if (d < RF[k]) RF[k] = d; }
  };
  const M = 26;
  // [XX route] trails (packed earth / moss look): .g = 1 + 0.001 where the nearest road is a trail (engine terrain shader)
  const putT = (x0, x1, z0, z1, fn, trail) => {
    const i0 = Math.max(0, Math.floor(x0 + HALF)), i1 = Math.min(RN - 1, Math.ceil(x1 + HALF)), j0 = Math.max(0, Math.floor(z0 + HALF)), j1 = Math.min(RN - 1, Math.ceil(z1 + HALF));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = fn(i - HALF, j - HALF), k = (j * RN + i) * 2; if (d < RF[k]) { RF[k] = d; RF[k + 1] = trail ? 1.001 : 1; } }
  };
  for (const p of I.LIVE_PATHS || I.PATHS) {
    const P = p.pts, hw = p.w * .5, tr = !!p.trail;
    for (let s = 0; s < P.length - 1; s++) {
      const ax = P[s][0], az = P[s][2], bx = P[s + 1][0], bz = P[s + 1][2];
      putT(Math.min(ax, bx) - M, Math.max(ax, bx) + M, Math.min(az, bz) - M, Math.max(az, bz) + M, (x, z) => Math.max(0, I.segDist(x, z, ax, az, bx, bz) - (hw - R)), tr);
    }
  }
  for (const p of I.LIVE_PADS || I.PADS) {
    const r = PAVE[p.id]; if (!r) continue;
    putT(p.x - r - M, p.x + r + M, p.z - r - M, p.z + r + M, (x, z) => Math.max(0, hyp(x - p.x, z - p.z) - (r - R)), false);
  }
  // [XX route] the stair landings / turning pads are paved like the treads
  if (I.RPADS) for (const r of I.RPADS) {
    putT(r.bb[0] - M, r.bb[1] + M, r.bb[2] - M, r.bb[3] + M, (x, z) => Math.max(0, I.rectDist(r, x, z) + R), false);
  }
  // [XX route] (AD4) the 神道: an 8 m paved processional way from the 山門 apron to the plaza paving
  if (RT) putT(-SHENDAO.hw - M, SHENDAO.hw + M, SHENDAO.z0 - M, SHENDAO.z1 + M, (x, z) => Math.max(0, Math.max(Math.abs(x) - SHENDAO.hw, SHENDAO.z0 - z, z - SHENDAO.z1) + R), false);
  // [XX town] paved round every town building (frontage + 1.4 m, the compound yards inside): no lawn strips between the
  // quay streets and the plinths. Farms and the 沈家小院 keep packed earth (bare, see the mask).
  if (TW) for (const L of I.TOWN_LOTS) {
    if (L.style === 'farm' || L.style === 'court') continue;
    const pm = L.style === 'temple' ? 3.4 : 1.4, mm = M + pm - 1.4;   // 土地廟: a small paved forecourt
    put(L.bb[0] - mm, L.bb[1] + mm, L.bb[2] - mm, L.bb[3] + mm, (x, z) => Math.max(0, TW.lotDist(L.id, x, z) - (pm - R)));
  }
  return true;
};

// ------------------------------------------------------------------ hook 14: grass / flower / dry mask
const PADS_L = I.LIVE_PADS || I.PADS;
// [XX route] the 靈竹林 zone shrank (r 68 → 52, off the new cliff) — the grove and the ground mask keep the old geometry, so
// the scatter RNG stream and the grove stay as they were (dropped only where the ground moved)
const BAMBOO_SC = { id: 'bamboo', x: -122, z: -128, r: 68 };
const forestK = (x, z) => RT ? RT.forestMask(x, z) : 0;
window.XX_mask = function worldMask(m) {
  const { data, N, CELL, HALF, H, gn, fn } = m;
  const fmK = new Float32Array(N * N);
  const maple = zoneById('maple'), bamboo = BAMBOO_SC, sword = zoneById('swordTomb'), cold = zoneById('coldPool');
  for (let j = 0; j < N; j++) {
    const z = -HALF + j * CELL;
    for (let i = 0; i < N; i++) {
      const x = -HALF + i * CELL, k = j * N + i, h = H[k], o = k * 4; let faceK = 0;
      if (h < CY + 3) { data[o] = data[o + 1] = 0; data[o + 2] = 90; continue; }
      const hl = H[j * N + Math.max(i - 1, 0)], hr = H[j * N + Math.min(i + 1, N - 1)], hd = H[Math.max(j - 1, 0) * N + i], hu = H[Math.min(j + 1, N - 1) * N + i];
      const gx = (hr - hl) / (2 * CELL), gz = (hu - hd) / (2 * CELL), ny = 1 / Math.sqrt(1 + gx * gx + gz * gz);
      let g = ss(.74, .88, ny) * ss(CY + 3, CY + 8, h), tn = 0;
      if (h < 1.2 && W.isWater(x, z)) g *= ss(.15, .9, h);
      const gnv = .6 + .4 * ss(-.45, -.05, fbm(x * .02 + 5, z * .02, 2)); gn[k] = gnv; g *= gnv;
      // [XX town] bare under lots (+0.5 m), short lawn in the gardens, few flowers; vegetable plots bare and green
      if (TW && x > TW.bbox[0] - 4 && x < TW.bbox[1] + 4 && z > TW.bbox[2] - 4 && z < TW.bbox[3] + 4 && townNear(x, z, 4)) {
        let ld = 1e9; for (const L of I.TOWN_LOTS) { if (x < L.bb[0] - 2 || x > L.bb[1] + 2 || z < L.bb[2] - 2 || z > L.bb[3] + 2) continue; const e = TW.lotDist(L.id, x, z); if (e < ld) ld = e; }
        const farm = x < -40 || x > 38;                                    // farm belts keep a lawn; the town core has none near buildings / water
        g *= ss(1.5, 3, ld) * (.52 + .20 * gnv);
        if (!farm) { const cd = TW.canalDist(x, z); g *= ss(5.5, 7.5, cd) * ss(3, 6, ld); }
        tn = 1;
        if (vegPlot && Math.abs(x - vegPlot.x) < 5.5 && Math.abs(z - vegPlot.z) < 4) { g = 0; tn = 2; }
      }
      // paved pads stay bare
      for (const p of PADS_L) { const r = PAVE[p.id]; if (!r) continue; const d = hyp(x - p.x, z - p.z); if (d < r + 2) g *= ss(r - 1.5, r + 1.5, d); }
      // [XX route] (AD10 / AD15) no grass on the stair treads, landings, turning pads, the 山門 apron and the 神道; the camp is a
      // trodden lawn (short, sparse), the foot pad bare
      if (RT && x > -70 && x < 70 && z > -178 && z < -36) {
        const sd0 = RT.stair.stepAt(x, z).d;
        if (sd0 < 5.2) g = 0;
        else if (inFace(x, z) && z < -60) faceK = 1;   // (AD7) the rock shelves of the face: sparse tufts, mossy / dry tones, not lawn ribbons
        else for (const r of I.RPADS) { if (x < r.bb[0] || x > r.bb[1] || z < r.bb[2] || z > r.bb[3]) continue; const e = I.rectDist(r, x, z); if (e < 2) g *= ss(.5, 2, e); }
        if (Math.abs(x) < SHENDAO.hw + 2.5 && z > SHENDAO.z0 - 2 && z < SHENDAO.z1) g *= ss(SHENDAO.hw, SHENDAO.hw + 2.5, Math.abs(x));
      }
      if (RT && x > -106 && x < -28 && z > -190 && z < -126) { const dc = hyp(x + 70, z + 158), df = hyp(x + 42, z + 166); g *= lerp(.22, 1, ss(9, 15, dc)) * lerp(.45, 1, ss(14, 30, dc)) * ss(7, 10.5, df); }
      // [XX route] forest floor: darker, mossy, short sparse grass under the canopy, no flowers, not dry
      if (faceK) g *= .38;
      const fm = forestK(x, z); if (fm > 0) { g *= 1 - .55 * fm; fmK[k] = fm; }
      let fnv = ss(.1, .45, fbm(x * .018 + 30, z * .018, 2)) * .75; if (tn) fnv *= .2; let fl = fnv;
      for (const q of MEADOWS) { const d = hyp(x - q.x, z - q.z); if (d < q.r1 + 6) { const w = ss(q.r0 - 3, q.r0 + 2, d) * (1 - ss(q.r1 - 2, q.r1 + 6, d)); fl = Math.max(fl, q.k * w); if (q.g) g *= lerp(1, q.g, w); } }
      if (inZone(sword, x, z, 10)) { fl *= .15; g *= .7; }
      if (inZone(cold, x, z)) fl *= .5;
      if (fmK[k] > 0) fl *= 1 - fmK[k];
      fn[k] = fl; fl *= g;
      let dry = clamp(fbm(x * .009 + 90, z * .009 - 40, 2) * .42 + .14, 0, 1);   // [visual] softer, smaller dry blotches
      if (maple) dry = Math.max(dry, .85 * (1 - ss(maple.r * .7, maple.r + 25, hyp(x - maple.x, z - maple.z))));
      if (sword) dry = Math.max(dry, .9 * (1 - ss(sword.r * .8, sword.r + 30, hyp(x - sword.x, z - sword.z))));
      if (bamboo) dry *= ss(bamboo.r * .6, bamboo.r + 20, hyp(x - bamboo.x, z - bamboo.z));
      if (tn === 2) dry = 0;
      if (fmK[k] > 0) dry *= 1 - .8 * fmK[k];
      if (faceK) { dry = Math.max(dry, .5 + .3 * ss(-.3, .4, fbm(x * .05 + 11, z * .05 - 3, 2))); fl *= .2; }
      data[o] = g * 255; data[o + 1] = fl * 255; data[o + 2] = dry * 255; data[o + 3] = fmK[k] * 70;   // [XX route] canopy shade (AO; the engine stamps tree / rock AO on top)
    }
  }
  return true;
};

// ------------------------------------------------------------------ hook 2: trees and rocks
// tree.seed = tint + fraction: tint 0 jade green, 1 ginkgo gold, 2 maple red, 3 blossom pink, 4 bamboo (type 1 only)
window.XX_scatter = function worldScatter(ctx) {
  const rnd = ctx.rnd, trees = ctx.trees, rocks = ctx.rocks;
  const R = (a, b) => a + rnd() * (b - a);
  // [XX town] inside I.PRE.win every decision is made on the pre-town terrain / footprint / paths (OLD), so that the RNG
  // sequences — and with them every tree and rock outside the town — stay exactly as before; a result that does not fit the
  // new terrain is kept as a ghost (still blocks `near` / `rockOk`, like before) but not placed. New land gets its own pass.
  const slopeAt = (x, z, e, w) => { const H = (w || WD(x, z)).hAt; return hyp(H(x + e, z) - H(x - e, z), H(x, z + e) - H(x, z - e)) / (2 * e); };
  const maple = zoneById('maple'), bamboo = BAMBOO_SC, sword = zoneById('swordTomb'), cold = zoneById('coldPool');
  const grid = new Map(), key = (x, z) => (Math.floor(x / 6) + 200) * 1000 + Math.floor(z / 6) + 200;
  const near = (x, z, d) => { const cx = Math.floor(x / 6), cz = Math.floor(z / 6); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const L = grid.get((cx + a + 200) * 1000 + cz + b + 200); if (L) for (const t of L) if (hyp(t.x - x, t.z - z) < d) return true; } return false; };
  // [integration] keep trees off the structures the arch module adds outside W.sites pads and open the view of 摘星樓
  // (tower pad r 11: canopies of bamboo / pines within ~24 m hid the whole building)
  const CLEAR = [[-224, -24, 24], [-40.9, -11.9, 8], [0, -3, 6],
    [-46, -169, 10], [-57, -164, 7], [-33, -163, 7]];   // [XX route] (AD10) the view from the camp to the 天梯 牌坊 and the first flight
  const add = (t) => {
    if (!t.hero) for (const c of CLEAR) if (hyp(t.x - c[0], t.z - c[1]) < c[2]) return;
    const keep = t.hero ? true : t.nl ? !nlGhost : t.sp ? spireKeep(t.x, t.z) : keepNew(t.x, t.z);
    if (keep) { if (!t.hero && !t.nl && PR && PR.inWin(t.x, t.z)) t.y = hAt(t.x, t.z) - .15 - .1 * t.s; trees.push(t); } else ghosts++;
    const k = key(t.x, t.z); let L = grid.get(k); if (!L) grid.set(k, L = []); L.push(t);
  };
  let ghosts = 0, nlGhost = false;
  // [XX route] pines on spire crowns: the crowns were lifted / raised with the massif, keep the pine where the crown still is
  const spireKeep = (x, z) => { const h = hAt(x, z); return h > CY + 26 && !inFace(x, z, 4) && slopeAt(x, z, 2, NEW) < 1.25 && !W.padAt(x, z, 4) && W.pathDist(x, z) > 3; };
  // keep the vista from the terrace towards the great waterfall open
  const vista = (x, z) => x < -28 && x > -72 && Math.abs(z + 2) < 20 + (-28 - x) * .25;
  function groundOk(x, z, maxSlope, pathM, padM, w) {
    if (Math.abs(x) > 330 || Math.abs(z) > (w === NEW ? 362 : 330)) return -1e9;     // (NEW: [XX route] the forest lobe reaches z -352)
    w = w || WD(x, z);
    const h = w.hAt(x, z);
    if (h < CY + 7 || !w.inIsland(x, z)) return -1e9;
    if (h < .9 && w.isWater(x, z)) return -1e9;
    if (slopeAt(x, z, 2, w) > maxSlope) return -1e9;
    if (w.padAt(x, z, padM)) return -1e9;
    if (w.pathDist(x, z) < pathM) return -1e9;
    if (W.chasmDist(x, z) < 15) return -1e9;
    if ((w === NEW || w === PRTW) && townNear(x, z, 4)) return -1e9;           // [XX town] no random scatter on the town shelf (new-land pass)
    return h;
  }
  let spT = false;
  const tree = (x, z, h, type, tint, s, hero, rg) => { const t = { x, z, y: h - .15 - .1 * s, s, seed: tint + (rg || rnd)() * .98, rot: (rg || rnd)() * 6.283, type, hero: !!hero }; if (rg) { t.nl = true; } if (spT) t.sp = true; add(t); if (t.nl) delete t.nl; if (t.sp) delete t.sp; return t; };
  const NT = n => Math.round(n * T.trees);

  // 1. hand-placed: the great ginkgo on the terrace, blossom ring, gate pines
  const fixed = [
    [-51, 19, 0, 1, 1.4, 1], [-47, -16, 0, 3, 1.0], [26, -31, 0, 3, 1.15], [35, 22, 0, 3, 1.0], [-30, 31, 0, 3, 1.05], [38, -8, 0, 3, .9], [-12, -41, 0, 3, .85], [14, -42, 2, 0, 1.0],
    [-30, -32, 0, 1, 1.25], [-15, 43, 2, 0, 1.2], [17, 43, 2, 0, 1.25], [-30, -164, 2, 0, 1.3], [28, -160, 2, 0, 1.2], [-19, -190, 0, 1, 1.2], [20, -191, 0, 2, 1.1],
    [-14, -104, 0, 2, 1.0], [18, -90, 2, 0, 1.1], [-92, -8, 0, 3, 1.1], [-78, -24, 1, 0, 1.2], [-88, 46, 0, 3, 1.0], [-76, 14, 1, 0, 1.1],
    [100, 26, 0, 1, 1.2], [124, 2, 2, 0, 1.2], [122, 28, 0, 2, 1.0], [-58, 80, 0, 1, 1.1], [-80, 97, 2, 0, 1.1], [170, -60, 0, 2, 1.3], [186, -78, 0, 1, 1.1],
    [-218, -12, 2, 0, 1.1], [-232, -34, 2, 0, .95]
  ];
  // [XX route] decided on the pre-route ground (WD) so the shared RNG stream stays as it was; keepNew drops the ones whose ground moved
  for (const f of fixed) { const h = WD(f[0], f[1]).hAt(f[0], f[1]); if (h > CY + 6) tree(f[0], f[1], h, f[2], f[3], f[4], f[5]); }
  // 2. 靈竹林: dense bamboo clumps (type 1 + bamboo tint)
  if (bamboo) {
    let clumps = 0, tries = 0;
    while (clumps < NT(64) && tries++ < 5000) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * (bamboo.r + 14), cx = bamboo.x + Math.cos(a) * d, cz = bamboo.z + Math.sin(a) * d;
      if (groundOk(cx, cz, .4, 3.5, 4) < -1e8) continue;
      const n = 7 + Math.floor(rnd() * 6); let m = 0;
      for (let k = 0; k < n * 3 && m < n; k++) {
        const b = rnd() * 6.283, r = Math.sqrt(rnd()) * 5, x = cx + Math.cos(b) * r, z = cz + Math.sin(b) * r, h = groundOk(x, z, .5, 3, 3);
        if (h < -1e8 || near(x, z, .95)) continue;
        tree(x, z, h, 1, 4, R(.85, 1.5)); m++;
      }
      clumps++;
    }
  }
  // 3. 落霞楓谷: maples and ginkgos
  if (maple) {
    let n = 0, tries = 0;
    while (n < NT(96) && tries++ < 6000) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * (maple.r + 18), x = maple.x + Math.cos(a) * d, z = maple.z + Math.sin(a) * d, h = groundOk(x, z, .42, 4, 4);
      if (h < -1e8 || near(x, z, 6.5)) continue;
      if (fbm(x * .02 + 3, z * .02 + 60, 2) < -.12) continue;                 // glades
      const u = rnd(); tree(x, z, h, u < .86 ? 0 : 2, u < .52 ? 2 : u < .86 ? 1 : 0, u < .86 ? R(.8, 1.35) : R(.9, 1.3)); n++;
    }
  }
  // 4. the wilds: pines up high and on the rims, broadleaf with an autumn share below
  {
    let n = 0, tries = 0;
    while (n < NT(330) && tries++ < 30000) {
      const x = R(-300, 300), z = R(-300, 300);
      if (vista(x, z) || inZone(bamboo, x, z, 4) || inZone(maple, x, z, 8)) continue;
      if (sword && hyp(x - sword.x, z - sword.z) < 32) continue;
      const h = groundOk(x, z, .48, 3.5, 3.5);
      if (h < -1e8) continue;
      const dn = fbm(x * .011 + 40, z * .011, 2);
      if (dn < -.16) continue;                                                // clearings
      const coldK = inZone(cold, x, z, 10), swordK = inZone(sword, x, z, 20), lakeK = inZone(zoneById('lake'), x, z, 4);
      const pn = fbm(x * .006 + 11, z * .006 - 5, 2), sl = slopeAt(x, z, 3);
      let type = (h > 52 && pn > -.2) || pn > .28 || sl > .3 || coldK || swordK ? 2 : (pn < -.2 ? 1 : 0);
      if (lakeK && rnd() < .5) type = 1;
      if (near(x, z, type === 0 ? 7 : 4.2)) continue;
      if ((coldK || swordK) && rnd() < .55) continue;
      let tint = 0; const u = rnd();
      if (type === 0) tint = u < T.autumn * .62 ? 1 : u < T.autumn ? 2 : (u > .955 ? 3 : 0);
      else if (type === 1) tint = u < .2 ? 1 : 0;
      tree(x, z, h, type, tint, type === 0 ? R(.78, 1.35) : type === 2 ? R(.8, 1.45) : R(.8, 1.3)); n++;
    }
  }
  // 5. lone pines on ledges and crag tops (steeper ground allowed) — the silhouette trees
  {
    let n = 0, tries = 0;
    while (n < NT(46) && tries++ < 8000) {
      const x = R(-320, 320), z = R(-320, 320), w = WD(x, z), h = w.hAt(x, z);
      if (h < 30 || !w.inIsland(x, z) || w.padAt(x, z, 4) || w.pathDist(x, z) < 4 || vista(x, z)) continue;
      const sl = slopeAt(x, z, 2, w); if (sl > .8 || sl < .2 || near(x, z, 6)) continue;
      tree(x, z, h, 2, 0, R(.85, 1.5)); n++;
    }
  }

  // 6. pines on the spires (also the distant ones): the classic silhouette
  for (const sp of W.spires) {
    const want = sp.r > 15 ? 5 : sp.r > 9 ? 3 : 2; let m = 0;
    for (let k = 0; k < 40 && m < want; k++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * sp.r * .95, x = sp.x + Math.cos(a) * d, z = sp.z + Math.sin(a) * d;
      if (Math.abs(x) > 490 || Math.abs(z) > 490) continue;
      const w = WD(x, z), h = w.hAt(x, z); if (h < CY + 26 || slopeAt(x, z, 2, w) > 1.25 || near(x, z, 4) || w.padAt(x, z, 4)) continue;
      spT = true; tree(x, z, h, 2, 0, R(.9, 1.7) * (sp.outer ? 1.25 : 1)); spT = false; m++;
    }
  }

  // ---- rocks
  const rgrid = [];
  const rockOk = (x, z, r) => { for (const q of rgrid) if (hyp(q.x - x, q.z - z) < (q.r + r) * 1.1) return false; return true; };
  const rock = (x, z, r, syK, vi, sink, rg, ghost) => { const own = !!rg; rg = rg || rnd; const h = hAt(x, z); const o = { x, z, y: h - r * (sink == null ? .25 : sink), r, sy: r * syK, seed: rg(), rot: rg() * 6.283 }; if (vi != null) o.vi = vi; if (own ? !ghost : keepNew(x, z, r + 1)) rocks.push(o); else ghosts++; rgrid.push(o); return o; };
  const NR = n => Math.round(n * T.rocks);
  // sword tomb: a ring of standing stone blades around the arena + scattered shards
  if (sword) {
    const A = sword.arena || { x: sword.x, z: sword.z, r: 24 };
    for (let k = 0; k < 13; k++) {
      const a = k / 13 * 6.283 + .35, d = A.r + 4.5 + rnd() * 2.5, x = A.x + Math.cos(a) * d, z = A.z + Math.sin(a) * d;
      if (W.pathDist(x, z) < 3.5) continue;
      rock(x, z, R(1.0, 1.5), R(3.2, 5.2), rnd() < .5 ? 7 : 8, .5);
    }
    let n = 0, tries = 0;
    while (n < NR(16) && tries++ < 600) {
      const a = rnd() * 6.283, d = R(A.r + 9, sword.r + 6), x = A.x + Math.cos(a) * d, z = A.z + Math.sin(a) * d;
      if (groundOk(x, z, .6, 3, 2) < -1e8 || !rockOk(x, z, 1.4)) continue;
      rock(x, z, R(.6, 1.3), R(2.2, 4.4), rnd() < .5 ? 7 : 8, .45); n++;
    }
  }
  // boulders along the lake and cold-pool shores, creek stones
  for (const [L, cnt] of [[W.lake, 15], [W.pool, 12]]) {
    let n = 0, tries = 0;
    while (n < NR(cnt) && tries++ < 800) {
      const a = rnd() * 6.283, d = L.r + R(-4, 9), x = L.x + Math.cos(a) * d, z = L.z + Math.sin(a) * d, w = WD(x, z), h = w.hAt(x, z);
      if (h < -.9 || h > 4 || w.pathDist(x, z) < 2.5 || w.padAt(x, z, 2)) continue;
      const r = rnd() < .35 ? R(1.6, 3.2) : R(.6, 1.4); if (!rockOk(x, z, r)) continue;
      rock(x, z, r, R(.55, .9)); n++;
    }
  }
  { // general scatter: small breakable stones in the zones, mossy boulders on the slopes
    let n = 0, tries = 0;
    while (n < NR(120) && tries++ < 12000) {
      const x = R(-300, 300), z = R(-300, 300), h = groundOk(x, z, .7, 2.6, 2.5);
      if (h < -1e8 || vista(x, z)) continue;
      if (sword && hyp(x - sword.x, z - sword.z) < 28) continue;
      const big = rnd() < .3, r = big ? R(2.0, 4.6) : R(.5, 1.5);
      if (!rockOk(x, z, r) || near(x, z, r + 1.2)) continue;
      rock(x, z, r, R(.55, .9)); n++;
    }
  }
  // 7. [XX town] new land (the shelf's margins, the farm belts, the scarp ends, the south rim) — own RNG, after everything else
  if (PR) {
    const rg = XX.rng ? XX.rng(20261216) : Math.random, Rg = (a, b) => a + rg() * (b - a), nl = W.newLand = { trees: 0, rocks: 0, ghosts };
    // [XX route] decided on the post-town, pre-route world (PRTW): the same trees as before; one that no longer fits is a ghost
    const fitsT = (x, z, m) => Math.abs(PRTW.hAt(x, z) - hAt(x, z)) < .05 && W.pathDist(x, z) >= (m || 1.5) && !W.padAt(x, z, 1);
    let n = 0, tries = 0;
    while (n < 26 && tries++ < 4000) {
      const x = Rg(PR.win[0], PR.win[1]), z = Rg(PR.win[2], PR.win[3]);
      if (Math.abs(PR.hAt(x, z) - PRTW.hAt(x, z)) < .05) continue;                 // only where the terrain is new
      const h = groundOk(x, z, .48, 3.5, 3.5, PRTW); if (h < -1e8 || near(x, z, 7)) continue;
      nlGhost = !fitsT(x, z);
      const u = rg(), type = u < .3 ? 2 : 0, t1 = rg(), sc = Rg(.8, 1.25);
      if (TW && townNear(x, z, 40)) {   // [XX town] round the town: camphor domes and bamboo, never the sect's poplars / ginkgo
        if (type === 2) { for (let b = 0; b < 4; b++) { const a = b * 1.7 + t1 * 6, bx = x + Math.cos(a) * 1.1, bz = z + Math.sin(a) * 1.1; nlGhost = !fitsT(bx, bz); tree(bx, bz, hAt(bx, bz), 1, 4, .75 + .1 * b, false, rg); } }
        else tree(x, z, h, 0, 0, sc * 1.1, false, rg);
      } else tree(x, z, h, type, type === 0 && t1 < .25 ? 1 : 0, sc, false, rg);
      n++;
    }
    nlGhost = false;
    nl.trees = n; n = 0; tries = 0;
    while (n < 10 && tries++ < 3000) {
      const x = Rg(PR.win[0], PR.win[1]), z = Rg(PR.win[2], PR.win[3]);
      if (Math.abs(PR.hAt(x, z) - PRTW.hAt(x, z)) < .05) continue;
      const h = groundOk(x, z, .7, 2.6, 2.5, PRTW); if (h < -1e8) continue;
      const r = rg() < .3 ? Rg(1.6, 3.2) : Rg(.5, 1.3); if (!rockOk(x, z, r) || near(x, z, r + 1.2)) continue;
      rock(x, z, r, Rg(.55, .9), null, null, rg, !fitsT(x, z, r + 1)); n++;
    }
    nl.rocks = n;
  }
  // 8. [XX route] the route's new land: 青冥林 (dense dark forest), the rift lips, the camp belt, the face, the new cliffs —
  // own RNG, after everything else (docs/modules/route.md §2.7)
  function routePass() {
    const rg = XX.rng ? XX.rng(20261217) : Math.random, Rg = (a, b) => a + rg() * (b - a), rs = W.routeScatter = { trees: 0, rocks: 0, forest: 0, face: 0 };
    const changed = (x, z) => !fitsNew(x, z);
    const fz = RT.forest.zones.map(zoneById).filter(Boolean);
    // 8a. hero trees of the deep wood: 千年古樟 and three gate giants along the trail
    const HERO = [[-168, -300, 0, 3.4], [-132, -266, 0, 2.6], [-200, -273, 0, 2.6], [-247, -224, 2, 2.6]];
    for (const f of HERO) { nlGhost = false; const h = hAt(f[0], f[1]); const t = tree(f[0], f[1], h, f[2], 5, f[3], true, rg); t.big = true; }
    // 8b. forest: target 1 tree / 38 m², min spacing 4.2 m (tune.forest), species mix 55 % dark pine / fir, 30 % broadleaf,
    // 10 % gnarled old trees, 5 % young pines; never on trails (±3 m), clearings, pads, water or steep ground
    const BB = [-320, -60, -360, -60], area = (BB[1] - BB[0]) * (BB[3] - BB[2]);
    const target = Math.round(area / 38 * T.forest), cap = NT(T.forestMax);
    let n = 0, tries = 0;
    while (n < cap && tries++ < target * 3) {
      const x = Rg(BB[0], BB[1]), z = Rg(BB[2], BB[3]), fm = forestK(x, z);
      if (fm < .2 || rg() > fm) continue;
      if (inZone(bamboo, x, z, -6)) continue;                                // 靈竹林 keeps its bamboo
      const h = groundOk(x, z, .62, 3, 1.5, NEW); if (h < -1e8 || h > 40) continue;
      if (RT.trailDist(x, z) < 3 || near(x, z, 4.2)) continue;
      const u = rg(), sc = Rg(.85, 1.3);
      let type = 2, s = sc * 1.1;
      if (u < .55) { type = 2; s = sc * Rg(1, 1.35); } else if (u < .85) { type = 0; s = sc; } else if (u < .95) { type = 0; s = Rg(1.6, 2.2); if (near(x, z, 7)) continue; } else { type = 2; s = sc * .75; }
      nlGhost = false; const t = tree(x, z, h, type, 5, s, false, rg); n++;
      // trail canopy: trees 3-7 m off a trail lean 4-8° toward it (arching tunnel)
      const td = RT.trailDist(x, z);
      if (td < 7) { const e = .8, gx = RT.trailDist(x + e, z) - RT.trailDist(x - e, z), gz = RT.trailDist(x, z + e) - RT.trailDist(x, z - e), gl = hyp(gx, gz) || 1, a = Rg(.05, .10); t.lx = -gx / gl * a; t.lz = -gz / gl * a; }
    }
    rs.forest = n;
    // 8c. the rest of the changed land (rift lips, camp belt, the foot apron, new massif edges): sparse pines / broadleaf
    n = 0; tries = 0;
    while (n < NT(70) && tries++ < 9000) {
      const x = Rg(-320, 200), z = Rg(-360, 60);
      if (forestK(x, z) > .05 || inFace(x, z, 2) || !changed(x, z)) continue;
      const h = groundOk(x, z, .48, 3.5, 3.5, NEW); if (h < -1e8 || near(x, z, 6.5) || townNear(x, z, 6)) continue;
      const u = rg(); nlGhost = false; tree(x, z, h, u < .6 ? 2 : 0, 0, Rg(.85, 1.35), false, rg); n++;
    }
    rs.trees = n;
    // 8d. the stair face: two pines at the corners of each turning pad, ≤ 30 hanging pines in cracks of the cliff bands
    const ST = RT.stair; let nf = 0;
    for (const t of ST.turns.concat(ST.landings.filter(q => q.id === 'L2' || q.id === 'L9'))) {
      for (const sx of [-1, 1]) { const x = t.x + sx * 3.6, z = t.z + 7.6; const h = hAt(x, z); if (ST.stepAt(x, z).d < 4.6) continue; nlGhost = false; tree(x, z, h, 2, 0, Rg(.8, 1.05), true, rg); nf++; }
    }
    for (let k = 0, m = 0; k < 900 && m < 30; k++) {
      const x = Rg(FACE.x0, FACE.x1), z = Rg(FACE.z0, FACE.z1), h = hAt(x, z), sl = slopeAt(x, z, 1.2, NEW);
      if (sl < 2.2 || ST.stepAt(x, z).d < 6 || near(x, z, 7)) continue;
      // a crack: just below a lip (the ground 1.5 m uphill is much higher), leaning outward
      const e = 1.2, gx = hAt(x + e, z) - hAt(x - e, z), gz = hAt(x, z + e) - hAt(x, z - e), gl = hyp(gx, gz) || 1;
      nlGhost = false; const t = tree(x, z, h + .4, 2, 0, Rg(.6, .9), true, rg); t.lx = -gx / gl * .32; t.lz = -gz / gl * .32; m++; nf++;
    }
    // (AD7) more clinging pines on the face (own stream: the rest of the route pass keeps its RNG) and boulders along the
    // shelf lips so the ledges read as rock terraces rather than flat green ribbons
    { const r2 = XX.rng ? XX.rng(20261219) : Math.random, R2 = (a, b) => a + r2() * (b - a); let m2 = 0, mr = 0;
      for (let k = 0; k < 2400 && (m2 < 34 || mr < 46); k++) {
        const x = R2(FACE.x0 + 2, FACE.x1 - 2), z = R2(FACE.z0 + 10, FACE.z1 - 4), h = hAt(x, z), q = ST.stepAt(x, z);
        if (q.d < 7 || W.padAt(x, z, 3)) continue;
        const e = 1.6, gx = hAt(x + e, z) - hAt(x - e, z), gz = hAt(x, z + e) - hAt(x, z - e), gl = hyp(gx, gz) || 1, sl = gl / (2 * e);
        if (m2 < 34 && sl > 1.15 && !near(x, z, 6)) { nlGhost = false; const t = tree(x, z, h + .3, k % 3 ? 2 : 0, 0, R2(.55, .85), true, r2); t.lx = -gx / gl * .3; t.lz = -gz / gl * .3; m2++; nf++; continue; }
        // a lip: flat here, a drop 2.5 m outward (downhill)
        if (mr < 46 && sl < .5) {
          const drop = h - hAt(x, z - 2.6);
          if (drop > 2.5 && rockOk(x, z, 1.2)) { rock(x, z, R2(.7, 1.4), R2(.55, .9), null, .35, r2); mr++; }
        }
      }
      rs.faceRocks = mr; }
    rs.face = nf;
    // 8e. mossy boulders in the forest (6-10 large) and stones round the den and pond
    n = 0; tries = 0;
    while (n < 9 && tries++ < 2000) {
      const x = Rg(-310, -90), z = Rg(-350, -90); if (forestK(x, z) < .35) continue;
      const h = groundOk(x, z, .5, 3, 3, NEW); if (h < -1e8) continue;
      const r = Rg(2.2, 4.2); if (!rockOk(x, z, r) || near(x, z, r + 1.5) || RT.trailDist(x, z) < r + 2) continue;
      rock(x, z, r, Rg(.6, .95), null, .3, rg); n++;
    }
    // (AD17) 墨潭 enclosed: a ring of dark firs and old trees on the far (sea) side of the pond, so it reads as a forest tarn
    { const P0 = RT.forest.pond, r3 = XX.rng ? XX.rng(20261220) : Math.random; let m3 = 0;
      for (let k = 0; k < 160 && m3 < 14; k++) {
        const a = -2.9 + r3() * 2.6, d = P0.r + 4 + r3() * 7, x = P0.x + Math.cos(a) * d, z = P0.z + Math.sin(a) * d;
        const h = hAt(x, z); if (!(h > 2) || !W.inIsland(x, z) || near(x, z, 3.6) || RT.trailDist(x, z) < 3) continue;
        nlGhost = false; tree(x, z, h, k % 4 ? 2 : 0, 5, .95 + r3() * (k % 5 ? .45 : 1.1), true, r3); m3++;
      } }
    for (const c of [[-284, -246, 17, 12], [-199, -309, 14.5, 9]]) {
      let m = 0; for (let k = 0; k < 200 && m < c[3]; k++) {
        const a = rg() * 6.283, d = c[2] + Rg(-1.5, 2.5), x = c[0] + Math.cos(a) * d, z = c[1] + Math.sin(a) * d;
        if (Math.abs(Math.atan2(z - c[1], x - c[0])) < .55 && c[3] > 10) continue;      // the den entrance (east)
        if (RT.trailDist(x, z) < 2.5) continue;
        const r = Rg(1.0, 2.4); if (!rockOk(x, z, r)) continue; rock(x, z, r, Rg(.7, 1.1), null, .3, rg); m++; n++;
      }
    }
    rs.rocks = n;
    nlGhost = false;
  }
  // 1b. [XX town] hero trees and bamboo clumps of 煙雨鎮 (willows are meshed by the town module, not engine trees)
  if (TW) {
    const placed = TW.trees = [], rt = XX.rng ? XX.rng(5310) : Math.random;
    for (const f of TOWN_TREES) { const h = hAt(f[0], f[1]); tree(f[0], f[1], h, f[2], f[3], f[4], true, rt); placed.push({ x: f[0], z: f[1], r: 2.5 * f[4], kind: 'tree', tint: f[3] }); }
    for (const c of TOWN_BAMBOO) {
      let m = 0; const n = c[2] > 1.5 ? 9 : 5;
      for (let k = 0; k < 40 && m < n; k++) {
        const b = rt() * 6.283, r = Math.sqrt(rt()) * c[2], x = c[0] + Math.cos(b) * r, z = c[1] + Math.sin(b) * r;
        if (TW.reserved(x, z, .4) || near(x, z, .7)) continue;
        tree(x, z, hAt(x, z), 1, 4, .7 + rt() * .35, true, rt); m++;
      }
      placed.push({ x: c[0], z: c[1], r: c[2] + .6, kind: 'bamboo' });
    }
    // Jiangnan palette round the town (+35 m): the sect's poplars / golden ginkgo / blossom become camphor domes (looks only:
    // positions and the RNG sequence are untouched)
    for (const t of trees) {
      if (t.hero || !townNear(t.x, t.z, 35)) continue;
      const fr = t.seed - Math.floor(t.seed);
      if (t.type === 2) { t.type = 0; t.s *= .95; }
      if (t.type === 0 && Math.floor(t.seed) !== 0) t.seed = fr;
    }
  }

  if (PR && RT) routePass();      // [XX route] after the town's hero trees (their RNG / near grid stay as before)
  return true;       // skip the demo scatter
};

// hook 15: keep the engine's auto-placed cliff boulders off paths, stairs and pads
// (inside the town window the decision is the pre-town one; XX_rockKeep then vetoes boulders that no longer fit — the engine's RNG sequence is kept)
window.XX_rockOk = function worldRockOk(x, z, r) { const w = WD(x, z); return !(w.pathDist(x, z) < r + 1.6 || w.padAt(x, z, r + 1)); };
window.XX_rockKeep = function worldRockKeep(x, z, r) { return keepNew(x, z, r + 1.6) && !townNear(x, z, r + 4) && !inFace(x, z, r + 2) && !(PR && PR.inWin(x, z) && Math.abs(PR.hAt(x + r, z) + liftAt(x + r, z) - hAt(x + r, z)) + Math.abs(PR.hAt(x - r, z) + liftAt(x - r, z) - hAt(x - r, z)) > .1); };

// ------------------------------------------------------------------ runtime
XX.onReady(function worldInit() {
  // spawn height for other modules
  try { S.gH = T.grassH; S.rkCool = T.rockCool; } catch (e) { }
  try { W.spawn.y = hAt(W.spawn.x, W.spawn.z); for (const s of W.sites) s.gy = hAt(s.x, s.z); } catch (e) { XX.logErr('world:init', e); }

  // ---- extra waterfalls: the engine's silky fall shader on a rotated curtain
  const falls = W.waterfalls.filter(f => !f.engine);
  let prog = null;
  try {
    const VS = `layout(location=0) in vec2 aUV;uniform vec4 uWF0;uniform vec4 uWF1;uniform float uLayer;uniform vec4 xwDir;out vec3 vPos;out vec2 vUV;
void main(){float t=aUV.y*uWF1.y;float w=uWF0.w*(1.+.30*aUV.y)*(1.-.08*uLayer);
 float wob=sin(aUV.x*9.+(uTime-t)*3.1+uLayer*2.)*.05*aUV.y;
 float bulge=sin(3.14159*aUV.x)*.38*(.5+.5*aUV.y);
 float f=uWF1.x*t+wob+bulge-uLayer*.32;float sd=(aUV.x-.5)*w;
 vPos=vec3(uWF0.x+xwDir.x*f+xwDir.y*sd,uWF0.y-4.905*t*t,uWF0.z+xwDir.y*f-xwDir.x*sd);
 vUV=aUV;gl_Position=uVP*vec4(vPos,1.);}`;
    const FS = SRC.wfFS.replace('void main()', 'void xwMain()') + `
uniform vec4 xwFade;
void main(){xwMain();o.a*=smoothstep(xwFade.x,xwFade.y,vPos.y);}`;
    prog = program(VS, FS, 'xwFall');
  } catch (e) { XX.logErr('world:fallShader', e); prog = null; }
  for (const f of falls) {
    f.dx = Math.sin(f.yaw); f.dz = Math.cos(f.yaw); f.ok = false;
    try {
      if (f.kind === 'plunge') {          // march back from the impact point to the lip of the wall
        let hi = -1e9, ht = 0;
        for (let t = 2; t <= 34; t += .5) { const h = hAt(f.px - f.dx * t, f.pz - f.dz * t); if (h > hi) { hi = h; ht = t; } if (h >= f.top - .4) { hi = h; ht = t; break; } }
        if (hi > f.base + 8) { f.top = Math.min(f.top, hi - .2); const ft = Math.sqrt(2 * (f.top - f.base) / 9.81); f.x = f.px - f.dx * (ht - .7); f.z = f.pz - f.dz * (ht - .7); f.v0 = clamp((ht - .7) / ft, 1.2, 7); f.ok = true; }
      } else if (f.kind === 'spill') {    // march forward from the anchor to the edge of the drop
        for (let t = 0; t <= 60; t += .5) { if (hAt(f.ax + f.dx * (t + 1.5), f.az + f.dz * (t + 1.5)) < hAt(f.ax + f.dx * t, f.az + f.dz * t) - 5) { f.x = f.ax + f.dx * (t + .9); f.z = f.az + f.dz * (t + .9); if (f.top == null) f.top = hAt(f.ax + f.dx * t, f.az + f.dz * t) - .15; f.ok = true; break; } }
      } else f.ok = f.x != null;
    } catch (e) { XX.logErr('world:fall', e); }
    if (!f.ok) continue;
    f.fall = Math.sqrt(2 * Math.max(f.top - f.base, 1) / 9.81);
    f.ix = f.x + f.dx * f.v0 * f.fall; f.iz = f.z + f.dz * f.v0 * f.fall;
    f.mid = (f.top + f.base) * .5; f.rad = (f.top - f.base) * .5 + f.width + 6;
    f.misty = f.base < CY;        // ends inside the cloud sea: fade out instead of splashing
  }
  W.fallImpact = id => { const f = W.waterfalls.find(q => q.id === id); if (!f) return null; return f.engine ? { x: WF.ix, y: 0, z: WF.z } : f.ok ? { x: f.ix, y: f.base, z: f.iz } : null; };

  if (prog) XX.drawFx.push(function worldFalls() {
    if (!WF.vao) return;
    const c = S.cam.pos; let on = false;
    for (const f of falls) {
      if (!f.ok || hyp(c[0] - f.x, c[2] - f.z) > 460) continue;
      if (!XX.sphereVisible(f.x + f.dx * 4, f.mid, f.z + f.dz * 4, f.rad)) continue;
      if (!on) {
        on = true; gl.useProgram(prog); setCommon(prog);
        gl.uniform1f(prog.u('uFoamHard'), S.foamHard); gl.uniform1f(prog.u('uFoamDetail'), S.foamDetail);
        gl.bindVertexArray(WF.vao); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      }
      gl.uniform4f(prog.u('uWF0'), f.x, f.top, f.z, f.width); gl.uniform4f(prog.u('uWF1'), f.v0, f.fall, 0, 0);
      gl.uniform4f(prog.u('xwDir'), f.dx, f.dz, 0, 0);
      if (f.misty) gl.uniform4f(prog.u('xwFade'), CY - 16, CY + 6, 0, 0); else gl.uniform4f(prog.u('xwFade'), -1e4, -9e3, 0, 0);
      for (let L = 1; L >= 0; L--) { gl.uniform1f(prog.u('uLayer'), L); gl.drawElements(gl.TRIANGLES, WF.count, gl.UNSIGNED_SHORT, 0); }
    }
    if (on) { gl.depthMask(true); gl.disable(gl.BLEND); }
  });

  // ---- mist + ripples where the cold-pool fall lands (engine handles the great waterfall itself)
  let mistT = 0, ripT = 0;
  XX.tick.push(function worldFallFx(dt) {
    if (!S.mist) return;
    const c = S.cam.pos, lv = (typeof AQ_LV !== 'undefined' && AQ_LV[AQ.lvl]) ? AQ_LV[AQ.lvl].mist : 1;
    for (const f of falls) {
      if (!f.ok || f.misty || hyp(c[0] - f.ix, c[2] - f.iz) > 130) continue;
      mistT += dt * 26 * lv * T.fallMist;
      while (mistT >= 1) {
        mistT--;
        const sd = (Math.random() - .5) * f.width * 1.2, x = f.ix - f.dz * sd, z = f.iz + f.dx * sd;
        spawnPart(x + (Math.random() - .5), f.base + .15 + Math.random() * .4, z + (Math.random() - .5), f.dx * (.4 + Math.random()), .3 + Math.random() * .7, f.dz * (.4 + Math.random()), [.93, .96, .98], .22 + Math.random() * .3, 1, 2.2 + Math.random() * 1.6, 3);
      }
      ripT += dt; if (ripT > .35) { ripT = 0; addRipple(f.ix + (Math.random() - .5) * 2, f.iz + (Math.random() - .5) * 2, .05); }
    }
  });

  // ---- cloud-sea rescue: a grounded player below the clouds is carried back to the last safe footing
  const safe = { x: W.spawn.x, z: W.spawn.z, y: 0, t: 0, ok: false };
  let fallT = 0;
  W.lastSafe = safe;
  XX.tick.push(function worldRescue(dt) {
    const P = S.player; if (!P) return;
    if (!P.air && !P.fly && !P.swim && P.y > CY + 8) {
      safe.t += dt;
      if (safe.t > .5) { safe.t = 0; if (W.inIsland(P.x, P.z) && Math.abs(P.y - hAt(P.x, P.z)) < 1.2) { safe.x = P.x; safe.z = P.z; safe.y = P.y; safe.ok = true; } }
    }
    if (P.y < CY - T.rescueDepth && !P.fly) {
      fallT += dt;
      if (fallT > .6) {
        fallT = 0;
        const tx = safe.ok ? safe.x : W.spawn.x, tz = safe.ok ? safe.z : W.spawn.z;
        XX.teleport(tx, tz, P.yaw, safe.ok ? safe.y : undefined);
        try { for (let i = 0; i < 14; i++) spawnPart(tx + (Math.random() - .5) * 1.6, hAt(tx, tz) + .2 + Math.random() * 1.2, tz + (Math.random() - .5) * 1.6, (Math.random() - .5) * .6, .5 + Math.random(), (Math.random() - .5) * .6, [.95, .97, 1], .3 + Math.random() * .3, 1, 1.6, 3); } catch (e) { }
        XX.emit('cloudRescue', { x: tx, z: tz });
        if (XX.ui && XX.ui.toast) XX.ui.toast('墜入雲海……一縷靈光將你送回崖上');
      }
    } else fallT = 0;
  });

  // ---- [XX ch2] 雲夢護山大陣 (outer barrier at r > 360m around Yunmeng territory)
  let barT = 0;
  XX.tick.push(function worldGuardBarrier(dt) {
    if (XX.state !== 'play') return;
    if (XX.ch2 && XX.ch2.inRealm && XX.ch2.inRealm()) return;
    const P = S.player; if (!P) return;
    const d = Math.hypot(P.x, P.z);
    if (d <= 360) { if (barT > 0) barT = Math.max(0, barT - dt); return; }
    if (barT > 0) { barT -= dt; return; }
    barT = 1.2;
    const k = 348 / d;
    XX.teleport(P.x * k, P.z * k, P.yaw);
    XX.emit('ch2BarrierHit', { x: P.x, z: P.z, d });
    if (XX.ui && XX.ui.toast) XX.ui.toast('護山大陣常年封鎖，凡人與尋常弟子不得進出，須持親傳玉令經傳送陣或飛舟離山。');
  });

  // ---- [XX route] the stair face: the rock between the legs cannot be scaled (jump-spamming up the bilinear cliff); a player
  // who scrambles onto rock above the nearest tread slips back to the last tread / landing they stood on
  if (RT && RT.stair) {
    const ST = RT.stair, lastStep = { x: 0, z: 0, ok: false };
    XX.tick.push(function worldFaceGuard() {
      const P = S.player; if (!P || P.fly) return;
      if (!inFace(P.x, P.z)) { lastStep.ok = false; return; }
      const q = ST.stepAt(P.x, P.z), ty = ST.posAt(q.step).y;
      // (W-1) beside the treads only counts as the stair when the player is at tread height (the bilinear bank next to a
      // landing exit rises 3-8 m within 4.3 m of the centreline)
      if (W.padAt(P.x, P.z, .2) || (q.d < 4.3 && P.y < ty + 1.3)) { if (!P.air) { lastStep.x = P.x; lastStep.z = P.z; lastStep.ok = true; } return; }
      if (P.air || !lastStep.ok) return;
      if (hAt(P.x, P.z) > ty + 2.5 || (q.d < 4.3 && P.y > ty + 1.3)) {
        XX.teleport(lastStep.x, lastStep.z, P.yaw);
        XX.emit('faceSlip', { x: lastStep.x, z: lastStep.z });
        if (XX.ui && XX.ui.toast) XX.ui.toast('山壁陡峭，無處攀援');
      }
    });
  }

  // ---- helpers for other modules (need the baked terrain)
  const slope = (x, z) => hyp(hAt(x + 1.5, z) - hAt(x - 1.5, z), hAt(x, z + 1.5) - hAt(x, z - 1.5)) / 3;
  // open, dry, gently sloped ground that is neither a path nor a building pad
  W.isWalkable = (x, z, maxSlope) => { const h = hAt(x, z); return h > CY + 8 && W.inIsland(x, z) && !(h < .4 && W.isWater(x, z)) && slope(x, z) < (maxSlope || .6); };
  W.isOpen = (x, z, margin) => W.isWalkable(x, z, .5) && !W.padAt(x, z, margin == null ? 2 : margin) && W.pathDist(x, z) > (margin == null ? 2 : margin) && W.chasmDist(x, z) > 14;
  // random open point inside a zone (id or zone object); rnd defaults to Math.random. Returns {x,y,z} or null.
  W.randomPoint = (zone, rnd, tries) => {
    const zn = typeof zone === 'string' ? zoneById(zone) : zone; if (!zn) return null; rnd = rnd || Math.random;
    for (let k = 0; k < (tries || 40); k++) {
      let x, z;
      if (zn.r != null) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * zn.r; x = zn.x + Math.cos(a) * d; z = zn.z + Math.sin(a) * d; } else { x = lerp(zn.x0, zn.x1, rnd()); z = lerp(zn.z0, zn.z1, rnd()); }
      if (!W.isOpen(x, z, 2.5) || W.isSafe(x, z)) continue;
      let hit = false; for (const t of trees) if (Math.abs(t.x - x) < 1.6 && Math.abs(t.z - z) < 1.6) { hit = true; break; }
      if (!hit) for (const r of rocks) if (hyp(r.x - x, r.z - z) < r.r + 1) { hit = true; break; }
      if (!hit) return { x, y: hAt(x, z), z };
    }
    return null;
  };

  XX.emit('worldReady', W);
}, 'worldInit');
