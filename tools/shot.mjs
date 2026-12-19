#!/usr/bin/env node
// Headless build + run + screenshot + error report for 雲夢仙途.
//
//   node tools/shot.mjs --out /path/x.png [--wait 20000] [--w 960 --h 540]
//                       [--eval "js"] [--eval-file f.js] [--keys "KeyQ,KeyW:1500,down:ShiftLeft"] [--after 4000]
//                       [--no-shot] [--url-hash "#dev"] [--steps steps.json] [--file built.html] [--keep]
//                       [--hang 30] [--eval-timeout 300]
//
// · Builds to a unique temp file (.shots/tmp-*.html), so parallel runs never collide. --file skips the build.
// · --wait: minimum ms after page load before the first step (the software renderer needs ~20 s for the first
//   frames); the tool additionally waits (up to 90 s more) until the loading screen is gone.
// · --eval / --eval-file: JavaScript run in the page as the body of an async function — use `return` to print a
//   JSON-serialisable result. Engine globals (S, XX, hAt …) are in scope.
// · --keys: comma-separated KeyboardEvent codes sent as real key events before the eval:
//     "KeyQ"        tap (down, 30 ms, up)
//     "KeyW:1500"   hold: down, wait 1500 ms, up          (the renderer runs at ~1 fps: hold for seconds, not ms)
//     "down:KeyW"   press and keep held (also across later steps) …  "up:KeyW" releases it
//     "wait:800"    just wait
// · --after: ms to wait after the eval before the screenshot.
// · --steps file.json: [{ "keys": "KeyQ", "eval": "…", "evalFile": "f.js", "after": 2000, "out": "a.png" }, …]
//   several eval/shot steps in ONE browser launch (each launch costs ~25 s). CLI --eval/--out form step 0.
// · Prints: step results, console errors / page errors, window.XX_loadErrors, the engine #err text, XX.errors,
//   and whether the frame loop is alive: the frame counter must advance AFTER the last step.
// · Watchdog: when the page's main thread stops answering for --hang seconds (default 30; an endless loop in a
//   tick / AI / scatter callback), or one eval runs longer than --eval-timeout seconds (default 300), the tool
//   prints "[shot] page hung …" with what it collected so far and exits 1 — it never blocks forever.
// · Stack traces: module frames read xx/NN-name.js:LINE (source line numbers, via sourceURL); frames in the built
//   html are rewritten to src/engine.html:LINE.
// Exit code 1 on any error, a dead loop or a hang.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

// ---- args ----
const A = {}; const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) continue;
  const k = a.slice(2);
  if (['no-shot', 'keep', 'help', 'quiet'].includes(k)) A[k] = true;
  else A[k] = argv[++i];
}
if (A.help) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 30).join('\n')); process.exit(0); }
const W = +(A.w || 960), Hh = +(A.h || 540), WAIT = +(A.wait || 20000);
const HANG = Math.max(5, +(A.hang || 30)) * 1000, EVAL_MAX = Math.max(10, +(A['eval-timeout'] || 300)) * 1000;

let steps = [];
if (A.eval || A['eval-file'] || A.keys || A.out || A.after) {
  steps.push({ eval: A.eval, evalFile: A['eval-file'], keys: A.keys, after: A.after != null ? +A.after : undefined, out: A['no-shot'] ? null : A.out });
}
if (A.steps) steps = steps.concat(JSON.parse(fs.readFileSync(path.resolve(A.steps), 'utf8')));
if (!steps.length) steps.push({ out: A['no-shot'] ? null : A.out });

// ---- build ----
let file = A.file ? path.resolve(A.file) : null, tmp = null;
if (!file) {
  const dir = path.join(ROOT, '.shots'); fs.mkdirSync(dir, { recursive: true });
  tmp = file = path.join(dir, `tmp-${process.pid}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.html`);
  try { execFileSync(process.execPath, [path.join(ROOT, 'build.mjs'), file, '--quiet'], { stdio: 'inherit' }); }
  catch (e) { console.error('[shot] build failed'); process.exit(1); }
}

