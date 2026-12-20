// 91-world-gather.js — 野外揮劍互動與「採集之道」經驗等級系統
//   - 採集經驗與等級（Lv.1–20，存檔 key: 'gather'）：提升 採集速度 / 採集數量 / 採集品質 / 稀有度掉落
//   - 白兔：透過 engine rbHit() → window.XX_onRabbitHit(r, dead) 給予修為、採集經驗與隨機材料掉落
//   - 石頭（rocks[]）：揮劍擊中可隨機探礦（靈石、玄鐵、青竹靈玉、寒鐵、赤銅、陣眼定位靈石等）
//   - 木樹（trees[]）：揮劍擊中可修練獲得修為與採集經驗，並有機會震落木材、艾草、七葉金創草、紫猴花、雷擊桃木心
//   - 同時供 85-town-life.js（鎮內採集點）與 89-ch2-world.js（青州資源據點）共享等級加成
const XX = window.XX; if (!XX) return;
const TL = XX.townLife, C = XX.combat;
const RLM = () => (XX.realm && XX.realm.ready ? XX.realm : null);
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const floatAt = (x, y, z, t, c, s) => { try { XX.ui.floatText(x, y, z, t, c || '#fff6e2', s || .88); } catch (e) { /* hud */ } };
const has = id => (TL && TL.has) ? TL.has(id) : 0;
const give = (id, n) => (TL && TL.give) ? TL.give(id, n) : 0;
const iname = id => (TL && TL.iname) ? TL.iname(id) : id;
const hyp = Math.hypot;

if (Array.isArray(XX.EVENTS)) {
  for (const ev of ['rabbitHit', 'rockProspect', 'treeTrain', 'playerSwing', 'gatherXp', 'gatherLevelUp']) {
    if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);
  }
}

// =====================================================================================================
// 0. 採集之道：經驗、等級、四維加成（速度、數量、品質、稀有度）與存檔
// =====================================================================================================
const MAX_LV = 20;
const SAVE_KEY = 'gather';
const DEF_STATE = () => ({ lv: 1, xp: 0, totalXp: 0, counts: { rock: 0, tree: 0, node: 0, rabbit: 0, qz: 0 } });
let SG = DEF_STATE();

function fixState(raw) {
  const s = DEF_STATE();
  if (!raw || typeof raw !== 'object') return s;
  s.lv = Math.max(1, Math.min(MAX_LV, Math.floor(+raw.lv || 1)));
  s.xp = Math.max(0, Math.floor(+raw.xp || 0));
  s.totalXp = Math.max(0, Math.floor(+raw.totalXp || 0));
  if (raw.counts && typeof raw.counts === 'object') {
    for (const k of ['rock', 'tree', 'node', 'rabbit', 'qz']) s.counts[k] = Math.max(0, Math.floor(+raw.counts[k] || 0));
  }
  return s;
}

function loadState() {
  try {
    if (XX.save && XX.save.get) {
      SG = fixState(XX.save.get(SAVE_KEY, null));
    }
  } catch (e) { /* save */ }
  return SG;
}

function saveState() {
  try {
    if (XX.save && XX.save.set) XX.save.set(SAVE_KEY, SG);
  } catch (e) { /* save */ }
}

function xpNeed(lv) {
  const l = Math.max(1, lv || SG.lv);
  if (l >= MAX_LV) return 0;
  return Math.round(50 * Math.pow(l, 1.35));
}

function rankTitle(lv) {
  const l = lv || SG.lv;
  if (l >= 16) return '仙采宗師';
  if (l >= 11) return '地師';
  if (l >= 7) return '靈匠';
  if (l >= 4) return '熟手';
  return '凡採';
}

function auraFxAt(x, z) {
  try {
    if (XX.aura && XX.aura.effects) {
      const px = x != null ? x : (XX.player && XX.player.x) || 0;
      const pz = z != null ? z : (XX.player && XX.player.z) || 0;
      return XX.aura.effects(px, pz);
    }
  } catch (e) { /* aura */ }
  return { aura: 1, gatherExpMul: 1, gatherQualBonus: 0 };
}

function qualityChances(lv, x, z) {
  const l = Math.max(1, Math.min(MAX_LV, lv || SG.lv));
  const t = (l - 1) / (MAX_LV - 1); // 0..1
  const qb = auraFxAt(x, z).gatherQualBonus || 0;
  const pPerf = Math.min(0.40, +(0.005 + t * 0.175 + qb).toFixed(4));
  const pSup = Math.min(0.40, +(0.03 + t * 0.27 + qb * 0.5).toFixed(4));
  const pFine = +(0.14 + t * 0.24).toFixed(4);
  const pNorm = Math.max(0.08, +(1 - pPerf - pSup - pFine).toFixed(4));
  return { norm: pNorm, fine: pFine, sup: pSup, perf: pPerf };
}

