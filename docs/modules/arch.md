# arch — 雲夢仙宗建築 (procedural architecture, stairs, lanterns, collision)

File: `src/xx/40-arch.js` (late module, no engine edits). Everything is meshed once in `XX.onReady` from
`XX.world.sites` / `XX.world.stairs` into **one** vertex + index buffer (32-byte vertices, `Uint32` indices), split
into per-building chunks that are frustum- and distance-culled (one `drawElements` per visible chunk, one program
`xaArch`). Current totals: ~149 k triangles, 213 k vertices, 32 chunks, 9–14 draw calls per view, build ≈ 0.2 s.

## What is built

| kind | where | notes |
|-|-|-|
| 主殿 `hall` | site `hall` (0,25) ×1.15 | 重檐歇山: 2.4 m 須彌座 platform with balustrades, front stairs (9 m wide) + two side stairs, 8-column porch, lattice doors, painted beams, 斗拱 band, lower hipped skirt roof, lit upper storey, hip-and-gable top with ridge, 鴟吻, gable walls; plaque, 19 hanging lanterns, banners. Hall body is solid (doors drawn closed). |
| 寶塔 `pagoda` | `pagodaE` 7 floors octagonal, `pagodaW` 5 floors hexagonal ×0.85 | tapering tiers, upturned eaves with a lantern on every corner, 塔刹 finial, balustraded base with 4 steps; solid. |
| 樓 `tower` | `tower` 摘星樓 (peak) | square 3-storey variant of the pagoda builder. |
| 涼亭 `pavilion` | `pavLake`, `pavMaple` (double roof), `pavStair` (single); plus **望雲亭** (id `pavVista`, added by arch at the west rim beside the spawn, not in world data) | hexagonal / square by site order, 0.42 m base (steppable from any side), benches with rails on closed sides, stone table + stools. |
| 牌樓 `gate` | `gate` ×1.2 | 三間四柱三樓: stone drum bases, plaque both sides, three hip roofs, lanterns. |
| 結界門 (torii-like) | boss-arena entrance (end of `swordRoad`), heads of `stairsLake`, `coldStairs`, `mapleClimb` | curved top beam, glowing talismans, plaque. |
| 石橋 `bridge` | `bridgeYun` (34 m over the chasm), `bridgeXi` | arched deck from `site.a` → `site.b`, spandrel walls with a single elliptical arch, arch ring, balustrades, lanterns. **Walkable.** |
| 長階 | every `XX.world.stairs` path | real stepped treads (0.5 m run, height sampled from `hAt`), kerbs; full balustrades on the 10 m wide 登仙階, kerb posts on mountain paths. |
| 石燈籠 | every `lanternPath` site, plaza ring, hall, bridges, shrine | emissive, collider. |
| 劍冢 `altar` | `altar` | 3-tier round dais (walkable), 11.5 m stone sword with rune line, ring of 9 giant swords outside the paved arena (some broken), 4 braziers (always lit), 6 banners. |
| 石龕 | `shrine` (minor altar) | small stone shrine + two lanterns. |
| 香爐 | plaza (0,−3) | bronze ding on a two-step plinth. |
| 觀瀑台 | terrace west rim | balustrade arc (139°–210°) with hanging-lantern posts. |

Look: curved eaves are real geometry (`roofSkirt`: concave sag profile + cubic corner upturn + outward tip sweep,
hip ridges with rising tips, drip-tile fascia). Tile rows, ashlar joints, lattice / paper windows, 斗拱, painted
beams and banner emblems are procedural in the fragment shader. Lighting: engine sun / ambient / fog via
`setCommon`, toon terminator, **receives** engine shadows (`treeSh`), baked vertex AO darkens walls under eaves and
gates direct light there, fresnel rim, glazed-tile specular. The roof underside is the same surface seen from below
(dark red rafters). Meshes do not cast engine shadows; a screen-space contact shadow is drawn around the big
footprints instead.

Lights: lanterns, paper windows and stone lanterns follow `XX.atmo.lamp` (fallback `L.night`); braziers, runes and
the burner are always lit. Emissive values exceed 1 at dusk / night so the atmosphere bloom picks them up. Two extra
passes in `XX.drawFxLate`: additive halo sprites on every light point (all qualities) and screen-space light pools
that light terrain / steps / walls around each light (quality `med`+).

## Public API — `XX.arch`

| Member | Meaning |
|-|-|
| `XX.arch.ready` | `true` after the build (also event `XX.on('archReady', arch => …)`). |
| `XX.arch.lights[]` | `{x,y,z,r,color:[r,g,b],k,kind,always}` — world-space light points (272). `kind`: `'lantern' \| 'stone' \| 'fire' \| 'rune'`; `always` = lit by day too; `r` = glow radius (m); `k` intensity. Static after `archReady`. |
| `XX.arch.buildings[]` | `{id,kind,name,x,y,z,yaw,r,h}` — one per structure (site ids, plus `pavVista`, `burner`, `barrier:<name>`). `r` footprint radius, `h` height. For maps / quests / spawn exclusion. |
| `XX.arch.find(id) -> building \| null` | lookup in `buildings`. |
| `XX.arch.nearestLight(x,y,z,maxD=30) -> light \| null` | |
| `XX.arch.lamp() -> 0..1` | lantern factor in use this frame. |
| `XX.arch.chunks[]` | `{name,i0,n,x,y,z,r,far,refl}` draw chunks (debug). |
| `XX.arch.stats` | `{tris,verts,chunks,colliders,lights,blobs,drawn,buildMs}`. |
| `XX.arch.cfg` | knobs below (live). |

