// 88-ch1-story.js — 第一章《雲夢問道・從凡入仙》（30 回主線劇情系統，docs/STORY_CH1.md & data/json/quests_ch1.json）
//   - 第 01–18 回：與 85-town-life (MAIN[0..8]) 及 87-route-life 同步，補充柴房青玉殘佩、慕容管家、墨潭散修手札、陳老獵與白額山君故事線
//   - 第 19–30 回：完整實裝 外門弟子 → 引氣御劍 → 落霞楓谷蝕靈旗 → 後山暗算 → 寒潭取藥 → 內門大比 → 劍冢古道悟宗 → 祭壇戰韓厲/影使 → 殘劍靈尊 → 摘星樓親傳拜師
//   - 存檔子鍵 `ch1`（完全相容舊存檔與跳過序章）
const XX = window.XX; if (!XX) return;
const TL = XX.townLife, RL = XX.route && XX.route.life;
if (!TL || !RL) { XX.logErr('ch1', new Error('townLife or route.life missing — ch1 disabled')); return; }
const W = XX.world || {}, PL = XX.player, P = S.player, C = XX.combat, FX = XX.fx || {};
const RLM = () => (XX.realm && XX.realm.ready ? XX.realm : null);
const hyp = Math.hypot, clamp = XX.clamp || ((v, a, b) => v < a ? a : v > b ? b : v);
const PI = Math.PI, isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const banner = (a, b, k) => { try { XX.ui.banner(a, b, k); } catch (e) { /* hud */ } };
const floatAt = (x, y, z, t, c, s) => { try { XX.ui.floatText(x, y, z, t, c || '#fff6e2', s || .9); } catch (e) { /* hud */ } };
const gY = (x, z) => { let y = 0; try { y = XX.groundY(x, z); } catch (e) { y = 0; } return isFinite(y) ? y : 0; };
const has = id => TL.has ? TL.has(id) : 0;
const give = (id, n) => TL.give ? TL.give(id, n) : 0;
const take = (id, n) => TL.take ? TL.take(id, n) : false;

if (Array.isArray(XX.EVENTS)) for (const ev of ['ch1Chapter', 'ch1Rank', 'ch1Done']) if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);

// =====================================================================================================
// 1. 第一章目錄與 30 回定義（對應 docs/STORY_CH1.md & data/json/quests_ch1.json）
// =====================================================================================================
const VOL_NAMES = ['', '煙雨凡塵', '青冥血路', '千級問心', '外門風波', '內門問劍'];
const CH_TITLE = [
  null,
  '煙雨晨鐘，柴房舊佩', '青竹試鋒，草坡逐兔', '順水託鏢，林口驅妖', '三頁殘經，當鋪識寶', '爐火淬兵，市井暗流', '引脈破境，祠堂授薦',
  '初出柵門，劍斬竹靈', '古樟迷霧，墨潭詭蛛', '殘棚孤燈，老獵遺言', '虎嘯震林，血戰山君', '鷹嘴斷崖，石龕殘壁', '竹溪問道，初見仙使',
  '百階初試，江湖群雄', '霧鎖雲中，暗箭難防', '三秀合擊，半山歇劍', '九百斷風，先天破關', '天門對決，折劍凌霄', '三關定命，踏入外門',
  '引氣入體，御劍初飛', '外門百態，藏經問秘', '落霞採楓，赤狼噬影', '後山暗算，同門守望', '孤身下潭，寒蛟吐息', '證據確鑿，大比前夕',
  '內門大比，群英初戰', '決戰執劍，晉升內門', '古道劍鳴，悟意破宗', '祭壇魔影，雙面夾擊', '劍冢之主，萬劍歸宗', '摘星授印，親傳之道'
];
const BRANCHES = {
  branch_yunlan: { name: '雲嵐真人', title: '雲夢首座親傳', mods: { mpRegen: 12, exp: 5 }, desc: '靈力回復 +12%、修為獲取 +5%' },
  branch_xuanshuang: { name: '玄霜仙子', title: '劍峰執劍親傳', mods: { critDmg: 18, physAtk: 6 }, desc: '暴擊傷害 +18%、外功 +6%' },
  branch_chiyang: { name: '赤陽長老', title: '丹器峰真傳', mods: { spellAtk: 8, cdr: 5 }, desc: '法術攻擊 +8%、冷卻縮減 +5%' }
};
const POS = {
  murong: { x: 19, z: -236, yaw: -PI / 2 },
  note: { x: -186, z: -298 },
  chen: { x: -226, z: -258, yaw: PI / 2 },
  pool: { x: 22, z: 14 },
  pagodaE: { x: 112, z: 14 },
  zhou: { x: 22, z: -4, yaw: -PI / 2 },
  zhao: { x: -22, z: -8, yaw: PI / 2 },
  su: { x: 16, z: 18, yaw: PI },
  mo: { x: -70, z: 79, yaw: PI },
  elderSect: { x: 0, z: 8, yaw: PI },
  linSect: { x: 21, z: -15, yaw: -PI / 2 },
  yunSect: { x: -10, z: -20, yaw: PI * .75 },
  flag: { x: 175, z: -73 },
  maple: { x: 146, z: -112 },
  north: { x: -6, z: 150 },
  coldSpring: { x: -76, z: 156 },
  coldPool: { x: -84, z: 166 },
  ring: { x: 17, z: -18 },
  wjb: { x: 117.6, z: 34.2 },
  swordRoad: { x: 122, z: 96 },
  altar: { x: 150, z: 182 },
  yunlan: { x: -215, z: -24, yaw: PI / 2 },
  xuanshuang: { x: -216.5, z: -20.5, yaw: PI * .65 },
  chiyang: { x: -216.5, z: -27.5, yaw: PI * .35 },
  tower: { x: -214, z: -24 }
};

// =====================================================================================================
// 2. 存檔與舊進度同步（yunmeng.save.v1 → key `ch1`）
// =====================================================================================================
const CV = 1;
function blank() {
  return { v: CV, chapter: 1, step: 0, counts: { fengyao: 0, ambushWolf: 0, ambushBingpo: 0 }, master: null, rank: 'mortal', flags: {} };
}
function fix(o) {
  const b = blank(); if (!isObj(o)) return b;
  b.chapter = clamp((o.chapter | 0) || 1, 1, 31);
  b.step = Math.max(0, o.step | 0);
  if (isObj(o.counts)) for (const k in b.counts) b.counts[k] = Math.max(0, o.counts[k] | 0);
  if (typeof o.master === 'string' && BRANCHES[o.master]) b.master = o.master;
  if (o.rank === 'mortal' || o.rank === 'outer' || o.rank === 'inner' || o.rank === 'core') b.rank = o.rank;
  if (isObj(o.flags)) for (const k in o.flags) if (typeof o.flags[k] === 'number' || typeof o.flags[k] === 'boolean' || typeof o.flags[k] === 'string') b.flags[k] = o.flags[k];
  return b;
}
let S1 = blank();
function save() { try { XX.save.set('ch1', S1); } catch (e) { XX.logErr('ch1.save', e); } }
function load() {
  const raw = XX.save.get('ch1', null);
  const hasAny = !!(raw || XX.save.get('town', null) || XX.save.get('player', null) || XX.save.get('pos', null));
  S1 = raw ? fix(raw) : blank();
  reconcile(false);
  if (!hasAny) return 'fresh';
  if (!raw) save();
  return 'loaded';
}
function syncItemsForSect() {
  if (TL.joined && TL.joined()) {
    if (!has('q_jade_pendant') && !has('q_sword_heart_jade') && S1.chapter < 29) give('q_jade_pendant', 1);
    if (!has('q_outer_badge') && S1.chapter < 30) give('q_outer_badge', 1);
  }
}
function reconcile(write) {
  const ts = TL.state, rs = RL.state;
  if (ts && ts.sect && S1.chapter < 19) {
    S1.chapter = 19; S1.step = 0; S1.rank = 'outer';
    if (write) save();
  }
  if (S1.chapter >= 19 && S1.chapter <= 30) {
    const rlm = RLM();
    if (S1.chapter === 19 && S1.step === 0 && rlm && rlm.hasImmortal()) { S1.step = 1; if (write) save(); }
  }
  if (S1.chapter >= 26 && S1.rank === 'outer') S1.rank = 'inner';
  if (S1.chapter > 30) S1.rank = 'core';
  if (ts && ts.sect) syncItemsForSect();
  void rs;
}
load();

