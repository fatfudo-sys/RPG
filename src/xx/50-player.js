// 50-player.js — 操作手感、相機、角色外觀（白／淡紫／粉）、靈氣特效、技能動作銜接、打坐、互動提示。
// Public API: XX.playerFx, XX.cam (see docs/modules/player.md). Everything here is run-time only: no engine edits.

const XX = window.XX;
const P = S.player, cam = S.cam, PL = XX.player;
const clamp = XX.clamp, lerp = XX.lerp, damp = XX.damp, angDiff = XX.angDiff;
const PI = Math.PI, TAU = PI * 2;
const safeCall = (label, fn) => { try { return fn(); } catch (e) { XX.logErr('player.' + label, e); } };

// =====================================================================================================
// 0. tunables / settings
// =====================================================================================================
const T = {
  // locomotion (written into the engine MOVE table at load)
  walk: 4.4, run: 8.2, fly: 12, flyRun: 21, dodgeV0: 3.5, dodgeV1: 13.5, dodgeCd: .55, djK: .95,
  accelAssist: 9,        // extra ground acceleration (1/s) on top of the engine's 9
  brake: 7,              // extra ground deceleration when there is no input
  airAssist: 1.6,        // extra air control
  turnAssist: 9,         // extra facing turn rate towards the input direction
  coyote: .13,           // s after walking off a ledge in which Space is still a ground jump
  jumpBuffer: .14,       // s before landing in which Space is remembered
  // sword flight
  flyDrainPct: .018,     // of mpMax per second while flying
  flyBoostPct: .03,      // extra while boosting (Shift)
  flyMinPct: .06,        // below this share of mpMax a new flight cannot start
  exhaustSink: -3.4,     // m/s descent once the resource is empty
  bank: 1.35, bankMax: .62, runLean: .45, runLeanMax: .16,
  // camera
  fov: 58, fovFly: 9, fovSprint: 3.5, fovDodge: 5, fovK: 4.5,
  lagXZ: 15, lagY: 9, lagYAir: 6, lagMax: 1.4,
  shoulder: .46, lift: .2, lookAhead: .05,
  flyPull: .38, sprintPull: .08,
  autoRot: 1.15, autoRotDelay: 1.1,
  lockAngle: .34, lockK: 3.6, lockDist: 4.6, lockDistK: .38, lockDistMax: 13,
  colIn: 30, colOut: 3.5, colMargin: .3, colMinR: .7,
  shake: 1, defaultPitch: -.16, defaultDist: 6.2,
  // meditation
  medHpPct: .03, medMpPct: .07, medDelay: .8, medHover: .24,
  // fx
  motes: 10, ghostLife: .42, ghostGap: .075, ghostMax: 5, ribbonLife: .5,
  colA: [.80, .58, 1.0],   // lilac
  colB: [1.0, .64, .86],   // pink
  colC: [1.0, .93, .98]    // warm white
};
const SET = Object.assign({ autoRotate: true, pointerLock: false, shoulder: 1, camShake: 1, invertY: false, sens: 1 },
  safeCall('settings', () => XX.save.get('playerSettings', null)) || null);
SET.pointerLock = false; // always show mouse cursor by default; toggleable from top-left menu

Object.assign(MOVE, { walk: T.walk, run: T.run, fly: T.fly, flyRun: T.flyRun, dodgeV0: T.dodgeV0, dodgeV1: T.dodgeV1, dodgeCd: T.dodgeCd, djK: T.djK });
const MOVE0 = { flyUp: MOVE.flyUp, flySink: MOVE.flySink };

XX.keyMap.meditate = XX.keyMap.meditate || ['KeyZ'];
XX.keyMap.mouseLook = XX.keyMap.mouseLook || ['KeyP'];

const qScale = () => (typeof qName === 'string' ? (qName === 'low' ? .55 : qName === 'med' ? .8 : 1) : 1) * (typeof AQ !== 'undefined' && AQ.lvl >= 2 ? .6 : 1);
const rnd = Math.random;
function sparkle(x, y, z, vx, vy, vz, col, size, life, g) {
  spawnPart(x, y, z, vx, vy, vz, col, size, 1, life, 5);
  const q = parts[parts.length - 1]; if (q) q.g = g || 0;
}
function petals(x, y, z, n, speed, up) {
  n = Math.round(n * qScale());
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, v = speed * (.4 + rnd() * .8);
    spawnPart(x + Math.cos(a) * .2, y + rnd() * .3, z + Math.sin(a) * .2, Math.cos(a) * v, (up || 1) * (.4 + rnd() * 1.2), Math.sin(a) * v,
      rnd() < .5 ? [1, .74, .87] : rnd() < .5 ? [.93, .8, 1] : [1, .93, .97], .05 + rnd() * .05, .55 + rnd() * .3, 1 + rnd() * .9, 1);
  }
}

// =====================================================================================================
// 1. locomotion feel — acceleration / braking / turning assist, coyote time, jump buffer
// =====================================================================================================
const LOCO = { airT: 0, bufT: 0, idleT: 0, sprint: 0, lunge: null, aim: null };
function inputVec(out) {
  const k = S.keys; let mx = 0, mz = 0;
  if (k.has('KeyW') || k.has('ArrowUp')) mz++; if (k.has('KeyS') || k.has('ArrowDown')) mz--;
  if (k.has('KeyD') || k.has('ArrowRight')) mx++; if (k.has('KeyA') || k.has('ArrowLeft')) mx--;
  let am = 1, run = k.has('ShiftLeft') || k.has('ShiftRight');
  if (typeof VPAD !== 'undefined' && VPAD.act && VPAD.m > 0) { mx = VPAD.mx; mz = VPAD.mz; am = Math.max(.35, Math.min(1, VPAD.m / .85)); run = run || VPAD.m > .92; }
  out.mx = mx; out.mz = mz; out.am = am; out.run = run; out.any = !!(mx || mz);
  return out;
}
const IN = { mx: 0, mz: 0, am: 1, run: false, any: false };
function locoTick(dt) {
  inputVec(IN);
  const can = XX.canMove(), grounded = !P.air && !P.fly && !P.swim && !P.onRaft;
  // --- coyote time + jump buffer (Space sets S.act.jump from the key event, before this tick) ---
  LOCO.airT = P.air && !P.fly ? LOCO.airT + dt : 0;
  if (S.act.jump && can && P.air && !P.fly && !P.swim) {
    if ((P.jumps | 0) === 0 && LOCO.airT < T.coyote && P.vy <= .01) {          // walked off a ledge a moment ago
      S.act.jump = false; P.vy = JUMP_V * MOVE.jumpK; P.jumps = 1; LOCO.airT = 1;
      puff(P.x, P.y, P.z, 5, 1.1); sfx('swing', .6); XX.emit('jump');
    } else if (P.vy < 0) {                                                      // about to land: remember the press
      const h = P.y - groundAt(P.x, P.z, P.y);
      if (h >= 0 && h < Math.max(.3, -P.vy * T.jumpBuffer)) { S.act.jump = false; LOCO.bufT = T.jumpBuffer + .06; }
    }
  }
  if (LOCO.bufT > 0) { LOCO.bufT -= dt; if (grounded && can) { S.act.jump = true; LOCO.bufT = 0; } }
  // --- scripted root motion (skills) ---
  const L = LOCO.lunge;
  if (L) {
    L.t += dt;
    if (L.t >= L.dur || P.fly || P.swim) LOCO.lunge = null;
    else {
      const k = 1 - L.t / L.dur, sp = L.speed * (.35 + .65 * k);
      const ax = P.x + L.dx * .9, az = P.z + L.dz * .9;
      if (!P.air && groundAt(ax, az, P.y + .6) < P.y - 1.3) LOCO.lunge = null;       // never step off a cliff
      else { P.vx = L.dx * sp; P.vz = L.dz * sp; }
    }
  }
  const A = LOCO.aim;
  if (A) { A.t -= dt; P.yaw += angDiff(A.yaw, P.yaw) * (1 - Math.exp(-dt * 28)); if (A.t <= 0) LOCO.aim = null; }
  if (!can || P.dodge > 0 || LOCO.lunge || P.onRaft || S.horse) return;
  // --- acceleration / braking / turning assist ---
  const wet = waterH(P.x, P.z) - hAt(P.x, P.z) > .12 && P.y < waterH(P.x, P.z) + .25;
  if (wet) return;
  if (IN.any) {
    const fy = cam.yaw, fx = Math.sin(fy), fz = Math.cos(fy), l = Math.hypot(IN.mx, IN.mz);
    const dx = (fx * IN.mz - fz * IN.mx) / l, dz = (fz * IN.mz + fx * IN.mx) / l;
    if (grounded) {
      const vm = (IN.run ? MOVE.run : MOVE.walk) * (typeof window.XX_speedMul === 'function' ? window.XX_speedMul() : 1) * IN.am;
      const a = 1 - Math.exp(-dt * T.accelAssist);
      P.vx += (dx * vm - P.vx) * a; P.vz += (dz * vm - P.vz) * a;
      if (!(P.atk > 0)) P.yaw += angDiff(Math.atan2(dx, dz), P.yaw) * (1 - Math.exp(-dt * T.turnAssist));
    } else if (P.air && !P.fly) {
      const sp = Math.max(MOVE.walk, Math.hypot(P.vx, P.vz)), a = 1 - Math.exp(-dt * T.airAssist);
      P.vx += (dx * sp - P.vx) * a; P.vz += (dz * sp - P.vz) * a;
    }
  } else if (grounded) {
    const a = Math.exp(-dt * T.brake); P.vx *= a; P.vz *= a;
  }
}

// =====================================================================================================
// 2. dodge 瞬步 / double jump / flight 御劍 — events, resource drain, graceful landing
// =====================================================================================================
const FX = {
  ghostReq: 0, ghostT: 0, dashT: 0,                // afterimage capture requests / dash glow timer
  bursts: [], burstN: 0,                           // lotus bursts (double jump, buff casts)
  hover: 0, hoverT: 0, hoverTo: 0,                 // visual hover offset for casts (m)
  roll: 0, auraK: 0, lotusK: 0, flyK: 0, idle: 0
};
for (let i = 0; i < 6; i++) FX.bursts.push({ on: false, x: 0, y: 0, z: 0, t: 0, life: .6, r0: .3, r1: 1.2, rot: 0, k: 1 });
function lotusBurst(x, y, z, r1, life, k) {
  const b = FX.bursts[FX.burstN++ % FX.bursts.length];
  b.on = true; b.x = x; b.y = y; b.z = z; b.t = 0; b.life = life || .6; b.r0 = (r1 || 1.2) * .3; b.r1 = r1 || 1.2; b.rot = rnd() * TAU; b.k = k == null ? 1 : k;
  return b;
}
const FLY = { exhausted: false, ban: false, banToast: 0, drainAcc: 0 };
XX.on('doubleJump', () => {
  lotusBurst(P.x, P.y + .02, P.z, 1.3, .8, 1.15);
  petals(P.x, P.y + .1, P.z, 12, 2.2, .6);
  for (let i = 0; i < Math.round(8 * qScale()); i++) { const a = rnd() * TAU; sparkle(P.x + Math.cos(a) * .3, P.y + .1, P.z + Math.sin(a) * .3, Math.cos(a) * 1.6, -.4 - rnd(), Math.sin(a) * 1.6, rnd() < .5 ? T.colA : T.colB, .03 + rnd() * .03, .5 + rnd() * .3, 1.5); }
});
XX.on('dodge', () => {
  FX.ghostReq = 1; FX.ghostT = 0; FX.dashT = DODGE_T + .12;
  CAMS.fovKick = Math.max(CAMS.fovKick, T.fovDodge);
  petals(P.x, P.y + .6, P.z, 7, 1.6, .5);
  if (MED.on) meditate(false);
});
XX.on('jump', () => { if (MED.on) meditate(false); });
XX.on('land', hard => { if (hard > 9) petals(P.x, P.y + .05, P.z, 6, 1.8, .7); });
XX.on('flyStart', () => {
  FX.ghostReq = 1; lotusBurst(P.x, P.y + .05, P.z, 1.5, .7, .9); petals(P.x, P.y + .4, P.z, 10, 2.4, .8);
  if (MED.on) meditate(false);
});
XX.on('flyEnd', () => {
  if (FLY.exhausted) { FLY.exhausted = false; MOVE.flyUp = MOVE0.flyUp; MOVE.flySink = MOVE0.flySink; }
});
function flyTick(dt) {
  // [realms STEP 5] §6.4: flight spends the 靈力 pool (PL.sp / PL.spMax) once the player has one; else the old bar (fallback)
  const useSp = (+PL.spMax || 0) > 0, mpMax = useSp ? +PL.spMax : (+PL.mpMax || 0);
  if (P.fly) {
    if (mpMax > 0 && XX.state === 'play') {
      const boost = (S.keys.has('ShiftLeft') || S.keys.has('ShiftRight')) && Math.hypot(P.vx, P.vz) > MOVE.fly * .7;
      // net drain: the combat module keeps regenerating the resource (PL.d.mpRegen / spRegen per second), so cancel that first
      const rg = PL.d ? (useSp ? PL.d.spRegen : PL.d.mpRegen) : 0, regen = isFinite(rg) ? Math.max(0, +rg) : 0;
      const cur = Math.max(0, (useSp ? +PL.sp : +PL.mp) || 0) - (regen + mpMax * (T.flyDrainPct + (boost ? T.flyBoostPct : 0))) * dt;
      if (useSp) PL.sp = Math.max(0, cur); else PL.mp = Math.max(0, cur);
      if (cur <= 0 && !FLY.exhausted) {
        FLY.exhausted = true; MOVE0.flyUp = MOVE.flyUp; MOVE0.flySink = MOVE.flySink;
        XX.ui.toast('靈力耗盡——飛劍緩緩降落');
      }
    }
    if (FLY.exhausted) { MOVE.flyUp = T.exhaustSink; MOVE.flySink = T.exhaustSink; }
    // petal / spark wake
    const sp = Math.hypot(P.vx, P.vz, P.vy || 0), q = qScale();
    if (sp > 5) {
      FLY.drainAcc += dt * (4 + sp * .9) * q;
      const bx = -Math.sin(P.yaw), bz = -Math.cos(P.yaw);
      while (FLY.drainAcc >= 1) {
        FLY.drainAcc--;
        const ox = (rnd() - .5) * .9, oy = .2 + rnd() * 1.1, ob = .4 + rnd() * .8;
        if (rnd() < .22) spawnPart(P.x + bx * ob + ox, P.y + oy, P.z + bz * ob + ox, P.vx * .25, .2, P.vz * .25, rnd() < .5 ? [1, .76, .88] : [.94, .82, 1], .05 + rnd() * .04, .6, 1 + rnd(), 1);
        else sparkle(P.x + bx * ob + ox, P.y + oy, P.z + bz * ob - ox, P.vx * .15, (rnd() - .5) * .4, P.vz * .15, rnd() < .5 ? T.colA : rnd() < .6 ? T.colB : T.colC, .02 + rnd() * .03, .4 + rnd() * .5, 0);
      }
    }
  }
  // not enough resource: flight cannot start (only our own ban is ever lifted)
  if (mpMax > 0 && !P.fly) {
    const low = (+(useSp ? PL.sp : PL.mp) || 0) < mpMax * T.flyMinPct;
    if (low && XX.flags.flight !== false) { XX.flags.flight = false; FLY.ban = true; }
    else if (!low && FLY.ban) { XX.flags.flight = true; FLY.ban = false; }
    if (FLY.ban && S.act.jump && P.air && (P.jumps | 0) >= 2 && XX.time > FLY.banToast) { FLY.banToast = XX.time + 3; XX.ui.toast('靈力不足，無法御劍'); }
  }
}

