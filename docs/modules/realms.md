# realms — 境界重構：以修為為等級（凡人 → 後天 → 先天 → 武道宗師；煉氣 → 築基 → 金丹 → 元嬰）(binding spec)

Status: **binding design spec**, written 2026-12-17 against the code as shipped (creator v21 integrated, route + town +
figures done). It implements the user's request (verbatim, typos normalised: 等奴=等級, 身仙天境=先天境, 修維=修為,
6多=越多):

> 以修為為等級。加入凡人境 1–20 級，只可能打兔子和做鎮上任務升級，木材／竹花草可以收集任務。只可以修練兵器百解。
> 凡人境 10 級後，要找到內功心法後學習，練功，或天材地寶可得到內力。要練出第一口內力可試衝擊後天境。衝擊境界失敗
> 會隨機降修為。等級越高，內力越多，成功率越高。後天境 1–30 級，練得內功才可對竹靈之類的妖怪打出傷害。後天境 10 級
> 後，練先天真氣才可衝擊先天境，衝擊境界失敗會隨機降修為。……可衝宗師，條件：氣海化液和武道真意，攻擊帶「意」，
> 像劍意，增加距離／多人功能／連擊／增加傷害之類的屬性。宗師 1–40 級。煉氣境是另一個體系，需要機緣／天材地寶，
> 引天地靈氣入體。等級、悟性、靈根、體質，都會影響可否引氣入體。藉靈根或功法吸納靈氣，存於四肢百骸與丹田氣海，
> 逐步改善凡胎、施展基礎術法，壽元增加。

and the user's binding answers: sequential martial order 凡人 → 後天 → 先天 → 武道宗師; 煉氣 starts only after the
雲夢宗 選拔 is passed and is a second track (the martial realm is kept); level ranges 凡人 1–20, 後天 1–30, 先天 1–30,
宗師 1–40, 煉氣 1–40, 築基 1–50, 金丹 1–60, 元嬰 1–70; levels count from 1 inside each realm, no global level is shown,
the 修為 bar is the progress to the next level, a breakthrough starts the new realm at Lv 1.

Everything player-visible is Traditional Chinese. Rules of the house stay: modules wrapped in
`try{(function(){'use strict';…})()}catch`, the frame loop never throws, `#dev` is the pristine demo, the Claris credit
(CC BY-NC 4.0, gacogames) stays, `src/xx/20-data.js` is generated (change `tools/gen-data.mjs`, never the file), no
per-frame allocations.

---

## 0. Decisions (summary)

| # | decision | why |
|-|-|-|
| D1 | Two tracks. **武道** (martial): 凡人境 1–20 → 後天境 1–30 → 先天境 1–30 → 武道宗師 1–40. **仙道** (immortal): 煉氣期 1–40 → 築基期 1–50 → 金丹期 1–60 → 元嬰期 1–70. The immortal track only exists after 引氣入體 (sect members only). | user answers |
| D2 | Internally every state has a **戰力境階 `P`** (float, on the *old* Lv1–50 scale). `P` is **cumulative**: every level gained adds the realm's step, every breakthrough adds the realm's jump. Combined `P_eff = max(Pm, Pi) + 0.25·min(Pm, Pi)`. Enemy stats, zone ranges, exp scaling and the data pack's curves stay keyed to `P`, so the shipped post-sect balance (楓谷 8–11 … 劍冢 15–20) survives unchanged. | a fixed P per (realm, level) either makes early breakthroughs a +5 P jump or late ones a power *loss*; the cumulative form never loses power and still rewards waiting with a higher chance |
| D3 | `XX.player.lv` stays an integer = `floor(P_eff)` for every legacy reader (enemy exp factor, pills, dummies, 87). Nothing player-visible shows it any more. | minimal churn across 10 modules |
| D4 | One new module **`src/xx/62-realm.js`** (owner: realm) owns the cultivation state, the realm tables at runtime, 修為 distribution, breakthroughs, 內力/先天真氣/氣海/真意/兵器熟練/靈氣, the 意 modifiers and the save key **`realm`**. 60-combat keeps the rules engine and reads realm data through `XX.realm`. | one owner per concept; 60 is already 2 100 lines |
| D5 | **Resources.** The existing `PL.mp` bar is the *martial* pool: **體力** for 凡人 (fast regen, mortal 兵器百解 costs), **內力** from 後天 on (max = cultivated 內力修為 + base). A new second bar `PL.sp` **靈力** exists only on the immortal track. `inner_qi` skills spend `mp`, `spirit_mana` skills spend `sp`, `hp_and_mana` spends `sp` + hp, 御劍 drains `sp`. | the data pack already splits `resource_type`; 內力 is literally "how much 內力 you have", as the user asks |
| D6 | **凡人 deal 0 damage to 妖** (every monster type; feedback 「無效」+「凡人之軀，傷不得妖物——需內力方能傷妖。」). They *can* hit humans (rivals, 林岫, dummies) and mundane animals (the new 野兔). 後天+ hurt 妖 normally; with an empty 內力 bar (< 1) the damage to 妖 is × 0.5 (「內力枯竭，傷妖乏力」). | user rule; 後天 implies 內功 by construction |
| D7 | 凡人 修為 comes **only** from 野兔 and 煙雨鎮 tasks (main quest, 鎮上差事 incl. gathering, 秦師父's 兵器百解 lessons). Dummies, drills and gathering themselves give 兵器熟練 / items, not 修為. | user rule |
| D8 | The forest needs 後天: stage 7 of the main quest (族長's 薦書) now requires 後天境; stage 5 (林口貨箱) is solved with 驅妖艾香 instead of killing 竹靈. Main-quest *indices* are unchanged (old saves keep working). | the route (town → 青冥林 → 天梯 → 選拔) must stay playable for a mortal start |
| D9 | Breakthroughs (T1 凡人→後天, T2 後天→先天, T3 先天→宗師, T4 引氣入體, T5–T7 immortal) are attempted from the 境界 panel; chance from level, 內力 / 真氣 / conditions, 悟性・體魄, pill, pity; cost = the full 內力 bar (or the 機緣 item for T4); failure = **random 修為 loss** (mean ≈ ½ level, max 1¼ levels, may cross the threshold, **never drops a realm**) + 3 min 「內息紊亂」. | user rules; level loss + bar refill + debuff stop spam without a hard daily lock |
| D10 | **宗師 threshold: 先天 Lv 10** + 氣海化液 + 武道真意 (any weapon type). | mirrors 「十級可衝關」 of the two earlier gates; 先天 1–9 is the 氣海 filling period, so 化液 and 真意 naturally land around 先天 10–16 |
| D11 | 意: 劍意 / 刀意 / 拳意 fully implemented (weapon type = equipped 佩刀: 劍, 刀, none = 拳); 槍意 is a data row for a future spear. Effects scale in four 宗師 bands (1–10, 11–20, 21–30, 31–40). | the player model only carries a sword; 拳 is free |
| D12 | 引氣入體 = T4, after joining; the 入門儀式 gives 開脈通玄靈丹 and the sect's 洗靈池 gives one free 機緣 every 15 min of play. Flight (御劍) unlocks at 煉氣 1 (drains 靈力). **Migrated sect members get 煉氣 and keep flight**; 跳過序章 starts at 後天 1 + 煉氣 1 (「入宗時長老為你引氣入體」). | user: "members of the sect must stay members and keep flight" |
| D13 | 築基 / 金丹 / 元嬰: tables, chance formulas, panel rows and save fields are implemented; their breakthrough pills have **no source in the current content** (debug can grant) and the rows show 「後續開放」. | user: implement 煉氣 fully, later realms as data/progression |
| D14 | 壽元 is shown (凡人 70 載 … 元嬰 1 000+ 載) and has **no gameplay effect** (no ageing clock exists). | honest scope |
| D15 | Creator: 起始境界 = **凡人境・一級**. The creator never offered higher realms in-game (charcreate.md §5.7 already forced Lv1 後天); only the two text lines change. | user answer |

---

## 1. How progression works today (map of the shipped code)

| concern | where | today |
|-|-|-|
| level / exp | `60-combat.js` §A `gainExp` (l.169), `levelUp` (l.180), `expToNext` = `DB.level(lv).exp` | one global Lv1–50 from `data/json/realms_levels.json` (exp_to_next 120·lv^1.68 …); overflow carries; `levelup` + `realm(tier,name)` events; banner 「突破・先天境」 at tier changes |
| realm mapping | `20-data.js` `DB.levels[1..50]` `{exp,hp,res,statPts,skillPts,tier,realm,sub,resName,track,event,bonus}` | 後天 1–7, 先天 8–14, 宗師 15–20, 煉氣 21–30, 築基 31–40, 金丹 41–50 (screenshot) |
| stats per level | `60 recalc()` l.97 | `hpMax = L.hp + vit·24`; `mpMax = L.res + spirit·16` (Lv1: 420 / 240); base stat = 10 + Σ bonus.all; 5 stat pts/lv (+5 at 10/20…), skill pts 1 odd / 2 even |
| skills gating | `60 canLearn` l.208 (`PL.lv < sk.lv` → 「需達 Lv.N（境界）」), `85 learnGate` (mortal: only jw/jn/mo/mu) | data `unlock_level` 1–50; ascend at Lv 21 (`isAsc`), `syn_02` needs Lv 20 |
| resource | single bar `PL.mp`, name `PL.d.resName` (內力 / 靈力 by tier) | flight (50-player) drains `mp`; 打坐 `Z` restores 3 %/7 % per s (`50 T.medHpPct/medMpPct`) |
| enemies | `70-enemies.js` `statsOf(type, lv)`: hp = 300 + 80lv + 9.5lv², atk ≈ 6.5 % of the reference player's hp at `lv`, exp = expToNext(lv)/(5+1.1lv) × (elite 4, boss 40); reward factor by `e.lv − PL.lv` (+6 %/lv above, −12 %/lv below) | zones `05-world-early.js` l.852: 林口 1–3, 青冥林 2–5 (+1 night), 溪西林/靈竹林 3–6, 古林深處 4–7, 虎嘯岩 8, 天梯 3–12, 碧玉湖 4–7, 楓谷 8–11, 後山 8–12, 寒潭 10–15, 劍冢古道 12–16, 劍冢 15–20 |
| damage | `60 computeHit / damageEnemy` | FinalDmg = Σstat·w · mult · elem · 100/(100+def(1−pen)) · crit · syn; no realm term |
| town (85) | main quest stages 0–9 (`MAIN`), jobs `JOBS` (3 deliver, 4 hunt 妖), copper/material drops for kills in `lv[1] ≤ 6` / forest zones, dojo drills with immortal 木人樁 | no exp rewards at all; s5 kills three Lv 1 竹靈 at the 林口 crate; `joinSect()` = +3 skill pts, +50 靈石, flight |
| route (87) | rivals L1–L10 lv 3 → 12 (`RIVALS` l.220), exp `expToNext(lv)·0.22` once per slot (named ×0.7), 林岫 `max(11, PL.lv+1)`, 測靈碑 root from most-cast element, 問心 passive, flight gate `XX.flags.flight = joined` | |
| rabbits | engine `rbUpdate/rbHit` (44 pet rabbits 「垂耳兔」, 2 hp, 摸摸 affection); `85 XX_noRabbit` keeps them out of the town, 青冥林, 林口 and the plaza | not an XX enemy, no reward |
| hero (52) | `modSources`: 命格 / 靈根 mods (`exp` capped +6 %), roots `{metal…earth}` + grade 天/地/真/雜/異 known after the stele | no realm effect |
| HUD (80) | `#xhPF` tablet `vert(realm)` + 「N 級」 + 修為 % bar; sheet `renderSheet()` l.1810 = the screenshot panel (ladder from `DB.levels`, 「下一重境界：先天境（8 級突破）」); enemy plates 「name N級」, zone banner 「lv0–lv1 級」 | |
| saves | `XX.save` blob `yunmeng.save.v1`, keys `player` (v1: lv, exp, alloc, pts, stones, learned, equipped, hp, mp), `town` v1, `route` v1, `hero` v1, `pos`, settings | |
| creator (82) | 「起始境界：後天境・初窺門徑（Lv1）」 (l.753, l.1016) | |

---

## 2. Core model

### 2.1 Realm table (generated into `DB.realm2` by `tools/gen-data.mjs`, §9)

| idx | id | 名 | track | lv | P step / lv | entry jump | entry bonus {all stats, stat pts, skill pts} | stat pts per level | skill pts per level | 壽元 (載) | bar |
|-|-|-|-|-|-|-|-|-|-|-|-|
| 0 | `fan` | 凡人境 | m | 1–20 | 0.05 | (start P = 1.00) | start: 5 stat, 3 skill | +1 each even lv | +1 at lv 4/8/12/16/20 | 70 | 體力 |
| 1 | `houtian` | 後天境 | m | 1–30 | 0.24 | +0.45 | +3, +5, +2 | +1 | +1 each even lv | 90 | 內力 |
| 2 | `xiantian` | 先天境 | m | 1–30 | 0.22 | +0.80 | +5, +6, +1 | +1 | +1 each 3rd lv | 120 | 內力 |
| 3 | `zongshi` | 武道宗師 | m | 1–40 | 0.20 | +1.20 | +4, +8, +2 | +1 | +1 each 3rd lv | 150 | 內力 |
| 4 | `lianqi` | 煉氣期 | i | 1–40 | 0.30 | (start Pi = 4.00) | +3, +5, +2 | +1 each even lv | +1 each 3rd lv | 120 + lv | 靈力 |
| 5 | `zhuji` | 築基期 | i | 1–50 | 0.22 | +1.50 | +10, +10, +3 | +1 | +1 each 3rd lv | 200 + 2·lv | 靈力 |
| 6 | `jindan` | 金丹期 | i | 1–60 | 0.20 | +2.00 | +14, +12, +4 | +1 | +1 each 3rd lv | 500 + 5·lv | 靈力 |
| 7 | `yuanying` | 元嬰期 | i | 1–70 | 0.20 | +3.00 | +35, +15, +5 | +2 | +1 each 3rd lv | 1000 + 10·lv | 靈力 |

("each even lv" = on reaching an even level; points are granted on level-up and taken back with a level lost to a failed
breakthrough, but never below 0 unspent — a lost level whose points are already spent simply leaves `statPts` at 0.)

Sub-stage names (shown under the level; band = level range):

| realm | bands |
|-|-|
| 凡人境 | 初學乍練 1–5 · 粗通拳腳 6–10 · 身強體健 11–15 · 凡境圓滿 16–20 |
| 後天境 | 初窺門徑 1–7 · 氣血貫通 8–15 · 鍛骨洗髓 16–23 · 後天圓滿 24–30 |
| 先天境 | 打通經脈 1–8 · 真氣外放 9–16 · 罡氣初成 17–24 · 先天圓滿 25–30 |
| 武道宗師 | 意境初生 1–10 · 意境小成 11–20 · 意境大成 21–30 · 意境圓滿 31–40 |
| 煉氣期 | 初期 1–10 · 中期 11–20 · 後期 21–30 · 圓滿 31–40 |
| 築基期 | 初期 1–12 · 中期 13–25 · 後期 26–38 · 假丹 39–50 |
| 金丹期 | 初期 1–15 · 中期 16–30 · 後期 31–45 · 圓滿・孕嬰 46–60 |
| 元嬰期 | 初期 1–17 · 中期 18–35 · 後期 36–52 · 化神之機 53–70 |

### 2.2 戰力境階 P (internal)

State per track: `{ r: realm idx, lv, xp, hist: [break levels of the earlier realms of this track] }`.

```
Pm = 1.00 + 0.05·(b0 − 1)                         // 凡人 levels before the T1 breakthrough (b0 = level at success)
       + 0.45 + 0.24·(b1 − 1)                     // 後天 (only if reached; the current realm uses lv instead of b)
       + 0.80 + 0.22·(b2 − 1)                     // 先天
       + 1.20 + 0.20·(lv − 1)                     // 宗師
Pi = 4.00 + 0.30·(b4 − 1) + 1.50 + 0.22·(b5 − 1) + 2.00 + 0.20·(b6 − 1) + 3.00 + 0.20·(lv − 1)   (same pattern)
P_eff = immortal ? max(Pm, Pi) + 0.25·min(Pm, Pi) : Pm
PL.lv = max(1, floor(P_eff + 1e-6))       // legacy integer, never shown
```

A level lost on a failed breakthrough removes its step; nothing else ever lowers P. `XX.realm.P()` is cached and
recomputed only on level / breakthrough / load (no per-frame work).

**Canonical path** (used for data-pack gating, labels and tuning): break at 凡人 12, 後天 22, 先天 16.
Canonical P: 凡人 1 = 1.00, 凡人 12 = 1.55 · 後天 1 = 2.00, 10 = 4.16, 22 = 7.04 · 先天 1 = 7.84, 10 = 9.82,
16 = 11.14 · 宗師 1 = 12.34, 20 = 16.14, 40 = 20.14. Fastest path (thresholds 10/10/10) reaches 宗師 1 at P 8.04;
slowest (caps 20/30/30) at P 17.74 — both legal; the chance formulas (§4) make the trade-off.

**Labels** (`XX.realm.label(P)`, for enemies / zones / rivals): walk the canonical path; `P < 2.00` → 凡人,
`< 7.84` → 後天 `1 + (P − 2)/0.24`, `< 12.34` → 先天 `1 + (P − 7.84)/0.22`, else 宗師 `1 + (P − 12.34)/0.2`
(> 40 → 「宗師圓滿」). Floor the level. Text 「後天 12 級」.

### 2.3 修為 per level

```
E(P)  = 10 · P^1.5                                 // 修為 of one equal-power normal kill
need  = 凡人: 20 + 8·lv                             // 28 … 172 (Lv1→10 = 540, Lv1→20 = 1 900)
        others: round(E(P_eff) · K(realm, lv))
K: 後天 2.5 + 0.12·lv · 先天 3.5 + 0.12·lv · 宗師 4.5 + 0.12·lv
   煉氣 3 + 0.10·lv · 築基 5 + 0.10·lv · 金丹 6 + 0.10·lv · 元嬰 7 + 0.10·lv
```

K = equal-power kills per level. Sample needs (canonical path): 後天 1 = 74, 10 = 314, 20 = 823, 29 = 1 540;
先天 1 = 795, 10 = 1 446, 20 = 2 459; 宗師 1 = 2 003, 20 = 4 474, 39 = 8 174. Kills per band (equal P):
後天 1→22 ≈ 80, 先天 1→10 ≈ 37, 先天 1→16 ≈ 67, 宗師 1→40 ≈ 269, 煉氣 1→40 ≈ 195.

- At the realm's top level 修為 fills to `need` and stops (bar shows 「圓滿」; the overflow is lost, toast once
  「修為已至圓滿，當尋突破」).
- Gains: `XX.realm.gain(n, src)` multiplies by `1 + D.exp/100` (悟性 + 命格, as today) then splits by **主修**
  (focus): `'m'` 100/0 (only choice before 引氣入體), `'mix'` 50/50 (default after), `'i'` 0/100. Quest 修為 of
  煙雨鎮 tasks is martial only. `src` = `'kill' | 'quest' | 'rival' | 'boss' | 'med' | 'item'`.
- Kill reward: `E(e.p) · mult · f(e.p − P_eff)`, mult: normal 1, elite 2.5, boss 12, `type.expMul` (古木精 3),
  summon 0.25; `f(d) = d ≥ 0 ? 1 + 0.06·min(d, 5) : max(0.1, 1 + 0.12·d)` (unchanged formula, P units).
  Rabbits: fixed (§3.1).

### 2.4 Derived stats (60 `recalc()` changes)

- **Level row**: `L = XX.realm.row()` = data-pack row interpolated at `P_eff` (`hp`, `res` from `DB.levels[floor]`
  → `[ceil]`, linear; P > 50 extrapolates the 49→50 slope). `L.realm/sub/resName/track` come from the realm state.
- **Base stat** = 10 + Σ `all` bonuses of every realm entered (both tracks).
- `hpMax = (L.hp + vit·24)·(1 + mod('hp')/100 + 凡胎)` with 凡胎 = 0.012·煉氣lv (+0.015·築基lv …, i.e. 四肢百骸洗練).
- **Martial bar** `mpMax`:
  - 凡人 (體力): `60 + 2·lv + 4·vit` (Lv1 = 102), regen `5 + 0.2·agi` /s;
  - 後天+ (內力): `40 + N + 8·spirit` (`N` = 內力修為 §4.1) × (1 + mod('mp')/100) × (化液 ? 1.15 : 1),
    regen `0.45·spirit·(1 + mod('mpRegen')/100) + 0.004·N` (× 1.1 after 化液).
- **靈力** `spMax = base_i + 8·spirit`, base_i: 煉氣 `60 + 10·lv`, 築基 `500 + 15·lv`, 金丹 `1300 + 20·lv`,
  元嬰 `2600 + 30·lv`; regen `0.3·spirit + 0.5 + 0.05·lv` (× 靈氣濃度 while 打坐).
- `pdef × (1 + 0.008·煉氣lv)`; everything else as today.
- Mirrors: `PL.p, PL.pm, PL.pi, PL.realm` (primary track name), `PL.rlv`, `PL.resName` (體力/內力), `PL.sp, PL.spMax`.

**Totals check** (canonical path at 宗師 1, P 12.34): stat points 5 + 6 + (5 + 21) + (6 + 15) + 8 = **66** vs old
Lv 12 = **65**; per-stat base 10 + 3 + 5 + 4 = **22** vs old Lv 12 = 18 / Lv 14 = 24; skill points 3 + 3 + (2 + 11) +
(1 + 5) + 2 = **27** vs old Lv 12 = **22** (+5 because more 江湖 arts are now realm-gated instead of level-gated).

### 2.5 Equipment and existing skills

- 佩刀 items now carry a weapon type: 木劍 `woodSword` → 劍, 精鋼快意刀 `eq_wp_01` → 刀, none → 拳; new smith item
  青鋼劍 `qgSword` (劍, 外功 +20, 70 文, upgrade like the 刀). 紅纓槍 (槍) is a data row only (not sold; the player
  rig draws one sword mesh for every type — known limitation). Numbers unchanged.
- The four 兵器百解 starters stay equipped for every new character and are castable by 凡人 with 體力.
- Skills whose requirement (§9) is above the player's realm are unequipped on load (the slot falls back to the jw
  starter of that slot, learned for free) and show 「境界未至」 in the book; learned ranks are never removed.