// 裝備與親傳稱號屬性加成（青冥劍心佩 + 親傳拜師）
const CMOD = {};
if (Array.isArray(C.modSources)) {
  C.modSources.push(function ch1Mods() {
    for (const k in CMOD) delete CMOD[k];
    if (has('q_sword_heart_jade')) { CMOD.critDmg = 8; CMOD.physAtk = 4; CMOD.spellAtk = 4; }
    const br = S1 && S1.master && BRANCHES[S1.master];
    if (br && br.mods) for (const k in br.mods) CMOD[k] = (CMOD[k] || 0) + br.mods[k];
    return CMOD;
  });
}

// 包裝 townLife.begin：新開局重置 ch1，跳過序章直接從第 19 回展開
{
  const _begin = TL.begin;
  TL.begin = function (isNew, opt) {
    const res = _begin(isNew, opt);
    if (isNew) {
      S1 = blank();
      if (opt && opt.skip) {
        S1.chapter = 19; S1.step = 1; S1.rank = 'outer';
        give('q_jade_pendant', 1); give('q_outer_badge', 1);
      }
      save();
    } else {
      load();
      reconcile(true);
    }
    try { C.recalc && C.recalc(); } catch (e) { /* combat */ }
    try { TL.refreshMarkers && TL.refreshMarkers(); } catch (e) { /* markers */ }
    return res;
  };
}

// =====================================================================================================
// 3. 進度推進與報酬發放
// =====================================================================================================
function reward(o) {
  o = o || {};
  const r = RLM();
  if (o.exp > 0) {
    if (r && r.gain) {
      const g = r.gain(o.exp, 'quest');
      if (g > 0) floatAt(P.x, P.y + 2.4, P.z, '修為 +' + g, '#d9c8ff', 1);
    } else if (C.gainExp) C.gainExp(o.exp);
  }
  if (o.stones > 0) {
    try { if (C.addStones) C.addStones(o.stones); else PL.stones = (PL.stones | 0) + o.stones; } catch (e) { /* */ }
    toast('獲得 靈石 ×' + o.stones);
  }
  if (o.coins > 0 && TL.addCoins) TL.addCoins(o.coins, 'ch1');
  if (o.items) for (const id of o.items) { give(id, 1); toast('獲得 ' + (TL.iname ? TL.iname(id) : id)); }
}
function advance(ch, step, o) {
  o = o || {};
  const prev = S1.chapter;
  S1.chapter = ch; S1.step = step | 0;
  for (const k in S1.counts) S1.counts[k] = 0;
  if (ch >= 26 && S1.rank === 'outer') S1.rank = 'inner';
  if (ch > 30) S1.rank = 'core';
  save();
  try { TL.refreshMarkers && TL.refreshMarkers(); } catch (e) { /* */ }
  if (ch !== prev) {
    XX.emit('ch1Chapter', ch, prev);
    if (!o.quiet && ch <= 30) toast('第 ' + String(ch).padStart(2, '0') + ' 回・' + CH_TITLE[ch]);
  }
  try { XX.save.flush && XX.save.flush(); } catch (e) { /* */ }
}
function start(ch) {
  if (ch === 19 && S1.chapter < 19) {
    S1.rank = 'outer';
    advance(19, RLM() && RLM().hasImmortal() ? 1 : 0, { quiet: true });
    banner('第四卷・外門風波', '第十九回　引氣入體，御劍初飛', 'gold');
  }
}
XX.on('joinSect', () => { try { syncItemsForSect(); start(19); } catch (e) { XX.logErr('ch1.joinSect', e); } });
XX.on('immortal', () => {
  try {
    if (S1.chapter === 19 && S1.step === 0) {
      S1.step = 1; save(); TL.refreshMarkers && TL.refreshMarkers();
      toast('引氣入體已成！御劍飛往東北側「聽濤峰」採取青蓮道心草。');
    }
  } catch (e) { XX.logErr('ch1.immortal', e); }
});
XX.on('breakthrough', (id, ok) => {
  try {
    if (!ok) return;
    if (id === 'T3' && S1.chapter === 27 && S1.step >= 1 && (has('q_sword_seal') >= 1 || S1.flags.seal1)) {
      toast('武道宗師已成，劍意通玄！繼續前進至「劍冢」奪取第二枚古劍印。');
      advance(28, 0);
    }
  } catch (e) { XX.logErr('ch1.breakthrough', e); }
});

// =====================================================================================================
// 4. 第 01–18 回註解（與 85/87 無縫整合）+ 第 19–30 回追蹤器
// =====================================================================================================
function mortalChapter() {
  const m = TL.state ? (TL.state.main | 0) : 0;
  const rs = RL.stage ? RL.stage() : 'none';
  const r = RLM();
  if (m <= 2) return 1;
  if (m === 3) return 2;
  if (m >= 4 && m <= 6) return 3;
  if (m === 7) {
    if (r && (r.state().m.r >= 1 || r.hasImmortal())) return 6;
    if (S1.flags.talkMurong || (r && r.state().N >= 10)) return 5;
    return 4;
  }
  if (m === 8) {
    if (rs === 'forest') {
      if (S1.flags.chenDone) return (r && r.state().xf.xiantian) ? 12 : 11;
      if (S1.flags.chenHelp) return 10;
      if (S1.flags.note) return 9;
      return 7;
    }
    if (rs === 'camp') return 12;
    if (rs === 'climb') {
      const n = RL.clearedCount ? RL.clearedCount() : 0;
      if (n < 3) return 13;
      if (n < 5) return 14;
      if (n < 7) return 15;
      if (n < 9) return 16;
      return 17;
    }
    if (rs === 'plaza') return 18;
  }
  return 18;
}
function annotateQuest(Q, m) {
  const ch = mortalChapter();
  S1.chapter = ch;
  const vol = Math.ceil(ch / 6);
  const tag = '第' + String(ch).padStart(2, '0') + '回・';
  if (Q.title && Q.title.indexOf('第') !== 0) Q.title = '第' + vol + '卷 ' + tag + Q.title;
  if (m === 7 && !S1.flags.talkMurong) Q.text += '\n見聞・臨水客棧前似乎有世家管家在喧嘩（可前往一探）';
  if (m === 8 && RL.stage && RL.stage() === 'forest') {
    if (!S1.flags.note) Q.text += '\n探索・墨潭岸邊似乎有散修遺物（-186, -298）';
    else if (!S1.flags.chenDone) Q.text += '\n獵戶棚・陳老獵在青冥林獵戶棚求援（-226, -258）';
  }
}

