# ENGINE_MAP — /home/user/xianxia/demo_code.html (6581 lines)

Consolidated from chunk_1..9.md + datapack.md, spot-checked against source. Line numbers refer to `demo_code.html`.

## 1. Architecture and frame order

One classic `<script>` (`'use strict'`, 414-6581), custom WebGL2, no libraries. Layout: CSS 8-144; static DOM 149-412; constants/math/noise 416-446; analytic terrain 448-498; GL bootstrap 501-511; height API 513-523; GLSL prelude `COMMON` 525-678 (prepended to every shader by `program(vs,fs,name)` 2023); shader sources `SRC.*` 680-2018; meshes/rocks 2040-2278; character pipeline 2295-3225; map editor + `.skymap` 3227-3513; model import `MD` 3515-3829; buildings `BD` 3830-4207 and 4585-4652; procedural kid/horse/rabbits 4209-4582; props library 4654-4820; combat/SFX 4837-4905; particles/field/raft 4991-5250; global state `const S` 5269; `buildWorld()` 5275-5312; `initGL()` 5314; light 5342-5367; `setCommon(p)` 5368; locomotion + camera 5703-5774; `render(dt)` 5804-5856; `loop` 5950-5953; input 6115-6133; bootstrap IIFE 6136; sword trail 6139; mobile pad 6168; five-element equipment 6229; target lock 6340; magic orb + mana 6477.

- Boot (6136): `buildWorld → edInit → buildAquatic → initGL → setQuality → resetRaft(55) → scene(9) → chInitUI; chRestore().then(gcAutoClaris) → edInitUI; mdInitUI; bInitUI; uiInit; lbInit → hide #loading → rAF(loop)`.
- Frame (5953), one try/catch: `tickRock; waterfallFX; combatTick; update; edTick; render`, then `autoQuality; profTick; hud`. Any exception stops the loop permanently.
- `render` (5805-5856): `updateLight → updateCasters → renderTreeSM → fieldStep → rippleStep → renderPadMask → ensureSceneFB`; opaque into 4x MSAA `SF.ms`: terrain → `drawTrees` → `drawGrass` → `drawWeeds` → `drawAquatic` → props → `drawRaft` → line 5821 `chUpdate; drawChar; drawKid; drawRabbits; drawGeo; mdDraw; bDraw` → `drawRocks` → `drawCapGrass` → `drawFootprints` → `drawParticles(0)` → sky (5826, fullscreen, depthMask off) → `drawWaterfall` → line 5828 `chgUpdate; drawCharge; drawSwordTrail` → blit to `SF.res` and canvas (5830-5833) → `renderReflection` (mirror about y=0; draws at 5802) → water pass (units 8/9/10) → `drawParticles(1)` → `mdGizmo`.
- House style for extension: rebind a function declaration, `{const _u=update;update=function(dt){_u(dt);...}}`. Existing wrappers: `update` 4065, 4582, 6272, 6418, 6565; `render` 6464; `attack` 6404; `doHit` 4581; `bParts`/`bVariants` 4114, 4121, 4588, 4645; `chUpdate` 2678, 3213.

## 2. Player, camera, input

State (5269-5270): `S.player` (`P`) = `{x:-70,z:10,y,yaw,vx,vy,vz,ph,air,fly,flyT,swim,dodge,dcd,ddir,dback,airDash,land,atk,atkHit,onRaft,rt}`; `S.cam={yaw,pitch,dist,pos}`; `S.keys` (Set of `e.code`); one-shots `S.act.{jump,dodge}`; touch `VPAD.{act,m,mx,mz}` (6169). `S.hp` is the horse gait phase, not hit points.

