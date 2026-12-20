// 93-multiplayer.js — Cloudflare 多人連線客戶端（唯一名字即 ID 記錄 + 雲端存檔 + 即時 3D 同行與聊天）
const XX = window.XX; if (!XX) return;
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud */ } };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

if (Array.isArray(XX.EVENTS)) {
  for (const ev of ['mpState', 'mpChat', 'mpPeerJoin', 'mpPeerLeave', 'mpMessage']) {
    if (XX.EVENTS.indexOf(ev) < 0) XX.EVENTS.push(ev);
  }
}

const LS_CFG = 'yunmeng.mp.cfg.v1';
const LS_TOK = 'yunmeng.mp.tokens.v1';

const MP = {
  url: '',
  name: '',
  id: '',
  room: 'global',
  token: '',
  status: 'offline', // offline | connecting | online | error
  ws: null,
  peers: new Map(),   // id -> { id, name, x, y, z, yaw, tx, ty, tz, tyaw, air, mv, state, realm, lv, hp, hpMax, fig, tag }
  chat: [],
  sendT: 0,
  saveT: 0,
  pingT: 0,
  manualClose: false,
  lastErr: ''
};

function normName(raw) {
  if (typeof raw !== 'string') return '';
  const clean = raw.normalize('NFKC').trim();
  if (clean.length < 2 || clean.length > 16) return '';
  if (/[\s\x00-\x1f\x7f<>'"\\\/]/.test(clean)) return '';
  return clean.toLowerCase();
}

function normBaseUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return 'https://' + s;
}

function loadCfg() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_CFG) || '{}') || {};
    MP.url = normBaseUrl(window.XX_MP_URL || raw.url || 'https://sky.fatfudo.workers.dev');
    MP.name = String(raw.name || (XX.player && XX.player.name) || '').trim();
    MP.room = String(raw.room || 'global').trim() || 'global';
  } catch (e) { /* storage */ }
}

function saveCfg() {
  try {
    localStorage.setItem(LS_CFG, JSON.stringify({ url: MP.url, name: MP.name, room: MP.room }));
  } catch (e) { /* storage */ }
}

function getTokenFor(id) {
  try {
    const map = JSON.parse(localStorage.getItem(LS_TOK) || '{}') || {};
    return typeof map[id] === 'string' ? map[id] : '';
  } catch (e) { return ''; }
}

function setTokenFor(id, tok) {
  try {
    const map = JSON.parse(localStorage.getItem(LS_TOK) || '{}') || {};
    map[id] = tok;
    localStorage.setItem(LS_TOK, JSON.stringify(map));
  } catch (e) { /* storage */ }
}

function localMeta() {
  const P = XX.player || {};
  let realm = P.realm || '凡人境', lv = P.lv | 0 || 1;
  try {
    if (XX.realm && XX.realm.ready && XX.realm.label) {
      const l = XX.realm.label();
      if (l && l.realm) realm = l.realm;
      if (l && l.lv) lv = l.lv;
    }
  } catch (e) { /* realm */ }
  let sect = '', el = '', weapon = '', robe = '', partyId = '';
  try {
    const s2 = XX.ch2World && XX.ch2World.state;
    if (s2 && s2.sectId && XX.ch2World.SECTS && XX.ch2World.SECTS[s2.sectId]) sect = XX.ch2World.SECTS[s2.sectId].name;
    else if (XX.townLife && XX.townLife.joined && XX.townLife.joined()) sect = '雲夢宗';
  } catch (e) { /* sect */ }
  try {
    if (XX.wuxing && XX.wuxing.playerEquipElement) el = XX.wuxing.playerEquipElement('blade') || '';
  } catch (e) { /* wx */ }
  try {
    const g = XX.townLife && XX.townLife.gear ? XX.townLife.gear() : null;
    if (g && g.blade && g.blade.id) weapon = XX.townLife.iname(g.blade.id);
    if (g && g.robe && g.robe.id) robe = XX.townLife.iname(g.robe.id);
  } catch (e) { /* gear */ }
  try {
    if (XX.social && XX.social.party) partyId = XX.social.party().id || '';
  } catch (e) { /* party */ }
  return {
    x: +(P.x || 0).toFixed(2),
    y: +(P.y || 0).toFixed(2),
    z: +(P.z || 0).toFixed(2),
    yaw: +(P.yaw || 0).toFixed(3),
    air: +(P.air || 0).toFixed(2),
    mv: +(P.speed || 0).toFixed(2),
    state: P.dead ? 'dead' : (P.fly ? 'fly' : (P.speed > 0.2 ? 'move' : 'idle')),
    realm,
    lv,
    hp: Math.max(0, Math.round(P.hp || 0)),
    hpMax: Math.max(1, Math.round(P.hpMax || 100)),
    sect, el, weapon, robe, partyId
  };
}

