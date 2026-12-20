// 60-combat.js — rules engine + skill VFX for 雲夢仙途 (see docs/modules/combat.md for the public API).
//   A. player model (derived stats, exp / level, save)      D. skills: cast state machine + generic executors per hitbox shape
//   B. statuses (24), damage pipeline, enemy-facing API      E. buffs / passives / synergies (description parser + hand tables)
//   C. basic attack                                          F. XX.fx — additive VFX shader, primitives, composites, dummies
const XX = window.XX, P = S.player, PL = XX.player, DB = XX.DB;
if (!DB || !DB.skills) { XX.logErr('combat', new Error('XX.DB missing — src/xx/20-data.js did not load')); return; }
const C = XX.combat, FX = XX.fx;
const clamp = XX.clamp, lerp = XX.lerp, rnd = Math.random, hyp = Math.hypot, PI = Math.PI;
const STAT_IDS = DB.statIds, SLOTS = ['melee', 'ranged', 'buff'], NOOPT = Object.freeze({});
const now = () => XX.time;

// ---------------------------------------------------------------------------------------------------------------
// tuning knobs (XX.combat.tune) — everything not dictated by the data pack
// ---------------------------------------------------------------------------------------------------------------
const T = C.tune = {
  starter: { melee: 'jw_m_01', ranged: 'jw_r_01', passive: 'jw_p_01', buff: 'jw_b_01' },
  basic: { mult: [.85, .95, 1.3], scaling: { strength: .7, agility: .3 }, range: 2.7, coneDeg: 150, gain: [4, 4, 8], kb: [.6, .6, 2.4], comboGap: .9, element: 'physical' },
  learnCost: 1, rankCost: 1,            // skill points
  enemyDef: lv => 6 + lv * 4,           // used when an enemy carries no def / mdef
  dotPower: 1,                          // DoT tick = power(max ATK of the applier) × status.value × stacks × this
  playerDotPower: lv => 6 + lv * 2.2,   // DoT power on the player when the applier gives none
  hpManaHpPct: .05,                     // hp_and_mana skills also burn this share of CURRENT hp
  hitStop: .045, hitStopHeavy: .085,
  respawnDelay: 3.5, respawnInvuln: 2.5, autoRespawn: true, fallPenalty: .1,
  swapCd: 2.5,                          // slot cooldown when a skill is swapped in during a fight
  pillPriceK: .5, pillCd: 10, pillMinPct: .3,          // quick pill: stones = pill price × this; shared cooldown (s)
  bufferT: .35,                         // input buffer for skills pressed during another cast
  shatterKb: 4, shatterMult: 1.5,       // heavy hit on a frozen target
  shockSplash: .3, shockSplashR: 3.2,
  assistDeg: 55,                        // soft aim-assist half angle when nothing is locked
  kbScale: 1.1, kbDecay: 7,             // knockback: initial speed = force × kbScale (m/s), exponential decay
  fxScale: 1                            // global VFX size multiplier
};

// element palettes: c1 core (near white), c2 body, c3 accent; css = float-text colour
const PAL = {
  physical: { c1: [1, .98, .94], c2: [.72, .82, 1], c3: [1, .74, .36], css: '#f3ead7' },
  metal: { c1: [1, 1, .93], c2: [1, .88, .5], c3: [.5, .95, 1], css: '#ffe9a0' },
  wood: { c1: [.92, 1, .9], c2: [.3, .92, .55], c3: [.78, 1, .45], css: '#8df0a8' },
  water: { c1: [.9, .98, 1], c2: [.22, .58, 1], c3: [.45, .92, 1], css: '#7cc4ff' },
  fire: { c1: [1, .95, .75], c2: [1, .36, .1], c3: [1, .76, .2], css: '#ff9a55' },
  earth: { c1: [1, .95, .8], c2: [.88, .6, .24], c3: [.62, .46, .26], css: '#e0b46a' },
  lightning: { c1: [.97, .95, 1], c2: [.6, .38, 1], c3: [.86, .76, 1], css: '#c9a8ff' },
  ice: { c1: [.95, 1, 1], c2: [.45, .8, 1], c3: [.8, .96, 1], css: '#b8ecff' },
  poison_yin: { c1: [.8, 1, .7], c2: [.28, .78, .32], c3: [.6, .22, .82], css: '#a5e07a' },
  holy_zen: { c1: [1, .98, .86], c2: [1, .8, .34], c3: [1, .58, .24], css: '#ffe08a' },
  lilac: { c1: [1, .95, 1], c2: [.8, .55, 1], c3: [1, .6, .86], css: '#f0c8ff' },      // the player's own signature aura
  danger: { c1: [1, .9, .8], c2: [1, .22, .14], c3: [1, .5, .2], css: '#ff6a5a' }       // enemy telegraphs
};
const pal = el => PAL[el] || PAL.physical;
FX.palette = PAL;

// ===============================================================================================================
// A. PLAYER MODEL
// ===============================================================================================================
// [realms] 62-realm.js owns the cultivation state; until it is ready (module load order, #dev) the legacy level row is used
const RLM = () => { const r = XX.realm; return r && r.ready ? r : null; };
const YIS = () => { const r = XX.realm; return r && r.ready ? r.yi || null : null; };     // [realms STEP 4] 62's preallocated 意 state
const MOD0 = () => ({});
let MODS = {};                    // additive percentages gathered from passive / buffs / synergies (see recalc)
const HOOKS = { dmg: [], critCh: [], critDmg: [], hit: [], crit: [], kill: [], hurt: [], cast: [], tick: [] };
const D = PL.d = {};              // derived stats (XX.player.d)
C.modSources = C.modSources || [];   // [XX town] () => mods object, summed into MODS by recalc (gear, town buffs)
let dirty = true, saveT = 0;
const CD = {};                    // skill id -> XX.time when ready
const CDT = {};                   // skill id -> total cd of the running cooldown
C.cooldowns = CD;

function newChar() {
  const L1 = DB.level(1);
  PL.lv = 1; PL.exp = 0; PL.statPts = L1.statPts; PL.skillPts = L1.skillPts; PL.stones = 0;
  PL.alloc = {}; for (const k of STAT_IDS) PL.alloc[k] = 0;
  PL.learned = {}; PL.equipped = { melee: null, ranged: null, passive: null, buff: null };
  for (const slot of DB.slots) { const id = T.starter[slot]; if (DB.skill(id)) { PL.learned[id] = 1; PL.equipped[slot] = id; } }
  PL.buffs.length = 0; PL.statuses.length = 0; PL.shield = 0; PL.dead = false; PL.invuln = 0;
  for (const k in CD) delete CD[k];
}
function snapshot() {
  const rl = RLM();     // [realms] player v2: lv = floor(P_eff) kept for legacy readers, exp lives in `realm`
  return { v: rl ? 2 : 1, lv: PL.lv, exp: rl ? 0 : PL.exp, prog: rl && (PL.lv > 1 || PL.exp > 0 || rl.state().m.lv > 1 || rl.state().m.r > 0) ? 1 : undefined, alloc: Object.assign({}, PL.alloc), statPts: PL.statPts, skillPts: PL.skillPts, stones: PL.stones,
    learned: Object.assign({}, PL.learned), equipped: Object.assign({}, PL.equipped), hp: Math.round(PL.hp), mp: Math.round(PL.mp) };
}
function saveNow() { try { XX.save.set('player', snapshot()); } catch (e) { XX.logErr('combat.save', e); } }
function loadSave() {
  const s = XX.save.get('player', null);
  newChar();
  if (!s || typeof s !== 'object' || !(s.lv >= 1)) return false;
  PL.lv = clamp(s.lv | 0, 1, DB.maxLevel); PL.exp = Math.max(0, +s.exp || 0); PL.statPts = Math.max(0, s.statPts | 0); PL.skillPts = Math.max(0, s.skillPts | 0); PL.stones = Math.max(0, +s.stones || 0);
  if (s.alloc) for (const k of STAT_IDS) PL.alloc[k] = Math.max(0, s.alloc[k] | 0);
  if (s.learned && typeof s.learned === 'object') { PL.learned = {}; for (const id in s.learned) if (DB.skill(id)) PL.learned[id] = clamp(s.learned[id] | 0, 1, 5); }
  if (s.equipped) for (const slot of DB.slots) { const id = s.equipped[slot], sk = id && DB.skill(id); PL.equipped[slot] = sk && sk.slot === slot && PL.learned[id] ? id : null; }
  PL._hp = s.hp; PL._mp = s.mp;
  return true;
}

function allBonus(lv) { let n = 0; for (let i = 1; i <= lv; i++) n += DB.levels[i].bonus.all; return n; }
function addMods(src, k) { if (!src) return; for (const key in src) MODS[key] = (MODS[key] || 0) + src[key] * (k == null ? 1 : k); }
const mod = k => MODS[k] || 0;

// ---- recalc: stats -> derived; passive / buff / synergy modifiers; hooks ----
function recalc() {
  dirty = false;
  const RL = RLM();
  const L = RL ? RL.row() : DB.level(PL.lv), rm = DB.realms[clamp(L.tier, 1, DB.realms.length) - 1];
  PL.tier = L.tier; PL.realm = L.realm; PL.sub = L.sub; PL.resName = L.resName;
  MODS = MOD0(); for (const k in HOOKS) HOOKS[k].length = 0;
  for (const k in FLAGS) if (k[0] !== '_') delete FLAGS[k]; for (const k in STACK_BONUS) delete STACK_BONUS[k];
  // passives: ALL learned passive skills activate automatically without equipping
  for (const pid in PL.learned) {
    const r = PL.learned[pid] | 0; if (r <= 0) continue;
    const psk = DB.skill(pid); if (!psk || psk.slot !== 'passive') continue;
    if (RL ? !RL.meets(psk.req) : PL.lv < psk.lv) continue;
    const k = 1 + psk.rank.stat / 100 * (r - 1), def = effectOf(psk);
    addMods(def.mods, k); bindHooks(def, k, psk.rank.proc / 100 * (r - 1));
  }
  // buffs
  for (const b of PL.buffs) { addMods(b.mods, 1); if (b.def) bindHooks(b.def, b.k, 0); }
  // [XX town] extra flat / percentage sources (town gear 佩刀・衣 and town buffs, 85-town-life.js): functions returning a mods object
  for (const f of C.modSources) { try { addMods(f()); } catch (e) { XX.logErr('combat.modSource', e); } }
  for (const st of PL.statuses) { const f = P_STATUS_MODS[st.id]; if (f) addMods(f, st.stacks); }
  // synergies (two passes: resonance depends on comprehension)
  const base = RL ? RL.baseStat() : 10 + allBonus(PL.lv);
  const com0 = (base + (PL.alloc.comprehension || 0)) * (1 + (mod('stat_comprehension') + mod('allStat')) / 100);
  const res = 1 + (com0 * DB.stat.comprehension.per.synergy_resonance_pct + mod('syn')) / 100;
  ACTIVE_SYN.length = 0;
  for (const sy of DB.synergies) if (synActive(sy)) { ACTIVE_SYN.push(sy); const def = SYN[sy.id]; if (def) { addMods(def.mods, res); bindHooks(def, res, 0); } }
  genCycle();
  // stats
  const s = D.s || (D.s = {});
  for (const k of STAT_IDS) { s[k] = (base + (PL.alloc[k] || 0) + (RL && RL.statFlat ? RL.statFlat(k) : 0)) * (1 + (mod('stat_' + k) + mod('allStat')) / 100); PL.stats[k] = Math.round(s[k]); }   // [realms STEP 4] statFlat: 龍血朱果 體魄 +2
  const per = k => DB.stat[k].per;
  D.res = res; D.base = base;
  D.physAtk = s.strength * per('strength').physical_atk * (1 + (mod('physAtk') + mod('atk')) / 100) + mod('physAtkFlat');
  D.spellAtk = s.spirit * per('spirit').spell_atk * (1 + (mod('spellAtk') + mod('atk')) / 100) + mod('spellAtkFlat');
  D.hpMax = Math.round((L.hp + s.vitality * per('vitality').max_hp) * (1 + mod('hp') / 100 + (RL ? RL.fantai() : 0)) + mod('hpFlat'));
  D.mpMax = Math.round((L.res + s.spirit * per('spirit').max_resource) * (1 + mod('mp') / 100));
  D.pdef = s.vitality * per('vitality').physical_def * (1 + (mod('def') + mod('pdef')) / 100) + mod('pdefFlat');
  D.mdef = s.spirit * per('spirit').magical_def * (1 + (mod('def') + mod('mdef')) / 100);
  D.hpRegen = s.vitality * per('vitality').hp_regen_per_sec * (1 + mod('hpRegen') / 100);
  D.mpRegen = s.spirit * per('spirit').resource_regen_per_sec * (1 + mod('mpRegen') / 100) + mod('mpRegenFlat');
  D.crit = DB.formulas.base_crit_rate_pct + s.agility * per('agility').crit_rate_pct + mod('crit');
  D.critDmg = DB.formulas.base_crit_damage_pct + s.perception * per('perception').crit_damage_pct + mod('critDmg');
  D.cdrCap = DB.formulas.cdr_soft_cap_pct + mod('cdrCap');
  D.cdr = Math.min(D.cdrCap, s.perception * per('perception').cooldown_reduction_pct + mod('cdr'));
  D.cast = s.perception * per('perception').cast_speed_pct + mod('cast');
  D.atkSpd = s.agility * per('agility').attack_speed_pct + mod('atkSpd');
  D.movePct = s.agility * per('agility').move_speed_pct;
  D.moveBuff = mod('move');
  D.dodge = Math.min(DB.formulas.dodge_hard_cap_pct, s.agility * per('agility').dodge_rate_pct + mod('dodge'));
  D.pen = Math.min(80, s.strength * per('strength').armor_penetration + mod('pen'));
  D.kb = s.strength * per('strength').knockback_bonus;
  D.tenacity = Math.min(70, s.vitality * per('vitality').tenacity);
  D.statusPot = s.spirit * per('spirit').status_potency + mod('statusChance');
  D.rangedRange = s.perception * per('perception').ranged_range_bonus_pct + mod('rangeRanged');
  D.buffDur = s.comprehension * per('comprehension').buff_duration_bonus_pct + mod('buffDur');
  D.statusRes = Math.min(85, s.comprehension * per('comprehension').status_resistance_pct + mod('statusRes'));
  D.exp = s.comprehension * per('comprehension').exp_gain_bonus_pct + mod('exp');
  D.dr = Math.min(80, mod('dr'));
  D.lifesteal = mod('lifesteal') * (1 + mod('lifestealMul') / 100);
  D.moveSpeed = DB.formulas.base_move_speed_mps * (1 + D.movePct / 100) * (1 + D.moveBuff / 100);
  D.resName = rm.resource; D.spMax = 0; D.spRegen = 0;
  if (RL) { try { RL.derive(D, s, mod); } catch (e) { XX.logErr('combat.realmDerive', e); } PL.resName = D.resName; }   // [realms] 體力 / 內力 bar, 靈力 pool, 煉氣 defence
  const hadMax = PL.hpMax > 0 && PL._init;
  PL.hpMax = D.hpMax; PL.mpMax = D.mpMax; PL.spMax = D.spMax;
  if (!(PL.sp >= 0)) PL.sp = D.spMax; PL.sp = Math.min(PL.sp, D.spMax);
  if (!hadMax) { PL.hp = PL._hp > 0 ? Math.min(PL._hp, D.hpMax) : D.hpMax; PL.mp = PL._mp >= 0 ? Math.min(PL._mp, D.mpMax) : D.mpMax; PL._init = true; PL._hp = PL._mp = undefined; }
  PL.hp = Math.min(PL.hp, PL.hpMax); PL.mp = Math.min(PL.mp, PL.mpMax);
  // mirrors for the HUD
  PL.atk = Math.round(D.physAtk); PL.matk = Math.round(D.spellAtk); PL.def = Math.round(D.pdef); PL.mdef = Math.round(D.mdef);
  PL.crit = D.crit; PL.critDmg = D.critDmg; PL.cdr = D.cdr;
  let sa = 0; for (const b of PL.buffs) if (b.sa > sa) sa = b.sa; PL.saBuff = sa + (mod('sa') | 0);
  XX.move.speedMul = 1 + D.movePct / 100;
  const mv = 1 + D.moveBuff / 100; if (Math.abs(mv - 1) > 1e-4) XX.move.mods.xxBuff = Math.max(.2, mv); else delete XX.move.mods.xxBuff;
  XX.emit('statsChanged');
}
function markDirty(save) { dirty = true; if (save) saveT = Math.min(saveT, .5); }
const rankOf = id => PL.learned[id] || 0;

// ---- exp / level ----
// [realms] without an argument: the primary track's 修為 need; WITH an argument the old table value (70 / 87 legacy callers)
function expToNext(lv) { const RL = RLM(); if (lv == null && RL) return RL.need(); return DB.level(lv == null ? PL.lv : lv).exp; }
function gainExp(n, src) {
  { const RL = RLM(); if (RL) return RL.gain(n, src || 'kill'); }
  n = +n || 0; if (n <= 0 || PL.lv >= DB.maxLevel) return 0;
  if (dirty) recalc();
  const got = Math.round(n * (1 + D.exp / 100)); PL.exp += got;
  let ups = 0;
  while (PL.lv < DB.maxLevel && PL.exp >= expToNext(PL.lv)) { PL.exp -= expToNext(PL.lv); levelUp(); ups++; }
  if (PL.lv >= DB.maxLevel) PL.exp = 0;
  if (ups) { recalc(); PL.hp = PL.hpMax; PL.mp = PL.mpMax; }
  saveT = Math.min(saveT, 1);
  return got;
}
function levelUp() {
  const prev = DB.level(PL.lv); PL.lv++;
  const L = DB.level(PL.lv);
  PL.statPts += L.statPts; PL.skillPts += L.skillPts;
  dirty = true;
  XX.emit('levelup', PL.lv);
  const big = L.tier !== prev.tier;
  try { fxLevelUp(big || !!L.event); } catch (e) { XX.logErr('combat.fxLevelUp', e); }
  const rs = L.realm + (L.sub ? '・' + L.sub : '');   // many levels have no sub-stage name
  if (big) { XX.emit('realm', L.tier, L.realm); XX.ui.banner('突破・' + L.realm, L.event || L.sub || ''); }
  else if (L.event) XX.ui.banner(L.event, rs);            // [realms] RC-14: no global level in any text (62 owns level-up UI)
  else XX.ui.toast('修為精進　' + rs);
}
function setLevel(lv) {              // debug / presets: jump to a level, granting every point on the way (keeps allocations)
  { const RL = RLM(); if (RL) { RL.setCanonical(lv); return; } }    // [realms] canonical path point with P ≥ lv
  lv = clamp(lv | 0, 1, DB.maxLevel);
  let sp = 0, kp = 0; for (let i = 1; i <= lv; i++) { sp += DB.levels[i].statPts; kp += DB.levels[i].skillPts; }
  let usedS = 0; for (const k of STAT_IDS) usedS += PL.alloc[k] || 0;
  let usedK = 0; for (const id in PL.learned) usedK += skillSpent(id);
  const oldTier = DB.level(PL.lv).tier;
  PL.lv = lv; PL.exp = 0; PL.statPts = Math.max(0, sp - usedS); PL.skillPts = Math.max(0, kp - usedK);
  recalc(); PL.hp = PL.hpMax; PL.mp = PL.mpMax;
  XX.emit('levelup', lv); if (DB.level(lv).tier !== oldTier) XX.emit('realm', DB.level(lv).tier, DB.level(lv).realm);
  saveNow();
}
const isStarter = id => { for (const s in T.starter) if (T.starter[s] === id) return true; return false; };
function skillSpent(id) { const r = rankOf(id); if (!r) return 0; return (isStarter(id) ? 0 : T.learnCost) + (r - 1) * T.rankCost; }

// ---- learn / equip / allocate (HUD API) ----
function canLearn(id) {
  const sk = DB.skill(id);
  if (!sk) return { ok: false, reason: '查無此招' };
  if (rankOf(id)) return { ok: false, reason: '已習得' };
  if (typeof C.learnGate === 'function') { let g = null; try { g = C.learnGate(sk); } catch (e) { XX.logErr('combat.learnGate', e); } if (g) return { ok: false, reason: String(g), gate: true }; }   // [XX town] 入宗可習
  { const RL = RLM(); if (RL ? !RL.meets(sk.req) : PL.lv < sk.lv) return { ok: false, reason: RL ? '境界未至：需' + RL.reqText(sk.req) : '境界未至（' + sk.realm + '）', realm: true }; }
  for (const p of sk.prereq) if (!rankOf(p)) return { ok: false, reason: '需先習得「' + (DB.skill(p) ? DB.skill(p).name : p) + '」' };
  if (PL.skillPts < T.learnCost) return { ok: false, reason: '技能點不足' };
  return { ok: true, reason: '' };
}
function learn(id) {
  const c = canLearn(id); if (!c.ok) return false;
  PL.skillPts -= T.learnCost; PL.learned[id] = 1; recalc(); XX.emit('skillLearned', id, 1); saveNow(); return true;
}
function canRankUp(id) {
  const r = rankOf(id), sk = DB.skill(id);
  if (!sk || !r) return { ok: false, reason: '尚未習得' };
  if (r >= sk.maxRank) return { ok: false, reason: '已達圓滿' };
  if (PL.skillPts < T.rankCost) return { ok: false, reason: '技能點不足' };
  return { ok: true, reason: '' };
}
function rankUp(id) {
  if (!canRankUp(id).ok) return false;
  PL.skillPts -= T.rankCost; PL.learned[id]++; recalc(); XX.emit('skillLearned', id, PL.learned[id]); saveNow(); return true;
}
function equip(slot, id) {
  if (!DB.slots.includes(slot)) return false;
  if (id != null) { const sk = DB.skill(id); if (!sk || sk.slot !== slot || !rankOf(id)) return false; const RL = RLM(); if (RL && !RL.meets(sk.req)) return false; }   // [realms] 境界未至: learned but locked arts stay unequipped (§2.5)
  if (CAST && CAST.slot === slot) return false;
  if (PL.equipped[slot] === (id || null)) return true;
  if (slot === 'buff') endBuffsOf(PL.equipped.buff);
  // swapping must not dodge a cooldown: the incoming skill inherits what is left on the outgoing one, and a swap
  // during a fight costs at least tune.swapCd seconds on that slot
  if (id && slot !== 'passive') {
    const old = PL.equipped[slot]; let left = old ? Math.max(0, (CD[old] || 0) - XX.time) : 0;
    let fight = false; try { fight = !!(XX.enemySys && XX.enemySys.inCombat > 0); } catch (e) { fight = false; }
    if (fight) left = Math.max(left, T.swapCd || 0);
    if (left > 0 && (CD[id] || 0) - XX.time < left) { CD[id] = XX.time + left; CDT[id] = Math.max(left, old && CD[old] > XX.time ? CDT[old] || left : left); }
  }
  PL.equipped[slot] = id || null;
  recalc(); XX.emit('equipChanged', slot, id || null); saveNow(); return true;
}
function allocateStat(stat, n) {
  n = n == null ? 1 : n | 0; if (!STAT_IDS.includes(stat) || n <= 0) return false;
  n = Math.min(n, PL.statPts); if (n <= 0) return false;
  const r = PL.hpMax ? PL.hp / PL.hpMax : 1, rm = PL.mpMax ? PL.mp / PL.mpMax : 1;
  PL.alloc[stat] += n; PL.statPts -= n; recalc();
  PL.hp = Math.max(PL.hp, Math.round(PL.hpMax * r)); PL.mp = Math.max(PL.mp, Math.round(PL.mpMax * rm));
  saveNow(); return true;
}
function respec(kind) {                 // 'stats' | 'skills' | 'all'
  kind = kind || 'stats';
  if (kind === 'stats' || kind === 'all') { for (const k of STAT_IDS) { PL.statPts += PL.alloc[k]; PL.alloc[k] = 0; } }
  if (kind === 'skills' || kind === 'all') {
    if (CAST) return false;
    for (const id in PL.learned) { PL.skillPts += skillSpent(id); if (isStarter(id)) PL.learned[id] = 1; else delete PL.learned[id]; }
    endAllBuffs();
    for (const slot of DB.slots) { if (!rankOf(PL.equipped[slot])) { PL.equipped[slot] = rankOf(T.starter[slot]) ? T.starter[slot] : null; XX.emit('equipChanged', slot, PL.equipped[slot]); } }
  }
  recalc(); saveNow(); return true;
}
// computed numbers of a skill at the player's rank (tooltips / HUD)
function skillInfo(id, rank) {
  const sk = DB.skill(id); if (!sk) return null;
  if (dirty) recalc();
  const r = rank || rankOf(id) || 1, asc = isAsc(sk);
  const atk = sk.slot === 'melee' || sk.slot === 'ranged';
  const o = { id, skill: sk, rank: r, learned: !!rankOf(id), equipped: PL.equipped[sk.slot] === id, ascended: asc, title: asc ? sk.ascend.title : sk.name,
    cd: skillCd(sk, r), cost: skillCost(sk, r), castTime: sk.cast / (1 + D.cast / 100), range: skillRange(sk),
    resName: sk.resType === 'none' ? '' : usesSp(sk) ? '靈力' : D.resName, canLearn: canLearn(id), canRankUp: canRankUp(id) };
  if (atk) { o.mult = skillMult(sk, r); o.hits = sk.hits; o.chance = Math.min(1, sk.chance + sk.rank.chance * (r - 1)); o.perHit = Math.round(baseDamage(sk.scaling) * o.mult); }
  else if (sk.slot === 'buff') { o.dur = buffDur(sk, r); o.potency = 1 + sk.rank.potency / 100 * (r - 1); }
  else o.potency = 1 + sk.rank.stat / 100 * (r - 1);
  o.effect = effectOf(sk);
  return o;
}
// [realms] ascend (martial_to_immortal_ascend) opens at 煉氣 10; spirit_mana / hp_and_mana skills spend the 靈力 pool
const isAsc = sk => { if (!sk.ascend) return false; const RL = RLM(); return RL ? RL.meets(sk.ascend.req) : PL.lv >= sk.ascend.lv; };
const usesSp = sk => !!RLM() && (sk.resType === 'spirit_mana' || sk.resType === 'hp_and_mana');
const poolOf = sk => usesSp(sk) ? (PL.sp || 0) : PL.mp;
const skillMult = (sk, r) => sk.mult + sk.rank.dmg * (r - 1) + (isAsc(sk) ? sk.ascend.mult : 0);
function skillCd(sk, r) {
  let cd = Math.max(.2, sk.cd - (sk.rank.cd || 0) * (r - 1));
  let cdr = D.cdr + (sk.slot === 'ranged' ? mod('cdrRanged') : 0) + (sk.slot === 'melee' ? mod('cdrMelee') : 0);
  if (sk.tags.includes('martial_origin')) cdr += mod('cdrMartial'); if (sk.tags.includes('sword_intent')) cdr += mod('cdrSword');
  return cd * (1 - Math.min(D.cdrCap, cdr) / 100) / (1 + mod('cdSpeed') / 100);
}
function skillCost(sk, r) {
  if (sk.resType === 'none') return 0;
  let c = sk.cost + (sk.rank.cost || 0) * (r - 1);
  let pct = mod('cost') + (GEN_EL[sk.element] ? DB.elRules.genCost : 0); if (sk.tags.includes('talisman')) pct += mod('costTalisman');
  return Math.max(0, Math.round(c * Math.max(.2, 1 + pct / 100)));
}
function skillRange(sk) {
  let r = sk.range + (isAsc(sk) ? sk.ascend.range : 0), pct = mod('range');
  if (sk.slot === 'ranged') pct += D.rangedRange; if (sk.slot === 'melee') pct += mod('rangeMelee');
  if (sk.tags.includes('sword_intent')) pct += mod('rangeSword'); if (sk.tags.includes('ranged_qi')) pct += mod('rangeQi');
  const Y = YIS(), yr = Y && Y.full && yiArtSk(sk) ? Y.range : 0;            // [realms review R1-F7] 意 reach on weapon arts too
  return r * (1 + pct / 100) + (sk.slot === 'ranged' ? mod('rangeRangedFlat') : 0) + yr;
}
// a 兵器百解 / weapon melee art that carries the equipped weapon's 意 (§5.2)
const yiArtSk = sk => !!sk && sk.slot === 'melee' && (sk.id.charCodeAt(0) === 106 && sk.id.charCodeAt(1) === 119 || (sk.tags && (sk.tags.indexOf('weapon') >= 0 || sk.tags.indexOf('sword_intent') >= 0)));
const buffDur = (sk, r) => (sk.dur + (sk.rank.dur || 0) * (r - 1)) * (1 + D.buffDur / 100);

// ===============================================================================================================
// B. STATUSES + DAMAGE
// ===============================================================================================================
const HARD = { freeze: 1, stun: 1 }, SOFT = { root: 1, slow: 1, silence: 1, blind: 1 };
const DOT_EL = { bleed: 'physical', sword_wound: 'metal', burn: 'fire', shock: 'lightning', poison: 'poison_yin', gu_parasite: 'poison_yin', karma_fire: 'holy_zen', heart_demon: 'poison_yin', frostbite: 'ice' };
const BUFF_STATUS = { shield_absorb: 1, super_armor: 1, stealth: 1, haste: 1, berserk: 1, purify: 1 };
// numeric effect of debuffs sitting on the PLAYER (per stack) — folded into MODS by recalc
const P_STATUS_MODS = { frostbite: { move: -8, atkSpd: -8 }, slow: { move: -20 }, armor_break: { def: -12 }, heart_demon: { dmg: -10 }, haoran_suppress: { atk: -10, dr: -18 }, blind: { crit: -20 },
  haste: { move: 15, atkSpd: 15 }, berserk: { dmg: 35, def: -15, atkSpd: 20 }, super_armor: { dr: 20 }, stealth: { move: 35 } };
