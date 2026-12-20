// 89-ch2-world.js — 第二章《青州問道・萬宗爭鋒》世界系統（水墨青州大地圖、護山陣/傳送陣/飛舟、14宗三等外交、CMF換皮、靈脈濃度、資源與靈獸）
// 對應資料：data/json/world_qingzhou.json & docs/STORY_CH2.md
const XX = window.XX; if (!XX) return;
const TL = XX.townLife, C = XX.combat, P = S.player, FX = XX.fx || {};
if (!TL) { XX.logErr('ch2World', new Error('townLife missing — ch2World disabled')); return; }
const RLM = () => (XX.realm && XX.realm.ready ? XX.realm : null);
const clamp = XX.clamp || ((v, a, b) => v < a ? a : v > b ? b : v);
const hyp = Math.hypot;
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const banner = (a, b, k) => { try { XX.ui.banner(a, b, k); } catch (e) { /* hud */ } };
const gY = (x, z) => { let y = 0; try { y = XX.groundY(x, z); } catch (e) { y = 0; } return isFinite(y) ? y : 0; };
const has = id => TL.has ? TL.has(id) : 0;
const give = (id, n) => TL.give ? TL.give(id, n) : 0;
const take = (id, n) => TL.take ? TL.take(id, n) : false;

if (Array.isArray(XX.EVENTS)) {
  for (const ev of ['ch2Node', 'ch2Annex', 'ch2Rep', 'ch2Beast', 'ch2Rank', 'ch2Done', 'ch2BarrierHit']) {
    if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);
  }
}

// =====================================================================================================
// 1. 核心世界資料（對齊 data/json/world_qingzhou.json v1.1.0）
// =====================================================================================================
const PROVINCES = [
  ['zhongzhou', '中州', '上三州', 8.0], ['yunzhou', '雲州', '上三州', 6.5], ['xuanzhou', '玄州', '上三州', 6.0],
  ['lizhou', '離州', '中三州', 4.5], ['kunzhou', '坤州', '中三州', 4.2], ['cangzhou', '滄州', '中三州', 4.0],
  ['qingzhou', '青州', '中下游', 5.5], ['youzhou', '幽州', '邊荒', 2.5], ['huangzhou', '荒州', '邊荒', 2.0]
];

const SECTS = {
  sect_yunmeng:  { id: 'sect_yunmeng',  name: '雲夢宗', tier: 3, align: 'righteous', parent: 'sect_qinglan',  home: 'qz_yunmeng',       rep0: 100, self: 1, plaque: '雲夢仙宗', flag: '雲夢', vfx: '#8ee6d8', finish: 'aged_timber_matte',     tile: '#4c666b', verm: '#91291f' },
  sect_cuiwei:   { id: 'sect_cuiwei',   name: '翠微門', tier: 3, align: 'righteous', parent: 'sect_qinglan',  home: 'qz_forest',        rep0: 45,  plaque: '翠微仙門', flag: '翠微', vfx: '#7ee08a', finish: 'moss_bamboo_satin',     tile: '#38704c', verm: '#754724' },
  sect_heisha:   { id: 'sect_heisha',   name: '黑煞門', tier: 3, align: 'demonic',   parent: 'sect_yinsha',   home: 'qz_mine',          rep0: -60, plaque: '黑煞魔門', flag: '黑煞', vfx: '#c94a3c', finish: 'charred_obsidian_rough', tile: '#26212b', verm: '#611417' },
  sect_chisha:   { id: 'sect_chisha',   name: '赤砂幫', tier: 3, align: 'neutral',   parent: null,            home: 'qz_market',        rep0: -10, plaque: '赤砂散盟', flag: '赤砂', vfx: '#f2a65a', finish: 'sandstone_weathered',   tile: '#8a5233', verm: '#a3471f' },
  sect_qinglan:  { id: 'sect_qinglan',  name: '青嵐劍閣', tier: 2, align: 'righteous', parent: 'sect_qingyun', home: 'qz_qinglan',       rep0: 40,  plaque: '青嵐劍閣', flag: '青嵐', vfx: '#7ec8ff', finish: 'glazed_celadon_gloss',  tile: '#335c7a', verm: '#7a2e29' },
  sect_xuanshui: { id: 'sect_xuanshui', name: '玄水宗', tier: 2, align: 'righteous', parent: 'sect_xuanqing', home: 'qz_lake',          rep0: 10,  plaque: '玄水靈宗', flag: '玄水', vfx: '#66d9ff', finish: 'lacquered_frost_jade',  tile: '#294775', verm: '#425c80' },
  sect_bizhu:    { id: 'sect_bizhu',    name: '碧竹丹宗', tier: 2, align: 'neutral',   parent: 'sect_baicao',   home: 'qz_danxia',        rep0: 15,  plaque: '碧竹丹宗', flag: '碧竹', vfx: '#ff8a4c', finish: 'copper_vermilion_satin', tile: '#7a3d2e', verm: '#ad381f' },
  sect_yuling:   { id: 'sect_yuling',   name: '御靈門', tier: 2, align: 'neutral',   parent: 'sect_wanshou',  home: 'qz_beast_valley',  rep0: 5,   plaque: '御靈獸門', flag: '御靈', vfx: '#e0b868', finish: 'raw_cedar_matte',       tile: '#5c4c33', verm: '#854224' },
  sect_yinsha:   { id: 'sect_yinsha',   name: '陰煞谷', tier: 2, align: 'demonic',   parent: 'sect_xuemo',    home: 'qz_bone_cave',     rep0: -75, plaque: '陰煞魔谷', flag: '陰煞', vfx: '#a864e6', finish: 'bone_slate_matte',      tile: '#291f38', verm: '#4c1a42' },
  sect_qingyun:  { id: 'sect_qingyun',  name: '青雲御劍宗', tier: 1, align: 'righteous', parent: null,          home: 'qz_ziyun',         rep0: 35,  fac: 'sect_sword',          plaque: '青雲劍宗', flag: '青雲', vfx: '#b8e8ff', finish: 'white_jade_gilded',     tile: '#3d6175', verm: '#ada8a3' },
  sect_xuanqing: { id: 'sect_xuanqing', name: '玄清符陣閣', tier: 1, align: 'righteous', parent: null,          home: 'qz_talisman_peak', rep0: 15,  fac: 'sect_talisman_array', plaque: '玄清符閣', flag: '玄清', vfx: '#b894ff', finish: 'amethyst_lacquer_gloss', tile: '#473870', verm: '#753d6b' },
  sect_baicao:   { id: 'sect_baicao',   name: '百草丹毒谷', tier: 1, align: 'neutral',   parent: null,          home: 'qz_talisman_peak', rep0: 10,  fac: 'sect_alchemy_poison', plaque: '百草丹谷', flag: '百草', vfx: '#66e09c', finish: 'jade_herbal_satin',     tile: '#336b57', verm: '#6b4c38' },
  sect_wanshou:  { id: 'sect_wanshou',  name: '萬獸妖修谷', tier: 1, align: 'neutral',   parent: null,          home: 'qz_beast_valley',  rep0: 0,   fac: 'sect_yaoxiu',         plaque: '萬獸妖谷', flag: '萬獸', vfx: '#f2b84b', finish: 'bronze_basalt_rough',   tile: '#573d2e', verm: '#94331a' },
  sect_xuemo:    { id: 'sect_xuemo',    name: '幽冥血魔殿', tier: 1, align: 'demonic',   parent: null,          home: 'qz_blood_altar',   rep0: -100, fac: 'sect_demon',         plaque: '血魔分壇', flag: '血魔', vfx: '#ff4242', finish: 'blood_iron_metallic',   tile: '#380f14', verm: '#8f0f14' }
};