function getStats(lv) {
  const l = Math.max(1, Math.min(MAX_LV, lv || SG.lv));
  const speedMult = +(1 + (l - 1) * 0.08).toFixed(2);         // Lv1: 1.00x, Lv20: 2.52x
  const cdMult = Math.max(0.35, +(1 / speedMult).toFixed(2)); // 冷卻縮短倍率
  const extraQtyChance = +Math.min(0.95, 0.08 + (l - 1) * 0.045).toFixed(3); // 額外 +1 機率
  const stoneMult = +(1 + (l - 1) * 0.07).toFixed(2);         // 靈石產量倍率
  const rarityMult = +(1 + (l - 1) * 0.09).toFixed(2);        // 稀有掉落倍率
  const q = qualityChances(l);
  return {
    lv: l,
    rank: rankTitle(l),
    xp: SG.xp,
    need: xpNeed(l),
    totalXp: SG.totalXp,
    speedMult,
    cdMult,
    extraQtyChance,
    stoneMult,
    rarityMult,
    quality: q,
    counts: Object.assign({}, SG.counts)
  };
}

const QUALITY_META = {
  norm: { tier: 0, id: 'norm', label: '下品', prefix: '', color: '#d8dee2', mult: 1.0, xpBonus: 0 },
  fine: { tier: 1, id: 'fine', label: '中品', prefix: '中品・', color: '#8fe0a8', mult: 1.35, xpBonus: 0.25 },
  sup:  { tier: 2, id: 'sup',  label: '上品', prefix: '上品・', color: '#7ec8ff', mult: 1.75, xpBonus: 0.6 },
  perf: { tier: 3, id: 'perf', label: '極品', prefix: '極品・', color: '#ffd86b', mult: 2.4,  xpBonus: 1.1 }
};

function rollQuality(lv, x, z) {
  const q = qualityChances(lv || SG.lv, x, z);
  const r = Math.random();
  if (r < q.perf) return Object.assign({}, QUALITY_META.perf);
  if (r < q.perf + q.sup) return Object.assign({}, QUALITY_META.sup);
  if (r < q.perf + q.sup + q.fine) return Object.assign({}, QUALITY_META.fine);
  return Object.assign({}, QUALITY_META.norm);
}

function rollQty(base, lv) {
  const l = Math.max(1, Math.min(MAX_LV, lv || SG.lv));
  const st = getStats(l);
  let n = Math.max(1, Math.floor(base || 1));
  if (Math.random() < st.extraQtyChance) n += 1;
  if (l >= 6 && Math.random() < (l - 5) * 0.035) n += 1;
  if (l >= 12 && Math.random() < (l - 11) * 0.025) n += 1;
  return n;
}

function gatherTime(baseSec) {
  const b = baseSec == null ? 1.2 : baseSec;
  return Math.max(0.35, +(b / getStats().speedMult).toFixed(2));
}

function cdTime(baseMsOrSec) {
  return Math.max(baseMsOrSec >= 1000 ? Math.round(baseMsOrSec * 0.35) : baseMsOrSec * 0.35, Math.round(baseMsOrSec * getStats().cdMult * 100) / 100);
}

function rarityMult() { return getStats().rarityMult; }
function stoneMult() { return getStats().stoneMult; }

function applyQualityBonus(q, baseXp, rx, ry, rz) {
  if (!q || q.tier <= 0) return { bonusXp: 0, bonusStones: 0 };
  const bonusXp = Math.max(2, Math.round((baseXp || 8) * q.xpBonus));
  let bonusStones = 0;
  if (q.tier >= 2) {
    bonusStones = q.tier === 3 ? (6 + Math.floor(Math.random() * 8)) : (2 + Math.floor(Math.random() * 4));
    addStones(bonusStones);
  }
  grantXp(bonusXp, 'quality');
  return { bonusXp, bonusStones };
}

// =====================================================================================================
// 0.5 輕量採集 HUD 徽章（獲得經驗時顯示並自動淡出，點擊/懸停展開四維明細）
// =====================================================================================================
let hudEl = null, hudTipEl = null, hudFadeTimer = null, hudOpen = false;
function ensureHud() {
  if (hudEl || typeof document === 'undefined' || !document.body) return hudEl;
  const st = document.createElement('style');
  st.textContent =
    '#xxGatherHud{position:fixed;right:16px;bottom:84px;z-index:45;min-width:146px;padding:7px 11px;border-radius:10px;' +
    'background:rgba(16,22,20,.82);border:1px solid rgba(154,214,168,.38);color:#eaf5ea;font-family:"Noto Serif TC","Songti TC",sans-serif;' +
    'font-size:12px;letter-spacing:.04em;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35);backdrop-filter:blur(4px);' +
    'opacity:0;pointer-events:none;transition:opacity .35s ease,transform .25s ease;transform:translateY(6px);user-select:none}' +
    '#xxGatherHud.on{opacity:1;pointer-events:auto;transform:translateY(0)}' +
    '#xxGatherHud .gh-top{display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:600}' +
    '#xxGatherHud .gh-rk{color:#9ef0a8;font-size:11px;font-weight:500}' +
    '#xxGatherHud .gh-bar{height:4px;margin-top:5px;border-radius:2px;background:rgba(255,255,255,.12);overflow:hidden}' +
    '#xxGatherHud .gh-fill{height:100%;background:linear-gradient(90deg,#68c78a,#ffd86b);transition:width .25s ease}' +
    '#xxGatherHud .gh-tip{display:none;margin-top:7px;padding-top:6px;border-top:1px solid rgba(255,255,255,.12);font-size:11px;line-height:1.55;color:#cfe2d4}' +
    '#xxGatherHud.open .gh-tip,#xxGatherHud:hover .gh-tip{display:block}';
  document.head.appendChild(st);
  hudEl = document.createElement('div');
  hudEl.id = 'xxGatherHud';
  hudEl.innerHTML =
    '<div class="gh-top"><span class="gh-lv">採集 Lv.1</span><span class="gh-rk">凡採</span></div>' +
    '<div class="gh-bar"><div class="gh-fill" style="width:0%"></div></div>' +
    '<div class="gh-tip"></div>';
  hudTipEl = hudEl.querySelector('.gh-tip');
  hudEl.addEventListener('click', () => {
    hudOpen = !hudOpen;
    hudEl.classList.toggle('open', hudOpen);
    if (hudFadeTimer) { clearTimeout(hudFadeTimer); hudFadeTimer = null; }
    if (!hudOpen) scheduleHudFade();
  });
  document.body.appendChild(hudEl);
  return hudEl;
}

