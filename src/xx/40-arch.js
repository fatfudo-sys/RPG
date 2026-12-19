// 40-arch.js — 雲夢仙宗 architecture: procedural Chinese immortal-sect buildings (own mesh builder + shader),
// placed at XX.world.sites / XX.world.stairs. Public contract: docs/modules/arch.md
//
// Everything static is meshed once at XX.onReady into ONE vertex/index buffer, split into per-building chunks
// (frustum + distance culled, one drawElements each). Collision goes through XX.colliders, walkable surfaces
// through a single XX.groundFns entry. Lantern light points are exported as XX.arch.lights[].

const XX = window.XX;
if (!XX) return;

const A = XX.arch = {
  ready: false,
  lights: [],            // {x,y,z,r,color:[r,g,b],k,kind,always}   world-space light points (lanterns, braziers, runes)
  chunks: [],            // {name,i0,n,x,y,z,r,far,refl,site}
  buildings: [],         // {id,kind,name,x,y,z,yaw,r,h}             what was built (for map / quests)
  cfg: {
    enabled: true,
    lampMin: 0,          // floor for the lantern factor (0..1); lanterns follow XX.atmo.lamp
    lampGain: 1,         // emissive multiplier
    halos: true,         // additive glow sprites on light points (drawFxLate)
    haloGain: .62,       // [visual] was 1: at quality high the halos + bloom lit whole stone lanterns
    blobs: true,         // soft contact shadows around building footprints (drawFxLate, screen-space; med+ quality)
    pools: true,         // screen-space light pools around lanterns (drawFxLate; med+ quality, 'force' = always)
    poolGain: 1.25, poolRadius: 5.5, poolDist: 110,   // [integration] 2 -> 1.25: with the post bloom the pools clipped stone lanterns and rails to white at night
    drawDist: 1,         // multiplier on per-chunk far distances
    occFirst: true,      // [perf] main pass: draw right after the terrain (engine hook 4a) as an early-Z occluder
    rim: 1
  },
  stats: { tris: 0, verts: 0, chunks: 0, colliders: 0, lights: 0, drawn: 0 }
};

const PI = Math.PI, TAU = PI * 2, hyp = Math.hypot;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const H = (x, z) => { try { return hAt(x, z); } catch (e) { return 0; } };

// ====================================================================================================
// 1. mesh builder
// ====================================================================================================
const VSZ = 32, MAXV = 680000, MAXI = 1500000;   // [XX town] MAXV 520 k -> 680 k (the town shares the buffer; CPU copy freed after upload)
let AB = new ArrayBuffer(MAXV * VSZ), F = new Float32Array(AB), B = new Uint8Array(AB), I8 = new Int8Array(AB);
let IX = new Uint32Array(MAXI), nv = 0, ni = 0, overflow = false;

// current transform (affine, uniform scale): world = m * local + t
let T = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], x: 0, y: 0, z: 0, k: 1, yaw: 0 };
const tStack = [];
// current material state
let cR = 1, cG = 1, cB = 1, cE = 0, cM = 0, cP1 = 0, cP2 = 0, cAO = 1;
let bx0 = 1e9, by0 = 1e9, bz0 = 1e9, bx1 = -1e9, by1 = -1e9, bz1 = -1e9;
let rnd = XX.rng ? XX.rng(4040) : Math.random;

function mul3(a, b) {
  return [a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8]];
}
// local frame: +Z = forward (sin yaw, cos yaw), +X = left (cos yaw, -sin yaw), +Y up  (engine convention)
function sub(x, y, z, yaw, fn, o) {
  const c = Math.cos(yaw || 0), s = Math.sin(yaw || 0);
  let r = [c, 0, s, 0, 1, 0, -s, 0, c];
  if (o && o.tx) { const a = Math.cos(o.tx), b = Math.sin(o.tx); r = mul3(r, [1, 0, 0, 0, a, -b, 0, b, a]); }
  if (o && o.tz) { const a = Math.cos(o.tz), b = Math.sin(o.tz); r = mul3(r, [a, -b, 0, b, a, 0, 0, 0, 1]); }
  const sc = (o && o.scale) || 1;
  if (sc !== 1) for (let i = 0; i < 9; i++) r[i] *= sc;
  const m = T.m, n = {
    m: mul3(m, r),
    x: T.x + m[0] * x + m[1] * y + m[2] * z, y: T.y + m[3] * x + m[4] * y + m[5] * z, z: T.z + m[6] * x + m[7] * y + m[8] * z,
    k: T.k * sc, yaw: T.yaw + (yaw || 0)
  };
  tStack.push(T); T = n;
  try { fn(); } finally { T = tStack.pop(); }
}
const W3 = [0, 0, 0];
function toW(x, y, z) {
  const m = T.m;
  W3[0] = T.x + m[0] * x + m[1] * y + m[2] * z; W3[1] = T.y + m[3] * x + m[4] * y + m[5] * z; W3[2] = T.z + m[6] * x + m[7] * y + m[8] * z;
  return W3;
}
function V(x, y, z, nx, ny, nz, u, v, ao) {
  if (nv >= MAXV) { overflow = true; return 0; }
  const m = T.m, o = nv * 8, b = nv * VSZ + 20, ik = 127 / T.k;
  const wx = T.x + m[0] * x + m[1] * y + m[2] * z, wy = T.y + m[3] * x + m[4] * y + m[5] * z, wz = T.z + m[6] * x + m[7] * y + m[8] * z;
  F[o] = wx; F[o + 1] = wy; F[o + 2] = wz; F[o + 3] = u; F[o + 4] = v;
  I8[b] = (m[0] * nx + m[1] * ny + m[2] * nz) * ik; I8[b + 1] = (m[3] * nx + m[4] * ny + m[5] * nz) * ik; I8[b + 2] = (m[6] * nx + m[7] * ny + m[8] * nz) * ik;
  I8[b + 3] = clamp((ao === undefined ? cAO : ao * cAO), 0, 1) * 127;
  B[b + 4] = cR; B[b + 5] = cG; B[b + 6] = cB; B[b + 7] = cE; B[b + 8] = cM; B[b + 9] = cP1; B[b + 10] = cP2; B[b + 11] = 0;
  if (wx < bx0) bx0 = wx; if (wx > bx1) bx1 = wx; if (wy < by0) by0 = wy; if (wy > by1) by1 = wy; if (wz < bz0) bz0 = wz; if (wz > bz1) bz1 = wz;
  return nv++;
}
function Q(a, b, c, d) { if (ni + 6 > MAXI) { overflow = true; return; } IX[ni++] = a; IX[ni++] = b; IX[ni++] = c; IX[ni++] = a; IX[ni++] = c; IX[ni++] = d; }
function TRI(a, b, c) { if (ni + 3 > MAXI) { overflow = true; return; } IX[ni++] = a; IX[ni++] = b; IX[ni++] = c; }

// colour / material state
function col(c, jit) {
  let j = 1; if (jit) j = 1 + (rnd() - .5) * 2 * jit;
  cR = clamp(c[0] * j, 0, 1) * 255; cG = clamp(c[1] * j, 0, 1) * 255; cB = clamp(c[2] * j, 0, 1) * 255;
}
function mat(id, p1, p2) { cM = id; cP1 = clamp(p1 || 0, 0, 255); cP2 = clamp(p2 || 0, 0, 255); }
function emis(e) { cE = clamp(e, 0, 1) * 255; }
function ao(a) { cAO = a; }
function style(c, m, jit, p1, p2) { col(c, jit); mat(m || 0, p1, p2); cE = 0; }

// quad p0,p1 (bottom) p2,p3 (top), auto normal; uv rect; ao for the two edges
function face(p0, p1, p2, p3, u0, v0, u1, v1, aoA, aoB) {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  let bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
  if (bx * bx + by * by + bz * bz < 1e-10) { bx = p2[0] - p0[0]; by = p2[1] - p0[1]; bz = p2[2] - p0[2]; }
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = hyp(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  if (u0 === undefined) { u0 = 0; v0 = 0; u1 = hyp(ax, ay, az); v1 = hyp(bx, by, bz); }
  const a = V(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, aoA), b = V(p1[0], p1[1], p1[2], nx, ny, nz, u1, v0, aoA),
    c = V(p2[0], p2[1], p2[2], nx, ny, nz, u1, v1, aoB), d = V(p3[0], p3[1], p3[2], nx, ny, nz, u0, v1, aoB);
  Q(a, b, c, d);
}
// axis-aligned (local) box: centre x,z; y0..y1
function box(cx, y0, cz, sx, sy, sz, o) {
  o = o || {}; const hx = sx / 2, hz = sz / 2, y1 = y0 + sy, a0 = o.ao0, a1 = o.ao1, us = o.us || 1, vs = o.vs || 1;
  const x0 = cx - hx, x1 = cx + hx, z0 = cz - hz, z1 = cz + hz;
  face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, sx * us, sy * vs, a0, a1);
  face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 0, 0, sz * us, sy * vs, a0, a1);
  face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, sx * us, sy * vs, a0, a1);
  face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], 0, 0, sz * us, sy * vs, a0, a1);
  if (!o.noTop) face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0, 0, sx * us, sz * us, a1, a1);
  if (o.bot) face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, 0, sx * us, sz * us, a0, a0);
}
// surface of revolution, profile [[r,y],...] bottom -> top
function lathe(x, y, z, prof, n, o) {
  o = o || {}; const ph = o.phase || 0;
  for (let j = 0; j < prof.length - 1; j++) {
    const r0 = prof[j][0], y0 = prof[j][1], r1 = prof[j + 1][0], y1 = prof[j + 1][1];
    let nr = y1 - y0, ny = -(r1 - r0); const l = hyp(nr, ny) || 1; nr /= l; ny /= l;
    const base = nv, rr = Math.max(r0, r1), a0 = o.ao ? o.ao(j, 0) : undefined, a1 = o.ao ? o.ao(j, 1) : undefined;
    for (let i = 0; i <= n; i++) {
      const a = ph + i / n * TAU, sx = Math.sin(a), cz = Math.cos(a);
      V(x + sx * r0, y + y0, z + cz * r0, sx * nr, ny, cz * nr, i / n * TAU * rr, y0, a0);
      V(x + sx * r1, y + y1, z + cz * r1, sx * nr, ny, cz * nr, i / n * TAU * rr, y1, a1);
    }
    for (let i = 0; i < n; i++) { const a = base + i * 2; Q(a, a + 2, a + 3, a + 1); }
  }
}
function cyl(x, y, z, r0, r1, h, n, o) { lathe(x, y, z, [[r0, 0], [r1, h], [0, h]], n || 8, o); }
// box section swept along a 3D polyline (section sits ON the line: width w, height h upwards)
function sweep(pts, w, h, o) {
  o = o || {}; const n = pts.length; if (n < 2) return; const sec = []; let len = 0; const L = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = hyp(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let sx = tz, sy = 0, sz = -tx; let sl = hyp(sx, sz); if (sl < 1e-3) { sx = 1; sz = 0; sl = 1; } sx /= sl; sz /= sl;   // side = up x t
    let ux = ty * sz - tz * sy, uy = tz * sx - tx * sz, uz = tx * sy - ty * sx;                                     // up' = t x side
    if (o.vert) { ux = 0; uy = 1; uz = 0; }
    const k = o.taper ? o.taper(i / (n - 1)) : 1, hw = w * .5 * k, hh = h * k, p = pts[i], d = o.drop ? -hh : 0;
    sec.push([[p[0] - sx * hw + ux * d, p[1] + uy * d, p[2] - sz * hw + uz * d], [p[0] + sx * hw + ux * d, p[1] + uy * d, p[2] + sz * hw + uz * d],
      [p[0] + sx * hw + ux * (hh + d), p[1] + uy * (hh + d), p[2] + sz * hw + uz * (hh + d)], [p[0] - sx * hw + ux * (hh + d), p[1] + uy * (hh + d), p[2] - sz * hw + uz * (hh + d)]]);
    if (i) { len += hyp(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]); L.push(len); }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = sec[i], b = sec[i + 1];
    for (let f = 0; f < 4; f++) { if (f === 0 && !o.bot) continue; const g = (f + 1) % 4; face(a[f], a[g], b[g], b[f], L[i], 0, L[i], 1, f === 0 ? o.aoB : undefined, f === 0 ? o.aoB : undefined); }
  }
  if (!o.noCap) { const a = sec[0], b = sec[n - 1]; face(a[1], a[0], a[3], a[2]); face(b[0], b[1], b[2], b[3]); }
}