const STACK_BONUS = {};           // status id -> extra max stacks for statuses applied by the player (passives / synergies)
const findSt = (t, id) => { const a = t.statuses; if (a) for (let i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; };
const has = (t, id) => { const s = findSt(t, id); return s ? s.stacks : 0; };
function debuffCount(t) { let n = 0; const a = t.statuses; if (a) for (let i = 0; i < a.length; i++) if (!BUFF_STATUS[a[i].id]) n++; return n; }

function refreshFlags(e) {         // derived flags the enemies module reads (documented in docs/modules/combat.md)
  let cc = null, root = false, sil = false, slow = 1, atk = 1, vuln = 1, defM = 1, blind = 0;
  const a = e.statuses;
  for (let i = 0; i < a.length; i++) {
    const s = a[i];
    switch (s.id) {
      case 'freeze': cc = 'freeze'; break;
      case 'stun': if (!cc) cc = 'stun'; break;
      case 'root': root = true; break;
      case 'silence': sil = true; break;
      case 'slow': slow *= Math.max(.3, 1 - (s.def.value + (s.stacks - 1) * .15)); break;
      case 'frostbite': slow *= 1 - .08 * s.stacks; break;
      case 'heart_demon': atk *= 1 - .1 * s.stacks; break;
      case 'haoran_suppress': atk *= 1 - .08 * s.stacks; vuln *= 1 + s.def.value * s.stacks; break;
      case 'armor_break': defM *= Math.max(.1, 1 - s.def.value * s.stacks); break;
      case 'blind': blind = s.def.value; break;
    }
  }
  e.cc = cc; e.stunned = !!cc; e.frozen = cc === 'freeze'; e.rooted = root || !!cc; e.silenced = sil || !!cc;
  e.slowMul = slow; e.atkMul = atk; e.vuln = vuln; e.defMul = defM; e.blind = blind;
}
function refreshPlayerCC() {
  let hard = false, root = false, sil = false;
  for (const s of PL.statuses) { if (HARD[s.id]) hard = true; else if (s.id === 'root') root = true; else if (s.id === 'silence') sil = true; }
  PL.cc = hard; PL.rooted = root; PL.silenced = sil;
  XX.lockMove('xxCC', hard || root ? true : false);
  dirty = true;
}
// applyStatus(target, id, stacks=1, {dur, power, chance, force, src}) -> status instance | null.  target = enemy object or XX.player
function applyStatus(t, id, stacks, o) {
  const def = DB.status[id]; if (!def || !t) return null;
  o = o || NOOPT; stacks = stacks || 1;
  const isP = t === PL;
  if (!t.statuses) t.statuses = [];
  if (isP) { if (PL.dead) return null; } else if (t.alive === false || t.dead) return null;
  if (!isP && t.yao && XX.realm && XX.realm.ready && XX.realm.isMortal()) return null;     // [realms] §3.6 no status on 妖 from a 凡人
  let dur = o.dur || def.dur, max = def.maxStacks;
  const buffLike = !!BUFF_STATUS[id];
  if (o.chance != null && rnd() >= o.chance) return null;
  if (isP) {
    if (!buffLike && !o.force) {
      if (dirty) recalc();
      if (mod('statusImmune') > 0 || rnd() * 100 < D.statusRes) { floatAt(P.x, P.y + 1.9, P.z, '抵抗', '#cfe8ff', .9); return null; }
      if ((HARD[id] || id === 'root') && (saLevel() >= 2 || mod('ccImmune') > 0)) return null;
      if (HARD[id] || SOFT[id]) dur *= 1 - D.tenacity / 100;
    }
  } else {
    if (!buffLike) {
      if (t.statusImmune) return null;
      if (HARD[id]) { if (t.ccImmune || (t.sa | 0) >= 3) { floatAt(t.x, (t.y || 0) + (t.h || 1.6) + .3, t.z, '免疫', '#d8d8d8', .9); return null; } dur *= t.boss ? .35 : t.elite ? .7 : 1; }
      if (id === 'root' || id === 'slow') { if ((t.sa | 0) >= 3) return null; if (t.boss) dur *= .5; }
      if (HARD[id] || SOFT[id]) dur *= 1 + mod('ccDur') / 100;
      if (id === 'burn') dur += mod('burnDur');
      max += STACK_BONUS[id] || 0;
    }
  }
  let s = findSt(t, id);
  if (!s) { s = { id, def, name: def.name, stacks: 0, t: 0, dur: 0, tick: def.tick, power: 0, el: DOT_EL[id] || null }; t.statuses.push(s); }
  const before = s.stacks;
  s.stacks = Math.min(max, s.stacks + stacks); s.t = dur; s.dur = dur;
  const pw = o.power != null ? o.power : isP ? T.playerDotPower(o.lv || PL.lv) : dotPower();
  if (pw > s.power) s.power = pw;
  if (id === 'frostbite' && s.stacks >= max && !isP) { removeStatus(t, 'frostbite'); const f = applyStatus(t, 'freeze', 1, o); if (f) return f; }
  if (!isP) {
    refreshFlags(t);
    if (before === 0 || HARD[id]) { try { fxStatus(t, id); } catch (e) { XX.logErr('combat.fxStatus', e); } }
    if (id === 'sword_wound' && s.stacks >= max && before < max && FLAGS.swordBurst) swordBurst(t);
    if (id === 'shock' && before === 0 && FLAGS.shockCd) reduceCd('ranged', FLAGS.shockCd);
  } else if (!buffLike) refreshPlayerCC(); else dirty = true;
  return s;
}
function removeStatus(t, id) {
  const a = t.statuses; if (!a) return false;
  for (let i = a.length - 1; i >= 0; i--) if (a[i].id === id || id === '*' || (id === 'debuff' && !BUFF_STATUS[a[i].id])) { a.splice(i, 1); if (id !== '*' && id !== 'debuff') break; }
  if (t === PL) refreshPlayerCC(); else refreshFlags(t);
  return true;
}
function dispel(t, n) {                // remove up to n debuffs (all when n is omitted)
  const a = t.statuses; if (!a) return 0; let k = 0;
  for (let i = a.length - 1; i >= 0 && (n == null || k < n); i--) if (!BUFF_STATUS[a[i].id]) { a.splice(i, 1); k++; }
  if (k) { if (t === PL) refreshPlayerCC(); else refreshFlags(t); }
  return k;
}
const dotPower = () => Math.max(D.physAtk || 0, D.spellAtk || 0) * (1 + (D.statusPot || 0) / 200) * T.dotPower;

function tickStatusList(t, dt, isP) {
  const a = t.statuses; let changed = false;
  for (let i = a.length - 1; i >= 0; i--) {
    const s = a[i];
    s.t -= dt;
    if (s.def.tick > 0 && s.def.value > 0 && DOT_EL[s.id] && s.id !== 'frostbite' && s.id !== 'heart_demon') {
      s.tick -= dt * (isP ? 1 : 1 + ((s.id === 'poison' || s.id === 'gu_parasite') ? mod('dotSpeed') : 0) / 100);
      if (s.tick <= 0) {
        s.tick += s.def.tick;
        let dmg = s.power * s.def.value * s.stacks;
        if (s.id === 'karma_fire') dmg *= 1 + .15 * Math.max(0, debuffCount(t) - 1);
        if (isP) damagePlayer(dmg, { element: s.el, dot: true, raw: true, noDodge: true, status: null });
        else { dmg *= 1 + mod('dmgDot') / 100; damageEnemy(t, dmg, { element: s.el, dot: true, statusId: s.id }); if (t.alive === false) return; }
      }
    }
    if (s.t <= 0) { a.splice(i, 1); changed = true; }
  }
  if (changed) { if (isP) refreshPlayerCC(); else refreshFlags(t); }
}

// ---- float text ----
function floatAt(x, y, z, text, color, size) { try { XX.ui.floatText(x, y, z, text, color, size); } catch (e) { /* hud missing */ } }

// ---- damage pipeline ----
// FinalDmg = ((PhysATK·Wstr + SpellATK·Wspi + Agi·Wagi + Vit·Wvit + Per·Wper + Com·Wcom) · SkillMult · RankBonus) · ElementMod · Mitigation · CritMod · SynergyMod
function baseDamage(W) {
  const s = D.s;
  return D.physAtk * (W.strength || 0) + D.spellAtk * (W.spirit || 0) + s.agility * (W.agility || 0) + s.vitality * (W.vitality || 0) + s.perception * (W.perception || 0) + s.comprehension * (W.comprehension || 0);
}
const enemyDef = (e, phys) => { const d = phys ? e.def : (e.mdef != null ? e.mdef : e.def); return (d != null ? d : T.enemyDef(e.lv || 1)) * (e.defMul != null ? e.defMul : 1); };
const CTX = { sk: null, e: null, slot: '', rank: 1, crit: false, dmg: 0, hitIdx: 0, basic: false };
const PART = C.lastHit = { base: 0, mult: 0, elem: 1, mit: 1, crit: 1, syn: 1, dmg: 0, isCrit: false, def: 0, pen: 0 };
// computeHit(skill, rank, enemy, {crit:true|false (force), mult (override SkillMult), hitMult (extra factor), slot, basic}) -> damage; details in XX.combat.lastHit
function computeHit(sk, rank, e, o) {
  if (dirty) recalc();
  o = o || NOOPT;
  const c = CTX; c.sk = sk; c.e = e; c.slot = o.slot || sk.slot; c.rank = rank; c.basic = !!o.basic; c.crit = false;
  const base = baseDamage(sk.scaling);
  const mult = (o.mult != null ? o.mult : skillMult(sk, rank)) * (o.hitMult != null ? o.hitMult : 1);
  let el = sk.element;
  if (c.basic && el === 'physical' && XX.wuxing && XX.wuxing.playerEquipElement) {
    const wEl = XX.wuxing.playerEquipElement('blade');
    if (wEl) el = wEl;
  }
  const phys = el === 'physical';
  const elem = (XX.wuxing && XX.wuxing.counterMod) ? XX.wuxing.counterMod(el, e.element) : DB.elementMod(el, e.element);
  const tMod = (XX.wuxing && XX.wuxing.terrainMod) ? XX.wuxing.terrainMod(el, P.x, P.z) : null;
  let pen = D.pen;
  if (c.slot === 'melee' || c.slot === 'ranged') pen += mod('penSkill');
  const def = enemyDef(e, phys), flat = el === 'poison_yin' && o.dotLike ? def * .5 : 0;
  const mit = 100 / (100 + Math.max(0, def * (1 - Math.min(.9, pen / 100)) - flat));
  // crit
  let cc = D.crit + (o.critBonus || 0); for (const f of HOOKS.critCh) cc += f(c) || 0;
  const Y = YIS(); if (Y && Y.stacks && (c.basic || c.slot === 'melee')) cc += 2 * Y.stacks;        // [realms STEP 4] 劍意 stacks: +2 % crit each
  let isCrit = o.crit != null ? !!o.crit : (PL.stealth ? true : rnd() * 100 < cc);
  if (o.noCrit) isCrit = false;
  c.crit = isCrit;
  let cd = D.critDmg; if (isCrit) for (const f of HOOKS.critDmg) cd += f(c) || 0;
  const critMod = isCrit ? cd / 100 : 1;
  // synergy / modifier product
  let syn = 1 + mod('dmg') / 100;
  syn *= 1 + (mod('dmg_' + el) + (phys ? 0 : mod('dmgSpell')) + (c.slot === 'melee' ? mod('dmgMelee') : c.slot === 'ranged' ? mod('dmgRanged') : 0)) / 100;
  if (GEN_EL[el]) syn *= 1 + DB.elRules.genDmg / 100;
  if (tMod && tMod.dmgMult && tMod.dmgMult !== 1) syn *= tMod.dmgMult;
  if (sk.tags) { if (sk.tags.includes('sword_intent')) syn *= (1 + mod('dmgSword') / 100) * (1 + .05 * has(e, 'sword_wound')); if (sk.tags.includes('martial_origin')) syn *= 1 + mod('dmgMartial') / 100; }
  for (const f of HOOKS.dmg) { const m = f(c); if (m) syn *= m; }
  if (Y && Y.on && (c.basic || c.slot === 'melee')) { syn *= Y.dmg; if (Y.full && !c.basic && sk.tags && (sk.tags.indexOf('weapon') >= 0 || sk.tags.indexOf('sword_intent') >= 0)) syn *= Y.skill; }   // [realms STEP 4] 意 damage (§5.2)
  if (e.vuln) syn *= e.vuln;
  if (e.frozen && (o.kb || sk.kb || 0) >= T.shatterKb) { syn *= T.shatterMult; c.shatter = true; } else c.shatter = false;
  let dmg = base * mult * elem * mit * critMod * syn;
  if (FLAGS.metalPen && el === 'metal') dmg += def * FLAGS.metalPen;
  dmg = Math.max(1, Math.round(dmg));
  PART.base = base; PART.mult = mult; PART.elem = elem; PART.terrain = tMod ? tMod.dmgMult : 1; PART.el = el; PART.mit = mit; PART.crit = critMod; PART.syn = syn; PART.dmg = dmg; PART.isCrit = isCrit; PART.def = def; PART.pen = pen;
  return dmg;
}
// damageEnemy(e, amount | {skill, rank, mult, hitMult, crit}, {element, crit, kb, x, z (knockback origin), status, chance, stacks, dot, silent, slot, noFx}) -> damage dealt
const IMM = { t: -99, t2: -99 };
function damageEnemy(e, amount, o) {
  if (!e || e.alive === false || e.dead) return 0;
  o = o || NOOPT;
  if (!e.statuses) e.statuses = [];
  if (e.invuln > 0 || e.immune) { floatAt(e.x, (e.y || 0) + (e.h || 1.6) + .2, e.z, '免疫', '#d8d8d8', .9); return 0; }
  let dmg, crit = !!o.crit, el = o.element || 'physical', sk = null;
  if (amount && typeof amount === 'object') {
    sk = typeof amount.skill === 'string' ? DB.skill(amount.skill) : amount.skill;
    if (!sk) return 0;
    dmg = computeHit(sk, amount.rank || rankOf(sk.id) || 1, e, amount); crit = PART.isCrit; el = sk.element;
  } else dmg = Math.max(0, Math.round(+amount || 0));
  if (dmg <= 0) return 0;
  // [realms] §3.6: 凡人之軀傷不得妖物 (every 70 monster is a 妖 except mundane animals; rivals / dummies / figures are not);
  // 後天+ with an empty 內力 bar hurt 妖 at half strength
  if (e.yao && XX.realm && XX.realm.ready) {
    if (XX.realm.isMortal()) {
      e.hitT = XX.time;
      if (!(XX.time - (e.immT || -9) < .4)) { e.immT = XX.time; floatAt(e.x, (e.y || 0) + (e.h || 1.6) + .25, e.z, '無效', '#b9b2a6', .95); }
      if (!(XX.time - IMM.t < 6) && !o.dot) { IMM.t = XX.time; try { XX.ui.toast('凡人之軀，傷不得妖物——需內力方能傷妖。'); } catch (err) { /* hud */ } }
      if (typeof e.onHit === 'function' && !o.dot) { try { e.onHit(0, { element: el, crit: false, dot: false, kb: 0, skill: sk, immune: true }); } catch (err) { XX.logErr('enemy.onHit', err); } }
      XX.emit('immune', e);
      return 0;
    }
    if (PL.mp < 1 && !o.dot) { dmg = Math.max(1, Math.round(dmg * .5)); if (!(XX.time - IMM.t2 < 8)) { IMM.t2 = XX.time; try { XX.ui.toast('內力枯竭，傷妖乏力'); } catch (err) { /* hud */ } } }
  }
  if (e.shield > 0) { const ab = Math.min(e.shield, dmg); e.shield -= ab; dmg -= ab; if (dmg <= 0) { floatAt(e.x, (e.y || 0) + (e.h || 1.6) + .2, e.z, '格擋', '#cfd8e8', .9); return 0; } }
  if (o.dot && mod('dotCrit') > 0 && rnd() * 100 < D.crit) { dmg = Math.round(dmg * D.critDmg / 100); crit = true; }
  if (e.hp == null) e.hp = e.hpMax || 1;
  const dealt = Math.min(dmg, e.hp);
  e.hp -= dmg; e.hitT = XX.time; e.hitEl = el; e.hitCrit = crit;
  const top = (e.y != null ? e.y : hAt(e.x, e.z)) + (e.h || 1.6);
  if (!o.silent) floatAt(e.x + (rnd() - .5) * .5, top + (o.dot ? 0 : .25) + rnd() * .3, e.z + (rnd() - .5) * .5, (crit ? '✦' : '') + dmg, o.dot ? pal(el).css : crit ? '#ffd24a' : pal(el).css, o.dot ? .8 : crit ? 1.5 : 1.05);
  if (!o.dot && !o.noFx) { try { fxHit(e, el, crit, o.heavy); } catch (err) { XX.logErr('combat.fxHit', err); } }
  // knockback
  const kb = o.kb || 0;
  if (kb > 0 && !e.noKb && !e.boss && (e.sa | 0) < 2) {
    let dx = e.x - (o.x != null ? o.x : P.x), dz = e.z - (o.z != null ? o.z : P.z); const l = hyp(dx, dz) || 1; dx /= l; dz /= l;
    const v = kb * T.kbScale * (1 + D.kb / 100) * (e.elite ? .6 : 1);
    e.kvx = (e.kvx || 0) + dx * v; e.kvz = (e.kvz || 0) + dz * v;
  }
  if (e.frozen && CTX.shatter && sk) { removeStatus(e, 'freeze'); CTX.shatter = false; fxShatter(e); }
  // lifesteal
  if (!o.dot && dealt > 0) {
    let ls = D.lifesteal + (has(e, 'lifesteal_mark') ? DB.status.lifesteal_mark.value * 100 : 0) + (o.slot === 'melee' ? mod('lifestealMelee') : 0);
    if (ls > 0) healPlayer(dealt * ls / 100, true);
  } else if (o.dot && mod('dotHeal') > 0) healPlayer(dealt * mod('dotHeal') / 100, true);
  // shock splash
  if (!o.dot && !o.splash && has(e, 'shock') && rnd() < .25) {
    const near = queryCircle(e.x, e.z, T.shockSplashR, e.y);
    for (const n of near) if (n !== e) { damageEnemy(n, dmg * T.shockSplash, { element: 'lightning', splash: true, silent: false, noFx: true }); fxBolt(e.x, top - .5, e.z, n.x, (n.y || 0) + (n.h || 1.6) * .6, n.z, 'lightning', .7); }
  }
  if (typeof e.onHit === 'function') { try { e.onHit(dealt, { element: el, crit, dot: !!o.dot, kb, skill: sk }); } catch (err) { XX.logErr('enemy.onHit', err); } }
  e.hitSlot = o.slot || ''; e.hitSk = sk ? sk.id : '';   // [XX town] XX.emit forwards 3 args: the slot / skill of this hit ride on the enemy
  XX.emit('enemyHit', e, dealt, crit);
  // [XX route] non-lethal opponents (千級天梯 rivals, the 比武 duel): a killing blow makes them yield instead (route.md §6.4)
  if (e.hp <= 0 && e.noKill) { e.hp = 1; e.invuln = 1.5; if (!e.yielded) { e.yielded = true; if (typeof e.onYield === 'function') { try { e.onYield({ by: o.slot || '', skill: sk ? sk.id : '' }); } catch (err) { XX.logErr('enemy.onYield', err); } } } return dealt; }
  if (e.hp <= 0) killEnemy(e, o);
  return dealt;
}
function killEnemy(e, o) {
  if (e.alive === false) return;
  e.hp = 0; e.alive = false; e.deadT = XX.time;
  const hadGu = has(e, 'gu_parasite'), hadPoison = has(e, 'poison');
  for (const f of HOOKS.kill) { try { f(e); } catch (err) { XX.logErr('combat.killHook', err); } }
  if (hadGu) { const near = queryCircle(e.x, e.z, 4 * (1 + mod('poisonBurstR') / 100), e.y); for (const n of near) applyStatus(n, 'gu_parasite', 1); fxBurst(e.x, (e.y || 0) + .8, e.z, 2.6, 'poison_yin', .7); }
  else if (hadPoison && FLAGS.poisonBurst) { const near = queryCircle(e.x, e.z, 4 * (1 + mod('poisonBurstR') / 100), e.y); for (const n of near) { damageEnemy(n, (e.hpMax || 100) * .12, { element: 'poison_yin', noFx: true }); applyStatus(n, 'poison', 2); } fxBurst(e.x, (e.y || 0) + .8, e.z, 3.2, 'poison_yin', 1); }
  e.statuses.length = 0; refreshFlags(e);
  try { fxDeath(e); } catch (err) { XX.logErr('combat.fxDeath', err); }
  if (typeof e.onDeath === 'function') { try { e.onDeath(o || NOOPT); } catch (err) { XX.logErr('enemy.onDeath', err); } }
  XX.emit('enemyKilled', e);
}
const saLevel = () => Math.max(CAST ? CAST.sk.sa : 0, PL.saBuff || 0);

// damagePlayer(amount, {element, kb, from:{x,z}|enemy, raw, noDodge, dot, status:{id,stacks,chance,dur}|id, interrupt, lv}) -> damage dealt
function damagePlayer(amount, o) {
  o = o || NOOPT;
  if (PL.dead || XX.state === 'dead') return 0;
  amount = +amount || 0; if (amount <= 0) return 0;
  if (dirty) recalc();
  const from = o.from || null;
  if (!o.dot) {
    if (XX.isDodging() || PL.invuln > 0) { if (XX.isDodging()) { floatAt(P.x, P.y + 2, P.z, '閃', '#e8d8ff', 1); XX.emit('dodged', from); } return 0; }
    if (from && from.blind && rnd() < from.blind) { floatAt(P.x, P.y + 2, P.z, '落空', '#d8d8d8', .9); return 0; }
    if (!o.noDodge && rnd() * 100 < D.dodge) { floatAt(P.x, P.y + 2, P.z, '閃避', '#e8d8ff', 1); XX.emit('dodged', from); return 0; }
  }
  let dmg = amount;
  if (from && from.atkMul != null && !o.raw) dmg *= from.atkMul;
  if (from && from.yiYa && !o.raw) dmg *= .9;                   // [realms STEP 4] 意壓 (62 flags weaker enemies within 6 m)
  if (!o.raw) {
    const def = (o.element && o.element !== 'physical') ? D.mdef : D.pdef;
    dmg *= 100 / (100 + Math.max(0, def));
    if (XX.wuxing && o.element) {
      if (XX.wuxing.defenseMod) dmg *= XX.wuxing.defenseMod(o.element);
      if (from && from.element && XX.wuxing.terrainAt && XX.wuxing.base5) {
        const te = XX.wuxing.terrainAt(from.x, from.z);
        if (te && te === XX.wuxing.base5(from.element)) dmg *= 1.10;
      }
    }
  }
  let dr = D.dr; if (PL.saBuff >= 2 || (CAST && CAST.sk.sa >= 2)) dr = Math.max(dr, DB.status.super_armor.value * 100);
  dmg *= 1 - Math.min(85, dr) / 100;
  for (const f of HOOKS.hurt) { const r = f(dmg, o, from); if (typeof r === 'number') dmg = r; }
  dmg = Math.max(1, Math.round(dmg));
  let left = dmg;
  if (PL.shield > 0) {
    const ab = Math.min(PL.shield, left); PL.shield -= ab; left -= ab;
    if (!o.dot) fxShieldHit();
    if (PL.shield <= 0) { PL.shield = 0; shieldBroken(); }
  }
  if (left > 0) {
    PL.hp -= left;
    floatAt(P.x + (rnd() - .5) * .4, P.y + 1.9 + rnd() * .2, P.z, '-' + left, o.dot ? pal(o.element).css : '#ff6a5a', o.dot ? .85 : 1.15);
  } else floatAt(P.x, P.y + 2, P.z, '吸收', '#bfe6ff', .9);
  if (!o.dot) {
    const sa = saLevel(), kb = o.kb || 0;
    HIT.shake = Math.max(HIT.shake, Math.min(.6, .15 + left / Math.max(1, PL.hpMax) * 2.5));
    if (kb > 0 && from && sa < 2 && mod('kbImmune') <= 0 && !(PL.shield > 0 && FLAGS.shieldKbImmune)) { let dx = P.x - from.x, dz = P.z - from.z; const l = hyp(dx, dz) || 1; P.vx += dx / l * kb * 1.6; P.vz += dz / l * kb * 1.6; }
    if (CAST && !CAST.fired && sa < 1 && (o.interrupt || kb >= 4)) cancelCast(true);
    try { fxPlayerHurt(o.element, left); } catch (e) { XX.logErr('combat.fxHurt', e); }
    sfx('hit', .7);
  }
  const st = o.status;
  if (st && !PL.dead) { if (typeof st === 'string') applyStatus(PL, st, 1, o); else applyStatus(PL, st.id, st.stacks || 1, st); }
  XX.emit('playerHit', left, o);
  if (PL.hp <= 0) {
    PL.hp = 0;
    // [XX route] a lethal hit inside a rival duel / the 比武 is caught: no death, the guard's owner sends the player back (route.md §6.4)
    let guarded = false; if (typeof C.deathGuard === 'function') { try { guarded = !!C.deathGuard(o, left); } catch (err) { XX.logErr('combat.deathGuard', err); guarded = false; } }
    if (guarded) { PL.hp = Math.max(1, PL.hp); return left; }
    if (!tryCheatDeath()) die();
  }
  return left;
}
function healPlayer(n, quiet) {
  n = (+n || 0) * (1 + mod('heal') / 100); if (n <= 0 || PL.dead) return 0;
  const h = Math.min(n, PL.hpMax - PL.hp); PL.hp += h;
  if (h >= 1 && !quiet) floatAt(P.x, P.y + 2, P.z, '+' + Math.round(h), '#8df0a8', 1);
  return h;
}
function restoreMp(n) { n = +n || 0; const h = Math.max(0, Math.min(n, PL.mpMax - PL.mp)); PL.mp += h; return h; }
function addShield(n) { n = Math.round(n * (1 + mod('shield') / 100)); if (n > 0) { PL.shield = Math.max(PL.shield || 0, n); PL.shieldMax = Math.max(PL.shield, 1); } return n; }
function shieldBroken() { for (let i = PL.buffs.length - 1; i >= 0; i--) if (PL.buffs[i].shieldOnly) endBuff(i); XX.emit('shieldBroken'); }
function tryCheatDeath() {
  if (FLAGS.cheatDeath && XX.time >= (PL._cheatT || 0)) {
    PL._cheatT = XX.time + 120; PL.hp = Math.round(PL.hpMax * FLAGS.cheatDeath); PL.invuln = 2;
    fxLevelUp(false); XX.ui.toast('金身涅槃・起死回生'); return true;
  }
  return false;
}
function die() {
  PL.dead = true; PL.hp = 0; PL.deathT = 0;
  cancelCast(false); endAllBuffs(); PL.statuses.length = 0; refreshPlayerCC(); PL.shield = 0;
  QUEUE.length = 0; DASH = null; XX.lockMove('xxDash', false);            // a dash cut short by death must not keep its movement lock
  if (P.fly) { P.fly = false; P.air = true; P.vy = Math.min(P.vy || 0, 0); }   // the body falls instead of hovering on the sword
  XX.emit('playerDead');
  XX.setState('dead');
  let home = false; try { home = !!(XX.townLife && XX.townLife.respawnLabel && XX.townLife.respawnLabel()); } catch (e) { home = false; }   // [XX town] mortals go home / to the 土地廟
  XX.ui.banner('氣血歸零', home ? '魂歸故里，重整旗鼓' : '魂歸宗門，重整旗鼓');
  saveNow();
}
function respawn() {
  PL.dead = false; recalc(); PL.hp = PL.hpMax; PL.mp = PL.mpMax; PL.sp = PL.spMax || 0; PL.invuln = T.respawnInvuln; PL.shield = 0;
  DASH = null; XX.lockMove('xxDash', false);
  if (XX.state === 'dead') XX.setState('play');
  XX.respawn();
  try { fxLevelUp(false); } catch (e) { XX.logErr('combat.fxRespawn', e); }
  saveNow();
  return true;
}
function addStones(n) { n = Math.round(+n || 0); if (!n) return PL.stones; PL.stones = Math.max(0, (PL.stones || 0) + n); saveT = Math.min(saveT, 2); XX.emit('stonesChanged', PL.stones, n); return PL.stones; }
// usePill(id) — recovery pills from the data pack (XX.DB.pills); inventory is the HUD/loot module's business
const pillCd = {};
function usePill(id, force) {          // force: a carried (bought) pill — no level requirement ([XX town] 行囊)
  const p = DB.pill[id]; if (!p || PL.dead) return false;
  if ((!force && PL.lv < p.lv) || XX.time < (pillCd[id] || 0)) return false;
  pillCd[id] = XX.time + p.cd; const f = p.fx || {};
  let hp = (f.heal_hp || 0); if (f.heal_pct) hp = Math.max(hp, PL.hpMax * f.heal_pct); if (f.heal_hp_pct) hp += PL.hpMax * f.heal_hp_pct;
  let mp = (f.heal_res || 0) + (f.heal_res_pct ? PL.mpMax * f.heal_res_pct : 0);
  const k = 1 + mod('pill') / 100;
  if (hp) healPlayer(hp * k); if (mp) restoreMp(mp * k);
  if (f.hot_hp || f.hot_res) HOTS.push({ t: p.dur || 5, hp: (f.hot_hp || 0) * k / (p.dur || 5), mp: (f.hot_res || 0) * k / (p.dur || 5) });
  if (f.cure) removeStatus(PL, f.cure); if (f.dispel_count) dispel(PL, f.dispel_count);
  fxHeal(); XX.emit('pillUsed', id);
  return true;
}
const HOTS = [];
// quick pill (靈石 sink): the best healing pill for the level, bought on the spot with stones
let quickCd = 0;
function quickPillInfo() {
  let best = null, bv = 0;
  for (const p of DB.pills) { const f = p.fx || {}; if (p.lv > PL.lv) continue; const v = (f.heal_hp || 0) + (f.hot_hp || 0) + ((f.heal_hp_pct || 0) + (f.heal_pct || 0)) * PL.hpMax; if (v > bv) { bv = v; best = p; } }
  const left = Math.max(0, quickCd - XX.time);
  // [XX town] a pill carried in the 行囊 is used first (no 靈石): C.carriedPill() -> {id, name, n, heal} | null
  let cp = null; if (typeof C.carriedPill === 'function') { try { cp = C.carriedPill(); } catch (e) { cp = null; } }
  if (cp && DB.pill[cp.id]) { const f = DB.pill[cp.id].fx || {}, v = (f.heal_hp || 0) + (f.hot_hp || 0); return { id: cp.id, name: cp.name || DB.pill[cp.id].name, pill: DB.pill[cp.id], cost: 0, carried: cp.n | 0, flat: v, heal: v, cdLeft: left, cdTotal: T.pillCd, enough: true, ready: left <= 0 && !PL.dead }; }
  if (!best) return null;
  const cost = Math.max(1, Math.round((best.price || 10) * T.pillPriceK));
  return { id: best.id, name: best.name, pill: best, cost, flat: bv, heal: Math.max(bv, PL.hpMax * T.pillMinPct), cdLeft: left, cdTotal: T.pillCd, enough: (PL.stones || 0) >= cost, ready: left <= 0 && !PL.dead };
}
function quickPill() {
  const q = quickPillInfo(); if (!q || PL.dead || XX.state !== 'play') return false;
  if (q.cdLeft > 0) { XX.emit('castFail', 'pill', 'cd'); return false; }
  const qf = q.pill.fx || {}, healsMp = !!(qf.heal_res || qf.hot_res || qf.heal_res_pct);
  if (PL.hp >= PL.hpMax - 1 && (!healsMp || PL.mp >= PL.mpMax - 1)) { XX.ui.toast('氣血充盈，無需服丹'); XX.emit('castFail', 'pill', 'full'); return false; }
  if (q.carried) {                       // [XX town] carried pill: consumed from the 行囊 by its owner, same shared cooldown
    delete pillCd[q.id]; let ok = false;
    try { ok = !!(C.carriedUse && C.carriedUse(q.id)); } catch (e) { XX.logErr('combat.carriedUse', e); }
    if (!ok) return false;
    quickCd = XX.time + T.pillCd; floatAt(P.x, P.y + 2.3, P.z, q.name, '#bff0c8', .95);
    return true;
  }
  if (!q.enough) { XX.ui.toast('靈石不足（' + q.name + '需 ' + q.cost + ' 靈石）'); XX.emit('castFail', 'pill', 'stones'); return false; }
  delete pillCd[q.id];
  if (!usePill(q.id)) return false;
  if (q.heal > q.flat) healPlayer(q.heal - q.flat, true);                 // the data-pack amounts are flat: keep the pill worth a slot at every level
  quickCd = XX.time + T.pillCd; addStones(-q.cost);
  floatAt(P.x, P.y + 2.3, P.z, q.name, '#bff0c8', .95);
  return true;
}

// ---- queries (return fresh arrays of XX.enemies entries) ----
function alive(e) { return e && e.alive !== false && !e.dead && e.hp !== 0; }
function eY(e) { return e.y != null ? e.y : hAt(e.x, e.z); }
function queryCircle(x, z, r, y, out) {
  out = out || []; const E = XX.enemies;
  for (let i = 0; i < E.length; i++) { const e = E[i]; if (!alive(e)) continue; const er = e.r || .5, dx = e.x - x, dz = e.z - z, rr = r + er; if (dx * dx + dz * dz > rr * rr) continue; if (y != null && Math.abs(eY(e) + (e.h || 1.6) * .5 - y) > 3.2 + (e.h || 1.6) * .5) continue; out.push(e); }
  return out;
}
function queryCone(x, z, yaw, r, angleDeg, y, out) {
  out = out || []; const E = XX.enemies, fx = Math.sin(yaw), fz = Math.cos(yaw), half = angleDeg * PI / 360;
  for (let i = 0; i < E.length; i++) {
    const e = E[i]; if (!alive(e)) continue; const er = e.r || .5, dx = e.x - x, dz = e.z - z, d = hyp(dx, dz);
    if (d > r + er) continue; if (y != null && Math.abs(eY(e) + (e.h || 1.6) * .5 - y) > 3.2 + (e.h || 1.6) * .5) continue;
    if (d > er + .2) { const a = Math.acos(clamp((dx * fx + dz * fz) / d, -1, 1)); if (a > half + Math.asin(Math.min(1, er / d))) continue; }
    out.push(e);
  }
  return out;
}
function queryLine(x0, z0, x1, z1, width, y, out) {
  out = out || []; const E = XX.enemies, dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz || 1e-6, hw = width * .5;
  for (let i = 0; i < E.length; i++) {
    const e = E[i]; if (!alive(e)) continue; const er = e.r || .5;
    const t = clamp(((e.x - x0) * dx + (e.z - z0) * dz) / l2, 0, 1), px = x0 + dx * t - e.x, pz = z0 + dz * t - e.z;
    if (px * px + pz * pz > (hw + er) * (hw + er)) continue; if (y != null && Math.abs(eY(e) + (e.h || 1.6) * .5 - y) > 3.2 + (e.h || 1.6) * .5) continue;
    out.push(e);
  }
  return out;
}
function queryNearest(x, z, r, exclude, y) {
  const E = XX.enemies; let best = null, bd = 1e9;
  for (let i = 0; i < E.length; i++) { const e = E[i]; if (!alive(e) || (exclude && (exclude === e || (exclude.has && exclude.has(e))))) continue; const d = hyp(e.x - x, e.z - z) - (e.r || .5); if (d > r || d >= bd) continue; if (y != null && Math.abs(eY(e) - y) > 6) continue; bd = d; best = e; }
  return best;
}
// pickTarget(range, halfAngleDeg=assist, yaw=facing): locked target when in range, else the best enemy inside the front cone
function pickTarget(range, halfDeg, yaw) {
  const lock = XX.target();
  if (lock && alive(lock) && hyp(lock.x - P.x, lock.z - P.z) - (lock.r || .5) <= range) return lock;
  if (yaw == null) yaw = P.yaw; const half = (halfDeg == null ? T.assistDeg : halfDeg) * PI / 180;
  const E = XX.enemies, fx = Math.sin(yaw), fz = Math.cos(yaw); let best = null, bs = 1e9;
  for (let i = 0; i < E.length; i++) {
    const e = E[i]; if (!alive(e)) continue; const dx = e.x - P.x, dz = e.z - P.z, d = hyp(dx, dz) || 1e-3;
    if (d - (e.r || .5) > range || Math.abs(eY(e) - P.y) > 8) continue;
    const a = Math.acos(clamp((dx * fx + dz * fz) / d, -1, 1)); if (a > half && d > 1.6) continue;
    const sc = d + a * 4; if (sc < bs) { bs = sc; best = e; }
  }
  return best;
}

// ===============================================================================================================
// C. BASIC ATTACK (3-hit combo on the engine swing)
// ===============================================================================================================
const BASIC_SK = { id: 'basic', name: '普攻', slot: 'melee', element: T.basic.element, scaling: T.basic.scaling, mult: 1, hits: 1, kb: 0, chance: 0, status: null, stacks: 0,
  rank: { dmg: 0, chance: 0, cd: 0, cost: 0 }, tags: ['weapon', 'melee_focus', 'martial_origin'], ascend: null, rarityIdx: 0, params: {}, range: T.basic.range };
let combo = -1, lastSwing = -9, buffer = null;
const SPEC = { skill: null, rank: 1, mult: null, hitMult: null, crit: null, critBonus: 0, slot: '', basic: false, noCrit: false, kb: 0 };
const OPT = { kb: 0, x: 0, z: 0, slot: '', heavy: false, element: null, crit: false, dot: false, silent: false, noFx: false, splash: false };
function basicAttack(ev) {
  if (XX.state !== 'play' || PL.dead || CAST || DASH || PL.cc || !XX.canMove()) return false;
  if (P.atk > 0) return false;
  attack();
  if (!(P.atk > 0)) return false;
  combo = (XX.time - lastSwing > T.basic.comboGap) ? 0 : (combo + 1) % 3; lastSwing = XX.time;
  return true;
}
XX.onAttack = ev => { basicAttack(ev); };
XX.onPlayerHit = info => {
  if (!info || PL.dead) return false;
  if (dirty) recalc();
  if (info.kind !== 'melee') {         // engine orb / charge effects reused by other modules: plain AoE with the basic-attack scaling
    const list = queryCircle(info.x, info.z, info.range || 4, info.y);
    for (const e of list) { resetSpec(BASIC_SK, 1, 'ranged'); SPEC.mult = 1.2 + (info.stage || 1) * .6; resetOpt('ranged', 2, info.x, info.z); damageEnemy(e, SPEC, OPT); }
    return list.length > 0;
  }
  const i = combo < 0 ? 0 : combo, B = T.basic, Y = YIS(), yf = !!(Y && Y.full);
  const kbI = B.kb[i] * (yf && i === 2 ? Y.kbMul : 1);
  const list = queryCone(P.x, P.z, P.yaw, B.range + (yf ? Y.range : 0), B.coneDeg + (yf ? Y.cone : 0), P.y + 1);     // [realms STEP 4] 意: reach / cone
  try { fxBasicSlash(i); } catch (e) { XX.logErr('combat.fxBasic', e); }
  let any = false;
  for (const e of list) {
    resetSpec(BASIC_SK, 1, 'melee'); SPEC.mult = B.mult[i]; SPEC.basic = true; SPEC.kb = kbI;
    resetOpt('melee', kbI, P.x, P.z);
    if (damageEnemy(e, SPEC, OPT) > 0) { any = true; afterHit(e); }
  }
  if (yf) { try { yiBasic(i, list, any, Y); } catch (e) { XX.logErr('combat.yi', e); } }
  if (any) XX.emit('basicHit', i, list);                // [XX town] combo index of a landed basic swing (dojo drill)
  if (any) { restoreMp(B.gain[i]); HIT.stop = Math.max(HIT.stop, i === 2 ? T.hitStopHeavy : T.hitStop); HIT.shake = Math.max(HIT.shake, i === 2 ? .3 : .16); sfx('hit', i === 2 ? 1 : .8); }
  XX.emit('playerSwing', { x: P.x, y: P.y, z: P.z, yaw: P.yaw, range: B.range, coneDeg: B.coneDeg, hitAny: any, combo: i });
  return any;                          // false: the engine may still chip rocks
};
// [realms STEP 4] 意 on the basic combo (§5.2): stacks per landed hit; the 3rd swing releases 劍氣 (line, pierce) /
// 刀意 armor break / 拳罡 ring + delayed echo strikes. Reads 62's preallocated YI; VFX reuse the combat primitives.
function yiDmg(e, mult, kb) { resetSpec(BASIC_SK, 1, 'melee'); SPEC.mult = mult; SPEC.basic = true; SPEC.kb = kb; resetOpt('melee', kb, P.x, P.z); OPT.noFx = true; const d = damageEnemy(e, SPEC, OPT); if (d > 0) afterHit(e); return d; }
let yiFloatT = -99;
const YI_FN = { sword: '劍意', sabre: '刀意', fist: '拳意', spear: '槍意' };
function yiArt() {                     // after a weapon art: the same 意 release as the 3rd basic swing (劍氣 / 破甲 / 拳罡 + echo)
  if (PL.dead || XX.state !== 'play') return;
  const Y = YIS(); if (!Y || !Y.full) return;
  const B = T.basic, list = queryCone(P.x, P.z, P.yaw, B.range + Y.range, B.coneDeg + Y.cone, P.y + 1);
  yiBasic(2, list, list.length > 0, Y);
}
function yiBasic(i, list, any, Y) {
  const RL = RLM(); if (any && RL && RL.yiHit) RL.yiHit(i);
  if (i !== 2) return;
  const B = T.basic, y = P.y + 1, fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  if (XX.time - yiFloatT > 10 && YI_FN[Y.type]) { yiFloatT = XX.time; floatAt(P.x, P.y + 2.5, P.z, YI_FN[Y.type], '#f3e6b0', 1.25); }   // first 意 release of a fight
  if (Y.type === 'sword' && Y.line > 0) {                       // 劍氣: a line along the facing, pierces up to Y.pierce targets
    const x1 = P.x + fx * Y.line, z1 = P.z + fz * Y.line, L = queryLine(P.x, P.z, x1, z1, Y.lineW, y);
    L.sort((a, b) => hyp(a.x - P.x, a.z - P.z) - hyp(b.x - P.x, b.z - P.z));
    let n = 0; for (const e of L) { if (n >= Y.pierce) break; if (alive(e)) { yiDmg(e, B.mult[2] * Y.linePct, .4); n++; } }
    FX.beam({ x0: P.x + fx * .8, y0: y, z0: P.z + fz * .8, x1, y1: y, z1, w: Y.lineW * 1.4, element: 'metal', dur: .4, a: 1.5 });
    FX.beam({ x0: P.x + fx * .8, y0: y, z0: P.z + fz * .8, x1, y1: y, z1, w: Y.lineW * .5, element: 'holy_zen', style: 1, dur: .3, a: 1.6 });
    FX.arc({ x: P.x, y: y - .1, z: P.z, yaw: P.yaw, r: 2.2, angle: 50, element: 'metal', dur: .3 });
    Y.lastLine = n;
  } else if (Y.type === 'sabre') {                              // 刀意: armor break on the 3rd hit (+ wider cone / kb above)
    const st = DB.status.armor_break, k = Math.max(1, Math.round(Y.armor / ((st && st.value) || .12)));
    for (const e of list) if (alive(e)) applyStatus(e, 'armor_break', k);
    FX.arc({ x: P.x, y: y - .2, z: P.z, yaw: P.yaw, r: B.range + Y.range + .4, angle: B.coneDeg + Y.cone, element: 'earth', dur: .38, thick: 1 });
  } else if (Y.type === 'fist') {                               // 拳罡 ring + echo strikes 0.18 s apart
    const L = queryCircle(P.x, P.z, Y.ring, y);
    for (const e of L) if (alive(e)) yiDmg(e, B.mult[2] * Y.ringPct, .8);
    FX.ring({ x: P.x, y: P.y + .1, z: P.z, r: Y.ring, element: 'lightning', dur: .45 }); FX.sparks(P.x, y, P.z, 'lightning', 6, 5);
    Y.lastRing = L.length;
    for (let k = 1; k <= Y.echo; k++) after(.18 * k, yiEcho, k);
  }
}
function yiEcho(k) {
  if (PL.dead || XX.state !== 'play') return;
  const B = T.basic, Y = YIS(); if (!Y || !Y.full) return;
  const L = queryCone(P.x, P.z, P.yaw, B.range, B.coneDeg, P.y + 1);
  let n = 0; for (const e of L) if (alive(e) && yiDmg(e, B.mult[1] * .8, .4) > 0) n++;
  try { fxBasicSlash(k % 2); } catch (e) { /* fx */ }
  if (n) { const RL = RLM(); if (RL && RL.yiHit) RL.yiHit(2 + k); }
  Y.echoN = (Y.echoN | 0) + 1;
}
function resetSpec(sk, rank, slot) { SPEC.skill = sk; SPEC.rank = rank; SPEC.mult = null; SPEC.hitMult = null; SPEC.crit = null; SPEC.critBonus = 0; SPEC.slot = slot; SPEC.basic = false; SPEC.noCrit = false; SPEC.kb = sk.kb || 0; }
function resetOpt(slot, kb, x, z) { OPT.kb = kb; OPT.x = x; OPT.z = z; OPT.slot = slot; OPT.heavy = false; OPT.element = null; OPT.crit = false; OPT.dot = false; OPT.silent = false; OPT.noFx = false; OPT.splash = false; }
function afterHit(e) {                 // hit / crit hooks; CTX was filled by computeHit
  CTX.e = e;
  for (const f of HOOKS.hit) f(CTX);
  if (PART.isCrit) for (const f of HOOKS.crit) f(CTX);
  if (PL.stealth) breakStealth();
}

// ===============================================================================================================
// D. SKILL EXECUTION
// ===============================================================================================================
let CAST = null, DASH = null;
const QUEUE = [], PROJ = [], ZONES = [];
const FLAGS = {};
function after(delay, fn, a, b) { QUEUE.push({ t: XX.time + delay, fn, a, b }); }
const AIM = { yaw: 0, x: 0, y: 0, z: 0, tgt: null };

function getAim(sk, range, ev) {
  let yaw = P.yaw, tgt = null, px = null, pz = null;
  const lock = XX.target();
  if (lock && alive(lock) && hyp(lock.x - P.x, lock.z - P.z) - (lock.r || .5) <= range * 1.3 + 1) tgt = lock;
  if (!tgt && ev && ev.clientX != null && typeof ev.type === 'string' && /pointer|mouse|click|contextmenu|touch/.test(ev.type)) {
    const a = XX.pointerAim(ev);
    if (a) { px = a[0]; pz = a[2]; yaw = Math.atan2(px - P.x, pz - P.z); tgt = queryNearest(px, pz, 2.2, null, null); }
  }
  if (!tgt && px == null) {
    if (hyp(P.vx, P.vz) < .3 && !P.air && !P.fly) yaw = pickTarget(range, 75, P.yaw) ? P.yaw : S.cam.yaw;
    tgt = pickTarget(range * 1.15, T.assistDeg, yaw);
  }
  if (tgt) { yaw = Math.atan2(tgt.x - P.x, tgt.z - P.z); px = tgt.x; pz = tgt.z; }
  if (px == null) { px = P.x + Math.sin(yaw) * Math.min(range, 9); pz = P.z + Math.cos(yaw) * Math.min(range, 9); }
  let dx = px - P.x, dz = pz - P.z; const d = hyp(dx, dz);
  if (d > range) { px = P.x + dx / d * range; pz = P.z + dz / d * range; }
  AIM.yaw = yaw; AIM.x = px; AIM.z = pz; AIM.y = tgt ? eY(tgt) : XX.groundY(px, pz, P.y + 2.5); AIM.tgt = tgt;
  return AIM;
}
function castFail(slot, why, msg) { XX.emit('castFail', slot, why); if (msg && XX.time - (castFail.t || -9) > 1.2) { castFail.t = XX.time; XX.ui.toast(msg); } return false; }
// castState(slot) -> {id, skill, rank, ready, cdLeft, cdTotal, cost, enough, casting, reason}
function castState(slot) {
  const id = PL.equipped[slot], sk = id && DB.skill(id);
  if (!sk) return { id: null, skill: null, ready: false, cdLeft: 0, cdTotal: 0, cost: 0, enough: false, casting: false, reason: 'empty' };
  if (dirty) recalc();
  const r = rankOf(id) || 1, left = Math.max(0, (CD[id] || 0) - XX.time), cost = skillCost(sk, r);
  const o = { id, skill: sk, rank: r, cdLeft: left, cdTotal: CDT[id] || skillCd(sk, r), cost, enough: poolOf(sk) >= cost, casting: !!(CAST && CAST.slot === slot), active: false, reason: '' };
  if (slot === 'buff') for (const b of PL.buffs) if (b.id === id) { o.active = true; o.buffLeft = b.t; o.buffDur = b.dur; }
  o.reason = slot === 'passive' ? 'passive' : left > 0 ? 'cd' : !o.enough ? 'cost' : PL.cc ? 'cc' : (PL.silenced && slot !== 'melee') ? 'silence' : '';
  o.ready = !o.reason;
  return o;
}
function cast(slot, ev) {
  if (XX.state !== 'play' || PL.dead) return false;
  const id = PL.equipped[slot], sk = id && DB.skill(id);
  if (!sk || sk.slot === 'passive') return castFail(slot, 'empty');
  if (dirty) recalc();
  if (CAST || DASH) { buffer = { slot, ev, t: XX.time + T.bufferT }; return false; }
  if (PL.cc) return castFail(slot, 'cc', '受制中，無法出招');
  if (PL.silenced && slot !== 'melee') return castFail(slot, 'silence', '經脈被封，無法施法');
  if (P.swim) return castFail(slot, 'swim', '水中無法施展');
  const r = rankOf(id) || 1;
  if (XX.time < (CD[id] || 0)) return castFail(slot, 'cd');
  let cost = skillCost(sk, r);
  if (FLAGS._halfNext && slot !== 'buff') cost = Math.round(cost * .5);
  if (poolOf(sk) < cost) return castFail(slot, 'cost', (usesSp(sk) ? '靈力' : D.resName) + '不足');
  const range = skillRange(sk);
  const aim = getAim(sk, slot === 'buff' ? 0.01 : range, ev);
  if (usesSp(sk)) PL.sp = Math.max(0, PL.sp - cost); else PL.mp -= cost;
  if (sk.resType === 'hp_and_mana') PL.hp = Math.max(1, PL.hp - PL.hp * T.hpManaHpPct * (1 + mod('hpCost') / 100));
  if (FLAGS._halfNext && slot !== 'buff') FLAGS._halfNext = false;
  const cd = skillCd(sk, r); CD[id] = XX.time + cd; CDT[id] = cd;
  const castT = sk.cast / (1 + (D.cast + (slot === 'ranged' ? mod('castRanged') : 0)) / 100), rec = sk.recovery / (1 + Math.max(0, D.atkSpd) / 100);
  CAST = { sk, slot, rank: r, t: 0, castT, recT: rec, fired: false, yaw: aim.yaw, x: aim.x, y: aim.y, z: aim.z, tgt: aim.tgt, range, fx: null };
  if (slot !== 'buff') P.yaw = aim.yaw;
  if (!sk.canMove) { XX.castLock(castT + rec); P.vx *= .2; P.vz *= .2; }
  P.atk = 0;
  for (const f of HOOKS.cast) f(sk, slot);
  // [integration] the player module owns cast poses (clip choice, rate, lunge, hover, lotus); it must run before 'skillCast'
  // so that its event fallback sees the pose as already handled.
  try { const PF = XX.playerFx; if (PF && PF.castPose) { if (castT > .0001) CAST.posed = !!PF.castPose(sk, { phase: 'start', castT, recT: rec, yaw: aim.yaw }); else CAST.posedFire = !!PF.castPose(sk, { phase: 'fire', castT: 0, recT: rec, yaw: aim.yaw, tgt: aim.tgt }); } } catch (e) { XX.logErr('combat.castPose', e); }
  XX.emit('skillCast', sk, slot);
  try { fxCastStart(CAST); } catch (e) { XX.logErr('combat.fxCastStart', e); }
  if (castT >= .3 && !CAST.posed) XX.playClip('charge', 1, { hold: castT, force: true });
  if (castT <= .0001) fireCast();
  return true;
}
function fireCast() {
  const c = CAST; if (!c || c.fired) return;
  c.fired = true;
  const sk = c.sk;
  if (c.tgt && alive(c.tgt) && sk.slot !== 'buff') { c.yaw = Math.atan2(c.tgt.x - P.x, c.tgt.z - P.z); if (sk.params.targetPoint || sk.shape === 'ground_zone') { const d = hyp(c.tgt.x - P.x, c.tgt.z - P.z); if (d <= c.range + 1) { c.x = c.tgt.x; c.z = c.tgt.z; c.y = eY(c.tgt); } } P.yaw = c.yaw; }
  const clip = sk.slot === 'buff' ? 'release' : sk.slot === 'ranged' ? (sk.cast >= .3 ? 'release' : 'atk2') : sk.shape === 'dash_strike' ? 'atk3' : (sk.cast >= .3 ? 'release' : 'atk1');
  let posed = !!c.posedFire;
  if (!posed) try { const PF = XX.playerFx; if (PF && PF.castPose) posed = !!PF.castPose(sk, { phase: 'fire', castT: c.castT, recT: c.recT, yaw: c.yaw, tgt: c.tgt }); } catch (e) { XX.logErr('combat.castPose', e); }
  if (!posed) XX.playClip(clip, sk.slot === 'buff' ? .9 : 1.25, { force: true, hold: Math.max(.25, c.recT + .15) });
  sfx('swing', 1.2);
  const ex = EXEC[sk.shape];
  try { if (ex) ex(sk, c.rank, c, c.slot); } catch (e) { XX.logErr('combat.exec:' + sk.id, e); }
  { const Y = YIS(); if (Y && Y.full && yiArtSk(sk)) after(.14, yiArt, 0); }      // [realms review R1-F7] weapon arts release the 意 too
  if (sk.slot !== 'buff' && FLAGS.swordVolley && sk.tags.includes('sword_intent')) volley(2, .45, 'metal');
  if (sk.slot !== 'buff' && FLAGS.buffVolley) volley(FLAGS.buffVolley, .5, 'metal');
  if (sk.slot !== 'buff' && FLAGS.talismanProc && rnd() < FLAGS.talismanProc) volley(1, .85, 'lightning');
}
function cancelCast(refund) {
  const c = CAST; if (!c) return;
  if (refund && !c.fired) { CD[c.sk.id] = XX.time + Math.min(1.5, (CDT[c.sk.id] || 1) * .3); floatAt(P.x, P.y + 2.1, P.z, '打斷', '#ffb0a0', 1); }
  if (c.fx) for (const p of c.fx) p.dead = true;
  XX.move.lockT = 0; XX.stopClip(); CAST = null;
}
function reduceCd(slot, sec) { for (const s of SLOTS) if (slot === 'all' || slot === s) { const id = PL.equipped[s]; if (id && CD[id] > XX.time) CD[id] -= sec; } }
function refundCd(frac) { for (const s of SLOTS) { const id = PL.equipped[s]; if (id && CD[id] > XX.time) CD[id] -= (CD[id] - XX.time) * frac; } }

// ---- shared hit helpers ----
function hitOne(e, sk, rank, slot, last, ox, oz, hitMult, critBonus) {
  resetSpec(sk, rank, slot); SPEC.hitMult = hitMult == null ? null : hitMult; SPEC.critBonus = critBonus || 0;
  const kb = last ? sk.kb : sk.kb * .22; SPEC.kb = kb;
  resetOpt(slot, kb, ox, oz); OPT.heavy = last && sk.kb >= 5;
  const dealt = damageEnemy(e, SPEC, OPT);
  if (dealt <= 0) return 0;
  afterHit(e);
  if (sk.status && alive(e)) {
    const ch = (sk.chance + sk.rank.chance * (rank - 1)) * (1 + D.statusPot / 100) * (1 + mod('statusMul') / 100);
    if (rnd() < ch) applyStatus(e, sk.status, sk.stacks || 1);
  }
  return dealt;
}
function hitMany(list, sk, rank, slot, last, ox, oz, hitMult) {
  let n = 0;
  for (let i = 0; i < list.length; i++) if (hitOne(list[i], sk, rank, slot, last, ox, oz, hitMult) > 0) n++;
  if (n) {
    if (slot === 'melee') { HIT.stop = Math.max(HIT.stop, last && sk.kb >= 5 ? T.hitStopHeavy : T.hitStop); HIT.shake = Math.max(HIT.shake, Math.min(.6, .14 + sk.kb * .05)); }
    else HIT.shake = Math.max(HIT.shake, Math.min(.4, .06 + sk.kb * .035));
    sfx('hit', last ? 1 : .75);
  }
  return n;
}
const scaleOf = (sk, c) => (c.range || sk.range) / (sk.range || 1);
const aoeMul = () => 1 + mod('radius') / 100;

// ---- generic executors, one per hitbox shape ----
const EXEC = {
  arc_cone(sk, rank, c, slot) {
    const Y = YIS(), n = sk.hits, gap = clamp(.5 / n, .08, .2), r = sk.params.radius * scaleOf(sk, c), ang = sk.params.angle + (Y && Y.full && yiArtSk(sk) ? Y.cone : 0);
    const ctx = { sk, rank, slot, yaw: c.yaw, r, ang, n, ranged: slot === 'ranged' };
    for (let i = 0; i < n; i++) after(i * gap, arcHit, ctx, i);
  },
  circle_aoe(sk, rank, c, slot) {
    const n = sk.hits, tp = !!sk.params.targetPoint, gap = clamp(.7 / n, .12, .3), r = sk.params.radius * aoeMul() * (tp ? 1 : scaleOf(sk, c));
    const ctx = { sk, rank, slot, r, n, tp, x: tp ? c.x : P.x, y: tp ? c.y : P.y, z: tp ? c.z : P.z, follow: !tp };
    fxCircleStart(ctx, gap * n + .25);
    for (let i = 0; i < n; i++) after((tp ? .12 : 0) + i * gap, circleHit, ctx, i);
  },
  dash_strike(sk, rank, c, slot) {
    let len = sk.params.dash * scaleOf(sk, c);
    if (c.tgt && alive(c.tgt)) len = clamp(hyp(c.tgt.x - P.x, c.tgt.z - P.z) + 1.4, Math.min(2.5, len), len);
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    let d = 0; const y0 = P.y;                                    // walk the path: stop at walls / steep rises / world edge
    for (let s = .5; s <= len + 1e-3; s += .5) { const x = P.x + fx * s, z = P.z + fz * s, h = XX.groundY(x, z, P.y + 1.2); if (h - P.y > 1.4 || Math.abs(x) > 500 || Math.abs(z) > 500 || (h < -.9 && !P.fly)) break; d = s; }
    d = Math.max(.6, Math.min(d, len));
    const dur = clamp(d / 34, .1, .22);
    DASH = { sk, rank, slot, t: 0, dur, x0: P.x, z0: P.z, x1: P.x + fx * d, z1: P.z + fz * d, yaw: c.yaw, w: sk.params.width || 1.6, hit: false, n: sk.hits, d };
    XX.lockMove('xxDash', true);
    PL.invuln = Math.max(PL.invuln, dur * .8);
    fxDash(DASH);
  },
  line_pierce(sk, rank, c, slot) {
    const len = sk.params.length * scaleOf(sk, c), n = sk.hits, gap = clamp(.36 / n, .07, .14);
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const ctx = { sk, rank, slot, n, x0: P.x + fx * .4, z0: P.z + fz * .4, x1: P.x + fx * len, z1: P.z + fz * len, y: P.y + 1.05, w: sk.params.width || 1.2, yaw: c.yaw, len, ex: sk.params.explode || 0 };
    fxLine(ctx);
    for (let i = 0; i < n; i++) after(i * gap, lineHit, ctx, i);
  },
  projectile(sk, rank, c, slot) {
    launch(sk, rank, slot, c, 0, 0, sk.hits, false);
  },
  multi_projectile(sk, rank, c, slot) {
    const n = sk.params.count || sk.hits, sp = (sk.params.spread || 0) * PI / 180, per = Math.max(1, Math.round(sk.hits / n));
    for (let i = 0; i < n; i++) { const a = n > 1 ? (i / (n - 1) - .5) * sp : 0; after(i * .045, launchQ, { sk, rank, slot, c, a, per, i }, 0); }
  },
  homing(sk, rank, c, slot) {
    const n = sk.params.count || 1, per = Math.max(1, Math.round(sk.hits / Math.max(1, n + (sk.params.chain || 0) * 0)));
    for (let i = 0; i < n; i++) after(i * .07, launchQ, { sk, rank, slot, c, a: n > 1 ? (i / (n - 1) - .5) * 1.5 : 0, per: sk.params.chain ? 1 : per, i, homing: true }, 0);
  },
  ground_zone(sk, rank, c, slot) {
    const melee = slot === 'melee', x = melee ? P.x : c.x, z = melee ? P.z : c.z, y = melee ? P.y : c.y;
    const dur = (sk.dur || sk.hits * (sk.params.tick || .6)) * (1 + mod('zoneDur') / 100), tick = sk.params.tick || .6;
    const zn = { sk, rank, slot, x, y, z, r: sk.params.radius * aoeMul(), t: 0, dur, tick, nt: Math.min(.25, tick), i: 0, n: Math.max(1, Math.round(dur / tick)), fx: null };
    ZONES.push(zn); fxZoneStart(zn);
  },
  ring(sk, rank, c, slot) { startBuff(sk, rank); },
  self_aura(sk, rank, c, slot) { startBuff(sk, rank); },
  none() { }
};
function arcHit(ctx, i) {
  const sk = ctx.sk, last = i === ctx.n - 1;
  if (PL.dead) return;
  const list = queryCone(P.x, P.z, ctx.yaw, ctx.r, ctx.ang, P.y + 1);
  fxArcHit(ctx, i, last);
  hitMany(list, sk, ctx.rank, ctx.slot, last, P.x, P.z);
  if (i > 0 && i < 3 && !ctx.ranged) XX.playClip(i === 1 ? 'atk2' : 'atk3', 1.5, { force: true });
  if (last && isAsc(sk) && sk.kb >= 3) rings.push({ x: P.x + Math.sin(ctx.yaw) * ctx.r * .5, z: P.z + Math.cos(ctx.yaw) * ctx.r * .5, R: 0, str: 1.2, speed: 18, max: ctx.r + 3 });
}
function circleHit(ctx, i) {
  const sk = ctx.sk, last = i === ctx.n - 1;
  if (ctx.follow) { ctx.x = P.x; ctx.y = P.y; ctx.z = P.z; }
  const list = queryCircle(ctx.x, ctx.z, ctx.r, ctx.y + 1);
  fxCircleHit(ctx, i, last);
  hitMany(list, sk, ctx.rank, ctx.slot, last, ctx.x, ctx.z);
  if (last && sk.kb >= 3) rings.push({ x: ctx.x, z: ctx.z, R: 0, str: 1 + sk.kb * .1, speed: 20, max: ctx.r + 4 });
}
function lineHit(ctx, i) {
  const sk = ctx.sk, last = i === ctx.n - 1;
  const list = queryLine(ctx.x0, ctx.z0, ctx.x1, ctx.z1, ctx.w, ctx.y);
  if (last && ctx.ex) { const more = queryCircle(ctx.x1, ctx.z1, ctx.ex, ctx.y); for (const e of more) if (!list.includes(e)) list.push(e); fxBurst(ctx.x1, XX.groundY(ctx.x1, ctx.z1, ctx.y + 2) + .6, ctx.z1, ctx.ex, sk.element, 1 + sk.rarityIdx * .12); }
  if (i > 0) fxLinePulse(ctx, i);
  hitMany(list, sk, ctx.rank, ctx.slot, last, ctx.x0, ctx.z0);
}
function dashTick(dt) {
  const d = DASH; d.t += dt;
  const k = clamp(d.t / d.dur, 0, 1), e = 1 - (1 - k) * (1 - k);
  const x = lerp(d.x0, d.x1, e), z = lerp(d.z0, d.z1, e);
  P.x = x; P.z = z; P.vx = P.vz = 0; P.yaw = d.yaw;
  if (!P.fly && !P.air) P.y = XX.groundY(x, z, P.y + 1.2);
  if (!d.hit && k >= .45) { d.hit = true; dashHit(d, 0); for (let i = 1; i < d.n; i++) after(i * .11, dashHit, d, i); }
  if (k >= 1) {
    XX.lockMove('xxDash', false); DASH = null;
    try { XX.collide(P, .32); } catch (err) { /* core missing */ }
    if (d.sk.params.explode) { const list = queryCircle(P.x, P.z, d.sk.params.explode, P.y + 1); hitMany(list, d.sk, d.rank, d.slot, true, P.x, P.z, .6); fxBurst(P.x, P.y + .6, P.z, d.sk.params.explode, d.sk.element, 1); }
    if (FLAGS.dashBomb) { const list = queryCircle(d.x0, d.z0, 3, null); for (const en of list) damageEnemy(en, D.spellAtk * .95, { element: 'fire', x: d.x0, z: d.z0, kb: 2 }); fxBurst(d.x0, P.y + .5, d.z0, 3, 'fire', 1); }
  }
}
function dashHit(d, i) {
  const last = i === d.n - 1;
  const list = queryLine(d.x0, d.z0, d.x1, d.z1, d.w + .4, P.y + 1);
  fxDashHit(d, i, last, list);
  hitMany(list, d.sk, d.rank, d.slot, last, d.x0, d.z0);
}

// ---- projectiles (player and hostile) ----
const TRN = 10;                         // trail points per projectile
function projStyle(sk) {
  const n = sk.name;
  if (sk.params.chain) return 'bolt';
  if (/劍氣|刀罡|風刃|劍網|月牙/.test(n)) return 'crescent';
  if (/劍|刀|戟|槍/.test(n)) return 'sword';
  if (/針|鏢|箭|矢|弩|矛|符|珠/.test(n)) return 'dart';
  return 'orb';
}
function launchQ(q) { launch(q.sk, q.rank, q.slot, q.c, q.a, q.i, q.per, q.homing); }
function launch(sk, rank, slot, c, ang, idx, per, homing) {
  if (PL.dead) return;
  const p = sk.params, style = projStyle(sk);
  const w = CH.wristW, yaw = c.yaw + (homing ? 0 : ang);
  const o = {
    sk, rank, slot, style, el: sk.element, hostile: false, per: per || 1,
    x: (w ? w[0] : P.x) + Math.sin(c.yaw) * .5, y: (w ? w[1] : P.y + 1.2) + .1, z: (w ? w[2] : P.z) + Math.cos(c.yaw) * .5,
    dx: Math.sin(yaw), dy: 0, dz: Math.cos(yaw), speed: (p.speed || 24) * (1 + (mod('projSpeed') + (sk.tags.includes('ranged_qi') ? mod('projSpeedQi') : 0)) / 100),
    w: (p.width || (style === 'orb' ? .9 : .6)) + .3, range: c.range || sk.range, dist: 0, t: 0, life: 4,
    pierce: (p.pierce || 0) + (sk.tags.includes('ranged_qi') ? (FLAGS.qiPierce || 0) : 0) + (mod('pierce') | 0), explode: p.explode || 0,
    chain: p.chain || 0, chainR: p.chainRadius || 5, crit: p.critBonus || 0, homing: !!homing, tgt: homing ? (c.tgt && alive(c.tgt) ? c.tgt : null) : null,
    turn: 3, hitSet: new Set(), trail: new Float32Array(TRN * 3), tn: 0, tt: 0, size: 1 + sk.rarityIdx * .1, seed: rnd() * 99, dead: false, idx
  };
  if (homing) { const side = ang, up = .55 + rnd() * .3; o.dx = Math.sin(c.yaw) * .55 + Math.cos(c.yaw) * side; o.dz = Math.cos(c.yaw) * .55 - Math.sin(c.yaw) * side; o.dy = up; const l = hyp(o.dx, o.dy, o.dz); o.dx /= l; o.dy /= l; o.dz /= l; o.range *= 2.2; }
  if (style === 'bolt') { o.speed *= 1.6; }
  for (let i = 0; i < TRN; i++) { o.trail[i * 3] = o.x; o.trail[i * 3 + 1] = o.y; o.trail[i * 3 + 2] = o.z; }
  PROJ.push(o);
  fxMuzzle(o);
  return o;
}
function projTick(dt) {
  for (let i = PROJ.length - 1; i >= 0; i--) {
    const p = PROJ[i];
    if (p.dead) { PROJ.splice(i, 1); continue; }
    p.t += dt;
    if (p.homing) {
      if (!p.tgt || !alive(p.tgt) || p.hitSet.has(p.tgt)) p.tgt = p.hostile ? null : queryNearest(p.x, p.z, 16, p.hitSet, null);
      const tg = p.hostile ? P : p.tgt;
      if (tg) {
        const ty = p.hostile ? P.y + 1 : eY(tg) + (tg.h || 1.6) * .55;
        let ax = tg.x - p.x, ay = ty - p.y, az = tg.z - p.z; const l = hyp(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
        p.turn = Math.min(p.hostile ? 2.2 : 16, p.turn + dt * (p.hostile ? 0 : 14));
        const k = l < Math.max(2.5, p.speed * .12) ? 1 : Math.min(1, p.turn * dt); p.dx += (ax - p.dx) * k; p.dy += (ay - p.dy) * k; p.dz += (az - p.dz) * k;
        const m = hyp(p.dx, p.dy, p.dz) || 1; p.dx /= m; p.dy /= m; p.dz /= m;
      }
    }
    const st = p.speed * dt;
    p.x += p.dx * st; p.y += p.dy * st; p.z += p.dz * st; p.dist += st;
    const gy = hAt(p.x, p.z);
    if (p.homing && !p.hostile && p.y < gy + .3) { p.y = gy + .3; if (p.dy < 0) p.dy = 0; }
    if (!p.homing && !p.hostile) p.y += (Math.max(gy, 0) + 1.05 - p.y) * Math.min(1, 5 * dt);
    p.tt -= dt; if (p.tt <= 0) { p.tt = .016; const tr = p.trail; tr.copyWithin(3, 0, (TRN - 1) * 3); tr[0] = p.x; tr[1] = p.y; tr[2] = p.z; if (p.tn < TRN) p.tn++; }
    else { p.trail[0] = p.x; p.trail[1] = p.y; p.trail[2] = p.z; }
    let end = false;
    if (p.hostile) {
      const dx = P.x - p.x, dz = P.z - p.z, dy = P.y + 1 - p.y;
      if (dx * dx + dz * dz < (p.w * .5 + .4) * (p.w * .5 + .4) && Math.abs(dy) < 1.3) { damagePlayer(p.dmg, { element: p.el, from: p.from || p, kb: p.kb || 0, status: p.status || null }); end = true; fxImpact(p.x, p.y, p.z, p.el, p.size); }
    } else {
      const E = XX.enemies;
      for (let j = 0; j < E.length && !end; j++) {
        const e = E[j]; if (!alive(e) || p.hitSet.has(e)) continue;
        const er = (e.r || .5) + p.w * .5, dx = e.x - p.x, dz = e.z - p.z; if (dx * dx + dz * dz > er * er) continue;
        const ey = eY(e), eh = e.h || 1.6; if (p.y < ey - .9 || p.y > ey + eh + .9) continue;
        p.hitSet.add(e);
        for (let h = 0; h < p.per; h++) hitOne(e, p.sk, p.rank, p.slot, h === p.per - 1, p.x - p.dx, p.z - p.dz, p.vmult != null ? p.vmult : null, p.crit);
        HIT.shake = Math.max(HIT.shake, .08 + p.sk.kb * .03); sfx('hit', .7);
        fxImpact(p.x, p.y, p.z, p.el, p.size);
        if (p.explode) { const near = queryCircle(p.x, p.z, p.explode, p.y); for (const n of near) if (n !== e) hitOne(n, p.sk, p.rank, p.slot, true, p.x, p.z, .7); fxBurst(p.x, Math.max(gy + .5, p.y), p.z, p.explode, p.el, p.size); }
        if (p.chain > 0) {
          p.chain--; const nx = queryNearest(e.x, e.z, p.chainR, p.hitSet, null);
          if (nx) { p.tgt = nx; p.homing = true; p.turn = 40; p.dist = 0; fxBolt(e.x, ey + eh * .6, e.z, nx.x, eY(nx) + (nx.h || 1.6) * .6, nx.z, p.el, p.size); } else end = true;
        } else if (p.pierce > 0) p.pierce--; else end = true;
      }
    }
    if (!end && (p.y < gy - .15 || p.dist >= p.range || p.t > p.life)) { end = true; if (p.y < gy + .3) fxImpact(p.x, gy + .2, p.z, p.el, p.size * .8); if (p.explode && !p.hostile) { const near = queryCircle(p.x, p.z, p.explode, p.y); for (const n of near) hitOne(n, p.sk, p.rank, p.slot, true, p.x, p.z, .7); fxBurst(p.x, gy + .5, p.z, p.explode, p.el, p.size); } }
    if (end) { p.dead = true; p.fade = .18; }
  }
}
// free extra homing bolts (synergy 萬劍共鳴, passives): n bolts of mult × the caster's stronger ATK scaling
const VOLLEY_SK = {};
function volley(n, mult, el) {
  let sk = VOLLEY_SK[el];
  if (!sk) sk = VOLLEY_SK[el] = { id: 'volley_' + el, name: el === 'lightning' ? '五雷小符' : '追蹤劍氣', slot: 'ranged', element: el, scaling: { spirit: .6, perception: .4, strength: .3 }, mult: 1, hits: 1, kb: .5, chance: 0, status: null, stacks: 0,
    rank: { dmg: 0, chance: 0, cd: 0, cost: 0 }, tags: el === 'metal' ? ['sword_intent'] : [], ascend: null, rarityIdx: 1, params: { speed: 26, count: n }, range: 16 };
  const c = { yaw: P.yaw, tgt: pickTarget(16, 120), range: 16 };
  for (let i = 0; i < n; i++) { const o = launch(sk, 1, 'ranged', c, n > 1 ? (i / (n - 1) - .5) * 1.6 : .5, i, 1, true); if (o) { o.vmult = mult; } }
}

// ---- ground zones ----
function zoneTick(dt) {
  for (let i = ZONES.length - 1; i >= 0; i--) {
    const z = ZONES[i]; z.t += dt; z.nt -= dt;
    if (z.nt <= 0 && z.i < z.n) {
      z.nt += z.tick; const last = z.i === z.n - 1;
      const list = queryCircle(z.x, z.z, z.r, z.y + 1);
      fxZonePulse(z, last);
      hitMany(list, z.sk, z.rank, z.slot, last, z.x, z.z);
      z.i++;
    }
    if (z.t >= z.dur + .1) ZONES.splice(i, 1);
  }
}
const inOwnZone = () => { for (const z of ZONES) if (hyp(P.x - z.x, P.z - z.z) <= z.r) return true; for (const b of PL.buffs) if (b.r > 0) return true; return false; };

// ---- enemy strikes: telegraph on the ground, then damage the player if still inside ----
// enemyStrike({shape:'circle'|'cone'|'line', x, z, y?, r, yaw, angle, len, w, delay, dmg, element, kb, from, status, quiet}) -> handle {cancel()}
function enemyStrike(s) {
  const h = { s, dead: false, fx: null, cancel() { this.dead = true; if (this.fx) this.fx.cancel(); } };
  const delay = s.delay == null ? .8 : s.delay;
  if (!s.quiet) h.fx = FX.telegraph({ shape: s.shape || 'circle', x: s.x, z: s.z, y: s.y, r: s.r || 3, yaw: s.yaw || 0, angle: s.angle || 90, len: s.len || 6, w: s.w || 1.5, dur: delay, element: s.element });
  after(delay, strikeNow, h, 0);
  return h;
}
function strikeNow(h) {
  if (h.dead) return; const s = h.s, sh = s.shape || 'circle';
  const y = s.y != null ? s.y : hAt(s.x, s.z);
  let inside = false; const dx = P.x - s.x, dz = P.z - s.z, d = hyp(dx, dz);
  if (Math.abs(P.y - y) < 3.5) {
    if (sh === 'circle') inside = d <= (s.r || 3) + .3;
    else if (sh === 'cone') { inside = d <= (s.r || 3) + .3 && (d < .6 || Math.acos(clamp((dx * Math.sin(s.yaw || 0) + dz * Math.cos(s.yaw || 0)) / d, -1, 1)) <= (s.angle || 90) * PI / 360 + .12); }
    else { const fx = Math.sin(s.yaw || 0), fz = Math.cos(s.yaw || 0), t = clamp(dx * fx + dz * fz, 0, s.len || 6), px = dx - fx * t, pz = dz - fz * t; inside = hyp(px, pz) <= (s.w || 1.5) * .5 + .3; }
  }
  if (!s.quiet) { if (sh === 'circle') fxBurst(s.x, y + .4, s.z, s.r || 3, s.element || 'danger', 1); else if (sh === 'cone') FX.arc({ x: s.x, y: y + .9, z: s.z, yaw: s.yaw || 0, r: s.r || 3, angle: s.angle || 90, element: s.element || 'danger', dur: .4 }); else FX.beam({ x0: s.x, y0: y + 1, z0: s.z, x1: s.x + Math.sin(s.yaw || 0) * (s.len || 6), y1: y + 1, z1: s.z + Math.cos(s.yaw || 0) * (s.len || 6), w: (s.w || 1.5) * 1.4, element: s.element || 'danger', dur: .35 }); }
  if (inside && s.dmg) damagePlayer(s.dmg, { element: s.element, kb: s.kb, from: s.from || s, status: s.status });
  if (typeof s.onStrike === 'function') { try { s.onStrike(inside); } catch (e) { XX.logErr('enemyStrike.onStrike', e); } }
}

// ===============================================================================================================
// E. BUFFS / PASSIVES / SYNERGIES
// ===============================================================================================================
// ---- description parser: "屬性 +N%" patterns -> modifier keys (generic fallback; hand tables below override) ----
const KW = [
  ['攻擊速度|攻速', 'atkSpd'], ['外功攻擊力|物理攻擊', 'physAtk'], ['法術攻擊', 'spellAtk'], ['雙攻|攻擊力', 'atk'], ['移動速度|移速', 'move'], ['閃避率|閃避', 'dodge'],
  ['法術暴傷|暴擊傷害|暴傷', 'critDmg'], ['法術暴擊率|暴擊率', 'crit'], ['冷卻縮減', 'cdr'], ['全傷害減免|全減傷|減傷', 'dr'], ['全技能傷害|技能傷害|全傷害|全傷', 'dmg'],
  ['全法術傷害|全法傷|法術傷害', 'dmgSpell'], ['氣血上限', 'hp'], ['最大靈力', 'mp'], ['體魄', 'stat_vitality'], ['力量', 'stat_strength'], ['神識', 'stat_perception'], ['悟性', 'stat_comprehension'],
  ['六維全基礎屬性|全屬性', 'allStat'], ['物理破甲穿透|破甲穿透|破甲', 'pen'], ['施法速度|施法前搖', 'cast'], ['物理與法術防禦|外防與法防|外防法防|雙防', 'def'], ['外功防禦', 'pdef'],
  ['吸血', 'lifesteal'], ['技能消耗|靈力消耗|技能靈力消耗|消耗', 'cost'], ['回復速度|恢復速度|自然恢復|靈力恢復', 'mpRegen'], ['自然回血', 'hpRegen'], ['治療', 'heal'], ['Buff 持續時間', 'buffDur'],
  ['遠程射程|射程', 'rangeRanged'], ['修為經驗獲取|修為獲取', 'exp'], ['異常狀態抗性|異常狀態持續時間|控制抗性|全元素抗性|全抗性', 'statusRes'], ['控制持續時間|控制時間', 'ccDur'],
  ['火屬性傷害', 'dmg_fire'], ['金屬性', 'dmg_metal'], ['木屬性傷害', 'dmg_wood'], ['水冰屬性傷害', 'dmg_water,dmg_ice'], ['天雷傷害', 'dmg_lightning'], ['佛光', 'dmg_holy_zen'], ['毒屬性|魔陰屬性|魔陰傷害', 'dmg_poison_yin'],
  ['外功傷害', 'dmg_physical'], ['全劍系傷害|劍系傷害', 'dmgSword'], ['近戰傷害', 'dmgMelee'], ['遠程法術傷害', 'dmgRanged'], ['持續傷害|DoT 傷害', 'dmgDot'], ['共振羈絆倍率|羈絆共振倍率|羈絆倍率', 'syn'],
  ['護盾吸收量', 'shield'], ['半徑', 'radius'], ['持續時間', 'zoneDur'], ['近戰距離', 'rangeMelee']
];
const KWMAP = {}; const KWALT = [];
for (const [alts, key] of KW) for (const a of alts.split('|')) { KWMAP[a] = key; KWALT.push(a); }
KWALT.sort((a, b) => b.length - a.length);
const KWRE = new RegExp(KWALT.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
const SKIP = /時(?!間)|每|對|機率|低於|高於|敵|若|目標|(?<!背)後|轉化|立刻|立即|上限至|當前|觸發/;
const NEG = { cost: 1 };
function parseMods(desc) {
  const out = {};
  for (const clause of desc.split(/[，；。：（）]|並且|並|且/)) {
    if (!clause || SKIP.test(clause)) continue;
    const re = /([+\-−]?\d+(?:\.\d+)?)\s*%/g; let m, prev = 0;
    while ((m = re.exec(clause))) {
      let v = Math.abs(parseFloat(m[1].replace('−', '-')));
      const pre = clause.slice(prev, m.index); let keys = [], end = m.index + m[0].length, k;
      KWRE.lastIndex = 0;
      while ((k = KWRE.exec(pre))) { if (!/^護盾/.test(pre.slice(k.index + k[0].length))) keys.push(KWMAP[k[0]]); }
      if (!keys.length) {
        const rest = clause.slice(end), nxt = rest.search(/[+\-−]?\d+(?:\.\d+)?\s*%/), post = nxt < 0 ? rest : rest.slice(0, nxt);
        KWRE.lastIndex = 0; k = KWRE.exec(post);
        if (k && k.index <= 4 && !/^護盾/.test(post.slice(k.index + k[0].length))) { keys.push(KWMAP[k[0]]); end += k.index + k[0].length; }
      }
      prev = end;
      const seen = {};
      for (const ks of keys) for (const key of ks.split(',')) { if (seen[key]) continue; seen[key] = 1; out[key] = (out[key] || 0) + (NEG[key] || /降低|減少|-|−/.test(m[1] + pre.slice(-4)) && key === 'cost' ? -v : v); }
    }
  }
  return out;
}
const STNAME = { 劇毒: 'poison', 致盲: 'blind', 灼燒: 'burn', 業火: 'karma_fire', 緩速: 'slow', 遲緩: 'slow', 劍創: 'sword_wound', 浩然鎮壓: 'haoran_suppress', 心魔: 'heart_demon', 流血: 'bleed', 寒毒: 'frostbite', 蠱蝕: 'gu_parasite', 火毒: 'burn', 壓制: 'slow', 震懾: 'slow' };
function parseBuff(sk, o) {
  const d = sk.desc; let m;
  if ((m = /(?:立刻|立即)回復\s*([\d.]+)%\s*(?:最大)?(氣血|靈力)/.exec(d))) { if (m[2] === '氣血') o.heal = +m[1]; else o.healMp = +m[1]; }
  if ((m = /每秒(?:穩定)?回復\s*([\d.]+)%\s*(已損生命|氣血|靈力)(?:與\s*(?:([\d.]+)%\s*)?(氣血|靈力))?/.exec(d))) {
    const a = +m[1], b = m[3] ? +m[3] : a;
    if (m[2] === '已損生命') o.hotMissing = a; else if (m[2] === '氣血') { o.hot = a; if (m[4]) o.hotMp = b; } else { o.hotMp = a; if (m[4]) o.hot = b; }
  } else if (/每秒穩定回血回氣|持續回血|持續極速回血/.test(d)) { o.hot = 2.5; o.hotMp = /回氣/.test(d) ? 2 : 0; }
  for (const clause of d.split(/[，；。：]/)) {
    if (!/敵|接觸者|攻擊護盾者/.test(clause)) continue;
    const st = []; for (const nm in STNAME) if (clause.includes(nm) && !st.includes(STNAME[nm])) st.push(STNAME[nm]);
    const dmg = /斬擊|劈|震盪|鬼爪|焚燒|天雷|劍氣|抓扯/.test(clause) ? .5 : 0;
    if (st.length || dmg) { const ev = /每\s*([\d.]+)\s*秒/.exec(clause); o.pulse = { every: ev ? +ev[1] : 1, r: sk.params.radius || 3.2, st, dmg }; break; }
  }
  if (/解除全部負面|淨化|驅散|清除緩速/.test(d)) o.dispel = /全部/.test(d) ? 99 : /2 個/.test(d) ? 2 : 1;
}
// ---- hand-written effect tables. mods: replace the parsed modifiers; add: merge into them; hooks: dmg/critCh/critDmg/hit/crit/kill/hurt/cast/tick ----
const vsAny = (e, ...ids) => { for (const id of ids) if (has(e, id)) return true; return false; };
const evil = e => e && (e.element === 'poison_yin' || e.evil);
const ST = { jw_p_04: { n: 0, t: 0 }, yx_p_02: 0, tick: 0, souls: 0, taStacks: 0, lastEl: null, wuxing: 0, wuxingT: 0 };
const PASSIVE = {
  jw_p_02: { crit(c, k, p) { if (c.slot === 'melee' && rnd() < .2 + p) applyStatus(c.e, 'armor_break', 1); } },
  jw_p_03: { flags: { dodgeCd: .8 } },
  jw_p_04: { hit(c) { if (c.basic) return; const s = ST.jw_p_04; if (s.n < 6) { s.n++; dirty = true; } s.t = 5; }, tick(dt) { const s = ST.jw_p_04; if (s.n && (s.t -= dt) <= 0) { s.n = 0; dirty = true; } }, dyn(m, k) { const n = ST.jw_p_04.n; m.critDmg = (m.critDmg || 0) + 4 * n * k; m.atkSpd = (m.atkSpd || 0) + 2 * n * k; } },
  jw_p_05: { mods: { dmg_physical: 18 }, dmg(c) { return vsAny(c.e, 'bleed', 'armor_break') ? 1.15 : 1; } },
  jn_p_03: { hurt(dmg, o, from, k, p) { if (o.dot || rnd() >= .18 + p) return dmg; if (from && from.hp != null) damageEnemy(from, dmg * .25, { element: 'physical', noFx: true }); floatAt(P.x, P.y + 2.2, P.z, '卸力', '#d8e8ff', 1); return dmg * .5; } },
  jn_p_04: { add: { hpRegen: 100 } },
  jn_p_05: { mods: { dmgMartial: 22, cdr: 10 } },
  mo_p_02: { add: { statusRes: 0 }, cast() { ST.mo2 = 2; dirty = true; }, tick(dt) { if (ST.mo2 > 0 && (ST.mo2 -= dt) <= 0) dirty = true; }, dyn(m, k) { if (ST.mo2 > 0) m.dr = (m.dr || 0) + 10 * k; } },
  mo_p_03: { hurt(dmg, o, from, k, p) { if (!o.dot && from && from.hp != null) { damageEnemy(from, dmg * .12 * k, { element: 'ice', noFx: true }); applyStatus(from, 'frostbite', 1, { chance: .3 + p }); } return dmg; } },
  mo_p_04: { dmg() { return PL.hp > PL.hpMax * .5 ? 1.12 : 1; }, hurt(dmg) { return PL.hp < PL.hpMax * .5 ? dmg * .85 : dmg; } },
  mo_p_05: { add: { sa: 1 }, dmg(c) { return evil(c.e) ? 1.2 : 1; } },
  mu_p_01: { dmg(c) { const e = c.e; if (e.yaw == null) return 1; const dx = P.x - e.x, dz = P.z - e.z, d = hyp(dx, dz) || 1; return (dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw)) / d < .3 ? 1.12 : 1; } },
  mu_p_02: { stacks: { poison: 2 } },
  mu_p_03: { mods: {}, critDmg(c, k) { return vsAny(c.e, 'bleed', 'poison', 'blind') ? 32 * k : 0; } },
  mu_p_04: { mods: { cdrRanged: 14, projSpeed: 25, castRanged: 15 } },
  mu_p_05: { crit() { restoreMp(PL.mpMax * .04); reduceCd('all', .5); } },
  wg_p_01: { add: { pen: 15 } },
  wg_p_04: { dmg(c) { return has(c.e, 'armor_break') ? 1.2 : 1; } },
  wg_p_05: { tick(dt) { if ((ST.wg5 = (ST.wg5 || 0) + dt) >= 10) { ST.wg5 = 0; addShield(PL.hpMax * .15); fxShieldGain('earth'); } } },
  wf_p_01: { add: { burnDur: 1.5 }, critCh(c) { return has(c.e, 'burn') && c.sk.element !== 'physical' ? 10 : 0; } },
  wf_p_02: { dmg(c) { return vsAny(c.e, 'frostbite', 'freeze') ? 1.2 : 1; } },
  wf_p_03: { flags: { shockCd: .6 } },
  wf_p_04: { dmg(c) { if (c.sk.element === 'physical') return 1; let n = 0; for (const id of ['burn', 'frostbite', 'shock', 'poison']) if (has(c.e, id)) n++; return 1 + .1 * n; } },
  wf_p_05: { add: { rangeRangedFlat: 2.5 } },
  nd_p_03: { cast(sk, slot) { if (slot === 'buff') { healPlayer(PL.hpMax * .12); restoreMp(PL.mpMax * .12); } } },
  nd_p_04: { crit() { restoreMp(PL.mpMax * .03); } },
  nd_p_05: { flags: { cheatDeath: .3 } },
  sw_p_01: { mods: { stat_perception: 10, crit: 10, rangeSword: 15 } },
  sw_p_02: { flags: { swordBurst: 1 }, critDmg(c, k) { return 10 * k * has(c.e, 'sword_wound'); } },
  sw_p_04: { tick(dt) { if ((ST.sw4 = (ST.sw4 || 0) + dt) >= 4) { if (pickTarget(14, 180)) { ST.sw4 = 0; volley(1, .9, 'metal'); } else ST.sw4 = 4; } } },
  sw_p_05: { mods: { cdrSword: 16, critDmg: 45 }, crit(c) { } },
  ta_p_01: { mods: { costTalisman: -15, cast: 20, dmgRanged: 12 } },
  ta_p_03: { flags: { talismanProc: .28 } },
  ta_p_04: { mods: {}, tick(dt) { const z = inOwnZone(); if (z !== !!ST.ta4) { ST.ta4 = z; dirty = true; } }, dyn(m) { if (ST.ta4) { m.mpRegen = (m.mpRegen || 0) + 100; m.dr = (m.dr || 0) + 18; m.cdSpeed = (m.cdSpeed || 0) + 20; } } },
  ta_p_05: { dmg(c) { return c.e.cc || c.e.rooted ? 1.28 : 1; } },
  yx_p_02: { mods: {}, tick(dt) { if ((ST.tick += dt) < .5) return; ST.tick = 0; let n = 0; for (const e of XX.enemies) if (alive(e) && has(e, 'bleed') && hyp(e.x - P.x, e.z - P.z) < 30) n++; n = Math.min(5, n); if (n !== ST.yx_p_02) { ST.yx_p_02 = n; dirty = true; } }, dyn(m, k) { m.move = (m.move || 0) + 4 * ST.yx_p_02 * k; m.atk = (m.atk || 0) + 5 * ST.yx_p_02 * k; } },
  yx_p_03: { mods: { lifestealMelee: 8 }, dmg() { return 1 + .05 * Math.floor((1 - PL.hp / PL.hpMax) * 10); }, hurt(dmg) { return dmg * (1 - .03 * Math.floor((1 - PL.hp / PL.hpMax) * 10)); } },
  yx_p_04: { tick(dt) { if (PL.hp < PL.hpMax) PL.hp = Math.min(PL.hpMax, PL.hp + PL.hpMax * .015 * dt); } },
  yx_p_05: { dyn(m) { m.physAtkFlat = (m.physAtkFlat || 0) + (PL.hpMax || 0) * .05; } },
  dm_p_01: { hit(c) { if (vsAny(c.e, 'bleed', 'lifesteal_mark')) healPlayer(c.dmg * .08, true); } },
  dm_p_02: { kill() { if (ST.souls < 10) { ST.souls++; dirty = true; } restoreMp(PL.mpMax * .03); }, dyn(m, k) { m.spellAtk = (m.spellAtk || 0) + 2.5 * ST.souls * k; } },
  dm_p_03: { dmg() { return PL.hp < PL.hpMax * .6 ? 1.18 : 1; }, hurt(dmg) { return PL.hp < PL.hpMax * .6 ? dmg * .8 : dmg; } },
  dm_p_04: { kill(e) { /* statuses were captured before the hook: spread handled by gu / poison burst */ } },
  bd_p_02: { cast(sk, slot) { if (slot === 'melee' || slot === 'buff') { PL.shield = Math.min(PL.hpMax * .24, (PL.shield || 0) + PL.hpMax * .06); PL.shieldMax = Math.max(PL.shield, PL.shieldMax || 0); } } },
  bd_p_04: { add: { sa: 1 }, hurt(dmg, o, from) { if (!o.dot && from && from.hp != null) damageEnemy(from, dmg * (evil(from) ? .6 : .3), { element: 'holy_zen', noFx: true }); return dmg; } },
  bd_p_05: { flags: { cheatDeath: .5 } },
  ap_p_01: { mods: { dmgDot: 18, pill: 25 } },
  ap_p_03: { flags: { poisonBurst: 1 } },
  ap_p_04: { add: { dotHeal: 18 } },
  ap_p_05: { stacks: { poison: 4 }, mods: { dotCrit: 1, statusMul: 35 } },
  cf_p_02: { dmg(c) { return evil(c.e) ? 1.2 : 1; }, hurt(dmg, o, from) { return evil(from) ? dmg * .82 : dmg; } },
  cf_p_03: { cast(sk) { if (sk.status && (HARD[sk.status] || SOFT[sk.status] || sk.status === 'haoran_suppress')) restoreMp(PL.mpMax * .06); } },
  cf_p_04: { dmg(c) { return vsAny(c.e, 'root', 'silence', 'haoran_suppress') ? 1.28 : 1; } },
  cf_p_05: { dyn(m) { m.spellAtkFlat = (m.spellAtkFlat || 0) + (D.s ? D.s.comprehension : 10) * 1.2; } }
};
// buffs: shield = % of max HP (0 → data-pack shield formula); hpCost = % of CURRENT hp; sa = super-armor level
const BUFF = {
  jw_b_02: { dispel: 1 },
  jw_b_03: { sa: 2 }, jw_b_05: { sa: 2, mods: { dmg: 28, rangeMelee: 20 }, pulse: { every: 2, r: 6.5, st: ['slow'], dmg: 0 } },
  jn_b_01: { heal: 12, mods: { mpRegen: 40 }, dispel: 1 },
  jn_b_02: { shield: 22, add: { kbImmune: 1 } },
  jn_b_04: { mods: { cdr: 18, move: 20, cost: -20 } },
  jn_b_05: { add: { mpRegen: 60 } },
  mo_b_01: { sa: 2 }, mo_b_02: { mods: { cost: -25 }, hot: 2.5, hotMp: 2.5 },
  mo_b_04: { shield: 26, mods: { dmg: 20 } }, mo_b_05: { sa: 3, mods: { dr: 35 }, hot: 3 },
  mu_b_01: { mods: { dmg_poison_yin: 15 }, hit(c) { applyStatus(c.e, 'poison', 1); } },
  mu_b_02: { mods: { move: 35 }, stealth: true }, mu_b_05: { mods: { move: 35, atkSpd: 20, dmg_poison_yin: 30 }, stealth: true },
  mu_b_03: { hpCost: 8, mods: { atkSpd: 30, lifesteal: 18 } },
  mu_b_04: { shield: 20 },
  wg_b_01: { shield: 32 }, wg_b_02: { dispel: 2, hot: 4.5 }, wg_b_05: { shield: 30, mods: { atk: 28, ccImmune: 1 }, hot: 2 },
  wf_b_01: { shield: 24, hurt(dmg, o, from) { if (from && from.hp != null && !o.dot) applyStatus(from, 'frostbite', 2); return dmg; } },
  wf_b_03: { add: { ccImmune: 1 } },
  nd_b_01: { healMp: 22, mods: { cost: -25, mpRegen: 50 } }, nd_b_02: { add: { statusRes: 30 } },
  nd_b_03: { shield: 0, sa: 2, dyn(m) { m.physAtkFlat = (m.physAtkFlat || 0) + (PL.mpMax || 0) * .04; m.spellAtkFlat = (m.spellAtkFlat || 0) + (PL.mpMax || 0) * .04; } },
  nd_b_05: { sa: 2, mods: { allStat: 30 }, tick(dt) { reduceCd('all', .8 * dt); } },
  sw_b_01: { shield: 18 }, sw_b_03: { mods: { crit: 24, pen: 28, cdrSword: 20 } }, sw_b_04: { sa: 2, mods: { dmgSword: 32 }, pulse: { every: 1.2, r: 7, st: ['shock'], dmg: .6 } },
  sw_b_05: { sa: 2, mods: { critDmg: 60 }, flags: { buffVolley: 4 } },
  ta_b_01: { shield: 28, mods: { statusRes: 20 } }, ta_b_03: { mods: { spellAtk: 26, cost: -50 }, hotMp: 3.5 }, ta_b_04: { sa: 2, add: { statusImmune: 1 } },
  ta_b_05: { mods: { dmgSpell: 38, statusMul: 100 } },
  yx_b_02: { sa: 2, shield: 25 }, yx_b_03: { mods: { atkSpd: 35, move: 25, lifestealMelee: 15, def: -10 } }, yx_b_05: { sa: 3, mods: { hp: 40, dmg: 35, ccImmune: 1 } },
  dm_b_01: { hpCost: 8, shield: 30, hurt(dmg, o, from) { if (from && from.hp != null && !o.dot) applyStatus(from, 'bleed', 1); return dmg; } },
  dm_b_03: { hpCost: 15 }, dm_b_04: { sa: 2, pulse: { every: 1, r: 6, st: [], dmg: .6, leech: .5 } }, dm_b_05: { hpCost: 20, sa: 3, mods: { dmg: 48, cdr: 25, lifesteal: 30, ccImmune: 1 } },
  bd_b_02: { sa: 2 }, bd_b_03: { shield: 20, mods: { dmg: 24 } }, bd_b_04: { mods: { dmgDot: 40, statusMul: 40 }, hot: 2.5 }, bd_b_05: { sa: 3, mods: { dr: 40, dmg: 30, ccImmune: 1 } },
  ap_b_01: { heal: 22 }, ap_b_02: { shield: 22 }, ap_b_03: { mods: { dotSpeed: 40, move: 20 } }, ap_b_04: { mods: { spellAtk: 35, cdr: 22, statusMul: 50 } }, ap_b_05: { hot: 5, add: { statusImmune: 1 } },
  cf_b_01: { shield: 24 }, cf_b_02: { add: { cdSpeed: 15 } }, cf_b_04: { sa: 2 }, cf_b_05: { mods: { cdrCap: 10, cdr: 15, allStat: 28 } },
  wg_b_04: { sa: 3 }, wf_b_04: { mods: { cost: -35 } }, wf_b_05: { pulse: { every: 1.5, r: 9, st: ['shock'], dmg: .8 } }
};
// synergies: numerically simple ones implemented; the rest are display-only (XX.combat.synergies() flags `implemented`)
const SYN = {
  syn_01: { dmg(c) { return c.slot === 'melee' && c.sk.element === 'physical' ? 1.14 : 1; }, crit(c) { if (c.slot === 'melee') applyStatus(c.e, 'bleed', 1); } },
  syn_02: { mods: { dmgMartial: 22, cdrMartial: 10 } },
  syn_03: { mods: { projSpeedQi: 20, rangeQi: 20 }, flags: { qiPierce: 1 } },
  syn_04: { hurt(dmg, o, from) { if (!o.dot && saLevel() >= 1 && from && from.hp != null) damageEnemy(from, dmg * .18, { element: 'holy_zen', noFx: true }); return dmg; } },
  syn_05: { kill() { refundCd(.25); } },
  syn_06: { add: { burnDur: 2 }, dmg(c) { return c.sk.element === 'fire' && vsAny(c.e, 'root', 'poison') ? 1.18 : 1; } },
  syn_08: { flags: { metalPen: .2 } },
  syn_09: { hit(c) { if ((c.sk.element === 'water' || c.sk.element === 'ice') && rnd() < .35) applyStatus(c.e, 'armor_break', 1); }, critCh(c) { return c.sk.element !== 'physical' ? 10 : 0; } },
  syn_10: { mods: { heal: 20, shield: 20, mpRegenFlat: 3 } },
  syn_11: { mods: { statusRes: 25 }, cast(sk) { if (sk.element !== ST.lastEl) { ST.lastEl = sk.element; ST.wuxing = Math.min(3, ST.wuxing + 1); ST.wuxingT = 8; dirty = true; } }, tick(dt) { if (ST.wuxing && (ST.wuxingT -= dt) <= 0) { ST.wuxing = 0; dirty = true; } }, dyn(m) { m.dmg = (m.dmg || 0) + 8 * ST.wuxing; } },
  syn_12: { flags: { swordVolley: 1 }, stacks: { sword_wound: 2 } },
  syn_13: { dmg(c) { return c.e.shield > 0 || c.e.elite || c.e.boss ? 1.25 : 1; } },
  syn_14: { hit(c) { if (c.sk.tags && c.sk.tags.includes('sword_intent') && has(c.e, 'shock') && !ST.chainLock) { ST.chainLock = true; const near = queryCircle(c.e.x, c.e.z, 6, null); let n = 0; for (const e of near) if (e !== c.e && n < 2) { n++; damageEnemy(e, c.dmg * .4, { element: 'lightning', noFx: true }); fxBolt(c.e.x, eY(c.e) + 1, c.e.z, e.x, eY(e) + 1, e.z, 'lightning', 1); } ST.chainLock = false; } } },
  syn_15: { mods: { radius: 20, zoneDur: 25 }, tick(dt) { const z = inOwnZone(); if (z !== !!ST.s15) { ST.s15 = z; dirty = true; } }, dyn(m) { if (ST.s15) m.move = (m.move || 0) + 15; } },
  syn_16: { flags: { dashBomb: 1 } },
  syn_17: { mods: { hp: 18 }, dyn(m) { if (PL.buffs.length) m.cdSpeed = (m.cdSpeed || 0) + 25; } },
  syn_18: { mods: { atkSpd: 12 }, hit(c) { if (has(c.e, 'bleed')) healPlayer((PL.hpMax - PL.hp) * .03, true); } },
  syn_19: { mods: { lifestealMul: 25, hpCost: -30 } },
  syn_20: { kill() { healPlayer(PL.hpMax * .08); restoreMp(PL.mpMax * .08); } },
  syn_21: { mods: { dmgDot: 28 } },
  syn_22: { mods: { sa: 1 }, hurt(dmg, o, from) { if (!o.dot && from && from.hp != null && rnd() < .2) { applyStatus(from, 'karma_fire', 1); damageEnemy(from, 1, { kb: 4, noFx: true, silent: true }); } return dmg; } },
  syn_23: { tick(dt) { if ((ST.s23 = (ST.s23 || 0) + dt) < 1) return; ST.s23 = 0; for (const e of XX.enemies) if (alive(e) && has(e, 'karma_fire') && has(e, 'burn')) { damageEnemy(e, D.spellAtk * .6, { element: 'fire', noFx: true }); fxImpact(e.x, eY(e) + 1, e.z, 'fire', 1); } } },
  syn_24: { mods: { dotSpeed: 25, poisonBurstR: 30 } },
  syn_25: { hit(c) { const p = findSt(c.e, 'poison'); if (c.sk.element === 'fire' && p && !c.basic) damageEnemy(c.e, p.power * p.def.value * p.stacks * 2, { element: 'poison_yin', dot: true }); } },
  syn_26: { mods: { ccDur: 25 }, dmg(c) { return c.sk.element !== 'physical' ? 1 + D.s.comprehension * .0065 : 1; } },
  syn_27: { hit(c) { if (c.slot === 'melee' && has(c.e, 'haoran_suppress') && !c.basic) damageEnemy(c.e, D.spellAtk * 1.3, { element: 'holy_zen', noFx: true }); } },
  syn_28: { critCh(c) { return c.sk.element === 'lightning' && vsAny(c.e, 'freeze', 'frostbite') ? 25 : 0; }, hit(c) { if (c.sk.element === 'lightning' && vsAny(c.e, 'freeze', 'frostbite')) applyStatus(c.e, 'armor_break', 1); } },
  syn_29: { mods: { cdrCap: 5 }, cast(sk, slot) { if (slot === 'buff') FLAGS._halfNext = true; } },
  syn_30: { mods: { lifestealMul: 25, hpRegen: 25 } },
  syn_31: { hurt(dmg, o, from) { if (from && from.hp != null && !o.dot) { applyStatus(from, 'frostbite', 2); if (vsAny(from, 'frostbite', 'freeze')) return dmg * .85; } return dmg; } },
  syn_32: { mods: { allStat: 10 } }
};
const EFFECT = {};
function effectOf(sk) {
  let o = EFFECT[sk.id]; if (o) return o;
  const hand = (sk.slot === 'passive' ? PASSIVE : BUFF)[sk.id] || {};
  o = EFFECT[sk.id] = { mods: hand.mods ? Object.assign({}, hand.mods) : parseMods(sk.desc), hand: !!(PASSIVE[sk.id] || BUFF[sk.id]) };
  if (sk.slot === 'buff') parseBuff(sk, o);
  for (const k in hand) if (k !== 'mods' && k !== 'add') o[k] = hand[k];
  if (hand.add) for (const k in hand.add) o.mods[k] = (o.mods[k] || 0) + hand.add[k];
  if (sk.slot === 'buff') {            // qualitative part of the generic status when the prose gave no numbers
    const m = o.mods, st = sk.status, empty = Object.keys(m).length === 0;
    if (st === 'super_armor') { if (!o.sa) o.sa = 2; if (!m.dr) m.dr = DB.status.super_armor.value * 100; }
    else if (st === 'haste' && empty) { m.move = 15; m.atkSpd = 15; }
    else if (st === 'berserk' && empty) { m.dmg = 35; m.def = -15; }
    else if (st === 'stealth') { o.stealth = true; if (!m.move) m.move = 35; }
    else if (st === 'purify') { if (o.dispel == null) o.dispel = 99; if (!o.hot && !o.hotMp && !o.hotMissing && !o.heal && !o.healMp) { o.hot = DB.status.purify.value * 100 / 5; o.hotMp = 1; } }
    else if (st === 'shield_absorb' && o.shield == null) o.shield = 0;
    else if (st === 'poison' && !o.hit) o.hit = c => { applyStatus(c.e, 'poison', 1); };
  }
  return o;
}
function bindHooks(def, k, proc) {
  if (def.flags) for (const f in def.flags) FLAGS[f] = def.flags[f];
  if (def.stacks) for (const s in def.stacks) STACK_BONUS[s] = (STACK_BONUS[s] || 0) + def.stacks[s];
  if (def.dyn) def.dyn(MODS, k);
  if (def.dmg) HOOKS.dmg.push(c => def.dmg(c, k, proc));
  if (def.critCh) HOOKS.critCh.push(c => def.critCh(c, k, proc));
  if (def.critDmg) HOOKS.critDmg.push(c => def.critDmg(c, k, proc));
  if (def.hit) HOOKS.hit.push(c => def.hit(c, k, proc));
  if (def.crit) HOOKS.crit.push(c => def.crit(c, k, proc));
  if (def.kill) HOOKS.kill.push(e => def.kill(e, k, proc));
  if (def.hurt) HOOKS.hurt.push((d, o, from) => def.hurt(d, o, from, k, proc));
  if (def.cast) HOOKS.cast.push((sk, slot) => def.cast(sk, slot, k, proc));
  if (def.tick) HOOKS.tick.push(dt => def.tick(dt, k, proc));
}
// ---- synergies ----
const ACTIVE_SYN = [], GEN_EL = {};
const WUXING = { metal: 1, wood: 1, water: 1, fire: 1, earth: 1 };
const elEq = (a, b) => a === b || (b === 'water' && a === 'ice');
function equippedSkills() {
  const a = [], seen = Object.create(null);
  const RL = RLM();
  for (const s of DB.slots) {
    if (s === 'passive') continue;
    const id = PL.equipped[s], sk = id && DB.skill(id);
    if (sk && !seen[id]) { seen[id] = 1; a.push(sk); }
  }
  for (const id in PL.learned) {
    if (!(PL.learned[id] > 0) || seen[id]) continue;
    const sk = DB.skill(id);
    if (sk && sk.slot === 'passive' && (RL ? RL.meets(sk.req) : PL.lv >= sk.lv)) { seen[id] = 1; a.push(sk); }
  }
  return a;
}
function synActive(sy) {
  const eq = equippedSkills();
  if (sy.id === 'syn_02') { const RL = RLM(); if (RL ? !(RL.state().m.r >= 2 && RL.hasImmortal()) : PL.lv < 20) return false; }   // [realms] 先天+ and 煉氣
  if (sy.elements) { let n = 0; for (const el of sy.elements) { if (!eq.some(s => elEq(s.element, el))) return false; } for (const s of eq) if (sy.elements.some(el => elEq(s.element, el))) n++; return n >= sy.minSlots; }
  if (!sy.tags) return false;
  if (sy.id === 'syn_11') { const set = {}; let n = 0; for (const s of eq) if (WUXING[s.element] && !set[s.element]) { set[s.element] = 1; n++; } return n >= 3; }
  let n = 0; for (const s of eq) if (sy.tags.some(t => s.tags.includes(t))) n++;
  if (n < sy.minSlots) return false;
  if (sy.id === 'syn_15') return true;                                     // "talisman OR array_zone"
  for (const t of sy.tags) if (!eq.some(s => s.tags.includes(t))) return false;
  return true;
}
function genCycle() {
  for (const k in GEN_EL) delete GEN_EL[k];
  const eq = equippedSkills();
  for (const [a, b] of DB.elRules.cycle) if (eq.some(s => s.element === a) && eq.some(s => s.element === b)) GEN_EL[b] = true;
}
function synergies() { if (dirty) recalc(); return DB.synergies.map(sy => ({ id: sy.id, name: sy.name, category: sy.category, condition: sy.condition, effect: sy.effect, active: ACTIVE_SYN.includes(sy), implemented: !!SYN[sy.id] })); }

// ---- buff lifecycle ----
function startBuff(sk, rank) {
  endBuffsOf(sk.id);
  const def = effectOf(sk), k = 1 + sk.rank.potency / 100 * (rank - 1), dur = buffDur(sk, rank);
  const b = { id: sk.id, name: sk.name, el: sk.element, status: sk.status, t: dur, dur, k, def, mods: {}, sa: def.sa || 0, r: sk.shape === 'ring' ? (sk.params.radius || 4) * aoeMul() : 0,
    pulseT: def.pulse ? Math.min(.5, def.pulse.every) : 0, shieldOnly: false, fx: [], sk, rank, hotAcc: 0 };
  for (const key in def.mods) b.mods[key] = def.mods[key] * (def.mods[key] > 0 ? k : 1);
  if (def.hpCost) PL.hp = Math.max(1, PL.hp - PL.hp * def.hpCost / 100 * (1 + mod('hpCost') / 100));
  PL.buffs.push(b);
  recalc();
  if (def.heal) healPlayer(PL.hpMax * def.heal / 100 * k);
  if (def.healMp) restoreMp(PL.mpMax * def.healMp / 100 * k);
  if (def.dispel) dispel(PL, def.dispel >= 99 ? undefined : def.dispel);
  if (def.shield != null) { const amt = def.shield > 0 ? PL.hpMax * def.shield / 100 : PL.mpMax * DB.status.shield_absorb.value + D.spellAtk * 1.2; addShield(amt * k); b.shield = true; }
  if (def.stealth) { PL.stealth = true; }
  XX.emit('buffStart', b);
  try { fxBuffStart(sk, b); } catch (e) { XX.logErr('combat.fxBuff', e); }
  return b;
}
function endBuff(i) {
  const b = PL.buffs[i]; if (!b) return;
  PL.buffs.splice(i, 1);
  for (const p of b.fx) p.dead = true;
  if (b.shield && !PL.buffs.some(x => x.shield)) { if (PL.shield > 0 && FLAGS.shieldNova) { /* reserved */ } PL.shield = 0; }
  if (b.def.stealth && !PL.buffs.some(x => x.def.stealth)) PL.stealth = false;
  dirty = true; XX.emit('buffEnd', b);
}
function endBuffsOf(id) { for (let i = PL.buffs.length - 1; i >= 0; i--) if (PL.buffs[i].id === id) endBuff(i); }
function endAllBuffs() { for (let i = PL.buffs.length - 1; i >= 0; i--) endBuff(i); }
function breakStealth() { PL.stealth = false; for (let i = PL.buffs.length - 1; i >= 0; i--) if (PL.buffs[i].def.stealth) endBuff(i); }
function buffTick(dt) {
  for (let i = PL.buffs.length - 1; i >= 0; i--) {
    const b = PL.buffs[i], def = b.def; b.t -= dt;
    if (def.hot) healPlayer(PL.hpMax * def.hot / 100 * dt * b.k, true);
    if (def.hotMissing) healPlayer((PL.hpMax - PL.hp) * def.hotMissing / 100 * dt * b.k, true);
    if (def.hotMp) restoreMp(PL.mpMax * def.hotMp / 100 * dt * b.k);
    if (def.pulse && (b.pulseT -= dt) <= 0) {
      b.pulseT += def.pulse.every; const pu = def.pulse, r = b.r || pu.r, list = queryCircle(P.x, P.z, r, P.y + 1);
      if (list.length) {
        for (const e of list) { for (const st of pu.st) applyStatus(e, st, 1); if (pu.dmg) { const d = damageEnemy(e, Math.max(D.physAtk, D.spellAtk) * pu.dmg * b.k, { element: b.el, x: P.x, z: P.z }); if (pu.leech) { healPlayer(d * pu.leech, true); restoreMp(d * .1); } } }
        fxBuffPulse(b, r, list);
      }
    }
    if (b.shield && b.def.shield != null && PL.shield <= 0 && Object.keys(b.mods).length === 0 && !def.pulse) { endBuff(i); continue; }
    if (b.t <= 0) endBuff(i);
  }
}
function swordBurst(e) {              // sw_p_02: full sword-wound stacks -> small sword-qi burst
  const list = queryCircle(e.x, e.z, 2.6, null);
  for (const n of list) damageEnemy(n, D.spellAtk * .8 + D.physAtk * .4, { element: 'metal', x: e.x, z: e.z, kb: 1.5, noFx: n !== e });
  fxBurst(e.x, eY(e) + (e.h || 1.6) * .5, e.z, 2.6, 'metal', .9);
}

// ===============================================================================================================
// F. VFX — XX.fx
// ===============================================================================================================
// One blended program, a handful of parametric meshes, a list of short-lived "primitives" drawn in XX.drawFxLate:
//   mode 0 arc (crescent sector)  1 ground disc (陣法 / telegraph / shock ring, follows the terrain)  2 billboard
//   3 beam (camera-facing streak A→B)  4 cylinder (pillar / aura / burst wall)  5 sphere (shield bubble)
//   6 ribbon (projectile trails, dynamic)  7 blade mesh (flying sword)  8 lotus mesh
const PRIMS = [], MAXP = 240;
let PROG = null, G1 = null, G2 = null, BLADE = null, LOTUS = null, RIB = null, fxReady = false, shieldFlash = 0;
const M16 = new Float32Array(16), CR = [1, 0, 0], CU = [0, 1, 0];
const pq = () => (qName === 'low' ? .5 : qName === 'med' ? .8 : qName === 'high' ? 1 : 1.2) * (typeof AQ !== 'undefined' && AQ.lvl >= 2 ? .6 : 1);

const FX_VS = `layout(location=0) in vec3 aPos; layout(location=1) in vec2 aUV;
uniform mat4 xfM; uniform int xfMode; uniform vec4 xfG; uniform float xfBv; uniform vec3 xfP0; uniform vec3 xfP1; uniform vec3 xfCR; uniform vec3 xfCU;
out vec2 vUV; out vec3 vW; out vec3 vN;
void main(){
  vec2 uv=aUV; vec3 w=aPos; vec3 n=vec3(0.,1.,0.);
  if(xfMode==0){float a=(uv.x-.5)*xfG.x; float r=mix(xfG.y,xfG.z,uv.y); w=(xfM*vec4(sin(a)*r, xfG.w*(1.-uv.y)*sin(uv.x*3.14159)+xfBv*(uv.y-.55)*xfG.z, cos(a)*r, 1.)).xyz;}
  else if(xfMode==1){vec2 q=(uv*2.-1.)*xfG.x; float c=cos(xfG.y), s=sin(xfG.y); vec2 xz=xfP0.xz+vec2(c*q.x+s*q.y, -s*q.x+c*q.y); w=vec3(xz.x, max(hgt(xz), xfP0.y)+.07+xfG.z, xz.y);}
  else if(xfMode==2){vec2 q=uv*2.-1.; float c=cos(xfG.z), s=sin(xfG.z); q=vec2(c*q.x-s*q.y, s*q.x+c*q.y)*xfG.xy; w=xfP0+xfCR*q.x+xfCU*q.y;}
  else if(xfMode==3){vec3 d=xfP1-xfP0; vec3 c=xfP0+d*uv.x; vec3 sd=normalize(cross(d, uCam-c)+vec3(1e-5,0.,0.)); w=c+sd*(uv.y-.5)*xfG.x;}
  else if(xfMode==4){float a=uv.x*6.28318+xfG.w*uv.y; float r=mix(xfG.x,xfG.y,uv.y); n=vec3(sin(a),0.,cos(a)); w=xfP0+n*r+vec3(0.,uv.y*xfG.z,0.);}
  else if(xfMode==5){float a=uv.x*6.28318, ph=uv.y*3.14159; n=vec3(sin(ph)*sin(a), cos(ph), sin(ph)*cos(a)); w=xfP0+n*vec3(xfG.x, xfG.x*xfG.y, xfG.x);}
  else if(xfMode==8){vec3 l=aPos; float o=xfG.x; float rho=length(l.xz); l.xz*=mix(.2,1.,o); l.y=l.y*mix(.55,1.,o)+rho*(1.-o)*1.3; w=(xfM*vec4(l,1.)).xyz;}
  else if(xfMode==7){w=(xfM*vec4(aPos,1.)).xyz;}
  vUV=uv; vW=w; vN=n; gl_Position=uVP*vec4(w,1.);
}`;
const FX_FS = `in vec2 vUV; in vec3 vW; in vec3 vN; out vec4 o;
uniform int xfMode; uniform int xfStyle; uniform vec4 xfA; uniform vec4 xfB; uniform vec3 xfC1; uniform vec3 xfC2; uniform vec3 xfC3; uniform float xfOp; uniform float xfSoft; uniform float xfR; uniform float xfHdr; uniform float xfInk;
uniform highp sampler2D uSceneD;
float xfLin(float d){return 2.*.08*5000./(5000.08-(d*2.-1.)*4999.92);}
float xfLine(float x,float c,float w){return smoothstep(w,0.,abs(x-c));}
void main(){
  float t=xfA.x, seed=xfA.y, age=xfA.w; vec2 uv=vUV; vec3 col=xfC2; float a=0.;
  float sd=xfLin(texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r), fd=xfLin(gl_FragCoord.z);
  float vis=xfSoft>0. ? clamp((sd-fd)/xfSoft,0.,1.) : step(fd, sd+.9);
  if(vis<=0.)discard;
  float fin=smoothstep(0.,.08,t), fout=1.-smoothstep(.78,1.,t);
  if(xfMode==0){
    float u=uv.x, v=uv.y; float uu=xfB.x>0.?u:1.-u;
    float wd=pow(max(sin(3.14159*u),0.),.6); float inner=1.-wd*xfB.z; float vv=clamp((v-inner)/max(1e-3,1.-inner),0.,1.);
    float edge=pow(vv,1.5); float rim=smoothstep(.70,.93,vv)*smoothstep(1.,.95,vv);
    float n=fbm(vec2(u*6.-age*1.2, v*3.+seed)); float n2=vnoise(vec2(u*44.+seed, v*5.-age*7.));
    if(xfStyle==1){                       // flying crescent (projectile): steady, flowing
      float fl=.4+.6*xfLine(fract(vv*3.+n*.8),.5,.16); a=(edge*(.35+.6*n2)*fl+rim*1.25)*step(inner,v)*smoothstep(0.,.25,n*.9+vv*.6);
      col=mix(xfC2,xfC1,clamp(rim*1.35+edge*.3,0.,1.))+xfC3*(1.-vv)*.35;
    }else{
      float head=clamp(t/max(xfB.y,.01),0.,1.); head=1.-(1.-head)*(1.-head);
      float lead=smoothstep(head+.03, head-.05, uu); float tail=smoothstep(head-1.1, head-.2, uu);
      float er=smoothstep(.22,1.,t)*1.15;
      float mask=smoothstep(er-.28, er+.08, n*.85+vv*.4+(1.-er)*.25);
      float fl=.35+.65*xfLine(fract(vv*3.+n*.9),.5,.16); a=(edge*edge*(.42+.6*n2)*fl+rim*1.35)*lead*tail*mask*step(inner,v)*(1.-smoothstep(.62,1.,t));
      col=mix(xfC2,xfC1,clamp(rim*1.35+edge*.35,0.,1.))+xfC3*(1.-mask*.8)*(1.-vv)*.7;
    }
  }else if(xfMode==1){
    vec2 q=uv*2.-1.; float r=length(q); if(r>1.)discard; float th=atan(q.x,q.y);
    float lw=clamp(.075/max(xfR,.5),.008,.06);
    if(xfStyle==0||xfStyle==7){
      float rin=clamp(age/.28,0.,1.); rin=1.-pow(1.-rin,3.); float rr=r/max(rin,1e-3); float rot=age*xfB.w;
      if(rr<=1.){
        if(xfStyle==7){
          float dash=step(.35,fract((th+rot*2.)/6.28318*12.));
          a=xfLine(rr,.95,lw*2.2)+xfLine(rr,.80,lw*1.6)*dash+smoothstep(1.,.3,rr)*.05; col=mix(xfC2,xfC1,.4);
        }else{
          float L=xfLine(rr,.975,lw*1.6)+xfLine(rr,.905,lw)+xfLine(rr,.70,lw*1.2)+xfLine(rr,.665,lw*.7);
          float gN=max(xfB.z,4.); float ga=(th+rot)/6.28318*gN; float gi=floor(ga); vec2 gc=vec2(fract(ga),(rr-.725)/.155); float g=0.;
          if(gc.y>0.&&gc.y<1.){vec2 cg=gc*vec2(3.,4.); vec2 cell=floor(cg), cf=fract(cg); float h=hash12(cell+vec2(gi*7.3+floor(seed),3.1));
            float st=h>.42?(h>.72?step(.28,cf.x)*step(cf.x,.72):step(.3,cf.y)*step(cf.y,.7)):0.; g=st*step(.14,gc.x)*step(gc.x,.86);}
          float n=max(xfB.x,3.); float sg=6.28318/n;
          float a1=mod(th-rot*.6,sg)-sg*.5; float poly=xfLine(rr,.64*cos(sg*.5)/cos(a1),lw*1.1);
          float a2=mod(th+rot*.6+sg*.5,sg)-sg*.5; poly+=xfLine(rr,.64*cos(sg*.5)/cos(a2),lw*1.1);
          float k=max(xfB.y,3.); float pa=abs(fract((th+rot*.25)/6.28318*k)-.5)*2.; float pet=.42*(1.-pa*pa*.72);
          float petL=xfLine(rr,pet,lw*1.3)*step(.06,rr);
          float pb=abs(fract((th+rot*.25)/6.28318*k+.5)-.5)*2.; float pet2=.27*(1.-pb*pb*.72); petL+=xfLine(rr,pet2,lw*1.1);
          float fill=smoothstep(pet,pet-.3,rr)*.16+smoothstep(pet2,pet2-.2,rr)*.1;
          float sp=xfLine(abs(fract((th-rot*.6)/6.28318*n)-.5),0.,.012/max(rr,.2))*step(.44,rr)*step(rr,.62)*.45;
          float glow=exp(-rr*rr*3.)*.22+smoothstep(1.,.55,rr)*.05;
          a=(L*1.3+g*.95+poly+petL+sp+fill+glow)*(.86+.14*sin(age*8.+rr*18.));
          col=mix(xfC2,xfC1,clamp(L+petL*.7+poly*.4,0.,1.)*.5); col=mix(col,xfC3,clamp(g*.65+fill*2.,0.,1.));
        }
      }
      a*=fout;
    }else if(xfStyle==1||xfStyle==2||xfStyle==5){   // telegraphs: circle / cone / line (progress = t)
      float m=1.; float bl=0.;
      if(xfStyle==2){float hf=xfB.x; float d=abs(th); m=step(d,hf); bl=xfLine(d,hf,.035/max(r,.15))*step(r,1.);}
      if(xfStyle==5){float hw=xfB.x; m=step(abs(q.x),hw)*step(0.,q.y); bl=xfLine(abs(q.x),hw,lw*2.)*step(0.,q.y); r=q.y; }
      float prog=clamp(t*1.02,0.,1.);
      a=(xfLine(r,.975,lw*2.5)+step(r,prog)*(.20+.08*sin(age*14.))+xfLine(r,prog,lw*3.)*.9+smoothstep(1.,0.,r)*.06)*m+bl*.9;
      a*=smoothstep(0.,.06,t)*(1.-smoothstep(.96,1.,t)); col=mix(xfC2,xfC1,xfLine(r,prog,lw*3.)*.6);
    }else if(xfStyle==3){                 // pool fill (zones): slow swirl
      float n=fbm(q*2.6+vec2(age*.25,-age*.18)+seed); float n2=fbm(q*5.-vec2(age*.3,age*.22)+seed*2.);
      float c=xfLine(n2,.5,.06);
      a=smoothstep(1.,.55,r)*(.16+.42*n*n+c*.35)*fin*fout; col=mix(xfC2,xfC3,n)+xfC1*c*.5;
    }else if(xfStyle==4){                 // shock ring
      float e=1.-(1.-t)*(1.-t); float n=vnoise(vec2(th*6.+seed,age*5.));
      a=(xfLine(r,e*.96,.07)*(.8+.6*n)+xfLine(r,e*.8,.22)*.22+smoothstep(e,0.,r)*.08)*(1.-t)*(1.-t)*1.65; col=mix(xfC2,xfC1,xfLine(r,e*.96,.03));
    }else{                                // 6: flat lotus glow
      float k=xfB.y; float I=0.;
      for(int i=0;i<3;i++){float fi=float(i); float pa=abs(fract((th+age*(.15-.1*fi))/6.28318*k+fi*.5)-.5)*2.; float R=(.95-.27*fi)*(1.-pa*pa*.6); float rr=r/max(fin,1e-3);
        I+=smoothstep(R,R-.5,rr)*.16+xfLine(rr,R,.03)*.8;}
      a=I*fout; col=mix(xfC3,xfC1,smoothstep(.9,.1,r));
    }
  }else if(xfMode==2){
    vec2 q=uv*2.-1.; float r=length(q); float g=exp(-r*r*5.5);
    if(xfStyle==1){float rays=exp(-abs(q.x)*38.)*exp(-abs(q.y)*2.6)+exp(-abs(q.y)*38.)*exp(-abs(q.x)*2.6); a=g*.55+rays*.75+exp(-r*r*40.)*1.05;}
    else if(xfStyle==2){float e=.25+.7*(1.-(1.-t)*(1.-t)); a=xfLine(r,e,.09)*1.25+g*.2;}
    else a=g*.7+exp(-r*r*30.)*.75;
    a*=smoothstep(1.,.7,r)*(xfB.x>0.?fin*fout:(1.-t)*(1.-t)); col=mix(xfC2,xfC1,clamp(a*.7,0.,1.));
  }else if(xfMode==3){
    float u=uv.x; float y=abs(uv.y-.5)*2.;
    if(xfStyle==1){                       // 3-branch fractal lightning
      float st=floor(age*28.);
      float off=(fbm(vec2(u*5.5+seed, st*.37))-.5)*1.45*sin(u*3.14159);
      float yy=abs((uv.y-.5)*2.-off);
      float off2=(fbm(vec2(u*11.+seed*2.1, st*.61))-.5)*1.85*sin(u*3.14159);
      float y2=abs((uv.y-.5)*2.-off2);
      float br=step(.28,u)*step(u,.82);
      float off3=off+(.45+.35*sin(seed))*((u-.28)*1.8)+(vnoise(vec2(u*16.+seed,st*.43))-.5)*.35;
      float y3=abs((uv.y-.5)*2.-off3);
      float mainCore=exp(-yy*yy*190.)*2.2+exp(-yy*yy*12.)*.48;
      float fork=exp(-y2*y2*280.)*.85+exp(-y3*y3*320.)*.65*br;
      a=(mainCore+fork)*(1.-t*t);
      col=mix(xfC2,xfC1,clamp(exp(-yy*yy*150.)+exp(-y2*y2*220.)*.5,0.,1.));
    }else if(xfStyle==3){                 // upright afterimage silhouette
      float body=exp(-y*y*2.6)*smoothstep(0.,.12,u)*smoothstep(1.,.72,u); float n=vnoise(vec2(u*9.-age*3.,seed));
      a=body*(.45+.55*n)*(1.-t)*fin*1.1; col=mix(xfC2,xfC1,exp(-y*y*14.)*.6)+xfC3*(1.-u)*.25;
    }else if(xfStyle==2){                 // falling streak (rain of blades / needles): symmetric taper, bright head at u=1
      float tp=smoothstep(0.,.75,u)*(1.-smoothstep(.96,1.,u)); float head=clamp(t/max(xfB.x,.01),0.,1.);
      float core=exp(-y*y/(.004+.05*tp*tp)); float halo=exp(-y*y*4.)*tp;
      a=(core*1.7*tp+halo*.45)*smoothstep(head+.02,head-.3,u)*smoothstep(head-.9,head-.35,u)*(1.-smoothstep(.75,1.,t)); a*=step(u,head+.02); col=mix(xfC2,xfC1,core);
    }else if(xfStyle==4){                 // energy beam (line_pierce): even width, flowing streaks, soft ends
      float head=clamp(t/max(xfB.x,.01),0.,1.); float ends=smoothstep(0.,.05,u)*smoothstep(head+.01,head-.1,u);
      float n=fbm(vec2(u*14.-age*9., uv.y*3.+seed)); float n2=vnoise(vec2(u*46.-age*30., uv.y*9.+seed));
      float yy=y/(1.-.3*n); float core=exp(-yy*yy*24.); float body=exp(-yy*yy*3.4)*(.3+1.1*n2*n); float eg=xfLine(yy,.6+.12*n,.09)*.55;
      a=(core*1.45+body+eg)*ends*(1.-smoothstep(.55,1.,t)); col=mix(xfC2,xfC1,clamp(core*1.2,0.,1.))+xfC3*eg;
    }else{                                // 0: thrust / sword-qi streak — thin tail, bright head
      float head=clamp(t/max(xfB.x,.01),0.,1.); head=1.-(1.-head)*(1.-head);
      float tp=pow(u,1.4)*(1.-smoothstep(.94,1.,u)); float core=exp(-y*y/(.003+.09*tp*tp)); float halo=exp(-y*y*3.2)*tp;
      float n=vnoise(vec2(u*26.-age*30., uv.y*5.+seed));
      a=(core*1.6*tp+halo*.55*(.5+.8*n))*step(u,head)*smoothstep(0.,.35,u+ (1.-t)*.6-.5*t)*(1.-smoothstep(.5,1.,t)); col=mix(xfC2,xfC1,clamp(core*1.1,0.,1.))+xfC3*halo*.3;
    }
  }else if(xfMode==4){
    float u=uv.x, v=uv.y; vec3 V=normalize(uCam-vW); float fr=abs(dot(normalize(vN),V));
    if(xfStyle==1){                       // aura: rising rings + soft wall
      float ln=xfLine(fract(v*2.5-age*1.1),.5,.09); float st=vnoise(vec2(u*36.+seed, v*2.-age*2.5));
      a=(ln*.7+st*st*.6+.12)*pow(1.-v,1.6)*fin*fout; col=mix(xfC2,xfC1,ln*.6)+xfC3*st*.3;
    }else if(xfStyle==2){                 // burst wall
      float st=vnoise(vec2(u*40.+seed, v*3.-age*6.)); a=pow(1.-v,2.)*(.4+.9*st)*(1.-t)*(1.-t)*1.35; col=mix(xfC2,xfC1,pow(1.-v,4.));
    }else if(xfStyle==3){                 // flame / wind swirl
      float st=fbm(vec2(u*9.+v*3.-age*2.2+seed, v*4.-age*3.)); a=smoothstep(.35,.8,st+(1.-v)*.35)*pow(1.-v,1.3)*fin*fout*.95; col=mix(xfC2,xfC1,smoothstep(.6,.95,st)*(1.-v))+xfC3*v*.4;
    }else{                                // 0: pillar of light
      float st=vnoise(vec2(u*28.+seed, v*2.5-age*5.)); float st2=vnoise(vec2(u*9.-seed, v*1.5-age*2.));
      a=(pow(1.-v,1.5)*(.10+.5*st*st+.16*st2)+pow(1.-v,7.)*.38)*fin*fout; col=mix(xfC2,xfC1,clamp(st*st*.8+pow(1.-v,5.),0.,1.)*.75);
    }
    a*=xfStyle==2 ? .55+.45*(1.-fr) : smoothstep(0.,.75,fr)*(.5+.5*fr);
  }else if(xfMode==5){
    vec3 V=normalize(uCam-vW); float fr=pow(1.-abs(dot(normalize(vN),V)),2.4);
    vec2 hc=uv*vec2(16.,8.); hc.x+=step(1.,mod(floor(hc.y),2.))*.5; vec2 hf=abs(fract(hc)-.5); float hex=smoothstep(.36,.5,max(hf.x,hf.y));
    float sw=xfLine(fract(uv.y*3.-age*.35),.5,.05);
    a=(fr*1.35+hex*(.10+fr*.55)+sw*.18+.04+xfB.x*(.35+.6*hex))*fin*fout; col=mix(xfC2,xfC1,clamp(fr+xfB.x,0.,1.))+xfC3*hex*.3;
  }else if(xfMode==6){
    float u=uv.x; float y=abs(uv.y-.5)*2.; float k=1.-u; float n=vnoise(vec2(u*10.-age*9., seed));
    a=(exp(-y*y*5.)*k*k*.9*(.6+.6*n)+exp(-y*y*70.)*k*1.75); col=mix(xfC2,xfC1,exp(-y*y*22.)*k)+xfC3*u*.3;
  }else if(xfMode==7){
    float u=uv.x; float y=abs(uv.y-.5)*2.; float ridge=exp(-y*y*26.); float edge=smoothstep(.5,1.,y);
    col=mix(xfC2*.85,xfC1,clamp(ridge*.85+edge*.7,0.,1.))*1.4; if(u<.2)col=mix(xfC3,xfC1,.25)*.9; a=1.;
  }else{
    float y=abs(uv.x-.5)*2.; float v=uv.y; float vein=xfLine(fract(y*3.5),.5,.14)*.3*(1.-v); float rim=smoothstep(.55,1.,y)+smoothstep(.7,1.,v)*.7;
    col=mix(xfC3,xfC2,clamp(v*.9,0.,1.)); col=mix(col,xfC1,clamp(rim*.7+vein,0.,1.)); a=(.34+.5*rim+.2*v+vein)*fin*fout;
  }
  a*=xfA.z*vis;
  float aa=xfMode>=7?clamp(a,0.,1.):min(1.-exp(-a*1.35),.94);
  float core=smoothstep(.48,1.25,a);
  float inkFringe=xfInk*smoothstep(.04,.26,a)*(1.-smoothstep(.24,.62,a));
  vec3 outCol=mix(col,col*xfHdr+vec3(.28)*core*xfHdr,core);
  if(xfMode<7)outCol=mix(outCol,xfC2,.16*aa);
  outCol=mix(outCol,vec3(.025,.02,.035),clamp(inkFringe*.75,0.,.72));
  outCol=min(outCol,vec3(5.5));
  o=vec4(outCol*aa, clamp(aa*xfOp+inkFringe*.48,0.,.96));
}`;

function gridMesh(nu, nv) {
  const v = [], quad = (u0, v0, u1, v1) => { v.push(u0, 0, v0, u0, v0, u1, 0, v0, u1, v0, u1, 0, v1, u1, v1, u0, 0, v0, u0, v0, u1, 0, v1, u1, v1, u0, 0, v1, u0, v1); };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) quad(i / nu, j / nv, (i + 1) / nu, (j + 1) / nv);
  return meshOf(v);
}
function meshOf(arr, dyn) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const data = arr instanceof Float32Array ? arr : new Float32Array(arr);
  const vb = buf(data, gl.ARRAY_BUFFER, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
  attr(0, vb, 3, 20, 0); attr(1, vb, 2, 20, 12);
  gl.bindVertexArray(null);
  return { vao, vb, n: data.length / 5, data };
}
function bladeMesh() {                   // slender sword along +Z, length 1; two crossed planes; uv.x along, uv.y across
  const v = [], N = 14, wd = u => u < .13 ? .03 : u < .19 ? .15 : .085 * (1 - Math.pow((u - .19) / .81, 2.6)) + .005;
  for (let pl = 0; pl < 2; pl++) for (let i = 0; i < N; i++) {
    const u0 = i / N, u1 = (i + 1) / N, w0 = wd(u0) * (pl ? .35 : 1), w1 = wd(u1) * (pl ? .35 : 1);
    const P4 = (u, w, s) => pl ? [0, w * s, u, u, s * .5 + .5] : [w * s, 0, u, u, s * .5 + .5];
    v.push(...P4(u0, w0, -1), ...P4(u1, w1, -1), ...P4(u1, w1, 1), ...P4(u0, w0, -1), ...P4(u1, w1, 1), ...P4(u0, w0, 1));
  }
  return meshOf(v);
}
function lotusMesh() {                   // three rings of cupped petals, radius ≈ 1
  const v = [], NS = 6, NW = 4;
  const layers = [[9, 1, .28, 0], [9, .8, .62, .5], [7, .56, 1.02, .25]];
  for (const [cnt, len, tilt, off] of layers) for (let p = 0; p < cnt; p++) {
    const ang = (p + off) / cnt * PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
    const pt = (s, w) => {
      const half = Math.sin(PI * Math.pow(s, .75)) * .3 * len + .01, x = w * half, a = tilt + s * .55;
      const rho = .1 + s * len * Math.cos(a) * 1.0, y = s * len * Math.sin(a) * .85 + .1 * len * w * w * (1 - s) * 2 + .02;
      return [sa * rho + ca * x, y, ca * rho - sa * x, w * .5 + .5, s];
    };
    for (let i = 0; i < NS; i++) for (let j = 0; j < NW; j++) {
      const s0 = i / NS, s1 = (i + 1) / NS, w0 = j / NW * 2 - 1, w1 = (j + 1) / NW * 2 - 1;
      v.push(...pt(s0, w0), ...pt(s1, w0), ...pt(s1, w1), ...pt(s0, w0), ...pt(s1, w1), ...pt(s0, w1));
    }
  }
  return meshOf(v);
}
const RIB_MAX = 40, RIB_V = (TRN - 1) * 6;
function initFx() {
  try {
    PROG = program(FX_VS, FX_FS, 'xxFx');
    G1 = gridMesh(40, 2); G2 = gridMesh(24, 12); BLADE = bladeMesh(); LOTUS = lotusMesh();
    RIB = meshOf(new Float32Array(RIB_MAX * RIB_V * 5), true);
    fxReady = true;
  } catch (e) { XX.logErr('combat.initFx', e); fxReady = false; }
}

// ---- primitives ----
function prim(o) {
  o.t0 = XX.time + (o.delay || 0); o.dead = false; if (o.seed == null) o.seed = rnd() * 100; if (o.a == null) o.a = 1; if (o.dur == null) o.dur = .4;
  if (PRIMS.length >= MAXP) { for (let i = 0; i < PRIMS.length; i++) if (!PRIMS[i].keep) { PRIMS.splice(i, 1); break; } }
  if (PRIMS.length >= MAXP) PRIMS.shift();
  PRIMS.push(o); return o;
}
const colsOf = (o, el) => { const p = typeof el === 'string' ? pal(el) : (el || PAL.physical); o.c1 = o.c1 || p.c1; o.c2 = o.c2 || p.c2; o.c3 = o.c3 || p.c3; return o; };
function setArcM(x, y, z, yaw, tilt) {
  const c = Math.cos(yaw), s = Math.sin(yaw), ct = Math.cos(tilt || 0), st = Math.sin(tilt || 0);
  // columns: X' = X·ct + Y·st, Y' = −X·st + Y·ct, Z ; with X=(c,0,−s), Y=(0,1,0), Z=(s,0,c)
  M16[0] = c * ct; M16[1] = st; M16[2] = -s * ct; M16[3] = 0;
  M16[4] = -c * st; M16[5] = ct; M16[6] = s * st; M16[7] = 0;
  M16[8] = s; M16[9] = 0; M16[10] = c; M16[11] = 0;
  M16[12] = x; M16[13] = y; M16[14] = z; M16[15] = 1; return M16;
}
function setDirM(x, y, z, dx, dy, dz, sw, sl) {   // local +Z → direction (dx,dy,dz), length sl, width sw
  let rx = dz, rz = -dx; const rl = hyp(rx, rz); if (rl < 1e-4) { rx = 1; rz = 0; } else { rx /= rl; rz /= rl; }
  const ux = dy * rz - dz * 0, uy = dz * rx - dx * rz, uz = dx * 0 - dy * rx;
  M16[0] = rx * sw; M16[1] = 0; M16[2] = rz * sw; M16[3] = 0;
  M16[4] = ux * sw; M16[5] = uy * sw; M16[6] = uz * sw; M16[7] = 0;
  M16[8] = dx * sl; M16[9] = dy * sl; M16[10] = dz * sl; M16[11] = 0;
  M16[12] = x; M16[13] = y; M16[14] = z; M16[15] = 1; return M16;
}
const U = n => PROG.u(n);
function drawPrim(p, age, t) {
  let x = p.x, y = p.y, z = p.z;
  if (p.follow) { x = p.follow.x + (p.ox || 0); z = p.follow.z + (p.oz || 0); y = (p.follow.y != null ? p.follow.y : hAt(x, z)) + (p.oy || 0); }
  if (p.vy) y += p.vy * age;
  let g = 1; if (p.g1 != null) { const e = 1 - Math.pow(1 - t, p.gk || 2.5); g = p.g0 + (p.g1 - p.g0) * e; }
  const yaw = (p.yaw || 0) + (p.spin || 0) * age;
  const qv = (XX.atmo && XX.atmo.quality) ? XX.atmo.quality() : (qName === 'low' ? 0 : qName === 'med' ? 1 : qName === 'high' ? 2 : 3);
  const hdrQ = [1.35, 2.0, 2.8, 3.5][qv] || 2.2;
  const baseHdr = p.hdr != null ? p.hdr : (p.mode === 3 && p.style === 1 ? 1.55 : p.mode === 0 ? 1.25 : p.mode === 4 ? 1.2 : 1.05);
  const defInk = qv >= 1 ? (p.mode === 0 ? .72 : (p.mode === 1 && (p.style || 0) === 0) ? .5 : p.mode === 4 ? .42 : 0) : 0;
  const ink = p.ink != null ? (qv >= 1 ? p.ink : 0) : defInk;
  gl.uniform1i(U('xfMode'), p.mode); gl.uniform1i(U('xfStyle'), p.style || 0);
  gl.uniform4f(U('xfA'), t, p.seed, p.a * (p.af ? p.af(t) : 1), age);
  gl.uniform4f(U('xfB'), p.b0 || 0, p.b1 || 0, p.b2 || 0, p.b3 || 0); gl.uniform1f(U('xfBv'), p.cone || 0);
  gl.uniform3fv(U('xfC1'), p.c1); gl.uniform3fv(U('xfC2'), p.c2); gl.uniform3fv(U('xfC3'), p.c3);
  gl.uniform1f(U('xfOp'), p.op != null ? p.op : .7); gl.uniform1f(U('xfSoft'), p.soft != null ? p.soft : .5);
  gl.uniform1f(U('xfHdr'), hdrQ * baseHdr); gl.uniform1f(U('xfInk'), ink);
  let mesh = G1;
  switch (p.mode) {
    case 0: gl.uniformMatrix4fv(U('xfM'), false, setArcM(x, y, z, yaw, p.tilt)); gl.uniform4f(U('xfG'), p.span, p.r0 * g, p.r1 * g, p.bulge || 0); break;
    case 1: gl.uniform3f(U('xfP0'), x, y, z); gl.uniform4f(U('xfG'), p.r1 * g, yaw, p.lift || 0, 0); gl.uniform1f(U('xfR'), p.r1 * g); gl.uniform1f(U('xfSoft'), 0); mesh = G2; break;
    case 2: gl.uniform3f(U('xfP0'), x, y, z); gl.uniform4f(U('xfG'), p.r1 * g, (p.r0 || p.r1) * g, p.roll || 0, 0); break;
    case 3: gl.uniform3f(U('xfP0'), x, y, z); gl.uniform3f(U('xfP1'), p.follow ? x + p.x1 : p.x1, p.follow ? y + p.y1 : p.y1 + (p.vy ? p.vy * age : 0), p.follow ? z + p.z1 : p.z1); gl.uniform4f(U('xfG'), p.w * g, 0, 0, 0); break;
    case 4: gl.uniform3f(U('xfP0'), x, y, z); gl.uniform4f(U('xfG'), p.r0 * g, p.r1 * g, p.h * (p.hg ? g : 1), p.twist || 0); break;
    case 5: gl.uniform3f(U('xfP0'), x, y, z); gl.uniform4f(U('xfG'), p.r1 * g, p.ys || 1, 0, 0); mesh = G2; if (p.shield) gl.uniform4f(U('xfB'), shieldFlash, 0, 0, 0); break;
    case 7: gl.uniformMatrix4fv(U('xfM'), false, setDirM(x, y, z, p.dx, p.dy, p.dz, p.r1, p.r1)); mesh = BLADE; break;
    case 8: gl.uniformMatrix4fv(U('xfM'), false, XX.mat.trs(x, y, z, yaw, p.r1 * g, p.r1 * g * (p.ys || 1), p.r1 * g, M16)); gl.uniform4f(U('xfG'), p.open ? p.open(t) : Math.min(1, t * 3), 0, 0, 0); mesh = LOTUS; break;
  }
  gl.bindVertexArray(mesh.vao); gl.drawArrays(gl.TRIANGLES, 0, mesh.n);
}
const PD = { mode: 0, style: 0, seed: 0, a: 1, c1: null, c2: null, c3: null, op: 0, soft: .5, x: 0, y: 0, z: 0, r0: 0, r1: 0, w: 0, x1: 0, y1: 0, z1: 0, dx: 0, dy: 0, dz: 1, span: 2, tilt: 0, yaw: 0, b0: 0, b1: 0, b2: 0, b3: 0, bulge: 0 };
function drawProj(p) {
  const P3 = pal(p.el), age = p.t, sz = p.size * T.fxScale;
  // trail ribbon
  if (p.tn > 2 && p.rib != null) {
    gl.uniform1i(U('xfMode'), 6); gl.uniform4f(U('xfA'), 0, p.seed, p.dead ? Math.max(0, p.fade / .18) : 1, age); gl.uniform3fv(U('xfC1'), P3.c1); gl.uniform3fv(U('xfC2'), P3.c2); gl.uniform3fv(U('xfC3'), P3.c3);
    gl.uniform1f(U('xfOp'), .6); gl.uniform1f(U('xfSoft'), .5);
    gl.uniform1f(U('xfHdr'), 1.65); gl.uniform1f(U('xfInk'), .25);
    gl.bindVertexArray(RIB.vao); gl.drawArrays(gl.TRIANGLES, p.rib * RIB_V, (p.tn - 1) * 6);
  }
  if (p.dead) return;
  const d = PD; d.c1 = P3.c1; d.c2 = P3.c2; d.c3 = P3.c3; d.seed = p.seed; d.x = p.x; d.y = p.y; d.z = p.z; d.op = .7; d.soft = .5; d.a = 1; d.b0 = 1; d.style = 0; d.hdr = 1.25; d.ink = null;
  if (p.style === 'sword') {
    d.mode = 2; d.style = 1; d.r1 = d.r0 = 1.0 * sz; d.a = .8; drawPrim(d, age, .3);
    d.mode = 7; d.op = .95; d.r1 = 1.9 * sz; d.dx = p.dx; d.dy = p.dy; d.dz = p.dz; d.x = p.x - p.dx * .7 * sz; d.y = p.y - p.dy * .7 * sz; d.z = p.z - p.dz * .7 * sz; d.a = 1; d.hdr = 1.6; drawPrim(d, age, .3);
  } else if (p.style === 'crescent') {
    d.mode = 0; d.style = 1; d.r1 = (p.w * .5 + .35) * sz; d.r0 = d.r1 * .35; d.span = 2.3; d.yaw = Math.atan2(p.dx, p.dz); d.tilt = (p.idx % 2 ? -1 : 1) * (.25 + (p.idx || 0) * .22); d.b0 = 1; d.b2 = .8; d.bulge = 0; d.x = p.x - p.dx * d.r1 * .8; d.z = p.z - p.dz * d.r1 * .8; d.a = 1.1; d.hdr = 1.5; drawPrim(d, age, .3);
  } else if (p.style === 'dart') {
    d.mode = 3; d.style = 0; d.b0 = .01; d.w = .34 * sz; d.x = p.x - p.dx * 1.5; d.y = p.y - p.dy * 1.5; d.z = p.z - p.dz * 1.5; d.x1 = p.x + p.dx * .25; d.y1 = p.y + p.dy * .25; d.z1 = p.z + p.dz * .25; d.a = 1.3; drawPrim(d, age, .2);
  } else if (p.style === 'bolt') {
    const tr = p.trail, k = (Math.min(p.tn, TRN) - 1) * 3;
    d.mode = 3; d.style = 1; d.w = 1.1 * sz; d.x = tr[k]; d.y = tr[k + 1]; d.z = tr[k + 2]; d.x1 = p.x; d.y1 = p.y; d.z1 = p.z; d.a = 1.2; d.hdr = 1.8; drawPrim(d, age, .1);
    d.mode = 2; d.style = 1; d.x = p.x; d.y = p.y; d.z = p.z; d.r1 = d.r0 = .7 * sz; drawPrim(d, age, .3);
  } else {
    d.mode = 2; d.style = p.el === 'holy_zen' || p.el === 'metal' ? 1 : 0; d.r1 = d.r0 = (p.hostile ? .75 : .62) * sz * (1 + .12 * Math.sin(age * 22 + p.seed)); d.a = 1.25; d.b0 = 1; drawPrim(d, age, .3);
    d.c2 = P3.c3; d.r1 = d.r0 = 1.25 * sz; d.a = .35; d.style = 0; drawPrim(d, age, .3);
  }
}
function buildRibbons() {
  let n = 0; const A = RIB.data, cp = S.cam.pos;
  for (const p of PROJ) {
    p.rib = null; if (p.tn < 3 || n >= RIB_MAX) continue;
    p.rib = n; let o = n * RIB_V * 5; const tr = p.trail, cnt = p.tn, wd = (p.style === 'orb' ? .42 : p.style === 'bolt' ? .2 : .3) * p.size;
    let px0 = 0, py0 = 0, pz0 = 0, px1 = 0, py1 = 0, pz1 = 0;
    for (let i = 0; i < cnt; i++) {
      const x = tr[i * 3], y = tr[i * 3 + 1], z = tr[i * 3 + 2], j = i < cnt - 1 ? i + 1 : i, h = i < cnt - 1 ? i : i - 1;
      let tx = tr[h * 3] - tr[j * 3], ty = tr[h * 3 + 1] - tr[j * 3 + 1], tz = tr[h * 3 + 2] - tr[j * 3 + 2];
      const vx = cp[0] - x, vy = cp[1] - y, vz = cp[2] - z;
      let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx; const sl = hyp(sx, sy, sz) || 1; const w = wd * (1 - i / cnt * .6) / sl; sx *= w; sy *= w; sz *= w;
      const ax = x - sx, ay = y - sy, az = z - sz, bx = x + sx, by = y + sy, bz = z + sz, u = i / (cnt - 1);
      if (i > 0) {
        const u0 = (i - 1) / (cnt - 1);
        A[o++] = px0; A[o++] = py0; A[o++] = pz0; A[o++] = u0; A[o++] = 0; A[o++] = px1; A[o++] = py1; A[o++] = pz1; A[o++] = u0; A[o++] = 1; A[o++] = bx; A[o++] = by; A[o++] = bz; A[o++] = u; A[o++] = 1;
        A[o++] = px0; A[o++] = py0; A[o++] = pz0; A[o++] = u0; A[o++] = 0; A[o++] = bx; A[o++] = by; A[o++] = bz; A[o++] = u; A[o++] = 1; A[o++] = ax; A[o++] = ay; A[o++] = az; A[o++] = u; A[o++] = 0;
      }
      px0 = ax; py0 = ay; pz0 = az; px1 = bx; py1 = by; pz1 = bz;
    }
    n++;
  }
  if (n) { gl.bindBuffer(gl.ARRAY_BUFFER, RIB.vb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, A, 0, n * RIB_V * 5); }
}
function combatFx(dt) {
  if (!fxReady) return;
  // expire
  const tn = XX.time;
  for (let i = PRIMS.length - 1; i >= 0; i--) { const p = PRIMS[i]; if (p.dead || tn - p.t0 >= p.dur) PRIMS.splice(i, 1); }
  for (let i = PROJ.length - 1; i >= 0; i--) { const p = PROJ[i]; if (p.dead && (p.fade -= dt) <= 0) PROJ.splice(i, 1); }
  if (shieldFlash > 0) shieldFlash = Math.max(0, shieldFlash - dt * 4);
  if (!PRIMS.length && !PROJ.length) return;
  gl.useProgram(PROG); setCommon(PROG);
  gl.enable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  const cp = S.cam.pos, tx = P.x - cp[0], ty = P.y + 1.3 - cp[1], tz = P.z - cp[2], tl = hyp(tx, ty, tz) || 1, fx = tx / tl, fy = ty / tl, fz = tz / tl;
  let rx = -fz, rz = fx; const rl = hyp(rx, rz) || 1; rx /= rl; rz /= rl;            // right = normalize(cross(f, up)) = (-fz,0,fx)
  CR[0] = rx; CR[1] = 0; CR[2] = rz; CU[0] = -fy * rz * -1 * -1; CU[0] = 0 * fz - rz * fy; CU[1] = rz * fx - rx * fz; CU[2] = rx * fy - 0 * fx;
  gl.uniform3fv(U('xfCR'), CR); gl.uniform3fv(U('xfCU'), CU);
  if (PROJ.length) buildRibbons();
  for (let i = 0; i < PRIMS.length; i++) {
    const p = PRIMS[i], age = tn - p.t0; if (age < 0) continue;
    if (p.upd) p.upd(p, age);
    drawPrim(p, age, age / p.dur);
  }
  for (let i = 0; i < PROJ.length; i++) drawProj(PROJ[i]);
  gl.bindVertexArray(null);
}

// ---- particles (engine pool, budgeted by quality) ----
function sparks(x, y, z, n, col, sp, size, life, kind, grav, up) {
  n = Math.max(1, Math.round(n * pq()));
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.283, e = (rnd() - .3) * 1.4, v = sp * (.4 + rnd() * .8), c = Math.cos(e);
    spawnPart(x, y, z, Math.cos(a) * c * v, Math.sin(e) * v + (up || 0), Math.sin(a) * c * v, col, size * (.6 + rnd() * .8), 1, life * (.6 + rnd() * .7), kind || 5);
    if (grav != null) parts[parts.length - 1].g = grav;
  }
}
function petals(x, y, z, n, r, col) {
  n = Math.max(1, Math.round(n * pq()));
  for (let i = 0; i < n; i++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r; spawnPart(x + Math.cos(a) * d, y + rnd() * 1.4, z + Math.sin(a) * d, Math.cos(a) * (.4 + rnd()), .9 + rnd() * 1.6, Math.sin(a) * (.4 + rnd()), col || (rnd() < .5 ? [1, .78, .92] : [.9, .74, 1]), .028 + rnd() * .022, .6 + rnd() * .3, 1.6 + rnd() * 1.6, 1); }
}
const EL_PART = {                      // element flavour for impacts: [kind, colour, gravity]
  physical: [5, [1, .92, .7], 9], metal: [5, [1, .92, .55], 6], wood: [1, [.5, .95, .5], null], water: [2, [.7, .9, 1], null], fire: [5, [1, .55, .15], -2.5],
  earth: [4, [.75, .58, .35], null], lightning: [5, [.8, .7, 1], 0], ice: [4, [.82, .95, 1], null], poison_yin: [5, [.55, .95, .4], -1.2], holy_zen: [5, [1, .86, .45], -1.5], lilac: [5, [.95, .7, 1], -1], danger: [5, [1, .4, .25], 4]
};
function elSparks(x, y, z, el, n, sp) { const e = EL_PART[el] || EL_PART.physical; sparks(x, y, z, n, e[1], sp, e[0] === 5 ? .035 : .06, e[0] === 5 ? .45 : 1.2, e[0], e[0] === 5 ? e[2] : undefined, e[0] === 5 ? 1 : 2.5); }