// =====================================================================================================
// 3. meditation 打坐
// =====================================================================================================
const MED = { on: false, w: 0, t: 0 };
function meditate(on) {
  on = on == null ? !MED.on : !!on;
  if (on === MED.on) return MED.on;
  if (on) {
    if (XX.state !== 'play' || PL.dead || !XX.canMove() || P.air || P.fly || P.swim || P.onRaft || P.atk > 0 || P.dodge > 0) { XX.ui.toast('此刻無法打坐'); return false; }
    MED.on = true; MED.t = 0; P.vx = P.vz = 0;
    lotusBurst(P.x, P.y + .04, P.z, 1.7, .9, .8);
  } else MED.on = false;
  PL.meditating = MED.on;
  XX.emit('meditate', MED.on);
  return MED.on;
}
function medTick(dt) {
  if (MED.on) {
    inputVec(IN);
    if (IN.any || S.act.jump || S.act.dodge || P.atk > 0 || P.air || P.fly || P.swim || !XX.canMove() || PL.dead) meditate(false);
    else {
      MED.t += dt; P.vx *= Math.exp(-dt * 12); P.vz *= Math.exp(-dt * 12);
      if (MED.t > T.medDelay) {
        const hm = +PL.hpMax || 0, mm = +PL.mpMax || 0, k = +PL.meditateMul || 1;
        if (hm > 0 && PL.hp < hm) PL.hp = Math.min(hm, PL.hp + hm * T.medHpPct * k * dt);
        if (mm > 0 && PL.mp < mm) PL.mp = Math.min(mm, PL.mp + mm * T.medMpPct * k * dt);
      }
      if (typeof CH !== 'undefined' && MED.w > .6) { CH.blink = .08; CH.blinkT = .6; }     // eyes closed
    }
  }
  MED.w = damp(MED.w, MED.on ? 1 : 0, MED.on ? 3.2 : 6, dt);
  if (MED.w < .002) MED.w = 0;
}
XX.bind('meditate', () => { meditate(); });
XX.on('playerHit', () => { if (MED.on) meditate(false); CAMS.trauma = Math.min(1, CAMS.trauma + .25); });
XX.on('state', s => { if (s !== 'play' && MED.on) meditate(false); });
XX.on('respawn', () => { if (MED.on) meditate(false); CAMS.init = false; });
XX.on('spawn', () => { CAMS.init = false; });

// =====================================================================================================
// 4. skill animation glue — XX.playerFx.castPose(skill, opts)
// =====================================================================================================
const POSE = { frame: -1, skill: null, phase: '', alt: 0, fireQ: null };
function clipDur(name) {
  const g = CH.md && CH.md.gc; if (!g) return 1;
  const m = /^atk([1-3])$/.exec(name), c = m ? g.C.atk[(+m[1] - 1) % Math.max(1, g.C.atk.length)] : g.C[name];
  return c && c.dur > .05 ? c.dur : 1;
}
function isBig(sk) {
  const pr = sk.params || {};
  return (sk.cast || 0) >= .8 || (sk.cd || 0) >= 25 || (sk.kb || 0) >= 6 || (pr.radius || 0) >= 7 || (Array.isArray(sk.tags) && sk.tags.includes('ultimate'));
}
// castPose(skill, {phase:'start'|'fire', yaw, castT, recT, tgt, motion:true, clip:true}) -> {clip, rate, hold, lunge, hover} | null
// 'start' = wind-up (called when the cast begins), 'fire' = the release moment. Without phase: 'start' when the skill
// has a cast time (>= .3 s), else 'fire'. Chooses the clip, matches its rate to the recovery time, turns the heroine
// towards opts.yaw and adds a small lunge / hover (root motion goes through S.player velocity, so colliders apply).
function castPose(sk, o) {
  if (!sk) return null; o = o || {};
  const slot = sk.slot || 'melee', shape = sk.shape || '', cast = o.castT != null ? +o.castT : +sk.cast || 0, rec = o.recT != null ? +o.recT : (+sk.recovery || .35);
  const phase = o.phase || (cast >= .3 ? 'start' : 'fire'), big = isBig(sk), wantClip = o.clip !== false, wantMotion = o.motion !== false;
  const res = { clip: null, rate: 1, hold: 0, lunge: 0, hover: 0 };
  POSE.frame = XX.frame; POSE.skill = sk; POSE.phase = phase;
  if (MED.on) meditate(false);
  if (o.yaw != null && slot !== 'buff' && isFinite(o.yaw)) LOCO.aim = { yaw: +o.yaw, t: .14 };
  const yaw = o.yaw != null && isFinite(o.yaw) ? +o.yaw : P.yaw, grounded = !P.air && !P.fly && !P.swim;
  if (phase === 'start') {
    res.clip = 'charge'; res.rate = clamp(clipDur('charge') / Math.max(.3, cast), .7, 1.5); res.hold = cast;
    if (wantClip && cast >= .3) XX.playClip('charge', res.rate, { hold: cast, force: true, loop: true });
    if (wantMotion && (big || slot === 'buff') && grounded) { res.hover = big ? .42 : .16; FX.hoverTo = res.hover; FX.hoverT = cast + Math.min(.5, rec) * .6; }
    if (big) lotusBurst(P.x, P.y + .04, P.z, 1.9, Math.max(.6, cast), .7);
    return res;
  }
  // ---- fire ----
  let clip, t0 = .06;
  if (slot === 'buff') { clip = 'release'; t0 = .1; }
  else if (slot === 'ranged') {
    if (cast >= .3 || big) { clip = 'release'; t0 = .08; }
    else if (shape === 'multi_projectile' || (sk.hits || 1) >= 3) { clip = 'atk3'; t0 = .1; }
    else { clip = (POSE.alt++ & 1) ? 'atk1' : 'atk2'; t0 = .12; }
  } else {
    if (shape === 'dash_strike') { clip = 'atk3'; t0 = .14; }
    else if (cast >= .3 || big) { clip = 'release'; t0 = .08; }
    else if (shape === 'circle_aoe' || (sk.hits || 1) >= 3) { clip = 'atk3'; t0 = .08; }
    else { clip = (POSE.alt++ & 1) ? 'atk2' : 'atk1'; t0 = .1; }
  }
  const hold = Math.max(slot === 'buff' ? .6 : .25, rec + .12), dur = clipDur(clip) * (1 - t0);
  res.clip = clip; res.rate = slot === 'buff' ? clamp(dur * .92 / hold, .7, 1.35) : clamp(dur * .92 / hold, .85, 2.3); res.hold = hold;
  if (wantClip) XX.playClip(clip, res.rate, { force: true, hold, t0 });
  if (wantMotion) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let sp = 0, d = .14;
    if (slot === 'melee') {
      const tg = o.tgt, td = tg && isFinite(tg.x) ? Math.hypot(tg.x - P.x, tg.z - P.z) - (tg.r || .5) : 9;
      if (shape === 'dash_strike') { sp = o.lunge != null ? +o.lunge : 0; d = .2; }          // combat moves the dash itself; pass opts.lunge to let us do it
      else if (td > 1.1) { sp = big ? 6 : 3.6; d = big ? .16 : .13; }
      if (big) { HIT.shake = Math.max(HIT.shake, .12); }
    } else if (slot === 'ranged' && (big || cast >= .5) && grounded) { sp = -2.2; d = .12; }   // recoil
    if (o.lunge != null && shape !== 'dash_strike') sp = +o.lunge;
    if (sp && grounded && !sk.canMove) { LOCO.lunge = { t: 0, dur: d, dx: fx * Math.sign(sp), dz: fz * Math.sign(sp), speed: Math.abs(sp) }; res.lunge = sp; }
    if (slot === 'buff') { lotusBurst(P.x, P.y + .04, P.z, 1.6, .8, .9); petals(P.x, P.y + .2, P.z, 8, 1.6, 1.4); if (grounded) { FX.hoverTo = Math.max(FX.hoverTo, .14); FX.hoverT = Math.max(FX.hoverT, hold * .7); } if (CH.expr) CH.expr.smile = Math.max(CH.expr.smile, 1); }
    else if (big && grounded) { FX.hoverTo = 0; FX.hoverT = 0; }
    res.hover = FX.hoverTo;
  }
  return res;
}
// Fallback while combat does not call castPose itself: motion only (combat plays its own clips).
XX.on('skillCast', (sk, slot) => {
  if (!sk || (POSE.frame === XX.frame && POSE.skill === sk)) return;
  const cast = +sk.cast || 0;
  if (cast >= .3) { castPose(sk, { phase: 'start', clip: false }); POSE.fireQ = { sk, t: cast }; }
  else castPose(sk, { phase: 'fire', clip: false });
});
function poseTick(dt) {
  const q = POSE.fireQ;
  if (q) {
    q.t -= dt;
    if (POSE.skill === q.sk && POSE.phase === 'fire') POSE.fireQ = null;                 // combat called castPose('fire') itself
    else if (q.t <= 0) { POSE.fireQ = null; const casting = XX.combat && typeof XX.combat.isCasting === 'function' ? XX.combat.isCasting() : true; if (casting !== false || q.sk.cast < .05) castPose(q.sk, { phase: 'fire', clip: false }); else { FX.hoverT = 0; } }
  }
  if (FX.hoverT > 0) FX.hoverT -= dt; else FX.hoverTo = 0;
  FX.hover = damp(FX.hover, FX.hoverTo, FX.hoverTo > FX.hover ? 5 : 9, dt);
}