// polygons (local xz), corner order such that side 0 faces +Z for ngon
function rectPoly(cx, cz, hx, hz) { return [[cx + hx, cz + hz], [cx + hx, cz - hz], [cx - hx, cz - hz], [cx - hx, cz + hz]]; }  // side 3 = front (+Z)
function ngon(N, R, cx, cz) { const p = []; for (let k = 0; k < N; k++) { const a = (k + .5) * TAU / N; p.push([(cx || 0) + R * Math.sin(a), (cz || 0) + R * Math.cos(a)]); } return p; }
function polyInfo(p) {
  const n = p.length; let cx = 0, cz = 0; for (const q of p) { cx += q[0]; cz += q[1]; } cx /= n; cz /= n;
  const nrm = [], len = [];
  for (let k = 0; k < n; k++) {
    const a = p[k], b = p[(k + 1) % n]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = hyp(dx, dz) || 1e-6; dx /= l; dz /= l;
    let nx = dz, nz = -dx; if (nx * ((a[0] + b[0]) / 2 - cx) + nz * ((a[1] + b[1]) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
    nrm.push([nx, nz, dx, dz]); len.push(l);
  }
  return { n, cx, cz, nrm, len };
}
function offsetPoly(p, d) {
  const I = polyInfo(p), out = [];
  for (let k = 0; k < I.n; k++) {
    const a = I.nrm[(k + I.n - 1) % I.n], b = I.nrm[k], dot = a[0] * b[0] + a[1] * b[1], f = d / Math.max(1 + dot, .2);
    out.push([p[k][0] + (a[0] + b[0]) * f, p[k][1] + (a[1] + b[1]) * f]);
  }
  return out;
}
// vertical or slanted band around a polygon: y0 (offset out0) -> y1 (offset out1)
function band(p, y0, y1, out0, out1, o) {
  o = o || {}; const a = out0 ? offsetPoly(p, out0) : p, b = out1 ? offsetPoly(p, out1) : p, n = p.length;
  for (let k = 0; k < n; k++) {
    if (o.skip && o.skip(k)) continue;
    const k1 = (k + 1) % n, len = hyp(b[k1][0] - b[k][0], b[k1][1] - b[k][1]);
    let u1 = len, v1 = y1 - y0;
    if (o.unit) { u1 = Math.max(1, Math.round(len / o.unit)); v1 = 1; }
    if (o.vnorm) v1 = 1;
    face([a[k][0], y0, a[k][1]], [a[k1][0], y0, a[k1][1]], [b[k1][0], y1, b[k1][1]], [b[k][0], y1, b[k][1]], 0, 0, u1, v1, o.ao0, o.ao1);
  }
}
function polyTop(p, y) {   // fan cap
  const I = polyInfo(p), c = V(I.cx, y, I.cz, 0, 1, 0, I.cx, I.cz), b = nv;
  for (const q of p) V(q[0], y, q[1], 0, 1, 0, q[0], q[1]);
  for (let k = 0; k < p.length; k++) TRI(c, b + k, b + (k + 1) % p.length);
}

// ---- chunks -----------------------------------------------------------------------------------------
let chunk = null;
function beginChunk(name, o) {
  endChunk(); o = o || {};
  chunk = { name, i0: ni, n: 0, far: o.far || 700, refl: !!o.refl, x: 0, y: 0, z: 0, r: 0 };
  if (o.farLow) chunk.farLow = o.farLow;   // [XX town] far distance at quality low
  bx0 = by0 = bz0 = 1e9; bx1 = by1 = bz1 = -1e9;
}
function endChunk() {
  if (!chunk) return;
  chunk.n = ni - chunk.i0;
  if (chunk.n > 0) {
    chunk.x = (bx0 + bx1) / 2; chunk.y = (by0 + by1) / 2; chunk.z = (bz0 + bz1) / 2;
    chunk.r = hyp(bx1 - bx0, by1 - by0, bz1 - bz0) / 2 + .5;
    A.chunks.push(chunk);
  }
  chunk = null;
}

// ---- collision / ground registries (world space, derived from the current transform) ------------------
const GP = [];      // ground prims
const SP = [];      // stair paths
let nCol = 0;
let GPT = GP;       // [XX town] ground-prim target list (kit.groundTarget redirects gRamp / gBox / gCirc into a builder's own list)
let colTag = null;  // [XX town] extra field stamped on colliders (e.g. 'town' -> {town:1})
let lightNoPool = false;   // [XX town] lights registered while set get pool:false (halo only, no screen-space pool)
function tagCol(c) { if (colTag) c[colTag] = 1; return c; }
function wy(y) { return T.y + T.k * y; }
function colCircle(x, z, r, y0, y1) {
  const w = toW(x, 0, z); XX.colliders.push(tagCol({ x: w[0], z: w[2], r: r * T.k, bot: wy(y0), top: wy(y1), arch: 1 })); nCol++;
}
function colBox(x, z, hw, hd, a, y0, y1) {
  const w = toW(x, 0, z); XX.colliders.push(tagCol({ x: w[0], z: w[2], hw: hw * T.k, hd: hd * T.k, yaw: T.yaw + (a || 0), bot: wy(y0), top: wy(y1), arch: 1 })); nCol++;
}
// oriented walkable rect; ya at local -hd end, yb at +hd end; n>0 = stepped; arch = parabolic rise in the middle
function gRamp(x, z, hw, hd, a, ya, yb, n, arch) {
  const w = toW(x, 0, z), yaw = T.yaw + (a || 0);
  GPT.push({ x: w[0], z: w[2], c: Math.cos(yaw), s: Math.sin(yaw), hw: hw * T.k, hd: hd * T.k, ya: wy(ya), yb: wy(yb), n: n || 0, arch: (arch || 0) * T.k, r2: (hw * hw + hd * hd) * T.k * T.k + .01 });
}
function gBox(x, z, hw, hd, y) { gRamp(x, z, hw, hd, 0, y, y, 0, 0); }
function gCirc(x, z, r, y) { const w = toW(x, 0, z); GPT.push({ circ: 1, x: w[0], z: w[2], r2: r * r * T.k * T.k, y: wy(y) }); }
function light(x, y, z, r, color, k, kind, always) {
  const w = toW(x, y, z), l = { x: w[0], y: w[1], z: w[2], r: r * T.k, color, k: k || 1, kind: kind || 'lantern', always: !!always };
  if (lightNoPool) l.pool = false;
  A.lights.push(l);
}

function evalPrims(GL, x, z, lim, best) {
  for (let i = 0; i < GL.length; i++) {
    const g = GL[i], dx = x - g.x, dz = z - g.z; if (dx * dx + dz * dz > g.r2) continue;
    let y;
    if (g.circ) y = g.y;
    else {
      const lx = dx * g.c - dz * g.s, lz = dx * g.s + dz * g.c;
      if (lx < -g.hw || lx > g.hw || lz < -g.hd || lz > g.hd) continue;
      const q = (lz + g.hd) / (2 * g.hd);
      if (g.n) { const lo = Math.min(g.ya, g.yb), qq = g.ya < g.yb ? q : 1 - q; y = lo + Math.abs(g.yb - g.ya) / (g.n + 1) * (Math.min(Math.floor(qq * g.n), g.n - 1) + 1); }
      else y = g.ya + (g.yb - g.ya) * q + g.arch * 4 * q * (1 - q);
    }
    if (y <= lim && (best === null || y > best)) best = y;
  }
  return best;
}
function archGround(x, z, curY) {
  const lim = (curY === undefined || curY === null) ? 1e9 : curY + .5001;
  let best = evalPrims(GP, x, z, lim, null);
  for (let i = 0; i < SP.length; i++) {
    const s = SP[i]; if (x < s.bb[0] || x > s.bb[1] || z < s.bb[2] || z > s.bb[3]) continue;
    const P = s.pts, C = s.cum; let bd = 1e9, bs = 0;
    for (let j = 0; j < P.length - 1; j++) {
      const ax = P[j][0], az = P[j][1], dx = P[j + 1][0] - ax, dz = P[j + 1][1] - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = hyp(x - ax - dx * t, z - az - dz * t); if (d < bd) { bd = d; bs = C[j] + t * (C[j + 1] - C[j]); }
    }
    if (bd > s.hw) continue;
    const y = s.ys[Math.min(Math.floor(bs / s.run), s.ys.length - 1)];
    if (y <= lim && (best === null || y > best)) best = y;
  }
  return best;
}
archGround.label = 'arch:ground';

// ====================================================================================================
// 2. palette
// ====================================================================================================
const C = {
  tile: [.30, .40, .42], tileDk: [.19, .27, .30], ridge: [.20, .28, .31], tileStone: [.50, .52, .50],
  verm: [.57, .155, .115], vermDk: [.40, .10, .08], wood: [.30, .15, .10], ochre: [.62, .40, .24],   // [visual] muted vermilion / aged timber
  stone: [.60, .59, .555], stoneDk: [.47, .48, .46], stoneOld: [.44, .47, .45], step: [.50, .50, .475],   // [visual] warm grey, never clips
  gold: [.84, .64, .26], beam: [.10, .29, .31], beamBlue: [.12, .20, .36], white: [.66, .65, .61], lampPaper: [1, .66, .32],
  paper: [.93, .84, .62], lantern: [.96, .30, .12], lanternGlow: [1, .62, .26], bronze: [.30, .27, .19],
  lilac: [.70, .58, .88], pink: [.93, .62, .74], rune: [.66, .58, 1], fire: [1, .55, .18], dark: [.10, .07, .06]
};
const M = { PLAIN: 0, TILE: 1, STONE: 2, LATTICE: 3, WOOD: 4, GLOW: 5, DOUGONG: 6, GOLD: 7, CLOTH: 8, PLAQUE: 9, BEAM: 12, FLAME: 13, EAVE: 11 };

// plaque atlas (names painted with canvas 2D), [XX town] 4 x 8 cells (was 3 x 4; arch's own cells keep their indices)
// st (optional, [XX town]): { bg, bg2, fg, border, shadow, v (vertical column: draw on a quad with p2=1), sq (one square glyph) }
const plaques = [], plaqueSt = [];
function plaqueId(name, st) {
  const key = st && st.key ? name + '|' + st.key : name;
  let i = plaques.indexOf(key); if (i < 0 && plaques.length < 48) { plaques.push(key); plaqueSt.push(st ? Object.assign({ text: name }, st) : null); i = plaques.length - 1; }
  return Math.max(i, 0);
}

// ====================================================================================================
// 3. architectural parts
// ====================================================================================================
// curved roof skirt between an outer (eave) polygon and an inner (upper) polygon.
// sag: concave profile; up/upLen/swp: corner upturn height, length along the eave it acts on, outward sweep of the tips
function roofSkirt(out, inn, yE, yT, o) {
  o = o || {}; const n = out.length, I = polyInfo(out);
  const sag = o.sag === undefined ? .5 : o.sag, up = o.up === undefined ? .8 : o.up, swp = o.swp === undefined ? .4 : o.swp;
  const dir = []; for (let k = 0; k < n; k++) { const dx = out[k][0] - I.cx, dz = out[k][1] - I.cz, l = hyp(dx, dz) || 1; dir.push([dx / l, dz / l]); }
  const vs = o.rows || [0, .2, .4, .58, .74, .88, 1];
  const P = [0, 0, 0];
  function S(k, u, v, res) {
    const k1 = (k + 1) % n, ax = lerp(inn[k][0], inn[k1][0], u), az = lerp(inn[k][1], inn[k1][1], u), bx = lerp(out[k][0], out[k1][0], u), bz = lerp(out[k][1], out[k1][1], u);
    const sl = I.len[k], uL = Math.min(o.upLen || 3, sl * .5), dC = Math.min(u, 1 - u) * sl, c = clamp(1 - dC / uL, 0, 1), w = c * c * (.35 + .65 * c) * v * v, kc = u < .5 ? k : k1;
    const d = v * (1 - sag) + sag * (1 - (1 - v) * (1 - v));
    res[0] = lerp(ax, bx, v) + dir[kc][0] * swp * w; res[1] = yT - (yT - yE) * d + up * w; res[2] = lerp(az, bz, v) + dir[kc][1] * swp * w; return res;
  }
  const tips = [];
  for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n, sl = I.len[k], uL = Math.min(o.upLen || 3, sl * .5), us = [];
    const cs = [0, .1, .24, .42, .65, 1];
    for (const c of cs) us.push(c * uL / sl);
    const midN = Math.max(0, Math.round((sl - 2 * uL) / 6));
    for (let i = 1; i <= midN; i++) us.push(uL / sl + (1 - 2 * uL / sl) * i / (midN + 1));
    for (let i = cs.length - 1; i >= 0; i--) { const u = 1 - cs[i] * uL / sl; if (u > us[us.length - 1] + 1e-4) us.push(u); }
    const nu = us.length, nvr = vs.length, base = nv, nr = I.nrm[k];
    const run = hyp((inn[k][0] + inn[k1][0] - out[k][0] - out[k1][0]) / 2, (inn[k][1] + inn[k1][1] - out[k][1] - out[k1][1]) / 2), slopeLen = hyp(run, yT - yE);
    const mx = (out[k][0] + out[k1][0]) / 2, mz = (out[k][1] + out[k1][1]) / 2;
    style(o.tile || C.tile, M.TILE, 0, 0, o.p2 || 0);
    const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], d = [0, 0, 0], e = .01;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nvr; j++) {
      const u = us[i], v = vs[j]; S(k, u, v, P);
      S(k, Math.max(u - e, 0), v, a); S(k, Math.min(u + e, 1), v, b); S(k, u, Math.max(v - e, 0), c); S(k, u, Math.min(v + e, 1), d);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = hyp(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      V(P[0], P[1], P[2], nx, ny, nz, (P[0] - mx) * nr[2] + (P[2] - mz) * nr[3], v * slopeLen, lerp(o.aoTop === undefined ? .8 : o.aoTop, 1, clamp(v * 2.5, 0, 1)));
    }
    for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nvr - 1; j++) { const q = base + i * nvr + j; Q(q, q + nvr, q + nvr + 1, q + 1); }
    // eave fascia (drip tiles)
    if (o.fascia !== false) {
      style(o.tile ? [o.tile[0] * .8, o.tile[1] * .8, o.tile[2] * .8] : C.tileDk, M.EAVE);
      const fh = o.fh || .2; let acc = 0, prev = null;
      for (let i = 0; i < nu; i++) {
        const p = S(k, us[i], 1, [0, 0, 0]);
        if (prev) { const l = hyp(p[0] - prev[0], p[2] - prev[2]); face([prev[0], prev[1] - fh, prev[2]], [p[0], p[1] - fh, p[2]], [p[0], p[1] + .02, p[2]], [prev[0], prev[1] + .02, prev[2]], acc, 0, acc + l, 1); acc += l; }
        prev = p;
      }
    }
    tips.push(S(k, 0, 1, [0, 0, 0]));
  }
  // hip ridges
  if (o.hips !== false) {
    style(o.ridge || C.ridge, M.PLAIN);
    for (let k = 0; k < n; k++) {
      const pts = [];
      for (const v of vs) { const p = S(k, 0, v, [0, 0, 0]); pts.push(p); }
      const tp = pts[pts.length - 1], pv = pts[pts.length - 2], dl = hyp(tp[0] - pv[0], tp[2] - pv[2]) || 1, ex = (tp[0] - pv[0]) / dl, ez = (tp[2] - pv[2]) / dl, tl = o.tipLen === undefined ? .45 : o.tipLen;
      pts.push([tp[0] + ex * tl * .5, tp[1] + tl * .22 + (tp[1] - pv[1]) * .5, tp[2] + ez * tl * .5]);
      pts.push([tp[0] + ex * tl, tp[1] + tl * .75 + (tp[1] - pv[1]), tp[2] + ez * tl]);
      const hw = o.hipW || .26;
      sweep(pts, hw, hw * 1.05, { taper: t => t > .8 ? 1 - (t - .8) * 3.2 : 1 });
    }
  }
  return tips;
}
// 鴟吻 ridge-end ornament, local +Z points outwards along the ridge
function chiwen(x, y, z, yaw, s) {
  sub(x, y, z, yaw, () => {
    style(C.ridge, M.PLAIN);
    sweep([[0, 0, -.55], [0, .05, .1], [0, .5, .3], [0, 1.0, .16], [0, 1.3, -.2], [0, 1.32, -.5]], .34, .4, { taper: t => 1.15 - t * .6 });
    style(C.gold, M.GOLD); box(0, 1.2, -.62, .16, .22, .22);
  }, { scale: s || 1 });
}
function finial(x, y, z, s) {
  sub(x, y, z, 0, () => {
    style(C.ridge, M.PLAIN); lathe(0, 0, 0, [[.5, -.15], [.42, .1], [.2, .22], [.16, .4]], 8);
    style(C.gold, M.GOLD); lathe(0, 0, 0, [[.16, .4], [.34, .55], [.38, .75], [.26, .95], [.1, 1.05], [.07, 1.3], [.16, 1.42], [.1, 1.56], [0, 1.9]], 8);
  }, { scale: s || 1 });
}
// 歇山 (hip-and-gable) roof. Returns ridge height.
function xieshan(cx, cz, hx, hz, yE, inset, rise, o) {
  o = o || {}; const ihx = hx - inset, ihz = hz - inset, yT = yE + rise, sag = o.sag === undefined ? .5 : o.sag;
  const tips = roofSkirt(rectPoly(cx, cz, hx, hz), rectPoly(cx, cz, ihx, ihz), yE, yT, o);
  const s2 = .28; let hR = rise * (1 + sag) / inset * ihz / (1 - s2); if (o.maxRidge) hR = Math.min(hR, o.maxRidge);
  const yR = yT + hR, d2 = v => v * (1 - s2) + s2 * (1 - (1 - v) * (1 - v));
  const xs = [-1, -.9, -.72, -.4, 0, .4, .72, .9, 1], vs = [0, .25, .5, .75, 1], slopeLen = hyp(ihz, hR), lift = t => .4 * Math.abs(t * t * t) * (o.ridgeLift === undefined ? 1 : o.ridgeLift);
  for (const sg of [1, -1]) {
    style(o.tile || C.tile, M.TILE, 0, 0, o.p2 || 0); const base = nv;
    for (let i = 0; i < xs.length; i++) for (let j = 0; j < vs.length; j++) {
      const v = vs[j], y = yR - hR * d2(v) + lift(xs[i]) * (1 - v), dy = hR * ((1 - s2) + 2 * s2 * (1 - v)) / ihz; const l = hyp(1, dy);
      V(cx + xs[i] * ihx, y, cz + sg * ihz * v, 0, 1 / l, sg * dy / l, xs[i] * ihx, v * slopeLen, .92);
    }
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < vs.length - 1; j++) { const q = base + i * vs.length + j; Q(q, q + vs.length, q + vs.length + 1, q + 1); }
  }
  for (const sx of [1, -1]) {
    // gable wall (山花)
    const xg = cx + sx * (ihx - .5);
    style(o.gable || C.ochre, M.PLAIN, .03);
    for (let j = 0; j < vs.length - 1; j++) {
      const y0 = yR - hR * d2(vs[j]), y1 = yR - hR * d2(vs[j + 1]), z0 = ihz * vs[j], z1 = ihz * vs[j + 1];
      face([xg, y1, cz + sx * z1], [xg, y1, cz - sx * z1], [xg, y0, cz - sx * z0], [xg, y0, cz + sx * z0], 0, 0, 1, 1, .8, .55);
    }
    style(C.gold, M.GOLD); const gy = yT + hR * .42, gx = xg + sx * .06, gs = Math.min(.55, hR * .2);
    face([gx, gy - gs, cz], [gx, gy, cz - sx * gs], [gx, gy + gs, cz], [gx, gy, cz + sx * gs]);
    // bargeboards + gable ridges
    for (const sg of [1, -1]) {
      const pts = [], pts2 = [];
      for (const v of vs) { const y = yR - hR * d2(v) + lift(sx) * (1 - v); pts.push([cx + sx * (ihx - .16), y, cz + sg * ihz * v]); pts2.push([cx + sx * (ihx - .02), y - .02, cz + sg * ihz * v]); }
      style(o.ridge || C.ridge, M.PLAIN); sweep(pts, .28, .3);
      style(C.verm, M.WOOD); sweep(pts2, .1, .42, { drop: 1, bot: 1 });
    }
  }
  // main ridge + ornaments
  style(o.ridge || C.ridge, M.PLAIN);
  const rp = []; for (const t of xs) rp.push([cx + t * ihx, yR + lift(t) - .05, cz]);
  sweep(rp, .36, .55);
  const cs = o.chiwen === undefined ? 1 : o.chiwen;
  if (cs) { chiwen(cx + ihx - .1, yR + lift(1) + .1, cz, PI / 2, cs); chiwen(cx - ihx + .1, yR + lift(1) + .1, cz, -PI / 2, cs); }
  style(C.gold, M.GOLD); lathe(cx, yR + .45, cz, [[.16, 0], [.3, .2], [.2, .45], [.06, .6], [0, .9]], 6);
  return { yR: yR + .5, tips };
}
// 廡殿 (simple hip) roof with a short ridge along local X
function hipRoof(cx, cz, hx, hz, yE, rise, o) {
  o = o || {}; const ihx = Math.max(hx - hz * 1.05, .3);
  const tips = roofSkirt(rectPoly(cx, cz, hx, hz), rectPoly(cx, cz, ihx, .07), yE, yE + rise, o);
  style(o.ridge || C.ridge, M.PLAIN);
  sweep([[cx - ihx, yE + rise - .05, cz], [cx, yE + rise - .1, cz], [cx + ihx, yE + rise - .05, cz]], .3, .4);
  const cs = o.chiwen === undefined ? .6 : o.chiwen;
  if (cs) { chiwen(cx + ihx - .05, yE + rise + .05, cz, PI / 2, cs); chiwen(cx - ihx + .05, yE + rise + .05, cz, -PI / 2, cs); }
  return tips;
}
// vermilion column on a stone drum
function column(x, y, z, h, r, o) {
  o = o || {};
  style(C.stone, M.PLAIN, .03); lathe(x, y, z, [[r * 1.7, 0], [r * 1.8, .12], [r * 1.25, .3]], 8);
  style(o.col || C.verm, M.WOOD, .04); lathe(x, y, z, [[r, .28], [r * .94, h]], 8, { ao: (j, e) => e ? .5 : 1 });
  style(C.gold, M.GOLD); lathe(x, y, z, [[r * 1.04, h - .55], [r * 1.02, h - .42]], 8);
}
// hanging lantern; (x,y,z) = attachment point
function hangLantern(x, y, z, s, o) {
  o = o || {}; s = s || 1;
  sub(x, y, z, 0, () => {
    style(C.dark, M.PLAIN); box(0, -.3, 0, .03, .3, .03, { noTop: 1 });
    style(C.gold, M.GOLD); lathe(0, -.36, 0, [[.1, 0], [.12, .06], [.05, .08]], 6);
    style(o.col || C.lantern, M.GLOW); emis(1);
    lathe(0, -.82, 0, [[.1, 0], [.2, .1], [.23, .23], [.2, .37], [.1, .46]], 6);
    emis(0); style(C.gold, M.GOLD); lathe(0, -.88, 0, [[.05, 0], [.11, .06]], 6);
    style(C.verm, M.PLAIN); box(0, -1.22, 0, .04, .34, .04, { noTop: 1 });
  }, { scale: s });
  light(x, y - .6 * s, z, .9 * s, o.glow || C.lanternGlow, 1, 'lantern');
}
// 石燈籠
function stoneLantern(x, y, z, yaw, s, o) {
  o = o || {}; s = (s || 1) * .74;                   // [visual] human scale: the largest lantern is now ~2.5 m, a path lantern ~1.7 m
  sub(x, y, z, yaw || 0, () => {
    style(o.col || C.stoneDk, M.PLAIN, .05);
    box(0, -.3, 0, .62, .48, .62, { ao0: .7 }); box(0, .18, 0, .46, .1, .46);
    lathe(0, .28, 0, [[.15, 0], [.12, .75], [.26, .9]], 6);
    box(0, 1.18, 0, .56, .09, .56);
    style(C.lampPaper, M.GLOW); emis(1); box(0, 1.27, 0, .36, .36, .36, { noTop: 1 });
    emis(0); style(o.col || C.stoneDk, M.PLAIN, .05);
    for (const a of [[-.18, -.18], [.18, -.18], [-.18, .18], [.18, .18]]) box(a[0], 1.27, a[1], .07, .36, .07, { noTop: 1 });
    roofSkirt(rectPoly(0, 0, .4, .4), rectPoly(0, 0, .05, .05), 1.63, 1.9, { up: .1, upLen: .25, swp: .04, tile: C.tileStone, ridge: C.stoneDk, hipW: .05, tipLen: .06, fh: .05, rows: [0, .5, 1], aoTop: 1 });
    style(o.col || C.stoneDk, M.PLAIN); lathe(0, 1.88, 0, [[.06, 0], [.1, .08], [.05, .18], [0, .24]], 6);
  }, { scale: s });
  light(x, y + 1.45 * s, z, 1.2 * s, C.lanternGlow, 1.1, 'stone');
  colCircle(x, z, .34 * s, y - .5, y + 2.1 * s);
}
// white-stone balustrade along a 3D polyline (local). o: h, sp, collide, lowY
function balustrade(pts, o) {
  o = o || {}; const h = o.h || 1.05, sp = o.sp || 2.1, posts = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], l = hyp(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(l / sp));
    for (let j = (i ? 1 : 0); j <= n; j++) { const t = j / n; posts.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]); }
  }
  for (let i = 0; i < posts.length; i++) {
    const p = posts[i];
    style(o.col || C.stone, M.PLAIN, .03);
    box(p[0], p[1] - (o.sink || .1), p[2], .2, h + .1 + (o.sink || .1), .2, { ao0: .8 });
    lathe(p[0], p[1] + h + .1, p[2], [[.09, 0], [.14, .06], [.13, .16], [.04, .26], [0, .28]], 6);
    if (i < posts.length - 1) {
      const q = posts[i + 1];
      style(o.col || C.stone, M.PLAIN, .03);
      sweep([[p[0], p[1] + h - .12, p[2]], [q[0], q[1] + h - .12, q[2]]], .13, .12, { vert: 1, bot: 1, noCap: 1 });
      style(o.panel || C.white, M.STONE, .03, 1);
      sweep([[p[0], p[1] + .12, p[2]], [q[0], q[1] + .12, q[2]]], .07, h - .36, { vert: 1, bot: 1, noCap: 1 });
      if (o.collide) {
        const w0 = toW(p[0], p[1], p[2]), ax = w0[0], ay = w0[1], az = w0[2], w1 = toW(q[0], q[1], q[2]);
        const dx = w1[0] - ax, dz = w1[2] - az, l = hyp(dx, dz);
        XX.colliders.push(tagCol({ x: ax + dx / 2, z: az + dz / 2, hw: .15 * T.k, hd: l / 2 + .08, yaw: Math.atan2(dx, dz), bot: Math.min(ay, w1[1]) - .6, top: Math.max(ay, w1[1]) + (h + .15) * T.k, arch: 1 })); nCol++;
      }
    }
  }
  return posts;
}
// flight of steps descending along local +Z from the top edge at (x,z); a = local yaw of the descent direction
function stepsBlock(x, z, a, width, yLow, yHigh, n, run, o) {
  o = o || {};
  sub(x, 0, z, a, () => {
    const rise = (yHigh - yLow) / (n + 1), hw = width / 2;
    for (let j = 0; j < n; j++) {
      const top = yLow + rise * (j + 1), len = (n - j) * run;
      style(C.step, M.STONE, .04, 2);
      box(0, j ? top - rise : yLow - .6, len / 2, width, j ? rise : rise + .6, len, { ao0: .75 });
    }
    const L = n * run + .25;
    for (const sx of [-1, 1]) {
      const cxk = sx * (hw + .22);
      style(C.stone, M.STONE, .03);
      const x0 = cxk - .22, x1 = cxk + .22;
      for (const xx of [x0, x1]) face([xx, yLow - .6, L], [xx, yLow - .6, 0], [xx, yHigh + .12, 0], [xx, yLow + .12, L], 0, 0, L, yHigh - yLow + .7, .8, 1);
      face([x0, yLow - .6, L], [x1, yLow - .6, L], [x1, yLow + .12, L], [x0, yLow + .12, L]);
      style(C.white, M.PLAIN, .02);
      sweep([[cxk, yHigh + .12, 0], [cxk, yLow + .12, L]], .5, .1, { vert: 1 });
      if (o.drums !== false) { style(C.stone, M.PLAIN, .03); box(cxk, yLow - .3, L + .32, .5, .95, .6); lathe(cxk, yLow + .65, L + .32, [[.24, 0], [.3, .1], [.2, .3], [0, .36]], 8); }
    }
    gRamp(0, n * run / 2, hw + .02, n * run / 2, 0, yHigh, yLow, n);
    colBox(-(hw + .22), L / 2, .22, L / 2, 0, yLow - 1, (yLow + yHigh) / 2 + .1);
    colBox(hw + .22, L / 2, .22, L / 2, 0, yLow - 1, (yLow + yHigh) / 2 + .1);
  });
}
// 須彌座 stone platform (local rect), top at height h; registers ground + collider
function platform(x0, x1, z0, z1, h, o) {
  o = o || {}; const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sx = x1 - x0, sz = z1 - z0, sink = o.sink || 1.2;
  style(C.stoneDk, M.STONE, .03); box(cx, -sink, cz, sx + .5, sink + .32, sz + .5, { ao0: .7, ao1: .9 });
  style(C.stone, M.STONE, .03); box(cx, .32, cz, sx - .1, h - .62, sz - .1, { ao0: .8, ao1: .8, noTop: 1 });
  style(C.white, M.PLAIN, .02); box(cx, h - .3, cz, sx + .36, .3, sz + .36, { ao0: .85, bot: 1, noTop: 1 });
  style(C.step, M.STONE, .02, 3); face([x0 - .18, h, z1 + .18], [x1 + .18, h, z1 + .18], [x1 + .18, h, z0 - .18], [x0 - .18, h, z0 - .18], 0, 0, sx, sz);
  gBox(cx, cz, sx / 2 + .2, sz / 2 + .2, h);
  if (o.collide !== false) colBox(cx, cz, sx / 2 + .2, sz / 2 + .2, 0, -sink, h - .3);
}
function ngonPlatform(N, R, h, o) {
  o = o || {}; const p = ngon(N, R), sink = o.sink || 1.2;
  style(C.stoneDk, M.STONE, .03); band(offsetPoly(p, .2), -sink, .3, 0, 0, { ao0: .7 });
  style(C.stoneDk, M.PLAIN, .03); band(p, .3, .3, .2, 0);
  if (h > .5) { style(C.stone, M.STONE, .03); band(p, .3, h - .25, -.05, -.05, { ao0: .8, ao1: .85 }); style(C.white, M.PLAIN, .02); band(p, h - .25, h, .15, .15); }
  else { style(C.stone, M.STONE, .03); band(p, .3, h, 0, 0); }
  style(C.step, M.STONE, .02, 3); polyTop(offsetPoly(p, h > .5 ? .15 : 0), h);
  gCirc(0, 0, R * Math.cos(PI / N) + (h > .5 ? .15 : 0), h);
  if (h > .5) colCircle(0, 0, R * Math.cos(PI / N) + .1, -sink, h - .08);
}
// name plaque facing local +Z, centred at (x,y,z)
function plaque(x, y, z, w, h, name, yaw, tilt) {
  sub(x, y, z, yaw || 0, () => {
    style(C.gold, M.GOLD); box(0, -h / 2 - .08, -.06, w + .16, h + .16, .12, { bot: 1 });
    style([1, 1, 1], M.PLAQUE, 0, plaqueId(name));
    face([-w / 2, -h / 2, .012], [w / 2, -h / 2, .012], [w / 2, h / 2, .012], [-w / 2, h / 2, .012], 0, 0, 1, 1);
  }, { tx: tilt || 0 });
}
// banner on a pole (cloth waves in the vertex shader)
function banner(x, y, z, yaw, o) {
  o = o || {}; const h = o.h || 6.2, cw = o.w || .95, ch = o.len || 3.6;
  sub(x, y, z, yaw || 0, () => {
    style(C.stoneDk, M.PLAIN); box(0, -.4, 0, .5, .75, .5);
    style(C.vermDk, M.WOOD); lathe(0, .3, 0, [[.07, 0], [.055, h]], 6);
    style(C.gold, M.GOLD); lathe(0, h + .3, 0, [[.06, 0], [.11, .1], [.03, .3], [0, .42]], 6);
    style(C.vermDk, M.WOOD); box(cw / 2 + .02, h - .1, 0, cw + .25, .06, .06, { bot: 1 });
    const rows = 9, top = h - .12;
    for (let j = 0; j < rows; j++) {
      const t0 = j / rows, t1 = (j + 1) / rows;
      col(o.col || C.lilac); cE = 0; cM = M.CLOTH; cP2 = o.variant || 0;
      cP1 = t0 * 255; const a = V(.1, top - ch * t0, 0, 0, 0, 1, 0, t0), b = V(.1 + cw, top - ch * t0, 0, 0, 0, 1, 1, t0);
      cP1 = t1 * 255; const c = V(.1 + cw, top - ch * t1, 0, 0, 0, 1, 1, t1), d = V(.1, top - ch * t1, 0, 0, 0, 1, 0, t1);
      Q(a, b, c, d);
    }
  });
  colCircle(x, z, .2, y - 1, y + 3);
}
// rectangular wall ring with lattice panels between piers; skip(k) to leave sides open
function latticeWalls(p, y0, y1, o) {
  o = o || {};
  style(o.col || C.verm, M.LATTICE, .02, o.type || 0, clamp((y1 - y0) * 20, 0, 255));
  band(p, y0, y1, 0, 0, { unit: o.leaf || 1.0, ao0: o.ao0 === undefined ? 1 : o.ao0, ao1: o.ao1 === undefined ? .5 : o.ao1, skip: o.skip });
}

