#!/usr/bin/env node
// Performance measurement harness for 雲夢仙途 (headless Chromium + SwiftShader, same launch flags as tools/shot.mjs).
//
//   node tools/perf.mjs --out .perf/run.json [--views spawn,hall,…] [--quality low,med,high,ultra] [--w 1280 --h 720]
//                       [--frames 2] [--js-frames 60] [--steps 240] [--aq 0] [--no-sw] [--no-seg] [--seg-all] [--seg-cb] [--ablate]
//                       [--shots dir] [--file built.html] [--keep] [--detail] [--list] [--eval-file page.js]
//   node tools/perf.mjs --compare .perf/baseline.json .perf/run.json      (delta table, no browser)
//   node tools/perf.mjs --print .perf/baseline.json [--detail]            (re-print the tables of a saved run)
//
// For every view × quality level it measures, with a virtual 60 Hz clock (dt = 1/60 s per frame, seeded Math.random,
// auto-quality pinned to --aq, default level 0 = what a GPU that holds 60 fps runs):
//   · GL:   draw calls, triangles, vertices, instances — split per render pass (shadow / sim / reflection / opaque /
//           trees / grass / sky / water / fx / post) and, in the JSON, per "call path | shader program";
//           full-screen passes + blits + clears with their pixel counts, render targets used and their sizes,
//           buffer / texture uploads per frame (calls + bytes), program switches, uniform calls, synchronous queries.
//   · JS:   CPU ms per frame split into update / render / rest and per engine function and XX hook callback
//           (--js-frames frames with draw/clear/blit stubbed, so GPU-process back-pressure cannot leak into JS time),
//           plus the simulation alone (XX.debug.step loops: combatTick + update, no render).
//   · GC:   heap growth per frame (performance.memory between forced GCs) and typed-array constructions per frame.
//   · DOM:  MutationObserver records per frame (HUD churn), by element.
//   · SW:   SwiftShader wall ms per frame and per top-level render segment (forced sync). SOFTWARE RASTERISER TIMES ARE
//           ONLY A RELATIVE PROXY: they over-weight vertex count and fill, know nothing about a real GPU's bandwidth,
//           tiling or driver overhead. Use them to rank passes and to compare before/after, never as absolute ms.
// Instrumentation lives in tools/perf-inject.js (injected into the page; the shipped game is not modified).
// --seg-cb also syncs around every XX hook-list callback: seg["cb:<list>:<name>"] = its own SwiftShader ms (JSON only;
//   print with --print … --detail or read the JSON). Use it to A/B a single module callback.
// --ablate (default quality only) additionally re-times the frame with one pass skipped at a time (cross-check).
// --shots dir saves one screenshot per view × quality so the viewpoints can be checked by eye.
// Exit code 1 when the page reported errors (they are listed and stored in the JSON).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const A = {}; const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]; if (!a.startsWith('--')) continue; const k = a.slice(2);
  if (['keep', 'help', 'no-sw', 'no-seg', 'seg-all', 'seg-cb', 'ablate', 'detail', 'list'].includes(k)) A[k] = true;
  else if (k === 'compare') { A.compare = [argv[++i], argv[++i]]; }
  else A[k] = argv[++i];
}
if (A.help) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split("\n").slice(1, 29).join('\n')); process.exit(0); }