function scheduleHudFade() {
  if (hudFadeTimer) clearTimeout(hudFadeTimer);
  hudFadeTimer = setTimeout(() => {
    if (hudEl && !hudOpen) hudEl.classList.remove('on');
  }, 5500);
}

function renderHud(show) {
  const el = ensureHud();
  if (!el) return;
  const s = getStats();
  el.querySelector('.gh-lv').textContent = '採集 Lv.' + s.lv + (s.lv >= MAX_LV ? '（滿）' : '');
  el.querySelector('.gh-rk').textContent = s.rank;
  const pct = s.need > 0 ? Math.min(100, Math.round((s.xp / s.need) * 100)) : 100;
  el.querySelector('.gh-fill').style.width = pct + '%';
  const q = s.quality;
  if (hudTipEl) {
    hudTipEl.innerHTML =
      '經驗：' + (s.need > 0 ? s.xp + ' / ' + s.need : '已達頂峰') + '<br>' +
      '採集速度：<b>' + s.speedMult.toFixed(2) + '×</b>（冷卻 ×' + s.cdMult.toFixed(2) + '）<br>' +
      '額外數量機率：<b>' + Math.round(s.extraQtyChance * 100) + '%</b><br>' +
      '靈石產量：<b>' + s.stoneMult.toFixed(2) + '×</b><br>' +
      '稀有掉落：<b>' + s.rarityMult.toFixed(2) + '×</b><br>' +
      '品質：中 ' + Math.round(q.fine * 100) + '% / 上 ' + Math.round(q.sup * 100) + '% / 極 ' + Math.round(q.perf * 100) + '%';
  }
  if (show) {
    el.classList.add('on');
    if (!hudOpen) scheduleHudFade();
  }
}

function addGatherXp(amount, src, meta) {
  const base = Math.max(1, Math.round(amount || 0));
  const qTier = meta && meta.quality ? meta.quality.tier : 0;
  const ax = meta && meta.x != null ? meta.x : undefined;
  const az = meta && meta.z != null ? meta.z : undefined;
  const aMul = auraFxAt(ax, az).gatherExpMul || 1;
  const gain = Math.max(1, Math.round(base * (1 + qTier * 0.25) * aMul));
  if (src && SG.counts[src] !== undefined) SG.counts[src] += 1;
  SG.totalXp += gain;
  const prevLv = SG.lv;
  let leveled = false;
  if (SG.lv < MAX_LV) {
    SG.xp += gain;
    while (SG.lv < MAX_LV && SG.xp >= xpNeed(SG.lv)) {
      SG.xp -= xpNeed(SG.lv);
      SG.lv += 1;
      leveled = true;
    }
    if (SG.lv >= MAX_LV) SG.xp = 0;
  }
  saveState();
  renderHud(true);
  const st = getStats();
  XX.emit('gatherXp', { gain, src, lv: SG.lv, xp: SG.xp, need: st.need, totalXp: SG.totalXp, leveled });
  if (leveled) {
    toast('【採集突破】採集 Lv.' + prevLv + ' → Lv.' + SG.lv + '（' + st.rank + '）！速度 ' + st.speedMult.toFixed(2) + '×・稀有 ' + st.rarityMult.toFixed(2) + '×');
    XX.emit('gatherLevelUp', st, prevLv);
  }
  return { gain, lv: SG.lv, leveled, stats: st };
}

loadState();

const ROCK_CD = new WeakMap();
const TREE_CD = new WeakMap();
const ROCK_CD_MS = 3500;
const TREE_CD_MS = 1600;

function grantXp(base, srcLabel) {
  const r = RLM();
  if (r && r.gain) {
    const p = Math.max(1, r.P ? r.P() : 1);
    const amt = Math.max(6, Math.round(base * (1 + (p - 1) * 0.08)));
    const tr = r.hasImmortal && r.hasImmortal() && r.state && r.state().focus === 'i' ? 'i' : 'm';
    try { r.gain(amt, tr); } catch (e) { /* realm */ }
    return amt;
  }
  return base;
}