const QO = { chapter: 19, title: '', text: '', target: null, hidden: false, progress: null, markerName: '' };
function setTarget(id, x, z, y) {
  if (!QO.target) QO.target = { id: '', x: 0, z: 0, y: 0, h: 2.6 };
  QO.target.id = id; QO.target.x = x; QO.target.z = z; QO.target.y = isFinite(y) ? y : gY(x, z); QO.target.h = 2.6;
}
function quest() {
  const ch = S1.chapter | 0;
  if (ch >= 31) return XX.ch2 && XX.ch2.quest ? XX.ch2.quest() : null;
  if (ch < 19 || ch > 30) return null;
  const vol = Math.ceil(ch / 6);
  QO.chapter = ch; QO.hidden = false; QO.progress = null;
  QO.title = '第' + vol + '卷 第' + String(ch).padStart(2, '0') + '回・' + CH_TITLE[ch];
  QO.markerName = '第' + ch + '回';
  const r = RLM(), rs = r ? r.state() : null;

  if (ch === 19) {
    if (S1.step === 0) {
      QO.text = '前往雲夢大殿東側「洗靈池」，在角色面板（B）・境界完成「引氣入體」';
      setTarget('pool', POS.pool.x, POS.pool.z, 150);
    } else {
      QO.text = '空中連按 Space 御劍飛渡斷雲峽至「聽濤峰」，採集「青蓮道心草」';
      setTarget('pagodaE', POS.pagodaE.x, POS.pagodaE.z, 156);
    }
  } else if (ch === 20) {
    if (S1.step === 0) { QO.text = '至宗門廣場東側向「周執事」報到，領取外門月俸'; setTarget('zhou', POS.zhou.x, POS.zhou.z, 150); }
    else if (S1.step === 1) { QO.text = '至宗門廣場西側結識同門師弟「趙小安」'; setTarget('zhao', POS.zhao.x, POS.zhao.z, 150); }
    else { QO.text = '持外門腰牌前往「藏經塔」，拜見守閣「墨長老」'; setTarget('mo', POS.mo.x, POS.mo.z, 162); }
  } else if (ch === 21) {
    if (S1.step === 0) { QO.text = '向廣場東側「周執事」接取落霞楓谷歷練'; setTarget('zhou', POS.zhou.x, POS.zhou.z, 150); }
    else {
      const c = Math.min(3, has('q_maple_core')), f = Math.min(4, S1.counts.fengyao | 0), fl = S1.flags.flagPulled ? 1 : 0;
      QO.text = '落霞楓谷歷練：熾楓妖核 ' + c + '/3・楓葉妖 ' + f + '/4・落霞亭異狀 ' + fl + '/1';
      if (!fl && c >= 3 && f >= 4) setTarget('flag', POS.flag.x, POS.flag.z, 134);
      else setTarget('maple', POS.maple.x, POS.maple.z, 128);
    }
  } else if (ch === 22) {
    if (S1.step === 0) { QO.text = '回宗門廣場找「趙小安」，商議後山巡查之事'; setTarget('zhao', POS.zhao.x, POS.zhao.z, 150); }
    else if (S1.step === 1) { QO.text = '與趙小安一同前往「後山」巡查異常'; setTarget('north', POS.north.x, POS.north.z, 150); }
    else if (S1.step === 2) {
      const w = Math.min(3, S1.counts.ambushWolf | 0), bp = Math.min(1, S1.counts.ambushBingpo | 0);
      QO.text = '突圍後山伏擊！擊敗精英冰魄（' + bp + '/1）與赤楓狼（' + w + '/3）';
      setTarget('north', POS.north.x, POS.north.z, 150);
    } else {
      QO.text = '火速將負傷的趙小安送回大殿東側，求見醫修「蘇清荷」師姐';
      setTarget('su', POS.su.x, POS.su.z, 150);
    }
  } else if (ch === 23) {
    const lq = Math.min(1, has('lingquan')), sc = Math.min(1, has('q_jiao_scale')), sl = Math.min(1, has('tr_04'));
    if (lq && sc && sl) {
      QO.text = '三味藥引已齊！回大殿東側交給「蘇清荷」救治趙小安';
      setTarget('su', POS.su.x, POS.su.z, 150);
    } else {
      QO.text = '御劍潛入「寒潭」取藥：靈泉水 ' + lq + '/1・寒蛟冰鱗 ' + sc + '/1・千年雪蓮 ' + sl + '/1';
      if (!lq) setTarget('coldSpring', POS.coldSpring.x, POS.coldSpring.z, 3);
      else setTarget('coldPool', POS.coldPool.x, POS.coldPool.z, 2);
    }
  } else if (ch === 24) {
    QO.text = '前往雲夢大殿前，向「玄松長老」呈報蝕靈陣旗與韓厲罪證';
    setTarget('elderSect', POS.elderSect.x, POS.elderSect.z, 150);
  } else if (ch === 25) {
    if (S1.step === 0) { QO.text = '內門大比初戰：於廣場大殿前找「玄松長老」登台迎戰陸景行'; setTarget('elderSect', POS.elderSect.x, POS.elderSect.z, 150); }
    else { QO.text = '內門大比準決賽：向「玄松長老」請戰，與慕容凌霄宿命再戰'; setTarget('elderSect', POS.elderSect.x, POS.elderSect.z, 150); }
  } else if (ch === 26) {
    if (S1.step === 0) { QO.text = '內門大比決賽：與比武台旁的「林岫」師姐全力一戰'; setTarget('linSect', POS.linSect.x, POS.linSect.z, 150); }
    else { QO.text = '戰勝林岫！於比武台旁拜見「玄霜仙子」，受封內門弟子並接下親傳試煉'; setTarget('linSect', POS.linSect.x, POS.linSect.z, 150); }
  } else if (ch === 27) {
    const sg = has('q_sword_seal') >= 1 || !!S1.flags.seal1;
    const fr = Math.min(3, has('q_sword_seal_frag'));
    const zs = !!(rs && rs.m.r >= 3);
    if (!sg) {
      QO.text = '踏入「劍冢古道」，擊敗劍傀收集斷劍殘印（' + fr + '/3）合成第一枚古劍印';
      setTarget('swordRoad', POS.swordRoad.x, POS.swordRoad.z, 160);
    } else if (!zs) {
      QO.text = '於「萬劍碑」參悟武道真意，並在角色面板（B）突破至「武道宗師」（T3）';
      setTarget('wjb', POS.wjb.x, POS.wjb.z, 152);
    } else {
      QO.text = '宗師已成！前往萬劍碑或劍冢古道觸發前行';
      setTarget('wjb', POS.wjb.x, POS.wjb.z, 152);
    }
  } else if (ch === 28) {
    if (S1.step === 0) {
      QO.text = '進入「劍冢」，擊敗精英「守墓石傀」奪取第二枚鎮魂古劍印';
      setTarget('altar', POS.altar.x, POS.altar.z, 180);
    } else {
      QO.text = '阻止劍冢祭壇的魔門邪陣！擊敗叛徒韓厲與幽冥血魔殿「黑袍影使」';
      setTarget('altar', POS.altar.x, POS.altar.z, 180);
    }
  } else if (ch === 29) {
    QO.text = '迎戰並淨化三階段劍冢之主「殘劍靈尊」，奪取第三枚古劍印';
    setTarget('altar', POS.altar.x, POS.altar.z, 180);
  } else if (ch === 30) {
    QO.text = '御劍直上主峰之巔「摘星樓」，呈上三枚古劍印並選擇親傳師尊';
    setTarget('tower', POS.tower.x, POS.tower.z, 228);
  }
  return QO;
}

// =====================================================================================================
// 5. 對白建構（XX.ui.talk）
// =====================================================================================================
function dlg(seal, name, title, text, choices) { return { id: 'ch1', seal, name, title, text, choices: choices || [] }; }
const chc = (label, act, o) => Object.assign({ label, act }, o || {});
function talk(d) { try { if (d) XX.ui.talk(d); } catch (e) { XX.logErr('ch1.talk', e); } }

// --- Ch 5: 慕容管家 ---
function murongDlg() {
  if (!S1.flags.talkMurong) { S1.flags.talkMurong = 1; save(); }
  return dlg('慕', '慕容福', '慕容世家・管家',
    '讓開讓開！沒長眼睛麼？我家少主慕容凌霄早已半步先天，此番上雲夢宗不過是走個過場。\n你這身粗布衣服也想去擠千級天梯？省省吧，連給少主提鞋的資格都沒有！',
    [chc('冷靜退步，暗記於心', () => { toast('記下了「慕容凌霄」這個名字……'); return null; }, { pri: true })]);
}

// --- Ch 9–10: 陳老獵 ---
function chenDlg() {
  if (S1.flags.chenDone) {
    return dlg('陳', '陳老獵', '山林老獵', '多虧少俠斬除暴走的山君，這片林子總算太平些了。往前穿過鷹嘴脊便是溪西林，一路保重！', [chc('保重', () => null, { pri: true })]);
  }
  if (S1.flags.shanjunKilled) {
    S1.flags.chenDone = 1; S1.flags.chenHelp = 1; save();
    reward({ coins: 100, exp: 350 });
    return dlg('陳', '陳老獵', '山林老獵', '你當真把那頭發狂的白額山君給宰了？！老漢活了半輩子，沒見過這等好身手！\n這些碎錢權當謝禮，再往西北過了「鷹嘴脊」就是溪畔石龕，壁上有前人刻紋，你定要去看看。', [chc('多謝老伯指引', () => null, { pri: true })]);
  }
  if (!S1.flags.chenHelp) {
    const hasH = has('treeHeart') > 0;
    return dlg('陳', '陳老獵', '山林老獵',
      '咳咳……少俠小心，虎嘯岩那頭白額山君前兩日不知受了什麼黑紅煞氣刺激，雙目赤紅、見人就撲！\n老漢被古木精圍困才躲進這棚子。若你有「古木心」，借老漢壓一壓傷勢，我這就告訴你進虎嘯岩的脈門。',
      [
        chc('遞上古木心', () => {
          if (!take('treeHeart', 1)) return dlg('陳', '陳老獵', '山林老獵', '你身上還沒帶古木心……古林深處或溪西林的「古木精」身上就有。');
          S1.flags.chenHelp = 1; save();
          reward({ coins: 60, exp: 250, items: ['pill_12'] });
          return dlg('陳', '陳老獵', '山林老獵', '好藥性！老漢這條命保住了。虎嘯岩就在西邊高坡，山君半血時會召灰狼助陣，千萬留神！', [chc('我去會會它', () => null, { pri: true })]);
        }, { pri: hasH, disabled: !hasH, note: hasH ? '持有 ' + has('treeHeart') : '需古木心 ×1', reason: '需古木心 ×1' }),
        chc('我先去探探路', () => { S1.flags.chenHelp = 1; save(); return null; })
      ]);
  }
  return dlg('陳', '陳老獵', '山林老獵', '白額山君就在西邊的「虎嘯岩」（-284, -246），小心它的虎嘯與撲擊！', [chc('明白', () => null, { pri: true })]);
}