### 2.6 Save (`yunmeng.save.v1`)

New key **`realm`** (written by 62 with the combat autosave, and `XX.save.flush()` after every breakthrough):

```js
{
  v: 1,
  m: { r: 0..3, lv, xp, hist: [b0?, b1?, b2?] },          // martial; hist = break levels (T1, T2, T3)
  i: null | { r: 4..7, lv, xp, hist: [] },                 // immortal (null until 引氣入體)
  focus: 'm' | 'mix' | 'i',
  N: 0,                 // 內力修為 (float)
  zq: 0,                // 先天真氣 縷 (float)
  qh: 0, yh: 0,         // 氣海 fill %, 化液 % (0..100)
  xf: { tuna: 0|1, xiantian: 0|1, yinqi: 0|1 },           // 心法: 吐納心法, 紫霞先天功, 雲夢引氣訣
  yi: { sword: 0|1, sabre: 0|1, fist: 0|1, spear: 0|1 },  // 武道真意
  prof: { sword: 0, sabre: 0, fist: 0, spear: 0 },        // 兵器熟練 0..1000
  tries: { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0, T6: 0, T7: 0 },   // failures since the last success (pity)
  cd: { brk: 0, wash: 0, wuyi: {} },                      // play-seconds left: breakthrough lockout, 洗靈池, 悟意 per site
  sp: -1,               // current 靈力 (-1 = full)
  scrap: { pawn: 0, wu: 0, ye: 0 },                       // 武林秘籍殘頁 sources taken
  lessons: 0,           // 秦師父 兵器百解 lessons bitmask (5 bits)
  flags: {},            // one-time 機緣 nodes, tutorials, first-clear pills
  mig: null | 'p1:<lv>:<exp>'                              // set once by the migration (§2.7)
}
```

`player` becomes **v 2**: same fields plus `lv = floor(P_eff)` and `exp = 0` kept for legacy readers; `prog: 1` once
any 修為 was earned (85 `playerProgress()` and 80 `hasSave()` also return true when `realm` exists with any
`m.lv > 1 || m.xp > 0`). `town`, `route`, `hero` keep their shapes (`town.jobs` / `town.gather` are added *inside*
`town` v1 with defaults by its existing `migrate()`, which preserves unknown fields).

Loading: `fixRealm(o)` clamps every field (realm idx by track, lv to the realm range, xp ∈ [0, need), N ≤ 1.5·cap,
zq ≤ cap + 2, qh/yh 0..100, booleans 0/1), drops unknown keys inside `realm`, never throws; corrupt → migration.

### 2.7 Migration of every existing save kind (62, at module load and again at `XX.onReady`, before 80 reads `pos`)

Run only when `realm` is absent and a `player` save exists. Let `L = player.lv`, `Pold = L + exp / expToNext_old(L)`
(old data table, still in `DB.levels`), `T = town`, `R = route`.

| old save | detection | martial | immortal | extras |
|-|-|-|-|-|
| new / no `player` | — | — (new game writes 凡人 1) | — | — |
| mortal in town, main 0–7 | `!T.sect && T.main ≤ 7` | 凡人 `min(20, 1 + 3·(L−1) + floor(3·frac))` | null | none (must do the new stage-7 steps) |
| mortal on the route, main 8 (forest / camp / climb / plaza) | `!T.sect && T.main === 8` | 後天 by canonical inverse of `max(2.0, Pold)` (cap 後天 30; `Pold ≥ 7.84` → 先天 inverse) | null | 吐納心法 learned, `N = 0.5·cap`; if 先天: 紫霞先天功 learned |
| joined / legacy pre-town / 跳過序章 | `T.sect` or `T.born ∈ {legacy, skip}` | `Pold ≤ 20`: both tracks at `Pt = Pold / 1.25`: martial = canonical inverse of `max(2.0, Pt)`; `Pold > 20`: 宗師 40 | `Pold ≤ 20`: 煉氣 `1 + (max(4, Pt) − 4)/0.3` (cap 40); old 21–30 → 煉氣 `20 + round((L−21)·20/9)`; 31–40 → 築基 `1 + round((L−31)·49/9)`; 41–50 → 金丹 `1 + round((L−41)·59/9)` | 吐納 + 先天功 + 引氣訣 as implied; 宗師 → `qh = yh = 100`, 真意 of the equipped weapon type (劍 if none); `prof[type] = min(1000, 60·L)`; **flight kept** |

`hist` for migrated realms is the canonical path (12 / 22 / 16), so `P_eff` ≈ `Pold`: old Lv 8 → 後天 19 (Pm 6.32) +
煉氣 9 (Pi 6.4) → P_eff = 6.4 + 0.25·6.32 = 7.98; old Lv 12 → 先天 9 (9.6) + 煉氣 19 (9.4) → 11.95; old Lv 20 →
宗師 19 (15.94) + 煉氣 40 (15.7) → 19.9. Remaining drift ≤ ±5 % (old Lv 21+: ±10 %).

Points: `newStat = Σ` stat points of the new path; if `Σ alloc > newStat` → free respec (alloc 0) + toast
「境界重修：屬性點已退回，請重新分配」, else `statPts = newStat − Σ alloc`. `skillPts = max(old skillPts, newSkill −
spent)`; learned skills always kept (§2.5 handles locked ones). One toast: 「境界重修：舊修為折算為 後天境 19 級・煉氣期 9 級」.
`mig = 'p1:L:exp'`, `player` rewritten as v2, `XX.save.flush()`. A second load never migrates again.

Hero (52) saves are untouched. Old `route.paid` stays (rival exp already paid is not paid twice).

---

## 3. 凡人境 1–20 (town content; owners 05, 45, 70, 85, 62, 60)

### 3.1 野兔 (the only animal a mortal levels on)

- New 70 type **`yetu` 野兔**: `mundane: true` (not 妖), `passive: true`, no attacks, `hp` fixed **60**, `def` 0 (two to three
  basic hits at 凡人 1), speed 5.5, flee AI (on hit or player < 5 m: 6–9 m zig-zag hops, 0.3 s hop, re-idle after 2 s
  out of 7 m), `r .28 h .4`. New primitive model `hare` (body ellipsoid, head, two long ears, puff tail, brown-grey
  `#9c8670` / belly `#d9cdb8`, ≤ 300 tris, ear flop + hop squash in the VS like the existing toon models) — visibly
  different from the white engine 垂耳兔 pets.
- 修為 per 野兔: 凡人 `4 + floor(lv/3)` (Lv1 4, Lv10 7, Lv19 10); 後天+ 1. No 靈石; drops 兔皮 `harePelt` 30 %
  (sell 4 文), 兔肉 `hareMeat` 30 % (sell 3 文; 許掌櫃 cooks 3 → 酒菜 buff).
- Zones (new in `05-world-early.js` `zones`, `kind:'meadow'`, `safe` stays false for spawning but `noAggroStart`):
  **`meadowE` 東郊草坡** centre (76, −288) r 22, **`meadowW` 西園荒地** centre (−80, −322) r 16. Population
  `{ cap: 7 / 5, mix: [['yetu', 1]], respawn 25 s, minSpawnDist 12 }`. Both lie in the strips between the town shelf
  and the `town` safe circle (probe of 2026-12-17: walkable `S` cells at x 60–90 and x −90…−70, z −340…−230).
  **STEP 2 must re-probe** (walkable, not water, slope < 0.6, reachable from the town on foot through a gate,
  `XX_noRabbit` and `W.isSafe` unaffected for monsters) and move the centres to the nearest valid ground if needed
  (fallback: the 菜畦 fields inside the town edge with `cap 4`).
- `canStand` (70): `W.isSafe(x,z)` blocks spawns **unless** `t.mundane && zone.kind === 'meadow'`. `XX_noRabbit`
  (85) additionally refuses both meadow circles (+4 m) so engine pet rabbits never mix with the huntable hares.
- Engine pet rabbits killed with `rbHit` give nothing (unchanged).

### 3.2 Gathering: 木材 / 青竹 / 花草

- 24 gather nodes as town-layout props (`05-world-early.js` `TD.props`, `kind:'gather'`, `res:'wood'|'bamboo'|'herb'`):
  木材「枯枝堆」 ×8 (meadows + the woodlot north of 沈家小院), 青竹「竹叢」 ×7 (meadow edges, canal banks without
  boats), 花草「野花草」 ×9 (meadows, 菜畦, temple slope). Exact positions chosen in STEP 2 on probed ground, ≥ 6 m apart.
- 45-town draws them as one small instanced batch (3 meshes: woodpile 60 tris, bamboo clump 120, flower tuft 50;
  ≤ 3 draws, visibility bit per instance via `XX.town.gatherVis(id, on)`); hidden for 120 s after a pick.
- 85 interaction: 〔F〕「採集」 → 1.2 s channel (cancel by moving) → item ×1 (20 % ×2): `wood` 木材 (sell 1),
  `bamboo` 青竹 (sell 2), 花草 picks one of `herb` 艾草 (exists) / `honeysuckle` 金銀花 (sell 3) / `mint` 薄荷 (sell 2).
  兵器熟練 +0; 修為 +0 (quests pay, §3.4). Usable by everyone (後天 players can still farm materials).

### 3.3 兵器百解 (the only martial art a mortal may practise)

- **Faction gate**: 凡人 can learn/equip **only `jw`** skills (85 `learnGate` → 「凡人只能修練兵器百解」); `jn/mo/mu`
  open at 後天 1; 仙門/仙法 factions need sect + 煉氣 (§9).
- **兵器熟練** (`prof[type]`, 0..1000) for the equipped type (劍 / 刀 / 拳; 槍 later). Gain per landed basic or `jw`
  hit (≥ 0.3 s apart): `+max(0.1, 1 − prof/1100)`. Hits on 木人樁 and 野兔 cap at 200 (熟練).
  秦師父 lessons +30 each. Tiers and effects (that type only, via `modSources`):

  | tier | prof | effect |
  |-|-|-|
  | 生疏 | 0 | — |
  | 入門 | 50 | 外功 +3 % |
  | 熟練 | 200 | 外功 +6 %, 攻速 +4 % |
  | 精通 | 500 | 外功 +10 %, 攻速 +6 %, 暴擊 +2 — **required for 悟意 (§5.1)** |
  | 化境 | 1000 | 外功 +14 %, 攻速 +8 %, 暴擊 +4 |

  (≈ 540 real hits to 精通, ≈ 1 800 to 化境: mid-後天 and mid-先天 on a normal path.)
- **秦師父's 兵器百解 lessons** (青竹武館, after main stage 3, 凡人 3+; one-time, 修為 counts as a town task):

  | # | 名 | task (real controls, dummies at the posts) | reward |
  |-|-|-|-|
  | 1 | 握兵 | equip a 佩刀 (or 拳) and land 20 basic hits | prof +30, 修為 30 |
  | 2 | 三連 | 5 full 3-hit combos within 30 s | prof +30, 修為 40 |
  | 3 | 身法 | 5 perfect dodges on 秦師父's cue (existing dodge drill) | prof +30, 修為 40 |
  | 4 | 招式 | 5 hits with `Q` and 5 with `E` | prof +30, 修為 50 |
  | 5 | 實戰 | 10 野兔 within 4 min | prof +40, 修為 60 |

### 3.4 鎮上差事 (town tasks that pay 修為)

Mortal 修為 reward = `base + 4·凡人lv` (後天+: `E(P_eff)·1.0`, they are trivial errands by then). One active task per
giver; the giver offers again 60 s after a hand-in. Copper as listed. Tracker shows active tasks under the main quest.

| id | giver | name | need | copper / item | 修為 base |
|-|-|-|-|-|-|
| `g_wood` | 許掌櫃 (客棧) | 劈柴 | 木材 ×6 | 15 文 | 30 |
| `g_bamboo` | 吳貨郎 (雜貨) | 收青竹 | 青竹 ×5 | 18 文; first time 武林秘籍殘頁 | 30 |
| `g_herb` | 葉郎中 (回春堂) | 採藥 | 花草 ×6 (any mix) | 20 文; first time 武林秘籍殘頁 | 34 |
| `g_tea` | 阿蓮 (茶館) | 新茶 | 薄荷 ×3 + 金銀花 ×3 | 清茶 ×2 | 30 |
| `g_coal` | 周鐵匠 | 送柴炭 | 木材 ×8 | 精鐵淬火石 ×1 | 34 |
| `r_hare` | 許大娘 (農家) | 野兔擾田 | 野兔 ×5 | 12 文 + 乾糧 | 30 |
| `d_*` | 鏢局告示 | 送件 (existing 3) | — | as today | 26 |
| `h_*` | 鏢局告示 | 獵妖 (existing 4) | — | as today | `E(P)·2`; **needs 後天** (board shows 「需後天境」) |

### 3.5 Main quest changes (85; indices unchanged)

- **s4 → s5**: 阿武 adds 「林口的竹靈刀槍不入，凡人傷它不得。拿這束驅妖艾香去，點起來牠們自會退開。」 and gives
  `moxa` 驅妖艾香 (quest item). **s5** text 「出鎮西柵門，到林口竹叢點起驅妖艾香，取回貨箱」. The three Lv 1 竹靈 still
  spawn; at the crate 〔F〕「點燃艾香」 (2 s channel) → smoke FX, 竹靈 turn `passive`, flee 15 m and despawn after 6 s
  → crate takeable. Attacking them shows the immunity feedback (teaches the rule). Old saves at s5 get `moxa` on load.
- **修為 rewards** (martial, `src:'quest'`): s1 10, s2 20, s3 60 (20 per drill), s4 10, s5 80, s6 60 (total 240).
- **s7 「薦書」** gains sub-steps owned by 62 (`XX.realm.questStep()`; 85 `quest()` asks it while `main === 7`):

  | sub | tracker title | text | target |
  |-|-|-|-|
  | a | 凡人修行 | 族長：「林中妖物，凡人刀劍傷它不得。」做鎮上差事、採集、獵野兔（凡人境 n/10 級） | 鏢局告示 / nearest giver with an open task |
  | b | 內功心法 | 集齊武林秘籍殘頁（n/3），交給青竹武館秦師父 | next 殘頁 source |
  | c | 練出內力 | 按 Z 打坐，練出第一口內力（內力 n/10） | none (HUD hint 〔Z〕) |
  | d | 衝擊後天 | 打開角色面板（B）・境界，衝擊後天境 | none |
  | e | 薦書 | 回沈氏祠堂見族長 | npc elder |

  The elder gives the 薦書 only when `m.r ≥ 1`. His lines: (a–d) 「林中妖物，凡人刀劍傷它不得。你先修出內力，破入後天境，
  我再修書薦你上山。」 (e) 「好，好！內力已成，竹林裡的東西再也奈何不了你。薦書在此。」
