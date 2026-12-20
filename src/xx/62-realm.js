// 62-realm.js — 境界 (owner: realm). Binding spec: docs/modules/realms.md.
//   Two tracks — 武道 凡人境 1–20 → 後天境 1–30 → 先天境 1–30 → 武道宗師 1–40, 仙道 煉氣期 1–40 → 築基期 1–50 → 金丹期 1–60 →
//   元嬰期 1–70 (only after 引氣入體). Levels count from 1 inside each realm; 修為 is the progress to the next level.
//   Internally every state has a cumulative power P on the old Lv1–50 scale (§2.2): enemies / zones / data-pack curves
//   stay keyed to it; XX.player.lv = floor(P_eff) for legacy readers (never shown).
// STEP 1 (this file): tables at run time, state + save key `realm`, P, 修為 gain / need / level-ups, row() + derive() for
//   60 recalc, skill requirements, migration of every old save kind (§2.7, RC-12), debug API. No per-frame work.
const XX = window.XX, PL = XX.player, DB = XX.DB, C = XX.combat;
if (!DB || !DB.realm2 || !DB.realm2.length) { XX.logErr('realm', new Error('XX.DB.realm2 missing — run tools/gen-data.mjs')); return; }
const RT = DB.realm2, CANON = DB.realmCanon || [12, 22, 16];
const clamp = XX.clamp || ((v, a, b) => v < a ? a : v > b ? b : v);
const STAT_IDS = DB.statIds;
const FIRST = { m: 0, i: 4 }, LAST = { m: 3, i: 7 };
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const banner = (a, b, c) => { try { XX.ui.banner(a, b, c); } catch (e) { /* hud */ } };
const flush = () => { try { XX.save.flush(); } catch (e) { /* storage */ } };
const YI_TYPES = ['sword', 'sabre', 'fist', 'spear'], XF = ['tuna', 'xiantian', 'yinqi'], TRIES = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

// ---------------------------------------------------------------------------------------------------------------
// formulas (§2.2 – §2.4, §4.1, §4.3)
// ---------------------------------------------------------------------------------------------------------------
const E = p => 10 * Math.pow(Math.max(1, p), 1.5);                          // 修為 of one equal-power normal kill
function trackP(tr, t) {                                                     // cumulative P of one track
  if (!tr) return 0;
  const f = FIRST[t]; let p = 0;
  for (let k = f; k <= tr.r; k++) { p += RT[k].jump; p += RT[k].step * ((k === tr.r ? tr.lv : (tr.hist[k - f] || RT[k].max)) - 1); }
  return p;
}
const capN = (r, lv) => r === 0 ? (lv < 10 ? 0 : 10 + 2 * (lv - 10)) : r === 1 ? 30 + 6 * lv : r === 2 ? 220 + 8 * lv : r === 3 ? 480 + 10 * lv : 0;
const capZq = lv => lv < 10 ? 0 : 3 + Math.floor((lv - 10) / 4);
// canonical martial path (break at 凡人 12, 後天 22, 先天 16): P of (r, lv) and its inverse (labels, migration, gating)
function canonP(r, lv) { let p = 0; for (let k = 0; k <= r; k++) { p += RT[k].jump; p += RT[k].step * ((k === r ? lv : CANON[k]) - 1); } return p; }
const CP = [canonP(0, 1), canonP(1, 1), canonP(2, 1), canonP(3, 1)];          // 1.00 · 2.00 · 7.84 · 12.34
function canonInv(p) {                                                       // → {r, lv} (floored; capped at the realm top)
  for (let r = 3; r >= 0; r--) if (p >= CP[r] - 1e-6) return { r, lv: clamp(Math.floor(1 + (p - CP[r]) / RT[r].step + 1e-6), 1, RT[r].max) };
  return { r: 0, lv: 1 };
}
const canonHist = r => CANON.slice(0, r);

// ---------------------------------------------------------------------------------------------------------------
// state + save
// ---------------------------------------------------------------------------------------------------------------
function blank() {
  return { v: 1, m: { r: 0, lv: 1, xp: 0, hist: [] }, i: null, focus: 'm', N: 0, zq: 0, qh: 0, yh: 0,
    xf: { tuna: 0, xiantian: 0, yinqi: 0 }, yi: { sword: 0, sabre: 0, fist: 0, spear: 0 }, prof: { sword: 0, sabre: 0, fist: 0, spear: 0 },
    tries: { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0, T6: 0, T7: 0 }, cd: { brk: 0, wash: 0, wuyi: {}, luan: 0, nichong: 0 }, sp: -1,
    scrap: { pawn: 0, wu: 0, ye: 0 }, lessons: 0, flags: {}, mig: null };
}
let S = blank();
const CACHE = { pm: 1, pi: 0, p: 1, key: '' };
function fixTrack(o, t) {
  if (!isObj(o)) return null;
  const r = clamp(o.r | 0, FIRST[t], LAST[t]), lv = clamp(o.lv | 0, 1, RT[r].max);
  const hist = []; const h = Array.isArray(o.hist) ? o.hist : [];
  for (let k = FIRST[t]; k < r; k++) { const v = h[k - FIRST[t]] | 0; hist.push(clamp(v || (t === 'm' ? CANON[k] : RT[k].max), 1, RT[k].max)); }
  return { r, lv, xp: Math.max(0, +o.xp || 0), hist };
}
function fixRealm(o) {                       // clamp every field; unknown keys are dropped; never throws
  const b = blank(); if (!isObj(o)) return null;
  b.m = fixTrack(o.m, 'm') || b.m;
  b.i = fixTrack(o.i, 'i');
  b.focus = b.i && (o.focus === 'mix' || o.focus === 'i' || o.focus === 'm') ? o.focus : 'm';
  const top = RT[b.m.r].max;
  b.N = clamp(+o.N || 0, 0, Math.max(0, 1.5 * capN(b.m.r, top)));      // RC-2: against the realm's TOP cap (a lost level never erases 內力)
  b.zq = clamp(+o.zq || 0, 0, capZq(30) + 2);
  b.qh = clamp(+o.qh || 0, 0, 100); b.yh = clamp(+o.yh || 0, 0, 100);
  for (const k of XF) b.xf[k] = o.xf && o.xf[k] ? 1 : 0;
  for (const k of YI_TYPES) { b.yi[k] = o.yi && o.yi[k] ? 1 : 0; b.prof[k] = clamp(+(o.prof && o.prof[k]) || 0, 0, 1000); }
  for (const k of TRIES) b.tries[k] = clamp((o.tries && o.tries[k]) | 0, 0, 99);
  if (isObj(o.cd)) { b.cd.brk = clamp(+o.cd.brk || 0, 0, 600); b.cd.wash = clamp(+o.cd.wash || 0, 0, 3600); b.cd.luan = clamp(+o.cd.luan || 0, 0, 600); b.cd.nichong = clamp(+o.cd.nichong || 0, 0, 600); if (isObj(o.cd.wuyi)) for (const k in o.cd.wuyi) { const v = +o.cd.wuyi[k]; if (v > 0) b.cd.wuyi[k] = Math.min(600, v); } }
  b.sp = +o.sp >= 0 ? +o.sp : -1;
  if (isObj(o.scrap)) for (const k in b.scrap) b.scrap[k] = o.scrap[k] ? 1 : 0;
  b.lessons = (o.lessons | 0) & 31;
  if (isObj(o.flags)) for (const k in o.flags) { const v = o.flags[k]; if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') b.flags[k] = v; }
  b.mig = typeof o.mig === 'string' ? o.mig.slice(0, 40) : null;
  return b;
}
function recompute() {
  const pm = trackP(S.m, 'm'), pi = S.i ? trackP(S.i, 'i') : 0;
  CACHE.pm = pm; CACHE.pi = pi; CACHE.p = S.i ? Math.max(pm, pi) + .25 * Math.min(pm, pi) : pm;
}
function need(t) {
  const tr = S[t]; if (!tr) return 0;
  if (tr.r === 0) return 20 + 8 * tr.lv;
  const K = RT[tr.r].K; return Math.round(E(CACHE.p) * (K[0] + K[1] * tr.lv));
}
const mortal = () => S.m.r === 0 && !S.i;          // 凡人 with no 仙道 (the interim join bridge / T4 always imply 靈氣)
const primary = () => (S.focus === 'i' && S.i) ? 'i' : 'm';
const bandOf = (r, lv) => { const bs = RT[r].bands; for (let i = 0; i < bs.length; i++) if (lv <= bs[i].to) return bs[i]; return bs[bs.length - 1]; };
function trackInfo(t) {
  const tr = S[t]; if (!tr) return null;
  const R = RT[tr.r], n = need(t), b = bandOf(tr.r, tr.lv);
  return { t, r: tr.r, id: R.id, name: R.name, lv: tr.lv, max: R.max, xp: tr.xp, need: n, full: tr.lv >= R.max && tr.xp >= n, sub: b.name, band: b, hist: tr.hist.slice(), text: R.name + ' ' + tr.lv + ' 級' };
}
// mirrors for legacy readers / the HUD (PL.lv stays the integer floor(P_eff); never shown)
function sync() {
  recompute();
  const t = primary(), tr = S[t], R = RT[tr.r], o = t === 'm' ? S.i : S.m;
  const oldLv = PL.lv | 0;
  PL.p = CACHE.p; PL.pm = CACHE.pm; PL.pi = CACHE.pi;
  PL.lv = Math.max(1, Math.floor(CACHE.p + 1e-6));
  PL.realm = R.name; PL.rlv = tr.lv; PL.sub = bandOf(tr.r, tr.lv).name; PL.tier = tr.r + 1; PL.track = t;
  PL.realmText = R.name + ' ' + tr.lv + ' 級';
  PL.realm2Text = o ? RT[o.r].name + ' ' + o.lv + ' 級' : '';
  PL.exp = tr.xp; PL.expNeed = need(t); PL.expFull = tr.lv >= R.max;
  PL.resName = RT[S.m.r].bar;
  return oldLv;
}
let saveT = 0;
function save(now) {
  try {
    if (PL.spMax > 0) S.sp = PL.sp >= PL.spMax - .5 ? -1 : Math.max(0, Math.round(PL.sp * 10) / 10);
    XX.save.set('realm', S);
    if (now) flush();
  } catch (e) { XX.logErr('realm.save', e); }
}

// ---------------------------------------------------------------------------------------------------------------
// points: totals of the current path (start 5 stat / 3 skill + entries + per-level grants of both tracks)
// ---------------------------------------------------------------------------------------------------------------
const per = (rule, lv) => (lv % rule[1] === 0 ? rule[0] : 0);
function totals() {
  let st = RT[0].entry.stat, sk = RT[0].entry.skill;
  const add = (tr, t) => {
    if (!tr) return;
    for (let k = FIRST[t]; k <= tr.r; k++) {
      const R = RT[k], top = k === tr.r ? tr.lv : (tr.hist[k - FIRST[t]] || R.max);
      if (k > 0) { st += R.entry.stat; sk += R.entry.skill; }
      for (let l = 2; l <= top; l++) { st += per(R.statPer, l); sk += per(R.skillPer, l); }
    }
  };
  add(S.m, 'm'); add(S.i, 'i');
  return { stat: st, skill: sk };
}
function baseStat() {                         // 10 + Σ `all` bonuses of every realm entered (both tracks)
  let n = 10; for (let k = 0; k <= S.m.r; k++) n += RT[k].entry.all;
  if (S.i) for (let k = 4; k <= S.i.r; k++) n += RT[k].entry.all;
  return n;
}
function spentSkill() {
  const T = C.tune || {}, st = T.starter || {};
  const isStarter = id => { for (const s in st) if (st[s] === id) return true; return false; };
  let n = 0; for (const id in PL.learned || {}) { const r = PL.learned[id] | 0; if (r) n += (isStarter(id) ? 0 : (T.learnCost || 1)) + (r - 1) * (T.rankCost || 1); }
  return n;
}
const allocSum = () => { let n = 0; for (const k of STAT_IDS) n += (PL.alloc && PL.alloc[k]) | 0; return n; };
function resyncPoints(o) {                     // o.respecMsg: toast on a free respec
  const tot = totals(), used = allocSum(); let respec = false; delete S.flags.dS; delete S.flags.dK;
  if (used > tot.stat) { for (const k of STAT_IDS) PL.alloc[k] = 0; PL.statPts = tot.stat; respec = true; }
  else PL.statPts = tot.stat - used;
  PL.skillPts = Math.max(o && o.resetSkill ? 0 : PL.skillPts | 0, tot.skill - spentSkill());
  return respec;
}

// ---------------------------------------------------------------------------------------------------------------
// skills: requirements (§9, RC-10, RC-11) and the load-time unequip of locked skills (§2.5)
// ---------------------------------------------------------------------------------------------------------------
function meets1(q) { const tr = q && S[q.t]; if (!q) return true; if (!tr) return false; return tr.r > q.r || (tr.r === q.r && tr.lv >= q.lv); }
const meets = req => !req || (meets1(req) && (!req.x || meets1(req.x)));
function enforceSkills() {
  const T = C.tune || {}, st = T.starter || {}; let swapped = null;
  for (const slot of DB.slots) {
    const id = PL.equipped && PL.equipped[slot], sk = id && DB.skill(id);
    if (!sk || meets(sk.req)) continue;
    const s0 = st[slot] && DB.skill(st[slot]) ? st[slot] : null;
    if (s0 && !PL.learned[s0]) PL.learned[s0] = 1;
    PL.equipped[slot] = s0; swapped = swapped || sk.name;
    try { XX.emit('equipChanged', slot, s0); } catch (e) { /* listeners */ }
  }
  return swapped;
}

// ---------------------------------------------------------------------------------------------------------------
// 修為: gain, level-ups, losses
// ---------------------------------------------------------------------------------------------------------------
let capToast = '';
function levelUp(t) {
  const tr = S[t], R = RT[tr.r];
  tr.lv++;
  // points of a level lost earlier while already spent are owed (flags.dS / dK): a re-earned level pays the debt first
  let gs = per(R.statPer, tr.lv), gk = per(R.skillPer, tr.lv);
  const ds = Math.min(gs, S.flags.dS | 0), dk = Math.min(gk, S.flags.dK | 0);
  if (ds) { gs -= ds; S.flags.dS -= ds; } if (dk) { gk -= dk; S.flags.dK -= dk; }
  PL.statPts = (PL.statPts | 0) + gs; PL.skillPts = (PL.skillPts | 0) + gk;
  recompute();
  XX.emit('realmLevel', t, tr.r, tr.lv);
}
function addXp(t, n) {
  const tr = S[t]; if (!tr || !(n > 0)) return 0;
  const R = RT[tr.r], lv0 = tr.lv;
  tr.xp += n;
  while (tr.lv < R.max && tr.xp >= need(t)) { tr.xp -= need(t); levelUp(t); }
  if (tr.lv >= R.max) {
    const nd = need(t);
    if (tr.xp >= nd) { tr.xp = nd; const k = t + tr.r; if (capToast !== k) { capToast = k; toast('修為已至圓滿，當尋突破'); } }
  }
  return tr.lv - lv0;
}
function afterLevels(ups, t) {
  const old = sync();
  try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); }
  if (ups > 0) {
    PL.hp = PL.hpMax; PL.mp = PL.mpMax; if (PL.spMax > 0) PL.sp = PL.spMax;
    const tr = S[t], R = RT[tr.r], b = bandOf(tr.r, tr.lv), txt = R.name + ' ' + tr.lv + ' 級';
    try { if (C.fxLevelUp) C.fxLevelUp(b.from === tr.lv); } catch (e) { XX.logErr('realm.fx', e); }
    if (b.from === tr.lv && tr.lv > 1) banner(b.name, txt); else toast('修為精進・' + txt);
    lifeFloat();
  }
  if ((PL.lv | 0) !== old) XX.emit('levelup', PL.lv);
}
const isFull = t => { const tr = S[t]; return !!tr && tr.lv >= RT[tr.r].max && tr.xp >= need(t); };
// gain(n, src): src 'kill' | 'quest' | 'hare' | 'rival' | 'boss' | 'med' | 'item'. RC-1: a 凡人 levels ONLY on 野兔 and town tasks.
function gain(n, src) {
  if (!R.ready) return 0;
  n = +n || 0; if (!(n > 0)) return 0;
  src = src || 'kill';
  if (mortal() && src !== 'quest' && src !== 'hare') return 0;
  let k = 1; try { const D = C.derived ? C.derived() : PL.d; k = 1 + ((D && D.exp) || 0) / 100; } catch (e) { k = 1; }
  const got = Math.max(1, Math.round(n * k));
  let um = got, ui = 0;
  if (S.i && src !== 'quest' && src !== 'hare') { if (S.focus === 'i') { um = 0; ui = got; } else if (S.focus === 'mix') { um = Math.ceil(got / 2); ui = got - um; } }
  // [STEP 5] RC-16: a track already 圓滿 passes its share to the other one (煉氣 40 has no 築基丹 source yet; 宗師 40 is the martial top)
  if (S.i && um > 0 && ui >= 0 && isFull('m') && !isFull('i')) { ui += um; um = 0; } else if (S.i && ui > 0 && isFull('i') && !isFull('m')) { um += ui; ui = 0; }
  if (S.m.r >= 2 && (src === 'kill' || src === 'boss' || src === 'rival')) qiKill(n);
  const upM = addXp('m', um), upI = S.i ? addXp('i', ui) : 0;
  afterLevels(upM + upI, upI > upM ? 'i' : 'm');
  saveT = Math.min(saveT, 1); save(false);
  return got;
}
// [review R1-F6] fights also temper the 氣海: an equal-power kill = +0.6 % 氣海 (then +0.4 % 化液 once 先天 ≥ 10), ≤ 4 kills' worth each
function qiKill(n) {
  const u = Math.min(4, n / E(CACHE.p)), m = S.m; if (!(u > 0)) return;
  if (S.qh < 100) { S.qh = Math.min(100, S.qh + .6 * u); if (S.qh >= 100) { toast(m.lv >= 10 || m.r >= 3 ? '氣海充盈——再經戰陣或打坐，真氣將凝而化液' : '氣海充盈——先天十級後方能化液'); XX.emit('cultivate', 'qh', 100); } }
  else if (S.yh < 100 && (m.r >= 3 || m.lv >= 10)) { S.yh = Math.min(100, S.yh + .4 * u); if (S.yh >= 100) liquefy(); }
}
// loseXp(t, n): failed breakthrough — may cross level thresholds, never drops the realm; points of a lost level are taken back
function loseXp(t, n, floor) {               // [review R1-F3] floor: the gate level — a failed attempt never drops below it
  const tr = S[t]; if (!tr || !(n > 0)) return { lost: 0, from: tr ? tr.lv : 0, to: tr ? tr.lv : 0, xp0: tr ? tr.xp : 0 };
  const lv0 = tr.lv, xp0 = tr.xp, R = RT[tr.r], fl = Math.max(1, floor | 0);
  tr.xp -= n;
  while (tr.xp < 0 && tr.lv > fl) {
    const ls = per(R.statPer, tr.lv), lk = per(R.skillPer, tr.lv), hs = PL.statPts | 0, hk = PL.skillPts | 0;
    if (ls > hs) S.flags.dS = (S.flags.dS | 0) + ls - hs; if (lk > hk) S.flags.dK = (S.flags.dK | 0) + lk - hk;   // spent points become a debt (no farm)
    PL.statPts = Math.max(0, hs - ls); PL.skillPts = Math.max(0, hk - lk);
    tr.lv--; recompute(); tr.xp += need(t);
  }
  let lost = n; if (tr.xp < 0) { lost = n + tr.xp; tr.xp = 0; }
  sync(); try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); }
  return { lost: Math.round(lost), from: lv0, to: tr.lv, xp0 };
}

