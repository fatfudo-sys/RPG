// 92-craft-alchemy.js — 煉丹與煉器系統（雙職業等級、爐鼎進階、成功率公式、品質與 +1~+15 淬鍊強化、L 鍵面板）
const XX = window.XX; if (!XX) return;
const TL = XX.townLife, C = XX.combat;
const RLM = () => (XX.realm && XX.realm.ready ? XX.realm : null);
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const has = id => (TL && TL.has) ? TL.has(id) : 0;
const give = (id, n) => (TL && TL.give) ? TL.give(id, n) : 0;
const take = (id, n) => (TL && TL.take) ? TL.take(id, n) : false;
const iname = id => (TL && TL.iname) ? TL.iname(id) : id;
const stones = () => (XX.player ? (XX.player.stones | 0) : 0);
function addStones(n) {
  try {
    if (C && C.addStones) C.addStones(n);
    else if (XX.player) XX.player.stones = Math.max(0, (XX.player.stones | 0) + n);
  } catch (e) { /* combat */ }
}

if (Array.isArray(XX.EVENTS)) {
  for (const ev of ['craftDone', 'craftLevelUp', 'gearEnhanced']) {
    if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);
  }
}

// =====================================================================================================
// 1. 常數：雙職業等級、品階稱號、爐鼎、品質與強化曲線
// =====================================================================================================
const MAX_LV = 20;
const SAVE_KEY = 'craft';

const TIER_NAMES = ['', '一階・凡品', '二階・靈品', '三階・玄品', '四階・地品', '五階・天品', '六階・仙傳'];
const TIER_COLS = ['', '#b8c4cc', '#52d694', '#5cc4ff', '#b594ff', '#ffd666', '#ff8aa3'];

const QUALITY_META = [
  { tier: 0, id: 'norm', label: '下品', color: '#cfd6dc', gearMult: 1.0,  pillXp: 0 },
  { tier: 1, id: 'fine', label: '中品', color: '#7de3a2', gearMult: 1.15, pillXp: 15 },
  { tier: 2, id: 'sup',  label: '上品', color: '#70c4ff', gearMult: 1.32, pillXp: 40 },
  { tier: 3, id: 'perf', label: '極品', color: '#ffd86b', gearMult: 1.55, pillXp: 90 }
];

const FURNACES = {
  alchemy: [
    { lv: 1, name: '青銅藥王爐',       rate: 0,  perf: 0,    timeMult: 1.00, stones: 0,   mats: [] },
    { lv: 2, name: '翠微靈火鼎',       rate: 6,  perf: 0.04, timeMult: 0.85, stones: 120, mats: [['tr_18', 2], ['wood', 6]] },
    { lv: 3, name: '地火紫陽玉髓鼎',   rate: 12, perf: 0.09, timeMult: 0.70, stones: 360, mats: [['tr_22', 3], ['tr_45', 1]] },
    { lv: 4, name: '九龍神農混沌仙鼎', rate: 18, perf: 0.16, timeMult: 0.55, stones: 900, mats: [['tr_23', 2], ['tr_25', 1], ['tr_47', 1]] }
  ],
  forging: [
    { lv: 1, name: '凡鐵鍛造台',   rate: 0,  perf: 0,    timeMult: 1.00, stones: 0,   mats: [] },
    { lv: 2, name: '靈紋煉器爐',   rate: 6,  perf: 0.04, timeMult: 0.85, stones: 120, mats: [['tr_18', 3], ['it_25', 2]] },
    { lv: 3, name: '地火仙器爐',   rate: 12, perf: 0.09, timeMult: 0.70, stones: 360, mats: [['tr_20', 3], ['tr_22', 2], ['tr_45', 1]] },
    { lv: 4, name: '天劫造化神爐', rate: 18, perf: 0.16, timeMult: 0.55, stones: 900, mats: [['tr_24', 2], ['tr_25', 2], ['tr_47', 1]] }
  ]
};

// 強化曲線（對應 data/json/equipment_affixes_upgrade.json +1..+15）
const UPGRADE_CURVE = [
  null,
  { lv: 1,  rate: 100, stones: 25,  mat: 'it_25', qty: 1, down: false },
  { lv: 2,  rate: 100, stones: 35,  mat: 'it_25', qty: 1, down: false },
  { lv: 3,  rate: 100, stones: 48,  mat: 'it_25', qty: 2, down: false },
  { lv: 4,  rate: 93,  stones: 65,  mat: 'it_25', qty: 2, down: false },
  { lv: 5,  rate: 86,  stones: 90,  mat: 'it_25', qty: 3, down: false },
  { lv: 6,  rate: 79,  stones: 125, mat: 'it_25', qty: 3, down: false },
  { lv: 7,  rate: 72,  stones: 170, mat: 'tr_18', qty: 2, down: true },
  { lv: 8,  rate: 65,  stones: 220, mat: 'tr_18', qty: 2, down: true },
  { lv: 9,  rate: 58,  stones: 280, mat: 'tr_20', qty: 2, down: true },
  { lv: 10, rate: 52,  stones: 350, mat: 'tr_20', qty: 3, down: true },
  { lv: 11, rate: 45,  stones: 430, mat: 'tr_22', qty: 2, down: true },
  { lv: 12, rate: 38,  stones: 520, mat: 'tr_22', qty: 3, down: true },
  { lv: 13, rate: 32,  stones: 640, mat: 'tr_24', qty: 2, down: true },
  { lv: 14, rate: 26,  stones: 780, mat: 'tr_24', qty: 3, down: true },
  { lv: 15, rate: 20,  stones: 960, mat: 'tr_25', qty: 2, down: true }
];

