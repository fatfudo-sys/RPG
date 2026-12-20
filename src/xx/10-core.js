// 10-core.js — game core. Runs right after the engine's main script has been parsed: every engine global exists,
// but the world is still being built (the engine boot is async) — use XX.ready / XX.onReady for anything that
// needs terrain, shaders (`progs`) or the spawn point. See docs/XX_API.md for the full contract.

const XX = window.XX;
const P = S.player;                      // engine player state (position, velocity, flags)
XX.body = P;                             // [realms] the same object for modules that shadow the engine's `S` (62-realm)

// early-module load errors could not reach the on-screen error box (the engine was not parsed yet)
for (const le of XX.loadErrors) reportError('[XX load] ' + le.file + ': ' + le.error);

// =====================================================================================================
// 1. callback runner — one try/catch per callback; a callback that throws 3 times is disabled
// =====================================================================================================
// The list is snapshotted, so a callback may register / unregister callbacks (itself included) while it runs: nothing
// is skipped, a callback removed earlier in the same run is not called, one added during the run starts next time.
// `after` (draw lists: the engine's xxGLReset) runs after every callback, so each one starts from the documented GL state.
function run(list, name, a, b, after) {
  const n = list.length; if (!n) return;
  const snap = n === 1 ? list : list.slice();
  for (let i = 0; i < n; i++) {
    const fn = snap[i];
    if (typeof fn !== 'function' || fn._off) continue;
    if (list[i] !== fn && list.indexOf(fn) < 0) continue;      // unregistered by an earlier callback of this run
    try { fn(a, b); }
    catch (e) {
      fn._err = (fn._err || 0) + 1;
      XX.logErr(name + ':' + (fn.label || fn.name || '#' + i), e);
      if (fn._err >= 3) { fn._off = true; console.error('[XX] ' + name + ' callback "' + (fn.label || fn.name || '#' + i) + '" disabled after 3 errors'); }
    }
    if (after) { try { after(); } catch (e) { XX.logErr(name + ':glReset', e); } }
  }
}
XX._run = run;
// XX.reg('tick', fn, 'label') — same as XX.tick.push(fn) but names the callback for error reports; returns an unregister fn
XX.reg = function (listName, fn, label) {
  const l = XX[listName];
  if (!Array.isArray(l)) throw new Error('XX.reg: unknown list ' + listName);
  if (label) fn.label = label;
  l.push(fn);
  return () => { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
};

// =====================================================================================================
// 2. time, state machine
// =====================================================================================================
XX.time = 0;        // game seconds: sum of XX.dt (scaled by XX.timeScale and hit-stop, stops while paused)
XX.dt = 0;          // dt of the current frame as the game feels it: engine dt × XX.hitScale (0 while paused)
XX.rawDt = 0;       // wall-clock dt of the current frame (clamped to .1; = dt inside XX.debug.step)
XX.frame = 0;       // frames since the loop started
XX.state = 'play';  // 'title' | 'play' | 'paused' | 'dead' | 'menu'   (the hud module switches to 'title' at load)
XX.prevState = 'play';
XX.isReady = false;
const STATES = ['title', 'play', 'paused', 'dead', 'menu'];
XX.setState = function (s) {
  if (!STATES.includes(s)) { XX.logErr('setState', new Error('unknown state ' + s)); return false; }
  const prev = XX.state;
  if (prev === s) return false;
  XX.prevState = prev; XX.state = s;
  XX.paused = s === 'paused';          // the engine loop multiplies its dt by 0 while paused; XX.timeScale is left alone
  if (s !== 'play') { S.act.jump = S.act.dodge = false; }
  XX.emit('state', s, prev);
  return true;
};
XX.isPlaying = () => XX.state === 'play';

// =====================================================================================================
// 3. update / render wrappers (installed once) + engine hook implementations
// =====================================================================================================
let lastNow = performance.now(), fpsEma = 0, stepping = false, wasFly = false;
// 'flyStart' / 'flyEnd' come from the P.fly edge, so every way in or out of flight is covered (tap, landing, deep
// water, XX.teleport, a module writing S.player.fly). Checked before the ticks and again right after the engine update.
function flyEdge() { const f = !!P.fly; if (f !== wasFly) { wasFly = f; XX.emit(f ? 'flyStart' : 'flyEnd'); } }
{
  const _update = update;
  update = function (dt) {
    const now = performance.now();
    let raw = dt;
    if (!stepping) {                         // XX.debug.step: no wall clock involved, the fps average is left alone
      raw = Math.min((now - lastNow) / 1000, .1);
      if (raw > 0) fpsEma = fpsEma ? fpsEma + (1 / raw - fpsEma) * .1 : 1 / raw;
    }
    lastNow = now;
    // hit-stop: the engine runs its own update at 6 % speed while HIT.stop > 0 — the game layer freezes with it
    const hs = HIT.stop > 0 ? .06 : 1, sdt = dt * hs;
    XX.hitScale = hs; XX.rawDt = raw; XX.dt = sdt; XX.time += sdt; XX.frame++;
    flyEdge();
    coreTick(sdt, dt);
    run(XX.tick, 'tick', sdt, raw);
    _update(dt);
    flyEdge();
    run(XX.lateTick, 'lateTick', sdt, raw);
  };
  const _render = render;
  render = function (dt) {
    _render(dt);
    run(XX.drawUI, 'drawUI', dt || 0);
  };
}
// GL lists: the engine's xxGLReset() restores the pass state after EVERY callback (docs/XX_API.md §4.3)
window.XX_drawOpaque = refl => run(XX.draw, 'draw', !!refl, undefined, xxGLReset);
window.XX_drawOccluders = refl => run(XX.drawOcc, 'drawOcc', !!refl, undefined, xxGLReset);   // [perf] engine hook 4a
window.XX_drawFx = dt => run(XX.drawFx, 'drawFx', dt || 0, undefined, xxGLReset);
window.XX_afterResolve = (w, h) => run(XX.resolved, 'resolved', w, h, xxGLReset);
window.XX_drawFxLate = dt => run(XX.drawFxLate, 'drawFxLate', dt || 0, undefined, xxGLReset);
window.XX_post = (w, h) => run(XX.post, 'post', w, h, xxGLReset);
window.XX_overlay = (w, h) => run(XX.overlay, 'overlay', w, h, xxGLReset);

// ---- ready ----
window.XX_ready = function () {
  XX.isReady = true;
  run(XX.ready, 'ready');
  XX.ready.length = 0;
  XX.emit('ready');
};
// XX.onReady(fn): runs fn once the world exists (immediately when already booted)
XX.onReady = function (fn, label) {
  if (label) fn.label = label;
  if (XX.isReady) { try { fn(); } catch (e) { XX.logErr('ready:' + (label || fn.name || '?'), e); } }
  else XX.ready.push(fn);
};

// ---- spawn ----
if (!XX.world) XX.world = {};
{ // stub world: fill only what the world module has not provided
  const W = XX.world;
  if (!W.spawn) W.spawn = { x: -70, z: 10, yaw: 0 };
  for (const k of ['sites', 'zones', 'waterfalls']) if (!Array.isArray(W[k])) W[k] = [];
}
// XX.groundY(x,z[,fromY]) -> highest standable surface at (x,z) not above fromY (default: anything)
XX.groundY = (x, z, fromY) => groundAt(x, z, fromY == null ? 1e9 : fromY);
// XX.teleport(x,z[,yaw[,y]]) — put the player on the ground at (x,z), reset motion and point the camera along yaw.
// Without y: the terrain, or a surface within one step (0.5 m) above it — never the roof of whatever stands there.
// With y: the highest standable surface not more than one step above y (upper terraces, bridges, roofs).
XX.teleport = function (x, z, yaw, y) {
  const y0 = yaw == null ? P.yaw : yaw;
  place(x, z, y0, S.cam.pitch, S.cam.dist);
  P.y = groundAt(x, z, y == null ? hAt(x, z) + MOVE.step : +y); P.vy = 0; P.air = false; P.fly = false; P.swim = false; P.dodge = 0; P.atk = 0; P.jumps = 0;
  if (typeof TGT !== 'undefined') { TGT.cur = null; TGT.go = null; TGT.hard = false; }
};
window.XX_spawn = function () {
  const sp = XX.world.spawn || { x: -70, z: 10, yaw: 0 };
  S.horse = false; S.legs = [];
  XX.teleport(sp.x, sp.z, sp.yaw || 0, sp.y);
  S.cam.pitch = sp.pitch != null ? sp.pitch : -.2; S.cam.dist = sp.dist != null ? sp.dist : 6.5;
  XX.emit('spawn', sp);
};
XX.respawn = function () { window.XX_spawn(); XX.emit('respawn'); };

// =====================================================================================================
// 4. movement gates
// =====================================================================================================
XX.move = {
  speedMul: 1,        // base multiplier (agility etc.)
  mods: {},           // named multipliers, e.g. XX.move.mods.buffSwift = 1.3; delete to remove
  locks: {},          // named locks, see XX.lockMove
  lockT: 0            // seconds of cast lock left
};
XX.lockMove = function (key, on) { if (on === false) delete XX.move.locks[key]; else XX.move.locks[key] = true; };
XX.castLock = function (sec) { XX.move.lockT = Math.max(XX.move.lockT, +sec || 0); };
XX.canMove = function () {
  if (XX.state !== 'play') return false;
  if (XX.player && XX.player.dead) return false;
  if (XX.move.lockT > 0) return false;
  for (const k in XX.move.locks) return false;
  return true;
};
window.XX_canMove = () => XX.canMove();
window.XX_speedMul = function () { let v = XX.move.speedMul; const m = XX.move.mods; for (const k in m) v *= m[k]; return v; };
const MOVE_EVT = { jump: 'jump', djump: 'doubleJump', dodge: 'dodge', land: 'land' };   // flyStart / flyEnd: see flyEdge()
window.XX_onMove = function (kind, arg) { if (kind === 'fly' || kind === 'flyEnd') return; XX.emit(MOVE_EVT[kind] || kind, arg); };
XX.isDodging = () => P.dodge > 0;                       // i-frames: the combat module should ignore damage while true
XX.collide = (o, r) => xxPushOut(o, r == null ? .32 : r); // push {x,y,z[,vx,vz]} out of XX.colliders (enemies can use it too)

// =====================================================================================================
// 5. input routing
// =====================================================================================================
XX.keys = new Set();            // codes currently held (keyboard codes + 'Mouse1' / 'Mouse2' are down-only pulses)
const binds = Object.create(null), bindsUp = Object.create(null);
// XX.bind(codeOrAction, fn(e, code), opts) — fn runs on key DOWN. codeOrAction is a KeyboardEvent.code ('KeyQ'),
// a mouse pseudo code ('Mouse1' middle, 'Mouse2' short right click) or an XX.keyMap action ('melee', 'lock' …).
// opts.states: array of states in which it fires (default ['play']); opts.states:'any' fires always. Returns unbind().
function addBind(tbl, key, fn, opts) {
  const o = { fn, states: (opts && opts.states) || ['play'] };
  (tbl[key] || (tbl[key] = [])).push(o);
  return () => { const a = tbl[key], i = a ? a.indexOf(o) : -1; if (i >= 0) a.splice(i, 1); };
}
XX.bind = (key, fn, opts) => addBind(binds, key, fn, opts);
XX.bindUp = (key, fn, opts) => addBind(bindsUp, key, fn, opts);
function fire(tbl, key, e, code) {
  const a = tbl[key]; if (!a) return 0; let n = 0;
  for (const o of a.slice()) {
    if (o.states !== 'any' && !o.states.includes(XX.state)) continue;
    n++;
    try { o.fn(e, code); } catch (err) { XX.logErr('bind:' + key, err); }
  }
  return n;
}
// XX.actionsOf('KeyQ') -> ['melee']
XX.actionsOf = function (code) {
  const out = [], km = XX.keyMap;
  for (const a in km) { const v = km[a]; if (v === code || (Array.isArray(v) && v.includes(code))) out.push(a); }
  return out;
};
// Called by the engine for every key in game mode: XX.input(code, down, event)
XX.input = function (code, down, e) {
  if (down) XX.keys.add(code); else XX.keys.delete(code);
  if (code === 'Mouse1' || code === 'Mouse2') XX.keys.delete(code);
  const tbl = down ? binds : bindsUp;
  let n = fire(tbl, code, e, code);
  for (const a of XX.actionsOf(code)) n += fire(tbl, a, e, code);
  XX.emit(down ? 'keydown' : 'keyup', code, e);
  return n;
};
addEventListener('blur', () => XX.keys.clear());
// XX.press('melee' | 'KeyQ') — synthesize a key-down from UI buttons (touch skill buttons etc.)
XX.press = function (codeOrAction) {
  const km = XX.keyMap[codeOrAction];
  const code = km ? (Array.isArray(km) ? km[0] : km) : codeOrAction;
  if (code === 'Space') { S.act.jump = true; return 1; }
  const dk = XX.keyMap.dodge || 'KeyC';
  if (Array.isArray(dk) ? dk.includes(code) : code === dk) S.act.dodge = true;
  const n = XX.input(code, true, null); XX.keys.delete(code); return n;
};

// ---- default bindings ----
XX.onAttack = null;             // combat sets XX.onAttack = fn(e); while null a left tap / J falls back to the engine attack()
// Single entry for the attack key, the left tap and the touch 攻 button. Only in state 'play' and while alive, so
// XX.onAttack never fires on the title screen, in menus, while paused or dead. (Cast locks are combat's to judge.)
XX.doAttack = function (e) {
  if (XX.state !== 'play' || (XX.player && XX.player.dead)) return false;
  if (typeof XX.onAttack === 'function') { try { XX.onAttack(e); } catch (err) { XX.logErr('onAttack', err); } return true; }
  if (XX.canMove()) { attack(); return true; }
  return false;
};
XX.bind('attack', e => XX.doAttack(e));
// lock-on (engine target system; candidates come from XX.targets providers)
XX.lockNext = function () { tgLock(); return XX.target(); };           // lock nearest, or cycle when already locked
XX.lockOff = function () { TGT.cur = null; TGT.hard = false; TGT.go = null; };
XX.target = function () { const T = TGT.cur; return T && T.kind === 'xx' && tgValid(T) ? T.ref : null; };
XX.isHardLock = () => !!TGT.hard;
XX.bind('lock', (e, code) => { if (code === 'Mouse1' && TGT.hard) XX.lockOff(); else XX.lockNext(); });
// Esc: emits 'escape'; with XX.autoPause it toggles play <-> paused (the hud module may take over by setting XX.autoPause=false)
XX.autoPause = true;
XX.bind('pause', e => {
  XX.emit('escape', e);
  if (!XX.autoPause) return;
  if (XX.state === 'play') XX.setState('paused'); else if (XX.state === 'paused') XX.setState('play');
}, { states: 'any' });
XX.bind('interact', e => { const t = XX.target(); XX.emit('interact', t, e); });

// =====================================================================================================
// 6. save / load (dual mode: single 'yunmeng.save.v1' / official MMOG 'yunmeng.save.mmog.v1')
// =====================================================================================================
const SAVE_MODE_KEY = 'yunmeng.mode.v1';
const SAVE_KEY_SINGLE = 'yunmeng.save.v1';
const SAVE_KEY_MMOG = 'yunmeng.save.mmog.v1';
function _readMode() {
  try { return localStorage.getItem(SAVE_MODE_KEY) === 'mmog' ? 'mmog' : 'single'; }
  catch (e) { return 'single'; }
}
function _hasSaveData(rawKey) {
  try {
    const raw = localStorage.getItem(rawKey);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return false;
    const s = d.player;
    if (s && s.lv >= 1 && (s.lv > 1 || s.exp > 0 || s.prog || (s.stones | 0) > 0 || Object.keys(s.learned || {}).length > 4)) return true;
    const rs = d.realm;
    if (rs && rs.m && ((rs.m.lv | 0) > 1 || (rs.m.r | 0) > 0 || +rs.m.xp > 0 || rs.i)) return true;
    const hh = d.hero;
    if (hh && hh.made === 'creator') return true;
    const t = d.town;
    if (t && typeof t === 'object' && t.born === 'town' && ((t.main | 0) > 0 || (t.coins | 0) > 0)) return true;
    return false;
  } catch (e) { return false; }
}
XX.save = {
  key: _readMode() === 'mmog' ? SAVE_KEY_MMOG : SAVE_KEY_SINGLE,
  data: {},
  ok: true,
  _t: 0,
  get mode() { return this.key === SAVE_KEY_MMOG ? 'mmog' : 'single'; },
  hasSingleSave() { return _hasSaveData(SAVE_KEY_SINGLE); },
  hasMmoSave() { return _hasSaveData(SAVE_KEY_MMOG); },
  load() {
    try {
      const s = localStorage.getItem(this.key), d = s ? JSON.parse(s) : null;
      this.data = (d && typeof d === 'object' && !Array.isArray(d)) ? d : {};      // anything but a plain object = no save
    }
    catch (e) { this.ok = false; this.data = {}; }
    return this.data;
  },
  get(k, def) { const v = this.data ? this.data[k] : undefined; return v === undefined ? def : v; },
  set(k, v) { if (!this.data || typeof this.data !== 'object' || Array.isArray(this.data)) this.data = {}; this.data[k] = v; clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 400); return v; },
  flush() {
    clearTimeout(this._t); this._t = 0;
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); return this.ok = true; }
    catch (e) { return this.ok = false; }
  },
  clear() { this.data = {}; clearTimeout(this._t); this._t = 0; try { localStorage.removeItem(this.key); } catch (e) {} },
  setMode(mode, opts) {
    const o = opts || {};
    const next = mode === 'mmog' ? 'mmog' : 'single';
    const nextKey = next === 'mmog' ? SAVE_KEY_MMOG : SAVE_KEY_SINGLE;
    if (!o.skipFlush && (this._t || (this.data && Object.keys(this.data).length > 0))) {
      this.flush();
    } else {
      clearTimeout(this._t); this._t = 0;
    }
    try { localStorage.setItem(SAVE_MODE_KEY, next); } catch (e) { /* storage */ }
    this.key = nextKey;
    if (next === 'mmog' && o.copyFromSingle) {
      try {
        const src = localStorage.getItem(SAVE_KEY_SINGLE);
        const dstEmpty = !_hasSaveData(SAVE_KEY_MMOG);
        if (src && (dstEmpty || o.forceCopy)) localStorage.setItem(SAVE_KEY_MMOG, src);
      } catch (e) { /* storage */ }
    }
    this.load();
    const reloaders = [
      ['realm', () => XX.realm && XX.realm.load && XX.realm.load()],
      ['combat', () => XX.combat && XX.combat.load && XX.combat.load()],
      ['townLife', () => XX.townLife && XX.townLife.load && XX.townLife.load()],
      ['worldGather', () => XX.worldGather && XX.worldGather.load && XX.worldGather.load()],
      ['craft', () => XX.craft && XX.craft.load && XX.craft.load()],
      ['ch1', () => XX.ch1 && XX.ch1.load && XX.ch1.load()],
      ['ch2World', () => XX.ch2World && XX.ch2World.load && XX.ch2World.load()],
      ['farm', () => XX.farm && XX.farm.load && XX.farm.load()],
      ['aura', () => XX.aura && XX.aura.load && XX.aura.load()],
      ['social', () => XX.social && XX.social.load && XX.social.load()]
    ];
    for (const [nm, fn] of reloaders) {
      try { fn(); } catch (e) { if (XX.logErr) XX.logErr('save.setMode.' + nm, e); }
    }
    XX.emit('saveModeChanged', next, this.key);
    return { mode: next, key: this.key, data: this.data };
  }
};
XX.save.load();
addEventListener('pagehide', () => XX.save.flush());

