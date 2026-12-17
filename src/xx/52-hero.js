// src/xx/52-hero.js — 修仙人物創造 core: XX.hero (spec docs/modules/charcreate.md, STEP 1)
// Schema + GAME_DNA, validation / repair (fix), the `hero` save key, the RPG tables translated to game scale
// (出身 grants, 靈根 affinity, 命格 mods through XX.combat.modSources), name / 稱謂 text filter (talk / toast wrappers),
// onStart (called by 80's doStart right after townLife.begin). Appearance jobs (53) arrive in STEP 2: until then
// apply() is a no-op and `ready` resolves at once. A missing `hero` key = legacy: nothing here changes a number.
const XX = window.XX; if (!XX) return;
const H = XX.hero = XX.hero || {};
const clamp = XX.clamp;
const logE = (l, e) => { try { XX.logErr('hero.' + l, e); } catch (e2) { /* never throw */ } };

// =====================================================================================================
// 1. DNA schema (ported keys only; ranges = creator sliders, body ranges per spec §3.1) and GAME_DNA
// =====================================================================================================
const N = (lo, hi, d) => ({ t: 'n', lo, hi, d }), CO = d => ({ t: 'c', d }), EN = (l, d) => ({ t: 'e', l, d }), BO = d => ({ t: 'b', d });
const DNA_KEYS = {
  // body
  height: N(1.50, 1.76, 1.62), headScale: N(.85, 1.15, 1), bust: N(.7, 1.45, 1), waist: N(.8, 1.15, 1), hip: N(.85, 1.3, 1), shoulder: N(.85, 1.12, 1), legs: N(.88, 1.18, 1),
  // face sculpt
  faceShape: EN(['orig', 'melon', 'oval', 'vshape', 'round', 'noble'], 'orig'), faceSize: N(.92, 1.12, 1), facePosY: N(-.06, .06, 0), facePosZ: N(-.06, .06, 0),
  fWidth: N(-.2, .2, 0), fJaw: N(-.25, .25, 0), fChin: N(-.2, .2, 0), fCheek: N(-.25, .25, 0), fNose: N(-.35, .45, 0), fEar: N(0, 1, 0),
  // hair shape / style / paint
  hairSize: N(.96, 1.25, 1), hairLen: N(.55, 1.35, 1), hairPosY: N(-.03, .03, 0), hairPosZ: N(-.03, .03, 0),
  hairStyle: EN(['long', 'buns', 'pony', 'bob', 'updo'], 'long'), hairPhys: BO(true),
  hairOrig: BO(true), hairCol: CO('#151520'), hairTip: CO('#6b4da8'), hairGrad: N(0, 1, 0),
  // skin (head + body)
  skinTint: CO('#ffffff'), skinBright: N(.72, 1.15, 1), skinWarm: N(-.3, .4, 0),
  // head paint ('orig' = keep the texture's own part)
  blushStr: N(0, 1, 0), blushCol: CO('#f28c9c'),
  mark: EN(['none', 'dot', 'lotus', 'sword', 'frost', 'demon'], 'none'), markCol: CO('#d93848'), markSize: N(.5, 1.6, 1),
  eyeShape: EN(['orig', 'almond', 'droopy', 'phoenix', 'round', 'sharp'], 'orig'), lashCol: CO('#1e1724'), eyeSize: N(.84, 1.32, 1), eyePosX: N(-14, 14, 0), eyePosY: N(-14, 14, 0),
  irisStyle: EN(['orig', 'crystal', 'cat', 'lotus', 'ring', 'starry'], 'orig'), eyeL: CO('#3d7be6'), eyeR: CO('#3d7be6'), eyeHetero: BO(false),
  irisSize: N(.78, 1.35, 1), irisPosX: N(-10, 10, 0), irisPosY: N(-10, 10, 0), eyeMix: N(0, 1, .88), eyeGlow: N(0, 1, .65),
  browStyle: EN(['orig', 'willow', 'crescent', 'phoenix', 'soft', 'sword'], 'orig'), browCol: CO('#241c24'), browStr: N(0, 1, .85), browSize: N(.65, 1.4, 1), browPosX: N(-14, 14, 0), browPosY: N(-14, 14, 0),
  mouthStyle: EN(['orig', 'smile', 'cat', 'full', 'parted', 'serene'], 'orig'), lipCol: CO('#de5b73'), lipStr: N(0, 1, .65), mouthSize: N(.65, 1.45, 1), mouthPosX: N(-12, 12, 0), mouthPosY: N(-14, 14, 0),
  // costume (sect 'yunmeng0' = today's 雲夢 look; colours are only read for other sects — STEP 2 maps them to the atlas)
  sect: EN(['yunmeng0', 'danxia', 'yunmeng', 'qingyun', 'taixu', 'fentian', 'xuanyin'], 'yunmeng0'),
  cMain: CO('#f7f4fa'), cHem: CO('#e2c682'), cGauze: CO('#cbb6f0'), cBelt: CO('#5d3c63'), cRib: CO('#f2b3dc'), cLine: CO('#d46b9a'),
  // parts (no pSkirt: §3.5)
  pGauze: BO(true), pBelt: BO(true), pSleeve: BO(true), pRibbon: BO(true),
  // blade
  blade: EN(['ling', 'lotusSword', 'iceSword', 'fireSword', 'darkSword', 'jadeSword'], 'ling'), swScale: N(.55, .9, .56)
};
const GROUPS = {
  body: ['height', 'headScale', 'bust', 'waist', 'hip', 'shoulder', 'legs'],
  face: ['faceShape', 'faceSize', 'facePosY', 'facePosZ', 'fWidth', 'fJaw', 'fChin', 'fCheek', 'fNose', 'fEar'],
  hairShape: ['hairSize', 'hairLen', 'hairPosY', 'hairPosZ'],
  hairStyle: ['hairStyle', 'hairPhys'],
  hairPaint: ['hairOrig', 'hairCol', 'hairTip', 'hairGrad'],
  headPaint: ['skinTint', 'skinBright', 'skinWarm', 'blushStr', 'blushCol', 'mark', 'markCol', 'markSize', 'eyeShape', 'lashCol', 'eyeSize', 'eyePosX', 'eyePosY',
    'irisStyle', 'eyeL', 'eyeR', 'eyeHetero', 'irisSize', 'irisPosX', 'irisPosY', 'eyeMix', 'eyeGlow', 'browStyle', 'browCol', 'browStr', 'browSize', 'browPosX', 'browPosY',
    'mouthStyle', 'lipCol', 'lipStr', 'mouthSize', 'mouthPosX', 'mouthPosY'],
  skinBody: ['skinTint', 'skinBright', 'skinWarm'],
  costume: ['sect', 'cMain', 'cHem', 'cGauze', 'cBelt', 'cRib', 'cLine'],
  parts: ['pGauze', 'pBelt', 'pSleeve', 'pRibbon'],
  blade: ['blade', 'swScale']
};
const GAME_DNA = {}; for (const k in DNA_KEYS) GAME_DNA[k] = DNA_KEYS[k].d;
Object.freeze(GAME_DNA);
const HEX = /^#[0-9a-f]{6}$/i;
const DNA_ALIAS = { hairStyle: { ponytail: 'pony' } };   // the creator's own enum names
function fixVal(k, v) {
  const s = DNA_KEYS[k];
  if (DNA_ALIAS[k] && typeof v === 'string' && DNA_ALIAS[k][v]) v = DNA_ALIAS[k][v];
  if (s.t === 'n') return (typeof v === 'number' && isFinite(v)) ? clamp(v, s.lo, s.hi) : s.d;
  if (s.t === 'c') return (typeof v === 'string' && HEX.test(v)) ? v.toLowerCase() : s.d;
  if (s.t === 'e') return (typeof v === 'string' && s.l.indexOf(v) >= 0) ? v : s.d;
  return typeof v === 'boolean' ? v : s.d;
}
function fixDna(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const o = {};
  for (const k in DNA_KEYS) o[k] = Object.prototype.hasOwnProperty.call(d, k) ? fixVal(k, d[k]) : DNA_KEYS[k].d;
  return o;
}
// groups of `dna` that differ from GAME_DNA (empty array = the game's own look: no work, no pixel changes)
function dnaDiff(dna) {
  const out = []; if (!dna) return out;
  for (const g in GROUPS) { for (const k of GROUPS[g]) if (dna[k] !== GAME_DNA[k]) { out.push(g); break; } }
  return out;
}