// ====================================================================================================
// 4. buildings
// ====================================================================================================
function place(s, y, fn, o) { sub(s.x, y, s.z, s.yaw || 0, fn, { scale: (o && o.scale) || s.scale || 1 }); }
function baseY(s) { return (s.gy !== undefined && isFinite(s.gy)) ? s.gy : H(s.x, s.z); }
function noteBuilding(s, y, r, h) { A.buildings.push({ id: s.id, kind: s.kind, name: s.name, x: s.x, y, z: s.z, yaw: s.yaw || 0, r, h }); }
const blobs = [];   // contact shadows {x,y,z,rx,rz,yaw,k}
function blob(x, z, rx, rz, k) { const w = toW(x, 0, z); blobs.push({ x: w[0], y: w[1], z: w[2], rx: rx * T.k, rz: rz * T.k, yaw: T.yaw, k: k || .5 }); }

// ---- 主殿: double-eave hip-and-gable hall on a high platform ---------------------------------------
function buildHall(s) {
  const gy = baseY(s); beginChunk('hall:' + s.id, { far: 2500 });
  place(s, gy, () => {
    const PH = 2.4, HC = 5.0, xs = [-10.8, -7.8, -4.8, -1.8, 1.8, 4.8, 7.8, 10.8], ZF = 4.2, ZW = 1.8, ZB = -5.0, XW = 10.8;
    platform(-15, 15, -8.5, 10.5, PH);
    stepsBlock(0, 10.68, 0, 9, 0, PH, 11, .38);
    stepsBlock(15.18, 6.5, PI / 2, 3.2, 0, PH, 11, .34);
    stepsBlock(-15.18, 6.5, -PI / 2, 3.2, 0, PH, 11, .34);
    const e = 14.7, bo = { collide: 1 };
    balustrade([[-4.95, PH, 10.2], [-e, PH, 10.2], [-e, PH, 8.4]], bo); balustrade([[4.95, PH, 10.2], [e, PH, 10.2], [e, PH, 8.4]], bo);
    balustrade([[-e, PH, 4.6], [-e, PH, -8.2], [e, PH, -8.2], [e, PH, 4.6]], bo);
    // columns
    for (const x of xs) { column(x, PH, ZF, HC, .33); colCircle(x, ZF, .38, PH, PH + HC); column(x, PH, ZW, HC, .33); column(x, PH, ZB, HC, .33); }
    for (const sx of [-1, 1]) column(sx * XW, PH, -1.6, HC, .33);
    // walls: front doors, side/back windows
    const yW = PH + .05, yL = PH + 4.35;
    for (let i = 0; i < xs.length - 1; i++) {
      const x0 = xs[i], x1 = xs[i + 1], w = x1 - x0, leaves = Math.round(w / .9);
      style(C.verm, M.LATTICE, .02, 0, (yL - yW) * 20);
      face([x0, yW, ZW], [x1, yW, ZW], [x1, yL, ZW], [x0, yL, ZW], 0, 0, leaves, 1, 1, .5);
      style(C.ochre, M.LATTICE, .02, 1, (yL - yW) * 20);
      face([x1, yW, ZB], [x0, yW, ZB], [x0, yL, ZB], [x1, yL, ZB], 0, 0, leaves, 1, 1, .5);
    }
    for (const sx of [-1, 1]) for (const zz of [[ZB, -1.6], [-1.6, ZW]]) {
      style(C.ochre, M.LATTICE, .02, 1, (yL - yW) * 20);
      face([sx * XW, yW, zz[0]], [sx * XW, yW, zz[1]], [sx * XW, yL, zz[1]], [sx * XW, yL, zz[0]], 0, 0, 3, 1, 1, .5);
    }
    style(C.stone, M.STONE, .02); band(rectPoly(0, (ZW + ZB) / 2, XW + .12, (ZW - ZB) / 2 + .12), PH, PH + .5, 0, 0, { skip: k => k === 3 });
    // lintels and painted beams
    style(C.vermDk, M.WOOD, .02); band(rectPoly(0, (ZW + ZB) / 2, XW + .05, (ZW - ZB) / 2 + .05), yL, PH + HC - .5, 0, 0, { ao0: .6, ao1: .45 });
    const ring = rectPoly(0, (ZF + ZB) / 2, XW + .22, (ZF - ZB) / 2 + .22);
    style(C.beam, M.BEAM, .02); band(ring, PH + HC - .55, PH + HC + .1, 0, 0, { ao0: .75, ao1: .6 });
    style(C.beam, M.BEAM, .02); band(offsetPoly(ring, -.44), PH + HC - .55, PH + HC + .1, 0, 0, { ao0: .5, ao1: .4 });
    style(C.dark, M.PLAIN); face([-XW, PH + HC + .08, ZF], [XW, PH + HC + .08, ZF], [XW, PH + HC + .08, ZW], [-XW, PH + HC + .08, ZW], 0, 0, 1, 1, .5, .5);
    // brackets
    style(C.beamBlue, M.DOUGONG); band(ring, PH + HC + .1, PH + HC + .95, .05, .85, { vnorm: 1, ao0: .55, ao1: .8 });
    // lower roof
    const zc = -.4, yE = PH + HC + .9, yT = yE + 2.9;
    const tips = roofSkirt(rectPoly(0, zc, 13.8, 7.6), rectPoly(0, zc, 9.0, 2.8), yE, yT, { up: 1.25, upLen: 5, swp: .9, sag: .5, tipLen: .7, hipW: .32 });
    // upper storey
    const up = rectPoly(0, zc, 8.75, 2.55);
    latticeWalls(up, yT - .5, yT + 1.75, { type: 2, leaf: 1.1, ao0: .75, ao1: .5 });
    for (const q of up) { style(C.verm, M.WOOD); box(q[0], yT - .5, q[1], .4, 2.3, .4, { noTop: 1, ao1: .5 }); }
    style(C.beam, M.BEAM, .02); band(up, yT + 1.75, yT + 2.15, .08, .08, { ao0: .7, ao1: .55 });
    style(C.beamBlue, M.DOUGONG); band(up, yT + 2.15, yT + 2.8, .1, .8, { vnorm: 1, ao0: .55, ao1: .8 });
    const yE2 = yT + 2.75;
    const R = xieshan(0, zc, 11.6, 5.4, yE2, 2.85, 1.6, { up: 1.2, upLen: 4.2, swp: .85, tipLen: .7, hipW: .3, chiwen: 1.25 });
    // plaque + lanterns
    plaque(0, PH + HC + .55, ZF + .95, 3.6, 1.3, s.name, 0, .22);
    for (let i = 0; i < xs.length - 1; i++) if (i !== 3) hangLantern((xs[i] + xs[i + 1]) / 2, PH + HC - .55, ZF, 1.15);
    for (const t of tips) hangLantern(t[0] * .965, t[1] - .25, zc + (t[2] - zc) * .955, 1.2);
    for (const t of R.tips) hangLantern(t[0] * .96, t[1] - .25, zc + (t[2] - zc) * .95, 1.1);
    for (const sx of [-1, 1]) { stoneLantern(sx * 6.4, 0, 16.6, 0, 1.25); stoneLantern(sx * 6.4, PH, 9.2, 0, .9); }
    // collision: hall body + upper roof
    colBox(0, (ZW + ZB) / 2, XW + .2, (ZW - ZB) / 2 + .2, 0, PH - .2, yE + .5);
    colBox(0, zc, 9.2, 3.2, 0, yE, R.yR);
    blob(0, 0, 18.5, 12.5, .5);
    noteBuilding(s, gy, 19 * T.k, R.yR * T.k);
  });
  // banners flanking the stairs (own transform, not scaled)
  place(s, gy, () => { for (const sx of [-1, 1]) { banner(sx * 8.6 - .5, 0, 19.5, 0, { col: C.lilac }); banner(sx * 13.5 - .5, 0, 19.5, 0, { col: C.pink, variant: 1 }); } }, { scale: 1 });
}

