#!/usr/bin/env node
// tools/gen-data.mjs — data pack (data/json/*.json) -> src/xx/20-data.js  (XX.DB)
//   node tools/gen-data.mjs [--check]
// Emits compact positional rows that are decoded into plain objects at load. Only gameplay fields are kept
// (description for tooltips; never the visual prompts / lore). The JSON files are read as data only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/json', f), 'utf8'));
const num = v => { const n = +(+v).toFixed(4); return Number.isFinite(n) ? n : 0; };
const trim = a => { a = a.slice(); while (a.length && (a[a.length - 1] === 0 || a[a.length - 1] === '' || a[a.length - 1] == null)) a.pop(); return a; };

const skills = J('skills_catalog.json').skills;
const AF = J('attributes_formulas.json');
const levels = J('realms_levels.json');
const FT = J('factions_trees.json');
const syn = J('synergies.json');
const presets = J('build_presets.json');
const pills = J('pills_catalog.json');

const STATS = AF.primary_stats.map(s => s.stat_id);                 // vitality,strength,spirit,agility,perception,comprehension
const ELS = AF.elements.map(e => e.element_id);
const STATUS = AF.status_effects.map(s => s.status_id);
const RAR = ['凡階', '靈階', '玄階', '地階', '天階', '仙傳'];
const RES = ['none', 'inner_qi', 'spirit_mana', 'hp_and_mana'];
const SHAPES = ['none', 'arc_cone', 'circle_aoe', 'dash_strike', 'line_pierce', 'projectile', 'multi_projectile', 'homing', 'ground_zone', 'ring', 'self_aura'];
const PKEYS = {
  none: [], self_aura: [],
  arc_cone: ['angle_deg', 'radius_m'],
  circle_aoe: ['radius_m', 'target_point'],
  dash_strike: ['dash_m', 'width_m', 'explode_radius_m'],
  line_pierce: ['length_m', 'width_m', 'explode_radius_m'],
  projectile: ['speed_mps', 'width_m', 'pierce_count', 'explode_radius_m'],
  multi_projectile: ['count', 'spread_deg', 'speed_mps'],
  homing: ['speed_mps', 'count', 'crit_bonus_pct', 'chain_count', 'chain_radius_m', 'ignore_obstacle'],
  ground_zone: ['radius_m', 'tick_sec'],
  ring: ['radius_m']
};
const PNAMES = {
  angle_deg: 'angle', radius_m: 'radius', target_point: 'targetPoint', dash_m: 'dash', width_m: 'width', explode_radius_m: 'explode',
  length_m: 'length', speed_mps: 'speed', pierce_count: 'pierce', count: 'count', spread_deg: 'spread', crit_bonus_pct: 'critBonus',
  chain_count: 'chain', chain_radius_m: 'chainRadius', ignore_obstacle: 'ignoreObstacle', tick_sec: 'tick'
};
const RKEYS = {
  melee: ['damage_mult_per_rank', 'status_chance_per_rank'], ranged: ['damage_mult_per_rank', 'status_chance_per_rank'],
  passive: ['stat_bonus_per_rank_pct', 'proc_chance_per_rank_pct'], buff: ['buff_potency_per_rank_pct', 'duration_per_rank_sec']
};
const tagSet = []; for (const s of skills) for (const t of s.synergy_tags) if (!tagSet.includes(t)) tagSet.push(t);
const idx = (arr, v, what) => { const i = arr.indexOf(v); if (i < 0) throw new Error('unknown ' + what + ': ' + v); return i; };