function addStones(n) {
  try {
    if (C && C.addStones) C.addStones(n);
    else if (XX.player) XX.player.stones = (XX.player.stones | 0) + n;
  } catch (e) { /* combat */ }
}

function spawnSparks(x, y, z, col, count, spread) {
  try {
    if (typeof spawnPart !== 'function') return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, sp = (0.6 + Math.random() * 1.4) * (spread || 1);
      spawnPart(
        x + (Math.random() - .5) * .35, y + Math.random() * .4, z + (Math.random() - .5) * .35,
        Math.cos(a) * sp, 1.2 + Math.random() * 2.2, Math.sin(a) * sp,
        col, .12 + Math.random() * .14, .45 + Math.random() * .45, 0, 1
      );
    }
  } catch (e) { /* fx */ }
}

// =====================================================================================================
// 1. 白兔（engine RB.list）攻擊與擊敗獎勵
// =====================================================================================================
window.XX_onRabbitHit = function onRabbitHit(r, dead) {
  if (!r) return;
  const ry = (r.y || 0) + 0.55;
  if (!dead) {
    floatAt(r.x, ry, r.z, '命中白兔', '#ffe9c2', .82);
    XX.emit('rabbitHit', r, false);
    return;
  }
  const xp = grantXp(18, 'rabbit');
  const q = rollQuality();
  const gInfo = addGatherXp(14, 'rabbit', { quality: q });
  const rar = rarityMult();
  let msg = '擊倒白兔！修為 +' + xp + '・採集 +' + gInfo.gain;
  const roll = Math.random();
  let dropId = null, qty = 0, stones = 0;
  if (roll < Math.min(0.45, 0.30 * rar) && TL && TL.give) {
    dropId = 'herb';
    qty = rollQty(1);
    give(dropId, qty);
    msg += '・' + q.prefix + iname(dropId) + (qty > 1 ? ' ×' + qty : '');
  } else if (roll < 0.78 && TL && TL.give) {
    dropId = 'ration';
    qty = rollQty(1);
    give(dropId, qty);
    msg += '・' + q.prefix + iname(dropId) + (qty > 1 ? ' ×' + qty : '');
  } else if (roll < 0.94) {
    stones = Math.round(6 * stoneMult() * q.mult);
    addStones(stones);
    msg += '・靈石 +' + stones;
  }
  const qBonus = applyQualityBonus(q, 10, r.x, ry, r.z);
  if (qBonus.bonusXp > 0) msg += '（' + q.label + '加成 修為+' + qBonus.bonusXp + (qBonus.bonusStones ? '、靈石+' + qBonus.bonusStones : '') + '）';
  floatAt(r.x, ry + .25, r.z, (q.tier > 0 ? q.label + '・' : '') + '修為 +' + xp, q.tier > 0 ? q.color : '#ffe9a8', .95);
  toast(msg);
  XX.emit('rabbitHit', r, true, { xp, gatherXp: gInfo.gain, quality: q.id, dropId, qty, stones });
};

