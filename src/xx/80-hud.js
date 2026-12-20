// src/xx/80-hud.js — 雲夢仙途 HUD & UI（水墨＋鎏金）
// Title screen, HUD, skill book, character sheet, world-space bars / damage numbers, banners, menus, touch buttons,
// onboarding. Everything is DOM/CSS plus two 2D canvases (overlay + minimap). Public API: XX.ui.* and XX.hud (see
// docs/modules/hud.md). Nothing here touches WebGL.
const XX = window.XX; if (!XX) return;
const D = document, PL = XX.player, P = S.player, C = XX.combat;
const clamp = XX.clamp;
const SERIF = '"Noto Serif TC","Songti TC","Source Han Serif TC","PMingLiU",serif';
const KAI = '"Kaiti TC","STKaiti","DFKai-SB","BiauKai","KaiTi",' + SERIF;
const TOUCH = D.body.classList.contains('touch');
const guard = (fn, label) => XX.safe(fn, 'hud.' + label);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function h(tag, cls, html, parent) { const e = D.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; if (parent) parent.appendChild(e); return e; }
const $ = (sel, root) => (root || D).querySelector(sel);
const vert = t => Array.from(String(t || '')).map(c => c === '　' ? '<span class="sp"></span>' : '<span>' + esc(c) + '</span>').join('');
const fmt = n => { n = Math.round(+n || 0); return n >= 100000 ? (n / 10000).toFixed(1) + '萬' : String(n); };
const num1 = n => { n = +n || 0; return Math.abs(n - Math.round(n)) < .05 ? String(Math.round(n)) : n.toFixed(1); };

// ---------------------------------------------------------------------------------------------------------------
// settings (save key 'settings')
// ---------------------------------------------------------------------------------------------------------------
const SET = Object.assign({ quality: null, sfx: true, hints: true, tut: {} }, XX.save && XX.save.get ? XX.save.get('settings', null) : null);
if (!SET.tut || typeof SET.tut !== 'object') SET.tut = {};
function saveSet() { try { XX.save.set('settings', SET); } catch (e) { /* storage off */ } }

const TUNE = {
  barRange: 46,          // m: world-space enemy bars are drawn inside this distance
  barMax: 40,            // bars per frame
  floatMax: 72,          // pooled damage numbers
  floatLife: 1.05,       // s
  mapRange: 95,          // m shown by the minimap radius
  mapHz: 10,             // minimap redraws per second
  toastLife: 2.8, bannerLife: 2.9, realmLife: 4.6,
  titleOrbit: .035,      // rad/s (sway rate)
  titleSway: .2,         // rad: half-width of the title camera sway around the spawn yaw
  titlePitch: -.07, titleDist: 7.6
};

// ---------------------------------------------------------------------------------------------------------------
// tables
// ---------------------------------------------------------------------------------------------------------------
const ELM = {
  physical: { n: '武', full: '外功', c: '#b7ab95' }, metal: { n: '金', full: '金', c: '#e2c264' }, wood: { n: '木', full: '木', c: '#69b878' },
  water: { n: '水', full: '水', c: '#58a1de' }, fire: { n: '火', full: '火', c: '#e46c3a' }, earth: { n: '土', full: '土', c: '#c0924c' },
  lightning: { n: '雷', full: '天雷', c: '#a286ec' }, ice: { n: '冰', full: '玄冰', c: '#8fd3ec' }, poison_yin: { n: '毒', full: '毒煞', c: '#8d66c0' },
  holy_zen: { n: '佛', full: '佛光', c: '#eecb5e' }
};
const elm = id => ELM[id] || ELM.physical;
const RAR = ['#8d8474', '#5fae86', '#4f8fd8', '#9a6fe0', '#e0b548', '#d8573f'];
const SLOTS = ['melee', 'ranged', 'buff'];
const SLOT = {
  melee: { n: '近戰', act: 'melee' }, ranged: { n: '遠程', act: 'ranged' }, buff: { n: '增益', act: 'buff' }, passive: { n: '被動', act: null }, pill: { n: '丹藥', act: 'pill' }
};
const SHAPE_N = { none: '常駐', arc_cone: '扇形斬擊', circle_aoe: '圓形範圍', dash_strike: '突進', line_pierce: '直線貫穿', projectile: '飛射', multi_projectile: '多重飛射', homing: '追蹤', ground_zone: '地面法陣', ring: '環身', self_aura: '自身' };
const STAT_CAT = { dot: 'dot', debuff_dot: 'dot', debuff: 'deb', hard_cc: 'cc', soft_cc: 'cc', control: 'cc', buff: 'buf' };
const KEYN = { Space: '空白', Escape: 'Esc', Tab: 'Tab', ShiftLeft: 'Shift', Mouse1: '中鍵', Mouse2: '右鍵' };
function keyName(action) {
  const v = XX.keyMap && XX.keyMap[action], c = Array.isArray(v) ? v[0] : v;
  if (!c) return '';
  return KEYN[c] || c.replace(/^Key|^Digit/, '');
}
const realmCls = () => (PL.d && PL.d.resName === '靈力') || PL.resName === '靈力' ? 'ling' : 'nei';
const resName = () => (PL.d && PL.d.resName) || PL.resName || '內力';