const rows = skills.map(s => {
  for (const k of Object.keys(s.hitbox_params)) if (!PKEYS[s.hitbox_shape].includes(k)) throw new Error('unmapped hitbox param ' + k + ' on ' + s.skill_id);
  const rk = RKEYS[s.slot], r = s.rank_scaling, a = s.martial_to_immortal_ascend;
  if (s.max_rank !== 5) throw new Error('max_rank != 5: ' + s.skill_id);
  return [
    s.skill_id, s.name, s.unlock_level, idx(RAR, s.rarity, 'rarity'), idx(ELS, s.element, 'element'),
    s.prereq_skill_ids.length ? s.prereq_skill_ids : 0,
    num(s.cooldown_sec), idx(RES, s.resource_type, 'resource'), num(s.resource_cost), num(s.cast_time_sec), num(s.recovery_sec),
    s.can_move_while_casting ? 1 : 0, s.super_armor_level, num(s.range_meters), idx(SHAPES, s.hitbox_shape, 'shape'),
    trim(PKEYS[s.hitbox_shape].map(k => { const v = s.hitbox_params[k]; return v === true ? 1 : v == null || v === false ? 0 : num(v); })),
    num(s.damage_multiplier), s.hit_count, trim(STATS.map(k => num(s.scaling_stats[k] || 0))), num(s.duration_sec),
    s.status_effect_id ? idx(STATUS, s.status_effect_id, 'status') + 1 : 0, num(s.status_chance), s.status_stacks, num(s.knockback_force),
    [num(r[rk[0]]), num(r[rk[1]]), num(r.cooldown_reduction_per_rank_sec), num(r.cost_change_per_rank)],
    a ? [a.ascend_title, a.immortal_effect, num(a.extra_damage_mult), num(a.extra_range_meters), a.unlock_at_level] : 0,
    s.synergy_tags.map(t => tagSet.indexOf(t)), s.description, s.sub_branch
  ];
});
// sub_branch → index table (skill-book grouping)
const branches = []; for (const r of rows) { let i = branches.indexOf(r[28]); if (i < 0) i = branches.push(r[28]) - 1; r[28] = i; }

const realms = []; const subs = [];
const lvRows = levels.map(l => {
  if (!realms[l.realm_tier - 1]) realms[l.realm_tier - 1] = [l.realm_name, l.resource_name, l.track];
  let si = subs.indexOf(l.sub_realm); if (si < 0) si = subs.push(l.sub_realm) - 1;
  const b = l.breakthrough_bonus || {};
  return trim([l.exp_to_next, l.base_hp, l.base_resource, l.stat_points_gained, l.skill_points_gained, l.realm_tier, si,
    l.breakthrough_event || 0, b.hp || 0, b.resource || 0, b.all_stats || 0]);
});

