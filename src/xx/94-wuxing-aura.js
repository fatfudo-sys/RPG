// 94-wuxing-aura.js — 全面五行系統（相生相剋、地形五行、裝備五行、靈田親和）
//                   ＆ 全圖動態靈氣場（宗門衰減場、洞府/山林熱點、每 5 分鐘 ×0.5~×5.0 潮汐、探靈術 V 與尋脈道具）
const XX = window.XX; if (!XX) return;
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const hyp = Math.hypot;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

if (Array.isArray(XX.EVENTS)) {
  for (const ev of ['auraTide', 'auraScan']) {
    if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);
  }
}

// =====================================================================================================
// 1. 五行核心（XX.wuxing）：金・木・水・火・土
// =====================================================================================================
const EL5 = ['metal', 'wood', 'water', 'fire', 'earth'];
const EL_NAME = {
  metal: '金', wood: '木', water: '水', fire: '火', earth: '土',
  ice: '冰', lightning: '雷', poison_yin: '毒', holy_zen: '佛',
  balanced: '調和', physical: '物理'
};
const EL_COL = {
  metal: '#ffd86b', wood: '#6ad98a', water: '#5cb8ff', fire: '#ff7b4a', earth: '#d4a359',
  ice: '#98e4ff', lightning: '#b88cff', poison_yin: '#a864d8', holy_zen: '#ffeeb0',
  balanced: '#e6f5e8', physical: '#d8dde0'
};
const EL_RGB = {
  metal: [1.0, 0.85, 0.42], wood: [0.42, 0.86, 0.54], water: [0.36, 0.72, 1.0],
  fire: [1.0, 0.48, 0.28], earth: [0.84, 0.64, 0.35],
  ice: [0.65, 0.9, 1.0], lightning: [0.74, 0.56, 1.0], poison_yin: [0.66, 0.38, 0.85],
  holy_zen: [1.0, 0.92, 0.68], balanced: [0.9, 0.96, 0.91]
};
// 異屬性對應主五行
const EXOTIC_MAP = { ice: 'water', lightning: 'metal', poison_yin: 'wood', holy_zen: 'earth', physical: null };
// 相剋：金剋木、木剋土、土剋水、水剋火、火剋金
const COUNTERS = { metal: 'wood', wood: 'earth', earth: 'water', water: 'fire', fire: 'metal' };
// 相生：木生火、火生土、土生金、金生水、水生木
const GENERATES = { wood: 'fire', fire: 'earth', earth: 'metal', metal: 'water', water: 'wood' };

function base5(el) {
  if (!el) return null;
  if (EL5.indexOf(el) >= 0) return el;
  if (el === 'balanced') return 'balanced';
  return EXOTIC_MAP[el] || null;
}

function label(el) { return EL_NAME[el] || '無'; }
function color(el) { return EL_COL[el] || '#d8dde0'; }
function rgb(el) { return EL_RGB[el] || [0.85, 0.9, 0.92]; }

function counterMod(atkEl, defEl) {
  if (!atkEl || !defEl) return 1.0;
  try {
    if (XX.DB && XX.DB.elementMod) {
      const m = XX.DB.elementMod(atkEl, defEl);
      if (m && m !== 1) return m;
    }
  } catch (e) { /* db */ }
  const a = base5(atkEl), d = base5(defEl);
  if (!a || !d || a === 'balanced' || d === 'balanced') return 1.0;
  if (COUNTERS[a] === d) return 1.25;
  if (COUNTERS[d] === a) return 0.85;
  return 1.0;
}

const ZONE_EL = {
  sect: 'balanced',
  swordTomb: 'metal',
  swordRoad: 'metal',
  bamboo: 'wood',
  forestW: 'wood',
  forestDeep: 'wood',
  forestEdge: 'wood',
  shrineWood: 'wood',
  pagodaE: 'wood',
  lake: 'water',
  coldPool: 'water',
  maple: 'fire',
  north: 'earth',
  den: 'earth',
  tianti: 'earth',
  town: 'earth',
  camp: 'earth',
  meadowE: 'wood',
  meadowW: 'earth'
};

