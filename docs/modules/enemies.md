# enemies — `src/xx/70-enemies.js`

Roster, stats, AI, spawner, boss and enemy rendering. One file, no other file touched.
Depends (defensively) on `XX.combat`, `XX.fx`, `XX.world`, `XX.player`, `XX.DB`, `XX.ui`; every call into them is guarded.

## Roster

| key | name | zone(s) | lv band (from zone) | role | attacks (all telegraphed) |
|---|---|---|---|---|---|
| `zhuling` | 竹靈 | bamboo | 1–6 | ranged kiter | leafDart, leafFan (lv3+), whip |
| `qinghu` | 青狐 | bamboo, lake | 1–6 | fast melee | bite, pounce (dash) |
| `shichan` | 石蟾 | bamboo, lake | 1–6 | tanky hopper | leapSlam, tongue (line), mudSpit (slow) |
| `chilang` | 赤楓狼 | maple, north | 4–15 | pack of 3, assist | bite, pounce (bleed), howl (pack atk buff) |
| `fengyao` | 楓葉妖 | maple, north | 4–15 | hovering caster (translucent) | emberBolt (burn), flameRing, leafStorm (lv7+) |
| `hanjiao` | 寒潭蛟 | coldPool | 7–15 | heavy, swims | iceBreath (cone, frostbite), tailSweep, bite, waterBolt |
| `bingpo` | 冰魄 | coldPool, north, swordRoad | 7–21 | hovering caster (translucent) | frostOrb (homing), iceNova, shardLine (lv12+) |
| `jiankui` | 劍傀 | swordRoad, swordTomb | 8–20 | duelist | slash, dashStrike (sword_wound), cross (lv16+) |
| `shikui` | 守墓石傀 | swordTomb (max 2) | 12–20 | ELITE, super armour 2 | groundSlam (stun), punch, rockThrow, quake |
| `canjian` | 殘劍靈尊 (劍冢之主) | swordTomb arena | zone max (20) | BOSS, 3 phases | sweep, dashLine (chains in ph2/3), swordRain, thrust, summon (ph2+), wanjian (ph3) |

Zone caps (`XX.enemySys.zonePop`): bamboo 9, lake 4, maple 9, north 6, coldPool 7, swordRoad 6, swordTomb 6 + boss. Safe zones never spawn (`XX.world.isSafe`); every spawner roll has a small chance to produce an elite variant (hp x4, atk x1.3, gold glow).

## Public API (exact)

```
XX.enemySys = {
  tune,                       // tuning table, see below (live-editable)
  types, zonePop,             // roster definitions, zone populations
  spawn(type, x, z, {lv=1, elite, passive, yaw, zone, scale, summon, owner}) -> enemy | null
  remove(e)                   // silent despawn, no reward, no events
  clear()                     // removes all enemies of this module and resets zone bookkeeping
  stats(type, lv, elite) -> {lv, hp, atk, def, mdef, exp, stones}
  refPlayer(lv) -> {hp, def}  // reference player used by the curve
  list  (getter)              // live enemies (same array every call; do not mutate)
  count (getter), boss (getter: live boss or null), inCombat (getter: number of aggro'd enemies)
  aggro(e)                    // force aggro
  headPos(e, out?) -> [x,y,z] // top-of-head anchor for health bars
  render                      // renderer state {ok, inst, drawn, ...} (read-only)
  benchBuild(n) -> {ms, inst, drawn, shadows}
}
XX.debug.spawn(type, n=1, {lv, elite, dist=6, passive, spread, yaw, arenaR}) -> enemy[]   // in front of the player
XX.debug.clearEnemies()
XX.debug.spawner(on) -> bool          // ambient spawner on/off
XX.debug.enemies() -> [{id,type,name,lv,hp,hpMax,state,aggro,x,z,zone,dist,elite,phase}]
XX.debug.enemyTable() -> stat table per level (ref player, mob, base)
```

