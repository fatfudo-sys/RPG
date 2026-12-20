// 70-enemies.js — 妖獸與靈體：種類、數值、AI、刷怪、首領、繪製（instanced 剛體零件 toon 模型）
//   A. tuning + stat curves          D. AI state machine + attacks      G. renderer (meshes, shaders, instance stack)
//   B. roster (types, attacks)       E. boss 殘劍靈尊                    H. procedural models / poses
//   C. spawn / despawn / rewards     F. spawner                          I. public API + debug
const XX = window.XX;
const P = S.player, PL = XX.player, C = XX.combat, W = XX.world || {};
const PI = Math.PI, TAU = PI * 2, hyp = Math.hypot, sin = Math.sin, cos = Math.cos, abs = Math.abs, min = Math.min, max = Math.max;
const clamp = XX.clamp, lerp = XX.lerp, rnd = Math.random;
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const now = () => XX.time;

// ===============================================================================================================
// A. TUNING
// ===============================================================================================================
const T = {
  maxActive: 40,                 // hard cap of live enemies (all zones)
  activeRange: 80,               // a zone is populated while the player is within zone.r + this
  despawnDist: 150,              // idle enemies farther than this are removed
  minSpawnDist: 26,              // never pop in closer than this (first fill: 18)
  respawn: 32, respawnElite: 90, respawnBoss: 240,
  spawnEvery: 1.6,               // seconds between top-up spawns
  eliteChance: .06,              // random elite variant of a normal mob
  hpA: 300, hpB: 80, hpC: 9.5,   // normal mob HP = hpA + hpB·lv + hpC·lv²   (× type.hp, elite ×4, boss = type.hp); ≈ 3-7 s of an equal-level rotation
  hitPct: .065,                  // raw hit ≈ this share of the reference player's HP after their defence (× attack mult)
  eliteHp: 4, eliteAtk: 1.3, eliteScale: 1.25,
  expDiv: lv => 5 + 1.1 * lv,    // kills per level at equal level
  expElite: 2.5, expBoss: 12, stonesElite: 5, stonesBoss: 60,   // [realms STEP 4] kill 修為 = E(p) · these (§7.2)
  leash: 30, giveUp: 34,         // m from home / from the player before an enemy resets
  resetHeal: .35,                // share of hpMax per second while returning
  assistR: 11,                   // pack assist radius
  lodMid: 32, lodFar: 64,        // AI every 3rd / 8th frame beyond these distances
  drawDist: 120, dieT: 1.35, spawnT: .7,
  staggerPct: .1,                // one hit ≥ this share of hpMax interrupts a normal mob's wind-up
  spawner: true,
  aggroCap: 8,                   // [XX route] new proximity aggro is deferred while this many enemies are already aggro'd
  eliteNight: .1,                // [XX route] forest elite chance at night (tod < 5.5 or > 19.5)
  respawnDen: 300                // [XX route] 白額山君 respawn
};
// [XX route] 青冥林 zones: shorter leash, longer respawn (kills keep the trail clear for a while), closer pop-in (route.md §8)
const FT = { leash: 26, giveUp: 30, respawn: 45, minSpawnDist: 22, forest: true };
const isNight = () => { const t = typeof S !== 'undefined' && S && isFinite(S.tod) ? S.tod : 12; return t < 5.5 || t > 19.5; };

// reference player at a level (data pack curve): hp = level.hp + vit·24, pdef = vit·1.8, vit = 10 + Σ realm bonuses
const REF = [];
function refPlayer(lv) {
  lv = clamp(lv | 0, 1, 60);
  if (REF[lv]) return REF[lv];
  let hp = 300 + lv * 110 + lv * lv * 9, def = 18 + lv * 3;
  try {
    const DB = XX.DB, L = DB.level(min(lv, DB.maxLevel)); let vit = 10;
    for (let i = 1; i <= min(lv, DB.maxLevel); i++) { const b = DB.levels[i] && DB.levels[i].bonus; if (b && b.all) vit += b.all; }
    const per = DB.stat.vitality.per;
    if (L && L.hp > 0) { hp = L.hp + vit * (per.max_hp || 24); def = vit * (per.physical_def || 1.8); }
  } catch (e) { /* data pack missing: analytic fallback */ }
  return REF[lv] = { hp, def };
}
const hpBase = lv => T.hpA + T.hpB * lv + T.hpC * lv * lv;
const atkBase = lv => { const r = refPlayer(lv); return T.hitPct * r.hp * (1 + r.def / 100); };
const defBase = lv => (C.tune && C.tune.enemyDef ? C.tune.enemyDef(lv) : 6 + lv * 4);

// ===============================================================================================================
// B. ROSTER
// attack: {id, anim, shape:'cone'|'circle'|'line'|'shot'|'leap'|'dash'|'self'|special, min,max (trigger range), cd, wind, act, rec,
//          mult, r, angle, len, w, lunge, element, status, cast(silence blocks), n, spread, speed, style, homing, w8 (weight), ph (boss phase ≥)}
// ===============================================================================================================
const ST = (id, chance, stacks, dur) => ({ id, chance: chance == null ? 1 : chance, stacks: stacks || 1, dur });
const TYPES = {
  zhuling: {
    name: '竹靈', element: 'wood', hp: .8, atk: .9, speed: 3.2, r: .42, h: 1.55, aggro: 13, keep: [6, 10], stride: 2.6, model: 'bamboo',
    attacks: [
      { id: 'leafDart', anim: 'cast', shape: 'shot', min: 3, max: 14, cd: 2.6, wind: .7, rec: .5, mult: .8, n: 1, speed: 17, style: 'dart', cast: true },
      { id: 'leafFan', anim: 'cast', shape: 'shot', min: 2, max: 10, cd: 7, wind: .9, rec: .7, mult: .62, n: 3, spread: .28, speed: 15, style: 'dart', cast: true, lvMin: 3 },
      { id: 'whip', anim: 'bite', shape: 'cone', min: 0, max: 2.4, cd: 3.2, wind: .55, rec: .5, mult: .9, r: 2.6, angle: 110 }
    ]
  },
  qinghu: {
    name: '青狐', element: 'wood', hp: .85, atk: 1, speed: 6.4, r: .45, h: .95, aggro: 12, reach: 1.7, stride: 3.6, model: 'fox', pack: 1,
    attacks: [
      { id: 'bite', anim: 'bite', shape: 'cone', min: 0, max: 2.3, cd: 1.9, wind: .42, act: .16, rec: .45, mult: .85, r: 2.5, angle: 100, lunge: 1.2 },
      { id: 'pounce', anim: 'dash', shape: 'dash', min: 3.5, max: 8, cd: 6, wind: .6, act: .22, rec: .6, mult: 1.15, len: 7, w: 1.5 }
    ]
  },
  shichan: {
    name: '石蟾', element: 'earth', hp: 1.35, atk: 1.1, def: 1.5, speed: 2.4, r: .7, h: .95, aggro: 10, reach: 2.2, stride: 2.2, model: 'toad', hop: 1,
    attacks: [
      { id: 'leapSlam', anim: 'leap', shape: 'leap', min: 2.5, max: 9, cd: 4.5, wind: 1.05, rec: .8, mult: 1.2, r: 2.8, kb: 3 },
      { id: 'tongue', anim: 'bite', shape: 'line', min: 0, max: 5, cd: 3, wind: .6, rec: .6, mult: .85, len: 5.5, w: 1.1 },
      { id: 'mudSpit', anim: 'cast', shape: 'shot', min: 5, max: 12, cd: 6.5, wind: .7, rec: .6, mult: .7, speed: 11, style: 'orb', status: ST('slow', .6, 1, 2.5), cast: true }
    ]
  },
  chilang: {
    name: '赤楓狼', element: 'fire', hp: 1, atk: 1.05, speed: 6.9, r: .55, h: 1.15, aggro: 15, reach: 1.9, stride: 3.2, model: 'wolf', pack: 3, assist: true,
    attacks: [
      { id: 'bite', anim: 'bite', shape: 'cone', min: 0, max: 2.5, cd: 2.1, wind: .45, act: .16, rec: .5, mult: .9, r: 2.8, angle: 100, lunge: 1.3 },
      { id: 'pounce', anim: 'dash', shape: 'dash', min: 4, max: 9.5, cd: 5.5, wind: .65, act: .24, rec: .65, mult: 1.2, len: 8.5, w: 1.7, status: ST('bleed', .3) },
      { id: 'howl', anim: 'cast', shape: 'self', min: 0, max: 12, cd: 16, wind: .8, rec: .4, mult: 0, howl: true, w8: .5 }
    ]
  },
  fengyao: {
    name: '楓葉妖', element: 'fire', hp: .75, atk: 1.1, speed: 3.4, r: .5, h: 1.5, aggro: 15, keep: [7, 11], hover: .55, model: 'leafwisp', ghost: true,
    attacks: [
      { id: 'emberBolt', anim: 'cast', shape: 'shot', min: 3, max: 15, cd: 2.8, wind: .75, rec: .5, mult: .9, speed: 13, style: 'orb', status: ST('burn', .35), cast: true },
      { id: 'flameRing', anim: 'cast', shape: 'circle', at: 'player', min: 2, max: 14, cd: 7.5, wind: 1.15, rec: .7, mult: 1.2, r: 3, status: ST('burn', .7), cast: true },
      { id: 'leafStorm', anim: 'cast', shape: 'shot', min: 2, max: 12, cd: 11, wind: 1, rec: .8, mult: .55, n: 5, spread: .22, speed: 12, style: 'dart', cast: true, lvMin: 7 }
    ]
  },
  hanjiao: {
    name: '寒潭蛟', element: 'water', hp: 1.5, atk: 1.15, def: 1.2, speed: 4.4, r: .85, h: 2.1, aggro: 14, reach: 3.2, stride: 1.6, model: 'serpent', swim: true,
    attacks: [
      { id: 'iceBreath', anim: 'breath', shape: 'cone', min: 1.5, max: 7.5, cd: 6.5, wind: 1.05, act: .4, rec: .8, mult: 1.2, r: 8, angle: 58, element: 'ice', status: ST('frostbite', .9, 2), cast: true },
      { id: 'tailSweep', anim: 'sweep', shape: 'circle', at: 'self', min: 0, max: 3.4, cd: 4.2, wind: .75, rec: .6, mult: 1, r: 3.8, kb: 4 },
      { id: 'bite', anim: 'bite', shape: 'cone', min: 0, max: 3.6, cd: 2.6, wind: .5, act: .18, rec: .5, mult: .9, r: 3.9, angle: 80, lunge: .8 },
      { id: 'waterBolt', anim: 'cast', shape: 'shot', min: 7, max: 16, cd: 5, wind: .7, rec: .5, mult: .8, speed: 14, style: 'orb', cast: true }
    ]
  },
  bingpo: {
    name: '冰魄', element: 'ice', hp: .7, atk: 1.05, mdef: 1.6, speed: 3.6, r: .45, h: 1.3, aggro: 14, keep: [6, 10], hover: .7, model: 'icewisp', ghost: true,
    attacks: [
      { id: 'frostOrb', anim: 'cast', shape: 'shot', min: 3, max: 15, cd: 3.4, wind: .8, rec: .5, mult: .85, speed: 7.5, style: 'orb', homing: true, status: ST('frostbite', .8), cast: true },
      { id: 'iceNova', anim: 'slam', shape: 'circle', at: 'self', min: 0, max: 3.6, cd: 6, wind: 1, rec: .7, mult: 1.25, r: 4.4, status: ST('slow', .8, 1, 2.5), cast: true },
      { id: 'shardLine', anim: 'cast', shape: 'line', min: 3, max: 11, cd: 8, wind: .9, rec: .6, mult: 1.1, len: 12, w: 1.3, cast: true, lvMin: 12 }
    ]
  },
  jiankui: {
    name: '劍傀', element: 'metal', hp: 1.05, atk: 1.1, def: 1.25, speed: 4.6, r: .55, h: 2.2, aggro: 14, reach: 2, stride: 2.4, model: 'puppet',
    attacks: [
      { id: 'slash', anim: 'sweep', shape: 'cone', min: 0, max: 2.8, cd: 2.2, wind: .5, act: .18, rec: .5, mult: .95, r: 3.2, angle: 130, lunge: .7 },
      { id: 'dashStrike', anim: 'dash', shape: 'dash', min: 4, max: 11, cd: 5.5, wind: .7, act: .2, rec: .7, mult: 1.3, len: 10, w: 1.5, status: ST('sword_wound', .4) },
      { id: 'cross', anim: 'sweep', shape: 'circle', at: 'self', min: 0, max: 2.6, cd: 9, wind: .85, rec: .7, mult: 1.2, r: 3.4, lvMin: 16 }
    ]
  },
  shikui: {
    name: '守墓石傀', element: 'earth', hp: 1.25, atk: 1.25, def: 1.8, mdef: 1.2, speed: 2.9, r: 1.35, h: 3.5, aggro: 15, reach: 3, stride: 1.25, model: 'golem', elite: true, sa: 2,
    attacks: [
      { id: 'groundSlam', anim: 'slam', shape: 'circle', at: 'self', min: 0, max: 5, cd: 7, wind: 1.25, rec: 1, mult: 1.35, r: 6, kb: 7, status: ST('stun', .5, 1, .8), shake: .5 },
      { id: 'punch', anim: 'bite', shape: 'cone', min: 0, max: 4, cd: 2.8, wind: .7, act: .2, rec: .7, mult: 1.05, r: 4.6, angle: 85, kb: 5, lunge: .6 },
      { id: 'rockThrow', anim: 'cast', shape: 'circle', at: 'player', min: 6, max: 18, cd: 6, wind: 1.2, rec: .8, mult: 1.1, r: 3, kb: 3, lob: true },
      { id: 'quake', anim: 'slam', shape: 'line', min: 3, max: 12, cd: 10, wind: 1.1, rec: .9, mult: 1.2, len: 13, w: 2.6, kb: 4, shake: .35 }
    ]
  },
  canjian: {
    name: '殘劍靈尊', title: '劍冢之主', element: 'metal', hp: 22, atk: 1.2, def: 1.5, mdef: 1.5, speed: 4.2, r: 1.9, h: 6.2, aggro: 30, reach: 5, stride: 1,
    model: 'boss', boss: true, sa: 3, hover: .5, ghost: true,
    attacks: [
      { id: 'sweep', anim: 'sweep', shape: 'cone', min: 0, max: 7.5, cd: 4.5, wind: .95, act: .25, rec: .8, mult: 1.15, r: 9, angle: 150, kb: 5, w8: 2 },
      { id: 'dashLine', anim: 'dash', shape: 'dash', min: 6, max: 26, cd: 8, wind: .9, act: .28, rec: .8, mult: 1.3, len: 20, w: 3.4, kb: 5, chain: [0, 0, 1, 2] },
      { id: 'swordRain', anim: 'rain', shape: 'rain', min: 0, max: 30, cd: 10, wind: 1, rec: .9, mult: .95, r: 3, n: [0, 4, 7, 9] },
      { id: 'thrust', anim: 'bite', shape: 'line', min: 3, max: 14, cd: 6, wind: .8, act: .2, rec: .7, mult: 1.2, len: 15, w: 2.4, kb: 4 },
      { id: 'summon', anim: 'summon', shape: 'summon', min: 0, max: 40, cd: 26, wind: 1.3, rec: .8, mult: 0, ph: 2, n: [0, 0, 2, 3], w8: 3 },
      { id: 'wanjian', anim: 'rain', shape: 'rings', min: 0, max: 40, cd: 18, wind: 1.2, rec: 1.2, mult: 1.2, r: 2.8, ph: 3, w8: 2.5 }
    ]
  }
};
// [XX route] 青冥林 roster (route.md §8)
Object.assign(TYPES, {
  huilang: {
    name: '灰狼', element: 'wood', hp: .95, atk: 1, speed: 6.6, r: .55, h: 1.15, aggro: 15, reach: 1.9, stride: 3.2, model: 'greywolf', pack: 3, assist: true,
    attacks: [
      { id: 'bite', anim: 'bite', shape: 'cone', min: 0, max: 2.5, cd: 2.1, wind: .5, act: .16, rec: .5, mult: .85, r: 2.8, angle: 100, lunge: 1.3 },
      { id: 'pounce', anim: 'dash', shape: 'dash', min: 4, max: 9.5, cd: 6, wind: .7, act: .24, rec: .65, mult: 1.1, len: 8.5, w: 1.7, status: ST('bleed', .3) },
      { id: 'howl', anim: 'cast', shape: 'self', min: 0, max: 12, cd: 18, wind: .8, rec: .4, mult: 0, howl: true, w8: .5 }
    ]
  },
  yezhu: {
    name: '山豬', element: 'earth', hp: 1.2, atk: 1.1, def: 1.3, speed: 4.6, r: .7, h: 1.05, aggro: 11, reach: 2, stride: 2.8, model: 'boar', pack: 2,
    attacks: [
      { id: 'charge', anim: 'dash', shape: 'dash', min: 3.5, max: 11, cd: 6.5, wind: .95, act: .42, rec: .9, mult: 1.25, len: 9, w: 1.9, kb: 5, w8: 1.4 },
      { id: 'gore', anim: 'bite', shape: 'cone', min: 0, max: 2.6, cd: 2.6, wind: .6, act: .18, rec: .6, mult: .95, r: 2.9, angle: 90, kb: 2.5, lunge: 1 }
    ]
  },
  mozhu: {
    name: '墨蛛', element: 'poison_yin', hp: .8, atk: .95, speed: 4.8, r: .6, h: .8, aggro: 13, keep: [4, 9], stride: 4.4, model: 'spider', pack: 3,
    attacks: [
      { id: 'web', anim: 'cast', shape: 'shot', min: 3, max: 12, cd: 7, wind: .8, rec: .6, mult: .45, speed: 13, style: 'orb', status: ST('root', .85, 1, 1.5), cast: true },
      { id: 'fangs', anim: 'bite', shape: 'cone', min: 0, max: 2.4, cd: 2.3, wind: .5, act: .16, rec: .5, mult: .85, r: 2.5, angle: 90, status: ST('poison', .5), lunge: 1 },
      { id: 'leap', anim: 'leap', shape: 'leap', min: 3.5, max: 8, cd: 6, wind: .8, rec: .6, mult: 1, r: 2.2 }
    ]
  },
  gumu: {
    name: '古木精', element: 'wood', hp: 2.6, atk: 1.15, def: 1.6, mdef: 1.1, speed: 2.4, r: 1, h: 3, aggro: 12, reach: 2.8, stride: 1.2, model: 'treant', sa: 1, expMul: 3, regenSun: .02,
    attacks: [
      { id: 'vines', anim: 'cast', shape: 'vines', min: 2, max: 13, cd: 8, wind: 1.1, rec: .8, mult: .9, r: 2.2, n: 3, status: ST('root', .7, 1, 1.4), cast: true },
      { id: 'branch', anim: 'sweep', shape: 'cone', min: 0, max: 3.6, cd: 3.2, wind: .8, act: .22, rec: .7, mult: 1.15, r: 4, angle: 140, kb: 3.5 }
    ]
  },
  shanjun: {
    name: '白額山君', title: '虎嘯岩之主', element: 'earth', hp: 5.5, atk: 1.15, def: 1.1, mdef: 1.2, speed: 6.2, r: 1.35, h: 2.1, aggro: 22, reach: 2.8, stride: 1.9,
    model: 'tiger', boss: true, inArena: true, sa: 2, expMul: .78,   /* [realms review R2-F9] ≈ 2.5 後天 levels at 後天 20, not 3.2 */ phases: [.5], banner: ['白額山君', '虎嘯山林'], bannerEnd: ['白額山君', '山君伏誅'], phaseBanner: ['山君暴怒', '白額山君'],
    attacks: [
      { id: 'claw', anim: 'bite', shape: 'cone', min: 0, max: 3.6, cd: 2.4, wind: .62, act: .2, rec: .55, mult: 1.0, r: 4.2, angle: 120, lunge: 1.4, w8: 2 },
      { id: 'pounce', anim: 'dash', shape: 'dash', min: 5, max: 16, cd: 7, wind: .85, act: .3, rec: .75, mult: 1.3, len: 14, w: 2.6, kb: 4, chain: [0, 0, 2] },
      { id: 'tail', anim: 'sweep', shape: 'circle', at: 'self', min: 0, max: 3.8, cd: 5.5, wind: .75, rec: .6, mult: 1.05, r: 4.6, kb: 5 },
      { id: 'roar', anim: 'cast', shape: 'circle', at: 'self', min: 0, max: 9, cd: 13, wind: 1.1, rec: .8, mult: .45, r: 8.5, kb: 6, status: ST('slow', 1, 1, 3), shake: .45 },
      { id: 'pack', anim: 'cast', shape: 'summon', min: 0, max: 40, cd: 70, wind: 1.2, rec: .8, mult: 0, ph: 2, n: [0, 0, 2], summonType: 'huilang', w8: 3 }
    ]
  }
});
// [realms] 凡人境 (realms.md §3.1): the only animal a mortal levels on — mundane (not 妖), passive, flees, fixed 60 hp, no defence
TYPES.yetu = { name: '野兔', element: 'physical', hp: 1, atk: 0, speed: 5.5, r: .28, h: .4, aggro: 0, stride: 4.2, model: 'hare', mundane: true, passive: true, fixedHp: 60, far: 45, attacks: [] };     // far: draw distance (small)
for (const k in TYPES) { const t = TYPES[k]; t.id = k; t.def = t.def || 1; t.mdef = t.mdef || 1; for (const a of t.attacks) { a.act = a.act || .2; a.w8 = a.w8 || 1; } }

// zone id → population. `pack` types spawn in groups. Zones that do not exist in XX.world.zones are skipped.
const ZPOP = {
  bamboo: { cap: 9, mix: [['zhuling', 4], ['qinghu', 3], ['shichan', 2]] },
  lake: { cap: 4, mix: [['qinghu', 2], ['shichan', 3]] },
  maple: { cap: 9, mix: [['chilang', 5], ['fengyao', 3]] },
  north: { cap: 6, mix: [['chilang', 3], ['fengyao', 2], ['bingpo', 2]] },
  coldPool: { cap: 7, mix: [['hanjiao', 3], ['bingpo', 4]] },
  swordRoad: { cap: 6, mix: [['jiankui', 4], ['bingpo', 2]] },
  swordTomb: { cap: 6, mix: [['jiankui', 4], ['shikui', 1.4]], maxOf: { shikui: 2 }, boss: 'canjian' },
  // [XX route] 青冥林 (route.md §8). mix entry [type, weight, {night, minP}]; `tune` = per-zone leash / respawn
  forestEdge: { cap: 5, mix: [['zhuling', 3], ['qinghu', 2], ['yezhu', 1, { minP: 2.6 }]], tune: FT },
  forestW: { cap: 10, mix: [['huilang', 4], ['yezhu', 2], ['qinghu', 2], ['mozhu', 2, { night: true }]], tune: FT, nightLv: .5 },
  forestDeep: { cap: 8, mix: [['huilang', 3], ['mozhu', 3], ['gumu', 1.2]], maxOf: { gumu: 2 }, tune: FT, nightLv: .5 },
  shrineWood: { cap: 6, mix: [['huilang', 2], ['zhuling', 2], ['qinghu', 2]], tune: FT, nightLv: .5, packMax: 2 },   // borders the 靈竹林: pairs, not packs of three
  den: { cap: 0, mix: [], boss: 'shanjun', bossAt: 'centre', bossRespawn: 'respawnDen', tune: FT },
  // [realms] hare meadows (RC-6: respawn 40 s); spawn points inside the town safe circle are allowed for mundane animals only
  meadowE: { cap: 7, mix: [['yetu', 1]], tune: { leash: 40, giveUp: 40, respawn: 40, minSpawnDist: 9 }, meadow: true },
  meadowW: { cap: 5, mix: [['yetu', 1]], tune: { leash: 40, giveUp: 40, respawn: 40, minSpawnDist: 6.5 }, meadow: true }
};
// meadow circles (kind 'meadow' zones): mundane animals may stand only inside (r + pad); flee targets are clamped to them
let MEAD = null;
const meadows = () => MEAD || (MEAD = (W.zones || []).filter(z => z.kind === 'meadow'));
function meadowAt(x, z, pad) { const L = meadows(); for (let i = 0; i < L.length; i++) { const m = L[i], r = m.r + (pad || 0); if ((x - m.x) * (x - m.x) + (z - m.z) * (z - m.z) < r * r) return m; } return null; }

// ===============================================================================================================
// C. ENEMY OBJECTS: spawn / remove / rewards
// ===============================================================================================================
const E = XX.enemies;              // shared array (contract)
const LIVE = [];                   // our own live enemies (lock-on provider returns this same array every scan)
const ZST = {};                    // zone id → {n, pending:[times], filled}
let nextId = 1, boss = null, bossDeadT = -1e9, inCombat = 0;
const BOSSES = {}, BOSS_DEAD = {};   // [XX route] zone id → live boss / death time (劍冢 and 虎嘯岩 each have one); `boss` = the engaged / nearest one