const NODES = {
  qz_yunmeng:       { id: 'qz_yunmeng',       name: '雲夢仙山',         x: 860, y: 740, biome: 'sect',     tier: 'downstream', aura: 0.8, owner: 'sect_yunmeng',  tp: 1, tpl: null,           res: [],                              drops: [],                                      nb: ['qz_market', 'qz_forest', 'qz_mine'] },
  qz_market:        { id: 'qz_market',        name: '青溪散修坊市',     x: 760, y: 620, biome: 'market',   tier: 'downstream', aura: 1.2, owner: 'sect_chisha',   tp: 1, tpl: 'tpl_mountain', res: [],                              drops: ['it_50', 'q2_beast_talisman'],          nb: ['qz_yunmeng', 'qz_forest', 'qz_mine', 'qz_danxia', 'qz_qinglan'] },
  qz_forest:        { id: 'qz_forest',        name: '萬年古木靈森',     x: 700, y: 790, biome: 'forest',   tier: 'downstream', aura: 2.2, owner: 'sect_cuiwei',   tp: 0, tpl: 'tpl_forest',   res: ['spirit_field', 'spirit_beast'], drops: ['tr_06', 'tr_05', 'tr_21'],             beasts: ['beast_qingluan'],    nb: ['qz_yunmeng', 'qz_market', 'qz_lake', 'qz_beast_valley'] },
  qz_mine:          { id: 'qz_mine',          name: '黑風礦洞',         x: 830, y: 500, biome: 'cavern',   tier: 'downstream', aura: 1.8, owner: 'sect_heisha',   tp: 0, tpl: 'tpl_cavern',   res: ['stone_mine', 'spirit_beast'],  drops: ['it_50', 'it_51', 'tr_20', 'tr_50'],    beasts: ['beast_rock_ape'],    annex: 1, nb: ['qz_yunmeng', 'qz_market', 'qz_qinglan', 'qz_bone_cave'] },
  qz_danxia:        { id: 'qz_danxia',        name: '丹霞赤焰山',       x: 590, y: 540, biome: 'mountain', tier: 'midstream',  aura: 2.6, owner: 'sect_bizhu',    tp: 0, tpl: 'tpl_mountain', res: ['spirit_field', 'spirit_beast'], drops: ['tr_45', 'tr_22', 'tr_33'],             beasts: ['beast_flame_fox'],   nb: ['qz_market', 'qz_grotto_bixia', 'qz_qinglan', 'qz_lake'] },
  qz_lake:          { id: 'qz_lake',          name: '鏡月靈湖',         x: 560, y: 740, biome: 'lake',     tier: 'midstream',  aura: 2.8, owner: 'sect_xuanshui', tp: 0, tpl: 'tpl_lake',     res: ['spirit_beast', 'spirit_field'], drops: ['tr_50', 'tr_35', 'tr_37', 'tr_46'],    beasts: ['beast_jade_turtle'], nb: ['qz_forest', 'qz_danxia', 'qz_grotto_bixia', 'qz_beast_valley'] },
  qz_grotto_bixia:  { id: 'qz_grotto_bixia',  name: '碧霞散人遺府',     x: 470, y: 620, biome: 'grotto',   tier: 'midstream',  aura: 3.0, owner: null,            tp: 0, tpl: 'tpl_grotto',   res: ['spirit_field', 'stone_mine'],  drops: ['tr_07', 'it_41', 'pill_06'],           nb: ['qz_danxia', 'qz_lake', 'qz_qinglan', 'qz_ziyun', 'qz_grotto_sword'] },
  qz_beast_valley:  { id: 'qz_beast_valley',  name: '百獸幽林谷',       x: 430, y: 820, biome: 'forest',   tier: 'midstream',  aura: 2.5, owner: 'sect_yuling',   tp: 0, tpl: 'tpl_forest',   res: ['spirit_beast'],                drops: ['it_40', 'tr_36', 'tr_38'],             beasts: ['beast_thunder_qilin'], nb: ['qz_forest', 'qz_lake', 'qz_ziyun'] },
  qz_bone_cave:     { id: 'qz_bone_cave',     name: '陰煞萬骨洞',       x: 680, y: 340, biome: 'cavern',   tier: 'midstream',  aura: 3.2, owner: 'sect_yinsha',   tp: 0, tpl: 'tpl_cavern',   res: ['stone_mine', 'spirit_field'],  drops: ['it_51', 'tr_08', 'tr_27'],             annex: 1, nb: ['qz_mine', 'qz_qinglan', 'qz_east_sea', 'qz_blood_altar'] },
  qz_qinglan:       { id: 'qz_qinglan',       name: '青嵐劍閣',         x: 620, y: 440, biome: 'sect',     tier: 'midstream',  aura: 3.0, owner: 'sect_qinglan',  tp: 1, tpl: 'tpl_mountain', res: [],                              drops: ['q2_t2_badge'],                         nb: ['qz_market', 'qz_mine', 'qz_danxia', 'qz_grotto_bixia', 'qz_bone_cave', 'qz_ziyun'] },
  qz_east_sea:      { id: 'qz_east_sea',      name: '東海歸墟・蓬萊礁', x: 900, y: 260, biome: 'sea',      tier: 'midstream',  aura: 3.8, owner: 'sect_yinsha',   tp: 0, tpl: 'tpl_sea',      res: ['spirit_field', 'spirit_beast', 'stone_mine'], drops: ['tr_46', 'tr_25', 'it_42', 'it_51'], beasts: ['beast_tide_jiao'], annex: 1, nb: ['qz_bone_cave', 'qz_arena_island'] },
  qz_ziyun:         { id: 'qz_ziyun',         name: '紫雲主脈仙山',     x: 300, y: 510, biome: 'mountain', tier: 'upstream',   aura: 4.5, owner: 'sect_qingyun',  tp: 1, tpl: 'tpl_mountain', res: ['stone_mine', 'spirit_field'],  drops: ['it_52', 'tr_10', 'tr_11', 'tr_47'],    beasts: ['beast_thunder_qilin'], nb: ['qz_qinglan', 'qz_grotto_bixia', 'qz_beast_valley', 'qz_grotto_sword', 'qz_talisman_peak', 'qz_blood_altar'] },
  qz_grotto_sword:  { id: 'qz_grotto_sword',  name: '太古劍修洞府',     x: 260, y: 690, biome: 'grotto',   tier: 'upstream',   aura: 5.0, owner: null,            tp: 0, tpl: 'tpl_grotto',   res: ['spirit_field'],                drops: ['tr_55', 'tr_62', 'tr_24'],             nb: ['qz_grotto_bixia', 'qz_ziyun'] },
  qz_talisman_peak: { id: 'qz_talisman_peak', name: '玄清百草雙靈峰',   x: 230, y: 320, biome: 'sect',     tier: 'upstream',   aura: 4.8, owner: 'sect_xuanqing', tp: 1, tpl: 'tpl_mountain', res: ['spirit_field'],                drops: ['it_15', 'it_20', 'tr_12'],             nb: ['qz_ziyun', 'qz_blood_altar', 'qz_arena_island'] },
  qz_blood_altar:   { id: 'qz_blood_altar',   name: '幽冥血魔殿分壇',   x: 450, y: 190, biome: 'cavern',   tier: 'upstream',   aura: 4.5, owner: 'sect_xuemo',    tp: 0, tpl: 'tpl_cavern',   res: ['stone_mine', 'spirit_field'],  drops: ['it_52', 'it_59', 'tr_27', 'tr_39', 'tr_53'], annex: 1, nb: ['qz_bone_cave', 'qz_ziyun', 'qz_talisman_peak', 'qz_arena_island'] },
  qz_arena_island:  { id: 'qz_arena_island',  name: '青州天道演武島',   x: 680, y: 120, biome: 'sea',      tier: 'upstream',   aura: 5.5, owner: 'sect_qingyun',  tp: 1, tpl: 'tpl_sea',      res: [],                              drops: ['it_63', 'q2_t1_seal'],                 nb: ['qz_east_sea', 'qz_talisman_peak', 'qz_blood_altar'] }
};