// ---------------------------------------------------------------------------------------------------------------
// breakthrough state transitions (the full attempt / chance / sequence arrives with STEP 2+; debug uses these now)
// ---------------------------------------------------------------------------------------------------------------
const T_OF = { T1: ['m', 0], T2: ['m', 1], T3: ['m', 2], T4: ['i', -1], T5: ['i', 4], T6: ['i', 5], T7: ['i', 6] };
function applyBreak(id, quiet) {
  const d = T_OF[id]; if (!d) return false;
  const t = d[0];
  if (id === 'T4') { if (S.i) return false; S.i = { r: 4, lv: 1, xp: 0, hist: [] }; S.focus = 'm'; }
  else { const tr = S[t]; if (!tr || tr.r !== d[1]) return false; tr.hist.push(tr.lv); tr.r++; tr.lv = 1; tr.xp = 0; }
  if (id === 'T2') { S.qh = clamp(5 * Math.floor(S.zq), 0, 100); S.zq = 0; }
  const nr = S[t].r, Rn = RT[nr];
  PL.statPts = (PL.statPts | 0) + Rn.entry.stat; PL.skillPts = (PL.skillPts | 0) + Rn.entry.skill;
  S.tries[id] = 0; if (id !== 'T4') S.cd.brk = 60;
  if (id === 'T4') immortalBorn();
  const old = sync(); try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); }
  PL.hp = PL.hpMax; PL.mp = PL.mpMax; if (PL.spMax > 0) PL.sp = PL.spMax;
  if ((PL.lv | 0) !== old) XX.emit('levelup', PL.lv);
  XX.emit('breakthrough', id, true, { r: nr });
  XX.emit('realm', nr + 1, Rn.name);
  if (!quiet) showBreak(id, true, null);
  lifeFloat();
  try { C.save && C.save(); } catch (e) { /* combat */ }
  save(true);
  return true;
}
function applyFail(id, r, quiet) {              // §4.5: loss U·need with U = 0.15 + 1.1·r² (r uniform 0..1)
  const d = T_OF[id]; if (!d) return null;
  const t = id === 'T4' ? null : d[0];
  S.tries[id] = (S.tries[id] | 0) + 1;
  if (id !== 'T4') { S.cd.brk = 180; S.cd.luan = 180; } else S.cd.nichong = 120;   // T4 (§6.1): no 修為 loss, 靈氣逆衝 120 s, not on cd.brk                // 內息紊亂 (STEP 2): 氣血上限 −10 %, 內力回復 −50 %, no breakthrough
  let info = { lost: 0, from: 0, to: 0 };
  if (t && S[t]) { const u = .15 + 1.1 * Math.pow(r == null ? Math.random() : clamp(+r, 0, 1), 2), gate = IMM_GATE[id] ? IMM_GATE[id][1] : 10; info = loseXp(t, u * need(t), gate); info.gate = gate; }
  try { const sw = enforceSkills(); if (sw) { C.recalc(); toast('境界未至：「' + sw + '」暫且收起，換回入門功法'); } } catch (e) { XX.logErr('realm.enforce', e); }   // a lost level may fall below an equipped art's requirement
  try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); }
  XX.emit('breakthrough', id, false, info);
  if (!quiet) showBreak(id, false, info);
  try { C.save && C.save(); } catch (e) { /* combat */ }
  save(true);
  return info;
}
// presentation of a committed result (§4.5, §8.4): banner + FX; the state was written before (RC-7)
const BRK_SUB = { T1: '第一口內力化入經脈，凡胎始脫', T2: '先天真氣貫通任督，內息自生', T3: '氣海化液，意隨心動', T4: '天地靈氣入脈，踏上仙途・煉氣期一級', T5: '靈氣化液，道基初成', T6: '丹田凝金，大道可期', T7: '金丹破碎，元嬰自生' };
function showBreak(id, ok, info) {
  const d = T_OF[id]; if (!d) return;
  if (ok) {
    const Rn = RT[S[d[0]].r];
    try {
      const big = id === 'T4' || id === 'T5' || id === 'T6' || id === 'T7';
      if (XX.xvfx && XX.xvfx.tribulation && (big || id === 'T2' || id === 'T3')) XX.xvfx.tribulation(XX.body || null, big);
      else if (C.fxLevelUp) C.fxLevelUp(true);
    } catch (e) { XX.logErr('realm.fx', e); }
    banner(id === 'T4' ? '引氣入體' : '突破・' + Rn.name, BRK_SUB[id] || (Rn.name + '一級・' + Rn.bands[0].name), 'gold');
  } else {
    const tr = d[0] !== 'i' || S.i ? S[d[0]] : null, R0 = tr ? RT[tr.r] : null, lost = info ? info.lost | 0 : 0;
    try { const PB = XX.body; if (PB && XX.fx && XX.fx.glow) XX.fx.glow({ x: PB.x, y: PB.y + 1, z: PB.z, r: 2.2, element: 'danger', dur: .8, a: .8 }); if (PB && lost > 0) XX.ui.floatText(PB.x, PB.y + 2.3, PB.z, '修為 −' + lost, '#ff8a7a', 1.1); } catch (e) { /* fx */ }
    if (id === 'T4') banner('引氣未成', '靈氣逆衝，經脈隱痛（兩分鐘內氣血回復減半）');
    else banner('衝關失敗', R0 && info && info.from ? (lost > 0 ? '修為倒退 ' + lost + '（' + R0.name + ' ' + info.from + ' → ' + info.to + ' 級）' : '根基穩在' + R0.name + info.to + '級，修為未曾倒退；內息紊亂') : '內息紊亂，需先調息');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// labels (enemies / zones / rivals): canonical path, cached per 0.01 P
// ---------------------------------------------------------------------------------------------------------------
const LBL = {}; let lblN = 0; const SHORT = ['凡人', '後天', '先天', '宗師'];
function label(p) {
  p = +p || 1; const key = Math.round(p * 100);
  let o = LBL[key]; if (o) return o;
  const q = canonInv(p);
  const sh = SHORT[q.r], top = q.r === 3 && p >= canonP(3, 40) + .2;
  o = { r: q.r, name: RT[q.r].name, short: sh, lv: q.lv, text: top ? '宗師圓滿' : sh + ' ' + q.lv + ' 級', full: top ? '武道宗師圓滿' : RT[q.r].name + ' ' + q.lv + ' 級' };
  if (lblN < 4000) { LBL[key] = o; lblN++; }
  return o;
}
// [STEP 3] zone / map range text (§8.3): same realm 「後天 3–10 級」, else 「先天 13 級–宗師 14 級」
function zoneText(p0, p1) {
  const a = label(p0), b = label(p1 == null ? p0 : p1);
  if (a === b || a.text === b.text) return a.text;
  if (a.r === b.r && a.text !== '宗師圓滿' && b.text !== '宗師圓滿') return a.short + ' ' + a.lv + '–' + b.lv + ' 級';
  return a.text + '–' + b.text;
}
// [STEP 3] 壽元 (display only, D14): max over both tracks of life[0] + life[1]·lv
// [review R1-F1] 壽元 = the martial realm's base + the immortal track's ADDITIVE bonus (煉氣 +30 on entry + 1/lv, 築基 +110 + 2/lv,
//   金丹 +410 + 5/lv, 元嬰 +910 + 10/lv: the data rows' life − 90), so every 煉氣 level adds years whatever the martial realm
const LIFE = { m: 70, i: 0 };
function lifeParts() {
  const m = S.m, Lm = RT[m.r].life || [70, 0]; LIFE.m = Lm[0] + Lm[1] * m.lv; LIFE.i = 0;
  if (S.i) { const Li = RT[S.i.r].life || [120, 1]; LIFE.i = Math.max(0, Li[0] - 90) + Li[1] * S.i.lv; }
  return LIFE;
}
function lifespan() { const L = lifeParts(); return L.m + L.i; }
let lifeShown = 0;
function lifeFloat() {                             // float 「壽元 +N」 when the immortal track added years (T4, 煉氣 level-ups)
  const n = lifespan(), d = n - lifeShown; lifeShown = n;
  if (d > 0 && S.i) { const b = PB(); if (b) { try { XX.ui.floatText(b.x, b.y + 2.7, b.z, '壽元 +' + d, '#bfe8c8', .95); } catch (e) { /* hud */ } } }
}
// [STEP 3] the 境界 panel's 修持 meters (§8.2); UI only (allocates; never per frame)
function meters() {
  const m = S.m, cap = capN(m.r, m.lv), zc = m.r === 1 ? capZq(m.lv) : 0, wt = weaponType();
  const prof = {}; for (const k of ['sword', 'sabre', 'fist']) { const v = S.prof[k] || 0, r = profTier(v), nx = PROF_T[Math.max(0, PROF_T.indexOf(r) - 1)]; prof[k] = { v: Math.floor(v), tier: r[1], next: r === PROF_T[0] ? 0 : nx[0], min: r[0], cur: k === wt }; }
  let yt = 0; for (const k of YI_TYPES) if (S.yi[k]) yt++;
  return { r: m.r, lv: m.lv, bar: RT[m.r].bar, N: S.N, capN: cap, capTop: capN(m.r, RT[m.r].max), over: Math.max(0, S.N - cap), kou: S.N / 10, xf: Object.assign({}, S.xf), zq: S.zq, capZq: zc, qh: S.qh, yh: S.yh,
    yi: Object.assign({}, S.yi), yiN: yt, prof, wt, sp: PL.sp || 0, spMax: PL.spMax || 0, imm: !!S.i,
    fantai: S.i ? (S.i.r === 4 ? Math.round(100 * S.i.lv / 40) : 100) : 0, life: lifespan(), lifeM: lifeParts().m, lifeI: LIFE.i, lifeIName: S.i ? RT[S.i.r].name : '',
    luan: S.cd.luan || 0, nichong: S.cd.nichong || 0, brk: S.cd.brk || 0, focus: S.focus, site: siteMul(), medBoost: S.flags.medMulT > 0 ? S.flags.medMulT : 0 };
}

// ---------------------------------------------------------------------------------------------------------------
// derived stats for 60 recalc (§2.4)
// ---------------------------------------------------------------------------------------------------------------
const ROW = { hp: 0, res: 0, realm: '', sub: '', resName: '', track: 'martial', tier: 1 };
function row() {
  const p = CACHE.p, L = DB.levels, mx = DB.maxLevel;
  let hp, res;
  if (p >= mx) { const a = L[mx - 1], b = L[mx]; hp = b.hp + (b.hp - a.hp) * (p - mx); res = b.res + (b.res - a.res) * (p - mx); }
  else { const f = Math.max(1, Math.floor(p)), c = Math.min(mx, f + 1), k = clamp(p - f, 0, 1); hp = L[f].hp + (L[c].hp - L[f].hp) * k; res = L[f].res + (L[c].res - L[f].res) * k; }
  const t = primary(), tr = S[t];
  ROW.hp = hp; ROW.res = res; ROW.realm = RT[tr.r].name; ROW.sub = bandOf(tr.r, tr.lv).name; ROW.resName = RT[S.m.r].bar; ROW.track = t === 'i' ? 'immortal' : 'martial'; ROW.tier = tr.r + 1;
  return ROW;
}
function fantai() {                            // 四肢百骸洗練: +1.2 % hp per 煉氣 level (+1.5 % per level of the later realms)
  if (!S.i) return 0; let f = 0;
  for (let k = 4; k <= S.i.r; k++) { const lv = k === S.i.r ? S.i.lv : (S.i.hist[k - 4] || RT[k].max); f += (k === 4 ? .012 : .015) * lv; }
  return f;
}
// derive(D, s, mod): fills the martial bar (體力 / 內力), the 靈力 pool and the 煉氣 defence factor
function derive(D, s, mod) {
  const m = S.m, ye = S.yh >= 100;
  if (m.r === 0) {
    D.mpMax = Math.round((60 + 2 * m.lv + 4 * s.vitality) * (1 + mod('mp') / 100));
    D.mpRegen = (5 + .2 * s.agility) * (1 + mod('mpRegen') / 100) + mod('mpRegenFlat');
  } else {
    D.mpMax = Math.round((40 + S.N + 8 * s.spirit) * (1 + mod('mp') / 100) * (ye ? 1.15 : 1));
    D.mpRegen = (.45 * s.spirit * (1 + mod('mpRegen') / 100) + .004 * S.N) * (ye ? 1.1 : 1) + mod('mpRegenFlat');
  }
  D.resName = RT[m.r].bar;
  if (S.i) {
    const r = S.i.r, lv = S.i.lv, base = r === 4 ? 60 + 10 * lv : r === 5 ? 500 + 15 * lv : r === 6 ? 1300 + 20 * lv : 2600 + 30 * lv;
    D.spMax = Math.round(base + 8 * s.spirit); D.spRegen = .3 * s.spirit + .5 + .05 * lv;
    const lq = r === 4 ? lv : (S.i.hist[0] || 40);
    D.pdef *= 1 + .008 * lq;
  } else { D.spMax = 0; D.spRegen = 0; }
}

// ---------------------------------------------------------------------------------------------------------------
// migration of every old save kind (§2.7 + RC-12): runs once, only when `realm` is absent and a `player` save exists
// ---------------------------------------------------------------------------------------------------------------
const WEST_GATE = { x: -40, z: -235.5, yaw: Math.PI / 2 };          // 鎮西街 at the 西柵門 (inside the town shelf)
function weaponOf(town) { const b = town && town.gear && town.gear.blade; const id = b && b.id; return id === 'eq_wp_01' ? 'sabre' : 'sword'; }
function legacyProgress(s) {      // same rule as 85 playerProgress() for a save without `town`
  if (s.lv > 1 || s.exp > 0 || (s.stones | 0) > 0 || Object.keys(s.learned || {}).length > 4) return true;
  const p = XX.save.get('pos', null); return !!(p && isFinite(p.x) && isFinite(p.z));
}
let migToast = null;
function migrateFrom(s) {
  const L = clamp(s.lv | 0, 1, DB.maxLevel), en = L >= DB.maxLevel ? 0 : DB.levels[L].exp;
  const frac = en > 0 ? clamp((+s.exp || 0) / en, 0, .999) : 0, Pold = L + frac;
  const T = XX.save.get('town', null);
  let kind;
  if (!isObj(T)) kind = legacyProgress(s) ? 'joined' : 'new';                                 // RC-12a: no `town` key = pre-town
  else if (T.sect || T.born === 'legacy' || T.born === 'skip' || (T.main | 0) >= 9) kind = 'joined';
  else if ((T.main | 0) >= 8) kind = 'route';
  else kind = 'mortal';
  S = blank();
  if (kind === 'mortal' || kind === 'new') {
    S.m = { r: 0, lv: clamp(1 + 3 * (L - 1) + Math.floor(3 * frac), 1, 20), xp: 0, hist: [] };
    // RC-12b: an old mortal save standing outside the town shelf (林口 / 青冥林 / the route) wakes at the 西柵門
    const p = XX.save.get('pos', null);
    if (kind === 'mortal' && p && isFinite(p.x) && isFinite(p.z) && Math.hypot(p.x + 4, p.z + 284) > 86) {
      XX.save.set('pos', { x: WEST_GATE.x, z: WEST_GATE.z, yaw: WEST_GATE.yaw, cy: WEST_GATE.yaw }); S.flags.migMoved = 1;
    }
  } else if (kind === 'route') {
    let q = canonInv(Math.max(CP[1], Pold)); if (q.r > 2) q = { r: 2, lv: 30 };
    S.m = { r: q.r, lv: q.lv, xp: 0, hist: canonHist(q.r) };
    S.xf.tuna = 1; if (q.r >= 2) S.xf.xiantian = 1;
    S.N = .5 * capN(q.r, q.lv);
  } else {
    let qm, ri, li;
    if (Pold <= 20) {
      const Pt = Pold / 1.25; qm = canonInv(Math.max(CP[1], Pt));
      ri = 4; li = clamp(Math.floor(1 + (Math.max(4, Pt) - 4) / .3 + 1e-6), 1, 40);
    } else {
      qm = { r: 3, lv: 40 };
      if (L <= 30) { ri = 4; li = clamp(20 + Math.round((L - 21) * 20 / 9), 1, 40); }
      else if (L <= 40) { ri = 5; li = 1 + Math.round((L - 31) * 49 / 9); }
      else { ri = 6; li = 1 + Math.round((L - 41) * 59 / 9); }
    }
    S.m = { r: qm.r, lv: qm.lv, xp: 0, hist: canonHist(qm.r) };
    const ih = []; for (let k = 4; k < ri; k++) ih.push(k === 4 ? 30 : k === 5 ? 40 : 50);
    S.i = { r: ri, lv: li, xp: 0, hist: ih }; S.focus = 'm'; S.flags.fc = 1;
    S.xf.yinqi = 1; if (qm.r >= 1) S.xf.tuna = 1; if (qm.r >= 2) S.xf.xiantian = 1;
    S.N = .5 * capN(qm.r, qm.lv);
    const wt = weaponOf(T);
    if (qm.r === 3) { S.qh = 100; S.yh = 100; S.yi[wt] = 1; }
    S.prof[wt] = Math.min(1000, 60 * L);
  }
  S.mig = 'p1:' + L + ':' + Math.round(+s.exp || 0);
  // points (§2.7): free respec when the old allocation exceeds the new path; skill points never shrink
  recompute();
  const tot = totals(), used = allocSum(), spent = spentSkill();
  let respec = false;
  if (used > tot.stat) { for (const k of STAT_IDS) PL.alloc[k] = 0; PL.statPts = tot.stat; respec = true; } else PL.statPts = tot.stat - used;
  PL.skillPts = Math.max(Math.max(0, s.skillPts | 0), tot.skill - spent);
  const names = RT[S.m.r].name + ' ' + S.m.lv + ' 級' + (S.i ? '・' + RT[S.i.r].name + ' ' + S.i.lv + ' 級' : '');
  migToast = kind === 'new' ? null : ['境界重修：舊修為折算為 ' + names].concat(respec ? ['境界重修：屬性點已退回，請重新分配'] : []);
  return kind;
}

// [review R2-F5] a v2 `player` whose `realm` key is missing / corrupt: lv = floor(P_eff). Rebuild conservatively on the canonical
// martial path at that P (sect members also get 煉氣 1 back so flight and sect arts stay usable); points resynced, no toast spam.
function rebuildV2(ps) {
  const T = XX.save.get('town', null), joined = isObj(T) && (T.sect || T.born === 'legacy' || T.born === 'skip' || (T.main | 0) >= 9);
  const route = isObj(T) && !joined && (T.main | 0) >= 8;
  const P0 = clamp(ps.lv | 0, 1, DB.maxLevel);
  S = blank();
  const q = canonInv(Math.min(P0, canonP(3, 40)));
  if (joined || route) { const qq = q.r >= 1 ? q : { r: 1, lv: 1 }; S.m = { r: qq.r, lv: qq.lv, xp: 0, hist: canonHist(qq.r) }; S.xf.tuna = 1; if (qq.r >= 2) S.xf.xiantian = 1; S.N = .5 * capN(qq.r, qq.lv); }
  else S.m = { r: 0, lv: clamp(q.r === 0 ? q.lv : 20, 1, 20), xp: 0, hist: [] };
  if (joined) { S.i = { r: 4, lv: 1, xp: 0, hist: [] }; S.xf.yinqi = 1; S.flags.fc = 1; }
  S.mig = 'v2:' + P0;
  recompute(); resyncPoints();
  migToast = ['境界資料遺失，已依修為重建：' + RT[S.m.r].name + ' ' + S.m.lv + ' 級' + (S.i ? '・煉氣期 1 級' : '')];
  return joined ? 'joined' : route ? 'route' : 'mortal';
}

// ---------------------------------------------------------------------------------------------------------------
// load / reset / new game
// ---------------------------------------------------------------------------------------------------------------
const R = {};
function afterLoad() {
  sync();
  for (const t of ['m', 'i']) { const tr = S[t]; if (tr) { const n = need(t); if (tr.xp > n) tr.xp = n; } }   // §2.6 fixRealm: xp ≤ need (needs P, so after sync)
  sync();
  let sw = null; try { sw = enforceSkills(); } catch (e) { XX.logErr('realm.enforce', e); }
  CHN.on = false; YI.stacks = 0; YI.spdN = 0; refreshYi(true);
  try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); }
  const ps = XX.save.get('player', null);
  if (isObj(ps)) { if (+ps.hp > 0) PL.hp = Math.min(+ps.hp, PL.hpMax); if (+ps.mp >= 0) PL.mp = Math.min(+ps.mp, PL.mpMax); }
  PL.sp = S.sp >= 0 ? Math.min(S.sp, PL.spMax || 0) : (PL.spMax || 0);
  if (sw) { migToast = (migToast || []).concat(['境界未至：「' + sw + '」暫且收起，換回入門功法']); try { C.save && C.save(); } catch (e) { /* combat */ } }
  lifeShown = lifespan(); hT = XX.time || 0;
}
function load() {
  const raw = XX.save.get('realm', undefined);
  let kind = 'loaded';
  if (raw !== undefined) { const f = fixRealm(raw); if (f) S = f; else { S = blank(); kind = 'corrupt'; } }
  if (kind === 'loaded' && S.i && S.focus === 'mix' && !S.flags.fc) {      // [review R1-F5] 'mix' was the old default, never chosen
    S.focus = 'm'; S.flags.fc = 1; migToast = (migToast || []).concat(['主修改為「武道為主」——可在角色面板・境界自行選擇']); kind = 'focus';
  }
  if (raw === undefined || kind === 'corrupt') {
    const ps = XX.save.get('player', null);
    if (isObj(ps) && (ps.v | 0) >= 2 && ps.lv >= 1) kind = rebuildV2(ps);       // [review R2-F5] never read a v2 lv as an old global level
    else if (isObj(ps) && ps.lv >= 1) kind = migrateFrom(ps);
    else { S = blank(); kind = 'new'; }
  }
  R.ready = true;
  afterLoad();
  if (kind !== 'loaded') {               // write once: `realm` v1 + `player` v2 (legacy lv kept); a second load never migrates
    // [review R2-F5] `realm` is set BEFORE `player` (one blob, one flush): a crash in between can no longer re-migrate a v2 player
    if (kind !== 'new') { save(false); try { C.save && C.save(); } catch (e) { /* combat */ } save(true); }
    if (kind === 'focus') kind = 'loaded';
  }
  R.loadKind = kind;
  return kind;
}
function reset() {                          // new game: 凡人境 1 級 (called by 60's newChar through XX.debug.newChar)
  S = blank(); capToast = ''; migToast = null; CHN.on = false; sync(); refreshYi(true); lifeShown = lifespan(); hT = XX.time || 0; hareNote = false;
  PL.sp = 0;
}
function skipStart() {                      // 跳過序章: 後天境 1 + 煉氣期 1 (「入宗時長老為你引氣入體」)
  S.m = { r: 1, lv: 1, xp: 0, hist: [CANON[0]] }; S.i = { r: 4, lv: 1, xp: 0, hist: [] }; S.focus = 'm'; S.flags.fc = 1;
  S.xf.tuna = 1; S.xf.yinqi = 1; S.N = 10;
  sync(); lifeShown = lifespan(); resyncPoints(); try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); }
  PL.hp = PL.hpMax; PL.mp = PL.mpMax; PL.sp = PL.spMax || 0;
  try { C.save && C.save(); } catch (e) { /* combat */ } save(true);
  return true;
}
// setRealm (debug / tests): place a track at (realm, lv) along the canonical path; points recomputed (allocations kept)
function setRealm(t, r, lv, o) {
  t = t === 'i' ? 'i' : 'm';
  if (typeof r === 'string') { const q = RT.find(x => x.id === r || x.name === r); r = q ? q.idx : NaN; }
  r = r | 0; if (r < FIRST[t] || r > LAST[t]) return false;
  lv = clamp(lv | 0 || 1, 1, RT[r].max);
  const hist = []; for (let k = FIRST[t]; k < r; k++) hist.push(t === 'm' ? CANON[k] : (k === 4 ? 30 : k === 5 ? 40 : 50));
  S[t] = { r, lv, xp: 0, hist };
  if (t === 'm' && r >= 1) S.xf.tuna = 1;
  sync(); resyncPoints(o); refreshYi(true); try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); } lifeShown = lifespan();
  PL.hp = PL.hpMax; PL.mp = PL.mpMax; if (PL.spMax > 0) PL.sp = PL.spMax;
  XX.emit('levelup', PL.lv);
  try { C.save && C.save(); } catch (e) { /* combat */ } save(true);
  return trackInfo(t);
}
// INTERIM until STEP 5 (T4 引氣入體): joining the sect grants 煉氣 1 like 跳過序章, so sect arts stay learnable
function bridgeJoin() {
  if (S.i) return false;
  S.i = { r: 4, lv: 1, xp: 0, hist: [] }; S.focus = 'm'; S.xf.yinqi = 1; S.flags.bridgeJoin = 1;
  sync(); resyncPoints(); try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); }
  PL.sp = PL.spMax || 0; save(true); return true;
}
function clearImmortal() { S.i = null; S.focus = 'm'; sync(); resyncPoints(); try { C.recalc(); } catch (e) { /* combat */ } save(true); }
// setCanonical(lv): C.setLevel(lv) (debug / presets) → the first canonical martial point with P ≥ lv; above 宗師 40 the
// immortal track carries the rest (old Lv 21+ mapping of §2.7)
function setCanonical(L) {
  L = clamp(+L || 1, 1, DB.maxLevel);
  if (L <= canonP(3, 40) + 1e-6) {
    let q = canonInv(L); if (canonP(q.r, q.lv) < L - 1e-6) { q = { r: q.r, lv: q.lv + 1 }; if (q.lv > RT[q.r].max) q = { r: q.r + 1, lv: 1 }; }
    S.i = null; S.focus = 'm'; return setRealm('m', q.r, q.lv);
  }
  S.m = { r: 3, lv: 40, xp: 0, hist: canonHist(3) };
  const ri = L <= 30 ? 4 : L <= 40 ? 5 : 6, li = ri === 4 ? clamp(20 + Math.round((L - 21) * 20 / 9), 1, 40) : ri === 5 ? 1 + Math.round((L - 31) * 49 / 9) : 1 + Math.round((L - 41) * 59 / 9);
  return setRealm('i', ri, li);
}

