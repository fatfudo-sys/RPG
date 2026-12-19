# player — controls, camera, heroine look, spirit FX, skill poses, meditation

File: `src/xx/50-player.js` only (no engine edits). Everything is done at run time: engine tables are mutated
(`MOVE`, `EL_LIST`, `EL_T`, `EL`, `CH.mats`) and five engine functions are wrapped (`M4.lookAt`, `M4.persp`,
`chModelMatrix`, `gcMats`, `clHairSim`).

## 1. Public API

### `XX.playerFx`
| member | meaning |
|---|---|
| `castPose(skill, opts)` → `{clip, rate, hold, lunge, hover}` \| `null` | Skill animation glue. `opts = {phase:'start'\|'fire', yaw, castT, recT, tgt:{x,z,r}, lunge, motion=true, clip=true}`. `'start'` = wind-up (looping `charge`, rate matched to the cast time, hover + lotus for big skills); `'fire'` = release (clip chosen from slot + shape + hits + cast time: `release`, `atk1/2/3`; rate matched to recovery). Turns the heroine to `opts.yaw` (not for buffs), adds a short lunge for melee when `tgt` is farther than 1.1 m, a recoil for heavy ranged casts, a hover for buffs / finishers. Root motion goes through `S.player.vx/vz` (colliders apply; stops at ledges > 1.3 m). Without `phase`: `'start'` if cast ≥ 0.3 s else `'fire'`. `dash_strike` only lunges when `opts.lunge` (m/s) is passed — combat moves that dash itself. Never throws on bad input. |
| `meditate(on?)` → bool | toggle / set 打坐 (refused with a toast while airborne, flying, swimming, attacking, cast-locked). `isMeditating()`. |
| `lotusBurst(x,y,z,r=1.2,life=.6,k=1)` | expanding lotus decal (max 6 alive). |
| `petals(x,y,z,n,speed,up)` | pink / lilac petal puff (engine particles, quality-scaled). |
| `afterimage()` | capture one translucent afterimage of the current pose (max 5 alive, 0.42 s). |
| `dashGlow(sec)` | trailing light ribbons for `sec`. |
| `hover(height, sec)` | visual hover of the model (m). |
| `lunge(yaw, speed, dur)` | scripted root motion (negative speed = backwards). |
| `addInteractable({x,z,y?,r=2.6,label\|label(o),onInteract(o,e),off?})` → remove fn | F-prompt passthrough for NPCs / objects: nearest one in range shows `〔F〕label` (`#xpPrompt`), `F` calls `onInteract`. `interactables`, `currentInteractable()`. |
| `setLook(on)` | lilac costume palette on/off. |
| `tune` | tuning table (below). `settings`, `setSetting(key, value)` (persisted under save key `playerSettings`). |

### `XX.cam`
`state` (read-only internals: `fov, dist, look[3], blocked, lockD …`), `settings`, `enabled` (set `false` to get the
raw engine orbit camera back, e.g. for a cut-scene), `snap()` (drop the lag after a teleport), `shake(amount 0..1)`,
`kick(fovDegrees)`, `fov`, `setPointerLock(bool)`.

### Fields, events, keys
- `XX.player.meditating` (bool) — set while meditating. Optional `XX.player.meditateMul` (default 1) scales the regen.
- Events: `'meditate'(on)`, `'interactFocus'(obj|null)`. Listens to `jump, doubleJump, dodge, land, flyStart, flyEnd,
  playerHit, skillCast, state, spawn, respawn, charReady, interact`.
- Keys added to `XX.keyMap`: `meditate: ['KeyZ']` (toggle; any move / jump / dodge / attack / hit cancels),
  `mouseLook: ['KeyP']` (pointer-lock mouse look on/off; Esc releases).
- I-frames: unchanged engine contract — `XX.isDodging()` (`S.player.dodge > 0`, 0.34 s).
- Flight resource: drains `XX.player.mp` (net of `XX.player.d.mpRegen`); below 6 % `XX.flags.flight` is set `false`
  (only our own ban is lifted again); at 0 the sword sinks at 3.4 m/s to a normal landing (`MOVE.flyUp/flySink` are
  restored on `flyEnd`).

## 2. What it does
- **Locomotion**: `MOVE` retuned (walk 4.4, run 8.2, fly 12 / 21, dodge 13.5 m/s), extra ground acceleration / braking /
  turn rate, air control, coyote time 0.13 s, jump buffer 0.14 s, double jump lotus + petals, dodge 瞬步 with
  afterimages (re-skinned ghost draws of the frozen pose) + ribbons + FOV kick.
- **Sword flight**: banking from turn rate, light ribbons, petal/spark wake, speed lines above 13.5 m/s, FOV +9°,
  camera pull-back, resource drain and graceful landing.
- **Camera** (in `XX.lateTick`, view built by substituting the look point / FOV in `M4.lookAt` / `M4.persp`): focus lag,
  over-the-shoulder offset (character left of centre, scaled by zoom), collision against terrain and `XX.colliders`
  (circles/boxes ≥ 0.7 m; set `noCam:true` on a collider to exempt it), hard-lock framing (yaws to keep player and
  target both in frame, widens with distance), auto-rotate behind the player while running (after 1.1 s without camera
  input), shake from `HIT.shake` + own trauma, optional pointer lock. Touch: the engine's canvas drag already orbits.