function zoneAtPos(x, z) {
  const zones = XX.world && XX.world.zones;
  if (!Array.isArray(zones)) return null;
  let best = null, bp = -999;
  for (let i = 0; i < zones.length; i++) {
    const zn = zones[i];
    if (!zn) continue;
    let inside = false;
    if (zn.r != null) inside = hyp(x - zn.x, z - zn.z) <= zn.r;
    else if (zn.x0 != null) inside = x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1;
    if (inside && (zn.prio || 0) >= bp) { bp = zn.prio || 0; best = zn; }
  }
  return best;
}

function terrainAt(x, z) {
  const px = x != null ? x : (XX.player && XX.player.x) || 0;
  const pz = z != null ? z : (XX.player && XX.player.z) || 0;
  try {
    if (XX.world && XX.world.isWater && XX.world.isWater(px, pz)) return 'water';
  } catch (e) { /* world */ }
  const zn = zoneAtPos(px, pz);
  if (zn) {
    if (zn.element && (EL5.indexOf(zn.element) >= 0 || zn.element === 'balanced')) return zn.element;
    if (ZONE_EL[zn.id]) return ZONE_EL[zn.id];
  }
  if (hyp(px, pz) < 55) return 'balanced';
  return 'earth';
}

function terrainMod(el, x, z) {
  const tEl = terrainAt(x, z);
  const b = base5(el);
  if (tEl === 'balanced') return { dmgMult: 1.08, costMult: 0.95, relation: 'balanced', terrainEl: tEl };
  if (!b || b === 'balanced') return { dmgMult: 1.0, costMult: 1.0, relation: 'none', terrainEl: tEl };
  if (b === tEl) return { dmgMult: 1.15, costMult: 0.90, relation: 'same', terrainEl: tEl };
  if (GENERATES[tEl] === b) return { dmgMult: 1.10, costMult: 0.95, relation: 'gen', terrainEl: tEl };
  if (COUNTERS[tEl] === b) return { dmgMult: 0.90, costMult: 1.05, relation: 'counter', terrainEl: tEl };
  return { dmgMult: 1.0, costMult: 1.0, relation: 'neutral', terrainEl: tEl };
}

function playerEquipElement(slot) {
  try {
    const TL = XX.townLife;
    if (!TL || !TL.gear) return null;
    const g = TL.gear()[slot || 'blade'];
    if (!g || !g.id) return null;
    const cm = XX.craft && XX.craft.gearMeta ? XX.craft.gearMeta(g.id) : null;
    if (cm && cm.elem) return cm.elem;
    const it = TL.items && TL.items[g.id];
    return (it && it.element) || null;
  } catch (e) { return null; }
}

function defenseMod(atkEl) {
  const defEl = playerEquipElement('robe');
  if (!atkEl || !defEl) return 1.0;
  const a = base5(atkEl), d = base5(defEl);
  if (!a || !d || a === 'balanced' || d === 'balanced') return 1.0;
  if (COUNTERS[d] === a) return 0.85; // 法袍克制來襲屬性 → 減傷 15%
  if (COUNTERS[a] === d) return 1.15; // 來襲屬性克制法袍 → 增傷 15%
  return 1.0;
}

function cropMod(cropEl, plotEl) {
  const c = base5(cropEl), p = base5(plotEl);
  if (!c || !p) return { speed: 1, qualBonus: 0, qtyBonus: 0, relation: 'neutral' };
  if (p === 'balanced') return { speed: 1.18, qualBonus: 0.08, qtyBonus: 0, relation: 'balanced' };
  if (c === p) return { speed: 1.35, qualBonus: 0.14, qtyBonus: 1, relation: 'same' };
  if (GENERATES[p] === c) return { speed: 1.18, qualBonus: 0.07, qtyBonus: 0, relation: 'gen' };
  if (COUNTERS[p] === c) return { speed: 0.75, qualBonus: -0.05, qtyBonus: 0, relation: 'counter' };
  return { speed: 1, qualBonus: 0, qtyBonus: 0, relation: 'neutral' };
}