Functions: `update(dt)` 5743 (hit-stop scales dt by .06; move vector 5744; run 5746; speeds 5750: walk 3.2, run 7, horse 7/16, swim 2.2/3.4, fly 11/19; dodge velocity 5755; world clamp ±(HALF-10) 5756; slope limit 1.6 at 5757; collisions `rockCollide; mdCollide; bCollide` 5759; `envUpdate` 5770; camera orbit 5771-5774, clamped above `hAt`/`waterH`, `HIT.shake`). `moveActions` 5712: jump (`JUMP_V=7.4`, `GRAV=22`, hold Space lowers gravity), Space in air enters `P.fly` (5717; `poseCharacter`/`gcUpdate` play the sword-flight pose), Space again drops; dodge 5720-5724 (`DODGE_T=.34`, cooldown .6, one air dash). `verticalMove` 5725: fly (Space up, Ctrl down, ceiling 220 at 5727), air, landing squash, `groundAt` (terrain + `mdTopAt` + rock tops), swim when water depth > 1.15. Horse `toggleHorse` 5080; raft `RAFT` 5115-5175, `raftDeck` when `P.onRaft`. Projection 5806: FOV 58°, near .08, far 5000 (duplicated in `tgUI` 6453). Teleport: `place(x,z,yaw,pitch,dist)` 5995 (does not set `y`).

| Key | Action | Line |
|-|-|-|
| WASD / arrows | move (camera-relative) | 5744 |
| Shift | run / fly boost | 5746 |
| Space | jump; in air = sword flight; hold = rise | 5714-5719, 5726 |
| Ctrl | descend while flying | 5726 |
| C | dodge (air dash once) | 6132 |
| F, J, left tap (<6 px, <260 ms) | `attack()` | 6132, 6119 |
| V | `slash()` grass cut | 6132 |
| G hold / release | `chgStart` / `chgRelease` (3 s, 6 s tiers) | 6133 |
| Right-click short press | magic orb `mgCast` (30 of 100 mana) | 6569 |
| E / T / Z, middle mouse | `interact` / `tgLock` / `tgUnlock` | 6467 |
| I / K / Shift+K / Esc | equipment panel / cycle element / cycle tier / close | 6309, 6330 |
| H, R, Y, Q, X, N, B | horse, raft, sail, crate, clear crates, reset raft, drop bodies | 6132 |
| 1-4 | quality low/med/high/ultra | 6130 |
| U / L | toggle `body.noui` / LOD debug | 6131 |
| Tab; Ctrl+Z/Y/S/O/D; editor 1-8, `[ ]`, G/R/T, Del, F | map editor | 6122-6129 |
| Drag / wheel | orbit (pitch -1.35..0.45) / zoom 2..90 | 6117-6120 |

Where to add: lock-on already exists (`TGT` 6342, range 9, keep 13, kinds rabbit/rock/raft/bld) — add an `enemy` kind in `tgPos` 6349, `tgValid` 6355, `tgScan` 6362, `tgDo` 6384. Dash = existing dodge (tune 5723/5755). Double-jump: branch at 5717 before the fly transition (e.g. second Space = jump, hold or third = flight). Sword flight exists (5726-5732, trail `gcFlyTrail` 3122). Skill casting: new one-shot flags or a separate `keydown` listener plus an `update` wrapper appended after 6565; free keys once sandbox keys are retired: 1-4 (move quality elsewhere), Q, R, X, Y, H, B, N.

## 3. Character pipeline