// ------------------------------------------------------------------------------------------------ views
// x,z,yaw = player; cam = [yaw,pitch,dist]; fly = metres above ground (sword flight); pre / sustain = page JS
// (pre runs once after the teleport, sustain before every measured frame and every 10 simulation steps).
const KEEP_ALIVE = 'PL.hp=PL.hpMax;PL.mp=PL.mpMax;';
const CAST = "if(!XX.combat.isCasting()){XX.debug.resetCd();XX.combat.cast((V.k=(V.k|0)+1)%3===0?'melee':'ranged')}";
const PACK = (types, lv) => `V.pack=[];for(const t of ${JSON.stringify(types)}){for(const e of XX.debug.spawn(t[0],t[1],{lv:${lv},dist:t[2]||7,spread:1.6})){XX.enemySys.aggro(e);V.pack.push(e)}}`;
const VIEWS = [
  { id: 'spawn', name: '出生點觀瀑台 (spawn vista)', x: -37, z: -3, yaw: -1.42, cam: [-1.42, -.12, 7] },
  { id: 'hall', name: '宗門廣場‧主殿 (hall plaza)', x: 0, z: -14, yaw: 0, cam: [0, -.06, 9] },
  { id: 'tianti', name: '問道坪望千級天梯 (camp below the 1000-step stairway; was gate)', x: -66, z: -158, yaw: .9, cam: [.9, .12, 9] },   // [XX route]
  { id: 'rim', name: '廣場東南緣望雲海 (rim over cloud sea)', x: 31, z: -31, yaw: 2.2, cam: [2.2, -.16, 8] },
  { id: 'lake', name: '碧玉湖+雲夢飛瀑 (lake + waterfall)', x: -82, z: 24, yaw: -1.75, cam: [-1.75, -.04, 8] },
  { id: 'bamboo', name: '靈竹林遇敵 (bamboo grove, 6 enemies)', x: -100, z: -140, yaw: -1.07, cam: [-1.07, -.14, 8],
    pre: PACK([['zhuling', 3, 7], ['qinghu', 3, 9]], 3), sustain: KEEP_ALIVE },
  { id: 'maple', name: '落霞楓谷戰鬥+技能特效 (maple fight, skill VFX)', x: 140, z: -112, yaw: .77, cam: [.77, -.16, 8.5],
    pre: PACK([['chilang', 4, 6], ['fengyao', 2, 9]], 8) + CAST + ';XX.debug.step(20,1/60);', sustain: KEEP_ALIVE + CAST },
  { id: 'boss', name: '劍冢首領戰+劍雨 (boss arena, sword rain)', x: 150, z: 174, yaw: 0, cam: [.35, -.2, 10],
    pre: `XX.debug.step(60,1/30);const b=XX.enemySys.boss||XX.debug.spawn('canjian',1,{lv:20,dist:11})[0];V.boss=b;XX.enemySys.aggro(b);b.hp=b.hpMax*.6;XX.debug.step(240,1/60);
      V.rain=b.T.attacks.findIndex(a=>a.id==='swordRain');V.force=()=>{for(let i=0;i<b.cds.length;i++)b.cds[i]=i===V.rain?0:1e9;b.cdG=0};
      for(let i=0;i<900&&!(b.cur&&b.cur.id==='swordRain'&&b.state==='strike');i++){V.force();PL.hp=PL.hpMax;XX.debug.step(1,1/60)}`,
    sustain: KEEP_ALIVE + 'if(V.boss&&V.boss.alive){V.force();V.boss.hp=Math.max(V.boss.hp,V.boss.hpMax*.4)}' + CAST },
  { id: 'aerial', name: '御劍飛行俯瞰 (sword-flight overview)', x: 70, z: -130, yaw: -.6, cam: [-.6, -.42, 11], fly: 95,
    sustain: 'P.fly=true;P.air=true;if(P.y<V.flyY)P.y=V.flyY;P.vy=0;' },
  { id: 'night', name: '夜晚廣場燈火 (plaza at night)', x: 0, z: -14, yaw: 0, cam: [0, -.06, 9], tod: 21 },
  // extra views (only with --views): not part of the default set, so full runs stay comparable with the baseline
  { id: 'seaA', name: '御劍望雲海 (sword flight facing the open cloud sea)', extra: true, x: 31, z: -31, yaw: 2.2, cam: [2.2, -.12, 11], fly: 95,
    sustain: 'P.fly=true;P.air=true;if(P.y<V.flyY)P.y=V.flyY;P.vy=0;' },
  // [XX town] 煙雨鎮 views (extra: run with --views town,gateVista …)
  { id: 'town', name: '煙雨鎮鎮口望玉帶河 (town square looking down the canal)', extra: true, x: 0, z: -226, yaw: Math.PI, cam: [Math.PI, -.1, 9] },
  // [XX route] (AD11) moved from (0,-195) — that spot is now inside the 雲隙 rift — onto the 望鎮台 balcony; NOT comparable with
  // pre-route / route-W numbers of the same id. townUp: from the town's north edge looking up at the 千級天梯 across the rift.
  { id: 'gateVista', name: '望鎮台俯瞰煙雨鎮 (望鎮台 balcony over the town; moved 2026-12, re-baselined)', extra: true, x: 8, z: -207, yaw: Math.PI, cam: [Math.PI, -.2, 9] },
  { id: 'townUp', name: '鎮北仰望千級天梯 (town north edge looking up at the stairway)', extra: true, x: -4, z: -214, yaw: -.15, cam: [-.15, .14, 9] },
  { id: 'townBridge', name: '玉帶巷望玉帶橋黃昏 (lane onto the arch bridge at dusk)', extra: true, x: 22, z: -262, yaw: -Math.PI / 2, cam: [-Math.PI / 2, -.08, 8], tod: 18.5 },
  { id: 'townNight', name: '東岸回春堂夜燈 (east quay lanterns at night)', extra: true, x: 13, z: -256, yaw: Math.PI, cam: [Math.PI, -.06, 8], tod: 21.5 },
  { id: 'huiwang', name: '回望台(第二百級)遠眺煙雨鎮 (stair landing L2 over the town; was townVista)', extra: true, x: 43, z: -150, yaw: Math.PI, cam: [Math.PI, -.12, 8] },
  // [XX route] 登仙之路 views (extra)
  { id: 'forest', name: '青冥林古道 (forest trail near the old camphor)', extra: true, x: -185, z: -276, yaw: -1.9, cam: [-1.9, -.04, 7] },
  { id: 'stairsMid', name: '千級天梯第五百級「雲中」 (stairway landing L5)', extra: true, x: -19, z: -113, yaw: 1.5, cam: [1.5, .05, 8] },
  { id: 'gateTop', name: '山門前回望千級天梯 (forecourt looking down the stairway)', extra: true, x: 0, z: -58, yaw: Math.PI, cam: [Math.PI, -.28, 9] },
  // [XX route] lane B views (extra): forest at night (fireflies, mushroom glow), mid-stairway looking up, 選拔 plaza, 虎嘯岩
  { id: 'forestNight', name: '青冥林古道夜 (forest trail at night: fireflies)', extra: true, x: -185, z: -276, yaw: -1.9, cam: [-1.9, -.04, 7], tod: 22 },
  { id: 'tiantiMid', name: '千級天梯中段仰望 (mid-stairway looking up toward the gate)', extra: true, x: -19, z: -113, yaw: 0, cam: [0, .05, 8] },
  { id: 'plaza', name: '選拔廣場‧測靈碑+比武台 (selection plaza: stele + duel ring)', extra: true, x: 0, z: -30, yaw: 0, cam: [0, -.1, 11] },
  { id: 'den', name: '虎嘯岩 (tiger den clearing)', extra: true, x: -268, z: -246, yaw: -Math.PI / 2, cam: [-Math.PI / 2, -.04, 8] },
  // [XX figures] STEP-1 test views (extra): the seven archetype figures on the plaza, v2 rig vs the same figures on the folk rig
  { id: 'plazaV2', name: '選拔廣場‧七個新造型 (plaza: the 7 archetype figures, v2 rig)', extra: true, x: 0, z: -30, yaw: 0, cam: [0, -.1, 11], pre: "const F=XX.route.build.fig; for(const id of (window.__pfIds||[])) F.remove(id); window.__pfIds=[]; const W=['雲裳','慕容凌霄','玄松長老','鐵頭陀','石小虎','藍鳳兒','夜梟']; W.forEach((w,i)=>{ const near=i<3; window.__pfIds.push(F.add({who:w,x:near?(i-1)*1.6:(i-4.5)*1.8,y:P.y,z:near?-34:-25,yaw:Math.PI,anim:i===1?18:0})); }); XX.route.build.cfg.figRig='v2'; if(!XX.figKit.ready) XX.figKit.init(); if(XX.figKit.ready){ for(const w of W) XX.figKit.bake(w); XX.figKit.flush(); }" },
  { id: 'plazaFolk', name: '選拔廣場‧同七人舊造型 (plaza: the same 7 figures, folk rig)', extra: true, x: 0, z: -30, yaw: 0, cam: [0, -.1, 11], pre: "const F=XX.route.build.fig; for(const id of (window.__pfIds||[])) F.remove(id); window.__pfIds=[]; const W=['雲裳','慕容凌霄','玄松長老','鐵頭陀','石小虎','藍鳳兒','夜梟']; W.forEach((w,i)=>{ const near=i<3; window.__pfIds.push(F.add({who:w,x:near?(i-1)*1.6:(i-4.5)*1.8,y:P.y,z:near?-34:-25,yaw:Math.PI,anim:i===1?18:0})); }); XX.route.build.cfg.figRig='folk'; if(XX.figKit.ready){ for(const w of W) XX.figKit.bake(w); XX.figKit.flush(); }" }
];
if (A.list) { for (const v of VIEWS) console.log(v.id.padEnd(8), v.name); process.exit(0); }
const QUALITIES = ['low', 'med', 'high', 'ultra'], DEFAULT_Q = 'med';

