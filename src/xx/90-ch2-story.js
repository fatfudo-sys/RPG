// 90-ch2-story.js — 第二章《青州問道・萬宗爭鋒》（4卷20回主線 + 10則支線 + 18種新妖怪設定 + 二等/一等晉升）
// 對應資料：data/json/quests_ch2.json & docs/STORY_CH2.md
const XX = window.XX; if (!XX) return;
const TL = XX.townLife, W2 = XX.ch2World, C = XX.combat;
if (!TL || !W2) { XX.logErr('ch2Story', new Error('townLife or ch2World missing — ch2Story disabled')); return; }
const RLM = () => (XX.realm && XX.realm.ready ? XX.realm : null);
const clamp = XX.clamp || ((v, a, b) => v < a ? a : v > b ? b : v);
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const banner = (a, b, k) => { try { XX.ui.banner(a, b, k); } catch (e) { /* hud */ } };
const has = id => TL.has ? TL.has(id) : 0;
const give = (id, n) => TL.give ? TL.give(id, n) : 0;
const take = (id, n) => TL.take ? TL.take(id, n) : false;

const VOL_NAMES = ['', '破霧出山', '尋脈覓丹', '附屬大比', '血魔噬脈'];
const CH_DATA = [
  null,
  { v: 1, t: '護山陣啟，出山試航',     node: 'qz_yunmeng',       text: '領取雲夢出山令，啟用西側傳送陣並自雲海飛舟台進入青州（按 N）',    rep: {},                                                                         items: ['q2_exit_pass', 'q2_array_stone', 'it_50'], stones: 80,   exp: 3200 },
  { v: 1, t: '青溪坊市，初窺九州',     node: 'qz_market',        text: '乘飛舟抵達「青溪散修坊市」，點亮傳送陣眼並會見白玉衡',            rep: { sect_chisha: 10 },                                                        items: ['q2_beast_talisman', 'it_40', 'pill_16'],   stones: 60,   exp: 3500 },
  { v: 1, t: '萬年靈森，藥圃遇襲',     node: 'qz_forest',        text: '馳援翠微門：擊退青狐與風狼、採收紫猴花、契約青鸞幼雛',            rep: { sect_cuiwei: 20, sect_heisha: -10 },                                      items: ['tr_06', 'tr_05', 'q2_beast_talisman'],     stones: 100,  exp: 4200 },
  { v: 1, t: '黑風礦洞，奪旗先聲',     node: 'qz_mine',          text: '領取奪脈陣旗，潛入黑風礦洞拔除 3 面護礦陣旗並擊破守將',           rep: { sect_heisha: -20 },                                                       items: ['q2_annex_flag', 'it_50', 'tr_20'],         stones: 120,  exp: 4800 },
  { v: 1, t: '首破敵脈，反哺雲夢',     node: 'qz_mine',          text: '斬敗黑煞門主屠烈並吞併「黑風礦洞」，雲夢宗靈氣反哺提升至 1.0×',   rep: { sect_heisha: -35, sect_yinsha: -15, sect_cuiwei: 15 },                    items: ['q2_boat_core', 'it_51', 'pill_45'],        stones: 220,  exp: 6000 },
  { v: 2, t: '鏡月靈湖，下游枯竭之謎', node: 'qz_lake',          text: '赴鏡月靈湖會洛清漪，取萬年鐘乳靈乳液並獲青州靈脈輿圖',            rep: { sect_xuanshui: 20 },                                                      items: ['q2_vein_map', 'tr_50', 'tr_46'],           stones: 180,  exp: 6200 },
  { v: 2, t: '碧霞遺府，赤砂奪鑰',     node: 'qz_grotto_bixia',  text: '擊敗赤砂幫主沙無忌奪玉鑰，取得玉髓天靈果與定心降塵丹',            rep: { sect_chisha: -25 },                                                       items: ['q2_bixia_key', 'tr_07', 'pill_06', 'it_41'], stones: 200, exp: 6800 },
  { v: 2, t: '丹霞地火，萬獸尋引',     node: 'qz_danxia',        text: '赴丹霞赤焰山採地肺火種、收服赤炎火狐並拜會赤爐丹師',              rep: { sect_bizhu: 20, sect_yuling: 15 },                                        items: ['tr_45', 'tr_22', 'it_40'],                 stones: 180,  exp: 7000 },
  { v: 2, t: '地火凝丹，天地築基',     node: 'qz_danxia',        text: '以 rec_18（紫猴花×2、玉髓果×2、鐘乳液、火種）煉製天地築基丹',      rep: { sect_bizhu: 10 },                                                         items: ['pill_05', 'pill_47'],                      stones: 150,  exp: 7500 },
  { v: 2, t: '靈湖聚氣，道基初成',     node: 'qz_lake',          text: '於靈氣 ≥ 3.0× 聖地打坐，服天地築基丹突破 T5「築基期」',            rep: { sect_qinglan: 15 },                                                       items: ['q2_t2_invite', 'pill_14', 'it_51'],        stones: 300,  exp: 12000 },
  { v: 3, t: '青嵐召令，附屬齊聚',     node: 'qz_qinglan',       text: '赴二等上宗「青嵐劍閣」點亮陣眼，連戰柳青霜與石破天',              rep: { sect_qinglan: 15, sect_cuiwei: 10 },                                      items: ['it_51', 'pill_45'],                        stones: 260,  exp: 14000 },
  { v: 3, t: '上宗大比，晉升二等',     node: 'qz_qinglan',       text: '決戰青嵐少主葉驚鴻，奪魁晉升「二等上宗真傳」（4 選 1）',          rep: { sect_qinglan: 25 },                                                       items: ['q2_t2_badge', 'eq_wp_09', 'eq_rb_09'],     stones: 400,  exp: 18000 },
  { v: 3, t: '奉命清剿，陰煞萬骨洞',   node: 'qz_bone_cave',     text: '摧毀 4 面骨旗、擊敗陰煞谷主厲無魂並吞併「陰煞萬骨洞」',           rep: { sect_yinsha: -40, sect_xuemo: -20, sect_qinglan: 20 },                    items: ['tr_27', 'tr_08', 'it_52'],                 stones: 450,  exp: 22000 },
  { v: 3, t: '遠航東海，潮汐蓬萊',     node: 'qz_east_sea',      text: '航向東海蓬萊礁清剿海寇、契約歸墟潮蛟並吞併資源寶島',              rep: { sect_yinsha: -30 },                                                       items: ['tr_46', 'tr_25', 'it_42'],                 stones: 500,  exp: 24000 },
  { v: 3, t: '海寇殘圖，直指上游',     node: 'qz_east_sea',      text: '會晤滄溟散人獲上游情報，並將飛舟升級至 2 階「鎏金穿雲舟」',       rep: { sect_qingyun: 15 },                                                       items: ['tr_23', 'it_52'],                          stones: 400,  exp: 20000 },
  { v: 4, t: '太古遺府，劍心共鳴',     node: 'qz_grotto_sword',  text: '築基闖太古劍修洞府，以青冥劍心佩引發同源古劍碑二階共鳴',          rep: {},                                                                         items: ['tr_55', 'tr_62', 'tr_24'],                 stones: 500,  exp: 28000 },
  { v: 4, t: '紫雲合盟，籌備伐魔',     node: 'qz_ziyun',         text: '登紫雲主脈仙山點亮陣眼，會商沈青冥與天樞陣師組成伐魔聯軍',        rep: { sect_qingyun: 20, sect_xuanqing: 20, sect_baicao: 15, sect_wanshou: 15 }, items: ['it_18', 'it_20', 'it_15'],                 stones: 600,  exp: 30000 },
  { v: 4, t: '血魔分壇，斷陣奪脈',     node: 'qz_blood_altar',   text: '破除 5 面噬靈陣旗、斬敗血煞真人，吞併分壇並尋獲父母血書殘卷',     rep: { sect_xuemo: -100, sect_qingyun: 25, sect_xuanqing: 20 },                  items: ['q2_parents_diary', 'it_59', 'tr_53', 'tr_39', 'it_52'], stones: 900, exp: 42000 },
  { v: 4, t: '青州歸流，論劍啟幕',     node: 'qz_arena_island',  text: '解讀父母血書（指向幽州）後赴「青州天道演武島」點亮陣眼',          rep: { sect_qingyun: 15 },                                                       items: ['q2_t1_invite', 'it_63', 'pill_14'],        stones: 500,  exp: 32000 },
  { v: 4, t: '天道奪魁，一等真傳',     node: 'qz_arena_island',  text: '決戰青州魁首陸星河，擇一拜入一等大宗並獲「一等大宗親傳道印」',    rep: { sect_qingyun: 30 },                                                       items: ['q2_t1_seal', 'eq_oh_06', 'it_52'],         stones: 1200, exp: 50000 }
];