- `CH` singleton (2424): one VAO, bone matrices in RGBA32F on TEXTURE15, diffuse on TEXTURE14; `chBuild` 2438, `chUpdate` 2496, `drawChar(refl)` 2511 (per-material pass + inverted-hull outline; returns unless `#cChOn` checked and `CH.ok`). `CH.wristW` = right-hand world position; `CH.model`; `chToWorld`.
- Loaders: `parsePMX` 2296; `parseGLTFChar` 2572 (GLB/glTF/VRM baked to PMX-shaped `md`, bones renamed to MMD Japanese names — the animation contract).
- Built-in model: `gcLoadClaris` 3216 reads DOM `#clarisGLB`. That tag was stripped from `demo_code.html`; in `/home/user/xianxia/demo_original.html` it is a separate `<script type="application/octet-stream" id="clarisGLB">` at line 6582, after the main script. The final build must re-attach it. Licence CC BY-NC 4.0; credit overlay `CLARIS_CREDIT` 3215 must stay.
- Clip player `gcAnimInit` 2688: `C={idle,walk,run,dodge,fall,atk[3],charge,release,yujian}` by regex on clip names; `gcPlay` 2747; state machine `gcUpdate` 2749-2781.
- Attack animation (2757): rising edge of `P.atk>0` plays `C.atk[g.combo%3]` at rate 1.45, combo resets after 1.2 s; `g.relReq=1` plays `C.release` (2758); `CHG.on` loops `C.charge` (2760). No dedicated skill clips: skills must reuse atk1-3/charge/release/dodge/yujian. Add `g.skillReq={clip,rate}` beside 2758.
- Procedural fallback `poseCharacter` 2366 (`st.mode` jump/dodge/fly, swing from `st.atk`).
- Costume and extras (Claris-name dependent): hanfu `hfBuild` 2901-3055, ribbons `RIB` 3073-3120, sheath 2796, hair physics 2836, sword-flight pose 3056-3072, sword trail `SWT` 6139-6166, five-element overlay `elMat` 6258 (`uElK,uElA/B/C,uElG`).
- `drawKid` is hard-disabled (4469). `KM` builder 4217 + `'kid'` toon shader 4370 + rabbit pipeline remain the cheap rigid-part creature path.

## 4. World

- Grid: `N=512, CELL=2, HALF=512` (±512 m), `RN=1024` road field (422). `heightFn(x,z)` 474-495 analytic (plateau, hill at (-70,10), terraced ring in 13 m steps, sea x>115, river, waterfall `WF` 449, `MESAS` 462, `SITES` 454). `buildWorld` 5275 bakes `H`, road field, 85 rocks, 140 trees, `maskData` (R grass, G flower, B dry, A AO). Runtime API: `hAt(x,z)` 523 (use this), `hBase` 515, `waterH` 4994 (0 wherever `hBase>=0`; water plane y=0), `groundAt` 5709, `nAt` 4998, `maskAt` 4999, `flowAt` 4996. GLSL mirrors: `hgt`, `hgtR`, road functions 586-596.
- Heightfield is single-valued: no overhangs or undersides. Floating peaks = steep islands rising from y<0, with the y=0 water plane restyled as the cloud sea, or separate meshes.
- Hard-coded geography: `riverZ` (JS 496, GLSL 600), river x-extent, coast x>104, sand below y 2.8 (774), roads only above y 3.5, single waterfall (`WF`, `drawWaterfall` 5787, `uWF` 1375, `waterfallFX` 5945), weeds 5451, `WEED_SITES`, spawn clearing at (-70,10) (5284-5291), `RAFT.X` 5115.
- `.skymap` (3310-3338): `SKYMAP1\n` + JSON meta `{build,models,instances,grid,settings{tod,cloud,aer,wind,player},geo}` + changed 32×32 blocks (int16 height×100 + mask) + model bytes, gzipped. `edLoadBytes(u8,name)` 3331 rejects other `N`; all height edits go through `edRegion` 3256 / `edCommand` 3278.
- Buildings: 4 m grid (`BC=4`), cell types `BT` 3832, rules `B_RULES` 3848 (+`hong` 4586) → variant → `bParts(ci,cj,info)` 3894 emits rows `[shape,wx,y,wz,w,h,d,yaw,zTilt,spin,r,g,b]`; 5 shapes only (box, gable, pyramid, cylinder, cone); `bRebuild` 3969, `bDraw` 3978, `bCollide` 4010, palette `PAL` 3888, `BD.era` 0/1; city set `b2Frame/b2Shop/b2Gate/b2Hong/b2Truss` 4590-4643 with dispatcher 4645. Closest base for temples: case `keep` 3928 with `roofX`/`swallow`. Programmatic placement: `bSet(bIdx(ci,cj),t); bFlushMask()` (see `bDemo` 3996). `bldFS` 1866-1871 auto-tiles sloped faces and bricks any red-dominant vertical face.
- Props: `PROPS` 4683 (22, incl. `lantern`, `shrine`) via `PB` 4656; instances via `mdNew` 3675; collision `mdCollide` 3755, standable tops `mdTopAt` 3763.
- Rocks/cliffs: `buildRockVariant` 2131, `buildMesaRocks` 2189, `buildCliffRocks` 2205, cap grass 2248, terrain cliff look `g5Vor3` in `terrainFS`. Trees: `buildTreeMesh` 2042 (3 types; leaf palette 2001-2003, bark 1968-1970). Grass `bladeVS/FS` 1029-1105 (palette `grassBase` 545-547), flowers 1106-1136 (petal colour 1132), cut texture on unit 6.