// engine functions tagged for pass attribution / JS timing (rebound in the page while measuring, restored afterwards)
const TAGS = ['update', 'render', 'tickRock', 'waterfallFX', 'combatTick', 'edTick', 'autoQuality', 'profTick', 'hud',
  'updateLight', 'updateCasters', 'renderTreeSM', 'fieldStep', 'rippleStep', 'renderPadMask', 'ensureSceneFB', 'renderReflection',
  'drawTrees', 'drawGrass', 'drawWeeds', 'drawAquatic', 'buildProps', 'drawRaft', 'chUpdate', 'drawChar', 'drawKid', 'drawRabbits', 'drawGeo',
  'mdDraw', 'bDraw', 'drawRocks', 'drawCapGrass', 'drawFootprints', 'drawParticles', 'drawWaterfall', 'chgUpdate', 'drawCharge', 'drawSwordTrail',
  'mdGizmo', 'packRock', 'tgUI', 'XX_drawOccluders', 'XX_drawOpaque', 'XX_drawFx', 'XX_afterResolve', 'XX_drawFxLate', 'XX_post', 'XX_overlay'];
const LISTS = ['tick', 'lateTick', 'drawOcc', 'draw', 'drawFx', 'resolved', 'drawFxLate', 'post', 'overlay', 'drawUI'];
const ABLATE = ['renderTreeSM', 'renderReflection', 'drawTrees', 'drawGrass', 'drawCapGrass', 'drawRocks', 'bDraw', 'drawChar', 'drawParticles',
  'drawWaterfall', 'fieldStep', 'rippleStep', 'XX_drawOpaque', 'XX_drawFx', 'XX_afterResolve', 'XX_drawFxLate', 'XX_post', 'XX_overlay'];