// [realms] STEP 3 (RC-14): player-visible data-pack text must not show the old global level 「Lv.N」 — the old Lv 20/21
// martial→immortal threshold becomes 引氣入體 / 煉氣十級 (ascend, §6.3); --check asserts no 「Lv」 + digit is left
const lvText = t => typeof t !== 'string' ? t : t.replace(/Lv\.?\s?21\s?後/g, '引氣入體、修至煉氣十級後').replace(/Lv\.?\s?20\s?突破後/g, '引氣入體後').replace(/Lv\.?\s?(\d+)/g, (m, n) => '舊 ' + n + ' 級');
// ---- [realms] dual-track realm table (docs/modules/realms.md §2.1, §9) ----
// row: [id, name, track m|i, max lv, P step / lv, entry jump (first realm of a track: start P), entry {all, stat, skill},
//       stat pts [n, every k lv], skill pts [n, every k lv] (凡人 skill: lv 4/8/12/16/20), 壽元 [base, per lv], bar,
//       K [a, b] (kills per level = a + b·lv; 凡人 uses its own need), sub-stage bands [[name, from, to] …]]
const REALM2 = [
  ['fan', '凡人境', 'm', 20, .05, 1.00, [0, 5, 3], [1, 2], [1, 4], [70, 0], '體力', [0, 0], [['初學乍練', 1, 5], ['粗通拳腳', 6, 10], ['身強體健', 11, 15], ['凡境圓滿', 16, 20]]],
  ['houtian', '後天境', 'm', 30, .24, .45, [3, 5, 2], [1, 1], [1, 2], [90, 0], '內力', [1.8, .1], [['初窺門徑', 1, 7], ['氣血貫通', 8, 15], ['鍛骨洗髓', 16, 23], ['後天圓滿', 24, 30]]],     // [realms STEP 4] K 2.5+.12·lv → 1.8+.1·lv: the route bot reached only 後天 9 at the camp (§15 STEP 4)
  ['xiantian', '先天境', 'm', 30, .22, .80, [5, 6, 1], [1, 1], [1, 3], [120, 0], '內力', [3.5, .12], [['打通經脈', 1, 8], ['真氣外放', 9, 16], ['罡氣初成', 17, 24], ['先天圓滿', 25, 30]]],
  ['zongshi', '武道宗師', 'm', 40, .20, 1.20, [4, 8, 2], [1, 1], [1, 3], [150, 0], '內力', [4.5, .12], [['意境初生', 1, 10], ['意境小成', 11, 20], ['意境大成', 21, 30], ['意境圓滿', 31, 40]]],
  ['lianqi', '煉氣期', 'i', 40, .30, 4.00, [3, 5, 2], [1, 2], [1, 3], [120, 1], '靈力', [3, .1], [['初期', 1, 10], ['中期', 11, 20], ['後期', 21, 30], ['圓滿', 31, 40]]],
  ['zhuji', '築基期', 'i', 50, .22, 1.50, [10, 10, 3], [1, 1], [1, 3], [200, 2], '靈力', [5, .1], [['初期', 1, 12], ['中期', 13, 25], ['後期', 26, 38], ['假丹', 39, 50]]],
  ['jindan', '金丹期', 'i', 60, .20, 2.00, [14, 12, 4], [1, 1], [1, 3], [500, 5], '靈力', [6, .1], [['初期', 1, 15], ['中期', 16, 30], ['後期', 31, 45], ['圓滿・孕嬰', 46, 60]]],
  ['yuanying', '元嬰期', 'i', 70, .20, 3.00, [35, 15, 5], [2, 1], [1, 3], [1000, 10], '靈力', [7, .1], [['初期', 1, 17], ['中期', 18, 35], ['後期', 36, 52], ['化神之機', 53, 70]]]
];
const CANON = [12, 22, 16];                       // canonical break levels 凡人 → 後天 → 先天 → 宗師 (labels, gating, migration)
// canonical martial P at (realm r 0..3, lv)
const canonP = (r, lv) => { let p = REALM2[0][5]; for (let k = 0; k <= r; k++) { if (k > 0) p += REALM2[k][5]; p += REALM2[k][4] * ((k === r ? lv : CANON[k]) - 1); } return p; };
const R2TEXT = (r, lv) => REALM2[r][1] + ' ' + lv + ' 級';
const MARTIAL_FAC = { jw: 1, jn: 1, mo: 1, mu: 1 };
function martialReq(L) {                           // first canonical (realm, lv) with P ≥ L; 宗師 tiers compressed (RC-11)
  if (L >= 21) return { r: 3, lv: Math.min(40, 25 + 3 * (L - 20)) };
  if (L >= 12) return { r: 3, lv: 1 + 3 * (L - 12) };
  for (let r = 0; r <= 2; r++) for (let lv = 1; lv <= (r === 2 ? 30 : CANON[r]); lv++) if (canonP(r, lv) >= L - 1e-9) return { r, lv };
  return { r: 3, lv: 1 };
}
function immortalReq(L) {
  if (L <= 20) return { r: 4, lv: Math.max(1, Math.min(40, 1 + Math.round((L - 12) * 3.5))) };
  if (L <= 30) return { r: 5, lv: 1 + Math.round((L - 21) * 49 / 9) };
  if (L <= 40) return { r: 6, lv: 1 + Math.round((L - 31) * 59 / 9) };
  return { r: 7, lv: 1 + Math.round((L - 41) * 69 / 9) };
}
const reqRows = skills.map(s => {
  const code = s.skill_id.slice(0, 2);
  if (MARTIAL_FAC[code]) {
    let q = martialReq(s.unlock_level);
    if (code !== 'jw' && q.r < 1) q = { r: 1, lv: 1 };
    let x = 0;
    if (s.resource_type === 'spirit_mana' || s.resource_type === 'hp_and_mana') { if (q.r < 3) q = { r: 3, lv: 1 }; x = 1; }    // RC-10 以武入道
    return [0, q.r, q.lv, x];
  }
  const q = immortalReq(s.unlock_level); return [1, q.r, q.lv, 0];
});
// monotonic along prereq chains (same track): a child never needs less than its prereq
{ const byId = {}; skills.forEach((s, i) => { byId[s.skill_id] = i; });
  for (let pass = 0; pass < 6; pass++) skills.forEach((s, i) => { for (const p of s.prereq_skill_ids) { const a = reqRows[i], b = reqRows[byId[p]]; if (a[0] === b[0] && (b[1] > a[1] || (b[1] === a[1] && b[2] > a[2]))) { a[1] = b[1]; a[2] = b[2]; } } }); }