- s8 (route) unchanged; a mortal walking into a forest zone gets once per entry the banner 「青冥林・妖物橫行」 and toast
  「凡人之軀傷不得妖物，先練出內力再來。」 (no hard wall).

### 3.6 Immunity of 妖 (60)

`damageEnemy(e, …)`: when `XX.realm.isMortal()` and `e.yao` (default **true** for every 70 `TYPES` entry except
`yetu`; rivals, 林岫, dummies, figures are `yao:false`) → `dealt = 0`, no knockback, no status, `e.hitT` flash grey,
float 「無效」 `#b9b2a6` (≤ 1 per 0.4 s per enemy), toast ≤ 1 per 6 s 「凡人之軀，傷不得妖物——需內力方能傷妖。」,
`XX.emit('immune', e)`. 後天+ with `PL.mp < 1`: × 0.5 and toast ≤ 1/8 s 「內力枯竭，傷妖乏力」. 妖 still hit mortals.

### 3.7 Mortal pacing (targets; verified by the STEP 2 bot)

| band | content | 修為 | minutes |
|-|-|-|-|
| 凡人 1 → 6 | main quest s0–s6 (240) | 220 | 12–15 |
| 6 → 10 | lessons 1–5 (220), 2–3 gathering tasks, ~15 野兔 | 320 | 10–12 |
| 10 → breakthrough | 殘頁 ×3 + 心法, 打坐 to 10 內力 (100 s), 1–3 attempts; typical success at 凡人 10–13 | — | 8–15 |
| **new game → 後天 1** | | | **≈ 35–45** |
| 凡人 10 → 20 (optional, safer) | repeat tasks (~1.5 tasks / level) + 野兔 | 1 360 | 25–30 more |

---

## 4. 內功心法、練功、天材地寶 and the martial breakthroughs (62)

### 4.1 內力修為 `N`

- Cultivation by 打坐 needs 吐納心法 (`xf.tuna`); 天材地寶 (老山參) add `N` without it (RC-3). Cap by realm/level (the cap only limits *gains*; `N` is never lowered when a failed breakthrough drops the level, RC-2): 凡人 `10 + 2·(lv − 10)` (Lv10 10, Lv20 30; 0 below 10) ·
  後天 `30 + 6·lv` (36–210) · 先天 `220 + 8·lv` (228–460) · 宗師 `480 + 10·lv` (490–880).
- **練功 = 打坐 (`Z`, existing)**: after `medDelay`, while the martial bar is ≥ 99 % full, `N += rate·dt` up to the cap:
  `rate = base · (1 + 0.03·(spirit − 10)) · (1 + mod('neili')/100) · site`, base 凡人 0.10, 後天 `0.12 + 0.01·lv`,
  先天 `0.30 + 0.012·lv`, 宗師 `0.60 + 0.015·lv` /s; site × 1.2 in 沈氏祠堂 / 土地廟 / 溪畔石龕 / sect zones.
  (凡人: first 口 = 10 點 in ≈ 100 s.) Floating 「內力 +1」 every whole point (≤ 1/s), aura FX already in 50.
- **一口內力 = 10 點**; the panel shows `N` as 「內力 2.4 口（24 / 30）」.
- 天材地寶 (§7.4) can push `N` to 150 % of the cap (「藥力化開」).

### 4.2 心法 sources

| 心法 | key | where | requirement | effect |
|-|-|-|-|-|
| 《吐納心法》（江湖內功・入門） | `tuna` | 秦師父 assembles 3 武林秘籍殘頁 `it_38`: ① 吳貨郎 `g_bamboo` first hand-in ② 葉郎中 `g_herb` first hand-in ③ 永和當鋪 錢朝奉: buy 60 文 **or** trade 前朝古錢 | 凡人 ≥ 10 to assemble (殘頁 collectable earlier) | 內力 cultivation; free `jn_p_01` 小周天吐納 (learned, equippable from 後天 1); HUD hint 「按 Z 打坐，運轉吐納心法」 |
| 《紫霞先天功》 | `xiantian` | 溪畔石龕 (shrine, −181, −86): 〔F〕「參悟石壁」 5 s channel (when 後天 ≥ 10; before: 「石壁上刻著些看不懂的紋路……」) | 後天 ≥ 10 | 先天真氣 cultivation |
| 《雲夢引氣訣》 | `yinqi` | 入門儀式 (joinSect) | sect | 靈氣 吐納 after 引氣入體 |

### 4.3 先天真氣 (縷) — 後天 ≥ 10 with 紫霞先天功

Cap `3 + floor((lv − 10)/4)` (3 at 後天 10 … 8 at 後天 30). While 打坐 with the bar ≥ 99 %: `zq += dt / 45 ·
(1 + 0.02·(com − 10)) · site`; each completed 縷 drains 20 % of `mpMax` (the bar must refill, which 打坐 does).
先天無漏花 +2 縷 (may exceed the cap by 2). On T2 success `zq → 0` and `qh = 5·縷` (真氣入氣海).

### 4.4 氣海 (先天): 氣 → 液

`qh` 0..100: while 打坐 in 先天 with the bar ≥ 99 %: `+0.25 %/s · (1 + lv/30)` (≈ 6 min at 先天 1).
化液 `yh` 0..100 runs only when `qh = 100` **and** 先天 ≥ 10: `+0.2 %/s · (1 + 0.02·(com − 10))` (≈ 8 min);
天山千年雪蓮 +30. At 100: banner 「氣海化液」 / 「真氣凝液，內力如潮」, permanent 內力 max × 1.15, regen × 1.1.

### 4.5 Breakthrough mechanic (shared)

- Opened from the 境界 panel (§8.2). Preconditions shown as a checklist; the button is enabled only when all are ✓.
- **Global conditions**: `XX.state === 'play'`, alive, on the ground (not flying / swimming / riding the ferry), no
  aggro'd enemy within 25 m and no duel running, `cd.brk = 0`, martial bar ≥ 90 % (T1–T3, T5–T7). Cost: the whole
  martial bar is spent (T1–T3) / the 靈力 bar (T5–T7) / the 機緣 item (T4), success or not.
- Sequence (4 s, player `invuln`, input locked via `XX.lockMove('realm')`): auto 打坐 pose → 3 rising aura rings
  (`XX.fx.ring` r 1.5 → 3, element `lilac`) + light `XX.fx.pillar` style 1 + camera trauma .2 → result.
- **Success**: realm `r+1`, lv 1, xp 0, `hist` push, entry bonus (stat/skill points, all stats), full heal, banner
  (gold) 「突破・後天境」 + sub (§8.4), `XX.fx.pillar` style 2 + petals + `lotus`, event `breakthrough(id, true)` and the
  legacy `realm(idx, name)`, `tries[id] = 0`, `cd.brk = 60`, save + flush.
- **Failure**: 修為 loss `U · need(lv)` with `U = 0.15 + 1.1·r²` (r uniform 0..1; mean ≈ 0.52 level, max 1.25 level),
  subtracted from `xp`; while `xp < 0` and `lv > 1`: `lv−1, xp += need(lv)`; floor `lv 1, xp 0` — **the realm never
  drops**, but the level may fall below the threshold (the player must re-earn it). Status 「內息紊亂」 (player
  status, 180 s: 氣血上限 −10 %, 內力回復 −50 %, `cd.brk = 180`; 安神靜氣紫檀線香 `it_44` clears it, sold at 土地廟
  15 文 and by the sect quartermaster later), dark `XX.fx.burst`, float 「修為 −86」 `#ff8a7a`, banner
  「衝關失敗」 / 「修為倒退 86（凡人境 12 → 11 級）」, `tries[id]++` (pity), event `breakthrough(id, false, info)`.
- Chance `c` is clamped to **[5 %, 95 %]**, rounded to an integer % for display and roll.

### 4.6 Formulas

`com` = 悟性, `vit` = 體魄 (current stats, incl. mods). `pity = min(20, 5·tries)` unless noted. `pill` = the
transition's pill if ticked in the panel (consumed on the attempt).

| id | transition | requirements | chance % |
|-|-|-|-|
| T1 | 凡人 → 後天 | 凡人 ≥ 10, `N ≥ 10` (first 口; via 吐納心法 打坐 **or** 天材地寶, RC-3) | `20 + 3·(lv−10) + 30·(1 − e^{−(N−10)/12}) + 0.4·(com−10) + 0.3·(vit−10) + pity + pill(易筋鍛骨丹 +25)` |
| T2 | 後天 → 先天 | 後天 ≥ 10, 紫霞先天功, `zq ≥ 3` | `15 + 1.5·(lv−10) + min(30, 6·(zq−3)) + 10·N/cap + 0.4·(com−10) + 0.3·(vit−10) + pity + pill(先天引氣破關丹 +30)` |
| T3 | 先天 → 宗師 | 先天 ≥ 10, `yh = 100` (氣海化液), ≥ 1 武道真意 | `15 + 1.5·(lv−10) + min(20, 10·(真意 types − 1)) + 0.5·(com−10) + 0.2·(vit−10) + pity + pill(宗師意境破障丹 +28)` |

Worked examples: T1 at 凡人 10, N 10, stats 10 → **20 %**; 凡人 15, N 20 → 20 + 15 + 17.3 = **52 %**; 凡人 20, N 30
(cap), com 14 → 20 + 30 + 24.4 + 1.6 = **76 %**, + pill → 95 %. T2 at 後天 10, 3 縷, N 50 % → 15 + 5 = **20 %**;
後天 22, 6 縷, N 100 %, com 14 → 15 + 18 + 18 + 10 + 1.6 = **63 %**. T3 at 先天 10, one 真意 → **15 %**; 先天 20
→ 30 %; 先天 25 with two 真意, com 18 → 15 + 22.5 + 10 + 4 = **52 %**.

---

## 5. 武道宗師 and 意

### 5.1 武道真意 (悟意) — needed for T3

At a 悟意 site: 〔F〕「觀想」 → 15 s 打坐 channel (cancel on move / hit). Requirements: 先天 ≥ 5, `prof[type] ≥ 500`
(精通) for the site's type, that type equipped. Chance `30 + 0.8·(com − 10) + min(25, (prof − 500)/20)` %, success
→ `yi[type] = 1`, banner 「劍意」 / 「劍隨心走，意在劍先」; failure 「未有所得」, the site rests 60 s (`cd.wuyi[site]`).
A 真意 obtained before 宗師 gives +3 % damage with that type only.

| type | site | position (verify in STEP 4) | owner of the prop |
|-|-|-|-|
| 劍意 | 萬劍碑（劍冢古道入口） | ≈ (114, 34) beside `lanSword` | 47-route-build (a 2.6 m stele with sword glyphs) |
| 刀意 | 落霞亭 (觀落霞斬楓) | `pavMaple` (177, −71) | existing pavilion; interactable only |
| 拳意 | 觀瀑台 (觀瀑聽雷) | (−40, −4) | existing; interactable only |
| 槍意 | 摘星樓 (future) | `tower` | data row only |

### 5.2 意 effects (宗師 only; the equipped type's 真意 must be owned)

Band `b = ceil(宗師lv / 10)` (1..4: 意境初生 / 小成 / 大成 / 圓滿). Numbers per band b1/b2/b3/b4.