- **Look**: a sixth costume "element" `ling` (white / lilac / pink ramp, soft rim, no pattern) for clothes and sword
  (sword trail follows it), lilac outline colour, flight bank / run lean / hover on the model matrix.
- **Aura**: orbiting motes, faint lotus under the feet after 1.6 s idle, full lotus + spiral light threads + rising
  sparks while meditating. One dynamic buffer, one draw call (≤ 420 quads) + up to 5 ghost draws; counts scale with
  `qName` / `AQ.lvl`.
- **Meditation**: procedural lotus sit (no sit clip exists): body blended to the bind pose, thighs/shins/arms aimed,
  feet IK targets moved, sword on the back, eyes closed, low hover; regen +3 % hpMax/s and +7 % mpMax/s after 0.8 s.

## 3. Tuning (`XX.playerFx.tune`)
`walk run fly flyRun dodgeV0 dodgeV1 dodgeCd djK` (copied into `MOVE` at load — change `MOVE` afterwards),
`accelAssist brake airAssist turnAssist coyote jumpBuffer`, `flyDrainPct flyBoostPct flyMinPct exhaustSink bank bankMax
runLean runLeanMax`, `fov fovFly fovSprint fovDodge fovK lagXZ lagY lagYAir lagMax shoulder lift flyPull sprintPull
autoRot autoRotDelay lockAngle lockK lockDist lockDistK lockDistMax colIn colOut colMargin colMinR shake defaultPitch
defaultDist`, `medHpPct medMpPct medDelay medHover`, `motes ghostLife ghostGap ghostMax ribbonLife colA colB colC`.
Settings: `autoRotate, pointerLock, shoulder (0..1, sign flips side), camShake, invertY, sens`.

## 4. Verified (headless, `XX.debug.step` + screenshots)
- Walk/run up 登仙階 from (0,−150) to the terrace: y 6 → 24 → 40, never airborne, never below terrain.
- Collider: running into a test circle stops at exactly r + 0.32. Ground function deck (+0.4 m) is stepped onto and held.
- Coyote: Space 5 frames after leaving a 1.5 m platform → ground jump (`jumps` 1), next Space → double jump; Space after
  14 frames → double jump. Jump buffer: Space 0.16 m above the ground while falling → jump on landing.
- Dodge: `XX.isDodging()` true for 21 steps (0.35 s). Flight: drain 4.32/s net at 240 mp; at 0 mp descent −3.4 m/s
  from 65 m to a landing, `MOVE` restored, flight ban lifted after regen.
- Meditation: regen as tuned, `XX.player.meditating`, cancelled by movement. Interactable prompt shows, F fires, removal hides.
- `castPose` start + fire on all 210 active skills, `castPose(null)` / `({})`: no errors; real `XX.combat.cast` of all three slots fine.
- Screenshots reviewed: idle, run, double jump, dodge afterimages, flight, cast, meditation, lock-on. Finals:
  `.shots/final/player_idle_vista.png`, `player_dodge_afterimage.png`, `player_flight.png`, `player_meditation.png`, `player_cast_buff.png`.

## 5. Known gaps
- Not measured on a real GPU; camera lag / dash framing was only seen at ~1 fps (the heroine drifts further off-centre
  there than she will at 60 fps).
- Camera collision ignores trees, rocks and engine props (terrain and `XX.colliders` only).
- Combat does not call `castPose` yet: it plays its own clips, and this module only adds the motion part (turn, lunge,
  hover, lotus) from the `skillCast` event. No melee skill in the data has a cast time ≥ 0.3 s, so the wind-up path was
  only exercised synthetically.
- The sword stays full size on her back while meditating; the hanfu ribbons take about a second to settle after sitting.
- Hair stays dark (texture-driven); only clothes, sword and outline are recoloured. The lotus under the feet is hidden by tall grass.
- Pointer lock could not be exercised headless. No dedicated mobile buttons for meditate / mouse look.

## 6. Requests
- **combat**: call `XX.playerFx.castPose(sk, {phase:'start', castT, yaw})` when a cast begins and
  `castPose(sk, {phase:'fire', recT, yaw, tgt})` at release instead of your own `XX.playClip` lines (60-combat.js
  ~773/783); honour `XX.player.meditating` if you want to block or boost anything; natural mp regen keeps running in
  flight (we subtract `d.mpRegen` ourselves).
- **hud**: settings UI for `XX.playerFx.settings`; key hints for Z 打坐 / P 滑鼠視角; touch button calling
  `XX.press('meditate')`; restyle `#xpPrompt` if wanted.
- **enemies / arch**: NPCs and doors can register with `addInteractable`; mark thin or see-through colliders `noCam:true`.
- **engine owner** (optional): a real sit clip; a hair tint uniform; a hook to scale the sheathed sword.
