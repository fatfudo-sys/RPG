// 46-figures.js — XX.figKit: the refined procedural route figures (競爭者・弟子): look descriptors, a mesh builder
// (lofted body, sculpted anime head, clumped hair, layered robes, wide / bound sleeves, sash, 披帛, headwear, weapons) with
// three generated LODs, a canvas face atlas with tint masks, a 25-bone CPU skeleton (2 bones per vertex, uniform buffer
// skinning), the pose library ported from the town / route GLSL pose blocks plus elbows / knees / IK hands / springs /
// crossfade, and one GL program drawn with WEBGL_multi_draw (2 draws: body + ink outline).
// Binding spec: docs/modules/figures.md (STEP 1 = this core + one test figure per archetype; 47 §6 hands figures over).
// Rules: no per-frame allocation; every per-frame entry never throws; any GL / bake failure sets figKit.ok = false and
// 47 keeps drawing every figure with the old folk rig. No player-visible text. Texture: the face atlas on unit 7 only.
const XX = window.XX;
if (!XX) return;
const PI = Math.PI, TAU = PI * 2, hyp = Math.hypot;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
function hs(s, k) { let h = 2166136261 ^ ((k || 0) * 374761393); s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return (h >>> 0) / 4294967296; }
const hex = h => { h = String(h || '#808080').replace('#', ''); return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255]; };

const FK = XX.figKit = {
  ok: true, ready: false,
  cfg: { lodNear: 12, lodMid: 35, hyst: 1.5, hystFar: 4, nearMax: 6, bakeSliceMs: 3, outline: true, springs: true, blink: true },
  LOOKS: {},
  stats: { drawn: 0, near: 0, mid: 0, far: 0, tris: 0, bakeMs: 0, looks: 0, poseMs: 0, uploadMs: 0, draws: 0, multiDraw: false, batch: 0, ubo: 0, vboKB: 0, iboKB: 0, atlasMs: 0 }
};
function fail(where, e) { if (FK.ok) { FK.ok = false; try { XX.logErr('fig:' + where, e); } catch (e2) { } } }

// ====================================================================================================
// 1. skeleton (25 bones; bind orientation = identity for every bone, so inverse bind = translate(-joint))
// ====================================================================================================
const BONES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR', 'thighL', 'shinL', 'footL',
  'thighR', 'shinR', 'footR', 'hairA', 'hairB', 'skirtF', 'skirtB', 'sleeveL', 'sleeveR', 'prop', 'wpn'];
const PAR = [-1, 0, 1, 2, 3, 2, 5, 6, 2, 8, 9, 0, 11, 12, 0, 14, 15, 4, 17, 0, 0, 6, 9, -1, -1];
const NB = BONES.length, FV = NB * 3 + 5;          // vec4 per figure in the bone UBO: 3 rows per bone + f0..f4
const BI = {}; BONES.forEach((n, i) => BI[n] = i);
const ARM_T = .16;                                 // bind arm angle out from vertical (relaxed A-pose, see Deviations)
// body table (spec §2.2); jaw = jaw width factor, fore = forearm girth factor
const BODY = {
  f: { H: 1.62, hh: .246, sw: .150, wa: .105, hip: .150, bust: .022, neckR: .036, armR: .033, legR: .058, jaw: .92, fem: 1 },
  m: { H: 1.78, hh: .25, sw: .185, wa: .130, hip: .150, neckR: .047, armR: .042, legR: .066, jaw: 1.04 },
  big: { H: 1.90, hh: .254, sw: .235, wa: .200, hip: .190, belly: .05, neckR: .068, armR: .056, legR: .085, jaw: 1.16, fore: 1.3 },
  stocky: { H: 1.80, hh: .25, sw: .215, wa: .165, hip: .170, neckR: .058, armR: .05, legR: .078, jaw: 1.1 },
  e: { H: 1.74, hh: .245, sw: .175, wa: .135, hip: .150, neckR: .044, armR: .04, legR: .064, jaw: 1.0, old: 1 },
  b: { H: 1.40, hh: .24, sw: .140, wa: .115, hip: .130, neckR: .038, armR: .034, legR: .056, jaw: .96, round: 1 }
};
// joints + the body measurements every builder needs
// fix F01: anime head scale over the body table (the young looks read small-headed next to Claris); 7-head elder / big monk kept
const HSC = { f: 1.13, m: 1.12, b: 1.05, stocky: 1.07, e: 1.0, big: 1.02 };
function skel(d) {
  const b = Object.assign({}, BODY[d.body] || BODY.m); if (d.H) b.H = d.H; if (d.hh) b.hh = d.hh; if (d.girth) { b.wa *= d.girth; b.hip *= d.girth; b.sw *= Math.sqrt(d.girth); }
  if (d.bulk) { b.sw *= d.bulk; b.neckR *= d.bulk; b.armR *= d.bulk; }
  const H = b.H, hb = b.hh, hh = hb * (d.hsc || HSC[d.body] || 1), J = new Float32Array(NB * 3), k = hb / .225;
  const S = { b, H, hh, hb, k, kh: hh / .225, J };
  // head landmarks from the (larger) head height; body landmarks from the body table — the bigger head eats the neck,
  // and the neck base sits 16 % of a head above the shoulder line (sloped trapezius, short anime neck under the collar)
  S.yTop = H; S.yChin = H - .94 * hh; S.yEye = H - .5 * hh; S.yHd = H - .9 * hh; S.ySh = H - 1.47 * hb; S.yNk = S.ySh + .16 * hb;
  S.yCh = H - 2.2 * hb; S.ySp = .625 * H; S.yPel = .55 * H; S.yHip = .52 * H; S.yWaist = Math.max(.6 * H, S.yCh - .2 * H / 1.62);
  S.yKnee = .285 * H; S.yAnk = .045 * H; S.shX = b.sw - .03; S.ua = .182 * H; S.fa = .148 * H; S.hand = .1 * H;
  const set = (i, x, y, z) => { J[i * 3] = x; J[i * 3 + 1] = y; J[i * 3 + 2] = z; };
  set(0, 0, S.yPel, 0); set(1, 0, S.ySp, -.005); set(2, 0, S.yCh, -.01); set(3, 0, S.yNk, -.012); set(4, 0, S.yHd, -.012);
  const sx = Math.sin(ARM_T), sy = Math.cos(ARM_T);
  for (const s of [1, -1]) {
    const u = s > 0 ? 5 : 8, ex = S.shX + sx * S.ua, ey = S.ySh - sy * S.ua, wx = ex + sx * S.fa, wy = ey - sy * S.fa;
    set(u, s * S.shX, S.ySh, -.012); set(u + 1, s * ex, ey, -.012); set(u + 2, s * wx, wy, -.012);
    set(s > 0 ? 21 : 22, s * ex, ey, -.012);
    const t = s > 0 ? 11 : 14, hx = b.hip * .56;
    set(t, s * hx, S.yHip, 0); set(t + 1, s * (hx - .006), S.yKnee, .012); set(t + 2, s * (hx - .012), S.yAnk, -.012);
  }
  set(17, 0, H - .78 * hh, -.44 * hh); set(18, 0, S.yCh + .02, -.16 * Math.max(1, b.sw / .15));
  set(19, 0, S.yHip, .03); set(20, 0, S.yHip, -.03); set(23, 0, 0, 0); set(24, 0, 0, 0);
  S.armDir = [[sx, -sy, 0], [-sx, -sy, 0]];          // bind direction shoulder → wrist (L, R)
  S.HS = headShape(S, d);
  return S;
}
// torso half-width / front depth / back depth at height y (bind), used by the torso, robes, hair and sash
function torsoAt(S, y, out) {
  const b = S.b, g = (b.sw / .15), fem = b.fem ? 1 : 0;
  // fix F14: +15 % chest / hip depth (side views read board-thin); fix F01: sloped, rounded shoulders up to the neck base
  const K = [[S.yHip - .1, b.hip * .96, .12, .134], [S.yHip, b.hip, .115, .132], [S.yPel + .02, b.hip * .96, .106, .124],
    [S.yWaist, b.wa, .088 + (b.belly || 0), .1], [S.yCh, b.sw * .84, .1 + (fem ? .014 : .009), .102],
    [S.ySh - .04, b.sw * .97, .094, .097], [S.ySh + .004, b.sw * .9, .084, .088], [S.ySh + .022, b.sw * .66, .068, .074],
    [S.yNk - .004, b.neckR * 1.6, b.neckR * 1.4, b.neckR * 1.45], [S.yNk + .06, b.neckR, b.neckR * .95, b.neckR]];
  const dk = (b.wa / .105) * .55 + .45;
  if (y <= K[0][0]) { out[0] = K[0][1]; out[1] = K[0][2] * dk; out[2] = K[0][3] * dk; return out; }
  for (let i = 1; i < K.length; i++) if (y <= K[i][0]) {
    const a = K[i - 1], c = K[i], t = (y - a[0]) / (c[0] - a[0]), s = t * t * (3 - 2 * t);
    const dka = i - 1 >= 8 ? 1 : dk, dkc = i >= 8 ? 1 : dk;
    out[0] = lerp(a[1], c[1], s); out[1] = lerp(a[2] * dka, c[2] * dkc, s); out[2] = lerp(a[3] * dka, c[3] * dkc, s); return out;
  }
  const L = K[K.length - 1]; out[0] = L[1]; out[1] = L[2]; out[2] = L[3]; return out;
}

// ====================================================================================================
// 2. mesh kernel: vertex = pos f32x3 | normal snorm16x4 | bones u8x4 (b0 b1 w0 slot) | uv f16x2 | cloth flags hem pat u8x4
// ====================================================================================================
const FL = { NOOUT: 1, FACE: 2, GAUZE: 4, FLIP: 8, EMIS: 16, FLY: 32, FANO: 64, FANC: 128 };
const SL = { skin: 0, hair: 1, outer: 2, inner: 3, under: 4, trim: 5, sash: 6, silver: 7, gold: 8, wood: 9, dark: 10, accent: 11, pibo: 12, steel: 13, emis: 14, body: 15 };
const PT = { none: 0, collar: 1, hem: 2, cloud: 3, kasaya: 4, brocade: 5, miao: 6, patch: 7, wrap: 8, grid: 9, neck: 10 };
function Mesh() { this.P = []; this.N = []; this.B = []; this.U = []; this.C = []; this.I = [[], [], []]; this.L = 0; this.st = { slot: 2, fl: 0, pat: 0 }; }
Mesh.prototype.vx = function (x, y, z, nx, ny, nz, w, slot, u, v, cl, fl, hem, pat) {
  const l = hyp(nx, ny, nz) || 1;
  this.P.push(x, y, z); this.N.push(nx / l, ny / l, nz / l); this.B.push(w[0], w[1], Math.round(clamp(w[2], 0, 1) * 255), slot);
  this.U.push(u, v); this.C.push(Math.round(clamp(cl, 0, 1) * 255), fl | 0, clamp(Math.round(hem), 0, 255), pat | 0);
  return this.P.length / 3 - 1;
};
Mesh.prototype.tri = function (a, b, c) { this.I[this.L].push(a, b, c); };
const W1 = b => [b, b, 1];
const WB = (a, b, w) => [a, b, w];
// generic grid surface: pos(j,i,o3), attr(j,i,p) → {w, cl, hem, u, v}; normals by central differences, oriented by out(j,i,p)
const _p3 = [0, 0, 0];
function surf(M, nj, ni, closed, pos, attr, out, o) {
  const cols = ni + 1, G = new Float32Array((nj + 1) * cols * 3);
  for (let j = 0; j <= nj; j++) for (let i = 0; i <= ni; i++) { pos(j, i, _p3); const q = (j * cols + i) * 3; G[q] = _p3[0]; G[q + 1] = _p3[1]; G[q + 2] = _p3[2]; }
  const g = (j, i, c) => G[(j * cols + i) * 3 + c], base = M.P.length / 3;
  for (let j = 0; j <= nj; j++) for (let i = 0; i <= ni; i++) {
    let i0 = i - 1, i1 = i + 1; if (closed) { if (i0 < 0) i0 = ni - 1; if (i1 > ni) i1 = 1; } else { i0 = Math.max(0, i0); i1 = Math.min(ni, i1); }
    const j0 = Math.max(0, j - 1), j1 = Math.min(nj, j + 1);
    const ax = g(j, i1, 0) - g(j, i0, 0), ay = g(j, i1, 1) - g(j, i0, 1), az = g(j, i1, 2) - g(j, i0, 2);
    const bx = g(j1, i, 0) - g(j0, i, 0), by = g(j1, i, 1) - g(j0, i, 1), bz = g(j1, i, 2) - g(j0, i, 2);
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const p = [g(j, i, 0), g(j, i, 1), g(j, i, 2)], ov = out(j, i, p);
    if (hyp(nx, ny, nz) < 1e-9) { nx = ov[0]; ny = ov[1]; nz = ov[2]; } else if (nx * ov[0] + ny * ov[1] + nz * ov[2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const A = attr(j, i, p);
    M.vx(p[0], p[1], p[2], nx, ny, nz, A.w, A.slot === undefined ? o.slot : A.slot, A.u === undefined ? i / ni : A.u, A.v === undefined ? j / nj : A.v, A.cl || 0, (o.fl | 0) | (A.fl | 0), A.hem === undefined ? 255 : A.hem, A.pat === undefined ? (o.pat | 0) : A.pat);
  }
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
    if (o.skip && o.skip(j, i)) continue;
    const a = base + j * cols + i; M.tri(a, a + cols, a + 1); M.tri(a + 1, a + cols, a + cols + 1);
  }
  return base;
}
// loft along ring centres: ring = {c, rx, rz, w | wq(q), cl, hem | hemq(q), off(q), dz(q), y0}; q = 0 front (+f), π/2 = +s
function loft(M, rings, n, o) {
  o = o || {}; const th0 = o.th0 || 0, th1 = o.th1 === undefined ? TAU : o.th1, closed = th1 - th0 >= TAU - 1e-6, nr = rings.length;
  const F = rings.map((R, j) => {
    const a = rings[Math.max(0, j - 1)].c, b = rings[Math.min(nr - 1, j + 1)].c;
    let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const tl = hyp(t[0], t[1], t[2]) || 1; t = t.map(x => x / tl);
    if (R.t) t = R.t;
    const up = Math.abs(t[2]) > .9 ? [1, 0, 0] : [0, 0, 1];
    let s = [up[1] * t[2] - up[2] * t[1], up[2] * t[0] - up[0] * t[2], up[0] * t[1] - up[1] * t[0]]; const sl = hyp(s[0], s[1], s[2]) || 1; s = s.map(x => x / sl);
    let f = [t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0]];
    if (Math.abs(t[1]) > .5) { if (s[0] < 0) s = s.map(x => -x); if (f[2] < 0) f = f.map(x => -x); }
    if (R.s) s = R.s; if (R.f) f = R.f;
    return { s, f };
  });
  const qa = i => th0 + (th1 - th0) * i / n;
  const A = { w: null, cl: 0, hem: 255, u: 0, v: 0, slot: undefined, fl: 0, pat: undefined };
  return surf(M, nr - 1, n, closed, (j, i, out) => {
    const R = rings[j], q = qa(i), m = R.off ? R.off(q) : 1, sn = Math.sin(q), cs = Math.cos(q), fr = F[j];
    const rx = R.rx * m * (R.sx ? R.sx(q) : 1), rz = (cs >= 0 ? (R.rzf || R.rz) : (R.rzb || R.rz)) * m, dz = R.dz ? R.dz(q) : 0, dy = R.dyq ? R.dyq(q) : 0;
    out[0] = R.c[0] + fr.s[0] * sn * rx + fr.f[0] * (cs * rz + dz); out[1] = R.c[1] + fr.s[1] * sn * rx + fr.f[1] * (cs * rz + dz) + dy; out[2] = R.c[2] + fr.s[2] * sn * rx + fr.f[2] * (cs * rz + dz);
  }, (j, i, p) => {
    const R = rings[j], q = qa(i);
    A.w = R.wq ? R.wq(q, p) : R.w; A.cl = R.clq ? R.clq(q) : (R.cl || 0); A.hem = R.hemq ? R.hemq(q) : (R.hem === undefined ? 255 : R.hem);
    A.u = o.uv ? o.uv(q, j, p, 0) : (q - th0) / (th1 - th0); A.v = o.uv ? o.uv(q, j, p, 1) : j / (nr - 1); A.slot = R.slot; A.pat = R.pat; A.fl = R.fl | 0;
    return A;
  }, (j, i, p) => [p[0] - rings[j].c[0], p[1] - rings[j].c[1] + (o.outY || 0), p[2] - rings[j].c[2]], o);
}
// ellipsoid-ish blob (lat-long), pos fn optional for shaping
function blob(M, c, rx, ry, rz, ni, nj, w, o) {
  o = o || {};
  const A = { w, cl: o.cl || 0, hem: o.hem === undefined ? 255 : o.hem };
  return surf(M, nj, ni, true, (j, i, out) => {
    const a = -PI / 2 + PI * j / nj, q = i / ni * TAU, ca = Math.cos(a);
    out[0] = c[0] + ca * Math.sin(q) * rx; out[1] = c[1] + Math.sin(a) * ry; out[2] = c[2] + ca * Math.cos(q) * rz;
    if (o.rot) o.rot(out, c);
  }, () => A, (j, i, p) => [p[0] - c[0], p[1] - c[1], p[2] - c[2]], o);
}
// thin tube between points (weapons, pins, cords): pts[], radii[], weights fn(k) → w
function tube(M, pts, rad, n, w, o) {
  o = o || {};
  return loft(M, pts.map((c, k) => ({ c, rx: rad[k] * (o.flat ? o.flat : 1), rz: rad[k], w: typeof w === 'function' ? w(k) : w, cl: o.cl ? o.cl(k) : 0, s: o.s, f: o.f })), n, { slot: o.slot, fl: o.fl, pat: o.pat });
}
// one-sided sheet along a path: pts[], side vectors (or one), widths[], normals (or one), weights fn(t)
function sheet(M, pts, side, wid, nrm, wf, o) {
  o = o || {}; const n = pts.length, base = M.P.length / 3, cols = o.cols || 2;
  for (let j = 0; j < n; j++) {
    const t = j / (n - 1), p = pts[j], sd = Array.isArray(side[0]) ? side[j] : side, nn = Array.isArray(nrm[0]) ? nrm[j] : nrm, w = wf(t);
    for (let k = 0; k <= cols; k++) {
      const s = (k / cols - .5) * 2 * wid[j], bow = o.bow ? -o.bow * (1 - Math.pow(2 * k / cols - 1, 2)) * wid[j] : 0;
      M.vx(p[0] + sd[0] * s + nn[0] * bow, p[1] + sd[1] * s + nn[1] * bow, p[2] + sd[2] * s + nn[2] * bow, nn[0], nn[1], nn[2], w, o.slot, k / cols, t, o.cl ? o.cl(t) : 0, (o.fl | 0) | FL.NOOUT * (o.out ? 0 : 1), o.hem ? o.hem(t) : 255, o.pat | 0);
    }
  }
  for (let j = 0; j < n - 1; j++) for (let k = 0; k < cols; k++) { const a = base + j * (cols + 1) + k; M.tri(a, a + cols + 1, a + 1); M.tri(a + 1, a + cols + 1, a + cols + 2); }
}
// hair / cloth clump: a tapered strand with a flattened-diamond section (width wd[k] along side sd[k], thickness × th along nm[k])
function clump(M, pts, sd, nm, wd, th, wf, o) {
  o = o || {}; const n = pts.length, base = M.P.length / 3;
  for (let k = 0; k < n; k++) {
    const p = pts[k], s = sd[k], m = nm[k], w = wd[k], t = w * th, ww = wf(k / (n - 1)), cl = o.cl ? o.cl(k / (n - 1)) : 0;
    if (k === n - 1) { M.vx(p[0], p[1], p[2], m[0] * .4 + (p[0] - pts[k - 1][0]) * 4, m[1] * .4 + (p[1] - pts[k - 1][1]) * 4, m[2] * .4 + (p[2] - pts[k - 1][2]) * 4, ww, o.slot, .5, 1, cl, o.fl | 0, 255, 0); break; }
    const D = [[s[0] * w, s[1] * w, s[2] * w, s[0] * .8 + m[0] * .6, s[1] * .8 + m[1] * .6, s[2] * .8 + m[2] * .6], [m[0] * t, m[1] * t, m[2] * t, m[0], m[1], m[2]],
      [-s[0] * w, -s[1] * w, -s[2] * w, -s[0] * .8 + m[0] * .6, -s[1] * .8 + m[1] * .6, -s[2] * .8 + m[2] * .6], [-m[0] * t, -m[1] * t, -m[2] * t, -m[0], -m[1], -m[2]]];
    for (let e = 0; e < 4; e++) M.vx(p[0] + D[e][0], p[1] + D[e][1], p[2] + D[e][2], D[e][3], D[e][4], D[e][5], ww, o.slot, e / 4, k / (n - 1), cl, o.fl | 0, 255, 0);
  }
  for (let k = 0; k < n - 2; k++) for (let e = 0; e < 4; e++) { const a = base + k * 4 + e, b = base + k * 4 + (e + 1) % 4; M.tri(a, a + 4, b); M.tri(b, a + 4, b + 4); }
  const tip = base + (n - 1) * 4; for (let e = 0; e < 4; e++) M.tri(base + (n - 2) * 4 + e, tip, base + (n - 2) * 4 + (e + 1) % 4);
  if (o.cap !== false) { M.tri(base, base + 1, base + 2); M.tri(base, base + 2, base + 3); }
}
const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  norm: a => { const l = hyp(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
};
// Catmull-Rom resample of a polyline to n points
function spline(P, n) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const f = k / (n - 1) * (P.length - 1), i = Math.min(P.length - 2, Math.floor(f)), t = f - i;
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)], t2 = t * t, t3 = t2 * t;
    out.push([0, 1, 2].map(c => .5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
  }
  return out;
}