// ---- public primitive API (also used by the enemies module) ----
// every call takes {element | c1,c2,c3, dur, a (intensity), delay, follow:{x,y,z}, hdr?, ink?} and returns the primitive (set .dead=true to remove)
FX.arc = o => prim(colsOf({ mode: 0, style: o.style || 0, x: o.x, y: o.y, z: o.z, yaw: o.yaw || 0, tilt: o.tilt || 0, span: (o.angle || 120) * PI / 180, r0: (o.r || 3) * (o.inner != null ? o.inner : .25), r1: o.r || 3,
  op: .88, b0: o.dir === -1 ? -1 : 1, b1: o.sweep || .3, b2: o.thick || .6, cone: o.cone != null ? o.cone : .2, bulge: o.bulge || 0, dur: o.dur || .4, a: o.a || 1, delay: o.delay, follow: o.follow, oy: o.oy, g0: o.g0, g1: o.g1, gk: o.gk, hdr: o.hdr, ink: o.ink, c1: o.c1, c2: o.c2, c3: o.c3 }, o.element));
FX.circle = o => prim(colsOf({ mode: 1, style: o.style || 0, x: o.x, y: o.y != null ? o.y : XX.groundY(o.x, o.z), z: o.z, r1: o.r || 3, yaw: o.yaw || 0, b0: o.sides || 8, b1: o.petals || 8, b2: o.glyphs || Math.round(10 + (o.r || 3) * 3), b3: o.rot != null ? o.rot : .5,
  dur: o.dur || 1.2, a: o.a || 1, delay: o.delay, follow: o.follow, oy: o.oy, keep: o.keep, g0: o.g0, g1: o.g1, gk: o.gk, lift: o.lift, hdr: o.hdr, ink: o.ink, c1: o.c1, c2: o.c2, c3: o.c3 }, o.element));
