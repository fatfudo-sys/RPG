# XX_API — 雲夢仙途 game-layer contract

Everything a module author needs: the `window.XX` namespace, the engine hooks, call order inside a frame, GL state
at each draw hook, the inter-module data contracts and the engine facts worth knowing. Written against the code in
`src/engine.html`, `src/xx/00-core-early.js`, `src/xx/10-core.js`. If this file and the code disagree, the code wins —
tell the foundation owner.

Line numbers in `docs/ENGINE_MAP.md` refer to the *pristine* demo. The hook pass added ~135 lines; find every hook
with `grep -n "\[XX\]" src/engine.html`.

---

## 1. Build, run, test

```
node build.mjs [outPath=dist/index.html] [--no-glb] [--quiet]
node tools/shot.mjs --out /abs/x.png [--wait 20000] [--w 960 --h 540] [--eval "js"] [--eval-file f.js]
                    [--keys "KeyQ,KeyW:1500,down:ShiftLeft"] [--after 4000] [--no-shot] [--url-hash "#dev"]
                    [--steps steps.json] [--file built.html] [--keep] [--hang 30] [--eval-timeout 300]
```

**build.mjs** (Node 22, no deps) = `src/engine.html` + every `src/xx/NN-*.js` (sorted by name) + `assets/claris.glb`.

- `NN < 10` → one classic `<script>` each, **before** the engine's main script (the engine does not exist yet).
- `NN >= 10` → one classic `<script>` each, **after** the main script.
- `assets/claris.glb` → `<script type="application/octet-stream" id="clarisGLB">` (base64), last.
- **File names**: every `*.js` in `src/xx` must be named `NN-name.js` (two digits). Anything else (`5-x.js`,
  `100-x.js`, `world.js`) **fails the build** instead of silently dropping out of the game.
- `</script` and `<!--` inside module JS are rewritten to `\x3c/script` / `\x3c!--` (they would break the HTML
  parser). That is the same character in string literals, regular expressions (also `/u`) and normal template
  literals. Two places where it is **not**: inside ``String.raw`…` `` the raw text gains a literal `\x3c` (the build
  warns — write `'<' + '/script'` there), and in code position outside any literal the build fails.
- A module with a **syntax error fails the build** (exit 1). The check runs on the text exactly as it is embedded
  (after the escaping above), and reports the source file's own line numbers. The engine's main script is checked too.
- **Stack traces**: each module script ends with `//# sourceURL=xx/NN-name.js` and the wrapper adds no line before
  your first line, so run-time errors read `xx/60-combat.js:LINE:COL` with **your file's line numbers**. Frames
  inside the engine read `<built html>:LINE`; the build prints the offset to `src/engine.html`, and `tools/shot.mjs`
  rewrites them to `src/engine.html:LINE` for you.

**How a module file is wrapped** (this is the rule to remember):

```js
try{ /* NN>=10 only: if(!window.XX||window.XX.game!==false) */ (function(){'use strict';…your file…
})() }catch(e){ console.error('[XX load] file',e); XX_loadErrors.push({file,error}); reportError(…) }
//# sourceURL=xx/NN-name.js
```

- A load-time throw in one module is reported (`console.error('[XX load] file', e)`, `window.XX_loadErrors`,
  the on-screen `#err` box) and does **not** stop the other modules.
- **Nothing you declare at top level is global.** Attach everything to `window.XX` (or a `window.XX_*` hook).
- Top-level `return` is legal (early exit). Strict mode: assigning an undeclared name throws.
- Engine globals are readable (`S`, `gl`, `hAt`, `progs`, `CH`, `HIT`, `TGT`, `parts`, `rings`, `time`, `VP` …).
  Engine *function declarations* are rebindable: `{const _f=attack; attack=function(){…_f()…}}`.
  Engine `const` objects cannot be reassigned, only mutated.
- Late modules run at **parse time, before the world is built** (the engine boot is async and is parked at its
  first `await`). `gl` and `program()` work; `progs`, the height field, rocks, trees and the spawn do not exist
  yet. Put world-dependent init in `XX.onReady(fn)`.
- `#dev` in the URL hash → `XX.game=false`: every engine hook is a no-op, modules `NN>=10` are **not executed**,
  and the page is the SKYLANDS demo (sandbox keys, Tab editor, dev panels, `scene(9)` spawn).
  Early modules still run in `#dev` (so they must only define data / hooks).

**tools/shot.mjs** builds to a unique `.shots/tmp-*.html` (parallel runs never collide; `--file` skips the build),
opens it headless (SwiftShader, ~1 fps), waits `--wait` ms and then until the loader is gone, runs the steps, and
prints console errors / page errors, `XX_loadErrors`, the `#err` text, `XX.errors`, and whether the loop is alive
(the frame counter must advance **after the last step**). **Exit code 1** on any of those, a dead loop or a hang.

- **Watchdog**: if the page's main thread stops answering for `--hang` seconds (default 30 — an endless loop in a
  tick / AI / scatter callback), or one eval runs longer than `--eval-timeout` seconds (default 300), the tool prints
  `[shot] page hung — …` plus everything collected so far and exits 1. It never blocks forever.

- `--eval` / `--eval-file`: body of an `async` function evaluated in the page; `return` a JSON-serialisable value
  to have it printed. Engine globals are in scope.
- `--steps file.json`: `[{"keys":"KeyQ","eval":"…","evalFile":"f.js","after":2000,"out":"/abs/a.png"}, …]` —
  several eval/screenshot steps in **one** launch (a launch costs ~25–30 s).
- The Claris model finishes loading ~25–40 s after page load under software rendering. Wait for it in an eval:
  `for(let i=0;i<160&&!(CH.ok&&CH.md&&CH.md.gc);i++)await new Promise(r=>setTimeout(r,500));`
- Logic tests must not depend on real time: `XX.debug.step(n, dt=1/60)` runs `n` fixed simulation steps
  (`combatTick` + `update`, including all `XX.tick` callbacks) without rendering. Animation-clip requests
  (`XX.playClip`) are consumed in the **render** path (`chUpdate`), so check them in a later step.
  `step` uses no wall clock: zone tracking, cast-lock timers, hit-stop and the move events all advance by the
  stepped `dt` (`XX.rawDt === dt`), `XX.debug.fps` is left alone, and it ignores pause.
- `XX.debug.key(code)` dispatches real `keydown`+`keyup` events through the engine listeners;
  `XX.debug.key(code, true)` only the key-down (the key stays held until you dispatch the key-up or call
  `XX.debug.key(code)` again).
- `--keys` sends real key events: `"KeyQ"` tap, `"KeyW:1500"` hold for 1500 ms (the renderer runs at ~1 fps —
  hold for seconds), `"down:KeyW"` / `"up:KeyW"` press and release across steps, `"wait:800"`. Movement distance
  under the software renderer is tiny (dt is clamped to 0.1 s per frame); for exact logic prefer `XX.debug.step`.

---

## 2. Frame order

```
loop(now)                                   dt = min(raw,.1) * (XX.paused ? 0 : XX.timeScale); time += dt
 ├ tickRock, waterfallFX, combatTick        (melee hit moment → XX.onPlayerHit)
 ├ update(dt)                               ← wrapped once by 10-core:
 │    XX.hitScale = HIT.stop>0 ? .06 : 1;  XX.dt = dt*XX.hitScale;  XX.time += XX.dt;  XX.rawDt, XX.frame
 │    'flyStart'/'flyEnd' edge check
 │    core tick (cast-lock timer, 'charReady', zone tracking)
 │    XX.tick[i](XX.dt, rawDt)              gameplay logic, AI, timers — BEFORE the engine moves the player
 │    engine update chain                   target lock tick → movement (XX_canMove, XX_speedMul, XX.colliders,
 │                                          XX.groundFns) → rabbits, orb, element aura → camera placed (S.cam.pos)
 │    'flyStart'/'flyEnd' edge check
 │    XX.lateTick[i](XX.dt, rawDt)          camera overrides, things that follow the final player position
 ├ edTick
 └ render(dt)                               ← wrapped once by 10-core
      (units 0–2 re-bound: height / mask / road)
      updateLight → XX_light(L)
      shadow map, fields
      opaque pass (MSAA):  terrain, trees, grass, weeds, aquatic, props, raft, character, rabbits, models, buildings
          → XX.draw[i](false)
        rocks, cap grass, footprints, particles(0), sky, waterfall, charge FX, sword trail
          → XX.drawFx[i](dt)                 (in the MSAA buffer — anything over water gets absorbed by it)
      resolve MSAA → SF.ct/SF.dt, blit to canvas
          → XX.resolved[i](w,h)
      reflection pass (if enabled): terrain, trees, props, rocks, models, buildings, raft, character
          → XX.draw[i](true)
      water, mist particles(1), gizmo
          → XX.drawFxLate[i](dt)             (on the canvas, after water — the place for blended VFX)
          → XX.post[i](w,h)  →  XX.overlay[i](w,h)
      (engine target reticle/card DOM)
      XX.drawUI[i](dt)                      DOM / HUD refresh
```

The engine has **one** try/catch per frame; an uncaught exception stops the loop forever. Every `XX.*` list
callback runs in its own try/catch: the error goes to `XX.errors` (+ console; the `#err` box on the first occurrence
of each label) and the callback is **disabled after 3 throws**. Engine-level hooks called directly (`window.XX_*`
including `XX_heightFn` and `XX_scatter`, `XX.onPlayerHit`, `XX.input`, each `XX.groundFns[i]`, each `XX.targets[i]`)
are guarded the same way: 3 strikes per hook / per registry entry, first error of each label in the `#err` box, one
transient exception does not disable anything. Code you run from DOM event handlers, timers or promises is *your*
responsibility — wrap it with `XX.safe(fn,label)`.

A list is **snapshotted** before it runs: a callback may register or unregister callbacks (itself included) while it
runs. Nothing is skipped; a callback removed earlier in the same run is not called; one added during the run starts
with the next run.

**Clocks and hit-stop.** `HIT.stop = seconds` freezes the game: while it is > 0 the engine's own `update` runs at
6 % speed, and core applies the same factor to everything it hands out — `XX.dt`, the `dt` passed to `XX.tick` /
`XX.lateTick`, `XX.time` and the cast-lock timer — so enemies, projectiles and timers freeze together with the
player without any code in the modules. `XX.hitScale` is that factor (`.06` or `1`). `rawDt` (second argument) is
wall-clock and is not scaled: use it for UI animation only. The engine global `time` (shader `uTime`, particles) is
**not** hit-stop scaled, so `time` and `XX.time` drift apart — never compare one with the other.

---

## 3. `window.XX` reference

### 3.1 Created by `00-core-early.js` (available to every module, including early ones)

| Member | Meaning |
|-|-|
| `XX.game` | `true` in game mode. `false` (`#dev`) = demo behaviour. `XX.setGame(bool)` toggles it and `body.xx-game`. |
| `XX.dev` | `true` when the hash contains `dev`. |
| `XX.version` | string. |
| `XX.tick, lateTick, draw, drawFx, resolved, drawFxLate, post, overlay, drawUI, ready` | callback arrays, see §2. `push(fn)`; name the function (or set `fn.label`) so errors are attributable. |
| `XX.errors` | `[{label,error,frame,n}]`. `XX.logErr(label, e)` records one (console + first time `#err`). |
| `XX.loadErrors` | same array as `window.XX_loadErrors` (`[{file,error}]`). |
| `XX.safe(fn,label)` | returns a wrapper that never throws (returns `undefined`, disabled after 3 throws). |
| `XX.on(evt,fn)` → off fn, `XX.once`, `XX.off(evt,fn)`, `XX.emit(evt,a,b,c)` | event bus; listeners are individually guarded. |
| `XX.clamp, lerp, smooth(a,b,x), damp(a,b,k,dt), angDiff(a,b), dist2(ax,az,bx,bz)` | math. |
| `XX.rand()`, `rand(max)`, `rand(a,b)`, `randInt(a,b)` (inclusive), `pick(arr)` | `Math.random` helpers. |
| `XX.rng(seed)` | seeded generator `r()` ∈ [0,1) with `r.range(a,b)`, `r.int(a,b)`, `r.pick(arr)`. `XX.hash2(x,z)` ∈ [0,1). |
| `XX.world` | `{spawn:{x,z,yaw[,y,pitch,dist]}, sites:[], zones:[], waterfalls:[]}` — owned by the world module; core fills missing fields with the stub `{spawn:{x:-70,z:10,yaw:0}, sites:[], zones:[], waterfalls:[]}`. |
| `XX.worldData` | `{MESAS:[…], SITES:[…], WF:{…}}` replacing the demo terrain set pieces — **must be set by an early module** (read while the engine script is parsed). See §4.1. |
| `XX.flags` | `doubleJump:true, flight:true, noRiver:false, noSea:false, noWaterfall:false, noRaft:false, demoTargets:false` (§4). |
| `XX.colliders`, `XX.groundFns`, `XX.targets` | engine-wired registries (§4.6, §4.7). |
| `XX.lockRange` (18 m), `XX.lockApproach` (5 m) | target-lock tuning (§4.7). |
| `XX.timeScale` | module-owned slow motion: multiplies the frame dt (clamp 0..4). **Never changed by `setState`** — a slow-motion value survives pause/resume; reset it yourself. |
| `XX.paused` | `true` while `XX.state==='paused'` (set by `setState`; the engine dt is 0). Read-only for modules. |
| `XX.hitScale` | `.06` while the engine hit-stop runs, else `1` (already applied to `XX.dt`; §2). |
| `XX.keyMap` | action → code or codes (§4.5). |

### 3.2 Created by `10-core.js`

**Time / state**

