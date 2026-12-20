# atmo — 天光雲霧 (sky, light, mist, cloud sea, ambient life, post-processing)

Files: `src/xx/35-atmo.js` (late module), plus sky / fog / light edits in `src/engine.html`, every one marked
`[XX atmo]` and gated on game mode through the build-time constant `XA = XXG()` (`#dev` keeps the demo look).

## What it does

- **Light + sky palette.** `window.XX_light` (chained after any earlier hook) replaces `L.sun / amb / hor / horSun /
  zen / disk` with a hand-painted palette interpolated over `S.tod` (keys: night, dawn 6.3, morning 8.5, day 12.5,
  afternoon 15.8, dusk 17.7, night 19.3+). The engine still owns the sun / moon direction and the sun-to-moon
  hand-over. Default time is a golden morning (08:30).
- **Painted sky.** `skyBase()` (COMMON) blends the analytic sky into a gradient built from the same `uZen / uHor /
  uHorSun`, with a wide warm sun glow; sky, fog, water reflection and cloud sea therefore always agree. `skyFS`:
  softer, streakier, brighter cloud layer; below the horizon the sky is the mist colour.
- **Layered height mist.** `fog()` (COMMON) adds an exponential mist layer resting on the cloud sea, integrated
  analytically along the view ray: spire bases and waterfall feet dissolve, tops stay crisp. Every engine and module
  shader that calls `fog()` gets it for free. Shadow tint (`shTint`) is cooler / more teal in game.
- **Cloud sea.** One fullscreen ray-plane pass in `XX.drawFxLate` at `XX.world.cloudSea.y` (thickness from the same
  object): two-step parallax billows, sun-lit normals, soft depth fade against the terrain (`uSceneD`), distance fade
  into the horizon colour. A second sparse plane (`wispY` above the cloud top) draws drifting mist banks between the
  spires. When the camera is inside or under the layer the view dissolves into mist.
- **Ambient life** (stateless instanced sprites animated in the vertex shader, wrapped around the camera; they use
  **no** engine particles): 320 petals, 150 spirit motes (靈光), 27 distant birds in 3 flocks, 28 mist puffs at the
  waterfall bases. Colours and densities follow `XX.zone` (id `maple` / `bamboo`, else kind `safe / scenic / wild /
  boss`). In addition, gold / maple / blossom trees within 46 m of the player shed real leaves through the engine's
  `spawnPart` kind 1 — capped at about 110 live, and skipped when `parts.length > 2300`.
- **Post** (`XX.post`; at high/ultra the scene is RGBA16F and the pass reads `SF.color`, no `grabScreen`; ACES `xaFilm` with a small toe lift/saturation restore, DoF around the player, contact shading, NaN/Inf-sanitised input): `grabScreen` → quarter-res bright pass → separable blur (+ an eighth-res wide level at
  `med`+) → colour grade on the canvas (soft S-curve, lifted teal shadows, warm highlights, saturation, vignette, a
  little dither) → bloom added with a *screen* blend so glows never clip → at `high`+ a sun glow / light-shaft pass
  built from sky visibility in `uSceneD`. Anything brighter than about 0.8 blooms, so lanterns, VFX and water glints
  glow without extra work.
- **Water**: the scattering colours in `waterFS` are jade-teal in game; wind is calmed to 0.38.

## Public API — `XX.atmo`

| Member | Meaning |
|-|-|
| `XX.atmo.set({...}) -> cfg` | change knobs (unknown keys ignored, numbers / booleans coerced). `tod` (hours) is accepted too. |
| `XX.atmo.get() -> object` | copy of the knobs plus `tod` and `preset`. |
| `XX.atmo.preset(name) -> bool` | `'dawn' \| 'morning' \| 'day' \| 'dusk' \| 'night' \| 'mist'`. Resets the weather knobs (`fog, mist, wisps, cloud, bloom`) and applies the preset. `false` for an unknown name. Emits `'atmoPreset'(name)`. |
| `XX.atmo.presets` | the preset table (add your own: `{tod, fog, mist, wisps, cloud, bloom, ...}`). |
| `XX.atmo.current` | name of the last preset applied (default `'morning'`). |
| `XX.atmo.cfg` | live knob object (prefer `set`). |
| `XX.atmo.keys` | palette key list `{t,name,zen,hor,horSun,sun,amb,mist,fogK,mistK,lamp,sat}` — edit in place to retune. |
| `XX.atmo.palette` | palette of the current frame (same fields + `disk`, `night`). Read-only. |
| `XX.atmo.lamp` | 0..1 "lanterns should be lit" (0 by day, ~0.6 dawn / dusk, 1 at night). For arch / hud. |
| `XX.atmo.night` | 0..1 engine night factor of the current frame. |
| `XX.atmo.weather(mode[,snap]) -> bool` | `'auto'` (6-minute cycle: cloud cover ±.29, valley haze) `\| 'clear' \| 'cloudy' \| 'fog'`. |
| `XX.atmo.wantHDR() / isHDR()` | HDR wanted (post+film+tier≥high, hysteresis on governor flips) / currently active. |
| `XX.atmo.quality() -> 0..3` | effect tier derived from the engine quality (`low, med, high, ultra`). |

Event: `XX.on('atmoPreset', name => …)`.

### Knobs (defaults)