// =====================================================================================================
// 2. 擊石隨機探礦（rocks[]）
// =====================================================================================================
function findHitTarget(list, px, py, pz, yaw, reachFn) {
  if (!list || !list.length) return null;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  let best = null, bd = 1e9;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (!o) continue;
    const dx = o.x - px, dz = o.z - pz;
    const d = hyp(dx, dz);
    const maxD = reachFn(o);
    if (d > maxD) continue;
    const oy = o.y != null ? o.y : py;
    if (Math.abs(oy - py) > 4.5) continue;
    if (d > 1.25 && (dx * fx + dz * fz) / (d || 1) < 0.12) continue;
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

function prospectRock(rk) {
  const now = Date.now(), next = ROCK_CD.get(rk) || 0;
  if (now < next) {
    floatAt(rk.x, (rk.y || 0) + (rk.sy || rk.r || 1) + 0.5, rk.z, '石脈冷卻中', '#b8c0c4', .75);
    return { ok: false, reason: 'cooldown' };
  }
  const cd = cdTime(ROCK_CD_MS);
  ROCK_CD.set(rk, now + cd);
  const ry = (rk.y || 0) + Math.min(2.2, (rk.sy || rk.r || 1) * 0.7);
  spawnSparks(rk.x, ry, rk.z, [1.0, 0.85, 0.5], 10, 1.4);
  try { if (typeof HIT !== 'undefined') { HIT.stop = Math.max(HIT.stop, 0.035); HIT.shake = Math.max(HIT.shake, 0.14); } if (typeof sfx === 'function') sfx('hit', 0.65); } catch (e) { /* fx */ }

  const st = getStats();
  const rar = st.rarityMult;
  const q = rollQuality(st.lv);
  const xp = grantXp(8, 'mine');
  const gInfo = addGatherXp(12, 'rock', { quality: q });

  // 稀有度倍率隨等級提升：提高珍礦與陣眼靈石機率，壓低空礦機率
  const pArr = Math.min(0.16, 0.06 * rar);
  const pRare = Math.min(0.24, 0.10 * rar);
  const pMid = Math.min(0.26, 0.16 * (1 + (rar - 1) * 0.5));
  const pLow = 0.24;
  const pEmpty = Math.max(0.01, 0.10 - (st.lv - 1) * 0.01);

  const roll = Math.random();
  let dropId = null, qty = 0, stones = 0, label = '';
  if (roll < pArr) {
    dropId = 'q2_array_stone';
  } else if (roll < pArr + pRare) {
    dropId = Math.random() < 0.5 ? 'tr_19' : 'tr_22';
  } else if (roll < pArr + pRare + pMid) {
    dropId = Math.random() < 0.5 ? 'tr_18' : 'tr_20';
  } else if (roll < pArr + pRare + pMid + pLow) {
    dropId = 'it_50';
  } else if (roll < 1 - pEmpty) {
    stones = Math.round((5 + Math.floor(Math.random() * 8)) * st.stoneMult * q.mult);
  } else {
    label = '石質堅硬，未見礦脈';
  }

  let msg = '';
  if (dropId && TL && TL.give) {
    qty = rollQty(1, st.lv);
    if (q.tier === 3) qty += 1; // 極品額外多出 1 份
    give(dropId, qty);
    const nm = q.prefix + iname(dropId);
    const qBonus = applyQualityBonus(q, 8, rk.x, ry, rk.z);
    floatAt(rk.x, ry + 0.6, rk.z, '探礦：' + nm + (qty > 1 ? ' ×' + qty : ''), q.tier > 0 ? q.color : '#ffe28a', .95);
    msg = '探礦所得：' + nm + ' ×' + qty + '（修為 +' + xp + '・採集 +' + gInfo.gain +
      (qBonus.bonusXp ? '・' + q.label + '額外修為 +' + qBonus.bonusXp : '') +
      (qBonus.bonusStones ? '・靈石 +' + qBonus.bonusStones : '') + '）';
    toast(msg);
  } else if (stones > 0) {
    addStones(stones);
    floatAt(rk.x, ry + 0.6, rk.z, (q.tier > 0 ? q.label + '・' : '') + '靈石 +' + stones, q.tier > 0 ? q.color : '#bfe8ff', .9);
    msg = '探得' + (q.tier > 0 ? q.label : '碎') + '靈石 +' + stones + '（修為 +' + xp + '・採集 +' + gInfo.gain + '）';
    toast(msg);
  } else {
    floatAt(rk.x, ry + 0.6, rk.z, '修為 +' + xp + '・採集 +' + gInfo.gain, '#d0d6d8', .8);
    toast(label + '（修為 +' + xp + '・採集 +' + gInfo.gain + '）');
  }
  try { if (XX.xvfx && XX.xvfx.gatherFx) XX.xvfx.gatherFx({ x: rk.x, y: ry, z: rk.z }, 'mine'); } catch (e) { /* fx */ }
  XX.emit('rockProspect', rk, { xp, gatherXp: gInfo.gain, lv: st.lv, quality: q.id, dropId, qty, stones, cd });
  return { ok: true, xp, gatherXp: gInfo.gain, lv: st.lv, quality: q.id, dropId, qty, stones, cd };
}

// =====================================================================================================
// 3. 擊木修練（trees[]）：穩定獲得修為經驗與採集經驗＋機率掉落材料
// =====================================================================================================
function trainTree(tr) {
  const now = Date.now(), next = TREE_CD.get(tr) || 0;
  if (now < next) return { ok: false, reason: 'cooldown' };
  const cd = cdTime(TREE_CD_MS);
  TREE_CD.set(tr, now + cd);
  const ty = (tr.y || 0) + 1.35;
  try { if (XX.xvfx && XX.xvfx.gatherFx) XX.xvfx.gatherFx({ x: tr.x, y: ty, z: tr.z }, 'wood'); } catch (e) { /* fx */ }
  spawnSparks(tr.x, ty, tr.z, [0.46, 0.78, 0.36], 10, 1.3);
  try { if (typeof HIT !== 'undefined') { HIT.stop = Math.max(HIT.stop, 0.03); HIT.shake = Math.max(HIT.shake, 0.12); } if (typeof sfx === 'function') sfx('hit', 0.92); } catch (e) { /* fx */ }

  const st = getStats();
  const rar = st.rarityMult;
  const q = rollQuality(st.lv);
  const xp = grantXp(12, 'tree');
  const gInfo = addGatherXp(10, 'tree', { quality: q });

  let dropId = null, qty = 0;
  const roll = Math.random();
  const pPeach = Math.min(0.09, 0.03 * rar); // 雷擊千年桃木心（稀有）
  const pZihou = Math.min(0.14, 0.05 * rar); // 紫猴花
  const pQiye = Math.min(0.18, 0.07 * rar);  // 七葉金創草
  const pHerb = 0.12;                        // 艾草
  const pWood = Math.min(0.28, 0.13 + (st.lv - 1) * 0.008); // 木材

  if (roll < pPeach) dropId = 'tr_21';
  else if (roll < pPeach + pZihou) dropId = 'tr_06';
  else if (roll < pPeach + pZihou + pQiye) dropId = 'tr_01';
  else if (roll < pPeach + pZihou + pQiye + pHerb) dropId = 'herb';
  else if (roll < pPeach + pZihou + pQiye + pHerb + pWood) dropId = 'wood';

  if (dropId && TL && TL.give) {
    qty = rollQty(1, st.lv);
    if (q.tier === 3) qty += 1;
    give(dropId, qty);
    const nm = q.prefix + iname(dropId);
    const qBonus = applyQualityBonus(q, 10, tr.x, ty, tr.z);
    floatAt(tr.x, ty + 0.75, tr.z, '修練 +' + xp + '・' + nm + (qty > 1 ? ' ×' + qty : ''), q.tier > 0 ? q.color : '#9ef0a8', .92);
    toast('擊木修練：修為 +' + xp + '・採集 +' + gInfo.gain + '，震落 ' + nm + ' ×' + qty + (qBonus.bonusXp ? '（' + q.label + '加成 +' + qBonus.bonusXp + '修為）' : ''));
  } else {
    floatAt(tr.x, ty + 0.75, tr.z, '修練 +' + xp + '・採集 +' + gInfo.gain, '#a8f0b8', .85);
  }
  XX.emit('treeTrain', tr, { xp, gatherXp: gInfo.gain, lv: st.lv, quality: q.id, dropId, qty, cd });
  return { ok: true, xp, gatherXp: gInfo.gain, lv: st.lv, quality: q.id, dropId, qty, cd };
}

XX.on('playerSwing', info => {
  if (!info || info.hitAny || XX.state !== 'play') return;
  const px = info.x, py = info.y, pz = info.z, yaw = info.yaw;
  // 1. 若前方有活著的白兔，交由引擎 doHit() → rbHit() 命中並觸發 XX_onRabbitHit（避免同一次揮劍扣兩次血）
  if (typeof RB !== 'undefined' && RB && Array.isArray(RB.list)) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (let i = 0; i < RB.list.length; i++) {
      const r = RB.list[i]; if (!r || r.dead) continue;
      const dx = r.x - px, dz = r.z - pz, d = hyp(dx, dz);
      if (d <= 2.8 && Math.abs(r.y - py) <= 2.0 && (d <= 0.65 || (dx * fx + dz * fz) / (d || 1) >= 0.15)) return;
    }
  }
  // 2. 擊石探礦
  const rockList = (typeof rocks !== 'undefined' && Array.isArray(rocks)) ? rocks : null;
  const rk = findHitTarget(rockList, px, py, pz, yaw, o => (o.r || 1) + 2.4);
  if (rk) { prospectRock(rk); return; }
  // 3. 擊木修練
  const treeList = (typeof trees !== 'undefined' && Array.isArray(trees)) ? trees : null;
  const tr = findHitTarget(treeList, px, py, pz, yaw, o => 2.5 + (o.s || 1) * 0.45);
  if (tr) trainTree(tr);
});