XX.wuxing = {
  EL5, EL_NAME, EL_COL, EL_RGB, COUNTERS, GENERATES, EXOTIC_MAP,
  base5, label, color, rgb,
  counterMod, terrainAt, terrainMod,
  playerEquipElement, defenseMod, cropMod
};

// =====================================================================================================
// 2. 全圖空間靈氣 ＋ 每 5 分鐘動態潮汐（×0.5 ~ ×5.0）＋ 探靈術／尋脈道具
// =====================================================================================================
const TIDE_MS = 300000; // 5 分鐘
const SAVE_KEY = 'aura';

const HOTSPOTS = [
  { id: 'sect_core',   name: '雲夢主殿・洗靈池', x: 0,    z: 0,    r: 38, base: 2.8,  el: 'balanced' },
  { id: 'sect_plaza',  name: '雲夢宗廣場',       x: 0,    z: -25,  r: 48, base: 2.0,  el: 'balanced' },
  { id: 'pagoda_e',    name: '聽濤峰・藏經塔',   x: 112,  z: 14,   r: 36, base: 2.5,  el: 'wood' },
  { id: 'cold_cave',   name: '寒潭古洞',         x: -84,  z: 166,  r: 48, base: 2.7,  el: 'water' },
  { id: 'sword_tomb',  name: '劍冢劍脈',         x: 150,  z: 182,  r: 50, base: 2.9,  el: 'metal' },
  { id: 'maple_vein',  name: '落霞火脈',         x: 146,  z: -112, r: 58, base: 2.3,  el: 'fire' },
  { id: 'north_cave',  name: '後山靈洞',         x: -6,   z: 150,  r: 50, base: 2.4,  el: 'earth' },
  { id: 'tiger_rock',  name: '虎嘯岩靈脈',       x: -284, z: -246, r: 40, base: 2.1,  el: 'earth' },
  { id: 'deep_forest', name: '古林靈木源',       x: -248, z: -196, r: 50, base: 1.9,  el: 'wood' },
  { id: 'town_shrine', name: '煙雨鎮祠廟',       x: -12,  z: -265, r: 38, base: 1.15, el: 'earth' }
];

let SA = { compassUntil: 0, scanCd: 0 };
let serverOffsetMs = 0;
let debugTideOvr = null;
let lastEpoch = -1;

function loadState() {
  try {
    const raw = XX.save && XX.save.get ? XX.save.get(SAVE_KEY, null) : null;
    if (raw && typeof raw === 'object') {
      SA.compassUntil = +raw.compassUntil || 0;
    }
  } catch (e) { /* save */ }
}
function saveState() {
  try { if (XX.save && XX.save.set) XX.save.set(SAVE_KEY, { compassUntil: SA.compassUntil }); } catch (e) { /* save */ }
}
loadState();

function nowMs() { return Date.now() + serverOffsetMs; }
function epoch() { return Math.floor(nowMs() / TIDE_MS); }
function remainSec() {
  const r = TIDE_MS - (nowMs() % TIDE_MS);
  return Math.max(1, Math.ceil(r / 1000));
}