const BEASTS = {
  beast_qingluan:      { id: 'beast_qingluan',      name: '青鸞幼雛', el: '木',   guard: 30, desc: '打坐靈氣 +15%',      mods: { mpRegen: 15 } },
  beast_rock_ape:      { id: 'beast_rock_ape',      name: '玄鐵礦猿', el: '土',   guard: 45, desc: '靈石礦產出 +25%',    mods: { pdef: 5 } },
  beast_flame_fox:     { id: 'beast_flame_fox',     name: '赤炎火狐', el: '火',   guard: 40, desc: '法術攻擊 +12%',      mods: { spellAtk: 12 } },
  beast_jade_turtle:   { id: 'beast_jade_turtle',   name: '玄水靈龜', el: '水',   guard: 75, desc: '氣血上限 +10%',      mods: { hp: 10 } },
  beast_tide_jiao:     { id: 'beast_tide_jiao',     name: '歸墟潮蛟', el: '水雷', guard: 80, desc: '飛舟加速/破陣 +15%', mods: { critDmg: 15 } },
  beast_thunder_qilin: { id: 'beast_thunder_qilin', name: '紫霄幼麟', el: '雷金', guard: 95, desc: '全屬性 +5%',         mods: { physAtk: 5, spellAtk: 5, hp: 5 } }
};

const BOATS = [
  null,
  { tier: 1, name: '青木靈舟',     speed: 1.0, avoid: 0,  stones: 0,   items: [] },
  { tier: 2, name: '鎏金穿雲舟',   speed: 1.5, avoid: 25, stones: 300, items: [['q2_boat_core', 1], ['tr_20', 3]] },
  { tier: 3, name: '紫霄破陣戰舟', speed: 2.2, avoid: 50, stones: 800, items: [['tr_23', 2], ['tr_25', 1]] }
];

