// 96-social-mmo.js — 社交系統（道友、多頻聊天、組隊修為加成、附近道友檢視／贈禮／切磋、信箱）
//   支援官方 MMOG（Cloudflare Worker /api/social/* 與 WebSocket）及單機／離線模式（雲夢同門伴修）
const XX = window.XX; if (!XX) return;
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

if (Array.isArray(XX.EVENTS)) {
  for (const ev of ['socialFriend', 'socialChat', 'socialParty', 'socialDuel', 'socialMail']) {
    if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);
  }
}

const SAVE_KEY = 'social';
const TL = () => XX.townLife || null;
const MP = () => XX.mp || null;
const WX = () => XX.wuxing || null;
const isOnline = () => { try { return !!(MP() && MP().state && MP().state().status === 'online'); } catch (e) { return false; } };
const selfId = () => { try { return (isOnline() && MP().state().id) || (XX.player && XX.player.id) || 'self'; } catch (e) { return 'self'; } };
const selfName = () => { try { return (isOnline() && MP().state().name) || (XX.player && XX.player.name) || '無名散修'; } catch (e) { return '無名散修'; } };
const normId = raw => {
  try { if (MP() && MP().normName) return MP().normName(raw); } catch (e) { /* */ }
  const s = String(raw || '').trim().toLowerCase();
  return (s.length >= 2 && s.length <= 24) ? s : '';
};

const COMPANIONS = [
  { id: 'npc_yunshang', name: '雲裳師姐', realm: '煉氣期', lv: 6, sect: '雲夢宗', el: 'wood',  weapon: '青竹蜂雲靈劍', robe: '青雲素白鶴氅法衣', npc: true },
  { id: 'npc_linqinghe', name: '林清河',  realm: '後天境', lv: 8, sect: '雲夢宗', el: 'water', weapon: '玄鐵長劍',     robe: '粗布俠客練功勁裝', npc: true },
  { id: 'npc_suwanqing', name: '蘇晚晴',  realm: '煉氣期', lv: 4, sect: '翠微門', el: 'fire',  weapon: '赤銅炎晶短刃', robe: '青竹靈袍',         npc: true }
];

const CH_LABEL = { world: '世界', nearby: '附近', party: '隊伍', sect: '宗門', whisper: '密語', sys: '系統' };
const CH_COL = { world: '#ffd86b', nearby: '#9ef0a8', party: '#7ec8ff', sect: '#c9a6ff', whisper: '#ff9ec8', sys: '#e0c080' };

const DEF_STATE = () => ({ friends: [], friendReqs: [], inbox: [] });
let SS = DEF_STATE();
let CHAT = [];
let PARTY = { id: '', leader: '', members: [] };
let DUEL = { active: false, peerId: '', peerName: '', endAt: 0, hpSnap: 0 };
let activeTab = 'friends';
let chatCh = 'world';
let whisperTo = '';
let inspectId = '';
let panelOpen = false;
let btnEl = null, panelEl = null, partyHudEl = null, duelTimer = null;

function loadState() {
  try {
    const raw = XX.save && XX.save.get ? XX.save.get(SAVE_KEY, null) : null;
    if (raw && typeof raw === 'object') {
      SS = {
        friends: Array.isArray(raw.friends) ? raw.friends.slice(0, 100) : [],
        friendReqs: Array.isArray(raw.friendReqs) ? raw.friendReqs.slice(0, 50) : [],
        inbox: Array.isArray(raw.inbox) ? raw.inbox.slice(0, 50) : []
      };
    } else SS = DEF_STATE();
  } catch (e) { SS = DEF_STATE(); }
}
function saveState() {
  try { if (XX.save && XX.save.set) XX.save.set(SAVE_KEY, SS); } catch (e) { /* save */ }
}
loadState();

function pushChat(entry) {
  CHAT.push(Object.assign({ ts: Date.now(), ch: 'world' }, entry));
  if (CHAT.length > 80) CHAT.shift();
  if (panelOpen && activeTab === 'chat') render();
  XX.emit('socialChat', entry);
}

function partyExpMult() {
  const n = PARTY.members.length;
  return n >= 2 ? +(1 + 0.10 + 0.05 * n).toFixed(2) : 1.0;
}

function allNearby() {
  const out = [];
  try {
    if (MP() && MP().peers) {
      for (const p of MP().peers()) out.push(Object.assign({ npc: false, online: true }, p));
    }
  } catch (e) { /* mp */ }
  if (!isOnline()) {
    for (const c of COMPANIONS) out.push(Object.assign({ online: true }, c));
  }
  return out;
}

function findPeer(id) {
  const nid = String(id || '').toLowerCase();
  return allNearby().find(p => p.id.toLowerCase() === nid) ||
    COMPANIONS.find(c => c.id.toLowerCase() === nid) ||
    SS.friends.find(f => f.id.toLowerCase() === nid) || null;
}

// =====================================================================================================
// 1. 伺服器同步（官方 MMOG）與道友管理
// =====================================================================================================
async function syncFromServer() {
  if (!isOnline() || !MP().apiFetch) return false;
  try {
    const s = MP().state();
    const res = await MP().apiFetch('/api/social/state?name=' + encodeURIComponent(s.id) + '&token=' + encodeURIComponent(MP().token ? MP().token() : ''));
    const d = await res.json();
    if (d && d.ok) {
      SS.friends = Array.isArray(d.friends) ? d.friends : [];
      SS.friendReqs = Array.isArray(d.friendReqs) ? d.friendReqs : [];
      SS.inbox = Array.isArray(d.inbox) ? d.inbox : [];
      saveState();
      render();
      return true;
    }
  } catch (e) { /* net */ }
  return false;
}

