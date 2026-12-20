# XianxiaRPG_DataPack map (read-only; scripts not run)

In this repo the pack lives at `data/` (flattened: `data/README.md`, `data/json/*.json`, `data/csv/*.csv`, `data/docs/*.md`; it used to sit at a nested `data/data/`). `tools/gen-data.mjs` reads `data/json`. Original root: /home/user/xianxia/datapack/XianxiaRPG_DataPack. JSON in data/json; data/csv mirrors it (UTF-8 BOM). Full verbatim records of the 24 starter skills: /tmp/claude-0/s/328128479500/scratchpad/notes/starter_skills_full.json

## 1. JSON files (bytes / structure / fields)
- **skills_catalog.json** 839,290 — `{metadata, skills[280]}`. Fields: skill_id, name, slot, faction_id, sub_branch, realm_tier, realm_name, unlock_level, rarity, element, max_rank(always 5), prereq_skill_ids[], cooldown_sec, resource_type(inner_qi 51/spirit_mana 152/hp_and_mana 7/none 70), resource_cost, cast_time_sec, recovery_sec, can_move_while_casting, super_armor_level(0-3), range_meters, hitbox_shape, hitbox_params{}, damage_multiplier, hit_count, scaling_stats{stat:weight}, duration_sec, status_effect_id|null, status_chance(0-1), status_stacks, knockback_force, rank_scaling{damage_mult_per_rank,status_chance_per_rank | stat_bonus_per_rank_pct,proc_chance_per_rank_pct | buff_potency_per_rank_pct,duration_per_rank_sec; +cooldown_reduction_per_rank_sec,cost_change_per_rank}, martial_to_immortal_ascend{unlock_at_level:21,ascend_title,immortal_effect,extra_damage_mult,extra_range_meters}|null, synergy_tags[], description, lore_note, max_rank_preview{max_damage_multiplier,min_base_cooldown_sec}, visual_prompt_en, visual_prompt_zh, negative_prompt. Example (prompts/lore cut):
`{"skill_id":"jw_m_01","name":"破風三連斬","slot":"melee","faction_id":"jianghu_weapons","sub_branch":"快刀劍法","realm_tier":1,"realm_name":"後天境","unlock_level":1,"rarity":"凡階","element":"physical","max_rank":5,"prereq_skill_ids":[],"cooldown_sec":2.4,"resource_type":"inner_qi","resource_cost":10,"cast_time_sec":0.18,"recovery_sec":0.15,"can_move_while_casting":true,"super_armor_level":0,"range_meters":3.2,"hitbox_shape":"arc_cone","hitbox_params":{"angle_deg":110,"radius_m":3.2},"damage_multiplier":1.45,"hit_count":3,"scaling_stats":{"strength":0.75,"agility":0.35},"duration_sec":0.0,"status_effect_id":"bleed","status_chance":0.35,"status_stacks":1,"knockback_force":1.5,"rank_scaling":{"damage_mult_per_rank":0.2,"cooldown_reduction_per_rank_sec":0.1,"cost_change_per_rank":1,"status_chance_per_rank":0.04},"martial_to_immortal_ascend":{"unlock_at_level":21,"ascend_title":"罡風靈刃","immortal_effect":"第三段斬擊附帶一道 4m 穿透靈氣刀罡。","extra_damage_mult":0.32,"extra_range_meters":1.5},"synergy_tags":["weapon","melee_focus","martial_origin","bleed_tag"],"description":"江湖最實戰的三段橫劈斜撩，出刀凌厲，第三斬帶出撕裂流血。","max_rank_preview":{"max_damage_multiplier":2.25,"min_base_cooldown_sec":2.0}}`
- **realms_levels.json** 24,001 — array[50]. `{"level":1,"track":"martial","realm_tier":1,"realm_name":"後天境","sub_realm":"初窺門徑","exp_to_next":120,"cumulative_exp":0,"stat_points_gained":5,"skill_points_gained":3,"base_hp":180,"base_resource":80,"resource_name":"內力","breakthrough_event":"初入江湖","breakthrough_bonus":{"hp":0,"resource":0,"all_stats":0}}`
- **attributes_formulas.json** 15,488 — `{primary_stats[6]{stat_id,name,initial_base,description,derived_effects[{target,per_point,unit}]}, combat_formulas{...}, elements[10]{element_id,name,group,counters[],countered_by[]}, element_interaction_rules, status_effects[24]{status_id,name,category,max_stacks,duration_sec,tick_interval_sec,effect_value,description}}`. Ex: `{"status_id":"bleed","name":"流血","category":"dot","max_stacks":5,"duration_sec":6.0,"tick_interval_sec":1.0,"effect_value":0.18,...}`
- **factions_trees.json** 95,702 — `{factions[14]{faction_id,code,name,category,novel_archetype,primary_elements[],recommended_stats[],unlock_level_min,core_mechanic,description}, skill_tree_edges[280]{faction_id,slot,parent_skill_id,parent_name,parent_unlock_level,child_skill_id,child_name,child_unlock_level}}` (edges duplicate prereq_skill_ids).
- **synergies.json** 11,957 — array[32]. `{"synergy_id":"syn_01","name":"兵鋒無雙","category":"武道流派","condition_summary":"近戰+被動皆具 [weapon] 標籤","required_tags":["weapon","melee_focus"],"min_matching_slots":2,"bonus_effect":"近戰外功傷害 +14%，暴擊時額外附加 1 層流血。"}`
- **build_presets.json** 9,890 — array[16]. `{"preset_id":"bd_lv10_sword_xia","name":"先天快劍遊俠","target_level":10,"realm":"先天境","playstyle":"...","stat_allocation":{"strength":35,"agility":40,"vitality":15,"spirit":10,"perception":0,"comprehension":0},"equipped_skills":{"melee":"jw_m_02","ranged":"jw_r_02","passive":"jn_p_02","buff":"jn_b_02"},"expected_synergies":["syn_01","syn_03"]}`
- **equipment_catalog.json** 283,917 — `{metadata{total_equipment,slots[8]{slot,slot_zh,code,focus}}, equipment[128]}`. `{"item_id":"eq_wp_01","name":"精鋼快意刀","slot":"weapon","slot_zh":"主兵／本命法寶","sub_type":"單刀","required_level":1,"realm_tier":1,"rarity":"凡品","element":"physical","faction_affinity":"jianghu_weapons","set_id":null,"max_upgrade_level":6,"base_stats":{"phys_atk":22,"spell_atk":0},"secondary_stats":{"atk_speed_pct":5},"unique_passive":"普攻第三段小幅增加擊退力。","synergy_tags":["weapon","martial_origin"],"sell_price_spirit_stones":35,"appearance_note":"窄身微彎的百煉鐵刀，刀柄纏著防滑麻布。", lore_note, visual_prompt_en/zh, negative_prompt}`
- **equipment_sets.json** 6,743 — array[16] `{set_id,name,realm_stage,faction_affinity,bonus_2pc,bonus_4pc,synergy_tags}` (bonuses are prose).
- **equipment_affixes_upgrade.json** 13,175 — `{rarity_tiers[6]{rarity_id,name,stat_mult,affix_slots,max_upgrade,color_hex}, upgrade_curve[16]{upgrade_level,stat_multiplier,success_rate_pct,downgrade_on_fail,spirit_stone_cost,material_tier,protection_charm_recommended}, affixes[40]{affix_id,kind,name,stat,min_val,max_val,unit}}`
- **pills_catalog.json** 130,273 — `{pill_toxicity_rules{max_toxicity:100,decay,thresholds[4],pill_grades[5],tolerance_rule}, total_pills, pills[64]}`. `{"item_id":"pill_01","name":"易筋鍛骨丹","category":"breakthrough","required_level":6,"realm_tier":1,"rarity":"凡品","pill_grade":"中品","element":"physical","cooldown_sec":60.0,"duration_sec":0.0,"toxicity_gain":10,"max_effective_doses":3,"breakthrough_target_level":7,"breakthrough_rate_bonus_pct":25,"effects_summary":"...","effect_params":{"hp_perm":35},"sell_price_spirit_stones":65,...}`
- **treasures_catalog.json** 119,514 — `{total_treasures, treasures[64]}`: item_id(tr_NN), name, category(herb/mineral/beast_core/essence/relic_nectar), category_zh, realm_tier, rarity, element, age_or_grade, direct_consume_allowed, direct_consume_effect, crafting_uses[], acquisition_sources[], sell_price_spirit_stones, description, lore, prompts.
- **items_catalog.json** 104,903 — `{total_items, items[64]}`: `{"item_id":"it_01","name":"烈火爆裂符","category":"talisman_consumable","required_level":10,"rarity":"凡品","stack_limit":99,"usable_in_combat":true,"cooldown_sec":5.0,"effect_summary":"...","effect_params":{"dmg":240,"element":"fire","radius_m":3.0},"sell_price_spirit_stones":15,...}`
- **crafting_recipes.json** 39,792 — `{total_recipes, recipes[60]}`: `{"recipe_id":"rec_01","name":"金創散煉製","craft_type":"alchemy","required_level":1,"required_realm":"後天境","station_or_furnace":"青銅藥王爐","output_id":"pill_11","output_qty":3,"base_success_rate_pct":98,"spirit_cost":10,"craft_time_sec":2.0,"ingredients":[{"item_id":"tr_01","qty":2}],"notes":"..."}`
- **visual_prompts_all.json** 855,487 — `{style_bible{base_style_en,base_style_zh,negative_prompt,total_prompts:600}, prompts[600]{id,domain,name,art_category,aspect_ratio,suggested_filename,visual_prompt_en,visual_prompt_zh,negative_prompt}}` (pure duplicate of per-record prompts; do not embed).
- **schema.json** 2,664 — file descriptions + required-field list only.
- **quests_ch1.json** — Chapter 1 《雲夢問道・從凡入仙》 structured main quest spec (`{metadata, volumes[5], new_npcs[9], new_rivals[5], new_items[13], master_branches[3], quests[30]}`). Companion design bible: `docs/STORY_CH1.md`. Not yet embedded by `tools/gen-data.mjs` (Phase 1 data only).
- **world_qingzhou.json** — Chapter 2 Qingzhou world map v1.1.0 (`{metadata, nine_provinces[9], barrier_and_travel, spirit_vein_system, biome_3d_templates[6], sect_blueprint_cmf (14 Yunmeng CMF reskins), sects[14], diplomacy_rules, resource_types, spirit_beasts[6], new_enemies[18], nodes[16] with map_details, travel_routes[31]}`). Companion design bible: `docs/STORY_CH2.md`. Not yet embedded by `tools/gen-data.mjs` (Phase 1 data only).
- **quests_ch2.json** — Chapter 2 《青州問道・萬宗爭鋒》 structured quest spec v1.1.0 (`{metadata, volumes[4], new_npcs[24], new_rivals[12], new_items[12], promotion_branches, quests[20], side_quests[10]}`). Companion design bible: `docs/STORY_CH2.md`. Not yet embedded by `tools/gen-data.mjs` (Phase 1 data only).