const SIDE_QUESTS = [
  { id: 'ch2_s01', name: '赤砂黑市，靈符易寶',   node: 'qz_market',        rep: { sect_chisha: 25 },                        items: ['q2_beast_talisman', 'it_50'], stones: 120 },
  { id: 'ch2_s02', name: '玄水護湖，冰蛟為患',   node: 'qz_lake',          rep: { sect_xuanshui: 25 },                      items: ['tr_37', 'tr_46'],             stones: 220 },
  { id: 'ch2_s03', name: '百獸契約，雷麟擇主',   node: 'qz_beast_valley',  rep: { sect_yuling: 25, sect_wanshou: 20 },      items: ['it_40', 'tr_47'],             stones: 300 },
  { id: 'ch2_s04', name: '魔修反撲，固守礦脈',   node: 'qz_mine',          rep: { sect_cuiwei: 15 },                        items: ['it_51', 'tr_20'],             stones: 280 },
  { id: 'ch2_s05', name: '雙峰調停，丹陣同盟',   node: 'qz_talisman_peak', rep: { sect_xuanqing: 25, sect_baicao: 25 },     items: ['tr_12', 'it_15'],             stones: 350 },
  { id: 'ch2_s06', name: '歸墟沉船，古海尋寶',   node: 'qz_east_sea',      rep: {},                                         items: ['tr_25', 'tr_23', 'it_52'],    stones: 420 },
  { id: 'ch2_s07', name: '靈森除祟，懸賞樹妖',   node: 'qz_forest',        rep: { sect_cuiwei: 10 },                        items: ['tr_06', 'it_50'],             stones: 150, rep_ok: 1 },
  { id: 'ch2_s08', name: '丹霞獵炎，地火懸賞',   node: 'qz_danxia',        rep: { sect_bizhu: 12 },                         items: ['tr_45', 'tr_33'],             stones: 210, rep_ok: 1 },
  { id: 'ch2_s09', name: '萬骨暗哨，截殺骨傀',   node: 'qz_bone_cave',     rep: { sect_qinglan: 10, sect_yinsha: -10 },     items: ['tr_27', 'it_51'],             stones: 320, rep_ok: 1, threat: -20 },
  { id: 'ch2_s10', name: '四宗會盟，紫霄論道',   node: 'qz_ziyun',         rep: { sect_qingyun: 15, sect_xuanqing: 15 },    items: ['it_52', 'tr_47'],             stones: 480 }
];