// =====================================================================================================
// 2. RPG tables (game scale, spec §5)
// =====================================================================================================
const ELS = ['metal', 'wood', 'water', 'fire', 'earth'];
const EL_N = { metal: '金', wood: '木', water: '水', fire: '火', earth: '土' };
const SURNAMES = ['蘇', '林', '洛', '沈', '楚', '顧', '葉', '蕭', '秦', '白', '沐', '雲', '謝', '陸', '江', '南宮', '慕容', '上官', '歐陽', '司徒'];
const GIVEN = ['清瑤', '墨塵', '青鸞', '寒霜', '雲舒', '婉清', '無雙', '靈韻', '知秋', '星河', '明月', '琉璃', '映雪', '長風', '語嫣', '若初', '千尋', '歸鴻', '淺淺', '玄音'];
const TITLES = ['青蓮劍子', '九天玄女', '太虛散人', '寒宮聖女', '丹霞真君', '紫霄劍仙', '雲夢仙子', '焚天炎尊', '玄陰魔姬', '問道天驕', '星河道君', '月華真人'];
// female-leaning subsets (new characters default to addr 'f', review F17)
const GIVEN_F = ['清瑤', '青鸞', '寒霜', '雲舒', '婉清', '無雙', '靈韻', '知秋', '明月', '琉璃', '映雪', '語嫣', '若初', '千尋', '淺淺', '玄音', '紫鳶', '凝霜', '沐雪', '蘅芷'];
const TITLES_F = ['青蓮劍子', '九天玄女', '寒宮聖女', '紫霄劍仙', '雲夢仙子', '玄陰魔姬', '月華真人', '素心仙子', '凌波仙子', '問道天驕', '瑤光真人', '飛霜劍姬'];
// 出身: childhoods inside 煙雨鎮; grant once after begin() (value in 文, ≤ 24 each)
const ORIGINS = [
  { id: 'genglu', n: '耕讀之家', d: '沈家小院長大，晴耕雨讀', item: 'ration', cnt: 2, val: 8, g: '乾糧 ×2', sect: 'yunmeng0' },
  { id: 'biaoju', n: '鏢局習武', d: '自幼隨鏢師扎馬練拳', item: 'it_43', cnt: 1, val: 15, g: '磨劍淬鋒磨刀石 ×1', sect: 'danxia' },
  { id: 'yaotang', n: '回春堂學徒', d: '識得百草，略通包紮', item: 'pill_11', cnt: 1, val: 24, g: '止血金創散 ×1', sect: 'yunmeng' },
  { id: 'yujia', n: '南渡口漁家', d: '水邊長大，搖得一手好櫓', coins: 15, val: 15, g: '銅錢 +15 文', sect: 'qingyun' },
  { id: 'dangpu', n: '當鋪學徒', d: '跟著朝奉看過不少古物', coins: 20, val: 20, g: '銅錢 +20 文', sect: 'taixu' },
  { id: 'citang', n: '祠堂拾來的孩子', d: '身世成謎，命數難測', val: 0, g: '命格推演 +1', rerolls: 1, sect: 'xuanyin' }
];
const ORIGIN = {}; for (const o of ORIGINS) ORIGIN[o.id] = o;
const GRANT_CAP = 60;   // 文: 出身 + 命格 coin grants together (below the 90 文 robe)
const RAR = { red: { n: '紅', w: .14, col: '#c0392b' }, org: { n: '橙', w: .24, col: '#c8742a' }, pur: { n: '紫', w: .30, col: '#7b4bb0' }, blu: { n: '藍', w: .20, col: '#2f6ca8' }, grn: { n: '綠', w: .12, col: '#3f8d78' } };
const RAR_ORDER = ['red', 'org', 'pur', 'blu', 'grn'];
const FATES = [
  { id: 'tiandu', n: '天妒英才', r: 'red', m: { exp: 4, hp: -2 } },
  { id: 'wusheng', n: '劍聖轉世', r: 'red', m: { dmgSword: 3, crit: 1 } },
  { id: 'guigu', n: '鬼谷外門', r: 'red', m: { cdr: 2, exp: 1 } },
  { id: 'qingguo', n: '傾國傾城', r: 'red', m: { dodge: 2, crit: 1 } },
  { id: 'hundun', n: '混沌道胎', r: 'red', m: { allStat: 2, exp: 1 } },
  { id: 'jianxin', n: '劍心通明', r: 'red', m: { crit: 2, critDmg: 4 } },
  { id: 'hongmeng', n: '鴻蒙紫氣', r: 'red', m: { exp: 2, mpRegen: 4 } },
  { id: 'shengti', n: '人族聖體', r: 'org', m: { hp: 3, def: 1 } },
  { id: 'tianling', n: '天靈之體', r: 'org', m: { mp: 4, exp: 1 } },
  { id: 'dandao', n: '丹道奇才', r: 'org', m: { pill: 6 } },
  { id: 'fujia', n: '富甲一方', r: 'org', m: {}, coins: 24 },
  { id: 'fenghuang', n: '鳳凰血脈', r: 'org', m: { hp: 2, hpRegen: 3 } },
  { id: 'daogu', n: '先天道骨', r: 'org', m: { exp: 2, cdr: 1 } },
  { id: 'jianqi', n: '劍氣凜然', r: 'pur', m: { dmgSword: 2 } },
  { id: 'linghu', n: '靈狐之魅', r: 'pur', m: { dodge: 1, crit: 1 } },
  { id: 'bingji', n: '冰肌玉骨', r: 'pur', m: { def: 2 } },
  { id: 'jimin', n: '機敏過人', r: 'pur', m: { cdr: 1, move: 1 } },
  { id: 'zhendao', n: '陣道通玄', r: 'pur', m: { zoneDur: 4 } },
  { id: 'yaoxiang', n: '藥香環繞', r: 'pur', m: { hpRegen: 4 } },
  { id: 'xingchen', n: '星辰垂青', r: 'pur', m: { exp: 1, crit: 1 } },
  { id: 'ercong', n: '耳聰目明', r: 'blu', m: { rangeRanged: 3 } },
  { id: 'shenqing', n: '身輕如燕', r: 'blu', m: { move: 1.5 } },
  { id: 'jiayin', n: '家境殷實', r: 'blu', m: {}, coins: 12 },
  { id: 'xinru', n: '心如止水', r: 'blu', m: { mpRegen: 3 } },
  { id: 'jingu', n: '筋骨強健', r: 'blu', m: { hpFlat: 20 } },
  { id: 'shoujiao', n: '手腳麻利', r: 'grn', m: { atkSpd: 1 } },
  { id: 'tige', n: '體格健朗', r: 'grn', m: { pdefFlat: 2 } },
  { id: 'shanye', n: '山野求生', r: 'grn', m: { hpRegen: 2 } },
  { id: 'shuxiang', n: '書香門第', r: 'grn', m: { exp: .5 } },
  { id: 'qingxin', n: '清心寡欲', r: 'grn', m: { mpRegen: 2 } }
];
const FATE = {}; for (const f of FATES) FATE[f.id] = f;
const EXP_CAP = 6;
// mod key → label (percent unless *Flat)
const MOD_N = { exp: '修為獲取', hp: '氣血上限', hpFlat: '氣血上限', mp: '內力上限', crit: '暴擊率', critDmg: '暴擊傷害', cdr: '冷卻縮減', dodge: '閃避', allStat: '六維', def: '防禦',
  pdefFlat: '外功防禦', dmgSword: '劍法傷害', dmgSpell: '法術傷害', pill: '丹藥藥效', zoneDur: '陣法持續', move: '移動速度', atkSpd: '出招速度', rangeRanged: '遠程射程',
  hpRegen: '氣血回復', mpRegen: '內力回復', statusChance: '異常機率',
  dmg_metal: '金系傷害', dmg_wood: '木系傷害', dmg_poison_yin: '毒系傷害', dmg_water: '水系傷害', dmg_ice: '冰系傷害', dmg_fire: '火系傷害',
  dmg_lightning: '雷系傷害', dmg_earth: '土系傷害', dmg_holy_zen: '禪系傷害' };
