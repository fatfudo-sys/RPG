// 87-route-life.js — 登仙之路 gameplay (lane L, docs/modules/route.md §3.3, §4, §5.3-5.4, §6.1, §6.5, §6.6):
//   route state + save key `route` (migrations of every older save kind), the prologue's route sub-stages, the trail marker,
//   the 千級天梯 rivals 競爭者 (entities in XX.enemies, AI, kits, yield, landing checkpoints, death guard), barriers
//   (lane B's when present, own invisible colliders otherwise), the mortal flight lock, the 選拔 at the plaza
//   (測靈根 / 問心 / 比武 / 入門儀式) and the shrine / camp respawn points.
// Renders nothing of its own: rivals and plaza people are drawn by lane B's figure batch (XX.route.build.fig) when it is
//   ready, else by 70-enemies' primitive figure renderer (XX.enemySys.figures). The HUD reads XX.route.life.hud().
// Works with lane B absent or late (every B call is guarded; `routeBuildReady` re-applies barrier state).
const XX = window.XX; if (!XX) return;
const W = XX.world || {}, R = W.route;
if (!R || !R.stair || !R.stair.landings) { XX.logErr('routeLife', new Error('XX.world.route missing — route life disabled')); return; }
const PL = XX.player, P = S.player, C = XX.combat, FX = XX.fx || {};
const hyp = Math.hypot, clamp = XX.clamp || ((v, a, b) => v < a ? a : v > b ? b : v), PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos, rnd = Math.random, max = Math.max, min = Math.min, abs = Math.abs;
const STR = R.stair, LAND = STR.landings, LBY = {}; for (const l of LAND) LBY[l.id] = l;
const RPADS = (W._int && W._int.RPADS) || [], PADOF = {}; for (const p of RPADS) if (p.land) PADOF[p.land] = p;
const PLAZA = R.plaza || { y: 150, stele: { x: -15, z: -20 }, ring: { x: 17, z: -18, r: 8, y: 151 }, elder: { x: 0, z: 8 }, yunshang: { x: -6, z: -34 } };
const CAMP = R.camp || { x: -70, y: 8, z: -158, r: 11 }, FOOT = R.foot || { x: -42, y: 8, z: -166 };
const SHRINE = { x: -181, z: -86, r: 8 };
const TL = () => XX.townLife || null;
const SECT0 = Object.assign({ x: -37, z: -3, yaw: -1.42 }, W.spawn || {});
const B = () => { const b = XX.route && XX.route.build; return b && b.ready ? b : null; };
const now = () => XX.time || 0;
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud missing */ } };
const banner = (a, b, k) => { try { XX.ui.banner(a, b, k); } catch (e) { /* hud missing */ } };
const floatAt = (x, y, z, t, c, s) => { try { XX.ui.floatText(x, y, z, t, c || '#fff6e2', s || .9); } catch (e) { /* hud missing */ } };
const gY = (x, z) => { let y = 0; try { y = XX.groundY(x, z); } catch (e) { y = 0; } return isFinite(y) ? y : 0; };
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
XX.route = XX.route || {};
if (Array.isArray(XX.EVENTS)) for (const ev of ['routeStage', 'landingEnter', 'duelStart', 'rivalYield', 'landingCleared', 'rivalWin', 'rivalBoss', 'rivalBossEnd', 'trial', 'selectionDone', 'barrierChanged', 'routeLockBack']) if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);

// =====================================================================================================
// 1. state + save key `route` (§6.5) and migrations
// =====================================================================================================
const RV = 1, STAGES = ['none', 'forest', 'camp', 'climb', 'plaza', 'done'];
function blankR(stage) { return { v: RV, stage: stage || 'none', cleared: {}, paid: {}, root: null, heart: null, duel: 0, trials: { root: 0, heart: 0, duel: 0 }, shrine: 0, notes: {} }; }
function allCleared(r) { for (const l of LAND) r.cleared[l.id] = 1; return r; }
function fixR(r) {
  const b = blankR('none');
  for (const k in b) if (r[k] === undefined || (b[k] !== null && typeof r[k] !== typeof b[k]) || (isObj(b[k]) && !isObj(r[k]))) r[k] = b[k];
  if (STAGES.indexOf(r.stage) < 0) r.stage = 'none';
  for (const k in r.cleared) if (!LBY[k]) delete r.cleared[k];
  for (const k of ['root', 'heart', 'duel']) r.trials[k] = r.trials[k] ? 1 : 0;
  r.v = max(RV, r.v | 0);
  return r;
}
let RS = null, MIG = null;
function townState() { const t = TL(); return t ? t.state : XX.save.get('town', null); }
function rsave() { try { XX.save.set('route', RS); } catch (e) { XX.logErr('routeLife.save', e); } }
function loadRoute() {
  const r = XX.save.get('route', null);
  if (isObj(r) && typeof r.stage === 'string') { RS = fixR(r); MIG = null; return 'loaded'; }
  const t = townState(), hasSave = !!(XX.save.get('town', null) || XX.save.get('player', null) || XX.save.get('pos', null));
  const sect = !t || !!t.sect;
  if (sect) { RS = allCleared(blankR('done')); MIG = 'done'; }
  else if ((t.main | 0) >= 8) { RS = blankR('forest'); MIG = 'main8'; }
  else { RS = blankR('none'); MIG = 'mortal'; }
  if (!hasSave) { MIG = null; return 'fresh'; }        // nothing saved yet: do not create a save (the title keeps "new game" only)
  RS.notes.mig = MIG; rsave();
  return MIG;
}
loadRoute();
const joined = () => { const t = townState(); return !!(t && t.sect) || RS.stage === 'done'; };

// ---- position fixes for saves made before the route geography (§6.5) ----
const CLOUD_Y = (W.cloudSea && W.cloudSea.y) != null ? W.cloudSea.y : -12;
function inRift(x, z) {
  const rf = R.rift; if (!rf || !rf.pts) return false; const pts = rf.pts, hw = rf.hw || 8;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], ax = a[0] != null ? a[0] : a.x, az = a[1] != null ? a[1] : a.z, bx = b[0] != null ? b[0] : b.x, bz = b[1] != null ? b[1] : b.z;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / l2; t = clamp(t, 0, 1);
    if (hyp(x - ax - dx * t, z - az - dz * t) < hw) return true;
  }
  return false;
}
function validAt(x, z, mortal) {
  if (!isFinite(x) || !isFinite(z)) return false;
  const g = gY(x, z); if (!(g > CLOUD_Y + 8)) return false;
  if (inRift(x, z)) return false;
  for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) if (abs(gY(x + dx, z + dz) - g) > 2.4) return false;
  try { const o = { x, y: g, z }; if (XX.collide && XX.collide(o, .32) && hyp(o.x - x, o.z - z) > .05) return false; } catch (e) { /* colliders optional */ }
  if (mortal && R.isRouteLocked && R.isRouteLocked(x, z)) return false;
  return true;
}
function fixPos() {
  if (!MIG) return null;
  const p = XX.save.get('pos', null); let out = null;
  if (p && isFinite(p.x) && isFinite(p.z)) {
    const yaw = isFinite(p.yaw) ? p.yaw : 0;
    if (MIG === 'done') {
      out = validAt(p.x, p.z, false) ? { x: p.x, z: p.z, yaw } : { x: SECT0.x, z: SECT0.z, yaw: SECT0.yaw || 0 };
    } else {
      const WT = W.town, inTown = !!(WT && WT.isTown && WT.isTown(p.x, p.z));
      if (inTown && validAt(p.x, p.z, false)) out = { x: p.x, z: p.z, yaw };
      else if (validAt(p.x, p.z, true)) out = { x: p.x, z: p.z, yaw };
      else if (MIG === 'main8') { out = { x: 0, z: -201, yaw: 0 }; RS.notes.collapse = 1; }    // 望鎮台, facing north
      else out = { x: 0, z: -222, yaw: PI };
    }
    out.y = +(gY(out.x, out.z) + .05).toFixed(2); out.x = +(+out.x).toFixed(2); out.z = +(+out.z).toFixed(2); out.yaw = +(+out.yaw).toFixed(3);
    try { XX.save.set('pos', out); } catch (e) { XX.logErr('routeLife.pos', e); }
  } else if (MIG === 'main8') RS.notes.collapse = 1;      // no position: still tell the main-8 player why the old way is gone
  RS.notes.posFix = out ? [out.x, out.z] : 0; MIG = null; rsave();
  try { XX.save.flush && XX.save.flush(); } catch (e) { /* storage */ }
  return out;
}