// --- Ch 20–24: 宗門外門人物 ---
function zhouDlg() {
  const ch = S1.chapter;
  if (ch === 20 && S1.step === 0) {
    S1.step = 1; save(); TL.refreshMarkers && TL.refreshMarkers();
    reward({ stones: 30, exp: 600 });
    return dlg('周', '周執事', '外門庶務執事',
      '新入門的沈家子？外門木質腰牌拿好，這是你本月月俸三十靈石。\n廣場西側那位趙小安與你同屆，人實誠，你可以多照應；倒是「韓厲」那廝攀附世家，少去惹他。',
      [chc('謝周執事', () => null, { pri: true })]);
  }
  if (ch === 21 && S1.step === 0) {
    S1.step = 1; save(); TL.refreshMarkers && TL.refreshMarkers();
    return dlg('周', '周執事', '外門庶務執事',
      '剛好有件外門差事：近來「落霞楓谷」妖氣躁動，赤楓狼頻頻傷人。\n你去取三枚「熾楓妖核」、清剿四隻「楓葉妖」，順道去「落霞亭」瞧瞧有沒有異狀。',
      [chc('領命前往', () => null, { pri: true })]);
  }
  if (ch === 21 && S1.step === 1) {
    const c = has('q_maple_core'), f = S1.counts.fengyao | 0, fl = S1.flags.flagPulled;
    return dlg('周', '周執事', '外門庶務執事',
      '落霞楓谷進度：\n・熾楓妖核：' + Math.min(3, c) + '/3\n・楓葉妖：' + Math.min(4, f) + '/4\n・落霞亭異狀：' + (fl ? '已查明（蝕靈陣旗）' : '未查探'),
      [chc('這便去辦', () => null, { pri: true })]);
  }
  return dlg('周', '周執事', '外門庶務執事', '外門規矩森嚴，修行與差事不可偏廢。', [chc('明白', () => null, { pri: true })]);
}

function zhaoDlg() {
  const ch = S1.chapter;
  if (ch === 20 && S1.step === 1) {
    S1.step = 2; save(); TL.refreshMarkers && TL.refreshMarkers();
    return dlg('趙', '趙小安', '外門師弟',
      '沈師兄！我也是寒門出身，方才韓厲帶人來收「孝敬」，幸好看到周執事過來才散開。\n對了，聽說「藏經塔」（西北高台）的墨長老博古通今，你腰間那塊玉佩，或許他認得來歷！',
      [chc('謝師弟提醒，我去藏經塔看看', () => null, { pri: true })]);
  }
  if (ch === 22 && S1.step === 0) {
    S1.step = 1; save(); TL.refreshMarkers && TL.refreshMarkers();
    return dlg('趙', '趙小安', '外門師弟',
      '師兄！方才韓厲傳話說周執事命你我一同去「後山」清點靈植。我總覺得他眼神不對，可師命難違，我陪你走一趟！',
      [chc('小心為上，同行前往後山', () => null, { pri: true })]);
  }
  if (ch >= 24) {
    return dlg('趙', '趙小安', '外門師弟', '師兄救命之恩，小安沒齒難忘！這屆內門大比，我一定在台下為你吶喊助威！', [chc('一同精進', () => null, { pri: true })]);
  }
  return dlg('趙', '趙小安', '外門師弟', '外門弟子雖苦，總比在凡塵任人欺凌強百倍。', [chc('說得是', () => null, { pri: true })]);
}

function moDlg() {
  const ch = S1.chapter;
  if (ch === 20 && S1.step === 2) {
    reward({ exp: 1600 });
    advance(21, 0);
    return dlg('墨', '墨長老', '藏經塔守閣長老',
      '（墨長老目光凝在你腰間的無名青玉殘佩上，茶盞險些落地）\n這古劍紋……竟是百年前鎮守劍冢那對夫婦的「雙劍玉」！小子，此事萬萬不可聲張——如今先回廣場找「周執事」領歷練，磨礪自身才是正道！',
      [chc('晚輩謹記', () => null, { pri: true })]);
  }
  if (ch >= 28) {
    return dlg('墨', '墨長老', '藏經塔守閣長老', '劍冢乃宗門重地，若見黑紅煞氣，多半與幽冥血魔殿脫不了干係。保重！', [chc('多謝長老', () => null, { pri: true })]);
  }
  return dlg('墨', '墨長老', '藏經塔守閣長老', '書架三層灰，唯有劍心不染塵。沒事別吵老頭子打盹。', [chc('打擾了', () => null, { pri: true })]);
}

function suDlg() {
  const ch = S1.chapter;
  if (ch === 22 && S1.step === 3) {
    reward({ exp: 3800, stones: 50 });
    advance(23, 0);
    return dlg('蘇', '蘇清荷', '丹房外門師姐',
      '（蘇清荷連忙替趙小安封住心脈）好狠的「幽冥蝕心火」！這是魔門毒煞，幸虧你及時送回。\n要拔毒火，必須三味極寒之物：\n1. 寒潭岸邊「靈泉水」×1\n2. 寒潭蛟身上的「寒蛟冰鱗」×1\n3. 寒潭精英冰魄所孕「天山千年雪蓮」×1\n寒潭在百五十米深坑底，只有「御劍」方能下去，拜託你了！',
      [chc('我這就御劍下寒潭', () => null, { pri: true })]);
  }
  if (ch === 23) {
    const ok = has('lingquan') >= 1 && has('q_jiao_scale') >= 1 && has('tr_04') >= 1;
    if (ok) {
      take('lingquan', 1); take('q_jiao_scale', 1); take('tr_04', 1);
      reward({ exp: 4600, stones: 60 });
      advance(24, 0);
      return dlg('蘇', '蘇清荷', '丹房外門師姐',
        '太好了！三味極寒靈藥齊備——寒毒已散，趙師弟性命無憂。\n我寫好毒理驗單，你快拿著落霞亭拔來的「蝕靈陣旗」，去大殿前呈報「玄松長老」！',
        [chc('多謝蘇師姐', () => null, { pri: true })]);
    }
    return dlg('蘇', '蘇清荷', '丹房外門師姐',
      '藥引尚未齊全（需御劍潛入「寒潭」取得）：\n・靈泉水：' + Math.min(1, has('lingquan')) + '/1\n・寒蛟冰鱗：' + Math.min(1, has('q_jiao_scale')) + '/1\n・天山千年雪蓮：' + Math.min(1, has('tr_04')) + '/1',
      [chc('我這就去尋', () => null, { pri: true })]);
  }
  return dlg('蘇', '蘇清荷', '丹房外門師姐', '趙師弟已無大礙，師弟可專心準備內門大比了。', [chc('是', () => null, { pri: true })]);
}

// --- Ch 24–26: 玄松長老 / 林岫 / 玄霜仙子 ---
const RIVAL_DEFS = {
  lu: { name: '陸景行', title: '內門大比・種子選手', p: 12.5, kit: 'jn', look: 'man,young,blue,topknot,sword', ch: '沈師弟，能入四強已是難得，且接我排雲掌！', yl: '好底子……這場我輸得心服。', block: true, win: '還要再磨練啊。' },
  murong2: { name: '慕容凌霄', title: '慕容世家・煉氣宿敵', p: 13.5, kit: 'sw', look: 'man,young,white,gold,topknot,sword', named: true, ch: '天梯一敗我銘記在心。如今同入煉氣，再分高下！', taunt: '我慕容家絕學，可不止於此！', yl: '……痛快！韓厲勾結外敵絕非我意，他日若遇魔修，我與你並肩！', block: true, win: '這一次，是我贏了。' },
  lin2: { name: '林岫', title: '外門執劍・大比魁首', p: 14.2, kit: 'sw', look: 'woman,young,white,topknot,sword', named: true, ch: '這一次我不留手了——讓玄霜峰主看看你的劍！', taunt: '清霜劍意，凝！', yl: '……好劍！內門魁首，實至名歸。', block: true, win: '再接我一劍試試。' },
  hanli: { name: '韓厲', title: '叛逃外門師兄', p: 14.0, kit: 'mu', look: 'man,black,headband,daggers2', ch: '多管閒事的泥腿子！正好把你的命留在劍冢餵陣！', yl: '饒命……密令在這兒，別殺我……', win: '蠢貨！' },
  shadow: { name: '黑袍影使（沈墨）', title: '幽冥血魔殿暗樁', p: 15.8, kit: 'mu', look: 'man,black,mask,sword', named: true, ch: '區區煉氣小輩，也敢壞我幽冥大事？', taunt: '等等……你腰間那塊玉佩——你是那對鎮劍夫婦的遺孤？！', yl: '罷了！就讓暴走的劍尊替我收你的命——我們第二章再會！', block: true, win: '不堪一擊。' }
};