function modText(k, v) { const f = /Flat$/.test(k), s = v > 0 ? '+' : '−', a = Math.abs(v); return (MOD_N[k] || k) + ' ' + s + (Math.round(a * 10) / 10) + (f ? '' : '%'); }
// 靈根
const EL_UNIT = { metal: { crit: 1.5 }, wood: { hpRegen: 3 }, water: { mpRegen: 3 }, fire: { dmgSpell: 2.5 }, earth: { def: 2.5 } };
const GRADE_UNITS = { tian: [1, 1.2], di: [2, .6], zhen: [3, .4], za: [4, .3] };
const GRADE_TIER = { tian: '上品', yi: '上品', di: '中上品', zhen: '中品', za: '中下品' };
const ROOT_TPL = [
  { id: 'metal', n: '天金', v: { metal: 95, wood: 14, water: 18, fire: 12, earth: 24 } },
  { id: 'wood', n: '天木', v: { metal: 15, wood: 96, water: 26, fire: 18, earth: 14 } },
  { id: 'water', n: '天水', v: { metal: 24, wood: 18, water: 95, fire: 12, earth: 16 } },
  { id: 'fire', n: '天火', v: { metal: 16, wood: 22, water: 10, fire: 96, earth: 20 } },
  { id: 'earth', n: '厚土', v: { metal: 28, wood: 15, water: 16, fire: 22, earth: 94 } },
  { id: 'dual', n: '雙靈根', v: { metal: 18, wood: 72, water: 78, fire: 20, earth: 24 } },
  { id: 'tri', n: '三靈根', v: { metal: 64, wood: 30, water: 68, fire: 26, earth: 70 } },
  { id: 'za', n: '雜靈根', v: { metal: 46, wood: 52, water: 40, fire: 48, earth: 44 } }
];
// 志向 (from the creator's 功法 manuals): a recommended 仙門 tab, no stats
const ASPIRE = [
  { id: 'qinglian', n: '青蓮劍訣', fac: 'sw' }, { id: 'taiqing', n: '太清玄陰功', fac: 'wf' }, { id: 'fentian', n: '九轉焚天訣', fac: 'wf' },
  { id: 'huichun', n: '雲夢回春典', fac: 'ap' }, { id: 'hunyuan', n: '太虛混元經', fac: 'nd' }, { id: 'zixiao', n: '紫霄御雷訣', fac: 'wf' }
];
const ASP = {}; for (const a of ASPIRE) ASP[a.id] = a;
const BLADES = [
  { id: 'ling', n: '雲夢靈劍', d: '雲夢宗制式靈劍' }, { id: 'lotusSword', n: '青蓮劍', d: '劍身青碧如蓮' }, { id: 'iceSword', n: '寒淵劍', d: '冰藍寒光' },
  { id: 'fireSword', n: '赤凰劍', d: '朱紅如焰' }, { id: 'darkSword', n: '玄陰劍', d: '紫黑幽光' }, { id: 'jadeSword', n: '太虛玉劍', d: '白玉無瑕' }
];
const BLADE = {}; for (const b of BLADES) BLADE[b.id] = b;
const STAT_IDS = ['vitality', 'strength', 'spirit', 'agility', 'perception', 'comprehension'];
const STAT_N = { vitality: '體魄', strength: '力量', spirit: '靈力', agility: '身法', perception: '神識', comprehension: '悟性' };