const TP_COST = { downstream: 15, midstream: 30, upstream: 50 };
const POS_TP = { x: -34, z: 4, y: 150 };
const POS_BOAT = { x: 32, z: -32, y: 150 };
const BIOME_LABEL = { sect: '宗門', market: '坊市', forest: '靈森', cavern: '溶洞', mountain: '仙山', lake: '靈湖', grotto: '洞府', sea: '東海' };
const TIER_LABEL = { downstream: '下游', midstream: '中游', upstream: '上游' };

// =====================================================================================================
// 2. 存檔狀態 `ch2`（完全相容舊存檔）
// =====================================================================================================
function initReps() { const r = {}; for (const k in SECTS) r[k] = SECTS[k].rep0; return r; }
function defState() {
  return {
    v: 1, chapter: 0, step: 0, curNode: 'qz_yunmeng',
    discovered: ['qz_yunmeng'], arrays: ['qz_yunmeng'], annexed: [],
    boatTier: 1, sectTier: 3, sectId: 'sect_yunmeng',
    reps: initReps(), threat: 0,
    beasts: [], activeBeast: null, guards: {},
    harvestCd: {}, counts: {}, side: {}, flags: {},
    lastYieldT: 0, activeCmf: 'sect_yunmeng'
  };
}
let S2 = defState();
function save() { try { XX.save.set('ch2', S2); } catch (e) { XX.logErr('ch2.save', e); } }
function load() {
  const raw = XX.save.get('ch2', null);
  const d = defState();
  if (raw && typeof raw === 'object') {
    Object.assign(d, raw);
    d.reps = Object.assign(initReps(), raw.reps || {});
    if (!Array.isArray(d.discovered)) d.discovered = ['qz_yunmeng'];
    if (!Array.isArray(d.arrays)) d.arrays = ['qz_yunmeng'];
    if (!Array.isArray(d.annexed)) d.annexed = [];
    if (!Array.isArray(d.beasts)) d.beasts = [];
    d.guards = raw.guards && typeof raw.guards === 'object' ? raw.guards : {};
    d.harvestCd = raw.harvestCd && typeof raw.harvestCd === 'object' ? raw.harvestCd : {};
    d.counts = raw.counts && typeof raw.counts === 'object' ? raw.counts : {};
    d.side = raw.side && typeof raw.side === 'object' ? raw.side : {};
    d.flags = raw.flags && typeof raw.flags === 'object' ? raw.flags : {};
  }
  S2 = d;
}
load();

// =====================================================================================================
// 3. 外交、靈脈濃度、CMF 換皮與被動加成
// =====================================================================================================
function getRep(sid) { return sid && S2.reps[sid] != null ? S2.reps[sid] : 0; }
function getRelation(sid) {
  if (!sid || sid === S2.sectId || sid === 'sect_yunmeng') return 'self';
  const r = getRep(sid);
  return r >= 30 ? 'friendly' : r <= -30 ? 'hostile' : 'neutral';
}
function relLabel(rel) { return rel === 'self' ? '己方' : rel === 'friendly' ? '友好' : rel === 'hostile' ? '對立' : '中立'; }
function relColor(rel) { return rel === 'self' ? '#3f8d78' : rel === 'friendly' ? '#4ea87b' : rel === 'hostile' ? '#c94a3c' : '#d4a84f'; }
function addRep(sid, delta) {
  if (!sid || !SECTS[sid]) return 0;
  const old = getRelation(sid);
  S2.reps[sid] = clamp(getRep(sid) + (delta | 0), -100, 100);
  const nw = getRelation(sid);
  save();
  XX.emit('ch2Rep', sid, S2.reps[sid], nw);
  if (old !== nw && nw !== 'self') toast('【外交】' + SECTS[sid].name + '關係轉為「' + relLabel(nw) + '」（' + S2.reps[sid] + '）');
  return S2.reps[sid];
}

function feedbackBonus() { return Math.min(2.0, +(S2.annexed.length * 0.2).toFixed(1)); }
function effectiveAura(nid) {
  const n = NODES[nid || S2.curNode] || NODES.qz_yunmeng;
  let a = n.aura;
  if (n.id === 'qz_yunmeng') a += feedbackBonus();
  if (n.id === 'qz_east_sea') {
    const tod = (typeof S !== 'undefined' && S.tod != null) ? S.tod : 12;
    if (tod >= 19 || tod < 5) a += 1.0; // 夜間潮汐靈眼 +1.0×
  }
  return +a.toFixed(1);
}
function applyAuraToRealm() {
  const r = RLM(); if (!r || !r.setAuraOverride) return;
  const n = NODES[S2.curNode] || NODES.qz_yunmeng;
  if (n.id === 'qz_yunmeng') {
    const z = XX.zone && XX.zone.id;
    if (r.nearPool && r.nearPool()) r.setAuraOverride(1.5 + feedbackBonus() * .5, '洗靈池・聚靈陣眼');
    else if (z === 'town') r.setAuraOverride(0.4, '煙雨鎮・靈脈末梢');
    else r.setAuraOverride(effectiveAura('qz_yunmeng'), '雲夢宗・下游靈脈' + (S2.annexed.length ? '（反哺+' + feedbackBonus().toFixed(1) + '×）' : ''));
  } else {
    r.setAuraOverride(effectiveAura(n.id), n.name + '・' + TIER_LABEL[n.tier] + '靈脈');
  }
}

// 宗門 CMF 換皮（複用雲夢宗 40-arch.js 幾何，僅切換調色盤、匾額、旗字與光效色）
function getSectCMF(sid) { return SECTS[sid] || SECTS.sect_yunmeng; }
function applySectCMF(sid) {
  const cmf = getSectCMF(sid);
  S2.activeCmf = cmf.id;
  XX.ch2Cmf = cmf;
  return cmf;
}

if (C && C.modSources) {
  C.modSources.ch2Beast = () => {
    const b = S2.activeBeast && BEASTS[S2.activeBeast];
    return b ? Object.assign({}, b.mods) : {};
  };
}