function startMatch(who) {
  if (who === 'lu') {
    RL.startCustomRing(RIVAL_DEFS.lu, {
      banner: '內門大比・初戰', hpK: 1.9, atkK: .85,
      onWin() {
        S1.step = 1; save(); TL.refreshMarkers && TL.refreshMarkers();
        reward({ exp: 2600, stones: 60 });
        toast('晉級準決賽！再與玄松長老交談迎戰慕容凌霄。');
      }
    });
  } else if (who === 'murong2') {
    RL.startCustomRing(RIVAL_DEFS.murong2, {
      banner: '內門大比・宿命再戰', hpK: 2.2, atkK: .95,
      onWin() {
        reward({ exp: 3200, stones: 90 });
        advance(26, 0);
        toast('慕容凌霄：「他日若遇邪修，我與你並肩。」決賽將戰林岫！');
      }
    });
  } else if (who === 'lin2') {
    RL.startCustomRing(RIVAL_DEFS.lin2, {
      banner: '內門大比・決戰執劍', hpK: 2.3, atkK: 1.0,
      onWin() {
        S1.step = 1; save(); TL.refreshMarkers && TL.refreshMarkers();
        reward({ exp: 3000, stones: 80 });
        toast('決戰獲勝！請與比武台旁的「玄霜仙子」對話受封內門。');
      }
    });
  }
}

function elderSectDlg() {
  const ch = S1.chapter;
  if (ch === 24) {
    if (has('q_corrupt_flag')) take('q_corrupt_flag', 1);
    reward({ exp: 4000, stones: 100, items: ['pill_14'] });
    advance(25, 0);
    return dlg('松', '玄松長老', '雲夢外門長老',
      '（玄松長老看罷蝕靈陣旗，神色驟冷）果然是幽冥血魔殿的邪陣！方才派人去拿韓厲，那逆徒竟捏碎血符遁往後山禁地……\n全宗已進入戒備。三日後「內門晉升大比」照常舉行，本屆魁首將獲資格參與「親傳試煉」！你且上比武台一試。',
      [chc('弟子定當竭力！', () => null, { pri: true })]);
  }
  if (ch === 25) {
    if (S1.step === 0) {
      return dlg('松', '玄松長老', '雲夢外門長老', '內門大比首輪，你的對手是種子選手「陸景行」。準備好了麼？',
        [chc('登台迎戰陸景行', () => { startMatch('lu'); return null; }, { pri: true }), chc('再調息片刻', () => null)]);
    }
    return dlg('松', '玄松長老', '雲夢外門長老', '準決賽對手是「慕容凌霄」。他已引氣入體，劍勢更勝天梯之時，小心應對！',
      [chc('登台迎戰慕容凌霄', () => { startMatch('murong2'); return null; }, { pri: true }), chc('再調息片刻', () => null)]);
  }
  return dlg('松', '玄松長老', '雲夢外門長老', '既入仙門，切記道心澄明。', [chc('謹遵長老教誨', () => null, { pri: true })]);
}

function linSectDlg() {
  const ch = S1.chapter;
  if (ch === 26 && S1.step === 0) {
    return dlg('岫', '林岫', '雲夢執劍師姐',
      '沒想到這麼快便在決賽遇上了。玄霜峰主就在旁觀戰——這一次，我可不會再像入門選拔時那樣留手了！',
      [chc('請師姐全力賜教！', () => { startMatch('lin2'); return null; }, { pri: true }), chc('稍候再戰', () => null)]);
  }
  if (ch >= 27) {
    return dlg('岫', '林岫', '雲夢內門師姐', '劍冢古道劍煞甚重，萬劍碑前正好參悟武道真意。師弟務必平安歸來。', [chc('多謝師姐', () => null, { pri: true })]);
  }
  return dlg('岫', '林岫', '雲夢執劍師姐', '勤練劍心，比武台上自然見分曉。', [chc('是', () => null, { pri: true })]);
}

function xuanshuangRingDlg() {
  const ch = S1.chapter;
  if (ch === 26 && S1.step === 1) {
    S1.rank = 'inner';
    reward({ exp: 3800, stones: 100, items: ['eq_wp_06', 'eq_rb_06'] });
    if (TL.equip) { TL.equip('blade', 'eq_wp_06'); TL.equip('robe', 'eq_rb_06'); }
    banner('晉升・雲夢內門弟子', '獲賜 青竹蜂雲靈劍・青雲鶴氅法衣', 'gold');
    advance(27, 0);
    return dlg('霜', '玄霜仙子', '劍峰峰主',
      '劍意不浮，根基紮實。自今日起，你便是「雲夢內門弟子」，這柄青竹蜂雲靈劍與鶴氅法衣賜你防身。\n然而想成為我宗「親傳弟子」，還須隻身入「劍冢」，取回三枚「鎮魂古劍印」。去吧，古道在東山之陰。',
      [chc('弟子領命！', () => null, { pri: true })]);
  }
  return dlg('霜', '玄霜仙子', '劍峰峰主', '劍冢不殺有心人，只斬心志不堅者。', [chc('謹記在心', () => null, { pri: true })]);
}

// --- Ch 30: 摘星樓親傳拜師 ---
function chooseMaster(bid) {
  const B = BRANCHES[bid]; if (!B) return null;
  S1.master = bid; S1.rank = 'core';
  if (has('q_sword_seal')) take('q_sword_seal', has('q_sword_seal'));
  if (has('q_secret_order')) take('q_secret_order', has('q_secret_order'));
  reward({ exp: 12000, stones: 300, items: ['q_core_token', 'q_master_scroll'] });
  advance(31, 0, { quiet: true });
  try { C.recalc && C.recalc(); } catch (e) { /* */ }
  const nm = (PL && PL.name) || '沈家子';
  const cards = ['劍冢定印　魔影退散', nm + '　拜入' + B.name + '門下', '自今日起　為雲夢內門親傳弟子', '第一章《雲夢問道》・完'];
  const doneFx = () => {
    try { FX.pillar && FX.pillar({ follow: P, r: 1.8, h: 18, element: 'holy_zen', dur: 3 }); FX.petals && FX.petals(P.x, P.y + 1, P.z, 60); } catch (e) { /* */ }
    banner(B.title, B.desc, 'gold');
    XX.emit('ch1Rank', 'core', bid);
    XX.emit('ch1Done', bid);
    setTimeout(() => toast('第二章線索：欲追查幽冥血魔殿與父母下落，須突破至「築基期」'), 3200);
  };
  try { if (XX.ui.cards) XX.ui.cards(cards, doneFx); else doneFx(); } catch (e) { doneFx(); }
  return null;
}

function towerMasterDlg(who) {
  if (S1.chapter > 30) {
    const B = BRANCHES[S1.master] || BRANCHES.branch_yunlan;
    return dlg('星', B.name, B.title, '好好鞏固煉氣修為與宗師武意。待築基機緣一到，為師便允你下山追查幽冥血魔殿。', [chc('弟子明白', () => null, { pri: true })]);
  }
  if (S1.chapter !== 30) {
    return dlg('嵐', '雲嵐真人', '雲夢宗主', '此處乃主峰之巔摘星樓。先把劍冢試煉完成再來見我吧。', [chc('是', () => null, { pri: true })]);
  }
  const intro = who === 'chiyang'
    ? '哈哈！好小子，三枚鎮魂古劍印竟全數帶回，還揪出了韓厲與血魔殿密令！來我丹器峰吧！'
    : who === 'xuanshuang'
      ? '三枚古劍印與青冥劍心佩……你竟能淨化殘劍靈尊。入我劍峰，我親自傳你無上劍道。'
      : '三枚鎮魂古劍印、血魔密令，還有淨化後的青冥劍心佩……這對鎮劍夫婦果然留了一個好傳人。\n三位峰主難得同時動念收徒。你可願擇一拜入座下，受封「雲夢內門親傳弟子」？';
  return dlg('嵐', '摘星封位', '三峰競徒', intro, [
    chc('拜師「雲嵐真人」（雲夢首座親傳）', () => chooseMaster('branch_yunlan'), { pri: true, note: BRANCHES.branch_yunlan.desc }),
    chc('拜師「玄霜仙子」（劍峰執劍親傳）', () => chooseMaster('branch_xuanshuang'), { note: BRANCHES.branch_xuanshuang.desc }),
    chc('拜師「赤陽長老」（丹器峰真傳）', () => chooseMaster('branch_chiyang'), { note: BRANCHES.branch_chiyang.desc }),
    chc('再思量片刻', () => null)
  ]);
}