// =====================================================================================================
// 3. RPG validation (names, fates, roots)
// =====================================================================================================
const CJK = /[㐀-䶿一-鿿豈-﫿]/;
function cjk(s, max) { if (typeof s !== 'string') return ''; let o = ''; for (const ch of s.slice(0, 64)) { if (CJK.test(ch)) { o += ch; if (o.length >= max) break; } } return o; }
function fixFates(a) {
  const out = []; let red = 0; if (!Array.isArray(a)) return out;
  for (const id of a.slice(0, 12)) {
    if (typeof id !== 'string' || !FATE[id] || out.indexOf(id) >= 0) continue;
    if (FATE[id].r === 'red') { if (red) continue; red++; }
    out.push(id); if (out.length >= 3) break;
  }
  return out;
}
function fixRoots(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const o = {}; for (const k of ELS) { const v = r[k]; o[k] = (typeof v === 'number' && isFinite(v)) ? Math.round(clamp(v, 0, 100)) : 0; }
  return o;
}
function fixAlloc(a) {
  const o = {}; let left = 5; if (!a || typeof a !== 'object') return o;
  for (const k of STAT_IDS) { const v = a[k]; if (typeof v === 'number' && isFinite(v) && v > 0) { const n = Math.min(left, Math.floor(v)); if (n > 0) { o[k] = n; left -= n; } } }
  return o;
}
function fixRpg(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const o = {};
  const sur = cjk(r.sur, 2), given = cjk(r.given, 2), dao = cjk(r.dao, 4);
  if (sur) o.sur = sur; if (given) o.given = given; if (dao.length >= 2) o.dao = dao;
  if (r.addr === 'f' || r.addr === 'm') o.addr = r.addr;
  if (typeof r.origin === 'string' && ORIGIN[r.origin]) o.origin = r.origin;
  const roots = fixRoots(r.roots);
  if (roots) { o.roots = roots; o.rootMode = r.rootMode === 'chosen' ? 'chosen' : 'fate'; o.mut = o.rootMode === 'fate' && (r.mut === 'ice' || r.mut === 'thunder') ? r.mut : null; }
  o.fates = fixFates(r.fates);
  o.rolls = (typeof r.rolls === 'number' && isFinite(r.rolls)) ? clamp(Math.floor(r.rolls), 0, 9) : 0;
  if (typeof r.aspire === 'string' && ASP[r.aspire]) o.aspire = r.aspire;
  if (typeof r.blade === 'string' && BLADE[r.blade]) o.blade = r.blade;
  o.alloc0 = fixAlloc(r.alloc0);
  return o;
}
function fixHero(o) {
  const L = { v: 1, made: 'legacy', t: Date.now(), dna: null, rpg: null, granted: 0 };
  try {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return L;
    let sz = 0; try { sz = JSON.stringify(o).length; } catch (e) { return L; }
    if (sz > 32768 || o.v !== 1) return L;
    const h = { v: 1, made: o.made === 'creator' ? 'creator' : 'legacy', t: (typeof o.t === 'number' && isFinite(o.t)) ? o.t : Date.now(), dna: fixDna(o.dna), rpg: fixRpg(o.rpg), granted: o.granted === 1 || o.granted === true ? 1 : 0 };
    if (h.made === 'legacy') h.rpg = null;      // 易容 on a legacy save: look only, no stat effect (§6)
    return h;
  } catch (e) { logE('fix', e); return L; }
}