// =====================================================================================================
// 5. interaction prompt (F) — XX.playerFx.addInteractable({x,y,z,r,label,onInteract})
// =====================================================================================================
const INTER = { list: [], cur: null, el: null, t: 0, shown: '' };
function addInteractable(o) {
  if (!o || !isFinite(o.x) || !isFinite(o.z)) return () => {};
  INTER.list.push(o);
  return () => { const i = INTER.list.indexOf(o); if (i >= 0) INTER.list.splice(i, 1); if (INTER.cur === o) INTER.cur = null; };
}
function keyLabel(action) { const v = XX.keyMap[action], c = Array.isArray(v) ? v[0] : v; return String(c || '').replace(/^Key|^Digit/, ''); }
function interTick(dt) {
  INTER.t -= dt; if (INTER.t > 0) return; INTER.t = .12;
  let best = null, bd = 1e9;
  if (XX.state === 'play' && !PL.dead) for (const o of INTER.list) {
    if (!o || o.off) continue;
    const d = Math.hypot(o.x - P.x, o.z - P.z), r = o.r || 2.6;
    const sc = d - (o.prio || 0);   // [XX town] prio (m): shopkeepers / quest NPCs win over a bystander standing next to them
    if (d < r && Math.abs((o.y == null ? P.y : o.y) - P.y) < 3 && sc < bd) { bd = sc; best = o; }
  }
  if (best !== INTER.cur) { INTER.cur = best; XX.emit('interactFocus', best); }
}
function interUI() {
  const o = INTER.cur, txt = o ? '〔' + keyLabel('interact') + '〕' + (typeof o.label === 'function' ? o.label(o) : (o.label || '互動')) : '';
  if (txt === INTER.shown) return;
  INTER.shown = txt;
  if (!INTER.el) {
    const css = document.createElement('style');
    css.textContent = '#xpPrompt{position:fixed;left:50%;bottom:24%;transform:translateX(-50%);z-index:46;padding:8px 22px;pointer-events:auto;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;' +
      'font:600 17px/1.3 "Noto Serif TC","Songti TC","PMingLiU",serif;letter-spacing:.12em;color:#2b2330;background:linear-gradient(180deg,rgba(250,244,232,.96),rgba(240,230,214,.92));' +
      'border:1px solid #c9a45c;border-radius:4px;box-shadow:0 2px 14px rgba(40,20,60,.35),inset 0 0 0 2px rgba(255,255,255,.4);opacity:0;pointer-events:none;transition:opacity .18s}' +
      '#xpPrompt.on{opacity:1;pointer-events:auto}' +
      'body.touch #xpPrompt{bottom:calc(256px + env(safe-area-inset-bottom));padding:10px 26px;font-size:18px}';
    document.head.appendChild(css);
    INTER.el = document.createElement('div'); INTER.el.id = 'xpPrompt';
    let lastTap = 0;
    const fireInteract = e => {
      if (!INTER.cur) return;
      const now = Date.now();
      if (now - lastTap < 220) return;
      lastTap = now;
      e.preventDefault(); e.stopPropagation();
      try { XX.press('interact'); } catch (er) { /* guarded */ }
    };
    INTER.el.addEventListener('pointerdown', fireInteract);
    INTER.el.addEventListener('click', fireInteract);
    document.body.appendChild(INTER.el);
  }
  if (txt) INTER.el.textContent = txt;
  INTER.el.classList.toggle('on', !!txt);
}
XX.on('interact', (tgt, e) => {
  const o = INTER.cur;
  if (o && typeof o.onInteract === 'function') { if (MED.on) meditate(false); safeCall('interact', () => o.onInteract(o, e)); }
});

// =====================================================================================================
// 6. camera — lag, shoulder composition, collision, lock-on framing, auto-rotate, FOV, shake, pointer lock
// =====================================================================================================
const CAMS = {
  on: true, init: false, fov: T.fov, fovKick: 0, look: [0, 0, 0], fx: 0, fy: 0, fz: 0, dist: 6, sx: 0, sy: 0, lockX: 0, lockY: 0, lockD: 0,
  lastYaw: 0, lastPitch: 0, lastDist: 0, idleT: 9, trauma: 0, side: 1, px: 0, pz: 0, blocked: false
};
const near = []; let nearN = 0;
function colTop(c) { if (c.top == null && c.h != null) c.top = hAt(c.x, c.z) + c.h; return c.top == null ? 1e9 : c.top; }
function inCollider(c, x, y, z, m) {
  if (y > colTop(c) + m || (c.bot != null && y < c.bot - m)) return false;
  const dx = x - c.x, dz = z - c.z;
  if (c.hw == null) { const R = (c.r || 0) + m; return dx * dx + dz * dz < R * R; }
  const yw = c.yaw || 0, cs = Math.cos(yw), sn = Math.sin(yw), lx = cs * dx - sn * dz, lz = sn * dx + cs * dz;
  return Math.abs(lx) < c.hw + m && Math.abs(lz) < c.hd + m;
}
function gatherNear(x, y, z, R) {
  nearN = 0; const L = XX.colliders; if (!L) return;
  for (let i = 0; i < L.length; i++) {
    const c = L[i]; if (!c || c.off || c.noCam) continue;
    const ext = c.hw == null ? (c.r || 0) : Math.hypot(c.hw, c.hd);
    if (ext < T.colMinR) continue;                                           // posts, lanterns, trunks: never pull the camera in
    if (Math.abs(c.x - x) > R + ext || Math.abs(c.z - z) > R + ext) continue;
    if (inCollider(c, x, y, z, .05)) continue;                               // the focus itself is inside (standing in a doorway)
    near[nearN++] = c;
  }
}
function camBlocked(x, y, z) {
  if (y < hAt(x, z) + .25) return true;
  for (let i = 0; i < nearN; i++) if (inCollider(near[i], x, y, z, .18)) return true;
  return false;
}
function camTick(dt, raw) {
  if (!CAMS.on) return;
  const cdt = XX.paused ? 0 : Math.min(raw > 0 ? raw : dt || 0, .1);
  const C = CAMS;
  if (STAGE.on) { stageTick(raw > 0 ? Math.min(raw, .1) : cdt); return; }   // [XX hero] creator stage camera (S.cam untouched)
  // game-mode zoom range (the engine wheel handler allows 2..90 for the demo)
  {
    const zFly = T.zoomMaxFly || 18, zMax = P.fly ? zFly : T.zoomMax || 14, zMin = T.zoomMin || 2.5;
    if (cam.dist > zFly) cam.dist = zFly;
    if (cam.dist > zMax) cam.dist = Math.max(zMax, cam.dist - cdt * 6);      // eases back in after landing
    else if (cam.dist < zMin) cam.dist = zMin;
  }
  // user input since the last frame?
  if (cam.yaw !== C.lastYaw || cam.pitch !== C.lastPitch || cam.dist !== C.lastDist) C.idleT = 0; else C.idleT += cdt;
  const sp = Math.hypot(P.vx, P.vz), plock = document.pointerLockElement === canvas;
  // ---- lock-on steering / auto-rotate (they write cam.yaw / cam.pitch: the engine's own orbit state) ----
  let tg = null, hard = false;
  try { tg = XX.target(); hard = !!(tg && XX.isHardLock() && isFinite(tg.x) && isFinite(tg.z)); } catch (e) { tg = null; hard = false; }
  let lockX = 0, lockY = 0, lockD = 0;
  if (hard) {
    const dx = tg.x - P.x, dz = tg.z - P.z, d = Math.hypot(dx, dz);
    if (d > .5) {
      const ty = Math.atan2(dx, dz), off = angDiff(cam.yaw, ty);
      if (Math.abs(off) > .06) C.side = off > 0 ? 1 : -1;
      if (C.idleT > .45) {
        cam.yaw += angDiff(ty + C.side * T.lockAngle, cam.yaw) * (1 - Math.exp(-cdt * T.lockK));
        const dy = (tg.y == null ? P.y : tg.y) + (tg.h || 1.6) * .5 - (P.y + 1.2);
        cam.pitch = damp(cam.pitch, clamp(-.2 + Math.atan2(dy, d + 4) * .7, -.75, .25), 1.8, cdt);
      }
      const rx = -Math.cos(cam.yaw), rz = Math.sin(cam.yaw);                // camera right
      lockX = clamp((dx * rx + dz * rz) * .5, -4.5, 4.5);
      lockY = clamp(((tg.y == null ? P.y : tg.y) + (tg.h || 1.6) * .5 - P.y - 1.2) * .35, -1.5, 2.5);
      lockD = Math.min(T.lockDistMax, T.lockDist + d * T.lockDistK);
    }
  } else if (SET.autoRotate && !plock && C.idleT > T.autoRotDelay && sp > 2.2 && !P.swim && !(P.dodge > 0) && XX.state === 'play') {
    const d = angDiff(Math.atan2(P.vx, P.vz), cam.yaw), ad = Math.abs(d);
    if (ad < 2.5) cam.yaw += d * (1 - Math.exp(-cdt * T.autoRot * Math.min(1, sp / 7) * (ad > .25 ? 1 : ad * 4)));
  }
  C.lockX = damp(C.lockX, lockX, 4, cdt); C.lockY = damp(C.lockY, lockY, 4, cdt); C.lockD = damp(C.lockD, lockD, 3, cdt);
  C.lastYaw = cam.yaw; C.lastPitch = cam.pitch; C.lastDist = cam.dist;
  // ---- focus point with lag ----
  const eye = (P.fly ? 1.12 : 1.42) * LP.seatK, la = Math.min(1, sp * T.lookAhead / (Math.hypot(P.vx, P.vz) * T.lookAhead + 1e-3)) * T.lookAhead;
  const tx = P.x + P.vx * la, ty0 = P.y + eye + FX.hover + MED.w * (T.medHover - SIT.seat) * .8, tz = P.z + P.vz * la;
  if (!C.init || Math.hypot(P.x - C.px, P.z - C.pz) > 9) { C.init = true; C.fx = tx; C.fy = ty0; C.fz = tz; C.dist = cam.dist; C.sx = 0; }
  else {
    C.fx = damp(C.fx, tx, T.lagXZ, cdt); C.fz = damp(C.fz, tz, T.lagXZ, cdt);
    C.fy = damp(C.fy, ty0, P.air ? T.lagYAir : T.lagY, cdt);
    const ex = C.fx - tx, ez = C.fz - tz, el = Math.hypot(ex, ez);
    if (el > T.lagMax) { C.fx = tx + ex / el * T.lagMax; C.fz = tz + ez / el * T.lagMax; }
    if (Math.abs(C.fy - ty0) > 2.2) C.fy = ty0 + Math.sign(C.fy - ty0) * 2.2;
  }
  C.px = P.x; C.pz = P.z;
  // ---- basis ----
  const cp = Math.cos(cam.pitch), dx = Math.sin(cam.yaw) * cp, dy = Math.sin(cam.pitch), dz = Math.cos(cam.yaw) * cp;
  const rx = -Math.cos(cam.yaw), rz = Math.sin(cam.yaw);
  // ---- distance: user zoom × speed pull-back, lock framing ----
  const flyK = P.fly ? clamp((Math.hypot(P.vx, P.vz) - 4) / (MOVE.flyRun - 4), 0, 1) : 0, sprK = !P.fly && !P.air ? clamp((sp - MOVE.walk * 1.25) / Math.max(.5, MOVE.run - MOVE.walk * 1.25), 0, 1) : LOCO.sprint;
  LOCO.sprint = damp(LOCO.sprint, sprK, 4, cdt);
  let want = cam.dist * (1 + T.flyPull * flyK + T.sprintPull * LOCO.sprint);
  if (C.lockD > .1) want = Math.max(want, C.lockD);
  // ---- composition: parallel shift (view direction stays camDir()) ----
  const zs = XX.smooth(1.6, 4.5, want), lockW = clamp(C.lockD / 3, 0, 1);
  const sx = T.shoulder * (+SET.shoulder || 0) * zs * clamp(want / 6, .6, 1.7) * (1 - lockW * .8) * (1 - MED.w * .7) + C.lockX;
  const sy = T.lift * zs * clamp(want / 6, .6, 2) + C.lockY;
  C.sx = damp(C.sx, sx, 5, cdt); C.sy = damp(C.sy, sy, 5, cdt);
  let lx = C.fx + rx * C.sx, ly = C.fy + C.sy, lz = C.fz + rz * C.sx;
  // the shifted look point must not sit inside a wall / below ground either
  gatherNear(C.fx, C.fy, C.fz, want + 2);
  if (camBlocked(lx, ly, lz)) { lx = C.fx; lz = C.fz; ly = Math.max(C.fy, hAt(lx, lz) + .3); }
  // ---- collision: march from the look point towards the wanted position ----
  let free = want;
  const n = clamp(Math.ceil(want / .45), 6, 28);
  for (let i = 1; i <= n; i++) {
    const t = want * i / n; if (t < .55) continue;
    if (camBlocked(lx - dx * t, ly - dy * t, lz - dz * t)) { free = Math.max(.9, want * (i - 1) / n - T.colMargin); break; }
  }
  C.blocked = free < want - .01;
  C.dist = free < C.dist ? damp(C.dist, free, T.colIn, cdt) : damp(C.dist, free, T.colOut, cdt);
  if (C.blocked && C.dist > free + .6) C.dist = free + .6;
  const pos = cam.pos;
  pos[0] = lx - dx * C.dist; pos[1] = ly - dy * C.dist; pos[2] = lz - dz * C.dist;
  const minY = Math.max(hAt(pos[0], pos[2]) + .35, waterH(pos[0], pos[2]) + .3);
  if (pos[1] < minY) pos[1] = minY;
  // ---- shake (engine HIT.shake + own trauma) ----
  C.trauma = Math.max(0, C.trauma - cdt * 2.2);
  const k = (HIT.shake + C.trauma * C.trauma * .5) * T.shake * (+SET.camShake || 0);
  if (k > .002) {
    const t = time * 58, ax = Math.sin(t) * k * .2, ay = Math.sin(t * 1.31 + 1) * k * .17, az = Math.cos(t * .93) * k * .2;
    pos[0] += ax; pos[1] += ay; pos[2] += az; lx += ax * .55; ly += ay * .55 + Math.sin(t * .77) * k * .05; lz += az * .55;
  }
  C.look[0] = lx; C.look[1] = ly; C.look[2] = lz;
  // ---- FOV ----
  C.fovKick = Math.max(0, C.fovKick - cdt * 14);
  C.fov = damp(C.fov, T.fov + T.fovFly * flyK + T.fovSprint * LOCO.sprint + C.fovKick, T.fovK, cdt);
}
// [XX hero] stage camera for the character creator (docs/modules/charcreate.md §2.2): own focus / yaw / pitch / dist / FOV,
// no 2.5 m min clamp, the normal camera collision; eased (~0.35 s). sx / sy: where the focus sits on screen (NDC offset).
// It never writes S.cam.yaw / pitch / dist, so the orbit state is unchanged when the stage hands back.
const STAGE = { on: false, init: false, t: { fx: 0, fy: 0, fz: 0, yaw: 0, pitch: 0, dist: 3, fov: 34, sx: 0, sy: 0 }, c: { fx: 0, fy: 0, fz: 0, yaw: 0, pitch: 0, dist: 3, fov: 34, sx: 0, sy: 0 } };
function stageSet(o) {
  if (!o) { if (STAGE.on) { STAGE.on = false; STAGE.init = false; CAMS.init = false; CAMS.fov = T.fov; } return false; }
  const t = STAGE.t, f = o.focus;
  if (f && isFinite(f[0]) && isFinite(f[1]) && isFinite(f[2])) { t.fx = f[0]; t.fy = f[1] + (+o.lift || 0); t.fz = f[2]; }
  for (const k of ['yaw', 'pitch', 'dist', 'fov', 'sx', 'sy']) if (o[k] != null && isFinite(o[k])) t[k] = +o[k];
  t.dist = clamp(t.dist, .3, 30); t.fov = clamp(t.fov, 10, 80); t.pitch = clamp(t.pitch, -1.2, 1.2);
  if (!STAGE.on || o.snap) { Object.assign(STAGE.c, t); }
  STAGE.on = true; return true;
}
function stageTick(cdt) {
  const t = STAGE.t, c = STAGE.c, C = CAMS, k = 1 - Math.exp(-cdt * 9);
  for (const key of ['fx', 'fy', 'fz', 'pitch', 'dist', 'fov', 'sx', 'sy']) c[key] += (t[key] - c[key]) * k;
  c.yaw += angDiff(t.yaw, c.yaw) * k;
  const cp = Math.cos(c.pitch), dx = Math.sin(c.yaw) * cp, dy = Math.sin(c.pitch), dz = Math.cos(c.yaw) * cp;
  const rx = -Math.cos(c.yaw), rz = Math.sin(c.yaw);
  const asp = (canvas.clientWidth || canvas.width || 16) / Math.max(1, canvas.clientHeight || canvas.height || 9), th = Math.tan(c.fov * PI / 360);
  // shift the look point so that the focus appears at NDC (sx, sy): look = focus - right*sx*th*asp*d - up*sy*th*d
  const ox = -c.sx * th * asp * c.dist, oy = -c.sy * th * c.dist;
  let lx = c.fx + rx * ox, ly = c.fy + oy, lz = c.fz + rz * ox;
  gatherNear(c.fx, c.fy, c.fz, c.dist + 2);
  let free = c.dist; const n = clamp(Math.ceil(c.dist / .2), 4, 28);
  // the collision ray starts at the focus (not the shifted look point, which a large sy can push below the ground:
  // review F3, the portrait 全身 camera ended in the grass / under the terrain) and ends at the unblocked camera spot
  const ex = lx - dx * c.dist - c.fx, ey = ly - dy * c.dist - c.fy, ez = lz - dz * c.dist - c.fz;
  for (let i = 1; i <= n; i++) { const u = i / n; if (c.dist * u < .45) continue; if (camBlocked(c.fx + ex * u, c.fy + ey * u, c.fz + ez * u)) { free = Math.max(.4, c.dist * (i - 1) / n - .1); break; } }
  const pos = cam.pos;
  pos[0] = lx - dx * free; pos[1] = ly - dy * free; pos[2] = lz - dz * free;
  const minY = Math.max(hAt(pos[0], pos[2]) + .2, waterH(pos[0], pos[2]) + .2); if (pos[1] < minY) pos[1] = minY;
  C.look[0] = lx; C.look[1] = ly; C.look[2] = lz; C.fov = c.fov; C.init = true; C.blocked = free < c.dist - .01;
}
// The engine builds its view with M4.lookAt(S.cam.pos, playerEye) and M4.persp(58°): substitute our look point / FOV there
// (the same two calls are used by the target-reticle projection, so everything stays consistent).
{
  const _lookAt = M4.lookAt, _persp = M4.persp, F0 = 58 * PI / 180;
  M4.lookAt = function (eye, tgt, up) { return _lookAt(eye, (CAMS.on && CAMS.init && eye === cam.pos) ? CAMS.look : tgt, up); };
  M4.persp = function (fov, asp, n, f) { if (CAMS.on && CAMS.init && n === .08 && f === 5000 && Math.abs(fov - F0) < 1e-6) fov = CAMS.fov * PI / 180; return _persp(fov, asp, n, f); };
}
// ---- pointer lock (optional mouse-look) ----
function setPointerLock(on) {
  SET.pointerLock = !!on; saveSettings();
  if (!on && document.pointerLockElement === canvas) safeCall('exitLock', () => document.exitPointerLock());
  return SET.pointerLock;
}
function wantLock() {
  if (!SET.pointerLock || XX.state !== 'play' || document.pointerLockElement === canvas || !canvas.requestPointerLock) return;
  try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* not allowed without a gesture */ }
}
canvas.addEventListener('pointerdown', XX.safe(e => { if (e.pointerType === 'mouse') wantLock(); }, 'player.lockDown'));
document.addEventListener('mousemove', XX.safe(e => {
  if (document.pointerLockElement !== canvas || XX.state !== 'play') return;
  const s = +SET.sens || 1;
  cam.yaw -= (e.movementX || 0) * .0026 * s;
  cam.pitch = clamp(cam.pitch - (e.movementY || 0) * .0022 * s * (SET.invertY ? -1 : 1), -1.35, .45);
}, 'player.mouseLook'));
XX.on('state', s => { if (s !== 'play' && document.pointerLockElement === canvas) safeCall('exitLock', () => document.exitPointerLock()); });
XX.bind('mouseLook', () => { const on = setPointerLock(!SET.pointerLock); XX.ui.toast(on ? '滑鼠視角：已鎖定（點擊畫面生效，Esc 釋放）' : '滑鼠視角：拖曳模式'); if (on) wantLock(); });
function saveSettings() { safeCall('saveSettings', () => XX.save.set('playerSettings', Object.assign({}, SET))); }
function setSetting(k, v) { if (!(k in SET)) return false; if (k === 'pointerLock') setPointerLock(v); else { SET[k] = v; saveSettings(); } return true; }