// 18 種青州新妖怪設定（全數複用 70-enemies.js 既有 3D model + tint/scale）
const NEW_ENEMIES = [
  ['qingya_wolf',   '青嵐風狼',     'wood',       'greywolf', '#5da678', 1.08],
  ['iron_boar',     '鐵甲山豬',     'earth',      'boar',     '#7c7672', 1.15],
  ['moss_treant',   '千年樹妖',     'wood',       'treant',   '#3c6e45', 1.25],
  ['heisha_thug',   '黑煞礦奴頭目', 'poison_yin', 'puppet',   '#3f3246', 1.05],
  ['ore_spider',    '玄鐵噬礦蛛',   'earth',      'spider',   '#5d5952', 1.12],
  ['lava_toad',     '熔岩赤蟾',     'fire',       'toad',     '#c44b2c', 1.20],
  ['ember_fox',     '赤霞靈狐',     'fire',       'fox',      '#e06338', 1.10],
  ['lake_serpent',  '碧鱗水蟒',     'water',      'serpent',  '#2e88a6', 1.18],
  ['frost_spirit',  '寒鏡水靈',     'ice',        'icewisp',  '#8cd8f5', 1.15],
  ['bixia_guard',   '遺府青銅傀',   'metal',      'golem',    '#52786a', 1.15],
  ['valley_tiger',  '斑紋鐵虎',     'earth',      'tiger',    '#8b6f4e', 0.92],
  ['bone_puppet',   '陰煞骨傀',     'poison_yin', 'puppet',   '#c9c2b8', 1.12],
  ['corpse_spider', '腐骨血蛛',     'poison_yin', 'spider',   '#7a2c48', 1.22],
  ['sea_pirate',    '陰煞海寇',     'water',      'human',    '#2d3b4e', 1.05],
  ['reef_jiao',     '歸墟巨蛟',     'water',      'serpent',  '#1e5070', 1.45],
  ['ancient_sword', '太古劍魂',     'metal',      'leafwisp', '#e6dca8', 1.30],
  ['blood_cultist', '血魔執事',     'poison_yin', 'human',    '#59161a', 1.08],
  ['blood_golem',   '血晶鎮壇傀',   'poison_yin', 'golem',    '#6e1e26', 1.35]
];