// ---------------------------------------------------------------------------------------------------------------
// procedural art: paper grain, brush strokes (SVG data URIs), jade-seal skill icons (canvas)
// ---------------------------------------------------------------------------------------------------------------
const svgURI = s => 'url("data:image/svg+xml,' + encodeURIComponent(s) + '")';
const PAPER = svgURI("<svg xmlns='http://www.w3.org/2000/svg' width='260' height='260'><filter id='n' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='.85 .32' numOctaves='2' seed='7' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .38  0 0 0 0 .29  0 0 0 0 .17  0 0 0 .5 -.14'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>");
function brush(color, seed, alpha) {
  return svgURI("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 60' preserveAspectRatio='none'><filter id='f' x='-6%' y='-40%' width='112%' height='180%'>" +
    "<feTurbulence type='fractalNoise' baseFrequency='.014 .13' numOctaves='3' seed='" + (seed || 3) + "'/><feDisplacementMap in='SourceGraphic' scale='17' xChannelSelector='R' yChannelSelector='G'/></filter>" +
    "<g filter='url(#f)' fill='" + color + "' fill-opacity='" + (alpha == null ? 1 : alpha) + "'><path d='M10 16 C70 7 290 6 362 11 L390 17 L368 25 L396 31 L364 38 L388 46 C300 55 80 55 12 47 C4 38 4 26 10 16Z'/>" +
    "<rect x='20' y='4' width='250' height='1.6' fill-opacity='.35'/><rect x='60' y='55' width='290' height='1.4' fill-opacity='.3'/></g></svg>");
}
const hex2rgb = hx => { const n = parseInt(hx.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rgbs = (c, a) => 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a == null ? 1 : a) + ')';
function hashStr(s) { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }
function rr(g, x, y, w, hh, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

let charFreq = null;
function glyphChar(sk) {
  if (!charFreq) { charFreq = {}; const all = (XX.DB && XX.DB.skills) || []; for (const s of all) for (const ch of s.name) charFreq[ch] = (charFreq[ch] || 0) + 1; }
  let best = sk.name[0], bf = 1e9;
  for (const ch of sk.name) { if (/[・·\s、，]/.test(ch)) continue; const f = charFreq[ch] || 1; if (f < bf) { bf = f; best = ch; } }
  return best;
}
function drawShapeGlyph(g, s, shape, r) {
  const c = s / 2;
  g.lineCap = 'round'; g.lineJoin = 'round';
  const stroke = (w, a) => { g.lineWidth = s * w; g.strokeStyle = 'rgba(255,255,255,' + a + ')'; g.stroke(); };
  switch (shape) {
    case 'arc_cone':
      for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(c * .9, c * 1.25, s * (.34 + i * .1), -2.5 + i * .08, -.5 - i * .06); stroke(.07 - i * .018, .62 - i * .16); }
      break;
    case 'circle_aoe':
      g.beginPath(); g.arc(c, c, s * .33, 0, 7); stroke(.045, .5);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + .3; g.beginPath(); g.moveTo(c + Math.cos(a) * s * .37, c + Math.sin(a) * s * .37); g.lineTo(c + Math.cos(a) * s * .46, c + Math.sin(a) * s * .46); stroke(.035, .45); }
      break;
    case 'dash_strike':
      for (let i = 0; i < 4; i++) { const o = (i - 1.5) * s * .12; g.beginPath(); g.moveTo(s * .1 + Math.abs(o) * .8, s * .86 + o * .5); g.lineTo(s * .86 - Math.abs(o) * .3, s * .16 + o * .5); stroke(i === 1 || i === 2 ? .06 : .028, i === 1 || i === 2 ? .55 : .3); }
      break;
    case 'line_pierce':
      g.beginPath(); g.moveTo(s * .1, s * .78); g.lineTo(s * .9, s * .22); stroke(.075, .55);
      g.beginPath(); g.moveTo(s * .72, s * .2); g.lineTo(s * .92, s * .2); g.lineTo(s * .86, s * .4); stroke(.045, .5);
      break;
    case 'projectile':
      g.beginPath(); g.moveTo(s * .1, s * .84); g.quadraticCurveTo(s * .4, s * .7, s * .68, s * .32); stroke(.05, .4);
      g.beginPath(); g.arc(s * .72, s * .28, s * .11, 0, 7); g.fillStyle = 'rgba(255,255,255,.6)'; g.fill();
      break;
    case 'multi_projectile':
      for (let i = -1; i <= 1; i++) { const a = -Math.PI / 4 + i * .42, x1 = s * .16 + Math.cos(a) * s * .66, y1 = s * .84 + Math.sin(a) * s * .66; g.beginPath(); g.moveTo(s * .16, s * .84); g.lineTo(x1, y1); stroke(.035, .38); g.beginPath(); g.arc(x1, y1, s * .07, 0, 7); g.fillStyle = 'rgba(255,255,255,.6)'; g.fill(); }
      break;
    case 'homing':
      g.beginPath(); g.moveTo(s * .12, s * .7); g.bezierCurveTo(s * .3, s * .1, s * .6, s * .95, s * .8, s * .3); stroke(.045, .48);
      g.beginPath(); g.arc(s * .8, s * .3, s * .08, 0, 7); g.fillStyle = 'rgba(255,255,255,.65)'; g.fill();
      break;
    case 'ground_zone':
      for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(c, s * .68, s * (.42 - i * .12), s * (.2 - i * .06), 0, 0, 7); stroke(.035, .5 - i * .1); }
      break;
    case 'ring':
      g.beginPath(); g.arc(c, c, s * .36, 0, 7); stroke(.05, .5); g.beginPath(); g.arc(c, c, s * .25, 0, 7); stroke(.025, .35);
      break;
    case 'self_aura':
      for (let i = -2; i <= 2; i++) { const x = c + i * s * .15, top = s * (.2 + Math.abs(i) * .1); g.beginPath(); g.moveTo(x, s * .88); g.quadraticCurveTo(x + s * .08 * (i % 2 ? 1 : -1), s * .55, x, top); stroke(.04, .46 - Math.abs(i) * .08); }
      break;
    default:   // passive: lotus petals
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.save(); g.translate(c, c); g.rotate(a); g.beginPath(); g.ellipse(0, -s * .27, s * .085, s * .17, 0, 0, 7); stroke(.028, .42); g.restore(); }
  }
  void r;
}
const ICON = Object.create(null);
function skillIcon(skOrId, px) {
  const sk = typeof skOrId === 'string' ? (XX.DB && XX.DB.skill(skOrId)) : skOrId;
  if (!sk) return '';
  px = px || 112;
  const key = sk.id + '@' + px; if (ICON[key]) return ICON[key];
  try {
    const cv = D.createElement('canvas'); cv.width = cv.height = px; const g = cv.getContext('2d'), s = px, c = s / 2;
    const rgb = hex2rgb(elm(sk.element).c), round = sk.slot === 'passive', pad = s * .045;
    const outline = inset => { if (round) { g.beginPath(); g.arc(c, c, c - pad - inset, 0, 7); } else rr(g, pad + inset, pad + inset, s - 2 * (pad + inset), s - 2 * (pad + inset), s * .2 - inset * .6); };
    const rnd = XX.rng ? XX.rng(hashStr(sk.id)) : Math.random;
    outline(0);
    const gr = g.createRadialGradient(s * .34, s * .28, s * .04, c, c, s * .74);
    gr.addColorStop(0, rgbs(mix(rgb, [255, 255, 255], .62))); gr.addColorStop(.42, rgbs(mix(rgb, [30, 60, 60], .12))); gr.addColorStop(1, rgbs(mix(rgb, [14, 18, 24], .68)));
    g.fillStyle = gr; g.fill();
    g.save(); outline(0); g.clip();
    for (let i = 0; i < 9; i++) {     // jade mottling
      const x = rnd() * s, y = rnd() * s, r = s * (.12 + rnd() * .22), lite = rnd() > .45;
      const m = g.createRadialGradient(x, y, 0, x, y, r);
      m.addColorStop(0, lite ? 'rgba(255,255,255,.2)' : 'rgba(10,20,26,.2)'); m.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = m; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    drawShapeGlyph(g, s, sk.shape, rnd);
    let lg = g.createLinearGradient(0, 0, 0, s); lg.addColorStop(0, 'rgba(255,255,255,.34)'); lg.addColorStop(.32, 'rgba(255,255,255,0)'); lg.addColorStop(.7, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,.38)');
    g.fillStyle = lg; g.fillRect(0, 0, s, s);
    g.restore();
    const ch = glyphChar(sk);
    g.font = '900 ' + Math.round(s * .5) + 'px ' + KAI; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = s * .085; g.strokeStyle = 'rgba(22,15,10,.82)'; g.strokeText(ch, c, s * .535);
    g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = s * .04; g.shadowOffsetY = s * .015;
    g.fillStyle = '#fff8e6'; g.fillText(ch, c, s * .535);
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
    outline(0); g.lineWidth = s * .05; g.strokeStyle = RAR[sk.rarityIdx] || RAR[0]; g.stroke();
    outline(s * .045); g.lineWidth = Math.max(1, s * .012); g.strokeStyle = 'rgba(255,246,214,.5)'; g.stroke();
    outline(-s * .012); g.lineWidth = Math.max(1, s * .014); g.strokeStyle = 'rgba(20,14,8,.7)'; g.stroke();
    return (ICON[key] = cv.toDataURL('image/png'));
  } catch (e) { XX.logErr('hud.icon', e); return ''; }
}

// ---------------------------------------------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------------------------------------------
const B_DARK = brush('#120e0a', 5, .58), B_DARK2 = brush('#120e0a', 11, .5), B_INK = brush('#1d1915', 9, .93), B_CIN = brush('#b23a2c', 4, .95), B_GOLD = brush('#a87f2e', 6, .92);
const CSS = `
body.xx-game{--ink:#26221e;--ink2:#5d5448;--ink3:#8c8170;--paper:#f3ebd9;--paper2:#e7dcc4;--gold:#b08532;--gold2:#ecd391;--cin:#b23a2c;--jade:#3f8d78;--lilac:#a58be0}
body.xx-game #tgCard,body.xx-game #toast,body.xx-game #vzoom{display:none!important}
body.xx-game #gl{cursor:default}
body.xx-game #gl:active{cursor:grabbing}
body.xx-game #xhBtns,body.xx-game #xxCraftBtn,body.xx-game #xxMpBtn,body.xx-game #xxFarmBtn,body.xx-game #xxSocialBtn{display:none!important}
body.xx-game.touch #vbGust,body.xx-game.touch #vbSlash,body.xx-game.touch #vbHorse,body.xx-game.touch #vbDown{display:none!important}
body.xx-game #gcCredit{z-index:45;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,.6)}
body.xx-game #tgRet i{border-color:#ecd391;border-width:2px}body.xx-game #tgRet .dot{background:#e8604a;box-shadow:0 0 6px #b23a2c}
body.xx-game #tgRet.hard i{border-width:3px;border-color:#ffe9b0}
body.xx-game .vbtn{background:rgba(22,17,12,.55);border:1.5px solid rgba(236,211,145,.72);color:#f6efe0;font-family:${KAI};font-weight:700;font-size:20px;-webkit-backdrop-filter:none;backdrop-filter:none;box-shadow:0 2px 10px rgba(0,0,0,.35),inset 0 0 0 3px rgba(0,0,0,.25)}
body.xx-game .vbtn.big{font-size:24px}body.xx-game .vbtn.sm{font-size:14px}
body.xx-game .vbtn.on{background:rgba(178,58,44,.8);border-color:#fff3cf}
body.xx-game #vbLock{right:152px;bottom:152px;width:46px;height:46px;font-size:15px}
body.xx-game #vjHint{border-color:rgba(236,211,145,.5);color:rgba(246,239,224,.75);font-family:${SERIF};letter-spacing:.3em}
body.xx-game #vjBase{border-color:rgba(236,211,145,.6);background:rgba(22,17,12,.35)}body.xx-game #vjKnob{background:radial-gradient(circle at 40% 35%,#fff8e6,#d9c48c)}
body.xx-game #xpPrompt{font-family:${SERIF};bottom:calc(132px + env(safe-area-inset-bottom));z-index:46}
body[data-xs=title] :is(#xh,#xhCv,#vpad,#tgRet,#xpPrompt,#xhTalkBtn,#xhQuickMenu){opacity:0!important;pointer-events:none!important}
body[data-xs=title] #vpad *{pointer-events:none!important}
body.xh-modal :is(#vpad,#tgRet,#xpPrompt,#xhTalkBtn,#xhQuickMenu){opacity:0!important;pointer-events:none!important}body.xh-modal #vpad *{pointer-events:none!important}
#xh,#xhTop,#xhMid,#xhM,#xhTitle,#xhTip,#xhDead,#xhOver{font-family:${SERIF};-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
#xh *,#xhTop *,#xhMid *,#xhM *,#xhTitle *,#xhTip *,#xhDead *,#xhOver *{box-sizing:border-box}
#xh button,#xhM button,#xhTitle button,#xhDead button,#xhOver button{font-family:inherit;touch-action:manipulation}
#xhCv{position:fixed;left:0;top:0;width:100%;height:100%;z-index:7;pointer-events:none;transition:opacity .5s}
#xh{position:fixed;inset:0;z-index:10;pointer-events:none;color:#f6efe0;transition:opacity .7s}
body[data-xs=dead] #xh{opacity:.25}
body.xh-modal #xh{opacity:0}

/* ---- shared widgets ---- */
.xh-bar{position:relative;height:15px;background:rgba(12,9,6,.66);border:1px solid rgba(236,211,145,.6);border-radius:2px;overflow:hidden;box-shadow:inset 0 1px 3px rgba(0,0,0,.7),0 1px 0 rgba(0,0,0,.35)}
.xh-bar i,.xh-bar u,.xh-bar s{position:absolute;inset:0;transform-origin:0 50%;will-change:transform;text-decoration:none}
.xh-bar u{background:#f5e3c0;opacity:.6;transition:transform .7s .28s ease-out}
.xh-bar i{background:linear-gradient(180deg,#f08a70,#c23a26 55%,#8c1f12);transition:transform .16s ease-out}
.xh-bar s{background:linear-gradient(180deg,rgba(214,240,255,.85),rgba(120,180,240,.5));transform:scaleX(0);transition:transform .2s}
.xh-bar b{position:absolute;left:7px;top:50%;transform:translateY(-50%);font:600 10px/1 ${SERIF};letter-spacing:.24em;color:rgba(255,248,230,.95);text-shadow:0 1px 2px #000,0 0 3px #000}
.xh-bar span{position:absolute;right:7px;top:50%;transform:translateY(-50%);font:600 11px/1 ${SERIF};font-variant-numeric:tabular-nums;color:#fff8e6;text-shadow:0 1px 2px #000,0 0 3px #000}
.xh-chip{display:inline-block;padding:0 7px;height:18px;font:700 11px/18px ${SERIF};letter-spacing:.06em;color:#fff3da;background:var(--cin);border-radius:2px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.22),0 1px 2px rgba(0,0,0,.4);white-space:nowrap}
.xh-kbd{display:inline-block;min-width:22px;padding:0 6px;height:22px;font:700 12px/20px ${SERIF};text-align:center;color:#26221e;background:linear-gradient(#fbf6e9,#e2d6ba);border:1px solid rgba(90,70,40,.6);border-bottom-width:2px;border-radius:3px;margin:0 2px;letter-spacing:0;white-space:nowrap}
.xh-paper{background:${PAPER},linear-gradient(170deg,#f6efde,#e9dfc8 70%,#e2d5b8);color:var(--ink);border:1px solid rgba(110,84,40,.5);border-radius:3px;box-shadow:0 18px 60px rgba(14,9,4,.55),inset 0 0 0 1px rgba(255,255,255,.55),inset 0 0 70px rgba(150,118,64,.2)}
.xh-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:6px 20px;font:600 15px/1.2 ${SERIF};letter-spacing:.22em;text-indent:.22em;color:var(--ink);background:rgba(255,255,255,.28);border:1px solid rgba(60,45,25,.55);border-radius:2px;cursor:pointer;transition:background .18s,color .18s,transform .1s,opacity .2s;box-shadow:inset 0 0 0 1px rgba(255,255,255,.5)}
.xh-btn:hover{background:rgba(38,34,30,.9);color:var(--paper)}.xh-btn:active{transform:scale(.97)}
.xh-btn.pri{background:linear-gradient(180deg,#c24634,#a02f22);color:#fff3da;border-color:#7a2217;box-shadow:inset 0 0 0 1px rgba(255,220,180,.3),0 2px 6px rgba(120,30,20,.35)}
.xh-btn.pri:hover{background:linear-gradient(180deg,#d4543f,#b23a2c)}
.xh-btn.gold{background:linear-gradient(180deg,#d9b560,#a87f2e);color:#2a1d08;border-color:#7d5c1c}
.xh-btn[disabled]{opacity:.42;cursor:default;pointer-events:none}
.xh-btn.wide{display:flex;width:100%}
.xh-seg{display:inline-flex;border:1px solid rgba(60,45,25,.55);border-radius:2px;overflow:hidden;background:rgba(255,255,255,.25)}
.xh-seg button{min-width:38px;height:30px;padding:0 10px;font:600 14px/1 ${SERIF};color:var(--ink2);background:none;border:0;border-left:1px solid rgba(60,45,25,.3);cursor:pointer;transition:background .15s,color .15s}
.xh-row[data-r=tod]>span,.xh-row[data-r=q]>span{white-space:nowrap;flex:none}.xh-row[data-r=q] .xh-seg button,.xh-row[data-r=rs] .xh-seg button{min-width:0;padding:0 7px;letter-spacing:0}.xh-row[data-r=rs]>span{white-space:nowrap;flex:none}.xh-row[data-r=rs] .xh-seg button{font-size:12px}
.xh-qinfo{font:500 12px/1.3 ${SERIF};letter-spacing:.08em;color:rgba(60,50,40,.62);text-align:right;padding:0 2px 2px;min-height:15px}
#xhFps{position:fixed;left:50%;transform:translateX(-50%);top:3px;z-index:40;pointer-events:none;font:600 12px/1 ui-monospace,monospace;color:rgba(255,250,235,.86);text-shadow:0 1px 2px rgba(0,0,0,.6);display:none}#xhFps.on{display:block}
.xh-row[data-r=tod]>span{white-space:nowrap;flex:none}.xh-row[data-r=tod] .xh-seg button{min-width:0;padding:0 6px;font-size:13px;white-space:nowrap;letter-spacing:0}
.xh-seg button:first-child{border-left:0}.xh-seg button:hover{background:rgba(38,34,30,.12)}
.xh-seg button.on{background:var(--cin);color:#fff3da}
.xh-x{position:absolute;right:12px;top:12px;width:34px;height:34px;font:400 20px/1 ${SERIF};color:var(--ink2);background:none;border:1px solid transparent;border-radius:50%;cursor:pointer;transition:all .15s;z-index:3}
.xh-x:hover{color:var(--cin);border-color:var(--cin);transform:rotate(90deg)}
.xh-seal{display:inline-flex;align-items:center;justify-content:center;width:1.5em;height:1.5em;font-family:${KAI};font-weight:900;color:#fff1d8;background:var(--cin);border-radius:.16em;box-shadow:inset 0 0 0 .07em rgba(255,235,200,.55),inset 0 0 .3em rgba(90,10,0,.6);letter-spacing:0;text-indent:0;flex:none}

/* ---- player frame ---- */
#xhTL{position:absolute;left:max(12px,env(safe-area-inset-left));top:max(10px,env(safe-area-inset-top));transform-origin:0 0;z-index:45}
#xhPF{position:relative;display:flex;gap:10px;padding:10px 26px 13px 12px;background:${B_DARK} center/100% 100% no-repeat;pointer-events:auto;cursor:pointer;transition:filter .15s}
#xhPF:hover{filter:brightness(1.1)}
#xhMenuBadge{position:absolute;right:12px;bottom:3px;padding:1px 7px;border-radius:10px;background:rgba(201,163,82,.26);border:1px solid rgba(236,211,145,.65);color:#fff2cc;font:600 10px/1.3 ${SERIF};letter-spacing:.12em;pointer-events:none}
#xhMenuBadge.dot::after{content:'';position:absolute;right:-3px;top:-3px;width:8px;height:8px;border-radius:50%;background:#e8604a;box-shadow:0 0 6px #ff9a80}
#xhQuickMenu{display:none;pointer-events:auto;margin-top:6px;width:274px;padding:10px;border-radius:10px;background:rgba(18,14,10,.94);border:1px solid rgba(201,163,82,.65);box-shadow:0 14px 36px rgba(0,0,0,.62);backdrop-filter:blur(6px)}
#xhQuickMenu.on{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
#xhQuickMenu button{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:8px 4px;border-radius:7px;background:rgba(255,244,218,.07);border:1px solid rgba(201,163,82,.35);color:#f6efe0;font:600 12px/1.2 ${SERIF};cursor:pointer;transition:background .15s,border-color .15s}
#xhQuickMenu button:hover{background:rgba(178,58,44,.75);border-color:#ecd391}
#xhQuickMenu button b{font:700 17px/1 ${KAI};color:var(--gold2)}
#xhQuickMenu button span{font-size:10.5px;letter-spacing:.06em;opacity:.92;white-space:nowrap}
#xhQuickMenu button i{font-style:normal;font-size:9px;color:#c9b898;opacity:.85}
#xhQuickMenu button.dot::after{content:'';position:absolute;right:5px;top:5px;width:7px;height:7px;border-radius:50%;background:#e8604a;box-shadow:0 0 5px #ff9a80}
#xhTalkBtn{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:calc(256px + env(safe-area-inset-bottom));z-index:46;display:none;align-items:center;gap:6px;padding:10px 16px;border-radius:999px;background:linear-gradient(180deg,rgba(250,244,232,.96),rgba(232,218,188,.94));border:2px solid #c9a352;color:#2b231b;font:700 15px/1 ${SERIF};box-shadow:0 4px 16px rgba(0,0,0,.45);cursor:pointer;touch-action:manipulation;pointer-events:auto}
#xhTalkBtn.on{display:inline-flex}
#xhTalkBtn .tk-f{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:var(--cin);color:#fff3da;font:700 13px/1 ${KAI}}
#xhPF .rl{flex:none;width:34px;min-height:86px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font:700 17px/1.08 ${KAI};color:var(--gold2);background:linear-gradient(180deg,#30231a,#17110c);border:1px solid #c9a352;border-radius:3px;box-shadow:inset 0 0 0 2px rgba(0,0,0,.55),0 0 14px rgba(236,211,145,.22);text-shadow:0 0 8px rgba(236,200,120,.55)}
#xhPF .m{display:flex;flex-direction:column;gap:5px;width:238px;justify-content:center}
#xhPF .t{display:flex;align-items:center;gap:8px;font:600 14px/1.1 ${SERIF};letter-spacing:.16em;text-shadow:0 1px 3px #000,0 0 6px rgba(0,0,0,.8)}
#xhPF .t .sub{color:#fff6e2}
#xhPF .mp{height:11px;width:86%}
#xhPF .mp i{background:linear-gradient(180deg,#8fe0cd,#2f9186 55%,#1c635d)}
#xhPF.ling .mp i{background:linear-gradient(180deg,#d6c0ff,#8565d8 55%,#5a41a8)}
#xhPF .mp b{font-size:9px}#xhPF .mp span{font-size:10px}
#xhPF .sp{height:11px;width:78%;margin-top:-2px}#xhPF .sp i{background:linear-gradient(180deg,#d6c0ff,#8565d8 55%,#5a41a8)}#xhPF .sp b,#xhPF .sp span{font-size:8.5px;line-height:1;margin-top:.5px}
#xhPF .t2{margin-top:-3px;font:600 10px/1.2 ${SERIF};letter-spacing:.12em;color:#d9c9f2;text-shadow:0 1px 2px #000,0 0 4px rgba(0,0,0,.8)}
#xhPF .xp{display:flex;align-items:center;gap:8px}
#xhPF .xp .xh-bar{flex:1;height:4px;border-color:rgba(236,211,145,.35);border-radius:1px}
#xhPF .xp i{background:linear-gradient(90deg,#b08532,#f4dc9a);box-shadow:0 0 6px #f4dc9a;transition:transform .4s ease-out}
#xhPF .xp em{font:600 10px/1 ${SERIF};font-style:normal;color:var(--gold2);letter-spacing:.08em;text-shadow:0 1px 2px #000;min-width:54px;text-align:right}
#xhPF.low .hp i{animation:xhLow .8s infinite alternate}
@keyframes xhLow{to{filter:brightness(1.7)}}
#xhBuffs{display:flex;flex-wrap:wrap;gap:7px;padding:3px 0 0 14px;max-width:300px;min-height:34px}
.xh-bf{position:relative;width:30px;height:30px;border-radius:50%;background:radial-gradient(circle at 40% 30%,#4a3a2a,#15100b);border:2px solid var(--gold2);color:#fff3da;font:700 15px/26px ${KAI};text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.5);display:none}
.xh-bf.on{display:block}
.xh-bf.buf{border-color:#ecd391}.xh-bf.dot{border-color:#e8604a;color:#ffc9bd}.xh-bf.deb{border-color:#a58be0;color:#e3d6ff}.xh-bf.cc{border-color:#7cc4ff;color:#d6efff}
.xh-bf em{position:absolute;left:50%;bottom:-11px;transform:translateX(-50%);font:600 10px/1 ${SERIF};font-style:normal;color:#fff6e2;text-shadow:0 1px 2px #000,0 0 3px #000}
.xh-bf sup{position:absolute;right:-5px;top:-5px;min-width:14px;height:14px;padding:0 2px;border-radius:7px;background:var(--cin);font:700 9px/14px ${SERIF};color:#fff}
.xh-bf sup:empty{display:none}

/* ---- top right: minimap, zone, stones, buttons ---- */
#xhTR{position:absolute;right:max(12px,env(safe-area-inset-right));top:max(10px,env(safe-area-inset-top));display:flex;flex-direction:column;align-items:center;gap:5px;transform-origin:100% 0}
#xhMapW{position:relative;width:132px;height:132px;pointer-events:auto;cursor:pointer}
#xhMap{width:100%;height:100%;border-radius:50%;background:#e9dfc8;box-shadow:0 0 0 2px #c9a352,0 0 0 5px rgba(20,14,8,.62),0 6px 20px rgba(0,0,0,.45);display:block}
#xhMapW::after{content:'北';position:absolute;left:50%;top:-7px;transform:translateX(-50%);width:18px;height:18px;border-radius:2px;background:var(--cin);color:#fff3da;font:700 11px/18px ${KAI};text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.5)}
#xhZone{font:600 13px/1.2 ${SERIF};letter-spacing:.32em;text-indent:.32em;color:#fff6e2;text-shadow:0 1px 3px #000,0 0 8px rgba(0,0,0,.85);margin-top:3px;white-space:nowrap}
#xhStone{display:flex;align-items:center;gap:7px;padding:2px 14px 3px 10px;font:600 13px/1.2 ${SERIF};font-variant-numeric:tabular-nums;color:#fff6e2;background:${B_DARK2} center/100% 100% no-repeat;text-shadow:0 1px 2px #000}
#xhStone::before{content:'';width:9px;height:9px;transform:rotate(45deg);background:linear-gradient(135deg,#f3e6ff,#a58be0 55%,#5b3fb0);box-shadow:0 0 7px #c9b2ff}
#xhStone.pop span{animation:xhPop .4s}
@keyframes xhPop{30%{transform:scale(1.35);color:#ffe9a0}}
#xhStone span{display:inline-block}
#xhBtns{display:flex;gap:6px;pointer-events:auto;margin-top:2px}
#xhBtns button{position:relative;width:30px;height:30px;padding:0;font:700 15px/28px ${KAI};color:var(--gold2);background:rgba(22,17,12,.6);border:1px solid rgba(201,163,82,.8);border-radius:3px;cursor:pointer;transition:background .15s,transform .1s}
#xhBtns button:hover{background:var(--cin);color:#fff3da}#xhBtns button:active{transform:scale(.92)}
#xhBtns button i{position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:2px;font:600 9px/1 ${SERIF};font-style:normal;color:rgba(255,246,226,.8);text-shadow:0 1px 2px #000}
#xhBtns button.dot::after{content:'';position:absolute;right:-3px;top:-3px;width:8px;height:8px;border-radius:50%;background:#e8604a;box-shadow:0 0 6px #ff9a80;animation:xhBlink 1s infinite alternate}
@keyframes xhBlink{to{opacity:.35}}

/* ---- target card / boss bar ---- */
#xhTg{position:absolute;left:50%;top:max(12px,env(safe-area-inset-top));width:300px;margin-left:-150px;padding:9px 26px 11px;background:${B_DARK} center/100% 100% no-repeat;opacity:0;transform:translateY(-8px);transition:opacity .2s,transform .2s}
#xhTg.on{opacity:1;transform:none}
#xhTg.low{top:96px}
#xhTg .t{display:flex;align-items:center;gap:7px;margin-bottom:5px;font:700 15px/1.1 ${SERIF};letter-spacing:.14em;text-shadow:0 1px 3px #000}
#xhTg .t .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#xhTg .t .el{width:18px;height:18px;border-radius:50%;font:700 11px/18px ${KAI};text-align:center;color:#1a1410;flex:none;letter-spacing:0}
#xhTg .t .lk{margin-left:auto;font:600 11px/1 ${SERIF};color:var(--gold2);letter-spacing:.1em;white-space:nowrap}
#xhTg .xh-chip.eli{background:linear-gradient(180deg,#d9b560,#a87f2e);color:#2a1d08}
#xhTg .xh-bar{height:12px}
#xhTg .st,#xhBoss .st{display:flex;gap:6px;margin-top:6px;min-height:0;justify-content:center}
.xh-st{position:relative;width:22px;height:22px;border-radius:50%;background:#1b1510;border:1.5px solid #a58be0;font:700 11px/19px ${KAI};text-align:center;color:#fff3da;display:none}
.xh-st.on{display:block}.xh-st.dot{border-color:#e8604a}.xh-st.cc{border-color:#7cc4ff}.xh-st.buf{border-color:#ecd391}
.xh-st sup{position:absolute;right:-5px;top:-5px;min-width:12px;height:12px;border-radius:6px;background:var(--cin);font:700 8px/12px ${SERIF};color:#fff}
.xh-st sup:empty{display:none}
#xhBoss{position:absolute;left:50%;top:max(8px,env(safe-area-inset-top));width:min(640px,calc(100vw - 330px));transform:translate(-50%,-14px);opacity:0;transition:opacity .5s,transform .5s;text-align:center}
#xhBoss.on{opacity:1;transform:translate(-50%,0)}
#xhBoss .ti{font:600 12px/1 ${SERIF};letter-spacing:.6em;text-indent:.6em;color:var(--gold2);text-shadow:0 1px 3px #000}
#xhBoss .nm{font:900 24px/1.25 ${KAI};letter-spacing:.42em;text-indent:.42em;color:#fff6e2;text-shadow:0 0 12px rgba(178,58,44,.9),0 2px 4px #000}
#xhBoss .nm small{font:600 12px ${SERIF};letter-spacing:.1em;color:var(--gold2);margin-left:6px}
#xhBoss .bw{position:relative;margin-top:4px;padding:0 16px}
#xhBoss .bw::before,#xhBoss .bw::after{content:'';position:absolute;top:50%;width:11px;height:11px;margin-top:-6px;transform:rotate(45deg);background:linear-gradient(135deg,#f4dc9a,#a87f2e);box-shadow:0 0 0 2px rgba(20,14,8,.7)}
#xhBoss .bw::before{left:3px}#xhBoss .bw::after{right:3px}
#xhBoss .xh-bar{height:15px;border-color:#c9a352}
#xhBoss .xh-bar i{background:linear-gradient(180deg,#ff9a6a,#c23a26 50%,#7a1a10)}
#xhBoss .xh-bar em{position:absolute;top:0;bottom:0;width:2px;background:rgba(255,236,190,.85);box-shadow:0 0 0 1px rgba(0,0,0,.5)}
#xhBoss .ph{display:inline-flex;gap:5px;margin-left:10px;vertical-align:middle}
#xhBoss .ph i{width:8px;height:8px;transform:rotate(45deg);background:rgba(255,246,226,.25);border:1px solid var(--gold2)}
#xhBoss .ph i.on{background:var(--cin);box-shadow:0 0 6px #ff8a70}

/* ---- skill bar (bottom-right) ---- */
#xhSB{position:absolute;left:auto;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));transform:none;display:flex;align-items:center;gap:11px;padding:12px 24px 18px;max-width:calc(100vw - 28px);background:${B_DARK} center/100% 100% no-repeat;z-index:22}
#xhSB .sep{width:1px;height:40px;background:linear-gradient(transparent,rgba(236,211,145,.7),transparent)}
.xh-sl{position:relative;width:62px;height:62px;pointer-events:auto;cursor:pointer;flex:none;touch-action:none}
.xh-sl .ic{position:absolute;inset:0;background:rgba(20,16,12,.55) center/cover no-repeat;border-radius:22%;box-shadow:0 3px 10px rgba(0,0,0,.55);transition:transform .12s,filter .25s}
.xh-sl.pas .ic,.xh-sl.pas .cd{border-radius:50%}
.xh-sl.emp .ic{box-shadow:inset 0 0 0 1px rgba(236,211,145,.5);background-image:none!important}
.xh-sl .cd{position:absolute;inset:2px;border-radius:20%;background:conic-gradient(transparent calc(100% - var(--p,0%)),rgba(10,8,6,.76) 0);opacity:0;transition:opacity .15s}
.xh-sl.cdon .cd{opacity:1}
.xh-sl .tx{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;font:700 21px/1 ${SERIF};font-variant-numeric:tabular-nums;color:#fff;text-shadow:0 0 4px #000,0 1px 3px #000,0 0 8px #000}
.xh-sl .co{position:absolute;right:4px;top:3px;font:700 10px/1 ${SERIF};color:#d2f3ea;text-shadow:0 0 3px #000,0 1px 2px #000}
#xhSB.ling .xh-sl .co{color:#e6d9ff}
.xh-sl.poor .co{color:#ff9482}.xh-sl.poor .ic{filter:grayscale(.8) brightness(.62)}
.xh-sl .ky{position:absolute;left:50%;bottom:-10px;transform:translateX(-50%);min-width:21px;height:17px;padding:0 5px;font:700 11px/16px ${SERIF};text-align:center;color:#26221e;background:linear-gradient(#fbf6e9,#e2d6ba);border:1px solid #a8843a;border-radius:2px;box-shadow:0 1px 3px rgba(0,0,0,.5);white-space:nowrap}
.xh-sl .ky:empty{display:none}
.xh-sl .rg{position:absolute;inset:-5px;border-radius:26%;border:2px solid #f4dc9a;box-shadow:0 0 12px #f4dc9a,inset 0 0 8px rgba(244,220,154,.6);opacity:0;transition:opacity .25s}
.xh-sl.pas .rg{border-radius:50%}
.xh-sl.act .rg{opacity:1;animation:xhBlink 1.1s infinite alternate}
.xh-sl.cast .ic{filter:brightness(1.5)}
.xh-sl.hit .ic{animation:xhPress .24s}
@keyframes xhPress{35%{transform:scale(.86);filter:brightness(1.6)}}
.xh-sl.rdy .ic{animation:xhRdy .5s}
@keyframes xhRdy{0%{filter:brightness(2.2)}60%{transform:scale(1.08)}}
.xh-sl.deny .ic{animation:xhDeny .3s}
@keyframes xhDeny{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}
.xh-sl.pas,.xh-sl.dg,.xh-sl.pl{width:46px;height:46px}
.xh-sl.pl .ic{border-radius:50%;background:radial-gradient(circle at 40% 30%,#3d5a48,#101a14);box-shadow:inset 0 0 0 2px #8fd6a4,0 3px 10px rgba(0,0,0,.55);font:900 22px/46px ${KAI};text-align:center;color:#e2ffe9;text-shadow:0 0 8px #6fd092}
.xh-sl.pl .cd{border-radius:50%}.xh-sl.pl .co{right:-6px;top:-5px;padding:1px 4px;border-radius:7px;background:rgba(20,14,26,.85);color:#e3d6ff;box-shadow:0 0 0 1px #a58be0}
.xh-sl.dg .ic{border-radius:50%;background:radial-gradient(circle at 40% 30%,#4a3d58,#17121c);box-shadow:inset 0 0 0 2px #a58be0,0 3px 10px rgba(0,0,0,.55);font:900 22px/46px ${KAI};text-align:center;color:#eadfff;text-shadow:0 0 8px #a58be0}
.xh-sl.dg .cd{border-radius:50%}
body.touch .xh-sl .ky,body.touch #xhBtns button i{display:none}

/* ---- prompt, hints ---- */
#xhPrompt{position:absolute;left:50%;bottom:calc(126px + env(safe-area-inset-bottom));transform:translate(-50%,8px);padding:6px 20px 7px;font:600 15px/1.3 ${SERIF};letter-spacing:.16em;color:#fff6e2;background:${B_DARK} center/100% 100% no-repeat;opacity:0;transition:opacity .2s,transform .2s;white-space:nowrap;text-shadow:0 1px 2px #000}
#xhPrompt.on{opacity:1;transform:translate(-50%,0)}
#xhHint{position:absolute;left:max(14px,env(safe-area-inset-left));top:44%;max-width:300px;padding:10px 14px 10px 12px;display:flex;gap:10px;align-items:flex-start;font:500 13.5px/1.75 ${SERIF};letter-spacing:.06em;opacity:0;transform:translateX(-16px);transition:opacity .35s,transform .35s;pointer-events:none;border-left:3px solid var(--cin)}
#xhHint.on{opacity:1;transform:none}#xhHint.on .sk{pointer-events:auto}
#xhHint .xh-seal{font-size:15px;margin-top:3px}
#xhHint .bd b{display:block;font:700 14px/1.4 ${KAI};letter-spacing:.2em;color:var(--cin)}
#xhHint .sk{display:inline-block;margin-top:4px;padding:0;font:500 11px/1.4 ${SERIF};color:var(--ink3);background:none;border:0;border-bottom:1px solid currentColor;cursor:pointer;letter-spacing:.1em}
#xhHint .sk:hover{color:var(--cin)}

/* ---- toasts / banners (above panels) ---- */
#xhTop,#xhMid{position:fixed;inset:0;z-index:34;pointer-events:none;color:#f6efe0;overflow:hidden}
#xhMid{z-index:12;transition:opacity .3s}body.xh-modal #xhMid,body[data-xs=title] #xhMid{opacity:0}
#xhToasts{position:absolute;left:50%;bottom:calc(172px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;flex-direction:column-reverse;align-items:center;gap:6px;width:max-content;max-width:92vw}
.xh-toast{padding:6px 20px 7px 16px;font:600 14px/1.4 ${SERIF};letter-spacing:.1em;border-left:3px solid var(--cin);border-radius:1px;box-shadow:0 4px 16px rgba(14,9,4,.4),inset 0 0 0 1px rgba(255,255,255,.5);animation:xhTin .3s ease-out both;max-width:92vw;text-align:center}
.xh-toast.out{animation:xhTout .4s ease-in both}
@keyframes xhTin{from{opacity:0;transform:translateY(10px) scale(.96)}}
@keyframes xhTout{to{opacity:0;transform:translateY(-8px)}}
body.xh-modal #xhToasts{bottom:auto;top:max(10px,env(safe-area-inset-top));flex-direction:column}
#xhBanner{position:absolute;left:50%;top:23%;transform:translateX(-50%);min-width:min(520px,90vw);padding:16px 70px 20px;text-align:center;opacity:0;visibility:hidden}
#xhBanner.on{opacity:1;visibility:visible}
#xhBanner .bg{position:absolute;inset:0;background:${B_INK} center/100% 100% no-repeat;clip-path:inset(0 100% 0 0)}
#xhBanner.on .bg{animation:xhWipe .55s cubic-bezier(.3,.7,.2,1) both}
#xhBanner.gold .bg{background-image:${B_GOLD}}#xhBanner.cin .bg{background-image:${B_CIN}}
@keyframes xhWipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
#xhBanner .tt{position:relative;font:900 40px/1.25 ${KAI};letter-spacing:.5em;text-indent:.5em;color:#fff6e2;text-shadow:0 2px 6px rgba(0,0,0,.6);white-space:nowrap}
#xhBanner .ss{position:relative;margin-top:2px;font:600 14px/1.4 ${SERIF};letter-spacing:.42em;text-indent:.42em;color:var(--gold2);white-space:nowrap}
#xhBanner.gold .ss{color:#3a2a0c}#xhBanner.gold .tt{color:#fffbe8;text-shadow:0 0 14px rgba(255,236,170,.9),0 2px 4px rgba(60,40,0,.6)}
#xhBanner.on .tt,#xhBanner.on .ss{animation:xhBtx .6s .25s both}
@keyframes xhBtx{from{opacity:0;transform:translateX(-18px);letter-spacing:.2em}}
#xhBanner.out{transition:opacity .6s;opacity:0}
#xhRealm{position:absolute;inset:0;opacity:0;visibility:hidden;transition:opacity .7s,visibility 0s .7s;display:flex;align-items:center;justify-content:center}
#xhRealm.on{opacity:1;visibility:visible;transition:opacity .35s}
#xhRealm .veil{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 46%,rgba(60,36,10,.25),rgba(12,8,4,.82) 75%)}
#xhRealm .rays{position:absolute;left:50%;top:46%;width:150vmax;height:150vmax;margin:-75vmax 0 0 -75vmax;background:repeating-conic-gradient(from 0deg,rgba(255,226,150,.22) 0 4deg,transparent 4deg 13deg,rgba(255,240,200,.12) 13deg 15deg,transparent 15deg 24deg);-webkit-mask:radial-gradient(circle,#000 0,rgba(0,0,0,.6) 16%,transparent 42%);mask:radial-gradient(circle,#000 0,rgba(0,0,0,.6) 16%,transparent 42%);animation:xhSpin 40s linear infinite}
@keyframes xhSpin{to{transform:rotate(360deg)}}
#xhRealm .halo{position:absolute;left:50%;top:46%;width:70vmin;height:70vmin;margin:-35vmin 0 0 -35vmin;border-radius:50%;background:radial-gradient(circle,rgba(255,240,200,.75),rgba(240,190,90,.28) 40%,transparent 68%)}
#xhRealm.on .halo{animation:xhHalo 1.1s ease-out both}
@keyframes xhHalo{from{transform:scale(.2);opacity:0}}
#xhRealm .core{position:relative;display:flex;flex-direction:column;align-items:center;margin-top:-6vh}
#xhRealm .pre{font:900 30px/1 ${KAI};letter-spacing:1em;text-indent:1em;color:#3a2606;text-shadow:0 0 12px #fff3c8}
#xhRealm .big{margin:10px 0 6px;font:900 clamp(62px,15vmin,132px)/1.1 ${KAI};letter-spacing:.24em;text-indent:.24em;color:#fffdf2;text-shadow:0 0 18px #ffe9a8,0 0 46px #f0b848,0 0 90px #e08a20,0 3px 2px #7a4a06;white-space:nowrap}
#xhRealm.on .big{animation:xhBig 1s cubic-bezier(.2,.9,.2,1) both}
@keyframes xhBig{from{opacity:0;transform:scale(1.7);letter-spacing:.8em}}
#xhRealm .ln{width:min(520px,80vw);height:16px;background:${B_GOLD} center/100% 100% no-repeat}
#xhRealm.on .ln{animation:xhWipe .7s .4s both}
#xhRealm .sb{margin-top:10px;font:600 17px/1.5 ${SERIF};letter-spacing:.5em;text-indent:.5em;color:#fff3cf;text-shadow:0 1px 4px #000,0 0 10px rgba(0,0,0,.7);text-align:center;max-width:92vw}
#xhRealm.on .sb{animation:xhBtx .7s .8s both}
#xhRealm .stamp{position:absolute;right:-64px;top:28px;font-size:34px;transform:rotate(-8deg)}
#xhRealm.on .stamp{animation:xhStamp .45s 1.1s cubic-bezier(.3,1.6,.5,1) both}
@keyframes xhStamp{from{opacity:0;transform:rotate(-8deg) scale(3)}}

/* ---- death ---- */
#xhDead{position:fixed;inset:0;z-index:28;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:radial-gradient(ellipse at 50% 45%,rgba(30,22,20,.42),rgba(8,5,5,.92) 80%);color:#f3ebd9;opacity:0;visibility:hidden;transition:opacity 1.4s,visibility 0s 1.4s}
#xhDead.on{opacity:1;visibility:visible;transition:opacity 1.4s .5s}
#xhDead .big{font:900 clamp(64px,16vmin,128px)/1.1 ${KAI};letter-spacing:.5em;text-indent:.5em;color:#efe6d4;text-shadow:0 0 30px rgba(178,58,44,.75),0 4px 8px #000}
#xhDead .ln{width:min(420px,70vw);height:14px;background:${B_CIN} center/100% 100% no-repeat;margin-top:-10px}
#xhDead .sb{font:500 15px/1.8 ${SERIF};letter-spacing:.36em;text-indent:.36em;color:#cfc4b0;text-align:center;padding:0 16px}
#xhDead .xh-btn{margin-top:12px;font-size:17px;padding:10px 34px;color:#fff3da;background:rgba(178,58,44,.85);border-color:#e0a090}
#xhDead .xh-btn:hover{background:#c8483a}

/* ---- title ---- */
#xhTitle{position:fixed;inset:0;z-index:18;color:var(--ink);opacity:0;visibility:hidden;transition:opacity 1.1s,visibility 0s 1.1s}
#xhTitle.on{opacity:1;visibility:visible;transition:opacity 1.1s}
#xhTitle .veil{position:absolute;inset:0;background:linear-gradient(90deg,rgba(244,237,221,.93) 0,rgba(244,237,221,.74) 20%,rgba(244,237,221,.2) 40%,rgba(244,237,221,0) 54%),linear-gradient(0deg,rgba(20,14,10,.32),transparent 22%),linear-gradient(180deg,rgba(244,237,221,.35),transparent 16%)}
#xhTitle .name{position:absolute;left:8.5vw;top:7.5vh;display:flex;flex-direction:column;align-items:center;font:900 clamp(56px,14.5vh,136px)/1.1 ${KAI};color:#211d19;text-shadow:0 0 26px rgba(255,255,255,.9),0 0 3px rgba(255,255,255,.8)}
#xhTitle .name::after{content:'';position:absolute;left:-22%;right:-30%;bottom:-.3em;height:.2em;background:${B_INK} center/100% 100% no-repeat;opacity:.85}
#xhTitle .sub{position:absolute;left:calc(8.5vw + clamp(56px,14.5vh,136px) * 1.34);top:11.5vh;display:flex;flex-direction:column;align-items:center;gap:.5em;font:600 clamp(14px,2.5vh,20px)/1.1 ${SERIF};color:var(--ink2)}
#xhTitle .sub .sp{height:.9em}
#xhTitle .sub .xh-seal{margin-top:10px;font-size:clamp(20px,3.6vh,30px)}
#xhTitle .menu{position:absolute;left:calc(8.5vw + clamp(56px,14.5vh,136px) * 1.34 + 64px);bottom:13vh;display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.xh-mi{position:relative;display:block;padding:9px 34px 9px 34px;font:700 21px/1.25 ${SERIF};letter-spacing:.38em;color:var(--ink);background:none;border:0;cursor:pointer;text-align:left;transition:color .2s,transform .2s;white-space:nowrap}
.xh-mi::before{content:'';position:absolute;inset:2px -6px 2px 0;background:${B_INK} center/100% 100% no-repeat;transform:scaleX(0);transform-origin:0 50%;transition:transform .28s cubic-bezier(.3,.8,.2,1);z-index:-1}
.xh-mi::after{content:'';position:absolute;left:12px;top:50%;width:7px;height:7px;margin-top:-4px;transform:rotate(45deg);background:var(--cin);transition:transform .25s}
.xh-mi:hover,.xh-mi:focus-visible{color:var(--paper);transform:translateX(6px);outline:0}
.xh-mi:hover::before,.xh-mi:focus-visible::before{transform:scaleX(1)}
.xh-mi:hover::after{transform:rotate(225deg) scale(1.2);background:#ecd391}
.xh-mi.first{font-size:25px}
#xhTitle .q{display:flex;align-items:center;gap:12px;padding:10px 0 0 34px;font:600 15px/1 ${SERIF};letter-spacing:.3em;color:var(--ink2)}
#xhTitle .ft{position:absolute;right:max(16px,env(safe-area-inset-right));bottom:max(30px,env(safe-area-inset-bottom));font:500 12px/1.6 ${SERIF};letter-spacing:.24em;color:rgba(255,248,232,.92);text-shadow:0 1px 3px #000;text-align:right}
.xh-modebox{margin:0 0 8px 34px;padding:8px 10px;border-radius:8px;background:rgba(244,237,221,.84);border:1px solid rgba(110,84,40,.42);display:flex;flex-direction:column;gap:6px;max-width:296px;box-shadow:0 4px 14px rgba(0,0,0,.14)}
.xh-modes{display:flex;gap:6px}
.xh-mbtn{flex:1;padding:5px 10px;border-radius:6px;border:1px solid rgba(90,70,40,.35);background:rgba(255,250,238,.75);color:var(--ink2);font:600 13px/1.2 ${SERIF};letter-spacing:.12em;cursor:pointer;white-space:nowrap}
.xh-mbtn.act{background:#2d3d35;border-color:#2d3d35;color:#f6efe0}
#xhMmoCfg{display:none;flex-direction:column;gap:5px}
#xhMmoCfg.on{display:flex}
.xh-mmorow{display:flex;gap:5px}
#xhMmoName,#xhMmoRoom{padding:5px 7px;border-radius:5px;border:1px solid rgba(90,70,40,.38);background:#fffaf0;color:#231e19;font:500 12.5px/1.2 ${SERIF};-webkit-user-select:text;user-select:text}
#xhMmoName{flex:1;min-width:0}
#xhMmoRoom{max-width:96px}
#xhMmoCopyRow{display:none;align-items:center;gap:5px;font:500 11.5px/1.2 ${SERIF};color:var(--ink2);cursor:pointer}
#xhMmoCopyRow.on{display:flex}
#xhTitle.on .name{animation:xhTname 1.6s .2s cubic-bezier(.2,.8,.2,1) both}
#xhTitle.on .sub{animation:xhTfade 1.2s 1s both}#xhTitle.on .menu{animation:xhTfade 1.2s 1.3s both}
@keyframes xhTname{from{opacity:0;transform:translateY(-22px);filter:blur(6px)}}
@keyframes xhTfade{from{opacity:0;transform:translateY(12px)}}

/* ---- modal layer + panels ---- */
#xhM{position:fixed;inset:0;z-index:32;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(20,14,10,.42),rgba(10,7,5,.72));opacity:0;visibility:hidden;transition:opacity .25s,visibility 0s .25s}
#xhM.on{opacity:1;visibility:visible;transition:opacity .25s}
#xhOver{position:fixed;inset:0;z-index:38;display:flex;align-items:center;justify-content:center;background:rgba(10,7,5,.55);opacity:0;visibility:hidden;transition:opacity .2s,visibility 0s .2s}
#xhOver.on{opacity:1;visibility:visible;transition:opacity .2s}
.xh-panel{position:relative;display:none;flex-direction:column;max-width:96vw;max-height:92vh;max-height:92dvh}
.xh-panel.on{display:flex;animation:xhPin .28s cubic-bezier(.2,.8,.2,1) both}
@keyframes xhPin{from{opacity:0;transform:translateY(14px) scale(.985)}}
.xh-panel::before,.xh-panel::after{content:'';position:absolute;left:-11px;right:-11px;height:13px;border-radius:7px;background:radial-gradient(circle at 7px 50%,#ecd391 0 3.5px,transparent 4.5px),radial-gradient(circle at calc(100% - 7px) 50%,#ecd391 0 3.5px,transparent 4.5px),linear-gradient(180deg,#5a4130,#2a1c12 55%,#3d2a1b);box-shadow:0 3px 8px rgba(0,0,0,.5);z-index:2}
.xh-panel::before{top:-7px}.xh-panel::after{bottom:-7px}
.xh-ph{display:flex;align-items:center;gap:14px;padding:20px 60px 10px 24px;flex:none}
.xh-ph .ttl{display:flex;align-items:center;gap:12px;font:900 26px/1 ${KAI};letter-spacing:.42em;color:var(--ink)}
.xh-ph .ttl .xh-seal{font-size:20px}
.xh-ph .pts{margin-left:auto;display:flex;gap:10px;align-items:center;font:600 13px/1 ${SERIF};letter-spacing:.12em;color:var(--ink2)}
.xh-ph .pts b{font:700 20px/1 ${SERIF};color:var(--cin);margin:0 2px;font-variant-numeric:tabular-nums}
.xh-hr{height:7px;margin:0 20px;background:${brush('#26221e', 13, .55)} center/100% 100% no-repeat;flex:none}
.xh-kv{display:flex;align-items:baseline;gap:6px;font:500 13px/1.7 ${SERIF};color:var(--ink2);white-space:nowrap}
.xh-kv::after{content:'';order:1;flex:1;min-width:4px;border-bottom:1px dotted rgba(90,70,40,.45);transform:translateY(-4px)}
.xh-kv b{order:2;font:700 13px/1.7 ${SERIF};color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.xh-kv b i{font-style:normal;color:var(--jade);margin-left:5px}
.xh-kv b i.dn{color:var(--cin)}

/* skill book */
#xhBook{width:min(1150px,96vw);height:min(700px,90vh)}
.bk-body{flex:1;min-height:0;display:grid;grid-template-columns:166px 1fr 322px}
.bk-tabs{overflow-y:auto;padding:8px 0 12px 12px;border-right:1px solid rgba(90,70,40,.22);scrollbar-width:thin}
.bk-tab{position:relative;display:flex;align-items:center;gap:5px;width:100%;padding:8px 8px 8px 12px;font:600 14px/1.2 ${SERIF};letter-spacing:.1em;color:var(--ink2);background:none;border:0;text-align:left;cursor:pointer;white-space:nowrap;transition:color .15s;z-index:0}
.bk-tab::before{content:'';position:absolute;inset:1px 0 1px -4px;background:${B_INK} center/100% 100% no-repeat;transform:scaleX(0);transform-origin:0 50%;transition:transform .22s;z-index:-1}
.bk-tab:hover{color:var(--cin)}.bk-tab.on{color:var(--paper)}.bk-tab.on::before{transform:scaleX(1)}
.bk-tab .nm{flex:1;overflow:hidden;text-overflow:ellipsis}
.bk-tab .dot{width:7px;height:7px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,.25);flex:none}
.bk-tab .n{font:600 10px/1 ${SERIF};opacity:.75;letter-spacing:0}
.bk-tab.asp::after{content:'志';flex:none;margin-left:2px;padding:0 3px;font:700 10px/15px ${SERIF};letter-spacing:0;color:#fbf3e4;background:#b0362c;border-radius:2px;box-shadow:inset 0 0 0 1px rgba(255,235,200,.35);vertical-align:1px}   /* [XX hero] 志向 seal */
.bk-tree{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0}
.bk-fh{padding:8px 20px 6px;flex:none}
.bk-fh .n{font:900 20px/1.3 ${KAI};letter-spacing:.2em;color:var(--ink)}
.bk-fh .n small{font:600 11px/1 ${SERIF};letter-spacing:.14em;color:var(--paper);background:var(--ink2);padding:2px 7px;border-radius:2px;margin-left:8px;vertical-align:middle}
.bk-fh .d{font:500 12px/1.6 ${SERIF};color:var(--ink2);margin-top:2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.bk-cols{flex:1;position:relative;display:grid;grid-template-columns:repeat(4,1fr);min-height:0;margin:0 8px 8px}
.bk-col{position:relative;border-left:1px dashed rgba(90,70,40,.22)}
.bk-col:first-child{border-left:0}
.bk-ch{height:26px;font:700 13px/26px ${SERIF};letter-spacing:.34em;text-indent:.34em;text-align:center;color:var(--ink);background:linear-gradient(90deg,transparent,rgba(90,70,40,.13),transparent)}
.bk-ch .xh-kbd{height:18px;line-height:16px;min-width:18px;font-size:10px;padding:0 4px;text-indent:0;vertical-align:1px}
.bk-area{position:absolute;inset:26px 0 0 0}
.bk-area svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.bk-area path{fill:none;stroke:rgba(60,48,34,.38);stroke-width:2.2;stroke-linecap:round;vector-effect:non-scaling-stroke;stroke-dasharray:1 5}
.bk-area path.on{stroke:#b08532;stroke-width:3;stroke-dasharray:none}
.bk-n{position:absolute;transform:translate(-50%,-50%);width:96px;padding:0;text-align:center;cursor:pointer;background:none;border:0;color:var(--ink)}
.bk-n .ic{position:relative;display:block;width:54px;height:54px;margin:0 auto;background:center/cover no-repeat;border-radius:22%;box-shadow:0 2px 6px rgba(40,26,10,.45);transition:transform .15s,filter .2s,opacity .2s}
.bk-n.pas .ic{border-radius:50%}
.bk-n .ic::after{content:'';position:absolute;inset:-6px;border-radius:28%;border:2px solid transparent;pointer-events:none}
.bk-n.pas .ic::after{border-radius:50%}
.bk-n .nm{display:block;margin-top:4px;font:700 12px/1.25 ${SERIF};letter-spacing:.04em;white-space:nowrap}
.bk-n .lv{display:block;font:500 10px/1.3 ${SERIF};color:var(--ink3);letter-spacing:.06em}
.bk-n:hover .ic{transform:scale(1.07)}
.bk-n.lock .ic{filter:grayscale(1) contrast(.8) brightness(.95);opacity:.6}.bk-n.lock .nm{color:var(--ink3)}
.bk-n.can .ic::after{border-color:#d9a93c;box-shadow:0 0 12px rgba(230,180,70,.9);animation:xhBlink 1.1s infinite alternate}
.bk-n.can .lv{color:var(--gold);font-weight:700}
.bk-n.lrn .lv{color:var(--jade);font-weight:700}
.bk-n.eq .ic::before{content:'佩';position:absolute;right:-7px;top:-7px;width:19px;height:19px;border-radius:3px;background:var(--cin);color:#fff1d8;font:900 12px/19px ${KAI};box-shadow:inset 0 0 0 1px rgba(255,235,200,.5),0 1px 3px rgba(0,0,0,.4);z-index:1}
.bk-n.sel .ic{transform:scale(1.12)}.bk-n.sel .ic::after{border-color:var(--ink);box-shadow:none;animation:none}
.bk-det{position:relative;border-left:1px solid rgba(90,70,40,.22);overflow-y:auto;padding:10px 16px 18px;display:flex;flex-direction:column;gap:9px;scrollbar-width:thin;min-height:0}
.bk-det>*{flex:none}
.bk-det .hd{display:flex;gap:12px;align-items:center}
.bk-det .hd .ic{width:68px;height:68px;flex:none;background:center/cover no-repeat;border-radius:22%;box-shadow:0 3px 10px rgba(40,26,10,.5)}
.bk-det .hd .ic.pas{border-radius:50%}
.bk-det .hd .n{font:900 21px/1.25 ${KAI};letter-spacing:.14em}
.bk-det .hd .n2{font:600 12px/1.4 ${SERIF};color:var(--gold);letter-spacing:.1em}
.bk-det .tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}
.bk-det .tag{padding:0 7px;height:18px;font:600 11px/18px ${SERIF};border-radius:2px;background:rgba(60,48,34,.14);color:var(--ink2);white-space:nowrap}
.bk-det .tag.r{color:#fff}.bk-det .tag.e{color:#1d1712}
.bk-det .ds{font:500 13px/1.75 ${SERIF};color:var(--ink)}
.bk-det .kvs{display:grid;grid-template-columns:1fr;gap:0}
.bk-det .rk{display:flex;align-items:center;gap:8px;font:600 12px/1.5 ${SERIF};color:var(--ink2)}
.bk-det .pips{display:inline-flex;gap:5px}
.bk-det .pips i{width:9px;height:9px;transform:rotate(45deg);border:1px solid var(--gold);background:transparent}
.bk-det .pips i.on{background:linear-gradient(135deg,#f4dc9a,#a87f2e)}
.bk-det .asc{padding:7px 10px;font:500 12px/1.65 ${SERIF};color:var(--ink2);border:1px solid rgba(176,133,50,.55);background:rgba(236,211,145,.2);border-radius:2px}
.bk-det .asc b{color:var(--gold);font-weight:700}.bk-det .asc.on{border-color:var(--cin)}.bk-det .asc.on b{color:var(--cin)}
.bk-det .pre{font:500 12px/1.6 ${SERIF};color:var(--ink2)}.bk-det .pre b{color:var(--ink)}.bk-det .pre b.no{color:var(--cin)}
.bk-det .acts{display:flex;gap:8px;flex-wrap:wrap}
.bk-det .acts .xh-btn{flex:1;padding:6px 8px;min-width:96px}
.bk-det .why{font:600 12px/1.4 ${SERIF};color:var(--cin);min-height:0}
.bk-syn{margin-top:4px;padding-top:8px;border-top:1px dashed rgba(90,70,40,.4)}
.bk-syn .h{display:flex;align-items:center;justify-content:space-between;font:700 14px/1.4 ${KAI};letter-spacing:.24em}
.bk-syn .h button{font:500 11px/1.4 ${SERIF};color:var(--ink3);background:none;border:0;border-bottom:1px solid currentColor;padding:0;cursor:pointer}
.bk-syn .sy{margin-top:6px;padding-left:14px;position:relative;font:500 12px/1.55 ${SERIF};color:var(--ink3)}
.bk-syn .sy::before{content:'';position:absolute;left:1px;top:6px;width:7px;height:7px;transform:rotate(45deg);border:1px solid var(--ink3)}
.bk-syn .sy.on{color:var(--ink2)}.bk-syn .sy.on::before{background:var(--cin);border-color:var(--cin);box-shadow:0 0 6px rgba(178,58,44,.6)}
.bk-syn .sy b{display:block;font-weight:700;color:var(--ink3)}.bk-syn .sy.on b{color:var(--ink)}
.bk-syn .none{font:500 12px/1.6 ${SERIF};color:var(--ink3);margin-top:4px}
.bk-mas{margin:6px 0;padding:8px 10px;border-radius:4px;background:linear-gradient(135deg,rgba(47,125,112,.1),rgba(201,163,82,.12));border:1px solid rgba(47,125,112,.38);font:500 12px/1.5 ${SERIF};color:var(--ink)}
.bk-mas .mh{display:flex;align-items:center;justify-content:space-between;font:700 12px/1.3 ${KAI};letter-spacing:.14em;color:#1f5c52;margin-bottom:4px}
.bk-mas .mh small{font:500 10.5px/1 ${SERIF};color:var(--ink3);letter-spacing:0}
.bk-mas .mr{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 0;border-top:1px dashed rgba(90,70,40,.18)}
.bk-mas .mr:first-of-type{border-top:0}
.bk-mas .mr b{color:#1f5c52;font-variant-numeric:tabular-nums}
.bk-mas .mr .cd{display:inline-block;margin-left:5px;padding:0 5px;border-radius:3px;font:600 10px/1.45 ${SERIF};background:rgba(47,125,112,.14);color:#1f5c52}
.bk-mas .mr .cd.off{background:rgba(120,100,70,.12);color:var(--ink3)}
.bk-mas .mr em{font-style:normal;font-size:10.5px;color:var(--ink3);white-space:nowrap}
.bk-mas-sum{margin-top:6px;padding-top:6px;border-top:1px dashed rgba(90,70,40,.4);font:500 12px/1.45 ${SERIF}}
.bk-mas-sum summary{cursor:pointer;font:700 13px/1.4 ${KAI};letter-spacing:.18em;color:#1f5c52;list-style:none}
.bk-mas-sum summary::-webkit-details-marker{display:none}
.bk-mas-sum .mg{display:grid;grid-template-columns:1fr 1fr;gap:3px 10px;margin-top:6px}
.bk-mas-sum .mi{display:flex;justify-content:space-between;gap:4px;font-size:11.5px;color:var(--ink)}
.bk-mas-sum .mi.off{opacity:.52}
.bk-mas-sum .mi b{color:#1f5c52;font-variant-numeric:tabular-nums}
.bk-mas-sum .mi small{font-size:9.5px;color:var(--cin);margin-left:2px}
.sh-mas{margin-top:12px;padding-top:10px;border-top:1px dashed rgba(90,70,40,.35)}
.sh-mas .sh-mg{display:grid;grid-template-columns:1fr 1fr;gap:2px 14px;font:500 12px/1.55 ${SERIF}}
.sh-mas .mi{display:flex;justify-content:space-between;gap:6px;color:var(--ink)}
.sh-mas .mi.off{opacity:.5}
.sh-mas .mi b{color:#1f5c52;font-variant-numeric:tabular-nums}
.sh-mas .mi small{font-size:9.5px;color:var(--cin);margin-left:2px}
.sh-mas .none{font:500 11.5px/1.5 ${SERIF};color:var(--ink3)}
.bk-close{display:none}

/* character sheet */
#xhSheet{width:min(1040px,96vw)}
.sh-body{display:grid;grid-template-columns:282px 1.05fr 1fr;gap:22px;padding:8px 26px 24px;overflow-y:auto;min-height:0}
.sh-h{font:900 16px/1.4 ${KAI};letter-spacing:.36em;color:var(--ink);margin-bottom:6px;display:flex;align-items:center;gap:8px}
.sh-h small{margin-left:auto;font:600 12px/1 ${SERIF};letter-spacing:.1em;color:var(--ink2)}.sh-h small b{font:700 20px/1 ${SERIF};color:var(--cin);margin-left:4px}
.sh-rl{display:flex;gap:14px;align-items:stretch}
.sh-rl .tab{flex:none;width:58px;min-height:170px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font:900 30px/1.08 ${KAI};color:var(--gold2);background:linear-gradient(180deg,#33261c,#17110c);border:1px solid #c9a352;border-radius:3px;box-shadow:inset 0 0 0 3px rgba(0,0,0,.5),0 4px 12px rgba(40,26,10,.4);text-shadow:0 0 10px rgba(236,200,120,.6)}
.sh-rl .inf{flex:1;display:flex;flex-direction:column;justify-content:center;gap:4px;min-width:0}
.sh-rl .lv{font:900 34px/1 ${SERIF};color:var(--ink);font-variant-numeric:tabular-nums}.sh-rl .lv small{font:600 13px ${SERIF};color:var(--ink3);letter-spacing:.2em;margin-right:4px}
.sh-rl .sub{font:700 15px/1.4 ${KAI};letter-spacing:.2em;color:var(--cin)}
.sh-rl .trk{font:500 12px/1.5 ${SERIF};color:var(--ink2);letter-spacing:.1em}
.sh-xp{margin-top:12px}.sh-xp .xh-bar{height:9px;background:rgba(60,48,34,.25);border-color:rgba(110,84,40,.6);box-shadow:none}
.sh-xp .xh-bar i{background:linear-gradient(90deg,#b08532,#e9c96a)}
.sh-xp .tx{display:flex;justify-content:space-between;font:600 12px/1.8 ${SERIF};color:var(--ink2);font-variant-numeric:tabular-nums}
.sh-lad{list-style:none;margin:12px 0 0;padding:0 0 0 7px;border-left:2px solid rgba(90,70,40,.3)}
.sh-lad li{position:relative;padding:3px 0 3px 16px;font:600 13px/1.5 ${SERIF};color:var(--ink3);display:flex;justify-content:space-between;letter-spacing:.14em}
.sh-lad li::before{content:'';position:absolute;left:-12px;top:50%;width:8px;height:8px;margin-top:-5px;transform:rotate(45deg);background:var(--paper);border:1.5px solid var(--ink3)}
.sh-lad li.done{color:var(--ink2)}.sh-lad li.done::before{background:var(--gold);border-color:var(--gold)}
.sh-lad li.cur{color:var(--cin);font-weight:900}.sh-lad li.cur::before{background:var(--cin);border-color:var(--cin);box-shadow:0 0 8px rgba(178,58,44,.7)}
.sh-lad li span{font:500 11px/1.8 ${SERIF};letter-spacing:.04em}
.sh-nx{margin-top:8px;font:500 12px/1.6 ${SERIF};color:var(--ink2)}
.sh-nx2{margin:6px 0 2px;font:500 12px/1.55 ${SERIF};color:var(--ink2)}.sh-nx2 b{color:var(--ink)}.sh-nx2 button{margin-left:4px;padding:0 6px;font:600 11px/1.6 ${SERIF};color:#7a4b12;background:rgba(255,236,190,.6);border:1px solid rgba(150,110,40,.55);border-radius:2px;cursor:pointer}
.sh-bk .hint{margin-top:3px;font:500 11px/1.5 ${SERIF};color:#5c6a3a}
@media (min-width:1001px){.sh-body{grid-template-rows:minmax(0,1fr);overflow:hidden}.sh-body>.c1,.sh-body>.c2,.sh-body>.c3{overflow-y:auto;min-height:0;overscroll-behavior:contain;padding-right:4px}}
.sh-row{display:grid;grid-template-columns:50px 1fr auto;align-items:center;gap:6px 10px;padding:7px 0;border-bottom:1px dashed rgba(90,70,40,.3)}
.sh-row .n{font:900 18px/1.1 ${KAI};letter-spacing:.14em}
.sh-row .v{font:700 20px/1 ${SERIF};font-variant-numeric:tabular-nums}.sh-row .v i{font:700 13px ${SERIF};font-style:normal;color:var(--gold);margin-left:6px}
.sh-row .e{font:500 11px/1.4 ${SERIF};color:var(--ink3);margin-top:3px;letter-spacing:.02em}
.sh-row .pm{display:flex;gap:6px}
.sh-row .pm button{width:30px;height:30px;padding:0;font:700 18px/1 ${SERIF};color:var(--ink);background:rgba(255,255,255,.35);border:1px solid rgba(60,45,25,.6);border-radius:50%;cursor:pointer;transition:all .12s}
.sh-row .pm button:hover{background:var(--ink);color:var(--paper)}.sh-row .pm button:active{transform:scale(.9)}
.sh-row .pm button[disabled]{opacity:.28;pointer-events:none}
.sh-acts{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}.sh-acts .xh-btn{flex:1;padding:6px 6px;min-width:84px}
.sh-tip{margin-top:8px;font:500 11px/1.6 ${SERIF};color:var(--ink3)}
.sh-der{display:grid;grid-template-columns:1fr 1fr;gap:0 18px;align-content:start}

/* pause / help / map / confirm */
#xhPause{width:min(390px,92vw);padding:0 0 22px}
#xhPause .xh-ph{justify-content:center;padding:22px 24px 10px}
#xhPause .ls{display:flex;flex-direction:column;gap:8px;padding:14px 34px 4px;min-height:0;overflow-y:auto;overscroll-behavior:contain}
#xhPause .ls>.xh-qinfo{margin-top:-6px}
.xh-row{display:flex;align-items:center;justify-content:space-between;gap:10px;font:600 14px/1 ${SERIF};letter-spacing:.24em;color:var(--ink2);padding:2px 2px}
#xhHelp{width:min(760px,94vw);padding-bottom:20px}
#xhHelp .gr{display:grid;grid-template-columns:1fr 1fr;gap:2px 30px;padding:10px 30px 6px;overflow-y:auto}
#xhHelp .gr div{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px dashed rgba(90,70,40,.28);font:500 13.5px/1.5 ${SERIF};color:var(--ink)}
#xhHelp .gr div span:last-child{white-space:nowrap;text-align:right}
#xhHelp .gr h4{grid-column:1/-1;margin:10px 0 2px;font:900 15px/1.4 ${KAI};letter-spacing:.34em;color:var(--cin)}
#xhHelp .ok{align-self:center;margin-top:12px}
#xhMapP{padding-bottom:16px;align-items:center}
#xhMapP canvas{width:min(74vh,88vw);height:min(74vh,88vw);display:block;margin:0 22px;border:1px solid rgba(90,70,40,.5);box-shadow:inset 0 0 30px rgba(120,90,40,.25);background:#ece2cb}
#xhMapP .lg{display:flex;gap:16px;flex-wrap:wrap;justify-content:center;margin-top:10px;padding:0 20px;font:500 12px/1.4 ${SERIF};color:var(--ink2)}
#xhMapP .lg i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:-1px}
#xhMapP .xh-ph{align-self:stretch}
#xhConfirm{width:min(400px,90vw);padding:26px 28px 22px;text-align:center}
#xhConfirm .msg{font:600 16px/1.8 ${SERIF};letter-spacing:.1em;color:var(--ink)}
#xhConfirm .bt{display:flex;gap:12px;justify-content:center;margin-top:18px}
#xhTip{position:fixed;left:0;top:0;z-index:40;width:290px;padding:11px 14px 12px;pointer-events:none;opacity:0;visibility:hidden;transition:opacity .15s}
#xhTip.on{opacity:1;visibility:visible}
#xhTip .n{font:900 17px/1.3 ${KAI};letter-spacing:.14em}
#xhTip .s{display:flex;gap:5px;flex-wrap:wrap;margin:4px 0 6px}
#xhTip .s span{padding:0 6px;height:17px;font:600 10.5px/17px ${SERIF};border-radius:2px;background:rgba(60,48,34,.14);color:var(--ink2)}
#xhTip .d{font:500 12.5px/1.7 ${SERIF};color:var(--ink);margin-bottom:5px}
#xhTip .xh-kv{font-size:12px;line-height:1.6}#xhTip .xh-kv b{font-size:12px;line-height:1.6}

/* ---- responsive ---- */
@media (max-width:1000px) and (min-width:761px) and (min-height:521px){.sh-body{grid-template-columns:282px 1fr;grid-template-rows:auto 1fr}.sh-body .c1{grid-row:1/span 2}.sh-body .c2{grid-column:2;grid-row:1}.sh-body .c3{grid-column:2;grid-row:2;align-self:start}}
@media (max-width:1100px){#xhBoss{width:min(520px,calc(100vw - 40px));top:118px}#xhBoss.on~#xhTg,#xhTg.low{top:190px}}
@media (max-width:900px){
  #xhPF .m{width:190px}#xhMapW{width:104px;height:104px}#xhTg{top:112px}
  #xhHint{top:auto;bottom:calc(120px + env(safe-area-inset-bottom));max-width:min(300px,80vw)}
}
@media (max-width:760px),(max-height:520px){
  .xh-panel{max-width:100vw;max-height:100vh;max-height:100dvh}
  #xhBook,#xhSheet{width:100vw;height:100vh;height:100dvh;border-radius:0;border:0}
  #xhBook::before,#xhBook::after,#xhSheet::before,#xhSheet::after{display:none}
  .xh-ph{padding:14px 54px 8px 16px}.xh-ph .ttl{font-size:21px}.xh-x{top:8px;right:8px}
}
@media (max-width:760px){
  #xhTL{transform:scale(.88)}#xhTR{transform:scale(.88)}
  #xhMapW{width:92px;height:92px}
  #xhTg{top:186px;width:270px;margin-left:-135px}#xhBoss{top:184px}#xhBoss .nm{font-size:19px}#xhTg.low,#xhBoss.on~#xhTg{top:258px}
  #xhBanner{top:37%;padding:12px 34px 16px}#xhBanner .tt{font-size:28px}#xhBanner .ss{font-size:12px}
  .bk-body{grid-template-columns:1fr;grid-template-rows:auto 1fr;position:relative}
  .bk-tabs{display:flex;overflow-x:auto;overflow-y:hidden;padding:4px 8px 6px;border-right:0;border-bottom:1px solid rgba(90,70,40,.22)}
  .bk-tab{width:auto;flex:none;padding:7px 12px}.bk-tab::before{inset:1px -2px}
  .bk-fh{padding:6px 14px 4px}.bk-fh .n{font-size:17px}.bk-fh .d{-webkit-line-clamp:1}
  .bk-n{width:82px}.bk-n .ic{width:44px;height:44px}.bk-n .nm{font-size:11px;letter-spacing:0}
  .bk-ch{font-size:12px;letter-spacing:.2em;text-indent:.2em}.bk-ch .xh-kbd{display:none}
  .bk-det{position:absolute;left:0;right:0;bottom:0;max-height:66%;border-left:0;border-top:1px solid rgba(110,84,40,.6);background:${PAPER},linear-gradient(170deg,#f6efde,#e9dfc8);box-shadow:0 -12px 34px rgba(14,9,4,.45);transform:translateY(105%);transition:transform .28s cubic-bezier(.2,.8,.2,1);z-index:4;padding-top:14px}
  .bk-det.show{transform:none}
  .bk-close{display:block;position:absolute;right:8px;top:6px;width:32px;height:32px;font:400 18px/1 ${SERIF};color:var(--ink2);background:none;border:0;cursor:pointer;z-index:2}
  .sh-body{grid-template-columns:1fr;gap:18px;padding:6px 18px 30px}
  #xhHelp .gr{grid-template-columns:1fr;padding:8px 18px}
  #xhTitle .veil{background:linear-gradient(180deg,rgba(244,237,221,.94) 0,rgba(244,237,221,.6) 30%,rgba(244,237,221,0) 50%),linear-gradient(0deg,rgba(244,237,221,.9) 0,rgba(244,237,221,.55) 26%,rgba(244,237,221,0) 44%)}
  #xhTitle .name{left:50%;top:4.5vh;margin-left:-.62em;font-size:clamp(48px,9.2vh,84px)}
  #xhTitle .sub{left:calc(50% + clamp(48px,9.2vh,84px) * .82);top:7.5vh}
  #xhTitle .menu{left:0;right:0;bottom:9vh;align-items:center}
  .xh-mi{font-size:19px;padding:8px 30px;text-align:center}.xh-mi.first{font-size:22px}.xh-mi::after{left:8px}
  #xhTitle .q{padding:10px 0 0}#xhTitle .ft{left:0;right:0;text-align:center;bottom:max(34px,env(safe-area-inset-bottom));color:var(--ink2);text-shadow:none}
}
@media (max-height:520px){
  #xhTL{transform:scale(.8)}#xhTR{transform:scale(.72)}#xhTg{top:6px}
  #xhBanner{top:30%;padding:8px 28px 11px}#xhBanner .tt{font-size:23px}#xhBanner .ss{font-size:11px}
  .bk-body{grid-template-columns:132px 1fr 270px}.bk-tab{padding:6px 6px 6px 10px;font-size:13px}
  .bk-tree{overflow-y:auto;scrollbar-width:thin}.bk-cols{flex:none;height:470px}
  .bk-fh{padding:4px 14px 2px}.bk-fh .n{font-size:16px}.bk-fh .d{-webkit-line-clamp:1}
  .bk-n{width:80px}.bk-n .ic{width:44px;height:44px}.bk-n .nm{font-size:11px;letter-spacing:0}
  .xh-ph{padding:8px 54px 4px 16px}
  #xhTitle .menu{bottom:6vh}.xh-mi{font-size:17px;padding:5px 30px}.xh-mi.first{font-size:19px}
}
/* touch: skill slots become a thumb cluster around the engine's 攻 button */
body.touch #xhSB{left:auto;right:max(14px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));transform:none;width:248px;height:248px;padding:0;background:none;display:block;z-index:22}
body.touch #xhSB .sep,body.touch #xhSB .xh-sl.dg{display:none}
body.touch #xhSB .xh-sl{position:absolute;width:56px;height:56px}
body.touch #xhSB .xh-sl .ic,body.touch #xhSB .xh-sl .cd{border-radius:50%}
body.touch #xhSB .xh-sl .ic{box-shadow:0 0 0 2px rgba(236,211,145,.75),0 3px 10px rgba(0,0,0,.55)}
body.touch #xhSB .xh-sl .rg{border-radius:50%}
body.touch #xhSB .xh-sl[data-s=melee]{right:84px;bottom:88px}
body.touch #xhSB .xh-sl[data-s=ranged]{right:164px;bottom:76px}
body.touch #xhSB .xh-sl[data-s=buff]{right:78px;bottom:164px}
body.touch #xhSB .xh-sl.pas{right:186px;bottom:186px;width:34px;height:34px;display:none}
body.touch #xhSB .xh-sl.pl{right:6px;bottom:172px;width:48px;height:48px}
/* touch: menu buttons need a real thumb target (the corner block is scaled .88 / .72 on phones) */
body.touch #xhTR{align-items:flex-end}
body.touch #xhBtns{flex-wrap:wrap;justify-content:flex-end;gap:10px;width:158px;margin-top:6px}
body.touch #xhBtns button{width:46px;height:46px;font-size:21px;line-height:44px}
@media (max-height:520px){body.touch #xhBtns{position:absolute;right:calc(100% + 12px);top:0;display:grid;grid-template-columns:56px 56px;gap:8px;width:auto;margin:0}body.touch #xhBtns button{width:56px;height:56px;font-size:25px;line-height:54px}}
body.touch #xhPrompt{bottom:calc(270px + env(safe-area-inset-bottom));pointer-events:auto;z-index:46}
body.touch #xhToasts{bottom:calc(400px + env(safe-area-inset-bottom))}
@media (max-height:520px){body.touch #xhToasts{bottom:calc(10px + env(safe-area-inset-bottom))}}
body.touch #xhHint{top:auto;bottom:calc(252px + env(safe-area-inset-bottom));max-width:min(250px,60vw);font-size:12.5px}
@media (max-height:520px){body.touch #xhHint{bottom:auto;top:92px;max-width:226px;font-size:12px}#xhTg{top:6px!important}#xhBoss{top:4px!important;width:min(420px,calc(100vw - 420px))}#xhBoss.on~#xhTg{top:64px!important}}
#xhMid:has(#xhRealm.on) #xhBanner{opacity:0!important}
#xhMid.boss #xhBanner{margin-top:12vh}   /* [XX route AD13] the boss bar owns the top: banners drop below it */
@media (max-height:520px){body:has(#xhBanner.on) #xhHint,body:has(#xhRealm.on) #xhHint{opacity:0!important}}
body.touch:has(#xhPrompt.on) #xhHint{opacity:0!important}

/* ---- [XX town] 煙雨鎮: dialog scroll, coins, quest tracker, new-game choice, fade ---- */
body.touch #xpPrompt{pointer-events:auto}
#xhCoin{display:none;align-items:center;gap:7px;padding:2px 14px 3px 10px;font:600 13px/1.2 ${SERIF};font-variant-numeric:tabular-nums;color:#fff6e2;background:${B_DARK2} center/100% 100% no-repeat;text-shadow:0 1px 2px #000}
#xhCoin.on{display:flex}#xhCoin.pop span{display:inline-block;animation:xhPop .4s}
#xhCoin::before{content:'';width:12px;height:12px;border-radius:50%;background:linear-gradient(#3a2a12,#3a2a12) center/4px 4px no-repeat,radial-gradient(circle,#f6e2a0,#c8963a 70%,#8a6020);box-shadow:0 0 5px rgba(240,200,110,.55),inset 0 0 0 1px rgba(90,60,20,.6)}
#xhCoin em{font-style:normal;font-size:11px;opacity:.85;letter-spacing:.1em}
#xhQuest{display:none;align-self:flex-end;max-width:230px;margin-top:14px;padding:8px 14px 9px 10px;gap:9px;align-items:flex-start;background:${B_DARK} center/100% 100% no-repeat;color:#fff6e2;text-shadow:0 1px 2px #000;pointer-events:none}
#xhQuest.on{display:flex}#xhQuest.pop{animation:xhQpop .9s}
@keyframes xhQpop{0%{transform:translateX(16px);opacity:0}40%{transform:none;opacity:1;filter:brightness(1.5)}}
#xhQuest .xh-seal{font-size:13px;margin-top:1px}
#xhQuest b{display:block;font:700 14px/1.3 ${KAI};letter-spacing:.18em;color:#ecd391}
#xhQuest em{display:block;font:500 12.5px/1.45 ${SERIF};font-style:normal;letter-spacing:.06em;margin-top:2px;white-space:pre-line}
.sh-bk{margin:12px 0 4px;padding:10px 12px 11px;border:1px solid rgba(110,84,40,.5);border-radius:3px;background:linear-gradient(180deg,rgba(255,250,238,.55),rgba(231,220,196,.55));box-shadow:inset 0 0 0 3px rgba(255,255,255,.25)}
.sh-bk h4{margin:0 0 6px;font:900 15px/1.3 ${KAI};letter-spacing:.22em;color:var(--cin)}
.sh-bk.imm h4{color:#6a4fb0}.sh-bk.done h4{color:var(--gold)}
.sh-bk ul{list-style:none;margin:0 0 6px;padding:0;font:500 12px/1.6 ${SERIF};color:var(--ink)}
.sh-bk li{padding-left:16px;position:relative}.sh-bk li:before{position:absolute;left:0;top:0;font-weight:700}
.sh-bk li.ok:before{content:'✓';color:var(--jade)}.sh-bk li.no{color:var(--ink3)}.sh-bk li.no:before{content:'✗';color:var(--cin)}
.sh-bk .pl{display:block;font:500 12px/1.5 ${SERIF};margin:3px 0 4px;cursor:pointer;color:var(--ink2)}.sh-bk .pl input{vertical-align:-2px;margin:0 4px 0 0}
.sh-bk .ch{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;font:700 13px/1.4 ${SERIF};letter-spacing:.1em;margin:4px 0 2px;color:var(--ink2)}
.sh-bk .ch b{font:900 22px/1 ${SERIF};color:var(--cin);letter-spacing:0}.sh-bk .ch b.na{color:var(--ink3)}
.sh-bk details{flex:1 1 100%;font:500 11.5px/1.5 ${SERIF};letter-spacing:0}.sh-bk summary{cursor:pointer;color:var(--ink3);width:max-content}
.sh-bk .pt{font:500 11.5px/1.55 ${SERIF};color:var(--ink2);letter-spacing:0}
.sh-bk .ft{font:500 11px/1.5 ${SERIF};color:var(--ink3);margin:4px 0 7px}
.sh-bk .xh-btn{width:100%;padding:6px 8px;font-size:14px;letter-spacing:.12em;text-indent:.12em}
.sh-bk .xh-btn[disabled]{opacity:.45;pointer-events:none}
.sh-bk .why{font:600 12px/1.5 ${SERIF};color:var(--cin);margin-top:5px}
.sh-tr2{position:relative;margin-top:8px;padding:6px 0 0;border-top:1px dashed rgba(90,70,40,.35);font:600 12.5px/1.5 ${SERIF};color:var(--ink2);letter-spacing:.06em}
.sh-tr2 b{font:900 13px/1 ${KAI};color:#6a4fb0;letter-spacing:.2em;margin-right:8px}.sh-tr2 .l{display:flex;justify-content:space-between;align-items:baseline;gap:6px}.sh-tr2 .x{font:500 11px/1.8 ${SERIF};color:var(--ink3);white-space:nowrap}
.sh-tr2.none{font-weight:500;color:var(--ink3);font-size:12px}.sh-tr2 .mb{display:block;margin-top:3px}
.sh-h2{margin:12px 0 4px;font:900 14px/1.4 ${KAI};letter-spacing:.36em;color:var(--ink)}
.sh-mt .r{display:grid;grid-template-columns:62px 1fr;align-items:baseline;gap:0 8px;padding:3px 0;border-bottom:1px dotted rgba(90,70,40,.25);font:600 12.5px/1.45 ${SERIF};color:var(--ink)}
.sh-mt .r .n{font:700 12px/1.45 ${KAI};letter-spacing:.06em;color:var(--ink2)}.sh-mt .r .v{min-width:0}
.sh-mt .r small{font:500 11px ${SERIF};color:var(--ink3)}.sh-mt .r.bad .v{color:var(--cin)}.sh-mt .r.good .v{color:var(--jade)}
.sh-mt .r .mb{grid-column:2;margin:2px 0 1px}
.sh-mt .yi{margin-right:4px;color:var(--ink3)}.sh-mt .yi.on{color:var(--cin);font-weight:900}
.sh-mt .pf{margin-right:7px;color:var(--ink3);white-space:nowrap}.sh-mt .pf.cur{color:var(--ink);font-weight:800}
.mb{display:block;height:4px;background:rgba(60,48,34,.18);border:1px solid rgba(110,84,40,.4);border-radius:1px;overflow:hidden}
.mb i{display:block;height:100%;transform-origin:0 50%;background:linear-gradient(90deg,#b08532,#e9c96a)}
.mb.nei i{background:linear-gradient(90deg,#2f9186,#8fe0cd)}.mb.zq i{background:linear-gradient(90deg,#c9a352,#fff1c0)}.mb.qi i{background:linear-gradient(90deg,#5d8fb8,#bde0ff)}.mb.ye i{background:linear-gradient(90deg,#2f6fb8,#7cc4ff)}
.mb.ling i{background:linear-gradient(90deg,#5a41a8,#d6c0ff)}.mb.ft i{background:linear-gradient(90deg,#8565d8,#f0d4ff)}.mb.pf i{background:linear-gradient(90deg,#7a5a34,#c9a352)}
.sh-lad li.hd{padding-left:0;margin-top:4px;font:900 12.5px/1.6 ${KAI};letter-spacing:.3em;color:var(--ink)}.sh-lad li.hd::before{display:none}.sh-lad li.hd span{color:var(--ink3);font:500 11px ${SERIF}}
.sh-fc{margin-top:10px;font:600 12.5px/1.6 ${SERIF};color:var(--ink)}.sh-fc .h{font:900 14px/1.4 ${KAI};letter-spacing:.3em}.sh-fc .h small{font:500 11px ${SERIF};letter-spacing:.04em;color:var(--ink3);margin-left:8px}
.sh-fc label{display:inline-block;margin:2px 10px 2px 0;cursor:pointer}.sh-fc input{vertical-align:-2px;margin:0 3px 0 0;accent-color:#b23a2c}.sh-fc .xh-btn{display:flex;width:100%;margin-top:6px;padding:5px 8px;font-size:13px}
.sh-rl .lv small{margin:0 0 0 4px}
#xhQuest i{display:block;font:600 11px/1.3 ${SERIF};font-style:normal;color:rgba(255,246,226,.72);margin-top:2px;letter-spacing:.1em}
#xhM:has(#xhTalk.on){background:linear-gradient(180deg,rgba(10,7,5,0) 30%,rgba(10,7,5,.55))}
#xhTalk{position:absolute;left:50%;bottom:max(26px,env(safe-area-inset-bottom));transform:translateX(-50%);width:min(760px,calc(100vw - 32px));max-height:min(78vh,560px);padding:20px 26px 18px 96px}
#xhTalk.on{animation:xhTalkIn .32s cubic-bezier(.2,.8,.2,1) both}
@keyframes xhTalkIn{from{opacity:0;transform:translate(-50%,18px)}}
#xhTalk .tk-seal{position:absolute;left:24px;top:20px;width:54px;height:54px;font-size:32px;border-radius:6px;transform:rotate(-4deg)}
#xhTalk .tk-hd{display:flex;align-items:baseline;gap:12px;padding-right:40px}
#xhTalk .tk-nm{font:900 23px/1.2 ${KAI};letter-spacing:.24em;color:var(--ink)}
#xhTalk .tk-ti{font:600 13px/1 ${SERIF};letter-spacing:.2em;color:var(--ink3)}
#xhTalk .tk-coin{margin-left:auto;font:600 13px/1 ${SERIF};letter-spacing:.08em;color:#7a5a24;white-space:nowrap}
#xhTalk .tk-tx{margin-top:9px;min-height:3.6em;font:500 16.5px/1.85 ${SERIF};letter-spacing:.08em;color:#2b241d;white-space:pre-line;overflow-y:auto;max-height:30vh}
#xhTalk .tk-tx .cur{display:inline-block;width:.5em;height:1em;vertical-align:-2px;background:${B_INK} center/100% 100% no-repeat;opacity:.6}
#xhTalk .tk-ch{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;overflow-y:auto}
#xhTalk .tk-ch .xh-btn{letter-spacing:.12em;text-indent:0;padding:7px 14px 7px 10px;font-size:14.5px;min-height:38px;justify-content:flex-start;flex:1 1 200px;max-width:100%;text-align:left}
#xhTalk .tk-ch .xh-btn .k{display:inline-flex;align-items:center;justify-content:center;flex:none;width:20px;height:20px;font:700 11px/1 ${SERIF};color:#fff3da;background:#5a4130;border-radius:2px;letter-spacing:0}
#xhTalk .tk-ch .xh-btn .p{margin-left:auto;font-size:12.5px;color:#7a5a24;letter-spacing:.04em;white-space:nowrap}
#xhTalk .tk-ch .xh-btn:hover .p{color:#ecd391}
#xhTalk .tk-ch .xh-btn.dis{opacity:.5;cursor:default}
#xhTalk .tk-ch .xh-btn.dis:hover{background:rgba(255,255,255,.28);color:var(--ink)}
#xhTalk .tk-ch .xh-btn.dis .p{color:#8c3a2c}
#xhTalk .tk-ch .xh-btn.leave{flex:0 0 auto;margin-left:auto}
#xhTalk .tk-cols{display:grid;grid-template-columns:1fr 1fr;gap:10px 18px;flex-basis:100%}
#xhTalk .tk-cols h5{margin:0 0 4px;font:900 15px/1.4 ${KAI};letter-spacing:.4em;color:var(--cin);border-bottom:1px solid rgba(110,84,40,.35)}
#xhTalk .tk-cols .xh-btn{display:flex;width:100%;flex:none;margin-bottom:5px;min-height:34px;font-size:13.5px}
#xhTalk .tk-cols .xh-btn small{font-size:11px;color:var(--ink3);margin-left:6px;letter-spacing:0}
#xhTalk .tk-cols .none{font:500 13px/1.6 ${SERIF};color:var(--ink3);letter-spacing:.1em}
#xhTalk .tk-why{flex-basis:100%;font:500 12.5px/1.5 ${SERIF};color:#8c3a2c;letter-spacing:.08em}
@media (max-width:760px){#xhTalk{width:100vw;left:0;transform:none;bottom:0;border-radius:0;padding:16px 14px 14px 74px;max-height:72vh}#xhTalk.on{animation:none}#xhTalk .tk-seal{left:12px;top:16px;width:46px;height:46px;font-size:27px}#xhTalk .tk-nm{font-size:20px}#xhTalk .tk-tx{font-size:15px}#xhTalk .tk-cols{grid-template-columns:1fr}#xhTalk .tk-ch .xh-btn{flex-basis:100%}}
#xhNewG{width:min(520px,92vw);padding:24px 26px 20px}
#xhNewG .opt{display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:100%;margin-top:10px;padding:12px 16px;text-align:left;letter-spacing:.1em;text-indent:0}
#xhNewG .opt b{font:900 19px/1.3 ${KAI};letter-spacing:.3em}
#xhNewG .opt span{font:500 13px/1.6 ${SERIF};letter-spacing:.06em;opacity:.85}
#xhNewG .bt{display:flex;justify-content:center;margin-top:14px}
#xhFade{position:fixed;inset:0;z-index:30;background:#0d0a08;opacity:0;visibility:hidden;pointer-events:none;transition:opacity .45s,visibility 0s .45s}
#xhFade.on{opacity:1;visibility:visible;transition:opacity .45s}
@media (prefers-reduced-motion:reduce){#xhRealm .rays{animation:none}}
`;
h('style', null, null, D.head).textContent = CSS;

// ---------------------------------------------------------------------------------------------------------------
// DOM skeleton
// ---------------------------------------------------------------------------------------------------------------
const cv = h('canvas', null, null, D.body); cv.id = 'xhCv';
const root = h('div', null,
  '<div id="xhTL"><div id="xhPF" role="button" tabindex="0" title="點擊展開選單"><div class="rl"></div><div class="m">' +
  '<div class="t"><span class="sub"></span><span class="xh-chip lv"></span></div><div class="t2" style="display:none"></div>' +
  '<div class="xh-bar hp"><u></u><i></i><s></s><b>氣血</b><span></span></div>' +
  '<div class="xh-bar mp"><i></i><b>內力</b><span></span></div><div class="xh-bar sp" style="display:none"><i></i><b>靈力</b><span></span></div>' +
  '<div class="xp"><div class="xh-bar"><i></i></div><em></em></div></div><span id="xhMenuBadge">選單 ▾</span></div><div id="xhQuickMenu"></div><div id="xhBuffs"></div></div>' +
  '<div id="xhTR"><div id="xhMapW" title="輿圖"><canvas id="xhMap"></canvas></div><div id="xhZone"></div><div id="xhStone" title="靈石"><span>0</span></div><div id="xhCoin" title="銅錢"><span>0</span><em>文</em></div><div id="xhBtns"></div>' +
  '<div id="xhQuest"><span class="xh-seal">主</span><div><b></b><em></em><i></i></div></div></div>' +
  '<div id="xhBoss"><div class="ti"></div><div class="nm"></div><div class="bw"><div class="xh-bar"><u></u><i></i><em style="left:33%"></em><em style="left:66%"></em><span></span></div></div><div class="st"></div></div>' +
  '<div id="xhTg"><div class="t"><span class="el"></span><span class="nm"></span><span class="xh-chip lv"></span><span class="xh-chip eli">精英</span><span class="lk"></span></div>' +
  '<div class="xh-bar"><u></u><i></i><span></span></div><div class="st"></div></div>' +
  '<div id="xhSB"></div><div id="xhPrompt"></div><button id="xhTalkBtn" type="button" aria-label="互動對話"><span class="tk-f">F</span><span class="tk-t">對話</span></button><div id="xhHint" class="xh-paper"></div>', D.body);
root.id = 'xh';
const top = h('div', null, '<div id="xhToasts"></div>', D.body);
top.id = 'xhTop';
const mid = h('div', null, '<div id="xhBanner"><div class="bg"></div><div class="tt"></div><div class="ss"></div></div>' +
  '<div id="xhRealm"><div class="veil"></div><div class="rays"></div><div class="halo"></div><div class="core"><div class="pre">突破</div><div class="big"></div><div class="ln"></div><div class="sb"></div><span class="xh-seal stamp">破</span></div></div>', D.body);
mid.id = 'xhMid';
const tip = h('div', 'xh-paper', null, D.body); tip.id = 'xhTip';
// UI clicks never reach the canvas (camera drag / attack) or the engine's window-level handlers
function shield(el) {
  for (const t of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'wheel', 'touchstart'])
    el.addEventListener(t, e => { e.stopPropagation(); if (t === 'contextmenu') e.preventDefault(); }, { passive: t === 'wheel' || t === 'touchstart' });
  el.addEventListener('click', () => { const a = D.activeElement; if (a && a !== D.body && a.blur && !/INPUT|TEXTAREA|SELECT/.test(a.tagName)) a.blur(); });
}
function pulse(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
function setScale(el, k) { el.style.transform = 'scaleX(' + (k > 0 ? (k < 1 ? k.toFixed(4) : 1) : 0) + ')'; }
function onTap(el, fn, label) { el.addEventListener('click', guard(e => { e.stopPropagation(); if (el.blur) el.blur(); fn(e); }, label || 'tap')); return el; }

// ---------------------------------------------------------------------------------------------------------------
// XX.ui: toast / banner / realm cinematic / prompt
// ---------------------------------------------------------------------------------------------------------------
const toastBox = $('#xhToasts'), toasts = [];
function toastOut(t) { if (t.out) return; t.out = true; t.el.classList.add('out'); setTimeout(() => { t.el.remove(); const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1); }, 420); }
function uiToast(msg) {
  msg = String(msg == null ? '' : msg).trim(); if (!msg) return;
  const lv = /^修為精進[\s　]*(.*)$/.exec(msg);
  if (lv) { banner('修為精進', lv[1], 'gold'); return; }
  if (XX.state === 'title') return;
  for (const t of toasts) if (t.msg === msg && !t.out) { clearTimeout(t.h); t.h = setTimeout(() => toastOut(t), TUNE.toastLife * 1000); return; }
  while (toasts.filter(t => !t.out).length >= 4) toastOut(toasts.find(t => !t.out));
  const t = { msg, el: h('div', 'xh-toast xh-paper', esc(msg), toastBox), out: false };
  t.h = setTimeout(() => toastOut(t), TUNE.toastLife * 1000); toasts.push(t);
}
const bEl = $('#xhBanner'), bTT = $('.tt', bEl), bSS = $('.ss', bEl), BQ = [];
const BRK_RES = /^(衝關失敗|引氣未成|引氣入體)$/;
let bBusy = false;
function banner(title, sub, kind) {
  title = String(title == null ? '' : title); sub = sub == null ? '' : String(sub);
  if (!title || XX.state === 'title') return;
  if (XX.state === 'dead' || /^氣血歸零/.test(title)) return;                 // the death screen says it
  const rm = /^突破[・·]\s*(.+)$/.exec(title);
  if (rm) { for (let i = BQ.length - 1; i >= 0; i--) if (BRK_RES.test(BQ[i].title) || BQ[i].title === '修為精進') BQ.splice(i, 1); realmBanner(rm[1], sub); return; }
  if (!kind && /Lv\.\s*\d+/.test(sub)) kind = 'gold';                          // level-up events from combat
  if (BRK_RES.test(title)) {                // [realms review R2-F10] a new breakthrough result supersedes stale queued ones / the running cinematic
    for (let i = BQ.length - 1; i >= 0; i--) if (BRK_RES.test(BQ[i].title) || BQ[i].title === '修為精進') BQ.splice(i, 1);
    if (realmOn) { clearTimeout(realmH); rEl.classList.remove('on'); realmOn = false; }
  }
  const last = BQ[BQ.length - 1];
  if (last && last.kind === kind && (kind === 'gold' || last.title === title)) { last.title = title; last.sub = sub; return; }
  if (BQ.length > 5) BQ.shift();
  BQ.push({ title, sub, kind: kind || '' }); pumpBanner();
}
function pumpBanner() {
  if (bBusy || !BQ.length) return;
  if (realmOn) { setTimeout(guard(pumpBanner, 'banner'), 600); return; }
  const b = BQ.shift(); bBusy = true;
  // long event names (e.g. Lv.20 "開靈脈・踏仙途（…）") overflowed the screen: move the bracket part to the sub line, shrink the rest
  const pm = /^(.+?)[（(](.+?)[）)]\s*$/.exec(b.title);
  if (pm && b.title.length > 12) { b.title = pm[1]; b.sub = pm[2] + (b.sub ? '　' + b.sub : ''); }
  bTT.textContent = b.title; bSS.textContent = b.sub; bSS.style.display = b.sub ? '' : 'none';
  bTT.style.fontSize = b.title.length > 9 ? 'min(' + (b.title.length > 12 ? 26 : 32) + 'px,' + (62 / b.title.length).toFixed(2) + 'vw)' : '';
  bSS.style.whiteSpace = b.sub.length > 24 ? 'normal' : '';
  bEl.className = ''; void bEl.offsetWidth; bEl.className = 'on ' + b.kind;
  setTimeout(() => { bEl.classList.add('out'); setTimeout(guard(() => { bEl.className = ''; bBusy = false; pumpBanner(); }, 'banner'), 620); }, TUNE.bannerLife * 1000);
}
const rEl = $('#xhRealm'); let realmOn = false, realmT = -1e9, realmH = 0, realmName = '';
function realmBanner(name, sub) {
  if (XX.state === 'title') return;
  $('.big', rEl).textContent = String(name || ''); $('.sb', rEl).textContent = sub || '道心通明，更上一重天';
  rEl.classList.remove('on'); void rEl.offsetWidth; rEl.classList.add('on');
  realmOn = true; realmT = performance.now(); realmName = String(name || ''); clearTimeout(realmH);
  realmH = setTimeout(() => { rEl.classList.remove('on'); realmOn = false; }, TUNE.realmLife * 1000);
  try { if (typeof HIT !== 'undefined') HIT.shake = Math.max(HIT.shake || 0, .25); } catch (e) { /* no engine */ }
}
XX.on('realm', (tier, name) => { setTimeout(guard(() => { if (performance.now() - realmT > 12000 || (name && name !== realmName)) realmBanner(name || (XX.DB && XX.DB.realms[tier - 1] && XX.DB.realms[tier - 1].name) || '', ''); }, 'realm'), 30); });
const pEl = $('#xhPrompt'); let pTxt = '';
function prompt(text, key) {
  const s = text ? (key === false ? '' : '<span class="xh-kbd">' + esc(key || keyName('interact') || 'F') + '</span> ') + esc(text) : '';
  if (s === pTxt) return; pTxt = s;
  if (s) pEl.innerHTML = s;
  pEl.classList.toggle('on', !!s);
}
onTap(pEl, () => { if (pTxt) XX.press('interact'); }, 'prompt');

