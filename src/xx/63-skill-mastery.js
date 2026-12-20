// 63-skill-mastery.js — 武學底蘊（技能習得常駐加成）
// Every learned skill (ranks 1..5) permanently grants passive foundation bonuses even when NOT equipped.
// Zero save schema change: derived 100% dynamically from PL.learned.
// Excluded automatically from #dev (NN >= 10).
(() => {
  'use strict';
  const XX = window.XX;
  if (!XX || !XX.game) return;
  const DB = XX.DB, C = XX.combat, PL = XX.player;
  if (!DB || !C || !PL) return;

  // ---- rarity-scaled curves (Option A): [base at rank 1, perRank delta for ranks 2..5] ----
  // rarityIdx: 0凡 1靈 2玄 3地 4天 5仙傳
  const RAR_WPN    = [[3, 1],    [4, 1],    [5, 1],    [5, 1.5],  [6, 1.5],  [7, 1.5]];
  const RAR_ELEM   = [[2, 0.75], [2.5, 0.75],[3, 1],   [3.5, 1],  [4, 1.25], [5, 1.5]];
  const RAR_CORE   = [[1.5, 0.5],[2, 0.5],  [2.5, 0.75],[3, 0.75],[3.5, 1],  [4, 1.25]];
  const RAR_HIGH   = [[0.5, 0.25],[0.75,0.25],[1, 0.25],[1, 0.4], [1.25,0.5],[1.5, 0.5]];
  const RAR_SUB    = [[0.5, 0.2],[0.75,0.2],[1, 0.25], [1, 0.3],  [1.25,0.4],[1.5, 0.5]];
  const RAR_SUB_HI = [[0.3, 0.1],[0.4, 0.1],[0.5, 0.15],[0.6, 0.2],[0.8, 0.2],[1, 0.25]];
  const RAR_CDMG   = [[1.5, 0.5],[2, 0.6],  [2.5, 0.8],[3, 1],    [4, 1.2],  [5, 1.5]];

  // ---- soft-cap thresholds T (100% up to T, 50% efficiency above T, hard cap 1.5*T) ----
  const CAPS = {
    wpnAtk_sword: 60, wpnAtk_sabre: 60, wpnAtk_spear: 60, wpnAtk_fist: 60,
    wpnSatk_sword: 60,
    physAtk: 60, spellAtk: 60, hp: 60, mp: 60, def: 60, pdef: 60, mdef: 60,
    dmgRanged: 50, dmgMelee: 50, dmgSpell: 50, dmgSword: 50,
    crit: 15, cdr: 15, move: 15, dr: 15, dodge: 15,
    lifesteal: 8,
    critDmg: 40, pen: 40, atkSpd: 40, cast: 40, hpRegen: 40, mpRegen: 40,
    buffDur: 40, statusRes: 40, statusChance: 40, exp: 40
  };
  const capOf = key => CAPS[key] != null ? CAPS[key] : (key.startsWith('dmg_') ? 50 : 40);
  function softCap(key, raw) {
    const T = capOf(key);
    if (raw <= T) return raw;
    return Math.min(T * 1.5, T + (raw - T) * 0.5);
  }

  // ---- labels ----
  const WPN_NAME = { sword: '劍', sabre: '刀', spear: '長兵', fist: '拳爪' };
  const ELEM_NAME = {
    physical: '物理', metal: '金系', wood: '木系', water: '水系', fire: '火系',
    earth: '土系', ice: '冰系', lightning: '雷系', holy_zen: '佛光', poison_yin: '陰毒'
  };
  const LABELS = {
    wpnAtk_sword: '持劍外攻', wpnSatk_sword: '持劍術攻',
    wpnAtk_sabre: '持刀外攻', wpnAtk_spear: '持長兵外攻', wpnAtk_fist: '拳爪外攻',
    physAtk: '外功攻擊', spellAtk: '術法攻擊',
    hp: '氣血上限', mp: '氣海上限', def: '雙防', pdef: '外功防禦', mdef: '術法防禦',
    hpRegen: '氣血回復', mpRegen: '回氣速度',
    crit: '暴擊率', critDmg: '暴擊傷害', cdr: '冷卻縮減', cast: '施法速度',
    atkSpd: '攻擊速度', move: '移動速度', dodge: '閃避率', pen: '破甲',
    statusChance: '異常強度', statusRes: '異常抗性', buffDur: '增益延長',
    exp: '修為獲取', dr: '傷害減免', lifesteal: '氣血汲取',
    dmgRanged: '遠程傷害', dmgMelee: '近戰傷害', dmgSpell: '術法傷害', dmgSword: '劍技傷害'
  };
  const labelOf = key => {
    if (LABELS[key]) return LABELS[key];
    if (key.startsWith('dmg_')) return (ELEM_NAME[key.slice(4)] || key.slice(4)) + '傷害';
    return key;
  };
  const rIdx = sk => Math.max(0, Math.min(5, sk.rarityIdx | 0));
  const round2 = n => Math.round(n * 100) / 100;
  const fmtPct = n => {
    const v = round2(n);
    return (v >= 0 ? '+' : '') + (Math.abs(v % 1) < 1e-6 ? v.toFixed(0) : Math.abs((v * 10) % 1) < 1e-6 ? v.toFixed(1) : v.toFixed(2)) + '%';
  };

  function hashInt(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0);
  }

  function currentWeapon() {
    const RL = XX.realm;
    if (RL && typeof RL.weaponType === 'function') return RL.weaponType();
    const tl = XX.townLife, id = tl && tl.state && tl.state.gear && tl.state.gear.blade && tl.state.gear.blade.id;
    if (!id || id === 'eq_wp_10') return 'fist';
    if (id === 'eq_wp_01') return 'sabre';
    if (id === 'eq_wp_12') return 'spear';
    return 'sword';
  }

  // ---- 280-skill classifier ----
  function classify(sk) {
    const f = sk.faction || '', br = sk.branch || '', nm = sk.name || '', tags = sk.tags || [];
    if (sk.id === 'jw_m_01') return 'sabre';
    if (f === 'sect_sword' || tags.includes('sword_intent') || /劍/.test(nm) || /劍/.test(br)) return 'sword';
    if (/血刀|快刀/.test(br) || /刀/.test(nm)) return 'sabre';
    if (/長兵/.test(br) || /[槍棍矛杖杵]/.test(nm)) return 'spear';
    if (/暗器|機關|唐門/.test(br)) return 'hidden';
    if (f === 'jianghu_neigong' || /輕功|身法/.test(br)) return 'body_neigong';
    if (f === 'wuxing_gwe' || f === 'wuxing_wfle') return 'elem';
    if (/掌|爪|體修/.test(br) || /[拳掌指爪手]/.test(nm)) return 'fist';
    return 'sect_spell';
  }

  // ---- precompute static blueprint per skill (once on load) ----
  const SPEC = Object.create(null);

  function mk(key, pair, cond, scale) {
    const k = scale == null ? 1 : scale;
    return { key, base: round2(pair[0] * k), perRank: round2(pair[1] * k), cond: cond || null };
  }

  function buildSpec(sk) {
    const cat = classify(sk), ri = rIdx(sk), h = hashInt(sk.id || sk.name || '');
    const entries = [];
    const el = sk.element && sk.element !== 'physical' ? sk.element : null;

    if (cat === 'sword') {
      entries.push(mk('wpnAtk_sword', RAR_WPN[ri], 'sword'));
      if (sk.faction === 'sect_sword' || sk.tier >= 4) {
        entries.push(mk('wpnSatk_sword', RAR_WPN[ri], 'sword', 0.8));
      }
      entries.push((h & 1) ? mk('critDmg', RAR_CDMG[ri], null, 0.75) : mk('pen', RAR_SUB[ri], null, 1.2));
    } else if (cat === 'sabre') {
      entries.push(mk('wpnAtk_sabre', RAR_WPN[ri], 'sabre'));
      entries.push((h & 1) ? mk('critDmg', RAR_CDMG[ri], null, 0.85) : mk('pen', RAR_SUB[ri], null, 1.25));
    } else if (cat === 'spear') {
      entries.push(mk('wpnAtk_spear', RAR_WPN[ri], 'spear'));
      entries.push((h & 1) ? mk('hp', RAR_SUB[ri], null, 1.4) : mk('pen', RAR_SUB[ri], null, 1.2));
    } else if (cat === 'fist') {
      entries.push(mk('wpnAtk_fist', RAR_WPN[ri], 'fist'));
      entries.push((h & 1) ? mk('hp', RAR_SUB[ri], null, 1.4) : mk('pdef', RAR_SUB[ri], null, 1.3));
    } else if (cat === 'hidden') {
      entries.push(mk('dmgRanged', RAR_ELEM[ri], null));
      entries.push((h & 1) ? mk('crit', RAR_SUB_HI[ri], null) : mk('atkSpd', RAR_SUB[ri], null));
    } else if (cat === 'body_neigong') {
      const primPool = /輕功|身法/.test(sk.branch || '') ? ['move', 'dodge'] : ['hp', 'mp'];
      const pKey = primPool[h % primPool.length];
      entries.push(mk(pKey, (pKey === 'move' || pKey === 'dodge') ? RAR_HIGH[ri] : RAR_CORE[ri], null));
      const secPool = ['hpRegen', 'mpRegen', 'cdr'];
      const sKey = secPool[(h >>> 2) % secPool.length];
      entries.push(mk(sKey, sKey === 'cdr' ? RAR_SUB_HI[ri] : RAR_SUB[ri], null));
    } else if (cat === 'elem') {
      entries.push(mk(el ? 'dmg_' + el : 'dmgSpell', RAR_ELEM[ri], null));
      entries.push((h & 1) ? mk('spellAtk', RAR_CORE[ri], null, 0.6) : mk('statusChance', RAR_SUB[ri], null, 1.1));
    } else {
      // sect_spell: tailored by faction + slot
      const f = sk.faction || '';
      if (f === 'sect_buddhist') {
        entries.push(mk((h & 1) ? 'dr' : 'mdef', (h & 1) ? RAR_HIGH[ri] : RAR_CORE[ri], null));
        entries.push(mk((h & 2) ? 'hp' : 'statusRes', RAR_SUB[ri], null, 1.2));
      } else if (f === 'sect_demon') {
        entries.push(mk((h % 3 === 0) ? 'lifesteal' : (sk.slot === 'melee' ? 'physAtk' : 'spellAtk'), (h % 3 === 0) ? RAR_HIGH[ri] : RAR_CORE[ri], null, (h % 3 === 0) ? 0.6 : 1));
        entries.push(mk((h & 1) ? 'critDmg' : 'pen', (h & 1) ? RAR_CDMG[ri] : RAR_SUB[ri], null, (h & 1) ? 0.65 : 1));
      } else if (f === 'sect_alchemy_poison') {
        entries.push(mk(el ? 'dmg_' + el : 'statusChance', RAR_ELEM[ri], null, 0.9));
        entries.push(mk((h & 1) ? 'mpRegen' : 'statusChance', RAR_SUB[ri], null, 1.1));
      } else if (f === 'sect_talisman_array') {
        entries.push(mk((h & 1) ? 'buffDur' : 'spellAtk', RAR_CORE[ri], null, 0.9));
        entries.push(mk('cdr', RAR_SUB_HI[ri], null));
      } else if (f === 'sect_yaoxiu') {
        entries.push(mk((h & 1) ? 'hp' : 'physAtk', RAR_CORE[ri], null));
        entries.push(mk((h & 2) ? 'atkSpd' : 'pdef', RAR_SUB[ri], null));
      } else if (f === 'sect_confucian') {
        entries.push(mk((h & 1) ? 'spellAtk' : 'exp', RAR_CORE[ri], null, (h & 1) ? 0.9 : 0.8));
        entries.push(mk((h & 2) ? 'statusRes' : 'mpRegen', RAR_SUB[ri], null));
      } else if (f === 'immortal_neidan') {
        entries.push(mk((h & 1) ? 'mp' : 'spellAtk', RAR_CORE[ri], null));
        entries.push(mk((h & 2) ? 'mpRegen' : 'cast', RAR_SUB[ri], null));
      } else if (f === 'martial_unorthodox') {
        entries.push(mk((h & 1) ? 'physAtk' : 'critDmg', (h & 1) ? RAR_CORE[ri] : RAR_CDMG[ri], null));
        entries.push(mk((h & 2) ? 'pen' : 'crit', (h & 2) ? RAR_SUB[ri] : RAR_SUB_HI[ri], null));
      } else {
        // martial_orthodox and fallback
        entries.push(mk((sk.slot === 'ranged' || sk.slot === 'buff') ? 'spellAtk' : 'physAtk', RAR_CORE[ri], null));
        entries.push(mk((h & 1) ? 'pdef' : 'hp', RAR_SUB[ri], null, 1.2));
      }
    }
    return { cat, entries };
  }

  for (const sk of DB.skills || []) {
    SPEC[sk.id] = buildSpec(sk);
  }

  // ---- compute per-skill mastery view ----
  function forSkill(id, rankOverride) {
    const sk = DB.skill ? DB.skill(id) : DB.skillById && DB.skillById[id];
    const sp = SPEC[id];
    if (!sk || !sp) return null;
    const rank = rankOverride != null ? (rankOverride | 0) : (PL.learned && PL.learned[id] | 0);
    const maxR = sk.maxRank || 5;
    const wpn = currentWeapon();
    const entries = sp.entries.map(e => {
      const value = rank > 0 ? round2(e.base + e.perRank * (rank - 1)) : 0;
      const maxValue = round2(e.base + e.perRank * (maxR - 1));
      const active = !e.cond || e.cond === wpn;
      return {
        key: e.key, label: labelOf(e.key),
        base: e.base, perRank: e.perRank,
        value, maxValue,
        cond: e.cond, condText: e.cond ? '持' + (WPN_NAME[e.cond] || e.cond) + '生效' : '',
        active
      };
    });
    return { id, category: sp.cat, rank, maxRank: maxR, weapon: wpn, entries };
  }

  // ---- aggregate raw totals across all learned skills ----
  function aggregate() {
    const raw = Object.create(null);
    const condByKey = Object.create(null);
    let learnedCount = 0, totalRanks = 0;
    const learned = PL.learned || {};
    for (const id in learned) {
      const r = learned[id] | 0;
      if (r <= 0) continue;
      const sp = SPEC[id];
      if (!sp) continue;
      learnedCount++;
      totalRanks += r;
      for (const e of sp.entries) {
        const val = e.base + e.perRank * (r - 1);
        raw[e.key] = (raw[e.key] || 0) + val;
        if (e.cond) condByKey[e.key] = e.cond;
      }
    }
    return { raw, condByKey, learnedCount, totalRanks };
  }

  // ---- mod source registered into XX.combat.modSources ----
  const OUT = {};
  function mods() {
    for (const k in OUT) delete OUT[k];
    const wpn = currentWeapon();
    const { raw, condByKey } = aggregate();
    for (const key in raw) {
      const cond = condByKey[key] || null;
      if (cond && cond !== wpn) continue;
      const val = softCap(key, raw[key]);
      if (key.startsWith('wpnAtk_')) OUT.physAtk = (OUT.physAtk || 0) + val;
      else if (key.startsWith('wpnSatk_')) OUT.spellAtk = (OUT.spellAtk || 0) + val;
      else OUT[key] = (OUT[key] || 0) + val;
    }
    return OUT;
  }
  if (Array.isArray(C.modSources)) C.modSources.push(mods);

  function summary() {
    const wpn = currentWeapon();
    const { raw, condByKey, learnedCount, totalRanks } = aggregate();
    const items = [];
    for (const key in raw) {
      const cond = condByKey[key] || null;
      const rVal = round2(raw[key]);
      const cap = capOf(key);
      const val = round2(softCap(key, rVal));
      items.push({
        key, label: labelOf(key),
        raw: rVal, value: val, cap, hardCap: cap * 1.5,
        capped: rVal > cap, hardCapped: rVal >= cap * 1.5 - 1e-6,
        cond, condText: cond ? '持' + (WPN_NAME[cond] || cond) : '',
        active: !cond || cond === wpn
      });
    }
    items.sort((a, b) => (b.active - a.active) || (a.cond ? -1 : 1) - (b.cond ? -1 : 1) || b.value - a.value);
    return {
      weapon: wpn, weaponName: WPN_NAME[wpn] || wpn,
      learnedCount, totalRanks, items
    };
  }

  function toastText(id, rank) {
    const m = forSkill(id, rank);
    if (!m || !m.entries.length) return '';
    const e = m.entries[0];
    const delta = rank > 1 ? e.perRank : e.base;
    return '常駐 ' + e.label + ' ' + fmtPct(delta) + (rank > 1 ? '（累計 ' + fmtPct(e.value) + '）' : '');
  }

  XX.mastery = {
    forSkill, summary, mods, classify, softCap, capOf,
    labelOf, fmtPct, toastText, currentWeapon, WPN_NAME,
    count: Object.keys(SPEC).length
  };
  // Ensure initial recalc picks up mastery bonuses immediately for loaded saves
  try { if (C.recalc) C.recalc(); } catch (e) { XX.logErr('mastery.init', e); }
})();
