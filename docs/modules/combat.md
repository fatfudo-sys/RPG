# combat — data, rules engine, skill VFX

Files: `tools/gen-data.mjs` → `src/xx/20-data.js` (generated, 106 KB; re-run `node tools/gen-data.mjs` after the data
pack changes), `src/xx/60-combat.js` (rules + `XX.fx`). Nothing else is touched.

## 1. `XX.DB` (20-data.js)

Compact positional rows decoded at load. No visual prompts / lore.

| member | content |
|---|---|
| `skills[]`, `skill(id)`, `skillsBy(factionIdOrCode, slot, maxLv)` | all 280 skills. Skill: `{id,name,slot('melee'\|'ranged'\|'passive'\|'buff'),code,faction,lv,tier,realm,rarityIdx(0-5),rarity,element,prereq[],cd,resType,cost,cast,recovery,canMove,sa,range,shape,params{angle,radius,targetPoint,dash,width,explode,length,speed,pierce,count,spread,critBonus,chain,chainRadius,tick},mult,hits,scaling{stat:weight},dur,status,chance,stacks,kb,rank{…per-rank deltas},maxRank:5,ascend{title,effect,mult,range,lv}\|null,tags[],desc,branch}` |
| `levels[1..50]`, `level(lv)`, `maxLevel` | `{lv,exp,hp,res,statPts,skillPts,tier,realm,sub,resName,track,event,bonus:{hp,res,all}}` |
| `realms`, `realmOf(lv)` | realm tiers |
| `stat[id].per{target:perPoint}`, `statIds` | six attributes and their per-point effects |
| `element[id]{counters,counteredBy}`, `elementMod(atk,def)`, `elRules` | +25 % / −15 %, generative cycle +12 % dmg / −10 % cost |
| `status[id]`, `statusIds` | 24 statuses `{name,category,maxStacks,dur,tick,value,desc}` |
| `factions`, `faction(id)`, `factionByCode(code)` | 14 factions |
| `synergies`, `synergy(id)` | 32 synergies `{id,name,category,condition,tags,elements,minSlots,effect}` |
| `presets`, `pills`, `pill(id)`, `formulas`, `tags`, `rarities`, `shapes`, `slots` | build presets, 14 recovery pills, formula constants |

## 2. Player model — `XX.player` (PL)

Fields: `lv, exp, alloc{stat}, stats{stat}, statPts, skillPts, stones, learned{id:rank}, equipped{melee,ranged,passive,buff},
hp, hpMax, mp, mpMax, shield, shieldMax, statuses[], buffs[], dead, invuln, stealth, cc` and `d` (derived:
`physAtk, spellAtk, hpMax, mpMax, pdef, mdef, hpRegen, mpRegen, crit, critDmg, cdr, cast, atkSpd, movePct, dodge, pen, kb,
tenacity, statusPot, rangedRange, buffDur, statusRes, exp, dr, lifesteal, moveSpeed, resName`).
The single resource bar is `mp`; its display name is `PL.d.resName` (內力 / 真元 / … by realm).
New character: Lv 1, all stats 10, starter loadout `XX.combat.tune.starter` (jw_m_01 / jw_r_01 / jw_p_01 / jw_b_01).
Saved through `XX.save` key `'player'` (autosave every 15 s and on level-up / learn / equip / death).

## 3. `XX.combat` API