## 5. Atmosphere

- `updateLight` 5342-5367 from `S.tod`: fills `L.sun, L.dir, L.zen, L.hor, L.horSun, L.amb, L.night, L.morn, L.disk`; constants `A_BR, A_KM, A_OZ, MORN` 5344; night `NZ, NH` 5364; `nightA=[.10,.135,.23]`, moon `[.30,.37,.56]`. `skyDayJS` must match GLSL `skyDay` 566-573 (saturation `*1.35` at 573, dawn tint 572).
- `fog()` 578-585: extinction `vec3(.62,.90,1.38)*uFogD`, height factor 15-140 m, inscatter `uHor → uHorSun → uZen`; `uFogD=.0021*S.aer` (5373).
- `skyFS` 873-903: clouds `cloudD`, `uCloud=S.cloud`, `uCloudW=S.cloudOff`, sun disk, stars, moon; below-horizon colour `uHor*.92` at 902 (cloud-sea colour goes here).
- Knobs in `S`: `tod` 10.5, `cloud` .45, `aer` 1.2, `wind{s:.4,d:200°}`, `todFlow`, `todSp`, `gC` (`uContrast`, grass only). Presets 5992: sunrise 6.25, noon 12, dusk 17.7, night 23. Shadow tint `shTint` 560.
- Post-processing now exists (game mode): the atmo module's `XX.post` runs bloom, DoF, contact shading, ACES and grade on the finished frame (RGBA16F `SF.frame` in HDR mode; see XX_API.md addendum "HDR scene"). `#dev` keeps the plain blit.

## 6. VFX, particles, audio

- Particles: `spawnPart(x,y,z,vx,vy,vz,col,size,asp,life,kind)` 5013, `PART_MAX=3000`; kinds 1 petal/leaf, 2 drop, 3 mist (blended pass), 4 debris, 5 unfogged glow spark (`parts[parts.length-1].g` overrides gravity). `puff` 5711, `splash` 5015, `burst` 4874, `PETAL` 5018.
- Shock rings `rings.push({x,z,R,str,speed,max})` 5011 (4 visible; bend grass, roughen water, push bodies); `addRipple` 5010; grass cut via `cutData` (pattern `slash` 5069, `mgCutGrass`); rock cracks `HIT.u`.
- Feel: `HIT.stop`, `HIT.shake` 4838. Audio: only `sfx(type,k)` 4854 with `'swing'|'hit'|'break'` (procedural WebAudio, gated by `S.sfx`); no music.
- Templates: charge `CHG` 3127-3211 (own additive program `'chg'`: pillar, ground circle, spiral, tornado; best skill-VFX model); sword trail 6139-6166 (additive strip); orb `MG` 6479-6577 (projectile, aim ray `mgPointerRay` 6481, AoE `mgExplode` 6525, mana `MG.mp/MAX/COST/REG`); footprints 4034-4065 (instanced ground decals); `elAura` 6263. Melee: `attack()` 4868 (`P.atk=SWING=.34`, targets rocks only, blocked on raft/horse/swim), `combatTick` 4893 (hit at 30% of swing), `doHit` 4879, `rbHit` 4562 (front cone, range 2.1).
- New shaders: `program(VS,FS,name)` then `setCommon(p)`; avoid COMMON names and texture units 0-6, 8-15 (7 is scratch).