async function addFriend(targetRaw) {
  const tid = normId(targetRaw);
  const disp = String(targetRaw || '').trim();
  if (!tid && !disp) { toast('請輸入道號 ID'); return { ok: false, reason: 'invalid' }; }
  const id = tid || disp.toLowerCase();
  if (id === selfId()) { toast('不能加自己為道友'); return { ok: false, reason: 'self' }; }
  if (SS.friends.some(f => f.id === id)) { toast('已在道友名單中'); return { ok: true, already: true }; }

  if (isOnline() && MP().apiFetch && !id.startsWith('npc_')) {
    try {
      const s = MP().state();
      const res = await MP().apiFetch('/api/social/friend', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: s.id, token: MP().token(), target: id, action: 'request' })
      });
      const d = await res.json();
      if (!d.ok) { toast('道友申請失敗：' + (d.error || res.status)); return d; }
      toast('已向「' + disp + '」發出結交申請！');
      XX.emit('socialFriend', { op: 'request', target: id });
      return { ok: true, remote: true };
    } catch (e) {
      toast('連線異常，無法送出申請');
      return { ok: false, reason: 'network' };
    }
  }
  // 單機／離線模式（直接加入本地道友名錄）
  const p = findPeer(id);
  SS.friends.unshift({ id, name: (p && p.name) || disp || id, since: Date.now(), npc: !!(p && p.npc) });
  if (SS.friends.length > 100) SS.friends.length = 100;
  saveState();
  render();
  toast('已結交道友「' + ((p && p.name) || disp || id) + '」');
  XX.emit('socialFriend', { op: 'add', target: id });
  return { ok: true, local: true };
}

async function acceptFriend(targetId) {
  const id = String(targetId || '').toLowerCase();
  if (isOnline() && MP().apiFetch && !id.startsWith('npc_')) {
    try {
      const s = MP().state();
      const res = await MP().apiFetch('/api/social/friend', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: s.id, token: MP().token(), target: id, action: 'accept' })
      });
      const d = await res.json();
      if (d.ok) {
        SS.friends = d.friends || SS.friends;
        SS.friendReqs = d.friendReqs || SS.friendReqs;
        saveState(); render(); toast('已接受道友申請！');
        XX.emit('socialFriend', { op: 'accept', target: id });
      }
      return d;
    } catch (e) { return { ok: false, reason: 'network' }; }
  }
  const req = SS.friendReqs.find(r => r.id === id);
  SS.friendReqs = SS.friendReqs.filter(r => r.id !== id);
  if (!SS.friends.some(f => f.id === id)) SS.friends.unshift({ id, name: (req && req.name) || id, since: Date.now() });
  saveState(); render();
  XX.emit('socialFriend', { op: 'accept', target: id });
  return { ok: true };
}

async function rejectFriend(targetId) {
  const id = String(targetId || '').toLowerCase();
  if (isOnline() && MP().apiFetch && !id.startsWith('npc_')) {
    try {
      const s = MP().state();
      const res = await MP().apiFetch('/api/social/friend', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: s.id, token: MP().token(), target: id, action: 'reject' })
      });
      const d = await res.json();
      if (d.ok) { SS.friendReqs = d.friendReqs || SS.friendReqs; saveState(); render(); }
      return d;
    } catch (e) { return { ok: false, reason: 'network' }; }
  }
  SS.friendReqs = SS.friendReqs.filter(r => r.id !== id);
  saveState(); render();
  return { ok: true };
}

async function removeFriend(targetId) {
  const id = String(targetId || '').toLowerCase();
  if (isOnline() && MP().apiFetch && !id.startsWith('npc_')) {
    try {
      const s = MP().state();
      const res = await MP().apiFetch('/api/social/friend', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: s.id, token: MP().token(), target: id, action: 'remove' })
      });
      const d = await res.json();
      if (d.ok) { SS.friends = d.friends || SS.friends; saveState(); render(); }
      return d;
    } catch (e) { return { ok: false, reason: 'network' }; }
  }
  SS.friends = SS.friends.filter(f => f.id !== id);
  saveState(); render();
  toast('已解除道友關係');
  XX.emit('socialFriend', { op: 'remove', target: id });
  return { ok: true };
}

// =====================================================================================================
// 2. 多頻聊天（世界／附近／隊伍／宗門／密語）
// =====================================================================================================
function sendChat(ch, text, targetId) {
  ch = ch || chatCh || 'world';
  const msg = String(text || '').trim().slice(0, 120);
  if (!msg) return false;
  const to = String(targetId || whisperTo || '').trim();
  const me = selfName();

  if (ch === 'whisper') {
    if (!to) { toast('請先填入密語對象道號 ID'); return false; }
    if (isOnline() && MP().sendRaw && !to.startsWith('npc_')) {
      MP().sendRaw({ t: 'whisper', to, text: msg });
    }
    pushChat({ ch: 'whisper', name: '你 → ' + to, text: msg, self: true, to });
    return true;
  }
  if (ch === 'party') {
    if (PARTY.members.length < 2) { toast('目前尚未組成隊伍'); return false; }
    if (isOnline() && MP().sendRaw) {
      MP().sendRaw({ t: 'party', op: 'chat', partyId: PARTY.id, members: PARTY.members.map(m => m.id), text: msg });
    }
    pushChat({ ch: 'party', name: me, text: msg, self: true });
    return true;
  }
  if (ch === 'sect') {
    let sect = '雲夢宗';
    try {
      const s2 = XX.ch2World && XX.ch2World.state;
      if (s2 && s2.sectId && XX.ch2World.SECTS && XX.ch2World.SECTS[s2.sectId]) sect = XX.ch2World.SECTS[s2.sectId].name;
    } catch (e) { /* ch2 */ }
    if (isOnline() && MP().sendRaw) MP().sendRaw({ t: 'sectChat', sect, text: msg });
    pushChat({ ch: 'sect', name: me, sect, text: msg, self: true });
    return true;
  }
  // world / nearby
  if (isOnline() && MP().sendRaw) {
    MP().sendRaw({ t: 'chat', ch: ch === 'nearby' ? 'nearby' : 'world', text: msg });
  } else {
    pushChat({ ch: ch === 'nearby' ? 'nearby' : 'world', name: me, text: msg, self: true });
  }
  return true;
}

