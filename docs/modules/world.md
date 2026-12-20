# world — 雲夢仙山 (terrain, water, vegetation, world data)

Files: `src/xx/05-world-early.js` (early: height function, world data, flags), `src/xx/30-world.js` (late: paving
field, vegetation masks, scatter, extra waterfalls, cloud-sea rescue, helpers), plus terrain/water/vegetation edits
in `src/engine.html` (every one marked `[XX world]`, all gated on game mode; `#dev` still shows the demo island).

Coordinates: metres, world is +-512, `+z` = north on the map (the main stairway climbs towards +z), y up.
Engine water plane is y = 0. Cloud sea is y = -12, abyss floor y = -64.

## Layout

[XX route] the sect massif is lifted by `LIFT = 110` m (one mask `M`, `docs/modules/route.md` §2); the town, the bamboo / creek
lowland, the lake basin and the cold pool stay low. All old data stays in old coordinates inside `height()`; every exported
y of lifted data is old y + 110.

| place | centre (x,z) | ground y | notes |
|---|---|---|---|
| 宗門廣場 main terrace | 0, 0 | 150 | flat r 46, paved r 31, spawn, safe zone r 52; 選拔 ground |
| 雲夢山門 | 0, -51 | 150 | on the terrace's south rim in a rock notch (天門): bastions \|x\| 10.6…23 at y ≥ 163; forecourt (0,-56) r 10 |
| 千級天梯 stair face | box x -62…64, z -200…-52 | 8 → 150 | 1000 steps, 5 switchback legs on rock ledges (table in route.md §2.12) |
| 問道坪 camp | -70, -158 | 8 | stair foot (-42,-166) r 7; 雲裳 waits here (-66,-156) |
| 雲隙 rift | z ≈ -186 (x -140…150) | abyss | cuts the town off from the massif; 望鎮台 balcony over it |
| 青冥林 forest | west lobe (-150…-300, -150…-350) | 2 … 14 | dense dark forest, 西林道 trail, 墨潭 pond (-196,-305), 虎嘯岩 den (-284,-246) y 14 |
| 鷹嘴脊 isthmus | -258, -176 | 8 | the only land link forest ↔ creek / bamboo lowland |
| 碧玉湖 jade lake | -128, 8 | 0 (water) | r 38, fed by 雲夢飛瀑 (now 176 m) from the lifted west peak |
| 主峰 back peak | -232, 6 | up to ~228 | 摘星樓 site on top (flight only) |
| 斷雲 chasm | x ~ 70, z -60..60 | abyss | 34 m gap between terrace and 聽濤峰 (deck y 150); 渡雲橋 |
| 竹溪 creek | lake -> (-205,-178) | 0 (water) | spills into the SW cloud inlet |
| 寒潭 cold pool | -108, 176 | 0 (water) | r 25, in a ~150 m pit (flight only after joining); fall top 142 (resolved) |
| 劍冢 arena | 150, 182 | 180 | flat r 24 paved circle (boss) |
| 落霞楓谷 maple valley | 146, -112 | 122-134 | lifted; reached from 聽濤峰 by 楓嶺階 |
| karst spires | everywhere outside | up to ~250 | inner ones lifted with the massif, outer ones with top > 110 outside the town's sky +55 |

## Public API (`XX.world`, alias `W`)

Available at early-module time (before the engine builds), so every later module can read it at load:

