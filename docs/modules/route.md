# route — 登仙之路: 煙雨鎮 → 青冥林 → 千級天梯 → 山門 → 選拔 (binding spec)

User request (verbatim): 「鎮到宗門之間，需經過一個有很多怪物的大森林。而宗門在山上，過了森林還要經過一條一千級樓梯。
樓梯上有不同想加修練者，越高越強。要打敗樓梯上的競爭者，才會到山門。過了山門，在廣場參加選拔。」

This document is binding for three lanes: **W** (world, runs first and alone), then **B** (build) and **L** (life) in
parallel. Coordinates are metres, `+z` = north, `y` up, engine water plane y 0, cloud sea top y −12 (unchanged).
Planning images: `.shots/route0/map_all.png`, `map_south.png` (current terrain, 50 m grid, red = stairs, yellow = paths,
cyan = safe zones, magenta = wild zones), `plan_overlay.png` (this plan: orange = west lowland polygon `WL`, purple = rift,
red box = stair face, yellow = stair centreline, green = forest main trail, blue = new land blobs, magenta = points),
current-state screenshots `aer_town_to_sect_N.png`, `aer_town_to_bamboo_NW.png`, `gate_from_town_rim_N.png`.
Overlay generator: `/tmp/claude-0/s/328128479500/scratchpad/route/plan_map.mjs` + `plan.json` (node, no deps).

---

## 0. What is wrong today (from the screenshots / map)

- The old 山門 plaza (0,−174) y6 sits on the town's north scarp; the 下山道 (6 m) climbs straight to it, and the old
  登仙階 (y 6 → 24 → 40, 106 m long) is a two-minute walk from the town square. There is no forest in between.
- The whole sect is only 40 m above the town: 1000 real steps (≥ 120 m of rise) do not fit.
- The bamboo grove (Lv1-5) is a side area west of the old gate, reached from the gate plaza.
- The prologue ends by talking to 雲裳 at the old gate (`85-town-life.js` MAIN[8] → `joinSect()`).

## 1. Decisions (summary)

| topic | decision |
|-|-|
| sect height | **(a) uplift**: `SECT_LIFT = 110` m added to the whole sect massif by one smooth mask in `heightFn`; plaza y **150**. Option (b) (lower the forest) is impossible: water is pinned to y 0 and the cloud sea starts at −12. |
| town | **not rebuilt**, no coordinate inside the town shelf changes (`W.town.isTown` region keeps its exact terrain). |
| town ↔ sect cut | a **cloud rift 雲隙** (carved to the abyss, clouds 18 m below the rims) runs from the SW inlet to the SE coast just north of the 望鎮台; the old gate plaza is gone. The 下山道 now ends at the 望鎮台 ledge (a balcony over the rift, facing the stairway). |
| forest | **青冥林**: the existing bamboo / creek lowland (west, kept low, M = 0) + a **new west lobe** of land SW of the town, joined to the lowland only by a narrow **isthmus 鷹嘴脊** at x ≈ −255. The only land route town → stair foot is town west gate → west lobe → isthmus → creek / shrine → bamboo → 問道坪. Main trail ≈ 480 m. |
| stairway | **千級天梯**: exactly 1000 steps, rise 0.142, run ≈ 0.293, 5 switchback legs up the **south face** of the lifted massif, foot (−44,−166) y 8 → 山門 forecourt (0,−56) y 150. Numbered landings every 100 steps (rivals), unnumbered turning pads at the corners. Visible from the whole town across the rift. |
| 山門 | the `gate` site moves to the terrace's south rim (0,−51) y 150, facing south down the stairway; a formation curtain closes it until the last rival yields. |
| 選拔 | on the 宗門廣場 (terrace (0,0) y 150): 測靈根 at a stele → 問心 with the elder → 比武 on a ring vs an outer disciple → ceremony → `joinSect()`. |
| rivals | 15 humanoid candidates on 10 landings (Lv3 → Lv12 named rival 慕容凌霄 before the gate). Gameplay entities owned by L (combat contract, own AI); **rendered by the town folk figure renderer** (instanced rigid parts) extended with combat poses and weapons (lane B). Not Claris (singleton, re-skinning per instance ≈ 20 draws + 60-100 k tris each). |
| flight | `XX.flags.flight = false` for mortals (not joined); unlocked at the ceremony. |
| maple valley | lifted with the massif (y 122-134), reached from 聽濤峰 by the unchanged 楓嶺階: post-join content. The old 楓谷徑 west half and the old 登仙階 / 山門道 / 觀瀑階 / 寒潭階 are removed. |
| cold pool | stays at water level y 0 inside a 150 m deep cirque pit (M hole): **flight-only** after joining (寒潭階 removed, a viewing terrace at its old head). |
| lake | stays low (y 0), becomes the forest's northern side branch; 雲夢飛瀑 grows to ~176 m. |

---

## 2. Geography (lane W)

### 2.1 Height model

`height(x,z)` keeps its current body (all old data in **old coordinates**), then, after step 9 (rim) and **before**
step 10 (spires), applies the route terms in this order:

1. `h += SECT_LIFT · M(x,z)` — the uplift (2.2).
2. new west-lobe / isthmus land is already in the footprint (new BLOBS, 2.5) and is low (M = 0).
3. the stair face field inside the face box `F` (2.4) — absolute final heights.
4. route paths (the 千級天梯, forest trails, camp pad, den pad) — carved in **final** coordinates (a second `RAMPS2`
   list + `PADS2` list, same carve code, run after 1-3).
5. the rift carve (2.3) — last, so nothing fills it.
6. step 10 spires: an inner spire's `top += SECT_LIFT · M(s.x, s.z)`; outer ring spires unchanged except: every outer
   spire with `top > 110` that is visible from the plaza (`|atan2| within ±70° of north/east/west` from (0,0)) gets
   `top += 55` so the skyline above the plaza keeps peaks above eye level (exact list chosen by W from screenshots).

Rules: `heightPre()` (PRE mode, town decisions) **skips all route terms** (it describes the pre-town world). `M` and
every route term must be cheap (bbox early-outs; the bake is 513² evaluations + lazy PRE nodes).
Export `XX.world.route.liftAt(x,z) = SECT_LIFT·M(x,z)` and `unlift(x,z,y) = y − liftAt(x,z)` (used for save migration and
for 30-world scatter rules, 2.7).

### 2.2 Lift mask `M(x,z)` (1 = sect massif, 0 = lowland)

`M = 1` everywhere on the island **except** the LOW set, with a cliff band of 14 m (+ noise ±4 m, 2-step profile: sheer
wall then a 4 m talus) on the lifted side of each LOW edge:

| LOW shape | definition | notes |
|-|-|-|
| `WL` west lowland | polygon (x,z): (−62,−176) (−60,−150) (−62,−120) (−66,−90) (−74,−60) (−82,−30) (−86,0) (−86,30) (−96,52) (−122,60) (−150,58) (−166,44) (−169,20) (−168,−6) (−176,−30) (−200,−48) (−240,−62) (−275,−110) (−290,−170) (−300,−260) (−280,−320) (−200,−350) (−120,−345) (−90,−300) (−75,−240) (−70,−200) | bamboo, creek, shrine, lake basin, camp belt, west lobe. W may move vertices ≤ 10 m. **Near the great fall the band is ≤ 6 m** so the lip (x −173.4) has M = 1 and the lake shore (x ≥ −166) has M = 0. |
| town shelf | `W.town.isTown` superellipse + its margin band, and everything with `z < −196` for `x ∈ [−110, 100]` south of the rift | the town terrain must stay byte-identical (offline check, 2 m grid, |Δh| < 1e-6 inside `isTown`). |
| cold-pool pit | circle (−108,176) r 46 (noise ±5), band outward | the existing cirque shape survives; floor y 0-3, rim y ≈ 160-170. |
| rift | carved separately (2.3) | |

The face box `F` (−62 ≤ x ≤ 54, −172 ≤ z ≤ −52; its west edge **is** the `WL` edge, so no `M` band lies between the
camp belt and the stair foot) ignores `M` and uses the face field (2.4); south of the first leg (z < −160) the face field
equals the lowland (y ≈ 8: the foot pad and the trail from the camp arrive level); at its west edge it meets `WL`
(sheer drop to the camp belt / bamboo lowland), at its east edge it meets the lifted massif (a wall rising east of the
stair), at its north edge the terrace (y 150).

Everything with `M ≡ 1` must be lifted **exactly** (no gradient) so the old paths, pads, bridges and colliders inside the
massif keep working with `y + 110`. Offline check: `M == 1` on every node of every kept non-low path and pad.

### 2.3 The rift 雲隙

Centreline `RIFT = [(−112,−186), (−70,−185), (−30,−184), (10,−183), (45,−187), (80,−196), (122,−206)]`, half-width 9 m
(+ noise ±2.5 m), carved to `FLOOR` with a 5 m lip blend (sheer walls; the cloud sea at −12 fills it visually). It opens
into the SW cloud inlet at its west end and into the open cloud sea at its east end.
- South rim must stay north of z −195 for x ∈ [−36, 36] (the 望鎮台 deck's back wall is at z −198.6; B adds a parapet on
  the rift side). North rim must stay south of z −175 for x ∈ [−60, 20] (stair foot / camp clearance).
- The two spires (−40,−196) and (44,−200) stay as pillars standing in the rift (they must not touch the north rim:
  gap ≥ 8 m).
- New spill fall `tianS` 天垂瀑: from the lifted massif's south cliff east of the face, `kind:'spill'`, ax 64 az −172,
  yaw π, base `CLOUD_Y − 32`, width 3, v0 2 — visible from the town square and from the stair.

### 2.4 The stair face and the 千級天梯 path

Constants (export in `XX.world.route.stair`): `FOOT_Y = 8`, `TOP_Y = 150`, `STEPS = 1000`, `RISE = 0.142` (exact:
`(TOP_Y − FOOT_Y)/1000`), nominal `RUN = 0.293` (allowed per flight 0.26-0.34; the final flight may go down to 0.20),
stair width `w = 7` (landings bulge to 14 m wide, 10 m long; turning pads 9 × 9, flat 8 m along the path).

Centreline corners `K` (x,z): `(−44,−166) foot → (44,−148) → (−48,−124) → (48,−100) → (−40,−76) → (0,−56) forecourt`.
Path length ≈ 420 m. Nominal layout from the solver (`/tmp/claude-0/s/328128479500/scratchpad/route/stair.mjs`; W
re-solves after any corner tweak ≤ 4 m and publishes the table it ships):

| id | step | centre (x,z) | y | kind | notes |
|-|-|-|-|-|-|
| foot | 0 | (−42,−166) | 8.0 | foot pad r 7 | 天梯 牌坊 at (−47,−168), facing WSW toward the camp |
| L1 | 100 | (−6.5,−158.3) | 22.2 | landing | 第一百級 |
| L2 | 200 | (32.0,−150.4) | 36.4 | landing — **merge with turn 1** into one 14 × 14 corner landing if W can (move K1 ≤ 4 m) | 第二百級, vista back over the rift to the town |
| t1 | ~211 | (44,−148) | 38.0 | turning pad | |
| L3 | 300 | (10.1,−139.1) | 50.6 | landing | 第三百級 |
| L4 | 400 | (−28.0,−129.2) | 64.8 | landing | 第四百級 |
| t2 | ~439 | (−48,−124) | 70.3 | turning pad | west edge: 60 m drop to the bamboo lowland |
| L5 | 500 | (−21.9,−117.5) | 79.0 | landing | 第五百級 「雲中」— the mid mist plane drifts across here (y ≈ 76, see 6.3) |
| L6 | 600 | (16.2,−108.0) | 93.2 | landing | 第六百級 (trio fight: make it 16 m wide) |
| t3 | ~681 | (48,−100) | 104.7 | turning pad, **半山亭** (site `pavStair` moves here, y 104.7, bulge east 6 m) | |
| L7 | 700 | (33.9,−96.2) | 107.4 | landing | 第七百級 |
| L8 | 800 | (−4.0,−85.8) | 121.6 | landing | 第八百級 |
| t4 / L9 | 896 / 900 | (−36,−74) | 135.8 | **merged** corner landing (14 × 14) | 第九百級, view to 雲夢飛瀑 over the lowland |
| L10 | 1000 | (0,−56) forecourt r 10 | 150.0 | gate forecourt (pad) | 山門前, named rival; the gate at (0,−51) |

Face field (inside `F`): terraced shelves, not a smooth ramp. For a point p, take the stair centreline height of the
nearest leg **below** p (`hB`) and the nearest leg **above** p (`hA`) at p's x; `h = hB` for the first 7 m behind the lower
leg's inner kerb (its shoulder), then a cliff band of 6-8 m up to `hA − 3`, then `hA` (the next shoulder). Result: legs on
ledges separated by vertical rock bands of 20-60 m; every non-stair surface on the face has slope > 2. The legs are then
carved by the normal ramp carve (`stairs:true`, butt ends, blend ≤ 3 m so the shelves stay crisp).