FX.ring = o => prim(colsOf({ mode: 1, style: 4, x: o.x, y: o.y != null ? o.y : XX.groundY(o.x, o.z), z: o.z, r1: o.r || 3, dur: o.dur || .5, a: o.a || 1, delay: o.delay, follow: o.follow, hdr: o.hdr, ink: o.ink, c1: o.c1, c2: o.c2, c3: o.c3 }, o.element));
FX.glow = o => prim(colsOf({ mode: 2, style: o.style || 0, x: o.x, y: o.y, z: o.z, r1: o.r || 1, r0: o.r || 1, b0: o.steady ? 1 : 0, dur: o.dur || .3, a: o.a || 1, delay: o.delay, follow: o.follow, oy: o.oy, vy: o.vy, g0: o.g0, g1: o.g1, hdr: o.hdr, ink: o.ink, c1: o.c1, c2: o.c2, c3: o.c3 }, o.element));
FX.beam = o => prim(colsOf({ mode: 3, style: o.style || 0, x: o.x0, y: o.y0, z: o.z0, x1: o.x1, y1: o.y1, z1: o.z1, w: o.w || .6, b0: o.sweep || .12, dur: o.dur || .35, a: o.a || 1, delay: o.delay, vy: o.vy, hdr: o.hdr, ink: o.ink, c1: o.c1, c2: o.c2, c3: o.c3 }, o.element));
FX.pillar = o => prim(colsOf({ mode: 4, style: o.style || 0, x: o.x, y: o.y != null ? o.y : XX.groundY(o.x, o.z), z: o.z, r0: o.r || 1, r1: (o.r || 1) * (o.taper != null ? o.taper : .8), h: o.h || 6, twist: o.twist || 0, dur: o.dur || .8, a: o.a || 1, delay: o.delay,
  follow: o.follow, oy: o.oy, keep: o.keep, g0: o.g0, g1: o.g1, gk: o.gk, hg: o.hg, hdr: o.hdr, ink: o.ink, c1: o.c1, c2: o.c2, c3: o.c3 }, o.element));