// =====================================================================================================
// 2. 配方表（16 煉丹 + 14 煉器，銜接現有採集與掉落材料）
// =====================================================================================================
const RECIPES = [
  // ---- 煉丹（alchemy） ----
  { id: 'alc_01', type: 'alchemy', tier: 1, reqLv: 1,  name: '止血金創散',     out: 'pill_11', qty: 2, base: 92, stones: 8,   time: 1.4, xp: 24,  mats: [['herb', 2], ['tr_01', 1]], desc: '基礎止血外傷散劑，隨時應急。' },
  { id: 'alc_02', type: 'alchemy', tier: 1, reqLv: 2,  name: '少林小還丹',     out: 'pill_12', qty: 2, base: 88, stones: 14,  time: 1.8, xp: 32,  mats: [['tr_01', 2], ['honeysuckle', 2]], desc: '回復氣血與內力之常備良丹。' },
  { id: 'alc_03', type: 'alchemy', tier: 1, reqLv: 2,  name: '聚氣回元散',     out: 'pill_13', qty: 2, base: 88, stones: 14,  time: 1.8, xp: 32,  mats: [['mint', 3], ['tr_01', 1]], desc: '迅速補充內力真氣。' },
  { id: 'alc_04', type: 'alchemy', tier: 1, reqLv: 3,  name: '聚氣培元丹',     out: 'pill_41', qty: 2, base: 84, stones: 20,  time: 2.0, xp: 40,  mats: [['tr_01', 3], ['tr_02', 1]], desc: '低階修為丹，服下增修為並回氣。' },
  { id: 'alc_05', type: 'alchemy', tier: 2, reqLv: 4,  name: '易筋鍛骨丹',     out: 'pill_01', qty: 1, base: 80, stones: 30,  time: 2.4, xp: 56,  mats: [['tr_02', 2], ['tr_01', 3]], desc: '衝擊後天境突破丹（成功率 +25%）。' },
  { id: 'alc_06', type: 'alchemy', tier: 2, reqLv: 5,  name: '先天引氣破關丹', out: 'pill_02', qty: 1, base: 76, stones: 42,  time: 2.8, xp: 70,  mats: [['tr_03', 1], ['tr_02', 2]], desc: '衝擊先天境突破丹（成功率 +30%）。' },
  { id: 'alc_07', type: 'alchemy', tier: 2, reqLv: 5,  name: '大還丹',         out: 'pill_14', qty: 2, base: 78, stones: 36,  time: 2.5, xp: 64,  mats: [['tr_02', 2], ['herb', 3], ['toadVenom', 1]], desc: '高階急救療傷聖丹。' },
  { id: 'alc_08', type: 'alchemy', tier: 2, reqLv: 6,  name: '煉氣聚靈丹',     out: 'pill_16', qty: 2, base: 78, stones: 40,  time: 2.5, xp: 72,  mats: [['tr_06', 1], ['herb', 3]], desc: '靈品聚靈丹，提升修為與內息。' },
  { id: 'alc_09', type: 'alchemy', tier: 3, reqLv: 7,  name: '宗師意境破障丹', out: 'pill_03', qty: 1, base: 72, stones: 65,  time: 3.0, xp: 95,  mats: [['tr_03', 2], ['tr_04', 1]], desc: '衝擊武道宗師突破丹（成功率 +28%）。' },
  { id: 'alc_10', type: 'alchemy', tier: 3, reqLv: 8,  name: '開脈通玄靈丹',   out: 'pill_04', qty: 1, base: 70, stones: 80,  time: 3.2, xp: 110, mats: [['tr_04', 1], ['tr_06', 1], ['tr_07', 1]], desc: '引氣入體突破丹，助凡胎踏入仙途。' },
  { id: 'alc_11', type: 'alchemy', tier: 3, reqLv: 8,  name: '聚靈洗脈靈丹',   out: 'pill_47', qty: 1, base: 74, stones: 72,  time: 3.0, xp: 105, mats: [['tr_06', 2], ['tr_05', 1]], desc: '玄品洗脈丹，大增修為。' },
  { id: 'alc_12', type: 'alchemy', tier: 3, reqLv: 9,  name: '四階靈獸口糧靈丸', out: 'it_40', qty: 2, base: 78, stones: 55,  time: 2.6, xp: 90,  mats: [['ration', 3], ['tr_06', 1], ['tr_33', 1]], desc: '餵養契約靈獸提升護礦與忠誠。' },
  { id: 'alc_13', type: 'alchemy', tier: 4, reqLv: 11, name: '天地築基丹',     out: 'pill_05', qty: 1, base: 64, stones: 160, time: 3.8, xp: 180, mats: [['tr_06', 2], ['tr_45', 1], ['tr_50', 1]], desc: '築基期必需突破大丹！' },
  { id: 'alc_14', type: 'alchemy', tier: 4, reqLv: 12, name: '黃龍築基修為丹', out: 'pill_45', qty: 2, base: 68, stones: 140, time: 3.5, xp: 165, mats: [['tr_10', 1], ['tr_05', 2]], desc: '地品修為丹，築基境進階利器。' },
  { id: 'alc_15', type: 'alchemy', tier: 5, reqLv: 15, name: '凝結金丹大道丹', out: 'pill_06', qty: 1, base: 56, stones: 320, time: 4.4, xp: 280, mats: [['tr_12', 1], ['tr_46', 1], ['tr_45', 1]], desc: '衝擊金丹期核心仙丹。' },
  { id: 'alc_16', type: 'alchemy', tier: 6, reqLv: 18, name: '九轉還魂仙丹',   out: 'pill_18', qty: 1, base: 52, stones: 480, time: 5.0, xp: 380, mats: [['tr_12', 2], ['tr_47', 1], ['tr_50', 2]], desc: '六階仙品神丹，氣血內力全滿並暴增修為。' },

  // ---- 煉器（forging） ----
  { id: 'frg_01', type: 'forging', tier: 1, reqLv: 1,  name: '精鋼快意刀',     out: 'eq_wp_01', qty: 1, base: 94, stones: 10,  time: 1.6, xp: 26,  mats: [['oldIron', 3], ['wood', 2]], desc: '一階佩刀・外功 +22。' },
  { id: 'frg_02', type: 'forging', tier: 1, reqLv: 1,  name: '粗布俠客練功勁裝', out: 'eq_rb_01', qty: 1, base: 94, stones: 10, time: 1.6, xp: 26, mats: [['boarHide', 2], ['harePelt', 2]], desc: '一階勁裝・氣血 +90、外防 +14。' },
  { id: 'frg_03', type: 'forging', tier: 1, reqLv: 2,  name: '精鐵淬火石',     out: 'it_25',    qty: 2, base: 90, stones: 12,  time: 1.5, xp: 28,  mats: [['oldIron', 2], ['it_50', 1]], desc: '裝備 +1~+6 淬鍊強化必備礦石。' },
  { id: 'frg_04', type: 'forging', tier: 1, reqLv: 3,  name: '護爐穩火符',     out: 'it_27',    qty: 2, base: 86, stones: 18,  time: 1.8, xp: 36,  mats: [['bamboo', 2], ['herb', 2], ['it_50', 1]], desc: '煉製輔材：成功率 +12%、失敗保半數材料、強化防掉階。' },
  { id: 'frg_05', type: 'forging', tier: 2, reqLv: 4,  name: '玄鐵長劍',       out: 'eq_wp_02', qty: 1, base: 82, stones: 38,  time: 2.3, xp: 60,  mats: [['tr_18', 2], ['wolfFang', 2]], desc: '二階靈品劍・外功 +42、法攻 +25。' },
  { id: 'frg_06', type: 'forging', tier: 2, reqLv: 5,  name: '青竹靈袍',       out: 'eq_rb_02', qty: 1, base: 82, stones: 38,  time: 2.3, xp: 60,  mats: [['bamboo', 4], ['spiderSilk', 2]], desc: '二階靈品法袍・氣血 +260、外防 +28。' },
  { id: 'frg_07', type: 'forging', tier: 2, reqLv: 6,  name: '陣眼定位靈石',   out: 'q2_array_stone', qty: 1, base: 78, stones: 45, time: 2.4, xp: 68, mats: [['it_50', 3], ['tr_20', 1]], desc: '點亮青州據點傳送陣眼之關鍵靈石。' },
  { id: 'frg_08', type: 'forging', tier: 3, reqLv: 7,  name: '青竹蜂雲靈劍',   out: 'eq_wp_06', qty: 1, base: 75, stones: 85,  time: 3.0, xp: 105, mats: [['tr_20', 2], ['tr_21', 1], ['tr_18', 2]], desc: '三階靈劍・外功 +95、法攻 +170。' },
  { id: 'frg_09', type: 'forging', tier: 3, reqLv: 8,  name: '青雲素白鶴氅法衣', out: 'eq_rb_06', qty: 1, base: 75, stones: 85, time: 3.0, xp: 105, mats: [['tr_38', 2], ['spiderSilk', 3]], desc: '三階法衣・氣血 +720、外防 +75。' },
  { id: 'frg_10', type: 'forging', tier: 3, reqLv: 9,  name: '天師桃木雷符劍', out: 'eq_wp_07', qty: 1, base: 72, stones: 100, time: 3.2, xp: 120, mats: [['tr_21', 2], ['tr_19', 1]], desc: '玄品法劍，蘊含雷符之力。' },
  { id: 'frg_11', type: 'forging', tier: 4, reqLv: 11, name: '玄陰離火雙儀扇', out: 'eq_wp_09', qty: 1, base: 66, stones: 175, time: 3.6, xp: 185, mats: [['tr_45', 1], ['tr_46', 1], ['tr_22', 2]], desc: '四階地品法寶雙儀扇。' },
  { id: 'frg_12', type: 'forging', tier: 4, reqLv: 12, name: '八陣靈樞羅盤',   out: 'eq_oh_06', qty: 1, base: 65, stones: 190, time: 3.8, xp: 195, mats: [['tr_20', 2], ['tr_23', 1], ['q2_array_stone', 1]], desc: '副手法寶・法攻 +18、冷卻縮減 +4%。' },
  { id: 'frg_13', type: 'forging', tier: 5, reqLv: 15, name: '庚金太白誅邪劍', out: 'eq_wp_14', qty: 1, base: 56, stones: 340, time: 4.5, xp: 300, mats: [['tr_24', 2], ['tr_25', 1], ['tr_47', 1]], desc: '五階天品仙劍・外功 +145、法攻 +210、暴擊 +8%。' },
  { id: 'frg_14', type: 'forging', tier: 5, reqLv: 16, name: '星辰玄甲仙袍',   out: 'eq_rb_14', qty: 1, base: 54, stones: 360, time: 4.6, xp: 320, mats: [['tr_37', 2], ['tr_39', 2], ['tr_25', 1]], desc: '五階天品仙袍・氣血 +1180、外防 +115。' },
  { id: 'frg_15', type: 'forging', tier: 1, reqLv: 2,  name: '測靈符',         out: 'it_aura_talisman', qty: 2, base: 92, stones: 10, time: 1.2, xp: 24, mats: [['bamboo', 2], ['herb', 1]], desc: '揭示全圖本輪 5 分鐘靈脈潮汐倍率排行榜。' },
  { id: 'frg_16', type: 'forging', tier: 2, reqLv: 4,  name: '尋脈靈氣盤',     out: 'it_compass', qty: 1, base: 82, stones: 45, time: 2.2, xp: 58, mats: [['tr_18', 1], ['tr_20', 1], ['it_50', 2]], desc: '開啟 10 分鐘即時靈氣雷達與五行潮汐監測。' }
];
const RECIPE_MAP = Object.create(null);
for (const r of RECIPES) RECIPE_MAP[r.id] = r;