// ---------------------------------------------------------------------------------------------------------------
// overlay canvas: floating damage numbers + world-space enemy bars
// ---------------------------------------------------------------------------------------------------------------
const g2 = cv.getContext('2d');
let cvW = 0, cvH = 0, cvDpr = 1, cvDirty = false;
function fitCanvas() {
  cvDpr = Math.min(window.devicePixelRatio || 1, 2); cvW = innerWidth; cvH = innerHeight;
  cv.width = Math.round(cvW * cvDpr); cv.height = Math.round(cvH * cvDpr); cvDirty = true;
}
fitCanvas(); addEventListener('resize', guard(fitCanvas, 'resize'));
const FT = []; for (let i = 0; i < TUNE.floatMax; i++) FT.push({ on: false, x: 0, y: 0, z: 0, text: '', color: '#fff', size: 1, t: 0, life: 1, dx: 0, crit: false, num: false });
let ftNext = 0, ftLive = 0;
function floatText(x, y, z, text, color, size, opts) {
  if (!(isFinite(x) && isFinite(y) && isFinite(z)) || text == null) return;
  const f = FT[ftNext]; ftNext = (ftNext + 1) % FT.length;
  if (!f.on) ftLive++;
  f.on = true; f.x = +x; f.y = +y; f.z = +z; f.text = String(text); f.color = color || '#fff6e2'; f.size = +size || 1;
  f.crit = f.text.charCodeAt(0) === 0x2726 || !!(opts && opts.crit);
  if (f.text.charCodeAt(0) === 0x2726) f.text = f.text.slice(1);
  f.num = /^[-+]?\d/.test(f.text);
  f.t = 0; f.life = TUNE.floatLife * (f.crit ? 1.3 : f.num ? 1 : 1.2); f.dx = (Math.random() - .5) * (f.num ? 34 : 8);
}
const FONTS = []; const fontOf = px => FONTS[px] || (FONTS[px] = '700 ' + px + 'px ' + SERIF);
const PRJ = { x: 0, y: 0, w: 0, on: false };
// [integration] text sprites: stroked canvas text is the most expensive thing the overlay does (name plates + damage numbers
// every frame), so each distinct (text, style) is rasterised once into a small canvas and blitted with drawImage afterwards.
const SPR = new Map(); let sprN = 0;
function textSprite(text, px, fill, stroke, lw, inner) {
  const key = text + '|' + px + '|' + fill + '|' + (inner ? 1 : 0);
  let sp = SPR.get(key); if (sp) { sp.use = sprN; return sp; }
  if (SPR.size > 260) { const cut = sprN - 600; for (const [k, v] of SPR) if (v.use < cut) SPR.delete(k); if (SPR.size > 400) SPR.clear(); }
  const d = Math.min(2, cvDpr || 1), c = D.createElement('canvas'), g = c.getContext('2d');
  g.font = fontOf(px); const tw = Math.ceil(g.measureText(text).width), pad = Math.ceil(lw) + 2, w = tw + pad * 2, hh = Math.ceil(px * 1.3) + pad * 2;
  c.width = Math.max(2, Math.ceil(w * d)); c.height = Math.max(2, Math.ceil(hh * d));
  g.setTransform(d, 0, 0, d, 0, 0); g.font = fontOf(px); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = lw; g.strokeStyle = stroke; g.strokeText(text, w / 2, hh / 2);
  if (inner) { g.lineWidth = 1.5; g.strokeStyle = inner; g.strokeText(text, w / 2, hh / 2); }
  g.fillStyle = fill; g.fillText(text, w / 2, hh / 2);
  sp = { c, w, h: hh, use: sprN }; SPR.set(key, sp); return sp;
}
const ghost = new WeakMap();
const ST_COL = { dot: '#e8604a', deb: '#a58be0', cc: '#7cc4ff', buf: '#ecd391' };
function drawBars(dt) {
  const list = XX.enemies; if (!list || !list.length) return 0;
  const R2 = TUNE.barRange * TUNE.barRange, tgt = XX.target ? XX.target() : null;
  let n = 0;
  for (let i = 0; i < list.length && n < TUNE.barMax; i++) {
    const e = list[i];
    if (!e || !e.alive || e.boss || !(e.hpMax > 0)) continue;
    const dx = e.x - P.x, dz = e.z - P.z, d2 = dx * dx + dz * dz;
    if (d2 > R2) continue;
    const isT = e === tgt, hurt = e.hp < e.hpMax;
    if (!(isT || hurt || e.aggro || e.elite || d2 < 196)) continue;
    XX.project(e.x, (e.y || 0) + (e.h || 1.6) + (e.air || 0) + .38, e.z, PRJ);
    if (!PRJ.on || PRJ.w <= .1) continue;
    const rk = e.rank | 0, sc = clamp(15 / PRJ.w, .55, 1.08), w = Math.round((rk >= 6 ? 92 : rk >= 3 || e.elite ? 76 : 54) * sc), hh = Math.max(3, Math.round((rk >= 5 ? 8 : e.elite ? 7 : 5) * sc));
    const x = Math.round(PRJ.x - w / 2), y = Math.round(PRJ.y - hh);
    const k = clamp(e.hp / e.hpMax, 0, 1);
    let gh = ghost.get(e); if (gh === undefined || gh < k) gh = k; else gh = Math.max(k, gh - dt * .55); ghost.set(e, gh);
    g2.fillStyle = 'rgba(14,10,6,.78)'; g2.fillRect(x - 1, y - 1, w + 2, hh + 2);
    if (gh > k) { g2.fillStyle = 'rgba(250,232,196,.85)'; g2.fillRect(x, y, Math.round(w * gh), hh); }
    g2.fillStyle = rk >= 7 ? '#ff4e42' : rk >= 6 ? '#e26cc4' : rk >= 5 ? '#b37dff' : e.elite ? '#e2b84c' : '#d9503a'; g2.fillRect(x, y, Math.round(w * k), hh);
    g2.fillStyle = 'rgba(255,255,255,.28)'; g2.fillRect(x, y, Math.round(w * k), 1);
    if (e.elite || isT || rk >= 3) { g2.fillStyle = isT ? '#fff3cf' : (e.rankCol || '#c9a352'); g2.fillRect(x - 2, y - 2, w + 4, 1); g2.fillRect(x - 2, y + hh + 1, w + 4, 1); }
    if (isT || e.elite || rk >= 3 || d2 < 400) {
      const px = Math.round(clamp((rk >= 6 ? 13.5 : 12.5) * sc, 10, 14));
      const nmCol = hardE(e) ? '#ff9c88' : (e.rankCol || (e.elite ? '#ffe7a6' : '#fff6e2'));
      const sp = textSprite(lvLabel(e), 13, nmCol, 'rgba(16,10,6,.85)', 3, null), k2 = px / 13;
      g2.drawImage(sp.c, Math.round(PRJ.x - sp.w * k2 / 2), Math.round(y - 5 - px * .36 - sp.h * k2 / 2), sp.w * k2, sp.h * k2);
    }
    const sts = e.statuses;
    if (sts && sts.length) {
      const m = Math.min(sts.length, 6); let sx = PRJ.x - (m - 1) * 4.5;
      for (let j = 0; j < m; j++) { const s = sts[j], cat = STAT_CAT[s.def && s.def.category] || 'deb'; g2.fillStyle = 'rgba(14,10,6,.8)'; g2.fillRect(sx - 3.5, y + hh + 3, 7, 7); g2.fillStyle = ST_COL[cat]; g2.fillRect(sx - 2.5, y + hh + 4, 5, 5); sx += 9; }
    }
    n++;
  }
  return n;
}
const lvCache = new WeakMap();
function zLv(z) { const R = XX.realm && XX.realm.ready && XX.realm.zoneText ? XX.realm : null; return R ? R.zoneText(z.lv[0], z.lv[1]) : z.lv[0] + '–' + z.lv[1] + ' 級'; }   // [realms] §8.3 zone ranges as realm labels
// [realms] §8.3: realm labels instead of the old global level — 「竹靈　後天 5 級」 (e.rl when the spawner set one, else the
// canonical label of e.p / e.lv), 野兔 / 木人樁 no level; red when the enemy is ≥ 0.7 P above the player
const RLB = () => XX.realm && XX.realm.ready && XX.realm.label ? XX.realm : null;
const eP = e => e.p != null ? +e.p || 1 : +e.lv || 1;
function lvTxt(e) { if (e.mundane || e.dummy) return ''; if (e.rl) return e.rl; const R = RLB(); return R ? R.label(eP(e)).text : (e.lv | 0) + ' 級'; }
function hardE(e) { if (e.mundane || e.dummy) return false; const R = RLB(); return R ? eP(e) >= (+PL.p || PL.lv || 1) + .7 : e.lv >= (PL.lv | 0) + 3; }
function lvLabel(e) {
  const t = lvTxt(e);
  const elTag = (!e.mundane && !e.dummy && e.element && e.element !== 'physical' && XX.wuxing && XX.wuxing.label) ? '[' + XX.wuxing.label(e.element) + ']' : '';
  let c = lvCache.get(e);
  if (!c || c.t !== t || c.n !== e.name || c.el !== elTag) {
    c = { t, n: e.name, el: elTag, s: elTag + (e.rival && e.title ? e.title + '・' : '') + (e.name || '') + (t ? '　' + t : '') };
    lvCache.set(e, c);
  }
  return c.s;
}   // [XX route] rivals: title line
function drawFloats(dt) {
  if (!ftLive) return 0;
  let n = 0;
  g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.lineJoin = 'round';
  for (let i = 0; i < FT.length; i++) {
    const f = FT[i]; if (!f.on) continue;
    f.t += dt; const k = f.t / f.life;
    if (k >= 1) { f.on = false; ftLive--; continue; }
    XX.project(f.x, f.y, f.z, PRJ);
    if (!PRJ.on || PRJ.w <= .1 || PRJ.w > 70) continue;
    const ds = clamp(13 / PRJ.w, .62, 1.12), e = 1 - (1 - k) * (1 - k);
    const pop = f.crit ? 1 + .75 * Math.max(0, 1 - k * 5) : 1 + .3 * Math.max(0, 1 - k * 7);
    const px = Math.round((f.crit ? 27 : f.num ? 18 : 15) * f.size * ds * pop);
    const x = PRJ.x + f.dx * e, y = PRJ.y - e * (f.crit ? 58 : 44) * ds;
    g2.globalAlpha = k < .68 ? 1 : 1 - (k - .68) / .32;
    const bp = f.crit ? 40 : f.num ? 24 : 18, sp = f.crit ? textSprite(f.text, bp, f.color, 'rgba(120,24,10,.92)', 8.8, '#fff6d0') : textSprite(f.text, bp, f.color, 'rgba(18,12,8,.88)', bp * .2, null);
    const k2 = (px < 8 ? 8 : px > 64 ? 64 : px) / bp;
    g2.drawImage(sp.c, x - sp.w * k2 / 2, y - sp.h * k2 / 2, sp.w * k2, sp.h * k2);
    if (f.crit) { g2.fillStyle = '#fff3c0'; const tw = px * f.text.length * .36; g2.fillRect(x - tw, y + px * .62, tw * 2, 2); }
    n++;
  }
  g2.globalAlpha = 1;
  return n;
}
function drawOverlay(dt, show) {
  if (!show) { if (cvDirty) { g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, 0, cv.width, cv.height); cvDirty = false; } return; }
  if (cvW !== innerWidth || cvH !== innerHeight) fitCanvas();
  g2.setTransform(cvDpr, 0, 0, cvDpr, 0, 0);
  if (cvDirty) g2.clearRect(0, 0, cvW, cvH);
  let n = 0;
  sprN++; n += drawBars(dt); n += drawFloats(dt);
  try { n += drawQuestMark(); } catch (e) { XX.logErr('hud.qmark', e); }
  cvDirty = n > 0;
}
// [XX town] quest world marker: gold ◆ with a soft halo over the target's head; edge-of-screen arrow when off screen
function drawQuestMark() {
  const t = XX.townLife; if (!t || !t.quest) return 0;
  const q = t.quest(); if (!q || q.hidden || !q.target || !isFinite(q.target.x)) return 0;
  const M = typeof VP !== 'undefined' ? VP : null; if (!M) return 0;
  const tg = q.target, x = tg.x, z = tg.z, y = (isFinite(tg.y) ? tg.y : P.y) + (tg.h || 2.45);
  const dist = Math.hypot(x - P.x, z - P.z); if (dist < 2.2) return 0;
  let w = M[3] * x + M[7] * y + M[11] * z + M[15], cx = M[0] * x + M[4] * y + M[8] * z + M[12], cy = M[1] * x + M[5] * y + M[9] * z + M[13];
  const r = XX.canvasRect(), now = performance.now(), gold = '#ecd391';
  const behind = w < .08; if (behind) { cx = -cx; cy = -cy; w = Math.max(.08, -w); }
  const nx = cx / w, ny = cy / w, on = !behind && nx > -.94 && nx < .94 && ny > -.9 && ny < .94;
  if (on) {
    const sx = r.left + (nx * .5 + .5) * r.width, sy = r.top + (.5 - ny * .5) * r.height + Math.sin(now / 380) * 3 - 4;
    const sc = clamp(16 / w, .62, 1.15), R = 9 * sc;
    const hg = g2.createRadialGradient(sx, sy, 0, sx, sy, R * 2.8); hg.addColorStop(0, 'rgba(255,236,170,.55)'); hg.addColorStop(1, 'rgba(255,236,170,0)');
    g2.fillStyle = hg; g2.beginPath(); g2.arc(sx, sy, R * 2.8, 0, 7); g2.fill();
    g2.beginPath(); g2.moveTo(sx, sy - R * 1.35); g2.lineTo(sx + R * .85, sy); g2.lineTo(sx, sy + R * 1.35); g2.lineTo(sx - R * .85, sy); g2.closePath();
    g2.fillStyle = gold; g2.fill(); g2.lineWidth = 1.6; g2.strokeStyle = 'rgba(60,36,10,.9)'; g2.stroke();
    g2.fillStyle = '#b23a2c'; g2.fillRect(sx - 1.6 * sc, sy - 1.6 * sc, 3.2 * sc, 3.2 * sc);
    if (dist > 12) { const sp = textSprite(Math.round(dist / 3.3) + ' 丈', 12, '#fff3cf', 'rgba(16,10,6,.85)', 3, null); g2.drawImage(sp.c, sx - sp.w / 2, sy + R * 1.5, sp.w, sp.h); }
    return 1;
  }
  // off screen: arrow on an inset ellipse pointing towards the target
  let dx = nx, dy = -ny; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  const hw = r.width / 2 - 46, hh = r.height / 2 - 46, k = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh);
  const ax = r.left + r.width / 2 + dx * k, ay = r.top + r.height / 2 + dy * k, a = Math.atan2(dy, dx);
  g2.save(); g2.translate(ax, ay); g2.rotate(a);
  g2.globalAlpha = .8 + .2 * Math.sin(now / 300);
  g2.beginPath(); g2.moveTo(15, 0); g2.lineTo(-6, -10); g2.lineTo(-1, 0); g2.lineTo(-6, 10); g2.closePath();
  g2.fillStyle = gold; g2.fill(); g2.lineWidth = 1.5; g2.strokeStyle = 'rgba(60,36,10,.9)'; g2.stroke();
  g2.restore(); g2.globalAlpha = 1;
  return 1;
}

