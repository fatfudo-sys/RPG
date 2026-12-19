#!/usr/bin/env node
// 雲夢仙途 build — Node 22, no dependencies.
//   node build.mjs [outPath=dist/index.html] [--no-glb] [--raw-glb] [--no-minify] [--split] [--quiet]
//
// Modes:
//   · default (single-file): dist/index.html with gzip-compressed base64 #clarisGLB (double-click / file:// playable)
//     and lightweight comment/whitespace stripping (--no-minify keeps original formatting & exact line numbers).
//   · --raw-glb: embed claris.glb as uncompressed base64 (for legacy browsers without DecompressionStream).
//   · --split:   output small HTML shell + engine.js + xx-early.js + xx-late.js + assets/claris.glb for web hosting
//     (parallel download, HTTP caching, zero base64 bloat).
//   · --no-glb:  omit claris.glb (character falls back to the procedural figure).
//
// Module rule: each file is wrapped as  try{ (function(){'use strict';<file>
// })() }catch(e){ record }  //# sourceURL=xx/<file name>      (with --no-minify, line numbers match source exactly)
// Modules with NN >= 10 are skipped entirely when XX.game === false (URL hash #dev = the pristine demo).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith('--')));
const outPath = path.resolve(args.find(a => !a.startsWith('--')) || path.join(ROOT, 'dist/index.html'));
const outDir = path.dirname(outPath);
const useMinify = !flags.has('--no-minify');
const useSplit = flags.has('--split');
const useRawGlb = flags.has('--raw-glb');
const useNoGlb = flags.has('--no-glb');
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

// ---- Conservative, zero-dependency JS stripper (comments + leading indent + blank lines) ----
// Preserves strings, template literals (including nested ${...}), regex literals, and line breaks (ASI-safe).
const REGEX_PREV_KW = new Set(['return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await', 'else', 'do', 'instanceof']);
const isIdStart = ch => (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch === 95 || ch === 36 || ch > 127;
const isIdPart = ch => isIdStart(ch) || (ch >= 48 && ch <= 57);

function stripJS(src) {
  const n = src.length;
  const out = [];
  let i = 0;
  let lastCh = 0;         // last emitted char code
  let canRegex = true;    // whether '/' starts a regex literal
  const tmplStack = [];   // brace depths inside template ${...}
  const emit = s => { if (s.length) { out.push(s); lastCh = s.charCodeAt(s.length - 1); } };

  while (i < n) {
    const ch = src.charCodeAt(i);
    const nx = i + 1 < n ? src.charCodeAt(i + 1) : 0;

    // Line comment
    if (ch === 47 && nx === 47) {
      i += 2;
      while (i < n && src.charCodeAt(i) !== 10) i++;
      continue;
    }
    // Block comment
    if (ch === 47 && nx === 42) {
      i += 2;
      while (i < n && !(src.charCodeAt(i) === 42 && src.charCodeAt(i + 1) === 47)) i++;
      i += 2;
      // Preserve a separator space so `a/*c*/b` never becomes `ab`
      const nextCh = i < n ? src.charCodeAt(i) : 0;
      if (isIdPart(lastCh) && isIdPart(nextCh)) emit(' ');
      continue;
    }
    // String literal ('...' or "...")
    if (ch === 39 || ch === 34) {
      const q = ch, s = i++;
      while (i < n) {
        const c = src.charCodeAt(i++);
        if (c === 92 && i < n) i++;
        else if (c === q) break;
      }
      emit(src.slice(s, i));
      canRegex = false;
      continue;
    }
    // Template literal (`...`)
    if (ch === 96) {
      const s = i++;
      while (i < n) {
        const c = src.charCodeAt(i);
        if (c === 92 && i + 1 < n) { i += 2; continue; }
        if (c === 36 && src.charCodeAt(i + 1) === 123) {
          i += 2; tmplStack.push(0); canRegex = true;
          break;
        }
        i++;
        if (c === 96) { canRegex = false; break; }
      }
      emit(src.slice(s, i));
      continue;
    }
    // Closing brace of template expression ${...} -> resume template
    if (ch === 125 && tmplStack.length) {
      const top = tmplStack[tmplStack.length - 1];
      if (top === 0) {
        tmplStack.pop();
        const s = i++;
        while (i < n) {
          const c = src.charCodeAt(i);
          if (c === 92 && i + 1 < n) { i += 2; continue; }
          if (c === 36 && src.charCodeAt(i + 1) === 123) {
            i += 2; tmplStack.push(0); canRegex = true;
            break;
          }
          i++;
          if (c === 96) { canRegex = false; break; }
        }
        emit(src.slice(s, i));
        continue;
      } else {
        tmplStack[tmplStack.length - 1] = top - 1;
      }
    } else if (ch === 123 && tmplStack.length) {
      tmplStack[tmplStack.length - 1]++;
    }
    // Regex literal
    if (ch === 47 && canRegex) {
      const s = i++;
      let inClass = false;
      while (i < n) {
        const c = src.charCodeAt(i++);
        if (c === 92 && i < n) i++;
        else if (c === 91) inClass = true;
        else if (c === 93) inClass = false;
        else if (c === 47 && !inClass) break;
        else if (c === 10) break;
      }
      while (i < n && isIdStart(src.charCodeAt(i))) i++;
      emit(src.slice(s, i));
      canRegex = false;
      continue;
    }
    // Identifier / Keyword
    if (isIdStart(ch)) {
      const s = i++;
      while (i < n && isIdPart(src.charCodeAt(i))) i++;
      const w = src.slice(s, i);
      emit(w);
      canRegex = REGEX_PREV_KW.has(w);
      continue;
    }
    // Number
    if (ch >= 48 && ch <= 57) {
      const s = i++;
      while (i < n && (isIdPart(src.charCodeAt(i)) || src.charCodeAt(i) === 46)) i++;
      emit(src.slice(s, i));
      canRegex = false;
      continue;
    }
    // Whitespace
    if (ch === 32 || ch === 9 || ch === 13) {
      if (lastCh && lastCh !== 10 && lastCh !== 32) emit(' ');
      i++;
      while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9 || src.charCodeAt(i) === 13)) i++;
      continue;
    }
    if (ch === 10) {
      if (lastCh === 32 && out.length && out[out.length - 1] === ' ') {
        out.pop();
        const prev = out.length ? out[out.length - 1] : '';
        lastCh = prev.length ? prev.charCodeAt(prev.length - 1) : 0;
      }
      if (lastCh && lastCh !== 10) emit('\n');
      i++;
      continue;
    }
    // Punctuators
    const cStr = src[i++];
    if (cStr === '{' || cStr === '(' || cStr === '[' || cStr === ',' || cStr === ';' || cStr === ':' ||
        cStr === '?' || cStr === '=' || cStr === '!' || cStr === '&' || cStr === '|' || cStr === '+' ||
        cStr === '-' || cStr === '*' || cStr === '%' || cStr === '^' || cStr === '~' || cStr === '<' || cStr === '>') {
      canRegex = true;
    } else if (cStr === ')' || cStr === ']' || cStr === '}') {
      canRegex = cStr === '}';
    } else {
      canRegex = false;
    }
    emit(cStr);
  }
  return out.join('');
}

