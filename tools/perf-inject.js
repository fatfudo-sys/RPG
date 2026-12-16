// In-page instrumentation for tools/perf.mjs. Injected with page.addInitScript BEFORE any page script runs.
// Nothing in here ships with the game. It exposes window.__PERF:
//   · manual frame stepping (the engine's rAF loop callback is captured; frames are driven with a virtual 60 Hz clock)
//   · WebGL2 context wrappers: draw calls / triangles / instances per "path|program", uploads, state calls, FBO usage
//   · pass tagging by rebinding the engine's global functions and wrapping the XX hook-list callbacks
//   · JS timing per tag, DOM-mutation counting, typed-array allocation counting, heap deltas
//   · software-GL wall time per frame and per pass segment (forced sync through a scratch FBO readPixels)
(() => {
  'use strict';
  const realNow = performance.now.bind(performance);
  const realRAF = window.requestAnimationFrame.bind(window);
  const realRandom = Math.random;
  const PERF = window.__PERF = { manual: false, pending: null, clock: 0, mode: 'off', gl: null, realNow };

  // ------------------------------------------------------------------ clock / rAF / RNG
  window.requestAnimationFrame = function (cb) {
    if (PERF.manual && typeof cb === 'function' && cb.name === 'loop') { PERF.pending = cb; return 0; }
    return realRAF(cb);
  };
  performance.now = () => (PERF.virtual ? PERF.clock : realNow());
  PERF.startManual = () => { PERF.manual = true; };
  PERF.armClock = () => { PERF.clock = realNow(); PERF.virtual = true; };
  PERF.frame = dtMs => {
    const cb = PERF.pending; if (!cb) throw new Error('perf: no pending loop callback (frame loop dead?)');
    PERF.pending = null; PERF.clock += dtMs || 1000 / 60; cb(PERF.clock);
  };
  PERF.seed = s => {
    let a = (s >>> 0) || 1;
    Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  };
  PERF.unseed = () => { Math.random = realRandom; };

  // ------------------------------------------------------------------ tag stack (pass attribution + JS timing)
  let path = '', depth = 0; const pathStack = [], nameStack = [];
  let T = Object.create(null);                 // JS time per path: {ms, n}
  let swSeg = Object.create(null), swLast = 0, swPrev = 'start';   // software-GL wall ms per top-level render segment
  function enter(name) {
    pathStack[depth] = path; nameStack[depth] = name; depth++; path = path ? path + '>' + name : name;
    if (PERF.mode === 'sw') { if (name === 'render' && depth === 1) { PERF.sync(); swLast = realNow(); swPrev = 'start'; } else if (depth === 2 && nameStack[0] === 'render') swMark('gap:' + swPrev + '>' + name); }
    return PERF.mode === 'time' ? realNow() : 0;
  }
  function exit(name, t0) {
    if (PERF.mode === 'time') { const d = realNow() - t0, e = T[path] || (T[path] = { ms: 0, n: 0 }); e.ms += d; e.n++; }
    else if (PERF.mode === 'sw') { if (depth === 2 && nameStack[0] === 'render') { swMark(name); swPrev = name; } else if (depth === 1 && name === 'render') swMark('gap:' + swPrev + '>end'); }
    depth--; path = pathStack[depth];
  }
  function swMark(key) { PERF.sync(); const t = realNow(); swSeg[key] = (swSeg[key] || 0) + (t - swLast); swLast = t; }
  // --seg-cb: in sw mode, additionally sync around every XX hook-list callback ("list:name") and record its own
  // software-GL wall time under seg["cb:list:name"] (the extra syncs add a little to the enclosing segment)
  const tagFn = (name, f) => {
    const isCb = name.indexOf(':') > 0;
    return function () {
      let c0 = 0; if (isCb && PERF.mode === 'sw' && PERF.segCb) { PERF.sync(); c0 = realNow(); }
      const t0 = enter(name);
      try { return f.apply(this, arguments); } finally {
        exit(name, t0);
        if (c0) { PERF.sync(); const k = 'cb:' + name; swSeg[k] = (swSeg[k] || 0) + (realNow() - c0); }
      }
    };
  };

  // engine globals (function declarations of the classic script are rebindable window properties)
  const savedGlobals = Object.create(null); PERF.skip = Object.create(null);
  PERF.wrapGlobals = names => {
    const done = [];
    for (const n of names) {
      if (savedGlobals[n] || typeof window[n] !== 'function') continue;
      const f = window[n]; savedGlobals[n] = f; const w = tagFn(n, f);
      window[n] = function () { if (PERF.skip[n]) return undefined; return w.apply(this, arguments); };
      done.push(n);
    }
    return done;
  };
  PERF.unwrapGlobals = () => { for (const n in savedGlobals) { window[n] = savedGlobals[n]; delete savedGlobals[n]; } };
  // XX hook lists: entries are replaced by tagged wrappers; indexOf is patched so unregister closures still find them
  const wrappedLists = [];
  PERF.wrapLists = names => {
    for (const ln of names) {
      const list = window.XX && XX[ln]; if (!Array.isArray(list) || list.__perf) continue;
      const map = new Map();
      for (let i = 0; i < list.length; i++) {
        const f = list[i]; if (typeof f !== 'function') continue;
        const label = ln + ':' + (f.label || f.name || '#' + i), tw = tagFn(label, f);
        const w = function (a, b) { if (f._off) { w._off = true; return undefined; } if (PERF.skip[label]) return undefined; return tw(a, b); };
        w.label = f.label || f.name || '#' + i; w.__orig = f; map.set(f, w); list[i] = w;
      }
      list.__perf = map; list.indexOf = function (f, from) { return Array.prototype.indexOf.call(this, map.get(f) || f, from); };
      wrappedLists.push(list);
    }
  };
  PERF.unwrapLists = () => {
    for (const list of wrappedLists) { for (let i = 0; i < list.length; i++) if (list[i] && list[i].__orig) { const o = list[i].__orig; if (list[i]._err) o._err = list[i]._err; list[i] = o; } delete list.__perf; delete list.indexOf; }
    wrappedLists.length = 0;
  };

  // ------------------------------------------------------------------ WebGL wrappers
  let G = null;                                 // per-measurement GL accumulators
  const newG = () => ({ frames: 0, calls: Object.create(null), draw: Object.create(null), fb: Object.create(null), progSwitch: 0, progRedundant: 0,
    bufN: 0, bufBytes: 0, texN: 0, texBytes: 0, blits: 0, blitPx: 0, clears: 0, clearPx: 0, perFrame: [], uploads: Object.create(null) });
  let curProg = null, curProgName = 'none', vpW = 0, vpH = 0, drawFb = null, activeUnit = 0, boundRb = null, frameDraws = 0, frameTris = 0;
  const boundTex = Object.create(null), boundBuf = Object.create(null);
  const fbIds = new WeakMap(); let fbSeq = 0; const fbId = fb => { if (!fb) return 'canvas'; let i = fbIds.get(fb); if (!i) fbIds.set(fb, i = 'fb' + (++fbSeq)); return i; };
  let progSeq = 0; const progName = p => p ? (p.name || p.__pn || (p.__pn = 'prog#' + (++progSeq))) : 'none';
  const INV = PERF.inventory = { tex: new Map(), rb: new Map(), buf: new Map() };   // GPU-memory inventory since context creation
  const FMT_C = { 0x1903: 1, 0x8227: 2, 0x1907: 3, 0x1908: 4, 0x1902: 1, 0x8D94: 1, 0x8228: 2, 0x8D98: 3, 0x8D99: 4, 0x1909: 1, 0x1906: 1, 0x190A: 2, 0x84F9: 1 };
  const TYPE_B = { 0x1400: 1, 0x1401: 1, 0x1402: 2, 0x1403: 2, 0x1404: 4, 0x1405: 4, 0x1406: 4, 0x140B: 2 };
  const IFMT_B = { 0x8229: 1, 0x822B: 2, 0x8051: 3, 0x8058: 4, 0x8C43: 4, 0x8C41: 3, 0x822D: 2, 0x822F: 4, 0x881B: 6, 0x881A: 8, 0x822E: 4, 0x8230: 8, 0x8815: 12, 0x8814: 16,
    0x81A5: 2, 0x81A6: 4, 0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x8C3A: 4, 0x8059: 4, 0x1908: 4, 0x1907: 3, 0x1909: 1, 0x1906: 1, 0x190A: 2, 0x1902: 4, 0x1903: 1, 0x8232: 1, 0x8D7C: 4, 0x8D70: 16, 0x8D76: 8 };
  const pxBytes = (fmt, type) => (type === 0x8363 || type === 0x8033 || type === 0x8034) ? 2 : (type === 0x8368 || type === 0x8C3B || type === 0x84FA || type === 0x8C3E) ? 4 : (FMT_C[fmt] || 4) * (TYPE_B[type] || 1);
  function drawRec(tris, verts, inst, fs) {
    const k = path + '|' + curProgName, d = G.draw[k] || (G.draw[k] = { draws: 0, tris: 0, verts: 0, inst: 0, instDraws: 0, fs: 0, fsPx: 0 });
    d.draws++; d.tris += tris; d.verts += verts; if (inst >= 0) { d.inst += inst; d.instDraws++; } if (fs) { d.fs++; d.fsPx += vpW * vpH; }
    const id = fbId(drawFb), f = G.fb[id] || (G.fb[id] = { draws: 0, tris: 0, clears: 0, w: 0, h: 0 }); f.draws++; f.tris += tris; f.w = vpW; f.h = vpH;
    frameDraws++; frameTris += tris;
  }
  const triCount = (mode, n) => mode === 4 ? (n / 3) | 0 : (mode === 5 || mode === 6) ? Math.max(0, n - 2) : 0;
  function upload(kind, bytes) { const k = path + '|' + kind, u = G.uploads[k] || (G.uploads[k] = { n: 0, bytes: 0 }); u.n++; u.bytes += bytes; }
  function srcBytes(src, off, len) { if (!src || typeof src === 'number') return 0; const bpe = src.BYTES_PER_ELEMENT || 1; return len ? len * bpe : Math.max(0, (src.byteLength || 0) - (off || 0) * bpe); }
  const H = {   // pre-call hooks (a = arguments array)
    useProgram(a) { if (a[0] === curProg) G.progRedundant++; else { G.progSwitch++; curProg = a[0]; curProgName = progName(a[0]); } },
    viewport(a) { vpW = a[2]; vpH = a[3]; },
    bindFramebuffer(a) { if (a[0] === 0x8D40 || a[0] === 0x8CA9) drawFb = a[1]; },
    activeTexture(a) { activeUnit = a[0]; },
    bindTexture(a) { boundTex[activeUnit + ':' + a[0]] = a[1]; },
    bindRenderbuffer(a) { boundRb = a[1]; },
    bindBuffer(a) { boundBuf[a[0]] = a[1]; },
    drawArrays(a) { drawRec(triCount(a[0], a[2]), a[2], -1, a[2] <= 4 && (a[0] === 4 || a[0] === 5)); },
    drawElements(a) { drawRec(triCount(a[0], a[1]), a[1], -1, false); },
    drawRangeElements(a) { drawRec(triCount(a[0], a[3]), a[3], -1, false); },
    drawArraysInstanced(a) { drawRec(triCount(a[0], a[2]) * a[3], a[2] * a[3], a[3], false); },
    drawElementsInstanced(a) { drawRec(triCount(a[0], a[1]) * a[4], a[1] * a[4], a[4], false); },
    clear() { G.clears++; G.clearPx += vpW * vpH; const id = fbId(drawFb), f = G.fb[id] || (G.fb[id] = { draws: 0, tris: 0, clears: 0, w: vpW, h: vpH }); f.clears++; },
    blitFramebuffer(a) { G.blits++; G.blitPx += Math.abs(a[6] - a[4]) * Math.abs(a[7] - a[5]); },
    bufferData(a) { const b = typeof a[1] === 'number' ? a[1] : srcBytes(a[1], a[3], a[4]); G.bufN++; G.bufBytes += typeof a[1] === 'number' ? 0 : b; upload('bufferData', b); const o = boundBuf[a[0]]; if (o) INV.buf.set(o, b); },
    bufferSubData(a) { const b = srcBytes(a[2], a[3], a[4]); G.bufN++; G.bufBytes += b; upload('bufferSubData', b); },
    texImage2D(a) { let b = 0, w, h, alloc = false; if (a.length >= 9) { w = a[3]; h = a[4]; if (a[8]) b = w * h * pxBytes(a[6], a[7]); else alloc = true; } else { const s = a[5]; w = (s && (s.videoWidth || s.width)) || 0; h = (s && (s.videoHeight || s.height)) || 0; b = w * h * 4; }
      if (!alloc) { G.texN++; G.texBytes += b; upload('texImage2D', b); } if (a[1] === 0) { const t = boundTex[activeUnit + ':' + a[0]]; if (t) INV.tex.set(t, { w, h, d: 1, bpp: IFMT_B[a[2]] || 4, mip: (INV.tex.get(t) || {}).mip || 1 }); } },
    texSubImage2D(a) { let b; if (a.length >= 9) b = a[4] * a[5] * pxBytes(a[6], a[7]); else { const s = a[6]; b = ((s && s.width) || 0) * ((s && s.height) || 0) * 4; } G.texN++; G.texBytes += b; upload('texSubImage2D', b); },
    texImage3D(a) { const b = a[9] ? a[3] * a[4] * a[5] * pxBytes(a[7], a[8]) : 0; if (a[9]) { G.texN++; G.texBytes += b; upload('texImage3D', b); } if (a[1] === 0) { const t = boundTex[activeUnit + ':' + a[0]]; if (t) INV.tex.set(t, { w: a[3], h: a[4], d: a[5], bpp: IFMT_B[a[2]] || 4, mip: 1 }); } },
    texSubImage3D(a) { const b = a[5] * a[6] * a[7] * pxBytes(a[8], a[9]); G.texN++; G.texBytes += b; upload('texSubImage3D', b); },
    texStorage2D(a) { const t = boundTex[activeUnit + ':' + a[0]]; if (t) INV.tex.set(t, { w: a[3], h: a[4], d: 1, bpp: IFMT_B[a[2]] || 4, mip: a[1] > 1 ? 1.333 : 1 }); },
    texStorage3D(a) { const t = boundTex[activeUnit + ':' + a[0]]; if (t) INV.tex.set(t, { w: a[3], h: a[4], d: a[5], bpp: IFMT_B[a[2]] || 4, mip: a[1] > 1 ? 1.333 : 1 }); },
    generateMipmap(a) { const t = boundTex[activeUnit + ':' + a[0]], e = t && INV.tex.get(t); if (e) e.mip = 1.333; },
    renderbufferStorage(a) { if (boundRb) INV.rb.set(boundRb, { w: a[2], h: a[3], samples: 1, bpp: IFMT_B[a[1]] || 4 }); },
    renderbufferStorageMultisample(a) { if (boundRb) INV.rb.set(boundRb, { w: a[3], h: a[4], samples: Math.max(1, a[1]), bpp: IFMT_B[a[2]] || 4 }); },
    deleteTexture(a) { INV.tex.delete(a[0]); }, deleteRenderbuffer(a) { INV.rb.delete(a[0]); }, deleteBuffer(a) { INV.buf.delete(a[0]); }
  };
  const glNames = []; let glOrig = null;
  function installGL() {
    const gl = PERF.gl; if (!gl || PERF.glOn) return;
    for (const name of glNames) {
      const f = glOrig[name], h = H[name];
      gl[name] = h ? function (...a) { const c = G.calls; c[name] = (c[name] || 0) + 1; h(a); return f.apply(gl, a); }
        : function (...a) { const c = G.calls; c[name] = (c[name] || 0) + 1; return f.apply(gl, a); };
    }
    PERF.glOn = true; curProg = null; curProgName = 'unknown';
    try { const v = glOrig.getParameter.call(gl, gl.VIEWPORT); vpW = v[2]; vpH = v[3]; drawFb = glOrig.getParameter.call(gl, gl.DRAW_FRAMEBUFFER_BINDING); activeUnit = glOrig.getParameter.call(gl, gl.ACTIVE_TEXTURE); } catch (e) { /* context lost */ }
    for (const k in boundTex) delete boundTex[k]; for (const k in boundBuf) delete boundBuf[k]; boundRb = null;
  }
  function uninstallGL() { const gl = PERF.gl; if (!gl || !PERF.glOn) return; for (const name of glNames) delete gl[name]; PERF.glOn = false; }
  const DRAW_STUBS = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer'];
  function stubDraws(on) { const gl = PERF.gl; if (!gl) return; mdStub = !!on; for (const n of DRAW_STUBS) { if (on) gl[n] = function () { }; else delete gl[n]; } }
  // WEBGL_multi_draw (figures.md §9: the v2 figures draw with it): counted like drawElements (one draw per call, the summed
  // index counts as tris) and stubbed with the other draws in the JS-only frames. The extension object is wrapped once.
  let mdStub = false;
  function wrapMD(ext) {
    if (!ext || ext.__perfWrapped) return ext; ext.__perfWrapped = true;
    const f = ext.multiDrawElementsWEBGL;
    if (typeof f === 'function') ext.multiDrawElementsWEBGL = function (mode, counts, co, type, offs, oo, n) {
      if (mdStub) return;
      if (PERF.glOn && G) { const c = G.calls; c.multiDrawElementsWEBGL = (c.multiDrawElementsWEBGL || 0) + 1; let v = 0; for (let i = 0; i < n; i++) v += counts[co + i] | 0; drawRec(triCount(mode, v), v, -1, false); }
      return f.call(ext, mode, counts, co, type, offs, oo, n);
    };
    return ext;
  }
  const getCtx = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type) {
    const ctx = getCtx.apply(this, arguments);
    if (ctx && type === 'webgl2' && !PERF.gl && this.id === 'gl') {
      PERF.gl = ctx; glOrig = Object.create(null);
      const proto = Object.getPrototypeOf(ctx);
      for (const name of Object.getOwnPropertyNames(proto)) { let d; try { d = Object.getOwnPropertyDescriptor(proto, name); } catch (e) { continue; } if (d && typeof d.value === 'function' && name !== 'constructor') { glNames.push(name); glOrig[name] = d.value; } }
      G = newG(); installGL();                 // boot-time allocations feed the inventory
      try { wrapMD(glOrig.getExtension.call(ctx, 'WEBGL_multi_draw')); } catch (e) { }
    }
    return ctx;
  };
  // forced sync: everything submitted so far must finish before a pixel of a freshly cleared scratch target can be read
  let scratch = null; const px = new Uint8Array(4);
  PERF.sync = () => {
    const gl = PERF.gl, o = glOrig; if (!gl) return;
    const dfb = o.getParameter.call(gl, gl.DRAW_FRAMEBUFFER_BINDING), rfb = o.getParameter.call(gl, gl.READ_FRAMEBUFFER_BINDING);
    if (!scratch) {
      const unit = o.getParameter.call(gl, gl.ACTIVE_TEXTURE); o.activeTexture.call(gl, gl.TEXTURE7); const prev = o.getParameter.call(gl, gl.TEXTURE_BINDING_2D);
      const t = o.createTexture.call(gl); o.bindTexture.call(gl, gl.TEXTURE_2D, t); o.texStorage2D.call(gl, gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
      scratch = o.createFramebuffer.call(gl); o.bindFramebuffer.call(gl, gl.FRAMEBUFFER, scratch); o.framebufferTexture2D.call(gl, gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      o.bindTexture.call(gl, gl.TEXTURE_2D, prev); o.activeTexture.call(gl, unit);
    }
    o.bindFramebuffer.call(gl, gl.FRAMEBUFFER, scratch); o.clear.call(gl, gl.COLOR_BUFFER_BIT); o.readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    o.bindFramebuffer.call(gl, gl.DRAW_FRAMEBUFFER, dfb); o.bindFramebuffer.call(gl, gl.READ_FRAMEBUFFER, rfb);
  };
  PERF.syncCanvas = () => { const gl = PERF.gl, o = glOrig; const dfb = o.getParameter.call(gl, gl.DRAW_FRAMEBUFFER_BINDING), rfb = o.getParameter.call(gl, gl.READ_FRAMEBUFFER_BINDING);
    o.bindFramebuffer.call(gl, gl.FRAMEBUFFER, null); o.readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); o.bindFramebuffer.call(gl, gl.DRAW_FRAMEBUFFER, dfb); o.bindFramebuffer.call(gl, gl.READ_FRAMEBUFFER, rfb); };

  // ------------------------------------------------------------------ typed-array allocation counting
  const TA = ['Float32Array', 'Float64Array', 'Uint8Array', 'Uint8ClampedArray', 'Uint16Array', 'Uint32Array', 'Int8Array', 'Int16Array', 'Int32Array'];
  const taOrig = Object.create(null); let ta = { n: 0, bytes: 0, by: Object.create(null) };
  function taInstall() {
    for (const n of TA) {
      if (taOrig[n]) continue; const O = window[n]; taOrig[n] = O;
      const P = new Proxy(O, { construct(t, args, nt) { const o = Reflect.construct(t, args, nt === P ? t : nt); ta.n++; const own = !(args[0] instanceof ArrayBuffer); if (own) ta.bytes += o.byteLength; const k = (path || '(idle)') + '|' + n, e = ta.by[k] || (ta.by[k] = { n: 0, bytes: 0 }); e.n++; if (own) e.bytes += o.byteLength; return o; } });
      window[n] = P;
    }
  }
  function taRemove() { for (const n of TA) if (taOrig[n]) { window[n] = taOrig[n]; delete taOrig[n]; } }

  // ------------------------------------------------------------------ DOM mutations
  let mo = null, dom = null;
  const domKey = n => { let e = n && n.nodeType === 1 ? n : n && n.parentElement; for (let i = 0; e && i < 4; i++, e = e.parentElement) { if (e.id) return '#' + e.id; } e = n && n.nodeType === 1 ? n : n && n.parentElement; return e ? e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(/\s+/)[0] : '') : '?'; };
  function domTake() { if (!mo) return; for (const r of mo.takeRecords()) { dom.n++; dom.type[r.type] = (dom.type[r.type] || 0) + 1; const k = domKey(r.target) + (r.type === 'attributes' ? '@' + r.attributeName : ''); dom.by[k] = (dom.by[k] || 0) + 1; } }

  // ------------------------------------------------------------------ measurement phases
  const heap = () => (performance.memory ? performance.memory.usedJSHeapSize : 0);
  const gcNow = () => { if (typeof window.gc === 'function') window.gc(); };
  const med = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length & 1 ? s[m] : (s[m - 1] + s[m]) / 2; };

  // GL counts + uploads + typed arrays, averaged over n fully rendered frames (JS time is NOT measured here)
  PERF.countFrames = (n, before) => {
    PERF.mode = 'count'; G = newG(); installGL(); ta = { n: 0, bytes: 0, by: Object.create(null) }; taInstall();
    try { for (let i = 0; i < n; i++) { if (before) before(i); frameDraws = frameTris = 0; PERF.frame(); G.frames++; G.perFrame.push([frameDraws, frameTris]); } }
    finally { taRemove(); PERF.mode = 'off'; }
    const out = G; out.typed = ta; G = newG(); return out;
  };
  // software-GL wall time per frame (forced sync at the end) and per top-level render segment (sync at every boundary)
  PERF.swFrames = (n, before, perPass) => {
    uninstallGL(); const total = [], residual = [], js = []; swSeg = Object.create(null);
    try {
      PERF.sync(); PERF.syncCanvas();
      for (let i = 0; i < n; i++) { if (before) before(i); const t0 = realNow(); PERF.frame(); const t1 = realNow(); PERF.sync(); const t2 = realNow(); PERF.syncCanvas(); const t3 = realNow(); total.push(t3 - t0); residual.push(t3 - t2); js.push(t1 - t0); }
      let seg = null, segTotal = null;
      if (perPass) {
        PERF.mode = 'sw'; const tt = [];
        for (let i = 0; i < n; i++) { if (before) before(i); const t0 = realNow(); PERF.frame(); PERF.sync(); PERF.syncCanvas(); tt.push(realNow() - t0); }
        PERF.mode = 'off'; seg = {}; for (const k in swSeg) seg[k] = swSeg[k] / n; segTotal = med(tt);
      }
      return { ms: Math.min.apply(null, total), medMs: med(total), all: total, residualMs: med(residual), submitMs: med(js), seg, segTotalMs: segTotal };
    } finally { PERF.mode = 'off'; installGL(); }
  };
  // skip one tagged function / hook callback and time the frame: an independent cross-check of the per-segment numbers
  PERF.ablate = (keys, n, before) => {
    uninstallGL(); const out = {};
    try {
      for (const k of [null].concat(keys)) {
        if (k) PERF.skip[k] = true; const tt = [];
        try { PERF.frame(); PERF.sync(); for (let i = 0; i < n; i++) { if (before) before(i); const t0 = realNow(); PERF.frame(); PERF.sync(); PERF.syncCanvas(); tt.push(realNow() - t0); } }
        finally { if (k) delete PERF.skip[k]; }
        out[k || '(full)'] = med(tt);
      }
    } finally { installGL(); }
    return out;
  };
  // JS CPU time: GL draw/clear/blit calls are stubbed so the GPU process does no raster work and cannot push back
  PERF.timeFrames = (n, before) => {
    uninstallGL(); stubDraws(true); T = Object.create(null);
    dom = { n: 0, type: {}, by: {} };
    mo = new MutationObserver(() => { }); mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    const frameMs = [], heapPer = []; const CH = 10;
    try {
      PERF.frame(); mo.takeRecords(); T = Object.create(null); PERF.mode = 'time';
      for (let i = 0; i < n; i += CH) {
        PERF.mode = 'off'; gcNow(); PERF.mode = 'time'; const h0 = heap(); let m = 0;
        for (let j = 0; j < CH && i + j < n; j++, m++) { if (before) before(i + j); const t0 = realNow(); PERF.frame(); frameMs.push(realNow() - t0); domTake(); }
        const dh = heap() - h0; if (m) heapPer.push(dh / m);
      }
    } finally { PERF.mode = 'off'; mo.disconnect(); mo = null; stubDraws(false); installGL(); }
    const tags = {}; for (const k in T) tags[k] = { ms: T[k].ms / frameMs.length, n: T[k].n / frameMs.length };
    const pos = heapPer.filter(v => v > 0);
    return { frames: frameMs.length, frameMs: frameMs.reduce((a, b) => a + b, 0) / frameMs.length, frameMsMed: med(frameMs), frameMsMax: Math.max.apply(null, frameMs), tags,
      heapBytesPerFrame: pos.length ? med(pos) : null, heapSamples: heapPer, dom: { perFrame: dom.n / frameMs.length, type: dom.type, by: dom.by } };
  };
  // simulation only (XX.debug.step: combatTick + update, no render, no GL)
  PERF.timeSteps = (n, before) => {
    T = Object.create(null); const CH = 10; let ms = 0, steps = 0; const heapPer = [];
    try {
      XX.debug.step(CH); T = Object.create(null);
      for (let i = 0; i < n; i += CH) {
        if (before) before(i); PERF.mode = 'off'; gcNow(); const h0 = heap(); PERF.mode = 'time';
        const t0 = realNow(); XX.debug.step(CH); ms += realNow() - t0; steps += CH; heapPer.push((heap() - h0) / CH);
      }
    } finally { PERF.mode = 'off'; }
    const tags = {}; for (const k in T) tags[k] = { ms: T[k].ms / steps, n: T[k].n / steps };
    const pos = heapPer.filter(v => v > 0);
    return { steps, msPerStep: ms / steps, tags, heapBytesPerStep: pos.length ? med(pos) : null };
  };
  PERF.memory = () => {
    let tex = 0, rb = 0, buf = 0; const big = [];
    for (const e of INV.tex.values()) { const b = e.w * e.h * (e.d || 1) * e.bpp * (e.mip || 1); tex += b; big.push({ kind: 'tex', w: e.w, h: e.h, d: e.d, bytes: Math.round(b) }); }
    for (const e of INV.rb.values()) { const b = e.w * e.h * e.bpp * e.samples; rb += b; big.push({ kind: 'rb', w: e.w, h: e.h, samples: e.samples, bytes: b }); }
    for (const b of INV.buf.values()) buf += b;
    big.sort((a, b) => b.bytes - a.bytes);
    return { texBytes: Math.round(tex), texN: INV.tex.size, rbBytes: rb, rbN: INV.rb.size, bufBytes: buf, bufN: INV.buf.size, largest: big.slice(0, 12) };
  };
  PERF.fbIdOf = fbId;
})();
