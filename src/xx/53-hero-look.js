// src/xx/53-hero-look.js — 修仙人物創造 appearance: XX.hero.look (spec docs/modules/charcreate.md §3, STEP 2)
// Ports the creator v21's appearance features onto the engine's live Claris (no second renderer, no engine edit):
//   · body   — per-bone scale of the sampled clip locals (head / bust / waist / hip / shoulder / legs + centre lift) through
//              wrappers on gcSample / clHairSim / gcMats that sit OUTSIDE 50's (scale after the cross-fade, before 50's
//              sit / relax overlay and the hair solve); CH.height / CH.scale from the cached H0.
//   · sculpt — one-shot vertex sculpt of the head (face shape) and hair (size / length / position) in raw mesh space
//              (rebuilt from md.gcx), written to md.pos and the touched range of CH.posBuf.
//   · paints — head make-up (paintHead), hair colour (paintHair), skin on the body texture (engine hfRecolorPx + tint),
//              the hanfu atlas (atlasDNA = a parametric copy of the engine's hfAtlasXX) — re-uploaded into the EXISTING
//              CH.glTex slots on texture unit 7. Raw images come from #clarisGLB (only the image byte ranges are decoded).
//   · parts (m.skip / RIB.on), costume + blade palettes (XX.playerFx.lookParams, 50).
// A DNA whose groups equal GAME_DNA does no work and touches nothing (the default look is the engine's own textures).
// Boot (charReady): a saved custom hero is applied as a sliced job queue while the heroine is skip-masked (§3.6).
const XX = window.XX; if (!XX) return;
const HE = XX.hero; if (!HE) return;
const D = document, GAME = HE.GAME_DNA, KEYS = HE.tables.DNA_KEYS, GROUPS = HE.tables.GROUPS;
const clamp = XX.clamp;
const logE = (l, e) => { try { XX.logErr('hero.look.' + l, e); } catch (e2) { /* never */ } };
const now = () => performance.now();
const hasCH = () => typeof CH !== 'undefined';
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lerp1 = (a, b, t) => a + (b - a) * t;
const hex = s => { const n = parseInt(String(s).slice(1), 16) || 0; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const lighten = (c, k) => mix3(c, [1, 1, 1], k), darken = (c, k) => c.map(z => z * (1 - k));
const rgbStr = (c, a) => `rgba(${Math.round(clamp(c[0], 0, 1) * 255)},${Math.round(clamp(c[1], 0, 1) * 255)},${Math.round(clamp(c[2], 0, 1) * 255)},${a == null ? 1 : a})`;
const STATS = { applyMs: 0, wallMs: 0, uploadMs: 0, upMs: 0, jobs: 0, groups: [], boot: null, last: {}, extractMs: 0, masked: false, err: 0 };

// =====================================================================================================
// 1. look tables (presets shown by the creator; values from the creator v21, clamped to our ranges)
// =====================================================================================================
const BODY_PRESETS = [
  { id: 'orig', n: '原身', v: { height: 1.62, headScale: 1, bust: 1, waist: 1, hip: 1, shoulder: 1, legs: 1 } },
  { id: 'tall', n: '修長', v: { height: 1.76, headScale: .93, bust: 1.12, waist: .88, hip: 1.05, shoulder: 1.04, legs: 1.14 } },
  { id: 'petite', n: '嬌小', v: { height: 1.51, headScale: 1.09, bust: .84, waist: .94, hip: .94, shoulder: .92, legs: .92 } },
  { id: 'curvy', n: '豐盈', v: { height: 1.66, headScale: .98, bust: 1.38, waist: .84, hip: 1.22, shoulder: .98, legs: 1.04 } }
];
const FACE_PRESETS = [
  { id: 'orig', n: '原貌', v: { fWidth: 0, fJaw: 0, fChin: 0, fCheek: 0, fNose: 0, faceSize: 1 } },
  { id: 'melon', n: '瓜子', v: { fWidth: 0, fJaw: .04, fChin: .02, fCheek: 0, fNose: .06, faceSize: 1 } },
  { id: 'oval', n: '鵝蛋', v: { fWidth: .06, fJaw: -.10, fChin: -.03, fCheek: .10, fNose: 0, faceSize: 1.02 } },
  { id: 'vshape', n: 'V 臉', v: { fWidth: -.09, fJaw: .24, fChin: .09, fCheek: -.08, fNose: .16, faceSize: .97 } },
  { id: 'round', n: '圓臉', v: { fWidth: .14, fJaw: -.20, fChin: -.12, fCheek: .20, fNose: -.06, faceSize: 1.05 } },
  { id: 'noble', n: '貴氣', v: { fWidth: -.04, fJaw: .14, fChin: .11, fCheek: .10, fNose: .22, faceSize: 1 } }
];
// make-up sets (the creator's default look and a bolder one); 素顏 = the texture's own face
const MAKEUP = [
  { id: 'plain', n: '素顏', v: { eyeShape: 'orig', irisStyle: 'orig', browStyle: 'orig', mouthStyle: 'orig', mark: 'none', blushStr: 0 } },
  { id: 'qingya', n: '清雅', v: { eyeShape: 'almond', irisStyle: 'crystal', browStyle: 'willow', mouthStyle: 'smile', mark: 'dot', markCol: '#d93848', blushStr: .28, lipStr: .65, lipCol: '#de5b73', eyeL: '#3d7be6', eyeR: '#3d7be6', eyeHetero: false } },
  { id: 'yaomei', n: '嫵媚', v: { eyeShape: 'phoenix', irisStyle: 'starry', browStyle: 'phoenix', mouthStyle: 'full', mark: 'lotus', markCol: '#e2a33a', blushStr: .42, lipStr: .85, lipCol: '#c22a4a', eyeL: '#9b5cf2', eyeR: '#9b5cf2', eyeHetero: false } }
];
// 門派配色: 雲夢（預設） = the game's own lilac look (GAME_DNA colours, sect 'yunmeng0'); the others are the creator's
const SECTS = [
  { id: 'yunmeng0', n: '雲夢（預設）', v: { cMain: '#f7f4fa', cHem: '#e2c682', cGauze: '#cbb6f0', cBelt: '#5d3c63', cRib: '#f2b3dc', cLine: '#d46b9a' } },
  { id: 'danxia', n: '丹霞', v: { cMain: '#eef2f6', cHem: '#d5b66a', cGauze: '#88a4be', cBelt: '#2b2524', cRib: '#92acc4', cLine: '#b2431d' } },
  { id: 'yunmeng', n: '雲夢藥谷', v: { cMain: '#f3f6ee', cHem: '#d8c27a', cGauze: '#9cc9a4', cBelt: '#2f4a38', cRib: '#b9e0b0', cLine: '#4f8a5c' } },   // herb-garden greens (review F16: was identical to 雲夢)
  { id: 'qingyun', n: '青雲', v: { cMain: '#f4f8fc', cHem: '#d9c896', cGauze: '#7fb6e6', cBelt: '#2a3d59', cRib: '#9cd0ff', cLine: '#2f6ca8' } },
  { id: 'taixu', n: '太虛', v: { cMain: '#f0efe9', cHem: '#c8ae68', cGauze: '#6e7885', cBelt: '#1f2228', cRib: '#b5bac2', cLine: '#8a3022' } },
  { id: 'fentian', n: '焚天', v: { cMain: '#fbf0eb', cHem: '#e6be62', cGauze: '#d95c48', cBelt: '#331b18', cRib: '#ff9475', cLine: '#992218' } },
  { id: 'xuanyin', n: '玄陰', v: { cMain: '#2b263d', cHem: '#d4af59', cGauze: '#5d408c', cBelt: '#15121f', cRib: '#9e78db', cLine: '#8a2540' } }
];
const SWATCH = {
  hair: [['墨玉玄黑', '#151520'], ['仙霜雪白', '#e6ecf5'], ['雲夢紫煙', '#3e2d5c'], ['赤霞酒紅', '#591d2b'], ['碧海青絲', '#1e4754'], ['流金栗棕', '#785233'], ['櫻粉桃華', '#d48ca6'], ['銀灰月華', '#9aa3b5']],
  tip: [['雲夢紫', '#6b4da8'], ['冰藍', '#5fa8e6'], ['緋紅', '#c23a4a'], ['金棕', '#b8863a'], ['碧青', '#2e9a8a'], ['霜白', '#eef2f8'], ['櫻粉', '#f0a0c0'], ['玄黑', '#141018']],
  skin: [['凝脂冷白', '#fff7f4', 1.06, -0.04], ['雲夢玉肌', '#ffffff', 1.00, 0.00], ['粉嫩桃花', '#fff0ee', 1.02, 0.12], ['溫潤象牙', '#faebd7', 0.97, 0.04], ['暖陽小麥', '#e6c3a1', 0.89, 0.10], ['古銅健美', '#c7956d', 0.80, 0.12]],
  eye: [['蒼藍', '#3d7be6'], ['紫電', '#9b5cf2'], ['金烏', '#e8a828'], ['赤蓮', '#d93644'], ['翡翠', '#2eb882'], ['冰魄', '#b6d8f2'], ['幽墨', '#2d3448'], ['琥珀', '#b06a2a']],
  lip: [['櫻桃', '#de5b73'], ['絳紅', '#c22a4a'], ['藕粉', '#e8909c'], ['珊瑚', '#f07860'], ['梅紫', '#a8406c'], ['杏橘', '#e89060'], ['淡櫻', '#f2b4bc'], ['朱砂', '#c8321e']],
  blush: [['桃粉', '#f28c9c'], ['杏橘', '#f4a07a'], ['玫紅', '#e86a8a'], ['淡紫', '#d6a0e0'], ['珊瑚', '#f6907c'], ['蜜桃', '#f8b49a'], ['胭脂', '#d65068'], ['霞粉', '#f6b6c8']],
  ink: [['玄墨', '#1e1724'], ['棕墨', '#3a2418'], ['黛紫', '#3a2a4c'], ['青黛', '#1e3440'], ['赭石', '#6a3a22'], ['銀灰', '#8a8a96'], ['霜白', '#e8e8ee'], ['緋紅', '#8a2030']],
  mark: [['朱砂', '#d93848'], ['金箔', '#e2a33a'], ['靛青', '#2f6ca8'], ['紫霄', '#8a4ad8'], ['碧玉', '#2e9a6a'], ['霜白', '#eef4ff'], ['胭脂', '#c2306a'], ['墨', '#1e1724']],
  cloth: [['月白', '#f4f6fa'], ['素緞', '#efe6d4'], ['藕荷', '#d8b8e8'], ['天青', '#9cc8e8'], ['丹霞', '#e86a4a'], ['金錦', '#e2c682'], ['玄青', '#2a3d59'], ['墨', '#1f1a24']]
};
const BLADE_PAL = {    // cosmetic blade ramps for the 'lingjian' sword entry (A dark → B mid → C light, G glow, P / L particles)
  ling: null,          // = the current lingjian palette (50's default)
  lotusSword: { A: [.08, .22, .16], B: [.32, .62, .48], C: [.82, .97, .88], G: [.45, 1, .70], P: [.50, .95, .70], L: [.85, 1, .90] },
  iceSword: { A: [.12, .22, .36], B: [.48, .70, .90], C: [.90, .97, 1], G: [.55, .85, 1], P: [.60, .85, 1], L: [.88, .97, 1] },
  fireSword: { A: [.30, .06, .05], B: [.80, .25, .16], C: [1, .80, .62], G: [1, .45, .20], P: [1, .50, .25], L: [1, .86, .60] },
  darkSword: { A: [.06, .04, .10], B: [.28, .18, .40], C: [.62, .52, .78], G: [.70, .36, 1], P: [.60, .35, .95], L: [.85, .70, 1] },
  jadeSword: { A: [.55, .58, .54], B: [.86, .90, .86], C: [1, 1, .98], G: [.92, 1, .94], P: [.90, 1, .92], L: [1, 1, .97] }
};

// =====================================================================================================
// 2. model gate, slots
// =====================================================================================================
const hasClarisSource = () => !!(window.XX_CLARIS_SRC || D.getElementById('clarisGLB'));
function gate() {
  try { return hasCH() && CH.ok && !!CH.md && /claris/i.test(CH.md.name || '') && !!CH.md.gc && !!CH.md.hf && !!CH.md.gcx && hasClarisSource(); }
  catch (e) { return false; }
}
function slots() {
  const r = { head: -1, hair: -1, body: -1, atlas: CH.md.hf && CH.md.hf.texI != null ? CH.md.hf.texI : -1 };
  for (const m of CH.mats) {
    const n = m.name || '';
    if (/hair/i.test(n)) { if (r.hair < 0) r.hair = m.tex; }
    else if (/head|face/i.test(n)) { if (r.head < 0) r.head = m.tex; }
    else if (/body/i.test(n) && !/^Hanfu_/i.test(n)) { if (r.body < 0) r.body = m.tex; }
  }
  return r;
}

// =====================================================================================================
// 3. raw images from #clarisGLB (only the GLB header, the JSON chunk and the image byte ranges are base64-decoded)
// =====================================================================================================
const RAW = { p: null, img: null, t: 0, J: null, ok: true };
function b64Slice(s, off, len) {
  const a = Math.floor(off / 3) * 4, b = Math.min(s.length, Math.ceil((off + len) / 3) * 4), bin = atob(s.substring(a, b)), k = off % 3, u = new Uint8Array(len);
  for (let i = 0; i < len; i++) u[i] = bin.charCodeAt(k + i);
  return u;
}
function rawImages() {
  RAW.t = now();
  if (RAW.img) return Promise.resolve(RAW.img);
  if (RAW.p) return RAW.p;
  RAW.p = (async () => {
    const t0 = now();
    let bytes = null, s = null, slice;
    if (typeof window.gcClarisBytes === 'function') bytes = await window.gcClarisBytes();
    if (bytes) {
      slice = (off, len) => bytes.subarray(off, off + len);
    } else {
      const el = D.getElementById('clarisGLB'); if (!el) throw new Error('no claris GLB source');
      if (el.dataset && el.dataset.enc === 'gzip') throw new Error('gzip GLB requires gcClarisBytes');
      s = el.textContent; if (/^\s/.test(s) || /\s$/.test(s)) s = s.trim();
      slice = (off, len) => b64Slice(s, off, len);
    }
    const h = slice(0, 20), dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
    if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(16, true) !== 0x4e4f534a) throw new Error('not a GLB');
    const jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(slice(20, jl))), bin0 = 20 + jl + 8;
    const mj = (J.materials || []).map(m => m.name || ''), mc = (CH.md.gcx.J.materials || []).map(m => m.name || '');
    if (mj.join('|') !== mc.join('|')) throw new Error('embedded GLB differs from the loaded model');
    RAW.J = J;
    const find = (re, not) => (J.materials || []).findIndex(m => re.test(m.name || '') && !(not && not.test(m.name || '')));
    const imgOf = mi => {
      if (mi < 0) return null; const m = J.materials[mi], p = m.pbrMetallicRoughness || {}, df = p.baseColorFactor || [1, 1, 1, 1];
      let ti = p.baseColorTexture && p.baseColorTexture.index; if (m.emissiveTexture && df[0] + df[1] + df[2] < .03 && ti == null) ti = m.emissiveTexture.index;
      const t = ti != null && J.textures[ti], src = t && (t.source != null ? t.source : null), im = src != null && J.images[src]; if (!im || im.bufferView == null) return null;
      const bv = J.bufferViews[im.bufferView]; return new Blob([slice(bin0 + (bv.byteOffset || 0), bv.byteLength)], { type: im.mimeType || 'image/png' });
    };
    const bh = imgOf(find(/head|face/i)), br = imgOf(find(/hair/i)), bb = imgOf(find(/body/i, /hair|head|face/i));
    s = null; bytes = null; STATS.extractMs = Math.round((now() - t0) * 10) / 10;
    // head / hair like the creator (no conversion); the body like the engine's gcRecolorBlob (default decode)
    const [head, hair, body] = await Promise.all([bh && createImageBitmap(bh, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), br && createImageBitmap(br, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), bb && createImageBitmap(bb)]);
    RAW.img = { head, hair, body }; RAW.t = now();
    return RAW.img;
  })();
  RAW.p.catch(e => { RAW.ok = false; RAW.p = null; logE('raw', e); });
  return RAW.p;
}
function rawRelease() { const I = RAW.img; RAW.img = null; RAW.p = null; if (I) for (const k in I) { try { if (I[k] && I[k].close) I[k].close(); } catch (e) { /* ok */ } } }
function canvas(w, h) { const c = D.createElement('canvas'); c.width = w; c.height = h; return c; }
function ctx2d(c) { return c.getContext('2d', { willReadFrequently: true }); }