// =====================================================================================================
// 7. character look — lilac / pink palette through the engine's five-element costume overlay, model lean / hover
// =====================================================================================================
const LOOK = { mats: null, e: -1, ew: -1, tc: -1, tw: -1, on: true, swIdle: .56 };
// [visual] silk robe: the engine's chrFS kind 3 (scene-lit, clamped albedo, faint rim) is used for the hanfu parts and ribbons
const SILK = window.XX_silk = { on: true, G: [1, .66, .94], rim: .16 };
function ensurePalette() {
  if (LOOK.e >= 0) return;
  // a sixth "element" for the costume overlay: palette by texture luminance (A dark → B mid → C light), G glow, P/L particle colours
  EL_LIST.push({ id: 'ling', n: '靈', ic: '✿', A: [.30, .20, .42], B: [.80, .60, .93], C: [1, .955, .985], G: [1, .62, .92], P: [.86, .62, 1], L: [1, .84, .96], d: '雲夢靈華' });
  LOOK.e = EL_LIST.length - 1;
  // the sword gets its own steel ramp (opaque blade, faint lilac edge) but keeps the lilac particle / trail colours
  EL_LIST.push({ id: 'lingjian', n: '靈劍', ic: '✿', A: [.17, .18, .26], B: [.50, .54, .66], C: [.86, .89, .97], G: [.78, .62, 1], P: [.86, .62, 1], L: [1, .84, .96], d: '雲夢靈劍' });
  LOOK.ew = EL_LIST.length - 1;
  EL_T.push({ n: '雲夢・羽衣', s: '夢', rc: .80, cg: 0, sg: .1, rim: .12, sw: 1, tr: 1.25, aura: 0 }); LOOK.tc = EL_T.length - 1;   // clothes (body parts outside the hanfu): recolour, very soft rim
  EL_T.push({ n: '雲夢・靈劍', s: '夢', rc: .92, cg: 0, sg: .015, rim: .16, sw: LOOK.swIdle, tr: 1.3, aura: 0 }); LOOK.tw = EL_T.length - 1;    // sword: slender steel jian, faint edge glow, lilac trail
}
function applyLook() {
  if (!LOOK.on || !CH.ok || !CH.mats || !CH.mats.length) return false;
  ensurePalette();
  EL.c = { e: LOOK.e, t: LOOK.tc }; EL.w = { e: LOOK.ew, t: LOOK.tw }; EL.link = false; EL.aura = false; EL.swAuto = true; EL.glow = 1;
  for (const m of CH.mats) {
    const n = m.name || '';
    if (/hair/i.test(n)) { m._ek = 0; if (!m._xp) { m._xp = 1; m.diffuse = new Float32Array([.9, .84, 1, m.diffuse[3] == null ? 1 : m.diffuse[3]]); } }
    else if (/head|face/i.test(n)) { m._ek = 0; }
    else if (/sword|weapon|blade/i.test(n)) { m._ek = 2; if (m.edgeColor && !m._xp) { m._xp = 1; m.edgeColor = new Float32Array([.13, .12, .20, 1]); } }
    else if (/^Hanfu_/i.test(n)) {            // silk parts: lit by the scene; open double-sided cards (sleeves, gauze) leave the outline pass
      m._ek = 3; m._lin = /InnerSkirt|OuterGauze/i.test(n) ? 1 : 0; if (!m._xp) { m._xp = 1; m.edgeColor = new Float32Array([.42, .30, .52, 1]); if (/Sleeve|Gauze/i.test(n)) m.edge = false; }
    }
    else { m._ek = 1; if (m.edgeColor && !m._xp) { m._xp = 1; m.edgeColor = new Float32Array([.36, .24, .46, 1]); } }
  }
  LOOK.mats = CH.mats;
  if (LP.touched) lpApply();
  return true;
}
// [XX hero] appearance overrides from 53 (DNA costume / blade palettes, outline tint, hair tint, body-height seat scale).
// Every field null = the values above (captured on first use), so the default look is untouched.
const LP = { touched: false, pal: null, swPal: null, edge: null, hairTint: null, swIdle: null, silkG: null, seatK: 1, orig: null };
const LP_KEYS = ['A', 'B', 'C', 'G', 'P', 'L'];
function lpOrig() {
  if (LP.orig) return LP.orig;
  ensurePalette();
  const cp = e => { const o = {}; for (const k of LP_KEYS) o[k] = EL_LIST[e][k].slice(); return o; };
  LP.orig = { pal: cp(LOOK.e), swPal: cp(LOOK.ew), swIdle: LOOK.swIdle, silkG: SILK.G.slice(), seat: SIT.seat, hover: T.medHover };
  return LP.orig;
}
function lpApply() {
  const O = lpOrig();
  const setPal = (e, p, d) => { const E = EL_LIST[e]; for (const k of LP_KEYS) { const v = (p && p[k]) || d[k]; E[k][0] = v[0]; E[k][1] = v[1]; E[k][2] = v[2]; } };
  setPal(LOOK.e, LP.pal, O.pal); setPal(LOOK.ew, LP.swPal, O.swPal);
  LOOK.swIdle = LP.swIdle != null ? LP.swIdle : O.swIdle;
  const sg = LP.silkG || O.silkG; SILK.G[0] = sg[0]; SILK.G[1] = sg[1]; SILK.G[2] = sg[2];
  SIT.seat = O.seat * LP.seatK;     // the folded legs scale with the body; T.medHover (float height) stays: seat height unchanged
  if (typeof CH === 'undefined' || !CH.mats) return;
  for (const m of CH.mats) {
    const n = m.name || '';
    if (m._xp && /hair/i.test(n) && m.diffuse) { const h = LP.hairTint || [.9, .84, 1]; m.diffuse[0] = h[0]; m.diffuse[1] = h[1]; m.diffuse[2] = h[2]; }
    else if (m._xp && m.edgeColor && (m._ek === 1 || m._ek === 3)) {
      if (!m._xe) m._xe = Array.from(m.edgeColor.slice(0, 3));
      const c = LP.edge || m._xe; m.edgeColor[0] = c[0]; m.edgeColor[1] = c[1]; m.edgeColor[2] = c[2];
    }
  }
}
function lookParams(o) {
  if (!o || typeof o !== 'object') return LP;
  lpOrig();
  for (const k of ['pal', 'swPal', 'edge', 'hairTint', 'swIdle', 'silkG']) if (k in o) LP[k] = o[k] == null ? null : o[k];
  if ('seatK' in o) LP.seatK = o.seatK > 0 ? +o.seatK : 1;
  LP.touched = true; lpApply();
  return LP;
}
function lookTick() {
  if (typeof CH === 'undefined' || !CH.ok) return;
  if (LOOK.mats !== CH.mats || (LOOK.on && (EL.c.e !== LOOK.e || EL.w.e !== LOOK.ew))) applyLook();
  // sword size: slender on the hip / back, full length as the flight board, hidden under water
  if (LOOK.on && LOOK.tw >= 0) {
    const g = CH.md && CH.md.gc, wf = g && g.sh ? (g.sh.wf || 0) : 0;
    const want = P.swim ? .03 : LOOK.swIdle + (1.0 - LOOK.swIdle) * wf * wf * (3 - 2 * wf), T2 = EL_T[LOOK.tw];
    T2.sw += (want - T2.sw) * .25;
  }
}
XX.on('charReady', () => { safeCall('applyLook', applyLook); });