// [realms STEP 4] statsOf(type, p, elite): p = float power P (realms.md §7.2) — the integer curves are interpolated between
// floor(p) and ceil(p) (refPlayer stays cached per integer); exp = E(p) · (boss 12 | elite 2.5 | 1) · expMul
const lerpI = (f, p) => { const a = Math.floor(p), k = p - a; return k < 1e-6 ? f(a) : f(a) + (f(a + 1) - f(a)) * k; };
const expE = p => { const R = XX.realm; return R && R.E ? R.E(p) : 10 * Math.pow(max(1, p), 1.5); };
function statsOf(type, p, elite) {
  const t = typeof type === 'string' ? TYPES[type] : type; if (!t) return null;
  p = max(1, +p || 1); const lv = Math.round(p); elite = !!(elite || t.elite);
  if (t.mundane) return { lv, p, hp: t.fixedHp || 60, atk: 0, def: 0, mdef: 0, exp: 0, stones: 0 };
  const hp = Math.round(hpBase(p) * t.hp * (elite && !t.boss ? T.eliteHp : 1));
  const atk = lerpI(atkBase, p) * t.atk * (elite && !t.elite && !t.boss ? T.eliteAtk : 1);
  const exp = Math.round(expE(p) * (t.boss ? T.expBoss : elite ? T.expElite : 1) * (t.expMul || 1));
  const stones = Math.round((2 + p * .7) * (t.boss ? T.stonesBoss : elite ? T.stonesElite : 1));
  const df = lerpI(defBase, p);
  return { lv, p, hp, atk: +atk.toFixed(1), def: Math.round(df * t.def), mdef: Math.round(df * t.mdef), exp, stones };
}

// [integration] structures: stand on arch decks (altar dais, bridges, stepped flights) instead of clipping through them
const archY = (x, z, h) => { const A = XX.arch, g = A && A.groundAt; if (!g) return h; let a = null; try { a = g(x, z, h + 1.6); } catch (err) { a = null; } return a != null && a > h ? a : h; };
const feetY = (t, x, z) => { let h = hAt(x, z); if (t.swim && h < -.35) h = -.35; else h = archY(x, z, h); return h + (t.hover || 0); };
// spawn points must stay clear of buildings (XX.arch.buildings: {x,z,r})
function inBuilding(x, z, pad) { const A = XX.arch, B = A && A.buildings; if (!B) return false; for (let i = 0; i < B.length; i++) { const b = B[i], rr = (b.r || 2) + (pad || 0), dx = x - b.x, dz = z - b.z; if (dx * dx + dz * dz < rr * rr) return true; } return false; }
// can an enemy of type t stand at (x,z)? fromH = current terrain height (slope test), or null
function canStand(t, x, z, fromH, stepLen) {
  const h = hAt(x, z);
  if (!(h > -1e3)) return false;
  const cy = W.cloudSea ? W.cloudSea.y : -12;
  if (h < cy + 8 && !(h < .3 && h > -6 && W.isWater && W.isWater(x, z))) return false;    // abyss / under the clouds
  if (h < -.3 && !t.swim && !t.hover) return false;                                       // water
  if (h < -1.6 && !t.swim) return false;
  if (t.mundane) { if (!meadowAt(x, z, 1.5) || h < .8) return false; }                    // [realms] hares never leave their meadow (RC-5) nor step down its banks
  else if (W.isSafe && W.isSafe(x, z)) return false;                                      // sect grounds, stairs …
  const RF = W.route && W.route.face; if (RF && x >= RF.x0 - 2 && x <= RF.x1 + 2 && z >= RF.z0 - 6 && z <= RF.z1) return false;   // [XX route] monsters never set foot on the 千級天梯 face
  if (fromH != null) { const dh = h - fromH, lim = (t.hover ? 2.2 : 1.15) * (stepLen || .3) + .12; if (dh > lim || dh < -lim * 1.6) return false; }
  return true;
}

// [Wave A] 12 冠名屬性詞綴 + 8 成長階位（幼稚 → 年青 → 年老 → 精英 → 勇將 → 領袖 → 領主 → 王），同建模 CMF/大小/VFX 變化
const PREFIXES = {
  agile:   { id: 'agile',   label: '敏捷的',   hp: 0.92, atk: 0.95, def: 0.90, mdef: 0.90, spd: 1.28, atkSpd: 1.20, el: null,         status: null,                        regen: 0,     sa: 0, tint: [0.55, 1.00, 0.80, 0.36], em: 0.04, vfxCol: [0.55, 1.0, 0.82] },
  strong:  { id: 'strong',  label: '強壯的',   hp: 1.35, atk: 1.22, def: 1.10, mdef: 1.00, spd: 0.96, atkSpd: 1.00, el: null,         status: null,                        regen: 0,     sa: 1, tint: [0.85, 0.60, 0.40, 0.36], em: 0.02, vfxCol: [0.9, 0.7, 0.45] },
  armored: { id: 'armored', label: '堅甲的',   hp: 1.20, atk: 0.96, def: 1.50, mdef: 1.30, spd: 0.90, atkSpd: 0.95, el: 'earth',      status: null,                        regen: 0,     sa: 1, tint: [0.68, 0.72, 0.78, 0.42], em: 0.03, vfxCol: [0.75, 0.8, 0.86] },
  fierce:  { id: 'fierce',  label: '狂暴的',   hp: 1.10, atk: 1.32, def: 0.88, mdef: 0.90, spd: 1.10, atkSpd: 1.15, el: null,         status: null,                        regen: 0,     sa: 0, tint: [1.00, 0.30, 0.25, 0.44], em: 0.16, vfxCol: [1.0, 0.28, 0.22] },
  metal:   { id: 'metal',   label: '金屬性的', hp: 1.10, atk: 1.18, def: 1.25, mdef: 1.05, spd: 1.00, atkSpd: 1.05, el: 'metal',      status: ST('sword_wound', 0.35),   regen: 0,     sa: 0, tint: [1.00, 0.88, 0.44, 0.42], em: 0.16, vfxCol: [1.0, 0.9, 0.45] },
  wood:    { id: 'wood',    label: '木屬性的', hp: 1.18, atk: 1.02, def: 1.05, mdef: 1.10, spd: 1.00, atkSpd: 1.00, el: 'wood',       status: ST('root', 0.3, 1, 1.5),     regen: 0.015, sa: 0, tint: [0.40, 0.95, 0.50, 0.42], em: 0.10, vfxCol: [0.45, 0.95, 0.52] },
  water:   { id: 'water',   label: '水屬性的', hp: 1.12, atk: 1.04, def: 1.00, mdef: 1.25, spd: 1.02, atkSpd: 1.00, el: 'water',      status: ST('slow', 0.4, 1, 2.2),     regen: 0,     sa: 0, tint: [0.35, 0.72, 1.00, 0.42], em: 0.12, vfxCol: [0.4, 0.78, 1.0] },
  fire:    { id: 'fire',    label: '火屬性的', hp: 1.05, atk: 1.18, def: 0.96, mdef: 1.00, spd: 1.05, atkSpd: 1.05, el: 'fire',       status: ST('burn', 0.45),            regen: 0,     sa: 0, tint: [1.00, 0.42, 0.14, 0.46], em: 0.22, vfxCol: [1.0, 0.48, 0.16] },
  earth:   { id: 'earth',   label: '土屬性的', hp: 1.45, atk: 1.08, def: 1.30, mdef: 1.15, spd: 0.92, atkSpd: 0.95, el: 'earth',      status: ST('stun', 0.25, 1, 0.7),    regen: 0,     sa: 1, tint: [0.88, 0.70, 0.36, 0.42], em: 0.06, vfxCol: [0.86, 0.68, 0.35] },
  ice:     { id: 'ice',     label: '玄冰的',   hp: 1.08, atk: 1.12, def: 1.05, mdef: 1.30, spd: 0.98, atkSpd: 1.00, el: 'ice',        status: ST('frostbite', 0.5, 1),     regen: 0,     sa: 0, tint: [0.68, 0.92, 1.00, 0.48], em: 0.20, vfxCol: [0.72, 0.95, 1.0] },
  thunder: { id: 'thunder', label: '奔雷的',   hp: 1.02, atk: 1.20, def: 0.95, mdef: 1.05, spd: 1.18, atkSpd: 1.25, el: 'lightning',  status: ST('shock', 0.4),            regen: 0,     sa: 0, tint: [0.76, 0.54, 1.00, 0.44], em: 0.24, vfxCol: [0.78, 0.58, 1.0] },
  venom:   { id: 'venom',   label: '劇毒的',   hp: 1.05, atk: 1.08, def: 0.95, mdef: 1.12, spd: 1.04, atkSpd: 1.04, el: 'poison_yin', status: ST('poison', 0.6, 2),        regen: 0,     sa: 0, tint: [0.60, 0.28, 0.86, 0.44], em: 0.14, vfxCol: [0.66, 0.34, 0.9] }
};
const PREFIX_KEYS = Object.keys(PREFIXES);
const RANKS = [
  { idx: 0, name: '幼稚', sc: 0.72, hp: 0.65, atk: 0.72, def: 0.75, exp: 0.70, st: 0.6,  rim: 0,     sat: 0.90, crown: 0, col: '#cfd8dc' },
  { idx: 1, name: '年青', sc: 0.94, hp: 0.95, atk: 0.95, def: 0.95, exp: 1.00, st: 1.0,  rim: 0,     sat: 1.00, crown: 0, col: '#fff6e2' },
  { idx: 2, name: '年老', sc: 1.08, hp: 1.25, atk: 1.12, def: 1.20, exp: 1.35, st: 1.3,  rim: 0,     sat: 0.72, crown: 0, col: '#dcd2be' },
  { idx: 3, name: '精英', sc: 1.24, hp: 2.40, atk: 1.28, def: 1.30, exp: 2.40, st: 2.5,  rim: 0.75,  sat: 1.08, crown: 0, col: '#ffe28a' },
  { idx: 4, name: '勇將', sc: 1.38, hp: 3.60, atk: 1.45, def: 1.45, exp: 3.80, st: 4.0,  rim: 0.95,  sat: 1.12, crown: 1, col: '#ffb46b' },
  { idx: 5, name: '領袖', sc: 1.54, hp: 5.20, atk: 1.65, def: 1.60, exp: 5.50, st: 6.0,  rim: -0.90, sat: 1.15, crown: 1, col: '#d59bff' },
  { idx: 6, name: '領主', sc: 1.72, hp: 7.50, atk: 1.88, def: 1.75, exp: 8.50, st: 10.0, rim: -1.10, sat: 1.18, crown: 2, col: '#ff85c0' },
  { idx: 7, name: '王',   sc: 2.00, hp: 11.5, atk: 2.15, def: 1.95, exp: 14.0, st: 18.0, rim: 1.25,  sat: 1.22, crown: 3, col: '#ff6252' }
];
function pickRankIdx(rankBoost, forceElite) {
  if (forceElite) return 3;
  const b = clamp(+rankBoost || 0, 0, 1.5);
  const w = [
    Math.max(4, 18 - b * 8),    // 0 幼稚
    Math.max(10, 36 - b * 10),  // 1 年青
    22,                          // 2 年老
    12 + b * 6,                  // 3 精英
    6 + b * 5,                   // 4 勇將
    3 + b * 3.5,                 // 5 領袖
    1.2 + b * 2.2,               // 6 領主
    0.35 + b * 1.1               // 7 王
  ];
  let tot = 0; for (let i = 0; i < w.length; i++) tot += w[i];
  let r = rnd() * tot;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
  return 1;
}
function resolvePrefix(p) {
  if (!p) return null;
  if (typeof p === 'object') return p.id ? (PREFIXES[p.id] || p) : null;
  return PREFIXES[p] || null;
}

function spawn(type, x, z, o) {
  const t = TYPES[type]; if (!t) return null;
  o = o || {};
  const p = max(1, +(o.p != null ? o.p : o.lv) || 1), lv = Math.round(p);
  const auraFx = (XX.aura && XX.aura.effects && !t.mundane) ? XX.aura.effects(x, z) : { mobPowMul: 1, mobExpMul: 1, rankBoost: 0 };
  const mutate = !t.mundane && (!t.boss || o.rank != null || o.prefix != null);
  const rankIdx = mutate
    ? clamp(o.rank != null ? (o.rank | 0) : (t.elite ? max(3, pickRankIdx(auraFx.rankBoost, false)) : pickRankIdx(auraFx.rankBoost, !!o.elite)), 0, 7)
    : (t.boss ? 6 : 1);
  const rk = RANKS[rankIdx];
  let pref = null;
  if (mutate) {
    if (o.prefix === false || o.prefix === 'none') pref = null;
    else if (o.prefix != null) pref = resolvePrefix(o.prefix);
    else if (rankIdx >= 3 || rnd() < 0.55) pref = PREFIXES[PREFIX_KEYS[Math.floor(rnd() * PREFIX_KEYS.length)]];
  }
  const elite = !t.mundane && (!!o.elite || !!t.elite || rankIdx >= 3);
  const st = statsOf(t, p, false); // 基線數值再疊加階位、詞綴與靈氣倍率，避免重複套用舊 elite 4x
  const powM = auraFx.mobPowMul || 1;
  const sc = (o.scale || 1) * (t.mundane || (t.boss && o.rank == null) ? 1 : rk.sc);
  const hpMul = mutate ? rk.hp * (pref ? pref.hp : 1) * powM : (t.boss ? 1 : 1);
  const atkMul = mutate ? rk.atk * (pref ? pref.atk : 1) * powM : (t.boss ? 1 : 1);
  const defMul = mutate ? rk.def * (pref ? pref.def : 1) * (1 + (powM - 1) * 0.5) : 1;
  const mdefMul = mutate ? rk.def * (pref ? pref.mdef : 1) * (1 + (powM - 1) * 0.5) : 1;
  const el = (pref && pref.el) || t.element;
  const dispName = t.mundane ? t.name : (t.boss && o.rank == null && !pref ? t.name : ((pref ? pref.label : '') + rk.name + t.name));
  const cmf = mutate ? {
    tint: pref ? pref.tint : null,
    sat: rk.sat,
    em: pref ? pref.em : 0,
    rim: rk.rim,
    crown: rk.crown,
    vfxCol: pref ? pref.vfxCol : (el && EL_COL[el] ? EL_COL[el] : [1, 0.88, 0.55])
  } : null;

  const e = {
    id: 'e' + (nextId++), type, T: t, name: dispName, title: t.title || '', lv, kind: 'enemy',
    x, y: feetY(t, x, z), z, yaw: o.yaw != null ? o.yaw : rnd() * TAU, r: t.r * sc, h: t.h * sc, sc,
    hp: Math.max(1, Math.round(st.hp * hpMul)), hpMax: Math.max(1, Math.round(st.hp * hpMul)),
    atk: +(st.atk * atkMul).toFixed(1), def: Math.round(st.def * defMul), mdef: Math.round(st.mdef * mdefMul),
    exp: Math.max(0, Math.round(st.exp * (mutate ? rk.exp : 1))), stones: Math.max(0, Math.round(st.stones * (mutate ? rk.st : 1))),
    alive: true, elite, boss: !!t.boss, statuses: [], element: el,
    sa: max(t.sa || 0, rankIdx >= 6 ? 2 : 0, pref ? pref.sa : 0),
    noKb: !!t.boss || rankIdx >= 6, ccImmune: !!t.boss || rankIdx >= 7,
    reach: t.r * sc + (t.boss ? 3 : 1.5), atkable: true, top: 0,
    // prefix / rank / CMF metadata
    prefix: pref ? pref.id : null, prefixLabel: pref ? pref.label : '', prefixStatus: pref ? pref.status : null,
    regenPct: pref ? pref.regen : 0, speedMul: pref ? pref.spd : 1, atkSpdMul: pref ? pref.atkSpd : 1,
    rank: rankIdx, rankName: rk.name, rankCol: rk.col, cmf, vfxT: rnd() * 0.4,
    // AI
    state: 'idle', stT: 0, idleDur: 1 + rnd() * 4, hx: x, hz: z, tx: x, tz: z, zone: o.zone || null, aggro: false, aggroT: 0, noAggroT: 0,
    cds: new Float64Array(t.attacks.length), cdG: 0, cur: null, strike: null, strikes: null, ax: 0, az: 0, ayaw: 0, sx: 0, sz: 0, chain: 0,
    slot: rnd() * TAU, side: rnd() < .5 ? -1 : 1, stuck: 0, lodAcc: 0, passive: !!o.passive, summon: !!o.summon, owner: o.owner || null,
    phase: 1, phaseT: 0, enrage: 0, cx: x, cz: z, arenaR: 0,
    // anim
    ph: rnd() * 10, mv: 0, air: 0, fl: 0, seed: rnd(), bornT: now(), dieT: -1, kvx: 0, kvz: 0, hitT: -9, dist: 999, vis: false,
    onHit: onHit, onDeath: onDeath,
    yao: !t.mundane, mundane: !!t.mundane,
    p, rl: null
  };
  try { const RL = XX.realm; if (RL && RL.ready && RL.label && !t.mundane) e.rl = RL.label(p).text; } catch (err) { /* realm */ }
  e.top = e.y + e.h;
  Object.defineProperty(e, 'homeX', { get() { return this.hx; }, enumerable: false, configurable: true });
  Object.defineProperty(e, 'homeZ', { get() { return this.hz; }, enumerable: false, configurable: true });
  const zt = o.zone && ZPOP[o.zone] && ZPOP[o.zone].tune; if (zt) { e.leash = zt.leash; e.giveUp = zt.giveUp; e.respawnT = zt.respawn; e.forest = !!zt.forest; }
  E.push(e); LIVE.push(e);
  if (e.zone && ZST[e.zone]) ZST[e.zone].n++;
  if (t.boss) { boss = e; BOSSES[o.zone || '_'] = e; e.bossZone = o.zone || '_'; }
  if (mutate && rankIdx === 7 && XX.ui && XX.ui.toast) {
    try { XX.ui.toast('【妖王現世】' + dispName + ' 降臨！擊敗可得豐厚修為與靈石。'); } catch (err) { /* hud */ }
  }
  XX.emit('enemySpawn', e);
  return e;
}
function unlist(e) { let i = LIVE.indexOf(e); if (i >= 0) LIVE.splice(i, 1); if (e.zone && ZST[e.zone] && !e._unz) { e._unz = true; ZST[e.zone].n = max(0, ZST[e.zone].n - 1); } }
function remove(e) {                         // silent removal (despawn); no reward
  cancelAttack(e); e.alive = false; e.dead = true; e.hp = 0; unlist(e);
  const i = E.indexOf(e); if (i >= 0) E.splice(i, 1);
  if (boss === e) boss = null;
  if (e.bossZone && BOSSES[e.bossZone] === e) delete BOSSES[e.bossZone];
}
function clearAll() { for (let i = E.length - 1; i >= 0; i--) if (E[i] && E[i].T && E[i].onDeath === onDeath) remove(E[i]); for (const k in ZST) { ZST[k].n = 0; ZST[k].pending.length = 0; ZST[k].filled = false; } inCombat = 0; }

function onHit(dealt, info) {                // called by combat.damageEnemy (this = enemy)
  const e = this; if (!e.alive && e.hp > 0) return;
  e.fl = min(1, e.fl + (info && info.dot ? .15 : .7));
  if (e.state === 'return') { if (e.noAggroT <= 0 && playerValid(e, T.giveUp)) setAggro(e, true); }
  else if (!e.aggro && !e.passive) setAggro(e, true);
  if (e.state === 'windup' && !e.boss && !e.elite && !(e.sa >= 2) && info && !info.dot && dealt >= e.hpMax * T.staggerPct) { cancelAttack(e); e.state = 'recover'; e.stT = 0; e.recDur = .45; e.cdG = now() + .5; }
  if (e.boss) bossCheckPhase(e);
}
function onDeath(o) {
  const e = this;
  cancelAttack(e); e.state = 'dead'; e.dieT = 0; e.aggro = false; unlist(e);
  if (o && o.noReward) return;
  if (e.mundane) {                            // [realms] 野兔: 修為 from the realm (src 'hare', RC-1), no 靈石
    let g = 0; try { const R = XX.realm; if (R && R.ready) g = R.gain(R.hareXp ? R.hareXp() : 4, 'hare'); } catch (err) { XX.logErr('enemies.hare', err); }
    e.expGiven = g; e.stonesGiven = 0;
    try { if (g > 0) XX.ui.floatText(e.x, e.y + e.h + .5, e.z, '修為 +' + g, '#d9c8ff', .85); } catch (err) { /* hud */ }
    const zh = e.zone && ZST[e.zone]; if (zh) zh.pending.push(now() + (e.respawnT || T.respawn) * (.8 + rnd() * .4));
    return;
  }
  const RL = XX.realm && XX.realm.ready ? XX.realm : null, pe = RL ? RL.P() : (PL.lv || 1);
  let f = 1; const d = (e.p || e.lv) - pe; f = d >= 0 ? 1 + .06 * min(d, 5) : max(.1, 1 + .12 * d);
  const auraExp = (XX.aura && XX.aura.effects) ? (XX.aura.effects(e.x, e.z).mobExpMul || 1) : 1;
  const partyExp = (XX.social && XX.social.partyExpMult) ? (XX.social.partyExpMult() || 1) : 1;
  const ex = Math.round(e.exp * f * auraExp * partyExp * (e.summon ? .25 : 1));
  const stn = e.summon ? 0 : Math.round(e.stones * (0.7 + rnd() * 0.6) * Math.min(2.5, Math.max(0.7, auraExp)));
  e.expGiven = ex; e.stonesGiven = stn;
  let exS = ex; try { if (ex > 0) { const g = RL ? RL.gain(ex, e.boss ? 'boss' : 'kill') : C.gainExp(ex); if (!(g > 0)) exS = 0; else if (RL) exS = g; } if (stn > 0 && C.addStones) C.addStones(stn); else if (stn > 0) PL.stones = (PL.stones || 0) + stn; } catch (err) { XX.logErr('enemies.reward', err); }
  try { if (stn > 0) XX.ui.floatText(e.x, e.y + e.h * .6, e.z, '靈石 +' + stn, '#ffe9a0', .85); if (exS > 0) XX.ui.floatText(e.x, e.y + e.h * .6 + .45, e.z, '修為 +' + exS, '#d9c8ff', .85); } catch (err) { /* hud missing */ }
  const zs = e.zone && ZST[e.zone]; if (zs && !e.summon && !e.boss) zs.pending.push(now() + (e.elite ? max(T.respawnElite, e.respawnT || 0) : (e.respawnT || T.respawn)) * (.8 + rnd() * .4));
  if (e.boss) bossDied(e);
  if (typeof spawnPart === 'function') deathMotes(e, 10);
}
const EL_COL = { poison_yin: [.6, .95, .45], wood: [.5, 1, .6], fire: [1, .6, .25], earth: [1, .82, .5], water: [.5, .8, 1], ice: [.75, .95, 1], metal: [1, .95, .7], physical: [1, .95, .9] };
function deathMotes(e, n) {
  const q = typeof qName === 'string' && qName === 'low' ? .5 : 1; n = Math.round(n * q * (e.boss ? 3 : e.elite ? 1.6 : 1));
  if (typeof parts !== 'undefined' && parts.length > 2600) return;
  const c = EL_COL[e.element] || EL_COL.physical, L = [.9, .78, 1];
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, rr = rnd() * e.r * 1.1, col = rnd() < .5 ? c : L;
    spawnPart(e.x + cos(a) * rr, e.y + rnd() * e.h * .9, e.z + sin(a) * rr, cos(a) * .35, .5 + rnd() * 1.2, sin(a) * .35, col, .05 + rnd() * .05, 1, 1 + rnd() * 1.1, 5);
    const p = parts[parts.length - 1]; if (p) p.g = -.9 - rnd() * .8;
  }
}

// ===============================================================================================================
// D. AI
// ===============================================================================================================
function playerValid(e, range) {
  if (PL.dead || XX.state === 'dead') return false;
  if (W.isSafe && W.isSafe(P.x, P.z)) return false;
  if (abs(P.y - e.y) > 9) return false;
  return e.dist <= range;
}
function setAggro(e, assist) {
  if (e.aggro || e.passive || !e.alive) return;
  e.aggro = true; e.aggroT = now(); inCombat++; if (e.state === 'idle' || e.state === 'wander' || e.state === 'return') { e.state = 'chase'; e.stT = 0; }
  e.cdG = max(e.cdG, now() + .3 + rnd() * .5);
  XX.emit('enemyAggro', e);
  if (e.boss) bossEngage(e);
  if (assist) for (let i = 0; i < LIVE.length; i++) {
    const o = LIVE[i];
    if (o !== e && o.alive && !o.aggro && !o.passive && o.state !== 'return' && (o.type === e.type || o.T.assist || o.owner === e || e.owner === o) && hyp(o.x - e.x, o.z - e.z) < T.assistR) setAggro(o, false);
  }
}
function cancelAttack(e) {
  if (e.strike) { try { e.strike.cancel(); } catch (err) { } e.strike = null; }
  if (e.strikes) { for (const s of e.strikes) { try { s.cancel(); } catch (err) { } } e.strikes = null; }
  e.cur = null; e.air = 0; e.chain = 0;
}
function turnTo(e, yaw, dt, rate) { const d = angd(e.yaw, yaw); e.yaw += clamp(d, -rate * dt, rate * dt); }
function angd(a, b) { let d = (b - a) % TAU; if (d > PI) d -= TAU; else if (d < -PI) d += TAU; return d; }