// =====================================================================================================
// 6. 靜態劇情 NPC 與互動點管理
// =====================================================================================================
const NPCS = [
  { id: 'murongSteward', name: '慕容管家', label: '交談・慕容管家', x: POS.murong.x, z: POS.murong.z, yaw: POS.murong.yaw, look: 'man,old,indigo,cap',
    want: () => !(TL.joined && TL.joined()) && hyp(P.x - POS.murong.x, P.z - POS.murong.z) < 90,
    act: () => talk(murongDlg()) },
  { id: 'hunterChen', name: '陳老獵', label: '交談・陳老獵', x: POS.chen.x, z: POS.chen.z, yaw: POS.chen.yaw, look: 'man,old,patched,beard',
    want: () => hyp(P.x - POS.chen.x, P.z - POS.chen.z) < 95,
    act: () => talk(chenDlg()) },
  { id: 'stewardZhou', name: '周執事', label: '交談・周執事', x: POS.zhou.x, z: POS.zhou.z, yaw: POS.zhou.yaw, look: 'man,grey,topknot,robe',
    want: () => !!(TL.joined && TL.joined()) && hyp(P.x - POS.zhou.x, P.z - POS.zhou.z) < 110,
    act: () => talk(zhouDlg()) },
  { id: 'zhaoXiaoan', name: '趙小安', label: '交談・趙小安', x: POS.zhao.x, z: POS.zhao.z, yaw: POS.zhao.yaw, look: 'boy,young,white,headband',
    want: () => !!(TL.joined && TL.joined()) && !(S1.chapter === 22 && S1.step >= 1 && S1.step <= 3) && hyp(P.x - POS.zhao.x, P.z - POS.zhao.z) < 110,
    act: () => talk(zhaoDlg()) },
  { id: 'suQinghe', name: '蘇清荷', label: '交談・蘇清荷', x: POS.su.x, z: POS.su.z, yaw: POS.su.yaw, look: 'woman,young,teal,topknot',
    want: () => !!(TL.joined && TL.joined()) && hyp(P.x - POS.su.x, P.z - POS.su.z) < 110,
    act: () => talk(suDlg()) },
  { id: 'elderMo', name: '墨長老', label: '交談・墨長老', x: POS.mo.x, z: POS.mo.z, yaw: POS.mo.yaw, look: 'man,old,black,staff',
    want: () => !!(TL.joined && TL.joined()) && hyp(P.x - POS.mo.x, P.z - POS.mo.z) < 110,
    act: () => talk(moDlg()) },
  { id: 'elderSect', name: '玄松長老', label: '交談・玄松長老', x: POS.elderSect.x, z: POS.elderSect.z, yaw: POS.elderSect.yaw, look: 'man,old,grey,topknot',
    want: () => RL.stage && RL.stage() === 'done' && hyp(P.x - POS.elderSect.x, P.z - POS.elderSect.z) < 110,
    act: () => talk(elderSectDlg()) },
  { id: 'linSect', name: '林岫', label: '交談・林岫', x: POS.linSect.x, z: POS.linSect.z, yaw: POS.linSect.yaw, look: 'woman,young,white,topknot,sword',
    want: () => RL.stage && RL.stage() === 'done' && !(RL.duel && RL.duel()) && hyp(P.x - POS.linSect.x, P.z - POS.linSect.z) < 110,
    act: () => talk(linSectDlg()) },
  { id: 'yunSect', name: '雲裳', label: '交談・雲裳', x: POS.yunSect.x, z: POS.yunSect.z, yaw: POS.yunSect.yaw, look: 'woman,young,sect',
    want: () => RL.stage && RL.stage() === 'done' && hyp(P.x - POS.yunSect.x, P.z - POS.yunSect.z) < 110,
    act: () => talk(dlg('雲', '雲裳', '接引弟子', '外門與內門皆有各脈執事照料。若有空，不妨御劍四處走走，雲夢仙山處處皆是靈景。', [chc('明白', () => null, { pri: true })])) },
  { id: 'ringXuanshuang', name: '玄霜仙子', label: '拜見・玄霜仙子', x: POS.linSect.x - 1.5, z: POS.linSect.z + 3.2, yaw: -PI / 2, look: 'woman,white,silver,sword',
    want: () => S1.chapter === 26 && hyp(P.x - POS.linSect.x, P.z - POS.linSect.z) < 110,
    act: () => talk(xuanshuangRingDlg()) },
  { id: 'masterYunlan', name: '雲嵐真人', label: '呈印拜師・雲嵐真人', x: POS.yunlan.x, z: POS.yunlan.z, yaw: POS.yunlan.yaw, look: 'man,old,white,gold,topknot',
    want: () => !!(TL.joined && TL.joined()) && hyp(P.x - POS.tower.x, P.z - POS.tower.z) < 95,
    act: () => talk(towerMasterDlg('yunlan')) },
  { id: 'masterXuanshuang', name: '玄霜仙子', label: '交談・玄霜仙子', x: POS.xuanshuang.x, z: POS.xuanshuang.z, yaw: POS.xuanshuang.yaw, look: 'woman,white,silver,sword',
    want: () => !!(TL.joined && TL.joined()) && hyp(P.x - POS.tower.x, P.z - POS.tower.z) < 95,
    act: () => talk(towerMasterDlg('xuanshuang')) },
  { id: 'masterChiyang', name: '赤陽長老', label: '交談・赤陽長老', x: POS.chiyang.x, z: POS.chiyang.z, yaw: POS.chiyang.yaw, look: 'man,big,red,sword',
    want: () => !!(TL.joined && TL.joined()) && hyp(P.x - POS.tower.x, P.z - POS.tower.z) < 95,
    act: () => talk(towerMasterDlg('chiyang')) }
];

const INTS = [];
function initInteractables() {
  const pfx = XX.playerFx; if (!pfx || !pfx.addInteractable || INTS.length) return;
  for (const n of NPCS) {
    n.y = gY(n.x, n.z);
    n.it = { id: 'ch1_' + n.id, x: n.x, y: n.y, z: n.z, r: 3.0, prio: 1.4, off: true, label: n.label, onInteract: n.act };
    INTS.push(pfx.addInteractable(n.it));
  }
  // 1) Ch 8: 破損的散修手札（墨潭岸邊）
  const itNote = { id: 'ch1_note', x: POS.note.x, y: gY(POS.note.x, POS.note.z), z: POS.note.z, r: 2.5, prio: .8, off: true, label: '拾取・破損的散修手札',
    onInteract() {
      if (S1.flags.note) return;
      S1.flags.note = 1; give('q_rogue_note', 1); save(); itNote.off = true;
      banner('散修手札', '「黑紅劍氣墜入深林，山君雙目赤紅……」', 'gold');
      toast('獲得 破損的散修手札');
    } };
  INTS.push(pfx.addInteractable(itNote));

  // 2) Ch 21: 蝕靈陣旗（落霞亭石階旁）
  const itFlag = { id: 'ch1_flag', x: POS.flag.x, y: gY(POS.flag.x, POS.flag.z), z: POS.flag.z, r: 2.8, prio: 1.2, off: true, label: '拔除・蝕靈陣旗',
    onInteract() {
      if (S1.chapter !== 21 || S1.flags.flagPulled) return;
      S1.flags.flagPulled = 1; give('q_corrupt_flag', 1); save(); itFlag.off = true;
      try { FX.burst && FX.burst(POS.flag.x, gY(POS.flag.x, POS.flag.z) + .6, POS.flag.z, 2.2, 'poison_yin', 1); } catch (e) { /* */ }
      toast('拔除蝕靈陣旗！');
      checkCh21Done();
    } };
  INTS.push(pfx.addInteractable(itFlag));

  // 3) Ch 23: 寒潭岸邊靈泉水
  const itSpring = { id: 'ch1_cold_spring', x: POS.coldSpring.x, y: gY(POS.coldSpring.x, POS.coldSpring.z), z: POS.coldSpring.z, r: 3.0, prio: 1.1, off: true, label: '汲取・寒潭靈泉水',
    onInteract() {
      if (S1.chapter !== 23 || has('lingquan') >= 1) return;
      give('lingquan', 1); itSpring.off = true;
      toast('汲取了一瓶 靈泉水');
      TL.refreshMarkers && TL.refreshMarkers();
    } };
  INTS.push(pfx.addInteractable(itSpring));

  // 4) Ch 27: 萬劍碑劍意共鳴（助玩家達成熟練／破宗師）
  const itWjb = { id: 'ch1_wjb_res', x: POS.wjb.x, y: gY(POS.wjb.x, POS.wjb.z), z: POS.wjb.z, r: 3.8, prio: 1.3, off: true, label: '劍印共鳴・萬劍碑',
    onInteract() {
      const r = RLM(); if (!r || S1.chapter !== 27) return;
      const rs = r.state();
      if (!S1.flags.wjbBoost) {
        S1.flags.wjbBoost = 1;
        const wt = r.weaponType ? r.weaponType() : 'sword';
        if ((rs.prof[wt] || 0) < 500) r.addProf(wt, 500 - (rs.prof[wt] || 0));
        if (rs.qh < 100) rs.qh = 100;
        if (rs.yh < 100) rs.yh = 100;
        if (!has('pill_03')) give('pill_03', 1);
        r.save(true); save();
        try { FX.pillar && FX.pillar({ x: POS.wjb.x, z: POS.wjb.z, y: gY(POS.wjb.x, POS.wjb.z), r: 1.4, h: 12, element: 'metal', dur: 2.4 }); } catch (e) { /* */ }
        toast('古劍印與萬劍碑共鳴！氣海凝液、兵法豁然貫通，並感應到宗師意境破障丹之機緣！');
        toast('先以「觀想・萬劍碑」悟得真意，再到角色面板（B）突破「武道宗師」（T3）！');
      } else if (rs.m.r >= 3) {
        toast('武道宗師已成！前赴劍冢！');
        advance(28, 0);
      } else {
        toast('請先「觀想・萬劍碑」悟得真意，再打開角色面板（B）突破「武道宗師」（T3）！');
      }
    } };
  INTS.push(pfx.addInteractable(itWjb));

  // 5) Ch 28/29 劍冢祭壇互動（觸發韓厲/影使，或在殘劍靈尊處於冷卻時立即喚醒）
  const itAltar = { id: 'ch1_altar', x: POS.altar.x, y: gY(POS.altar.x, POS.altar.z), z: POS.altar.z, r: 4.5, prio: 1.2, off: true,
    label: () => S1.chapter === 28 && S1.step === 1 ? '阻止魔陣・祭壇' : '喚醒劍意・劍冢祭壇',
    onInteract() {
      if (S1.chapter === 28 && S1.step === 1) triggerCh28Duel();
      else if (S1.chapter === 29) ensureCanjian();
    } };
  INTS.push(pfx.addInteractable(itAltar));

  NPCS._extra = { itNote, itFlag, itSpring, itWjb, itAltar };
}