// =====================================================================================================
// 3. 存檔狀態與等級公式
// =====================================================================================================
const DEF_PROF = () => ({ lv: 1, xp: 0, totalXp: 0, furnaceLv: 1, crafted: 0, failed: 0 });
const DEF_STATE = () => ({ alchemy: DEF_PROF(), forging: DEF_PROF(), gearMeta: {} });
let SC = DEF_STATE();

function fixProf(raw) {
  const p = DEF_PROF();
  if (!raw || typeof raw !== 'object') return p;
  p.lv = Math.max(1, Math.min(MAX_LV, Math.floor(+raw.lv || 1)));
  p.xp = Math.max(0, Math.floor(+raw.xp || 0));
  p.totalXp = Math.max(0, Math.floor(+raw.totalXp || 0));
  p.furnaceLv = Math.max(1, Math.min(4, Math.floor(+raw.furnaceLv || 1)));
  p.crafted = Math.max(0, Math.floor(+raw.crafted || 0));
  p.failed = Math.max(0, Math.floor(+raw.failed || 0));
  return p;
}

function loadState() {
  try {
    const raw = XX.save && XX.save.get ? XX.save.get(SAVE_KEY, null) : null;
    if (raw && typeof raw === 'object') {
      SC = {
        alchemy: fixProf(raw.alchemy),
        forging: fixProf(raw.forging),
        gearMeta: raw.gearMeta && typeof raw.gearMeta === 'object' ? Object.assign({}, raw.gearMeta) : {}
      };
    } else {
      SC = DEF_STATE();
    }
  } catch (e) { SC = DEF_STATE(); }
  return SC;
}

function saveState() {
  try {
    if (XX.save && XX.save.set) XX.save.set(SAVE_KEY, SC);
  } catch (e) { /* save */ }
}

function xpNeed(lv) {
  const l = Math.max(1, lv || 1);
  return l >= MAX_LV ? 0 : Math.round(60 * Math.pow(l, 1.4));
}

function rankTitle(type, lv) {
  const l = Math.max(1, lv || 1);
  if (type === 'alchemy') {
    if (l >= 18) return '仙丹宗師';
    if (l >= 15) return '五品丹聖';
    if (l >= 11) return '四品丹宗';
    if (l >= 7)  return '三品丹師';
    if (l >= 4)  return '二品丹師';
    return '一品丹徒';
  }
  if (l >= 18) return '仙器大宗師';
  if (l >= 15) return '五品器聖';
  if (l >= 11) return '四品器宗';
  if (l >= 7)  return '三品器師';
  if (l >= 4)  return '二品器師';
  return '一品鐵徒';
}

function getFurnace(type, lv) {
  const arr = FURNACES[type] || FURNACES.alchemy;
  const idx = Math.max(0, Math.min(arr.length - 1, (lv || SC[type].furnaceLv) - 1));
  return arr[idx];
}

function currentAura() {
  let a = 1.0;
  try {
    if (XX.aura && XX.aura.at && XX.player) a = Math.max(a, +XX.aura.at(XX.player.x, XX.player.z).aura || 1);
  } catch (e) { /* aura */ }
  try {
    if (XX.ch2 && XX.ch2.effectiveAura) a = Math.max(a, +XX.ch2.effectiveAura() || 1);
  } catch (e) { /* ch2 */ }
  return a;
}