// =====================================================================================================
// 4. [Wave B] 多元靈礦簇、五行靈植與野生小靈獸（靈鹿／靈雀／錦紋靈鯉）
//    完全複用 70-enemies.js 的 instanced 幾何批次，零額外外部模型與 Draw Call
// =====================================================================================================
const ECO_ORES = [
  { id: 'iron',    name: '玄鐵岩脈',   col: [0.68, 0.74, 0.82], drop: 'tr_18', stones: 8 },
  { id: 'copper',  name: '赤銅炎礦',   col: [1.00, 0.48, 0.24], drop: 'tr_22', stones: 12 },
  { id: 'jade',    name: '青竹靈玉脈', col: [0.38, 0.90, 0.62], drop: 'tr_20', stones: 10 },
  { id: 'ice',     name: '寒鐵冰石',   col: [0.58, 0.88, 1.00], drop: 'tr_19', stones: 12 },
  { id: 'crystal', name: '紫晶靈石簇', col: [0.78, 0.56, 1.00], drop: 'q2_array_stone', stones: 16 }
];
const ECO_FLORA = [
  { model: 'lingzhi',    name: '九葉靈芝', col: [0.85, 0.34, 0.24], drop: 'tr_05', xp: 20 },
  { model: 'lotus',      name: '碧玉青蓮', col: [0.76, 0.95, 1.00], drop: 'tr_11', xp: 22 },
  { model: 'spiritherb', name: '五行靈草', col: [0.42, 0.95, 0.62], drop: 'tr_01', xp: 14 },
  { model: 'berry',      name: '赤霞靈果', col: [1.00, 0.42, 0.30], drop: 'crop_firefruit', xp: 16 }
];
const ECO = { inited: false, nodes: [], wildlife: [] };

function safeY(x, z) {
  try { return typeof hAt === 'function' ? hAt(x, z) : 0; } catch (e) { return 0; }
}