// model matrix: bank in flight, lean into turns, hover (casts, meditation)
{
  const _cmm = chModelMatrix;
  chModelMatrix = function () {
    const M = _cmm();
    try {
      const yOff = FX.hover + MED.w * (T.medHover - SIT.seat + Math.sin(time * 1.6) * .03);
      if (yOff) M[13] += yOff;
      const r = FX.roll;
      if (Math.abs(r) > .004) {
        const ax = Math.sin(P.yaw), az = Math.cos(P.yaw), c = Math.cos(r), s = Math.sin(r), k = 1 - c;
        const px = P.x, py = P.y + (P.fly ? .25 : .9), pz = P.z;
        for (let i = 0; i < 16; i += 4) {
          let x = M[i], y = M[i + 1], z = M[i + 2];
          if (i === 12) { x -= px; y -= py; z -= pz; }
          const d = ax * x + az * z;
          const nx = x * c + (-az * y) * s + ax * d * k, ny = y * c + (az * x - ax * z) * s, nz = z * c + (ax * y) * s + az * d * k;
          if (i === 12) { M[i] = nx + px; M[i + 1] = ny + py; M[i + 2] = nz + pz; } else { M[i] = nx; M[i + 1] = ny; M[i + 2] = nz; }
        }
      }
    } catch (e) { XX.logErr('player.model', e); }
    return M;
  };
}
// seated pose for meditation (lotus position). No sit clip exists, so the pose is built procedurally on top of the
// clip player: blend the body to the bind pose, then aim thighs / shins / arms at model-space directions
// (+x = her left, +y up, +z forward), put the feet (free IK targets) at the shin ends and the sword on her back.
const SIT = {
  md: null, I: null, seat: .5,                       // seat: height (m) of the folded legs' underside in the standing model
  thigh: [.80, -.20, .56], shinL: [-.93, -.10, .10], shinR: [.93, -.24, -.04],
  uarm: [.30, -.93, .10], farm: [.42, -.60, .68], hand: [.35, -.72, .6], bow: .09,
  // [XX hero STEP 4] palms on the knees (v21 「坐姿手部」): palm-centre target = knee + palm × shin length (x mirrored per
  // side, +x = outwards), elbow pole (x mirrored), ik: off → the pre-STEP-4 forearm / hand aim only
  // slide: max fraction knee → hip the rest point may move up the thigh; reach: usable fraction of the arm length
  // ik ships OFF (QA review B-F2: with the IK both hands vanish inside the wide sleeves from every angle; the pre-STEP-4
  // pose shows them). The IK code stays for a later tuning pass: XX.playerFx.poses.SIT.ik = true switches it on.
  ik: false, palm: [0, .30, 0], pole: [.85, -.35, -.40], slide: .6, reach: .97, tgt: [[0, 0, 0], [0, 0, 0]], slideF: [0, 0]
};
const qT1 = [0, 0, 0, 1], qT2 = [0, 0, 0, 1], qT3 = [0, 0, 0, 1], qT4 = [0, 0, 0, 1], qT5 = [0, 0, 0, 1], vT1 = [0, 0, 0], vT2 = [0, 0, 0], vT3 = [0, 0, 0];
// [XX hero STEP 4] Math.hypot boxes its result (≈ 48 B per call in V8); the pose code runs every frame, so plain sqrt
const hyp3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z), hyp4 = (x, y, z, w) => Math.sqrt(x * x + y * y + z * z + w * w);
function qMul(a, b, o) {
  const x = a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], y = a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0];
  const z = a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], w = a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2];
  o[0] = x; o[1] = y; o[2] = z; o[3] = w; return o;
}
function qRot(q, v, o) {   // rotate v by unit quaternion q
  const x = v[0], y = v[1], z = v[2], qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[0] = x + qw * tx + qy * tz - qz * ty; o[1] = y + qw * ty + qz * tx - qx * tz; o[2] = z + qw * tz + qx * ty - qy * tx; return o;
}
function qOfMat(m, o) {    // rotation of a (scaled) column-major 4x4
  const sx = hyp3(m[0], m[1], m[2]) || 1, sy = hyp3(m[4], m[5], m[6]) || 1, sz = hyp3(m[8], m[9], m[10]) || 1;
  const a = m[0] / sx, b = m[1] / sx, c = m[2] / sx, d = m[4] / sy, e = m[5] / sy, f = m[6] / sy, g = m[8] / sz, h = m[9] / sz, i = m[10] / sz, tr = a + e + i;
  let x, y, z, w;
  if (tr > 0) { const S2 = Math.sqrt(tr + 1) * 2; w = .25 * S2; x = (f - h) / S2; y = (g - c) / S2; z = (b - d) / S2; }
  else if (a > e && a > i) { const S2 = Math.sqrt(1 + a - e - i) * 2; w = (f - h) / S2; x = .25 * S2; y = (d + b) / S2; z = (g + c) / S2; }
  else if (e > i) { const S2 = Math.sqrt(1 + e - a - i) * 2; w = (g - c) / S2; x = (d + b) / S2; y = .25 * S2; z = (h + f) / S2; }
  else { const S2 = Math.sqrt(1 + i - a - e) * 2; w = (b - d) / S2; x = (g + c) / S2; y = (h + f) / S2; z = .25 * S2; }
  const l = hyp4(x, y, z, w) || 1; o[0] = x / l; o[1] = y / l; o[2] = z / l; o[3] = w / l; return o;
}
function qFromTo(ax, ay, az, bx, by, bz, o) {   // shortest rotation a -> b (any lengths)
  const la = hyp3(ax, ay, az) || 1, lb = hyp3(bx, by, bz) || 1; ax /= la; ay /= la; az /= la; bx /= lb; by /= lb; bz /= lb;
  const d = ax * bx + ay * by + az * bz;
  if (d < -.9999) { o[0] = 1; o[1] = 0; o[2] = 0; o[3] = 0; if (Math.abs(ax) > .9) { o[0] = 0; o[1] = 1; } return o; }
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, w = 1 + d, l = hyp4(x, y, z, w) || 1;
  o[0] = x / l; o[1] = y / l; o[2] = z / l; o[3] = w / l; return o;
}
function qNlerp(R, q, w) {
  const sgn = (R[0] * q[0] + R[1] * q[1] + R[2] * q[2] + R[3] * q[3]) < 0 ? -1 : 1;
  const a = R[0] + (q[0] * sgn - R[0]) * w, b = R[1] + (q[1] * sgn - R[1]) * w, c = R[2] + (q[2] * sgn - R[2]) * w, e = R[3] + (q[3] * sgn - R[3]) * w, l = hyp4(a, b, c, e) || 1;
  R[0] = a / l; R[1] = b / l; R[2] = c / l; R[3] = e / l;
}
// apply the model-space rotation D to node i (local R' = Pw^-1 · D · Pw · R), blended by w
function worldRot(g, W, i, D, w) {
  const R = g.R[i]; if (i < 0 || !R) return;
  const p = g.par[i];
  if (p >= 0 && W[p]) { qOfMat(W[p], qT2); qMul(D, qMul(qT2, R, qT3), qT3); qT2[0] = -qT2[0]; qT2[1] = -qT2[1]; qT2[2] = -qT2[2]; qMul(qT2, qT3, qT3); }
  else qMul(D, R, qT3);
  qNlerp(R, qT3, w);
}
// hang: optional bone-local "drape" direction (what pointed down in the bind pose, e.g. the wide sleeve): after the aim the
// bone is twisted about its own axis so that this side hangs down again.
function aimNode(g, W, i, cx, cy, cz, want, sx, w, hang) {
  if (i < 0 || !(hyp3(cx, cy, cz) > 1e-5)) return;
  const D = qFromTo(cx, cy, cz, want[0] * sx, want[1], want[2], qT1);
  if (hang) {
    let ax = want[0] * sx, ay = want[1], az = want[2]; const al = hyp3(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
    qRot(D, qRot(qOfMat(W[i], qT5), hang, vT3), vT3);                       // where the drape side points after the aim
    let d = vT3[0] * ax + vT3[1] * ay + vT3[2] * az; const hx = vT3[0] - ax * d, hy = vT3[1] - ay * d, hz = vT3[2] - az * d;
    d = -ay; const gx = -ax * d, gy = -1 - ay * d, gz = -az * d;             // straight down, projected off the bone axis
    if (hyp3(hx, hy, hz) > .05 && hyp3(gx, gy, gz) > .15) { qFromTo(hx, hy, hz, gx, gy, gz, qT5); qMul(qT5, D, D); }
  }
  worldRot(g, W, i, D, w);
}
function sitIdx(md) {
  if (SIT.md === md) return SIT.I;
  SIT.md = md; SIT.I = null;
  const g = md && md.gc, N = md && md.gcx && md.gcx.J && md.gcx.J.nodes; if (!g || !N || !g.par || !g.rest) return null;
  const f = re => N.findIndex(n => re.test(n.name || ''));
  const side = s => ({
    th: f(new RegExp('^ThighBone\\.' + s)), sh: f(new RegExp('^ShinBone\\.' + s)), ik: f(new RegExp('^IkFootTarget\\.' + s)), ft: f(new RegExp('^footBone\\.' + s)), toe: f(new RegExp('^toeBone\\.' + s)),
    ua: f(new RegExp('^upperArmBone\\.' + s)), fa: f(new RegExp('^lowerArmBone\\.' + s)), hd: f(new RegExp('^handBone\\.' + s)), fg: f(new RegExp('^upperFingersBone\\.' + s)),
    len: .36, ax: [0, -1, 0], hang: [0, -1, 0]
  });
  const I = { L: side('L'), R: side('R'), head: f(/^headBone/), ub: f(/^UpperBodyBone/), body: [] };
  for (const s of [I.L, I.R]) if (s.th < 0 || s.sh < 0 || s.ik < 0 || s.ft < 0 || g.par[s.ik] < 0) return null;
  const re = /^(Root|CenterBody|hipBone|ThighBone|ShinBone|lowerBody|UpperBody|shoulderBone|upperArm|lowerArm|handBone|upperPointy|LowerPointy|upperFingers|lowerFingers|upperThumb|lowerThumb|neckBone|headBone|kneePole|IkFootTarget|footBone|toeBone)/;
  N.forEach((n, i) => { const r = g.rest[i]; if (re.test(n.name || '') && r && !r.m && r.r && r.t && g.R[i] && g.T[i]) I.body.push(i); });
  // shin axis / length from the bind pose (the ankle is the foot bone there)
  const W = gcWorld(g, true);
  for (const s of [I.L, I.R]) {
    const k = W[s.sh], a = W[s.ft], dx = a[12] - k[12], dy = a[13] - k[13], dz = a[14] - k[14], l = hyp3(dx, dy, dz);
    if (!(l > .05)) return null;
    s.len = l; qOfMat(k, qT1); qT1[0] = -qT1[0]; qT1[1] = -qT1[1]; qT1[2] = -qT1[2]; vT1[0] = dx / l; vT1[1] = dy / l; vT1[2] = dz / l; qRot(qT1, vT1, s.ax);
    if (s.fa >= 0) { qOfMat(W[s.fa], qT1); qT1[0] = -qT1[0]; qT1[1] = -qT1[1]; qT1[2] = -qT1[2]; vT1[0] = 0; vT1[1] = -1; vT1[2] = 0; qRot(qT1, vT1, s.hang); }
  }
  return SIT.I = I;
}
function sitPose(g, w) {
  const I = sitIdx(CH.md); if (!I) return;
  // 1. towards the (symmetric, upright) bind pose
  for (let n = 0; n < I.body.length; n++) {
    const i = I.body[n], r = g.rest[i], Tn = g.T[i];
    qNlerp(g.R[i], r.r, w); Tn[0] += (r.t[0] - Tn[0]) * w; Tn[1] += (r.t[1] - Tn[1]) * w; Tn[2] += (r.t[2] - Tn[2]) * w;
  }
  let W = gcWorld(g, false);
  // 2. thighs out, upper arms down, a slight bow + breathing
  for (let k = 0; k < 2; k++) {
    const s = k ? I.R : I.L, sx = k ? -1 : 1;
    let a = W[s.th], b = W[s.sh]; aimNode(g, W, s.th, b[12] - a[12], b[13] - a[13], b[14] - a[14], SIT.thigh, sx, w);
    if (s.ua >= 0 && s.fa >= 0) { a = W[s.ua]; b = W[s.fa]; aimNode(g, W, s.ua, b[12] - a[12], b[13] - a[13], b[14] - a[14], SIT.uarm, sx, w); }
  }
  const br = Math.sin(time * 1.25) * .012;
  if (I.ub >= 0) { qT4[0] = Math.sin(br); qT4[1] = 0; qT4[2] = 0; qT4[3] = Math.cos(br); worldRot(g, W, I.ub, qT4, w); }
  if (I.head >= 0) { const hb = SIT.bow * .5; qT4[0] = Math.sin(hb); qT4[1] = 0; qT4[2] = 0; qT4[3] = Math.cos(hb); worldRot(g, W, I.head, qT4, w); }
  W = gcWorld(g, false);
  // 3. shins folded in, forearms resting towards the knees
  for (let k = 0; k < 2; k++) {
    const s = k ? I.R : I.L, sx = k ? -1 : 1;
    qRot(qOfMat(W[s.sh], qT4), s.ax, vT2); aimNode(g, W, s.sh, vT2[0], vT2[1], vT2[2], k ? SIT.shinR : SIT.shinL, 1, w);
    if (s.fa >= 0 && s.hd >= 0) { const a = W[s.fa], b = W[s.hd]; aimNode(g, W, s.fa, b[12] - a[12], b[13] - a[13], b[14] - a[14], SIT.farm, sx, w, s.hang); }
  }
  W = gcWorld(g, false);
  // 4. feet at the shin ends (the feet are free IK targets under the root), toes relaxed, hands on the knees
  for (let k = 0; k < 2; k++) {
    const s = k ? I.R : I.L, sx = k ? -1 : 1, kn = W[s.sh];
    qRot(qOfMat(kn, qT4), s.ax, vT2);
    const fx = kn[12] + vT2[0] * s.len, fy = kn[13] + vT2[1] * s.len, fz = kn[14] + vT2[2] * s.len;
    const inv = mInvTo(W[g.par[s.ik]], SH.inv), Tn = g.T[s.ik];
    Tn[0] = inv[0] * fx + inv[4] * fy + inv[8] * fz + inv[12]; Tn[1] = inv[1] * fx + inv[5] * fy + inv[9] * fz + inv[13]; Tn[2] = inv[2] * fx + inv[6] * fy + inv[10] * fz + inv[14];
    if (s.toe >= 0) { const a = W[s.ft], b = W[s.toe]; vT1[0] = vT2[0] * .7; vT1[1] = vT2[1] * .7 - .45; vT1[2] = vT2[2] * .7 + .35; aimNode(g, W, s.ft, b[12] - a[12], b[13] - a[13], b[14] - a[14], vT1, 1, w); }
    if (s.hd >= 0 && s.fg >= 0) { const a = W[s.hd], b = W[s.fg]; aimNode(g, W, s.hd, b[12] - a[12], b[13] - a[13], b[14] - a[14], SIT.hand, sx, w); }
  }
  // 5. [XX hero STEP 4] v21 sitting hands: two-bone arm IK puts each palm on its knee, then the full hand orientation
  //    (incl. roll) is locked, so the right hand no longer keeps the sword-grip twist
  if (SIT.ik) sitHands(g, I, w);
  if (g.sh) g.sh.w = Math.max(g.sh.w || 0, w);      // sword rests on her back
}
// ---- [XX hero STEP 4] sitting hands (docs/modules/charcreate.md §4; ports C:2295 orientSitHand + C:1480 ikArm onto 50's
// helpers). Allocation-free (module scratch); the ground clamp is relative to the feet (P.y), not to world y = 0.
const SH = { inv: new Float32Array(16), m: new Float32Array(16), q: [0, 0, 0, 1], qa: [0, 0, 0, 1], qb: [0, 0, 0, 1], x: [0, 0, 0], y: [0, 0, 0], z: [0, 0, 0], v: [0, 0, 0], a: [0, 0, 0], b: [0, 0, 0], p: [0, 0, 0], pole: [0, 0, 0] };
function mInvTo(m, o) {      // mInv into a scratch matrix (same arithmetic)
  const a = m, b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
  const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
  let d = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!d) { o.fill(0); o[0] = o[5] = o[10] = o[15] = 1; return o; }
  d = 1 / d;
  o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
  o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
  o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
  o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
  return o;
}
function nrm3(v) { const l = hyp3(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l; return v; }
function crs3(a, b, o) { const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]; o[0] = x; o[1] = y; o[2] = z; return o; }
// v21 orientSitHand: palm on the knee — fingers drape forward-down-outward (+Y), back of the hand faces up (+Z)
function sitHandQ(isRight, F, o) {
  const sx = isRight ? -1 : 1, X = SH.x, Y = SH.y, Z = SH.z, M = SH.m;
  Y[0] = sx * .30; Y[1] = -.72; Y[2] = F * .62; nrm3(Y);
  Z[0] = sx * .22; Z[1] = .96; Z[2] = F * .12;
  nrm3(crs3(Y, Z, X)); nrm3(crs3(X, Y, Z));
  M[0] = X[0]; M[1] = X[1]; M[2] = X[2]; M[4] = Y[0]; M[5] = Y[1]; M[6] = Y[2]; M[8] = Z[0]; M[9] = Z[1]; M[10] = Z[2];
  return qOfMat(M, o);
}
// set node i's model-space rotation to Q (local = Pw⁻¹ · Q), blended by w
function setWorldQ(g, W, i, Q, w) {
  const R = g.R[i]; if (i < 0 || !R) return;
  const p = g.par[i], L = SH.qb;
  if (p >= 0 && W[p]) { qOfMat(W[p], SH.qa); SH.qa[0] = -SH.qa[0]; SH.qa[1] = -SH.qa[1]; SH.qa[2] = -SH.qa[2]; qMul(SH.qa, Q, L); }
  else { L[0] = Q[0]; L[1] = Q[1]; L[2] = Q[2]; L[3] = Q[3]; }
  qNlerp(R, L, w);
}
// analytic two-bone IK (shoulder → elbow → wrist) onto t, elbow towards pole (v21 ikArm, allocation-free)
function ikArm(g, s, tx, ty, tz, pole, w) {
  let W = gcWorld(g, false);
  const S0 = W[s.ua], E0 = W[s.fa], H0 = W[s.hd], sx = S0[12], sy = S0[13], sz = S0[14];
  const l1 = hyp3(E0[12] - sx, E0[13] - sy, E0[14] - sz), l2 = hyp3(H0[12] - E0[12], H0[13] - E0[13], H0[14] - E0[14]);
  let dx = tx - sx, dy = ty - sy, dz = tz - sz; const dl = hyp3(dx, dy, dz) || 1e-4; dx /= dl; dy /= dl; dz /= dl;
  const d = clamp(dl, Math.abs(l1 - l2) + 1e-3, (l1 + l2) * .995), a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const pd = pole[0] * dx + pole[1] * dy + pole[2] * dz, P2 = SH.p;
  P2[0] = pole[0] - dx * pd; P2[1] = pole[1] - dy * pd; P2[2] = pole[2] - dz * pd;
  if (hyp3(P2[0], P2[1], P2[2]) > 1e-4) nrm3(P2); else { P2[0] = 0; P2[1] = -1; P2[2] = 0; }
  const A = SH.a; A[0] = dx * a + P2[0] * h; A[1] = dy * a + P2[1] * h; A[2] = dz * a + P2[2] * h;          // elbow - shoulder
  aimNode(g, W, s.ua, E0[12] - sx, E0[13] - sy, E0[14] - sz, A, 1, w);
  W = gcWorld(g, false);
  const E1 = W[s.fa], H1 = W[s.hd], B = SH.b;
  B[0] = sx + dx * d - E1[12]; B[1] = sy + dy * d - E1[13]; B[2] = sz + dz * d - E1[14];
  aimNode(g, W, s.fa, H1[12] - E1[12], H1[13] - E1[13], H1[14] - E1[14], B, 1, w, s.hang);
}
function sitHands(g, I, w) {
  const F = g.flip ? -1 : 1, k0 = CH.scale || 1;
  const floor = -(g.yOff || 0) - MED.w * (T.medHover - SIT.seat) / k0 + .035 / k0;     // feet level (P.y) + palm thickness
  for (let k = 0; k < 2; k++) {
    const s = k ? I.R : I.L, sx = k ? -1 : 1;
    if (s.ua < 0 || s.fa < 0 || s.hd < 0 || s.fg < 0) continue;
    let W = gcWorld(g, false);
    // wrist → palm-centre offset in the hand's own frame, re-expressed in the wanted orientation
    const Hd = W[s.hd], Fg = W[s.fg], V = SH.v;
    V[0] = (Fg[12] - Hd[12]) * .5; V[1] = (Fg[13] - Hd[13]) * .5; V[2] = (Fg[14] - Hd[14]) * .5;
    qOfMat(Hd, SH.qa); SH.qa[0] = -SH.qa[0]; SH.qa[1] = -SH.qa[1]; SH.qa[2] = -SH.qa[2]; qRot(SH.qa, V, V);
    sitHandQ(k === 1, F, SH.q); qRot(SH.q, V, V);
    // palm target: the top of the knee (shin origin), clamped above the ground
    // palm target: the top of the knee (shin origin); Claris's short arms cannot reach a lotus knee (wrist reach ≈ hip
    // height), so the rest point slides up the thigh towards the hip (≤ SIT.slide) just until the wrist is within reach
    const Kn = W[s.sh], Hp = W[s.th], Sh = W[s.ua], E0 = W[s.fa], t = SIT.tgt[k], L = s.len, pm = SIT.palm, pl = SH.pole;
    const reach = (hyp3(E0[12] - Sh[12], E0[13] - Sh[13], E0[14] - Sh[14]) + hyp3(Hd[12] - E0[12], Hd[13] - E0[13], Hd[14] - E0[14])) * SIT.reach;
    const ox = Kn[12] + sx * pm[0] * L - V[0] - Sh[12], oy = Kn[13] + pm[1] * L - V[1] - Sh[13], oz = Kn[14] + pm[2] * L - V[2] - Sh[14];
    const Dx = Hp[12] - Kn[12], Dy = Hp[13] - Kn[13], Dz = Hp[14] - Kn[14];
    const qa = Dx * Dx + Dy * Dy + Dz * Dz, qb = 2 * (Dx * ox + Dy * oy + Dz * oz), qc = ox * ox + oy * oy + oz * oz - reach * reach;
    let f = 0;
    if (qc > 0 && qa > 1e-8) { const disc = qb * qb - 4 * qa * qc; f = disc >= 0 ? (-qb - Math.sqrt(disc)) / (2 * qa) : SIT.slide; if (!(f >= 0) || f > SIT.slide) f = SIT.slide; }
    SIT.slideF[k] = f;
    t[0] = Kn[12] + Dx * f + sx * pm[0] * L; t[1] = Math.max(Kn[13] + Dy * f + pm[1] * L, floor); t[2] = Kn[14] + Dz * f + pm[2] * L;
    pl[0] = SIT.pole[0] * sx; pl[1] = SIT.pole[1]; pl[2] = SIT.pole[2];
    ikArm(g, s, t[0] - V[0], t[1] - V[1], t[2] - V[2], pl, w);
    W = gcWorld(g, false);
    setWorldQ(g, W, s.hd, SH.q, w);
  }
}
// The pose must be in place before the engine's hair physics runs (it solves the strands against the head's final
// orientation), so hook clHairSim (called by gcUpdate right after the clip is sampled); gcMats is the fallback when the
// hair physics is switched off.
// [visual] calm idle / flight stance: the clip's guard pose (forearm across the face) is blended to lowered arms with the
// wide sleeves hanging; purely a pose overlay on the upper / lower arm rotations.
// [XX hero STEP 4] uarm / farm: v21's relaxApply numbers (C:1185 RELAX; was [.20, -.97, .05] / [.15, -.94, .30]); ua / fa: scratch
const RELAX = { w: 0, fly: 0, ok: true, uarm: [.21, -.97, .05], farm: [.13, -.96, .21], uarmF: [.36, -.88, -.30], farmF: [.30, -.86, -.40], ua: [0, 0, 0], fa: [0, 0, 0] };
function relaxApply(g) {
  if (!(RELAX.w > .01) || RELAX.ok === false || !g || !g.R || !g.T || MED.w > .6) return;
  try {
    const I = sitIdx(CH.md); if (!I) return;
    const w = RELAX.w * RELAX.w * (3 - 2 * RELAX.w) * (1 - MED.w), f = RELAX.fly;
    const ua = RELAX.ua, fa = RELAX.fa;
    for (let i = 0; i < 3; i++) { ua[i] = RELAX.uarm[i] + (RELAX.uarmF[i] - RELAX.uarm[i]) * f; fa[i] = RELAX.farm[i] + (RELAX.farmF[i] - RELAX.farm[i]) * f; }
    let W = gcWorld(g, false);
    for (let k = 0; k < 2; k++) { const s = k ? I.R : I.L, sx = k ? -1 : 1; if (s.ua >= 0 && s.fa >= 0) { const a = W[s.ua], b = W[s.fa]; aimNode(g, W, s.ua, b[12] - a[12], b[13] - a[13], b[14] - a[14], ua, sx, w); } }
    W = gcWorld(g, false);
    for (let k = 0; k < 2; k++) { const s = k ? I.R : I.L, sx = k ? -1 : 1; if (s.fa >= 0 && s.hd >= 0) { const a = W[s.fa], b = W[s.hd]; aimNode(g, W, s.fa, b[12] - a[12], b[13] - a[13], b[14] - a[14], fa, sx, w, s.hang); } }
  } catch (e) { RELAX.ok = false; XX.logErr('player.relax', e); }
}
function relaxTick(dt) {
  let want = 0, fl = 0;
  try {
    const g = CH.ok && CH.md && CH.md.gc;
    if (g && g.cur && g.C) {
      const busy = P.atk > 0 || P.dodge > 0 || P.swim || (XX.player && XX.player.castLock > 0);
      if (g.cur.clip === g.C.idle && !P.air && !busy) want = 1;
    }
  } catch (e) { want = 0; }
  RELAX.w = damp(RELAX.w, want, want > RELAX.w ? 5 : 14, dt); RELAX.fly = damp(RELAX.fly, fl, 4, dt);
}
function sitApply(g) {
  relaxApply(g);
  if (!(MED.w > .01) || !g || !g.R || !g.T || SIT.ok === false) return;
  try { sitPose(g, MED.w * MED.w * (3 - 2 * MED.w)); }
  catch (e) { SIT.ok = false; XX.logErr('player.sit', e); }
}
if (typeof clHairSim === 'function') { const _hs = clHairSim; clHairSim = function (g, dt) { sitApply(g); SIT.done = true; return _hs(g, dt); }; }
{ const _gm = gcMats; gcMats = function (g) { if (!SIT.done) sitApply(g); SIT.done = false; return _gm(g); }; }