// 確定性雜湊 [0, 1)
function hash01(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// 每輪 5 分鐘確保至少 2 個熱點處於靈潮爆發期 (×3.0 ~ ×5.0)
function tideMapForEpoch(ep) {
  const out = Object.create(null);
  const ids = HOTSPOTS.map(h => h.id);
  for (const id of ids) {
    const u = hash01(ep + ':' + id);
    let m;
    if (u < 0.35) m = 0.5 + (u / 0.35) * 0.8;          // 0.50 ~ 1.30 (低潮/常態)
    else if (u < 0.78) m = 1.3 + ((u - 0.35) / 0.43) * 1.4; // 1.30 ~ 2.70 (充沛)
    else m = 2.7 + ((u - 0.78) / 0.22) * 2.3;          // 2.70 ~ 5.00 (爆發)
    out[id] = +clamp(m, 0.5, 5.0).toFixed(2);
  }
  // 強制挑選兩個爆發熱點
  const i1 = Math.floor(hash01(ep + ':surge1') * ids.length);
  let i2 = Math.floor(hash01(ep + ':surge2') * ids.length);
  if (i2 === i1) i2 = (i1 + 1) % ids.length;
  out[ids[i1]] = +Math.max(out[ids[i1]], 3.5 + hash01(ep + ':sv1') * 1.5).toFixed(2);
  out[ids[i2]] = +Math.max(out[ids[i2]], 3.0 + hash01(ep + ':sv2') * 1.4).toFixed(2);
  return out;
}

let cachedEpoch = -1, cachedMap = null;
function getTideMap() {
  const ep = epoch();
  if (ep !== cachedEpoch || !cachedMap) {
    cachedEpoch = ep;
    cachedMap = tideMapForEpoch(ep);
    if (lastEpoch >= 0 && lastEpoch !== ep) {
      toast('【靈脈潮汐】天地靈氣輪轉，各處靈氣倍率已刷新（×0.5～×5.0）！按 V 施展探靈術查看。');
      XX.emit('auraTide', { epoch: ep, map: cachedMap });
    }
    lastEpoch = ep;
  }
  return cachedMap;
}

function nearestHotspot(x, z) {
  let best = null, bd = 1e9;
  for (let i = 0; i < HOTSPOTS.length; i++) {
    const h = HOTSPOTS[i], d = hyp(x - h.x, z - h.z);
    if (d < bd) { bd = d; best = h; }
  }
  return { hs: best, dist: bd };
}

function baseAuraAt(x, z) {
  const dSect = hyp(x, z);
  // 越靠宗門中心越高：0m -> 1.65，120m -> 1.15，280m+ -> 0.72
  let base = dSect < 120 ? (1.65 - (dSect / 120) * 0.5) : Math.max(0.70, 1.15 - ((dSect - 120) / 260) * 0.45);
  let hsName = dSect < 55 ? '雲夢宗域' : '山野靈地';
  for (let i = 0; i < HOTSPOTS.length; i++) {
    const h = HOTSPOTS[i], d = hyp(x - h.x, z - h.z);
    if (d < h.r * 1.45) {
      const k = clamp(1 - d / (h.r * 1.45), 0, 1);
      const val = base + (h.base - base) * (k * k * (3 - 2 * k));
      if (val > base) { base = val; hsName = h.name; }
    }
  }
  return { base: +base.toFixed(2), hsName };
}

function tideAt(x, z) {
  if (debugTideOvr != null) return debugTideOvr;
  const map = getTideMap();
  const { hs } = nearestHotspot(x, z);
  if (hs && map[hs.id] != null) return map[hs.id];
  const cell = Math.floor(x / 80) + '_' + Math.floor(z / 80);
  const u = hash01(epoch() + ':c:' + cell);
  return +clamp(0.5 + u * 4.5, 0.5, 5.0).toFixed(2);
}

function at(x, z) {
  const px = x != null ? x : (XX.player && XX.player.x) || 0;
  const pz = z != null ? z : (XX.player && XX.player.z) || 0;
  const b = baseAuraAt(px, pz);
  const tide = tideAt(px, pz);
  let ch2Fb = 1.0;
  try { if (XX.ch2 && XX.ch2.feedbackBonus) ch2Fb = Math.max(0.5, +XX.ch2.feedbackBonus() || 1.0); } catch (e) { /* ch2 */ }
  const aura = +clamp(b.base * tide * ch2Fb, 0.35, 12.0).toFixed(2);
  return {
    base: b.base,
    tide,
    ch2Fb,
    aura,
    terrainEl: terrainAt(px, pz),
    hotspotName: b.hsName,
    epoch: epoch(),
    remainSec: remainSec()
  };
}

function effects(x, z) {
  const info = at(x, z);
  const a = info.aura;
  return {
    aura: a,
    tide: info.tide,
    terrainEl: info.terrainEl,
    hotspotName: info.hotspotName,
    cultMul: +clamp(a, 0.5, 5.0).toFixed(2),
    gatherExpMul: +clamp(0.7 + 0.35 * a, 0.6, 2.8).toFixed(2),
    gatherQualBonus: +clamp((a - 1) * 0.04, 0, 0.15).toFixed(3),
    mobExpMul: +clamp(0.75 + 0.35 * a, 0.6, 3.0).toFixed(2),
    farmSpeedMul: +clamp(0.6 + 0.4 * a, 0.5, 3.2).toFixed(2),
    mobPowMul: +clamp(0.85 + 0.18 * a, 0.8, 1.85).toFixed(2),
    rankBoost: +clamp((a - 1) * 0.28, 0, 1.5).toFixed(2)
  };
}

function rankedHotspots() {
  const map = getTideMap();
  const P = XX.player || { x: 0, z: 0 };
  return HOTSPOTS.map(h => {
    const t = debugTideOvr != null ? debugTideOvr : (map[h.id] || 1);
    const val = +(h.base * t).toFixed(2);
    const dist = Math.round(hyp(h.x - (P.x || 0), h.z - (P.z || 0)));
    const dx = h.x - (P.x || 0), dz = h.z - (P.z || 0);
    const dir = (Math.abs(dz) > Math.abs(dx) ? (dz > 0 ? '北' : '南') : '') + (Math.abs(dx) > 12 ? (dx > 0 ? '東' : '西') : '');
    return { id: h.id, name: h.name, el: h.el, base: h.base, tide: t, aura: val, dist, dir: dir || '此處' };
  }).sort((a, b) => b.aura - a.aura);
}

// =====================================================================================================
// 3. 靈氣雷達 HUD（#xxAuraHud）、探靈術（V）與尋脈道具
// =====================================================================================================
let hudEl = null, scanUntil = 0, showBoard = false;
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function fmtT(s) { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

function ensureHud() {
  if (hudEl || typeof document === 'undefined' || !document.body) return hudEl;
  const st = document.createElement('style');
  st.textContent =
    '#xxAuraHud{position:fixed;right:16px;top:172px;z-index:43;width:214px;padding:8px 11px;border-radius:10px;' +
    'background:rgba(14,22,20,.84);border:1px solid rgba(114,218,196,.42);color:#e6f6f0;' +
    'font-family:"Noto Serif TC","Songti TC",sans-serif;font-size:11.5px;line-height:1.55;' +
    'box-shadow:0 6px 18px rgba(0,0,0,.38);backdrop-filter:blur(4px);display:none;user-select:none}' +
    '#xxAuraHud.on{display:block}' +
    '#xxAuraHud .ah-top{display:flex;justify-content:space-between;align-items:center;font-weight:600;margin-bottom:3px}' +
    '#xxAuraHud .ah-el{padding:1px 6px;border-radius:4px;font-size:10.5px;background:rgba(255,255,255,.1)}' +
    '#xxAuraHud .ah-val{color:#7ee8c4;font-size:13px;font-weight:700}' +
    '#xxAuraHud .ah-sub{color:#b6cdc6;font-size:10.5px}' +
    '#xxAuraHud .ah-list{margin-top:5px;padding-top:5px;border-top:1px solid rgba(255,255,255,.12);font-size:10.5px}' +
    '#xxAuraHud .ah-row{display:flex;justify-content:space-between;gap:6px}' +
    '#xxAuraHud .ah-hot{color:#ffd86b}';
  document.head.appendChild(st);
  hudEl = document.createElement('div');
  hudEl.id = 'xxAuraHud';
  document.body.appendChild(hudEl);
  return hudEl;
}

function renderHud() {
  const el = ensureHud();
  if (!el) return;
  const now = Date.now();
  const active = XX.state === 'play' && (now < SA.compassUntil || now < scanUntil || showBoard);
  el.classList.toggle('on', active);
  if (!active) return;
  const info = at();
  const top = rankedHotspots().slice(0, showBoard ? 6 : 3);
  el.innerHTML =
    '<div class="ah-top"><span>' + esc(info.hotspotName) + '</span>' +
      '<span class="ah-el" style="color:' + color(info.terrainEl) + '">' + label(info.terrainEl) + '行</span></div>' +
    '<div>靈氣：<span class="ah-val">' + info.aura.toFixed(2) + '</span>　潮汐：<b style="color:' + (info.tide >= 3 ? '#ffd86b' : '#9ad6ff') + '">×' + info.tide.toFixed(2) + '</b></div>' +
    '<div class="ah-sub">基礎 ' + info.base.toFixed(2) + '・刷新倒數 ' + fmtT(info.remainSec) + (now < SA.compassUntil ? '・羅盤追蹤' : '') + '</div>' +
    '<div class="ah-list">' + top.map(h =>
      '<div class="ah-row"><span><span style="color:' + color(h.el) + '">[' + label(h.el) + ']</span> ' + esc(h.name) + '</span>' +
      '<span class="' + (h.tide >= 3 ? 'ah-hot' : '') + '">×' + h.tide.toFixed(1) + ' (' + h.dir + h.dist + 'm)</span></div>'
    ).join('') + '</div>';
}

function scan() {
  const now = Date.now();
  if (now < SA.scanCd) {
    toast('探靈術冷卻中（' + Math.ceil((SA.scanCd - now) / 1000) + ' 秒）');
    return { ok: false, reason: 'cooldown' };
  }
  SA.scanCd = now + 8000;
  scanUntil = now + 18000;
  const P = XX.player || { x: 0, y: 0, z: 0 };
  const info = at(P.x, P.z);
  const top = rankedHotspots().slice(0, 3);
  try {
    if (XX.xvfx && XX.xvfx.auraPulse) XX.xvfx.auraPulse(P, info.terrainEl, info.tide);
    else if (XX.fx && XX.fx.ring) XX.fx.ring({ x: P.x, y: (P.y || 0) + 0.15, z: P.z, r: 22, element: info.terrainEl === 'balanced' ? 'water' : info.terrainEl, dur: 1.0 });
  } catch (e) { /* fx */ }
  toast('【探靈術】' + info.hotspotName + '（' + label(info.terrainEl) + '行）靈氣 ' + info.aura.toFixed(2) + '・潮汐 ×' + info.tide.toFixed(2) + '｜最高熱點：' + (top[0] ? top[0].name + ' ×' + top[0].tide.toFixed(1) : '—'));
  renderHud();
  XX.emit('auraScan', { info, top });
  return { ok: true, info, top };
}

function activateCompass(sec) {
  SA.compassUntil = Date.now() + (sec || 600) * 1000;
  saveState();
  renderHud();
  toast('尋脈靈氣盤已啟用（' + Math.round((sec || 600) / 60) + ' 分鐘內即時顯示靈氣與五行潮汐）');
  return true;
}

function revealAllHotspots() {
  showBoard = true;
  scanUntil = Date.now() + 25000;
  renderHud();
  const top = rankedHotspots();
  toast('【測靈符】已顯現全圖靈脈！榜首：「' + top[0].name + '」靈氣 ' + top[0].aura.toFixed(2) + '（×' + top[0].tide.toFixed(2) + '）');
  setTimeout(() => { showBoard = false; renderHud(); }, 25000);
  return top;
}

if (typeof XX.every === 'function') {
  XX.every(1.0, () => {
    getTideMap();
    renderHud();
  }, 'auraTick');
}
if (typeof XX.on === 'function') {
  XX.on('state', renderHud);
  XX.on('saveModeChanged', () => { loadState(); renderHud(); });
}

if (typeof addEventListener === 'function') {
  addEventListener('keydown', e => {
    if (e.repeat || e.code !== 'KeyV') return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (XX.state === 'play') { e.preventDefault(); scan(); }
  });
}

XX.aura = {
  TIDE_MS,
  HOTSPOTS,
  epoch,
  remainSec,
  at,
  effects,
  rankedHotspots,
  scan,
  activateCompass,
  revealAllHotspots,
  load: loadState,
  setServerTime: ts => { if (Number.isFinite(+ts)) { serverOffsetMs = +ts - Date.now(); cachedEpoch = -1; } },
  setDebugTide: m => { debugTideOvr = m == null ? null : +m; renderHud(); },
  renderHud,
  resetForTest: () => { debugTideOvr = null; SA.compassUntil = 0; SA.scanCd = 0; scanUntil = 0; showBoard = false; saveState(); renderHud(); }
};
