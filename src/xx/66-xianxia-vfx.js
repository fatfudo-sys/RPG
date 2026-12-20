// 66-xianxia-vfx.js — AAA Xianxia VFX Director (XX.xvfx)
// Unifies sumi-e ink-wash + HDR primitives (XX.fx), 8-family GPU motes (XX.gpuFx),
// and screen-space shockwaves/flash/skyMood (XX.atmo) across combat, cultivation,
// tribulation, world landmarks, alchemy/forging, gathering, farming, and boss auras.
// Automatically excluded from #dev (NN >= 10).
(() => {
  'use strict';
  const XX = window.XX;
  if (!XX || !XX.game) return;

  const F = () => XX.fx || {};
  const GF = () => XX.gpuFx || null;
  const A = () => XX.atmo || null;
  const Q = () => { const a = A(); return a && a.quality ? a.quality() : 2; };
  const P = () => (typeof S !== 'undefined' && S.player) || XX.body || null;
  const gy = (x, z, refY) => { try { return XX.groundY(x, z, refY); } catch (e) { return refY || 0; } };
  const posOf = p => {
    if (!p) { const pl = P(); return pl ? { x: pl.x, y: pl.y != null ? pl.y : gy(pl.x, pl.z), z: pl.z } : { x: 0, y: 0, z: 0 }; }
    const x = +p.x || 0, z = +p.z || 0;
    return { x, y: p.y != null ? +p.y : gy(x, z), z };
  };
  const gpuEmit = (pos, y, kind, col, durScale) => {
    const g = GF(); if (g && g.emit && pos) { try { g.emit(pos, y || 0, kind, col, durScale); } catch (e) { /* fx */ } }
  };
  const sw = (pos, r, str, dur) => { const a = A(); if (a && a.shockwave) { try { a.shockwave(pos, r, str, dur); } catch (e) { /* fx */ } } };
  const fl = (rgb, str, dur) => { const a = A(); if (a && a.flash) { try { a.flash(rgb, str, dur); } catch (e) { /* fx */ } } };
  const mood = (rgb, str, dur) => { const a = A(); if (a && a.skyMood) { try { a.skyMood(rgb, str, dur); } catch (e) { /* fx */ } } };
  const shake = amt => { try { if (typeof HIT !== 'undefined') HIT.shake = Math.max(HIT.shake || 0, amt); } catch (e) { /* engine */ } };

  const EL_RGB = {
    physical: [1, .92, .75], metal: [1, .86, .45], wood: [.36, 1, .56], water: [.28, .74, 1],
    fire: [1, .42, .12], earth: [.95, .68, .34], ice: [.68, .94, 1], lightning: [.76, .52, 1],
    holy_zen: [1, .88, .44], poison_yin: [.58, .95, .42], lilac: [.9, .7, 1], danger: [1, .32, .24]
  };
  const EL_SIDES = { physical: 4, metal: 4, wood: 5, water: 6, fire: 5, earth: 8, lightning: 3, ice: 6, poison_yin: 7, holy_zen: 8 };

  // ---- Orbiting flying sword halo ----
  function swordHalo(follow, dur, count, el) {
    const fx = F(); if (!fx.blade || !follow) return 0;
    const q = Q(), n = Math.max(2, Math.min(8, Math.round((count || 6) * (q === 0 ? .5 : q === 1 ? .75 : 1))));
    const d = dur || 1.6, elem = el || 'metal';
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const rad = 1.65 + (i % 2) * .35;
      fx.blade({
        follow, ox: Math.cos(a0) * rad, oy: 1.35, oz: Math.sin(a0) * rad,
        dx: -Math.sin(a0), dy: .12, dz: Math.cos(a0),
        r: 1.45, element: elem, dur: d, a: 1.25, hdr: 2.0,
        upd(pr, age) {
          const ang = a0 + age * 3.8;
          const rr = rad * (age > d * .7 ? 1 + (age - d * .7) * 1.4 : 1);
          pr.ox = Math.cos(ang) * rr;
          pr.oz = Math.sin(ang) * rr;
          pr.oy = 1.15 + Math.sin(age * 4.5 + i) * .28;
          pr.dx = -Math.sin(ang);
          pr.dz = Math.cos(ang);
          pr.dy = Math.cos(age * 4.5 + i) * .18;
        }
      });
    }
    return n;
  }

  // ---- 10-element tailored burst ----
  function elementBurst(x, y, z, el, scale, rarityIdx) {
    const fx = F(); if (!fx.ring) return;
    const e = el || 'physical', sc = scale || 1, rIdx = rarityIdx || 0;
    const hdr = 1.2 + rIdx * .28, p = { x, y, z };
    const y0 = y != null ? y : gy(x, z);

    if (e === 'lightning') {
      fx.beam({ x0: x + (Math.random() - .5) * 2.5, y0: y0 + 22, z0: z + (Math.random() - .5) * 2.5, x1: x, y1: y0 + .1, z1: z, w: 1.8 * sc, element: 'lightning', style: 1, dur: .34, a: 1.5, hdr: hdr * 1.5 });
      fx.ring({ x, y: y0 + .08, z, r: 4.5 * sc, element: 'lightning', dur: .55, a: 1.3, hdr });
      gpuEmit(p, .8, 0, 'lightning');
      fl([.78, .68, 1], Math.min(.32, .14 * sc), .18);
      sw(p, .26, .65, .36);
      shake(.22 * sc);
    } else if (e === 'fire') {
      fx.pillar({ x, y: y0, z, r: 1.1 * sc, taper: .35, h: 5.5 * sc, style: 3, element: 'fire', dur: .8, a: 1.3, hdr: hdr * 1.25, ink: .4 });
      fx.ring({ x, y: y0 + .08, z, r: 4.2 * sc, element: 'fire', dur: .6, a: 1.2, hdr });
      gpuEmit(p, .3, 4, 'fire', 1.1);
      sw(p, .22, .45, .38);
    } else if (e === 'ice' || e === 'water') {
      fx.circle({ x, y: y0 + .08, z, r: 3.8 * sc, element: e, sides: 6, petals: 6, dur: 1.0, a: 1.15, hdr, ink: .45 });
      fx.ring({ x, y: y0 + .12, z, r: 4.8 * sc, element: e, dur: .65, a: 1.1, hdr });
      gpuEmit(p, .5, 2, e);
      sw(p, .2, .4, .34);
    } else if (e === 'holy_zen') {
      fx.lotus({ x, y: y0 + .1, z, r: 1.9 * sc, element: 'holy_zen', dur: 1.8, a: 1.1, hdr: hdr * 1.3 });
      fx.pillar({ x, y: y0, z, r: .9 * sc, taper: .7, h: 12 * sc, style: 0, element: 'holy_zen', dur: 1.3, a: 1.1, hdr: hdr * 1.2 });
      gpuEmit(p, .4, 3, 'holy_zen');
      sw(p, .24, .5, .45);
    } else if (e === 'metal') {
      fx.arc({ x, y: y0 + 1.1, z, yaw: Math.random() * 6.283, r: 3.4 * sc, angle: 220, tilt: -.35, thick: .6, element: 'metal', dur: .42, a: 1.3, hdr: hdr * 1.25, ink: .8 });
      gpuEmit(p, 1.0, 5, 'metal');
      if (rIdx >= 2) swordHalo(p, 1.0, 4, 'metal');
      sw(p, .18, .48, .3);
    } else if (e === 'poison_yin') {
      fx.pillar({ x, y: y0, z, r: 1.35 * sc, taper: 1.4, h: 3.4 * sc, style: 3, element: 'poison_yin', twist: 2.8, dur: 1.1, a: 1.0, hdr, ink: .78 });
      fx.ring({ x, y: y0 + .08, z, r: 3.6 * sc, element: 'poison_yin', dur: .75, a: 1.0, hdr });
      gpuEmit(p, .5, 6, 'poison_yin');
    } else if (e === 'wood') {
      fx.circle({ x, y: y0 + .08, z, r: 3.2 * sc, element: 'wood', sides: 5, petals: 8, dur: 1.2, a: 1.0, hdr, ink: .4 });
      gpuEmit(p, .3, 3, 'wood');
    } else if (e === 'earth') {
      fx.ring({ x, y: y0 + .08, z, r: 5.0 * sc, element: 'earth', dur: .65, a: 1.25, hdr });
      fx.pillar({ x, y: y0, z, r: 1.1 * sc, taper: 2.0, h: 2.6 * sc, style: 2, element: 'earth', dur: .5, a: 1.15, hdr, ink: .55 });
      sw(p, .25, .62, .4);
      shake(.2 * sc);
    } else {
      fx.arc({ x, y: y0 + 1.1, z, yaw: Math.random() * 6.283, r: 2.8 * sc, angle: 165, tilt: -.3, thick: .5, element: e, dur: .36, a: 1.15, hdr, ink: .65 });
      gpuEmit(p, 1.0, 0, e);
    }
  }

  // ---- WuXing counter burst ----
  function wuxingCounter(x, y, z, atkEl, defEl) {
    const fx = F(); if (!fx.ring) return;
    const p = { x, y: y != null ? y : gy(x, z), z };
    fx.ring({ x, y: p.y + .12, z, r: 4.4, element: atkEl || 'holy_zen', dur: .5, a: 1.35, hdr: 1.8 });
    fx.ring({ x, y: p.y + .18, z, r: 3.0, element: defEl || 'lilac', dur: .42, a: 1.0, delay: .06, hdr: 1.4 });
    fx.glow({ x, y: p.y + 1.1, z, r: 1.8, element: atkEl || 'holy_zen', style: 1, dur: .32, a: 1.4, hdr: 2.0 });
    gpuEmit(p, 1.0, 5, atkEl || 'gold');
    sw({ x, y: p.y + 1.0, z }, .2, .52, .34);
  }

  // ---- Meditation Qi Gathering Vortex ----
  function meditationPulse(pos, auraMult) {
    const p = posOf(pos), fx = F(); if (!fx.circle) return;
    const mult = Math.max(.5, Math.min(5, +auraMult || 1));
    const el = mult >= 3.5 ? 'holy_zen' : mult >= 2.0 ? 'lilac' : mult >= 1.2 ? 'wood' : 'water';
    fx.circle({ x: p.x, y: p.y + .06, z: p.z, r: 2.6 + mult * .4, element: el, sides: 8, petals: 8, dur: 1.8, a: .65 + mult * .08, rot: .65 + mult * .15, hdr: 1.0 + mult * .18, ink: .4 });
    gpuEmit(p, .25, 1, el, mult >= 3 ? 1.25 : 1.0);
    if (mult >= 3) gpuEmit(p, .8, 7, 'gold', 1.2);
  }

  // ---- Multi-stage Heavenly Tribulation (渡劫) ----
  function tribulation(pos, big) {
    const p = posOf(pos), fx = F(); if (!fx.beam) return;
    const bolts = big ? 7 : 3;
    mood([.34, .32, .58], big ? .58 : .42, big ? 6.2 : 3.8);
    // Overhead thundercloud vortex disc
    fx.circle({ x: p.x, y: p.y + 14, z: p.z, r: big ? 11 : 7, element: 'lightning', sides: 8, petals: 12, dur: big ? 5.6 : 3.2, a: .9, rot: 2.0, hdr: 1.6 });
    fx.circle({ x: p.x, y: p.y + .08, z: p.z, r: big ? 5.5 : 3.6, element: 'holy_zen', sides: 8, petals: 8, dur: big ? 6.2 : 3.8, a: 1.0, rot: .45, hdr: 1.4, ink: .55 });

    for (let i = 0; i < bolts; i++) {
      const delay = .35 + i * (big ? .58 : .65);
      const isLast = i === bolts - 1;
      const sx = p.x + (Math.random() - .5) * 4, sz = p.z + (Math.random() - .5) * 4;
      fx.beam({ x0: sx, y0: p.y + 24, z0: sz, x1: p.x, y1: p.y + .2, z1: p.z, w: isLast ? 2.6 : 1.7, element: 'lightning', style: 1, dur: .42, delay, a: 1.6, hdr: 2.2 });
      fx.ring({ x: p.x, y: p.y + .1, z: p.z, r: isLast ? 10 : 6.2, element: 'lightning', dur: .75, delay, a: 1.25, hdr: 1.7 });
      setTimeout(() => {
        if (XX.state !== 'play') return;
        gpuEmit(p, .8, 0, 'lightning');
        fl([.82, .78, 1], isLast ? .45 : .24, isLast ? .36 : .18);
        sw({ x: p.x, y: p.y + 1.0, z: p.z }, isLast ? .42 : .24, isLast ? 1.1 : .62, isLast ? .58 : .35);
        shake(isLast ? .55 : .28);
      }, Math.round(delay * 1000));
    }
    // Final golden sky-clearing ascension
    const endDelay = .6 + bolts * (big ? .58 : .65);
    fx.pillar({ x: p.x, y: p.y, z: p.z, r: big ? 2.1 : 1.3, taper: .55, h: big ? 20 : 12, style: 0, element: 'holy_zen', dur: 2.2, delay: endDelay, a: 1.4, hdr: 2.2 });
    fx.lotus({ x: p.x, y: p.y + .12, z: p.z, r: big ? 2.6 : 1.8, element: 'holy_zen', dur: 2.8, delay: endDelay, a: 1.2, hdr: 1.9 });
    setTimeout(() => {
      if (XX.state !== 'play') return;
      gpuEmit(p, .6, 3, 'gold', 1.2);
      fl([1, .92, .65], big ? .5 : .28, .55);
      sw({ x: p.x, y: p.y + 1.2, z: p.z }, .38, .9, .62);
    }, Math.round(endDelay * 1000));
  }

  // ---- Alchemy & Forging VFX ----
  function alchemyFx(pos, tier, success, isHighPill) {
    const p = posOf(pos), fx = F(); if (!fx.pillar) return;
    const t = tier || 1, el = t >= 4 ? 'holy_zen' : t >= 2 ? 'lilac' : 'wood';
    fx.pillar({ x: p.x, y: p.y, z: p.z, r: .9, taper: .4, h: 4.5 + t * 1.2, style: 3, element: success ? el : 'fire', dur: 1.4, a: 1.25, hdr: success ? 1.7 : 1.2 });
    fx.ring({ x: p.x, y: p.y + .12, z: p.z, r: 3.8 + t * .6, element: success ? el : 'danger', dur: .75, a: 1.2, hdr: 1.5 });
    gpuEmit(p, .4, 4, success ? el : 'fire', 1.15);
    if (success) {
      gpuEmit(p, .8, 3, 'gold', 1.1);
      sw({ x: p.x, y: p.y + 1, z: p.z }, .24, .55, .42);
      if (isHighPill || t >= 3) {
        fx.pillar({ x: p.x, y: p.y, z: p.z, r: .6, taper: .45, h: 14, style: 0, element: 'holy_zen', dur: 1.8, a: 1.35, hdr: 2.1 });
        fl([1, .9, .62], .28, .35);
      }
    } else shake(.18);
  }
  function forgeFx(pos, tier, success) {
    const p = posOf(pos), fx = F(); if (!fx.ring) return;
    const t = tier || 1;
    gpuEmit(p, .8, 0, 'fire', 1.0);
    gpuEmit(p, .7, 4, 'metal', 1.1);
    fx.ring({ x: p.x, y: p.y + .12, z: p.z, r: 3.6 + t * .5, element: success ? 'metal' : 'danger', dur: .6, a: 1.25, hdr: 1.6 });
    fx.glow({ x: p.x, y: p.y + 1.1, z: p.z, r: 1.8, element: success ? 'metal' : 'fire', style: 1, dur: .35, a: 1.4, hdr: 1.9 });
    if (success) {
      sw({ x: p.x, y: p.y + 1, z: p.z }, .24, .6, .38);
      if (t >= 2) swordHalo(p, 1.4, 4 + Math.min(4, t), 'metal');
      shake(.16);
    } else shake(.22);
  }

  // ---- Gathering & Farming VFX ----
  function gatherFx(pos, kind) {
    const p = posOf(pos), fx = F();
    if (kind === 'mine') {
      gpuEmit(p, .6, 0, 'metal', .9);
      fx.ring && fx.ring({ x: p.x, y: p.y + .08, z: p.z, r: 2.0, element: 'earth', dur: .42, a: .9, hdr: 1.2 });
      shake(.09);
    } else if (kind === 'wood') {
      gpuEmit(p, 1.0, 3, 'wood', .9);
      fx.sparks && fx.sparks(p.x, p.y + 1.0, p.z, 'wood', 6, 3.2);
    } else if (kind === 'fish') {
      fx.ring && fx.ring({ x: p.x, y: p.y + .08, z: p.z, r: 2.6, element: 'water', dur: .7, a: 1.0, hdr: 1.3 });
      gpuEmit(p, .3, 2, 'water', .9);
    } else {
      gpuEmit(p, .5, 7, 'wood', 1.0);
      fx.glow && fx.glow({ x: p.x, y: p.y + .6, z: p.z, r: 1.0, element: 'wood', dur: .45, a: .9, hdr: 1.3 });
    }
  }
  function farmFx(pos, action, el) {
    const p = posOf(pos), fx = F(), elem = el || 'wood';
    if (action === 'water') {
      fx.ring && fx.ring({ x: p.x, y: p.y + .08, z: p.z, r: 2.5, element: 'water', dur: .65, a: 1.0, hdr: 1.25 });
      gpuEmit(p, .3, 1, 'water', .9);
    } else if (action === 'fertilize') {
      gpuEmit(p, .3, 4, 'gold', .95);
      fx.glow && fx.glow({ x: p.x, y: p.y + .5, z: p.z, r: 1.3, element: 'gold', dur: .5, a: .9, hdr: 1.3 });
    } else if (action === 'harvest') {
      fx.pillar && fx.pillar({ x: p.x, y: p.y, z: p.z, r: .7, taper: .8, h: 4.5, style: 1, element: elem, dur: 1.1, a: 1.1, hdr: 1.55 });
      gpuEmit(p, .5, 3, elem, 1.1);
      sw({ x: p.x, y: p.y + .8, z: p.z }, .18, .35, .32);
    } else {
      fx.ring && fx.ring({ x: p.x, y: p.y + .08, z: p.z, r: 2.0, element: elem, dur: .55, a: .95, hdr: 1.2 });
      gpuEmit(p, .2, 7, elem, .9);
    }
  }

  // ---- Teleport & Spirit Aura Scan ----
  function teleportFx(pos) {
    const p = posOf(pos), fx = F(); if (!fx.circle) return;
    fx.circle({ x: p.x, y: p.y + .08, z: p.z, r: 4.2, element: 'water', sides: 8, petals: 12, dur: 1.6, a: 1.35, rot: 1.2, hdr: 1.85, ink: .5 });
    fx.circle({ x: p.x, y: p.y + .14, z: p.z, r: 5.2, element: 'lilac', style: 7, dur: 1.5, a: 1.1, rot: -1.8, hdr: 1.6 });
    fx.pillar({ x: p.x, y: p.y, z: p.z, r: 1.6, taper: .65, h: 18, style: 0, element: 'water', dur: 1.35, a: 1.4, hdr: 2.1 });
    gpuEmit(p, .3, 1, 'water', 1.1);
    fl([.72, .9, 1], .36, .35);
    sw({ x: p.x, y: p.y + 1.0, z: p.z }, .38, .9, .55);
  }
  function auraPulse(pos, el, mult) {
    const p = posOf(pos), fx = F(); if (!fx.ring) return;
    const elem = el && el !== 'balanced' ? el : 'water';
    fx.ring({ x: p.x, y: p.y + .12, z: p.z, r: 22, element: elem, dur: 1.1, a: 1.15, hdr: 1.6 });
    fx.ring({ x: p.x, y: p.y + .22, z: p.z, r: 12, element: 'lilac', dur: .85, delay: .1, a: .9, hdr: 1.4 });
    gpuEmit(p, .5, 7, elem, 1.3);
    sw({ x: p.x, y: p.y + .8, z: p.z }, .48, .55, .6);
  }

  // ---- Combat Hooks ----
  XX.on('skillCast', (sk) => {
    if (!sk || XX.state !== 'play') return;
    const pl = P(); if (!pl) return;
    if (sk.faction === 'sect_sword' || (sk.tags && sk.tags.includes('sword_intent'))) {
      swordHalo(pl, 1.1, sk.rarityIdx >= 3 ? 6 : 3, sk.element === 'physical' ? 'metal' : sk.element);
    }
    if ((sk.rarityIdx || 0) >= 3) {
      sw({ x: pl.x, y: (pl.y || 0) + 1.1, z: pl.z }, .24, .52, .38);
    }
  });
  XX.on('enemyHit', (e, dealt, crit) => {
    if (!e || !(dealt > 0) || XX.state !== 'play') return;
    if (crit && Q() >= 1) {
      sw({ x: e.x, y: (e.y || 0) + (e.h || 1.6) * .5, z: e.z }, .12, .26, .22);
    }
  });

  // ---- Low-overhead Ambient World Ticker (0.65s interval, quality-gated) ----
  let ambTick = 0;
  function ambient() {
    if (XX.state !== 'play') return;
    const q = Q(); if (q <= 0) return;
    const pl = P(); if (!pl) return;
    ambTick++;
    const range = [0, 25, 35, 45][q];
    const fx = F();

    // 1) Local spirit aura / leyline motes
    if (XX.wuxing && XX.wuxing.getAuraAt && ambTick % 3 === 0) {
      try {
        const info = XX.wuxing.getAuraAt(pl.x, pl.z);
        if (info && info.mult >= 1.1) {
          const el = info.terrainEl && info.terrainEl !== 'balanced' ? info.terrainEl : 'water';
          gpuEmit(pl, .35, info.mult >= 3 ? 1 : 7, el, 1.15);
        }
      } catch (e) { /* aura */ }
    }

    // 2) Enemy rank / boss miasma auras
    const E = XX.enemies || [];
    for (let i = 0; i < E.length; i++) {
      const e = E[i]; if (!e || !e.alive) continue;
      const dx = e.x - pl.x, dz = e.z - pl.z;
      if (dx * dx + dz * dz > range * range) continue;
      if (e.boss || (e.rankIdx >= 6)) {
        if (ambTick % 2 === 0) gpuEmit(e, .4, 6, e.element || 'crimson', 1.0);
        if (ambTick % 4 === 0 && fx.ring) fx.ring({ x: e.x, y: gy(e.x, e.z) + .08, z: e.z, r: Math.max(2.6, (e.r || .8) * 3.0), element: e.element || 'danger', dur: 1.4, a: .7, hdr: 1.35 });
      } else if ((e.elite || e.rankIdx >= 4) && ambTick % 4 === 0 && fx.ring) {
        fx.ring({ x: e.x, y: gy(e.x, e.z) + .08, z: e.z, r: Math.max(1.8, (e.r || .6) * 2.2), element: e.element || 'lilac', dur: 1.2, a: .48, hdr: 1.15 });
      }
    }

    // 3) Mature spirit farm plots sparkle
    if (XX.farm && XX.farm.plots && ambTick % 4 === 1) {
      try {
        const plots = XX.farm.plots();
        for (let i = 0; i < plots.length; i++) {
          const fp = plots[i]; if (!fp || !fp.ready) continue;
          const dx = fp.x - pl.x, dz = fp.z - pl.z;
          if (dx * dx + dz * dz < range * range) { gpuEmit(fp, .4, 7, fp.element || 'gold', 1.1); break; }
        }
      } catch (e) { /* farm */ }
    }
  }
  if (typeof XX.every === 'function') XX.every(.65, ambient, 'xvfxAmbient');

  XX.xvfx = {
    elementBurst, wuxingCounter, swordHalo, meditationPulse, tribulation,
    alchemyFx, forgeFx, gatherFx, farmFx, teleportFx, auraPulse,
    EL_RGB, EL_SIDES,
    version: 'v16-aaa'
  };
})();
