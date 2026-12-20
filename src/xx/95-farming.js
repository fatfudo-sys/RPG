// 95-farming.js — 靈田種田系統（煙雨鎮西園、雲夢外門藥圃、內門五行園、聽濤天階仙田，共 24 塊 3D 靈田）
//   連動五行親和（XX.wuxing.cropMod）、動態靈氣潮汐（XX.aura.effects）、採集之道等級（XX.worldGather）、
//   身份與修為解鎖，支援即時與離線補算生長、澆水／施肥、品質加成、種子回掉與快捷鍵 G。
const XX = window.XX; if (!XX) return;
const TL = XX.townLife;
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const floatAt = (x, y, z, t, c, s) => { try { XX.ui.floatText(x, y, z, t, c || '#c8f8d8', s || .9); } catch (e) { /* hud */ } };
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

if (Array.isArray(XX.EVENTS)) {
  for (const ev of ['farmPlant', 'farmHarvest', 'farmUnlock']) {
    if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);
  }
}

const SAVE_KEY = 'farm';
const WX = () => XX.wuxing || null;
const AU = () => XX.aura || null;
const WG = () => XX.worldGather || null;
const RLM = () => XX.realm || null;
const iname = id => (TL && TL.iname ? TL.iname(id) : id);
const safeY = (x, z) => { try { return typeof hAt === 'function' ? Math.max(0, hAt(x, z)) : 0; } catch (e) { return 0; } };

// =====================================================================================================
// 1. 作物表（16 種：6 食物 ＋ 10 靈草）與 4 大區 24 塊靈田定義
// =====================================================================================================
const CROPS = {
  // 食物（6）
  crop_rice:      { id: 'crop_rice',      name: '煙雨靈稻',     cat: 'food', el: 'earth', tier: 1, seed: 'seed_rice',        seedCost: 6,  growSec: 90,  qty: [2, 4], xp: 12, gxp: 10 },
  crop_wheat:     { id: 'crop_wheat',     name: '金穗靈麥',     cat: 'food', el: 'metal', tier: 1, seed: 'seed_wheat',       seedCost: 6,  growSec: 95,  qty: [2, 4], xp: 12, gxp: 10 },
  crop_veg:       { id: 'crop_veg',       name: '翠玉時蔬',     cat: 'food', el: 'water', tier: 1, seed: 'seed_veg',         seedCost: 5,  growSec: 70,  qty: [2, 5], xp: 10, gxp: 9  },
  crop_yam:       { id: 'crop_yam',       name: '玉髓靈薯',     cat: 'food', el: 'earth', tier: 1, seed: 'seed_yam',         seedCost: 9,  growSec: 120, qty: [2, 3], xp: 16, gxp: 13 },
  crop_peach:     { id: 'crop_peach',     name: '雲夢仙桃',     cat: 'food', el: 'wood',  tier: 2, seed: 'seed_peach',       seedCost: 26, growSec: 210, qty: [1, 3], xp: 34, gxp: 24 },
  crop_firefruit: { id: 'crop_firefruit', name: '赤霞火棗',     cat: 'food', el: 'fire',  tier: 2, seed: 'seed_firefruit',   seedCost: 30, growSec: 230, qty: [1, 3], xp: 38, gxp: 26 },
  // 靈草（10）
  herb:           { id: 'herb',           name: '艾草',         cat: 'herb', el: 'wood',  tier: 1, seed: 'seed_herb',        seedCost: 5,  growSec: 65,  qty: [2, 4], xp: 10, gxp: 10 },
  honeysuckle:    { id: 'honeysuckle',    name: '金銀花',       cat: 'herb', el: 'water', tier: 1, seed: 'seed_honeysuckle', seedCost: 7,  growSec: 80,  qty: [2, 4], xp: 12, gxp: 11 },
  mint:           { id: 'mint',           name: '薄荷',         cat: 'herb', el: 'water', tier: 1, seed: 'seed_mint',        seedCost: 7,  growSec: 75,  qty: [2, 4], xp: 12, gxp: 11 },
  tr_01:          { id: 'tr_01',          name: '七葉金創草',   cat: 'herb', el: 'wood',  tier: 1, seed: 'seed_tr01',        seedCost: 12, growSec: 115, qty: [1, 3], xp: 18, gxp: 14 },
  tr_02:          { id: 'tr_02',          name: '百年老山野參', cat: 'herb', el: 'earth', tier: 2, seed: 'seed_tr02',        seedCost: 34, growSec: 220, qty: [1, 2], xp: 40, gxp: 28 },
  tr_06:          { id: 'tr_06',          name: '紫猴花',       cat: 'herb', el: 'wood',  tier: 3, seed: 'seed_tr06',        seedCost: 45, growSec: 290, qty: [1, 2], xp: 56, gxp: 38 },
  tr_05:          { id: 'tr_05',          name: '九葉還魂靈芝', cat: 'herb', el: 'wood',  tier: 3, seed: 'seed_tr05',        seedCost: 52, growSec: 320, qty: [1, 2], xp: 64, gxp: 44 },
  tr_11:          { id: 'tr_11',          name: '青蓮道心草',   cat: 'herb', el: 'water', tier: 3, seed: 'seed_tr11',        seedCost: 65, growSec: 360, qty: [1, 2], xp: 76, gxp: 52 },
  tr_10:          { id: 'tr_10',          name: '黃龍萬年精芝', cat: 'herb', el: 'earth', tier: 4, seed: 'seed_tr10',        seedCost: 80, growSec: 420, qty: [1, 2], xp: 92, gxp: 62 },
  tr_12:          { id: 'tr_12',          name: '九轉還陽鳳尾草', cat: 'herb', el: 'fire', tier: 4, seed: 'seed_tr12',       seedCost: 115, growSec: 500, qty: [1, 2], xp: 120, gxp: 80 }
};
const CROP_LIST = Object.values(CROPS);