## 2. Realms / levels
| Lv | tier | realm (sub-realms) | resource |
|-|-|-|-|
|1-7|1|後天境 (初窺門徑1-2/氣血貫通3-4/鍛骨洗髓5-6/後天圓滿7)|內力 inner_qi|
|8-14|2|先天境 (打通經脈/真氣外放/罡氣初成/先天圓滿14)|內力|
|15-20|3|武道宗師 (武道宗師/意境初領/大宗師19/半步開脈20)|內力|
|21-30|4|煉氣期 (初/中/後/圓滿30)|靈力 spirit_mana|
|31-40|5|築基期 (初/中/後/半步結丹40)|靈力|
|41-50|6|金丹期 (初/中/後/金丹圓滿・孕嬰50)|靈力|

- exp_to_next = round(120·lv^1.68) for lv≤20; round(180·lv^1.82) for 21-35; round(260·lv^1.95) for 36-49; 0 at 50. Lv1-20: 120,385,760,1232,1792,2435,3155,3948,4812,5744,6741,7802,8925,10108,11350,12650,14007,15418,16884,18404 (cumulative to Lv20 = 128,268).
- Per level-up: hp += 42+tier·24+lv·5 (+bonus); resource += 22+tier·16+lv·3 (+bonus). base_hp Lv1-20: 180,256,337,423,514,610,831,1181,1316,1456,1601,1751,1906,2386,3025,3219,3418,3622,3831,4845; Lv50 = 26,930.
- Stat points: 5/lv (≤20), 6 (21-40), 8 (41-50), +5 at 10/20/30/40/50. Skill points: 1 odd / 2 even lv, +2 at 1,8,15,20,21,30,31,40,41,50.
- Breakthrough bonuses {hp,resource,all_stats}: Lv7 120/50/3; Lv8 220/120/5; Lv14 320/180/6; Lv15 450/240/8; Lv20 800/500/12 (開靈脈, 內力→靈力 1:1); Lv21 600/450/8; Lv30 1400/1000/15; Lv31 1000/800/10; Lv40 2600/1800/22; Lv41 1800/1400/14; Lv50 4500/3200/35.