// ---- 寶塔 / 樓: stacked N-gon tiers ------------------------------------------------------------------
function buildPagoda(s, o) {
  o = o || {}; const gy = baseY(s), N = o.N || 8, F = Math.max(2, o.floors || s.floors || 7);
  beginChunk('pagoda:' + s.id, { far: 3000 });
  place(s, gy, () => {
    const R0 = o.r0 || 4.1, dR = o.dr === undefined ? (R0 - 2.3) / (F - 1) : o.dr, PH = o.ph || 1.1, cosN = Math.cos(PI / N), over = o.over || 1.9;
    ngonPlatform(N, R0 + 3.1, PH);
    stepsBlock(0, (R0 + 3.1) * cosN + .32, 0, 3.4, 0, PH, 4, .36);
    { // balustrade round the base, open at the front
      const p = ngon(N, R0 + 2.8), pts = []; for (let k = 0; k < N; k++) pts.push([p[k][0], PH, p[k][1]]);
      const f0 = [1.95, PH, p[0][1]], f1 = [-1.95, PH, p[N - 1][1]];
      balustrade([f0].concat(pts).concat([f1]), { collide: 1, sp: 2.4 });
    }
    let y = PH, top = 0; const lastTips = [];
    for (let i = 0; i < F; i++) {
      const r = R0 - dR * i, h = (o.h0 || 3.7) - i * (o.dh === undefined ? .22 : o.dh), wall = ngon(N, r), last = i === F - 1;
      // wall
      latticeWalls(wall, y, y + h - .75, { type: i === 0 ? 3 : 1, leaf: Math.max(.8, wall && (2 * r * Math.sin(PI / N)) / Math.max(1, Math.round(2 * r * Math.sin(PI / N) / 1.1))), ao0: i ? .7 : 1, ao1: .5 });
      if (i === 0) { style(C.stone, M.STONE, .02); band(wall, y, y + .45, .06, .06); }
      for (const q of wall) { style(C.verm, M.WOOD, .03); lathe(q[0], y, q[1], [[.2, 0], [.18, h - .75]], 6, { ao: (j, e) => e ? .5 : (i ? .75 : 1) }); }
      style(C.beam, M.BEAM, .02); band(wall, y + h - .78, y + h - .4, .1, .1, { ao0: .7, ao1: .55 });
      style(C.beamBlue, M.DOUGONG); band(wall, y + h - .4, y + h + .08, .12, .62, { vnorm: 1, ao0: .55, ao1: .8 });
      const yE = y + h;
      if (!last) {
        const rN = R0 - dR * (i + 1), rise = o.rise || 1.2;
        const tips = roofSkirt(ngon(N, r + over), ngon(N, rN + .12), yE, yE + rise, { up: o.up || .75, upLen: o.upLen || 1.6, swp: .45, sag: .55, tipLen: .5, hipW: .2 });
        for (const t of tips) hangLantern(t[0] * .97, t[1] - .15, t[2] * .97, .85);
        // 平座 ledge under the next storey
        style(C.vermDk, M.WOOD, .02); band(ngon(N, rN + .1), yE + rise - .2, yE + rise + .12, .3, .3, { ao0: .6 });
        y = yE + rise + .05;
      } else {
        const rise = o.topRise || 3.0;
        const tips = roofSkirt(ngon(N, r + over), ngon(N, .16), yE, yE + rise, { up: o.up || .75, upLen: o.upLen || 1.6, swp: .45, sag: .62, tipLen: .5, hipW: .2 });
        for (const t of tips) hangLantern(t[0] * .97, t[1] - .15, t[2] * .97, .85);
        finial(0, yE + rise - .1, 0, o.finial || 1.7);
        top = yE + rise + 3;
      }
    }
    if (o.plaque !== false) plaque(0, PH + 3.05, R0 * cosN + .5, 2.1, .78, s.name, 0, .2);
    colCircle(0, 0, R0 * cosN + .15, PH - .2, top);
    blob(0, 0, R0 + 4.2, R0 + 4.2, .5);
    noteBuilding(s, gy, (R0 + 3.2) * T.k, top * T.k);
  });
}

// ---- 涼亭 ---------------------------------------------------------------------------------------------
function buildPavilion(s, o) {
  o = o || {}; const gy = baseY(s), N = o.N || 6;
  beginChunk('pavilion:' + s.id, { far: 1400, refl: o.refl });
  place(s, gy, () => {
    const R = o.R || 3.1, PH = .42, HC = 3.1, cosN = Math.cos(PI / N), cols = ngon(N, R);
    ngonPlatform(N, R + 1.0, PH, { sink: 1.5 });
    for (const q of cols) { column(q[0], PH, q[1], HC, .17); colCircle(q[0], q[1], .22, PH, PH + HC); }
    // benches with back rails on the closed sides
    const I = polyInfo(cols);
    for (let k = 0; k < N; k++) {
      const front = (k === N - 1), back = !o.closed && (N % 2 === 0) && (k === N / 2 - 1);
      if (front || back) continue;
      const a = cols[k], b = cols[(k + 1) % N];
      style(C.vermDk, M.WOOD, .03);
      sweep([[a[0], PH + .42, a[1]], [b[0], PH + .42, b[1]]], .42, .08, { vert: 1, bot: 1 });
      sweep([[a[0], PH + .85, a[1]], [b[0], PH + .85, b[1]]], .08, .08, { vert: 1, bot: 1 });
      style(C.verm, M.LATTICE, .02, 2, 8); const n = I.nrm[k];
      face([a[0], PH + .5, a[1]], [b[0], PH + .5, b[1]], [b[0], PH + .85, b[1]], [a[0], PH + .85, a[1]], 0, 0, 4, 1);
      style(C.vermDk, M.WOOD); const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2; box(mx - n[0] * .12, PH, mz - n[1] * .12, .1, .42, .1);
      const w0 = toW(mx, 0, mz); XX.colliders.push(tagCol({ x: w0[0], z: w0[2], hw: .25 * T.k, hd: I.len[k] / 2 * T.k, yaw: T.yaw + Math.atan2(b[0] - a[0], b[1] - a[1]), bot: wy(PH - .2), top: wy(PH + .9), arch: 1 })); nCol++;
    }
    // beams, hanging frieze, brackets
    style(C.beam, M.BEAM, .02); band(cols, PH + HC - .5, PH + HC - .1, .1, .1, { ao0: .75, ao1: .6 });
    style(C.verm, M.LATTICE, .02, 2, 8); band(cols, PH + HC - .95, PH + HC - .5, 0, 0, { unit: .5, ao0: .8, ao1: .7 });
    style(C.beamBlue, M.DOUGONG); band(cols, PH + HC - .1, PH + HC + .3, .1, .5, { vnorm: 1, ao0: .55, ao1: .8 });
    style(C.wood, M.PLAIN); polyTop(offsetPoly(cols, .1), PH + HC + .05);
    const yE = PH + HC + .28, over = o.over || 1.7;
    let tips;
    if (o.double) {
      tips = roofSkirt(ngon(N, R + over), ngon(N, R * .52), yE, yE + 1.15, { up: 1.0, upLen: 2.2, swp: .7, sag: .55, tipLen: .6, hipW: .2 });
      const dr = ngon(N, R * .5);
      latticeWalls(dr, yE + 1.0, yE + 1.75, { type: 2, leaf: .6, ao0: .7, ao1: .5 });
      style(C.beamBlue, M.DOUGONG); band(dr, yE + 1.75, yE + 2.05, .05, .35, { vnorm: 1, ao0: .55, ao1: .8 });
      const t2 = roofSkirt(ngon(N, R * .5 + 1.25), ngon(N, .12), yE + 2.02, yE + 3.9, { up: .8, upLen: 1.5, swp: .55, sag: .6, tipLen: .5, hipW: .18 });
      for (const t of t2) hangLantern(t[0] * .96, t[1] - .12, t[2] * .96, .7);
      finial(0, yE + 3.85, 0, 1.0);
    } else {
      tips = roofSkirt(ngon(N, R + over), ngon(N, .14), yE, yE + 2.5, { up: 1.05, upLen: 2.3, swp: .75, sag: .6, tipLen: .6, hipW: .2 });
      finial(0, yE + 2.45, 0, 1.05);
    }
    for (const t of tips) hangLantern(t[0] * .965, t[1] - .15, t[2] * .965, .8);
    // stone table + stools
    style(C.stone, M.PLAIN, .04); lathe(0, PH, 0, [[.26, 0], [.18, .08], [.16, .56], [.46, .63], [.48, .70], [0, .70]], 10);
    for (let k = 0; k < 4; k++) { const a = k * PI / 2 + .6; lathe(Math.sin(a) * .95, PH, Math.cos(a) * .95, [[.15, 0], [.20, .19], [.16, .38], [0, .40]], 8); }
    colCircle(0, 0, .6, PH - .1, PH + .8);
    plaque(0, PH + HC - .28, R * cosN + .22, 1.5, .5, s.name, 0, .12);
    blob(0, 0, R + 2.2, R + 2.2, .42);
    noteBuilding(s, gy, (R + 1.8) * T.k, (yE + 4.5) * T.k);
  });
}

// ---- 牌樓 山門 ---------------------------------------------------------------------------------------
function buildGate(s) {
  if (s.id === 'gate' && XX.route && XX.route.world) return buildGrandGate(s);   // [XX route] 雲夢山門 at the top of the 千級天梯
  const gy = baseY(s); beginChunk('gate:' + s.id, { far: 2000 });
  place(s, gy, () => { gateBody(s); blob(0, 0, 9.5, 3.2, .4); noteBuilding(s, gy, 9 * T.k, 10.5 * T.k); }, { scale: (s.scale || 1) * 1.2 });
}
function gateBody(s) {
  {
    const xi = 2.9, xo = 6.6, hi = 7.6, ho = 6.0;
    for (const x of [-xo, -xi, xi, xo]) {
      const h = Math.abs(x) < 4 ? hi : ho;
      style(C.stone, M.STONE, .03); box(x, -.8, 0, 1.15, 1.9, 1.5, { ao0: .7 });
      style(C.white, M.PLAIN, .02); box(x, 1.1, 0, 1.3, .16, 1.65);
      for (const sz of [-1, 1]) { style(C.stone, M.PLAIN, .03); sub(x, 1.26, sz * 1.0, 0, () => lathe(0, 0, 0, [[.5, -.5], [.5, .5]], 10), { tz: PI / 2 }); }
      style(C.verm, M.WOOD, .03); lathe(x, 1.26, 0, [[.4, 0], [.36, h - 1.26]], 10);
      style(C.gold, M.GOLD); lathe(x, 1.26, 0, [[.42, 0], [.42, .16]], 10); lathe(x, h - .9, 0, [[.4, 0], [.39, .14]], 10);
      colBox(x, 0, .62, .82, 0, -1, h);
    }
    // centre bay
    style(C.beam, M.BEAM, .02); box(0, 5.2, 0, xi * 2 + 1.5, .62, .46, { bot: 1, ao0: .75 }); box(0, 7.0, 0, xi * 2 + 1.7, .5, .5, { bot: 1, ao0: .75 });
    style(C.verm, M.LATTICE, .02, 2, 22); face([-xi, 5.82, .12], [xi, 5.82, .12], [xi, 7.0, .12], [-xi, 7.0, .12], 0, 0, 6, 1); face([xi, 5.82, -.12], [-xi, 5.82, -.12], [-xi, 7.0, -.12], [xi, 7.0, -.12], 0, 0, 6, 1);
    plaque(0, 6.42, .3, 3.3, 1.12, s.name, 0, .1); plaque(0, 6.42, -.3, 3.3, 1.12, s.name, PI, .1);
    style(C.beamBlue, M.DOUGONG); band(rectPoly(0, 0, xi + .8, .3), 7.5, 8.15, 0, .7, { vnorm: 1, ao0: .55, ao1: .8 });
    const t0 = hipRoof(0, 0, xi + 2.3, 2.0, 8.1, 1.5, { up: .95, upLen: 2.2, swp: .6, tipLen: .6, hipW: .24, chiwen: .85 });
    // side bays
    for (const sx of [-1, 1]) {
      const cx = sx * (xi + xo) / 2, w = xo - xi;
      style(C.beam, M.BEAM, .02); box(cx, 4.0, 0, w + 1.0, .52, .42, { bot: 1, ao0: .75 }); box(cx, 5.35, 0, w + 1.3, .42, .44, { bot: 1, ao0: .75 });
      style(C.verm, M.LATTICE, .02, 2, 16); face([cx - w / 2, 4.52, .1], [cx + w / 2, 4.52, .1], [cx + w / 2, 5.35, .1], [cx - w / 2, 5.35, .1], 0, 0, 4, 1); face([cx + w / 2, 4.52, -.1], [cx - w / 2, 4.52, -.1], [cx - w / 2, 5.35, -.1], [cx + w / 2, 5.35, -.1], 0, 0, 4, 1);
      style(C.beamBlue, M.DOUGONG); band(rectPoly(cx, 0, w / 2 + .7, .28), 5.77, 6.3, 0, .55, { vnorm: 1, ao0: .55, ao1: .8 });
      const t1 = hipRoof(cx + sx * .3, 0, w / 2 + 1.75, 1.7, 6.25, 1.2, { up: .8, upLen: 1.8, swp: .5, tipLen: .5, hipW: .2, chiwen: .65 });
      for (const t of t1) if (t[0] * sx > Math.abs(cx)) hangLantern(t[0] - sx * .12, t[1] - .15, t[2] * .94, .9);
      hangLantern(cx, 4.0, 0, 1.15);
    }
    for (const t of t0) hangLantern(t[0] * .97, t[1] - .15, t[2] * .94, .95);
    hangLantern(-1.5, 5.2, 0, 1.25); hangLantern(1.5, 5.2, 0, 1.25);
  }
}
// [XX route] 雲夢山門 (docs/modules/route.md §5.1): the 三間四柱三樓 牌樓 at ×1.5 on a 須彌座 threshold, splayed 八字牆
// into the rock bastions, a pair of stone lions and the two guardian disciples' plinths; plaque 「雲夢宗」 both sides.
// Faces down the stairway (site yaw π: local +Z = south). The opening (|x| ≤ 10.6) is barrier L10 (47-route-build.js).
function lion(x, y, z, yaw, s, mirror) {
  sub(x, y, z, yaw, () => {
    style(C.stoneDk, M.STONE, .03, 3); box(0, -.6, 0, 1.5, 1.05, 2.1, { ao0: .7 });                       // plinth (須彌座)
    style(C.stone, M.PLAIN, .03); box(0, .45, 0, 1.7, .14, 2.3); box(0, .59, 0, 1.4, .5, 1.95); box(0, 1.09, 0, 1.65, .14, 2.2);
    style([.66, .65, .62], M.PLAIN, .04);
    lathe(0, 1.23, -.25, [[.5, 0], [.56, .3], [.48, .75], [.3, 1.0], [0, 1.06]], 8);                      // haunches
    lathe(0, 1.23, .25, [[.34, 0], [.42, .5], [.48, 1.0], [.4, 1.35], [0, 1.45]], 8);                     // chest
    for (const sx of [-1, 1]) { box(sx * .2, 1.23, .62, .2, .95, .22); box(sx * .2, 1.2, .72, .26, .12, .34); }   // forelegs + paws
    lathe(0, 2.45, .48, [[.05, -.25], [.52, -.1], [.56, .2], [.42, .5], [0, .62]], 9);                     // mane
    style([.70, .69, .66], M.PLAIN, .03); lathe(0, 2.5, .78, [[.0, -.2], [.27, -.12], [.3, .1], [.2, .3], [0, .34]], 8);   // face
    style(C.dark, M.PLAIN); for (const sx of [-1, 1]) box(sx * .11, 2.62, 1.06, .07, .06, .03);
    style([.66, .65, .62], M.PLAIN, .04);
    sub(mirror ? -.42 : .42, 1.42, .78, 0, () => lathe(0, 0, 0, [[.0, -.2], [.3, -.15], [.32, .08], [0, .2]], 8));   // ball / cub under one paw
    sweep([[0, 1.5, -.7], [0, 1.95, -.95], [0, 2.3, -.8]], .16, .16, {});                                 // tail
  }, { scale: s || 1 });
  colBox(x, z, .8 * (s || 1), 1.15 * (s || 1), yaw, y - 1, y + 2.4 * (s || 1));
}
function buildGrandGate(s) {
  const gy = baseY(s), k = 1.5; beginChunk('gate:' + s.id, { far: 2400 });
  place(s, gy, () => {
    // threshold platform (0.32 m: one step, walkable from both sides)
    style(C.stoneDk, M.STONE, .03, 3); box(0, -1.2, 0, 22.4, 1.2, 4.6, { ao0: .7 });
    style(C.white, M.PLAIN, .02); box(0, 0, 0, 22.0, .32, 4.2, { ao0: .85 });
    style(C.step, M.STONE, .02, 3); face([-11, .32, 2.1], [11, .32, 2.1], [11, .32, -2.1], [-11, .32, -2.1], 0, 0, 22, 4.2);
    gBox(0, 0, 11, 2.1, .32);
    // splayed walls (八字牆) from the outer piers into the rock bastions, both faces
    for (const sx of [-1, 1]) {
      const a = [sx * 10.6, 0], b = [sx * 14.2, 3.4], dx = b[0] - a[0], dz = b[1] - a[1], l = hyp(dx, dz), yaw = Math.atan2(dx, dz);
      sub((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, yaw, () => {
        style(C.stoneDk, M.STONE, .03, 1); box(0, -1, 0, 1.3, 2.0, l + .4, { ao0: .7 });
        style(C.verm, M.PLAIN, .03); box(0, 1, 0, .9, 3.6, l, { ao0: .75, noTop: 1 });
        style(C.white, M.PLAIN, .02); for (const sxx of [-1, 1]) box(sxx * .46, 1.7, 0, .03, 1.9, l - 1.4);   // carved panel frame
        style(C.beam, M.BEAM, .02); box(0, 4.3, 0, 1.0, .32, l + .2, { bot: 1 });
        hipRoof(0, 0, .95, l / 2 + .45, 4.62, .6, { up: .35, upLen: .8, swp: .2, tipLen: .25, hipW: .12 });
      });
      colBox((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, .6, l / 2 + .2, yaw, -1, 5.2);
    }
    // stone lions flanking the opening (world (±8.4, -54.2): clear of the stairway's arrival on the forecourt)
    lion(8.4, .0, 3.2, 0, 1, false); lion(-8.4, .0, 3.2, 0, 1, true);
    // the two guardian disciples' plinths (figures by the route build lane at world (±6, -53))
    for (const sx of [-1, 1]) { style(C.stoneDk, M.STONE, .03, 3); box(sx * 6, -.4, 2, 1.1, .62, 1.1, { ao0: .7 }); style(C.white, M.PLAIN, .02); box(sx * 6, .22, 2, 1.2, .1, 1.2); gBox(sx * 6, 2, .6, .6, .32); }
    for (const sx of [-1, 1]) stoneLantern(sx * 11.6, .32, 1.6, 0, 1.25);
    blob(0, 0, 12, 3.2, .45);
  }, { scale: 1 });
  // the 牌樓 itself: the 三間四柱三樓 builder at ×1.5 with the 「雲夢宗」 plaque
  const s2 = Object.assign({}, s, { name: '雲夢宗' });
  place(s2, gy + .32, () => gateBody(s2), { scale: k });
  noteBuilding(s, gy, 12, 16);
}
// 結界門 (torii-like barrier gate)
function barrierGate(x, z, yaw, name, o) {
  o = o || {}; const gy = H(x, z), hw = o.hw || 2.7, h = o.h || 5.4;
  beginChunk('barrier:' + name, { far: 1100 });
  sub(x, gy, z, yaw, () => {
    for (const sx of [-1, 1]) {
      style(C.stoneDk, M.STONE, .03); box(sx * hw, -.8, 0, .95, 1.3, .95, { ao0: .7 });
      style(C.verm, M.WOOD, .03); lathe(sx * hw, .5, 0, [[.3, 0], [.25, h - .3]], 8);
      style(C.dark, M.PLAIN); lathe(sx * hw, .5, 0, [[.33, 0], [.32, .5]], 8);
      colCircle(sx * hw, 0, .5, -1, h + .5);
    }
    const top = [], cap = [];
    for (let i = 0; i <= 12; i++) { const t = i / 6 - 1, xx = t * (hw + 1.35), yy = h + .1 + .62 * t * t * Math.abs(t); top.push([xx, yy, 0]); cap.push([xx * 1.03, yy + .42, 0]); }
    style(C.verm, M.WOOD, .02); sweep(top, .46, .44, { bot: 1 });
    style(C.tileDk, M.PLAIN); sweep(cap, .74, .14, { bot: 1 });
    style(C.verm, M.WOOD, .02); box(0, h - 1.15, 0, hw * 2 + 1.5, .36, .34, { bot: 1 });
    box(0, h - .8, 0, .3, .95, .3);
    plaque(0, h - .34, .2, 1.5, .62, name, 0, 0); plaque(0, h - .34, -.2, 1.5, .62, name, PI, 0);
    // talisman strips (結界符) glowing lilac
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      style([.5, .4, .8], M.GLOW); emis(.45); cP1 = 255;
      const xx = i * hw * .26, l = .42 + .2 * ((i + 4) % 2);
      face([xx - .06, h - 1.15 - l, .02], [xx + .06, h - 1.15 - l, .02], [xx + .06, h - 1.15, .02], [xx - .06, h - 1.15, .02]);
      emis(0);
    }
    light(0, h - 1.5, 0, 2.2, C.rune, .8, 'rune', true);
    hangLantern(-hw * .62, h - 1.15, 0, 1.0); hangLantern(hw * .62, h - 1.15, 0, 1.0);
  }, { scale: o.scale || 1 });
  A.buildings.push({ id: 'barrier:' + name, kind: 'barrier', name, x, y: gy, z, yaw, r: 4, h: 6.5 });
}

// ---- 石橋 -------------------------------------------------------------------------------------------
function buildBridge(s) {
  const a = s.a, b = s.b; if (!a || !b) return;
  const dx = b[0] - a[0], dz = b[2] - a[2], len = hyp(dx, dz), yaw = Math.atan2(dx, dz), y0 = (a[1] + b[1]) / 2;
  beginChunk('bridge:' + s.id, { far: 2200, refl: y0 < 12 });
  sub((a[0] + b[0]) / 2, y0, (a[2] + b[2]) / 2, yaw, () => {
    const hw = (s.w || 4) / 2, hd = len / 2, arch = s.arch || 1.5, big = len > 25, D = big ? 12 : 2.4, th = big ? 1.0 : .55, span = big ? .6 : .56, N = big ? 32 : 20;
    const dy = q => arch * 4 * q * (1 - q);
    const iy = q => { const e = (2 * q - 1) / span; return Math.abs(e) >= 1 ? -D - 6 : -D + (D + arch - th) * Math.sqrt(1 - e * e); };
    for (let i = 0; i < N; i++) {
      const q0 = i / N, q1 = (i + 1) / N, z0 = -hd + len * q0, z1 = -hd + len * q1, ya = dy(q0), yb = dy(q1), ia = Math.min(iy(q0), ya - th), ib = Math.min(iy(q1), yb - th);
      // deck
      style(C.step, M.STONE, .03, 3);
      face([-hw, ya, z0], [hw, ya, z0], [hw, yb, z1], [-hw, yb, z1], 0, z0, hw * 2, z1);
      for (const sx of [-1, 1]) {
        const x = sx * (hw + .12), xw = sx * hw;
        style(C.white, M.PLAIN, .02);     // cornice
        face([x, ya - .3, z0], [x, yb - .3, z1], [x, yb + .02, z1], [x, ya + .02, z0], z0, 0, z1, .3);
        face([xw, ya - .3, z0], [x, ya - .3, z0], [x, yb - .3, z1], [xw, yb - .3, z1]);
        face([x, ya + .02, z0], [x, yb + .02, z1], [xw, yb + .02, z1], [xw, ya + .02, z0]);
        style(C.stone, M.STONE, .03);     // spandrel
        face([xw, ia, z0], [xw, ib, z1], [xw, yb - .3, z1], [xw, ya - .3, z0], z0, ia, z1, ya, .7, 1);
        if (ia > -D - 5 || ib > -D - 5) {   // arch ring
          style(C.white, M.STONE, .03, 4); const xr = sx * (hw + .07), ra = Math.max(ia, -D - .0), rb = Math.max(ib, -D - .0);
          face([xr, ra, z0], [xr, rb, z1], [xr, rb + .62, z1], [xr, ra + .62, z0], z0, 0, z1, 1);
        }
      }
      // intrados
      if (ia > -D - 5 || ib > -D - 5) { style(C.stoneDk, M.STONE, .03); const ra = Math.max(ia, -D), rb = Math.max(ib, -D); face([-hw, ra, z0], [hw, ra, z0], [hw, rb, z1], [-hw, rb, z1], 0, z0, hw * 2, z1, .5, .5); }
    }
    // keystone ornaments
    for (const sx of [-1, 1]) { style(C.stone, M.PLAIN, .03); box(sx * (hw + .14), arch - th - .1, 0, .2, th + .1, .9, { bot: 1 }); }
    // balustrades following the deck
    for (const sx of [-1, 1]) {
      const pts = [], n = Math.round(len / 2.1);
      for (let i = 0; i <= n; i++) { const q = i / n; pts.push([sx * (hw - .14), dy(q), -hd + len * q]); }
      balustrade(pts, { collide: 1, sp: 9, h: 1.1 });
    }
    // end posts: lanterns
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      if (big) stoneLantern(sx * (hw + .75), 0, sz * (hd + .4), 0, 1.15);
      else stoneLantern(sx * (hw + .5), 0, sz * (hd + .3), 0, .8);
    }
    if (big) for (let i = 1; i < 6; i++) { if (i === 3) continue; const q = i / 6; for (const sx of [-1, 1]) hangLantern(sx * (hw + .12), dy(q) + .05, -hd + len * q, .8); }
    gRamp(0, 0, hw, hd, 0, 0, 0, 0, arch);
    noteBuilding(s, y0, len / 2, arch + 1.2);
  });
}