const ZONES = {
  town:   { id: 'town',   name: '煙雨鎮西園',     tierName: '凡田', tier: 1, tp: [-58, -327], reqText: '前 4 塊免費；後 4 塊凡人 Lv.5 或 30 銅錢解鎖' },
  outer:  { id: 'outer',  name: '雲夢外門藥圃',   tierName: '黃階', tier: 2, tp: [34, -24],   reqText: '需拜入雲夢宗且武道達後天境' },
  inner:  { id: 'inner',  name: '內門五行靈園',   tierName: '玄階', tier: 3, tp: [-28, 48],   reqText: '需引氣入體（煉氣期）或完成第一章' },
  heaven: { id: 'heaven', name: '聽濤天階仙田',   tierName: '地/天階', tier: 4, tp: [106, 14], reqText: '需築基期或第二章晉升二等上宗' }
};
const ZONE_ORDER = ['town', 'outer', 'inner', 'heaven'];

const PLOTS = [];
function buildPlots() {
  // 1. 煙雨鎮西園（8 塊：2×4，(-58, -322) 附近）
  const townEls = ['earth', 'earth', 'water', 'water', 'earth', 'water', 'earth', 'water'];
  const townPow = [1.0, 1.1, 1.05, 1.15, 1.25, 1.3, 1.35, 1.4];
  for (let i = 0; i < 8; i++) {
    const col = i % 4, row = (i / 4) | 0;
    PLOTS.push({
      id: 'town_' + i, idx: i, zone: 'town', name: '鎮西凡田 #' + (i + 1),
      x: -63 + col * 3.2, z: -323 + row * 3.2,
      tier: 1, el: townEls[i], spiritPower: townPow[i], free: i < 4, unlockCoins: i < 4 ? 0 : 30
    });
  }
  // 2. 雲夢外門藥圃（6 塊：2×3，(34, -18) 附近）
  const outerEls = ['wood', 'earth', 'water', 'wood', 'earth', 'water'];
  const outerPow = [1.8, 1.9, 2.0, 2.15, 2.25, 2.4];
  for (let i = 0; i < 6; i++) {
    const col = i % 3, row = (i / 3) | 0;
    PLOTS.push({
      id: 'outer_' + i, idx: i, zone: 'outer', name: '外門藥圃 #' + (i + 1),
      x: 31 + col * 3.2, z: -20 + row * 3.2,
      tier: 2, el: outerEls[i], spiritPower: outerPow[i], free: false, unlockCoins: 0
    });
  }
  // 3. 內門五行靈園（6 塊：2×3，(-28, 54) 附近）
  const innerEls = ['metal', 'wood', 'water', 'fire', 'earth', 'balanced'];
  const innerPow = [2.8, 3.0, 3.1, 3.3, 3.5, 3.8];
  for (let i = 0; i < 6; i++) {
    const col = i % 3, row = (i / 3) | 0;
    PLOTS.push({
      id: 'inner_' + i, idx: i, zone: 'inner', name: '內門靈園 #' + (i + 1),
      x: -31 + col * 3.2, z: 52 + row * 3.2,
      tier: 3, el: innerEls[i], spiritPower: innerPow[i], free: false, unlockCoins: 0
    });
  }
  // 4. 聽濤天階仙田（4 塊：2×2，(106, 20) 附近）
  const hEls = ['balanced', 'wood', 'fire', 'metal'];
  const hPow = [4.5, 4.9, 5.4, 6.0];
  for (let i = 0; i < 4; i++) {
    const col = i % 2, row = (i / 2) | 0;
    PLOTS.push({
      id: 'heaven_' + i, idx: i, zone: 'heaven', name: '天階仙田 #' + (i + 1),
      x: 104 + col * 3.4, z: 18 + row * 3.4,
      tier: 4, el: hEls[i], spiritPower: hPow[i], free: false, unlockCoins: 0
    });
  }
}
buildPlots();
const plotById = id => PLOTS.find(p => p.id === id) || null;

// =====================================================================================================
// 2. 存檔與解鎖判定
// =====================================================================================================
const DEF_STATE = () => ({ plots: {}, unlocked: {}, stats: { planted: 0, harvested: 0 } });
let SF = DEF_STATE();
const FIGS = {};
const INTS = {};
let activeZone = 'town', selectedPlotId = 'town_0', panelOpen = false;
let panelEl = null, btnEl = null, inited = false;

function loadState() {
  try {
    const raw = XX.save && XX.save.get ? XX.save.get(SAVE_KEY, null) : null;
    if (raw && typeof raw === 'object') {
      SF = {
        plots: (raw.plots && typeof raw.plots === 'object') ? Object.assign({}, raw.plots) : {},
        unlocked: (raw.unlocked && typeof raw.unlocked === 'object') ? Object.assign({}, raw.unlocked) : {},
        stats: Object.assign({ planted: 0, harvested: 0 }, raw.stats || {})
      };
    } else SF = DEF_STATE();
  } catch (e) { SF = DEF_STATE(); }
}
function saveState() {
  try { if (XX.save && XX.save.set) XX.save.set(SAVE_KEY, SF); } catch (e) { /* save */ }
}
loadState();

function realmInfo() {
  const r = RLM();
  const s = r && r.state ? r.state() : null;
  return {
    mR: (s && s.m && s.m.r) | 0,
    mLv: (s && s.m && s.m.lv) | 0,
    hasI: !!(s && s.i),
    iR: (s && s.i && s.i.r) | 0
  };
}