// =====================================================================================================
// 1. 遠端玩家 3D 模型（複用 70-enemies figure batch）與浮動名牌（XX.project）
// =====================================================================================================
let tagLayer = null;
function ensureTagLayer() {
  if (tagLayer || typeof document === 'undefined' || !document.body) return tagLayer;
  const st = document.createElement('style');
  st.textContent =
    '#xxMpTags{position:fixed;inset:0;pointer-events:none;z-index:30;overflow:hidden}' +
    '.xx-mptag{position:absolute;transform:translate(-50%,-100%);padding:2px 7px;border-radius:6px;' +
    'background:rgba(14,20,18,.78);border:1px solid rgba(154,214,168,.42);color:#eef6ef;' +
    'font-family:"Noto Serif TC","Songti TC",sans-serif;font-size:11px;white-space:nowrap;text-align:center;' +
    'box-shadow:0 2px 8px rgba(0,0,0,.35);display:none;pointer-events:auto;cursor:pointer}' +
    '.xx-mptag .mp-sub{font-size:10px;color:#ffd86b;margin-left:4px}' +
    '.xx-mptag .mp-hp{height:2px;margin-top:2px;background:rgba(255,255,255,.15);border-radius:1px;overflow:hidden}' +
    '.xx-mptag .mp-hpf{height:100%;background:#68d694}';
  document.head.appendChild(st);
  tagLayer = document.createElement('div');
  tagLayer.id = 'xxMpTags';
  document.body.appendChild(tagLayer);
  return tagLayer;
}

function addOrUpdatePeer(data) {
  if (!data || !data.id || data.id === MP.id) return null;
  let pr = MP.peers.get(data.id);
  const ES = XX.enemySys;
  if (!pr) {
    let fig = null;
    if (ES && ES.figure && Array.isArray(ES.figures)) {
      fig = ES.figure({
        T: { model: 'human', hover: 0, far: 160 },
        x: +data.x || 0, y: +data.y || 0, z: +data.z || 0,
        yaw: +data.yaw || 0, r: 0.45, h: 1.75, frozen: false, glow: 0.35
      });
      ES.figures.push(fig);
    }
    const layer = ensureTagLayer();
    let tag = null;
    if (layer) {
      tag = document.createElement('div');
      tag.className = 'xx-mptag';
      tag.title = '點擊檢視道友';
      tag.innerHTML = '<span class="mp-nm"></span><span class="mp-sub"></span><div class="mp-hp"><div class="mp-hpf"></div></div>';
      const pid = data.id;
      tag.addEventListener('click', e => {
        e.stopPropagation();
        try { if (XX.social && XX.social.inspectPeer) XX.social.inspectPeer(pid); } catch (err) { /* */ }
      });
      layer.appendChild(tag);
    }
    pr = {
      id: data.id,
      name: data.name || data.id,
      x: +data.x || 0, y: +data.y || 0, z: +data.z || 0, yaw: +data.yaw || 0,
      tx: +data.x || 0, ty: +data.y || 0, tz: +data.z || 0, tyaw: +data.yaw || 0,
      air: +data.air || 0, mv: +data.mv || 0,
      state: data.state || 'idle',
      realm: data.realm || '凡人境',
      lv: +data.lv || 1,
      hp: +data.hp || 100,
      hpMax: Math.max(1, +data.hpMax || 100),
      sect: data.sect || '', el: data.el || '', weapon: data.weapon || '', robe: data.robe || '', partyId: data.partyId || '',
      fig, tag
    };
    MP.peers.set(data.id, pr);
  } else {
    if (data.name) pr.name = data.name;
    if (Number.isFinite(+data.x)) pr.tx = +data.x;
    if (Number.isFinite(+data.y)) pr.ty = +data.y;
    if (Number.isFinite(+data.z)) pr.tz = +data.z;
    if (Number.isFinite(+data.yaw)) pr.tyaw = +data.yaw;
    if (Number.isFinite(+data.air)) pr.air = +data.air;
    if (Number.isFinite(+data.mv)) pr.mv = +data.mv;
    if (data.state) pr.state = data.state;
    if (data.realm) pr.realm = data.realm;
    if (Number.isFinite(+data.lv)) pr.lv = +data.lv;
    if (Number.isFinite(+data.hp)) pr.hp = +data.hp;
    if (Number.isFinite(+data.hpMax)) pr.hpMax = Math.max(1, +data.hpMax);
    if (typeof data.sect === 'string') pr.sect = data.sect;
    if (typeof data.el === 'string') pr.el = data.el;
    if (typeof data.weapon === 'string') pr.weapon = data.weapon;
    if (typeof data.robe === 'string') pr.robe = data.robe;
    if (typeof data.partyId === 'string') pr.partyId = data.partyId;
  }
  return pr;
}