Knobs (`XX.arch.cfg`): `enabled true`, `lampMin 0` (floor for the lantern factor, e.g. `1` forces lights on),
`lampGain 1` (emissive multiplier), `halos true`, `haloGain 1`, `pools true` (`'force'` = also at quality low),
`poolGain 2`, `poolRadius 5.5` (× light `r`), `poolDist 110` (m), `blobs true` (contact shadows, `med`+),
`drawDist 1` (multiplier on chunk far distances), `rim 1`.

Collision / walking (registered at ready): 413 entries in `XX.colliders` (marked `arch:1`) — hall body and upper
roof box, porch columns, platform sides, balustrade spans, pagoda cores, pavilion columns / benches / table, gate
piers, lantern posts, swords, braziers, banners. One `XX.groundFns` entry (`arch:ground`): platforms, all stepped
flights, pagoda / pavilion bases, altar tiers, burner plinth, both bridge decks and every stair path (stepped
heights matching the mesh).

Quality: `low` = no light pools, no contact shadows (halos stay). Chunks have far distances 800–3000 m; in the
reflection pass only chunks near water are drawn (lake pavilion, creek bridge, shrine, low stair ends, lantern rows).

## Verified (headless, software renderer)

- Build + run: no load errors, no `XX.errors`, loop alive at quality `low`, `med`, `high`; `#dev` unaffected.
- `XX.debug.step` walks with the real controller: hall front stairs → porch (y 42.76, stops at the door wall),
  hall side stairs → terrace, 渡雲橋 end to end and on up 橋東階 (deck y 40 → 42.2 → 40, never airborne),
  into 半山亭 (stops at the stone table), pagoda base (4 steps, stops at the wall), altar dais (3 tiers, stops at
  the sword), 望雲亭 (closed back, no fall off the rim).
- All 8 stair paths followed waypoint to waypoint in both directions (16 runs): completed, never airborne,
  including the passes under the barrier gates.
- Looks checked against ref1 (1280×720, quality `high`): `.shots/final/arch_hall.png`, `arch_pagoda.png`,
  `arch_pavilion.png`, `arch_gate.png`, `arch_bridge.png`, `arch_stairs.png`, `arch_arena.png`,
  `arch_spawn_vista.png`, `arch_dusk_hall.png`, `arch_night_stairs.png`; plus `arch_dusk_pagoda.png` (960×540, `med`).
- Light pools and contact shadows confirmed by on/off screenshot comparison (pools at night on 登仙階; the contact
  shadow by pixel difference around the hall — it is subtle).

## Known gaps

- Frame rate on a real GPU is unmeasured (software renderer only). The light-pool pass is the one fill-heavy part
  (one instanced quad per light within 110 m, fullscreen when the camera is inside a pool); set
  `cfg.pools=false` or lower `poolDist` if it shows up.
- Buildings do not cast engine shadows (no hook in the shadow pass); only the soft contact shadow fakes it.
- Roofs are not walkable: a flying player is pushed out by the hall / pagoda collider boxes; landing on a pavilion
  or gate roof falls through to the ground.
- The hall and pagodas are solid; there are no interiors.
- Balustrade colliders on the 登仙階 are boxes per 2.5 m span, up to ~1.5 m taller than the rail at their low end.
- The reflection pass draws the flagged chunks but was not checked visually over water.
- 摘星樓 was only seen through foliage; no close inspection of its proportions.
- The contact shadow also darkens the lowest ~0.9 m of anything standing inside the footprint band.
- Plaques use a canvas-2D text atlas (12 cells); it relies on a CJK serif font being available on the device.
- No per-building LOD meshes (only distance / frustum culling); total geometry is small enough not to need it yet.

## Requests to other modules

- **world**: `pavVista` 望雲亭 at (−40.9, −11.9) and the incense burner at (0, −3) are arch additions — keep
  scatter / spawns clear of them (or add them to `W.sites`). A few trees stand close to 摘星樓 and hide it.
- **enemies**: use `XX.arch.buildings` (`r`) to keep spawns out of structures; the arena centre (r 6.4) is a raised
  dais with a sword collider (r 1).
- **atmosphere**: `XX.arch.lights` is available for extra glow / fireflies; arch already draws halos and pools, so
  avoid a second glow on the same points.
- **hud / map**: `XX.arch.buildings` has names and positions for map icons.
- **engine owner**: a shadow-pass hook would let the buildings cast real shadows.