## 3. Attributes and combat
Six stats, all start at 10. Per point:
- vitality 體魄: max_hp +24, hp_regen +0.35/s, physical_def +1.8, tenacity +0.4%
- strength 力量: physical_atk +2.6, armor_pen +0.35%, knockback +0.6%
- spirit 靈力: max_resource +16, regen +0.45/s, spell_atk +2.8, magical_def +1.4, status_potency +0.5%
- agility 身法: move speed +0.35% (base 5.2 m/s), attack speed +0.6%, crit rate +0.25% (base 5%), dodge +0.22% (hard cap 60%)
- perception 神識: CDR +0.3% (soft cap 50%), cast speed +0.5%, ranged range +0.3%, crit damage +0.8% (base 150%)
- comprehension 悟性: buff duration +0.45%, synergy multiplier +0.4%, status resist +0.4%, exp gain +0.5%

Formulas (verbatim from combat_formulas):
- `actual_cd = base_cd * (1 - min(0.50, cdr_pct / 100))`
- `actual_cast = base_cast / (1 + cast_speed_pct / 100)`
- `FinalDmg = ((PhysicalATK * W_str + SpellATK * W_spi + Agility * W_agi + Vitality * W_vit + Perception * W_per) * SkillMult * RankBonus) * ElementMod * DefenseMitigation * CritMod * SynergyMod` (docs/02 also adds `Com * W_com`; 42 skills do carry a comprehension weight, so include it)
- `Mitigation = 100 / (100 + max(0, TargetDef * (1 - ArmorPen) - FlatPen))`
- `ShieldHP = BaseShield + MaxResource * ShieldRatio + SpellATK * 1.2`
- W_* come from the skill's scaling_stats; SkillMult = damage_multiplier (+damage_mult_per_rank per rank). Martial skills gain 1.25-1.45x after Lv20 (per-skill extra_damage_mult).
- super_armor_level: 0 interruptible; 1 immune to light hits; 2 immune to knockback/soft CC; 3 only top hard CC.