// ---------------------------------------------------------------------------------------------------------------
// STEP 2 — the mortal stage: 兵器熟練 (§3.3), 內力修為 N by 打坐 (§4.1), 天材地寶 (§7.4, RC-3), 內息紊亂, T1 can /
//   attempt (§4.5, §4.6, RC-7), stage-7 sub-steps (§3.5), town-task / hare 修為 amounts (§3.1, §3.4, RC-6)
// ---------------------------------------------------------------------------------------------------------------
const TL = () => XX.townLife || null;
const PB = () => XX.body || null;
const TYN = { sword: '劍', sabre: '刀', fist: '拳', spear: '槍' };
function weaponType() {                          // the equipped 佩刀: 精鋼快意刀 → 刀, 白虎妖爪套/徒手 → 拳, 神農丹藥杖 → 長兵, any other blade/fan → 劍
  const t = TL(), st = t && t.state, b = st && st.gear && st.gear.blade, id = b && b.id;
  if (!id || id === 'eq_wp_10') return 'fist';
  if (id === 'eq_wp_01') return 'sabre';
  if (id === 'eq_wp_12') return 'spear';
  return 'sword';
}
const PROF_T = [[1000, '化境', 14, 8, 4], [500, '精通', 10, 6, 2], [200, '熟練', 6, 4, 0], [50, '入門', 3, 0, 0], [0, '生疏', 0, 0, 0]];
function profTier(v) { for (let i = 0; i < PROF_T.length; i++) if (v >= PROF_T[i][0]) return PROF_T[i]; return PROF_T[PROF_T.length - 1]; }
const PMOD = {};
function realmMods() {                           // 60 recalc mod source: 熟練 of the equipped type + 內息紊亂
  for (const k in PMOD) delete PMOD[k];
  if (!R.ready) return PMOD;
  const r = profTier(S.prof[weaponType()] || 0);
  if (r[2]) PMOD.physAtk = r[2]; if (r[3]) PMOD.atkSpd = r[3]; if (r[4]) PMOD.crit = r[4];
  if (S.cd.luan > 0) { PMOD.hp = -10; PMOD.mpRegen = -50; }
  if (S.cd.nichong > 0) PMOD.hpRegen = -50;            // [STEP 5] 靈氣逆衝 (failed 引氣入體): 氣血回復 −50 %
  return PMOD;
}
if (Array.isArray(C.modSources)) C.modSources.push(realmMods);
function addProf(ty, n, cap) {
  if (!S.prof || S.prof[ty] == null) return 0;
  const v0 = S.prof[ty], v = Math.min(cap == null ? 1000 : cap, v0 + (+n || 0)); if (!(v > v0)) return 0;
  S.prof[ty] = v;
  const a = profTier(v0), b = profTier(v);
  if (a !== b) { toast('兵器熟練・' + TYN[ty] + '・' + b[1]); try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); } XX.emit('cultivate', 'prof', ty); }
  return v - v0;
}
// gain per landed basic / 兵器百解 hit (≥ 0.3 s apart): +max(0.1, 1 − prof/1100); 木人樁 and 野兔 cap at 200 (熟練)
let profT = -9;
XX.on('enemyHit', (e, dealt) => {
  if (!R.ready || !e || !(dealt > 0) && !e.dummy) return;
  const sk = e.hitSk; if (!(sk === 'basic' || (sk && sk.charCodeAt(0) === 106 && sk.charCodeAt(1) === 119))) return;    // 'basic' | 'jw_*'
  if (XX.time - profT < .3) return; profT = XX.time;
  const ty = weaponType(), v = S.prof[ty] || 0;
  addProf(ty, Math.max(.1, 1 - v / 1100), (e.dummy || e.mundane) ? 200 : 1000);
});

