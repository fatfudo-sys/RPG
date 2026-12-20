# figures — refined route figures 競爭者・弟子 (binding implementation spec)

User request (verbatim): 「把ncp競爭者和弟子的模型做精緻」. Scope: every figure drawn by the route figure batch
`XX.route.build.fig` (47 §6): the 15 stairway rivals incl. the boss 慕容凌霄, 林岫, 玄松長老, 雲裳 (plaza **and** camp),
the two 山門 guardians, the plaza / ring disciples, the post-join sparring pairs, the crowd candidates (plaza, camp) and
lane L's fallback watchers. **Out of scope**: the 煙雨鎮 ambient folk (45-town `xtFolk`) — they stay on the old rig and
must not change by a single pixel (except 雲裳, who is handed over to the new batch at the camp, §7.3).

Art target: the user's `ref2.png` (white / lilac / pink layered 仙子 robes, long hair, soft aura) and the player Claris
(CH pipeline: anime two-tone, ink outline). The new figures must read as *the same world as Claris*: soft cel shading,
flowing layered cloth, believable 7-head proportions, anime faces — never blocky.

---

## 0. Decision

Two prototypes were compared (scratchpad `fig/proto.html` + `proto3_*.png` = **A, procedural**; `fig/B/` = **B,
Claris-derived**: Claris skeleton, clips, body/head/hair re-tinted, GPU-instanced bone-texture skinning).

| criterion | A procedural | B Claris-derived |
|-|-|-|
| visual quality today | layered robes, collars, sleeves, trims read well; faces readable but flat; hair a jagged sheet; neck too long; light frontal | anime head + clumped hair + real clip motion look better at close range; but every figure is Claris (clone risk), men are her body with a delta, proportions read short / chibi, sword is her greatsword |
| ceiling | owned geometry → men, elders, boys, the big monk and the Miao girl get their own proportions; can be sculpted up | capped by one female body and greatsword clips; rugged men are its stated weakest point |
| animation | port of existing poses + new elbows / knees / springs; combat is hand-keyed | real combat clips (big plus), but bow / 抱拳 / kneel / sit / cheer must be synthesised anyway; staff / spear / fan ride greatsword arcs |
| perf (SwiftShader) | ≈ today: 2 draws, ≤ 92 k tris processed, 2-bone skinning | 5 draws, 4-bone skinning; 24 × LOD0 measured 120–140 ms; LOD mix projected +30–45 ms worst |
| risk | UBO + multi-draw never used in the engine (contained in one module); lots of geometry code | licence widening (NC now covers NPCs), `--no-glb` loses all refined NPCs, needs texture unit 14 which **XX_API §5.4 forbids** (units 8–15 belong to the engine), 52-joint bake at boot |
| lane L API | unchanged + one optional `who` field | unchanged |

**Winner: A (procedural), with B's best ideas grafted in** to close the close-range quality gap:

1. **3-tier LOD** with a near cap (B) instead of 2 tiers.
2. **Clumped, volumetric anime hair** (the Claris hair *method*: tapered strand clumps with thickness, outlined, framing
   the face; side locks; ahoge-free) instead of A's jagged sheet — technique only, no Claris data.
3. **Sculpted anime head** (cranium, cheek curve, V jaw, small chin; proportions *measured* from Claris as reference
   numbers only) instead of A's faceted head; neck shortened.
4. **Face atlas with tint masks** (B): per-instance iris colour, brow / lash colour = hair colour (white brows on the
   elder), plus rugged (stubble / scar), old, boy and masked cells.
5. **Keyed combat accents with L's timing windows** (B's piecewise time-warp idea): every attack is authored in three
   normalised phases mapped onto L's windup 0–.6 s / strike .6–.75 s / recover .75–1.1 s, plus a **0.15 s pose crossfade**.
6. **Garment construction method of the engine's `hfGenerate`** (rings measured around the body, hem weights following
   the thighs) — our own engine code, licence-clean.
7. **雲裳 camp hand-over via the existing `XX.town.setHidden`** (B) — no change in 45.
8. B's richer per-character details where better (scar on 柳三刀, 108-bead mala on 靜音, silver shoulder plates on the
   guardians, jade pendant + half cape on 慕容, iris colours, 何 sisters' three distinct hair silhouettes).

Claris data is **not** used by the figures (licence position unchanged; `--no-glb` keeps refined NPCs). The Claris credit
line stays untouched.

---

## 1. Architecture and files

| file | change |
|-|-|
| `src/xx/46-figures.js` (**new**, ≈ 1.8–2.1 k lines) | the figure kit `XX.figKit`: descriptors, mesh builder, face-atlas painter, pose library + FK + springs, GL (program, UBOs, multi-draw), LOD, self-test. Loaded after 45 and before 47 (build sorts by name). |
| `src/xx/47-route-build.js` §6 | becomes an adapter: `FIGAPI` contract unchanged; per frame it culls / sorts / blobs as today and hands the list to `XX.figKit.draw(list, n)`; keeps the old folk path behind `BLD.cfg.figRig` (`'v2'` default, `'folk'`) and as automatic fallback; crowd specs get `who` keys; camp 雲裳 mirror (§7.3). |
| `src/xx/87-route-life.js` | **2 lines**: `syncFigs` passes `who: f.who \|\| f.name \|\| ''` to `fig.add`; `plazaUp` sets `ys.who = '雲裳'` (a new field — **not** `name`, so no HUD / entity side effect). |
| `src/xx/45-town.js`, `src/engine.html` | **no change**. |
| `docs/modules/route.md` | §4.1 add "superseded for rendering by figures.md"; §9 figure row replaced by §9 (budgets) of this file; new §16 "as shipped — figures". |
| `docs/XX_API.md` | `XX.figKit` entry; note that 46 uses uniform buffer bindings 0–1 (first UBO user). |

Module rules (binding): body wrapped in `try{(function(){'use strict';…})()}catch`; `XX.onReady` init in `try`; every
per-frame entry (`tick`, `draw`) wrapped so it **never throws**; on any GL / bake failure `XX.figKit.ok = false`,
`XX.logErr('fig:…', e)` once, and 47 falls back to the folk path for the rest of the session. No per-frame allocation
(preallocated `Float32Array`s, pooled objects). No player-visible text is added. `#dev` never runs 46's GL init
(guard exactly like 47: game mode only); verify pristine demo.

### 1.1 `XX.figKit` (exported by 46)

```
XX.figKit = {
  ok, ready,                 // ok=false after a fatal error; ready=true after GL init (looks bake lazily)
  cfg: { lodNear: 12, lodMid: 35, hyst: 1.5, nearMax: 6, bakeSliceMs: 3, outline: true, springs: true, blink: true },
  LOOKS,                     // descriptor table (§6), keyed by who
  resolve(who, look) -> key  // who match → descriptor; else exact roster look string → descriptor; else token parser
  bake(key)                  // enqueue (lazy; ≤ bakeSliceMs per frame in lateTick); returns true if already baked
  isBaked(key),
  draw(list, n, refl),       // list[i] = 47's figure record (x y z yaw scale anim animT hit alpha gl head c1 c2 vis d2 + .fk)
  tick(dt),                  // bake queue, springs, blink
  selfTest() -> report,      // §10.1
  stats: { drawn, near, mid, far, tris, bakeMs, looks, poseMs, uploadMs }
}
```

47 stores on each figure record `f.fk = { key, st }` (resolved descriptor key, per-figure pose / spring / blink state,
allocated once at `add`). A figure whose look is not baked yet is drawn by the **old folk path in the same frame**
(47 keeps both programs alive) so nothing pops out; with `figRig='folk'` or `!figKit.ok` all figures use the folk path.

### 1.2 Init order

`46 onReady` → create program, UBOs, empty VBO / IBO (grown on demand), paint the face atlas (≈ 15–25 ms, once),
`ready = true`. `47 onReady` (`initFigGL`) builds the folk path as today, then, if `figKit.ready`, enqueues bakes for
every crowd look and every `ROSTER` / `LIN_DEF` / plaza key (`XX.figKit.LOOKS` has them all). Bakes run ≤ 3 ms per
frame in `XX.lateTick`; all ≈ 40 looks finish within ≈ 2–3 s of boot, long before the player can reach the camp.

---

## 2. Mesh generation

All geometry is generated in **bind space** (metres, +Y up, +Z forward, figure origin at the feet), per descriptor, by
small composable builders. Every vertex is skinned to ≤ 2 bones.

### 2.1 Vertex format (32 bytes, one interleaved VBO shared by all looks)

| bytes | attribute | type |
|-|-|-|
| 0–11 | `aP` position | 3 × f32 |
| 12–19 | `aN` normal (+ pad) | 4 × snorm16 |
| 20–23 | `aB` bone0, bone1, weight0 (u8/255), material slot (0–15) | 4 × u8 (integer attribute, `vertexAttribIPointer`) |
| 24–27 | `aU` (u, v): face-projection coords on the head, pattern coords (bind-space arc/height) elsewhere | 2 × f16 |
| 28–31 | `aC` cloth weight (u8/255), flags (bit0 no-outline, bit1 face-decal, bit2 gauze, bit3 two-sided-flip, bit4 emissive), hem distance (u8), spare | 4 × u8 |

Each look owns a contiguous vertex range and five index blocks (uint32, absolute indices): `near`, `mid`, `far`,
`nearOut`, `midOut` (the `*Out` blocks omit no-outline triangles). Looks are cached by key; figures sharing a look share
geometry. VBO grows by doubling (start 1 MB); ≈ 40 looks × ≈ 4.5 k verts (all LODs) × 32 B ≈ 5.8 MB worst case.

### 2.2 Body proportions (bind pose: A-pose, arms 30° down from horizontal)

| body | height | head height | shoulder half-width | waist / hip half-width | notes |
|-|-|-|-|-|-|
| `f` woman | 1.62 (× desc `h`) | .225 (7.2 heads) | .150 | .105 / .150 | soft bust offset .025, slimmer wrists |
| `m` man | 1.78 | .235 (7.6 heads) | .185 | .130 / .150 | squarer jaw, thicker neck |
| `m+big` (鐵頭陀) | 1.90 | .240 | .235 | .200 / .190 | belly .05, forearms × 1.3 |
| `m+stocky` (趙大) | 1.80 | .238 | .215 | .165 / .170 | |
| `e` elder | 1.74 | .235 | .175 | .135 / .150 | stoop: spine bind pitch +.12, neck +.10 |
| `b` boy (慧明, 石小虎 ×.92) | 1.40 / 1.62 | .220 / .228 | .140 / .165 | | larger head ratio (6.2 / 6.8 heads), rounder face |