function gatherEcoNode(n) {
  if (!n || Date.now() < (n.until || 0)) return { ok: false, reason: 'cooldown' };
  const cd = cdTime(n.kind === 'ore' ? 28000 : 45000);
  n.until = Date.now() + cd;
  if (n.fig) n.fig.hide = true;
  if (n.it) n.it.off = true;
  const q = rollQuality(SG.lv, n.x, n.z);
  let qty = rollQty(1, SG.lv);
  if (q.tier === 3) qty += 1;
  const xp = grantXp(n.xp || 16, n.kind);
  const gInfo = addGatherXp(n.kind === 'ore' ? 18 : 16, n.kind === 'ore' ? 'rock' : 'node', { quality: q, x: n.x, z: n.z });
  if (n.drop && TL && TL.give) give(n.drop, qty);
  if (n.stones) addStones(Math.round(n.stones * stoneMult() * q.mult));
  try { if (XX.xvfx && XX.xvfx.gatherFx) XX.xvfx.gatherFx(n, n.kind === 'ore' ? 'mine' : 'herb'); } catch (e) { /* fx */ }
  floatAt(n.x, n.y + 1.1, n.z, q.prefix + n.name + (qty > 1 ? ' ×' + qty : ''), q.color, .95);
  toast('採集「' + n.name + '」：' + q.prefix + iname(n.drop) + ' ×' + qty + '・修為 +' + xp + '・採集 +' + gInfo.gain);
  return { ok: true, id: n.id, drop: n.drop, qty, quality: q.id, xp, gatherXp: gInfo.gain };
}

function ecoInit() {
  if (ECO.inited) return;
  const ES = XX.enemySys, pfx = XX.playerFx;
  if (!ES || !ES.figure || !Array.isArray(ES.figures)) return;
  ECO.inited = true;
  const zones = (XX.world && XX.world.zones) || [];
  const zBy = id => zones.find(z => z.id === id);

  // 1. 多元靈礦簇（24 處）
  const oreZones = [
    ['bamboo', 2], ['maple', 1], ['coldPool', 3], ['north', 0], ['swordRoad', 4], ['forestW', 0], ['lake', 3]
  ];
  let idx = 0;
  for (const [zid, oIdx] of oreZones) {
    const z = zBy(zid); if (!z || !z.r) continue;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + oIdx * 0.7, r = z.r * (0.35 + (k % 2) * 0.25);
      const x = z.x + Math.cos(a) * r, zz = z.z + Math.sin(a) * r, y = safeY(x, zz);
      if (y < -0.2) continue;
      const spec = ECO_ORES[(oIdx + (k === 2 ? 4 : 0)) % ECO_ORES.length];
      const fig = ES.figure({ T: { model: 'ore', hover: 0, far: 65 }, x, y, z: zz, yaw: a, sc: 1.05, r: 0.6, h: 1.0, cmf: { vfxCol: spec.col } });
      ES.figures.push(fig);
      const n = { id: 'eco_ore_' + (idx++), kind: 'ore', name: spec.name, x, y, z: zz, drop: spec.drop, stones: spec.stones, xp: 14, until: 0, fig, it: null };
      if (pfx && pfx.addInteractable) {
        n.it = { id: n.id, x, y, z: zz, r: 2.4, off: false, label: () => '探礦・' + n.name, onInteract: () => gatherEcoNode(n) };
        pfx.addInteractable(n.it);
      }
      ECO.nodes.push(n);
    }
  }

  // 2. 多元靈植（28 處：靈芝／青蓮／五行靈草／赤霞靈果）
  const floraPlans = [
    ['bamboo', 2], ['forestW', 0], ['forestDeep', 0], ['lake', 1], ['coldPool', 1], ['maple', 3], ['north', 2], ['meadowE', 2]
  ];
  idx = 0;
  for (const [zid, fIdx] of floraPlans) {
    const z = zBy(zid); if (!z || !z.r) continue;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 1.1 + fIdx * 0.5, r = z.r * (0.28 + (k % 2) * 0.28);
      const x = z.x + Math.cos(a) * r, zz = z.z + Math.sin(a) * r, y = Math.max(0.05, safeY(x, zz));
      const spec = ECO_FLORA[fIdx];
      const fig = ES.figure({ T: { model: spec.model, hover: 0, far: 55 }, x, y, z: zz, yaw: a, sc: 1.0, r: 0.45, h: 0.6, cmf: { vfxCol: spec.col } });
      ES.figures.push(fig);
      const n = { id: 'eco_fl_' + (idx++), kind: 'flora', name: spec.name, x, y, z: zz, drop: spec.drop, stones: 0, xp: spec.xp, until: 0, fig, it: null };
      if (pfx && pfx.addInteractable) {
        n.it = { id: n.id, x, y, z: zz, r: 2.2, off: false, label: () => '採摘・' + n.name, onInteract: () => gatherEcoNode(n) };
        pfx.addInteractable(n.it);
      }
      ECO.nodes.push(n);
    }
  }

  // 3. 多元野生小靈獸（18 隻：靈鹿 6、碧羽靈雀 6、錦紋靈鯉 6）
  const deerPts = [[-110, -110], [-132, -135], [-170, -250], [-210, -260], [-108, -12], [-96, 18]];
  deerPts.forEach(([x, z], i) => {
    const y = safeY(x, z), fig = ES.figure({ T: { model: 'deer', hover: 0, far: 70 }, x, y, z, yaw: i * 1.1, r: 0.5, h: 1.25 });
    ES.figures.push(fig);
    ECO.wildlife.push({ id: 'deer_' + i, kind: 'deer', name: '靈鹿', cx: x, cz: z, r: 5 + (i % 3) * 2, ang: i * 1.2, spd: 0.25, fig });
  });
  const birdPts = [[0, 0, 12], [22, -24, 14], [-22, -16, 13], [-10, -260, 10], [18, -280, 11], [-36, -305, 10]];
  birdPts.forEach(([x, z, alt], i) => {
    const y = safeY(x, z) + alt, fig = ES.figure({ T: { model: 'bird', hover: 1, far: 95 }, x, y, z, yaw: 0, r: 0.3, h: 0.3, cmf: { vfxCol: i % 2 ? [0.42, 0.92, 0.78] : [0.55, 0.78, 1.0] } });
    ES.figures.push(fig);
    ECO.wildlife.push({ id: 'bird_' + i, kind: 'bird', name: '碧羽靈雀', cx: x, cz: z, alt, r: 9 + (i % 3) * 4, ang: i * 1.05, spd: 0.55, fig });
  });
  const koiPts = [[-116, 4], [-122, 12], [-108, -2], [-19.5, -356], [-15, -353], [6, -350]];
  koiPts.forEach(([x, z], i) => {
    const y = Math.min(0.05, safeY(x, z)) + 0.12;
    const fig = ES.figure({ T: { model: 'koi', hover: 0, far: 55 }, x, y, z, yaw: 0, r: 0.3, h: 0.2, cmf: { vfxCol: i % 2 ? [1.0, 0.44, 0.22] : [1.0, 0.86, 0.28] } });
    ES.figures.push(fig);
    const w = { id: 'koi_' + i, kind: 'koi', name: '錦紋靈鯉', cx: x, cz: z, r: 2.2 + (i % 2) * 1.2, ang: i * 1.3, spd: 0.8, fig, until: 0, it: null };
    if (pfx && pfx.addInteractable) {
      w.it = { id: w.id, x, y, z, r: 2.8, off: false, label: () => '捕捉・錦紋靈鯉', onInteract: () => {
        if (Date.now() < w.until) return;
        w.until = Date.now() + 45000;
        fig.hide = true;
        if (TL && TL.give) TL.give('spiritFish', 1);
        const xp = grantXp(14, 'fish');
        addGatherXp(14, 'node', { x: fig.x, z: fig.z });
        toast('捕獲「錦紋靈鯉」×1（修為 +' + xp + '，可食用或作靈田肥）');
      } };
      pfx.addInteractable(w.it);
    }
    ECO.wildlife.push(w);
  });
}