function removePeer(id) {
  const pr = MP.peers.get(id);
  if (!pr) return;
  if (pr.fig && XX.enemySys && Array.isArray(XX.enemySys.figures)) {
    const i = XX.enemySys.figures.indexOf(pr.fig);
    if (i >= 0) XX.enemySys.figures.splice(i, 1);
  }
  if (pr.tag && pr.tag.parentNode) pr.tag.parentNode.removeChild(pr.tag);
  MP.peers.delete(id);
}

function clearPeers() {
  for (const id of [...MP.peers.keys()]) removePeer(id);
}

const PRJ = { x: 0, y: 0, w: 0, on: false };
function stepPeers(dt) {
  const k = Math.min(1, dt * 10);
  const inPlay = XX.state === 'play';
  for (const pr of MP.peers.values()) {
    pr.x += (pr.tx - pr.x) * k;
    pr.y += (pr.ty - pr.y) * k;
    pr.z += (pr.tz - pr.z) * k;
    let dy = pr.tyaw - pr.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    pr.yaw += dy * k;
    if (pr.fig) {
      pr.fig.x = pr.x;
      pr.fig.y = pr.y;
      pr.fig.z = pr.z;
      pr.fig.yaw = pr.yaw;
      pr.fig.air = pr.air;
      pr.fig.mv = pr.mv;
      pr.fig.hide = !inPlay || pr.state === 'dead';
    }
    if (pr.tag) {
      if (!inPlay || !XX.project) { pr.tag.style.display = 'none'; continue; }
      XX.project(pr.x, pr.y + pr.air + 2.25, pr.z, PRJ);
      if (!PRJ.on || PRJ.w > 95) { pr.tag.style.display = 'none'; continue; }
      pr.tag.style.display = 'block';
      pr.tag.style.left = PRJ.x + 'px';
      pr.tag.style.top = PRJ.y + 'px';
      pr.tag.querySelector('.mp-nm').textContent = pr.name;
      pr.tag.querySelector('.mp-sub').textContent = pr.realm + ' Lv.' + pr.lv;
      const pct = Math.max(0, Math.min(100, Math.round((pr.hp / Math.max(1, pr.hpMax)) * 100)));
      pr.tag.querySelector('.mp-hpf').style.width = pct + '%';
    }
  }
}

// =====================================================================================================
// 2. Cloudflare REST API（註冊唯一名字 ID / 雲端存檔）與 WebSocket 連線
// =====================================================================================================
function setStatus(s, err) {
  MP.status = s;
  MP.lastErr = err || '';
  syncBtn();
  if (panelOpen) renderPanel();
  XX.emit('mpState', { status: s, id: MP.id, name: MP.name, room: MP.room, peers: MP.peers.size, err: MP.lastErr });
}

function pushChat(entry) {
  MP.chat.push(entry);
  if (MP.chat.length > 40) MP.chat.shift();
  if (panelOpen) renderChat();
  XX.emit('mpChat', entry);
}