function getStats(type) {
  const t = type === 'forging' ? 'forging' : 'alchemy';
  const p = SC[t];
  const f = getFurnace(t, p.furnaceLv);
  const nextF = (FURNACES[t] || [])[p.furnaceLv] || null;
  const dblChance = t === 'alchemy' ? Math.min(0.45, Math.max(0, (p.lv - 3) * 0.028)) : 0;
  const enhBonus = t === 'forging' ? +(p.lv * 1.5).toFixed(1) : 0;
  return {
    type: t,
    lv: p.lv,
    rank: rankTitle(t, p.lv),
    xp: p.xp,
    need: xpNeed(p.lv),
    totalXp: p.totalXp,
    crafted: p.crafted,
    failed: p.failed,
    furnace: f,
    nextFurnace: nextF,
    dblChance: +dblChance.toFixed(3),
    enhBonus
  };
}

function addCraftXp(type, amount) {
  const t = type === 'forging' ? 'forging' : 'alchemy';
  const p = SC[t];
  const gain = Math.max(1, Math.round(amount || 0));
  p.totalXp += gain;
  const prevLv = p.lv;
  let leveled = false;
  if (p.lv < MAX_LV) {
    p.xp += gain;
    while (p.lv < MAX_LV && p.xp >= xpNeed(p.lv)) {
      p.xp -= xpNeed(p.lv);
      p.lv += 1;
      leveled = true;
    }
    if (p.lv >= MAX_LV) p.xp = 0;
  }
  saveState();
  if (leveled) {
    const label = t === 'alchemy' ? '煉丹師' : '煉器師';
    toast('【' + label + '突破】Lv.' + prevLv + ' → Lv.' + p.lv + '（' + rankTitle(t, p.lv) + '）！');
    XX.emit('craftLevelUp', { type: t, prevLv, lv: p.lv, rank: rankTitle(t, p.lv) });
  }
  return { gain, lv: p.lv, leveled };
}

function rollQuality(type, reqLv) {
  const p = SC[type];
  const f = getFurnace(type, p.furnaceLv);
  const diff = Math.max(-4, p.lv - (reqLv || 1));
  const pPerf = Math.min(0.42, Math.max(0.01, 0.02 + Math.max(0, diff) * 0.022 + f.perf));
  const pSup  = Math.min(0.40, Math.max(0.05, 0.08 + Math.max(0, diff) * 0.025 + f.perf * 0.6));
  const pFine = Math.min(0.42, 0.22 + Math.max(0, diff) * 0.015);
  const r = Math.random();
  if (r < pPerf) return QUALITY_META[3];
  if (r < pPerf + pSup) return QUALITY_META[2];
  if (r < pPerf + pSup + pFine || p.lv >= 18) return QUALITY_META[1];
  return QUALITY_META[0];
}

// =====================================================================================================
// 4. 成功率公式、煉製執行、爐鼎升級、裝備強化
// =====================================================================================================
function calcRate(recipeId, opts) {
  const rec = RECIPE_MAP[recipeId];
  if (!rec) return null;
  const o = opts || {};
  const p = SC[rec.type];
  const f = getFurnace(rec.type, p.furnaceLv);
  const diff = p.lv - rec.reqLv;
  const lvMod = diff >= 0 ? diff * 4 : diff * 6;
  const aura = o.aura != null ? +o.aura : currentAura();
  const auraBonus = Math.min(10, Math.max(0, Math.round((aura - 1) * 3)));
  const assist = o.assist || 'none';
  const assistBonus = assist === 'charm' ? 12 : assist === 'stones' ? 8 : 0;
  const extraStones = assist === 'stones' ? rec.tier * 20 : 0;
  const raw = rec.base + lvMod + f.rate + auraBonus + assistBonus;
  const rate = Math.max(5, Math.min(98, Math.round(raw)));
  return {
    recipeId: rec.id,
    base: rec.base,
    lvMod,
    furnaceBonus: f.rate,
    auraBonus,
    assistBonus,
    extraStones,
    rate,
    timeSec: Math.max(0.5, +(rec.time * f.timeMult).toFixed(2))
  };
}

function canAfford(rec, opts) {
  const o = opts || {};
  const assist = o.assist || 'none';
  const extraStones = assist === 'stones' ? rec.tier * 20 : 0;
  const totalStones = rec.stones + extraStones;
  if (stones() < totalStones) return { ok: false, reason: '靈石不足（需 ' + totalStones + '）' };
  if (assist === 'charm' && has('it_27') < 1) return { ok: false, reason: '缺少護爐穩火符' };
  for (const [id, qty] of rec.mats) {
    if (has(id) < qty) return { ok: false, reason: '缺少材料：' + iname(id) + '（' + has(id) + '/' + qty + '）' };
  }
  return { ok: true, totalStones };
}