Path entry: `PATHS2` gets `{ id:'tianti', name:'千級天梯', stairs:true, tianti:true, w:7, pts:[[x,y,z]…] }` with one node
at every flight end / landing end (flat landings = two nodes at the same y), so `rampY` is exact everywhere.
W also exports (in `XX.world.route.stair`):
- `nodes` (the path pts), `landings[]` (2.10), `turns[]`, `len`, `steps:1000`, `rise`, `runs[10]`;
- `posAt(step) -> {x,y,z,yaw}` (yaw = uphill direction at that step; landings return their centre);
- `stepAt(x,z) -> {step, s, d, landing}` — nearest point on the centreline: `step` (0..1000, integer, the tread under p,
  constant over a landing = its number), `s` (arclength), `d` (distance from centreline), `landing` id or null.
  Cost ≤ 2 µs (segment bbox early-out). HUD and L use it every frame while `d < 6`.

### 2.5 New land: the west lobe 西林 and the isthmus 鷹嘴脊

Append to `BLOBS` (after the town's 4, so `N_BLOB0` / PRE stay as they are):
`[−150,−292,60] [−205,−264,52] [−250,−218,40] [−258,−172,26] isthmus [−282,−246,24] den outcrop [−112,−320,40] town connector`.
- The **SW cloud inlet** (x −120…−240, z −180…−228) must stay open (cloud sea) — it is what forces the long way round.
  W checks it with the flood fill (2.11) and nudges blob centres/radii, never by narrowing the isthmus below 22 m.
- Forest floor y 3-12, gently rolling (±3 m, wavelength ~60 m), rising to y 14 at the den; a few rocky knolls (y +6…+10,
  slope > 1 on one side) to break sight lines. Use regional anchors weighted by a lobe mask (same technique as the town
  anchors) so nothing outside the lobe moves.
- Outer spires that now stand in the lobe (the cluster around (−150,−320)) stay: karst towers in the forest (石林).
- Creek: extend `CREEK` by one node `(−203,−156) → (−205,−178)` so 竹溪 still spills into the inlet (`creek` fall lip
  re-resolved at ready). The isthmus is west of the creek mouth (x ≤ −240): the trail never wades.
- Pond **墨潭** (−196,−305) r 9: new WATER capsule (group `g:2`, GLSL bbox early-out like the town group), basin bed −1.4,
  soft earth bank.
- Den pad `den` (−284,−246) r 13 y 14 (flat, rocky rim r 18; one entrance from the east).

### 2.6 Paths, pads, sites, zones, POIs, waterfalls — complete change list (05-world-early.js)

Removed paths: `stairsMainLo`, `stairsMainUp`, `gateRoad`, `stairsLake`, `bambooRoad`, `coldStairs`; `mapleRoad` loses its
first three nodes (starts at (100,10,−142), old coords); town `zhenxiRoad` is re-routed (below). Removed lantern sites:
`lanMainLo`, `lanMainUp`, `lanGate`, `lanLake`. Removed pads: `gatePlaza`, `landing`. Removed POI: `cliffEdge`. Removed
zones: `gate`, `stairs`.

Kept unchanged (low): `lakeShore`, `bambooLake`, `shrineRoad`, `xiashan` (town stairs, now ends on the 望鎮台 ledge), all
town streets/quays, pads `lakePav`, `shrine`, town pads, sites `pavLake`, `bridgeXi`, `shrine`.

Lifted by +110 (old data stays in old coords internally; **every exported y** = old y + 110): pads `terrace`, `pagodaE`,
`pagodaW`, `maplePav`, `arena`, `arenaRim`, `bridgeW`, `bridgeE`, `tower`, `fork`; paths `mapleClimb`, `bridgeAppW`,
`bridgeAppE`, `swordRoad`, `northRoad`, `pagodaWRoad`, `mapleRoad` (rest); sites `hall` 150, `pagodaE` 156, `pagodaW` 162,
`pavMaple` 134, `bridgeYun` 150 (`a`/`b` y 150), `tower` 228, `altar` 180, lantern site `lanSword`; zone `swordTomb.arena.y`
180; POIs `vista` 150, `spirePair` (inner spire, top +110 only if M = 1 there — it is in the lake basin: **unchanged**),
`summit` 228; `W.spawn` (y filled at ready → 150). Exported paths carry final y in `pts`.

Moved: site `gate` → (0,−51) y 150 yaw π, `w 16`, `scale 1.6` (B builds it, 4.3). Site `pavStair` 半山亭 → (54,−100) y 104.7
on turn 3. Town data: site `sectGate` and NPC `yunshang` (雲裳) → the camp, (−66,−156) yaw −π/2 (facing the arriving
trail); prop `crate` → (−118,−268) (林口竹叢). `W.town.scarp` unchanged.

New pads (`PADS2`, final y, paved unless noted): `camp` 問道坪 (−70,−158) r 11 y 8 (earth + flagstone centre r 5),
`foot` (−42,−166) r 7 y 8, every landing (rect pads: W generates them from the landing table), `forecourt` (0,−56) r 10
y 150, `den` (2.5, unpaved), `hut` 獵戶棚 (−226,−258) r 6 (earth), `treeHollow` 千年古樟 clearing (−168,−296) r 10
(earth, grass), `pond` bank.

New paths (`PATHS2`): `tianti` (2.4); forest trails (w 3, `trail:true` = earth/moss look, 2.7):
- `xilinRoad` 西林道 (main trail): (−44,1.6,−236) town 鎮西街 end → (−72,2,−247) 西柵門 → (−102,3,−256) 林口 →
  (−132,4,−272) → (−165,5,−280) 古樟 → (−198,6,−268) → (−228,7,−246) 獵戶棚 → (−252,8,−212) → (−258,8,−180) 鷹嘴脊 →
  (−246,7,−152) → (−222,6,−128) → (−200,5,−104) → (−181,5,−86) 溪畔石龕 (joins `shrineRoad`, then 竹溪橋).
- `zhuxiRoad` 竹林徑 (replaces bambooRoad, reversed): (−142,2.2,−105) 竹溪橋 east end → (−128,3.6,−113) →
  (−98,6.5,−142) → (−70,8,−158) 問道坪 → (−44,8,−166) 天梯腳.
- side trails (w 2.5): `pondPath` (−165,−280) → (−196,−296) 墨潭; `denPath` (−228,−246) → (−268,−246) → den entrance;
  `cratePath` (−102,−256) → (−118,−268).
- town `zhenxiRoad` re-routed: (−44,1.6,−236) → (−58,1.8,−241) → (−72,2,−247) (the 西柵門 is B's prop at (−70,−246)).
Lengths: town gate → camp ≈ 480 m along the main trail (each y above is nominal: W snaps trail nodes to the terrain
it creates and smooths to slope ≤ 0.35).

Zones (replace `gate`, `stairs`; adjust `bamboo`; keep the rest; lv bands from §7):

| id | name | kind | shape | lv | notes |
|-|-|-|-|-|-|
| `forestEdge` | 林口 | wild | (−112,−262) r 36 | 1-3 | crate quest, 竹靈/青狐 only |
| `forestW` | 青冥林 | wild | (−190,−278) r 62 | 2-5 | packs |
| `forestDeep` | 古林深處 | wild | (−248,−196) r 48 | 4-7 | isthmus, elites |
| `den` | 虎嘯岩 | boss | (−284,−246) r 30, `arena {x:−284,z:−246,r:13,y:14}` | 8 | forest boss |
| `shrineWood` | 溪西林 | wild | (−214,−118) r 42 | 3-6 | |
| `bamboo` | 靈竹林 | wild | (−118,−122) r 52 | 3-6 | shrunk off the camp |
| `lake` | 碧玉湖 | scenic | unchanged | 4-7 | |
| `camp` | 問道坪 | safe | (−66,−160) r 18 | – | respawn point after registration |
| `tianti` | 千級天梯 | `trial` (not safe, `noSpawn:true`) | the face box `F` + foot pad | – | rivals only |
| `sect` | 雲夢宗 | safe | unchanged (0,0) r 52 | – | 選拔 plaza; ring hole during the duel (2.8) |
| `maple` | 落霞楓谷 | wild | unchanged xz | 8-11 | now lifted |

`W.isSafe`: the town shelf rule stays; add `W.unsafe = []` — `{x,z,r,on()}` holes checked **first** (L registers the ring
during the 比武). `XX.world.isSafe` must return false on the `tianti` zone.

POIs (new): `camp` 問道坪, `huiwang` 回望台 (L2/t1), `yunzhong` 雲中 (L5), `banshan` 半山亭 (t3), `tianmen` 天門回首
(forecourt), `guzhang` 千年古樟, `huxiao` 虎嘯岩, `motan` 墨潭, `yingzui` 鷹嘴脊, `townView` 望鎮台 (kept; note text
becomes 「望鎮台：隔著雲隙，可見千級天梯」).

Waterfalls: `main` top 66 → **176** (engine `WF.top`, `XX.worldData.WF`; check `drawWaterfall`/`uWF`/`waterfallFX` for any
assumption about height; the plunge point `WF_IX` recomputes from the new top), `cold` top 44 → 154 (pit wall),
`creek` (lip re-resolved at the inlet rim), `chasm`/`chasmN` (auto, lifted both sides), `rimW` (auto: now a 150 m veil from
the terrace west rim into the lake lowland), `gateS` (town cascade, **unchanged**, fixed lip), `terrS` **moved**: spill from
the terrace SW rim ax −46 az −36 yaw −0.8π into the bamboo lowland (it must not fall on the stair face), new `tianS` (2.3).

### 2.7 Scatter / vegetation / dressing (30-world.js, engine)

- Scatter decisions that compare **absolute height** (e.g. `h < 3`, crag / terrace thresholds, snow/rock bands) use
  `unlift(x,z,h)` so the sect's trees, rocks and meadows keep the look (same RNG sequences wherever the inIsland / water /
  path / pad answers are unchanged). Removed paths free their corridors (accept the resulting small differences).
- Route new-land pass (own seeded RNG, after the town's new-land pass): every point where the route changed the
  terrain (new blobs, rift lips, face, camp belt, trails) gets its own decisions; trees are dropped from the face except on
  turning-pad corners (2 pines each) and in cracks of the cliff bands (≤ 30 hanging pines, `rot` leaning outward).
- **Forest density** (forest zones + WL south of z −60, minus clearings, trail ±3 m, pads, water): target 1 tree / 38 m²,
  min spacing 4.2 m, species mix 55 % dark pine / fir (new tint 5 `forestDark`, see engine), 30 % broadleaf camphor/oak (tint
  0, darkened), 10 % gnarled old trees (scale 1.6-2.2), 5 % dead snags; bamboo stays bamboo inside `bamboo`; hero trees:
  千年古樟 (−168,−300) scale 3.4, three 2.6-scale giants along the trail as gates of the deep wood. Trail canopy: trees
  within 3-7 m of a trail lean 4-8° toward it (arching tunnel).
- Engine (`[XX world]` edits): `TREE_CAP` 1400 → **2600**; tree tint 5 `forestDark` (deep blue-green leaves, darker bark,
  lower subsurface); `MOVE.flyTop` 220 → **380**; terrain shader: paths with `trail:true` render as packed earth with moss
  and roots instead of flagstones (if the road field has no free channel, encode trail-ness in a second 1-byte field
  `XX_trailField`, 2 m grid); cliff limestone look on the new cliffs (automatic by slope); forest floor albedo darker +
  moss (vegetation mask: grass shorter/sparser under canopy, no flowers, `dry` low).
- Rocks: `XX_rockOk` keeps the stair face, landings, forecourt, camp, trails and ring clear; cliff boulders allowed on the
  new cliffs within the existing cap; 6-10 large mossy boulders in the forest (from the scatter).
- Engine rabbits: none in the forest (wolves eat them) — extend `XX_noRabbit` to forest zones.

### 2.8 Runtime helpers (W, in 05 / 30)

`XX.world.route` (static, early) — see 2.4 / 2.10 plus:
`LIFT`, `liftAt`, `unlift`, `rift {pts,hw}`, `face {x0,z0,x1,z1}`, `camp {x,y,z,r}`, `foot`, `gate {x,y,z,yaw}`,
`forecourt`, `plaza` (2.9), `forest {zones:[ids], trail:'xilinRoad', clearings:[{id,name,x,z,r}], landmarks:[{id,name,x,z}],
den:{x,y,z,r}, pond}`, `forestMask(x,z) -> 0..1` (canopy density used by B's undergrowth and the atmosphere's forest mood;
0 on trails / clearings / water; ≤ 1 µs), `trailDist(x,z)`, `isRouteLocked(x,z)` = true on the lifted massif (`M > .5`) or
the face (used for mortal save migration).

### 2.9 Plaza layout (y 150; the terrace is the 選拔 ground)

| item | position | notes |
|-|-|-|
| 山門 | (0,−51), yaw π | forecourt (0,−56) r 10 outside it |
| 測靈碑 stele | (−15,−20), faces the gate (yaw π) | interaction r 2.4 |
| 比武台 ring | centre (17,−18), r 8, top y 151.0 | 1 m stone dais, steps on its north and south side |
| 外門長老 玄松 | (0,8), faces south (hall front) | 問心 + ceremony |
| 雲裳 | (−6,−34), faces the gate | greets after the gate |
| candidate row | x −10…10 step 4, z −30, face north | 4 figures (incl. 慕容凌霄 once he yielded) |
| disciple rows | x ±22, z −6…10 step 4, face the plaza centre | 8 figures (sect robes) |
| 問心台 | (−20,4) | small round stone with incense |
Kept clear: burner (0,−3) r 2, `pavVista` (−40.9,−11.9), spawn (−37,−3), hall footprint (z > 10).

### 2.10 Landing record (exported, used by B and L)

```
{ id:'L1'…'L10', step, name:'第一百級'…'第九百級' | '山門前', x, y, z, yaw /* uphill */, w, l, turn:bool,
  guard:[{x,z,yaw}×≤3] /* rival spots on the upper half of the landing */, barrier:{a:[x,z], b:[x,z], y} /* across the
  landing's upper exit, 0.5 m inside the first tread above; L10 = the gate opening */, arenaR /* fight radius ≈ 8 */,
  back:{x,z,yaw} /* where a defeated player is put back: the lower half of the landing, facing uphill */ }
```

### 2.11 Acceptance tests for lane W (offline + in engine)

1. **Connectivity flood fill** on the 2 m grid with the player's slope limit (1.6, plus a 0.5 m step): from the town square
   the reachable set must contain the camp **only via the isthmus** (remove a 30 m disc at (−256,−176) → camp
   unreachable); must not contain any lifted-massif cell except via the `tianti` path; from the camp, removing each
   landing's barrier segment (as a wall) must cut the stair above it. Report the reachable-set images in
   `.shots/route-W/flood_*.png`.
2. Stair: `stepAt` returns 0 at the foot, 1000 at the forecourt, landings at their numbers; `posAt(k).y = 8 + 0.142·k`
   within 0.02 m on flights; max slope of carved tread line ≤ 0.75; real-controller walk foot → forecourt and back
   (`XX.debug.step`), never airborne > 0.3 s, ≤ 140 s up.
3. Town terrain identical inside `isTown` (|Δh| < 1e-6, 2 m grid) and the town window trees / rocks unchanged.
4. Every kept lifted path: real-controller walk both ways; bridges walkable; pads at the right heights; boss arena at
   y 180; `W.randomPoint` succeeds 50/50 in every wild zone incl. the new forest zones.
5. Forest trail walk town → camp (real controller, run) ≤ 120 s without enemies; no trail node steeper than 0.35.
6. Rift: falling in triggers `cloudRescue` back to `lastSafe`; nothing spawns in it.
7. `#dev`: demo island untouched; build: `[shot] OK`, loop alive; perf re-baseline `.perf/route-W.json` (§9).
8. Screenshots `.shots/route-W/`: aerial town→sect, stair from the 望鎮台, stair from the camp, looking down from L9,
   forest trail ×3, isthmus, den, lake + fall from the vista, plaza.

---

## 3. 千級天梯 build and the climb experience (lane B: geometry; lane L: gameplay)

### 3.1 Geometry (B, new file `src/xx/47-route-build.js`)

- **Real steps** along `W.route.stair` (exactly 1000 treads, numbered 1…1000, tread top y = 8 + 0.142·k, run per flight
  from `runs[]`): granite blocks with a 3 cm bevel, slight per-step jitter in tone and a worn centre (shader), risers in
  shadow; landings paved with large slabs and a carved 雲紋 medallion; turning pads with 2 pines (W trees) and a bench.
- Stone **balustrades** both sides (posts every 2.2 m, rails, lotus finials; the outer/cliff side continuous, the inner
  side opened toward the cliff band only on landings), **lantern posts** every ≈ 14 m alternating sides (light points for
  halos/pools, lit at dusk/night, `XX.arch.lights`-compatible records in `XX.route.build.lights`).
- **Step markers**: a stele at each landing 「第一百級」…「第九百級」 (canvas text atlas like arch plaques), plus a small
  carved number every 50 steps on the riser (「五十」「一百五十」…, shader decal from a 20-cell atlas). The 山門 plaque
  reads 「雲夢宗」 and the forecourt floor 「千級」.
- 天梯 牌坊 at the foot (stone, 「天梯」 / back side 「回頭是岸」), registration tent area at the camp (2 tents, a table
  with a ledger, a banner 「雲夢宗・開山收徒」, campfire with a light point, 4 seats), the 西柵門 wooden gate of the town
  (−70,−246), the 林口 weathered wooden 牌坊 「青冥林」 + warning stele 「林深多猛獸　日落莫入山」 (−98,−252).
- LOD: steps / balustrades in chunks of ≈ 60 m of path (≈ 8 chunks), detailed within 160 m (110 m at low); beyond, a
  far chunk per leg with only rail silhouettes and lantern housings (terrain banding on the `stairs:true` path shows the
  treads). Lantern halos via the arch halo pass or an identical instanced pass (no extra draw per lantern).
- Collision / walking: one `XX.groundFns` entry with bbox early-out returning the exact tread top (so feet land on
  treads), colliders for balustrade spans (≤ 2.5 m boxes, top ≤ rail + .1), posts, lanterns, steles, barrier walls.
- 40-arch.js: skip paths with `tianti:true` in the generic stair builder; the `gate` site builder renders the new 山門
  at scale 1.6 with two stone lions and two guardian figures' plinths; the old barrier heads for `stairsLake`/`coldStairs`
  go (the `coldStairs` head becomes a 寒潭觀景台 balustrade at (−33,104) lifted); `pavStair` builds at its new site.

### 3.2 Barriers (B visuals + colliders; L decides open/closed)

Formation barrier 結界 per landing: two 2.2 m jade posts with talisman plaques at `barrier.a/b`, a glowing spirit rope
between them and a translucent shimmering curtain 2.6 m high (additive, depth-tested, animated runes, hue by landing:
cool jade low → gold near the top). Closed = solid collider wall + curtain; opening = curtain tears from the centre, rope
falls, motes rise (0.9 s), then posts dim. L10 = a larger curtain inside the 山門 opening (gold).
API: `XX.route.build.setBarrier(id, open, instant)`, `barrierOpen(id) -> bool`; event `barrierChanged(id, open)`.
The default before L's first call is **closed** for all; L applies the saved state at `routeBuildReady`.

### 3.3 Climb flow (L)

- Entering the `tianti` zone as a mortal shows the counter (6.2). Each landing is a **checkpoint**: when the player
  first steps on landing Lk (stepAt.landing === 'Lk') and Lk is not cleared, its rivals (already standing at `guard`
  spots, idle, facing down the stairs) bark the challenge line, a banner shows 「第N百級・<title> <name>」, and the duel
  begins after 1.2 s (rivals aggro). Rivals do not leave the landing (`arenaR` 8 + 4 m leash); the barrier stays closed.
- **Win**: every rival of the landing yields (6.4) → `landingCleared(id)` → barrier opens → save → toast/banner
  「勝・第N關」 → yielded rivals walk to the landing's side and sit (stay until the player is 60 m away, then despawn).
- **Lose**: L's death guard (5.4) catches the killing blow inside a rival duel: no death, fade to black 0.6 s, the player
  is placed at `back` of the **last cleared landing** (or the foot), hp = 60 %, mp = 60 %, rivals reset to guard spots
  at full hp, toast 「技不如人，退回第N百級……調息再戰。」. No exp loss, no coins lost. Unlimited retries.
- Walking away down the stairs (> arenaR + 4 from the landing) resets the duel (rivals return and heal 35 %/s).
- Cleared landings persist (`route.cleared`); rivals of cleared landings never respawn. Post-join, landings are open and
  empty except two sparring sect disciples on L5 and L9 (ambient figures, no combat).
- Monsters never enter the `tianti` zone (spawner excluded by `noSpawn`; leash stops chasers at the foot).

---

## 4. Rivals 競爭者 (lane L gameplay, lane B rendering)

### 4.1 Rendering decision

> **Superseded for rendering by [`figures.md`](figures.md)** (refined 競爭者・弟子 figures, `46-figures.js` / `XX.figKit`):
> every route figure now resolves to a v2 look (`who` / roster look / token parser) and draws with the v2 rig; the folk
> pipeline below stays only as the runtime fallback (`BLD.cfg.figRig = 'folk'`, or `figKit.ok === false`). The `fig` API
> (`add / set / remove / get / count / ANIM`) is unchanged apart from the optional `who` field. See §16.

- Claris (CH) is a singleton bound to the player's state machine; a second instance needs its own bone texture upload,
  the per-material passes and the outline per instance (≈ 20 draws and 60-100 k tris per rival) and the clip player is
  wired to `P`. Rejected.
- Enemy primitive builder (70) gives toon "puppets" — wrong read for human candidates. Rejected for bodies.
- **Chosen**: the 煙雨鎮 folk figure pipeline (45-town `xtFolk`: instanced rigid-part figures ≤ 800 tris, procedural VS
  animation, looks by tokens). B extends it into a shared **figure batch** used for rivals, camp candidates, plaza NPCs:
  - 45-town.js exports `XX.town.folkKit = { mesh, program, parseLook, ANIM, bits }` (no behaviour change for the town).
  - B adds ANIM ids: `guard 18, run 19, atk1 20, atk2 21, atk3 22, cast 23, dodge 24, hurt 25, kneel 26, block 27,
    leapSlam 28, throw 29, bowFist 30 (抱拳), sitDefeated 31, cheer2 32` driven by per-instance `animT` (seconds since the
    one-shot started) so attacks are timed by L; and items `sword, sabre, spear, staff, fan, daggers2, flyingSword`
    (+ `sheath` worn), headwear `topknot, headband, veil, mask, monkCap`, robe tints from look tokens, an emissive
    `glow` (element colour, for buffs / named rival) and a `hit` flash.
  - API `XX.route.fig`: `add(spec) -> id`, `set(id, fields)`, `remove(id)`, `count`; spec/fields `{look, x, y, z, yaw,
    anim, animT, scale, glow:[r,g,b,a], hit, alpha, vis}`. One instanced draw + one outline draw for all route figures,
    frustum/distance culled per instance (90 m; 60 m at low), shadows as blob decals, reflection never.
- Name plates / health bars come from the HUD's enemy bars (rivals are in `XX.enemies`), plus a title line.

### 4.2 Gameplay entity

Rivals are L-owned objects pushed into `XX.enemies` and exposed through an `XX.targets` provider with the full combat
contract (`x,y,z,r,h,hp,hpMax,alive,lv,element,def,mdef,statuses[],onHit,…`) plus `rival:true, title, landing, noKill:true,
onYield(info)`; 70-enemies' spawner/AI/draw never touch them. Stats: from `XX.enemySys.stats(type-agnostic curve, lv)` with
multipliers hp × 1.7, atk × 1.0, def × 1.1; named rival hp × 4.5, atk × 1.25, super armour 1. Exp on yield:
`expToNext(lv) × 0.22` (named × 0.7), no stones, no coins (the first clear of L5 and L10 gives a `pill_12`).

### 4.3 AI (L, per rival ≤ 0.02 ms per logic step)

States: `guard` (stand, idle anim `guard`, face down the stairs) → `challenge` (bark, 1.2 s, `bowFist`) → `duel` →
(`windup` → `strike` → `recover`) / `dodge` / `block` / `cast` → `yield` (kneel, line, then walk aside, `sitDefeated`).
- Movement: approach to the kit's preferred range, strafe around the player on the landing (stay within `arenaR`), never
  step onto the flights (clamp to the landing rectangle + 1 m).
- Attacks use `XX.combat.enemyStrike` (telegraphed, ≥ 0.6 s wind-up; named phase 2 ≥ 0.45 s) with `XX.fx` VFX in the
  faction's element colours; one attacker at a time in group fights, the others circle and feint (max 2 simultaneous
  wind-ups for the trio).
- Reactions: `dodge` (side-step with afterimage) on seeing the player's skill cast with 25 % chance, cooldown 4 s;
  `block` (sword users) 1 s windows reducing damage 60 %, broken by heavy hits; stagger on hits ≥ 12 % hpMax.
- Kits by faction (from `XX.DB` skills for names shown in the cast floater):
  `jw` 兵器: 3-hit slash cone 110° r 3.2, dash strike line 6 m, whirl circle r 3 · `jn` 內功: palm wave line 8 m (w 2),
  qi burst circle r 4 (knock-back), self buff atk +20 % 6 s · `mo` 佛道: staff sweep cone 150° r 3.5, golden bell shield
  (absorb 15 % hpMax, once), heal 20 % once below 50 % · `mu` 毒影: dagger flurry cone r 2.5 + poison, shadow step (blink
  behind the player, 0.4 s tell: smoke), poison fan cone 60° r 6 · `sw` 御劍 (named only): flying sword line 12 m,
  sword ring circle r 5, phase 2 (≤ 50 %): 萬劍 three delayed circles r 2.5 around the player + summon 2 phantom swords
  (VFX-only orbit, each fires a line every 4 s).
- Barks: challenge on start, one taunt at 50 %, yield line, and a win line if the player is knocked back.

### 4.4 Roster (stronger the higher; Traditional Chinese text is final)

| landing | name | title | lv | kit / weapon | look tokens | challenge | yield |
|-|-|-|-|-|-|-|-|
| L1 | 石小虎 | 莽撞少年 | 3 | jw / staff | man,young,patched,headband,staff | 「站住！這一百級，是我石小虎先到的！」 | 「服了服了……你先請。」 |
| L2 | 柳三刀 | 江湖浪客 | 4 | jw / sabre | man,ochre,strawhat,sabre | 「刀口舔血十年，今日也想求個仙緣。」 | 「好身手，柳某認栽。」 |
| L3 | 靜音 | 峨眉俗家弟子 | 5 | mo / staff | woman,young,grey,veil,staff | 「阿彌陀佛，請施主賜教。」 | 「施主慈悲……貧尼甘拜下風。」 |
| L4 | 趙大、趙二 | 趙家兄弟 | 5, 6 | jw / spear, sabre | man,stocky,blue / man,young,blue,headband | 「兄弟齊心，其利斷金——上！」 | 「哥，咱們打不過……」「回去練好了再來！」 |
| L5 | 夜梟 | 蒙面刺客 | 7 | mu / daggers2 | man,black,mask | 「雲深霧重，正好取你性命——開個玩笑。」 | 「嘖……下回霧再濃些。」 |
| L6 | 何青、何紫、何素 | 青城三秀 | 7, 7, 8 | mo / sword ×3 | woman,young,teal / lilac / white,topknot,sword | 「青城三秀在此，三對一，莫怪我們。」 | 「三人都攔你不住……服了。」 |
| L7 | 藍鳳兒 | 苗疆毒女 | 9 | mu / fan | woman,young,indigo,silver,fan | 「小哥哥，嚐嚐我的蝶粉可好？」 | 「哼，算你命大。」 |
| L8 | 鐵頭陀、慧明 | 少林俗家・師徒 | 10, 9 | mo / staff, fists | man,big,monkCap,staff / boy,monkCap | 「灑家這條棍，專打不知天高地厚之人！」 | 「好……好俊的功夫。慧明，咱們回寺。」 |
| L9 | 顧長風 | 落魄劍客 | 11 | jn / sword (block) | man,grey,topknot,sword | 「九百級了……你我之間，只容一人。」 | 「劍不如人，心服口服。去吧，山門就在上頭。」 |
| L10 | 慕容凌霄 | 慕容世家・天驕 | 12 named | sw / flyingSword (2 phases) | man,young,white,gold,topknot,sword | 「千級天梯，不過是我慕容凌霄的踏腳石。讓開。」 / 50 %: 「你逼我用出家傳飛劍——」 | 「……我慕容凌霄，從不認輸。今日，例外。」 |

Rival win line (any): 「回去再練幾年吧。」 Named win: 「凡夫俗子，也敢擋我？」

---

## 5. The 山門 and the 選拔 (lane B props, lane L logic)

### 5.1 Gate

New 山門 at the terrace rim (B via 40-arch gate builder, scale 1.6, plaque 「雲夢宗」, stone lions, two guardian
disciples as figures at (±6,−53) who bow when L10 is cleared). The gold curtain (barrier `L10`) fills the opening until
慕容凌霄 yields. Passing through the gate for the first time as a mortal → stage `plaza` (6.1) and the selection
cut-in (5.3).

### 5.2 Plaza props (B)

測靈碑: 3.2 m jade-white stele on a lotus base with five rune bands (金木水火土); API `XX.route.build.stele.glow(el,
k)` lights the band(s) and a light pillar (0..1, 2 s rise). 比武台: 16 m round stone dais, 1 m high, carved 太極 floor,
4 corner posts with banners 「比武」, two step flights (N, S), walkable via ground fn; ring edge glow while a duel is
active (`ring.active(on)`); ring-out detection by L from `ring.r`. 外門長老 table with incense and the 名冊; 問心台 incense
burner; 12 banners 「雲夢收徒」 along the plaza rim; ceremony FX hooks `fx.pillar(x,z,el)`, `fx.petals(x,z)`,
`fx.bell()` (procedural audio via `sfx` style, gated on `S.sfx`).

### 5.3 Selection 選拔 (L)

Precondition: stage `plaza` (L10 cleared). Script (all steps re-enterable; progress saved per step):
1. **入場** — 雲裳 at the gate: 「恭喜登頂。選拔共三關：測靈根、問心、比武。」 Quest tracker shows the three items.
2. **測靈根** — at the stele, hold interact 2.5 s (progress ring). The root is computed, never failed: element of the
   player's most-used skill element in this save (`skillCast` counts), physical → from the highest stat (strength 金,
   agility 木, spirit 水, perception 火, vitality 土, comprehension → the second highest). Stele lights that band, banner
   「靈根・<元素>　上品」, record `route.root`. Reward +1 skill point.