if (typeof XX.onReady === 'function') XX.onReady(ecoInit, 'worldGatherEcoInit');
if (typeof XX.every === 'function') {
  XX.every(0.08, dt => {
    const now = Date.now();
    for (let i = 0; i < ECO.nodes.length; i++) {
      const n = ECO.nodes[i];
      if (n.until && now >= n.until) { n.until = 0; if (n.fig) n.fig.hide = false; if (n.it) n.it.off = false; }
    }
    for (let i = 0; i < ECO.wildlife.length; i++) {
      const w = ECO.wildlife[i];
      if (w.until && now >= w.until) { w.until = 0; w.fig.hide = false; if (w.it) w.it.off = false; }
      w.ang += w.spd * dt;
      const nx = w.cx + Math.cos(w.ang) * w.r, nz = w.cz + Math.sin(w.ang) * w.r;
      w.fig.yaw = Math.atan2(nx - w.fig.x, nz - w.fig.z);
      w.fig.x = nx; w.fig.z = nz;
      if (w.kind === 'bird') w.fig.y = safeY(w.cx, w.cz) + w.alt + Math.sin(w.ang * 2) * 0.6;
      else if (w.kind === 'deer') { w.fig.y = safeY(nx, nz); w.fig.mv = 0.55; w.fig.ph = (w.fig.ph || 0) + dt * 4; }
      else if (w.kind === 'koi' && w.it) { w.it.x = nx; w.it.z = nz; }
    }
  }, 'worldGatherEcoTick');
}

XX.worldGather = {
  prospectRock,
  trainTree,
  hitRabbit: window.XX_onRabbitHit,
  ecoNodes: () => ECO.nodes,
  wildlife: () => ECO.wildlife,
  ecoInit,
  gatherEcoNode,
  // 採集之道 API（供 85-town-life.js / 89-ch2-world.js / 95-farming.js / UI / 測試使用）
  state: () => Object.assign({}, SG, { counts: Object.assign({}, SG.counts) }),
  stats: getStats,
  xpNeed,
  rankTitle,
  addXp: addGatherXp,
  rollQuality,
  rollQty,
  gatherTime,
  cdTime,
  rarityMult,
  stoneMult,
  applyQualityBonus,
  load: loadState,
  save: saveState,
  showHud: () => renderHud(true),
  resetForTest: () => { SG = DEF_STATE(); saveState(); renderHud(false); return SG; }
};