function moveToward(e, gx, gz, speed, dt, noTurn) {
  let dx = gx - e.x, dz = gz - e.z; const d = hyp(dx, dz); if (d < .06) return false; dx /= d; dz /= d;
  const sp = speed * (e.speedMul || 1) * (e.slowMul != null ? e.slowMul : 1) * (now() < e.enrage ? 1.15 : 1), st = min(d, sp * dt); if (!(st > 0)) return false;
  const t = e.T, h0 = hAt(e.x, e.z), probe = max(st, .4);
  let ok = false, nx = 0, nz = 0;
  for (let k = 0; k < 5; k++) {
    const a = k === 0 ? 0 : ((k & 1) ? 1 : -1) * e.side * (k < 3 ? .85 : 1.55), c = cos(a), s = sin(a), ax = dx * c - dz * s, az = dx * s + dz * c;
    if (canStand(t, e.x + ax * probe, e.z + az * probe, h0, probe)) { nx = e.x + ax * st; nz = e.z + az * st; dx = ax; dz = az; ok = true; if (k > 2) e.side = -e.side; break; }
  }
  if (!ok) { e.stuck += dt; return false; }
  e.x = nx; e.z = nz; e.stuck = 0; e.mvT = clamp(sp / max(1, t.speed), .35, 1.2); e.ph += st * t.stride;
  if (!noTurn) turnTo(e, Math.atan2(dx, dz), dt, 10);
  if (e.dist < 45 && XX.collide && !t.hover) { try { XX.collide(e, e.r * .8); } catch (err) { } }
  return true;
}

const CAND = new Float32Array(8);
function pickAttack(e) {
  const A = e.T.attacks, tm = now(); let tot = 0;
  for (let i = 0; i < A.length; i++) {
    const a = A[i]; CAND[i] = 0;
    if (tm < e.cds[i] || (a.lvMin && e.lv < a.lvMin) || (a.ph && e.phase < a.ph) || (a.cast && e.silenced)) continue;
    if (e.dist < a.min || e.dist > a.max * (a.shape === 'shot' ? 1 : e.sc) + (a.shape === 'cone' || a.at === 'self' ? .3 : 0)) continue;
    if ((a.shape === 'dash' || a.shape === 'leap') && e.rooted) continue;
    if (a.shape === 'summon' && countSummons(e) >= 3) continue;
    if (a.howl && !packNear(e)) continue;
    CAND[i] = a.w8; tot += a.w8;
  }
  if (!(tot > 0)) return null;
  let r = rnd() * tot;
  for (let i = 0; i < A.length; i++) { if (CAND[i] > 0) { r -= CAND[i]; if (r <= 0) return A[i]; } }
  return null;
}
const packNear = e => { for (let i = 0; i < LIVE.length; i++) { const o = LIVE[i]; if (o !== e && o.type === e.type && o.aggro && hyp(o.x - e.x, o.z - e.z) < 14) return true; } return false; };
const countSummons = e => { let n = 0; for (let i = 0; i < LIVE.length; i++) if (LIVE[i].owner === e && LIVE[i].alive) n++; return n; };
const HASTE = [1, 1, .88, .76];

function startAttack(e, a, quick) {
  const tm = now(), t = e.T, i = t.attacks.indexOf(a), s = e.sc, haste = (e.boss ? HASTE[e.phase] || 1 : 1) / (e.atkSpdMul || 1);
  if (i >= 0) e.cds[i] = tm + a.cd * haste * (.9 + rnd() * .25);
  e.cur = a; e.state = 'windup'; e.stT = 0; e.windDur = a.wind * haste * (quick ? .62 : 1); e.actDur = a.act; e.recDur = a.rec * haste;
  const yaw = Math.atan2(P.x - e.x, P.z - e.z); e.ayaw = yaw; e.sx = e.x; e.sz = e.z; e.ax = e.x; e.az = e.z;
  const dmg = e.atk * a.mult * (tm < e.enrage ? 1.2 : 1), el = a.element || e.element, fx = sin(yaw), fz = cos(yaw);
  const base = { from: e, dmg, element: el, kb: a.kb || 0, status: a.status || e.prefixStatus || undefined, delay: e.windDur };
  try {
    switch (a.shape) {
      case 'cone': e.strike = C.enemyStrike(Object.assign(base, { shape: 'cone', x: e.x, z: e.z, yaw, r: a.r * s, angle: a.angle })); break;
      case 'line': e.strike = C.enemyStrike(Object.assign(base, { shape: 'line', x: e.x, z: e.z, yaw, len: a.len * s, w: a.w * s })); break;
      case 'dash': {
        let L = 0; const want = min(a.len * s, e.dist + 3.5), h0 = hAt(e.x, e.z); let hp = h0;
        while (L < want) { const nl = L + .8, x = e.x + fx * nl, z = e.z + fz * nl; if (!canStand(t, x, z, hp, .8)) break; if (e.boss && e.arenaR && hyp(x - e.cx, z - e.cz) > e.arenaR - 1) break; hp = hAt(x, z); L = nl; }
        e.ax = e.x + fx * L; e.az = e.z + fz * L;
        e.strike = C.enemyStrike(Object.assign(base, { shape: 'line', x: e.x, z: e.z, yaw, len: L + e.r + .8, w: a.w * s }));
        if (!quick && a.chain) e.chain = a.chain[e.phase] || 0;
        break;
      }
      case 'circle': {
        let x = e.x, z = e.z;
        if (a.at === 'player') { x = P.x + (P.vx || 0) * .25; z = P.z + (P.vz || 0) * .25; }
        e.ax = x; e.az = z;
        e.strike = C.enemyStrike(Object.assign(base, { shape: 'circle', x, z, r: a.r * s }));
        break;
      }
      case 'leap': {
        let k = min(1, (a.max * s) / max(e.dist, .1)), x = e.x + (P.x - e.x) * k * .92, z = e.z + (P.z - e.z) * k * .92;
        if (!canStand(t, x, z, null)) { x = e.x; z = e.z; }
        e.ax = x; e.az = z;
        e.strike = C.enemyStrike(Object.assign(base, { shape: 'circle', x, z, r: a.r * s }));
        break;
      }
      case 'shot': {
        const n = a.n || 1, F = XX.fx;
        if (F && F.telegraph) e.strike = n > 1
          ? F.telegraph({ shape: 'cone', x: e.x, z: e.z, yaw, r: min(a.max, e.dist + 3), angle: (a.spread || .2) * (n - 1) * 57.3 + 14, dur: e.windDur, element: el, a: .7 })
          : F.telegraph({ shape: 'line', x: e.x, z: e.z, yaw, len: min(a.max + 2, e.dist + 2.5), w: .7, dur: e.windDur, element: el, a: .7 });
        break;
      }
      case 'rain': case 'rings': case 'summon': bossCast(e, a, base); break;
      case 'vines': {       // [XX route] 古木精: three root circles on and around the player
        e.strikes = []; const n = a.n || 3, off = rnd() * TAU;
        for (let k = 0; k < n; k++) { const rr = k ? 2.6 : 0, ang = off + k * TAU / max(1, n - 1), x = P.x + (P.vx || 0) * .3 + sin(ang) * rr, z = P.z + (P.vz || 0) * .3 + cos(ang) * rr;
          e.strikes.push(C.enemyStrike(Object.assign({}, base, { shape: 'circle', x, z, r: a.r, delay: e.windDur + k * .18 }))); }
        break;
      }
      default: break;
    }
  } catch (err) { XX.logErr('enemies.attack', err); }
  e.cdG = tm + e.windDur + a.act + e.recDur + (e.boss ? .55 * haste : .3 + rnd() * .5);
}

function doStrike(e, a) {
  const yaw = e.ayaw, s = e.sc, F = XX.fx;
  try {
    if (a.shape === 'shot' && F && F.enemyShot) {
      const n = a.n || 1, ox = e.x + sin(yaw) * e.r * .8, oz = e.z + cos(yaw) * e.r * .8, oy = e.y + e.h * (e.T.hover ? .5 : .68);
      const y0 = Math.atan2(P.x - ox, P.z - oz), D = max(4, hyp(P.x - ox, P.z - oz)), dmg = e.atk * a.mult * (now() < e.enrage ? 1.2 : 1);
      for (let i = 0; i < n; i++) {
        const ang = y0 + (i - (n - 1) / 2) * (a.spread || 0);
        F.enemyShot({ x: ox, y: oy, z: oz, tx: ox + sin(ang) * D, ty: P.y + 1, tz: oz + cos(ang) * D, speed: a.speed || 12, dmg, element: a.element || e.element, r: .45, homing: !!a.homing, range: a.max + 10, kb: a.kb || 0, status: a.status || undefined, from: e, style: a.style || 'orb' });
      }
    } else if (a.howl) {
      for (let i = 0; i < LIVE.length; i++) { const o = LIVE[i]; if (o.type === e.type && hyp(o.x - e.x, o.z - e.z) < 14) o.enrage = now() + 8; }
      if (F && F.ring) F.ring({ x: e.x, y: e.y + .1, z: e.z, r: 5, element: 'fire', dur: .6 });
      try { XX.ui.floatText(e.x, e.top + .3, e.z, '嗥叫', '#ff9a55', 1); } catch (err) { }
    } else if (a.shape === 'summon') bossSummon(e, a);
    if (a.shake && e.dist < 22 && typeof HIT !== 'undefined') { HIT.shake = max(HIT.shake || 0, a.shake * (1 - e.dist / 30)); if (typeof rings !== 'undefined' && a.shape === 'circle') rings.push({ x: e.ax, z: e.az, R: 0, str: 1.2, speed: 20, max: a.r * s + 4 }); }
  } catch (err) { XX.logErr('enemies.strike', err); }
}

function startReturn(e) {
  cancelAttack(e); e.aggro = false; e.state = 'return'; e.stT = 0; e.noAggroT = 1.6;
  if (e.boss) bossReset(e);
  if (e.summon) { e.hp = 0; e.alive = false; onDeath.call(e, { noReward: true }); }
}

function think(e, dt) {
  const t = e.T, tm = now();
  if (e.fl > 0) e.fl = max(0, e.fl - dt * 4.5);
  // [XX route] 古木精 regrows in sunlit clearings (day, not hit for 3 s)
  if (t.regenSun && !NIGHT && e.hp < e.hpMax && XX.time - (e.hitT || -9) > 3 && inClearing(e.x, e.z)) { e.hp = min(e.hpMax, e.hp + e.hpMax * t.regenSun * dt); if (rnd() < dt * 3 && typeof spawnPart === 'function') spawnPart(e.x + (rnd() - .5) * 1.4, e.y + rnd() * 2.4, e.z + (rnd() - .5) * 1.4, 0, .6, 0, [.6, 1, .55], .05, 1, 1.2, 5); }
  if (e.regenPct > 0 && e.hp < e.hpMax && e.alive) e.hp = min(e.hpMax, e.hp + e.hpMax * e.regenPct * dt);
  if (e.cmf && (e.rank >= 4 || e.prefix) && e.dist < 35 && typeof spawnPart === 'function') {
    e.vfxT = (e.vfxT || 0) - dt;
    if (e.vfxT <= 0) {
      e.vfxT = e.rank >= 7 ? 0.16 : e.rank >= 5 ? 0.24 : 0.36;
      const vc = e.cmf.vfxCol || [1, 0.85, 0.45], a = rnd() * TAU, rr = e.r * (0.65 + rnd() * 0.55);
      spawnPart(e.x + cos(a) * rr, e.y + rnd() * e.h * 0.85, e.z + sin(a) * rr, cos(a) * 0.2, 0.55 + rnd() * 0.8, sin(a) * 0.2, vc, e.rank >= 7 ? 0.11 : 0.065, 0.75, 0.7, 5);
    }
  }
  if (e.noAggroT > 0) e.noAggroT -= dt;
  e.mvT = 0;
  if (e.cc) {                                                   // stun / freeze: nothing happens, wind-ups are lost
    if (e.state === 'windup' || e.state === 'strike') { cancelAttack(e); e.state = e.aggro ? 'chase' : 'idle'; e.stT = 0; e.cdG = tm + .6; }
    e.mv += (0 - e.mv) * min(1, dt * 8); settle(e); return;
  }
  const kb = !!(e.kvx || e.kvz);
  if (t.mundane) { thinkHare(e, dt, kb); e.mv += (e.mvT - e.mv) * min(1, dt * 8); settle(e); return; }
  switch (e.state) {
    case 'idle':
      e.stT += dt;
      if (e.dist > T.despawnDist && !e.boss) { remove(e); return; }
      if (lookForPlayer(e)) break;
      if (e.stT > e.idleDur && !e.boss && !kb) {
        const a = rnd() * TAU, d = 2 + rnd() * 6, x = e.hx + cos(a) * d, z = e.hz + sin(a) * d;
        if (canStand(t, x, z, null)) { e.tx = x; e.tz = z; e.state = 'wander'; e.stT = 0; } else e.stT = 0;
      }
      break;
    case 'wander':
      e.stT += dt;
      if (lookForPlayer(e)) break;
      if (kb || e.rooted) break;
      if (!moveToward(e, e.tx, e.tz, t.speed * (t.hop ? .5 : .32), dt) || e.stT > 9 || hyp(e.tx - e.x, e.tz - e.z) < .4) { e.state = 'idle'; e.stT = 0; e.idleDur = 1.5 + rnd() * 5; }
      break;
    case 'chase': {
      e.stT += dt;
      if (e.boss) { if (!playerValid(e, 70) || hyp(P.x - e.cx, P.z - e.cz) > (e.arenaR || 24) + 16) { startReturn(e); break; } }
      else if (!playerValid(e, e.giveUp || T.giveUp) || hyp(e.x - e.hx, e.z - e.hz) > (e.leash || T.leash)) { startReturn(e); break; }
      if (!kb && tm >= e.cdG) { const a = pickAttack(e); if (a) { startAttack(e, a); break; } }
      const face = Math.atan2(P.x - e.x, P.z - e.z);
      if (!kb && !e.rooted) {
        const dx = (P.x - e.x) / max(e.dist, .01), dz = (P.z - e.z) / max(e.dist, .01);
        if (t.keep) {
          if (e.dist < t.keep[0]) moveToward(e, e.x - dx * 4 + dz * e.side * 2, e.z - dz * 4 - dx * e.side * 2, t.speed * .85, dt, true);
          else if (e.dist > t.keep[1]) moveToward(e, P.x, P.z, t.speed, dt, true);
          else { if (!moveToward(e, e.x + dz * e.side * 3, e.z - dx * e.side * 3, t.speed * .3, dt, true)) e.side = -e.side; if (rnd() < dt * .25) e.side = -e.side; }
          turnTo(e, face, dt, 8);
        } else {
          const reach = (t.reach || 1.8) * e.sc;
          if (e.dist > reach) {
            const k = e.dist > reach * 2.2 ? .55 : .2, ox = sin(e.slot) * reach * k * 2, oz = cos(e.slot) * reach * k * 2;
            let gx = P.x + ox, gz = P.z + oz;
            if (e.boss && e.arenaR) { const hd = hyp(gx - e.cx, gz - e.cz), lim = e.arenaR - 2; if (hd > lim) { gx = e.cx + (gx - e.cx) * lim / hd; gz = e.cz + (gz - e.cz) * lim / hd; } }
            if (!moveToward(e, gx, gz, t.speed, dt, e.dist < reach * 1.6) && e.stuck > 2.5 && !e.boss) { startReturn(e); break; }
            if (e.dist < reach * 1.6) turnTo(e, face, dt, 9);
          } else turnTo(e, face, dt, 9);
        }
      } else turnTo(e, face, dt, 6);
      break;
    }
    case 'windup': {
      const a = e.cur; if (!a) { e.state = 'chase'; break; }
      e.stT += dt; turnTo(e, e.ayaw, dt, 14);
      if (a.shape === 'leap') { const p = clamp((e.stT / e.windDur - .3) / .7, 0, 1); if (p > 0) { e.x = lerp(e.sx, e.ax, p); e.z = lerp(e.sz, e.az, p); e.air = sin(p * PI) * 2.4 * e.sc; } }
      if (e.stT >= e.windDur) { e.air = 0; doStrike(e, a); e.state = 'strike'; e.stT = 0; }
      break;
    }
    case 'strike': {
      const a = e.cur; if (!a) { e.state = 'chase'; break; }
      e.stT += dt; const p = min(1, e.stT / e.actDur);
      if (a.shape === 'dash') { const q = sst(0, 1, p); e.x = lerp(e.sx, e.ax, q); e.z = lerp(e.sz, e.az, q); e.mvT = 1.2; e.ph += dt * 22; }
      else if (a.lunge && !kb && !e.rooted && e.dist > e.r + .7) { const st = a.lunge * e.sc * dt / e.actDur, x = e.x + sin(e.yaw) * st, z = e.z + cos(e.yaw) * st; if (canStand(t, x, z, hAt(e.x, e.z), max(st, .3))) { e.x = x; e.z = z; } }
      if (p >= 1) {
        if (e.chain > 0 && e.boss && playerValid(e, 60)) { e.chain--; e.strike = null; startAttack(e, a, true); e.cds[t.attacks.indexOf(a)] = tm + a.cd; break; }
        e.state = 'recover'; e.stT = 0;
      }
      break;
    }
    case 'recover':
      e.stT += dt;
      if (e.stT >= (e.recDur || .4)) { e.cur = null; e.strike = null; e.strikes = null; e.state = e.aggro ? 'chase' : 'idle'; e.stT = 0; }
      break;
    case 'phase':
      e.stT += dt; e.invuln = 1;
      if (e.stT >= 1.6) { e.invuln = 0; e.state = 'chase'; e.stT = 0; e.cdG = tm + .25; }
      break;
    case 'return': {
      e.stT += dt;
      e.hp = min(e.hpMax, e.hp + e.hpMax * T.resetHeal * dt);
      const d = hyp(e.hx - e.x, e.hz - e.z);
      if (d < 1 || e.stT > 14) { if (d >= 1) { e.x = e.hx; e.z = e.hz; } e.state = 'idle'; e.stT = 0; e.hp = e.hpMax; e.idleDur = 1 + rnd() * 3; break; }
      if (!kb && !e.rooted) { if (!moveToward(e, e.hx, e.hz, t.speed * 1.5, dt) && e.stuck > 1.5) { e.x = e.hx; e.z = e.hz; } }
      break;
    }
    default: e.state = 'idle';
  }
  e.mv += (e.mvT - e.mv) * min(1, dt * 8);
  settle(e);
}
// [realms] 野兔 (§3.1): idle / nibble / short hops; on a hit or the player within 5 m: 6–9 m zig-zag hops away (clamped to the
// meadow by canStand), calm again after 2 s beyond 7 m
function thinkHare(e, dt, kb) {
  const t = e.T, near = e.dist < 5 && !PL.dead, hit = now() - (e.hitT || -9) < .25;
  if (e.state !== 'flee' && (near || hit)) { e.state = 'flee'; e.stT = 0; e.calm = 0; e.hopT = 0; }
  if (e.state === 'flee') {
    e.stT += dt; e.hopT -= dt;
    e.calm = e.dist > 7 ? (e.calm || 0) + dt : 0;
    if (e.calm > 2) { e.state = 'idle'; e.stT = 0; e.idleDur = 1 + rnd() * 3; return; }
    if (e.hopT <= 0 || hyp(e.tx - e.x, e.tz - e.z) < .4) {      // next zig-zag hop: away from the player ± 50°
      e.hopT = .3 + rnd() * .35; const away = Math.atan2(e.x - P.x, e.z - P.z) + (rnd() - .5) * 1.75, d = 6 + rnd() * 3;
      let x = e.x + sin(away) * d, z = e.z + cos(away) * d; const m = meadowAt(e.x, e.z, 4) || meadowAt(e.hx, e.hz, 4);
      if (m) { const dx = x - m.x, dz = z - m.z, l = hyp(dx, dz), lim = m.r; if (l > lim) { x = m.x + dx / l * lim; z = m.z + dz / l * lim; } }
      if (!canStand(t, x, z, null)) { x = e.x + (m ? (m.x - e.x) * .5 : 0); z = e.z + (m ? (m.z - e.z) * .5 : 0); }   // a bank / the town wall: double back toward the middle
      e.tx = x; e.tz = z;
    }
    if (!kb && !e.rooted && !moveToward(e, e.tx, e.tz, t.speed, dt)) e.hopT = 0;
    return;
  }
  e.stT += dt;
  if (e.dist > T.despawnDist) { remove(e); return; }
  if (e.state === 'wander') {
    if (kb || e.rooted) return;
    if (!moveToward(e, e.tx, e.tz, t.speed * .35, dt) || e.stT > 6 || hyp(e.tx - e.x, e.tz - e.z) < .3) { e.state = 'idle'; e.stT = 0; e.idleDur = 1.5 + rnd() * 4; }
    return;
  }
  e.state = 'idle';
  if (e.stT > e.idleDur && !kb) { const a = rnd() * TAU, d = 1.5 + rnd() * 4, x = e.x + cos(a) * d, z = e.z + sin(a) * d; if (canStand(t, x, z, null)) { e.tx = x; e.tz = z; e.state = 'wander'; } e.stT = 0; }
}
function lookForPlayer(e) {
  if (e.passive || e.noAggroT > 0) return false;
  if (inCombat >= T.aggroCap) return false;                    // [XX route] hard cap: new proximity aggro waits
  let r = e.T.aggro * (e.elite ? 1.1 : 1) * (e.forest && NIGHT ? 1.3 : 1); if (PL.stealth) r *= .35;
  // [XX route AD13] the 虎嘯岩 tiger engages only once the player is inside its arena (the den is seen before the boss bar shows)
  if (e.T.inArena && e.arenaR && hyp(P.x - e.cx, P.z - e.cz) > e.arenaR - 1.5) return false;
  if (e.dist < r && playerValid(e, r)) { setAggro(e, true); return true; }
  return false;
}
function settle(e) {
  const t = e.T;
  if (e.x !== e.gx || e.z !== e.gz) {
    if (e.gx != null && !(e.state === 'windup' && e.cur && e.cur.shape === 'leap') && !canStand(t, e.x, e.z, null)) { e.x = e.gx; e.z = e.gz; e.kvx = e.kvz = 0; }
    e.gx = e.x; e.gz = e.z;
  }
  e.y = feetY(t, e.x, e.z); e.top = e.y + e.h;
}
function separate() {
  const n = LIVE.length;
  for (let i = 0; i < n; i++) {
    const a = LIVE[i]; if (a.dist > 50 || a.state === 'strike' || (a.state === 'windup' && a.cur && a.cur.shape === 'leap')) continue;
    for (let j = i + 1; j < n; j++) {
      const b = LIVE[j]; if (b.dist > 50 || b.state === 'strike') continue;
      const dx = b.x - a.x, dz = b.z - a.z, rr = (a.r + b.r) * .9; if (abs(dx) > rr || abs(dz) > rr) continue;
      const d = hyp(dx, dz); if (d >= rr || d < 1e-4) continue;
      const k = (rr - d) / d * .5, wa = a.boss ? 0 : b.boss ? 2 : 1, wb = 2 - wa;
      a.x -= dx * k * wa; a.z -= dz * k * wa; b.x += dx * k * wb; b.z += dz * k * wb;
    }
    if (a.dist < a.r + .25 && a.dist > 1e-3 && !a.boss) { const k = (a.r + .25 - a.dist) / a.dist; a.x -= (P.x - a.x) * k; a.z -= (P.z - a.z) * k; }
  }
}

let NIGHT = false;
const CLR = () => (W.route && W.route.forest && W.route.forest.clearings) || [];
function inClearing(x, z) { const L = CLR(); for (let i = 0; i < L.length; i++) { const c = L[i]; if (hyp(x - c.x, z - c.z) < c.r + 4) return true; } return false; }
function enemiesTick(dt) {
  if (XX.state === 'title' || !(dt > 0)) return;
  NIGHT = isNight();
  try { spawnerTick(dt); } catch (err) { XX.logErr('enemies.spawner', err); T.spawner = false; }
  let nc = 0; const play = XX.state === 'play' || XX.state === 'dead';
  for (let i = E.length - 1; i >= 0; i--) {
    const e = E[i]; if (!e || e.onDeath !== onDeath) continue;
    if (!e.alive || e.state === 'dead') {
      if (e.dieT < 0) { e.dieT = 0; e.state = 'dead'; cancelAttack(e); unlist(e); }
      e.dieT += dt;
      if (e.vis && e.dieT < T.dieT * .75 && rnd() < dt * 16) deathMotes(e, 1);
      if (e.dieT > T.dieT) remove(e);
      continue;
    }
    e.dist = hyp(P.x - e.x, P.z - e.z);
    if (!play) continue;
    let step = dt;
    if (!e.aggro && e.state !== 'return') {
      const k = e.dist > T.lodFar ? 8 : e.dist > T.lodMid ? 3 : 1;
      if (k > 1) { e.lodAcc += dt; if ((XX.frame + i) % k) continue; step = min(.5, e.lodAcc); e.lodAcc = 0; }
    }
    think(e, step);
    if (e.aggro) nc++;
  }
  inCombat = nc;
  separate();
}