Enemy object fields other modules may read: `id, type, name, title, lv, elite, boss, element, x, y, z, yaw, r, h, air, hp, hpMax, atk, def, mdef, alive, state ('idle'|'wander'|'chase'|'windup'|'strike'|'recover'|'phase'|'return'|'dead'), aggro, phase (boss 1..3), zone, homeX, homeZ, dist (to player), statuses (owned by combat)`.
The combat contract is honoured: `e.def` is a number, `cc/frozen/rooted/silenced/slowMul/atkMul/blind/kvx/kvz` set by combat are respected, `e.onHit(dealt, info)` and `e.onDeath(o)` are implemented here. Enemies are pushed into `XX.enemies` and exposed through an `XX.targets` provider.

Events emitted: `enemySpawn(e)`, `enemyAggro(e)`, `bossStart(e)`, `bossPhase(e, phase)`, `bossEnd(e, killed:boolean)`.
Events consumed: `respawn`, `playerDead` (all aggro'd enemies leash home and heal).
Registered: tick `enemiesTick`, draw `enemiesDraw`, drawFxLate `enemiesGhosts`, onReady `enemiesInit`.

Rewards on death (granted here, combat does not): `XX.combat.gainExp(exp x level-difference factor)`, `XX.combat.addStones(n)`, float texts `修為 +n` / `靈石 +n`. Boss: exp x40, banner, summons removed.

## AI summary

Idle/wander around home -> aggro on proximity (per-type radius), on being hit, or pack assist within `assistR` -> chase (melee) or keep-distance band (casters) -> wind-up with ground telegraph via `XX.fx.telegraph` (cone / circle / line shapes match the hit shape) -> strike through `XX.combat.enemyStrike`/`damagePlayer` -> recover. Leash: > `leash` m from home or > `giveUp` m from the player -> return, healing `resetHeal`/s to full. Stun/freeze cancel wind-ups; silence blocks `cast` attacks; root stops movement; a single hit >= `staggerPct` of hpMax interrupts a normal mob's wind-up (elite/boss have super armour). LOD: AI runs every 3rd frame beyond `lodMid`, every 8th beyond `lodFar`; nothing is simulated beyond `activeRange` except despawn checks.

Boss: waits in front of the altar on the approach-road side, engages inside the arena, clamps to the arena radius, phase changes at 66 % and 33 % (1.6 s invulnerable roar, banners 劍意甦醒 / 萬劍歸宗, faster cooldowns, dash chains, summons up to 3 劍傀), resets to phase 1 / full hp when the player leaves or dies, respawns after `respawnBoss` s.

## Tuning (`XX.enemySys.tune`)

| knob | value | meaning |
|---|---|---|
| `maxActive` | 40 | global live cap |
| `activeRange` / `despawnDist` / `minSpawnDist` | 80 / 150 / 26 m | spawn only in zones near the player, never closer than 26 m |
| `respawn`, `respawnElite`, `respawnBoss` | 32 / 90 / 240 s | per-kill respawn timers (x0.8..1.2) |
| `spawnEvery`, `eliteChance` | 1.6 s, 0.06 | top-up interval, random elite variant chance |
| `hpA, hpB, hpC` | 190, 27, 1.6 | base hp = A + B·lv + C·lv² (x type `hp`) |
| `hitPct` | 0.065 | base hit = 6.5 % of the reference player's hp at that level (before attack `mult`, after defence) |
| `eliteHp`, `eliteAtk`, `eliteScale` | 4, 1.3, 1.25 | elite multipliers |
| `expDiv(lv)` | 6 + 1.6·lv | kills per level; exp = expToNext(lv) / expDiv |
| `expElite`, `expBoss`, `stonesElite`, `stonesBoss` | 4, 40, 5, 60 | reward multipliers |
| `leash`, `giveUp`, `resetHeal` | 30 m, 34 m, 0.35/s | reset behaviour |
| `assistR` | 11 m | pack assist radius |
| `lodMid`, `lodFar`, `drawDist` | 32, 64, 120 m | AI / draw LOD |
| `dieT`, `spawnT` | 1.35 s, 0.7 s | dissolve durations |
| `staggerPct` | 0.10 | interrupt threshold |
| `spawner` | true | ambient spawner switch |

Measured with the final values (60 %-strength build, 赤楓狼 as reference mob):

| lv | player hp | mob hp | mob atk | actions to kill | one hit, % of player hp | exp / expToNext |
|---|---|---|---|---|---|---|
| 1 | 468 | 219 | 34 | 3.6 | 5.9 | 16 / 120 |
| 5 | 922 | 365 | 61 | 3.7 | 5.0 | 128 / 1792 |
| 10 | 2224 | 620 | 171 | 3.4 | 4.9 | 261 / 5744 |
| 15 | 4273 | 955 | 408 | 3.6 | 4.9 | 378 / 11350 |
| 20 | 6573 | 1370 | 722 | 3.9 | 4.8 | 484 / 18404 |

Boss at lv 20: hp 35 620, atk 722. A player standing still (hp 7992) takes about 13 700 damage per minute.

## Rendering

Procedural models from 7 instanced primitives (sphere, box, cone, cylinder, blade, crystal, drop), one instanced draw per primitive: toon ramp + rim, inverted-hull outline, scene fog, hit flash, elite/boss emissive glow, spawn/death dissolve with motes, blob shadows. Hovering spirits and the boss are drawn translucent in `drawFxLate` with a scene-depth test. 40 enemies = about 1400 instances; instance build costs 0.64 ms (software renderer host).

## Verified

- Build + load + per-frame: no errors in any run (`XX.debug.errors()` empty).
- Screenshot of every type, reviewed against the references (toon look, outlines, shadows, lock-on plate reading name/level/hp).
- Player dies to enemies: two lv1 青狐 kill an idle lv1 player in 18.5 s; they then return home and heal to full; respawn lands in a safe zone.
- Player kills enemy: `enemyKilled` fires, exp and stones awarded, body dissolves and is removed, respawn timer queued.
- Boss: spawner places it, phases fire at 65 % / 33 %, all six attacks used, at most 3 summons, death -> `bossEnd(true)` and summons removed; leaving the arena resets it (phase 1, 100 % hp, 0 summons).
- CC: freeze and root stop movement, knockback displaces.
- Spawner: every hostile zone populates within its level band, 0 enemies in safe zones, nothing spawned closer than 19 m to the player in the samples.
- Performance: 40 aggro'd enemies add about 0.27 ms per logic step (0.415 vs 0.145 ms); render build 0.64 ms.

## Known gaps

- No real-GPU frame-rate measurement (test host is a ~1 fps software renderer); only CPU costs were measured.
- Hovering enemies and the boss use terrain height only; the boss can clip the altar dais / stone sword at the arena centre.
- Enemy projectiles, dashes and leaps ignore obstacles (no line-of-sight test).
- No health bars or status icons are drawn by this module (HUD's job). `XX.ui.floatText` is still a stub, so reward texts are not visible yet.
- 守墓石傀's lobbed rock is a visual particle only; the damage comes from the telegraphed circle.
- Enemies are drawn in the water reflection pass only when one is near water.
- `enemies_coldpool_serpent_breath.png` shows the breath cone but the 寒潭蛟 itself is small/occluded on the stairs; the pounce telegraph was never caught in a pack screenshot (cone/line/circle telegraphs were confirmed in other shots).
- Elite chance, zone mixes and the boss damage budget were tuned by simulation, not by play-testing.

## Requests to other modules

- hud: health bars from `XX.enemies` (`XX.enemySys.headPos(e)`, `hp, hpMax, name, lv, elite, boss, statuses`); boss bar driven by `bossStart` / `bossPhase` / `bossEnd`; implement `XX.ui.floatText` and `XX.ui.banner`.
- arch: expose a ground/height function for the altar dais (or mark the centre obstacle) so the boss can avoid it.
- combat: nothing blocking. A line-of-sight helper for projectiles would be welcome.

## [XX route] 青冥林 (lane L) — see docs/modules/route.md §8 / §13.5
- Types `huilang` 灰狼 (pack 3, bleed pounce, howl), `yezhu` 山豬 (charge line 9 m), `mozhu` 墨蛛 (web root, poison, keep
  range), `gumu` 古木精 (sa 1, vines ×3, regen in sunlit clearings), boss `shanjun` 白額山君 (den, phases [.5], pack summon
  of 2 灰狼, respawn 300 s). New shape `vines`. Models greywolf / boar / spider / treant / tiger / human.
- Per-zone bosses: `BOSSES[zoneId]` (`XX.enemySys.bosses`), `zonePop.boss / bossAt:'centre' / bossRespawn`.
- Forest tuning `pop.tune` (leash 26, giveUp 30, respawn 45, minSpawnDist 22); night (tod < 5.5 or > 19.5): +1 lv,
  aggro × 1.3, elite .1, `{night:true}` mix entries; aggro cap 8 (`tune.aggroCap`); spawns never on the stair face.
- External figures: `XX.enemySys.figures` (array) + `XX.enemySys.figure(o)` — any object `{T:{model}, x,y,z,yaw, look,
  pose, state, cur, stT…}` pushed there is drawn with the enemy primitives (rivals, plaza people). `look` tokens parsed by
  `parseLook` (man/woman/boy, big/stocky/old, colours, headwear, weapon); `pose` guard/bow/kneel/sit/cheer; `glow`.
- `T.inArena` (白額山君): proximity aggro only once the player is inside `arenaR − 1.5` of the arena centre (the den is
  seen and its zone banner shown before the boss engages). Damage still engages it from anywhere.

## Addendum — realms STEP 2 (spec `docs/modules/realms.md` §3.1, §3.6, §15 STEP 2)

- **`yetu` 野兔**: `mundane`, `passive`, fixed 60 hp, `far: 45` (draw distance), model `hare`.
  - Lives only in the `kind:'meadow'` zones `meadowE` / `meadowW` (`ZPOP` caps 7 / 5, respawn 40 s).
  - `canStand` needs the meadow circle + 1.5 m and ground ≥ 0.8 (the east meadow ends at a ravine).
  - `thinkHare`: zig-zag 6–9 m hops away from the player while it is < 5 m or after a hit; calm again after 2 s beyond 7 m.
  - Death pays 修為 `XX.realm.hareXp()` (src `'hare'`), with no 靈石 or exp.
- **`e.yao`**: true for every 70 monster except mundane animals. 60 makes a 凡人's hits on a `yao` deal 0.
- **`zonePop[id].suppress()`**: when it returns true, the spawner skips that zone (85 sets `forestEdge` for RC-4).
- **Models** `gwood` / `gbamboo` / `gherb`: the gathering nodes (external figures, `far: 45`).
- **`T.far`**: a per-type draw distance. Entities with `far` do not switch the reflection pass on.

> **realms STEP 4**: enemy level is the float hidden power `p` (zone `lv` ranges are P ranges); stats/exp come from `statsOf(type, p, elite)` with `exp = 10·p^1.5 × (boss 12 | elite 2.5)`; `e.rl` holds the realm label shown on nameplates. See `docs/modules/realms.md` §7 and the STEP 4 deviations.


> **realms STEP 5**: no new enemies. Zone labels in README / maps follow realms.md §7.1 (e.g. 寒潭 「先天 13 → 宗師 14」);
> 殘劍靈尊 is P 20 (宗師 39). Kill 修為 is split by the player's 修行方向 and overflows to the other track when one is 圓滿.

## Realms review fixes (2026-12-17)
- 白額山君 `expMul .78` (≈ 2.5 後天 levels at 後天 20 instead of 3.2).
- 野兔 修為 comes from `XX.realm.hareXp()` (4 + ⌊lv/2⌋ × meadow fatigue 16/H above H = 16; H decays with τ = 300 s of play).