// ---- 劍冢祭壇 ---------------------------------------------------------------------------------------
function stoneSword(h, broken, runeK) {
  const bw = h * .075, bt = h * .02, yG = h * .7;
  style(C.stoneOld, M.STONE, .06, 5);
  const y0 = -1.6, y1 = broken ? h * (.35 + rnd() * .2) : yG, w0 = bw * .82, w1 = bw;
  const f = (xa, za, xb, zb, xa1, za1, xb1, zb1, yt0, yt1) => face([xa, y0, za], [xb, y0, zb], [xb1, yt1, zb1], [xa1, yt0, za1], 0, 0, hyp(xb - xa, zb - za), y1 - y0, .8, 1);
  const k = broken ? .5 : 0;
  f(-w0, 0, 0, bt, -w1, 0, 0, bt, y1 - k * bw, y1 + k * bw); f(0, bt, w0, 0, 0, bt, w1, 0, y1 + k * bw, y1 + 2 * k * bw);
  f(w0, 0, 0, -bt, w1, 0, 0, -bt, y1 + 2 * k * bw, y1 + k * bw); f(0, -bt, -w0, 0, 0, -bt, -w1, 0, y1 + k * bw, y1 - k * bw);
  // rune line
  style(C.rune, M.GLOW); emis(runeK === undefined ? .7 : runeK); cP1 = 160;
  for (const sz of [-1, 1]) face([-bw * .1, .3, sz * (bt + .012)], [bw * .1, .3, sz * (bt + .012)], [bw * .1, y1 - .4, sz * (bt + .012)], [-bw * .1, y1 - .4, sz * (bt + .012)], 0, 0, 1, 1);
  emis(0);
  if (!broken) {
    style(C.stoneDk, M.STONE, .05, 5);
    box(0, yG, 0, bw * 3.4, h * .05, bt * 4.5, { bot: 1 }); box(0, yG + h * .05, 0, bw * 1.5, h * .03, bt * 3.4);
    lathe(0, yG + h * .08, 0, [[bw * .36, 0], [bw * .3, h * .17]], 8);
    lathe(0, yG + h * .25, 0, [[bw * .3, 0], [bw * .6, h * .02], [bw * .62, h * .045], [bw * .3, h * .065], [0, h * .07]], 8);
    style(C.gold, M.GOLD); lathe(0, yG + h * .08, 0, [[bw * .4, 0], [bw * .4, h * .012]], 8);
  }
}
function brazier(x, y, z, s) {
  sub(x, y, z, 0, () => {
    style(C.stoneDk, M.PLAIN, .05); lathe(0, -.3, 0, [[.5, 0], [.42, .4], [.2, .6], [.18, 1.2], [.34, 1.4]], 8);
    style(C.bronze, M.PLAIN, .04); lathe(0, 1.1, 0, [[.3, 0], [.62, .2], [.7, .46], [.66, .5], [.5, .42], [0, .4]], 10);
    style(C.fire, M.FLAME); emis(1); cP1 = 255;
    lathe(0, 1.5, 0, [[.46, 0], [.38, .3], [.16, .8], [0, 1.25]], 8);
    lathe(0, 1.5, 0, [[.26, 0], [.2, .5], [0, .9]], 6, { phase: .5 });
    emis(0);
  }, { scale: s || 1 });
  light(x, y + 2.1 * (s || 1), z, 2.6 * (s || 1), C.fire, 1.5, 'fire', true);
  colCircle(x, z, .6 * (s || 1), y - .5, y + 1.7 * (s || 1));
}
function buildAltar(s) {
  const gy = baseY(s), R = s.arena || 24;
  if (s.minor) return buildShrine(s);
  beginChunk('altar:' + s.id, { far: 2200 });
  place(s, gy, () => {
    // three-tier round dais
    const tiers = [[6.4, .3], [4.9, .6], [3.5, .9]];
    for (const t of tiers) {
      const p = ngon(20, t[0]);
      style(C.stoneOld, M.STONE, .03); band(p, t[1] - .5, t[1], 0, 0, { ao0: .8 });
      style([.6, .63, .6], M.STONE, .02, 3); polyTop(p, t[1]);
      gCirc(0, 0, t[0] * Math.cos(PI / 20), t[1]);
    }
    // glowing array ring on the top tier
    style(C.rune, M.GLOW); emis(.6); cP1 = 140; band(ngon(20, 2.6), .915, .915, 0, .22); band(ngon(20, 1.5), .915, .915, 0, .12); emis(0);
    sub(0, .9, 0, .4, () => stoneSword(11.5, false, .9), { tx: .05 });
    colCircle(0, 0, 1.0, 0, 13);
    light(0, 5, 0, 5, C.rune, 1.2, 'rune', true);
    // ring of giant swords just outside the paved arena
    const n = 9;
    for (let k = 0; k < n; k++) {
      const a = (k + .5) / n * TAU + .2, rr = R + 2.6 + rnd() * 1.6, x = Math.sin(a) * rr, z = Math.cos(a) * rr;
      const w = toW(x, 0, z), ly = (H(w[0], w[2]) - gy), h = 7.5 + rnd() * 5, broken = (k % 4 === 2);
      sub(x, ly, z, a + PI / 2 + (rnd() - .5) * .9, () => stoneSword(h, broken, .55), { tx: (rnd() - .5) * .34, tz: (rnd() - .5) * .3 });
      colCircle(x, z, .85, ly - 1, ly + (broken ? h * .5 : h));
      light(x, ly + (broken ? 1.6 : h * .36), z, 2.2, C.rune, .6, 'rune', true);
    }
    // braziers + banners
    for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4, x = Math.sin(a) * (R - 3.2), z = Math.cos(a) * (R - 3.2); brazier(x, 0, z, 1.25); }
    for (let k = 0; k < 6; k++) { const a = k * TAU / 6 + .5, x = Math.sin(a) * (R + .6), z = Math.cos(a) * (R + .6), w = toW(x, 0, z); banner(x, H(w[0], w[2]) - gy, z, a + PI / 2, { col: k % 2 ? C.vermDk : [.32, .3, .42], variant: 2, h: 7 }); }
    noteBuilding(s, gy, R + 4, 13);
  });
}
function buildShrine(s) {
  const gy = baseY(s);
  beginChunk('shrine:' + s.id, { far: 900, refl: gy < 12 });
  place(s, gy, () => {
    platform(-2.4, 2.4, -1.8, 1.8, .4, { sink: 1.2, collide: false });
    style(C.stoneOld, M.STONE, .04); box(0, .4, -.5, 2.6, 2.2, 1.7, { ao1: .6 });
    style(C.dark, M.PLAIN); face([-.75, .7, .36], [.75, .7, .36], [.75, 2.1, .36], [-.75, 2.1, .36]);
    style(C.paper, M.GLOW); emis(.9); box(0, .75, .1, .5, .5, .3); emis(0);
    hipRoof(0, -.5, 2.3, 1.75, 2.6, 1.15, { up: .5, upLen: 1.2, swp: .3, tile: C.tileStone, ridge: C.stoneDk, hipW: .18, tipLen: .3, chiwen: .5 });
    colBox(0, -.5, 1.4, .95, 0, 0, 4.2);
    light(0, 1.1, .4, 1.6, C.lanternGlow, 1, 'lantern');
    stoneLantern(-3.4, 0, 1.6, 0, 1.6); stoneLantern(3.4, 0, 1.6, 0, 1.6);
    noteBuilding(s, gy, 3, 4);
  }, { scale: Math.max(s.scale || 1, .5) * 1.5 });
}
// 香爐 bronze ding on a stone plinth
function buildBurner(x, z, s) {
  const gy = H(x, z); s = s || 1;
  sub(x, gy, z, 0, () => {
    const p8 = ngon(8, 2.3);
    style(C.stone, M.STONE, .03); band(p8, -.6, .32, 0, 0, { ao0: .8 }); style(C.step, M.STONE, .02, 3); polyTop(p8, .32);
    const p8b = ngon(8, 1.5); style(C.white, M.STONE, .03); band(p8b, .32, .64, 0, 0); style(C.step, M.STONE, .02, 3); polyTop(p8b, .64);
    gCirc(0, 0, 2.1, .32); gCirc(0, 0, 1.38, .64);
    style(C.bronze, M.GOLD, .04, 1);
    for (let k = 0; k < 3; k++) { const a = k * TAU / 3 + .5; lathe(Math.sin(a) * .7, .64, Math.cos(a) * .7, [[.16, 0], [.2, .12], [.14, .5], [.22, .8]], 6); }
    lathe(0, 1.25, 0, [[.3, 0], [.85, .2], [1.08, .6], [1.02, 1.0], [.86, 1.2], [.98, 1.3], [1.0, 1.42], [.8, 1.42], [.78, 1.2]], 12);
    for (const sx of [-1, 1]) { box(sx * .98, 2.6, 0, .12, .62, .5, { bot: 1 }); }
    // pavilion lid on four posts
    for (const q of rectPoly(0, 0, .55, .55)) lathe(q[0], 2.6, q[1], [[.06, 0], [.06, .7]], 5);
    roofSkirt(rectPoly(0, 0, 1.05, 1.05), rectPoly(0, 0, .08, .08), 3.3, 4.0, { up: .35, upLen: .7, swp: .2, tile: C.bronze, ridge: C.bronze, hipW: .1, tipLen: .25, fh: .07, rows: [0, .35, .7, 1], aoTop: 1 });
    style(C.gold, M.GOLD); lathe(0, 3.98, 0, [[.1, 0], [.16, .12], [.06, .3], [0, .42]], 6);
    style(C.fire, M.GLOW); emis(.9); cP1 = 255; lathe(0, 2.62, 0, [[.7, 0], [.3, .16], [0, .2]], 10); emis(0);
    colCircle(0, 0, 1.25, 0, 4);
    light(0, 2.9, 0, 1.6, C.fire, .9, 'fire', true);
    blob(0, 0, 3.2, 3.2, .35);
  }, { scale: s });
  A.buildings.push({ id: 'burner', kind: 'burner', name: '香爐', x, y: gy, z, yaw: 0, r: 2.3 * s, h: 4.4 * s });
}