const TIER2_PROMO = ['sect_qinglan', 'sect_xuanshui', 'sect_bizhu', 'sect_yuling'];
const TIER1_PROMO = {
  sect_qingyun:  ['it_56', 'q2_t1_seal'],
  sect_xuanqing: ['it_57', 'eq_wp_07', 'eq_rb_07', 'q2_t1_seal'],
  sect_baicao:   ['it_61', 'eq_wp_12', 'q2_t1_seal'],
  sect_wanshou:  ['it_58', 'eq_wp_10', 'q2_t1_seal']
};

const st = () => W2.state;
function reward(rw) {
  if (!rw) return;
  if (rw.stones) { try { C.addStones ? C.addStones(rw.stones) : (XX.player.stones += rw.stones); } catch (e) { /* */ } }
  if (rw.exp) { const r = RLM(); if (r && r.gain) try { r.gain(rw.exp, 'i'); } catch (e) { /* */ } }
  for (const id of rw.items || []) if (has(id) < 1 || !/^q2_/.test(id)) give(id, 1);
  for (const sid in rw.rep || {}) W2.addRep(sid, rw.rep[sid]);
}

function start() {
  const s = st();
  if (s.chapter > 0) return s;
  s.chapter = 1; s.step = 0;
  W2.save();
  banner('第二章《青州問道》', '萬宗爭鋒・護山陣啟');
  toast('第一章已完！前往西側雲夢傳送陣或南崖雲海飛舟台（或按 N）開啟青州大地圖。');
  TL.refreshMarkers && TL.refreshMarkers();
  return s;
}

function completeCurrent() {
  const s = st(), ch = s.chapter | 0;
  if (ch < 1 || ch > 20) return s;
  const cd = CH_DATA[ch];
  reward(cd);
  if (ch === 5 && s.annexed.indexOf('qz_mine') < 0) {
    s.annexed.push('qz_mine'); W2.applyAuraToRealm(); XX.emit('ch2Annex', 'qz_mine', 'sect_heisha', s.annexed.length);
  }
  if (ch === 13 && s.annexed.indexOf('qz_bone_cave') < 0) {
    s.annexed.push('qz_bone_cave'); W2.applyAuraToRealm(); XX.emit('ch2Annex', 'qz_bone_cave', 'sect_yinsha', s.annexed.length);
  }
  if (ch === 14 && s.annexed.indexOf('qz_east_sea') < 0) {
    s.annexed.push('qz_east_sea'); W2.applyAuraToRealm(); XX.emit('ch2Annex', 'qz_east_sea', 'sect_yinsha', s.annexed.length);
  }
  if (ch === 18 && s.annexed.indexOf('qz_blood_altar') < 0) {
    s.annexed.push('qz_blood_altar'); W2.applyAuraToRealm(); XX.emit('ch2Annex', 'qz_blood_altar', 'sect_xuemo', s.annexed.length);
  }
  if (ch === 12) promoteTier2('sect_qinglan');
  if (ch === 20) promoteTier1('sect_qingyun');
  s.chapter = ch + 1;
  s.step = 0;
  W2.save();
  if (s.chapter > 20) {
    banner('第二章《青州問道》・完', '一等大宗親傳・第三章《中州與幽州》敬請期待');
    XX.emit('ch2Done', s.sectId);
  } else {
    const nx = CH_DATA[s.chapter];
    banner('第' + String(s.chapter).padStart(2, '0') + '回・' + nx.t, '卷' + nx.v + '・' + VOL_NAMES[nx.v]);
  }
  TL.refreshMarkers && TL.refreshMarkers();
  return s;
}

function promoteTier2(sectId) {
  const s = st();
  const target = (TIER2_PROMO.indexOf(sectId) >= 0 && (sectId === 'sect_qinglan' || W2.getRep(sectId) >= 30)) ? sectId : 'sect_qinglan';
  s.sectId = target;
  s.sectTier = 2;
  W2.applySectCMF(target);
  if (has('q2_t2_badge') < 1) give('q2_t2_badge', 1);
  W2.save();
  XX.emit('ch2Rank', 2, target);
  toast('晉升二等上宗！現隸屬「' + W2.SECTS[target].name + '」真傳弟子。');
  return target;
}

function promoteTier1(sectId) {
  const s = st();
  const target = TIER1_PROMO[sectId] ? sectId : 'sect_qingyun';
  s.sectId = target;
  s.sectTier = 1;
  W2.applySectCMF(target);
  for (const it of TIER1_PROMO[target]) if (has(it) < 1) give(it, 1);
  W2.save();
  XX.emit('ch2Rank', 1, target);
  toast('晉升一等大宗！拜入「' + W2.SECTS[target].name + '」親傳弟子。');
  return target;
}