FX.bubble = o => prim(colsOf({ mode: 5, x: o.x, y: o.y, z: o.z, r1: o.r || 1.2, ys: o.ys || 1.15, dur: o.dur || 1, a: o.a || 1, follow: o.follow, oy: o.oy != null ? o.oy : 1, keep: o.keep, shield: o.shield, hdr: o.hdr, ink: o.ink, c1: o.c1, c2: o.c2, c3: o.c3 }, o.element));
FX.blade = o => prim(colsOf({ mode: 7, x: o.x, y: o.y, z: o.z, dx: o.dx || 0, dy: o.dy || 0, dz: o.dz != null ? o.dz : 1, r1: o.r || 1.6, op: .95, dur: o.dur || .8, a: o.a || 1.2, hdr: o.hdr || 1.8, ink: o.ink || 0, delay: o.delay, follow: o.follow, oy: o.oy, ox: o.ox, oz: o.oz, upd: o.upd, keep: o.keep, c1: o.c1, c2: o.c2, c3: o.c3 }, o.element || 'metal'));
FX.lotus = o => prim(colsOf({ mode: 8, x: o.x, y: o.y != null ? o.y : XX.groundY(o.x, o.z), z: o.z, r1: o.r || 1.4, ys: o.ys || 1, spin: o.spin != null ? o.spin : .5, dur: o.dur || 1.6, a: o.a || 1, delay: o.delay, follow: o.follow, oy: o.oy, keep: o.keep, hdr: o.hdr, ink: o.ink, c1: o.c1, c2: o.c2, c3: o.c3 }, o.element || 'lilac'));
FX.sparks = (x, y, z, el, n, speed) => elSparks(x, y, z, el || 'physical', n || 8, speed || 4);
FX.petals = petals;
FX.burst = (x, y, z, r, el, size) => fxBurst(x, y, z, r || 2, el || 'physical', size || 1);
FX.hitFlash = (x, y, z, el, size) => fxImpact(x, y, z, el || 'physical', size || 1);
FX.bolt = (x0, y0, z0, x1, y1, z1, el, size) => fxBolt(x0, y0, z0, x1, y1, z1, el || 'lightning', size || 1);
// telegraph({shape:'circle'|'cone'|'line', x, z, y?, r, yaw, angle(deg), len, w, dur, element='danger'}) -> {cancel(), prim}
FX.telegraph = o => {
  const sh = o.shape || 'circle', el = o.element && PAL[o.element] ? o.element : 'danger', y = o.y != null ? o.y : hAt(o.x, o.z);
  let p;
  if (sh === 'cone') p = prim(colsOf({ mode: 1, style: 2, x: o.x, y, z: o.z, r1: o.r || 3, yaw: o.yaw || 0, b0: (o.angle || 90) * PI / 360, dur: o.dur || .8, a: o.a || 1.1, follow: o.follow }, el));
  else if (sh === 'line') p = prim(colsOf({ mode: 1, style: 5, x: o.x, y, z: o.z, r1: o.len || 6, yaw: o.yaw || 0, b0: (o.w || 1.5) * .5 / (o.len || 6), dur: o.dur || .8, a: o.a || 1.1, follow: o.follow }, el));
  else p = prim(colsOf({ mode: 1, style: 1, x: o.x, y, z: o.z, r1: o.r || 3, dur: o.dur || .8, a: o.a || 1.1, follow: o.follow }, el));
  const c1 = PAL.danger; if (el !== 'danger') { p.c2 = [(p.c2[0] + c1.c2[0]) * .5, (p.c2[1] + c1.c2[1]) * .5, (p.c2[2] + c1.c2[2]) * .5]; }
  return { prim: p, cancel() { p.dead = true; } };
};
// enemyShot({x,y,z, tx,ty,tz | dx,dy,dz, speed=12, dmg, element, r=.5, homing=false, range=30, kb, status, from, style}) -> projectile (set .dead=true to cancel)
FX.enemyShot = o => {
  let dx = o.dx, dy = o.dy || 0, dz = o.dz;
  if (dx == null) { const tx = o.tx != null ? o.tx : P.x, ty = o.ty != null ? o.ty : P.y + 1, tz = o.tz != null ? o.tz : P.z; dx = tx - o.x; dy = ty - o.y; dz = tz - o.z; }
  const l = hyp(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  const p = { hostile: true, style: o.style || 'orb', el: o.element || 'danger', x: o.x, y: o.y, z: o.z, dx, dy, dz, speed: o.speed || 12, w: (o.r || .5) * 2, range: o.range || 30, dist: 0, t: 0, life: o.life || 6,
    dmg: o.dmg || 0, kb: o.kb || 0, status: o.status || null, from: o.from || null, homing: !!o.homing, turn: o.turn || 1.6, tgt: null, hitSet: null, trail: new Float32Array(TRN * 3), tn: 0, tt: 0, size: o.size || 1, seed: rnd() * 99, dead: false, idx: 0, per: 1, pierce: 0, chain: 0, explode: 0 };
  for (let i = 0; i < TRN; i++) { p.trail[i * 3] = p.x; p.trail[i * 3 + 1] = p.y; p.trail[i * 3 + 2] = p.z; }
  PROJ.push(p); return p;
};

// ---- composites ----
const gr = sk => (1 + (sk.rarityIdx || 0) * .09) * T.fxScale;       // grandeur by rarity
function fxImpact(x, y, z, el, size) {
  FX.glow({ x, y, z, r: .95 * size, element: el, style: 1, dur: .22, a: 1.3 });
  FX.glow({ x, y, z, r: 1.2 * size, element: el, style: 2, dur: .3, a: .8 });
  elSparks(x, y, z, el, 6, 4.5);
}
function fxHit(e, el, crit, heavy) {
  const x = e.x + (rnd() - .5) * .3, y = eY(e) + (e.h || 1.6) * (.45 + rnd() * .25), z = e.z + (rnd() - .5) * .3, k = (crit ? 1.45 : 1) * (heavy ? 1.3 : 1);
  FX.glow({ x, y, z, r: .8 * k, element: el, style: 1, dur: .2, a: 1.2 });
  const a = rnd() * 6.283, l = (.9 + rnd() * .5) * k, dy = (rnd() - .5) * .9;
  FX.beam({ x0: x - Math.cos(a) * l, y0: y - dy, z0: z - Math.sin(a) * l, x1: x + Math.cos(a) * l, y1: y + dy, z1: z + Math.sin(a) * l, w: .32 * k, element: el, style: 0, sweep: .25, dur: .22, a: 1.3 });
  if (crit) FX.glow({ x, y, z, r: 1.5 * k, element: 'lilac', style: 2, dur: .32, a: .9 });
  elSparks(x, y, z, el, crit ? 9 : 5, 4 + (heavy ? 2 : 0));
}
function fxBolt(x0, y0, z0, x1, y1, z1, el, size) {
  FX.beam({ x0, y0, z0, x1, y1, z1, w: 1.45 * size, element: el, style: 1, dur: .28, a: 1.45, hdr: 1.85 });
  FX.glow({ x: x1, y: y1, z: z1, r: 1.1 * size, element: el, style: 1, dur: .28, hdr: 1.7 });
  if (size >= 1.1 && XX.atmo && XX.atmo.shockwave) XX.atmo.shockwave({ x: x1, y: y1, z: z1 }, .16, .45, .32);
}
function fxBurst(x, y, z, r, el, size) {
  const gy = XX.groundY(x, z, y + 1);
  FX.ring({ x, y: gy, z, r: r * 1.2, element: el, dur: .55, a: 1.2, hdr: 1.45 });
  FX.pillar({ x, y: gy, z, r: r * .36, taper: 2.2, h: 1.6 + r * .28, style: 2, element: el, dur: .46, g0: .4, g1: 1.65, a: 1.15, hdr: 1.5 });
  FX.glow({ x, y: y + .2, z, r: r * .95, element: el, dur: .34, a: 1.2, hdr: 1.45 });
  elSparks(x, y, z, el, 10 + r * 2, 3 + r * .8);
  if (r >= 3) {
    rings.push({ x, z, R: 0, str: .9, speed: 18, max: r + 3 });
    if (XX.atmo && XX.atmo.shockwave) XX.atmo.shockwave({ x, y: y + .5, z }, .22, Math.min(1, .35 + r * .07), .42);
  }
}
function fxShatter(e) { const y = eY(e) + (e.h || 1.6) * .5; fxBurst(e.x, y, e.z, 1.8, 'ice', 1); sparks(e.x, y, e.z, 12, [.85, .96, 1], 4, .09, 1.4, 4); }
function fxDeath(e) {
  const y = eY(e), h = e.h || 1.6;
  FX.glow({ x: e.x, y: y + h * .5, z: e.z, r: 1.6 + h * .3, element: 'lilac', dur: .6, a: .8 });
  FX.pillar({ x: e.x, y, z: e.z, r: (e.r || .5) * 1.1, taper: .3, h: h + 2.2, style: 0, element: 'lilac', dur: .9, a: .55 });
  sparks(e.x, y + h * .5, e.z, 14, [.95, .8, 1], 1.4, .04, 1.3, 5, -1.6, .6);
}
const STATUS_EL = { bleed: 'danger', sword_wound: 'metal', armor_break: 'earth', burn: 'fire', frostbite: 'ice', freeze: 'ice', shock: 'lightning', root: 'wood', stun: 'holy_zen', slow: 'earth', silence: 'lightning', blind: 'poison_yin', poison: 'poison_yin', gu_parasite: 'poison_yin', heart_demon: 'poison_yin', karma_fire: 'holy_zen', haoran_suppress: 'holy_zen', lifesteal_mark: 'danger' };
function fxStatus(e, id) {
  const el = STATUS_EL[id] || 'physical', y = eY(e), h = e.h || 1.6, r = e.r || .5, st = findSt(e, id), dur = st ? st.t : 1;
  if (id === 'freeze') { FX.pillar({ follow: e, r: r * 1.5, taper: .55, h: h * 1.15, style: 0, element: 'ice', dur, a: .9 }); FX.bubble({ follow: e, oy: h * .5, r: Math.max(r * 1.6, h * .55), ys: 1.2, element: 'ice', dur, a: .8 }); floatAt(e.x, y + h + .5, e.z, '冰封', PAL.ice.css, 1.1); }
  else if (id === 'stun') { FX.circle({ follow: e, oy: h + .25, r: r * 1.3, style: 7, element: 'holy_zen', dur, a: 1.2, rot: 3, lift: 0 }); floatAt(e.x, y + h + .5, e.z, '震暈', PAL.holy_zen.css, 1.1); }
  else if (id === 'root') { FX.circle({ follow: e, r: r * 2.2, style: 0, sides: 5, petals: 5, element: 'wood', dur, a: .9 }); floatAt(e.x, y + h + .5, e.z, '定身', PAL.wood.css, 1); }
  else { FX.glow({ x: e.x, y: y + h * .6, z: e.z, r: .9, element: el, style: 2, dur: .35, a: .8 }); elSparks(e.x, y + h * .6, e.z, el === 'danger' ? 'danger' : el, 4, 2); }
}
function fxShieldHit() { shieldFlash = 1; }
function fxShieldGain(el) { FX.bubble({ follow: P, r: 1.25, element: el || 'lilac', dur: 1.1, a: 1 }); }
function fxPlayerHurt(el, amount) { if (amount > 0) FX.glow({ x: P.x, y: P.y + 1.1, z: P.z, r: 1.1, element: 'danger', dur: .22, a: .7 }); }
function fxHeal() { FX.pillar({ follow: P, r: .8, taper: .9, h: 2.4, style: 1, element: 'wood', dur: .9, a: .8 }); sparks(P.x, P.y + .4, P.z, 10, [.6, 1, .65], 1, .04, 1.1, 5, -2, .8); }
function fxLevelUp(big) {
  const k = big ? 1.3 : 1;
  FX.lotus({ follow: P, r: 1.25 * k, dur: 2.6, a: .9, hdr: big ? 1.85 : 1.4 });
  FX.circle({ follow: P, r: 2.4 * k, element: 'lilac', dur: 2.6, sides: 8, petals: 8, a: 1.1, hdr: 1.45 });
  FX.pillar({ follow: P, r: .5 * k, taper: .6, h: 9 * k, style: 0, element: big ? 'holy_zen' : 'lilac', dur: 1.9, a: .9, hdr: big ? 2.0 : 1.5 });
  FX.pillar({ follow: P, r: 1.2 * k, taper: 1.1, h: 2.6, style: 1, element: 'lilac', dur: 2.2, a: .6 });
  FX.ring({ x: P.x, y: P.y, z: P.z, r: 5 * k, element: 'lilac', dur: .85, hdr: 1.4 });
  if (XX.atmo) {
    XX.atmo.shockwave && XX.atmo.shockwave({ x: P.x, y: P.y + 1, z: P.z }, big ? .34 : .22, big ? .95 : .55, big ? .65 : .42);
    XX.atmo.flash && XX.atmo.flash(big ? [1, .92, .68] : [.86, .78, 1], big ? .42 : .18, big ? .5 : .28);
  }
  if (big) { FX.ring({ x: P.x, y: P.y, z: P.z, r: 9, element: 'holy_zen', dur: 1.1, delay: .15, a: .95, hdr: 1.8 }); FX.circle({ follow: P, r: 4.2, element: 'holy_zen', style: 7, rot: -1, dur: 2.4, a: .9, hdr: 1.6 }); rings.push({ x: P.x, z: P.z, R: 0, str: 1.6, speed: 16, max: 16 }); }
  petals(P.x, P.y + .2, P.z, big ? 26 : 16, 2.2 * k);
  sparks(P.x, P.y + .5, P.z, 18, [1, .85, 1], 1.6, .04, 1.6, 5, -2.2, 1);
}
function fxBasicSlash(i) {
  const tilt = i === 0 ? -.42 : i === 1 ? .46 : -1.25, B = T.basic;
  FX.arc({ x: P.x, y: P.y + (i === 2 ? 1.25 : 1.05), z: P.z, yaw: P.yaw, r: B.range + (i === 2 ? .5 : .15), angle: i === 2 ? 150 : 165, tilt, dir: i === 1 ? -1 : 1, thick: i === 2 ? .7 : .5, sweep: .28, dur: i === 2 ? .42 : .34,
    c1: PAL.physical.c1, c2: PAL.lilac.c2, c3: PAL.lilac.c3, a: 1.05, bulge: .25 });
}
function fxCastStart(c) {
  const sk = c.sk, el = sk.element, g = gr(sk); c.fx = [];
  if (c.castT >= .2) {
    const w = CH.wristW;
    c.fx.push(FX.glow({ x: w ? w[0] : P.x, y: w ? w[1] : P.y + 1.2, z: w ? w[2] : P.z, r: .5 + c.castT * 1.2, element: el, style: 1, steady: 1, dur: c.castT + .1, a: 1 }));
    c.fx.push(FX.circle({ follow: P, r: 1.2 + c.castT * 1.4, element: el, style: 0, sides: 6, petals: 6, dur: c.castT + .25, a: .8 }));
  }
  if (sk.slot === 'ranged' && (sk.params.targetPoint || sk.shape === 'ground_zone') && c.castT > .05)
    c.fx.push(FX.circle({ x: c.x, y: c.y, z: c.z, r: (sk.params.radius || 3) * aoeMul(), element: el, style: 7, dur: c.castT + .1, a: .9, rot: 1.5 }));
}
const SIDES = { physical: 4, metal: 4, wood: 5, water: 6, fire: 5, earth: 8, lightning: 3, ice: 6, poison_yin: 7, holy_zen: 8 };
function fxArcHit(ctx, i, last) {
  const sk = ctx.sk, el = sk.element, g = gr(sk), r = ctx.r, n = ctx.n;
  const sgn = i % 2 ? -1 : 1, tilt = n === 1 ? -.42 : sgn * (.36 + .2 * (i % 3)) + (last && n >= 3 ? -.95 * sgn : 0);
  const rh = 1 + (sk.rarityIdx || 0) * .28;
  const y = P.y + 1.05, base = { x: P.x, y, z: P.z, yaw: ctx.yaw, r: r * 1.02, angle: Math.min(330, ctx.ang * 1.08), tilt, dir: sgn, element: el, thick: .55 + sk.rarityIdx * .04, dur: .4 + (last ? .08 : 0), a: 1.15 * Math.min(1.3, g), bulge: .3, hdr: rh, ink: .72 };
  if (ctx.ranged) { base.g0 = .3; base.g1 = 1; base.gk = 2; base.dur = .5; base.sweep = .12; base.thick = .42; }
  FX.arc(base);
  if (sk.rarityIdx >= 1 || last) FX.arc(Object.assign({}, base, { r: r * 1.12, tilt: tilt + .08 * sgn, thick: .28, a: .75, delay: .035, c2: pal(el).c3, c1: pal(el).c1, c3: pal(el).c2, hdr: rh * 1.1 }));
  if (last && (sk.rarityIdx >= 3 || sk.kb >= 5)) {
    FX.arc(Object.assign({}, base, { r: r * 1.25, tilt: -tilt * .6, dir: -sgn, thick: .75, a: 1.15, delay: .06, dur: .55, hdr: rh * 1.2 }));
    FX.ring({ x: P.x + Math.sin(ctx.yaw) * r * .55, y: P.y, z: P.z + Math.cos(ctx.yaw) * r * .55, r: r * .9, element: el, dur: .55, hdr: rh });
    if (XX.atmo && XX.atmo.shockwave) XX.atmo.shockwave({ x: P.x + Math.sin(ctx.yaw) * r * .45, y, z: P.z + Math.cos(ctx.yaw) * r * .45 }, .2, .55, .36);
  }
  const fx = Math.sin(ctx.yaw), fz = Math.cos(ctx.yaw);
  elSparks(P.x + fx * r * .7, y, P.z + fz * r * .7, el, 5 + sk.rarityIdx, 3.5);
  if (isAsc(sk) && last) FX.beam({ x0: P.x + fx, y0: y, z0: P.z + fz, x1: P.x + fx * (r + 4), y1: y, z1: P.z + fz * (r + 4), w: 1.1, element: el, dur: .4, a: 1.2, hdr: rh * 1.2 });
}
function fxCircleStart(ctx, dur) {
  const sk = ctx.sk, el = sk.element, o = { r: ctx.r, element: el, sides: SIDES[el] || 6, petals: sk.rarityIdx >= 3 ? 12 : 8, dur: dur + .35, a: 1.05 };
  if (ctx.follow) o.follow = P; else { o.x = ctx.x; o.y = ctx.y; o.z = ctx.z; }
  FX.circle(o);
  if (sk.rarityIdx >= 3) FX.circle(Object.assign({}, o, { r: ctx.r * 1.28, style: 7, rot: -1.2, a: .8 }));
}
function rain(x, y, z, r, el, n, h, style, w) {
  n = Math.max(2, Math.round(n * (.6 + .4 * pq())));
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r * .85, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, lean = (rnd() - .5) * 1.2, dl = rnd() * .16;
    FX.beam({ x0: px + lean, y0: y + h, z0: pz + lean * .6, x1: px, y1: y + .05, z1: pz, w: w || .45, element: el, style: style == null ? 2 : style, sweep: .32, dur: .42, delay: dl, a: 1.25 });
    FX.glow({ x: px, y: y + .15, z: pz, r: .55, element: el, style: 2, dur: .28, delay: dl + .12, a: .8 });
  }
}
function fxCircleHit(ctx, i, last) {
  const sk = ctx.sk, el = sk.element, g = gr(sk), r = ctx.r, x = ctx.x, y = ctx.y, z = ctx.z;
  FX.ring({ x, y, z, r: r * (1.02 + (last ? .12 : 0)), element: el, dur: .45, a: last ? 1.2 : .85 });
  if (ctx.tp) {
    if (el === 'lightning') { for (let k = 0; k < 2 + (last ? 2 : 0); k++) { const a = rnd() * 6.283, d = rnd() * r * .7; fxBolt(x + Math.cos(a) * d + (rnd() - .5) * 3, y + 11, z + Math.sin(a) * d, x + Math.cos(a) * d, y + .1, z + Math.sin(a) * d, el, 1.2 * g); } }
    else rain(x, y, z, r, el, 5 + sk.rarityIdx, 7 + rnd() * 2, 2, el === 'ice' || el === 'metal' ? .38 : .6);
    elSparks(x, y + .4, z, el, 8, 3 + r * .4);
  } else {
    FX.pillar({ x, y, z, r: r * .55, taper: 1.9, h: 1.2 + r * .22, style: 2, element: el, dur: .38, g0: .35, g1: 1.15, a: .95 });
    const sgn = i % 2 ? -1 : 1;
    FX.arc({ x, y: y + .9 + .25 * (i % 3), z, yaw: P.yaw + i * 2.1, r: r * .98, angle: 300, tilt: sgn * .12, dir: sgn, element: el, thick: .4, dur: .42, a: 1, sweep: .45 });
    elSparks(x, y + .8, z, el, 7, 3 + r * .5);
  }
  if (last && (sk.rarityIdx >= 2 || sk.kb >= 5)) {
    const rh = 1.2 + (sk.rarityIdx || 0) * .3;
    FX.pillar({ x, y, z, r: Math.min(1.1, r * .16), taper: .5, h: 8 + r * .8, style: 0, element: el, dur: .75, a: 1.3 * Math.min(1.25, g), hdr: rh });
    FX.pillar({ x, y, z, r: Math.min(2.4, r * .34), taper: .75, h: 5 + r * .5, style: 0, element: el, dur: .7, a: .65, hdr: rh * .85 });
    FX.glow({ x, y: y + 1.2, z, r: r * 1.1, element: el, dur: .4, a: 1.15, hdr: rh });
    if (XX.atmo && XX.atmo.shockwave) XX.atmo.shockwave({ x, y: y + .8, z }, Math.min(.35, .18 + r * .02), Math.min(.95, .45 + (sk.rarityIdx || 0) * .1), .48);
  }
}
function fxDash(d) {
  const sk = d.sk, el = sk.element, P3 = pal(el);
  const sx = Math.cos(d.yaw), sz = -Math.sin(d.yaw), ex = (d.x1 - d.x0) / d.d, ez = (d.z1 - d.z0) / d.d;
  const y = P.y, bx = d.x0 - ex * .6, bz = d.z0 - ez * .6, tx = d.x1 + ex * 1.2, tz = d.z1 + ez * 1.2;
  FX.beam({ x0: bx, y0: y + 1.1, z0: bz, x1: tx, y1: y + 1.1, z1: tz, w: 1.25, element: el, style: 0, sweep: .22, dur: .48, a: 1.25 });
  FX.beam({ x0: bx + sx * .45, y0: y + .7, z0: bz + sz * .45, x1: tx + sx * .2, y1: y + .75, z1: tz + sz * .2, w: .45, style: 0, sweep: .26, dur: .42, a: .9, c1: P3.c1, c2: P3.c3, c3: P3.c2 });
  FX.beam({ x0: bx - sx * .45, y0: y + 1.5, z0: bz - sz * .45, x1: tx - sx * .2, y1: y + 1.45, z1: tz - sz * .2, w: .45, style: 0, sweep: .26, dur: .42, a: .9, c1: P3.c1, c2: P3.c3, c3: P3.c2 });
  const n = 3 + (d.d > 5 ? 1 : 0);                                         // afterimages along the path
  for (let i = 0; i < n; i++) { const k = (i + .3) / n, px = lerp(d.x0, d.x1, k), pz = lerp(d.z0, d.z1, k), gy = XX.groundY(px, pz, y + 1.5);
    FX.beam({ x0: px, y0: gy + .05, z0: pz, x1: px + ex * .25, y1: gy + 1.75, z1: pz + ez * .25, w: .8, style: 3, dur: .5, delay: k * d.dur, a: .95 - i * .1, c1: PAL.lilac.c1, c2: i % 2 ? PAL.lilac.c2 : P3.c2, c3: PAL.lilac.c3 }); }
  FX.ring({ x: d.x0, y, z: d.z0, r: 1.6, element: el, dur: .4, a: .8 });
}
function fxDashHit(d, i, last, list) {
  const sk = d.sk, el = sk.element, mx = (d.x0 + d.x1) * .5, mz = (d.z0 + d.z1) * .5, sgn = i % 2 ? -1 : 1;
  const cx = list.length ? list[0].x : mx, cz = list.length ? list[0].z : mz;
  FX.arc({ x: cx, y: P.y + 1.1, z: cz, yaw: d.yaw + sgn * (.9 + i * .5), r: 2.2 + sk.rarityIdx * .15, angle: 200, tilt: sgn * (.5 + .25 * i), dir: sgn, element: el, thick: .5, dur: .36, a: 1.1, inner: .1, sweep: .25 });
  if (last) FX.glow({ x: cx, y: P.y + 1.1, z: cz, r: 1.8, element: el, style: 1, dur: .3 });
}
function fxLine(ctx) {
  const sk = ctx.sk, el = sk.element, g = gr(sk), y = ctx.y, P3 = pal(el);
  FX.beam({ x0: ctx.x0, y0: y, z0: ctx.z0, x1: ctx.x1, y1: y, z1: ctx.z1, w: Math.max(1.1, ctx.w * 2.3) * g, element: el, style: 4, sweep: .14, dur: .6, a: 1.2 });
  const fx = Math.sin(ctx.yaw), fz = Math.cos(ctx.yaw), n = Math.min(5, Math.round(ctx.len / 3.2));
  for (let i = 1; i <= n; i++) { const k = i / (n + .5), px = lerp(ctx.x0, ctx.x1, k), pz = lerp(ctx.z0, ctx.z1, k);
    FX.glow({ x: px, y, z: pz, r: Math.max(.8, ctx.w * 1.1) * (.9 + .15 * i), element: el, style: 2, dur: .42, delay: k * .14, a: .8 }); }
  FX.glow({ x: ctx.x1, y, z: ctx.z1, r: 1.3 * g, element: el, style: 1, dur: .35, delay: .1 });
  FX.glow({ x: ctx.x0 + fx * .3, y, z: ctx.z0 + fz * .3, r: 1 * g, element: el, style: 1, dur: .25 });
  if (el === 'lightning') fxBolt(ctx.x0, y, ctx.z0, ctx.x1, y, ctx.z1, el, 1.4);
}
function fxLinePulse(ctx, i) { FX.beam({ x0: ctx.x0, y0: ctx.y, z0: ctx.z0, x1: ctx.x1, y1: ctx.y, z1: ctx.z1, w: ctx.w * (1.1 + .15 * i), element: ctx.sk.element, style: 0, sweep: .1, dur: .3, a: .9 }); }
function fxMuzzle(o) { FX.glow({ x: o.x, y: o.y, z: o.z, r: .6 * o.size, element: o.el, style: 1, dur: .18, a: 1 }); }
function fxZoneStart(zn) {
  const sk = zn.sk, el = sk.element, dur = zn.dur + .3;
  zn.fx = [
    FX.circle({ x: zn.x, y: zn.y, z: zn.z, r: zn.r, element: el, sides: SIDES[el] || 6, petals: sk.rarityIdx >= 3 ? 12 : 8, dur, a: 1.1, rot: .45 }),
    prim(colsOf({ mode: 1, style: 3, x: zn.x, y: zn.y, z: zn.z, r1: zn.r, dur, a: 1, lift: -.02 }, el))
  ];
  if (sk.rarityIdx >= 2) FX.circle({ x: zn.x, y: zn.y, z: zn.z, r: zn.r * 1.22, element: el, style: 7, rot: -1, dur, a: .8 });
  if (sk.rarityIdx >= 4) FX.pillar({ x: zn.x, y: zn.y, z: zn.z, r: zn.r * .95, taper: 1, h: 2.2, style: 1, element: el, dur, a: .55 });
}
function fxZonePulse(z, last) {
  const sk = z.sk, el = sk.element, x = z.x, y = z.y, zz = z.z, r = z.r, g = gr(sk);
  FX.ring({ x, y, z: zz, r: r * .98, element: el, dur: .5, a: .6 });
  if (el === 'lightning') { for (let k = 0; k < 2; k++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r * .8; fxBolt(x + Math.cos(a) * d + (rnd() - .5) * 2, y + 10, zz + Math.sin(a) * d, x + Math.cos(a) * d, y + .1, zz + Math.sin(a) * d, el, 1.1 * g); } }
  else if (el === 'fire') { for (let k = 0; k < 3; k++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r * .8; FX.pillar({ x: x + Math.cos(a) * d, y, z: zz + Math.sin(a) * d, r: .55, taper: .25, h: 2.6 + rnd() * 1.6, style: 3, element: el, dur: .7, a: 1.1, delay: k * .06 }); } }
  else if (el === 'poison_yin' || el === 'wood' || el === 'water') { for (let k = 0; k < 2; k++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r * .7; FX.pillar({ x: x + Math.cos(a) * d, y, z: zz + Math.sin(a) * d, r: .9, taper: 1.5, h: 1.8, style: 3, element: el, dur: .9, a: .7, twist: 2 }); } }
  else rain(x, y, zz, r, el, 4 + sk.rarityIdx, 8, 2, el === 'earth' ? .8 : .4);
  elSparks(x + (rnd() - .5) * r, y + .5, zz + (rnd() - .5) * r, el, 6, 3);
  if (last) { FX.pillar({ x, y, z: zz, r: Math.min(1.4, r * .2), taper: .5, h: 7 + r * .5, style: 0, element: el, dur: .7, a: 1.1 }); FX.ring({ x, y, z: zz, r: r * 1.25, element: el, dur: .6, a: 1.1 }); }
}
function fxBuffStart(sk, b) {
  const el = sk.element, g = gr(sk), dur = b.dur, st = sk.status;
  // signature: a lilac-pink lotus blooms under the caster, petals rise
  FX.lotus({ follow: P, r: 1.25 * g, dur: 1.7, a: .85 });
  FX.pillar({ follow: P, r: .85, taper: 1.15, h: 2.8, style: 1, element: el, dur: 1.3, a: .5 });
  FX.glow({ follow: P, oy: 1.1, r: 1.5 * g, element: 'lilac', dur: .5, a: .4 });
  FX.ring({ x: P.x, y: P.y, z: P.z, r: 2.4 * g, element: el, dur: .55 });
  petals(P.x, P.y + .1, P.z, 12 + sk.rarityIdx * 3, 1.3);
  b.fx.push(FX.circle({ follow: P, r: 1.05, style: 7, element: el, dur, a: .9, rot: 1.2, keep: true }));
  if (b.r > 0) b.fx.push(FX.circle({ follow: P, r: b.r, element: el, sides: SIDES[el] || 6, petals: 8, dur, a: .85, rot: .35, keep: true }));
  if (b.shield) b.fx.push(FX.bubble({ follow: P, r: 1.15, element: el, dur, a: .9, keep: true, shield: true }));
  if (st === 'super_armor') b.fx.push(FX.pillar({ follow: P, r: .75, taper: .95, h: 2.3, style: 1, element: el === 'physical' ? 'holy_zen' : el, dur, a: .45, keep: true }));
  else if (st === 'berserk') b.fx.push(FX.pillar({ follow: P, r: .6, taper: .3, h: 2.6, style: 3, element: el === 'physical' ? 'fire' : el, dur, a: .6, keep: true }));
  else if (st === 'haste') b.fx.push(FX.pillar({ follow: P, r: .7, taper: .9, h: 1.5, style: 3, element: el, dur, a: .4, twist: 3, keep: true }));
  else if (st === 'purify') b.fx.push(FX.pillar({ follow: P, r: .7, taper: .8, h: 2.2, style: 1, element: el === 'physical' ? 'wood' : el, dur, a: .4, keep: true }));
  if (sk.rarityIdx >= 3) FX.pillar({ follow: P, r: 1.1, taper: .6, h: 8, style: 0, element: el, dur: 1.2, a: .9 });
}
function fxBuffPulse(b, r, list) {
  FX.ring({ x: P.x, y: P.y, z: P.z, r, element: b.el, dur: .5, a: .8 });
  for (let i = 0; i < list.length && i < 4; i++) { const e = list[i]; fxImpact(e.x, eY(e) + (e.h || 1.6) * .5, e.z, b.el, .8); }
}