// ---------------------------------------------------------------------------------------------------------------
// HUD: player frame, buffs, skill bar, target card, boss bar, stones, buttons
// ---------------------------------------------------------------------------------------------------------------
const pfEl = $('#xhPF'), pf = {
  rl: $('.rl', pfEl), sub: $('.sub', pfEl), lv: $('.lv', pfEl), nm: (() => { const e = h('div', 'nm', null); e.style.display = 'none'; $('.m', pfEl).insertBefore(e, $('.t', pfEl)); return e; })(),   // [XX hero]
  hpI: $('.hp i', pfEl), hpU: $('.hp u', pfEl), hpS: $('.hp s', pfEl), hpT: $('.hp span', pfEl),
  mpI: $('.mp i', pfEl), mpB: $('.mp b', pfEl), mpT: $('.mp span', pfEl), xpI: $('.xp i', pfEl), xpT: $('.xp em', pfEl),
  t2: $('.t2', pfEl), sp: $('.sp', pfEl), spI: $('.sp i', pfEl), spT: $('.sp span', pfEl)    // [realms] §8.1 other track + 靈力
}, pc = {};
const sbEl = $('#xhSB');
function updPF() {
  const hpM = Math.max(1, Math.round(PL.hpMax || 1)), hp = clamp(Math.ceil(PL.hp || 0), 0, hpM);
  if (hp !== pc.hp || hpM !== pc.hpM) {
    pc.hp = hp; pc.hpM = hpM; const k = hp / hpM; setScale(pf.hpI, k); setScale(pf.hpU, k); pf.hpT.textContent = hp + ' / ' + hpM;
    const low = k < .3 && hp > 0; if (low !== pc.low) { pc.low = low; pfEl.classList.toggle('low', low); }
  }
  const sh = Math.round(PL.shield || 0); if (sh !== pc.sh) { pc.sh = sh; setScale(pf.hpS, sh > 0 ? Math.min(1, sh / hpM) : 0); }
  const mpM = Math.max(1, Math.round(PL.mpMax || 1)), mp = clamp(Math.floor(PL.mp || 0), 0, mpM);
  if (mp !== pc.mp || mpM !== pc.mpM) { pc.mp = mp; pc.mpM = mpM; setScale(pf.mpI, mp / mpM); pf.mpT.textContent = mp + ' / ' + mpM; }
  const rn = resName(); if (rn !== pc.rn) { pc.rn = rn; pf.mpB.textContent = rn; const l = rn === '靈力'; pfEl.classList.toggle('ling', l); sbEl.classList.toggle('ling', l); }
  const lv = PL.rlv != null ? PL.rlv | 0 : PL.lv | 0, L = PL.rlv == null && XX.DB && XX.DB.level ? XX.DB.level(lv) : null, realm = PL.realm || (L && L.realm) || '凡人', sub = PL.sub || (L && L.sub) || '';   // [realms] level inside the realm
  if (lv !== pc.lv || realm !== pc.realm || sub !== pc.sub) { pc.lv = lv; pc.realm = realm; pc.sub = sub; pc.exp = -1; pf.rl.innerHTML = vert(realm); pf.sub.textContent = sub; pf.lv.textContent = lv + ' 級'; }
  { const nm = (PL.name || '') + ''; if (nm !== pc.nm) { pc.nm = nm; pf.nm.textContent = nm; pf.nm.style.display = nm ? '' : 'none'; } }   // [XX hero] created name above the realm row
  { const o = PL.realm2Text || ''; if (o !== pc.t2) { pc.t2 = o; pf.t2.textContent = o ? (PL.track === 'i' ? '武・' : '仙・') + o.replace(/武道|境|期/g, '') : ''; pf.t2.style.display = o ? '' : 'none'; } }   // [realms] §8.1
  { const sM = Math.round(PL.spMax || 0), sv = sM > 0 ? clamp(Math.floor(PL.sp || 0), 0, sM) : -1;
    if (sM !== pc.spM) { pc.spM = sM; pc.sv = -2; pf.sp.style.display = sM > 0 ? '' : 'none'; }
    if (sM > 0 && sv !== pc.sv) { pc.sv = sv; setScale(pf.spI, sv / sM); pf.spT.textContent = sv + ' / ' + sM; } }
  const ex = Math.floor(PL.exp || 0), exk = ex * 1e6 + (PL.expNeed | 0);     // [realms] the need moves with P (other track)
  if (exk !== pc.exp) {
    pc.exp = exk; let need = 0; try { need = PL.rlv != null ? +PL.expNeed || 0 : +C.expToNext(lv) || 0; } catch (e) { need = 0; }
    const mx = PL.rlv != null ? !!PL.expFull && ex >= need : XX.DB && XX.DB.maxLevel && lv >= XX.DB.maxLevel, k = mx || need <= 0 ? 1 : clamp(ex / need, 0, 1);
    setScale(pf.xpI, k); pf.xpT.textContent = mx ? '修為圓滿' : '修為 ' + (k * 100).toFixed(k < .1 ? 1 : 0) + '%';
  }
}
// buff / status chips (pooled)
const bfBox = $('#xhBuffs'), chips = [];
for (let i = 0; i < 12; i++) { const el = h('div', 'xh-bf', '<span></span><em></em><sup></sup>', bfBox); chips.push({ el, tx: el.children[0], em: el.children[1], sup: el.children[2], key: '', sec: '', st: '' }); }
let chipN = 0;
function setChip(pool, i, cls, key, ch, cat, t, stacks, title) {
  const c = pool[i]; if (!c) return;
  if (c.key !== key) { c.key = key; c.el.className = cls + ' on ' + cat; c.tx.textContent = ch; c.el.title = title || ''; c.sec = c.st = null; }
  const sec = t > 0 && t < 600 ? String(Math.ceil(t)) : ''; if (c.sec !== sec) { c.sec = sec; if (c.em) c.em.textContent = sec; }
  const st = stacks > 1 ? String(stacks) : ''; if (c.st !== st) { c.st = st; c.sup.textContent = st; }
}
function hideChips(pool, from, to, cls) { for (let i = from; i < to; i++) { const c = pool[i]; if (c && c.key) { c.key = ''; c.el.className = cls; } } }
function updBuffs() {
  let n = 0; const bs = PL.buffs, ss = PL.statuses;
  if (bs) for (let i = 0; i < bs.length && n < chips.length; i++) { const b = bs[i]; setChip(chips, n++, 'xh-bf', 'b' + b.id, b.sk ? glyphChar(b.sk) : (b.name || '益')[0], 'buf', b.t, 0, b.name); }
  if (ss) for (let i = 0; i < ss.length && n < chips.length; i++) { const s = ss[i]; setChip(chips, n++, 'xh-bf', 's' + s.id, (s.name || '?')[0], STAT_CAT[s.def && s.def.category] || 'deb', s.t, s.stacks, s.name); }
  const tl = XX.townLife, tb = tl && tl.buffList ? tl.buffList() : null;     // [XX town] 酒菜・清茶・土地庇佑・磨刀石
  if (tb) for (let i = 0; i < tb.length && n < chips.length; i++) { const b = tb[i]; setChip(chips, n++, 'xh-bf', 't' + b.id, b.ch, 'buf', b.t, 0, b.name + '　' + (b.desc || '')); }
  if (n < chipN) hideChips(chips, n, chipN, 'xh-bf'); chipN = n;
}
// skill bar
const SL = [];
function mkSlot(slot, cls) {
  const el = h('div', 'xh-sl ' + (cls || ''), '<div class="ic"></div><div class="cd"></div><div class="rg"></div><div class="tx"></div><div class="co"></div><div class="ky"></div>', sbEl);
  el.dataset.s = slot;
  const s = { slot, el, ic: el.children[0], cd: el.children[1], tx: el.children[3], co: el.children[4], ky: el.children[5], id: undefined, sk: null, q: 0, txt: '', cost: -1, poor: false, act: false, cast: false };
  shield(el);
  el.addEventListener('pointerdown', guard(e => {
    e.preventDefault();
    if (slot === 'dodge') XX.press('dodge'); else if (SLOT[slot].act) XX.press(SLOT[slot].act); else if (s.id) openModal('book');
    if (slot !== 'passive') pulse(el, 'hit');
  }, 'slot'));
  el.addEventListener('pointerenter', guard(e => { if (e.pointerType === 'mouse') { if (slot === 'pill') { let q = null; try { q = C.quickPillInfo && C.quickPillInfo(); } catch (er) { q = null; } if (q) showTipHTML(el, '<div class="n">' + esc(q.name) + '</div><div class="d">' + esc(q.pill.desc || '回復氣血') + '<br>至少回復三成氣血。每服一枚耗 ' + q.cost + ' 靈石，調息 ' + q.cdTotal + ' 秒。</div>'); } else if (slot === 'dodge') showTipHTML(el, '<div class="n">瞬步</div><div class="d">朝移動方向閃身，期間免疫一切傷害（無敵 0.34 秒）。空中亦可施展。</div>'); else { const id = PL.equipped && PL.equipped[slot]; if (id) showSkillTip(el, id); } } }, 'tip'));
  el.addEventListener('pointerleave', hideTip);
  return s;
}
const dg = mkSlot('dodge', 'dg'); dg.ic.textContent = '閃'; dg.ky.textContent = keyName('dodge');
h('div', 'sep', null, sbEl);
for (const slot of ['melee', 'ranged', 'buff']) { const s = mkSlot(slot); s.ky.textContent = keyName(slot); SL.push(s); }
h('div', 'sep', null, sbEl);
// passive skills now activate automatically on learn (no passive equip slot in UI)
const plS = mkSlot('pill', 'pl'); plS.ic.textContent = '丹'; plS.ky.textContent = keyName('pill'); plS.pid = null;
function setCd(s, left, total) {
  const f = total > 0 ? left / total : 0, q = f > 0 ? Math.min(100, Math.ceil(f * 100)) : 0;
  if (q !== s.q) { if (s.q > 0 && q === 0) pulse(s.el, 'rdy'); if ((q > 0) !== (s.q > 0)) s.el.classList.toggle('cdon', q > 0); s.q = q; s.cd.style.setProperty('--p', q + '%'); }
  const txt = left > .05 ? (left >= 9.95 ? String(Math.ceil(left)) : left.toFixed(1)) : '';
  if (txt !== s.txt) { s.txt = txt; s.tx.textContent = txt; }
}
function updSlots() {
  const eq = PL.equipped || {};
  for (let i = 0; i < SL.length; i++) {
    const s = SL[i], id = eq[s.slot] || null;
    if (id !== s.id) {
      s.id = id; s.sk = id && XX.DB && XX.DB.skill ? XX.DB.skill(id) : null;
      s.el.classList.toggle('emp', !s.sk); s.ic.style.backgroundImage = s.sk ? 'url(' + skillIcon(s.sk) + ')' : '';
      s.cost = -1; if (!s.sk) { setCd(s, 0, 0); s.co.textContent = ''; }
    }
    if (!s.sk || s.slot === 'passive' || !C.castState) continue;
    const st = C.castState(s.slot); if (!st || !st.id) continue;
    setCd(s, st.cdLeft, st.cdTotal);
    if (st.cost !== s.cost) { s.cost = st.cost; s.co.textContent = st.cost > 0 ? Math.round(st.cost) : ''; }
    const poor = !st.enough; if (poor !== s.poor) { s.poor = poor; s.el.classList.toggle('poor', poor); }
    const act = !!st.active; if (act !== s.act) { s.act = act; s.el.classList.toggle('act', act); }
    const ca = !!st.casting; if (ca !== s.cast) { s.cast = ca; s.el.classList.toggle('cast', ca); }
  }
  const dcd = typeof MOVE !== 'undefined' && MOVE.dodgeCd > 0 ? MOVE.dodgeCd : .6;
  setCd(dg, Math.max(0, P.dcd || 0), dcd);
  let q = null; try { q = C.quickPillInfo ? C.quickPillInfo() : null; } catch (e) { q = null; }
  const show = !!q; if (show !== plS.show) { plS.show = show; plS.el.style.display = show ? '' : 'none'; }
  if (q) {
    setCd(plS, q.cdLeft, q.cdTotal);
    const ck = q.carried ? '×' + q.carried : q.cost;           // [XX town] carried pills show the count instead of the 靈石 price
    if (ck !== plS.cost) { plS.cost = ck; plS.co.textContent = ck; }
    const poor = !q.enough; if (poor !== plS.poor) { plS.poor = poor; plS.el.classList.toggle('poor', poor); }
  }
}
const slotOf = name => SL.find(s => s.slot === name);
XX.on('skillCast', (sk, slot) => { const s = slotOf(slot); if (s) pulse(s.el, 'hit'); });
XX.on('castFail', slot => { const s = slot === 'pill' ? plS : slotOf(slot); if (s) pulse(s.el, 'deny'); });
XX.on('pillUsed', () => pulse(plS.el, 'hit'));
XX.on('dodge', () => pulse(dg.el, 'hit'));

// target card + boss bar
const tgEl = $('#xhTg'), tg = { cur: null, el: $('.el', tgEl), nm: $('.nm', tgEl), lv: $('.lv', tgEl), eli: $('.eli', tgEl), lk: $('.lk', tgEl), i: $('.xh-bar i', tgEl), u: $('.xh-bar u', tgEl), tx: $('.xh-bar span', tgEl), hp: -1, hard: null, st: [], stN: 0 };
const bsEl = $('#xhBoss'), bs = { cur: null, ti: $('.ti', bsEl), nm: $('.nm', bsEl), i: $('.xh-bar i', bsEl), u: $('.xh-bar u', bsEl), tx: $('.xh-bar span', bsEl), hp: -1, ph: 0, st: [], stN: 0, on: false };
function mkSt(box, arr) { for (let i = 0; i < 7; i++) { const el = h('div', 'xh-st', '<span></span><sup></sup>', box); arr.push({ el, tx: el.children[0], sup: el.children[1], em: null, key: '', sec: '', st: '' }); } }
mkSt($('.st', tgEl), tg.st); mkSt($('.st', bsEl), bs.st);
function updStatuses(o, e) {
  let n = 0; const ss = e.statuses;
  if (ss) for (let i = 0; i < ss.length && n < o.st.length; i++) { const s = ss[i]; setChip(o.st, n++, 'xh-st', s.id, (s.name || '?')[0], STAT_CAT[s.def && s.def.category] || 'deb', 0, s.stacks, s.name); }
  if (n < o.stN) hideChips(o.st, n, o.stN, 'xh-st'); o.stN = n;
}
let bossRef = null;
XX.on('bossStart', e => { bossRef = e; });
XX.on('bossEnd', () => { bossRef = null; });
XX.on('rivalBoss', e => { bossRef = e; });          // [XX route] the named rival (route.md §6.2)
XX.on('rivalBossEnd', () => { bossRef = null; });
XX.on('bossPhase', (e, ph) => { if (e) bossRef = e; pulse(bsEl, 'on'); bs.cur = undefined; void ph; });   // bs.cur reset: updTarget re-syncs the 'on' class (it could stick when start/phase/end all happen between two HUD updates)
function updTarget() {
  let b = bossRef; if (b && !b.alive) b = bossRef = null;
  if (!b && XX.enemySys) { const eb = XX.enemySys.boss; if (eb && eb.alive && eb.aggro) b = eb; }
  if (b !== bs.cur) {
    bs.cur = b; bs.hp = -1; bs.ph = -1;
    if (b) { bs.ti.textContent = b.title || '首領'; bs.nm.innerHTML = esc(b.name || '') + '<small>' + esc(lvTxt(b)) + '</small><span class="ph"><i></i><i></i><i></i></span>'; }
    bsEl.classList.toggle('on', !!b); tgEl.classList.toggle('low', !!b); mid.classList.toggle('boss', !!b);
  }
  if (b) {
    const hp = Math.ceil(b.hp); if (hp !== bs.hp) { bs.hp = hp; const k = clamp(b.hp / b.hpMax, 0, 1); setScale(bs.i, k); setScale(bs.u, k); bs.tx.textContent = fmt(hp) + ' / ' + fmt(b.hpMax); }
    const ph = b.phase | 0; if (ph !== bs.ph) { bs.ph = ph; const ps = bsEl.querySelectorAll('.ph i'); for (let i = 0; i < ps.length; i++) ps[i].classList.toggle('on', i < ph); }
    updStatuses(bs, b);
  }
  let t = XX.target ? XX.target() : null;
  if (t && (t === b || !(t.hpMax > 0) || t.alive === false)) t = null;
  if (t && b && !t.rival) t = null;        // [XX route AD13] one top-centre frame at a time: the boss bar hides an add's target frame
  if (t !== tg.cur) {
    tg.cur = t; tg.hp = -1; tg.hard = null;
    if (t) {
      tg.nm.textContent = t.name || '？'; { const lt = lvTxt(t); tg.lv.textContent = lt; tg.lv.style.display = lt ? '' : 'none'; } tg.eli.style.display = t.chip || t.elite ? '' : 'none'; tg.eli.textContent = t.chip || '精英';    // [XX route AD14] rivals carry their own chip (競者)
      const el = t.element && ELM[t.element]; tg.el.style.display = el ? '' : 'none'; if (el) { tg.el.textContent = el.n; tg.el.style.background = el.c; }
      tg.lv.style.background = hardE(t) ? '' : '#5d5448';
    }
    tgEl.classList.toggle('on', !!t);
  }
  if (t) {
    const hp = Math.ceil(t.hp); if (hp !== tg.hp) { tg.hp = hp; const k = clamp(t.hp / t.hpMax, 0, 1); setScale(tg.i, k); setScale(tg.u, k); tg.tx.textContent = fmt(hp) + ' / ' + fmt(t.hpMax); }
    const hard = XX.isHardLock ? XX.isHardLock() : false; if (hard !== tg.hard) { tg.hard = hard; tg.lk.textContent = hard ? '◆ 鎖定' : '◇ 自動'; }
    updStatuses(tg, t);
  }
}
// stones / zone / buttons
const stEl = $('#xhStone'), stTx = $('span', stEl), znEl = $('#xhZone'), btBox = $('#xhBtns'); let stV = -1, znV = null;
const BTN = {};
XX.keyMap.bag = XX.keyMap.bag || ['KeyI'];   // [XX town] 行囊
for (const [k, ch, act, ttl] of [['book', '技', 'skillBook', '技能書'], ['sheet', '人', 'sheet', '角色'], ['bag', '囊', 'bag', '行囊'], ['map', '圖', 'map', '輿圖'], ['pause', '☰', 'pause', '選單']].concat(TOUCH ? [['med', '坐', 'meditate', '打坐']] : [])) {
  const b = h('button', null, esc(ch) + '<i>' + esc(keyName(act)) + '</i>', btBox); b.type = 'button'; b.title = ttl + (keyName(act) ? '（' + keyName(act) + '）' : ''); b.setAttribute('aria-label', ttl);
  onTap(b, () => { if (k === 'med') XX.press('meditate'); else if (k === 'bag') openBag(); else openModal(k); }, 'btn'); BTN[k] = b;
}
shield(btBox); shield($('#xhMapW')); onTap($('#xhMapW'), () => openModal('map'), 'map');