// =====================================================================================================
// 4. 傳送陣、飛舟、採收、靈獸契約、掠奪與奪脈吞併
// =====================================================================================================
function hasExitPass() { return has('q2_exit_pass') > 0 || has('q_core_token') > 0 || S2.chapter >= 1; }
function canEnterNode(nid) { return !!NODES[nid]; }
function travel(nid, mode) {
  const n = NODES[nid]; if (!n) return { ok: false, msg: '未知地點' };
  if (!hasExitPass() && nid !== 'qz_yunmeng') return { ok: false, msg: '護山大陣封鎖中：須先完成第一章並領取雲夢出山令。' };
  const ownerRel = n.owner ? getRelation(n.owner) : 'neutral';
  if (mode === 'teleport') {
    if (!n.tp) return { ok: false, msg: n.name + ' 沒有傳送陣。' };
    if (S2.arrays.indexOf(nid) < 0) return { ok: false, msg: n.name + ' 陣眼尚未點亮，請先乘飛舟前往並激活。' };
    if (ownerRel === 'hostile' && S2.annexed.indexOf(nid) < 0) return { ok: false, msg: n.name + ' 為對立勢力據點，無法傳送。' };
    const cost = TP_COST[n.tier] || 15;
    if ((XX.player.stones | 0) < cost) return { ok: false, msg: '靈石不足（傳送需 ' + cost + ' 枚）。' };
    try { C.addStones ? C.addStones(-cost) : (XX.player.stones -= cost); } catch (e) { /* */ }
    try { if (XX.xvfx && XX.xvfx.teleportFx) XX.xvfx.teleportFx(XX.body || P); } catch (e) { /* fx */ }
    toast('傳送陣啟：消耗靈石 ' + cost + ' 枚，瞬移至「' + n.name + '」');
  } else {
    toast('乘' + BOATS[S2.boatTier].name + '航向「' + n.name + '」（靈氣 ' + effectiveAura(nid) + '×）');
  }
  S2.curNode = nid;
  if (S2.discovered.indexOf(nid) < 0) S2.discovered.push(nid);
  applySectCMF(n.owner || 'sect_yunmeng');
  applyAuraToRealm();
  save();
  XX.emit('ch2Node', nid, mode || 'boat', n);
  if (mode !== 'silent' && n.id !== 'qz_yunmeng') {
    banner(n.name, TIER_LABEL[n.tier] + '靈脈・靈氣 ' + effectiveAura(nid) + '×' + (n.owner ? '・' + SECTS[n.owner].name : '・無主秘境'));
  }
  renderMap();
  return { ok: true, node: n, aura: effectiveAura(nid) };
}

function activateArray(nid) {
  const n = NODES[nid || S2.curNode]; if (!n || !n.tp) return false;
  if (S2.arrays.indexOf(n.id) >= 0) return true;
  if (has('q2_array_stone') < 1) { toast('需要「陣眼定位靈石」×1 方可點亮陣眼。'); return false; }
  take('q2_array_stone', 1);
  S2.arrays.push(n.id);
  save();
  toast('已點亮「' + n.name + '」傳送陣眼，往後可經傳送陣瞬移！');
  renderMap();
  return true;
}

function upgradeBoat() {
  const next = BOATS[S2.boatTier + 1];
  if (!next) { toast('雲海飛舟已升至最高階！'); return false; }
  if ((XX.player.stones | 0) < next.stones) { toast('靈石不足（需 ' + next.stones + ' 枚）。'); return false; }
  for (const [id, qty] of next.items) {
    if (has(id) < qty) { toast('材料不足：需要 ' + (TL.iname ? TL.iname(id) : id) + ' ×' + qty); return false; }
  }
  try { C.addStones ? C.addStones(-next.stones) : (XX.player.stones -= next.stones); } catch (e) { /* */ }
  for (const [id, qty] of next.items) take(id, qty);
  S2.boatTier = next.tier;
  save();
  toast('飛舟升級成功！獲得 ' + next.tier + ' 階「' + next.name + '」');
  banner('飛舟進階', next.name + '・航速 ×' + next.speed);
  renderMap();
  return true;
}

function harvestNode(nid) {
  const n = NODES[nid || S2.curNode]; if (!n || !n.res.length) { toast('此處無可採收之資源。'); return false; }
  const now = Date.now(), cd = S2.harvestCd[n.id] || 0;
  if (now < cd) { toast('資源尚未再生，請稍候 ' + Math.ceil((cd - now) / 1000) + ' 秒。'); return false; }
  const wg = XX.worldGather;
  const q = wg && wg.rollQuality ? wg.rollQuality() : null;
  const cdMs = wg && wg.cdTime ? wg.cdTime(90000) : 90000;
  S2.harvestCd[n.id] = now + cdMs;
  const got = [];
  if (n.res.indexOf('stone_mine') >= 0) {
    const ape = S2.activeBeast === 'beast_rock_ape' || S2.guards[n.id] === 'beast_rock_ape' ? 1.25 : 1;
    const sMult = (wg && wg.stoneMult ? wg.stoneMult() : 1) * (q ? q.mult : 1);
    const st = Math.round((45 + (n.tier === 'upstream' ? 60 : n.tier === 'midstream' ? 30 : 0)) * ape * sMult);
    try { C.addStones ? C.addStones(st) : (XX.player.stones += st); } catch (e) { /* */ }
    got.push((q && q.tier > 0 ? q.label : '') + '靈石 +' + st);
  }
  if (n.drops && n.drops.length) {
    const rar = wg && wg.rarityMult ? wg.rarityMult() : 1;
    const rareIdx = (n.drops.length > 1 && Math.random() < Math.min(0.65, 0.22 * rar)) ? Math.min(n.drops.length - 1, 1 + Math.floor(Math.random() * (n.drops.length - 1))) : 0;
    const item = n.drops[rareIdx];
    let qty = wg && wg.rollQty ? wg.rollQty(1) : 1;
    if (q && q.tier === 3) qty += 1;
    give(item, qty);
    got.push((q ? q.prefix : '') + (TL.iname ? TL.iname(item) : item) + ' ×' + qty);
  }
  const gInfo = wg && wg.addXp ? wg.addXp(28, 'qz', { quality: q, node: n }) : null;
  if (gInfo) got.push('採集 +' + gInfo.gain);
  S2.counts['harvest_' + n.id] = (S2.counts['harvest_' + n.id] | 0) + 1;
  save();
  toast('採收「' + n.name + '」：' + got.join('、'));
  renderMap();
  return true;
}