function canUsePlot(p) {
  if (typeof p === 'string') p = plotById(p);
  if (!p) return { ok: false, reason: '找不到靈田' };
  const ri = realmInfo();
  if (p.zone === 'town') {
    if (p.free || SF.unlocked[p.id]) return { ok: true };
    if (ri.mR > 0 || ri.mLv >= 5 || ri.hasI) return { ok: true };
    return { ok: false, reason: '需凡人 Lv.5 或花費 ' + p.unlockCoins + ' 文解鎖', canBuy: true, cost: p.unlockCoins };
  }
  if (p.zone === 'outer') {
    const joined = !!(TL && TL.joined && TL.joined());
    if (joined && (ri.mR >= 1 || ri.hasI)) return { ok: true };
    return { ok: false, reason: '需拜入雲夢宗且達後天境以上' };
  }
  if (p.zone === 'inner') {
    const ch1Done = !!(XX.ch1 && XX.ch1.state && XX.ch1.state.chapter >= 31);
    if (ri.hasI || ch1Done) return { ok: true };
    return { ok: false, reason: '需引氣入體（煉氣期）或完成第一章' };
  }
  if (p.zone === 'heaven') {
    const t2 = !!(XX.ch2 && XX.ch2.state && XX.ch2.state.sectTier <= 2);
    if ((ri.hasI && ri.iR >= 5) || t2) return { ok: true };
    return { ok: false, reason: '需築基期或晉升二等上宗' };
  }
  return { ok: false, reason: '尚未開放' };
}

function unlockPlot(id) {
  const p = plotById(id);
  if (!p) return { ok: false, reason: 'not_found' };
  const chk = canUsePlot(p);
  if (chk.ok) return { ok: true, already: true };
  if (!chk.canBuy) return { ok: false, reason: chk.reason };
  const cost = chk.cost || 30;
  if (!TL || TL.coins() < cost) {
    toast('銅錢不足（需 ' + cost + ' 文）');
    return { ok: false, reason: 'coins' };
  }
  TL.addCoins(-cost, 'farm_unlock');
  SF.unlocked[p.id] = 1;
  saveState();
  syncFigures();
  render();
  toast('已開墾「' + p.name + '」（靈力 ' + p.spiritPower.toFixed(2) + '）！');
  XX.emit('farmUnlock', { plotId: p.id, cost });
  return { ok: true, plotId: p.id, cost };
}

// =====================================================================================================
// 3. 生長計算（五行親和 ＋ 靈氣潮汐 ＋ 澆水／施肥）與農事操作
// =====================================================================================================
function elColRgb(el) {
  const wx = WX();
  return (wx && wx.rgb ? wx.rgb(el) : [0.84, 0.64, 0.35]);
}
function elLabel(el) {
  const wx = WX();
  return (wx && wx.label ? wx.label(el) : el || '無');
}
function elColor(el) {
  const wx = WX();
  return (wx && wx.color ? wx.color(el) : '#e6f5e8');
}
function fmtSec(s) {
  s = Math.max(0, Math.ceil(s));
  const m = Math.floor(s / 60), r = s % 60;
  return m > 0 ? m + '分' + (r ? r + '秒' : '') : r + '秒';
}

function progress(id) {
  const p = plotById(id);
  const st = p && SF.plots[id];
  if (!p || !st || !CROPS[st.crop]) return null;
  const c = CROPS[st.crop];
  const wx = WX(), au = AU();
  const wxMod = wx && wx.cropMod ? wx.cropMod(c.el, p.el) : { speed: 1, qualBonus: 0, qtyBonus: 0, relation: 'neutral' };
  const aFx = au && au.effects ? au.effects(p.x, p.z) : { aura: 1, farmSpeedMul: 1 };
  const wMul = st.watered ? 1.2 : 1.0;
  const fMul = st.fertilized ? 1.35 : 1.0;
  const rate = +(p.spiritPower * wxMod.speed * (aFx.farmSpeedMul || 1) * wMul * fMul).toFixed(3);
  const elapsed = Math.max(0, (Date.now() - (+st.plantedAt || Date.now())) / 1000);
  const effElapsed = elapsed * rate;
  const ratio = clamp(effElapsed / c.growSec, 0, 1);
  const remainSec = ratio >= 1 ? 0 : Math.ceil((c.growSec - effElapsed) / Math.max(0.05, rate));
  const stage = ratio >= 1 ? 3 : ratio >= 0.5 ? 2 : 1;
  return {
    plotId: p.id, crop: c.id, ratio, stage, ready: ratio >= 1, remainSec, rate,
    spiritPower: p.spiritPower, aura: aFx.aura, farmSpeedMul: aFx.farmSpeedMul || 1,
    wxSpeed: wxMod.speed, wxRel: wxMod.relation, wxMod,
    watered: !!st.watered, fertilized: !!st.fertilized
  };
}

function buySeed(cropId, qty) {
  qty = Math.max(1, qty | 0 || 1);
  const c = CROPS[cropId];
  if (!c) return { ok: false, reason: 'not_found' };
  const cost = c.seedCost * qty;
  if (!TL || TL.coins() < cost) {
    toast('銅錢不足（需 ' + cost + ' 文）');
    return { ok: false, reason: 'coins' };
  }
  TL.addCoins(-cost, 'seed_buy');
  TL.give(c.seed, qty);
  render();
  toast('購入 ' + iname(c.seed) + ' ×' + qty + '（-' + cost + ' 文）');
  return { ok: true, seed: c.seed, qty, cost };
}