// ====================================================================================================
// 3. builders (bind space: metres, +Y up, +Z forward, +X = the figure's left, origin at the feet)
// ====================================================================================================
const LQ = [
  { tor: 12, torN: 12, hd: [12, 10], cl: 3, bang: 7, back: 10, sk: [6, 20], ou: [6, 22], slv: [7, 10], arm: 7, hand: 1, rib: 5, fold: 9, small: 1 },
  { tor: 6, torN: 8, hd: [8, 6], cl: 1, bang: 3, back: 4, sk: [3, 10], ou: [3, 10], slv: [4, 6], arm: 5, hand: 1, rib: 2, fold: 5, small: 0 },
  { tor: 4, torN: 6, hd: [6, 4], cl: 1, bang: 2, back: 3, sk: [2, 7], ou: [2, 7], slv: [3, 5], arm: 0, hand: 0, rib: 0, fold: 0, small: 0, far: 1 }
];
const _t3 = [0, 0, 0];
const supE = e => q => Math.pow(Math.pow(Math.abs(Math.sin(q)), e) + Math.pow(Math.abs(Math.cos(q)), e), -1 / e);
// skin weights of the torso by height (+ shoulders follow the upper arms a little)
function wTorso(S, x, y) {
  if (y < S.yPel) return [0, 1, 1];
  if (y < S.ySp) return [0, 1, 1 - sst(S.yPel, S.ySp, y)];
  if (y < S.yCh) return [1, 2, 1 - sst(S.ySp, S.yCh, y)];
  if (y < S.yNk - .015) { const ax = Math.abs(x), k = .45 * sst(S.b.sw * .55, S.b.sw, ax) * sst(S.yCh + .02, S.ySh, y); return k > .01 ? [2, x > 0 ? 5 : 8, 1 - k] : [2, 2, 1]; }
  return [2, 3, 1 - sst(S.yNk - .015, S.yNk + .03, y)];
}
function bTorso(M, S, d, Q) {
  const R = d.robe || {}, ys = [], n = Q.tor, b = S.b, y0 = R.cut === 'tunic' || R.cut === 'jacket' ? S.yHip - .08 : S.yHip - .03;
  const keys = [y0, S.yHip, S.yWaist - .03, S.yWaist + .04, S.yCh - .06, S.yCh, S.yCh + .07, S.ySh - .045, S.ySh, S.ySh + .016, S.ySh + .028, S.yNk + .005];
  if (n >= keys.length) ys.push(...keys); else if (n >= 6) ys.push(y0, S.yWaist, S.yCh, S.ySh - .03, S.ySh + .02, S.yNk + .005); else ys.push(y0, S.yWaist, S.ySh - .01, S.yNk + .005);
  const se = supE(2.5), tp = [0, 0, 0], fem = b.fem, bust = b.bust || 0, belly = b.belly || 0;
  const rings = ys.map(y => {
    torsoAt(S, y, tp); const rx = tp[0], rf = tp[1], rb = tp[2];
    const bk = fem ? Math.exp(-Math.pow((y - (S.yCh + .02)) / .05, 2)) : 0, bl = belly ? Math.exp(-Math.pow((y - S.yWaist) / .12, 2)) : 0;
    return { c: [0, y, 0], rx, rzf: rf, rzb: rb, off: se, wq: (q, p) => wTorso(S, p[0], y), hem: 255,
      dz: (bk || bl) ? q => { const c = Math.cos(q); if (c <= 0) return 0; const x = Math.sin(q) * rx; return bust * bk * (Math.exp(-Math.pow((x - .062) / .042, 2)) + Math.exp(-Math.pow((x + .062) / .042, 2))) * c + belly * bl * c * c; } : null };
  });
  const slot = R.torsoSlot === undefined ? SL.outer : R.torsoSlot, pat = R.collar === false ? (R.torsoPat || 0) : (R.torsoPat || PT.collar);
  loft(M, rings, Q.torN, { slot, pat, uv: (q, j, p, c) => c ? p[1] : p[0] });
  // neck (skin) and a standing collar band at its base
  const nr = b.neckR;
  // neck: skin with the anime under-jaw shadow (pattern 10 shades it in the FS by the ring coordinate)
  loft(M, [{ c: [0, S.yNk - .04, -.012], rx: nr * 1.05, rz: nr, w: [2, 3, .5] }, { c: [0, S.yNk + .02, -.012], rx: nr, rz: nr * .95, w: [3, 3, 1] }, { c: [0, S.yChin + .02, -.02], rx: nr * .92, rz: nr * .9, w: [4, 3, .55] }].filter((r, i) => !Q.far || i !== 1), Q.far ? 5 : Math.max(6, Q.torN - 4), { slot: SL.skin, pat: PT.neck });
  if (!Q.far && R.collar !== false && R.cut !== 'none') {     // standing collar band, high enough to hide most of the neck (fix F01)
    const cr = (y, s) => ({ c: [0, y, -.012], rx: nr * s, rzf: nr * s * .92, rzb: nr * s * .98, w: [2, 3, .7], hem: 0 });
    loft(M, [cr(S.yNk - .035, 1.8), cr(S.yNk + .016, 1.6), cr(S.yNk + .05, 1.42)], Q.small ? Q.torN : 6, { slot: SL.trim, th0: .55, th1: TAU - .55 });
  }
}
// ---- head: sculpted anime cranium + V jaw; face decal by planar projection (aU), front verts only
function headShape(S, d) {
  const hh = S.hh, b = S.b, jw = (d.jaw || b.jaw || 1);
  return { cx: 0, cy: S.yEye, cz: .004, RX: .45 * hh * (b.round ? 1.04 : 1) * Math.sqrt(jw), RY: .5 * hh, RZ: .48 * hh, jw, cw: .82 * hh };
}
function headPt(HS, yn, q, off, out) {
  const cr = Math.sqrt(Math.max(0, 1 - yn * yn)); let rx = HS.RX, rzf = HS.RZ, rzb = HS.RZ * 1.04, zc = 0;
  if (yn < 0) { const t = -yn; rx *= 1 - (.5 / Math.pow(HS.jw, .7)) * Math.pow(t, 1.55); zc = HS.RZ * .5 * Math.pow(t, 1.5); rzf *= 1 - .42 * Math.pow(t, 1.3); rzb *= 1 - .62 * Math.pow(t, 1.1); }
  else { rx *= 1 + .03 * yn; rzb *= 1 + .05 * yn; }
  const c = Math.cos(q), s = Math.sin(q);
  if (c > 0) { const fl = sst(.25, 1, c) * (1 - sst(.45, .95, yn)) * .07; rzf *= 1 - fl; rx *= 1 + .035 * Math.exp(-Math.pow((yn + .28) / .22, 2)) * c; }
  const k = 1 + off / HS.RY;
  out[0] = HS.cx + rx * cr * s * k; out[1] = HS.cy + HS.RY * yn * (yn < 0 ? .88 : 1) * (1 + off / HS.RY * .9); out[2] = HS.cz + (zc + (c >= 0 ? rzf : rzb) * cr * c) * k;
  return out;
}
function bHead(M, S, d, Q) {
  const HS = S.HS, nj = Q.hd[1], ni = Q.hd[0], A = { w: [4, 4, 1], u: 0, v: 0, fl: 0, hem: 255 };
  surf(M, nj, ni, true, (j, i, o) => headPt(HS, Math.sin(PI / 2 - PI * j / nj), i / ni * TAU, 0, o), (j, i, p) => {
    const q = i / ni * TAU, c = Math.cos(q); let u = .5 + p[0] / HS.cw, v = .5 + (p[1] - HS.cy) / HS.cw;
    if (c < 0) u = u < .5 ? u - 5 : u + 5;
    A.u = u; A.v = v; A.fl = FL.FACE; A.w = p[1] < S.yChin + .03 && c < .2 ? [4, 3, .75] : W1(4); return A;
  }, (j, i, p) => [p[0] - HS.cx, p[1] - HS.cy, p[2] - HS.cz], { slot: SL.skin });
  if (Q.small) for (const s of [1, -1]) blob(M, [s * HS.RX * .95, HS.cy - .06 * S.hh, -.01], .012 * S.kh, .028 * S.kh, .02 * S.kh, 6, 4, W1(4), { slot: SL.skin });
}
// hair shell (volume over the cranium)
function shellPt(S, yn, q, off, out) {
  const HS = S.HS, cr = Math.sqrt(Math.max(0, 1 - yn * yn)), c = Math.cos(q), s = Math.sin(q), back = c < 0 ? 1 + .08 * (-c) * (yn > -.3 ? 1 : .6) : 1;
  const rx = HS.RX * 1.11 + off, ry = HS.RY * 1.03 + off, rz = HS.RZ * (c >= 0 ? 1.07 : 1.1 * back) + off;
  out[0] = rx * cr * s; out[1] = HS.cy + .055 * S.hh + ry * yn; out[2] = HS.cz - .02 * S.hh + rz * cr * c;
  return out;
}
const sp = (S, yn, q, off) => shellPt(S, yn, q, off || 0, [0, 0, 0]);
const hp = (S, yn, q, off) => headPt(S.HS, yn, q, off || 0, [0, 0, 0]);
function clumpOn(M, S, ctrl, w0, nseg, wf, o) {
  const P = spline(ctrl, nseg + 1), n = P.length, sd = [], nm = [], wd = [];
  const HS = S.HS, cen = [0, HS.cy, HS.cz];
  for (let k = 0; k < n; k++) {
    const a = P[Math.max(0, k - 1)], b = P[Math.min(n - 1, k + 1)], t = v3.norm(v3.sub(b, a));
    let m = o && o.nrm ? o.nrm(P[k], k / (n - 1)) : v3.norm(v3.sub(P[k], [cen[0], Math.min(P[k][1], cen[1]), cen[2]]));
    let s = v3.norm(v3.cross(t, m)); m = v3.norm(v3.cross(s, t));
    sd.push(s); nm.push(m); const tt = k / (n - 1); wd.push(w0 * (o && o.prof ? o.prof(tt) : (1 - tt * tt * .85) * (tt < .15 ? .75 + tt * 1.6 : 1)));
  }
  clump(M, P, sd, nm, wd, (o && o.th) || .3, wf, Object.assign({ slot: SL.hair }, o || {}));
}
function bHair(M, S, d, Q) {
  const hr = d.hair || {}, st = hr.style || 'topknot', k = S.kh, HS = S.HS, H4 = W1(4);
  if (st === 'bald' || st === 'veiled') return;
  // cap
  const edge = q => { const a = q > PI ? TAU - q : q; return a < .72 ? .42 : a < 1.55 ? lerp(.42, st === 'short' ? .05 : -.22, sst(.72, 1.55, a)) : lerp(st === 'short' ? .05 : -.22, st === 'short' ? -.45 : -.66, sst(1.55, 2.4, a)); };
  const cni = Q.hd[0] + (Q.far ? 0 : 2), cnj = Math.max(3, Q.hd[1] - 3);
  surf(M, cnj, cni, true, (j, i, o) => { const q = i / cni * TAU, e = edge(q), a = PI / 2 - (PI / 2 - Math.asin(e)) * j / cnj; shellPt(S, Math.sin(a), q, 0, o); },
    () => ({ w: H4, hem: 255 }), (j, i, p) => [p[0], p[1] - HS.cy, p[2] - HS.cz], { slot: SL.hair });
  const cs = Q.cl;
  // bangs (fanned from the parting, tips at brow height) — skipped at the far LOD
  if (Q.bang) {
    const nb = Q.bang, part = hr.part || 0;
    for (let i = 0; i < nb; i++) {
      const f = nb === 1 ? 0 : (i / (nb - 1)) * 2 - 1, qk = f * .82 + part, jit = (hs('bg' + (hr.style || ''), i) - .5) * .12, tipY = .2 + .1 * Math.cos(f * 2.2) * (hr.bangLen || 1) - (Math.abs(f) > .8 ? .08 : 0) + jit;
      const ctrl = [sp(S, .97, qk * .3, .004), sp(S, .74, qk * .78, .006), sp(S, .45, qk * .98, .004), hp(S, tipY + .1, qk * 1.04, .016), hp(S, tipY, qk * 1.08 + f * .04 + jit * .3, .012)];
      clumpOn(M, S, ctrl, (.032 + .006 * Math.cos(f * 3)) * k * (st === 'short' ? 1.1 : 1) * (Q.far ? 1.5 : 1), cs + 1, () => H4, { th: .32, prof: tt => (1 - Math.pow(tt, 1.6) * .92) * (tt < .15 ? .8 + tt * 1.3 : 1) });
    }
  }
  // side locks framing the face
  const longF = st === 'long' || st === 'halfUp' || st === 'ponyHigh' || st === 'ponyLow' || st === 'twinLoops';
  if (cs >= 1 && st !== 'short') for (const s of [1, -1]) {
    const q = s > 0 ? 1.08 : TAU - 1.08, end = longF ? S.yNk - .04 * k : S.yChin + .02;
    const ctrl = [sp(S, .62, q * (s > 0 ? .9 : 1) + (s > 0 ? 0 : TAU * .1 - .628), .004), sp(S, .1, s > 0 ? 1.2 : TAU - 1.2, .006), [s * HS.RX * 1.08, S.yChin + .045, HS.cz + .02 * k], [s * HS.RX * 1.04, end, HS.cz + .005]];
    ctrl[0] = sp(S, .62, s > 0 ? .98 : TAU - .98, .004);
    clumpOn(M, S, ctrl, .03 * k, Q.far ? 1 : cs + 2, t => t < .6 ? H4 : [4, 2, 1 - (t - .6) * 1.2], { th: .34, cl: t => t * .5 });
  }
  const backY = y => { const tp = torsoAt(S, y, _t3); return -(tp[2] + .035); };
  // long back hair (long / halfUp / ponyLow)
  if (st === 'long' || st === 'halfUp' || st === 'ponyLow') {
    const n = Q.back, end = hr.end !== undefined ? hr.end : S.yPel + .02;
    for (let i = 0; i < n; i++) {
      const f = n === 1 ? 0 : i / (n - 1) * 2 - 1, q = PI + f * 1.3 + (hs('hq', i) - .5) * .12, x0 = Math.sin(q) * HS.RX * 1.1;
      const yn = S.yNk - .05, ym = lerp(S.ySh, end, .35), ye = end - .07 * Math.abs(f) + (hs('he', i) - .35) * .12;
      const spread = 1 + .55 * Math.abs(f);
      const ctrl = [sp(S, .5, q, 0), sp(S, -.25, q, .004), sp(S, -.62, q, .012), [x0 * 1.1 * spread, yn, Math.min(backY(yn), sp(S, -.62, q, .012)[2])], [x0 * 1.25 * spread, ym, backY(ym) - .01], [x0 * 1.3 * spread, ye, backY(ye) - .015]];
      if (st === 'ponyLow') { ctrl.splice(3, 0); }
      clumpOn(M, S, ctrl, (.05 - .012 * Math.abs(f)) * k * (n > 6 ? .86 : n < 4 ? 1.35 : 1), cs + 3, t => t < .35 ? H4 : t < .62 ? [17, 4, sst(.35, .6, t)] : [18, 17, sst(.62, .95, t) * (.75 + .25 * hs('hw', i))],
        { th: .3, cl: t => sst(.3, 1, t), nrm: (p, t) => t < .4 ? v3.norm(v3.sub(p, [0, HS.cy, HS.cz])) : [p[0] * 2, 0, -1], prof: tt => (1 - Math.pow(tt, 1.8) * .9) * (tt < .12 ? .8 + tt * 1.6 : 1) });
    }
  }
  // high ponytail
  if (st === 'ponyHigh') {
    const tie = sp(S, .52, PI, .01), n = Math.max(2, Q.back >> 1), end = hr.end !== undefined ? hr.end : S.yCh - .02;
    if (!Q.far) tube(M, [v3.add(tie, [0, .022 * k, .028 * k]), v3.add(tie, [0, -.012 * k, -.018 * k])], [.024 * k, .024 * k], Q.small ? 8 : 5, H4, { slot: hr.tie === 'gold' ? SL.gold : SL.accent });
    for (let i = 0; i < n; i++) {
      const f = n === 1 ? 0 : i / (n - 1) * 2 - 1, x = f * .03 * k, yb = S.ySh + .02;
      const ctrl = [v3.add(tie, [x * .3, 0, -.01]), v3.add(tie, [x, .03 * k, -.07 * k]), [x * 1.5, S.yNk + .02, backY(S.yNk + .02) - .07 * k], [x * 2, yb, backY(yb) - .035], [x * 2.2, end, backY(end) - .02]];
      clumpOn(M, S, ctrl, .042 * k, cs + 3, t => t < .25 ? H4 : t < .55 ? [17, 4, sst(.25, .5, t)] : [18, 17, sst(.55, .9, t)], { th: .45, cl: t => sst(.15, 1, t), nrm: (p, t) => t < .3 ? [0, 1, -.3] : [p[0] * 3, 0, -1] });
    }
  }
  // buns / knots
  if (st === 'topknot' || st === 'looseKnot' || (st === 'halfUp' && !Q.far) || st === 'short') {
    const big = st === 'halfUp' ? 1.25 : st === 'short' ? .7 : 1, c = st === 'halfUp' ? sp(S, .8, PI, .02 * k) : sp(S, .995, 0, .012 * k);
    if (st === 'halfUp') c[1] += .01;
    blob(M, c, .045 * k * big, .04 * k * big, .044 * k * big, Math.max(5, Q.hd[0] - 4), Math.max(3, Q.hd[1] - 6), H4, { slot: SL.hair });
    if (st === 'halfUp' && Q.small) blob(M, v3.add(c, [-.05 * k, -.012, .015]), .03 * k, .026 * k, .028 * k, 8, 4, H4, { slot: SL.hair });
  }
  if (st === 'twinLoops') for (const s of [1, -1]) {
    const c = sp(S, .82, s > 0 ? .9 : TAU - .9, .02), pts = [], nl = Q.far ? 5 : Q.small ? 16 : 9; for (let a = 0; a <= nl; a++) { const t = a / nl * TAU; pts.push([c[0] + s * Math.cos(t) * .045 * k, c[1] + .04 * k + Math.sin(t) * .045 * k, c[2] - .01 - .006 * Math.sin(t * 2)]); }
    tube(M, pts, pts.map((p, a) => .016 * k * (1 + .12 * Math.cos(a / nl * TAU * 2))), Q.small ? 8 : Q.far ? 3 : 5, H4, { slot: SL.hair });
  }
  // shaggy strays (looseKnot: shoulder length) / boy spikes
  if ((st === 'looseKnot' || st === 'short') && cs) {
    const n = st === 'short' ? (Q.small ? 9 : Q.far ? 3 : 5) : (Q.small ? 6 : Q.far ? 2 : 4);
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1), q = st === 'short' ? .9 + f * (TAU - 1.8) : PI + (f * 2 - 1) * 1.6, yn = st === 'short' ? .3 - .25 * Math.abs(Math.cos(q)) : -.1;
      const r0 = sp(S, yn + .25, q, 0), r1 = sp(S, yn, q, .012);
      const ctrl = st === 'short' ? [r0, r1, v3.add(sp(S, yn - .35, q, .035), [0, .0, 0])]
        : [r0, r1, sp(S, -.6, q, .03), [Math.sin(q) * (S.HS.RX * 1.3 + .02), S.yNk - .02 - .03 * hs('lk', i), Math.cos(q) * S.HS.RZ * 1.2 - .03]];
      clumpOn(M, S, ctrl, (st === 'short' ? .04 : .045) * k, cs + 1, t => st === 'short' ? H4 : t < .5 ? H4 : [4, 2, 1 - (t - .5)], { th: .3 });
    }
  }
  if (hr.beard && cs) {        // long white beard + moustache (elder) / short full beard (趙大)
    const HS2 = S.HS, cz = HS2.cz, len = hr.beard === 'long' ? .3 * k : .07 * k;
    for (let i = 0; i < (Q.small ? 5 : 3); i++) {
      const f = (Q.small ? i / 4 : i / 2) * 2 - 1, r = hp(S, -.82, f * .5, .006);
      clumpOn(M, S, [r, v3.add(r, [f * .012, -.03 * k, .03 * k]), v3.add(r, [f * .02, -len * .55, .035 * k]), v3.add(r, [f * .01, -len, .02 * k])], .03 * k, cs + 1,
        t => t < .3 ? H4 : [4, 2, 1 - (t - .3) * .9], { th: .35, cl: t => t * .7, nrm: () => [0, 0, 1] });
    }
    if (Q.small) for (const s of [1, -1]) { const r = hp(S, -.5, s * .18, .008); clumpOn(M, S, [r, v3.add(r, [s * .025 * k, -.006, .006]), v3.add(r, [s * .05 * k, -.045 * k, .0])], .012 * k, 2, () => H4, { th: .4 }); }
  }
}
// ---- robes: closed inner skirt / open outer robe / short tunic, measured around the body (hfGenerate method) ----
function bSkirt(M, S, d, Q, o) {
  const nj = Math.max(1, o.nj || Q.sk[0]), ni = o.ni || Q.sk[1], b = S.b, k = S.k, yTop = o.yTop, yHem = o.yHem, back = o.back || 0;
  const open = o.open || 0, amp = Q.fold ? (o.amp === undefined ? .02 : o.amp) : 0, nl = o.lobes || Q.fold || 0, ease = o.ease || .025, rHem = o.rHem;
  const yH = q => yHem - back * Math.max(0, -Math.cos(q)) * (Math.cos(q) < 0 ? 1 : 0);
  const op = t => open ? lerp(.07, open, Math.pow(t, .8)) : 0;
  const qa = (j, i) => { const t = j / nj; if (!open) return i / ni * TAU; const a = op(t); return lerp(a, TAU - a, i / ni); };
  const tp = [0, 0, 0], yHipM = Math.min(S.yHip, yTop - .02), A = { w: null, cl: 0, hem: 255, u: 0, v: 0 };
  const rad = (y, q) => {
    let rx, rf, rb;
    if (y >= yHipM) { torsoAt(S, y, tp); rx = tp[0] + ease; rf = tp[1] + ease; rb = tp[2] + ease; }
    else { const t = Math.pow(clamp((yHipM - y) / Math.max(.1, yHipM - yHem), 0, 1.2), 1.15); torsoAt(S, yHipM, tp); const r0 = tp[0] + ease; rx = lerp(r0, rHem, t); rf = lerp(tp[1] + ease, rHem * .8, t); rb = lerp(tp[2] + ease, rHem * .86, t); }
    return [rx, rf, rb];
  };
  surf(M, nj, ni, !open, (j, i, out) => {
    const t = j / nj, q = qa(j, i), y = lerp(yTop, yH(q), t), r = rad(y, q), s = Math.sin(q), c = Math.cos(q);
    const fold = nl ? amp * Math.pow(t, 1.2) * (Math.sin(nl * q) + .32 * Math.sin(2 * nl * q + 1.3)) * (o.pleat ? 1.6 : 1) : 0;
    const e = Math.pow(Math.pow(Math.abs(s), 2.2) + Math.pow(Math.abs(c), 2.2), -1 / 2.2);
    out[0] = s * (r[0] * e + fold); out[1] = y; out[2] = c * ((c >= 0 ? r[1] : r[2]) * e + fold) + (o.dz || 0);
  }, (j, i, p) => {
    const t = j / nj, q = qa(j, i), y = p[1], s = Math.sin(q), c = Math.cos(q), th = s >= 0 ? 11 : 14;
    // fix F05 (hfGenerate method): the front / side hem follows the legs — thighs above the knee, shins below — so a long skirt
    // drapes over raised knees (sit, kneel, bench) and down to the feet instead of sweeping forward as a rigid plank;
    // front-centre verts average both legs (no tear between the legs when walking), the back hangs from skirtB
    if (y > S.yHip - .02) A.w = [0, 0, 1];
    else {
      const lt = clamp((S.yHip - y) / Math.max(.1, S.yHip - yHem), 0, 1), lw = o.legW || 1, as = Math.abs(s);
      const seg = y < S.yKnee + .04 ? 1 : 0, nb = th + seg, fb = (s >= 0 ? 14 : 11) + seg;
      if (c >= .35) A.w = [nb, fb, .5 + .5 * Math.min(1, as / .6)];
      else { const fr = sst(-.25, .35, c), wt = Math.max(fr * lw, .22 * as * lt); A.w = [nb, 20, wt]; }
    }
    A.cl = t * t * (o.cloth === undefined ? 1 : o.cloth);
    let hem = (y - yH(q)) * 100; if (open) hem = Math.min(hem, Math.min(q - op(t), TAU - op(t) - q) * rad(y, q)[0] * 100);
    A.hem = hem; A.u = q * (rad(y, q)[0] + .02); A.v = y; return A;
  }, (j, i, p) => [p[0], 0, p[2]], { slot: o.slot, pat: o.pat || 0, fl: o.fl || 0, skip: o.skip });
}
// trousers / bare legs (short cuts only) + shoes (every figure)
function bLegs(M, S, d, Q, show) {
  const R = d.robe || {}, k = S.k, J = S.J, n = Math.max(4, Q.arm || 5);
  for (const s of [1, -1]) {
    const t = s > 0 ? 11 : 14, h = [J[t * 3], J[t * 3 + 1], J[t * 3 + 2]], kn = [J[t * 3 + 3], J[t * 3 + 4], J[t * 3 + 5]], an = [J[t * 3 + 6], J[t * 3 + 7], J[t * 3 + 8]];
    if (show && R.legs === 'shin') {
      const lr = S.b.legR * (R.shinR || 1.45);
      loft(M, [{ c: v3.add(kn, [0, .06, 0]), rx: lr * 1.05, rz: lr * 1.05, w: [t, t + 1, .5] }, { c: v3.lerp(kn, an, .35), rx: lr * .95, rz: lr * .95, w: W1(t + 1), pat: R.wraps ? PT.wrap : 0 }, { c: v3.add(an, [0, .03, 0]), rx: lr * .72, rz: lr * .76, w: W1(t + 1), pat: R.wraps ? PT.wrap : 0 }], Q.small ? 8 : 5, { slot: R.legSlot === undefined ? SL.dark : R.legSlot, uv: (q, j, p, c) => c ? p[1] : q });
    } else if (show && Q.arm !== 0) {
      const lr = S.b.legR * (R.baggy || 1.15);
      const rings = [{ c: v3.add(h, [0, .04, 0]), rx: lr * 1.2, rz: lr * 1.15, w: [t, 0, .8] }, { c: v3.lerp(h, kn, .45), rx: lr * 1.05, rz: lr, w: W1(t) }, { c: kn, rx: lr * .9, rz: lr * .9, w: [t, t + 1, .5] },
        { c: v3.lerp(kn, an, .4), rx: lr * (R.wraps ? .78 : .88), rz: lr * (R.wraps ? .8 : .88), w: W1(t + 1), pat: R.wraps ? PT.wrap : 0 }, { c: v3.add(an, [0, .03, 0]), rx: lr * (R.wraps ? .62 : .75), rz: lr * (R.wraps ? .66 : .78), w: W1(t + 1), pat: R.wraps ? PT.wrap : 0 }];
      loft(M, rings, n, { slot: R.legSlot === undefined ? SL.dark : R.legSlot, uv: (q, j, p, c) => c ? p[1] : q });
    } else if (show && R.wraps) {
      loft(M, [{ c: v3.lerp(kn, an, .3), rx: S.b.legR * .8, rz: S.b.legR * .82, w: W1(t + 1) }, { c: v3.add(an, [0, .03, 0]), rx: S.b.legR * .62, rz: S.b.legR * .66, w: W1(t + 1) }], 4, { slot: SL.dark });
    } else if (!show && !Q.far) {
      // fig R2-01: trouser shins under long robes — hidden while standing, they join a striding / lunging foot to the body (no lone shoe or peg)
      const lr = S.b.legR;
      loft(M, [{ c: v3.lerp(kn, an, .15), rx: lr * .95, rz: lr * .95, w: W1(t + 1) }, { c: v3.lerp(kn, an, .62), rx: lr * .84, rz: lr * .86, w: W1(t + 1) }, { c: v3.add(an, [0, .035, 0]), rx: lr * .74, rz: lr * .78, w: W1(t + 1) }], Q.small ? 6 : 4,
        { slot: R.trouserSlot === undefined ? SL.inner : R.trouserSlot });
    }
    // shoe: heel → toe, weighted to the foot (sandals: wood slot)
    const ft = t + 2, fz = an[2], fy = 0, len = .2 * k * (S.b.big ? 1.15 : 1);
    const shoe = [{ c: [an[0], .05 * k, fz - .045 * k], rx: .034 * k, rz: .028 * k, w: [ft, t + 1, .7] }, { c: [an[0], .045 * k, fz + .02 * k], rx: .038 * k, rz: .04 * k, w: W1(ft) }, { c: [an[0] + s * .002, .032 * k, fz + len * .6], rx: .036 * k, rz: .03 * k, w: W1(ft) },
      { c: [an[0] + s * .003, .024 * k, fz + len * .78], rx: .03 * k, rz: .022 * k, w: W1(ft) }, { c: [an[0] + s * .003, .02 * k, fz + len * .87], rx: .018 * k, rz: .014 * k, w: W1(ft) }];
    if (Q.arm === 0) shoe.splice(1, 2); else if (!Q.small) shoe.splice(3, 1);
    loft(M, shoe.map(r => (r.t = [0, 0, 1], r.s = [1, 0, 0], r.f = [0, 1, 0], r)), Q.small ? 8 : Q.arm ? 6 : 4, { slot: R.shoeSlot === undefined ? SL.wood : R.shoeSlot, fl: FL.NOOUT });
  }
}
// sleeves (wide 廣袖 with a hanging lobe / narrow + bracer / rolled), forearm skin, mitt hands
function bArms(M, S, d, Q) {
  const R = d.robe || {}, k = S.k, J = S.J, kind = R.sleeve || 'wide', L = S.ua + S.fa, b = S.b;
  for (const s of [1, -1]) {
    const u = s > 0 ? 5 : 8, sh = [J[u * 3], J[u * 3 + 1], J[u * 3 + 2]], dir = S.armDir[s > 0 ? 0 : 1], sb = s > 0 ? 21 : 22;
    const at = t => v3.add(sh, v3.mul(dir, L * t)), uT = S.ua / L;
    const wArm = t => t < .12 ? [2, u, 1 - sst(0, .12, t) * .9] : t < uT - .06 ? W1(u) : t < uT + .06 ? [u, u + 1, 1 - sst(uT - .06, uT + .06, t)] : t < .97 ? W1(u + 1) : [u + 1, u + 2, .6];
    const ar = b.armR, fore = b.fore || 1;
    // fix F01: rounded shoulder cap — two shrinking rings above the shoulder joint close the sleeve top into a dome
    const dome = Q.far ? [] : Q.small ? [[-.085, .38], [-.045, .8]] : [[-.06, .62]];
    if (kind === 'wide') {
      const cuff = (R.cuff || .16) * k, lob = (R.lobe === undefined ? .2 : R.lobe) * k, cap = ar + .028;
      const lobe = q => lob * Math.min(1, 1.3 * Math.pow((1 - Math.cos(q)) / 2, .9));      // rounded, flat-bottomed cuff lobe (fix F14: no sharp V points)
      const ts = Q.slv[0] >= 7 ? [0, .14, .3, uT, .62, .8, .93, 1] : Q.slv[0] >= 4 ? [0, uT, .78, 1] : [0, uT, 1];
      // 廣袖 as a hanging panel (STEP 2): snug on the top / front side of the forearm, the extra cloth on the underside (bind back,
      // −Z: the side that faces the ground when the arm is raised) weighted to the sleeve bone, which hangs toward the ground —
      // no rigid trumpet opening at the wrist in guard / cast / bow poses
      const ue = t => Math.pow(sst(uT, 1, t), .85), bk = q => Math.pow((1 - Math.cos(q)) / 2, 1.3);
      const rxT = t => t <= uT ? lerp(cap + .008, cap, t / uT) : lerp(cap, Math.max(ar + .032, cuff * .44), ue(t));
      const rfT = t => t <= uT ? lerp(cap + .008, cap, t / uT) : lerp(cap, ar * fore + .034, ue(t));
      const rbT = t => t <= uT ? lerp(cap + .008, cap, t / uT) * 1.05 : lerp(cap * 1.05, cuff * 1.4, ue(t));
      const wS = (t, q) => { if (t <= uT + .02) return wArm(t); const w = sst(uT, uT + .22, t) * Math.min(1, bk(q) * 1.6); return w < .01 ? wArm(t) : [u + 1, sb, 1 - w]; };
      const rings = dome.map(([t, m]) => ({ c: at(t), rx: rxT(0) * m, rzf: rfT(0) * m, rzb: rbT(0) * m, w: [2, u, 1], hem: 255 }))
        .concat(ts.map(t => ({ c: at(t), rx: rxT(t), rzf: rfT(t), rzb: rbT(t), wq: q => wS(t, q), cl: sst(uT, 1, t) * .5, hemq: q => (L * (1 - t) + lobe(q)) * 100 })));
      const ne = Q.slv[0] >= 7 ? 2 : 1;
      for (let e = 1; e <= ne; e++) rings.push({ c: v3.add(at(1), v3.mul(dir, .012 * e)), rx: rxT(1) * (1 - .05 * e), rzf: rfT(1) * (1 - .04 * e), rzb: rbT(1) * (1 - .04 * e), dyq: q => -lobe(q) * e / ne * .42 * bk(q), dz: q => -lobe(q) * e / ne * .85 * bk(q), wq: q => [u + 1, sb, 1 - Math.min(1, Math.max(.3, bk(q) * 1.6))], clq: q => .5 + .5 * e / ne, hemq: q => lobe(q) * (1 - e / ne) * 100 });
      loft(M, rings, Q.slv[1], { slot: R.sleeveSlot === undefined ? SL.outer : R.sleeveSlot, pat: R.cuffPat === undefined ? PT.hem : R.cuffPat, uv: (q, j, p, c) => c ? p[1] : q * .1 });
      if (Q.arm) loft(M, [.6, .8, .99].map(t => ({ c: at(t), rx: ar * (t > .9 ? .72 : .85) * fore, rz: ar * (t > .9 ? .7 : .82) * fore, w: wArm(t) })), Q.arm, { slot: SL.skin });
    } else {
      const end = kind === 'rolled' ? .66 : 1, ts = Q.arm >= 8 ? [0, .15, uT - .05, uT + .05, .75, end] : [0, uT, end];
      const rings = dome.map(([t, m]) => ({ c: at(t), rx: (ar + .02) * m * (R.armSlim || 1), rz: (ar + .02) * m * (R.armSlim || 1), w: [2, u, 1], hem: 255 }))
        .concat(ts.map(t => ({ c: at(t), rx: (t < .1 ? ar + .02 : ar * (t > uT ? .9 * fore : 1) + .008) * (R.armSlim || 1), rz: (t < .1 ? ar + .02 : ar * (t > uT ? .88 * fore : 1) + .006) * (R.armSlim || 1), w: wArm(t), hem: t === end ? 0 : 255 })));
      loft(M, rings, Q.arm || 5, { slot: R.sleeveSlot === undefined ? SL.outer : R.sleeveSlot, pat: kind === 'rolled' ? PT.hem : 0 });
      if (kind === 'rolled') { if (Q.small) tube(M, [at(end - .03), at(end + .025)], [ar * fore + .02, ar * fore + .018], 8, wArm(end), { slot: R.sleeveSlot === undefined ? SL.outer : R.sleeveSlot });
        if (Q.arm) loft(M, [end - .02, .85, .99].map(t => ({ c: at(t), rx: ar * .85 * fore, rz: ar * .82 * fore, w: wArm(t) })), Q.arm, { slot: SL.skin }); }
      if (R.bracer && Q.arm) loft(M, [.74, .82, .97].map(t => ({ c: at(t), rx: ar * .92 * fore + .014, rz: ar * .9 * fore + .012, w: wArm(t) })), Q.arm, { slot: R.bracer === 'metal' ? SL.silver : SL.wood });
    }
    if (Q.hand) {      // mitt hand: flat palm block + thumb lobe, palms face the thighs in bind
      const w0 = at(1), hd = dir, hk = k * (b.big ? 1.25 : 1) * (b.fem ? .92 : 1);
      const rs = [[0, .016, .019], [.035, .015, .027], [.07, .013, .025], [.095, .009, .017], [.103, .002, .004]].filter((r, i) => Q.small || i !== 1).map(([a, tx, tz]) => ({ c: v3.add(w0, v3.mul(hd, a * hk)), rx: tx * hk, rz: tz * hk, w: a < .01 ? [u + 2, u + 1, .7] : W1(u + 2) }));
      loft(M, rs, Q.small ? 8 : 5, { slot: SL.skin });
      const tb = v3.add(w0, v3.add(v3.mul(hd, .03 * hk), [-s * .012 * hk, 0, .02 * hk]));
      tube(M, [tb, v3.add(tb, v3.add(v3.mul(hd, .035 * hk), [-s * .006 * hk, 0, .014 * hk]))], [.01 * hk, .007 * hk], 5, W1(u + 2), { slot: SL.skin });
    }
  }
}
// sash band + bow knot + two ribbons
function bSash(M, S, d, Q) {
  const R = d.robe || {}; if (!R.sash) return;
  const k = S.k, y0 = S.yWaist - .042 * k * (R.sashW || 1), y1 = S.yWaist + .042 * k * (R.sashW || 1), tp = [0, 0, 0], ex = .018 + (R.layers > 1 ? .01 : 0);
  const ring = y => { torsoAt(S, y, tp); return { c: [0, y, 0], rx: tp[0] + ex, rzf: tp[1] + ex, rzb: tp[2] + ex, w: [0, 1, .6], hem: 255 }; };
  loft(M, [ring(y0), ring((y0 + y1) / 2), ring(y1)], Q.torN, { slot: R.sashSlot === undefined ? SL.sash : R.sashSlot });
  if (!Q.rib || R.sash === 'rope') { if (R.sash === 'rope' && Q.small) { const c = [.03, (y0 + y1) / 2, torsoAt(S, S.yWaist, tp)[1] + ex + .01]; blob(M, c, .022 * k, .02 * k, .015 * k, 6, 4, [0, 1, .6], { slot: SL.sash }); } return; }
  const fz = torsoAt(S, S.yWaist, tp)[1] + ex + .006, kx = R.knotX || .02, cy = (y0 + y1) / 2;
  for (const s of [1, -1]) blob(M, [kx + s * .035 * k, cy + .004, fz + .006], .032 * k, .02 * k, .01 * k, Q.small ? 7 : 5, Q.small ? 4 : 3, [0, 1, .6], { slot: SL.sash });
  blob(M, [kx, cy, fz + .01], .014 * k, .02 * k, .012 * k, Q.small ? 6 : 4, Q.small ? 4 : 2, [0, 1, .6], { slot: SL.sash });
  const len = (R.ribbon || .5) * k, n = Q.rib + 1;
  for (const s of [1, -1]) {
    const pts = []; for (let j = 0; j < n; j++) { const t = j / (n - 1); pts.push([kx + s * (.012 + .03 * t) * k, cy - .01 - len * t, fz + .012 + .03 * t * t]); }
    sheet(M, pts, [1, 0, 0], pts.map((p, j) => (.022 - .004 * j / n) * k), [0, 0, 1], t => t < .2 ? [0, 1, .6] : [19, 0, 1 - .5 * t], { slot: R.sashSlot === undefined ? SL.sash : R.sashSlot, cl: t => t, hem: t => (1 - t) * len * 100 });
  }
}
// 披帛: a gauze ribbon from behind the shoulders, looping through the elbows, hanging to the knees
function bPibo(M, S, d, Q) {
  const R = d.robe || {}; if (!R.pibo || !Q.rib) return;
  const k = S.k, J = S.J, tp = [0, 0, 0], back = torsoAt(S, S.yCh + .08, tp)[2];
  for (const s of [1, -1]) {
    const u = s > 0 ? 5 : 8, el = [J[(u + 1) * 3], J[(u + 1) * 3 + 1], J[(u + 1) * 3 + 2]], sb = s > 0 ? 21 : 22;
    const ctrl = [[s * .02, S.ySh - .06, -back - .03], [s * (S.shX * .8), S.ySh + .0, -back * .7 - .02], [s * (S.shX + .07 * k), S.ySh - .12, -.02], [s * (el[0] + .07 * k), el[1] + .03, -.05 * k],
      [s * (el[0] + .05 * k), el[1] - .09, .08 * k], [s * (el[0] + .1 * k), S.yHip - .12, .06 * k], [s * (el[0] + .13 * k), S.yKnee + .06, .02 * k]];
    const pts = spline(ctrl, Q.rib * 2 + 3), n = pts.length;
    const side = pts.map((p, j) => { const a = pts[Math.max(0, j - 1)], b = pts[Math.min(n - 1, j + 1)], t = v3.norm(v3.sub(b, a)); return v3.norm(v3.cross(t, j < n * .4 ? [0, 1, 0] : [s, 0, 0])); });
    const nrm = pts.map((p, j) => { const a = pts[Math.max(0, j - 1)], b = pts[Math.min(n - 1, j + 1)], t = v3.norm(v3.sub(b, a)); return v3.norm(v3.cross(side[j], t)); });
    sheet(M, pts, side, pts.map((p, j) => .055 * k * (j < 2 ? .7 : 1)), nrm, t => t < .25 ? [2, u, 1 - t * 1.6] : t < .5 ? [u, u + 1, 1 - sst(.25, .5, t)] : [u + 1, 0, 1 - sst(.5, .72, t) * .9],   // tail falls from the forearm toward the hip (not along a raised forearm through the chest)
      { slot: SL.pibo, fl: FL.GAUZE, cl: t => sst(.4, 1, t), cols: 2 });
  }
}
// ---- headwear / ornaments ----
function bHead2(M, S, d, Q) {
  const hr = d.hair || {}, orn = hr.orn || [], k = S.kh, HS = S.HS, H4 = W1(4), st = hr.style || 'topknot';
  const top = sp(S, .995, 0, .012 * k), knot = st === 'halfUp' ? sp(S, .8, PI, .02 * k) : top;
  for (const o of orn) {
    if (o === 'crownGold' || o === 'crownSilver' || o === 'lotus') {
      const sl = o === 'crownSilver' ? SL.silver : SL.gold, c = v3.add(knot, [0, .02 * k, 0]);
      loft(M, [{ c: v3.add(c, [0, -.012 * k, 0]), rx: .036 * k, rz: .05 * k, w: H4 }, { c: v3.add(c, [0, .028 * k, 0]), rx: .03 * k, rz: .046 * k, w: H4 }, { c: v3.add(c, [0, .036 * k, 0]), rx: .012 * k, rz: .03 * k, w: H4 }], Q.small ? 10 : 6, { slot: sl });
      if (o === 'lotus' && Q.small) for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; sheet(M, [v3.add(c, [Math.sin(a) * .03 * k, .0, Math.cos(a) * .03 * k]), v3.add(c, [Math.sin(a) * .05 * k, .045 * k, Math.cos(a) * .05 * k])], [Math.cos(a), 0, -Math.sin(a)], [.018 * k, .006 * k], [Math.sin(a), .3, Math.cos(a)], () => H4, { slot: sl, out: 1 }); }
      if (Q.small) tube(M, [v3.add(c, [-.085 * k, .012 * k, 0]), v3.add(c, [.085 * k, .012 * k, 0])], [.0045 * k, .0045 * k], 4, H4, { slot: hr.pin === 'jade' ? SL.accent : sl });
    } else if (o === 'buyao' && Q.small) {
      const a = v3.add(knot, [-.08 * k, .03 * k, .01]), b = v3.add(knot, [.07 * k, .05 * k, -.02]);
      tube(M, [a, b], [.0035 * k, .003 * k], 4, H4, { slot: SL.silver });
      for (let i = 0; i < 3; i++) { const p = v3.lerp(a, [a[0], a[1], a[2]], 0), t = v3.add(a, [-.004 - i * .012 * k, -.05 * k - i * .018 * k, .005]); tube(M, [v3.add(a, [-i * .01 * k, 0, 0]), t], [.0015 * k, .0015 * k], 3, [4, 17, .5], { slot: SL.silver, fl: FL.NOOUT }); blob(M, t, .007 * k, .009 * k, .007 * k, 5, 3, [4, 17, .5], { slot: SL.accent }); }
    } else if (o === 'flower' && Q.small) {
      const c = v3.add(knot, [.065 * k, .0, .03 * k]); blob(M, c, .01 * k, .01 * k, .01 * k, 5, 3, H4, { slot: SL.gold });
      for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; blob(M, v3.add(c, [Math.cos(a) * .016 * k, Math.sin(a) * .016 * k, .004]), .013 * k, .013 * k, .006 * k, 5, 2, H4, { slot: SL.accent }); }
    } else if (o === 'headband') {
      const ring = [], nr = Q.small ? 14 : 8; for (let i = 0; i <= nr; i++) { const q = i / nr * TAU; ring.push(shellPt(S, .42 - .1 * Math.max(0, -Math.cos(q)), q, .004, [0, 0, 0])); }
      tube(M, ring, ring.map(() => .009 * k), Q.small ? 5 : 3, H4, { slot: SL.sash, flat: 1 });
      if (Q.rib) for (const s of [1, -1]) { const r = shellPt(S, .45, PI + s * .12, .01, [0, 0, 0]); sheet(M, [r, v3.add(r, [s * .03 * k, -.08 * k, -.04 * k]), v3.add(r, [s * .05 * k, -.18 * k, -.05 * k])], [1, 0, 0], [.012 * k, .011 * k, .009 * k], [0, .2, -1], t => t < .3 ? H4 : [4, 17, .4], { slot: SL.sash, cl: t => t }); }
    } else if (o === 'hoop' && !Q.far) {
      const ring = [], nr = Q.small ? 16 : 8; for (let i = 0; i <= nr; i++) { const q = i / nr * TAU; ring.push(shellPt(S, .38 - .08 * Math.max(0, -Math.cos(q)), q, .01, [0, 0, 0])); }
      tube(M, ring, ring.map(() => .012 * k), Q.small ? 4 : 3, H4, { slot: SL.steel });
    } else if (o === 'ribbonLong' && Q.rib) {
      const r = v3.add(knot, [0, -.005, -.04 * k]), pts = spline([r, v3.add(r, [.02, -.06 * k, -.04 * k]), [.04 * k, S.ySh, -.17 * k], [.05 * k, S.yCh - .1, -.17 * k], [.06 * k, S.yWaist - .14, -.15 * k]], Q.small ? 8 : 6);
      sheet(M, pts, [1, 0, 0], pts.map(() => .014 * k), [0, .2, -1], t => t < .25 ? H4 : t < .55 ? [17, 4, .6] : [18, 17, .5], { slot: SL.under, cl: t => t });
    } else if (o === 'hood') {      // hood down at the nape: a thick cowl
      const tp = [0, 0, 0], y0 = S.yNk - .02, r0 = torsoAt(S, y0, tp)[0];
      loft(M, [{ c: [0, y0 - .02, -.02], rx: r0 + .025, rzf: tp[1] * .9 + .03, rzb: tp[2] + .06, w: [2, 3, .6] }, { c: [0, y0 + .04, -.06], rx: r0 * .9 + .02, rzf: .04, rzb: .1 * k, w: [3, 2, .6] }, { c: [0, y0 + .03, -.1 * k], rx: r0 * .6, rzf: .02, rzb: .06 * k, w: [3, 4, .5] }],
        Q.torN, { slot: SL.inner, th0: .9, th1: TAU - .9 });
    } else if (o === 'mask') {      // lower-face mask (cloth) over nose and mouth
      const nj = Q.small ? 4 : 2, ni = Q.small ? 10 : 6;
      surf(M, nj, ni, false, (j, i, out) => { const yn = lerp(-.08, -1.05, j / nj), q = lerp(-1.6, 1.6, i / ni); headPt(HS, Math.max(-1, yn), q, .009 + .01 * (yn < -1 ? 1 : 0), out); if (yn < -.95) out[1] -= .02 * k; },
        () => ({ w: H4, hem: 255 }), (j, i, p) => [p[0] - HS.cx, 0, p[2] - HS.cz + .02], { slot: SL.inner });
    } else if (o === 'strawBack') {      // 斗笠 worn on the back on a cord: a shallow cone, apex backward (chest bone)
      const bz = torsoAt(S, S.yCh + .04, _t3)[2], c = [0, S.yCh + .07, -bz - .035], T = [0, 0, -1], n = Q.small ? 16 : Q.far ? 6 : 10;
      loft(M, [{ c, rx: .28 * k, rz: .28 * k, w: W1(2), t: T }, { c: v3.add(c, [0, 0, -.04 * k]), rx: .16 * k, rz: .16 * k, w: W1(2), t: T }, { c: v3.add(c, [0, 0, -.1 * k]), rx: .012, rz: .012, w: W1(2), t: T }].filter((r, i) => !Q.far || i !== 1), n, { slot: SL.wood });
      if (Q.small) for (const s of [1, -1]) tube(M, [[s * .03 * k, S.ySh + .05, -bz * .5], [s * .085 * k, S.ySh - .02, torsoAt(S, S.ySh - .02, _t3)[1] + .01], [s * .03, S.yCh - .03, torsoAt(S, S.yCh - .03, _t3)[1] + .012]], [.004, .004, .004], 3, s > 0 ? [2, 5, .7] : [2, 8, .7], { slot: SL.dark, fl: FL.NOOUT });
    } else if (o === 'veilHat') {        // 帷帽: brim + crown, gauze curtain to the shoulders
      const top = shellPt(S, 1, 0, 0, [0, 0, 0]), y0 = top[1] - .035 * k, cz = HS.cz - .01, ST = { t: [0, 1, 0], s: [1, 0, 0], f: [0, 0, 1] }, n = Q.small ? 18 : Q.far ? 7 : 11;
      blob(M, [0, y0 + .01, cz], .1 * k, .055 * k, .11 * k, Q.small ? 10 : 6, Q.small ? 4 : 2, H4, { slot: SL.wood });
      loft(M, [Object.assign({ c: [0, y0, cz], rx: .095 * k, rz: .105 * k, w: H4 }, ST), Object.assign({ c: [0, y0 - .028 * k, cz], rx: .25 * k, rz: .26 * k, w: H4 }, ST)], n, { slot: SL.wood });
      if (!Q.far) {     // fig R2-02: a flared bell of gauze hanging from the brim — open in front (face clear), scalloped / ragged hem, fades out toward the hem (FS)
        const nj = Q.small ? 5 : 3, ni = Q.small ? 16 : 9, yb = S.ySh - .06, A2 = { w: null, cl: 0, hem: 255 }, qa = i => lerp(.72, TAU - .72, i / ni);
        surf(M, nj, ni, false, (j, i, out) => { const t = j / nj, q = qa(i), r = (.232 + .1 * Math.pow(t, 1.25)) * k * (1 + .035 * Math.sin(q * 11 + 1) * t);
          out[0] = Math.sin(q) * r; out[1] = lerp(y0 - .022 * k, yb - (.028 * Math.sin(q * 5.3) + .018 * Math.sin(q * 13.1 + 2)) * t * t * k, t); out[2] = cz + Math.cos(q) * r * 1.04; },
          (j, i, p) => { const t = j / nj; A2.w = t < .45 ? H4 : [4, 2, 1 - (t - .45) * 1.2]; A2.cl = t * t * .9; A2.hem = Math.max(0, (p[1] - yb) * 100 + 4 * (1 - t)); return A2; }, (j, i, p) => [p[0], 0, p[2] - cz], { slot: SL.pibo, fl: FL.GAUZE | FL.NOOUT }); }
    } else if (o === 'wrap' && !Q.far) {  // 方巾: a cloth cap over the knot with two short tails
      const c = sp(S, .9, 0, .0);
      blob(M, v3.add(c, [0, .005, -.01]), .068 * k, .05 * k, .075 * k, Q.small ? 10 : 6, Q.small ? 4 : 3, H4, { slot: SL.dark });
      if (Q.rib) for (const s of [1, -1]) { const r = sp(S, .5, PI + s * .2, .012); sheet(M, [r, v3.add(r, [s * .015 * k, -.07 * k, -.03 * k]), v3.add(r, [s * .025 * k, -.15 * k, -.035 * k])], [1, 0, 0], [.016 * k, .014 * k, .012 * k], [0, .2, -1], t => t < .3 ? H4 : [4, 17, .5], { slot: SL.dark, cl: t => t }); }
    } else if ((o === 'jadePin' || o === 'pinWood') && Q.small) {
      const c = st === 'ponyHigh' ? v3.add(sp(S, .52, PI, .01), [0, .02 * k, .0]) : st === 'halfUp' ? v3.add(knot, [0, .01, .02]) : v3.add(top, [0, .03 * k, 0]);
      tube(M, [v3.add(c, [-.075 * k, -.005, .0]), v3.add(c, [.075 * k, .008, 0])], [.004 * k, .0035 * k], 4, H4, { slot: o === 'jadePin' ? SL.accent : SL.wood });
      if (o === 'jadePin') blob(M, v3.add(c, [.078 * k, .009, 0]), .009 * k, .009 * k, .009 * k, 5, 3, H4, { slot: SL.accent });
    } else if (o === 'tieRibbon' && Q.rib) {     // ribbon tails at the hair tie (pony / loops / low tie)
      const roots = st === 'ponyHigh' ? [sp(S, .5, PI, .02)] : st === 'twinLoops' ? [sp(S, .78, .9, .02), sp(S, .78, TAU - .9, .02)] : [sp(S, -.45, PI, .03)];
      for (const r0 of roots) for (const s of [1, -1]) {
        const pts = spline([r0, v3.add(r0, [s * .02 * k, -.06 * k, -.03 * k]), v3.add(r0, [s * .035 * k, -.2 * k, -.045 * k]), v3.add(r0, [s * .03 * k, -.3 * k, -.04 * k])], Q.small ? 6 : 4);
        sheet(M, pts, [1, 0, 0], pts.map((p, j) => (.014 - .003 * j / pts.length) * k), [0, .2, -1], t => t < .25 ? H4 : [17, 4, .4 + .2 * (1 - t)], { slot: SL.accent, cl: t => t });
      }
    } else if (o === 'scalpDots' && Q.small) {   // 戒疤
      for (let i = 0; i < 6; i++) { const p = hp(S, .86 - (i / 3 | 0) * .08, ((i % 3) - 1) * .32, .001); blob(M, p, .006 * k, .004 * k, .006 * k, 5, 2, H4, { slot: SL.dark }); }
    } else if (o === 'miaoCrown') {
      const ring = [], nr = Q.small ? 14 : 8; for (let i = 0; i <= nr; i++) { const q = i / nr * TAU; ring.push(shellPt(S, .5 - .08 * Math.max(0, -Math.cos(q)), q, .008, [0, 0, 0])); }
      if (!Q.far) tube(M, ring, ring.map(() => .016 * k), Q.small ? 5 : 3, H4, { slot: SL.silver, flat: .6 });
      for (const s of [1, -1]) {   // the two great silver horns: broad flat crescent plates sweeping up and in (not wire antennae)
        // fig R2-06: a squat, wide silver crescent (wider than tall, tips curling inward) — not two upward prongs
        const r = shellPt(S, .7, s > 0 ? .32 : TAU - .32, .014, [0, 0, 0]), pts = spline([r, v3.add(r, [s * .08 * k, .022 * k, -.004]), v3.add(r, [s * .16 * k, .066 * k, -.01]), v3.add(r, [s * .185 * k, .115 * k, -.014]), v3.add(r, [s * .14 * k, .145 * k, -.012])], Q.small ? 8 : 5);
        const n = pts.length, sd = pts.map((p, j) => { const a = pts[Math.max(0, j - 1)], b = pts[Math.min(n - 1, j + 1)]; return v3.norm(v3.cross(v3.sub(b, a), [0, 0, 1])); });
        clump(M, pts, sd, pts.map(() => [0, 0, 1]), pts.map((p, j) => .04 * k * (1 - Math.pow(j / (n - 1), 1.4) * .78)), .12, () => H4, { slot: SL.silver });
        if (Q.small) for (let j = 1; j < 4; j++) { const p = pts[j * 2 - 1]; tube(M, [v3.add(p, [0, -.005, .006]), v3.add(p, [s * .004, -.045 * k, .01])], [.0016, .0016], 3, [4, 17, .6], { slot: SL.silver, fl: FL.NOOUT }); blob(M, v3.add(p, [s * .004, -.05 * k, .01]), .006 * k, .009 * k, .006 * k, 5, 3, [4, 17, .6], { slot: SL.silver }); }
      }
      if (!Q.far) { const c = shellPt(S, .74, 0, .02, [0, 0, 0]); blob(M, c, .05 * k, .034 * k, .012 * k, Q.small ? 10 : 6, Q.small ? 4 : 2, H4, { slot: SL.silver }); if (Q.small) blob(M, v3.add(c, [0, .002, .01 * k]), .014 * k, .014 * k, .008 * k, 6, 3, H4, { slot: SL.accent }); }   // engraved front plate + stone
      if (Q.small) for (let i = 0; i < 5; i++) { const q = (i / 4 - .5) * 2.0, r = shellPt(S, .42, q, .02, [0, 0, 0]); tube(M, [r, v3.add(r, [0, -.03 * k, .006])], [.002 * k, .002 * k], 3, H4, { slot: SL.silver, fl: FL.NOOUT }); blob(M, v3.add(r, [0, -.036 * k, .008]), .008 * k, .008 * k, .008 * k, 5, 2, H4, { slot: SL.silver }); }
    }
  }
}
// ---- weapons and items: built in a local frame (grip at the origin, blade / shaft along +Y, edge across X) ----
function frame(o, d, hint) { const Y = v3.norm(d); let X = v3.cross(Y, hint || [0, 0, 1]); if (hyp(X[0], X[1], X[2]) < 1e-4) X = v3.cross(Y, [1, 0, 0]); X = v3.norm(X); return { o, X, Y, Z: v3.cross(X, Y) }; }
function xfInto(M, T, w, fn) {
  const t = new Mesh(); t.L = 0; fn(t);
  const base = M.P.length / 3, X = T.X, Y = T.Y, Z = T.Z, o = T.o;
  for (let i = 0; i < t.P.length / 3; i++) {
    const px = t.P[i * 3], py = t.P[i * 3 + 1], pz = t.P[i * 3 + 2], nx = t.N[i * 3], ny = t.N[i * 3 + 1], nz = t.N[i * 3 + 2];
    M.P.push(o[0] + X[0] * px + Y[0] * py + Z[0] * pz, o[1] + X[1] * px + Y[1] * py + Z[1] * pz, o[2] + X[2] * px + Y[2] * py + Z[2] * pz);
    M.N.push(X[0] * nx + Y[0] * ny + Z[0] * nz, X[1] * nx + Y[1] * ny + Z[1] * nz, X[2] * nx + Y[2] * ny + Z[2] * nz);
    if (w) M.B.push(w[0], w[1], Math.round(w[2] * 255), t.B[i * 4 + 3]); else M.B.push(t.B[i * 4], t.B[i * 4 + 1], t.B[i * 4 + 2], t.B[i * 4 + 3]);
    M.U.push(t.U[i * 2], t.U[i * 2 + 1]); M.C.push(t.C[i * 4], t.C[i * 4 + 1], t.C[i * 4 + 2], t.C[i * 4 + 3]);
  }
  for (const i of t.I[0]) M.I[M.L].push(base + i);
}
const LOC = { o: [0, 0, 0], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
const yr = (y0, y1, n) => { const a = []; for (let i = 0; i < n; i++) a.push(lerp(y0, y1, i / (n - 1))); return a; };
const WP = W1(24);
function wBlade(t, len, wid, Q, slot, o) {     // straight double-edged blade along +Y from 0 to len
  o = o || {};
  const n = Q.small ? 5 : 3, ys = yr(0, len, n);
  loft(t, ys.map((y, i) => ({ c: [0, y, 0], rx: i === n - 1 ? .002 : wid * (1 - .25 * i / (n - 1)) * (o.curve ? 1 + .3 * i / n : 1), rz: i === n - 1 ? .001 : .0038, w: WP, f: [0, 0, 1], s: [1, 0, 0], dz: o.curve ? (q => -o.curve * Math.pow(i / (n - 1), 2)) : null })), Q.small ? 6 : 4, { slot });
}
function bWeapon(M, S, d, Q) {
  const g = d.gear || {}, wp = g.weapon, k = S.k;
  if (!wp) return;
  const hilt = (t, len) => {
    tube(t, [[0, -.1, 0], [0, .02, 0]], [.013, .013], Q.small ? 6 : 4, WP, { slot: SL.dark });
    if (Q.far) { tube(t, [[-.045, .028, 0], [.045, .028, 0]], [.012, .012], 3, WP, { slot: SL.gold }); return; }
    blob(t, [0, -.112, 0], .016, .016, .016, Q.small ? 5 : 4, Q.small ? 3 : 2, WP, { slot: SL.gold });
    blob(t, [0, .028, 0], .048, .011, .019, Q.small ? 7 : 6, Q.small ? 3 : 2, WP, { slot: SL.gold });
    if (Q.rib) sheet(t, [[0, -.12, 0], [0, -.2, .01], [0, -.27, .02]], [1, 0, 0], [.006, .01, .012], [0, 0, 1], () => WP, { slot: SL.accent, cl: x => x });
  };
  if (wp === 'jian' || wp === 'dao') xfInto(M, LOC, null, t => { hilt(t); const T2 = { o: [0, .036, 0], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }; xfInto(t, T2, null, b => wBlade(b, wp === 'dao' ? .66 : .74, wp === 'dao' ? .028 : .017, Q, SL.steel, { curve: wp === 'dao' ? .05 : 0 })); });
  else if (wp === 'spear' || wp === 'staff' || wp === 'ironStaff' || wp === 'ringStaff') {
    const L = wp === 'spear' ? 2.1 : wp === 'ironStaff' ? 1.8 : 1.7, lo = -L * .45, hi = L * .55;
    xfInto(M, LOC, null, t => {
      tube(t, [[0, lo, 0], [0, hi, 0]], [.017, .017], Q.small ? 6 : 4, WP, { slot: wp === 'spear' ? SL.wood : SL.wood });
      if (wp === 'spear') {
        loft(t, yr(hi, hi + .3, Q.small ? 4 : 3).map((y, i) => ({ c: [0, y, 0], rx: [.012, .032, .022, .002][Math.min(3, i * (Q.small ? 1 : 1.5) | 0)], rz: .006, w: WP })), 6, { slot: SL.steel });
        blob(t, [0, hi - .01, 0], .022, .03, .022, 6, 3, WP, { slot: SL.gold });
        if (Q.rib) for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; sheet(t, [[0, hi - .02, 0], [Math.sin(a) * .05, hi - .1, Math.cos(a) * .05], [Math.sin(a) * .06, hi - .2, Math.cos(a) * .06]], [Math.cos(a), 0, -Math.sin(a)], [.012, .02, .012], [Math.sin(a), .2, Math.cos(a)], () => WP, { slot: SL.accent, cl: x => x }); }
      }
      if (wp === 'ironStaff') for (const y of [lo, hi - .14]) tube(t, [[0, y, 0], [0, y + .14, 0]], [.022, .022], 6, WP, { slot: SL.steel });
      if (wp === 'ringStaff') { const pts = []; for (let i = 0; i <= 12; i++) { const a = i / 12 * TAU; pts.push([Math.sin(a) * .07, hi + .08 + Math.cos(a) * .08, 0]); } tube(t, pts, pts.map(() => .008), 4, WP, { slot: SL.gold }); }
    });
  } else if (wp === 'fan') {
    xfInto(M, LOC, null, t => {
      tube(t, [[0, -.02, 0], [0, .26, 0]], [.012, .008], 4, WP, { slot: SL.dark, fl: FL.FANC, flat: 1.8 });
      const n = Q.small ? 9 : 5, base = t.P.length / 3;
      for (let i = 0; i <= n; i++) { const a = lerp(-1.25, 1.25, i / n); for (const r of [.04, .27]) t.vx(Math.sin(a) * r, Math.cos(a) * r - .02, 0, 0, 0, 1, WP, SL.accent, i / n, r, 0, FL.FANO | FL.NOOUT, 255, 0); }
      for (let i = 0; i < n; i++) { const a = base + i * 2; t.tri(a, a + 1, a + 2); t.tri(a + 2, a + 1, a + 3); }
      tube(t, [[-.27 * Math.sin(1.25), .27 * Math.cos(1.25) - .02, 0], [0, .25, 0], [.27 * Math.sin(1.25), .27 * Math.cos(1.25) - .02, 0]], [.004, .004, .004], 3, WP, { slot: SL.dark, fl: FL.FANO });
    });
  } else if (wp === 'daggers') {
    const dg = t => { tube(t, [[0, -.08, 0], [0, .01, 0]], [.012, .012], Q.far ? 3 : 5, WP, { slot: SL.dark }); if (!Q.far) blob(t, [0, .015, 0], .03, .008, .014, Q.small ? 6 : 4, Q.small ? 3 : 2, WP, { slot: SL.silver }); xfInto(t, { o: [0, .02, 0], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }, null, b => wBlade(b, .22, .016, Q, SL.steel)); };
    xfInto(M, LOC, null, dg);
    const J = S.J, h = [J[7 * 3], J[7 * 3 + 1], J[7 * 3 + 2]], g0 = v3.add(h, v3.mul(S.armDir[0], .05 * k));
    xfInto(M, frame(g0, [0, 0, 1], [1, 0, 0]), W1(7), dg);
  } else if (wp === 'whisk') {
    xfInto(M, LOC, null, t => {
      tube(t, [[0, -.12, 0], [0, .18, 0]], [.011, .009], 5, WP, { slot: SL.wood }); if (!Q.far) blob(t, [0, .19, 0], .014, .014, .014, 5, 3, WP, { slot: SL.gold });
      // fig R2-08: ≈ 42 cm of soft white horsehair (hair material) falling from the handle tip, cloth-weighted
      const ns = Q.small ? 7 : Q.far ? 1 : 3;
      for (let i = 0; i < ns; i++) { const a = (i / ns - .5) * 1.6, sx2 = Math.sin(a), np = Q.small ? 6 : 4; clump(t, spline([[0, .19, 0], [sx2 * .025, .225, .025], [sx2 * .045, .16, .055], [sx2 * .05, .0, .06], [sx2 * .04, -.12, .055], [sx2 * .03, -.23, .05]], np), new Array(np).fill([Math.cos(a), 0, -Math.sin(a)]), new Array(np).fill([Math.sin(a), 0, Math.cos(a)]), new Array(np).fill(0).map((z, j) => .028 * (1 - .55 * j / (np - 1))), .5, () => WP, { slot: SL.hair, cl: x => x }); }
    });
  }
  // flying sword on the prop bone (shown in 慕容's phase 2)
  if (g.flying && !Q.far) xfInto(M, LOC, W1(23), t => {
    if (Q.small) hilt(t); else tube(t, [[0, -.1, 0], [0, .03, 0]], [.013, .013], 4, WP, { slot: SL.gold }); xfInto(t, { o: [0, .036, 0], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }, null, b => { wBlade(b, .74, .017, Q, SL.steel); if (Q.small) wBlade(b, .76, .021, Q, SL.emis); });
    for (let i = 0; i < t.C.length; i += 4) t.C[i + 1] |= FL.FLY;
    for (let i = 0; i < t.B.length; i += 4) if (t.B[i + 3] === SL.emis) t.C[i + 1] |= FL.EMIS | FL.NOOUT;
  });
  // sheath (hip, pelvis bone; or on the back, chest bone) — the sheathed blade rides the same transform (§3.3 hold states)
  const sx = sheathXf(S, d);
  if (sx) xfInto(M, sx.T, W1(sx.bone), t => {
    tube(t, [[0, .03, 0], [0, .1, 0], [0, .8, 0]], [.024, .021, .016], Q.small ? 6 : 4, W1(0), { slot: g.sheathSlot === undefined ? SL.dark : g.sheathSlot, flat: .55 });
    if (Q.small) { tube(t, [[0, .035, 0], [0, .07, 0]], [.026, .026], 6, W1(0), { slot: SL.gold, flat: .6 }); tube(t, [[0, .74, 0], [0, .81, 0]], [.019, .015], 6, W1(0), { slot: SL.gold, flat: .6 }); }
  });
}
function sheathXf(S, d) {
  const g = d.gear || {}; if (!g.sheath || !(g.weapon === 'jian' || g.weapon === 'dao')) return null;
  const tp = [0, 0, 0];
  if (g.sheath === 'back') { const bz = torsoAt(S, S.yCh + .05, tp)[2]; return { bone: 2, T: frame([-.13 * S.k, S.ySh + .12, -bz - .06], [.42, -.9, -.04], [0, 0, 1]) }; }
  torsoAt(S, S.yWaist - .02, tp); return { bone: 0, T: frame([tp[0] + .055, S.yWaist + .03, .02], [.07, -.8, -.6], [0, 1, 0]) };     // fig R2-11: behind the leg in front view
}
// ---- extras: kasaya band (FS cut), beads, cape, pendant, neck ring, bangles, gourd ----
function bExtras(M, S, d, Q) {
  const ex = (d.gear && d.gear.extra) || [], k = S.k, tp = [0, 0, 0], J = S.J;
  for (const e of ex) {
    if (e === 'kasaya') {
      const ys = Q.tor >= 12 ? [S.yWaist - .1, S.yCh - .05, S.yCh + .05, S.ySh - .03, S.ySh + .05, S.yNk] : [S.yWaist - .1, S.yCh, S.ySh, S.yNk];
      loft(M, ys.map(y => { torsoAt(S, y, tp); return { c: [0, y, 0], rx: tp[0] + .016, rzf: tp[1] + .018, rzb: tp[2] + .018, off: supE(2.5), wq: (q, p) => wTorso(S, p[0], y), hem: 255 }; }), Q.torN, { slot: SL.accent, pat: PT.kasaya, uv: (q, j, p, c) => c ? p[1] : p[0] });
    } else if ((e === 'beadsBig' || e === 'mala') && !Q.far) {
      if (Q.far && e === 'mala') continue;
      const n = e === 'beadsBig' ? (Q.small ? 18 : 9) : (Q.small ? 27 : 9), r = (e === 'beadsBig' ? .0155 : .011) * k * (Q.small ? 1 : 1.3);     // fix F13: many small round beads
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU, yy = S.ySh + .02 - (1 - Math.cos(a)) * .5 * (S.ySh - S.yCh + .04) * 1.05, w = torsoAt(S, yy, tp);
        const x = Math.sin(a) * (S.b.neckR * 1.7 + (1 - Math.cos(a)) * .03), z = Math.cos(a) >= -.2 ? tp[1] * .9 + r + .02 + (1 - Math.cos(a)) * .015 : -tp[2] - r;
        blob(M, [x * (Math.cos(a) > 0 ? 1.2 : 1), yy, Math.cos(a) > 0 ? z : -tp[2] * .9 - r], r, r, r, Q.small ? 6 : 4, Q.small ? 4 : 2, wTorso(S, x, yy), { slot: SL.wood, fl: Q.small ? 0 : FL.NOOUT });
      }
    } else if (e === 'cape' && Q.rib) {
      const n = Q.sk[0] + 1, A = { w: null, cl: 0, hem: 255 };
      const nc = Math.max(6, Q.ou[1] >> 1);
      const yE = S.yKnee - .02;      // half cape to below the knee, spring-driven through skirtB (fix F09)
      surf(M, n, nc, false, (j, i, out) => {
        const t = j / n, y = lerp(S.ySh + .045, yE, t), q = lerp(.6, TAU - .6, i / nc); torsoAt(S, Math.max(y, S.yWaist), tp);
        const r = tp[0] + .06 + .17 * Math.pow(t, .8), rz = (Math.cos(q) < 0 ? tp[2] : tp[1]) + .045 + .1 * t;     // fig R2-05: wider at the shoulders, flares past the arms
        out[0] = Math.sin(q) * r; out[1] = y - .02 * Math.sin(q * 7) * t; out[2] = Math.cos(q) * rz;
      }, (j, i, p) => { const t = j / n; A.w = t < .25 ? [2, 1, 1 - t] : [1, 20, 1 - sst(.25, .8, t)]; A.cl = t * t; A.hem = (p[1] - yE) * 100; return A; }, (j, i, p) => [p[0], 0, p[2]], { slot: SL.pibo, fl: FL.GAUZE | FL.NOOUT });
    } else if (e === 'pendant' && Q.small) {
      const c = [.07 * k, S.yWaist - .09, torsoAt(S, S.yWaist, tp)[1] + .03]; blob(M, c, .02 * k, .026 * k, .008 * k, 6, 4, [0, 19, .7], { slot: SL.accent });
      tube(M, [v3.add(c, [0, .02 * k, 0]), v3.add(c, [0, .075 * k, -.004])], [.002, .002], 3, [0, 0, 1], { slot: SL.gold, fl: FL.NOOUT });
      sheet(M, [v3.add(c, [0, -.026 * k, .002]), v3.add(c, [0, -.12 * k, .01])], [1, 0, 0], [.006 * k, .012 * k], [0, 0, 1], t => [0, 19, 1 - t * .6], { slot: SL.accent, cl: x => x });
    } else if (e === 'neckRing' && !Q.far) {
      const pts = [], nr = Q.small ? 14 : 8; for (let i = 0; i <= nr; i++) { const a = i / nr * TAU; pts.push([Math.sin(a) * S.b.neckR * 1.75, S.yNk - .01 - .025 * (1 + Math.cos(a)), Math.cos(a) * S.b.neckR * 1.6 - .01]); }
      tube(M, pts, pts.map(() => .009 * k), Q.small ? 5 : 3, [2, 3, .8], { slot: SL.silver });
    } else if (e === 'bangles' && Q.small) {
      for (const s of [1, -1]) { const u = s > 0 ? 5 : 8, w0 = [J[(u + 2) * 3], J[(u + 2) * 3 + 1], J[(u + 2) * 3 + 2]], dir = S.armDir[s > 0 ? 0 : 1]; for (const a of [-.03, -.045]) tube(M, [v3.add(w0, v3.mul(dir, a)), v3.add(w0, v3.mul(dir, a + .008))], [.03 * k, .03 * k], 8, W1(u + 1), { slot: SL.silver }); }
    } else if (e === 'pauldrons' && !Q.far) {    // small silver shoulder plates (山門 guardians)
      for (const s of [1, -1]) { const u = s > 0 ? 5 : 8; blob(M, [s * (S.shX + .012), S.ySh + .012, -.008], .07 * k, .036 * k, .072 * k, Q.small ? 10 : 6, Q.small ? 4 : 2, [u, 2, .7], { slot: SL.silver }); }
    } else if (e === 'strap' && Q.small) {        // book-bag strap across the chest
      const pts = []; for (let i = 0; i <= 5; i++) { const t = i / 5, y = lerp(S.ySh + .01, S.yWaist - .06, t), x = lerp(.11, -.15, t) * S.k; torsoAt(S, y, tp); pts.push([x, y, (Math.abs(x) < tp[0] * .8 ? tp[1] : tp[1] * .6) + .016]); }
      tube(M, pts, pts.map(() => .007), 4, k2 => wTorso(S, pts[k2][0], pts[k2][1]), { slot: SL.wood, flat: 2.6 });
    } else if (e === 'gourd' && Q.small) {
      const c = [-(torsoAt(S, S.yWaist - .05, tp)[0] + .05), S.yWaist - .12, .03]; blob(M, c, .045 * k, .055 * k, .045 * k, 8, 5, [0, 14, .7], { slot: SL.wood }); blob(M, v3.add(c, [0, .075 * k, 0]), .03 * k, .034 * k, .03 * k, 6, 4, [0, 14, .7], { slot: SL.wood });
    }
  }
}
// ---- robes from the layer list of a descriptor ----
function bRobes(M, S, d, Q) {
  const R = d.robe || {}, k = S.k, tp = [0, 0, 0];
  (R.layers || []).forEach((ly, i) => {
    const yTop = ly.top === 'hip' ? S.yHip + .03 : S.yWaist + .005;
    const yHem = typeof ly.hem === 'number' ? ly.hem * S.H : ly.hem === 'ankle' ? S.yAnk + .02 : ly.hem === 'calf' ? S.yKnee * .55 : ly.hem === 'knee' ? S.yKnee + .02 : ly.hem === 'thigh' ? (S.yHip + S.yKnee) * .5 : ly.hem === 'hip' ? S.yHip - .1 : S.yAnk + .02;
    const rHem = (ly.rHem || (ly.hem === 'thigh' || ly.hem === 'hip' ? torsoAt(S, S.yHip, tp)[0] + .06 : .25)) * (ly.rHemAbs ? 1 : k / (S.b.fem ? 1 : 1.04));
    const split = ly.split;
    bSkirt(M, S, d, Q, { yTop, yHem, rHem, ease: ly.ease || (.022 + .012 * i), slot: SL[ly.slot] === undefined ? SL.outer : SL[ly.slot], open: ly.open || 0, back: ly.back || 0,
      amp: ly.amp, lobes: ly.lobes ? (Q.small ? ly.lobes : Math.max(6, ly.lobes >> 1)) : undefined, pleat: ly.pleat, pat: PT[ly.pat || 'hem'], fl: ly.gauze ? FL.GAUZE : 0, legW: ly.legW, cloth: ly.cloth,
      skip: split ? (j, ii) => { const ni = Q.sk[1], q = ii / ni * TAU + PI / ni; return j / Q.sk[0] > .3 && Math.abs(Math.sin(q)) > .86; } : null, ni: ly.open ? Q.ou[1] : Q.sk[1], nj: Q.sk[0] });
  });
}
const PARTS = [bTorso, bHead, bHair, bHead2, bRobes, bArms, (M, S, d, Q) => bLegs(M, S, d, Q, !!(d.robe && d.robe.legs)), bSash, bPibo, bWeapon, bExtras];