// =====================================================================================================
// 4. rolls (命格, 靈根) — random source swappable for tests (H.seed)
// =====================================================================================================
let rnd = Math.random;
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
function rerollsMax(rpg) { return 3 + (rpg && rpg.origin === 'citang' ? 1 : 0); }
// fill the unlocked slots of `fates` (array of 3, ids or null); locked = [bool×3]. At most one 紅, no duplicates.
function rollFates(fates, locked) {
  const out = [0, 1, 2].map(i => (locked && locked[i] && fates && FATE[fates[i]]) ? fates[i] : null);
  const used = new Set(out.filter(Boolean)); let red = out.filter(id => id && FATE[id].r === 'red').length;
  for (let i = 0; i < 3; i++) {
    if (out[i]) continue;
    for (let tries = 0; tries < 60; tries++) {
      const x = rnd(); let acc = 0, rr = 'grn';
      for (const k of RAR_ORDER) { acc += RAR[k].w; if (x < acc) { rr = k; break; } }
      if (rr === 'red' && red) continue;                 // a second 紅 re-draws
      const pool = FATES.filter(f => f.r === rr && !used.has(f.id)); if (!pool.length) continue;
      const f = pool[Math.floor(rnd() * pool.length)];
      out[i] = f.id; used.add(f.id); if (rr === 'red') red++; break;
    }
    if (!out[i]) { const f = FATES.find(q => q.r !== 'red' && !used.has(q.id)); out[i] = f.id; used.add(f.id); }
  }
  return out;
}
// 天定 hidden roll: 天 10 %, 地 30 %, 真 35 %, 雜 19 %, 異・冰魄 3 %, 異・紫雷 3 %
function rollRoot() {
  const v = { metal: 0, wood: 0, water: 0, fire: 0, earth: 0 }, x = rnd(), sh = ELS.slice().sort(() => rnd() - .5);
  let mut = null;
  if (x < .10) { for (const k of ELS) v[k] = k === sh[0] ? ri(85, 99) : ri(8, 36); }
  else if (x < .40) { for (const k of ELS) v[k] = (k === sh[0] || k === sh[1]) ? ri(66, 88) : ri(8, 35); }
  else if (x < .75) { for (const k of ELS) v[k] = (k === sh[0] || k === sh[1] || k === sh[2]) ? ri(62, 80) : ri(10, 40); }
  else if (x < .94) { for (const k of ELS) v[k] = ri(22, 58); }
  else if (x < .97) { v.water = ri(88, 99); v.metal = ri(58, 76); v.fire = ri(4, 16); v.wood = ri(10, 28); v.earth = ri(10, 25); mut = 'ice'; }
  else { v.metal = ri(88, 99); v.fire = ri(82, 95); v.earth = ri(4, 16); v.water = ri(12, 28); v.wood = ri(10, 25); mut = 'thunder'; }
  return { roots: v, mut };
}
// port of the creator's evalRootGrade: chaos → 雜, mutant branches gated on `mut`
function grade(rt, mut, pref) {     // pref: the element that wins a tie (the stele's reading for 天定, review B-F3)
  if (!rt) return null;
  const arr = ELS.map(k => ({ k, v: rt[k] | 0 })).sort((a, b) => b.v - a.v || (a.k === pref ? -1 : b.k === pref ? 1 : 0) || ELS.indexOf(a.k) - ELS.indexOf(b.k));
  const hi80 = arr.filter(x => x.v >= 80).length, hi60 = arr.filter(x => x.v >= 60).length;
  if (mut === 'ice') return { kind: 'yi', mut, name: '異・冰魄靈根', short: '冰魄', top: arr, main: 'water' };
  if (mut === 'thunder') return { kind: 'yi', mut, name: '異・紫雷靈根', short: '紫雷', top: arr, main: 'fire' };
  if (hi80 === 1 && arr[1].v < 45) return { kind: 'tian', name: (arr[0].k === 'earth' ? '厚土' : '天' + EL_N[arr[0].k]) + '靈根', top: arr, main: arr[0].k };   // 厚土 like the creator chip / v21
  if (hi60 === 2) return { kind: 'di', name: EL_N[arr[0].k] + EL_N[arr[1].k] + '地靈根', top: arr, main: arr[0].k };
  if (hi60 === 3) return { kind: 'zhen', name: EL_N[arr[0].k] + EL_N[arr[1].k] + EL_N[arr[2].k] + '真靈根', top: arr, main: arr[0].k };
  return { kind: 'za', name: '雜靈根', top: arr, main: arr[0].k };
}

// =====================================================================================================
// 5. state, save
// =====================================================================================================
let HERO = null;     // null = no `hero` key (legacy: identical look and stats)
// a hero saved by a FUTURE version (v > 1) loads as legacy but is never written back (a downgrade must not destroy it,
// review B-F12): only an explicit new game (onStart with a created hero, or a plain new game) replaces it
let FUTURE = false;
function load() {
  try {
    const o = XX.save.get('hero', null); HERO = o == null ? null : fixHero(o);
    FUTURE = !!(o && typeof o === 'object' && typeof o.v === 'number' && o.v > 1);
  } catch (e) { logE('load', e); HERO = null; }
}
load();
function store(force) { try { if (FUTURE && !force) return; if (HERO) { FUTURE = false; XX.save.set('hero', HERO); XX.save.flush(); } } catch (e) { logE('save', e); } }
const rpgOn = () => !!(HERO && HERO.made === 'creator' && HERO.rpg);
const routeRoot = () => { try { const r = XX.route && XX.route.life && XX.route.life.state; return r && r.trials && r.trials.root ? r.root : null; } catch (e) { return null; } };
const joined = () => { try { return !!(XX.townLife && XX.townLife.joined && XX.townLife.joined()); } catch (e) { return false; } };
// 天定: permute the hidden roll so its strongest element is `el` (the stele's reading); the shape stays the roll's
function permute(rt, el) {
  if (!rt || !el || ELS.indexOf(el) < 0) return rt;
  const top = ELS.slice().sort((a, b) => (rt[b] | 0) - (rt[a] | 0) || (a === el ? -1 : b === el ? 1 : 0) || ELS.indexOf(a) - ELS.indexOf(b))[0];
  if (top === el || (rt[top] | 0) === (rt[el] | 0)) return rt;      // a tie already reads as `el` (grade's pref)
  const o = Object.assign({}, rt); o[el] = rt[top]; o[top] = rt[el]; return o;
}
// effective roots now: 自擇 = chosen; 天定 = the roll permuted to the stele's element (跳過序章: the roll itself)
// 天定 keeps the stele's element and only rolls the grade (default decision §12 Q2): a mutant roll (冰魄 / 紫雷) counts only
// when the stele read its element (冰魄 → water, 紫雷 → fire); otherwise the permuted roll is graded normally (review B-F1)
const MUT_EL = { ice: 'water', thunder: 'fire' };
function steleEl(el) { return el || routeRoot(); }
function mutFor(rpg, el) {
  if (!rpg || !rpg.mut) return null;
  if (rpg.rootMode === 'chosen') return null;
  const e = steleEl(el); return !e || MUT_EL[rpg.mut] === e ? rpg.mut : null;
}
function effRoots(rpg, el) {
  if (!rpg || !rpg.roots) return null;
  if (rpg.rootMode === 'chosen' || mutFor(rpg, el)) return rpg.roots;
  const e = steleEl(el); return e ? permute(rpg.roots, e) : rpg.roots;
}
const gradeOf = (rpg, el) => grade(effRoots(rpg, el), mutFor(rpg, el), rpg.rootMode === 'chosen' ? null : steleEl(el));
// §5.4: root mods turn on only after the stele reading or once joined (跳過序章) — 自擇 included (review B-F10; D8 narrowed)
function rootRevealed() { return rpgOn() && !!HERO.rpg.roots && (!!routeRoot() || joined()); }