const rawMainJS = engine.slice(iOpen + '\n<script>\n'.length, iClose);
const mainJS = useMinify ? stripJS(rawMainJS) : rawMainJS;
let ok = check(mainJS, 'src/engine.html <script>');
if (useMinify && !ok) {
  console.warn('[build] stripJS failed check on src/engine.html — retrying with raw main script');
}
const finalMainJS = (useMinify && ok) ? escJS(mainJS) : rawMainJS;
if (useMinify && !ok) ok = check(rawMainJS, 'src/engine.html <script>');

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

const earlySrc = [], lateSrc = [];
const earlyTags = [], lateTags = [];
let rawModBytes = 0, outModBytes = 0;

for (const f of files) {
  const codeRaw = fs.readFileSync(path.join(xxDir, f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  rawModBytes += Buffer.byteLength(codeRaw);
  const code = useMinify ? stripJS(codeRaw) : codeRaw;
  const isEarly = +f.slice(0, 2) < 10;
  const guard = isEarly ? '' : 'if(!window.XX||window.XX.game!==false)';
  // With --no-minify there is no newline between wrapper head and file so line numbers match source files 1:1.
  const wrapped =
    `try{${guard}(function(){'use strict';${code}\n})()}catch(e){console.error('[XX load] ${f}',e);` +
    `(window.XX_loadErrors=window.XX_loadErrors||[]).push({file:'${f}',error:String(e&&e.stack||e)});` +
    `if(typeof reportError==='function')reportError('[XX load] ${f}: '+(e&&e.stack||e))}`;
  const checkedText = useSplit ? wrapped : escJS(wrapped);
  let modOk = check(checkedText, 'src/xx/' + f);
  let finalText = checkedText;
  if (!modOk && useMinify) {
    // Safety fallback to unminified source for this module only
    const rawWrapped =
      `try{${guard}(function(){'use strict';${codeRaw}\n})()}catch(e){console.error('[XX load] ${f}',e);` +
      `(window.XX_loadErrors=window.XX_loadErrors||[]).push({file:'${f}',error:String(e&&e.stack||e)});` +
      `if(typeof reportError==='function')reportError('[XX load] ${f}: '+(e&&e.stack||e))}`;
    finalText = useSplit ? rawWrapped : escJS(rawWrapped);
    modOk = check(finalText, 'src/xx/' + f);
    if (modOk) console.warn(`[build] stripJS fallback to raw for src/xx/${f}`);
  }
  if (!modOk) { ok = false; continue; }
  outModBytes += Buffer.byteLength(finalText);
  if (!useSplit && /String\.raw/.test(codeRaw) && finalText.includes('\\x3c') && /<\/script|<!--/i.test(codeRaw))
    console.warn(`[build] warning: src/xx/${f} uses String.raw and contains "</script" or "<!--": inside String.raw the escape \\x3c is kept literally`);
  const withUrl = `${finalText}\n//# sourceURL=xx/${f}\n`;
  if (isEarly) {
    earlySrc.push(withUrl);
    earlyTags.push(`<script data-xx="${f}">${withUrl}</script>\n`);
  } else {
    lateSrc.push(withUrl);
    lateTags.push(`<script data-xx="${f}">${withUrl}</script>\n`);
  }
}
if (!ok) fail('build aborted');

const head = engine.slice(0, iOpen + 1); // up to and including the newline before <script>
fs.mkdirSync(outDir, { recursive: true });

const glbPath = path.join(ROOT, 'assets/claris.glb');
const hasGlb = !useNoGlb && fs.existsSync(glbPath);
if (!useNoGlb && !hasGlb) console.warn('[build] assets/claris.glb missing — the character falls back to the procedural figure');

if (useSplit) {
  // ---- Split web-deployment build ----
  const earlyFile = path.join(outDir, 'xx-early.js');
  const engineFile = path.join(outDir, 'engine.js');
  const lateFile = path.join(outDir, 'xx-late.js');
  fs.writeFileSync(earlyFile, earlySrc.join('\n'));
  fs.writeFileSync(engineFile, finalMainJS);
  fs.writeFileSync(lateFile, lateSrc.join('\n'));
  let glbNote = 'none';
  let glbTag = '';
  if (hasGlb) {
    const dstGlb = path.join(outDir, 'assets/claris.glb');
    fs.mkdirSync(path.dirname(dstGlb), { recursive: true });
    fs.copyFileSync(glbPath, dstGlb);
    glbTag = `<script>window.XX_CLARIS_SRC="./assets/claris.glb";</script>\n`;
    glbNote = `${(fs.statSync(dstGlb).size / 1048576).toFixed(2)} MB (external)`;
  }
  const html = head + glbTag +
    `<script defer src="./xx-early.js"></script>\n` +
    `<script defer src="./engine.js"></script>\n` +
    `<script defer src="./xx-late.js"></script>\n` +
    '</body>\n</html>\n';
  fs.writeFileSync(outPath, html);
  const totalSplit = fs.statSync(outPath).size + fs.statSync(earlyFile).size + fs.statSync(engineFile).size + fs.statSync(lateFile).size;
  log(`[build --split] ${path.relative(process.cwd(), outPath)} ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB ` +
    `(JS ${(totalSplit / 1048576).toFixed(2)} MB, mods ${(rawModBytes / 1024).toFixed(0)}→${(outModBytes / 1024).toFixed(0)} KB, glb ${glbNote}, minify=${useMinify})`);
} else {
  // ---- Single-file offline build ----
  let glbTag = '';
  let glbNote = '0.00 MB';
  if (hasGlb) {
    const rawBuf = fs.readFileSync(glbPath);
    if (useRawGlb) {
      const b64 = rawBuf.toString('base64');
      glbTag = `<script type="application/octet-stream" id="clarisGLB">${b64}</script>\n`;
      glbNote = `${(glbTag.length / 1048576).toFixed(2)} MB (raw b64)`;
    } else {
      const gz = zlib.gzipSync(rawBuf, { level: 9 });
      const b64 = gz.toString('base64');
      glbTag = `<script type="application/octet-stream" id="clarisGLB" data-enc="gzip">${b64}</script>\n`;
      glbNote = `${(glbTag.length / 1048576).toFixed(2)} MB (gzip b64 from ${(rawBuf.length / 1048576).toFixed(2)} MB)`;
    }
  }
  const mainTag = `<script>\n${finalMainJS}</script>`;
  const out = head + earlyTags.join('') + mainTag + '\n' + lateTags.join('') + glbTag + '</body>\n</html>\n';
  fs.writeFileSync(outPath, out);
  const nl = t => { let c = 0; for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) === 10) c++; return c; };
  const engineOffset = nl(earlyTags.join(''));
  if (!useMinify) log(`[build] stack traces: xx/NN-name.js:LINE = src/xx file line; <built html>:LINE = src/engine.html line LINE-${engineOffset} (main script)`);
  log(`[build] ${path.relative(process.cwd(), outPath) || outPath}  ${(Buffer.byteLength(out) / 1048576).toFixed(2)} MB  ` +
    `(main ${(rawMainJS.length / 1024).toFixed(0)}→${(finalMainJS.length / 1024).toFixed(0)} KB, ` +
    `mods ${(rawModBytes / 1024).toFixed(0)}→${(outModBytes / 1024).toFixed(0)} KB, ` +
    `glb ${glbNote}, minify=${useMinify})`);
}
