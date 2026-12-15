#!/usr/bin/env node
// tools/gen-data.mjs — data pack (data/data/json/*.json) -> src/xx/20-data.js  (XX.DB)
//   node tools/gen-data.mjs [--check]
// Emits compact positional rows that are decoded into plain objects at load. Only gameplay fields are kept
// (description for tooltips; never the visual prompts / lore). The JSON files are read as data only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/data/json', f), 'utf8'));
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

const DB = {
  STATS, ELS, STATUS: 0, RAR, RES, SHAPES, TAGS: tagSet, BRANCH: branches,
  stats: AF.primary_stats.map(s => [s.stat_id, s.name, s.initial_base, s.description, s.derived_effects.map(d => [d.target, d.per_point, d.unit])]),
  formulas: AF.combat_formulas,
  elRules: { counter: AF.element_interaction_rules.counter_damage_bonus_pct, countered: AF.element_interaction_rules.countered_damage_penalty_pct,
    cycle: AF.element_interaction_rules.wuxing_generative_cycle.map(s => s.split('->')), genDmg: 12, genCost: -10 },
  elements: AF.elements.map(e => [e.element_id, e.name, e.group, e.counters, e.countered_by]),
  statuses: AF.status_effects.map(s => [s.status_id, s.name, s.category, s.max_stacks, s.duration_sec, s.tick_interval_sec, s.effect_value, s.description]),
  factions: FT.factions.map(f => [f.faction_id, f.code, f.name, f.category, f.primary_elements, f.recommended_stats, f.unlock_level_min, f.core_mechanic, f.description, f.novel_archetype]),
  synergies: syn.map(s => [s.synergy_id.replace(/^synergy_/, 'syn_'), s.name, s.category, s.condition_summary, s.required_tags || 0, s.required_elements || 0, s.min_matching_slots, s.bonus_effect]),
  presets: presets.map(p => [p.preset_id, p.name, p.target_level, p.realm, p.playstyle, STATS.map(k => p.stat_allocation[k] || 0),
    [p.equipped_skills.melee, p.equipped_skills.ranged, p.equipped_skills.passive, p.equipped_skills.buff], p.expected_synergies]),
  realms, subs, levels: lvRows,
  pills: pills.pills.filter(p => p.category === 'recovery').map(p => [p.item_id, p.name, p.required_level, p.rarity, p.pill_grade, p.element,
    p.cooldown_sec, p.duration_sec, p.toxicity_gain, p.effects_summary, p.effect_params, p.sell_price_spirit_stones]),
  skills: rows
};
delete DB.STATUS;

const PN = {}; for (const k in PKEYS) PN[k] = PKEYS[k].map(n => PNAMES[n]);
const out = `// GENERATED by tools/gen-data.mjs from data/data/json — do not edit by hand.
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
R.levels.forEach((a, i) => { const rm = DB.realms[a[5] - 1]; DB.levels.push({ lv: i + 1, exp: a[0], hp: a[1], res: a[2], statPts: a[3], skillPts: a[4], tier: a[5], realm: rm.name, sub: R.subs[a[6]], resName: rm.resource, track: rm.track, event: a[7] || null, bonus: { hp: a[8] || 0, res: a[9] || 0, all: a[10] || 0 } }); });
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
// ---- lookups ----
DB.skill = id => DB.skillById[id] || null;
// skillsBy('jianghu_weapons' | 'jw' | null, 'melee' | null, maxLv) -> skills sorted by unlock level
DB.skillsBy = (faction, slot, maxLv) => DB.skills.filter(s => (!faction || s.faction === faction || s.code === faction) && (!slot || s.slot === slot) && (maxLv == null || s.lv <= maxLv)).sort((a, b) => a.lv - b.lv || (a.id < b.id ? -1 : 1));
DB.level = lv => DB.levels[lv < 1 ? 1 : lv > DB.maxLevel ? DB.maxLevel : lv | 0];
DB.realmOf = lv => DB.realms[DB.level(lv).tier - 1];
// element modifier of an attack element against a defender element: 1.25 counter / 0.85 countered / 1
DB.elementMod = (atk, def) => { const e = DB.element[atk]; if (!e || !def) return 1; if (e.counters.includes(def)) return 1 + DB.elRules.counter / 100; if (e.counteredBy.includes(def)) return 1 + DB.elRules.countered / 100; return 1; };
`;
const dst = path.join(ROOT, 'src/xx/20-data.js');
if (!process.argv.includes('--check')) fs.writeFileSync(dst, out);
console.log(`[gen-data] ${rows.length} skills -> ${path.relative(ROOT, dst)}  ${(Buffer.byteLength(out) / 1024).toFixed(1)} KB`);
