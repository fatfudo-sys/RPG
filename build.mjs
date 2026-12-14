#!/usr/bin/env node
// 雲夢仙途 build — Node 22, no dependencies.
//   node build.mjs [outPath=dist/index.html] [--no-glb] [--quiet]
//
// dist = src/engine.html with
//   · every src/xx/NN-*.js with NN < 10 inlined as its own classic <script> BEFORE the engine's main <script>
//   · every other src/xx/NN-*.js inlined as its own classic <script> AFTER the main script (sorted by file name)
//   · assets/claris.glb appended as <script type="application/octet-stream" id="clarisGLB"> (base64)
//
// Module rule: each file is wrapped as  try{ (function(){'use strict';<file>
// })() }catch(e){ record }  //# sourceURL=xx/<file name>      (the wrapper adds no line before the file's first line) so
//   · run-time stack traces of module code read  xx/NN-name.js:LINE:COL  with the SOURCE file's line numbers;
//     engine frames read  <built html>:LINE — the build prints the offset to src/engine.html (tools/shot.mjs converts them);
//   · a load-time throw in one module never stops the others (it is logged with console.error('[XX load] file', e),
//     pushed to window.XX_loadErrors and, once the engine is up, shown in the #err box);
//   · NOTHING a module declares at top level is global — attach everything to window.XX (or window.XX_* hooks);
//   · a top-level `return` is legal in a module (early exit);
//   · engine globals (S, gl, hAt, update, render …) are readable, and function declarations are rebindable
//     (`update = function(dt){…}` works; strict mode only forbids creating NEW implicit globals).
//   · modules with NN >= 10 are skipped entirely when XX.game === false (URL hash #dev = the pristine demo).
// A module with a syntax error fails the build (a syntax error cannot be caught at run time). The check runs on the
// text exactly as it is embedded, i.e. after escaping: "</script" -> "\x3c/script" and "<!--" -> "\x3c!--" (both would
// otherwise break the HTML tokenizer). \x3c is the same character in string literals, regular expressions (also /u, /v)
// and cooked template literals. It is NOT the same in String.raw`…` (the raw text gains "\x3c") — write such
// sequences as '<' + '/script' there; in code position (outside any literal) the build fails with a syntax error.
// Every *.js in src/xx must be named NN-name.js (two digits): anything else fails the build instead of silently vanishing.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith('--')));
const outPath = path.resolve(args.find(a => !a.startsWith('--')) || path.join(ROOT, 'dist/index.html'));
const log = (...a) => { if (!flags.has('--quiet')) console.log(...a); };

const enginePath = path.join(ROOT, 'src/engine.html');
const engine = fs.readFileSync(enginePath, 'utf8');

// ---- locate the engine's single main <script> ----
const OPEN = "\n<script>\n'use strict';";
const iOpen = engine.indexOf(OPEN);
if (iOpen < 0 || engine.indexOf(OPEN, iOpen + 1) >= 0) fail('cannot locate the unique main <script> in src/engine.html');
const iClose = engine.indexOf('</script>', iOpen);
if (iClose < 0) fail('main <script> is not closed');
if (/<script/i.test(engine.slice(iClose + 9))) fail('unexpected <script> after the main script in src/engine.html');

function fail(msg) { console.error('[build] ' + msg); process.exit(1); }
function check(code, name) {
  try { new vm.Script(code, { filename: name }); return true; }
  catch (e) { console.error(`[build] SYNTAX ERROR in ${name}: ${e.message}\n${(e.stack || '').split('\n').slice(0, 4).join('\n')}`); return false; }
}
// "</script" would close the tag early and "<!--" switches the HTML tokenizer into a script-escaped state.
const escJS = s => s.replace(/<(\/script)/gi, '\\x3c$1').replace(/<(!--)/g, '\\x3c$1');

let ok = check(engine.slice(iOpen + '\n<script>\n'.length, iClose), 'src/engine.html <script>');

// ---- modules ----
const xxDir = path.join(ROOT, 'src/xx');
const MOD = /^\d\d-[\w.-]+\.js$/;
const all = fs.existsSync(xxDir) ? fs.readdirSync(xxDir).sort() : [];
const files = all.filter(f => MOD.test(f));
for (const f of all) {
  if (/\.(m?js|cjs)$/i.test(f) && !MOD.test(f)) {
    console.error(`[build] src/xx/${f}: not a module name. Modules must be named NN-name.js (two digits, e.g. 60-combat.js); ` +
      'this file would be left out of the game. Rename it or move it out of src/xx.');
    ok = false;
  }
}
const early = [], late = [];
for (const f of files) {
  const code = fs.readFileSync(path.join(xxDir, f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const isEarly = +f.slice(0, 2) < 10;
  const guard = isEarly ? '' : 'if(!window.XX||window.XX.game!==false)';
  // no newline between the wrapper head and the file: line N of the script is line N of the source file
  const wrapped = escJS(
    `try{${guard}(function(){'use strict';${code}\n})()}catch(e){console.error('[XX load] ${f}',e);` +
    `(window.XX_loadErrors=window.XX_loadErrors||[]).push({file:'${f}',error:String(e&&e.stack||e)});` +
    `if(typeof reportError==='function')reportError('[XX load] ${f}: '+(e&&e.stack||e))}`);
  // checked AFTER escaping: this is the text the browser parses
  if (!check(wrapped, 'src/xx/' + f)) { ok = false; continue; }
  if (/String\.raw/.test(code) && wrapped.includes('\\x3c') && /<\/script|<!--/i.test(code))
    console.warn(`[build] warning: src/xx/${f} uses String.raw and contains "</script" or "<!--": inside String.raw the escape \\x3c is kept literally`);
  (isEarly ? early : late).push(`<script data-xx="${f}">${wrapped}\n//# sourceURL=xx/${f}\n</script>\n`);
}
if (!ok) fail('build aborted');

// ---- Claris GLB ----
let glb = '';
if (!flags.has('--no-glb')) {
  const glbPath = path.join(ROOT, 'assets/claris.glb');
  if (fs.existsSync(glbPath)) glb = `<script type="application/octet-stream" id="clarisGLB">${fs.readFileSync(glbPath).toString('base64')}</script>\n`;
  else console.warn('[build] assets/claris.glb missing — the character falls back to the procedural figure');
}

const head = engine.slice(0, iOpen + 1);              // up to and including the newline before <script>
const main = engine.slice(iOpen + 1, iClose + 9);     // <script> … </script>
const out = head + early.join('') + main + '\n' + late.join('') + glb + '</body>\n</html>\n';

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, out);
// line offset of engine code: line L of the built file = line L - engineOffset of src/engine.html (modules: see sourceURL)
const nl = t => { let c = 0; for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) === 10) c++; return c; };
const engineOffset = nl(early.join(''));
log(`[build] stack traces: xx/NN-name.js:LINE = src/xx file line; <built html>:LINE = src/engine.html line LINE-${engineOffset} (main script)`);
log(`[build] ${path.relative(process.cwd(), outPath) || outPath}  ${(Buffer.byteLength(out) / 1048576).toFixed(2)} MB  ` +
  `(engine ${(engine.length / 1024).toFixed(0)} KB, early [${files.filter(f => +f.slice(0, 2) < 10).join(', ')}], late [${files.filter(f => +f.slice(0, 2) >= 10).join(', ')}], glb ${(glb.length / 1048576).toFixed(2)} MB)`);