// =====================================================================================================
// 8. spirit FX — motes, lotus, light ribbons, speed lines (one dynamic buffer, one draw), dodge afterimages
// =====================================================================================================
const QMAX = 420, VSTR = 10;
const VB = new Float32Array(QMAX * 6 * VSTR); let vq = 0;
const G = { prog: null, vao: null, vb: null, ghost: null, bad: false, ghosts: [], gw: 0 };
const VW = { rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, dx: 0, dy: 0, dz: 1 };
function vtx(o, x, y, z, u, v, r, g, b, a, k) { VB[o] = x; VB[o + 1] = y; VB[o + 2] = z; VB[o + 3] = u; VB[o + 4] = v; VB[o + 5] = r; VB[o + 6] = g; VB[o + 7] = b; VB[o + 8] = a; VB[o + 9] = k; }
// quad a(u0,0) b(u1,0) c(u1,1) d(u0,1)
function quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, col, a, kind, u0, u1) {
  if (vq >= QMAX || !(a > .003)) return;
  const o = vq++ * 6 * VSTR, r = col[0], g = col[1], b = col[2];
  vtx(o, ax, ay, az, u0, 0, r, g, b, a, kind); vtx(o + 10, bx, by, bz, u1, 0, r, g, b, a, kind); vtx(o + 20, cx, cy, cz, u1, 1, r, g, b, a, kind);
  vtx(o + 30, ax, ay, az, u0, 0, r, g, b, a, kind); vtx(o + 40, cx, cy, cz, u1, 1, r, g, b, a, kind); vtx(o + 50, dx, dy, dz, u0, 1, r, g, b, a, kind);
}
function sprite(x, y, z, s, col, a, kind) {
  const V = VW, rx = V.rx * s, ry = V.ry * s, rz = V.rz * s, ux = V.ux * s, uy = V.uy * s, uz = V.uz * s;
  quad(x - rx - ux, y - ry - uy, z - rz - uz, x + rx - ux, y + ry - uy, z + rz - uz, x + rx + ux, y + ry + uy, z + rz + uz, x - rx + ux, y - ry + uy, z - rz + uz, col, a, kind, 0, 1);
}
function decal(x, y, z, r, rot, col, a) {     // horizontal lotus
  const c = Math.cos(rot) * r, s = Math.sin(rot) * r;
  quad(x - c + s, y, z - s - c, x + c + s, y, z + s - c, x + c - s, y, z + s + c, x - c - s, y, z - s + c, col, a, 1, 0, 1);
}
// camera-facing strip segment between p0 and p1 (half widths w0,w1), u = along (0..1), alphas folded into one value per quad
function seg(x0, y0, z0, x1, y1, z1, w0, w1, col, a, kind, u0, u1) {
  const sx = x1 - x0, sy = y1 - y0, sz = z1 - z0, cx = (x0 + x1) * .5 - cam.pos[0], cy = (y0 + y1) * .5 - cam.pos[1], cz = (z0 + z1) * .5 - cam.pos[2];
  let nx = sy * cz - sz * cy, ny = sz * cx - sx * cz, nz = sx * cy - sy * cx; const l = Math.hypot(nx, ny, nz); if (l < 1e-6) return;
  nx /= l; ny /= l; nz /= l;
  quad(x0 - nx * w0, y0 - ny * w0, z0 - nz * w0, x1 - nx * w1, y1 - ny * w1, z1 - nz * w1, x1 + nx * w1, y1 + ny * w1, z1 + nz * w1, x0 + nx * w0, y0 + ny * w0, z0 + nz * w0, col, a, kind, u0, u1);
}
// ---- trailing light ribbons (history of two anchor points) ----
const RN = 22, RIBS = [new Float32Array(RN * 4), new Float32Array(RN * 4)]; let ribN = 0, ribT = 0;
function ribPush() {
  const c = Math.cos(P.yaw), s = Math.sin(P.yaw), h = P.fly ? .95 : 1.22, back = P.fly ? .25 : .12;
  const bob = Math.sin(time * 5.2) * .05;
  for (let k = 0; k < 2; k++) {
    const A = RIBS[k], sd = k ? 1 : -1;
    A.copyWithin(4, 0, (RN - 1) * 4);
    A[0] = P.x - s * back + c * .24 * sd; A[1] = P.y + h + bob * sd + FX.hover; A[2] = P.z - c * back - s * .24 * sd; A[3] = XX.time;
  }
  if (ribN < RN) ribN++;
}
function fxTick(dt) {
  const sp = Math.hypot(P.vx, P.vz), grounded = !P.air && !P.fly && !P.swim;
  FX.idle = grounded && sp < .4 && !(P.atk > 0) ? FX.idle + dt : 0;
  relaxTick(dt);
  FX.dashT = Math.max(0, FX.dashT - dt);
  // roll: bank in flight, lean when running
  const turn = (typeof CH !== 'undefined' && CH.turn) || 0;
  const rt = P.fly ? clamp(-turn * T.bank, -T.bankMax, T.bankMax) * clamp(sp / 8, 0, 1) : grounded && sp > 3 ? clamp(-turn * T.runLean, -T.runLeanMax, T.runLeanMax) : 0;
  FX.roll = damp(FX.roll, rt, P.fly ? 4.5 : 7, dt);
  FX.flyK = damp(FX.flyK, P.fly ? 1 : 0, 3, dt);
  FX.auraK = damp(FX.auraK, MED.on ? 1 : P.fly ? .75 : .5, 2.5, dt);
  FX.lotusK = damp(FX.lotusK, MED.on ? 1 : (FX.idle > 1.6 ? .34 : 0), MED.on ? 2.5 : 1.6, dt);
  // ribbons while dashing / flying fast / lunging
  const act = FX.dashT > 0 || (P.fly && sp > 6) || !!LOCO.lunge;
  ribT -= dt;
  if (act && ribT <= 0) { ribT = .022; ribPush(); }
  else if (!act && ribN > 0 && XX.time - RIBS[0][3] > T.ribbonLife) ribN = 0;
  // afterimage cadence during a dodge
  if (P.dodge > 0) { FX.ghostT += dt; if (FX.ghostT >= T.ghostGap) { FX.ghostT = 0; FX.ghostReq = 1; } }
  for (const b of FX.bursts) if (b.on) { b.t += dt; if (b.t >= b.life) b.on = false; }
  // meditation motes rising from the lotus
  if (MED.on && rnd() < dt * 9 * qScale()) { const a = rnd() * TAU, r = .3 + rnd() * .9; sparkle(P.x + Math.cos(a) * r, P.y + .05, P.z + Math.sin(a) * r, 0, .35 + rnd() * .5, 0, rnd() < .5 ? T.colA : rnd() < .6 ? T.colB : T.colC, .02 + rnd() * .025, 1.2 + rnd(), -.15); }
}
const FXVS = `layout(location=0) in vec3 aP;layout(location=1) in vec2 aUV;layout(location=2) in vec4 aC;layout(location=3) in float aK;
out vec2 vUV;out vec4 vC;out float vK;void main(){vUV=aUV;vC=aC;vK=aK;gl_Position=uVP*vec4(aP,1.);}`;
const FXFS = `in vec2 vUV;in vec4 vC;in float vK;out vec4 o;uniform highp sampler2D uSceneD;
float xpLin(float d){return 800./(5000.08-(d*2.-1.)*4999.92);}
float xpPetal(vec2 q,float n,float r0,float r1,float rot){float r=length(q),th=atan(q.y,q.x)+rot;float u=fract(th*n/6.2831853)-.5;
 float t=clamp((r-r0)/(r1-r0),0.,1.);float w=.5*pow(max(sin(3.14159*pow(t,.72)),0.),.75);float d=w-abs(u);
 float m=step(r0,r)*step(r,r1);float inside=smoothstep(0.,.05,d)*m;float edge=smoothstep(.07,0.,abs(d))*m;
 return edge*.5+inside*(.22+.55*t*t)*(.72+.28*cos(u*12.566));}
void main(){vec2 q=vUV*2.-1.;float a=0.;vec3 c=vC.rgb;float bias=.02,soft=.35;
 if(vK<.5){float r2=dot(q,q);a=exp(-r2*4.5)*.55+exp(-r2*38.)*1.3;a*=smoothstep(1.,.6,r2);}
 else if(vK<1.5){float r=length(q);float p1=xpPetal(q,8.,.36,.97,0.),p2=xpPetal(q,8.,.15,.6,.3927),p3=xpPetal(q,6.,.03,.3,.2);
  a=p1*.8+p2+p3*.9+exp(-r*r*26.)*.7+exp(-r*r*3.2)*.22*smoothstep(1.,.5,r);
  c=mix(c,vec3(1.,.70,.90),smoothstep(.2,.95,r)*.65)+vec3(.35)*(p2+p3)*.5;bias=.3;soft=.25;}
 else if(vK<2.5){float e=1.-abs(q.y);a=pow(e,2.2)*.5+pow(e,9.)*.9;}
 else{float e=1.-abs(q.y);a=pow(e,3.)*sin(3.14159*vUV.x);}
 a*=vC.a;if(a<.002)discard;
 float sd=texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r;
 float k=clamp((xpLin(sd)-xpLin(gl_FragCoord.z)+bias)/soft,0.,1.);
 o=vec4(c*a*k,1.);}`;