// breakthrough pills (category breakthrough): id -> [T index, bonus %, required]
const BREAK_T = { pill_01: [1, 25, 0], pill_02: [2, 30, 0], pill_03: [3, 28, 0], pill_04: [4, 18, 0], pill_05: [5, 40, 1], pill_06: [5, 18, 0], pill_07: [6, 38, 1], pill_08: [6, 20, 0], pill_09: [7, 45, 0], pill_10: [7, 50, 1] };
const breakPills = pills.pills.filter(p => p.category === 'breakthrough').map(p => { const t = BREAK_T[p.item_id]; if (!t) throw new Error('unmapped breakthrough pill ' + p.item_id); return [p.item_id, p.name, t[0], t[1], t[2]]; });
// 天材地寶 used by the realm system (hand fx table, §7.4)
const TREAS_FX = { tr_01: { heal: 60 }, tr_02: { N: 15, Npct: 6, heal: 200 }, tr_03: { zq: 2 }, tr_04: { yh: 30, restore: .5 }, tr_07: { lvl: 1 }, tr_09: { vit: 2, jiyuan: 15 }, tr_11: { medMul: 1.5, dur: 600 } };
const treasCat = J('treasures_catalog.json').treasures;
const treasures = Object.keys(TREAS_FX).map(id => { const t = treasCat.find(x => x.item_id === id); if (!t) throw new Error('missing treasure ' + id); return [id, t.name, t.rarity, TREAS_FX[id]]; });

const DB = {
  STATS, ELS, STATUS: 0, RAR, RES, SHAPES, TAGS: tagSet, BRANCH: branches,
  stats: AF.primary_stats.map(s => [s.stat_id, s.name, s.initial_base, s.description, s.derived_effects.map(d => [d.target, d.per_point, d.unit])]),
  formulas: Object.fromEntries(Object.entries(AF.combat_formulas).map(([k, v]) => [k, lvText(v)])),
  elRules: { counter: AF.element_interaction_rules.counter_damage_bonus_pct, countered: AF.element_interaction_rules.countered_damage_penalty_pct,
    cycle: AF.element_interaction_rules.wuxing_generative_cycle.map(s => s.split('->')), genDmg: 12, genCost: -10 },
  elements: AF.elements.map(e => [e.element_id, e.name, e.group, e.counters, e.countered_by]),
  statuses: AF.status_effects.map(s => [s.status_id, s.name, s.category, s.max_stacks, s.duration_sec, s.tick_interval_sec, s.effect_value, s.description]),
  factions: FT.factions.map(f => [f.faction_id, f.code, f.name, f.category, f.primary_elements, f.recommended_stats, f.unlock_level_min, lvText(f.core_mechanic), lvText(f.description), f.novel_archetype]),
  synergies: syn.map(s => [s.synergy_id.replace(/^synergy_/, 'syn_'), s.name, s.category, s.condition_summary, s.required_tags || 0, s.required_elements || 0, s.min_matching_slots, s.bonus_effect]),
  presets: presets.map(p => [p.preset_id, p.name, p.target_level, p.realm, p.playstyle, STATS.map(k => p.stat_allocation[k] || 0),
    [p.equipped_skills.melee, p.equipped_skills.ranged, p.equipped_skills.passive, p.equipped_skills.buff], p.expected_synergies]),
  realms, subs, levels: lvRows,
  pills: pills.pills.filter(p => p.category === 'recovery').map(p => [p.item_id, p.name, p.required_level, p.rarity, p.pill_grade, p.element,
    p.cooldown_sec, p.duration_sec, p.toxicity_gain, p.effects_summary, p.effect_params, p.sell_price_spirit_stones]),
  skills: rows,
  realm2: REALM2, canon: CANON, req: reqRows, breakPills, treasures
};
delete DB.STATUS;