// ---- 長階 along world stair paths ----------------------------------------------------------------------
function roundPolyline(P, rad) {
  const out = [P[0]];
  for (let i = 1; i < P.length - 1; i++) {
    const v = P[i], a = P[i - 1], b = P[i + 1], la = hyp(a[0] - v[0], a[1] - v[1]), lb = hyp(b[0] - v[0], b[1] - v[1]);
    const ra = Math.min(rad, la * .45), rb = Math.min(rad, lb * .45);
    const A0 = [v[0] + (a[0] - v[0]) / la * ra, v[1] + (a[1] - v[1]) / la * ra], B0 = [v[0] + (b[0] - v[0]) / lb * rb, v[1] + (b[1] - v[1]) / lb * rb];
    for (let k = 0; k <= 5; k++) { const t = k / 5, u = 1 - t; out.push([u * u * A0[0] + 2 * u * t * v[0] + t * t * B0[0], u * u * A0[1] + 2 * u * t * v[1] + t * t * B0[1]]); }
  }
  out.push(P[P.length - 1]); return out;
}
function buildStairs(st) {
  const raw = st.pts.map(p => [p[0], p[2]]); if (raw.length < 2) return;
  const P = roundPolyline(raw, 5), cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + hyp(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = cum[cum.length - 1], run = .5, n = Math.max(1, Math.floor(L / run)), w = st.w || 4, hw = w / 2 - .25, grand = w >= 8;
  const at = (s, out) => {
    s = clamp(s, 0, L); let j = 0; while (j < P.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1); out[0] = lerp(P[j][0], P[j + 1][0], t); out[1] = lerp(P[j][1], P[j + 1][1], t); return out;
  };
  const bnd = [], p0 = [0, 0], p1 = [0, 0];
  for (let k = 0; k <= n; k++) {
    const s = k === n ? L : k * run; at(s, p0); const a = at(s - .9, [0, 0]), b = at(s + .9, p1);
    let tx = b[0] - a[0], tz = b[1] - a[1]; const l = hyp(tx, tz) || 1; tx /= l; tz /= l;
    bnd.push({ x: p0[0], z: p0[1], tx, tz, nx: tz, nz: -tx });
  }
  const ys = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    let y = -1e9;
    for (const q of [bnd[k], bnd[k + 1]]) for (const o of [-hw, 0, hw]) y = Math.max(y, H(q.x + q.nx * o, q.z + q.nz * o));
    ys[k] = y + .03;
  }
  beginChunk('stairs:' + st.id, { far: grand ? 1600 : 900, refl: ys[n - 1] < 8 || ys[0] < 8 });
  const kw = grand ? .55 : .4, kh = grand ? .34 : .26;
  for (let k = 0; k < n; k++) {
    const a = bnd[k], b = bnd[k + 1], y = ys[k];
    style(C.step, M.STONE, .035, 2);
    face([a.x - a.nx * hw, y, a.z - a.nz * hw], [a.x + a.nx * hw, y, a.z + a.nz * hw], [b.x + b.nx * hw, y, b.z + b.nz * hw], [b.x - b.nx * hw, y, b.z - b.nz * hw], 0, k * run, w, (k + 1) * run);
    const yp = k ? ys[k - 1] : y - .3;
    if (Math.abs(y - yp) > .012) { style(C.stoneDk, M.STONE, .03, 2); face([a.x - a.nx * hw, yp, a.z - a.nz * hw], [a.x + a.nx * hw, yp, a.z + a.nz * hw], [a.x + a.nx * hw, y, a.z + a.nz * hw], [a.x - a.nx * hw, y, a.z - a.nz * hw], 0, 0, w, Math.abs(y - yp), .7, .95); }
    // kerbs
    const ya = Math.max(y, k ? ys[k - 1] : y) + kh, yb = Math.max(y, k < n - 1 ? ys[k + 1] : y) + kh;
    for (const sg of [-1, 1]) {
      const i0 = hw * sg, i1 = (hw + kw) * sg;
      const A0 = [a.x + a.nx * i0, ya, a.z + a.nz * i0], A1 = [a.x + a.nx * i1, ya, a.z + a.nz * i1], B0 = [b.x + b.nx * i0, yb, b.z + b.nz * i0], B1 = [b.x + b.nx * i1, yb, b.z + b.nz * i1];
      style(C.white, M.PLAIN, .03); face(A0, A1, B1, B0, 0, 0, 1, 1);
      style(C.stone, M.STONE, .03);
      face([A0[0], ya - kh - .35, A0[2]], [B0[0], yb - kh - .35, B0[2]], B0, A0, k * run, 0, (k + 1) * run, kh + .35, .75, 1);
      face([B1[0], yb - kh - 1.3, B1[2]], [A1[0], ya - kh - 1.3, A1[2]], A1, B1, k * run, 0, (k + 1) * run, kh + 1.3, .65, 1);
    }
  }
  // posts / balustrades on the kerbs
  const sp = grand ? 2.5 : 5, m = Math.max(1, Math.round(L / sp));
  for (const sg of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= m; i++) {
      const k = Math.min(Math.round(i / m * n), n), q = bnd[k], kk = Math.min(k, n - 1), off = (hw + kw * .5) * sg;
      pts.push([q.x + q.nx * off, Math.max(ys[kk], ys[Math.max(kk - 1, 0)]) + kh, q.z + q.nz * off]);
    }
    if (grand) balustrade(pts, { sp: 99, collide: 1, sink: .5 });
    else for (let i = 0; i < pts.length; i++) { const p = pts[i]; style(C.stone, M.PLAIN, .04); box(p[0], p[1] - .3, p[2], .3, .75, .3); lathe(p[0], p[1] + .45, p[2], [[.16, 0], [.2, .08], [.12, .22], [0, .28]], 6); }
  }
  SP.push({ id: st.id, pts: P, cum, run, ys, hw: hw + .02, bb: [Math.min(...P.map(p => p[0])) - w, Math.max(...P.map(p => p[0])) + w, Math.min(...P.map(p => p[1])) - w, Math.max(...P.map(p => p[1])) + w] });
}
function buildLanternPath(s) {
  const pts = s.pts; if (!pts || pts.length < 2) return;
  beginChunk('lanterns:' + s.id, { far: 800, refl: pts.some(p => p[1] < 8) });
  let carry = (s.spacing || 9) / 2, idx = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[2] - a[2], l = hyp(dx, dz) || 1, tx = dx / l, tz = dz / l;
    while (carry < l) {
      const x = a[0] + tx * carry, z = a[2] + tz * carry;
      for (const sg of (s.both ? [-1, 1] : [(idx % 2) ? -1 : 1])) {
        const lx = x + tz * sg * s.offset, lz = z - tx * sg * s.offset;
        stoneLantern(lx, H(lx, lz), lz, Math.atan2(tx, tz), s.both ? 1.3 : 1.1);
      }
      idx++; carry += (s.spacing || 9);
    }
    carry -= l;
  }
}
// plaza dressing: vista balustrade on the west rim, lantern ring, incense burner
function buildPlaza() {
  beginChunk('plaza', { far: 1200 });
  buildBurner(0, -3, 1.15);
  const R = 31.8;
  for (let k = 0; k < 12; k++) {
    const a = k * TAU / 12 + TAU / 24, x = Math.sin(a) * R, z = Math.cos(a) * R;
    if (Math.abs(x) < 8 && z < 0) continue; if (z > 4 && Math.abs(x) < 22) continue;
    stoneLantern(x, H(x, z), z, a, 1.35);
  }
  beginChunk('vista', { far: 900 });
  const pts = [], Rr = 44.4;
  for (const arc of [[139, 189.2, 18], [203.2, 210.4, 3]]) {
    const pts = [];
    for (let i = 0; i <= arc[2]; i++) { const a = lerp(arc[0], arc[1], i / arc[2]) * PI / 180, x = Math.cos(a) * Rr, z = Math.sin(a) * Rr; pts.push([x, H(x, z), z]); }
    const posts = balustrade(pts, { sp: 99, collide: 1, sink: .6, h: 1.1 });
    for (let i = 3; i < posts.length; i += 6) { const p = posts[i]; hangLanternPost(p[0] * 1.012, p[1], p[2] * 1.012); }
  }
  // 望雲亭: a viewing pavilion on the rim beside the spawn, facing the great waterfall
  const va = 196.2 * PI / 180, vx = Math.cos(va) * 42.6, vz = Math.sin(va) * 42.6;
  buildPavilion({ id: 'pavVista', kind: 'pavilion', name: '望雲亭', x: vx, z: vz, yaw: Math.atan2(-vx, -vz), scale: 1.0 }, { N: 6, double: false, R: 2.9, closed: true });
}
function hangLanternPost(x, y, z) {
  const yaw = Math.atan2(-x, -z);
  sub(x, y, z, yaw, () => {
    style(C.vermDk, M.WOOD); lathe(0, 0, 0, [[.07, 0], [.055, 3.1]], 6);
    sweep([[0, 3.0, -.05], [0, 3.12, .35], [0, 3.05, .7]], .06, .06, { bot: 1 });
    style(C.gold, M.GOLD); lathe(0, 3.1, 0, [[.07, 0], [.03, .16], [0, .2]], 6);
    hangLantern(0, 3.05, .66, 1.1);
  });
}

// ====================================================================================================
// 5. build all
// ====================================================================================================
function safeBuild(label, fn) { try { fn(); } catch (e) { endChunk(); XX.logErr('arch:' + label, e); } }
function buildAll() {
  const Wd = XX.world || {}, sites = Wd.sites || [];
  rnd = XX.rng ? XX.rng(4040) : Math.random;
  let k = 0;
  for (const s of sites) {
    k++;
    safeBuild(s.id || s.kind, () => {
      switch (s.kind) {
        case 'hall': buildHall(s); break;
        case 'pagoda': buildPagoda(s, { N: (s.floors || 7) >= 7 ? 8 : 6 }); break;
        case 'tower': buildPagoda(s, { N: 4, floors: 3, r0: 6.2, dr: 1.0, h0: 4.6, dh: .5, over: 2.5, up: 1.1, upLen: 3, rise: 1.6, topRise: 3.4, finial: 1.5 }); break;
        case 'pavilion': buildPavilion(s, { N: (k % 2) ? 6 : 4, double: s.id === 'pavMaple' || s.id === 'pavLake', refl: true, R: s.id === 'pavStair' ? 3.0 : 3.2 }); break;
        case 'gate': buildGate(s); break;
        case 'bridge': buildBridge(s); break;
        case 'altar': buildAltar(s); break;
        case 'lanternPath': buildLanternPath(s); break;
      }
    });
  }
  for (const st of (Wd.stairs || [])) safeBuild('stairs:' + st.id, () => buildStairs(st));
  if (Wd.padAt && Wd.padAt(0, 0)) safeBuild('plaza', buildPlaza);
  // barrier gates: boss arena entrance + path heads
  safeBuild('barriers', () => {
    const head = (id, name, back, o) => {
      const st = (Wd.stairs || []).find(q => q.id === id); if (!st) return;
      const p = st.pts, a = back ? p[p.length - 1] : p[0], b = back ? p[p.length - 2] : p[1];
      const dx = b[0] - a[0], dz = b[2] - a[2], l = hyp(dx, dz) || 1, off = (o && o.off) || 2;
      barrierGate(a[0] + dx / l * off, a[2] + dz / l * off, Math.atan2(-dx, -dz), name, Object.assign({ hw: (st.w || 4) / 2 + .55 }, o));
    };
    head('swordRoad', '劍冢', true, { off: 3, h: 6.2 });
    head('stairsLake', '觀瀑', false, { off: 2.5 });
    head('coldStairs', '寒潭', false, { off: 3 });
    head('mapleClimb', '聽濤', false, { off: 4 });
  });
  endChunk();
  // [XX town] registered builders run after arch's own content (sect stats snapshot first: arch output stays unchanged)
  A.statsArch = { tris: ni / 3, verts: nv, chunks: A.chunks.length, colliders: nCol, lights: A.lights.length, ground: GP.length };
  for (const b of builders) safeBuild(b.label, () => { b.fn(A.kit); endChunk(); });
  GPT = GP; colTag = null; lightNoPool = false; T = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], x: 0, y: 0, z: 0, k: 1, yaw: 0 };
  endChunk();
}
// [XX town] additive builder API (docs/modules/town.md §2.7): fn(kit) runs inside buildAll, after arch's own content
const builders = [];
A.addBuilder = function (label, fn) { if (typeof fn === 'function') builders.push({ label: String(label || 'builder'), fn }); };
A.kit = {
  sub, toW, V, Q, TRI, face, box, lathe, cyl, sweep, rectPoly, ngon, polyInfo, offsetPoly, band, polyTop, roofSkirt, xieshan, hipRoof, column, hangLantern,
  stoneLantern, balustrade, stepsBlock, platform, plaque, banner, latticeWalls, chiwen, beginChunk, endChunk, style, col, mat, emis, ao, colBox, colCircle,
  gRamp, gBox, gCirc, light, blob, plaqueId, C, M: Object.assign({}, M, { PLASTER: 14, WILLOW: 15, FLOAT: 16 }), H,
  rnd: () => rnd(),
  get nv() { return nv; }, get ni() { return ni; }, get T() { return T; },
  groundTarget(list) { GPT = list || GP; },
  plaqueTry(name, st) { const key = st && st.key ? name + '|' + st.key : name; if (plaques.indexOf(key) < 0 && plaques.length >= 48) return -1; return plaqueId(name, st); },
  plaqueCount() { return plaques.length; },
  groundEval(list, x, z, curY) { return evalPrims(list, x, z, (curY === undefined || curY === null) ? 1e9 : curY + .5001, null); },
  colTag(tag) { colTag = tag || null; },
  noPool(on) { lightNoPool = !!on; },
  setEmis(e) { cE = clamp(e, 0, 255); }, setP(p1, p2) { if (p1 !== undefined) cP1 = clamp(p1, 0, 255); if (p2 !== undefined) cP2 = clamp(p2, 0, 255); }
};