// ---- stack-trace line mapping: built html line -> src/engine.html line (module frames already carry sourceURL names) ----
const fileURL = pathToFileURL(file).href;
let mapLine = null;
try {
  const MARK = "\n<script>\n'use strict';";
  const built = fs.readFileSync(file, 'utf8'), src = fs.readFileSync(path.join(ROOT, 'src/engine.html'), 'utf8');
  const ib = built.indexOf(MARK), is = src.indexOf(MARK);
  if (ib >= 0 && is >= 0) {
    const nl = (t, end) => { let c = 0; for (let i = 0; i < end; i++) if (t.charCodeAt(i) === 10) c++; return c; };
    const off = nl(built, ib) - nl(src, is), first = nl(built, ib) + 2, last = nl(built, built.indexOf('</script>', ib)) + 1;
    mapLine = l => (l >= first && l <= last) ? 'src/engine.html:' + (l - off) : null;
  }
} catch (e) { /* --file built elsewhere: keep raw line numbers */ }
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const reLoc = new RegExp('(?:' + esc(fileURL) + '|' + esc('file://' + file) + ')(?:#[^\\s:)]*)?:(\\d+)', 'g');
const fixTrace = t => String(t).replace(reLoc, (m, l) => (mapLine && mapLine(+l)) || (path.basename(file) + ':' + l));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const { chromium } = require('playwright');
let exitCode = 0;
const errors = [], warns = [];
class Hang extends Error { }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
let page = null;
// Resolve like `promise`, but reject with Hang when the page's main thread stops answering for HANG ms
// (a trivial evaluate is used as heartbeat: it cannot run while a synchronous loop blocks the page) or after maxMs.
function watched(promise, what, maxMs) {
  let done = false;
  const mark = () => { done = true; };
  promise.then(mark, mark);
  const beat = (async () => {
    while (!done) {
      await sleep(2500); if (done) return;
      const ok = await Promise.race([page.evaluate(() => 1).then(() => true, () => true), sleep(HANG).then(() => false)]);
      if (!ok && !done) throw new Hang(`${what}: the page did not answer for ${HANG / 1000} s (endless loop in page code?)`);
    }
  })();
  const cap = (async () => {
    const t0 = Date.now();
    while (!done && Date.now() - t0 < maxMs) await sleep(500);
    if (!done) throw new Hang(`${what}: still running after ${Math.round(maxMs / 1000)} s`);
  })();
  return Promise.race([promise, beat.then(() => promise), cap.then(() => promise)]);
}
const ev = (fn, arg, what, maxMs) => watched(page.evaluate(fn, arg), what || 'evaluate', maxMs || HANG + 15000);

function report(info, live) {
  if (info) console.log(`[shot] game=${info.game} state=${info.state} canvas=${info.canvas} fps=${info.fps} gpu=${info.gpu}`);
  if (live) console.log(`[shot] loop ${live.alive ? 'ALIVE' : 'DEAD'} (after the last step: frame ${live.p0.frame} -> ${live.p1.frame}, time ${live.p0.time != null ? live.p0.time.toFixed(2) : null} -> ${live.p1.time != null ? live.p1.time.toFixed(2) : null} in ${(live.ms / 1000).toFixed(1)} s)`);
  if (warns.length && !A.quiet) console.log('[shot] warnings (ignored):\n  ' + [...new Set(warns)].slice(0, 12).join('\n  '));
  const section = (title, arr) => { if (arr.length) { exitCode = 1; console.log(`[shot] ${title} (${arr.length}):\n  ` + arr.slice(0, 30).map(fixTrace).join('\n  ')); } };
  section('console / page errors', errors);
  if (info) {
    section('XX_loadErrors', info.loadErrors.map(e => e.file + ': ' + e.error));
    section('XX.errors', info.xxErrors.map(e => e.label + ': ' + e.error));
    if (info.err.trim()) { exitCode = 1; console.log('[shot] #err box:\n  ' + fixTrace(info.err.trim()).split('\n').join('\n  ')); }
  }
  if (live && !live.alive) exitCode = 1;
}