async function uploadSave(quiet) {
  if (!MP.url || !MP.id || !MP.token) {
    if (!quiet) toast('尚未連線至雲端伺服器。');
    return { ok: false, reason: 'offline' };
  }
  try {
    const saveData = (XX.save && XX.save.data) ? XX.save.data : {};
    const m = localMeta();
    const res = await fetch(MP.url + '/api/save', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: MP.id, token: MP.token, saveData, meta: m })
    });
    const d = await res.json();
    if (!d.ok) {
      if (!quiet) toast('雲端存檔失敗：' + (d.error || res.status));
      return d;
    }
    if (!quiet) toast('已將存檔同步至雲端（ID：' + MP.name + '）');
    return d;
  } catch (e) {
    if (!quiet) toast('雲端存檔連線失敗');
    return { ok: false, reason: 'network' };
  }
}

function reloadAllModules() {
  try { XX.realm && XX.realm.load && XX.realm.load(); } catch (e) { /* */ }
  try { XX.combat && XX.combat.load && XX.combat.load(); } catch (e) { /* */ }
  try { XX.townLife && XX.townLife.load && XX.townLife.load(); } catch (e) { /* */ }
  try { XX.worldGather && XX.worldGather.load && XX.worldGather.load(); } catch (e) { /* */ }
  try { XX.craft && XX.craft.load && XX.craft.load(); } catch (e) { /* */ }
  try { XX.ch1 && XX.ch1.load && XX.ch1.load(); } catch (e) { /* */ }
  try { XX.ch2World && XX.ch2World.load && XX.ch2World.load(); } catch (e) { /* */ }
  try { XX.farm && XX.farm.load && XX.farm.load(); } catch (e) { /* */ }
  try { XX.aura && XX.aura.load && XX.aura.load(); } catch (e) { /* */ }
  try { XX.social && XX.social.load && XX.social.load(); } catch (e) { /* */ }
}

async function downloadSave() {
  if (!MP.url || !MP.id || !MP.token) return { ok: false, reason: 'offline' };
  try {
    const res = await fetch(MP.url + '/api/save?name=' + encodeURIComponent(MP.id) + '&token=' + encodeURIComponent(MP.token));
    const d = await res.json();
    if (d.ok && d.saveData && typeof d.saveData === 'object' && XX.save) {
      Object.assign(XX.save.data, d.saveData);
      XX.save.flush && XX.save.flush();
      reloadAllModules();
      toast('已載入道號「' + d.displayName + '」的雲端存檔！');
    }
    return d;
  } catch (e) {
    return { ok: false, reason: 'network' };
  }
}