function craft(recipeId, opts) {
  const rec = RECIPE_MAP[recipeId];
  if (!rec) return { ok: false, reason: '無效配方' };
  const o = opts || {};
  const assist = o.assist || 'none';
  const afford = canAfford(rec, o);
  if (!afford.ok) { toast(afford.reason); return afford; }

  const rateInfo = calcRate(recipeId, o);
  // 扣除靈石、輔材與材料
  if (afford.totalStones > 0) addStones(-afford.totalStones);
  if (assist === 'charm') take('it_27', 1);
  for (const [id, qty] of rec.mats) take(id, qty);

  const rollVal = o.forceRoll != null ? o.forceRoll : (Math.random() * 100);
  const success = rollVal < rateInfo.rate;
  const prof = SC[rec.type];

  if (!success) {
    prof.failed += 1;
    const refundStones = Math.floor(rec.stones * 0.25);
    if (refundStones > 0) addStones(refundStones);
    const savedMats = [];
    if (assist === 'charm') {
      for (const [id, qty] of rec.mats) {
        const back = Math.ceil(qty * 0.5);
        if (back > 0) { give(id, back); savedMats.push(iname(id) + '×' + back); }
      }
    }
    const xpRes = addCraftXp(rec.type, Math.max(5, Math.round(rec.xp * 0.35)));
    const msg = (rec.type === 'alchemy' ? '炸爐失敗！' : '鍛造失手！') +
      '熟練度 +' + xpRes.gain +
      (refundStones ? '・返還靈石 ' + refundStones : '') +
      (savedMats.length ? '・穩火符保住 ' + savedMats.join('、') : '');
    toast(msg);
    try { if (XX.xvfx) { if (rec.type === 'alchemy') XX.xvfx.alchemyFx(XX.body || null, rec.reqLv >= 10 ? 3 : 1, false, false); else XX.xvfx.forgeFx(XX.body || null, rec.reqLv >= 10 ? 3 : 1, false); } } catch (e) { /* fx */ }
    const out = { ok: true, success: false, recipeId, rate: rateInfo.rate, xp: xpRes.gain, lv: xpRes.lv, refundStones, savedMats };
    XX.emit('craftDone', out);
    if (panelOpen) renderPanel();
    return out;
  }

  prof.crafted += 1;
  const q = o.forceQual != null ? (QUALITY_META[o.forceQual] || QUALITY_META[0]) : rollQuality(rec.type, rec.reqLv);
  const st = getStats(rec.type);
  let outQty = rec.qty;
  let doubled = false;
  if (rec.type === 'alchemy' && (q.tier === 3 || Math.random() < st.dblChance)) {
    outQty += 1;
    doubled = true;
  }
  give(rec.out, outQty);

  // 若為裝備，紀錄最高鍛造品質並刷新戰力
  const outItem = TL && TL.items && TL.items[rec.out];
  const isGear = !!(TL && TL.gearSlotOf && TL.gearSlotOf(outItem));
  if (isGear) {
    const cur = SC.gearMeta[rec.out] || { qualTier: 0, up: 0 };
    if (q.tier >= (cur.qualTier | 0)) cur.qualTier = q.tier;
    SC.gearMeta[rec.out] = cur;
    saveState();
    if (TL && TL.recalc) TL.recalc();
  } else if (rec.type === 'alchemy' && q.pillXp > 0) {
    const r = RLM();
    if (r && r.gain) {
      const tr = r.hasImmortal && r.hasImmortal() && r.state && r.state().focus === 'i' ? 'i' : 'm';
      try { r.gain(q.pillXp, tr); } catch (e) { /* realm */ }
    }
  }

  const xpRes = addCraftXp(rec.type, Math.round(rec.xp * (1 + q.tier * 0.2)));
  const msg = (rec.type === 'alchemy' ? '成丹！' : '成器！') +
    '[' + q.label + ']' + iname(rec.out) + ' ×' + outQty +
    (doubled ? '（雙倍出丹！）' : '') +
    '・熟練度 +' + xpRes.gain;
  toast(msg);
  try { if (XX.xvfx) { if (rec.type === 'alchemy') XX.xvfx.alchemyFx(XX.body || null, Math.max(1, q.tier + 1), true, q.tier >= 2 || rec.reqLv >= 10); else XX.xvfx.forgeFx(XX.body || null, Math.max(1, q.tier + 1), true); } } catch (e) { /* fx */ }
  const out = {
    ok: true, success: true, recipeId, outId: rec.out, qty: outQty, doubled,
    quality: q.id, qualTier: q.tier, qualLabel: q.label, rate: rateInfo.rate,
    xp: xpRes.gain, lv: xpRes.lv
  };
  XX.emit('craftDone', out);
  if (panelOpen) renderPanel();
  return out;
}

function upgradeFurnace(type) {
  const t = type === 'forging' ? 'forging' : 'alchemy';
  const p = SC[t];
  const next = (FURNACES[t] || [])[p.furnaceLv];
  if (!next) { toast('爐鼎已達最高階。'); return { ok: false, reason: 'max' }; }
  if (stones() < next.stones) { toast('靈石不足（需 ' + next.stones + '）'); return { ok: false, reason: 'stones' }; }
  for (const [id, qty] of next.mats) {
    if (has(id) < qty) { toast('缺少升級材料：' + iname(id) + '（' + has(id) + '/' + qty + '）'); return { ok: false, reason: 'mats' }; }
  }
  addStones(-next.stones);
  for (const [id, qty] of next.mats) take(id, qty);
  p.furnaceLv = next.lv;
  saveState();
  toast('爐鼎進階成功：「' + next.name + '」（成功率 +' + next.rate + '%）');
  if (panelOpen) renderPanel();
  return { ok: true, furnace: next };
}

function gearMeta(id) {
  const m = SC.gearMeta[id];
  const qt = m ? Math.max(0, Math.min(3, m.qualTier | 0)) : 0;
  const q = QUALITY_META[qt];
  return {
    qualTier: qt,
    qualLabel: q.label,
    qualColor: q.color,
    qualMult: q.gearMult,
    up: m ? (m.up | 0) : 0
  };
}

function calcEnhance(gearId, opts) {
  const cur = gearMeta(gearId);
  const nextLv = cur.up + 1;
  if (nextLv > 15) return null;
  const row = UPGRADE_CURVE[nextLv];
  const st = getStats('forging');
  const f = st.furnace;
  const protect = !!(opts && opts.protect);
  const rate = Math.max(10, Math.min(100, Math.round(row.rate + st.enhBonus + f.rate * 0.5 + (protect ? 6 : 0))));
  return { gearId, curUp: cur.up, nextUp: nextLv, row, rate, protect };
}

function enhanceGear(gearId, opts) {
  if (!has(gearId)) { toast('行囊中沒有這件裝備。'); return { ok: false, reason: 'missing' }; }
  const info = calcEnhance(gearId, opts);
  if (!info) { toast('此裝備已淬鍊至最高 +15！'); return { ok: false, reason: 'max' }; }
  const row = info.row;
  if (stones() < row.stones) { toast('靈石不足（需 ' + row.stones + '）'); return { ok: false, reason: 'stones' }; }
  if (has(row.mat) < row.qty) { toast('缺少淬鍊材料：' + iname(row.mat) + '（' + has(row.mat) + '/' + row.qty + '）'); return { ok: false, reason: 'mats' }; }
  if (info.protect && has('it_27') < 1) { toast('缺少護爐穩火符。'); return { ok: false, reason: 'charm' }; }

  addStones(-row.stones);
  take(row.mat, row.qty);
  if (info.protect) take('it_27', 1);

  const rollVal = (opts && opts.forceRoll != null) ? opts.forceRoll : (Math.random() * 100);
  const success = rollVal < info.rate;
  const rec = SC.gearMeta[gearId] || { qualTier: 0, up: 0 };

  if (success) {
    rec.up = info.nextUp;
    SC.gearMeta[gearId] = rec;
    saveState();
    const xpRes = addCraftXp('forging', 20 + info.nextUp * 12);
    if (TL && TL.recalc) TL.recalc();
    toast('淬鍊成功！' + iname(gearId) + ' +' + rec.up + '（全屬性再 +8%，煉器經驗 +' + xpRes.gain + '）');
    try { if (XX.xvfx && XX.xvfx.forgeFx) XX.xvfx.forgeFx(XX.body || null, Math.min(4, Math.ceil(rec.up / 3)), true); } catch (e) { /* fx */ }
    const out = { ok: true, success: true, gearId, up: rec.up, rate: info.rate, xp: xpRes.gain };
    XX.emit('gearEnhanced', out);
    if (panelOpen) renderPanel();
    return out;
  }

  let dropped = false;
  if (row.down && !info.protect && rec.up > 0) {
    rec.up -= 1;
    dropped = true;
  }
  SC.gearMeta[gearId] = rec;
  saveState();
  const xpRes = addCraftXp('forging', 10 + info.nextUp * 4);
  if (TL && TL.recalc) TL.recalc();
  toast('淬鍊失敗！' + (dropped ? iname(gearId) + ' 降至 +' + rec.up : (info.protect ? '護爐穩火符保住了強化等級' : '等級未變')) + '（煉器經驗 +' + xpRes.gain + '）');
  try { if (XX.xvfx && XX.xvfx.forgeFx) XX.xvfx.forgeFx(XX.body || null, 1, false); } catch (e) { /* fx */ }
  const out = { ok: true, success: false, gearId, up: rec.up, dropped, rate: info.rate, xp: xpRes.gain };
  XX.emit('gearEnhanced', out);
  if (panelOpen) renderPanel();
  return out;
}