// =====================================================================================================
// 4. painters (pure: image + dna → pixels). Ports of the creator's paintHairCanvas / paintHeadCanvas (C:773 / C:801).
// =====================================================================================================
function* paintHair(bmp, dna, out) {      // recolours the warm hair texels only (keeps the purple ribbon), gradient by v
  const w = bmp.width, h = bmp.height, cv = canvas(w, h), cx = ctx2d(cv); cx.drawImage(bmp, 0, 0);
  const id = cx.getImageData(0, 0, w, h), d = id.data, c1 = hex(dna.hairCol), c2 = hex(dna.hairTip), gr = dna.hairGrad;
  let lo = 1, hi = 0; for (let i = 0; i < d.length; i += 16) { const L = (.299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]) / 255; if (L < lo) lo = L; if (L > hi) hi = L; }
  const sp = Math.max(.05, hi - lo);
  for (let y = 0; y < h; y++) {
    const gMix = gr * smooth(.25, .92, y / h), base = mix3(c1, c2, gMix);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, k = clamp((d[i] - d[i + 2] - 6) / 28, 0, 1); if (k <= 0) continue;
      const L = clamp(((.299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]) / 255 - lo) / sp, 0, 1), s = Math.pow(L, 1.65), hl = Math.pow(L, 5.5);
      const rr = clamp(base[0] * (.28 + 1.15 * s) + .28 * hl, 0, 1) * 255, gg = clamp(base[1] * (.28 + 1.15 * s) + .28 * hl, 0, 1) * 255, bb = clamp(base[2] * (.32 + 1.18 * s) + .35 * hl, 0, 1) * 255;
      d[i] = Math.round(d[i] + (rr - d[i]) * k); d[i + 1] = Math.round(d[i + 1] + (gg - d[i + 1]) * k); d[i + 2] = Math.round(d[i + 2] + (bb - d[i + 2]) * k);
    }
    if ((y & 63) === 63) yield;
  }
  out.src = id;
}
const EYE_SPEC = {
  almond: { inX: -32, inY: -6, outX: 34, outY: -1, topY: 23, botY: -21, wingX: 42, wingY: 6, foldY: 30, iRad: 22.5 },
  phoenix: { inX: -35, inY: -10, outX: 38, outY: 8, topY: 17, botY: -15, wingX: 47, wingY: 17, foldY: 24, iRad: 20.0 },
  droopy: { inX: -31, inY: -1, outX: 34, outY: -12, topY: 23, botY: -23, wingX: 40, wingY: -13, foldY: 30, iRad: 23.0 },
  round: { inX: -31, inY: -5, outX: 32, outY: -3, topY: 28, botY: -26, wingX: 38, wingY: 3, foldY: 35, iRad: 25.0 },
  sharp: { inX: -34, inY: -8, outX: 36, outY: 3, topY: 19, botY: -16, wingX: 44, wingY: 10, foldY: 25, iRad: 20.5 }
};
// head make-up (512² basis; V inverted: mouth y 263, eyes 363, brows 406, mark 414, centre x 166). A part set to 'orig'
// is neither erased nor painted (the texture's own eyes / brows / mouth stay).
function paintHead(bmp, dna) {
  const w = bmp.width, h = bmp.height, cv = canvas(w, h), cx = ctx2d(cv); cx.drawImage(bmp, 0, 0);
  const st = hex(dna.skinTint), B = dna.skinBright, Wm = dna.skinWarm;
  const tintSkin = (r, g, b) => [clamp(r * st[0] * B + Wm * .08, 0, 1), clamp(g * st[1] * B - Wm * .02, 0, 1), clamp(b * st[2] * B - Wm * .06, 0, 1)];
  const sx = w / 512, sy = h / 512;
  if (dna.skinTint !== GAME.skinTint || B !== GAME.skinBright || Wm !== GAME.skinWarm) {
    const id = cx.getImageData(0, 0, w, h), d = id.data;
    const kr = st[0] * B * 255, kg = st[1] * B * 255, kb = st[2] * B * 255, ar = Wm * .08 * 255, ag = -Wm * .02 * 255, ab = -Wm * .06 * 255;
    for (let i = 0; i < d.length; i += 4) {      // = tintSkin(), scalar (Uint8ClampedArray clamps)
      const r = d[i] / 255, b = d[i + 2] / 255;
      if (r > .52 && r >= b - .03) { d[i] = r * kr + ar; d[i + 1] = d[i + 1] / 255 * kg + ag; d[i + 2] = b * kb + ab; }
    }
    cx.putImageData(id, 0, 0);
  }
  const eyesOn = dna.eyeShape !== 'orig' || dna.irisStyle !== 'orig', browOn = dna.browStyle !== 'orig', mouthOn = dna.mouthStyle !== 'orig';
  const skHi = tintSkin(253 / 255, 229 / 255, 215 / 255), skMd = tintSkin(252 / 255, 221 / 255, 207 / 255), skSh = tintSkin(252 / 255, 213 / 255, 199 / 255);
  const patch = (ux, uy, rx, ry, cIn, cOut) => {
    cx.save(); cx.translate(ux * sx, uy * sy); cx.scale(rx * sx, ry * sy);
    const g = cx.createRadialGradient(0, 0, .62, 0, 0, 1); g.addColorStop(0, rgbStr(cIn, 1)); g.addColorStop(.82, rgbStr(cOut, .96)); g.addColorStop(1, rgbStr(cOut, 0));
    cx.fillStyle = g; cx.beginPath(); cx.arc(0, 0, 1, 0, Math.PI * 2); cx.fill(); cx.restore();
  };
  if (eyesOn) { patch(83, 362, 62, 38, skMd, skSh); patch(248, 362, 62, 38, skMd, skSh); }
  if (browOn) { patch(83, 406, 48, 20, skMd, skHi); patch(248, 406, 48, 20, skMd, skHi); }
  if (mouthOn) patch(166, 263, 30, 15, skHi, skHi);
  // blush
  if (dna.blushStr > .01) {
    const bc = hex(dna.blushCol);
    for (const [bx, by] of [[80, 302], [252, 302]]) {
      const grd = cx.createRadialGradient(bx * sx, by * sy, 4 * sx, bx * sx, by * sy, 40 * sx);
      grd.addColorStop(0, rgbStr(bc, dna.blushStr * .52)); grd.addColorStop(1, rgbStr(bc, 0));
      cx.fillStyle = grd; cx.beginPath(); cx.ellipse(bx * sx, by * sy, 42 * sx, 22 * sy, 0, 0, Math.PI * 2); cx.fill();
    }
  }
  // mouth
  if (mouthOn) {
    const ms = dna.mouthSize, lc = hex(dna.lipCol), ls = dna.lipStr, lcDk = lc.map(z => z * .55), lcLine = lc.map(z => z * .36), M = dna.mouthStyle;
    cx.save(); cx.translate((166 + dna.mouthPosX) * sx, (263 + dna.mouthPosY) * sy); cx.scale(ms * sx, ms * sy);
    if (ls > .02) {
      const ry = M === 'full' ? 10.5 : M === 'parted' ? 9.5 : 7.5, rx = M === 'full' ? 22 : M === 'cat' ? 20 : 19;
      const lg = cx.createRadialGradient(0, -1.2, 1.5, 0, -1.2, rx); lg.addColorStop(0, rgbStr(lc, ls * .78)); lg.addColorStop(.68, rgbStr(lc, ls * .36)); lg.addColorStop(1, rgbStr(lc, 0));
      cx.fillStyle = lg; cx.beginPath(); cx.ellipse(0, -1.2, rx, ry, 0, 0, Math.PI * 2); cx.fill();
    }
    cx.strokeStyle = rgbStr(lcLine, .45 + ls * .50); cx.lineCap = 'round'; cx.lineJoin = 'round';
    if (M === 'smile') {
      cx.fillStyle = rgbStr(lc, ls * .58); cx.beginPath(); cx.moveTo(-16, 1.5); cx.quadraticCurveTo(-6, 4.5, 0, 2.8); cx.quadraticCurveTo(6, 4.5, 16, 1.5); cx.quadraticCurveTo(0, -7.5, -16, 1.5); cx.fill();
      cx.lineWidth = 2.1; cx.beginPath(); cx.moveTo(-16.5, 2.2); cx.quadraticCurveTo(-7, -1.2, 0, -0.4); cx.quadraticCurveTo(7, -1.2, 16.5, 2.2); cx.stroke();
      cx.fillStyle = `rgba(255,245,248,${.18 + ls * .36})`; cx.beginPath(); cx.ellipse(0, -4.2, 7.2, 2.0, 0, 0, Math.PI * 2); cx.fill();
    } else if (M === 'serene') {
      cx.fillStyle = rgbStr(lc, ls * .48); cx.beginPath(); cx.moveTo(-15, 0); cx.quadraticCurveTo(-5, 3.5, 0, 2.2); cx.quadraticCurveTo(5, 3.5, 15, 0); cx.quadraticCurveTo(0, -5.8, -15, 0); cx.fill();
      cx.lineWidth = 1.9; cx.beginPath(); cx.moveTo(-15.5, 0.2); cx.quadraticCurveTo(0, -0.8, 15.5, 0.2); cx.stroke();
      cx.fillStyle = `rgba(255,246,248,${.12 + ls * .26})`; cx.beginPath(); cx.ellipse(0, -3.2, 6.0, 1.6, 0, 0, Math.PI * 2); cx.fill();
    } else if (M === 'parted') {
      cx.fillStyle = rgbStr(lcDk, .78); cx.beginPath(); cx.moveTo(-14, 1.2); cx.quadraticCurveTo(0, 2.2, 14, 1.2); cx.quadraticCurveTo(0, -5.5, -14, 1.2); cx.closePath(); cx.fill();
      cx.fillStyle = 'rgba(255,252,250,.88)'; cx.beginPath(); cx.moveTo(-9, 1.2); cx.quadraticCurveTo(0, 1.8, 9, 1.2); cx.quadraticCurveTo(0, -0.6, -9, 1.2); cx.closePath(); cx.fill();
      cx.fillStyle = rgbStr(lc, ls * .68); cx.beginPath(); cx.ellipse(0, -5.8, 11.5, 3.2, 0, 0, Math.PI * 2); cx.fill();
      cx.lineWidth = 1.8; cx.beginPath(); cx.moveTo(-15, 1.6); cx.quadraticCurveTo(-5, 2.5, 0, 1.6); cx.quadraticCurveTo(5, 2.5, 15, 1.6); cx.stroke();
      cx.fillStyle = `rgba(255,248,250,${.25 + ls * .35})`; cx.beginPath(); cx.ellipse(0, -6.0, 5.5, 1.5, 0, 0, Math.PI * 2); cx.fill();
    } else if (M === 'cat') {
      cx.fillStyle = rgbStr(lc, ls * .55); cx.beginPath(); cx.ellipse(0, -2.6, 12, 4.5, 0, 0, Math.PI * 2); cx.fill();
      cx.lineWidth = 2.3; cx.beginPath(); cx.moveTo(-16, 2.8); cx.quadraticCurveTo(-8, -2.8, 0, 1.8); cx.quadraticCurveTo(8, -2.8, 16, 2.8); cx.stroke();
      cx.fillStyle = `rgba(255,245,248,${.15 + ls * .30})`; cx.beginPath(); cx.ellipse(0, -4.5, 5.0, 1.5, 0, 0, Math.PI * 2); cx.fill();
    } else {
      cx.fillStyle = rgbStr(lc, .28 + ls * .68); cx.beginPath();
      cx.moveTo(-18, 0.5); cx.bezierCurveTo(-11, 5.2, -4, 6.4, 0, 3.8); cx.bezierCurveTo(4, 6.4, 11, 5.2, 18, 0.5);
      cx.bezierCurveTo(11, -7.8, 4, -9.5, 0, -9.2); cx.bezierCurveTo(-4, -9.5, -11, -7.8, -18, 0.5); cx.closePath(); cx.fill();
      cx.lineWidth = 2.1; cx.beginPath(); cx.moveTo(-17.5, 0.6); cx.quadraticCurveTo(-6, -1.2, 0, 0.4); cx.quadraticCurveTo(6, -1.2, 17.5, 0.6); cx.stroke();
      cx.fillStyle = `rgba(255,248,250,${.28 + ls * .42})`; cx.beginPath(); cx.ellipse(-3.5, -5.2, 5.5, 1.8, -.12, 0, Math.PI * 2); cx.fill();
      cx.beginPath(); cx.ellipse(4.8, -5.0, 2.8, 1.2, .15, 0, Math.PI * 2); cx.fill();
    }
    cx.restore();
  }
  // eyes + clipped irises (an 'orig' shape with a painted iris uses the almond opening, and vice versa the crystal iris)
  if (eyesOn) {
    const eShape = dna.eyeShape === 'orig' ? 'almond' : dna.eyeShape, iStyle = dna.irisStyle === 'orig' ? 'crystal' : dna.irisStyle;
    const lashC = hex(dna.lashCol), lashHi = mix3(lashC, [.55, .45, .58], .28), sp = EYE_SPEC[eShape] || EYE_SPEC.almond;
    const trace = () => {
      cx.beginPath(); cx.moveTo(sp.inX, sp.inY);
      if (eShape === 'sharp') { cx.bezierCurveTo(sp.inX + 12, sp.topY + 2, sp.outX - 14, sp.topY + 2, sp.outX, sp.outY); cx.bezierCurveTo(sp.outX - 10, sp.botY - 1, sp.inX + 14, sp.botY + 1, sp.inX, sp.inY); }
      else if (eShape === 'phoenix') { cx.bezierCurveTo(sp.inX + 16, sp.topY + 1, sp.outX - 18, sp.topY + 7, sp.outX, sp.outY); cx.bezierCurveTo(sp.outX - 12, sp.botY + 4, sp.inX + 12, sp.botY - 2, sp.inX, sp.inY); }
      else if (eShape === 'droopy') { cx.bezierCurveTo(sp.inX + 12, sp.topY + 4, sp.outX - 10, sp.topY - 4, sp.outX, sp.outY); cx.bezierCurveTo(sp.outX - 12, sp.botY - 4, sp.inX + 14, sp.botY + 2, sp.inX, sp.inY); }
      else { cx.bezierCurveTo(sp.inX + 12, sp.topY + 5, sp.outX - 12, sp.topY + 5, sp.outX, sp.outY); cx.bezierCurveTo(sp.outX - 12, sp.botY - 4, sp.inX + 12, sp.botY - 4, sp.inX, sp.inY); }
      cx.closePath();
    };
    for (const s of [-1, 1]) {
      const left = s < 0, ec = mix3([.24, .46, .76], hex(left ? (dna.eyeHetero ? dna.eyeR : dna.eyeL) : dna.eyeL), dna.eyeMix);
      const ecDark = ec.map(z => z * .32), ecGlow = ec.map(z => clamp(z * 1.38 + .25, 0, 1));
      cx.save(); cx.translate((166 + s * (82.5 + dna.eyePosX)) * sx, (363 + dna.eyePosY) * sy); cx.scale(s * dna.eyeSize * sx, dna.eyeSize * sy);
      trace(); cx.fillStyle = '#fbfbfd'; cx.fill();
      cx.save(); cx.clip();
      const sSh = cx.createLinearGradient(0, sp.topY + 4, 0, sp.topY - 16); sSh.addColorStop(0, 'rgba(128,136,164,.55)'); sSh.addColorStop(1, 'rgba(128,136,164,0)'); cx.fillStyle = sSh; cx.fillRect(-50, -40, 100, 80);
      const ir = sp.iRad * dna.irisSize;
      cx.save(); cx.translate(s * dna.irisPosX, dna.irisPosY);
      const ig = cx.createRadialGradient(0, -ir * .18, ir * .15, 0, 0, ir); ig.addColorStop(0, rgbStr(ecGlow, 1)); ig.addColorStop(.52, rgbStr(ec, 1)); ig.addColorStop(.86, rgbStr(ecDark, 1)); ig.addColorStop(1, 'rgba(18,16,28,.96)');
      cx.fillStyle = ig; cx.beginPath(); cx.ellipse(0, 0, ir * .92, ir * 1.04, 0, 0, Math.PI * 2); cx.fill();
      const uSh = cx.createLinearGradient(0, ir, 0, -ir * .2); uSh.addColorStop(0, 'rgba(14,12,26,.85)'); uSh.addColorStop(.55, 'rgba(14,12,26,.25)'); uSh.addColorStop(1, 'rgba(14,12,26,0)');
      cx.fillStyle = uSh; cx.beginPath(); cx.ellipse(0, 0, ir * .92, ir * 1.04, 0, 0, Math.PI * 2); cx.fill();
      const lGl = cx.createRadialGradient(0, -ir * .50, ir * .08, 0, -ir * .42, ir * .65); lGl.addColorStop(0, rgbStr(ecGlow, .45 + dna.eyeGlow * .50)); lGl.addColorStop(1, rgbStr(ecGlow, 0));
      cx.fillStyle = lGl; cx.beginPath(); cx.ellipse(0, -ir * .35, ir * .72, ir * .52, 0, 0, Math.PI * 2); cx.fill();
      if (iStyle === 'crystal') {
        cx.fillStyle = 'rgba(14,12,24,.94)'; cx.beginPath(); cx.ellipse(0, 0, ir * .34, ir * .38, 0, 0, Math.PI * 2); cx.fill();
        cx.strokeStyle = rgbStr(ecGlow, .62); cx.lineWidth = 1.4; cx.beginPath(); cx.arc(0, 0, ir * .56, Math.PI * 1.12, Math.PI * 1.88); cx.stroke();
      } else if (iStyle === 'starry') {
        cx.fillStyle = 'rgba(12,10,28,.95)'; cx.beginPath(); cx.ellipse(0, 0, ir * .36, ir * .40, 0, 0, Math.PI * 2); cx.fill();
        cx.fillStyle = `rgba(255,252,235,${.55 + dna.eyeGlow * .45})`; cx.beginPath(); const sr = ir * .38;
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, rr = k % 2 ? sr * .26 : sr, px = Math.cos(a) * rr, py = Math.sin(a) * rr; if (k) cx.lineTo(px, py); else cx.moveTo(px, py); }
        cx.closePath(); cx.fill();
        for (const [dx, dy, dr] of [[-.46, -.36, .09], [.44, -.40, .08], [.52, .10, .06], [-.38, .32, .07], [0, -.58, .08]]) { cx.beginPath(); cx.arc(dx * ir, dy * ir, dr * ir, 0, Math.PI * 2); cx.fill(); }
      } else if (iStyle === 'ring') {
        cx.fillStyle = 'rgba(14,12,24,.95)'; cx.beginPath(); cx.arc(0, 0, ir * .28, 0, Math.PI * 2); cx.fill();
        cx.strokeStyle = rgbStr(ecGlow, .88); cx.lineWidth = 2.0; cx.beginPath(); cx.arc(0, 0, ir * .52, 0, Math.PI * 2); cx.stroke();
        cx.strokeStyle = `rgba(255,250,230,${.5 + dna.eyeGlow * .45})`; cx.lineWidth = 1.2; cx.beginPath(); cx.arc(0, 0, ir * .74, 0, Math.PI * 2); cx.stroke();
      } else if (iStyle === 'cat') {
        cx.strokeStyle = rgbStr(ecGlow, .78); cx.lineWidth = 1.8; cx.beginPath(); cx.ellipse(0, 0, ir * .76, ir * .84, 0, 0, Math.PI * 2); cx.stroke();
        cx.fillStyle = 'rgba(10,8,16,.98)'; cx.beginPath(); cx.moveTo(0, ir * .68); cx.quadraticCurveTo(ir * .22, 0, 0, -ir * .68); cx.quadraticCurveTo(-ir * .22, 0, 0, ir * .68); cx.closePath(); cx.fill();
      } else {
        cx.fillStyle = 'rgba(14,12,24,.94)'; cx.beginPath(); cx.arc(0, 0, ir * .26, 0, Math.PI * 2); cx.fill();
        cx.strokeStyle = `rgba(255,244,210,${.45 + dna.eyeGlow * .45})`; cx.lineWidth = 1.35;
        for (let k = 0; k < 6; k++) { cx.save(); cx.rotate(k * Math.PI / 3); cx.beginPath(); cx.ellipse(ir * .48, 0, ir * .22, ir * .11, 0, 0, Math.PI * 2); cx.stroke(); cx.restore(); }
      }
      if (dna.eyeGlow > .02) {
        cx.fillStyle = `rgba(255,255,255,${clamp(.35 + dna.eyeGlow * .65, 0, 1)})`;
        cx.beginPath(); cx.ellipse(s * ir * .38, ir * .34, ir * .22, ir * .18, 0, 0, Math.PI * 2); cx.fill();
        cx.beginPath(); cx.arc(-s * ir * .34, -ir * .30, ir * .11, 0, Math.PI * 2); cx.fill();
      }
      cx.restore(); cx.restore();
      cx.fillStyle = rgbStr(lashC, .96); cx.beginPath();
      cx.moveTo(sp.inX - 2, sp.inY); cx.bezierCurveTo(sp.inX + 10, sp.topY + 11, sp.outX - 10, sp.topY + 11, sp.wingX, sp.wingY);
      cx.quadraticCurveTo(sp.outX + 2, sp.outY - 3, sp.outX - 1, sp.outY - 1); cx.bezierCurveTo(sp.outX - 12, sp.topY + 2, sp.inX + 12, sp.topY + 2, sp.inX - 2, sp.inY); cx.closePath(); cx.fill();
      cx.strokeStyle = rgbStr(lashC, .88); cx.lineWidth = 2.0; cx.lineCap = 'round';
      cx.beginPath(); cx.moveTo(sp.outX - 3, sp.outY + 4); cx.lineTo(sp.wingX + 2, sp.wingY + 3); cx.stroke();
      cx.beginPath(); cx.moveTo(sp.outX - 8, sp.outY + 9); cx.lineTo(sp.wingX - 2, sp.wingY + 7); cx.stroke();
      cx.strokeStyle = rgbStr(lashC, .58); cx.lineWidth = 2.0; cx.beginPath(); cx.moveTo(sp.outX - 1, sp.outY - 2); cx.bezierCurveTo(sp.outX - 10, sp.botY - 3, sp.inX + 14, sp.botY - 2, sp.inX + 6, sp.inY - 3); cx.stroke();
      cx.strokeStyle = rgbStr(lashHi, .52); cx.lineWidth = 1.55; cx.beginPath(); cx.moveTo(sp.inX + 4, sp.inY + 12); cx.quadraticCurveTo(0, sp.foldY, sp.outX + 3, sp.outY + 9); cx.stroke();
      cx.fillStyle = 'rgba(225,135,140,.42)'; cx.beginPath(); cx.arc(sp.inX + 2, sp.inY, 2.6, 0, Math.PI * 2); cx.fill();
      cx.restore();
    }
  }
  // brows
  if (browOn && dna.browStr > .02) {
    const bc = hex(dna.browCol), bs = dna.browStyle;
    for (const s of [-1, 1]) {
      cx.save(); cx.translate((166 + s * (82.5 + dna.browPosX)) * sx, (406 + dna.browPosY) * sy); cx.scale(s * dna.browSize * sx, dna.browSize * sy);
      cx.fillStyle = rgbStr(bc, dna.browStr); cx.beginPath();
      if (bs === 'willow') { cx.moveTo(-34, -2); cx.quadraticCurveTo(-8, 8, 12, 5); cx.quadraticCurveTo(26, 1, 37, -5); cx.quadraticCurveTo(24, -2, 11, 1); cx.quadraticCurveTo(-8, 3, -34, -6.5); }
      else if (bs === 'sword') { cx.moveTo(-35, -6); cx.lineTo(10, 3); cx.lineTo(38, 9); cx.lineTo(12, -2); cx.lineTo(-34, -11); }
      else if (bs === 'crescent') { cx.moveTo(-33, -4); cx.bezierCurveTo(-14, 11, 14, 11, 35, -6); cx.bezierCurveTo(14, 5, -14, 5, -33, -9); }
      else if (bs === 'soft') { cx.moveTo(-33, 2); cx.quadraticCurveTo(0, 3, 34, -8); cx.quadraticCurveTo(0, -3, -33, -4.5); }
      else { cx.moveTo(-35, -4); cx.quadraticCurveTo(-6, 3, 14, 10); cx.quadraticCurveTo(26, 5, 38, 2); cx.quadraticCurveTo(25, 1, 13, 5); cx.quadraticCurveTo(-6, -2, -34, -9); }
      cx.closePath(); cx.fill(); cx.restore();
    }
  }
  // 花鈿
  if (dna.mark !== 'none') {
    cx.save(); cx.translate(166 * sx, 414 * sy); cx.scale(dna.markSize * sx, -dna.markSize * sy);
    cx.fillStyle = dna.markCol; cx.strokeStyle = dna.markCol; cx.lineWidth = 1.8; cx.lineCap = 'round';
    const mk = dna.mark;
    if (mk === 'dot') { cx.beginPath(); cx.ellipse(0, 0, 4.5, 6.2, 0, 0, Math.PI * 2); cx.fill(); cx.fillStyle = 'rgba(255,240,220,.45)'; cx.beginPath(); cx.arc(-1.2, 1.6, 1.6, 0, Math.PI * 2); cx.fill(); }
    else if (mk === 'lotus') {
      cx.beginPath(); cx.moveTo(0, -13); cx.quadraticCurveTo(7, -2, 0, 10); cx.quadraticCurveTo(-7, -2, 0, -13); cx.fill();
      for (const s of [-1, 1]) { cx.beginPath(); cx.moveTo(0, 6); cx.quadraticCurveTo(s * 14, 2, s * 12, -8); cx.quadraticCurveTo(s * 5, -1, 0, 6); cx.fill(); cx.beginPath(); cx.arc(s * 15, 2, 2.1, 0, Math.PI * 2); cx.fill(); }
      cx.fillStyle = '#ffe8a3'; cx.beginPath(); cx.arc(0, 1, 2.3, 0, Math.PI * 2); cx.fill();
    } else if (mk === 'sword') {
      cx.beginPath(); cx.moveTo(0, -16); cx.lineTo(3.2, -2); cx.lineTo(0, 13); cx.lineTo(-3.2, -2); cx.closePath(); cx.fill();
      cx.beginPath(); cx.moveTo(-11, 2); cx.quadraticCurveTo(0, 6, 11, 2); cx.stroke(); cx.beginPath(); cx.arc(0, 15, 2, 0, Math.PI * 2); cx.fill();
    } else if (mk === 'frost') {
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(Math.cos(a) * 12, Math.sin(a) * 12); cx.stroke(); }
      cx.beginPath(); cx.arc(0, 0, 3.2, 0, Math.PI * 2); cx.fill();
    } else if (mk === 'demon') {
      cx.beginPath(); cx.moveTo(0, -14); cx.bezierCurveTo(6, -5, 9, 2, 0, 13); cx.bezierCurveTo(-9, 2, -6, -5, 0, -14); cx.fill();
      for (const s of [-1, 1]) { cx.beginPath(); cx.moveTo(s * 4, 4); cx.quadraticCurveTo(s * 18, 0, s * 22, -10); cx.quadraticCurveTo(s * 13, -4, s * 5, -3); cx.fill(); }
    }
    cx.restore();
  }
  return cv;
}
// ---- hanfu atlas: a parametric copy of the engine's hfAtlasXX (E:3119) — same 4-tile layout and math, colours from `pal`
const GAME_PAL = Object.freeze({
  skirtL: [.97, .96, .98], skirtM: [.91, .87, .98], blush: [.98, .80, .89], blossom: [.99, .80, .90], blossomC: [.96, .78, .56],
  embA: [.99, .86, .70], embB: [.93, .60, .72], vine: [.90, .76, .52], trim: [.88, .74, .50], hemBand: [.74, .62, .90], hemEdge: [.96, .92, .99],
  gauzeL: [.95, .93, .99], gauzeM: [.84, .77, .97], gauzeHem: [.97, .76, .90], gauzeLine: [.95, .88, .99],
  beltA: [.84, .56, .70], beltB: [.95, .72, .82], beltTrim: [.90, .76, .50], beltStripe: [.62, .44, .66], beltGold: [.96, .86, .66],
  ribA: [.93, .88, 1], ribB: [.98, .70, .86], ribEdge: [.98, .95, 1]
});
function palOf(dna) {     // DNA colours → atlas palette (spec §3.4 table)
  const M = hex(dna.cMain), H = hex(dna.cHem), G = hex(dna.cGauze), B = hex(dna.cBelt), R = hex(dna.cRib), L = hex(dna.cLine);
  return {
    skirtL: M, skirtM: mix3(M, G, .55), blush: R, blossom: lighten(R, .35), blossomC: H,
    embA: lighten(H, .35), embB: mix3(R, L, .5), vine: H, trim: H, hemBand: L, hemEdge: lighten(G, .7),
    gauzeL: lighten(G, .75), gauzeM: lighten(G, .2), gauzeHem: lighten(R, .3), gauzeLine: lighten(G, .8),
    beltA: B, beltB: lighten(B, .3), beltTrim: H, beltStripe: darken(B, .3), beltGold: lighten(H, .3),
    ribA: R, ribB: M, ribEdge: lighten(M, .5)
  };
}
function atlasRows(d, N, P, y0, y1) {     // scalar (allocation-free) form of the same math
  const TAU = Math.PI * 2, hs = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); }, sm = smooth;
  let r = 0, g = 0, b = 0;
  const set = c => { r = c[0]; g = c[1]; b = c[2]; };
  const mixTo = (c, t) => { r += (c[0] - r) * t; g += (c[1] - g) * t; b += (c[2] - b) * t; };
  const lerpC = (A, B, t) => { r = A[0] + (B[0] - A[0]) * t; g = A[1] + (B[1] - A[1]) * t; b = A[2] + (B[2] - A[2]) * t; };
  for (let y = y0; y < y1; y++) for (let x = 0; x < N; x++) {
    const u = (x + .5) / N, v = (y + .5) / N; let al = 1;
    if (u < .5) {
      const uu = u / .5; lerpC(P.skirtL, P.skirtM, sm(.30, .78, v)); mixTo(P.blush, sm(.80, .99, v));
      const pl = .5 + .5 * Math.sin(uu * TAU * 28 + Math.sin(v * 5) * .8), bf = .5 + .5 * Math.sin(uu * TAU * 7 + 1.3), k = sm(.04, .55, v);
      const shd = (1 - .20 * k * (1 - pl) * (1 - pl)) * (.93 + .07 * bf * k + .07 * (1 - k)); r *= shd; g *= shd; b *= shd;
      { const gx = uu * 22, gy = v * 17, ix = Math.floor(gx), iy = Math.floor(gy); if (hs(ix, iy) > .80 && v > .12 && v < .74) { const px = gx - ix - .5, py = gy - iy - .5, rr = Math.hypot(px, py), a = Math.atan2(py, px);
        if (rr < .20 + .09 * Math.cos(a * 5 + hs(iy, ix) * 6)) mixTo(P.blossom, .8); if (rr < .07) set(P.blossomC); } }
      if (v > .80 && v < .905) { const gx = uu * 16, px = gx - Math.floor(gx) - .5, py = (v - .8525) / .105, rr = Math.hypot(px, py * 1.0), a = Math.atan2(py, px);
        if (rr < .30 + .12 * Math.cos(a * 6)) mixTo(P.embA, .85); if (rr < .10) set(P.embB);
        const vn = Math.abs(py - .34 * Math.sin(gx * TAU)); if (vn < .05 && rr > .44) mixTo(P.vine, .8); }
      if (Math.abs(v - .792) < .0045 || Math.abs(v - .912) < .0045) set(P.trim);
      if (v > .955) set(P.hemBand); if (v > .982) set(P.hemEdge);
    } else if (u < .75) {
      const uu = (u - .5) / .25, pl = .5 + .5 * Math.sin(uu * TAU * 18 + v * 3); lerpC(P.gauzeL, P.gauzeM, sm(.15, .95, v)); mixTo(P.gauzeHem, sm(.84, 1, v));
      const k = .90 + .10 * pl; r *= k; g *= k; b *= k;
      if (Math.abs(v - .93) < .006) set(P.gauzeLine);
      if (v > .955 + .02 * Math.sin(uu * TAU * 14)) al = 0;
    } else if (v < .5) {
      const uu = (u - .75) / .25, vv = v / .5, e = Math.sin(uu * TAU * 10 + vv * 14) * .5 + .5;
      lerpC(P.beltA, P.beltB, .35 + .3 * e + .35 * Math.sin(Math.PI * vv)); if (vv < .10 || vv > .90) set(P.beltTrim); else if (vv < .15 || vv > .85) set(P.beltStripe);
      if (Math.abs(vv - .5) < .035 && Math.sin(uu * TAU * 24) > .2) set(P.beltGold);
    } else {
      const uu = (u - .75) / .25, vv = (v - .5) / .5; lerpC(P.ribA, P.ribB, sm(.05, .9, vv)); const k = .94 + .06 * Math.sin(vv * 90); r *= k; g *= k; b *= k;
      if (uu < .10 || uu > .90) set(P.ribEdge); al = 1 - sm(.74, .99, vv);
    }
    const o = (y * N + x) * 4; d[o] = r * 255; d[o + 1] = g * 255; d[o + 2] = b * 255; d[o + 3] = al * 255;
  }
}
function atlasDNA(N, pal) { const d = new Uint8ClampedArray(N * N * 4); atlasRows(d, N, pal || GAME_PAL, 0, N); return d; }
function* atlasJob(N, pal, out) { const d = new Uint8ClampedArray(N * N * 4); for (let y = 0; y < N; y += 32) { atlasRows(d, N, pal, y, Math.min(N, y + 32)); yield; } out.src = d; out.w = out.h = N; }
// ---- body skin: the engine's own hfRecolorPx(…,'hanfu') on the raw image, then the skin mask tinted (64-row slices)
function* skinBody(bmp, dna, out) {
  const w = bmp.width, h = bmp.height, cv = canvas(w, h), cx = ctx2d(cv); cx.drawImage(bmp, 0, 0);
  const raw = cx.getImageData(0, 0, w, h).data, o = new Uint8ClampedArray(raw), st = hex(dna.skinTint), B = dna.skinBright, Wm = dna.skinWarm;
  const tinted = dna.skinTint !== GAME.skinTint || B !== GAME.skinBright || Wm !== GAME.skinWarm, row = w * 4;
  yield;
  for (let y = 0; y < h; y += 64) {
    const a = y * row, b = Math.min(h, y + 64) * row;
    hfRecolorPx(o.subarray(a, b), 'hanfu');
    if (tinted) for (let i = a; i < b; i += 4) {
      const r = raw[i] / 255, g = raw[i + 1] / 255, bl = raw[i + 2] / 255, sk = smooth(.06, .13, r - bl) * smooth(.55, .7, r); if (sk <= 0) continue;
      const tr = clamp(r * st[0] * B + Wm * .08, 0, 1), tg = clamp(g * st[1] * B - Wm * .02, 0, 1), tb = clamp(bl * st[2] * B - Wm * .06, 0, 1);
      o[i] = o[i] + 255 * (tr - r) * sk; o[i + 1] = o[i + 1] + 255 * (tg - g) * sk; o[i + 2] = o[i + 2] + 255 * (tb - bl) * sk;
    }
    yield;
  }
  out.src = o; out.w = w; out.h = h;
}