// ===============================================================================================================
// G. TICK, INPUT, DEBUG, INIT
// ===============================================================================================================
function combatTick(dt, raw) {
  if (XX.state === 'title') return;
  if (dirty) recalc();
  if (PL.dead) { PL.deathT = (PL.deathT || 0) + (raw || 0); if (T.autoRespawn && PL.deathT >= T.respawnDelay) respawn(); return; }
  if (!(dt > 0)) return;
  if (PL.invuln > 0) PL.invuln = Math.max(0, PL.invuln - dt);
  if (PL.hp < PL.hpMax) PL.hp = Math.min(PL.hpMax, PL.hp + D.hpRegen * dt);
  if (PL.mp < PL.mpMax) PL.mp = Math.min(PL.mpMax, PL.mp + D.mpRegen * dt);
  if (PL.sp < PL.spMax) PL.sp = Math.min(PL.spMax, PL.sp + D.spRegen * dt);     // [realms] 靈力
  for (let i = HOTS.length - 1; i >= 0; i--) { const h = HOTS[i]; h.t -= dt; if (h.hp) healPlayer(h.hp * dt, true); if (h.mp) restoreMp(h.mp * dt); if (h.t <= 0) HOTS.splice(i, 1); }
  if (CAST) {
    if (PL.cc && !CAST.fired) cancelCast(true);
    else { CAST.t += dt; if (!CAST.fired && CAST.t >= CAST.castT) fireCast(); if (CAST && CAST.t >= CAST.castT + CAST.recT) CAST = null; }
  }
  if (DASH) dashTick(dt);
  for (let i = 0; i < QUEUE.length; i++) { const q = QUEUE[i]; if (XX.time >= q.t) { QUEUE.splice(i--, 1); try { q.fn(q.a, q.b); } catch (e) { XX.logErr('combat.queue', e); } } }
  if (PROJ.length) projTick(dt);
  if (ZONES.length) zoneTick(dt);
  if (PL.buffs.length) buffTick(dt);
  for (let i = 0; i < HOOKS.tick.length; i++) HOOKS.tick[i](dt);
  if (PL.statuses.length) tickStatusList(PL, dt, true);
  const E = XX.enemies, kd = Math.exp(-T.kbDecay * dt);
  for (let i = 0; i < E.length; i++) {
    const e = E[i]; if (!e || e.alive === false) continue;
    if (e.statuses && e.statuses.length) tickStatusList(e, dt, false);
    if (e.kvx || e.kvz) { e.x += e.kvx * dt; e.z += e.kvz * dt; e.kvx *= kd; e.kvz *= kd; if (Math.abs(e.kvx) + Math.abs(e.kvz) < .05) e.kvx = e.kvz = 0; }
  }
  if (buffer && !CAST && !DASH) { const b = buffer; buffer = null; if (XX.time <= b.t) cast(b.slot, b.ev); }
  if (P.atk > 0 && P.atkHit && D.atkSpd > 0) P.atk = Math.max(0, P.atk - dt * Math.min(1, D.atkSpd / 100));
  if ((saveT -= raw || dt) <= 0) { saveT = 15; saveNow(); }
}

