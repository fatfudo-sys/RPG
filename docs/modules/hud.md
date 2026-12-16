# HUD & UI — `src/xx/80-hud.js`

Whole 2D layer (DOM/CSS + one overlay canvas) in 水墨＋鎏金 style. Owns nothing else; every call into
other modules is guarded (`XX.combat`, `XX.DB`, `XX.world`, `XX.enemySys` may be missing).

## Screens / widgets

| Thing | Element | Notes |
|---|---|---|
| Title screen | `#xhTitle` | Over live 3D vista (slow camera orbit). 開始修行 / 繼續修行 (only with save) / 操作說明 / 畫質. Module ends with `XX.setState('title')`. |
| Player frame | `#xhPF` | Realm tablet, sub-realm, level, 氣血, 內力/靈力 (name follows resource), gold exp line. |
| Buff / status chips | `#xhBuffs` | From `player.buffs` / `player.statuses`, timers + stacks. |
| Skill bar | `#xhSB` | dodge + melee/ranged/buff + passive; procedural jade-seal icons, conic cooldown sweep, cost, insufficient state, key labels, press flash, tooltips. On touch it becomes a thumb cluster around the engine 攻 button. |
| Target card / boss bar | `#xhTg`, `#xhBoss` | Replace the engine `#tgCard` (hidden). Boss bar from `bossStart/bossPhase/bossEnd` or `XX.enemySys.boss`. |
| World bars + damage numbers | `#xhCv` canvas | One 2D canvas, pooled floats, no DOM per enemy. |
| Minimap / big map | `#xhMap`, map panel (M) | 1024² ink-wash layer baked once from `hAt`/`waterH`/`XX.world`. |
| Zone banner, level-up, realm cinematic | `#xhMid` | Ink wipe banner (queue); gold variant for level-up; full cinematic for realm breakthrough. |
| Toasts, prompt, onboarding hints | `#xhTop`, `#xhPrompt`, `#xhHint` | Hints are skippable (「不再提示」) and persisted. |
| Death screen | `#xhDead` | 「道消」, button 回宗門復活 → `XX.combat.respawn()`. HUD sets `XX.combat.autoRespawn=false`. |
| Pause menu | Esc / ☰ | 繼續 / 技能書 / 角色 / 操作說明 / 畫質 / 音效 / 提示 / 回標題 (confirm). |
| 技能書 (K) | `#xhBook` | 14 faction tabs, 4 slot columns x 5 tiers, prerequisite links, locked/learnable/learned/equipped, detail pane with numbers, 學習/升階/裝備/卸下, synergies. |
| 角色 (B) | `#xhSheet` | Six attributes +/- with pending allocation and live derived preview, realm ladder, exp, 洗點重修. |

Panels set `XX.state='paused'`, close with Esc, and stop pointer/click/wheel propagation.

## Public API

```js
XX.ui.toast(msg)                                  // deduped, max 4 visible
XX.ui.floatText(x, y, z, text, color, size, opts) // world-space number; text starting with '✦' = crit style
XX.ui.banner(title, sub, kind)                    // kind: '' ink | 'gold' | 'cin' (boss). '突破・X' -> realm cinematic; sub containing 'Lv.' -> gold
XX.ui.realmBanner(name, sub)                      // breakthrough cinematic
XX.ui.zoneBanner(zone)                            // {name, kind, ...}
XX.ui.prompt(text, key)                           // text falsy = hide; key false = no key cap; tappable on touch (presses 'interact')
XX.ui.open(name)                                  // 'book' | 'sheet' | 'pause' | 'map' | 'help'
XX.ui.close()
XX.ui.isOpen()                                    // name or null
XX.ui.confirm(msg, yesLabel, cb)
XX.ui.skillIcon(skillOrId, px = 112)              // -> dataURL (cached)
XX.ui.showTip(html, x, y) / XX.ui.hideTip()
XX.ui.cards(list, done)                           // [route] letterbox + calligraphy cards (2.4 s each); Esc skips the cards, done() always runs

XX.hud.tune       // knobs below
XX.hud.settings   // {quality, sfx, hints, tut} persisted in save key 'settings'
XX.hud.hints      // onboarding hint table
XX.hud.start(isNew)   // leave the title screen
XX.hud.refresh()      // force full HUD/panel redraw
XX.hud.rebuildMap()   // re-bake the map layer after world changes
XX.hud.float.live     // number of live float texts
```