// ===============================================================================================================
// E. BOSS 殘劍靈尊
// ===============================================================================================================
function banner(a, b) { try { XX.ui.banner(a, b); } catch (err) { } }
function bossEngage(e) { if (e.engaged) return; e.engaged = true; boss = e; const b = e.T.banner || ['劍冢之主', '殘劍靈尊']; banner(b[0], b[1]); XX.emit('bossStart', e); }
function bossReset(e) {
  e.phase = 1; e.invuln = 0; e.engaged = false; e.chain = 0;
  for (let i = LIVE.length - 1; i >= 0; i--) { const o = LIVE[i]; if (o.owner === e && o.alive) { o.hp = 0; o.alive = false; onDeath.call(o, { noReward: true }); } }
  XX.emit('bossEnd', e, false);
}
function bossDied(e) {
  bossDeadT = now(); if (boss === e) boss = null;
  if (e.bossZone) { BOSS_DEAD[e.bossZone] = now(); if (BOSSES[e.bossZone] === e) delete BOSSES[e.bossZone]; }
  for (let i = LIVE.length - 1; i >= 0; i--) { const o = LIVE[i]; if (o.owner === e && o.alive) { o.hp = 0; o.alive = false; onDeath.call(o, { noReward: true }); } }
  const be = e.T.bannerEnd || ['殘劍靈尊', '劍魄歸寂']; banner(be[0], be[1]);
  XX.emit('bossEnd', e, true);
}
function bossCheckPhase(e) {
  if (!e.alive || e.hp <= 0) return;
  const r = e.hp / e.hpMax, PH = e.T.phases, ph = PH ? (r <= PH[0] ? 2 : 1) : r <= .33 ? 3 : r <= .66 ? 2 : 1;
  if (ph <= e.phase) return;
  e.phase = ph; cancelAttack(e); e.state = 'phase'; e.stT = 0; e.invuln = 1;
  const A = e.T.attacks; for (let i = 0; i < A.length; i++) if (A[i].ph && A[i].ph <= ph) e.cds[i] = 0;
  const F = XX.fx;
  try {
    if (F && F.burst) F.burst(e.x, e.y + 1, e.z, 7, ph === 3 ? 'fire' : 'metal', 1.4);
    if (F && F.pillar) F.pillar({ x: e.x, z: e.z, r: 2.4, h: 14, style: 1, element: e.T.phases ? 'earth' : 'lilac', dur: 1.5, a: .8 });
    if (typeof HIT !== 'undefined') HIT.shake = max(HIT.shake || 0, .45);
  } catch (err) { }
  if (e.T.phaseBanner) banner(e.T.phaseBanner[0], e.T.phaseBanner[1]); else banner(ph === 2 ? '劍意甦醒' : '萬劍歸宗', '殘劍靈尊');
  XX.emit('bossPhase', e, ph);
}
function inArena(e, x, z, m) { const d = hyp(x - e.cx, z - e.cz), lim = (e.arenaR || 24) - (m || 1); return d <= lim ? null : lim / d; }
function bossCast(e, a, base) {
  const F = XX.fx; e.strikes = [];
  const rain = (x, z, delay, r) => {
    const k = inArena(e, x, z, 1); if (k) { x = e.cx + (x - e.cx) * k; z = e.cz + (z - e.cz) * k; }
    const y = hAt(x, z);
    e.strikes.push(C.enemyStrike({ from: e, dmg: base.dmg, element: 'metal', kb: 2, shape: 'circle', x, z, r, delay }));
    if (F && F.beam) e.strikes.push(wrapPrim(F.beam({ x0: x + 1.5, y0: y + 17, z0: z + .8, x1: x, y1: y + .2, z1: z, w: 1.3, element: 'metal', dur: .32, delay: max(0, delay - .14), a: 1.2 })));
  };
  if (a.shape === 'rain') {
    const n = a.n[e.phase] || 4;
    for (let i = 0; i < n; i++) {
      const lead = i * .16, ang = rnd() * TAU, rr = i === 0 ? 0 : 2.5 + rnd() * 6.5;
      rain(P.x + (P.vx || 0) * lead + cos(ang) * rr, P.z + (P.vz || 0) * lead + sin(ang) * rr, e.windDur + i * .2, a.r);
    }
  } else if (a.shape === 'rings') {
    const off = rnd() * TAU;
    for (let w = 0; w < 2; w++) for (let k = 0; k < 6; k++) {
      const ang = off + k * PI / 3 + w * PI / 6;
      rain(e.x + sin(ang) * 5.5, e.z + cos(ang) * 5.5, e.windDur + w * .85, a.r * 1.05);
      rain(e.x + sin(ang) * 12.5, e.z + cos(ang) * 12.5, e.windDur + w * .85 + .12, a.r * 1.25);
    }
  } else if (a.shape === 'summon') {
    if (F && F.circle) e.strikes.push(wrapPrim(F.circle({ x: e.x, z: e.z, r: 6.5, element: 'lilac', dur: e.windDur + .3, a: .9 })));
  }
}
const wrapPrim = p => ({ cancel() { if (p) p.dead = true; } });
function bossSummon(e, a) {
  const n = min((a.n[e.phase] || 2), 3 - countSummons(e)), F = XX.fx, off = rnd() * TAU;
  for (let i = 0; i < n; i++) {
    const ang = off + i * TAU / max(n, 1); let x = e.x + sin(ang) * 6, z = e.z + cos(ang) * 6;
    if (!canStand(TYPES[a.summonType || 'jiankui'], x, z, null)) { x = e.x + sin(ang) * 3; z = e.z + cos(ang) * 3; }
    const st = a.summonType || 'jiankui';
    const m = spawn(st, x, z, { p: max(1, (e.p || e.lv) - (st === 'jiankui' ? 4 : 2)), summon: true, owner: e, yaw: ang });
    if (m) { m.hx = e.hx; m.hz = e.hz; setAggro(m, false); if (F && F.pillar) F.pillar({ x, z, r: .9, h: 7, style: 0, element: 'metal', dur: .7, a: .9 }); }
  }
}

// ===============================================================================================================
// F. SPAWNER
// ===============================================================================================================
let spT = 1;
function pickType(pop, zid) {
  let tot = 0; const mix = pop.mix;
  const okT = m => { if (!TYPES[m[0]]) return false; if (m[2] && m[2].night && !NIGHT) return false; if (pop.maxOf && pop.maxOf[m[0]] != null) { let c = 0; for (let i = 0; i < LIVE.length; i++) if (LIVE[i].zone === zid && LIVE[i].type === m[0]) c++; if (c >= pop.maxOf[m[0]]) return false; } return true; };
  for (const m of mix) if (okT(m)) tot += m[1];
  if (!(tot > 0)) return null;
  let r = rnd() * tot; for (const m of mix) if (okT(m)) { r -= m[1]; if (r <= 0) return m[0]; }
  return null;
}
function zonePoint(z, minD) {
  let best = null;
  for (let k = 0; k < 8; k++) {
    let p = null;
    if (z.kind === 'meadow') { const a = rnd() * TAU, d = Math.sqrt(rnd()) * z.r, x = z.x + cos(a) * d, zz = z.z + sin(a) * d; p = canStand(TYPES.yetu, x, zz, null) && !(W.isWater && W.isWater(x, zz)) && !(W.town && W.town.isTown && W.town.isTown(x, zz)) ? { x, z: zz } : null; if (!p) continue; const dd = hyp(p.x - P.x, p.z - P.z); if (dd < minD) continue; return p; }
    if (W.randomPoint) p = W.randomPoint(z, rnd, 12);
    else { const a = rnd() * TAU, d = Math.sqrt(rnd()) * z.r, x = z.x + cos(a) * d, zz = z.z + sin(a) * d; if (canStand(TYPES.qinghu, x, zz, null)) p = { x, z: zz }; }
    if (!p || !canStand(TYPES.qinghu, p.x, p.z, null) || inBuilding(p.x, p.z, 1.5)) continue;
    const d = hyp(p.x - P.x, p.z - P.z); if (d < minD) continue;
    if (d > 48 || !XX.sphereVisible || !XX.sphereVisible(p.x, hAt(p.x, p.z) + 1, p.z, 1.6)) return p;       // out of sight
    best = p;
  }
  return best;
}
function spawnGroup(z, pop, minD) {
  const type = pickType(pop, z.id); if (!type) return 0;
  const p = zonePoint(z, minD); if (!p) return 0;
  const t = TYPES[type], zs = ZST[z.id], p0 = z.lv ? z.lv[0] : 1, p1 = z.lv ? z.lv[1] : p0;
  const cnt = t.pack > 1 ? min(t.pack - (rnd() < .3 ? 1 : 0), pop.packMax || 9, pop.cap - zs.pending.length - zs.n, T.maxActive - LIVE.length) : 1;
  const mo = (pop.mix.find(m => m[0] === type) || [])[2] || null, nl = NIGHT && pop.nightLv ? pop.nightLv : 0;
  const minP = max(1, mo && mo.minP || 1), baseP = max(minP, p0 + rnd() * (p1 - p0) + nl); let made = 0;     // [realms STEP 4] P uniform in the zone range
  for (let i = 0; i < max(1, cnt); i++) {
    let x = p.x, zz = p.z;
    if (i > 0) { const a = rnd() * TAU, d = 2 + rnd() * 2.5; x += cos(a) * d; zz += sin(a) * d; if (!canStand(t, x, zz, hAt(p.x, p.z), 5)) continue; }
    const pp = clamp(baseP + (i > 0 ? (rnd() < .5 ? 0 : -.3) : 0) + (t.elite ? .5 : 0), minP, p1 + nl + (t.elite ? .5 : 0));
    if (spawn(type, x, zz, { p: pp, zone: z.id, elite: !t.elite && rnd() < (pop.tune && NIGHT ? T.eliteNight : T.eliteChance) })) made++;
  }
  return made;
}
function spawnBoss(z, pop) {
  const a = z.arena || { x: z.x, z: z.z, r: 22 };
  if (pop.bossAt === 'centre') {     // [XX route] 虎嘯岩: the tiger lies in the middle of its den, facing the entrance (east)
    const e = spawn(pop.boss, a.x + 1.5, a.z, { p: z.lv ? z.lv[1] : 6.6, yaw: PI / 2, zone: z.id });
    if (e) { e.arenaR = a.r || 13; e.cx = a.x; e.cz = a.z; e.bossZone = z.id; e.hx = e.x; e.hz = e.z; }
    return e;
  }
  // the arena centre holds the altar dais + stone sword: the boss waits in front of it, on the side of the approach road
  let dx = P.x - a.x, dz = P.z - a.z; const road = (W.zones || []).find(q => q.id === 'swordRoad');
  if (road) { dx = road.x - a.x; dz = road.z - a.z; }
  const l = hyp(dx, dz) || 1, off = min(11, (a.r || 22) * .45), x = a.x + dx / l * off, zz = a.z + dz / l * off;
  const e = spawn(pop.boss, x, zz, { p: z.lv ? z.lv[1] : 20, yaw: Math.atan2(dx, dz) });
  if (e) { e.arenaR = a.r || 22; e.cx = a.x; e.cz = a.z; if (BOSSES[e.bossZone] === e) delete BOSSES[e.bossZone]; e.bossZone = z.id; BOSSES[z.id] = e; }
  return e;
}
function spawnerTick(dt) {
  if (!T.spawner) return;
  spT -= dt; if (spT > 0) return; spT = .5;
  const zones = W.zones; if (!zones || !zones.length) return;
  const tm = now();
  for (let zi = 0; zi < zones.length; zi++) {
    const z = zones[zi], pop = ZPOP[z.id]; if (!pop || z.r == null) continue;
    const zs = ZST[z.id] || (ZST[z.id] = { n: 0, pending: [], filled: false, t: 0 });
    const d = hyp(P.x - z.x, P.z - z.z) - z.r;
    if (d > T.activeRange) { if (zs.n === 0 && d > T.activeRange + 30) zs.filled = false; continue; }
    if (pop.boss && !(BOSSES[z.id] && BOSSES[z.id].alive) && tm - (BOSS_DEAD[z.id] != null ? BOSS_DEAD[z.id] : -1e9) > (pop.bossRespawn ? T[pop.bossRespawn] : T.respawnBoss)) spawnBoss(z, pop);
    for (let i = zs.pending.length - 1; i >= 0; i--) if (zs.pending[i] <= tm) zs.pending.splice(i, 1);
    const want = pop.cap - zs.pending.length;
    if (!pop.cap) continue;
    if (pop.suppress) { let sup = false; try { sup = !!pop.suppress(); } catch (err) { sup = false; } if (sup) continue; }   // [realms] RC-4 (85: 林口 while a mortal fetches the crate)
    if (!zs.filled) { let guard = 0; while (zs.n < want && LIVE.length < T.maxActive && guard++ < pop.cap * 2) spawnGroup(z, pop, pop.meadow ? pop.tune.minSpawnDist : 18); zs.filled = true; }
    else if (zs.n < want && LIVE.length < T.maxActive && tm >= zs.t) { zs.t = tm + (spawnGroup(z, pop, (pop.tune && pop.tune.minSpawnDist) || T.minSpawnDist) ? T.spawnEvery : .6); }
  }
}

// ===============================================================================================================
// G. RENDERER — unit primitives drawn instanced (one draw per primitive per pass), toon + inverted-hull outline,
//    hit flash, dissolve, elite rim; spirit parts in the late FX pass (fresnel translucency); blob shadows.
// ===============================================================================================================
const SPH = 0, BOX = 1, CONE = 2, CYL = 3, BLADE = 4, CRY = 5, DROP = 6, NPR = 7, STRIDE = 20;
const CAP = [2200, 1200, 900, 1000, 600, 900, 1000], SHCAP = 128;
const IO = [], IG = [], NO = new Int32Array(NPR), NG = new Int32Array(NPR), NOL = new Int32Array(NPR);
for (let i = 0; i < NPR; i++) { IO.push(new Float32Array(CAP[i] * STRIDE)); IG.push(new Float32Array((CAP[i] >> 1) * STRIDE)); }
const SHD = new Float32Array(SHCAP * 8); let nSh = 0;
const R = { ok: false, fail: false, pO: null, pG: null, pS: null, vaoO: [], vaoG: [], bufO: [], bufG: [], first: [], count: [], vaoS: null, bufS: null, nearWater: false, drawn: 0, inst: 0 };

// ---- affine matrix stack (3x4 row-major) ----
const M = new Float32Array(12 * 24); let mp = 0;
function mId() { mp = 0; M[0] = 1; M[1] = 0; M[2] = 0; M[3] = 0; M[4] = 0; M[5] = 1; M[6] = 0; M[7] = 0; M[8] = 0; M[9] = 0; M[10] = 1; M[11] = 0; }
function mPush() { const o = mp * 12; M.copyWithin(o + 12, o, o + 12); mp++; }
function mPop() { mp--; }
function mT(x, y, z) { const o = mp * 12; M[o + 3] += M[o] * x + M[o + 1] * y + M[o + 2] * z; M[o + 7] += M[o + 4] * x + M[o + 5] * y + M[o + 6] * z; M[o + 11] += M[o + 8] * x + M[o + 9] * y + M[o + 10] * z; }
function mRX(a) { if (!a) return; const c = cos(a), s = sin(a), o = mp * 12; for (let i = o; i < o + 12; i += 4) { const p = M[i + 1], q = M[i + 2]; M[i + 1] = p * c + q * s; M[i + 2] = -p * s + q * c; } }
function mRY(a) { if (!a) return; const c = cos(a), s = sin(a), o = mp * 12; for (let i = o; i < o + 12; i += 4) { const p = M[i], q = M[i + 2]; M[i] = p * c - q * s; M[i + 2] = p * s + q * c; } }
function mRZ(a) { if (!a) return; const c = cos(a), s = sin(a), o = mp * 12; for (let i = o; i < o + 12; i += 4) { const p = M[i], q = M[i + 1]; M[i] = p * c + q * s; M[i + 1] = -p * s + q * c; } }
function mS(s) { const o = mp * 12; for (let i = o; i < o + 12; i += 4) { M[i] *= s; M[i + 1] *= s; M[i + 2] *= s; } }
let gFlash = 0, gDis = 0, gRim = 0, gSeed = 0, gFrz = 0, gA = 1;
let gTintR = 0, gTintG = 0, gTintB = 0, gTintW = 0, gSat = 1, gEmAdd = 0;
function emit(arr, n, sx, sy, sz, col, em, pz) {
  const o = n * STRIDE, m = mp * 12;
  arr[o] = M[m] * sx; arr[o + 1] = M[m + 1] * sy; arr[o + 2] = M[m + 2] * sz; arr[o + 3] = M[m + 3];
  arr[o + 4] = M[m + 4] * sx; arr[o + 5] = M[m + 5] * sy; arr[o + 6] = M[m + 6] * sz; arr[o + 7] = M[m + 7];
  arr[o + 8] = M[m + 8] * sx; arr[o + 9] = M[m + 9] * sy; arr[o + 10] = M[m + 10] * sz; arr[o + 11] = M[m + 11];
  let r = col[0], g = col[1], b = col[2];
  if (gSat !== 1) { const lum = r * 0.299 + g * 0.587 + b * 0.114; r = lum + (r - lum) * gSat; g = lum + (g - lum) * gSat; b = lum + (b - lum) * gSat; }
  if (gTintW > 0) { r += (gTintR - r) * gTintW; g += (gTintG - g) * gTintW; b += (gTintB - b) * gTintW; }
  if (gFrz > 0) { r += (.6 - r) * gFrz; g += (.82 - g) * gFrz; b += (1 - b) * gFrz; }
  arr[o + 12] = r; arr[o + 13] = g; arr[o + 14] = b; arr[o + 15] = (em || 0) + gEmAdd; arr[o + 16] = gFlash; arr[o + 17] = gDis; arr[o + 18] = pz; arr[o + 19] = gSeed;
}
function put(pr, sx, sy, sz, col, em) { const n = NO[pr]; if (n >= CAP[pr]) return; emit(IO[pr], n, sx, sy, sz, col, em, gRim); NO[pr] = n + 1; }
function gput(pr, sx, sy, sz, col, em, al) { const n = NG[pr]; if (n >= (CAP[pr] >> 1)) return; emit(IG[pr], n, sx, sy, sz, col, em, (al == null ? .6 : al) * gA); NG[pr] = n + 1; }
function at(pr, x, y, z, sx, sy, sz, col, em) { mPush(); mT(x, y, z); put(pr, sx, sy, sz, col, em); mp--; }
function atR(pr, x, y, z, rx, ry, rz, sx, sy, sz, col, em) { mPush(); mT(x, y, z); mRY(ry); mRX(rx); mRZ(rz); put(pr, sx, sy, sz, col, em); mp--; }
function gat(pr, x, y, z, sx, sy, sz, col, em, al) { mPush(); mT(x, y, z); gput(pr, sx, sy, sz, col, em, al); mp--; }
function gatR(pr, x, y, z, rx, ry, rz, sx, sy, sz, col, em, al) { mPush(); mT(x, y, z); mRY(ry); mRX(rx); mRZ(rz); gput(pr, sx, sy, sz, col, em, al); mp--; }
// two-segment limb hanging down −Y from (x,y,z): a1 hip swing (about X), a2 knee, s spread (about Z)
function limb(x, y, z, a1, a2, sp, l1, l2, r, c1, c2, cf) {
  mPush(); mT(x, y, z); mRZ(sp); mRX(a1);
  at(SPH, 0, -l1 * .5, 0, r, l1 * .5 + r * .35, r, c1);
  mT(0, -l1, 0); mRX(a2);
  at(SPH, 0, -l2 * .5, 0, r * .78, l2 * .5 + r * .25, r * .78, c2);
  if (cf) at(SPH, 0, -l2, r * .45, r * .9, r * .55, r * 1.25, cf);
  mp--;
}

function buildMeshes() {
  const V = [], first = [], count = [];
  const tri = (a, b, c, na, nb, nc) => { V.push(a[0], a[1], a[2], na[0], na[1], na[2], b[0], b[1], b[2], nb[0], nb[1], nb[2], c[0], c[1], c[2], nc[0], nc[1], nc[2]); };
  const flat = (a, b, c, ic) => {       // flat-shaded triangle, normal pointing away from the interior point ic
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const l = hyp(n[0], n[1], n[2]) || 1; n = [n[0] / l, n[1] / l, n[2] / l];
    const cx = (a[0] + b[0] + c[0]) / 3 - ic[0], cy = (a[1] + b[1] + c[1]) / 3 - ic[1], cz = (a[2] + b[2] + c[2]) / 3 - ic[2];
    if (n[0] * cx + n[1] * cy + n[2] * cz < 0) n = [-n[0], -n[1], -n[2]];
    tri(a, b, c, n, n, n);
  };
  const begin = () => first.push(V.length / 6), end = () => count.push(V.length / 6 - first[first.length - 1]);
  const lathe = (nu, nv, f) => {      // f(v) -> [radius, y, nr, ny] (normal in the profile plane)
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const q = [];
      for (const [di, dj] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const th = (i + di) / nu * TAU, p = f((j + dj) / nv), c = cos(th), s = sin(th); q.push([[p[0] * c, p[1], p[0] * s], [p[2] * c, p[3], p[2] * s]]); }
      tri(q[0][0], q[1][0], q[2][0], q[0][1], q[1][1], q[2][1]); tri(q[0][0], q[2][0], q[3][0], q[0][1], q[2][1], q[3][1]);
    }
  };
  // 0 sphere r=1
  begin(); lathe(14, 9, v => { const ph = v * PI, s = sin(ph), c = -cos(ph); return [s, c, s, c]; }); end();
  // 1 box ±1
  begin(); {
    const c = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], O = [0, 0, 0];
    for (const f of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]) { flat(c[f[0]], c[f[1]], c[f[2]], O); flat(c[f[0]], c[f[2]], c[f[3]], O); }
  } end();
  // 2 cone: base r=1 at y=0, tip y=1
  begin(); lathe(12, 3, v => { const k = .7071; return [1 - v, v, k, k]; });
  lathe(12, 1, v => [v, 0, 0, -1]); end();
  // 3 cylinder r=1, y 0..1
  begin(); lathe(12, 1, v => [1, v, 1, 0]); lathe(12, 1, v => [v, 0, 0, -1]); lathe(12, 1, v => [1 - v, 1, 0, 1]); end();
  // 4 blade: y 0..1, half width 1 (x), half thickness 1 (z), diamond section, pointed tip
  begin(); {
    const O = [0, .5, 0], L = [-1, 0, 0], Rr = [1, 0, 0], F = [0, 0, 1], B = [0, 0, -1], y1 = .8, up = p => [p[0], y1, p[2]], tip = [0, 1, 0];
    for (const [a, b] of [[L, F], [F, Rr], [Rr, B], [B, L]]) { flat(a, b, up(b), O); flat(a, up(b), up(a), O); flat(up(a), up(b), tip, O); flat(a, b, [0, 0, 0], [0, .2, 0]); }
  } end();
  // 5 crystal (octahedron r=1)
  begin(); {
    const O = [0, 0, 0], X = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]];
    for (let i = 0; i < 4; i++) { const a = X[i], b = X[(i + 1) % 4]; flat(a, b, [0, 1, 0], O); flat(a, b, [0, -1, 0], O); }
  } end();
  // 6 drop: teardrop lathe, y 0..1, max radius 1 at y≈.33 (tails, leaves, flames, ears)
  begin(); {
    const rr = v => Math.sqrt(max(v, 0)) * (1 - v) * 2.598;
    lathe(10, 8, v => { const d = (rr(min(1, v + .01)) - rr(max(0, v - .01))) / .02, l = hyp(1, d); return [rr(v), v, 1 / l, -d / l]; });
  } end();
  return { data: new Float32Array(V), first, count };
}