// =====================================================================================================
// 6. mods (XX.combat.modSources)
// =====================================================================================================
function rootMods(rpg, el) {
  const out = {}; if (!rpg || !rpg.roots) return out;
  const g = gradeOf(rpg, el); if (!g) return out;
  const add = (m, k) => { for (const key in m) out[key] = (out[key] || 0) + m[key] * k; };
  if (g.kind === 'yi') { if (g.mut === 'ice') { add(EL_UNIT.water, 1.2); out.statusChance = (out.statusChance || 0) + 3; } else { add(EL_UNIT.metal, 1.2); out.atkSpd = (out.atkSpd || 0) + 2; } return out; }
  const [n, u] = GRADE_UNITS[g.kind]; for (let i = 0; i < n; i++) add(EL_UNIT[g.top[i].k], u);
  return out;
}
function fateMods(rpg) {
  const out = {}; if (!rpg || !rpg.fates) return out;
  for (const id of rpg.fates) { const f = FATE[id]; if (!f) continue; for (const k in f.m) out[k] = (out[k] || 0) + f.m[k]; }
  if (out.exp > EXP_CAP) out.exp = EXP_CAP;
  return out;
}
// STEP 4 element affinity (§8 STEP 4, §5.4): +3 % damage for skills of the root element through 60's existing
// mod('dmg_' + skill element) (60:458; no combat hook). "Skills of the root element" = 87's SK_EL grouping (冰→水, 雷→火,
// 毒→木, 禪→土), the same grouping the stele reads. Only after the stele (route.trials.root) or joined (跳過序章); the root
// element is the stele's reading (RS.root), else the roll's main element (冰魄 → water, 紫雷 → fire).
const AFF = 3, AFF_EL = { metal: ['metal'], wood: ['wood', 'poison_yin'], water: ['water', 'ice'], fire: ['fire', 'lightning'], earth: ['earth', 'holy_zen'] };
function rootEl(rpg, el) {
  if (el && AFF_EL[el]) return el;
  const r = routeRoot(); if (r && AFF_EL[r]) return r;
  if (!rpg || !rpg.roots) return null;
  const g = gradeOf(rpg); return g && AFF_EL[g.main] ? g.main : null;
}
function affMods(rpg, el) {
  const out = {}; if (!rpg || !rpg.roots) return out;
  const e = rootEl(rpg, el); if (e) for (const k of AFF_EL[e]) out['dmg_' + k] = AFF;
  return out;
}
const affOn = () => !!routeRoot() || joined();
function mods(rpg, opt) {      // rpg given → pure preview; none → the committed hero (with activation rules)
  opt = opt || {};
  const live = !rpg; if (live) { if (!rpgOn()) return {}; rpg = HERO.rpg; }
  const out = fateMods(rpg);
  if ((live ? rootRevealed() : opt.roots) && rpg.roots) { const r = rootMods(rpg); for (const k in r) out[k] = (out[k] || 0) + r[k]; }
  if ((live ? affOn() : opt.roots) && rpg.roots) { const r = affMods(rpg); for (const k in r) out[k] = (out[k] || 0) + r[k]; }
  for (const k in out) out[k] = Math.round(out[k] * 100) / 100;
  return out;
}
const NOMODS = {};
let MODC = null, MODKEY = '';
XX.combat = XX.combat || {}; XX.combat.modSources = XX.combat.modSources || [];
XX.combat.modSources.push(function heroMods() {
  if (!rpgOn()) return NOMODS;
  const key = HERO.t + '|' + (routeRoot() || '') + '|' + (joined() ? 1 : 0);
  if (key !== MODKEY || !MODC) { MODKEY = key; MODC = mods(); }
  return MODC;
});
const recalc = () => { try { if (XX.combat.recalc) XX.combat.recalc(); } catch (e) { logE('recalc', e); } };

// =====================================================================================================
// 7. 稱謂 / name text filter
// =====================================================================================================
const ADDR_F = [['師弟', '師妹'], ['小兄弟', '小姑娘'], ['小哥哥', '小妹妹']];
const female = () => rpgOn() && HERO.rpg.addr === 'f';
function fmt(s) {
  if (typeof s !== 'string' || !female()) return s;
  for (const [a, b] of ADDR_F) if (s.indexOf(a) >= 0) s = s.split(a).join(b);
  return s;
}
function term(m, f) { return female() ? f : m; }
function fmtDialog(d) {
  if (!d || typeof d !== 'object' || !female()) return d;
  const o = Object.assign({}, d);
  if (typeof o.text === 'string') o.text = fmt(o.text);
  const ch = c => { if (!c || typeof c !== 'object') return c; const x = Object.assign({}, c); if (typeof x.label === 'string') x.label = fmt(x.label); if (typeof x.note === 'string') x.note = fmt(x.note);
    if (typeof c.act === 'function') x.act = function () { return fmtDialog(c.act.apply(this, arguments)); }; return x; };
  if (Array.isArray(o.choices)) o.choices = o.choices.map(ch);
  if (Array.isArray(o.cols)) o.cols = o.cols.map(col => col && Array.isArray(col.items) ? Object.assign({}, col, { items: col.items.map(ch) }) : col);
  return o;
}
XX.onReady(function heroWrapUi() {
  const U = XX.ui; if (!U) return;
  if (typeof U.talk === 'function' && !U.talk._hero) { const _t = U.talk; U.talk = function (d) { return _t.call(this, fmtDialog(d)); }; U.talk._hero = 1; }
  if (typeof U.toast === 'function' && !U.toast._hero) { const _t = U.toast; U.toast = function (m) { return _t.call(this, typeof m === 'string' ? fmt(m) : m); }; U.toast._hero = 1; }
  // one-time 易容 hint for saves made before the creator (shown through 80's hint queue: respects 指引 on/off)
  try {
    const HL = XX.hud && XX.hud.hints; if (Array.isArray(HL) && !HL.some(h => h.id === 'heroHint')) {
      let t0 = 0;
      HL.unshift({ id: 'heroHint', t: '易容', when: () => { if (!HINT.want || XX.state !== 'play') return false; if (!t0) t0 = performance.now(); return true; }, d: () => '暫歇選單新增「易容」，可重塑容貌。', ok: () => !!t0 && performance.now() - t0 > 7000 });
    }
  } catch (e) { logE('hint', e); }
}, 'heroUi');
const HINT = { want: false };