function buyFert(mode) {
  if (!TL) return { ok: false, reason: 'no_tl' };
  if (mode === 'fish') {
    if (!TL.take('spiritFish', 1)) {
      toast('行囊中沒有錦紋靈鯉');
      return { ok: false, reason: 'no_fish' };
    }
    TL.give('fert_spirit', 2);
    toast('以錦紋靈鯉 ×1 煉成「靈土花肥」×2！');
    render();
    return { ok: true, qty: 2, mode: 'fish' };
  }
  if (TL.coins() < 15) {
    toast('銅錢不足（需 15 文）');
    return { ok: false, reason: 'coins' };
  }
  TL.addCoins(-15, 'fert_buy');
  TL.give('fert_spirit', 1);
  toast('購入「靈土花肥」×1（-15 文）');
  render();
  return { ok: true, qty: 1, mode: 'coin' };
}

function plant(plotId, cropId) {
  const p = plotById(plotId);
  const c = CROPS[cropId];
  if (!p || !c) return { ok: false, reason: 'not_found' };
  const chk = canUsePlot(p);
  if (!chk.ok) {
    toast(chk.reason);
    return { ok: false, reason: 'locked', detail: chk.reason };
  }
  if (SF.plots[p.id]) {
    toast('這塊靈田已有作物生長中');
    return { ok: false, reason: 'occupied' };
  }
  if (c.tier > p.tier) {
    toast('此種子需' + (ZONE_ORDER[c.tier - 1] ? ZONES[ZONE_ORDER[c.tier - 1]].tierName : '更高階') + '以上靈田方可栽種');
    return { ok: false, reason: 'tier_low' };
  }
  if (!TL || !TL.take(c.seed, 1)) {
    toast('缺少種子：' + iname(c.seed));
    return { ok: false, reason: 'no_seed' };
  }
  SF.plots[p.id] = { crop: c.id, plantedAt: Date.now(), watered: false, fertilized: false };
  SF.stats.planted = (SF.stats.planted | 0) + 1;
  saveState();
  syncFigures();
  render();
  const pr = progress(p.id);
  const relTxt = pr && pr.wxRel === 'same' ? '【五行同源 ×1.35】' : pr && pr.wxRel === 'gen' ? '【五行相生 ×1.18】' : pr && pr.wxRel === 'counter' ? '【五行相剋 ×0.75】' : pr && pr.wxRel === 'balanced' ? '【調和靈土 ×1.18】' : '';
  floatAt(p.x, safeY(p.x, p.z) + 1.0, p.z, '播種・' + c.name, elColor(c.el), .9);
  toast('在「' + p.name + '」種下' + c.name + relTxt);
  try { if (XX.xvfx && XX.xvfx.farmFx) XX.xvfx.farmFx(p, 'plant', c.el); } catch (e) { /* fx */ }
  XX.emit('farmPlant', { plotId: p.id, cropId: c.id, rate: pr ? pr.rate : 1 });
  return { ok: true, plotId: p.id, cropId: c.id, progress: pr };
}

function water(plotId) {
  const st = SF.plots[plotId];
  const p = plotById(plotId);
  if (!p || !st) return { ok: false, reason: 'empty' };
  if (st.watered) { toast('靈田已經濕潤，無需再澆水'); return { ok: false, reason: 'already' }; }
  st.watered = true;
  saveState();
  syncFigures();
  render();
  try { if (XX.xvfx && XX.xvfx.farmFx) XX.xvfx.farmFx(p, 'water', 'water'); } catch (e) { /* fx */ }
  floatAt(p.x, safeY(p.x, p.z) + 1.0, p.z, '澆灌靈泉 +20%', '#7ad6ff', .9);
  toast('「' + p.name + '」已澆灌靈泉，生長速度 +20%！');
  return { ok: true, plotId };
}

function fertilize(plotId) {
  const st = SF.plots[plotId];
  const p = plotById(plotId);
  if (!p || !st) return { ok: false, reason: 'empty' };
  if (st.fertilized) { toast('此靈田已施過靈肥'); return { ok: false, reason: 'already' }; }
  if (!TL || !TL.take('fert_spirit', 1)) {
    toast('缺少「靈土花肥」（可在靈田面板購買或以錦紋靈鯉煉製）');
    return { ok: false, reason: 'no_fert' };
  }
  st.fertilized = true;
  saveState();
  syncFigures();
  render();
  try { if (XX.xvfx && XX.xvfx.farmFx) XX.xvfx.farmFx(p, 'fertilize', 'gold'); } catch (e) { /* fx */ }
  floatAt(p.x, safeY(p.x, p.z) + 1.0, p.z, '施肥 +35%', '#ffd86b', .9);
  toast('「' + p.name + '」已施靈土花肥，生長速度 +35%、高品質機率提升！');
  return { ok: true, plotId };
}