// ====================================================================================================
// 6. GL: shader, buffers, draw
// ====================================================================================================
const VS = `layout(location=0) in vec3 aPos; layout(location=1) in vec2 aUV; layout(location=2) in vec4 aNor; layout(location=3) in vec4 aCol; layout(location=4) in vec4 aMat;
out vec3 vW; out vec3 vN; out vec2 vUV; out vec4 vC; out float vAO; flat out vec3 vM;
void main(){
  vec3 p=aPos; vec3 m=aMat.xyz*255.;
  if(abs(m.x-8.)<.5){ float w=aMat.y; float ph=uTime*1.7+p.x*.6+p.z*.6+p.y*1.1; p+=normalize(aNor.xyz)*(sin(ph)*.16+sin(ph*2.3+1.)*.06)*w; p.y+=abs(sin(ph*.5))*.05*w; }
  if(abs(m.x-13.)<.5){ float w=clamp(aUV.y*1.2,0.,1.); float ph=uTime*7.+p.x*3.+p.z*2.; p.x+=sin(ph+p.y*4.)*.07*w; p.z+=cos(ph*1.3+p.y*5.)*.07*w; p.y+=sin(ph*1.7)*.06*w; }
  if(m.x>14.5){                                                                                     // [XX town] willow strands / floating boats
    if(m.x<15.5){ float w=aUV.y; float ph=uTime*1.05+m.y*.0246+p.x*.11+p.z*.07;
      p.x+=(sin(ph)*.034+sin(ph*2.3+1.7)*.012)*w*w; p.z+=(cos(ph*.8+.6)*.026+sin(ph*1.9)*.01)*w*w; }
    else if(m.x<16.5){ vec2 c0=p.xz-aUV; float ph=uTime+fract(sin(dot(floor(c0*2.),vec2(12.9898,78.233)))*43758.5)*6.28;
      p.y+=sin(ph*1.3)*.03+sin(ph*.71+1.)*.015+(sin(ph*1.1)*aUV.x+cos(ph*.9)*aUV.y)*.022; }
  }
  vW=p; vN=aNor.xyz; vAO=aNor.w; vUV=aUV; vC=aCol; vM=m; gl_Position=uVP*vec4(p,1.);
}`;
const FS = `${XX_SURFACE_FS}
${STONE_FS}
in vec3 vW; in vec3 vN; in vec2 vUV; in vec4 vC; in float vAO; flat in vec3 vM; out vec4 o;
uniform vec4 xaLamp; uniform highp sampler2D xaTex; uniform vec4 xaP; uniform vec4 xaPl;
uniform vec4 xaCmfTile; uniform vec4 xaCmfVerm;
void main(){
  if(vW.y<uClipY)discard;
  float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  if(xaPl.w>0.&&vW.z<-195.){                                                                       // [XX town] see-through: dither out what stands between the camera and the player
    vec3 sg=xaPl.xyz-uCam; float L2=max(dot(sg,sg),.01), t=dot(vW-uCam,sg)/L2, Ls=sqrt(L2);
    float tmax=1.-.55/Ls;
    if(t>0.&&t<tmax){ float dd=length(vW-uCam-sg*t), rr=mix(xaPl.w*1.25,xaPl.w,t);
      float k=(1.-smoothstep(rr*.7,rr,dd))*(1.-smoothstep(tmax-.12,tmax,t)); if(ign<k*.82)discard; }
    float cn=1.-smoothstep(.5,1.6,length(vW-uCam)); if(ign<cn*.9)discard;                              // props right at the lens fade instead of filling the screen
  }
  vec3 N=normalize(vN); vec3 Vd=normalize(uCam-vW);
  bool back=dot(N,Vd)<0.; if(back)N=-N;
  int m=int(vM.x+.5); float p1=vM.y, p2=vM.z;
  vec3 c=vC.rgb; float em=vC.a; float spec=0.; float ao=vAO; vec3 glow=vec3(0.);
  if(vW.z>-195.){                                                                                   // [XX ch2] live CMF reskin for sect architecture (town stays unchanged)
    if(m==1&&!back&&xaCmfTile.w>0.){ float lm=max(.18,dot(c,vec3(.299,.587,.114))); c=mix(c,xaCmfTile.rgb*(lm*2.55),xaCmfTile.w); }
    else if(m==4&&xaCmfVerm.w>0.){ float lm=max(.18,dot(c,vec3(.299,.587,.114))); c=mix(c,xaCmfVerm.rgb*(lm*2.65),xaCmfVerm.w); }
  }
  float nz=vnoise(vW.xz*.9+vW.y*.7);
  if(m==1){
    if(back){ float r=step(.5,fract(vUV.x*2.2)); c=p2>.5?mix(vec3(.15,.11,.08),vec3(.23,.17,.12),r):mix(vec3(.30,.09,.07),vec3(.44,.13,.09),r); ao*=.62; }   // [XX town] p2: brown rafters
    else{
      float tu=fract(vUV.x/.44), rv=vUV.y/.4, rf=fract(rv);
      float rdg=abs(tu-.5)*2.;
      float sh=mix(1.12,.56,smoothstep(.3,.95,rdg));
      sh*=.84+.16*smoothstep(0.,.22,rf);
      float tv=hash12(vec2(floor(vUV.x/.44),floor(rv)));
      c*=sh*(.86+.26*tv);
      c=mix(c,c*vec3(.9,1.0,.94)+vec3(.0,.015,.01),smoothstep(.55,.9,vnoise(vW.xz*.35+7.)));
      spec=.55*(1.-smoothstep(.2,.6,rdg));
    }
  }else if(m==2){
    vec2 sc=p2>.5?vec2(.72,.36)*(1.+.25*step(.5,fract(floor(vUV.y/.36)*.37))):p1<.5?vec2(.9,.45):p1<1.5?vec2(1.4,.6):p1<2.5?vec2(1.6,3.):p1<3.5?vec2(1.25,1.25):p1<4.5?vec2(.5,2.):vec2(3.,1.6);
    float row=floor(vUV.y/sc.y); vec2 q=vec2(vUV.x/sc.x+mod(row,2.)*.5,vUV.y/sc.y); vec2 f=fract(q);
    c*=.86+.25*hash12(floor(q)+3.);
    float distStone=distance(vW,uCam);
    vec3 axisN=vec3(0.,1.,0.);
    c=paver(c,vUV,q,sc,distStone,axisN);
    vec3 tangent=abs(N.y)>.85?vec3(1,0,0):normalize(cross(vec3(0,1,0),N));
    N=normalize(N+tangent*axisN.x+cross(tangent,N)*axisN.z);
    c*=.87+.24*nz;
    if(p1>4.5){ c=mix(c,vec3(.36,.46,.38),.35*smoothstep(.4,.8,vnoise(vW.xz*.8+vW.y*.5))); }
    if(p2>.5){                                                                                     // [XX town] canal revetment: wet below the waterline, moss band above it
      float wl=.28+.08*vnoise(vW.xz*1.3);
      c=mix(c,c*vec3(.42,.46,.42),1.-smoothstep(wl-.05,wl+.05,vW.y));
      c=mix(c,vec3(.25,.33,.24),(1.-smoothstep(wl+.1,wl+.75+.4*vnoise(vW.xz*2.1),vW.y))*step(wl,vW.y)*.6);
      c=mix(c,c*vec3(.75,.78,.74),smoothstep(.6,.9,vnoise(vec2(vUV.x*1.7,vW.y*.5)))*.5);
    }
  }else if(m==3){
    float fu=fract(vUV.x), v=vUV.y, Hm=p2/20.;
    float fr=max(max(step(fu,.06),step(.94,fu)),max(step(v*Hm,.08),step(Hm-.1,v*Hm)));
    float lat0=p1<.5?.36:(p1<1.5?.44:(p1<2.5?0.:.36));
    vec3 body=c;
    if(p1>.5&&p1<1.5&&v<lat0){ c=mix(vec3(.86,.82,.74),c,.0); c*=.92+.14*nz; fr=0.; float rail=step(lat0-.04,v); c=mix(c,body*.7,rail); }
    else if(p1>2.5&&v<lat0){ float pan=step(abs(fu-.5),.3)*step(abs(v/lat0-.5),.32); c=mix(body,body*.72,pan*.6); }
    else if(v<lat0){ float pan=step(abs(fu-.5),.32)*step(abs(v/lat0-.5),.34); float edge=pan*(1.-step(abs(fu-.5),.27)*step(abs(v/lat0-.5),.28)); c=mix(body,body*.78,pan); c=mix(c,vec3(.85,.62,.22),edge*.7); }
    else if(fr<.5){
      vec2 g=vec2(fu*1.0,(v-lat0)*Hm)/.2; vec2 gf=fract(g);
      float bar=max(step(gf.x,.24),step(gf.y,.24));
      vec2 g2=fract(g*.5); float bar2=step(abs(g2.x-.5),.06)+step(abs(g2.y-.5),.06);
      bar=max(bar,min(bar2,1.)*step(.5,fract(floor(g.x*.5)*.5+floor(g.y*.5)*.5)));
      float lit=step(.28,hash12(floor(vec2(vUV.x,vW.y*.31)+floor(vW.xz*.11))));
      vec3 paper=vec3(.80,.72,.56);
      if(bar<.5){ c=paper*(.8+.2*nz); glow=vec3(1.,.66,.3)*xaLamp.x*1.35*lit*(.8+.2*nz); ao=mix(ao,1.,.5); }
      else c=mix(body,vec3(.55,.36,.14),.35);
    }
    if(fr>.5) c=body*.86;
  }else if(m==4){
    c*=.92+.16*nz;
    spec=.12;
  }else if(m==5){
    float always=p1/255.;
    float k=max(xaLamp.x,always);
    float fl=.88+.12*sin(uTime*6.+hash12(floor(vW.xz*2.))*40.);
    glow=c*em*(.18+2.3*k)*fl*xaLamp.y;
    c*=.75+.25*k;
  }else if(m==6){
    float u=vUV.x/.62, fu=fract(u), v=vUV.y;
    float tier=floor(v*3.), tv=fract(v*3.);
    float w=.34+.2*tier; float inb=step(abs(fu-.5),w*.5);
    vec3 a=mix(vec3(.09,.19,.30),vec3(.08,.26,.25),step(.5,fract(floor(u)*.5)));
    a=mix(a,a.zyx*vec3(.9,1.,.8)+vec3(.02),step(.5,fract(tier*.5))*.45);
    vec3 gap=vec3(.20,.07,.05);
    c=mix(gap,a,inb);
    float ed=inb*(1.-step(abs(fu-.5),w*.5-.05))+inb*step(tv,.14);
    c=mix(c,vec3(.72,.56,.25),ed*.55);
    c*=.50+.42*v; ao*=.70+.25*inb;
  }else if(m==7){
    if(p1>.5){ c*=.85+.3*nz; c=mix(c,vec3(.22,.42,.36),.3*smoothstep(.5,.85,vnoise(vW.xy*1.7+vW.z))); spec=.5; }
    else{ spec=1.2; c*=.95+.2*nz; glow=c*.10; }
  }else if(m==8&&p2>2.5){                                                                          // [XX town] plain cloth (藍印花布 dots on indigo) or a glyph pennant (atlas cell p2-10)
    if(p2>9.5){ float idx=p2-10.; vec2 uv=vec2(vUV.y,vUV.x); vec2 t=vec2((mod(idx,4.)+uv.x)/4.,(floor(idx/4.)+1.-uv.y)/12.); c=texture(xaTex,t).rgb; c*=c; }
    else{ c*=.94+.06*sin(vUV.x*80.)*sin(vUV.y*64.);
      if(c.b>c.r*1.3){ float cx2=floor(vUV.x*6.); vec2 q=fract(vec2(vUV.x*6.,vUV.y*8.+.5*mod(cx2,2.)))-.5; c=mix(c,vec3(.84,.85,.82),smoothstep(.2,.13,length(q))*.85); } }
    c*=.9+.2*sin(vUV.y*9.+uTime*1.7+vW.x)*.5; ao=1.;
  }else if(m==8){
    float bd=max(step(vUV.x,.09),step(.91,vUV.x)); bd=max(bd,max(step(vUV.y,.03),step(.955,vUV.y)));
    vec3 body=c; c=mix(body,vec3(.95,.74,.30),bd);
    vec2 e=vec2(vUV.x-.5,(vUV.y-.3)*3.8); float d=length(e);
    float ring=smoothstep(.36,.33,d)*smoothstep(.24,.27,d)+smoothstep(.13,.10,d);
    float st=step(abs(vUV.x-.5),.035)*step(.48,vUV.y)*step(vUV.y,.9);
    c=mix(c,vec3(.98,.86,.52),max(ring,st)*(1.-bd));
    float tail=step(.955,vUV.y)*step(.5,fract(vUV.x*5.)); if(tail>.5&&vUV.y>.97)discard;
    c*=.9+.2*sin(vUV.y*9.+uTime*1.7+vW.x)*.5;
    ao=1.;
  }else if(m==9){
    float idx=p1; vec2 uv=p2>.5?vec2(1.-vUV.y,vUV.x):vUV; vec2 t=vec2((mod(idx,4.)+uv.x)/4.,(floor(idx/4.)+1.-uv.y)/12.);
    c=texture(xaTex,t).rgb; c*=c; spec=.2; glow=c*vec3(1.,.8,.5)*.12*xaLamp.x;
  }else if(m==11&&p1>.5){                                                                          // [XX town] small dark 瓦當 alternating with pointed 滴水
    float uu=vUV.x/.2, fu=fract(uu), alt=mod(floor(uu),2.);
    float dd=length(vec2((fu-.5)*.2,(vUV.y-.5)*.18)/.05);
    float drip=step(abs(fu-.5)*2.,clamp((vUV.y-.12)/.6,0.,1.))*step(vUV.y,.78);
    float disc=smoothstep(1.,.85,dd), ring=smoothstep(.75,.62,dd)*smoothstep(.4,.55,dd);
    c*=mix(.78,1.0,alt>.5?drip:disc); c*=1.+.12*ring*(1.-alt);
  }else if(m==11){
    float fu=fract(vUV.x/.44); float d=length(vec2((fu-.5)*.44,(vUV.y-.5)*.2)/.1);
    c=mix(c*.8,c*1.35+vec3(.04,.05,.04),smoothstep(1.,.8,d));
    c=mix(c,vec3(.80,.62,.28),smoothstep(.45,.3,d)*.5);
  }else if(m==12){
    float u=vUV.x, fu=fract(u/2.4);
    float seg=step(.12,fu)*step(fu,.88);
    vec3 a=c, b=vec3(.10,.17,.30);
    float dm=abs(fract(u/2.4*2.+.5)-.5)*2.;
    c=mix(b,a,step(.45,dm));
    float gl=step(abs(dm-.45),.05)+ (1.-seg);
    float vb=step(vUV.y,.07)+step(.55,vUV.y)*step(vUV.y,.6);
    c=mix(c,vec3(.74,.57,.26),clamp(gl,0.,1.)*.55);
    c=mix(c,vec3(.74,.57,.26),clamp(vb,0.,1.)*.32);
    c*=.86+.2*nz;
  }else if(m==14){                                                                                 // [XX town] PLASTER lime wash
    float hy=vUV.y, top=max(p2/20.,.5);
    float n2=vnoise(vW.xz*.45+vW.y*.3+p1), n3=vnoise(vec2(vUV.x*2.3,vW.y*.6)+p1*.7);
    float damp=1.-smoothstep(.2,1.25+.5*n2,hy);
    c=mix(c,c*vec3(.56,.59,.54),damp*.85);
    float st=smoothstep(.45,1.,vnoise(vec2(vUV.x*3.1+p1,1.7)))*smoothstep(top-3.2,top-.05,hy)*(.55+.45*n3);
    st=max(st,smoothstep(.62,.95,vnoise(vec2(vUV.x*7.3+p1*1.3,hy*.35)))*smoothstep(top-1.8,top-.1,hy)*.8);  // drip streaks under the coping
    c=mix(c,c*vec3(.60,.61,.60),st*.75);
    c=mix(c,c*vec3(.68,.74,.64),smoothstep(.58,.9,n2)*.6);                                             // grey-green mould patches
    vec4 lime=mineral(vUV*.73,distance(uCam,vW)*.73);
    c*=.92+.10*nz+.28*(lime.b-.5)-.16*(1.-lime.a); c=min(c,vec3(.86));
  }else if(m==15){                                                                                 // [XX town] WILLOW strands: fine lanceolate leaves
    float cd=distance(vW,uCam); if(ign<1.-smoothstep(1.2,3.6,cd))discard;                       // fade strands right in front of the camera
    float v=vUV.y, Lf=.085, sg=floor(v/Lf), q=fract(v/Lf), sd=mod(sg,2.)*2.-1.;
    float cx=.5+sd*(.1+.26*q), lw=.15*sin(q*3.1416)*(1.-.3*q);
    float leaf=max(step(abs(vUV.x-cx),lw),step(abs(vUV.x-.5),.035));
    float fw=fwidth(v/Lf); leaf=mix(leaf,step(ign,.78),smoothstep(.35,.8,fw));                   // sub-pixel leaves: stable dither instead of shimmer
    if(leaf<.5)discard;
    c*=.84+.26*hash12(vec2(sg,p1))+.1*smoothstep(1.,3.,v);
    float bl=pow(max(dot(-Vd,uL),0.),3.);
    glow=uSunC*c*.45*bl*(1.-uNight);
    ao=mix(ao,1.,.4); spec=.15;
  }else if(m==16){                                                                                 // [XX town] FLOAT (boats; timber look)
    c*=.92+.16*nz; spec=.1;
  }else if(m==13){
    float t=clamp(vUV.y/(p1>.5&&p1<200.?p1/128.:1.2),0.,1.);                                            // [XX town] p1: small hearth flames (height p1/128 m)
    float fn=vnoise(vec2((vW.x+vW.z)*3.2,vW.y*2.4-uTime*3.6))*.7+vnoise(vec2((vW.x-vW.z)*7.,vW.y*5.-uTime*6.))*.3;
    if(fn<t*1.25-.22)discard;                       // [visual] ragged, licking flame tongues instead of a solid cone
    c=mix(vec3(1.,.84,.40),vec3(1.,.30,.06),clamp(t*1.2+(.5-fn)*.5,0.,1.));
    glow=c*(1.5-.8*t)*(.85+.15*sin(uTime*11.+vW.x*5.))*xaLamp.y; c*=.5;
  }else{
    c*=.93+.14*nz;
  }
  float sh=treeSh(vW,N);
  float ndl=dot(N,uL);
  float toon=smoothstep(-.12,.32,ndl);
  float occ=smoothstep(.25,.95,ao);
  float dir=toon*sh*mix(.35,1.,occ);
  vec3 am=mix(uAmb,vec3(dot(uAmb,vec3(.3333)))*vec3(1.04,1.,.95),m==14?.8:.38);                // [XX town] plaster: soft grey shade, not blue          // [visual] less blue in the shade of stone and timber
  vec3 lit=am*(.66+.34*N.y)*(.45+.55*ao)+uSunC*dir*.90;
  lit+=uAmb*vec3(.9,.8,.6)*.12*max(-N.y,0.)+uSunC*.09*(1.-toon)*(1.-.5*N.y)*ao;
  if(m==14) lit+=am*.30*(.6+.4*ao)+uSunC*.05;                                                  // [XX town] lime plaster: soft bounce light in the shade
  vec3 col=c*lit*shTint(min(sh,mix(.5,1.,occ))*toon);
  float fres=pow(1.-max(dot(N,Vd),0.),3.);
  col+=fres*uHor*.16*xaP.x*(.4+.6*ao)*(.5+.5*N.y+.3);
  vec3 Hh=normalize(uL+Vd);
  if(uSurface>.5 && m==7){
    // Polished gold vs weathered bronze.
    col=xsMetal(c,col,N,Vd,sh,p1>.5?.56:.32,clamp(ao,0.,1.));
  }else if(uSurface>.5 && (m==1||m==2||m==4)){
    float wet=m==2&&p2>.5?1.-smoothstep(.23,.43,vW.y):0.;
    float rough=m==1?.42:m==4?.59:mix(.81,.31,wet);
    col+=xsBRDF(N,Vd,vec3(.04),rough,sh*occ)*(.23+.24*wet);
  }else col+=uSunC*spec*pow(max(dot(N,Hh),0.),36.)*dir*.6;
  col+=glow*xaLamp.z;
  if(xaLamp.w>.5&&vW.z<-199.){                                                                      // [XX town] lantern-lit streets: warm low fill on walls near street level at night
    float tn=xaLamp.x*(1.-smoothstep(.5,5.5,vW.y-1.6))*smoothstep(-199.,-203.,vW.z);
    col+=c*vec3(1.,.58,.28)*.30*tn*(.55+.45*ao)*xaLamp.z;
  }
  o=vec4(fog(col,vW),1.);
}`;

let prog = null, vao = null, tex = null, haloProg = null, haloVAO = null, haloIB = null, poolVAO = null, nHalo = 0, blobProg = null, blobVAO = null, nBlob = 0;

function makePlaqueTex() {
  try {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 1536; const g = cv.getContext('2d');   // [XX town] 4 × 12 cells
    g.fillStyle = '#10203a'; g.fillRect(0, 0, 1024, 1536);
    for (let i = 0; i < 48; i++) {
      const cx = (i % 4) * 256, cy = Math.floor(i / 4) * 128, name = plaques[i] || '';
      if (plaqueSt[i]) { paintCell(g, cx, cy, plaqueSt[i]); continue; }   // [XX town] styled cells
      const gr = g.createLinearGradient(0, cy, 0, cy + 128); gr.addColorStop(0, '#14294a'); gr.addColorStop(1, '#0b1730');
      g.fillStyle = gr; g.fillRect(cx, cy, 256, 128);
      g.strokeStyle = '#e8b84a'; g.lineWidth = 5; g.strokeRect(cx + 7, cy + 7, 242, 114);
      g.lineWidth = 1.5; g.strokeRect(cx + 15, cy + 15, 226, 98);
      const n = Math.max(name.length, 1), fs = Math.min(84, 210 / n);
      g.font = '900 ' + fs + 'px "Noto Serif TC","Noto Serif CJK TC","Songti TC","PMingLiU",serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#f6cf6a'; g.shadowColor = '#5a3a08'; g.shadowBlur = 4;
      const sp = Math.min(fs * 1.08, 216 / n);
      for (let k = 0; k < name.length; k++) g.fillText(name[k], cx + 128 + (k - (name.length - 1) / 2) * sp, cy + 67);
      g.shadowBlur = 0;
    }
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    return t;
  } catch (e) { try { gl.activeTexture(gl.TEXTURE0); } catch (e2) { } XX.logErr('arch:plaque', e); return null; }
}

// [XX town] styled plaque cell: lacquer sign boards, cloth 幌子 glyphs, vertical columns (rotated -90°, read with p2=1)
function paintCell(g, cx, cy, st) {
  const name = st.text || '', n = Math.max(name.length, 1);
  g.save();
  const gr = g.createLinearGradient(0, cy, 0, cy + 128); gr.addColorStop(0, st.bg || '#1a1410'); gr.addColorStop(1, st.bg2 || st.bg || '#0e0a08');
  g.fillStyle = gr; g.fillRect(cx, cy, 256, 128);
  if (st.cloth) { g.globalAlpha = .12; for (let k = 0; k < 40; k++) { g.fillStyle = k % 2 ? '#000' : '#fff'; g.fillRect(cx, cy + k * 3.2, 256, 1); } g.globalAlpha = 1; }
  if (st.border) { g.strokeStyle = st.border; g.lineWidth = 6; g.strokeRect(cx + 6, cy + 6, 244, 116); g.lineWidth = 1.5; g.strokeRect(cx + 15, cy + 15, 226, 98); }
  const font = (fs) => '900 ' + fs + 'px "Noto Serif TC","Noto Serif CJK TC","Songti TC","PMingLiU",serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = st.fg || '#f0c860';
  if (st.shadow !== false) { g.shadowColor = st.shadow || 'rgba(0,0,0,.6)'; g.shadowBlur = 4; }
  if (st.v) {         // vertical column: quad top -> cell left, quad left -> cell bottom
    g.translate(cx + 128, cy + 64); g.rotate(-Math.PI / 2);
    const fs = Math.min(100, 220 / n), sp = Math.min(fs * 1.05, 236 / n); g.font = font(fs);
    for (let k = 0; k < name.length; k++) g.fillText(name[k], 0, (k - (n - 1) / 2) * sp + 4);
  } else if (st.sq) { // one glyph on a square quad
    g.translate(cx + 128, cy + 64); g.scale(1.9, 1); g.font = font(98); g.fillText(name[0] || '', 0, 3);   // [XX town] the 256×128 cell lands on a square quad: pre-STRETCH x so the glyph reads square
  } else {
    const fs = Math.min(84, 210 / n), sp = Math.min(fs * 1.08, 216 / n); g.font = font(fs);
    for (let k = 0; k < name.length; k++) g.fillText(name[k], cx + 128 + (k - (n - 1) / 2) * sp, cy + 67);
  }
  g.restore();
}

function initGL() {
  prog = program(VS, FS, 'xaArch');
  vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(AB, 0, nv * VSZ), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, VSZ, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, VSZ, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.BYTE, true, VSZ, 20);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, VSZ, 24);
  gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, VSZ, 28);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, IX.subarray(0, ni), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  tex = makePlaqueTex();
  A.stats.tris = ni / 3; A.stats.verts = nv; A.stats.chunks = A.chunks.length; A.stats.colliders = nCol; A.stats.lights = A.lights.length;
  AB = F = B = I8 = IX = null;   // free the CPU copies
}