// =====================================================================================================
// 7. engine helpers for module authors
// =====================================================================================================
// world -> screen. Returns {x,y,w,on}: CSS pixels relative to the viewport, w = clip-space depth (~distance), on = in front & inside
let rect = null, rectF = -99;
XX.canvasRect = function () { if (!rect || XX.frame - rectF > 20) { rect = canvas.getBoundingClientRect(); rectF = XX.frame; } return rect; };
addEventListener('resize', () => { rect = null; });
XX.project = function (x, y, z, out) {
  const o = out || {}, M = VP;
  if (!M) { o.x = o.y = 0; o.w = -1; o.on = false; return o; }
  const w = M[3] * x + M[7] * y + M[11] * z + M[15];
  const cx = M[0] * x + M[4] * y + M[8] * z + M[12], cy = M[1] * x + M[5] * y + M[9] * z + M[13];
  const r = XX.canvasRect();
  o.w = w;
  if (w < .08) { o.x = o.y = -9999; o.on = false; return o; }
  const nx = cx / w, ny = cy / w;
  o.x = r.left + (nx * .5 + .5) * r.width; o.y = r.top + (.5 - ny * .5) * r.height;
  o.on = nx > -1 && nx < 1 && ny > -1 && ny < 1;
  return o;
};
// screen (clientX/Y) -> world point on terrain/water: [x,y,z] with .ground=true, or a point 60 m along the ray, or null
XX.pointerAim = function (e) {
  const x = e && e.clientX != null ? e.clientX : innerWidth / 2, y = e && e.clientY != null ? e.clientY : innerHeight / 2;
  return mgAimFromRay(mgPointerRay(x, y));
};
// character clip request: name 'atk1'|'atk2'|'atk3'|'charge'|'release'|'dodge'|'yujian'|'idle'|'walk'|'run'|'fall'
// opts {loop, t0 (0..1 start fraction), hold (seconds the clip owns the body), force (keep playing while airborne/flying)}
XX.playClip = function (name, rate, opts) {
  const g = CH.md && CH.md.gc;
  if (!g) return false;
  g.skillReq = Object.assign({ clip: name, rate: rate || 1 }, opts || null);
  return true;
};
XX.stopClip = function () { const g = CH.md && CH.md.gc; if (g) { g.atkHold = 0; g.skillForce = 0; g.skillReq = null; } };
XX.hasClips = () => !!(CH.md && CH.md.gc);
// copy the finished frame (canvas) into a texture for post-processing. Call inside an XX.post callback.
// Returns the texture, bound on TEXTURE7 (active unit is restored to TEXTURE0). Size = canvas size.
const GRAB = { tex: null, w: 0, h: 0 };
XX.grabScreen = function () {
  const w = rndW(), h = rndH();      // [XX fsr] size of the 3D render (= canvas size when upscaling is off)
  gl.activeTexture(gl.TEXTURE7);
  if (!GRAB.tex || GRAB.w !== w || GRAB.h !== h) {
    if (GRAB.tex) gl.deleteTexture(GRAB.tex);
    GRAB.tex = gl.createTexture(); GRAB.w = w; GRAB.h = h;
    gl.bindTexture(gl.TEXTURE_2D, GRAB.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  } else gl.bindTexture(gl.TEXTURE_2D, GRAB.tex);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
  gl.activeTexture(gl.TEXTURE0);
  return GRAB.tex;
};
XX.setQuality = name => setQuality(name);   // 'low' | 'med' | 'high' | 'ultra'
// ---- textures: ALWAYS go through unit 7. Units 0-2 hold the terrain height / mask / road textures, bound once by the
// engine; creating or binding a texture while unit 0 is active (the default everywhere) replaces the height field.
// XX.makeTex(w,h,ifmt,fmt,type,data[,filter=LINEAR]) -> texture (left bound on unit 7, active unit back to 0)
XX.makeTex = function (w, h, ifmt, fmt, type, data, filter) {
  gl.activeTexture(gl.TEXTURE7);
  const t = makeTex(w, h, ifmt, fmt, type, data || null, filter || gl.LINEAR);
  gl.activeTexture(gl.TEXTURE0);
  return t;
};
// XX.bindTex(tex[,unit=7]) — bind a 2D texture on a unit and return to unit 0. Point the sampler at it: gl.uniform1i(p.u('xaTex'), 7)
XX.bindTex = function (tex, unit) {
  gl.activeTexture(gl.TEXTURE0 + (unit == null ? 7 : unit)); gl.bindTexture(gl.TEXTURE_2D, tex); gl.activeTexture(gl.TEXTURE0);
};
// ---- matrices (column-major Float32Array(16), same convention as the engine's M4 / VP) ----
// World axes: Y up, yaw 0 faces +Z, forward = (sin yaw, cos yaw), RIGHT = (-cos yaw, sin yaw); +X is on the LEFT when facing +Z.
XX.mat = {
  ident() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  // model matrix: scale, then rotate about Y by yaw (local +Z -> forward, local +X -> LEFT (cos yaw, -sin yaw)), then translate
  trs(x, y, z, yaw, sx, sy, sz, out) {
    const m = out || new Float32Array(16), c = Math.cos(yaw || 0), s = Math.sin(yaw || 0);
    if (sx == null) sx = 1; if (sy == null) sy = sx; if (sz == null) sz = sx;
    m[0] = c * sx; m[1] = 0; m[2] = -s * sx; m[3] = 0;
    m[4] = 0; m[5] = sy; m[6] = 0; m[7] = 0;
    m[8] = s * sz; m[9] = 0; m[10] = c * sz; m[11] = 0;
    m[12] = x; m[13] = y; m[14] = z; m[15] = 1;
    return m;
  },
  mul: (a, b) => M4.mul(a, b),                       // a·b (b is applied first)
  fwd: yaw => [Math.sin(yaw), Math.cos(yaw)],        // [x,z]
  right: yaw => [-Math.cos(yaw), Math.sin(yaw)]      // [x,z]
};
// frustum test against the planes of the pass being drawn (main or reflection): false = certainly outside
XX.sphereVisible = function (x, y, z, r) {
  for (let k = 0; k < 24; k += 4) {
    const a = planes[k], b = planes[k + 1], c = planes[k + 2];
    if (a * x + b * y + c * z + planes[k + 3] < -r * Math.hypot(a, b, c)) return false;
  }
  return true;
};
XX.boxVisible = (x0, y0, z0, x1, y1, z1) => boxVisible(x0, y0, z0, x1, y1, z1);

// =====================================================================================================
// 8. per-frame core work
// =====================================================================================================
let zoneT = 0, charSaid = false;
XX.zone = null;
function zoneAt(x, z) {
  const Z = XX.world && XX.world.zones; if (!Z) return null;
  let best = null, bp = -1e9;
  for (const q of Z) {
    const inside = q.r != null ? Math.hypot(x - q.x, z - q.z) <= q.r
      : (q.x0 != null ? x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1 : false);
    if (!inside) continue;
    const pr = q.prio != null ? q.prio : (q.r != null ? -q.r : 0);    // smaller circles win by default
    if (pr > bp) { bp = pr; best = q; }
  }
  return best;
}
XX.zoneAt = zoneAt;
// dt = game dt (hit-stop applied), simDt = simulation dt without hit-stop (0 while paused; fixed in XX.debug.step)
function coreTick(dt, simDt) {
  if (XX.move.lockT > 0) XX.move.lockT = Math.max(0, XX.move.lockT - dt);
  if (!charSaid && CH.ok && CH.md) { charSaid = true; XX.emit('charReady', CH.md); }
  zoneT -= simDt;
  if (zoneT <= 0) {
    zoneT = .4;
    const q = zoneAt(P.x, P.z);
    if (q !== XX.zone) { const prev = XX.zone; XX.zone = q; XX.emit('enterZone', q, prev); }
  }
}

// =====================================================================================================
// 9. debug helpers
// =====================================================================================================
XX.debug = {
  get fps() { return Math.round(fpsEma * 10) / 10; },
  get frame() { return XX.frame; },
  get pos() { return { x: +P.x.toFixed(2), y: +P.y.toFixed(2), z: +P.z.toFixed(2), yaw: +P.yaw.toFixed(2), air: !!P.air, fly: !!P.fly, swim: !!P.swim }; },
  tp(x, z, yaw) { XX.teleport(x, z, yaw); return XX.debug.pos; },
  setTod(h) { setSlider('tod', ((h % 24) + 24) % 24); return S.tod; },          // 0..24 hours
  cam(yaw, pitch, dist) { if (yaw != null) S.cam.yaw = yaw; if (pitch != null) S.cam.pitch = pitch; if (dist != null) S.cam.dist = dist; return S.cam; },
  errors() { return XX.errors.map(e => e.label + ': ' + e.error.split('\n')[0]); },
  // press a key through the real DOM path (engine listeners + XX.input)
  key(code, hold) {
    dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    if (hold !== true) dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
  },
  // run n fixed steps of the simulation without rendering (logic tests under the ~1 fps software renderer)
  // (XX.tick / lateTick callbacks, zone tracking and move events included; no wall clock is involved; pause is ignored)
  step(n, dt) {
    n = n || 1; dt = dt || 1 / 60; stepping = true;
    try { for (let i = 0; i < n; i++) { time += dt; combatTick(dt); update(dt); } } finally { stepping = false; lastNow = performance.now(); }
    return XX.debug.pos;
  }
};

// =====================================================================================================
// 10. inter-module contracts — plain-data stubs so modules can be written independently.
//     Owners EXTEND these objects (Object.assign / property writes); never replace them, others keep references.
// =====================================================================================================
const logged = Object.create(null);
function stub(name, ret) {
  return function () { if (!logged[name]) { logged[name] = 1; console.warn('[XX stub] ' + name + ' is not implemented yet'); } return typeof ret === 'function' ? ret.apply(null, arguments) : ret; };
}
XX._stub = stub;
XX.player = Object.assign({
  hp: 100, hpMax: 100, mp: 100, mpMax: 100, lv: 1, exp: 0,
  stats: { vitality: 5, strength: 5, spirit: 5, agility: 5, perception: 5, comprehension: 5 },
  statPts: 0, skillPts: 0, stones: 0,
  equipped: { melee: null, ranged: null, passive: null, buff: null },
  learned: {}, buffs: [], statuses: [], invuln: 0, dead: false
}, XX.player || null);
XX.enemies = XX.enemies || [];   // {id,type,name,lv,x,y,z,yaw,r,h,hp,hpMax,alive,elite,boss,statuses:[],…}
XX.combat = Object.assign({
  cast: stub('combat.cast', false),                 // cast(slot: 'melee'|'ranged'|'buff') -> bool
  basicAttack: stub('combat.basicAttack', false),   // basicAttack() -> bool
  damageEnemy: stub('combat.damageEnemy', 0),       // damageEnemy(e, amount, opts) -> dealt
  damagePlayer: stub('combat.damagePlayer', 0),     // damagePlayer(amount, opts) -> dealt
  healPlayer: stub('combat.healPlayer', 0),         // healPlayer(amount) -> healed
  gainExp: stub('combat.gainExp', 0),               // gainExp(n)
  expToNext: stub('combat.expToNext', 100),         // expToNext(lv) -> exp needed
  recalc: stub('combat.recalc')                     // recalc() derived stats after level / stat / equip changes
}, XX.combat || null);
XX.fx = XX.fx || {};             // VFX helpers (combat owns)
XX.ui = Object.assign({
  toast(msg) { toast(String(msg)); },                                   // engine toast until the hud replaces it
  floatText: stub('ui.floatText'),                                      // floatText(x,y,z,text,color,size)
  banner(title, sub) { toast(sub ? title + '　' + sub : String(title)); } // banner(title, sub)
}, XX.ui || null);
XX.DB = XX.DB || null;           // data tables (20-data.js)

// documented event names (XX.on / XX.emit) — see docs/XX_API.md §Events
XX.EVENTS = ['ready', 'charReady', 'spawn', 'respawn', 'state', 'escape', 'keydown', 'keyup', 'interact',
  'jump', 'doubleJump', 'flyStart', 'flyEnd', 'dodge', 'land',
  'levelup', 'realm', 'enemyKilled', 'playerHit', 'playerDead', 'skillCast', 'equipChanged', 'statsChanged', 'enterZone',
  // [XX town] 煙雨鎮 (docs/modules/town.md §7.4): townReady (45-town), the rest from 85-town-life
  'townReady', 'coinsChanged', 'bagChanged', 'questStage', 'townJob', 'joinSect', 'townTalk', 'basicHit', 'enemyHit',
  // [realms] 62-realm.js (docs/modules/realms.md §10)
  'realmLevel', 'breakthrough', 'cultivate', 'xinfa', 'yiGained', 'immune', 'breakAttempt',
  'townTask', 'townLesson', 'gather', 'saveModeChanged'];