// ------------------------------------------------------------------------------------------------ pass buckets
const BUCKETS = ['shadow', 'sim', 'reflection', 'terrain', 'opaque', 'trees', 'grass', 'sky', 'water', 'fx', 'post'];
function bucketOf(pathStr, prog) {
  const p = pathStr.split('>');
  const has = n => p.includes(n);
  if (has('renderTreeSM')) return 'shadow';
  if (has('fieldStep') || has('rippleStep') || has('renderPadMask')) return 'sim';
  if (has('renderReflection')) return 'reflection';
  if (has('XX_post') || has('XX_overlay') || has('XX_afterResolve') || p.some(s => s.startsWith('drawUI:')) || has('tgUI')) return 'post';
  if (has('XX_drawFx') || has('XX_drawFxLate') || has('drawParticles') || has('drawWaterfall') || has('drawCharge') || has('drawSwordTrail')) return 'fx';
  if (has('drawTrees')) return 'trees';
  if (has('drawGrass') || has('drawCapGrass') || has('drawWeeds')) return 'grass';
  if (prog === 'sky') return 'sky';
  if (prog === 'water') return 'water';
  if (prog === 'terrain' && pathStr === 'render') return 'terrain';
  return 'opaque';
}
// software-GL segments (sync points at every top-level tagged call inside render) -> the same buckets
function segBucket(k) {
  if (k === 'renderTreeSM') return 'shadow';
  if (k === 'fieldStep' || k === 'rippleStep' || k === 'renderPadMask') return 'sim';
  if (k === 'renderReflection') return 'reflection';
  if (k === 'XX_post' || k === 'XX_overlay' || k === 'XX_afterResolve' || k === 'tgUI') return 'post';
  if (k === 'XX_drawFx' || k === 'XX_drawFxLate' || k === 'drawParticles' || k === 'drawWaterfall' || k === 'drawCharge' || k === 'drawSwordTrail') return 'fx';
  if (k === 'drawTrees') return 'trees';
  if (k === 'drawGrass' || k === 'drawCapGrass' || k === 'drawWeeds') return 'grass';
  if (k === 'gap:drawParticles>drawWaterfall') return 'sky';
  if (k === 'gap:packRock>drawParticles' || k === 'gap:renderReflection>packRock' || k === 'packRock') return 'water';
  if (k === 'gap:ensureSceneFB>drawTrees' || k === 'gap:ensureSceneFB>XX_drawOccluders') return 'terrain';                 // clear + terrain
  if (k === 'gap:XX_drawFx>XX_afterResolve') return 'post';          // MSAA resolve + copy to the canvas
  return 'opaque';                                                    // props, character, buildings, rocks, XX_drawOpaque …
}

// ------------------------------------------------------------------------------------------------ printing
const f0 = v => v == null ? '-' : Math.round(v).toString();
const f1 = v => v == null ? '-' : v.toFixed(1);
const f2 = v => v == null ? '-' : v.toFixed(2);
const kfmt = v => v == null ? '-' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(0) + 'k' : Math.round(v).toString();
function table(rows, head) {
  const all = [head].concat(rows), w = head.map((_, i) => Math.max(...all.map(r => String(r[i]).length)));
  const line = r => r.map((c, i) => i < 2 ? String(c).padEnd(w[i]) : String(c).padStart(w[i])).join('  ');
  console.log(line(head)); console.log(w.map(n => '-'.repeat(n)).join('  ')); for (const r of rows) console.log(line(r));
}
function printRun(run, detail) {
  const m = run.meta;
  console.log(`\n[perf] ${m.date}  viewport ${m.viewport}  gpu "${m.gpu}"  frames ${m.frames} / js ${m.jsFrames} / steps ${m.steps}  auto-quality pinned at Lv${m.aq}`);
  console.log('[perf] per frame at a virtual 60 Hz clock. swMs = SwiftShader wall ms (software rasteriser: RELATIVE proxy only, not real-GPU ms).\n');
  table(run.results.map(r => [r.view, r.quality, r.canvas, f0(r.gl.draws), kfmt(r.gl.tris), kfmt(r.gl.verts), kfmt(r.gl.inst), f0(r.gl.progSwitch), f0(r.gl.uniformCalls),
    f0(r.gl.fsPasses + r.gl.blits) + '/' + f1(r.gl.fsMpx + r.gl.blitMpx), f0(r.gl.uploads.n) + '/' + f0(r.gl.uploads.bytes / 1024), f0(r.gl.syncCalls),
    f2(r.js.updateMs), f2(r.js.renderMs), f2(r.js.frameMs), f2(r.step.msPerStep), f0(r.gc.heapKBPerFrame), f0(r.gc.typedPerFrame), f1(r.dom.perFrame), r.sw ? f0(r.sw.ms) : '-']),
  ['view', 'q', 'canvas', 'draws', 'tris', 'verts', 'inst', 'progSw', 'unif', 'fs n/Mpx', 'upl n/KB', 'sync', 'updMs', 'rndMs', 'jsMs', 'stepMs', 'heapKB', 'typed', 'dom', 'swMs']);
  console.log('\n  draws/tris/verts/inst: GL per frame · progSw: useProgram switches · unif: uniform* calls · fs n/Mpx: full-screen draws + blits and the megapixels they touch');
  console.log('  upl: bufferData/SubData + texImage/SubImage calls / KB · sync: blocking GL queries (getParameter, getError, readPixels, getUniformLocation …)');
  console.log('  updMs/rndMs/jsMs: JS CPU ms in update / render / whole frame (draws stubbed) · stepMs: XX.debug.step (simulation only)');
  console.log('  heapKB: JS heap growth per frame · typed: typed-array constructions per frame · dom: MutationObserver records per frame');
  for (const q of [...new Set(run.results.map(r => r.quality))]) {
    const rs = run.results.filter(r => r.quality === q); if (!detail && q !== DEFAULT_Q && run.results.some(r => r.quality === DEFAULT_Q)) continue;
    console.log(`\n[perf] per-pass split at quality "${q}":  draws / triangles${rs[0].sw && rs[0].sw.passMs ? ' / share of SwiftShader frame time %' : ''}`);
    table(rs.map(r => [r.view, q].concat(BUCKETS.map(b => { const p = r.gl.passes[b] || { draws: 0, tris: 0 }; const s = r.sw && r.sw.passMs ? '/' + f0((r.sw.passMs[b] || 0) / r.sw.segSumMs * 100) + '%' : ''; return f0(p.draws) + '/' + kfmt(p.tris) + s; }))), ['view', 'q'].concat(BUCKETS));
  }
  if (detail) for (const r of run.results) {
    console.log(`\n[perf] ${r.view} @ ${r.quality}: heaviest GL paths (draws / tris / instances)`);
    for (const d of r.gl.detail.slice(0, 22)) console.log('   ' + f1(d.draws).padStart(7) + kfmt(d.tris).padStart(8) + kfmt(d.inst).padStart(7) + '  ' + d.key);
    console.log('   JS ms: ' + r.js.top.slice(0, 16).map(t => t.key + ' ' + f2(t.ms)).join(' · '));
    console.log('   render targets: ' + r.gl.fbs.map(f => `${f.name} ${f.w}x${f.h} (${f0(f.draws)} draws, ${f0(f.clears)} clears)`).join(' · '));
    console.log('   uploads: ' + r.gl.uploads.by.slice(0, 8).map(u => `${u.key} ${f1(u.n)}x ${f0(u.bytes / 1024)}KB`).join(' · '));
    console.log('   dom: ' + r.dom.top.slice(0, 8).map(d => d.key + ' ' + f2(d.n)).join(' · '));
    if (r.ablate) console.log('   ablation (swMs saved when skipped): ' + Object.entries(r.ablate).filter(e => e[0] !== '(full)').map(e => [e[0], r.ablate['(full)'] - e[1]]).sort((a, b) => b[1] - a[1]).map(e => e[0] + ' ' + f0(e[1])).join(' · '));
  }
}
function compare(a, b) {
  const key = r => r.view + '@' + r.quality, B = new Map(b.results.map(r => [key(r), r]));
  const d = (x, y, f) => (x == null || y == null) ? '-' : f(y) + ' (' + (y - x >= 0 ? '+' : '') + (x ? Math.round((y - x) / x * 100) : 0) + '%)';
  const rows = [];
  for (const r of a.results) { const s = B.get(key(r)); if (!s) continue;
    rows.push([r.view, r.quality, d(r.gl.draws, s.gl.draws, f0), d(r.gl.tris, s.gl.tris, kfmt), d(r.gl.fsMpx + r.gl.blitMpx, s.gl.fsMpx + s.gl.blitMpx, f1), d(r.gl.uploads.bytes / 1024, s.gl.uploads.bytes / 1024, f0),
      d(r.js.updateMs, s.js.updateMs, f2), d(r.js.renderMs, s.js.renderMs, f2), d(r.step.msPerStep, s.step.msPerStep, f2), d(r.gc.heapKBPerFrame, s.gc.heapKBPerFrame, f0), d(r.dom.perFrame, s.dom.perFrame, f1), d(r.sw && r.sw.ms, s.sw && s.sw.ms, f0)]); }
  console.log(`[perf] ${a.meta.date} -> ${b.meta.date}   (new value, change vs old)`);
  table(rows, ['view', 'q', 'draws', 'tris', 'fsMpx', 'uplKB', 'updMs', 'rndMs', 'stepMs', 'heapKB', 'dom', 'swMs']);
}
if (A.compare) { compare(JSON.parse(fs.readFileSync(A.compare[0], 'utf8')), JSON.parse(fs.readFileSync(A.compare[1], 'utf8'))); process.exit(0); }
if (A.print) { printRun(JSON.parse(fs.readFileSync(A.print, 'utf8')), A.detail); process.exit(0); }