| 意 | range | multi-target | combo | damage |
|-|-|-|-|-|
| **劍意** 劍 | basic + `jw`/sword-tag melee radius +0.6/0.9/1.2/1.5 m | 3rd basic hit releases a **劍氣** line (len 5/6/7/8 m, w 1.2) for 45/60/75/90 % of the hit, pierces up to 3/4/5/6 targets | 劍意 stacks: +1 per basic hit (max 3/4/5/6, 4 s), each +2 % crit | +5/8/11/15 % sword damage |
| **刀意** 刀 | basic radius +0.3/0.4/0.5/0.6 m | basic cone +20/30/40/50° | 3rd hit: armor_break 20/25/30/40 %, knockback × 1.3 | +8/12/16/22 % sabre damage |
| **拳意** 拳 | — | 3rd hit **拳罡** ring r 2.2/2.6/3.0/3.4 m for 50/65/80/100 % to all | combo echo: band ≥ 2 adds a 4th, band ≥ 3 a 5th strike (delayed echo hits 0.18 s apart on the 3rd swing; the engine's 3-swing clip is not changed); each combo hit +3 % atk speed for 3 s (max 5) | +4/7/10/14 % |
| 槍意 槍 (future) | reach +1.2/1.6/2.0/2.4 m | basic hits become line-pierce w 1.0 | — | +6/9/12/16 % |

Common: skills carrying the `weapon` / `sword_intent` synergy tag with the matching type +3 % per band; **意壓**: every
0.5 s, enemies within 6 m whose `e.p ≤ P_eff − 3` get `atkMul × 0.9` (flag owned by 62, cleared when out of range).

Implementation: 62 keeps one preallocated `YI` object `{type, band, range, cone, line, ring, echo, dmg, stackMax}`
refreshed on level / equip / yi change; 60 `basicAttack` and the melee executors read it (no allocation). VFX: 劍氣 =
`XX.fx.arc` + `XX.fx.beam` (metal palette with the player's lilac c3); 刀意 = wide `arc` (earth palette, thick); 拳罡 =
`XX.fx.ring` + `sparks`; stacks = HUD chip 「劍」/「刀」/「拳」 with the count (existing `setChip`), float 「劍意・三」 at
max stacks (≤ 1/2 s).

---

## 6. 仙道: 引氣入體, 煉氣 and beyond

### 6.1 T4 引氣入體 (→ 煉氣期 1)

Requirements: joined (`townLife.joined()`), 雲夢引氣訣, martial ≥ 後天 1, **one 機緣 source** chosen in the panel
(consumed on the attempt): 洗靈池 charge (free, refills after **5 min** of play, `cd.wash`; RC-9), 開脈通玄靈丹 `pill_04`,
靈泉水 `lingquan`, 龍血朱果 `tr_09` (also its own effect). Not on `cd.brk`.

```
c = 8 + root + min(16, 0.8·(com−10)) + min(8, 0.4·(vit−10)) + physique + martial + 機緣 + min(30, 10·tries)
root:     天 30 · 異 26 · 地 20 · 真 14 · 雜 6 · unknown/legacy 12        (XX.hero.rootGrade(); 52 adds this accessor)
physique: 命格 先天道骨 / 天靈之體 / 人族聖體 / 混沌道胎 / 鴻蒙紫氣 / 鳳凰血脈 +5 each, 筋骨強健 / 體格健朗 +2; cap 10
martial:  後天 0.2·lv · 先天 6 + 0.2·lv · 宗師 12 + 0.15·lv   (cap 18)
機緣:     洗靈池 +20 · 開脈通玄靈丹 +35 · 靈泉水 +15 · 龍血朱果 +15 (several may be combined; all are consumed)
```

Example: 真靈根, 悟性 14, 體魄 14, 先天 2, 洗靈池 → 8 + 14 + 3.2 + 1.6 + 6.4 + 20 = **53 %**; with the rite's
pill → 88 %. 雜靈根, stats 10, 後天 24 + 洗靈池 → 38.8 %, then pity +10 per failure. Failure: **no 修為 loss**;
「靈氣逆衝」 (120 s: 氣血回復 −50 %), the 機緣 is consumed. Success: immortal `{r:4, lv:1}`, `sp` full, focus `'mix'`,
banner 「引氣入體」 / 「天地靈氣入脈，踏上仙途・煉氣期一級」, flight unlocked (§6.4).

### 6.2 靈氣, 丹田, 四肢百骸

- Immortal 修為 = 靈氣 absorbed: kills (focus share), **吐納** while 打坐 (`need_i(lv)/300` per s × 靈氣濃度 × root
  mult; 濃度: 洗靈池 2.0, 聽濤峰 / 寒潭 1.5, sect zones 1.2, wild 1.0, 煙雨鎮 0.5; root mult 天 1.5, 異 1.4, 地 1.25,
  真 1.1, 雜 0.9, unknown 1.0), 吸納靈石 (panel button: 20 靈石 → `E(P_eff)·0.8` immortal 修為, ≤ 1 per 2 s),
  天材地寶.
- 丹田 = the 靈力 bar (§2.4). 四肢百骸 = 凡胎洗練: hp +1.2 %/煉氣 lv, pdef +0.8 %/lv (shown as 「四肢百骸洗練 35 %」
  = lv / 40 for 煉氣).
- 基礎術法: 御劍飛行 (御物術, §6.4); 引氣療傷 (打坐 hp regen × 1.5 while `sp > 0`, costs 1 靈力/s); 仙門 spirit skills
  (gated §9). No new hand-made spell kit in this pass.
- 壽元 (display): martial 70/90/120/150 by realm; immortal per §2.1; shown 「壽元 160 載」 = max of both.

### 6.3 Dual track

- Both tracks in the 境界 panel; HUD shows the **primary** track (focus `'i'` → immortal, else martial) with the other
  on a second small line. 主修 radio after 引氣入體: 武道為主 / 仙武同修 / 仙道為主 (default 同修).
- `P_eff = max(Pm, Pi) + 0.25·min(Pm, Pi)`: a fresh 煉氣 1 (Pi 4.0) on a 後天 24 (Pm 7.5) adds +1.0 P_eff.
- `syn_02` 以武入道 (martial_origin + immortal_core): active when 先天+ **and** 煉氣 ≥ 1 (replaces `PL.lv < 20`).
- Skill **ascend** (`martial_to_immortal_ascend`, old Lv 21): active at **煉氣 10** (replaces `PL.lv >= sk.ascend.lv`);
  book text 「煉氣十級蛻變」.

### 6.4 Flight

`XX.flags.flight = joined && immortal` (87 at load / `begin()` / after T4; 87 `flightTick()` early-return becomes `joined() && XX.realm.hasImmortal()`; 85 `joinSect()` stops setting `flight = true` and its 御劍 toast moves to the T4 success — RC-8). Drain moves from `mp` to
`sp` (50-player reads `PL.sp`/`PL.spMax` when `PL.spMax > 0`, else keeps the old `mp` path so `#dev`-like fallbacks never
break). Toasts: mortal 「凡人之身，尚不能御劍。」 (unchanged); joined without 靈力 「未曾引氣入體，尚不能御劍。」.

### 6.5 Later realms (data + progression; content 「後續開放」)

| id | transition | requirements | chance % | source of the required pill now |
|-|-|-|-|-|
| T5 | 煉氣 → 築基 | 煉氣 ≥ 30, 天地築基丹 `pill_05` **required** | `10 + 1.5·(lv−30) + root/2 + 0.5·(com−10) + 40 (pill) + 定心降塵丹 18 + pity` | none (debug) |
| T6 | 築基 → 金丹 | 築基 ≥ 40, 九轉凝元結金丹 `pill_07` required | `8 + 1.5·(lv−40) + root/2 + 0.5·(com−10) + 38 + 紫府護魂凝神丹 20 + pity` | none |
| T7 | 金丹 → 元嬰 | 金丹 ≥ 50, 孕嬰天劫化神丹 `pill_10` required, 天劫 (placeholder: auto-pass) | `6 + 1.5·(lv−50) + root/2 + 0.5·(com−10) + 50 + 混元九轉金丹 45 + pity` | none |

Same failure rule as T1–T3 (on the immortal track). The panel lists them with 「丹藥未得・後續版本開放」.

---

## 7. Route, forest and sect re-tune

### 7.1 Zone power (05 `zones[].lv` becomes **float P**, `[p0, p1]`; spawn P uniform in the range; night `+0.5`)

| zone | P | label | old |
|-|-|-|-|
| 東郊草坡 / 西園荒地 (new) | — (野兔) | 凡人 | — |
| 林口 forestEdge | 2.2–3.0 | 後天 1–5 | 1–3 |
| 青冥林 forestW | 2.7–4.2 (+0.5 night) | 後天 3–10 | 2–5 |
| 溪西林 shrineWood | 3.4–4.9 | 後天 6–13 | 3–6 |
| 靈竹林 bamboo | 3.9–5.3 | 後天 8–14 | 3–6 |
| 古林深處 forestDeep | 4.3–5.8 | 後天 10–16 | 4–7 |
| 碧玉湖 lake | 4.9–6.4 | 後天 13–19 | 4–7 |
| 虎嘯岩 白額山君 | 6.6 | 後天 20 | 8 |
| 千級天梯 | 2.7–7.9 | 後天 3 → 先天 1 | 3–12 |
| 落霞楓谷 maple | 8.5–11 | 先天 4–15 | 8–11 |
| 後山 north | 9–12 | 先天 6–16 | 8–12 |
| 寒潭 coldPool | 10.5–15 | 先天 13 → 宗師 14 | 10–15 |
| 劍冢古道 swordRoad | 12–16 | 先天 16 → 宗師 19 | 12–16 |
| 劍冢 swordTomb / 殘劍靈尊 | 15–20 / 20 | 宗師 14–39 / 宗師 39 | 15–20 |

`minLv` in mixes (`yezhu` 2) becomes `minP 2.6`; `lvMin` of enemy attacks stays (compared with `e.lv = round(e.p)`).
85's copper rule `z.lv[1] ≤ 6` becomes `z.lv[1] ≤ 6.5`.

### 7.2 70-enemies

- `spawn(type, x, z, {p})`: `e.p` float (from `o.p`, or `o.lv` for legacy callers), `e.lv = round(e.p)`; `statsOf(t, p)`
  interpolates `refPlayer` between `floor(p)` and `ceil(p)` (cache by integer stays); hp/atk/def formulas unchanged.
- `e.exp = E(p) · (boss 12 | elite 2.5 | 1) · (t.expMul || 1)`; `onDeath` reward → `XX.realm.gain(ex · f, 'kill')`
  (boss `'boss'`). `e.yao = !t.mundane`.
- New type `yetu` + `hare` model + flee AI (§3.1); spawner/`canStand` meadow exception.
- HUD-facing: `e.rl` cached label text from `XX.realm.label(e.p)` at spawn.

### 7.3 Rivals and 林岫 (87)

Rival P (label) — exp on first yield per slot `E(P) · 3` (named × 2.5), split by focus; `RS.paid` unchanged:

| landing | rival | P | label |
|-|-|-|-|
| L1 | 石小虎 | 2.7 | 後天 3 |
| L2 | 柳三刀 | 3.3 | 後天 6 |
| L3 | 靜音 | 3.9 | 後天 8 |
| L4 | 趙大 / 趙二 | 4.3 / 4.6 | 後天 10 / 11 |
| L5 | 夜梟 | 5.3 | 後天 14 |
| L6 | 何青 / 何紫 / 何素 | 5.6 / 5.6 / 5.9 | 後天 16 / 16 / 17 |
| L7 | 藍鳳兒 | 6.5 | 後天 19 |
| L8 | 鐵頭陀 / 慧明 | 6.9 / 6.5 | 後天 21 / 19 |
| L9 | 顧長風 | 7.4 | 後天 23 |
| L10 | 慕容凌霄 (named) | 7.9 | 先天 1 — new taunt at 50 %: 「我已入先天，你拿什麼擋？」 |
| 比武 | 林岫 | `max(8.0, P_eff + 0.3)` | 先天 1+ |

Rivals are humans (`yao:false`): a mortal could hit them, but the route order means the player is 後天 by then.
First clear of L5 adds 先天引氣破關丹 `pill_02` (with the existing `pill_12`).

### 7.4 Breakthrough pills and 天材地寶 (sources in the current content)

| item | id | effect | source |
|-|-|-|-|
| 易筋鍛骨丹 | `pill_01` | T1 +25 % | 回春堂, 凡人 ≥ 10: 150 文, stock 1 per in-game day |
| 先天引氣破關丹 | `pill_02` | T2 +30 % | L5 first clear; 白額山君 first kill |
| 宗師意境破障丹 | `pill_03` | T3 +28 % | 寒潭蛟 elite 8 %; 殘劍靈尊 first kill |
| 開脈通玄靈丹 | `pill_04` | T4 +35 % | 入門儀式 gift ×1; 後山 / 寒潭 elites 4 % |
| `pill_05`–`pill_10` | | T5–T7 | none (debug `XX.debug.give`) |
| 百年老山野參 | `tr_02` | 內力修為 +15 (or +6 % cap, whichever is larger; ≤ 150 % cap) + heal 200 | 回春堂 120 文 (凡人 ≥ 10, 1/day); 古木精 8 % |
| 七葉金創草 | `tr_01` | heal 60 (gather node rare 5 % instead of 花草) | gathering |
| 先天無漏花 | `tr_03` | +2 縷 先天真氣 (葉郎中 煉化 30 文 first: the raw flower 「需入丹煉化」) | 溪畔石龕 cliff 機緣 (once); 白額山君 first kill |
| 天山千年雪蓮 | `tr_04` | 化液 +30 %; restores 50 % 內力 / 靈力 | 冰魄 elite 10 % |
| 青蓮道心草 | `tr_11` | 打坐 rates × 1.5 for 10 min | 聽濤峰 機緣 (once) |
| 靈泉水 | `lingquan` (game item) | T4 機緣 +15 | 寒潭 shore node, 1 per in-game day |
| 龍血朱果 | `tr_09` | 體魄 +2 permanent (once) + T4 機緣 +15 | 後山 機緣 (once) |
| 玉髓天靈果 | `tr_07` | +1 level of 修為 on the primary track (`need` of the current level) | 劍冢古道 機緣 (once) |
| 安神靜氣紫檀線香 | `it_44` | clears 內息紊亂 / 靈氣逆衝 | 土地廟 15 文 |

One-time 機緣 nodes are small glints (85/87 interactables; FX `XX.fx.glow` lilac, no new meshes), flags in `realm.flags`.

### 7.5 Pacing targets (whole game; minutes of play, competent player)

| band | where | realm | cumulative |
|-|-|-|-|
| 凡人 1 → 後天 1 | 煙雨鎮 (§3.7) | 凡人 1–12 | 0:40 |
| 後天 1 → 13 | 林口 → 青冥林 → 問道坪 (+ optional 古林 / 靈竹林) | 後天 1–13 | 1:15 |
| 後天 10+: 紫霞先天功 at 溪畔石龕; 縷 cultivation | on the way | | |
| 後天 13 → 24 | 千級天梯 L1–L9 (+ optional 虎嘯岩 at 後天 20) | 後天 13–24 | 1:50 |
| T2 attempt(s) before or after 慕容 | | 先天 1–3 | 2:00 |
| 選拔, 入門, 引氣入體 | plaza / 洗靈池 | 先天 2 + 煉氣 1 | 2:15 |
| 先天 1 → 10, 氣海 / 化液, 悟意 (精通) | 楓谷, 後山 | 先天 10–16 + 煉氣 1–8 | 3:15 |
| T3 → 宗師 | | 宗師 1 | 3:25 |
| 宗師 1 → 25, 煉氣 8 → 25 | 寒潭, 劍冢古道, 劍冢 | | 4:45 |
| 殘劍靈尊 (P 20) | 劍冢 | 宗師 ~25 + 煉氣 ~25 (P_eff ≈ 19–20) | ≈ 5:00 |

---

## 8. UI (80-hud; 82 text)

### 8.1 HUD frame `#xhPF`

- Tablet `vert(realmName)` of the primary track (凡人境 / 後天境 / … / 煉氣期), level text 「12 級」, sub-stage under it,
  a new 10 px line under the name for the other track 「仙・煉氣 3 級」 or 「武・宗師 5 級」 (hidden when absent).
- 修為 bar = primary track (`xp / need`, 「修為 43%」, 「修為圓滿」 at the cap).
- Martial bar label 體力 / 內力 (`PL.resName`); new thin **靈力** bar under it (class `ling`, only when `spMax > 0`).
- All updates keyed (cached strings), ≤ 10 Hz, no DOM churn.

### 8.2 境界 panel (sheet column 1, replaces the screenshot panel; scrolls)

```
境界
┌武道┐ [凡人境 tablet]  12 級  粗通拳腳        修為 ███████░░  86 / 116
┌仙道┐ 未入仙途 —「拜入雲夢宗後，可尋機緣引氣入體。」   (or 煉氣期 3 級・初期・靈氣 bar)
修持   體力 / 內力 2.4 口 (24 / 30) ▮▮▮▱   先天真氣 2 / 3 縷   氣海 氣 100% ｜液 35%
       武道真意 〔劍〕✓〔刀〕—〔拳〕—    兵器熟練 劍 精通 512 ▮▮▮▱ / 刀 入門 / 拳 生疏
       丹田靈力 120 / 180   四肢百骸 8%   壽元 90 載
武道  凡人境 1–20 ✓ │ 後天境 1–30 ◆ │ 先天境 1–30 │ 武道宗師 1–40
仙道  煉氣期 1–40 │ 築基期 1–50 後續開放 │ 金丹期 1–60 後續開放 │ 元嬰期 1–70 後續開放
┌ 下一重：後天境 ─────────────────────────────┐
│ ✓ 凡人境十級以上（目前 12 級）                  │
│ ✓ 習得《吐納心法》                              │
│ ✓ 內力一口以上（24 點）                         │
│ ✗ 內力將滿（需 90%，目前 40%）——先打坐           │
│ □ 服用易筋鍛骨丹（+25%，持有 1）                │
│ 成功率 52%  ▾明細：基礎 20／等級 +6／內力 +20／悟性 +2／保底 +5 │
│ 失敗：修為隨機倒退（約半級至一級餘），內息紊亂三分鐘   │
│            [ 衝擊後天境（52%） ]                 │
└───────────────────────────────────────────┘
主修（引氣入體後）：(•) 仙武同修  ( ) 武道為主  ( ) 仙道為主      [吸納靈石 20 → 修為]
```

- Ladder rows show the per-realm ranges (no global levels anywhere). The current realm row is cinnabar, done rows gold.
- The breakthrough card lists the *next* martial transition and, after joining, the next immortal one (T4 card has the
  機緣 picker). Disabled button text explains (「調息中 2:14」, 「附近有妖物」, 「需內力將滿」).
- Chance and checklist recomputed on open and at 2 Hz while open (cheap; no allocation beyond the panel's innerHTML
  rebuild on value change).

### 8.3 Other HUD

- Enemy plate / target frame: 「竹靈　後天 5 級」 (`e.rl`), 野兔 「野兔」; red tint when `e.p ≥ P_eff + 0.7`.
- Zone banner / map labels: 「青冥林　後天 3–10 級」 from `label(p0)`–`label(p1)` (same realm → 「後天 3–10 級」,
  different → 「先天 13 級–宗師 14 級」).
- Skill book: 「修習條件：後天境 18 級」 / 「需引氣入體・煉氣期 9 級」; locked-by-realm nodes 「境界未至」; ascend text
  「煉氣十級蛻變」. `book` onboarding hint condition: `realm.m.lv ≥ 2 || skillPts > 3`.
- Toasts: level up 「修為精進　後天境 5 級」; realm cap 「修為已至圓滿，當尋突破」; 內力 milestones 「第一口內力已成——
  可在角色面板（B）衝擊後天境」.

### 8.4 Banners

| event | title | sub |
|-|-|-|
| T1 ok | 突破・後天境 | 第一口內力化入經脈，凡胎始脫 |
| T2 ok | 突破・先天境 | 先天真氣貫通任督，內息自生 |
| T3 ok | 突破・武道宗師 | 氣海化液，意隨心動 |
| T4 ok | 引氣入體 | 天地靈氣入脈，踏上仙途・煉氣期一級 |
| any fail | 衝關失敗 | 修為倒退 86（凡人境 12 → 11 級） |
| 化液 | 氣海化液 | 真氣凝液，內力如潮 |
| 真意 | 劍意 / 刀意 / 拳意 | 劍隨心走，意在劍先 / 刀出無回，勢如落霞 / 拳意如濤，一浪高過一浪 |

### 8.5 Creator (82, 52)

82 l.753 → 「起始境界：凡人境・一級」; l.1016 → `line('起始境界', '凡人境・一級')`. 52's stat preview keeps
`10 + bonus` of `DB.levels[1]`: change to `10` (凡人 has no entry bonus) via `DB.realm2`. charcreate.md §5.7 is updated
by STEP 3. 跳過序章 card text adds 「入宗時長老為你引氣入體（後天境一級・煉氣期一級）」.

---

## 9. Data pack and `tools/gen-data.mjs`

`data/` stays exactly as supplied. The generator adds hand tables and derived fields:

1. **`REALM2`** (the §2.1 table, sub-stage bands, K, E, steps/jumps, canonical path 12/22/16, lifespan) → `DB.realm2`.
2. **Skill requirement** `sk.req = {t:'m'|'i', r, lv, text}` per skill:
   - faction track: 江湖武學 (`jw jn mo mu`) → `'m'`; 仙門七宗 + 通用仙法 → `'i'`.
   - minimum realm: `jw` 凡人; `jn mo mu` 後天 1; track `'i'` 煉氣 1.
   - martial: the first (realm, lv) on the canonical path with `P ≥ unlock_level` → e.g. `jw_m_01/r_01/p_01/b_01` 凡人 1,
     `jn_*` (Lv 1–2) 後天 1, Lv 3 後天 6, Lv 5 後天 14, Lv 6 後天 18, Lv 7 後天 22, Lv 8 先天 2, Lv 10 先天 11, Lv 11 先天 16;
     **宗師 tiers compressed (RC-11)**: L 12–20 → 宗師 `1 + 3·(L − 12)` (L12 1, L14 7, L15 10, L16 13, L19 22, L20 25);
     L 21–25 → 宗師 `25 + 3·(L − 20)` (28 … 40); the nine `spirit_mana` `_05` arts of jn/mo/mu additionally need 引氣入體 (煉氣 ≥ 1).
   - immortal (unlock_level L): L ≤ 20 → 煉氣 `clamp(1 + round((L − 12)·3.5), 1, 40)` (L12 → 1, 15 → 12, 19 → 26, 20 → 29; RC-11);
     21–30 → 築基 `1 + round((L − 21)·49/9)`; 31–40 → 金丹 `1 + round((L − 31)·59/9)`; 41–50 → 元嬰 `1 + round((L − 41)·69/9)`.
     (The data pack's single track put sect arts at its martial tiers; on the dual track the immortal ladder is offset.)
   - `sk.req.text` = 「後天境 18 級」. `sk.lv` stays (old scale) for the description parser and presets.
3. **Ascend**: `sk.ascend.req = {t:'i', r:4, lv:10}`.
4. **Breakthrough pills** (`pills_catalog` `category: breakthrough`, 10 rows) → `DB.breakPills[id] = {name, T, bonus, required}`
   with `T`: pill_01 T1, 02 T2, 03 T3, 04 T4, 05 T5 (required), 06 T5, 07 T6 (required), 08 T6, 09 T7, 10 T7 (required).
5. **Treasures**: `tr_01 02 03 04 07 09 11` → `DB.treasures[id] = {name, rarity, fx}` (hand `fx` table as §7.4; prose
   stays out). Game-only items (`lingquan`, `moxa`, 殘頁 = `it_38`, `it_44`) stay in 85's `ITEMS`.
6. `--check` validates: every skill has a `req`; requirements are monotonic along each prereq chain; the four starters are
   凡人 1; 20-data.js size grows ≤ 12 KB.

`DB.levels` / `DB.realms` / `DB.level()` stay (hp/res curves, legacy readers, presets).

---

## 10. Public API (`XX.realm`, 62) and events

```js
XX.realm = {
  ready,                                  // true after load/migration
  state(),                                // the live save object (read-only by convention)
  P(), Pm(), Pi(),                        // cached
  isMortal(), hasImmortal(), track(t),    // track('m'|'i') → {r, id, name, lv, max, xp, need, sub, band}
  label(p),                               // → {r, name, lv, text}  (canonical; cached per 0.01 P)
  row(),                                  // interpolated level row for 60 recalc
  gain(n, src), need(t),                  // 修為
  meets(req), reqText(req),               // skills / items
  can(id),                                // → {ok, chance, parts:[[label, v]], reqs:[[label, ok, detail]], why}
  attempt(id, opts),                      // opts: {pill: bool, jiyuan: [...ids]} → false | true (sequence started)
  setFocus(f),
  yi(),                                   // the preallocated YI object (§5.2)
  prof(type), addProf(type, n), weaponType(),
  useTreasure(id),                        // 天材地寶 effects
  questStep(),                            // stage-7 sub-step for 85's tracker
  absorbStones()                          // 吸納靈石
};
```

Events (add to `XX.EVENTS`): `realmLevel(track, r, lv)`, `breakthrough(id, ok, info)`, `cultivate(kind, value)`
(kind `neili|zhenqi|qihai|yehua|lingqi`, throttled to whole units), `xinfa(id)`, `yiGained(type)`, `immune(e)`.
Legacy `levelup(PL.lv)` keeps firing when `floor(P_eff)` changes; `realm(idx, name)` on every breakthrough.
`C.gainExp(n)` → `XX.realm.gain(n, 'kill')`; `C.expToNext()` → primary-track `need`; `C.setLevel(lv)` (debug /
presets) → canonical path point with `P ≥ lv`.

Debug (`XX.debug`): `setRealm('m'|'i', idOrIdx, lv)`, `cultivate({N, zq, qh, yh, yi:'sword', prof:{sword:600}})`,
`breakthrough(id, forceOk?)`, `realm()` (dump), `rootGrade(g)` (override for tests).

---

## 11. Implementation plan (sequential STEPS; each ends with `node build.mjs`, the listed tests, `#dev`, `--no-glb`)

Test assets: create `/tmp/claude-0/s/328128479500/scratchpad/realm/` (fixtures `fx/*.json`, step files `st*.json`,
bot helpers copied/adapted from `fx4/` — recreate when missing: the bot = `XX.debug.step` + real key events, melee + Q/E on
cooldown, dodge on telegraphs).

### STEP 1 — data + core model + saves (owners: tools/gen-data.mjs → 20-data.js, **new 62-realm.js**, 60-combat, 10-core events, 80 `hasSave`, 85 `playerProgress`)

- gen-data §9; 62: tables, state, P, 修為 gain/need, level-ups, `row()`, save/fixRealm, **migration §2.7**, debug API.
- 60: `recalc` from `XX.realm.row()` + bars (§2.4: 體力 / 內力 with `N`, `sp` pool), `gainExp/expToNext/setLevel` delegate,
  `canLearn` with `sk.req` + reason text, spirit/inner cost pools, ascend / syn_02 rules, load-time unequip of locked skills.
- Acceptance:
  1. `node tools/gen-data.mjs --check` OK; every skill has `req`; starters 凡人 1.
  2. New game: `realm` = 凡人 1, 體力 102, P 1.00, PL.lv 1; `gain(28)` → 凡人 2; cap at 凡人 20 holds xp at `need`.
  3. `XX.debug.setRealm('m','houtian',12)` → P / hp / mpMax match the §2.2 / §2.4 formulas (hand values in the test).
  4. Migration fixtures (each loads, no error, expected realm, toast once, second load idempotent, `town`/`route`/`hero`
     untouched): (a) pre-town lv 8 in the bamboo → 後天 19 + 煉氣 9, flight on; (b) mortal main 3 lv 1 → 凡人 1;
     (c) mortal main 5 lv 2 → 凡人 4 (+ `moxa` in STEP 2); (d) main 8 forest lv 5 → 後天 13, 吐納, N 50 %;
     (e) main 8 climb lv 9 → 先天 6; (f) joined lv 12 → 先天 9 + 煉氣 19; (g) joined lv 20 → 宗師 19 + 煉氣 40,
     化液, 劍意; (h) debug lv 25 → 宗師 40 + 煉氣 29; (i) skip new → 後天 1 + 煉氣 1; (j) creator hero v1 + route done.
  5. Over-allocated stats → free respec; locked equipped skill → starter.
  6. `#dev` loads clean; `--no-glb` build runs `tools/shot.mjs` with no errors; frame loop alive.

### STEP 2 — the mortal stage (owners: 05-world-early (meadows, gather props), 45-town (gather batch), 70-enemies (`yetu`, `hare`, `yao`, meadow spawns), 85-town-life (tasks, gathering, lessons, crate 艾香, stage-7 sub-steps, 殘頁, 心法), 60 (妖 immunity), 62 (prof, `N`, T1))

- Acceptance (scripted e2e from a new game, `fp-mortal.json`):
  1. s0–s4 as today; s5 with 艾香: attacking a 竹靈 deals 0 and shows 「無效」 + the toast; 艾香 clears them; crate → s6 → s7a.
  2. 野兔 spawn only in the meadows, flee, die in ≤ 3 hits at 凡人 1, give `4 + floor(lv/3)`; pets absent there.
  3. Gathering 6 nodes → 劈柴 hand-in pays `30 + 4·lv` 修為 + 15 文; node hidden 120 s; lessons 1–5 pay.
  4. Reach 凡人 10 by bot within 30 min of simulated play (`XX.debug.step` time) using only these sources; `realm.m.xp`
     never increases from dummies or gathering.
  5. 殘頁 ×3 → 秦師父 → 吐納心法 + `jn_p_01` learned; 打坐 → N 10 in 100 ± 10 s; s7c → s7d.
  6. T1 forced failure (`debug.breakthrough('T1', false)`): xp/lv loss within [0.15, 1.25]·need, realm unchanged, 內息紊亂
     180 s, button disabled with countdown, pity +5 next preview; forced success → 後天 1, banner, bar 內力, entry
     points granted; now a 竹靈 takes damage; s7e → 薦書.
  7. Statistical: 2 000 simulated `can('T1')` rolls at a fixed state match the displayed chance ± 2.5 %.
  8. Perf: `tools/perf.mjs --views town,townNight --quality med` swMs ≤ +3 % vs `.perf/cc.json`, draws ≤ +3, no heap growth
     over 600 frames of meadow combat.

### STEP 3 — UI (owners: 80-hud, 82-creator, 52-hero (`rootGrade`, preview), docs)

- 境界 panel §8.2, HUD frame §8.1, plates / zone / map labels §8.3, banners §8.4, creator text §8.5, skill book texts.
- Acceptance: screenshots at 凡人 3, 凡人 12 (T1 card ready, 52 %), 後天 18 (T2 card with 縷), 先天 12 (化液 + 真意),
  宗師 5 + 煉氣 8 (dual track, focus radio), touch layout (`?pad=1`) — the panel scrolls, nothing overflows at 960×540;
  no visible 「Lv」 or global level anywhere (grep the rendered DOM for `/Lv\.?\s?\d/`); HUD updates cause 0 DOM writes
  per frame when values are steady (MutationObserver count over 300 frames).

### STEP 4 — 後天 → 先天 → 宗師 and the route re-tune (owners: 05 (zone P), 70 (P spawns, exp), 87 (rivals P, 林岫, L5 pill, 先天功 shrine, 機緣 nodes), 47-route-build (萬劍碑), 62 (縷, 氣海, 化液, T2, T3, 悟意, 意), 60 (意 hooks in basic / melee), 85 (pills / treasures in shops))

- Acceptance (bot, `fp-route.json`, starting from the STEP 2 end save):
  1. 林口 → 問道坪 with the RBOT: arrives 後天 11–15; no mortal-immunity text after T1.
  2. 先天功 refused below 後天 10, granted at ≥ 10; 縷 cap and rate per §4.3; T2 forced fail/success as STEP 2.6.
  3. Rival duels L1–L10 at the table's P with a player at the landing's top label ± 1 level: all won by the dodge bot
     (TTK within the old §13.6 table ± 30 %); 慕容 at P 7.9 vs a 後天 23 player: won with dodge, ≥ 25 % hp.
  4. 選拔 / 林岫 at `max(8.0, P_eff + 0.3)` won by the dodge bot.
  5. 氣海 → 化液 timings (§4.4) by `debug.step`; 悟意 needs 先天 5 + 精通; T3 → 宗師 1; 劍意 b1: basic range +0.6,
     劍氣 line hits 3 dummies in a row; 刀意 cone +20°; 拳意 b2 echo 4th strike and 拳罡 ring.
  6. Exp: kill rewards = `E(p)·mult·f` (unit test over 50 spawned enemies); 白額山君 ≈ 2.5 levels at 後天 20 (2 035 vs need 823).
  7. Perf: `--views forest,forestNight,den,tianti,plaza --quality med` swMs ≤ +3 % vs `.perf/route.json`; 意 VFX
     ≤ 6 primitives per basic combo; 意壓 scan ≤ 0.02 ms (2 Hz).

### STEP 5 — immortal track, flight, final integration (owners: 62 (T4–T7, 靈氣, focus, 吸納靈石), 60 (`sp` costs), 50-player (flight on `sp`), 87 (flight flag, 入門 pill, 洗靈池 interaction), 47-route-build (洗靈池 prop ≈ (14, 30) by the 大殿 — verify open ground), 85 (靈泉水, 紫檀線香), 80 (dual track), README + docs)

- Acceptance — the **full scripted playthrough** `fp-full.json` (new game, `--no-glb`):
  new game → 凡人 via 野兔 / tasks / gathering → 凡人 10 → 心法 → 內力 → **T1 fail then success** → 後天 hurts 竹靈 →
  forest → camp → stairs L1–L10 (T2 attempted before L10) → 選拔 (測靈根 / 問心 / 比武) → 入門 (+開脈通玄靈丹) →
  **引氣入體 (洗靈池 + pill)** → 煉氣 1: 靈力 bar, flight works and drains 靈力, sect skill `sw_m_01` learnable at 煉氣 1 →
  meditation at 洗靈池 gains immortal 修為 at the §6.2 rate → save, reload, identical state.
  Plus: all STEP 1 migration fixtures again on the final build; 跳過序章 → 後天 1 + 煉氣 1 + flight; T5 shows
  「丹藥未得・後續版本開放」, and with `debug.give('pill_05')` at 煉氣 30 succeeds to 築基 1 (data path works);
  `#dev` clean; no console errors; loop alive.
- Perf: full `tools/perf.mjs --quality med` (all views) vs `.perf/cc.json`: draws ≤ +4 (洗靈池, gather batch, 萬劍碑),
  tris ≤ +1 %, swMs ≤ +3 %; 62 tick ≤ 0.03 ms/frame (`--seg-cb`); 0 allocations in 62/60 per frame (heap flat over 1 200
  frames of combat + meditation).
- Docs: README 「境界與成長」 rewritten (tables of §2.1, the two ladders, breakthroughs), zone table labels,
  `docs/XX_API.md` (`XX.realm`, events), `combat.md`, `enemies.md`, `hud.md`, `town.md`, `route.md` §7 superseded by §7 here,
  `charcreate.md` §5.7.

---

## 12. Performance rules (binding)

- 62 per frame: only scalar math while 打坐 (N / 縷 / 氣海 / 靈氣 / sp regen) and the 2 Hz 意壓 scan over `XX.enemies`
  (no arrays created). `P`, `row()`, `label()`, `YI`, chance breakdowns are cached and recomputed on events.
- 70: `e.rl` label computed once at spawn. 80: string keys cached; panel rebuilt only when its key changes.
- New geometry: hare ≤ 300 tris instanced with the existing enemy stack; gather nodes 1 batch ≤ 3 draws; 萬劍碑 and
  洗靈池 merged into the route-build static buffer (0 extra draws) when possible, else ≤ 1 draw each.

---

## 13. Known limits / risks

- Meadow coordinates and the 洗靈池 / 萬劍碑 spots come from a coarse probe; STEP 2 / STEP 4 / STEP 5 must re-verify
  walkability and reachability before committing them.
- One sword mesh for every weapon type (刀 and 拳 are mechanical types); 槍意 is data only.
- 壽元 is cosmetic; 天劫 for T7 is an auto-pass placeholder; 築基+ have no content or pill sources.
- Old saves above old Lv 20 (debug only) map with ±10 % stat drift (§2.7).
- Balance is verified only with scripted bots on SwiftShader, as before.

---

## 14. Review changes (adversarial review, 2026-12-17 — binding; where this section and §0–§13 disagree, this section wins)

Checked against the user's request + answers and the shipped code (`60-combat.js`, `70-enemies.js`, `85-town-life.js`,
`87-route-life.js`, `80-hud.js`, `05-world-early.js`, `00-core-early.js`, `data/json/*`). Inline edits are tagged `RC-n`.

**RC-1 Mortal 修為 sources are enforced, not assumed (user: 「只可能打兔子和做鎮上任務升級」).** While `isMortal()`,
`XX.realm.gain(n, src)` accepts only `src ∈ {'quest', 'hare'}` (野兔 kills use the new src `'hare'`; town tasks, 秦師父
lessons and main-quest rewards are `'quest'`). Every other source (`kill`, `rival`, `boss`, `med`, `item`) is dropped
with no float. 玉髓天靈果 refuses to be eaten by a mortal (「凡胎受不住此果藥力」). STEP 2 test 4 also asserts this
with a debug-spawned rival killed by a mortal.

**RC-2 Failed T1 could wipe the first 口 內力 (soft-lock-ish loop).** The §4.1 cap is 0 below 凡人 10 and `fixRealm`
clamped `N ≤ 1.5·cap`, so a failure dropping 凡人 10 → 9 erased `N` on the next load and forced the whole 打坐 again.
Now: the cap limits *gains only*; a level loss never lowers `N`, `zq`, `qh`, `yh`, `prof`; `fixRealm` clamps against
the cap of the **highest level of the current realm** (`N ≤ 1.5·cap(realm, max)`, `zq ≤ cap(後天 30) + 2`). A failure
of any breakthrough spends only the bar (T1–T3) / 靈力 (T5–T7) / 機緣 item (T4) plus the pill if ticked — never `N`,
縷, 氣海 or 真意. Acceptance (STEP 2.6): forced fail at 凡人 10 with an `r` that drops to 9 → reload → `N` unchanged.

**RC-3 「找到內功心法後學習，練功，或天才地寶可得到內力」 — the 天材地寶 route was missing.** T1 now needs only
凡人 ≥ 10 and `N ≥ 10`. `N` comes from 打坐 with 吐納心法 **or** from 天材地寶: 百年老山野參 (`tr_02`, 回春堂 120 文,
1 per in-game day, 凡人 ≥ 10) adds `+15 N` even without 心法 (cap 150 % still applies, so 凡人 10 → 15 = first 口).
Without 心法 a 後天 player's `N` cannot grow by 打坐 (tracker: 「尚缺內功心法：集齊武林秘籍殘頁交給秦師父」); the 殘頁
chain stays the normal route. Stage-7 sub-step b reads 「內功心法（或天材地寶）」 and skips to c/d when `N ≥ 10`.

**RC-4 s5 at 林口 was a death trap for a mortal.** The crate (−118, −268) sits at the centre of the `forestEdge`
spawn zone (−112, −262, r 36: cap 5 竹靈/青狐/野豬), and the 2 s 艾香 channel could be interrupted by the three
guards. Now: while `isMortal() && main === 5`, `forestEdge` ambient spawns are suppressed (cap 0; existing ones within
30 m of the crate despawn) — the same gate releases at s6; the three guards spawn `passive` (they hiss and keep 6–10 m,
their existing `keep`), never attack; the 點燃艾香 channel is not cancelled by being near them; after lighting they flee
and despawn as written. Hitting them still shows 「無效」 + the toast (the lesson). STEP 2 test 1 adds: a mortal with
hp unchanged from the west gate to the crate and back.

**RC-5 Meadows next to the forest.** 西園荒地 (−80, −322) r 16 lies only ≈ 16 m outside the `forestEdge` circle and
inside 竹靈 aggro (13 m) + forest leash (26 m). STEP 2 must place each meadow so that its edge is **≥ 30 m from every
`wild` zone edge**; otherwise drop 西園荒地 and give 東郊草坡 cap 9 (the §3.1 fallback still applies). 野兔 flee AI must be
clamped to the meadow circle + 4 m (hares never lead a mortal into the forest).

**RC-6 Rabbit / gathering / task farming.** Mortal throughput is bounded by the 凡人 20 cap, but after 凡人 the town
tasks paid `E(P_eff)·1.0` per hand-in every 60 s × 6 givers — a risk-free 修為 farm at every later realm. Now: 後天+
task 修為 = `0.5·E(P_eff)` for at most **2 paid hand-ins per giver per in-game day** (later hand-ins copper/items
only, giver line 「今日的活兒夠了，明日再來吧」). Mortal side: 野兔 respawn 25 s → **40 s** (12 hares ≈ 18/min max), and
the 野兔 kill count for `r_hare` / lesson 5 is unaffected. Gather nodes stay 120 s. STEP 2 adds a bot check: 30 min of
pure rabbit farming from 凡人 1 must not exceed 凡人 15 (the quests remain the faster path for 1–10).

**RC-7 Breakthrough roll is committed before the 4 s show (save-scum / tab-close exploit).** `attempt()` rolls,
consumes pill / 機緣 / bar, applies `tries`, `cd.brk` and the 修為 result to the state and calls `XX.save.flush()` at
the start; the 4 s sequence only presents it. Death or reload during the sequence cannot undo it.

**RC-8 Flight lock for joined-but-not-引氣 players (code conflict).** In the shipped code 87 `flightTick()` returns
early for *any* joined player and 85 `joinSect()` sets `XX.flags.flight = true` directly — the spec's
`joined && immortal` would never take effect. STEP 5 changes both (inline edit §6.4). Toast for joined without 靈力:
「未曾引氣入體，尚不能御劍。」; the 御劍 hint toast moves from `joinSect()` to T4 success. 50-player's own low-resource ban
reads `sp` when `spMax > 0` (unchanged rule: it only lifts its own ban).

**RC-9 Flight-only content behind a random roll.** 寒潭 is flight-only after joining (route.md), so a failed T4 blocked
content behind the 15 min 洗靈池 refill. Refill is now **5 min** (inline §6.1) and T4 pity `min(30, 10·tries)` stays.
STEP 5 acceptance: worst case (雜靈根, 悟性/體魄 10, 後天 1, no 命格, 洗靈池 only) reaches 煉氣 1 within 30 min in
expectation (≤ 3 % of simulated runs > 45 min, 2 000 Monte-Carlo runs of the formula).

**RC-10 Martial arts that need 靈力.** The data pack gives nine jn/mo/mu `_05` ultimates `resource_type: spirit_mana`
(先天一氣破蒼穹 22, 天山折梅氣旋 24, 凌波太極太虛步 23, 達摩金剛伏魔印 24, 真武七截天罡波 25, 洗髓金鐘大佛身 25,
修羅血海千刃舞 23, 百鬼夜行蝕骨箭 24, 陰山鬼霧極殺陣 24). Pure martial players have no 靈力 bar. Rule: these nine are
「以武入道」 arts — requirement 宗師 (RC-11 level) **and** 引氣入體; they cost 靈力 as the data says. Every other
`inner_qi`/`none` skill of track `'m'` spends the martial bar. gen-data `--check` asserts that no track-`'m'` skill
spends `sp` unless its `req` includes 煉氣.

**RC-11 Unreachable / regressed skill gates.** (a) Martial `unlock_level` goes to **25** (twelve `_05` arts at 21–25),
but the canonical martial path tops out at P 20.14 = 宗師 40, so §9 left them ungated/unreachable; (b) mapping old Lv 20
to 宗師 40 / 煉氣 40 moved arts the shipped game gave at Lv 19–20 (around the 殘劍靈尊) far beyond the §7.5 pacing
(boss at ≈ 宗師 25 + 煉氣 25). New mapping (inline §9.2): 宗師 `1 + 3·(L − 12)` for L 12–20, `25 + 3·(L − 20)` for
21–25; 煉氣 `1 + round(3.5·(L − 12))` for L 12–20 (sect `_02` arts at 煉氣 26–29). `meets(req)` is lexicographic on
(realm idx, lv) within the track (a player who broke through early meets every lower-realm requirement).

**RC-12 Old saves.** (a) A legacy pre-town save has **no `town` key** (route.md §migration); at 62's module-load pass
85 has not created it yet. Detection: `!town` ⇒ legacy (joined row), never the mortal row. (b) A mortal (main ≤ 7)
whose `pos` is inside a `FOREST_Z` zone or on the route is moved to the 西柵門 (85 `applyRespawn('town')` point) by the
migration, so an old save never wakes as a 0-damage 凡人 among 妖. (c) The migration toast names both tracks only when
both exist (「境界重修：舊修為折算為 凡人境 4 級」). Fixtures (k) no-`town` legacy, (l) mortal main 6 standing in 青冥林.

**RC-13 `#dev` and the frame loop.** `XX.game === false` under `#dev` (every engine hook is a no-op): 62 registers
nothing, never migrates, never writes `realm`/`player`; `XX.realm` exists as an inert stub (`isMortal() → false`,
`P() → PL.lv`) so 60's immunity check and 80 never branch on it. All 62 ticks/listeners are wrapped `try … catch →
XX.logErr('realm.*')` with an error counter that disables the 62 tick after 50 errors (same pattern as 87).

**RC-14 Legacy level texts and APIs the spec missed.** Player-visible `Lv`/global levels still in code: 60 l.190–191
(levelup banner/toast), 60 l.213 (`canLearn` reason), 80 l.857 (plate text + red tint by `e.lv`), 80 l.1084/1086
(target frame), 80 l.1182 (book hint uses `sk.lv ≤ PL.lv`), 80 l.1386 (map zone labels), 80 l.1732/1750/1752 (book
states, ascend 「N 級蛻變」, 修習條件), 80 l.1815 (ladder), 80 l.1900 (zone banner). All switch to realm labels; the
legacy `levelup` event no longer shows any UI. 87's rivals are not 70 spawns (`mkRival`, own entity objects): 87 sets
`e.p`, `e.rl`, `e.yao = false` itself. 87 l.350 pays `C.expToNext(e.lv)·RT.exp`; replace with `E(P)·3` (§7.3).
`C.expToNext(lv)` **with** an argument keeps returning the old table value (70/87 legacy callers until STEP 4); without
an argument it returns the primary-track `need`. Recovery pills keep the `PL.lv < p.lv` gate on `floor(P_eff)` but the
item card shows the realm label of `p.lv`.

**RC-15 Resource pool regression.** Old Lv 1 had 240 內力 (`L.res + spirit·16`); the new 後天 1 bar is ≈ 150 and 凡人
體力 102, while jw/jn costs are unchanged. STEP 1 acceptance adds: casts per 20 s fight of the four starters at 凡人 1,
後天 1 and 先天 1 within ± 25 % of the shipped game at old Lv 1 / 2 / 8; if not, scale the 體力/內力 base (not the data
costs).

**RC-16 Dual-track pacing check.** Default focus 'mix' gives each track half of every kill; with
`P_eff = max + 0.25·min` this grows power at ≈ 62 % of a single-focus player, against enemy curves tuned for full rate.
STEP 5 acceptance: the full playthrough bot runs once with 'mix' and once with 'm'; both must reach the 殘劍靈尊 with
`P_eff ≥ 18.5` inside the §7.5 time ± 15 %; if 'mix' falls short, raise meditation 靈氣 (§6.2) — never the kill split.

**RC-17 Clarifications.** (a) T2 failure keeps the 縷; success converts them (§4.3). (b) The 4 s breakthrough is refused
while `XX.state !== 'play'`, in a duel, or with a 內息紊亂/靈氣逆衝 status (button 「內息紊亂，需先調息」). (c) The 宗師
threshold 先天 10 follows the user's sequential-order answer (先天 first, then 宗師; the original text's 「後天10級後可衝宗師」
is superseded); justification as D10. (d) 萬劍碑 (≈ 114, 34) lies inside the safe 聽濤峰 circle (112, 14, r 24) —
STEP 4 must keep it there (reachable at 先天 5–10 without fighting the 劍冢古道 P 12–16 spawns). (e) The 金丹 1–10 of
the original request is superseded by the user's later answer 金丹 1–60 (§2.1 is correct).

---

## 15. Deviations (as built)

### STEP 1 (data + core model + saves) — built 2026-12-17

Files: `tools/gen-data.mjs` (→ `src/xx/20-data.js`), **new `src/xx/62-realm.js`**, `src/xx/60-combat.js`, `src/xx/10-core.js`
(events), `src/xx/00-core-early.js` (stub), `src/xx/80-hud.js`, `src/xx/85-town-life.js`, `docs/XX_API.md`, `docs/modules/combat.md`.

1. **`#dev` stub lives in 00-core-early** (RC-13): every module ≥ 10 (10-core, 60, 62 …) is skipped under `#dev`, so the
   inert `XX.realm` stub (`ready:false`, `isMortal() → false`, `P() → PL.lv`, `meets() → true`) is defined in 00; 62 replaces it.
2. **80-hud, beyond `hasSave`** (pulled forward from STEP 3, minimal, so nothing shows the old global level): the HUD frame
   shows the level *inside* the primary realm (`PL.rlv`) and its 修為 need (`PL.expNeed`); the 境界 column of the sheet shows
   per-realm ladders with their own ranges (「凡人境 2 / 1–20 級」, both tracks when 引氣入體), 修為 `xp / need`, and
   「下一重境界：後天境（凡人境 10 級可衝關）」 per track. It refreshes on `realmLevel` / `breakthrough`. The full panel
   (meters, breakthrough card) stays STEP 3. Book texts (80 l.1732/1752) and enemy plates are untouched (STEP 3 / 4).
3. **85-town-life**: `begin(true, {skip})` calls `XX.realm.skipStart()` (needed for acceptance (i)); `playerProgress()`
   also reads `player.prog` and `realm`. **INTERIM until STEP 5**: `joinSect()` calls `XX.realm.bridgeJoin()` (煉氣 1, like
   跳過序章, flag `realm.flags.bridgeJoin`), otherwise a prologue player who joins could not learn any sect art (all need
   煉氣) before T4 exists. STEP 5 removes the call and replaces it with T4 (RC-8).
4. **Interim gap (by design of the step order)**: RC-1 is live, so a new-game 凡人 earns 修為 only from `'quest'` / `'hare'`
   sources — neither exists in content until STEP 2. Kills give 0. 70 kill exp and 87 rival exp still use the old-table
   units through `C.gainExp(n)` → `gain(n, 'kill')` until STEP 4 (`C.expToNext(lv)` with an argument = old table, RC-14).
5. **Migration, position (RC-12b)**: "inside a forest zone or on the route" is implemented as *outside the town-shelf
   circle* (centre (−4, −284), r 86); the target is 鎮西街 at the 西柵門 (−40, −235.5), because 85 has no `town` respawn
   key (only home / temple / sect / shrine / camp).
6. **Migration, low-level sect members**: the specced floors `max(2.0, Pt)` / `max(4, Pt)` put every migrated sect member
   at `P_eff ≥ 4.5` (old Lv 3 → 後天 2 + 煉氣 1, P 4.56, +51 %). The ±5 % drift holds from old Lv ≈ 6 up (fixtures a, f, g
   ≤ 2 %; h, old Lv 25, −7 % within ±10 %). Kept as specced (a disciple is at least 後天 + 煉氣 1).
7. **Migration, immortal `hist`** above 煉氣 (old Lv 31+, debug only): break levels = the gate levels 30 / 40 / 50.
   跳過序章 / `setRealm` martial `hist` = the canonical 12 / 22 / 16; skip start sets `N = 10` (the first 口).
8. **Skill requirement text**: the nine 以武入道 arts (RC-10) carry `req.x = {t:'i', r:4, lv:1}`; the generator applies the
   rule to every martial skill whose resource is `spirit_mana` / `hp_and_mana` (exactly nine; `--check` asserts 9) and
   appends 「・已引氣入體」 to `req.text`. `canLearn` reason: 「境界未至：需後天境 18 級」.
9. **`gain(n, src)`** rounds the multiplied amount to an integer, minimum 1 per call; 'mix' gives the odd point to 武道.
10. **Level-up feedback**: toast 「修為精進・凡人境 2 級」; at the first level of a sub-stage band a banner
    「粗通拳腳 / 凡人境 6 級」 (replaces the data pack's per-level `event` banners); full heal as before.
11. **Debug** `XX.debug.breakthrough(id, ok, r)`: `ok === false` → the §4.5 failure (optional fixed `r`), otherwise the
    success transition *without* requirement checks (the real `can()` / `attempt()` arrive with STEP 2+). Extra debug
    helpers: `realmGain(n, src)`, `clearImmortal()`. `cultivate()` also takes `xf: 'tuna' | [...]`.
12. **player v2** also writes `prog: 1` once anything was earned (80 `hasSave` / 85 `playerProgress` read it).
13. **No 62 tick work** besides the 15 s save and the `cd.brk` countdown; 靈力 regen is in 60's `combatTick` next to 內力.
    `XX.realm.track(t)` allocates (UI use only; never per frame).

#### STEP 1 verification fixes (independent review, 2026-12-17)

- 60 `equip()` refuses an art whose `sk.req` is not met (the load-time swap of §2.5 could be undone from the book);
  80 shows 「境界未至：需…」 for that refusal.
- 62 point debt: a level lost to a failed breakthrough whose points were already spent records `flags.dS` / `flags.dK`;
  re-earning that level pays the debt before granting points (fail → regain no longer farms stat / skill points).
  `resyncPoints` clears the debt. `applyFail` also re-runs the locked-skill swap (a lost level can fall below an equipped
  art's requirement).
- 62 `afterLoad` clamps each track's `xp` to its `need` (§2.6; an edited / stale save with a huge `xp` jumped to 圓滿).
- RC-1 "no float": 70 `onDeath` and 87 rival rewards show 「修為 +N」 only when `C.gainExp` actually paid (a 凡人 saw
  「修為 +20」 for a 竹靈 kill that paid 0).

### STEP 2 (the mortal stage) — built 2026-12-17

Files: `src/xx/05-world-early.js` (meadows, 24 gather props), `src/xx/10-core.js` (`XX.body`, events),
`src/xx/60-combat.js` (妖 immunity), `src/xx/62-realm.js` (prof, 內力 cultivation, 心法, 天材地寶, `can` / `attempt`,
內息紊亂, stage-7 sub-steps), `src/xx/70-enemies.js` (`yetu`, `yao`, meadow spawns, gather figures),
`src/xx/80-hud.js` (minimal breakthrough card, meadow zone text, tracker line breaks), `src/xx/85-town-life.js` (tasks,
gathering, lessons, 艾香, 殘頁, shops, quest 修為), `docs/XX_API.md`. `20-data.js` / `tools/gen-data.mjs` are unchanged
(`DB.treasures`, `DB.breakPills` from STEP 1 cover every item used here).

1. **Meadows, sizes and places.** The spec's r 22 / r 16 circles do not fit the open ground at either place. As built:
   - `meadowE` 東郊草坡 is (72, −292) r 13, and `meadowW` 西園荒地 is (−76, −332) r 9.
   - Both were re-probed for walkable ground. Sample validity is 0.96 / 0.935.
   - The west edge is 33.7 m from 林口, so RC-5 (≥ 30 m) holds.
   - They are appended at the end of `zones` (existing indices unchanged) with `prio 6`, and neither is `safe`.
   - East of `meadowE` the ground falls into a ravine (x ≈ 82, y −10 … −60). 70 `canStand` for mundane animals therefore
     needs the meadow circle + 1.5 m **and** ground ≥ 0.8. Flee hops are clamped to `r`, and a hop onto a bank turns back
     toward the middle. Without this, a hare could lure a player off the edge, where they were stuck.
2. **Spawn distance.** `minSpawnDist` is 9 / 6.5 (spec 12), because the meadows are small. The meadow cap is 7 / 5 and
   respawn is 40 s (RC-6).
3. **Gather nodes are 70 figures, not a 45-town batch.** The 24 nodes are drawn by `XX.enemySys.figure()` with the new
   primitive models `gwood` / `gbamboo` / `gherb` (0 extra draws: they ride the enemy instancing).
   - `fig.hide` / `it.off` hide a node for 120 s.
   - The interactables are registered by 85 `gatherInit()`.
4. **`XX.body`** (10-core) was added, because 62 shadows the engine's `S` with its own realm state.
5. **RC-4 is a superset of the spec.** While a 凡人 is on stage 5 without the crate:
   - `zonePop.forestEdge.suppress()` stops 林口 spawns.
   - 85 removes every non-guard monster of `forestEdge`, and anything within 40 m of the crate.
   - The three crate guards spawn `passive`.
   - 〔F〕點燃艾香 is a 2 s channel. Guards nearby do not cancel it; moving does.
   - Once lit, the guards turn passive and `return` to a point 17 m away. They are removed after 6 s.
   - Measured: west gate → crate → west gate, 0 player hits. HP only rises, from the level-ups the crate pays.
6. **In-game day.** `tod` is static by default, so the "day" (shop stock, the RC-6 per-giver cap) advances when you
   sleep at the inn into the morning, or when `S.tod` wraps (a drop > 12 h).
7. **State homes.**
   - Tasks, task cooldowns, the day, paid hand-ins and stock live in the town save (`town.tasks`, `taskCd`, `day`,
     `paid`, `stock`).
   - Lesson bits and scrap sources live in `realm.lessons` / `realm.scrap`.
   - The lesson in progress is runtime only. Death or reload cancels it, and the next talk restarts it.
8. **Breakthrough UI is minimal (the full card is STEP 3).**
   - Sheet column 1 gets a card with the requirement checklist, the chance with its parts, a pill checkbox and a 〔衝關〕
     button. A disabled button shows the reason, e.g. 「內息紊亂，需先調息（2:41）」.
   - The column scrolls; the button sits below the fold at 720 p.
9. **Lessons as built.**
   - 1 握兵: 20 basic hits, on anything.
   - 2 三連: five full 0-1-2 combos within 30 s. Pressing J nonstop does not count: the engine's finisher chain stays
     on index 2 until the combo gap resets it.
   - 3 身法: five timed dodges on the dojo dodge drill.
   - 4 招式: five melee + five ranged skill hits. The 凡人 體力 bar limits the rate.
   - 5 實戰: ten 野兔 within 240 s.
   - Each lesson pays `qxp(L.xp)` (src `'quest'`) and proficiency.
   - Available from stage 4 and 凡人 3, one at a time and in order.
10. **The three 殘頁.**
    - First hand-in of 收青竹 (吳貨郎).
    - First hand-in of 採藥 (葉郎中).
    - 錢朝奉: 60 文, or once for a 前朝古錢. This is offered from stage 7 or once the player holds a page.
    - 秦師父 assembles three pages at 凡人 10+ (or later) → `learnXinfa('tuna')`, which also learns `jn_p_01`.
11. **Shops.**
    - 回春堂: 易筋鍛骨丹 `pill_01` 150 文 (one per day, while 凡人 ≥ 10) and 百年老山野參 `tr_02` 120 文 (one per day,
      凡人 ≥ 10 or later).
    - 土地廟: 紫檀線香 `it_44` 15 文. Using it clears 內息紊亂.
    - 許掌櫃 turns 3 兔肉 into the 酒菜 buff.
12. **鏢局 board.**
    - Deliveries also pay 修為 `taskXp(26)`. Past 凡人 they are capped at 2 per day.
    - Hunt jobs are disabled for a 凡人 with 「需後天境」. `takeJob` refuses them too.
13. **Quest 修為 per stage** (`qxp`, src `'quest'`): 柴房 10, 族長 (s2) 20, each first dojo drill 20, 阿武 (s4 → 5) 10,
    crate 80, 老船夫 60. A new game reaches about 凡人 6 at s7a.
14. **`gain()` multiplies by the 修為% stat.** Quest and 野兔 amounts get `1 + D.exp/100` like any other source. A 5 %
    origin turns the 劈柴 hand-in's 42 into 44. The acceptance test checks `taskXp` = 30 + 4·lv, and the paid amount
    = `round(taskXp · k)`.
15. **Mortal art gate.** `C.learnGate` now refuses every non-`jw` skill for a 凡人 (「凡人只能修練兵器百解」). This is
    stricter than the old 江湖-faction gate, as specced in §3.3.
16. **青冥林 warning.** When a 凡人 enters a forest zone, two toasts show at most once a minute: 「青冥林・妖物橫行」 and
    「凡人之軀傷不得妖物，先練出內力再來。」. The zone banner itself stays 80's.
17. **Acceptance 7 uses real attempts.** `XX.debug.rolls(id, n, o)` runs n real `attempt()` calls from one fixed state,
    restoring the realm state, bars, points and pill after each. It does not sample `can()` alone.
18. **RC-1 rival check.** 87 has no debug rival spawner. Rival kills pay through `C.gainExp(n)` → `gain(n, 'kill')`, so the
    test asserts that `C.gainExp(500)`, `gain(50, 'rival')` and `gain(50, 'kill')` all pay 0 to a 凡人 and leave `m.xp`
    unchanged.
19. **Perf: a `far` draw distance (70).**
    - At first the 野兔 and the 24 gather figures in the east meadow added 8 draws (4 opaque + 4 reflection) to the
      `town` / `townNight` views.
    - Fix: they now have a 45 m draw distance (`T.far`) and do not switch the enemy reflection pass on.
    - Measured against a same-VM rebuild of the pre-realms sources: `town` 174 draws (±0), swMs +1 %; `townNight` 156
      (±0), +2 %.
    - `.perf/cc.json` is from another VM (all JS / SwiftShader times there differ by ~50 %), so its absolute times are
      not comparable. Draws vs `cc.json`: 174 / 156 (cc 175 / 156).

### STEP 3 (UI) — built 2026-12-17

Files: `src/xx/80-hud.js` (HUD frame, 境界 panel, plates / target / boss, zone + map labels, skill book, stat cards, hints,
new-game card texts), `src/xx/62-realm.js` (`label` short/full, `zoneText`, `lifespan`, `meters`, `short`; `can()` while the
panel is open), `src/xx/52-hero.js` (`rootGrade`, creator preview from `DB.realm2`), `src/xx/82-creator.js` (起始境界),
`src/xx/60-combat.js` (legacy level-up / `canLearn` texts), `tools/gen-data.mjs` → `src/xx/20-data.js` (data-pack 「Lv.N」
texts), `docs/XX_API.md`, `docs/modules/hud.md`, `docs/modules/charcreate.md` §5.7.

1. **Plate labels use the short form** 「竹靈　後天 5 級」 (spec §8.3); `label(p)` now returns `{r, name, short, lv, text, full}`
   (`text` short, `full` 「後天境 5 級」). `e.rl` is read when a spawner sets it (STEP 4); otherwise `label(e.p ?? e.lv)`.
   野兔 / 木人樁 (`mundane` / `dummy`) show no level. Red when `eP ≥ P_eff + 0.7`. Until STEP 4 retunes zones, `e.lv` is
   still the old scale, which is the same scale as P, so the labels are already correct for today's spawns.
2. **Zone / map ranges** `zoneText(lv0, lv1)`: e.g. 林口 [1, 3] → 「凡人 1 級–後天 5 級」, 青冥林 → 「後天 1–13 級」, 劍冢
   → 「宗師 14–39 級」 (the old-Lv zone ranges until STEP 4 sets float P ranges).
3. **Breakthrough card below the level gate** shows the full checklist with ✗ items but 「成功率 —（…十級方可衝關）」
   instead of a number (the 5 % clamp would read as a real chance). The T1 checklist is `can()`'s (RC-3: no 心法 row; the
   心法 are listed under 修持).
4. **`can()` while the 角色 panel is open**: opening a panel sets `XX.state = 'paused'`, so the STEP 2 card only looked
   ready because it was rendered before the pause; with the §8.2 2 Hz refresh it read 「此刻無法衝關」. `blockWhy()` now
   accepts `paused` when `XX.ui.isOpen() === 'sheet'`; the 〔衝關〕 button closes the panel before `attempt()` (state
   `play`), so the attempt itself is unchanged.
5. **Disabled reasons**: `can().why` 「條件未足」 is rewritten in the card: only the bar missing → 「需體力將滿——先打坐（Z）
   回氣」, else 「尚缺：<first unmet item>」; global reasons (調息中 m:ss / 附近有妖物 / 內息紊亂…) pass through.
6. **Immortal card**: only T5 (築基) is shown after 引氣入體, as 「後續開放」 with its two requirements. No T4 card yet: the
   STEP 1 `bridgeJoin` gives 煉氣 1 on joining, so a joined player always has the 仙道 track until STEP 5. 吸納靈石 is shown
   only when `XX.realm.absorbStones` exists (STEP 5).
7. **Layout**: sheet column 1 widened 250 → 282 px. Between 761 and 1000 px wide (and ≥ 521 px tall, e.g. 960×540 touch)
   the attribute and derived columns stack in column 2 (`grid-template-rows: auto 1fr`); below that the existing
   one-column phone layout applies. Column 1 is rebuilt by a 2 Hz poll only when its html string changed (`SH.c1h`);
   the 明細 `<details>` state survives rebuilds.
8. **Stat cards**: the data pack's `max_resource` per-point line is not applied by 62 `derive()`, so it is replaced by the
   real bar terms: 體魄 「體力 +4」 for a 凡人, 靈力 「內力 +8」 from 後天 (and 「靈力 +8」 with 引氣入體).
9. **Data-pack text (RC-14)**: two strings showed 「Lv.N」 (江湖武學's `core_mechanic` 「Lv.21 後可靈力灌注…」 in the book
   header, and `combat_formulas.martial_to_immortal_conversion`). `tools/gen-data.mjs` `lvText()` rewrites them
   (「引氣入體、修至煉氣十級後…」, 「引氣入體後…」, any other 「Lv.N」 → 「舊 N 級」); `--check` fails if any 「Lv」+digit is
   left in the generated file. `20-data.js` was regenerated (still within the +12 KB budget).
10. **60 legacy texts**: the old-table `levelUp()` (only reachable without 62) and the `canLearn` fallback no longer print
    「Lv.」.
11. **Creator**: summary and card 「起始境界：凡人境・一級」 / 跳過序章 「後天境一級・煉氣期一級（入宗時長老為你引氣入體）」;
    易容 shows the current realm(s). The title's new-game card texts mention 凡人境一級 and the skip start.
12. **52 `rootGrade(g?)`** (owner list of STEP 3) returns `{kind, pts, mult, name}` for §6.1 / §6.2; it reads the root
    grade even before the stele reveals it (T4 needs the real root). Used from STEP 5.
13. **Acceptance mechanics**: the "0 DOM writes per frame" check calls 80's `hudFrame` drawUI callback 300× interleaved
    with `XX.debug.step(1)` (the ~1 fps software renderer would need 5 min for 300 real frames), with a MutationObserver
    on `#xh`. The "凡人 12, T1 card 52 %" shot uses 凡人 12 + 內力 21 (150 % via 天材地寶) + 悟性 / 體魄 14 + one earlier
    failure (保底 +5): with all stats 10 a 凡人 12 tops out at 44 % (the §4.6 example 52 % is 凡人 15, N 20).
14. **Verification fix (2026-12-17)**: the 修持 「內息紊亂」 countdown used `floor(t/60)` with `ceil(t)%60`, so e.g. 179.1 s
    read 「2:00」 (card said 「3:00」); it now formats `ceil(t)` like 62 `fmtT`.

### STEP 4 (後天 → 先天 → 宗師, 意, route re-tune) — built 2026-12-17

Files: `src/xx/62-realm.js` (縷, 氣海 / 化液, 先天功 shrine, 悟意 sites, 意 state `YI`, 意壓, 機緣 nodes, channel runner,
龍血朱果 體魄), `src/xx/60-combat.js` (意 hooks in the basic combo and `computeHit`, 意壓 in `damagePlayer`, `statFlat`),
`src/xx/70-enemies.js` (float P spawns, `statsOf(t, p)`, `E(p)` exp, `e.p` / `e.rl`, `'kill'` / `'boss'` gain),
`src/xx/05-world-early.js` (zone P ranges §7.1), `src/xx/87-route-life.js` (rival P / labels / `yao:false`, rival exp
`E(P)·3`, 林岫 `max(8, P_eff + 0.3)`, L5 `pill_02`, 慕容's taunt), `src/xx/47-route-build.js` (萬劍碑 prop),
`src/xx/85-town-life.js` (items `pill_02–04`, `tr_03r`, `tr_03/04/07/09/11`, 葉郎中 煉化, kill drops, copper rule ≤ 6.5),
`tools/gen-data.mjs` → `src/xx/20-data.js` (後天 K), docs.

1. **後天 K changed: `2.5 + .12·lv` → `1.8 + .1·lv`** (kills per level at equal power). With the §2.3 value the route bot
   (RBOT walking the 青冥林 trail town → camp, fighting what aggroes) reached only **後天 9** (17 kills); acceptance 1
   wants 後天 11–15 and §7.5 wants ≈ 13. The bot's kill count varies run to run (17 / 22 / 30 seen), so K was chosen to
   centre the arrival: 17 kills ≈ 後天 11, 22 kills → **後天 12 (measured)**, 30 kills ≈ 後天 16. Stairs: L1–L9 rival 修為
   then lands ≈ 後天 22, after 慕容 ≈ 後天 24 (§7.5). Consequences: `need(後天 12)` is 300 (STEP 1's 394 test value is
   obsolete); **白額山君 at 後天 20 pays 2 035 against a need of 638 (≈ 3.2 levels, not the 2.5 of acceptance 6)**.
2. **Rival hp for low P (`RT.lowHp = .25`)**: the 後天 entry grants `all +3`, so a 後天 3–14 player hits ≈ 30–50 % harder
   than the old Lv 3–7 player the §13.6 table was tuned with; L1–L4 fell to −34 … −52 % TTK. Rivals now get hp ×
   `1 + .25·max(0, 6.5 − p)` (L1 ×1.95 … L6 ×1.15, none from P 6.5). 林岫 `linHp` 3 → 4.5 (her TTK was −38 %).
3. **Enemy P details**: `statsOf(t, p)` uses the analytic hp curve at float p and interpolates `atkBase` / `defBase`
   between `floor(p)` and `ceil(p)`; `t.elite` types (古木精) spawn at `+0.5 P` (was `+1 lv`), the second member of a pack
   at `−0.3 P` (was `−1`); night `nightLv` = `+0.5 P`. `minLv 2` → `minP 2.6`. Summons: `p − 2` (`jiankui` `− 4`).
   Kill reward = `E(p) · (boss 12 | elite 2.5) · expMul · f`, `f` from `p − P_eff` (same curve as before, on P).
   `XX.debug.spawn(type, n, {p | lv})`; `XX.debug.enemies()` also lists `p`, `rl`, `exp`.
4. **Rival exp** goes through `XX.realm.gain(…, 'rival')` (split by 主修); a slot is marked paid only when 修為 was
   actually paid (STEP 1 verifier note: a 凡人 lost the reward for good).
5. **Sites / nodes owner**: the 溪畔石龕 「參悟石壁」, the three 悟意 sites and the four 機緣 nodes are registered by **62**
   (not 87 / 85): they only read / write realm state, so one owner keeps them consistent. 47 only builds the 萬劍碑 mesh.
   Positions (probed walkable): 萬劍碑 (117.6, 34.2) inside the safe 聽濤峰 circle (RC-17d); 落霞亭 (177, −71); 觀瀑台
   (−40, −4); 先天無漏花 (−186.5, −90.5) behind the shrine; 青蓮道心草 (121, 22) 聽濤峰; 龍血朱果 (10, 140) 後山; 玉髓天靈果
   (110, 80) 劍冢古道. Nodes glint (`XX.fx.glow` lilac, ≤ 1 per 1.2 s within 40 m); 〔F〕 2 s channel; flags
   `realm.flags.jy_*`.
6. **Channels** (62 `channel(dur, label, done)`): cancelled by moving > 0.8 m, any hp loss, death or leaving play
   (「…被打斷了」). 參悟石壁 5 s, 觀想 15 s, 採取 2 s.
7. **先天無漏花** drops raw (`tr_03r` 「先天無漏花（生）」, 「需入丹煉化」); 葉郎中 煉化 for 30 文 → `tr_03` (+2 縷, may exceed
   the cap by 2, refused when it would add nothing). Sources: the shrine node (once) and 白額山君's first kill.
8. **Kill drops** (85 `realmDrops`): 白額山君 first kill → `pill_02` + `tr_03r`; 殘劍靈尊 first kill → `pill_03`; 寒潭蛟
   elite 8 % → `pill_03`; 後山 / 寒潭 elites 4 % → `pill_04`; 古木精 8 % → `tr_02`; 冰魄 elite 10 % → `tr_04`. First-kill
   flags `realm.flags.fk_*`. L5 first clear adds `pill_02` (87).
9. **龍血朱果** `tr_09`: 體魄 +2 permanently through a new `XX.realm.statFlat(k)` read by 60 `recalc` (allocation-free; the
   points system is untouched), heal 300, `flags.zhuguo = 1` for STEP 5's T4 機緣 (the fruit is eaten, the 機緣 stays).
10. **意 implementation**: 62 keeps one preallocated `XX.realm.yi` (`YI`), refreshed at 2 Hz by a numeric key (weapon,
    真意, realm, band) and on level / breakthrough / 真意 events. 60 reads it: basic reach `+range`, cone `+cone`, 3rd
    hit kb × `kbMul`; `computeHit` × `YI.dmg` for basic / melee, × `1 + .03·band` for `weapon` / `sword_intent` melee
    skills, crit `+2 %·stacks`. 3rd swing: 劍氣 `queryLine` (sorted, ≤ `pierce`), 刀意 `armor_break` stacks =
    `armor / status value`, 拳罡 `queryCircle` + echo strikes through 60's `after()` queue. 拳意 attack-speed stacks are
    a 62 mod source (`atkSpd`, they affect skill recovery; the engine's basic swing speed is unchanged). No HUD chip:
    stacks show as a float 「劍意・三」 / 「拳意・五」 at the cap (≤ 1 / 0.5 s).
11. **意壓** sets `e.yiYa` (60 `damagePlayer` × 0.9) instead of touching `e.atkMul`, which 60's status code rewrites.
12. **化液** banner 「氣海化液」 / 「真氣凝液，內力如潮」 (once, `flags.yhDone`); 天山千年雪蓮 that completes 化液 triggers it
    too. 先天 below 10 with a full 氣海: toast 「氣海已滿，先天十級後方能化液」.
13. **縷** float 「先天真氣 +1 縷」 + lilac ring; at 3 縷 the toast points to the panel. T2 converts `zq` to `qh = 5·縷`
    (STEP 1 code); a failed T2 keeps the 縷 (RC-17a, tested).

**STEP 4 verification (as built).** Route 林口 → 問道坪 with the RBOT: 22 kills, 0 deaths, arrived 後天 12, 0 mortal-immune
events. Duels L1–L10 all won by the dodge bot (TTK 20.8 / 26.2 / 39 / 40.5 / 25.6 / 76.4 / 22.2 / 59.3 / 40.4 / 84.2 s;
L1 sits at the +30% edge of the old table), 慕容 P 7.9 vs 後天 23 won at 64% hp; 林岫 ring at P 8.36 won (73.9 s). 白額山君
exp 2 035 vs need(後天 20) 638. Perf (same-VM, pre-realms build vs current, `--views forest,forestNight,den,tianti,plaza
--quality med`): swMs −6 / 0 / 0 / −4 / **+4** % — plaza is 1 point over the 3% budget, spread evenly over all render segments
(drawRocks +7 ms is the 萬劍碑 chunk in view); `.perf/route.json` comes from another VM and was not used. 意 VFX: 劍氣 2
primitives (beam + arc), 刀意 1, 拳罡 ring + 1 spark burst + echo slash; 意壓 scan 0.0008 ms.
Regression (STEP 1–3 suites, `#dev`, `--no-glb`): all runs end "OK — no errors". Expected change: the STEP 1 check
"need 後天 12 = 394" now reads 300 (K 1.8 + .1). Two STEP 1 asserts (`canLearn` reason text, `label()` 「先天境」 wording)
were already stale before STEP 4. The fp-mortal 「無效」 assert failed once under parallel CPU load and passed when re-run alone.

### STEP 5 (仙道: T4–T7, 靈氣, flight on 靈力, final integration) — built 2026-12-17

Files: `src/xx/62-realm.js` (T4 `canT4` / 機緣 / 靈根 / 體質 / 武道 terms, 靈氣逆衝, `immortalBorn`, T5–T7 `canImm` with
required + auxiliary pills, 靈氣 meditation, 吸納靈石, 洗靈池 / 靈泉 interactables, RC-16 overflow, RC-13 tick guard),
`src/xx/50-player.js` (flight drains `sp`), `src/xx/85-town-life.js` (`joinSect` gives `pill_04` + 《雲夢引氣訣》, no
flight; items `lingquan`, `pill_05..10`; 線香 clears 逆衝; buff 「靈氣逆衝」), `src/xx/87-route-life.js` (`canFly() =
joined && immortal`, toasts), `src/xx/80-hud.js` (T4 card with 機緣 picker, T5–T7 cards), `src/xx/47-route-build.js`
(chunk `route:xiling`, 洗靈池), README, `docs/XX_API.md`, `combat.md`, `enemies.md`, `hud.md`, `town.md`, `route.md`,
`charcreate.md`.

Deviations (as built):

1. **洗靈池 at (22, 14)**, not ≈ (14, 30): (14, 30) is inside the 大殿 collider (the probe pushed the player 3.8 m).
   (22, 14) is open, flat terrace ground (y 150) east of the hall's front, in the sect safe zone. Prop: stone rim (lathe),
   water disc, 8 kerb stones, a small 「洗靈池」 stele; one collider circle r 2.75 + one box; +1 draw batch in the sect views.
2. **洗靈池 as a 機緣 needs the player at the pool** (< 5.5 m); 〔F〕 there (`rl_pool`, r 4.6) opens the 境界 panel. Its
   cooldown is 5 min (`cd.wash`, saved). After 引氣入體 the same prompt reads 「池畔打坐（靈氣倍增）」.
3. **機緣 selection**: every available 機緣 is used by default (wash / 靈泉水 / 朱果 / 開脈通玄靈丹); the panel has a
   checkbox per item and `can('T4', {wash:false, …})` leaves one out. All selected items are consumed on the attempt.
4. **靈泉 at the 寒潭觀景台 (−31.6, 102.6)**, not on the 寒潭 shore: the shore is flight-only (route.md), so a pre-T4
   player could never fetch 靈泉水 there. The viewing terrace is the old 寒潭階 head, reachable on foot (y 148, flat; zone
   後山). 2 s channel, once per in-game day (`flags.lqDay`); a faint water glint while today's draw is still there.
5. **RC-16 pacing**: meditation 靈氣 is `need/200` per second × concentration (was `/300`), and `gain()` hands a 圓滿
   track's share to the other track (宗師 40 → all to 仙道; 煉氣 40 without a 築基丹 → all to 武道). Verified with a pacing
   model (`s5/pace.js` / mix-vs-m sim), **not** with a full bot run to the 殘劍靈尊 (see open problems).
6. **靈氣逆衝** (failed T4) is a 120 s state (`cd.nichong`, saved, clamped 0–600): 氣血回復 −50 %, blocks every
   breakthrough (「靈氣逆衝，需先調息（m:ss）」), buff chip 「靈氣逆衝」; 紫檀線香 `it_44` clears it like 內息紊亂.
   No 修為 loss on a T4 failure; pity +10 per failure (cap 30) instead of +5 (cap 20).
7. **T4 is not on `cd.brk`** (only 逆衝 and the wash cooldown gate it); a T4 success does not start the 60 s `cd.brk`.
8. **`XX.debug.give(id, n)`** falls back to bag items when `id` is not a skill (needed for `give('pill_05')`).
9. **RC-13**: the realm tick runs in try/catch and disables itself after 50 errors (logged once via `XX.logErr`).
10. **`bridgeJoin` is no longer called** (kept exported for old callers): joining no longer creates the immortal track.
    Migrated saves that already had 仙道 (STEP 1 bridge) and 跳過序章 keep 煉氣 1 + flight.
11. **T5–T7**: the attempt consumes the required pill (and the 輔丹 when ticked) and empties 靈力 (`sp = 0`); T1–T3 still
    empty 內力. Without the required pill `can()` returns `noPill`, `why = 「丹藥未得・後續版本開放」` and the panel shows
    chance 「—」. Failure: the same random 修為 loss on the 仙道 track + 3 min 內息紊亂.
12. 吸納靈石: 20 靈石 → `E(P_eff)·0.8` 仙道修為, at most once per 2 s (「靈氣尚在運化，稍候再吸納。」).
13. 引氣療傷: while meditating with 靈力 > 0 and hp < max, hp regenerates an extra `hpMax·medHpPct·0.5`/s for 1 靈力/s.
14. **No change in 60-combat**: the only `sp` costs (flight drain, T5–T7 attempt, 引氣療傷) live in 50-player and 62; 60's STEP 1
    `recalc` (spMax / spRegen from 62's mods) and regen are unchanged. Skills keep spending 內力 `mp`.

**STEP 5 verification (as built).**
- **Full scripted playthrough** `fp-full.json` on the `--no-glb` build (31 steps, one browser, ≈ 9 min): 118 PASS / 2 FAIL.
  The run covered the following, all PASS:
  - The mortal stage reached 凡人 10 in 12.8 sim-min via 野兔, tasks and gathering (修為 only from quest / hare).
  - 心法 → 內力 → T1, first a forced failure then a success, → 後天 1.
  - 後天 now damages 竹靈. The forest walk from the town to the camp.
  - The stairs L1–L10 were all walked in and won. T2 was rolled for real before L10: 40 % fail, 44 % fail, 47 % success,
    giving 先天 1 at L9. 《紫霞先天功》 was learned at the shrine and 3 縷 came from 111 s of 打坐.
  - 選拔: 測靈根, 問心 and 比武 vs 林岫 won.
  - 入門: 開脈通玄靈丹 + 《雲夢引氣訣》. Flight was still locked after joining.
  - At the 洗靈池: the F prompt opened the panel. The T4 card showed 95 %: 基礎 8, 真靈根 14, 悟性 6.4, 體魄 3.2, 體質 5,
    武道 6.8, 洗靈池 20 and 靈丹 35. The panel button gave 煉氣期 1.
  - After 煉氣 1: the 靈力 bar was full, `sw_m_01` was learnable and flight was on. Flying drained 237 → 231 靈力 over 1.5 s
    while 內力 stayed unchanged.
  - Meditating at the pool gave 140 修為 in 14.8 s, against the expected 143.4 (need/200 × 2 × 1.1).
  - Save → reload → identical realm state, P, 靈力, stones, bag and flight.

  The 2 FAILs were STEP 2's mortal-immunity asserts (「無效」 float, immune toast): in that run the bot's swings never
  reached the dummy 竹靈, so there were no hits and no events. The asserts also failed in one standalone fp-mortal re-run
  but PASSED in the regression run. A direct probe (a new mortal, the same spawn) PASSES with 7 / 7 swings → `immune`.
  The flake was already noted in STEP 4; it is test-sequence state, not STEP 5 code.
- **Unit runs** (dist), all PASS:
  - `s5-u12`: 44 asserts. Covers joinSect without 仙道; the T4 formula; the fail path (逆衝 / wash cd / pill / pity +10 /
    線香); 靈泉 +15; success; flight on 靈力; the 吐納 rate; 吸納靈石; reload.
  - `s5-u34`: 16 asserts. Covers skip start = 後天 1 + 煉氣 1 + flight; T5 「丹藥未得・後續版本開放」; with
    `debug.give('pill_05')` at 煉氣 30 → 築基 1; and the T6 failure path.
  - A T4 failure through the panel followed by a retry: wait for 逆衝 and the wash refill, then succeed.
  - 靈泉 at the viewing terrace: the prompt and +1 靈泉水.
- **Regression on the final code:**
  - All PASS: STEP 1 fixtures `st_adv`, `st_cc`, `m1` (154), `m2` (158); `tasks-lessons`, `xinfa-T1`, `rolls-rc6` and
    `bot-mixed`.
  - `st_ng` has the 3 known stale asserts (need 後天 12 = 300 after the STEP 4 K change, the `canLearn` text, the
    `label()` wording).
  - `hare`: 1 FAIL (xp delta 16 ≠ 4) under parallel load; it PASSES when re-run alone.
  - `fp-mortal`: RC-4 「no hits」 failed once (hits 1) and PASSES in fp-full.
  - `#dev` restores the pristine demo with no errors (`.shots/realm/step5/dev.png`). Every run ends with 「OK — no errors」
    and the loop alive.
- **RC-9 Monte Carlo** (`s5/pace.js`, 2 000 runs; worst case: 雜靈根 6, stats 10, 後天 1, no 命格, only the 洗靈池 +20,
  pity +10, a 5 min wait after each failure): mean time to 煉氣 1 is 6.5–7.0 min (varies by seed), and 0.00–0.10 % of runs
  exceed 45 min. PASS (target: within 30 min in expectation, ≤ 3 % over 45 min).
- **RC-16 pacing model** (post-sect 165 min, 20 % meditation, kills at equal power; P_eff at the end):

  | kills/min | 'm' before | 'mix' before | 'm' now | 'mix' now |
  |-|-|-|-|-|
  | 2 | 20.36 | 18.30 | 20.66 | 19.07 |
  | 2.5 | 22.24 | 19.64 | 22.54 | 20.04 |
  | 3 | 24.13 | 20.68 | 24.43 | 21.68 |

  'now' = the 圓滿 overflow + meditation /200. 'mix' now reaches the 殘劍靈尊 band (P_eff ≈ 19–20) at ≥ 2 kills/min.
  It still trails 'm' by 1.6–2.8 P: the immortal half grows from Pi 4 and adds only `.25·min`. This is model-based; the
  full bot run to the boss with both focuses was not done (open problem 1).
- **Perf** (`--quality med`, same VM, pre-realms build `base.html` vs now; `.perf/realm-s5-pre.json` / `.perf/realm-s5.json`):
  - STEP 5's own draws are +3 in `hall`: the 洗靈池 chunk, its stele marker and one glint. `plaza` is +1.
  - All other draw deltas between runs are the engine's ambient rabbit kids (`drawRabbits|kid`) and enemy counts, which
    vary with the view's seeded spawns.
  - tris: ≤ +0.05 % in the sect views. The default set shows up to +2.2 % in `rim` and `bamboo`; those come from STEP 2–4
    content (gather props, meadows), not STEP 5.
  - swMs: `hall` −2.0 % and +5.4 % in two runs, `plaza` −6.2 % and +3.7 %. The variance is inside the
    `gap:ensureSceneFB` segment (SwiftShader noise); other views are within ±4 %, except `town` +13.6 % in a run that
    overlapped another browser, +1.1 % on re-run.
  - The 62 tick costs 0.000–0.012 ms/frame (JS, all views) and 0.0013–0.003 ms/step in the sim.
  - Heap, measured with forced GC: 1 500 frames of 打坐 at the pool add +97 KB, the same as standing idle (+84 KB).
    1 200 frames of swinging add +1.1–1.5 MB in **both** the pre-realms build and now (an existing combat pool, flat
    once combat stops), so 62/60 add no growth.

Open problems:
1. RC-16 'mix' vs 'm' pacing to the 殘劍靈尊 is verified with the pacing model, not a full bot run.
2. The 洗靈池 sits beside the 大殿 east stairs and is close to the stair balustrade in some camera angles.
3. The 靈泉 lies inside 後山 (先天 6–16 spawns); fetching it at 先天 1–4 is a risk the player chooses.
4. The 06 screenshot (T6 failure) shows the earlier 築基期 banner still on screen; banners queue in real time.
5. Toasts queued during a fast sim (e.g. 「第一口內力已成」) can show after the state they announce has passed. This is
   cosmetic and only happens in the headless runs.

## 16. Review fixes and final integration (2026-12-17) — binding; where this section and §0–§15 disagree, this section wins

Two review passes (a play/measure review "R1" and a QA review "R2") ran against the STEP 5 build. All blockers/majors and the
cheap minors are fixed; each item below names the finding.

| # | finding | change (as built) |
|-|-|-|
| F1 | R1-F1 壽元 does not grow with 煉氣 for 先天+ | `lifespan()` is **additive**: martial base (`life` row of the martial realm) + immortal bonus = `life[0] − 90 + life[1]·lv` of the immortal realm (煉氣 +30 + lv, 築基 +110 + 2·lv, 金丹 +410 + 5·lv, 元嬰 +910 + 10·lv). 先天 4 + 煉氣 1 = 151, 宗師 20 + 煉氣 12 = 192 (「192 載（武道 150・煉氣期 +42）」). 「壽元 +N」 floats at 引氣入體 and every immortal level-up. D14 (display only) still holds. |
| F2 | R1-F2 引氣入體 near-certain for every 靈根 | 洗靈池 +20 → **+12**, 開脈通玄靈丹 +35 → **+18** (gen-data `BREAK_T`), and every 機緣 + the pill is × the 靈根 factor `JYK` (雜 .45, 真 .8, 地 .95, 異 1.05, 天 1.15, unknown .8). First try at 先天 1, stats 10, no 體質, pool + pill: 雜 43 %, 真 62 %, 地 72 %, 異 82 %, 天 89 % (後天 13: 33 / 52 / 62 / 72 / 79 %; 宗師 10: 55 / 74 / 84 / 94 / 95 %). |
| F3 | R1-F3 failure at the gate always drops below it | `loseXp(t, n, floor)`: a failed T1–T3 never drops below **level 10** of the realm (T5–T7: their gate level 30 / 40 / 50). The random loss `U = .15 + 1.1·r²` of a level is unchanged above the gate (「隨機降修為」 when the player over-levels; 凡人 12 loses 17–145 修為, may fall to 10). At the gate the banner reads 「根基穩在凡人境10級，修為未曾倒退；內息紊亂」. T1 base 20 → **25 %**; the card shows a hint below 50 % (「再練幾級、多攢內力，成功率更高」). |
| F4 | R1-F4 stairs trivial after the forest re-tune; R2-F9 TTK / 白額山君 | Rivals re-anchored to the measured arrival (後天 13–14): L1 4.6, L2 4.9, L3 5.2, L4 5.3/5.5, L5 6.0, L6 6.1/6.1/6.3, L7 6.7, L8 7.0/6.5, L9 7.4, L10 7.9; `lowHp` .25 → .08; rival `exp` 3 → 1.8 (no level elevator). 白額山君 `expMul .78`. |
| F5 | R1-F5 / R2-F1 default 主修 'mix' is the weakest | Default focus after 引氣入體 / migration / 跳過序章 = **'m' 武道為主**; a toast at T4 explains the choice; the radios show the split (「每殺：武 100%」, 「武 50%／仙 50%」, 「仙 100%」). Old saves whose 'mix' was never chosen (`flags.fc` unset) switch to 'm' once with a toast. 'mix' stays 50/50 (lossy by design: it trades power for two tracks). |
| F6 | R1-F6 氣海 / 化液 ≈ 14 min standing still | Meditation rates ×1.5 (氣海 .375·(1 + lv/30) %/s, 化液 .3·(1 + .02·(悟性 − 10)) %/s), and **kills temper the 氣海** (`qiKill`): +0.6 % 氣海 per equal-power kill (≤ 4 kills' worth), then +0.4 % 化液 once 先天 ≥ 10. The 修持 「打坐」 row shows the site ×1.2 and 青蓮道心 ×1.5. |
| F7 | R1-F7 意 barely touches weapon arts | Melee weapon arts (`jw_*`, tags weapon / sword_intent) get the 意 reach and cone, and fire the 意 release (劍氣 / 破甲 / 拳罡 + echo) 0.14 s after the art; `yi.skill` 1 + .06·band; 拳意 echo from band 1; brighter 劍氣 beam; 「劍意／刀意／拳意」 floats on the first 意 release of a fight. |
| F8 | R1-F8 card below the fold | 「下一重境界：<target>（<gate>・條件 n/m・成功率 x%）〔前往〕」 right under the 修為 bar; 〔前往〕 scrolls to the card; at ≥ 1001 px each sheet column scrolls on its own (the attribute columns stay in view). |
| F9 | R1-F9 / R2-F11 「10 / 0」, 「21 / 14」 | 內力 row prints `min(N, cap) / cap` + 「・溢 N（境界回落或藥力未化，升級後歸位）」, or 「（N 點・凡人境十級後方可續練）」 when the cap is 0. |
| F10 | R1-F10 hares weak vs tasks; R2-F3 RC-6 no margin | Hare 修為 4 + ⌊lv/2⌋ (7–13 hares a level) with **meadow fatigue**: H (hares hunted, decay τ 300 s of play, saved in `flags.hH`) above 16 scales the yield by 16/H → at most ≈ 3.2 full hares a minute. Pure hunting for 30 min (sim): 4/min → 凡人 11, 5.8 → 13, 9 → 13, 12 → 14 (RC-6 ≤ 15 with margin). 凡人 task 修為 base + 3·lv (was + 4·lv). |
| F11 | R1-F11 / R2-F8 no 靈氣逆衝 row | 修持 rows 「內息紊亂 m:ss」 and 「靈氣逆衝 m:ss」 with their effects (線香可解). |
| F12 | R2-F2 reload refills gather nodes; uncapped 凡人 tasks | Node cooldowns are saved (`town.gn`, seconds left) and restored at load / begin. Paid hand-ins per giver: 凡人 **4**, 後天+ 2 per 20-minute window of play (`town.pt`, `town.paidT`). |
| F13 | R2-F4 inn sleep resets the cap | The window is play time; `newDay()` resets only the shop stock. |
| F14 | R2-F5 v2 player without `realm` re-migrates | `rebuildV2(ps)` for `ps.v ≥ 2` (canonical martial path at `floor(P)`; sect members get 煉氣 1 back; toast 「境界資料遺失，已依修為重建」); migrations write `realm` before `player` and flush once. |
| F15 | R2-F7 closure in `siteMul` | module-level `nearQ(b, q)`. |
| F16 | R2-F10 stale banners | A breakthrough-result banner drops queued result / 修為精進 banners and ends a running realm cinematic; level-up toasts already collapse into one queued gold banner. |
| F17 | R2-F12 stale tests | Adapted copies in the scratchpad `realm/fin/` (list in §16.2); the suite runs serially (`fin/runall2.sh`). |
| — | R2-F6 perf baseline | see §16.3. |

### 16.1 Measured tables (in-page, final build)

- T1 chance (stats 10): 凡人 10 / N 10 → 25 %; 12 / 14 → 40 %; 15 / 20 → 57 %; 20 / 30 → 79 %.
- T2: 後天 10 / 3 縷 → 47 %, 18 / 5 → 71 %, 26 / 7 → 95 %. T3: 先天 10 → 41 %, 16 → 50 %, 30 → 71 %.
- Failure at the gate (r = 0 … 1): 凡人 10, 後天 10, 先天 10 → no loss, level kept. 凡人 12: 17 / 29 / 49 / 80 / 121 / 145 (→ 11, 11, 11, 11, 10, 10). 後天 22: 112 … 934 (→ 21 or 20).
- 壽元: 凡 1 = 70, 後 10 = 90, 先 4 = 120, 先 4 + 煉 1 = 151, 先 4 + 煉 20 = 170, 宗 1 = 150, 宗 20 + 煉 1 = 181, + 煉 29 = 209, + 煉 40 = 220.
- Hares at 凡人 5, 40 in a row: 6 × 16, then 5, 5, 5, 5, 4 … 2 (H = 40).

### 16.2 Verification (final build, `node build.mjs`, 14.85 MB; serial runs, SwiftShader)

| run | result | notes |
|-|-|-|
| build / `gen-data --check` | clean | `--no-glb` build (2.60 MB) boots to the title, `realm.ready`, loop alive, no errors |
| `#dev` | pristine demo | `XX.game=false`, only the early `XX.realm` stub, SKYLANDS spawn, Claris credit line visible |
| fp-full (creator → 凡人 → 後天 → stairs L1–L10 → 先天 → T4 → reload) | 119 / 1 | the 1 FAIL is RC-4 (one 10-hp hit on the west-gate → crate walk); intermittent: the same script passed in fp-mortal and in an instrumented rerun (0 hits) |
| stairs (dodge bot, inside fp-full) | all cleared | 後天 12 → 20 at L1–L9, 先天 1 at L10; minPct 84–100 % (L10 82 %), TTK 16–69 s, 0 losses |
| s5-u12 / s5-u34 (T4–T7, 靈氣, focus, flight) | 44 / 0, 16 / 0 | |
| fp-mortal / tasks-lessons / xinfa-T1 | 48 / 0, 18 / 0, 36 / 0 | |
| rolls-rc6 / hare / bot-mixed | 9 / 0, 9 / 0, 3 / 0 | |
| st_ng / st_adv / st_cc / m1 / m2 (saves, migration) | 34 / 0, 11 / 0, 12 / 0, 154 / 0, 158 / 0 | |
| gather-v2 (new) | 6 / 0 | node cooldown survives a reload; v2 player without `realm` → `rebuildV2` (先天 1・煉氣 1, P 8.84 for floor 8) |

Every run ended 「OK — no errors」 with the frame loop alive.

Asserts adapted because the design changed on purpose (copies in the scratchpad `realm/fin/t/`; the originals are untouched):
T1 base 20 → 25 (e4a, e1, f4); T4 machine bonuses × 靈根 factor (u1); a failed T6 at the gate keeps level ≥ 40 (u4);
後天 K = 1.8 + .1·lv, gate floor, short label, default focus 'm', new canLearn text (ng); 凡人 task 修為 30 + 3·lv (e3);
hare 4 + ⌊lv/2⌋ + meadow fatigue (hare); hand-in cap 4 per 20-min window and `newDay()` no longer resets it (e5);
凡人 start level after a failed T1 now 10 instead of 11 (e4c, e4d); basic-attack tests teleport next to 竹靈 instead of
relying on the camera yaw (e1, f4). New: g1–g3 (gather persistence, rebuildV2).

### 16.3 Performance (R2-F6)

`tools/perf.mjs --views town,plaza,hall --quality med`, pre-realms base vs final, 2 runs each, nothing else running:
draws / triangles / uploads unchanged in town and plaza; hall +2–4 % draws (洗靈池 prop); update 0.29–0.32 ms,
render 2.29–2.46 ms, sim step 0.17–0.24 ms; all deltas within run-to-run noise (−20 … +16 %, sign flips between runs).
No 60-fps device numbers exist (SwiftShader is a relative proxy only).