// =====================================================================================================
// 3. 組隊系統（最多 4 人，EXP 加成 = 1 + 0.10 + 0.05 × N）
// =====================================================================================================
function createParty() {
  if (!PARTY.id) PARTY.id = 'pt_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  const sid = selfId();
  PARTY.leader = sid;
  if (!PARTY.members.some(m => m.id === sid)) {
    PARTY.members = [{ id: sid, name: selfName(), self: true }];
  }
  renderPartyHud(); render();
  XX.emit('socialParty', { op: 'create', party: PARTY, mult: partyExpMult() });
  return PARTY;
}

function inviteParty(targetId) {
  const p = findPeer(targetId);
  const id = (p && p.id) || String(targetId || '').toLowerCase();
  const name = (p && p.name) || targetId || id;
  if (!id || id === selfId()) return { ok: false, reason: 'invalid' };
  if (!PARTY.id) createParty();
  if (PARTY.members.length >= 4) { toast('隊伍已滿（上限 4 人）'); return { ok: false, reason: 'full' }; }
  if (PARTY.members.some(m => m.id === id)) { toast(name + ' 已在隊伍中'); return { ok: true, already: true }; }

  if (isOnline() && MP().sendRaw && !(p && p.npc)) {
    MP().sendRaw({ t: 'party', op: 'invite', to: id, partyId: PARTY.id, members: PARTY.members.map(m => m.id) });
    toast('已向「' + name + '」發出組隊邀請');
    return { ok: true, sent: true };
  }
  // 單機／同門伴修直接入隊
  PARTY.members.push({ id, name, npc: !!(p && p.npc) });
  renderPartyHud(); render();
  toast('「' + name + '」已加入隊伍！當前組隊修為 ×' + partyExpMult().toFixed(2));
  XX.emit('socialParty', { op: 'join', member: { id, name }, mult: partyExpMult() });
  return { ok: true, members: PARTY.members.length, mult: partyExpMult() };
}

function leaveParty() {
  if (isOnline() && MP().sendRaw && PARTY.id) {
    MP().sendRaw({ t: 'party', op: 'leave', partyId: PARTY.id, members: PARTY.members.map(m => m.id) });
  }
  PARTY = { id: '', leader: '', members: [] };
  renderPartyHud(); render();
  toast('已離開隊伍');
  XX.emit('socialParty', { op: 'leave', mult: 1.0 });
  return true;
}

// =====================================================================================================
// 4. 贈禮與信箱（單機伴修回禮，連線透過 Durable Object 收件匣）
// =====================================================================================================
async function sendGift(targetId, itemId, qty, note) {
  const tl = TL();
  const q = Math.max(1, Math.min(99, qty | 0 || 1));
  if (!tl || !itemId || tl.has(itemId) < q) {
    toast('行囊中物品數量不足');
    return { ok: false, reason: 'insufficient' };
  }
  const id = String(targetId || '').toLowerCase();
  if (!id || id === selfId()) return { ok: false, reason: 'invalid' };
  const p = findPeer(id);
  const targetName = (p && p.name) || targetId;
  const itemName = tl.iname ? tl.iname(itemId) : itemId;

  if (isOnline() && MP().apiFetch && !id.startsWith('npc_')) {
    try {
      const s = MP().state();
      const res = await MP().apiFetch('/api/social/gift', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: s.id, token: MP().token(), target: id, itemId, itemName, qty: q, note: note || '' })
      });
      const d = await res.json();
      if (!d.ok) { toast('贈禮失敗：' + (d.error || res.status)); return d; }
      tl.take(itemId, q);
      toast('已寄送 ' + itemName + ' ×' + q + ' 給「' + targetName + '」！');
      render();
      XX.emit('socialMail', { op: 'giftSent', target: id, itemId, qty: q });
      return { ok: true, remote: true };
    } catch (e) {
      toast('網路異常，未能送出');
      return { ok: false, reason: 'network' };
    }
  }
  // 單機模式：贈予後收到同門回信／謝禮
  tl.take(itemId, q);
  const giftBack = {
    id: 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    type: 'gift', from: id, fromName: targetName,
    itemId: 'qingcha', itemName: tl.iname ? tl.iname('qingcha') : '清茶', qty: 1,
    note: '謝過贈禮「' + itemName + ' ×' + q + '」，奉上新茶一壺。',
    ts: Date.now()
  };
  SS.inbox.unshift(giftBack);
  if (SS.inbox.length > 50) SS.inbox.length = 50;
  saveState(); render();
  toast('已贈送 ' + itemName + ' ×' + q + ' 給「' + targetName + '」，對方已回信！');
  XX.emit('socialMail', { op: 'giftLocal', mail: giftBack });
  return { ok: true, local: true, mail: giftBack };
}

