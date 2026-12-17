# charcreate — 修仙人物創造系統 (binding integration spec)

User request (verbatim): 「開始加入修仙人物創造系統」, with the user's own creator
「雲夢仙途 · 完整 3D 修仙人物創造與捏臉系統」 v21 (「坐姿手部」) attached. The working copy is in the scratchpad, `cc/cc21.html`,
with `head.html`, `main.js` and `cc.glb` split out. Background maps: `cc/MAP_CREATOR.md` and `cc/MAP_GAME.md`.
Line numbers: `cc/main.js` = **C:**, `src/engine.html` = **E:**, game modules = **NN:line**.

Scope: a character creator inside the game that does two things:
1. It shapes **how the player's Claris looks** (body, face, make-up, hair, costume colours, sword) on the engine's own
   CH pipeline.
2. It records **who the player is** (name, 出身, 靈根, 命格, 志向, 隨身劍). These choices are translated onto the
   game's existing systems at game-scale numbers.

Out of scope:
- The creator's studio renderer (backdrop, pedestal, realm effects, its own lights and shader).
- Its stat model (hp/atk/power/grade, lifespan) and its realms 元嬰/化神.
- NPC figures, which another workflow owns (§9).

---

## 0. Decisions (summary)

| # | Decision |
|-|-|
| D1 | **Port, don't embed.** The creator's CH is a fork of the engine's Claris pipeline: same GLB, same `md` shape, same skinning. Its appearance features are ported as **game modules that drive the engine's live CH**. No second WebGL context, no iframe, no creator shader. |
| D2 | **In-engine creator scene.** The player stands at the title vista spawn and the HUD is hidden. A close stage camera and the game's own renderer are used: fog, shadows, outline, `XX_silk`, the `ling` look. The UI is an ink-and-paper overlay in the 80-hud style (§2). What you see in the creator is exactly what you play. |
| D3 | **Zero-cost default.** A missing `hero` save key, or a DNA whose groups equal `GAME_DNA` (§3.1), does **no work** and changes **no pixel**. The proof is a screenshot diff against the baseline. Old saves are never forced through the creator. |
| D4 | **No `src/engine.html` edits in STEP 1–3.** Everything goes through existing seams: `m.skip`, `CH.glTex` re-upload, `CH.height`/`CH.scale`, wrapping `gcSample`/`clHairSim`/`gcMats` by bare re-assignment (as 50 already does), `RIB.on`, `HAIRP.on`, `EL_LIST` entries owned by 50, the engine's own `hfRecolorPx`. |
| D5 | **RPG is translated, not copied.** The creator's +35 % / +38 atk numbers are replaced by game-scale mods of 1–4 % through `XX.combat.modSources`, at or below the size of 問心 (+3–5 %). The starting realm stays mortal Lv1 (後天境). 出身 grants are town items or 銅錢 worth ≤ 24 文. |
| D6 | **靈根 is hidden aptitude.** By default 「天定」 rolls its grade secretly; the 測靈碑 keeps reading the element from play (today's `computeRoot`) and reveals both (§5.4). The player may also choose a root. Mutant roots come only from the roll. 混沌道體 is removed. Every grade has the same total mod budget, so the choice is flavour, not power. |
| D7 | Tables live in the module (`XX.hero.tables`), not in `data/`. They are integration design tables, not datapack content, and `tools/gen-data.mjs` stays untouched. |
| D8 | Save key `hero` (v1) inside `yunmeng.save.v1`. |
| D9 | Re-open later as **易容**: appearance only. It is available from the pause menu, and from a 〔F〕對鏡梳妝 interactable at the 沈家小院 door that the module registers itself. |
| D10 | The Claris CC BY-NC 4.0 credit (`CLARIS_CREDIT`, `#gcCredit`) stays visible in game and creator, and the card carries it too. The project stays non-commercial. |

---

## 1. Files and ownership

| file | change | size |
|-|-|-|
| `src/xx/52-hero.js` (**new**) | `XX.hero`: schema, `GAME_DNA`, validation/repair, save/migration, RPG tables + translation (mods source, root, grants, name/稱謂 text filter), apply orchestrator (diff by group → scheduled jobs), events. Loads after 50, before 60 (pushes into `XX.combat.modSources`, which 60 keeps via `C.modSources \|\| []`). Wraps `XX.ui.talk` / `XX.ui.toast` at `XX.onReady` (they exist only after 80) for the 稱謂 filter (§5.2). | ≈ 900 lines |
| `src/xx/53-hero-look.js` (**new**) | `XX.hero.look`: GLB raw-image extraction, ported painters (`paintHead`, `paintHair`, `atlasDNA`, `skinBody`), body-scale wrappers (`gcSample` + `clHairSim` + `gcMats`, §3.2), face/hair sculpt, hair extras + rebuild (STEP 3), sword scale/palette glue. Pure functions take `(md, images, dna)`; singletons are rebound to engine globals, never declared. | ≈ 1400 lines |
| `src/xx/82-creator.js` (**new**) | `XX.creator`: the UI (tabs, controls, radar, fate cards, 仙籍卡), stage camera driving, input capture layer, throttled preview, export/import, 易容 mode, mirror interactable. After 80 (uses the `XX.ui` API and the `.xh-*` CSS), before 85. | ≈ 1600 lines |
| `src/xx/80-hud.js` | **5 hook lines** (§2.1): new-game panel → creator (with a back callback); **one** `XX.hero.onStart(isNew, opt)` line right after the `townLife.begin` line in `doStart`; `hasSave` counts hero; pause menu 「易容」; name in `#xhPF`. | +≈ 12 lines |
| `src/xx/50-player.js` | **Small API additions:** `XX.cam.stage(o\|null)` (close framing, bypasses the 2.5 m min clamp but keeps 50's camera collision, own FOV, own orbit yaw); `XX.playerFx.lookParams({pal, swPal, edge, swIdle, hairTint, seatK})` updates the `ling`/`lingjian` entries in place (no push); `seatK` scales `SIT.seat` / `T.medHover` with body height; `XX.playerFx.medW()` returns `MED.w` (read-only). `applyLook` uses `hairTint` (white when DNA hair is painted). STEP 4 only: tuning of the **existing** `RELAX` / `SIT` poses (§4). | +≈ 50 lines |
| `src/xx/87-route-life.js` | **3 lines, landed only after the figures STEP 2 merge** (§9): in `chanTick`, `el = XX.hero ? XX.hero.stele(el) : el` right after `computeRoot()`, and the banner text from `XX.hero.steleBanner(el)` (fallback today's text); in `bark()`, `line = XX.hero ? XX.hero.fmt(line) : line` (the float bubble is not covered by the talk/toast wrappers). `computeRoot` itself is **not** changed. | +3 lines |
| `tools/perf.mjs` | STEP 2: additive `--eval-file f.js` (run in the page after ready, before measuring) so the "full custom hero" perf row can be measured. Default behaviour unchanged. | +≈ 10 lines |
| `src/engine.html`, `45`, `46`, `47`, `85`, `20-data`, `tools/gen-data.mjs` | **no change** | — |
| `docs/modules/charcreate.md` | this file (+ "as built" sections per step) | |
| `docs/XX_API.md` | addendum: `XX.hero`, `XX.creator`, `XX.cam.stage`, `XX.playerFx.lookParams`, save key `hero`, events | |
| `README.md` | feature line; credits: Claris (unchanged) + "創角系統移植自使用者提供之 雲夢仙途 創角 v21" | |

Module rules (from `build.mjs` and `XX_API`):
- Each file runs in its own IIFE. The 70 creator names that collide with game names (`CH RIB HAIRP SIT gl canvas
  toast gcWorld hfGenerate …`, see `cc/cc_names.txt`) must **not** be declared. Ported helpers get a `cc`/`hl` prefix.
- **Engine globals are used bare, never through `window.`**: `CH`, `RIB`, `GCM`, `CLARIS_CREDIT`, `EL_LIST`, `EL_T` are
  top-level `const`s (lexical globals, **not** properties of `window` — `window.CH` is `undefined`). Guard with
  `typeof CH !== 'undefined'`. Function declarations (`gcMats`, `gcSample`, `clHairSim`, `hfRecolorPx`) and `var HAIRP`
  are wrapped by bare re-assignment, exactly as 50 does (`gcMats = function …`).
- DOM ids are prefixed `xc` (`#xcRoot`, `#xcTabs` …) and CSS classes `.xc-`. The ids `gl` and `toast` from the
  creator must never appear.
- GL: no new texture unit is held. Re-uploads bind on **unit 7 (scratch)** and restore `TEXTURE0`. No UBO (46 owns
  bindings 0–1), no new program.
- All of 52/53/82 are module numbers ≥ 10, so `#dev` runs none of them. With no engine edits, `#dev` stays pristine.

---

## 2. Player-facing flow

### 2.1 Entry points
1. **Title → 開始修行 / 重入仙途 → 新的修行 panel (`xhNewG`) → 自凡塵起 | 跳過序章 → creator.**
   - Hook (80, ngEl click, replacing the two `doStart` calls): `if (XX.creator && XX.creator.open) XX.creator.open({ mode:'new', skip }, hero => doStart(true, { skip, hero }), () => openOver('newg')); else doStart(true, { skip });`
   - `open` calls `XX.setState('menu')`. 80's own state listener then removes the title overlay (`prev === 'title'`),
     so no further 80 code is needed. 「返回」 restores the **live look** to the committed hero (or `GAME_DNA`), the
     time of day and the camera, calls `XX.setState('title')` (80 re-shows the title via `showTitle()`), then the back
     callback re-opens the `xhNewG` panel. Nothing is saved.
   - When a `hero` already exists (重入仙途), the creator opens **pre-filled with its DNA** (the look the player sees on
     the title), with 「沿用舊容／重新捏臉」 in the 身段 tab header. The RPG side always starts fresh.
2. **`doStart(isNew, opt)`:** one line right **after** `tb = t.begin(...)`: `XX.hero && XX.hero.onStart(!!isNew, opt || {})`.
   - `onStart(true, opt)` commits `opt.hero` if present. Otherwise it **resets `hero` to legacy (null DNA)** and
     re-applies `GAME_DNA` to the live character (a previous custom look must not survive into a plain new game).
   - In the same call (after `begin()`, which creates the fresh `town` state): 出身/命格 grants once
     (`hero.granted = 1`), `alloc0` through `allocateStat`, `XX.player.name`, `recalc()`, `XX.save.flush()`.
   - `onStart(false)` (繼續修行): sets `XX.player.name`, shows the one-time legacy hint. No grants.
   - **`doStart` stays synchronous.** It never awaits `XX.hero.ready` (test scripts call `XX.hud.start` and expect
     `XX.state === 'play'` on return). The boot apply queue normally finished long before (§3.6).
   - `XX.hud.start(true, …)` without `hero` therefore keeps today's look and needs no creator. **But** the title-UI
     playthrough step `rl/sx/q01.js` and `fx4/hp.js` click `[data-a=prologue]` / `[data-a=skip]` and *will* meet the
     creator: see §8 (one documented adaptation).
3. **`hasSave()`** also returns true when `XX.save.get('hero')` has `made === 'creator'`.
4. **易容 (re-open, appearance only):**
   - The pause menu gets a 「易容」 button (80) → `XX.creator.open({ mode:'mirror' })`.
   - A 〔F〕對鏡梳妝 interactable is registered by 82 via `XX.playerFx.addInteractable` at the `door` of the `home`
     site (沈家小院) in `XX.world.town`. There is no mirror mesh (no 45 edit); the prompt label carries it. If the site
     record is missing it is not registered.
   - Refused, with a toast 「此刻不宜易容」, when the player is dead, in a duel (`XX.route.life.duel()`), casting,
     airborne, swimming, flying, or has an enemy within 25 m with an aggro state.
   - From the pause menu the state goes `paused → menu`; on close it returns to **`play`** (the pause panel is already
     closed), never back to `paused`. In `'menu'` enemies do not attack (70 only acts in `play`/`dead`).
   - 「取消」 restores the previous DNA on the live character (preview is not a commit).
   - The 命格 tab is read-only in this mode. 道號 is editable once `XX.townLife.joined()`. The name is locked.
   - It is free.
5. **Legacy saves:** no prompt is forced. On the first 繼續修行 after the update, a one-time hint shows
   「暫歇選單新增「易容」，可重塑容貌。」 (`SET.tut.heroHint`).

### 2.2 The creator scene (in-engine)
- **State:** `XX.setState('menu')`. 80's state listener writes `body.dataset.xs = 'menu'` on every state change, so
  the creator does **not** touch `dataset.xs`; it adds its own `body.xc-open` class. 82's CSS under `body.xc-open`
  hides `#xh, #xhCv, #vpad, #tgRet, #xpPrompt, #xhMid` (the same list 80 hides on the title, 80:189). Toasts stay
  visible (the creator uses them). The heroine is drawn in every state, **including the title** (she stands in the
  title vista; the old note "50:888" is the spirit-FX visibility, not the character).
- **Place:** the current `XX.world.spawn` (the title vista). `XX.teleport(sp.x, sp.z, sp.yaw)` is used only if the
  player is > 3 m away. **No other teleport:** `doStart` keeps owning the start position, so the 自凡塵起 and
  跳過序章 starts are exactly as today. The creator never changes `S.player.yaw` (跳過序章 does not teleport, so a
  rotated model would change the start yaw).
- **Camera:** `XX.cam.stage({ focus, yaw, dist, fov, lift })`, a new API in 50. With it, 50 substitutes the look
  point and FOV like its normal camera, without the 2.5 m min clamp, but **with** its normal camera collision (the
  title vista has a pavilion next to the spawn). `stage(null)` hands back to the normal camera, then `XX.cam.snap()`.
  - Three framings, eased 0.35 s:
    - 全身: dist 3.4, FOV 34°, look at 0.55 × height.
    - 半身: dist 1.9, FOV 30°, look at 0.78 × height.
    - 面容: dist 0.95, FOV 24°, look at the eye height (0.93 × height).
  - Drag (mouse or one-finger touch) **orbits the stage camera** (`stage.yaw`), not the model: no turn-lean
    (`CH.turn`), no yaw to restore. Wheel or pinch steps the framing. Double-click or tap resets it.
  - **Input capture:** the engine's canvas `pointerdown/pointermove/wheel` listeners (E:6595–6599, 6715) rotate and
    zoom `S.cam` in every state. 82 puts a transparent full-viewport `#xcDrag` layer above the canvas (below the
    panel) that receives all pointer/wheel events, so the engine never sees them and `S.cam` is unchanged on close.
  - The tab picks the default framing: 身段 → 全身, 容顏 → 面容, 髮 → 半身, 衣飾 → 全身, 命格 → 半身.
- **Light:** 「天光」 segment 晨/午/暮/夜. It sets time of day via `XX.atmo.preset` / `setTod` if present. The value at
  open is restored on close. There is no other lighting.
- **Pose:** idle clip. After STEP 4: the relax idle (§4.6). The 劍 tab and 命格 card can preview `Combat_Idle`.
- **Credit:** a footer line inside the creator panel renders the engine global `CLARIS_CREDIT` verbatim plus
  「非商業用途」. `#gcCredit` stays visible: the panel keeps bottom-left 60 vw × 18 px clear.

### 2.3 UI (繁體中文, 水墨＋鎏金)
- **Look:** built from 80's CSS: `.xh-panel .xh-paper .xh-btn .pri .xh-seal`, `--ink/--paper/--gold/--cin/--jade/--lilac`,
  `SERIF`/`KAI`. No glass or sans studio look.
- **Desktop (≥ 900 px wide):** a left paper scroll, 380 px wide.
  - Vertical tab rail with seals: 身段 · 容顏 · 髮 · 衣飾 · 命格.
  - Bottom bar: 隨機 · 復原 · 匯入 · 匯出 · 仙籍卡 · **定　命** (`.pri`) · 返回.
  - The model stays centre-right.
- **Portrait touch (≤ 600 px wide):** a bottom sheet at 46 vh with horizontal tab seals and a 2-row button bar. The
  camera look point shifts up so the model sits in the top half.
- **Landscape touch (844×390):** the side scroll at 46 vw, and the framing offset left.
- **Sub-sections per tab:**

| tab | sub-sections |
|-|-|
| 身段 | presets 原身/修長/嬌小/豐盈, then 身高, 頭身, 胸, 腰, 臀, 肩, 腿 |
| 容顏 | 膚 (tint/明度/紅潤/腮紅); 臉 (presets 原貌 + creator's 瓜子/鵝蛋/V/圓/貴氣, then 7 sliders + 位置); 眼 (形/瞳/異色/大小/位置/靈光); 眉; 唇; 花鈿 |
| 髮 | 髮色/髮梢/漸層, 大小/長度/位置, 原色; STEP 3 adds 髮型 長髮/雙髻/馬尾/短髮/盤髻 and 髮絲飄動 |
| 衣飾 | 門派配色 (雲夢（預設） + the creator's 6), six colour swatches, parts 紗/腰帶/袖/飄帶 (no 裙, §3.5); 隨身劍 (§3.5) |
| 命格 | 姓名, 道號, 稱謂, 出身, 靈根, 命格, 志向, 初始屬性點 |

- **Controls:** `<input type=range>` styled as ink rules. Colour uses `<input type=color>` plus 8 preset ink swatches
  per colour (touch-friendly).
- **Keyboard:** `1`–`5` switch tabs; `Q`/`E` previous/next tab; `Tab`/arrows move between controls (native);
  `R` 隨機 (current tab only); `Z` cycles framing; `Enter` on 定命 opens the 仙籍卡 confirm; `Esc` closes a
  sub-dialog, otherwise asks 「放棄創角？」. The game keyMap is inert in the `'menu'` state.
  - The listener is on `window` in the **capture** phase and calls `stopPropagation` for the keys it handles.
  - Shortcuts are **ignored** while focus is in a text `<input>`/`<textarea>` or `e.isComposing` (CJK IME): typing
    「清瑤」 or a 道號 must never switch tabs or roll. Range sliders keep native arrow keys.
  - Esc also reaches 10-core's `pause` binding (`states:'any'`, emits `escape`); in `'menu'` it toggles nothing, and
    the capture listener stops it first anyway.
- **Mouse/touch:** all hit areas ≥ 40 px on touch. Every panel uses 80's `shield()` equivalent: stop pointer, wheel
  and click propagation.
- **Confirm:**
  1. 定命 opens the **仙籍卡**: a 2D canvas port of `drawCharacterCardCanvas` (C:~3380), restyled as an ink scroll.
     - Portrait: one `gl.readPixels` grab of the stage view inside an `XX.post` callback on the frame after the
       request (frame complete, canvas bound; the game has no `preserveDrawingBuffer`). The callback unregisters
       itself; it binds no texture.
     - It shows the name, 道號, 出身, 靈根 (「天定・未測」 when hidden), the 3 命格, 志向, 隨身劍 and the credit line.
     - All user strings (name, 道號, imported JSON) are set with `textContent` / `fillText`, never `innerHTML`.
     - 「下載」 saves a PNG.
  2. 「入世」 → `hero` committed → `doStart`.

---

## 3. Appearance integration

### 3.1 DNA schema (`hero.dna`, ported keys only) and `GAME_DNA`
`GAME_DNA` = the look the game has today. Each **group** below whose keys all equal `GAME_DNA` is skipped entirely.

| group | keys (ranges = creator `head.html` slider ranges; validation clamps to them) | `GAME_DNA` (identity) | applied by |
|-|-|-|-|
| body | height 1.50–1.76, headScale .85–1.15, bust .7–1.45, waist .8–1.15, hip .85–1.3, shoulder .85–1.12, legs .88–1.18 | 1.62, all 1 | per-frame `gcMats` wrapper (§3.2) + `CH.height` |
| face | faceShape, faceSize, facePosY/Z, fWidth, fJaw, fChin, fCheek, fNose, fEar | 'orig', 1, 0… | one-shot vertex sculpt |
| hairShape | hairSize .8–1.25, hairLen .55–1.35, hairPosY/Z | 1, 1, 0, 0 | vertex sculpt (same pass as face) |
| hairStyle | hairStyle long/buns/pony/bob/updo, hairPhys | 'long', true | STEP 3: extras + `m.skip` |
| hairPaint | hairOrig, hairCol, hairTip, hairGrad | hairOrig:**true** (engine black + `ling` tint) | `paintHair` → hair texture slot |
| headPaint | skinTint, skinBright, skinWarm, blushStr/Col, mark/markCol/markSize, eyeShape, lashCol, eyeSize, eyePosX/Y, irisStyle, eyeL, eyeR, eyeHetero, irisSize, irisPosX/Y, eyeMix, eyeGlow, browStyle/Col/Str/Size/PosX/PosY, mouthStyle, lipCol, lipStr, mouthSize, mouthPosX/Y | the **'orig'** sentinel: `mark:'none'`, all styles `'orig'` (= keep the texture's own eyes/brows/mouth; the eraser is skipped) | `paintHead` → head texture slot |
| skinBody | skinTint, skinBright, skinWarm | `#ffffff`, 1, 0 | `skinBody` (body texture, skin mask only) |
| costume | sect, cMain, cHem, cGauze, cBelt, cRib, cLine | sect `'yunmeng0'` = the current `ling` palette and `hfAtlasXX` constants | `lookParams` palette + `atlasDNA` → hanfu atlas slot |
| parts | pGauze, pBelt, pSleeve, pRibbon (**no pSkirt**, §3.5) | all true | `m.skip` on `Hanfu_*` mats, `RIB.on` |
| blade | blade (§3.5), swScale .55–.9 | 'ling', `LOOK.swIdle` | `lookParams` |

**Dropped**, with reasons:
- `pose clipName animSpeed light realm`: these are studio state; the game drives them.
- `outline edgeW`: game render setting.
- `elMode elTier`: the combat element overlay is driven by skills and 50.
- `swMode swGrip swFwd swPitch`: the game owns sheath, fly and combat grips.
- `silkRim skinGloss wind`: would need shader uniforms (D4); revisit in STEP 4.
- `pBodice pMantle pOrigCollar pOrn`: +4.4 k tris for ornaments, plus the floating-bead bug (creator bug 1); the
  bodice/mantle are off by default in the creator anyway; **deferred**.
- `swMode:'fly'` and the artifact flight: the game already has 御劍.

### 3.2 Body (per frame, allocation-free)
Engine facts this relies on (E:2926, E:2967–2981): `gcSample` **resets every non-matrix node's T/R/S to rest** and then
writes the clip channels, every frame; `gcUpdate` then cross-fades with the previous clip, then calls
`clHairSim` (50's wrapper runs `relaxApply`/`sitPose` there, before the hair solve), then `gcMats`.
- **Where the scale goes:** after the cross-fade and **before** 50's pose overlay and the hair solve, so the sit IK
  (hands on knees, feet at shin ends), the relax arms and the hair collision all see the scaled skeleton. Scaling in
  an outer `gcMats` wrapper (the draft) would run *after* the sit IK and the hair solve and break both.
  - 53 wraps `gcSample`: when called with `S === g.S` it sets `BODY.pending = 1` (no other work).
  - 53 wraps `clHairSim` and `gcMats` **outside** 50's wrappers (same pattern as 50's `SIT.done`): the first of the
    two that runs with `BODY.pending` multiplies the locals, clears the flag, then calls the inner function. So it
    works with the hair sim on or off.
  - No restore is needed: the next `gcSample` resets the locals to rest. `hairExtrasBuild`/`hfGenerate`-style code that
    calls `gcSample` on a T-pose and `gcMats` must run with `BODY.suspend = 1` (§STEP 3).
- The rules are the creator's (C:1297): head ×3 axes; bust L/R; waist xz, with upperBody compensated by
  lerp(1, 1/waist, .72); hip xz, with the thighs compensated (lerp(1, 1/hip, .65)); shoulder translation x and scale
  x (lerp(1, s, .45)); legs scale thigh/shin y. Bone indices are resolved once from `md.bones[].nameE` and cached.
- **Centre lift** = (legs − 1) × (thighLen + shinLen), the lengths measured in the bind pose at init (replaces the
  creator's hard-coded 1.08). The creator adds it to the centre bone's *world* matrix inside its own `gcWorld`; the
  game cannot, so 53 converts it once into the centre bone's parent space and adds it to `g.T[center]`.
- **Meditation:** the leg factor used is `lerp(legs, 1, XX.playerFx.medW())` (and so the lift), so 50's sit pose and
  `SIT.seat` stay valid and there is no pop when sitting down.
- Height: `CH.height = dna.height`, `CH.scale = CH.height / H0`, where `H0 = md.y1 − md.y0` is **cached at
  charReady** (STEP 3 extras must not change the scale). The camera eye height (`XX.cam` lift) scales by
  height/1.62. `XX.playerFx.lookParams({ seatK: height/1.62 })` scales 50's `SIT.seat` and `T.medHover` (meters),
  otherwise a 1.50 m character floats ≈ 4 cm in meditation.
- **The collider radius (.32), the hit box and the movement stay unchanged.** Gameplay must not depend on looks.
- Known limits (accepted): ribbon/hair collision spheres (`md.hf.col`) do not grow with bust/hip; 豐盈 at max may
  show slight ribbon clipping (screenshot-checked in STEP 2).
- Cost: ≤ 0.02 ms/frame. The wrappers return immediately (one flag test) when the body group is default.

### 3.3 Face and hair shape (one-shot vertex sculpt)
- Port `applyFaceSculpt` (C:2433) as `hl.sculpt(md, base, dna)`.
- At first use, store `base` = copies of the bind positions of the head-material vertices (~280) and the hair
  vertices (~2.8 k after STEP 3), taken from `md.pos`.
- Write the result into `md.pos` and into `CH.posBuf` (`bufferSubData` on the touched range).
  - Correction: the Claris glTF has **no morphs** (`parseGLTFChar` returns `morphs:[]`, E:2857), so `CH.morph.U` is
    empty and `chMorph` never rewrites `posBuf`; there is no engine blink on the player (50's "eyes closed" in
    meditation writes `CH.blink`, which has nothing to drive). For safety with other models, 53 also copies the
    touched range into `CH.morph.base`, but nothing depends on it.
- **Model gate (all of §3):** every look job runs only when `CH.ok && /claris/i.test(CH.md.name) && CH.md.gc &&
  CH.md.hf` and `#clarisGLB` exists. A `--no-glb` build or a user-loaded PMX/cached model gets the RPG side only;
  the creator hides the 身段/容顏/髮/衣飾 tabs with the note 「此版本未內建 Claris 模型，僅可設定命格」.
- **Guard:** the head mesh's raw bbox y must fall in 2.48..2.86 ± 2 %. Otherwise the sculpt is disabled with
  `XX.logErr('hero.sculpt', …)` (protection against a different GLB).
- Cost: ≤ 1 ms per apply. The creator applies it live on slider input, coalesced per animation frame.

### 3.4 Textures (painted once; never per frame)
- **Raw images:** the engine keeps only recoloured blobs, so 53 extracts the raw head, hair and body PNGs from
  `#clarisGLB`:
  1. base64 → bytes;
  2. GLB JSON chunk;
  3. `images[].bufferView` → Blob → `createImageBitmap`.
  - The images are matched to materials by the same name regex as the engine. They are cached for the session and
    released after 10 s of creator inactivity outside the creator.
  - This only happens when a paint group is non-default.
- **Uploads:** each texture goes into its **existing** `CH.glTex[m.tex]` slot through `texImage2D` on unit 7, with the
  same size and mips as the engine's upload. VRAM does not grow.
- **The four painters:**
  - `paintHair(bmp, dna)` (port of C:773): recolours warm texels only. 50's `applyLook` then sets the hair diffuse to
    white instead of lilac through `lookParams({ hairTint:[1,1,1] })`. With `hairOrig:true`, the engine texture and
    the tint stay.
  - `paintHead(bmp, dna)` (port of C:801, 512²): skin, blush, eyes, iris, brows, mouth, 花鈿.
    - The landmarks are taken from the creator: centre x 166, mouth 263, eyes 363, brows 406, mark 414.
    - Any part set to `'orig'` is neither erased nor painted.
  - `atlasDNA(N=512, pal)`: a **parametric copy of the engine's `hfAtlasXX` (E:3119)**. It keeps the same 4-tile
    layout and math, with the colour constants taken from `pal`.
    - Acceptance: with `GAME_PAL` (the constants extracted from `hfAtlasXX`), the output differs from `hfAtlasXX(512)`
      by at most 1/255 per channel.
    - DNA → pal:

      | atlas element | DNA colour |
      |-|-|
      | skirt light / mid | cMain / mix(cMain, cGauze, .55) |
      | hem blush | cRib |
      | gold trims and embroidery | cHem |
      | hem band | cLine |
      | belt tile | cBelt, with cHem stripes |
      | gauze tile | cGauze |
      | ribbon tile | cRib → cMain |

    - The creator's 1024² 8-tile `hfAtlasCustom` does **not** match the engine's hanfu UVs and is not ported.
  - `skinBody(bmp, dna)`: only when skinBody is non-default. Time-sliced in 64-row slices.
    - The engine's body texture is **not raw**: `parseGLTFChar` recolours it with `hfRecolorPx(…,'hanfu')` (E:2804;
      hair gets `gcBlackHair`, the sword `'sword'`; the head is raw). `skinBody` therefore first runs the engine's own
      global `hfRecolorPx(data,'hanfu')` on the raw pixels, then tints only the skin mask (same `skin` term as
      E:3113). Acceptance: with default skin values the result equals the engine's body texture within 1/255.
    - `paintHair` starts from the raw hair image (like the creator) and is used only when `hairOrig === false`.
- **Palette** for the body parts outside the hanfu (`_ek` 1) and for the outline:
  `XX.playerFx.lookParams({ pal:{A,B,C,G,P,L}, edge })`.

  | palette key | value |
  |-|-|
  | C | cMain |
  | B | mix(cMain, cGauze, .6) |
  | A | darken(mix(cBelt, cLine, .4), .35) |
  | G, P | cRib |
  | L | lighten(cRib, .5) |
  | edge | darken(cLine, .55) |

  50 overwrites the existing `ling` `EL_LIST` entry **in place**. Leaving the sect preset 雲夢（預設） restores the
  exact current numbers.
- **Throttle in the creator:**
  - At most one repaint per animation frame and at least 120 ms between repaints of the same texture (last value wins).
  - `skinBody` and `atlasDNA` run only on the `change` event (slider release), not on `input`.
  - Fixes creator bug 7.

### 3.5 Parts, sword
- **Parts:** `m.skip` on `Hanfu_OuterGauze` for 紗, `Hanfu_Belt` for 腰帶, `Hanfu_Sleeve` for 袖. `RIB.on = pRibbon`.
  - **No 裙 toggle.** The engine has only four hanfu materials (`Hanfu_InnerSkirt`, `Hanfu_OuterGauze`,
    `Hanfu_Belt`, `Hanfu_Sleeve`; there is no `OuterSkirt`), and in game mode `hfCullBody` **deletes the body
    triangles under the inner skirt** (hip, thighs and shins down to 88 % of the skirt, E:3259–3268). Hiding the
    skirt would show holes. The creator's `Claris_OrigFlaps` split does not exist in the game.
  - The flag is `skip = origSkip || partOff`, where `origSkip` is what `chBuild` set (`diffuse[3] < .01`); never
    overwrite it with `false`.
  - 53 re-applies the flags whenever the `CH.mats` identity changes (`chBuild` makes new objects).
  - Skipped parts cost 0 draws. Ribbons are not tied to quality tiers (§7).
- **隨身劍:** the creator's artifacts become cosmetic blade palettes, with no stats:

  | id | name in the game | blade palette |
  |-|-|-|
  | ling | 雲夢靈劍 | current `lingjian`, default |
  | lotusSword | 青蓮劍 | jade |
  | iceSword | 寒淵劍 | ice blue |
  | fireSword | 赤凰劍 | vermilion |
  | darkSword | 玄陰劍 | violet-black |
  | jadeSword | 太虛玉劍 | white jade |

  - `swScale` maps to 50's `LOOK.swIdle` (clamped .55–.9). The flight board stays full size.
  - Element tier effects stay combat-driven.

### 3.6 Baked vs per frame

| when | work |
|-|-|
| boot (title; **the heroine is visible in the title vista**) | raw-image extract → paints → sculpt → STEP 3 rebuild, as a job queue of ≤ 8 ms slices on `requestAnimationFrame`, started at `charReady`. Only when the saved hero has a non-default group: while the queue runs, every `CH.mats[i].skip` is forced true (originals saved and restored), so she appears once, already customised — the same as a slightly later model load. Hard timeout 1.5 s, then reveal whatever is done. Each texture/sculpt swaps atomically. `XX.hero.ready` is a Promise for tests; **`doStart` never awaits it** (§2.1). |
| creator | per-group live apply as above |
| per frame | body `gcMats` wrapper (non-default body only); engine hair/ribbon sims as today |

---

## 4. Poses (STEP 4, optional, owner 50)
4.6 — correction: **50 already has both poses.** `RELAX`/`relaxApply` (50:~721) lowers the arms in the idle clip, and
`SIT`/`sitPose` (50:594–717) is a full lotus pose with hands on the knees, run from 50's `clHairSim`/`gcMats`
wrappers. Nothing is ported wholesale; STEP 4 is a *comparison* pass only:
- Compare 50's sit hands with the creator's `orientSitHand` + `ikArm` (C:1480, C:2295) on screenshots; adopt only the
  palm orientation / two-bone IK if it is visibly better, as an edit inside 50's `sitPose`, with ground clamps
  relative to `P.y` (creator bug 3). Body scale is already handled because §3.2 scales before the sit pose.
- Same for idle hands vs the creator's `relaxApply` (C:2304): adopt tuning numbers only.
- The sit skirt bell and skirt sway need `uSit*`/`uSkirtWind` shader uniforms. They are **deferred** to an
  engine-lane change and are not part of this spec.
- Fly / Design_Pose_2 is **dropped**: the game has its own 御劍 pose and hover.

---

## 5. RPG integration

### 5.1 `hero.rpg` schema
`{ sur, given, dao, addr:'f'|'m', origin, roots:{metal,wood,water,fire,earth} 0..100, rootMode:'fate'|'chosen',
mut:null|'ice'|'thunder', fates:[id,id,id], rolls, aspire, blade, alloc0:{stat:n} }`

### 5.2 Name, 道號, 稱謂
- **自凡塵起:** the surname is fixed to **沈** (the prologue's 沈家小院, 沈嬸, 沈族長, 沈氏祠). The given name is
  1–2 CJK characters.
- **跳過序章:** the surname is free, 1–2 characters (the creator's `XIANXIA_SURNAMES` give the random pool), and the
  given name is 1–2 characters.
- **Validation:** CJK Unified Ideographs only, otherwise trimmed. 隨機 draws from `XIANXIA_GIVEN`.
- **Where the name appears:**
  - `XX.player.name = sur + given`.
  - The 入門儀式 card already reads it (87:693; fallback 沈家子).
  - `#xhPF` shows the name above the realm tablet (80 hook; nothing when unset).
  - The 仙籍卡 and the 角色 sheet header.
- **道號:** optional, 2–4 characters. It is shown on the card and the sheet only, and becomes editable in 易容 after
  joining the sect.
- **稱謂:** `addr` defaults to `'f'` for new characters (Claris is a woman). For legacy saves `addr` is undefined and
  all text stays as today.
  - The player is addressed as male in **three** places, not one: 87:617 「恭喜**師弟**入門」 (雲裳), 85:566
    「**小兄弟**要找差事」 (鏢局), 87:226 「**小哥哥**，嚐嚐我的蝶粉」 (藍鳳兒 bark). No pronoun/他 references exist.
  - `XX.hero.fmt(s)` replaces, only when `addr === 'f'`, a fixed table: 師弟→師妹, 小兄弟→小姑娘, 小哥哥→小妹妹.
  - 52 wraps `XX.ui.talk(d)` (text + choice labels) and `XX.ui.toast(m)` with `fmt` at `XX.onReady`. 85 and 87 call
    them at call time (`toast = m => XX.ui.toast(m)`), so **85 needs no edit**. Only 87's `bark()` float bubble needs
    its one line (§1).
  - `XX.hero.term(m, f)` stays for module code.

### 5.3 出身 (replaces the creator's 6 sect origins)
The creator's origins (sect heirs, demon-sect agents, +150–680 靈石) contradict the mortal prologue. The new 出身 are
childhoods inside 煙雨鎮. They are the same for both start paths and are granted once through
`XX.townLife.give/addCoins` after `begin()`.

| id | 名 | 說明 (one line on the card) | grant | suggested sect colours |
|-|-|-|-|-|
| genglu | 耕讀之家 | 沈家小院長大，晴耕雨讀 | 乾糧 ×2 (8 文) | 雲夢（預設） |
| biaoju | 鏢局習武 | 自幼隨鏢師扎馬練拳 | 磨劍淬鋒磨刀石 ×1 (15 文) | 丹霞 |
| yaotang | 回春堂學徒 | 識得百草，略通包紮 | 止血金創散 ×1 (24 文) | 雲夢藥谷 |
| yujia | 南渡口漁家 | 水邊長大，搖得一手好櫓 | 銅錢 +15 | 青雲 |
| dangpu | 當鋪學徒 | 跟著朝奉看過不少古物 | 銅錢 +20 | 太虛 |
| citang | 祠堂拾來的孩子 | 身世成謎，命數難測 | 命格推演 +1 | 玄陰 |

Each 出身 grant is worth ≤ 24 文. Together with the 命格 coin grants (富甲一方 24, 家境殷實 12) the total is capped at
**≤ 60 文** (52 clamps), still below the 90 文 robe. No 靈石, no skill, no stat. Item ids/prices verified in 85:
`ration` 4 文, `it_43` 15 文, `pill_11` 24 文 (`PRICE`, 85:58). For 跳過序章 the grants go into the `legacy('skip')`
town state that `begin()` creates, which is why they run in `onStart` *after* `begin()`.

### 5.4 靈根 (feeds the 測靈碑)
- **Modes:**
  - 「天定」 (default): a hidden roll with the distribution below. The radar shows 「？」 until the stele.
  - 「自擇」: the player picks a template (天金/天木/天水/天火/厚土, 雙, 三, 雜) and can fine-tune with the 5 sliders.
- **Roll distribution:**

  | shape | chance |
  |-|-|
  | 天靈根 | 10 % |
  | 地靈根 (two elements ≥ 60) | 30 % |
  | 真靈根 (three) | 35 % |
  | 雜 | 19 % |
  | 異·冰魄 | 3 % |
  | 異·紫雷 | 3 % |

  Mutants exist only through 天定 (`mut` is set only by the roll; a manual slider pattern classifies as 地靈根).
  混沌道體 is removed.
- **Grade:** a port of `evalRootGrade` (C:3027), with the chaos branch → 雜 and the mutant branches gated on `mut`.
- **Stele (87 hook) — keeps the existing design.** Today the root is *earned by play*: `computeRoot()` (87:597) takes
  the most-cast skill element (≥ 3 casts, 冰→水, 雷→火, 毒→木, 禪→土) or else the top stat (route.md §5.3). The draft
  replaced that with the creator's root; that would silently remove a shipped mechanic. Instead
  `XX.hero.stele(el)` runs right after `computeRoot()`:
  - no hero / legacy, or 天定: returns `el` **unchanged**. For 天定 it permutes the hidden roll so that its strongest
    element is `el` (the grade/shape — 天/地/真/雜/異 — stays the hidden roll). So 天定 = "the stele reads what you
    became, the roll decides how pure it is".
  - 自擇: returns the chosen root's top element (冰魄 → water, 紫雷 → **fire**, matching 87's `SK_EL` lightning→fire).
  - The banner comes from `XX.hero.steleBanner(el)`: e.g. `['靈根・天水靈根','上品　技能點 +1']`,
    「水金地靈根」, 「異・冰魄靈根」. Tier text 天/異 上品, 地 中上品, 真 中品, 雜 中下品 (no 下品 at a celebration
    moment). Fallback is today's `['靈根・' + ELEM_N[el], '上品　技能點 +1']`.
  - The +1 skill point is unchanged for all. RS.root stays one of the 5 elements, so the rite card, the pillar and
    `ELEM_N` work.
  - **跳過序章** never visits the stele (the player starts joined). There 天定 is revealed at start from the hidden
    roll's own argmax, as a gold banner after the start banner and on the 角色 sheet; 自擇 is known already.
- **Affinity mods** (52 `modSources`):
  - Active once `route.trials.root` is set **or** `XX.townLife.joined()` (跳過序章 = already tested). Inactive for
    legacy saves without a hero.
  - **Equal budget per grade: 1.2 units in total.**

  | element | 1 unit = |
  |-|-|
  | 金 metal | crit +1.5 |
  | 木 wood | hpRegen +3 |
  | 水 water | mpRegen +3 |
  | 火 fire | dmgSpell +2.5 |
  | 土 earth | def +2.5 |

  | grade | elements | units each | example |
  |-|-|-|-|
  | 天靈根 | top 1 | 1.2 | 天水: mpRegen +3.6 |
  | 地靈根 | top 2 | 0.6 | 水金: mpRegen +1.8, crit +0.9 |
  | 真靈根 | top 3 | 0.4 | |
  | 雜靈根 | top 4 | 0.3 | |
  | 異·冰魄 | water 1.2 | + statusChance +3 | |
  | 異·紫雷 | metal 1.2 | + atkSpd +2 | |

  The total of one root is the size of one 問心 answer (+3–5 %). Element-typed damage affinity needs **no** combat
  hook: 60 already reads `mod('dmg_' + el)` per skill element (60:458). It stays optional (STEP 4) as
  `dmg_<root el> +3` inside the same mods source.

### 5.5 命格 (3 slots)
- **Rolling:**
  - The rarity weights are the creator's: 紅 .14 / 橙 .24 / 紫 .30 / 藍 .20 / 綠 .12.
  - **At most 1 紅.** A second red re-draws.
  - **No duplicates.** The per-slot `<select>` is removed (fixes creator bug 10).
  - The first draw is free, followed by **3 推演** (rerolls; 祠堂 出身 +1). Any slot can be locked (鎖定) before a
    reroll.
  - Mods are active from the start of the game.
- The creator's 魅力/幸運/壽元/靈石 have no game stat. 魅/運 effects become dodge/crit/coins as listed. Lifespan is
  shown as flavour only.

| id | 名 | rar | game mods (via `modSources`) / grant |
|-|-|-|-|
| tiandu | 天妒英才 | 紅 | exp +4, hp −2 |
| wusheng | 劍聖轉世 | 紅 | dmgSword +3, crit +1 |
| guigu | 鬼谷外門 | 紅 | cdr +2, exp +1 |
| qingguo | 傾國傾城 | 紅 | dodge +2, crit +1 |
| hundun | 混沌道胎 | 紅 | allStat +2, exp +1 |
| jianxin | 劍心通明 | 紅 | crit +2, critDmg +4 |
| hongmeng | 鴻蒙紫氣 | 紅 | exp +2, mpRegen +4 |
| shengti | 人族聖體 | 橙 | hp +3, def +1 |
| tianling | 天靈之體 | 橙 | mp +4, exp +1 |
| dandao | 丹道奇才 | 橙 | pill +6 |
| fujia | 富甲一方 | 橙 | 銅錢 +24 (grant) |
| fenghuang | 鳳凰血脈 | 橙 | hp +2, hpRegen +3 |
| daogu | 先天道骨 | 橙 | exp +2, cdr +1 |
| jianqi | 劍氣凜然 | 紫 | dmgSword +2 |
| linghu | 靈狐之魅 | 紫 | dodge +1, crit +1 |
| bingji | 冰肌玉骨 | 紫 | def +2 |
| jimin | 機敏過人 | 紫 | cdr +1, move +1 |
| zhendao | 陣道通玄 | 紫 | zoneDur +4 |
| yaoxiang | 藥香環繞 | 紫 | hpRegen +4 |
| xingchen | 星辰垂青 | 紫 | exp +1, crit +1 |
| ercong | 耳聰目明 | 藍 | rangeRanged +3 |
| shenqing | 身輕如燕 | 藍 | move +1.5 |
| jiayin | 家境殷實 | 藍 | 銅錢 +12 (grant) |
| xinru | 心如止水 | 藍 | mpRegen +3 |
| jingu | 筋骨強健 | 藍 | hpFlat +20 |
| shoujiao | 手腳麻利 | 綠 | atkSpd +1 |
| tige | 體格健朗 | 綠 | pdefFlat +2 |
| shanye | 山野求生 | 綠 | hpRegen +2 |
| shuxiang | 書香門第 | 綠 | exp +0.5 |
| qingxin | 清心寡欲 | 綠 | mpRegen +2 |

- **Worst case:** 1 紅 + 2 橙, e.g. tiandu + daogu + tianling. That gives exp +7 %, cdr +1 %, mp +4 %, hp −2 %.
  **`exp` from 命格 is capped at +6 in total** (52 clamps it), so it stays under the 仁/勇/智 class of bonus.
- The `mods` keys used all exist in 60's `mod()` set (checked: `exp crit critDmg cdr dodge allStat hp hpFlat mp
  mpRegen hpRegen def pdefFlat dmgSword dmgSpell pill zoneDur move atkSpd rangeRanged statusChance`). Units are those
  of 60: percent, except `*Flat`.
- 52 calls `XX.combat.recalc()` after commit or load.

### 5.6 Attributes
- The creator's 20-point budget over 體質/悟性/靈力/魅力/幸運/神識 is **replaced** by the game's own 5 Lv1 points over
  the game's six: 體魄 vitality, 力量 strength, 靈力 spirit, 身法 agility, 神識 perception, 悟性 comprehension.
- The 命格 tab offers 「初始屬性」 (optional): `alloc0` is spent through `XX.combat.allocateStat` in `onStart`
  (after `newChar` and `begin()`), capped by `PL.statPts`; then `C.save()`. Unspent points stay in `PL.statPts`.
- **The creator must not touch `PL` or any save before 入世.** At the title `PL` holds the *previous* save (重入仙途 is
  only confirmed by 入世), so `XX.combat.derived()` cannot be used for the preview. 52 computes the preview purely:
  Lv1 base stat (`10 + allBonus(1)` equivalent from `XX.DB`) + `alloc0`, and lists the 靈根/命格 mods as "+x %" lines.
  There is no creator hp/atk/power/grade: SSS saturation is gone (creator bug 9).
- 魅力/幸運 are not stats. 魅 shows on the card as a flavour line computed from `calcBeautyBonus`, with no effect.

### 5.7 志向 (from the 功法 manuals) and starting realm
- **志向:** the 6 manuals become an aspiration with no stats. It is a recommended 仙門 tab, shown as a seal on the
  技能書 faction tab (80, STEP 3, optional):

  | manual | faction |
  |-|-|
  | 青蓮劍訣 | sw 青雲御劍宗 |
  | 太清玄陰功 | wf |
  | 九轉焚天訣 | wf |
  | 雲夢回春典 | ap |
  | 太虛混元經 | nd |
  | 紫霄御雷訣 | wf |

  The four 江湖 `jw_*` starters are unchanged. 仙門 skills stay gated by `learnGate` until 選拔.
- **Starting realm** (updated by realms.md STEP 3, §8.5): 自凡塵起 starts at **凡人境・一級** (5 stat points, base
  stat 10 — 凡人 has no entry bonus; 52 `preview()` reads `DB.realm2[0].entry`). 跳過序章 starts at **後天境一級・煉氣期一級**
  (「入宗時長老為你引氣入體」). The card and the creator summary show these texts; 易容 shows the current realm. Levels count
  inside each realm (realms.md); there is no global level. The creator's realm slider is not shown.
- **(realms STEP 5)** 自凡塵起 characters reach the immortal track only by 引氣入體 after joining the sect; the 命格 體質 fates
  (混沌道胎 and the other 道體 +5, 筋骨強健 / 體格健朗 +2, cap 10) and the 靈根 grade (`XX.hero.rootGrade()`) feed the T4 chance.
  跳過序章 still starts at 後天 1 + 煉氣 1 with flight.

---

## 6. Save
- **Key:** `hero` inside `yunmeng.save.v1`.
  `{ v:1, made:'creator'|'legacy', t, dna:{…}|null, rpg:{…}|null, granted:0|1 }`. It is written through
  `XX.save.set('hero', …)`: at commit, at each 易容 confirm, and when `granted` flips — followed by `XX.save.flush()`
  (the store is debounced 400 ms). `hero`, `town` (coins/bag) and `player` (alloc) live in the **same** localStorage
  blob, so grants and `granted:1` are always written together: no double grant on reload.
- **`fixHero(o)`** runs on load and import:
  - Unknown version → legacy.
  - Each DNA key is whitelisted and clamped to its range. Colours must match `/^#[0-9a-f]{6}$/i`; enums are checked
    against their lists.
  - RPG: names are filtered (CJK), fates de-duplicated and red-capped, roots clamped 0..100, `mut` only from the enum.
  - Anything invalid falls back to `GAME_DNA` / defaults per key, never for the whole object.
  - Size cap 32 KB.
- **Migration:**

  | existing save | result |
  |-|-|
  | none (first run) | title → creator on new game |
  | pre-town `legacy` / `skip` / town / route saves without `hero` | `made:'legacy'`, DNA null, rpg null: **identical look and stats**, `XX.player.name` unset (沈家子 fallback), `addr` undefined; one-time 易容 hint |
  | `hero` v1 | loaded, applied at boot (§3.6) |
  | 易容 on a legacy save | creates `hero` with `made:'legacy'`, DNA set, rpg null (no stat effect; 命格 tab shows 「前塵已定」) |

- **Export/import:**
  - 匯出 downloads `yunmeng-hero.json` as
    `{ fmt:'yunmeng.hero', v:1, dna, rpg, credit: CLARIS_CREDIT }`.
  - 匯入 accepts that format or the **creator's own export** `{ version:7, dna, rpg }`:
    - The DNA is mapped key by key.
    - From the RPG, the name, 道號, roots (with `rootMode:'chosen'`) and fates (re-validated) are imported.
    - The creator's origin, manual, artifact and realm are ignored.
  - Touch fallback: a textarea paste box. In 易容 mode, import touches the DNA only.

---

## 7. Performance and quality tiers

| item | budget (SwiftShader headless = CPU-bound JS is the same speed as real hardware; GPU numbers relative) |
|-|-|
| default DNA (legacy or GAME_DNA) | **0 ms init, 0 extra draws/tris; screenshots bit-identical** |
| raw image extraction | ≤ 70 ms CPU (base64 + 3 `createImageBitmap`), only when a paint group is non-default |
| paints | hair ≤ 45, head ≤ 25, `atlasDNA` 512² ≤ 70, `skinBody` ≤ 95 ms; uploads ≤ 5 ms each on a real GPU |
| sculpt | ≤ 1 ms |
| STEP 3 extras + `chBuild` rebuild | ≤ 15 + ≤ 30 ms, only when hairStyle ≠ long |
| total boot apply (worst case, all groups) | ≤ 350 ms CPU, sliced ≤ 8 ms per frame on the title (heroine skip-masked while it runs, §3.6, hard reveal at 1.5 s); never awaited by `doStart` |
| per frame CPU | body wrapper ≤ 0.02 ms; extras hair sim ≤ +0.03 ms; total ≤ +0.05 ms |
| draws / tris | character main pass ≤ 14 + 2 draws (one extra hair material when hairStyle ≠ long; skipped parts subtract), ≤ 10.3 k + 1.5 k tris at med; reflection +1 draw on low/med |
| perf tool | `tools/perf.mjs --quality med` with the default hero: draws ±0, tris ±0, swMs ≤ +2 % vs `.perf/route.json`; with a full custom hero: draws ≤ +3, tris ≤ +1 %, swMs ≤ +3 % |
| creator screen | ≥ the game's fps at the same quality; slider repaint ≤ 1 per 120 ms per texture |
| JS heap | ≤ +12 MB while the creator is open; ≤ +3 MB after (raw bitmaps released) |

**Quality tiers: none added.** The draft's 低 rules are removed:
- `RIB.on = false` on 低 would change the look of **every** player on 低, including legacy saves (breaks D3).
- "hair sim every other frame" would flicker: `gcSample` resets the hair bones to rest every frame, so a skipped
  solve shows the rest pose for one frame.
- The STEP 3 extras are skinned to the existing `headBone`/`BoneHair1–4` (C:2098–2103), they add no bones or chains,
  so there is nothing to make "rigid".
- Ribbons and hair physics therefore behave exactly as today on every tier; the only DNA controls are `pRibbon`
  (→ `RIB.on`) and `hairPhys` (→ `HAIRP.on`, default true).

---

## 8. Implementation steps (sequential) and acceptance

Common rules for all steps:
- `node build.mjs` must pass.
- `XX.errors` must stay empty across every flow.
- `#dev` screenshot (`tools/shot.mjs --url-hash '#dev'`) must be byte-identical to
  `/tmp/claude-0/s/328128479500/scratchpad/fx4/reg/dev.png` of the same build config (re-capture it on the
  post-figures build before STEP 1 if figures has landed since).
- The full route playthrough `/tmp/claude-0/s/328128479500/scratchpad/fx4/fp.json` (steps `town/h0.js` → … →
  `fp_21_reloaded`; the fx4 files are in the scratchpad, not the repo) must pass. **Correction:** it does *not* start
  only via `XX.hud.start`: step `rl/sx/q01.js` clicks `#xhTitle [data-a=new]` then `[data-a=prologue]`, and
  `fx4/hp.js` clicks `[data-a=skip]`; after the 80 hook both land in the creator. The one permitted adaptation:
  copies `q01c.js` / `hpc.js` (in `cc/`) that, after the click, call `await XX.creator.debugAccept()` — commits a
  hero with `GAME_DNA` and an **empty** rpg (no 出身, no 命格, no alloc, no name), i.e. legacy-equivalent stats and
  look — and `fp_cc.json` pointing at them. Every other step and every PASS line stays as is, and the screenshots
  must match the pre-change run. `debugAccept` is documented as test-only in XX_API.
- Old-save screenshot comparisons are taken with `SET.hints = false` (the one-time 易容 hint and the 對鏡梳妝 prompt
  near 沈家小院 are expected new pixels, tested separately).
- Screenshots are 1280×720 (`--w 1280 --h 720`), stored under `.shots/cc/`.

### STEP 1 — core, save, flow, 命格 (52 + 82 shell + 80 hooks + `XX.cam.stage`)
**Build:**
- 52: schema, `GAME_DNA`, `fixHero`, save, `onStart`, tables, mods source, grants, name, `term`/`fmt` + talk/toast wrappers.
- 82: shell with the 命格 tab fully working, the other tabs stubbed, plus 仙籍卡, export/import of rpg, keyboard
  and touch layout.
- 80: the 5 hooks.
- 50: `cam.stage`.

**Accept:**
1. **e2e new game:** title → 開始修行 → 自凡塵起 → creator opens (state `menu`, HUD hidden, stage camera) →
   name 沈+「清瑤」, 出身 回春堂學徒, 天定, roll fates → 定命 → card → 入世.
   - Then: the prologue starts at 沈家小院 as today.
   - `XX.player.name==='沈清瑤'`; `TL().has('pill_11')===1`; `XX.combat.mods()` contains the fate mods.
   - `hero.made==='creator'`, `granted===1`.
   - Reload → 繼續 → same name/mods, no second grant.
2. **跳過序章:** the creator offers a free surname; the start is at the sect plaza exactly as today (position equal to
   baseline ± 0.1 m).
3. **返回** from the creator → title; nothing written (`hero` absent).
4. **Old saves:** before any code change, capture 4 fixtures from the pre-change build with
   `JSON.stringify(localStorage)` into the scratchpad `cc/fix/*.json`: pre-town legacy, town mid-prologue,
   route mid-climb, route done. Then load each one:
   - 繼續 works;
   - `hero` stays absent;
   - mods/stats are equal to baseline (`JSON.stringify(XX.combat.derived())` and `XX.combat.mods()` identical; there is
     no `XX.debug.combat`);
   - 3 screenshots (idle at spawn, run, meditation) are **pixel-identical** to the pre-change build;
   - the hint shows once.
5. **Fates:** 500 automated rolls → ≤ 1 red, no duplicates, rerolls limited to 3 (+1).
6. **Import:** a creator v7 JSON with a hostile payload (huge strings, `__proto__`, NaN, unknown fates) → sanitised,
   no throw.
7. Screenshots: `cc_s1_fate_desktop.png` (1280×720), `cc_s1_fate_portrait.png` (390×844), `cc_s1_card.png`.
8. **Flow safety:**
   - 返回 after changing the look (STEP 2+) → the title shows the previous look again; `XX.save.data` byte-equal to
     before opening; `PL` (lv, exp, alloc, stones, learned) unchanged — the creator never touches `PL` before 入世.
   - 跳過序章 via the creator: `S.player.yaw` and `S.cam` equal the baseline start (± 0.01).
   - A plain `XX.hud.start(true)` after a custom hero existed → `hero.made==='legacy'`, look back to `GAME_DNA`.
   - Typing 「清瑤」 (IME composition events) and the letters q/e/r/z in the name field → no tab switch, no roll.
   - Drag/wheel over the stage → `S.cam.yaw/pitch/dist` unchanged after close.
   - 易容 from the pause menu → close → state `play`; refused while dead / in the ring duel.
   - Page reload while the creator is open → title, nothing saved.
   - A `--no-glb` build: the creator shows only the 命格 tab and completes a new game without errors.

### STEP 2 — appearance core (53 + the 身段/容顏/髮(colour)/衣飾 tabs + 50 `lookParams`)
**Build:** §3.2–3.5 (except hair styles), the boot job queue, the creator live preview with throttle, DNA
export/import.

**Accept:**
1. **Identity:** `atlasDNA(512, GAME_PAL)` vs `hfAtlasXX(512)` max diff ≤ 1. With `GAME_DNA` the apply queue is
   empty, and screenshots equal STEP 1.
2. **Feet on the ground:** for each body preset (原身/修長/嬌小/豐盈), feet are within ±1 cm of the ground at idle and
   run. The meditation seat height is unchanged within ±2 cm.
3. **Face:** after a sculpt, `CH.posBuf` read back (`getBufferSubData`, headless) equals `md.pos` on the head range, and
   stays equal after 600 frames incl. meditation (nothing rewrites it). Skin-body identity: default skin →
   `skinBody` output equals the engine body texture within 1/255.
4. Screenshots (1280×720), each with the stage camera, plus in-world views:
   - 全身 for 4 body presets;
   - 面容 for 3 face presets × 2 make-up sets;
   - hair colours: black original, silver + blue tip;
   - 6 sect palettes in world daylight;
   - parts off (紗, 袖, 腰帶) — no body holes visible;
   - 3 blade palettes;
   - the same character in the 煙雨鎮 street, at the stele and in sword flight (fog, shadow, reflection intact).
5. **Save/reload:** custom DNA → reload → boot apply ≤ 350 ms (timed by `XX.hero.stats().applyMs`) → identical
   screenshot.
6. **DNA export/import** round-trip → equal `hero` JSON.
7. **Perf:** the §7 rows (default and full custom).

### STEP 3 — hair styles, 易容, 稱謂, 87 hooks (after the figures STEP 2 has merged)
**Build:**
- Hair extras (port `hairExtrasBuild` C:2098 and the tuck sculpt). It samples the T-pose with `gcSample` and calls
  `gcMats` (C:2104–2105), which resets `g.sh.w/wf`: run it with `BODY.suspend = 1` (no body scale, and 50's sit/relax
  must be inactive: `MED.w === 0`), **only in state `title` or `menu`**, never in `play`, and re-sample the current
  clip afterwards.
- One `chBuild(md)` rebuild (never `chTextures`; assert `CH.glTex.length` is unchanged), with this checklist after
  the rebuild:
  - `md.name` still matches /claris/i;
  - `md.gc.C.yujian` and `g.sh` intact;
  - `HAIRP.ch = null` (re-init);
  - `RIB.ready = false`;
  - `m.skip` re-applied;
  - 50's look re-applied (by identity);
  - `CH.morph.base` re-sculpted;
  - `CH.scale` still uses the cached `H0` (§3.2);
  - `HIT.ver` bumped (chBuild does it).
- 易容 from the pause menu and the mirror; 稱謂 `fmt` wrappers; 87's 3 lines; the optional 志向 seal.

**Accept:**
1. 5 hair styles × run/flight/meditation screenshots on 低 and 中: no clipping through the head; extras follow the
   simulated `BoneHair` chains.
2. Toggling quality 低↔中 live → no error; `RIB.on` unchanged (= `pRibbon`); a legacy save on 低 is pixel-identical
   to the pre-change build.
3. **Stele:** 自擇 天水 → banner 「靈根・天水靈根」 上品, `RS.root==='water'`, mpRegen +3.6 active after.
   天定 hero and legacy save → `RS.root` equals the baseline `computeRoot()` for the same notes/stats; 天定 shows a
   graded label whose top element is that root. 跳過序章 + 天定 → root revealed at start.
4. The rite card shows the created name. With `addr:'f'`: 雲裳 says 師妹, the 鏢局 line says 小姑娘, 藍鳳兒's toast and
   float bubble say 小妹妹. A legacy save keeps all three male forms.
5. **易容** at the mirror → change hair and colours → confirm → reload → kept. 命格 is read-only; refused in a duel.
6. The full route playthrough (`fp_cc.json`, §8 common rules) passes, plus a **new run with a created character**:
   `q01` variant `q01h.js` fills the creator (custom DNA, 回春堂學徒, fixed fates via a seeded roll) and clicks 入世
   through the real UI. All steps PASS and the screenshots show the custom look. Note that fate mods make fights
   slightly easier; PASS lines, not timings, are compared.
7. Perf §7 with a hair style ≠ long.

### STEP 4 (optional) — poses and combat affinity
- Relax idle hands, meditation palm IK (§4.6).
- Element affinity through the existing `dmg_<el>` mod key (60:458): +3 % for skills of the root element, only after
   the stele (or at start for 跳過序章). No combat hook.
- Shader items (skin gloss, skirt sway/drape) are proposed to the engine lane separately.
- **Accept:** meditation and idle screenshots before/after; IK hand-to-knee error ≤ 2 cm across body presets; no
  per-frame allocation (heap flat over 600 frames).

---

## 9. Coordination with the concurrent NPC-figure work (`figures.md`)
- **Do not touch** `46-figures.js`, `47-route-build.js`, `45-town.js`, `docs/modules/figures.md`, `route.md`
  figure sections.
- **Conflict points:**
  1. **87-route-life.js:** figures adds 2 lines (`syncFigs` passes `who`; `plazaUp` sets `ys.who`). Ours are 3 lines in
     other functions (`chanTick` ×2 — stele element + banner — and `bark()`); `computeRoot` and the 「師弟」 string are
     no longer edited (§5.2, §5.4). They land **only after figures STEP 2 is merged**, as a separate rebased commit.
     `46-figures.js` already exists in the working tree (figures in progress): re-read 87 before landing.
  1b. **Wrapped globals:** only 50 wraps engine functions today (`clHairSim`, `gcMats`, 50:754–755); 46/47 wrap none,
     and nobody wraps `XX.ui.talk/toast`. Our wrappers (`gcSample`, `clHairSim`, `gcMats` in 53; `XX.ui.talk/toast` in
     52) sit outside 50's. If figures later wraps any of them, the load order (46 < 50 < 52/53) keeps ours outermost.
  1c. **50-player.js** is not in the figures file list; our ≈ 50 lines there do not conflict.
  2. **engine.html:** neither workflow edits it. If a later figures deviation needs engine edits, re-check the
     `drawChar`, `chBuild`, `gcMats`, `hfAtlasXX` and `CH.morph` line references used here.
  3. **GL:** 46 owns UBO bindings 0–1 and its own program. We use no UBO, no program, and unit 7 only transiently
     (46 re-binds its atlas on unit 7 before each draw, 46:1546, so a repaint upload in between is harmless). Never
     unit 14/15 (the engine's `chTextures`/bone texture units).
  4. **Global `EL_LIST`/`EL_T`:** 50 appends `ling`/`lingjian`; we update those entries in place and never append.
     46 does not use `EL_LIST`.
  5. **`hfGenerate` lineage:** 46 copies the method; we do not change the engine's `hfGenerate`/`hfBuild`.
  6. **Perf baselines:** `.perf/route.json` and `fig.json` move when figures lands. Re-baseline the §7 comparisons
     on the post-figures build.
  7. **`XX_API.md`:** both add addenda; append ours after the figures addendum.
  8. **Event names:** ours are `heroApplied`, `heroCommit`, `creatorOpen`, `creatorClose`. No clash with
     `faceSlip`, `trial`, `duelStart`.

---

## 10. Licence / credit (binding)
- Claris © gacogames, CC BY-NC 4.0:
  - `CLARIS_CREDIT` stays in `#gcCredit`, which shows while `/claris/i.test(CH.md.name)`. Rebuilds keep the name.
  - The creator footer, the 仙籍卡 PNG (it contains a render of the modified model — an adaptation, so attribution
    and "modified" are required there; `CLARIS_CREDIT` already says 已修改) and the exported JSON carry the credit.
    `CLARIS_CREDIT` is a lexical `const`: read it bare, not as `window.CLARIS_CREDIT` (which is `undefined`).
  - The credit also shows in a `--no-glb` build only when a Claris model is actually loaded (unchanged engine rule).
  - No commercial use.
  - Note for the user (not a game change): the uploaded creator page v21 itself embeds the Claris GLB but shows no
    credit anywhere; if that page is shared on its own it should get the same credit line.
- The creator code is the user's own work, ported with attribution in README.

## 11. Public API (to document in XX_API)
- `XX.hero`:
  - `get()`, `commit(hero)`, `reset()`, `onStart(isNew, opt)`
  - `ready` (Promise), `apply(dna, {groups})`
  - `stele(el)`, `steleBanner(el)`, `term(m,f)`, `fmt(s)`, `mods()`
  - `tables`, `GAME_DNA`, `fix(o)`, `stats()`
  - `look.*` (53)
- `XX.creator`: `open({mode:'new'|'mirror', skip}, onDone, onBack)`, `close()`, `isOpen()`; test-only
  `debugAccept()` (§8).
- 50: `XX.cam.stage(o|null)`, `XX.playerFx.lookParams(o)`, `XX.playerFx.medW()`.
- `tools/perf.mjs --eval-file` (STEP 2).

---

## 12. Review changes (adversarial review against the code, 2026-12-16)

Every claim in the draft was checked against `src/engine.html`, `src/xx/*.js`, `cc/main.js` and the fx4 scripts.
Changes made in this file, and why:

| # | where | problem found in the code | change |
|-|-|-|-|
| R1 | §2.1, §8 | The fx4 playthrough does **not** start only via `XX.hud.start`: `rl/sx/q01.js` clicks `[data-a=prologue]` and `fx4/hp.js` clicks `[data-a=skip]`. After the 80 hook both would open the creator and the gate would fail. | One documented adaptation (`q01c.js`/`hpc.js` + `XX.creator.debugAccept()` = legacy-equivalent hero); everything else unchanged; absolute scratchpad paths for fx4. |
| R2 | §2.2, §3.6, §7 | The heroine is **visible on the title** (title screenshot `.shots/route/f73_01_title.png`); 50:888 is the spirit-FX flag, not the character. "Painted while the title hides her" was false; the boot apply would visibly pop. | Skip-mask her while the boot queue runs (≤ 1.5 s), atomic swaps. |
| R3 | §2.1, §3.6 | `doStart` awaiting `XX.hero.ready` would make it async; scripts call `XX.hud.start` and expect `play` on return. | `doStart` stays synchronous. |
| R4 | §3.2 | Scaling bones in an outer `gcMats` wrapper runs *after* 50's sit IK and the hair solve (both in the `clHairSim` path), so hands-on-knees/feet and hair would be solved on the unscaled skeleton. The restore buffer was also unnecessary: `gcSample` resets all locals to rest every frame. Cross-fade happens after sampling. | `gcSample` flag + outer `clHairSim`/`gcMats` wrappers apply the scale after the blend and before 50's poses; no restore; lift converted to parent space; legs blend to 1 by `MED.w`; `seatK` for `SIT.seat`; scale uses `H0` cached at charReady. |
| R5 | §3.3, §8 | Claris (glTF) has **no morphs** (`morphs:[]`), so there is no blink and `CH.morph.base` never rewrites the buffer; the "blink still works" test was impossible. | Corrected; test replaced by a buffer read-back. |
| R6 | §3.1, §3.5 | No `Hanfu_OuterSkirt` exists, and in game mode `hfCullBody` deletes the body under `Hanfu_InnerSkirt` → hiding 裙 shows holes. Also `m.skip=false` would un-skip transparent materials. | 裙 toggle removed; `skip = origSkip \|\| partOff`. |
| R7 | §3.4 | The engine's body texture is `hfRecolorPx(…,'hanfu')`-recoloured, not raw; painting skin on the raw image would drop the robe recolour. | `skinBody` = engine `hfRecolorPx` + skin tint, with an identity test. |
| R8 | §3.3 | No gate for `--no-glb`, a cached PMX or a user model (`#clarisGLB` missing / name not Claris). | Model gate; RPG-only creator in that case. |
| R9 | §1 | `CH`, `RIB`, `CLARIS_CREDIT`, `EL_LIST` are lexical `const`s — `window.CH` is `undefined`. | Module rule: bare names with `typeof` guards. |
| R10 | §7 | 低-tier rules broke D3 (ribbons vanish for every 低 player, legacy too) and "hair sim every other frame" flickers (hair bones reset each frame). Extras add no bones, so "rigid extras" was moot. | No tier rules; `pRibbon`/`hairPhys` only. |
| R11 | §4 | 50 **already has** relaxed idle arms (`RELAX`) and a lotus pose with hands on the knees (`SIT`). | STEP 4 is a compare-and-tune pass inside 50, not a port. |
| R12 | §5.4 | The stele root is a shipped mechanic (earned from skill use / stats, route.md §5.3). Overriding it with the creator's root silently removes it. Thunder→metal also contradicted 87's lightning→fire. 跳過序章 never reaches the stele. | 天定 keeps `computeRoot`'s element (the roll only gives the grade); 自擇 overrides; 紫雷→fire; 跳過序章 reveals at start; `computeRoot` itself untouched. |
| R13 | §5.4, STEP 4 | Element damage affinity "needs a combat hook" — false: 60 reads `mod('dmg_'+el)`. | Uses the existing mod key. |
| R14 | §5.2 | The player is addressed as male in 3 places (87:617 師弟, 85:566 小兄弟, 87:226 小哥哥), not 1; the draft's plan left 85 wrong. | `XX.hero.fmt` via `XX.ui.talk/toast` wrappers (no 85 edit) + 1 line in 87 `bark()`. |
| R15 | §5.6 | The preview used `XX.combat.derived()`, but at the title `PL` still holds the previous save; computing a Lv1 preview would require mutating it before 入世. | Pure preview in 52; nothing touches `PL`/saves before 入世; `alloc0` applied after `begin()`. |
| R16 | §2.1 | Grants "after begin()" needed a second 80 hook; `onNewGame` before `newChar`/`begin` would be wiped. | Single `onStart` line after `begin()` (still 5 hooks in 80). |
| R17 | §2.1 | 返回/取消 left the previewed look on the live character; a plain new game kept a stale custom look. | Revert on 返回/取消; `onStart` without hero re-applies `GAME_DNA`; 重入仙途 pre-fills the old DNA. |
| R18 | §2.2 | 80 overwrites `body.dataset.xs` on every state change; the draft set it to `'creator'`. Title→menu already hides the title overlay via 80's listener. | `body.xc-open` class; reuse 80's own listener for title hide/show. |
| R19 | §2.2 | The engine's canvas drag/wheel handlers move `S.cam` in every state; rotating `S.player.yaw` would change the 跳過序章 start yaw (no teleport there) and trigger turn-lean. | Stage camera orbits; `#xcDrag` capture layer; model yaw never touched; camera collision kept. |
| R20 | §2.3 | Shortcuts `Q/E/R/Z/1–5` would fire while typing a name (and during CJK IME composition). | Ignore in text inputs / `isComposing`; capture-phase listener. |
| R21 | §2.1 | 易容 from the pause menu would return to `paused` with the pause panel already closed. | Returns to `play`. |
| R22 | §5.3 | 命格 coin grants stack with 出身 grants (up to 56 文). | Total capped at 60 文 (< 90 文 robe); item ids/prices verified. |
| R23 | §6 | Save is debounced 400 ms. | `flush()` after commit; grants and `granted` share one blob. |
| R24 | §8 | `XX.debug.combat()` does not exist; old-save shots would catch the new hint/prompt. | `derived()`/`mods()` diff; hints off for pixel tests; new flow-safety tests (返回, yaw, PL untouched, IME, drag, pause, reload, `--no-glb`). |
| R25 | §1, §7 | `tools/perf.mjs` cannot seed a custom hero. | Additive `--eval-file` flag in STEP 2. |
| R26 | STEP 3 | `hairExtrasBuild` samples a T-pose and calls `gcMats`, resetting `g.sh.w/wf`; with our wrappers it would bake the body scale/sit pose into the extras. | `BODY.suspend`, `MED.w === 0`, only in `title`/`menu`, re-sample afterwards. |
| R27 | §9, §10 | 46 is already in the tree; card PNG is an adaptation; `CLARIS_CREDIT` is not on `window`; the user's own v21 page shows no credit. | Coordination and licence notes updated. |

Verified as correct (no change): `drawChar` honours `m.skip` (E:2716); `RIB.on`/`HAIRP.on` exist and are honoured;
`hfAtlasXX` at E:3119; `XX.townLife.give/addCoins/joined`, `XX.route.life.duel`, `XX.combat.allocateStat/derived/
mods/recalc`, `C.modSources`; all 21 mod keys of §5.5 exist in 60; `pill_11`/`it_43`/`ration` and their prices;
the rite card reads `XX.player.name` (87:693); `XX.setState('menu')` is a valid state and 70 does not attack in it;
`#dev` skips modules ≥ 10; texture unit 7 is the module scratch unit.

### Open questions for the user (defaults chosen; the spec follows the default unless told otherwise)
1. **稱謂 default for new characters = 師妹 (female forms)**, because the model is Claris. Legacy saves keep today's
   male forms. Alternative: keep male forms for everyone.
2. **靈根 「天定」 = the stele still reads your play style** (today's mechanic) and the hidden roll only sets how pure
   the root is; 「自擇」 picks the element outright. Alternative: 天定 fully decides the element at creation.
3. **No 裙 (skirt) toggle** — the game cuts the body under the skirt; offering it would need an engine change.
   Alternative: an engine-lane change to keep the cut triangles in a separate hidden material (out of this spec).

---

## 13. Deviations (as built)

### STEP 1 (2026-12-16)
Built: `src/xx/52-hero.js` (`XX.hero`), `src/xx/82-creator.js` (`XX.creator`), 5 hooks in `src/xx/80-hud.js`, `XX.cam.stage`
in `src/xx/50-player.js`. Where the spec and the code disagreed, the smallest working change was made:

| # | spec | as built | why |
|-|-|-|-|
| D1 | §8 STEP 1 #8: 返回 leaves `XX.save.data` byte-equal | 82 wraps `XX.save.set`: while the creator is open in **new** mode every write is dropped (counted in `XX.creator._st.held`). 易容 (mirror) mode is not gated. | 60's 15 s autosave keeps running in `menu` (60's `combatTick` returns early only in `title`) and rewrote `player` while the creator was open. Nothing in the dropped writes matters: 入世 rewrites everything via `doStart`, 返回 goes back to the title. |
| D2 | §2.2 framings 全身 3.4/34°/0.55, 半身 1.9/30°/0.78, 面容 0.95/24°/0.93 | 全身 4.3/34°/0.50, 半身 2.5/30°/0.72, 面容 1.3/24°/0.83 (look point as a fraction of the model height) | Measured on the in-game Claris: her eyes sit at ≈ 0.83 × height (large chibi head), so 0.93 framed the hair top and 0.95 m cut the face. The new numbers frame the face/bust/whole figure with the panel on the left (`sx` from the panel's right edge). |
| D3 | §5.1 `hairStyle` enum | `'ponytail'` is accepted on import as an alias of `'pony'` | creator v7 exports use `ponytail`. |
| D4 | §2.1 pause-menu 「易容」 | the button is **always** present in the pause menu (not added only when `XX.creator` exists); the click checks `XX.creator.canMirror()` and otherwise toasts 「此刻不宜易容」 | 80 builds the pause menu at parse time, before 82 loads. Side effect: the pause menu is one row taller, so pause-menu screenshots differ from the pre-change build (gameplay shots do not). |
| D5 | §5.2 name display | in addition: the player frame `#xhPF` shows the name (`.nm` line, empty for legacy) and the 人物 sheet starts with `XX.hero.sheetTag()` (name · 道號 · 出身 · 命格 in one line) | the spec asks for the name to be visible after 繼續; these are the two places the HUD already had room. |
| D6 | §5.2 line numbers 87:617 / 87:226 | the strings are at 87:620 (師弟) and 87:229 (小哥哥) after the figures merge (11f8453) | line drift only; 87 is not edited in STEP 1 (the 87 `bark()` line lands in STEP 3). The talk/toast wrappers already cover 85:566 (小兄弟) and the 87 dialogs that go through `XX.ui.talk`. |
| D7 | §3.6 `apply(dna)` | STEP 1 `apply()` only computes the changed groups and emits `heroApplied`; nothing is drawn differently | the look integration is STEP 2 (53). The creator stores and exports DNA, but the 身段/容顏/髮/衣飾 tabs are stubs. |
| D8 | §5.4 root mods | the root's mods are active only once the root is revealed (`route.trials.root` set, joined, or 跳過序章's reveal). **Narrowed in STEP 5 (review B-F10):** `rootMode:'chosen'` no longer counts as revealed, so 自擇 waits for the stele too, as §5.4 says. | an unrevealed 天定 root would otherwise change stats before the stele reading. |
| D9 | §8 test-only `debugAccept()` | commits `GAME_DNA` + an empty rpg (`made:'creator'`, no name, no grants, no fates); legacy-equivalent stats and look | used by the adapted playthrough scripts `q01c.js` / `hpc.js` (§12 R1). |
| D10 | §2.3 仙籍卡 portrait | read back from the WebGL canvas in an `XX.post` callback one frame after the card is requested (the stage camera is on 半身) | the canvas is not `preserveDrawingBuffer`; reading after the frame gives a blank image. |
| D11 | §8 STEP 1 #4: old-save screenshots **pixel-identical** to the pre-change build | `derived()` / `mods()` are compared exactly (identical for all 4 fixtures); the screenshots are compared against a **second run of the pre-change build** as the noise floor, plus a side-by-side look | two runs of the *same* pre-change build already differ in 20k–290k pixels (water, clouds, cloth and NPC animation follow wall-clock time; SwiftShader runs at ≈ 1 fps under load), so byte/pixel identity cannot be a pass criterion on this machine. The new build's differences are in the same range and no difference is visible side by side. |
| D12 | §8 (gate) `#dev` byte-identical screenshot | checked by construction: the built page is byte-identical to the pre-change build up to the first changed line, which is inside `50-player.js` (a module ≥ 10, skipped by `#dev`); the `#dev` screenshot shows the pristine demo with the credit and no errors | the `#dev` demo is time-animated as well (two pre-change runs differ in 234k pixels). |
| D13 | fixtures | the 4 old-save fixtures were captured from the pre-change build: `pretown` / `townmid` by hand, `climb` / `done` from the pre-change fp playthrough (`dumpClimb` / `dumpDone`); loading one must neutralise `XX.save.flush` first, otherwise the `pagehide` flush overwrites the fixture with the page's in-memory save | test-harness note only. |

### STEP 2 (2026-12-16)
Built: `src/xx/53-hero-look.js` (`XX.hero.look`: body wrappers, face/hair sculpt, the four painters, parts, palettes,
job queue + boot mask), the 身段 / 容顏 / 髮 (colour + shape) / 衣飾 tabs in `src/xx/82-creator.js` (live preview,
per-tab 隨機 / 復原, 沿用舊容／重新捏臉), `XX.playerFx.lookParams` / `medW` in `src/xx/50-player.js`, `apply` wired into
`commit` / `onStart` / `reset` in `src/xx/52-hero.js`, `tools/perf.mjs --eval-file`. Deviations:

| # | spec | as built | why |
|-|-|-|-|
| D14 | §3.3 sculpt `base` = head/hair bind positions "taken from `md.pos`"; guard "raw bbox y in 2.48..2.86 ± 2 %" | the creator's sculpt math works in the **raw glTF mesh space** (y ≈ 2.5–3.3), but `md.pos` is baked through the skin bind matrices (Root's 90° turn). 53 rebuilds, once, the raw position + blended bind matrix of every head/hair vertex from `md.gcx` (same vertex order as `parseGLTFChar`), checks that it reproduces `md.pos` (max error 2·10⁻⁷), sculpts in raw space and writes `bind × raw` back to `md.pos` + `bufferSubData`. Guard: raw head y is 2.4996..3.0683 (the head mesh includes the crown), so the guard is "bottom within 2 % of 2.48 and top ≥ 2.86 − 2 %" plus the reproduction check. The default restores a saved copy of the original range exactly. | a sculpt on baked positions would apply the creator's y-bands (chin / jaw / cheek) to the wrong axis. |
| D15 | §3.6 job slices ≤ 8 ms | slice budget = max(8 ms, 15 % of the measured frame time), capped at 60 ms | SwiftShader frames take 500–1000 ms; an 8 ms slice would spread a 300 ms apply over ~40 frames (≈ 40 s). On a 60 fps machine the budget is 8 ms. |
| D16 | §3.2 `seatK` scales `SIT.seat` **and** `T.medHover` | `seatK` scales `SIT.seat` and the camera eye height only; `T.medHover` (the float height in meditation) is not scaled | the folded legs' underside is at `k·seat` for a body `k` times the default, so scaling `SIT.seat` alone keeps the seat on the same float height (`T.medHover`); scaling the float height too would lift a 1.76 m heroine by another 2 cm. Measured (hip bone, bob removed): 原身 52.3 cm, 修長 54.7, 嬌小 50.4, 豐盈 53.0 (without `seatK`: 59.0 / 47.0 / 54.2). The remaining spread is the pelvis-above-seat distance scaling with the body (2.4 cm for 修長), see the STEP 2 report. |
| D17 | §3.4 skin identity "within 1/255" | equal (0/255) on every opaque texel; texels with alpha < 255 differ (36 k channel values) | the engine's body texture went through `canvas.putImageData` → PNG (premultiplied canvas: the RGB of translucent texels is quantised/zeroed). The default look never repaints: it re-uploads the engine's own blob from `md.texFiles` (bit-exact). |
| D18 | §3.4 "any part set to `'orig'` is neither erased nor painted" | eyes are one part: they are erased and painted when `eyeShape` **or** `irisStyle` ≠ `'orig'` (the other falls back to almond / crystal). The UI moves an `'orig'` part to a painted style as soon as one of its colours / sliders is touched (eyes → 杏仁仙眸 + 琉璃澄澈, brows → 遠山柳葉, lips → 櫻桃微笑, 花鈿 → 朱砂一點). Skin tint on the head only when it is not the default. | the creator draws the iris clipped by the eye opening; an iris without its opening (or vice versa) cannot be drawn. |
| D19 | §3.4 DNA → atlas table | as the table, plus the shades it does not name: gauze light/mid = lighten(cGauze, .75 / .2), gauze hem = lighten(cRib, .3), blossoms = lighten(cRib, .35) with cHem centres, embroidery = lighten(cHem, .35) / mix(cRib, cLine, .5), belt light = lighten(cBelt, .3), belt dark stripe = darken(cBelt, .3), belt centre gold = lighten(cHem, .3), ribbon cRib → cMain, hem edge = lighten(cGauze, .7). `atlasDNA` is the same math in scalar form (no per-texel arrays: 512² in ≈ 90 ms instead of 150). | the engine atlas has 23 colours, the DNA 6. |
| D20 | §3.4 `lookParams({pal, swPal, edge, swIdle, hairTint, seatK})` | one more key, `silkG` (50's `XX_silk.G`, the hanfu rim tint), set to lighten(cRib, .15) for a non-default costume | otherwise the lilac-pink silk rim of the default look stays on every sect palette. |
| D21 | §3.6 boot at `charReady` | the texture jobs wait until `CH.glTex.length === md.textures.length`, and 53 repaints whenever `CH.glTex` is replaced | `chBuild` sets `CH.ok` (→ `charReady`) **before** `await chTextures()`; the first STEP 2 reload test painted into textures that `chTextures` then replaced (the heroine came back with the default look). Boot wall time on SwiftShader is therefore ≈ 6–18 s (texture decode), the CPU apply 265–305 ms; the mask is released by the 1.5 s hard reveal. |
| D22 | §3.6 skip-mask | the mask also turns `RIB.on` off (restored after) | the ribbons are separate draws, not in `CH.mats`. |
| D23 | §8 STEP 2 #5 `applyMs` | `stats().applyMs` = CPU time of the boot jobs (sum of the slices, GL upload calls included, async image decodes excluded); `wallMs`, `uploadMs`, `extractMs` (GLB image extraction) and `last` (per group) are reported separately | the decode waits are off the main thread. |
| D24 | §1 / R25 perf tool | besides `--eval-file`, `perf.mjs` now calls `XX.creator.debugAccept()` when 跳過序章 opens the creator; the eval file is evaluated as an expression (use an async IIFE; its value is awaited and logged) | since STEP 1 the tool stalled at the creator. |
| D25 | §2.3 tabs | additions: 妝容 one-click sets (素顏 / 清雅 / 嫵媚); colour rows = 8 ink swatches + `<input type=color>`; 隨機 / 復原 act on the current tab's DNA keys only (復原 = the hero's DNA at open when 沿用舊容 / 易容, otherwise `GAME_DNA`); editing a single costume colour keeps the chosen sect id | — |
| D26 | §3.5 blade palettes | `lingjian` ramps: 青蓮 A .08/.22/.16 B .32/.62/.48 C .82/.97/.88 G .45/1/.70; 寒淵 A .12/.22/.36 B .48/.70/.90 C .90/.97/1 G .55/.85/1; 赤凰 A .30/.06/.05 B .80/.25/.16 C 1/.80/.62 G 1/.45/.20; 玄陰 A .06/.04/.10 B .28/.18/.40 C .62/.52/.78 G .70/.36/1; 太虛玉 A .55/.58/.54 B .86/.90/.86 C 1/1/.98 G .92/1/.94 | the spec names the palettes only. |
| D27 | §8 STEP 2 #2 feet test | measured on the vertices weighted > .5 to `footBone`/`ToeBone`, advancing the clip with `chUpdate(1/60)` | `XX.debug.step` runs the simulation only; the character animation advances in the render frame (`chUpdate` is called from the draw). |
| D28 | §7 paint budgets | measured CPU per group (SwiftShader, GL upload included): head 48–88 ms (budget 25), atlas 88–130 (70), skinBody 83–100 (95), hair 25–33 (45), sculpt 3–5 (1); total boot 265–305 ms ≤ 350 | head paint = two `getImageData`/canvas passes over 512² + `texImage2D` from a canvas; inside the total budget, so not optimised further. |
| D29 | §7 perf gate "vs `.perf/route.json`" | compared against a fresh pre-STEP-2 build run in the same session (`base`, `base2`), because SwiftShader wall ms drift between sessions; 5 views at `med`. Default hero: draws ±0, tris ±0 (the only draw delta seen is the wildlife `drawRabbits` count, 4 vs 8, also between two base runs). swMs: cur2 vs base −10..−4 %, cur vs base +2..+8 %, base2 vs base −6..+3 % → inside the run-to-run noise. Full custom hero (`--eval-file`): draws ±0 apart from the same `drawRabbits` noise (hall 178 vs 182), tris ≤ +0.5 %, swMs vs base2 −2..+5 % | a ±2 % swMs gate is below SwiftShader's run-to-run noise. |

### STEP 3 (2026-12-16)
Built: hair styles in `src/xx/53-hero-look.js` (§7b `STY`: `extrasGeom` = port of `hairExtrasBuild`, `buildExtras` =
one `chBuild` rebuild + the checklist, `styleJob`, the tuck in `sculpt`), 髮型 chips + 髮絲飄動 in the 髮 tab and the
〔F〕對鏡梳妝 interactable at the 沈家小院 gate in `src/xx/82-creator.js`, the 3 lines in `src/xx/87-route-life.js`,
the 志向 seal on the 技能書 faction tab (`src/xx/80-hud.js`, `XX.hero.aspire()`), the `trial` listener in
`src/xx/52-hero.js`. Deviations:

| # | spec | as built | why |
|-|-|-|-|
| D30 | §8 STEP 3 "one `chBuild(md)` rebuild" for the chosen style | the one rebuild appends **all four** extras (雙髻 1504 tris, 馬尾 568, 短髮 396, 盤髻 1120; 2118 vertices, 24–28 ms on SwiftShader), each as its own material; only the current style is drawn (`m.skip` through 53's `partOff`, `/^HairExtra_/` ≠ current → skip). 長髮 draws none. A later style change is a `m.skip` flip plus the tuck sculpt, no rebuild (`styles().rebuilds` stays 1 per model load). | a second style change in the creator or at the mirror would otherwise cost another `chBuild` (and another `HAIRP` / `RIB` re-init). The hidden extras cost no draws. |
| D31 | §8 STEP 3 "sample the T-pose with `gcSample` and call `gcMats` with `BODY.suspend = 1`, `MED.w === 0`, re-sample the current clip afterwards" | `extrasGeom` writes the T-pose into scratch `T/R/S` arrays, swaps them into `g` for one `gcWorld`, computes its own skin matrices from `W[joint]·g.inv[k]` (flip `GCM.f`, `[13] += g.yOff`) and restores `g.T/R/S` + `gcWorld` at once. `gcMats` is never called, so `g.sh.w/wf`, 50's relax/sit state and the body scale are untouched; the `MED.w === 0` condition is dropped. The **title / menu only** rule is kept: a build requested in `play` (e.g. a save edited by a tool) is deferred (`STY.defer`) and runs at the next title / menu (`XX.on('state')`). Normal paths never defer: the creator and 易容 run in `menu`, the boot runs on the title. | no engine state to suspend and restore, so nothing can leak into the frame if a slice is interrupted. |
| D32 | §2.1 #4 the mirror | no mirror mesh: an interactable at the 沈家小院 gate (`site.door`, r 2.2, prio 0, no y) with the label 〔F〕對鏡梳妝. On F she steps 1.6 m inside the gate, facing into the yard, before 易容 opens | the stage camera sits in front of the heroine; facing the gate it ended inside the court wall (first test shot showed only the wall). 沈嬸 (prio > 0) stands 6 m away, so she does not take the prompt. |
| D33 | §8 STEP 3 #3 「mpRegen +3.6 active after」 | 52 listens to 87's `trial` event (`kind === 'root'`) and recalculates the mods at once | before, the root's mods became active only at the next unrelated `recalc`. |
| D34 | §5.7 志向 seal (optional) | built: a small cinnabar 「志」 seal after the faction name on the 技能書 tab of the chosen 志向's faction (`XX.hero.aspire()` → `{id, n, fac}`), tooltip 「志向：<manual>」. Legacy / no hero: no seal | — |
| D35 | §8 STEP 3 #3 「跳過序章 + 天定 → root revealed at start」 | 52's existing 4.2 s reveal banner (tier only, no 技能點) and `sheetTag` show the graded root from the start; `RS.root` stays `null` until the stele is used (skip mode never visits the 測靈碑) | 87's own state is not touched without a stele visit. |
| D36 | §8 STEP 3 #4 test of 雲裳's line | the fixture sets `XX.route.life.state.stage = 'done'` before `rt_ys` is used; the 藍鳳兒 test clears L1–L6 and teleports to L7 | 雲裳's 恭喜…入門 line only plays after the route; 藍鳳兒 waits at L7. Test set-up only. |
| D37 | §8 STEP 3 #2 legacy save on 低 "pixel-identical" | same method as D11: compared against a second run of the pre-change build (noise floor) and side by side | see D11. |
| D38 | §8 STEP 3 #6 created-character run / §8 common rules (regression flows) | test set-up only: `q01h.js` fills the creator through the real UI (修長 / 鵝蛋 / 馬尾 silver / 青雲 / 寒淵, 回春堂學徒, seeded fates) and `q03h.js` expects one more 止血金創散 in the woodshed check when the 出身 is 回春堂學徒 (its grant); the sx / f73 / sb / so / sdth flows get one adapter step after their boot step that wraps `XX.creator.open` with `debugAccept()` (spec R1 applied to every flow that clicks 自凡塵起 / 跳過序章) | the flows' own checks are unchanged; only the creator is skipped (legacy-equivalent hero) or, for `q03h`, the 出身 grant is counted. |
| D39 | §2.2 / §5.3 (STEP 1, recorded late) | `close('done')` also restores the 天光 preview (`restoreLight()`); the 跳過序章 root banner shows the tier only (no 「技能點 +1」, which only 87's stele grants) | fixes made by the STEP 1 verifier; listed here so §13 is complete. |

### STEP 4 (2026-12-17)
Built: poses and element combat affinity.
- **Sitting hands** in `src/xx/50-player.js`: a new step 5 inside `sitPose` (`sitHands`). It ports v21 「坐姿手部」
  (C:2295 `orientSitHand` + C:1480 `ikArm`) onto 50's helpers. Each side does two-bone arm IK, putting the palm centre
  (midpoint of wrist and knuckles) on a rest point over the knee, then locks the full model-space hand orientation,
  roll included. As a result the right hand no longer keeps the sword-grip twist and the fingers drape palm-down over
  the knee.
- **Relax idle:** v21's `RELAX` numbers (`uarm [.21,-.97,.05]`, `farm [.13,-.96,.21]`; was `[.20,-.97,.05]` / `[.15,-.94,.30]`),
  numbers only, as §4 says.
- **Affinity:** `+3` on the `dmg_<el>` keys in 52's mods source.

Screenshots in `.shots/cc/step4/`: meditation and idle (before / after), three body presets, the creator in the relax idle,
the creator's 自擇 preview with the affinity line, and `#dev`.

| # | spec | as built | why |
|-|-|-|-|
| D40 | §4 / §8 STEP 4 "palms on the knees", "IK hand-to-knee error ≤ 2 cm" | the palm target starts on the top of the knee (shin origin + `SIT.palm[1]` = .30 shin lengths up, about the skirt surface). It then slides up the thigh towards the hip, at most `SIT.slide` = .6 of the thigh, just until the wrist target is within `SIT.reach` = .97 of the arm length (closed form, per side, per frame). The error measured is palm centre vs. that rest point: ≤ 1.35 cm over the 4 presets and 3 slider extremes. The rest point sits 9–21 cm from the knee joint (before: 14–25 cm, palms floating in front of the belly / hips). Ground clamp: the target never goes below the feet (`P.y`, through `T.medHover − SIT.seat`) + 3.5 cm, not world y = 0 (creator bug 3). | Claris's arms (≈ 22 + 21 cm) cannot reach a lotus knee: the wrist reach ends at about hip height, so the shoulder-to-knee distance exceeds the arm length by 4–13 cm depending on the preset. A forward lean does not help (the deficit is sideways and downward). Sliding the rest point up the thigh is the smallest change that keeps the hands visibly on the legs and makes the IK exact. |
| D41 | §4 "adopt tuning numbers only" for the idle hands | numbers only (see Built). v21's `orientRelaxHand`, the breathing on UpperBody/head and the sword-forward variant are **not** ported. | In the game's idle the right hand holds the sword, and v21's hand orientation for that case needs its `swFwd` / `orientSwordHandR` (a 劍 tab state the game does not have). Before/after idle shots are visually equivalent, with the hands a little closer to the robe as in v21's 「雲夢靜立（垂手）」. |
| D42 | §8 STEP 4 "no per-frame allocation (heap flat over 600 frames)" | 50's pose helpers (`qOfMat`, `qFromTo`, `qNlerp`, `aimNode`, `sitPose`, the new IK) use `hyp3/hyp4` (`Math.sqrt`) instead of `Math.hypot`, `mInv` → `mInvTo` (scratch matrix), and `relaxApply`'s two temp arrays → `RELAX.ua/fa`. Measured (V8 `--expose-gc`, precise memory): the gc'd heap stays flat over 5 × 600 frames in meditation and idle, as it did before STEP 4. The `clHairSim` pose path dropped from ≈ 10 KB to ≈ 1.4 KB allocated per frame (of which ≈ 0.36 KB is the new hands). Cost: +0.03 ms per frame while meditating (SwiftShader). | `Math.hypot` boxes its result (≈ 48 B per call), and the pose code calls it ~200 times per frame. Same math; the results differ only in the last float bits. |
| D43 | §8 STEP 4 "`dmg_<root el>` +3 % for skills of the root element" | "Skills of the root element" = 87's `SK_EL` grouping, the same one the stele reads: metal → `dmg_metal`; wood → `dmg_wood` + `dmg_poison_yin`; water → `dmg_water` + `dmg_ice`; fire → `dmg_fire` + `dmg_lightning`; earth → `dmg_earth` + `dmg_holy_zen`. Each key gets +3. | A water root earned by casting ice skills would otherwise not boost those skills. |
| D43b | (same) | Active only once `route.trials.root` is set or `XX.townLife.joined()` (跳過序章). That holds for 自擇 too (since STEP 5 its stat mods also wait for the stele, D8). The root element is the stele's reading (`RS.root`, which for 天定 is the play-style element and for 自擇 the chosen one), or else the roll's main element (冰魄 → water, 紫雷 → fire). | The spec says "only after the stele (or at start for 跳過序章)". |
| D43c | (same) | Legacy saves and the empty `debugAccept` rpg get nothing. 52 adds `MOD_N` labels for the `dmg_*` keys, and the creator's 自擇 preview line 「測靈後：…」 gains 「水系功法傷害 +3%」. | |
| D44 | §11 public API | `XX.playerFx.poses` → `{SIT, RELAX}` (live tables, for tuning and tests). `SIT.ik = false` switches the STEP 4 hands off (kill switch; it falls back to the pre-STEP-4 aim). **Since STEP 5 the default is `false`** (D47). `SIT.tgt` / `SIT.slideF` hold the last rest points and slide fractions. `XX.hero.affMods(rpg, el)` and `XX.hero.rootEl(rpg, el)` are exported for tests. | needed for the 2 cm measurement; read-only by convention. |
| D45 | §8 common rules (legacy pixel identity) | STEP 4 changes 50's poses for **every** player, legacy saves included: the meditation hands and the relax arms. Old-save idle/meditation screenshots therefore differ from pre-STEP-4 references by design. Stats and mods of old saves are unchanged (no hero → no affinity). | §4 makes STEP 4 an edit inside 50's existing `sitPose` / `RELAX`, which all players share. |
| D46 | §4 "compare … on screenshots" (test set-up) | The pose shots use `XX.cam.stage` with a **negative** pitch (camera above). The test advances frames with `XX.debug.step(1); chUpdate(1/60)`, because `XX.debug.step` alone does not run the character update. | positive stage pitch puts the camera under the focus (ground-clamped into the skirt). |

### STEP 5 — review fixes and final integration (2026-12-17)
Two reviews of the integrated creator (A: art / UX, F1–F19; B: QA / perf, B-F1–B-F12) were fixed in `src/xx/50-player.js`,
`52-hero.js`, `53-hero-look.js`, `80-hud.js` and `82-creator.js`. `src/engine.html` is untouched.

**What changed (by finding):**
- **Touch portrait, A-F1 / F2 / F15.** The 390×844 bottom sheet now scrolls (`#xcRoot` overflow hidden, `#xcMain` min-height 0).
  The bar (隨機…返回) stays on screen; measured bar bottom 815 ≤ 844 px, and `#xcBody` scrolls (1270 / 173 px). While the
  creator is open, `#gcCredit` sits above the sheet (`z-index 32`, `bottom: calc(46dvh + 4px)`), so the credit is visible
  in portrait. The panel's own credit footer is visible as well. In touch layouts the 鏡頭 / 天光 segments are at least
  40×44 px and the chips at least 44 px wide. The swatch rows wrap in portrait; on desktop they stay on one line (22 px, nowrap,
  A-F12).
- **Portrait 全身 framing, A-F3.** The portrait 全身 now uses FOV 44°, 5.2 m, sy .44 and pitch −.28. The camera eye
  stays about 1.3 m up, because sy pushes the look point below the ground.
  - 50's `stageTick` starts its collision ray at the focus, not at the shifted look point. Before, the look point sat
    under the terrain, so the ray hit the ground at once and the camera ended in the grass or under the terrain.
  - On desktop the framing is unchanged: the shift only matters when the look point is underground.
- **Card portrait, A-F3 / A-F11.** The card uses one fixed card framing, `CARD_F`, whatever the current tab.
  - On tall screens the camera backs off until about 0.95 m fits across.
  - The crop centre is projected inside the grab callback, with the view matrix of the frame just read. The old code
    projected it at draw time, after the camera had eased back, so it pointed at the wrong place.
- **Stage lighting, A-F4.** A key light comes from the camera side (camera yaw + .55, elevation .8). The engine's
  `drawChar` is wrapped by bare re-assignment: for the heroine's draw it swaps `L.dir` and sets `SM.on = false`, then
  restores both. The scene keeps its own sun.
  - Why: at the spawn yaw the sun azimuth (−1.2 + (tod − 6)/12 · 2.6) is behind her at every 天光 preset.
- **Pose, A-F5.** While the creator is open, the idle clip is held at half its duration (`g.cur.t`, `g.prev = null`) and
  50's `RELAX.w` is 1.
  - Why: the free-running `Combat_Idle` raised the arm across the face even with `RELAX.w = 1`. Probe: 4 of 4 shots
    showed it before, 0 of 8 sampled clip times with the hold.
- **Face and hair extremes, A-F6 / F7.** DNA ranges were narrowed:

  | key | before | after |
  |-|-|-|
  | `fWidth` | ±.25 | ±.2 |
  | `fJaw` | ±.3 | ±.25 |
  | `fChin` | ±.25 | ±.2 |
  | `faceSize` | .85–1.18 | .92–1.12 |
  | `hairSize` | .8–1.25 | .96–1.25 |
  | `hairPosY/Z` | ±.08 | ±.03 |
  | `eyeSize` lower bound | .72 | .84 |
  | `irisSize` lower bound | .65 | .78 |

  The face-width band is weighted, `smooth(2.48, 2.80, y) · (1 − smooth(2.86, 2.98, y))`, and limited to |x| ≤ .22. The
  hair shell gets the matching shift (×1.05, |x| ≤ .24), and the hair scale follows `faceSize` when it is above 1.
  `fixDna` clamps old values into the new ranges.
- **Ribbon and dither, A-F8.** While the creator is open, the ribbon chains get gravity ×2.6 and flutter ×.28, and are
  re-seeded hanging (`init = false`). Everything is restored on close.
- **Hair styles, A-F9.**
  - 短髮 also tucks the front side locks (to y 2.47) and 盤髻 does the same (to y 2.55).
  - 盤髻 is larger (5 lobes) and has a gold pin, the new material `Hanfu_HairPin` (it is drawn only for 盤髻).
  - Picking a style turns the camera to a three-quarter rear view for 1.6 s.
- **全身 clutter, A-F10.** Grass and flowers within 3.6 m of the stage are cut short through the engine's cut map
  (`cutData` / `cutTex`), with a soft ring out to 5.8 m. The map is refreshed every 500 ms and the saved cells are
  restored exactly on close.
- **Card layout, A-F11.**
  - Desktop card is 1080×720; on phones (< 600 px wide) a vertical 680×1400 card that zooms on tap.
  - Added: 稱謂, the blade description, 六維, a 五行 pentagon (？ while the root is hidden), 入世所得, 命格加成 and 起始境界.
  - Text sizes: fate detail 15 px, credit 13 px in `#3c342a`.
  - Lines next to the pentagon wrap before it.
- **Smaller UX fixes:**
  - A-F13: a 髮梢 colour sets 漸層 to .45 if it was below .15.
  - A-F14: picking a blade or dragging 劍長 shows a 3 s rear-left view of the sheathed blade (`SW_F`); 劍長 is shown in %
    of the default.
  - A-F16: 雲夢藥谷 got its own green palette. 隨機 on 衣飾 avoids the current sect, jitters 1–2 colours and picks a
    different blade.
  - A-F17: new labels 師妹・小姑娘 and 英氣劍眸, plus female-leaning name and 道號 lists for 師妹.
  - A-F18: the 〔F〕對鏡梳妝 interactable is off until the player has a sect or main ≥ 1.
  - A-F19: `#gcCredit` has a text shadow.
- **Roots, B-F1 / F3 / F8.**
  - B-F1: a 天定 mutant roll (冰魄 / 紫雷) counts only if the stele reads its element (冰魄 → water, 紫雷 → fire), or
    before any reading. Otherwise the roll is permuted to the stele's element and graded normally. Label, banner, mods
    and affinity therefore always agree.
  - B-F3: ties are broken in favour of the stele's element.
  - B-F8: an earth 天 root is called 厚土靈根.
- **B-F2.** The meditation IK ships off (`SIT.ik = false`, D47).
- **B-F4.** `Enter` in the name / 道號 field blurs it.
- **B-F5 / B-F10.** 自擇 root mods wait for the stele, or for joining in 跳過序章 (D8 narrowed). The text now reads
  「測靈碑將依此顯示 / 測靈後：」, or 「入宗即顯 / 入宗即得：」 in skip mode.
- **B-F6.** An import uses up the 推演 budget (`rolls = rerollsMax`).
- **B-F11.** The 人物 sheet lists the active 命格・靈根 mods (`XX.hero.modsText()`).
- **B-F12.** A hero saved by a newer version (`v > 1`) loads as legacy but is never written back: `store()` skips it
  unless forced, and only a new game replaces it. 易容 is refused with 「此角色由較新版本建立，此版本無法易容」.

| # | spec | as built | why |
|-|-|-|-|
| D47 | §4 / STEP 4: the v21 sitting-hand IK | `XX.playerFx.poses.SIT.ik` defaults to **false**: meditation uses the pre-STEP-4 hands. The IK code and the kill switch remain. | Review B-F2: with the IK both hands vanish inside the wide sleeves from every angle. §4 allows the IK only "if it is visibly better", and it is not. |
| D48 | §2.2 the creator scene is "exactly what you play" | the creator stage adds a camera-side key light for the heroine only, a held idle frame with `RELAX.w = 1`, heavier / calmer ribbons and short grass in a 3.6–5.8 m disc. All are undone in `close()`. The scene's sun, fog and shadows are unchanged. | A-F4 / F5 / F8 / F10: the title vista's sun is behind her at every preset, the idle clip covers her face half the time, and the grass hides the hem. |
| D49 | §3.1 DNA ranges (ported from v21) | narrowed, see the table above; `fixDna` clamps old values and imports | A-F6 / F7: at the v21 extremes the skin pokes through the hair shell, or the hair shell sinks into the skull. |
| D50 | §2.2 stage camera, 50's normal camera collision | the stage camera's collision ray starts at the focus, not at the shifted look point | A-F3: in portrait the look point is below the ground. |
| D51 | §5.4 / §12 Q2 天定 mutant roots | a mutant counts only when the stele reads its element, or before any reading; ties go to the stele's element | B-F1 / B-F3: label, banner, mods and affinity disagreed for about 6 % of rolls. |
| D52 | §6 save: `fixHero` | a `hero` with `v > 1` is kept untouched in the save (never re-stored) until an explicit new game; 易容 is refused | B-F12: a downgrade would otherwise destroy the newer hero. |
| D53 | §8 STEP 2 #2 meditation seat ±2 cm (B-F9) | **accepted deviation, not fixed**: 修長 +2.45 cm, 嬌小 −1.9, 豐盈 +0.7 (hip bone vs 原身, see D16) | the rest is the pelvis-above-seat distance scaling with the body. Fixing it needs a per-preset seat table tuned on screenshots, which costs more than the 0.45 cm it gains. |
| D54 | §7 per-group paint budgets (B-F7) | **documented, not optimised**: on SwiftShader head 48–88 ms (budget 25), atlas 88–130 (70), skinBody 83–100 (95); the total boot 265–305 ms stays within 350 ms | the groups run in idle-time slices behind the boot mask (D15 / D21), so no frame shows the cost. The GPU-side budgets (draws, tris) are met. |

---

## 14. Final state and verification (2026-12-17)

**State.** Creator (5 tabs, card, import / export), 易容 (pause menu, 〔F〕對鏡梳妝), hair styles, poses (IK off), root /
fate / origin integration, the 人物 sheet line and the stele banner are all shipped. Default decisions (§12) are in force:
new characters use female forms (師妹・小姑娘) while legacy saves keep the male forms; 天定 keeps the stele's element and
rolls the grade only; 自擇 picks the element; there is no skirt toggle.
The Claris credit is visible in game, in the creator (both layouts), on the title screen (text shadow) and on the card.

**Verification** (headless Chromium + SwiftShader, `node tools/shot.mjs`; rigs in the scratchpad `ccb/fin/`):

| check | result |
|-|-|
| `node build.mjs` | BUILD OK; 14.67 MB, of which glb 12.25 MB |
| `node build.mjs --no-glb` + the 跳過序章 creator flow (`ng.js`) | 7 PASS, no errors |
| `node tools/shot.mjs` (title) | OK, loop alive, no errors |
| `#dev` | the pristine demo, credit visible, no `XX.hero` and no creator (modules ≥ 10 skipped). By construction (D12): STEP 5 changes only modules 50–82, which `#dev` skips, and `src/engine.html` is untouched. The screenshot matches the STEP 4 `#dev` shot apart from water / time animation. |
| fp.json full playthrough (prologue → town → 青冥林 → 天梯 → 選拔 → 入宗 → boss → reload) | 92 PASS / 0 FAIL. The first run was 91 / 1: 「resumes in 落霞楓谷」 failed because the player had drifted to (161, −184.7) during the boss fight, which is outside the maple zone (checked: `XX.zone` is null there, 'maple' at the other recorded spots). The re-run passed. |
| regression sx / sb / sdth / so | 69 / 47 / 12 / 11 PASS, 0 FAIL |
| regression f73 | 74 PASS, 1 FAIL 「left click = basic attack」. This is the same known timing failure as in the STEP 4 baseline (`ccb/v4/reg`). |
| old-save migrations (4 fixtures: pretown, townmid, climb, done) | 28 PASS, 4 FAIL 「name」. These are the same 4 as the STEP 4 baseline: the check expects a name, and legacy saves have none by design. |
| creator evidence, desktop 1280×720 | `.shots/cc/fix/d00–d18` (each tab, extremes, all 5 styles front + peek, sect palettes, 晨/午/暮/夜, back, card) |
| touch portrait 390×844 (`?pad=1`) | bar bottom 815 ≤ 844; `#xcBody` scrolls; credit visible above the sheet; 全身 / 面容 / sword peek / vertical card shots `t01–t06` |
| touch landscape 844×390 | bar bottom 330 ≤ 390, `l01–l02` |
| root logic in page | 天定 ice roll + stele metal → 金水地靈根; + stele water → 異・冰魄靈根; tie metal 70 / wood 70 + stele wood → 木金地靈根; earth 92 → 厚土靈根; Enter blurs the name field; import → rolls 3 / 3 |

**Perf** (`.perf/cc.json` vs `.perf/fig.json`, quality med, 1280×720, default hero): see the table below.
`.perf/cc_heavy.json` is the extreme custom hero (`ccb/qa/heavy.js`: 馬尾, 玄陰 palette, all paint groups) on 5 views.

| view | draws (fig → cc) | tris | updMs | rndMs | swMs | heapKB/frame |
|-|-|-|-|-|-|-|
| tianti | 189 (+0 %) | 1.60M (+0 %) | 0.28 (−41 %) | 1.69 (−38 %) | 974 (−37 %) | 1087 (+18 %) |
| tiantiMid | 193 (+4 %) | 1.83M (+1 %) | 0.22 (−52 %) | 1.69 (−46 %) | 1112 (−38 %) | 865 (+3 %) |
| stairsMid | 182 (+0 %) | 1.42M (+0 %) | 0.22 (−40 %) | 1.26 (−42 %) | 1064 (−42 %) | 666 (0 %) |
| gateTop | 250 (+0 %) | 2.13M (0 %) | 0.23 (−58 %) | 1.54 (−52 %) | 1096 (−38 %) | 537 (+319 %) |
| plaza | 209 (+0 %) | 1.76M (+0 %) | 0.18 (−56 %) | 1.37 (−49 %) | 1094 (−37 %) | 489 (+414 %) |
| town | 175 (+0 %) | 1.75M (0 %) | 0.22 (−61 %) | 1.42 (−48 %) | 1195 (−47 %) | 472 (+502 %) |
| townNight | 156 (+0 %) | 1.59M (+0 %) | 0.20 (−44 %) | 1.20 (−48 %) | 1189 (−40 %) | 449 (+584 %) |
| forest | 195 (+4 %) | 2.02M (−1 %) | 0.26 (−47 %) | 1.54 (−44 %) | 2061 (−35 %) | 135 (+29 %) |
| spawn | 158 (+0 %) | 1.26M (0 %) | 0.18 (−45 %) | 1.08 (−39 %) | 731 (−39 %) | 183 (+96 %) |
| hall | 182 (+2 %) | 1.29M (+0 %) | 0.22 (−45 %) | 1.38 (−39 %) | 817 (−39 %) | 58 (+6 %) |

- **Draws and tris are flat.** The +4 % draws on tiantiMid and forest are the wildlife / figure counts, which differ between
  runs (D29).
- **The ms columns are lower than `fig.json`.** That is session drift on SwiftShader: `fig.json` was taken on a busier
  machine. They are not a speed-up.
- **heapKB/frame is higher than `fig.json` on most views.** It is not caused by STEP 5: a same-session run of the STEP 4
  build (`ccb/v4/cur.html`) against this build on gateTop, town, townNight and spawn gives heapKB within ±3 %, draws −2..0 %
  and swMs within ±1 %. The metric is also noisy between runs of the same build: town measured 472 and later 786 KB/frame.
  The higher allocation rate dates from STEP 1–4. It is listed as a weak point and was not chased in this pass.
- **Heavy custom hero** (`.perf/cc_heavy.json` vs `cc.json`, 5 views):
  - draws −2..+3 %, tris ≤ +1 %, swMs −1..+1 %;
  - rndMs +5..+40 %, i.e. ≤ +0.4 ms on SwiftShader. This cost was not broken down further.
  - heavy.js `L.idle()` wall time: 9.5 s on SwiftShader with texture decodes, which is behind the boot mask in normal play.


**Remaining weak points.**
- The creator still shows hair / skin intersections at some angles with combined extreme sliders. The ranges were
  narrowed rather than adding a hull check.
- The procedural hair styles are simple shapes on top of the original shell.
- The held idle frame makes the creator pose static.
- The meditation hands use the old pose (IK off).
- The seat-height spread (D53) and the per-group paint budgets (D54) are unchanged.
- The card portrait resolution follows the screen; on a 390 px phone it is soft.
- Touch layouts were checked only in headless Chromium, not on devices.
- The per-frame JS allocation rate (perf `heapKB`) is higher than in `fig.json`, already since STEP 1–4; the source was not identified.