function tameBeast(bid) {
  const b = BEASTS[bid]; if (!b) return false;
  if (S2.beasts.indexOf(bid) >= 0) { S2.activeBeast = bid; save(); C.recalc && C.recalc(); toast('已切換隨行靈獸：「' + b.name + '」'); return true; }
  if (has('q2_beast_talisman') < 1) { toast('需要「御獸靈符」×1 才能契約靈獸。'); return false; }
  take('q2_beast_talisman', 1);
  S2.beasts.push(bid);
  S2.activeBeast = bid;
  save();
  try { C.recalc && C.recalc(); } catch (e) { /* */ }
  XX.emit('ch2Beast', bid, b);
  banner('靈獸契約', b.name + '（' + b.desc + '）');
  renderMap();
  return true;
}

function annexNode(nid) {
  const n = NODES[nid || S2.curNode]; if (!n || !n.annex) return false;
  if (S2.annexed.indexOf(n.id) >= 0) return true;
  if (has('q2_annex_flag') < 1) { toast('需要「宗門奪脈陣旗」×1 方可吞併敵對靈脈！'); return false; }
  take('q2_annex_flag', 1);
  S2.annexed.push(n.id);
  const oldOwner = n.owner;
  if (oldOwner) addRep(oldOwner, -35);
  S2.threat = clamp(S2.threat + 35, 0, 100);
  if (n.tp && S2.arrays.indexOf(n.id) < 0) S2.arrays.push(n.id);
  S2.lastYieldT = Date.now();
  save();
  applyAuraToRealm();
  XX.emit('ch2Annex', n.id, oldOwner, S2.annexed.length);
  banner('奪脈成功', n.name + ' 併入我宗・雲夢靈氣 +' + feedbackBonus().toFixed(1) + '×');
  if (S2.threat >= 60) toast('【警告】魔道反撲值達 ' + S2.threat + '/100，隨時可能襲擊已吞併礦脈！');
  renderMap();
  return true;
}

function raidNode(nid) {
  const n = NODES[nid || S2.curNode]; if (!n || !n.owner) return false;
  const st = n.tier === 'upstream' ? 280 : n.tier === 'midstream' ? 160 : 90;
  try { C.addStones ? C.addStones(st) : (XX.player.stones += st); } catch (e) { /* */ }
  if (n.drops && n.drops.length) give(n.drops[0], 1);
  addRep(n.owner, -35);
  S2.threat = clamp(S2.threat + 20, 0, 100);
  save();
  toast('掠奪「' + n.name + '」成功：靈石 +' + st + '（敵意升高，反撲值 ' + S2.threat + '）');
  renderMap();
  return true;
}

function collectAnnexYield() {
  if (!S2.annexed.length) return;
  const now = Date.now();
  if (!S2.lastYieldT) { S2.lastYieldT = now; return; }
  if (now - S2.lastYieldT < 120000) return;
  S2.lastYieldT = now;
  const st = S2.annexed.length * 40;
  try { C.addStones ? C.addStones(st) : (XX.player.stones += st); } catch (e) { /* */ }
  save();
  toast('【靈脈歲產】已吞併 ' + S2.annexed.length + ' 處資源點自動上繳靈石 +' + st);
}

// =====================================================================================================
// 5. 水墨青州大地圖（Canvas 2D + DOM 互動抽屜，按 N 或於傳送陣／飛舟台開啟）
// =====================================================================================================
let MAP_EL = null, MAP_CV = null, SEL_NODE = 'qz_yunmeng';
function ensureMapDOM() {
  if (MAP_EL) return MAP_EL;
  const st = document.createElement('style');
  st.textContent = `
#qzMap{position:fixed;inset:0;z-index:90;background:rgba(16,20,22,.82);display:none;align-items:center;justify-content:center;font-family:"Noto Serif TC","Songti TC",serif;color:#2b2620}
#qzMap.open{display:flex}
#qzBox{width:min(1040px,95vw);height:min(640px,90vh);background:linear-gradient(155deg,#f4ede0,#e4dac4);border:2px solid #8c7a5b;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.55);display:grid;grid-template-columns:1fr 290px;overflow:hidden}
#qzLeft{position:relative;display:flex;flex-direction:column}
#qzHdr{padding:10px 16px;background:rgba(43,40,34,.08);border-bottom:1px solid rgba(140,122,91,.35);display:flex;justify-content:space-between;align-items:center;font-size:14px;letter-spacing:.12em}
#qzHdr b{font-size:17px;color:#2d251b}
#qzCv{width:100%;flex:1;display:block;cursor:pointer}
#qzSide{background:rgba(250,245,232,.92);border-left:1px solid rgba(140,122,91,.35);padding:14px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;font-size:12.5px}
#qzSide h3{margin:0;font-size:17px;color:#2b2419;border-bottom:1px solid rgba(140,122,91,.3);padding-bottom:6px}
.qz-tag{display:inline-block;padding:2px 7px;border-radius:9px;font-size:11px;color:#fff;margin-right:4px}
.qz-btn{width:100%;padding:7px 10px;border-radius:8px;border:1px solid #8c7a5b;background:#fff8eb;color:#2b2419;font-family:inherit;font-size:12.5px;cursor:pointer;font-weight:700}
.qz-btn:hover{background:#f2d98a}.qz-btn.pri{background:#2d5a54;color:#fff;border-color:#1e3f3b}.qz-btn.pri:hover{background:#3a736b}.qz-btn.bad{background:#a6382d;color:#fff;border-color:#7d261e}
.qz-kv{display:flex;justify-content:space-between;padding:2px 0;border-bottom:1px dashed rgba(140,122,91,.22)}
.qz-close{cursor:pointer;padding:2px 10px;border:1px solid #8c7a5b;border-radius:6px;background:#fff8eb;font-size:12px}`;
  document.head.appendChild(st);
  MAP_EL = document.createElement('div');
  MAP_EL.id = 'qzMap';
  MAP_EL.innerHTML = `<div id="qzBox"><div id="qzLeft"><div id="qzHdr"><span><b>青州大地圖</b>　九州之中下游・靈脈西高東低</span><span><button class="qz-close" id="qzX">關閉（N / Esc）</button></span></div><canvas id="qzCv" width="760" height="580"></canvas></div><div id="qzSide"></div></div>`;
  document.body.appendChild(MAP_EL);
  MAP_CV = MAP_EL.querySelector('#qzCv');
  MAP_EL.querySelector('#qzX').onclick = closeMap;
  MAP_CV.addEventListener('click', e => {
    const r = MAP_CV.getBoundingClientRect();
    const mx = (e.clientX - r.left) * (1000 / r.width), my = (e.clientY - r.top) * (920 / r.height);
    let best = null, bd = 48;
    for (const k in NODES) { const n = NODES[k], d = hyp(n.x - mx, n.y - my); if (d < bd) { bd = d; best = k; } }
    if (best) { SEL_NODE = best; renderMap(); }
  });
  return MAP_EL;
}