3. **問心** — talk to 玄松長老: three questions, three answers each (仁 / 勇 / 智), no wrong answer; the majority sets
   `route.heart` and a permanent minor passive via `C.modSources` (仁 hpRegen +5 %, 勇 crit +3 %, 智 cdr +3 %), banner
   「心性・仁」. Questions (final text):
   - 「若你登階途中，見競者墜崖，救是不救？」 救人要緊 (仁) / 先勝再說，回頭再救 (勇) / 以繩索結陣，兩全其美 (智)
   - 「若宗門要你斬一隻未曾害人的妖，你斬是不斬？」 問清緣由，不斬無辜 (仁) / 師命難違，斬 (勇) / 查明再議 (智)
   - 「修仙為何？」 護佑鄉里 (仁) / 問鼎長生 (勇) / 窮究天道 (智)
4. **比武** — on the ring vs **林岫** 「雲夢外門・執劍師姐」, lv = max(11, player lv + 1), `jn`+`sw` kit, holds back
   (her attacks × 0.85). Win: she yields at ≤ 0 hp (noKill) or the player knocks her out of the ring (ring-out = she
   steps off, yields). Lose: death guard → the player is set down at the ring edge at 60 % hp, elder 「再來。」, retry.
   During the duel `W.unsafe` holds the ring disc (r 9) so combat works inside the safe plaza.