async function claimMail(mailId) {
  const tl = TL();
  if (isOnline() && MP().apiFetch) {
    try {
      const s = MP().state();
      const res = await MP().apiFetch('/api/social/claim', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: s.id, token: MP().token(), mailId })
      });
      const d = await res.json();
      if (!d.ok) return d;
      for (const m of (d.claimed || [])) {
        if (m.type === 'gift' && m.itemId && m.qty > 0 && tl && tl.give) tl.give(m.itemId, m.qty);
      }
      SS.inbox = d.inbox || [];
      saveState(); render();
      toast('已領取 ' + (d.claimed ? d.claimed.length : 0) + ' 封信件！');
      return { ok: true, claimed: d.claimed || [] };
    } catch (e) { return { ok: false, reason: 'network' }; }
  }
  let claimed = [];
  if (mailId === '*') {
    claimed = SS.inbox.slice();
    SS.inbox = [];
  } else {
    const idx = SS.inbox.findIndex(m => m.id === mailId);
    if (idx >= 0) claimed = SS.inbox.splice(idx, 1);
  }
  for (const m of claimed) {
    if (m.type === 'gift' && m.itemId && m.qty > 0 && tl && tl.give) tl.give(m.itemId, m.qty);
  }
  saveState(); render();
  if (claimed.length) toast('已領取 ' + claimed.length + ' 封信件！');
  XX.emit('socialMail', { op: 'claim', claimed });
  return { ok: true, claimed };
}

// =====================================================================================================
// 5. 友好切磋（非致死 30 秒，結束後回復氣血）
// =====================================================================================================
function challengeDuel(targetId) {
  const p = findPeer(targetId);
  const id = (p && p.id) || String(targetId || '').toLowerCase();
  const name = (p && p.name) || targetId;
  if (!id || id === selfId()) return { ok: false, reason: 'invalid' };
  const PL = XX.player || {};
  DUEL = { active: true, peerId: id, peerName: name, endAt: Date.now() + 30000, hpSnap: Math.max(1, PL.hp || PL.hpMax || 100) };
  if (isOnline() && MP().sendRaw && !(p && p.npc)) {
    MP().sendRaw({ t: 'duel', op: 'challenge', to: id });
  }
  if (duelTimer) clearTimeout(duelTimer);
  duelTimer = setTimeout(() => { if (DUEL.active) endDuel('平手'); }, 30000);
  toast('【切磋開始】與「' + name + '」點到為止（30 秒，不致死且結束回復氣血）！');
  pushChat({ ch: 'sys', name: '切磋', text: '你與「' + name + '」展開了友好切磋。' });
  XX.emit('socialDuel', { op: 'start', peerId: id, peerName: name });
  render();
  return { ok: true, duel: Object.assign({}, DUEL) };
}

function endDuel(result) {
  if (!DUEL.active) return false;
  const info = Object.assign({}, DUEL);
  DUEL = { active: false, peerId: '', peerName: '', endAt: 0, hpSnap: 0 };
  if (duelTimer) { clearTimeout(duelTimer); duelTimer = null; }
  const PL = XX.player;
  if (PL) PL.hp = Math.max(PL.hp || 0, info.hpSnap || PL.hpMax || 100);
  if (isOnline() && MP().sendRaw && info.peerId && !info.peerId.startsWith('npc_')) {
    MP().sendRaw({ t: 'duel', op: 'end', to: info.peerId, winner: String(result || '平手') });
  }
  toast('【切磋結束】與「' + info.peerName + '」：' + (result || '點到為止') + '，氣血已復原。');
  XX.emit('socialDuel', { op: 'end', peerId: info.peerId, result: result || '平手' });
  render();
  return true;
}

// =====================================================================================================
// 6. WebSocket 訊息接收（來自 93-multiplayer.js emit 'mpMessage'）
// =====================================================================================================
if (typeof XX.on === 'function') {
  XX.on('mpMessage', msg => {
    if (!msg || !msg.t) return;
    if (msg.t === 'chat') {
      pushChat({ ch: msg.ch === 'nearby' ? 'nearby' : 'world', name: msg.name || msg.id, id: msg.id, text: msg.text });
    } else if (msg.t === 'sectChat') {
      pushChat({ ch: 'sect', name: msg.name || msg.id, sect: msg.sect, text: msg.text });
    } else if (msg.t === 'whisper') {
      pushChat({ ch: 'whisper', name: (msg.fromName || msg.from) + ' → 你', text: msg.text });
      toast('[密語 ' + (msg.fromName || msg.from) + '] ' + msg.text);
    } else if (msg.t === 'whisperOffline') {
      toast(msg.saved ? '對方離線，密語已存入對方信箱。' : '對方離線且無此道號記錄。');
    } else if (msg.t === 'party') {
      if (msg.op === 'invite' && msg.from) {
        if (!PARTY.id || PARTY.members.length < 2) {
          PARTY = { id: msg.partyId || ('pt_' + msg.from), leader: msg.from, members: [{ id: msg.from, name: msg.fromName || msg.from }, { id: selfId(), name: selfName(), self: true }] };
          if (MP().sendRaw) MP().sendRaw({ t: 'party', op: 'accept', to: msg.from, partyId: PARTY.id, members: PARTY.members.map(m => m.id) });
          toast('已加入「' + (msg.fromName || msg.from) + '」的隊伍（修為 ×' + partyExpMult().toFixed(2) + '）');
          renderPartyHud(); render();
        }
      } else if (msg.op === 'accept' && msg.from) {
        if (!PARTY.members.some(m => m.id === msg.from) && PARTY.members.length < 4) {
          PARTY.members.push({ id: msg.from, name: msg.fromName || msg.from });
          renderPartyHud(); render();
          toast('「' + (msg.fromName || msg.from) + '」加入了隊伍！');
        }
      } else if (msg.op === 'chat' && msg.from !== selfId()) {
        pushChat({ ch: 'party', name: msg.fromName || msg.from, text: msg.text });
      } else if (msg.op === 'leave' && msg.from) {
        PARTY.members = PARTY.members.filter(m => m.id !== msg.from);
        renderPartyHud(); render();
      }
    } else if (msg.t === 'duel') {
      if (msg.op === 'challenge') toast('「' + (msg.fromName || msg.from) + '」向你發起友好切磋！');
      else if (msg.op === 'end') endDuel(msg.winner || '點到為止');
    }
  });
  XX.on('mpState', st => {
    if (st && st.status === 'online') syncFromServer();
    if (panelOpen) render();
  });
  XX.on('saveModeChanged', () => {
    loadState();
    PARTY = { id: '', leader: '', members: [] };
    if (DUEL.active) endDuel('切換存檔');
    renderPartyHud();
    render();
  });
}

