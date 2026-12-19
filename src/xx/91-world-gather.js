// 91-world-gather.js — 野外揮劍互動：白兔（野兔/白兔）可攻擊獎勵、擊石隨機探礦、擊木修練得經驗與材料
//   - 白兔：透過 engine rbHit() → window.XX_onRabbitHit(r, dead) 給予修為、氣血打擊感與隨機材料掉落
//   - 石頭（rocks[]）：揮劍擊中可隨機探礦（靈石、玄鐵、青竹靈玉、寒鐵、赤銅、陣眼定位靈石等）
//   - 木樹（trees[]）：揮劍擊中可修練獲得修為經驗，並有機會震落木材、艾草、七葉金創草、紫猴花、雷擊桃木心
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
  for (const ev of ['rabbitHit', 'rockProspect', 'treeTrain', 'playerSwing']) {
    if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);
  }
}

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
  let msg = '擊倒白兔！修為 +' + xp;
  const roll = Math.random();
  if (roll < 0.45 && TL && TL.give) {
    give('ration', 1);
    msg += '・獲得 ' + iname('ration');
  } else if (roll < 0.72 && TL && TL.give) {
    give('herb', 1);
    msg += '・獲得 ' + iname('herb');
  } else if (roll < 0.90) {
    addStones(6);
    msg += '・靈石 +6';
  }
  floatAt(r.x, ry + .25, r.z, '修為 +' + xp, '#ffe9a8', .95);
  toast(msg);
  XX.emit('rabbitHit', r, true, { xp });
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
  ROCK_CD.set(rk, now + ROCK_CD_MS);
  const ry = (rk.y || 0) + Math.min(2.2, (rk.sy || rk.r || 1) * 0.7);
  spawnSparks(rk.x, ry, rk.z, [1.0, 0.85, 0.5], 10, 1.4);
  try { if (typeof HIT !== 'undefined') { HIT.stop = Math.max(HIT.stop, 0.035); HIT.shake = Math.max(HIT.shake, 0.14); } if (typeof sfx === 'function') sfx('hit', 0.65); } catch (e) { /* fx */ }

  const xp = grantXp(8, 'mine');
  const roll = Math.random();
  let dropId = null, stones = 0, label = '';
  if (roll < 0.06) {
    dropId = 'q2_array_stone';
  } else if (roll < 0.16) {
    dropId = Math.random() < 0.5 ? 'tr_19' : 'tr_22';
  } else if (roll < 0.32) {
    dropId = Math.random() < 0.5 ? 'tr_18' : 'tr_20';
  } else if (roll < 0.58) {
    dropId = 'it_50';
  } else if (roll < 0.90) {
    stones = 5 + Math.floor(Math.random() * 8);
  } else {
    label = '石質堅硬，未見礦脈';
  }

  let msg = '';
  if (dropId && TL && TL.give) {
    give(dropId, 1);
    const nm = iname(dropId);
    floatAt(rk.x, ry + 0.6, rk.z, '探礦：' + nm, '#ffe28a', .95);
    msg = '探礦所得：' + nm + ' ×1（修為 +' + xp + '）';
    toast(msg);
  } else if (stones > 0) {
    addStones(stones);
    floatAt(rk.x, ry + 0.6, rk.z, '靈石 +' + stones, '#bfe8ff', .9);
    msg = '探得碎靈石 +' + stones + '（修為 +' + xp + '）';
    toast(msg);
  } else {
    floatAt(rk.x, ry + 0.6, rk.z, '修為 +' + xp, '#d0d6d8', .8);
    toast(label + '（修為 +' + xp + '）');
  }
  XX.emit('rockProspect', rk, { xp, dropId, stones });
  return { ok: true, xp, dropId, stones };
}

// =====================================================================================================
// 3. 擊木修練（trees[]）：穩定獲得修為經驗＋機率掉落材料
// =====================================================================================================
function trainTree(tr) {
  const now = Date.now(), next = TREE_CD.get(tr) || 0;
  if (now < next) return { ok: false, reason: 'cooldown' };
  TREE_CD.set(tr, now + TREE_CD_MS);
  const ty = (tr.y || 0) + 1.35;
  spawnSparks(tr.x, ty, tr.z, [0.46, 0.78, 0.36], 10, 1.3);
  try { if (typeof HIT !== 'undefined') { HIT.stop = Math.max(HIT.stop, 0.03); HIT.shake = Math.max(HIT.shake, 0.12); } if (typeof sfx === 'function') sfx('hit', 0.92); } catch (e) { /* fx */ }

  const xp = grantXp(12, 'tree');
  let dropId = null;
  const roll = Math.random();
  if (roll < 0.03) dropId = 'tr_21';      // 雷擊千年桃木心（稀有）
  else if (roll < 0.08) dropId = 'tr_06'; // 紫猴花
  else if (roll < 0.15) dropId = 'tr_01'; // 七葉金創草
  else if (roll < 0.25) dropId = 'herb';  // 艾草
  else if (roll < 0.38) dropId = 'wood';  // 木材

  if (dropId && TL && TL.give) {
    give(dropId, 1);
    const nm = iname(dropId);
    floatAt(tr.x, ty + 0.75, tr.z, '修練 +' + xp + '・' + nm, '#9ef0a8', .92);
    toast('擊木修練：修為 +' + xp + '，震落 ' + nm + ' ×1');
  } else {
    floatAt(tr.x, ty + 0.75, tr.z, '修練 +' + xp, '#a8f0b8', .85);
  }
  XX.emit('treeTrain', tr, { xp, dropId });
  return { ok: true, xp, dropId };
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

XX.worldGather = {
  prospectRock,
  trainTree,
  hitRabbit: window.XX_onRabbitHit
};