| Member | Meaning |
|-|-|
| `XX.time` | game seconds = Σ `XX.dt`: scaled by `timeScale` **and hit-stop**, stops while paused. This is the clock for cooldowns, buffs, AI. The engine global `time` has no hit-stop scaling (§2) — a different clock. |
| `XX.dt`, `XX.rawDt` | game dt of this frame (what `XX.tick` receives) / wall-clock dt. `XX.frame` = update counter (rendered frames + `XX.debug.step` steps). |
| `XX.state` | `'title' \| 'play' \| 'paused' \| 'dead' \| 'menu'`. Core starts in `'play'`; the hud module switches to `'title'` when it loads. |
| `XX.setState(s)` | changes state, sets `XX.paused` (`true` only for `'paused'`; `timeScale` is untouched), emits `'state'(s, prev)`. Player input is frozen in every state except `'play'`: movement, jump, dodge, flight control (also the Space tap that leaves flight and hold-to-fly), and attacks from **any** source (key, left tap, touch button). |
| `XX.isReady`, `XX.onReady(fn,label)` | run once the world exists (immediately if already booted). |
| `XX.reg(listName, fn, label)` → unregister fn | labelled `XX[listName].push`. Calling the unregister function from inside a callback is safe (§2). |

**Movement**

| Member | Meaning |
|-|-|
| `XX.move.speedMul` | base speed multiplier (agility). |
| `XX.move.mods` | named multipliers: `XX.move.mods.swift=1.3`; `delete` to remove. Final = `speedMul × Π mods` (clamped 0..10), applied to walk/run/swim/fly speed. |
| `XX.lockMove(key, on=true)` | named movement lock (`on===false` releases). |
| `XX.castLock(sec)` | timed lock (max of current and `sec`). |
| `XX.canMove()` | `state==='play' && !XX.player.dead && no locks`. While false the engine zeroes move input, jump and dodge, ignores the Space tap / hold that would start or end flight, and velocity decays. In flight the player **hovers** (target vertical speed 0 — no rise, no descend, no sink) and stays in flight. |
| `XX.isDodging()` | `S.player.dodge > 0` — the dodge i-frame window (0.34 s). Combat must ignore damage while true. |
| `XX.teleport(x,z[,yaw[,y]])` | place on the ground, reset motion (ends flight → `'flyEnd'`) and the target lock. Without `y`: the terrain, or a surface within one step (0.5 m) above it — a spawn under a roof, gate or upper terrace stays **under** it. With `y`: the highest standable surface not more than one step above `y` (use it for upper floors, bridges, roofs). `XX.respawn()` = `XX.world.spawn` (`spawn.y` optional, same meaning) + `'respawn'`. |
| `XX.groundY(x,z[,fromY])` | highest standable surface (terrain, props, rocks, `groundFns`) not more than `MOVE.step` above `fromY`. Without `fromY`: the highest surface of all (roof tops included). |
| `XX.collide(o, r=.32)` | push any `{x,y,z[,vx,vz]}` out of `XX.colliders` (enemies may use it). Returns `true` on contact. |

**Input** (§4.5): `XX.bind(codeOrAction, fn(e,code), {states})`, `XX.bindUp`, `XX.keys` (Set of held codes),
`XX.input(code,down,e)` (called by the engine), `XX.press(codeOrAction)` (for touch buttons), `XX.actionsOf(code)`,
`XX.onAttack`, `XX.doAttack(e)` → bool, `XX.lockNext()`, `XX.lockOff()`, `XX.target()`, `XX.isHardLock()`, `XX.autoPause`.

**Save** — one localStorage key `yunmeng.save.v1`, fully guarded: `XX.save.get(k, def)`, `XX.save.set(k, v)`
(debounced write 400 ms, also on `pagehide`), `XX.save.flush()` → bool, `XX.save.clear()`, `XX.save.data`,
`XX.save.ok`. Values must be JSON-serialisable. Suggested keys: `player`, `settings`. A stored value that is not a
plain JSON object (corrupt text, a number, a string, an array) is treated as **no save** (`data = {}`), never a throw.

**Helpers**

| Member | Meaning |
|-|-|
| `XX.project(x,y,z[,out])` | world → screen: `{x,y}` CSS px (viewport coords, ready for `position:fixed`), `w` clip depth (≈ distance along the view), `on` (in front and inside the frame). Uses the engine `VP` of the last render. |
| `XX.pointerAim(e)` | mouse event → `[x,y,z]` on terrain/water (`.ground===true`) or a point 60 m along the ray; no event = screen centre. |
| `XX.playClip(name, rate=1, opts)` | character clip request (§4.8). `XX.stopClip()`, `XX.hasClips()`. |
| `XX.grabScreen()` | inside an `XX.post` callback: copies the finished canvas into an RGBA8 texture, returns it bound on `TEXTURE7` (active unit back to 0). **In HDR mode (`SF.hdr`) the canvas is still empty when `XX.post` starts** (the scene is in `SF.frame`/`SF.color`, RGBA16F); the atmo module reads `SF.color` instead and writes the graded LDR frame itself. Do not use `grabScreen` there. |
| `XX.makeTex(w,h,ifmt,fmt,type,data[,filter=gl.LINEAR])` | creates a clamped 2D texture **through unit 7** (left bound there, active unit back to 0). Use this, not the engine's bare `makeTex` (§5.4 texture rule). |
| `XX.bindTex(tex[,unit=7])` | binds a 2D texture on a unit and returns to unit 0. |
| `XX.mat` | `ident()`, `trs(x,y,z,yaw=0,sx=1,sy=sx,sz=sx[,out])` → model matrix (column-major `Float32Array(16)`: scale, rotate about Y, translate; local +Z → forward, local +X → **left**), `mul(a,b)` (= `M4.mul`, `b` applied first), `fwd(yaw)` → `[x,z]`, `right(yaw)` → `[x,z]`. |
| `XX.sphereVisible(x,y,z,r)`, `XX.boxVisible(x0,y0,z0,x1,y1,z1)` | frustum test against the pass being drawn (main or reflection). `false` = certainly outside — skip the draw. |
| `XX.setQuality('low'\|'med'\|'high'\|'ultra')` | engine quality preset. |
| `XX.zone`, `XX.zoneAt(x,z)` | current entry of `XX.world.zones` (checked every 0.4 s of simulation time — works under `XX.debug.step`, stops while paused; emits `'enterZone'(zone, prev)`). Zone shape: `{id,name,lv,x,z,r}` or `{…,x0,z0,x1,z1}`, optional `prio` (default: smaller circle wins). |
| `XX.debug` | `.fps` (rendered frames only), `.frame`, `.pos`, `.tp(x,z,yaw)`, `.setTod(hours)`, `.cam(yaw,pitch,dist)`, `.errors()`, `.key(code[,holdDown])`, `.step(n,dt)`. |

### 3.3 Inter-module contracts (stubs in core; **owners extend these objects, never replace them**)

```js
XX.player = { hp, hpMax, mp, mpMax, lv, exp,
  stats:{vitality,strength,spirit,agility,perception,comprehension}, statPts, skillPts, stones,
  equipped:{melee,ranged,passive,buff},          // skill ids or null
  learned:{}, buffs:[], statuses:[], invuln:0, dead:false }   // plain data; combat owns the logic
// position / motion is NOT here: it is the engine's S.player (§5.1)

XX.enemies = []   // each {id,type,name,lv,x,y,z,yaw,r,h,hp,hpMax,alive,elite,boss,statuses:[],…}  (enemies owns)
                 // optional `chip` (target-frame chip text, e.g. rivals 「競者」); `rival`, `noKill` + `onYield` (route rivals)
                  // an enemy object is a valid lock-on candidate as is (§4.7)

XX.combat = { cast(slot)            // 'melee'|'ranged'|'buff' → bool
            , basicAttack()         // → bool
            , damageEnemy(e, amount, opts)   // → damage dealt
            , damagePlayer(amount, opts)     // → damage dealt (must honour XX.isDodging() and player.invuln)
            , healPlayer(amount), gainExp(n), expToNext(lv), recalc() }   // stubs warn once and return 0/false

XX.fx = {}        // VFX helpers (combat owns)
XX.ui = { toast(msg)                               // default: engine toast
        , floatText(x,y,z,text,color,size)         // stub (hud owns)
        , banner(title, sub) }                     // default: engine toast
XX.DB = null      // data tables (20-data.js)
```

Use `Object.assign(XX.combat, {...})` / property writes so that references taken by other modules stay valid.
A module must tolerate a missing peer (stubs return neutral values and `console.warn` once).

### 3.4 Events (`XX.on(name, fn)`)

| Event | Args | Emitted by |
|-|-|-|
| `ready` | – | core, right before the first frame |
| `charReady` | `CH.md` | core, when the Claris model has finished loading (async, after `ready`) |
| `spawn` / `respawn` | spawn object / – | core |
| `state` | `new, prev` | core `setState` |
| `escape` | event | core (Esc pressed, any state) |
| `keydown` / `keyup` | `code, event` | core `XX.input` |
| `interact` | `target\|null, event` | core (F) |
| `jump`, `doubleJump`, `dodge`, `land` | `land`: impact speed (0 when landing from flight) | engine movement via core |
| `flyStart`, `flyEnd` | – | core, from the `S.player.fly` edge: **always paired**, whatever starts or ends the flight (third Space / hold, tap, landing — after `land` —, deep water, `XX.teleport`, a module writing `S.player.fly`). Emitted at the next update at the latest. |
| `enterZone` | `zone\|null, prev` | core |
| `levelup`, `realm`, `enemyKilled`, `playerHit`, `playerDead`, `skillCast`, `equipChanged`, `statsChanged` | by convention: `levelup(lv)`, `realm(index,name)`, `enemyKilled(enemy)`, `playerHit(amount,opts)`, `playerDead()`, `skillCast(skill,slot)`, `equipChanged(slot,id)`, `statsChanged()` | combat / enemies (owners emit; anyone may listen) |
| `realmLevel`, `breakthrough`, `breakAttempt`, `cultivate`, `xinfa`, `yiGained`, `immune` | `realmLevel(track,realmIdx,lv)`, `breakthrough(id,ok,info)`, `breakAttempt(id,ok,{chance,roll,info})` (STEP 2, fired when an attempt is committed, before its 4 s sequence), `cultivate(kind,value)`, `xinfa(id)`, `yiGained(type)`, `immune(enemy)` (a 凡人 hit a 妖 for 0); `levelup(lv)` now fires when the hidden power floor(P) changes (no UI) | realm (62-realm.js; STEP 5 adds `immortal(1)` after a T4 success, docs/modules/realms.md §10) |

---

## 4. Engine hooks

All are no-ops unless `XX.game===true`. Engine helpers: `XXG()` (game mode?), `XXF(k)` (flag), `XXWD()`
(`XX.worldData` or `{}`), `xxCall(name,a,b,c)` (guarded `window[name]`), `xxM(name,a,b,c)` (guarded `XX[name]`).

### 4.1 Terrain (hooks 1–2) — early modules only

- `window.XX_heightFn = (x, z, base) => y` replaces `heightFn`. `base(x,z)` is the demo's analytic terrain
  (`heightFn0`). Called 262 144 times while baking the 512×512 height field (`N=512, CELL=2`, world ±512 m), so keep
  it cheap; engine helpers `fbm(x,y,octaves)`, `perlin`, `sstep`, `lerp`, `clamp` are usable inside it (they exist
  by the time it is called). **Must be defined in a file `NN<10`.** Guarded: a throw is logged (3 strikes, then the
  hook is ignored) and a non-finite result (`NaN`, `±Infinity`, not a number) is logged once; in both cases that
  sample falls back to `base(x,z)`, so the world still builds — but check the `#err` box, the terrain is then not
  what you meant.