const GVS = `layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=3) in uvec4 aBI;layout(location=4) in vec4 aBW;
uniform highp sampler2D xpBone;uniform mat4 xpModel;out vec3 vW;out vec3 vN;
mat4 xpBm(uint i){int x=int(i)*4;return mat4(texelFetch(xpBone,ivec2(x,0),0),texelFetch(xpBone,ivec2(x+1,0),0),texelFetch(xpBone,ivec2(x+2,0),0),texelFetch(xpBone,ivec2(x+3,0),0));}
void main(){mat4 Sk=xpBm(aBI.x)*aBW.x;if(aBW.y>0.)Sk+=xpBm(aBI.y)*aBW.y;if(aBW.z>0.)Sk+=xpBm(aBI.z)*aBW.z;if(aBW.w>0.)Sk+=xpBm(aBI.w)*aBW.w;
 vec4 wp=xpModel*(Sk*vec4(aP,1.));vW=wp.xyz;vN=normalize(mat3(xpModel)*(mat3(Sk)*aN));gl_Position=uVP*wp;}`;
const GFS = `in vec3 vW;in vec3 vN;out vec4 o;uniform vec3 xpCol;uniform float xpA;uniform highp sampler2D uSceneD;
void main(){if(gl_FragCoord.z>texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r)discard;
 vec3 N=normalize(vN),V=normalize(uCam-vW);float f=pow(1.-abs(dot(N,V)),1.5);
 o=vec4(xpCol*(.07+f*.85)*xpA,1.);}`;