Progression
- `gainExp(n[, src])` (→ `XX.realm.gain(n, src || 'kill')` once 62-realm is ready); `expToNext()` (no argument: the primary realm track's 修為 need; with a level argument: the legacy table); `fxLevelUp(big)`; `addStones(n)` → total; `usePill(id)` → bool
- `canLearn(id)` → `{ok, reason}` (realm gate: `sk.req` via `XX.realm.meets`, reason 「境界未至：需後天境 18 級」); `learn(id)`; `canRankUp(id)` → `{ok, reason}`; `rankUp(id)` (ranks 1-5); `rankOf(id)`
- `equip(slot, id|null)`; `allocateStat(stat, n=1)`; `respec('stats'|'skills'|'all')`
- `skillInfo(id[, rank])` → `{id,skill,rank,learned,equipped,ascended,title,cd,cost,castTime,range,resName,canLearn,canRankUp,mult,hits,chance,perHit,effect}` (for menus)
- `synergies()` → all 32 `{id,name,category,condition,effect,active}`
- `recalc()`, `derived()`, `mods()`, `save()`, `load()`

Casting
- `cast(slot, ev?)` → bool (`slot` = `'melee'|'ranged'|'buff'`; also bound to those keys via `XX.bind`). Honours cd,
  cost, cast time, recovery, `can_move` (`XX.castLock`), super armor, range, hit_count over time, statuses, aim
  (locked target → pointer event → facing / soft assist). Input pressed during another cast is buffered `tune.bufferT`.
- `castState(slot)` → `{id,skill,rank,ready,cdLeft,cdTotal,cost,enough,casting,active,reason}` (HUD skill bar)
- `basicAttack(ev?)` (3-hit combo, driven by the engine attack + `XX.onPlayerHit`; generates resource)
- `isCasting()`, `casting()`, `cancelCast()`

Enemy-facing
- `damageEnemy(e, amount | {skill, rank?, hitMult?, crit?, critBonus?, kb?}, {element?, crit?, kb?, ox?, oz?, dot?, heavy?, quiet?})` → damage dealt.
  A number is final damage; a spec runs the full pipeline. Sets `e.hp`, `e.hitT/hitEl/hitCrit`, knockback `e.kvx/kvz`,
  calls `e.onHit(dealt, info)`, on death `e.alive=false`, `e.onDeath()`, emits `'enemyKilled'`. **Does not award exp or
  stones** — the enemies module calls `gainExp` / `addStones`.
- `damagePlayer(amount, {element, kb, from, status, raw, dot, noDodge})` → damage taken (0 when dodged / i-frames / dead).
  Applies defence, damage reduction, shield, hurt hooks, knockback, statuses.
- `healPlayer(n)`, `restoreMp(n)`, `addShield(n)`
- `applyStatus(target, id, stacks=1, {dur?, power?, from?})` (target = enemy object or `XX.player`), `removeStatus(t,id)`,
  `dispel(t[, n])`, `hasStatus(t,id)`
- `query.circle(x,z,r[,y])`, `query.cone(x,z,yaw,r,angleDeg[,y])`, `query.line(x0,z0,x1,z1,width[,y])`,
  `query.nearest(x,z,r,excludeSet?,y?)` over `XX.enemies`; `pickTarget(range, halfDeg?, yaw?)`
- `enemyStrike({shape:'circle'|'cone'|'line', x,z,y?, r, yaw, angle, len, w, delay=.8, dmg, element, kb, status, from, quiet})`
  → `{cancel()}`: telegraph + delayed hit test against the player.
- `computeHit(sk, rank, e, opts)`, `preview(id, e, {crit:false})` → `{dmg, base, mult, elem, mit, crit, syn, isCrit, def, pen}`
- `respawn()`, `autoRespawn` (bool; the HUD may set it false and call `respawn()` itself)

Enemy object contract (fields read / written): `x,y,z,r,h,hp,hpMax,alive,lv,element,def,mdef,boss,elite,sa,noKb,shield,
invuln,immune,statuses[]`; written flags the AI must respect: `cc ('stun'|'freeze'|…|null), stunned, frozen, rooted,
silenced, slowMul, atkMul, vuln, defMul, blind`, knockback velocity `kvx,kvz` (integrated by combat), `hitT,hitEl,hitCrit`;
callbacks `onHit(dealt, info)`, `onDeath()`.
[XX route] Non-lethal opponents: `noKill:true` makes a killing blow leave the enemy at 1 hp, `invuln 1.5` (combat does not
count it down — the owner does), set `e.yielded = true` and call `e.onYield({by, skill})` once; no `enemyKilled`.
`C.deathGuard(o, left)` (optional function): when it returns true for a lethal hit, the player is left at ≥ 1 hp, no
`playerDead`; the guard owner runs the knock-back (87-route-life: rival duels and the 比武).

Events (`XX.on`): `levelup(lv)`, `realm(tier, realmName)`, `playerDead`, `respawn`, `playerHit(hpLeft, opts)`,
`dodged(from)`, `enemyHit(e, dealt, crit)`, `enemyKilled(e)`, `skillCast(sk, slot)`, `castFail(slot, why)`,
`skillLearned(id, rank)`, `equipChanged(slot, id)`, `statsChanged`, `buffStart(b)`, `buffEnd(b)`, `shieldBroken`,
`stonesChanged(total, delta)`, `pillUsed(id)`.

Rules: FinalDmg = (Σ stat·weight)·SkillMult·ElementMod·Mitigation·CritMod·SynergyMod, Mitigation = 100/(100+Def·(1−Pen)),
SkillMult(rank) = mult + dmg_per_rank·(rank−1) (+ ascend.mult from the ascend level), per hit; cd·(1−min(.5,cdr));
cast/(1+castSpd). Passives / buffs: hand tables for the early skills plus a "屬性 +N%" description parser as fallback;
synergies: all 32 listed, the simple ones implemented in the `SYN` table.

## 4. `XX.fx` (VFX, drawn in `XX.drawFxLate`, one program, ≤160 primitives)

Every call takes `{element | c1,c2,c3, dur, a, delay, follow:{x,y,z}}` and returns the primitive (`.dead = true` removes it).
- `arc({x,y,z,yaw,r,angle,tilt,dir,thick,sweep,cone})` crescent sword-qi (gradient + noise erosion)
- `circle({x,z,y?,r,sides,petals,glyphs,rot,style})` 陣法 ground circle (rotating glyphs, polygon, lotus); `ring({x,z,r})` shock ring
- `pillar({x,z,r,h,taper,style})` (0 light, 1 aura, 2 burst, 3 flame), `beam({x0,y0,z0,x1,y1,z1,w,style})`, `glow`, `bubble`, `lotus`
- `burst(x,y,z,r,el,size)`, `hitFlash(x,y,z,el,size)`, `bolt(x0,y0,z0,x1,y1,z1,el,size)`, `sparks(x,y,z,el,n,speed)`, `petals(x,y,z,n,r,col)`
- `telegraph({shape:'circle'|'cone'|'line', x,z,y?, r, yaw, angle, len, w, dur, element='danger'})` → `{cancel(), prim}`
- `enemyShot({x,y,z, tx,ty,tz | dx,dy,dz, speed=12, dmg, element, r=.5, homing, range=30, kb, status, from, style})` → projectile (`.dead=true` cancels); hits call `damagePlayer`
- `palette` (element → `{c1,c2,c3,css}`; plus `lilac` signature and `danger`)

Particles go through the engine pool and are scaled by quality (`qName`, `AQ.lvl`).

## 5. Tuning — `XX.combat.tune`

`starter, basic{mult,scaling,range,coneDeg,gain,kb,comboGap}, learnCost, rankCost, enemyDef(lv), dotPower,
playerDotPower(lv), hpManaHpPct, hitStop, hitStopHeavy, respawnDelay, respawnInvuln, autoRespawn, bufferT, shatterKb,
shatterMult, shockSplash, shockSplashR, assistDeg, kbScale, kbDecay, fxScale`.

Debug (not in normal play): `XX.debug.dummies(n, {hp,dist,lv,element,def,mdef,immortal,elite,spread,stagger})`,
`.give(id[,rank])`, `.preset(idOrIndex)`, `.setLevel(lv)`, `.resetCd()`, `.newChar()`, `.combat()`, `.fxCount()`.

## 6. Verified (headless, `tools/shot.mjs` + `XX.debug.step`)

- Lv 1: hp 420, mp 240, spellAtk 28, physAtk 28.6 (26 × passive +10 %).
- jw_m_01 vs def 50: preview 28 = hand value (base 24.95 × 1.45 × mit 0.6745 × synergy 1.14); 3 hits dealt 84; cost 10;
  cd 2.328 = 2.4 × (1 − 3 %); recast refused during cd, ready after. wf_r_02 (ice) vs fire target: element mod 1.25, 59 = hand value.
  Rank 5 + ascend multiplier 2.57 = 1.45 + 0.2·4 + 0.32.
- Statuses: burn 100 power → 66 in 3 s (3 ticks × 22), freeze sets and clears `frozen/cc`, slow 0.8, armor_break ×2 0.76, player poison ticks.
- Level 1 → 8 across the 先天 breakthrough: 7 `levelup` + 1 `realm`, all stats +8, points granted; learn / equip / rank-up; Lv-locked skill refused with a reason.
- Save / load round trip identical; death → `playerDead` → auto `respawn`; dodge i-frames give 0 damage.
- All 280 skills cast once against dummies (ranks 1-5 cycled, passives equipped + basic attack + a hit taken): 0 errors, 0 cast failures, every damaging skill dealt damage.
- Screenshots of 20+ skills mid-effect reviewed; finals in `.shots/final/skill_*.png`.

## 7. Known gaps

- Petal particles use the engine petal sprite and read as small pale quads up close.
- Arc slashes on bright grass are pale for the white-core palettes (physical, metal).
- Only the simple synergies and the early passives have bespoke logic; the rest rely on the description parser (unparsed clauses are display-only).
- Homing shots snap onto the target inside ~2.5 m so fast bolts cannot miss; no obstacle collision for projectiles other than terrain.
- No frame-time measurement on a real GPU (software renderer only); primitive cap 160, ribbon cap 40.
- `XX.ui.floatText` is still a stub, so damage numbers are not visible yet.

## 8. Requests to other modules

- hud: implement `XX.ui.floatText(x,y,z,text,color,size)`; skill bar from `castState(slot)`; resource name from `XX.player.d.resName`; death screen may set `XX.combat.autoRespawn=false` and call `respawn()`.
- enemies: push objects into `XX.enemies` with the contract above, respect `cc/slowMul/atkMul/blind`, do not move while `kvx/kvz` are non-zero, call `gainExp` / `addStones` on `'enemyKilled'`, use `enemyStrike` / `XX.fx.telegraph` / `XX.fx.enemyShot` / `damagePlayer`.
- player: movement speed should read `XX.player.d.moveSpeed` (combat also pushes `XX.move` mods where available).


## Addendum — realms STEP 5 (spec `docs/modules/realms.md` §6, §15 STEP 5)

- Immortal-track players have a third pool **靈力** `PL.sp / spMax / d.spRegen` (from 62 `realmMods`; 0 before 引氣入體).
  T5–T7 attempts empty it (T1–T3 still empty `mp`). Flight drains `sp` (50-player), not `mp`, when `spMax > 0`.
- 靈氣逆衝 (failed T4) sets `PMOD.hpRegen = −50` for 120 s; `it_44` 紫檀線香 clears it.
- Level / realm data: the old `realms` / `realmOf(lv)` tiers are superseded by `DB.realm2` and `XX.realm` (realms.md §2).

## Realms review fixes (2026-12-17) — 意 on weapon arts
- `yiArtSk(sk)`: melee arts with id `jw_*` or tags `weapon` / `sword_intent`. With a full 意 (宗師 + owned 真意 of the equipped type)
  they get `+yi.range` reach (`skillRange`), `+yi.cone` degrees (`arc_cone`), and 0.14 s after firing `yiArt()` repeats the 3rd-swing
  意 release (劍氣 line with pierce / 刀意 armour break / 拳罡 ring + echo strikes). `yi.skill` is ×(1 + .06·band).
- The first 意 release of a fight (10 s gap) floats the 意 name; the 劍氣 beam is drawn twice (wide metal + thin holy core, a 1.5–1.6).