Elements: counter +25%, countered -15%. Generative cycle wood→fire→earth→metal→water→wood gives the next element +12% damage, -10% cost.
| id | counters | countered_by |
|-|-|-|
|physical|-|-|
|metal|wood|fire|
|wood|earth|metal|
|water|fire|earth|
|fire|metal|water|
|earth|water|wood|
|lightning|poison_yin, water|earth|
|ice|fire, wood|fire (data lists fire on both sides)|
|poison_yin|wood, holy_zen|holy_zen, lightning|
|holy_zen|poison_yin|physical|

Status effects [id, category, max_stacks, duration, tick, effect_value]:
bleed dot 5 6.0 1.0 0.18 | sword_wound debuff_dot 5 7.0 1.0 0.15 (+5% sword damage taken per stack) | armor_break debuff 3 8.0 - 0.12 | burn dot 5 5.0 0.8 0.22 | frostbite debuff 5 6.0 1.2 0.10 (5 stacks → freeze) | freeze hard_cc 1 2.2 | shock debuff_dot 3 5.0 1.0 0.16 | root soft_cc 1 2.5 | stun hard_cc 1 1.6 | slow debuff 2 4.5 - 0.20 | silence control 1 2.5 | blind debuff 1 3.0 - 0.45 | poison dot 8 8.0 1.0 0.14 | gu_parasite debuff_dot 4 10.0 1.5 0.20 | heart_demon debuff 3 6.0 1.5 0.12 | karma_fire dot 3 6.0 1.0 0.25 | haoran_suppress debuff 2 5.0 - 0.18 | lifesteal_mark debuff 1 6.0 - 0.20 | shield_absorb buff 1 8.0 - 0.30 | super_armor buff 1 4.0 - 0.20 | stealth buff 1 4.0 - 0.35 | haste buff 3 6.0 - 0.15 | berserk buff 1 8.0 - 0.35 | purify buff 1 5.0 1.0 0.12.
Used by skills: all except blind (58 skills have null status).

