# HUD & UI — `src/xx/80-hud.js`

Whole 2D layer (DOM/CSS + one overlay canvas) in 水墨＋鎏金 style. Owns nothing else; every call into
other modules is guarded (`XX.combat`, `XX.DB`, `XX.world`, `XX.enemySys` may be missing).

## Screens / widgets

| Thing | Element | Notes |
|---|---|---|
| Title screen | `#xhTitle` | Over live 3D vista (slow camera orbit). 開始修行 / 繼續修行 (only with save) / 操作說明 / 畫質. Module ends with `XX.setState('title')`. |
| Player frame | `#xhPF` | Realm tablet of the primary track, sub-stage, level *inside the realm* (「12 級」), a small second line for the other track (「仙・煉氣 3 級」), 氣血, martial bar 體力/內力, thin 靈力 bar (only with 引氣入體), gold 修為 line (「修為 43%」 / 「修為圓滿」). realms.md §8.1. |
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
| 角色 (B) | `#xhSheet` | Column 1 = the 境界 panel (realms.md §8.2): primary track + 修為, other track, 修持 meters (內力 口, 心法, 先天真氣, 氣海, 武道真意, 兵器熟練, 丹田靈力, 四肢百骸, 壽元, 內息紊亂), two ladders with per-realm ranges, breakthrough card (checklist, chance + 明細, pill, reason), 主修 radio. Rebuilt at 2 Hz while open only when its html changes. Columns 2–3: six attributes +/- with preview, derived stats, 洗點重修. |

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


## Realm labels (realms.md STEP 3)

No global level is shown anywhere. Enemy plates / target frame / boss bar: 「竹靈　後天 5 級」 (`XX.realm.label`); 野兔 and 木人樁 show no level. Zone banner and big-map labels: `XX.realm.zoneText(lv0, lv1)`. Skill book: node 「境界未至」, detail 「修習條件：後天境 18 級」 (`sk.req.text`), ascend 「煉氣十級蛻變」. The `book` hint fires at 凡人 2 / any later realm or > 3 skill points.


## Realms STEP 5 (dual track)

- 境界 panel, 仙道 card: before 煉氣 the T4 card 「仙道・引氣入體」 lists the requirements, 機緣 checkboxes
  (`data-a="jy" data-k="wash|quan|fruit|pill"`; each defaults to on when held / available), 靈根 line, chance + 明細, the
  failure note (no 修為 loss, 逆衝 2 min) and the button. From 煉氣 on, T5–T7 cards show 輔丹 (`data-a="brkpillI"`) and,
  while the required pill is missing, chance 「—」 with 「丹藥未得・後續版本開放」.
- F at the 洗靈池 (`rl_pool`) opens the sheet on the 境界 column. Buff list adds 「靈氣逆衝」.
- Banners: T4 ok 「引氣入體」, T4 fail 「引氣未成」; T5–T7 ok subtitles per realms.md §8.4.

## Realms review fixes (2026-12-17)
- 境界 column: `nextLine()` prints 「下一重境界：<target>（<gate>・條件 n/m・成功率 x%）〔前往〕」 under the 修為 bar; 〔前往〕
  (`data-a="goto"`) scrolls the breakthrough card into view. At ≥ 1001 px the three sheet columns scroll independently.
- 修持 rows: 內力 never prints a 0 or smaller denominator (`min(N, cap) / cap` + 「溢 N」 note, or 「凡人境十級後方可續練」);
  壽元 shows the parts 「（武道 150・煉氣期 +42）」; 「打坐」 row (site ×1.2 / 青蓮道心 ×1.5); 「靈氣逆衝 m:ss」 next to 內息紊亂.
- 主修 radios list the split per kill (武 100% / 武 50%・仙 50% / 仙 100%); default 武道為主.
- Breakthrough card: `c.hint` line under the chance; failure footers mention the gate floor.
- Banners: a breakthrough-result banner (`衝關失敗|引氣未成|引氣入體` or 突破・…) removes queued result / 修為精進 banners and ends a
  running realm cinematic.

## Pause-menu graphics rows (engine update)

Under 畫質: 天色 (preset), **天氣** (`weather`: 流轉 auto / 晴朗 / 多雲 / 山霧 → `XX.atmo.weather`), 柔光後製 (`post`), **電影色調** (`film`, 開/關),
**景深** (`dof`: 關/自然/人像). All persisted in the settings object (`weather`, `film`, `dof`; absent = defaults, old saves load unchanged) and
re-applied in `hudInit`. The `.xh-qinfo` line shows 目前畫質 (+ HDR / WebGPU 粒子 when not upscaling; with 升頻 on it is the short upscale line only).