// Consolidated top-left quick menu (hidden until clicking #xhPF)
const qmEl = $('#xhQuickMenu'), qmBadge = $('#xhMenuBadge'), pfCard = $('#xhPF'), talkBtn = $('#xhTalkBtn'), talkBtnTx = $('.tk-t', talkBtn);
const QM_BTNS = {};
const QM_ITEMS = [
  ['book',   '技', '技能書',   'K',   () => openModal('book')],
  ['sheet',  '人', '角色',     'B',   () => openModal('sheet')],
  ['bag',    '囊', '行囊',     'I',   () => openBag()],
  ['map',    '圖', '輿圖',     'M',   () => openModal('map')],
  ['craft',  '煉', '煉丹煉器', 'L',   () => { if (XX.craft && XX.craft.open) XX.craft.open(); }],
  ['farm',   '田', '靈田',     'G',   () => { if (XX.farm && XX.farm.open) XX.farm.open(); }],
  ['social', '社', '社交',     'O',   () => { if (XX.social && XX.social.open) XX.social.open(); }],
  ['mp',     '連', '連線',     '',    () => { if (XX.mp && XX.mp.open) XX.mp.open(); }],
  ['qz',     '州', '青州',     'N',   () => { if (XX.ch2World && XX.ch2World.openMap) XX.ch2World.openMap(); else openModal('map'); }],
  ['med',    '坐', '打坐',     'X',   () => XX.press('meditate')],
  ['mouse',  '鼠', '鼠標模式', '',    () => XX.press('mouseLook')],
  ['pause',  '☰', '暫歇設定', 'Esc', () => openModal('pause')]
];
function setQuickMenu(on) {
  const show = !!on && (XX.state === 'play' || XX.state === 'paused');
  if (show) { try { if (D.pointerLockElement && D.exitPointerLock) D.exitPointerLock(); } catch (e) { /* lock */ } }
  qmEl.classList.toggle('on', show);
  if (qmBadge) qmBadge.textContent = show ? '收合 ▴' : '選單 ▾';
}
for (const [id, ch, lbl, key, fn] of QM_ITEMS) {
  const b = h('button', null, '<b>' + esc(ch) + '</b><span>' + esc(lbl) + '</span>' + (key ? '<i>' + esc(key) + '</i>' : ''), qmEl);
  b.type = 'button'; b.dataset.qm = id;
  onTap(b, () => { setQuickMenu(false); fn(); }, 'qm.' + id);
  QM_BTNS[id] = b;
}
shield(pfCard); shield(qmEl);
onTap(pfCard, () => setQuickMenu(!qmEl.classList.contains('on')), 'pfToggle');
pfCard.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setQuickMenu(!qmEl.classList.contains('on')); } });
D.addEventListener('pointerdown', e => {
  if (!qmEl.classList.contains('on')) return;
  if (e.target && e.target.closest && (e.target.closest('#xhTL') || e.target.closest('#xhQuickMenu'))) return;
  setQuickMenu(false);
}, true);
shield(talkBtn);
{
  let lastTalk = 0;
  const doTalk = e => {
    const now = Date.now();
    if (now - lastTalk < 220) return;
    lastTalk = now;
    e.preventDefault(); e.stopPropagation();
    try { XX.press('interact'); } catch (er) { /* */ }
  };
  talkBtn.addEventListener('pointerdown', doTalk);
  talkBtn.addEventListener('click', doTalk);
}
function syncTalkBtn() {
  let cur = null;
  try { cur = XX.playerFx && XX.playerFx.currentInteractable && XX.playerFx.currentInteractable(); } catch (e) { cur = null; }
  const show = !!(cur && XX.state === 'play' && (TOUCH || D.body.classList.contains('touch')));
  talkBtn.classList.toggle('on', show);
  if (show && talkBtnTx) {
    const lbl = typeof cur.label === 'function' ? cur.label(cur) : (cur.label || '對話');
    talkBtnTx.textContent = String(lbl).replace(/^交談・|^查看/, '').slice(0, 6) || '對話';
  }
}

function updSlow() {
  const sv = Math.round(PL.stones || 0); if (sv !== stV) { if (stV >= 0 && sv > stV) pulse(stEl, 'pop'); stV = sv; stTx.textContent = fmt(sv); }
  const z = XX.zone, zn = z ? z.name : (XX.world && XX.world.name) || ''; if (zn !== znV) { znV = zn; znEl.textContent = zn; }
  const dotBook = (PL.skillPts | 0) > 0 && bookHasLearnable();
  const dotSheet = (PL.statPts | 0) > 0;
  let dotSocial = false;
  try { dotSocial = !!(XX.social && XX.social.inbox && XX.social.inbox().length > 0); } catch (e) { /* */ }
  BTN.book.classList.toggle('dot', dotBook);
  BTN.sheet.classList.toggle('dot', dotSheet);
  if (QM_BTNS.book) QM_BTNS.book.classList.toggle('dot', dotBook);
  if (QM_BTNS.sheet) QM_BTNS.sheet.classList.toggle('dot', dotSheet);
  if (QM_BTNS.social) QM_BTNS.social.classList.toggle('dot', dotSocial);
  if (QM_BTNS.mp) {
    const ms = XX.mp && XX.mp.state ? XX.mp.state() : null;
    const sp = $('span', QM_BTNS.mp);
    if (sp && ms) sp.textContent = ms.status === 'online' ? ('在線 ' + (ms.peerCount + 1)) : '連線';
  }
  if (qmBadge) qmBadge.classList.toggle('dot', dotBook || dotSheet || dotSocial);
  syncTalkBtn();
  try { updTown(); } catch (e) { XX.logErr('hud.town', e); }
}
// [XX town] coin chip (銅錢) + main-quest tracker, both driven by XX.townLife (absent = hidden)
const TLf = () => { const t = XX.townLife; return t && typeof t === 'object' && t.state ? t : null; };
const coEl = $('#xhCoin'), coTx = $('span', coEl), qtEl = $('#xhQuest'), qt = { b: $('#xhQuest b'), em: $('#xhQuest em'), i: $('#xhQuest i'), key: '', on: false, d: '' };
let coV = -1, coShowT = 0;
function updTown() {
  const t = TLf();
  if (!t) { if (coEl.classList.contains('on')) coEl.classList.remove('on'); if (qt.on) { qt.on = false; qtEl.classList.remove('on'); } return; }
  const cv0 = t.coins() | 0, now = performance.now();
  if (cv0 !== coV) { if (coV >= 0) { pulse(coEl, 'pop'); coShowT = now + 6000; } coV = cv0; coTx.textContent = fmt(cv0); }
  const showC = !!(t.showCoins && t.showCoins()) || now < coShowT; if (showC !== coEl.classList.contains('on')) coEl.classList.toggle('on', showC);
  const q = t.quest ? t.quest() : null, on = !!(q && !q.hidden && q.text);
  if (on !== qt.on) { qt.on = on; qtEl.classList.toggle('on', on); }
  if (!on) return;
  const key = q.stage + '|' + q.title + '|' + q.text;
  if (key !== qt.key) { const first = !!qt.key; qt.key = key; qt.b.textContent = q.title; qt.em.textContent = q.text; if (first) pulse(qtEl, 'pop'); }
  let d = '';
  if (q.target && isFinite(q.target.x)) { const m = Math.hypot(q.target.x - P.x, q.target.z - P.z), zh = m / 3.3; if (zh > 8) d = '約 ' + Math.round(zh) + ' 丈'; }
  if (d !== qt.d) { qt.d = d; qt.i.textContent = d; }
}
// [XX route] 千級天梯 step counter (route.md §6.2): top-centre scroll, Chinese numerals, 0-1000 bar with 10 landing ticks
const zhNum = n => {
  n = n | 0; if (n <= 0) return '零'; const dg = '零一二三四五六七八九', th = (n / 1000) | 0, hu = ((n % 1000) / 100) | 0, te = ((n % 100) / 10) | 0, on = n % 10;
  let s = ''; if (th) s += dg[th] + '千'; if (hu) s += dg[hu] + '百'; else if (th && (te || on)) s += '零';
  if (te) s += (te === 1 && !th && !hu ? '' : dg[te]) + '十'; else if ((th || hu) && on) s += s.endsWith('零') ? '' : '零';
  if (on) s += dg[on]; return s;
};
h('style', null, `#xhStep{position:absolute;left:50%;top:max(10px,env(safe-area-inset-top));transform:translate(-50%,-10px);min-width:236px;padding:7px 22px 9px;text-align:center;opacity:0;transition:opacity .45s,transform .45s;pointer-events:none;background:linear-gradient(180deg,rgba(26,18,10,.78),rgba(26,18,10,.6));border:1px solid rgba(201,163,82,.55);border-radius:3px;box-shadow:0 2px 10px rgba(0,0,0,.35);color:#fff6e2;text-shadow:0 1px 2px #000}
#xhStep.on{opacity:1;transform:translate(-50%,0)}
#xhStep b{display:block;font:700 15px/1.3 'Kaiti TC','STKaiti','KaiTi',serif;letter-spacing:.22em;text-indent:.22em;color:#ecd391}
#xhStep small{display:block;font:500 10.5px/1.2 serif;letter-spacing:.12em;color:rgba(255,246,226,.7);margin-top:1px}
#xhStep .bar{position:relative;height:4px;margin-top:5px;background:rgba(255,246,226,.16);border-radius:2px}
#xhStep .bar i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#9fc8b0,#ecd391);border-radius:2px;transform-origin:0 50%}
#xhStep .bar em{position:absolute;top:-2px;width:2px;height:8px;margin-left:-1px;background:rgba(255,246,226,.45)}
#xhStep .bar em.ok{background:#f0c75a;box-shadow:0 0 4px #f0c75a}
#xhBoss.on~#xhStep,#xhTg.on~#xhStep,#xhStep.hide{opacity:0!important}
#xhCards{position:fixed;inset:0;pointer-events:none;opacity:0;transition:opacity .6s;z-index:40}
#xhCards.on{opacity:1}
#xhCards::before,#xhCards::after{content:'';position:absolute;left:0;right:0;height:11vh;background:#050403}
#xhCards::before{top:0}#xhCards::after{bottom:0}
#xhCards div{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font:900 clamp(26px,4.6vw,54px)/1.3 'Kaiti TC','STKaiti','KaiTi',serif;letter-spacing:.32em;text-indent:.32em;color:#fff6e2;text-shadow:0 0 18px rgba(240,199,90,.65),0 2px 6px #000;white-space:nowrap;opacity:0;transition:opacity .7s}
#xhCards div.on{opacity:1}`, D.head);
const stpEl = h('div', null, '<b></b><small></small><div class="bar"><i></i></div>', root); stpEl.id = 'xhStep';
const stb = { b: $('b', stpEl), sm: $('small', stpEl), i: $('.bar i', stpEl), ticks: [], on: false, key: '', ck: '', n: 0 };
for (let k = 1; k <= 10; k++) { const e = h('em', null, null, $('.bar', stpEl)); e.style.left = (k * 10) + '%'; stb.ticks.push(e); }
function updStep() {
  if (++stb.n < 6) return; stb.n = 0;                          // ≤ 10 Hz
  const RL = XX.route && XX.route.life; let i = null; try { i = RL && RL.hud ? RL.hud() : null; } catch (e) { i = null; }
  const on = !!(i && i.on);
  if (on !== stb.on) { stb.on = on; stpEl.classList.toggle('on', on); }
  if (!on) return;
  const key = i.step + '|' + i.landing;
  if (key !== stb.key) { stb.key = key; stb.b.textContent = '千級天梯　' + (i.landing && i.step < 1000 ? i.landing : i.step >= 1000 ? '山門前' : '第' + zhNum(i.step) + '級'); stb.sm.textContent = i.step + ' / 1000'; stb.i.style.transform = 'scaleX(' + Math.min(1, i.step / 1000) + ')'; stb.i.style.width = '100%'; }
  const ck = i.cleared.map(b => b ? 1 : 0).join(''); if (ck !== stb.ck) { stb.ck = ck; for (let k = 0; k < 10; k++) stb.ticks[k].classList.toggle('ok', !!i.cleared[k]); }
}
// [XX route] ceremony cards (route.md §5.3 step 5): letterbox + calligraphy cards, 2.4 s each; Esc skips the cards (never the rewards)
const cdEl = h('div', null, '<div></div>', D.body); cdEl.id = 'xhCards';
const CD = { list: null, i: 0, done: null, tm: 0 };
function cardsEnd() { if (!CD.list) return; clearTimeout(CD.tm); CD.list = null; cdEl.classList.remove('on'); $('div', cdEl).classList.remove('on'); const f = CD.done; CD.done = null; if (f) { try { f(); } catch (e) { XX.logErr('hud.cards', e); } } }
function cardsStep() {
  const d = $('div', cdEl); if (!CD.list) return;
  if (CD.i >= CD.list.length) { cardsEnd(); return; }
  d.classList.remove('on'); setTimeout(guard(() => { if (!CD.list) return; d.textContent = CD.list[CD.i++]; d.classList.add('on'); CD.tm = setTimeout(guard(cardsStep, 'cards'), 2400); }, 'cards'), 380);
}
function cards(list, done) { if (CD.list) cardsEnd(); CD.list = (list || []).slice(); CD.i = 0; CD.done = done || null; cdEl.classList.add('on'); cardsStep(); return true; }
XX.on('escape', () => { if (CD.list) cardsEnd(); });
let learnCache = { key: '', v: false };
// [realms] §8.3 skill requirement = (realm, level) on its track (sk.req), not the old global level
function reqMet(sk) { const R = XX.realm && XX.realm.ready && XX.realm.meets ? XX.realm : null; return R && sk.req ? R.meets(sk.req) : (PL.lv | 0) >= sk.lv; }
const reqTxt = sk => sk.req && sk.req.text ? sk.req.text : '';
function bookHasLearnable() {
  const key = (PL.lv | 0) + ':' + (PL.realmText || '') + ':' + (PL.realm2Text || '') + ':' + (PL.skillPts | 0) + ':' + Object.keys(PL.learned || {}).length;
  if (learnCache.key === key) return learnCache.v;
  let v = false; try { if (XX.DB && C.canLearn) for (const sk of XX.DB.skills) { if (reqMet(sk) && !PL.learned[sk.id] && C.canLearn(sk.id).ok) { v = true; break; } } } catch (e) { v = false; }
  learnCache = { key, v }; return v;
}

// ---------------------------------------------------------------------------------------------------------------
// tooltips + skill number formatting (shared with the skill book)
// ---------------------------------------------------------------------------------------------------------------
function placeTip(anchor) {
  const r = anchor.getBoundingClientRect(), tw = tip.offsetWidth || 290, th = tip.offsetHeight || 120;
  const x = clamp(r.left + r.width / 2 - tw / 2, 8, Math.max(8, innerWidth - tw - 8));
  let y = r.top - th - 14; if (y < 8) y = Math.min(innerHeight - th - 8, r.bottom + 14);
  tip.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
}
function showTipHTML(anchor, html) { tip.innerHTML = html; placeTip(anchor); tip.classList.add('on'); }
function hideTip() { tip.classList.remove('on'); }
const kv = (k, v) => '<div class="xh-kv">' + esc(k) + '<b>' + v + '</b></div>';
function statName(id) { const s = XX.DB && XX.DB.stat && XX.DB.stat[id]; return s ? s.name : id; }
function skillKV(info, full) {
  const sk = info.skill, p = sk.params || {}, out = [];
  if (sk.slot === 'passive') out.push(kv('類型', '常駐被動'));
  if (info.cd > 0.01) out.push(kv('冷卻', num1(info.cd) + ' 秒'));
  if (info.cost > 0) out.push(kv('消耗', Math.round(info.cost) + ' ' + esc(info.resName || resName()) + (sk.resType === 'hp_and_mana' ? '＋氣血' : '')));
  if (info.castTime > 0.02) out.push(kv('施展', info.castTime.toFixed(2) + ' 秒' + (sk.canMove ? '（可移動）' : '')));
  if (info.range > 0) out.push(kv('距離', num1(info.range) + ' 米'));
  if (sk.shape && sk.shape !== 'none') {
    let s = SHAPE_N[sk.shape] || sk.shape; const ex = [];
    if (p.angle) ex.push(p.angle + '°'); if (p.radius) ex.push('半徑 ' + num1(p.radius) + ' 米'); if (p.width) ex.push('寬 ' + num1(p.width) + ' 米'); if (p.count) ex.push(p.count + ' 發'); if (p.pierce) ex.push('貫穿'); if (p.chain) ex.push('連鎖 ' + p.chain);
    if (full && ex.length) s += '（' + ex.join('・') + '）';
    out.push(kv('形態', esc(s)));
  }
  if (info.mult != null && sk.mult > 0) {
    out.push(kv('倍率', '×' + info.mult.toFixed(2) + (info.hits > 1 ? '　' + info.hits + ' 段' : '')));
    if (info.perHit > 0) out.push(kv('每段傷害', '約 ' + fmt(info.perHit)));
    const sc = sk.scaling || {}, ks = Object.keys(sc);
    if (full && ks.length) out.push(kv('加成', ks.map(k => esc(statName(k)) + ' ' + sc[k]).join('・')));
  }
  if (sk.status && XX.DB && XX.DB.status[sk.status]) {
    const ch = info.chance != null ? info.chance : sk.chance;
    out.push(kv(sk.slot === 'buff' ? '狀態' : '附加', esc(XX.DB.status[sk.status].name) + (sk.slot !== 'buff' && ch > 0 ? '　' + Math.round(ch * 100) + '%' : '') + (sk.stacks > 1 ? '　×' + sk.stacks : '')));
  }
  if (info.dur > 0) out.push(kv('持續', num1(info.dur) + ' 秒'));
  if (info.potency != null && Math.abs(info.potency - 1) > .001) out.push(kv('效果強度', '×' + info.potency.toFixed(2)));
  if (full && sk.sa > 0) out.push(kv('霸體', sk.sa + ' 級'));
  if (full && sk.kb > 0) out.push(kv('擊退', num1(sk.kb) + ' 米'));
  return out.join('');
}
function rankLine(sk) {
  const r = sk.rank || {}, a = [];
  if (r.dmg) a.push('倍率 +' + r.dmg); if (r.chance) a.push('機率 +' + Math.round(r.chance * 100) + '%'); if (r.potency) a.push('效果 +' + r.potency + '%'); if (r.stat) a.push('效果 +' + r.stat + '%');
  if (r.proc) a.push('觸發 +' + r.proc + '%'); if (r.dur) a.push('持續 +' + r.dur + ' 秒'); if (r.cd) a.push('冷卻 −' + r.cd + ' 秒'); if (r.cost) a.push('消耗 +' + r.cost);
  return a.join('、');
}
const RANK_N = ['', '一階', '二階', '三階', '四階', '圓滿'];
function showSkillTip(anchor, id) {
  let info = null; try { info = C.skillInfo && C.skillInfo(id); } catch (e) { info = null; }
  if (!info || !info.skill) return;
  const sk = info.skill, e = elm(sk.element);
  showTipHTML(anchor, '<div class="n">' + esc(info.title || sk.name) + '</div><div class="s"><span>' + SLOT[sk.slot].n + '</span><span style="background:' + e.c + ';color:#1d1712">' + esc(e.full) + '</span><span style="background:' + RAR[sk.rarityIdx] + ';color:#fff">' + esc(sk.rarity) + '</span><span>' + (RANK_N[info.rank] || '') + '</span></div>' +
    '<div class="d">' + esc(sk.desc) + '</div>' + skillKV(info, false));
}