The engine global `toast()` is rebound to `XX.ui.toast` (engine noise such as glTF/lock messages is filtered).
`body[data-xs]` mirrors `XX.state`; `body.xh-modal` is set while a panel is open.

Events consumed: `state, escape, enterZone, levelup, realm, playerDead, respawn, statsChanged, skillCast,
castFail, dodge, jump, doubleJump, flyStart, bossStart, bossPhase, bossEnd`, rivalBoss, rivalBossEnd`.
[route] `#xhStep`: the 千級天梯 step counter (top centre, from `XX.route.life.hud()` at ≤ 10 Hz: Chinese numerals, landing
name, 0–1000 bar with 10 landing ticks, gold when cleared; hidden while the boss bar shows). Rival plates read
`title・name  N級`. Zone kind `trial` → 「登仙試煉・競者攔路」.
Actions bound: `skillBook`, `sheet`, `map` (states play + paused). `XX.autoPause` is set to `false`
(HUD owns Esc).

## Tuning knobs (`XX.hud.tune`)

`barRange 46` (m, enemy bar draw distance), `barMax 40`, `floatMax 72`, `floatLife 1.05`,
`mapRange 95` (m, minimap radius), `mapHz 10`, `toastLife 2.8`, `bannerLife 2.9`, `realmLife 4.6`,
`titleOrbit .035`, `titlePitch -.07`, `titleDist 10.5`.

## Verified (software renderer, `tools/shot.mjs`)

- Build clean; all runs "OK — no errors", loop alive, `XX.errors` 0.
- 1280x720: title, HUD in combat (frame, buffs, target card, lock, cooldowns, bars, crit/normal numbers),
  zone banner, level-up gold banner, realm cinematic, boss bar with phase pips, book (tree + detail),
  sheet, pause, help, big map, death screen + revive.
- 390x844 portrait (`?pad=1`): title, HUD, book (tabs row + bottom-sheet detail), sheet, pause, map, prompt.
- 844x390 landscape: title, HUD, book (scrolling tree), sheet.
- Logic via eval: learn (skill points 16→15), rank up, equip; attribute allocation with preview
  (statPts 40→31, hpMax 1613→1733); Esc toggling; death → revive (hp full, state play);
  回標題 → title with 繼續修行 visible → continue → play; `'突破・X'` banner routes to cinematic.
- Stress: 44 enemies, 59 live float texts, no errors.

## Known gaps

- Frame rate on a real GPU was not measured (the test host renders at about 1 fps); the design avoids
  per-frame layout (change-only DOM writes, transform-only animation, one canvas) but is unprofiled.
- 960x540 desktop was not screenshot-checked separately (the 1280 layout and the ≤1100/≤900 media
  queries cover it, unverified).
- Onboarding hint progression past the first two hints was not walked through end to end.
- The test host has only WenQuanYi/Unifont; serif/kai CJK font stacks fall back there, so real-device
  typography was not seen. Vertical text uses per-character spans because `writing-mode` rendered badly
  on the host.
- Toasts appear at the top of an open panel and can briefly cover its title.
- In phone landscape the onboarding hint is hidden while a banner shows (space conflict).
- Uses CSS `:has()` for three overlap rules (Chrome 105+, Safari 15.4+); older browsers only lose those
  hide-on-overlap niceties.
- Attribute "−" only removes pending (unconfirmed) points; confirmed points need 洗點重修.

## Requests to other modules

- **combat / data docs**: `XX.DB.faction` is an object map, not a function as `combat.md` implies
  (HUD handles both).
- **combat**: no negative `allocateStat`; a per-point refund would let the sheet offer a real "−".
- **combat**: crit float texts are detected by the '✦' prefix; a `{crit:true}` opt would be cleaner
  (`opts.crit` is already honoured).
- **player / core**: player position is not saved, so 繼續修行 resumes at the spawn point.
- **player**: the touch 坐 button calls `XX.press('meditate')`; confirm the action name.
- **core**: a camera-sensitivity / invert-Y setting hook would let the pause menu expose it.
- **enemies**: `enemy.elite` / `enemy.boss` flags and `def.element` are read when present for bar styling.
- **enemies / route** (route review fixes): the target frame's chip shows `entity.chip` when set (rivals 「競者」 / 「天驕」,
  林岫 「比武」), else 「精英」 for `elite`. While the boss bar is up, a non-boss target frame is hidden and `#xhMid` carries
  `.boss`, which drops banners 12 vh so they do not overlap the boss bar.