function initGL() {
  const VS = `layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
layout(location=2) in vec4 iR0; layout(location=3) in vec4 iR1; layout(location=4) in vec4 iR2; layout(location=5) in vec4 iCol; layout(location=6) in vec4 iPar;
uniform float xeEdge; out vec3 vW; out vec3 vN; out vec4 vC; out vec4 vPar; out float vY;
void main(){
  vec3 w=vec3(dot(iR0.xyz,aP)+iR0.w,dot(iR1.xyz,aP)+iR1.w,dot(iR2.xyz,aP)+iR2.w);
  vec3 s2=iR0.xyz*iR0.xyz+iR1.xyz*iR1.xyz+iR2.xyz*iR2.xyz; vec3 nn=aN/max(s2,vec3(1e-9));
  vec3 n=normalize(vec3(dot(iR0.xyz,nn),dot(iR1.xyz,nn),dot(iR2.xyz,nn)));
  if(xeEdge>0.)w+=n*min(xeEdge*distance(w,uCam),.05);
  vW=w; vN=n; vC=iCol; vPar=iPar; vY=aP.y; gl_Position=uVP*vec4(w,1.);
}`;
  const DIS = `float xeDis(vec3 w,vec4 par,out float edge){ edge=0.; if(par.y<=0.)return 1.;
  float n=vnoise(w.xy*11.+par.w*31.)*.42+vnoise(w.zy*17.-par.w*17.)*.36+vnoise(w.xz*29.+par.w*7.)*.22; float th=par.y*1.15-.08; if(n<th)return 0.; edge=1.-smoothstep(th,th+.035,n); return 1.; }\n`;
  const FS = `in vec3 vW; in vec3 vN; in vec4 vC; in vec4 vPar; in float vY; out vec4 o; uniform float xeEdge;
` + DIS + `void main(){
  if(vW.y<uClipY)discard;
  float edge; if(xeDis(vW,vPar,edge)<.5)discard;
  vec3 N=normalize(vN),V=normalize(uCam-vW);
  if(xeEdge>0.){ if(dot(N,V)>.02)discard; vec3 oc=vC.rgb*.2*(uAmb*.8+uSunC*.4)+vC.rgb*vC.a*.15; oc=mix(oc,vec3(1.),vPar.x*.6); o=vec4(fog(oc,vW),1.); return; }
  if(dot(N,V)<0.)N=-N;
  float sh=treeSh1(vW,vec3(0.,1.,0.));
  float lt=min(dot(N,uL)*.5+.5,mix(.35,1.,sh)); float lit=smoothstep(.30,.70,lt);
  vec3 alb=vC.rgb*mix(.66,1.08,smoothstep(-.7,.9,vY)); alb=mix(vec3(dot(alb,vec3(.3,.5,.2))),alb,.86);
  vec3 litC=alb*(uAmb*.5+uSunC*.82); vec3 shC=alb*(uAmb*1.12)*vec3(.9,.95,1.08)+alb*vec3(.05,.03,.045);
  vec3 col=mix(shC,litC,lit);
  float ndv=max(dot(N,V),0.); float rim=pow(1.-ndv,3.2);
  col+=mix(uHor,uZen,.4)*rim*.36; col*=.90+.16*N.y;
  col+=uSunC*pow(max(dot(N,normalize(V+uL)),0.),40.)*.1*lit;
  float rk=vPar.z; vec3 rc=rk>0.?vec3(1.,.74,.26):vec3(.72,.5,1.);
  col+=rc*pow(1.-ndv,2.)*abs(rk)*(.75+.25*sin(uTime*3.+vPar.w*20.));
  col+=vC.rgb*vC.a;
  col=mix(col,vec3(1.15,1.08,1.),vPar.x);
  col+=vec3(.85,.6,1.)*edge*1.1;
  o=vec4(fog(col,vW),1.);
}`;
  const GFS = `in vec3 vW; in vec3 vN; in vec4 vC; in vec4 vPar; in float vY; out vec4 o; uniform highp sampler2D uSceneD; uniform float xeTip;
` + DIS + `void main(){
  if(gl_FragCoord.z>texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r)discard;
  float edge; if(xeDis(vW,vPar,edge)<.5)discard;
  vec3 N=normalize(vN),V=normalize(uCam-vW); float ndv=dot(N,V); if(ndv<0.)discard;
  float f=pow(1.-ndv,1.7);
  float a=vPar.z*(.3+.7*f); a*=mix(1.,1.-smoothstep(.1,1.,vY),xeTip);
  vec3 col=vC.rgb*(.6+vC.a)+vec3(1.,.97,1.)*f*.4*(1.+vC.a);
  col=mix(col,vec3(1.25),vPar.x); col+=vec3(.85,.6,1.)*edge*1.4;
  col=fog(col,vW); a=clamp(a,0.,1.);
  o=vec4(col*a,a);
}`;
  const SVS = `layout(location=0) in vec2 aQ; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB; out vec2 vQ; out float vA; out vec3 vW;
void main(){ vec3 w=vec3(iA.x+aQ.x*iA.w, iA.y+(aQ.x*iB.x+aQ.y*iB.y)*iA.w+.05, iA.z+aQ.y*iA.w); vQ=aQ; vA=iB.z; vW=w; gl_Position=uVP*vec4(w,1.); }`;
  const SFS = `in vec2 vQ; in float vA; in vec3 vW; out vec4 o;
void main(){ float d=length(vQ); float a=(1.-smoothstep(.35,1.,d))*vA; if(a<.004)discard; o=vec4(fog(vec3(.04,.07,.12),vW),a); }`;
  R.pO = program(VS, FS, 'xeMob'); R.pG = program(VS, GFS, 'xeGhost'); R.pS = program(SVS, SFS, 'xeShadow');
  const mesh = buildMeshes(), vb = buf(mesh.data);
  R.first = mesh.first; R.count = mesh.count;
  const mk = (cap) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    attr(0, vb, 3, 24, 0); attr(1, vb, 3, 24, 12);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, cap * STRIDE * 4, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 5; k++) attr(2 + k, ib, 4, STRIDE * 4, k * 16, 1);
    return [vao, ib];
  };
  for (let i = 0; i < NPR; i++) { const a = mk(CAP[i]), b = mk(CAP[i] >> 1); R.vaoO[i] = a[0]; R.bufO[i] = a[1]; R.vaoG[i] = b[0]; R.bufG[i] = b[1]; }
  R.vaoS = gl.createVertexArray(); gl.bindVertexArray(R.vaoS);
  attr(0, buf(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])), 2, 0, 0);
  R.bufS = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, R.bufS); gl.bufferData(gl.ARRAY_BUFFER, SHCAP * 32, gl.DYNAMIC_DRAW);
  attr(1, R.bufS, 4, 32, 0, 1); attr(2, R.bufS, 4, 32, 16, 1);
  gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
  R.ok = true;
}

const A = { t: 0, ph: 0, mv: 0, br: 0, pull: 0, hit: 0, wp: 0, ak: '', fl: 0, hi: true, die: 0 };
function animOf(e) {
  A.t = (e.frozen ? e.bornT : XX.time) * 1 + e.seed * 20; A.ph = e.ph; A.mv = min(1.2, e.mv); A.br = e.frozen ? 0 : sin(A.t * 2.2); A.fl = e.fl;
  A.pull = 0; A.hit = 0; A.wp = 0; A.ak = e.cur ? e.cur.anim : '';
  if (e.state === 'windup') { const p = clamp(e.stT / (e.windDur || 1), 0, 1); A.wp = p; A.pull = sst(0, .6, p); }
  else if (e.state === 'strike') { const p = clamp(e.stT / (e.actDur || .2), 0, 1); A.pull = 1 - sst(0, .35, p); A.hit = sst(0, .4, p); A.wp = 1; }
  else if (e.state === 'recover') { const p = clamp(e.stT / (e.recDur || .4), 0, 1); A.hit = 1 - sst(0, 1, p); A.wp = 1; }
  else if (e.state === 'phase') { A.pull = sst(0, .4, e.stT) * (1 - sst(1.2, 1.6, e.stT)); A.ak = 'roar'; }
  A.die = e.dieT > 0 ? min(1, e.dieT / T.dieT) : 0;
}

// [XX route] external figures drawn with these primitives (rivals / plaza people when the route build lane's figure batch is
// absent): objects {T:{model}, x,y,z,yaw, look, pose, state, cur, …}; see XX.enemySys.figure()
const EXT = [], DL = [];
function figure(o) {
  return Object.assign({ T: { model: 'human', hover: 0 }, x: 0, y: 0, z: 0, yaw: 0, r: .4, h: 1.75, sc: 1, seed: rnd(), bornT: -99, dieT: -1, hitT: -9, frozen: false, air: 0, fl: 0, ph: 0, mv: 0,
    state: 'idle', stT: 0, cur: null, enrage: 0, boss: false, elite: false, phase: 1, vis: false, pose: '', look: '' }, o || null);
}
function buildInstances() {
  NO.fill(0); NG.fill(0); nSh = 0; R.nearWater = false; R.drawn = 0;
  const cx = S.cam.pos[0], cz = S.cam.pos[2], tm = XX.time;
  const q = typeof qName === 'string' ? qName : 'med', hiD = q === 'low' ? 26 : q === 'med' ? 40 : 58;
  DL.length = 0;
  for (let i = 0; i < E.length; i++) { const e = E[i]; if (e && e.onDeath === onDeath) DL.push(e); }
  for (let i = 0; i < EXT.length; i++) { const e = EXT[i]; if (e && !e.hide && !e.dead) DL.push(e); }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < DL.length; i++) {
      const e = DL[i];
      const d = hyp(e.x - cx, e.z - cz), near = d < hiD;
      if (pass === 0) { e.vis = d < (e.T.far || T.drawDist) && (!XX.sphereVisible || XX.sphereVisible(e.x, e.y + e.h * .5, e.z, e.h * .8 + e.r + (e.boss ? 5 : 1.2))); }
      if (!e.vis || near !== (pass === 0)) continue;
      const fn = MODELS[e.T.model]; if (!fn) continue;
      animOf(e); A.hi = near;
      const age = tm - e.bornT;
      gFlash = clamp(1 - (tm - (e.hitT || -9)) / .16, 0, 1) * .75;
      gDis = e.dieT > 0 ? .06 + A.die * .94 : age < T.spawnT ? 1 - age / T.spawnT : 0;
      const cmf = e.cmf;
      gRim = e.boss ? (e.phase >= 3 || e.glow ? .9 : -.5) : (cmf && cmf.rim ? cmf.rim : (e.elite || e.glow ? .85 : now() < e.enrage ? .5 : 0));
      if (cmf && cmf.tint) { gTintR = cmf.tint[0]; gTintG = cmf.tint[1]; gTintB = cmf.tint[2]; gTintW = cmf.tint[3]; } else { gTintW = 0; }
      gSat = (cmf && cmf.sat != null) ? cmf.sat : 1;
      gEmAdd = (cmf && cmf.em) ? cmf.em : 0;
      gSeed = e.seed; gFrz = e.frozen ? .6 : 0; gA = e.dieT > 0 ? 1 - A.die * .5 : 1;
      mId(); mT(e.x, e.y + e.air + A.die * .5, e.z); mRY(e.yaw); if (A.fl > 0) mRX(-A.fl * .22); mS(e.sc * (1 + A.die * .12));
      fn(e, A);
      if (cmf && cmf.crown > 0 && e.dieT < 0) {
        const vc = cmf.vfxCol || [1, 0.85, 0.4], bh = (e.T.h || 1.2) + 0.38;
        mId(); mT(e.x, e.y + e.air + bh * e.sc + sin(tm * 3 + e.seed * 6) * 0.08, e.z); mRY(tm * 1.4 + e.seed * 6);
        if (cmf.crown >= 3) {
          for (let ci = 0; ci < 5; ci++) { const ca = ci * TAU / 5; gat(CRY, cos(ca) * 0.42 * e.sc, 0, sin(ca) * 0.42 * e.sc, 0.12 * e.sc, 0.24 * e.sc, 0.12 * e.sc, vc, 0.65, 0.85); }
          mId(); mT(e.x, e.y + 0.08, e.z); mRY(-tm * 0.9);
          for (let ri = 0; ri < 6; ri++) { const ra = ri * TAU / 6; gat(BOX, cos(ra) * e.r * 1.15, 0, sin(ra) * e.r * 1.15, 0.18 * e.sc, 0.03, 0.18 * e.sc, vc, 0.55, 0.55); }
        } else if (cmf.crown === 2) {
          for (let ci = 0; ci < 3; ci++) { const ca = ci * TAU / 3; gat(CRY, cos(ca) * 0.28 * e.sc, 0, sin(ca) * 0.28 * e.sc, 0.1 * e.sc, 0.2 * e.sc, 0.1 * e.sc, vc, 0.55, 0.8); }
        } else {
          gat(CRY, 0, 0, 0, 0.1 * e.sc, 0.18 * e.sc, 0.1 * e.sc, vc, 0.45, 0.72);
        }
      }
      gTintW = 0; gSat = 1; gEmAdd = 0;
      R.drawn++;
      if (e.y < 2.5 && !e.T.far) R.nearWater = true;          // [realms] small mundane things (野兔, gather nodes) are not mirrored
      if (nSh < SHCAP && d < 70 && e.dieT < 0) {
        const o = nSh * 8, gy = e.T.hover || e.air ? hAt(e.x, e.z) : e.y, rr = e.r * (e.T.model === 'serpent' ? 1.7 : 1.45);
        if (gy > -.2) {
          SHD[o] = e.x; SHD[o + 1] = gy; SHD[o + 2] = e.z; SHD[o + 3] = rr;
          SHD[o + 4] = (hAt(e.x + .6, e.z) - hAt(e.x - .6, e.z)) / 1.2 * rr; SHD[o + 5] = (hAt(e.x, e.z + .6) - hAt(e.x, e.z - .6)) / 1.2 * rr;
          SHD[o + 6] = .42 * (1 - gDis) / (1 + (e.air + (e.T.hover || 0)) * .5); SHD[o + 7] = 0; nSh++;
        }
      }
    }
    if (pass === 0) NOL.set(NO);
  }
  let tot = 0;
  for (let i = 0; i < NPR; i++) {
    tot += NO[i] + NG[i];
    if (NO[i]) { gl.bindBuffer(gl.ARRAY_BUFFER, R.bufO[i]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, IO[i], 0, NO[i] * STRIDE); }
    if (NG[i]) { gl.bindBuffer(gl.ARRAY_BUFFER, R.bufG[i]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, IG[i], 0, NG[i] * STRIDE); }
  }
  if (nSh) { gl.bindBuffer(gl.ARRAY_BUFFER, R.bufS); gl.bufferSubData(gl.ARRAY_BUFFER, 0, SHD, 0, nSh * 8); }
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  R.inst = tot;
}

function drawEnemies(refl) {
  if (R.fail) return;
  if (!R.ok) { try { initGL(); } catch (err) { R.fail = true; XX.logErr('enemies.initGL', err); return; } }
  if (!refl) buildInstances(); else if (!R.nearWater) return;
  if (!R.inst) return;
  const p = R.pO; gl.useProgram(p); setCommon(p);
  for (let pass = 0; pass < (refl ? 1 : 2); pass++) {
    gl.uniform1f(p.u('xeEdge'), pass ? .0017 : 0);
    for (let i = 0; i < NPR; i++) {
      const n = pass ? NOL[i] : NO[i]; if (!n) continue;
      gl.bindVertexArray(R.vaoO[i]); gl.drawArraysInstanced(gl.TRIANGLES, R.first[i], R.count[i], n);
      if (typeof stats === "object" && stats) stats.draws++;
    }
  }
  if (!refl && nSh) {
    const s = R.pS; gl.useProgram(s); setCommon(s);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -3);
    gl.bindVertexArray(R.vaoS); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nSh);
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(0, 0); gl.depthMask(true); gl.disable(gl.BLEND);
  }
  gl.bindVertexArray(null);
}
function drawGhosts() {
  if (!R.ok || R.fail) return;
  let any = 0; for (let i = 0; i < NPR; i++) any += NG[i];
  if (!any) return;
  const p = R.pG; gl.useProgram(p); setCommon(p); gl.uniform1f(p.u('xeEdge'), 0);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  for (let i = 0; i < NPR; i++) {
    const n = NG[i]; if (!n) continue;
    gl.uniform1f(p.u('xeTip'), i === CONE || i === DROP ? 1 : 0);
    gl.bindVertexArray(R.vaoG[i]); gl.drawArraysInstanced(gl.TRIANGLES, R.first[i], R.count[i], n);
  }
  gl.bindVertexArray(null); gl.disable(gl.BLEND);
}

// ===============================================================================================================
// H. MODELS — local frame: origin at the feet, +Y up, +Z forward, +X left. Colours are linear-ish albedo.
// ===============================================================================================================
const DARK = [.07, .07, .1], WHITE = [.96, .96, .93], GOLD = [.95, .72, .28], LILAC = [.8, .62, 1];
function worldAt(pr, x, y, z, sx, sy, sz, col, em) {      // a part placed directly in world space (thrown rocks …)
  mPush(); const o = mp * 12; M[o] = 1; M[o + 1] = 0; M[o + 2] = 0; M[o + 3] = x; M[o + 4] = 0; M[o + 5] = 1; M[o + 6] = 0; M[o + 7] = y; M[o + 8] = 0; M[o + 9] = 0; M[o + 10] = 1; M[o + 11] = z;
  mRY(x * 3 + XX.time * 2); mRX(XX.time * 3); put(pr, sx, sy, sz, col, em); mp--;
}

// ---- 竹靈 ----
const BM_G = [.5, .74, .34], BM_G2 = [.58, .8, .38], BM_D = [.22, .4, .2], LEAF = [.42, .78, .36], LEAF2 = [.66, .86, .4], BM_EYE = [1, .96, .6], PINK = [1, .62, .66];
function mBamboo(e, A) {
  const sway = sin(A.t * 1.7) * .05, mvk = min(1, A.mv), hop = abs(sin(A.ph)) * .14 * mvk;
  const cast = A.ak === 'cast', bend = cast ? -A.pull * .55 + A.hit * .6 : -A.pull * .3 + A.hit * .7;
  mT(0, hop, 0);
  at(SPH, .13, .06, .05, .1, .065, .16, BM_D); at(SPH, -.13, .06, .05, .1, .065, .16, BM_D);
  mRX(bend * .35 + mvk * .1); mRZ(sway);
  const rad = [.15, .135, .12];
  for (let i = 0; i < 3; i++) {
    const r = rad[i];
    at(CYL, 0, .04, 0, r, .4, r, i === 1 ? BM_G2 : BM_G);
    at(CYL, 0, .42, 0, r * 1.22, .05, r * 1.22, BM_D);
    if (i < 2) { mT(0, .45, 0); mRX(bend * .42); mRZ(sway * .8); }
  }
  // face (third segment)
  const bl = sin(A.t * .9) > .96 ? .15 : 1;
  for (let s = -1; s <= 1; s += 2) {
    at(SPH, s * .055, .25, .098, .034, .046 * bl, .03, BM_EYE, 2.4);
    at(SPH, s * .092, .17, .075, .032, .022, .02, PINK, .25);
  }
  at(SPH, 0, .165, .112, .018, .014 + A.pull * .02, .012, DARK);
  at(SPH, 0, .47, 0, .125, .05, .125, BM_D);
  // leaf crown
  for (let k = 0; k < 5; k++) { mPush(); mT(0, .48, 0); mRY(k * TAU / 5 + .3); mRX(.8 + sin(A.t * 2 + k * 1.7) * .1 + A.pull * .35 - A.hit * .2); put(DROP, .08, .46, .02, k & 1 ? LEAF : LEAF2, cast ? A.pull * .5 : 0); mp--; }
  atR(DROP, 0, .5, 0, .1, 0, .05, .04, .3, .02, LEAF2, 0);
  // twig arms with leaf hands
  for (let s = -1; s <= 1; s += 2) {
    mPush(); mT(s * .12, .02, 0); mRX(cast ? -A.pull * 1.3 + A.hit * 1.6 : A.hit * 1.9 - A.pull * 1.2); mRZ(-s * (1.85 + sin(A.t * 2.3 + s) * .15 - mvk * .3));
    put(CYL, .022, .3, .022, BM_D); mT(0, .28, 0); mRZ(s * .5); put(DROP, .075, .34, .02, LEAF, cast ? A.pull * .9 : 0); mp--;
  }
}

// ---- 青狐 / 赤楓狼 ----
const FOX = { k: .92, fur: [.34, .7, .64], back: [.22, .52, .52], belly: [.93, .96, .9], chest: [.95, .97, .94], sock: [.16, .36, .4], earIn: [.98, .72, .84], eye: [1, .82, .3], tail: [.34, .7, .64], tip: [.97, .98, .96], mark: LILAC, ear: .24, snout: .17, tails: 2, legR: .05 };
const WOLF = { k: 1.32, fur: [.5, .15, .13], back: [.26, .08, .09], belly: [.8, .5, .36], chest: [.82, .56, .4], sock: [.16, .07, .08], earIn: [.22, .08, .08], eye: [1, .9, .35], tail: [.92, .34, .12], tip: [1, .78, .3], mark: null, ear: .15, snout: .26, tails: 1, legR: .066, wolf: true, mane: [[1, .55, .14], [.92, .26, .1], [1, .78, .28]] };
function mCanine(e, A, Q) {
  const k = Q.k, run = min(1, A.mv), ph = A.ph, bob = sin(ph * 2) * .035 * run, br = A.br * .008;
  const dash = A.ak === 'dash', crouch = A.pull * (dash ? .16 : .09), lunge = A.hit, howl = A.ak === 'cast' ? A.pull : 0;
  mT(0, (.5 + bob - crouch) * k, lunge * .25 * k); mRX(A.pull * .16 - lunge * .2 + sin(ph) * .05 * run - howl * .25); mS(k);
  put(SPH, .2, .2 + br, .4, Q.fur);
  at(SPH, 0, -.07, .02, .165, .14, .34, Q.belly);
  at(SPH, 0, .08, -.1, .165, .14, .28, Q.back);
  at(SPH, 0, .02, .27, .19, .2, .2, Q.chest);
  // legs (trot): front pair at z .24, hind at −.26
  const sw = .75 * run, sp = dash ? lunge : 0;
  limb(.11, -.06, .25, sin(ph) * sw - A.pull * .35 - sp * 1.1, .25 + max(0, cos(ph)) * .7 * run, .06, .2, .21, Q.legR, Q.fur, Q.sock, Q.sock);
  limb(-.11, -.06, .25, -sin(ph) * sw - A.pull * .35 - sp * 1.1, .25 + max(0, -cos(ph)) * .7 * run, -.06, .2, .21, Q.legR, Q.fur, Q.sock, Q.sock);
  limb(.12, -.05, -.27, -sin(ph) * sw + A.pull * .3 + sp * 1.0, -.5 + max(0, -cos(ph)) * .5 * run, .06, .21, .21, Q.legR * 1.15, Q.fur, Q.sock, Q.sock);
  limb(-.12, -.05, -.27, sin(ph) * sw + A.pull * .3 + sp * 1.0, -.5 + max(0, cos(ph)) * .5 * run, -.06, .21, .21, Q.legR * 1.15, Q.fur, Q.sock, Q.sock);
  // head
  mPush(); mT(0, .17, .42); mRX(-.12 - A.pull * .2 + lunge * .3 + sin(A.t * .7) * .05 - howl * .9); mRY(sin(A.t * .5) * .18 * (1 - run));
  put(SPH, .165, .15, .17, Q.fur);
  at(SPH, 0, -.05, .05, .135, .1, .15, Q.chest);
  atR(CONE, 0, -.025, .1, PI / 2, 0, 0, .085, Q.snout, .07, Q.chest);
  at(SPH, 0, .0, .1 + Q.snout * .92, .028, .024, .026, DARK);
  atR(CONE, 0, -.07, .08, PI / 2 + (lunge + howl) * .5 + A.pull * .25, 0, 0, .06, Q.snout * .8, .03, Q.belly);
  for (let s = -1; s <= 1; s += 2) {
    mPush(); mT(s * .1, .1, -.03); mRZ(-s * .3); mRX(-.12 - A.pull * .45); put(CONE, .062, Q.ear, .036, Q.fur); at(CONE, 0, .02, .014, .036, Q.ear * .7, .02, Q.earIn); mp--;
    at(SPH, s * .078, .035, .122, .03, .036, .022, Q.eye, 2);
    at(SPH, s * .084, .037, .138, .012, .026, .01, DARK);
  }
  if (Q.mark) at(CRY, 0, .105, .125, .02, .036, .014, Q.mark, 2.2);
  if (Q.wolf) { atR(BOX, .075, .085, .125, .1, 0, .45, .05, .014, .03, Q.back); atR(BOX, -.075, .085, .125, .1, 0, -.45, .05, .014, .03, Q.back); atR(BOX, 0, .025, .2, .12, 0, 0, .05, .03, .13, Q.back); at(SPH, 0, -.02, -.06, .2, .19, .16, Q.back);
    atR(CONE, .045, -.05, .25, PI, 0, 0, .012, .05, .012, WHITE); atR(CONE, -.045, -.05, .25, PI, 0, 0, .012, .05, .012, WHITE); }
  mp--;
  // mane of maple leaves (wolf)
  if (Q.mane) for (let i = 0; i < 6; i++) { const u = i / 5; atR(DROP, (i & 1 ? .05 : -.05), .2 - u * .05, .3 - u * .5, -.75 - u * .25 + sin(A.t * 3 + i) * .07 - run * .2, 0, (i & 1 ? -.3 : .3), .085, .26 - u * .06, .022, Q.mane[i % 3], .15); }
  // tail(s)
  for (let i = 0; i < Q.tails; i++) {
    const s = Q.tails > 1 ? (i ? 1 : -1) : 0;
    mPush(); mT(s * .05, .08, -.36); mRY(s * .45 + sin(A.t * 2.2 + i * 2) * .25); mRX(-1.05 + sin(A.t * 1.6 + i) * .12 + run * .35 - A.pull * .4);
    put(DROP, .12, .62, .12, Q.tail, Q.mane ? .12 : 0); at(DROP, 0, .3, 0, .08, .36, .08, Q.tip, Q.mane ? .5 : .1); mp--;
  }
}
function mFox(e, A) { mCanine(e, A, FOX); }
function mWolf(e, A) { mCanine(e, A, WOLF); }