// =====================================================================================================
// 7. UI：#xxSocialBtn (社交 O)、#xxPartyHud、5 分頁 #xxSocialPanel
// =====================================================================================================
function ensureUI() {
  if (panelEl || typeof document === 'undefined' || !document.body) return;
  const st = document.createElement('style');
  st.textContent =
    '#xxSocialBtn{position:fixed;right:332px;bottom:24px;z-index:44;padding:6px 11px;border-radius:9px;' +
    'background:rgba(20,24,30,.88);border:1px solid rgba(154,196,240,.52);color:#e8f2fc;' +
    'font-family:"Noto Serif TC","Songti TC",sans-serif;font-size:12.5px;display:none;align-items:center;gap:5px;' +
    'cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.35);user-select:none}' +
    '#xxSocialBtn.on{display:inline-flex}' +
    '#xxSocialBtn:hover{background:rgba(120,175,235,.25);border-color:#98ceff}' +
    '#xxSocialBtn .sc-k{font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(255,255,255,.1);color:#d8e2ee}' +
    '#xxPartyHud{position:fixed;left:16px;top:210px;z-index:42;min-width:152px;padding:7px 10px;border-radius:9px;' +
    'background:rgba(14,20,26,.82);border:1px solid rgba(126,200,255,.42);color:#e4f2ff;' +
    'font-family:"Noto Serif TC","Songti TC",sans-serif;font-size:11.5px;display:none;line-height:1.5}' +
    '#xxPartyHud.on{display:block}' +
    '#xxSocialPanel{position:fixed;inset:50% auto auto 50%;transform:translate(-50%,-50%);z-index:91;' +
    'width:min(700px,95vw);max-height:84vh;display:none;flex-direction:column;border-radius:14px;' +
    'background:rgba(13,18,24,.96);border:1px solid rgba(140,190,235,.46);color:#eaf2f8;' +
    'font-family:"Noto Serif TC","Songti TC",sans-serif;box-shadow:0 20px 54px rgba(0,0,0,.64);overflow:hidden}' +
    '#xxSocialPanel.on{display:flex}' +
    '#xxSocialPanel .sc-hdr{padding:10px 15px;background:rgba(126,184,235,.12);border-bottom:1px solid rgba(140,190,235,.26);display:flex;justify-content:space-between;align-items:center}' +
    '#xxSocialPanel .sc-tabs{display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px;background:rgba(0,0,0,.24);border-bottom:1px solid rgba(255,255,255,.08)}' +
    '#xxSocialPanel .sc-tab{padding:4px 11px;border-radius:6px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#c8dae8;cursor:pointer;font-size:12px}' +
    '#xxSocialPanel .sc-tab.act{background:rgba(126,190,245,.26);border-color:#7ec8ff;color:#fff}' +
    '#xxSocialPanel .sc-body{padding:12px 14px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;font-size:12px}' +
    '#xxSocialPanel .sc-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border-radius:7px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)}' +
    '#xxSocialPanel .sc-btn{padding:4px 9px;border-radius:6px;border:1px solid rgba(140,196,245,.45);background:rgba(110,175,235,.18);color:#edf6ff;cursor:pointer;font-size:11.5px;white-space:nowrap}' +
    '#xxSocialPanel .sc-btn:hover{background:rgba(110,175,235,.32)}' +
    '#xxSocialPanel .sc-btn.gold{border-color:rgba(255,216,107,.55);background:rgba(255,216,107,.18);color:#fff2c2}' +
    '#xxSocialPanel .sc-btn.red{border-color:rgba(240,120,120,.55);background:rgba(240,120,120,.16);color:#ffd2d2}' +
    '#xxSocialPanel input,#xxSocialPanel select{padding:5px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.18);background:rgba(0,0,0,.32);color:#f0f6fc;font-family:inherit;font-size:12px}' +
    '#xxSocialPanel .sc-log{height:210px;overflow-y:auto;padding:8px;border-radius:7px;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.1);line-height:1.6}';
  document.head.appendChild(st);

  btnEl = document.createElement('button');
  btnEl.id = 'xxSocialBtn';
  btnEl.type = 'button';
  btnEl.innerHTML = '<span>社交</span><span class="sc-k">O</span>';
  btnEl.addEventListener('click', toggle);
  document.body.appendChild(btnEl);

  partyHudEl = document.createElement('div');
  partyHudEl.id = 'xxPartyHud';
  document.body.appendChild(partyHudEl);

  panelEl = document.createElement('div');
  panelEl.id = 'xxSocialPanel';
  document.body.appendChild(panelEl);
  syncBtnVis();
}