// ---- halos: additive glow sprites on the light points (canvas pass, depth-tested against the scene) -----
const HVS = `layout(location=0) in vec2 aQ; layout(location=1) in vec4 aI; layout(location=2) in vec4 aC;
uniform vec4 xaH; out vec2 vQ; out vec3 vCol; out float vDepth;
void main(){
  vec3 c=aI.xyz; vec3 tc=normalize(uCam-c); c+=tc*min(.7,distance(uCam,c)*.4);
  vec4 cp=uVP*vec4(c,1.);
  float k=mix(xaH.x,1.,aC.a);
  float fl=.86+.14*sin(uTime*5.+aI.x*3.1+aI.z*1.7);
  float sz=max(aI.w*xaH.z*1.9,cp.w*.0042);
  cp.xy+=aQ*sz*vec2(xaH.y,1.)*1.804;
  vQ=aQ; vCol=aC.rgb*k*fl*xaH.w*min(1.,aI.w*xaH.z*1.9/max(sz,1e-4)*1.6+.25); vDepth=cp.z/cp.w*.5+.5;
  gl_Position=k>.01&&cp.w>.1?cp:vec4(2.,2.,2.,1.);
}`;
const HFS = `in vec2 vQ; in vec3 vCol; in float vDepth; out vec4 o; uniform highp sampler2D uSceneD;
void main(){
  float d=length(vQ); if(d>1.)discard;
  float sd=texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r;
  float n=.08,f=5000.; float ls=2.*n*f/(f+n-(sd*2.-1.)*(f-n)), lf=2.*n*f/(f+n-(vDepth*2.-1.)*(f-n));
  float vis=clamp((ls-lf)/.5+1.,0.,1.);
  float a=pow(1.-d,2.6)*.42+pow(1.-d,9.)*.5;
  float fg=exp(-lf*uFogD*1.2);
  o=vec4(vCol*a*vis*fg,1.);
}`;
function initHalos() {
  haloProg = program(HVS, HFS, 'xaHalo');
  const L = A.lights, n = L.length, d = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) { const l = L[i], o = i * 8; d[o] = l.x; d[o + 1] = l.y; d[o + 2] = l.z; d[o + 3] = l.r; d[o + 4] = l.color[0] * l.k; d[o + 5] = l.color[1] * l.k; d[o + 6] = l.color[2] * l.k; d[o + 7] = l.always ? 1 : 0; }
  haloVAO = gl.createVertexArray(); gl.bindVertexArray(haloVAO);
  const qb = buf(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])); attr(0, qb, 2, 8, 0);
  const ib = buf(d); attr(1, ib, 4, 32, 0, 1); attr(2, ib, 4, 32, 16, 1);
  gl.bindVertexArray(null); nHalo = n; haloIB = ib;
}
// ---- blobs: soft contact shadow under buildings (multiplied onto the flat pads) --------------------------
const BVS = `layout(location=0) in vec2 aQ; layout(location=1) in vec4 aI; layout(location=2) in vec4 aS;
flat out vec4 vB; flat out vec4 vS;
void main(){ float c=cos(aS.z), s=sin(aS.z); vec2 l=aQ*aS.xy*1.3; vec3 off=vec3(-uL.x,0.,-uL.z)*min(aS.x,aS.y)*.18;
  vec3 ce=aI.xyz+off; vec3 p=vec3(ce.x+l.x*c+l.y*s, ce.y, ce.z-l.x*s+l.y*c); vB=vec4(ce,aS.z); vS=vec4(aS.xy*1.3,aS.w,0.); gl_Position=uVP*vec4(p,1.); }`;
const BFS = `flat in vec4 vB; flat in vec4 vS; out vec4 o; uniform highp sampler2D uSceneD; uniform mat4 xaIVP; uniform vec4 xaS;
void main(){
  float sd=texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r; if(sd>=1.)discard;
  vec4 w=xaIVP*vec4(gl_FragCoord.xy*xaS.xy*2.-1.,sd*2.-1.,1.); vec3 p=w.xyz/w.w;
  float c=cos(vB.w), s=sin(vB.w); vec2 d2=p.xz-vB.xz; vec2 q=abs(vec2(d2.x*c-d2.y*s, d2.x*s+d2.y*c)/vS.xy);
  float d=mix(max(q.x,q.y),length(q),.5);
  float a=(1.-smoothstep(.6,1.,d))*min(vS.z*1.7,.9)*(1.-uNight*.6)*(1.-smoothstep(.35,.9,abs(p.y-vB.y)));
  if(a<.004)discard;
  o=vec4(mix(vec3(1.),vec3(.42,.50,.64),a),1.); }`;
function initBlobs() {
  blobProg = program(BVS, BFS, 'xaBlob');
  const n = blobs.length, d = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) { const b = blobs[i], o = i * 8; d[o] = b.x; d[o + 1] = b.y; d[o + 2] = b.z; d[o + 3] = 0; d[o + 4] = b.rx; d[o + 5] = b.rz; d[o + 6] = b.yaw; d[o + 7] = b.k; }
  blobVAO = gl.createVertexArray(); gl.bindVertexArray(blobVAO);
  const qb = buf(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])); attr(0, qb, 2, 8, 0);
  const ib = buf(d); attr(1, ib, 4, 32, 0, 1); attr(2, ib, 4, 32, 16, 1);
  gl.bindVertexArray(null); nBlob = n; A.stats.blobs = n;
}

// ---- light pools: screen-space point lights on whatever the scene depth holds (terrain, steps, walls) -----
// [perf] per instance: 6 quad verts (aV.w=0, used when the camera is >= 1.6R away, as before) + 36 cube verts (aV.w=1, a
// box of half-size R around the light, drawn with FRONT faces culled so a camera inside it still covers the sphere's
// footprint exactly once). The box replaces the old full-screen fallback quad for near lights; PFS is unchanged.
const PVS = `layout(location=0) in vec4 aV; layout(location=1) in vec4 aI; layout(location=2) in vec4 aC;
uniform vec4 xaH; out vec3 vCol; out vec4 vL; flat out float vUp;
void main(){
  vec3 c=aI.xyz; float R=aI.w*xaH.z; float al=mod(aC.a,2.); vUp=step(1.5,aC.a); float k=mix(xaH.x,1.,al*.6); float dc=distance(uCam,c);
  k*=1.-smoothstep(xaH.w*.7,xaH.w,dc);
  vec4 cp=uVP*vec4(c,1.);
  bool nr=dc<R*1.6; vec4 gp;
  if(aV.w<.5){gp=cp; gp.xy+=aV.xy*R*1.25*vec2(xaH.y,1.)*1.804; gp.z=0.; if(nr)gp=vec4(2.,2.,2.,1.);}
  else gp=nr?uVP*vec4(c+aV.xyz*R,1.):vec4(2.,2.,2.,1.);
  vCol=aC.rgb*k*(.9+.1*sin(uTime*5.+aI.x*3.1+aI.z*1.7)); vL=vec4(c,R);
  gl_Position=(k>.01&&(cp.w>-R))?gp:vec4(2.,2.,2.,1.);
}`;
const PFS = `in vec3 vCol; in vec4 vL; flat in float vUp; out vec4 o; uniform highp sampler2D uSceneD; uniform highp sampler2D uSceneC; uniform mat4 xaIVP; uniform vec4 xaS;
void main(){
  ivec2 px=ivec2(gl_FragCoord.xy); float sd=texelFetch(uSceneD,px,0).r; if(sd>=1.)discard;
  vec4 w=xaIVP*vec4(gl_FragCoord.xy*xaS.xy*2.-1.,sd*2.-1.,1.); vec3 p=w.xyz/w.w;
  float d=distance(p,vL.xyz)/vL.w; if(d>=1.)discard;
  float a=(1.-d)*(1.-d); a*=a*.6+.4*(1.-d); a*=smoothstep(.05,.24,d);      // [visual] the lamp's own body is not lit by its pool (whole lanterns used to glow)
  if(vUp>.5){ vec3 Nn=cross(dFdx(p),dFdy(p)); float nl=length(Nn); a*=nl>1e-6?smoothstep(.55,.85,abs(Nn.y)/nl):0.; }   // [XX route] (AD8) stair lanterns light treads / pads only, not the rock walls
  vec3 sc=texelFetch(uSceneC,px,0).rgb;
  o=vec4((min(sc,vec3(.45))*1.9+.035)*vCol*a*xaS.z,1.);
}`;
let poolProg = null;
function archPools() {
  if (!A.ready || !A.cfg.enabled || !A.cfg.pools || !poolProg || !poolVAO || !nHalo) return;
  if (qTier() < 1 && A.cfg.pools !== 'force') return;
  const k = lampK();
  gl.useProgram(poolProg); setCommon(poolProg);
  gl.uniform4f(poolProg.u('xaH'), k, rndH() / Math.max(rndW(), 1), A.cfg.poolRadius, A.cfg.poolDist);
  gl.uniform4f(poolProg.u('xaS'), 1 / rndW(), 1 / rndH(), A.cfg.poolGain, 0);
  gl.uniformMatrix4fv(poolProg.u('xaIVP'), false, invVP);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);   // main pass: frontFace(CCW); CULL_FACE is reset by the engine
  if (!nPool) { gl.cullFace(gl.BACK); gl.disable(gl.CULL_FACE); return; }
  gl.bindVertexArray(poolVAO); gl.drawArraysInstanced(gl.TRIANGLES, 0, 42, nPool);
  gl.cullFace(gl.BACK); gl.disable(gl.CULL_FACE);
}
// 42 verts: CW screen quad (survives cullFace(FRONT)) + unit cube with outward CCW faces
let poolIB = null, nPool = 0;   // [XX town] pool instances: lights without pool:false
function initPoolVAO() {
  const L = A.lights.filter(l => l.pool !== false), n = L.length, d = new Float32Array(Math.max(n, 1) * 8);
  for (let i = 0; i < n; i++) { const l = L[i], o = i * 8; d[o] = l.x; d[o + 1] = l.y; d[o + 2] = l.z; d[o + 3] = l.r; d[o + 4] = l.color[0] * l.k; d[o + 5] = l.color[1] * l.k; d[o + 6] = l.color[2] * l.k; d[o + 7] = (l.always ? 1 : 0) + (l.upOnly ? 2 : 0); }
  poolIB = n === A.lights.length && !L.some(l => l.upOnly) ? haloIB : buf(d); nPool = n;
  const v = [-1, -1, 0, 0, 1, 1, 0, 0, 1, -1, 0, 0, -1, -1, 0, 0, -1, 1, 0, 0, 1, 1, 0, 0];
  for (let ax = 0; ax < 3; ax++) for (const sg of [1, -1]) {
    const n = [0, 0, 0], u = [0, 0, 0], w = [0, 0, 0];
    n[ax] = sg; u[(ax + 1) % 3] = 1; w[(ax + 2) % 3] = 1;
    if (sg < 0) u[(ax + 1) % 3] = -1;                        // keep u x w = n
    const P = (a, b) => [n[0] + a * u[0] + b * w[0], n[1] + a * u[1] + b * w[1], n[2] + a * u[2] + b * w[2], 1];
    for (const q of [P(-1, -1), P(1, -1), P(1, 1), P(-1, -1), P(1, 1), P(-1, 1)]) v.push(...q);
  }
  poolVAO = gl.createVertexArray(); gl.bindVertexArray(poolVAO);
  attr(0, buf(new Float32Array(v)), 4, 16, 0);
  attr(1, poolIB, 4, 32, 0, 1); attr(2, poolIB, 4, 32, 16, 1);
  gl.bindVertexArray(null);
}
archPools.label = 'arch:pools';
function lampK() {
  let k = 0;
  try { k = (XX.atmo && typeof XX.atmo.lamp === 'number') ? XX.atmo.lamp : (typeof L !== 'undefined' && L ? (L.night || 0) : 0); } catch (e) { k = 0; }
  return clamp(Math.max(k, A.cfg.lampMin), 0, 1);
}
function qTier() { try { const t = qName === 'low' ? 0 : qName === 'med' ? 1 : 2; return (AQ.on && AQ.lvl >= 3) ? 0 : t; } catch (e) { return 1; } }   // [integration] auto-quality lvl 3+ sheds pools / contact shadows

function seeThrough(refl) {   // [XX town] game mode, player in the town: dither out geometry between the camera and the player (narrow lanes)
  let on = 0, px = 0, py = 0, pz = 0;
  try {
    const T = XX.world && XX.world.town, Pp = S.player;
    if (!refl && XX.game && T && Pp && A.cfg.seeThrough !== false && T.isTown(Pp.x, Pp.z)) { on = .95; px = Pp.x; py = Pp.y + 1.15; pz = Pp.z; }
  } catch (e) { on = 0; }
  gl.uniform4f(prog.u('xaPl'), px, py, pz, on);
}
const _cmfCache = { id: '', t: [0, 0, 0, 0], v: [0, 0, 0, 0] };
function _hex3(h) { const v = parseInt(String(h || '#888888').slice(1), 16); return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; }
function uploadCmf() {
  const cmf = XX.ch2Cmf;
  const id = (cmf && cmf.id && cmf.id !== 'sect_yunmeng') ? cmf.id : '';
  if (_cmfCache.id !== id) {
    _cmfCache.id = id;
    if (!id) { _cmfCache.t = [0, 0, 0, 0]; _cmfCache.v = [0, 0, 0, 0]; }
    else {
      const tr = _hex3(cmf.tile), vr = _hex3(cmf.verm);
      _cmfCache.t = [tr[0], tr[1], tr[2], 0.85];
      _cmfCache.v = [vr[0], vr[1], vr[2], 0.85];
    }
  }
  const ut = prog.u('xaCmfTile'), uv = prog.u('xaCmfVerm');
  if (ut) gl.uniform4f(ut, _cmfCache.t[0], _cmfCache.t[1], _cmfCache.t[2], _cmfCache.t[3]);
  if (uv) gl.uniform4f(uv, _cmfCache.v[0], _cmfCache.v[1], _cmfCache.v[2], _cmfCache.v[3]);
}
function archDraw(refl) {
  if (!A.ready || !A.cfg.enabled || !prog) return;
  const cam = S.cam.pos, dd = A.cfg.drawDist * (refl ? .5 : 1), k = lampK(), lowQ = qTier() === 0;
  let drawn = 0;
  for (let i = 0; i < A.chunks.length; i++) {
    const c = A.chunks[i];
    if (refl && !c.refl) continue;
    if (c.hidden) continue;   // [XX town] e.g. the quest crate once taken
    const d = hyp(c.x - cam[0], c.z - cam[2]) - c.r;
    if (d > (c.farLow && lowQ ? c.farLow : c.far) * dd) continue;
    if (c.farOf) { const q = c.farOf; if (hyp(q.x - cam[0], q.z - cam[2]) - q.r <= (q.farLow && lowQ ? q.farLow : q.far) * dd) continue; }   // [XX route] far LOD of a detail chunk: only while that one is not drawn
    if (!XX.sphereVisible(c.x, c.y, c.z, c.r)) continue;
    if (!drawn) {
      gl.useProgram(prog); setCommon(prog);
      gl.uniform4f(prog.u('xaLamp'), k, 1, A.cfg.lampGain, XX.game && XX.world && XX.world.town ? 1 : 0);   // [XX town] w: town lamplight fill on
      gl.uniform4f(prog.u('xaP'), A.cfg.rim, 0, 0, 0);
      uploadCmf();
      seeThrough(refl);
      if (tex) { XX.bindTex(tex, 7); gl.uniform1i(prog.u('xaTex'), 7); }
      gl.bindVertexArray(vao);
    }
    gl.drawElements(gl.TRIANGLES, c.n, gl.UNSIGNED_INT, c.i0 * 4); drawn++;
  }
  if (!refl) A.stats.drawn = drawn;
}
archDraw.label = 'arch:draw';
function archBlobs() {
  if (!A.ready || !A.cfg.enabled || !A.cfg.blobs || !blobProg || !nBlob || qTier() < 1) return;
  gl.useProgram(blobProg); setCommon(blobProg);
  gl.uniform4f(blobProg.u('xaS'), 1 / rndW(), 1 / rndH(), 0, 0);
  gl.uniformMatrix4fv(blobProg.u('xaIVP'), false, invVP);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);
  gl.bindVertexArray(blobVAO); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nBlob);
  gl.blendFunc(gl.ONE, gl.ZERO);
}
archBlobs.label = 'arch:blobs';
function archHalos() {
  if (!A.ready || !A.cfg.enabled || !A.cfg.halos || !haloProg || !nHalo) return;
  const k = lampK();
  gl.useProgram(haloProg); setCommon(haloProg);
  gl.uniform4f(haloProg.u('xaH'), k, rndH() / Math.max(rndW(), 1), qTier() ? 1 : .85, .55 * A.cfg.haloGain);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
  gl.bindVertexArray(haloVAO); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nHalo);
}
archHalos.label = 'arch:halos';

// ====================================================================================================
// 7. boot
// ====================================================================================================
A.nearestLight = function (x, y, z, maxD) {
  let best = null, bd = (maxD || 30) * (maxD || 30);
  for (const l of A.lights) { const d = (l.x - x) * (l.x - x) + (l.y - y) * (l.y - y) + (l.z - z) * (l.z - z); if (d < bd) { bd = d; best = l; } }
  return best;
};
A.lamp = lampK;
A.find = id => A.buildings.find(b => b.id === id) || null;

XX.onReady(function archInit() {
  const t0 = performance.now();
  try { buildAll(); } catch (e) { XX.logErr('arch:build', e); }
  if (overflow) XX.logErr('arch:overflow', new Error('mesh buffer overflow — geometry truncated'));
  try { initGL(); } catch (e) { XX.logErr('arch:gl', e); prog = null; return; }
  try { initHalos(); } catch (e) { XX.logErr('arch:halo', e); haloProg = null; }
  try { initBlobs(); } catch (e) { XX.logErr('arch:blob', e); blobProg = null; }
  try { poolProg = program(PVS, PFS, 'xaPool'); if (haloIB) initPoolVAO(); } catch (e) { XX.logErr('arch:pool', e); poolProg = null; }
  XX.groundFns.push(archGround);
  A.groundAt = archGround;   // [integration] (x,z,curY) -> deck height | null — enemies use it to stand on daises, bridges and steps
  // [perf] main pass: drawn right after the terrain (engine hook 4a) so early-Z rejects the trees / grass behind the buildings;
  // the reflection pass (and an engine without hook 4a) still draws it from XX.draw.
  const archOcc = refl => { if (refl || !A.cfg.occFirst) return; A.occDone = true; archDraw(false); };
  archOcc.label = 'arch:draw';
  const archMain = refl => { if (refl) { archDraw(true); return; } if (!A.occDone) archDraw(false); A.occDone = false; };
  archMain.label = 'arch:draw';
  XX.drawOcc.push(archOcc);
  XX.draw.push(archMain);
  XX.drawFxLate.push(archBlobs);
  XX.drawFxLate.push(archPools);
  XX.drawFxLate.push(archHalos);
  A.ready = true; A.stats.buildMs = Math.round(performance.now() - t0);
  XX.emit('archReady', A);
}, 'arch:init');