// ---- 石蟾 ----
const TD = [.44, .5, .42], TD_L = [.74, .76, .62], TD_D = [.24, .28, .26], MOSS = [.36, .58, .26], JADE = [.45, .95, .7];
function mToad(e, A) {
  const mvk = min(1, A.mv), hop = abs(sin(A.ph)) * .2 * mvk, br = A.br * .02, cr = A.pull * .13 * (e.air > 0 ? 0 : 1), leap = e.air > 0 ? 1 : 0;
  mT(0, hop, 0); mRX(-leap * .3 + A.hit * .12);
  at(SPH, 0, .37 - cr, -.06, .52, .34 + br, .56, TD);
  at(SPH, 0, .25 - cr, .1, .47, .22, .5, TD_L);
  at(SPH, 0, .27 - cr, .4, .27 + br * 3, .17 + br * 4, .2, TD_L);
  at(SPH, 0, .5 - cr, .3, .41, .24, .36, TD);
  at(SPH, 0, .445 - cr, .43, .35, .025 + A.hit * .09 + (A.ak === 'cast' ? A.pull * .08 : 0), .25, DARK);
  for (let s = -1; s <= 1; s += 2) {
    at(SPH, s * .23, .72 - cr, .3, .135, .135, .135, TD);
    at(SPH, s * .25, .745 - cr, .365, .09, .095, .075, GOLD, 1.1);
    at(SPH, s * .258, .75 - cr, .425, .028, .065, .03, DARK);
    limb(s * .42, .3 - cr, .32, .3 - leap * .9, -.55, s * .45, .2, .17, .085, TD, TD, TD_D);
    at(SPH, s * .5, .25, -.3, .2, .25 + leap * .1, .33, TD);
    at(SPH, s * .6, .06 - leap * .05, -.1 - leap * .4, .14, .06, .27, TD_D);
    at(SPH, s * .3, .6 - cr, -.1, .16, .1, .2, MOSS);
  }
  atR(CRY, .12, .72 - cr, -.22, .3, .4, .2, .13, .2, .13, TD_D);
  atR(CRY, -.2, .68 - cr, -.34, -.3, 1, -.3, .11, .17, .11, TD_L);
  atR(CRY, .0, .74 - cr, -.42, -.5, 2, .1, .08, .2, .08, JADE, .9 + A.pull);
  at(SPH, -.05, .68 - cr, .02, .2, .07, .16, MOSS);
  if (A.ak === 'bite' && A.hit > .05) atR(CYL, 0, .44 - cr, .45, PI / 2, 0, 0, .05, A.hit * 4.6, .03, PINK);
}

// ---- 楓葉妖 ----
const FL_OR = [1, .5, .14], FL_CORE = [1, .8, .4], FL_RED = [.92, .2, .1], MASK = [.97, .95, .9], RED = [.85, .12, .1], LEAVES = [[.9, .22, .1], [1, .52, .12], [1, .78, .25]];
function mLeafWisp(e, A) {
  const bob = sin(A.t * 1.8) * .08, cast = A.pull, spin = A.t * (1.1 + cast * 3.5);
  mT(0, .8 + bob, 0); mRX(-cast * .2 + A.hit * .3);
  gput(SPH, .36, .4, .36, FL_OR, .8, .5);
  put(SPH, .2, .23, .2, FL_CORE, 1.3 + cast * 1.2);
  // fox-like paper mask
  at(SPH, 0, .02, .16, .15, .185, .07, MASK, .25);
  for (let s = -1; s <= 1; s += 2) {
    atR(SPH, s * .058, .05, .222, 0, 0, s * .35, .034, .011 + cast * .012, .012, DARK);
    at(SPH, s * .09, -.04, .2, .022, .016, .012, RED, .4);
    atR(DROP, s * .13, .16, .02, -.25, 0, -s * .55, .1, .36, .024, LEAVES[0], .2);
    // little flame hands
    atR(DROP, s * (.42 - cast * .12), -.1 + cast * .42, .12 + cast * .2, 0, 0, s * .2, .07, .2 + cast * .1, .07, FL_CORE, 1.6 + cast * 1.5);
  }
  at(SPH, 0, .13, .215, .016, .04, .012, RED, .5);
  // wisp tail
  gatR(DROP, 0, -.08, 0, PI + sin(A.t * 2.1) * .2, 0, sin(A.t * 1.7) * .2, .27, .85, .27, FL_RED, .7, .65);
  gatR(DROP, 0, 0, -.05, PI + .3 + sin(A.t * 2.4) * .2, 0, 0, .16, .6, .16, FL_OR, 1, .6);
  // orbiting maple leaves
  const n = A.hi ? 8 : 5;
  for (let i = 0; i < n; i++) {
    const a = spin + i * TAU / n, rr = .56 + sin(A.t * 1.3 + i * 2.1) * .1 + cast * .12, y = sin(A.t * 1.5 + i * 1.3) * .28 + (i & 1 ? .12 : -.1);
    atR(DROP, sin(a) * rr, y, cos(a) * rr, A.t * 2 + i, a, 1.2, .1, .26, .018, LEAVES[i % 3], .25 + cast * .6);
  }
}

// ---- 寒潭蛟 ----
const SP = [.13, .33, .6], SP2 = [.2, .5, .76], SP_B = [.8, .93, .92], SP_F = [.4, .92, .95], HORN = [.95, .93, .84], SP_EYE = [.75, 1, 1], SP_M = [.9, .97, 1];
function mSerpent(e, A) {
  const N = A.hi ? 19 : 11, breath = A.ak === 'breath', sweep = A.ak === 'sweep', sN = .36, Lg = 3.4;
  const rear = breath ? A.pull * .5 - A.hit * .2 : A.pull * .3, thrust = breath ? A.hit * .5 : A.hit * .9;
  const hx = sin(A.t * .9) * .14, hy = 1.72 + A.br * .04 + rear * .25 - thrust * .45, hz = .55 - rear * .5 + thrust * .8;
  const wig = A.ph + A.t * (.9 + A.mv), sw = sweep ? (A.pull - A.hit) * 2.6 : 0;
  for (let i = 1; i <= N; i++) {
    const s = i / N, r = .2 * Math.pow(1 - s, .6) + .045 + (s < .16 ? sin(s / .16 * PI) * .035 : 0);
    let x, y, z, up = 0;
    if (s < sN) { const u = 1 - s / sN; up = u; y = r + (hy - .12 - r) * sst(0, 1, u); z = -.35 + (hz + .25) * u * u - sin(u * PI) * .42 * (1 - thrust * .6); x = hx * u * u + sin(u * 3 + A.t * 1.3) * .05; }
    else { const v = (s - sN) / (1 - sN); y = r * .92; z = -.35 - v * Lg; x = sin(v * 6.5 - wig) * (.18 + .42 * v) * sst(0, .18, v) + sin(v * 3 + sw) * sw * v * .7; }
    const col = (i % 4 === 0) ? SP2 : SP;
    at(SPH, x, y, z, r, r * (1 + up * .5), max(r * (1.45 - up * .3), up > 0 ? 0 : .2), col);
    if (up > .08) at(SPH, x, y - r * .04, z + r * .5, r * .74, r * (.95 + up * .4), r * .8, SP_B);
    if (A.hi || !(i & 1)) atR(DROP, x, y + r * (.75 + up * .2), z - up * r * .5, -.95 - up * .5, 0, 0, .028, r * 1.25 + .07, .09, SP_F, .4);
  }
  atR(DROP, sin(-wig + 6.5) * .6, .08, -.35 - Lg, -PI / 2, .4, 0, .16, .5, .03, SP_F, .4);
  // head
  mPush(); mT(hx, hy, hz); mRX(.3 - rear * .7 + thrust * .2); mRY(hx * 1.5);
  put(SPH, .2, .17, .27, SP);
  at(SPH, 0, .06, -.05, .17, .13, .2, SP2);
  atR(BOX, 0, .0, .33, .08, 0, 0, .115, .07, .2, SP);
  at(SPH, 0, .05, .5, .1, .06, .07, SP2);
  at(SPH, 0, -.07, .08, .15, .09, .24, SP_B);
  const jaw = breath ? A.pull * .5 + A.hit * .75 : A.hit * .6 + A.pull * .2;
  mPush(); mT(0, -.08, .1); mRX(.12 + jaw); at(BOX, 0, -.02, .2, .1, .03, .22, SP_B); at(CONE, .07, 0, .36, .015, .06, .015, WHITE); at(CONE, -.07, 0, .36, .015, .06, .015, WHITE); mp--;
  atR(CONE, .08, -.05, .46, PI, 0, 0, .016, .07, .016, WHITE); atR(CONE, -.08, -.05, .46, PI, 0, 0, .016, .07, .016, WHITE);
  for (let s = -1; s <= 1; s += 2) {
    at(SPH, s * .135, .08, .16, .05, .05, .065, SP_EYE, 2.8);
    atR(SPH, s * .155, .085, .18, 0, 0, 0, .014, .042, .03, DARK);
    atR(BOX, s * .12, .15, .17, .2, s * .3, s * .25, .075, .018, .09, SP);
    atR(CONE, s * .1, .14, -.1, -1.0, 0, -s * .3, .045, .5, .045, HORN);
    atR(CONE, s * .16, .34, -.36, -.25, 0, -s * .75, .028, .24, .028, HORN);
    atR(CONE, s * .12, .3, -.3, -1.6, 0, -s * .2, .025, .2, .025, HORN);
    atR(DROP, s * .19, .0, -.1, -1.25, s * .5, -s * 1.15, .13, .5, .02, SP_F, .45);
    atR(DROP, s * .1, .0, .48, -1.9 + sin(A.t * 2 + s) * .2, s * .6, -s * .5, .014, .85, .014, SP_F, .8);
    at(SPH, s * .05, .07, .56, .016, .012, .016, DARK);
  }
  for (let i = 0; i < 3; i++) atR(DROP, 0, .15 - i * .02, -.12 - i * .13, -1.2 + sin(A.t * 2.2 + i) * .1, 0, 0, .05, .34 - i * .05, .09, SP_M, .25);
  if (breath && A.hit > .02) { gatR(CONE, 0, -.06, .5, -PI / 2, 0, 0, 1.7 * A.hit, 7, 1.7 * A.hit, [.8, .95, 1], .9, .5 * A.hit); gatR(CONE, 0, -.06, .5, -PI / 2, 0, 0, .8, 5.5, .8, WHITE, 1.2, .5 * A.hit); }
  if (breath && A.pull > .05) at(SPH, 0, -.08, .55, .1 * A.pull, .1 * A.pull, .1 * A.pull, [.85, .97, 1], 3);
  mp--;
}

// ---- 冰魄 ----
const ICE = [.6, .84, 1], ICE2 = [.82, .94, 1], ICE_D = [.2, .36, .7];
function mIceWisp(e, A) {
  const bob = sin(A.t * 1.6) * .09, cast = A.pull, nova = A.ak === 'slam', spin = A.t * (.8 + cast * 3);
  mT(0, .72 + bob, 0);
  gput(SPH, .46, .5, .46, ICE, .35, .32 + cast * .2);
  mPush(); mRY(spin * .6);
  gput(CRY, .24, .5, .24, ICE, .7, .85);
  put(CRY, .12, .28, .12, ICE2, 1.8 + cast * 2);
  gatR(CRY, 0, .0, 0, 0, PI / 4, 0, .3, .13, .3, ICE2, .5, .6);
  mp--;
  // eyes (always facing forward)
  for (let s = -1; s <= 1; s += 2) atR(SPH, s * .075, .06, .2, 0, 0, s * .3, .034, .016 + cast * .01, .02, ICE_D, .1);
  // tiara shards
  for (let i = -1; i <= 1; i++) atR(CRY, i * .14, .44 - abs(i) * .05, .0, 0, 0, -i * .4, .04, .15 - abs(i) * .03, .04, ICE2, .9);
  // orbiting shards
  const n = A.hi ? 6 : 4, rad = nova ? .55 + cast * .5 - A.hit * .3 : .56;
  for (let i = 0; i < n; i++) {
    const a = -spin + i * TAU / n, y = sin(A.t * 1.4 + i * 1.9) * .2;
    atR(CRY, sin(a) * rad, y, cos(a) * rad, .4, a, .3 + i, .055, .2, .055, i & 1 ? ICE : ICE2, .5 + cast);
  }
  gatR(DROP, 0, -.25, 0, PI + sin(A.t * 1.9) * .15, 0, sin(A.t * 1.3) * .15, .2, .75, .2, ICE2, .5, .5);
  if (nova && A.hit > .05) gput(SPH, 4.2 * A.hit, .8, 4.2 * A.hit, ICE2, .6, .25 * (1 - A.hit) + .05);
}

// ---- 劍傀 ----
const PW = [.5, .36, .24], PW2 = [.38, .26, .18], PDK = [.16, .15, .2], PRED = [.62, .12, .12], STRAW = [.8, .68, .4], STRAW_D = [.5, .4, .22], PAPER = [.96, .9, .62], STEEL = [.78, .82, .88], CYAN = [.45, .95, 1];
function mPuppet(e, A) {
  const mvk = min(1, A.mv), walk = sin(A.ph), bob = abs(cos(A.ph)) * .03 * mvk + sin(A.t * 1.5) * .015;
  const dash = A.ak === 'dash', sweep = A.ak === 'sweep', act = max(A.pull, A.hit);
  mS(1.12); mT(0, 1.0 + bob, dash ? A.hit * .2 : 0); mRX(mvk * .12 + (dash ? -A.pull * .25 + A.hit * .55 : -A.pull * .1 + A.hit * .2)); mRY(sweep ? A.pull * .9 - A.hit * 1.5 : 0);
  at(BOX, 0, 0, 0, .17, .1, .11, PDK);
  at(BOX, 0, .2, 0, .15, .12, .1, PW2);
  at(BOX, 0, .42, 0, .23, .13, .13, PW);
  at(CRY, 0, .42, .135, .05, .07, .03, CYAN, 2.4);
  at(BOX, 0, .55, 0, .26, .03, .15, PDK);
  mPush(); mT(0, -.08, .11); mRX(-.1 - mvk * .35 + sin(A.t * 2) * .05); at(BOX, 0, -.2, 0, .11, .2, .012, PRED); at(BOX, 0, -.36, .004, .11, .015, .014, GOLD); mp--;
  mPush(); mT(0, -.08, -.11); mRX(.12 + mvk * .45); at(BOX, 0, -.22, 0, .13, .22, .012, PDK); mp--;
  // head
  mPush(); mT(0, .74, 0); mRY(sin(A.t * .8) * .25 * (1 - mvk)); mRX(.06 + A.pull * .1);
  put(SPH, .125, .145, .125, MASK);
  at(BOX, 0, -.03, .13, .045, .13, .006, PAPER); at(BOX, 0, -.01, .137, .012, .08, .004, RED, .5);
  for (let s = -1; s <= 1; s += 2) at(SPH, s * .07, .03, .1, .024, .013, .018, CYAN, 3 + act * 2);
  put(CONE, .36, .17, .36, STRAW); at(CYL, 0, .0, 0, .365, .014, .365, STRAW_D); at(SPH, 0, .17, 0, .03, .03, .03, STRAW_D);
  at(CYL, 0, -.2, 0, .04, .1, .04, PW2);
  mp--;
  // sword arm (right = −X)
  const ra = sweep ? -.3 - A.pull * 2.4 + A.hit * 1.8 : dash ? -.3 - A.pull * .5 - A.hit * 1.2 : -.3 + walk * .4 * mvk - A.pull * 1.6 + A.hit * 1.2;
  mPush(); mT(-.3, .5, 0); put(SPH, .065, .065, .065, GOLD); mRZ(-.12); mRX(ra);
  at(SPH, 0, -.14, 0, .045, .16, .045, PW); mT(0, -.28, 0); put(SPH, .045, .045, .045, GOLD); mRX(-.35 - A.pull * .4);
  at(SPH, 0, -.13, 0, .04, .15, .04, PW2); mT(0, -.28, 0);
  mRX(dash ? lerp(1.35, 3.1, act) : 1.35 + (sweep ? act * 1.4 : 0));
  at(BOX, 0, .02, 0, .1, .016, .028, GOLD); at(CYL, 0, -.13, 0, .018, .15, .018, PDK); at(BLADE, 0, .035, 0, .046, 1.0, .013, STEEL, .12 + act * .5);
  if (act > .05) gat(BLADE, 0, .0, 0, .09, 1.12, .04, CYAN, .8, .45 * act);
  mp--;
  // off arm: two-finger sword seal raised while winding up
  mPush(); mT(.3, .5, 0); put(SPH, .065, .065, .065, GOLD); mRZ(.12); mRX(-.15 - walk * .4 * mvk - A.pull * 1.5);
  at(SPH, 0, -.14, 0, .045, .16, .045, PW); mT(0, -.28, 0); put(SPH, .045, .045, .045, GOLD); mRX(-.5 - A.pull * 1.1);
  at(SPH, 0, -.13, 0, .04, .15, .04, PW2); at(BOX, .0, -.2, -.05, .012, .16, .07, PRED);
  mp--;
  limb(.1, -.08, 0, walk * .6 * mvk - (dash ? A.hit * .8 : 0), .15 + max(0, -cos(A.ph)) * .7 * mvk, .03, .42, .42, .055, PW, PW2, PDK);
  limb(-.1, -.08, 0, -walk * .6 * mvk + (dash ? A.hit * .6 : 0), .15 + max(0, cos(A.ph)) * .7 * mvk, -.03, .42, .42, .055, PW, PW2, PDK);
}

// ---- 守墓石傀 ----
const SG = [.55, .54, .48], SG_L = [.7, .68, .6], SG_D = [.35, .35, .35], RUNE = [.4, 1, .85], RUST = [.5, .4, .32], ROPE = [.72, .14, .12];
function mGolem(e, A) {
  const mvk = min(1, A.mv), walk = sin(A.ph), bob = abs(cos(A.ph)) * .06 * mvk, br = A.br * .015;
  const slam = A.ak === 'slam', cast = A.ak === 'cast', punch = A.ak === 'bite', glow = 1.3 + max(A.pull, A.hit) * 2.6;
  if (cast && e.state === 'windup' && A.wp > .45) { const p = (A.wp - .45) / .55; worldAt(CRY, lerp(e.x, e.ax, p), e.y + 3.6 + sin(p * PI) * 5 - p * 3.4, lerp(e.z, e.az, p), .5, .45, .48, SG, 0); }
  mT(0, 1.26 + bob, 0); mRX(.1 + (slam ? -A.pull * .3 + A.hit * .5 : -A.pull * .1 + A.hit * .22)); mRZ(walk * .05 * mvk); mRY(punch ? -A.pull * .5 + A.hit * .6 : 0);
  atR(BOX, 0, 0, 0, 0, .06, 0, .56, .3, .44, SG_D);
  atR(BOX, 0, .72 + br, 0, .03, -.07, .03, .8, .56, .56, SG);
  atR(BOX, 0, 1.25 + br, .04, .12, .05, -.03, 1.05, .4, .66, SG_L);
  atR(CRY, .5, .95, .5, .2, .5, .3, .3, .36, .2, SG_L); atR(CRY, -.62, .5, .42, .1, 1.2, -.2, .26, .3, .2, SG_D); atR(CRY, -.3, 1.2, -.6, .4, .2, .1, .45, .5, .3, SG);
  // moss + grass tuft
  at(SPH, .55, 1.66 + br, -.05, .56, .16, .52, MOSS); at(SPH, -.55, 1.63 + br, -.12, .5, .14, .5, MOSS); at(SPH, .32, .98, .56, .3, .24, .08, MOSS);
  for (let i = 0; i < 3; i++) atR(DROP, .6 + i * .12, 1.76 + br, -.1 + i * .1, .2 - i * .2, i, .3 - i * .3, .04, .3, .02, LEAF);
  // shimenawa rope + paper charms
  at(CYL, 0, .28, 0, .86, .09, .62, ROPE);
  for (let i = -1; i <= 1; i++) atR(BOX, i * .34, .1 + abs(i) * .03, .62 - abs(i) * .04, .08 + sin(A.t * 2 + i) * .06, 0, 0, .075, .16, .008, PAPER, .1);
  // chest core
  at(CRY, 0, 1.05 + br, .6, .19, .26, .1, RUNE, glow);
  at(BOX, 0, 1.05 + br, .575, .34, .03, .012, RUNE, glow * .6); at(BOX, 0, 1.05 + br, .575, .03, .4, .012, RUNE, glow * .6);
  // head: heavy brow, two rune eyes, jaw
  mPush(); mT(0, 1.9 + br, .28); mRX(.12 + A.pull * .15); mRY(sin(A.t * .6) * .12);
  atR(BOX, 0, 0, 0, 0, .04, 0, .36, .28, .34, SG);
  atR(BOX, 0, .2, .04, -.08, 0, 0, .42, .1, .4, SG_D);
  at(BOX, 0, -.24, .08, .28, .09, .3, SG_L);
  for (let s = -1; s <= 1; s += 2) { at(BOX, s * .16, .02, .345, .085, .05, .01, RUNE, glow + 1.4); atR(CRY, s * .34, .3, -.1, 0, 0, -s * .5, .1, .24, .1, SG_D); }
  mp--;
  // swords of the fallen stuck in its back
  atR(BLADE, .42, 1.45, -.5, -.55, 0, -.3, .08, 1.5, .022, RUST); atR(BLADE, -.3, 1.4, -.55, -.75, 0, .28, .07, 1.25, .02, STEEL, .1);
  atR(BOX, .42, 1.45, -.5, -.55, 0, -.3, .2, .03, .04, GOLD);
  for (let s = -1; s <= 1; s += 2) {
    let a = .1 + walk * s * .35 * mvk;
    if (slam) a += -A.pull * 2.9 + A.hit * 3.1; else if (cast) a += s < 0 ? -A.pull * 2.6 + A.hit * 2.2 : 0; else if (punch) a += s < 0 ? A.pull * .9 - A.hit * 2.2 : -A.pull * .4;
    mPush(); mT(s * 1.3, 1.42 + br, 0); atR(CRY, 0, .05, 0, .3, s * .6, .2, .56, .5, .56, SG_D); mRZ(s * .16); mRX(a);
    atR(BOX, 0, -.5, 0, 0, s * .1, 0, .25, .42, .25, SG); mT(0, -.95, 0); mRX(-.25 - A.pull * .3);
    atR(BOX, 0, -.42, 0, 0, -s * .08, 0, .33, .48, .33, SG_L); at(BOX, 0, -.22, 0, .35, .045, .35, RUNE, glow * .55);
    atR(BOX, 0, -1.02, .02, .05, s * .15, 0, .4, .3, .4, SG_D); at(SPH, s * .1, -.5, .3, .2, .22, .08, MOSS);
    mp--;
    mPush(); mT(s * .4, -.2, 0); mRX(walk * s * .45 * mvk); atR(BOX, 0, -.4, 0, 0, s * .08, 0, .28, .42, .3, SG); at(BOX, 0, -.9, .08, .34, .16, .44, SG_D); mp--;
  }
  if (A.hi && A.pull > .05) for (let i = 0; i < 5; i++) { const a = A.t * 2 + i * 1.26; atR(CRY, sin(a) * 1.9, .3 + A.pull * (1 + i * .3), cos(a) * 1.9, a, a * 2, 0, .12, .11, .12, SG_L); }
}