loadState();

// =====================================================================================================
// 5. 三頁籤「煉丹／煉器閣」UI（快捷鍵 L 開關，含爐鼎升級、成功率拆解、煉製與強化）
// =====================================================================================================
let panelEl = null, panelOpen = false, curTab = 'alchemy', curSel = 'alc_01', curAssist = 'none', curEnhProtect = false;

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function ensurePanel() {
  if (panelEl || typeof document === 'undefined' || !document.body) return panelEl;
  const st = document.createElement('style');
  st.textContent =
    '#xxCraft{position:fixed;inset:0;z-index:92;background:rgba(12,16,18,.82);display:none;align-items:center;justify-content:center;font-family:"Noto Serif TC","Songti TC",serif;color:#ebe6da}' +
    '#xxCraft.on{display:flex}' +
    '#xxCraft .cr-box{width:min(880px,94vw);max-height:86vh;background:linear-gradient(180deg,#1d2322,#141918);border:1px solid rgba(196,170,118,.45);border-radius:12px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 18px 48px rgba(0,0,0,.6)}' +
    '#xxCraft .cr-hdr{padding:11px 16px;background:rgba(196,170,118,.1);border-bottom:1px solid rgba(196,170,118,.28);display:flex;align-items:center;justify-content:space-between;gap:12px}' +
    '#xxCraft .cr-tabs{display:flex;gap:8px}' +
    '#xxCraft .cr-tab{padding:5px 14px;border-radius:6px;border:1px solid rgba(196,170,118,.32);background:transparent;color:#d6ccb8;cursor:pointer;font-family:inherit;font-size:13px}' +
    '#xxCraft .cr-tab.on{background:rgba(196,170,118,.26);color:#fff6dc;border-color:#e2c683;font-weight:600}' +
    '#xxCraft .cr-x{background:none;border:1px solid rgba(255,255,255,.22);color:#e2dcd0;border-radius:6px;padding:3px 10px;cursor:pointer;font-size:13px}' +
    '#xxCraft .cr-bar{padding:9px 16px;background:rgba(0,0,0,.22);border-bottom:1px solid rgba(255,255,255,.08);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;font-size:12px}' +
    '#xxCraft .cr-xpwrap{display:flex;align-items:center;gap:8px}' +
    '#xxCraft .cr-xpbar{width:110px;height:6px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden}' +
    '#xxCraft .cr-xpfill{height:100%;background:linear-gradient(90deg,#68c78a,#ffd86b)}' +
    '#xxCraft .cr-body{display:grid;grid-template-columns:280px 1fr;min-height:380px;max-height:66vh;overflow:hidden}' +
    '#xxCraft .cr-list{border-right:1px solid rgba(255,255,255,.1);overflow-y:auto;padding:8px}' +
    '#xxCraft .cr-item{padding:8px 10px;border-radius:7px;border:1px solid transparent;cursor:pointer;margin-bottom:5px;display:flex;justify-content:space-between;align-items:center;font-size:13px;background:rgba(255,255,255,.03)}' +
    '#xxCraft .cr-item:hover{background:rgba(255,255,255,.07)}' +
    '#xxCraft .cr-item.on{background:rgba(196,170,118,.18);border-color:rgba(226,198,131,.55)}' +
    '#xxCraft .cr-det{padding:14px 18px;overflow-y:auto;font-size:13px;line-height:1.65}' +
    '#xxCraft .cr-btn{padding:6px 14px;border-radius:6px;border:1px solid rgba(226,198,131,.55);background:rgba(196,170,118,.22);color:#fff6dc;cursor:pointer;font-family:inherit;font-size:13px}' +
    '#xxCraft .cr-btn:hover{background:rgba(196,170,118,.36)}' +
    '#xxCraft .cr-btn:disabled{opacity:.42;cursor:not-allowed}' +
    '#xxCraft .cr-tag{font-size:11px;padding:1px 6px;border-radius:4px;background:rgba(255,255,255,.08)}' +
    '#xxCraft .cr-mats{margin:10px 0;padding:10px;border-radius:8px;background:rgba(0,0,0,.22);border:1px solid rgba(255,255,255,.08)}' +
    '#xxCraft .cr-ok{color:#8fe0a8}#xxCraft .cr-no{color:#f08a8a}';
  document.head.appendChild(st);

  panelEl = document.createElement('div');
  panelEl.id = 'xxCraft';
  panelEl.innerHTML =
    '<div class="cr-box">' +
      '<div class="cr-hdr">' +
        '<div style="display:flex;align-items:center;gap:12px"><b style="font-size:15px;letter-spacing:.12em;color:#f3dfb0">煉丹・煉器閣</b>' +
        '<div class="cr-tabs">' +
          '<button class="cr-tab" data-tab="alchemy">煉丹</button>' +
          '<button class="cr-tab" data-tab="forging">煉器</button>' +
          '<button class="cr-tab" data-tab="enhance">淬鍊強化</button>' +
        '</div></div>' +
        '<button class="cr-x" id="xxCraftClose">關閉 (L)</button>' +
      '</div>' +
      '<div class="cr-bar" id="xxCraftBar"></div>' +
      '<div class="cr-body"><div class="cr-list" id="xxCraftList"></div><div class="cr-det" id="xxCraftDet"></div></div>' +
    '</div>';
  document.body.appendChild(panelEl);

  panelEl.addEventListener('click', e => {
    if (e.target === panelEl || e.target.id === 'xxCraftClose') { closePanel(); return; }
    const tb = e.target.closest('[data-tab]');
    if (tb) { curTab = tb.dataset.tab; curSel = null; renderPanel(); return; }
    const it = e.target.closest('[data-sel]');
    if (it) { curSel = it.dataset.sel; renderPanel(); return; }
    const as = e.target.closest('[data-assist]');
    if (as) { curAssist = as.dataset.assist; renderPanel(); return; }
    if (e.target.id === 'xxCraftUpFurnace') { upgradeFurnace(curTab === 'alchemy' ? 'alchemy' : 'forging'); return; }
    if (e.target.id === 'xxCraftDo') { if (curSel) craft(curSel, { assist: curAssist }); return; }
    if (e.target.id === 'xxCraftEnhProt') { curEnhProtect = !!e.target.checked; renderPanel(); return; }
    if (e.target.id === 'xxCraftDoEnh') { if (curSel) enhanceGear(curSel, { protect: curEnhProtect }); return; }
    if (e.target.id === 'xxCraftEquip') {
      if (curSel && TL && TL.items && TL.items[curSel] && TL.gearSlotOf && TL.equip) {
        const sl = TL.gearSlotOf(TL.items[curSel]);
        if (sl) { TL.equip(sl, curSel); toast('已換上 ' + iname(curSel)); renderPanel(); }
      }
    }
  });
  return panelEl;
}