// ====================================================================================================
// 4. look descriptors (spec §6). STEP 1: one test figure per archetype; the roster / sect / crowd follow in STEP 2.
// ====================================================================================================
const FACES = { F1: 0, F2: 1, F3: 2, M1: 3, M2: 4, M2s: 5, M3: 6, E: 7, B: 8, M4: 9 };
const NFACE = 10;
const LK = FK.LOOKS;
LK['雲裳'] = { body: 'f', H: 1.62, face: 'F1', iris: '#9A78D0', idleHands: 'fold', blob: .62,
  hair: { style: 'halfUp', orn: ['buyao', 'flower'], end: .5 },
  robe: { sleeve: 'wide', cuff: .16, lobe: .3, sash: 1, ribbon: .66, pibo: 1, silk: ['outer', 'inner', 'under'],
    layers: [{ slot: 'outer', hem: 'ankle', rHem: .25, pat: 'cloud', amp: .012 }, { slot: 'inner', hem: 'ankle', open: .55, back: .09, gauze: 1, rHem: .3, amp: .024, ease: .045 }] },
  col: { skin: '#F8E0D4', hair: '#2A1E2A', outer: '#F4F0F8', inner: '#DDB6E6', under: '#FFF4FA', trim: '#B496D4', sash: '#E8A0BC', accent: '#F2A4C6', pibo: '#F2B4D0' } };