- `W.name` '雲夢仙山'
- `W.spawn` `{x:-37, z:-3, y:150, yaw:-1.42, pitch:-.12, dist:7}` — terrace west rim facing the waterfall. `y` is filled at onReady.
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
- `W.pois[]` `{id,name,x,z,y}`: vista 觀瀑台, lotus 蓮灣, spirePair 雙筍峰, summit 主峰之巔, townView 望鎮台, [XX route] camp 問道坪, huiwang 回望台, yunzhong 雲中台, banshan 半山亭, tianmen 天門, guzhang 古樟, huxiao 虎嘯岩, motan 墨潭, yingzui 鷹嘴脊 (cliffEdge removed).
- `W.heightFn(x,z)` — the analytic height (same as `window.XX_heightFn`); use engine `hAt` at runtime.
- `W.town` — 煙雨鎮 static layout (lots, canals, basins, bridges, streets, sites, NPCs, props, willows, boats, helpers
  `isTown / canalDist / lotAt / lotDist / reserved`). Full contract: `docs/modules/town.md` (§1.5 and "Lane A report").
  The town adds 4 blobs, 4 anchors (faded out north of z −150), pads `townSquare dojoYard hallYard ferryQuay`, 13 `town:true`
  paths (下山道 stairs, 鎮西道, 6 streets, 4 canal quays, 南湖岸), 13 `WATER` capsules with `g:1` (GLSL bbox early-out),
  zone `town` (safe, r 92) and POI `townView` 望鎮台. `W.isSafe` is also true anywhere on the shelf (`W.town.isTown`).
- [XX route] `W.route` (= `XX.route.world`): the route data API — see `docs/modules/route.md` §2.8 / §2.12 (stair table,
  landings, `posAt / stepAt`, `liftAt / unlift`, `forestMask`, `trailDist`, `isRouteLocked`, camp / foot / gate / plaza /
  forest records). `W.pads` now also lists the route pads (round) and the landing / turning pads (`rect:{ux,uz,hl,hw}`);
  `W.padAt` tests both. `W.paths[]` carry `trail` / `tianti` flags and final (lifted) y.
- [XX route] Pre-route decisions: `W._int.PRE` now covers the whole map (pre-town AND pre-route terrain, Float32Array node
  cache); `W._int.PRT` = post-town, pre-route terrain (town window) for the town's own new-land pass. Scatter: decided on the
  old world, kept when `old h + liftAt = new h` and not on a new path / pad / water, placed on the new terrain; route land
  gets its own seeded pass (`W.routeScatter {forest, trees, face, rocks}`); spire-crown pines follow their crowns.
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
| gate | gate | 雲夢山門 (w 16, scale 1.6) | 0 | -51 | 150 |
| hall | hall | 雲夢大殿 | 0 | 25 | 150 |
| pagodaE | pagoda | 聽濤塔 | 112 | 14 | 156 |
| pagodaW | pagoda | 藏經塔 | -70 | 87 | 162 |
| pavLake | pavilion | 觀瀑亭 | -85 | -14 | 3 |
| pavStair | pavilion | 半山亭 (turn 3 of the 千級天梯) | 55 | -104 | 103.7 |
| pavMaple | pavilion | 落霞亭 | 177 | -71 | 134 |
| bridgeYun | bridge | 渡雲橋 (len 34, deck y 150) | 70 | 6 | 150 |
| bridgeXi | bridge | 竹溪橋 (over the creek) | -151 | -102 | ~2 |
| tower | tower | 摘星樓 | -224 | -24 | 228 |
| altar | altar | 劍冢祭壇 (arena centre) | 150 | 182 | 180 |
| shrine | altar (minor) | 溪畔石龕 | -181 | -86 | 5 |
| mapleClimb, bridgeAppE, swordRoad, pagodaWRoad | stairs | (lifted +110) | | | |
| tianti | stairs (`tianti:true`, site only — not in `W.stairs`) | 千級天梯 | -44 | -166 | 8 → 150 |
| lanSword | lanternPath | 劍冢道燈列 | | | |

Removed with the route: 登仙階 (stairsMainLo/Up), 山門道, 觀瀑階, 竹林徑 (old), 寒潭階, the west half of 楓谷徑, pads
`landing` (and `gatePlaza`, kept as a terrain-only carve under the 望鎮台), lantern rows lanMainLo/Up, lanGate, lanLake,
POI cliffEdge. Flat paths: lakeShore, bambooLake, shrineRoad, mapleRoad (rest), bridgeAppW, northRoad + the route trails
(`trail:true`): xilinRoad 西林道 370 m, zhuxiRoad 竹林徑 118 m, pondPath, denPath, cratePath, town zhenxiRoad 鎮西道 (re-routed).

## Zones