function syncBtnVis() {
  if (!btnEl) return;
  btnEl.classList.toggle('on', XX.state === 'play' || XX.state === 'paused');
}

function renderPartyHud() {
  ensureUI();
  if (!partyHudEl) return;
  const on = XX.state === 'play' && PARTY.members.length >= 2;
  partyHudEl.classList.toggle('on', on);
  if (!on) return;
  partyHudEl.innerHTML =
    '<div style="color:#7ec8ff;font-weight:700;margin-bottom:2px">隊伍 (' + PARTY.members.length + '/4)・修為 ×' + partyExpMult().toFixed(2) + '</div>' +
    PARTY.members.map(m => '<div>• ' + esc(m.name) + (m.id === PARTY.leader ? ' <span style="color:#ffd86b">[隊]</span>' : '') + '</div>').join('');
}

function render() {
  ensureUI();
  syncBtnVis();
  renderPartyHud();
  if (!panelEl || !panelOpen) return;

  const modeTxt = (XX.save && XX.save.mode === 'mmog') ? '官方 MMOG' : '單機修行';
  const netTxt = isOnline() ? '在線' : '離線／伴修';
  const tabs = [
    ['friends', '道友 (' + SS.friends.length + ')'],
    ['chat', '聊天'],
    ['party', '組隊 (' + PARTY.members.length + '/4)'],
    ['nearby', '附近道友 (' + allNearby().length + ')'],
    ['inbox', '信箱 (' + SS.inbox.length + ')']
  ];

  let bodyHtml = '';
  if (activeTab === 'friends') {
    bodyHtml =
      '<div style="display:flex;gap:6px"><input id="scAddInp" style="flex:1" placeholder="輸入唯一道號 ID 新增道友"><button class="sc-btn gold" id="scAddBtn">結交</button></div>' +
      (SS.friendReqs.length ? '<div style="color:#ffd86b;margin-top:4px">待處理申請</div>' + SS.friendReqs.map(r =>
        '<div class="sc-row"><span><b>' + esc(r.name) + '</b> <span style="opacity:.7">(' + esc(r.id) + ')</span></span>' +
        '<div style="display:flex;gap:5px"><button class="sc-btn gold" data-acc="' + esc(r.id) + '">接受</button><button class="sc-btn red" data-rej="' + esc(r.id) + '">拒絕</button></div></div>'
      ).join('') : '') +
      '<div style="color:#a8c2d8;margin-top:4px">道友名單</div>' +
      (SS.friends.length ? SS.friends.map(f =>
        '<div class="sc-row"><span><b>' + esc(f.name) + '</b> <span style="opacity:.65">(' + esc(f.id) + ')</span></span>' +
        '<div style="display:flex;gap:4px">' +
          '<button class="sc-btn" data-wh="' + esc(f.id) + '">私訊</button>' +
          '<button class="sc-btn" data-inv="' + esc(f.id) + '">組隊</button>' +
          '<button class="sc-btn" data-ins="' + esc(f.id) + '">檢視/贈禮</button>' +
          '<button class="sc-btn red" data-rem="' + esc(f.id) + '">移除</button>' +
        '</div></div>'
      ).join('') : '<div style="opacity:.7;padding:8px">尚無道友，可至「附近道友」結交同門或輸入唯一道號。</div>');
  } else if (activeTab === 'chat') {
    bodyHtml =
      '<div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center">' +
        ['world', 'nearby', 'party', 'sect', 'whisper'].map(c =>
          '<button class="sc-tab' + (chatCh === c ? ' act' : '') + '" data-ch="' + c + '">' + CH_LABEL[c] + '</button>'
        ).join('') +
        (chatCh === 'whisper' ? '<input id="scWhTo" placeholder="對象 ID" value="' + esc(whisperTo) + '" style="width:120px">' : '') +
      '</div>' +
      '<div class="sc-log" id="scLog">' +
        (CHAT.length ? CHAT.map(m =>
          '<div><span style="color:' + (CH_COL[m.ch] || '#ccc') + '">[' + (CH_LABEL[m.ch] || '頻') + ']</span> ' +
          '<b>' + esc(m.name) + '</b>：' + esc(m.text) + '</div>'
        ).join('') : '<div style="opacity:.65">尚無對話紀錄。</div>') +
      '</div>' +
      '<div style="display:flex;gap:6px"><input id="scChatInp" style="flex:1" placeholder="輸入訊息，按 Enter 發送"><button class="sc-btn gold" id="scChatSend">發送</button></div>';
  } else if (activeTab === 'party') {
    bodyHtml =
      '<div class="sc-row"><div><b>組隊修為加成：×' + partyExpMult().toFixed(2) + '</b><div style="font-size:11px;opacity:.75">2人 ×1.20・3人 ×1.25・4人 ×1.30（擊妖經驗共享加成）</div></div>' +
      '<div style="display:flex;gap:5px">' +
        (!PARTY.id ? '<button class="sc-btn gold" id="scPtNew">建立隊伍</button>' : '<button class="sc-btn red" id="scPtLeave">離開隊伍</button>') +
      '</div></div>' +
      (PARTY.members.length ? PARTY.members.map(m =>
        '<div class="sc-row"><span><b>' + esc(m.name) + '</b>' + (m.id === PARTY.leader ? ' <span style="color:#ffd86b">[隊長]</span>' : '') + (m.npc ? ' <span style="opacity:.7">(同門伴修)</span>' : '') + '</span></div>'
      ).join('') : '<div style="opacity:.7;padding:6px">尚未組隊，可邀請附近道友或雲夢同門同行！</div>') +
      '<div style="color:#a8c2d8">快速邀請</div>' +
      allNearby().filter(p => !PARTY.members.some(m => m.id === p.id)).map(p =>
        '<div class="sc-row"><span><b>' + esc(p.name) + '</b>（' + esc(p.realm || '凡人境') + ' Lv.' + (p.lv || 1) + '）</span>' +
        '<button class="sc-btn" data-inv="' + esc(p.id) + '">邀請入隊</button></div>'
      ).join('');
  } else if (activeTab === 'nearby') {
    const list = allNearby();
    const sel = inspectId ? findPeer(inspectId) : null;
    const bagItems = (() => {
      const tl = TL(); if (!tl || !tl.state || !tl.state.bag) return [];
      return Object.keys(tl.state.bag).filter(k => tl.state.bag[k] > 0 && tl.items[k] && tl.items[k].kind !== 'quest').slice(0, 20);
    })();
    bodyHtml =
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div style="display:flex;flex-direction:column;gap:6px">' +
          list.map(p =>
            '<div class="sc-row" style="cursor:pointer" data-ins="' + esc(p.id) + '"><div><b>' + esc(p.name) + '</b>' +
            '<div style="font-size:10.5px;opacity:.75">' + esc(p.sect || '散修') + '・' + esc(p.realm || '凡人境') + ' Lv.' + (p.lv || 1) + '</div></div>' +
            '<span class="sc-btn">檢視</span></div>'
          ).join('') +
        '</div>' +
        '<div style="padding:10px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)">' +
          (sel ? (
            '<div style="font-size:14px;font-weight:700;color:#ffd86b">' + esc(sel.name) + '</div>' +
            '<div style="margin:4px 0;opacity:.85">宗門：' + esc(sel.sect || '雲夢宗') + '・' + esc(sel.realm || '凡人境') + ' Lv.' + (sel.lv || 1) + '</div>' +
            '<div style="margin:4px 0">五行：<span style="color:' + (WX() ? WX().color(sel.el) : '#eee') + '">' + (WX() ? WX().label(sel.el) : (sel.el || '—')) + '</span></div>' +
            '<div style="font-size:11px;opacity:.85">兵器：' + esc(sel.weapon || '木劍') + '<br>法袍：' + esc(sel.robe || '粗布勁裝') + '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:9px">' +
              '<button class="sc-btn gold" data-add="' + esc(sel.id) + '">加為道友</button>' +
              '<button class="sc-btn" data-inv="' + esc(sel.id) + '">組隊邀請</button>' +
              '<button class="sc-btn red" data-duel="' + esc(sel.id) + '">' + (DUEL.active && DUEL.peerId === sel.id ? '結束切磋' : '友好切磋') + '</button>' +
            '</div>' +
            '<div style="margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,.1)">' +
              '<div style="font-size:11px;margin-bottom:4px">贈送物品</div>' +
              (bagItems.length ? '<div style="display:flex;gap:5px"><select id="scGiftItem" style="flex:1">' + bagItems.map(k => '<option value="' + esc(k) + '">' + esc(TL().iname(k)) + ' (x' + TL().has(k) + ')</option>').join('') + '</select><button class="sc-btn gold" id="scGiftBtn">贈送×1</button></div>'
                : '<div style="font-size:11px;opacity:.65">行囊暫無可贈送物品。</div>') +
            '</div>'
          ) : '<div style="opacity:.7">點擊左側道友檢視修為、五行與裝備，或直接加為道友、組隊、贈禮與友好切磋。</div>') +
        '</div>' +
      '</div>';
  } else if (activeTab === 'inbox') {
    bodyHtml =
      '<div style="display:flex;justify-content:space-between;align-items:center"><span>未讀信件／贈禮：<b>' + SS.inbox.length + '</b></span>' +
      (SS.inbox.length ? '<button class="sc-btn gold" id="scClaimAll">全部領取</button>' : '') + '</div>' +
      (SS.inbox.length ? SS.inbox.map(m =>
        '<div class="sc-row"><div><b>' + esc(m.fromName || m.from) + '</b> ' +
        (m.type === 'gift' ? '<span style="color:#ffd86b">[贈禮] ' + esc(m.itemName || m.itemId) + ' ×' + m.qty + '</span>' : '<span style="color:#ff9ec8">[密語]</span>') +
        '<div style="font-size:11px;opacity:.82">' + esc(m.note || m.text || '') + '</div></div>' +
        '<button class="sc-btn gold" data-clm="' + esc(m.id) + '">' + (m.type === 'gift' ? '領取' : '已讀') + '</button></div>'
      ).join('') : '<div style="opacity:.7;padding:8px">信箱目前空空如也。</div>');
  }

  panelEl.innerHTML =
    '<div class="sc-hdr"><b>社交與道友系統（' + modeTxt + '・' + netTxt + '）</b><button class="sc-btn" id="scClose">關閉</button></div>' +
    '<div class="sc-tabs">' + tabs.map(([k, lb]) => '<button class="sc-tab' + (activeTab === k ? ' act' : '') + '" data-tab="' + k + '">' + lb + '</button>').join('') + '</div>' +
    '<div class="sc-body">' + bodyHtml + '</div>';

  panelEl.querySelector('#scClose').addEventListener('click', close);
  panelEl.querySelectorAll('[data-tab]').forEach(el => el.addEventListener('click', () => { activeTab = el.getAttribute('data-tab'); render(); }));
  panelEl.querySelectorAll('[data-ins]').forEach(el => el.addEventListener('click', () => { inspectId = el.getAttribute('data-ins'); activeTab = 'nearby'; render(); }));
  panelEl.querySelectorAll('[data-add]').forEach(el => el.addEventListener('click', () => addFriend(el.getAttribute('data-add'))));
  panelEl.querySelectorAll('[data-acc]').forEach(el => el.addEventListener('click', () => acceptFriend(el.getAttribute('data-acc'))));
  panelEl.querySelectorAll('[data-rej]').forEach(el => el.addEventListener('click', () => rejectFriend(el.getAttribute('data-rej'))));
  panelEl.querySelectorAll('[data-rem]').forEach(el => el.addEventListener('click', () => removeFriend(el.getAttribute('data-rem'))));
  panelEl.querySelectorAll('[data-inv]').forEach(el => el.addEventListener('click', () => inviteParty(el.getAttribute('data-inv'))));
  panelEl.querySelectorAll('[data-clm]').forEach(el => el.addEventListener('click', () => claimMail(el.getAttribute('data-clm'))));
  panelEl.querySelectorAll('[data-wh]').forEach(el => el.addEventListener('click', () => { whisperTo = el.getAttribute('data-wh'); chatCh = 'whisper'; activeTab = 'chat'; render(); }));
  panelEl.querySelectorAll('[data-duel]').forEach(el => el.addEventListener('click', () => {
    const id = el.getAttribute('data-duel');
    if (DUEL.active && DUEL.peerId === id) endDuel('收招');
    else challengeDuel(id);
  }));
  panelEl.querySelectorAll('[data-ch]').forEach(el => el.addEventListener('click', () => { chatCh = el.getAttribute('data-ch'); render(); }));

  const addBtn = panelEl.querySelector('#scAddBtn'), addInp = panelEl.querySelector('#scAddInp');
  if (addBtn && addInp) {
    addBtn.addEventListener('click', () => { addFriend(addInp.value); addInp.value = ''; });
    addInp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { addFriend(addInp.value); addInp.value = ''; } });
  }
  const chatBtn = panelEl.querySelector('#scChatSend'), chatInp = panelEl.querySelector('#scChatInp'), whInp = panelEl.querySelector('#scWhTo');
  if (whInp) whInp.addEventListener('input', () => { whisperTo = whInp.value; });
  if (chatBtn && chatInp) {
    const doSend = () => {
      if (sendChat(chatCh, chatInp.value, whInp ? whInp.value : whisperTo)) chatInp.value = '';
    };
    chatBtn.addEventListener('click', doSend);
    chatInp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); doSend(); } });
  }
  const log = panelEl.querySelector('#scLog'); if (log) log.scrollTop = log.scrollHeight;
  const ptNew = panelEl.querySelector('#scPtNew'); if (ptNew) ptNew.addEventListener('click', createParty);
  const ptLv = panelEl.querySelector('#scPtLeave'); if (ptLv) ptLv.addEventListener('click', leaveParty);
  const gBtn = panelEl.querySelector('#scGiftBtn'), gSel = panelEl.querySelector('#scGiftItem');
  if (gBtn && gSel && inspectId) gBtn.addEventListener('click', () => sendGift(inspectId, gSel.value, 1));
  const cAll = panelEl.querySelector('#scClaimAll'); if (cAll) cAll.addEventListener('click', () => claimMail('*'));
}

