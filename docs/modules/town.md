# town — 煙雨鎮 (a mortal Jiangnan water town below the 雲夢山門)

Binding spec for three implementation lanes. **Lane A `terrain` runs first, alone.** Then **lane B `build`** and
**lane C `life`** run in parallel against the contracts in §7. Every lane appends its own "Lane X report" section at the
end of this file (what was built, verified numbers, known gaps); nobody rewrites another lane's sections.

Design reference (user's prototype): `/root/.claude/uploads/9b50b77c-d784-58c6-b74c-99c9261f1b04/f34d46e3-jiangnan-rpg-v4.html`
(「煙雨水巷・江湖村莊・功能建築版」). We port its **ideas, building programs, NPCs, actions and quest chain** into this
engine's systems. We do **not** port its renderer, its `box/rod/blob` mesher, its J/K/L dojo keys or its E key.

Current-state screenshots (before the town): `.shots/town0/gate_south.png` (gate plaza looking south: the island ends
~20 m past the plaza in the cloud sea, flanked by the spires at (−40,−196) and (44,−200)), `rim_south.png`,
`aerial_south.png`, `aerial_se.png`, `landing_dusk.png` (半山亭 y 24 looking south over the 山門: the future roofscape
sits on the horizon line under the spires).

Iron rules (repeated because they bind every lane): the per-frame loop must never throw (all work through `XX.tick` /
`XX.draw*` registries, top-level code guarded); `#dev` keeps the pristine demo (every engine edit gated on game mode,
marked `[XX town]`); keep the Claris CC BY-NC credit; all player-facing text in Traditional Chinese; existing saves
(`yunmeng.save.v1`) keep loading and keep their position; no performance regression outside the town (§6); do not
git commit or push.

---

## 0. Concept in one paragraph

煙雨鎮 lies 4.4 m below the 山門 gate plaza, on a new low shelf of the island just above the cloud sea (town level
y = 1.6, canal water y = 0, cloud top y = −12). From the 半山亭 and the 登仙階 one looks down over the 山門 onto
parallel dark-tile ridges, stepped white 馬頭牆 gables, a jade ribbon of canal with willows and two humped bridges,
lantern dots at dusk, the harbour opening onto the clouds — framed by the two gate spires. You descend the stone
**下山道** from the plaza rim (望鎮台) through the stone **牌坊「煙雨鎮」** into a canal town: the **玉帶河** runs
north→south through the middle into the **南湖** harbour and ferry; the **小西河** branch loops west round an island
block (**中洲**, with the 祠堂 and 武館). A new game starts here as a mortal in 沈家小院 and ends the prologue by
climbing back up to the 山門 to 拜入雲夢宗.

Coordinates: metres, +z = north, y up, yaw: forward = (sin yaw, cos yaw); `E` = π/2 (faces +x/east),
`W` = −π/2 (faces west), `N` = 0, `S` = π, `SE` = 0.75π (faces south-east).

---

## 1. Placement and terrain (lane A)

> **Lane A shipped** (see "Lane A report" at the end for the full API and every deviation): values below are the design;
> the few that moved are listed in the report's *Shipped deltas* table and are authoritative in `XX.world.town`.

### 1.1 Land mass

- Add three discs to `BLOBS` in `05-world-early.js`: `[0, -288, 100]`, `[-56, -240, 50]`, `[58, -246, 44]`.
  Checked offline: every building lot below has `blobSD ≤ −27` (the rim plunge starts to bite only above −26, the
  cliff at −9 ± 6), the island now ends at z ≈ −372…−385 in the south (cloud sea beyond), x ≈ −75 / +60 at the sides.
- Add elevation anchors (keep the broad shape low around the town): `[0,-288,1.6,1.6]`, `[-40,-300,1.8,1]`,
  `[36,-290,1.8,1]`, `[0,-240,2,1]`.
- Keep the gate spires (−40,−196), (44,−200), (60,−212): they frame the town from the plaza. Optionally add 2–3
  *outer* spires south of the island (z −420…−470) for the silhouette behind the harbour.

### 1.2 Town ground (new height steps)

Constants: `TOWN_Y = 1.6` (streets, quays, lots), `BED = −1.8` (canal bed), `HARBOUR_BED = −2.4` (harbour centre).

Insert into `height()` **in this order** (this order matters):

1. existing step 7 pads
2. **7b town flatten** — `w = (1 − ss(.86, 1, e)) · (1 − ss(−205, −199, z))` with superellipse
   `e = ((|x+6|/64)^4 + (|z+288|/86)^4)^(1/4)` (covers x −70…58, z −202…−374);
   `h = lerp(h, townGround(x,z), w)`. `townGround = TOWN_Y` on lots, streets, quays, pads and within 3 m of them;
   elsewhere (gardens, farm belt x < −54 and x > 38) `TOWN_Y + ≤ 0.6 m` of gentle noise. The second factor makes the
   **north scarp**: plaza level 6 at z ≥ −199, town level 1.6 at z ≤ −205 (lane B hides it behind a retaining wall).
3. existing step 8 ramps (paths / stairs; the new 下山道 and 鎮西道 are ramps)
4. **8b canals and basins** (min-carve, *after* the ramps so a quay street can never fill a canal):
   `d = min(polyDist(CANAL.pts) − CANAL.hw, |p − BASIN.c| − BASIN.r)` over all canals and basins;
   `prof(d) = d ≥ 1.2 ? +∞ : d ≤ −0.8 ? bed : lerp(bed, TOWN_Y, (d + .8) / 2)`; `h = min(h, prof(d))`.
   `bed` = BED in canals; in the harbour `lerp(HARBOUR_BED, BED, |p−c|/r)`. The water line therefore sits ≈ 0.2 m
   land-side of `hw`; lane B puts the stone revetment face exactly at `hw`.
5. existing step 9 rim, step 10 spires.

The 2 m terrain grid smears the banks; that is fine — the revetment + coping slab (lane B) cover `d ∈ [hw, hw+1.2]`.

### 1.3 Water (engine water plane y = 0 only inside `WATER` capsules)

Canal centrelines (`[x, z]`) and widths — **canonical, used by all lanes**:

| id | name | half-width `hw` | points | WATER capsule r |
|-|-|-|-|-|
| `main` | 玉帶河 | 3.5 | (16,−209) (14,−222) (8,−250) (2,−278) (−2,−302) (−5,−326) (−8,−342) | hw + 2.5 = 6 |
| `west` | 小西河 | 2.6 | (2,−270) (−22,−273) (−34,−286) (−37,−312) (−34,−332) (−21,−345) | 5.1 |

Basins: `head` 鎮口潭 (16,−209) r 4 (capsule r 7) — fed by the cascade; `harbour` 南湖 (−8,−350) r 15 (capsule r 19).
Main-canal centre x at a given z (handy table): −222: 14.0 · −230: 12.3 · −240: 10.1 · −250: 8.0 · −262: 5.4 ·
−270: 3.7 · −278: 2.0 · −290: 0.0 · −300: −1.7 · −315: −3.6 · −326: −5.0 · −342: −8.0.

- Push one capsule per segment / basin into `WATER` (13 new, 19 total). They are unrolled into GLSL (`xwWetD`), so
  lane A **measures** the terrain/water FS cost; if visible, add a bounding-box early-out for the town group inside
  `xwWetD` (engine edit, `[XX town]`, game mode only). Optional, nice: a `calm:1` flag on town capsules that scales the
  water normal ripple to ~35 % (still canals for clean reflections).
- Lotus: add an engine pond site to `XX.worldData.SITES`: `{kind:'A', x:-17, z:-353, rot:.4, along:8, across:5,
  D:1.0, seed:5.3}` (lily pads + lotus blossoms in the harbour's west bay; verify the aquatic plants appear).
- The cascade `gateS` 登仙垂瀑 becomes the canal's source: `ax:16, az:-199.5, yaw:PI, base:0, width:2.2, v0:1.4`
  (drops ~4.4 m from the 望鎮台 rim into 鎮口潭; verify it resolves with `ok:true`, otherwise give it explicit
  `x,z,top`).

### 1.4 Paths, pads, zone

New `PATHS` (all carved as ramps, paved by the road field, visible on the map):

| id | name | kind | w | points `[x, y, z]` |
|-|-|-|-|-|
| `xiashan` | 下山道 | **stairs** (arch builds the treads) | 6 | (0, 6, −197) → (0, 1.6, −211) |
| `zhenxiRoad` | 鎮西道 | ramp to the bamboo road | 3.5 | (−44,1.6,−236) (−54,2.8,−222) (−56,4.8,−204) (−55,7,−184) (−58,8,−164) |
| `zhenxi` | 鎮西街 | town street | 4 | (−9,1.6,−233.5) (−44,1.6,−236) |
| `zhenqian` | 鎮前街 | town street | 3.5 | (−10.5,1.6,−231) (−10.5,1.6,−264) |
| `zhongzhou` | 中洲橫街 | town street | 3 | (−28.8,1.6,−300) (−9.2,1.6,−300) |
| `houjie` | 後街 | town street | 3 | main offset +30.5, z −232 … −326 |
| `yudaiLane` | 玉帶巷 | lane | 3 | (14.4,1.6,−262) (30,1.6,−262) |
| `langLane` | 廊橋巷 | lane | 3 | (5.8,1.6,−300) (26,1.6,−300) |
| quays | 河岸 | generated | 3.5 (main) / 3.5 (west) | offset ±(hw+1.75) from each canal, both banks, skipping the stretches noted in §1.6 |
| `harbourQuay` | 南湖岸 | generated | 3.5 | arc r 16.75 round (−8,−350), from the east shore through north to the west shore |

Mark them `town:true`; `pathDist`, `XX_rockOk`, scatter exclusion and the road-field paving then work unchanged.
`zhenxiRoad` must keep ≥ 13 m from the spire (−40,−196) and max slope ≤ .6 (re-run the offline bake check).

New `PADS` (paved): `townSquare` 鎮口 (0,−222) r 9 y 1.6 b 4; `dojoYard` (−12.8,−290.5) r 5.5; `hallYard`
(−14.5,−315) r 4; `ferryQuay` (11,−350) r 4. `PAVE` entries in `30-world.js` for each.

New zone (safe, highest priority inside its circle):
`{ id:'town', name:'煙雨鎮', kind:'town', x:-4, z:-284, r:86, lv:[1,1], safe:true, prio:5 }`.
`W.isSafe` must be true everywhere on the town shelf and on 下山道 (verify a grid); the 鎮西道 leaves the zone at
about (−55,−210) and enters 靈竹林's circle near (−58,−175).

POIs: add `{ id:'townView', name:'望鎮台', x:0, z:-198, y:6 }` (keep `cliffEdge` 登仙台).

### 1.5 `XX.world.town` — the static layout object (lane A writes it, everyone reads it)

Lane A transcribes the tables of this document into `XX.world.town` (available at early-module time). Schema:

```js
W.town = {
  name: '煙雨鎮', y: 1.6, bed: -1.8,
  region: { cx: -6, cz: -288, rx: 64, rz: 86, n: 4, north: -205 },          // flatten superellipse + scarp line
  bbox: [-72, 60, -376, -196],                                              // x0, x1, z0, z1 (fast rejects)
  canals: [{ id, name, hw, pts: [[x, z], ...] }],                            // §1.3
  basins: [{ id, name, x, z, r }],
  bridges: [{ id, name, kind, a: [x, z], b: [x, z], w, rise, y: 1.6 }],      // §1.6 (built by lane B)
  streets: [{ id, name, w, pts: [[x, y, z], ...] }],                         // the town PATHS + generated quays
  lots: [{ id, style, x, z, yaw, w, d, floors, site? }],                     // §2.2  (w = frontage, d = depth)
  sites: [{ id, name, npc, lot, x, z, door: [x, z], icon }],                // §3.1 functional sites
  npcs: [{ id, name, title, role, site, x, z, yaw, look, anim, ambient?, walker?, route?, night?, day? }],  // §3.2
  props: [{ id, name, kind, site, x, z, yaw?, r }],                          // pickups / boards / posts (§3.3)
  willows: [[x, z], ...], boats: [{ id, kind, x, z, yaw, moored, route? }],
  spawns: { home: { x: -45.5, z: -305.5, yaw: -PI/2 }, temple: { x: -11.5, z: -221, yaw: PI*.85 } },
  lotus: { x: -17, z: -353 },
  isTown(x, z), canalDist(x, z)          // helpers: inside the shelf region; signed distance to water (<0 = water)
};
```

### 1.6 Bridges (walkable ground functions are lane B's; positions are canonical)

| id | name | over | a → b `[x, z]` | deck w | rise | kind |
|-|-|-|-|-|-|-|
| `yingxian` | 迎仙橋 | main | (5.3,−230) → (19.3,−230) | 3.2 | 1.8 | single-arch 拱橋, stepped deck |
| `yudai` | 玉帶橋 | main | (−3.6,−262) → (14.4,−262) | 3.6 | 2.8 | the iconic high single arch, 望柱 + 欄板 |
| `lang` | 廊橋 | main | (−9.2,−300) → (5.8,−300) | 3.4 | 0.5 | flat covered bridge (tile roof, 美人靠 benches) |
| `xiaoxi` | 小西橋 | west N leg | (−10,−264.5) → (−10,−278.5) | 3.0 | 1.2 | slab bridge, slight hump |
| `guijia` | 歸家橋 | west W leg | (−42.4,−300) → (−28.8,−300) | 3.0 | 1.6 | small arch |
| `pier` | 南渡口碼頭 | harbour | (12,−350) → (−1,−350) | 3.0 | — | timber pier, deck y 0.9, 3 steps up to the quay |

Quay streets are interrupted for 5 m at each bridge landing (bridges land *into* lanes, never against a façade).
Canal clearance under every bridge ≥ 1.4 m above water (the moving boat is 1.1 m tall).

### 1.7 Vegetation and masks (`30-world.js`)

- Grass = 0 on lots (+0.5 m), streets, quays, pads, the 下山道 and inside courtyards' paving; short lawn (×0.4) in
  gardens; flowers low everywhere in town except courtyard beds. Vegetable plots (props `vegPlot`, farm belts):
  grass 0, dry 0.
- No random scatter (trees, rocks, cliff boulders) inside `W.town.region` + 4 m. Hand-placed engine trees (hero):
  ginkgo gold by the temple (−21.5,−213.5) s 1.3; blossom pink in 沈家小院 (−46,−311.5) s .8, 祠堂 yard (−14.5,−320)
  s .8, (24.5,−259) s .9; a big camphor (jade broadleaf) at the 廊橋 east landing (9,−294.5) s 1.4; jade broadleaf
  behind the east back row (44,−250), (44,−276), (40,−302) and in the west (−48,−218), (−60,−290), (−62,−306);
  bamboo clumps (type 1, tint 4): (−20,−279), (−58,−278), (−60,−330), (−30,−214).
  Willows are **not** engine trees (lane B meshes them, §2.5).

### 1.8 Lane A verification

Offline (node, like the existing bake check): every lot footprint at `hAt = 1.6 ± .05`; canal centrelines ≤ −1.4;
`blobSD ≤ −24` for all lots; all new paths max slope ≤ .6; 下山道 matches (0,6,−197)→(0,1.6,−211).
In engine (`tools/shot.mjs`, `XX.debug.step` with the real controller): walk 下山道 both ways, walk 鎮西道 from the
square to 靈竹林, `waterH ≈ 0` in every canal / basin and `−1000` on the plaza; swim in 玉帶河; fall off the south
rim → cloud rescue; `W.isSafe` grid over the shelf; 50 × `W.randomPoint('bamboo')` never inside the town; zone banner
「煙雨鎮」 on entry; `#dev` unchanged. Screenshots: plaza rim looking south, aerial over the empty shelf.
Perf: **before touching anything** run
`node tools/perf.mjs --views gate,rim,aerial,lake,spawn --quality low,med --out .perf/pre-town.json`, then the same
after lane A → `.perf/town-A.json`; report the deltas (terrain/water FS cost of the extra capsules).

---

## 2. Buildings (lane B)

### 2.1 Style: 粉牆黛瓦 Jiangnan, distinct from the sect but in the same family

| | sect (arch, existing) | town (new) |
|-|-|-|
| walls | ochre / white plinths, red columns | **lime-white plaster** [.86,.85,.80] with damp-dark base band, rain streaks under copings, grey mould patches; granite plinth [.52,.52,.50] |
| roofs | glazed jade tiles [.30,.40,.42], dramatic 翼角 | **charcoal tiles** [.16,.17,.18] (reuse TILE material), gentle sag, *modest* corner upturn; ridges with 哺雞 / 紋頭 end ornaments; tile coping on every wall |
| gables | hip-and-gable | **硬山 + 馬頭牆** stepped fire walls (2–3 steps, each step capped with a tiny tile roof and an upturned 座頭) |
| timber | vermilion, painted 斗拱 | dark brown [.22,.15,.11] posts, plank shutters 門板, **lattice windows** (LATTICE material, lit at night), 美人靠 benches on balconies / bridges |
| colour accents | gold, blue-green beams | only red **lanterns**, red 春聯 strips beside doors, cloth **幌子** banners (indigo / ochre / red, one glyph), black-lacquer doors |

Same lighting model and fog as arch (it is the arch shader) so the two read as one world.

### 2.2 Lots (canonical; `w` = frontage, `d` = depth, centre `x, z`, facing `yaw`)

```js
// [id, style, x, z, face, w, d, floors, site?]      (38 structures incl. 牌坊, ferry shed and water pavilion)
['inn',    'inn',      24.7, -239.5, W, 13, 11, 2, 'inn'],     // 臨水客棧: 2 storeys, timber balcony over the quay, 披簷
['clinic', 'shop',     20.6, -251.5, W,  8,  9, 1, 'clinic'],  // 回春堂: open front, herb drawers, jade-green 幌子「藥」
['e3',     'house',    18.4, -257.75,W, 4.5, 8, 2],            // 豆腐坊 (filler shop, shutters half open)
['tea',    'tea',      17.6, -270,   W, 12, 10, 1, 'tea'],     // 聽雨茶館: big open hall, tables on the quay under a deep awning, 幌子「茶」
['e5',     'house',    14.4, -279.5, W,  6,  9, 2],
['smith',  'smith',    13.3, -287,   W,  8,  9, 1, 'smith'],   // 周記鐵匠鋪: open forge bay, chimney, anvil, glowing hearth (FLAME), 幌子「鐵」
['shop',   'shop',     10.0, -307.5, W,  9,  9, 1, 'shop'],    // 萬用雜貨鋪: counter with goods, hanging baskets, 幌子「貨」
['e9',     'house',     8.8, -315.5, W,  6,  9, 2],
['pawn',   'pawn',      8.5, -323.5, W,  9, 10, 2, 'pawn'],    // 永和當鋪: tall, grey, high iron-barred counter, big 「當」 on the wall
['e11',    'house',     5.6, -331,   W,  5,  7, 1],
['r1',     'house',    36.6, -240,   E,  9,  9, 1],            // east back row, faces 後街
['r2',     'house',    31.6, -252,   E,  9,  9, 2],
['r3',     'house',    27.7, -270,   E,  9,  9, 1],
['r4',     'house',    21.5, -306,   E,  9,  9, 2],
['r5',     'house',    19.5, -322,   E,  8,  9, 1],
['w1',     'house',    -2.1, -237,   E,  7,  9, 2],            // west bank, NW quarter (back onto 鎮前街)
['w2',     'house',    -3.7, -244.5, E,  7,  9, 1],
['w3',     'house',    -5.2, -251.5, E,  7,  9, 2],
['w4',     'house',    -5.7, -257.75,E, 4.5, 8, 2],
['board',  'escort',  -20,   -246,   E, 14, 14, 1, 'board'],   // 順水鏢局 compound: wall + 門樓, flagpoles, yard, hall at the back
['temple', 'temple',  -17,   -218,   E,  5, 4.5, 1, 'temple'], // 土地廟: ochre walls, small 硬山, incense burner in front
['n1',     'house',   -28,   -225,   S,  8,  9, 2],            // north of 鎮西街
['n2',     'house',   -38,   -227,   S,  7,  8, 1],
['wq2',    'house',   -26,   -259.8, S,  7,  8, 1],            // on the 小西河 north quay
['wq3',    'house',   -17.5, -259.8, S,  7,  8, 2],
['wq1',    'house',   -46,   -262,  SE,  8,  9, 1],
['wq4',    'house',   -40,   -247,   E,  7,  8, 1],
['dojo',   'dojo',    -16.3, -290.5, E, 13, 15, 1, 'dojo'],    // 青竹武館 (中洲): wall + 門樓 at x -8.8, open yard 8 m, 練功廳 at the back
['hall',   'hall',    -19.6, -315,   E, 14, 15, 1, 'hall'],    // 沈氏祠堂 (中洲): 門樓 + 八字牆 at x -12.1, 天井, 享堂 with open 3-bay porch
['i1',     'house',   -16.6, -329,   E,  5,  6, 1],
['home',   'court',   -51.5, -306,   E, 12, 16, 1, 'home'],    // 沈家小院: enclosure wall + gate at x -43.5, yard 7 m, main house at the back
['farm2',  'farm',    -49,   -286,   E,  9, 12, 1, 'farm2'],   // 織布人家: loom shed, cloth on poles
['farm1',  'farm',    -50,   -322,   E,  9, 11, 1, 'farm1'],   // 許家農舍: vegetable plots to the west (x -54…-64)
['farm3',  'farm',    -40,   -344,  SE,  8,  8, 1, 'farm3'],   // 河邊民居: chickens, water jars, faces the harbour
['gate',   'paifang',   0,   -214,   N,  9, 2.4, 1, 'gate'],   // 牌坊: granite 三間四柱, plaque 「煙雨鎮」 (north face) / 「雲夢山下」 (south face)
['ferry',  'ferryShed',13,   -350,   W, 4.5, 4.5, 1, 'ferry'], // 南渡口 shelter + pier
['pav',    'waterPav', -18,  -334,   S, 4.5, 4.5, 1],          // 煙波亭: square pavilion half over the harbour on stone piers
```

Checked offline: no lot overlaps another, every footprint keeps ≥ 3.5 m (a full quay) from the water except `pav`
(by design) and the dojo's back corner (exactly on the 小西河 quay edge), and `blobSD ≤ −27` everywhere.

Fillers vary deterministically by `id` hash: storey height (3.1–3.5 m ground, 2.7–3.0 upper), gable type (馬頭牆 2 or
3 steps / plain 硬山 / one 觀音兜 curved gable on `w2`), window rhythm, door type (shutters / lacquer door /
open shop), presence of a balcony (2-storey only, on the canal side), lean-to 披簷 over the ground floor, potted
plants, a laundry pole, a red lantern pair on every third house, 春聯 on every door. Fronts facing the water get
**河埠頭** stone steps down to the water every ~25 m of quay (also the swimmer's way out, §2.6).

### 2.3 Other structures (lane B)

- **望鎮台 retaining wall** along the scarp: granite wall face from (−36,−201) to (36,−201) (follow the actual scarp),
  top at plaza level 6 with a stone balustrade (gap for 下山道 x −3.5…3.5, notch for the cascade at x 14.5…17.5);
  two stone lion-less 望柱 with lanterns at the stair head. This is the vista balcony over the roofs.
- **下山道**: arch builds the steps (it is in `W.stairs`); lane B adds nothing except two red-lantern posts at the foot.
- **Quays**: revetment face at `hw` from y −1.0 to 1.65 (ashlar, STONE material p1 5 mossy), coping slab 1.2 m wide at
  1.65, mooring stones 纜石 every ~15 m, 河埠頭 steps (6 treads, −0.6 → 1.6).
- **Harbour**: stone embankment all round; on the south shore (z ≈ −366, x −26…12) the 望雲堤 balustrade overlooking
  the cloud sea; timber pier + shelter at 南渡口.
- **Bridges** (§1.6): granite; arch ring with keystone, spandrel walls, 欄板 + 望柱 (玉帶橋 with carved panels), stepped
  treads on the humped ones; 廊橋 timber with tile roof, benches and 2 lanterns.
- **Props**: well 水井 at (6,−296) (east 廊橋 landing), wash steps, laundry poles, stacked jars, baskets, carts, rice
  sacks at the shop, tea tables + stools on the tea quay, chess table, weapon racks + stone weights in the dojo yard,
  incense burner at the temple and a big bronze one in the 祠堂 yard, 告示牌 at the 鏢局 (prop `noticeboard`),
  vegetable plots (low leafy rows), chicken coop, loom, drying cloth, flag poles with 「鏢」 pennants.
- **Signboards / plaques**: 煙雨鎮, 雲夢山下, 沈氏祠堂, 青竹武館, 順水鏢局, 臨水客棧, 周記鐵匠鋪, 回春堂, 萬用雜貨鋪,
  聽雨茶館, 永和當鋪, 土地廟, 南渡口; 幌子 glyphs 酒 茶 藥 鐵 貨 當 鏢. Needs the plaque atlas enlarged (§2.7).

### 2.4 Lights and time of day

Red hanging lanterns (arch `hangLantern`) under eaves of every functional building (pair), every third filler, both
ends of each bridge, the 牌坊, the pier, and on timber posts along the quays every ~10 m on the land side
(≈ 80 lights total). Register each with `kit.light(...)` → they follow `XX.atmo.lamp`, get arch halos and pools
for free. Only ≤ 40 of them pool (`pool:false` on the minor ones). Lattice windows lit at night (existing LATTICE
behaviour). The forge hearth is always lit (FLAME). Lantern reflections in the still canals come from the engine
reflection pass (shell chunks flagged `refl`).

### 2.5 Willows, boats, mist (lane B)

- **Willows** (≈ 20, meshed, WILLOW material: trunk + ~36 hanging leaf strands that sway in the VS, lacy discard in
  the FS, back-lit translucency): east bank (15.5,−236) (12.8,−248) (6.1,−280) (4.1,−292) (0.6,−316); west bank
  (5.3,−242) (2.7,−254) (−3.1,−282) (−7.4,−310) (−9.2,−324); 小西河 (−4,−267.8) (−18,−268.3) (−16,−276.4) (−2,−275)
  (−31.2,−292) (−32,−322) (−39.4,−290) (−39.6,−318); harbour (−20,−340) (4,−341) (−12,−365.5). Each leans slightly
  towards the water. Keep 1 m clear of quay walking lines where possible; trunk = collider r .35.
- **Boats** (烏篷船 black-awning sampans, 5): moored (7.2,−246) yaw ≈ canal, (−5.8,−318), at the pier (−2,−353),
  fisherman's sampan in the lotus (−17,−352); one **moving** boat on the loop harbour → 小西河 → junction (2,−270) →
  玉帶河 south → harbour at 1.2 m/s with a poling 艄公. Moored boats bob (FLOAT material in the arch VS); the moving
  boat is an instance of the folk renderer (§3.4).
- **River mist** (optional, quality ≥ med): 6–10 large soft alpha cards at y 0.5–4 over the canals and harbour,
  thicker at dawn / the `mist` preset, fading near the camera; one instanced draw in `drawFxLate`.
- **煙雨 drizzle** (optional stretch, off by default `XX.town.cfg.drizzle=false`, auto-on only with the `mist` preset):
  thin streak particles in a 30 m box around the camera while inside the town; one instanced draw; ≤ 1500 streaks.

### 2.6 Collision and walkable surfaces

- `XX.colliders` (tag `town:1`): one or two oriented boxes per building body (porches under the 披簷 stay walkable
  1.2 m deep; shops: counter line), compound walls as wall segments, columns of open halls, willow trunks, lantern
  posts, wells, tables, the 牌坊 piers, balustrades on bridges / 望鎮台 / 望雲堤. **No colliders along quay edges**
  (one can fall into a canal) — but 河埠頭 steps every ≤ 25 m guarantee a way out (verify: from any canal point a
  swimmer reaches steps within 15 m and climbs out).
- One `XX.groundFns` entry `town:ground` with a `W.town.bbox` early-out: bridge decks (parabolic `rise`), stepped
  bridge treads, 河埠頭 steps, raised floors / porches (0.3–0.45 m plinths), the pier (0.9), the 祠堂 platform steps.
- Budget: ≤ 350 colliders, ≤ 220 ground primitives.

### 2.7 Implementation: new module `src/xx/45-town.js` on top of the arch pipeline (decision)

Rationale: arch already has the mesher, the shader (fog, shadows, AO, tile / stone / lattice / glow / cloth
materials), one-buffer chunking with frustum + distance culling, the early-Z occluder pass, the reflection flag,
halos, light pools and contact shadows. Re-using all of it costs nothing per frame; a second renderer would.

Lane B may change `40-arch.js` **only additively**:

1. `XX.arch.addBuilder(label, fn)` — callable at module load; `buildAll` runs registered builders after arch's own
   content (each in `safeBuild`) and before `endChunk()`. `fn(kit)`.
2. `XX.arch.kit` — the mesher API: `sub, toW, V, face, box, lathe, cyl, sweep, rectPoly, ngon, polyInfo, offsetPoly,
   band, polyTop, roofSkirt, xieshan, hipRoof, column, hangLantern, stoneLantern, balustrade, stepsBlock, platform,
   plaque, banner, latticeWalls, beginChunk, endChunk, style, col, mat, emis, ao, colBox, colCircle, gRamp, gBox,
   gCirc, light, blob, plaqueId, C, M, rnd(), H` plus `groundTarget(list|null)` (redirect `gRamp/gBox/gCirc` into the
   builder's own list) and `groundEval(list, x, z, curY)`.
3. New materials (VS/FS branches): `PLASTER 14` (lime wash, damp base band from `vUV.y`, streaks, mould; albedo
   capped ≈ .86 so bloom never clips it), `WILLOW 15` (sway + lacy discard + translucency), `FLOAT 16` (bob ±3 cm and
   roll ±1.5° from `uTime` + position).
4. Plaque atlas 3 × 4 → **4 × 8 cells** (arch already wants 13 names; the town adds 13 plaques + 7 幌子 glyphs).
5. `MAXV` 520 k → 680 k (CPU copy is freed after upload). Chunk options `farLow` (far distance at quality low) and
   lights `pool:false`.
6. Arch's own output must stay byte-for-byte equivalent (same tris / chunks / lights for the sect — compare
   `XX.arch.stats` before / after).

Chunking: **6 cells × 2 chunks** = 12 town chunks, named `town:<cell>:shell|detail`:

| cell | contents |
|-|-|
| `north` | 望鎮台 wall, 牌坊, square, temple, 鏢局, NW fillers, 迎仙橋, 鎮口潭 |
| `eastN` | inn … tea, e3, e5, r1–r3, 玉帶橋, east quays z > −282 |
| `isle` | 中洲: dojo, hall, i1, 煙波亭, 小西橋, 廊橋 |
| `eastS` | smith … e11, r4, r5, ferry shed, pier, well |
| `west` | home, farms, wq1, wq4, n2, 歸家橋, plots |
| `harbour` | harbour embankment, 望雲堤, moored boats, lotus props |

`shell` = walls, roofs, gables, quay walls, bridges' bulk (far 700 m, `refl:true`); `detail` = lattices, lanterns,
banners, props, willows, crops, steps (far 150 m, `farLow` 90 m, no refl). From the 登仙階 only shells draw.

### 2.8 Lane B verification

`XX.arch.stats` diff (sect unchanged), town `stats {tris, verts, chunks, colliders, ground, lights, buildMs}`;
walk test with the real controller over all 5 bridges both ways (never airborne), up/down 河埠頭 steps, swim out of
each canal; no player can enter a building body; screenshots (1280×720, quality high and med): from the 半山亭
(dawn + dusk), 望鎮台 looking down, square → 牌坊 inside, 玉帶橋 crown looking north (reflections), tea quay, 中洲
from 廊橋, harbour + cloud sea, night lanterns on the canal, aerial; `#dev` unchanged.

---

## 3. People and gameplay

### 3.1 Functional sites (from the reference, adapted)

| site | name | NPC | door / interaction point | actions (§3.5) |
|-|-|-|-|-|
| `home` | 沈家小院 (主角家) | 沈嬸 | gate (−43.5,−306) | story; 柴房 pickup; rest (free, full heal) |
| `hall` | 沈氏祠堂 | 沈族長 | gate (−12.1,−315) | main quest; 薦書 |
| `dojo` | 青竹武館 | 退隱鏢頭・秦師父 | gate (−8.8,−290.5) | combat tutorial with the real controls; spar again any time |
| `board` | 順水鏢局 | 鏢師・阿武 | gate (−13,−246), 告示牌 (−12,−250.5) | main job; repeatable delivery / hunt jobs |
| `inn` | 臨水客棧 | 許掌櫃 | (17.8,−237.5) | 歇息 (heal + advance time) · 酒菜 buff · 存檔 |
| `smith` | 周記鐵匠鋪 | 周鐵匠 | (7.4,−289) | forge / upgrade 佩刀 · 磨刀石 |
| `clinic` | 回春堂 | 葉郎中 | (14.7,−251.5) | sell low pills · trade herbs · free treatment when badly hurt |
| `shop` | 萬用雜貨鋪 | 吳貨郎 | (4.1,−306) | buy food / materials / 粗布勁裝 · buy loot |
| `tea` | 聽雨茶館 | 茶博士・阿蓮 | (11.6,−272) | 清茶 buff · rumours that pin map places |
| `pawn` | 永和當鋪 | 錢朝奉 | (2.1,−323.5) | sell loot · appraise 舊錢 · exchange 靈石 → 銅錢 |
| `temple` | 土地廟 | 廟祝・徐伯 | (−12.4,−220.4) | 上香 buff · set respawn point |
| `farm1` | 許家農舍 | 許大娘 | (−42.9,−324) | 菜畦 pickup (艾草) |
| `farm2` | 織布人家 | 林大娘 | (−41.4,−284) | 竹籃 pickup (銅錢) |
| `farm3` | 河邊民居 | 放雞的阿順 | (−36,−348) | 水缸 pickup (舊錢) |
| `gate` | 鎮口牌坊 | 守鎮民兵・老趙 | (4,−218.5) | directions, tips |
| `ferry` | 南渡口 | 老船夫 | (9,−351.2) | quest delivery · 渡船 quick travel ↔ 北碼頭 (鎮口潭 quay (11,−213)) |
| `sectGate` | 雲夢山門 | 接引弟子・雲裳 | (2.5,−160) (gate plaza, outside the town) | 拜入雲夢宗 (main quest end) |

### 3.2 NPCs (canonical ids; lane A copies into `W.town.npcs`, lane B builds bodies, lane C writes the words)

Functional (17):

| id | name / title | site | x, z, yaw | look (`look` field) | anim |
|-|-|-|-|-|-|
| `shenShen` | 沈嬸 | home | −49.5, −308, E | woman, indigo 布衫, apron, hair bun | idle / sweep |
| `elder` | 沈族長 | hall | −19, −315, E | old man, dark brown long robe, white beard, cane | idle (hands behind back) |
| `qin` | 秦師父 (退隱鏢頭) | dojo | −16.3, −290.5, E | stocky man, grey 短打, red sash, staff | idle / swing |
| `awu` | 阿武 (鏢師) | board | −17, −246, E | young man, blue 短打, headband, sabre | idle |
| `xu` | 許掌櫃 | inn | 17.8, −237.5, W | portly man, brown robe, cap | idle / abacus |
| `zhou` | 周鐵匠 | smith | 7.4, −289, W | big man, leather apron, bare arms | hammer |
| `ye` | 葉郎中 | clinic | 14.7, −251.5, W | thin man, pale green robe, 方巾 | idle |
| `wu` | 吳貨郎 | shop | 4.1, −306, W | man, ochre 短打, straw hat on back | idle |
| `lian` | 阿蓮 (茶博士) | tea | 11.6, −272, W | young woman, white blouse, teal skirt, kettle | pour |
| `qian` | 錢朝奉 | pawn | 2.1, −323.5, W | old man, black robe, spectacles-less squint | idle |
| `xubo` | 徐伯 (廟祝) | temple | −12.4, −220.4, E | old man, ochre robe | bow |
| `xuDaniang` | 許大娘 | farm1 | −42.9, −324, E | woman, brown, headscarf | work |
| `linDaniang` | 林大娘 (織布) | farm2 | −41.4, −284, E | woman, lilac-grey, bun | idle |
| `ashun` | 阿順 (放雞) | farm3 | −36, −348, SE | boy (scale .75), patched short clothes | idle |
| `zhao` | 老趙 (守鎮民兵) | gate | 4, −218.5, N | man, brown 短打, spear | idle |
| `boatman` | 老船夫 | ferry | 9, −351.2, W | old man, 斗笠, straw cape 蓑衣 | idle |
| `yunshang` | 雲裳 (接引弟子) | sectGate | 2.5, −160, S | young woman, sect white-lilac robe (sect palette) | idle |

Ambient (13, `ambient:true`; short barks only):

| id | name | where | behaviour |
|-|-|-|-|
| `washer` | 洗衣婦 | 河埠頭 below w2 (5.0,−247) | kneel + `wash` |
| `fisher` | 漁翁 | sampan in the lotus (−17,−352) | sit + `fish` |
| `kid1`, `kid2` | 孩童 | square loop (−5,−219)(5,−219)(5,−227)(−5,−227) | walkers (scale .65), day only |
| `peddler` | 挑擔貨郎 | east quay, z −236 ↔ −330 at main+5.2 | walker with a shoulder pole |
| `scholar` | 書生 | 玉帶橋 crown (5.4,−262) | idle, facing south |
| `chess1`, `chess2` | 下棋老者 | tea quay table (12.5,−266) | sit |
| `flower` | 賣花姑娘 | square (−6,−224) | idle, day only |
| `umbrella` | 撐傘女子 | 中洲 east quay z −280 ↔ −330 at main−5.2 | slow walker with an oil-paper umbrella |
| `trainee1`, `trainee2` | 武館弟子 | dojo yard (−15,−286), (−15,−295) | `spar` facing each other |
| `watchman` | 更夫 | 鎮前街 → 鎮西街 → square → east quay | walker, night only, lantern (+ light) |
| `boatPoler` | 艄公 | the moving boat | `pole` |

Total 30 bodies (+1 spare). Night: `day` ambients hide 19:30–05:30 (from `S.tod`), the watchman appears; the
functional NPCs stay (gameplay first) but shops light their lanterns.

### 3.3 Props with gameplay (canonical positions; lane B builds, lane C makes them interactable)

| id | name | kind | site | x, z | effect (C) |
|-|-|-|-|-|-|
| `woodshed` | 柴房 | pickup | home | −47, −301.5 | main quest s1 |
| `vegPlot` | 菜畦 | pickup | farm1 | −58, −322 (r 3) | 艾草 ×2 (once) |
| `basket` | 竹籃 | pickup | farm2 | −41.8, −288.5 | 8 文 (once) |
| `waterJar` | 水缸 | pickup | farm3 | −34.9, −346.3 | 舊錢 (once) |
| `noticeboard` | 鏢局告示 | board | board | −12, −250.5 | open the job list |
| `post1..3` | 木人樁 | dummyPost | dojo | (−12.8,−287.5) (−12.8,−290.5) (−12.8,−293.5), face W | base plates only; C spawns combat dummies here |
| `incense` | 香爐 | incense | temple | −13.2, −218 | 上香 |
| `crate` | 吳貨郎的貨箱 | quest | (bamboo edge) | −84, −158 (verify open ground) | main quest s5 |
| `northPier` | 北碼頭 | ferry | gate | 11, −213 | 渡船 to 南渡口 |

Pickups show a small golden glint (lane B renders while `prop.glint !== false`; C sets it false once taken).

### 3.4 NPC bodies (lane B) — one instanced renderer

`45-town.js` owns program `xtFolk`: instanced rigid-part figures (lathe robe / trousers, torso, head, hair bun or
斗笠 / 方巾 / headscarf / child tufts, sleeves as tapered capsules, hands; optional held item: staff, sabre, kettle,
hammer, umbrella, pole, lantern). ≤ 800 tris per figure. Per-instance attributes: position, yaw, scale, two cloth
colours + skin tone, variant bits (gender/age silhouette, hat, item), anim id + phase. Anims are VS-procedural:
breathing, weight shift, head turn (yaw offset uniform per instance — `face()`), arm swing for walkers, simple loops
for `wash fish pour hammer sweep swing spar pole bow sit work abacus`. A second instanced mesh draws the moving boat
and the ferry boat. Shading = arch look (toon terminator, `treeSh` shadows, fog via `setCommon`). Draws: 1 figures +
1 boats in the main pass; the same 2 in the reflection pass at quality ≥ high only. CPU: update only instances within
`cfg.folkDist` (90 m), walkers at 30 Hz, instance buffer re-upload only when something moved (≤ 31 × 64 B).
Talking NPCs turn their head (and body if > 60°) towards the player within 5 m.

### 3.5 Interaction, dialog, economy (lane C)

**Interaction.** `F` (`XX.keyMap.interact`, already bound; touch: tap the prompt). Lane C registers every NPC record
and every gameplay prop via `XX.playerFx.addInteractable(rec)` (the record itself, so walkers carry their prompt);
it sets `rec.label` (e.g. 「交談・許掌櫃」, 「查看柴房」) and `rec.onInteract`; `rec.r` (B sets 2.4, props 1.8). The
existing `#xpPrompt` shows 〔F〕label.

**Dialog panel** — new HUD panel `talk` in `80-hud.js`, same 水墨＋鎏金 language as the book / sheet: a wide
宣紙 scroll docked at the bottom (desktop 760 px, phone full width), red seal with the NPC's surname (沈 秦 武 許 周
葉 吳 蓮 錢 徐 趙 船 雲…), name + title in kai, text revealed brush-style (≤ 0.6 s, click/Space/F to finish), then
choice buttons (number keys 1–6, mouse, touch; disabled options greyed with a reason line, prices shown as
「24 文」). Esc / 離開 closes. Opening sets `XX.state='paused'` through the modal manager like the other panels.
A shop sub-view in the same panel: two columns 買 / 賣 with owned counts, coins at the top.

**Currency: 銅錢 (文), a new mortal currency — not 靈石.** Justification: (1) lore — mortals trade in copper; 靈石 are
the cultivators' currency (the data pack itself lists `it_49 江湖碎銀錠` as the 「凡塵武林城鎮通用貨幣」); (2) the 靈石
economy (quick-pill `1` sink, enemy rewards) is balanced and stays untouched; (3) it gives the town its own small loop.
Sources: main quest (~70 文 total), 鏢局 jobs (12–60), pickups, 1–4 文 per kill in zones with `lv[1] ≤ 6` (靈竹林,
碧玉湖) +10 for elites, selling loot, and the pawn's one-way exchange **1 靈石 → 20 文** (so later-game players can
shop in town; no exchange back). Shown in the HUD next to 靈石 as a 方孔錢 chip 「12 文」 (always while in the town or
before joining the sect; otherwise only when it changes).

**Items** (small table in `85-town-life.js`; no grid inventory, just counts in a 行囊):

| id | name | source | use / value |
|-|-|-|-|
| `pill_11` | 止血金創散 (data pack) | clinic 24 文, home start ×2 | heal 120 + cure bleed (via `XX.combat.usePill`) |
| `pill_12` | 少林小還丹 (data pack, Lv 5) | clinic 56 文, rewards | heal 260 + 80 內力 |
| `pill_13` | 聚氣回元散 (data pack, Lv 6) | clinic 60 文 | 160 內力 |
| `woodSword` | 木劍 | home | 佩刀 slot, 外功 +4 |
| `eq_wp_01` | 精鋼快意刀 (data pack) | smith: 舊鐵料 + 30 文 (or 80 文) | 佩刀 slot, 外功 +22, upgrade +1…+3 (+6 each; 精鐵淬火石 + 40/60/80 文) |
| `eq_rb_01` | 粗布俠客練功勁裝 (data pack) | shop 90 文 | 衣 slot, 氣血 +90, 外防 +14 |
| `it_25` | 精鐵淬火石 (data pack) | smith 20 文 | upgrade material |
| `it_43` | 磨劍淬鋒磨刀石 (data pack) | smith 15 文 | buff 180 s 外功 +10 % |
| `food` | 酒菜 | inn 8 文 | buff 「酒足飯飽」 10 min: 氣血回復 +30 % |
| `ration` | 乾糧 | shop 4 文 | buff 5 min: 氣血回復 +10 % |
| `tea` | 清茶 | tea 2 文 | buff 5 min: 內力回復 +15 % |
| `oldIron` | 舊鐵料 | home | forge; sells 4 |
| `herb` | 艾草 | 菜畦 | clinic: 2 艾草 → 止血金創散; sells 3 |
| `oldCoin` → `antiqueCoin` | 舊錢 → 前朝古錢 | 水缸 → pawn appraisal (free) | sells 5 → 80 |
| `zlMarrow` | 竹靈髓 | 竹靈 drop 35 % | sells 8 |
| `foxPelt` | 青狐皮 | 青狐 drop 35 % | sells 12 |
| `toadVenom` | 石蟾酥 | 石蟾 drop 35 % | sells 10; clinic: 2 → 少林小還丹 |
| `waybill` / `crate` / `letter` | 鏢局貨單 / 吳貨郎的貨箱 / 薦書 | quest | quest only |

Equipment is deliberately minimal: two slots (佩刀, 衣) whose numbers enter `recalc()` as flat mods
(`physAtkFlat`, new `hpFlat`, `pdefFlat`); no affixes, sets or rarity UI. The quick-pill key `1` first consumes a
carried pill (best usable heal), and only then buys one with 靈石 as today.

**Per-building actions** (mapped onto existing systems):

- **客棧** 歇息 10 文: full 氣血/內力 (`healPlayer`, `restoreMp`), time jumps to the next 08:00 or 18:00 (same setter as
  the pause menu 時辰), fade to black 1 s; 酒菜; 存檔 (`XX.save.flush()` + toast 「已記下行跡」).
- **土地廟** 上香 5 文: buff 「土地庇佑」 5 min, move +10 %, 氣血回復 +20 %; 設為歸處 → respawn point `temple`.
- **青竹武館** tutorial (main s3) with **the real controls**: (a) 普攻 — land a full 3-hit basic combo on a 木人樁
  (left mouse / `J`; touch 攻); (b) 閃避 — 秦師父 raises his staff (anim `swing` + HUD prompt 〔C〕閃避 + a ground
  ring), press dodge inside the 0.25–0.9 s window, 3 times; (c) 武技 — hit a 木人樁 with the equipped 近戰技 `Q`
  (and, optional bonus, 遠程技 `E`). Dummies: `XX.combat.dummies(3, { at: posts, immortal: true, keep: true })`
  (extend the existing verification helper with `at` and `keep`), spawned while the player is within 40 m of the
  dojo, removed beyond 60 m, hidden from the minimap. After the quest the same menu offers 「再練一回」.
- **順水鏢局** main job, then repeatable jobs (one at a time, abandon at the board): 送件 (carry an item between two
  town NPCs, 12–20 文), 獵妖 (竹靈 ×5 30 文 · 青狐 ×3 36 文 · 石蟾 ×3 in 碧玉湖 40 文 · any elite in a `lv ≤ 6` zone
  60 文 + 少林小還丹), counted from `enemyKilled`.
- **聽雨茶館** 清茶; 打聽傳聞 3 文 each, 8 rumours, each pins a map place and adds a minimap rim pointer until
  visited: 觀瀑台 (−40,−4), 蓮灣 (−88,8), 溪畔石龕 (−181,−86), 雙筍峰 (−146,44), 落霞亭 (177,−71), 寒潭 (−108,176),
  劍冢 (150,182), 摘星樓 (−224,−24).
- **回春堂** pills; 艾草 / 石蟾酥 trades; 「懸壺濟世」 free full heal when 氣血 < 30 % (once per 10 min).
- **周記鐵匠鋪** forge 精鋼快意刀, upgrades, 磨刀石.
- **萬用雜貨鋪** food, 粗布勁裝, buys materials at the listed price.
- **永和當鋪** sell anything sellable (list), appraise 舊錢, 靈石 → 銅錢.
- **南渡口 / 北碼頭** 渡船 2 文: fade, `XX.teleport` to the other pier, fade in (optionally `XX.town.ferryRide`
  animates the ferry boat; C must work without it).
- **沈家小院** free rest (full heal, no time skip) — the mortal's home.

### 3.6 Barks and key lines (C may extend; all Traditional Chinese)

- 沈嬸: 「醒啦？族長一早差人來喚你，說是山上的仙門要開山收徒了。先去柴房把行囊帶上。」
- 沈族長 (s2): 「雲夢宗六十年一開山門，凡有靈根者皆可登階求道。你自小筋骨不凡……可仙途凶險。先到青竹武館隨秦師父
  練熟拳腳，再替鎮上辦一件事，我便修書一封，薦你上山。」 (s7) 「去吧。過鎮口牌坊，沿下山道上去，便是雲夢山門。
  山門前有接引弟子，把薦書交給她。」 (after) 「沈家出了個仙師，祖宗面上有光。」
- 秦師父: 「木人樁不會還手，先把拳腳打順。」 (done) 「拳腳不過是門檻。真到了竹林裡，妖物可不像木人樁會站著挨打。」
- 阿武 (s4): 「前日吳貨郎從鎮西道進竹林收山貨，被竹靈驚了，貨箱落在林邊。你去把貨箱取回來——竹靈怕的是刀，
  不是人。」 (s6) 「貨箱交給南渡口的老船夫，他今晚就要裝船。」
- 許掌櫃: 「歇一晚再走，客房能養足精神。」 · 周鐵匠: 「舊鐵料加點銅錢，就能換一把趁手的刀。」 ·
  葉郎中: 「金創散能應急，聚氣散也有備貨。」 · 吳貨郎: 「乾糧、淬火石都有，也收你從林子裡帶回來的東西。」 ·
  阿蓮: 「客官喝茶還是聽故事？北邊山上的事，我這兒聽得最多。」 · 錢朝奉: 「東西好壞，一眼便知。」 ·
  徐伯: 「上炷香，走夜路也安心些。」 · 許大娘: 「菜畦旁有幾株艾草，郎中用得上。」 · 林大娘: 「竹籃裡的銅錢，是替你留的。」 ·
  阿順: 「水缸邊撿到一枚舊錢，你拿去問問朝奉吧！」 · 老趙: 「往北上下山道是仙門，往西出鎮西道是竹林，走遠記得帶藥。」 ·
  老船夫 (s6): 「好，貨我收了。……你要上山？那得先找族長要薦書。」 ·
  雲裳 (s8): 「凡塵中人……沈家的孩子？薦書在此，靈根亦清。好——自今日起，你便是雲夢宗外門弟子。」
  (before s8) 「山門重地。持薦書者，方可入門。」
- Ambient barks, 2 each, e.g. 洗衣婦 「這河水清，衣裳洗得白。」, 書生 「小橋流水人家……此句當真寫的是這裡。」,
  更夫 「天乾物燥，小心火燭——」.

---

## 4. Story and onboarding (lane C)

**A new game starts in the town as a mortal** (sect players keep everything; see save rules). The title screen
vista stays the sect (boot spawn is unchanged); on 開始修行 / 重入仙途 lane C resets the `town` save key, sets the
respawn point to `home`, teleports to `W.town.spawns.home`, sets the time to 07:00 (soft morning mist), plays the
banner 「煙雨鎮」 / 「雲夢山下・凡塵水鄉」, and the onboarding hints continue as today (WASD first, then 〔F〕互動).

Main quest 「拜入雲夢」 (adapted from the reference's six steps; real combat in s3/s5):

| stage | title | tracker text | target | completes when | reward |
|-|-|-|-|-|-|
| 0 | 晨起 | 與沈嬸說話 | npc `shenShen` | talked | — |
| 1 | 行囊 | 查看柴房 | prop `woodshed` | interacted | 木劍, 止血金創散 ×2, 舊鐵料, 12 文 |
| 2 | 族長之召 | 過歸家橋，到沈氏祠堂見族長 | npc `elder` | talked | — |
| 3 | 青竹三式 | 在青竹武館練成 普攻／閃避／武技 (n/3) | npc `qin` | all three drills | 10 文 |
| 4 | 順水鏢局 | 到順水鏢局見鏢師阿武 | npc `awu` | talked | — |
| 5 | 竹林驚擾 | 出鎮西道，擊退竹靈 (n/3)，取回貨箱 | prop `crate` | 3 spawned Lv 1 竹靈 killed + crate taken | 少林小還丹 |
| 6 | 渡口送件 | 把貨箱交給南渡口的老船夫 | npc `boatman` | handed over | 30 文 |
| 7 | 薦書 | 回沈氏祠堂見族長 | npc `elder` | talked | 薦書 |
| 8 | 登仙 | 登上下山道，把薦書交給山門前的接引弟子 | npc `yunshang` | talked | **拜入雲夢宗** |
| 9 | (done) | 自由修行：登仙階上宗門，或往靈竹林歷練 (hidden after reaching the sect terrace or after 10 min) | — | — | — |

s5 detail: when the player comes within 30 m of the crate the three 竹靈 spawn around it
(`XX.enemySys.spawn('zhuling', x, z, { lv: 1 })`), the crate is interactable only after they are dead; if the player
dies they respawn on the next approach.

**拜入雲夢宗** (s8): gold banner 「拜入雲夢宗」 / 「自此踏上仙途」, `XX.emit('joinSect')`, respawn point → `sect`
(original `W.spawn`), +2 skill points, +30 靈石, and the skill-book gate opens.

**Skill-book gate.** Before joining, the four 江湖 factions (兵器百解, 經脈心法, 佛道武林, 毒影刺殺) can be learned as
today; the ten 仙門 factions show 「入宗可習」 and cannot be learned (C adds a `canLearn` hook in `60-combat.js`; the
book shows the reason). The four starter 兵器百解 skills stay equipped — they are mortal martial arts.

**Quest UI (reuse the HUD).** A tracker block in the HUD's right column under the zone / stones row: seal 「主」,
title, tracker text with progress counts, distance in 丈 (1 丈 ≈ 3.3 m) when > 8 丈. A world marker (gold 「◆」 with a
soft halo, drawn on the existing `#xhCv` canvas above the target's head, edge-of-screen arrow when off screen).
Minimap: target pin inside range, rim pointer outside (extend `MAP.pts` dynamically). Big map: gold pin + name;
town overlay (canals, bridges, building footprints, site seal glyphs 家 祠 武 鏢 客 鐵 醫 貨 茶 當 廟 渡) drawn as
vectors from `W.town` — the baked 4 m raster is too coarse for 7 m canals.

**Death / respawn text.** Before joining: banner 「氣血歸零」 / 「魂歸故里，重整旗鼓」, button 「回土地廟」 (or 「回家」 when
the respawn point is home); after joining: unchanged (「回宗門復活」 when respawn = sect).

### 4.1 Save (`yunmeng.save.v1`, new sub-key `town`; nothing else changes shape)

```js
XX.save.get('town') = {
  v: 1,
  born: 'town' | 'legacy',      // legacy = created for a save that predates the town
  coins: 0,
  bag: { [itemId]: count },
  gear: { blade: null | { id: 'woodSword' | 'eq_wp_01', up: 0..3 }, robe: null | { id: 'eq_rb_01' } },
  main: 0..9,                   // quest stage (§4 table); 9 = done
  dojo: 0..7,                   // drill bitmask (1 attack, 2 dodge, 4 skill)
  flags: { [id]: 1 },           // pickups taken, rumours heard, first talks, places visited
  job: null | { id, kind: 'deliver' | 'hunt', target, need, have, reward, item? },
  jobsDone: 0,
  sect: false,                  // joined 雲夢宗
  respawn: 'home' | 'temple' | 'sect',
  buffs: { [id]: secondsLeft }  // town buffs, restored on load
}
```

- Load rule: no `town` key **and** the combat save has progress (`hasSave()` in the HUD) → create
  `{v:1, born:'legacy', sect:true, main:9, respawn:'sect', coins:0, ...}` silently. No `town` key and no progress →
  fresh mortal (`main:0, sect:false, respawn:'home'`).
- Unknown future fields are preserved on write; a corrupt `town` value is replaced by the rule above (never throws).
- `XX.world.spawn` is mutated (Object.assign) to the chosen respawn point *after* the title screen, never at boot.
- Position resume (`pos`) is untouched, so existing saves keep their position.

---

## 5. Zones, safety, ambience

- The `town` zone is safe: no spawner, no aggro start inside (existing `W.isSafe` checks); enemies chasing into it
  return (existing behaviour at safe zones — verify).
- HUD zone banner sub for `kind:'town'`: 「凡塵水鄉・妖邪不侵」; map zone colour for `town` (warm ochre).
- Time of day: lanterns, lit windows, the watchman, ambient day/night roster (§3.2); the `mist` preset gives the
  「煙雨」 morning (lane B's mist cards thicken; drizzle optional).
- Audio: the engine only has synthesized one-shot `sfx()`; there is no music or ambience system. No music is added.
  Optional lane-C stretch: a tiny procedural ambience while in the town (low-passed water noise + rare bird chirp by
  day, 梆子 knocks at night), gated on `S.sfx`, one shared `AudioContext`, ≤ 0.1 ms/frame. Skip if time is short.

---

## 6. Performance budget (binding)

Measured with `tools/perf.mjs` (virtual 60 Hz, Lv0 auto-quality). Baseline numbers for comparison: `.perf/final.json`
(e.g. `gate med`: 300 draws, 2.71 M tris, swMs 2586; `lake med`: 238 draws, reflection 32 draws / 422 k tris).

| item | budget |
|-|-|
| draws issued by town code, any view, med | **≤ 25** total = main ≤ 12 chunks + 2 folk (figures, boats) + ≤ 3 dojo dummies (only near the dojo) + 1 mist; reflection ≤ 6 shell chunks (+2 folk at high only) |
| town static mesh | ≤ 180 k tris total (shell ≈ 70 k, detail ≈ 110 k), ≤ 240 k verts; ≤ 120 k tris drawn in any town view at med |
| NPC / boats | ≤ 31 figure instances × ≤ 800 tris, ≤ 2 boat instances; CPU ≤ 0.05 ms/frame |
| lights | ≤ 90 town lights (halos instanced, no new draws); ≤ 40 with pools |
| colliders / ground prims | ≤ 350 / ≤ 220 (ground fn with bbox early-out) |
| build time at `onReady` | ≤ +250 ms; no per-frame allocation (heapKB / typed per frame unchanged) |
| new perf views (lane B adds to `tools/perf.mjs`) | `town` 鎮口望玉帶河 (0,−226) yaw π cam [π,−.1,9]; `townBridge` 玉帶巷 onto the 玉帶橋 (22,−262) yaw −π/2 cam [−π/2,−.08,8] tod 18.5; `townNight` east quay at 回春堂 (13,−256) yaw π cam [π,−.06,8] tod 21.5 (shipped positions, lane B: the planned points were in the canal / inside the forge); `townVista` 半山亭 (4,−101) yaw π cam [π,−.12,8] |
| town views at med | total draws ≤ 300, tris ≤ 3.0 M, swMs ≤ 1.1 × `gate med` |
| existing views | draws +≤ 2, tris +≤ 2 %, swMs within run-to-run noise (±5 %); `gate` (camera over the scarp) ≤ +10 draws |

LOD / culling plan: per-chunk sphere frustum test + distance (`shell` 700 m, `detail` 150 m / 90 m at low), reflection
pass only `shell` chunks of cells touching water, folk instances culled per instance (sphere) and by `folkDist`
(90 m; 60 m at low), no folk in reflections below quality high, dojo dummies only within 40 m, mist cards / pools /
contact shadows quality ≥ med, drizzle off by default. Roof tiles, plaster and lattices are shader detail, not
geometry. If `town med` misses the budget: first lower `detail` far distance, then willow strand count, then fold
`detail` into `shell` for the two far cells.

---

## 7. Lanes, ownership and the B ↔ C contract

### 7.1 Ownership

| lane | files it may edit | must not edit |
|-|-|-|
| **A terrain** (first, alone) | `src/xx/05-world-early.js`, `src/xx/30-world.js`, `src/engine.html` (terrain / water only, `[XX town]`, game-mode gated) | everything else |
| **B build** | new `src/xx/45-town.js`; `src/xx/40-arch.js` additively (§2.7 list only); `tools/perf.mjs` (views only) | 05, 30, engine, 50, 60, 70, 80, 85 |
| **C life** | new `src/xx/85-town-life.js`; `src/xx/80-hud.js`, `src/xx/60-combat.js`, `src/xx/50-player.js`, `src/xx/10-core.js`; `README.md`, `docs/XX_API.md` (life parts) | 05, 30, 40, 45, engine |

All lanes append a report section here. `src/xx/20-data.js` is generated — never edited (C reads `XX.DB.pills`
and the raw ids above; the equipment / item numbers in §3.5 are copied into the town item table).

### 7.2 `XX.world.town` (A → B, C) — static, §1.5. Positions in this document are canonical; lane A may nudge a
value by ≤ 1 m to fit the baked terrain and must list every nudge in its report.

### 7.3 `XX.town` (B → C) — runtime world objects (B creates the object at module load with `ready:false`)

```js
XX.town = {
  ready: false,                       // true after the mesh + bodies exist; event XX.emit('townReady', XX.town)
  cfg: { enabled, folk, folkDist: 90, detailDist: 150, detailDistLow: 90, mist, drizzle: false, boatSpeed: 1.2 },
  stats: { tris, verts, chunks, colliders, ground, lights, folk, buildMs, drawn },
  layout: XX.world.town,
  sites: [ { id, name, npc, x, y, z, door: [x, y, z], r, icon } ],         // resolved y
  npcs:  [ NPC ],                     // see below; same ids as §3.2
  props: [ { id, name, kind, site, x, y, z, yaw, r, glint: true } ],
  boats: [ { id, x, y, z, yaw, moving } ],
  npc(id) -> NPC | null,  site(id) -> site | null,  prop(id) -> prop | null,
  face(id, x, z, sec = 4),            // turn head/body towards a point for sec seconds
  setAnim(id, anim),                  // 'idle' | 'talk' | 'bow' | 'wave' | 'swing' | the loops in §3.4
  emote(id, kind),                    // one-shot 'bow' | 'wave' | 'nod' | 'cheer'
  setHidden(id, bool),
  setPos(id, x, z, yaw),              // y re-resolved from XX.groundY
  headPos(id, out) -> [x, y, z],      // for the HUD world marker
  ferryRide(fromId, toId, onDone),    // optional animation of the ferry; calls onDone even if it cannot animate
  lamp() -> 0..1
};
// NPC record — B owns: id, name, title, role, site, x, y, z, yaw, r (2.4), scale, look, anim, ambient, walker, hidden.
//              C owns: label, onInteract, off, talk (any C data). B never writes C's fields and vice versa.
```

As shipped (lane B): exactly the shape above, plus additive extras — `cfg.folkDistLow` (60), `cfg.glints` (true),
`stats.{pools, folkDrawn, flights, plaqueMiss}`, `boat(id)`, boats carry `kind`, `chunks` (the 13 arch chunks
`town:*`), `debugFlights` (河埠頭 centres + water normal, for tests). `setAnim` accepts every loop of §3.4;
`emote` kinds outside `bow wave nod cheer` play `nod`. `prop.glint` and `prop.off` are read every frame (glint sprite;
the quest crate's chunk is hidden while `off && !glint`).

### 7.4 `XX.townLife` (C) — consumed by the HUD (C) and available to tests

```js
XX.townLife = {
  state,                               // the save object (§4.1)
  coins(), addCoins(n, why),           // emits 'coinsChanged' (coins, delta)
  has(id), give(id, n), take(id, n),   // emits 'bagChanged'
  equip(slot, id), gearMods(),         // read by combat recalc
  quest(): { stage, title, text, target: { kind: 'npc'|'prop'|'pos', id?, x, y, z }, progress? },
  setStage(n),                         // emits 'questStage' (n, prev)
  talk(npcId),                         // open the dialog for an NPC (what F does)
  job(), takeJob(id), dropJob(),       // emits 'townJob'
  respawnLabel(), setRespawn('home'|'temple'|'sect'),
  joined()                             // sect membership; emits 'joinSect' once
};
```

Events (add to `XX.EVENTS`): `townReady` (B), `coinsChanged`, `bagChanged`, `questStage`, `townJob`, `joinSect`,
`townTalk` (npcId) (C).

### 7.5 Robustness between lanes

- C must work if B failed (no bodies): it falls back to `W.town.npcs` / `W.town.props` positions for interactables.
- B must not depend on C at all (bodies idle without C).
- Everything is guarded: a missing `XX.town`, `XX.townLife`, `XX.arch.kit` or `W.town` disables that feature and
  logs once (`XX.logErr`), never throws in a tick.

### 7.6 Definition of done (whole feature)

Build clean; `node tools/shot.mjs` OK (no errors, loop alive) at low / med / high; `#dev` unchanged; a scripted run
(`XX.debug.step` + real input events) of the complete main quest from a new game to 拜入雲夢宗 including the dojo
drills, the bamboo fight and the ferry; a legacy save (fixture without `town`) loads at its saved position with the
quest hidden and the sect respawn; a fresh save round-trips (`town` restored after reload); perf compare vs
`.perf/pre-town.json` and `.perf/final.json` within §6; screenshots listed in §2.8 plus dialog / shop / tracker /
map at 1280×720 and 390×844.

---

<!-- Lane reports go below this line: "## Lane A report", "## Lane B report", "## Lane C report". -->

## Lane A report

Files: `src/xx/05-world-early.js` (layout, height steps, water, paths, zone, `XX.world.town`), `src/xx/30-world.js`
(paving, mask, scatter, hero trees, boulder veto), `src/engine.html` (`[XX town]`, all game-mode gated: grouped water
capsules with a GLSL bbox early-out, pre-town decisions for cliff boulders / rabbit candidates, isolated pond for the
lotus), `tools/perf.mjs` (extra views `town`, `gateVista`), `docs/modules/world.md` (summary). Nothing committed.

### What exists now

- **Land**: blobs `[0,-288,100] [-56,-240,50] [58,-246,44]` + a 4th **`[0,-220,70]`** (not in the spec: without it the
  noise-warped edge of the main disc left a 25 m-deep notch at (30,-199) and sank the 下山道 by 1.5 m). Island now ends
  at z ≈ −381…−387 south of the harbour (x −8), x ≈ −78 / +68 at the sides. Anchors as specified, **faded out** for
  z > −150 and beyond 120 m of (−4,−284), so the sect terrain north of z −162 is bit-identical.
- **Flatten 7b** = `(1 − ss(.86,1,e)) · (1 − ss(−205,−199,z))`, superellipse round (−6,−288), rx 64, rz 86 south /
  **rzN 110 north** (with 86 the north edge itself faded the flatten to 10 % at z −205; now the scarp alone shapes it).
  `townGround` = 1.6 within 3 m of lots / streets / pads / water+3.5 m, garden undulation ≤ +0.6 m elsewhere.
- **Scarp** (heights, z −195 → −215 step 2): x 0 (下山道) `6.00 5.84 5.37 4.74 4.11 3.49 2.86 2.23 1.76 1.60 1.60`;
  x ±10..30 `6.0 6.0 5.7 4.5 2.9 2.0 1.9 1.8 1.8 …`. So plaza level holds to z ≈ −198, the drop is between −199 and
  −205, town level from −205/−207. Lane B: a wall face at z −201 stands in the middle of the slope (terrain there ≈ 4.5);
  put the face at **z ≈ −204.5 … −205** (foot on 1.6–2.0, top 6) and give the strip −199…−205 behind it a ground fn at 6,
  or follow the slope with a stepped wall.
- **Canals 8b** exactly as §1.2 (bed −1.8, harbour −2.4 → −1.8, `prof(d)`), carved after the ramps. Centrelines ≤ −1.77,
  basins −1.80 / −2.40. Water line ≈ 0.26 m land-side of `hw`.
- **Water**: 13 capsules pushed into `WATER` with `g:1` (6 main r 6, 5 west r 5.1, head r 7, harbour r 19).
  Engine: `xwWetD` (GLSL) tests group 1 only inside its box (+2 m) — outside it the town costs one 4-compare branch per
  terrain/water fragment; `xwWet` (JS) the same. `waterH` ≈ 0 (−0.07…+0.08 waves) at every canal node and basin,
  −1000 on the plaza and the streets. The `calm` ripple flag was not done (optional).
- **Cascade** `gateS` 登仙垂瀑: `kind:'fixed'`, lip (16, 5.85, −201.2), yaw π, width 2.2, **v0 3.4** (spec v0 1.4 /
  `spill` cannot resolve a 4.4 m scarp — the spill search needs a 5 m drop within 1.5 m). Impact (16.0, −204.9) in
  鎮口潭 (`waterH` 0.01). Lane B: the balustrade notch x 14.5…17.5 must stay open at z −201.
- **Lotus**: engine pond site `{kind:'A', x:-17, z:-353, rot:.4, along:8, across:5, D:1, seed:5.3, iso:true}` →
  358 lily pads / lotus in the harbour's west bay. `iso` (new engine flag) gives the site its own RNG and its own box in
  the duckweed map, so the lake's lily pads are identical to before (fronds ±0.15 % from float rounding of the moved map
  origin) and no duckweed bleeds into the canals.
- **Paths** (`town:true`, all in `W.paths`, paved by the road field, on the map): `xiashan` 下山道 (stairs, w 6; **arch
  already meshes its treads + balustrades** like every `W.stairs` entry — chunk `stairs:xiashan`), `zhenxiRoad`, `zhenxi`,
  `zhenqian`, `zhongzhou`, `houjie`, `yudaiLane`, `langLane`, quays `quay_mainR` (west bank of 玉帶河), `quay_mainL` (east
  bank), `quay_westR` (outer bank of 小西河), `quay_westL` (中洲 bank), `harbourQuay` (arc r 16.75, east → north → west).
  Quays are continuous (not cut at bridge landings — lane B's bridge ramps sit on top) and run across the two canal
  mouths into the harbour (carved away there: crossing them means swimming — lane B may add stepping stones / slab
  bridges at (−8,−338) and (−22,−343)).
- **Pads** `townSquare` (0,−222) r 9, `dojoYard`, `hallYard`, `ferryQuay` (+ `PAVE` radii 9 / 5.5 / 4 / 4).
- **Zone** `town` 煙雨鎮 kind `town`, safe, prio 5, **r 92** (spec 86 left the south corners and the NW corner out), listed
  after `gate` so the plaza keeps 「山門」. `W.isSafe` additionally returns true anywhere `W.town.isTown` (1301/1301 grid
  points safe). POI `townView` 望鎮台 (0,−198,6).
- **Vegetation**: no random trees / rocks / engine cliff boulders within the region + 4 m; mask: bare under lots (+0.5 m),
  lawn ×0.4, flowers ×0.2 in town, vegetable plot round `vegPlot` bare (grass 0, dry 0). Hero trees (engine trees,
  `hero:true`, own RNG) and bamboo clumps from §1.7; placed list in `W.town.trees` `[{x,z,r,kind,tint}]` (15) — the two
  blossoms at (−46,−311.5) and (−14.5,−320) stand **inside** the `home` / `hall` lots on purpose (courtyard trees).
- **Unchanged elsewhere (verified)**: every tree, rock and engine cliff boulder outside x −118…112, z −398…−158 is
  byte-identical to the pre-town build (dumped and diffed: 0 differences). Inside that window all decisions are made on
  the pre-town terrain (`W._int.PRE`, `window.XX_hPre`) so the RNG sequences are kept; results that no longer fit are
  dropped (12 tree / rock ghosts, 7 cliff boulders), and the new land gets its own seeded pass (26 trees, 10 rocks,
  `W.newLand`). The demo rabbits take their candidate cells from the pre-town terrain too.

### `XX.world.town` (available at early-module time; schema §1.5 plus)

```js
W.town = { name:'煙雨鎮', y:1.6, bed:-1.8, harbourBed:-2.4, waterY:0,
  region:{cx:-6,cz:-288,rx:64,rz:86,rzN:110,n:4,north:-205,scarp:[-205,-199]}, bbox:[-74,62,-378,-196],
  scarp:{z0:-205,z1:-199,wallZ:-201,x0:-36,x1:36,topY:6,gap:[-3.5,3.5],notch:[14.5,17.5]},
  canals:[{id,name,hw,pts}], basins:[{id,name,x,z,r}], bridges:[{id,name,over,kind,a,b,w,rise,y,len,deckY?}],
  streets:[{id,name,w,stairs,quay,pts:[[x,y,z]…]}], pads:[{id,x,z,r,y}],
  lots:[{id,style,x,z,yaw,w,d,floors,site,bb:[x0,x1,z0,z1]}],            // 37 entries (the §2.2 list has 37, not 38)
  sites:[{id,name,npc,lot,x,z,door:[x,z],icon}],                          // 17 incl. sectGate
  npcs:[{id,name,title,role,site,x,z,yaw,look,anim,ambient?,walker?,route?,day?,night?,scale?,boat?}],   // 17 + 13
  props:[{id,name,kind,site,x,z,yaw?,r}], willows:[[x,z]…] (21), boats:[{id,kind,x,z,yaw,moored,route?}] (5),
  spawns:{home,temple}, lotus:{x,z}, cascade:'gateS', trees:[…] (filled at world build),
  isTown(x,z), canalDist(x,z), lotAt(x,z,m) -> lot|null, lotDist(id,x,z), reserved(x,z,m) -> 'water'|'lot'|'bridge'|'pad'|'street'|null };
```

`look` is a comma list (`'woman,indigo,apron,bun'`) for lane B to parse; `route` is `[[x,z]…]`; the moving boat's
route is harbour → 小西河 (reversed) → junction → 玉帶河 south → harbour. `npc.boat:'mover'` marks the poler.

### Shipped deltas (≤ 1 m unless noted; everything else is exactly the spec)

| item | spec | shipped | why |
|-|-|-|-|
| 4th blob | — | `[0,-220,70]` | gap under the scarp (see above) |
| anchors | everywhere | faded north of z −150 / beyond 120 m | sect terrain bit-identical |
| flatten north radius | rz 86 | rzN 110 (north half) | scarp line at −199…−205 |
| basin `head` | (16,−209) | (16,−208.5) | cascade lands in it |
| cascade `gateS` | spill, ax 16 az −199.5 v0 1.4 | fixed lip (16,5.85,−201.2), v0 3.4 | spill cannot resolve; impact in the pool |
| `zhenqian` 鎮前街 | x −10.5, w 3.5 | x −11.35, w 3.2 | fits between 鏢局 (x ≤ −13) and w3/w4 (x ≥ −9.7) |
| `houjie` 後街 | main + 30.5 | main + 31.8; (44,−232)→(44,−246) behind r1 | spec overlapped r1 by 1.5 m, r2–r4 by ~0.5 m |
| `zhenxiRoad` | (−54,2.8,−222) | (−54,2.3,−222) | its side blend lifted lot n2 to 1.71 |
| zone `town` | r 86 | r 92 + `isSafe` on `isTown` | whole shelf safe |
| bamboo clump | (−20,−279) | (−18.8,−280.6) r 1.0 | spec point is on the 中洲 quay |
| camphor | (44,−250) | (46.5,−250) | on 後街 |
| prop `crate` | (−84,−158) | **(−90,−153)** (7.8 m) | spec point is inside a bamboo clump; new spot: open, slope .2, 4 m off 竹林徑, inside 靈竹林 |

### Verified

Offline (node, real engine `fbm`, 2 m bake, `/tmp` scripts — not in the repo): 35/37 lots at hAt 1.60 ± .00; `n2`
1.60…1.67 (鎮西道 blend, under a 0.3 m plinth), `gate` 牌坊 sits on the 下山道 foot (by design), `pav` half over the
water (by design). blobSD ≤ −25.2 for every lot (r1 −25.2, all others ≤ −29). Street slopes ≤ .02; 下山道 .31,
dev .16 (matches (0,6,−197)→(0,1.6,−211)); 鎮西道 ≤ .25 but **1.4 m below its design y at (−56,−198)** (island rim
lowers it; still walkable); quays ≤ .6 (only at canal mouths). 鎮西道 ≥ 15.6 m from the spire (−40,−196).

In engine (`tools/shot.mjs`, real controller via `XX.debug.step` + held `KeyW`): 下山道 down and up; 鎮西道 from the
square to 靈竹林 (−98,−142); every street and quay end to end (quays swim across the canal mouths); all 5 bridges both
ways on **temporary** parabolic ground fns (never airborne, crown 3.4 / 4.4 / 2.1 / 2.8 / 3.2); swimming in 玉帶河,
小西河 and 南湖 (`swim:true`, y ≈ −1.1); walking off the south rim at x −8 → `cloudRescue` at z −381 → back on the quay;
1301 shelf grid points `isSafe`; zones: (0,−260) town, (0,−200) gate; 50 × `randomPoint('bamboo')` never in town;
no non-hero tree, rock or cliff boulder in the town; falls `gateS` ok (rimW / terrS are `ok:false` exactly as before).
`node tools/shot.mjs` game mode: OK, loop alive, no errors; `--url-hash '#dev'`: OK, demo island.

Screenshots `.shots/townA/`: `gate_south` (plaza rim looking south), `rim_down`, `aerial_shelf`, `aerial_se`,
`landing_dusk` (半山亭), `canal_head`, `harbour`, `west_farms`, `zhenxi_road`, `z_final_game`, `z_final_dev`.
Perf shots `.perf/town-A-shots/` (+ pre-town `.perf/pre-town-shots/`).

### Perf (`.perf/pre-town.json` → `.perf/town-A.json`, low / med)

| view | draws | tris | swMs |
|-|-|-|-|
| gate | 229→214 / 292→273 | 1.98→1.95M / 2.70→2.66M | 1958→1606 / 3224→3033 |
| rim | 178→163 / 172→187 | 0.86→0.85M / 1.31→1.35M | 1205→1091 / 2090→2067 |
| aerial | 134→130 / 149→149 | 1.95→1.94M / 2.12→2.12M | 2041→1874 / 2966→2913 |
| lake | 221→225 / 234→242 | 2.02→1.99M / 2.41→2.43M | 1728→1652 / 2612→2398 |
| spawn | 223→236 / 240→236 | 1.89→1.91M / 2.31→2.29M | 1389→1274 / 2305→1821 |
| town (new) | 136 / 183 | 1.00M / 1.49M | 1012 / 1807 |
| gateVista (new) | 198 / 214 | 1.11M / 1.57M | 1133 / 1944 |

Per-path diff of the draws: the only static changes are gate +1 `xaArch` (the 下山道 stairs chunk) and −2 `xwFall`
(登仙垂瀑 left the gate view), rim +1 tree LOD draw (+11 k tris of new-land trees). Every other ± is the demo rabbits
(`kid`) and roaming enemies (`xeMob`), whose positions are random and whose state carries over from the first view (the
gate view now has land around it) — not a cost. swMs is at or below the baseline everywhere (run-to-run noise ±10 %).
The terrain/water FS cost of the 13 capsules is hidden behind the group box (no measurable change in `aerial`, which
sees the whole shelf). The duckweed map grows to 372 × 1142 cells but only the two boxes are computed.

### For lanes B and C

- Read positions from `XX.world.town` (not this document) — it carries the deltas above. Hero trees: `W.town.trees`.
- B: scarp wall (see the profile above), cascade notch, revetments at `hw` (terrain ramps from bed to 1.6 over
  `d ∈ [−0.8, 1.2]`), 河埠頭 steps are the only way out of the water (no terrain steps), the canal mouths into 南湖
  interrupt `harbourQuay`, the 下山道 treads/balustrades are already built by arch from `W.stairs` (ends at z −211; 牌坊 at
  −214), bridges need their ground fns (my test used parabolic decks between `a` and `b`, which work with the real
  controller at these rises). Willows stand on the quay edge (canalDist ≈ 0.8). `W.town.reserved()` is handy for props.
- C: the zone banner sub for `kind:'town'` currently falls back to 「宗門淨地・妖邪不侵」 (HUD), map colour falls back to
  wild; spawns `home` (−45.5,−305.5, inside the 沈家小院 yard) / `temple` (−11.5,−221) are flat ground at 1.6; the quest crate moved to (−90,−153);
  demo rabbits may hop through the town.


## Lane C report

Files: `src/xx/85-town-life.js` (new, ~790 lines: content, state, economy, quest, dialogs, interaction, dojo, crate,
ferry, jobs), `src/xx/80-hud.js` (dialog scroll, tracker, coin chip, world / minimap / big-map markers, town map
overlay, new-game chooser, death texts, 行囊 button, fade), `src/xx/60-combat.js` (`modSources`, flat mods,
`learnGate`, carried pills, `basicHit` / `enemyHit` info, keep-alive dummies, mortal death banner), `src/xx/10-core.js`
(event names), `tools/perf.mjs` (clicks 跳過序章 after 開始修行), README (煙雨鎮 section, keys), `docs/XX_API.md`
(addendum). Nothing committed.

### What exists now

- **New game** → chooser 「自凡塵起」 (prologue: 沈家小院 07:00 morning, banner 煙雨鎮, respawn home) / 「跳過序章」
  (town state = disciple, sect spawn: exactly the pre-town start) / 再想想. 繼續修行 resumes position and quest.
- **Main quest** stages 0–9 as §4, all with real controls: talk = 〔F〕 (prompt clickable on touch), drills use J
  combo on a 木人樁 (`basicHit` sequence 0,1,2), C on a cue (window .25–.9 s, 3×), Q skill hit on a post; three
  keep-alive 木人樁 appear on the dojo posts within 40 m. s5 spawns three Lv 1 竹靈 within 30 m of the crate
  (−90,−153); a death clears them and resets the count. 雲裳 at the 山門 takes the 薦書 → 拜入雲夢宗 (gold banner,
  +2 skill points, +30 靈石, sect respawn, skill gate open, `joinSect`). Stage 9 tracker hides on the sect terrace / after
  10 min.
- **Tracker** (seal 主 / 差, progress, distance in 丈), gold ◆ world marker with an edge arrow, minimap pin / rim
  pointer, big-map pin + label; the big map is recentred to include the town and draws canals, basins, lots, bridges
  and the site seals. Rumour pins (茶館) also go on both maps.
- **Buildings**: 客棧 rest (10 文, full HP/MP, time jumps to 18:00 or 08:00 with a fade), 酒菜 buff, 存檔; 土地廟
  上香 buff, 設為歸處; 鐵鋪 forge 精鋼快意刀 (舊鐵料 + 30 文, or 80 文), 淬鍊 +1…+3 (淬火石 + 40/60/80), sells 淬火石 /
  磨刀石; 回春堂 three pills, herb / 石蟾酥 trades, free heal under 30 % HP once per 10 min; 雜貨 ration / 淬火石 /
  勁裝, buys 山貨; 茶館 tea buff and 8 rumours (3 文, marks the map, "visited" within 25 m); 當鋪 pawn, appraise 舊錢 →
  前朝古錢 (80 文), 靈石 → 20 文 (one way); 鏢局 告示 / 阿武: 3 deliveries + 4 hunts (one at a time, kept across death);
  渡船 北碼頭 ⇄ 南渡口 (2 文, fade, calls `XX.town.ferryRide` if present); farm pickups (菜畦 艾草, 竹籃 8 文, 水缸 舊錢).
  Ambient NPCs answer with barks.
- **行囊** (`I`, button 囊): use / equip / unequip; blade and robe feed `C.modSources` (`physAtkFlat`, `hpFlat`,
  `pdefFlat`); town buffs show in the buff row. The pill key (`1`) uses carried pills first, free of 靈石.
- **Copper**: kills in zones with lv ≤ 6 drop 1–4 文 (+10 elite) and 35 % a material; the coin chip shows in town (and
  for mortals everywhere), pops on change.
- **Save**: `town` sub-key, `v:1`, migrate fills / repairs fields and keeps unknown ones; no `town` key + player
  progress → `born:'legacy'` disciple (main 9, sect respawn, tracker hidden). `pos` untouched.
- **B ↔ C**: C uses `XX.town.npc/prop/face/setAnim/emote/ferryRide` when `ready`, rebinding on `townReady` (or when B
  turns ready later); before that it runs on static records from `W.town`. Prop prompts use C's own records with the
  terrain y (B's crate record carried the town level 1.6 at a ground of 7.35, so the prompt never showed).

### Verification (headless, `tools/shot.mjs --steps`, scripts in the lane C scratchpad `town/`)

| run | result |
|-|-|
| full prologue (q01–q10: chooser, walk to 沈嬸, woodshed, elder, 3 drills, crate fight with BOT, boatman, save + reload mid-quest, letter, walk up the 下山道, join, free stage hides) | 59 / 59 |
| every building action (b01) | 47 / 47 |
| old v1 save (player lv 8 + pos in the bamboo, no `town` key): loads, legacy disciple, no prologue, tracker hidden, sect respawn, sect skills learnable, resumes at its pos | 11 / 11 |
| hunt job + death in the bamboo grove: job kept, death screen 回家 / 回土地廟, respawn home / temple | 12 / 12 |
| previous 73-assertion playthrough with 跳過序章 (p01 clicks `#xhNewG [data-a=skip]`) | 75 / 75 (73 + 2 new) |
| `node tools/shot.mjs` (game) / `--url-hash '#dev'` | OK, no errors, loop alive / OK |

Perf (`tools/perf.mjs --views town,hall --quality med`): `townLifeTick` 0.002–0.003 ms per frame, `hud` 0.025–0.038 ms,
DOM mutations 1.8 per frame (unchanged from the pre-C town run). Screens: `.shots/townC/` (dialog, shop at 1280×720 and
390×844, map, tracker, join, death, old save).

### Open issues

- The woodshed can be opened at stage 0 (before talking to 沈嬸): it then jumps the quest to stage 2. Harmless and kept.
- While stages 1–8 are running, a 鏢局 job only shows in toasts and the bag text; the tracker keeps the main quest.
- `XX.emit` forwards three arguments only; the slot / skill of a hit is read from `e.hitSlot` / `e.hitSk`.
- One assertion of the old flow (`left click = basic attack`, p03b) failed once and passed on the two reruns:
  it looks timing-dependent, not related to the town.
- The rest-at-inn time jump uses `XX.atmo.preset` + `set({tod})`; if atmo is missing it falls back to `XX.debug.setTod`.

## Lane B report

Files: `src/xx/45-town.js` (new, about 1650 lines), `src/xx/40-arch.js` (additive only, §2.7 list),
`tools/perf.mjs` (views `townBridge`, `townNight`, `townVista`). Nothing was committed.

### What exists now

- **Buildings.** All 37 lots are meshed on the arch pipeline, in 6 cells × (shell + detail) chunks plus one chunk
  for the quest crate (13 chunks in all).
  - Every building is Jiangnan style: plaster walls (`PLASTER 14`, with damp base, streaks and mould) and dark tiled
    roofs (`TILE`, sagging double pitch with rafters on the back face).
  - Gable ends are stepped 馬頭牆 (2 or 3 steps, with coping and 座頭), 觀音兜, or plain.
  - Fronts have lattice windows, door hoods, couplets, 挑樓 timber upper floors, 美人靠 balconies, waist eaves and
    side windows on two-storey houses.
  - Shop fronts are open bays with a herb-drawer wall or general goods.
- **Functional buildings.**
  - Shops and trades:
    - 臨水客棧.
    - 聽雨茶館: awning, tables and a chess table.
    - 周記鐵匠鋪: hearth `FLAME` with an always-on fire light, chimney and anvil.
    - 永和當鋪: a large 當 sign and a grille.
    - 回春堂 and 萬用雜貨鋪.
  - Compounds:
    - 土地廟 with an incense burner.
    - 順水鏢局: gate, hall, banners, rack and notice board.
    - 青竹武館: hall, racks and post plates.
    - 沈氏祠堂: 八字牆 gate, a 0.6 m platform with steps, the 敦本堂 hall, altar and bronze burner.
    - 沈家小院: walls, gate, house, 柴房 lean-to, laundry and jars.
    - Three farms: loom shed, coop, chickens, vegetable plots and water jars.
  - Landmarks:
    - 牌坊: 4 pillars, 3 hip roofs, 煙雨鎮 on the north face and 雲夢山下 on the south face.
    - 南渡口 ferry shed, water pavilion, 望鎮台 retaining wall with balustrade and stone lanterns, 望雲堤 balustrade.
- **Water.**
  - Quays: revetment walls, coping, and mooring stones every 13 m.
  - 18 河埠頭 flights, about one every 24 m, each with 8 treads walkable from −0.9 up to 1.65.
  - Bridges:
    - 迎仙, 玉帶, 小西 and 歸家 are stepped arch bridges.
    - 廊橋 is a covered bridge with columns, lattice benches, roof and lanterns.
    - Slab bridges close the canal mouths.
    - The pier is a timber deck at 0.9.
- **Willows and boats.**
  - 21 willows: leaning trunks, 5 limbs and 40 `WILLOW 15` strands that sway and are back-lit.
  - Moored 烏篷船 bob and roll (`FLOAT 16`).
  - The moving boat (with its 艄公) and the ferry are drawn by the folk renderer.
- **Lights.** 89 town lights, 40 of them with pools. They are red lanterns that follow `XX.atmo.lamp`:
  - pairs on functional fronts, about 23 % of filler houses, both bridge ends, the 牌坊, the pier and the square posts;
  - quay posts every 42 m (no pool).
- **People.** Program `xtFolk`, one instanced draw for the figures and one per moving boat.
  - Figures are rigid parts: robe or tunic, trousers, torso with 交領, head, hair bun or topknot, 斗笠 / 方巾 /
    headscarf / cap / headband, beard, wide sleeves for long robes, and 蓑衣.
  - Held items: staff, spear, cane, kettle, hammer, lantern (lit at night), umbrella, shoulder pole with baskets,
    sabre, straw hat on the back.
  - Colours and silhouette come from the `look` string and the role. Elders, the doctor, the innkeeper, the pawnbroker,
    the priest and the sect disciple wear long robes, and girth scales with stocky / portly / big / thin.
  - The union mesh is 1492 tris. A figure rasterises about 500–750 of them; the parts it does not have are collapsed
    in the VS.
  - All 18 procedural animations, plus `nod` / `cheer` emotes.
  - Behaviour: walkers follow their route at 30 Hz; day/night rosters follow `S.tod`; standing NPCs turn their head
    towards a player within 5 m.
  - Placement: the washer sits on the nearest 河埠頭 tread, the fisher in his boat and the poler on the moving boat.
- **FX.** Program `xtFx`, one instanced draw in `drawFxLate` with a manual soft depth test.
  - River mist: 14 soft cards over the canals and harbour, quality ≥ med. They are thicker at dawn, at dusk and with
    the `mist` preset.
  - Golden glints on props while `prop.glint` is true.
- **API.** `XX.town` follows §7.3; the additive extras are listed at the end of §7.3. `townReady` fires from
  `onReady`. Lane C's `85-town-life.js` already binds to it.

### 40-arch.js changes (all additive)

- Chunks and buffer:
  - `MAXV` raised to 680 k.
  - Chunk options `farLow` and `hidden`.
  - Lights accept `pool:false`; only pooling lights go into the pool index buffer.
- Plaque atlas: 4 × 8 cells with styles (vertical, square, cloth, border). It is full at 32: arch 13 + town 19.
  `plaqueTry` falls back to a blank board, and the misses are counted (0).
- Materials: `PLASTER 14`, `WILLOW 15` and `FLOAT 16`. `TILE` back faces render as rafters when `p2 > .5`.
- Builder hooks:
  - `addBuilder` and `kit`.
  - `groundTarget`, `groundEval`, `colTag`, `noPool`.
  - `A.statsArch` is a sect-only snapshot taken before the builders run. Balustrade and platform colliders are now
    tagged too.
- The sect is unchanged: 150 008 tris, 214 664 verts, 33 chunks, 413 colliders, 272 lights, 22 ground prims.

### Numbers

| item | value | budget |
|-|-|-|
| town static mesh | 93.5 k tris / 146 k verts, 13 chunks | ≤ 180 k / 240 k |
| colliders / ground prims | 192 / 132 | ≤ 350 / 220 |
| lights / pools | 89 / 40 | ≤ 90 / 40 |
| build time | 58–160 ms (SwiftShader, varies with machine load) | ≤ +250 ms |
| town draws, `town med` | 12 main + 6 reflection + 3 folk + 1 fx = 22 | ≤ 25 |
| town tris drawn, `town med` | about 94 k main + 50 k reflection; folk 29 k issued | ≤ 120 k main |
| folk CPU, `town med` | tick 0.017 + draw 0.040 ms | ≤ 0.05 (draw includes its GL calls) |

`tools/perf.mjs` → `.perf/town-B.json`, compared with `.perf/town-A.json` (draws / tris / swMs, low → med):

| view | draws | tris | swMs |
|-|-|-|-|
| gate | 218 / 264 | 2.00 M / 2.69 M | 1579 / 2786 |
| rim | 173 / 181 | 0.87 M / 1.33 M | 1056 / 1932 |
| aerial | 130 / 153 | 1.94 M / 2.12 M | 1778 / 2600 |
| lake | 225 / 238 | 1.99 M / 2.43 M | 1555 / 2334 |
| spawn | 232 / 231 | 1.91 M / 2.30 M | 1247 / 1973 |
| town | 164 / 237 | 1.17 M / 1.71 M | 1084 / 1807 |
| gateVista | 257 / 280 | 1.31 M / 1.80 M | 1125 / 1853 |
| townBridge (new) | 265 / 263 | 1.73 M / 2.16 M | 1392 / 2212 |
| townNight (new) | 203 / 216 | 1.19 M / 1.64 M | 1245 / 2048 |
| townVista (new) | 209 / 228 | 1.40 M / 2.06 M | 1351 / 2154 |

- **Town views.** All are within budget at med: draws ≤ 300, tris ≤ 3.0 M, and swMs ≤ 1.1 × `gate med`.
- **gate.** The town adds +2 arch chunks in the main pass, +1 in reflection and the 雲裳 figure. That is +4 draws
  against an allowance of ≤ +10, and +1 % tris.
- **Other existing views.** No town draw reaches rim, aerial, lake or spawn. Their ± comes only from the randomly
  placed demo rabbits (`drawRabbits|kid`, up to +24 draws in a town view, counted twice with reflections) and roaming
  enemies.
- **Culling.** Shells draw to 700 m and details to 150 m (90 m at low). Folk instances are culled by `folkDist`
  (90 m, 60 m at low) plus a per-instance sphere test, and appear in reflections only at high. Mist is quality ≥ med.

### Verification

- **Walk tests.** These used the real controller through `XX.debug.step` with `KeyW` held.
  - Every bridge both ways never went airborne. One exception: starting the 歸家橋 west end inside the 沈家小院 wall
    was invalid; from the real landing (−42.6,−299.5) the player walks along the wall to the gate.
  - Swimming out works at all 18 河埠頭 by holding W and jumping: out of the water in 1.6–2.0 s.
- **Screenshots.** Saved in `.shots/townB/`:
  - aerial at noon and at dawn with mist;
  - 望鎮台 looking down;
  - the square, the 牌坊 and the 土地廟;
  - houses on the canal and the 迎仙橋 from the water;
  - the tea quay from above;
  - harbour and pavilion;
  - the 廊橋 at dawn;
  - night lanterns at 回春堂;
  - folk close-ups at the square, the tea house, the dojo and the harbour;
  - the reference prototype `reference-v4.png` for comparison: same canal / arch bridge / 粉牆黛瓦 layout, ours
    denser and lit.
- **Final runs.** `node tools/shot.mjs` (game) and `--url-hash '#dev'` (pristine demo island) are both OK: no errors,
  loop alive.

### Notes and open points

- The plaque atlas is full. The 雜貨鋪 幌子 glyph was dropped to make room for 南渡口. A new sign needs a free cell,
  either by sharing a style or by enlarging the atlas.
- The folk instance buffer is re-uploaded every frame: at most 40 × 64 B, a single `bufferSubData`.
- The drizzle (`cfg.drizzle`) is not implemented. It was an optional stretch and stays off.

## Visual / terrain fixer notes (AD-xx pass)
- Spires near the town (05 step 10) are pushed out / made smaller; this changes the spire-pine RNG consumption, so
  pines and rocks on the far spires differ from earlier builds (no gameplay data depends on them).
- New basin `lotusBay` (荷灣) and `W.town.bankNatural(x,z)`: natural banks get reeds, no revetment, no quay deck.
- Plaque atlas is 4 × 12 cells (1024 × 1536, 48 cells). CLOTH p2 ≥ 10 = glyph pennant (atlas cell p2 − 10),
  p2 3 … 9 = plain town cloth (藍印花布 dots on indigo); p2 0 … 2 unchanged (sect banners).
- FLAME p1 1 … 199 = small flame height scale (p1/128 m); 255 (sect) unchanged.
- Arch FS: near-camera stipple fade (< 1.6 m) and the see-through dither apply in game mode in the town only;
  `xaLamp.w` = town lamplight fill (warm low fill on walls near street level at night).
- Terrain FS (game only): no G5 facets and no stair contour banding on the town grid below 3.4 m (they drew a web of
  lines on the smeared canal banks).
- Budgets after the pass (`.perf/town-fix.json`): town 127k tris, 90 lights / 40 pools, 216 colliders, 131 ground prims;
  town med draws 210 (−11 % vs town-B); existing views tris ≤ +1 %; draw deltas there come from rabbits / mobs.

## Gameplay / UI fixer + final integration (AD-13, AD-23, L1–L5)

Files: `src/xx/05-world-early.js` (ambient roster + two boats, data only), `src/xx/45-town.js` (movers, folk buffer,
stalls, walker grounding), `src/xx/85-town-life.js`, `src/xx/80-hud.js` (dialog keys), `src/xx/50-player.js`
(prompt priority), `src/engine.html` (rabbit exclusion, `[XX town]`, game only), `README.md`. Nothing committed.

### What changed

- **AD-13 daily life.** `W.town.npcs` grows from 31 to 59 records (42 ambient; `bk` = bark group in 85's `BARKS`):
  2 more poled boats (`mover2` plies the north reach 鎮口潭 ⇄ above the 玉帶橋 in two lanes east of the moored b1;
  `mover3` runs the old loop half a lap behind `mover`, so they never meet) with polers `boatPoler2` / `boatPoler3`;
  washerwomen on 4 河埠頭 (any `anim:'wash'` NPC now snaps to the nearest flight); four stall keepers with static
  stalls (`stall: fruit | umbrella | fan | bun`: low table, goods, oil-paper parasol; built by `stall()` into the cell's
  detail chunk, one collider each) on the square, the square's west side, 玉帶巷 and 廊橋巷; strollers over the 玉帶橋,
  迎仙橋, 廊橋 and 歸家橋; three tea customers (one 說書的) at the porch tables; two children at the well; a porter, a
  farmer on 鎮西街, a woman on the 小西河 quay, an old man on 後街. Night roster (`night:true`): two lantern carriers
  on the quays, two people under the inn eaves, two under the tea-house awning (plus the existing 更夫).
  Day-only bystanders hide 19:30–05:30 and their prompt is off then (85 `syncProps`).
  - 45: `MAXF` 40 → 64; `MOVERS` generalises the single mover (every non-moored boat with a `route`, optional
    `phase`; its poler is the NPC whose `boat` names it); boat instances are ordered sampans first, ferry last and drawn
    with **one instanced draw per hull kind** (was one draw per boat), so 3 sampans + ferry = 2 draws.
  - Walkers re-ground at 10 Hz each (staggered), only within 100 m of the camera; a far walker re-grounds from
    above when it comes back; a ground query that would drop more than 0.8 m in one step retries from above (no falling
    off bridge decks). `folkTick` 0.012–0.047 ms/frame at med in the three town views (`.perf/town-folk10.json`; it was
    0.012–0.023 with 31 bodies), folk draw 0.03–0.06 ms (unchanged).
  - Interaction: bystanders reach 1.8 m; functional NPCs get `prio` 1.5 m in the prompt choice (50-player
    `interTick` scores `d − prio`), so 阿蓮 wins over the tea guests around her.
- **AD-23** `window.XX_noRabbit(x,z)` (85, town shelf + 2 m) is asked by the engine's `rbInitCand`, `rbSpawnNear`,
  `rbFlower` and `rbNextHop` through `xxCall` (game only; `#dev` unchanged): no rabbit spawns, wanders or flees into
  the town. Verified: 44 rabbits alive, 0 in town, 0 town candidates.
- **L1** 80-hud talk keys: `F` / `Enter` / `Space` only finish the text; afterwards `F` / `Enter` close a dialog with no
  numbered choice and never pick one (paid, travel and quest choices need `1`–`9` or a click). The key press that opened
  the dialog is ignored for 250 ms.
- **L2** `ferry()` refuses while a crossing runs (`RIDE`, cleared in the fade callback, 6 s safety); the 北碼頭 prompt
  and the boatman are off during the crossing.
- **L3** the dojo posts spawn within 14 m of the posts' centre and go beyond 19 m (was 40 / 60 m from the lot centre):
  none at home, hall, smithy, shop, tea house.
- **L4** a save with a `pos` and no `town` key is a pre-town (sect) save even with no earnings yet.
- **L5** the woodshed is off (no prompt, action refused with 「先去跟沈嬸說一聲吧。」) until 沈嬸 was spoken to.

### Verification (headless, scripts in the fixer scratchpad `fin2/`)

| run | result |
|-|-|
| fixes test `t1.js` (L1–L5, AD-23, roster / boats / washers / sitters / walkers / budgets, bridge stroller stays on the deck, 阿蓮 wins the prompt) | 21 / 21 |
| full playthrough `sx.json`: prologue q01–q10 (new game → 沈嬸 → woodshed → elder → 3 drills → crate fight → boatman → save + reload → letter → 下山道 → 拜入雲夢宗) + bamboo fight to Lv 2 + save / reload (level, exp, 靈石, 銅錢, disciple state, position kept) | 66 / 66 |
| every building action `sb.json` (woodshed now after stage 1) | 47 / 47 |
| old v1 save `so.json` / death + respawn `sdth.json` / 跳過序章 → old 73-assertion flow to the boss `f73` | 11 / 11, 12 / 12, 75 / 75 |
| `node tools/shot.mjs` game / `#dev` | OK, no errors, loop alive |

Numbers: `XX.town.stats` tris 130 276 (+3.1 k for the stalls), colliders 220, lights 90 / pools 40 (unchanged), folk 59.

### Perf (`.perf/town.json`, 13 views × low / med; compare with `.perf/final.json` and `.perf/town-fix.json`)

- Existing views vs `final.json`: tris within +2 % except `rim low` +9 % (+3 % vs town-fix; the rim view's rabbits
  moved off the town shelf); draws −12 … +7 % (`night` +12 / +13 draws, `rim` +10 / +9, rabbits and mobs per the
  per-path table, as in the fixer's run); swMs −15 … +9 %. JS update / render ms are 10–100 % higher than in
  `final.json` on almost every view including ones the town cannot touch (also in the fixer's run): machine load,
  re-measure before reading them.
- Town views vs `town-fix.json`: draws −2 … −32 % (town med 170, townBridge 185, townNight 152, townVista 242),
  tris −7 … +1 %, swMs −11 … +3 %.

### Still weak

- Stall keepers and bystanders are static or loop on fixed routes; no one walks into a building, sits on the 美人靠
  benches or buys at the stalls; walkers pass through each other and through the player.
- The north-reach boat turns in a tight radius at both ends; the boats have no wake and do not avoid each other at the
  小西河 junction (the two loop boats keep their spacing by construction).
- Night roster is small (7 people); no drizzle, no ambient sound.

## Addendum — realms STEP 2: the mortal stage (85, spec `docs/modules/realms.md` §3, §15 STEP 2)

- **鎮上差事** (`TASKS`): six givers hand out one task each. 許掌櫃 劈柴 6 木材, 吳貨郎 收青竹 5, 葉郎中 採藥 6 花草,
  阿蓮 新茶, 周鐵匠 送柴炭 8 木材, 許大娘 野兔擾田 (five 野兔).
  - A task is offered again 60 s after its hand-in.
  - 修為 = `XX.realm.taskXp(base)`. Past 凡人 each giver pays it at most twice per in-game day (RC-6).
  - The first hand-ins at 吳貨郎 / 葉郎中 each add a 武林秘籍殘頁.
- **Gathering**: 24 nodes (05 props `kind:'gather'`: 枯枝堆 / 竹叢 / 野花草) in and around the two meadows.
  - 〔F〕採集 takes 1.2 s, and moving cancels it. Each gather gives 1 item, or 2 with a 20 % chance.
  - 野花草 gives 艾草 / 金銀花 / 薄荷, with a 5 % chance of 七葉金創草.
  - A gathered node is hidden for 120 s.
- **兵器百解 lessons** (秦師父, from stage 4 and 凡人 3): 握兵 / 三連 / 身法 / 招式 / 實戰, one at a time and in order.
  Each pays quest 修為 + proficiency.
- **驅妖艾香**: 阿武 gives it at s4 → s5. At the crate, 〔F〕點燃艾香 takes 2 s and drives the guards away (a 凡人 cannot hurt
  them).
- **Shops**:
  - 回春堂: 易筋鍛骨丹 150 文 and 百年老山野參 120 文 (one of each per day).
  - 土地廟: 紫檀線香 15 文.
  - 錢朝奉: the third 殘頁, for 60 文 or a 前朝古錢.
  - 許掌櫃: 3 兔肉 → 酒菜.
- **秦師父**: 呈上秘籍殘頁 (three pages, 凡人 10+) → 《吐納心法》 + 小周天吐納.
- **Stage 7 tracker**: shows the realm's sub-steps a–e. 族長 gives the 薦書 only at 後天 (`m.r ≥ 1`).
- **鏢局 board**: deliveries also pay 修為. Hunt jobs need 後天.
- **Day**: the in-game day advances on an inn night's sleep or on a time-of-day wrap.


## Addendum — realms STEP 5 (85)

- `joinSect()` no longer unlocks flight. A non-immortal joiner receives 開脈通玄靈丹 `pill_04` and 心法 《雲夢引氣訣》 (`yinqi`)
  from the elder, with a hint to the 洗靈池 (大殿東側). Flight follows `joined && immortal` (87, realms.md §6.4).
- Items: 靈泉水 `lingquan` (kind `brk`, from the 靈泉 at the 寒潭觀景台, once per in-game day); `pill_05..pill_10`
  (later-realm pills, debug only for now). 紫檀線香 `it_44` clears 內息紊亂 **and** 靈氣逆衝.

## Realms review fixes (2026-12-17, final integration)
- **Pay window**: paid 修為 hand-ins per giver (`paid[k]`) count inside a 20-minute window of *play time* (`town.pt`, `town.paidT[k]`):
  凡人 4, 後天+ 2. An inn sleep (`newDay`) no longer resets it (it resets only the shop stock). Capped hand-ins still give coins / items
  and say 「這陣子的活兒夠了，過些時候（約 N 分鐘）再來吧。」
- **Gather nodes persist**: `town.gn[nodeId]` = seconds until the node regrows (≤ 120), written on every `save()` and restored at load /
  `begin`; a reload no longer refills all 24 nodes.
- 凡人 task 修為 = `base + 3·lv` (62 `taskXp`).