async function connect(opts) {
  const o = opts || {};
  const baseUrl = normBaseUrl(o.url != null ? o.url : MP.url);
  const rawName = String(o.name != null ? o.name : MP.name).trim();
  const room = String(o.room != null ? o.room : MP.room).trim() || 'global';
  const id = normName(rawName);

  if (!baseUrl) { toast('請填入 Cloudflare Worker 網址'); setStatus('error', '缺少伺服器網址'); return { ok: false, error: 'missing_url' }; }
  if (!id) { toast('道號需 2～16 字，不可含空白或特殊符號'); setStatus('error', '道號格式不符'); return { ok: false, error: 'invalid_name' }; }

  disconnect(true);
  MP.url = baseUrl;
  MP.name = rawName;
  MP.id = id;
  MP.room = room;
  MP.manualClose = false;
  saveCfg();
  setStatus('connecting', '');

  try {
    const savedTok = getTokenFor(id);
    const loginRes = await fetch(baseUrl + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: rawName, token: savedTok, room })
    });
    const login = await loginRes.json();
    if (!login.ok) {
      const em = login.message || (login.error === 'name_taken' ? '此道號已被註冊' : '登入失敗');
      toast(em);
      setStatus('error', em);
      return login;
    }

    MP.token = login.token;
    MP.id = login.id;
    MP.name = login.displayName || rawName;
    setTokenFor(MP.id, MP.token);
    if (XX.player) XX.player.name = MP.name;

    if (login.saveData && typeof login.saveData === 'object' && XX.save && !o.skipLoadSave) {
      Object.assign(XX.save.data, login.saveData);
      XX.save.flush && XX.save.flush();
      reloadAllModules();
      toast('歡迎歸來，' + MP.name + '（已同步雲端存檔）');
    } else if (login.isNew) {
      toast('已註冊唯一道號 ID：「' + MP.name + '」');
      uploadSave(true);
    }

    const wsBase = baseUrl.replace(/^http/i, 'ws');
    const wsUrl = wsBase + '/ws?name=' + encodeURIComponent(MP.id) + '&token=' + encodeURIComponent(MP.token) + '&room=' + encodeURIComponent(MP.room);
    const ws = new WebSocket(wsUrl);
    MP.ws = ws;

    ws.onopen = () => {
      setStatus('online', '');
      pushChat({ sys: true, text: '已連線至頻道「' + MP.room + '」（ID：' + MP.name + '）' });
      sendPos();
    };
    ws.onmessage = ev => {
      let msg = null;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || !msg.t) return;
      if (msg.t === 'welcome') {
        if (msg.serverTs && XX.aura && XX.aura.setServerTime) XX.aura.setServerTime(msg.serverTs);
        clearPeers();
        if (Array.isArray(msg.peers)) for (const p of msg.peers) addOrUpdatePeer(p);
        syncBtn();
        if (panelOpen) renderPanel();
      } else if (msg.t === 'join' && msg.p) {
        addOrUpdatePeer(msg.p);
        pushChat({ sys: true, text: (msg.p.name || msg.p.id) + ' 踏入了此地。' });
        XX.emit('mpPeerJoin', msg.p);
        syncBtn();
      } else if (msg.t === 'pos' && msg.p) {
        addOrUpdatePeer(msg.p);
      } else if (msg.t === 'leave') {
        removePeer(msg.id);
        pushChat({ sys: true, text: (msg.name || msg.id) + ' 離開了此地。' });
        XX.emit('mpPeerLeave', msg);
        syncBtn();
      } else if (msg.t === 'chat') {
        pushChat({ name: msg.name || msg.id, id: msg.id, text: msg.text });
        if (!panelOpen) toast('[' + (msg.name || msg.id) + '] ' + msg.text);
      } else if (msg.t === 'fx') {
        try {
          if (typeof spawnPart === 'function') {
            for (let i = 0; i < 6; i++) {
              const a = Math.random() * Math.PI * 2;
              spawnPart(msg.x, (msg.y || 0) + 1.0, msg.z, Math.cos(a) * 1.4, 1.0 + Math.random() * 1.2, Math.sin(a) * 1.4, [0.85, 0.95, 1.0], 0.14, 0.4, 0, 1);
            }
          }
        } catch (e) { /* fx */ }
      } else if (msg.t === 'kicked') {
        toast('此道號已於其他視窗連線，已中斷本地連線。');
        MP.manualClose = true;
      }
      XX.emit('mpMessage', msg);
    };
    ws.onclose = () => {
      MP.ws = null;
      clearPeers();
      if (!MP.manualClose) setStatus('offline', '連線已中斷');
      else setStatus('offline', '');
    };
    ws.onerror = () => {
      setStatus('error', 'WebSocket 連線異常');
    };
    return { ok: true, id: MP.id, displayName: MP.name, isNew: !!login.isNew };
  } catch (e) {
    toast('無法連線至 Cloudflare 伺服器');
    setStatus('error', '無法連線至伺服器');
    return { ok: false, error: 'network' };
  }
}

function disconnect(silent) {
  MP.manualClose = true;
  if (MP.ws) {
    try { MP.ws.close(); } catch (e) { /* */ }
    MP.ws = null;
  }
  clearPeers();
  if (!silent) {
    setStatus('offline', '');
    toast('已中斷多人連線');
  }
}

function sendPos() {
  if (!MP.ws || MP.ws.readyState !== 1) return;
  try {
    MP.ws.send(JSON.stringify({ t: 'pos', ...localMeta() }));
  } catch (e) { /* */ }
}