5. **入門儀式** — candidates line up (figures walk to the row), letterbox, three calligraphy cards (HUD) 「雲夢收徒」
   「<player> 靈根<元素>　心性<仁/勇/智>」「自今日起　入雲夢外門」, bell ×3, light pillar on the player, petal burst,
   disciples `bowFist`, then `joinSect()` (5.4). Esc skips the cards (not the rewards).

### 5.4 Rewards and unlocks (replaces the old 雲裳 letter hand-in)

`joinSect()` in 85-town-life stays the single entry point (L edits it): takes the 薦書 and the 問道牌, `ST.sect = true`,
`ST.main = 9`, respawn `sect`, **+3 skill points, +50 靈石**, `XX.flags.flight = true` + toast
「御劍：空中再按 Space 御劍飛行」, sect factions learnable (`learnGate` already keys on `ST.sect`), banner
「拜入雲夢宗」, `XX.emit('joinSect')`, `route.stage = 'done'`. Old path (talking to 雲裳 with the letter) is removed.

---

## 6. Quest, UI, save (lane L)

### 6.1 Prologue stages

Town stages 0-7 unchanged except text of 5 (crate moved): 「出鎮西柵門，到林口竹叢擊退竹靈，取回貨箱」.
MAIN[8] becomes 「登仙之路」 with a **route sub-stage** (save key `route`):

| route.stage | tracker title | tracker text | target |
|-|-|-|-|
| `forest` | 青冥林 | 出西柵門，穿過青冥林，往天梯腳的問道坪 | camp (trail-following marker: next trail node within 60 m) |
| `camp` | 問道坪 | 把薦書交給接引弟子雲裳，登記名冊 | npc yunshang |
| `climb` | 千級天梯 | 登上千級天梯，擊敗攔路的競爭者（n/10） | next uncleared landing |
| `plaza` | 山門 | 過山門，參加選拔：測靈根／問心／比武 | current trial |
| `done` | 自由修行 | (MAIN[9]) 「御劍遨遊，或往後山、楓谷歷練」 | – |
At `camp` 雲裳 takes the 薦書, gives the 問道牌 (quest item 「問道牌」: 「千級天梯競者的名牌，至山門前出示」), sets
respawn `camp`, tells the rules: 「千級天梯，九關攔路，十關見門。勝者登階，敗者退下。到得了山門，才有資格參加選拔。」.
Jobs: `h_zl`, `h_fox`, `h_elite` `at` → `forestEdge` / `forestW`; `h_toad` stays at `lake`.
Respawn points: `home`, `temple`, new `shrine` (溪畔石龕, after visiting it once, free: 「土地石龕庇佑」), new `camp`
(after registration), `sect` (after joining). The death screen labels: 「回石龕」/「回問道坪」.
Rumours: add 「天梯」 (「山門的路斷了，聽說要穿過青冥林，從天梯腳上千級天梯。」) and 「山君」 (「青冥林西邊的虎嘯岩，
住著一頭吊睛白額的山君。」).

### 6.2 HUD (80-hud.js)

- **Step counter** (only while `stepAt(P).d < 6`): top-centre ink scroll 「千級天梯　第三百一十二級」 (Chinese numerals,
  small arabic below), landing names when on a landing, a thin progress bar 0-1000 with 10 ticks (cleared ones gold).
  Updates ≤ 10 Hz, no DOM churn otherwise.
- Rival plates: name + `title` line (smaller), level, hp; named rival uses the boss bar at the top (L emits
  `bossStart`-like `rivalBoss(e)` / `rivalBossEnd`; HUD listens to both kinds).
- Banners: challenge 「第N百級・<title>　<name>」, clear 「勝」 + 「<name>認輸」, loss fade + toast, gate open 「山門已開」,
  trials 「靈根・木　上品」 「心性・仁」 「比武・勝」, ceremony cards (letterbox, 3 cards, 2.4 s each).
- Map / minimap: trail drawn as a dotted ink line, landmarks glyphs (林口, 古樟, 獵戶棚, 墨潭, 虎嘯岩, 石龕, 問道坪,
  天梯 zig-zag, 山門), landings with ✓ when cleared, quest marker per 6.1; the rift as cloud wash. Static layer rebuilt
  from the new terrain automatically; add the route vectors like the town layer.
- New-game text: 「自凡塵起」 description → 「序章・煙雨鎮：以凡人之身自沈家小院出發，穿越青冥林、登千級天梯、通過選拔，
  拜入雲夢宗。」

### 6.3 Look / mood hooks (B, 35-atmo.js)