// =====================================================================================================
// 2. stages + quest info (85-town-life delegates MAIN[8] here)
// =====================================================================================================
function setStage(s, quiet) {
  if (STAGES.indexOf(s) < 0 || RS.stage === s) return RS.stage;
  const prev = RS.stage; RS.stage = s; rsave();
  XX.emit('routeStage', s, prev);
  if (!quiet) { const q = quest(); if (q && q.title) toast('主線・' + q.title.replace(/^登仙之路・/, '') + '：' + q.text); }
  applyBarriers(false);
  return s;
}
const clearedCount = () => { let n = 0; for (const l of LAND) if (RS.cleared[l.id]) n++; return n; };
const nextLanding = () => { for (const l of LAND) if (!RS.cleared[l.id]) return l; return null; };
// trail chain 鎮西道 → 西林道 → 石龕 → 竹林徑 → 問道坪 (marker follows it 60 m ahead of the player)
const TRAIL = [];
(function buildTrail() {
  try {
    const path = id => { const p = (W.paths || []).find(q => q.id === id); return p && p.pts ? p.pts.map(a => Array.isArray(a) ? [a[0], a.length > 2 ? a[2] : a[1]] : [a.x, a.z]) : []; };
    const push = pts => { for (const a of pts) { const l = TRAIL[TRAIL.length - 1]; if (!l || hyp(l[0] - a[0], l[1] - a[1]) > .5) TRAIL.push(a); } };
    push(path('zhenxiRoad')); push(path('xilinRoad'));
    const sh = path('shrineRoad'); if (sh.length) push(sh.slice().reverse());
    const zx = path('zhuxiRoad');
    if (zx.length) { const e = TRAIL[TRAIL.length - 1] || [-160, -99]; let bi = 0, bd = 1e9; zx.forEach((a, i) => { const d = hyp(a[0] - e[0], a[1] - e[1]); if (d < bd) { bd = d; bi = i; } }); push(zx.slice(bi)); }
    push([[CAMP.x, CAMP.z]]);
    let s = 0; for (let i = 0; i < TRAIL.length; i++) { if (i) s += hyp(TRAIL[i][0] - TRAIL[i - 1][0], TRAIL[i][1] - TRAIL[i - 1][1]); TRAIL[i][2] = s; }
  } catch (e) { XX.logErr('routeLife.trail', e); TRAIL.length = 0; }
})();
const TM = { x: CAMP.x, z: CAMP.z, t: -9 };
function trailMarker() {
  if (TRAIL.length < 2) { TM.x = CAMP.x; TM.z = CAMP.z; return TM; }
  if (now() - TM.t < .5) return TM; TM.t = now();
  let bs = 0, bd = 1e9;
  for (let i = 0; i < TRAIL.length - 1; i++) {
    const a = TRAIL[i], b = TRAIL[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; const t = clamp(((P.x - a[0]) * dx + (P.z - a[1]) * dz) / l2, 0, 1);
    const d = hyp(P.x - a[0] - dx * t, P.z - a[1] - dz * t); if (d < bd) { bd = d; bs = a[2] + (b[2] - a[2]) * t; }
  }
  const s = bs + (bd > 40 ? 0 : 60), end = TRAIL[TRAIL.length - 1][2];
  if (s >= end) { TM.x = CAMP.x; TM.z = CAMP.z; return TM; }
  for (let i = 0; i < TRAIL.length - 1; i++) { const a = TRAIL[i], b = TRAIL[i + 1]; if (s <= b[2]) { const t = (s - a[2]) / ((b[2] - a[2]) || 1); TM.x = a[0] + (b[0] - a[0]) * t; TM.z = a[1] + (b[1] - a[1]) * t; break; } }
  return TM;
}
const QO = { title: '', text: '', progress: null, k: null, id: null, x: 0, y: 0, z: 0 };
const TRIAL_TXT = { root: '到測靈碑前測靈根', heart: '向玄松長老問心', duel: '上比武台，與林岫師姐比武', rite: '回雲裳處，行入門儀式' };
function trialNext() { const t = RS.trials; return !t.root ? 'root' : !t.heart ? 'heart' : !t.duel ? 'duel' : 'rite'; }
function quest() {
  const s = RS.stage; QO.progress = null; QO.k = 'pos'; QO.id = null;
  if (s === 'none' || s === 'forest') {
    const m = trailMarker(); QO.title = '登仙之路・青冥林'; QO.text = '出西柵門，穿過青冥林，往天梯腳的問道坪'; QO.x = m.x; QO.z = m.z; QO.y = gY(m.x, m.z);
  } else if (s === 'camp') { QO.title = '登仙之路・問道坪'; QO.text = '把薦書交給接引弟子雲裳，登記名冊'; QO.k = 'npc'; QO.id = 'yunshang'; }
  else if (s === 'climb') {
    const n = clearedCount(), l = nextLanding(); QO.title = '登仙之路・千級天梯'; QO.text = '登上千級天梯，擊敗攔路的競爭者（' + n + '/10）'; QO.progress = [n, 10];
    if (l) { QO.x = l.x; QO.z = l.z; QO.y = l.y; } else { QO.text = '過山門，參加選拔'; QO.x = 0; QO.z = -46; QO.y = PLAZA.y; }
  } else if (s === 'plaza') {
    const t = trialNext(), n = RS.trials.root + RS.trials.heart + RS.trials.duel; QO.title = '登仙之路・選拔'; QO.text = '選拔：' + TRIAL_TXT[t] + '（' + n + '/3）'; QO.progress = [n, 3];
    const p = t === 'root' ? PLAZA.stele : t === 'heart' ? PLAZA.elder : t === 'duel' ? PLAZA.ring : PLAZA.yunshang; QO.x = p.x; QO.z = p.z; QO.y = PLAZA.y;
  } else { QO.title = '自由修行'; QO.text = '御劍遨遊，或往後山、楓谷歷練'; QO.k = null; }
  return QO;
}

// =====================================================================================================
// 3. figures: lane B's batch when ready, else 70-enemies' primitive renderer
// =====================================================================================================
const FIGS = [];
const ES = () => XX.enemySys || null;
function mkFig(o) {
  const es = ES(), base = { T: { model: 'human', hover: 0 }, x: 0, y: 0, z: 0, yaw: 0, r: .42, h: 1.75, sc: 1, seed: rnd(), bornT: -99, dieT: -1, hitT: -9, frozen: false, air: 0, fl: 0, ph: 0, mv: 0,
    state: 'idle', stT: 0, cur: null, enrage: 0, boss: false, elite: false, phase: 1, vis: false, pose: '', look: '' };
  const f = es && es.figure ? es.figure(o) : Object.assign(base, o);
  f.figB = null; FIGS.push(f);
  if (es && es.figures && es.figures.indexOf(f) < 0) es.figures.push(f);
  return f;
}
function rmFig(f) {
  if (!f) return; f.dead = true; f.hide = true;
  const i = FIGS.indexOf(f); if (i >= 0) FIGS.splice(i, 1);
  const es = ES(); if (es && es.figures) { const j = es.figures.indexOf(f); if (j >= 0) es.figures.splice(j, 1); }
  const b = B(); if (f.figB != null && b && b.fig && b.fig.remove) { try { b.fig.remove(f.figB); } catch (e) { /* B */ } } f.figB = null;
}
// B's anim ids (folkKit.ANIM where present, else the contract numbers)
const BA = { idle: 0, walk: 1, bow: 3, cheer: 17, guard: 18, run: 19, atk1: 20, atk2: 21, atk3: 22, cast: 23, dodge: 24, hurt: 25, kneel: 26, block: 27, leapSlam: 28, throw: 29, bowFist: 30, sitDefeated: 31, cheer2: 32 };
function animId(f) {
  const kit = XX.town && XX.town.folkKit, A = (kit && kit.ANIM) || BA, g = k => A[k] != null ? A[k] : BA[k];
  if (f.pose === 'kneel') return g('kneel'); if (f.pose === 'sit') return g('sitDefeated'); if (f.pose === 'bow') return g('bowFist'); if (f.pose === 'cheer') return g('cheer2');
  if (f.state === 'windup' || f.state === 'strike' || f.state === 'recover') { const a = f.cur && f.cur.anim; return a === 'cast' ? g('cast') : a === 'spin' ? g('atk3') : a === 'dash' || a === 'thrust' ? g('atk2') : a === 'throw' ? g('throw') : g('atk1'); }
  if (f.state === 'dodge') return g('dodge'); if (f.blockT > 0) return g('block'); if (f.state === 'hurt') return g('hurt');
  if (f.mv > .6) return g('run'); if (f.mv > .05) return g('walk');
  if (f.pose === 'guard' || f.state === 'duel' || f.state === 'guard') return g('guard');
  return g('idle');
}
let bWas = false;
function syncFigs() {
  const b = B(), fig = b && b.fig;
  if (!!fig !== bWas) { bWas = !!fig; for (const f of FIGS) { f.figB = null; f.hide = false; } }
  if (!fig || !fig.add) return;
  for (const f of FIGS) {
    try {
      if (f.figB == null) { f.figB = fig.add({ who: f.who || f.name || '', look: f.look, x: f.x, y: f.y, z: f.z, yaw: f.yaw, anim: animId(f), animT: 0, scale: f.sc || 1 }); f.hide = f.figB != null; f._an = -1; }
      if (f.figB == null) continue;
      const an = animId(f); if (an !== f._an) { f._an = an; f._anT = now(); }
      const fl = clamp(1 - (now() - (f.hitT || -9)) / .16, 0, 1);
      const sp = f._sp || (f._sp = { x: 0, y: 0, z: 0, yaw: 0, anim: 0, animT: 0, hit: 0, glow: null, vis: true, cmb: 0 });     // pooled per figure (no per-frame object)
      sp.x = f.x; sp.y = f.y; sp.z = f.z; sp.yaw = f.yaw; sp.anim = an; sp.animT = now() - f._anT; sp.hit = fl; sp.glow = f.glowCol || null; sp.vis = !f.gone;
      sp.cmb = f.state === 'duel' ? 1 : 0;      // duelling: guard arms + weapon in hand while circling (figures.md fix F06)
      fig.set(f.figB, sp);
    } catch (e) { XX.logErr('routeLife.fig', e); f.figB = null; f.hide = false; }
  }
}

// =====================================================================================================
// 4. rivals 競爭者 (§4): roster, kits, entities
// =====================================================================================================
const WIN = '回去再練幾年吧。', WIN_N = '凡夫俗子，也敢擋我？';
// [realms review R1-F4] re-anchored to the measured arrival (後天 12–14, P ≈ 4.6–5.1 after the forest): L1–L5 P 4.6–6.0,
// L6–L9 6.1–7.4, L10 unchanged; lowHp .25 → .08 and exp 3 → 1.8 (the climb is no longer a level elevator: ≈ 後天 13 → 19)
const ROSTER = {
  L1: [{ name: '石小虎', title: '莽撞少年', p: 4.6, kit: 'jw', look: 'man,young,patched,headband,staff', ch: '站住！這一百級，是我石小虎先到的！', yl: '服了服了……你先請。' }],
  L2: [{ name: '柳三刀', title: '江湖浪客', p: 4.9, kit: 'jw', look: 'man,ochre,strawhat,sabre', ch: '刀口舔血十年，今日也想求個仙緣。', yl: '好身手，柳某認栽。' }],
  L3: [{ name: '靜音', title: '峨眉俗家弟子', p: 5.2, kit: 'mo', look: 'woman,young,grey,veil,staff', ch: '阿彌陀佛，請施主賜教。', yl: '施主慈悲……貧尼甘拜下風。' }],
  L4: [{ name: '趙大', title: '趙家兄弟', p: 5.3, kit: 'jw', look: 'man,stocky,blue,spear', ch: '兄弟齊心，其利斷金——上！', yl: '哥，咱們打不過……' },
    { name: '趙二', title: '趙家兄弟', p: 5.5, kit: 'jw', look: 'man,young,blue,headband,sabre', yl: '回去練好了再來！' }],
  L5: [{ name: '夜梟', title: '蒙面刺客', p: 6.0, kit: 'mu', look: 'man,black,mask,daggers2', ch: '雲深霧重，正好取你性命——開個玩笑。', yl: '嘖……下回霧再濃些。' }],
  L6: [{ name: '何青', title: '青城三秀', p: 6.1, kit: 'mo', look: 'woman,young,teal,topknot,sword', ch: '青城三秀在此，三對一，莫怪我們。', yl: '三人都攔你不住……服了。' },
    { name: '何紫', title: '青城三秀', p: 6.1, kit: 'mo', look: 'woman,young,lilac,topknot,sword' },
    { name: '何素', title: '青城三秀', p: 6.3, kit: 'mo', look: 'woman,young,white,topknot,sword' }],
  L7: [{ name: '藍鳳兒', title: '苗疆毒女', p: 6.7, kit: 'mu', look: 'woman,young,indigo,silver,fan', ch: '小哥哥，嚐嚐我的蝶粉可好？', yl: '哼，算你命大。', fan: true }],
  L8: [{ name: '鐵頭陀', title: '少林俗家・師徒', p: 7.0, kit: 'mo', look: 'man,big,monkCap,staff', ch: '灑家這條棍，專打不知天高地厚之人！', yl: '好……好俊的功夫。慧明，咱們回寺。' },
    { name: '慧明', title: '少林俗家・師徒', p: 6.5, kit: 'mo', look: 'boy,monkCap,fists', hpK: .7 }],
  L9: [{ name: '顧長風', title: '落魄劍客', p: 7.4, kit: 'jn', look: 'man,grey,topknot,sword', ch: '九百級了……你我之間，只容一人。', yl: '劍不如人，心服口服。去吧，山門就在上頭。', block: true }],
  L10: [{ name: '慕容凌霄', title: '慕容世家・天驕', p: 7.9, kit: 'sw', look: 'man,young,white,gold,topknot,sword', named: true, ch: '千級天梯，不過是我慕容凌霄的踏腳石。讓開。', taunt: '我已入先天，你拿什麼擋？', yl: '……我慕容凌霄，從不認輸。今日，例外。', block: true }]
};
const KEL = { jw: 'metal', jn: 'water', mo: 'holy_zen', mu: 'poison_yin', sw: 'metal' };
// attack defs: shape/r/angle/len/w, mult (× rival atk), wind/act/rec (s), cd (s), range (start distance), anim, extras
const KITS = {
  jw: [{ id: 'slash3', n: '三連斬', shape: 'cone', r: 3.2, angle: 110, mult: .5, hits: 3, gap: .28, wind: .7, act: .7, rec: .5, cd: 2.4, range: 3, anim: 'slash' },
    { id: 'dash', n: '突刺', shape: 'line', len: 6, w: 1.6, mult: 1.25, wind: .8, act: .25, rec: .6, cd: 5.5, range: 6.5, min: 2.5, anim: 'dash', dash: 5 },
    { id: 'whirl', n: '旋風斬', shape: 'circle', r: 3, mult: 1.1, wind: .85, act: .35, rec: .7, cd: 8, range: 2.6, anim: 'spin' }],
  jn: [{ id: 'palm', n: '排雲掌', shape: 'line', len: 8, w: 2, mult: 1.15, wind: .75, act: .3, rec: .55, cd: 3, range: 7.5, anim: 'cast' },
    { id: 'burst', n: '氣爆', shape: 'circle', r: 4, mult: 1.05, kb: 6, wind: .85, act: .3, rec: .7, cd: 7, range: 3.2, anim: 'cast' },
    { id: 'rage', n: '運功', buff: 'atk', wind: .6, act: .2, rec: .3, cd: 16, range: 99, anim: 'cast' },
    { id: 'cut', n: '劍斬', shape: 'cone', r: 3, angle: 100, mult: .95, wind: .65, act: .25, rec: .5, cd: 2.2, range: 2.8, anim: 'slash' }],
  mo: [{ id: 'sweep', n: '橫掃', shape: 'cone', r: 3.5, angle: 150, mult: 1.05, wind: .75, act: .3, rec: .6, cd: 2.6, range: 3.2, anim: 'slash' },
    { id: 'bell', n: '金鐘罩', shield: .15, wind: .6, act: .2, rec: .3, cd: 99, once: true, range: 99, anim: 'cast', at: .85 },
    { id: 'heal', n: '回春', heal: .2, wind: .9, act: .2, rec: .4, cd: 99, once: true, range: 99, anim: 'cast', at: .5 },
    { id: 'jab', n: '點刺', shape: 'line', len: 4.5, w: 1.2, mult: .9, wind: .65, act: .25, rec: .5, cd: 3.5, range: 4.2, anim: 'thrust' }],
  mu: [{ id: 'flurry', n: '亂刃', shape: 'cone', r: 2.5, angle: 100, mult: .45, hits: 3, gap: .2, status: { id: 'poison', stacks: 1, chance: .5 }, wind: .65, act: .6, rec: .5, cd: 2.4, range: 2.4, anim: 'slash' },
    { id: 'blink', n: '影步', blink: true, shape: 'cone', r: 2.6, angle: 120, mult: 1.1, wind: .45, act: .25, rec: .6, cd: 7, range: 9, min: 3, anim: 'thrust' },
    { id: 'fan', n: '蝶粉扇', shape: 'cone', r: 6, angle: 60, mult: 1, status: { id: 'poison', stacks: 2, chance: .8 }, wind: .8, act: .3, rec: .6, cd: 5, range: 5.5, anim: 'cast' }],
  sw: [{ id: 'fly', n: '飛劍', shape: 'line', len: 12, w: 1.4, mult: 1.2, wind: .75, act: .3, rec: .5, cd: 3.2, range: 11, anim: 'cast' },
    { id: 'ring', n: '劍環', shape: 'circle', r: 5, mult: 1.1, wind: .9, act: .35, rec: .7, cd: 7, range: 4, anim: 'spin' },
    { id: 'cut', n: '劍斬', shape: 'cone', r: 3, angle: 100, mult: .95, wind: .65, act: .25, rec: .45, cd: 2, range: 2.8, anim: 'slash' },
    { id: 'wan', n: '萬劍', wan: true, mult: .85, wind: .6, act: 1, rec: .6, cd: 9, range: 99, anim: 'cast', ph: 2 }]
};
// tuning (balance bots: tools in docs/modules/route.md §13)
const RT = { hpMul: 1.7, atkMul: 1, defMul: 1.1, namedHp: 2.2, namedAtk: 1.25, speed: 3.3, gcd: .75, exp: 1.8, namedExp: 2.5, dodge: .25, dodgeCd: 4, stagger: .12, healBack: .35,
  linLv: 8, linAtk: .85, linHp: 4.5, lowHp: .08, spawnR: 90, despawnR: 115 };
const RIV = [];          // live rival entities (landing or ring)
let DUEL = null;         // { kind:'land'|'ring', land, rivals[], t0, tokens }
function rivalStats(lv, named, hpK, atkK) {
  const es = ES(); const s = es && es.stats ? es.stats({ hp: 1, atk: 1, def: 1, mdef: 1 }, lv, false) : { hp: 60 + lv * 40, atk: 6 + lv * 3, def: 5 + lv * 2, mdef: 5 + lv * 2 };
  return { hp: Math.round(s.hp * RT.hpMul * (named ? RT.namedHp : 1) * (hpK || 1)), atk: s.atk * RT.atkMul * (named ? RT.namedAtk : 1) * (atkK || 1), def: Math.round(s.def * RT.defMul), mdef: Math.round(s.mdef * RT.defMul) };
}
let rid = 0;
const RLM = () => (XX.realm && XX.realm.ready ? XX.realm : null);
function rlabel(p) { try { const r = RLM(); return r ? r.label(p).text : null; } catch (e) { return null; } }
function mkRival(def, x, z, y, yaw, land, o) {
  o = o || {};
  const p = +(def.p != null ? def.p : def.lv) || 1, lv = Math.round(p), st = rivalStats(p, def.named, (o.hpK || 1) * (def.hpK || 1) * (1 + RT.lowHp * max(0, 6.5 - p)), o.atkK);
  // [realms STEP 4] lowHp: the 後天 entry (+3 all) makes a 後天 3–14 player hit ≈ 30–50 % harder than the old Lv 3–7 one, so
  // the low landings get extra hp (TTK back inside the old §13.6 table ± 30 %); no effect from P 6.5 up   // [realms STEP 4] float power P (§7.3)
  const e = mkFig({ look: def.look, x, y, z, yaw, pose: 'guard' });
  Object.assign(e, {
    id: 'rv' + (++rid), kind: 'rival', rival: true, rd: def, name: def.name,    // roster record is `rd`: `def` is the defence stat (60-combat)
    title: def.title, lv, land, element: KEL[def.kit] || 'physical', kit: KITS[def.kit] || KITS.jw,
    hp: st.hp, hpMax: st.hp, atk: st.atk, def: st.def, mdef: st.mdef, alive: true, statuses: [], sa: def.named ? 1 : 0, noKill: true, elite: !def.named, boss: !!def.named,
    named: !!def.named, chip: land ? (def.named ? '天驕' : '競者') : '比武', reach: 1.9, atkable: true, hx: x, hz: z, hyaw: yaw, state: 'guard', stT: 0, cds: {}, cdG: 0, strikes: [], side: rnd() < .5 ? -1 : 1, orbit: rnd() * TAU,
    dodgeT: -9, blockT: 0, buffT: 0, used: {}, yielded: false, kvx: 0, kvz: 0, top: y + 1.75, phase: 1, phT: 0, wanT: 0,
    onHit: rivalHit, onYield: rivalYield,
    p, yao: false, rl: rlabel(p)                     // [realms STEP 4] rivals are humans (a 凡人 could hurt them); plate label cached
  });
  RIV.push(e);
  if (XX.enemies.indexOf(e) < 0) XX.enemies.push(e);
  return e;
}
function unlistRival(e) { const i = XX.enemies.indexOf(e); if (i >= 0) XX.enemies.splice(i, 1); }
function rmRival(e) { cancelStrikes(e); unlistRival(e); e.alive = false; const i = RIV.indexOf(e); if (i >= 0) RIV.splice(i, 1); rmFig(e); if (e.named && e.bossOn) { e.bossOn = false; XX.emit('bossEnd', e, false); XX.emit('rivalBossEnd', e); } }
function cancelStrikes(e) { for (const s of e.strikes) { try { s.cancel(); } catch (er) { /* fx */ } } e.strikes.length = 0; }
function bark(e, line, col) { if (!line) return; if (XX.hero && XX.hero.fmt) line = XX.hero.fmt(line); toast(e.name + '：「' + line + '」'); floatAt(e.x, e.y + 2.3, e.z, line.length > 12 ? line.slice(0, 12) + '…' : line, col || '#fff1c8', .85); }

// ---- landing rectangles ----
function inLanding(l, x, z, y, m) {
  if (y != null && abs(y - l.y) > 2.6) return false;
  const p = PADOF[l.id]; m = m || 0;
  if (!p) return hyp(x - l.x, z - l.z) < (l.r || 10) + m;
  const dx = x - p.x, dz = z - p.z, a = dx * p.ux + dz * p.uz, b = -dx * p.uz + dz * p.ux;
  return abs(a) <= p.hl + m && abs(b) <= p.hw + m;
}
function clampLanding(l, e) {
  const p = PADOF[l.id];
  if (!p) { const r = (l.r || 10) - 1.2, dx = e.x - l.x, dz = e.z - l.z, d = hyp(dx, dz); if (d > r) { e.x = l.x + dx / d * r; e.z = l.z + dz / d * r; } if (l.id === 'L10' && e.z > -52.6) e.z = -52.6; return; }
  const dx = e.x - p.x, dz = e.z - p.z; let a = dx * p.ux + dz * p.uz, b = -dx * p.uz + dz * p.ux;
  a = clamp(a, -p.hl + .6, p.hl - .6); b = clamp(b, -p.hw + .6, p.hw - .6);
  e.x = p.x + a * p.ux - b * p.uz; e.z = p.z + a * p.uz + b * p.ux;
}

// ---- spawn / despawn landing rivals ----
function spawnLanding(l) {
  const ros = ROSTER[l.id]; if (!ros) return;
  ros.forEach((d, i) => { const g = l.guard[i] || l.guard[0]; const e = mkRival(d, g.x + (l.guard[i] ? 0 : i * 1.5), g.z, l.y, g.yaw, l); e.gi = i; });
}
function rivalsOf(id) { const out = []; for (const e of RIV) if (e.land && e.land.id === id) out.push(e); return out; }
function landingTick() {
  const st = RS.stage;
  if (st !== 'climb') {          // only the climb stage holds landing rivals (sat-aside losers excepted)
    for (let i = RIV.length - 1; i >= 0; i--) { const e = RIV[i]; if (e.land && !e.yielded) rmRival(e); }
  } else {
    const l = nextLanding();
    if (l && !rivalsOf(l.id).length) { const d = hyp(P.x - l.x, P.z - l.z); if (d < RT.spawnR && abs(P.y - l.y) < 70) spawnLanding(l); }
  }
  for (let i = RIV.length - 1; i >= 0; i--) {
    const e = RIV[i]; if (!e.land) continue;
    const d = hyp(P.x - e.x, P.z - e.z) + abs(P.y - e.y) * .5;
    if ((e.yielded && d > 60) || d > RT.despawnR) rmRival(e);
  }
}

// ---- rival reactions ----
function rivalHit(dealt, info) {
  const e = this; if (e.yielded) return;
  if (e.blockT > 0 && !(info && info.dot)) {
    if (dealt >= e.hpMax * RT.stagger) { e.blockT = 0; stagger(e); floatAt(e.x, e.y + 2, e.z, '破防', '#ffd9a0', .9); }
    else { const back = Math.round(dealt * .6); e.hp = min(e.hpMax, e.hp + back); floatAt(e.x, e.y + 2.1, e.z, '格擋', '#cfd8e8', .85); }
  } else if (!e.named && e.state === 'windup' && !(info && info.dot) && dealt >= e.hpMax * RT.stagger) stagger(e);
  else if (e.rd.block && e.state === 'duel' && !(info && info.dot) && rnd() < .3 && now() > (e.blockCd || 0)) { e.blockT = 1; e.blockCd = now() + 4; }
  if (!DUEL && e.state === 'guard' && e.land && RS.stage === 'climb' && e.land === nextLanding()) startDuel(e.land);
  if (e.named && e.phase === 1 && e.hp <= e.hpMax * .5) phase2(e);
}
function stagger(e) { cancelStrikes(e); e.state = 'recover'; e.stT = 0; e.recDur = .5; e.cur = e.cur || null; e.cdG = now() + .6; }
function phase2(e) {
  e.phase = 2; e.phT = now(); e.glowCol = [.75, .7, 1, .8]; e.glow = true; e.wanT = now() + 1.5; e.phantT = now() + 2;
  bark(e, e.rd.taunt, '#e6dcff'); banner(e.name, '家傳飛劍', 'gold');
  try { FX.pillar && FX.pillar({ x: e.x, z: e.z, y: e.y, r: 1.2, h: 7, element: 'lilac', dur: 1.2 }); } catch (er) { /* fx */ }
  XX.emit('bossPhase', e, 2);
}
function rivalYield(info) {
  const e = this; if (e._yd) return;          // (60-combat sets e.yielded before it calls onYield)
  e._yd = true; e.yielded = true; cancelStrikes(e); e.state = 'yield'; e.stT = 0; e.pose = 'kneel'; e.invuln = 999; e.cur = null; e.blockT = 0; e.glow = false; e.glowCol = null;
  unlistRival(e);
  if (e.named && e.bossOn) { e.bossOn = false; XX.emit('bossEnd', e, true); XX.emit('rivalBossEnd', e); }
  // [L-2] landing XP is paid once per rival slot (RS.paid): losing on purpose re-arms yielded rivals but never pays them again
  const pk = e.land ? e.land.id + ':' + (e.gi | 0) : null;
  // [realms STEP 4] E(P) · 3 (named × 2.5), split by 主修 (§7.3); a slot counts as paid only when 修為 was actually paid
  try { const r = RLM(), ex = Math.round((r ? r.E(e.p || e.lv) : 10 * Math.pow(e.p || e.lv, 1.5)) * RT.exp * (e.named ? RT.namedExp : 1)); if (ex > 0 && !e.noExp && !(pk && RS.paid[pk])) { const g = r ? r.gain(ex, 'rival') : C.gainExp(ex); if (g > 0) { if (pk) { RS.paid[pk] = 1; rsave(); } floatAt(e.x, e.y + 1.8, e.z, '修為 +' + (r ? g : ex), '#d9c8ff', .85); } } } catch (er) { XX.logErr('routeLife.exp', er); }
  XX.emit('rivalYield', e, info && info.ringOut ? 'ring' : 'hp');
  if (e.rd.yl) bark(e, e.rd.yl, '#ffe7a6');
  if (DUEL && DUEL.custom) {
    if (DUEL.kind === 'ring') customRingWon(e);
    else if (DUEL.rivals.every(r => r.yielded)) customDuelWon();
  }
  else if (DUEL && DUEL.kind === 'land') { if (DUEL.rivals.every(r => r.yielded)) landingWon(DUEL.land); }
  else if (DUEL && DUEL.kind === 'ring') ringWon(e);
  else if (!DUEL && e.land && RS.stage === 'climb' && e.land === nextLanding() && rivalsOf(e.land.id).every(r => r.yielded)) landingWon(e.land);   // beaten outside a duel
  else if (!DUEL && e.land && !e.aside) e.aside = asideSpot(e.land, e.gi | 0);     // [L-3] a lone loser walks off the fighting floor
}
function customRingWon(e) {
  const d = DUEL; DUEL = null;
  const b = B(); try { b && b.ring && b.ring.active && b.ring.active(false); } catch (er) { /* B */ }
  banner('比武・勝', e.ringOut ? e.name + '出界' : e.name + '認輸', 'gold');
  try { d && d.onWin && d.onWin(e); } catch (er) { XX.logErr('routeLife.customRingWon', er); }
  setTimeout(() => { try { for (const r of (d ? d.rivals : [e])) rmRival(r); } catch (er) { /* */ } }, 2400);
}
function customDuelWon() {
  const d = DUEL; endDuel();
  try { d && d.onWin && d.onWin(d.rivals); } catch (er) { XX.logErr('routeLife.customDuelWon', er); }
  setTimeout(() => { try { for (const r of (d ? d.rivals : [])) rmRival(r); } catch (er) { /* */ } }, 2600);
}

// ---- duel control ----
function startDuel(l) {
  if (DUEL) return;
  const rv = rivalsOf(l.id).filter(e => !e.yielded); if (!rv.length) return;
  DUEL = { kind: 'land', land: l, rivals: rv, t0: now(), tokens: rv.length >= 3 ? 2 : 1, n: (l.step / 100) | 0 };
  const lead = rv[0];
  for (const e of rv) { e.state = 'challenge'; e.stT = 0; e.pose = 'bow'; e.yaw = Math.atan2(P.x - e.x, P.z - e.z); }
  bark(lead, lead.rd.ch);
  const head = rv.length > 1 ? lead.rd.title : lead.rd.title + '　' + lead.name;
  banner(l.id === 'L10' ? '山門前' : '第' + NUM[DUEL.n] + '百級', head, l.id === 'L10' ? 'gold' : undefined);
  if (lead.named) { lead.bossOn = true; XX.emit('bossStart', lead); XX.emit('rivalBoss', lead); }
  XX.emit('landingEnter', l.id); XX.emit('duelStart', l.id, rv.length);
}
function endDuel() { const d = DUEL; DUEL = null; if (d) for (const e of d.rivals) { if (e.named && e.bossOn) { e.bossOn = false; XX.emit('bossEnd', e, false); XX.emit('rivalBossEnd', e); } } }
function asideSpot(l, i) {
  const p = PADOF[l.id];
  if (p) { const s = (i % 2 ? 1 : -1) * (p.hw - 1.1), a = -p.hl * .3 + (i >> 1) * 1.2; return { x: p.x + p.ux * a - p.uz * s, z: p.z + p.uz * a + p.ux * s }; }
  return { x: l.x + (i - 1) * 3, z: l.z - 4 };
}
function resetRivals(d, full) {
  for (const e of d.rivals) {
    if (e.yielded && !full) { if (!e.aside && e.land) e.aside = asideSpot(e.land, e.gi | 0); continue; }   // [L-3] the beaten one sits aside
    if (full && e.yielded) { e.yielded = false; e._yd = false; e.invuln = 0; e.aside = null; if (XX.enemies.indexOf(e) < 0) XX.enemies.push(e); }
    cancelStrikes(e); e.state = 'reset'; e.stT = 0; e.pose = 'guard'; e.cur = null; e.blockT = 0; e.kvx = e.kvz = 0; e.statuses.length = 0;
    if (full) { e.invuln = 0; e.hp = e.hpMax; e.x = e.hx; e.z = e.hz; e.yaw = e.hyaw; e.state = 'guard'; e.shield = 0; e.used = {}; e.phase = 1; e.glow = false; e.glowCol = null; e.taunted = false; }
  }
}
function landingWon(l) {
  const first = !RS.cleared[l.id]; RS.cleared[l.id] = 1; rsave();
  const d = DUEL; endDuel();
  setBarrier(l.id, true, false);
  const n = (l.step / 100) | 0, all = rivalsOf(l.id), lead = (d && d.rivals[0]) || all[0];
  banner('勝', (lead ? (all.length > 1 ? lead.rd.title : lead.name) : '') + '認輸', 'gold');
  if (first && (l.id === 'L5' || l.id === 'L10')) { const t = TL(); try { if (t) { t.give('pill_12', 1); toast('獲得 少林小還丹'); } } catch (e) { /* town */ } }
  if (first && l.id === 'L5') { const t = TL(); try { if (t && t.give('pill_02', 1)) toast('獲得 先天引氣破關丹'); } catch (e) { /* town */ } }     // [realms STEP 4] §7.4
  if (l.id === 'L10') setTimeout(() => { try { banner('山門已開', '過山門，參加選拔', 'gold'); } catch (e) { /* hud */ } }, 1600);
  else if (n < 10) toast('勝・第' + NUM[n] + '關　結界已開，往第' + NUM[n + 1] + '百級');
  // losers walk aside and sit
  for (const e of rivalsOf(l.id)) if (!e.aside) e.aside = asideSpot(l, e.gi | 0);
  XX.emit('landingCleared', l.id, clearedCount());
  try { XX.save.flush && XX.save.flush(); } catch (e) { /* storage */ }
}
function lose() {
  const d = DUEL; if (!d) return false;
  PL.invuln = max(PL.invuln || 0, 2.2);
  for (const e of d.rivals) { cancelStrikes(e); if (!e.yielded) { e.invuln = 3; e.state = 'challenge'; e.stT = -9; e.pose = 'guard'; } }
  const lead = d.rivals.find(e => !e.yielded) || d.rivals[0];
  XX.emit('rivalWin', d.kind === 'ring' ? 'ring' : d.land ? d.land.id : 'ch1');
  if (lead) bark(lead, lead.named ? WIN_N : lead.rd.win || WIN, '#ffb4a4');
  const mid = () => {
    try {
      if (d.custom) {
        if (d.kind === 'ring') {
          const rg = PLAZA.ring, a = Math.atan2(PLAZA.elder.x - rg.x, PLAZA.elder.z - rg.z), x = rg.x + sin(a) * (rg.r + 1.6), z = rg.z + cos(a) * (rg.r + 1.6);
          XX.teleport(x, z, a + PI); toast('玄松長老：「穩住心神，再來。」');
          const b = B(); try { b && b.ring && b.ring.active && b.ring.active(false); } catch (er) { /* B */ }
        } else if (d.retreat) {
          XX.teleport(d.retreat.x, d.retreat.z, d.retreat.yaw || 0);
          toast('戰局不利，暫退調息……');
        }
        for (const r of d.rivals) rmRival(r);
        endDuel();
        try { d.onLose && d.onLose(); } catch (er) { XX.logErr('routeLife.customLose', er); }
      } else if (d.kind === 'ring') {
        const rg = PLAZA.ring, a = Math.atan2(PLAZA.elder.x - rg.x, PLAZA.elder.z - rg.z), x = rg.x + sin(a) * (rg.r + 1.6), z = rg.z + cos(a) * (rg.r + 1.6);
        XX.teleport(x, z, a + PI); toast('玄松長老：「再來。」');
        ringReset(true);
      } else {
        if (RS.cleared[d.land.id]) { PL.hp = max(PL.hp, Math.round(PL.hpMax * .6)); return; }   // won during the fade
        const l = d.land, idx = LAND.indexOf(l), prev = idx > 0 ? LAND[idx - 1] : null, b = prev && RS.cleared[prev.id] ? prev.back : null;
        if (b) XX.teleport(b.x, b.z, b.yaw, prev.y + .05); else XX.teleport(FOOT.x + 2, FOOT.z, Math.atan2(LAND[0].x - FOOT.x, LAND[0].z - FOOT.z));
        const n = prev ? (prev.step / 100) | 0 : 0;
        toast(n ? '技不如人，退回第' + NUM[n] + '百級……調息再戰。' : '技不如人，退回天梯腳……調息再戰。');
        resetRivals(d, true); endDuel();
      }
      PL.hp = max(PL.hp, Math.round(PL.hpMax * .6)); PL.mp = max(PL.mp, Math.round(PL.mpMax * .6)); PL.invuln = 1.5;
      if (PL.statuses) PL.statuses.length = 0;
    } catch (e) { XX.logErr('routeLife.lose', e); }
  };
  try { if (XX.ui && XX.ui.fade) XX.ui.fade(1100, mid); else mid(); } catch (e) { mid(); }
  return true;
}
// the death guard (60-combat §6.4): a lethal hit inside a rival duel knocks the player back instead
C.deathGuard = function (o) {
  if (!DUEL || PL.dead) return false;
  if (DUEL.kind === 'land' && !(abs(P.y - DUEL.land.y) < 6 && hyp(P.x - DUEL.land.x, P.z - DUEL.land.z) < 30)) return false;
  if (DUEL.kind === 'ring' && hyp(P.x - PLAZA.ring.x, P.z - PLAZA.ring.z) > PLAZA.ring.r + 8) return false;
  if (DUEL.kind === 'ch1' && DUEL.arena && hyp(P.x - DUEL.arena.x, P.z - DUEL.arena.z) > (DUEL.arena.r || 24) + 10) return false;
  if (DUEL.losing) return true;
  DUEL.losing = true; return lose();
};

// ---- per-rival AI ----
function canAttack(e) { if (!DUEL) return false; let n = 0; for (const r of DUEL.rivals) if (r !== e && (r.state === 'windup' || r.state === 'strike')) n++; return n < DUEL.tokens; }
function pickAttack(e, d) {
  const tm = now(); let best = null, bw = 0;
  for (const a of e.kit) {
    if (a.ph && e.phase < a.ph) continue;
    if ((e.cds[a.id] || 0) > tm) continue;
    if (a.once && e.used[a.id]) continue;
    if (a.at != null && e.hp > e.hpMax * a.at) continue;
    if (a.buff && e.buffT > tm) continue;
    if (d > a.range + .4 || (a.min && d < a.min)) continue;
    const w = (a.heal || a.shield ? 4 : a.wan ? 3 : 1) * (.6 + rnd());
    if (w > bw) { bw = w; best = a; }
  }
  return best;
}
function startAtk(e, a) {
  const tm = now(); e.cds[a.id] = tm + a.cd * (.9 + rnd() * .25); if (a.once) e.used[a.id] = 1;
  e.cur = a; e.state = 'windup'; e.stT = 0; e.windDur = a.wind * (e.phase >= 2 ? .8 : 1); e.actDur = a.act; e.recDur = a.rec; e.cdG = tm + RT.gcd + a.wind + a.act + a.rec;
  const yaw = Math.atan2(P.x - e.x, P.z - e.z); e.yaw = yaw; e.ayaw = yaw;
  const atk = e.atk * (e.buffT > tm ? 1.2 : 1), el = a.el || e.element, y = e.y;
  try {
    if (a.buff) { FX.glow && FX.glow({ x: e.x, y: y + 1, z: e.z, r: 1.4, dur: .8, element: el }); return; }
    if (a.shield || a.heal) { FX.lotus && FX.lotus({ x: e.x, y, z: e.z, r: 1.4, dur: 1.2, element: 'holy_zen' }); return; }
    if (a.blink) { FX.burst && FX.burst(e.x, y + .9, e.z, 1.2, 'poison_yin', .8); return; }
    if (a.wan) {
      for (let k = 0; k < 3; k++) { const an = rnd() * TAU, rr = k ? 2 + rnd() * 2 : 0, x = P.x + sin(an) * rr, z = P.z + cos(an) * rr; e.strikes.push(C.enemyStrike({ from: e, dmg: atk * a.mult, element: 'metal', shape: 'circle', x, z, y: P.y, r: 2.5, delay: .7 + k * .35 })); }
      return;
    }
    const hits = a.hits || 1;
    for (let k = 0; k < hits; k++) {
      const base = { from: e, dmg: atk * a.mult, element: el, kb: a.kb || 0, status: a.status, delay: e.windDur + k * (a.gap || 0), y };
      if (a.dash) continue;
      if (a.shape === 'circle') e.strikes.push(C.enemyStrike(Object.assign(base, { shape: 'circle', x: e.x, z: e.z, r: a.r })));
      else if (a.shape === 'line') e.strikes.push(C.enemyStrike(Object.assign(base, { shape: 'line', x: e.x, z: e.z, yaw, len: a.len, w: a.w })));
      else e.strikes.push(C.enemyStrike(Object.assign(base, { shape: 'cone', x: e.x, z: e.z, yaw, r: a.r, angle: a.angle })));
    }
    if (a.dash) e.strikes.push(C.enemyStrike({ from: e, dmg: atk * a.mult, element: el, kb: 3, shape: 'line', x: e.x, z: e.z, y, yaw, len: a.len, w: a.w, delay: e.windDur }));
  } catch (er) { XX.logErr('routeLife.attack', er); }
}
function landAt(e, a) {      // effects at the strike moment
  const tm = now();
  if (a.buff) { e.buffT = tm + 6; floatAt(e.x, e.y + 2.1, e.z, a.n, '#ffd9a0', .9); }
  else if (a.shield) { e.shield = Math.round(e.hpMax * a.shield); floatAt(e.x, e.y + 2.1, e.z, a.n, '#ffe7a6', .9); try { FX.bubble && FX.bubble({ x: e.x, y: e.y, z: e.z, r: 1.2, dur: 3, element: 'holy_zen', follow: e }); } catch (er) { /* fx */ } }
  else if (a.heal) { e.hp = min(e.hpMax, e.hp + e.hpMax * a.heal); floatAt(e.x, e.y + 2.1, e.z, '+' + Math.round(e.hpMax * a.heal), '#9fe8a0', 1); }
  else if (a.blink) {
    const bx = P.x - sin(P.yaw || 0) * 1.8, bz = P.z - cos(P.yaw || 0) * 1.8; e.x = bx; e.z = bz; clampArena(e);
    try { FX.burst && FX.burst(e.x, e.y + .9, e.z, 1.2, 'poison_yin', .8); } catch (er) { /* fx */ }
    const yaw = Math.atan2(P.x - e.x, P.z - e.z); e.yaw = yaw;
    e.strikes.push(C.enemyStrike({ from: e, dmg: e.atk * a.mult, element: 'poison_yin', shape: 'cone', x: e.x, z: e.z, y: e.y, yaw, r: a.r, angle: a.angle, delay: .3, status: { id: 'poison', stacks: 1, chance: .6 } }));
  } else if (a.dash) { e.dashV = a.dash / max(.1, a.act); }
  if (a.n && (a.anim === 'cast' || a.wan)) floatAt(e.x, e.y + 2.2, e.z, a.n, '#f4e6c4', .8);
}
function clampArena(e) {
  if (e.ring) { const rg = PLAZA.ring, dx = e.x - rg.x, dz = e.z - rg.z, d = hyp(dx, dz), r = rg.r - .8; if (d > r && !e.ringOut) { e.x = rg.x + dx / d * r; e.z = rg.z + dz / d * r; } }
  else if (e.land) clampLanding(e.land, e);
  else if (e.arena) { const ar = e.arena, dx = e.x - ar.x, dz = e.z - ar.z, d = hyp(dx, dz), r = (ar.r || 16) - 1; if (d > r) { e.x = ar.x + dx / d * r; e.z = ar.z + dz / d * r; } }
}
function rivalTick(e, dt) {
  const tm = now(); e.stT += dt; e.blockT = max(0, e.blockT - dt); if (e.invuln > 0 && e.invuln < 900) e.invuln = max(0, e.invuln - dt);
  const dx = P.x - e.x, dz = P.z - e.z, d = hyp(dx, dz); let sp = 0;
  switch (e.state) {
    case 'guard': e.pose = 'guard'; e.yaw += (e.hyaw - e.yaw) * min(1, dt * 3); if (d < 9) e.yaw = Math.atan2(dx, dz); break;
    case 'challenge': if (e.stT > 1.2) { e.state = 'duel'; e.stT = 0; e.pose = ''; } break;
    case 'reset': {
      const hx = e.hx - e.x, hz = e.hz - e.z, hd = hyp(hx, hz); e.hp = min(e.hpMax, e.hp + e.hpMax * RT.healBack * dt);
      if (hd > .3) { sp = min(RT.speed, hd * 3); e.x += hx / hd * sp * dt; e.z += hz / hd * sp * dt; e.yaw = Math.atan2(hx, hz); } else if (e.hp >= e.hpMax) { e.state = 'guard'; e.yaw = e.hyaw; }
      break;
    }
    case 'duel': {
      e.pose = '';
      if (e.stT < .2) break;
      const a = tm >= e.cdG && canAttack(e) ? pickAttack(e, d) : null;
      if (a) { startAtk(e, a); break; }
      // movement: approach to the preferred range, strafe around the player
      const pref = e.rd.kit === 'sw' || e.rd.kit === 'jn' ? 5.5 : e.rd.kit === 'mu' && e.rd.fan ? 4.5 : 2.4, wait = !canAttack(e) || tm < e.cdG;
      const want = wait ? pref + 1.5 : pref;
      let vx = 0, vz = 0;
      if (d > want + .4) { vx = dx / d; vz = dz / d; } else if (d < want - 1) { vx = -dx / d; vz = -dz / d; }
      e.orbit += dt * .6 * e.side; if (rnd() < dt * .2) e.side = -e.side;
      vx += -dz / (d || 1) * e.side * .55; vz += dx / (d || 1) * e.side * .55;
      if (e.land || e.ring) {   // stay off the rim: a ranged rival kiting to the edge backs the player out of the arena / off the dais
        const pc = e.land ? PADOF[e.land.id] : null, rg = PLAZA.ring, cx = e.ring ? rg.x : pc ? pc.x : e.land.x, cz = e.ring ? rg.z : pc ? pc.z : e.land.z;
        const rad = e.ring ? (rg.r || 8) - 1 : pc ? min(pc.hl, pc.hw) : (e.land.arenaR || 8);
        const ox = cx - e.x, oz = cz - e.z, od = hyp(ox, oz); if (od > rad * .5) { const k = min(1.5, (od / rad - .5) * 2.5); vx += ox / od * k; vz += oz / od * k; }
      }
      const vl = hyp(vx, vz); if (vl > .01) { sp = RT.speed * (d > want + 3 ? 1 : .55); e.x += vx / vl * sp * dt; e.z += vz / vl * sp * dt; }
      e.yaw = Math.atan2(dx, dz);
      break;
    }
    case 'windup': if (e.stT >= e.windDur) { e.state = 'strike'; e.stT = 0; landAt(e, e.cur); } else e.yaw = e.cur && e.cur.shape === 'circle' ? e.yaw : e.ayaw; break;
    case 'strike':
      if (e.dashV) { const m = e.dashV * dt; e.x += sin(e.ayaw) * m; e.z += cos(e.ayaw) * m; }
      if (e.stT >= e.actDur) { e.state = 'recover'; e.stT = 0; e.dashV = 0; }
      break;
    case 'recover': if (e.stT >= (e.recDur || .4)) { e.state = 'duel'; e.stT = .2; e.cur = null; } break;
    case 'dodge': { const m = 7 * dt * (1 - e.stT / .35); e.x += e.dodX * m; e.z += e.dodZ * m; if (e.stT > .35) { e.state = 'duel'; e.stT = .2; } break; }
    case 'yield':
      e.pose = 'kneel';
      if (e.aside && e.stT > 2.2) {
        const hx = e.aside.x - e.x, hz = e.aside.z - e.z, hd = hyp(hx, hz);
        if (hd > .3) { e.pose = ''; sp = 1.6; e.x += hx / hd * sp * dt; e.z += hz / hd * sp * dt; e.yaw = Math.atan2(hx, hz); } else { e.state = 'sit'; e.pose = 'sit'; e.yaw = Math.atan2(dx, dz); }
      }
      break;
    case 'sit': e.pose = 'sit'; break;
  }
  if (e.named && e.phase >= 2 && DUEL && e.state !== 'yield' && e.state !== 'sit' && tm > e.phantT) {      // phantom swords: a line every 4 s
    e.phantT = tm + 4; const side = rnd() < .5 ? -1 : 1, ox = e.x + cos(e.yaw) * side * 2, oz = e.z - sin(e.yaw) * side * 2, yaw = Math.atan2(P.x - ox, P.z - oz);
    e.strikes.push(C.enemyStrike({ from: e, dmg: e.atk * .55, element: 'lilac', shape: 'line', x: ox, z: oz, y: e.y, yaw, len: 12, w: 1.1, delay: .55 }));
  }
  if (e.strikes.length > 6) e.strikes.splice(0, e.strikes.length - 6);
  // keep a body's distance from the player and from each other
  if (e.state !== 'yield' && e.state !== 'sit') {
    if (d < .95 && d > 1e-3) { e.x -= dx / d * (.95 - d); e.z -= dz / d * (.95 - d); }
    for (const o of RIV) { if (o === e || o.land !== e.land || o.arena !== e.arena) continue; const ox = e.x - o.x, oz = e.z - o.z, od = hyp(ox, oz); if (od < .9 && od > 1e-3) { e.x += ox / od * (.9 - od) * .5; e.z += oz / od * (.9 - od) * .5; } }
  }
  if (e.ring && !e.yielded && DUEL && DUEL.kind === 'ring') { const rg = PLAZA.ring; if (hyp(e.x - rg.x, e.z - rg.z) > rg.r + .2) { e.ringOut = true; floatAt(e.x, e.y + 2, e.z, '出界', '#ffe7a6', 1.1); rivalYield.call(e, { ringOut: true }); } }
  if (!e.yielded || e.state !== 'sit') clampArena(e);
  e.mv = sp / 3.2; e.ph += dt * sp * 2.4;
  e.y = e.ring ? gY(e.x, e.z) : e.land ? e.land.y : e.arena ? gY(e.x, e.z) : e.y; e.top = e.y + e.h;
}
function onSkillCast() {
  if (!DUEL) return;
  for (const e of DUEL.rivals) {
    if (e.state !== 'duel' || e.yielded || now() < e.dodgeT || hyp(P.x - e.x, P.z - e.z) > 9) continue;
    e.dodgeT = now() + RT.dodgeCd; if (rnd() >= RT.dodge) continue;
    const dx = P.x - e.x, dz = P.z - e.z, d = hyp(dx, dz) || 1, s = rnd() < .5 ? -1 : 1; e.dodX = -dz / d * s; e.dodZ = dx / d * s; e.state = 'dodge'; e.stT = 0; e.invuln = .35;
    try { FX.glow && FX.glow({ x: e.x, y: e.y + 1, z: e.z, r: .9, dur: .4, element: 'lilac' }); } catch (er) { /* fx */ }
  }
}
XX.on('skillCast', (sk) => {
  try { onSkillCast(); if (sk && sk.element && RS.stage !== 'done') { const n = RS.notes.el || (RS.notes.el = {}); n[sk.element] = (n[sk.element] | 0) + 1; RS.dirty = 1; } } catch (e) { XX.logErr('routeLife.skillCast', e); }
});

// =====================================================================================================
// 5. barriers (B visuals + colliders when present; own invisible colliders otherwise)
// =====================================================================================================
const OWNB = {};
function ownCollider(l) {
  let c = OWNB[l.id]; if (c) return c;
  const b = l.barrier; if (!b) return null; const ax = b.a[0], az = b.a[1], bx = b.b[0], bz = b.b[1], ux = bx - ax, uz = bz - az, L = hyp(ux, uz) || 1;
  c = OWNB[l.id] = { x: (ax + bx) / 2, z: (az + bz) / 2, hw: L / 2 + .2, hd: .35, yaw: Math.atan2(-uz / L, ux / L), top: (b.y || l.y) + 7, bot: (b.y || l.y) - 1.5, off: true, routeBarrier: l.id };
  XX.colliders.push(c);
  return c;
}
const BOPEN = {};
function barrierOpenWanted(id) { return RS.stage === 'done' || !!RS.cleared[id]; }
function setBarrier(id, open, instant) {
  BOPEN[id] = !!open; const l = LBY[id]; if (!l) return;
  const b = XX.route && XX.route.build;        // B's barrier colliders exist from its load (before `ready`)
  if (b && typeof b.setBarrier === 'function') { try { b.setBarrier(id, !!open, !!instant); } catch (e) { XX.logErr('routeLife.setBarrier', e); } if (OWNB[id]) OWNB[id].off = true; }
  else { const c = ownCollider(l); if (c) c.off = !!open; if (!instant && open) { try { const bb = l.barrier; FX.burst && FX.burst((bb.a[0] + bb.b[0]) / 2, l.y + 1.3, (bb.a[1] + bb.b[1]) / 2, 4, 'holy_zen', 1); } catch (e) { /* fx */ } } }
  if (!(b && typeof b.setBarrier === 'function')) XX.emit('barrierChanged', id, !!open);
}
function applyBarriers(instant) { for (const l of LAND) { const want = barrierOpenWanted(l.id); if (BOPEN[l.id] !== want || instant) setBarrier(l.id, want, true); } }
XX.on('routeBuildReady', () => { try { for (const k in OWNB) OWNB[k].off = true; for (const k in BOPEN) delete BOPEN[k]; applyBarriers(true); for (const f of FIGS) { f.figB = null; f.hide = false; } bWas = false; } catch (e) { XX.logErr('routeLife.buildReady', e); } });

// =====================================================================================================
// 6. 選拔 at the plaza (§5.3)
// =====================================================================================================
const PZ = { figs: [], inter: [], lin: null, chan: null, introT: 0, rite: null };
const ELEM_N = { metal: '金', wood: '木', water: '水', fire: '火', earth: '土' };
const STAT_EL = { strength: 'metal', agility: 'wood', spirit: 'water', perception: 'fire', vitality: 'earth' };
const SK_EL = { metal: 'metal', wood: 'wood', water: 'water', ice: 'water', fire: 'fire', lightning: 'fire', earth: 'earth', poison_yin: 'wood', holy_zen: 'earth' };
function computeRoot() {
  const n = RS.notes.el || {}; let best = null, bn = 0;
  for (const k in n) { const el = SK_EL[k]; if (el && n[k] > bn) { bn = n[k]; best = el; } }
  if (best && bn >= 3) return best;
  const s = (PL && PL.stats) || {}; const ks = ['strength', 'agility', 'spirit', 'perception', 'vitality', 'comprehension'].sort((a, b) => (s[b] | 0) - (s[a] | 0));
  const k = ks[0] === 'comprehension' ? ks[1] : ks[0]; return STAT_EL[k] || 'wood';
}
const HEART = { ren: { n: '仁', mods: { hpRegen: 5 }, d: '氣血回復 +5%' }, yong: { n: '勇', mods: { crit: 3 }, d: '暴擊率 +3%' }, zhi: { n: '智', mods: { cdr: 3 }, d: '冷卻縮減 +3%' } };
const NOMODS = {};
if (Array.isArray(C.modSources)) C.modSources.push(function routeHeartMods() { return (RS && RS.heart && HEART[RS.heart]) ? HEART[RS.heart].mods : NOMODS; });
const Qs = [
  { q: '若你登階途中，見競者墜崖，救是不救？', a: [['救人要緊', 'ren'], ['先勝再說，回頭再救', 'yong'], ['以繩索結陣，兩全其美', 'zhi']] },
  { q: '若宗門要你斬一隻未曾害人的妖，你斬是不斬？', a: [['問清緣由，不斬無辜', 'ren'], ['師命難違，斬', 'yong'], ['查明再議', 'zhi']] },
  { q: '修仙為何？', a: [['護佑鄉里', 'ren'], ['問鼎長生', 'yong'], ['窮究天道', 'zhi']] }
];
function dlg(seal, name, title, text, choices) { return { id: 'route', seal, name, title, text, choices: choices || [] }; }
const chc = (label, act, o) => Object.assign({ label, act }, o || {});
function talk(d) { try { XX.ui.talk(d); } catch (e) { XX.logErr('routeLife.talk', e); } return d; }
function ysDlg(msg) {
  const t = RS.trials, n = t.root + t.heart + t.duel;
  if (RS.stage === 'done') return dlg('雲', '雲裳', '接引弟子', msg || '恭喜師弟入門。外門諸事，可隨時問我。', [chc('拜謝', () => null, { pri: true })]);
  if (n >= 3) return dlg('雲', '雲裳', '接引弟子', msg || '三關已過。入門儀式這便開始——隨我來。', [chc('行入門禮', () => { startRite(); return null; }, { pri: true }), chc('稍候', () => null)]);
  return dlg('雲', '雲裳', '接引弟子', msg || '恭喜登頂。選拔共三關：測靈根、問心、比武。\n測靈碑在西，長老在北，比武台在東。', [chc('明白', () => null, { pri: true })]);
}
function elderDlg() {
  if (!RS.trials.root) return dlg('松', '玄松長老', '外門長老', '先去測靈碑前，測過靈根再來。', [chc('是', () => null, { pri: true })]);
  if (RS.trials.heart) return dlg('松', '玄松長老', '外門長老', '心性' + HEART[RS.heart].n + '，好。去比武台吧，林岫在等你。', [chc('是', () => null, { pri: true })]);
  const ans = [];
  const ask = i => {
    if (i >= Qs.length) {
      const c = { ren: 0, yong: 0, zhi: 0 }; for (const a of ans) c[a]++;
      const h = ['ren', 'yong', 'zhi'].sort((a, b) => c[b] - c[a] || ans.indexOf(a) - ans.indexOf(b))[0];
      RS.heart = h; RS.trials.heart = 1; rsave(); try { C.recalc && C.recalc(); } catch (e) { /* combat */ }
      banner('心性・' + HEART[h].n, HEART[h].d, 'gold'); XX.emit('trial', 'heart', h);
      return dlg('松', '玄松長老', '外門長老', '……心性' + HEART[h].n + '。修行路長，莫忘今日所答。去比武台吧。', [chc('拜謝長老', () => null, { pri: true })]);
    }
    const q = Qs[i]; return dlg('松', '玄松長老', '外門長老', (i ? '' : '問心無對錯，照實答便是。\n') + q.q, q.a.map(a => chc(a[0], () => { ans.push(a[1]); return ask(i + 1); })));
  };
  return ask(0);
}
function linDlg() {
  if (!RS.trials.root || !RS.trials.heart) return dlg('岫', '林岫', '雲夢外門・執劍師姐', '先過了測靈根與問心，再來比武。');
  if (RS.trials.duel) return dlg('岫', '林岫', '雲夢外門・執劍師姐', '好劍。入門之後，常來切磋。');
  return dlg('岫', '林岫', '雲夢外門・執劍師姐', '比武點到為止。能讓我認輸，或把我逼下台，便算你勝。', [chc('請師姐賜教', () => { startRing(); return null; }, { pri: true }), chc('稍候', () => null)]);
}
function steleAct() {
  if (RS.trials.root) { toast('靈根・' + (ELEM_N[RS.root] || '') + '　已測過'); return; }
  PZ.chan = { t: 0, x: P.x, z: P.z }; toast('掌貼碑面，凝神靜氣……');
}
function chanTick(dt) {
  const c = PZ.chan; if (!c) return;
  if (c.t < .3) { c.x = P.x; c.z = P.z; }          // settle (collider push-out right after the press)
  if (hyp(P.x - c.x, P.z - c.z) > 1.8 || PL.dead) { PZ.chan = null; try { XX.ui.prompt(''); } catch (e) { /* hud */ } toast('心神一散，測靈中斷。'); return; }
  c.t += dt; const k = min(1, c.t / 2.5), n = Math.round(k * 10);
  try { XX.ui.prompt('測靈根　' + '▰'.repeat(n) + '▱'.repeat(10 - n), false); } catch (e) { /* hud */ }
  if (k < 1) return;
  PZ.chan = null; try { XX.ui.prompt(''); } catch (e) { /* hud */ }
  let el = computeRoot(); if (XX.hero && XX.hero.stele) el = XX.hero.stele(el); RS.root = el; RS.trials.root = 1; rsave();
  try { PL.skillPts = (PL.skillPts | 0) + 1; C.save && C.save(); } catch (e) { /* combat */ }
  const b = B(); try { if (b && b.stele && b.stele.glow) b.stele.glow(el, 1); else FX.pillar && FX.pillar({ x: PLAZA.stele.x, z: PLAZA.stele.z, y: PLAZA.y, r: 1.3, h: 12, element: el === 'earth' ? 'earth' : el, dur: 2.4 }); } catch (e) { /* fx */ }
  const hb = XX.hero && XX.hero.steleBanner ? XX.hero.steleBanner(el) : null; banner(hb ? hb[0] : '靈根・' + ELEM_N[el], hb ? hb[1] : '上品　技能點 +1', 'gold'); XX.emit('trial', 'root', el);
}
// ---- the 比武 ring ----
const RING_UNSAFE = { x: PLAZA.ring.x, z: PLAZA.ring.z, r: (PLAZA.ring.r || 8) + 1, on: () => !!(DUEL && DUEL.kind === 'ring') };
if (Array.isArray(W.unsafe)) W.unsafe.push(RING_UNSAFE);
const linP = () => { const r = RLM(); return Math.round(max(RT.linLv, (r ? r.P() : PL.lv | 0) + (r ? .3 : 1)) * 100) / 100; };   // [realms STEP 4] 林岫 = max(8.0, P_eff + 0.3)
const LIN_DEF = { name: '林岫', title: '雲夢外門・執劍師姐', lv: 11, kit: 'jn', look: 'woman,young,white,topknot,sword', ch: '請。', yl: '……是我輸了。好劍。', block: true, win: '再來。' };
function startRing() {
  if (DUEL) return;
  const rg = PLAZA.ring; ringReset(false);
  const lv = linP(), def = Object.assign({}, LIN_DEF, { p: lv });
  let e = PZ.lin;
  if (!e || e.yielded || !e.alive) { if (e) rmRival(e); e = PZ.lin = mkRival(def, rg.x, rg.z + 3, gY(rg.x, rg.z + 3), PI, null, { hpK: RT.linHp / RT.hpMul * 1.0 + 0, atkK: RT.linAtk }); }
  e.ring = true; e.noExp = false; e.yielded = false; e._yd = false; e.invuln = 0; e.alive = true; if (XX.enemies.indexOf(e) < 0) XX.enemies.push(e); e.kit = KITS.jn.concat(KITS.sw.slice(0, 2)); e.elite = true;
  e.x = rg.x; e.z = rg.z + 3; e.hx = e.x; e.hz = e.z; e.yaw = PI;
  XX.teleport(rg.x, rg.z - 3.5, 0);
  DUEL = { kind: 'ring', land: null, rivals: [e], t0: now(), tokens: 1 };
  e.state = 'challenge'; e.stT = 0; e.pose = 'bow';
  const b = B(); try { b && b.ring && b.ring.active && b.ring.active(true); } catch (er) { /* B */ }
  banner('比武', '林岫　雲夢外門・執劍師姐'); bark(e, '請。');
  XX.emit('duelStart', 'ring', 1);
}
function ringReset(lost) {
  const b = B(); try { b && b.ring && b.ring.active && b.ring.active(false); } catch (er) { /* B */ }
  const e = PZ.lin; if (e) { cancelStrikes(e); e.state = 'guard'; e.hp = e.hpMax; e.yielded = false; e._yd = false; e.ringOut = false; e.invuln = 0; e.pose = ''; e.shield = 0; e.used = {}; e.x = PLAZA.ring.x + 3; e.z = PLAZA.ring.z + 1; e.yaw = -PI / 2; e.statuses.length = 0; if (XX.enemies.indexOf(e) >= 0) unlistRival(e); }
  if (lost || (DUEL && DUEL.kind === 'ring')) DUEL = null;
}
function ringWon(e) {
  DUEL = null; RS.trials.duel = 1; RS.duel = 1; rsave();
  const b = B(); try { b && b.ring && b.ring.active && b.ring.active(false); } catch (er) { /* B */ }
  banner('比武・勝', e.ringOut ? '林岫出界' : '林岫認輸', 'gold'); XX.emit('trial', 'duel', 1);
  setTimeout(() => { try { e.yielded = false; e._yd = false; e.state = 'guard'; e.pose = 'bow'; e.invuln = 999; e.hp = e.hpMax; toast('雲裳：「三關已過——請回我這裡，行入門禮。」'); } catch (er) { /* */ } }, 2600);
}
// ---- 入門儀式 + joinSect ----
function startRite() {
  if (PZ.rite || RS.stage === 'done') return;
  PZ.rite = { t: 0, step: 0 };
  const nm = (XX.player && XX.player.name) || '沈家子';
  const cards = ['雲夢收徒', nm + '　靈根' + (ELEM_N[RS.root] || '木') + '　心性' + ((HEART[RS.heart] || HEART.ren).n), '自今日起　入雲夢外門'];
  const b = B();
  for (const f of PZ.figs) { if (f.cand) { f.pose = 'bow'; } }
  try { if (XX.ui.cards) XX.ui.cards(cards, finishRite); else { cards.forEach((c, i) => setTimeout(() => banner(c, '', 'gold'), i * 2400)); setTimeout(finishRite, cards.length * 2400); } } catch (e) { setTimeout(finishRite, 100); }
  try { if (b && b.fx) { b.fx.bell && b.fx.bell(); } } catch (e) { /* B */ }
}
function finishRite() {
  if (!PZ.rite) return; PZ.rite = null;
  const b = B();
  try { if (b && b.fx && b.fx.pillar) b.fx.pillar(P.x, P.z, RS.root || 'wood'); else FX.pillar && FX.pillar({ x: P.x, z: P.z, y: P.y, r: 1.4, h: 14, element: RS.root || 'wood', dur: 2.4 }); } catch (e) { /* fx */ }
  try { if (b && b.fx && b.fx.petals) b.fx.petals(P.x, P.z); else FX.petals && FX.petals(P.x, P.y + 1, P.z, 40); } catch (e) { /* fx */ }
  for (const f of PZ.figs) f.pose = f.disc ? 'cheer' : 'bow';
  const t = TL(); let ok = false; try { ok = t && t.joinSect ? t.joinSect() : false; } catch (e) { XX.logErr('routeLife.join', e); }
  if (!ok) onJoined();
  XX.emit('selectionDone', RS.root, RS.heart);
}
function onJoined() {
  if (RS.stage !== 'done') { allCleared(RS); RS.stage = 'done'; rsave(); XX.emit('routeStage', 'done', 'plaza'); }
  XX.flags.flight = canFly(); applyBarriers(false);
}
XX.on('joinSect', () => { try { onJoined(); } catch (e) { XX.logErr('routeLife.joinSect', e); } });
// ---- plaza people / interactables (only while the selection is on) ----
function plazaUp() {
  if (PZ.figs.length) return;
  const y = PLAZA.y, rg = PLAZA.ring, E = PLAZA.elder, Y = PLAZA.yunshang, S2 = PLAZA.stele;
  const add = (look, x, z, yaw, o) => { const f = mkFig(Object.assign({ look, x, y: gY(x, z), z, yaw, pose: '' }, o || {})); PZ.figs.push(f); return f; };
  const el = add('man,old,grey,topknot', E.x, E.z, PI); el.name = '玄松長老';
  const ys = add('woman,young,sect', Y.x, Y.z, PI); ys.who = '雲裳';
  // candidates who also reached the top (the higher landings' losers) + watching disciples
  const crowd = XX.route.build && XX.route.build.crowd, bCrowd = !!(crowd && Object.keys(crowd).some(k => /plaza|cand|disc/i.test(k)));
  if (!bCrowd) {
  const cand = ['man,grey,topknot,sword', 'woman,young,teal,topknot,sword', 'man,big,monkCap,staff', 'man,young,white,gold,topknot,sword', 'woman,young,indigo,silver,fan'];
  cand.forEach((lk, i) => { const f = add(lk, -8 + i * 3.2, 14, PI); f.cand = true; });
  for (let i = 0; i < 4; i++) { const f = add(i % 2 ? 'woman,young,sect' : 'man,young,sect,sword', rg.x + (i < 2 ? -1 : 1) * (rg.r + 2.4), rg.z + (i % 2 ? 3 : -3), i < 2 ? PI / 2 : -PI / 2, { pose: 'guard' }); f.disc = true; }
  }
  const pfx = XX.playerFx;
  if (pfx && pfx.addInteractable) {
    PZ.inter.push(pfx.addInteractable({ id: 'rt_ys', x: Y.x, y, z: Y.z, r: 3.2, prio: 1.5, label: '交談・雲裳', onInteract: () => talk(ysDlg()) }));
    PZ.inter.push(pfx.addInteractable({ id: 'rt_el', x: E.x, y, z: E.z, r: 4, prio: 1.5, label: '問心・玄松長老', onInteract: () => talk(elderDlg()) }));
    PZ.inter.push(pfx.addInteractable({ id: 'rt_st', x: S2.x, y, z: S2.z, r: 4.2, prio: 1.5, label: '測靈根・測靈碑', onInteract: steleAct }));
    PZ.inter.push(pfx.addInteractable({ id: 'rt_lin', x: rg.x + 3, y: gY(rg.x + 3, rg.z + 1), z: rg.z + 1, r: 3.4, prio: 1.5, label: '比武・林岫', onInteract: () => { if (!DUEL) talk(linDlg()); } }));
  }
  const def = Object.assign({}, LIN_DEF, { p: linP() });
  if (!PZ.lin) { PZ.lin = mkRival(def, rg.x + 3, rg.z + 1, gY(rg.x + 3, rg.z + 1), -PI / 2, null, { hpK: RT.linHp / RT.hpMul, atkK: RT.linAtk }); PZ.lin.ring = true; unlistRival(PZ.lin); PZ.lin.state = 'guard'; PZ.lin.hx = PZ.lin.x; PZ.lin.hz = PZ.lin.z; PZ.lin.hyaw = -PI / 2; }
}
function plazaDown() {
  for (const f of PZ.figs) rmFig(f); PZ.figs.length = 0;
  for (const r of PZ.inter) { try { r(); } catch (e) { /* */ } } PZ.inter.length = 0;
  if (PZ.lin) { rmRival(PZ.lin); PZ.lin = null; }
  if (DUEL && DUEL.kind === 'ring') DUEL = null;
}
function plazaTick(dt) {
  const want = RS.stage === 'plaza' || !!PZ.rite;
  if (want && !PZ.figs.length && hyp(P.x, P.z + 10) < 120 && P.y > 120) plazaUp();
  else if (!want && PZ.figs.length) plazaDown();
  if (!PZ.figs.length) return;
  chanTick(dt);
  if (DUEL && DUEL.kind === 'ring') {
    const rg = PLAZA.ring;
    if (hyp(P.x - rg.x, P.z - rg.z) > rg.r + 1 || P.y < (rg.y || PLAZA.y + 1) - .5) {        // off the dais (or fallen off its rim): 5 s to step back up, else the bout is void
      if (!(PZ.outT > 0)) toast('已在台下——五息之內回到台上，否則比武作罷。');
      PZ.outT = (PZ.outT || 0) + dt; if (PZ.outT > 5) { PZ.outT = 0; toast('出了擂台，比武作罷。'); ringReset(true); }
    } else PZ.outT = 0;
  }
  // NPCs face the player when close
  for (const f of PZ.figs) { if (f.disc || f.cand) continue; const d = hyp(P.x - f.x, P.z - f.z); if (d < 6) f.yaw = Math.atan2(P.x - f.x, P.z - f.z); }
}

// =====================================================================================================
// 7. post-join sparring disciples on L5 / L9 (ambient, no combat)
// =====================================================================================================
const SPAR = [];
function sparManage() {
  const want = RS.stage === 'done';
  for (const id of ['L5', 'L9']) {
    const l = LBY[id]; if (!l) continue; const near = want && hyp(P.x - l.x, P.z - l.z) < 80 && abs(P.y - l.y) < 50;
    const have = SPAR.filter(f => f.sl === id);
    if (near && !have.length) {
      const p = PADOF[id], ux = p ? p.ux : 1, uz = p ? p.uz : 0;
      for (let k = 0; k < 2; k++) { const s = k ? 1 : -1, f = mkFig({ look: k ? 'woman,young,sect,sword' : 'man,young,sect,sword', x: l.x + ux * s * 1.4 - uz * 2, y: l.y, z: l.z + uz * s * 1.4 + ux * 2, yaw: Math.atan2(-ux * s, -uz * s), state: 'duel' }); f.sl = id; f.cur = { anim: k ? 'thrust' : 'slash' }; f.cyc = k * .9; SPAR.push(f); }
    } else if (!near && have.length) for (const f of have) { rmFig(f); SPAR.splice(SPAR.indexOf(f), 1); }
  }
}
function sparAnim(dt) {
  for (const f of SPAR) {
    f.cyc = (f.cyc + dt) % 1.8; const c = f.cyc;
    if (c < .7) { f.state = 'windup'; f.stT = c; f.windDur = .7; } else if (c < .95) { f.state = 'strike'; f.stT = c - .7; f.actDur = .25; } else { f.state = 'recover'; f.stT = c - .95; f.recDur = .85; }
  }
}

// =====================================================================================================
// 8. main tick: stages, landing checkpoints, duels, flight lock, shrine
// =====================================================================================================
let slow = 0, flyToast = -9, l1Toast = -9, saveT = 0, errs = 0;
function stageTick() {
  const s = RS.stage, t = townState();
  if (s === 'none' && t && !t.sect && (t.main | 0) >= 8) setStage('forest', true);
  if ((s === 'forest' || s === 'none') && t && (t.main | 0) >= 8 && hyp(P.x - CAMP.x, P.z - CAMP.z) < (CAMP.r || 11) + 2 && abs(P.y - CAMP.y) < 4) setStage('camp');
  if (s === 'climb' && RS.cleared.L10 && P.y > PLAZA.y - 6 && P.z > -48) { setStage('plaza', true); setTimeout(() => { try { if (!(XX.ui.isOpen && XX.ui.isOpen())) talk(ysDlg()); } catch (e) { /* hud */ } }, 900); }
  if (s !== 'done' && t && t.sect) onJoined();
  // shrine 溪畔石龕: a free respawn point once visited
  if (!RS.shrine && hyp(P.x - SHRINE.x, P.z - SHRINE.z) < SHRINE.r) {
    RS.shrine = 1; rsave(); const tl = TL();
    if (tl && !joined() && tl.setRespawn) { try { if (tl.state.respawn !== 'camp') tl.setRespawn('shrine'); } catch (e) { /* town */ } }
    toast('土地石龕庇佑：此後氣血歸零，可回石龕重整。');
  }
  // un-registered mortals at the first barrier
  if (s !== 'climb' && s !== 'plaza' && s !== 'done' && now() > l1Toast) { const l = LAND[0]; if (hyp(P.x - l.x, P.z - l.z) < 7 && abs(P.y - l.y) < 3) { l1Toast = now() + 8; toast('結界攔路：須先在問道坪向雲裳登記名冊。'); } }
  if (RS.dirty && now() > saveT) { RS.dirty = 0; saveT = now() + 20; rsave(); }
  mortalLockCheck();
}
// [L-1] a mortal past an uncleared landing (a barrier bypass, or a save made there) is sent back to the last cleared landing
let lockToast = -9;
function mortalLockCheck() {
  if (joined() || P.fly || PL.dead || XX.state !== 'play') return false;
  const s = RS.stage; if (s === 'plaza' || s === 'done') return false;
  const l = s === 'climb' ? nextLanding() : LAND[0]; if (!l) return false;
  let bad = false;
  if (P.y > PLAZA.y - 6 && P.z > -49.5 && !RS.cleared.L10) bad = true;             // through the 山門 / on the plaza
  else if (STR.stepAt && STR.posAt) {
    const r = STR.stepAt(P.x, P.z);
    if (r && r.d < 6 && r.step > l.step + 3 && P.y > STR.posAt(r.step).y - 2.5) bad = true;
  }
  if (!bad) return false;
  const idx = LAND.indexOf(l), prev = s === 'climb' && idx > 0 ? LAND[idx - 1] : null, b = prev && RS.cleared[prev.id] ? prev.back : null;
  if (DUEL) { resetRivals(DUEL, false); endDuel(); }
  if (b) XX.teleport(b.x, b.z, b.yaw, prev.y + .05); else XX.teleport(FOOT.x + 2, FOOT.z, Math.atan2(LAND[0].x - FOOT.x, LAND[0].z - FOOT.z));
  if (now() > lockToast) {
    lockToast = now() + 3; const n = b ? (prev.step / 100) | 0 : 0;
    toast(s === 'climb' ? '第' + NUM[(l.step / 100) | 0] + '關未過，結界不容越級——退回' + (n ? '第' + NUM[n] + '百級。' : '天梯腳。') : '未在問道坪登記名冊，不得登階——退回天梯腳。');
  }
  XX.emit('routeLockBack', l.id);
  return true;
}
function duelTick(dt) {
  if (RS.stage === 'climb' && !DUEL) {
    const l = nextLanding();
    if (l && inLanding(l, P.x, P.z, P.y, -.2)) { const rv = rivalsOf(l.id).filter(e => !e.yielded); if (rv.length && rv.every(e => e.state === 'guard')) startDuel(l); }   // [L-3] a partial win resumes
  }
  if (DUEL && DUEL.kind === 'land' && !DUEL.losing) {
    const l = DUEL.land, far = abs(P.y - l.y) > 6 || hyp(P.x - l.x, P.z - l.z) > (l.arenaR || 8) + 6 + (l.turn ? 2 : 0);
    if (far) { toast('離開了擂台，比試作罷。'); resetRivals(DUEL, false); endDuel(); }
  }
  if (DUEL && DUEL.custom && !DUEL.losing) {
    if (DUEL.kind === 'ring') {
      const rg = PLAZA.ring;
      if (hyp(P.x - rg.x, P.z - rg.z) > rg.r + 1 || P.y < (rg.y || PLAZA.y + 1) - .5) {
        if (!(DUEL.outT > 0)) toast('已在台下——五息之內回到台上，否則比武作罷。');
        DUEL.outT = (DUEL.outT || 0) + (dt || .016);
        if (DUEL.outT > 5) {
          toast('出了擂台，比武作罷。');
          const d = DUEL; for (const r of d.rivals) rmRival(r); endDuel();
          const b = B(); try { b && b.ring && b.ring.active && b.ring.active(false); } catch (er) { /* B */ }
          try { d.onLose && d.onLose(); } catch (er) { XX.logErr('routeLife.customOut', er); }
        }
      } else DUEL.outT = 0;
    } else if (DUEL.arena) {
      const ar = DUEL.arena, far = abs(P.y - ar.y) > 10 || hyp(P.x - ar.x, P.z - ar.z) > (ar.r || 24) + 10;
      if (far) {
        toast('離開了戰圈，敵手已退隱。');
        const d = DUEL; for (const r of d.rivals) rmRival(r); endDuel();
        try { d.onLose && d.onLose(); } catch (er) { XX.logErr('routeLife.customArenaOut', er); }
      }
    }
  }
}
// [realms STEP 5] RC-8 / §6.4: flight needs joined AND 引氣入體 (a 靈力 pool); the 50-player drain reads 靈力
const immortal = () => { const r = XX.realm; return !r || !r.ready || r.hasImmortal(); };
const canFly = () => joined() && immortal();
function flightTick() {
  if (canFly()) return;
  if (XX.flags.flight !== false) XX.flags.flight = false;
  if (P.fly) { P.fly = false; P.air = true; }
  if (S.act && S.act.jump && P.air && (P.jumps | 0) >= 2 && now() > flyToast) { flyToast = now() + 4; toast(joined() ? '未曾引氣入體，尚不能御劍。' : '凡人之身，尚不能御劍。'); }
}
XX.reg('tick', function routeLifeTick(dt) {
  if (XX.state !== 'play' && XX.state !== 'dead') return;
  try {
    flightTick();
    for (let i = RIV.length - 1; i >= 0; i--) rivalTick(RIV[i], dt);
    duelTick(dt);
    if ((slow -= dt) <= 0) { slow = .25; stageTick(); landingTick(); sparManage(); }
    if (SPAR.length) sparAnim(dt);
    plazaTick(dt);
    syncFigs();
  } catch (e) { XX.logErr('routeLife.tick', e); if (++errs > 50) { DUEL = null; } }
}, 'routeLifeTick');
XX.targets.push(function routeRivalTargets() { return RIV.length ? RIV.filter(e => !e.yielded && XX.enemies.indexOf(e) >= 0) : RIV; });
XX.on('respawn', () => { try { if (DUEL) { if (DUEL.custom) { for (const r of DUEL.rivals) rmRival(r); const b = B(); try { b && b.ring && b.ring.active && b.ring.active(false); } catch (er) { /* B */ } const d = DUEL; endDuel(); try { d.onLose && d.onLose(); } catch (er) { /* */ } } else { resetRivals(DUEL, true); if (DUEL.kind === 'ring') ringReset(true); endDuel(); } } } catch (e) { XX.logErr('routeLife.respawn', e); } });
XX.on('questStage', n => { try { if (n === 8 && RS.stage === 'none') setStage('forest', true); } catch (e) { XX.logErr('routeLife.questStage', e); } });
XX.on('state', s => { try { if (s === 'play' && RS.notes.collapse === 1) { RS.notes.collapse = 2; rsave(); setTimeout(() => toast('舊山道已崩塌，須取道青冥林。'), 1200); } } catch (e) { /* */ } });

// ---- custom ring / arena duels (used by 88-ch1-story.js) ----
function startCustomRing(def, opts) {
  if (DUEL || !def) return null;
  opts = opts || {};
  const rg = PLAZA.ring, ex = rg.x, ez = rg.z + 3, ey = gY(ex, ez);
  const e = mkRival(def, ex, ez, ey, PI, null, { hpK: opts.hpK || 2.1, atkK: opts.atkK || .95 });
  e.ring = true; e.noExp = !!opts.noExp; e.elite = true;
  if (opts.extraKit) e.kit = e.kit.concat(opts.extraKit);
  XX.teleport(rg.x, rg.z - 3.5, 0);
  DUEL = { kind: 'ring', land: null, rivals: [e], t0: now(), tokens: 1, custom: true, onWin: opts.onWin, onLose: opts.onLose, outT: 0 };
  e.state = 'challenge'; e.stT = 0; e.pose = 'bow';
  const b = B(); try { b && b.ring && b.ring.active && b.ring.active(true); } catch (er) { /* B */ }
  banner(opts.banner || '內門大比', (def.title ? def.title + '　' : '') + def.name, 'gold');
  if (def.ch) bark(e, def.ch);
  XX.emit('duelStart', 'ring', 1);
  return e;
}
function startCustomDuel(defs, opts) {
  if (DUEL || !Array.isArray(defs) || !defs.length) return null;
  opts = opts || {};
  const ar = opts.arena || { x: P.x, y: P.y, z: P.z, r: 22 };
  const rs = defs.map((d, i) => {
    const a = (d.offA != null ? d.offA : (i - (defs.length - 1) / 2) * .7), dist = d.dist || 7;
    const x = ar.x + sin(a) * dist, z = ar.z + cos(a) * dist, y = gY(x, z);
    const e = mkRival(d, x, z, y, Math.atan2(P.x - x, P.z - z), null, { hpK: d.hpK || 2.2, atkK: d.atkK || 1.0 });
    e.arena = ar; e.noExp = !!opts.noExp; e.elite = !d.named; e.boss = !!d.named;
    if (d.extraKit) e.kit = e.kit.concat(d.extraKit);
    e.state = 'challenge'; e.stT = 0; e.pose = 'bow';
    return e;
  });
  DUEL = { kind: 'ch1', land: null, arena: ar, rivals: rs, t0: now(), tokens: opts.tokens || (rs.length > 1 ? 2 : 1), custom: true, retreat: opts.retreat || null, onWin: opts.onWin, onLose: opts.onLose };
  if (opts.banner) banner(opts.banner[0], opts.banner[1], 'gold');
  if (rs[0] && rs[0].rd.ch) bark(rs[0], rs[0].rd.ch);
  if (rs[0] && rs[0].named) { rs[0].bossOn = true; XX.emit('bossStart', rs[0]); }
  XX.emit('duelStart', 'ch1', rs.length);
  return rs;
}
function endCustomDuel() {
  if (!DUEL || !DUEL.custom) return false;
  const d = DUEL; for (const r of d.rivals) rmRival(r); endDuel();
  const b = B(); try { b && b.ring && b.ring.active && b.ring.active(false); } catch (er) { /* B */ }
  return true;
}

// ---- registration at 問道坪 (called by 85's 雲裳 dialog) ----
function register() {
  const t = TL(); if (!t) return false;
  if (RS.stage === 'climb' || RS.stage === 'plaza' || RS.stage === 'done') return false;
  if (!t.has('letter')) return false;
  t.take('letter', t.has('letter')); t.give('token', 1);
  try { t.setRespawn('camp'); } catch (e) { /* town */ }
  setStage('climb', true);
  toast('獲得 問道牌　（重生點：問道坪）');
  toast('主線・千級天梯：登上千級天梯，擊敗攔路的競爭者（' + clearedCount() + '/10）');
  return true;
}

// ---- start / resume (85 begin() calls this) ----
function begin(isNew, opt) {
  opt = opt || {};
  for (let i = RIV.length - 1; i >= 0; i--) rmRival(RIV[i]); DUEL = null; plazaDown(); for (const f of SPAR.splice(0)) rmFig(f); PZ.chan = null; PZ.rite = null;
  if (isNew) { RS = opt.skip ? allCleared(blankR('done')) : blankR('none'); rsave(); }
  XX.flags.flight = canFly();
  for (const k in BOPEN) delete BOPEN[k]; applyBarriers(true);
  slow = 0;          // [L-1] the position check (stageTick → mortalLockCheck) runs on the first play tick
  return RS.stage;
}
XX.onReady(function routeLifeInit() {
  try { fixPos(); } catch (e) { XX.logErr('routeLife.fixPos', e); }
  XX.flags.flight = canFly();
  applyBarriers(true);
}, 'routeLifeInit');

// =====================================================================================================
// 9. public API (B ↔ L contract) + HUD info + debug
// =====================================================================================================
const HUDI = { on: false, step: 0, landing: '', cleared: [], stage: '' };
for (let i = 0; i < LAND.length; i++) HUDI.cleared.push(false);
function hud() {
  HUDI.stage = RS.stage;
  const r = STR.stepAt ? STR.stepAt(P.x, P.z) : null;
  HUDI.on = !!(r && r.d < 6 && P.y > STR.FOOT_Y - 1 && XX.state === 'play' && (P.y < STR.TOP_Y + 2 || P.z < -48));
  if (!HUDI.on) return HUDI;
  HUDI.step = clamp(r.step | 0, 0, STR.STEPS); HUDI.landing = '';
  for (let i = 0; i < LAND.length; i++) { HUDI.cleared[i] = !!RS.cleared[LAND[i].id]; if (inLanding(LAND[i], P.x, P.z, P.y, .3)) { HUDI.landing = LAND[i].name; HUDI.step = LAND[i].step; } }
  return HUDI;
}
const API = XX.route.life = {
  get state() { return RS; },
  stage: () => RS.stage, cleared: id => !!RS.cleared[id], clearedCount, duel: () => DUEL ? { kind: DUEL.kind, land: DUEL.land ? DUEL.land.id : null, rivals: DUEL.rivals.map(e => ({ name: e.name, hp: Math.round(e.hp), hpMax: e.hpMax, state: e.state, yielded: e.yielded })) } : null,
  trial: () => ({ next: RS.stage === 'plaza' ? trialNext() : null, root: RS.root, heart: RS.heart, trials: Object.assign({}, RS.trials) }),
  quest, register, begin, hud, rivals: () => RIV, roster: ROSTER, kits: KITS, tune: RT, setStage, joined, trail: TRAIL, fixPos, validAt,
  startCustomRing, startCustomDuel, endCustomDuel,
  respawnSpots: { camp: { x: CAMP.x + 2, z: CAMP.z - 2, yaw: Math.atan2(FOOT.x - CAMP.x, FOOT.z - CAMP.z) }, shrine: { x: -176, z: -92, yaw: -2.2 } },
  debugClear(id) { const ids = id === 'all' ? LAND.map(l => l.id) : [id]; for (const k of ids) if (LBY[k]) RS.cleared[k] = 1; rsave(); applyBarriers(false); for (let i = RIV.length - 1; i >= 0; i--) if (RIV[i].land && RS.cleared[RIV[i].land.id]) rmRival(RIV[i]); if (DUEL && DUEL.land && RS.cleared[DUEL.land.id]) endDuel(); return clearedCount(); },
  debugStage(s) { if (s === 'done') { onJoined(); return RS.stage; } RS.stage = s; rsave(); applyBarriers(false); return RS.stage; },
  debugReset() { RS = blankR('none'); rsave(); applyBarriers(true); return RS; },
  _int: { RIV, FIGS, PZ, OWNB, BOPEN, lose, startDuel, startRing, startRite, ringReset, computeRoot, inLanding, mkFig, rmFig, mkRival, rmRival, KITS, KEL }
};