// =====================================================================================================
// 5. GL: re-upload into the existing CH.glTex slot on the scratch unit 7 (same size, mips, params as chTextures)
// =====================================================================================================
function upTex(slot, src, w, h) {
  const g = gl, t = CH.glTex && CH.glTex[slot]; if (!t) return false;
  const t0 = now();
  g.activeTexture(g.TEXTURE7); g.bindTexture(g.TEXTURE_2D, t); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
  if (ArrayBuffer.isView(src)) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(src.buffer, src.byteOffset, src.byteLength));
  else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, src);
  g.generateMipmap(g.TEXTURE_2D); g.bindTexture(g.TEXTURE_2D, null); g.activeTexture(g.TEXTURE0);
  STATS.upMs += now() - t0;     // texImage2D + mips (CPU-side in SwiftShader; ≈ GPU work elsewhere)
  return true;
}
// back to the engine's own texture (the very blob chTextures uploaded): the default look returns bit-exact
function* restoreTex(slot) {
  const f = CH.md.texFiles && CH.md.texFiles[slot]; if (!f) return;
  const bmp = yield createImageBitmap(f, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  upTex(slot, bmp); try { bmp.close(); } catch (e) { /* ok */ }
}

// =====================================================================================================
// 6. body (per frame, allocation-free): wrappers outside 50's (gcSample flag → first of clHairSim / gcMats scales)
// =====================================================================================================
const BODY = { on: false, pending: 0, suspend: 0, k: null, I: null, md: null, H0: 0, h0: null };
function restW(g) {     // rest world matrices without touching g.W / g.Wb (pure)
  const W = new Array(g.nn);
  for (const i of g.order) { const r = g.rest[i], L = r.m ? r.m : mFromQ(r.r, r.s, r.t); W[i] = g.par[i] < 0 ? L : mMul(W[g.par[i]], L); }
  return W;
}
function bodyIdx(md) {
  if (BODY.md === md) return BODY.I;
  BODY.md = md; BODY.I = null;
  try {
    const g = md.gc, N = md.gcx.J.nodes, f = re => N.findIndex(n => re.test(n.name || ''));
    const I = { center: f(/^CenterBodyBone/i), hip: f(/^hipBone/i), lower: f(/^lowerBodyBone/i), upper: f(/^UpperBodyBone/i), head: f(/^headBone/i),
      bubL: f(/^BubBone\.L/i), bubR: f(/^BubBone\.R/i), shoL: f(/^shoulderBone\.L/i), shoR: f(/^shoulderBone\.R/i),
      thL: f(/^ThighBone\.L/i), thR: f(/^ThighBone\.R/i), shL: f(/^ShinBone\.L/i), shR: f(/^ShinBone\.R/i), ftL: f(/^footBone\.L/i), ftR: f(/^footBone\.R/i), lift: [0, 0, 0] };
    for (const k in I) if (k !== 'lift' && (I[k] < 0 || !g.S[I[k]] || !g.T[I[k]])) throw new Error('bone ' + k + ' missing');
    // centre lift = (legs − 1) × (thigh + shin) measured in the bind pose, converted into the centre's parent space
    const W = restW(g), d = (a, b) => Math.hypot(W[a][12] - W[b][12], W[a][13] - W[b][13], W[a][14] - W[b][14]);
    const len = (d(I.thL, I.shL) + d(I.shL, I.ftL) + d(I.thR, I.shR) + d(I.shR, I.ftR)) / 2, p = g.par[I.center];
    const inv = p >= 0 ? mInv(W[p]) : mI();
    I.lift = [inv[4] * len, inv[5] * len, inv[6] * len]; I.len = len;
    BODY.I = I;
  } catch (e) { logE('bodyIdx', e); }
  return BODY.I;
}
const medW = () => { try { return XX.playerFx && XX.playerFx.medW ? XX.playerFx.medW() : 0; } catch (e) { return 0; } };
function bodyApply(g) {
  if (!BODY.pending) return; BODY.pending = 0;
  if (!BODY.on || BODY.suspend || !CH.md || g !== CH.md.gc) return;
  const I = BODY.I && BODY.md === CH.md ? BODY.I : bodyIdx(CH.md); if (!I) return;
  const k = BODY.k, S = g.S, Tt = g.T, legs = lerp1(k.legs, 1, medW());
  let s = S[I.head]; s[0] *= k.headScale; s[1] *= k.headScale; s[2] *= k.headScale;
  s = S[I.bubL]; s[0] *= k.bust; s[1] *= k.bust; s[2] *= k.bust;
  s = S[I.bubR]; s[0] *= k.bust; s[1] *= k.bust; s[2] *= k.bust;
  s = S[I.lower]; s[0] *= k.waist; s[2] *= k.waist;
  const iw = lerp1(1, 1 / Math.max(k.waist, .5), .72); s = S[I.upper]; s[0] *= iw; s[2] *= iw;
  s = S[I.hip]; s[0] *= k.hip; s[2] *= k.hip;
  const ih = lerp1(1, 1 / Math.max(k.hip, .5), .65);
  s = S[I.thL]; s[0] *= ih; s[2] *= ih; s[1] *= legs; s = S[I.thR]; s[0] *= ih; s[2] *= ih; s[1] *= legs;
  S[I.shL][1] *= legs; S[I.shR][1] *= legs;
  const sk = lerp1(1, k.shoulder, .45); Tt[I.shoL][0] *= k.shoulder; S[I.shoL][0] *= sk; Tt[I.shoR][0] *= k.shoulder; S[I.shoR][0] *= sk;
  if (Math.abs(legs - 1) > .001) { const c = Tt[I.center], e = legs - 1; c[0] += I.lift[0] * e; c[1] += I.lift[1] * e; c[2] += I.lift[2] * e; }
}
if (typeof gcSample === 'function') { const _gs = gcSample; gcSample = function (g, clip, t, T, R, S) { const r = _gs(g, clip, t, T, R, S); if (g && S === g.S && BODY.on && hasCH() && CH.md && g === CH.md.gc) BODY.pending = 1; return r; }; }
// (never throws into the engine: a throw here would make gcUpdate disable the hair sim or the whole animation)
function bodySafe(g) { try { bodyApply(g); } catch (e) { BODY.pending = 0; BODY.on = false; STATS.err++; logE('body', e); } }
if (typeof clHairSim === 'function') { const _hs = clHairSim; clHairSim = function (g, dt) { if (BODY.pending) bodySafe(g); return _hs(g, dt); }; }
if (typeof gcMats === 'function') { const _gm = gcMats; gcMats = function (g) { if (BODY.pending) bodySafe(g); return _gm(g); }; }
function setBody(dna) {
  const def = GROUPS.body.every(k => dna[k] === GAME[k]);
  if (!BODY.h0) BODY.h0 = { h: CH.height, s: CH.scale };
  if (!BODY.H0) BODY.H0 = Math.max(1e-3, CH.md.y1 - CH.md.y0);
  if (def) { BODY.on = false; BODY.k = null; CH.height = BODY.h0.h; CH.scale = BODY.h0.s; }
  else { BODY.k = {}; for (const k of GROUPS.body) BODY.k[k] = dna[k]; bodyIdx(CH.md); BODY.on = true; CH.height = dna.height; CH.scale = dna.height / BODY.H0; }
  if (typeof RIB !== 'undefined') RIB.ready = false;          // ribbon rest lengths follow CH.scale
  lp({ seatK: def ? 1 : dna.height / 1.62 });
}

// =====================================================================================================
// 7. face / hair sculpt (one shot): raw mesh-space positions rebuilt from md.gcx, written to md.pos + CH.posBuf range
// =====================================================================================================
const SC = { md: null, ok: false, head: null, hair: null, lo: 0, hi: 0, orig: null, on: false };
function sculptInit(md) {
  if (SC.md === md) return SC.ok;
  SC.md = md; SC.ok = false; SC.head = []; SC.hair = [];
  try {
    const X = md.gcx, J = X.J, N = J.nodes || [], par = new Int32Array(N.length).fill(-1); N.forEach((n, i) => (n.children || []).forEach(c => { par[c] = i; }));
    const loc = n => n.matrix ? Float32Array.from(n.matrix) : mFromQ(n.rotation || [0, 0, 0, 1], n.scale || [1, 1, 1], n.translation || [0, 0, 0]);
    const W = new Array(N.length), wm = i => W[i] || (W[i] = par[i] < 0 ? loc(N[i]) : mMul(wm(par[i]), loc(N[i])));
    const F = md.gc && md.gc.flip ? -1 : 1; let nv = 0, yLo = 1e9, yHi = -1e9, err = 0;
    for (let ni = 0; ni < N.length; ni++) {
      const node = N[ni]; if (node.mesh == null) continue;
      const skin = node.skin != null ? J.skins[node.skin] : null; let jm = null;
      if (skin) { const ib = skin.inverseBindMatrices != null ? X.acc(skin.inverseBindMatrices) : null; jm = skin.joints.map((j, k) => mMul(wm(j), ib ? ib.subarray(k * 16, k * 16 + 16) : mI())); }
      const M = wm(ni);
      for (const pr of J.meshes[node.mesh].primitives) {
        if (pr.mode != null && pr.mode !== 4) continue; const at = pr.attributes; if (at.POSITION == null) continue;
        const mn = (J.materials && J.materials[pr.material] && J.materials[pr.material].name) || '', isHead = /head|face/i.test(mn), isHair = /hair/i.test(mn);
        const cnt = J.accessors[at.POSITION].count;
        if (isHead || isHair) {
          const pos = X.acc(at.POSITION), J0 = skin && at.JOINTS_0 != null ? X.acc(at.JOINTS_0) : null, W0 = skin && at.WEIGHTS_0 != null ? X.acc(at.WEIGHTS_0) : null;
          for (let v = 0; v < cnt; v++) {
            let m;
            if (J0 && W0) { m = new Float32Array(16); let s = 0; for (let k = 0; k < 4; k++) s += W0[v * 4 + k]; s = s || 1; for (let k = 0; k < 4; k++) { const w = W0[v * 4 + k] / s; if (w <= 0) continue; const a = jm[J0[v * 4 + k] | 0]; for (let t = 0; t < 16; t++) m[t] += a[t] * w; } }
            else m = M;
            const e = { vi: nv + v, rx: pos[v * 3], ry: pos[v * 3 + 1], rz: pos[v * 3 + 2], m };
            const q = mP(m, [e.rx, e.ry, e.rz]), P = md.pos, o = e.vi * 3;
            err = Math.max(err, Math.abs(q[0] * F - P[o]), Math.abs(q[1] - P[o + 1]), Math.abs(q[2] * F - P[o + 2]));
            if (isHead) { SC.head.push(e); if (e.ry < yLo) yLo = e.ry; if (e.ry > yHi) yHi = e.ry; } else SC.hair.push(e);
          }
        }
        nv += cnt;
      }
    }
    // guard (different GLB): the raw head mesh must contain the sculpt band 2.48..2.86 (its bottom within 2 %), and the
    // rebuilt bind positions must reproduce md.pos
    if (!SC.head.length || !SC.hair.length) throw new Error('no head / hair vertices');
    if (Math.abs(yLo - 2.48) > 2.48 * .02 || yHi < 2.86 * .98) throw new Error('head mesh y ' + yLo.toFixed(3) + '..' + yHi.toFixed(3) + ' outside the sculpt band');
    if (!(err < 2e-3)) throw new Error('bind positions differ from md.pos by ' + err);
    let lo = 1e9, hi = -1; for (const e of SC.head.concat(SC.hair)) { if (e.vi < lo) lo = e.vi; if (e.vi > hi) hi = e.vi; }
    SC.lo = lo; SC.hi = hi; SC.orig = md.pos.slice(lo * 3, (hi + 1) * 3); SC.F = F; SC.err = err;
    SC.ok = true;
  } catch (e) { logE('sculpt', e); SC.ok = false; }
  return SC.ok;
}
const SC_KEYS = GROUPS.face.concat(GROUPS.hairShape);
function sculpt(dna) {     // port of applyFaceSculpt (C:2433) incl. the STEP 3 hair-style tuck (style = the one drawn, STY.cur)
  const md = CH.md; if (!sculptInit(md)) return false;
  const P = md.pos, F = SC.F, lo = SC.lo, hi = SC.hi, hs = STY.md === md ? STY.cur : 'long', EX = STY.md === md && STY.built ? STY.ex : null;
  if (SC_KEYS.every(k => dna[k] === GAME[k]) && hs === 'long') { P.set(SC.orig, lo * 3); if (EX) P.set(EX.orig, EX.lo * 3); SC.on = false; }
  else {
    const hCy = 2.76, hCz = -0.01, q = [0, 0, 0];
    const put = (e, x, y, z) => { const m = e.m, o = e.vi * 3; P[o] = (m[0] * x + m[4] * y + m[8] * z + m[12]) * F; P[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; P[o + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) * F; };
    for (const e of SC.head) {
      let x = e.rx, y = e.ry, z = e.rz; const ax = Math.abs(x), sx = Math.sign(x);
      // face width (review F6): the face band only (no cranium widening above the brows, where the bangs end), and a
      // constant shift beyond ax .22 so the ear moves with the face edge instead of being crossed by it
      const wW = smooth(2.48, 2.80, y) * (1 - smooth(2.86, 2.98, y)); x += sx * dna.fWidth * wW * Math.min(ax, 0.22);
      const jawW = (1 - smooth(2.50, 2.71, y)) * smooth(0.015, 0.14, ax); x *= 1 - dna.fJaw * 0.42 * jawW;
      const chinW = (1 - smooth(2.49, 2.63, y)) * smooth(0.06, 0.21, z); y -= dna.fChin * 0.065 * chinW; z += dna.fChin * 0.025 * chinW;
      const ckW = Math.exp(-Math.pow((y - 2.66) / .075, 2)) * smooth(0.04, 0.14, ax) * smooth(0.08, 0.21, z); x += sx * dna.fCheek * 0.032 * ckW; z += dna.fCheek * 0.026 * ckW;
      const nsW = (1 - smooth(0.0, 0.042, ax)) * Math.exp(-Math.pow((y - 2.668) / .042, 2)) * smooth(0.17, 0.24, z); z += dna.fNose * 0.048 * nsW;
      if (dna.fEar > 0.005 && ax > 0.195) { const earW = smooth(0.195, 0.268, ax) * Math.exp(-Math.pow((y - 2.74) / .10, 2)); x += sx * dna.fEar * 0.095 * earW; y += dna.fEar * 0.055 * earW; z -= dna.fEar * 0.045 * earW; }
      x = x * dna.faceSize; y = hCy + (y - hCy) * dna.faceSize + dna.facePosY; z = hCz + (z - hCz) * dna.faceSize + dna.facePosZ;
      put(e, x, y, z);
    }
    const hSc = dna.hairSize * (dna.faceSize > 1 ? dna.faceSize : lerp1(1, dna.faceSize, .55)), pivY = 2.82, pivZ = -0.02, earY = 2.68;   // a bigger face never outgrows the hair shell
    const tuck = hs !== 'long', bob = hs === 'bob';
    for (const e of SC.hair) {
      let x = e.rx, y = e.ry, z = e.rz;
      if (tuck && y < 2.58 && z < -0.06) {     // fold the base hair's lower back cascade up (bob: to the nape; others: into the crown)
        const t = smooth(2.58, 1.80, y);
        if (bob) { y = lerp1(y, 2.46, t * .90); x *= 1 - .22 * t; z = lerp1(z, -0.22, t * .65); }
        else { y = lerp1(y, 2.74, t * .96); x *= 1 - .52 * t; z = lerp1(z, -0.18, t * .85); }
      } else if ((bob || hs === 'updo') && y < 2.56) {     // review F9: the front side locks too (短髮: jaw length; 盤髻: tucked up)
        const t = smooth(2.56, 1.95, y);
        if (bob) { y = lerp1(y, 2.47, t * .92); x *= 1 - .10 * t; z -= .015 * t; }
        else { y = lerp1(y, 2.55, t * .90); x *= 1 - .18 * t; z = lerp1(z, z - .05, t); }
      }
      if (y < earY && Math.abs(dna.hairLen - 1) > 0.004) y = earY - (earY - y) * dna.hairLen;
      if (Math.abs(dna.fWidth) > 0.005) x += Math.sign(x) * dna.fWidth * smooth(2.48, 2.80, y) * (1 - smooth(2.86, 2.98, y)) * Math.min(Math.abs(x), 0.24) * 1.05;   // the face's own shift (F6)
      x = x * hSc; y = pivY + (y - pivY) * hSc + (dna.hairPosY + dna.facePosY); z = pivZ + (z - pivZ) * hSc + (dna.hairPosZ + dna.facePosZ);
      put(e, x, y, z);
    }
    if (EX) {      // the extras live in bind space (identity local → bind): pivots / ear line of the creator (isExtra)
      const pY = 1.72, pZ = 0, eY = 1.62, pM = .6044;
      for (const e of EX.v) {
        let x = e.rx, y = e.ry, z = e.rz;
        if (y < eY && Math.abs(dna.hairLen - 1) > 0.004) y = eY - (eY - y) * dna.hairLen;
        if (Math.abs(dna.fWidth) > 0.005 && y > 1.48 && y < 1.85) x *= 1 + dna.fWidth * 0.55 * smooth(0.04, 0.14, Math.abs(x));
        x = x * hSc; y = pY + (y - pY) * hSc + (dna.hairPosY + dna.facePosY) * pM; z = pZ + (z - pZ) * hSc + (dna.hairPosZ + dna.facePosZ) * pM;
        const o = e.vi * 3; P[o] = x * F; P[o + 1] = y; P[o + 2] = z * F;
      }
    }
    SC.on = true; void q;
  }
  const g = gl; g.bindBuffer(g.ARRAY_BUFFER, CH.posBuf); g.bufferSubData(g.ARRAY_BUFFER, lo * 12, P, lo * 3, (hi - lo + 1) * 3);
  if (EX) g.bufferSubData(g.ARRAY_BUFFER, EX.lo * 12, P, EX.lo * 3, (EX.hi - EX.lo + 1) * 3);
  g.bindBuffer(g.ARRAY_BUFFER, null);
  try {
    if (CH.morph && CH.morph.base && CH.morph.base.length === P.length) { CH.morph.base.set(P.subarray(lo * 3, (hi + 1) * 3), lo * 3); if (EX) CH.morph.base.set(P.subarray(EX.lo * 3, (EX.hi + 1) * 3), EX.lo * 3); }
  } catch (e) { /* morph */ }
  return true;
}

// =====================================================================================================
// 7b. hair styles (STEP 3): port of the creator's hairExtrasBuild (C:2098). All four extras (雙髻 / 馬尾 / 短髮 / 盤髻) are
//     built ONCE into md (one chBuild, the first time a style ≠ 長髮 is wanted); only the chosen one is drawn (m.skip),
//     the tuck sculpt above folds the base hair. The T-pose is sampled into scratch arrays (the live g.T/R/S, g.mat,
//     g.sh and 50's sit / relax overlay are never touched), only in state title / menu. hairPhys → HAIRP.on.
// =====================================================================================================
const STY = { md: null, built: false, cur: 'long', defer: false, hp0: null, ex: null, err: false, ms: 0, rebuilds: 0 };
const EXN = { buns: 'HairExtra_Buns', pony: 'HairExtra_Ponytail', bob: 'HairExtra_Bob', updo: 'HairExtra_Updo' }, PIN = 'Hanfu_HairPin';
function extrasGeom(md) {
  const g = md.gc; if (!g) throw new Error('no gc');
  const hairM = md.materials.find(m => /hair/i.test(m.name || '') && !/^HairExtra_/i.test(m.name || '')); if (!hairM) throw new Error('no hair material');
  const B = md.bones, bi = re => B.findIndex((b, i) => i && re.test(b.nameE || ''));
  const iHead = bi(/^headBone/i), iH1 = bi(/^BoneHair1/i), iH2 = bi(/^BoneHair2/i), iH3 = bi(/^BoneHair3/i), iH4 = bi(/^BoneHair4/i);
  if (iHead < 1) throw new Error('no headBone');
  // T-pose world matrices from scratch locals (g.T / g.R / g.S swapped in for one gcWorld call, then restored)
  const tClip = g.clips.find(c => /T-Pose/i.test(c.name)) || g.C.idle, sT = [], sR = [], sS = [], T0 = g.T, R0 = g.R, S0 = g.S;
  gcSample(g, tClip, 0, sT, sR, sS);
  const Wc = new Array(g.nn);
  try { g.T = sT; g.R = sR; g.S = sS; const W = gcWorld(g, false); for (let i = 0; i < g.nn; i++) Wc[i] = Float32Array.from(W[i]); }
  finally { g.T = T0; g.R = R0; g.S = S0; try { gcWorld(g, false); } catch (e) { /* live pose back next frame anyway */ } }
  const f = GCM.f, flipM = (A, o) => { for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = g.flip ? A[c * 4 + r] * f[r] * f[c] : A[c * 4 + r]; o[13] += g.yOff; return o; };
  const MC = {}, M = k => { if (MC[k]) return MC[k]; const A = new Float32Array(16); if (k === 0) A.set(GCM.I); else gcMulTo(A, Wc[g.joints[k - 1]], g.inv[k]); return (MC[k] = flipM(Float32Array.from(A), new Float32Array(16))); };
  const Whd = flipM(Wc[g.joints[iHead - 1]], new Float32Array(16));
  const ptH = (lx, ly, lz) => hfMP(Whd, [lx, ly, lz]);
  const ex = { rest: [], uv: [], w: [], idx: [], mats: [] };
  const addV = (p, uv, ws) => {
    const wClean = ws.filter(x => x[0] > 0 && x[1] > 1e-3).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const Mb = new Float64Array(16); let s = 0;
    for (const [b, w] of wClean) { const m = M(b); for (let i = 0; i < 16; i++) Mb[i] += m[i] * w; s += w; }
    for (let i = 0; i < 16; i++) Mb[i] /= s || 1;
    ex.rest.push(hfMP(hfInv(Mb), p)); ex.uv.push(uv); ex.w.push(wClean);
    return ex.rest.length - 1;
  };
  const addGrid = (rows, tris) => { for (let j = 0; j + 1 < rows.length; j++) { const A = rows[j], C = rows[j + 1], n = A.length; for (let i = 0; i + 1 < n; i++) tris.push(A[i], C[i + 1], A[i + 1], A[i], C[i], C[i + 1]); } };
  const addLobe = (cen, rx, ry, rz, rotZ, ws, tris, u0 = .14, u1 = .44, v0 = .32, v1 = .90, su = heroFine()?24:14, sv = heroFine()?16:10) => {
    const cz = Math.cos(rotZ), sz = Math.sin(rotZ), rows = [];
    for (let j = 0; j <= sv; j++) {
      const phi = j / sv * Math.PI, row = [];
      for (let i = 0; i <= su; i++) {
        const th = i / su * Math.PI * 2, rib = 1 + .055 * Math.sin(th * 7 + phi * 3);
        const lx = rx * rib * Math.sin(phi) * Math.cos(th), ly = ry * Math.cos(phi), lz = rz * rib * Math.sin(phi) * Math.sin(th);
        const rx2 = lx * cz - ly * sz, ry2 = lx * sz + ly * cz;
        row.push(addV(ptH(cen[0] + rx2, cen[1] + ry2, cen[2] + lz), [lerp1(u0, u1, i / su), lerp1(v0, v1, j / sv)], ws));
      }
      rows.push(row);
    }
    addGrid(rows, tris);
  };
  const addTube = (pts, rads, wsList, tris, u0 = .12, u1 = .46, v0 = .25, v1 = .95, na = heroFine()?20:12) => {
    const rows = [];
    for (let j = 0; j < pts.length; j++) {
      const c = pts[j], p0 = pts[Math.max(0, j - 1)], p1 = pts[Math.min(pts.length - 1, j + 1)];
      const Tn = hfN(hfSub(p1, p0)), ref = Math.abs(Tn[2]) < .9 ? [0, 0, 1] : [1, 0, 0];
      const N = hfN(hfCr(Tn, ref)), Bv = hfCr(Tn, N), r = rads[j], row = [];
      for (let i = 0; i <= na; i++) {
        const th = i / na * Math.PI * 2, fl = 1 + .08 * Math.sin(th * 5), dir = hfAdd(hfSc(N, Math.cos(th)), hfSc(Bv, Math.sin(th)));
        row.push(addV(hfAdd(c, hfSc(dir, r * fl)), [lerp1(u0, u1, i / na), lerp1(v0, v1, j / (pts.length - 1))], wsList[j]));
      }
      rows.push(row);
    }
    addGrid(rows, tris);
  };
  const push = (name, tris, st) => { for (const t of tris) ex.idx.push(t); ex.mats.push({ name, start: st, count: tris.length }); };
  { // 1. 雙髻 (C:2163): twin high rounded side buns + short tails beside the ears (tails on BoneHair1)
    const st = ex.idx.length, tris = [];
    for (const s of [-1, 1]) {
      addLobe([s * .25, .49, -.05], .125, .115, .115, s * .25, [[iHead, 1]], tris);
      addLobe([s * .23, .43, -.06], .105, .055, .105, s * .20, [[iHead, 1]], tris);
      const pts = [], rads = [], wsl = [];
      for (let k = 0; k <= 8; k++) { const fk = k / 8; pts.push(ptH(s * (.27 + fk * .05 + .02 * Math.sin(fk * 4)), .44 - fk * .58, -.06 - fk * .06)); rads.push(.052 * (1 - .72 * fk * fk)); wsl.push(iH1 > 0 ? [[iHead, 1 - fk * .55], [iH1, fk * .55]] : [[iHead, 1]]); }
      addTube(pts, rads, wsl, tris);
    }
    push(EXN.buns, tris, st);
  }
  { // 2. 馬尾 (C:2183): crown tie + long ponytail over BoneHair1..4 (simulated by clHairSim)
    const st = ex.idx.length, tris = [];
    addLobe([0, .54, -.21], .095, .075, .085, 0, [[iHead, 1]], tris);
    const pts = [], rads = [], wsl = [], b1 = iH1 > 0 ? iH1 : iHead, b2 = iH2 > 0 ? iH2 : b1, b3 = iH3 > 0 ? iH3 : b2, b4 = iH4 > 0 ? iH4 : b3;
    const sections = heroFine()?24:12;
    for (let k = 0; k <= sections; k++) {
      const fk = k / sections;
      pts.push(ptH(0, .54 + .06 * Math.sin(Math.PI * Math.min(1, fk * 2.2)) - fk * 1.12, -.22 - .24 * Math.pow(fk, .55) - .06 * fk));
      rads.push(.065 + .075 * Math.sin(Math.PI * Math.pow(fk, .75)) - .05 * Math.pow(fk, 2));
      if (fk < .25) wsl.push([[iHead, 1 - fk * 4], [b1, fk * 4]]);
      else if (fk < .55) wsl.push([[b1, 1 - (fk - .25) / .3], [b2, (fk - .25) / .3]]);
      else if (fk < .82) wsl.push([[b2, 1 - (fk - .55) / .27], [b3, (fk - .55) / .27]]);
      else wsl.push([[b3, 1 - (fk - .82) / .18], [b4, (fk - .82) / .18]]);
    }
    addTube(pts, rads, wsl, tris);
    push(EXN.pony, tris, st);
  }
  { // 3. 短髮 (C:2203): chin-to-shoulder bob shell
    const st = ex.idx.length, tris = [], rows = [], NVb = 9, NUb = 22;
    for (let j = 0; j <= NVb; j++) {
      const fj = j / NVb, y = .46 - fj * .58, row = [], rad = .235 + .055 * Math.sin(Math.PI * fj) - .038 * fj * fj;
      for (let i = 0; i <= NUb; i++) { const th = .62 + (Math.PI * 2 - 1.24) * (i / NUb), curl = 1 + .03 * Math.sin(th * 10) * fj; row.push(addV(ptH(Math.sin(th) * rad * curl, y, -.03 + Math.cos(th) * rad * curl), [lerp1(.12, .48, i / NUb), lerp1(.30, .92, fj)], [[iHead, 1]])); }
      rows.push(row);
    }
    addGrid(rows, tris);
    push(EXN.bob, tris, st);
  }
  { // 4. 盤髻 (C:2222): double-loop chignon — taller and fuller than v21's (review F9: it read like 短髮 from behind)
    const st = ex.idx.length, tris = [];
    addLobe([0, .68, -.08], .175, .140, .150, 0, [[iHead, 1]], tris);
    addLobe([-.14, .64, -.11], .110, .155, .100, -.45, [[iHead, 1]], tris);
    addLobe([.14, .64, -.11], .110, .155, .100, .45, [[iHead, 1]], tris);
    addLobe([0, .82, -.10], .105, .085, .095, 0, [[iHead, 1]], tris);
    addLobe([0, .46, -.25], .155, .115, .110, 0, [[iHead, 1]], tris);
    push(EXN.updo, tris, st);
    // gold hairpin (簪) through the chignon: its own untextured silk material (Hanfu_ → 50's scene-lit silk), drawn with 盤髻 only
    const st2 = ex.idx.length, t2 = [], pp = [], rr2 = [], ww = [];
    for (let k = 0; k <= 6; k++) { const f = k / 6; pp.push(ptH(-.26 + f * .52, .74 - f * .10, -.02 - f * .14)); rr2.push(.011 + (k === 6 ? .006 : 0)); ww.push([[iHead, 1]]); }
    addTube(pp, rr2, ww, t2, .5, .5, .5, .5, 8);
    addLobe([.27, .635, -.165], .030, .030, .030, 0, [[iHead, 1]], t2, .5, .5, .5, .5, 8, 6);
    push(PIN, t2, st2); ex.mats[ex.mats.length - 1].pin = true;
  }
  ex.hairM = hairM;
  return ex;
}
function buildExtras(md) {
  const t0 = now(), nTex = CH.glTex.length;
  const ex = extrasGeom(md), g = md.gc;
  const nv0 = md.nv, n = ex.rest.length, nv = nv0 + n;
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), biA = new Uint16Array(nv * 4), bwA = new Float32Array(nv * 4), ev = new Float32Array(nv).fill(1);
  pos.set(md.pos); nrm.set(md.nrm); uv.set(md.uv); biA.set(md.bi); bwA.set(md.bw); if (md.edgeV && md.edgeV.length === nv0) ev.set(md.edgeV);
  const F = g.flip ? -1 : 1, vs = [];
  for (let v = 0; v < n; v++) {
    const o = nv0 + v; pos.set(ex.rest[v], o * 3); uv[o * 2] = ex.uv[v][0]; uv[o * 2 + 1] = ex.uv[v][1];
    const ws = ex.w[v]; let s = 0; for (const [, w] of ws) s += w;
    ws.forEach(([b, w], k) => { biA[o * 4 + k] = b; bwA[o * 4 + k] = w / (s || 1); });
    vs.push({ vi: o, rx: ex.rest[v][0] * F, ry: ex.rest[v][1], rz: ex.rest[v][2] * F });
  }
  const acc = new Float32Array(n * 3);
  for (let t = 0; t < ex.idx.length; t += 3) { const a = ex.idx[t], b = ex.idx[t + 1], c = ex.idx[t + 2], nn = hfCr(hfSub(ex.rest[b], ex.rest[a]), hfSub(ex.rest[c], ex.rest[a])); for (const q of [a, b, c]) { acc[q * 3] += nn[0]; acc[q * 3 + 1] += nn[1]; acc[q * 3 + 2] += nn[2]; } }
  for (let v = 0; v < n; v++) { const l = Math.hypot(acc[v * 3], acc[v * 3 + 1], acc[v * 3 + 2]) || 1; nrm[(nv0 + v) * 3] = acc[v * 3] / l; nrm[(nv0 + v) * 3 + 1] = acc[v * 3 + 1] / l; nrm[(nv0 + v) * 3 + 2] = acc[v * 3 + 2] / l; }
  const idx = new Uint32Array(md.idx.length + ex.idx.length); idx.set(md.idx); const base = md.idx.length;
  for (let i = 0; i < ex.idx.length; i++) idx[base + i] = ex.idx[i] + nv0;
  const hm = ex.hairM;
  for (const m of ex.mats) md.materials.push(m.pin ? { name: m.name, nameE: '', unlit: false, diffuse: [1, .80, .40, 1], tex: -1, count: m.count, start: base + m.start, flag: 1 | 0x10, edgeSize: .6, edgeColor: [.35, .24, .10, 1] }
    : { name: m.name, nameE: '', unlit: hm.unlit, diffuse: (hm.diffuse || [1, 1, 1, 1]).slice(), tex: hm.tex, count: m.count, start: base + m.start, flag: 1 | 0x10, edgeSize: 1, edgeColor: [.22, .16, .28, 1] });
  const y0 = md.y0, y1 = md.y1, nm = md.name;
  Object.assign(md, { nv, pos, nrm, uv, bi: biA, bw: bwA, idx, edgeV: ev });
  md.y0 = y0; md.y1 = y1;        // the scale keeps the cached H0 (§3.2): the extras never change the measured height
  chBuild(md);                   // one rebuild (never chTextures)
  // checklist after the rebuild (spec §8 STEP 3)
  const bad = [];
  if (CH.glTex.length !== nTex) bad.push('glTex ' + nTex + '→' + CH.glTex.length);
  if (!/claris/i.test(md.name || '') || md.name !== nm) bad.push('name');
  if (!md.gc || md.gc !== g || !g.sh) bad.push('gc / sheath');
  if (BODY.H0 && Math.abs(CH.scale - CH.height / BODY.H0) > 1e-6) { CH.scale = CH.height / BODY.H0; bad.push('scale'); }
  if (typeof HAIRP !== 'undefined') HAIRP.ch = null;
  if (typeof RIB !== 'undefined') RIB.ready = false;
  STY.ex = { v: vs, lo: nv0, hi: nv - 1, orig: pos.slice(nv0 * 3, nv * 3), tris: ex.mats.reduce((o, m) => (o[m.name] = m.count / 3, o), {}), verts: n };
  STY.built = true; STY.rebuilds++; PARTS.touched = true;
  refreshSkip();                 // same frame: only the chosen extra is ever drawn
  try { const pf = XX.playerFx; if (pf && pf._dbg && pf._dbg.LOOK && pf._dbg.LOOK.on && pf.setLook) pf.setLook(true); } catch (e) { logE('look', e); }   // 50's look by identity, now
  STY.ms = Math.round((now() - t0) * 10) / 10;
  if (bad.length) logE('rebuild', new Error('after chBuild: ' + bad.join(', ')));
  return true;
}
function* styleJob(dna) {
  if (typeof HAIRP !== 'undefined') { if (STY.hp0 == null) STY.hp0 = HAIRP.on; HAIRP.on = dna.hairPhys === GAME.hairPhys ? STY.hp0 : !!dna.hairPhys; }
  const want = EXN[dna.hairStyle] ? dna.hairStyle : 'long';
  if (want !== 'long' && !STY.built) {
    if (STY.err) return;
    const st = XX.state; if (st !== 'title' && st !== 'menu') { STY.defer = true; return; }    // built later, in title / menu
    STY.defer = false;
    yield;
    try { buildExtras(CH.md); } catch (e) { STY.err = true; logE('extras', e); return; }
  }
  setStyle(want);
}
function setStyle(s) { if (STY.cur !== s) { STY.cur = s; Q.applied.sculpt = null; } refreshSkip(); }
XX.on('state', st => { try { if (STY.defer && (st === 'title' || st === 'menu')) { STY.defer = false; Q.applied.style = null; if (gate()) schedule(); } } catch (e) { logE('defer', e); } });

// =====================================================================================================
// 8. parts (m.skip = origSkip || partOff; boot mask), palettes via 50's lookParams
// =====================================================================================================
const PARTS = { touched: false, dna: null, mats: null, rib0: null, ribWant: null };
const MASK = { on: false, rib: true, t0: 0 };
function partOff(m) {
  const d = PARTS.dna, n = m.name || '';
  if (/^HairExtra_/i.test(n)) return EXN[STY.cur] !== n;      // only the chosen hair style is drawn
  if (n === PIN) return STY.cur !== 'updo';
  if (!d) return false;
  return (!d.pGauze && /^Hanfu_OuterGauze/i.test(n)) || (!d.pBelt && /^Hanfu_Belt/i.test(n)) || (!d.pSleeve && /^Hanfu_Sleeve/i.test(n));
}
function refreshSkip() {
  if (!hasCH() || !CH.mats) return;
  if (!PARTS.touched && !MASK.on) return;
  PARTS.mats = CH.mats;
  for (const m of CH.mats) { if (m._os === undefined) m._os = !!m.skip; m.skip = MASK.on || m._os || partOff(m); }
}
function setParts(dna) {
  const def = GROUPS.parts.every(k => dna[k] === GAME[k]);
  if (PARTS.rib0 == null && typeof RIB !== 'undefined') PARTS.rib0 = RIB.on;
  PARTS.dna = def ? null : Object.assign({}, dna); PARTS.touched = true;
  PARTS.ribWant = def ? PARTS.rib0 : !!dna.pRibbon;
  if (typeof RIB !== 'undefined') { if (MASK.on) MASK.rib = PARTS.ribWant; else RIB.on = PARTS.ribWant; }
  refreshSkip();
}
function setMask(on) {
  if (on === MASK.on || !hasCH()) return;
  if (on) { MASK.on = true; MASK.t0 = now(); if (typeof RIB !== 'undefined') { MASK.rib = RIB.on; RIB.on = false; } }
  else { MASK.on = false; if (typeof RIB !== 'undefined') RIB.on = MASK.rib; }
  STATS.masked = MASK.on;
  refreshSkip();
  if (!on && !PARTS.dna) { for (const m of CH.mats || []) if (m._os !== undefined) m.skip = m._os || partOff(m); }
}
function lp(o) { try { if (XX.playerFx && XX.playerFx.lookParams) XX.playerFx.lookParams(o); } catch (e) { logE('lookParams', e); } }
function setPal(dna) {
  if (GROUPS.costume.every(k => dna[k] === GAME[k])) { lp({ pal: null, edge: null, silkG: null }); return; }
  const M = hex(dna.cMain), G = hex(dna.cGauze), B = hex(dna.cBelt), R = hex(dna.cRib), L = hex(dna.cLine);
  lp({ pal: { C: M, B: mix3(M, G, .6), A: darken(mix3(B, L, .4), .35), G: R, P: R, L: lighten(R, .5) }, edge: darken(L, .55), silkG: lighten(R, .15) });
}
function setBlade(dna) {
  const def = GROUPS.blade.every(k => dna[k] === GAME[k]);
  lp({ swPal: def ? null : BLADE_PAL[dna.blade] || null, swIdle: def ? null : dna.swScale });
}

// =====================================================================================================
// 9. job queue: groups → jobs; diff by group key; live preview throttle; boot skip-mask (§3.6)
// =====================================================================================================
const LG = {     // look group → DNA keys
  parts: GROUPS.parts, blade: GROUPS.blade, pal: GROUPS.costume, body: GROUPS.body, style: GROUPS.hairStyle, sculpt: SC_KEYS.concat(['hairStyle']),
  headPaint: GROUPS.headPaint, hairPaint: GROUPS.hairPaint, atlas: GROUPS.costume, skinBody: GROUPS.skinBody
};
const ORDER = ['parts', 'blade', 'pal', 'body', 'style', 'sculpt', 'headPaint', 'hairPaint', 'atlas', 'skinBody'];
const HEAVY = { atlas: 1, skinBody: 1 }, TEXG = { headPaint: 1, hairPaint: 1, atlas: 1, skinBody: 1 };
const gkey = (dna, gr) => LG[gr].map(k => dna[k]).join('|');
const DEFKEY = {}; for (const gr of ORDER) DEFKEY[gr] = gkey(GAME, gr);
const texReady = () => !!(CH.glTex && CH.md && CH.md.textures && CH.glTex.length === CH.md.textures.length);
const Q = { tex: null, want: GAME, hold: false, applied: Object.assign({}, DEFKEY), running: false, md: null, lastTex: {}, waiters: [], frameDt: 16 };
function isDef(gr, dna) { return gkey(dna, gr) === DEFKEY[gr]; }
function* jobFor(gr, dna) {
  const S = slots();
  if (gr === 'parts') { setParts(dna); return; }
  if (gr === 'blade') { setBlade(dna); return; }
  if (gr === 'pal') { setPal(dna); return; }
  if (gr === 'body') { setBody(dna); return; }
  if (gr === 'style') { yield* styleJob(dna); return; }
  if (gr === 'sculpt') { sculpt(dna); return; }
  if (gr === 'hairPaint') {
    if (S.hair < 0) return;
    if (dna.hairOrig) { yield* restoreTex(S.hair); lp({ hairTint: null }); return; }
    const I = yield rawImages(); if (!I || !I.hair) return; const o = {}; yield* paintHair(I.hair, dna, o); upTex(S.hair, o.src); lp({ hairTint: [1, 1, 1] }); return;
  }
  if (gr === 'headPaint') {
    if (S.head < 0) return;
    if (isDef('headPaint', dna)) { yield* restoreTex(S.head); return; }
    const I = yield rawImages(); if (!I || !I.head) return; upTex(S.head, paintHead(I.head, dna)); return;
  }
  if (gr === 'atlas') {
    if (S.atlas < 0) return;
    if (isDef('atlas', dna)) { yield* restoreTex(S.atlas); return; }
    const o = {}; yield* atlasJob(CH.md.hf?.atlasSize || 512, palOf(dna), o); upTex(S.atlas, o.src, o.w, o.h); return;
  }
  if (gr === 'skinBody') {
    if (S.body < 0) return;
    if (isDef('skinBody', dna)) { yield* restoreTex(S.body); return; }
    const I = yield rawImages(); if (!I || !I.body) return; const o = {}; yield* skinBody(I.body, dna, o); upTex(S.body, o.src, o.w, o.h); return;
  }
}
const nextFrame = () => new Promise(r => requestAnimationFrame(t => r(t)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
function pending() {
  const out = []; for (const gr of ORDER) if (gkey(Q.want, gr) !== Q.applied[gr]) out.push(gr); return out;
}
function nextGroup() {
  for (const gr of ORDER) {
    if (gkey(Q.want, gr) === Q.applied[gr]) continue;
    if (Q.hold && HEAVY[gr] && !MASK.on) continue;          // heavy repaints wait for the slider release ('change')
    return gr;
  }
  return null;
}
// per-frame budget: 8 ms at 60 fps; on a slow frame (software renderer) up to 15 % of the measured frame time
const budget = () => clamp(Q.frameDt * .15, 8, 60);
let lastRaf = 0;
async function run() {
  if (Q.running) return; Q.running = true;
  const w0 = now(), up0 = STATS.upMs; let cpu = 0, jobs = 0, t0 = now();
  try {
    for (;;) {
      if (!gate()) break;
      if (Q.md !== CH.md) { Q.md = CH.md; Q.tex = null; Q.applied = Object.assign({}, DEFKEY); BODY.md = null; BODY.h0 = null; BODY.H0 = 0; SC.md = null; PARTS.touched = false; PARTS.rib0 = null; Object.assign(STY, { md: CH.md, built: false, cur: 'long', defer: false, ex: null, err: false }); }
      if (texReady() && Q.tex !== CH.glTex) {      // chTextures (re)built the textures: they are the engine's own again
        if (Q.tex) for (const g of ORDER) if (TEXG[g]) Q.applied[g] = DEFKEY[g];
        Q.tex = CH.glTex;
      }
      const gr = nextGroup(); if (!gr) break;
      if (TEXG[gr] && !texReady()) { if (MASK.on && now() - MASK.t0 > 1500) setMask(false); await sleep(100); t0 = now(); continue; }   // chTextures still decoding
      if (TEXG[gr] && !MASK.on) {     // live preview: ≤ 1 repaint per frame, ≥ 120 ms between repaints of one texture
        const dt = now() - (Q.lastTex[gr] || 0); if (dt < 120) { await sleep(120 - dt); t0 = now(); continue; }
      }
      const dna = Object.assign({}, Q.want), key = gkey(dna, gr), it = jobFor(gr, dna); let v, ok = true, jc = 0;
      for (;;) {
        const ts = now(); let r;
        try { r = it.next(v); } catch (e) { logE('job.' + gr, e); STATS.err++; ok = false; break; }
        const dt = now() - ts; cpu += dt; jc += dt;
        if (r.done) break;
        v = undefined;
        if (r.value && typeof r.value.then === 'function') { try { v = await r.value; } catch (e) { logE('job.' + gr, e); STATS.err++; ok = false; break; } t0 = now(); continue; }
        if (now() - t0 > budget()) { await nextFrame(); t0 = now(); }
      }
      STATS.last[gr] = Math.round(jc * 10) / 10; Q.applied[gr] = key; jobs++;          // a failed job is not retried until the DNA of the group changes again
      if (TEXG[gr]) { Q.lastTex[gr] = now(); if (!MASK.on) { await nextFrame(); t0 = now(); } }
      void ok;
      if (MASK.on && now() - MASK.t0 > 1500) setMask(false);   // hard reveal: show whatever is done
    }
  } catch (e) { logE('run', e); }
  finally {
    Q.running = false;
    STATS.jobs += jobs; STATS.cpuLast = Math.round(cpu * 10) / 10; STATS.wallLast = Math.round(now() - w0); STATS.upLast = Math.round((STATS.upMs - up0) * 10) / 10;
    if (Q.boot) { STATS.applyMs = STATS.cpuLast; STATS.wallMs = STATS.wallLast; STATS.uploadMs = STATS.upLast; STATS.boot = { cpu: STATS.applyMs, wall: STATS.wallMs, upload: STATS.uploadMs, jobs, groups: STATS.groups.slice() }; Q.boot = false; }
    if (MASK.on) setMask(false);
    if (gate() && nextGroup()) schedule();
    else {
      const w = Q.waiters; Q.waiters = []; for (const f of w) { try { f(true); } catch (e) { /* ok */ } }
      if (jobs) XX.emit('heroApplied', STATS.groups.slice());
    }
  }
}
function schedule() { if (!Q.running) Promise.resolve().then(run); }
// frame time probe (for the slice budget) + raw image release + material identity watch
XX.reg('lateTick', function heroLookTick(dt, raw) {
  const t = now(); if (lastRaf) Q.frameDt = Q.frameDt * .8 + Math.min(1000, t - lastRaf) * .2; lastRaf = t;
  if (!hasCH() || !CH.ok) return;
  if (CH.mats !== PARTS.mats && (PARTS.touched || MASK.on)) refreshSkip();
  if (Q.tex && CH.glTex !== Q.tex && texReady() && !Q.running && gate()) schedule();     // textures rebuilt under us: repaint
  if (RAW.img && !(XX.creator && XX.creator.isOpen && XX.creator.isOpen()) && !Q.running && t - RAW.t > 10000) rawRelease();
}, 'heroLook');

// =====================================================================================================
// 10. API: apply (commit / boot / revert), want (creator live preview), boot at charReady
// =====================================================================================================
function want(dna, o) {
  o = o || {};
  const d = dna ? HE.fixDna(dna) : null;
  Q.want = d || GAME; Q.hold = !!o.hold;
  STATS.groups = HE.dnaDiff(d);
  if (gate()) schedule();
  return STATS.groups.slice();
}
function apply(dna, o) { return want(dna, Object.assign({}, o, { hold: false })); }
function idle() { if (!Q.running && !(gate() && nextGroup())) return Promise.resolve(true); return new Promise(r => Q.waiters.push(r)); }
let booted = false, bootRes = null;
const ready = new Promise(r => { bootRes = r; });
function boot() {
  if (booted) return; if (!gate()) { if (hasCH() && CH.ok) { booted = true; bootRes(false); } return; }
  booted = true;
  const h = HE.get(), d = h && h.dna ? HE.fixDna(h.dna) : null, groups = HE.dnaDiff(d);
  if (!groups.length) { Q.want = GAME; bootRes(true); return; }
  Q.want = d; Q.hold = false; STATS.groups = groups; Q.boot = true;
  setMask(true);
  idle().then(() => bootRes(true));
  schedule();
}
XX.on('charReady', () => { try { boot(); } catch (e) { logE('boot', e); } });
XX.onReady(function heroLookReady() {
  try { if (!hasClarisSource()) bootRes(false); else if (hasCH() && CH.ok) boot(); } catch (e) { logE('ready', e); }
}, 'heroLookReady');

const L = HE.look = {
  apply, want, idle, ready, gate, stats: () => STATS,
  tables: { BODY_PRESETS, FACE_PRESETS, MAKEUP, SECTS, SWATCH, BLADE_PAL },
  // pure functions (tests / tools)
  paintHair, paintHead, atlasDNA, palOf, GAME_PAL, skinBody, sculptInit, rawImages, rawRelease,
  _st: { Q, BODY, SC, PARTS, MASK, RAW, STY }, styles: () => ({ built: STY.built, cur: STY.cur, defer: STY.defer, ms: STY.ms, rebuilds: STY.rebuilds, verts: STY.ex ? STY.ex.verts : 0, tris: STY.ex ? STY.ex.tris : null })
};
HE.ready = ready;
HE.stats = () => STATS;
void L;