`enabled true` (false = engine's analytic sky, no mist, no cloud sea, no post), `sky 1`, `fog 1` (aerial density),
`mist 1` (height-mist density), `mistFalloff 20` (m), `cloudSea 1`, `wisps .65`, `wispY 30` (m above the cloud top),
`post true`, `bloom .5`, `bloomThresh .8`, `contact .82` (high/ultra), `film true` (ACES + float targets), `dof 1` (0 off / 1 自然 / 2 人像), `grade 1`, `sat 1.06`, `exposure 1.04`, `vignette .32`, `shafts .68`,
`petals 1`, `motes 1`, `birds 1`, `leaves 1`, `fallMist 1`, `cloud .44` (sky cloud cover → `S.cloud`),
`cycle false`, `cycleSpeed .25` (game hours per real minute; drives `S.todFlow / S.todSp`).

### Quality scaling

| engine quality | cloud sea | sprites | bloom | shafts |
|-|-|-|-|-|
| low | 1 parallax step, no normals | 50 % | 1 level | off |
| med | full | 80 % | 2 levels | off |
| high / ultra | full + volumetric clouds / valley bank | 100 % | 13-tap, 2 levels | on |

Cost at `high`: 1 fullscreen blended pass (cloud sea), 4 instanced sprite draws (≈ 525 quads), 1 screen copy,
7–9 quarter / eighth-res passes, 1 fullscreen grade, 2–3 fullscreen blended adds.

## Engine edits (`[XX atmo]`)

- `const XA = XXG()`; COMMON uniforms `uXA` (mist top y, mist density, 1/falloff, painted-sky amount) and `uXAMist`
  (mist colour); `setCommon` uploads them from `L.xa` / `L.mist` (defaults set in `updateLight`, so nothing breaks
  without this module).
- `skyBase`, `fog`, `shTint` in COMMON; `cloudD`, cloud colour and the below-horizon colour in `skyFS`.
- terrainFS: the world module's under-cloud fade now targets `uXAMist`.
- waterFS: jade scattering colours.

For other shader authors: just call `fog(col, worldPos)` as documented — the mist is included. Do not declare
`uXA` / `uXAMist` yourself (they are in COMMON).

## Verified

- Build + headless run: no load errors, no `XX.errors`, loop alive, at engine quality `high` and `low`.
- Presets `morning, dusk, night, dawn, mist` switched at run time; `set({post:false})`, `set({enabled:false})`,
  the day cycle and an unknown preset name exercised without errors.
- `#dev` (demo mode): no errors, demo sky / fog unchanged.
- Relative cost under the software rasteriser, quality `low`, 960×540: 2662 ms per frame with everything on, 2583 ms
  with `post:false`, 2474 ms with `enabled:false` — the whole module adds about 8 % there (post about 3 %).
- Screenshots (1280×720, quality `high`) from the world module's viewpoints plus variants, in `.shots/final/`:
  `atmo_spawn_vista.png`, `atmo_stairs_from_gate.png`, `atmo_waterfall_lake.png`, `atmo_boss_arena.png`,
  `atmo_aerial.png`, `atmo_overview_top.png`, `atmo_cloudsea_lookdown.png`, `atmo_rim_morning.png`,
  `atmo_rim_dusk.png`, `atmo_rim_night.png`, `atmo_spawn_dusk.png`, `atmo_spawn_night.png`.

## Known gaps

- `cycle:true` sets `S.todFlow`, but the hour only advances in rendered frames; it was not seen moving in the
  headless test (which used `XX.debug.step`), so the day cycle is untested end to end.
- Frame rate was only observed under the software renderer (~1 fps regardless of settings); the real-GPU cost of
  the cloud-sea pass (up to ~50 noise lookups per covered pixel at `med`+) and of the post chain is unmeasured.
- The cloud sea is a shaded plane, not volumetric: seen from far above it reads as a soft sheet with gentle billows
  rather than towering cumulus, and it has no parallax when the camera dips into it.
- The water surface is not in the scene depth, so a cloud-sea pixel can never be hidden by water alone (not an issue
  with the current map: every water body has terrain under it above the cloud top).
- Light shafts are a screen-space sun glow from sky visibility; they only show when the sun is on or near the screen.
- Waterfall mist puffs use `W.fallImpact` / `W.waterfalls` at load; falls added later are not picked up.
- The sky has no extra lantern or star work; the night look relies on the engine's stars and moon plus the palette.
- Settings are not persisted (the hud may store `XX.atmo.get()` and re-apply it with `set`).

## Requests to other modules

- **arch**: light lanterns / windows from `XX.atmo.lamp` (0..1) and give them emissive colours above ~0.85 so the
  bloom picks them up; all structures should go through `fog()` so they sit in the mist.
- **hud**: a 畫面 settings group could expose `XX.atmo.set({post, bloom, vignette, petals, motes, cloudSea})` and the
  presets (suggested labels: 破曉 dawn, 晨光 morning, 白晝 day, 黃昏 dusk, 月夜 night, 霧隱 mist).
- **combat / fx**: additive VFX brighter than ~0.8 already bloom; avoid stacking a second glow pass.
- **world**: the main fall reads as a flat teal ribbon from the spawn vista; a brighter, whiter lower third would
  blend better with the mist at its foot.
- **quests / story**: `XX.atmo.preset('mist' | 'dusk' | 'night')` is cheap to call for set pieces (boss arena at dusk…).