// ---- 殘劍靈尊 ----
const B_ARM = [.16, .15, .3], B_ARM2 = [.24, .22, .42], B_ROBE = [.86, .84, .97], B_ROBE2 = [.56, .48, .86], B_IN = [.3, .26, .55], B_GH = [.7, .75, 1], B_FACE = [.93, .9, .92], B_HAIR = [.9, .9, .98], B_STEEL = [.55, .6, .74], B_CY = [.55, .9, 1], B_RD = [1, .35, .5];
function mBoss(e, A) {
  const t = A.t, bob = sin(t * 1.1) * .15, ph = e.phase, C1 = ph >= 3 ? B_RD : ph === 2 ? LILAC : B_CY, act = max(A.pull, A.hit);
  const sweep = A.ak === 'sweep', thrust = A.ak === 'dash' || A.ak === 'bite', castK = (A.ak === 'rain' || A.ak === 'summon' || A.ak === 'roar') ? 1 : 0;
  // sword wheel behind the back
  const nW = ph >= 2 ? 9 : 7, wspin = t * (.25 + (castK ? act * 2.5 : 0)) * (ph >= 3 ? 1.8 : 1);
  for (let k = 0; k < nW; k++) {
    mPush(); mT(0, 4.5 + bob, -1.05); mRZ(wspin + k * TAU / nW); mT(0, 1.15 + sin(t * 2 + k) * .06 + castK * act * .5, 0);
    put(BLADE, .14, 2.4, .036, B_STEEL, .3 + (ph - 1) * .3 + castK * act); at(BOX, 0, -.04, 0, .22, .03, .05, GOLD, .2); at(CYL, 0, -.34, 0, .03, .3, .03, B_ARM);
    if (A.hi) gput(BLADE, .27, 2.6, .09, C1, .7, .2 + (ph - 1) * .12 + castK * act * .3);
    mp--;
  }
  mT(0, bob, 0); mRX(thrust ? -A.pull * .16 + A.hit * .36 : castK ? -A.pull * .14 : 0); mRY(sweep ? A.pull * .9 - A.hit * 1.5 : 0);
  // robe: opaque pale skirt tapering into a spirit tail, darker under-layer, translucent aura
  const sw1 = sin(t * .8) * .05, sw2 = sin(t * .6) * .06;
  for (let i = 0; i < 7; i++) { const a = i * TAU / 7 + .25; mPush(); mT(sin(a) * .4, 3.78, cos(a) * .3); mRY(a); mRX(PI - .12 + sin(t * .9 + i * 1.7) * .05); put(DROP, .5, 3.25 + (i & 1 ? .35 : 0), .27, i & 1 ? B_ROBE2 : B_ROBE, .1); mp--; }
  atR(DROP, 0, 3.7, 0, PI + sw1, 0, sw2, .78, 3.95, .66, B_IN, .1);
  atR(DROP, 0, 3.6, -.35, PI - .3 + sin(t * .9) * .06, 0, 0, .7, 4.3, .5, B_ROBE2, .12);
  gatR(DROP, 0, 3.9, 0, PI + sw1, 0, sw2, 1.8, 4.2, 1.5, C1, .5, .3);
  for (let i = 0; i < 3; i++) gatR(DROP, (i - 1) * .9, 2.3, -.3, PI + sin(t * 1.3 + i * 2) * .22, 0, (i - 1) * .28 + sin(t + i) * .1, .42, 2.4, .36, i === 1 ? B_ROBE2 : C1, .6, .45);
  // waist sash + armour skirt plates
  at(SPH, 0, 3.6, 0, .6, .42, .46, B_IN); at(CYL, 0, 3.55, 0, .64, .12, .5, GOLD, .15); at(CRY, 0, 3.6, .5, .1, .14, .06, C1, 2.5);
  for (let i = -1; i <= 1; i += 2) { atR(BOX, i * .62, 3.05, .2, .1 + sin(t * 1.2 + i) * .05, i * -.9, 0, .26, .46, .04, B_ARM2); atR(BOX, i * .62, 2.62, .23, .1, i * -.9, 0, .26, .035, .045, GOLD, .15); }
  // torso
  at(SPH, 0, 4.15, 0, .76, .62, .5, B_ARM); at(SPH, 0, 4.2, .14, .56, .5, .42, B_ARM2);
  at(CRY, 0, 4.2, .53, .17, .25, .09, C1, 3 + act * 2);
  atR(BOX, .26, 4.45, .36, .5, 0, -.6, .05, .42, .05, B_ROBE, .1); atR(BOX, -.26, 4.45, .36, .5, 0, .6, .05, .42, .05, B_ROBE, .1);
  at(CYL, 0, 4.66, 0, .34, .14, .32, GOLD, .15);
  for (let s = -1; s <= 1; s += 2) {
    at(SPH, s * 1.15, 4.58, 0, .58, .4, .56, B_ARM2); at(SPH, s * 1.22, 4.44, 0, .64, .15, .62, GOLD, .12);
    atR(CONE, s * 1.42, 4.8, 0, 0, 0, -s * .95, .17, .78, .17, GOLD, .15);
  }
  // head: pale spirit face, long silver hair, golden crown
  mPush(); mT(0, 5.16, .04); mRX(.06 + (castK ? -act * .25 : 0)); mRY(sin(t * .5) * .1);
  put(SPH, .29, .34, .29, B_FACE, .12);
  at(SPH, 0, .1, -.06, .32, .3, .31, B_HAIR, .1);
  atR(DROP, 0, .15, -.2, PI + .16 + sin(t * 1.1) * .05, 0, 0, .36, 2.7, .17, B_HAIR, .12);
  for (let s = -1; s <= 1; s += 2) {
    atR(SPH, s * .12, -.01, .265, 0, 0, s * .32, .075, .02, .03, C1, 4 + act * 3);
    atR(DROP, s * .27, .1, .08, PI + sin(t * 1.3 + s) * .06, 0, s * .1, .07, 1.5, .06, B_HAIR, .12);
    atR(BLADE, s * .2, .36, -.02, -.2, 0, -s * .5, .06, .6, .025, GOLD, .25);
  }
  at(SPH, 0, .42, -.05, .17, .17, .17, B_HAIR, .1); atR(CYL, -.32, .44, -.05, 0, 0, -PI / 2, .025, .64, .025, GOLD, .2);
  atR(BLADE, 0, .42, .02, -.1, 0, 0, .08, .85, .03, GOLD, .25); at(CRY, 0, .22, .275, .04, .06, .03, C1, 3.5);
  mp--;
  // sword arm (right): idle = blade upright before the body
  let a1 = -.5 + sin(t * .9) * .04, th = .7, spR = -.3, el = -.3;
  if (sweep) { a1 = lerp(a1, -1.4, act); th = lerp(th, PI, act); spR = lerp(spR, -.7, act); el = lerp(el, 0, act); }
  else if (thrust) { a1 = lerp(a1, -1.5, act); th = lerp(th, PI, act); el = lerp(el, 0, act); }
  else if (castK) { a1 = lerp(a1, -2.95, act); th = lerp(th, PI, act); el = lerp(el, 0, act); }
  mPush(); mT(-1.2, 4.45, 0); mRZ(spR); mRX(a1);
  at(SPH, 0, -.5, 0, .27, .62, .27, B_ROBE, .08); mT(0, -1.0, 0); mRX(el);
  at(SPH, 0, -.4, 0, .22, .5, .22, B_ROBE2, .1); atR(DROP, 0, -.2, -.1, PI - .5, 0, 0, .3, 1.3, .12, B_ROBE, .1);
  at(BOX, 0, -.66, 0, .22, .26, .22, B_ARM); at(BOX, 0, -.42, 0, .245, .04, .245, GOLD, .15);
  mT(0, -.98, 0); mRZ(.55 * (1 - act)); mRX(th);
  at(BOX, 0, 0, 0, .66, .07, .13, GOLD, .2); at(CYL, 0, -.62, 0, .07, .6, .07, B_ARM2); at(CRY, 0, -.72, 0, .13, .15, .13, C1, 2.5);
  at(BOX, 0, 1.6, 0, .31, 1.55, .06, B_STEEL, .15); at(BOX, 0, 1.45, 0, .04, 1.35, .07, C1, 2.2 + act * 3);
  atR(BLADE, .05, 3.4, 0, 0, 0, .07, .27, .8, .055, B_STEEL, .25); atR(BLADE, -.06, 4.35, 0, 0, 0, -.12, .2, .7, .05, B_STEEL, .35);
  gat(BLADE, 0, -.05, 0, .5, 5.4, .15, C1, .8, .25 + act * .4);
  mp--;
  // off arm (left): sword seal at the chest, raised when casting
  mPush(); mT(1.2, 4.45, 0); mRZ(.25 + castK * act * .5); mRX(-.55 - castK * act * 2.2 - (sweep ? act * .4 : 0));
  at(SPH, 0, -.5, 0, .27, .62, .27, B_ROBE, .08); mT(0, -1.0, 0); mRX(-1.35 + castK * act * .9); mRZ(-.55 * (1 - castK * act));
  at(SPH, 0, -.4, 0, .22, .5, .22, B_ROBE2, .1); atR(DROP, 0, -.2, -.1, PI - .5, 0, 0, .3, 1.3, .12, B_ROBE, .1);
  at(BOX, 0, -.66, 0, .22, .26, .22, B_ARM); at(BOX, 0, -.42, 0, .245, .04, .245, GOLD, .15);
  at(SPH, 0, -1.02, 0, .15, .19, .15, B_FACE, .2); at(SPH, 0, -1.26, 0, .04, .16, .04, B_FACE, .2);
  if (castK && act > .05) gat(SPH, 0, -1.4, 0, .5 * act, .5 * act, .5 * act, C1, 2, .6);
  mp--;
  // orbiting rune crystals
  if (A.hi) for (let i = 0; i < 4; i++) { const a = t * .9 + i * PI / 2; atR(CRY, sin(a) * 2.3, 2.6 + sin(t * 1.3 + i) * .4, cos(a) * 2.3, 0, a * 2, 0, .11, .22, .11, C1, 2.2); }
}

// ---- [XX route] 青冥林 models: 灰狼 / 山豬 / 墨蛛 / 古木精 / 白額山君, and the human figure (rivals, plaza people; fallback
//      renderer when the route build lane's figure batch is absent) ----
const GWOLF = Object.assign({}, WOLF, { fur: [.5, .52, .54], back: [.3, .31, .34], belly: [.82, .8, .76], chest: [.86, .84, .8], sock: [.2, .2, .22], earIn: [.3, .28, .3], tail: [.46, .48, .5], tip: [.86, .86, .84], mane: null, k: 1.3 });
function mGreyWolf(e, A) { mCanine(e, A, GWOLF); }
const BOAR = [.36, .26, .2], BOAR_D = [.2, .14, .11], BOAR_S = [.52, .4, .3], TUSK = [.95, .92, .82];
function mBoar(e, A) {
  const run = min(1.2, A.mv), ph = A.ph, dash = A.ak === 'dash', lunge = A.hit, crouch = A.pull * (dash ? .14 : .06);
  mT(0, .52 - crouch + sin(ph * 2) * .03 * run, lunge * (dash ? .1 : .3)); mRX(A.pull * .18 - lunge * .15 + (dash ? .12 : 0));
  at(SPH, 0, .08, -.05, .36, .34, .58, BOAR); at(SPH, 0, .2, .18, .34, .32, .36, BOAR_D);
  at(SPH, 0, -.06, -.04, .28, .2, .48, BOAR_S);
  for (let i = 0; i < 6; i++) { const u = i / 5; atR(DROP, 0, .38 - u * .1, .3 - u * .7, -.4 - u * .3, 0, 0, .06, .22 - u * .06, .04, BOAR_D, 0); }
  const sw = .8 * min(1, run) + (dash ? .4 : 0);
  limb(.17, -.12, .3, sin(ph) * sw, .3 + max(0, cos(ph)) * .6 * run, .04, .2, .18, .07, BOAR_D, BOAR_D, DARK);
  limb(-.17, -.12, .3, -sin(ph) * sw, .3 + max(0, -cos(ph)) * .6 * run, -.04, .2, .18, .07, BOAR_D, BOAR_D, DARK);
  limb(.17, -.12, -.36, -sin(ph) * sw, -.4 + max(0, -cos(ph)) * .5 * run, .04, .2, .18, .075, BOAR, BOAR_D, DARK);
  limb(-.17, -.12, -.36, sin(ph) * sw, -.4 + max(0, cos(ph)) * .5 * run, -.04, .2, .18, .075, BOAR, BOAR_D, DARK);
  mPush(); mT(0, .12, .55); mRX(-.25 + A.pull * .3 - lunge * .45 + sin(A.t * .9) * .05);
  put(SPH, .24, .22, .26, BOAR_D);
  atR(CYL, 0, -.04, .16, PI / 2, 0, 0, .12, .2, .11, BOAR_S); at(SPH, 0, -.04, .37, .11, .09, .03, [.5, .32, .3]);
  for (let s = -1; s <= 1; s += 2) {
    atR(CONE, s * .12, -.06, .27, -.6, 0, s * .5, .03, .2, .03, TUSK);
    at(SPH, s * .12, .08, .15, .03, .03, .02, [1, .45, .2], 1.6);
    mPush(); mT(s * .14, .18, -.05); mRZ(-s * .5); put(CONE, .06, .14, .04, BOAR_D); mp--;
  }
  mp--;
  mPush(); mT(0, .2, -.6); mRX(-1.2 + sin(A.t * 4) * .3); put(CYL, .02, .18, .02, BOAR_D); mp--;
}
const SPD = [.1, .08, .14], SPD2 = [.2, .14, .26], SPR = [.85, .16, .3], SPEYE = [1, .25, .35];
function mSpider(e, A) {
  const run = min(1.2, A.mv), ph = A.ph, cast = A.ak === 'cast', lunge = A.hit, rear = cast ? A.pull * .5 : 0;
  mT(0, .38 + sin(A.t * 2.4) * .015, lunge * .2);
  // abdomen + marking
  mPush(); mT(0, .12, -.36); mRX(-.35 - rear); put(SPH, .36, .3, .44, SPD); at(CRY, 0, .26, 0, .1, .02, .16, SPR, 1.6); at(SPH, 0, .05, -.4, .08, .08, .06, SPD2); mp--;
  put(SPH, .22, .16, .24, SPD2);
  mPush(); mT(0, .02, .22); mRX(lunge * .3 - A.pull * .2); put(SPH, .14, .12, .14, SPD);
  for (let i = 0; i < 4; i++) at(SPH, (i - 1.5) * .045, .07 + (i & 1) * .03, .11, .025, .025, .02, SPEYE, 2.2);
  for (let s = -1; s <= 1; s += 2) atR(CONE, s * .05, -.08, .12, PI * .9, 0, s * .2, .03, .14 + A.pull * .05, .03, SPD2);
  mp--;
  for (let s = -1; s <= 1; s += 2) for (let k = 0; k < 4; k++) {
    const g = ph * 1.4 + k * 1.6 + (s > 0 ? 0 : PI), lift = max(0, sin(g)) * .35 * min(1, run), sw = cos(g) * .25 * min(1, run);
    mPush(); mT(s * .16, .02, .14 - k * .12); mRY(s * (.55 - k * .38) + sw); mRZ(s * (1.05 + lift));
    at(CYL, 0, 0, 0, .025, .42, .025, SPD2); mT(0, .42, 0); mRZ(-s * 2.2 - (cast && k === 0 ? -s * A.pull * .8 : 0)); at(CYL, 0, 0, 0, .018, .5, .018, SPD); mp--;
  }
}
const BARK = [.36, .27, .18], BARK2 = [.27, .2, .14], MOSS2 = [.32, .5, .22], TLEAF = [.24, .44, .2], TEYE = [.6, 1, .5];
function mTreant(e, A) {
  const mvk = min(1, A.mv), walk = sin(A.ph), sweep = A.ak === 'sweep', cast = A.ak === 'cast', act = max(A.pull, A.hit);
  mT(0, abs(walk) * .04 * mvk, 0); mRY(sweep ? A.pull * .8 - A.hit * 1.4 : 0); mRX(mvk * .06 + (cast ? -A.pull * .15 : 0));
  // roots / feet
  for (let k = 0; k < 4; k++) { const a = k * TAU / 4 + .4; atR(CONE, sin(a) * .35, 0, cos(a) * .35, 0, a, -1.2, .14, .55, .1, BARK2); }
  mPush(); mT(.2, 0, 0); mRX(walk * .4 * mvk); at(CYL, 0, 0, 0, .17, .7, .17, BARK2); mp--;
  mPush(); mT(-.2, 0, 0); mRX(-walk * .4 * mvk); at(CYL, 0, 0, 0, .17, .7, .17, BARK2); mp--;
  at(CYL, 0, .6, 0, .38, 1.5, .34, BARK); at(SPH, 0, 2.1, 0, .42, .38, .38, BARK);
  at(SPH, .15, 1.3, .26, .14, .22, .08, MOSS2); at(SPH, -.2, 1.7, .22, .12, .16, .08, MOSS2);
  // face
  for (let s = -1; s <= 1; s += 2) { at(SPH, s * .13, 2.08, .33, .07, .05, .04, DARK); at(SPH, s * .13, 2.08, .36, .035, .03, .02, TEYE, 2.6 + act * 2); }
  at(BOX, 0, 1.86, .34, .1, .02 + A.pull * .04, .02, DARK);
  // crown
  for (let k = 0; k < 7; k++) { const a = k * TAU / 7; atR(DROP, sin(a) * .22, 2.35, cos(a) * .22, -1.4 + sin(A.t * 1.2 + k) * .06, a, 0, .38, .7, .3, k & 1 ? TLEAF : MOSS2, 0); }
  // branch arms
  for (let s = -1; s <= 1; s += 2) {
    const ra = sweep ? -.4 - A.pull * 1.8 * (s < 0 ? 1 : .4) + A.hit * 1.7 : cast ? -.6 - A.pull * 2.2 : -.25 + walk * .3 * mvk * s;
    mPush(); mT(s * .4, 1.75, 0); mRZ(s * (.5 + (cast ? A.pull * .5 : 0))); mRX(ra);
    at(CYL, 0, -.9, 0, .1, .9, .1, BARK); mT(0, -.9, 0); mRX(-.5 - act * .3);
    at(CYL, 0, -.7, 0, .07, .7, .07, BARK2); mT(0, -.7, 0);
    for (let k = 0; k < 3; k++) atR(CONE, 0, 0, 0, PI + (k - 1) * .45, 0, (k - 1) * .3, .04, .35, .04, BARK2);
    at(DROP, s * .05, .1, 0, .16, .3, .1, TLEAF);
    mp--;
  }
}
const TG = [.92, .58, .22], TG_D = [.08, .07, .08], TG_W = [.97, .95, .9], TG_EYE = [1, .86, .3];
function mTiger(e, A) {
  const run = min(1.2, A.mv), ph = A.ph, dash = A.ak === 'dash', roar = A.ak === 'cast' || A.ak === 'roar', lunge = A.hit, crouch = A.pull * (dash ? .22 : .1);
  const sweep = A.ak === 'sweep';
  mT(0, .95 - crouch + sin(ph * 2) * .04 * run, lunge * (dash ? .2 : .45)); mRX(A.pull * .14 - lunge * .16 - (roar ? A.pull * .2 : 0)); mRY(sweep ? A.pull * 1.2 - A.hit * 2.4 : 0);
  put(SPH, .42, .4, .95, TG); at(SPH, 0, -.14, .05, .36, .25, .82, TG_W);
  for (let i = 0; i < 7; i++) { const z = .55 - i * .17; for (let s = -1; s <= 1; s += 2) atR(BOX, s * .3, .12, z, 0, 0, s * .9, .03, .2, .035, TG_D); atR(BOX, 0, .39, z, 0, 0, 0, .2, .025, .03, TG_D); }
  const sw = .8 * min(1, run) + (dash ? .5 * lunge : 0);
  limb(.24, -.18, .55, sin(ph) * sw - A.pull * .4 - (dash ? lunge * 1.2 : 0), .25 + max(0, cos(ph)) * .7 * run, .05, .42, .4, .12, TG, TG, TG_W);
  limb(-.24, -.18, .55, -sin(ph) * sw - A.pull * .4 - (dash ? lunge * 1.2 : 0), .25 + max(0, -cos(ph)) * .7 * run, -.05, .42, .4, .12, TG, TG, TG_W);
  limb(.25, -.15, -.62, -sin(ph) * sw + A.pull * .35, -.55 + max(0, -cos(ph)) * .5 * run, .05, .45, .42, .13, TG, TG, TG_W);
  limb(-.25, -.15, -.62, sin(ph) * sw + A.pull * .35, -.55 + max(0, cos(ph)) * .5 * run, -.05, .45, .42, .13, TG, TG, TG_W);
  // head
  mPush(); mT(0, .3, .98); mRX(-.1 - A.pull * .2 + lunge * .25 - (roar ? A.pull * .6 : 0) + sin(A.t * .6) * .04); mRY(sin(A.t * .4) * .15 * (1 - min(1, run)));
  put(SPH, .34, .3, .32, TG); at(SPH, 0, -.1, .2, .26, .17, .2, TG_W);
  at(SPH, 0, .14, .2, .2, .08, .14, TG_W);                                    // the white brow (白額)
  at(BOX, 0, .2, .3, .06, .01, .012, TG_D); at(BOX, 0, .15, .32, .08, .01, .012, TG_D); at(BOX, 0, .1, .33, .06, .01, .012, TG_D); at(BOX, 0, .15, .32, .01, .06, .012, TG_D);   // 王
  at(SPH, 0, -.02, .42, .07, .05, .04, [.3, .18, .16]);
  const jaw = (roar ? A.pull : 0) * .5 + (A.ak === 'bite' ? A.pull * .3 : 0);
  atR(SPH, 0, -.2, .2, jaw, 0, 0, .2, .07, .18, TG_W);
  for (let s = -1; s <= 1; s += 2) {
    at(SPH, s * .13, .06, .28, .05, .04, .03, TG_EYE, 2.2); at(SPH, s * .14, .06, .31, .015, .035, .012, DARK);
    mPush(); mT(s * .22, .25, 0); mRZ(-s * .4); put(CONE, .09, .16, .05, TG); at(CONE, 0, .02, .02, .05, .1, .02, TG_W); mp--;
    atR(CONE, s * .06, -.13, .34, PI, 0, 0, .02, .09 + jaw * .1, .02, TG_W);
  }
  mp--;
  // tail
  mPush(); mT(0, .2, -.95); mRY(sin(A.t * 1.4) * .3 + (sweep ? (A.pull - A.hit) * 1.6 : 0)); mRX(-1.2 + sin(A.t * 1.1) * .15 + run * .4);
  for (let i = 0; i < 4; i++) { at(CYL, 0, 0, 0, .07 - i * .008, .32, .07 - i * .008, i & 1 ? TG_D : TG); mT(0, .3, 0); mRX(.25); }
  at(SPH, 0, .05, 0, .07, .12, .07, TG_D); mp--;
}
// human figure: look tokens 'man|woman|boy, colours…, headwear, weapon'; poses: guard bow kneel sit cheer (e.pose) + attacks (A.ak)
const HSKIN = [.97, .82, .7], HHAIR = [.09, .07, .08];
const LOOKC = { patched: [.56, .5, .4], ochre: [.74, .54, .28], grey: [.6, .61, .64], blue: [.3, .43, .68], black: [.14, .14, .17], teal: [.3, .62, .6], lilac: [.74, .62, .9], white: [.93, .93, .91],
  indigo: [.26, .28, .52], silver: [.82, .84, .88], gold: [.92, .74, .34], brown: [.46, .33, .22], red: [.72, .2, .18], green: [.38, .58, .38], cyan: [.42, .72, .82], pink: [.92, .64, .74], sect: [.92, .94, .98], jade: [.55, .82, .72] };