LK['慕容凌霄'] = { body: 'm', H: 1.84, face: 'M4', iris: '#C8A040', blob: .6, guardOpen: 1,
  hair: { style: 'ponyHigh', orn: ['crownGold', 'ribbonLong'], tie: 'gold', end: .6 },
  robe: { sleeve: 'wide', cuff: .15, lobe: .15, sash: 1, ribbon: .34, sashW: 1.15, silk: ['outer', 'under'], trimModel: 4,
    layers: [{ slot: 'inner', hem: 'ankle', rHem: .22, amp: .01 }, { slot: 'outer', hem: 'ankle', open: .44, back: .07, rHem: .26, amp: .022, pat: 'cloud' }] },
  col: { skin: '#F3D6C4', hair: '#141016', outer: '#F6F4EE', inner: '#2E3550', under: '#FFFFFF', trim: '#C89A40', sash: '#C89A40', accent: '#6ABF9A', pibo: '#F2EEF8' },   // dark inner robe under the open white brocade: his own silhouette (fix F09)
  gear: { weapon: 'jian', sheath: 'back', flying: 1, extra: ['cape', 'pendant'] } };
LK['玄松長老'] = { body: 'e', H: 1.74, face: 'E', iris: '#5A5050', blob: .62, whiteBrows: 1,
  hair: { style: 'topknot', beard: 'long', orn: ['lotus'], pin: 'jade' },
  robe: { sleeve: 'wide', cuff: .2, lobe: .32, sash: 1, ribbon: .42, silk: ['inner', 'under'],
    layers: [{ slot: 'inner', hem: 'ankle', rHem: .26, amp: .01 }, { slot: 'outer', hem: 'ankle', open: .4, back: .05, rHem: .31, amp: .022, pat: 'hem' }] },
  col: { skin: '#EDCBB6', hair: '#ECEAE6', outer: '#8A9AAC', inner: '#D8DCE0', under: '#F2F2EE', trim: '#3C4A5A', sash: '#3C4A5A', accent: '#6ABF9A' },
  gear: { weapon: 'whisk' } };
LK['鐵頭陀'] = { body: 'big', H: 2.02, bulk: 1.13, face: 'M2', iris: '#4A3020', blob: .72,
  hair: { style: 'looseKnot', orn: ['hoop'] },
  robe: { sleeve: 'wide', cuff: .15, lobe: .08, sash: 1, ribbon: .3, wraps: 1, legs: 'shin', legSlot: 10, shinR: 1.3,
    layers: [{ slot: 'outer', hem: .19, rHem: .34, amp: .02 }, { slot: 'accent', hem: .26, open: 1.1, rHem: .36, amp: .016, pat: 'grid', ease: .04 }] },
  col: { skin: '#D9A882', hair: '#2A2420', outer: '#C47C2C', inner: '#8A5020', under: '#E8D8B8', trim: '#C89A40', sash: '#6A3A20', accent: '#6E3C22', wood: '#4A3020', dark: '#3A2E26', steel: '#5C5E66' },
  gear: { weapon: 'ironStaff', extra: ['kasaya', 'beadsBig'] } };
LK['石小虎'] = { body: 'b', H: 1.56, hh: .248, face: 'B', iris: '#5A3A20', blob: .5,
  hair: { style: 'short', orn: ['headband'] },
  robe: { sleeve: 'rolled', sash: 'rope', wraps: 1, legs: 1, shoeSlot: 9, torsoPat: PT.patch,
    layers: [{ slot: 'outer', hem: 'thigh', amp: .012, pat: 'patch', cloth: .6 }] },
  col: { skin: '#E6C29E', hair: '#1E1612', outer: '#8A7454', inner: '#6B5A44', under: '#B8A888', trim: '#6B5A44', sash: '#B03A2A', dark: '#5C4A38', wood: '#9A7448' },
  gear: { weapon: 'staff' } };
LK['藍鳳兒'] = { body: 'f', H: 1.63, face: 'F3', iris: '#8A60C8', blob: .55,
  hair: { style: 'halfUp', orn: ['miaoCrown'], end: .56 },
  robe: { sleeve: 'narrow', sash: 1, ribbon: .3, legs: 1, legSlot: 10, baggy: .92, torsoPat: PT.collar,
    layers: [{ slot: 'inner', hem: 'knee', rHem: .25, pleat: 1, lobes: 18, amp: .01, pat: 'miao' }, { slot: 'outer', top: 'waist', hem: 'hip', amp: .004, pat: 'miao', ease: .03, cloth: .3 }] },
  col: { skin: '#F5DACB', hair: '#1A1420', outer: '#2C3A74', inner: '#1D2448', under: '#E8E4F0', trim: '#C43A5A', sash: '#C43A5A', silver: '#C8CED8', accent: '#D890C8', dark: '#22263E' },
  gear: { weapon: 'fan', extra: ['neckRing', 'bangles'] } };
LK['夜梟'] = { body: 'm', H: 1.76, face: 'M2', iris: '#D8A030', blob: .52,
  hair: { style: 'ponyHigh', orn: ['hood', 'mask'], end: .66 },
  robe: { sleeve: 'narrow', armSlim: .94, sash: 1, ribbon: .4, wraps: 1, legs: 1, baggy: .95, bracer: 'leather',
    layers: [{ slot: 'outer', hem: 'knee', rHem: .2, split: 1, amp: .008 }] },
  col: { skin: '#E6C4AA', hair: '#121014', outer: '#1E1E26', inner: '#2C2C36', under: '#3A3A44', trim: '#34343E', sash: '#3A2A4A', dark: '#26262E', wood: '#5A5E6E' },
  gear: { weapon: 'daggers' } };
// ---- STEP 2: the rest of the roster (spec §6.1), the sect / named plaza people (§6.2), the uniform (§6.3), the crowd
//      candidates (§6.4) and the token parser (fallback for any look string, so every route figure resolves to a look)
const LONG = o => Object.assign({ sleeve: 'wide', cuff: .15, lobe: .2, sash: 1, ribbon: .4,
  layers: [{ slot: 'inner', hem: 'ankle', rHem: .23, amp: .01 }, { slot: 'outer', hem: 'ankle', open: .42, back: .05, rHem: .28, amp: .02, pat: 'hem' }] }, o || {});
const FIGHTER = (hem, o) => Object.assign({ sleeve: 'narrow', bracer: 'leather', sash: 1, ribbon: .3, sashW: 1.1, legs: 1, wraps: 1, baggy: .95,
  layers: [{ slot: 'outer', hem: hem || 'knee', rHem: .22, split: 1, amp: .012 }] }, o || {});
LK['柳三刀'] = { body: 'm', H: 1.78, girth: .95, face: 'M2s', iris: '#8A5A30', blob: .55,
  hair: { style: 'ponyLow', orn: ['strawBack'], end: 1.1 },
  robe: { sleeve: 'rolled', bracer: 'leather', sash: 1, sashW: 1.4, ribbon: .32, legs: 1, wraps: 1, baggy: 1.0, collar: true,
    layers: [{ slot: 'outer', hem: 'calf', rHem: .24, split: 1, amp: .016, pat: 'patch' }] },
  col: { skin: '#E2B896', hair: '#1E1814', outer: '#B08A48', inner: '#4A3626', under: '#C8B48A', trim: '#6E5432', sash: '#7A2A1E', dark: '#3A2C20', wood: '#CDB27A', accent: '#B0302A' },
  gear: { weapon: 'dao', sheath: 'hip', sheathSlot: 9 } };
LK['靜音'] = { body: 'f', H: 1.62, face: 'F1', iris: '#5A5A60', blob: .6,
  hair: { style: 'veiled', orn: ['veilHat'] },
  robe: LONG({ cuff: .16, lobe: .3, silk: ['inner', 'under'], ribbon: .3,
    layers: [{ slot: 'inner', hem: 'ankle', rHem: .22, amp: .008 }, { slot: 'outer', hem: 'ankle', open: .3, back: .04, rHem: .27, amp: .022, pat: 'hem' }] }),
  col: { skin: '#F6DCCC', hair: '#1A1418', outer: '#8C8A88', inner: '#EDEBE6', under: '#F6F4F0', trim: '#5E5C5A', sash: '#6E6C6A', wood: '#5B4A3A', pibo: '#E8E6EE', gold: '#B89850' },
  gear: { weapon: 'ringStaff', extra: ['mala'] } };
LK['趙大'] = { body: 'stocky', H: 1.8, girth: 1.12, face: 'M2', iris: '#5A3A22', blob: .62,
  hair: { style: 'topknot', beard: 'short', orn: ['wrap'] },
  robe: FIGHTER('knee', { sashSlot: 4, sashW: 1.3, layers: [{ slot: 'outer', hem: 'knee', rHem: .27, split: 1, amp: .014 }] }),
  col: { skin: '#DDB08C', hair: '#1A1410', outer: '#3C5A8A', inner: '#2A3040', under: '#C8B890', trim: '#2A3A5A', sash: '#C8B890', dark: '#2A3040', wood: '#6A4A2E', accent: '#B02A22' },
  gear: { weapon: 'spear' } };
LK['趙二'] = { body: 'm', H: 1.74, face: 'M1', iris: '#5A3A22', blob: .55,
  hair: { style: 'ponyHigh', orn: ['headband'], end: .95 },
  robe: FIGHTER('knee', { torsoSlot: 3, layers: [{ slot: 'outer', hem: 'knee', rHem: .22, split: 1, amp: .012 }] }),
  col: { skin: '#E8C2A4', hair: '#16120E', outer: '#5A7AAA', inner: '#2A3040', under: '#E0D8C8', trim: '#2A3A5A', sash: '#C04030', dark: '#2A3040', wood: '#5A4630', accent: '#C04030' },
  gear: { weapon: 'dao', sheath: 'hip' } };
LK['何青'] = { body: 'f', H: 1.64, face: 'F1', iris: '#3C9A7A', blob: .56,
  hair: { style: 'ponyHigh', orn: ['jadePin', 'tieRibbon'], end: .82 },
  robe: { sleeve: 'narrow', bracer: 'leather', sash: 1, ribbon: .42, silk: ['inner', 'under'],
    layers: [{ slot: 'inner', hem: 'ankle', rHem: .2, amp: .008 }, { slot: 'outer', hem: 'ankle', open: .5, back: .05, rHem: .25, amp: .018, pat: 'hem' }] },
  col: { skin: '#F6DACB', hair: '#1A1216', outer: '#4A9A96', inner: '#E8F0EC', under: '#FFFFFF', trim: '#2F5F56', sash: '#2F5F56', accent: '#5FB89A', wood: '#5A4232' },
  gear: { weapon: 'jian', sheath: 'hip' } };
LK['何紫'] = { body: 'f', H: 1.62, face: 'F3', iris: '#8A60C8', blob: .58,
  hair: { style: 'twinLoops', orn: ['tieRibbon'] },
  robe: LONG({ cuff: .16, lobe: .3, ribbon: .5, silk: ['inner', 'under'] }),
  col: { skin: '#F7DCCF', hair: '#1C1420', outer: '#9A82C2', inner: '#F1ECF6', under: '#FFFFFF', trim: '#6A4F96', sash: '#6A4F96', accent: '#C8A0E0' },
  gear: { weapon: 'jian', sheath: 'hip' } };
LK['何素'] = { body: 'f', H: 1.66, face: 'F2', iris: '#8A98A8', blob: .6,
  hair: { style: 'long', orn: ['tieRibbon'], end: .62 },
  robe: LONG({ cuff: .17, lobe: .36, pibo: 1, ribbon: .55, silk: ['outer', 'inner', 'under'], trimModel: 4,
    layers: [{ slot: 'inner', hem: 'ankle', rHem: .23, amp: .01 }, { slot: 'outer', hem: 'ankle', open: .45, back: .07, rHem: .28, amp: .022, pat: 'cloud' }] }),
  col: { skin: '#F8E2D6', hair: '#18141C', outer: '#ECEBE6', inner: '#C9D6DC', under: '#FFFFFF', trim: '#8A9AA6', sash: '#8A9AA6', accent: '#F2F2F6', pibo: '#D4E0EA', silver: '#C0C8D4' },
  gear: { weapon: 'jian', sheath: 'hip' } };
LK['慧明'] = { body: 'b', H: 1.40, face: 'B', iris: '#4A3020', blob: .45,
  hair: { style: 'bald', orn: ['scalpDots'] },
  robe: { sleeve: 'wide', cuff: .1, lobe: .06, sash: 1, ribbon: .2, legs: 'shin', wraps: 1, legSlot: 10, shinR: 1.6,
    layers: [{ slot: 'outer', hem: 'knee', rHem: .2, amp: .012 }] },
  col: { skin: '#EAC6A6', hair: '#6A5A50', outer: '#8A8478', inner: '#7B5A3A', under: '#E8DCC8', trim: '#7B5A3A', sash: '#7B5A3A', accent: '#7B5A3A', wood: '#4A3020', dark: '#5A4A3A' },
  gear: { extra: ['kasaya', 'mala'] } };
LK['顧長風'] = { body: 'm', H: 1.8, girth: 1.04, face: 'M3', iris: '#7A7A80', blob: .6, slouch: .06,
  hair: { style: 'looseKnot', orn: ['pinWood'] },
  robe: LONG({ cuff: .16, lobe: .26, ribbon: .3, sashW: .9, layers: [{ slot: 'inner', hem: 'ankle', rHem: .22, amp: .01 }, { slot: 'outer', hem: 'ankle', open: .4, back: .03, rHem: .29, amp: .03, pat: 'patch' }] }),
  col: { skin: '#E0BCA0', hair: '#3A3836', outer: '#7C8288', inner: '#4A4844', under: '#C8C4BA', trim: '#5A5E62', sash: '#6E6C68', wood: '#8B6A3E', dark: '#3A3632' },
  gear: { weapon: 'jian', sheath: 'hip', extra: ['gourd'] } };
LK['林岫'] = { body: 'f', H: 1.66, face: 'F2', iris: '#7A9AB8', blob: .6,
  hair: { style: 'ponyHigh', orn: ['crownSilver', 'tieRibbon'], end: .8 },
  robe: { sleeve: 'narrow', bracer: 'metal', sash: 1, ribbon: .5, pibo: 1, silk: ['outer', 'inner', 'under'], trimModel: 4,
    layers: [{ slot: 'inner', hem: 'ankle', rHem: .21, amp: .008 }, { slot: 'outer', hem: 'ankle', open: .46, back: .06, rHem: .27, amp: .02, pat: 'cloud' }] },
  col: { skin: '#F7E0D4', hair: '#161218', outer: '#F4F4F2', inner: '#BFD4E6', under: '#FFFFFF', trim: '#A8B0C0', sash: '#A8B0C0', accent: '#C8B8E8', pibo: '#C8B8E8', silver: '#C8CCD8' },
  gear: { weapon: 'jian', sheath: 'hip', sheathSlot: 4 } };
