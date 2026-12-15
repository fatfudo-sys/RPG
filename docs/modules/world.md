# world — 雲夢仙山 (terrain, water, vegetation, world data)

Files: `src/xx/05-world-early.js` (early: height function, world data, flags), `src/xx/30-world.js` (late: paving
field, vegetation masks, scatter, extra waterfalls, cloud-sea rescue, helpers), plus terrain/water/vegetation edits
in `src/engine.html` (every one marked `[XX world]`, all gated on game mode; `#dev` still shows the demo island).

Coordinates: metres, world is +-512, `+z` = north on the map (the main stairway climbs towards +z), y up.
Engine water plane is y = 0. Cloud sea is y = -12, abyss floor y = -64.

## Layout

| place | centre (x,z) | ground y | notes |
|---|---|---|---|
| 宗門廣場 main terrace | 0, 0 | 40 | flat r 46, paved r 31, spawn, safe zone r 52 |
| 山門 gate plaza | 0, -174 | 6 | flat r 23, paved r 16 |
| 半山 landing | 4, -101 | 24 | between the two stair flights |
| 碧玉湖 jade lake | -128, 8 | 0 (water) | r 38, fed by 雲夢飛瀑 (66 m) from the west peak |
| 主峰 back peak | -232, 6 | up to ~118 | 摘星樓 site on top (unreachable on foot, flight/landmark) |
| 斷雲 chasm | x ~ 70, z -60..60 | floor -56 | 34 m gap between terrace and 聽濤峰; needs 渡雲橋 |
| 竹溪 creek | lake -> (-200,-154) | 0 (water) | runs south-west through the bamboo grove, spills into the clouds |
| 寒潭 cold pool | -108, 176 | 0 (water) | r 25, own 44 m fall |
| 劍冢 arena | 150, 182 | 70 | flat r 24 paved circle (boss), ring of standing stones at r ~30 |
| karst spires | everywhere outside | up to ~190 | 46 generated outer + hand-placed inner, unreachable |

## Public API (`XX.world`, alias `W`)

Available at early-module time (before the engine builds), so every later module can read it at load:

- `W.name` '雲夢仙山'
- `W.spawn` `{x:-37, z:-3, y:40, yaw:-1.42, pitch:-.12, dist:7}` — terrace west rim facing the waterfall. `y` is filled at onReady.
- `W.safeZone` `{x:0, z:0, r:52}`; `W.isSafe(x,z) -> bool` (true in any zone with `safe:true`: sect, gate, stairs rect, 聽濤峰).
- `W.cloudSea` `{y:-12, floor:-64, thickness:14, color:[.93,.95,.98]}` — atmosphere renders the cloud layer here.
- `W.sites[]` `{id, kind, name, x, z, y, gy, yaw, scale, pad, ...}` — `y` = intended base/deck height, `gy` = real terrain
  height at (x,z) (filled at onReady; for bridges it is the chasm/creek floor, use `y`/`a`/`b`). Kinds:
  `gate | hall | pagoda | pavilion | bridge | tower | altar | stairs | lanternPath`.
  - bridge: `len, w, arch, a:[x,y,z], b:[x,y,z]` (abutment points on solid ground)
  - stairs: `path` (path id), `w`, `pts:[[x,y,z],...]`
  - lanternPath: `path, pts, w, offset, spacing, both`
  - pagoda: `floors`; altar: `arena` or `minor`
- `W.zones[]` `{id, name, kind:'safe'|'wild'|'scenic'|'boss', x, z, r, lv:[min,max], safe?, element?, prio?, arena?}`
  (the `stairs` zone is a rect `{x0,z0,x1,z1}` instead of x/z/r).
- `W.stairs[]` `{id, name, w, pts:[[x,y,z],...]}` (8 flights) and `W.paths[]` `{id, w, stairs?, pts}` (all 16 routes).
- `W.pads[]` flat pads `{id,x,z,r,y,...}`; `W.padAt(x,z,margin) -> pad|null`.
- `W.pathDist(x,z) -> metres to nearest path centreline`; `W.chasmDist(x,z)`; `W.inIsland(x,z)`; `W.isWater(x,z)`.
- `W.water` (capsules that allow the y=0 water plane), `W.lake {x,z,r}`, `W.pool`, `W.creek`, `W.chasm`, `W.spires[]`, `W.peak`.
- `W.waterfalls[]` `{id, name, x, z, top, base, yaw, width, v0, ok, ix, iz, engine?}` — `main` 雲夢飛瀑 (engine WF),
  `cold` 寒潭瀑, `creek` 竹溪落雲, `chasm` 斷雲瀑. `W.fallImpact(id) -> {x,y,z}|null` (for audio / mist).