## 4. Factions (20 skills each = 5 per slot; id format `<code>_<m|r|p|b>_<01..05>`)
| code | faction_id | name | category | elements | min Lv | skills ≤ Lv20 |
|-|-|-|-|-|-|-|
|jw|jianghu_weapons|江湖外功・兵器百解|江湖武學|physical|1|20|
|jn|jianghu_neigong|江湖內功・經脈心法|江湖武學|physical|1|16|
|mo|martial_orthodox|正統名門・佛道武林|江湖武學|physical/holy_zen/ice|1 (first skill Lv3)|16|
|mu|martial_unorthodox|邪派奇門・毒影刺殺|江湖武學|physical/poison_yin|1 (first Lv3)|16|
|sw|sect_sword|青雲御劍宗|仙門七宗|metal/lightning/physical|12|8|
|yx|sect_yaoxiu|萬獸妖修谷|仙門七宗|physical/fire/lightning|12|8|
|nd|immortal_neidan|大道內丹・本源心法|通用仙法|holy_zen/metal/fire|15|4|
|ta|sect_talisman_array|玄清符陣閣|仙門七宗|lightning/fire/earth|15|4|
|dm|sect_demon|幽冥血魔殿|仙門七宗|poison_yin/fire|15|4|
|bd|sect_buddhist|大雷音佛宗|仙門七宗|holy_zen/physical|15|4|
|ap|sect_alchemy_poison|百草丹毒谷|仙門七宗|poison_yin/fire/wood|15|4|
|cf|sect_confucian|白鹿儒宗・浩然書院|仙門七宗|holy_zen/earth|15|4|
|wg|wuxing_gwe|五行仙法・金木土|通用仙法|metal/wood/earth|18|4|
|wf|wuxing_wfle|五行仙法・水火雷冰|通用仙法|fire/water/ice/lightning|18|4|

All 14 have at least one skill by Lv20 (116 of 280 skills unlock ≤ Lv20); only the four 江湖武學 factions are playable from Lv1-3.

## 5. Skills
Slots: melee 70, ranged 70, passive 70, buff 70; a character equips exactly one per slot. Elements: physical 57, holy_zen 56, poison_yin 42, fire 31, metal 29, earth 21, lightning 21, wood 11, ice 9, water 3. Rarity: 凡階 54, 靈階 74, 玄階 56, 地階 55, 天階 12, 仙傳 29.