// 雲夢 sect uniform (§6.3): white silk outer over lilac, silver ornament; per-index jitter (height ± 3 %, inner hue ± 4 %, iris)
const SECT = { outer: '#F0EEF6', inner: '#B8A8D8', under: '#FFFFFF', sash: '#8F7BC0', trim: '#9C86C8', silver: '#C8CCD8', accent: '#B8A8D8', pibo: '#D8BEE6' };
function hueJit(h, a) {     // rotate the hue of a hex colour by a (fraction of a turn)
  const c = hex(h), mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]), l = (mx + mn) / 2, dd = mx - mn;
  if (dd < 1e-4) return h;
  const s = dd / (1 - Math.abs(2 * l - 1)); let H = mx === c[0] ? ((c[1] - c[2]) / dd) % 6 : mx === c[1] ? (c[2] - c[0]) / dd + 2 : (c[0] - c[1]) / dd + 4; H = (H / 6 + a + 1) % 1;
  const f = n => { const k = (n + H * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return '#' + [f(0), f(8), f(4)].map(v => ('0' + Math.round(clamp(v, 0, 1) * 255).toString(16)).slice(-2)).join('');
}
function sectDesc(fem, seed, o) {
  o = o || {}; const r = k => hs('sect' + seed, k), col = Object.assign({}, SECT, { inner: hueJit(SECT.inner, (r(3) - .5) * .08), skin: fem ? '#F6DACB' : '#E9C6AC', hair: '#18141A', wood: '#5A4232', dark: '#2E2A36' });
  // per-seed variety (fix F10): 3 hair styles × ornaments per sex, 3 face cells, height ± 4 %, brow / hair tone
  const hv = Math.floor(r(5) * 3) % 3, fv = (seed + Math.floor(r(6) * 3)) % 3;
  const hairF = [{ style: 'ponyHigh', orn: ['tieRibbon'], end: .85 + r(4) * .12 }, { style: 'halfUp', orn: ['pinWood', 'flower'], end: .62 + r(4) * .1 }, { style: 'long', orn: ['tieRibbon'], end: .66 + r(4) * .08 }][hv];
  const hairM = [{ style: 'topknot', orn: ['crownSilver'] }, { style: 'topknot', orn: ['pinWood'] }, { style: 'ponyHigh', orn: ['crownSilver'], end: 1.02 }][hv];
  col.hair = ['#18141A', '#221A20', '#1A1A26'][fv];
  const d = { body: fem ? 'f' : 'm', H: (fem ? 1.62 : 1.78) * (1 + (r(1) - .5) * .08), face: fem ? ['F1', 'F2', 'F3'][fv] : ['M1', 'M2', 'M3'][fv], iris: ['#4A3426', '#3E3E46', '#6A54A0'][Math.floor(r(2) * 3) % 3], blob: .6,
    hair: fem ? hairF : hairM,
    robe: LONG({ cuff: .15, lobe: .22, ribbon: .3, silk: ['outer', 'under'] }), col,
    gear: o.weapon === 'spear' ? { weapon: 'spear' } : o.weapon ? { weapon: o.weapon, sheath: (o.weapon === 'jian' || o.weapon === 'dao') ? 'hip' : undefined } : {} };
  if (o.rest) d.restGuard = 1;
  return d;
}
for (let i = 0; i < 8; i++) LK['disc:' + i] = sectDesc(i % 2 === 1 || i === 7, i, { weapon: i < 6 && i % 2 === 0 ? 'spear' : 'jian', rest: i < 6 });
LK.guard = Object.assign(sectDesc(false, 11, { weapon: 'spear', rest: true }), { H: 1.8, face: 'M1' });
LK.guard.robe = Object.assign({}, LK.guard.robe, { sleeve: 'narrow', bracer: 'leather' });
LK.guard.gear.extra = ['pauldrons'];
// the right-hand 山門 guardian is his own man (fix F16): other seed, face and hair
LK['guard:R'] = Object.assign(sectDesc(false, 14, { weapon: 'spear', rest: true }), { H: 1.82, face: 'M2' });
LK['guard:R'].robe = Object.assign({}, LK['guard:R'].robe, { sleeve: 'narrow', bracer: 'leather' });
LK['guard:R'].gear.extra = ['pauldrons']; LK['guard:R'].hair = { style: 'topknot', orn: ['crownSilver'] };
LK['sect:m'] = sectDesc(false, 21, { weapon: 'jian' }); LK['sect:f'] = sectDesc(true, 22, { weapon: 'jian' });
LK['sect:f0'] = sectDesc(true, 23, {});
// token parser (§6.4): sex / age / build, colours (first = outer, second = inner), hair & headwear, cut, weapons
const TOKC = { indigo: '#33406C', darkbrown: '#45301F', grey: '#7A7A78', blue: '#3E5C8E', brown: '#73513A', palegreen: '#98B08E', ochre: '#B08A48', white: '#E8E4DA', teal: '#2F7676',
  black: '#1E1E22', lilacgrey: '#948AA2', pink: '#E096A0', patched: '#80705A', lilac: '#9E86BE', silver: '#BEC0C8', gold: '#C89A40', red: '#A0302A', green: '#4E7650', purple: '#664A86', crimson: '#8C1A24', scholar: '#C8D0D8' };
const shade = (h, k) => { const c = hex(h); return '#' + c.map(v => ('0' + Math.round(clamp(v * k, 0, 1) * 255).toString(16)).slice(-2)).join(''); };
function fromTokens(look, seed) {
  const t = String(look || '').split(',').map(s => s.trim()).filter(Boolean), has = k => t.indexOf(k) >= 0, r = k => hs(look + '|' + seed, k);
  const W = has('sword') ? 'jian' : has('sabre') ? 'dao' : has('spear') ? 'spear' : has('staff') ? 'staff' : has('fan') ? 'fan' : has('daggers2') ? 'daggers' : null;
  if (has('sect')) { const d = sectDesc(has('woman'), (seed | 0) + 31, { weapon: W }); if (has('old')) d.body = 'e'; return d; }
  const fem = has('woman'), boy = has('boy'), old = has('old'), body = boy ? 'b' : fem ? 'f' : old ? 'e' : has('big') ? 'big' : has('stocky') ? 'stocky' : 'm';
  const cs = t.map(k => TOKC[k]).filter(Boolean), outer = cs[0] || (fem ? '#8A9AB0' : '#6A6458'), inner = cs[1] || shade(outer, .55);
  const faces = fem ? ['F1', 'F2'] : boy ? ['B'] : old ? ['E'] : ['M1', 'M2', 'M3'], face = faces[Math.floor(r(1) * faces.length) % faces.length];
  const orn = [], hair = { style: fem ? (has('robe') ? 'halfUp' : 'ponyHigh') : boy ? 'short' : 'topknot', orn };
  if (has('headband')) orn.push('headband'); if (has('strawhat')) orn.push('strawBack'); if (has('veil')) { hair.style = 'veiled'; orn.push('veilHat'); }
  if (has('mask')) { hair.style = 'ponyHigh'; orn.push('hood', 'mask'); } if (has('monkCap')) { if (boy) hair.style = 'bald'; else orn.push('hoop'); }
  if (fem && hair.style === 'halfUp') orn.push('pinWood'); else if (fem && hair.style === 'ponyHigh') orn.push('tieRibbon');
  if (!fem && hair.style === 'topknot' && !has('headband')) orn.push(r(2) < .5 ? 'wrap' : 'pinWood');
  if (old) hair.beard = 'long';
  let robe;
  if (has('short') || has('patched')) robe = { sleeve: 'rolled', sash: 'rope', wraps: 1, legs: 1, torsoPat: has('patched') ? PT.patch : 0, layers: [{ slot: 'outer', hem: 'thigh', amp: .012, pat: has('patched') ? 'patch' : 'hem', cloth: .6 }] };
  else if (!has('robe') && (W === 'dao' || W === 'spear' || W === 'staff' || W === 'daggers')) robe = FIGHTER('knee');
  else robe = LONG({ cuff: fem ? .16 : .15, lobe: fem ? .28 : .2, silk: outer === TOKC.white ? ['outer'] : [] });
  const d = { body, H: (BODY[body].H) * (has('young') ? .985 : 1) * (1 + (r(3) - .5) * .04), face, iris: fem ? ['#4A3426', '#5A4A6A', '#3E3E46'][Math.floor(r(4) * 3) % 3] : '#3E2E22', blob: .58, hair, robe,
    col: { outer, inner, under: '#F2EEE6', trim: shade(outer, .62), sash: shade(inner, .8), dark: shade(inner, .5), skin: fem ? '#F6DACB' : old ? '#EDCBB6' : '#E4BEA0', hair: old ? '#E6E4DE' : '#1A1418', wood: '#6A4A30', accent: '#A03A3A' },
    gear: W ? { weapon: W, sheath: (W === 'jian' || W === 'dao') ? 'hip' : undefined } : {} };
  if (has('flyingSword')) d.gear.flying = 1;
  if (old) d.whiteBrows = 1;
  return d;
}
// crowd candidates (§6.4): token looks with per-key reads
LK['cand:0'] = Object.assign(fromTokens('blue,topknot,robe', 0), { face: 'M1' }); LK['cand:0'].hair.orn = ['wrap']; LK['cand:0'].gear.extra = ['strap'];
LK['cand:1'] = Object.assign(fromTokens('brown,headband,robe', 1), { face: 'M2', body: 'stocky', H: 1.76 });
LK['cand:2'] = Object.assign(fromTokens('woman,teal,robe', 2), { face: 'F1' });
LK['cand:3'] = Object.assign(fromTokens('white,teal,topknot,sword,robe', 3), { face: 'M1' }); LK['cand:3'].hair.orn = ['jadePin']; LK['cand:3'].col.accent = '#5FB89A';
LK['cand:4'] = Object.assign(fromTokens('woman,lilac,veil,robe', 4), { face: 'F2' }); LK['cand:4'].col.pibo = '#E8E0F0';
LK['cand:5'] = Object.assign(fromTokens('ochre,headband,sabre,robe', 5), { face: 'M2' }); LK['cand:5'].robe.sleeve = 'rolled';
LK['camp:A'] = Object.assign(fromTokens('grey,topknot,sabre', 6), { face: 'M3' });
LK['camp:B'] = Object.assign(fromTokens('indigo,headband,staff', 7), { face: 'M2' });
LK['camp:C'] = Object.assign(fromTokens('ochre,topknot', 8), { face: 'M1' });
// the 87 roster look strings (resolution step 2): a figure with no `who` but a roster look is that rival (plaza fallback)
const LOOKSTR = { 'man,young,patched,headband,staff': '石小虎', 'man,ochre,strawhat,sabre': '柳三刀', 'woman,young,grey,veil,staff': '靜音', 'man,stocky,blue,spear': '趙大',
  'man,young,blue,headband,sabre': '趙二', 'man,black,mask,daggers2': '夜梟', 'woman,young,teal,topknot,sword': '何青', 'woman,young,lilac,topknot,sword': '何紫',
  'woman,young,white,topknot,sword': '何素', 'woman,young,indigo,silver,fan': '藍鳳兒', 'man,big,monkCap,staff': '鐵頭陀', 'boy,monkCap,fists': '慧明',
  'man,grey,topknot,sword': '顧長風', 'man,young,white,gold,topknot,sword': '慕容凌霄', 'man,old,grey,topknot': '玄松長老',
  'woman,young,sect': 'sect:f0', 'man,young,sect,sword': 'sect:m', 'woman,young,sect,sword': 'sect:f' };
FK.LOOKSTR = LOOKSTR;
let nTok = 0;
FK.resolve = function (who, look) {
  if (who && LK[who]) return who;
  if (look && LOOKSTR[look]) return LOOKSTR[look];
  if (!look) return null;
  const key = 'tok:' + look;
  if (LK[key]) return key;
  if (nTok >= 12) return null;          // palette guard: unknown looks beyond 12 stay on the folk rig
  try { LK[key] = fromTokens(look, nTok); nTok++; return key; } catch (e) { return null; }
};
FK.keys = () => Object.keys(LK);
// palette: 16 slots × vec4 (rgb, shading model + .1 × variant); slot 15 = body measurements for the FS patterns
const MODEL = { cloth: 0, skin: 1, hair: 2, silk: 3, metal: 4, gauze: 5, emis: 6 };
function palette(d, S, out, o) {
  const c = d.col || {}, R = d.robe || {}, silk = R.silk || [];
  const set = (i, h, m) => { const v = hex(h); out[o + i * 4] = v[0]; out[o + i * 4 + 1] = v[1]; out[o + i * 4 + 2] = v[2]; out[o + i * 4 + 3] = m; };
  set(0, c.skin || (S.b.fem ? '#F6DACB' : '#EBC6AE'), MODEL.skin); set(1, c.hair || '#1C1418', MODEL.hair);
  { const h = hex(c.hair || '#1C1418'), l = (h[0] + h[1] + h[2]) / 3; if (l < .16) { const k = .7 * (1 - l / .16) + .25; for (let i = 0; i < 3; i++) out[o + 4 + i] = lerp(h[i], [.165, .141, .22][i], k); } }   // fix F11: blue-black, never pure black
  set(2, c.outer || '#8A8A8A', silk.indexOf('outer') >= 0 ? MODEL.silk : MODEL.cloth); set(3, c.inner || '#B0B0B0', silk.indexOf('inner') >= 0 ? MODEL.silk : MODEL.cloth);
  set(4, c.under || '#F4F0EC', silk.indexOf('under') >= 0 ? MODEL.silk : MODEL.cloth); set(5, c.trim || '#605060', R.trimModel || MODEL.cloth); set(6, c.sash || '#6A5A70', MODEL.cloth);
  set(7, c.silver || '#C8CCD8', MODEL.metal); set(8, c.gold || '#C89A40', MODEL.metal); set(9, c.wood || '#6A4A30', MODEL.cloth); set(10, c.dark || '#2A2428', MODEL.cloth);
  set(11, c.accent || '#C04050', MODEL.cloth); set(12, c.pibo || '#F0D0E0', MODEL.gauze); set(13, c.steel || '#C8D0DA', MODEL.metal); set(14, c.emis || '#9FE8FF', MODEL.emis);
  out[o + 60] = S.yWaist; out[o + 61] = S.ySh; out[o + 62] = S.b.sw; out[o + 63] = S.yNk;
}

// ====================================================================================================
// 5. face atlas: 9 faces × 4 expressions (paint, top half) + tint masks (bottom half: r iris, g brows, b blush)
// ====================================================================================================
const FACE_DEF = [
  { id: 'F1', fem: 1, ex: 25, ew: 16, eh: 14, lash: 3.3, wing: .5, brow: 1.8, bArc: 3, bTilt: 0, mw: 4.5, lip: '#D86A78', blush: 1, lower: 1 },
  { id: 'F2', fem: 1, ex: 25, ew: 16, eh: 11, lash: 3.2, wing: .7, brow: 1.8, bArc: 1, bTilt: .8, mw: 4.2, lip: '#C85C68', blush: .6, lower: 1, sharp: 1 },
  { id: 'F3', fem: 1, ex: 25, ew: 16, eh: 12.5, lash: 3.6, wing: 1.3, brow: 1.7, bArc: 2.5, bTilt: -.4, mw: 4.6, lip: '#C83C5C', blush: .7, lower: 1, shadow: 'rgba(150,80,190,.45)' },
  // men (fix F10): brows set level / inner ends down (determined), not raised — the "pained" tilt is only drawn in the hurt row
  { id: 'M1', ex: 25, ew: 15, eh: 10.8, lash: 3.2, wing: .2, brow: 3.6, bArc: .8, bTilt: 2.2, mw: 5, lip: '#A86A60', blush: 0, sharp: 1 },
  { id: 'M2', ex: 25, ew: 14, eh: 9, lash: 3.4, wing: 0, brow: 4.6, bArc: .2, bTilt: 3.2, mw: 6, lip: '#946058', blush: 0, stub: 1, sharp: 1, jaw: 1 },
  { id: 'M2s', ex: 25, ew: 14, eh: 9, lash: 3.4, wing: 0, brow: 4.6, bArc: .2, bTilt: 3.2, mw: 6, lip: '#946058', blush: 0, stub: 1, sharp: 1, scar: 1, jaw: 1 },
  { id: 'M3', ex: 25, ew: 13.5, eh: 7.2, lash: 3, wing: 0, brow: 3.6, bArc: .2, bTilt: 1.4, mw: 5.5, lip: '#946058', blush: 0, stub: 1, lid: 1 },
  { id: 'E', ex: 25, ew: 12.5, eh: 4.4, lash: 2.6, wing: 0, brow: 4.2, bArc: -2, bTilt: 3, mw: 5, lip: '#9A6A60', blush: 0, old: 1 },
  { id: 'B', ex: 25, ew: 15, eh: 13.5, lash: 3, wing: 0, brow: 2.8, bArc: 2, bTilt: .6, mw: 5, lip: '#B0605A', blush: .8, freck: 1, grin: 1 },
  { id: 'M4', ex: 25, ew: 15.5, eh: 9.4, lash: 3.5, wing: .45, brow: 3.5, bArc: 1.6, bTilt: 3.4, mw: 4.6, lip: '#A86A60', blush: 0, sharp: 1, lid: .5, smirk: 1 }   // haughty (慕容凌霄)
];
function paintAtlas() {
  const C = 128, cv = document.createElement('canvas'); cv.width = C * NFACE; cv.height = C * 8;
  const x = cv.getContext('2d'); x.lineCap = 'round'; x.lineJoin = 'round';
  x.fillStyle = '#000'; x.fillRect(0, C * 4, cv.width, C * 4);
  const R = (cx, cy, rx, ry, a) => { x.beginPath(); x.ellipse(cx, cy, Math.max(.1, rx), Math.max(.1, ry), a || 0, 0, TAU); };
  for (let fi = 0; fi < NFACE; fi++) for (let row = 0; row < 4; row++) for (const mask of [0, 1]) {
    const o = FACE_DEF[fi], ox = fi * C + C / 2, oy = row * C + C / 2 + (mask ? C * 4 : 0);
    x.save(); x.beginPath(); x.rect(fi * C + 1, row * C + 1 + (mask ? C * 4 : 0), C - 2, C - 2); x.clip();
    const closed = row === 1, pain = row === 2, smile = row === 3;
    const eh = o.eh * (pain ? .55 : smile ? .8 : 1), ey = oy + 2;
    if (mask) x.globalCompositeOperation = 'lighter';
    // blush (mask b)
    if (mask && o.blush) for (const s of [-1, 1]) { const g = x.createRadialGradient(ox + s * 27, oy + 22, 1, ox + s * 27, oy + 22, 13); g.addColorStop(0, `rgba(0,0,${Math.round(255 * o.blush)},1)`); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(ox - 64, oy - 64, 128, 128); }
    for (const s of [-1, 1]) {
      const cx = ox + s * o.ex, w = o.ew;
      if (!mask && o.shadow && !closed) { const g = x.createRadialGradient(cx, ey - eh * .6, 1, cx, ey - eh * .6, w * 1.5); g.addColorStop(0, o.shadow); g.addColorStop(1, 'rgba(150,80,190,0)'); x.fillStyle = g; R(cx, ey - eh * .7, w * 1.45, eh * 1.2); x.fill(); }
      if (closed) {   // closed / blinking: one curved lash line
        if (!mask) { x.strokeStyle = '#2a1418'; x.lineWidth = o.lash; x.beginPath(); x.moveTo(cx - s * w * 1.05, ey); x.quadraticCurveTo(cx, ey + eh * .55, cx + s * w * 1.1, ey - (o.fem ? 2 : 0)); x.stroke(); if (o.fem) { x.lineWidth = 1.2; x.beginPath(); x.moveTo(cx + s * w * .5, ey + 3); x.lineTo(cx + s * w * .62, ey + 6); x.stroke(); } }
      } else {
        // white, iris (grey ramp, tinted by mask r), pupil, highlights, upper lash line
        x.save(); R(cx, ey, w, eh); x.clip();
        if (!mask) { x.fillStyle = '#fbf5f2'; x.fillRect(cx - w, ey - eh, w * 2, eh * 2); }
        const ix = cx + s * w * .06 + (pain ? -s * 2 : 0), ir = w * (o.old ? .6 : .62), iry = Math.max(eh * 1.02, ir * 1.08);
        if (!mask) {
          const g = x.createLinearGradient(0, ey - iry, 0, ey + iry); g.addColorStop(0, '#202020'); g.addColorStop(.45, '#707070'); g.addColorStop(1, '#e8e8e8');
          x.fillStyle = g; R(ix, ey + eh * .12, ir, iry); x.fill();
          x.fillStyle = '#100a0c'; R(ix, ey + eh * .2, ir * .42, iry * .46); x.fill();
          x.fillStyle = 'rgba(30,20,25,.35)'; x.fillRect(cx - w, ey - eh, w * 2, eh * .45);
        } else { x.fillStyle = '#ff0000'; R(ix, ey + eh * .12, ir, iry); x.fill(); }
        x.restore();
        if (!mask) {
          x.fillStyle = '#ffffff'; R(ix - w * .24, ey - eh * .3, w * .24, Math.max(1.8, eh * .28)); x.fill(); x.globalAlpha = .75; R(ix + w * .24, ey + eh * .42, w * .08, w * .08); x.fill(); x.globalAlpha = 1;
          const top = ey - eh * (o.lid ? 1 - .3 * o.lid : 1.0);
          x.strokeStyle = '#1e1014'; x.lineWidth = o.lash; x.beginPath(); x.moveTo(cx - s * w * 1.05, ey + eh * .15); x.quadraticCurveTo(cx - s * w * .2, top - eh * .5, cx + s * w * (1.05 + o.wing * .25), ey - eh * (.25 + o.wing * .35)); x.stroke();
          if (o.wing) { x.lineWidth = o.lash * .55; x.beginPath(); x.moveTo(cx + s * w * .95, ey - eh * .25); x.lineTo(cx + s * w * (1.25 + o.wing * .2), ey - eh * (.6 + o.wing * .25)); x.stroke(); }
          if (o.lid === 1) { x.lineWidth = 1.3; x.strokeStyle = 'rgba(90,50,50,.55)'; x.beginPath(); x.moveTo(cx - s * w * .9, ey - eh * 1.1); x.quadraticCurveTo(cx, ey - eh * 1.9, cx + s * w, ey - eh * 1.1); x.stroke(); x.beginPath(); x.moveTo(cx - s * w * .7, ey + eh * 1.6); x.quadraticCurveTo(cx, ey + eh * 2.2, cx + s * w * .8, ey + eh * 1.5); x.stroke(); }
          if (o.lower) { x.lineWidth = 1.1; x.strokeStyle = 'rgba(110,50,60,.55)'; x.beginPath(); x.moveTo(cx - s * w * .55, ey + eh * 1.02); x.quadraticCurveTo(cx + s * w * .2, ey + eh * 1.2, cx + s * w * .85, ey + eh * .7); x.stroke(); }
          if (o.old) { x.lineWidth = 1.1; x.strokeStyle = 'rgba(110,70,60,.5)'; for (let i = 0; i < 2; i++) { x.beginPath(); x.moveTo(cx + s * w * 1.1, ey + i * 3); x.lineTo(cx + s * w * 1.5, ey - 2 + i * 5); x.stroke(); } }
        }
      }
      // brows (mask g): soft arch for women, heavy straight for men, drooping long for the elder; pained = inner ends up
      const by = ey - o.eh - (o.fem ? 8 : 7), tilt = pain ? Math.min(o.bTilt, 0) - 5 : o.bTilt, bw = o.brow;
      x.strokeStyle = mask ? '#00ff00' : 'rgba(40,26,28,1)'; x.lineWidth = bw;
      x.beginPath(); x.moveTo(cx - s * w * .8, by + tilt); x.quadraticCurveTo(cx + s * w * .1, by - o.bArc - (pain ? -2 : 0), cx + s * w * 1.15, by - tilt * .4 + (o.old ? 6 : 1)); x.stroke();
      if (o.old) { x.lineWidth = bw * .7; x.beginPath(); x.moveTo(cx + s * w * 1.1, by + 5); x.quadraticCurveTo(cx + s * w * 1.5, by + 10, cx + s * w * 1.55, by + 17); x.stroke(); }
      if (!mask && o.scar && s > 0) { x.strokeStyle = 'rgba(120,42,48,.92)'; x.lineWidth = 3.4; x.beginPath(); x.moveTo(cx - 5, by - 11); x.lineTo(cx + 8, ey + 12); x.stroke(); x.strokeStyle = 'rgba(225,150,140,.7)'; x.lineWidth = 1.1; x.beginPath(); x.moveTo(cx - 4, by - 10); x.lineTo(cx + 7, ey + 11); x.stroke(); }
    }
    if (!mask) {
      // nose tick, mouth by expression; stubble / freckles / wrinkles
      x.strokeStyle = 'rgba(150,90,80,.6)'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(ox - 1, oy + 23); x.lineTo(ox + 1.5, oy + 25.5); x.stroke();
      const my = oy + 41, mw = o.mw;
      x.strokeStyle = o.lip; x.lineWidth = o.fem ? 2 : 1.8;
      if (pain) { x.fillStyle = '#5a2a2e'; R(ox, my + 1, mw * .9, 2.6); x.fill(); x.stroke(); }
      else if (smile || o.grin) { x.fillStyle = '#7a3036'; x.beginPath(); x.moveTo(ox - mw * 1.3, my - 1); x.quadraticCurveTo(ox, my + (o.grin ? 8 : 6), ox + mw * 1.3, my - 1); x.closePath(); x.fill(); if (o.grin) { x.fillStyle = '#fff'; x.fillRect(ox - mw * .8, my - .5, mw * 1.6, 2); } }
      else if (o.smirk) { x.beginPath(); x.moveTo(ox - mw, my + .6); x.quadraticCurveTo(ox, my + 1.2, ox + mw * 1.1, my - 1.8); x.stroke(); }
      else { x.beginPath(); x.moveTo(ox - mw, my); x.quadraticCurveTo(ox, my + 1.6, ox + mw, my - .2); x.stroke(); if (o.fem) { x.fillStyle = o.lip; x.globalAlpha = .35; R(ox, my + 2.2, mw * .55, 1.3); x.fill(); x.globalAlpha = 1; } }
      if (o.stub) {      // stubble (fix F10): a soft jaw-shaped tint, no dots
        x.save(); x.beginPath(); x.rect(ox - 64, oy + 27, 128, 40); x.clip();
        const g = x.createRadialGradient(ox, oy + 30, 6, ox, oy + 34, 44); g.addColorStop(0, 'rgba(70,58,66,0)'); g.addColorStop(.5, 'rgba(70,58,66,.16)'); g.addColorStop(.85, 'rgba(70,58,66,.2)'); g.addColorStop(1, 'rgba(70,58,66,0)');
        x.fillStyle = g; R(ox, oy + 36, 40, 26); x.fill(); x.restore();
        x.fillStyle = 'rgba(70,58,66,.12)'; R(ox, my - 4, mw * 1.6, 2.6); x.fill();
      }
      if (o.jaw) { x.strokeStyle = 'rgba(150,100,90,.35)'; x.lineWidth = 1.2; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(ox + s * 30, oy + 26); x.quadraticCurveTo(ox + s * 26, oy + 44, ox + s * 12, oy + 52); x.stroke(); } }
      if (o.freck) { x.fillStyle = 'rgba(170,100,70,.55)'; for (let i = 0; i < 14; i++) { const s = i < 7 ? -1 : 1; x.beginPath(); x.arc(ox + s * (14 + hs('fk', i) * 18), oy + 16 + hs('fy', i) * 8, .9, 0, TAU); x.fill(); } }
      if (o.old) { x.strokeStyle = 'rgba(120,80,70,.4)'; x.lineWidth = 1.2; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(ox + s * 15, oy + 24); x.quadraticCurveTo(ox + s * 20, oy + 36, ox + s * 15, oy + 46); x.stroke(); } x.beginPath(); x.moveTo(ox - 12, oy - 31); x.lineTo(ox + 12, oy - 31); x.stroke(); }
    }
    x.restore(); x.globalCompositeOperation = 'source-over';
  }
  return cv;
}