function syncNpcsAndProps(dt) {
  const mkFig = RL._int && RL._int.mkFig, rmFig = RL._int && RL._int.rmFig;
  for (const n of NPCS) {
    const want = !!n.want();
    if (n.it) n.it.off = !want;
    if (want && !n.fig && mkFig) {
      n.y = gY(n.x, n.z);
      n.fig = mkFig({ look: n.look, x: n.x, y: n.y, z: n.z, yaw: n.yaw, who: n.name, name: n.name });
      if (n.it) n.it.y = n.y;
    } else if (!want && n.fig && rmFig) {
      rmFig(n.fig); n.fig = null;
    } else if (n.fig) {
      const d = hyp(P.x - n.x, P.z - n.z);
      if (d < 6) n.fig.yaw = Math.atan2(P.x - n.x, P.z - n.z);
      else n.fig.yaw = n.yaw;
    }
  }
  const ex = NPCS._extra;
  if (ex) {
    ex.itNote.off = !!S1.flags.note || !(TL.state && !TL.state.sect && TL.state.main >= 8);
    ex.itFlag.off = S1.chapter !== 21 || S1.step !== 1 || !!S1.flags.flagPulled;
    ex.itSpring.off = S1.chapter !== 23 || has('lingquan') >= 1;
    ex.itWjb.off = S1.chapter !== 27 || S1.step !== 1;
    ex.itAltar.off = !((S1.chapter === 28 && S1.step === 1 && !(RL.duel && RL.duel())) || (S1.chapter === 29 && !(XX.enemySys && XX.enemySys.boss)));
  }
  void dt;
}

// =====================================================================================================
// 7. 野外怪物擊殺、採集、伏擊與劇情戰觸發
// =====================================================================================================
function checkCh21Done() {
  if (S1.chapter !== 21 || S1.step !== 1) return;
  if (has('q_maple_core') >= 3 && (S1.counts.fengyao | 0) >= 4 && S1.flags.flagPulled) {
    reward({ exp: 3200, stones: 40, items: ['pill_14'] });
    advance(22, 0);
    toast('落霞楓谷歷練完成！回宗門找「趙小安」商議。');
  }
}

function triggerCh22Ambush() {
  if (S1.chapter !== 22 || S1.step !== 1) return;
  S1.step = 2; save(); TL.refreshMarkers && TL.refreshMarkers();
  banner('後山暗算・幽冥毒煙', '韓厲設伏！擊退精英冰魄與赤楓狼', 'gold');
  const ES = XX.enemySys;
  if (ES && ES.spawn) {
    try {
      ES.spawn('bingpo', POS.north.x + 5, POS.north.z + 5, { lv: 11.5, elite: true, zone: 'north' });
      for (let i = 0; i < 3; i++) ES.spawn('chilang', POS.north.x - 5 + i * 4, POS.north.z - 5, { lv: 10, zone: 'north' });
    } catch (e) { XX.logErr('ch1.ambush', e); }
  }
}

function ensureColdPoolTargets() {
  const ES = XX.enemySys; if (!ES || !ES.list || !ES.spawn) return;
  let hasElBp = false, hasHj = false;
  for (const e of ES.list) {
    if (!e || !e.alive) continue;
    if (e.type === 'bingpo' && e.elite && e.zone === 'coldPool') hasElBp = true;
    if (e.type === 'hanjiao' && e.zone === 'coldPool') hasHj = true;
  }
  if (!hasElBp && has('tr_04') < 1) {
    try { ES.spawn('bingpo', POS.coldPool.x + 7, POS.coldPool.z - 5, { lv: 12, elite: true, zone: 'coldPool' }); } catch (e) { /* */ }
  }
  if (!hasHj && has('q_jiao_scale') < 1) {
    try { ES.spawn('hanjiao', POS.coldPool.x - 6, POS.coldPool.z + 6, { lv: 12, zone: 'coldPool' }); } catch (e) { /* */ }
  }
}

function triggerCh28Duel() {
  if (S1.chapter !== 28 || S1.step !== 1 || (RL.duel && RL.duel())) return;
  const ar = { x: POS.altar.x, y: gY(POS.altar.x, POS.altar.z), z: POS.altar.z, r: 24 };
  RL.startCustomDuel(
    [
      Object.assign({}, RIVAL_DEFS.hanli, { offA: -.4, dist: 7, hpK: 2.0, atkK: .9 }),
      Object.assign({}, RIVAL_DEFS.shadow, { offA: .4, dist: 8, hpK: 2.3, atkK: 1.0 })
    ],
    {
      arena: ar,
      banner: ['劍冢祭壇・魔影現身', '擊敗韓厲與幽冥血魔殿影使'],
      retreat: { x: 136, z: 162, yaw: .6 },
      onWin() {
        S1.flags.hanliWon = 1; give('q_secret_order', 1);
        reward({ exp: 8500, stones: 220 });
        banner('影使遁走', '「你竟是那對鎮劍夫婦的遺孤？！」', 'gold');
        toast('獲得 血魔密令！九面蝕靈陣已驚醒「殘劍靈尊」！');
        advance(29, 0);
        setTimeout(() => { try { if (S1.chapter === 29) ensureCanjian(); } catch (e) { /* */ } }, 1800);
      }
    }
  );
}

function ensureCanjian() {
  const ES = XX.enemySys; if (!ES || !ES.list || !ES.spawn) return;
  for (const e of ES.list) if (e && e.alive && e.type === 'canjian') return;
  try {
    const e = ES.spawn('canjian', POS.altar.x, POS.altar.z, { lv: 16, zone: 'swordTomb' });
    if (e) banner('劍冢之主・甦醒', '殘劍靈尊被煞氣驚醒，迎戰！', 'gold');
  } catch (er) { XX.logErr('ch1.canjian', er); }
}