// =====================================================================================================
// 8. start / commit
// =====================================================================================================
function nameOf(rpg) { return rpg && rpg.given ? (rpg.sur || '沈') + rpg.given : ''; }
function setName() { const n = rpgOn() ? nameOf(HERO.rpg) : ''; if (n) XX.player.name = n; else delete XX.player.name; }
function grantValue(rpg) {
  const o = rpg && rpg.origin && ORIGIN[rpg.origin]; let v = o ? o.val : 0, coins = 0;
  for (const id of (rpg && rpg.fates) || []) if (FATE[id] && FATE[id].coins) coins += FATE[id].coins;
  coins = Math.max(0, Math.min(coins, GRANT_CAP - v));
  return { origin: o, coins, total: v + coins };
}
function grant() {
  const TL = XX.townLife, rpg = HERO.rpg, out = [];
  const g = grantValue(rpg);
  if (TL && g.origin) {
    if (g.origin.item) { if (TL.give) TL.give(g.origin.item, g.origin.cnt); out.push(g.origin.g); }
    else if (g.origin.coins && TL.addCoins) { TL.addCoins(g.origin.coins, 'hero'); out.push(g.origin.g); }
  }
  if (TL && g.coins > 0 && TL.addCoins) { TL.addCoins(g.coins, 'hero'); out.push('銅錢 +' + g.coins + ' 文'); }
  const C = XX.combat, a = rpg.alloc0 || {};
  for (const k of STAT_IDS) if (a[k] > 0 && C.allocateStat) { try { C.allocateStat(k, Math.min(a[k], XX.player.statPts | 0)); } catch (e) { logE('alloc', e); } }
  return out;
}
function onStart(isNew, opt) {
  opt = opt || {};
  try {
    HINT.want = false;
    if (isNew) {
      if (opt.hero) {
        const src = Object.assign({}, opt.hero, { v: 1, made: 'creator', t: Date.now(), granted: 0 });
        HERO = fixHero(src); HERO.made = 'creator'; if (!HERO.rpg) HERO.rpg = fixRpg({});
        if (!opt.skip && HERO.rpg.given) HERO.rpg.sur = '沈';      // 自凡塵起: 沈家小院
        MODC = null;
        setName(); recalc(); apply(HERO.dna);
        let got = [];
        try { got = grant(); } catch (e) { logE('grant', e); }
        HERO.granted = 1; store(true);
        recalc(); try { const PL = XX.player; if (PL.hpMax > 0) { PL.hp = PL.hpMax; PL.mp = PL.mpMax; } } catch (e) { /* combat */ }
        try { XX.combat.save && XX.combat.save(); } catch (e) { logE('csave', e); }
        try { XX.save.flush(); } catch (e) { /* storage */ }
        if (opt.skip && HERO.rpg.roots) setTimeout(XX.safe(() => { if (XX.state !== 'play') return; const b = steleBanner(); if (b && XX.ui && XX.ui.banner) XX.ui.banner(b[0], b[1].replace(/　技能點 \+1$/, ''), 'gold'); }, 'hero.reveal'), 4200);   // no stele visit here, so no skill point: tier only
        XX.emit('heroCommit', HERO, got);
      } else {
        const had = !!HERO || XX.save.get('hero', null) != null;
        if (had) { HERO = fixHero(null); store(true); apply(null); }
        MODC = null; setName(); recalc();
      }
    } else {
      setName(); MODC = null; recalc(); apply(HERO && HERO.dna);
      if (!HERO || HERO.made !== 'creator') HINT.want = true;
    }
  } catch (e) { logE('onStart', e); }
}
function commit(h) {     // 易容 confirm / tools: store a hero object (validated); never grants
  HERO = fixHero(Object.assign({}, h, { v: 1, t: Date.now() })); MODC = null; store(); setName(); recalc(); apply(HERO.dna); XX.emit('heroCommit', HERO, []); return HERO;
}
function reset() { HERO = null; MODC = null; FUTURE = false; try { const d = XX.save.data; if (d && d.hero !== undefined) { delete d.hero; XX.save.flush(); } } catch (e) { logE('reset', e); } setName(); recalc(); apply(null); }
// appearance: the jobs live in 53-hero-look.js (H.look); without it nothing is applied for any DNA
const STATS = { applyMs: 0, jobs: 0, groups: [] };
function apply(dna, o) {
  if (H.look && H.look.apply) { try { return H.look.apply(dna, o); } catch (e) { logE('apply', e); } }
  const g = dnaDiff(dna ? fixDna(dna) : null); STATS.groups = g; XX.emit('heroApplied', g); return g;
}