## 7. UI

- Dev UI: `#perf` 152-175, `#panel` 177-348 (scenes `sc1..16`, sliders, quality, light), `#help` 350, `#edBar` 351, `#mdPanel` 363, `#geoPanel` 395, `#bdHint`, `#toast` 412 (`toast(m)` 5009), `#loading` 150, `#err` 411. Themes by body class `th-island` (default) / `th-tamsui` / none, CSS vars at 77-79.
- Runtime-injected: `#uiTog`, `#vpad`/`#vbtns` (6168-6226), `#eqPanel`/`#eqBtn` (6276), `#tgRet`/`#tgCard` (6422), `#mgBar` mana bar (6558). `body.noui` is applied by default (6168 block) and already hides perf/panel/help.
- Game mode: keep every DOM id (bindings at 5984-6045, 6114, `hud`, `uiInit`, `lbInit`, `edInitUI` are unguarded and throw on a missing element). Hide with CSS: `#perf,#panel,#help,#uiTog,#mgBar,#eqBtn` plus editor panels; replace the mana bar and target card with the new HUD. Change title 6, logo 150, loader strings 5276-5315, toasts in `scene()`.

## 8. Integration plan

Append the game as new classic `<script>` blocks after line 6581 (before the re-attached `#clarisGLB` tag). Top-level `const/let` (`S, CH, HIT, BD, MG, TGT, progs, gl, parts, rings`) and function declarations are visible and rebindable from later scripts. One shared namespace `window.XX` with per-module files: `xx-data` (JSON), `xx-world`, `xx-arch`, `xx-atmo`, `xx-player`, `xx-combat` (skills + VFX), `xx-enemies`, `xx-hud`. Each module registers `XX.tick.push(fn)` / `XX.draw.push(fn)`; a single core block wraps `update` and `render` once.

Minimal in-place hooks (one worker applies these first; others then own disjoint modules):

1. 474 `heightFn`: first line `if(window.XX_heightFn)return XX_heightFn(x,z);` — but late scripts run after row 0 is baked (6136 starts synchronously), so the world module's height function must be defined in a script placed before line 414, or `buildWorld` must be deferred. Same early block neutralises `MESAS`, `SITES`, `WF` data.
2. 5283-5291 rock/tree scatter and spawn clearing: allow an `XX_scatter` override.
3. 6136: replace `resetRaft(55);scene(9)` with `XX_spawn?XX_spawn():scene(9)`; add `XX_ready` callback before the loop starts.
4. 5821 and 5802: add `XX_drawOpaque(refl)` (enemies, extra meshes) next to `drawRabbits`.
5. 5828: add `XX_drawFx()` after `drawSwordTrail()` (additive skill VFX).
6. 5826/902 and 578-585: sky and fog restyle edits (atmosphere owner; COMMON is single-owner).
7. 5342-5367: `XX_light(L)` post-hook at the end of `updateLight` for palette grading.
8. 5717 and 5750: double-jump branch and a speed multiplier `XX_speedMul` (buffs, agility).
9. 6132: gate sandbox keys (H,R,Y,Q,X,N,B,V) and quality digits behind `!XX_game`; 6119 tap and 6569 right-click route to the skill system.
10. 2757-2758: `g.skillReq` clip request.
11. 3888 `PAL`, 3848 `B_RULES`, 3910 `bParts` cases, 1866-1871 tile/brick heuristic: architecture owner (or wrap `bParts` again after 4645).
12. 4879 `doHit` / 6525 `mgExplode`: call a generic `XX_hit(x,z,range,cone,dmg)` for enemies; `tgPos/tgValid/tgScan` enemy kind.