function craftFoundationPill() {
  if (has('tr_06') < 2 || has('tr_07') < 2 || has('tr_50') < 1 || has('tr_45') < 1) {
    toast('材料不足：需紫猴花×2、玉髓天靈果×2、萬年鐘乳靈乳液×1、地肺地火火種×1');
    return false;
  }
  take('tr_06', 2); take('tr_07', 2); take('tr_50', 1); take('tr_45', 1);
  give('pill_05', 1);
  toast('地火凝丹成功！獲得「天地築基丹」×1');
  if (st().chapter === 9) completeCurrent();
  return true;
}

function completeSide(id) {
  const sq = SIDE_QUESTS.find(x => x.id === id); if (!sq) return false;
  const s = st();
  if (!sq.rep_ok && s.side[id]) return false;
  s.side[id] = (s.side[id] | 0) + 1;
  reward(sq);
  if (sq.threat) s.threat = clamp(s.threat + sq.threat, 0, 100);
  W2.save();
  toast('支線完成：「' + sq.name + '」');
  return true;
}

const QO = { chapter: 1, title: '', text: '', target: null, hidden: false, progress: null, markerName: '' };
function quest() {
  const s = st();
  if (s.chapter === 0 && XX.ch1 && XX.ch1.state && XX.ch1.state.chapter >= 31) start();
  const ch = s.chapter | 0;
  if (ch < 1 || ch > 20) return null;
  const cd = CH_DATA[ch];
  QO.chapter = ch; QO.hidden = false; QO.progress = null;
  QO.title = '第2章・卷' + cd.v + ' 第' + String(ch).padStart(2, '0') + '回 ' + cd.t;
  QO.text = cd.text;
  QO.markerName = '青州・' + ch;
  QO.target = ch === 1 ? { id: 'ch2_boat', x: W2.POS_BOAT.x, z: W2.POS_BOAT.z, y: W2.POS_BOAT.y, h: 2.8 } : null;
  return QO;
}

XX.on('ch1Chapter', ch => { try { if (ch >= 31 && st().chapter === 0) start(); } catch (e) { XX.logErr('ch2.ch1Chapter', e); } });
XX.on('ch1Done', () => { try { start(); } catch (e) { XX.logErr('ch2.ch1Done', e); } });
XX.on('breakthrough', (id, ok) => {
  if (ok && id === 'T5' && st().chapter === 10) {
    toast('道基初成！青嵐劍閣送來附屬宗門大比請帖！');
    completeCurrent();
  }
});
XX.on('ch2Node', nid => {
  const s = st();
  if (s.chapter === 1 && nid !== 'qz_yunmeng') completeCurrent();
});

XX.onReady(function ch2StoryInit() {
  try {
    if (XX.ch1 && XX.ch1.state && XX.ch1.state.chapter >= 31 && st().chapter === 0) start();
  } catch (e) { XX.logErr('ch2Story.init', e); }
}, 'ch2StoryInit');

XX.ch2 = {
  get state() { return st(); },
  volumes: VOL_NAMES,
  chapters: CH_DATA,
  sideQuests: SIDE_QUESTS,
  newEnemies: NEW_ENEMIES,
  inRealm: () => st().curNode !== 'qz_yunmeng',
  start, quest, completeCurrent, completeSide, promoteTier2, promoteTier1, craftFoundationPill,
  openMap: W2.openMap,
  debugJump(ch, step) {
    const s = st();
    s.chapter = clamp(ch | 0, 1, 21);
    s.step = step | 0;
    if (s.chapter >= 1 && has('q2_exit_pass') < 1) give('q2_exit_pass', 1);
    if (s.chapter >= 10 && RLM() && RLM().state().i && RLM().state().i.r < 5 && XX.debug && XX.debug.setRealm) XX.debug.setRealm('i', 5, 1);
    if (s.chapter >= 13 && s.sectTier > 2) promoteTier2('sect_qinglan');
    if (s.chapter >= 21 && s.sectTier > 1) promoteTier1('sect_qingyun');
    W2.save(); TL.refreshMarkers && TL.refreshMarkers();
    return s;
  },
  debugComplete() {
    const s = st();
    if (s.chapter === 0) start();
    let guard = 30;
    while (s.chapter >= 1 && s.chapter <= 20 && guard-- > 0) completeCurrent();
    return s;
  }
};