XX.on('enemyKilled', e => {
  try {
    if (!e || e.dummy) return;
    if (e.type === 'shanjun') {
      S1.flags.shanjunKilled = 1; save();
    }
    if (S1.chapter === 21 && S1.step === 1) {
      if (e.type === 'chilang' && has('q_maple_core') < 3) {
        give('q_maple_core', 1); toast('取得 熾楓妖核（' + has('q_maple_core') + '/3）');
      }
      if (e.type === 'fengyao') {
        S1.counts.fengyao = Math.min(4, (S1.counts.fengyao | 0) + 1);
        if (Math.random() < .5) give('q_ember_leaf', 1);
        save(); toast('清剿楓葉妖（' + S1.counts.fengyao + '/4）');
      }
      checkCh21Done();
    }
    if (S1.chapter === 22 && S1.step === 2) {
      if (e.type === 'bingpo' && e.elite) S1.counts.ambushBingpo = 1;
      if (e.type === 'chilang') S1.counts.ambushWolf = Math.min(3, (S1.counts.ambushWolf | 0) + 1);
      save();
      if (S1.counts.ambushBingpo >= 1 && S1.counts.ambushWolf >= 3) {
        S1.step = 3; save(); TL.refreshMarkers && TL.refreshMarkers();
        if (!has('tr_09') && !(RLM() && RLM().state().flags.vit2)) give('tr_09', 1);
        banner('突圍成功', '火速將負傷的趙小安送回大殿找蘇清荷！', 'gold');
      }
    }
    if (S1.chapter === 23) {
      if (e.type === 'hanjiao' && has('q_jiao_scale') < 1) { give('q_jiao_scale', 1); toast('取得 寒蛟冰鱗'); TL.refreshMarkers && TL.refreshMarkers(); }
      if (e.type === 'bingpo' && e.elite && has('tr_04') < 1) { give('tr_04', 1); toast('取得 天山千年雪蓮'); TL.refreshMarkers && TL.refreshMarkers(); }
    }
    if (S1.chapter === 27 && S1.step === 0) {
      if (e.type === 'jiankui' && has('q_sword_seal_frag') < 3) {
        give('q_sword_seal_frag', 1);
        const n = has('q_sword_seal_frag');
        toast('取得 斷劍殘印（' + n + '/3）');
        if (n >= 3) {
          take('q_sword_seal_frag', 3); give('q_sword_seal', 1); S1.flags.seal1 = 1;
          S1.step = 1; save(); TL.refreshMarkers && TL.refreshMarkers();
          if (!has('pill_03')) give('pill_03', 1);
          banner('古劍印合成', '鎮魂古劍印（一）入手！前往萬劍碑悟意破宗師', 'gold');
        }
      }
    }
    if (S1.chapter === 28 && S1.step === 0 && e.type === 'shikui') {
      give('q_sword_seal', 1); S1.flags.seal2 = 1; S1.step = 1; save(); TL.refreshMarkers && TL.refreshMarkers();
      banner('古劍印（二）', '守墓石傀已倒——前方祭壇傳來魔門陣氣！', 'gold');
    }
    if (S1.chapter === 29 && e.type === 'canjian') {
      give('q_sword_seal', 1); S1.flags.seal3 = 1; S1.flags.canjianDone = 1;
      if (has('q_jade_pendant')) take('q_jade_pendant', has('q_jade_pendant'));
      if (!has('q_sword_heart_jade')) give('q_sword_heart_jade', 1);
      reward({ exp: 11000, stones: 260 });
      try { C.recalc && C.recalc(); } catch (er) { /* */ }
      banner('青冥劍心佩・淨化重生', '三枚古劍印齊聚！御劍登上「摘星樓」拜師', 'gold');
      advance(30, 0);
    }
  } catch (er) { XX.logErr('ch1.enemyKilled', er); }
});

// =====================================================================================================
// 8. 空間與氛圍感應（glint 光點、靠近事件觸發）
// =====================================================================================================
let slowT = 0, glintT = 0;
function glints(dt) {
  if ((glintT -= dt) > 0) return; glintT = 1.1;
  const g = (x, z, el) => { try { FX.glow && FX.glow({ x, y: gY(x, z) + .5, z, r: .65, element: el || 'lilac', dur: 1.0, a: .85 }); } catch (e) { /* */ } };
  if (!S1.flags.note && TL.state && !TL.state.sect && hyp(P.x - POS.note.x, P.z - POS.note.z) < 40) g(POS.note.x, POS.note.z, 'lilac');
  if (S1.chapter === 21 && S1.step === 1 && !S1.flags.flagPulled && hyp(P.x - POS.flag.x, P.z - POS.flag.z) < 45) g(POS.flag.x, POS.flag.z, 'poison_yin');
  if (S1.chapter === 23 && has('lingquan') < 1 && hyp(P.x - POS.coldSpring.x, P.z - POS.coldSpring.z) < 45) g(POS.coldSpring.x, POS.coldSpring.z, 'water');
  if (S1.chapter === 27 && S1.step === 1 && hyp(P.x - POS.wjb.x, P.z - POS.wjb.z) < 40) g(POS.wjb.x, POS.wjb.z, 'metal');
}

XX.reg('tick', function ch1Tick(dt) {
  if (XX.state !== 'play' && XX.state !== 'paused') return;
  try {
    if (XX.state === 'play') glints(dt);
    if ((slowT -= dt) > 0) return; slowT = .25;
    syncNpcsAndProps(dt);
    if (XX.state !== 'play') return;
    const ch = S1.chapter | 0, r = RLM(), rs = r ? r.state() : null;
    if (ch === 19 && S1.step === 0 && r && r.hasImmortal()) { S1.step = 1; save(); TL.refreshMarkers && TL.refreshMarkers(); }
    if (ch === 19 && S1.step === 1 && (has('tr_11') > 0 || (rs && rs.flags.jy_lotus) || hyp(P.x - POS.pagodaE.x, P.z - POS.pagodaE.z) < 12 && Math.abs(P.y - 156) < 8)) {
      if (has('tr_11') < 1) give('tr_11', 1);
      reward({ exp: 2000, stones: 30 });
      advance(20, 0);
      toast('御劍初成！回宗門廣場東側向「周執事」報到。');
    }
    if (ch === 22 && S1.step === 1 && hyp(P.x - POS.north.x, P.z - POS.north.z) < 22) triggerCh22Ambush();
    if (ch === 23 && hyp(P.x - POS.coldPool.x, P.z - POS.coldPool.z) < 50 && P.y < 30) ensureColdPoolTargets();
    if (ch === 27 && S1.step === 1 && rs && rs.m.r >= 3 && (has('q_sword_seal') >= 1 || S1.flags.seal1)) {
      advance(28, 0);
      toast('宗師已成！前赴「劍冢」奪取第二枚古劍印。');
    }
    if (ch === 28 && S1.step === 1 && !(RL.duel && RL.duel()) && hyp(P.x - POS.altar.x, P.z - POS.altar.z) < 18 && Math.abs(P.y - 180) < 10) triggerCh28Duel();
    if (ch === 29 && hyp(P.x - POS.altar.x, P.z - POS.altar.z) < 26 && Math.abs(P.y - 180) < 10) ensureCanjian();
  } catch (e) { XX.logErr('ch1.tick', e); }
}, 'ch1Tick');

XX.onReady(function ch1Init() {
  try { initInteractables(); reconcile(true); } catch (e) { XX.logErr('ch1.init', e); }
}, 'ch1Init');

// =====================================================================================================
// 9. 公開介面與測試除錯指令
// =====================================================================================================
XX.ch1 = {
  get state() { return S1; },
  titles: CH_TITLE, volumes: VOL_NAMES, branches: BRANCHES,
  quest, annotateQuest, start, load,
  debugJump(ch, step) {
    ch = clamp(ch | 0, 1, 31); step = step | 0;
    const ts = TL.state, r = RLM();
    if (ch >= 19 && ts && !ts.sect) TL.joinSect();
    if (ch >= 19 && r && !r.hasImmortal() && XX.debug && XX.debug.setRealm) XX.debug.setRealm('i', 4, Math.min(30, Math.max(1, (ch - 18) * 2)));
    if (ch >= 27 && r && r.state().m.r < 3 && XX.debug && XX.debug.setRealm) XX.debug.setRealm('m', 3, 1);
    S1.chapter = ch; S1.step = step;
    S1.rank = ch >= 31 ? 'core' : ch >= 26 ? 'inner' : ch >= 19 ? 'outer' : 'mortal';
    syncItemsForSect(); save(); TL.refreshMarkers && TL.refreshMarkers();
    try { C.recalc && C.recalc(); } catch (e) { /* */ }
    return S1;
  },
  debugComplete() { return chooseMaster('branch_yunlan'); },
  _int: { NPCS, RIVAL_DEFS, triggerCh22Ambush, triggerCh28Duel, ensureCanjian, startMatch, talk }
};