function drawInkMap() {
  if (!MAP_CV) return;
  const g = MAP_CV.getContext('2d'), W = MAP_CV.width, H = MAP_CV.height;
  const sx = W / 1000, sy = H / 920;
  g.clearRect(0, 0, W, H);
  // 宣紙底色與東海漸層
  const bg = g.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0, '#e9dfc7'); bg.addColorStop(0.76, '#efe7d6'); bg.addColorStop(1, '#c3d8e0');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // 靈脈主幹流向（西高東低）
  g.save(); g.strokeStyle = 'rgba(72,158,150,.28)'; g.lineWidth = 10; g.lineCap = 'round';
  g.beginPath(); g.moveTo(230 * sx, 320 * sy); g.quadraticCurveTo(460 * sx, 460 * sy, 620 * sx, 440 * sy); g.quadraticCurveTo(780 * sx, 600 * sy, 860 * sx, 740 * sy); g.stroke();
  g.strokeStyle = 'rgba(130,210,198,.4)'; g.lineWidth = 3; g.stroke(); g.restore();
  // 航線
  const seen = new Set();
  g.lineWidth = 1.6;
  for (const k in NODES) {
    const a = NODES[k];
    for (const bk of a.nb) {
      const ek = k < bk ? k + '|' + bk : bk + '|' + k;
      if (seen.has(ek)) continue; seen.add(ek);
      const b = NODES[bk];
      g.strokeStyle = 'rgba(110,92,66,.35)';
      g.setLineDash([5, 5]);
      g.beginPath(); g.moveTo(a.x * sx, a.y * sy); g.lineTo(b.x * sx, b.y * sy); g.stroke();
    }
  }
  g.setLineDash([]);
  // 16 節點
  for (const k in NODES) {
    const n = NODES[k], x = n.x * sx, y = n.y * sy;
    const isSel = k === SEL_NODE, isCur = k === S2.curNode, isAn = S2.annexed.indexOf(k) >= 0;
    const col = isAn ? '#3f8d78' : (n.owner ? relColor(getRelation(n.owner)) : '#7c7668');
    if (isCur || isSel) {
      g.beginPath(); g.arc(x, y, isSel ? 18 : 15, 0, Math.PI * 2);
      g.fillStyle = isSel ? 'rgba(242,217,138,.55)' : 'rgba(63,141,120,.3)'; g.fill();
    }
    g.beginPath(); g.arc(x, y, n.biome === 'sect' ? 10 : 8, 0, Math.PI * 2);
    g.fillStyle = col; g.fill();
    g.lineWidth = 2; g.strokeStyle = isCur ? '#fff' : '#2b2419'; g.stroke();
    if (n.tp && S2.arrays.indexOf(k) >= 0) {
      g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fillStyle = '#fff8c8'; g.fill();
    }
    g.font = (isSel ? '700 ' : '') + '11.5px "Noto Serif TC",serif';
    g.fillStyle = '#2b2419'; g.textAlign = 'center';
    g.fillText(n.name, x, y + 21);
  }
  // 九州方位角標
  g.font = '11px serif'; g.fillStyle = 'rgba(70,60,46,.65)'; g.textAlign = 'left';
  g.fillText('← 西：上三州・中州 / 北：幽州', 14, 20);
  g.fillText('東：東海歸墟 →', W - 110, 20);
  g.fillText('反撲值：' + S2.threat + '/100　已吞併靈脈：' + S2.annexed.length + '（雲夢靈氣 +' + feedbackBonus().toFixed(1) + '×）', 14, H - 12);
}