function sendChat(text) {
  const s = String(text || '').trim().slice(0, 120);
  if (!s) return false;
  if (!MP.ws || MP.ws.readyState !== 1) { toast('請先連線至伺服器'); return false; }
  try {
    MP.ws.send(JSON.stringify({ t: 'chat', text: s }));
    pushChat({ name: MP.name, id: MP.id, text: s, self: true });
    return true;
  } catch (e) { return false; }
}

if (typeof XX.on === 'function') {
  XX.on('playerSwing', info => {
    if (!info || !MP.ws || MP.ws.readyState !== 1) return;
    try { MP.ws.send(JSON.stringify({ t: 'fx', kind: 'swing', x: info.x, y: info.y, z: info.z })); } catch (e) { /* */ }
  });
}

if (typeof XX.every === 'function') {
  XX.every(0.033, dt => {
    stepPeers(dt);
    if (MP.status !== 'online' || !MP.ws || MP.ws.readyState !== 1) return;
    MP.sendT += dt;
    if (MP.sendT >= 0.1) { MP.sendT = 0; sendPos(); }
    MP.pingT += dt;
    if (MP.pingT >= 25) { MP.pingT = 0; try { MP.ws.send('{"t":"ping"}'); } catch (e) { /* */ } }
    MP.saveT += dt;
    if (MP.saveT >= 30) { MP.saveT = 0; uploadSave(true); }
  }, 'mpTick');
}

if (typeof addEventListener === 'function') {
  addEventListener('pagehide', () => { if (MP.status === 'online') uploadSave(true); });
}

// =====================================================================================================
// 3. 常駐快捷按鈕（連線 M）與連線／聊天面板
// =====================================================================================================
let btnEl = null, panelEl = null, panelOpen = false;

function ensureBtn() {
  if (btnEl || typeof document === 'undefined' || !document.body) return btnEl;
  const st = document.createElement('style');
  st.textContent =
    '#xxMpBtn{position:fixed;right:138px;bottom:24px;z-index:44;padding:6px 11px;border-radius:9px;' +
    'background:rgba(16,22,22,.84);border:1px solid rgba(138,214,196,.42);color:#e2f5ee;' +
    'font-family:"Noto Serif TC","Songti TC",sans-serif;font-size:12px;letter-spacing:.06em;cursor:pointer;' +
    'box-shadow:0 4px 14px rgba(0,0,0,.38);backdrop-filter:blur(4px);display:none;align-items:center;gap:6px}' +
    '#xxMpBtn.on{display:inline-flex}' +
    '#xxMpBtn:hover{background:rgba(104,199,158,.24);border-color:#8fe0b8}' +
    '#xxMpBtn .mp-dot{width:7px;height:7px;border-radius:50%;background:#889390}' +
    '#xxMpBtn.online .mp-dot{background:#52e39a;box-shadow:0 0 6px #52e39a}' +
    '#xxMpBtn.connecting .mp-dot{background:#ffd86b}' +
    '#xxMpBtn.error .mp-dot{background:#f07878}' +
    '#xxMpBtn .mp-k{font-size:10px;padding:1px 5px;border-radius:4px;background:rgba(255,255,255,.1);color:#d8e2de}';
  document.head.appendChild(st);
  btnEl = document.createElement('button');
  btnEl.id = 'xxMpBtn';
  btnEl.type = 'button';
  btnEl.innerHTML = '<span class="mp-dot"></span><span class="mp-lbl">連線</span><span class="mp-k">M</span>';
  btnEl.addEventListener('click', () => togglePanel());
  document.body.appendChild(btnEl);
  return btnEl;
}

function syncBtn() {
  const b = ensureBtn();
  if (!b) return;
  b.classList.toggle('on', XX.state === 'play');
  b.classList.toggle('online', MP.status === 'online');
  b.classList.toggle('connecting', MP.status === 'connecting');
  b.classList.toggle('error', MP.status === 'error');
  b.querySelector('.mp-lbl').textContent = MP.status === 'online' ? ('在線 ' + (MP.peers.size + 1)) : (MP.status === 'connecting' ? '連線中' : '連線');
}