- `W.pois[]` `{id,name,x,z,y}`: vista 觀瀑台, lotus 蓮灣, spirePair 雙筍峰, cliffEdge 登仙台, summit 主峰之巔.
- `W.heightFn(x,z)` — the analytic height (same as `window.XX_heightFn`); use engine `hAt` at runtime.
- `W.town` — 煙雨鎮 static layout (lots, canals, basins, bridges, streets, sites, NPCs, props, willows, boats, helpers
  `isTown / canalDist / lotAt / lotDist / reserved`). Full contract: `docs/modules/town.md` (§1.5 and "Lane A report").
  The town adds 4 blobs, 4 anchors (faded out north of z −150), pads `townSquare dojoYard hallYard ferryQuay`, 13 `town:true`
  paths (下山道 stairs, 鎮西道, 6 streets, 4 canal quays, 南湖岸), 13 `WATER` capsules with `g:1` (GLSL bbox early-out),
  zone `town` (safe, r 92) and POI `townView` 望鎮台. `W.isSafe` is also true anywhere on the shelf (`W.town.isTown`).
- Pre-town decisions: `W._int.PRE` (`hAt / blobSD / waterDist / padAt / pathDist / inWin`) and `window.XX_hPre(x,z)` give the
  terrain as it was before the town inside the window x −118…112, z −398…−158 (lazily evaluated 2 m nodes). Tree / rock /
  cliff-boulder decisions there are made on it, so every RNG sequence — and every tree and rock outside the town — is
  byte-identical to before; results that no longer fit are dropped (`XX_rockKeep` for the engine boulders), new land gets
  its own seeded pass (`W.newLand {trees, rocks, ghosts}`).

Added at onReady (late module):

- `W.isWalkable(x,z,maxSlope=.6) -> bool`; `W.isOpen(x,z,margin=2) -> bool` (walkable, not on pad/path, away from chasm).
- `W.randomPoint(zoneOrId, rnd=Math.random, tries=40) -> {x,y,z}|null` — open ground inside a zone (for spawners).
- `W.lastSafe {x,z}` — last solid position of the player (used by the rescue).
- `W.tune` knobs: `trees 1`, `rocks 1` (density multipliers, read at build), `autumn .26`, `fallMist 1`, `grassH .52`
  (copied to `S.gH`), `rockCool .36` (copied to `S.rkCool`, limestone cool tint), `rescueDepth 5` (m below the cloud top
  before rescue), `paveTerrace 31`, `paveGate 16`, `pavePagoda 11`.

Events: `XX.emit('worldReady', W)` once after the engine world is built; `XX.emit('cloudRescue', {x,z})` when the player
fell into the cloud sea and was teleported back (toast '墜入雲海……一縷靈光將你送回崖上'; no damage applied — combat may add it).

`XX.worldData = {MESAS:[], SITES:[2 lily coves], WF, WATER, CLOUD_Y, FLOOR}`; flags set: `noRiver, noSea, noRaft`.

## Sites

| id | kind | name | x | z | y |
|---|---|---|---|---|---|
| gate | gate | 雲夢山門 | 0 | -154 | 6 |
| hall | hall | 雲夢大殿 | 0 | 25 | 40 |
| pagodaE | pagoda | 聽濤塔 | 112 | 14 | 46 |
| pagodaW | pagoda | 藏經塔 | -70 | 87 | 52 |
| pavLake | pavilion | 觀瀑亭 | -85 | -14 | 3 |
| pavStair | pavilion | 半山亭 | 11 | -101 | 24 |
| pavMaple | pavilion | 落霞亭 | 177 | -71 | 24 |
| bridgeYun | bridge | 渡雲橋 (len 34, deck y 40) | 70 | 6 | 40 |
| bridgeXi | bridge | 竹溪橋 (over the creek) | -151 | -102 | ~2 |
| tower | tower | 摘星樓 | -224 | -24 | 118 |
| altar | altar | 劍冢祭壇 (arena centre) | 150 | 182 | 70 |
| shrine | altar (minor) | 溪畔石龕 | -181 | -86 | 5 |
| stairsMainLo / stairsMainUp | stairs | 登仙階 (w 10) | 0 | -152..-46 | 6 -> 24 -> 40 |
| stairsLake | stairs | 觀瀑階 (w 5) | -36..-98 | -28..-30 | 40 -> 2.6 |
| mapleClimb | stairs | 楓嶺階 | 165..118 | -86..4 | 18 -> 46 |
| bridgeAppE | stairs | 橋東階 | 87..100 | 6..10 | 40 -> 46 |
| swordRoad | stairs | 劍冢道 | 112..144 | 28..159 | 46 -> 70 |
| pagodaWRoad | stairs | 藏經階 | -37..-60 | 97..89 | 38 -> 52 |
| coldStairs | stairs | 寒潭階 | -33..-70 | 104..160 | 38 -> 2.6 |
| lanMainLo, lanMainUp, lanGate, lanLake, lanSword | lanternPath | 燈列 | along the path | | |

Flat (non-stair) paths: gateRoad, lakeShore, bambooRoad, bambooLake, shrineRoad, mapleRoad, bridgeAppW, northRoad.

## Zones