const PN = {}; for (const k in PKEYS) PN[k] = PKEYS[k].map(n => PNAMES[n]);
const out = `// GENERATED by tools/gen-data.mjs from data/json — do not edit by hand.
// XX.DB: ${rows.length} skills, ${lvRows.length} levels, ${DB.statuses.length} statuses, ${DB.factions.length} factions, ${DB.synergies.length} synergies, ${DB.presets.length} presets, ${DB.pills.length} recovery pills.
const XX = window.XX;
const R = ${JSON.stringify(DB)};
const PN = ${JSON.stringify(PN)};
const SLOT = { m: 'melee', r: 'ranged', p: 'passive', b: 'buff' };
const DB = XX.DB = {
  stat: {}, statIds: R.STATS, element: {}, elementIds: R.ELS, status: {}, statusIds: [], faction: {}, factions: [], factionByCode: {},
  synergies: [], synergy: {}, presets: [], levels: [null], realms: [], pills: [], pill: {}, skills: [], skillById: {}, tags: R.TAGS,
  rarities: R.RAR, shapes: R.SHAPES, formulas: R.formulas, elRules: R.elRules, maxLevel: R.levels.length, slots: ['melee', 'ranged', 'passive', 'buff']
};
for (const a of R.stats) DB.stat[a[0]] = { id: a[0], name: a[1], base: a[2], desc: a[3], per: Object.fromEntries(a[4].map(d => [d[0], d[1]])), effects: a[4].map(d => ({ target: d[0], perPoint: d[1], unit: d[2] })) };
for (const a of R.elements) DB.element[a[0]] = { id: a[0], name: a[1], group: a[2], counters: a[3], counteredBy: a[4] };
for (const a of R.statuses) { DB.status[a[0]] = { id: a[0], name: a[1], category: a[2], maxStacks: a[3], dur: a[4], tick: a[5], value: a[6], desc: a[7] }; DB.statusIds.push(a[0]); }
for (const a of R.factions) { const f = { id: a[0], code: a[1], name: a[2], category: a[3], elements: a[4], stats: a[5], minLv: a[6], mechanic: a[7], desc: a[8], archetype: a[9] }; DB.factions.push(f); DB.faction[f.id] = DB.factionByCode[f.code] = f; }
for (const a of R.synergies) { const s = { id: a[0], name: a[1], category: a[2], condition: a[3], tags: a[4] || null, elements: a[5] || null, minSlots: a[6], effect: a[7] }; DB.synergies.push(s); DB.synergy[s.id] = s; }
for (const a of R.presets) DB.presets.push({ id: a[0], name: a[1], lv: a[2], realm: a[3], playstyle: a[4], stats: Object.fromEntries(R.STATS.map((k, i) => [k, a[5][i]])), equipped: { melee: a[6][0], ranged: a[6][1], passive: a[6][2], buff: a[6][3] }, synergies: a[7] });
R.realms.forEach((a, i) => DB.realms.push({ tier: i + 1, name: a[0], resource: a[1], track: a[2] }));
R.levels.forEach((a, i) => { const rm = DB.realms[a[5] - 1]; DB.levels.push({ lv: i + 1, exp: a[0], hp: a[1], res: a[2], statPts: a[3], skillPts: a[4], tier: a[5], realm: rm.name, sub: R.subs[a[6] | 0], resName: rm.resource, track: rm.track, event: a[7] || null, bonus: { hp: a[8] || 0, res: a[9] || 0, all: a[10] || 0 } }); });
for (const a of R.pills) { const p = { id: a[0], name: a[1], lv: a[2], rarity: a[3], grade: a[4], element: a[5], cd: a[6], dur: a[7], toxicity: a[8], desc: a[9], fx: a[10], price: a[11] }; DB.pills.push(p); DB.pill[p.id] = p; }
for (const a of R.skills) {
  const id = a[0], code = id.slice(0, 2), slot = SLOT[id[3]], shape = R.SHAPES[a[14]], f = DB.factionByCode[code], lvRow = DB.levels[a[2]];
  const params = {}; PN[shape].forEach((k, i) => { if (a[15][i]) params[k] = a[15][i]; });
  const scaling = {}; a[18].forEach((w, i) => { if (w) scaling[R.STATS[i]] = w; });
  const rk = a[24], atk = slot === 'melee' || slot === 'ranged';
  const s = {
    id, name: a[1], slot, code, faction: f.id, lv: a[2], tier: lvRow.tier, realm: lvRow.realm, rarityIdx: a[3], rarity: R.RAR[a[3]], element: R.ELS[a[4]],
    prereq: a[5] || [], cd: a[6], resType: R.RES[a[7]], cost: a[8], cast: a[9], recovery: a[10], canMove: !!a[11], sa: a[12], range: a[13],
    shape, params, mult: a[16], hits: a[17], scaling, dur: a[19], status: a[20] ? DB.statusIds[a[20] - 1] : null, chance: a[21], stacks: a[22], kb: a[23],
    rank: atk ? { dmg: rk[0], chance: rk[1], cd: rk[2], cost: rk[3] } : slot === 'passive' ? { stat: rk[0], proc: rk[1], cd: rk[2], cost: rk[3] } : { potency: rk[0], dur: rk[1], cd: rk[2], cost: rk[3] },
    maxRank: 5, ascend: a[25] ? { title: a[25][0], effect: a[25][1], mult: a[25][2], range: a[25][3], lv: a[25][4] } : null,
    tags: a[26].map(i => R.TAGS[i]), desc: a[27], branch: R.BRANCH[a[28]]
  };
  DB.skills.push(s); DB.skillById[id] = s;
}
// ---- [realms] dual-track realm table + per-skill realm requirement (docs/modules/realms.md §2.1, §9) ----
DB.realm2 = R.realm2.map((a, i) => ({ idx: i, id: a[0], name: a[1], track: a[2], max: a[3], step: a[4], jump: a[5], entry: { all: a[6][0], stat: a[6][1], skill: a[6][2] },
  statPer: a[7], skillPer: a[8], life: a[9], bar: a[10], K: a[11], bands: a[12].map(b => ({ name: b[0], from: b[1], to: b[2] })) }));
DB.realmCanon = R.canon;
DB.realm2.forEach(r => { DB.realm2[r.id] = r; });
const reqText = (r, lv) => DB.realm2[r].name + ' ' + lv + ' 級';
R.req.forEach((q, i) => { const s = DB.skills[i]; s.req = { t: q[0] ? 'i' : 'm', r: q[1], lv: q[2], x: q[3] ? { t: 'i', r: 4, lv: 1 } : null, text: reqText(q[1], q[2]) + (q[3] ? '・已引氣入體' : '') }; if (s.ascend) s.ascend.req = { t: 'i', r: 4, lv: 10, x: null, text: reqText(4, 10) }; });
DB.breakPills = {}; for (const a of R.breakPills) DB.breakPills[a[0]] = { id: a[0], name: a[1], T: a[2], bonus: a[3], required: !!a[4] };
DB.treasures = {}; for (const a of R.treasures) DB.treasures[a[0]] = { id: a[0], name: a[1], rarity: a[2], fx: a[3] };
// ---- lookups ----
DB.skill = id => DB.skillById[id] || null;
// skillsBy('jianghu_weapons' | 'jw' | null, 'melee' | null, maxLv) -> skills sorted by unlock level
DB.skillsBy = (faction, slot, maxLv) => DB.skills.filter(s => (!faction || s.faction === faction || s.code === faction) && (!slot || s.slot === slot) && (maxLv == null || s.lv <= maxLv)).sort((a, b) => a.lv - b.lv || (a.id < b.id ? -1 : 1));
DB.level = lv => DB.levels[lv < 1 ? 1 : lv > DB.maxLevel ? DB.maxLevel : lv | 0];
DB.realmOf = lv => DB.realms[DB.level(lv).tier - 1];
// element modifier of an attack element against a defender element: 1.25 counter / 0.85 countered / 1
DB.elementMod = (atk, def) => { const e = DB.element[atk]; if (!e || !def) return 1; if (e.counters.includes(def)) return 1 + DB.elRules.counter / 100; if (e.counteredBy.includes(def)) return 1 + DB.elRules.countered / 100; return 1; };
`;
// ---- --check validations ([realms] §9.6) ----
{
  const errs = [];
  if (reqRows.length !== rows.length) errs.push('req rows != skills');
  for (const id of ['jw_m_01', 'jw_r_01', 'jw_p_01', 'jw_b_01']) { const q = reqRows[skills.findIndex(s => s.skill_id === id)]; if (!(q && q[0] === 0 && q[1] === 0 && q[2] === 1)) errs.push('starter not 凡人 1: ' + id); }
  skills.forEach((s, i) => {
    const q = reqRows[i], r = REALM2[q[1]];
    if (!r || q[2] < 1 || q[2] > r[3]) errs.push('req out of range: ' + s.skill_id);
    if ((q[0] === 0) !== (r && r[2] === 'm')) errs.push('req track mismatch: ' + s.skill_id);
    if (q[0] === 0 && (s.resource_type === 'spirit_mana' || s.resource_type === 'hp_and_mana') && !q[3]) errs.push('martial skill spends 靈力 without 引氣入體: ' + s.skill_id);
    for (const p of s.prereq_skill_ids) { const b = reqRows[skills.findIndex(x => x.skill_id === p)]; if (b && b[0] === q[0] && (b[1] > q[1] || (b[1] === q[1] && b[2] > q[2]))) errs.push('non-monotonic req: ' + p + ' -> ' + s.skill_id); }
  });
  { const m = out.match(/Lv\.?\s?\d[^"]{0,24}/); if (m) errs.push('old global level text left in the data: ' + m[0]); }
  if (Buffer.byteLength(out) > 108487 + 12 * 1024) errs.push('20-data.js grows > 12 KB over the pre-realm size (108 487 B)');
  const nx = reqRows.filter(q => q[3]).length; if (nx !== 9) errs.push('以武入道 arts: ' + nx + ' (expected 9)');
  const grow = (Buffer.byteLength(out) - 0) / 1024;
  const before = fs.existsSync(path.join(ROOT, 'src/xx/20-data.js')) ? fs.statSync(path.join(ROOT, 'src/xx/20-data.js')).size / 1024 : 0;
  if (errs.length) { console.error('[gen-data] check FAILED:\n  ' + errs.join('\n  ')); process.exit(1); }
  const hist = {}; reqRows.forEach(q => { const k = REALM2[q[1]][1]; hist[k] = (hist[k] || 0) + 1; });
  console.log('[gen-data] check OK: ' + rows.length + ' skills with req, ' + nx + ' 以武入道 arts, starters 凡人 1; req by realm ' + JSON.stringify(hist) + '; size ' + grow.toFixed(1) + ' KB (file now ' + before.toFixed(1) + ' KB)');
}
const dst = path.join(ROOT, 'src/xx/20-data.js');
if (!process.argv.includes('--check')) fs.writeFileSync(dst, out);
console.log(`[gen-data] ${rows.length} skills -> ${path.relative(ROOT, dst)}  ${(Buffer.byteLength(out) / 1024).toFixed(1)} KB`);