function ensurePanel() {
  if (panelEl || typeof document === 'undefined' || !document.body) return panelEl;
  const st = document.createElement('style');
  st.textContent =
    '#xxMpPanel{position:fixed;right:16px;bottom:68px;z-index:88;width:min(350px,92vw);border-radius:12px;' +
    'background:linear-gradient(180deg,rgba(24,31,30,.96),rgba(16,22,21,.96));border:1px solid rgba(154,214,188,.45);' +
    'color:#eaf4ee;font-family:"Noto Serif TC","Songti TC",sans-serif;font-size:12px;display:none;flex-direction:column;' +
    'box-shadow:0 16px 40px rgba(0,0,0,.55);overflow:hidden}' +
    '#xxMpPanel.on{display:flex}' +
    '#xxMpPanel .mp-hdr{padding:9px 12px;background:rgba(104,199,158,.12);border-bottom:1px solid rgba(154,214,188,.25);display:flex;justify-content:space-between;align-items:center}' +
    '#xxMpPanel .mp-bd{padding:10px 12px;display:flex;flex-direction:column;gap:7px}' +
    '#xxMpPanel input{width:100%;box-sizing:border-box;padding:6px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.18);background:rgba(0,0,0,.28);color:#f0f8f2;font-family:inherit;font-size:12px}' +
    '#xxMpPanel .mp-row{display:flex;gap:6px}' +
    '#xxMpPanel button.mp-btn{padding:6px 10px;border-radius:6px;border:1px solid rgba(154,214,188,.45);background:rgba(104,199,158,.2);color:#eefaf2;cursor:pointer;font-family:inherit;font-size:12px;white-space:nowrap}' +
    '#xxMpPanel button.mp-btn:hover{background:rgba(104,199,158,.34)}' +
    '#xxMpPanel .mp-chat{height:110px;overflow-y:auto;padding:6px 8px;border-radius:6px;background:rgba(0,0,0,.26);border:1px solid rgba(255,255,255,.1);line-height:1.5}' +
    '#xxMpPanel .mp-sys{color:#ffd86b}#xxMpPanel .mp-err{color:#f28b8b;font-size:11px}';
  document.head.appendChild(st);
  panelEl = document.createElement('div');
  panelEl.id = 'xxMpPanel';
  panelEl.innerHTML =
    '<div class="mp-hdr"><b>Cloudflare 多人連線（名字即 ID）</b><button class="mp-btn" id="xxMpClose" style="padding:2px 8px">×</button></div>' +
    '<div class="mp-bd">' +
      '<input id="xxMpUrl" placeholder="Worker 網址 (https://yunmeng-mp.xxx.workers.dev)">' +
      '<div class="mp-row"><input id="xxMpName" placeholder="唯一道號 / ID (2~16字)"><input id="xxMpRoom" placeholder="頻道" style="max-width:96px"></div>' +
      '<div class="mp-row">' +
        '<button class="mp-btn" id="xxMpConn" style="flex:1">連線並讀取存檔</button>' +
        '<button class="mp-btn" id="xxMpSave">上傳存檔</button>' +
        '<button class="mp-btn" id="xxMpDisc">斷線</button>' +
      '</div>' +
      '<div id="xxMpStat" style="font-size:11px;color:#b8d4c4"></div>' +
      '<div class="mp-chat" id="xxMpChat"></div>' +
      '<div class="mp-row"><input id="xxMpMsg" placeholder="輸入聊天訊息，Enter 發送"><button class="mp-btn" id="xxMpSend">送出</button></div>' +
    '</div>';
  document.body.appendChild(panelEl);

  panelEl.querySelector('#xxMpClose').addEventListener('click', closePanel);
  panelEl.querySelector('#xxMpConn').addEventListener('click', () => {
    connect({
      url: panelEl.querySelector('#xxMpUrl').value,
      name: panelEl.querySelector('#xxMpName').value,
      room: panelEl.querySelector('#xxMpRoom').value
    });
  });
  panelEl.querySelector('#xxMpSave').addEventListener('click', () => uploadSave(false));
  panelEl.querySelector('#xxMpDisc').addEventListener('click', () => disconnect(false));
  const doSend = () => {
    const inp = panelEl.querySelector('#xxMpMsg');
    if (sendChat(inp.value)) inp.value = '';
  };
  panelEl.querySelector('#xxMpSend').addEventListener('click', doSend);
  panelEl.querySelector('#xxMpMsg').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); doSend(); }
  });
  return panelEl;
}