hitbox_shape → hitbox_params keys (count by slot):
- arc_cone (melee 27, ranged 4): angle_deg, radius_m
- circle_aoe (melee 29, ranged 14): radius_m; ranged ones add target_point:true
- dash_strike (melee 11): dash_m, width_m, [explode_radius_m]
- line_pierce (melee 2, ranged 11): length_m, width_m, [explode_radius_m]
- projectile (ranged 6): speed_mps, width_m, [pierce_count], [explode_radius_m]
- multi_projectile (ranged 11): count, spread_deg, speed_mps
- homing (ranged 8): speed_mps, [count], [crit_bonus_pct], [chain_count, chain_radius_m], [ignore_obstacle]
- ground_zone (ranged 16, melee 1): radius_m, tick_sec (uses duration_sec)
- ring (buff 26): radius_m
- self_aura (buff 44): {}
- none (passive 70): {}

Passive and buff effects are NOT machine-readable: numbers live only in `description` prose (e.g. "神識 +10%、暴擊率 +10%"). Buffs expose only status_effect_id + duration_sec; passives only rank_scaling percentages. The game must hand-code effects for whichever passives/buffs it ships.

24 starter picks (cols: id name | Lv elem | shape params | cd/cost | mult×hits | range | status@chance | cast/recovery | SA | scaling). Resource is inner_qi except sw_* (spirit_mana).
Melee
- jw_m_01 破風三連斬 | 1 physical | arc_cone 110°/3.2m | 2.4/10 | 1.45×3 | 3.2 | bleed .35 | .18/.15 | 0 | str .75 agi .35
- jw_m_02 燕返追影劍 | 6 physical | dash_strike 5.5m w1.6 | 4.5/18 | 1.85×2 | 5.5 | bleed .5 | .12/.18 | 1 | agi .65 str .55
- sw_m_01 青雲起手劍 | 12 metal | arc_cone 105°/3.8m | 2.6/14 | 1.85×2 | 3.8 | sword_wound .65 | .14/.12 | 0 | agi .55 per .45 spi .35
- mo_m_03 清霜迴雪劍 | 12 ice | dash_strike 4.4m w2.2 | 5.8/24 | 2.35×3 | 4.4 | frostbite .75 | .16/.15 | 1 | agi .7 spi .55
- sw_m_02 流雲穿梭劍閃 | 19 metal | dash_strike 6.0m w1.8 | 4.6/24 | 2.35×2 | 6.0 | sword_wound .8 | .10/.12 | 1 | agi .7 per .6 (leaves 2 delayed sword-qi bursts on path)
- jw_m_05 一劍開山河 | 20 physical | arc_cone 90°/6.0m | 10.5/45 | 3.6×2 | 6.0 | stun .65 | .45/.35 no-move | 2 | str 1.0 per .45, knockback 7
Ranged
- jw_r_02 穿雲裂空劍氣 | 7 physical | projectile w1.2 24m/s pierce 3 | 4.2/20 | 1.95×1 | 14 | armor_break .45 | .24/.18 | 0 | str .65 agi .5 (crescent sword-qi)
- sw_r_01 御劍疾射 | 12 metal | projectile w0.9 30m/s pierce 2 | 2.5/14 | 1.7×1 | 15 | sword_wound .6 | .14/.12 | 0 | per .65 spi .5 (flying sword returns to hand)
- mo_r_03 玉女冰心針雨 | 13 ice | circle_aoe target_point r4.2 | 6.8/28 | 2.35×4 | 14 | frostbite .8 | .24/.2 | 0 | spi .75 agi .45
- jn_r_04 六脈無形劍氣 | 17 physical | multi_projectile 6 / 32° / 26m/s | 8.5/38 | 3.1×6 | 16 | sword_wound .8 | .3/.2 | 1 | spi .95 per .55
- sw_r_02 青霜三連飛劍 | 19 ice | homing count 3, 28m/s | 4.8/24 | 2.35×3 | 16 | frostbite .65 | .18/.14 | 0 | per .75 spi .65
- jw_r_05 千軍破滅投矛 | 20 physical | line_pierce 16.5m w2.0 explode r3.5 | 11/46 | 3.55×2 | 16.5 | armor_break .9 | .45/.3 no-move | 1 | str 1.05 agi .45
Passive (cd 0, cost 0)
- jw_p_01 百兵熟稔 Lv1: 外功攻擊 +10%, 攻速 +8%
- jn_p_01 小周天吐納 Lv1: 氣血上限 +8%, 資源回復 +25%
- jw_p_03 草上飛身法 Lv11: 移速 +12%, 閃避 +8%, 閃避成功後近戰冷卻 -0.8s
- sw_p_01 劍心通明 Lv12 metal: 神識 +10%, 暴擊率 +10%, 飛劍/劍氣射程 +15%
- mo_p_03 明玉冰清氣 Lv13 ice: 資源回復 +20%, 受傷 12% 轉寒冰反震 (frostbite .3)
- sw_p_02 劍創裂傷疊影 Lv19 metal: 每層劍創暴傷 +10%, 滿層觸發小劍氣爆炸
Buff
- jw_b_02 梯雲縱身訣 | 7 | self_aura | cd 15/22 | 6s haste | 移速 +32%, 閃避 +18%, 清緩速
- jn_b_02 真氣護體罡 | 8 | self_aura | 18/26 | 8s shield_absorb | 護盾 = 22% 最大氣血, 免擊退
- sw_b_01 劍氣護身環 | 12 metal | ring r4.0 | 16/20 | 8s shield_absorb | 三口旋轉靈劍, 每 1.5s 斬擊近身敵人加劍創
- mo_b_03 紫霞護心劍意 | 14 holy_zen | self_aura | 19/30 | 8s haste | 攻擊 +18%, 暴擊 +15%, 移速 +12%
- sw_b_02 御劍乘風極速 | 20 metal | self_aura | 16/26 | 8s haste | 腳踩飛劍, 移速 +35%, 攻速 +25%, 閃避 +15%
- jw_b_05 武神降臨・兵意領域 | 20 | ring r6.5 | 24/48 | 10s super_armor | 全傷 +28%, 近戰距離 +20%, SA 2