function inspectPeer(id) {
  inspectId = String(id || '');
  activeTab = 'nearby';
  open();
  return findPeer(inspectId);
}

function open(tab) {
  ensureUI();
  if (tab) activeTab = tab;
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

if (typeof XX.onReady === 'function') XX.onReady(() => ensureUI(), 'socialInit');
if (typeof XX.on === 'function') XX.on('state', () => { syncBtnVis(); renderPartyHud(); });
if (typeof addEventListener === 'function') {
  addEventListener('keydown', e => {
    if (e.repeat) return;
    if (e.code === 'Escape' && panelOpen) { close(); return; }
    if (e.code !== 'KeyO') return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
    if (XX.state === 'play' || XX.state === 'paused') { e.preventDefault(); toggle(); }
  });
}

XX.social = {
  get state() { return SS; },
  load: loadState,
  open, close, toggle,
  friends: () => SS.friends.slice(),
  addFriend, acceptFriend, rejectFriend, removeFriend,
  sendChat,
  chatLog: () => CHAT.slice(),
  party: () => ({ id: PARTY.id, leader: PARTY.leader, members: PARTY.members.slice() }),
  createParty, inviteParty, leaveParty, partyExpMult,
  nearbyPeers: allNearby,
  inspectPeer,
  sendGift,
  inbox: () => SS.inbox.slice(),
  claimMail,
  claimAll: () => claimMail('*'),
  challengeDuel, endDuel,
  duel: () => Object.assign({}, DUEL),
  resetForTest: () => {
    SS = DEF_STATE(); CHAT = []; PARTY = { id: '', leader: '', members: [] };
    if (DUEL.active) endDuel('重置');
    saveState(); renderPartyHud(); render(); return SS;
  }
};