function harvest(plotId) {
  const p = plotById(plotId);
  const st = p && SF.plots[plotId];
  if (!p || !st) return { ok: false, reason: 'empty' };
  const pr = progress(plotId);
  if (!pr || !pr.ready) {
    toast('尚未成熟（約剩 ' + (pr ? fmtSec(pr.remainSec) : '—') + '）');
    return { ok: false, reason: 'not_ready', remainSec: pr ? pr.remainSec : 0 };
  }
  const c = CROPS[st.crop];
  const wg = WG(), rlm = RLM();
  const qBonus = (p.spiritPower - 1) * 0.05 + (pr.wxMod.qualBonus || 0) + (st.fertilized ? 0.12 : 0) + (st.watered ? 0.04 : 0);
  let q = { id: 'common', label: '凡品', prefix: '', tier: 0, color: '#e6f5e8', mult: 1 };
  if (wg && wg.rollQuality) {
    q = wg.rollQuality(undefined, p.x, p.z);
    if (qBonus >= 0.18 && q.tier < 3 && Math.random() < Math.min(0.6, qBonus)) {
      const tiers = [
        { id: 'common', label: '凡品', prefix: '', tier: 0, color: '#e6f5e8', mult: 1 },
        { id: 'fine', label: '中品', prefix: '良・', tier: 1, color: '#7ee8c4', mult: 1.25 },
        { id: 'superior', label: '上品', prefix: '優・', tier: 2, color: '#7ec8ff', mult: 1.6 },
        { id: 'perfect', label: '極品', prefix: '極・', tier: 3, color: '#ffd86b', mult: 2.1 }
      ];
      q = tiers[Math.min(3, q.tier + 1)];
    }
  }
  const baseQty = c.qty[0] + Math.floor(Math.random() * (c.qty[1] - c.qty[0] + 1));
  const powExtra = p.spiritPower >= 3.0 ? 1 : (p.spiritPower >= 1.8 && Math.random() < 0.45 ? 1 : 0);
  const qty = Math.max(1, baseQty + (pr.wxMod.qtyBonus || 0) + powExtra + (q.tier === 3 ? 1 : 0));
  if (TL && TL.give) TL.give(c.id, qty);

  // 種子回掉機率（隨靈力與採集等級提升）
  const seedRet = Math.random() < clamp(0.35 + p.spiritPower * 0.08 + (st.fertilized ? 0.12 : 0), 0.35, 0.85);
  if (seedRet && TL && TL.give) TL.give(c.seed, 1);

  const xp = Math.max(6, Math.round(c.xp * (0.8 + p.spiritPower * 0.25) * (q.mult || 1)));
  if (rlm && rlm.gain) {
    const tr = rlm.hasImmortal && rlm.hasImmortal() && rlm.state && rlm.state().focus === 'i' ? 'i' : 'm';
    try { rlm.gain(xp, tr); } catch (e) { /* realm */ }
  }
  let gGain = 0;
  if (wg && wg.addXp) {
    const gr = wg.addXp(c.gxp, 'node', { quality: q, x: p.x, z: p.z });
    gGain = gr ? gr.gain : 0;
  }

  delete SF.plots[plotId];
  SF.stats.harvested = (SF.stats.harvested | 0) + 1;
  saveState();
  syncFigures();
  render();
  const msg = '收穫「' + p.name + '」：' + q.prefix + c.name + ' ×' + qty + (seedRet ? '・返還種子 ×1' : '') + '・修為 +' + xp + (gGain ? '・採集 +' + gGain : '');
  floatAt(p.x, safeY(p.x, p.z) + 1.1, p.z, q.prefix + c.name + ' ×' + qty, q.color, 1.0);
  try { if (XX.xvfx && XX.xvfx.farmFx) XX.xvfx.farmFx(p, 'harvest', c.el); } catch (e) { /* fx */ }
  toast(msg);
  XX.emit('farmHarvest', { plotId, cropId: c.id, qty, quality: q.id, seedRet, xp, gatherXp: gGain });
  return { ok: true, plotId, cropId: c.id, qty, quality: q.id, seedRet, xp, gatherXp: gGain };
}

function harvestAll() {
  let n = 0;
  for (const p of PLOTS) {
    const pr = progress(p.id);
    if (pr && pr.ready) {
      const r = harvest(p.id);
      if (r && r.ok) n++;
    }
  }
  if (!n) toast('目前尚無可收穫的成熟靈田');
  else toast('共一鍵收穫 ' + n + ' 塊靈田！');
  return n;
}

function advanceTimeForTest(sec) {
  const ms = Math.max(0, +sec || 0) * 1000;
  for (const id in SF.plots) {
    if (SF.plots[id] && SF.plots[id].plantedAt != null) SF.plots[id].plantedAt -= ms;
  }
  saveState();
  syncFigures();
  render();
  return true;
}

// =====================================================================================================
// 4. 3D 靈田實體模型與 [F] 互動點
// =====================================================================================================
function interactPlot(p) {
  selectedPlotId = p.id;
  activeZone = p.zone;
  const chk = canUsePlot(p);
  if (!chk.ok) {
    if (chk.canBuy) { open(); return; }
    toast(p.name + '：' + chk.reason);
    return;
  }
  const pr = progress(p.id);
  if (pr && pr.ready) { harvest(p.id); return; }
  if (pr && !pr.watered) { water(p.id); return; }
  open();
}

function syncFigures() {
  for (const p of PLOTS) {
    const fig = FIGS[p.id];
    if (!fig) continue;
    const chk = canUsePlot(p);
    const pr = progress(p.id);
    fig.unlocked = chk.ok;
    fig.elCol = elColRgb(p.el);
    fig.watered = !!(pr && pr.watered);
    fig.stage = pr ? pr.stage : 0;
    fig.cropCol = pr && CROPS[pr.crop] ? elColRgb(CROPS[pr.crop].el) : [0.45, 0.88, 0.48];
  }
}