Data: embed the 24 starter skills (<15 KB) or all 280 as positional arrays (~94 KB) plus small level/stat/element/status tables (~6 KB); never embed visual prompts. Passive and buff effects are prose and must be hand-coded.

## 9. Top risks

1. A throw in any frame kills the loop; a throw at script load aborts the rest of the script. Every hook needs try/catch; never delete dev DOM.
2. Water, reflection, swim, `waterH`, building wet tests assume a y=0 plane and hard-coded river/coast coordinates; a cloud-sea world must restyle rather than move it, and suppress river/shore/weed/sand terms in JS and GLSL together.
3. `COMMON` edits affect all ~35 programs; `treeDepthFS` is regex-extracted from `treeFS` (2015); JS/GLSL twins (`skyDayJS`/`skyDay`, `hAt`/`hgtR`, roads) must stay in sync; constants are baked into shader text.
4. Wrapper order: references captured early (`addEventListener('click',slash)` 6043, `window.__SKY`) bypass later wrappers; the target-lock wrapper overwrites `VPAD`.
5. Character is a singleton bound to Claris names and clips; the GLB is absent from `demo_code.html`; skinned enemies need refactoring, so use rigid-part (`KM`) or instanced enemies. Model licence is non-commercial.
6. Only three attack clips plus charge/release: skill variety must come from VFX, timing and motion, not animation.
7. Caps: 3000 particles (O(n) shift, per-particle `hAt`), 4 rings, 900 prop instances, 16 casters, 5 building shapes (no curved eaves without a new shape), full `bRebuild` on any change.
8. Heightfield cannot make true floating islands; steep slopes (limit 1.6) block walking, so peaks need stairs, flight or flattened pads.
9. `rbInitCand`, `tgUI` (FOV/near/far), `mgCutGrass` (1024 grid, unit 6) hard-code engine constants; changing camera or world size breaks them silently.
10. Parallel workers editing the same very long lines (5821, 5828, 6132, 6136) will conflict; land the hook pass first.


## FSR 1.0 upscaling (`[XX fsr]`, game mode only)

`render()` begins with `fsrBegin()` (targets + `gl.bindFramebuffer(…,null)` redirect to `FSR.fb`) and ends with `fsrPresent()` (EASU → `FSR.mtex`, RCAS → canvas) right after the XX post/grade chain and before the HUD. `rndW()/rndH()` give the internal render size (= canvas size when 關). `fsrResize()` is called first by `resize()`; PX_BUDGET and `AQ.scale` limit the internal size, never above what 關 would render. Details: docs/XX_API.md, addendum "FSR 1.0 spatial upscaling".

## Engine update (951d8c5..48b3f86, game mode only)

- Scene targets are RGBA16F+MSAA at high/ultra (`SF.hdr`, `SF.frame`, `SF.color`; `ensureSceneFB`); the resolve is `SF.res` (`SF.ct`/`SF.dt`); the final grade writes framebuffer 0 (FSR redirects it), so FSR still sees the tonemapped LDR image.
- New shader libraries in `engine.html`: `STONE_FS` (`mineral()`, `rockLayer`, `stoneSkin`, `paver`; baked 512² field on unit 14; tier uniform `uStone`), `XX_SURFACE_FS` (shared GGX/skin/silk; `uSurface`), water `waterTrace`/`uSSRSteps`/`uSwell`, grass `uDK` (density cull) / `uClump` / `uSeg` (instanced clump wings, projected LOD).
- Modules: `35-atmo.js` (weather cycle, volumetric clouds + valley bank, film/DoF/contact), `65-gpu-fx.js` (combat motes, optional WebGPU bake), hero hair/garment sim (`clHairSim`, `advanceDrape`, ribbons) gated by `heroFine()`.
- Texture units 14/15 are shared: stone field (setCommon) vs grade-pass `SF.dt`/`SF.ct`.