function renderMap() {
  if (!MAP_EL || !MAP_EL.classList.contains('open')) return;
  drawInkMap();
  const n = NODES[SEL_NODE] || NODES.qz_yunmeng;
  const s = n.owner ? SECTS[n.owner] : null;
  const rel = s ? getRelation(s.id) : 'neutral';
  const isAn = S2.annexed.indexOf(n.id) >= 0;
  const isCur = S2.curNode === n.id;
  const side = MAP_EL.querySelector('#qzSide');
  const nextBoat = BOATS[S2.boatTier + 1];
  side.innerHTML =
    '<h3>' + n.name + '</h3>' +
    '<div><span class="qz-tag" style="background:' + (isAn ? '#3f8d78' : relColor(rel)) + '">' + (isAn ? '已吞併' : s ? relLabel(rel) : '無主') + '</span>' +
    '<span class="qz-tag" style="background:#6c6252">' + BIOME_LABEL[n.biome] + '</span>' +
    '<span class="qz-tag" style="background:#2d5a54">' + TIER_LABEL[n.tier] + '・' + effectiveAura(n.id) + '×</span></div>' +
    '<div class="qz-kv"><span>控制宗門</span><b>' + (s ? s.name + '（' + s.tier + '等）' : '無主秘境') + '</b></div>' +
    (s ? '<div class="qz-kv"><span>好感度 / CMF</span><b>' + getRep(s.id) + ' / ' + s.plaque + '</b></div>' : '') +
    '<div class="qz-kv"><span>當前飛舟</span><b>' + BOATS[S2.boatTier].name + '</b></div>' +
    '<div class="qz-kv"><span>我的宗門</span><b>' + SECTS[S2.sectId].name + '（' + S2.sectTier + '等）</b></div>' +
    (n.res.length ? '<div class="qz-kv"><span>資源</span><b>' + n.res.map(r => r === 'spirit_field' ? '靈田' : r === 'stone_mine' ? '靈石礦' : '靈獸').join('・') + '</b></div>' : '') +
    '<div style="display:flex;flex-direction:column;gap:6px;margin-top:6px">' +
    (isCur ? '<button class="qz-btn" disabled>已身在此處</button>' :
      '<button class="qz-btn pri" id="qzFly">乘飛舟前往</button>' +
      (n.tp && S2.arrays.indexOf(n.id) >= 0 ? '<button class="qz-btn" id="qzTp">傳送陣瞬移（' + TP_COST[n.tier] + ' 靈石）</button>' : '')) +
    (n.tp && isCur && S2.arrays.indexOf(n.id) < 0 ? '<button class="qz-btn" id="qzAct">點亮傳送陣眼（耗 1 定位靈石）</button>' : '') +
    (n.res.length ? '<button class="qz-btn" id="qzHarv">採收資源</button>' : '') +
    (n.annex && !isAn && rel === 'hostile' ? '<button class="qz-btn bad" id="qzRaid">掠奪資源</button><button class="qz-btn bad" id="qzAnnex">破陣奪脈吞併（耗奪脈陣旗）</button>' : '') +
    (nextBoat ? '<button class="qz-btn" id="qzBoat">升級飛舟 → ' + nextBoat.name + '（' + nextBoat.stones + ' 靈石）</button>' : '') +
    '</div>';
  const bind = (id, fn) => { const el = side.querySelector('#' + id); if (el) el.onclick = fn; };
  bind('qzFly', () => travel(n.id, 'boat'));
  bind('qzTp', () => travel(n.id, 'teleport'));
  bind('qzAct', () => activateArray(n.id));
  bind('qzHarv', () => harvestNode(n.id));
  bind('qzRaid', () => raidNode(n.id));
  bind('qzAnnex', () => annexNode(n.id));
  bind('qzBoat', upgradeBoat);
}

function openMap(nodeId) {
  ensureMapDOM();
  if (nodeId && NODES[nodeId]) SEL_NODE = nodeId; else SEL_NODE = S2.curNode;
  MAP_EL.classList.add('open');
  renderMap();
}
function closeMap() { if (MAP_EL) MAP_EL.classList.remove('open'); }
function toggleMap() { if (MAP_EL && MAP_EL.classList.contains('open')) closeMap(); else openMap(); }

// 雲夢廣場互動點：西側「雲夢傳送陣」與南崖「雲海飛舟台」
let PROPS_INIT = false;
function initProps() {
  if (PROPS_INIT) return;
  const pfx = XX.playerFx; if (!pfx || !pfx.addInteractable) return;
  PROPS_INIT = true;
  pfx.addInteractable({
    id: 'ch2_teleport_pad', x: POS_TP.x, y: POS_TP.y, z: POS_TP.z, r: 4.5, prio: .8,
    label: () => '雲夢傳送陣（開啟青州大地圖）',
    onInteract: () => { if (!hasExitPass()) toast('需先完成第一章成為內門親傳弟子，取得出山令後方可啟陣。'); else openMap(); }
  });
  pfx.addInteractable({
    id: 'ch2_flying_boat', x: POS_BOAT.x, y: POS_BOAT.y, z: POS_BOAT.z, r: 5.0, prio: .8,
    label: () => '雲海飛舟台・沈千帆（' + BOATS[S2.boatTier].name + '）',
    onInteract: () => { if (!hasExitPass()) toast('沈千帆：「尚未持有宗主所賜出山令，護山大陣不予放行。」'); else openMap(); }
  });
}

// 快捷鍵 N 開關青州大地圖
addEventListener('keydown', e => {
  if (XX.game === false || XX.state !== 'play') return;
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.code === 'KeyN' && !e.repeat) toggleMap();
  else if (e.code === 'Escape' && MAP_EL && MAP_EL.classList.contains('open')) closeMap();
});

let slowT = 0;
XX.reg('tick', function ch2WorldTick(dt) {
  if (XX.state !== 'play') return;
  if ((slowT -= dt) > 0) return; slowT = 1.0;
  initProps();
  applyAuraToRealm();
  collectAnnexYield();
}, 'ch2WorldTick');

XX.onReady(function ch2WorldInit() {
  try { initProps(); applySectCMF(S2.activeCmf || 'sect_yunmeng'); applyAuraToRealm(); } catch (e) { XX.logErr('ch2World.init', e); }
}, 'ch2WorldInit');

XX.ch2World = {
  get state() { return S2; },
  PROVINCES, SECTS, NODES, BEASTS, BOATS, TP_COST, POS_TP, POS_BOAT,
  save, load, getRep, getRelation, addRep, feedbackBonus, effectiveAura, applyAuraToRealm,
  getSectCMF, applySectCMF, hasExitPass, travel, activateArray, upgradeBoat,
  harvestNode, tameBeast, annexNode, raidNode, openMap, closeMap, toggleMap
};