// 內力修為 N: 打坐 with 吐納心法 while the martial bar is ≥ 99 % full; cap by realm / level (gains only, RC-2)
const HALL = { x: -12.1, z: -315 }, TEMPLE = { x: -12.4, z: -220.4 }, SHRINE = { x: -181, z: -86 };
const nearQ = (b, q) => Math.abs(b.x - q.x) < 10 && Math.abs(b.z - q.z) < 10;     // module level: no closure per call (R2-F7)
function siteMul() {
  const b = PB(); if (!b) return 1;
  if (XX.aura && XX.aura.effects) return Math.max(0.75, Math.min(3.5, XX.aura.effects(b.x, b.z).cultMul));
  if (XX.zone && XX.zone.id === 'sect') return 1.2;
  return nearQ(b, HALL) || nearQ(b, TEMPLE) || nearQ(b, SHRINE) ? 1.2 : 1;
}
function rateN() {
  const m = S.m; let r = m.r === 0 ? .1 : m.r === 1 ? .12 + .01 * m.lv : m.r === 2 ? .3 + .012 * m.lv : .6 + .015 * m.lv;
  const sp = (PL.stats && PL.stats.spirit) || 10; let mn = 0; try { const M = C.mods ? C.mods() : null; mn = (M && M.neili) || 0; } catch (e) { mn = 0; }
  r *= (1 + .03 * (sp - 10)) * (1 + mn / 100) * siteMul() * (S.flags.medMulT > 0 ? 1.5 : 1);
  return Math.max(0, r);
}
const MED = { on: false, t: 0, note: false, capNote: false, zqNote: false, yhNote: false, ft: -9 };
XX.on('meditate', on => { MED.on = !!on; MED.t = 0; MED.note = false; MED.capNote = false; MED.zqNote = false; MED.yhNote = false; });
function cultivateN(dt) {
  if (!S.xf.tuna) {
    if (!MED.note && (S.m.r > 0 || S.m.lv >= 10)) { MED.note = true; toast(S.m.r > 0 ? '尚缺內功心法：集齊武林秘籍殘頁交給秦師父' : '尚無內功心法，打坐只能調息回氣'); }
    return;
  }
  const cap = capN(S.m.r, S.m.lv);
  if (S.N >= cap) { if (!MED.capNote) { MED.capNote = true; toast(cap > 0 ? '內力已至此境上限，當勤修境界' : '凡人境十級後方能運轉心法'); } return; }
  const n0 = S.N; S.N = Math.min(cap, S.N + rateN() * dt);
  if (Math.floor(S.N) > Math.floor(n0)) {
    const b = PB(); if (b && XX.time - MED.ft > .95) { MED.ft = XX.time; try { XX.ui.floatText(b.x, b.y + 2.1, b.z, '內力 +1', '#9fd8ff', .8); if (XX.xvfx && XX.xvfx.meditationPulse) { const am = (XX.wuxing && XX.wuxing.getAuraAt) ? XX.wuxing.getAuraAt(b.x, b.z).mult : 1; XX.xvfx.meditationPulse(b, am); } } catch (e) { /* hud */ } }
    XX.emit('cultivate', 'neili', Math.floor(S.N));
    if (S.m.r > 0) { try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); } }
    if (n0 < 10 && S.N >= 10) firstKou();
    save(false);
  }
}
function firstKou() {
  if (S.flags.kou) return; S.flags.kou = 1;
  if (S.m.r === 0) { toast('第一口內力已成——可在角色面板（B）衝擊後天境'); try { const b = PB(); if (b && XX.fx && XX.fx.ring) XX.fx.ring({ x: b.x, y: b.y, z: b.z, r: 3, element: 'lilac', dur: .9 }); } catch (e) { /* fx */ } }
  XX.emit('cultivate', 'kou', 1);
}
function learnXinfa(k) {                         // 《吐納心法》 (85: 秦師父 assembles 3 殘頁) → also 小周天吐納 jn_p_01 (equippable from 後天 1)
  if (!S.xf || S.xf[k] == null || S.xf[k]) return false;
  S.xf[k] = 1;
  if (k === 'tuna') { try { if (!PL.learned.jn_p_01 && DB.skill('jn_p_01')) PL.learned.jn_p_01 = 1; C.save && C.save(); } catch (e) { XX.logErr('realm.xinfa', e); } }
  XX.emit('xinfa', k); save(true);
  return true;
}

// 天材地寶 (§7.4): effects by DB.treasures[id].fx; returns {ok, msg}
function useTreasure(id) {
  const T = DB.treasures && DB.treasures[id], f = T && T.fx; if (!f) return { ok: false, msg: '此物不知如何服用。' };
  const heal = n => { try { C.healPlayer(n, true); } catch (e) { PL.hp = Math.min(PL.hpMax, PL.hp + n); } };
  if (f.lvl) {                                   // 玉髓天靈果: +1 level of 修為 on the primary track (RC-1: refused by a 凡人)
    if (mortal()) return { ok: false, msg: '凡胎受不住此果藥力。' };
    const t = primary(), tr = S[t]; if (tr.lv >= RT[tr.r].max && tr.xp >= need(t)) return { ok: false, msg: '修為已至圓滿，此果無益。' };
    addXp(t, need(t)); afterLevels(1, t); save(true); return { ok: true, msg: '果香入腹，修為大進。' };
  }
  if (f.N) {                                     // 百年老山野參: 內力 +max(15, 6 % cap), ≤ 150 % cap, + heal; usable without 心法 (RC-3)
    const cap = capN(S.m.r, S.m.lv); if (!(cap > 0)) return { ok: false, msg: '凡人境十級以上，方受得住參力。' };
    const lim = 1.5 * cap; if (S.N >= lim - .01) return { ok: false, msg: '藥力已盈，再服無益。' };
    const n0 = S.N; S.N = Math.min(lim, S.N + Math.max(f.N, (f.Npct || 0) / 100 * cap)); if (f.heal) heal(f.heal);
    try { C.recalc(); } catch (e) { /* combat */ } XX.emit('cultivate', 'neili', Math.floor(S.N));
    if (n0 < 10 && S.N >= 10) firstKou(); save(true);
    return { ok: true, msg: '參力化開，內力 +' + Math.round(S.N - n0) + '（' + Math.floor(S.N) + ' 點）。' };
  }
  if (f.zq) { if (!(S.m.r === 1 && S.xf.xiantian)) return { ok: false, msg: S.m.r > 1 ? '已入先天，此花無益。' : '需先參悟先天功，方能煉化。' }; const z0 = Math.floor(S.zq); S.zq = Math.min(capZq(S.m.lv) + 2, S.zq + f.zq); if (Math.floor(S.zq) <= z0) return { ok: false, msg: '真氣已盈，此花無益。' }; XX.emit('cultivate', 'zq', Math.floor(S.zq)); save(true); return { ok: true, msg: '先天真氣 +' + (Math.floor(S.zq) - z0) + ' 縷。' }; }
  if (f.yh) { if (S.m.r < 2) return { ok: false, msg: '先天境方能化開雪蓮藥力。' }; if (S.yh >= 100) return { ok: false, msg: '氣海早已化液，雪蓮無益。' }; S.yh = clamp(S.yh + f.yh, 0, 100); PL.mp = Math.min(PL.mpMax, PL.mp + PL.mpMax * (f.restore || 0)); if (PL.spMax > 0) PL.sp = Math.min(PL.spMax, PL.sp + PL.spMax * (f.restore || 0)); if (S.yh >= 100) liquefy(); save(true); return { ok: true, msg: '氣海化液 +' + f.yh + '%。' }; }
  if (f.vit) { if (S.flags.vit2) return { ok: false, msg: '朱果之力已融入血肉，再服無益。' }; S.flags.vit2 = 1; S.flags.zhuguo = 1; try { C.recalc(); } catch (e) { /* combat */ } heal(300); save(true); return { ok: true, msg: '龍血入脈，筋骨如鐵：體魄永久 +2。' }; }
  if (f.medMul) { S.flags.medMulT = f.dur || 600; save(true); return { ok: true, msg: '心神澄明，打坐事半功倍。' }; }
  if (f.heal) { heal(f.heal); return { ok: true, msg: '傷勢稍復。' }; }
  return { ok: false, msg: '此物尚不能服用。' };
}