// ====================================================================================================
// 6. shading: chrFS-matched anime two-tone (constants copied), silk / hair / metal / gauze / emissive models,
//    face decal (unit 7), FS cloth patterns from the bind position, ink outline (second pass, same program)
// ====================================================================================================
const VSRC = NF => `#define XF_NF ${NF}
layout(location=0) in vec3 aP; layout(location=1) in vec4 aN; layout(location=2) in uvec4 aB; layout(location=3) in vec2 aU; layout(location=4) in uvec4 aC;
layout(std140) uniform XfB { vec4 xfb[XF_NF*${FV}]; };
layout(std140) uniform XfPal { vec4 xfp[1024]; };
uniform float xfOut; uniform float xfOutK; uniform int xfMap[XF_NF];
out vec3 vW; out vec3 vN; out vec3 vR; out vec2 vU; out float vHem;
flat out vec4 vCol; flat out vec4 vGl; flat out vec4 vHA; flat out vec4 vIris; flat out vec4 vHair; flat out uint vFl;
void main(){
  int fi=xfMap[XF_DRAWID], o=fi*${FV};
  int b0=o+int(aB.x)*3, b1=o+int(aB.y)*3; float w=float(aB.z)/255.;
  vec4 r0=xfb[b0]*w+xfb[b1]*(1.-w), r1=xfb[b0+1]*w+xfb[b1+1]*(1.-w), r2=xfb[b0+2]*w+xfb[b1+2]*(1.-w);
  vec4 f1=xfb[o+${NB * 3 + 1}], f3=xfb[o+${NB * 3 + 3}], f4=xfb[o+${NB * 3 + 4}];
  uint fl=aC.y, ff=uint(f3.w+.5); int slot=int(aB.w);
  bool hide=((fl&32u)!=0u&&(ff&1u)==0u)||((fl&64u)!=0u&&(ff&2u)==0u)||((fl&128u)!=0u&&(ff&2u)!=0u);
  vec3 P=aP; float cl=float(aC.x)/255.;
  if(cl>0.){ float ph=float(fi)*1.37+f1.z*.71, g=.65+uWind.z*.8;
    P.x+=(sin(uTime*1.35+aP.y*2.6+ph)*.016+uWind.x*.012)*cl*g; P.z+=(sin(uTime*.95+aP.y*1.9+ph*1.3)*.012-.006)*cl*g; P.y+=sin(uTime*1.7+aP.x*9.+ph)*.004*cl; }
  vec4 p1=vec4(P,1.); vec3 wp=vec3(dot(r0,p1),dot(r1,p1),dot(r2,p1));
  vec3 n=aN.xyz;
  // squashed sleeve bones (21 / 22 scale their bind-Z column): inverse-transpose for the normal
  bool s0=aB.x==21u||aB.x==22u, s1=aB.y==21u||aB.y==22u;
  if(s0||s1){ float sq=(s0?aB.x:aB.y)==21u?f4.z:f4.w; n.z*=mix(1.,1./max(sq*sq,.06),s0?w:1.-w); }
  vec3 wn=normalize(vec3(dot(r0.xyz,n),dot(r1.xyz,n),dot(r2.xyz,n)));
  if(f4.y>.5) wp.y=max(wp.y,f4.x+.012);       // sit / kneel: cloth never sinks below the ground (hem pools)
  bool ol=xfOut>.5&&xfOut<1.5;
  if(ol){ if((fl&1u)!=0u) hide=true; float k=min(xfOutK*distance(wp,uCam),.018); if(aB.x==4u&&slot==0) k*=.5; wp+=wn*k; }
  vec4 pc=xfp[int(f1.z+.5)*16+slot];
  vCol=pc; vGl=xfb[o+${NB * 3}]; vHA=f1; vIris=xfb[o+${NB * 3 + 2}]; vHair=f3;
  vFl=fl|(uint(slot)<<8)|(aC.w<<16);
  vW=wp; vN=wn; vR=aP; vU=aU; vHem=float(aC.z);
  vec4 cp=uVP*vec4(wp,1.); if(ol) cp.z+=.00025*cp.w;
  gl_Position=hide?vec4(2.,2.,2.,1.):cp;
}`;
const FSRC = `${XX_SURFACE_FS}
in vec3 vW; in vec3 vN; in vec3 vR; in vec2 vU; in float vHem;
flat in vec4 vCol; flat in vec4 vGl; flat in vec4 vHA; flat in vec4 vIris; flat in vec4 vHair; flat in uint vFl;
layout(std140) uniform XfPal { vec4 xfp[1024]; };
uniform float xfOut; uniform float xrLamp; uniform sampler2D xfFace;
out vec4 o;
vec3 pal(int s){ return xfp[int(vHA.z+.5)*16+s].rgb; }
void main(){
  vec3 warp=dFdy(vW)*dFdx(vU.x)-dFdx(vW)*dFdy(vU.x);
  if(vW.y<uClipY) discard;
  uint fl=vFl&255u; int slot=int((vFl>>8)&255u), pat=int((vFl>>16)&255u);
  if(vHA.y<.995){ if(hash12(floor(gl_FragCoord.xy)+7.)>vHA.y) discard; }
  bool gz=(fl&4u)!=0u, gp=xfOut>1.5;      // gauze is drawn only in the blended third pass (fix F03)
  if(gz!=gp) discard;
  vec3 alb=vCol.rgb; float mdl=floor(vCol.w+.01);
  vec4 bp=xfp[int(vHA.z+.5)*16+15];      // yWaist, yShoulder, shoulder half-width, yNeck
  float sw=bp.z/.15;
  if(pat==1||pat==7){                    // 交領: left lapel over right, white under-collar in the V, trim bands
    float yW=bp.x, yN=bp.w, t=clamp((vR.y-yW)/(yN-yW),0.,1.), xl=mix(-.088,.034,pow(t,.85))*sw, xr=mix(.05,-.034,t)*sw, bw=.026*sw;
    if(vR.z>0.&&vR.y>yW-.01&&vR.y<yN+.05){
      if(vR.x<xl&&vR.x>xr) alb=(vR.x-xr<.014*sw||xl-vR.x<.014*sw)?pal(4):pal(3);
      else if(vR.x>=xl&&vR.x<xl+bw) alb=pal(5);
      else if(vR.x<=xr&&vR.x>xr-bw&&vR.x<xl) alb=pal(5);
    }
  }
  if(pat==7){                            // mended patches: few, irregular, low contrast, dashed stitching (fix F13)
    vec2 q=vR.xy*vec2(4.2,3.4)+vec2(vR.z>0.?0.:3.7,1.3); vec2 g=floor(q), f=fract(q); float h=hash12(g), h2=hash12(g+17.3);
    float x0=.16+.14*h2, x1=.84-.12*fract(h2*7.), y0=.2+.1*fract(h2*13.)+(f.x-.5)*.08, y1=.82-.1*fract(h2*29.)+(f.x-.5)*.06;
    if(h>.86&&f.x>x0&&f.x<x1&&f.y>y0&&f.y<y1){ alb=mix(alb,pal(3),.55); float e=min(min(f.x-x0,x1-f.x),min(f.y-y0,y1-f.y)); if(e<.03&&fract((f.x+f.y)*18.)<.55) alb*=.86; } }
  if(pat==2||pat==3||pat==6||pat==9){ if(vHem<3.6) alb=pal(5); else if(vHem<4.4) alb=mix(alb,pal(5),.35); }
  if(pat==3&&vHem>4.6&&vHem<11.){ float sc=7.2+2.2*abs(sin(vU.x*21.)); if(abs(vHem-sc)<.45) alb=pal(5); if(abs(vHem-sc+1.6)<.3) alb=mix(alb,pal(5),.6); }
  if(pat==6){ if(vHem>4.4&&vHem<10.){ float z=abs(fract(vU.x*11.)-.5)*2.; if(abs((vHem-4.4)/5.6-z)<.16) alb=pal(11); if(length(vec2(fract(vU.x*11.)-.5,(vHem-7.2)/9.))<.07) alb=pal(7); }
    if(slot==3&&vHem<3.6&&fract(vU.x*9.)<.42) alb=pal(7); }
  if(pat==4){                            // kasaya band over the left shoulder (diagonal cut) with 田相 lines and a gold border
    float x0=bp.z*1.1, y0=bp.y+.06, x1=-bp.z*.8, y1=bp.x-.12, ly=mix(y0,y1,clamp((x0-vR.x)/(x0-x1),0.,1.4)), dd=vR.y-ly;
    if(dd>.07||dd<-.25) discard;
    if(dd>.045||dd<-.225) alb=pal(5); else if(fract(vR.x*7.5)<.07||fract((vR.y+vR.x*.6)*6.)<.07) alb*=.7;
  }
  if(pat==9&&vHem>=4.4){ if(fract(vU.x*3.5)<.06||fract(vR.y*5.)<.06) alb*=.7; }
  if(pat==8){ float s=fract(vR.y*9.+vU.x*.3), b=smoothstep(0.,.18,s)*smoothstep(.62,.44,s); alb*=.95+.1*b; }      // leg wraps: wide, low-contrast spiral bands (fig R2-12, ±5 %)
  if(pat==10) alb*=mix(.92,.76,smoothstep(.45,1.,vU.y));                                          // neck: anime under-jaw shadow (fix F01)
  // face decal (atlas on unit 7): paint over skin, mask tints iris (r) and brows (g), blush (b)
  if((fl&2u)!=0u&&vU.x>0.&&vU.x<1.&&vU.y>0.&&vU.y<1.){
    vec2 uv=vec2((vIris.w+vU.x)/${NFACE}., (vHA.w+1.-vU.y)/8.);
    vec4 pn=texture(xfFace,uv), mk=texture(xfFace,uv+vec2(0.,.5));
    vec3 c=pn.rgb; float L=dot(c,vec3(.333));
    c=mix(c,vIris.rgb*(.22+1.25*L)+vec3(.03),mk.r);
    alb=mix(alb,c,pn.a);
    alb=mix(alb,vHair.rgb*.82+vec3(.02),mk.g*.95);
    alb=mix(alb,vec3(.98,.55,.62),mk.b*.32);
  }
  vec3 Ng=normalize(vN); vec3 V=normalize(uCam-vW); uint tierF=(uint(vHair.w+.5)>>2)&3u;
  if(xfOut>.5&&xfOut<1.5){ vec3 ec=mix(vec3(.10,.085,.16),alb*.30,.34); o=vec4(fog(ec*(uAmb*.6+uSunC*.5)+vGl.rgb*vGl.a*.18,vW),1.); return; }
  bool inside=dot(Ng,V)<0.; vec3 N=inside?-Ng:Ng; vec3 Hh=normalize(V+uL);
  float sh=treeSh1(vW,vec3(0,1,0));
  float soft=mdl==2.?.2:.15;
  float lt=min(dot(N,uL)*.5+.5,mix(.3,1.,sh)); float aa=fwidth(lt)+.01;
  float lit=mix(smoothstep(.47-aa,.52+aa,lt),1.,soft*.75);
  vec3 litC=alb*(uAmb*.42+uSunC*.80), shC=alb*(uAmb*1.22)*vec3(.93,.95,1.05)+alb*vec3(.05,.03,.04);
  vec3 col=mix(shC,litC,lit);
  float rim=pow(1.-max(dot(N,V),0.),4.); col+=mix(uHor,uZen,.4)*rim*.22*(1.-soft*.6);
  col+=uSunC*pow(max(dot(N,Hh),0.),40.)*.06*lit;
  if(mdl==1.){                           // skin (fix F01 / F08): soft two-tone, desaturated ambient + warm floor, shadow ≥ 70 % of lit, never blue
    vec3 aD=mix(vec3(dot(uAmb,vec3(.333))),uAmb,.4);
    float l2=mix(smoothstep(.44-aa,.56+aa,lt),1.,.34);
    if((fl&2u)!=0u&&vU.x>-.15&&vU.x<1.15&&vU.y>-.1) l2=mix(l2,1.,.78);      // fig R2-07: the face itself stays near-flat (no cel-shadow blotch on one cheek)
    vec3 lc=alb*(aD*.58+uSunC*.74)+alb*vec3(.10,.075,.065)+alb*xrLamp*vec3(.16,.1,.05);
    col=mix(lc*vec3(.84,.72,.74),lc,l2)+mix(uHor,uZen,.4)*rim*.05;
  }
  if(mdl==3.||mdl==5.){                  // silk (fix F02): bright white with the ref2 lilac / pink fade toward the hem, soft folds, no sparkle
    vec3 a3=min(alb,vec3(.92))*(1.-.15*uNight);
    float br=dot(a3,vec3(.333));
    if(vHem<200.&&br>.62&&!gz) a3=mix(a3,a3*.5+pal(12)*.5,(1.-smoothstep(2.,80.,vHem))*.55);
    if(inside) a3*=vec3(.7,.64,.8);
    float dif=smoothstep(-.30,.80,dot(N,uL))*mix(.30,1.,sh);
    if(vHem<200.&&tierF==0u){ float fo=sin(vU.x*41.)*.6+sin(vU.x*93.+1.7)*.4; dif*=1.+.13*fo*(1.-smoothstep(15.,110.,vHem)*.55); }
    col=a3*(uAmb*(.98+.22*N.y)+uSunC*.62*dif)+a3*vec3(.045,.035,.05);
    col+=uSunC*a3*pow(max(dot(N,Hh),0.),14.)*.18*dif;
    col+=vec3(1.,.66,.94)*pow(1.-max(dot(N,V),0.),3.)*.16*(.22+.6*dot(uAmb,vec3(.333)));
  } else if(inside) col*=.78;
  if(mdl==2.){                           // hair (fix F11): lilac sheen band + the anime "angel ring" on the crown
    float hb=exp(-pow((dot(N,Hh)-.84)*9.,2.)), hr=exp(-pow((dot(N,normalize(V+vec3(0.,1.25,0.)))-.9)*11.,2.))*smoothstep(.0,.4,N.y);
    vec3 tint=mix(vec3(.62,.56,.88),mix(uHor,uZen,.5),.3)*(uAmb*.5+uSunC*.6);
    col+=tint*(hb*.22+hr*.3)*(.4+.6*lit);
  }
  if(mdl==4.){ col+=uSunC*pow(max(dot(N,Hh),0.),24.)*.35*lit+alb*uZen*.18; }
  if(uSurface>.5&&tierF<2u){
    if(mdl==1.) col+=xsSkin(alb,N,V,sh);
    else if(mdl==3.||mdl==5.) col+=xsSilk(alb,N,V,warp,sh);
    else if(mdl==4.) col=xsMetal(alb,col,N,V,sh,.34,1.);
  }
  if(mdl==6.||(fl&16u)!=0u) col=alb*(1.1+.6*sin(uTime*6.+vR.y*20.)*.2)+vGl.rgb*vGl.a*.5;
  if(slot==11||slot==7||slot==8) col+=alb*xrLamp*.25;
  // boss glow (fix F09): cloth rims and metal only — skin, hair and the face stay natural; gold trim turns emissive
  if(slot>1&&vGl.a>0.){ float fr=pow(1.-max(dot(N,V),0.),2.5); col+=vGl.rgb*vGl.a*(slot==8||slot==5?.3+.9*fr:.05+1.2*fr); if(slot==8||slot==5) col+=alb*vGl.a*.35; }
  if(tierF==2u&&!gp) col*=1.-.38*pow(1.-max(dot(N,V),0.),2.);      // far tier: darker silhouette edge instead of the ink pass (fix F12)
  col=mix(col,vec3(1.,.92,.85),clamp(vHA.x,0.,1.)*.7);
  if(gp){ float a=(.34+.44*pow(1.-abs(dot(Ng,V)),2.))*mix(.3,1.,smoothstep(0.,11.,vHem))*(1.-.3*uNight); o=vec4(fog(col,vW),a*vHA.y); return; }      // fig R2-02: soft hems, lighter at night
  o=vec4(fog(col,vW),1.);
}`;
const G = { prog: null, vao: null, vbo: null, ibo: null, ubB: null, ubP: null, tex: null, md: null, NF: 24, stride: 0, vCap: 0, vUsed: 0, iCap: 0, iUsed: 0, nLook: 0 };
const PAL = new Float32Array(64 * 64);
let STAGE = null;
function programH(hdrV, hdrF, vs, fs, name) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, '#version 300 es\n' + hdrV + COMMON + vs, name + '.vs'));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, '#version 300 es\n' + hdrF + COMMON + fs, name + '.fs'));
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link ' + name + ': ' + gl.getProgramInfoLog(p));
  p.c = {}; p.name = name; p.u = n => (n in p.c) ? p.c[n] : (p.c[n] = gl.getUniformLocation(p, n));
  gl.useProgram(p); const a = p.u('uH'), b = p.u('uMask'), c = p.u('uRoad'), d = p.u('uTSM'); if (a) gl.uniform1i(a, 0); if (b) gl.uniform1i(b, 1); if (c) gl.uniform1i(c, 2); if (d) gl.uniform1i(d, 3);
  [['uField', 4], ['uTrample', 5], ['uCut', 6], ['uSceneC', 8], ['uSceneD', 9], ['uRefl', 10], ['uPM', 11], ['uDW', 12], ['uRW', 13]].forEach(([n, u]) => { const l = p.u(n); if (l) gl.uniform1i(l, u); });
  return p;
}
function glInit() {
  const t0 = now();
  const maxB = gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) || 16384, align = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) || 256;
  G.NF = Math.max(1, Math.min(24, Math.floor(maxB / (FV * 16))));
  G.stride = Math.ceil(G.NF * FV * 16 / align) * align;
  G.nBatch = Math.ceil(24 / G.NF);
  G.md = FK.cfg.noMultiDraw ? null : gl.getExtension('WEBGL_multi_draw');      // cfg.noMultiDraw: test the per-figure fallback
  const hv = G.md ? '#extension GL_ANGLE_multi_draw : require\n#define XF_DRAWID gl_DrawID\n' : 'uniform int xfDraw;\n#define XF_DRAWID xfDraw\n';
  G.prog = programH(hv, '', VSRC(G.NF), FSRC, 'xfFig');
  const p = G.prog;
  gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'XfB'), 0); gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'XfPal'), 1);
  gl.uniform1i(p.u('xfFace'), 7);
  STAGE = new Float32Array(G.nBatch * G.stride / 4);
  G.ubB = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, G.ubB); gl.bufferData(gl.UNIFORM_BUFFER, STAGE.byteLength, gl.DYNAMIC_DRAW);
  G.ubP = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, G.ubP); gl.bufferData(gl.UNIFORM_BUFFER, PAL.byteLength, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  G.vao = gl.createVertexArray(); allocVB(1 << 20); allocIB(1 << 19);
  // face atlas → unit 7 (scratch), mip-mapped
  const ta = now(), cv = paintAtlas();
  gl.activeTexture(gl.TEXTURE7); G.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, G.tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
  FK.stats.atlasMs = Math.round((now() - ta) * 10) / 10;
  FK.stats.multiDraw = !!G.md; FK.stats.batch = G.NF; FK.stats.ubo = maxB; FK.atlasCanvas = cv;
  FK.stats.initMs = Math.round(now() - t0);
}
function setupVAO() {
  gl.bindVertexArray(G.vao); gl.bindBuffer(gl.ARRAY_BUFFER, G.vbo);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.SHORT, true, 32, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_BYTE, 32, 20);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.HALF_FLOAT, false, 32, 24);
  gl.enableVertexAttribArray(4); gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_BYTE, 32, 28);
  for (let i = 0; i < 5; i++) gl.vertexAttribDivisor(i, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, G.ibo); gl.bindVertexArray(null);
}
function growBuf(kind, need) {
  const isV = kind === 'v', cap = isV ? G.vCap : G.iCap; if (need <= cap) return;
  let n = cap || (1 << 19); while (n < need) n *= 2;
  const nb = gl.createBuffer(), old = isV ? G.vbo : G.ibo, used = isV ? G.vUsed : G.iUsed;
  // WebGL typing: the first bind decides vertex vs index data, so type the new buffer on its own target first
  if (isV) { gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, n, gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, null); }
  else { gl.bindVertexArray(G.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, nb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, n, gl.STATIC_DRAW); gl.bindVertexArray(null); }
  gl.bindBuffer(gl.COPY_WRITE_BUFFER, nb);
  if (old && used) { gl.bindBuffer(gl.COPY_READ_BUFFER, old); gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, used); }
  gl.bindBuffer(gl.COPY_READ_BUFFER, null); gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
  if (old) gl.deleteBuffer(old);
  if (isV) { G.vbo = nb; G.vCap = n; } else { G.ibo = nb; G.iCap = n; }
  setupVAO(); FK.stats.vboKB = G.vCap >> 10; FK.stats.iboKB = G.iCap >> 10;
}
const allocVB = n => growBuf('v', n), allocIB = n => growBuf('i', n);
// f32 → f16 bits
const _f32 = new Float32Array(1), _u32 = new Uint32Array(_f32.buffer);
function f16(v) {
  _f32[0] = v; const x = _u32[0], s = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 127 + 15, m = x & 0x7fffff;
  if (e <= 0) return s; if (e >= 31) return s | 0x7bff; return s | (e << 10) | (m >>> 13);
}
// pack a built mesh into the shared buffers; returns the index blocks (byte offsets + counts)
function upload(M) {
  const nv = M.P.length / 3, ab = new ArrayBuffer(nv * 32), f = new Float32Array(ab), s16 = new Int16Array(ab), u8 = new Uint8Array(ab), u16 = new Uint16Array(ab);
  for (let i = 0; i < nv; i++) {
    const o = i * 8; f[o] = M.P[i * 3]; f[o + 1] = M.P[i * 3 + 1]; f[o + 2] = M.P[i * 3 + 2];
    s16[o * 2 + 6] = Math.round(clamp(M.N[i * 3], -1, 1) * 32767); s16[o * 2 + 7] = Math.round(clamp(M.N[i * 3 + 1], -1, 1) * 32767); s16[o * 2 + 8] = Math.round(clamp(M.N[i * 3 + 2], -1, 1) * 32767); s16[o * 2 + 9] = 0;
    const b = i * 32 + 20; u8[b] = M.B[i * 4]; u8[b + 1] = M.B[i * 4 + 1]; u8[b + 2] = M.B[i * 4 + 2]; u8[b + 3] = M.B[i * 4 + 3];
    u16[o * 2 + 12] = f16(M.U[i * 2]); u16[o * 2 + 13] = f16(M.U[i * 2 + 1]);
    const c = i * 32 + 28; u8[c] = M.C[i * 4]; u8[c + 1] = M.C[i * 4 + 1]; u8[c + 2] = M.C[i * 4 + 2]; u8[c + 3] = M.C[i * 4 + 3];
  }
  const v0 = G.vUsed / 32; allocVB(G.vUsed + ab.byteLength);
  gl.bindBuffer(gl.ARRAY_BUFFER, G.vbo); gl.bufferSubData(gl.ARRAY_BUFFER, G.vUsed, ab); gl.bindBuffer(gl.ARRAY_BUFFER, null); G.vUsed += ab.byteLength;
  // consistent winding: every triangle counter-clockwise about its averaged vertex normal (the outline pass culls front faces)
  for (const L of M.I) for (let t = 0; t < L.length; t += 3) {
    const a = L[t] * 3, b = L[t + 1] * 3, c = L[t + 2] * 3, P = M.P, N = M.N;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    if (gx * (N[a] + N[b] + N[c]) + gy * (N[a + 1] + N[b + 1] + N[c + 1]) + gz * (N[a + 2] + N[b + 2] + N[c + 2]) < 0) { const x = L[t + 1]; L[t + 1] = L[t + 2]; L[t + 2] = x; }
  }
  // index blocks: near, mid, far (opaque), nearOut, midOut, farOut (outline blocks skip no-outline triangles), gauze near / mid / far
  // (gauze triangles leave the opaque blocks: they are drawn alpha-blended in a third pass — fix F03)
  const blocks = [], isG = (L, i) => (M.C[L[i] * 4 + 1] & FL.GAUZE) !== 0;
  const pick = (L, g) => { const a = []; for (let i = 0; i < L.length; i += 3) if (isG(L, i) === g) a.push(L[i], L[i + 1], L[i + 2]); return a; };
  const lists = [pick(M.I[0], false), pick(M.I[1], false), pick(M.I[2], false)];
  const out = L => { const a = []; for (let i = 0; i < L.length; i += 3) if (!(M.C[L[i] * 4 + 1] & FL.NOOUT) && !(M.C[L[i + 1] * 4 + 1] & FL.NOOUT)) a.push(L[i], L[i + 1], L[i + 2]); return a; };
  lists.push(out(lists[0]), out(lists[1]), out(lists[2]), pick(M.I[0], true), pick(M.I[1], true), pick(M.I[2], true));
  let tot = 0; for (const L of lists) tot += L.length;
  const ia = new Uint32Array(tot); let k = 0;
  for (const L of lists) { blocks.push({ off: G.iUsed + k * 4, n: L.length }); for (const i of L) ia[k++] = v0 + i; }
  allocIB(G.iUsed + ia.byteLength);
  gl.bindVertexArray(G.vao); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, G.iUsed, ia); gl.bindVertexArray(null);
  G.iUsed += ia.byteLength;
  return blocks;
}