function parseLook(s) {
  const o = { robe: null, robe2: null, head: '', wpn: '', female: false, k: 1, w: 1, skin: HSKIN, hair: HHAIR };
  for (const k of String(s || '').split(',')) {
    if (k === 'woman') o.female = true; else if (k === 'boy') o.k = .84; else if (k === 'big') { o.k = 1.08; o.w = 1.25; } else if (k === 'stocky') o.w = 1.18;
    else if (k === 'old') o.hair = [.82, .82, .8]; else if (LOOKC[k]) { if (!o.robe) o.robe = LOOKC[k]; else if (!o.robe2) o.robe2 = LOOKC[k]; }
    else if (/^(headband|strawhat|veil|topknot|mask|monkCap|bun)$/.test(k)) o.head = k; else if (/^(staff|sabre|spear|sword|daggers2|fan|fists|flyingSword)$/.test(k)) o.wpn = k;
  }
  o.robe = o.robe || LOOKC.grey; o.robe2 = o.robe2 || [o.robe[0] * .55, o.robe[1] * .55, o.robe[2] * .55]; o.dark = [o.robe[0] * .42, o.robe[1] * .42, o.robe[2] * .45];
  return o;
}
function hWeapon(L, act, glow, left) {
  const w = L.wpn, G = glow ? .3 + act * .6 : .12 + act * .5;
  if (w === 'sword' || w === 'flyingSword') { at(BOX, 0, .02, 0, .08, .014, .025, GOLD); at(CYL, 0, -.12, 0, .016, .13, .016, PDK); at(BLADE, 0, .03, 0, .035, .86, .01, STEEL, G); if (act > .1) gat(BLADE, 0, 0, 0, .07, .95, .03, glow ? [1, .9, .55] : CYAN, .7, .4 * act); }
  else if (w === 'sabre') { at(BOX, 0, .02, 0, .07, .014, .03, GOLD); at(CYL, 0, -.12, 0, .018, .13, .018, PDK); atR(BLADE, 0, .03, 0, 0, 0, .08, .06, .74, .012, STEEL, G); }
  else if (w === 'daggers2') { at(CYL, 0, -.06, 0, .014, .08, .014, PDK); at(BLADE, 0, .02, 0, .028, .3, .01, STEEL, G); }
  else if (w === 'fan' && !left) { atR(DROP, 0, .02, .02, 0, 0, 0, .2, .3, .02, [.6, .5, .9], .2 + act * .4); }
}
function mHuman(e, A) {
  const L = e.lk || (e.lk = parseLook(e.look)), mvk = min(1, A.mv), walk = sin(A.ph), pose = e.pose || '', ak = A.ak, act = max(A.pull, A.hit), F = L.female;
  const kneel = pose === 'kneel', sit = pose === 'sit', bow = pose === 'bow', cheer = pose === 'cheer', guard = pose === 'guard' || e.state === 'chase' || e.state === 'windup' || e.state === 'strike' || e.state === 'recover';
  const slash = ak === 'slash' || ak === 'sweep', thrust = ak === 'thrust' || ak === 'bite', cast = ak === 'cast', spin = ak === 'spin', dash = ak === 'dash';
  const hipY = sit ? .3 : kneel ? .5 : .9 - (guard ? .05 : 0) - (dash ? A.pull * .15 : 0), bob = sit || kneel ? 0 : abs(cos(A.ph)) * .03 * mvk + sin(A.t * 1.6) * .008;
  mS(L.k);
  mT(0, 0, dash ? A.hit * .25 : thrust ? A.hit * .15 : 0);
  if (spin) mRY(-A.pull * .8 + A.hit * TAU);
  // legs
  if (sit) { limb(.1, hipY, .02, -1.45, .05, .02, .42, .42, .06, L.dark, L.dark, PDK); limb(-.1, hipY, .02, -1.4, .2, -.02, .42, .42, .06, L.dark, L.dark, PDK); }
  else if (kneel) { limb(.11, hipY, 0, -1.45, 1.5, .03, .42, .42, .06, L.dark, L.dark, PDK); limb(-.11, hipY, 0, .05, 1.55, -.03, .42, .42, .06, L.dark, L.dark, PDK); }
  else {
    const st = guard && !mvk ? .25 : 0;
    limb(.1, hipY + bob, 0, walk * .6 * mvk - st - (dash ? A.hit * .7 : 0), .15 + max(0, -cos(A.ph)) * .7 * mvk + st * .8, .03 + st * .2, .42, .42, .06, L.dark, L.dark, PDK);
    limb(-.1, hipY + bob, 0, -walk * .6 * mvk + st * .6 + (dash ? A.hit * .5 : 0), .15 + max(0, cos(A.ph)) * .7 * mvk + st * .4, -.03 - st * .2, .42, .42, .06, L.dark, L.dark, PDK);
  }
  mT(0, hipY + bob, 0);
  mRX((sit ? .25 : kneel ? .15 : 0) + (bow ? .35 : 0) + mvk * .08 + (guard ? .08 : 0) + (dash ? A.hit * .3 : 0) - (cast ? A.pull * .08 : 0) + (e.slump || 0));
  if (slash) mRY(A.pull * .7 - A.hit * 1.3);
  // robe skirt, torso, sash
  if (!sit) at(CONE, 0, -(F ? .82 : .62), 0, (F ? .3 : .25) * L.w, (F ? 1.08 : .86), (F ? .27 : .21) * L.w, L.robe);
  at(SPH, 0, .02, 0, .17 * L.w, .14, .13 * L.w, L.robe);
  at(BOX, 0, .28, 0, (F ? .16 : .19) * L.w, .2, .11 * L.w, L.robe);
  at(CYL, 0, .04, 0, .18 * L.w, .07, .135 * L.w, L.robe2);
  atR(BOX, 0, .32, .1, 0, 0, .5, .015, .16, .01, L.robe2); atR(BOX, 0, .32, .1, 0, 0, -.5, .015, .16, .01, L.robe2);
  // head
  mPush(); mT(0, .63, 0); mRX((bow ? .35 : 0) + (e.state === 'yield' || pose === 'sit' ? .35 : 0) - (cheer ? .2 : 0)); mRY(sin(A.t * .7 + e.seed * 9) * .18 * (1 - mvk) * (guard ? .3 : 1));
  at(CYL, 0, -.12, 0, .045, .1, .045, L.skin);
  put(SPH, .11, .125, .115, L.skin);
  at(SPH, 0, .035, -.015, .118, .108, .115, L.hair);
  for (let s = -1; s <= 1; s += 2) at(SPH, s * .042, .01, .1, .014, .017, .01, DARK);
  const h = L.head;
  if (h === 'topknot') { at(SPH, 0, .14, -.02, .05, .05, .05, L.hair); at(CYL, 0, .17, -.02, .008, .04, .07, GOLD); }
  else if (h === 'headband') at(CYL, 0, .02, -.01, .12, .03, .12, L.robe2);
  else if (h === 'strawhat') { at(CONE, 0, .07, 0, .34, .16, .34, STRAW); at(CYL, 0, .065, 0, .345, .012, .345, STRAW_D); }
  else if (h === 'veil') { at(CYL, 0, .1, 0, .2, .015, .2, STRAW_D); gat(CYL, 0, -.32, 0, .195, .42, .195, [.95, .95, .95], 0, .35); }
  else if (h === 'mask') at(BOX, 0, -.05, .09, .09, .045, .035, PDK);
  else if (h === 'monkCap') at(SPH, 0, .06, -.01, .118, .075, .118, L.robe2);
  if (F && h !== 'veil') { at(SPH, 0, .1, -.08, .06, .06, .06, L.hair); at(DROP, 0, -.32, -.1, .08, .38, .05, L.hair); }
  mp--;
  // arms (right = −X holds the weapon)
  const ws = L.wpn, two = ws === 'staff' || ws === 'spear';
  let ra = -.25 + walk * .4 * mvk, rb = -.3, la = -.15 - walk * .4 * mvk, lb = -.3, rz = -.12, lz = .12;
  if (guard) { ra = -.75; rb = -.9; la = -.55; lb = -1.1; }
  if (bow) { ra = -.85; rb = -1.5; la = -.85; lb = -1.5; rz = .25; lz = -.25; }
  if (cheer) { ra = -2.8; rb = -.2; la = -2.8; lb = -.2; }
  if (kneel) { ra = -.3; rb = -.6; la = .1; lb = -.2; }
  if (sit) { ra = -.5; rb = -.8; la = -.5; lb = -.8; }
  if (slash) { ra = -.4 - A.pull * 2.2 + A.hit * 1.9; rb = -.3 - A.pull * .5; }
  if (thrust) { ra = -.6 - A.pull * .3 - A.hit * .9; rb = -.2 + A.pull * -1.2 + A.hit * 1.1; }
  if (cast) { ra = -.6 - A.pull * 1.0 - A.hit * .5; rb = -.4 + A.hit * .3; la = ra; lb = rb; }
  if (spin || dash) { ra = -1.4; rb = -.2; }
  if (two && !cast) { la = ra; lb = rb; }
  mPush(); mT(-(F ? .18 : .22) * L.w, .43, 0); put(SPH, .055, .055, .055, L.robe); mRZ(rz); mRX(ra);
  at(SPH, 0, -.13, 0, .05, .15, .05, L.robe); mT(0, -.27, 0); mRX(rb);
  at(SPH, 0, -.12, 0, .042, .14, .042, L.robe); mT(0, -.26, 0); put(SPH, .035, .035, .035, L.skin);
  mRX(1.35 + (slash ? act * 1.2 : 0));
  if (ws === 'staff') { at(CYL, 0, -.85, 0, .022, 1.7, .022, [.42, .3, .18]); at(CYL, 0, .82, 0, .03, .06, .03, GOLD); at(CYL, 0, -.88, 0, .03, .06, .03, GOLD); }
  else if (ws === 'spear') { at(CYL, 0, -.75, 0, .02, 1.85, .02, [.38, .26, .16]); at(CONE, 0, 1.1, 0, .04, .26, .015, STEEL, .2 + act * .4); at(SPH, 0, 1.08, 0, .04, .03, .04, PRED); }
  else if (!kneel && !sit) hWeapon(L, act, e.glow, false);
  mp--;
  mPush(); mT((F ? .18 : .22) * L.w, .43, 0); put(SPH, .055, .055, .055, L.robe); mRZ(lz); mRX(la);
  at(SPH, 0, -.13, 0, .05, .15, .05, L.robe); mT(0, -.27, 0); mRX(lb);
  at(SPH, 0, -.12, 0, .042, .14, .042, L.robe); mT(0, -.26, 0); put(SPH, .035, .035, .035, L.skin);
  if (ws === 'daggers2' && !kneel && !sit) { mRX(1.35); hWeapon(L, act, e.glow, true); }
  mp--;
  // the named rival's flying sword: a gold blade orbiting behind the shoulders
  if (ws === 'flyingSword' && !kneel && !sit) { const a = A.t * 1.6; gatR(BLADE, sin(a) * .5, .7 + sin(a * 2) * .08, -.45 + cos(a) * .25, PI / 2, a, 0, .05, .9, .015, [1, .86, .45], 1.4, .75); }
}

// ---- [realms] 野兔 (brown-grey, long ears, puff tail; hop squash) — visibly unlike the engine's white 垂耳兔 pets ----
const HR = [.61, .525, .44], HR_D = [.47, .4, .33], HR_B = [.85, .8, .72], HR_IN = [.93, .7, .7];
function mHare(e, A) {
  const run = min(1, A.mv), hp = run > .05 ? abs(sin(A.ph * .9)) : 0, up = hp * .14 * run, sq = 1 + (hp - .5) * .16 * run, br = A.br * .01;
  const nib = run < .05 ? max(0, sin(A.t * 1.3)) * .25 : 0, flop = sin(A.t * 1.7 + e.seed * 9) * .12;
  mT(0, .15 + up, 0); mRX(-run * .18 + hp * .2 * run);
  put(SPH, .13, .12 * sq + br, .19 / sq, HR);
  at(SPH, 0, -.035, .03, .1, .085, .15, HR_B);
  for (let s = -1; s <= 1; s += 2) {
    at(SPH, s * .075, -.02, -.07, .065, .085, .1, HR_D);                                        // haunches
    at(SPH, s * .065, -.12 + up * .3, -.05 + hp * .06 * run, .035, .028, .09, HR_D);          // hind feet
    at(SPH, s * .045, -.1, .12 - hp * .05 * run, .026, .05, .03, HR);                          // forepaws
  }
  at(SPH, 0, .03, -.19, .045, .045, .045, WHITE);                                               // puff tail
  mPush(); mT(0, .08 - nib * .1, .16); mRX(.15 + nib - run * .1);
  put(SPH, .08, .075, .09, HR);
  at(SPH, 0, -.025, .06, .045, .035, .04, HR_B);
  at(SPH, 0, -.015, .095, .013, .011, .01, PINK);
  for (let s = -1; s <= 1; s += 2) {
    at(SPH, s * .048, .022, .045, .016, .019, .014, DARK);
    mPush(); mT(s * .033, .06, -.025); mRZ(-s * (.18 + run * .1)); mRX(-.35 - run * .5 + flop * s);
    at(SPH, 0, .1, 0, .026, .12, .017, HR); at(SPH, 0, .1, .009, .014, .09, .009, HR_IN); mp--;
  }
  mp--;
}
// ---- [realms] gather nodes (85 / 05 `kind:'gather'`): static figures drawn with the same instanced primitives (0 extra draws) ----
const LOG = [.46, .33, .2], LOG_D = [.32, .22, .13], LOG_E = [.78, .64, .44], BMB = [.42, .66, .3], BMB_D = [.27, .46, .2], HB = [.35, .58, .26];
const FLW = [[1, 1, .92], [1, .86, .3], [1, .62, .72], [.8, .7, 1]];
function mGWood(e, A) {
  for (let i = 0; i < 4; i++) { const y = .09 + (i > 2 ? .16 : 0), x = (i % 3 - 1) * .19 + (i > 2 ? .095 : 0); atR(CYL, x, y, 0, PI / 2, 0, 0, .085, .85, .085, i & 1 ? LOG : LOG_D); at(SPH, x, y, .425, .07, .07, .012, LOG_E); at(SPH, x, y, -.425, .07, .07, .012, LOG_E); }
  atR(CYL, .3, .03, .25, PI / 2, 1.2, 0, .02, .6, .02, LOG_D); atR(CYL, -.32, .03, -.2, PI / 2, .5, 0, .018, .5, .018, LOG);
}
function mGBamboo(e, A) {
  const sw = sin(A.t * 1.1 + e.seed * 7) * .05;
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + e.seed, rr = .12 + (i % 3) * .1, x = cos(a) * rr, z = sin(a) * rr, h = 1.6 + ((i * 37) % 5) * .2;
    mPush(); mT(x, 0, z); mRZ(sw + (i - 2.5) * .03); mRX((i % 2 ? .04 : -.04));
    at(CYL, 0, h / 2, 0, .035, h, .035, i & 1 ? BMB : BMB_D); for (let k = 1; k < 4; k++) at(CYL, 0, h * k / 4, 0, .042, .02, .042, BMB_D);
    atR(DROP, .06, h * .9, 0, 0, a, -1.1, .05, .26, .015, LEAF); atR(DROP, -.06, h * .75, 0, 0, a + 2, 1.1, .05, .24, .015, LEAF2); mp--;
  }
}
function mGHerb(e, A) {
  const sw = sin(A.t * 1.4 + e.seed * 5) * .08;
  for (let i = 0; i < 7; i++) { const a = i * .9 + e.seed * 3, rr = .08 + (i % 3) * .09; atR(CONE, cos(a) * rr, .1, sin(a) * rr, sw + (i % 2 ? .25 : -.2), a, 0, .05, .34, .02, i & 1 ? HB : LEAF); }
  for (let i = 0; i < 4; i++) { const a = i * 1.6 + e.seed * 2, rr = .12 + (i & 1) * .07, x = cos(a) * rr, z = sin(a) * rr; atR(CYL, x, .14, z, sw, 0, 0, .01, .3, .01, HB); at(SPH, x + sw * .3, .31, z, .045, .03, .045, FLW[(i + ((e.seed * 4) | 0)) % 4], .25); }
}
// ---- [Wave B] 多元靈礦 / 靈植 / 野生小靈獸 / 4 階段 3D 靈田模型（複用既有 7 種基礎幾何，0 額外 Draw Call） ----
const RK_C = [.36, .38, .42], SOIL = [.34, .24, .16], SOIL_W = [.24, .16, .10], DEER_C = [.72, .54, .34], DEER_B = [.92, .86, .74];
function mOre(e, A) {
  const cc = (e.cmf && e.cmf.vfxCol) || [0.55, 0.85, 1.0];
  at(SPH, 0, .22, 0, .55, .32, .48, RK_C);
  atR(CRY, .18, .42, .05, .25, .4, -.3, .16, .42, .16, cc, .45);
  atR(CRY, -.2, .38, -.08, -.2, 1.2, .35, .14, .36, .14, cc, .52);
  atR(CRY, .02, .48, -.16, -.12, .2, .1, .12, .48, .12, cc, .58);
}
function mLingzhi(e, A) {
  const cap = (e.cmf && e.cmf.vfxCol) || [.78, .32, .22], rim = [1.0, .82, .48];
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + e.seed * 4, r = i ? .18 : 0, h = .28 + (i ? .06 : .14);
    mPush(); mT(cos(a) * r, 0, sin(a) * r); mRY(a);
    at(CYL, 0, h * .45, 0, .04, h * .9, .04, [.55, .35, .22]);
    at(SPH, .06, h, 0, .18 - i * .03, .055, .15 - i * .02, cap, .28);
    at(SPH, .06, h + .01, 0, .12 - i * .02, .04, .1 - i * .01, rim, .35);
    mp--;
  }
}
function mLotus(e, A) {
  const sw = sin(A.t * 1.2 + e.seed * 5) * .06;
  const pet = (e.cmf && e.cmf.vfxCol) || [1.0, .78, .88];
  at(CYL, 0, .02, 0, .42, .03, .42, [.22, .58, .34]);
  at(CYL, .32, .03, -.24, .24, .03, .24, [.26, .64, .38]);
  mPush(); mT(0, .06, 0); mRZ(sw);
  for (let i = 0; i < 6; i++) { const a = i * TAU / 6; atR(DROP, cos(a) * .08, .05, sin(a) * .08, .55, -a + PI / 2, 0, .06, .19, .025, pet, .38); }
  at(SPH, 0, .08, 0, .06, .04, .06, [1, .9, .36], .45);
  mp--;
}
function mSpiritHerb(e, A) {
  const sw = sin(A.t * 1.5 + e.seed * 6) * .07;
  const hc = (e.cmf && e.cmf.vfxCol) || [.42, .92, .64];
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + e.seed * 3; atR(DROP, cos(a) * .1, .06, sin(a) * .1, sw + .45, -a + PI / 2, 0, .05, .36, .02, i & 1 ? hc : HB, .22); }
  at(CRY, 0, .38, 0, .07, .14, .07, hc, .65);
}
function mBerry(e, A) {
  const bc = (e.cmf && e.cmf.vfxCol) || [1.0, .38, .32];
  at(SPH, 0, .38, 0, .45, .38, .42, [.24, .52, .25]);
  at(SPH, .22, .32, .18, .28, .26, .28, [.30, .60, .28]);
  for (let i = 0; i < 5; i++) { const a = i * 1.26 + e.seed * 5; at(SPH, cos(a) * .32, .42 + (i & 1) * .16, sin(a) * .30, .06, .06, .06, bc, .42); }
}
function mDeer(e, A) {
  const mv = A.mv || 0, sp = sin(A.ph || 0) * mv * .45;
  at(SPH, 0, .62, 0, .22, .21, .46, DEER_C);
  at(SPH, 0, .54, -.04, .17, .13, .36, DEER_B);
  at(SPH, 0, .68, -.46, .08, .08, .12, WHITE);
  for (let s = -1; s <= 1; s += 2) {
    atR(CYL, s * .14, .28, .28, sp * s, 0, 0, .042, .56, .042, DEER_C);
    atR(CYL, s * .14, .28, -.28, -sp * s, 0, 0, .042, .56, .042, DEER_C);
  }
  mPush(); mT(0, .86, .34); mRX(-.28);
  at(CYL, 0, .18, 0, .095, .38, .095, DEER_C);
  at(SPH, 0, .42, .08, .11, .1, .17, DEER_C);
  for (let s = -1; s <= 1; s += 2) {
    atR(CONE, s * .08, .52, -.02, -.3, 0, -s * .35, .022, .26, .022, [.9, .86, .75]);
    atR(CONE, s * .15, .62, .02, .2, 0, -s * .7, .016, .14, .016, [.9, .86, .75]);
  }
  mp--;
}
function mBird(e, A) {
  const fl = sin(A.t * 11 + e.seed * 8) * .58;
  const bc = (e.cmf && e.cmf.vfxCol) || [.38, .88, .78];
  at(SPH, 0, 0, 0, .09, .08, .18, bc, .2);
  at(SPH, 0, .05, .16, .065, .065, .075, [.88, .98, .95], .2);
  atR(CONE, 0, .04, .24, PI / 2, 0, 0, .02, .07, .02, [1, .82, .3]);
  atR(DROP, 0, -.01, -.22, -PI / 2, 0, 0, .055, .18, .018, bc, .18);
  for (let s = -1; s <= 1; s += 2) {
    mPush(); mT(s * .08, .02, .02); mRZ(s * fl);
    at(BOX, s * .20, 0, -.02, .20, .015, .09, bc, .18);
    mp--;
  }
}
function mKoi(e, A) {
  const wag = sin(A.t * 5.2 + e.seed * 6) * .28;
  const kc = (e.cmf && e.cmf.vfxCol) || [1.0, .46, .24];
  at(SPH, 0, 0, 0, .09, .07, .24, WHITE, .12);
  at(SPH, 0, .03, .08, .075, .055, .11, kc, .22);
  at(SPH, 0, .03, -.08, .065, .05, .09, kc, .22);
  mPush(); mT(0, 0, -.24); mRY(wag);
  atR(DROP, 0, 0, -.12, -PI / 2, 0, 0, .015, .20, .10, kc, .24);
  mp--;
}
function mCropPlot(e, A) {
  const elC = e.elCol || [.82, .66, .35], crC = e.cropCol || [.45, .88, .48];
  const stg = e.stage | 0;
  // 木框與土壟
  at(BOX, 0, .05, 0, 1.05, .06, 1.05, e.watered ? SOIL_W : SOIL);
  for (let s = -1; s <= 1; s += 2) {
    at(BOX, 0, .09, s * 1.08, 1.12, .08, .06, LOG_D);
    at(BOX, s * 1.08, .09, 0, .06, .08, 1.08, LOG_D);
    for (let t = -1; t <= 1; t += 2) {
      at(CYL, s * 1.05, .18, t * 1.05, .05, .26, .05, elC, .28);
      if (e.unlocked) at(CRY, s * 1.05, .36, t * 1.05, .05, .09, .05, elC, .45);
    }
  }
  if (stg === 1) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) at(CONE, i * .5, .18, j * .5, .05, .16, .05, [.48, .82, .38]);
  } else if (stg === 2) {
    const sw = sin(A.t * 1.6 + e.seed * 6) * .06;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      atR(CYL, i * .5, .28, j * .5, sw, 0, 0, .025, .36, .025, HB);
      at(SPH, i * .5 + sw * .4, .44, j * .5, .13, .08, .13, [.38, .78, .36]);
    }
  } else if (stg >= 3) {
    const sw = sin(A.t * 1.8 + e.seed * 6) * .06;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      atR(CYL, i * .5, .34, j * .5, sw, 0, 0, .03, .48, .03, HB);
      at(SPH, i * .5 + sw * .4, .58, j * .5, .14, .12, .14, crC, .52);
    }
    at(CRY, 0, 1.02 + sin(A.t * 3 + e.seed * 5) * .06, 0, .1, .2, .1, [1, .9, .45], .8);
  }
}
const MODELS = { hare: mHare, gwood: mGWood, gbamboo: mGBamboo, gherb: mGHerb, ore: mOre, lingzhi: mLingzhi, lotus: mLotus, spiritherb: mSpiritHerb, berry: mBerry, deer: mDeer, bird: mBird, koi: mKoi, cropPlot: mCropPlot, bamboo: mBamboo, fox: mFox, wolf: mWolf, toad: mToad, leafwisp: mLeafWisp, serpent: mSerpent, icewisp: mIceWisp, puppet: mPuppet, golem: mGolem, boss: mBoss, greywolf: mGreyWolf, boar: mBoar, spider: mSpider, treant: mTreant, tiger: mTiger, human: mHuman };

// ===============================================================================================================
// I. PUBLIC API + DEBUG + REGISTRATION
// ===============================================================================================================
const API = XX.enemySys = {
  tune: T, types: TYPES, zonePop: ZPOP, prefixes: PREFIXES, ranks: RANKS,
  spawn, remove, clear: clearAll, stats: statsOf, refPlayer,
  get list() { return LIVE; }, get count() { return LIVE.length; }, get boss() { return boss && boss.alive ? boss : null; }, bosses: BOSSES, get inCombat() { return inCombat; },
  aggro(e) { if (e && e.alive) { e.dist = hyp(P.x - e.x, P.z - e.z); setAggro(e, true); } },
  figures: EXT, figure,
  headPos(e, out) { out = out || [0, 0, 0]; out[0] = e.x; out[1] = e.y + e.h + (e.air || 0); out[2] = e.z; return out; },
  render: R,
  benchBuild(n) { if (!R.ok) return -1; const t0 = performance.now(); for (let i = 0; i < (n || 20); i++) buildInstances(); return { ms: (performance.now() - t0) / (n || 20), inst: R.inst, drawn: R.drawn, shadows: nSh }; }
};
Object.assign(XX.debug, {
  // spawn(type, n=1, {lv, elite, rank, prefix, dist=6, passive, spread}) — next to the player, in front of them
  spawn(type, n, o) {
    o = o || {}; n = n || 1; const out = [], dist = o.dist || 6;
    for (let i = 0; i < n; i++) {
      const a = P.yaw + (n > 1 ? (i / (n - 1) - .5) * (o.spread != null ? o.spread : 1.4) : 0), d = dist + (i % 2) * (n > 3 ? 2 : 0) + ((i / 6) | 0) * 2.5;
      const e = spawn(type, P.x + sin(a) * d, P.z + cos(a) * d, { p: o.p != null ? o.p : o.lv || (XX.realm && XX.realm.ready ? XX.realm.P() : PL.lv) || 1, elite: o.elite, rank: o.rank, prefix: o.prefix, passive: o.passive, yaw: o.yaw != null ? o.yaw : a + PI });
      if (e) { if (TYPES[type].boss) { e.arenaR = o.arenaR || 26; e.cx = P.x; e.cz = P.z; } out.push(e); }
    }
    return out;
  },
  clearEnemies: clearAll,
  spawner(on) { T.spawner = !!on; return T.spawner; },
  enemies() { return LIVE.map(e => ({ id: e.id, type: e.type, name: e.name, lv: e.lv, p: e.p, rl: e.rl, exp: e.exp, hp: Math.round(e.hp), hpMax: e.hpMax, state: e.state, aggro: e.aggro, x: +e.x.toFixed(1), z: +e.z.toFixed(1), zone: e.zone, dist: +e.dist.toFixed(1), elite: e.elite, phase: e.phase })); },
  enemyTable() { const o = {}; for (const lv of [1, 3, 5, 8, 10, 12, 15, 18, 20]) { o[lv] = { ref: refPlayer(lv), mob: statsOf('qinghu', lv, false), base: { hp: Math.round(hpBase(lv)), atk: +atkBase(lv).toFixed(1), def: defBase(lv) } }; } return o; }
});

XX.targets.push(function xxEnemyTargets() { return LIVE; });
XX.reg('tick', enemiesTick, 'enemiesTick');
XX.reg('draw', drawEnemies, 'enemiesDraw');
XX.reg('drawFxLate', function enemiesGhosts() { drawGhosts(); }, 'enemiesGhosts');
XX.onReady(function enemiesInit() {
  // drop statuses the data pack does not know
  const SD = XX.DB && XX.DB.status;
  for (const k in TYPES) for (const a of TYPES[k].attacks) if (a.status && !(SD && SD[a.status.id])) a.status = null;
  try { initGL(); } catch (err) { R.fail = true; XX.logErr('enemies.initGL', err); }
}, 'enemiesInit');
XX.on('respawn', () => { for (let i = LIVE.length - 1; i >= 0; i--) { const e = LIVE[i]; if (e && e.aggro && e.state !== 'return') startReturn(e); } });
XX.on('playerDead', () => { for (let i = LIVE.length - 1; i >= 0; i--) { const e = LIVE[i]; if (e && e.aggro) startReturn(e); } });