Prereq chains inside the picks: jw_m_01→02; jw_r_01→02; jw_r_04→05; jw_m_04→05; sw_m_01→02; sw_r_01→02; sw_p_01→02; sw_b_01→02; jw_p_01→03; jw_b_01→02, jw_b_04→05; jn_b_01→02; jn_r_02+03→04; mo_*_01→03. Ignore prereqs for a demo or include the parents.

## 6. Synergies and presets
- 32 synergies; 25 need min_matching_slots 2, 7 need 3. Trigger = equipped skills' synergy_tags cover required_tags (32 tags total, e.g. weapon, melee_focus, martial_origin, sword_intent, neigong, ranged_qi, mobility, defense, ice_tag, fire_tag, wuxing, immortal_core). bonus_effect is prose only. Relevant to starters: syn_01 兵鋒無雙 (weapon+melee_focus: 近戰 +14%, 暴擊加流血), syn_02 以武入道 (martial_origin+immortal_core: +22%, -10% CD), syn_03 氣貫長虹 (neigong+ranged_qi: 彈速/射程 +20%, 穿透), syn_12 萬劍共鳴 (3× sword_intent: 追加 2 道追蹤劍氣 45%), syn_13 御劍破甲, syn_14 風雷劍陣.
- 16 presets, target_level 10-50: stat_allocation (points per stat) + equipped_skills {melee,ranged,passive,buff} + expected_synergies. Low-level ones: bd_lv10_sword_xia, bd_lv10_shaolin_tank, bd_lv14_venom_assassin, bd_lv20_martial_grandmaster, bd_lv20_sword_initiate.