// =====================================================================================================
// 9. stele (87 hooks land in STEP 3) and labels
// =====================================================================================================
// 87's 測靈碑 (chanTick): el = XX.hero.stele(computeRoot()). 天定 / legacy: the stele's own reading stays; 自擇: the chosen
// root's top element (冰魄 → water, 紫雷 → fire like 87's SK_EL lightning → fire). Never throws (87's tick).
function stele(el) {
  try {
    if (!rpgOn() || !HERO.rpg.roots) return el;
    const r = HERO.rpg; if (r.rootMode !== 'chosen') return el;     // 自擇 never carries a mutant (fixRpg), so no mut branch here
    const g = grade(r.roots, null); return g && ELS.indexOf(g.main) >= 0 ? g.main : el;
  } catch (e) { logE('stele', e); return el; }
}
function rootLabel(rpg, el) {
  if (!rpg || !rpg.roots) return null;
  const g = gradeOf(rpg, el); return g ? { name: g.name, tier: GRADE_TIER[g.kind], kind: g.kind, main: g.main } : null;
}
function steleBanner(el) {
  try {
    if (!rpgOn() || !HERO.rpg.roots) return null;
    const L = rootLabel(HERO.rpg, el); return L ? ['靈根・' + L.name, L.tier + '　技能點 +1'] : null;
  } catch (e) { logE('steleBanner', e); return null; }
}
// the stele reveals the root: its mods (§5.4) become active now, not at the next unrelated recalc
XX.on('trial', kind => { if (kind === 'root' && rpgOn()) { MODC = null; recalc(); } });
function sheetTag() {
  if (!rpgOn()) return '';
  const r = HERO.rpg, nm = nameOf(r); let s = nm; if (r.dao) s += (s ? '　' : '') + '道號 ' + r.dao;
  if (r.roots) { const L = rootRevealed() ? rootLabel(r) : null; s += (s ? '　' : '') + (L ? L.name : '靈根 天定・未測'); }
  return s;
}
// pure Lv1 preview for the creator (never reads PL / saves; §5.6)
function preview(rpg) {
  let base = 10;
  try { const DB = XX.DB, R0 = DB && DB.realm2 && DB.realm2[0]; if (R0 && R0.entry) base = 10 + (R0.entry.all | 0); else if (DB && DB.levels && DB.levels[1]) base = 10 + (DB.levels[1].bonus ? DB.levels[1].bonus.all | 0 : 0); } catch (e) { /* data */ }   // [realms] §8.5: 凡人境 1 has no entry bonus
  const a = (rpg && rpg.alloc0) || {}, stats = {};
  for (const k of STAT_IDS) stats[k] = base + (a[k] | 0);
  let pts = 5; try { const R0 = XX.DB && XX.DB.realm2 && XX.DB.realm2[0], L1 = XX.DB && XX.DB.level && XX.DB.level(1); if (R0 && R0.entry) pts = R0.entry.stat | 0; else if (L1 && L1.statPts != null) pts = L1.statPts | 0; } catch (e) { /* data */ }
  const fm = fateMods(rpg), rm = rpg && rpg.roots && (rpg.rootMode === 'chosen') ? rootMods(rpg) : null;
  const lines = []; for (const k in fm) if (fm[k]) lines.push(modText(k, fm[k]));
  const rl = []; if (rm) for (const k in rm) if (rm[k]) rl.push(modText(k, Math.round(rm[k] * 100) / 100));
  if (rm) { const g = grade(rpg.roots, rpg.mut); if (g && AFF_EL[g.main]) rl.push(EL_N[g.main] + '系功法傷害 +' + AFF + '%'); }   // STEP 4 affinity (pure: the chosen root's element)
  return { base, stats, pts, left: pts - Object.values(a).reduce((s, n) => s + (n | 0), 0), fateLines: lines, rootLines: rl, grant: grantValue(rpg) };
}

let RGO = null;
const RG_PTS = { tian: 30, yi: 26, di: 20, zhen: 14, za: 6 }, RG_MUL = { tian: 1.5, yi: 1.4, di: 1.25, zhen: 1.1, za: .9 }, RG_N = { tian: '天靈根', yi: '異靈根', di: '地靈根', zhen: '真靈根', za: '雜靈根' };
Object.assign(H, {
  GAME_DNA, tables: { DNA_KEYS, GROUPS, ORIGINS, ORIGIN, FATES, FATE, RAR, RAR_ORDER, ROOT_TPL, ASPIRE, BLADES, SURNAMES, GIVEN, TITLES, GIVEN_F, TITLES_F, EL_N, ELS, STAT_IDS, STAT_N, MOD_N, GRANT_CAP, EXP_CAP, GRADE_TIER },
  get: () => HERO, get data() { return HERO; }, commit, reset, onStart,
  ready: Promise.resolve(true), apply, stats: () => STATS,
  stele, steleBanner, rootLabel, sheetTag, term, fmt, fmtDialog, mods, fateMods, rootMods, affMods, rootEl, preview, grantValue,
  fix: fixHero, fixDna, fixRpg, fixFates, dnaDiff, cjk, nameOf,
  rollFates, rollRoot, grade, rerollsMax, modText,
  seed(n) { rnd = n == null ? Math.random : XX.rng(n); },
  aspire() { try { const a = rpgOn() && HERO.rpg.aspire ? ASP[HERO.rpg.aspire] : null; return a ? { id: a.id, n: a.n, fac: a.fac } : null; } catch (e) { return null; } },   // 志向 seal on the 技能書 tab (§5.7)
  hint: HINT, future: () => FUTURE,
  // [realms] §6.1 T4 引氣入體: the hero's effective 靈根 grade (天 tian / 異 yi / 地 di / 真 zhen / 雜 za) and its chance points;
  // null / 12 for a legacy or uncreated hero. `rootGrade(g)` sets a test override ('' clears it).
  rootGrade(g) {
    if (g !== undefined) { RGO = g ? String(g) : null; return H.rootGrade(); }
    let kind = RGO; if (!kind) { try { const gr = rpgOn() && HERO.rpg.roots ? gradeOf(HERO.rpg) : null; kind = gr ? gr.kind : null; } catch (e) { kind = null; } }
    return { kind, pts: RG_PTS[kind] != null ? RG_PTS[kind] : 12, mult: RG_MUL[kind] || 1, name: kind ? (RG_N[kind] || '') : '未知' };
  },
  // the 人物 sheet's 「命格・靈根」 line (review B-F11): the committed hero's active mods (fates + revealed root + affinity)
  modsText() { try { if (!rpgOn()) return ''; const m = mods(); return Object.keys(m).filter(k => m[k]).map(k => modText(k, m[k])).join('・'); } catch (e) { return ''; } }
});
