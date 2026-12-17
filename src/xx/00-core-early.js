// 00-core-early.js — window.XX namespace. Runs BEFORE the engine's main script (see docs/XX_API.md).
// Only data and tiny utilities live here; nothing may touch engine globals at load time (they do not exist yet).

// Perf: V8's native Math.hypot is ~10x slower than sqrt(x*x+y*y) and allocates. This file is inlined before the engine
// and every module, so the fast path is in place before anything captures `hyp = Math.hypot`. 2/3-arg calls only;
// spread / other arities fall through to the native function. Results differ by < 1e-12 relative (no Infinity/NaN
// corner cases occur in game code).
{
  const _h = Math.hypot;
  Math.hypot = function hypot(a, b, c) {
    const n = arguments.length;
    if (n === 2) return Math.sqrt(a * a + b * b);
    if (n === 3) return Math.sqrt(a * a + b * b + c * c);
    return _h.apply(Math, arguments);
  };
}

const dev = /(^|[#&,;])dev(?![\w-])/.test(location.hash || '');

const XX = window.XX = {
  version: '0.1.0',
  game: !dev,          // false => every engine hook is a no-op and the file behaves like the SKYLANDS demo
  dev,
  // ---- callback lists (run by 10-core with one try/catch per callback) ----
  tick: [],            // fn(dt)            before the engine update
  lateTick: [],        // fn(dt)            after the engine update (camera already placed)
  draw: [],            // fn(refl)          opaque pass (refl=true in the water-reflection pass)
  drawOcc: [],         // fn(refl=false)    [perf] main opaque pass only, right after the terrain: big occluders (architecture) for early-Z
  drawFx: [],          // fn(dt)            VFX inside the MSAA scene buffer (real depth test) — BEFORE water: see drawFxLate
  drawFxLate: [],      // fn(dt)            blended VFX on the finished canvas, after water + mist (manual depth test vs uSceneD)
  resolved: [],        // fn(w,h)           scene resolved to SF.ct / SF.dt and blitted to the canvas, before water
  post: [],            // fn(w,h)           post-processing on the finished frame
  overlay: [],         // fn(w,h)           late GL overlay, after post
  drawUI: [],          // fn(dt)            DOM / HUD refresh after render
  ready: [],           // fn()              once, right before the first frame
  errors: [],          // {label,error,frame,n}
  loadErrors: (window.XX_loadErrors = window.XX_loadErrors || []),
  // ---- world (05-world-early.js fills these; 10-core supplies a stub world) ----
  world: null,         // {spawn:{x,z,yaw}, sites:[], zones:[], waterfalls:[]}
  worldData: null,     // {MESAS:[], SITES:[], WF:{…}} — replaces the demo's terrain set pieces
  flags: {
    doubleJump: true,  // first Space in the air = double jump
    flight: true,      // sword flight allowed
    noRiver: false,    // JS river current off (GLSL twin is the world owner's job)
    noSea: false,      // JS sea drift off
    noWaterfall: false,// hide the demo waterfall mesh / mist / foam ring
    noRaft: false,     // do not draw the raft
    demoTargets: false // also lock on to rabbits / rocks / raft / demo buildings
  },
  // ---- registries wired into the engine ----
  colliders: [],       // {x,z,r[,h|top][,bot]}  or  {x,z,hw,hd[,yaw][,top][,bot]}
  groundFns: [],       // fn(x,z,curY) -> y | null
  targets: [],         // fn(P,range) -> [{x,y,z,r,h,alive,kind,ref,name,…}]
  lockRange: 18,
  lockApproach: 5,
  timeScale: 1,        // module-owned slow motion (0..4); never touched by setState
  paused: false,       // true while XX.state === 'paused' (set by XX.setState): the engine dt is 0
  hitScale: 1,         // .06 while the engine hit-stop (HIT.stop) is running, else 1 — already applied to XX.dt
  keyMap: {
    jump: 'Space',               // fixed in the engine (hold = float / rise)
    dodge: 'KeyC',
    descend: ['KeyX'],           // sword flight: descend (engine reads it; Ctrl is NOT used — Ctrl+W closes the tab)
    attack: ['KeyJ'],            // + left tap
    melee: ['KeyQ'],
    ranged: ['KeyE', 'Mouse2'],  // Mouse2 = short right click
    buff: ['KeyR'],
    skillBook: ['KeyK'],
    sheet: ['KeyB'],
    lock: ['Tab', 'Mouse1'],     // Mouse1 = middle button
    pause: ['Escape'],
    interact: ['KeyF'],
    map: ['KeyM']
  }
};

// ---- errors ----
const seen = Object.create(null);
XX.logErr = function (label, e) {
  const msg = String((e && e.stack) || e);
  const n = seen[label] = (seen[label] || 0) + 1;
  XX.errors.push({ label, error: msg, frame: XX.frame || 0, n });
  if (XX.errors.length > 200) XX.errors.splice(0, 50);
  // first occurrence: the engine's reportError shows it in the #err box (and logs it); otherwise console only
  try { if (n === 1 && typeof window.reportError === 'function') window.reportError('[XX ' + label + '] ' + msg); else console.error('[XX ' + label + '] ' + msg); } catch (_) {}
  return n;
};
// XX.safe(fn,label) -> wrapped fn that never throws (returns undefined on error; disabled after 3 throws)
XX.safe = function (fn, label) {
  let bad = 0;
  const lab = label || fn.name || 'fn';
  return function () {
    if (bad >= 3) return undefined;
    try { return fn.apply(this, arguments); } catch (e) { bad++; XX.logErr(lab, e); return undefined; }
  };
};

// ---- event bus ----
const subs = Object.create(null);
XX.on = function (evt, fn) { (subs[evt] || (subs[evt] = [])).push(fn); return () => XX.off(evt, fn); };
XX.once = function (evt, fn) { const off = XX.on(evt, function () { off(); return fn.apply(this, arguments); }); return off; };
XX.off = function (evt, fn) { const a = subs[evt]; if (!a) return; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); };
XX.emit = function (evt, a, b, c) {
  const l = subs[evt]; if (!l || !l.length) return 0;
  for (const fn of l.slice()) { try { fn(a, b, c); } catch (e) { XX.logErr('on:' + evt, e); } }
  return l.length;
};

// ---- math ----
XX.clamp = (v, a, b) => v < a ? a : v > b ? b : v;
XX.lerp = (a, b, t) => a + (b - a) * t;
XX.smooth = (a, b, x) => { const t = XX.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
XX.rand = (a, b) => a === undefined ? Math.random() : b === undefined ? Math.random() * a : a + Math.random() * (b - a);
XX.randInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));         // inclusive
XX.pick = arr => arr[Math.floor(Math.random() * arr.length)];
XX.dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
XX.angDiff = (a, b) => { const d = a - b; return Math.atan2(Math.sin(d), Math.cos(d)); };   // a-b wrapped to [-PI,PI]
XX.damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));                       // frame-rate independent lerp
// seeded rng (mulberry32): const r = XX.rng(1234); r() in [0,1); r.range(a,b); r.int(a,b); r.pick(arr)
XX.rng = function (seed) {
  let s = (seed >>> 0) || 1;
  const r = function () { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (a, b) => a + r() * (b - a);
  r.int = (a, b) => Math.floor(a + r() * (b - a + 1));
  r.pick = arr => arr[Math.floor(r() * arr.length)];
  return r;
};
// stable hash of two numbers -> [0,1)
XX.hash2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };

// ---- game / dev mode ----
XX.setGame = function (on) {
  XX.game = !!on;
  if (document.body) document.body.classList.toggle('xx-game', XX.game);
};
XX.setGame(XX.game);
// [realms] inert stub (RC-13): under #dev no game module runs, so nothing may branch on a real realm; 62-realm.js replaces it
XX.realm = { ready: false, isMortal: () => false, hasImmortal: () => false, P: () => (XX.player && XX.player.lv) || 1, meets: () => true, label: () => ({ r: 0, name: '', lv: 1, text: '' }) };