| id | name | kind | x | z | r | lv |
|---|---|---|---|---|---|---|
| sect | 雲夢宗 | safe | 0 | 0 | 52 | - |
| gate | 山門 | safe | 0 | -174 | 26 | - |
| stairs | 登仙階 | safe (rect) | | | | - |
| pagodaE | 聽濤峰 | scenic, safe | 112 | 14 | 24 | - |
| bamboo | 靈竹林 | wild | -122 | -128 | 68 | 1-5 |
| lake | 碧玉湖 | scenic | -116 | 4 | 56 | 3-6 |
| maple | 落霞楓谷 | wild | 146 | -112 | 74 | 5-10 |
| north | 後山 | wild | -6 | 150 | 60 | 8-12 |
| coldPool | 寒潭 | wild | -84 | 166 | 48 | 10-15 |
| swordRoad | 劍冢古道 | wild | 122 | 96 | 46 | 12-16 |
| swordTomb | 劍冢 | boss (`arena {x:150,z:182,r:24,y:70}`) | 150 | 182 | 44 | 15-20 |

## Engine hooks added (engine.html, `[XX world]`)

- 13 `window.XX_roadField(RF, RN, RHW)` — fill the road distance field (game: unsigned metres to paved surface).
- 14 `window.XX_mask({data,N,CELL,HALF,H,gn,fn})` — write grass/flower/dry mask after the engine's own.
- 15 `window.XX_rockOk(x,z,r) -> bool` — veto engine cliff-rock placement (sites, paths, arena kept clear).
- `XW` gate (= `XX.worldData` when it has `WATER`): water plane discarded and `waterH` returns -1000 outside the WATER
  capsules; river flow / sea / shore profile / sand / road profile / river weeds / raft all off in game.
- terrainFS: flagstone paving on paths and pads, tread/riser banding on stair paths, limestone cliffs (strata, streaks,
  moss, hanging green), jade grass palette (COMMON `grassBase`), mossy dark lake shore, fade to mist colour below the cloud top.
- Trees: `TREE_CAP` 1400, 3-level card LOD in game; tint via integer part of `tree.seed` (0 jade, 1 gold, 2 maple red,
  3 blossom pink, 4 bamboo — slender/tall in the VS); flowers white/pink/lilac.
- Extra falls drawn in `XX.drawFx` with program `xwFall` (reuses the engine waterfall FS).

## Verified

- Offline bake: all 16 paths max slope <= 0.61 (limit 1.6), deviation from design height <= 0.9 m; every site at its height.
- In-engine walk test (real player controller, both directions) over all 16 paths: passed.
- `waterH` ~0 in lake/creek/pool, -1000 on terrace and abyss; swimming works in the lake; falling into the cloud sea
  teleports back to `lastSafe`. `W.randomPoint` succeeded 50/50 in every wild zone.
- Full build with all current modules: `[shot] OK — no errors`, loop alive; 871 trees, 175 rocks, 260 cliff rocks;
  85-224 draw calls per view at quality 'med' (462 looking along the chasm). `#dev`: demo island intact, no errors.
- Screenshots: `.shots/final/world_spawn_vista.png`, `world_stairs_from_gate.png`, `world_waterfall_lake.png`,
  `world_boss_arena.png`, `world_aerial.png`, `world_overview_top.png`.

## Known gaps

- No structures: the 渡雲橋 gap (34 m) is impassable until arch builds the bridge with a ground function; 聽濤峰 is
  still reachable the long way (mapleRoad -> mapleClimb). 竹溪橋 crosses a shallow creek that can be waded.
- Stairs are smooth ramps with shader banding, not stepped geometry.
- The cloud sea itself is not rendered here (only a mist fade on terrain below y -12); below the island the sky shows.
- The lake is 40 m below the terrace rim and not visible from spawn (the fall, the peak and the spires are).
- The hanging valley above the great fall and the lips of the three extra falls have no visible source stream.
- Spawn-vista foreground is tall meadow grass; the paved plaza begins ~6 m behind the spawn point.
- Frame rate on a real GPU was not measured (software renderer only, ~1 fps); tree cards peak ~156 k instances' worth of
  quads — if needed lower `W.tune.trees` or quality.
- Demo wildlife (rabbits) untouched.

## Requests to other modules

- arch: build at `W.sites` (use `site.y` for bridges and `a`/`b` abutments; `gy` elsewhere); bridges need walkable
  ground functions; steps on `W.stairs`; lanterns on `lanternPath` sites. The hall site (0,25) faces -z (towards the stairs).
- atmosphere: cloud layer at `W.cloudSea.y` (thickness 14) covering the whole +-512 plane and beyond; sky colour below
  the horizon; you may retune `S.gH`, `S.rkCool` and the `grassBase` palette in COMMON.
- enemies/quests: use `W.zones` (`lv`), `W.randomPoint(zoneId)`, `W.isSafe`, boss arena = zone `swordTomb.arena`.
- combat: hook `cloudRescue` for a fall penalty if wanted.