// ------------------------------------------------------------------------------------------------ run
const W = +(A.w || 1280), Hh = +(A.h || 720), NF = Math.max(1, +(A.frames || 2)), NJ = Math.max(10, +(A['js-frames'] || 60)), NS = Math.max(10, +(A.steps || 240)), AQ_PIN = +(A.aq || 0);
const views = A.views ? A.views.split(',').map(id => { const v = VIEWS.find(v => v.id === id.trim()); if (!v) { console.error('[perf] unknown view ' + id); process.exit(1); } return v; }) : VIEWS.filter(v => !v.extra);
const quals = A.quality ? A.quality.split(',').map(s => s.trim()) : QUALITIES;
for (const q of quals) if (!QUALITIES.includes(q)) { console.error('[perf] unknown quality ' + q); process.exit(1); }
const outPath = path.resolve(A.out || path.join(ROOT, '.perf/run.json'));

let file = A.file ? path.resolve(A.file) : null, tmp = null;
if (!file) {
  const dir = path.join(ROOT, '.shots'); fs.mkdirSync(dir, { recursive: true });
  tmp = file = path.join(dir, `tmp-perf-${process.pid}-${Date.now().toString(36)}.html`);
  try { execFileSync(process.execPath, [path.join(ROOT, 'build.mjs'), file, '--quiet'], { stdio: 'inherit' }); } catch (e) { console.error('[perf] build failed'); process.exit(1); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { chromium } = require('playwright');
// same GL flags as tools/shot.mjs; the two extra flags only expose performance.memory precisely and window.gc()
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const errors = []; let exitCode = 0; const run = { meta: null, views: views.map(v => ({ id: v.id, name: v.name })), results: [], errors };
const t00 = Date.now(), log = s => console.log(`[perf ${((Date.now() - t00) / 1000).toFixed(0).padStart(4)}s] ${s}`);
try {
  const page = await browser.newPage({ viewport: { width: W, height: Hh } });
  const NOISE = /Failed to load resource|fonts\.googleapis|fonts\.gstatic|net::ERR_/;
  page.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) errors.push('console.error: ' + m.text().slice(0, 600)); });
  page.on('pageerror', e => errors.push('pageerror: ' + String((e && e.stack) || e).slice(0, 600)));
  await page.addInitScript({ path: path.join(ROOT, 'tools/perf-inject.js') });
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 0 });
  for (let i = 0; i < 180; i++) { if (await page.evaluate(() => { const l = document.getElementById('loading'); return !l || getComputedStyle(l).display === 'none'; })) break; if (i === 179) throw new Error('boot: loading screen still visible after 180 s'); await sleep(1000); }
  log('booted; starting a new game through the title menu');
  await page.evaluate(() => { const b = document.querySelector('[data-a=new]'); if (b) b.click(); const k = document.querySelector('#xhNewG [data-a=skip]'); if (k) k.click(); });   // 跳過序章: the views assume the sect start
  for (let i = 0; i < 240; i++) {
    // since the character creator: 跳過序章 opens it first; accept the game's own look (no hero change)
    if (await page.evaluate(() => XX.state === 'play' && CH.ok && !!(CH.md && CH.md.gc))) break;
    await page.evaluate(() => { try { if (XX.creator && XX.creator.isOpen && XX.creator.isOpen()) XX.creator.debugAccept(); } catch (e) { } });
    if (i === 239) throw new Error('game did not reach state "play" with the character loaded'); await sleep(500);
  }
  await sleep(1500);
  if (A.fsr) await page.evaluate(m => { window.__FSR_MODE = m; }, A.fsr);
  if (A['eval-file']) {      // --eval-file f.js: page-side script (e.g. a custom hero); may return a promise, awaited before measuring
    const src = fs.readFileSync(path.resolve(A['eval-file']), 'utf8');
    const r = await page.evaluate(async src => { const v = await (0, eval)(src); return v === undefined ? null : JSON.parse(JSON.stringify(v)); }, src);
    log('--eval-file ' + A['eval-file'] + ' → ' + JSON.stringify(r).slice(0, 300));
    await sleep(500);
  }
  // ---- switch to manual frames for good ----
  await page.evaluate(() => __PERF.startManual());
  for (let i = 0; i < 120; i++) { if (await page.evaluate(() => !!__PERF.pending)) break; if (i === 119) throw new Error('could not capture the frame loop callback'); await sleep(500); }
  const gpu = await page.evaluate(({ TAGS, LISTS, AQ_PIN }) => {
    __PERF.armClock();
    window.autoQuality = function () { };                       // pin the auto-quality level (tool only)
    if (AQ.lvl !== AQ_PIN) aqApply(AQ_PIN);
    __PERF.wrapGlobals(TAGS); __PERF.wrapLists(LISTS);
    XX.setState('play'); XX.debug.setLevel(20); XX.debug.give('sw_r_02', 1); XX.debug.give('bd_m_05', 1); XX.debug.step(600, 1 / 30);   // level-up banners play out before the first view
    // page-side scene helper
    __PERF.V = {};
    __PERF.go = (v, q) => {
      const P = S.player, PL = XX.player, V = __PERF.V = {}; __PERF.seed(20261215);
      XX.setQuality(q); if (AQ.lvl !== AQ_PIN) aqApply(AQ_PIN);
      if (window.__FSR_MODE !== undefined) XX.fsr.set(window.__FSR_MODE);   // --fsr off|quality|balanced|perf ([XX fsr] upscaling)
      XX.setState('play'); if (PL.dead) XX.combat.respawn();
      try { XX.debug.clearEnemies(); XX.debug.dummies(0); } catch (e) { }
      XX.debug.resetCd(); PL.hp = PL.hpMax;
      XX.debug.setTod(v.tod == null ? 10 : v.tod);
      XX.debug.tp(v.x, v.z, v.yaw); XX.debug.step(30, 1 / 30);
      XX.debug.tp(v.x, v.z, v.yaw);
      if (v.fly) { V.flyY = hAt(v.x, v.z) + v.fly; P.fly = true; P.air = true; P.y = V.flyY; P.vy = 0; }
      XX.debug.cam(v.cam[0], v.cam[1], v.cam[2]);
      if (v.pre) (0, eval)('(function(V,P,PL){' + v.pre + '\n})')(V, P, PL);
      V.sustain = v.sustain ? (0, eval)('(function(V,P,PL){' + v.sustain + '\n})') : null;
      __PERF.before = () => { if (V.sustain) V.sustain(V, P, PL); };
      __PERF.before(); XX.debug.step(12, 1 / 60); XX.debug.cam(v.cam[0], v.cam[1], v.cam[2]);
      return true;
    };
    __PERF.state = () => ({ pos: XX.debug.pos, cam: Array.from(S.cam.pos).map(v => +v.toFixed(1)), tod: +S.tod.toFixed(2), state: XX.state, dead: !!XX.player.dead, zone: XX.zone && XX.zone.id,
      enemies: XX.enemySys.count, aggro: XX.enemySys.list.filter(e => e.aggro).length, fx: XX.debug.fxCount(), particles: parts.length, canvas: canvas.width + 'x' + canvas.height, render: typeof rndW === 'function' ? rndW() + 'x' + rndH() : canvas.width + 'x' + canvas.height, fsr: XX.fsr ? XX.fsr.get() : 'n/a', q: qName, aq: AQ.lvl,
      errs: XX.errors.length, err: (document.getElementById('err') || {}).textContent || '' });
    __PERF.fbNames = () => { const o = {}; const add = (n, f) => { try { const fb = f(); if (fb) o[__PERF.fbIdOf(fb)] = n; } catch (e) { } };
      add('SF.ms (MSAA scene)', () => SF.ms); add('SF.res (resolve)', () => SF.res); add('RFL.fb (reflection)', () => RFL.fb); add('SM.fb (tree shadow map)', () => SM.fb); add('PM.fb (pad mask)', () => PM.fb); return o; };
    return typeof gpuName === 'string' ? gpuName : '?';
  }, { TAGS, LISTS, AQ_PIN });
  run.meta = { date: new Date().toISOString(), viewport: W + 'x' + Hh, gpu, frames: NF, jsFrames: NJ, steps: NS, aq: AQ_PIN, defaultQuality: DEFAULT_Q,
    note: 'Virtual 60 Hz clock, seeded RNG, auto-quality pinned. sw.* = SwiftShader software rasteriser wall ms: a RELATIVE proxy only. On a real GPU the game boots at quality "med" (software GL boots at "low").' };
  log(`manual frame mode; gpu "${gpu}"`);
  await sleep(7000);                                              // DOM banners (real-time CSS) fade before the first view
  if (A.shots) fs.mkdirSync(path.resolve(A.shots), { recursive: true });

  for (const v of views) for (const q of quals) {
    const t0 = Date.now();
    await page.evaluate(({ v, q }) => { __PERF.go(v, q); __PERF.countFrames(2, __PERF.before); }, { v, q });       // 2 warm-up frames (FBO realloc, instance buffers)
    const g = await page.evaluate(n => { const g = __PERF.countFrames(n, __PERF.before); g.fbNames = __PERF.fbNames(); g.memory = __PERF.memory(); g.state = __PERF.state(); return g; }, NF);
    let sw = null, abl = null;
    if (!A['no-sw']) sw = await page.evaluate(({ n, seg, cb }) => { __PERF.segCb = cb; return __PERF.swFrames(n, __PERF.before, seg); }, { n: NF, cb: !!A['seg-cb'], seg: !A['no-seg'] && (q === DEFAULT_Q || !!A['seg-all'] || !quals.includes(DEFAULT_Q)) });
    if (A.shots) { await page.evaluate(() => { __PERF.frame(); __PERF.syncCanvas(); }); await page.screenshot({ path: path.join(path.resolve(A.shots), `${v.id}_${q}.png`), timeout: 0 }); }
    if (A.ablate && q === DEFAULT_Q) abl = await page.evaluate(({ keys, n }) => __PERF.ablate(keys, n, __PERF.before), { keys: ABLATE, n: 2 });
    const js = await page.evaluate(n => __PERF.timeFrames(n, __PERF.before), NJ);
    const st = await page.evaluate(n => __PERF.timeSteps(n, __PERF.before), NS);
    const end = await page.evaluate(() => __PERF.state());

    // ---- reduce ----
    const n = g.frames, gl = { draws: 0, tris: 0, verts: 0, inst: 0, instDraws: 0, fsPasses: 0, fsMpx: 0 }, passes = {}, detail = [];
    for (const k in g.draw) {
      const d = g.draw[k], [pth, prog] = k.split('|'), b = bucketOf(pth, prog), p = passes[b] || (passes[b] = { draws: 0, tris: 0, verts: 0, inst: 0 });
      for (const f of ['draws', 'tris', 'verts', 'inst']) { p[f] += d[f] / n; gl[f] += d[f] / n; }
      gl.instDraws += d.instDraws / n; gl.fsPasses += d.fs / n; gl.fsMpx += d.fsPx / n / 1e6;
      detail.push({ key: k, bucket: b, draws: d.draws / n, tris: d.tris / n, verts: d.verts / n, inst: d.inst / n, fs: d.fs / n });
    }
    detail.sort((a, b) => b.tris - a.tris || b.draws - a.draws);
    const calls = {}; let uniformCalls = 0, syncCalls = 0, total = 0; const SYNC = /^(getParameter|getError|readPixels|getUniformLocation|getAttribLocation|checkFramebufferStatus|getQueryParameter|getProgramParameter|getShaderParameter|getExtension|clientWaitSync|getSyncParameter|getBufferSubData|finish|getActiveUniform|getUniform|getFramebufferAttachmentParameter|getTexParameter|getBufferParameter|isContextLost)$/;
    const syncBy = {};
    for (const k in g.calls) { const c = g.calls[k] / n; calls[k] = +c.toFixed(2); total += c; if (k.startsWith('uniform')) uniformCalls += c; if (SYNC.test(k)) { syncCalls += c; syncBy[k] = +c.toFixed(2); } }
    const upBy = Object.entries(g.uploads).map(([key, u]) => ({ key, n: u.n / n, bytes: u.bytes / n })).sort((a, b) => b.bytes - a.bytes);
    const typedBy = Object.entries(g.typed.by).map(([key, u]) => ({ key, n: u.n / n, bytes: u.bytes / n })).sort((a, b) => b.n - a.n).slice(0, 25);
    const T = js.tags, ms = k => (T[k] ? T[k].ms : 0);
    const top = Object.entries(T).map(([key, t]) => ({ key, ms: t.ms, n: t.n })).sort((a, b) => b.ms - a.ms);
    const r = {
      view: v.id, quality: q, canvas: g.state.canvas, state: g.state, stateEnd: end,
      gl: Object.assign(gl, { progSwitch: g.progSwitch / n, progRedundant: g.progRedundant / n, uniformCalls, syncCalls, syncBy, glCalls: total,
        blits: g.blits / n, blitMpx: g.blitPx / n / 1e6, clears: g.clears / n, clearMpx: g.clearPx / n / 1e6,
        uploads: { n: (g.bufN + g.texN) / n, bytes: (g.bufBytes + g.texBytes) / n, bufN: g.bufN / n, bufBytes: g.bufBytes / n, texN: g.texN / n, texBytes: g.texBytes / n, by: upBy },
        passes, detail, calls, perFrame: g.perFrame, memory: g.memory,
        fbs: Object.entries(g.fb).map(([id, f]) => ({ id, name: id === 'canvas' ? 'canvas' : (g.fbNames[id] || id), w: f.w, h: f.h, draws: f.draws / n, tris: f.tris / n, clears: f.clears / n })).sort((a, b) => b.draws - a.draws) }),
      js: { frameMs: js.frameMs, frameMsMed: js.frameMsMed, frameMsMax: js.frameMsMax, updateMs: ms('update') + ms('combatTick') + ms('tickRock') + ms('waterfallFX') + ms('edTick'), renderMs: ms('render'),
        otherMs: js.frameMs - (ms('update') + ms('combatTick') + ms('tickRock') + ms('waterfallFX') + ms('edTick') + ms('render')), top, frames: js.frames },
      step: { msPerStep: st.msPerStep, steps: st.steps, heapKBPerStep: st.heapBytesPerStep == null ? null : st.heapBytesPerStep / 1024, top: Object.entries(st.tags).map(([key, t]) => ({ key, ms: t.ms, n: t.n })).sort((a, b) => b.ms - a.ms) },
      gc: { heapKBPerFrame: js.heapBytesPerFrame == null ? null : js.heapBytesPerFrame / 1024, heapSamplesKB: js.heapSamples.map(b => Math.round(b / 1024)), typedPerFrame: g.typed.n / n, typedKBPerFrame: g.typed.bytes / n / 1024, typedBy },
      dom: { perFrame: js.dom.perFrame, type: js.dom.type, top: Object.entries(js.dom.by).map(([key, c]) => ({ key, n: c / js.frames })).sort((a, b) => b.n - a.n).slice(0, 20) },
      sw: null, ablate: abl
    };
    if (sw) { const passMs = {}; if (sw.seg) for (const k in sw.seg) { const b = segBucket(k); passMs[b] = (passMs[b] || 0) + sw.seg[k]; } let segSum = 0; if (sw.seg) for (const k in sw.seg) segSum += sw.seg[k]; r.sw = { segSumMs: segSum, ms: sw.ms, all: sw.all, residualMs: sw.residualMs, submitMs: sw.submitMs, seg: sw.seg, segTotalMs: sw.segTotalMs, passMs: sw.seg ? passMs : null }; }
    run.results.push(r);
    if (end.err.trim() || end.errs) errors.push(`${v.id}@${q}: page errors: ${end.err.trim().slice(0, 300)} / XX.errors=${end.errs}`);
    if (end.dead) errors.push(`${v.id}@${q}: the player died during the measurement (scene not representative)`);
    log(`${v.id.padEnd(7)} ${q.padEnd(5)} ${r.canvas.padEnd(9)} draws ${f0(gl.draws)} tris ${kfmt(gl.tris)} js ${f2(r.js.updateMs)}+${f2(r.js.renderMs)} ms sw ${r.sw ? f0(r.sw.ms) : '-'} ms  enemies ${g.state.enemies} fx ${g.state.fx} parts ${g.state.particles}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  const xe = await page.evaluate(() => ({ le: window.XX_loadErrors || [], xx: XX.errors.slice(0, 20).map(e => e.label + ': ' + String(e.error).split('\n')[0]) }));
  for (const e of xe.le) errors.push('XX_loadErrors: ' + e.file + ': ' + e.error); for (const e of xe.xx) errors.push('XX.errors: ' + e);
} catch (e) { exitCode = 1; errors.push('tool: ' + ((e && e.stack) || e)); }
finally { await Promise.race([browser.close().catch(() => { }), sleep(8000)]); if (tmp && !A.keep) { try { fs.unlinkSync(tmp); } catch (e) { } } }

if (run.meta && run.results.length) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true }); fs.writeFileSync(outPath, JSON.stringify(run));
  printRun(run, A.detail); console.log(`\n[perf] wrote ${outPath} (${(fs.statSync(outPath).size / 1024).toFixed(0)} KB)`);
}
if (errors.length) { exitCode = 1; console.log(`[perf] errors (${errors.length}):\n  ` + [...new Set(errors)].slice(0, 30).join('\n  ')); }
console.log(exitCode ? '[perf] FAIL' : '[perf] OK');
process.exit(exitCode);