function ownedGearIds() {
  const out = [];
  if (!TL || !TL.state || !TL.state.bag || !TL.items || !TL.gearSlotOf) return out;
  for (const id in TL.state.bag) {
    if (has(id) > 0 && TL.gearSlotOf(TL.items[id])) out.push(id);
  }
  return out;
}

function renderPanel() {
  const el = ensurePanel();
  if (!el) return;
  for (const b of el.querySelectorAll('.cr-tab')) b.classList.toggle('on', b.dataset.tab === curTab);

  const profType = curTab === 'alchemy' ? 'alchemy' : 'forging';
  const st = getStats(profType);
  const pct = st.need > 0 ? Math.min(100, Math.round((st.xp / st.need) * 100)) : 100;
  const nf = st.nextFurnace;
  const nfHint = nf ? ('升級「' + nf.name + '」：靈石 ' + nf.stones + '・' + nf.mats.map(([id, q]) => iname(id) + '×' + q).join('、')) : '已達最高階爐鼎';

  el.querySelector('#xxCraftBar').innerHTML =
    '<div class="cr-xpwrap">' +
      '<b>' + (profType === 'alchemy' ? '煉丹師' : '煉器師') + ' Lv.' + st.lv + '</b>' +
      '<span class="cr-tag" style="color:#ffd86b">' + esc(st.rank) + '</span>' +
      '<div class="cr-xpbar"><div class="cr-xpfill" style="width:' + pct + '%"></div></div>' +
      '<span>' + (st.need > 0 ? st.xp + '/' + st.need : '滿級') + '</span>' +
      '<span style="color:#9ad6ff">靈石：' + stones() + '</span>' +
    '</div>' +
    '<div style="display:flex;align-items:center;gap:8px">' +
      '<span>爐鼎：<b>' + esc(st.furnace.name) + '</b>（成功率 +' + st.furnace.rate + '%）</span>' +
      (nf ? '<button class="cr-btn" id="xxCraftUpFurnace" title="' + esc(nfHint) + '">升級爐鼎</button>' : '<span class="cr-tag">滿階</span>') +
    '</div>';

  const listEl = el.querySelector('#xxCraftList');
  const detEl = el.querySelector('#xxCraftDet');

  if (curTab === 'enhance') {
    const gears = ownedGearIds();
    if (!curSel || gears.indexOf(curSel) < 0) curSel = gears[0] || null;
    listEl.innerHTML = gears.length ? gears.map(id => {
      const m = gearMeta(id);
      return '<div class="cr-item' + (id === curSel ? ' on' : '') + '" data-sel="' + esc(id) + '">' +
        '<span><span style="color:' + m.qualColor + '">[' + m.qualLabel + ']</span> ' + esc(iname(id)) + '</span>' +
        '<span class="cr-tag">+' + m.up + '</span></div>';
    }).join('') : '<div style="padding:16px;color:#9aa3a0">行囊中尚無可淬鍊的武器、法袍或副手，請先於「煉器」鍛造。</div>';

    if (!curSel) { detEl.innerHTML = '<div style="color:#9aa3a0">選擇一件裝備以進行淬鍊強化（+1～+15）。</div>'; return; }
    const m = gearMeta(curSel);
    const info = calcEnhance(curSel, { protect: curEnhProtect });
    const it = TL.items[curSel];
    let html = '<div style="display:flex;justify-content:space-between;align-items:center">' +
      '<h3 style="margin:0;color:' + m.qualColor + '">[' + m.qualLabel + '] ' + esc(iname(curSel)) + ' +' + m.up + '</h3>' +
      '<button class="cr-btn" id="xxCraftEquip">穿戴裝備</button></div>' +
      '<div style="color:#bfc7c2;margin-top:4px">' + esc(it.desc || '') + '</div>' +
      '<div style="margin-top:6px">品質倍率：<b>' + m.qualMult.toFixed(2) + '×</b>　強化倍率：<b>' + (1 + m.up * 0.08).toFixed(2) + '×</b></div>';
    if (!info) {
      html += '<div class="cr-mats">此裝備已達最高強化等級 <b>+15</b>！</div>';
    } else {
      const matOk = has(info.row.mat) >= info.row.qty;
      const stOk = stones() >= info.row.stones;
      html += '<div class="cr-mats">' +
        '<div>下一階：<b>+' + info.nextUp + '</b>（成功率 <b style="color:#ffd86b">' + info.rate + '%</b>，含煉器師加成 +' + st.enhBonus + '%）</div>' +
        '<div>消耗靈石：<span class="' + (stOk ? 'cr-ok' : 'cr-no') + '">' + stones() + ' / ' + info.row.stones + '</span></div>' +
        '<div>淬鍊材料：' + esc(iname(info.row.mat)) + ' <span class="' + (matOk ? 'cr-ok' : 'cr-no') + '">' + has(info.row.mat) + ' / ' + info.row.qty + '</span></div>' +
        (info.row.down ? '<div style="color:#f5b87a;margin-top:4px">⚠ +7 以上失敗會掉 1 級</div>' : '') +
        '<label style="display:inline-flex;align-items:center;gap:6px;margin-top:6px;cursor:pointer">' +
        '<input type="checkbox" id="xxCraftEnhProt"' + (curEnhProtect ? ' checked' : '') + '> 使用護爐穩火符（' + has('it_27') + '/1，成功率 +6% 且防掉階）</label>' +
        '</div>' +
        '<button class="cr-btn" id="xxCraftDoEnh"' + (!(matOk && stOk && (!curEnhProtect || has('it_27') > 0)) ? ' disabled' : '') + '>開始淬鍊 (+' + info.nextUp + ')</button>';
    }
    detEl.innerHTML = html;
    return;
  }

  const list = RECIPES.filter(r => r.type === curTab);
  if (!curSel || !RECIPE_MAP[curSel] || RECIPE_MAP[curSel].type !== curTab) curSel = list[0] ? list[0].id : null;

  listEl.innerHTML = list.map(r => {
    const ok = canAfford(r, { assist: 'none' }).ok;
    return '<div class="cr-item' + (r.id === curSel ? ' on' : '') + '" data-sel="' + esc(r.id) + '">' +
      '<span><span style="color:' + TIER_COLS[r.tier] + '">[' + r.tier + '階]</span> ' + esc(r.name) + '</span>' +
      '<span class="cr-tag ' + (ok ? 'cr-ok' : '') + '">Lv.' + r.reqLv + '</span></div>';
  }).join('');

  const rec = RECIPE_MAP[curSel];
  if (!rec) { detEl.innerHTML = ''; return; }
  const rateInfo = calcRate(rec.id, { assist: curAssist });
  const afford = canAfford(rec, { assist: curAssist });

  detEl.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center">' +
      '<h3 style="margin:0;color:' + TIER_COLS[rec.tier] + '">' + esc(rec.name) + '</h3>' +
      '<span class="cr-tag">' + TIER_NAMES[rec.tier] + '・建議 Lv.' + rec.reqLv + '</span>' +
    '</div>' +
    '<div style="color:#bfc7c2;margin-top:4px">' + esc(rec.desc) + '</div>' +
    '<div style="margin-top:6px">產出：<b>' + esc(iname(rec.out)) + ' ×' + rec.qty + '</b>　熟練度：<b>+' + rec.xp + '</b>（失敗仍得 35%）</div>' +
    '<div class="cr-mats">' +
      '<div><b>所需材料</b></div>' +
      rec.mats.map(([id, qty]) => {
        const cur = has(id);
        return '<div>・' + esc(iname(id)) + '：<span class="' + (cur >= qty ? 'cr-ok' : 'cr-no') + '">' + cur + ' / ' + qty + '</span></div>';
      }).join('') +
      '<div>・靈石：<span class="' + (stones() >= rec.stones + rateInfo.extraStones ? 'cr-ok' : 'cr-no') + '">' + stones() + ' / ' + (rec.stones + rateInfo.extraStones) + '</span></div>' +
    '</div>' +
    '<div class="cr-mats">' +
      '<div><b>成功率試算：<span style="color:#ffd86b;font-size:15px">' + rateInfo.rate + '%</span></b></div>' +
      '<div style="font-size:12px;color:#b8c7be">基礎 ' + rateInfo.base + '% ' +
        (rateInfo.lvMod >= 0 ? '+ 師階 +' + rateInfo.lvMod + '%' : '− 越階 ' + Math.abs(rateInfo.lvMod) + '%') +
        ' + 爐鼎 +' + rateInfo.furnaceBonus + '% + 靈氣 +' + rateInfo.auraBonus + '% + 輔材 +' + rateInfo.assistBonus + '%</div>' +
      '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="cr-tab' + (curAssist === 'none' ? ' on' : '') + '" data-assist="none">無輔材</button>' +
        '<button class="cr-tab' + (curAssist === 'stones' ? ' on' : '') + '" data-assist="stones">穩火靈石 (+8%，+' + (rec.tier * 20) + '靈石)</button>' +
        '<button class="cr-tab' + (curAssist === 'charm' ? ' on' : '') + '" data-assist="charm">護爐穩火符 (+12%/保半材，餘' + has('it_27') + ')</button>' +
      '</div>' +
    '</div>' +
    '<div style="display:flex;align-items:center;gap:12px">' +
      '<button class="cr-btn" id="xxCraftDo"' + (!afford.ok ? ' disabled' : '') + '>' + (curTab === 'alchemy' ? '開爐煉丹' : '起火鍛造') + '</button>' +
      (!afford.ok ? '<span class="cr-no" style="font-size:12px">' + esc(afford.reason) + '</span>' : '<span style="font-size:12px;color:#9ef0a8">材料齊全，可立即煉製</span>') +
    '</div>';
}