// breakthrough checks (§4.5, §4.6, RC-17b) — can(id) → {ok, chance, parts, reqs, why, pill}
const PILL_OF = { T1: 'pill_01', T2: 'pill_02', T3: 'pill_03', T4: 'pill_04' };
const TARGET_NAME = { T1: '後天境', T2: '先天境', T3: '武道宗師', T4: '引氣入體', T5: '築基期', T6: '金丹期', T7: '元嬰期' };
function blockWhy(id) {                            // global conditions; '' = clear
  const sheetOpen = XX.state === 'paused' && XX.ui && XX.ui.isOpen && XX.ui.isOpen() === 'sheet';     // the 境界 panel pauses the game (the card is read there; attempt() runs after it closes)
  if (XX.state !== 'play' && !sheetOpen) return '此刻無法衝關';
  if (PL.dead) return '氣血已竭';
  if (SEQ.on) return '衝關之中';
  const b = PB(); if (b && (b.air || b.fly || b.swim || b.onRaft)) return '需腳踏實地';
  if (S.cd.luan > 0) return '內息紊亂，需先調息（' + fmtT(S.cd.luan) + '）';
  if (S.cd.nichong > 0) return '靈氣逆衝，需先調息（' + fmtT(S.cd.nichong) + '）';
  if (S.cd.brk > 0 && id !== 'T4') return '調息中 ' + fmtT(S.cd.brk);
  try { const D = XX.route && XX.route.life && XX.route.life.duel ? XX.route.life.duel() : null; if (D) return '比試之中'; } catch (e) { /* route */ }
  const E = XX.enemies; if (b && E) for (let i = 0; i < E.length; i++) { const e = E[i]; if (e && e.alive !== false && !e.dead && e.aggro && Math.abs(e.x - b.x) < 25 && Math.abs(e.z - b.z) < 25 && Math.hypot(e.x - b.x, e.z - b.z) < 25) return '附近有妖物'; }
  return '';
}
const fmtT = s => { s = Math.ceil(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function can(id, o) {
  o = o || {};
  const out = { id, ok: false, chance: 0, parts: [], reqs: [], why: '', pill: null, target: TARGET_NAME[id] || '' };
  const d = T_OF[id]; if (!d) { out.why = '未知的關隘'; return out; }
  const stt = PL.stats || {}, com = stt.comprehension || 10, vit = stt.vitality || 10, pity = id === 'T4' ? Math.min(30, 10 * (S.tries[id] | 0)) : Math.min(20, 5 * (S.tries[id] | 0));
  const m = S.m, bar = PL.mpMax > 0 ? PL.mp / PL.mpMax : 0, rn = RT[m.r].bar || '內力';
  const req = (t, ok) => { out.reqs.push([t, !!ok]); return !!ok; };
  let base = 0;
  if (id === 'T1') {
    if (m.r !== 0) { out.why = '已破凡人之境'; return out; }
    req('凡人境十級以上（目前 ' + m.lv + ' 級）', m.lv >= 10);
    req('內力一口以上（' + Math.floor(S.N) + ' 點）', S.N >= 10);
    req(rn + '將滿（需 90%，目前 ' + Math.floor(bar * 100) + '%）', bar >= .9 - 1e-6);
    base = 25 + 3 * (m.lv - 10) + 30 * (1 - Math.exp(-Math.max(0, S.N - 10) / 12)) + .4 * (com - 10) + .3 * (vit - 10);
    out.parts.push(['基礎', 25], ['等級', 3 * (m.lv - 10)], ['內力', 30 * (1 - Math.exp(-Math.max(0, S.N - 10) / 12))], ['悟性', .4 * (com - 10)], ['體魄', .3 * (vit - 10)]);
  } else if (id === 'T2') {
    if (m.r !== 1) { out.why = m.r < 1 ? '尚未破入後天' : '已破後天之境'; return out; }
    const cap = capN(1, m.lv);
    req('後天境十級以上（目前 ' + m.lv + ' 級）', m.lv >= 10);
    req('參悟《紫霞先天功》', !!S.xf.xiantian);
    req('先天真氣三縷以上（' + Math.floor(S.zq) + ' 縷）', S.zq >= 3);
    req('內力將滿（需 90%，目前 ' + Math.floor(bar * 100) + '%）', bar >= .9 - 1e-6);
    const a = 1.5 * (m.lv - 10), z = Math.min(30, 6 * (Math.floor(S.zq) - 3)), n = cap > 0 ? 10 * Math.min(1, S.N / cap) : 0;
    base = 15 + a + z + n + .4 * (com - 10) + .3 * (vit - 10);
    out.parts.push(['基礎', 15], ['等級', a], ['真氣', z], ['內力', n], ['悟性', .4 * (com - 10)], ['體魄', .3 * (vit - 10)]);
  } else if (id === 'T3') {
    if (m.r !== 2) { out.why = m.r < 2 ? '尚未破入先天' : '已入宗師之境'; return out; }
    let yt = 0; for (const k of YI_TYPES) if (S.yi[k]) yt++;
    req('先天境十級以上（目前 ' + m.lv + ' 級）', m.lv >= 10);
    req('氣海化液（' + Math.floor(S.yh) + '%）', S.yh >= 100);
    req('悟得武道真意（' + yt + ' 種）', yt >= 1);
    req('內力將滿（需 90%，目前 ' + Math.floor(bar * 100) + '%）', bar >= .9 - 1e-6);
    const a = 1.5 * (m.lv - 10), y = Math.min(20, 10 * Math.max(0, yt - 1));
    base = 15 + a + y + .5 * (com - 10) + .2 * (vit - 10);
    out.parts.push(['基礎', 15], ['等級', a], ['真意', y], ['悟性', .5 * (com - 10)], ['體魄', .2 * (vit - 10)]);
  } else if (id === 'T4') { base = canT4(out, o, req, com, vit); if (base == null) return out; }
  else { base = canImm(out, o, req, com, id); if (base == null) return out; }
  if (pity) out.parts.push(['保底', pity]);
  const pid = PILL_OF[id] || AUX_OF[id], bp = pid && DB.breakPills && DB.breakPills[pid], have = pid ? (TL() && TL().has ? TL().has(pid) | 0 : 0) : 0;
  if (bp) { const use = !!o.pill && have > 0, bb = out.jyK ? Math.round(bp.bonus * out.jyK) : bp.bonus; out.pill = { id: pid, name: bp.name, bonus: bb, have, use }; if (use) out.parts.push([bp.name, bb]); }
  const raw = base + pity + (out.pill && out.pill.use ? out.pill.bonus : 0) + (out.jyB || 0);
  out.chance = Math.round(clamp(raw, 5, 95));
  if (out.chance < 50 && (id === 'T1' || id === 'T2' || id === 'T3')) out.hint = id === 'T1' ? '再練幾級、多攢內力，成功率更高' : id === 'T2' ? '再練幾級、多凝幾縷先天真氣，成功率更高' : '再練幾級、多悟一種真意，成功率更高';
  for (const p of out.parts) p[1] = Math.round(p[1] * 10) / 10;
  let all = true; for (const r of out.reqs) if (!r[1]) all = false;
  out.why = out.noPill ? '丹藥未得・後續版本開放' : blockWhy(id) || (all ? '' : '條件未足');
  out.ok = all && !out.why;
  return out;
}
// attempt(id, {pill, force, r}): RC-7 — roll, pill, bar, tries, cd and the 修為 result are committed and flushed BEFORE the
// 4 s sequence (which only presents them); death / reload during the sequence cannot undo it
const SEQ = { on: false, t: 0, id: '', ok: false, info: null, k: 0 };
function attempt(id, o) {
  o = o || {};
  const c = can(id, o); if (!c.ok) { toast(c.why || '條件未足'); return false; }
  if (c.pill && c.pill.use) { const t = TL(); if (!(t && t.take && t.take(c.pill.id, 1))) c.pill.use = false; }
  const roll = Math.floor(Math.random() * 100), ok = o.force != null ? !!o.force : roll < c.chance;
  if (id === 'T4') spendJiyuan(c);               // [STEP 5] the 機緣 chosen are consumed, success or not (§6.1)
  else if (T_OF[id][0] === 'i') { const t = TL(); if (t && t.take) t.take(REQ_PILL[id], 1); PL.sp = 0; }   // T5–T7: the required pill + the whole 靈力
  else PL.mp = 0;                                // T1–T3: the whole martial bar is spent, success or not
  let info = null;
  if (ok) applyBreak(id, true); else info = applyFail(id, o.r, true);
  XX.emit('breakAttempt', id, ok, { chance: c.chance, roll, info });
  SEQ.on = true; SEQ.t = 0; SEQ.id = id; SEQ.ok = ok; SEQ.info = info; SEQ.k = 0;
  XX.lockMove('realm', true); PL.invuln = Math.max(PL.invuln || 0, 4.3);
  try { if (XX.playerFx && XX.playerFx.isMeditating && XX.playerFx.isMeditating()) XX.playerFx.meditate(false); } catch (e) { /* player */ }
  try { const b = PB(); if (b && XX.fx) { XX.fx.lotus && XX.fx.lotus({ follow: b, r: 1.3, dur: 4.2, a: .9 }); XX.fx.pillar && XX.fx.pillar({ follow: b, r: .9, taper: 1, h: 3, style: 1, element: 'lilac', dur: 4, a: .5 }); } } catch (e) { /* fx */ }
  return true;
}
function seqTick(dt) {
  if (!SEQ.on) return;
  if (XX.state === 'title' || PL.dead) { SEQ.on = false; XX.lockMove('realm', false); return; }     // committed already: nothing to undo
  SEQ.t += dt;
  const b = PB();
  while (SEQ.k < 3 && SEQ.t >= SEQ.k * 1.25) { try { if (b && XX.fx && XX.fx.ring) XX.fx.ring({ x: b.x, y: b.y + .1, z: b.z, r: 1.5 + SEQ.k * .75, element: 'lilac', dur: 1, a: .9 }); } catch (e) { /* fx */ } try { HIT.shake = Math.max(HIT.shake || 0, .2); } catch (e) { /* engine */ } SEQ.k++; }
  if (SEQ.t >= 4) { SEQ.on = false; XX.lockMove('realm', false); showBreak(SEQ.id, SEQ.ok, SEQ.info); }
}
// back to the title / a new game while the 4 s show runs: the result is already committed (RC-7), so just drop the show —
// otherwise it resumed on the next character (movement lock + a stale 突破 banner)
function seqCancel() { if (!SEQ.on) return; SEQ.on = false; XX.lockMove('realm', false); }
XX.on('state', st => { if (st === 'title') seqCancel(); });
function clearLuan() { if (!(S.cd.luan > 0) && !(S.cd.nichong > 0)) return false; S.cd.luan = 0; S.cd.nichong = 0; S.cd.brk = Math.min(S.cd.brk, 0); try { C.recalc(); } catch (e) { /* combat */ } save(true); return true; }

// stage 7 「薦書」 sub-steps (§3.5, RC-3): 85's tracker asks while main === 7; targets for a / b are chosen by 85
function questStep() {
  const m = S.m;
  if (m.r >= 1 || S.i) return { sub: 'e', title: '薦書', text: '內力已成，回沈氏祠堂見族長', progress: null };
  if (m.lv < 10) return { sub: 'a', title: '凡人修行', text: '族長：「林中妖物，凡人刀劍傷它不得。」做鎮上差事、採集、獵野兔（凡人境 ' + m.lv + '/10 級）', progress: [m.lv, 10] };
  if (S.N < 10 && !S.xf.tuna) return { sub: 'b', title: '內功心法', text: '集齊武林秘籍殘頁，交給青竹武館秦師父（或以天材地寶得內力）', progress: null };
  if (S.N < 10) return { sub: 'c', title: '練出內力', text: '按 Z 打坐，練出第一口內力（內力 ' + Math.floor(S.N) + '/10）', progress: [Math.floor(S.N), 10] };
  return { sub: 'd', title: '衝擊後天', text: '打開角色面板（B）・境界，衝擊後天境', progress: null };
}
// 修為 amounts: 野兔 (§3.1) and town tasks (§3.4; 後天+ half a kill, the per-day cap is 85's, RC-6)
// [review R1-F10 / R2-F3] a hare pays 4 + ⌊lv/2⌋ (7–13 hares a level), but the meadow tires: H (hares hunted, decaying with a
// 5-minute time constant of play) above 16 scales the yield by 16/H, so hunting is worth at most ≈ 3.2 hares a minute however fast
// the player kills (RC-6: 30 min of pure hunting stays ≤ 凡人 14 even at 12 kills/min). H is saved (S.flags.hH): a reload does not refresh it.
let hT = 0, hareNote = false;
function hareXp() {
  if (S.m.r !== 0) return 1;
  const now = XX.time || 0; let H = (+S.flags.hH || 0) * Math.exp(-Math.max(0, now - hT) / 300); hT = now;
  H += 1; S.flags.hH = Math.round(H * 100) / 100;
  const k = H <= 16 ? 1 : 16 / H;
  if (k < .7 && !hareNote) { hareNote = true; toast('野兔越來越警覺——獵得太急，所得修為漸少；不妨做做鎮上差事'); }
  if (k >= .95) hareNote = false;
  return Math.max(1, Math.round((4 + Math.floor(S.m.lv / 2)) * k));
}
const taskXp = base => mortal() ? (base | 0) + 3 * S.m.lv : Math.max(1, Math.round(.5 * E(CACHE.p)));
function step2Tick(dt) {
  seqTick(dt);
  if (S.cd.luan > 0) { S.cd.luan = Math.max(0, S.cd.luan - dt); if (!(S.cd.luan > 0)) { try { C.recalc(); } catch (e) { /* combat */ } toast('內息已平'); } }
  if (S.flags.medMulT > 0) S.flags.medMulT = Math.max(0, S.flags.medMulT - dt);
  if (MED.on && PL.meditating && XX.state === 'play') { MED.t += dt; if (MED.t > .8 && PL.mp >= PL.mpMax * .99 - .01) { cultivateN(dt); cultivateZq(dt); cultivateQh(dt); } }
  step4Tick(dt);
}

// ---------------------------------------------------------------------------------------------------------------
// STEP 4 — 先天真氣 縷 (§4.3), 氣海 → 化液 (§4.4), 《紫霞先天功》 at the 溪畔石龕 (§4.2), 悟意 sites (§5.1), 意 (§5.2),
//   意壓, one-time 機緣 nodes (§7.4), 龍血朱果 體魄; the channel runner shared by the 參悟 / 觀想 / 機緣 interactions
// ---------------------------------------------------------------------------------------------------------------
const statOf = k => (PL.stats && PL.stats[k]) || 10;
const medK = () => siteMul() * (S.flags.medMulT > 0 ? 1.5 : 1);
const NUMC = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
function cultivateZq(dt) {                       // 後天 ≥ 10 with 紫霞先天功: one 縷 per ≈ 45 s; each completed 縷 drains 20 % of the bar
  const m = S.m; if (m.r !== 1 || m.lv < 10 || !S.xf.xiantian) return;
  const cap = capZq(m.lv);
  if (S.zq >= cap) { if (!MED.zqNote) { MED.zqNote = true; toast('先天真氣已至此境上限（' + cap + ' 縷）'); } return; }
  const z0 = S.zq; S.zq = Math.min(cap, S.zq + dt / 45 * (1 + .02 * (statOf('comprehension') - 10)) * medK());
  if (Math.floor(S.zq + 1e-9) > Math.floor(z0 + 1e-9)) {
    PL.mp = Math.max(0, PL.mp - .2 * PL.mpMax);
    const b = PB(), n = Math.floor(S.zq + 1e-9);
    try { if (b) { XX.ui.floatText(b.x, b.y + 2.2, b.z, '先天真氣 +1 縷', '#e3c8ff', 1); if (XX.fx && XX.fx.ring) XX.fx.ring({ x: b.x, y: b.y + .1, z: b.z, r: 1.6, element: 'lilac', dur: .7 }); } } catch (e) { /* hud */ }
    XX.emit('cultivate', 'zq', n);
    if (n === 3) toast('先天真氣已凝三縷——可在角色面板（B）衝擊先天境');
    save(false);
  }
}
function cultivateQh(dt) {                       // 先天: 氣海 0..100 (≈ 6 min at 先天 1), then 化液 at 先天 ≥ 10 (≈ 8 min)
  const m = S.m; if (m.r < 2) return;
  if (S.qh < 100) {
    const q0 = S.qh; S.qh = Math.min(100, S.qh + .375 * (1 + m.lv / 30) * dt * medK());
    if (S.qh >= 100) { toast(m.lv >= 10 || m.r >= 3 ? '氣海充盈——繼續打坐，真氣將凝而化液' : '氣海充盈——先天十級後方能化液'); XX.emit('cultivate', 'qh', 100); save(true); }
    else if (Math.floor(q0 / 10) !== Math.floor(S.qh / 10)) save(false);
    return;
  }
  if (S.yh >= 100) return;
  if (m.r === 2 && m.lv < 10) { if (!MED.yhNote) { MED.yhNote = true; toast('氣海已滿，先天十級後方能化液'); } return; }
  const y0 = S.yh; S.yh = Math.min(100, S.yh + .3 * (1 + .02 * (statOf('comprehension') - 10)) * dt * medK());
  if (S.yh >= 100) liquefy();
  else if (Math.floor(y0 / 10) !== Math.floor(S.yh / 10)) { XX.emit('cultivate', 'yh', Math.floor(S.yh)); save(false); }
}
function liquefy() {                             // banner + 內力 max × 1.15 / regen × 1.1 (derive reads S.yh)
  if (S.flags.yhDone) return; S.flags.yhDone = 1; S.yh = 100;
  banner('氣海化液', '真氣凝液，內力如潮', 'gold');
  try { const b = PB(); if (b && XX.fx) { XX.fx.pillar && XX.fx.pillar({ follow: b, r: 1.1, taper: 1, h: 8, style: 2, element: 'water', dur: 2, a: .7 }); XX.fx.ring && XX.fx.ring({ x: b.x, y: b.y + .1, z: b.z, r: 3, element: 'water', dur: 1.2 }); } } catch (e) { /* fx */ }
  try { C.recalc(); } catch (e) { XX.logErr('realm.recalc', e); }
  XX.emit('cultivate', 'yh', 100); save(true);
}

// ---- 龍血朱果: 體魄 +2 permanent (60 recalc adds statFlat); STEP 5 reads flags.zhuguo as a T4 機緣 ----
const statFlat = k => (k === 'vitality' && S.flags.vit2 ? 2 : 0);

// ---- channel runner: 〔F〕 → N s 打坐 channel, cancelled by moving (> 0.8 m), a hit, death or leaving play ----
const CHN = { on: false, t: 0, dur: 0, x: 0, z: 0, hp: 0, label: '', done: null };
function channel(dur, label, done) {
  const b = PB(); if (CHN.on || !b || SEQ.on) return false;
  if (b.air || b.fly || b.swim) { toast('需腳踏實地'); return false; }
  CHN.on = true; CHN.t = 0; CHN.dur = dur; CHN.x = b.x; CHN.z = b.z; CHN.hp = PL.hp; CHN.label = label; CHN.done = done;
  try { XX.ui.prompt && XX.ui.prompt(label + '……', false); } catch (e) { /* hud */ }
  try { const F = XX.fx; if (F && F.lotus) F.lotus({ follow: b, r: 1.1, dur: Math.min(dur, 6), a: .6 }); } catch (e) { /* fx */ }
  return true;
}
function channelTick(dt) {
  if (!CHN.on) return;
  const b = PB();
  if (XX.state !== 'play' || PL.dead || !b || Math.hypot(b.x - CHN.x, b.z - CHN.z) > .8 || PL.hp < CHN.hp - .5) {
    CHN.on = false; try { XX.ui.prompt && XX.ui.prompt(''); } catch (e) { /* hud */ }
    if (XX.state === 'play' && !PL.dead) toast(CHN.label + '被打斷了');
    return;
  }
  CHN.hp = Math.max(CHN.hp, PL.hp);
  CHN.t += dt; if (CHN.t < CHN.dur) return;
  CHN.on = false; try { XX.ui.prompt && XX.ui.prompt(''); } catch (e) { /* hud */ }
  const f = CHN.done; CHN.done = null; try { f && f(); } catch (e) { XX.logErr('realm.channel', e); }
}

// ---- 《紫霞先天功》: 溪畔石龕, 〔F〕「參悟石壁」 5 s (後天 ≥ 10) ----
function shrineAct() {
  const m = S.m;
  if (S.xf.xiantian) { toast('石壁紫氣隱隱，先天功訣早已了然於心。'); return; }
  if (m.r < 1 || (m.r === 1 && m.lv < 10)) { toast('石壁上刻著些看不懂的紋路……（需後天境十級）'); return; }
  channel(5, '參悟石壁', () => {
    if (!learnXinfa('xiantian')) return;
    banner('紫霞先天功', '石壁紫氣氤氳，先天功訣了然於心', 'gold');
    toast('打坐（Z）時凝練先天真氣，集滿三縷可衝擊先天境');
    try { const b = PB(); if (b && XX.fx && XX.fx.pillar) XX.fx.pillar({ x: SHRINE.x, z: SHRINE.z, r: 1, h: 6, style: 1, element: 'lilac', dur: 1.6, a: .6 }); } catch (e) { /* fx */ }
  });
}

// ---- 悟意 sites (§5.1): 先天 ≥ 5, 精通 (prof ≥ 500) in the site's type with that type equipped; 15 s 觀想 ----
const WUYI = [
  { id: 'wjb', type: 'sword', name: '萬劍碑', x: 117.6, z: 34.2, r: 3.4, view: '碑上劍痕縱橫' },
  { id: 'lxt', type: 'sabre', name: '落霞亭', x: 177, z: -71, r: 5, view: '亭外楓葉如刀' },
  { id: 'gpt', type: 'fist', name: '觀瀑台', x: -40, z: -4, r: 5, view: '飛瀑轟鳴如雷' }
];
const YI_NAME = { sword: '劍意', sabre: '刀意', fist: '拳意', spear: '槍意' };
const YI_SUB = { sword: '劍隨心走，意在劍先', sabre: '刀出無回，一往無前', fist: '拳勢如雷，力透千鈞', spear: '槍出如龍' };
const WEAP_HOLD = { sword: '持劍', sabre: '持刀', fist: '空手' };
function wuyiChance(type) { const pf = S.prof[type] || 0; return Math.round(clamp(30 + .8 * (statOf('comprehension') - 10) + Math.min(25, Math.max(0, (pf - 500) / 20)), 5, 95)); }
function wuyiWhy(s) {                            // '' = may 觀想
  const m = S.m, pf = S.prof[s.type] || 0;
  if (S.yi[s.type]) return '已悟得' + YI_NAME[s.type] + '。';
  if (m.r < 2 || (m.r === 2 && m.lv < 5)) return s.view + '，以你如今的境界看不出門道（需先天境五級）。';
  if (pf < 500) return TYN[s.type] + '法尚未精通（熟練 ' + Math.floor(pf) + '/500），悟不出' + YI_NAME[s.type] + '。';
  if (weaponType() !== s.type) return '需' + WEAP_HOLD[s.type] + '觀想，方能悟得' + YI_NAME[s.type] + '。';
  const cd = S.cd.wuyi[s.id] || 0; if (cd > 0) return '心神未復，' + fmtT(cd) + ' 後再來。';
  if (SEQ.on) return '衝關之中';
  return '';
}
function wuyiAct(s) {
  const why = wuyiWhy(s); if (why) { toast(why); return; }
  channel(15, '觀想' + s.name, () => {
    const ch = wuyiChance(s.type), ok = Math.random() * 100 < ch;
    if (ok) {
      S.yi[s.type] = 1; refreshYi(true);
      banner(YI_NAME[s.type], YI_SUB[s.type], 'gold');
      try { const b = PB(); if (b && XX.fx) { XX.fx.pillar && XX.fx.pillar({ follow: b, r: 1.2, taper: 1, h: 10, style: 2, element: s.type === 'sword' ? 'metal' : s.type === 'sabre' ? 'earth' : 'lightning', dur: 2, a: .8 }); } } catch (e) { /* fx */ }
      if (S.m.r < 3) toast('真意初悟：持' + TYN[s.type] + '時傷害 +3%；入宗師後方能盡展' + YI_NAME[s.type]);
      XX.emit('yiGained', s.type);
    } else { S.cd.wuyi[s.id] = 60; toast('觀想良久，未有所得（' + ch + '%）。一分鐘後再試。'); }
    save(true);
  });
}

// ---- 意 (§5.2): one preallocated state, refreshed on level / equip / 真意 changes; 60's basic / melee read it ----
const YI = { on: false, full: false, type: '', band: 0, range: 0, cone: 0, line: 0, lineW: 1.2, linePct: 0, pierce: 0, stackMax: 0, stacks: 0, stackT: 0,
  armor: 0, kbMul: 1, ring: 0, ringPct: 0, echo: 0, spdN: 0, spdT: 0, dmg: 1, skill: 1, wt: '', key: -1, ft: -9 };
const B4 = (a, b) => a[b - 1];
const WT_I = { sword: 1, sabre: 2, fist: 3, spear: 4 };
function refreshYi(force) {
  const wt = weaponType(), m = S.m, key = (WT_I[wt] || 0) * 1000 + (S.yi[wt] ? 100 : 0) + m.r * 10 + (m.r === 3 ? Math.ceil(m.lv / 10) : 0) + (R.ready ? 0 : 5000);   // numeric: no allocation at 2 Hz
  if (!force && key === YI.key) return;
  YI.key = key; YI.wt = wt;
  YI.on = false; YI.full = false; YI.type = ''; YI.band = 0; YI.range = 0; YI.cone = 0; YI.line = 0; YI.linePct = 0; YI.pierce = 0; YI.stackMax = 0; YI.stacks = 0; YI.stackT = 0;
  YI.armor = 0; YI.kbMul = 1; YI.ring = 0; YI.ringPct = 0; YI.echo = 0; YI.dmg = 1; YI.skill = 1;
  const spd0 = YI.spdN; YI.spdN = 0; YI.spdT = 0;
  if (R.ready && S.yi[wt]) {
    YI.on = true; YI.type = wt;
    if (m.r < 3) YI.dmg = 1.03;                                          // a 真意 before 宗師: +3 % with that type only
    else {
      const b = clamp(Math.ceil(m.lv / 10), 1, 4); YI.full = true; YI.band = b; YI.skill = 1 + .06 * b;
      if (wt === 'sword') { YI.range = B4([.6, .9, 1.2, 1.5], b); YI.line = B4([5, 6, 7, 8], b); YI.linePct = B4([.45, .6, .75, .9], b); YI.pierce = B4([3, 4, 5, 6], b); YI.stackMax = B4([3, 4, 5, 6], b); YI.dmg = 1 + B4([.05, .08, .11, .15], b); }
      else if (wt === 'sabre') { YI.range = B4([.3, .4, .5, .6], b); YI.cone = B4([20, 30, 40, 50], b); YI.armor = B4([.2, .25, .3, .4], b); YI.kbMul = 1.3; YI.dmg = 1 + B4([.08, .12, .16, .22], b); }
      else if (wt === 'fist') { YI.ring = B4([2.2, 2.6, 3, 3.4], b); YI.ringPct = B4([.5, .65, .8, 1], b); YI.echo = b >= 3 ? 2 : 1; YI.dmg = 1 + B4([.04, .07, .1, .14], b); }
      else if (wt === 'spear') { YI.range = B4([1.2, 1.6, 2, 2.4], b); YI.dmg = 1 + B4([.06, .09, .12, .16], b); }
    }
  }
  if (spd0) { try { C.recalc(); } catch (e) { /* combat */ } }
}
// 60 calls this for every landed basic hit (combo index i): 劍意 crit stacks / 拳意 attack-speed stacks
function yiHit(i) {
  if (!YI.full) return;
  if (YI.type === 'sword') {
    if (YI.stacks < YI.stackMax) { YI.stacks++; if (YI.stacks === YI.stackMax && XX.time - YI.ft > .5) { YI.ft = XX.time; const b = PB(); try { if (b) XX.ui.floatText(b.x, b.y + 2.3, b.z, '劍意・' + NUMC[YI.stacks], '#f3e6b0', 1); } catch (e) { /* hud */ } } }
    YI.stackT = 4;
  } else if (YI.type === 'fist') {
    const n0 = YI.spdN; YI.spdN = Math.min(5, YI.spdN + 1); YI.spdT = 3;
    if (YI.spdN !== n0) { try { C.recalc(); } catch (e) { /* combat */ } if (YI.spdN === 5 && XX.time - YI.ft > .5) { YI.ft = XX.time; const b = PB(); try { if (b) XX.ui.floatText(b.x, b.y + 2.3, b.z, '拳意・五', '#f3e6b0', 1); } catch (e) { /* hud */ } } }
  }
}
function yiTick(dt) {
  if (YI.stackT > 0 && (YI.stackT -= dt) <= 0) YI.stacks = 0;
  if (YI.spdT > 0 && (YI.spdT -= dt) <= 0 && YI.spdN) { YI.spdN = 0; try { C.recalc(); } catch (e) { /* combat */ } }
}
// 意壓 (2 Hz): enemies within 6 m whose power ≤ P_eff − 3 get atkMul × 0.9 (60 damagePlayer reads e.yiYa)
let yaT = 0;
function yaScan(dt) {
  if ((yaT -= dt) > 0) return; yaT = .5;
  refreshYi(false);
  const E = XX.enemies, b = PB(); if (!E || !b) return;
  const on = YI.full, lim = CACHE.p - 3;
  for (let i = 0; i < E.length; i++) {
    const e = E[i]; if (!e) continue;
    const v = on && e.alive !== false && Math.abs(e.x - b.x) < 6 && Math.abs(e.z - b.z) < 6 && (e.p != null ? e.p : e.lv || 1) <= lim && Math.hypot(e.x - b.x, e.z - b.z) < 6;
    if (v) e.yiYa = 1; else if (e.yiYa) e.yiYa = 0;
  }
}
const YMOD = {};
function yiMods() { for (const k in YMOD) delete YMOD[k]; if (YI.spdN) YMOD.atkSpd = 3 * YI.spdN; return YMOD; }
if (Array.isArray(C.modSources)) C.modSources.push(yiMods);

// ---- one-time 機緣 nodes (§7.4): small lilac glints; flags in realm.flags ----
const JIYUAN = [
  { id: 'jy_flower', item: 'tr_03r', name: '先天無漏花', x: -186.5, z: -90.5, r: 2.2, text: '石龕後的崖縫裡，開著一朵晶瑩的白花。', need: () => true },
  { id: 'jy_lotus', item: 'tr_11', name: '青蓮道心草', x: 121, z: 22, r: 2.2, text: '塔下石縫生著一株青蓮小草，靈氣盎然。', need: () => true },
  { id: 'jy_fruit', item: 'tr_09', name: '龍血朱果', x: 10, z: 140, r: 2.4, text: '老藤上垂著一枚殷紅如血的朱果。', need: () => true },
  { id: 'jy_jade', item: 'tr_07', name: '玉髓天靈果', x: 110, z: 80, r: 2.4, text: '古道旁的斷劍下，結著一枚玉白的靈果。', need: () => true }
];
function jiyuanAct(n) {
  if (S.flags[n.id]) return;
  channel(2, '採取' + n.name, () => {
    const t = TL(); if (!t || !t.give) return;
    if (!t.give(n.item, 1)) return;
    S.flags[n.id] = 1; save(true);
    if (n.it) n.it.off = true;
    banner('機緣', n.text, 'gold'); toast('獲得 ' + n.name);
  });
}
const INTS = [];
function siteInit() {
  const pfx = XX.playerFx; if (!pfx || !pfx.addInteractable || INTS.length) return;
  INTS.push(pfx.addInteractable({ id: 'rl_shrine', x: SHRINE.x, y: null, z: SHRINE.z, r: 3.2, prio: .5, label: () => S.xf.xiantian ? '觀看石壁' : '參悟石壁・溪畔石龕', onInteract: shrineAct }));
  for (const s of WUYI) INTS.push(pfx.addInteractable({ id: 'rl_' + s.id, x: s.x, y: null, z: s.z, r: s.r, prio: .2, label: () => '觀想・' + s.name + (S.yi[s.type] ? '（已悟' + YI_NAME[s.type] + '）' : ''), onInteract: () => wuyiAct(s) }));
  for (const n of JIYUAN) { n.it = { id: 'rl_' + n.id, x: n.x, y: null, z: n.z, r: n.r, prio: .3, off: !!S.flags[n.id], label: '採取・' + n.name, onInteract: () => jiyuanAct(n) }; INTS.push(pfx.addInteractable(n.it)); }
}
let glT = 0;
function jiyuanTick(dt) {                        // glints (≤ 1 per 1.2 s per node within 40 m; flags may change after a reload)
  if ((glT -= dt) > 0) return; glT = 1.2;
  const b = PB(); if (!b) return;
  for (const n of JIYUAN) {
    if (n.it) n.it.off = !!S.flags[n.id];
    if (S.flags[n.id] || Math.abs(n.x - b.x) > 40 || Math.abs(n.z - b.z) > 40) continue;
    try { if (XX.fx && XX.fx.glow) XX.fx.glow({ x: n.x, y: XX.groundY(n.x, n.z) + .5, z: n.z, r: .55, element: 'lilac', dur: 1.1, a: .8 }); } catch (e) { /* fx */ }
  }
}
function step4Tick(dt) {
  channelTick(dt); yiTick(dt); yaScan(dt); jiyuanTick(dt); step5Tick(dt);
  if (S.cd.wuyi) for (const k in S.cd.wuyi) { const v = S.cd.wuyi[k] - dt; if (v > 0) S.cd.wuyi[k] = v; else delete S.cd.wuyi[k]; }
}
XX.on('realmLevel', () => refreshYi(false));
XX.on('breakthrough', (id, ok) => { if (ok) { refreshYi(true); if (id === 'T3') toast(YI.full ? YI_NAME[YI.type] + '貫通：普攻與招式盡帶「意」' : '宗師之境：持已悟真意的兵器，招式方帶「意」'); } });

// ---------------------------------------------------------------------------------------------------------------
// STEP 5 — 仙道: T4 引氣入體 (§6.1, RC-9) with its 機緣 (洗靈池 / 開脈通玄靈丹 / 靈泉水 / 龍血朱果), 靈氣逆衝, T5–T7 (§6.5),
//   靈氣 吐納 while 打坐 (§6.2), 吸納靈石, 引氣療傷, the 洗靈池 and 靈泉 interactables, flight on 靈力 (§6.4, RC-8)
// ---------------------------------------------------------------------------------------------------------------
const POOL = { x: 22, z: 14, r: 2.3 };                 // 洗靈池: east of the 大殿 on the sect terrace (probed open ground; the spec's (14, 30) is inside the hall)
const SPRING = { x: -31.6, z: 102.6, r: 2.2 };         // 靈泉: 寒潭觀景台 (old 寒潭階 head; the shore itself is flight-only)
const REQ_PILL = { T5: 'pill_05', T6: 'pill_07', T7: 'pill_10' }, AUX_OF = { T5: 'pill_06', T6: 'pill_08', T7: 'pill_09' };
const IMM_GATE = { T5: [4, 30, 10, 40], T6: [5, 40, 8, 38], T7: [6, 50, 6, 50] };   // [realm idx, gate lv, base, required-pill bonus]
const PHY5 = { daogu: 1, tianling: 1, shengti: 1, hundun: 1, hongmeng: 1, fenghuang: 1 }, PHY2 = { jingu: 1, tige: 1 };
const ROOT0 = { kind: null, pts: 12, mult: 1, name: '未知' };
const joinedP = () => { try { const t = TL(); return !!(t && t.joined && t.joined()); } catch (e) { return false; } };
const hasIt = id => { const t = TL(); return t && t.has ? t.has(id) | 0 : 0; };
function rootG() { try { const g = XX.hero && XX.hero.rootGrade ? XX.hero.rootGrade() : null; if (g && isFinite(g.pts)) return g; } catch (e) { /* hero */ } return ROOT0; }
function physique() {                            // 命格 體質 (§6.1): +5 each for the six 道體, +2 for 筋骨強健 / 體格健朗, cap 10
  let n = 0;
  try { const H = XX.hero && XX.hero.get ? XX.hero.get() : null, f = H && H.rpg && H.rpg.fates; if (Array.isArray(f)) for (const id of f) n += PHY5[id] ? 5 : PHY2[id] ? 2 : 0; } catch (e) { n = 0; }
  return Math.min(10, n);
}
function martialT4() { const m = S.m; return Math.min(18, m.r === 1 ? .2 * m.lv : m.r === 2 ? 6 + .2 * m.lv : m.r === 3 ? 12 + .15 * m.lv : 0); }
function nearPool(b) { return !!b && Math.abs(b.x - POOL.x) < 6 && Math.abs(b.z - POOL.z) < 6 && Math.hypot(b.x - POOL.x, b.z - POOL.z) < 5.5; }
// [review R1-F2] the 機緣 bonus scales with the 靈根 (a 雜靈根 draws less from the same pool / pill); first-try odds at 先天 1 with
// 洗靈池 + 開脈通玄靈丹 ≈ 雜 35 % · 真 55–65 % · 地 70 % · 天 ≈ 80 %+ (stats and 體質 move it further)
const JYK = { za: .45, zhen: .8, di: .95, yi: 1.05, tian: 1.15 };
const jyK = g => (g && JYK[g.kind]) || .8;
function jyList(o, k) {                          // the non-pill 機緣 of T4; default: every available one is used unless o[k] === false
  const atP = nearPool(PB()), fr = hasIt('tr_09') > 0 || S.flags.zhuguo === 1, sc = b => Math.round(b * (k || 1));
  const L = [
    { k: 'wash', name: '洗靈池', bonus: sc(12), avail: atP && !(S.cd.wash > 0), note: S.cd.wash > 0 ? '池中靈氣未復（' + fmtT(S.cd.wash) + '）' : atP ? '池畔靈氣氤氳' : '需身在洗靈池畔（大殿東側）' },
    { k: 'quan', name: '靈泉水', bonus: sc(15), avail: hasIt('lingquan') > 0, note: '持有 ' + hasIt('lingquan') },
    { k: 'fruit', name: '龍血朱果', bonus: sc(15), avail: fr, note: S.flags.zhuguo === 1 ? '朱果之力尚存' : '持有 ' + hasIt('tr_09') }
  ];
  for (const j of L) j.use = j.avail && (o[j.k] == null ? true : !!o[j.k]);
  return L;
}
function canT4(out, o, req, com, vit) {
  if (S.i) { out.why = '已引氣入體'; return null; }
  if (o.pill == null) o.pill = true;
  const g = rootG(), ph = physique(), ma = martialT4(), jk = jyK(g.kind ? g : null), jy = jyList(o, jk);
  let jb = 0, any = !!o.pill && hasIt('pill_04') > 0;
  for (const j of jy) if (j.use) { jb += j.bonus; any = true; }
  req('已拜入雲夢宗', joinedP());
  req('習得《雲夢引氣訣》', !!S.xf.yinqi);
  req('武道後天境以上（目前 ' + RT[S.m.r].name + '）', S.m.r >= 1);
  req('機緣（至少擇一）', any);
  out.jy = jy; out.jyB = jb; out.root = g; out.jyK = jk;
  const a = Math.min(16, .8 * (com - 10)), v = Math.min(8, .4 * (vit - 10));
  out.parts.push(['基礎', 8], ['靈根', g.pts], ['悟性', a], ['體魄', v]); if (ph) out.parts.push(['體質', ph]); out.parts.push(['武道', ma]);
  for (const j of jy) if (j.use) out.parts.push([j.name, j.bonus]);
  return 8 + g.pts + a + v + ph + ma;
}
function canImm(out, o, req, com, id) {          // T5–T7 (§6.5): gate level, the required pill (no source yet → 「丹藥未得」), 靈力 ≥ 90 %
  const G = IMM_GATE[id], ti = S.i;
  if (!ti) { out.why = '未入仙途'; return null; }
  if (ti.r !== G[0]) { out.why = ti.r < G[0] ? '境界未至' : '已破此境'; return null; }
  const rp = REQ_PILL[id], bp = DB.breakPills && DB.breakPills[rp], hv = hasIt(rp), spb = PL.spMax > 0 ? PL.sp / PL.spMax : 0, g = rootG();
  req(RT[G[0]].name + G[1] + ' 級以上（目前 ' + ti.lv + ' 級）', ti.lv >= G[1]);
  req('服用' + (bp ? bp.name : rp) + '（持有 ' + hv + '）', hv > 0);
  if (id === 'T7') req('渡過天劫（此版暫以天象代之）', true);
  req('靈力將滿（需 90%，目前 ' + Math.floor(spb * 100) + '%）', spb >= .9 - 1e-6);
  out.noPill = !(hv > 0); out.reqPill = { id: rp, name: bp ? bp.name : rp, have: hv };
  const a = 1.5 * (ti.lv - G[1]), r2 = g.pts / 2, c2 = .5 * (com - 10);
  const lc = lingConc();
  const auraB = id === 'T5' ? (lc >= 5 ? 12 : lc >= 4 ? 8 : lc >= 3 ? 5 : 0) : 0;
  out.parts.push(['基礎', G[2]], ['等級', a], ['靈根', r2], ['悟性', c2], [bp ? bp.name : '主丹', G[3]]);
  if (auraB) out.parts.push(['靈脈', auraB]);
  return G[2] + a + r2 + c2 + G[3] + auraB;
}
function spendJiyuan(c) {                        // T4: every 機緣 ticked is consumed, success or not (the pill is taken by attempt())
  const t = TL();
  for (const j of c.jy || []) {
    if (!j.use) continue;
    if (j.k === 'wash') S.cd.wash = 300;                                   // RC-9: refills after 5 min of play
    else if (j.k === 'quan') { if (t && t.take) t.take('lingquan', 1); }
    else if (j.k === 'fruit') {
      if (S.flags.zhuguo === 1) S.flags.zhuguo = 2;
      else if (t && t.take && t.take('tr_09', 1)) { S.flags.vit2 = 1; S.flags.zhuguo = 2; }   // eaten in the rite: its 體魄 +2 applies too
    }
  }
}
function immortalBorn() {                        // T4 success: 雲夢引氣訣 kept, flight unlocked for a joined player (RC-8)
  S.xf.yinqi = 1; S.cd.nichong = 0; LQ.acc = 0;
  if (joinedP()) { XX.flags.flight = true; setTimeout(() => { if (XX.state === 'play') toast('御劍：空中再按 Space 御劍飛行（耗靈力）'); }, 4600); }
  setTimeout(() => { if (XX.state === 'play' && S.i) toast('主修：武道為主（擊殺修為歸武道）——可在角色面板・境界改為仙武同修或仙道為主'); }, 7600);
  XX.emit('immortal', 1);
}
// 靈氣 吐納 (§6.2; RC-16 raised ×1.5: need_i/200 instead of /300): immortal 修為 need_i/200 per s × 靈氣濃度 × 靈根 mult (× 1.5 青蓮道心草), applied in 0.5 s batches
const LQ_DIV = 200;
const LQ = { acc: 0, t: 0, shown: 0, ft: -9, conc: 1, mult: 1 };
let AURA_OVR = null; // [XX ch2] { mult, name } set by 89-ch2-world.js when inside Qingzhou nodes or with Yunmeng vein feedback
function setAuraOverride(mult, name) {
  if (mult == null || !(mult > 0)) AURA_OVR = null;
  else AURA_OVR = { mult: +mult, name: String(name || '') };
  LQ.t = 0;
  return AURA_OVR;
}
function getAuraInfo() {
  if (AURA_OVR) return { mult: lingConc(), name: AURA_OVR.name || '靈脈' };
  const b = PB();
  if (XX.aura && XX.aura.at && b) {
    const a = XX.aura.at(b.x, b.z);
    const elL = (XX.wuxing && XX.wuxing.label) ? XX.wuxing.label(a.terrainEl) : '';
    return { mult: Math.max(0.5, Math.min(5.0, a.aura)), name: a.hotspotName + (elL ? '・' + elL + '行' : '') + '（×' + a.tide.toFixed(1) + '）', tide: a.tide, terrainEl: a.terrainEl };
  }
  if (nearPool(b)) return { mult: 2, name: '洗靈池・聚靈陣眼' };
  const z = XX.zone && XX.zone.id;
  if (z === 'pagodaE' || z === 'coldPool') return { mult: 1.5, name: z === 'pagodaE' ? '聽濤峰・清靈' : '寒潭・靈脈' };
  if (z === 'sect') return { mult: 1.2, name: '雲夢宗・下游靈脈' };
  if (z === 'town') return { mult: .4, name: '煙雨鎮・靈脈末梢' };
  return { mult: 1, name: '山野靈氣' };
}
function lingConc() {
  if (AURA_OVR) return Math.max(.2, AURA_OVR.mult);
  const b = PB();
  if (XX.aura && XX.aura.effects && b) return XX.aura.effects(b.x, b.z).cultMul;
  if (nearPool(b)) return 2;
  const z = XX.zone && XX.zone.id;
  return z === 'pagodaE' || z === 'coldPool' ? 1.5 : z === 'sect' ? 1.2 : z === 'town' ? .4 : 1;
}
function lingRate() { if (!S.i) return 0; return need('i') / LQ_DIV * lingConc() * rootG().mult * (S.flags.medMulT > 0 ? 1.5 : 1); }
function cultivateLing(dt) {
  const t = S.i; if (!t) return;
  if (t.lv >= RT[t.r].max && t.xp >= need('i')) return;                  // 圓滿: 吐納 adds nothing
  if ((LQ.t -= dt) <= 0) { LQ.t = .5; LQ.conc = lingConc(); LQ.mult = rootG().mult; }
  LQ.acc += need('i') / LQ_DIV * LQ.conc * LQ.mult * (S.flags.medMulT > 0 ? 1.5 : 1) * dt;
  if (LQ.acc < 1 || LQ.t < .45) return;                                  // batch: at most twice per second
  const n = Math.floor(LQ.acc); LQ.acc -= n; LQ.shown += n;
  const ups = addXp('i', n); if (ups) afterLevels(ups, 'i'); else sync();
  const b = PB(); if (b && XX.time - LQ.ft > 1.5) { LQ.ft = XX.time; try { XX.ui.floatText(b.x, b.y + 2.1, b.z, '靈氣 +' + LQ.shown, '#bfe8ff', .8); } catch (e) { /* hud */ } LQ.shown = 0; }
  XX.emit('cultivate', 'lingqi', t.lv);
  saveT = Math.min(saveT, 3);
}
// 吸納靈石 (§6.2): 20 靈石 → E(P_eff)·0.8 immortal 修為, at most once per 2 s
let absT = -9;
function absorbStones() {
  const say = (ok, msg) => { toast(msg); return { ok, msg }; };
  if (!S.i) return say(false, '未曾引氣入體，靈石之氣無從吸納。');
  if (XX.time - absT < 2) return say(false, '靈氣尚在運化，稍候再吸納。');
  if ((PL.stones | 0) < 20) return say(false, '靈石不足（需 20 枚）。');
  const t = S.i; if (t.lv >= RT[t.r].max && t.xp >= need('i')) return say(false, '修為已至圓滿，當尋突破。');
  absT = XX.time;
  try { if (C.addStones) C.addStones(-20); else PL.stones -= 20; } catch (e) { PL.stones = Math.max(0, (PL.stones | 0) - 20); }
  const n = Math.max(1, Math.round(E(CACHE.p) * .8)), ups = addXp('i', n); afterLevels(ups, 'i');
  try { const b = PB(); if (b) { XX.ui.floatText(b.x, b.y + 2.2, b.z, '仙道修為 +' + n, '#bfe8ff', 1); if (XX.fx && XX.fx.ring) XX.fx.ring({ x: b.x, y: b.y + .1, z: b.z, r: 1.4, element: 'water', dur: .7 }); } } catch (e) { /* fx */ }
  XX.emit('cultivate', 'stones', n); save(true);
  return say(true, '吸納靈石 20 枚・仙道修為 +' + n);
}
// 洗靈池 / 靈泉 interactables (+ small glints; no per-frame allocation)
function poolAct() {
  if (S.i) { toast('於池畔打坐（Z），吐納靈氣事半功倍。'); return; }
  if (!joinedP()) { toast('雲夢宗弟子方可入池。'); return; }
  if (S.cd.wash > 0) { toast('池中靈氣未復（' + fmtT(S.cd.wash) + '）——亦可以靈丹、靈泉為機緣，在角色面板引氣入體。'); }
  else toast('池中靈氣氤氳——在角色面板（B）・境界，以洗靈池為機緣引氣入體。');
  try { if (XX.ui && XX.ui.open) XX.ui.open('sheet'); } catch (e) { /* hud */ }
}
function springAct() {
  const t = TL(), day = t && t.state ? t.state.day | 0 : 0;
  if (S.flags.lqDay === day + 1) { toast('泉眼今日靈氣已盡，明日再來。'); return; }
  channel(2, '汲取靈泉', () => { if (!(t && t.give && t.give('lingquan', 1))) return; S.flags.lqDay = day + 1; save(true); toast('獲得 靈泉水（引氣入體的機緣）'); });
}
const INT5 = { pool: null, spring: null };
function step5Init() {
  const pfx = XX.playerFx; if (!pfx || !pfx.addInteractable || INT5.pool) return;
  INT5.pool = pfx.addInteractable({ id: 'rl_pool', x: POOL.x, y: null, z: POOL.z, r: 4.6, prio: .4, label: () => S.i ? '洗靈池・池畔打坐（靈氣倍增）' : '洗靈池・引氣入體', onInteract: poolAct });
  INT5.spring = pfx.addInteractable({ id: 'rl_spring', x: SPRING.x, y: null, z: SPRING.z, r: SPRING.r, prio: .3, label: '汲取・靈泉水', onInteract: springAct });
}
let pgT = 0;
function poolTick(dt) {
  if ((pgT -= dt) > 0) return; pgT = 1.4;
  const b = PB(); if (!b) return;
  if (Math.abs(b.x - SPRING.x) < 30 && Math.abs(b.z - SPRING.z) < 30) {   // 靈泉 seep: a faint glint (none after today's draw)
    const t = TL(), day = t && t.state ? t.state.day | 0 : 0;
    if (S.flags.lqDay !== day + 1) try { if (XX.fx && XX.fx.glow) XX.fx.glow({ x: SPRING.x + (Math.random() - .5) * 1.2, y: XX.groundY(SPRING.x, SPRING.z) + .3, z: SPRING.z + (Math.random() - .5) * 1.2, r: .5, element: 'water', dur: 1.3, a: .6 }); } catch (e) { /* fx */ }
    return;
  }
  if (Math.abs(b.x - POOL.x) > 40 || Math.abs(b.z - POOL.z) > 40) return;
  try { if (XX.fx && XX.fx.glow) XX.fx.glow({ x: POOL.x + (Math.random() - .5) * 2.4, y: XX.groundY(POOL.x, POOL.z) + .35, z: POOL.z + (Math.random() - .5) * 2.4, r: .7, element: S.cd.wash > 0 ? 'water' : 'lilac', dur: 1.3, a: S.cd.wash > 0 ? .35 : .7 }); } catch (e) { /* fx */ }
}
function step5Tick(dt) {
  if (S.cd.wash > 0) S.cd.wash = Math.max(0, S.cd.wash - dt);
  if (S.cd.nichong > 0) { S.cd.nichong = Math.max(0, S.cd.nichong - dt); if (!(S.cd.nichong > 0)) { try { C.recalc(); } catch (e) { /* combat */ } toast('逆衝的靈氣已平'); } }
  if (S.i && MED.on && PL.meditating && XX.state === 'play' && MED.t > .8) {
    cultivateLing(dt);
    if (PL.sp > 0 && PL.hp < PL.hpMax) {                                   // 引氣療傷: 打坐 hp regen × 1.5 while 靈力 lasts (1 靈力/s)
      const k = (XX.playerFx && XX.playerFx.tune && XX.playerFx.tune.medHpPct) || .03;
      PL.hp = Math.min(PL.hpMax, PL.hp + PL.hpMax * k * .5 * dt); PL.sp = Math.max(0, PL.sp - dt);
    }
  }
  poolTick(dt);
}

// ---------------------------------------------------------------------------------------------------------------
// public API (§10) — later steps extend it (can / attempt / yi / prof / useTreasure / questStep / absorbStones)
// ---------------------------------------------------------------------------------------------------------------
Object.assign(R, {
  ready: false,
  state: () => S,
  P: () => CACHE.p, Pm: () => CACHE.pm, Pi: () => CACHE.pi,
  isMortal: mortal, hasImmortal: () => !!S.i,
  track: trackInfo, primary, label, row, derive, baseStat, fantai, totals,
  gain, need: t => need(t || primary()), meets, reqText: q => (q && q.text) || '',
  setFocus(f) { if (!S.i || (f !== 'm' && f !== 'mix' && f !== 'i')) return false; S.focus = f; S.flags.fc = 1; sync(); try { C.recalc(); } catch (e) { /* combat */ } save(true); return true; },
  capN: (r, lv) => capN(r == null ? S.m.r : r, lv == null ? S.m.lv : lv), capZq, canonP, canonInv, E,
  reset, skipStart, setCanonical, load, save, bridgeJoin,
  bands: r => RT[r].bands, realms: RT,
  // STEP 2
  can, attempt, busy: () => SEQ.on, prof: t => S.prof[t || weaponType()] || 0, profTier: v => { const r = profTier(v); return { name: r[1], min: r[0] }; }, addProf, weaponType,
  zoneText, lifespan, meters, short: r => SHORT[r] || (RT[r] && RT[r].name) || '',
  learnXinfa, hasXinfa: k => !!(S.xf && S.xf[k]), N: () => S.N, useTreasure, questStep, hareXp, taskXp, luan: () => S.cd.luan || 0, clearLuan, rateN,
  // STEP 4
  yi: YI, yiHit, refreshYi, statFlat, wuyiChance, wuyiSites: WUYI, jiyuan: JIYUAN, channel, channeling: () => CHN.on, liquefy,
  // STEP 5
  absorbStones, nichong: () => S.cd.nichong || 0, washCd: () => S.cd.wash || 0, nearPool: () => nearPool(PB()), pool: POOL, spring: SPRING,
  lingRate, lingConc, setAuraOverride, getAuraInfo, rootInfo: rootG, physique, jyNames: { wash: '洗靈池', quan: '靈泉水', fruit: '龍血朱果' }
});
XX.realm = R;
XX.EVENTS && ['realmLevel', 'breakthrough', 'breakAttempt', 'cultivate', 'xinfa', 'yiGained', 'immune', 'immortal'].forEach(n => { if (XX.EVENTS.indexOf(n) < 0) XX.EVENTS.push(n); });

// new game: 60's newChar() (through XX.debug.newChar) resets the player; reset the realm first so its recalc sees 凡人 1
{
  const nc = XX.debug && XX.debug.newChar;
  if (typeof nc === 'function') XX.debug.newChar = function () { seqCancel(); reset(); const r = nc.apply(this, arguments); sync(); try { C.recalc(); } catch (e) { /* combat */ } const tot = totals(); PL.statPts = tot.stat - allocSum(); PL.skillPts = Math.max(0, tot.skill - spentSkill()); PL.hp = PL.hpMax; PL.mp = PL.mpMax; PL.sp = 0; save(true); return r; };
  const ld = C.load;
  if (typeof ld === 'function') C.load = function () { const r = ld.apply(this, arguments); try { afterLoad(); } catch (e) { XX.logErr('realm.reload', e); } return r; };
}
// toasts of the migration wait for play
XX.on('state', st => { if (st !== 'play' || !migToast) return; const a = migToast; migToast = null; a.forEach((m, i) => setTimeout(() => { if (XX.state === 'play') toast(m); }, 1800 + i * 2600)); });
// the combat autosave also writes `realm` (current 靈力)
let tickErr = 0, tickOff = false;              // RC-13: the 62 tick disables itself after 50 errors
XX.reg && XX.reg('tick', function realmTick(dt, raw) {
  if (XX.state === 'title' || !R.ready || tickOff) return;
  if ((saveT -= raw || dt || 0) <= 0) { saveT = 15; save(false); }
  if (S.cd.brk > 0) S.cd.brk = Math.max(0, S.cd.brk - (dt || 0));
  try { step2Tick(dt || 0); } catch (e) { XX.logErr('realm.tick', e); if (++tickErr > 50) { tickOff = true; XX.logErr('realm.tick', new Error('realm tick disabled after 50 errors')); } }
}, 'realmTick');

// ---------------------------------------------------------------------------------------------------------------
// debug (§10)
// ---------------------------------------------------------------------------------------------------------------
{ const g0 = XX.debug.give; XX.debug.give = function (id, n) { if (DB.skill && DB.skill(id)) return g0.apply(this, arguments); const t = TL(); return t && t.items && t.items[id] ? t.give(id, n == null ? 1 : n) : false; }; }   // [STEP 5] items too (pill_05 …)
Object.assign(XX.debug, {
  setRealm(t, r, lv) { return setRealm(t, r, lv); },
  clearImmortal,
  realmGain: (n, src) => gain(n, src),
  cultivate(o) {
    o = o || {};
    if (o.N != null) S.N = Math.max(0, +o.N || 0); if (o.zq != null) S.zq = Math.max(0, +o.zq || 0);
    if (o.qh != null) S.qh = clamp(+o.qh || 0, 0, 100); if (o.yh != null) S.yh = clamp(+o.yh || 0, 0, 100);
    if (o.yi && S.yi[o.yi] != null) S.yi[o.yi] = 1;
    if (o.prof) for (const k in o.prof) if (S.prof[k] != null) S.prof[k] = clamp(+o.prof[k] || 0, 0, 1000);
    if (o.xf) for (const k of [].concat(o.xf)) if (S.xf[k] != null) S.xf[k] = 1;
    if (S.yh >= 100) S.flags.yhDone = 1; else delete S.flags.yhDone;
    sync(); refreshYi(true); try { C.recalc(); } catch (e) { /* combat */ } save(true); return JSON.parse(JSON.stringify(S));
  },
  breakthrough(id, ok, r) { return ok === false ? applyFail(id, r) : applyBreak(id); },
  attempt(id, o) { return attempt(id, o); },
  // acceptance §11.7: n real attempts from one fixed state (the state, bar, bag pill and tries are restored after each) → success rate
  rolls(id, n, o) {
    const snap = JSON.stringify(S), mp = PL.mp, hp = PL.hp, stp = PL.statPts, skp = PL.skillPts, c = can(id, o || {}); if (!c.ok) return { why: c.why };
    const em = XX.emit; let k = 0; XX.emit = function (ev) { if (ev === 'breakAttempt' || ev === 'breakthrough' || ev === 'realmLevel') return; return em.apply(XX, arguments); };
    try {
      for (let i = 0; i < n; i++) {
        const pid = c.pill && c.pill.use ? c.pill.id : null;
        if (attempt(id, o || {}) && SEQ.ok) k++;
        S = JSON.parse(snap); PL.mp = mp; PL.hp = hp; PL.statPts = stp; PL.skillPts = skp; SEQ.on = false; XX.lockMove('realm', false); PL.invuln = 0;
        if (pid && TL() && TL().give) TL().give(pid, 1);
        sync(); try { C.recalc(); } catch (e) { /* combat */ } PL.mp = mp;
      }
    } finally { XX.emit = em; sync(); try { C.recalc(); } catch (e) { /* combat */ } PL.mp = mp; save(true); }
    return { n, k, rate: k / n, chance: c.chance };
  },
  realm() { return { S: JSON.parse(JSON.stringify(S)), P: +CACHE.p.toFixed(4), Pm: +CACHE.pm.toFixed(4), Pi: +CACHE.pi.toFixed(4), lv: PL.lv, m: trackInfo('m'), i: trackInfo('i'), totals: totals(), base: baseStat(), loadKind: R.loadKind }; }
});

load();
// a second pass once the world exists (RC-12): other modules may have rewritten saves at their load
XX.onReady(() => { try { if (!R.ready) load(); else { sync(); try { C.recalc(); } catch (e) { /* combat */ } } refreshYi(true); siteInit(); step5Init(); } catch (e) { XX.logErr('realm.ready', e); } }, 'realmReady');