// ====================================================================================================
// 7. posing: line-by-line port of the town (FVS 0–17) and route (FIG_POSE 18–32) pose blocks + §3.4 channels,
//    crossfade, IK hands (bow / bowFist / cast / folded), springs, weapon hold states, expressions; CPU FK → UBO
// ====================================================================================================
const C_ = { tP: 0, tY: 1, hP: 2, hY: 3, aLp: 4, aRp: 5, aLr: 6, aRr: 7, lLp: 8, lRp: 9, sk: 10, dy: 11, fz: 12, fx: 13, eL: 14, eR: 15, wL: 16, wR: 17, kL: 18, kR: 19, ik: 20, hx: 21 };
const NCH = 22;
const POLE = { spear: 1, staff: 1, ironStaff: 1, ringStaff: 1 };
function poseEval(an, u, t, head, desc, c, ikm, cmb) {
  const old = desc.body === 'e', sin = Math.sin, cos = Math.cos, abs = Math.abs, max = Math.max, pole = !!POLE[(desc.gear || NOGEAR).weapon];
  let tP = old ? .16 : 0, tY = 0, hP = old ? -.12 : 0, hY = clamp(head, -1.1, 1.1), aLp = .05, aRp = .05, aLr = .06, aRr = -.06, lLp = 0, lRp = 0, sk = 0, dy = 0, fz = 0, fx = 0;
  let eL = .15, eR = .15, wL = 0, wR = 0, kL = -1, kR = -1, ik = 0, hx = 0, mode = 0;
  const wu = sst(0, .6, u), stk = sst(.6, .75, u), rc = sst(.75, 1.1, u);
  if (an < 17.5 || an > 98.5) {
    tP += sin(t * 1.7) * .018;
    if (an < .5 || an > 98.5) { aLp += sin(t * .9) * .03; aRp += sin(t * .9 + 1) * .03; hY += sin(t * .23) * .25; hx = sin(t * 2.5) * .012; tP += sin(t * 1.4) * .008;
      tP += desc.slouch || 0;
      if (old) { aLp = aRp = -.28; aLr = .22; aRr = -.22; eL = eR = .9; } else if (desc.idleHands === 'fold') { ik = 1; mode = 1; wL = wR = .25; } }
    else if (an < 1.5) { const w = sin(t * 6.4); lLp = w * .42; lRp = -w * .42; aLp = -w * .32; aRp = w * .32; dy = abs(cos(t * 6.4)) * .035; sk = w * .08; eL = .25 + max(0, -w) * .2; eR = .25 + max(0, w) * .2; }
    else if (an < 2.5) { aRp = .55 + .3 * sin(t * 2.3); aRr = -.25; hP += sin(t * 3.1) * .06; eR = .9 + .3 * sin(t * 2.3); hP += sin(t * 2.1) * .04; }
    else if (an < 3.5) { const b = sst(0, .4, sin(t * 1.1)); tP += .5 * b; hP += .1 * b; aLp = .55; aRp = .55; aLr = -.25; aRr = .25; ik = 1; mode = 2; wL = wR = 1.1; }
    else if (an < 4.5) { aRr = -2.5 + sin(t * 9) * .3; aRp = .2; eR = .6; }
    else if (an < 5.5) { const s = sin(t * 2.6); aRp = 1.2 + 1.1 * s; aLp = .4 + .4 * s; tY = s * .25; tP += .1; eR = .4; }
    else if (an < 6.5) { dy = -.5; lLp = 1.4; lRp = 1.4; sk = 1.2; tP += .55; aLp = 1 + .25 * sin(t * 3); aRp = 1 + .25 * sin(t * 3 + 1.5); kL = kR = 2.2; }
    else if (an < 7.5) { dy = -.62; lLp = 1.45; lRp = 1.45; sk = 1.25; aRp = 1.05 + .04 * sin(t * .7); aLp = .9; kL = kR = 1.6; }
    else if (an < 8.5) { aRp = .95 + .25 * sin(t * 1.4); aLp = .6; aLr = -.2; eR = .6; }
    else if (an < 9.5) { const s = Math.pow(abs(sin(t * 2.2)), .6); aRp = .3 + 2 * s; tP += .18 + .08 * s; aLp = .5; }
    else if (an < 10.5) { aLp = .7; aRp = .55; aLr = sin(t * 2) * .3; aRr = sin(t * 2) * .3; tP += .28; tY = sin(t * 2) * .2; }
    else if (an < 11.5) { const s = sin(t * 3.2); aRp = 1.5 * max(0, s) + .3; aLp = 1.5 * max(0, -s) + .3; tY = s * .3; lLp = .25; lRp = -.25; eL = eR = .5; }
    else if (an < 12.5) { const s = sin(t * 1.2); aRp = 1.1 + .5 * s; aLp = 1 + .5 * s; tP += .3 + .2 * s; }
    else if (an < 13.5) { dy = -.47; lLp = 1.5; lRp = 1.5; sk = 1.3; aLp = .6; aRp = .6 + .15 * max(0, sin(t * .8)); kL = kR = 1.5; eL = eR = .8; }
    else if (an < 14.5) { const s = sin(t * 2.5); tP += .85 + .08 * s; aLp = 1.3 + .3 * s; aRp = 1.3 - .3 * s; hP -= .3; }
    else if (an < 15.5) { aLp = .95; aRp = .95; aRr = -.12 + .08 * sin(t * 9); hP += .25; eL = eR = .9; }
    else if (an < 16.5) { hP += .25 * max(0, sin(t * 5)); }
    else { aLr = 2.6 + sin(t * 7) * .2; aRr = -2.6 - sin(t * 7) * .2; dy = abs(sin(t * 7)) * .05; eL = eR = .4; }
  } else {
    tP = 0; tY = 0; hP = 0; aLp = .05; aRp = .05; aLr = .06; aRr = -.06; lLp = 0; lRp = 0; sk = 0; dy = 0;
    const brr = sin(t * 1.9 + head) * .02;
    if (an < 18.5 && desc.restGuard) {      // on watch (山門 guardians, plaza files): upright, polearm grounded in the left hand / hands folded with the sword sheathed
      tP = .02; hY += sin(t * .21) * .12; hx = sin(t * 1.9) * .006; lLp = .06; lRp = -.06; kL = kR = .05;
      if (pole) { aLp = .42 + brr * .3; aLr = .34; eL = 1.25; wL = .2; aRp = .06; aRr = -.08; eR = .22; ik = 1; mode = 5; }    // shaft grounded beside the left foot, hand at shoulder height (fix F16)
      else if ((desc.gear || NOGEAR).sheath === 'hip') { ik = 1; mode = 4; wL = wR = .3; }                                   // both hands rest on the hilt at the left hip (fix F04)
      else { ik = 1; mode = 1; wL = wR = .25; }
    }
    else if (an < 18.5 && desc.guardOpen) {   // fig R2-05: open, haughty guard — blade lowered out to the side, sword-finger raised at the chest (no folded-arm lobes)
      aRp = .32 + brr; aRr = -.42; eR = .3; wR = -1.0; aLp = 1.0; aLr = .02; eL = 1.85; wL = -.3; lLp = .22; lRp = -.16; tY = .12; dy = -.03; tP = -.03; hP = -.06; hY -= .1; kL = .15; kR = .06; }
    else if (an < 18.5) { aRp = .95 + brr; aRr = -.32; aLp = .5; aLr = .14; lLp = .32; lRp = -.22; tY = -.3; dy = -.06; tP = .06; hY -= .2; eR = 1.0; eL = 1.35; wL = .5; kL = .25; kR = .1; }   // fig R2-09c: free arm ≈ 30° off the body, elbow bent
    else if (an < 19.5) { const w = sin(t * 10.5); lLp = w * .8; lRp = -w * .8; aLp = -w * .65; aRp = w * .65; dy = abs(cos(t * 10.5)) * .07; tP = .2; sk = w * .12; eL = eR = 1.4; kL = .2 + max(0, w) * 1.1 + max(0, -w) * .5; kR = .2 + max(0, -w) * 1.1 + max(0, w) * .5; }
    else if (an < 20.5) { aRp = lerp(lerp(.95, 1.25, wu), .35, stk); aRp = lerp(aRp, .95, rc); aRr = lerp(lerp(-.32, -1.35, wu), -.18, stk); aRr = lerp(aRr, -.32, rc); tY = -.3 + .55 * wu - 1.0 * stk + .45 * rc; tP = .06 + .25 * stk * (1 - rc); lLp = .32 + .35 * stk * (1 - rc); lRp = -.22 - .2 * stk * (1 - rc); fz = .35 * stk * (1 - rc); aLp = .55; aLr = .38; dy = -.06;
      eR = lerp(lerp(1.0, 1.15, wu), .15, stk); eR = lerp(eR, 1.0, rc); wR = 1.1 * wu * (1 - stk); kL = .2 + .5 * stk * (1 - rc); eL = 1.1; }
    else if (an < 21.5) { aRp = lerp(lerp(.95, .35, wu), 1.6, stk); aRp = lerp(aRp, .95, rc); aRr = -.3 + .15 * stk; tY = -.3 + .5 * wu - .75 * stk + .25 * rc; tP = .06 + .2 * stk * (1 - rc); lLp = .32 + .6 * stk * (1 - rc); lRp = -.22 - .35 * stk * (1 - rc); fz = .65 * stk * (1 - rc) - .12 * wu * (1 - stk); aLp = .3; aLr = .9 * stk * (1 - rc) + .3; dy = -.06 - .08 * stk * (1 - rc);
      eR = lerp(lerp(1.0, 1.6, wu), 0, stk); eR = lerp(eR, 1.0, rc); kL = .2 + .7 * stk * (1 - rc); kR = .05; eL = .4; }
    else if (an < 22.5) { aRp = 1.55 * wu; aRr = -1.25 * wu; tY = -.6 * wu * (1 - stk) + TAU * stk * (1 - rc); aLp = .4; aLr = 1.1 * wu; dy = -.1 * wu + .12 * stk * (1 - rc); lLp = .3; lRp = -.3; if (u > .75) { aRp = lerp(1.55, .95, rc); aRr = lerp(-1.25, -.32, rc); tY = -.3 * rc; } eR = eL = .1; }
    else if (an < 23.5) { const pu = .5 + .5 * sin(u * 7); aLp = 1.35 + .08 * pu; aRp = 1.35 + .08 * pu; aLr = -.25; aRr = .25; hP = -.08; tP = -.05; lLp = .2; lRp = -.15; dy = -.03; ik = 1; mode = pole ? 6 : 3; wL = wR = .9; if (pole) { aLp = .5; aLr = .3; wL = .2; } }
    else if (an < 24.5) { const k = sin(clamp(u / .45, 0, 1) * PI); tP = .45 * k; dy = -.32 * k; lLp = 1.0 * k; lRp = .25 * k; aLp = .8 * k; aRp = .6 * k; fx = -.9 * k; tY = .3 * k; kL = 1.2 * k; kR = .6 * k; }
    else if (an < 25.5) { const k = Math.exp(-u * 5) * (1 - sst(0, .04, -u)); tP = -.38 * k; hP = -.35 * k; aLp = .5 * k + .1; aRp = .4 * k + .1; aLr = .5 * k; aRr = -.5 * k; fz = -.18 * k; dy = -.04 * k; eL = eR = .6; }
    else if (an < 26.5) { dy = -.47; lLp = 1.55; lRp = -.05; sk = .9; tP = .18; hP = .15; aLp = .35; aRp = .85; aRr = -.15; kL = 1.6; kR = 1.55; eL = .3; eR = .2; }
    else if (an < 27.5) { aRp = 1.25; aRr = -.95; aLp = .78; aLr = .4; tP = -.08; lLp = .32; lRp = -.28; tY = -.15; dy = -.07; eR = 1.2; wR = .5; eL = 1.45; }    // fig R2-09b: bracing hand lower (sleeve below the chin)
    else if (an < 28.5) { const up = sin(clamp(u / .7, 0, 1) * PI); dy = 1.15 * up * (1 - stk); aRp = lerp(lerp(.9, 2.9, wu), .25, stk); aRp = lerp(aRp, .95, rc); aLp = lerp(1, 2.6, wu) * (1 - stk) + .4 * stk; lLp = .6 * up + .7 * stk * (1 - rc); lRp = .4 * up - .2 * stk; tP = .1 + .45 * stk * (1 - rc); sk = .4 * up; dy -= .22 * stk * (1 - rc); kL = kR = 1.4 * up + .6 * stk * (1 - rc); }
    else if (an < 29.5) { aRp = lerp(lerp(.4, -.9, wu), 1.7, stk); aRp = lerp(aRp, .5, rc); aRr = -.25; tY = .5 * wu - .9 * stk + .4 * rc; tP = .25 * stk * (1 - rc); lLp = .4 * stk; lRp = -.3 * stk; aLp = .9 * wu * (1 - stk) + .3; eR = lerp(1.3, .1, stk); }
    else if (an < 30.5) { const k = sst(0, .35, u); aLp = 1.22 * k + .05; aRp = 1.22 * k + .05; aLr = -.62 * k + .06; aRr = .62 * k - .06; tP = .5 * sst(.15, .6, u) * (1 - .15 * sst(2.4, 3.2, u)); hP = .22 * k;      /* fig R2-13: a readable bow, held */ ik = k; mode = 2; wL = wR = 1.1 * k; }
    else if (an < 31.5) { dy = -.76; lLp = 1.45; lRp = 1.25; sk = 1.25; tP = -.28; hP = .28 + .06 * sin(t * .8); aLp = -.55; aRp = -.5; aLr = .25; aRr = -.25; kL = 2.0; kR = 1.8; eL = eR = .3; }
    else { const s = abs(sin(t * 6)); aLr = 2.5 + .3 * s; aRr = -2.5 - .3 * s; dy = s * .08; hP = -.12; eL = eR = .3; }
  }
  if (cmb && (an === 1 || an === 19)) { const brr = sin(t * 1.9 + head) * .02; aRp = .95 + brr; aRr = -.32; aLp = .5; aLr = .14; eR = 1.0; eL = 1.35; wL = .5; wR = 0; tY = -.22; hY -= .15; ik = 0; }
  if (kL < 0) kL = max(0, -lLp) * .6 + .08; if (kR < 0) kR = max(0, -lRp) * .6 + .08;
  c[0] = tP; c[1] = tY; c[2] = hP; c[3] = hY; c[4] = aLp; c[5] = aRp; c[6] = aLr + .1; c[7] = aRr - .1; c[8] = lLp; c[9] = lRp; c[10] = sk; c[11] = dy; c[12] = fz; c[13] = fx;
  c[14] = eL; c[15] = eR; c[16] = wL; c[17] = wR; c[18] = kL; c[19] = kR; c[20] = ik; c[21] = hx;
  if (ikm) ikm[0] = mode;
}
// ---- 3×3 rotation helpers (row-major) ----
function mSet(m, o, a, b, c, d, e, f, g, h, i) { m[o] = a; m[o + 1] = b; m[o + 2] = c; m[o + 3] = d; m[o + 4] = e; m[o + 5] = f; m[o + 6] = g; m[o + 7] = h; m[o + 8] = i; }
const mI = (m, o) => mSet(m, o, 1, 0, 0, 0, 1, 0, 0, 0, 1);
const mX = (m, o, a) => { const c = Math.cos(a), s = Math.sin(a); mSet(m, o, 1, 0, 0, 0, c, -s, 0, s, c); };
const mY = (m, o, a) => { const c = Math.cos(a), s = Math.sin(a); mSet(m, o, c, 0, s, 0, 1, 0, -s, 0, c); };
const mZ = (m, o, a) => { const c = Math.cos(a), s = Math.sin(a); mSet(m, o, c, -s, 0, s, c, 0, 0, 0, 1); };
function mAx(m, o, x, y, z, a) { const c = Math.cos(a), s = Math.sin(a), t = 1 - c; mSet(m, o, t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c); }
const _mt = new Float32Array(9);
function mMul(a, ao, b, bo, o, oo) {     // o = a·b (o may alias a or b)
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) _mt[r * 3 + c] = a[ao + r * 3] * b[bo + c] + a[ao + r * 3 + 1] * b[bo + 3 + c] + a[ao + r * 3 + 2] * b[bo + 6 + c];
  for (let i = 0; i < 9; i++) o[oo + i] = _mt[i];
}
function mTMul(a, ao, b, bo, o, oo) {    // o = aᵀ·b
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) _mt[r * 3 + c] = a[ao + r] * b[bo + c] + a[ao + 3 + r] * b[bo + 3 + c] + a[ao + 6 + r] * b[bo + 6 + c];
  for (let i = 0; i < 9; i++) o[oo + i] = _mt[i];
}
function mLerpOrtho(a, ao, b, bo, t, o, oo) {   // blend two rotations, re-orthonormalise (Gram-Schmidt on rows)
  for (let i = 0; i < 9; i++) o[oo + i] = a[ao + i] + (b[bo + i] - a[ao + i]) * t;
  let x0 = o[oo], x1 = o[oo + 1], x2 = o[oo + 2], l = hyp(x0, x1, x2) || 1; x0 /= l; x1 /= l; x2 /= l;
  let y0 = o[oo + 3], y1 = o[oo + 4], y2 = o[oo + 5]; const d = x0 * y0 + x1 * y1 + x2 * y2; y0 -= d * x0; y1 -= d * x1; y2 -= d * x2; l = hyp(y0, y1, y2) || 1; y0 /= l; y1 /= l; y2 /= l;
  mSet(o, oo, x0, x1, x2, y0, y1, y2, x1 * y2 - x2 * y1, x2 * y0 - x0 * y2, x0 * y1 - x1 * y0);
}
const LR = new Float32Array(NB * 9), WR = new Float32Array(NB * 9), WT = new Float32Array(NB * 3);
const T1 = new Float32Array(9), T2 = new Float32Array(9), T3 = new Float32Array(9), IKU = new Float32Array(9), IKF = new Float32Array(9);
const ZB = [new Float32Array(9), new Float32Array(9)];
mZ(ZB[0], 0, -ARM_T); mZ(ZB[1], 0, ARM_T);
const XB = [[Math.cos(ARM_T), Math.sin(ARM_T), 0], [Math.cos(ARM_T), -Math.sin(ARM_T), 0]], DB = [[Math.sin(ARM_T), -Math.cos(ARM_T), 0], [-Math.sin(ARM_T), -Math.cos(ARM_T), 0]];
const ZB3 = [0, 1].map(s => { const x = XB[s], d = DB[s]; return [x[1] * d[2] - x[2] * d[1], x[2] * d[0] - x[0] * d[2], x[0] * d[1] - x[1] * d[0]]; });
const _n3 = new Float64Array(3), _e3 = new Float64Array(3), _m3 = new Float64Array(3), _tg = new Float64Array(4), NOGEAR = {}, NOGLOW = [0, 0, 0, 0];
// analytic 2-bone IK in the chest frame: writes the upper-arm rotation to IKU, the forearm hinge to IKF
function ik2(side, sx, sy, sz, tx, ty, tz, a, b, px, py, pz) {
  let dx = tx - sx, dy = ty - sy, dz = tz - sz; const d0 = hyp(dx, dy, dz) || 1; dx /= d0; dy /= d0; dz /= d0;
  const d = clamp(d0, Math.abs(a - b) + .01, a + b - .002);
  const ca = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  const pd = px * dx + py * dy + pz * dz; let vx = px - pd * dx, vy = py - pd * dy, vz = pz - pd * dz; const vl = hyp(vx, vy, vz) || 1; vx /= vl; vy /= vl; vz /= vl;
  const ex = (ca * dx + sa * vx), ey = (ca * dy + sa * vy), ez = (ca * dz + sa * vz);       // unit dir shoulder → elbow
  const Ex = sx + a * ex, Ey = sy + a * ey, Ez = sz + a * ez, Wx = sx + dx * d, Wy = sy + dy * d, Wz = sz + dz * d;
  let fx = Wx - Ex, fy = Wy - Ey, fz = Wz - Ez; const fd = fx * ex + fy * ey + fz * ez; fx -= fd * ex; fy -= fd * ey; fz -= fd * ez; const fl = hyp(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
  let nx = fy * ez - fz * ey, ny = fz * ex - fx * ez, nz = fx * ey - fy * ex; const nl = hyp(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
  const mx = ny * ez - nz * ey, my = nz * ex - nx * ez, mz = nx * ey - ny * ex;
  const xb = XB[side], db = DB[side], zb = ZB3[side];
  _n3[0] = nx; _n3[1] = ny; _n3[2] = nz; _e3[0] = ex; _e3[1] = ey; _e3[2] = ez; _m3[0] = mx; _m3[1] = my; _m3[2] = mz;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) IKU[r * 3 + c] = _n3[r] * xb[c] + _e3[r] * db[c] + _m3[r] * zb[c];
  const bend = PI - Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
  mAx(IKF, 0, xb[0], xb[1], xb[2], -bend);
}
function newState(seed) { return { c: new Float32Array(NCH), p: new Float32Array(NCH), an: -1, bt: 1, bd: .15, ikm: [0], ikMode: 0, ikModeP: 0, tier: 1, sp: new Float32Array(8), lx: 0, lz: 0, lyaw: 0, lt: -1, blink: 2 + (seed % 7) * .4, seed: seed || 1, d: 0, sqL: 1, sqR: 1, gnd: 0, hold: 'hand', fan: 0, expr: 0 }; }
FK.newState = newState;
const BLEND = { 25: .06, 26: .3, 31: .3 };
// pose one figure into the root-space bone arrays (LR/WR/WT); returns nothing; st carries crossfade / springs
function poseFig(f, L, st, T, dt, springs) {
  const d = L.d, S = L.S, J = S.J, c = st.c, an = f.anim | 0;
  if (an !== st.an) { if (st.an >= 0) { st.p.set(c); st.bt = 0; st.bd = BLEND[an] || .15; st.ikModeP = st.ikMode; } st.an = an; }
  const t = T + f.x * .37 + f.z * .21;
  poseEval(an, f.animT, t, f.head || 0, d, c, st.ikm, f.cmb === 1);
  if (st.ikm[0]) st.ikMode = st.ikm[0];
  if (st.bt < st.bd) { const k = sst(0, 1, st.bt / st.bd); for (let i = 0; i < NCH; i++) c[i] = st.p[i] + (c[i] - st.p[i]) * k; st.bt += dt; }
  if (c[20] < .001) st.ikMode = st.ikm[0] || st.ikMode;
  // fig R2-01: long closed robes clamp the stride (walk / run / guard / strikes) so the front foot stays near the hem
  if (L.longRobe && (an === 1 || (an >= 18 && an <= 24) || an === 27 || an === 29)) { c[8] *= .62; c[9] *= .62; }
  const dyK = S.yHip / .95, sp = st.sp;
  st.gnd = (an === 26 || an === 31 || an === 13 || an === 6 || an === 7 || c[11] < -.25) ? 1 : 0;
  // springs: hair pitch / roll, sleeve lag, skirt lag — driven by root velocity and yaw rate
  if (st.lt < 0) { st.lx = f.x; st.lz = f.z; st.lyaw = f.yaw; st.lt = 0; }
  if (springs && dt > 0) {
    const vx = (f.x - st.lx) / dt, vz = (f.z - st.lz) / dt, cy = Math.cos(f.yaw), sy = Math.sin(f.yaw), vf = clamp(vx * sy + vz * cy, -8, 8), vl = clamp(vx * cy - vz * sy, -8, 8);
    let yr = f.yaw - st.lyaw; while (yr > PI) yr -= TAU; while (yr < -PI) yr += TAU; yr = clamp(yr / dt, -6, 6);
    const tg = _tg; tg[0] = clamp(-vf * .07, -.55, .2) - (an === 19 ? .2 : 0); tg[1] = clamp(-yr * .06 - vl * .06, -.45, .45); tg[2] = clamp(-vf * .06, -.4, .15); tg[3] = clamp(-vf * .04, -.25, .1);
    // critically damped spring, closed form (stable at any dt — the software renderer runs at ~1 fps)
    const w = 10, ex = Math.exp(-w * dt);
    for (let i = 0; i < 4; i++) { const x0 = sp[i] - tg[i], v0 = sp[4 + i], j = (v0 + w * x0) * dt; sp[i] = tg[i] + (x0 + j) * ex; sp[4 + i] = (v0 - w * j) * ex; }
  } else if (!springs) { for (let i = 0; i < 8; i++) sp[i] *= .9; }
  st.lx = f.x; st.lz = f.z; st.lyaw = f.yaw;
  // local rotations
  mI(LR, 0);
  mY(T1, 0, c[1] * .35); mX(T2, 0, c[0] * .35 + (S.b.old ? .06 : 0)); mMul(T1, 0, T2, 0, LR, 9);
  mY(T1, 0, c[1] * .65); mX(T2, 0, c[0] * .65 + Math.sin(t * 1.6) * .012); mMul(T1, 0, T2, 0, LR, 18);
  mY(T1, 0, c[3] * .3); mX(T2, 0, c[2] * .3 + (S.b.old ? .05 : 0)); mMul(T1, 0, T2, 0, LR, 27);
  mY(T1, 0, c[3] * .7); mX(T2, 0, c[2] * .7); mMul(T1, 0, T2, 0, LR, 36);
  for (let s = 0; s < 2; s++) {        // arms (FK), elbows / wrists about the bind hinge axis
    const u = s ? 8 : 5, p = s ? c[5] : c[4], r = s ? c[7] : c[6], e = s ? c[15] : c[14], w = s ? c[17] : c[16], xb = XB[s];
    mZ(T1, 0, r); mX(T2, 0, -p); mMul(T1, 0, T2, 0, T3, 0); mMul(T3, 0, ZB[s], 0, LR, u * 9);
    mAx(LR, (u + 1) * 9, xb[0], xb[1], xb[2], -e); mAx(LR, (u + 2) * 9, xb[0], xb[1], xb[2], -w);
  }
  for (let s = 0; s < 2; s++) {        // legs: thigh pitch, knee, foot kept level
    const th = s ? 14 : 11, l = s ? c[9] : c[8], k = s ? c[19] : c[18];
    mX(T1, 0, -l); mZ(T2, 0, (s ? -1 : 1) * .02); mMul(T1, 0, T2, 0, LR, th * 9); mX(LR, (th + 1) * 9, k); mX(LR, (th + 2) * 9, (l - k) * .8);
  }
  mX(LR, 19 * 9, -(Math.max(0, c[8], c[9]) * .42 + c[10] * .72 - sp[3] * .6)); mX(LR, 20 * 9, -(Math.min(0, c[8], c[9]) * .42 + c[10] * .18 - sp[3] * .4));
  mX(T1, 0, sp[0] * .6); mZ(T2, 0, sp[1] * .6); mMul(T1, 0, T2, 0, LR, 18 * 9);
  // FK (root space), with the special bones solved in order
  const ikw = c[20], mode = st.ikMode;
  for (let i = 0; i < NB; i++) {
    const p = PAR[i], o = i * 9, ot = i * 3;
    if (i === 0) { for (let k = 0; k < 9; k++) WR[k] = LR[k]; WT[0] = J[0] + c[13] * dyK + c[21]; WT[1] = J[1] + c[11] * dyK; WT[2] = J[2] + c[12] * dyK; continue; }
    if (p < 0) continue;
    if ((i === 5 || i === 8) && ikw > .001 && mode) {      // IK hands (bow / bowFist / cast seal / folded at the sash)
      const s = i === 5 ? 0 : 1, P = L.ik[mode - 1], cx = J[6], cy2 = J[7], cz = J[8];
      if (P[12] & (1 << s)) {
        const q = s * 6;
        ik2(s, J[i * 3] - cx, J[i * 3 + 1] - cy2, J[i * 3 + 2] - cz, P[q], P[q + 1], P[q + 2], S.ua, S.fa, P[q + 3], P[q + 4], P[q + 5]);
        mLerpOrtho(LR, o, IKU, 0, ikw, LR, o); mLerpOrtho(LR, o + 9, IKF, 0, ikw, LR, o + 9);
      }
    }
    if (i === 17) { mTMul(WR, 4 * 9, WR, 2 * 9, T1, 0); mX(T2, 0, sp[0]); mZ(T3, 0, sp[1]); mMul(T2, 0, T3, 0, T2, 0); mMul(T1, 0, T2, 0, LR, o); }
    if (i === 21 || i === 22) mAx(LR, o, XB[i - 21][0], XB[i - 21][1], XB[i - 21][2], -sp[2]);      // sleeve lag spring (hinge)
    mMul(WR, p * 9, LR, o, WR, o);
    if (i === 21 || i === 22) {      // 廣袖 panel hangs: twist the sleeve frame about the forearm axis so its underside (bind −Z) faces the ground
      const fa = p * 9, db = DB[i - 21];
      const ax = WR[fa] * db[0] + WR[fa + 1] * db[1] + WR[fa + 2] * db[2], ay = WR[fa + 3] * db[0] + WR[fa + 4] * db[1] + WR[fa + 5] * db[2], az = WR[fa + 6] * db[0] + WR[fa + 7] * db[1] + WR[fa + 8] * db[2];
      const ux = -WR[fa + 2], uy = -WR[fa + 5], uz = -WR[fa + 8];                 // underside now
      let gx = ay * ax, gy = -1 + ay * ay, gz = ay * az; const gl2 = hyp(gx, gy, gz);   // world down ⊥ the forearm axis
      if (gl2 > .05) {
        gx /= gl2; gy /= gl2; gz /= gl2;
        const cr = (uy * gz - uz * gy) * ax + (uz * gx - ux * gz) * ay + (ux * gy - uy * gx) * az, dt2 = ux * gx + uy * gy + uz * gz;
        mAx(T1, 0, ax, ay, az, Math.atan2(cr, dt2) * .9 * sst(.05, .35, gl2)); mMul(T1, 0, WR, o, WR, o);
      }
      // forearm raised (block / cast / cheer): no "down" across the arm, the panel would stand out sideways as a star —
      // gather it against the forearm (squash the bind-Z column; leaf bone, nothing inherits the scale)
      let sq = Math.min(1 - .72 * sst(.25, .85, ay), 1 - .22 * sst(.55, .95, hyp(ax, az)));   // and a little shorter across the body (cast seal / bow)
      // fig R2-04: hands meeting at the sash / chest (fold, bow, seal) — short rounded sleeve mouths, no long V tips over the skirt
      if (mode >= 1 && mode <= 3 && ikw > .01) sq = Math.min(sq, 1 - .68 * clamp(ikw, 0, 1));
      // fig R2-09: elbow at / above the shoulder (block, raised strike, spear held high) — the sleeve falls back toward the shoulder
      { const ua = (p - 1) * 9, uy = WR[ua + 3] * db[0] + WR[ua + 4] * db[1] + WR[ua + 5] * db[2]; sq = Math.min(sq, 1 - .55 * sst(-.45, .2, uy)); }
      if (sq < .999) { WR[o + 2] *= sq; WR[o + 5] *= sq; WR[o + 8] *= sq; }
      if (i === 21) st.sqL = sq; else st.sqR = sq;
    }
    const jx = J[ot] - J[p * 3], jy = J[ot + 1] - J[p * 3 + 1], jz = J[ot + 2] - J[p * 3 + 2], q = p * 9;
    WT[ot] = WT[p * 3] + WR[q] * jx + WR[q + 1] * jy + WR[q + 2] * jz; WT[ot + 1] = WT[p * 3 + 1] + WR[q + 3] * jx + WR[q + 4] * jy + WR[q + 5] * jz; WT[ot + 2] = WT[p * 3 + 2] + WR[q + 6] * jx + WR[q + 7] * jy + WR[q + 8] * jz;
  }
  // weapon (bone 24) by hold state; flying sword (bone 23)
  const g = d.gear || NOGEAR, wp = g.weapon, combat = (an >= 18 && an <= 29) || an === 5 || an === 11 || (f.cmb === 1 && (an === 1 || an === 19 || an === 0));
  let hold = 'hand';
  if (wp) { if (an === 26 || an === 31) hold = 'ground'; else if (!combat || (an === 18 && d.restGuard) || (an === 23 && POLE[wp])) hold = POLE[wp] ? 'rest' : L.sheath ? 'sheath' : 'hand'; }
  st.hold = hold;
  const ow = 24 * 9, otw = 24 * 3;
  if (hold === 'hand') {
    const h = 10, q = h * 9, gx = DB[1][0] * .045 * S.k, gy = DB[1][1] * .045 * S.k, gz = .012;
    if (wp === 'whisk') mX(WR, ow, .14 * Math.sin(t * .5));      // fig R2-08: the 拂塵 is held handle-up, the horsehair tail drapes down past the hand
    else { mX(T1, 0, PI / 2); mMul(WR, q, T1, 0, WR, ow); }
    WT[otw] = WT[h * 3] + WR[q] * gx + WR[q + 1] * gy + WR[q + 2] * gz; WT[otw + 1] = WT[h * 3 + 1] + WR[q + 3] * gx + WR[q + 4] * gy + WR[q + 5] * gz; WT[otw + 2] = WT[h * 3 + 2] + WR[q + 6] * gx + WR[q + 7] * gy + WR[q + 8] * gz;
  } else if (hold === 'sheath') {
    const sx = L.sheath, b = sx.bone, q = b * 9, R = L.sheathR, ox = sx.T.o[0] - J[b * 3], oy = sx.T.o[1] - J[b * 3 + 1], oz = sx.T.o[2] - J[b * 3 + 2];
    mMul(WR, q, R, 0, WR, ow);
    WT[otw] = WT[b * 3] + WR[q] * ox + WR[q + 1] * oy + WR[q + 2] * oz; WT[otw + 1] = WT[b * 3 + 1] + WR[q + 3] * ox + WR[q + 4] * oy + WR[q + 5] * oz; WT[otw + 2] = WT[b * 3 + 2] + WR[q + 6] * ox + WR[q + 7] * oy + WR[q + 8] * oz;
  } else if (hold === 'rest') {
    // polearm upright, butt on the ground: in the left hand (rest / side-hold IK modes 5–6), or — when both hands are busy at the
    // chest (bowFist / bow / cast seal: IK modes 1–4) — propped beside the left foot instead of running through the face (QA F1 / F2)
    const h = 7, q = h * 9, gx = DB[0][0] * .045 * S.k, gy = DB[0][1] * .045 * S.k, busy = (st.ikMode >= 1 && st.ikMode <= 4) ? clamp(c[20], 0, 1) : 0;
    // fig R2-10: hands busy → the butt stands out by the foot and the shaft leans ≈ 9° into the crook of the left shoulder (contact, not balancing)
    const lean = Math.atan2(.2, Math.max(.5, S.ySh));
    mZ(WR, ow, lerp(-.05, lean, busy));
    const hx = WT[h * 3] + WR[q] * gx + WR[q + 1] * gy + .02, hz = WT[h * 3 + 2] + WR[q + 6] * gx + WR[q + 7] * gy + .02;
    WT[otw] = lerp(hx, S.shX + .06 + Math.tan(lean) * (S.ySh - L.butt), busy); WT[otw + 1] = L.butt; WT[otw + 2] = lerp(hz, .03, busy);
  } else { mY(T1, 0, .35); mX(T2, 0, PI / 2); mMul(T1, 0, T2, 0, WR, ow); WT[otw] = .42; WT[otw + 1] = .03; WT[otw + 2] = -.1; }
  // flying sword (prop): hovers behind the right shoulder, launches along the facing in atk1–atk3 strikes
  const op = 23 * 9, otp = 23 * 3, u = f.animT, stk = sst(.6, .75, u), rc = sst(.75, 1.1, u);
  if (an >= 20 && an <= 22 && stk * (1 - rc) > .01) { mX(WR, op, PI / 2); WT[otp] = -.15; WT[otp + 1] = S.ySh; WT[otp + 2] = .35 + 2.5 * stk * (1 - rc); }
  else { mZ(T1, 0, -.3); mX(T2, 0, .25); mMul(T1, 0, T2, 0, WR, op); WT[otp] = -(S.shX + .32); WT[otp + 1] = S.ySh + .28 + Math.sin(T * 1.3 * TAU) * .04; WT[otp + 2] = -.3; }
  st.fan = wp === 'fan' && (an === 29 || an === 20 || an === 21 || an === 22) && u > .55 && u < 1.15 ? 1 : 0;
  // expression row: 0 open, 1 closed, 2 pained, 3 smile; blink every 2–5 s for 120 ms
  let ex = an === 25 ? 2 : (an === 26 || an === 31) ? 1 : (an === 17 || an === 32) ? 3 : 0;
  if (!ex && FK.cfg.blink && springs && !d.restGuard) { st.blink -= dt; if (st.blink < 0) { if (dt < .08) ex = 1; if (st.blink < -.12 || dt >= .08) st.blink = 2 + hs('bl', st.seed + (T * 10 | 0)) * 3; } }
  st.expr = ex;
}
// write one figure's skin matrices (Root · W · T(−J)) and f0..f3 into the UBO staging array
function writeFig(f, L, st, base) {
  const J = L.S.J, s = f.scale || 1, cy = Math.cos(f.yaw) * s, sy = Math.sin(f.yaw) * s, X = f.x, Y = f.y, Z = f.z;
  for (let i = 0; i < NB; i++) {
    const o = i * 9, jx = J[i * 3], jy = J[i * 3 + 1], jz = J[i * 3 + 2];
    const tx = WT[i * 3] - (WR[o] * jx + WR[o + 1] * jy + WR[o + 2] * jz), ty = WT[i * 3 + 1] - (WR[o + 3] * jx + WR[o + 4] * jy + WR[o + 5] * jz), tz = WT[i * 3 + 2] - (WR[o + 6] * jx + WR[o + 7] * jy + WR[o + 8] * jz);
    const b = base + i * 12;
    // root rows: [cy 0 sy; 0 s 0; -sy 0 cy]
    STAGE[b] = cy * WR[o] + sy * WR[o + 6]; STAGE[b + 1] = cy * WR[o + 1] + sy * WR[o + 7]; STAGE[b + 2] = cy * WR[o + 2] + sy * WR[o + 8]; STAGE[b + 3] = cy * tx + sy * tz + X;
    STAGE[b + 4] = s * WR[o + 3]; STAGE[b + 5] = s * WR[o + 4]; STAGE[b + 6] = s * WR[o + 5]; STAGE[b + 7] = s * ty + Y;
    STAGE[b + 8] = -sy * WR[o] + cy * WR[o + 6]; STAGE[b + 9] = -sy * WR[o + 1] + cy * WR[o + 7]; STAGE[b + 10] = -sy * WR[o + 2] + cy * WR[o + 8]; STAGE[b + 11] = -sy * tx + cy * tz + Z;
  }
  const b = base + NB * 12, gl4 = f.gl || NOGLOW;
  STAGE[b] = gl4[0]; STAGE[b + 1] = gl4[1]; STAGE[b + 2] = gl4[2]; STAGE[b + 3] = gl4[3];
  STAGE[b + 4] = f.hit || 0; STAGE[b + 5] = f.alpha === undefined ? 1 : f.alpha; STAGE[b + 6] = L.pal; STAGE[b + 7] = st.expr || 0;
  STAGE[b + 8] = L.iris[0]; STAGE[b + 9] = L.iris[1]; STAGE[b + 10] = L.iris[2]; STAGE[b + 11] = L.face;
  STAGE[b + 12] = L.brow[0]; STAGE[b + 13] = L.brow[1]; STAGE[b + 14] = L.brow[2];
  STAGE[b + 15] = ((L.d.gear && L.d.gear.flying && gl4[3] > 0) ? 1 : 0) | (st.fan ? 2 : 0) | (st.tier << 2);
  STAGE[b + 16] = Y; STAGE[b + 17] = st.gnd ? 1 : 0; STAGE[b + 18] = st.sqL; STAGE[b + 19] = st.sqR;     // f4: ground clamp, sleeve squash
}

// ====================================================================================================
// 8. bake queue (time-sliced), LOD tiers, batched multi-draw (+ per-figure fallback), self-test, init
// ====================================================================================================
const BAKED = {}, QUEUE = [];
let BAKING = null;
function* bakeGen(key) {
  const d = LK[key], S = skel(d), M = new Mesh(), t0 = now();
  for (let l = 0; l < 3; l++) { M.L = l; for (const part of PARTS) { part(M, S, d, LQ[l]); yield; } }
  if (G.nLook >= 63) throw new Error('palette full');
  const blocks = upload(M), pal = G.nLook++;
  palette(d, S, PAL, pal * 64);
  gl.bindBuffer(gl.UNIFORM_BUFFER, G.ubP); gl.bufferSubData(gl.UNIFORM_BUFFER, pal * 256, PAL, pal * 64, 64); gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  const J = S.J, cy = J[7], cz = J[8], tp = [0, 0, 0];
  torsoAt(S, S.yWaist, tp); const fz = tp[1]; torsoAt(S, S.yCh, tp); const cz2 = tp[1];
  const sym = (x, y, z, sep, px, py, pz) => [x + sep, y, z, px, py, pz, x - sep, y, z, -px, py, pz, 3];
  const g = d.gear || {}, sx = sheathXf(S, d);
  const hO = sx && sx.bone === 0 ? sx.T.o : [torsoAt(S, S.yWaist, tp)[0] + .07, S.yWaist + .02, .07], hY = sx && sx.bone === 0 ? sx.T.Y : [0, -1, 0];
  const ik = [
    sym(0, S.yWaist - cy + .03, fz + .075, .045 * S.k, .9, -.35, -.25),         // 1 folded at the sash
    sym(0, S.ySh - cy - .11, cz2 + .2, .012, .85, -.55, -.1),                     // 2 bow / bowFist (hands meet at the chest)
    sym(0, S.ySh - cy - .05, cz2 + .24, .012, .8, -.5, .05),                      // 3 cast seal
    [hO[0] - .01 - hY[0] * .02, hO[1] - cy + .03 - hY[1] * .02, hO[2] + .03 - hY[2] * .02, .9, -.4, -.3,               // 4 hands on the hilt at the left hip (fix F04)
      hO[0] - .015 - hY[0] * .085, hO[1] - cy + .02 - hY[1] * .085, hO[2] + .035 - hY[2] * .085, -.5, -.6, -.6, 3],
    [S.shX + .1, S.ySh - cy - .2, .12, .8, -.5, -.3, 0, 0, 0, 0, 0, 0, 1],      // 5 polearm held upright at the left side, hand at chest height (fig R2-09d: no raised sleeve)
    [S.shX + .08, S.ySh - cy - .12, .14, .8, -.5, -.2, -.02, S.ySh - cy - .04, cz2 + .2, -.8, -.5, .05, 3]   // 6 cast with a staff: left hand on the shaft, right hand seal
  ];
  let sheathR = null; if (sx) { const T = sx.T; sheathR = new Float32Array([T.X[0], T.Y[0], T.Z[0], T.X[1], T.Y[1], T.Z[1], T.X[2], T.Y[2], T.Z[2]]); }
  const len = g.weapon === 'spear' ? 2.1 : g.weapon === 'ironStaff' ? 1.8 : 1.7;
  const hairC = hex((d.col || {}).hair || '#1C1418');
  const longRobe = !(d.robe && d.robe.legs) && ((d.robe && d.robe.layers) || []).some(l => l.hem === 'ankle' && !l.open);
  BAKED[key] = { key, d, S, blocks, pal, ik, sheath: sx, sheathR, butt: len * .45, longRobe, iris: hex(d.iris || '#3A2A20'), brow: d.whiteBrows ? [.9, .9, .88] : hairC, face: FACES[d.face] || 0,
    tris: [0, 1, 2].map(i => (blocks[i].n + blocks[6 + i].n) / 3), outTris: [blocks[3].n / 3, blocks[4].n / 3, blocks[5].n / 3], gauze: (blocks[6].n + blocks[7].n + blocks[8].n) > 0, verts: M.P.length / 3, ms: 0 };
  BAKED[key].ms = Math.round((now() - t0) * 10) / 10;
  if (FK.cfg.keepMesh) BAKED[key].M = { P: M.P.slice(), B: M.B.slice(), I0: M.I[0].slice() };
  FK.stats.looks = Object.keys(BAKED).length; FK.stats.vboKB = G.vCap >> 10; FK.stats.iboKB = G.iCap >> 10;
}
FK.bake = function (key) { if (!key || (key in BAKED) || !LK[key] || QUEUE.indexOf(key) >= 0 || (BAKING && BAKING.key === key)) return; QUEUE.push(key); };
FK._dbg = () => G;
FK._pose = function (key, an, u) { const L = BAKED[key]; if (!L) return null; const f = { id: 'dp', x: 0, y: 0, z: 0, yaw: 0, scale: 1, anim: an, animT: u, head: 0 }, st = newState(3); poseFig(f, L, st, 5, 1 / 60, false); return { WR: Array.from(WR), WT: Array.from(WT), J: Array.from(L.S.J) }; };
// tools: CPU-skin a baked look (needs cfg.keepMesh before the bake) → posed positions of the near-LOD vertices (+ slot, bones)
FK._skin = function (key, an, u) {
  const L = BAKED[key]; if (!L || !L.M) return null; FK._pose(key, an, u); const M = L.M, J = L.S.J, n = M.P.length / 3, out = new Float32Array(n * 3);
  const sk = (b, x, y, z, o) => { const R = b * 9, jx = x - J[b * 3], jy = y - J[b * 3 + 1], jz = z - J[b * 3 + 2]; o[0] = WT[b * 3] + WR[R] * jx + WR[R + 1] * jy + WR[R + 2] * jz; o[1] = WT[b * 3 + 1] + WR[R + 3] * jx + WR[R + 4] * jy + WR[R + 5] * jz; o[2] = WT[b * 3 + 2] + WR[R + 6] * jx + WR[R + 7] * jy + WR[R + 8] * jz; };
  const a = [0, 0, 0], b = [0, 0, 0];
  for (let i = 0; i < n; i++) { const x = M.P[i * 3], y = M.P[i * 3 + 1], z = M.P[i * 3 + 2], w = M.B[i * 4 + 2] / 255; sk(M.B[i * 4], x, y, z, a); sk(M.B[i * 4 + 1], x, y, z, b); for (let c = 0; c < 3; c++) out[i * 3 + c] = a[c] * w + b[c] * (1 - w); }
  return { P: out, B: M.B, I0: M.I0, n };
}; Object.defineProperty(FK, "_prog", { get: () => G.prog });
FK.flush = function () { pump(1e5); return FK.stats.looks; };      // tools / self-test: finish every queued bake now
FK.isBaked = key => !!(key && BAKED[key] && FK.ok);
FK.baked = BAKED;
function pump(budget) {
  if (!FK.ok || !G.prog) return;
  const t0 = now();
  try {
    while (now() - t0 < budget) {
      if (!BAKING) { const k = QUEUE.shift(); if (!k) break; BAKING = { key: k, g: bakeGen(k) }; }
      const r = BAKING.g.next(); if (r.done) BAKING = null;
    }
  } catch (e) { const k = BAKING && BAKING.key; BAKING = null; if (k) { (FK.badLooks || (FK.badLooks = {}))[k] = String(e && e.message || e); BAKED[k] = null; } XX.logErr('fig:bake:' + k, e); }
  FK.stats.bakeMs += now() - t0;
}
FK.init = function () {
  if (G.prog || !FK.ok) return !!G.prog;
  try { glInit(); FK.ready = true; return true; } catch (e) { fail('init', e); return false; }
};
let lastTick = -1;
FK.tick = function (dt) {
  if (!FK.ok || !G.prog) return;
  // ≤ 5 % of the real (wall-clock) frame, at least bakeSliceMs: the caller clamps dt to .1 s, so the slow-host budget is taken
  // from the wall clock between ticks (QA F6) — on a ~1 fps software host a slice is ≈ 50 ms and the looks finish in a few frames
  const w = now(), wd = lastTick < 0 ? 16 : w - lastTick; lastTick = w;
  if (QUEUE.length || BAKING) pump(Math.max(FK.cfg.bakeSliceMs, Math.min(60, Math.max((dt || 0) * 1000, wd) * .05)));
};
// ---- draw ----
const DL = [], TIERS = [[], [], []];
const MD = { cnt: new Int32Array(64), off: new Int32Array(64) }, MAPI = new Int32Array(64);
let lastT = -1;
const byD = (a, b) => a.fd - b.fd;
FK.draw = function (list, n, refl) {
  if (refl || !FK.ok || !G.prog || !n) return 0;
  try { return drawImpl(list, n); } catch (e) { fail('draw', e); return 0; }
};
function drawImpl(list, n) {
  const DBG = FK.cfg.dbg ? (FK.dbgLog = FK.dbgLog || []) : null, ck = DBG ? w => { const e = gl.getError(); if (e) DBG.push(w + ':' + e); } : null;
  if (ck) ck('pre');
  const st0 = now(), cfg = FK.cfg, cam = S.cam.pos, T = typeof time !== 'undefined' ? time : now() / 1000;
  const dt = lastT < 0 ? 0 : clamp(T - lastT, 0, .2); lastT = T;
  DL.length = 0;
  for (let i = 0; i < n; i++) { const f = list[i], L = f.fk && BAKED[f.fk.key]; if (!L) continue; if (!f.fk.st) f.fk.st = newState((hs(f.id || i, 3) * 1e6) | 0); f.fd = hyp(f.x - cam[0], f.y + 1.2 - cam[1], f.z - cam[2]); f.fk.L = L; DL.push(f); }
  if (!DL.length) return 0;
  DL.sort(byD);
  const qn = typeof qName !== 'undefined' ? qName : 'med', low = qn === 'low', med = qn === 'med';
  const lodNear = low ? Math.min(8, cfg.lodNear) : med ? Math.min(10, cfg.lodNear) : cfg.lodNear, nearMax = low ? Math.min(3, cfg.nearMax) : med ? Math.min(4, cfg.nearMax) : cfg.nearMax, hf = cfg.hystFar || 4;
  let nNear = 0, nMid = 0, nFar = 0;
  for (const f of DL) {      // tiers with hysteresis; at most nearMax at the near LOD
    const st = f.fk.st, h = cfg.hyst, d = f.fd;
    let t = st.tier;
    if (!st.d) t = d < lodNear ? 0 : d < cfg.lodMid ? 1 : 2;
    else if (t === 0) { if (d > lodNear + h) t = d > cfg.lodMid + hf ? 2 : 1; }
    else if (t === 1) { if (d < lodNear - h) t = 0; else if (d > cfg.lodMid + hf) t = 2; }
    else if (d < cfg.lodMid - hf) t = d < lodNear - h ? 0 : 1;
    if (t === 0 && nNear >= nearMax) t = 1;
    st.tier = t; st.d = 1;
    if (t === 0) nNear++; else if (t === 1) nMid++; else nFar++;
  }
  // pose + stage (one batch = NF figures; slots in batch order = gl_DrawID)
  const NF = G.NF, fstride = FV * 4, maxN = Math.min(DL.length, NF * G.nBatch);
  const tp = now();
  for (let i = 0; i < maxN; i++) {
    const f = DL[i], L = f.fk.L, st = f.fk.st, b = (i / NF) | 0, s = i % NF;
    poseFig(f, L, st, T, dt, cfg.springs && st.tier < 2);
    writeFig(f, L, st, b * G.stride / 4 + s * fstride);
  }
  FK.stats.poseMs = Math.round((now() - tp) * 100) / 100;
  const tu = now(), p = G.prog;
  gl.bindBuffer(gl.UNIFORM_BUFFER, G.ubB);
  const nb = Math.ceil(maxN / NF);
  gl.bufferSubData(gl.UNIFORM_BUFFER, 0, STAGE, 0, ((nb - 1) * G.stride / 4) + Math.min(NF, maxN - (nb - 1) * NF) * fstride);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  FK.stats.uploadMs = Math.round((now() - tu) * 100) / 100;
  if (ck) ck('ubo');
  gl.useProgram(p); setCommon(p);
  let lamp = 0; try { lamp = XX.town && XX.town.lamp ? XX.town.lamp() : 0; } catch (e) { }
  gl.uniform1f(p.u('xrLamp'), lamp);
  gl.uniform1f(p.u('xfOutK'), 1.9 * 2 * Math.tan(29 * PI / 180) / Math.max(1, rndH()));      // ≈ Claris' edge width (fix F07)
  gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, G.tex); gl.activeTexture(gl.TEXTURE0);
  gl.bindVertexArray(G.vao);
  gl.bindBufferRange(gl.UNIFORM_BUFFER, 1, G.ubP, 0, PAL.byteLength);
  gl.disable(gl.CULL_FACE);
  if (ck) ck('state');
  let draws = 0, tris = 0, anyG = false;
  const uD = G.md ? null : p.u('xfDraw'), uMap = p.u('xfMap');
  for (let i = 0; i < NF; i++) MAPI[i] = i;
  gl.uniform1iv(uMap, MAPI, 0, NF);
  // passes: 0 body, 1 ink outline (near / mid, + far above quality low — fix F12), 2 gauze (alpha-blended, back to front, depth write off — fix F03)
  const outFar = !low && !med && cfg.outlineFar !== false, outMid = cfg.outlineMidD || (med ? 26 : 1e9);
  for (let pass = cfg.dbgPass === 1 ? 1 : 0; pass < 3; pass++) {
    if (pass === 1 && !(cfg.outline && (G.md || !low))) continue;
    if (pass === 2) {
      let g = false; for (let i = 0; i < maxN; i++) if (DL[i].fk.L.gauze) { g = true; break; }
      if (!g) break;
      anyG = true; gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false);
    }
    gl.uniform1f(p.u('xfOut'), pass);
    if (pass === 1) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); }
    for (let b = 0; b < nb; b++) {
      const i0 = b * NF, i1 = Math.min(maxN, i0 + NF), cnt = i1 - i0;
      gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, G.ubB, b * G.stride, NF * FV * 16);
      if (pass === 2) { for (let i = 0; i < cnt; i++) MAPI[i] = cnt - 1 - i; gl.uniform1iv(uMap, MAPI, 0, NF); }      // farthest first
      for (let j = 0; j < cnt; j++) {
        const i = pass === 2 ? i1 - 1 - j : i0 + j, f = DL[i], L = f.fk.L, t = f.fk.st.tier;
        const blk = pass === 0 ? L.blocks[t] : pass === 2 ? L.blocks[6 + t] : (t < 2 || outFar) && (t === 0 || f.fd < outMid) ? L.blocks[3 + t] : null;
        MD.cnt[j] = blk ? blk.n : 0; MD.off[j] = blk ? blk.off : 0; if (blk) tris += blk.n / 3;
      }
      if (ck) ck('range');
      if (G.md) { G.md.multiDrawElementsWEBGL(gl.TRIANGLES, MD.cnt, 0, gl.UNSIGNED_INT, MD.off, 0, cnt); draws++; if (ck) ck('md'); }
      else for (let i = 0; i < cnt; i++) { if (!MD.cnt[i]) continue; gl.uniform1i(uD, i); gl.drawElements(gl.TRIANGLES, MD.cnt[i], gl.UNSIGNED_INT, MD.off[i]); draws++; }
      if (pass === 2) { for (let i = 0; i < NF; i++) MAPI[i] = i; gl.uniform1iv(uMap, MAPI, 0, NF); }
    }
    if (pass === 1) { gl.cullFace(gl.BACK); gl.disable(gl.CULL_FACE); }
  }
  if (anyG) { gl.disable(gl.BLEND); gl.depthMask(true); }
  gl.cullFace(gl.BACK); gl.disable(gl.CULL_FACE);
  gl.bindVertexArray(null);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, null); gl.bindBufferBase(gl.UNIFORM_BUFFER, 1, null);
  const s = FK.stats; s.drawn = maxN; s.near = nNear; s.mid = nMid; s.far = nFar; s.tris = tris; s.draws = draws; s.ms = Math.round((now() - st0) * 100) / 100;
  try { if (typeof stats !== 'undefined' && stats) { stats.draws = (stats.draws || 0) + draws; if ('tris' in stats) stats.tris += tris; } } catch (e) { }
  return maxN;
}
// ---- self-test (spec §10): bake all looks, tri budgets, NaN-free poses, IK hand contact, pose timing ----
FK.selfTest = function () {
  const R = { pass: true, errors: [], looks: {}, path: G.md ? 'multiDraw' : 'perFigure', batch: G.NF, ubo: FK.stats.ubo };
  const bad = m => { R.pass = false; R.errors.push(m); };
  try {
    if (!FK.ok) bad('figKit not ok');
    if (!G.prog && !FK.init()) { bad('init failed'); return R; }
    for (const k in LK) FK.bake(k);
    pump(60000);
    const BUD = [4200, 1350, 520];
    for (const k in LK) {
      const L = BAKED[k]; if (!L) { bad('not baked ' + k); continue; }
      R.looks[k] = { tris: L.tris, outline: L.outTris, verts: L.verts, ms: L.ms };
      L.tris.forEach((t, i) => { if (t > BUD[i]) bad(k + ' lod' + i + ' ' + t + ' > ' + BUD[i]); });
      const f = { id: 'st', x: 1, y: 0, z: 2, yaw: .3, scale: 1, anim: 0, animT: 0, head: 0, gl: [0, 0, 0, 0], hit: 0, alpha: 1 }, st = newState(7);
      for (let an = 0; an <= 32; an++) for (const u of [0, .3, .6, .7, .9, 1.2, 3]) {
        f.anim = an; f.animT = u; st.an = -1; st.bt = 1;
        poseFig(f, L, st, 12.3 + u, 1 / 60, true); writeFig(f, L, st, 0);
        for (let i = 0; i < FV * 4; i++) if (!isFinite(STAGE[i])) { bad(k + ' NaN anim ' + an + ' u ' + u); i = 1e9; }
        if ((an === 3 || an === 30 || (an === 23 && !POLE[(L.d.gear || NOGEAR).weapon])) && u >= 1.2) {     // bow / bowFist / cast → hands within 3 cm of each other
          const gap = hyp(WT[7 * 3] - WT[10 * 3], WT[7 * 3 + 1] - WT[10 * 3 + 1], WT[7 * 3 + 2] - WT[10 * 3 + 2]);
          R.looks[k]['gap' + an] = Math.round(gap * 1000) / 10;
          if (gap > .03) bad(k + ' hands apart ' + gap.toFixed(3) + ' anim ' + an);
        }
      }
    }
    const keys = Object.keys(BAKED), f = { id: 'pp', x: 0, y: 0, z: 0, yaw: 0, scale: 1, anim: 1, animT: .4, head: 0, gl: [0, 0, 0, 0], hit: 0, alpha: 1 }, sts = [];
    for (let i = 0; i < 24; i++) sts.push(newState(i));
    let best = 1e9;
    for (let rep = 0; rep < 40; rep++) { const t0 = now(); for (let i = 0; i < 24; i++) { const L = BAKED[keys[i % keys.length]]; f.anim = i % 33; poseFig(f, L, sts[i], 3 + rep * .016, 1 / 60, true); writeFig(f, L, sts[i], 0); } best = Math.min(best, now() - t0); }
    R.poseMs24 = Math.round(best * 1000) / 1000;
    // §10.1 cloth vs body: sleeve verts (bones 21 / 22 or the forearms) inside the torso and hair verts (17 / 18) inside the back,
    // measured in the chest frame against the bind torso section (> 1 cm deep = fail), in bow / cast / bowFist / folded idle
    R.clip = {};
    for (const k of ['雲裳', '玄松長老', '靜音', '慕容凌霄', '何素', 'disc:1']) {
      const L = BAKED[k]; if (!L) continue; const M = new Mesh(); M.L = 0; const S = L.S, d = L.d;
      for (const part of [bHair, bArms, bPibo]) part(M, S, d, LQ[0]);
      const f = { id: 'cl', x: 0, y: 0, z: 0, yaw: 0, scale: 1, anim: 0, animT: 0, head: 0 }, st = newState(5), tp = [0, 0, 0];
      let worst = 0, wAn = -1, wAt = null;
      for (const an of [0, 3, 23, 30]) {
        f.anim = an; f.animT = 1.5; st.an = -1; st.bt = 1; poseFig(f, L, st, 7, 1 / 60, false);
        const C = 2 * 9, cx = WT[6], cy = WT[7], cz = WT[8];
        for (let i = 0; i < M.P.length / 3; i++) {
          const b0 = M.B[i * 4], b1 = M.B[i * 4 + 1], w = M.B[i * 4 + 2] / 255, hair = b0 === 17 || b0 === 18 || b1 === 17 || b1 === 18, slv = b0 === 21 || b0 === 22 || b1 === 21 || b1 === 22;
          if (!hair && !slv) continue;
          const px = M.P[i * 3], py = M.P[i * 3 + 1], pz = M.P[i * 3 + 2], o = [0, 0, 0], q = [0, 0, 0];
          const sk = (bb, out) => { const R9 = bb * 9, jx = px - S.J[bb * 3], jy = py - S.J[bb * 3 + 1], jz = pz - S.J[bb * 3 + 2]; out[0] = WT[bb * 3] + WR[R9] * jx + WR[R9 + 1] * jy + WR[R9 + 2] * jz; out[1] = WT[bb * 3 + 1] + WR[R9 + 3] * jx + WR[R9 + 4] * jy + WR[R9 + 5] * jz; out[2] = WT[bb * 3 + 2] + WR[R9 + 6] * jx + WR[R9 + 7] * jy + WR[R9 + 8] * jz; };
          sk(b0, o); sk(b1, q); const wx = o[0] * w + q[0] * (1 - w) - cx, wy = o[1] * w + q[1] * (1 - w) - cy, wz = o[2] * w + q[2] * (1 - w) - cz;
          const lx = WR[C] * wx + WR[C + 3] * wy + WR[C + 6] * wz, ly = WR[C + 1] * wx + WR[C + 4] * wy + WR[C + 7] * wz, lz = WR[C + 2] * wx + WR[C + 5] * wy + WR[C + 8] * wz;   // chest-local (bind)
          const by = ly + S.J[7]; if (by < S.yWaist || by > S.ySh - .02) continue;
          torsoAt(S, by, tp); const rz = lz >= 0 ? tp[1] : tp[2], e = Math.hypot(lx / tp[0], (lz + .01) / rz);
          if (e < 1) { const depth = (1 - e) * Math.min(tp[0], rz); if (depth > worst) { worst = depth; wAn = an; wAt = [b0, b1, Math.round(w * 100), Math.round(lx * 100), Math.round(by * 100), Math.round(lz * 100), hair ? 'hair' : 'slv', Math.round(px * 100), Math.round(py * 100), Math.round(pz * 100), Math.round(WT[27] * 100), Math.round(WT[28] * 100), Math.round(WT[29] * 100), Math.round(cx * 100), Math.round(cy * 100), Math.round(cz * 100)]; } }
        }
      }
      R.clip[k] = { cm: Math.round(worst * 1000) / 10, anim: wAn, at: wAt };
      if (worst > .01) bad(k + ' cloth inside the torso ' + (worst * 100).toFixed(1) + ' cm (anim ' + wAn + ')');
    }
    R.stats = Object.assign({}, FK.stats);
  } catch (e) { bad(String(e && e.stack || e)); }
  return R;
};