// ---- test dummies (verification only; never spawned in normal play) ----
const DUMMIES = [];
let dummyProg = null, dummyMesh = null, dummyHook = false;
function dummies(n, o) {
  o = o || {}; n = n == null ? 3 : n;
  for (const d of DUMMIES) { d.alive = false; d.hp = 0; d.dead = true; const i = XX.enemies.indexOf(d); if (i >= 0) XX.enemies.splice(i, 1); }
  DUMMIES.length = 0;
  const dist = o.dist || 4.5, lv = o.lv || PL.lv, hp = o.hp || Math.round(400 + lv * 260);
  const at = Array.isArray(o.at) ? o.at : null; if (at) n = Math.min(n, at.length);      // [XX town] at: [{x,z,yaw}] fixed posts
  for (let i = 0; i < n; i++) {
    const a = P.yaw + (n > 1 ? (i / (n - 1) - .5) * (o.spread != null ? o.spread : 1.3) : 0), dd = dist + (i % 2) * (o.stagger != null ? o.stagger : 1.2);
    const x = at ? +at[i].x : P.x + Math.sin(a) * dd, z = at ? +at[i].z : P.z + Math.cos(a) * dd, yw = at ? (at[i].yaw != null ? +at[i].yaw : 0) : a + PI;
    const d = { id: 'dummy' + i, type: 'dummy', name: o.name || '木人樁', lv, x, y: XX.groundY(x, z), z, yaw: yw, keep: !!o.keep, noMap: !!o.keep, r: .5, h: 1.8, hp, hpMax: hp, alive: true, elite: !!o.elite, boss: !!o.boss, statuses: [], element: o.element || null, def: o.def, mdef: o.mdef, dummy: true, immortal: !!o.immortal };
    if (o.immortal) d.onHit = function () { if (this.hp < this.hpMax * .2) this.hp = this.hpMax; };
    refreshFlags(d); DUMMIES.push(d); XX.enemies.push(d);
  }
  if (!dummyHook) {
    dummyHook = true;
    XX.targets.push(function xxDummyTargets() { return DUMMIES; });
    XX.reg('draw', drawDummies, 'combatDummies');
    XX.on('enemyKilled', e => { if (e.dummy) { gainExp(e.exp || 0); } });
  }
  return DUMMIES;
}
function clearDummies() { for (const d of DUMMIES) { d.alive = false; d.hp = 0; d.dead = true; const i = XX.enemies.indexOf(d); if (i >= 0) XX.enemies.splice(i, 1); } DUMMIES.length = 0; }
function drawDummies(refl) {
  if (!DUMMIES.length) return;
  if (!dummyProg) {
    const VS = `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; uniform mat4 xdM; out vec3 vW; out vec3 vN;
      void main(){vec4 w=xdM*vec4(aPos,1.); vW=w.xyz; vN=mat3(xdM)*aNor; gl_Position=uVP*w;}`;
    const FS = `in vec3 vW; in vec3 vN; out vec4 o; uniform vec3 xdC; uniform float xdF;
      void main(){ if(vW.y<uClipY)discard; vec3 N=normalize(vN); if(!gl_FrontFacing)N=-N; float toon=smoothstep(-.1,.3,dot(N,uL));
        vec3 c=xdC*(vec3(.74,.76,.84)*(.85+.15*N.y)+vec3(.5,.46,.38)*toon); c=mix(c,vec3(1.,.95,.9),xdF); o=vec4(fog(c,vW),1.);}`;
    dummyProg = program(VS, FS, 'xxDummy');
    const v = [], seg = 10, ring = (y, r) => { const a = []; for (let i = 0; i <= seg; i++) { const t = i / seg * PI * 2; a.push([Math.sin(t) * r, y, Math.cos(t) * r, Math.sin(t), 0, Math.cos(t)]); } return a; };
    const prof = [[0, .34], [.12, .3], [.9, .24], [1.25, .3], [1.38, .16], [1.48, .2], [1.66, .24], [1.8, .12], [1.82, 0]];
    for (let k = 0; k < prof.length - 1; k++) { const A = ring(prof[k][0], prof[k][1]), B = ring(prof[k + 1][0], prof[k + 1][1]); for (let i = 0; i < seg; i++) v.push(...A[i], ...B[i], ...B[i + 1], ...A[i], ...B[i + 1], ...A[i + 1]); }
    const arm = (x0, x1, y, t) => { const q = [[x0, y - t, -t], [x1, y - t, -t], [x1, y + t, -t], [x0, y + t, -t], [x0, y - t, t], [x1, y - t, t], [x1, y + t, t], [x0, y + t, t]]; const f = [[0, 1, 2, 3, 0, 0, -1], [5, 4, 7, 6, 0, 0, 1], [3, 2, 6, 7, 0, 1, 0], [0, 4, 5, 1, 0, -1, 0]]; for (const [a, b, c, d, nx, ny, nz] of f) for (const i of [a, b, c, a, c, d]) v.push(...q[i], nx, ny, nz); };
    arm(-.75, .75, 1.2, .07);
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const vb = buf(new Float32Array(v)); attr(0, vb, 3, 24, 0); attr(1, vb, 3, 24, 12); gl.bindVertexArray(null);
    dummyMesh = { vao, n: v.length / 6 };
  }
  gl.useProgram(dummyProg); setCommon(dummyProg); gl.bindVertexArray(dummyMesh.vao);
  for (const d of DUMMIES) {
    if (!d.alive && XX.time - d.deadT > .5) continue;
    if (!XX.sphereVisible(d.x, d.y + 1, d.z, 2)) continue;
    d.y = XX.groundY(d.x, d.z, d.y + 1);
    const f = clamp(1 - (XX.time - (d.hitT || -9)) / .18, 0, 1), fr = d.frozen ? 1 : 0;
    gl.uniformMatrix4fv(dummyProg.u('xdM'), false, XX.mat.trs(d.x, d.y, d.z, d.yaw + Math.sin((XX.time - (d.hitT || -9)) * 30) * f * .25, d.elite ? 1.25 : 1, undefined, undefined, M16));
    gl.uniform3f(dummyProg.u('xdC'), lerp(.8, .55, fr), lerp(.62, .78, fr), lerp(.42, .98, fr)); gl.uniform1f(dummyProg.u('xdF'), f * .6);
    gl.drawArrays(gl.TRIANGLES, 0, dummyMesh.n);
  }
}
// ---- debug helpers ----
Object.assign(XX.debug, {
  dummies,
  setLevel,
  // give('sw_m_02'[, rank]) — learn + equip a skill regardless of requirements
  give(id, rank) { const sk = DB.skill(id); if (!sk) return false; PL.learned[id] = clamp(rank || PL.learned[id] || 1, 1, 5); if (sk.slot === 'buff') endBuffsOf(PL.equipped.buff); PL.equipped[sk.slot] = id; delete CD[id]; recalc(); XX.emit('equipChanged', sk.slot, id); return true; },
  preset(id) { const p = DB.presets.find(x => x.id === id) || DB.presets[id | 0]; if (!p) return false; for (const k of STAT_IDS) PL.alloc[k] = 0; setLevel(p.lv); let pts = PL.statPts; const tot = STAT_IDS.reduce((s, k) => s + p.stats[k], 0) || 1;
    for (const k of STAT_IDS) { const n = Math.floor(pts * p.stats[k] / tot); PL.alloc[k] = n; PL.statPts -= n; } for (const s of DB.slots) XX.debug.give(p.equipped[s], 1); recalc(); PL.hp = PL.hpMax; PL.mp = PL.mpMax; return p.name; },
  resetCd() { for (const k in CD) delete CD[k]; PL.mp = PL.mpMax; if (PL.spMax > 0) PL.sp = PL.spMax; },
  newChar() { endAllBuffs(); cancelCast(false); DASH = null; XX.lockMove('xxDash', false); newChar(); PL._init = false; recalc(); saveNow(); },
  combat() { return { lv: PL.lv, exp: PL.exp, hp: Math.round(PL.hp), hpMax: PL.hpMax, mp: Math.round(PL.mp), mpMax: PL.mpMax, shield: PL.shield | 0, stats: Object.assign({}, PL.stats), d: JSON.parse(JSON.stringify(D)), mods: Object.assign({}, MODS),
    equipped: Object.assign({}, PL.equipped), buffs: PL.buffs.map(b => b.id + ':' + b.t.toFixed(1)), syn: ACTIVE_SYN.map(s => s.id), prims: PRIMS.length, proj: PROJ.length, zones: ZONES.length, cast: CAST ? CAST.sk.id : null }; },
  fxCount: () => PRIMS.length
});