function openPanel(tab) {
  if (tab === 'alchemy' || tab === 'forging' || tab === 'enhance') curTab = tab;
  const el = ensurePanel();
  if (!el) return false;
  panelOpen = true;
  renderPanel();
  el.classList.add('on');
  return true;
}

function closePanel() {
  if (panelEl) panelEl.classList.remove('on');
  panelOpen = false;
}

function togglePanel(tab) {
  if (panelOpen) closePanel();
  else openPanel(tab);
  return panelOpen;
}

// ---- 常駐快捷按鈕（僅在遊玩狀態顯示，避免遮擋標題畫面） ----
let hudBtnEl = null;
function ensureHudBtn() {
  if (hudBtnEl || typeof document === 'undefined' || !document.body) return hudBtnEl;
  const st = document.createElement('style');
  st.textContent =
    '#xxCraftBtn{position:fixed;right:16px;bottom:24px;z-index:44;padding:6px 12px;border-radius:9px;' +
    'background:rgba(20,24,22,.84);border:1px solid rgba(226,198,131,.48);color:#f3dfb0;' +
    'font-family:"Noto Serif TC","Songti TC",sans-serif;font-size:12px;letter-spacing:.08em;cursor:pointer;' +
    'box-shadow:0 4px 14px rgba(0,0,0,.38);backdrop-filter:blur(4px);display:none;align-items:center;gap:6px;' +
    'transition:background .18s ease,border-color .18s ease,transform .15s ease}' +
    '#xxCraftBtn:hover{background:rgba(196,170,118,.26);border-color:#ffd86b;transform:translateY(-1px)}' +
    '#xxCraftBtn.on{display:inline-flex}' +
    '#xxCraftBtn .cb-k{font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(255,255,255,.1);color:#e2dcd0}';
  document.head.appendChild(st);
  hudBtnEl = document.createElement('button');
  hudBtnEl.id = 'xxCraftBtn';
  hudBtnEl.type = 'button';
  hudBtnEl.title = '開啟煉丹・煉器閣 (L)';
  hudBtnEl.innerHTML = '<span>煉丹・煉器</span><span class="cb-k">L</span>';
  hudBtnEl.addEventListener('click', () => togglePanel());
  document.body.appendChild(hudBtnEl);
  return hudBtnEl;
}
function syncHudBtn() {
  const b = ensureHudBtn();
  if (!b) return;
  b.classList.toggle('on', XX.state === 'play');
}
if (typeof XX.on === 'function') XX.on('state', syncHudBtn);
if (typeof XX.onReady === 'function') XX.onReady(syncHudBtn, 'craftHudBtn');
setTimeout(syncHudBtn, 400);

if (typeof addEventListener === 'function') {
  addEventListener('keydown', e => {
    if (e.repeat) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'KeyL' && (XX.state === 'play' || panelOpen)) {
      e.preventDefault();
      togglePanel();
    } else if (e.code === 'Escape' && panelOpen) {
      closePanel();
    }
  });
}

XX.craft = {
  recipes: RECIPES,
  furnaces: FURNACES,
  upgradeCurve: UPGRADE_CURVE,
  state: () => ({ alchemy: Object.assign({}, SC.alchemy), forging: Object.assign({}, SC.forging), gearMeta: Object.assign({}, SC.gearMeta) }),
  stats: getStats,
  xpNeed,
  rankTitle,
  calcRate,
  canAfford: (id, opts) => RECIPE_MAP[id] ? canAfford(RECIPE_MAP[id], opts) : { ok: false, reason: '無效配方' },
  craft,
  upgradeFurnace,
  gearMeta,
  calcEnhance,
  enhanceGear,
  addXp: addCraftXp,
  open: openPanel,
  close: closePanel,
  toggle: togglePanel,
  isOpen: () => panelOpen,
  load: loadState,
  save: saveState,
  resetForTest: () => { SC = DEF_STATE(); saveState(); if (TL && TL.recalc) TL.recalc(); if (panelOpen) renderPanel(); return SC; }
};