function initPlots() {
  if (inited) return;
  const ES = XX.enemySys, pfx = XX.playerFx;
  if (!ES || !ES.figure || !Array.isArray(ES.figures)) return;
  inited = true;
  for (const p of PLOTS) {
    const y = safeY(p.x, p.z);
    const fig = ES.figure({
      T: { model: 'cropPlot', hover: 0, far: 72 },
      x: p.x, y, z: p.z, yaw: 0, sc: 1.0, r: 1.1, h: 1.0,
      unlocked: false, elCol: elColRgb(p.el), watered: false, stage: 0, cropCol: [0.45, 0.88, 0.48]
    });
    ES.figures.push(fig);
    FIGS[p.id] = fig;
    if (pfx && pfx.addInteractable) {
      const it = {
        id: 'farm_' + p.id, x: p.x, y, z: p.z, r: 2.3, off: false,
        label: () => {
          const chk = canUsePlot(p);
          if (!chk.ok) return p.name + '（未解鎖）';
          const pr = progress(p.id);
          if (pr && pr.ready) return '收穫・' + CROPS[pr.crop].name;
          if (pr && !pr.watered) return '澆水・' + CROPS[pr.crop].name;
          if (pr) return p.name + '（' + Math.round(pr.ratio * 100) + '%）';
          return '播種・' + p.name;
        },
        onInteract: () => interactPlot(p)
      };
      INTS[p.id] = it;
      pfx.addInteractable(it);
    }
  }
  syncFigures();
}

// =====================================================================================================
// 5. 靈田面板 UI（#xxFarmPanel / #xxFarmBtn，熱鍵 G）
// =====================================================================================================
function ensureUI() {
  if (panelEl || typeof document === 'undefined' || !document.body) return;
  const st = document.createElement('style');
  st.textContent =
    '#xxFarmBtn{position:fixed;right:244px;bottom:24px;z-index:44;padding:6px 11px;border-radius:9px;' +
    'background:rgba(16,28,20,.88);border:1px solid rgba(118,214,136,.52);color:#e6f6e8;' +
    'font-family:"Noto Serif TC","Songti TC",sans-serif;font-size:12.5px;display:none;align-items:center;gap:5px;' +
    'cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.35);user-select:none}' +
    '#xxFarmBtn.on{display:inline-flex}' +
    '#xxFarmBtn:hover{background:rgba(104,199,138,.24);border-color:#98f0a8}' +
    '#xxFarmBtn .fm-k{font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(255,255,255,.1);color:#d8e2de}' +
    '#xxFarmPanel{position:fixed;inset:50% auto auto 50%;transform:translate(-50%,-50%);z-index:90;' +
    'width:min(780px,95vw);max-height:84vh;display:none;flex-direction:column;border-radius:14px;' +
    'background:rgba(12,20,17,.96);border:1px solid rgba(118,214,136,.48);color:#eaf5ec;' +
    'font-family:"Noto Serif TC","Songti TC",sans-serif;box-shadow:0 20px 52px rgba(0,0,0,.62);overflow:hidden}' +
    '#xxFarmPanel.on{display:flex}' +
    '#xxFarmPanel .fm-hdr{padding:10px 15px;background:rgba(104,199,138,.12);border-bottom:1px solid rgba(118,214,136,.28);display:flex;justify-content:space-between;align-items:center;gap:10px}' +
    '#xxFarmPanel .fm-hdr h3{margin:0;font-size:15px;color:#b8f5c4}' +
    '#xxFarmPanel .fm-tabs{display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px;background:rgba(0,0,0,.22);border-bottom:1px solid rgba(255,255,255,.08)}' +
    '#xxFarmPanel .fm-tab{padding:4px 10px;border-radius:6px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#cfe2d4;cursor:pointer;font-size:12px}' +
    '#xxFarmPanel .fm-tab.act{background:rgba(104,199,138,.26);border-color:#7ce092;color:#fff}' +
    '#xxFarmPanel .fm-body{display:grid;grid-template-columns:1.15fr 1fr;gap:12px;padding:12px 14px;overflow-y:auto}' +
    '@media(max-width:680px){#xxFarmPanel .fm-body{grid-template-columns:1fr}}' +
    '#xxFarmPanel .fm-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;align-content:start}' +
    '#xxFarmPanel .fm-plot{padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);cursor:pointer;font-size:11.5px;line-height:1.45}' +
    '#xxFarmPanel .fm-plot.sel{border-color:#ffd86b;background:rgba(255,216,107,.10)}' +
    '#xxFarmPanel .fm-plot.lock{opacity:.68}' +
    '#xxFarmPanel .fm-bar{height:5px;margin-top:4px;border-radius:3px;background:rgba(255,255,255,.1);overflow:hidden}' +
    '#xxFarmPanel .fm-bar i{display:block;height:100%;background:linear-gradient(90deg,#52d68a,#ffd86b)}' +
    '#xxFarmPanel .fm-side{display:flex;flex-direction:column;gap:8px;font-size:12px}' +
    '#xxFarmPanel .fm-box{padding:9px 11px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03)}' +
    '#xxFarmPanel .fm-btn{padding:4px 9px;border-radius:6px;border:1px solid rgba(118,214,136,.45);background:rgba(104,199,138,.18);color:#e9faee;cursor:pointer;font-size:11.5px}' +
    '#xxFarmPanel .fm-btn:hover{background:rgba(104,199,138,.32)}' +
    '#xxFarmPanel .fm-btn.gold{border-color:rgba(255,216,107,.55);background:rgba(255,216,107,.18);color:#fff2c2}' +
    '#xxFarmPanel .fm-btn.gray{border-color:rgba(255,255,255,.22);background:rgba(255,255,255,.08);color:#d8e2de}' +
    '#xxFarmPanel .fm-shop{max-height:250px;overflow-y:auto;display:flex;flex-direction:column;gap:5px}' +
    '#xxFarmPanel .fm-srow{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:5px 7px;border-radius:6px;background:rgba(0,0,0,.2);font-size:11.5px}';
  document.head.appendChild(st);

  btnEl = document.createElement('button');
  btnEl.id = 'xxFarmBtn';
  btnEl.type = 'button';
  btnEl.innerHTML = '<span>靈田</span><span class="fm-k">G</span>';
  btnEl.addEventListener('click', () => toggle());
  document.body.appendChild(btnEl);

  panelEl = document.createElement('div');
  panelEl.id = 'xxFarmPanel';
  document.body.appendChild(panelEl);
  syncBtnVis();
}