// [integration] falling into the cloud sea (world module teleports the player back and emits 'cloudRescue'): a non-lethal toll
XX.on('cloudRescue', () => { if (PL.dead || !(T.fallPenalty > 0)) return; const loss = Math.min(PL.hp - 1, PL.hpMax * T.fallPenalty); if (loss > 0) { PL.hp -= loss; floatAt(P.x, P.y + 1.7, P.z, '-' + Math.round(loss), '#ff8a70', 1); } });

// ---- public API ----
Object.assign(C, {
  cast, basicAttack, castState, cancelCast: () => cancelCast(false),
  damageEnemy, damagePlayer, healPlayer, restoreMp, addShield, applyStatus, removeStatus, dispel, hasStatus: has,
  gainExp, expToNext, addStones, fxLevelUp: big => fxLevelUp(!!big), recalc, usePill,
  canLearn, learn, canRankUp, rankUp, equip, allocateStat, respec, skillInfo, synergies, rankOf,
  computeHit, preview(id, e, o) { const sk = id === 'basic' ? BASIC_SK : DB.skill(id); if (!sk) return null; const dmg = computeHit(sk, (o && o.rank) || rankOf(sk.id) || 1, e, o || { crit: false }); return Object.assign({ dmg }, PART); },
  query: { circle: (x, z, r, y) => queryCircle(x, z, r, y), cone: (x, z, yaw, r, angleDeg, y) => queryCone(x, z, yaw, r, angleDeg, y), line: (x0, z0, x1, z1, w, y) => queryLine(x0, z0, x1, z1, w, y), nearest: queryNearest },
  pickTarget, enemyStrike, respawn, save: saveNow, load() { endAllBuffs(); const ok = loadSave(); recalc(); return ok; }, effectOf: id => { const sk = DB.skill(id); return sk ? effectOf(sk) : null; },
  isCasting: () => !!(CAST || DASH), casting: () => CAST, derived: () => { if (dirty) recalc(); return D; }, mods: () => MODS,
  palette: PAL, elementColor: el => pal(el).css, quickPill, quickPillInfo,
  dummies, clearDummies, dummyList: () => DUMMIES
});
// accessor (Object.assign would copy the getter's value): the HUD sets it false and owns the revive button
Object.defineProperty(C, 'autoRespawn', { get() { return T.autoRespawn; }, set(v) { T.autoRespawn = !!v; }, enumerable: true, configurable: true });
XX.bind('melee', e => { cast('melee', e); });
XX.bind('ranged', e => { cast('ranged', e); });
XX.bind('buff', e => { cast('buff', e); });
XX.keyMap.pill = XX.keyMap.pill || ['Digit1'];
XX.bind('pill', () => { quickPill(); });
XX.on('dodged', () => { if (FLAGS.dodgeCd) reduceCd('melee', FLAGS.dodgeCd); });
XX.on('state', s => { if (s === 'play' && PL.dead && !T.autoRespawn) { /* the HUD calls XX.combat.respawn() */ } });

loadSave();
recalc();
XX.onReady(initFx, 'combatInitFx');
XX.reg('tick', combatTick, 'combatTick');
XX.reg('drawFxLate', combatFx, 'combatFx');