try {
  page = await browser.newPage({ viewport: { width: W, height: Hh } });
  const NOISE = /Failed to load resource|fonts\.googleapis|fonts\.gstatic|net::ERR_/;
  page.on('console', m => {
    if (m.type() !== 'error') { if (m.type() === 'warning' && /\[XX/.test(m.text())) warns.push(m.text().slice(0, 300)); return; }
    const t = m.text(); (NOISE.test(t) ? warns : errors).push('console.error: ' + t.slice(0, 1200));
  });
  page.on('pageerror', e => errors.push('pageerror: ' + String((e && e.stack) || e).slice(0, 1200)));

  const t0 = Date.now();
  // a module that loops forever at load time never lets 'load' fire
  await Promise.race([
    page.goto(fileURL + (A['url-hash'] || ''), { waitUntil: 'load', timeout: 0 }),
    sleep(120000).then(() => { throw new Hang('page load: no load event after 120 s (endless loop at module top level?)'); })
  ]);
  await sleep(WAIT);
  // wait until the loader is gone (boot finished) — at most 90 s more
  for (let i = 0; i < 90; i++) {
    const gone = await ev(() => { const l = document.getElementById('loading'); return !l || getComputedStyle(l).display === 'none'; }, null, 'boot');
    if (gone) break;
    if (i === 89) errors.push('boot: loading screen still visible after ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
    await sleep(1000);
  }
  const probe = () => ev(() => ({
    frame: (window.XX && typeof XX.frame === 'number') ? XX.frame : null,
    time: (() => { try { return time; } catch (e) { return null; } })()
  }), null, 'liveness probe');

  // ---- steps ----
  const held = new Set();
  async function doKeys(spec) {
    for (const tok of String(spec).split(',').map(s => s.trim()).filter(Boolean)) {
      let m;
      if ((m = /^wait:(\d+)$/i.exec(tok))) { await sleep(+m[1]); continue; }
      if ((m = /^(down|up):(.+)$/i.exec(tok))) {
        if (m[1].toLowerCase() === 'down') { await page.keyboard.down(m[2]); held.add(m[2]); } else { await page.keyboard.up(m[2]); held.delete(m[2]); }
        await sleep(30); continue;
      }
      m = /^(.+?):(\d+)$/.exec(tok);
      const key = m ? m[1] : tok, ms = m ? +m[2] : 30;
      await page.keyboard.down(key); await sleep(ms); await page.keyboard.up(key); await sleep(30);
    }
  }
  let n = 0;
  for (const st of steps) {
    const tag = `[step ${n++}]`;
    if (st.keys) await watched(doKeys(st.keys), tag + ' keys', EVAL_MAX);
    let src = st.eval;
    if (st.evalFile) src = fs.readFileSync(path.resolve(st.evalFile), 'utf8');
    if (src) {
      try {
        const res = await ev(async code => {
          const fn = (0, eval)('(async()=>{' + code + '\n})');
          const r = await fn();
          return r === undefined ? '(undefined)' : JSON.stringify(r);
        }, src, tag + ' eval', st.timeout ? +st.timeout * 1000 : EVAL_MAX);
        console.log(`${tag} result: ${res}`);
      } catch (e) { if (e instanceof Hang) throw e; errors.push(`${tag} eval threw: ${String(e).slice(0, 1500)}`); }
    }
    if (st.after) await sleep(+st.after);
    if (st.out) {
      const o = path.resolve(st.out); fs.mkdirSync(path.dirname(o), { recursive: true });
      await watched(page.screenshot({ path: o, timeout: 0 }), tag + ' screenshot', HANG + 30000);
      console.log(`${tag} screenshot: ${o}`);
    }
  }
  for (const k of held) await page.keyboard.up(k).catch(() => { });

  // ---- liveness: a fresh baseline AFTER the last step; the loop must advance from there ----
  const p0 = await probe(), tp0 = Date.now();
  let alive = false, p1 = p0;
  for (let i = 0; i < 12 && !alive; i++) {
    await sleep(1000);
    p1 = await probe();
    alive = (p0.frame != null && p1.frame > p0.frame) || (p0.time != null && p1.time > p0.time);
  }
  const live = { alive, p0, p1, ms: Date.now() - tp0 };

  const info = await ev(() => ({
    loadErrors: window.XX_loadErrors || [],
    err: (document.getElementById('err') || {}).textContent || '',
    xxErrors: (window.XX && XX.errors) ? XX.errors.slice(0, 30) : [],
    game: window.XX ? XX.game : null, state: window.XX ? XX.state : null,
    fps: (document.getElementById('pFps') || {}).textContent, gpu: (document.getElementById('pGpuName') || {}).textContent,
    canvas: (() => { const c = document.getElementById('gl'); return c ? c.width + 'x' + c.height : null; })()
  }), null, 'error report');

  report(info, live);
  console.log(exitCode ? '[shot] FAIL' : '[shot] OK — no errors');
} catch (e) {
  exitCode = 1;
  if (e instanceof Hang) { report(null, null); console.log('[shot] page hung — ' + e.message); console.log('[shot] FAIL'); }
  else console.error('[shot] tool error: ' + ((e && e.stack) || e));
} finally {
  // a hung renderer can also make close() wait: never longer than 8 s
  await Promise.race([browser.close().catch(() => { }), sleep(8000)]);
  if (tmp && !A.keep) { try { fs.unlinkSync(tmp); } catch (e) { } }
}
process.exit(exitCode);