## 7. Equipment / pills / items (brief)
- Equipment: 128 = 8 slots × 16 (weapon, offhand, robe, headgear, belt, boots, ring, amulet); 35 usable ≤ Lv20. Numeric base_stats/secondary_stats (phys_atk, spell_atk, hp, resource, phys_def, spell_def, cdr_pct, crit_rate_pct, move_speed_pct, ...); unique_passive and set bonuses are prose. Rarity tiers with stat_mult and color_hex: 凡品 1.0 #B0B7C3, 靈品 1.25 #34D399, 玄品 1.55 #38BDF8, 地品 1.95 #A78BFA, 天品 2.45 #FBBF24, 仙傳 3.1 #FB7185. Upgrade +0..+15 (e.g. +5: ×1.4, 86% success). 40 affixes with min/max ranges.
- Pills: 64 (combat_buff 16, recovery 14, permanent_stat 14, breakthrough 10, detox_special 10); numeric effect_params; toxicity 0-100 with thresholds 40/70/90 and 5 grades.
- Treasures: 64 crafting materials. Items: 64 (currency_token 16, talisman_consumable 14, utility_scroll 14, array_tool 10, crafting_material 10) with numeric effect_params. Recipes: 60 (alchemy 30, forging 21, tailoring 9).

## 8. Embedding recommendation
Measured sizes (minified UTF-8 / gzip):
- All 280 skills, dropping prompts, lore_note, max_rank_preview, realm_name, sub_branch: 289 KB / 39 KB.
- Also dropping ascend, rank_scaling, prereqs, rarity, max_rank: 207 KB / 31 KB.
- Same as positional arrays with one shared key list: **94 KB / 27 KB** — recommended if all 280 are wanted.
- Only the 116 skills ≤ Lv20 with the first trim: 124 KB / 18 KB.
- Visual prompt text alone is ~241 KB across skills and is for image generation only; never embed.

Suggested skill row: `[id, name, slot(m/r/p/b), faction code, lv, element, cd, cost, cast, recovery, move(0/1), sa, range, shape, params{}, mult, hits, scaling{}, dur, status, chance, stacks, kb, tags[], desc]`. Add `rank:[dmg/rank, cd/rank]` and `ascend:[title, +mult, +range]` if progression past Lv20 is in scope.
Plus small tables (~6 KB total): levels as formula + 12 breakthrough rows; 6 stats' per-point effects; 10 elements with counters; 24 statuses as 6-tuples; 14 factions [code, name, min Lv, elements]; 32 synergies [id, name, tags, min slots, text]. A full gameplay embed lands around 100-110 KB raw; a 24-skill demo set is under 15 KB.

Fields that drive VFX:
- `element` → palette (no colors in the data; suggested: physical steel-white/amber, metal pale gold-cyan, wood jade green, water azure, fire vermilion-orange, earth ochre, lightning violet-white, ice frost blue, poison_yin dark green-purple, holy_zen warm gold).
- `hitbox_shape` + `hitbox_params` → geometry (arc sweep angle/radius, dash trail length/width, projectile count/spread/speed, homing, target circle, ground zone tick, ring radius).
- `hit_count` → number of slashes/blades; `cast_time_sec`/`recovery_sec` → wind-up and follow-through timing; `knockback_force` → impact shake; `super_armor_level` → body glow; `status_effect_id` → on-hit overlay (frost, bleed, sword marks); `duration_sec` → aura/zone lifetime; `rarity` → glow intensity; `synergy_tags` (sword_intent, ice_tag, fire_tag, mobility) → trail style.
- `description` and `visual_prompt_zh` are the only source for motifs (crescent slash, three frost flying swords, rotating sword ring); read them at authoring time, do not ship them (keep `description` for tooltips).

Data caveats: ice lists fire as both countered and counter; JSON damage formula omits the comprehension weight the docs include; docs' exp table differs from JSON by a few points on some levels (JSON is authoritative); passive/buff/synergy/set effects are prose and need hand-coding.