| id | name | kind | x | z | r | lv |
|---|---|---|---|---|---|---|
| sect | 雲夢宗 | safe | 0 | 0 | 52 | - |
| town | 煙雨鎮 | town (safe) | -4 | -284 | 92 | - |
| camp | 問道坪 | safe (prio 6) | -66 | -160 | 18 | - |
| tianti | 千級天梯 | trial (rect x -62…54, z -172…-52, `noSpawn`, never safe) | | | | 3-12 |
| forestEdge | 林口 | wild | -112 | -262 | 36 | 1-3 |
| forestW | 青冥林 | wild | -190 | -278 | 62 | 2-5 |
| forestDeep | 古林深處 | wild | -248 | -196 | 48 | 4-7 |
| den | 虎嘯岩 | boss (`arena {x:-284,z:-246,r:13,y:14}`) | -284 | -246 | 30 | 8 |
| shrineWood | 溪西林 | wild | -214 | -118 | 42 | 3-6 |
| bamboo | 靈竹林 | wild | -118 | -122 | 52 | 3-6 |
| pagodaE | 聽濤峰 | scenic, safe | 112 | 14 | 24 | - |
| lake | 碧玉湖 | scenic | -116 | 4 | 56 | 4-7 |
| maple | 落霞楓谷 | wild | 146 | -112 | 74 | 8-11 |
| north | 後山 | wild | -6 | 150 | 60 | 8-12 |
| coldPool | 寒潭 | wild | -84 | 166 | 48 | 10-15 |
| swordRoad | 劍冢古道 | wild | 122 | 96 | 46 | 12-16 |
| swordTomb | 劍冢 | boss (`arena {x:150,z:182,r:24,y:180}`) | 150 | 182 | 44 | 15-20 |

`W.isSafe(x,z)`: `W.unsafe[]` holes `{x,z,r,on()}` first (false), then the town shelf, then false anywhere in the stair face
(outside the sect circle), then the safe zones.

## Engine hooks added (engine.html, `[XX world]`)

- 13 `window.XX_roadField(RF, RN, RHW)` — fill the road distance field (game: unsigned metres to paved surface).
- 14 `window.XX_mask({data,N,CELL,HALF,H,gn,fn})` — write grass/flower/dry mask after the engine's own.
- 15 `window.XX_rockOk(x,z,r) -> bool` — veto engine cliff-rock placement (sites, paths, arena kept clear).
- `XW` gate (= `XX.worldData` when it has `WATER`): water plane discarded and `waterH` returns -1000 outside the WATER
  capsules; river flow / sea / shore profile / sand / road profile / river weeds / raft all off in game.
- terrainFS: flagstone paving on paths and pads, tread/riser banding on stair paths, limestone cliffs (strata, streaks,
  moss, hanging green), jade grass palette (COMMON `grassBase`), mossy dark lake shore, fade to mist colour below the cloud top.
- [XX route] `TREE_CAP` 2600; tint 5 `forestDark` (deep blue-green leaves, darker bark; not slender like tint 4); per-tree lean
  `t.lx / t.lz` (instance iD.zw: trail canopy, hanging pines); `MOVE.flyTop` 380; trails (road field `.g = 1.001`) render
  as packed earth with moss and roots, no stair banding; cliff boulders placed at pre-route decision height + `XX_liftAt`.
- Trees: `TREE_CAP` 1400 (now 2600), 3-level card LOD in game; tint via integer part of `tree.seed` (0 jade, 1 gold, 2 maple red,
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

## Engine update notes (terrain / rock / water / meadow)

- Terrain, rock and arch shaders sample a shared baked **stone field** (`STONE_FS`; `uStone` tier 0/1/2; never baked on low). Weathered paving (`paver`),
  moss/loam/litter on terrain, three-plane `stoneSkin` on cliffs. `#dev` pristine mode compiles none of it.
- Meadow: `uDK` density cull (1.46 med+, 1.12 low), taller plume blades, clump wings (`uClump` 2/3) only on high/ultra near ring.
- Water: SSR (`uSSRSteps`) blended with the planar reflection, secondary swell `uSwell`, foam; CPU `waterH` does not include the swell (~3 cm).