Forest mood by `W.route.forestMask` around the camera (smoothed 2 s): fog density × 1.8, mist × 1.6, slightly blue-green
ambient, sun × 0.8, sky darker at the horizon; god-ray cards in clearings (≤ 12 instanced, day only); fireflies at night
(particles budget ≤ 120); glowing mushroom rings (2). Wisp planes: `wispY` stays 22 (y 10, low over the forest and the
rift), spacing 34 → **66** so the second plane sits at **y 76** and crosses the stairway at L5 「雲中」. Sect at y 150 stays
airy (fog's height factor already thins with altitude).

### 6.4 Combat hooks (60-combat.js, L)

- `damageEnemy`: if `e.noKill` and the hit would drop `hp ≤ 0` → `hp = 1`, `alive` stays true, `e.invuln = 1.5`,
  call `e.onYield(info)` once; no `enemyKilled`.
- `damagePlayer`: if `C.deathGuard` (function) returns true for a lethal hit → hp = 1, no `playerDead`, the guard's
  callback handles the knock-back sequence.

### 6.5 Save schema and migrations

New key `route` (`XX.save`), versioned:
`{ v:1, stage:'none'|'forest'|'camp'|'climb'|'plaza'|'done', cleared:{L1:1,…}, root:null|'metal'…, heart:null|'ren'|'yong'|'zhi',
duel:0|1, trials:{root:0|1, heart:0|1, duel:0|1}, shrine:0|1, notes:{} }`. `town` stays v1 (`main` 0-9).
Run once at L's module load (before the HUD reads `pos`), only when `route` is absent (= pre-route save):

| old save | detection | route | position fix |
|-|-|-|-|
| pre-town (no `town`, has progress) / 跳過序章 / joined (`town.sect`) | `town.sect` or legacy | `done`, all cleared | `pos.y += liftAt(x,z)`; if invalid → sect spawn |
| mortal, `main` 0-7 | `!sect && main < 8` | `none` | if pos in town → keep; else if invalid or `isRouteLocked` → town square (0,−222) |
| mortal, `main` 8 (has 薦書, was heading to the old gate) | `main === 8` | `forest` | old gate plaza / rift / old stair positions → 望鎮台 (0,−201) y 6 facing north; one-time toast 「舊山道已崩塌，須取道青冥林。」 |
| no save | – | `none` (new game) / `done` (skip) | – |
`invalid` = ground `< CLOUD_Y + 8`, in the rift, slope > 1.2 within 2 m, inside a collider, or (mortal) `isRouteLocked`.
After any fix `pos.y = groundAt(x,z) + .05`. Later versions bump `route.v` with explicit steps.
Mid-climb saves: the player resumes where saved (stairs are walkable); un-cleared landings above have their rivals at
guard. Mid-trial saves resume at the plaza with finished trials kept.

### 6.6 Flight gate

`XX.flags.flight = !!ST.sect` at load, at `begin()`, and at `joinSect()`; 50-player's own low-mp ban logic stays
(it only lifts its own ban). Mortal pressing Space in the air: toast once 「凡人之身，尚不能御劍。」.

---

## 7. Zone level curve (whole game after the change)

> **Superseded** by `docs/modules/realms.md` §7 (zones carry float power P and realm labels; rivals §7.3). Flight is no
> longer unlocked at the ceremony: it needs `joined && 引氣入體` (realms.md §6.4, RC-8); the 寒潭 stays flight-only.

| zone | lv | enters at player lv | notes |
|-|-|-|-|
| 煙雨鎮 (dojo 木人樁) | 1 | 1 | prologue stages 0-4 |
| 林口 forestEdge | 1-3 | 1-2 | crate quest (stage 5) |
| 青冥林 forestW | 2-5 | 3 | night +1 lv |
| 溪西林 shrineWood / 靈竹林 bamboo | 3-6 | 4 | |
| 古林深處 forestDeep | 4-7 | 4-5 | elites 古木精 |
| 碧玉湖 lake (side) | 4-7 | 5 | |
| 虎嘯岩 den boss 白額山君 | 8 | 6-7 | optional |
| 千級天梯 rivals | 3 → 12 | 5-6 at the foot, ≈ 9-10 at the gate (rival exp) | non-lethal |
| 選拔 比武 林岫 | max(11, plv+1) | 10 | |
| 落霞楓谷 maple (lifted) | 8-11 | 10 | first post-join zone (via 聽濤峰 / flight) |
| 後山 north | 8-12 | 11 | |
| 寒潭 coldPool (flight) | 10-15 | 12 | |
| 劍冢古道 swordRoad | 12-16 | 14 | |
| 劍冢 swordTomb + boss | 15-20 | 16+ | |
Expected kills: forest main trail ≈ 35-45 kills (expDiv 5 + 1.1·lv) → Lv 5-6 at the camp; 15 rivals ≈ +3.5 levels.

---

## 8. Forest monsters (lane L, 70-enemies.js)

| key | name | zones | role | attacks (telegraphed) | model (70 primitives) |
|-|-|-|-|-|-|
| `huilang` | 灰狼 | forestW, forestDeep, shrineWood | pack of 3, assist | bite, pounce (bleed), howl | wolf, grey tint |
| `yezhu` | 山豬 | forestEdge (Lv ≥ 2), forestW | solo / 2, charger | charge line 9 m (knock-back), gore cone | new boar (body, tusks, bristle crest) |
| `mozhu` | 墨蛛 | forestDeep, forestW (night) | 2-3, ranged root | web shot line (root 1.5 s), poison bite, leap | new spider (8 legs from cylinders, bulb abdomen) |
| `gumu` | 古木精 | forestDeep (max 2) | ELITE-ish tank, super armour 1 | root vines circles ×3, branch sweep cone, regen in sunlight clearings | new tree spirit (trunk, branch arms, moss, glowing eyes) |
| `shanjun` | 白額山君 | den | BOSS, 2 phases (50 %) | claw combo cone, pounce line, tail sweep circle, roar (slow + fear knock-back), ph 2: leap chain ×3 | new tiger (white-browed, stripes by shader) |
| existing | 竹靈, 青狐, 石蟾 | forestEdge (竹靈/青狐), bamboo, shrineWood, lake | as today | | |

Populations (`zonePop` caps): forestEdge 5 (zhuling 3, qinghu 2, yezhu 1 at Lv ≥ 2), forestW 10 (huilang 4, yezhu 2,
qinghu 2, mozhu 2 at night), forestDeep 8 (huilang 3, mozhu 3, gumu 1.2, max 2), shrineWood 6 (huilang 2, zhuling 2,
qinghu 2), bamboo 8 (unchanged mix), lake 4, den: boss only (+2 huilang adds at phase 2).
Tuning for forest zones: `leash 26`, `giveUp 30`, respawn 45 s (kills keep the trail clear for a while), `minSpawnDist`
22 m, aggro radii as types; global `maxActive` 40, `activeRange` 80 → typically 12-18 live near the player, ≤ 8 aggro'd
at once (hard cap: new aggro beyond 8 is deferred). Packs spawn as a unit within 6 m. Night (tod < 5.5 or > 19.5): +1 lv,
aggro radius × 1.3, mozhu enabled in forestW, elite chance 0.06 → 0.1.
Drops (mortal economy, granted by L on `enemyKilled`): coins 1-4 文 (boss 60), 艾草 15 %, materials 25 %: 狼牙 (huilang),
山豬皮 (yezhu), 蛛絲 (mozhu), 古木心 (gumu, 100 %), 虎骨 (boss, 100 %) — new `ITEMS` (`mat`, sell 6/8/8/20/60),
pawn and smith buy them; 回春堂 trades 2 艾草 → 金創散 (exists). Sect members keep stones as today.
Boss: arena from zone `den.arena` (y 14), respawn 300 s, banner 「白額山君」 「虎嘯山林」.

---

## 9. Performance budgets (binding; measure with `tools/perf.mjs`)

Re-baseline after lane W: `.perf/route-W.json` (views updated by W: `gate` → `tianti` (camp (−66,−158) looking NE up the
stairs, cam [0.9, .12, 9]), `townVista` → `huiwang` (L2 (32,−150), yaw π, cam [π, −.12, 8]), `gateVista` kept (望鎮台);
B adds `forest` (trail at (−160,−276), yaw −1.4, cam [−1.4, −.05, 8], 6 enemies), `forestNight` (same, tod 22),
`tiantiMid` (L5, yaw 0, cam [0, .05, 8]), `plaza` (selection: 12 figures, ring, stele; (0,−30) yaw 0), `den`.

| item | budget (quality med unless noted) |
|-|-|
| existing views after W | draws +≤ 2, tris +≤ 3 %, swMs within ±5 % of `route-W` (B/L must not regress them) |
| W itself vs `.perf/town.json` | `spawn`, `hall`, `rim`, `lake`, `night`, `aerial`: swMs ≤ +8 % (more distant terrain relief is expected); town views ±5 % |
| forest views | draws ≤ 300, tris ≤ 3.2 M, swMs ≤ 1.15 × `bamboo med` of `.perf/town.json` (3418 → ≤ 3930); trees pass ≤ 45 % of the frame |
| trees | `TREE_CAP` 2600; forest density as 2.7; tree instances in any forest view ≤ 1400 (LOD cards beyond 60 m) |
| undergrowth (B) | 1 draw (+ 0 shadow), ≤ 3500 instances within 70 m (40 m at low), ≤ 120 k tris drawn, fade 50-70 m, CPU rebuild ≤ 0.15 ms when the camera moves 8 m (cell hash, no per-frame allocation) |
| monsters | ≤ 18 live within 80 m, ≤ 8 aggro'd; enemies logic ≤ 0.35 ms / step in the `forest` view |
| stairs (B) | static mesh ≤ 160 k tris total, ≤ 10 draws in any view (+1 markers, +1 barriers); lights ≤ 80 (halos instanced) / ≤ 30 with pools; colliders ≤ 450, ground prims via one fn with bbox early-out; build ≤ 150 ms |
| route figures | **replaced by figures.md §9** (v2 rig: ≤ 24 drawn, 2 draws body + outline via `WEBGL_multi_draw`, near ≤ 3.4 k / mid ≤ 1.2 k / far ≤ 450 tris, ≤ 6 near, ≤ 80 k figure tris per frame); folk fallback as before: ≤ 900 tris each, 1 draw + 1 outline |
| rivals | ≤ 3 active (one landing); AI ≤ 0.02 ms / rival / step; VFX through `XX.fx` within its caps (particles 3000 total) |
| plaza / selection view | ≤ `hall med` + 25 draws, ≤ +250 k tris; ceremony FX ≤ 400 particles |
| barriers | 1 instanced draw for all curtains in view (additive), only landings within 120 m |
| JS / GC | no per-frame allocation in any new tick (heapKB / typed per frame unchanged vs `route-W`) |

---

## 10. Implementation split

### Lane W — world (first, alone)

Owns: `src/xx/05-world-early.js`, `src/xx/30-world.js`, `src/engine.html` (`[XX world]` edits only: TREE_CAP, tint 5,
flyTop, trail look, waterfall height check), minimal data-side edits in `src/xx/40-arch.js` (barrier heads of removed
stairs, nothing visual), `src/xx/45-town.js` (only: `yunshang` y special case → ground), `tools/perf.mjs` (views `tianti`,
`huiwang`), `docs/modules/world.md` (rewrite Layout / Sites / Zones tables; link here).
Delivers: everything in §2, `XX.world.route` data + helpers (2.4, 2.8, 2.9, 2.10), crate / 雲裳 / sectGate data moves,
acceptance 2.11, `.perf/route-W.json`, `.shots/route-W/`. Until B lands, the generic arch builder meshes the `tianti`
path (0.5 m treads from `hAt`) and the old gate builder draws the 山門 at its new site — the game must be fully walkable
and error-free at the end of W.

### Lane B — build (after W, parallel with L)

Owns: new `src/xx/47-route-build.js`; `src/xx/40-arch.js` (tianti skip, new 山門 look, 半山亭, 寒潭觀景台);
`src/xx/45-town.js` (only `XX.town.folkKit` export + 望鎮台 rift parapet); `src/xx/35-atmo.js` (forest mood, wisp spacing,
fireflies, god rays); `tools/perf.mjs` (views `forest`, `forestNight`, `tiantiMid`, `plaza`, `den`).
Delivers: §3.1, §3.2 visuals + colliders, §4.1 figure batch (`XX.route.fig`), §5.1-5.2 props, forest dressing
(undergrowth, landmarks: 西柵門, 林口 牌坊 + stele, 古樟 ribbons + roots, 獵戶棚 + campfire, 墨潭 stone tortoise stele,
虎嘯岩 rock arch + bones + clawed trees, 鷹嘴脊 rope rail posts, mushroom rings, fallen logs with colliders), camp props,
6.3 mood. Emits `routeBuildReady` once everything exists.

### Lane L — life (after W, parallel with B)

Owns: new `src/xx/87-route-life.js`; `src/xx/70-enemies.js` (forest types, pops, night, den boss); `src/xx/60-combat.js`
(6.4 hooks only); `src/xx/85-town-life.js` (MAIN text, `joinSect` rewards, 雲裳 dialogue → camp registration, crate text,
jobs `at`, spawns `shrine`/`camp`, rumours, drops/items); `src/xx/80-hud.js` (6.2); `src/xx/50-player.js` only if the
flight toast needs a hook.
Delivers: §3.3, §4.2-4.4, §5.3-5.4, §6, §7, §8; updated e2e flows (§11).

### B ↔ L contract (`XX.route`, created by W in 05 as a plain object; owners extend with `Object.assign`, never replace)

```
XX.route.world            = XX.world.route (W, static)                    // stair, landings, plaza, forest, helpers
XX.route.build = {        // B
  ready: bool,
  setBarrier(id, open, instant), barrierOpen(id) -> bool,                 // ids 'L1'…'L10' (L10 = 山門 curtain)
  fig: { add(spec) -> id, set(id, fields), remove(id), count },           // §4.1 spec
  stele: { glow(el, k) }, ring: { x, z, r, y, active(on) },
  fx: { yield(x, y, z), barrierBreak(id), pillar(x, z, el), petals(x, z), bell() },
  lights: [...]                                                            // stair lanterns (read-only)
}
XX.route.life = {         // L
  stage() -> 'none'|'forest'|'camp'|'climb'|'plaza'|'done',
  cleared(id) -> bool, clearedCount(), duel() -> null | {landing, rivals[]}, trial() -> null | 'root'|'heart'|'duel'|'rite',
  debugClear(id|'all'), debugStage(stage)                                  // tests
}
Events: 'routeBuildReady' (B) · 'routeStage'(stage, prev) · 'landingEnter'(id) · 'duelStart'(id) · 'rivalYield'(e)
        · 'landingCleared'(id) · 'rivalWin'(id) · 'barrierChanged'(id, open) (B) · 'trial'(name, 'start'|'done', result)
        · 'selectionDone' · existing 'joinSect'
```
Ordering: L never assumes B is present (guards every call; barriers then exist only as L's own invisible colliders,
registered by L if `!XX.route.build.ready` 2 s after `ready`, and removed when B arrives). B never decides state: it shows
closed barriers and idle figures until L calls it.

---

## 11. Tests to keep / update (all lanes, final integration)

1. `node build.mjs`; `node tools/shot.mjs` → `[shot] OK`, loop alive; `#dev` → demo island, no errors.
2. Full prologue flow (update `/tmp/claude-0/s/328128479500/scratchpad/fin2/sx.json`): new game → town stages 0-7 (crate
   at 林口) → 薦書 → west gate → main trail with the BOT fighting (or `XX.enemySys` spawner on) → camp registration →
   each landing (BOT duel; `debugClear` allowed only for L6-L10 in the fast variant) → gate → three trials → ceremony →
   `joinSect`, flight allowed, respawn `sect`.
3. Building actions flow (`sb.json`) unchanged and passing.
4. Old saves: synthesize the five kinds of 6.5 (incl. a pre-town save with `pos` on the old terrace y 40, a mid-prologue
   town save, a `main 8` save standing on the old gate plaza); each loads, lands on solid ground at the expected place,
   correct stage, no errors.
5. Death: forest death → respawn home / temple / shrine / camp per state; rival loss → back to the last cleared landing,
   rivals reset; duel loss → ring edge.
6. 跳過序章 → sect member on the plaza (y ≈ 150), all barriers open, flight works, maple / north / tomb reachable.
7. Flight cannot start as a mortal (all stages), works after joining.
8. Perf: §9 table, report `.perf/route-B.json`, `.perf/route-L.json`, final `.perf/route.json`.
9. Screenshots for review: `.shots/route/` — town looking north at the stairway, forest trail (day / night), isthmus,
   den boss, camp, each landing fight (L1, L6 trio, L10 named phase 2), cloud crossing at L5, view down from L9, the gate
   opening, the three trials, ceremony card.

## 12. As shipped — lane W (world)

This section overrides §2 where they differ. All y are final (lifted) world y.

### 12.1 Geography
- Lift `LIFT = 110` m by mask `liftM` (`W.route.liftAt(x,z)` → 0…110). Low set = lake/creek/bamboo polygon `WL` (vertices
  tweaked) ∪ everything south of the rift ∪ cold-pool pit r 46. Cliff band 14 m (5.5 m near 雲夢飛瀑). The abyss floor is
  never lifted (weight `ss(FLOOR+1, FLOOR+24, h0)`).
- 雲隙 rift: polyline x −140 … 150 at z ≈ −186, half-width 8 + noise, lip 3.3. It skips the town shelf, so the town's terrain
  is byte-identical to the pre-route bake (0 of 5285 town cells differ).
- Extra land blobs (N_BLOB1 = 11): forest west lobe (−150,−292,60), (−205,−264,52), (−250,−218,40), (−258,−172,26),
  (−282,−246,24), (−112,−320,40), town connector (−92,−258,26), isthmus north shoulder (−230,−136,28).
- 鷹嘴脊 isthmus: the only land link from forest to the creek / bamboo lowland. The flood test disc is at (−247,−160)
  (not (−256,−176)).
- Stair face: the rectangle x −62…64, z −200…−52 uses its own height field. Rungs (legs, corner pads, foot, forecourt) are
  flat with hard edges. Between rungs the rock is `max(hi − 6.5, lo + 10) + .6·N2`; above the top rung `lo + 9.5 + .7·N2`.
  No rung is ever reachable from another except by the stair (flood-tested at jump reach 3.7 and 4.1).

### 12.2 千級天梯 (W.route.stair)
- Corners `K = [[-44,-166],[43,-150],[-48,-120],[48,-104],[-43,-76],[0,-56]]`. FOOT_Y 8, TOP_Y 150, STEPS 1000,
  RISE .142, w 7, len 431.8 m.
- Leg runs (m/step) are .3338, .2718, .2732, .2722 and .29.
- Corner 1 is merged into L2 and corner 5 into L9. t2 is a turning pad at step 428, (−48,−120), y 68.78. t3 is a turning pad
  at step 674, (48,−104), y 103.71; it holds the 半山亭 pavilion and has a 6 m bulge.
- Landings: L1…L10 at steps 100…1000 step 100 apart (y = 8 + .142·k). They are flat rect pads in `W.pads`
  (`rect:{ux,uz,hl,hw}`) and in `stair.landings`. Each widens toward the north as a notch that keeps ≥ 3 m of rock to the
  next leg. L4 is 9.5 m wide, L6 12.8 m. L2 and L9 are corner landings, 17 × 14 m.
- Barriers (lane B / L) should span the upper exit of each landing with half-width `w/2 + 1.1 = 4.6`. A barrier at any of
  L1…L10 cuts the route (flood_barrierL*.png).
- `posAt(s)` gives `{x,z,y,yaw,leg}` at arc length s. `stepAt(k)` gives the tread k record; it returns a shared object, so
  copy it if you keep it.
- The tianti is NOT in `W.stairs`. The generic arch stair builder rounds the corners into the rock, so lane B must build the
  1000 treads from `W.route.stair`. Until then the terrain carries the exact step heights as flat rungs plus paving.

### 12.3 Sites / pads
| what | where | y |
|---|---|---|
| camp 問道坪 (safe, 雲裳 at (−66,−156)) | (−70,−158) r 12 | 8 |
| foot pad | (−42,−166) r 7 | 8 |
| forecourt | (0,−56) r 10 | 150 |
| 雲夢山門 gate site | (0,−51), yaw π, w 16, scale 1.6 | 150 |
| gate bastions (rock) | \|x\| 10.6…23, z −60.5…−44 | ≥ 163 |
| padGate rect (forecourt → gate → plaza) | x 0, z −60…−44 | 150 |
| plaza / 選拔 | (0,0) r 31 | 150 |
| 虎嘯岩 den arena | (−284,−246) r 13 | 14 |
| 墨潭 pond | (−196,−305) | water |
| 古樟 hero tree | forest trail | — |

### 12.4 Forest
- Zones: forestEdge 林口 lv 1–3, forestW 青冥林 2–5, forestDeep 古林深處 4–7, den 虎嘯岩 boss lv 8, shrineWood 溪西林 3–6.
- Trails (`trail:true`, road field .g = 1.001, rendered as packed earth): xilinRoad 西林道 370 m (town connector → isthmus),
  zhuxiRoad 竹林徑 118 m, pondPath 30 m, denPath 41 m, cratePath 17 m, and the re-routed town zhenxiRoad 鎮西道 30 m.
  Every trail has a node slope ≤ .30.
- Scatter (W.routeScatter): 374 forest trees (cap 900), tint 5 forestDark, spacing 4.2, 3 m trail clearance, canopy
  leaning over the trails. Also 古樟 plus 3 giants, 58 sparse trees on changed land, 29 face pines and 27 mossy rocks
  (stones round the den / pond). The west-lowland canopy thins out within 48 m of the 靈竹林. The bamboo grove is still
  scattered from the old zone geometry (−122,−128,r 68), so it stays as it was.
  `W.route.forestMask(x,z)` gives 0…1. Rabbits are suppressed where the mask is above .15.
- Render LOD (engine drawTrees): non-hero forestDark trees switch to cards beyond .62·nearR and to the third ring beyond
  110 m. Beyond 150 m only 58 % of them are drawn (enough to keep the mass), and they are skipped in the water reflection
  beyond 120 m.
- Scatter determinism: the shared scatter RNG stream is decided on the pre-route ground (`WD`). The hand-placed trees use it
  too, and the 靈竹林 uses its old geometry, so the old world's trees stay where they were. `keepNew` drops the ones whose
  ground moved.

### 12.5 API — `W.route` (= `XX.route.world`)
`LIFT, liftAt(x,z), unlift(x,z,y), rift, face {x0:-62,z0:-172,x1:54,z1:-52}, camp, foot, gate, forecourt,
plaza {stele, ring, elder, yunshang}, forest {zones, trail, clearings, landmarks, den, pond}, forestMask(x,z),
trailDist(x,z), isRouteLocked(x,z), stair {FOOT_Y, TOP_Y, STEPS, steps, rise, w, nodes, landings, turns, len, runs,
posAt(s), stepAt(k)}`.
Zones: camp (safe, prio 6). tianti (kind trial, rect, `noSpawn`, prio 4, never safe). `W.unsafe[]` holds `{x,z,r,on()}` holes
for lanes B/L. Face guard: if the player stands on face rock more than 2.5 m above the stair, they are sent back to the last
tread (toast 「山壁陡峭，無處攀援」, event `faceSlip`).

### 12.6 Deviations from §2
1. The landings bulge north as notches instead of 14 m on both sides; L4 and L6 are narrower. Corners moved, so t2 and t3
   are at steps 428 and 674 instead of about 439 and 681.
2. The face rock formula is as given in 12.1. The tianti is not ramp-carved: a blend band along a slanted leg made a
   walkable ramp.
3. The tianti is excluded from `W.stairs` (12.2).
4. Added an anti-climb face guard, because repeated jumps can climb any bilinear slope.
5. The rift is extended to x −140…150. There are 2 extra blobs, and xilinRoad is re-routed around the spire at (−216,−112).
6. Removed old paths: stairsMainLo/Up, gateRoad, stairsLake, bambooRoad, coldStairs and the west half of mapleRoad. Removed
   pads: landing and gatePlaza (gatePlaza is kept as a carve only).
7. 雲裳 moved to the camp in the town data (45-town y 8). Lane L must update the MAIN[8] text and handle save migration
   (old saves at lifted sect positions).
8. The lakeShore path is blocked by the 觀瀑亭 collider at (−86,−16). This existed before the route work.

## 13. As shipped — lane B (build)

Files: `src/xx/47-route-build.js` (new), `40-arch.js` (山門 / LOD pairing), `45-town.js` (`folkKit` export + 望鎮台 parapet),
`35-atmo.js` (forest mood, wisp spacing 66), `tools/perf.mjs` (views `forestNight`, `tiantiMid`, `plaza`, `den`; `forest`
was already added by W). Screenshots: `.shots/route-B/`. Perf: `.perf/route-B.json`.

### 13.1 Static geometry (arch builder `route`, meshed into arch's buffer)
- 1000 treads on the 26 flights of `W.route.stair`: riser, 3 cm bevel, three top strips (worn centre), tone jitter.
  Walkable via one stepped `gRamp` per flight (tread k top = 8 + 0.142·k exactly, matching W's carving).
- Chunks (≤ 9 stair draws in any view): core `tianti:c1/c2` (treads, walls, coping, landing paving, steles, barrier posts;
  two halves of the stairway, far 3200); per ≈ 84 m leg piece (5 pieces) a detail chunk `tianti:d*` (balustrade posts every
  2.2 m + lanterns; 160 m / 110 m at low) paired with a far LOD `tianti:f*` (rail bar + post stubs + lantern housings)
  drawn only while its detail chunk is not (`chunk.farOf`, added to `archDraw`); `tianti:pads` (the 4 corner pads, all
  detail) and `tianti:fc` (forecourt rail + wall).
- Lanterns every 14 m alternating sides (skipped near barriers), records in `XX.route.build.lights`.
- Landings: paving with kerb, a carved 雲紋 medallion; steles 「第一百級」…「第九百級」 (arch plaque atlas); riser numerals
  every 50 steps (「五十」…「九百五十」) from B's own canvas atlas (marker pass); forecourt floor 「千級」 + medallion.
- Corner pads L2 / L9 / t2 / t3: paving, rim walls, balustrades, 2 lanterns, benches on t2 / t3.
- Foot 牌坊 「天梯」 / back 「回頭是岸」; camp: 2 tents, registration table + 名冊, pennant 「雲夢宗開山收徒」, campfire
  (light, embers) at (−70.4,−151.6) with 4 seats (moved off the `tianti` perf camera), weapon rack, bags;
  西柵門 (−70.4,−246.2) with palisade; 林口 wooden 牌坊 「青冥林」 (−97.2,−254.6) + red-columned warning stele
  「林深多猛獸　日落莫入山」.
- Forest landmarks: 古樟 ribbons, roots, altar; 獵戶棚 + campfire; 墨潭 tortoise stele; 虎嘯岩 rock arch + claw marks +
  bones; 鷹嘴脊 rope-rail posts (colliders); ≤ 9 fallen logs (colliders + walkable tops); 2 mushroom rings (glow).
- 山門 (40-arch `buildGrandGate`): threshold platform 22 × 4.2, splayed 八字牆, stone lions at (±8.4, −54.2), guardian plinths
  at (±6, −53) top y 150.32, stone lanterns ±11.6, gate body ×1.5 with plaque 「雲夢宗」.
- Plaza: 測靈碑 (lotus base, 5 rune bands 金木水火土 top→bottom, 「測靈」), 比武台 (32-gon wall, 太極 floor, N/S step flights,
  circle ground prim + collider, 4 「比武」 banners), elder table at (0, elder.z − 2.2), 問心台, 12 「雲夢收徒」 banners,
  寒潭觀景台 balustrade arc at (−33, 104).
- 45-town: 望鎮台 rift parapet (balustrade at z ≈ −197.85 + colliders) so nobody walks into the 雲隙.

### 13.2 Dynamic passes
| pass | hook | what |
|-|-|-|
| `route:markers` | `XX.draw` | carved text quads (alpha-tested atlas, polygon offset), ≤ 60 m |
| `route:fig` | `XX.draw` | figure batch, body + ink outline (2 draws), no reflection |
| `route:under` | `XX.draw` | undergrowth (fern / bush / grass tufts, 14-24 tris), 1 draw |
| `route:fx` | `XX.drawFxLate` | blob shadows (multiply, 1 draw) + all additive FX (1 draw): curtains, ropes, post glows, ring glow, stele bands, pillars, flashes, god rays (≤ 12, day, q ≥ med), fireflies (night), mushroom glow, campfire glow |

### 13.3 API as shipped (`XX.route.build`)
```
ready, cfg, stats, lights[], crowd{name: figId}, barriers{id: rec}, layout
setBarrier(id, open, instant) -> bool    // closed by default; open: curtain tears from the centre (0.9 s), rope drops, chime
barrierOpen(id) -> bool
fig: { add(spec) -> id, set(id, fields) -> bool, remove(id) -> bool, get(id), count, ANIM }
stele: { glow(el|index|'all', k), pos }  // rising past 0.5 also raises a light pillar from the stele
ring: { x, z, r, y, active(on) }
fx: { yield(x,y,z), barrierBreak(id), pillar(x, z, el), petals(x, z), bell() }
events: 'routeBuildReady'(build) once at boot, 'barrierChanged'(id, open)
```
Figure spec/fields `{look, x, y, z, yaw, anim, animT, scale, glow:[r,g,b,a]|null, hit, alpha, vis, head, c1, c2}`.
`y` omitted on add → ground. `anim` = name or id (town 0-17 + 18 guard … 32 cheer2); changing `anim` resets `animT` to 0
and `animT` auto-advances (L may also set it every frame). Attacks (atk1, atk2, atk3, leapSlam, throw): windup 0-0.6 s,
strike 0.6-0.75 s, recover 0.75-1.1 s. `hit` decays ×4/s; `alpha` < 1 = screen-door fade.
Look tokens: the town tokens plus `sword, sabre, spear (held level), staff, fan, daggers2, flyingSword, sheath, topknot,
headband, veil, mask, monkCap, robe, sect, old (= oldman)`; extra colours `lilac, silver, gold, red, green, purple,
crimson` (first colour token = robe, second = trim).
Crowd (B): `disciple0-7` (plaza files at x ±22), `cand0-2` (by the stele), `campA-C` (camp), `guardL/R` (山門 plinths,
`guard`, switch to `bowFist` when `L10` opens).

### 13.4 Deviations
1. Barrier fallback: if `XX.route.life` does not exist 2.5 s after `routeBuildReady`, B opens every barrier (instant) so
   the climb can never be blocked without lane L (`build.fallbackOpen = true`).
2. The 太極 floor, stele and ring are arch geometry; the ring glow / bands / pillars are FX instances, not lights.
3. Figure mesh is the folk mesh + item variants in one buffer (1916 tris incl. every hidden variant; hidden parts collapse
   in the VS). Outline = back-facing expanded hull by normal test (no cull-state change).
4. Fireflies and god rays are FX instances (not engine particles); campfire embers use engine particles (≤ 4/s).
5. Forest mood: fog ×1.8, mist ×1.6, sun ×0.8, ambient slightly blue-green; no extra horizon darkening.
6. Grass of the engine shows through the middle of some flights (W's grass mask in 30-world `XX_mask` does not exclude
   the stair band) — open item for W.

## 13. As shipped — lane L (life: `87-route-life.js`, `70-enemies.js`, `60-combat.js` §6.4, `85-town-life.js`, `80-hud.js`)

### 13.1 Route state, stages, quest
- Save key `route` = §6.5 schema (`notes.el` counts skill elements for the 靈根; `notes.mig` / `notes.collapse` /
  `notes.posFix` record the migration). It is written only once a save exists, so the title still offers only "new game".
- Stages: `none` → `forest` (town `main` reaches 8) → `camp` (inside the 問道坪, r ≈ 13) → `climb` (雲裳 registration:
  `XX.route.life.register()` takes the 薦書, gives 問道牌, respawn `camp`) → `plaza` (L10 cleared and the player passes
  z > −48 at the top) → `done` (`joinSect`). 85 `quest()` delegates MAIN[8] to `XX.route.life.quest()`.
- Trail marker: the chain 鎮西道 → 西林道 → (石龕) → 竹林徑 → 問道坪 (78 nodes, 603 m). The marker is 60 m ahead of
  the player's projection. When the player is more than 40 m off the trail it points to the nearest trail point.
- Shrine 溪畔石龕: the first visit within 8 m makes it the respawn point (`shrine`, death button 「回石龕」). `camp` gives
  「回問道坪」.
- Flight: `XX.flags.flight = joined` at load, at `begin()` and at `joinSect`. Each tick a mortal is forced to
  `flight = false` and `P.fly = false`. Space in the air after the double jump shows the toast 「凡人之身，尚不能御劍。」.

### 13.2 Rivals
- Entities are 70's `figure()` objects (drawn by 70's new `human` primitive model through `XX.enemySys.figures`, or by
  lane B's `XX.route.build.fig` when it is ready). They are pushed into `XX.enemies` plus a targets provider, with
  `rival, title, noKill, onYield, onHit`. Roster, names, lines and kits follow §4.4.
- Stats come from `enemySys.stats({hp:1,atk:1,def:1,mdef:1}, lv)`: hp × 1.7, def × 1.1. The named rival has
  **hp × 2.2** (spec 4.5; see the balance table) and atk × 1.25, sa 1, boss bar via `bossStart` / `rivalBoss`.
  慧明 has hp × .7.
- AI: guard → challenge (1.2 s, bow, banner 「第N百級」 + title/name) → duel (approach / strafe, attack token 1, or 2
  for the trio) → windup / strike / recover through `C.enemyStrike` (wind-ups ≥ .6 s; the named rival's phase 2 is
  × .8) → yield (kneel, walk aside, sit; despawn at 60 m). Rivals dodge 25 % of skill casts (cd 4 s), sword users
  block for 1 s (60 % heal-back, broken by ≥ 12 % hits), and non-named rivals are staggered by ≥ 12 % hits.
  - `mo` uses 金鐘罩 (shield 15 %) once at ≤ 85 % hp and 回春 (+20 %) once at ≤ 50 %.
  - `mu` uses 影步: a smoke tell, a blink behind the player, then a cone.
  - Phase 2 of `sw` (≤ 50 %) adds 萬劍 (three delayed circles r 2.5 at the player) and phantom lines every 4 s.
- Positions are clamped to the landing's rect pad (`W._int.RPADS`, .6 m inside); L10 uses the forecourt circle.
- Checkpoint: the duel starts when the player stands on the first uncleared landing. Rivals spawn when the player is
  within 90 m. The duel resets after the player moves more than arenaR + 4 m (+2 m on corner landings) from the landing
  centre or 6 m vertically; rivals then heal 35 %/s.
- Loss: `C.deathGuard` → rivals freeze (invuln 3 s), fade, then `back` of the last cleared landing (or the foot) at
  60 % hp / mp. Rivals reset, toast 「技不如人，退回第N百級……調息再戰。」 and a win bark. A landing won during the fade
  is kept.
- Win: `landingCleared`, barrier opens, banner 「勝」 + 「…認輸」, exp `expToNext(lv) × .22` per rival (named × .7), and
  `pill_12` on the first clear of L5 and L10. L10 shows 「山門已開」.
- Barriers: `XX.route.build.setBarrier` whenever it exists (B's colliders exist before `ready`). Without lane B, L
  uses its own invisible oriented-box colliders (top y + 7). After `routeBuildReady` the state is re-applied.
- Post-join: two sparring disciples on L5 and on L9 (ambient figures, looped slash / thrust).

### 13.3 選拔
- Plaza figures (elder 玄松長老, 雲裳; candidates + ring watchers only when B's `crowd` has none) and interactables are
  up while `stage === 'plaza'`. 雲裳's intro dialog opens on arrival.
- Trials run in order: 測靈根 → 問心 → 比武. Each refuses until the earlier one is done, and the tracker points at the
  next one.
- 測靈根: F at the stele, then stand 2.5 s (a channel that is cancelled by moving more than 1.8 m; the prompt shows
  ▰▱). The root comes from the most-used skill element (needs ≥ 3 casts; the table maps 冰→水, 雷→火, 毒→木,
  佛→土), otherwise from the highest stat. The reward is +1 skill point and B `stele.glow(el,1)` (else an FX pillar).
- 問心: three questions. The majority wins and ties go to the earliest answer. The passive goes through
  `C.modSources`: 仁 `hpRegen +5`, 勇 `crit +3`, 智 `cdr +3`.
- 比武: 林岫, lv max(11, plv + 1), hp 3 × base, atk × .85, kit `jn` + 飛劍 / 劍環. `W.unsafe` holds the ring disc
  (r + 1) while the duel runs. She yields at 0 hp or when knocked out of the ring (> r + .2). A player who leaves the
  dais has 5 s to return, else the bout is void. A loss puts the player at the ring edge with 60 % hp (「再來。」).
- Rite: 雲裳 → `XX.ui.cards(['雲夢收徒', '<名> 靈根X 心性Y', '自今日起 入雲夢外門'])`, B `fx.bell / pillar /
  petals` (else XX.fx), candidates bow, then `joinSect()`: +3 skill points, +50 靈石, 薦書 and 問道牌 taken, flight on,
  toast 「御劍：空中再按 Space 御劍飛行」, route `done`.

### 13.4 Migrations (run at module load + `onReady`; verified by reloading crafted saves)
| save | result |
|-|-|
| pre-town (no `town`, lv 8, pos on the old terrace (0,−20) y 40) | route done, 10 cleared, pos y → 150, flight on, zone sect |
| mortal main 5 standing on the old stair (4,−120) | route none, pos → town square (0,−222) |
| mortal main 8 with letter at the old gate (0,−174) | route forest, pos → 望鎮台 (0,−201) facing north, toast 「舊山道已崩塌，須取道青冥林。」 |
| joined (main 9) on the old plaza (−37,−3) y 40 | route done, pos y 150 |
| mortal main 3 in town | kept |
| 跳過序章 | route done, all barriers open, flight on, sect spawn |

### 13.5 Forest monsters (70-enemies)
- New types: 灰狼 `huilang`, 山豬 `yezhu`, 墨蛛 `mozhu`, 古木精 `gumu`, and the boss 白額山君 `shanjun`. The boss is
  **hp 5.5, def 1.1** (it was 13 / 1.3 in the first cut, which gave a TTK of more than 180 s at lv 9).
- New models: greywolf, boar, spider, treant, tiger, and `human` (used for rivals and plaza people).
- Populations, night rules and per-zone tuning follow §8. The aggro cap of 8 is verified. No spawns on the tianti.
- Drops (85): forest kills pay 1–4 文 (boss 60), 艾草 15 %, materials 25 % (古木心 and 虎骨 100 %). 古林深處 and
  虎嘯岩 also pay.

### 13.6 Balance (scripted bots, `RBOT` = melee + Q/E skills on cooldown, dodge on telegraphs)
Player at the landing's top rival level. TTK in s / minimum hp % / damage taken:

| landing | rivals (lv) | dodge bot | no-dodge bot |
|-|-|-|-|
| L1 | 石小虎 3 | 16 s / 100 % | 16 s / 62 % |
| L2 | 柳三刀 4 | 22 s / 100 % | 16 s / 65 % |
| L3 | 靜音 5 | 46 s / 100 % | 32 s / 45 % |
| L4 | 趙大 5 + 趙二 6 | 50 s / 87 % | 44 s / **lost once** |
| L5 | 夜梟 7 | 31 s / 97 % | 24 s / 14 % |
| L6 | 青城三秀 7/7/8 | 72 s / 93 % | 58 s / **lost once** |
| L7 | 藍鳳兒 9 | 25 s / 100 % | 23 s / 20 % |
| L8 | 鐵頭陀 10 + 慧明 9 | 77 s / 100 % | 48 s / **lost once** |
| L9 | 顧長風 11 | 34 s / 100 % | 31 s / 38 % |
| L10 | 慕容凌霄 12 (named, hp 2.2) | 96 s / 65 % | not finished in 150 s (hp 4.5): lost |

- 林岫 (lv 12, player lv 12, dodge): 63 to 76 s, no damage taken.
- 白額山君 (lv 8, player lv 9, dodge): 85 s, min 80 %.
- A player one level below the rival also clears L1–L9 with dodging.
- An idle player loses to 夜梟 (L5) at lv 2 in ≈ 20 s.

### 13.6b Perf (`tools/perf.mjs --quality med`, `.perf/route-L.json` vs `.perf/route-W.json`, SwiftShader)
| view | draws | swMs | note |
|-|-|-|-|
| hall | 210 | 1176 (+1%) | |
| bamboo | 203 | 2410 (−1%) | tris +5% |
| forest | 212 | 3236 (+33% vs pre-route) | budget ≤ 3930 OK; 24 enemies alive, 13 (day) / 14 (night) within 80 m, 0 aggro → budget ≤ 18 OK |
| stairsMid | 175 | 1416 (+40%) | mostly lane B stair geometry/props; L adds only the guard figures of the nearest landing |
| den / plaza / tiantiMid | — / 218 / — | 825 / 1254 / 1216 | new views |

### 13.7 Known gaps
- Map / minimap route glyphs (trail, landings ✓) are not added; the minimap shows the terrain only.
- Lane B's figure batch was not ready during these tests: its fig shader failed in SwiftShader (`route:init:figs`).
  Rivals were therefore drawn by 70's primitive `human` model. The B adapter (`syncFigs`) is guarded but untested
  against a live `fig`.
- 測靈根 is "press F, then stand still 2.5 s" rather than holding the key (headless input cannot hold keys reliably).

## 14. Review fixes — lanes W + B (AD1–AD17, W-1, W-2)

- **Occlusion (AD1)**: `treeFS` (engine, game mode only) and the undergrowth FS dither out fragments < ~3–5 m from the camera and inside a capsule around the camera→player segment (`uOccP` = player chest, w=1; reflections/#dev pass w=0). Undergrowth tiles skip ferns within 4.2 m of the trail.
- **Face (W-1, AD7)**: barrier colliders widened (hw = l/2 + 2.4, top +6 m; gate +.6/+8). Face guard: on the stair (d < 4.3) below the tread + 1.3 m is legal, above it slips; e6 sweep: 0 leaks at L1–L10. The face is drier / sparser (mask `faceK`), gains up to 34 pines (slope > 1.15) and lip rocks, plus two FX mist bands (FX kind 10, `FACE_BANDS`).
- **Forecourt / balconies (AD3, AD6, AD9)**: forecourt rail is a heavy parapet (piers, solid panels, coping); balconies `天門回首` (forecourt, south) and `回望` (L9). Rails on landings / pads / balconies carry tall (+3 m) camera-blocking colliders.
- **Plaza (AD4, AD5)**: 神道 paving (|x| < 4, z −46…−24) in the road field + grass cleared; disciples line it; candidates around stele / ring; 測靈碑 rebuilt (plinth, jade-grey body, crown, rune grooves); sect banners pale with vermilion text; ring 太極 muted.
- **Lights (AD8)**: arch light pools have an `upOnly` flag (PVS `aC.a` bit 2): lantern pools only light up-facing surfaces.
- **Camp / foot (AD10, AD15)**: grass thinned round the camp and the stair foot; clear circles for the 牌坊 view.
- **Den (AD16)**: 虎嘯岩 rebuilt (stacked rock pillars, tilted lintel, tiger-head crag, braziers, claw marks, bones). **Pond (AD17)**: 墨潭 moved to (−199, −309) r 12, ringed by dark firs, lily pads and reeds.
- **Figures (AD2, partial)**: fig batch uses bent normals for body parts and long robes by default; the mesh stays the low-poly town-folk rig.
- **Perf (W-2)**: `.perf/route-fix-x.json` (med) vs route-B / route-L: swMs within noise or lower on all route views (forest −19 % vs L, den −7 %, bamboo +8 % vs L but −23 % vs B); tianti draws +16 % vs B (balconies / parapets / crowd), tris +3 %. `gateVista` moved to (8, −207); new `townUp` view.

## 15. Review fixes — lane L (AD12–AD14, L-1…L-3) and final integration

- **AD12 rabbits**: `window.XX_noRabbit` (85-town-life) also refuses the 林口 / `forestEdge` circle (r 36 + 6) and, always, the
  sect plaza (r 56 round (0,0)), the 神道 and the 山門前 forecourt (|x| < 14, z −70…−20). The forest mask rule stays.
- **AD13 den HUD stack**: the tiger type carries `inArena: true` (70-enemies): `lookForPlayer` engages it only when the
  player is inside `arenaR − 1.5` (11.5 m), so the den / zone banner shows first. The HUD (80) hides an add's target frame
  while a boss bar is up (`updTarget`) and drops banners 12 vh below the boss bar (`#xhMid.boss`).
- **AD14 chip**: entities may carry `chip` (target-frame chip text, 80 `updTarget`). Landing rivals show 「競者」, the named
  rival 「天驕」, 林岫 「比武」; monsters keep 「精英」.
- **L-1 bypass**: `mortalLockCheck()` runs in `stageTick` (every .25 s, and on the first tick after `begin()`): a mortal
  (stage none…climb) standing on the stair (`stepAt.d < 6`, at tread height) more than 3 steps above the next uncleared
  landing (L1 before registration), or past the 山門 (`y > 144`, `z > −49.5`) with L10 uncleared, is teleported to the
  `back` of the last cleared landing (else the stair foot), toast 「第N關未過，結界不容越級——退回第M百級。」 /
  「未在問道坪登記名冊，不得登階——退回天梯腳。」, event `routeLockBack`. A save made there is corrected on load.
- **L-2 XP farm**: `RS.paid['<landing>:<slot>']` (saved) — each rival slot pays its yield XP once; losing on purpose still
  re-arms the rivals (they fight again) but pays nothing the second time.
- **L-3 partial win**: `duelTick` restarts the duel when the unbeaten rivals are all at guard (yielded ones are ignored);
  `resetRivals(d, false)` and a yield outside a duel give the beaten rival an `aside` spot (walks off, sits). A landing whose
  last rival yields outside a duel is cleared.
- **Integration bug found by the full playthrough**: rivals stored their roster record in `e.def`, which the same
  `Object.assign` overwrote with the defence stat — so every `e.def.*` read was undefined: the challenge banner read
  「undefined　靜音」, rivals never barked, sword users never blocked, ranged kits used the melee range. The roster record is
  now `e.rd`. With kits working, ranged rivals kited to the rim and backed the bot out of the arena (duel void); rivals now
  steer back toward the landing / ring centre when past half its radius, and the landing void distance is arenaR + 6.
  On the ring, falling off the dais (y below its top − .5) counts as off the dais (5 s to climb back, then the bout is void).

### 15.1 Verification (final integration)
- Findings flow (`fx4/t.json`, scratchpad of the integration session): AD14 chip, L-2 (3 deliberate losses on L6 pay
  756 / 0 / 0 XP), L-3 (walk off and back on L4 resumes vs 趙二; 趙大 walks aside and sits), L-1 (bypass at step 988 → L8
  back; plaza with L10 uncleared → L9 back; unregistered mortal on the stair → foot; the same save reloaded → L8 back),
  AD12 (`XX_noRabbit` areas, no live rabbit inside them), AD13 (tiger idle at r 18, engages at r 10, target frame hidden
  under the boss bar) — all PASS.
- Full playthrough (`fx4/fp.json`, one launch, 92 PASS / 0 FAIL): new game → prologue in town (real dialogs, dojo, crate,
  mid-prologue save/reload) → 族長's 薦書 → the forest trail walked node by node from the west gate (Lv 1 → 5, 17 kills,
  0 deaths, all forest zones crossed) → camp, registration → the 1000 steps walked tread by tread; each landing's duel starts
  by walking onto it and is won by the bot (L1 12 s … L10 95 s, no losses, 0 lock-backs) → through the 山門 (stage plaza) →
  測靈根 / 問心 / 比武 (林岫, 90 s, one fall off the dais) / 入門禮 → joined (+3 skill points, +50 靈石, flight) →
  sword flight → 落霞楓谷 fight (5 kills) → save / reload (level, 靈根, 心性 passive, route done, flight kept).
- No-dodge bot, player at the top rival level: every landing is won, L4 / L6 / L8 / L10 after one loss.
- Regressions: sx 69/0, f73 75/0 (one earlier run died to a wolf pack in the 靈竹林 at Lv 4: random spawns), sb 47/0,
  so 11/0, sdth 12/0, migrations (sm) all five cases as §13.4; `#dev` pristine, game mode clean.

### 15.2 Perf (`.perf/route.json`, med, three quiet runs merged)
swMs vs `.perf/pre-route.json`: spawn −40 %, hall −38 %, aerial −13 %, night −8 %, boss −4 %, maple −3 %, town −1 %,
townNight +5 %, rim +7 %, lake +8 %, bamboo +9 %, townBridge +11 %. vs `.perf/town.json` every shared view is 22–58 %
lower. Route views vs `.perf/route-fix-x.json`: forest −7 %, tianti −15 %, plaza −3 %, den −1 %, tiantiMid 0, gateTop
−2 %, stairsMid +5 %, forestNight +15 % (draws −14 %; the rabbit / firefly sets differ with the RNG stream). Draws and tris
are within ±10 % everywhere; forest 191 draws / 2.03 M tris / 2423 ms is inside the §9 budget. JS update / render ms vary
±40 % between runs on this host (the same build measured twice); no L tick allocates. The first views of every run show a
decaying heap growth (≈ 1 MB/frame falling to < 150 KB within ~3 min of boot; also in route-W / route-B first views) — not
traced to its source.

## 16. As shipped — figures (競爭者・弟子 refinement)

Rendering of every route figure moved to `46-figures.js` (`XX.figKit`); the binding spec and its as-built notes are in
[`figures.md`](figures.md) (§6 look table, "Deviations … STEP 1 / STEP 2").
- **API:** `XX.route.build.fig.add / set` take an optional `who` (roster name, `disc:i`, `cand:i`, `camp:A…C`, `guard`,
  `sect:*`); without it the look string is mapped (`figKit.LOOKSTR`) or parsed into a `tok:` look (≤ 12). 87 passes
  `who: f.who || f.name` and marks the plaza 雲裳 (`ys.who = '雲裳'`). `BLD.cfg.figRig = 'v2' | 'folk'` switches at runtime.
- **Draw:** one `xfFig` program, 2 draws per UBO batch (body + outline, `WEBGL_multi_draw`), bones / palettes in uniform
  blocks at bindings 0 / 1, face atlas on texture unit 7; 3 LODs (near ≤ 6, 12 m / 35 m).
- **Camp:** 雲裳 is mirrored from the town NPC (`XX.town.setHidden('yunshang')`) into a v2 figure while v2 is on.
- **Fallback:** folk rig (this file's §4.1 pipeline) when `figRig = 'folk'` or `figKit.ok === false`; `#dev` never
  compiles the figure program.
- Perf: see `.perf/fig.json` and figures.md "Deviations … STEP 2".

> **realms STEP 4**: rival roster levels are float P per `realms.md` §7.3 (石小虎 2.7 … 慕容凌霄 7.9); exp via `XX.realm.gain(…, 'rival')`; 林岫 P = max(8, P_player + .3); the 萬劍碑 stele (chunk `route:wanjian`) is the 劍意 悟意 site.

## Realms review fixes (2026-12-17) — stairs re-anchored
The forest delivers the player to the camp at 後天 12–14 (P ≈ 4.6–5.1). Rivals: L1 4.6, L2 4.9, L3 5.2, L4 5.3/5.5, L5 6.0,
L6 6.1/6.1/6.3, L7 6.7, L8 7.0/6.5, L9 7.4, L10 7.9 (unchanged). `RT.lowHp` .25 → .08, `RT.exp` 3 → 1.8.