// ---------------------------------------------------------------------------------------------------------------
// minimap + big map (static ink-wash layer built once, +x is drawn to the LEFT so that the map matches the view)
// ---------------------------------------------------------------------------------------------------------------
const MAP = { N: 1024, k: 1, layer: null, cv: $('#xhMap'), g: null, acc: 1, big: null };
const mX = x => MAP.N / 2 - x * MAP.k, mY = z => MAP.N / 2 - z * MAP.k;
const ZC = { safe: [63, 141, 120], wild: [150, 110, 50], scenic: [70, 130, 170], boss: [178, 58, 44], town: [176, 124, 62] };   // [XX town] warm ochre
function siteGlyph(g, s, sc) {
  const x = mX(s.x), y = mY(s.z);
  g.save(); g.translate(x, y); g.scale(sc, sc); g.lineWidth = 1.6; g.lineJoin = 'round';
  const ink = '#2a221a', cin = '#b23a2c';
  switch (s.kind) {
    case 'gate': g.strokeStyle = cin; g.lineWidth = 2; g.beginPath(); g.moveTo(-6, 6); g.lineTo(-6, -4); g.moveTo(6, 6); g.lineTo(6, -4); g.moveTo(-9, -4); g.lineTo(9, -4); g.moveTo(-7, -1); g.lineTo(7, -1); g.stroke(); break;
    case 'hall': g.fillStyle = ink; g.beginPath(); g.moveTo(-10, -1); g.lineTo(0, -8); g.lineTo(10, -1); g.closePath(); g.fill(); g.fillStyle = cin; g.fillRect(-7, -1, 14, 7); break;
    case 'pagoda': g.fillStyle = ink; for (let i = 0; i < 3; i++) { const w = 4 + i * 2.2, yy = -9 + i * 5; g.beginPath(); g.moveTo(-w - 2, yy + 3); g.lineTo(0, yy - 1); g.lineTo(w + 2, yy + 3); g.closePath(); g.fill(); } g.fillRect(-.8, -13, 1.6, 4); break;
    case 'pavilion': g.fillStyle = ink; g.beginPath(); g.moveTo(-7, -1); g.lineTo(0, -7); g.lineTo(7, -1); g.closePath(); g.fill(); g.strokeStyle = cin; g.beginPath(); g.moveTo(-4, -1); g.lineTo(-4, 5); g.moveTo(4, -1); g.lineTo(4, 5); g.stroke(); break;
    case 'tower': g.fillStyle = ink; g.fillRect(-3, -7, 6, 13); g.beginPath(); g.moveTo(-6, -7); g.lineTo(0, -13); g.lineTo(6, -7); g.closePath(); g.fill(); break;
    case 'altar': g.fillStyle = cin; g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 0); g.lineTo(0, 8); g.lineTo(-6, 0); g.closePath(); g.fill(); g.strokeStyle = '#fff3cf'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -5); g.lineTo(0, 5); g.stroke(); break;
    default: break;
  }
  g.restore();
}
const TOWN_SEAL = { home: '家', hall: '祠', dojo: '武', board: '鏢', inn: '客', smith: '鐵', clinic: '醫', shop: '貨', tea: '茶', pawn: '當', temple: '廟', ferry: '渡', gate: '坊' };
// [XX town] canals, basins, bridges and building footprints of 煙雨鎮 as vectors (the 4 m terrain raster is too coarse for 7 m canals)
function drawTownLayer(g) {
  const T = XX.world && XX.world.town; if (!T) return;
  const k = MAP.k, wc = 'rgb(118,168,176)';
  g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = wc; g.fillStyle = wc;
  for (const c of T.canals || []) { if (!c.pts || c.pts.length < 2) continue; g.lineWidth = Math.max(2, (c.hw || 3) * 2 * k); g.beginPath(); c.pts.forEach((q, i) => { const x = mX(q[0]), y = mY(q.length > 2 ? q[2] : q[1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke(); }
  for (const b of T.basins || []) { if (!(b.r > 0)) continue; g.beginPath(); g.arc(mX(b.x), mY(b.z), b.r * k, 0, 7); g.fill(); }
  for (const L of T.lots || []) {
    const f = [Math.sin(L.yaw || 0), Math.cos(L.yaw || 0)], rt = [f[1], -f[0]], hw = (L.w || 6) / 2, hd = (L.d || 6) / 2;
    g.beginPath();
    [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach((q, i) => { const x = L.x + rt[0] * hw * q[0] + f[0] * hd * q[1], z = L.z + rt[1] * hw * q[0] + f[1] * hd * q[1]; if (i) g.lineTo(mX(x), mY(z)); else g.moveTo(mX(x), mY(z)); });
    g.closePath(); g.fillStyle = 'rgba(64,60,58,.82)'; g.fill(); g.lineWidth = 1; g.strokeStyle = 'rgba(246,240,226,.9)'; g.stroke();
  }
  for (const b of T.bridges || []) { if (!b.a || !b.b) continue; g.lineCap = 'butt'; g.lineWidth = Math.max(2.5, (b.w || 3) * k); g.strokeStyle = '#8a6a44'; g.beginPath(); g.moveTo(mX(b.a[0]), mY(b.a[1])); g.lineTo(mX(b.b[0]), mY(b.b[1])); g.stroke(); g.lineWidth = 1; g.strokeStyle = '#f4ead2'; g.stroke(); g.lineCap = 'round'; }
}
function buildMapLayer() {
  const W = XX.world || {}, N = MAP.N; MAP.k = N / 1024;
  const L = D.createElement('canvas'); L.width = L.height = N; const g = L.getContext('2d');
  // terrain wash
  if (typeof hAt === 'function') {
    const n = 256, sm = D.createElement('canvas'); sm.width = sm.height = n; const sg = sm.getContext('2d'), img = sg.createImageData(n, n), d = img.data, st = 1024 / n;
    const cloudY = (W.cloudSea && W.cloudSea.y != null ? W.cloudSea.y : -12) + 1.5, hasW = typeof waterH === 'function';
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const wx = (n / 2 - i - .5) * st, wz = (n / 2 - j - .5) * st, hh = hAt(wx, wz), o = (j * n + i) * 4;
      if (!(hh > cloudY)) { d[o + 3] = 0; continue; }
      let r, gg, b;
      if (hh < .05 && hasW && waterH(wx, wz) > -5) { r = 118; gg = 168; b = 176; }
      else {
        const t = clamp((hh + 10) / 150, 0, 1), sl = clamp((hh - hAt(wx + 5, wz + 5)) * .035, -.3, .3);
        if (t < .4) { const k = t / .4; r = 206 - 66 * k; gg = 204 - 40 * k; b = 170 - 36 * k; } else { const k = (t - .4) / .6; r = 140 - 50 * k; gg = 164 - 68 * k; b = 134 - 42 * k; }
        const m = 1 + sl; r *= m; gg *= m; b *= m;
      }
      d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 235;
    }
    sg.putImageData(img, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(sm, 0, 0, N, N);
  }
  // zones
  for (const z of W.zones || []) {
    const c = ZC[z.kind] || ZC.wild;
    g.setLineDash([7, 6]); g.lineWidth = 1.6; g.strokeStyle = rgbs(c, .6); g.fillStyle = rgbs(c, .09);
    g.beginPath();
    if (z.r) g.arc(mX(z.x), mY(z.z), z.r * MAP.k, 0, 7); else if (z.x0 != null) g.rect(mX(z.x1), mY(z.z1), (z.x1 - z.x0) * MAP.k, (z.z1 - z.z0) * MAP.k);
    g.fill(); g.stroke();
  }
  g.setLineDash([]);
  // paths
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const p of W.paths || []) {
    if (!p.pts || p.pts.length < 2) continue;
    g.beginPath(); for (let i = 0; i < p.pts.length; i++) { const q = p.pts[i]; if (i) g.lineTo(mX(q[0]), mY(q[2])); else g.moveTo(mX(q[0]), mY(q[2])); }
    g.lineWidth = Math.max(2.4, (p.w || 4) * .42 * MAP.k); g.strokeStyle = 'rgba(250,244,228,.9)'; g.stroke();
    g.lineWidth = 1; g.strokeStyle = 'rgba(80,60,34,.75)'; if (p.stairs) g.setLineDash([2, 3]); g.stroke(); g.setLineDash([]);
  }
  try { drawTownLayer(g); } catch (e) { XX.logErr('hud.townLayer', e); }
  for (const s of W.sites || []) {
    if (s.kind === 'bridge' && s.a && s.b) { g.lineWidth = 4; g.strokeStyle = '#7a5a34'; g.beginPath(); g.moveTo(mX(s.a[0]), mY(s.a[2])); g.lineTo(mX(s.b[0]), mY(s.b[2])); g.stroke(); g.lineWidth = 1.4; g.strokeStyle = '#f4ead2'; g.stroke(); }
    else siteGlyph(g, s, 1.15);
  }
  MAP.layer = L;
}
function drawMini() {
  const c = MAP.cv, css = c.clientWidth || 132, dpr = Math.min(window.devicePixelRatio || 1, 2), px = Math.round(css * dpr);
  if (c.width !== px) { c.width = c.height = px; }
  const g = MAP.g || (MAP.g = c.getContext('2d')), R = TUNE.mapRange, s = px / (2 * R), h2 = px / 2;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#e4dcc8'; g.fillRect(0, 0, px, px);
  if (MAP.layer) g.drawImage(MAP.layer, mX(P.x) - R * MAP.k, mY(P.z) - R * MAP.k, 2 * R * MAP.k, 2 * R * MAP.k, 0, 0, px, px);
  const list = XX.enemies;
  if (list) for (let i = 0; i < list.length; i++) {
    const e = list[i]; if (!e || !e.alive || e.noMap) continue;
    const dx = e.x - P.x, dz = e.z - P.z; if (dx * dx + dz * dz > R * R) continue;
    const x = h2 - dx * s, y = h2 - dz * s, r = (e.boss ? 4.6 : e.elite ? 3.3 : 2.4) * dpr;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = e.boss ? '#7a1a10' : e.elite ? '#c9962c' : e.aggro ? '#d43a2a' : 'rgba(150,60,46,.8)'; g.fill();
    if (e.boss || e.elite) { g.lineWidth = dpr; g.strokeStyle = '#fff3cf'; g.stroke(); }
  }
  // rim pointers to the sect and the boss arena
  const W = XX.world || {}, pts = MAP.pts || (MAP.pts = [{ x: 0, z: 0, c: '#3f8d78' }].concat((W.zones || []).filter(z => z.kind === 'boss').map(z => ({ x: z.x, z: z.z, c: '#b23a2c' }))));
  for (const q of pts) {
    const dx = q.x - P.x, dz = q.z - P.z, d = Math.hypot(dx, dz); if (d < R * .96) continue;
    const ux = -dx / d, uy = -dz / d, x = h2 + ux * (h2 - 7 * dpr), y = h2 + uy * (h2 - 7 * dpr);
    g.save(); g.translate(x, y); g.rotate(Math.atan2(uy, ux)); g.beginPath(); g.moveTo(5 * dpr, 0); g.lineTo(-3 * dpr, -4 * dpr); g.lineTo(-3 * dpr, 4 * dpr); g.closePath(); g.fillStyle = q.c; g.fill(); g.lineWidth = dpr; g.strokeStyle = '#fff6e2'; g.stroke(); g.restore();
  }
  // [XX town] quest target + rumour places: pin inside the range, rim pointer outside
  const tl = XX.townLife, mk = tl && tl.markers ? tl.markers() : null;
  if (mk) for (let i = mk.length - 1; i >= 0; i--) {
    const m = mk[i], dx = m.x - P.x, dz = m.z - P.z, d = Math.hypot(dx, dz), qk = m.kind === 'quest', col = qk ? '#e2b84c' : '#3f8d78';
    if (d < R * .9) {
      const x = h2 - dx * s, y = h2 - dz * s, rr = (qk ? 5.2 : 3.6) * dpr;
      g.beginPath(); g.moveTo(x, y - rr * 1.3); g.lineTo(x + rr, y); g.lineTo(x, y + rr * 1.3); g.lineTo(x - rr, y); g.closePath();
      g.fillStyle = col; g.fill(); g.lineWidth = 1.2 * dpr; g.strokeStyle = '#2a1d08'; g.stroke();
    } else {
      const ux = -dx / d, uy = -dz / d, x = h2 + ux * (h2 - 7 * dpr), y = h2 + uy * (h2 - 7 * dpr), k2 = qk ? 1.25 : .9;
      g.save(); g.translate(x, y); g.rotate(Math.atan2(uy, ux)); g.beginPath(); g.moveTo(5 * dpr * k2, 0); g.lineTo(-3 * dpr * k2, -4 * dpr * k2); g.lineTo(-3 * dpr * k2, 4 * dpr * k2); g.closePath(); g.fillStyle = col; g.fill(); g.lineWidth = dpr; g.strokeStyle = '#fff6e2'; g.stroke(); g.restore();
    }
  }
  // camera cone + player arrow
  const cy = S.cam.yaw;
  g.save(); g.translate(h2, h2); g.rotate(-cy);
  const cg = g.createRadialGradient(0, 0, 0, 0, 0, 40 * dpr); cg.addColorStop(0, 'rgba(255,255,255,.55)'); cg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = cg; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 40 * dpr, -Math.PI / 2 - .55, -Math.PI / 2 + .55); g.closePath(); g.fill(); g.restore();
  g.save(); g.translate(h2, h2); g.rotate(-P.yaw); g.beginPath(); g.moveTo(0, -7.5 * dpr); g.lineTo(5 * dpr, 5.5 * dpr); g.lineTo(0, 2.5 * dpr); g.lineTo(-5 * dpr, 5.5 * dpr); g.closePath();
  g.fillStyle = '#b23a2c'; g.fill(); g.lineWidth = 1.4 * dpr; g.strokeStyle = '#fff6e2'; g.stroke(); g.restore();
  const vg = g.createRadialGradient(h2, h2, h2 * .72, h2, h2, h2); vg.addColorStop(0, 'rgba(60,40,16,0)'); vg.addColorStop(1, 'rgba(60,40,16,.42)'); g.fillStyle = vg; g.fillRect(0, 0, px, px);
}
function drawBigMap() {
  const c = MAP.big; if (!c) return;
  const css = c.clientWidth || 480, dpr = Math.min(window.devicePixelRatio || 1, 2), px = Math.round(css * dpr);
  if (c.width !== px) c.width = c.height = px;
  // [XX town] centred a little south and widened so the 煙雨鎮 shelf (z −196…−378) fits with the whole mountain
  const g = c.getContext('2d'), E = (XX.world && XX.world.town) ? 336 : 292, CZ = (XX.world && XX.world.town) ? -40 : 0, s = px / (2 * E), W = XX.world || {}, used = [];
  const X = x => px / 2 - x * s, Y = z => px / 2 - (z - CZ) * s;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, px, px);
  if (MAP.layer) g.drawImage(MAP.layer, mX(E), mY(CZ + E), 2 * E * MAP.k, 2 * E * MAP.k, 0, 0, px, px);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const label = (t, x, y, f, col, sw, opt) => {
    g.font = f; const hw = g.measureText(t).width / 2 + 3 * dpr, hh = 8 * dpr;
    if (opt) for (const u of used) if (Math.abs(u[0] - x) < u[2] + hw && Math.abs(u[1] - y) < u[3] + hh) return false;
    used.push([x, y, hw, hh]); g.lineWidth = sw || 3 * dpr; g.strokeStyle = 'rgba(246,239,222,.92)'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); return true;
  };
  for (const z of W.zones || []) {
    const zx = z.r ? z.x : (z.x0 + z.x1) / 2, zz = z.r ? z.z : (z.z0 + z.z1) / 2, c3 = ZC[z.kind] || ZC.wild, off = z.r ? -Math.min(z.r * .55, 30) * s : 0;
    label(z.name, X(zx), Y(zz) + off, '900 ' + Math.round(15 * dpr) + 'px ' + KAI, rgbs(mix(c3, [20, 14, 10], .45)));
    if (!z.safe && z.lv) label(zLv(z), X(zx), Y(zz) + off + 15 * dpr, '600 ' + Math.round(10 * dpr) + 'px ' + SERIF, '#7a5a34', 2.5 * dpr);
  }
  for (const st of W.sites || []) { if (!st.name || /stairs|lanternPath/.test(st.kind)) continue; label(st.name, X(st.x), Y(st.z) + 13 * dpr, '600 ' + Math.round(10.5 * dpr) + 'px ' + SERIF, '#4a3f33', 2.5 * dpr, true); }
  // [XX town] site seals (家 祠 武 鏢 客 鐵 醫 貨 茶 當 廟 渡 坊), rumour pins, quest pin
  const WT = W.town;
  if (WT && WT.sites) for (const st of WT.sites) {
    const ch = TOWN_SEAL[st.id]; if (!ch) continue;
    const sx = X(st.x), sy = Y(st.z), q = 6.5 * dpr;
    g.fillStyle = '#b23a2c'; g.fillRect(sx - q, sy - q, q * 2, q * 2); g.lineWidth = dpr; g.strokeStyle = 'rgba(255,240,210,.85)'; g.strokeRect(sx - q + 1.5 * dpr, sy - q + 1.5 * dpr, q * 2 - 3 * dpr, q * 2 - 3 * dpr);
    g.font = '900 ' + Math.round(9.5 * dpr) + 'px ' + KAI; g.fillStyle = '#fff3da'; g.fillText(ch, sx, sy + .5 * dpr);
  }
  const tl = XX.townLife, mk = tl && tl.markers ? tl.markers() : null;
  if (mk) for (let i = mk.length - 1; i >= 0; i--) {
    const m = mk[i], qk = m.kind === 'quest', mx = X(m.x), my = Y(m.z), rr = (qk ? 7 : 5) * dpr;
    g.beginPath(); g.moveTo(mx, my - rr * 1.35); g.lineTo(mx + rr, my); g.lineTo(mx, my + rr * 1.35); g.lineTo(mx - rr, my); g.closePath();
    g.fillStyle = qk ? '#e2b84c' : '#3f8d78'; g.fill(); g.lineWidth = 1.4 * dpr; g.strokeStyle = '#2a1d08'; g.stroke();
    if (m.name) label(m.name, mx, my - rr * 1.35 - 9 * dpr, '700 ' + Math.round(11 * dpr) + 'px ' + SERIF, qk ? '#7a5a1c' : '#2d6a5a', 2.5 * dpr);
  }
  const b = XX.enemySys && XX.enemySys.boss; if (b && b.alive) { g.beginPath(); g.arc(X(b.x), Y(b.z), 5 * dpr, 0, 7); g.fillStyle = '#7a1a10'; g.fill(); g.lineWidth = 1.5 * dpr; g.strokeStyle = '#fff3cf'; g.stroke(); }
  const x = X(P.x), y = Y(P.z);
  g.beginPath(); g.arc(x, y, 13 * dpr, 0, 7); g.strokeStyle = 'rgba(178,58,44,.55)'; g.lineWidth = 2 * dpr; g.stroke();
  g.save(); g.translate(x, y); g.rotate(-P.yaw); g.beginPath(); g.moveTo(0, -9 * dpr); g.lineTo(6 * dpr, 6.5 * dpr); g.lineTo(0, 3 * dpr); g.lineTo(-6 * dpr, 6.5 * dpr); g.closePath(); g.fillStyle = '#b23a2c'; g.fill(); g.lineWidth = 1.6 * dpr; g.strokeStyle = '#fff6e2'; g.stroke(); g.restore();
  g.save(); g.translate(px - 34 * dpr, 40 * dpr); g.fillStyle = '#b23a2c'; g.beginPath(); g.moveTo(0, -20 * dpr); g.lineTo(6 * dpr, 0); g.lineTo(-6 * dpr, 0); g.closePath(); g.fill(); g.fillStyle = '#4a3f33'; g.beginPath(); g.moveTo(0, 18 * dpr); g.lineTo(6 * dpr, 0); g.lineTo(-6 * dpr, 0); g.closePath(); g.fill(); g.restore();
  label('北', px - 34 * dpr, 12 * dpr, '900 ' + Math.round(13 * dpr) + 'px ' + KAI, '#b23a2c');
}

// ---------------------------------------------------------------------------------------------------------------
// modal manager, confirm box, quality / sound controls
// ---------------------------------------------------------------------------------------------------------------
const mEl = h('div', null, null, D.body); mEl.id = 'xhM';
const oEl = h('div', null, null, D.body); oEl.id = 'xhOver';
shield(mEl); shield(oEl);
const M = { cur: null, over: null, panels: {} };
function panel(id, html, parent) { const p = h('div', 'xh-panel xh-paper', html, parent || mEl); p.id = id; p.addEventListener('click', e => { e.stopPropagation(); const a = D.activeElement; if (a && a.tagName === 'BUTTON') a.blur(); }); return p; }
function openModal(name) {
  if (!M.panels[name]) return false;
  // [integration] 'help' lives in the over-layer (title / pause open it there); XX.ui.open('help') from play goes through pause
  if (M.panels[name].el.parentNode === oEl) { if (name === 'confirm') return false; if (XX.state === 'play' && !M.cur) openModal('pause'); if (XX.state !== 'paused' && XX.state !== 'title') return false; openOver(name); return true; }
  if (M.cur === name) { closeModal(); return false; }
  if (XX.state !== 'play' && XX.state !== 'paused') return false;
  hideTip();
  if (M.cur) M.panels[M.cur].el.classList.remove('on');
  M.cur = name; const p = M.panels[name];
  try { p.open && p.open(); } catch (e) { XX.logErr('hud.open.' + name, e); }
  p.el.classList.add('on'); mEl.classList.add('on'); D.body.classList.add('xh-modal');
  if (XX.state === 'play') XX.setState('paused');
  if (name === 'book' || name === 'sheet') hintFlag.book = true;
  return true;
}
function closeModal(keepState) {
  if (!M.cur) return;
  const p = M.panels[M.cur]; p.el.classList.remove('on'); try { p.close && p.close(); } catch (e) { XX.logErr('hud.close', e); }
  M.cur = null; mEl.classList.remove('on'); D.body.classList.remove('xh-modal'); hideTip();
  if (!keepState && XX.state === 'paused') XX.setState('play');
}
mEl.addEventListener('click', guard(() => closeModal(), 'backdrop'));
function openOver(name) { closeOver(); const p = M.panels[name]; if (!p) return; M.over = name; try { p.open && p.open(); } catch (e) { XX.logErr('hud.over', e); } p.el.classList.add('on'); oEl.classList.add('on'); }
function closeOver() { if (!M.over) return; M.panels[M.over].el.classList.remove('on'); M.over = null; oEl.classList.remove('on'); }
oEl.addEventListener('click', guard(closeOver, 'over'));
let confirmCb = null;
const cfEl = panel('xhConfirm', '<div class="msg"></div><div class="bt"><button type="button" class="xh-btn pri" data-a="y"></button><button type="button" class="xh-btn" data-a="n">再想想</button></div>', oEl);
M.panels.confirm = { el: cfEl };
onTap($('[data-a=y]', cfEl), () => { const f = confirmCb; confirmCb = null; closeOver(); if (f) f(); }, 'confirmY');
onTap($('[data-a=n]', cfEl), () => { confirmCb = null; closeOver(); }, 'confirmN');
function confirmBox(msg, yes, cb) { $('.msg', cfEl).textContent = msg; $('[data-a=y]', cfEl).textContent = yes || '確定'; openOver('confirm'); confirmCb = cb; }
// [perf] 畫質 自動 = the boot tier with the engine's governor free to move (including a tier change, where the engine
// supports it); 動態解析度 = the engine auto-quality ladder (resolution / reflection) on or off. Both persisted.
const QN = [['auto', '自動'], ['low', '低'], ['med', '中'], ['high', '高'], ['ultra', '極']], segs = [];
const QLBL = { low: '低', med: '中', high: '高', ultra: '極' };
let bootQ = 'med';
try { if (typeof qName === 'string') bootQ = qName; } catch (e) { /* engine */ }
function engQ() { try { return typeof qName === 'string' ? qName : 'med'; } catch (e) { return 'med'; } }
function curQ() { return SET.quality === 'auto' ? 'auto' : engQ(); }
function dynResOn() {
  try { if (typeof XX.autoState === 'function') { const a = XX.autoState(); if (a && typeof a.on === 'boolean') return a.on; if (a && typeof a.mode === 'string') return a.mode !== 'off'; } } catch (e) { /* api */ }
  try { return !!AQ.on; } catch (e) { return SET.dynRes !== false; }
}
function applyDynRes(on) {
  try {
    if (typeof XX.setAuto === 'function') { XX.setAuto(on ? 'auto' : 'off'); return; }
    AQ.on = !!on; if (!on && typeof aqApply === 'function') aqApply(0);
    try { const cb = D.getElementById('cAuto'); if (cb) cb.checked = !!on; } catch (e) { /* dev panel */ }
  } catch (e) { XX.logErr('hud.dynRes', e); }
}
// 算繪解析度: 自動 = the governor / rung decides; a fixed value pins the render scale (engine XX.setRenderScale, if present)
const RSN = [['auto', '自動'], [1, '100%'], [.85, '85%'], [.7, '70%'], [.5, '50%']];
function applyRScale(v) { try { if (typeof XX.setRenderScale === 'function') XX.setRenderScale(v === 'auto' || v == null ? null : +v); } catch (e) { XX.logErr('hud.rscale', e); } }
function setRScale(v) { SET.rscale = v === 'auto' ? null : +v; applyRScale(SET.rscale); saveSet(); updQInfo(); }
// 升頻 (FSR 1.0 spatial upscaling, engine XX.fsr): 關 / 品質 77% / 平衡 67% / 效能 50% of the output resolution; persisted in SET.fsr
const FSN = [['off', '關'], ['quality', '品質'], ['balanced', '平衡'], ['perf', '效能']], FSL = { quality: '品質', balanced: '平衡', perf: '效能' };
function curF() { try { const f = XX.fsr; if (f) { if (f.state().bad) return 'off'; return f.get(); } } catch (e) { /* api */ } return FSN.some(function (o) { return o[0] === SET.fsr; }) ? SET.fsr : 'off'; }
function applyF(v) { try { if (XX.fsr && XX.fsr.set) XX.fsr.set(v || 'off'); } catch (e) { XX.logErr('hud.fsr', e); } }
function setF(v) { SET.fsr = v === 'off' ? null : v; applyF(v); saveSet(); updQInfo(); }
function setDynRes(on) { SET.dynRes = !!on; applyDynRes(!!on); saveSet(); updQInfo(); }
function applyQ(v) {
  if (v === 'auto') {
    XX.qualityAuto = true;
    if (engQ() !== bootQ) XX.setQuality(bootQ);
    if (SET.dynRes === false) { SET.dynRes = true; }
    applyDynRes(true);
    try { if (typeof XX.setAuto === 'function') XX.setAuto('auto'); } catch (e) { /* api */ }
  } else { XX.qualityAuto = false; if (engQ() !== v) XX.setQuality(v); }
}
// one grey line under the quality rows, refreshed at most once per second while a settings panel is visible
function qInfoText() {
  let tier = engQ(), scale = null, refl = null;
  try {
    if (typeof XX.autoState === 'function') {
      const a = XX.autoState() || {};
      if (typeof a.quality === 'string') tier = a.quality; else if (typeof a.tier === 'string') tier = a.tier;
      if (isFinite(a.scale)) scale = +a.scale;
      if (a.refl != null) refl = a.refl; else if (a.reflDiv != null) refl = a.reflDiv;
    } else if (typeof AQ === 'object' && typeof AQ_LV === 'object') {
      const lv = AQ_LV[AQ.on ? AQ.lvl : 0] || {}; scale = lv.scale; refl = lv.reflDiv;
    }
  } catch (e) { /* api */ }
  let t = '目前：' + (QLBL[tier] || tier);
  try { const f = XX.fsr && XX.fsr.state(); if (f && f.on) return t + ' · 升頻 ' + (FSL[f.mode] || f.mode) + ' ' + f.w + '×' + f.h + '→' + f.ow + '×' + f.oh; else if (f && f.bad) t += ' · 升頻不可用'; } catch (e) { /* api */ }   // one short line while upscaling (the 解析度/倒影 tail wrapped over the next row)
  try { if (XX.atmo?.isHDR?.()) t += ' · HDR'; if (XX.gpuFx && XX.gpuFx.status().backend === 'WebGPU') t += ' · WebGPU 粒子'; } catch (e) { /* api */ }   // only on the non-upscaled line (one row high)
  if (scale != null) t += ' · 解析度 ' + Math.round(scale * 100) + '%';
  if (refl != null) t += ' · 倒影 ' + (typeof refl === 'number' ? (refl > 0 ? '1/' + refl : '關') : refl);
  return t;
}
const qInfos = [];
function updQInfo() { try { if (!qInfos.length) return; const t = qInfoText(); for (const e of qInfos) if (e.textContent !== t) e.textContent = t; } catch (e) { /* never throw */ } }
function mkSeg(parent, items, get, set) {
  const el = h('div', 'xh-seg', null, parent), bs2 = [];
  for (const [v, n] of items) { const b = h('button', null, esc(n), el); b.type = 'button'; onTap(b, () => { set(v); syncSegs(); }, 'seg'); bs2.push([b, v]); }
  const o = { sync() { const c = get(); for (const [b, v] of bs2) b.classList.toggle('on', v === c); } }; segs.push(o); o.sync(); return el;
}
function syncSegs() { for (const s of segs) s.sync(); }
function setQ(v) { try { applyQ(v); SET.quality = v; saveSet(); updQInfo(); } catch (e) { XX.logErr('hud.quality', e); } }
function setSfx(on) { SET.sfx = !!on; try { S.sfx = !!on; } catch (e) { /* engine */ } saveSet(); }
const pfSet = k => { try { return !!(XX.playerFx && XX.playerFx.settings && XX.playerFx.settings[k]); } catch (e) { return false; } };
const pfPut = (k, v) => { try { if (XX.playerFx && XX.playerFx.setSetting) XX.playerFx.setSetting(k, v); } catch (e) { XX.logErr('hud.pset', e); } };
const ONOFF = [[true, '開'], [false, '關']];

// ---------------------------------------------------------------------------------------------------------------
// title screen
// ---------------------------------------------------------------------------------------------------------------
const tEl = h('div', null, '<div class="veil"></div><div class="name">' + vert('雲夢仙途') + '</div><div class="sub">' + vert('一劍凌雲海　千山入夢來') + '<span class="xh-seal">仙</span></div>' +
  '<div class="menu">' +
    '<div class="xh-modebox">' +
      '<div class="xh-modes"><button type="button" class="xh-mbtn" data-mode="single">單機修行</button><button type="button" class="xh-mbtn" data-mode="mmog">官方 MMOG</button></div>' +
      '<div id="xhMmoCfg">' +
        '<div class="xh-mmorow"><input id="xhMmoName" placeholder="唯一道號 ID (2~16字)" maxlength="16"><select id="xhMmoRoom"><option value="global">青雲主頻</option><option value="yunmeng">雲夢仙山</option><option value="qingzhou">青州大陸</option></select></div>' +
        '<label id="xhMmoCopyRow"><input type="checkbox" id="xhMmoCopy" checked> 首次入服複製單機存檔</label>' +
      '</div>' +
    '</div>' +
    '<button type="button" class="xh-mi" data-a="cont">繼續修行</button><button type="button" class="xh-mi" data-a="new">開始修行</button><button type="button" class="xh-mi" data-a="help">操作說明</button><div class="q"><span>畫質</span></div><div class="q q2"><span>升頻</span></div></div>' +
  '<div class="ft">雲夢仙途・試煉卷</div>', D.body);
tEl.id = 'xhTitle'; shield(tEl);
const mmoNameEl = $('#xhMmoName', tEl), mmoRoomEl = $('#xhMmoRoom', tEl), mmoCopyEl = $('#xhMmoCopy', tEl), mmoCfgEl = $('#xhMmoCfg', tEl), mmoCopyRowEl = $('#xhMmoCopyRow', tEl);
for (const inp of [mmoNameEl, mmoRoomEl]) if (inp) {
  inp.addEventListener('keydown', e => e.stopPropagation());
  inp.addEventListener('keyup', e => e.stopPropagation());
}
mkSeg($('.q', tEl), QN, curQ, setQ);
mkSeg($('.q2', tEl), FSN, curF, setF);
const hasSave = () => { try { const s = XX.save.get('player', null); if (s && s.lv >= 1 && (s.lv > 1 || s.exp > 0 || s.prog || (s.stones | 0) > 0 || Object.keys(s.learned || {}).length > 4)) return true;
  const rs = XX.save.get('realm', null); if (rs && rs.m && ((rs.m.lv | 0) > 1 || (rs.m.r | 0) > 0 || +rs.m.xp > 0 || rs.i)) return true;   // [realms]
  const hh = XX.save.get('hero', null); if (hh && hh.made === 'creator') return true;   // [XX hero]
  const t = XX.save.get('town', null); return !!(t && typeof t === 'object' && t.born === 'town' && ((t.main | 0) > 0 || (t.coins | 0) > 0)); } catch (e) { return false; } };   // [XX town] a mortal mid-prologue counts too
let camSave = null, started = false;
function syncTitleMode() {
  const mode = (XX.save && XX.save.mode) || 'single';
  tEl.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('act', b.dataset.mode === mode));
  if (mmoCfgEl) mmoCfgEl.classList.toggle('on', mode === 'mmog');
  const canCopy = !!(mode === 'mmog' && XX.save && XX.save.hasSingleSave && XX.save.hasSingleSave() && (!XX.save.hasMmoSave || !XX.save.hasMmoSave()));
  if (mmoCopyRowEl) mmoCopyRowEl.classList.toggle('on', canCopy);
  const bn = $('[data-a=new]', tEl);
  if (bn && !hasSave()) {
    bn.textContent = (canCopy && mmoCopyEl && mmoCopyEl.checked) ? '複製單機並入服' : '開始修行';
  }
  try {
    if (mode === 'mmog' && XX.mp && XX.mp.state) {
      const ms = XX.mp.state();
      if (mmoNameEl && !mmoNameEl.value && ms.name) mmoNameEl.value = ms.name;
      if (mmoRoomEl && ms.room) mmoRoomEl.value = ms.room;
    }
  } catch (e) { /* mp */ }
}
if (mmoCopyEl) mmoCopyEl.addEventListener('change', syncTitleMode);
function showTitle() {
  const sv = hasSave(), bc = $('[data-a=cont]', tEl), bn = $('[data-a=new]', tEl);
  bc.style.display = sv ? '' : 'none'; bc.classList.toggle('first', sv); bn.classList.toggle('first', !sv);
  bn.textContent = sv ? '重入仙途' : '開始修行';
  syncTitleMode();
  tEl.classList.add('on'); syncSegs();
}
function doStart(isNew, opt) {
  const o = opt || {};
  const mode = (XX.save && XX.save.mode) || 'single';
  let mmoName = '', mmoRoom = 'global';
  if (mode === 'mmog') {
    mmoName = String(o.mmoName != null ? o.mmoName : ((mmoNameEl && mmoNameEl.value) || (XX.mp && XX.mp.state && XX.mp.state().name) || '')).trim();
    mmoRoom = String(o.mmoRoom != null ? o.mmoRoom : ((mmoRoomEl && mmoRoomEl.value) || 'global')).trim() || 'global';
    const wantCopy = o.copyFromSingle != null ? !!o.copyFromSingle : !!(mmoCopyEl && mmoCopyEl.checked && mmoCopyRowEl && mmoCopyRowEl.classList.contains('on'));
    const valid = XX.mp && XX.mp.normName ? XX.mp.normName(mmoName) : (mmoName.length >= 2);
    if (!valid && !o.allowOfflineMmo) {
      toast('請輸入 2～16 字唯一道號（不可含空白或特殊符號）');
      try { if (mmoNameEl) mmoNameEl.focus(); } catch (e) { /* focus */ }
      return;
    }
    if (!isNew && wantCopy && XX.save && XX.save.setMode) {
      XX.save.setMode('mmog', { copyFromSingle: true });
    }
  } else {
    try { if (XX.mp && XX.mp.disconnect) XX.mp.disconnect(true); } catch (e) { /* mp */ }
  }
  if (isNew) { try { if (XX.debug && XX.debug.newChar) XX.debug.newChar(); } catch (e) { XX.logErr('hud.newChar', e); } SET.tut = {}; SET.hints = true; saveSet(); }
  // [XX town] the town life module picks the start (prologue in 煙雨鎮 / 跳過序章 / resume) and the respawn point before we place the player
  let tb = null; try { const t = XX.townLife; if (t && t.begin) tb = t.begin(!!isNew, o) || null; } catch (e) { XX.logErr('hud.townBegin', e); }
  try { XX.hero && XX.hero.onStart(!!isNew, o); } catch (e) { XX.logErr('hud.heroStart', e); }   // [XX hero] grants / name / mods after begin()
  tEl.classList.remove('on');
  XX.setState('play');
  const sp = (XX.world && XX.world.spawn) || {};
  if (isNew && (started || (tb && tb.teleport))) { try { XX.respawn(); } catch (e) { XX.logErr('hud.respawn', e); } camSave = null; }
  const c = camSave || { yaw: sp.yaw || 0, pitch: sp.pitch != null ? sp.pitch : -.2, dist: sp.dist || 6.5 };
  S.cam.yaw = c.yaw; S.cam.pitch = c.pitch; S.cam.dist = c.dist; camSave = null;
  try { XX.cam && XX.cam.snap && XX.cam.snap(); } catch (e) { /* optional */ }
  // [integration] 繼續修行 resumes where the last session stopped (saved while standing on safe, solid ground)
  if (!isNew && !started) { try { const ps = XX.save.get('pos', null); if (ps && isFinite(ps.x) && isFinite(ps.z) && XX.teleport) { XX.teleport(ps.x, ps.z, ps.yaw || 0, isFinite(ps.y) ? ps.y : undefined); S.cam.yaw = ps.cy != null ? ps.cy : (ps.yaw || 0); XX.cam && XX.cam.snap && XX.cam.snap(); } } catch (e) { XX.logErr('hud.resumePos', e); } }
  if (!isNew && tb && tb.teleport) { let ps = null; try { ps = XX.save.get('pos', null); } catch (e) { ps = null; } if (!(ps && isFinite(ps.x))) { try { XX.respawn(); S.cam.yaw = sp.yaw || 0; XX.cam && XX.cam.snap && XX.cam.snap(); } catch (e) { XX.logErr('hud.respawn', e); } } }
  if (isNew) { try { XX.save.set('pos', null); } catch (e) { /* guarded */ } }
  started = true; hint.next = performance.now() + 2500;
  if (mode === 'mmog' && mmoName && XX.mp && XX.mp.connect && !o.skipMmoConnect) {
    setTimeout(() => { try { XX.mp.connect({ name: mmoName, room: mmoRoom, skipLoadSave: !!isNew }); } catch (e) { XX.logErr('hud.mmoConnect', e); } }, 150);
  }
  setTimeout(guard(() => { if (XX.state !== 'play') return; if (tb && tb.banner) { lastZone = (XX.zone && XX.zone.name) || lastZone; banner(tb.banner[0], tb.banner[1]); return; } const z = XX.zone; if (z) zoneBanner(z); }, 'startBanner'), 900);
}
// [XX town] new-game choice: the prologue in 煙雨鎮 (as a mortal) or 跳過序章 (straight into the sect, the pre-town start)
const ngEl = panel('xhNewG', '<div class="xh-ph" style="padding:0 0 6px"><div class="ttl"><span class="xh-seal">始</span>新的修行</div></div><div class="xh-hr"></div>' +
  '<button type="button" class="xh-btn pri opt" data-a="prologue"><b>自凡塵起</b><span>序章・煙雨鎮：以凡人之身（凡人境一級）自沈家小院出發，練出內力、穿越青冥林、登千級天梯、通過選拔，拜入雲夢宗。</span></button>' +
  '<button type="button" class="xh-btn opt" data-a="skip"><b>跳過序章</b><span>直入雲夢宗：以外門弟子之身自宗門廣場開始修行；入宗時長老為你引氣入體（後天境一級・煉氣期一級）。</span></button>' +
  '<div class="bt"><button type="button" class="xh-btn" data-a="back">再想想</button></div>', oEl);
M.panels.newg = { el: ngEl };
ngEl.addEventListener('click', guard(e => {
  const b = e.target.closest ? e.target.closest('[data-a]') : null; if (!b) return; const a = b.dataset.a;
  closeOver(); if (XX.state !== 'title') return;
  if (a === 'prologue' || a === 'skip') { const skip = a === 'skip'; if (XX.creator && XX.creator.open) XX.creator.open({ mode: 'new', skip }, hero => doStart(true, { skip, hero }), () => openOver('newg')); else doStart(true, { skip }); }   // [XX hero] creator first
}, 'newGame'));
function newGame() { if (XX.townLife && XX.townLife.begin && XX.world && XX.world.town) openOver('newg'); else doStart(true); }
tEl.addEventListener('click', guard(e => {
  const mb = e.target.closest ? e.target.closest('[data-mode]') : null;
  if (mb && XX.state === 'title') {
    if (XX.save && XX.save.setMode) XX.save.setMode(mb.dataset.mode);
    showTitle();
    return;
  }
  const b = e.target.closest ? e.target.closest('[data-a]') : null; if (!b || XX.state !== 'title') return;
  const a = b.dataset.a;
  if (a === 'cont') doStart(false);
  else if (a === 'new') {
    const wantCopy = !!(XX.save && XX.save.mode === 'mmog' && !hasSave() && mmoCopyEl && mmoCopyEl.checked && mmoCopyRowEl && mmoCopyRowEl.classList.contains('on'));
    if (wantCopy) doStart(false, { copyFromSingle: true });
    else if (hasSave()) confirmBox('重入仙途將捨棄現有的修為、功法與靈石。確定從頭修行？', '從頭修行', () => setTimeout(guard(newGame, 'newGame'), 0));
    else newGame();
  }
  else if (a === 'help') openOver('help');
}, 'title'));
let titleT = 0;
XX.tick.push(function hudTitleCam(dt, raw) {
  if (XX.state !== 'title') return;
  // [integration] a slow sway around the spawn vista instead of a full orbit: a full turn swings the camera through the
  // plaza lanterns and the pavilion next to the spawn point.
  titleT += (raw || 0);
  const sp = (XX.world && XX.world.spawn) || {};
  S.cam.yaw = (sp.yaw || 0) + Math.sin(titleT * TUNE.titleOrbit * 2.2) * TUNE.titleSway; S.cam.pitch = TUNE.titlePitch; S.cam.dist = TUNE.titleDist;
});

// ---------------------------------------------------------------------------------------------------------------
// pause menu, help, map panel, death screen
// ---------------------------------------------------------------------------------------------------------------
const paEl = panel('xhPause', '<div class="xh-ph"><div class="ttl"><span class="xh-seal">歇</span>暫歇</div></div><div class="xh-hr"></div><div class="ls">' +
  '<button type="button" class="xh-btn wide pri" data-a="resume">繼續修行</button><button type="button" class="xh-btn wide" data-a="book">技能書</button><button type="button" class="xh-btn wide" data-a="sheet">角色</button>' +
  '<button type="button" class="xh-btn wide" data-a="help">操作說明</button>' + '<button type="button" class="xh-btn wide" data-a="mirror">易容</button>' +   // [XX hero]
  '<div class="xh-row" data-r="q"><span>畫質</span></div><div class="xh-row" data-r="fsr"><span>升頻</span></div><div class="xh-row" data-r="dr"><span>動態解析度</span></div>' +
  '<div class="xh-row" data-r="rs"><span>算繪解析度</span></div><div class="xh-qinfo"></div>' +
  '<div class="xh-row" data-r="fps"><span>幀率顯示</span></div><div class="xh-row" data-r="s"><span>音效</span></div><div class="xh-row" data-r="h"><span>指引</span></div>' +
  '<div class="xh-row" data-r="ar"><span>鏡頭回正</span></div><div class="xh-row" data-r="sh"><span>鏡頭震動</span></div><div class="xh-row" data-r="iy"><span>反轉俯仰</span></div>' +
  '<div class="xh-row" data-r="tod"><span>天色</span></div><div class="xh-row" data-r="weather"><span>天氣</span></div><div class="xh-row" data-r="film"><span>電影色調</span></div><div class="xh-row" data-r="dof"><span>景深</span></div><div class="xh-qinfo">高／極畫質開啟後製時生效。景深跟隨角色對焦。</div><div class="xh-row" data-r="pp"><span>柔光後製</span></div>' +
  '<button type="button" class="xh-btn wide" data-a="title">回標題</button></div>');
mkSeg($('[data-r=q]', paEl), QN, curQ, setQ);
mkSeg($('[data-r=fsr]', paEl), FSN, curF, setF);
mkSeg($('[data-r=dr]', paEl), ONOFF, dynResOn, setDynRes);
mkSeg($('[data-r=rs]', paEl), RSN, () => (SET.rscale == null ? 'auto' : SET.rscale), setRScale);
mkSeg($('[data-r=fps]', paEl), ONOFF, () => !!SET.fps, v => { SET.fps = !!v; saveSet(); fpsEl.classList.toggle('on', !!v); });
qInfos.push($('.xh-qinfo', paEl));
setInterval(() => { try { if (M.cur === 'pause') updQInfo(); } catch (e) { /* never throw */ } }, 1000);
// optional FPS readout (top-left): own frame counter from the tick's raw dt, DOM written twice a second at most
const fpsEl = h('div', null, '', D.body); fpsEl.id = 'xhFps';
const FPS = { n: 0, t: 0, worst: 0 };
XX.tick.push(function hudFps(dt, raw) {
  if (!SET.fps) return;
  const r = raw || dt || 0; FPS.n++; FPS.t += r; if (r > FPS.worst) FPS.worst = r;
  if (FPS.t >= .5) {
    let t = Math.round(FPS.n / FPS.t) + ' FPS · ' + (FPS.t * 1000 / FPS.n).toFixed(1) + ' ms';
    try { if (typeof XX.autoState === 'function') { const a = XX.autoState(); if (a && isFinite(a.scale)) t += ' · ' + Math.round(a.scale * 100) + '%'; } } catch (e) { /* api */ }
    fpsEl.textContent = t; FPS.n = 0; FPS.t = 0; FPS.worst = 0;
  }
});
mkSeg($('[data-r=s]', paEl), ONOFF, () => { try { return !!S.sfx; } catch (e) { return !!SET.sfx; } }, setSfx);
mkSeg($('[data-r=h]', paEl), ONOFF, () => !!SET.hints, v => { SET.hints = v; if (v) SET.tut = {}; saveSet(); });
mkSeg($('[data-r=ar]', paEl), ONOFF, () => pfSet('autoRotate'), v => pfPut('autoRotate', v));
mkSeg($('[data-r=sh]', paEl), ONOFF, () => pfSet('camShake'), v => pfPut('camShake', v));
// [integration] camera invert-Y (player module setting) and atmosphere presets / post chain (atmosphere module), persisted
mkSeg($('[data-r=iy]', paEl), ONOFF, () => pfSet('invertY'), v => pfPut('invertY', v));
const TODN = [['dawn', '破曉'], ['morning', '晨光'], ['day', '白晝'], ['dusk', '黃昏'], ['night', '月夜'], ['mist', '霧隱']];
const atmoGet = () => { try { return XX.atmo ? XX.atmo.get() : null; } catch (e) { return null; } };
mkSeg($('[data-r=weather]', paEl), [['auto','流轉'],['clear','晴朗'],['cloudy','多雲'],['fog','山霧']],
  () => SET.weather || 'auto', v => {
    if (XX.atmo && XX.atmo.weather(v)) { SET.weather = v; saveSet(); }
  });
mkSeg($('[data-r=tod]', paEl), TODN, () => { const a = atmoGet(); return (a && a.preset) || SET.tod || 'morning'; }, v => { try { if (XX.atmo && XX.atmo.preset(v)) { SET.tod = v; saveSet(); } } catch (e) { XX.logErr('hud.tod', e); } });
for(const [key,items,def] of [['film',ONOFF,true],['dof',[[0,'關'],[1,'自然'],[2,'人像']],1]]){
  mkSeg($('[data-r='+key+']',paEl),items,()=>SET[key]??def,v=>{
    XX.atmo.set({[key]:v}); SET[key]=v; saveSet();
  });
}
mkSeg($('[data-r=pp]', paEl), ONOFF, () => { const a = atmoGet(); return a ? !!a.post : SET.post !== false; }, v => { try { XX.atmo && XX.atmo.set({ post: !!v }); SET.post = !!v; saveSet(); } catch (e) { XX.logErr('hud.post', e); } });
M.panels.pause = { el: paEl, open() { syncSegs(); updQInfo(); } };
paEl.addEventListener('click', guard(e => {
  const b = e.target.closest ? e.target.closest('[data-a]') : null; if (!b) return; const a = b.dataset.a;
  if (a === 'resume') closeModal(); else if (a === 'book' || a === 'sheet') openModal(a); else if (a === 'help') openOver('help');
  else if (a === 'mirror' && XX.creator) { if (!XX.creator.canMirror()) uiToast('此刻不宜易容'); else { closeModal(true); XX.creator.open({ mode: 'mirror' }); } }   // [XX hero] 易容
  else if (a === 'title') confirmBox('返回標題畫面？修為進度已自動存檔。', '回標題', () => { try { C.save && C.save(); XX.save.flush(); } catch (e) { /* storage */ } camSave = { yaw: S.cam.yaw, pitch: S.cam.pitch, dist: S.cam.dist }; closeModal(true); XX.setState('title'); });
}, 'pause'));
function helpHTML() {
  const K = a => '<span class="xh-kbd">' + esc(a) + '</span>', row = (d, k) => '<div><span>' + d + '</span><span>' + k + '</span></div>';
  if (TOUCH) return '<h4>行動</h4>' + row('移動（推到底奔跑）', '左下搖桿') + row('轉動視角', '右側拖曳') + row('縮放', '雙指開合') + row('跳躍・二段跳・御劍', K('跳') + ' 連按') + row('御劍下降', K('▼')) + row('閃避（無敵）', K('閃')) +
    '<h4>戰鬥</h4>' + row('普攻三連', K('攻')) + row('近戰・遠程・增益技', '圓形技能鈕') + row('服丹（耗靈石）', K('丹')) + row('鎖定・切換目標', K('鎖')) + row('打坐回復', K('坐')) + row('交談・查看', '點擊畫面提示') +
    '<h4>卷宗</h4>' + row('技能書', K('技')) + row('行囊', K('囊')) + row('角色與加點', K('人')) + row('輿圖', K('圖')) + row('選單', K('☰'));
  const k = a => K(keyName(a));
  return '<h4>行動</h4>' + row('移動', K('W') + K('A') + K('S') + K('D')) + row('奔跑', K('Shift')) + row('跳躍・二段跳', k('jump')) + row('御劍飛行', '空中再按 ' + k('jump')) +
    row('飛行升・降', k('jump') + ' / ' + k('descend')) + row('閃避（無敵）', k('dodge')) + row('轉動視角・縮放', '拖曳滑鼠・滾輪') + row('打坐回復', K(keyName('meditate') || 'Z')) +
    '<h4>戰鬥</h4>' + row('普攻三連', '左鍵 / ' + k('attack')) + row('近戰技', k('melee')) + row('遠程技', k('ranged') + ' / 右鍵') + row('增益技', k('buff')) + row('服丹（耗靈石）', k('pill')) + row('鎖定・切換目標', k('lock') + ' / 中鍵') + row('互動・交談', k('interact')) +
    '<h4>卷宗</h4>' + row('技能書', k('skillBook')) + row('行囊', k('bag')) + row('角色與加點', k('sheet')) + row('輿圖', k('map')) + row('選單・關閉', K('Esc'));
}
const hpEl = panel('xhHelp', '<div class="xh-ph"><div class="ttl"><span class="xh-seal">訣</span>操作說明</div></div><button type="button" class="xh-x" aria-label="關閉">✕</button><div class="xh-hr"></div><div class="gr"></div><button type="button" class="xh-btn pri ok">知道了</button>', oEl);
M.panels.help = { el: hpEl, open() { $('.gr', hpEl).innerHTML = helpHTML(); } };
onTap($('.xh-x', hpEl), closeOver); onTap($('.ok', hpEl), closeOver);
const mpEl = panel('xhMapP', '<div class="xh-ph"><div class="ttl"><span class="xh-seal">圖</span>雲夢仙山</div></div><button type="button" class="xh-x" aria-label="關閉">✕</button><canvas></canvas>' +
  '<div class="lg"><span><i style="background:#3f8d78"></i>淨地</span><span><i style="background:#966e32"></i>妖獸野地</span><span><i style="background:#4682aa"></i>勝境</span><span><i style="background:#b23a2c"></i>首領凶地</span><span><i style="background:#b07c3e"></i>凡塵水鄉</span><span><i style="background:#e2b84c"></i>主線</span></div>');