function fxInit() {
  if (G.prog || G.bad) return !!G.prog;
  try {
    G.prog = program(FXVS, FXFS, 'xpFx');
    G.vao = gl.createVertexArray(); gl.bindVertexArray(G.vao);
    G.vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, G.vb); gl.bufferData(gl.ARRAY_BUFFER, VB.byteLength, gl.DYNAMIC_DRAW);
    const st = VSTR * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, st, 20);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, st, 36);
    gl.bindVertexArray(null);
    G.ghost = program(GVS, GFS, 'xpGhost');
    return true;
  } catch (e) { G.bad = true; G.prog = null; XX.logErr('player.fxInit', e); return false; }
}
function ghostCapture() {
  if (!G.ghost || !CH.ok || !CH.boneData || !CH.model || !CH.md) return;
  const w = CH.md.bones.length * 4;
  if (G.gw !== w) { for (const s of G.ghosts) if (s.tex) gl.deleteTexture(s.tex); G.ghosts.length = 0; G.gw = w; }
  let s = null;
  for (const q of G.ghosts) if (!q.on) { s = q; break; }
  if (!s) {
    if (G.ghosts.length < T.ghostMax) { s = { on: false, tex: XX.makeTex(w, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, null, gl.NEAREST), model: new Float32Array(16), t: 0 }; G.ghosts.push(s); }
    else { s = G.ghosts[0]; for (const q of G.ghosts) if (q.t < s.t) s = q; }
  }
  gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, s.tex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, 1, gl.RGBA, gl.FLOAT, CH.boneData);
  gl.activeTexture(gl.TEXTURE0);
  s.model.set(CH.model); s.t = XX.time; s.on = true;
}
function buildFx() {
  vq = 0;
  // camera basis
  const cp = Math.cos(cam.pitch), dx = Math.sin(cam.yaw) * cp, dy = Math.sin(cam.pitch), dz = Math.cos(cam.yaw) * cp;
  let rx = -dz, rz = dx; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
  VW.rx = rx; VW.ry = 0; VW.rz = rz; VW.ux = -rz * dy; VW.uy = rz * dx - rx * dz; VW.uz = rx * dy; VW.dx = dx; VW.dy = dy; VW.dz = dz;
  const t = time, q = qScale(), px = P.x, py = P.y + FX.hover, pz = P.z;
  const vis = !P.swim && XX.state !== 'title';
  // lotus at the feet (idle / meditation)
  if (FX.lotusK > .01 && vis) {
    const gy = P.y + .05, r = lerp(.95, 1.55, MED.w) * (1 + Math.sin(t * 1.3) * .02);
    decal(px, gy, pz, r, t * .16, T.colA, FX.lotusK * (.44 + .06 * Math.sin(t * 2.1)));
    if (MED.w > .05) decal(px, gy + .02, pz, r * 1.55, -t * .1, T.colB, MED.w * .16);
  }
  for (const b of FX.bursts) if (b.on) { const k = b.t / b.life, e = 1 - (1 - k) * (1 - k); decal(b.x, b.y, b.z, lerp(b.r0, b.r1, e), b.rot + k * .8, T.colB, Math.pow(1 - k, 1.4) * b.k * .7); }
  // orbiting motes
  if (vis && FX.auraK > .01) {
    const n = Math.max(4, Math.round(T.motes * q * (1 + MED.w * .8)));
    for (let i = 0; i < n; i++) {
      const ph = i * 2.399963, f = (t * (.1 + (i % 3) * .025) + i * .381) % 1, dir = i & 1 ? 1 : -1;
      const ang = t * (.55 + (i % 4) * .12) * dir + ph, r = .42 + .22 * Math.sin(t * .7 + ph) + MED.w * .35;
      const y = py + .15 + f * 1.75, fade = Math.sin(PI * f);
      const col = i % 3 === 0 ? T.colC : i % 3 === 1 ? T.colA : T.colB;
      sprite(px + Math.cos(ang) * r, y, pz + Math.sin(ang) * r, (.045 + (i % 5) * .012) * (1 + .25 * Math.sin(t * 5 + ph)), col, fade * FX.auraK * .8, 0);
    }
  }
  // ambient spirit aura (visual only): faint lilac-pink wisps curling round the body + a few drifting petals
  if (vis && MED.w < .6) {
    const ak = (1 - MED.w / .6) * (P.fly ? .75 : 1), NW = q < .7 ? 8 : 12, PK = [1, .70, .88], LI = [.80, .68, 1];
    for (let k = 0; k < (q < .7 ? 2 : 3); k++) {
      let lx = 0, ly = 0, lz = 0; const dir = k & 1 ? -1 : 1, ph = k * 2.1;
      const base = (t * .16 + k * .37) % 1;
      for (let i = 0; i <= NW; i++) {
        const u = i / NW, ang = t * .7 * dir + u * 2.6 * dir + ph, r = .46 + .16 * Math.sin(u * PI) + .05 * Math.sin(t * 1.3 + ph);
        const y = py + .1 + ((base + u * .42) % 1) * 1.7, x = px + Math.cos(ang) * r, z = pz + Math.sin(ang) * r;
        if (i && Math.abs(y - ly) < .5) { const w = .012 + .03 * Math.sin(PI * u); seg(lx, ly, lz, x, y, z, w, w, k === 1 ? LI : PK, ak * .26 * Math.sin(PI * (u - .5 / NW)) * Math.sin(PI * ((base + u * .42) % 1)), 2, 0, 1); }
        lx = x; ly = y; lz = z;
      }
    }
    const np = Math.round(7 * q);
    for (let i = 0; i < np; i++) {
      const h = XX.hash2(i * 3.7, 9.1), f2 = (t * (.07 + h * .05) + i * .273) % 1, ang = i * 2.4 + t * .25 + Math.sin(t * .6 + i) * .6, r = .55 + h * .9;
      sprite(px + Math.cos(ang) * r, py + 1.9 - f2 * 1.8 + Math.sin(t * 1.7 + i) * .05, pz + Math.sin(ang) * r, .028 + h * .022, i & 1 ? PK : [1, .9, .96], Math.sin(PI * f2) * ak * .6, 0);
    }
  }
  // spiral threads of light while meditating
  if (MED.w > .03 && vis) {
    const N2 = 18;
    for (let k = 0; k < 2; k++) {
      let lx = 0, ly = 0, lz = 0;
      for (let i = 0; i <= N2; i++) {
        const u = i / N2, ang = t * 1.1 * (k ? -1 : 1) + u * 4.2 + k * PI, r = .85 - u * .3, y = P.y + .15 + u * 1.9 + Math.sin(t * .8 + k) * .08;
        const x = px + Math.cos(ang) * r, z = pz + Math.sin(ang) * r;
        if (i) seg(lx, ly, lz, x, y, z, .05, .05, k ? T.colB : T.colA, MED.w * .5 * Math.sin(PI * (u - .5 / N2)), 2, 0, 1);
        lx = x; ly = y; lz = z;
      }
    }
  }
  // trailing ribbons (dash / flight)
  if (ribN > 1) {
    const now = XX.time, life = T.ribbonLife;
    for (let k = 0; k < 2; k++) {
      const A = RIBS[k], col = k ? T.colB : T.colA;
      for (let i = 0; i < ribN - 1; i++) {
        const o = i * 4, a0 = (now - A[o + 3]) / life, a1 = (now - A[o + 7]) / life; if (a1 >= 1) break;
        const fa = 1 - (a0 + a1) * .5, w0 = .11 * (1 - a0 * .7), w1 = .11 * (1 - a1 * .7);
        seg(A[o], A[o + 1] + a0 * .12, A[o + 2], A[o + 4], A[o + 5] + a1 * .12, A[o + 6], w0, w1, col, fa * fa * .75 * Math.min(1, i * .5 + .4), 2, 0, 1);
      }
    }
  }
  // speed lines in fast flight
  const sp = Math.hypot(P.vx, P.vz);
  if (P.fly && sp > 13.5) {
    const k = clamp((sp - 13.5) / 6, 0, 1), n = Math.round(18 * q), il = 1 / sp, fx = P.vx * il, fz = P.vz * il, sx = -fz, sz = fx;
    for (let i = 0; i < n; i++) {
      const h1 = XX.hash2(i * 1.7, 3.1), h2 = XX.hash2(i * 2.3, 7.7), h3 = XX.hash2(i * 3.1, 1.3);
      const f = ((t * (1.6 + h3) + h1 * 7) % 1), along = 16 - f * 34, ang = h2 * TAU, rr = 2.2 + h1 * 4.5, len = 2 + h3 * 3.5;
      const ox = sx * Math.cos(ang) * rr, oy = Math.sin(ang) * rr * .6 + 1.2, oz = sz * Math.cos(ang) * rr;
      seg(px + fx * along + ox, py + oy, pz + fz * along + oz, px + fx * (along - len) + ox, py + oy, pz + fz * (along - len) + oz, .018, .018, T.colC, k * .5 * Math.sin(PI * f), 3, 0, 1);
    }
  }
}
function drawPlayerFx() {
  if (!XX.game || !fxInit()) return;
  if (FX.ghostReq) { FX.ghostReq = 0; ghostCapture(); }
  buildFx();
  if (vq > 0) {
    const p = G.prog; gl.useProgram(p); setCommon(p);
    gl.bindVertexArray(G.vao); gl.bindBuffer(gl.ARRAY_BUFFER, G.vb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, VB, 0, vq * 6 * VSTR);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, vq * 6);
    if (typeof stats !== 'undefined') stats.draws++;
  }
  // afterimages
  let any = false; const now = XX.time;
  for (const s of G.ghosts) { if (s.on && (now - s.t > T.ghostLife || now < s.t)) s.on = false; if (s.on) any = true; }
  if (any && CH.ok && CH.vao && CH.md && CH.md.idx && G.gw === CH.md.bones.length * 4) {
    const p = G.ghost; gl.useProgram(p); setCommon(p);
    gl.uniform1i(p.u('xpBone'), 7);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.bindVertexArray(CH.vao);
    for (const s of G.ghosts) {
      if (!s.on) continue;
      const k = 1 - (now - s.t) / T.ghostLife;
      XX.bindTex(s.tex);
      gl.uniformMatrix4fv(p.u('xpModel'), false, s.model);
      gl.uniform3f(p.u('xpCol'), lerp(T.colB[0], T.colA[0], k), lerp(T.colB[1], T.colA[1], k), lerp(T.colB[2], T.colA[2], k));
      gl.uniform1f(p.u('xpA'), k * k * .95);
      gl.drawElements(gl.TRIANGLES, CH.md.idx.length, gl.UNSIGNED_INT, 0);
      if (typeof stats !== 'undefined') stats.draws++;
    }
    gl.bindVertexArray(null);
  }
}

// =====================================================================================================
// 9. registration, public API
// =====================================================================================================
XX.tick.push(function playerTick(dt) {
  locoTick(dt); flyTick(dt); medTick(dt); poseTick(dt); fxTick(dt); interTick(dt); lookTick();
});
XX.lateTick.push(function playerCam(dt, raw) { camTick(dt, raw); });
XX.drawFxLate.push(function playerFx() { drawPlayerFx(); });
XX.drawUI.push(function playerUI() { interUI(); });
XX.onReady(function playerInit() {
  const sp = XX.world && XX.world.spawn;
  if (!sp || sp.pitch == null) cam.pitch = T.defaultPitch;
  if (!sp || sp.dist == null) cam.dist = T.defaultDist;
  fxInit(); applyLook();
});

XX.cam = {
  state: CAMS, settings: SET,
  get enabled() { return CAMS.on; }, set enabled(v) { CAMS.on = !!v; },
  snap() { CAMS.init = false; },
  shake(a) { CAMS.trauma = Math.min(1, CAMS.trauma + (+a || .3)); },
  kick(deg) { CAMS.fovKick = Math.max(CAMS.fovKick, +deg || 4); },
  get fov() { return CAMS.fov; },
  stage(o) { return stageSet(o); }, get staged() { return STAGE.on; }, stageState: STAGE,   // [XX hero]
  setPointerLock
};
XX.playerFx = {
  tune: T, settings: SET, setSetting,
  castPose,
  meditate, isMeditating: () => MED.on,
  lotusBurst, petals,
  afterimage() { FX.ghostReq = 1; },
  dashGlow(sec) { FX.dashT = Math.max(FX.dashT, +sec || .3); },
  hover(height, sec) { FX.hoverTo = +height || 0; FX.hoverT = +sec || .5; },
  lunge(yaw, speed, dur) { LOCO.lunge = { t: 0, dur: +dur || .15, dx: Math.sin(yaw) * Math.sign(speed || 1), dz: Math.cos(yaw) * Math.sign(speed || 1), speed: Math.abs(+speed || 4) }; },
  addInteractable, interactables: INTER.list, currentInteractable: () => INTER.cur,
  setLook(on) { LOOK.on = !!on; if (on) applyLook(); else { EL.c = { e: -1, t: 0 }; EL.w = { e: -1, t: 0 }; } },
  lookParams, medW: () => MED.w, poses: { SIT, RELAX },     // [XX hero] (poses: STEP 4 tuning / tests)
  _dbg: { FX, MED, LOCO, FLY, SIT, POSE, G, LOOK }
};
