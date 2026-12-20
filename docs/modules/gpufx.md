# gpufx — 戰鬥光點 (`src/xx/65-gpu-fx.js`)

Instanced combat motes on `skillCast` (player, buff = slower/larger) and `enemyHit` (target, crit = gold). At most 12 emitters at once,
batch size 16/48/128/256 by `XX.atmo.quality()`, skipped entirely on the low tier. Drawn in `XX.drawFxLate`, depth-tested manually against `uSceneD`.

- **Backends** (`XX.gpuFx.status().backend`): `'WebGPU'` — at startup (after the loading screen, never per frame) a WGSL compute pass integrates 3 trajectory
  families × 48 steps × 256 particles into a 256×144 RGBA32F atlas, read back once with `mapAsync`, uploaded as a WebGL2 texture, device destroyed.
  `'WebGL2'` — closed-form analytic trajectories in the vertex shader; no readback. The two models look slightly different; the WGSL uses
  `fract(sin())` hashing so the atlas varies by GPU. No `device.lost` handling or timeout (a failed adapter falls back to WebGL2 on error).
- **API**: `XX.gpuFx.status() → {backend, reason, drawn, active}`.
- **Textures**: atlas on unit 7 transiently (restored); do not rely on it.
- Not exercised on a real WebGPU browser by us (headless SwiftShader only reported the compute path compiling).