function syncBtnVis() {
  if (!btnEl) return;
  btnEl.classList.toggle('on', XX.state === 'play' || XX.state === 'paused');
}

function render() {
  ensureUI();
  syncBtnVis();
  if (!panelEl || !panelOpen) return;
  const zn = ZONES[activeZone] || ZONES.town;
  const zPlots = PLOTS.filter(p => p.zone === zn.id);
  if (!zPlots.some(p => p.id === selectedPlotId)) selectedPlotId = zPlots[0].id;
  const selP = plotById(selectedPlotId);
  const selChk = canUsePlot(selP);
  const selPr = progress(selP.id);
  const coins = TL ? TL.coins() : 0;
  const fertN = TL ? TL.has('fert_spirit') : 0;
  const fishN = TL ? TL.has('spiritFish') : 0;
  const readyCount = PLOTS.filter(p => { const pr = progress(p.id); return pr && pr.ready; }).length;
  const aInfo = AU() && AU().at ? AU().at(selP.x, selP.z) : { aura: 1, tide: 1 };

  panelEl.innerHTML =
    '<div class="fm-hdr">' +
      '<h3>靈田總覽・' + esc(zn.name) + '（' + zn.tierName + '）</h3>' +
      '<div style="display:flex;align-items:center;gap:8px;font-size:12px">' +
        '<span>銅錢 <b>' + coins + '</b></span>' +
        '<span>靈肥 <b>' + fertN + '</b></span>' +
        '<button class="fm-btn gold" data-act="harvAll">一鍵收穫 (' + readyCount + ')</button>' +
        '<button class="fm-btn gray" data-act="close">關閉</button>' +
      '</div>' +
    '</div>' +
    '<div class="fm-tabs">' +
      ZONE_ORDER.map(zid => {
        const z = ZONES[zid];
        const unlockedN = PLOTS.filter(p => p.zone === zid && canUsePlot(p).ok).length;
        const totN = PLOTS.filter(p => p.zone === zid).length;
        return '<button class="fm-tab' + (zid === zn.id ? ' act' : '') + '" data-zone="' + zid + '">' + esc(z.name) + ' (' + unlockedN + '/' + totN + ')</button>';
      }).join('') +
      '<button class="fm-btn" style="margin-left:auto" data-act="tp">前往此園</button>' +
    '</div>' +
    '<div class="fm-body">' +
      '<div>' +
        '<div style="font-size:11.5px;color:#b8cfc0;margin-bottom:6px">' + esc(zn.reqText) + '</div>' +
        '<div class="fm-grid">' +
          zPlots.map(p => {
            const chk = canUsePlot(p), pr = progress(p.id);
            const pct = pr ? Math.round(pr.ratio * 100) : 0;
            return '<div class="fm-plot' + (p.id === selP.id ? ' sel' : '') + (chk.ok ? '' : ' lock') + '" data-plot="' + p.id + '">' +
              '<div style="display:flex;justify-content:space-between"><b>' + esc(p.name) + '</b><span style="color:' + elColor(p.el) + '">[' + elLabel(p.el) + ']</span></div>' +
              '<div style="color:#a9c2b2;font-size:10.5px">靈力 ' + p.spiritPower.toFixed(2) + (chk.ok ? '' : '・未解鎖') + '</div>' +
              (pr ? '<div style="color:' + (pr.ready ? '#ffd86b' : '#c8f8d8') + '">' + esc(CROPS[pr.crop].name) + ' ' + (pr.ready ? '已成熟' : pct + '%・' + fmtSec(pr.remainSec)) + '</div><div class="fm-bar"><i style="width:' + pct + '%"></i></div>'
                  : '<div style="color:#8da396">' + (chk.ok ? '空地・可播種' : esc(chk.reason)) + '</div>') +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="fm-side">' +
        '<div class="fm-box">' +
          '<div style="display:flex;justify-content:space-between;align-items:center"><b>' + esc(selP.name) + '</b><span style="color:' + elColor(selP.el) + '">[' + elLabel(selP.el) + '行] 靈力 ' + selP.spiritPower.toFixed(2) + '</span></div>' +
          '<div style="font-size:11px;color:#b2cabe;margin-top:3px">此處即時靈氣 ' + aInfo.aura.toFixed(2) + '（潮汐 ×' + aInfo.tide.toFixed(2) + '）</div>' +
          (!selChk.ok
            ? '<div style="margin-top:6px;color:#ffd08a">' + esc(selChk.reason) + '</div>' + (selChk.canBuy ? '<button class="fm-btn gold" style="margin-top:6px" data-act="unlock">花費 ' + selChk.cost + ' 文開墾</button>' : '')
            : selPr
              ? '<div style="margin-top:6px">作物：<b>' + esc(CROPS[selPr.crop].name) + '</b>（總速 ×' + selPr.rate.toFixed(2) + '，五行 ×' + selPr.wxSpeed.toFixed(2) + '，靈氣 ×' + selPr.farmSpeedMul.toFixed(2) + '）</div>' +
                '<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px">' +
                  (selPr.ready ? '<button class="fm-btn gold" data-act="harvest">收穫</button>' : '') +
                  '<button class="fm-btn" data-act="water">' + (selPr.watered ? '已澆水' : '澆水 +20%') + '</button>' +
                  '<button class="fm-btn" data-act="fert">' + (selPr.fertilized ? '已施肥' : '施肥 +35%') + '</button>' +
                '</div>'
              : '<div style="margin-top:6px;color:#9ef0b0">空地：請從下方選擇種子播種</div>') +
        '</div>' +
        '<div class="fm-box">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px"><b>靈肥補給</b>' +
            '<div style="display:flex;gap:5px"><button class="fm-btn" data-act="buyFertCoin">買花肥 15文</button>' +
            (fishN > 0 ? '<button class="fm-btn gold" data-act="buyFertFish">靈鯉煉肥 (' + fishN + ')</button>' : '') + '</div></div>' +
          '<div style="font-size:11px;color:#a9c2b2;margin-bottom:5px">種子鋪與播種（持有種子可直接種下）</div>' +
          '<div class="fm-shop">' +
            CROP_LIST.map(c => {
              const have = TL ? TL.has(c.seed) : 0;
              const match = WX() && WX().cropMod ? WX().cropMod(c.el, selP.el) : { speed: 1, relation: 'neutral' };
              const relTag = match.relation === 'same' ? ' <span style="color:#ffd86b">同源</span>' : match.relation === 'gen' ? ' <span style="color:#8ef0a8">相生</span>' : match.relation === 'counter' ? ' <span style="color:#ff8a8a">相剋</span>' : '';
              const canPlant = selChk.ok && !selPr && c.tier <= selP.tier && have > 0;
              return '<div class="fm-srow">' +
                '<div><span style="color:' + elColor(c.el) + '">[' + elLabel(c.el) + ']</span> <b>' + esc(c.name) + '</b>' + relTag +
                '<div style="font-size:10px;color:#9eb5a6">' + (c.tier) + '階・' + fmtSec(c.growSec) + '・種子 ' + have + '</div></div>' +
                '<div style="display:flex;gap:4px">' +
                  '<button class="fm-btn gray" data-buy="' + c.id + '">買' + c.seedCost + '文</button>' +
                  (canPlant ? '<button class="fm-btn" data-plant="' + c.id + '">種下</button>' : '') +
                '</div></div>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

  panelEl.querySelectorAll('[data-zone]').forEach(el => el.addEventListener('click', () => {
    activeZone = el.getAttribute('data-zone');
    render();
  }));
  panelEl.querySelectorAll('[data-plot]').forEach(el => el.addEventListener('click', () => {
    selectedPlotId = el.getAttribute('data-plot');
    render();
  }));
  panelEl.querySelectorAll('[data-buy]').forEach(el => el.addEventListener('click', () => buySeed(el.getAttribute('data-buy'), 1)));
  panelEl.querySelectorAll('[data-plant]').forEach(el => el.addEventListener('click', () => plant(selP.id, el.getAttribute('data-plant'))));
  const act = k => {
    const b = panelEl.querySelector('[data-act="' + k + '"]');
    return b;
  };
  const bind = (k, fn) => { const b = act(k); if (b) b.addEventListener('click', fn); };
  bind('close', close);
  bind('harvAll', harvestAll);
  bind('unlock', () => unlockPlot(selP.id));
  bind('harvest', () => harvest(selP.id));
  bind('water', () => water(selP.id));
  bind('fert', () => fertilize(selP.id));
  bind('buyFertCoin', () => buyFert('coin'));
  bind('buyFertFish', () => buyFert('fish'));
  bind('tp', () => {
    if (!PLOTS.some(p => p.zone === zn.id && canUsePlot(p).ok) && zn.id !== 'town') {
      toast(zn.name + '尚未解鎖：' + zn.reqText);
      return;
    }
    try { XX.teleport(zn.tp[0], zn.tp[1], 0); close(); toast('已傳送至「' + zn.name + '」'); } catch (e) { /* tp */ }
  });
}

function open() {
  ensureUI();
  panelOpen = true;
  if (panelEl) panelEl.classList.add('on');
  try { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* lock */ }
  render();
  return true;
}
function close() {
  panelOpen = false;
  if (panelEl) panelEl.classList.remove('on');
  return true;
}
function toggle() { return panelOpen ? close() : open(); }

if (typeof XX.onReady === 'function') XX.onReady(() => { ensureUI(); initPlots(); }, 'farmInit');
if (typeof XX.every === 'function') XX.every(1.0, () => { syncFigures(); if (panelOpen) render(); }, 'farmTick');
if (typeof XX.on === 'function') {
  XX.on('state', syncBtnVis);
  XX.on('saveModeChanged', () => { loadState(); syncFigures(); render(); });
}
if (typeof addEventListener === 'function') {
  addEventListener('keydown', e => {
    if (e.repeat) return;
    if (e.code === 'Escape' && panelOpen) { close(); return; }
    if (e.code !== 'KeyG') return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
    if (XX.state === 'play' || XX.state === 'paused') { e.preventDefault(); toggle(); }
  });
}

XX.farm = {
  plots: PLOTS,
  crops: CROPS,
  zones: ZONES,
  get state() { return SF; },
  canUsePlot,
  unlockPlot,
  buySeed,
  buyFert,
  plant,
  water,
  fertilize,
  progress,
  harvest,
  harvestAll,
  advanceTimeForTest,
  open,
  close,
  toggle,
  load: loadState,
  resetForTest: () => { SF = DEF_STATE(); saveState(); syncFigures(); render(); return SF; }
};