- `XX.worldData = {MESAS, SITES, WF}` (early): `MESAS:[]` removes the two mesas (shape `{x,z,rx,rz,rot,h:[h1,h2],seed}`),
  `SITES:[]` removes the pond basins, `WF:{x,z,top,lipX,v0,width}` moves the waterfall (`z` given ⇒ not snapped to
  the river). Empty arrays are safe.
  `SITES` entries are **raw specs**; the engine derives the rest (`n`, `t`, `half`). A site is an elliptical basin
  carved into the terrain down to `-D` (below the water plane y=0 ⇒ a still pond with aquatic plants):
  - absolute: `{kind:'A'|'B', x, z, rot, along, across, D, seed}` — centre `x,z`, `rot` = angle (rad) of the long
    axis measured from +X, `along` / `across` = half-axes in metres (defaults 12 / 8), `D` = depth (default 0.8),
    `seed` = shore-noise seed. `kind` picks the bank profile: `'A'` low rim (+0.15 m), `'B'` higher rim (+0.3 m).
  - river-relative (no `z`): `{kind, x, side:±1, dr, along, across, D, seed}` — `dr` metres beside the river axis at
    `x` (how the demo's two ponds are placed).
- Flags: `noRiver`/`noSea` zero the JS current (`flowAt`); `noWaterfall` hides waterfall mesh, mist and foam ring;
  `noRaft` removes the raft: not drawn, not simulated, no foam/wake source (it is a lock target only with
  `flags.demoTargets`). The **GLSL** river/coast/sand terms (`riverZ` in COMMON, coast at x>104, sand below
  y 2.8 …) are *not* gated — that is the world owner's edit.
- `window.XX_scatter = ctx => bool` is called once in `buildWorld` after the height and road fields exist
  (`hAt` works). `ctx = {rocks, trees, rnd, nearRoad(x,z,margin), opt}`; push your own entries and/or change
  `ctx.opt = {rocks:85, trees:140, hero:true, cx:-70, cz:10, rockClear:9, treeClear:22, rockOk:null, treeOk:null}`
  (`rockOk(x,z,h,r)` / `treeOk(x,z,h)` filters, `cx,cz` = spawn clearing centre, `hero` = the big tree near it).
  Return `true` to skip the default scatter entirely. Guarded: if it throws, the error is reported, everything it
  pushed and every `ctx.opt` change is rolled back, and the default scatter runs.
  Rock: `{x,z,y,r,sy,seed,rot}` (`y≈h-r*.25`, `sy≈r*.55…9`; breakable when `r<1.8`).
  Tree: `{x,z,y,s,seed,rot,type}` (`type` 0 broadleaf, 1, 2 conifer; `s` scale ≈ .75–1.3).

### 4.2 Spawn / ready (hook 3)

Boot: `buildWorld → edInit → buildAquatic → initGL → setQuality → resetRaft(55) → XX_spawn() → chInitUI, Claris
load (async) → UI init → XX_ready() → hide #loading → loop`. Core implements both: `XX_spawn` teleports to
`XX.world.spawn` (`XX.teleport(x,z,yaw,y)` — `spawn.y` optional, see §3.2; camera pitch −0.2, dist 6.5 unless
`spawn.pitch/dist`), `XX_ready` runs `XX.ready`.

### 4.3 Draw hooks (hooks 4–5) and GL state

Before any hook the engine has `VP`, `invVP`, `S.cam.pos`, `L` (light) ready.

**State contract.** The engine function `xxGLReset()` puts the pass state back **before the list, after every
single callback, and after the list** — so each callback, whichever module registered before it, starts from exactly
the state in the table: framebuffer + viewport of the pass, VAO `null`, **texture units 0/1/2 re-bound to the terrain
height / mask / road textures**, active texture 0, `BLEND` off, blend equation `FUNC_ADD`, `DEPTH_TEST` and
`depthMask` as listed for the pass, `depthFunc(LEQUAL)`, `CULL_FACE` off, `SCISSOR_TEST` off, colour mask all.
A callback may leave any of those dirty. Anything else you change — `frontFace`, `blendFunc` (set it every time you
enable blending; nothing resets it), stencil, pixel-store, polygon offset, textures bound on units 3–6 / 8–15 — you
**must restore yourself**. Units 3–6 and 8–15 belong to the engine (§5.4): never bind there.

| List | When / target | State on entry | Notes |
|-|-|-|-|
| `XX.draw(refl)` | `refl=false`: main opaque pass into the 4× MSAA buffer `SF.ms` (after buildings, before rocks/particles/sky). `refl=true`: water reflection pass into `RFL.fb` (half res or less; only when reflections are on and the camera is above water). | depth test on, depth write on, blend off, cull off. In the reflection pass: `VP` mirrored about y=0, `S.cam.pos` mirrored, `CLIPY=0`, `frontFace(CW)`. | Opaque geometry only. Use `setCommon(p)`; in the fragment shader `if(worldPos.y<uClipY)discard;` so reflections do not show underwater parts. Skip expensive things when `refl`. Cull with `XX.sphereVisible`. |
| `XX.drawFx(dt)` | still in `SF.ms`, after sky, waterfall, charge FX and sword trail. | depth test on, depth write on, blend off. The depth buffer holds the opaque scene (the sky does not write depth). | Real (MSAA) depth test. **Drawn before the water**: the water pass uses this image as its refraction source, so whatever you draw here in front of or above a water surface is treated as lying *under* the water — absorbed and tinted (an additive glow over a 2.5 m deep river loses ~98 %). Use it for effects that stay over land, or that must be refracted / reflected-in-refraction (things really under water). Everything else → `drawFxLate`. Blending: `gl.enable(gl.BLEND); gl.blendFunc(…); gl.depthMask(false)` yourself. |
| `XX.resolved(w,h)` | canvas bound (HDR: `SF.frame` bound); the scene is resolved into `SF.ct` (RGBA8, or RGBA16F while `SF.hdr`) and `SF.dt` (DEPTH24 texture) and copied to the canvas. Water, mist and reflection not drawn yet. | depth test on, depth write on, blend off (canvas: see below) | Screen-space effects that should sit *under* the water. Bind `SF.ct`/`SF.dt` on unit 7 (the engine binds them on 8/9 right after this hook). |
| `XX.drawFxLate(dt)` | canvas bound (HDR: `SF.frame` bound, RGBA16F), after water and mist particles, before post. | **depth test off, depth write off**, blend off. `SF.ct`/`SF.dt` bound on units 8/9. | **The place for additive / alpha VFX** (skill effects, auras, projectiles, petals of light): correct over land *and* water. The canvas has no scene depth, so reject occluded fragments yourself against `uSceneD` — one line, see below. Limits: no MSAA on your edges (irrelevant for soft sprites), and the water surface is not in `SF.dt`, so an effect placed *under* the water surface shows through the water unabsorbed (put those in `drawFx`). |
| `XX.post(w,h)` | canvas bound (HDR: the finished frame is in `SF.frame`/`SF.color`; set `SF.presented=true` once a post callback has drawn the final frame to the canvas, otherwise the engine blits `SF.frame` and sets `SF.failedHDR`), frame complete (water, mist particles, late FX drawn). | depth test on, depth write on, blend off (canvas: see below) | Fullscreen passes: `const t=XX.grabScreen()` (unit 7), then draw with `fsVAO` (one big triangle, attribute 0 = clip xy): `gl.bindVertexArray(fsVAO); gl.drawArrays(gl.TRIANGLES,0,3)`. `SF.ct`/`SF.dt` are still bound on units 8/9 (**opaque scene only — no water**; the samplers `uSceneC`/`uSceneD` are auto-assigned by `program()`). Disable `DEPTH_TEST` for fullscreen quads. |
| `XX.overlay(w,h)` | after post, canvas bound. | same as post | GL overlays that must not be graded (markers, world-space bars). |
| `XX.drawUI(dt)` | after `render` returns. | – | DOM/HUD updates; `XX.project` is valid here. |

`w,h` = `canvas.width/height` (device pixels × quality scale — not CSS pixels).

**Occlusion on the canvas** (`drawFxLate`, `overlay`, world-space geometry in `post`). The canvas's own depth buffer
is **empty** (only colour is copied to it), so "depth test on" there gives no occlusion by the scene. `SF.dt` has
the same size and projection as the canvas, so the test is one line in your fragment shader:

```glsl
uniform highp sampler2D uSceneD;                 // unit 9, assigned by program()
…
if (gl_FragCoord.z > texelFetch(uSceneD, ivec2(gl_FragCoord.xy), 0).r) discard;   // behind opaque geometry
```

(For a soft edge instead of a hard cut, linearise both depths as the engine's mist does:
`lin(d) = 2.*n*f/(f+n-(d*2.-1.)*(f-n))` with `n=.08, f=5000.`, then `alpha *= clamp((lin(scene)-lin(frag))/.6, 0., 1.)`.)

**Canvas alpha.** The WebGL context is `alpha:true, premultipliedAlpha:true`, and in `resolved`, `drawFxLate`, `post`
and `overlay` you draw straight onto the canvas. If you write alpha < 1 there (plain `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`
blending does, so does copying a texture's alpha), the page background shines through the canvas. Keep canvas alpha
at 1: blend with `gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)` (additive:
`gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE)`), or `gl.colorMask(true,true,true,false)` while you draw
(the mask is reset for you), and output `alpha = 1` from opaque fullscreen passes.

### 4.4 Light and fog (hooks 6–7)

`window.XX_light = L => {…}` runs at the end of `updateLight()` every frame. `L` fields (all linear RGB arrays
unless noted): `sun` (direct light colour, moon at night), `dir` (unit vector **towards** the light), `sunDir`,
`moonDir`, `amb`, `hor` (horizon/fog colour), `horSun` (horizon towards the sun), `zen`, `disk` (sun disk),
`night` (0..1), `morn` (0..1), `fogK` (fog density multiplier, reset to 1 before the hook). Mutate them to grade
the frame — every program gets them through `setCommon` (`uSunC,uL,uAmb,uHor,uHorSun,uZen,uFogD…`).
Only one function can be the hook: chain if another module set it (`const prev=window.XX_light`).
Knobs without a hook: `S.tod` (hours; use `XX.debug.setTod`/`setSlider('tod',h)` so the dev slider stays in sync),
`S.cloud` (0..1), `S.aer` (haze, `uFogD=.0021*S.aer*L.fogK`), `S.wind.s/.d`, `S.todFlow`, `S.todSp`.
Sky and fog *shaders* (`skyFS`, `fog()` in COMMON) are the atmosphere owner's to edit.

### 4.5 Input (hook 9)

In game mode the engine keeps only: WASD/arrows (move), Shift (run / fly boost), Space (jump logic, §4.9),
the descend key (`XX.keyMap.descend`, default **X**; flight only), the dodge key, mouse drag (orbit), wheel (zoom).
**Every** key-down/up also goes to `XX.input(code, down, event)`. Not handled by the engine any more: H, R, Y, Q, N, B, V, G, F, J, 1–4, U, L, I, K,
E, T, Z, X (demo: clear crates — now the descend key), Tab (editor), Ctrl+Z/Y/S/O/D (editor), middle click,
right-click orb.
Pseudo codes: `'Mouse1'` (middle button down), `'Mouse2'` (short right click: <8 px, <350 ms) — down only.
Left tap on the canvas (<6 px, <260 ms), the touch 攻 button and the `attack` key all go through `XX.doAttack(e)`:
**only in state `'play'` and while `XX.player.dead` is false**, it calls `XX.onAttack(e)` if that is a function, else
(when `XX.canMove()`) the engine `attack()`. `XX.onAttack` is therefore never called on the title screen, in a menu,
while paused or dead. It *is* called during a cast lock (`XX.canMove()===false` in state `'play'`) — buffering or
ignoring such presses is combat's decision.

Rules of the key path:

- **Text fields**: keys typed in an `<input>` (except sliders), `<textarea>`, `<select>` or `contenteditable`
  element never reach the game — neither key-down nor key-up.
- **Key-up is symmetric**: a key-up (and `XX.bindUp`, `'keyup'`, the Space-tap test) is delivered only if the
  matching key-down was delivered to the game. When the window loses focus every held key is released: `XX.input(code,
  false, null)` fires for each (the event argument is `null` — handlers must tolerate that), then `XX.keys` is empty.
- **Ctrl**: `Ctrl+<game key>` (any code in `XX.keyMap`, WASD, arrows, Space, digits, and S/D/O/Z/Y) has its browser
  default prevented (no find-bar, reload, bookmark dialog …) and still fires the game action. `Ctrl+W`, `Ctrl+T` and
  `Ctrl+N` **cannot** be blocked by any page — which is why Ctrl is not a game key (the demo's Ctrl-descend + W would
  close the tab) and why you should never bind an action to a Ctrl combination.
- **Cmd / Win** (`metaKey`) combinations are ignored by the game entirely and left to the OS / browser.

`XX.keyMap` defaults:

| Action | Codes | Default handler in core |
|-|-|-|
| `jump` | `Space` | engine (fixed) |
| `dodge` | `KeyC` | engine (remappable: the engine reads `XX.keyMap.dodge`, string or array) |
| `descend` | `KeyX` | engine: descend in sword flight (string or array; the touch ▼ button does the same) |
| `attack` | `KeyJ` (+ left tap, touch 攻) | `XX.doAttack` → `XX.onAttack` or engine `attack()` |
| `melee` | `KeyQ` | – (combat binds) |
| `ranged` | `KeyE`, `Mouse2` | – |
| `buff` | `KeyR` | – |
| `skillBook` | `KeyK` | – (hud) |
| `sheet` | `KeyB` | – (hud) |
| `lock` | `Tab`, `Mouse1` | Tab: lock nearest / cycle; middle click: lock, or release when hard-locked |
| `pause` | `Escape` | emits `'escape'`; toggles `play ⇄ paused` while `XX.autoPause` (hud sets it `false` to own Esc) |
| `interact` | `KeyF` | emits `'interact'(XX.target(), e)` |
| `map` | `KeyM` | – |

```js
const off = XX.bind('melee', (e, code) => XX.combat.cast('melee'));      // fires only in state 'play'
XX.bind('skillBook', toggleBook, {states:['play','menu']});
XX.bind('Escape', closeTop, {states:'any'});
XX.bindUp('KeyQ', release);                                               // key-up
```

Handlers are guarded. A handler bound to an action follows `XX.keyMap` changes. Every `XX.keyMap` value may be a
code or an array of codes (also `dodge` and `descend`, which the engine reads directly). `XX.press(action)` works for
every action including `'dodge'` and `'jump'`. Touch: the engine pad keeps 攻/跳/閃/▼/鎖/＋/－; 風/斬/馬/五/互/解/法 are
hidden in game mode — add skill buttons that call `XX.press('melee')` etc.

### 4.6 Colliders and standable surfaces (hook 11)

```js
XX.colliders.push({x, z, r, h: 3});                   // circle; top = hAt(x,z)+h (cached into .top on first use)
XX.colliders.push({x, z, r, top: 21.5, bot: 18});     // absolute y range
XX.colliders.push({x, z, hw, hd, yaw, top, bot});     // oriented box: hd = half extent along the box's forward
                                                      // (sin yaw, cos yaw); hw = half extent along its local X axis
                                                      // (cos yaw, −sin yaw) — the box's LEFT side, see §5.1
```

Applied to the player after rocks, props and demo buildings (player radius .32). A collider is ignored when the
feet are above `top-.25` (you can stand on it if a ground function says so) or the head (`y+1.7`) is below `bot`.
No `top` = infinitely tall. `off:true` disables one; `hitT` is stamped with **`XX.time`** on contact (compare it
with `XX.time`, not with the engine global `time` — different clocks, §2). Plain
arrays — keep the count in the hundreds (linear scan per frame).

```js
XX.groundFns.push((x, z, curY) => insideMyTerrace(x,z) ? 21.5 : null);
```

`groundAt(x,z,curY)` = max(terrain, prop tops, rock tops, every ground function result `y` with
`y <= curY + MOVE.step` (0.5 m)). Return the surface height or `null`; for multi-level structures pick the level
from `curY`. Stairs = steps ≤ 0.5 m. The slope limit is waived where such a surface exists, the player falls
(`P.air`) when the ground drops more than 0.7 m, lands on surfaces above water, and does not swim while standing on
one. A ground function is guarded like every hook (3 throws ⇒ disabled, `fn.off = true`). The camera only avoids the *terrain*. Enemies/others can query
`XX.groundY(x,z,fromY)`.

### 4.7 Combat hooks and target lock (hook 12)

`XX.onPlayerHit = info => bool` — called by the engine:

| `info.kind` | When | Fields |
|-|-|-|
| `'melee'` | 30 % into the 0.34 s swing (`combatTick`) | `x,y,z,yaw` (player), `range:2.1`, `cone:.25` (min dot between facing and target direction). Return **`true`** to consume the swing (skips the demo rabbit/rock hit). |
| `'orb'` | engine orb explodes (`mgExplode`) | `x,y,z` centre, `range` 7.2, `cone:-1` (full circle), `why` |
| `'charge'` | engine charge release (`chgRelease`) | player pos, `range`, `cone:-1`, `stage` 1–3, `lvl` |

The orb and charge are not reachable from game-mode keys, but modules may call `mgCast(aim)` / `chgStart()` /
`chgRelease()` as ready-made effects.

**Target lock** uses the engine's `TGT` system. `XX.targets` is a list of providers
`fn(P /*S.player*/, range) => iterable` of candidates:

```js
{ x, y, z,            // live world position (y = feet; default terrain height)
  r, h,               // radius (.5) and height (1.6) — reticle size / aim point y + h*.55
  alive,              // false (or dead:true) ⇒ invalid
  kind:'enemy', ref,  // optional; `ref` gives identity when you return wrapper objects
  name, lv, hp, hpMax,// shown on the engine target card
  reach, atk, act }   // melee reach (r+1.5), attackable (true), verb
```

Return an **iterable** (array, Set, generator) of candidates, or `null`/nothing for none; a plain array may also be
pushed into `XX.targets` directly instead of a function. Guarded like every hook: a throw, or a return value that is
not iterable, costs the provider one strike (3 ⇒ disabled, `fn.off = true`) and that provider contributes no
candidates for that scan; candidates with a non-finite position are skipped.
Return the **same live objects every scan** (the `XX.enemies` entries qualify as is) — the engine re-reads
position each frame from the object. Scan every 0.12 s within `XX.lockRange` (18 m). Soft lock: the nearest/most
central candidate is auto-selected (`TGT.auto`, set `false` to disable); `XX.lockNext()` hard-locks or cycles,
`XX.lockOff()` releases, `XX.target()` returns the current candidate or `null`. Hard lock drops beyond
`lockRange×1.9`. The engine `attack()` assist depends on the lock:
**hard lock** — always turns the player to the target (anywhere in range); **soft (auto) lock** — only when the
target is within `max(XX.lockApproach, reach)` (any direction), or farther but inside the front cone (±60° of the
player's facing, up to `lockRange`). Otherwise the swing goes where the player faces / moves, so a soft-locked enemy
15 m behind never steals the swing. In both modes, a target farther than `reach` but within `XX.lockApproach` (5 m)
is auto-approached first (ground only). Demo targets (rabbits, rocks, raft) are excluded unless
`XX.flags.demoTargets`. The reticle `#tgRet` and card `#tgCard` are engine DOM (hud may restyle/hide via CSS).
`XX.onInteract(candidate)` is called for an `interact()` on an `xx` target (engine `E` path; not bound by default).

### 4.8 Character clips (hook 10)

`XX.playClip(name, rate=1, opts)` → `false` when the Claris clip player is not loaded yet.
`name`: `'atk1' | 'atk2' | 'atk3' | 'charge' | 'release' | 'dodge' | 'yujian' | 'idle' | 'walk' | 'run' | 'fall'`.
`opts`: `loop` (false), `t0` (start fraction 0..0.95), `hold` (seconds the clip owns the body; default the rest of
the clip × 0.9 / rate), `force` (keep it while airborne / flying / swimming; default: locomotion wins). The request
is consumed on the next rendered frame, cross-fades from the current clip (restarts when it is the same clip) and
the locomotion state machine resumes when `hold` expires. `XX.stopClip()` ends it early. There are no other clips:
variety must come from VFX, rate, `t0` and motion. A normal attack (`attack()` → `P.atk`) plays atk1→2→3 by itself.

### 4.9 Movement (hook 8)

- Space on the ground = jump (`P.jumps=1`); first Space in the air = **double jump** (`P.jumps=2`, puff + ring;
  also after walking off a ledge); next Space in the air = sword flight. Holding Space also starts flight, but the
  `MOVE.flyHold` (0.4 s) timer only runs **while falling** (`P.vy <= 0`, i.e. after the apex of the double jump):
  holding Space for a full-height double jump (the engine's variable jump height) does not start flight by itself;
  keeping it held 0.4 s into the fall does. In flight: hold Space rise, hold **X** (`XX.keyMap.descend`) descend,
  Shift boost, **short tap (<240 ms) of Space = leave flight**; landing and diving into deep water end it.
  None of this reacts while `XX.canMove()` is false (menus, pause, cast lock, death): the player keeps hovering.
  `XX.flags.doubleJump=false` / `XX.flags.flight=false` disable either.
- `MOVE` (engine global, mutable): `walk 3.2, run 7, fly 11, flyRun 19, swim 2.2, swimRun 3.4, flyTop 220,
  flyUp 5.5, flyDown -7, flySink -1.1, edge 10` (world clamp = ±(512−edge)), `slope 1.6, step .5, jumpK 1, djK .92`
  (× `JUMP_V` 7.4), `flyHold .4, dodgeCd .6, dodgeV0 3, dodgeV1 11`. Constants: `GRAV 22`, `JUMP_V 7.4`,
  `DODGE_T .34`, `SWING .34`.
- `window.XX_speedMul` (number or function) and `window.XX_canMove` (function) are owned by core — use
  `XX.move.*` / `XX.lockMove` / `XX.castLock`.
- `window.XX_onMove(kind,arg)` (`'jump','djump','dodge','land'`) is owned by core → events. `flyStart` / `flyEnd`
  are not sent through it: core derives them from the `S.player.fly` edge (§3.4).
- To end flight from code: `S.player.fly=false; S.player.air=true` (`'flyEnd'` follows). To start it:
  `S.player.fly=true; S.player.air=false; S.player.flyT=0` (`'flyStart'` follows). To launch: `S.player.vy=…; S.player.air=true`.
- Landing: a standable surface from a ground function (deck, bridge, pier) that lies above the water is landed on
  before the deep-water test, at any frame rate, both when falling and when descending in flight.

### 4.10 Game-mode CSS

`body.xx-game` hides `#perf, #panel, #help, #uiTog, #mgBar, #eqBtn, #eqPanel, #edBar, #mdPanel, #geoPanel,
#bdHint` and the sandbox touch buttons with `display:none!important` (DOM kept — never remove engine ids), sets the
serif font stack, and restyles `#loading` (paper + gold). Still visible and available for restyling: `#toast`,
`#tgRet`, `#tgCard`, `#gcCredit` (Claris CC BY-NC credit — **must stay visible**), `#err`, `#vpad`.
Z-indices in use: canvas 0, credit 5, target 9, vpad 20, loading 20, panels 30–40.

---

## 5. Engine facts

### 5.1 Player, camera

`S.player` (`P`): `x,z` position, `y` feet height, `yaw` (0 = +Z; **forward = (sin yaw, cos yaw)**, **right =
(−cos yaw, sin yaw)** — the world is right-handed with Y up, so when you face +Z (yaw 0) **+X is on your left**;
`XX.mat.fwd(yaw)` / `XX.mat.right(yaw)` return these, and the same holds for `S.cam.yaw`), `vx,vy,vz`, `ph` (stride phase), `air`, `fly`, `flyT`, `swim`, `dodge` (time left, 0.34 → 0),
`dcd` (dodge cooldown), `ddir`, `dback`, `airDash`, `land` (landing squash timer), `atk` (swing time left),
`atkHit`, `onRaft`, `jumps`, `lock` (input frozen this frame). `S.hp` is the horse gait phase — **not** hit points.
`S.keys` = Set of held codes; one-shots `S.act.jump`, `S.act.dodge` (set them to trigger from code).
`place(x,z,yaw,pitch,dist)` teleports without setting `y` — prefer `XX.teleport`.

`S.cam = {yaw, pitch (−1.35..0.45), dist (2..90), pos:[x,y,z]}`: orbit camera looking at
`[P.x, P.y+eyeH(), P.z]` (`eyeH()` 1.45, 1.0 in flight). `pos` is recomputed at the end of every `update`
(override it in `XX.lateTick`). `camDir()` = unit view direction. Projection: FOV 58° vertical, near 0.08, far 5000.
Matrices (column-major `Float32Array(16)`): **`VP`** (view-projection), **`invVP`**; `M4.persp/lookAt/mul`,
`invert(m)`. Project a point: `XX.project`, or by hand
`w=VP[3]*x+VP[7]*y+VP[11]*z+VP[15]; ndcX=(VP[0]*x+VP[4]*y+VP[8]*z+VP[12])/w; ndcY=(VP[1]*x+VP[5]*y+VP[9]*z+VP[13])/w`.
Camera shake: `HIT.shake = .3` (decays); hit-stop: `HIT.stop = .06` seconds — the engine update **and** everything
core hands to modules (`XX.dt`, tick dt, `XX.time`, cast lock) run at 6 % speed while it lasts (§2; `XX.hitScale`).
`HIT.stop` itself counts down in unscaled game time.

### 5.2 World queries

`hAt(x,z)` terrain height (use this), `hBase` (without road profile), `groundAt(x,z,curY)`, `nAt(x,z)` normal,
`waterH(x,z)` (water surface; 0 where the terrain is above 0), `maskAt(x,z,ch)` (0 grass, 1 flowers, 2 dry, 3 AO),
`heightFn`. World: `HALF=512`, `N=512`, `CELL=2`. Water plane y = 0 everywhere the terrain is below 0; the player
swims when depth > 1.15. `rocks`, `trees` arrays; `rockList()` (visible, incl. mesa/cliff rocks), `rockGeom(rk)`.

### 5.3 Particles, rings, feel, sound

- `spawnPart(x,y,z, vx,vy,vz, col[r,g,b 0..1], size(m), aspect, life(s), kind)`; cap `PART_MAX=3000` (oldest
  dropped). Kinds: `1` petal/leaf (flutters, wind, settles on the ground), `2` water drop, `3` soft mist puff
  (blended pass, grows), `4` debris (bounces), `5` unfogged glow spark (gravity 9.8; override with
  `parts[parts.length-1].g = 0` right after spawning). Helpers: `puff(x,y,z,n,speed,col)`, `splash(x,y,z,energy)`,
  `burst(x,y,z,nx,nz,col,big)`.
- Shock rings: `rings.push({x,z,R:0,str:1.5,speed:20,max:14})` — 4 visible; bend grass, roughen water.
  `addRipple(x,z,amp)` for water.
- `sfx('swing'|'hit'|'break', gain)` procedural audio (needs a user gesture; gated by `S.sfx`). No music.
- `toast(msg)` engine toast (2.6 s). `CH.expr.smile = 1.5` makes the character smile briefly.
- `CH` character singleton: `CH.ok` (model loaded), `CH.md` (model; `CH.md.gc` = clip player once Claris is in),
  `CH.model` (model matrix), **`CH.wristW`** = `[x,y,z]` world position of the right hand (sword grip; `null`
  until the first animated frame — fall back to `[P.x, P.y+1.2, P.z]`), `CH.height` 1.62,
  `swordBlade(P,0)` → `[base, tip]` world points of the blade.
- `HIT = {stop, shake, …}`, `TGT` (target lock state: `cur, hard, auto, list`), `MG` (orb/mana: hidden in game
  mode), `EL` (five-element costume/weapon tint: `elSet('w'|'c', element −1..4, tier 0..2)`), `CHG` (charge FX).

### 5.4 Writing a shader

**Texture rule — read this first.** The active texture unit is **0** at module load, in `XX.onReady` and on entry
to every hook, and unit 0 holds the **terrain height texture** (unit 1 the terrain mask, unit 2 the road field).
The engine binds those three once. `gl.createTexture()+gl.bindTexture()`, the engine's bare `makeTex(…)` ("creates
on the active unit") or any `bindTexture` while unit 0 is active replaces the height field: the terrain renders as a
flat plane and trees/rocks float. So:

- create textures with **`XX.makeTex(w,h,ifmt,fmt,type,data,filter)`** and bind them with **`XX.bindTex(tex)`**
  (both go through unit 7 and return to unit 0), or do it by hand: `gl.activeTexture(gl.TEXTURE7); … ;
  gl.activeTexture(gl.TEXTURE0)` — at init time too;
- point your sampler at unit 7: `gl.uniform1i(p.u('xaTex'), 7)`. Unit 7 is the only free unit and is scratch:
  bind your texture again every time you draw (one texture per draw call; use an atlas if you need more);
- safety net: the engine re-binds units 0–2 (`hTex`, `maskTex`, `roadTex`) at the start of every frame and after
  every draw-hook callback, so a mistake costs at most one frame instead of the session — it still corrupts the
  draws between your mistake and the next reset. Units 3–6 and 8–15 have no safety net.

Texture units: 0 height, 1 mask, 2 road, 3 tree shadow map, 4 field, 5 trample, 6 grass-cut, **7 scratch (yours)**,
8 scene colour, 9 scene depth, 10 reflection, 11–13 aquatic/ripple, 14 character diffuse, 15 bones.

**A complete lit, fogged, shadow-receiving mesh** (verified in the engine; copy and adapt):

```js
XX.onReady(() => {
  // '#version 300 es', 'precision highp float;' and COMMON (uniforms + helper functions) are prepended to BOTH stages.
  // program() does not bind attribute locations: declare them with layout(location=N), N = the first arg of attr().
  const VS = `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
    uniform mat4 xaModel; out vec3 vW; out vec3 vN;
    void main(){ vec4 w=xaModel*vec4(aPos,1.); vW=w.xyz; vN=mat3(xaModel)*aNor; gl_Position=uVP*w; }`;
  const FS = `in vec3 vW; in vec3 vN; out vec4 o; uniform vec3 xaColor;
    void main(){
      if(vW.y<uClipY)discard;                       // keeps the water-reflection pass clean
      vec3 N=normalize(vN); if(!gl_FrontFacing)N=-N; // culling is off: light both sides
      float sh=treeSh(vW,N);                        // RECEIVE shadows: 1 lit … 0 shadowed (trees, props, character)
      float toon=smoothstep(-.1,.3,dot(N,uL));      // the engine's soft toon terminator (uL points TO the light)
      vec3 c=xaColor*(uAmb*(.6+.4*N.y)+uSunC*toon*sh*.95)*shTint(sh);   // shTint: bluish shadow tint
      o=vec4(fog(c,vW),1.);                         // aerial perspective; alpha 1
    }`;
  const p = program(VS, FS, 'xaBox');             // throws on a compile/link error (also shown in the #err box)
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = buf(new Float32Array(interleavedPosNormal));             // x,y,z, nx,ny,nz per vertex
  attr(0, vb, 3, 24, 0); attr(1, vb, 3, 24, 12);  // attr(loc, buffer, size, strideBytes=0, offsetBytes=0, divisor=0)
  gl.bindVertexArray(null);
  XX.draw.push(function xaBoxDraw(refl) {         // called for the main pass and (refl=true) the reflection pass
    if (!XX.sphereVisible(x, y + 1, z, 2)) return;                    // frustum cull (planes of the current pass)
    gl.useProgram(p); setCommon(p);               // uVP,uCam,uTime,uClipY,uL,uSunC,uAmb,uHor…,uFogD + shadow-map uniforms
    gl.uniformMatrix4fv(p.u('xaModel'), false, XX.mat.trs(x, y, z, yaw, scale));   // p.u(name) caches locations
    gl.uniform3f(p.u('xaColor'), .75, .2, .18);
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
  });
});
```

- `mat3(xaModel)*aNor` is a correct normal transform for rotation + **uniform** scale (what `XX.mat.trs(x,y,z,yaw,s)`
  gives). With non-uniform scale pass the inverse-transpose yourself. `M4` has only `persp`, `lookAt`, `mul`;
  `XX.mat` adds `ident`, `trs`, `fwd`, `right` (§3.2). For many instances pass per-instance attributes
  (`attr(loc,buf,size,stride,off,1)` + `drawArraysInstanced`) instead of one draw per object.
- Shadow functions in COMMON (all need the varyings world position `p` and world normal `n`):
  `float treeSh(vec3 p, vec3 n)` 17-tap soft lookup into the engine shadow map (use this), `float treeSh1(vec3 p,
  vec3 n)` cheap 3-tap version (small / distant things), `vec3 shTint(float sh)` colour tint for shadowed areas,
  `float castShadow(vec2 xz)` analytic blob shadows of the big moving casters (use on ground-like surfaces:
  `sh=min(sh,castShadow(vW.xz))`). They return 1 when the shadow map is off (low quality), so no branching is needed.
  Custom meshes **receive** shadows this way but do not **cast** them (the engine shadow pass has no hook yet) —
  fake contact shadows with a dark blended quad in `XX.drawFx`, or ask the engine owner.
- COMMON already declares (do not redeclare): `precision highp float/int/sampler2D/sampler2DShadow`; uniforms `uVP
  uCam uTime uClipY uL uSunC uAmb uHor uHorSun uZen uFogD uSunDir uMoonDir uNight uMorn uWind uContrast uH uMask
  uRoad uTSM uField uTrample uCut uCast uNCast uGrassFar uRip uNRip uRing uNRing uRW uRW0 uRWOn uSMat uSMOn uSMTex
  uShoreLab uWaveA uFlowK uFoamK uFoamDrift uField0 uRK uRoadDepth uRoadDetail`; functions `sq hgt mask hash12 hash22
  vnoise fbm gust grassBase castShadow smCoord smEdge treeSh treeSh1 shTint airM skyDay skyBase fog roadW roadFG
  roadSD roadProf hgtR riverZ riverDZ flowAt shoreProfile shoreLevel shoreStroke foamOffset shoreAge waveHD ripple
  aquaSpeed aquaZoneS rwS rippleLap rippleSim`; constants `HALF A_BR SH_TAU SH_RATE`. Prefix your own names
  (`xa…`, `xw…`) to stay clear. Useful: `vec3 fog(vec3 colour, vec3 worldPos)` applies the scene's aerial
  perspective; `float hgt(vec2 xz)` terrain height; `float vnoise(vec2)`, `float fbm(vec2)` noise; `uL` unit vector
  towards the light, `uSunC` light colour, `uAmb` ambient, `uCam` camera position, `uTime` engine seconds.
  Samplers you may declare yourself: `uniform highp sampler2D uSceneC;` (unit 8) and `uSceneD` (unit 9) —
  `program()` assigns their units; valid in `resolved`, `drawFxLate`, `post`, `overlay` (§4.3).
- `program()` leaves `gl.useProgram(p)` set. Shader compile/link errors throw (`reportError` + exception) — build
  programs inside `XX.onReady` / on first use, with try/catch, and degrade gracefully.
- Blended effect skeleton (in `XX.drawFxLate`): `gl.useProgram(p); setCommon(p); gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); … draw …` — depth test/write are already off there, the
  fragment shader does the `uSceneD` test from §4.3, and nothing needs restoring except a `blendFunc` you rely on.
- Quality: `qName` (`'low'|'med'|'high'|'ultra'`), `Q.dpr`; software renderer and touch devices start at `low`.
  `AQ.lvl` 0–3 is the auto-quality shed level (≥2 disables character reflection). Scale effect counts accordingly.

### 5.5 Module skeleton

```js
// src/xx/60-combat.js
const XX = window.XX;                       // nothing here is global: the build wraps the file in a strict IIFE
const P = S.player;

Object.assign(XX.combat, {
  damageEnemy(e, amount, opts) { … XX.emit('enemyKilled', e); return dealt; }
});
XX.onPlayerHit = info => { … return hitSomething; };
XX.bind('melee', () => XX.combat.cast('melee'));

XX.onReady(function combatInit() { /* shaders, world-dependent setup */ });
XX.tick.push(function combatTick(dt) { if (XX.state !== 'play') return; … });
XX.drawFxLate.push(function combatFx(dt) { … });      // blended VFX: after water (§4.3)
```

Checklist: name your callbacks; guard DOM/timer callbacks with `XX.safe`; never delete engine DOM ids; textures only
through `XX.makeTex` / `XX.bindTex` (unit 7); blended VFX in `XX.drawFxLate`; time from `XX.time` / the tick `dt`;
user-visible text in Traditional Chinese; run `node tools/shot.mjs --out … --eval …` and read the screenshot before handing over.


---

## Addendum — final integration pass (supersedes older text where they differ)

- **Data pack path**: `data/json/*.json` (flattened from `data/data/json`). `node tools/gen-data.mjs` regenerates
  `src/xx/20-data.js`; `--check` only validates. `DB.level(lv).sub` is always a string (rows whose sub-stage index is 0
  used to decode as `undefined`).
- **combat**: `XX.combat.quickPill() -> bool`, `XX.combat.quickPillInfo() -> {id,name,pill,cost,flat,heal,cdLeft,cdTotal,enough,ready}|null`,
  key action `XX.keyMap.pill = ['Digit1']`; tune `swapCd` (2.5 s slot cooldown when swapping a skill in combat; the incoming
  skill also inherits the outgoing skill's remaining cooldown), `pillPriceK` (.5), `pillCd` (10 s), `pillMinPct` (.3).
  `XX.combat.autoRespawn` is a real accessor onto `tune.autoRespawn`; the HUD sets it `false` and revives with the
  death-screen button or Enter / Space / F (enabled 1.5 s after death). `die()` clears the dash lock and ends sword flight.
- **enemies**: mob HP = `300 + 80·lv + 9.5·lv²`; kills per level ≈ `5 + 1.1·lv`; boss HP ×22, attack ×1.2.
  Enemy objects expose read-only `homeX/homeZ` (aliases of `hx/hz`).
- **player camera**: zoom is clamped to 2.5–14 m (18 m in sword flight) in game mode; `#dev` keeps the engine's 2–90.
- **engine**: `program(vs,fs,name)` stores `p.name` (used by profiling scripts). `drawRocks(p,cull,sm)` — third argument is the
  shadow matrix: shadow-pass rocks outside the shadow frustum are skipped. Low quality in game mode uses a nearer tree LOD
  ring (60 m instead of 90 m) and the 42 % card LOD for tree shadow casters.
- **VFX primitives expire in the draw path** (`combatFx`), so `XX.debug.fxCount()` does not drop while a test only calls
  `XX.debug.step` without rendered frames — that is not a leak.
- **hud**: long level-event banner titles are split at the bracket and shrunk to fit; the boss bar re-syncs after `bossPhase`.

---

## Addendum — performance pass, modules lane

- **`Math.hypot` fast path** (`00-core-early.js`, first statement, so it is in place before any module or the engine
  captures `hyp = Math.hypot`): 2- and 3-argument calls compute `Math.sqrt(a*a+b*b[+c*c])`; any other arity (spread,
  0/1/4+ args) goes to the native function. Differs from native by < 1e-12 relative; no Infinity/NaN corner cases
  occur in game code. Applies in `#dev` too (00/05 run there).
- **atmo cloud sea** (`35-atmo.js`), **opt-in**: `XX.atmo.set({seaTex:true})` switches the sea to value noise from a
  baked 256×256 RGBA8 lattice texture (`G.nz`, texel = the 4 cell-corner values, `texelFetch` + smoothstep mix in full
  precision; program `xaSeaT`, texture bound on **unit 7** for that draw) instead of 4 `hash12` per `vnoise`. Octaves,
  rotations, weights, thresholds and quality branches are unchanged; billows sit elsewhere (different lattice values,
  same statistics, look verified by screenshot). **Default off**: on SwiftShader it measured 17 % slower (seaA atmoSky
  150 → 176 ms), so it is only worth enabling after an A/B on real hardware. Default program `xaSea` = original shader.
- **atmo post**: the bloom screen-blend (`c + b·(1−c)`, levels A / C / shaft D) is folded into the grade pass. For that
  one draw the grade program samples RT.a / RT.c / RT.d on **units 8 / 9 / 10** and immediately re-binds the engine's
  `SF.ct` / `SF.dt` / `RFL.ct` there (the only place a module borrows engine units; guarded: when `SF` / `RFL` are not
  reachable it falls back to the old blended add passes). Removes 1 (low), 2 (med) or 3 (high/ultra with shafts)
  full-canvas read-modify-write passes per frame.
- **arch light pools** (`40-arch.js`): near lights (camera within 1.6 R) draw a box of half-size R around the light
  with `cullFace(FRONT)` (back faces only, depth test off) instead of a full-screen quad; far lights keep the
  screen-aligned quad. 42 verts per instance (6 quad + 36 box) in a separate `poolVAO` that shares the halo instance
  buffer. The fragment shader is unchanged (it already discards outside the sphere), so the output is identical.
  Relies on the main pass's `frontFace(CCW)`; restores `cullFace(BACK)` and disables `CULL_FACE` afterwards.
- **hud settings** (pause menu; title screen has 畫質 only): 畫質 **自動／低／中／高／極**, 動態解析度 開／關,
  算繪解析度 自動／100%／85%／70%／50% (`XX.setRenderScale(v|null)`, persisted as `rscale`, not re-applied on software GL),
  a grey readout line 「目前：中 · 解析度 85% · 倒影 1/3」 (refreshed once a second while the pause panel is open),
  and 幀率顯示 開／關 (top-left `#xhFps`, own frame counter from the tick's raw dt, written twice a second).
  Persisted in the `settings` save: `quality` (`'auto'` allowed), `dynRes` (bool), `fps` (bool).
  - 自動 = `XX.setQuality(bootTier)` + dynamic resolution on, and sets `XX.qualityAuto = true` (read by the engine
    governor, if it supports tier changes). Any explicit tier sets `XX.qualityAuto = false`.
  - Engine API used **when present** (feature-detected; provided by the engine's governor block): `XX.setAuto('auto'|'off')`,
    `XX.autoState()` → reads `on`, `mode`, `quality`, `scale`, `refl` (reflection divisor, 0 = off), and
    `XX.setRenderScale(v|null)`. Without them the HUD falls back to `AQ.on` / `aqApply(0)` / `AQ_LV[AQ.lvl]` and hides
    nothing (the 算繪解析度 row then does nothing).
  - The pause list scrolls (`#xhPause .ls{overflow-y:auto}`) — it no longer fits 720 px in one column.
  - The software-GL guard is kept: a saved tier is not applied on SwiftShader / llvmpipe.

## Addendum — performance pass, engine lane + integration

- **Quality governor** (engine, replaces the old 5-level AQ): an 8-rung ladder `AQ_RUNGS` (R0 全效果 … R7 60% · 水霧減量 · 水草關);
  each rung maps to one coarse `AQ.lvl` 0..4 (what modules read via `AQ_LV`) and sets shadow-map cadence (`SM.every`),
  reflection divisor (`AQ.reflDiv`, 0 = off), render scale (`AQ.scale`) and MSAA samples (`AQ.msaa`, 4 or 2).
  It detects the display refresh rate, keeps a 120-frame ring (p50 / p90 / miss %), steps down after two missing
  0.5 s windows or a slow median, and climbs back one rung at a time by probing (a failed probe doubles that rung's
  back-off, up to 120 s of stable frames). Frames > 250 ms (tab switch, loading) are ignored.
  - `XX.setAuto(mode[, rung])` — `'auto'` (governor on) | `'off'` (rung 0, governor off) | `'fixed'` (governor off,
    hold `rung`, default the current one). `true` / `false` are accepted.
  - `XX.autoState()` → `{on, mode, rung, rungs, lvl, label, quality, scale, px, refl, smEvery, msaa, p50, p90, miss,
    vsyncHz, budgetMs, gpuMs, probing, override}`.
  - `XX.setRenderScale(s|null)` — pin the render scale (.5…1, step .05); `null` hands it back to the rung.
  - `XX.autoRungs()` → the rung labels.
  - `XX.qualityAuto === true` (HUD 畫質「自動」): when the governor is already on the last rung and still missing frames
    for 6 s, it drops ONE quality tier (ultra → high → med → low), restarts at rung 4 and waits at least 30 s before
    another drop. It never raises the tier by itself. An explicit tier (`XX.qualityAuto = false`) is never changed.
  - Pixel budget per tier (`PX_BUDGET`, megapixels): low 1.0, med 2.6, high 3.7, ultra 5.0 — HiDPI supersampling is
    capped, never below one pixel per CSS pixel × the tier's dpr.
- **Hook 4a `XX.drawOcc`** (`window.XX_drawOccluders`): main opaque pass only, called right after the terrain and
  before trees / grass / props, same GL state contract as `XX.draw` (callbacks get `refl=false`). For big opaque
  occluders so early-Z rejects what is behind them. `40-arch.js` draws its buildings here (`A.cfg.occFirst`, default
  true) and only its reflection draw stays in `XX.draw`.
- **Texture unit 7** is scratch: after the shadow pass it holds the engine's leaf atlas. Any module that samples
  unit 7 must bind its own texture first (as `XX.bindTex(tex, 7)` does).
- **Shadow map** re-renders every 2nd frame in game mode (every frame in `#dev`), and immediately when the light,
  centre, quality, or a tree hit changes it (`SM.dirty = true` forces one).
- **Paused frames**: while `XX.paused` and nothing changes, the engine skips the GL render (a redraw every 500 ms).

## Addendum — 煙雨鎮 town life (lane C, `85-town-life.js`)

- **Events** (all ≤ 3 args — `XX.emit` forwards only three): `townReady` (lane B), `coinsChanged(coins, delta, why)`,
  `bagChanged(id, n)`, `questStage(n, prev)`, `townJob(job|null)`, `joinSect()`, `townTalk(id)`,
  `basicHit(comboIndex, hitList)` (combat, a landed basic swing), `enemyHit(e, dealt, crit)` — the slot / skill id of
  that hit are on `e.hitSlot` / `e.hitSk`.
- **`XX.townLife`**: `state` (the saved `town` key: `{v, born, sect, main 0–9, coins, bag, gear, up, buffs, job,
  respawn, dojo, flags}`), `coins()`, `addCoins(n, why)`, `has/give/take(id, n)`, `equip('blade'|'robe', id|null)`,
  `gearMods()`, `useItem(id)`, `addBuff(id)`, `buffList()`, `quest()` → `{stage, kind 'main'|'job', title, text,
  target {kind, id, x, y, z, h}|null, progress, hidden}`, `setStage(n, quiet)`, `markers()` (quest + rumour map pins),
  `talk(npcId)`, `job()`, `takeJob(id)`, `dropJob()`, `respawnLabel()` (`null` = sect), `setRespawn('home'|'temple'|'sect')`,
  `joined()`, `joinSect()`, `begin(isNew, {skip})` (HUD start hook), `openBag()`, `ferry('north'|'south', {instant})`,
  `startDrill(kind)`, `drill()`, `crateMobs()`, `board()`, `prop(id)`; test helpers `pick(text)` (clicks a dialog
  button) and `goto(id)` (stand by an NPC / prop / site door).
- **Combat hooks** (`60-combat.js`): `XX.combat.modSources` — array of `() => mods` merged into every `recalc()`
  (new flat mods `hpFlat`, `pdefFlat`; `physAtkFlat` as before); `XX.combat.learnGate(sk)` → reason string blocks
  learning (`canLearn` returns `{ok:false, gate:true}`); `carriedPill()` / `carriedUse(id)` let the pill key use bag
  pills first; `usePill(id, force)` skips the level check; `dummies(n, {at, keep, name})`, `clearDummies()`,
  `dummyList()`.
- **HUD** (`XX.ui`): `talk(dialog)`, `talkOpen()`, `talkClose()`, `fade(ms, mid)`, `deathText()`. Dialog =
  `{seal, name, title, text, coins, stones, choices:[c], cols:[{head, items:[c], none}], why, bag, onClose, onLeave}`,
  choice `c = {label, note, small, disabled, reason, pri, leave, act() → next dialog | null}`.
- **Save**: the town state lives in the `town` key of `yunmeng.save.v1`. A save without it (pre-town) but with player
  progress loads as `born:'legacy'` — already a disciple, main 9, sect respawn, tracker hidden.

## Addendum — refined route figures (`46-figures.js`, `XX.figKit`; spec `docs/modules/figures.md`)

- **`XX.figKit`** (game mode only; `#dev` never initialises it): `ok` (false after any fatal GL / bake error → every
  route figure falls back to the folk rig), `ready` (GL initialised), `cfg {lodNear 12, lodMid 35, hyst 1.5, nearMax 6,
  bakeSliceMs 3, outline, springs, blink}`, `LOOKS` (descriptor table keyed by look key), `LOOKSTR` (87 roster look
  string → key), `resolve(who, look) → key|null` (`who` key → exact roster look → token parser `tok:<look>`, ≤ 12
  token looks), `keys()`, `bake(key)` (queued, time-sliced in `tick`), `isBaked(key)`, `flush()` (tools: finish every
  queued bake now), `init()`, `tick(dt)`, `draw(list, n, refl)`, `selfTest() → report` (`{pass, errors, looks{tris, outline, verts, ms}, poseMs24, clip{key:{cm, anim}}, stats}`; cloth-vs-torso > 1 cm fails), `stats {drawn, near, mid, far,
  tris, draws, poseMs, uploadMs, looks, bakeMs, vboKB, iboKB, multiDraw, batch, ubo}`. Tools only: `_pose`, `_skin`
  (with `cfg.keepMesh`), `_dbg`.
- **Route figure API** (`XX.route.build.fig`, 47): `add / set` take an optional **`who`** (string): a look key —
  roster / plaza name (`'慕容凌霄'`, `'雲裳'`, `'玄松長老'`, `'林岫'` …), `'disc:0'…'disc:7'`, `'guard'`, `'cand:0'…'cand:5'`,
  `'camp:A'…'camp:C'`, `'sect:m'`, `'sect:f'`. Without `who`, the `look` string resolves as above. Everything else is
  unchanged. `XX.route.build.cfg.figRig`: `'v2'` (default) or `'folk'` (old instanced folk rig for every figure; the
  camp 雲裳 goes back to the town rig). `XX.route.build.stats.figV2 / figTrisV2`: v2 figures / triangles this frame.
- 87 passes `who: f.who || f.name` for its figures and sets `ys.who = '雲裳'` on the plaza 雲裳.
- Look descriptor fields added in the final round (only read by 46): `guardOpen` (open guard stance instead of the
  folded guard arms; 慕容凌霄), `robe.trouserSlot` (palette slot of the trouser shins under long robes; default `inner`).
  Also a look key `'guard:R'` (right 山門 guardian). A figure in the `sit` anim stands its root on the ground under the
  seat (47 places camp B at terrain height, not on the log's walk ramp).
- **GL**: 46 is the first user of **uniform buffers** — bindings **0** (`XfB`, per-figure bone matrices) and **1**
  (`XfPal`, per-look palettes); other modules must not use binding points 0–1. The face atlas is bound on **unit 7**
  (scratch) right before the figure draw; the active unit is restored to 0. `WEBGL_multi_draw` when present (2 draws
  per batch of ≤ 24 figures), else one `drawElements` per figure per pass.

## Addendum — character creation STEP 1 (`52-hero.js`, `82-creator.js`; spec `docs/modules/charcreate.md`)

- **`XX.hero`** (52; game mode only): the player's custom character, save key **`hero`** in `yunmeng.save.v1`
  (`{v:1, made:'creator'|'legacy', t, dna|null, rpg|null, granted:0|1}`; absent = legacy save, identical look and stats).
  - `get()` / `data` (the fixed hero or `null`), `commit(hero)` (validate, store + `XX.save.flush()`, set the name,
    `recalc`; emits **`heroCommit`**), `reset()`, `onStart(isNew, opt)` (80 calls it once after `townLife.begin()`;
    `opt.hero` from the creator → grants once, `alloc0`, name, full HP/MP; a plain new game after a custom hero →
    `made:'legacy'`), `ready` (resolved Promise in STEP 1), `apply(dna)` (STEP 1: computes the changed DNA groups and
    emits **`heroApplied`**; the look lands in STEP 2), `stats()`.
  - RPG: `mods()` (the hero mod source registered in `XX.combat.modSources`: 命格 + revealed 靈根 + 出身 values),
    `fateMods(rpg)`, `rootMods(rpg, el)`, `preview(rpg)` (pure Lv 1 numbers; never touches `PL`), `grantValue(rpg)`,
    `stele(el)` / `steleBanner(el)` / `rootLabel()` (靈根 text for the stele), `sheetTag()` (one-line 仙籍 for the HUD).
  - Text: `term(m, f)`, `fmt(s)`, `fmtDialog(d)` (師弟→師妹, 小兄弟→小姑娘, 小哥哥→小妹妹 when `rpg.addr==='f'`); 52 wraps
    `XX.ui.talk` / `XX.ui.toast` so every dialog goes through `fmt`.
  - Validation: `fix(o)` (= `fixHero`, 32 KB cap, never throws), `fixDna`, `fixRpg`, `fixFates`, `dnaDiff`, `cjk`.
  - Rolls: `rollFates(fates, locked)`, `rollRoot()`, `grade(roots)`, `rerollsMax(rpg)`; `seed(n)` swaps the random
    source for tests (`seed()` restores `Math.random`). `tables` (DNA keys, origins, 30 fates, rarities, root
    templates, 志向, names …), `GAME_DNA` (frozen: today's look).
  - A one-time 「易容」 hint is added at the front of `XX.hud.hints` (id `heroHint`) for saves without a creator hero.
- **`XX.creator`** (82): `open({mode:'new'|'mirror', skip}, onDone(hero), onBack)` → `false` if refused,
  `close()` (= 返回 / 取消), `isOpen()`, `canMirror()` (only in `play`/`paused`; false while dead, in the ring duel,
  casting, airborne / swimming / flying, or with an aggro enemy within 25 m), `importText(json)` (own `yunmeng.hero` format or creator v7 export; hostile-safe). Test-only:
  `debugAccept()` (new mode: accept a legacy-equivalent hero and enter), `_st`, `_act`, `_reroll`, `_render`,
  `_setTab`, `_drawCard`. Events **`creatorOpen`** (mode) / **`creatorClose`** ('back'|'done'). While it is open the
  state is `menu`, `body.xc-open` hides the HUD, and in **new** mode `XX.save.set` writes are dropped (60 keeps
  autosaving in `menu`).
- **`XX.cam.stage(o|null)`** (50): a posed camera for the creator. `o = {focus:[x,y,z], lift, yaw, pitch, dist, fov,
  sx, sy, snap}`; eased (k = 1 − e^(−9·dt)), with the normal camera collision; `sx/sy` shift the subject in NDC (the
  creator panel covers the left). `stage(null)` hands back to the normal camera (`S.cam` is never changed); call
  `XX.cam.snap()` afterwards. `XX.cam.staged` (bool), `XX.cam.stageState` (tools).
- 80: 「易容」 is always in the pause menu (toasts 「此刻不宜易容」 when `canMirror()` is false); the player frame shows
  the name; the 人物 sheet starts with `XX.hero.sheetTag()`; `hasSave` also counts a creator hero.

## Addendum — character creation STEP 2: appearance (`53-hero-look.js`; spec `docs/modules/charcreate.md` §3)

- **`XX.hero.look`** (53; Claris build only, gate `look.gate()` = `CH.ok` + Claris + `md.gc`/`md.hf`/`md.gcx` + `#clarisGLB`):
  - `want(dna, {hold})` — live preview (creator): diffs the DNA per look group (`parts blade pal body sculpt headPaint
    hairPaint atlas skinBody`) against what is applied and runs only the changed groups as a sliced job queue
    (8 ms per frame, up to 15 % of a slow frame). Texture groups: ≥ 120 ms between repaints of one texture, one per
    frame; with `hold:true` (slider `input`) the heavy `atlas` / `skinBody` wait for the release (`change`).
  - `apply(dna)` (= `want(dna, {hold:false})`; `XX.hero.apply` delegates here; `commit`, `onStart` and `reset` call it),
    `idle()` → Promise (queue empty), `stats()` (= `XX.hero.stats()`: `applyMs` = CPU ms of the boot apply,
    `wallMs`, `jobs`, `groups`, `last` per group, `extractMs`, `masked`, `err`), `ready` (= `XX.hero.ready`: resolves
    after the boot apply of a saved custom hero; `doStart` never awaits it).
  - Boot: at `charReady` a saved hero with non-default groups is applied while every `CH.mats[i].skip` is forced true and
    `RIB.on` false (hard reveal after 1.5 s).
  - The default look (`GAME_DNA`, or any group equal to it) does no work: textures come back from the engine's own
    upload blobs (`md.texFiles`), `md.pos` from a saved copy, `CH.height`/`CH.scale` from the values at first use.
  - Pure helpers for tools/tests: `atlasDNA(N, pal)`, `GAME_PAL`, `palOf(dna)`, `paintHead(bmp, dna)` → canvas,
    `paintHair` / `skinBody` (generators), `rawImages()` (raw head / hair / body bitmaps decoded from `#clarisGLB`),
    `sculptInit(md)`, `tables` (`BODY_PRESETS FACE_PRESETS MAKEUP SECTS SWATCH BLADE_PAL`), `_st`.
  - 53 wraps `gcSample` (flag only), `clHairSim` and `gcMats` outside 50's wrappers (body scale after the cross-fade,
    before 50's sit / relax pose); the wrappers cost one flag test when the body is default.
- **`XX.playerFx.lookParams(o)`** (50): `{pal:{A,B,C,G,P,L}|null, swPal|null, edge:[r,g,b]|null, hairTint|null,
  swIdle|null, silkG|null, seatK}` — overwrites the `ling` / `lingjian` `EL_LIST` entries in place (null = the
  original numbers), the outline colour of the `_ek` 1/3 materials, the hair diffuse, `LOOK.swIdle`, `XX_silk.G`;
  `seatK` (= height / 1.62) scales `SIT.seat` and the camera eye height. Returns the state; `lookParams()` reads it.
  **`XX.playerFx.medW()`** → `MED.w` (meditation blend, read-only).
- **`tools/perf.mjs --eval-file f.js`**: page-side script run after the game reaches `play` and before measuring (its
  value, awaited, is logged), e.g. `await XX.hero.look.apply(Object.assign({}, XX.hero.GAME_DNA, {...}))`. perf.mjs
  also accepts the creator (跳過序章 opens it) with `XX.creator.debugAccept()`.
- 82: the 身段 / 容顏 / 髮 / 衣飾 tabs edit `XX.creator._st.dna` and preview live (`XX.creator._live(hold)`); 隨機 / 復原 act on the
  current tab's keys only; 「沿用舊容／重新捏臉」 in the 身段 tab when a hero exists (new game).

## Addendum — character creation STEP 3: hair styles, 易容, 稱謂, 87 hooks (spec `docs/modules/charcreate.md` §8 STEP 3)

- **Hair styles** (53, DNA group `hairStyle` = `hairStyle` long/buns/pony/bob/updo + `hairPhys`; look group `style`, run
  before `sculpt`): the first time a style ≠ `long` is wanted, the creator's four hair extras (`HairExtra_Buns /
  _Ponytail / _Bob / _Updo`, 2118 verts, skinned to `headBone` and the simulated `BoneHair1–4` chain) are appended to
  `CH.md` and the model is rebuilt **once** with `chBuild(md)` (never `chTextures`; `CH.glTex` unchanged, `md.y0/y1`
  kept so `CH.scale` keeps the cached H0). The build samples the T-pose into scratch locals (live `g.T/R/S`, `g.mat`,
  `g.sh` untouched) and runs only in state `title` / `menu`; requested in `play` it is deferred to the next
  `title` / `menu` (the look stays 長髮 meanwhile). Afterwards a style change is `m.skip` on the extras + the tuck sculpt
  (no rebuild). `hairPhys` → `HAIRP.on` (original value restored for `true`). `XX.hero.look.styles()` →
  `{built, cur, defer, ms, rebuilds, verts, tris}`.
- **易容**: pause menu 「易容」 and a 〔F〕**對鏡梳妝** interactable at the 沈家小院 door (`XX.world.town.sites` id `home`,
  registered by 82 through `XX.playerFx.addInteractable`, id `xc_mirror`, `prio` 0) → the player steps 1.6 m inside the
  gate facing the yard (so the stage camera sees her), then `XX.creator.open({mode:'mirror'})`.
- **志向 seal**: `XX.hero.aspire()` → `{id, n, fac}` or `null` (legacy / no hero); 80's 技能書 marks that faction's tab
  with a 「志」 seal (class `asp`, tooltip 「志向：…」).
- **87 hooks** (3 lines): `chanTick` — `el = XX.hero.stele(computeRoot())`, banner from `XX.hero.steleBanner(el)`
  (fallback the old text); `bark()` — `line = XX.hero.fmt(line)` (float bubble + toast). `XX.hero.stele/steleBanner`
  never throw. 52 recomputes its mods on `trial('root')`.

## Addendum — character creation STEP 4: poses and element affinity (spec `docs/modules/charcreate.md` §4, §8 STEP 4)

- **Sitting hands** (50, `sitPose` step 5, `sitHands`): two-bone arm IK places each palm centre on a rest point over the
  knee, then the hand's full model-space orientation is locked (v21 「坐姿手部」).
  - The rest point is knee + `SIT.palm` × shin length. It slides up the thigh (≤ `SIT.slide`) only as far as the arm
    needs to reach it (`SIT.reach`).
  - The rest point is clamped above the feet.
  - Allocation-free.
- **`XX.playerFx.poses`** → `{SIT, RELAX}`, the live pose tables:
  - `SIT.ik` (default **`false`** since STEP 5, see the STEP 5 addendum; `true` = the STEP 4 IK hands);
  - `SIT.tgt[0|1]` = last palm targets (gc model space, L / R);
  - `SIT.slideF` = slide fractions;
  - `RELAX.uarm/farm` = the v21 relax numbers.
- **Element affinity** (52 mods source):
  - Applies to a creator hero with roots, once the stele has read the root (`route.trials.root`) or the hero has joined
    (跳過序章).
  - Effect: `dmg_<k> +3` for every skill element `k` of the root element, using 87's `SK_EL` grouping (`water` →
    `dmg_water`, `dmg_ice`; `fire` → `dmg_fire`, `dmg_lightning`; `wood` → `dmg_wood`, `dmg_poison_yin`; `earth` →
    `dmg_earth`, `dmg_holy_zen`; `metal` → `dmg_metal`).
  - 60 applies it per skill through its existing `mod('dmg_' + el)` (no combat hook).
  - `XX.hero.rootEl(rpg, el)` → the element used: `RS.root`, else the roll's main element.
  - `XX.hero.affMods(rpg, el)` → the mods object.

## Addendum — character creation STEP 5: review fixes (spec `docs/modules/charcreate.md` §13 STEP 5, §14)

- **`XX.hero`** additions and changes:
  - `future()` → `true` when the saved `hero` has `v > 1` (written by a newer version). Such a hero loads as legacy and is
    **never written back**: `store()` skips it unless forced, and only `onStart` of a new game replaces it.
    `XX.creator.open({mode:'mirror'})` refuses with the toast 「此角色由較新版本建立，此版本無法易容」.
  - `modsText()` → the active hero mods (命格 + revealed 靈根 + affinity) as one 「・」-joined line, or `''`. The 人物
    sheet shows it under the name as 「命格・靈根」 (`.sh-md`).
  - `grade(roots, mut, pref)`: `pref` is the element that wins a tie.
  - 天定 grading with a stele element: a mutant roll (`ice` / `thunder`) counts only if the stele reads its element
    (`water` / `fire`) or before any reading; otherwise the roll is permuted to the stele element and graded normally.
    `rootLabel`, `steleBanner`, `rootMods`, `rootEl` and `affMods` all use the same grading.
  - An earth 天 root is named 厚土靈根.
  - Root mods for `rootMode:'chosen'` (自擇) also wait for the stele reading or joining (spec D8 narrowed).
  - DNA ranges narrowed:
    - `fWidth` ±.2, `fJaw` ±.25, `fChin` ±.2;
    - `faceSize` .92–1.12;
    - `hairSize` .96–1.25, `hairPosY/Z` ±.03;
    - `eyeSize` ≥ .84, `irisSize` ≥ .78.

    `fixDna` clamps old values.
  - `tables` gains `GIVEN_F` / `TITLES_F` (name and 道號 lists for 師妹).
- **`XX.playerFx.poses.SIT.ik`** defaults to `false`: meditation uses the pre-STEP-4 hands; the IK stays available.
- **`XX.cam.stage`** (50): the collision ray now runs from the focus to the camera spot, not from the `sx/sy`-shifted look
  point. A large `sy` used to put that point below the ground.
- **Creator stage dressing** (82, only while `XX.creator.isOpen()`; everything is restored on close):
  - heroine light: the engine's `drawChar` is wrapped by bare re-assignment. During her draw `L.dir` comes from the
    camera side and `SM.on = false`; both are restored right after.
  - held idle: the idle clip time is fixed at ½ of its duration, `g.prev = null`, and `RELAX.w = 1`.
  - ribbons: `RIB.chains[*].gr` ×2.6 and `.fl` ×.28, re-seeded with `init = false`.
  - grass: short within 3.6 m of the stage, with a soft ring to 5.8 m. This writes the engine cut map
    (`cutData` / `cutTex`, scratch texture unit 7, restored), refreshed every 500 ms, and the saved cells are put back.
- **Creator camera**:
  - card framing `CARD_F` (fixed, whatever the tab; tall screens back off so about 0.95 m fits across). The crop
    centre is projected inside the grab callback.
  - sword peek `SW_F` (3 s, rear-left) on a blade pick or 劍長 drag.
  - hair-style peek: three-quarter rear view for 1.6 s.
  - portrait 全身: FOV 44°, 5.2 m, sy .44, pitch −.28.
- **仙籍卡**: 1080×720 on desktop; 680×1400 vertical when `innerWidth < 600` (tap toggles `.zoom`).
- **`XX.creator`**:
  - `Enter` in the name / 道號 input blurs it.
  - `importText` sets `rolls` to `rerollsMax` (imports use up the 推演 budget).
  - The `xc_mirror` interactable has `off` = true while the player has no sect and `main < 1`.
- **CSS**:
  - `#gcCredit` gains a text shadow everywhere.
  - While `body.xc-open` in portrait it sits above the sheet (`z-index 32`).
  - Touch segments are ≥ 40×44 px and chips ≥ 44 px wide.

## Addendum — realms STEP 2: the mortal stage (spec `docs/modules/realms.md` §3, §11 STEP 2, §15 STEP 2)

- **`XX.body`** (10-core) = the engine player body `S.player`. 62-realm shadows `S` with its own state; it reads the body
  through `XX.body`.
- **Events** (10-core `XX.EVENTS`): `breakAttempt(id, ok, {chance, roll, info})` (62); `townTask(id, 'take' | 'done')`,
  `townLesson(i)`, `gather(res, itemId, n)` (85).
- **`XX.realm`** (62) adds:
  - `can(id, {pill})` → `{ok, chance, parts:[[name, pct]], reqs:[[text, ok]], why, pill:{id,name,bonus,have,use}, target}`
    (T1–T3; T4+ answer 「後續開放」).
  - `attempt(id, {pill, force, r})`: commits the roll first (pill taken, bar emptied, `applyBreak` / `applyFail`, flushed;
    RC-7), then plays a 4 s locked sequence; `busy()` is true during it.
  - `luan()` (內息紊亂 seconds left), `clearLuan()`.
  - `N()`, `rateN()`, `learnXinfa(k)`, `hasXinfa(k)`, `useTreasure(id)` → `{ok, msg}`.
  - `prof(type)`, `profTier(type)`, `addProf(type, n)`, `weaponType()` (`'sabre' | 'sword' | 'fist'`).
  - `questStep()` → `{sub:'a'…'e', title, text, progress}` for the stage-7 薦書 sub-steps.
  - `hareXp()`, `taskXp(base)`.
- **Debug** (62): `XX.debug.attempt(id, o)`; `XX.debug.rolls(id, n, o)` makes n real attempts from one fixed state and
  restores it after each → `{n, k, rate, chance}`.
- **`XX.townLife`** (85) adds:
  - tasks: `tasks` (table), `takeTask(id)`, `handTask(id)` → `{ok, text}`.
  - lessons: `lessons` (table), `startLesson(i)`, `lesson()` → `{on, n, left, m, r}`, `lessonsDone()` (bit mask).
  - gathering: `gatherNodes()`, `startGather(node)`, `gathering()`.
  - 艾香: `lightMoxa()`, `moxa()` → `{on, flee}`.
  - `newDay()`.
- **`XX.enemySys`** (70):
  - Type `yetu` (野兔): `mundane: true`, `passive`, fixed 60 hp, no rewards except 修為 `'hare'`. It flees and stays inside
    its meadow.
  - Each enemy carries `e.yao` (every 70 monster except mundane animals) and `e.mundane`.
  - `zonePop[zone].suppress()`: when it returns true, the spawner skips that zone (85 uses it for 林口 while a 凡人 fetches
    the crate, RC-4).
  - Models `hare`, `gwood`, `gbamboo`, `gherb` are available to `figure()` (the 85 gathering nodes are figures).
- **60-combat `damageEnemy`**:
  - A 凡人 hitting a `yao` enemy deals 0, floats 「無效」, toasts once per 6 s, and emits `immune`.
  - From 後天 on, an empty 內力 bar halves the damage dealt to `yao` enemies.
  - `applyStatus` refuses statuses a 凡人 would put on a `yao`.


### realms STEP 3 (UI) addendum
- **`XX.realm`** (62) adds:
  - `label(p)` → `{r, name, short, lv, text, full}`: canonical label of a power value; `text` is the short plate form
    「後天 5 級」, `full` 「後天境 5 級」 (cached per 0.01 P; also 「宗師圓滿」).
  - `zoneText(p0, p1)`: zone / map range text — same realm 「後天 3–10 級」, else 「凡人 4 級–後天 3 級」.
  - `lifespan()` (壽元, display only), `short(r)` (凡人 / 後天 / 先天 / 宗師).
  - `meters()` → `{r, lv, bar, N, capN, kou, xf, zq, capZq, qh, yh, yi, yiN, prof:{sword|sabre|fist:{v, tier, min, next, cur}},
    wt, sp, spMax, imm, fantai, life, luan, brk, focus}` for the 境界 panel (allocates; UI only, never per frame).
  - `can()`'s global check accepts the paused state while the 角色 panel is open (the panel pauses the game; the 〔衝關〕
    button closes it before `attempt()`).
- **`XX.hero.rootGrade(g?)`** (52) → `{kind: 'tian'|'yi'|'di'|'zhen'|'za'|null, pts, mult, name}` (T4 points §6.1 and the
  吐納 root multiplier §6.2; legacy / uncreated hero → `kind null, pts 12, mult 1`). `rootGrade('za')` sets a test
  override, `rootGrade('')` clears it.
- **80-hud**: enemy plates / target frame / boss bar read `e.rl` if a spawner set one, else `XX.realm.label(e.p ?? e.lv).text`;
  `e.mundane` / `e.dummy` show no level. Red plate when `e.p ≥ P_eff + 0.7`.

### realms STEP 4 addendum (後天 → 先天 → 宗師, 意, route re-tune; spec `docs/modules/realms.md` §4–§9, §11 STEP 4)

- **Enemies (70)**: levels are now the float hidden power **P**. `spawn(type, {p})` (`{lv}` still accepted); each enemy carries `e.p` (float), `e.lv = round(p)`, `e.rl` (realm label text, e.g. 「後天 7 級」; empty for mundane animals) and, while the player holds 意壓, `e.yiYa` (2 Hz scan; a flagged enemy deals ×0.9 damage). `statsOf(type, p, elite)` is analytic: hp from P, atk/def interpolated, `exp = E(p)·(boss 12 | elite 2.5)·expMul` with `E(p) = 10·p^1.5`. Zone `lv` ranges in 05 are float P ranges (§7.1). Kill exp goes through `XX.realm.gain(n, 'kill'|'boss')`. `XX.debug.spawn(type, {p})`; `XX.debug.enemies()` rows add `p`, `rl`, `exp`.
- **XX.realm (62)** new API: `yi` (the live 意 state, preallocated, read by 60: `type, band, full, dmg, skill, range, cone, kbMul, stacks, lastLine, lastRing, echoN …`), `yiHit(kind, enemy)`, `refreshYi(force)`, `statFlat(k)` (flat stat adds, e.g. 龍血朱果 vit +2), `wuyiChance(type)`, `wuyiSites()`, `jiyuan()` (機緣 nodes), `channel(dur, label, done)` / `channeling()` (5 s 參悟 / 15 s 悟意 / 2 s 機緣 channels; cancel on move > .8 m, hp loss, death, leaving play), `liquefy()` (氣海化液).
- **Combat (60)**: `recalc` adds `RL.statFlat`; basic attacks read `YI` for range/cone/kb/crit stacks and fire 劍氣 (line, ≤3 pierce), 刀意 (armor_break, wider arc) and 拳罡 (ring + delayed echo). Each 意 combo emits ≤ 2–3 FX primitives.
- **Route (87)**: rivals use float `p` (§7.3 table), `RT = {exp 3, namedExp 2.5, linLv 8, linHp 4.5, lowHp .25}`; 林岫 at `max(8, P+.3)`; L5 first clear gives `pill_02`.
- **Items (85)**: `pill_02/03/04` (kind `brk`), `tr_03r` (raw, refined by 葉郎中 for 30 文 → `tr_03`), `tr_03/04/07/09/11` treasures; realm drops on first kills / elites (`realm.flags.fk_*`).
- **Route build (47)**: chunk `route:wanjian` — the 萬劍碑 stele at (117.6, 34.2).

### realms STEP 5 addendum (仙道: T4–T7, 靈氣, flight on 靈力; spec `docs/modules/realms.md` §6, §11 STEP 5, §15 STEP 5)

- **XX.realm (62)** adds: `absorbStones()` → `{ok, msg}` (20 靈石 → `E(P_eff)·0.8` immortal 修為, ≥ 2 s apart, needs 煉氣+);
  `nichong()` (seconds of 靈氣逆衝 left), `washCd()` (洗靈池 cooldown), `nearPool()`, `pool` / `spring` (`{x, z, r}` of 洗靈池 and 靈泉),
  `lingRate()` (靈氣 修為/s while meditating here), `lingConc()` (spot concentration: 洗靈池 2, 寒潭/鎮妖塔 1.5, sect 1.2, town .5, else 1),
  `rootInfo()` (`{pts, mult, name}` from `XX.hero.rootGrade()`), `physique()` (fate 體質 bonus, cap 10), `jyNames`.
  `can('T4', {wash, quan, fruit, pill})` — each 機緣 defaults to on when available (pass `false` to leave it out); `can('T5'..'T7', {pill})`
  sets `noPill` / `reqPill` and `why = '丹藥未得・後續版本開放'` while the required pill is missing. `attempt()` takes the same options.
- **Events**: `immortal(1)` after a T4 success (after `breakthrough('T4', true)`), when `XX.flags.flight` turns on for joined players.
- **Flight**: `XX.flags.flight = joined && hasImmortal()` (87 at load / `begin()` / `onJoined`; 62 after T4). 50-player drains
  `PL.sp` / `PL.spMax` / `spRegen` when `PL.spMax > 0`, else the old `mp` path.
- **85**: `joinSect()` no longer sets flight; non-immortal joiners get `pill_04` + 心法 `yinqi`. New item `lingquan` (kind `brk`);
  `pill_05..pill_10` exist as items (names from `DB.breakPills`) for `debug.give`. 紫檀線香 `it_44` also clears 逆衝.
- **47**: chunk `route:xiling` — 洗靈池 at (22, 14) on the sect terrace (rim, water disc, kerb stones, small stele; one
  collider circle + one box). 62 registers the interactables `rl_pool` (r 4.6, opens the 境界 panel) and `rl_spring` at (-63, 158).
- **Debug**: `XX.debug.give(id, n)` falls back to bag items when `id` is not a skill (e.g. `give('pill_05')`).
- The realm tick is wrapped in try/catch and disables itself after 50 errors (RC-13).

### realms review-fix addendum (final integration, spec `docs/modules/realms.md` §16)

- **XX.realm (62)**:
  - `can(id, o)` adds `hint` (T1–T3 with a chance < 50 %: 「再練幾級、多攢內力，成功率更高」 …) and, for T4, `jyK` (the 靈根
    multiplier applied to every 機緣 and to the 開脈通玄靈丹: 雜 .45, 真 .8, 地 .95, 異 1.05, 天 1.15, unknown .8). `jy[].bonus` and
    `pill.bonus` are the already-scaled values.
  - A failed T1–T3 never drops below level 10 of the realm (T5–T7: below their gate level); `applyFail` → `{lost, from, to, xp0, gate}`
    (`lost` may be 0 at the gate).
  - `lifespan()` = martial base + immortal bonus (additive, §16 F1). `meters()` adds `capTop` (the realm's top 內力 cap), `over`
    (內力 above the current cap), `lifeM`, `lifeI`, `lifeIName`, `nichong`, `site` (meditation site multiplier), `medBoost`
    (青蓮道心 seconds left).
  - `hareXp()` is stateful (meadow fatigue, `state().flags.hH`, saved); call it once per hare killed (70 does).
  - `taskXp(base)` = `base + 3·lv` for a 凡人 (was `+ 4·lv`).
  - `setFocus(f)` marks the choice (`flags.fc`); the default focus after 引氣入體, migration and 跳過序章 is `'m'`.
  - Kills (`gain(n, 'kill'|'boss'|'rival')`) temper the 氣海 from 先天 on: +0.6 % 氣海 per equal-power kill, then +0.4 % 化液
    (先天 ≥ 10), at most 4 kills' worth per kill.
  - Load: a `player` v2 save without `realm` is rebuilt by `rebuildV2` (never migrated as an old global level); during a migration
    `realm` is written before `player` (one flush).
- **XX.townLife (85)**: the `town` save adds `pt` (play seconds), `paidT` (start of each giver's 20-minute pay window) and `gn`
  (gather-node seconds left; restored on load, so a reload no longer refills the 24 nodes). `paid[giver]` counts paid hand-ins in the
  current window: 凡人 4, 後天+ 2 (an inn sleep no longer resets it). `newDay()` only resets the shop stock.
- **60-combat**: melee weapon arts (`jw_*`, tags `weapon` / `sword_intent`) carry the 意 too — `skillRange` adds `yi.range`,
  `arc_cone` adds `yi.cone`, and 0.14 s after the art fires `yiArt()` releases the same 意 strike as the 3rd basic swing (劍氣 line /
  刀意 armour break / 拳罡 ring + echo). The first 意 release of a fight (≥ 10 s apart) floats 「劍意／刀意／拳意」.
  `yi.skill` = 1 + .06·band (was .03); 拳意 echo from band 1.
- **80-hud**: the 境界 column shows 「下一重境界：…（條件 n/m・成功率 x%）〔前往〕」 under the 修為 bar (`data-a="goto"` scrolls to the
  card); on wide screens each sheet column scrolls on its own. A new breakthrough-result banner (衝關失敗 / 引氣未成 / 引氣入體 / 突破・…)
  drops stale queued result banners and cuts a running realm cinematic.
- **87 / 70 tuning**: rivals L1–L9 `p` 4.6–7.4, `RT.lowHp .08`, `RT.exp 1.8`; 白額山君 `expMul .78`; `pill_04` bonus 18 (gen-data).

## Addendum — FSR 1.0 spatial upscaling (`升頻`, engine hook `[XX fsr]`)

- **What**: game mode only (`XXG()`); `#dev` never touches it. `XX.fsr.set('off'|'quality'|'balanced'|'perf')` → internal/output ratio
  1 / .77 / .67 / .5. `XX.fsr.get()`, `XX.fsr.state()` → `{mode,k,on,bad,why,w,h,ow,oh,sharp}` (w×h internal, ow×oh = canvas),
  `XX.fsr.setSharp(stops)` (RCAS, default .7 stops; was .25 — lowered after review: grain in dark flat areas). HUD: 升頻 row under 畫質 in the pause menu and on the title screen; persisted as
  `settings.fsr` (`quality`|`balanced`|`perf`; absent = off), re-applied in `hudInit` (also on software GL).
- **Render path** (`render()` in `src/engine.html`): when `FSR.on`, `w,h = FSR.w,FSR.h` (internal) and framebuffer 0 is redirected to
  `FSR.fb` (an RGBA8 texture target) for the frame by wrapping `gl.bindFramebuffer(t, null)`, so every pass that "draws to the canvas"
  after the MSAA resolve (water, mist particles, XX_afterResolve / XX_drawFxLate / XX_post incl. the atmo bloom + grade, XX_overlay,
  `XX.grabScreen`) works unchanged at the internal size. At the end `fsrPresent()` runs EASU (FSR.fb → native RGBA8 `FSR.mtex`) and RCAS
  (→ the real canvas, alpha = 1): the final tonemapped/graded LDR image, gamma space, as FSR 1 expects. The redirect is installed only inside
  `render()` and removed (exact previous `bindFramebuffer` restored) in `fsrPresent`. 關 = `FSR.on === false`: no wrapper, no target, no pass.
- **Sizes**: use `rndW()` / `rndH()` (internal size, = `canvas.width/height` when off) for anything that maps to the 3D render
  (gl_FragCoord → UV uniforms, outline width, grab texture, viewport resets). `canvas.width/height` is the native output.
  Output density = `min(dpr, 1.5 touch / 2)` capped to ~8.7 Mpx; internal = output × ratio, limited by `PX_BUDGET[tier]` (the budget caps the
  INTERNAL pixel count; if that would push the ratio below .4 the output density shrinks instead), × `AQ.scale` (governor rungs R2…R7 and the
  manual 算繪解析度), never above the chosen ratio, floored at 30 % of the output; the internal size is additionally capped to what 關 would render at the tier (so 品質 never costs more pixels than 關), and the aspect is derived from the output (h = w·oh/ow). The internal and native targets are (re)created independently (`fsrFreeI/fsrFreeO`). So 畫質「自動」lowers the internal resolution further
  before it drops a tier and never raises it past the chosen mode.
- **Failure**: no render target / shader error / present exception → `FSR.bad = true`, `xxErr('fsr')`, back to the plain path next frame
  (the HUD row then shows 關 — `curF()` reads `XX.fsr.get()`, so API calls and the seg stay in sync — and the readout 「升頻不可用」); choosing a mode again retries.
- Credit: EASU/RCAS are a port of AMD FidelityFX FSR 1.0 (`ffx_fsr1.h`, MIT, © 2021 AMD) using `texelFetch` instead of `textureGather`;
  the licence notice is kept in the source. Deviation: the EASU dering min/max uses the four nearest taps (f g j k).

## Addendum — HDR scene, film chain, stone field, GPU motes (engine update 951d8c5..48b3f86)

- **HDR scene** (`ensureSceneFB`, `[XX atmo]`): in game mode with `XX.atmo.wantHDR()` (post + film on, tier high/ultra; a governor-driven
  tier change only applies after 3–4 s of hysteresis) and `EXT_color_buffer_float`, the MSAA target `SF.ms`, the resolve `SF.ct`, the bloom RTs
  and the composite `SF.frame`/`SF.color` are RGBA16F. Order: opaque → `SF.res` (`SF.ct`/`SF.dt`) → water/mist/late FX drawn into `SF.frame` →
  `atmoPost` (13-tap bloom, DoF around the player, contact shading, ACES, grade/dither; NaN/Inf-sanitised) → framebuffer 0, which FSR redirects to
  `FSR.fb` → EASU → RCAS. `XX.atmo.isHDR()` = `SF.hdr`. Any failure sets `SF.failedHDR` (RGBA8 path; cleared again by `XX.atmo.set({film|post|enabled})`).
- **Texture units 14/15**: `setCommon` binds the baked **stone field** (512² RGBA8, `uMineral`, sampler on unit 14) for terrain/rock/arch programs
  when `uStone>0`; the grade pass binds `SF.dt`/`SF.ct` on 14/15 and unbinds them. `uStone` = 0 low (or governor rung ≥3: neutral value, no fetch,
  no bake), 1 med (coarse layer), 2 high/ultra. `uSurface` (shared GGX/skin/silk BRDF, `XX_SURFACE_FS`) = 1 only on high/ultra with rung <2.
- **Water**: `uSSRSteps` (screen-space reflection march, 10 high / 18 ultra, 0 otherwise or when the camera is under water), `uSwell` (secondary swell
  in `waveHD`; the CPU `waterH` does not include it, ≈3 cm difference).
- **`XX.atmo.weather(mode[,snap])`**: `'auto'|'clear'|'cloudy'|'fog'` (auto = 6-minute cycle independent of `S.tod`); `XX.atmo.set({film,dof,contact})`.
  Pause-menu settings keys: `weather`, `film`, `dof` (additive in the settings object).
- **`XX.gpuFx.status() → {backend,reason,drawn,active}`** (`src/xx/65-gpu-fx.js`): combat motes on `skillCast`/`enemyHit`. 'WebGPU' backend = one startup
  compute pass baking 3 families × 48 steps × 256 paths into a 256×144 RGBA32F atlas, read back once and uploaded; otherwise an analytic vertex path
  (no readbacks). Skipped on the low tier. Uses texture unit 7 only transiently.