function renderChat() {
  if (!panelEl) return;
  const box = panelEl.querySelector('#xxMpChat');
  box.innerHTML = MP.chat.map(m =>
    m.sys
      ? '<div class="mp-sys">• ' + esc(m.text) + '</div>'
      : '<div><b style="color:' + (m.self ? '#9ef0a8' : '#8ed4ff') + '">' + esc(m.name) + '</b>：' + esc(m.text) + '</div>'
  ).join('');
  box.scrollTop = box.scrollHeight;
}

function renderPanel() {
  const el = ensurePanel();
  if (!el) return;
  const u = el.querySelector('#xxMpUrl'), n = el.querySelector('#xxMpName'), r = el.querySelector('#xxMpRoom');
  if (document.activeElement !== u) u.value = MP.url;
  if (document.activeElement !== n) n.value = MP.name;
  if (document.activeElement !== r) r.value = MP.room;
  const st = el.querySelector('#xxMpStat');
  const modeTag = '<span style="padding:1px 6px;border-radius:4px;font-size:10.5px;margin-right:6px;background:' +
    (XX.save && XX.save.mode === 'mmog' ? 'rgba(82,227,154,.2);color:#7ef0b4' : 'rgba(255,216,107,.16);color:#ffd86b') + '">' +
    (XX.save && XX.save.mode === 'mmog' ? '官方 MMOG 存檔' : '單機存檔') + '</span>';
  if (MP.status === 'online') {
    st.innerHTML = modeTag + '狀態：<b style="color:#52e39a">在線</b>・ID：<b>' + esc(MP.name) + '</b>・同頻人數：<b>' + (MP.peers.size + 1) + '</b>';
  } else if (MP.status === 'connecting') {
    st.innerHTML = modeTag + '狀態：<b style="color:#ffd86b">連線中…</b>';
  } else if (MP.status === 'error') {
    st.innerHTML = modeTag + '<span class="mp-err">錯誤：' + esc(MP.lastErr || '連線失敗') + '</span>';
  } else {
    st.innerHTML = modeTag + '狀態：離線（填入 Cloudflare Worker 網址與唯一道號即可連線）';
  }
  renderChat();
}

function sendRaw(obj) {
  if (!MP.ws || MP.ws.readyState !== 1) return false;
  try { MP.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
}

function apiFetch(path, opts) {
  const base = normBaseUrl(MP.url);
  if (!base) return Promise.reject(new Error('missing_url'));
  return fetch(base + path, opts);
}

function openPanel() {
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

function togglePanel() {
  if (panelOpen) closePanel();
  else openPanel();
  return panelOpen;
}

loadCfg();
if (typeof XX.on === 'function') {
  XX.on('state', syncBtn);
  XX.on('saveModeChanged', () => { if (panelOpen) renderPanel(); });
}
if (typeof XX.onReady === 'function') XX.onReady(syncBtn, 'mpHudBtn');
setTimeout(syncBtn, 450);

if (typeof addEventListener === 'function') {
  addEventListener('keydown', e => {
    if (e.repeat) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'KeyM' && (XX.state === 'play' || panelOpen)) {
      e.preventDefault();
      togglePanel();
    } else if (e.code === 'Escape' && panelOpen) {
      closePanel();
    }
  });
}

XX.mp = {
  state: () => ({ status: MP.status, url: MP.url, id: MP.id, name: MP.name, room: MP.room, peerCount: MP.peers.size, lastErr: MP.lastErr }),
  peers: () => [...MP.peers.values()].map(p => ({ id: p.id, name: p.name, x: p.x, y: p.y, z: p.z, realm: p.realm, lv: p.lv, sect: p.sect || '', el: p.el || '', weapon: p.weapon || '', robe: p.robe || '', partyId: p.partyId || '' })),
  connect,
  disconnect,
  sendChat,
  sendRaw,
  apiFetch,
  token: () => MP.token,
  uploadSave,
  downloadSave,
  normName,
  open: openPanel,
  close: closePanel,
  toggle: togglePanel,
  isOpen: () => panelOpen
};