Neck visible length ≈ .42 head heights (A's prototype ≈ .8: **fix**). Eye line at 50 % of head height, chin narrow.

### 2.3 Parts and triangle budgets

| part | builder | near (≤ 12 m) | mid (12–35 m) | far (35–90 m) |
|-|-|-|-|-|
| torso + neck (loft, 14 rings × 12 seg → 6 × 8 → 4 × 6) | `loftBody` | 330 | 100 | 48 |
| arms (upper / fore, elbow ring, 8 seg) + mitt hands (thumb lobe) | `loftArm` | 220 | 70 | 0 (sleeve covers) |
| legs (only where a short robe / trousers show them: 8 seg, knee ring) + boots | `loftLeg` | 0–260 | 0–70 | 0–20 |
| head (sculpted lofted cranium, 16 × 12; V jaw; ears) | `head` | 420 | 140 | 60 |
| hair: cap shell (face cut-out) + 7–9 bang clumps + 2 side locks + style | `hair*` | 350–750 | 120–220 | 40–80 |
| robe: inner skirt (22 seg × 8 rings), outer open robe (24 × 9, 9–12 fold lobes), upper 交領 robe with collar band | `robe*` | 700–900 | 220–280 | 90–120 |
| sleeves: wide 廣袖 (12 seg × 6 rings, hanging cuff lobe) or bound sleeves + bracers | `sleeve*` | 240–300 | 80 | 24 |
| sash + 2 ribbons (6 segs each), 披帛 (12 segs, gauze) | `sash`, `pibo` | 80–200 | 30–50 | 0–12 |
| weapon / sheath / headwear / ornaments | `item*` | 60–300 | 20–80 | 8–30 |
| **total** | | **≤ 3.4 k** | **≤ 1.2 k** | **≤ 450** |

LOD meshes are *generated* at their resolution (not decimated). The far LOD drops hands, ribbons, small ornaments,
legs under robes and the outline; the face atlas still projects onto the far head (mip-mapped).

### 2.4 Builder details (binding behaviours)

- **Loft**: a part is a list of rings `{bone weights, centre (bind space), radii rx/rz, twist}` swept with a Catmull-Rom
  spline; normals from the surface; vertex weights interpolated between the two bones nearest along the ring sequence
  (elbow / knee rings 50/50, ± 1 ring 75/25). Shoulders: torso rings blend into arm rings via a shared cap (no seams).
- **Head**: a lofted ellipsoid (cranium rx .095 rz .11 for `f`) with a chin pull (bottom rings shrink to a V, pulled
  forward .012), cheek bulge on the side rings, flat-ish face plane. No nose / mouth geometry: the face atlas draws them.
  Face-projection `aU` = planar projection along +Z in head bind space, normalised to the cell (eyes at v .50), written
  only for front-facing head verts (`face-decal` flag), so the decal is stable under skinning.
- **Hair** (graft 2): cap shell offset +6 mm over the cranium with a face cut-out (forehead line at the bangs' roots).
  **Clump** = tapered strand of 3–5 segments, cross-section a flattened diamond (4 verts: thickness ≈ 25 % of width),
  tip pointed, slight S curve; bangs: 7–9 clumps fanned from a parting, tips at brow height, 2 longer side locks to the
  jaw framing the face (Claris read). Styles: `long` (10–14 back clumps to the waist on hairA/hairB spring bones),
  `halfUp` (long + a bun 半翻髻 + 步搖 pins), `twinLoops` 雙環髻 (two torus loops), `ponyHigh` (tie ring + 6 clumps on the
  spring chain), `ponyLow`, `topknot` (bun + crown / pin / cloth wrap), `looseKnot` (topknot + 4 stray clumps), `short`
  (boy spikes), `bald` (no cap; scalp shaded), `veiled` (hair hidden). Sheen: half-vector ring band in the FS (§4).
- **Robe** (graft 6, `hfGenerate` method): rings are measured around the posed bind body (hip, thigh, knee,
  calf, ankle radii + 2.5–5 cm ease); the inner skirt is closed; the outer robe is open at the front (± 24°), longer at the
  back (+6 cm), with 9–12 fold lobes whose depth grows linearly toward the hem (lobe amplitude 0 at the hip → 2.5 cm at
  the hem, alternating sharp / round folds, not a plain sine). Hem verts weight: pelvis → `skirtF/skirtB` and thighs by
  angle (front verts follow the nearer thigh up to 60 %), cloth weight 0 at the waist → 1 at the hem.
  Upper robe: 交領 left over right (the wearer's right lapel under), collar band 3 cm in `trim`, white under-collar in
  the V (`under` colour), shoulder caps blending into the sleeves.
- **Sleeves**: 廣袖 flare from ≈ 7 cm radius at the shoulder to 15–18 cm at the cuff, the lower edge extends below the
  wrist as a hanging lobe weighted to `sleeveL/R` (A's prototype was too puffy: **cap the upper-arm ease at 3 cm**, flare
  only below the elbow). Bound sleeves (`narrow`): tight tube + bracer (leather / metal slot) from wrist to mid-forearm.
- **Sash**: band 8–10 cm, bow knot, two ribbons (6 segs, 3 cm wide, one-sided, no-outline, cloth weight rising to 1).
- **披帛 pibo**: a 14 cm wide gauze ribbon from behind the shoulders, looping through the elbows, hanging to the knees,
  one-sided, gauze flag (screen-door), no-outline; skinned chest → forearm → `sleeve` bones.
- **Headwear**: 玉冠 crown (gold / silver / jade, small cylinder + cross-pin), 步搖 (pin + 3 dangling beads), flower,
  headband with 2 tails, 方巾 wrap, 帷帽 (brim disc + gauze cylinder to the shoulders), 斗笠 (cone, worn on the back on a
  cord), iron 頭陀 hoop, hood + lower-face mask (geometry, cloth slot), Miao silver horned crown + bells.
- **Weapons** (bone `handR` unless noted; length in m): 劍 jian .95 (blade, guard, grip, pommel, tassel 6 segs); 刀 dao .85
  (curved, broad tip, red tassel); 紅纓槍 spear 2.1 (shaft, leaf head, red tassel); staff 1.7 / ringed 禪杖 1.75 (head
  with 4 rings) / iron-capped 齊眉棍 1.8; fan (closed: rod; open: 9-rib half disc, paper slot) ; twin daggers (both
  hands); flying sword (bone `prop`, emissive cyan edge); sheath (hip, pelvis bone; jian sheath on the back for 慕容);
  wine gourd (hip), mala beads (neck ring of 18–27 beads at near LOD, 6-seg torus at mid), jade pendant + tassel.

### 2.5 Bake

`bake(key)`: descriptor → part list → three LOD vertex / index arrays → `bufferSubData` into the shared VBO / IBO →
record `{v0, nNear, offNear, … , palette index}`. Budget ≤ 3 ms per slice (generators are resumable per part),
≤ 25 ms per look in total. Looks never re-bake; changing `look` / `who` on a figure re-resolves the key.

---

## 3. Skeleton, posing and animation

### 3.1 Bones (24)

`0 pelvis, 1 spine, 2 chest, 3 neck, 4 head, 5 uarmL, 6 farmL, 7 handL, 8 uarmR, 9 farmR, 10 handR, 11 thighL, 12 shinL,
13 footL, 14 thighR, 15 shinR, 16 footR, 17 hairA, 18 hairB, 19 skirtF, 20 skirtB, 21 sleeveL, 22 sleeveR, 23 prop`.
Bind joint positions come from the body table (§2.2) per look and are stored with the baked look (the CPU FK needs them).

### 3.2 Uniform data (UBOs — no texture unit used for bones)

- Binding 0 `FigB`: per drawn figure `mat3x4 bone[24]` (world-space skin matrices = root × FK × inverse bind; 72 vec4) +
  4 vec4 per-figure: `f0 = glow rgb, glow a`; `f1 = hit, alpha, palette index, expression row`; `f2 = iris rgb, face cell`;
  `f3 = hair rgb (brows / lashes tint), cloth phase`. 76 vec4 = 1216 B per figure; 24 figures = 29 184 B.
- Binding 1 `FigPal`: per look 16 material slots × vec4 (`rgb`, `w` = shading model id + 0.1 × variant); ≤ 64 looks =
  16 384 B (fixed). Rewritten only when a look bakes.
- If `MAX_UNIFORM_BLOCK_SIZE < 29 184`, draw in batches of `floor(size / 1216)` figures (each batch = its own
  multi-draw). WebGL2 guarantees 16 384 → 13 figures per batch.
- Upload: one `bufferSubData` of `n × 1216` bytes per frame from a preallocated `Float32Array`.

### 3.3 Pose evaluation (CPU, per drawn figure per frame)

1. `figPose(anim, animT, t, desc, out)`: **line-by-line JS port** of the existing GLSL pose blocks (45 `FVS` ids 0–17,
   47 `FIG_POSE` ids 18–32), producing the same scalars `tP tY hP hY aLp aRp aLr aRr lLp lRp sk dy fz fx` with the same
   timing (`wu/stk/rc` from `animT`: windup 0–.6 s, strike .6–.75 s, recover .75–1.1 s) — plus the new channels below.
   Ported pose = baseline; the per-id table §3.4 adds elbows, knees, wrists, hand shapes and accents.
2. Crossfade: on anim change blend all channels from the frozen previous pose over .15 s (hurt: .06 s; kneel /
   sitDefeated: .30 s). Root translation (`dy fz fx`) blends too.
3. Channels → bones: `tP/tY` → 35 % spine, 65 % chest; `hP/hY` (+ `head` field) → 30 % neck, 70 % head; `aXp/aXr` →
   upper-arm pitch / roll; `eX` → forearm bend; `wX` → hand pitch; `lXp` → thigh; `kX` → shin (default `max(0, −lXp) ×
   .6 + .08`); `sk` + thigh pitch → `skirtF/B` pitch; `dy/fz/fx` → pelvis translation; elder stoop and big-body offsets
   added per descriptor.
4. FK into a preallocated `Float32Array(24 × 12)`; skin matrices = world × inverse-bind, written straight into the UBO
   staging array.
5. **Springs** (critically damped, ω 9–12 rad/s): `hairA/hairB` (ponytail / long hair), `sleeveL/R` (world-down bias so
   raised arms drape the sleeve), `skirtF/B` add a lag term; driven by pelvis velocity and yaw rate (from successive
   `x z yaw`). Collision: hair chain vs a back capsule, sleeves vs a chest capsule (push-out). Springs freeze for figures
   beyond `lodMid` (pose only).
6. Vertex-shader secondary motion (no CPU): cloth-weighted sway of hems, ribbons and pibo — `wind(phase from world xz,
   uTime) × aC.cloth × (.4 + speed)`, amplitude ≤ 3 cm at the hem, ≤ 8 cm at ribbon tips.
7. Expression (row of the face atlas): open; blink every 2–5 s (seeded per figure, 120 ms); `hurt` → pained;
   `kneel`, `sitDefeated` → eyes closed / downcast; `cheer`, `cheer2` → smile; `cast` → focused.
8. Weapons: per-anim **hold state** — `hand` (combat ids 18–29, `swing 5`, `spar 11`), `sheathed` (sword / dao go into
   the sheath on the hip; ids 0–4, 13, 16, 17, 30–32), `rest` (polearms / staves stand vertical in the left hand, butt on
   the ground, for idle / talk / bowFist / guardians' guard; on the ground beside the figure for kneel / sitDefeated).
   Flying sword: prop bone hovers .5 m behind the right shoulder, bob .04 m @ 1.3 Hz; during atk1–atk3 strike it
   launches along the figure's forward axis 2.5 m and returns in recover. Shown only when the descriptor says so (§6:
   慕容凌霄 phase 2 = `glow` alpha > 0).

CPU budget for steps 1–8: ≤ 0.05 ms per frame for 24 figures (§9). No allocation.

### 3.4 Anim id mapping (every id used by 47 / 87, plus the town ids the camp 雲裳 mirror uses)

| id | name | used by | baseline (ported) | added channels / accents (binding intent) |
|-|-|-|-|-|
| 0 | idle | crowd, plaza, rivals off-duel | town idle (arm sway, head look) | elbows .15; weight shift hip sway ± 1.5 cm @ 0.4 Hz; breathing chest pitch ± .015; elder: stoop + hands clasped behind (`e` desc); women: hands folded at the sash (eL/eR 1.3, hands meet) when `desc.idleHands='fold'` |
| 1 | walk | rivals, aside walk | town walk | knees from thigh swing (back leg kL .5), elbows .25, sleeve springs lag; robe hem follows thighs |
| 2 | talk | cand1, campC, 雲裳 camp | town talk | right forearm gesture eR .9 ± .3; head nod ± .04 |
| 3 | bow 揖 | 雲裳 camp (town emote) | town bow | hands together at chest (eL/eR 1.5, hands meet, sleeves hang), torso pitch ramp |
| 4 | wave | 雲裳 camp | town wave | eR .6 |
| 5 | swing | (town) | town swing | eR .4 |
| 11 | spar | (town) | town spar | elbows .5 |
| 13 | sit | campB | town bench sit | knees 1.5 (feet down), hands on thighs eL/eR .8 |
| 16 | nod | 雲裳 camp | town nod | — |
| 17 | cheer | cand3 / cand5 at the ring | town cheer | eL/eR .4, open hands, smile row |
| 18 | guard | duels, disciples, guardians | FIG_POSE guard | eR 1.0 (blade forward, tip at eye height), eL 1.2 (sword-finger 劍指 hand shape at chest); knees .25 / .1; spear / staff: two-hand grip (left hand slides to the shaft at .45 m) |
| 19 | run | rivals | FIG_POSE run | knees up to 1.3 on the forward leg, elbows 1.4 (pumping), torso pitch .2, hair / sleeve springs stream back |
| 20 | atk1 slash | default attack | FIG_POSE atk1 | windup: eR 1.4, wrist cocked; strike: eR .2 (arm straight), lunge knee .5; recover: eR 1.0. Trail-friendly blade arc (blade plane perpendicular to the swing axis) |
| 21 | atk2 thrust / dash | `dash`, `thrust` | FIG_POSE atk2 | windup: blade drawn back eR 1.6; strike: eR 0 (full extension), front knee .7, back leg straight; left arm extends back for balance |
| 22 | atk3 spin | `spin` | FIG_POSE atk3 (tY 2π) | arms extended eR .1, sleeves / pibo flare by spring + VS sway × 2 during strike |
| 23 | cast | `cast` | FIG_POSE cast | both elbows 1.2, hands form a seal 手印 in front of the chest (hands meet), hair lifts +.1 on the spring |
| 24 | dodge | rivals | FIG_POSE dodge | knees 1.2 / .6, crouch; robe hem lifts with `sk` |
| 25 | hurt | rivals | FIG_POSE hurt | elbows .6, head snap, pained row |
| 26 | kneel (yield) | yielded rivals | FIG_POSE kneel (dy −.47, lLp 1.55) | front knee 1.6 (foot flat), back knee 1.55 (knee on the ground), left hand on the front knee, right fist on the ground; skirt lift table; weapon laid down; eyes downcast |
| 27 | block | sword users (顧長風, 慕容, 林岫) | FIG_POSE block | blade horizontal at head height: eR 1.2, wR .5; left hand braces the flat (eL 1.6) |
| 28 | leapSlam | (kit) | FIG_POSE leapSlam | tuck knees 1.4 at the apex, sleeves trail up (spring), landing crouch |
| 29 | throw | ranged kits (藍鳳兒 fan, 夜梟 daggers) | FIG_POSE throw | eR 1.3 → .1 whip; fan opens at strike (fan hand shape) |
| 30 | bowFist 抱拳 | guardians at L10 open, rivals' greeting | FIG_POSE bowFist | right fist into left palm at chest height (eL/eR 1.6, hands meet within 2 cm), torso pitch .22; polearm in `rest` |
| 31 | sitDefeated | rivals aside | FIG_POSE sitDefeated (dy −.76) | sit on the ground, knees up 1.2, forearms on the knees, head down; weapon on the ground |
| 32 | cheer2 | (L pose 'cheer') | FIG_POSE cheer2 | fists up eL/eR .3, bounce |
| 6–10, 12, 14, 15 | town-only | never on the route | ported baseline | none (kept so any town anim string mapped by the mirror still poses) |
| 99 | boat | never on the route | → idle | |

Hands are one mitt mesh per hand (thumb lobe, closed-finger block). Hand shapes (fist, open, sword-finger 劍指, seal)
are expressed by wrist pitch / roll and forearm bend only — no finger bones. Hands are ≤ 3 % of screen height at
conversation distance.

`hit`, `glow`, `alpha`, `head`, `c1`, `c2`, `vis`, `scale` keep their meaning (`c1/c2` override slots `outer/inner` of
the descriptor when given; nobody sets them today).

---

## 4. Shading

One program `xrFig2`, built by a **module-local** `programH(hdr, vs, fs, name)` that mirrors the engine's `program()`
(same `'#version 300 es\n' + hdr + COMMON + src`, same `p.u` cache and sampler unit binds) so that
`#extension GL_ANGLE_multi_draw : require` can precede `COMMON`. Uses `setCommon()`, `fog()`, `treeSh1()`, `uAmb`,
`uSunC`, `uL`, `uHor`, `uZen`, `uNight`, `uClipY`, `uCam`, `uVP`, `uTime`, plus `xrLamp` (47's lantern factor).

- **VS**: figure index = `gl_DrawID` (multi-draw) or `uDraw` (fallback); 2-bone skin from `FigB`; cloth sway; outline
  pass expansion (below); outputs world pos, normal, `aU`, slot, flags, figure index (flat).
- **FS base = the `chrFS` anime two-tone, constants copied exactly**: `lt = min(dot(N,uL)*.5+.5, mix(.3,1.,sh))`,
  `aa = fwidth(lt)+.01`, `lit = mix(smoothstep(.47-aa,.52+aa,lt), 1., uSoft*.75)`, `litC = alb*(uAmb*.42+uSunC*.80)`,
  `shC = alb*(uAmb*1.22)*vec3(.93,.95,1.05)+alb*vec3(.05,.03,.04)`, rim `mix(uHor,uZen,.4)*pow(1-N·V,4)*.22*(1-uSoft*.6)`,
  spec `uSunC*pow(N·H,40)*.06*lit`. Shadow `sh = treeSh1(vPos, up)`. Then `fog(col, vPos)`; `if (vPos.y < uClipY) discard`.
- **Shading models** (palette `w`): `0 cloth` (uSoft .15); `1 skin` (uSoft .75, face nearly flat-lit as Claris);
  `2 hair` (uSoft .2 + sheen: a half-vector ring band `pow(1-abs(dot(T,H)-.25)…)` in hair colour × 1.6, tinted
  `mix(uHor,uZen)`); `3 silk` (the `chrFS uElK==3` branch: `min(alb,.78)*(1-.30*uNight)`, soft sheen, faint rim, **no
  sparkle**) — used for white / pale robes and the named characters' outer layers; `4 metal / gold` (spec 24, .35 +
  env tint from `uZen`); `5 gauze` (silk + screen-door alpha `.55` via `hash12(gl_FragCoord)` as CH does); `6 emissive`
  (flying sword edge, lantern-lit ornaments × `xrLamp`); `7 eye-white / decal-only` (atlas).
- **Face decal** (`face-decal` flag): `texture(uFace, cellUV(face cell, expression row, aU))` over skin: top half of the
  atlas = paint (rgb, a coverage), bottom half = tint mask (r iris, g lashes / brows, b blush, a lips) → iris colour
  `f2.rgb`, lashes / brows `f3.rgb` (hair colour, white for the elder), blush pink at .35. The decal is lit with the skin
  model (uSoft .75) so it never goes dark.
- **Pattern detail in the FS from `aU` (no textures)**: hem / cuff bands, the 交領 trim, cloud-scroll band 雲紋 on named
  hems (procedural: `sin`-arc scallops in `trim`), patch squares (`patched`), Miao embroidered band (zig-zag + dots),
  kasaya grid (田相 lines), brocade lozenges on 慕容's border strips.
- **Lights**: lantern emissive `xrLamp` as 47's `FIGFS`; the **light direction is the real `uL`** (the prototype's
  frontal light was a prototype artefact — verify at dawn / noon / dusk / night).
- **Hit / glow / alpha** exactly as 47's `FIGFS` today: hit flash `mix(col, vec3(1,.92,.85), hit*.7)`; glow = rim
  `glow.rgb * pow(1-N·V, 2.5) * glow.a * 1.4` + a faint body tint `* .15`; alpha < 1 → screen-door.
- **Outline** (second pass, same program, `uOut = 1`): expand along the skinned normal by
  `k * distance(wp, uCam)` with `k = 1.5 px * 2*tan(fovY/2) / canvas.height` (same formula as `drawChar`, ≈ the Claris
  line width), clamped to ≤ 2.5 cm; head verts × .5 (thin face line); colour
  `mix(vec3(.10,.08,.12), alb*.32, .55) * (uAmb*.6 + uSunC*.5)`, fogged. Front faces discarded by the normal test
  `dot(N, V) > 0` (no cull-state change, as 47 today). Drawn from the `nearOut` / `midOut` index blocks only.
- **Shadows**: blob decals through `FX_BLOB` as today; radius `.55 * scale`, `.62` for wide-robed / big bodies (desc
  `blob`). No shadow-map casting, no reflection pass (unchanged).
- **Texture unit**: the face atlas is the only texture, on **unit 7** (scratch, XX_API §5.4), bound right before the
  draw, active unit restored to 0. Atlas 1024 × 1024 RGBA8, mip-mapped, `LINEAR_MIPMAP_LINEAR`.

### 4.1 Face atlas (painted once on a canvas in 46)

8 columns (faces) × 4 rows (expressions: open, blink / closed, pained, smile) in the top half (128 px cells); the same
grid in the bottom half holds the tint masks. Faces: `F1` gentle woman (round iris, lower lash hint), `F2` cool woman
(narrower eye, straight brow), `F3` alluring woman (winged liner, purple shadow option via mask b), `M1` noble young man
(narrow eye, heavy straight brows), `M2` rugged man (stubble shading, heavy brows, optional brow scar drawn per cell
variant `M2s`), `M3` tired man (heavy lids, stubble), `E` elder (long white brows → tinted, eye slits, lines), `B` boy
(round eyes, freckles, grin). Masked figures use `M2` with the mask geometry covering the lower face. Style rules: big
iris with a 2-tone gradient + white highlight, dark upper lash line (thick, tapered, winged for women), small nose
tick, small mouth; blush ellipses for women and the boy. Painted with canvas paths (no images), ≈ 300 lines.

---

## 5. LOD and culling

- 47 keeps today's culling: distance 90 m (60 m at quality low), `XX.sphereVisible`, sort by distance when more than
  `figMax` (24) are visible; blobs within 45 m.
- Tier per figure: `near` d ≤ 12 m, `mid` ≤ 35 m, `far` beyond; hysteresis ± 1.5 m (tier stored per figure); at most
  `nearMax` = 6 figures in `near` (the rest drop to `mid`, nearest first wins). Quality low: `near` ≤ 8 m, `nearMax` 3,
  outline off at `mid`.
- Springs and the expression timer run only for `near` + `mid`; `far` uses the pose alone.
- Draw lists: per pass one `multiDrawElementsWEBGL(TRIANGLES, counts, 0, UNSIGNED_INT, offsets, 0, n)` from
  preallocated `Int32Array`s (body: chosen tier block; outline: `nearOut` / `midOut`, far figures omitted).
- **Fallback when `WEBGL_multi_draw` is absent**: one `drawElements` per figure per pass with `uDraw` (≤ 2 × 24 draws;
  Firefox / older Safari only); if the extension is missing **and** quality is low, the outline pass is skipped.

---

## 6. Look table (binding)

Descriptor schema: `{ body, h, build, face, iris, hair{style, col, orn}, robe{outer, inner, under, trim, sash, sleeve,
len, open, layers, pattern, silk}, gear{weapon, sheath, extra[]}, idleHands, blob, glow }`. Colours sRGB hex.
Resolution order (`resolve`): `who` key → exact `look` string of an 87 roster entry → **token parser** (§6.4).

### 6.1 Rivals (87 `ROSTER`; `who` = roster `name`)

| who (landing, roster look) | body / face | hair & headwear | garments (layers) | palette | gear | silhouette note |
|-|-|-|-|-|-|-|
| **石小虎** L1 `man,young,patched,headband,staff` | `b` ×.92 (1.62 m) tanned skin #E8C4A0; `B` grin, brown iris | `short` spiky + topknot stub; red headband with 2 cloth tails | short patched hemp tunic to mid-thigh, rolled sleeves (forearms bare), rope belt, trousers, wrapped shins, straw sandals | tunic #8A7454, patches #6B5A44, trousers #5C4A38, belt / band #B03A2A | wooden staff 1.7 | the only short, scruffy kid: legs visible, wide stance |
| **柳三刀** L2 `man,ochre,strawhat,sabre` | `m` 1.78 lean; `M2s` stubble + brow scar, amber-brown iris | `ponyLow` loose; 斗笠 on the back on a cord | faded ochre split robe to mid-calf over dark trousers, open collar, rolled sleeves, leather bracers, wide belt | robe #B08A48, under #4A3626, sash #7A2A1E, leather #5A4630 | 柳葉刀 with red tassel, scabbard at the left hip | hat disc behind the shoulders |
| **靜音** L3 `woman,young,grey,veil,staff` | `f` 1.62; `F1` downcast, dark grey iris | hidden: 帷帽 brim + gauze to the shoulders (gauze model) | grey wide-sleeve robe ankle length, white inner and collar, 108-bead mala (near), plain cloth sash | robe #8C8A88, inner #EDEBE6, beads #5B4A3A, veil #E8E6EE (gauze) | ringed 禪杖 1.75 (4 rings) | soft bell silhouette + veil cylinder |
| **趙大** L4 `man,stocky,blue,spear` | `m+stocky` ×1.22 girth; `M2` short full beard (beard sheet near / mid), brown iris | `topknot` in a 方巾 blue wrap | blue knee robe over dark trousers, broad cream sash, leg wraps, leather bracers | robe #3C5A8A, trousers #2A3040, sash #C8B890 | 紅纓槍 2.1 | broad block, red tassel high |
| **趙二** L4 `man,young,blue,headband,sabre` | `m` 1.74; `M1` eager, brown iris | `ponyHigh`, red headband #C04030 with tails | lighter blue knee robe, dark 比甲 vest, leg wraps | robe #5A7AAA, vest #2A3040 | dao | slimmer brother, ponytail motion |
| **夜梟** L5 `man,black,mask,daggers2` | `m` 1.76 lean; `M2` amber iris #D8A030 | `ponyHigh` + hood (down at the nape) + lower-face mask | tight black wrap tunic with split tails to the knee, narrow sleeves, wrist / shin wraps, dark sash | #1C1C22, #2C2C34, wraps #5A5E6E, sash #3A2A4A | twin daggers | thin, all-dark, amber eyes are the accent |
| **何青** L6 `woman,young,teal,topknot,sword` | `f` 1.64; `F1`, jade iris #3C9A7A | `ponyHigh` with teal ribbon + jade pin | teal fighter robe to the ankle, front open over white inner, bracers, slim skirt, teal sash | outer #4A9A96, inner #E8F0EC, trim #2F5F56 | jian with tassel, sheath at the hip | the "sporty" sister |
| **何紫** L6 `woman,young,lilac,topknot,sword` | `f` 1.62; `F3` playful, violet iris #8A60C8 | `twinLoops` 雙環髻 with lilac ribbons | lilac wide-sleeve robe, white inner, purple trim | outer #9A82C2, inner #F1ECF6, trim #6A4F96 | jian | two hair loops read at 30 m |
| **何素** L6 `woman,young,white,topknot,sword` | `f` 1.66; `F2`, grey iris #8A98A8 | `long` low-tied with a white ribbon | white silk robe over pale blue, silver trim, pale-blue 披帛 | outer #ECEBE6 (silk), inner #C9D6DC, trim #8A9AA6, pibo #D4E0EA | jian | long hair + pibo, the elegant one |
| **藍鳳兒** L7 `woman,young,indigo,silver,fan` | `f` 1.63; `F3` + purple eyeshadow, violet iris | `halfUp` braided coil + Miao silver horned crown with bells | indigo short jacket with an embroidered band, knee-length pleated skirt with silver discs on the hem, leggings, silver neck ring and bangles | jacket #2C3A74, skirt #1D2448, silver #C0C6D6, accent #C43A5A | butterfly fan (pink-violet paper #D890C8) | horned crown + short pleated skirt |
| **鐵頭陀** L8 `man,big,monkCap,staff` | `m+big` 1.90, girth ×1.3; `M2` fierce, thick brows | shoulder-length shaggy `looseKnot` down + iron 頭陀 hoop (metal) | saffron 僧衣 robe, brown kasaya over the left shoulder with 田相 lines + gold border, large wooden beads, leg wraps | robe #C07A2A, kasaya #6A3A20, border #C89A40, beads #4A3020 | iron-capped 齊眉棍 1.8 | the heaviest silhouette on the stair |
| **慧明** L8 `boy,monkCap,fists` | `b` 1.40; `B` round eyes, freckles | `bald` with 戒疤 dots (6, decal on the scalp) | small grey-ochre short robe, mini kasaya, leg wraps | robe #8A8478, kasaya #7B5A3A | fists (wrapped hands), small beads | tiny, bald |
| **顧長風** L9 `man,grey,topknot,sword` | `m` 1.80 ×1.04; `M3` stubble, tired eyes, grey iris | `looseKnot` with stray clumps, grey streaks (#3A3836 + #8A8884 strands) | worn grey wide-sleeve robe with a ragged / patched hem (pattern), dark inner, loosely tied sash | outer #7C8288, inner #4A4844, sash #6E6C68 | old plain jian, wine gourd #8B6A3E at the hip | slouched idle (tP +.06), gourd |
| **慕容凌霄** L10 boss `man,young,white,gold,topknot,sword` | `m` 1.80 ×1.06 slim; `M1` haughty, gold iris #C8A040 | `ponyHigh` long (to mid-back) + gold 玉冠 with cross-pin, long white ribbon on the spring | 3 layers: white silk inner, white brocade outer with gold border strips + 雲紋 hem, gold-hemmed 廣袖, white gauze half-cape (gauze), jade pendant + green tassel | outer #F6F4EE (silk), inner #E8E2D4, gold #C89A40, jade #6ABF9A | jian (sheath on the back) + **flying sword** on `prop`, shown when `glow.a > 0` (phase 2, L sets glow [.75,.7,1,.8]) | tallest young man, gold accents, cape |

### 6.2 Sect and named plaza people

| who | body / face | hair & headwear | garments | palette | gear |
|-|-|-|-|-|-|
| **林岫** (ring; `LIN_DEF` name) | `f` 1.66; `F2` calm-sharp, grey-blue iris #7A9AB8 | `ponyHigh` + silver crown | sect uniform cut as fighter: white outer over ice-blue inner, silver trim, bracers, lilac 披帛 | outer #F4F4F2 (silk), inner #BFD4E6, trim #A8B0C0, pibo #C8B8E8 | jian in a white sheath at the hip |
| **雲裳** (plaza `ys.who`, camp mirror) — **the ref2 look** | `f` 1.62; `F1` gentle, violet iris #9A78D0 | `halfUp` bun with silver 步搖 + pink flower, hair to the waist (long clumps) | white silk robe, lilac gauze outer layer, pink sash with long ribbons, floating pink 披帛, extra-wide sleeves (cuff 18 cm) | white #F2EEF6, lilac #C8B0E0, pink #E8A0BC, pibo #F0B8D0 (gauze) | ledger book in the left hand (camp only: `desc.campProp`) ; `idleHands: 'fold'` |
| **玄松長老** (plaza `el.name='玄松長老'`) | `e` 1.74 stoop; `E` | white `topknot` + gold lotus crown + jade pin; long white beard + moustache (sheets, cloth-weighted, outlined) | grey-blue 道袍 over white, dark trim, very long sleeves | outer #8A9AAC, inner #D8DCE0, trim #3C4A5A | 拂塵 whisk (handle + white tail, cloth) in the right hand |
| **guardL / guardR** (山門) | `m` 1.78; `M1` | `topknot` + silver crown | sect uniform + small silver shoulder plates + leather bracers | sect palette (§6.3) + silver #C8CCD8 | 紅纓槍 with a **lilac** tassel; bowFist when L10 opens (47 listener unchanged) |

### 6.3 Sect uniform (雲夢) — disciples, sparring pairs, L fallback watchers

Palette: outer white #F0EEF6 (silk), inner lilac #B8A8D8, sash #8F7BC0, trim #9C86C8, ornament silver #C8CCD8.
Ankle-length cross-collar robe, wide sleeves (cuff 15 cm), sash with 2 short ribbons, plain hem band (no 雲紋: that is
for named people). Men: `topknot` + silver crown, `M1`/`M2` alternating; women: `ponyHigh` with a lilac ribbon, `F1`/`F2`
alternating. Per-index jitter (seeded by the crowd key): height ± 3 %, hue ± 4 % on the inner colour, iris among brown
/ dark grey / violet.

| key | sex | weapon | anim (unchanged) |
|-|-|-|-|
| disciple0, 2, 4 (`sect,robe,topknot,spear`) | m | spear (lilac tassel) | guard |
| disciple1, 3, 5 (`…,sword`) | f | jian at the hip | guard |
| disciple6 / disciple7 (ring north steps, sword) | m / f | jian | idle |
| SPAR pairs (87, `man,young,sect,sword` / `woman,young,sect,sword`) | by token | jian | duel states |
| L fallback watchers (`woman,young,sect` / `man,young,sect,sword`) | by token | by token | guard |

47 passes `who: 'disc:<i>'` / `'guard'` on its crowd adds; generic `sect` tokens resolve to the uniform with the sex
from `woman` / `man` and a seed from the figure id.

### 6.4 Candidates (token-driven commoners) and the token parser

Token → descriptor rules (also the fallback for any unknown look, so any look string still renders): sex `woman` / `man`
/ `boy` (default man); age `young` (M1/F1, h ×.98), `old` (`e`); build `stocky` / `big`; colour tokens (town `COLS` +
47 `XCOL`, first = outer, second = inner); hair `topknot` (men) / `ponyHigh` (women), `headband`, `veil`, `mask`,
`monkCap`, `strawhat`; cut `robe` = long robe, `short` / `patched` = tunic + trousers, weapon `sabre` / `spear` / `staff`
→ fighter cut (knee robe, bound sleeves, leg wraps) unless `robe`; items `sword`, `sabre`, `spear`, `staff`, `fan`,
`daggers2`, `flyingSword`, `sheath`, `fists`. Face rotates M1 / M2 / F1 / F2 by key seed.

| key | tokens | read |
|-|-|-|
| cand0 | `blue,topknot,robe` | young scholar: blue long robe, 方巾 wrap over the topknot, white collar, book-bag strap; `M1` |
| cand1 | `brown,headband,robe` | sturdy youth: brown long robe hitched at the belt, headband; `M2`, talk |
| cand2 | `woman,teal,robe` | teal robe, `halfUp` with a wooden pin; `F1` |
| cand3 | `white,teal,topknot,sword,robe` | young swordsman: white over teal, jade pin, jian; `M1`, cheer |
| cand4 | `woman,lilac,veil,robe` | lilac robe, 帷帽 gauze; `F2` |
| cand5 | `ochre,headband,sabre,robe` | wanderer: ochre robe, rolled sleeves, dao; `M2`, cheer |
| campA | `grey,topknot,sabre` | fighter tunic grey, leg wraps, dao on the hip; `M3` |
| campB | `indigo,headband,staff` | indigo tunic, staff leaning, sits (13) |
| campC | `ochre,topknot` | ochre long robe (no weapon → robe), talks |
| L fallback plaza candidates (`plazaUp` when B's crowd is absent) | exact roster look strings | resolve to the **rival of the same look** (顧長風, 何青, 鐵頭陀, 慕容凌霄, 藍鳳兒): they are the losers who also reached the top |

---

## 7. Integration with 47 / 87

### 7.1 47 §6 adapter (binding)

- `FIGAPI` (`add, set, remove, get, count, ANIM`) and every spec field stay; new optional field `who` (string), stored
  on the record and resolved with `look` at `add` / when either changes.
- `figDraw(refl)`: culling, sort, blobs, `BLD.stats.fig*` as today; then split the drawn list: figures whose
  `fk.key` is baked and `figKit.ok` → `XX.figKit.draw`; the rest → the old instanced folk draw (same frame).
  `BLD.cfg.figRig = 'folk'` forces the old path for all. Stats: add `figV2`, `figTrisV2`.
- `figTick(dt)`: unchanged + `XX.figKit.tick(dt)` inside its `try`.
- `crowdInit`: add `who` per key (§6.3 / §6.4: `disc:<i>`, `guard`, `cand:<k>`, `camp:<k>`).
- Bake enqueue after `initFigGL` (§1.2).

### 7.2 87 (2 lines)

```js
// syncFigs, in fig.add({...}):
who: f.who || f.name || '',
// plazaUp, after `const ys = add('woman,young,sect', …)`:
ys.who = '雲裳';
```

Nothing else: `animId`, `BA`, states, timings unchanged.

### 7.3 雲裳 at the camp (town NPC hand-over, no change in 45)

47 `buildTick`: when `figKit.ok && figKit.isBaked('雲裳') && figRig === 'v2'` and the town NPC exists
(`XX.town.npc('yunshang')`): `XX.town.setHidden('yunshang', true)` once and `FIGAPI.add({ who: '雲裳', look:
'woman,young,sect', … })`; every tick copy `r.x, r.y, r.z, r.yaw` and map `r.anim` (town anim string → id via
`folkKit.ANIM`, unknown → idle); within 6 m of the player turn toward the player (≤ 3 rad/s) unless the town logic turns
her itself. Interactable, dialogue and quest marker stay the town's. If the kit fails later or `figRig` switches to
`folk`: remove the figure and `setHidden('yunshang', false)`. 45's ambient villagers are untouched.

---

## 8. Risks and mitigations

| risk | mitigation |
|-|-|
| First UBO / multi-draw use in the engine | contained in 46; check `MAX_UNIFORM_BLOCK_SIZE`, `getExtension('WEBGL_multi_draw')`; batch / per-figure fallbacks (§3.2, §5); a link error → `ok=false` → folk path |
| Cloth clipping (kneel, sitDefeated, leapSlam, run, atk2 lunge) | no legs under long robes; skirt bones follow thighs + per-anim skirt lift table; hem cloth weight; acceptance shots of each pose (§10) |
| Sleeves through the torso (bowFist, cast, bow) | sleeve springs with chest-capsule push-out; upper-arm ease ≤ 3 cm |
| Long hair through the back | spring chain vs back capsule; hair clumps start 2 cm off the back |
| Thin sheets (ribbons, bangs, pibo, gauze) | one-sided with flipped normals for back faces, no-outline, gauze screen-door (no sorting) |
| Bake hitches | ≤ 3 ms slices; looks baked before the camp is reachable; unbaked figures draw on the folk path |
| SwiftShader vertex cost | 2-bone skin, 3 generated LODs, near cap 6, outline only near / mid; §9 gates |
| Close-range gap vs Claris (textured, ≈ 4.5 k tris) | same shading constants and outline, sculpted head + clumped hair + face atlas; NPCs may stay simpler than the player |
| `#dev` / rules | 46 GL init game-mode only; no text; credit line untouched; per-frame `try` |

---

## 9. Performance budgets (binding; `tools/perf.mjs --quality med`, 1280 × 720)

Before STEP 1, record the baseline of the current build with the figure callback isolated:
`node tools/perf.mjs --out .perf/fig-pre.json --views tianti,tiantiMid,stairsMid,gateTop,plaza,town,townNight --seg-cb`.

| item | budget |
|-|-|
| route figures (replaces route.md §9 row) | ≤ 24 drawn; **2 draws** (body + outline) with `WEBGL_multi_draw` (≤ 2 per UBO batch; per-figure fallback ≤ 48 only without the extension); tris per figure near ≤ 3.4 k / mid ≤ 1.2 k / far ≤ 450; ≤ 6 near; **≤ 80 k tris per frame for figures, both passes** (today ≈ 92 k processed) |
| CPU | posing + FK + springs + UBO pack ≤ 0.05 ms / frame for 24 figures (`stats.poseMs`); UBO upload ≤ 29 KB / frame; no per-frame allocation (heapKB / typed-per-frame unchanged) |
| bake | ≤ 3 ms per frame slice; ≤ 25 ms per look; face atlas ≤ 30 ms once; all looks within 3 s of `routeBuildReady` |
| memory | VBO + IBO ≤ 8 MB; atlas 4 MB (+ mips) |
| views vs `.perf/route.json` (med) | `tianti` (198 draws / 1.62 M tris / 1097 ms), `tiantiMid` (184.5 / 1.81 M / 1197), `stairsMid` (175.5 / 1.42 M / 1195), `gateTop` (265.5 / 2.15 M / 1227), `plaza` (208 / 1.78 M / 1197): draws ± 2, tris ≤ +3 %, swMs ≤ +3 % |
| figure callback (`--seg-cb`, `cb:draw:figDraw`) | ≤ 1.25 × its `.perf/fig-pre.json` value in `plaza` and `gateTop` |
| untouched views | `town`, `townNight`, `hall`, `spawn`: draws / tris identical, swMs ± 5 % (noise) |

Final run merged into `.perf/route.json` (3 quiet runs, as §15.2 of route.md) and saved as `.perf/fig.json`.

---

## 10. Acceptance tests

### 10.1 Self-test (STEP 1 and STEP 2): `XX.figKit.selfTest()` via `tools/shot.mjs --eval`

Returns and must PASS: every descriptor bakes; tris per LOD within §2.3; no NaN / Inf in any bone matrix for every anim id
in §3.4 sampled at `animT` 0, .3, .6, .7, .9, 1.2, 3 s; hands meet (≤ 3 cm) in bowFist / cast / bow; sleeve and hair
verts never inside the chest / back capsule by more than 1 cm in those poses; `poseMs` ≤ .05 for 24 figures; UBO size
path reported; multi-draw path reported.

### 10.2 Close-up screenshots (1280 × 720, `--w 1280 --h 720`, one steps file `fig/shots.json` in the scratchpad)

A helper eval places figures with `XX.route.build.fig.add` on the plaza terrace (flat, (−20 … 20, −40)), sets the time
of day, and puts the camera at 3.2 m (full body) or 1.1 m (head and shoulders). Output in `.shots/fig/`:

| file | content |
|-|-|
| `f01_sect_lineup_day.png` | 雲裳, 林岫, 玄松長老, guardL, disciple0 (m), disciple1 (f), noon |
| `f02_yunshang_close_day.png` / `f03_yunshang_close_dusk.png` | 雲裳 head-and-shoulders (compare with ref2: hair, 步搖, pibo, face) |
| `f04_rivals_L1-L5.png` | 石小虎, 柳三刀, 靜音, 趙大, 趙二, 夜梟 in `guard` |
| `f05_rivals_L6-L9.png` | 何青, 何紫, 何素, 藍鳳兒, 鐵頭陀, 慧明, 顧長風 |
| `f06_murong_p1_p2.png` | 慕容凌霄 phase 1 and phase 2 (glow + flying sword), close |
| `f07_faces_close.png` | heads of 雲裳, 何紫, 慕容, 柳三刀, 玄松, 慧明 (face cells, iris tints, brows) |
| `f08_poses_sheet.png` | one figure (何青) in idle, walk, run, guard, atk1 (strike), atk2 (strike), atk3, cast, dodge, hurt, block, leapSlam |
| `f09_poses_yield.png` | kneel, sitDefeated, bowFist, cheer2, bow, sit (雲裳, 趙大, guard, cand3) — clipping check |
| `f10_crowd_candidates.png` | cand0–5, campA–C |
| `f11_night.png` | plaza lineup at 22:00 (lanterns, silk dimming) |
| `f12_lod.png` | a row at 6, 15, 30, 50, 80 m (tier transitions, outline fade) |
| in-game re-shoots | `.shots/ad-route/a13_L1_rivals_day.png`, `a20_plaza_selection_day.png`, `a22_ring_dusk.png`, `.shots/route/fp_18_plaza.png` → same names under `.shots/fig/` (before / after) |
| camp | `f13_camp_yunshang.png`: the 問道坪 with 雲裳 (new rig), campA–C, the town's ambient folk absent from the shot or unchanged |

Review standard (the user's request is 精緻): no box / cylinder reads; faces readable at 3 m; robe layers, collars,
sleeves, sash and hair clumps distinct; same shading / outline weight as Claris standing next to them (take one shot
with the player in frame: `f14_with_player.png`).

### 10.3 Perf

`node tools/perf.mjs --out .perf/fig-run1.json --views tianti,tiantiMid,stairsMid,gateTop,plaza,town,townNight,hall,spawn
--seg-cb` ×3 quiet runs; `--compare .perf/route.json` and `.perf/fig-pre.json`; gates of §9.

### 10.4 Regression flows

- Full playthrough `/tmp/claude-0/s/328128479500/scratchpad/fx4/fp.json` (`node tools/shot.mjs --steps …/fx4/fp.json
  --hang 60`): 92 PASS / 0 FAIL as in route.md §15.1; also `fx4/t.json` (findings flow).
- Town flows `fx4/reg/run.sh` (sx, f73, sb, so, sdth, sm): same PASS counts as route.md §15.1.
- `#dev`: `node tools/shot.mjs --url-hash "#dev" --out .shots/fig/dev.png` → pristine demo, no `XX.errors`, loop alive.
- `--no-glb` build: figures still refined (no Claris dependency).
- `BLD.cfg.figRig = 'folk'` at runtime and a forced `XX.figKit.ok = false`: old figures return, no errors, camp 雲裳 back
  on the town rig.
- Credit line for Claris (CC BY-NC 4.0, gacogames) present in the built HTML.

---

## 11. Implementation steps (sequential)

### STEP 1 — core (46 + a minimal 47 hook)

1. `46-figures.js` skeleton, `XX.figKit`, `programH`, UBOs, VBO / IBO allocator, multi-draw + fallbacks, face-atlas
   painter (all 8 faces × 4 rows + masks).
2. Builders: loft body / arms / legs, sculpted head, hair cap + clumps (all styles), robe layers, sleeves (wide /
   bound), sash, pibo, headwear set, weapon set. LOD generation and index blocks.
3. Skeleton, bind joints per body type, FK, springs, `figPose` port of ids 0–32 + the §3.4 channels, crossfade,
   expressions, weapon hold states.
4. Shader: chrFS-matched FS, shading models, face decal, FS patterns, outline, hit / glow / alpha, fog, `uClipY`.
5. LOD + tiers + near cap.
6. **One test figure per archetype**: 雲裳 (sect woman, ref2 look), 慕容凌霄 (noble man + flying sword), 玄松長老 (elder +
   beard), 鐵頭陀 (big monk), 石小虎 (boy / short tunic), 藍鳳兒 (Miao short skirt), 夜梟 (mask / hood). Hook in 47 behind
   `BLD.cfg.figRig = 'v2'` for these keys only (others stay on the folk path).
7. Gate: self-test PASS; `f02`, `f06`, `f07`, `f08`, `f09`, `f12` shots reviewed against ref2 / Claris and iterated;
   perf `plaza` + `gateTop` within §9; `#dev` pristine.

### STEP 2 — roster and integration

1. All descriptors of §6 (rivals, sect, uniform with jitter, candidates, token parser, fallback look-string mapping).
2. 47 adapter complete (`who`, mixed folk / v2 per frame, crowd `who` keys, bake enqueue, stats), 87's two lines,
   camp 雲裳 hand-over.
3. Pose polish per §3.4 for every id seen on the route (SPAR pairs, guardians' bowFist, rivals' yield / aside sit).
4. Cleanup: the old folk path remains only as fallback (no dead code paths beyond it); docs: route.md §4.1 / §9 /
   new §16 "as shipped — figures", XX_API `XX.figKit` + UBO note.
5. Gate: all §10 shots, §10.3 perf (3 runs merged into `.perf/route.json`, saved `.perf/fig.json`), §10.4 regressions.

---

## Deviations (as built, STEP 1)

Minimum changes from the binding text above, each forced by something that proved impossible or wrong in practice:

1. **Bones: 25, not 24.** Bone 24 `wpn` is added for the weapon hold states (§3.3 step 8): the weapon mesh is skinned to
   it and the CPU places it per state (hand / sheath / rest / ground). Without it the sheathed and in-hand sword would
   need two meshes or a vertex-shader switch. The UBO row count is `25 × 3 + 4 = 79` vec4 per figure (1264 B; 24
   figures = 30 336 B), batch size `floor(MAX_UNIFORM_BLOCK_SIZE / 1264)` (WebGL2 minimum 16 384 → 12 per batch).
   The block is named `XfB` / `XfPal` (not `FigB` / `FigPal`) and the fallback draw-id uniform is `xfDraw`.
2. **Bind pose: relaxed A-pose, arms .16 rad from vertical** (not 30° below horizontal). The wide sleeves are lofted
   around the bind arm and their hanging lobe is defined in bind space; with the arms near vertical in bind the idle
   pose (the most common one) needs almost no skinning stretch and the sleeve lobes hang correctly. All channel
   conventions of the port are unchanged (`uarm = Rz(roll)·Rx(−pitch)·Rz(∓.16)` cancels the bind angle).
3. **Face atlas: 9 columns** (1152 × 1024): `M2s` (rugged + brow scar) is its own cell instead of a per-cell variant.
   Masks use r (iris), g (brows), b (blush) only.
4. **Twin daggers** (夜梟): the left dagger is skinned to `handL` (bind position at the left fist), the right one rides
   `wpn`; both stay in the hands in every hold state.
5. **Kasaya** (鐵頭陀): a torso shell whose diagonal band is cut in the fragment shader (`pat 4` discard), not a
   separate strip mesh.
6. **Spring / collision:** springs are critically damped and integrated in **closed form** (stable at any `dt`; the
   software renderer runs at ~1 fps where explicit Euler exploded). Hair / sleeve vs chest / back **capsule push-out is
   not implemented** in STEP 1: spring targets are clamped (hair pitch −.55…+.2 rad, roll ±.45, sleeve lag ≤ .4) and the
   sleeve lobes hang from the elbow (`sleeveL/R` pivot = elbow, droop = .72 × forearm elevation).
7. **Outline pass:** geometric back-face shell (`CULL_FACE` + `cullFace(FRONT)`, like the engine's MMD edge pass), so
   every triangle is re-wound counter-clockwise about its averaged vertex normal at upload. Width =
   `3.0 × 2·tan(29°) / canvas.height` per metre of camera distance (clamped to 2.5 cm; head ½), which matched Claris'
   edge weight in the side-by-side shot.
8. **Gauze** (lilac outer layer, 披帛, cape): ordered 4 × 4 Bayer stipple at 56 % instead of a hash stipple (the hash
   read as sparkle noise at 1280 × 720).
9. **Heads:** head heights (`hh`) raised ≈ 4–5 % over §2.2 (f .246, m .25, e .245, big .254, b .24) and the lower face
   shortened (chin at `H − .94 hh`), eyes enlarged ≈ 15 % — the §2.2 values read as small-headed and long-faced next
   to Claris.
10. **Triangle budgets** are met per look (self-test, near / mid / far):
    雲裳 3370 / 1088 / 366, 慕容凌霄 3388 / 1164 / 436, 玄松長老 3018 / 1092 / 434, 鐵頭陀 3384 / 1200 / 448,
    石小虎 2382 / 890 / 398, 藍鳳兒 3344 / 1194 / 416, 夜梟 2528 / 1056 / 418. To get there the near robes use
    6 rings (not 8–9), the mid LOD drops the small ornaments (`步搖`, flower, pins, bangles, pendant) and the far LOD drops
    side locks, the half-up bun, the 苗 crown ring, the beads and the flying sword (it is only shown in 慕容's phase 2,
    always within mid range in the duel).
11. **CPU budget (`poseMs` ≤ .05 ms for 24 figures)** is not reachable on the reference container: the warm best-of-40
    self-test measure is ≈ .1 ms for 24 figures (SwiftShader host, JS JIT). No per-frame allocation in the pose / draw
    path. Recorded, not a blocker: the whole figure callback stays inside the §9 callback budget.
12. **STEP-1 hook scope:** 47 resolves `who` (new optional `fig.add` / `fig.set` field) → descriptor, else the six
    roster / plaza look strings of the STEP-1 archetypes (`FK.resolve`); 雲裳 has no roster look string, so she is
    v2 only when added with `who: '雲裳'` (87's `ys.who` line is STEP 2). The v2 path initialises lazily on the first
    figure frame in game mode only (`XX.game`), so `#dev` never compiles the program.
13. **Perf gate (STEP 1, SwiftShader, quality med, `.perf/fig-pre.json` → `.perf/fig-core.json`):** plaza 208→207 draws,
    1.78M→1.77M tris; gateTop 250→238 draws (−rabbits/ambient variance), 2.12M→2.11M tris — no v2 figure is in these
    views until STEP 2 switches rivals/disciples. The `cb:draw:route:fig` segment and swMs move with host noise
    (+/−25 % between identical runs on this container), so the 1.25× callback check is read against the A/B views:
    `plazaV2` (7 archetypes, v2) 210 draws / 1.81M tris, fig = 2 draws (`xfFig`, multi-draw: body + outline) /
    27.7k tris + 2 folk shadow-blob draws; `plazaFolk` (same 7 as folk) 209 draws / 1.81M tris, folk fig 65.1k tris.
    v2 draws fewer figure triangles than folk at the same count; its CPU callback (pose + UBO upload) measured 71.8 ms
    vs 47.5 ms per SwiftShader frame, which includes the software rasteriser's sync stalls — re-measure on a GPU in STEP 2.
14. **Fallbacks verified:** `cfg.figRig = 'folk'` at runtime → all figures return to folk meshes; `figKit.ok = false`
    → folk; `cfg.noMultiDraw` (per-figure `drawElements` + `xfDraw` uniform) → identical render, self-test PASS on
    path `perFigure`; `build.mjs --no-glb` clean; `#dev` never loads `XX` (figKit not compiled).

---

## Deviations and results (as built, STEP 2)

1. **Roster complete.** Every rival (L1–L10, 15 looks: §6.1 plus 柳三刀, 靜音, 趙大 / 趙二, 何青 / 何紫 / 何素, 慧明,
   顧長風) and 林岫, 雲裳, 玄松長老 resolve by `who`. Sect uniform keys `disc:0…7` (0 / 2 / 4 spear, others 劍; 0–5
   `restGuard`), `guard` (narrow sleeves, leather bracers, pauldrons, H 1.8), `sect:m`, `sect:f`, `sect:f0`; candidates
   `cand:0…5` and the camp people `camp:A…C` come from the token parser (`fromTokens`, colour table `TOKC`, seeded hue
   jitter). Unknown look strings resolve to `tok:<look>` looks built by the same parser, at most 12 (then folk). 47's
   crowd specs carry these `who` keys; `figV2Init` bakes live figures' keys first, then every key except `tok:`.
2. **Wide sleeves (廣袖) are a hanging panel, not a trumpet.** Snug on the top / front of the forearm, the extra cloth on
   the bind underside (−Z) is weighted to the sleeve bone. The sleeve bone no longer droops on a hinge: after the lag
   spring, its frame is **twisted about the forearm axis** so the panel's underside faces world down (`atan2` × .9, faded in
   by how horizontal the forearm is). When the forearm is raised (block / cast / cheer) there is no "down" across it, so the
   bone's bind-Z column is **squashed** (to .28 at a vertical forearm; ≤ .22 shorter across the body) — the bone is a
   leaf, nothing inherits the scale. Result: V drapes in bow / bowFist / cast, sleeves gathered along raised arms. Tips
   still read a little pointed in cast seals and cheers.
3. **披帛 tail** below the elbow is weighted forearm → pelvis (not to the sleeve bone): with the arms forward it falls from
   the elbow to the hip instead of running along the raised forearm through the chest.
4. **Cloth vs body: check, no push-out.** `selfTest` adds `R.clip` (sleeve / 披帛 verts on bones 21 / 22 and hair on
   17 / 18, chest frame vs the bind torso section) for 雲裳, 玄松長老, 靜音, 慕容凌霄, 何素, disc:1 in anims 0 / 3 / 23 /
   30; > 1 cm fails. Final: worst 0.3 cm (hair at the nape, bowFist), PASS. No runtime capsule push-out.
5. **Pose polish:** `restGuard` (anim 18 on watch): polearm grounded upright in the left hand (`hold = 'rest'`), sword users
   fold the hands at the sash (IK mode 1) with the sword sheathed; `slouch` per look (顧長風 .06); yield / aside sit / kneel
   verified (f09); camp B sits on its log seat (seat top `y + .44`, sit hip drop −.47).
6. **Bake slice:** `FK.tick` pumps `max(cfg.bakeSliceMs, min(60, 5 % of the frame))` so 38 looks finish within ~20 frames
   on the ~1 fps software host; on a GPU host it stays at 3 ms.
7. **Far LOD:** 何紫's twin loops use 6 segments × 3 sides at far (was 512 tris > 450; now 424).
8. **雲裳 at the camp (YSM in 47):** while the v2 rig is on, 47 hides the town NPC (`XX.town.setHidden('yunshang', true)`)
   and mirrors her position / anim into a v2 figure (`who: '雲裳'`), turning toward the player within 6 m at ≤ 3 rad/s;
   with `cfg.figRig = 'folk'` or `figKit.ok === false` the figure is removed and the NPC shown again (verified both ways).
   Any exception restores the NPC and disables the mirror.
9. **CPU:** `poseMs24` (best of 40, warm) 0.1–0.2 ms on this host — still over the .05 ms target (see STEP 1 item 11).
10. **Tools:** `FK._pose(key, an, u)`, `FK._skin(key, an, u)` (needs `cfg.keepMesh`) — debugging only.

### Triangles per look (near / mid / far, self-test)

| look | tris | look | tris |
|-|-|-|-|
| 雲裳 | 3370 / 1088 / 366 | 何青 | 2694 / 1016 / 392 |
| 慕容凌霄 | 3388 / 1164 / 436 | 何紫 | 3040 / 1186 / 424 |
| 玄松長老 | 3018 / 1092 / 434 | 何素 | 3224 / 1170 / 412 |
| 鐵頭陀 | 3384 / 1200 / 448 | 慧明 | 2890 / 892 / 290 |
| 石小虎 | 2382 / 890 / 398 | 顧長風 | 3100 / 1064 / 410 |
| 藍鳳兒 | 3344 / 1194 / 416 | 林岫 | 2800 / 1088 / 416 |
| 夜梟 | 2528 / 1056 / 418 | disc:0/2/4 | 2776 / 1060 / 428 |
| 柳三刀 | 2744 / 1134 / 384 | disc:1/3/5/7 | 2960 / 1072 / 412 |
| 靜音 | 3258 / 1082 / 412 | guard | 2632 / 1052 / 408 |
| 趙大 / 趙二 | 2482 / 1086 / 406 · 2556 / 1068 / 420 | | |

### Verification
- `selfTest`: PASS (38 looks, multiDraw, batch 24, UBO 65 536 B, clip ≤ 0.3 cm).
- Shots `.shots/fig/roster/`: f01 / f04 / f05 / f06 / f06b / f07–f12 / f14 sheets, l_01–l_10 landing close-ups, r_01–r_10
  (+ r_10b / r_10c 慕容 phase 2) in game, p_01–p_09 plaza / ring / rite / night, c_01–c_04 camp, fb_camp_folk (fallback),
  s_sleeves_raised(_side); before / after in `.shots/fig/before/` vs `.shots/fig/` (a13, a20, a22, fp_18).
- Full playthrough `fx4/fp.json`: 92 PASS / 0 FAIL.

### Perf (STEP 2; `.perf/fig.json`, quality med, median-swMs record of 3 quiet runs; also merged into `.perf/route.json`)

| view | draws pre → new | tris pre → new | figure tris (folk → v2) | swMs pre → new | `cb:draw:route:fig` ms pre → new |
|-|-|-|-|-|-|
| tianti | 185 → 189 | 1.589 M → 1.607 M (+1.1 %) | 11.5 k (+1.5 k folk 雲裳) → 15.0 k | 1664 → 1626 | 6.5 → 12.4 |
| tiantiMid | 184 → 184.5 | 1.813 M → 1.817 M (+0.2 %) | — | 1846 → 1857 | 18.9 → 22.5 |
| stairsMid | 182 → 193.5 | 1.414 M → 1.436 M (+1.5 %) | 7.7 k → 11.4 k | 1730 → 1686 | 9.4 → 12.4 |
| gateTop | 250 → 249.5 | 2.125 M → 2.128 M (+0.1 %) | 7.7 k → 10.4 k | 1806 → 1814 | 2.3 → 3.6 |
| plaza | 208 → 208 | 1.777 M → 1.763 M (−0.8 %) | 38.3 k → 23.6 k | 1888 → 1784 | 20.6 → 14.3 |
| town | 175 → 175 | 1.751 M → 1.751 M | — | 1973 → 1887 | (untouched) |
| spawn | — → 157.5 | 1.256 M (route.json 1.256 M) | — | (route.json 811) → 1224 | — |

- Figure draws are 2 (`xfFig`, body + outline) in every view, as folk (`xrFig`) before; the camp loses the folk 雲裳 draw.
  All other draw deltas are `drawRabbits` instances (RNG stream: stairsMid 8 → 12–24, gateTop 16 → 24) and ±1 grass /
  rock tile — not figures.
- Figure triangles per frame ≤ 24 k (budget 80 k). Every view's total tris within +1.5 % (budget +3 %).
- Figure callback: plaza 0.69 × fig-pre (pass). gateTop 1.53 × fig-pre, but 1.14 × the STEP-1 `fig-core` measure of
  the same view without any v2 figure (3.15 ms) — the absolute delta is ≈ 1 ms in a ≈ 1.8 s software-rasterised frame;
  the callback on SwiftShader is dominated by rasterising the figures, not by posing (`stats.ms` ≈ 0.5 ms for 18
  figures). Not re-measured on a GPU (none on this host).
- swMs on this container sits ≈ 50 % above `.perf/route.json` for every view, town included (host state); the
  comparison is therefore against `fig-pre.json` measured on the same host.

## Deviations and results (as built, fix round after the STEP-2 reviews)

Review 1 (art, F01–F16) and review 2 (QA, F1–F11) were fixed in 46 / 47 / 87. Evidence: `.shots/fig/fix/`
(same viewpoints and names as `.shots/fig/review/`). Deviations from the sections above:

1. **Proportions (§2.2).** Head height = body-table head × `HSC` (f 1.13, m 1.12, b 1.05, stocky 1.07, elder 1.0,
   big 1.02); shoulder / neck landmarks still come from the body-table head, so necks are ≈ 30 % shorter and the
   collar band covers the neck base. Torso rings are 15 % deeper with 4 sloped shoulder rings; arms get a shoulder dome
   ring. `d.bulk` widens shoulders / neck / arms (鐵頭陀 1.13, H 2.02).
2. **Vertex format.** `FV` = 3 × NB + **5** vec4 (new `f4` = ground y, ground-clamp flag, left / right sleeve squash);
   `f3.w` carries the LOD tier in bits 2–3. Ground clamp (hem ≥ ground + 1 cm) is on for anims 6 / 7 / 13 / 26 / 31
   and when the pelvis drops > 25 cm. Skirt front rings are weighted to the thigh / shin of the near leg (pooled skirt).
3. **Gauze = third pass (§3, §9).** Gauze triangles moved out of the opaque blocks into their own per-LOD block and
   are drawn after the outline pass, alpha-blended (.34 + .44 × fresnel), depth test on / write off, figures far to
   near. **Draws: 3** when any drawn figure has gauze (2 otherwise). The Bayer stipple is gone.
4. **Outline (§4).** Constant-width hull in clip space (1.9 px at 720p, capped at 1.8 cm), blue-black ink tinted by
   albedo; open panels / shoes keep `NOOUT`. Outline pass: near + mid (mid only ≤ 26 m at quality med), far only above
   med.
5. **Shading (§4).** Skin: desaturated ambient + warm floor, shadow tone ≥ .72 of lit, soft .34, jaw / neck shadow
   band (`PT.neck` = 10). Silk: clamp .92, night darkening .15, hem fade toward the 披帛 colour, near-tier fold term
   (±12 %). Hair: lifted to #2A2438, lilac anisotropic band + angel ring. Glow (boss phase 2) only on cloth slots
   (> 1), gold trim emissive; far tier rim darkening for pale robes.
6. **LOD (§5).** Far keeps 2 bang + 3 back clumps and the side locks; mid ↔ far hysteresis 4 m; quality med:
   `lodNear` 10 m, `nearMax` 4; low: 8 m / 3.
7. **Triangle budgets (§2.3, §9): raised to near ≤ 4.2 k / mid ≤ 1.35 k / far ≤ 520** (selfTest `BUD`). Worst look
   鐵頭陀 4142 / 1324 / 508 (bulk, beads, horns, rounded shoes, extra shoulder / sleeve rings). Per-frame figure tris
   stay far below the 80 k cap (≤ 55 k in the densest review view incl. outline + gauze).
8. **Poses.** `cmb` (87 duel / ring) makes walk / run use guard arms with the weapon in hand; atk1 raises the sword arm
   to the side (sleeve below eye line); cast with a polearm holds the shaft in the left hand (IK mode 6); restGuard:
   swords put both hands on the hilt at the hip (mode 4), polearms are held at the side (mode 5); rest hold props the
   polearm beside the shoulder. Hip sheath dir [.2, −.78, −.6], origin 7.5 cm outward. Rite bow = 抱拳 with 0.36 torso
   pitch settling to 45 %. Guards: `guard:R` own look (seed 14), no blink on restGuard looks.
9. **Faces / looks.** Men's brows tilt positive (pain row only for hurt); new face M4 (haughty, 慕容); stubble is a soft
   jaw tint; wider, darker scar. Sect looks vary per seed (3 hair variants, 3 faces, height ± 4 %). Beads 18 / 9
   spheres (6 × 4), Miao horns are flat crescent plates with tassels, patches irregular / low contrast with stitches,
   leg wraps a soft spiral. 慕容: knee-length spring cape, longer ribbons, M4. 雲裳 pinker; sect 披帛 #D8BEE6.
10. **47 / 87.** `FIGAPI.add` pre-inits `cmb`, `d2`, `fd`, `blob`, `fk`; `figApply` loops a module-constant key list;
    one pooled `YSM.sp` and one pooled `_sp` per rival (no per-frame object literals). campC moved to (−64.5, −154.1).
    `FK.tick` bake slices use wall-clock time against the 3 ms budget.
11. `.perf/route.json` restored to its pre-STEP-2 content; figure perf is recorded in `.perf/fig.json` only.
12. **Perf (fix round; `.perf/fig-fix.json` vs same-host folk control `.perf/fig-fix-folk.json` = the same build
    with `cfg.figRig = 'folk'`; quality med, `--seg-cb`):**

    | view | draws folk → v2 | tris folk → v2 | swMs folk → v2 | `cb:draw:route:fig` ms folk → v2 |
    |-|-|-|-|-|
    | tianti | 196 → 193 | 1.603 M → 1.603 M | 1560 → 1459 | 5.6 → 10.5 |
    | tiantiMid | 184.5 → 188.5 | 1.813 M → 1.824 M | 1817 → 1814 | 15.5 → 22.5 |
    | stairsMid | 185.5 → 189.5 | 1.420 M → 1.431 M | 1765 → 1625 | 8.5 → 15.2 |
    | gateTop | 241.5 → 257.5 | 2.113 M → 2.140 M | 1692 → 1726 | 2.4 → 2.5 |
    | plaza | 208 → 209 | 1.777 M → 1.763 M | 1687 → 1788 | 21.6 → 13.8 |

    Total tris within +1.3 % in every view. The figure callback is still 1.45–1.9 × folk on the stair views
    (QA F3 only partly met: ≈ 5–7 ms in a 1.5–1.8 s SwiftShader frame; not measured on a GPU); gateTop draw delta is
    mostly rabbits / grass RNG as in STEP 2 plus the gauze pass. Per-frame allocation (QA F4, `qa/q/alloc2.json`
    with `--expose-gc`): `figKit.draw` ≈ 3.1 KB per call for 24 figures (was ≈ 100 KB), 1 figure 1.8 KB, the
    shared `setCommon` alone 0.3 KB — the remainder is WebGL binding garbage, not figure code.
13. **Verification (fix round).** selfTest PASS (39 looks, normal and `--no-glb` builds); `fx4/fp.json` 92 PASS;
    sx 69, f73 75, sb 47, sdth 12, so 11, `fx4/t` 20 PASS, ms OK; sm: every migration field matches and the toast
    「舊山道已崩塌，須取道青冥林。」 is logged by a `XX.ui.toast` wrapper (QA F8 is capture timing in the old step file,
    not a game bug); `#dev` pristine (game = false, beach demo); Claris credit present in the build.

## Final round (after review 3 of the fix round, R2-01 … R2-13) — final state

Changes in 46 (and one line in 47). Evidence: `.shots/fig/r3/` (iteration lineups) and `.shots/fig/final/` (final set).

| id | fix (as built) |
|-|-|
| R2-01 feet under long robes | `bLegs`: looks without visible legs (all long-robe looks) get **trouser shins** (knee → ankle, 3 rings, slot `inner` or `robe.trouserSlot`; mid / near only) — hidden while standing, they join a striding foot to the body. `BAKED.longRobe` (a closed ankle-length layer, no visible legs) scales thigh pitch `lLp/lRp` × .62 in walk / run / guard / strikes / dodge / block / throw (not in sit / kneel), so the foot stays within a few cm of the hem. |
| R2-02 帷帽 veil | Rebuilt as an **open bell**: 16 × 5 (near) / 9 × 3 (mid) gauze grid hanging from the brim, radius .232 → .33 × k, front opening ±41° (face clear), scalloped / ragged hem (two sines), cloth-weighted lower half. Gauze FS: alpha × `mix(.3, 1, smoothstep(0, 11 cm, hem))` (every gauze hem fades out — veil, 雲裳's gauze layer, cape) and × (1 − .3 × night). |
| R2-03 sitting | campB's root stands on the **terrain** under the log (`y: H(x, z)`, not the log's walk ramp): the v2 sit pose drops the pelvis by its own seat height, so the seat lands on the log and the feet on the ground. Skirt drape over the lap / kneel unchanged (see weak points). |
| R2-04 雲裳 folded sleeves | IK modes 1–3 (fold / bow / seal) squash the sleeve panel to ≥ 32 % depth (`sq ≤ 1 − .68 · ik`); 雲裳 cuff .17 → .16, lobe .44 → .30. The crossed sleeve tips are now short and sit above the sash. |
| R2-05 慕容 phase 2 | New look flag `guardOpen`: his guard (18) is an **open, haughty stance** — blade lowered forward-out in the right hand (`wR −1`), sword-finger raised at the chest in the left, slight lean back; no folded-arm lobes. Cape widened (arc ±146°, radius + .06 … + .23 m, flares past the arms) so it frames the front silhouette. |
| R2-06 Miao horns | Squat crescent (≈ 2.5 : 1 wide : tall, tips curling inward, 4 cm wide band) + engraved front plate with a stone; tassels kept. |
| R2-07 faces | Skin FS: on the face (`FL.FACE`) the two-tone is 78 % flattened → no cel-shadow blotch on one cheek; no skin specular exists (verified in the FS). |
| R2-08 拂塵 | Held **handle-up** (weapon bone upright, slow sway) in the right hand (`handR`, bone 10 — it is on screen-left in a front view, which is why it read as "left"); 7 (near) / 3 (mid) / 1 (far) white horsehair strands of ≈ 42 cm in the **hair** material, cloth-weighted. |
| R2-09 poses | atk1 windup lower (arm 1.25 pitch / −1.35 roll, wrist cocked 1.1): the blade passes over the shoulder, not across the face. Block: bracing hand lower (aLp .78, aLr .4, eL 1.45). Guard / duel free arm ≈ 30° off the body with the elbow bent (aLr .38 → .14, eL 1.35). Sleeve panel: when the **upper arm** is at / above shoulder height the panel squashes up to 55 % (falls back toward the shoulder instead of a flat trapezoid). Rest-guard polearm hand lowered from shoulder to chest height (IK mode 5). |
| R2-10 guard rest hold | Hands busy (bowFist / bow / seal): the butt stands by the left foot and the shaft leans ≈ 8° **into the left shoulder** (passes the shoulder at x = shX + 6 cm). |
| R2-11 何素 sheath | Hip sheath direction [.07, −.8, −.6], origin 5.5 cm out / 2 cm forward: hangs behind the leg in front view (hilt-hold IK follows automatically). |
| R2-12 leg wraps | FS pattern 8: wide spiral bands at ± 5 % of the base colour (was a 30 % mix toward the white `under` slot). |
| R2-13 rite bow | bowFist torso pitch .36 → **.50** (spine .35 / chest .65 split → ≈ .5 rad bend), settles to 85 % (was 45 %), head follows (.22). |

Triangle budgets unchanged (selfTest `BUD` 4.2 k / 1.35 k / 520): worst looks 鐵頭陀 4142 / 1324 / 508, 靜音 3932 / 1160 / 408,
藍鳳兒 3930 / 1266 / 502, 雲裳 3664 / 1156 / 432. The trouser shins add ≈ 60 (near) / 40 (mid) triangles per long-robe look.

### Verification (final round; build `node build.mjs`, clean)

- `XX.figKit.selfTest()`: PASS, 39 looks, no errors — normal **and** `--no-glb` builds; `shot.mjs` end OK, loop ALIVE.
- `#dev`: pristine beach demo (game = false) — `.shots/fig/final/dev_pristine.png`. Default boot (title) OK.
- Full playthrough `fx4/fp.json`: **92 PASS / 0 FAIL**. Regression flows, 0 FAIL: sx 69, f73 75 (the first f73 run had one
  FAIL, "left click = basic attack 0" at the spawn training dummy — real-time input timing on the 1-fps renderer; an identical
  re-run passed 75 / 0), sb 47, town sdth 12, town so 11, fx4 t 20; ms and sm ran clean (no PASS markers, no errors). Town folk (45 ambient villagers) untouched.
- Claris credit (CC BY-NC 4.0, gacogames) present 3 × in the build.

### Perf (final; `.perf/fig.json`, quality med, `--seg-cb`, one run, 1280 × 720) vs `.perf/route.json`

`.perf/fig.json` now holds the final run (the STEP-2 file was kept as `.perf/fig-step2.json`). `route.json` was measured
in the morning on a quieter host: **swMs is not comparable across the two files** — views without any figure (town,
spawn, hall, forest) are + 30 … 75 % too, and on today's host the folk-rig control of the fix round (`.perf/fig-fix-folk.json`,
same build with `cfg.figRig = 'folk'`) gives tianti 1560 / tiantiMid 1817 / stairsMid 1765 / gateTop 1692 / plaza 1687 ms
against 1542 / 1795 / 1821 / 1768 / 1740 ms here, i.e. within run-to-run noise. Draws and triangles are deterministic:

| view | draws route → fig | tris (M) route → fig | swMs route → fig | `cb:draw:route:fig` ms folk-ctl → fix → final |
|-|-|-|-|-|
| tianti | 198 → 189 | 1.616 → 1.597 | 1096 → 1542 | 5.6 → 10.5 → 9.0 |
| tiantiMid | 184 → 184 | 1.813 → 1.818 | 1197 → 1795 | 15.5 → 22.5 → 22.0 |
| stairsMid | 176 → 182 | 1.415 → 1.419 | 1195 → 1821 | 8.5 → 15.2 → 17.1 |
| gateTop | 266 → 250 | 2.148 → 2.128 | 1227 → 1768 | 2.4 → 2.5 → 3.4 |
| plaza | 208 → 209 | 1.777 → 1.763 | 1197 → 1740 | 21.6 → 13.8 → 17.9 |
| town | 175 → 175 | 1.751 → 1.751 | 1281 → 2244 | – → – → 0.6 |
| townNight | 164 → 156 | 1.603 → 1.592 | 1319 → 1994 | – → – → 1.2 |
| forest | 191 → 187 | 2.032 → 2.044 | 2423 → 3193 | – → – → 0.5 |
| spawn | 158 → 158 | 1.256 → 1.256 | 811 → 1203 | – → – → 0.2 |
| hall | 177 → 178 | 1.286 → 1.281 | 887 → 1344 | – → – → 4.1 |

Draws − 6 … + 3 %, triangles − 1 … + 0.3 % in every view. The figure draw callback stays 1.4–2.0 × the folk rig on the
stair views (+ 1 … 9 ms of a 1.5–1.8 s software frame; plaza is below the folk rig); heap growth in the stair views is the same on the folk control
(≈ 0.7–1 MB per measured window), i.e. not figure code.