MAP.big = $('canvas', mpEl); M.panels.map = { el: mpEl, open() { setTimeout(guard(drawBigMap, 'bigmap'), 0); } };
onTap($('.xh-x', mpEl), () => closeModal());
const dEl = h('div', null, '<div class="big">道消</div><div class="ln"></div><div class="sb">氣血歸零，一縷殘魂飄回雲夢宗……<br>大道漫漫，重整旗鼓再戰。</div><button type="button" class="xh-btn">回宗門復活</button>', D.body);
dEl.id = 'xhDead'; shield(dEl);
let deadAt = 0;
XX.on('playerDead', () => { deadAt = performance.now(); deathText(); });
// [XX town] before joining the sect the soul goes home / to the 土地廟; texts follow XX.townLife.respawnLabel()
const DEAD0 = { sb: $('.sb', dEl).innerHTML, btn: $('button', dEl).textContent };
function deathText() {
  let r = null; try { r = XX.townLife && XX.townLife.respawnLabel ? XX.townLife.respawnLabel() : null; } catch (e) { r = null; }
  const sb = r && r.sb ? esc(r.sb).replace(/\n/g, '<br>') : DEAD0.sb, bt = (r && r.btn) || DEAD0.btn;
  const se = $('.sb', dEl), be = $('button', dEl); if (se.innerHTML !== sb) se.innerHTML = sb; if (be.textContent !== bt) be.textContent = bt;
}
addEventListener('keydown', guard(e => { if (XX.state === 'dead' && PL.dead && dEl.classList.contains('on') && performance.now() - deadAt > 1500 && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space' || e.code === 'KeyF')) { e.preventDefault(); $('button', dEl).click(); } }, 'reviveKey'));
onTap($('button', dEl), () => { if (!PL.dead && XX.state !== 'dead') { dEl.classList.remove('on'); return; } try { if (C.respawn) C.respawn(); else { XX.setState('play'); XX.respawn(); } } catch (e) { XX.logErr('hud.respawn', e); } dEl.classList.remove('on'); }, 'revive');

// ---------------------------------------------------------------------------------------------------------------
// 技能書
// ---------------------------------------------------------------------------------------------------------------
const FAC_N = { jw: '兵器百解', jn: '經脈心法', mo: '佛道武林', mu: '毒影刺殺', wg: '五行金木土', wf: '五行水火雷', nd: '大道內丹', sw: '青雲御劍宗', ta: '玄清符陣閣', yx: '萬獸妖修谷', dm: '幽冥血魔殿', bd: '大雷音佛宗', ap: '百草丹毒谷', cf: '白鹿儒宗' };
const bkEl = panel('xhBook', '<div class="xh-ph"><div class="ttl"><span class="xh-seal">技</span>技能書</div><div class="pts">技能點<b></b></div></div><button type="button" class="xh-x" aria-label="關閉">✕</button><div class="xh-hr"></div>' +
  '<div class="bk-body"><div class="bk-tabs"></div><div class="bk-tree"><div class="bk-fh"><div class="n"></div><div class="d"></div></div><div class="bk-cols"></div></div><div class="bk-det"></div></div>');
const BK = { fac: null, sel: null, all: false, tabs: $('.bk-tabs', bkEl), cols: $('.bk-cols', bkEl), det: $('.bk-det', bkEl), pts: $('.pts b', bkEl), nodes: {}, links: [], built: false };
onTap($('.xh-x', bkEl), () => closeModal());
const rankOf = id => (PL.learned && PL.learned[id]) | 0;
const facOf = id => { const f = XX.DB && XX.DB.faction; return typeof f === 'function' ? f(id) : (f && f[id]) || (XX.DB.factions || []).find(x => x.id === id) || null; };
function skState(sk) {
  if (rankOf(sk.id)) return (sk.slot === 'passive' || (PL.equipped && PL.equipped[sk.slot] === sk.id)) ? 'lrn eq' : 'lrn';
  let ok = false; try { ok = C.canLearn ? C.canLearn(sk.id).ok : false; } catch (e) { ok = false; }
  return ok ? 'can' : 'lock';
}
function bookTabs() {
  const DBx = XX.DB; if (!DBx) return;
  if (!BK.built) {
    BK.built = true; BK.tabs.innerHTML = '';
    for (const f of DBx.factions) {
      const b = h('button', 'bk-tab', (f.elements || []).slice(0, 3).map(e => '<span class="dot" style="background:' + elm(e).c + '"></span>').join('') + '<span class="nm">' + esc(FAC_N[f.code] || f.name.split('・')[0]) + '</span><span class="n"></span>', BK.tabs);
      b.type = 'button'; b.dataset.f = f.id; b.title = f.name;
    }
  }
  let asp = null; try { asp = XX.hero && XX.hero.aspire ? XX.hero.aspire() : null; } catch (e) { asp = null; }   // [XX hero] 志向 seal
  for (const b of BK.tabs.children) {
    const f = facOf(b.dataset.f); let n = 0; for (const sk of DBx.skills) if (sk.faction === f.id && rankOf(sk.id)) n++;
    b.classList.toggle('on', f.id === BK.fac); b.lastChild.textContent = n ? String(n) : '';
    { const ia = !!asp && f.code === asp.fac; b.classList.toggle('asp', ia); b.title = f.name + (ia ? '　志向：' + asp.n : ''); }   // [XX hero]
  }
}
BK.tabs.addEventListener('click', guard(e => { const b = e.target.closest ? e.target.closest('.bk-tab') : null; if (b) { bookFaction(b.dataset.f); BK.det.classList.remove('show'); } }, 'tab'));
function bookFaction(fid) {
  const DBx = XX.DB; if (!DBx) return;
  const f = facOf(fid) || DBx.factions[0]; BK.fac = f.id; BK.nodes = {}; BK.links = [];
  $('.bk-fh .n', bkEl).innerHTML = esc(f.name) + '<small>' + esc(f.category || '') + '</small>';
  $('.bk-fh .d', bkEl).textContent = (f.desc || '') + (f.mechanic ? '　' + f.mechanic : '');
  BK.cols.innerHTML = '';
  let first = null, eqSel = null;
  for (const slot of ['melee', 'ranged', 'passive', 'buff']) {
    const col = h('div', 'bk-col', '<div class="bk-ch">' + SLOT[slot].n + (SLOT[slot].act && !TOUCH ? ' <span class="xh-kbd">' + esc(keyName(SLOT[slot].act)) + '</span>' : '') + '</div><div class="bk-area"><svg viewBox="0 0 100 100" preserveAspectRatio="none"></svg></div>', BK.cols);
    const area = $('.bk-area', col), svg = $('svg', col);
    const list = DBx.skillsBy(f.id, slot).slice().sort((a, b) => a.lv - b.lv || (a.id < b.id ? -1 : 1)), n = list.length || 1;
    const depth = {}, ids = new Set(list.map(s => s.id));
    const dep = sk => { if (depth[sk.id] != null) return depth[sk.id]; depth[sk.id] = 0; let d = 0; for (const p of sk.prereq) if (ids.has(p)) d = Math.max(d, dep(DBx.skill(p)) + 1); return (depth[sk.id] = d); };
    const groups = {}; for (const sk of list) (groups[dep(sk)] || (groups[dep(sk)] = [])).push(sk);
    const pos = {};
    list.forEach((sk, i) => { const gp = groups[depth[sk.id]], j = gp.indexOf(sk); pos[sk.id] = [50 + (j - (gp.length - 1) / 2) * 40, (i + .5) / n * 100]; });
    let paths = '';
    for (const sk of list) for (const p of sk.prereq) if (pos[p]) {
      const a = pos[p], b = pos[sk.id], my = (a[1] + b[1]) / 2;
      paths += '<path data-a="' + p + '" data-b="' + sk.id + '" d="M' + a[0] + ' ' + (a[1] + 4) + ' C' + a[0] + ' ' + my + ',' + b[0] + ' ' + my + ',' + b[0] + ' ' + (b[1] - 9) + '"/>';
    }
    svg.innerHTML = paths; for (const pe of svg.children) BK.links.push(pe);
    for (const sk of list) {
      const b = h('button', 'bk-n' + (slot === 'passive' ? ' pas' : ''), '<span class="ic" style="background-image:url(' + skillIcon(sk) + ')"></span><span class="nm">' + esc(sk.name) + '</span><span class="lv"></span>', area);
      b.type = 'button'; b.dataset.id = sk.id; b.style.left = pos[sk.id][0] + '%'; b.style.top = pos[sk.id][1] + '%';
      BK.nodes[sk.id] = { el: b, sk, lv: b.lastChild, st: '' };
      if (!first) first = sk.id; if (PL.equipped && PL.equipped[slot] === sk.id && !eqSel) eqSel = sk.id;
    }
  }
  if (!BK.sel || !BK.nodes[BK.sel]) BK.sel = eqSel || first;
  bookRefresh();
}
BK.cols.addEventListener('click', guard(e => { const b = e.target.closest ? e.target.closest('.bk-n') : null; if (!b) return; BK.sel = b.dataset.id; bookRefresh(); BK.det.classList.add('show'); }, 'node'));
function bookRefresh() {
  BK.pts.textContent = PL.skillPts | 0; bookTabs();
  for (const id in BK.nodes) {
    const nd = BK.nodes[id], st = skState(nd.sk) + (id === BK.sel ? ' sel' : '');
    if (st !== nd.st) { nd.st = st; nd.el.className = 'bk-n' + (nd.sk.slot === 'passive' ? ' pas ' : ' ') + st; }
    let gate = false; if (!st.startsWith('can') && !rankOf(id)) { try { const cl = C.canLearn ? C.canLearn(id) : null; gate = !!(cl && cl.gate); } catch (e) { gate = false; } }   // [XX town] 入宗可習
    const r = rankOf(id), t = r ? (RANK_N[r] || r + ' 階') : gate ? '入宗可習' : st.startsWith('can') ? '可習得' : reqMet(nd.sk) ? ((nd.sk.prereq || []).some(q => !rankOf(q)) ? '需習前置' : XX.realm && XX.realm.ready && XX.realm.isMortal() && nd.sk.faction && !/^jw/.test(nd.sk.id) ? '境界未至' : '技能點不足') : '境界未至';
    if (nd.lv.textContent !== t) nd.lv.textContent = t;
  }
  for (const pe of BK.links) pe.setAttribute('class', rankOf(pe.dataset.a) && rankOf(pe.dataset.b) ? 'on' : '');
  bookDetail();
}
function bookDetail() {
  const DBx = XX.DB, id = BK.sel; let info = null; try { info = id && C.skillInfo ? C.skillInfo(id) : null; } catch (e) { info = null; }
  let html = '<button type="button" class="bk-close" aria-label="收起">✕</button>';
  if (info && info.skill) {
    const sk = info.skill, e = elm(sk.element), r = rankOf(id), tune = C.tune || {}, lc = tune.learnCost == null ? 1 : tune.learnCost, rc = tune.rankCost == null ? 1 : tune.rankCost;
    html += '<div class="hd"><div class="ic' + (sk.slot === 'passive' ? ' pas' : '') + '" style="background-image:url(' + skillIcon(sk) + ')"></div><div><div class="n">' + esc(sk.name) + '</div>' +
      (info.ascended && sk.ascend ? '<div class="n2">已蛻變・' + esc(sk.ascend.title) + '</div>' : '') +
      '<div class="tags"><span class="tag r" style="background:' + RAR[sk.rarityIdx] + '">' + esc(sk.rarity) + '</span><span class="tag e" style="background:' + e.c + '">' + esc(e.full) + '</span><span class="tag">' + SLOT[sk.slot].n + '</span>' + (sk.branch ? '<span class="tag">' + esc(sk.branch) + '</span>' : '') + '</div></div></div>';
    html += '<div class="ds">' + esc(sk.desc) + '</div>@@ACTS@@<div class="kvs">' + skillKV(info, true) + '</div>';
    let pips = ''; for (let i = 1; i <= (sk.maxRank || 5); i++) pips += '<i' + (i <= r ? ' class="on"' : '') + '></i>';
    const rl = rankLine(sk);
    html += '<div class="rk"><span class="pips">' + pips + '</span><span>' + (r ? RANK_N[r] || '' : '未習得') + '</span></div>' + (rl ? '<div class="pre">每階精進：' + esc(rl) + '</div>' : '');
    if (sk.ascend) html += '<div class="asc' + (info.ascended ? ' on' : '') + '"><b>' + (info.ascended ? '已蛻變' : sk.ascend.req ? '煉氣十級蛻變' : '蛻變') + '「' + esc(sk.ascend.title) + '」</b><br>' + esc(sk.ascend.effect) + '</div>';
    if (XX.mastery && XX.mastery.forSkill) {
      const ms = XX.mastery.forSkill(id, r);
      if (ms && ms.entries.length) {
        html += '<div class="bk-mas"><div class="mh"><span>習得常駐</span><small>含法術・未裝備亦生效</small></div>' +
          ms.entries.map(en => {
            const cur = r > 0 ? XX.mastery.fmtPct(en.value) : XX.mastery.fmtPct(en.base);
            const cd = en.cond ? '<span class="cd' + (en.active ? '' : ' off') + '">' + (en.active ? '✓ ' : '') + esc(en.condText) + (en.active ? '中' : '') + '</span>' : '<span class="cd">常駐</span>';
            return '<div class="mr"><span>' + esc(en.label) + cd + '</span><span><b>' + (r > 0 ? cur : '習得 ' + cur) + '</b> <em>每階 +' + en.perRank + '%｜滿 ' + XX.mastery.fmtPct(en.maxValue) + '</em></span></div>';
          }).join('') + '</div>';
      }
    }
    const pre = (sk.prereq || []).map(p => { const ps = DBx.skill(p); return '<b' + (rankOf(p) ? '' : ' class="no"') + '>' + esc(ps ? ps.name : p) + '</b>'; });
    html += '<div class="pre">修習條件：<b' + (reqMet(sk) ? '' : ' class="no"') + '>' + esc(reqTxt(sk) || sk.realm || '') + '</b>' + (pre.length ? '　前置：' + pre.join(' 或 ') : '') + '</div>';    // [realms] 「後天境 18 級」
    let acts = '', why = '';
    if (!r) { acts += '<button type="button" class="xh-btn pri" data-a="learn"' + (info.canLearn && info.canLearn.ok ? '' : ' disabled') + '>學習（' + lc + ' 點）</button>'; if (info.canLearn && !info.canLearn.ok) why = info.canLearn.reason; }
    else {
      if (r < (sk.maxRank || 5)) { acts += '<button type="button" class="xh-btn gold" data-a="rank"' + (info.canRankUp && info.canRankUp.ok ? '' : ' disabled') + '>升階（' + rc + ' 點）</button>'; if (info.canRankUp && !info.canRankUp.ok) why = info.canRankUp.reason; }
      if (sk.slot === 'passive') acts += '<span class="xh-btn" style="cursor:default;background:rgba(47,125,112,.14);border-color:rgba(47,125,112,.45);color:#1f5c52;letter-spacing:.1em;text-indent:0">✓ 學習即常駐生效</span>';
      else acts += info.equipped ? '<button type="button" class="xh-btn" data-a="unequip">卸下</button>' : '<button type="button" class="xh-btn pri" data-a="equip">裝備</button>';
    }
    html = html.replace('@@ACTS@@', '<div class="acts">' + acts + '</div>' + (why ? '<div class="why">' + esc(why) + '</div>' : ''));
  }
  if (XX.mastery && XX.mastery.summary) {
    const sm = XX.mastery.summary();
    html += '<details class="bk-mas-sum"' + (BK.masOpen ? ' open' : '') + '><summary>武學底蘊總覽（' + sm.learnedCount + ' 招・' + sm.totalRanks + ' 階・持' + esc(sm.weaponName) + '）▾</summary>' +
      (sm.items.length ? '<div class="mg">' + sm.items.map(it => '<div class="mi' + (it.active ? '' : ' off') + '" title="' + (it.cond ? esc(it.condText + '時生效') : '無條件常駐') + (it.capped ? '｜軟上限前 ' + XX.mastery.fmtPct(it.raw) : '') + '"><span>' + esc(it.label) + (it.cond && !it.active ? '（未持）' : '') + '</span><b>' + XX.mastery.fmtPct(it.value) + (it.hardCapped ? '<small>滿</small>' : it.capped ? '<small>緩</small>' : '') + '</b></div>').join('') + '</div>' : '<div class="none">尚未習得任何功法。</div>') + '</details>';
  }
  let syn = []; try { syn = C.synergies ? C.synergies() : []; } catch (e) { syn = []; }
  const act = syn.filter(s => s.active), show = BK.all ? syn : act;
  html += '<div class="bk-syn"><div class="h"><span>流派共鳴　' + act.length + ' / ' + syn.length + '</span>' + (syn.length ? '<button type="button" data-a="syn">' + (BK.all ? '只看已啟動' : '顯示全部') + '</button>' : '') + '</div>' +
    (show.length ? show.map(s => '<div class="sy' + (s.active ? ' on' : '') + '"><b>' + esc(s.name) + '</b>' + (s.active ? '' : esc(s.condition) + '：') + esc(s.effect) + '</div>').join('') : '<div class="none">尚無共鳴。裝備主動技能或習得被動功法即可啟動。</div>') + '</div>';
  const top0 = BK.det.scrollTop; BK.det.innerHTML = html; BK.det.scrollTop = top0;
  const detMas = BK.det.querySelector('.bk-mas-sum'); if (detMas) detMas.addEventListener('toggle', () => { BK.masOpen = detMas.open; });
}
BK.det.addEventListener('click', guard(e => {
  const b = e.target.closest ? e.target.closest('[data-a],.bk-close') : null; if (!b) return;
  if (b.classList.contains('bk-close')) { BK.det.classList.remove('show'); return; }
  const a = b.dataset.a, id = BK.sel, sk = XX.DB && XX.DB.skill(id);
  if (a === 'syn') { BK.all = !BK.all; bookDetail(); return; }
  if (!sk) return;
  if (a === 'learn') { if (C.learn && C.learn(id)) { const mt = XX.mastery && XX.mastery.toastText ? XX.mastery.toastText(id, 1) : ''; uiToast('習得「' + sk.name + '」' + (mt ? '・' + mt : '')); if (sk.slot !== 'passive' && PL.equipped && !PL.equipped[sk.slot] && C.equip) C.equip(sk.slot, id); } }
  else if (a === 'rank') { if (C.rankUp && C.rankUp(id)) { const r = rankOf(id), mt = XX.mastery && XX.mastery.toastText ? XX.mastery.toastText(id, r) : ''; uiToast('「' + sk.name + '」精進至' + (RANK_N[r] || '') + (mt ? '・' + mt : '')); } }
  else if (a === 'equip') { if (!(C.equip && C.equip(sk.slot, id))) uiToast(XX.realm && XX.realm.ready && sk.req && !XX.realm.meets(sk.req) ? '境界未至：需' + XX.realm.reqText(sk.req) : '施展中，無法更換功法'); }   // [realms]
  else if (a === 'unequip') { if (!(C.equip && C.equip(sk.slot, null))) uiToast('施展中，無法更換功法'); }
  bookRefresh();
}, 'bookAct'));
M.panels.book = { el: bkEl, open() {
  const DBx = XX.DB; if (!DBx) { BK.det.innerHTML = '<div class="ds">功法資料尚未載入。</div>'; return; }
  let fid = BK.fac; if (!fid) { const eq = PL.equipped || {}, sk = DBx.skill(eq.melee || eq.ranged || eq.passive || eq.buff); fid = sk ? sk.faction : DBx.factions[0].id; }
  bookFaction(fid);
  const on = $('.bk-tab.on', BK.tabs); if (on && on.scrollIntoView) try { on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* old browser */ }
} };

// ---------------------------------------------------------------------------------------------------------------
// 角色面板
// ---------------------------------------------------------------------------------------------------------------
const TGT_N = { max_hp: '氣血', hp_regen_per_sec: '回血', physical_def: '外防', tenacity: '韌性', physical_atk: '外攻', armor_penetration: '破甲', knockback_bonus: '擊退', max_resource: '氣海', resource_regen_per_sec: '回氣', spell_atk: '術攻', magical_def: '術防', status_potency: '異常',
  move_speed_pct: '移速', attack_speed_pct: '攻速', crit_rate_pct: '暴擊', dodge_rate_pct: '閃避', cooldown_reduction_pct: '冷卻', cast_speed_pct: '施法', ranged_range_bonus_pct: '射程', crit_damage_pct: '暴傷', buff_duration_bonus_pct: '增益延長', status_resistance_pct: '異常抗性', exp_gain_bonus_pct: '修為', synergy_resonance_pct: '共鳴' };
const DER = [['hpMax', '氣血上限', 'i'], ['mpMax', '@上限', 'i'], ['physAtk', '外功攻擊', 'i'], ['spellAtk', '術法攻擊', 'i'], ['pdef', '外功防禦', 'i'], ['mdef', '術法防禦', 'i'], ['hpRegen', '氣血回復', 's'], ['mpRegen', '@回復', 's'],
  ['crit', '暴擊率', 'p'], ['critDmg', '暴擊傷害', 'p'], ['cdr', '冷卻縮減', 'p'], ['cast', '施法速度', 'p'], ['atkSpd', '攻擊速度', 'p'], ['moveSpeed', '移動速度', 'm'], ['dodge', '閃避率', 'p'], ['pen', '破甲穿透', 'p'],
  ['tenacity', '霸體韌性', 'p'], ['statusPot', '異常強度', 'p'], ['statusRes', '異常抗性', 'p'], ['rangedRange', '遠程射程', 'p'], ['buffDur', '增益延長', 'p'], ['exp', '修為加成', 'p']];
const dFmt = (v, t, bare) => t === 'i' ? fmt(v) : t === 's' ? (+v || 0).toFixed(1) + (bare ? '' : ' /秒') : t === 'm' ? (+v || 0).toFixed(2) + (bare ? '' : ' 米/秒') : (+v || 0).toFixed(1) + '%';
const shEl = panel('xhSheet', '<div class="xh-ph"><div class="ttl"><span class="xh-seal">人</span>角色</div></div><button type="button" class="xh-x" aria-label="關閉">✕</button><div class="xh-hr"></div>' +
  '<div class="sh-body"><div class="c1"></div><div class="c2"></div><div class="c3"></div></div>');
onTap($('.xh-x', shEl), () => closeModal());
const SH = { pend: {}, jy: {}, pillI: false, busy: false, c1: $('.c1', shEl), c2: $('.c2', shEl), c3: $('.c3', shEl), dirty: false };
const pendSum = () => { let n = 0; for (const k in SH.pend) n += SH.pend[k] | 0; return n; };
function snapD() { const d = PL.d || {}, o = {}; for (const r of DER) o[r[0]] = +d[r[0]] || 0; return o; }
function previewD() {
  if (!PL.alloc || !C.recalc || !pendSum()) return null;
  const hp = PL.hp, mp = PL.mp; let snap = null; SH.busy = true;
  try { for (const k in SH.pend) PL.alloc[k] = (PL.alloc[k] | 0) + (SH.pend[k] | 0); C.recalc(); snap = snapD(); }
  catch (e) { XX.logErr('hud.preview', e); }
  finally { for (const k in SH.pend) PL.alloc[k] = (PL.alloc[k] | 0) - (SH.pend[k] | 0); try { C.recalc(); } catch (e) { XX.logErr('hud.preview2', e); } PL.hp = Math.min(hp, PL.hpMax || hp); PL.mp = Math.min(mp, PL.mpMax || mp); SH.busy = false; }
  return snap;
}
const BRK_ID = ['T1', 'T2', 'T3'];
// [realms] STEP 3 — the full 境界 panel (realms.md §8.2): primary + other track, 修持 meters, two ladders with per-realm
// ranges, the breakthrough card (checklist, chance + 明細, pill, reason), 主修 radio. No global level anywhere.
const YI_N = { sword: '劍', sabre: '刀', fist: '拳' }, NUM_C = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const pctBar = (k, cls) => '<span class="mb' + (cls ? ' ' + cls : '') + '"><i style="transform:scaleX(' + clamp(k, 0, 1).toFixed(3) + ')"></i></span>';
function brkCard(RLx, tm) {
  if (!RLx.can || !tm) return '';
  if (tm.r > 2) return '<div class="sh-bk done"><h4>武道・宗師之境</h4><div class="pt">武道已至宗師，意境無窮——勤修真意，境界自深。</div></div>';
  const id = BRK_ID[tm.r], c = RLx.can(id, { pill: !!SH.pill }), M = RLx.meters(), rn = M.bar;
  let li = ''; for (const r of c.reqs) li += '<li class="' + (r[1] ? 'ok' : 'no') + '">' + esc(r[0]) + '</li>';
  const lvOk = c.reqs.length && c.reqs[0][1], barIdx = c.reqs.length - 1, onlyBar = c.reqs.every((r, i) => r[1] || i === barIdx) && !c.reqs[barIdx][1];
  const pill = c.pill ? '<label class="pl"><input type="checkbox" data-a="brkpill"' + (c.pill.use ? ' checked' : '') + (c.pill.have > 0 ? '' : ' disabled') + '> 服用' + esc(c.pill.name) + '（+' + c.pill.bonus + '%，持有 ' + c.pill.have + '）</label>' : '';
  const pt = c.parts.map(p => esc(p[0]) + ' ' + (p[1] >= 0 ? '+' : '') + p[1]).join('／');
  let why = c.why;
  if (why === '條件未足') { const miss = c.reqs.find(r => !r[1]); why = onlyBar ? '需' + rn + '將滿——先打坐（' + (TOUCH ? '坐' : keyName('meditate') || 'Z') + '）回氣' : miss ? '尚缺：' + miss[0].replace(/（.*$/, '') : '條件未足'; }
  const ch = lvOk ? '<div class="ch">成功率<b>' + c.chance + '%</b><details' + (SH.det ? ' open' : '') + '><summary>明細</summary><div class="pt">' + pt + '</div></details></div>' + (c.hint ? '<div class="hint">' + esc(c.hint) + '</div>' : '')
    : '<div class="ch">成功率<b class="na">—</b><span class="pt">' + esc(tm.name.replace('武道', '')) + '十級方可衝關</span></div>';
  return '<div class="sh-bk"><h4>下一重：' + esc(c.target) + '</h4><ul>' + li + '</ul>' + pill + ch +
    '<div class="ft">失敗：修為隨機倒退（約半級至一級餘，至多退回十級關口），內息紊亂三分鐘</div>' +
    '<button type="button" class="xh-btn gold" data-a="brk" data-id="' + id + '"' + (c.ok ? '' : ' disabled') + '>衝擊' + esc(c.target) + (lvOk ? '（' + c.chance + '%）' : '') + '</button>' + (why ? '<div class="why">' + esc(why) + '</div>' : '') + '</div>';
}
// [realms STEP 5] the 仙道 card: 引氣入體 (T4, §6.1) with the 機緣 picker before 引氣; T5–T7 (§6.5) after
const jyOpts = () => ({ pill: SH.jy.pill, wash: SH.jy.wash, quan: SH.jy.quan, fruit: SH.jy.fruit });
function immCard(RLx, ti, joined) {
  if (!RLx.can) return '';
  const det = pt => '<details' + (SH.det ? ' open' : '') + '><summary>明細</summary><div class="pt">' + pt + '</div></details>';
  const ptx = c => c.parts.map(p => esc(p[0]) + ' ' + (p[1] >= 0 ? '+' : '') + p[1]).join('／');
  if (!ti) {
    if (!joined) return '';
    const c = RLx.can('T4', jyOpts());
    let li = ''; for (const r of c.reqs) li += '<li class="' + (r[1] ? 'ok' : 'no') + '">' + esc(r[0]) + '</li>';
    const box = (k, name, bonus, avail, use, note) => '<label class="pl"><input type="checkbox" data-a="jy" data-k="' + k + '"' + (use ? ' checked' : '') + (avail ? '' : ' disabled') + '> ' + esc(name) + '（+' + bonus + '%' + (note ? '，' + esc(note) : '') + '）</label>';
    let jy = '';
    for (const j of c.jy || []) jy += box(j.k, j.name, j.bonus, j.avail, j.use, j.note);
    if (c.pill) jy += box('pill', c.pill.name, c.pill.bonus, c.pill.have > 0, c.pill.use, '持有 ' + c.pill.have);
    let why = c.why; if (why === '條件未足') { const miss = c.reqs.find(r => !r[1]); why = miss ? '尚缺：' + miss[0].replace(/（.*$/, '') : why; }
    const rg = c.root && c.root.name ? '<div class="pt">靈根：' + esc(c.root.name) + '</div>' : '';
    return '<div class="sh-bk imm"><h4>仙道・引氣入體</h4><ul>' + li + '</ul><div class="jy"><div class="pt">機緣（所選者無論成敗皆耗去）</div>' + jy + '</div>' + rg +
      '<div class="ch">成功率<b>' + c.chance + '%</b>' + det(ptx(c)) + '</div><div class="ft">失敗：不損修為；所選機緣耗去，靈氣逆衝兩分鐘</div>' +
      '<button type="button" class="xh-btn gold" data-a="brk" data-id="T4"' + (c.ok ? '' : ' disabled') + '>引氣入體（' + c.chance + '%）</button>' + (why ? '<div class="why">' + esc(why) + '</div>' : '') + '</div>';
  }
  const RTx = XX.DB.realm2, n = RTx[ti.r + 1];
  if (!n || n.track !== 'i') return '<div class="sh-bk done"><h4>仙道・' + esc(ti.name) + '</h4><div class="pt">已至此卷仙道至高之境。</div></div>';
  const id = ['T5', 'T6', 'T7'][ti.r - 4], c = RLx.can(id, { pill: !!SH.pillI });
  let li = ''; for (const r of c.reqs) li += '<li class="' + (r[1] ? 'ok' : 'no') + '">' + esc(r[0]) + '</li>';
  const lvOk = c.reqs.length && c.reqs[0][1];
  const pill = c.pill ? '<label class="pl"><input type="checkbox" data-a="brkpillI"' + (c.pill.use ? ' checked' : '') + (c.pill.have > 0 ? '' : ' disabled') + '> 輔以' + esc(c.pill.name) + '（+' + c.pill.bonus + '%，持有 ' + c.pill.have + '）</label>' : '';
  let why = c.why; if (why === '條件未足') { const miss = c.reqs.find(r => !r[1]); why = miss ? '尚缺：' + miss[0].replace(/（.*$/, '') : why; }
  const ch = lvOk && !c.noPill ? '<div class="ch">成功率<b>' + c.chance + '%</b>' + det(ptx(c)) + '</div>' : '<div class="ch">成功率<b class="na">—</b><span class="pt">' + esc(c.noPill ? '需' + (c.reqPill ? c.reqPill.name : '主丹') : ti.name + '圓滿方可衝關') + '</span></div>';
  return '<div class="sh-bk imm"><h4>下一重：' + esc(c.target || n.name) + '</h4><ul>' + li + '</ul>' + pill + ch + '<div class="ft">失敗：修為隨機倒退（不低於關口等級），內息紊亂三分鐘；主丹與靈力耗去</div>' +
    '<button type="button" class="xh-btn gold" data-a="brk" data-id="' + id + '"' + (c.ok ? '' : ' disabled') + '>衝擊' + esc(c.target || n.name) + (lvOk && !c.noPill ? '（' + c.chance + '%）' : '') + '</button>' + (why ? '<div class="why">' + esc(why) + '</div>' : '') + '</div>';
}
const mmss = v => { const s = Math.ceil(v); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function realmMeters(RLx, tm, ti) {
  const M = RLx.meters(), rows = [];
  const row = (n, v, bar, cls) => rows.push('<div class="r' + (cls ? ' ' + cls : '') + '"><span class="n">' + n + '</span><span class="v">' + v + '</span>' + (bar || '') + '</div>');
  // 內力 (N): 一口 = 10 點
  // [review R1-F9 / R2-F11] never print 「10 / 0」 or 「21 / 14」: the in-cap amount over the cap, the rest as 藥力 / 境界回落 notes
  if (M.capN > 0) row('內力', (M.N >= 10 ? M.kou.toFixed(1) + ' 口' : '未成一口') + '<small>（' + Math.floor(Math.min(M.N, M.capN)) + ' / ' + M.capN + '）' + (M.over >= 1 ? '・溢 ' + Math.floor(M.over) + (M.lv < (M.r === 0 ? 20 : 30) && M.capTop > M.capN ? '（境界回落或藥力未化，升級後歸位）' : '（藥力未化）') : '') + '</small>', pctBar(M.N / M.capN, 'nei'));
  else if (M.N > 0) row('內力', (M.N >= 10 ? M.kou.toFixed(1) + ' 口' : '未成一口') + '<small>（' + Math.floor(M.N) + ' 點・凡人境十級後方可續練）</small>', pctBar(1, 'nei'));
  else row('內力', '<small>' + (M.r === 0 ? '凡人境十級後，得心法方能練出內力' : '尚未練出') + '</small>');
  const xf = []; if (M.xf.tuna) xf.push('《吐納心法》'); if (M.xf.xiantian) xf.push('《紫霞先天功》'); if (M.xf.yinqi) xf.push('《雲夢引氣訣》');
  row('心法', xf.length ? xf.join('') : '<small>尚無內功心法</small>');
  if (M.r === 1) row('先天真氣', M.capZq > 0 ? Math.floor(M.zq) + ' / ' + M.capZq + ' 縷' : '<small>後天十級後，參悟《紫霞先天功》可練</small>', M.capZq > 0 ? pctBar(M.zq / M.capZq, 'zq') : '');
  if (M.r >= 2) row('氣海', '氣 ' + Math.floor(M.qh) + '%<small>｜</small>液 ' + Math.floor(M.yh) + '%', pctBar(M.yh >= 100 ? 1 : M.qh >= 100 ? M.yh / 100 : M.qh / 100, M.qh >= 100 ? 'ye' : 'qi'));
  if (M.r >= 2 || M.yiN > 0) { let y = ''; for (const k in YI_N) y += '<span class="yi' + (M.yi[k] ? ' on' : '') + '">〔' + YI_N[k] + '〕' + (M.yi[k] ? '✓' : '—') + '</span>'; row('武道真意', y); }
  { let w = ''; for (const k in YI_N) { const p = M.prof[k]; w += '<span class="pf' + (p.cur ? ' cur' : '') + '">' + YI_N[k] + ' ' + p.tier + (p.v > 0 ? '<small> ' + p.v + '</small>' : '') + '</span>'; }
    const cp = M.prof[M.wt] || M.prof.sword, k = cp.next ? (cp.v - cp.min) / (cp.next - cp.min) : 1; row('兵器熟練', w, pctBar(k, 'pf')); }
  if (M.imm) { row('丹田靈力', Math.floor(M.sp) + ' / ' + Math.round(M.spMax), pctBar(M.spMax > 0 ? M.sp / M.spMax : 0, 'ling')); row('四肢百骸', '洗練 ' + M.fantai + '%', pctBar(M.fantai / 100, 'ft')); }
  row('壽元', M.life + ' 載' + (M.lifeI > 0 ? '<small>（武道 ' + M.lifeM + '・' + esc(M.lifeIName) + ' +' + M.lifeI + '）</small>' : ''));
  if (M.site > 1 || M.medBoost > 0) row('打坐', (M.site > 1 ? '此處靈氣充盈 ×' + M.site : '') + (M.medBoost > 0 ? (M.site > 1 ? '・' : '') + '青蓮道心 ×1.5（' + mmss(M.medBoost) + '）' : ''), '', 'good');
  if (M.luan > 0) row('內息紊亂', mmss(M.luan) + '<small>（氣血上限 −10%・內力回復減半；線香可解）</small>', '', 'bad');
  if (M.nichong > 0) row('靈氣逆衝', mmss(M.nichong) + '<small>（氣血回復減半・暫不能衝關；線香可解）</small>', '', 'bad');
  return '<div class="sh-h2">修持</div><div class="sh-mt">' + rows.join('') + '</div>';
}
// [review R1-F8] the user's 「下一重境界：…」 line right under the 修為 bar, with 〔前往〕 to the card
function nextLine(RLx, tm, ti, joined) {
  let c = null, gate = '';
  if (tm.r <= 2) { c = RLx.can(BRK_ID[tm.r], { pill: !!SH.pill }); gate = tm.name.replace('武道', '') + ' 10 級可衝關'; }
  else if (!ti && joined) { c = RLx.can('T4', jyOpts()); gate = ''; }
  else if (ti && ti.r < 7) { const id = ['T5', 'T6', 'T7'][ti.r - 4]; c = RLx.can(id, { pill: !!SH.pillI }); }
  if (!c || !c.target) return '<div class="sh-nx2">武道已至宗師' + (ti ? '' : '；拜入雲夢宗後可另修仙道') + '。</div>';
  const ok = c.reqs.filter(r => r[1]).length, lvOk = c.reqs.length && c.reqs[0][1];
  return '<div class="sh-nx2">下一重境界：<b>' + esc(c.target) + '</b>（' + (gate ? esc(gate) + '・' : '') + '條件 ' + ok + '/' + c.reqs.length + (lvOk && !c.noPill ? '・成功率 ' + c.chance + '%' : '') + '）<button type="button" data-a="goto">前往</button></div>';
}
function realmC1(RLx) {
  const RTx = XX.DB.realm2, tm = RLx.track('m'), ti = RLx.track('i'), pr = RLx.primary() === 'i' && ti ? ti : tm, ot = pr === tm ? ti : tm;
  const full = pr.lv >= pr.max && pr.xp >= pr.need, ek = pr.need > 0 ? clamp(pr.xp / pr.need, 0, 1) : 1;
  let joined = false; try { joined = !!(XX.townLife && XX.townLife.joined && XX.townLife.joined()); } catch (e) { joined = false; }
  let h = '<div class="sh-h">境界</div><div class="sh-rl"><div class="tab">' + vert(pr.name) + '</div><div class="inf"><div class="lv">' + pr.lv + '<small>級</small></div><div class="sub">' + esc(pr.sub) + '</div><div class="trk">' + (pr.t === 'i' ? '仙道' : '武道') + '・' + esc(pr.name) + ' 1–' + pr.max + ' 級</div></div></div>' +
    '<div class="sh-xp"><div class="xh-bar"><i style="transform:scaleX(' + ek.toFixed(4) + ')"></i></div><div class="tx"><span>修為</span><span>' + (full ? '圓滿・當尋突破' : fmt(Math.floor(pr.xp)) + ' / ' + fmt(pr.need)) + '</span></div></div>';
  h += nextLine(RLx, tm, ti, joined);
  if (ot) { const k2 = ot.need > 0 ? clamp(ot.xp / ot.need, 0, 1) : 1, f2 = ot.lv >= ot.max && ot.xp >= ot.need;
    h += '<div class="sh-tr2"><div class="l"><span><b>' + (ot.t === 'i' ? '仙道' : '武道') + '</b>' + esc(ot.name) + ' ' + ot.lv + ' 級・' + esc(ot.sub) + '</span><span class="x">' + (f2 ? '圓滿' : fmt(Math.floor(ot.xp)) + ' / ' + fmt(ot.need)) + '</span></div>' + pctBar(k2, 'xp') + '</div>'; }
  else h += '<div class="sh-tr2 none"><b>仙道</b>未入仙途——' + (joined ? '已入雲夢宗，可尋機緣引氣入體。' : '拜入雲夢宗後，可尋機緣引氣入體。') + '</div>';
  h += realmMeters(RLx, tm, ti);
  const lad = t => { const cur = t === 'm' ? tm : ti; let o = '<li class="hd">' + (t === 'm' ? '武道' : '仙道') + (t === 'i' && !ti ? '<span>未入仙途</span>' : '') + '</li>';
    for (const r of RTx) { if (r.track !== t) continue; const st = cur && r.idx < cur.r ? 'done' : cur && r.idx === cur.r ? 'cur' : '', later = t === 'i' && r.idx >= 5;
      o += '<li class="' + st + '">' + esc(r.name) + '<span>' + (st === 'cur' ? cur.lv + ' / ' : '') + '1–' + r.max + ' 級' + (st === 'done' ? ' ✓' : later && st !== 'cur' ? '・後續開放' : '') + '</span></li>'; }
    return o; };
  h += '<ul class="sh-lad">' + lad('m') + lad('i') + '</ul>';
  h += brkCard(RLx, tm);
  h += immCard(RLx, ti, joined);
  if (ti) { const f = RLx.state().focus; h += '<div class="sh-fc"><div class="h">主修<small>擊殺所得修為如何分配</small></div>' + [['m', '武道為主', '武 100%'], ['mix', '仙武同修', '武 50%／仙 50%'], ['i', '仙道為主', '仙 100%']].map(o => '<label><input type="radio" name="xhFocus" data-a="focus" value="' + o[0] + '"' + (f === o[0] ? ' checked' : '') + '> ' + o[1] + '<small>（每殺：' + o[2] + '）</small></label>').join('') + '<div class="pt" style="font-size:11px;opacity:.8">打坐吐納、吸納靈石只增仙道；鎮上差事只增武道。</div>' +
    (RLx.absorbStones ? '<button type="button" class="xh-btn" data-a="absorb">吸納靈石 20 → 修為</button>' : '') + '</div>'; }
  return h;
}
// 2 Hz while the sheet is open (§8.2): rebuild column 1 only when its html changed (bar %, 調息 countdown, nearby 妖物 …)
let shPollT = 0;
function sheetPoll() {
  const t = performance.now(); if (t - shPollT < 500) return; shPollT = t;
  const R = XX.realm && XX.realm.ready ? XX.realm : null; if (!R || !XX.DB || !XX.DB.realm2 || SH.busy) return;
  let h = ''; try { h = shHead() + realmC1(R); } catch (e) { XX.logErr('hud.sheetPoll', e); return; }
  if (h !== SH.c1h) { SH.c1h = h; SH.c1.innerHTML = h; }
}
const shHead = () => XX.hero && XX.hero.sheetTag && XX.hero.sheetTag() ? '<div class="sh-nm">' + esc(XX.hero.sheetTag()) + '</div>' + (XX.hero.modsText && XX.hero.modsText() ? '<div class="sh-md"><b>命格・靈根</b>　' + esc(XX.hero.modsText()) + '</div>' : '') : '';
function renderSheet() {
  const DBx = XX.DB; SH.dirty = false; if (!DBx) { SH.c1.innerHTML = '<div class="sh-tip">資料尚未載入。</div>'; return; }
  const lv = PL.lv | 0, L = DBx.level(lv) || {}, tier = L.tier || 1, rn = resName();
  let need = 0; try { need = +C.expToNext(lv) || 0; } catch (e) { need = 0; }
  const mx = lv >= DBx.maxLevel, ek = mx || need <= 0 ? 1 : clamp((PL.exp || 0) / need, 0, 1);
  const rg = {}; for (let i = 1; i <= DBx.maxLevel; i++) { const t = DBx.levels[i].tier; (rg[t] || (rg[t] = [i, i]))[1] = i; }
  let lad = ''; for (const r of DBx.realms) lad += '<li class="' + (r.tier < tier ? 'done' : r.tier === tier ? 'cur' : '') + '">' + esc(r.name) + '<span>' + (rg[r.tier] ? rg[r.tier][0] + '–' + rg[r.tier][1] + ' 級' : '') + '</span></li>';
  const nx = DBx.realms.find(r => r.tier === tier + 1);
  const RLx = XX.realm && XX.realm.ready ? XX.realm : null, RTx = DBx.realm2;
  let c1 = null;
  if (RLx && RTx) c1 = realmC1(RLx);      // [realms] STEP 3 full panel (§8.2)
  if (c1 != null) { SH.c1h = shHead() + c1; SH.c1.innerHTML = SH.c1h; } else SH.c1.innerHTML = (XX.hero && XX.hero.sheetTag && XX.hero.sheetTag() ? '<div class="sh-nm">' + esc(XX.hero.sheetTag()) + '</div>' + (XX.hero.modsText && XX.hero.modsText() ? '<div class="sh-md"><b>命格・靈根</b>　' + esc(XX.hero.modsText()) + '</div>' : '') : '') + '<div class="sh-h">境界</div><div class="sh-rl"><div class="tab">' + vert(L.realm || PL.realm || '') + '</div><div class="inf"><div class="lv"><small>等級</small>' + lv + '</div><div class="sub">' + esc(L.sub || '') + '</div><div class="trk">' + (L.track === 'immortal' ? '仙道' : '武道') + '・修' + esc(rn) + '</div></div></div>' +
    '<div class="sh-xp"><div class="xh-bar"><i style="transform:scaleX(' + ek.toFixed(4) + ')"></i></div><div class="tx"><span>修為</span><span>' + (mx ? '圓滿' : fmt(PL.exp) + ' / ' + fmt(need)) + '</span></div></div>' +
    '<ul class="sh-lad">' + lad + '</ul>' + (nx && rg[nx.tier] ? '<div class="sh-nx">下一重境界：<b>' + esc(nx.name) + '</b>（' + rg[nx.tier][0] + ' 級突破）</div>' : '<div class="sh-nx">已臻此卷至高境界。</div>');
  const ps = pendSum(), left = (PL.statPts | 0) - ps;
  let rows = '';
  for (const id of DBx.statIds) {
    const st = DBx.stat[id], p = SH.pend[id] | 0;
    const RLs = XX.realm && XX.realm.ready ? XX.realm : null, mort = RLs && RLs.state().m.r === 0;
    let eff = (st.effects || []).filter(e => !RLs || e.target !== 'max_resource').slice(0, 4).map(e => (e.target === 'max_resource' ? rn : TGT_N[e.target] || e.target) + ' +' + e.perPoint + (/pct|penetration|tenacity|potency|bonus/.test(e.target) ? '%' : '')).join('・');
    if (RLs) { const x = id === 'vitality' && mort ? '體力 +4' : id === 'spirit' && !mort ? '內力 +8' + (RLs.hasImmortal() ? '・靈力 +8' : '') : ''; if (x) eff = x + (eff ? '・' + eff : ''); }   // [realms] the bar formulas of §2.4 (62 derive)
    rows += '<div class="sh-row" title="' + esc(st.desc) + '"><div class="n">' + esc(st.name) + '</div><div><div class="v">' + (PL.stats ? PL.stats[id] | 0 : 0) + (p ? '<i>+' + p + '</i>' : '') + '</div><div class="e">' + esc(eff) + '</div></div>' +
      '<div class="pm"><button type="button" data-s="' + id + '" data-d="-1"' + (p > 0 ? '' : ' disabled') + ' aria-label="減少">−</button><button type="button" data-s="' + id + '" data-d="1"' + (left > 0 ? '' : ' disabled') + ' aria-label="增加">＋</button></div></div>';
  }
  const anyAlloc = PL.alloc && Object.keys(PL.alloc).some(k => PL.alloc[k] > 0);
  SH.c2.innerHTML = '<div class="sh-h">六維屬性<small>可用屬性點<b>' + left + '</b></small></div>' + rows +
    '<div class="sh-acts"><button type="button" class="xh-btn pri" data-a="ok"' + (ps ? '' : ' disabled') + '>確認分配</button><button type="button" class="xh-btn" data-a="undo"' + (ps ? '' : ' disabled') + '>還原</button><button type="button" class="xh-btn" data-a="respec"' + (anyAlloc ? '' : ' disabled') + '>洗點重修</button></div>' +
    '<div class="sh-tip">' + (TOUCH ? '點按 ＋ 預覽加點，確認後生效。' : '點按 ＋ 預覽加點（按住 Shift 一次 5 點），確認後生效。') + '</div>';
  const cur = snapD(), nw = previewD();
  let der = '';
  for (const [k, n, t] of DER) {
    const a = cur[k], b = nw ? nw[k] : a, ch = nw && Math.abs(b - a) > (t === 'i' ? .5 : .04);
    der += kv(n.replace('@', rn), ch ? dFmt(a, t, true) + '<i' + (b < a ? ' class="dn"' : '') + '>→ ' + dFmt(b, t) + '</i>' : dFmt(a, t));
  }
  let masH = '';
  if (XX.mastery && XX.mastery.summary) {
    const sm = XX.mastery.summary();
    masH = '<div class="sh-mas"><div class="sh-h">功法底蘊<small>已習常駐・持' + esc(sm.weaponName) + '・' + sm.learnedCount + ' 招</small></div>' +
      (sm.items.length ? '<div class="sh-mg">' + sm.items.map(it => '<div class="mi' + (it.active ? '' : ' off') + '" title="' + (it.cond ? esc(it.condText + '時生效') : '無條件常駐') + (it.capped ? '｜軟上限前 ' + XX.mastery.fmtPct(it.raw) : '') + '"><span>' + esc(it.label) + (it.cond && !it.active ? '（未持）' : '') + '</span><b>' + XX.mastery.fmtPct(it.value) + (it.hardCapped ? '<small>滿</small>' : it.capped ? '<small>緩</small>' : '') + '</b></div>').join('') + '</div>' : '<div class="none">習得功法後，未裝備亦常駐加成。</div>') + '</div>';
  }
  SH.c3.innerHTML = '<div class="sh-h">衍生屬性' + (nw ? '<small style="color:var(--jade)">預覽中</small>' : '') + '</div><div class="sh-der">' + der + '</div>' + masH;
}
shEl.addEventListener('click', guard(e => {
  const cb = e.target.closest ? e.target.closest('input[data-a=brkpill]') : null;
  if (cb) { SH.pill = !!cb.checked; renderSheet(); return; }
  const cj = e.target.closest ? e.target.closest('input[data-a=jy],input[data-a=brkpillI]') : null;     // [realms STEP 5] 機緣 / 輔丹
  if (cj) { if (cj.dataset.a === 'jy') SH.jy[cj.dataset.k] = !!cj.checked; else SH.pillI = !!cj.checked; renderSheet(); return; }
  const sm = e.target.closest ? e.target.closest('.sh-bk summary') : null;     // [realms] keep 明細 open across re-renders
  if (sm) { const d = sm.parentNode; SH.det = !(d && d.open); return; }
  const fc = e.target.closest ? e.target.closest('input[data-a=focus]') : null;
  if (fc) { const R = XX.realm; if (R && R.setFocus && R.setFocus(fc.value)) uiToast('主修：' + ({ mix: '仙武同修', m: '武道為主', i: '仙道為主' }[fc.value] || '')); renderSheet(); return; }
  const b = e.target.closest ? e.target.closest('button[data-s],button[data-a]') : null; if (!b) return;
  if (b.dataset.a === 'goto') { const k = SH.c1.querySelector('.sh-bk'); if (k && k.scrollIntoView) k.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
  if (b.dataset.a === 'absorb') { const R = XX.realm; if (R && R.absorbStones) R.absorbStones(); renderSheet(); return; }
  if (b.dataset.a === 'brk') { const R = XX.realm; if (R && R.attempt) { const id = b.dataset.id, o = id === 'T4' ? jyOpts() : /^T[567]$/.test(id) ? { pill: !!SH.pillI } : { pill: !!SH.pill }; closeModal(); R.attempt(id, o); SH.pill = false; SH.pillI = false; SH.jy = {}; } return; }     // [realms]
  if (b.dataset.s) {
    const id = b.dataset.s, d = +b.dataset.d, step = e.shiftKey ? 5 : 1, left = (PL.statPts | 0) - pendSum();
    if (d > 0) SH.pend[id] = (SH.pend[id] | 0) + Math.min(step, left); else SH.pend[id] = Math.max(0, (SH.pend[id] | 0) - step);
  } else if (b.dataset.a === 'ok') {
    let n = 0; for (const k in SH.pend) if (SH.pend[k] > 0 && C.allocateStat && C.allocateStat(k, SH.pend[k])) n += SH.pend[k];
    SH.pend = {}; if (n) uiToast('屬性分配完成　+' + n);
  } else if (b.dataset.a === 'undo') SH.pend = {};
  else if (b.dataset.a === 'respec') { confirmBox('洗去全部已分配的屬性點，重新修習？', '洗點重修', () => { SH.pend = {}; try { C.respec && C.respec('stats'); } catch (er) { XX.logErr('hud.respec', er); } uiToast('屬性點已全數返還'); renderSheet(); }); return; }
  renderSheet();
}, 'sheet'));
M.panels.sheet = { el: shEl, open() { SH.pend = {}; renderSheet(); }, close() { SH.pend = {}; } };
XX.on('statsChanged', () => { if (!SH.busy && M.cur === 'sheet') SH.dirty = true; });
XX.on('levelup', () => { if (M.cur === 'sheet') SH.dirty = true; });
XX.on('realmLevel', () => { if (M.cur === 'sheet') SH.dirty = true; });     // [realms]
XX.on('breakthrough', () => { if (M.cur === 'sheet') SH.dirty = true; });
XX.on('breakAttempt', () => { if (M.cur === 'sheet') SH.dirty = true; });
XX.on('cultivate', () => { if (M.cur === 'sheet') SH.dirty = true; });

// ---------------------------------------------------------------------------------------------------------------
// onboarding hints
// ---------------------------------------------------------------------------------------------------------------
const hEl = $('#xhHint'); shield(hEl);
const hintFlag = { moved: 0, atk: false, skill: false, dodge: false, lock: false, fly: false, book: false, lx: null, lz: null };
const hint = { cur: null, t0: 0, next: 0, acc: 0 };
const K2 = a => '<span class="xh-kbd">' + esc(a) + '</span>';
const nearEnemy = r => { const l = XX.enemies; if (!l) return false; for (let i = 0; i < l.length; i++) { const e = l[i]; if (e && e.alive && XX.dist2(e.x, e.z, P.x, P.z) < r * r) return true; } return false; };
const HINTS = [
  { id: 'move', t: '行走江湖', d: () => TOUCH ? '左下拖曳搖桿移動，推到底即奔跑；右側拖曳轉動視角。' : K2('W') + K2('A') + K2('S') + K2('D') + ' 移動，按住 ' + K2('Shift') + ' 奔跑；拖曳滑鼠轉動視角，滾輪縮放。', ok: () => hintFlag.moved > 8 },
  { id: 'jump', t: '輕功', d: () => TOUCH ? '按 ' + K2('跳') + ' 躍起，空中再按可二段跳。' : K2(keyName('jump')) + ' 跳躍，空中再按一次可二段跳。', ok: () => hintFlag.jump },
  { id: 'talk', t: '交談', when: () => { try { return !!(XX.playerFx && XX.playerFx.currentInteractable && XX.playerFx.currentInteractable()); } catch (e) { return false; } }, d: () => TOUCH ? '點一下畫面中央的提示，即可與人交談或查看物件。' : '靠近人物或物件時按 ' + K2(keyName('interact')) + ' 交談、查看。', ok: () => hintFlag.talk },   // [XX town]
  { id: 'atk', t: '出招', when: () => nearEnemy(26) || hintFlag.moved > 60, d: () => TOUCH ? '按 ' + K2('攻') + ' 施展普攻三連，命中可回復' + resName() + '。' : '點擊左鍵或 ' + K2(keyName('attack')) + ' 施展普攻三連，命中可回復' + resName() + '。', ok: () => hintFlag.atk },
  { id: 'skill', t: '功法', when: () => nearEnemy(22) || hintFlag.atk, d: () => TOUCH ? '右下的圓形技能鈕可施展近戰、遠程與增益功法。' : K2(keyName('melee')) + ' 近戰技、' + K2(keyName('ranged')) + ' 遠程技、' + K2(keyName('buff')) + ' 增益技，留意冷卻與' + resName() + '消耗。', ok: () => hintFlag.skill },
  { id: 'dodge', t: '瞬步', when: () => nearEnemy(14), d: () => (TOUCH ? '敵人蓄力時按 ' + K2('閃') : '敵人蓄力時按 ' + K2(keyName('dodge'))) + ' 閃避，瞬步期間免疫傷害。', ok: () => hintFlag.dodge },
  { id: 'lock', t: '鎖定', when: () => nearEnemy(16) && hintFlag.atk, d: () => (TOUCH ? '按 ' + K2('鎖') : '按 ' + K2(keyName('lock')) + ' 或滑鼠中鍵') + ' 鎖定目標，再按切換下一個。', ok: () => hintFlag.lock },
  { id: 'fly', t: '御劍', when: () => hintFlag.jump && hintFlag.moved > 40 && !nearEnemy(30), d: () => TOUCH ? '二段跳後再按一次 ' + K2('跳') + ' 即可御劍飛行；' + K2('▼') + ' 下降，輕點 ' + K2('跳') + ' 收劍。飛行會消耗' + resName() + '。' : '二段跳後再按一次 ' + K2(keyName('jump')) + ' 御劍飛行；按住升空、' + K2(keyName('descend')) + ' 下降，輕點收劍。飛行會消耗' + resName() + '。', ok: () => hintFlag.fly },
  { id: 'book', t: '修習', when: () => { const R = XX.realm && XX.realm.ready ? XX.realm.state() : null; return (R ? R.m.lv >= 2 || R.m.r > 0 : (PL.lv | 0) >= 2) || (PL.skillPts | 0) > 3; }, d: () => TOUCH ? '升級可得屬性點與技能點：按右上 ' + K2('技') + ' 修習功法，' + K2('人') + ' 分配六維。' : '升級可得屬性點與技能點：' + K2(keyName('skillBook')) + ' 開啟技能書修習功法，' + K2(keyName('sheet')) + ' 分配六維屬性。', ok: () => hintFlag.book }
];
function hintShow(hn) { hint.cur = hn; hint.t0 = performance.now(); hEl.innerHTML = '<span class="xh-seal">引</span><div class="bd"><b>' + esc(hn.t) + '</b>' + hn.d() + '<br><button type="button" class="sk">不再提示</button></div>'; hEl.classList.add('on'); }
function hintHide() { hEl.classList.remove('on'); hint.cur = null; }
hEl.addEventListener('click', guard(e => { if (e.target.classList && e.target.classList.contains('sk')) { SET.hints = false; saveSet(); hintHide(); uiToast('已關閉新手指引（可於選單重新開啟）'); syncSegs(); } }, 'hintSkip'));
function hintTick(raw) {
  if (hintFlag.lx != null) { const d = Math.hypot(P.x - hintFlag.lx, P.z - hintFlag.lz); if (d < 5) hintFlag.moved += d; }
  hintFlag.lx = P.x; hintFlag.lz = P.z;
  if (P.atk > 0) hintFlag.atk = true; if (P.fly) hintFlag.fly = true;
  if (XX.isHardLock && XX.isHardLock()) hintFlag.lock = true;
  hint.acc += raw; if (hint.acc < .3) return; hint.acc = 0;
  if (!SET.hints) { if (hint.cur) hintHide(); return; }
  const now = performance.now();
  if (hint.cur) {
    if ((now - hint.t0 > 1800 && hint.cur.ok()) || now - hint.t0 > 60000) { SET.tut[hint.cur.id] = 1; saveSet(); hintHide(); hint.next = now + 1600; }
    return;
  }
  if (now < hint.next) return;
  for (const hn of HINTS) { if (SET.tut[hn.id]) continue; if (hn.ok()) { SET.tut[hn.id] = 1; continue; } if (!hn.when || hn.when()) { hintShow(hn); break; } }
}
XX.on('jump', () => { hintFlag.jump = true; }); XX.on('doubleJump', () => { hintFlag.jump = true; }); XX.on('townTalk', () => { hintFlag.talk = true; });
XX.on('dodge', () => { hintFlag.dodge = true; }); XX.on('skillCast', () => { hintFlag.skill = true; }); XX.on('flyStart', () => { hintFlag.fly = true; });

// ---------------------------------------------------------------------------------------------------------------
// state, keys, zone banners, frame loop
// ---------------------------------------------------------------------------------------------------------------
function zoneSub(z) {
  const lv = z.lv && !z.safe ? '　' + zLv(z) : '';
  if (z.kind === 'trial') return '登仙試煉・競者攔路';   // [XX route] 千級天梯
  if (z.kind === 'meadow') return '野兔出沒・凡人可獵';   // [realms] 凡人境 meadows
  return z.kind === 'boss' ? '凶地・首領盤踞' + lv : z.safe ? (z.kind === 'scenic' ? '山水勝境・妖邪不侵' : z.kind === 'town' ? '凡塵水鄉・妖邪不侵' : '宗門淨地・妖邪不侵') : z.kind === 'scenic' ? '山水勝境' + lv : '妖獸出沒' + lv;
}
let lastZone = '';
function zoneBanner(z) { if (!z || !z.name) return; lastZone = z.name; banner(z.name, zoneSub(z), z.kind === 'boss' ? 'cin' : ''); }
{ // [integration] remember the position every few seconds: on the ground, alive, out of combat
  let posT = 0;
  XX.reg('tick', function hudSavePos(dt, raw) {
    posT += raw; if (posT < 4) return; posT = 0;
    const p = S.player; if (XX.state !== 'play' || PL.dead || p.air || p.fly || p.swim) return;
    if (XX.enemySys && XX.enemySys.inCombat) return;
    XX.save.set('pos', { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), yaw: +p.yaw.toFixed(3), cy: +S.cam.yaw.toFixed(3) });
  }, 'hudSavePos');
}
XX.on('enterZone', z => { if (XX.state !== 'play' || !z || z.name === lastZone) return; zoneBanner(z); });
XX.autoPause = false;
XX.on('escape', () => {
  if (M.over) { confirmCb = null; closeOver(); return; }
  if (M.cur) { if (M.cur === 'book' && BK.det.classList.contains('show') && innerWidth <= 760) { BK.det.classList.remove('show'); return; } closeModal(); return; }
  if (XX.state === 'play') openModal('pause');
});
const UI_ST = { states: ['play', 'paused'] };
XX.bind('skillBook', () => { if (!M.over) openModal('book'); }, UI_ST);
XX.bind('sheet', () => { if (!M.over) openModal('sheet'); }, UI_ST);
XX.bind('map', () => { if (!M.over) openModal('map'); }, UI_ST);
XX.bind('bag', () => { if (!M.over) { if (M.cur === 'talk' && TK.bag) closeModal(); else openBag(); } }, UI_ST);
XX.on('state', (s, prev) => {
  D.body.dataset.xs = s;
  if (typeof setQuickMenu === 'function' && s !== 'play') setQuickMenu(false);
  if (s === 'dead') { closeOver(); if (M.cur) closeModal(true); hideTip(); dEl.classList.add('on'); hintHide(); }
  else dEl.classList.remove('on');
  if (s === 'title') { closeOver(); if (M.cur) closeModal(true); showTitle(); hintHide(); }
  else if (prev === 'title') tEl.classList.remove('on');
  if (s === 'play' && M.cur) closeModal(true);
});
XX.on('respawn', () => { dEl.classList.remove('on'); });
XX.on('playerDead', () => { BQ.length = 0; });
D.addEventListener('pointerdown', e => { const t = e.target; if (t && t.closest && t.closest('#xpPrompt')) { e.stopPropagation(); try { XX.press('interact'); } catch (er) { /* guarded by core */ } } }, true);

let mapAcc = 1, slowN = 0;
const PROF = { n: 0, dom: 0, overlay: 0, map: 0, hint: 0 };   // [integration] cumulative ms per section (XX.hud.prof)
XX.drawUI.push(function hudFrame() {
  const raw = Math.min(XX.rawDt || 0, .1), st = XX.state;
  if (st === 'title' || M.cur) { drawOverlay(0, false); if (M.cur === 'sheet') { if (SH.dirty) renderSheet(); else sheetPoll(); } return; }
  const pr = PROF, t0 = performance.now();
  updPF(); updSlots(); updBuffs(); updTarget(); updStep();
  if (++slowN >= 12) { slowN = 0; updSlow(); }
  const t1 = performance.now();
  drawOverlay(st === 'paused' ? 0 : raw, true);
  const t2 = performance.now();
  mapAcc += raw; if (mapAcc >= 1 / TUNE.mapHz) { mapAcc = 0; drawMini(); }
  const t3 = performance.now();
  if (st === 'play') hintTick(raw);
  pr.n++; pr.dom += t1 - t0; pr.overlay += t2 - t1; pr.map += t3 - t2; pr.hint += performance.now() - t3;
});
XX.onReady(function hudInit() {
  try { buildMapLayer(); } catch (e) { XX.logErr('hud.map', e); }
  try { if (SET.quality && SET.quality !== curQ() && !/swiftshader|llvmpipe|software/i.test(typeof gpuName === 'string' ? gpuName : '')) applyQ(SET.quality); } catch (e) { XX.logErr('hud.q', e); }
  try { if (SET.quality === 'auto') XX.qualityAuto = true; if (SET.dynRes === false) applyDynRes(false); } catch (e) { XX.logErr('hud.dynRes', e); }
  try { if (SET.rscale != null && isFinite(SET.rscale) && !/swiftshader|llvmpipe|software/i.test(typeof gpuName === 'string' ? gpuName : '')) applyRScale(SET.rscale); } catch (e) { XX.logErr('hud.rscale', e); }
  try { if (SET.fsr && SET.fsr !== 'off') applyF(SET.fsr); } catch (e) { XX.logErr('hud.fsr', e); }   // applies on software GL too (the FSR path is the same)
  try { fpsEl.classList.toggle('on', !!SET.fps); } catch (e) { /* dom */ }
  try { if (SET.sfx === false) S.sfx = false; } catch (e) { /* engine */ }
  try { if (XX.atmo) { XX.atmo.set({film:SET.film??true,dof:SET.dof??1}); if (SET.weather) XX.atmo.weather(SET.weather,true); if (SET.tod && SET.tod !== 'morning') XX.atmo.preset(SET.tod); if (SET.post === false) XX.atmo.set({ post: false }); } } catch (e) { XX.logErr('hud.atmo', e); }
  try { if ('autoRespawn' in C) C.autoRespawn = false; } catch (e) { /* combat missing */ }
  syncSegs(); updSlow();
}, 'hudInit');
try { toast = function (m) { m = String(m == null ? '' : m); if (/glTF|鎖定|手機操作|☰|介面/.test(m)) return; uiToast(m); }; } catch (e) { /* engine toast not rebindable */ }


// ---------------------------------------------------------------------------------------------------------------
// [XX town] dialog scroll (talk): a dumb renderer — 85-town-life.js builds the content.
//   XX.ui.talk(d) with d = { seal, name, title, text, coins, choices:[c], cols:[{head, items:[c], none}], why, bag }
//   c = { label, note (price / count, right side), disabled, reason, pri, leave, act() -> next dialog | null (close) }
// ---------------------------------------------------------------------------------------------------------------
const tkEl = panel('xhTalk', '<span class="tk-seal xh-seal"></span><div class="tk-hd"><span class="tk-nm"></span><span class="tk-ti"></span><span class="tk-coin"></span></div>' +
  '<button type="button" class="xh-x" aria-label="離開">✕</button><div class="tk-tx"></div><div class="tk-ch"></div>');
const TK = { d: null, txt: '', n: 0, h: 0, keys: [], all: [], bag: false, openT: -1e9, seal: $('.tk-seal', tkEl), nm: $('.tk-nm', tkEl), ti: $('.tk-ti', tkEl), co: $('.tk-coin', tkEl), tx: $('.tk-tx', tkEl), ch: $('.tk-ch', tkEl) };
M.panels.talk = { el: tkEl, close() { clearInterval(TK.h); const d = TK.d; TK.d = null; TK.bag = false; if (d && typeof d.onClose === 'function') { try { d.onClose(); } catch (e) { XX.logErr('hud.talkClose', e); } } } };
function tkReveal(done) {
  clearInterval(TK.h);
  const L = TK.txt.length;
  if (done || L <= 1) { TK.n = L; TK.tx.textContent = TK.txt; return; }
  const step = Math.max(1, Math.ceil(L / 34));            // ≤ ~0.6 s whatever the length
  TK.n = 0; TK.tx.textContent = '';
  TK.h = setInterval(() => { try { TK.n = Math.min(L, TK.n + step); TK.tx.textContent = TK.txt.slice(0, TK.n); if (TK.n >= L) clearInterval(TK.h); } catch (e) { clearInterval(TK.h); } }, 17);
}
function tkBtn(c, parent, num) {
  const b = h('button', 'xh-btn' + (c.pri ? ' pri' : '') + (c.disabled ? ' dis' : '') + (c.leave ? ' leave' : ''), (num ? '<span class="k">' + num + '</span>' : '') + '<span class="l">' + esc(c.label) + (c.small ? '<small>' + esc(c.small) + '</small>' : '') + '</span>' + (c.note ? '<span class="p">' + esc(c.note) + '</span>' : ''), parent);
  b.type = 'button'; b.dataset.i = TK.all.length; TK.all.push(c);
  if (c.disabled && c.reason) b.title = c.reason;
  return b;
}
function talkShow(d) {
  if (!d || typeof d !== 'object') { if (M.cur === 'talk') closeModal(); return false; }
  const prev = TK.d; TK.d = d; TK.bag = !!d.bag; TK.all = []; TK.keys = [];
  if (prev && prev !== d && typeof prev.onLeave === 'function') { try { prev.onLeave(); } catch (e) { XX.logErr('hud.talkLeave', e); } }
  TK.seal.textContent = String(d.seal || (d.name || '　')[0]); TK.nm.textContent = d.name || ''; TK.ti.textContent = d.title || '';
  TK.co.textContent = d.coins != null ? '銅錢 ' + fmt(d.coins) + ' 文' + (d.stones != null ? '　靈石 ' + fmt(d.stones) : '') : '';
  const txt = String(d.text || ''); const same = txt === TK.txt && prev && prev.name === d.name; TK.txt = txt; tkReveal(same || d.instant);
  TK.ch.innerHTML = ''; let num = 0;
  if (d.cols && d.cols.length) {
    const g = h('div', 'tk-cols', null, TK.ch);
    for (const col of d.cols) { const box = h('div', null, '<h5>' + esc(col.head || '') + '</h5>', g); if (!col.items || !col.items.length) h('div', 'none', esc(col.none || '（無）'), box); else for (const c of col.items) tkBtn(c, box, 0); }
  }
  for (const c of d.choices || []) { const lv = !!c.leave; const b = tkBtn(c, TK.ch, lv ? 0 : (++num <= 9 ? num : 0)); if (!lv && num <= 9) TK.keys[num] = +b.dataset.i; }
  if (d.why) h('div', 'tk-why', esc(d.why), TK.ch);
  if (!(d.choices || []).some(c => c.leave)) tkBtn({ label: '離開', leave: true, act: () => null }, TK.ch, 0);
  if (M.cur !== 'talk') { TK.openT = performance.now(); openModal('talk'); }
  return true;
}
function tkPick(i) {
  const c = TK.all[i]; if (!c) return;
  if (TK.n < TK.txt.length) tkReveal(true);
  if (c.disabled) { if (c.reason) uiToast(c.reason); return; }
  let r = null; try { r = typeof c.act === 'function' ? c.act() : null; } catch (e) { XX.logErr('hud.talkAct', e); r = null; }
  if (r && typeof r === 'object') talkShow(r); else if (M.cur === 'talk') closeModal();
}
tkEl.addEventListener('click', guard(e => {
  const b = e.target.closest ? e.target.closest('button') : null;
  if (!b) { if (TK.n < TK.txt.length) tkReveal(true); return; }
  if (b.classList.contains('xh-x')) { closeModal(); return; }
  if (b.dataset.i != null) tkPick(+b.dataset.i);
}, 'talk'));
addEventListener('keydown', guard(e => {
  if (M.cur !== 'talk' || M.over || e.repeat) return;
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || '');
  if (m) { const i = TK.keys[+m[1]]; if (i != null) { e.preventDefault(); tkPick(i); } return; }
  // [L1] F / Enter / Space only finish the text; once it is shown, F / Enter close a dialog that has nothing to pick
  // (no numbered choice). They never pick a choice — paid, travel and quest choices need a number key or a click.
  // The key press that opened the dialog (same event, or a repeat within 250 ms) is ignored.
  if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'KeyF') {
    e.preventDefault();
    if (performance.now() - TK.openT < 250) return;
    if (TK.n < TK.txt.length) tkReveal(true);
    else if (e.code !== 'Space' && TK.keys.length <= 1) closeModal();
  }
}, 'talkKeys'));
function openBag() { try { const t = XX.townLife; if (t && t.openBag) return t.openBag(); } catch (e) { XX.logErr('hud.bag', e); } uiToast('行囊空空'); return false; }
// fade to black and back (rest / ferry); mid() runs while the screen is black
const fdEl = h('div', null, null, D.body); fdEl.id = 'xhFade';
function fade(ms, mid) {
  ms = Math.max(200, +ms || 900); fdEl.classList.add('on');
  setTimeout(guard(() => { try { if (mid) mid(); } finally { setTimeout(() => fdEl.classList.remove('on'), Math.max(120, ms - 450)); } }, 'fadeMid'), 460);
}
// ---------------------------------------------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------------------------------------------
Object.assign(XX.ui, {
  toast: uiToast, floatText, banner, prompt, realmBanner, zoneBanner,
  open: openModal, close: () => { closeOver(); closeModal(); }, isOpen: () => M.over || M.cur || null, confirm: confirmBox,
  skillIcon, showTip: showTipHTML, hideTip,
  talk: talkShow, talkOpen: () => M.cur === 'talk', talkClose: () => { if (M.cur === 'talk') closeModal(); }, fade, deathText,   // [XX town]
  cards   // [XX route]
});
XX.on('interactFocus', () => { try { syncTalkBtn(); } catch (e) { /* */ } });
addEventListener('keydown', e => {
  if (e.code === 'Escape' && qmEl && qmEl.classList.contains('on')) { setQuickMenu(false); }
});
XX.hud = { prof: PROF, tune: TUNE, settings: SET, hints: HINTS, start: doStart, setQuickMenu, refresh() { pc.lv = -1; pc.hp = -1; pc.mp = -1; pc.exp = -1; for (const s of SL) s.id = undefined; if (M.cur === 'book') bookRefresh(); if (M.cur === 'sheet') renderSheet(); }, rebuildMap: buildMapLayer, float: { get live() { return ftLive; } } };
D.body.dataset.xs = 'title';
XX.setState('title');
if (XX.state === 'title') showTitle();
