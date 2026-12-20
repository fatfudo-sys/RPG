// cloudflare/worker.mjs — 雲夢問道 多人連線後端（Cloudflare Workers + Durable Objects + WebSocket Hibernation）
// 唯一名字即 ID：normName = name.normalize('NFKC').trim().toLowerCase() -> PLAYER_RECORD.idFromName(normName)

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS }
  });
}

function normName(raw) {
  if (typeof raw !== 'string') return '';
  const clean = raw.normalize('NFKC').trim();
  if (clean.length < 2 || clean.length > 16) return '';
  if (/[\s\x00-\x1f\x7f<>'"\\\/]/.test(clean)) return '';
  return clean.toLowerCase();
}

function cleanDisplay(raw) {
  return typeof raw === 'string' ? raw.normalize('NFKC').trim().slice(0, 16) : '';
}

function normRoom(raw) {
  const r = String(raw || 'global').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return (r || 'global').slice(0, 24);
}

function makeToken() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function sha256(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str || '')));
  return [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const url = new URL(req.url);
    const path = url.pathname;

    if (path === '/api/health') {
      return json({ ok: true, service: 'yunmeng-mp', ts: Date.now() });
    }

    // 1. 註冊／登入（唯一名字就是 ID 記錄）
    if (path === '/api/login' && req.method === 'POST') {
      let body = null;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400); }
      const id = normName(body && body.name);
      if (!id) return json({ ok: false, error: 'invalid_name', message: '道號需 2～16 字，不可含空白或特殊符號' }, 400);
      const stub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(id));
      return stub.fetch(new Request('https://do/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          displayName: cleanDisplay(body.name),
          token: typeof body.token === 'string' ? body.token : '',
          room: normRoom(body.room)
        })
      }));
    }

    // 2. 公開查詢玩家檔案（不回傳 token）
    if (path.startsWith('/api/player/') && req.method === 'GET') {
      const id = normName(decodeURIComponent(path.slice('/api/player/'.length)));
      if (!id) return json({ ok: false, error: 'invalid_name' }, 400);
      const stub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(id));
      return stub.fetch(new Request('https://do/profile', { method: 'GET' }));
    }

    // 3. 上傳／更新雲端存檔（依唯一名字 ID 綁定）
    if (path === '/api/save' && (req.method === 'PUT' || req.method === 'POST')) {
      let body = null;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400); }
      const id = normName(body && body.name);
      if (!id) return json({ ok: false, error: 'invalid_name' }, 400);
      const stub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(id));
      return stub.fetch(new Request('https://do/save', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: typeof body.token === 'string' ? body.token : '',
          saveData: body.saveData || null,
          meta: body.meta || null
        })
      }));
    }

    // 4. 下載雲端存檔
    if (path === '/api/save' && req.method === 'GET') {
      const id = normName(url.searchParams.get('name'));
      const token = url.searchParams.get('token') || '';
      if (!id) return json({ ok: false, error: 'invalid_name' }, 400);
      const stub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(id));
      return stub.fetch(new Request('https://do/save?token=' + encodeURIComponent(token), { method: 'GET' }));
    }

    // 5. 查詢房間在線玩家
    if (path === '/api/online' && req.method === 'GET') {
      const room = normRoom(url.searchParams.get('room'));
      const stub = env.WORLD_ROOM.get(env.WORLD_ROOM.idFromName(room));
      return stub.fetch(new Request('https://do/online', { method: 'GET' }));
    }

    // 5b. 社交系統 API（道友、收件匣、贈禮與領取）
    if (path === '/api/social/state' && req.method === 'GET') {
      const id = normName(url.searchParams.get('name'));
      const token = url.searchParams.get('token') || '';
      if (!id) return json({ ok: false, error: 'invalid_name' }, 400);
      const stub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(id));
      return stub.fetch(new Request('https://do/social/state?token=' + encodeURIComponent(token), { method: 'GET' }));
    }

    if (path === '/api/social/friend' && req.method === 'POST') {
      let body = null;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400); }
      const id = normName(body && body.name);
      const target = normName(body && body.target);
      const action = String((body && body.action) || '');
      const token = typeof (body && body.token) === 'string' ? body.token : '';
      if (!id || !target) return json({ ok: false, error: 'invalid_name' }, 400);
      if (id === target) return json({ ok: false, error: 'self_target' }, 400);
      if (!['request', 'accept', 'reject', 'remove'].includes(action)) return json({ ok: false, error: 'invalid_action' }, 400);

      const pStub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(id));
      const vRes = await pStub.fetch(new Request('https://do/verify?token=' + encodeURIComponent(token), { method: 'GET' }));
      const vData = await vRes.json().catch(() => ({ ok: false }));
      if (!vData.ok) return json({ ok: false, error: 'unauthorized' }, 401);

      const tStub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(target));
      const tRes = await tStub.fetch(new Request('https://do/profile', { method: 'GET' }));
      const tData = await tRes.json().catch(() => ({ ok: false }));
      if (!tData.ok) return json({ ok: false, error: 'target_not_found' }, 404);

      const callerInfo = { id, displayName: vData.displayName || id };
      const targetInfo = { id: tData.id || target, displayName: tData.displayName || target };
      const ts = Date.now();
      let callerRes = null;
      if (action === 'request') {
        await tStub.fetch(new Request('https://do/social/friend-apply', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'add_req', other: callerInfo, ts })
        }));
        callerRes = await pStub.fetch(new Request('https://do/social/state?token=' + encodeURIComponent(token), { method: 'GET' }));
      } else if (action === 'accept') {
        callerRes = await pStub.fetch(new Request('https://do/social/friend-apply', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'accept', other: targetInfo, ts })
        }));
        await tStub.fetch(new Request('https://do/social/friend-apply', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'accept', other: callerInfo, ts })
        }));
      } else if (action === 'reject') {
        callerRes = await pStub.fetch(new Request('https://do/social/friend-apply', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'reject', other: targetInfo, ts })
        }));
      } else if (action === 'remove') {
        callerRes = await pStub.fetch(new Request('https://do/social/friend-apply', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'remove', other: targetInfo, ts })
        }));
        await tStub.fetch(new Request('https://do/social/friend-apply', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'remove', other: callerInfo, ts })
        }));
      }
      return callerRes || json({ ok: true });
    }

    if (path === '/api/social/gift' && req.method === 'POST') {
      let body = null;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400); }
      const id = normName(body && body.name);
      const target = normName(body && body.target);
      const token = typeof (body && body.token) === 'string' ? body.token : '';
      const itemId = String((body && body.itemId) || '').trim().slice(0, 40);
      const itemName = String((body && body.itemName) || itemId).trim().slice(0, 32);
      const qty = Math.max(1, Math.min(99, Math.floor(+(body && body.qty) || 1)));
      const note = String((body && body.note) || '').trim().slice(0, 80);
      if (!id || !target || !itemId) return json({ ok: false, error: 'invalid_params' }, 400);
      if (id === target) return json({ ok: false, error: 'self_target' }, 400);

      const pStub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(id));
      const vRes = await pStub.fetch(new Request('https://do/verify?token=' + encodeURIComponent(token), { method: 'GET' }));
      const vData = await vRes.json().catch(() => ({ ok: false }));
      if (!vData.ok) return json({ ok: false, error: 'unauthorized' }, 401);

      const tStub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(target));
      const pushRes = await tStub.fetch(new Request('https://do/social/inbox-push', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'gift', from: id, fromName: vData.displayName || id,
          itemId, itemName, qty, note, ts: Date.now()
        })
      }));
      return pushRes;
    }

    if (path === '/api/social/claim' && req.method === 'POST') {
      let body = null;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'invalid_json' }, 400); }
      const id = normName(body && body.name);
      const token = typeof (body && body.token) === 'string' ? body.token : '';
      const mailId = String((body && body.mailId) || '').trim().slice(0, 64);
      if (!id || !mailId) return json({ ok: false, error: 'invalid_params' }, 400);
      const stub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(id));
      return stub.fetch(new Request('https://do/social/claim', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, mailId })
      }));
    }

    // 6. WebSocket 連線升級
    if (path === '/ws' && req.headers.get('Upgrade') === 'websocket') {
      const id = normName(url.searchParams.get('name'));
      const token = url.searchParams.get('token') || '';
      const room = normRoom(url.searchParams.get('room'));
      if (!id) return json({ ok: false, error: 'invalid_name' }, 400);

      // 驗證該唯一名字 ID 的持有權（防止冒用）
      const pStub = env.PLAYER_RECORD.get(env.PLAYER_RECORD.idFromName(id));
      const vRes = await pStub.fetch(new Request('https://do/verify?token=' + encodeURIComponent(token), { method: 'GET' }));
      const vData = await vRes.json().catch(() => ({ ok: false }));
      if (!vData.ok) return json({ ok: false, error: 'unauthorized' }, 401);

      const rStub = env.WORLD_ROOM.get(env.WORLD_ROOM.idFromName(room));
      const wsUrl = new URL(req.url);
      wsUrl.searchParams.set('id', id);
      wsUrl.searchParams.set('displayName', vData.displayName || id);
      wsUrl.searchParams.set('room', room);
      return rStub.fetch(new Request(wsUrl.toString(), req));
    }

    return json({ ok: false, error: 'not_found' }, 404);
  }
};

// =====================================================================================================
// Durable Object 1: PlayerRecord（唯一名字 = ID 記錄 + 雲端存檔）
// =====================================================================================================
function ensureSocial(rec) {
  if (!rec) return null;
  if (!Array.isArray(rec.friends)) rec.friends = [];
  if (!Array.isArray(rec.friendReqs)) rec.friendReqs = [];
  if (!Array.isArray(rec.inbox)) rec.inbox = [];
  return rec;
}

export class PlayerRecord {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;
    let rec = await this.ctx.storage.get('record');
    if (rec) ensureSocial(rec);

    if (path === '/login' && req.method === 'POST') {
      const body = await req.json();
      const now = Date.now();
      if (!rec) {
        const token = makeToken();
        const tokenHash = await sha256(token);
        rec = {
          id: body.id,
          displayName: body.displayName || body.id,
          tokenHash,
          createdAt: now,
          updatedAt: now,
          lastRoom: body.room || 'global',
          meta: { realm: '凡人境', lv: 1 },
          friends: [],
          friendReqs: [],
          inbox: [],
          saveData: null
        };
        await this.ctx.storage.put('record', rec);
        return json({
          ok: true,
          isNew: true,
          id: rec.id,
          displayName: rec.displayName,
          token,
          meta: rec.meta,
          saveData: null,
          updatedAt: rec.updatedAt
        });
      }

      // 已存在的唯一名字 ID：需驗證本地保存的 token
      const incomingHash = body.token ? await sha256(body.token) : '';
      if (!incomingHash || incomingHash !== rec.tokenHash) {
        return json({
          ok: false,
          error: 'name_taken',
          message: '此道號（' + rec.displayName + '）已被註冊，請換一個唯一名字，或於原本裝置連線。'
        }, 409);
      }

      rec.updatedAt = now;
      if (body.room) rec.lastRoom = body.room;
      await this.ctx.storage.put('record', rec);
      return json({
        ok: true,
        isNew: false,
        id: rec.id,
        displayName: rec.displayName,
        token: body.token,
        meta: rec.meta || { realm: '凡人境', lv: 1 },
        saveData: rec.saveData || null,
        updatedAt: rec.updatedAt
      });
    }

    if (path === '/verify' && req.method === 'GET') {
      if (!rec) return json({ ok: false, error: 'not_found' }, 404);
      const token = url.searchParams.get('token') || '';
      const h = token ? await sha256(token) : '';
      if (!h || h !== rec.tokenHash) return json({ ok: false, error: 'unauthorized' }, 401);
      return json({ ok: true, id: rec.id, displayName: rec.displayName });
    }

    if (path === '/profile' && req.method === 'GET') {
      if (!rec) return json({ ok: false, error: 'not_found' }, 404);
      return json({
        ok: true,
        id: rec.id,
        displayName: rec.displayName,
        meta: rec.meta || {},
        createdAt: rec.createdAt,
        updatedAt: rec.updatedAt
      });
    }

    if (path === '/save' && (req.method === 'PUT' || req.method === 'POST')) {
      if (!rec) return json({ ok: false, error: 'not_found' }, 404);
      const body = await req.json();
      const h = body.token ? await sha256(body.token) : '';
      if (!h || h !== rec.tokenHash) return json({ ok: false, error: 'unauthorized' }, 401);
      const rawStr = JSON.stringify(body.saveData || {});
      if (rawStr.length > 100000) return json({ ok: false, error: 'save_too_large' }, 413);
      rec.saveData = body.saveData || {};
      if (body.meta && typeof body.meta === 'object') {
        rec.meta = {
          realm: String(body.meta.realm || '凡人境').slice(0, 16),
          lv: Math.max(1, Math.min(999, Math.floor(+body.meta.lv || 1))),
          x: Number.isFinite(+body.meta.x) ? +(+body.meta.x).toFixed(2) : 0,
          y: Number.isFinite(+body.meta.y) ? +(+body.meta.y).toFixed(2) : 0,
          z: Number.isFinite(+body.meta.z) ? +(+body.meta.z).toFixed(2) : 0,
          sect: String(body.meta.sect || '').slice(0, 16),
          el: String(body.meta.el || '').slice(0, 12),
          weapon: String(body.meta.weapon || '').slice(0, 20),
          robe: String(body.meta.robe || '').slice(0, 20)
        };
      }
      rec.updatedAt = Date.now();
      await this.ctx.storage.put('record', rec);
      return json({ ok: true, id: rec.id, updatedAt: rec.updatedAt, bytes: rawStr.length });
    }

    if (path === '/save' && req.method === 'GET') {
      if (!rec) return json({ ok: false, error: 'not_found' }, 404);
      const token = url.searchParams.get('token') || '';
      const h = token ? await sha256(token) : '';
      if (!h || h !== rec.tokenHash) return json({ ok: false, error: 'unauthorized' }, 401);
      return json({
        ok: true,
        id: rec.id,
        displayName: rec.displayName,
        meta: rec.meta || {},
        saveData: rec.saveData || null,
        updatedAt: rec.updatedAt
      });
    }

    if (path === '/social/state' && req.method === 'GET') {
      if (!rec) return json({ ok: false, error: 'not_found' }, 404);
      const token = url.searchParams.get('token') || '';
      const h = token ? await sha256(token) : '';
      if (!h || h !== rec.tokenHash) return json({ ok: false, error: 'unauthorized' }, 401);
      return json({
        ok: true,
        id: rec.id,
        displayName: rec.displayName,
        friends: rec.friends,
        friendReqs: rec.friendReqs,
        inbox: rec.inbox,
        meta: rec.meta || {}
      });
    }

    if (path === '/social/friend-apply' && req.method === 'POST') {
      if (!rec) return json({ ok: false, error: 'not_found' }, 404);
      const body = await req.json();
      const other = body && body.other;
      if (!other || !other.id) return json({ ok: false, error: 'invalid_other' }, 400);
      const ts = +body.ts || Date.now();
      if (body.op === 'add_req') {
        const alreadyFriend = rec.friends.some(f => f.id === other.id);
        const alreadyReq = rec.friendReqs.some(r => r.id === other.id);
        if (!alreadyFriend && !alreadyReq) {
          rec.friendReqs.unshift({ id: other.id, name: other.displayName || other.id, ts });
          if (rec.friendReqs.length > 50) rec.friendReqs.length = 50;
        }
      } else if (body.op === 'accept') {
        rec.friendReqs = rec.friendReqs.filter(r => r.id !== other.id);
        if (!rec.friends.some(f => f.id === other.id)) {
          rec.friends.unshift({ id: other.id, name: other.displayName || other.id, since: ts });
          if (rec.friends.length > 100) rec.friends.length = 100;
        }
      } else if (body.op === 'reject') {
        rec.friendReqs = rec.friendReqs.filter(r => r.id !== other.id);
      } else if (body.op === 'remove') {
        rec.friends = rec.friends.filter(f => f.id !== other.id);
      }
      await this.ctx.storage.put('record', rec);
      return json({ ok: true, friends: rec.friends, friendReqs: rec.friendReqs, inbox: rec.inbox });
    }

    if (path === '/social/inbox-push' && req.method === 'POST') {
      if (!rec) return json({ ok: false, error: 'target_not_found' }, 404);
      const body = await req.json();
      const mail = {
        id: 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
        type: body.type === 'gift' ? 'gift' : 'whisper',
        from: String(body.from || '').slice(0, 24),
        fromName: String(body.fromName || body.from || '').slice(0, 24),
        text: body.text ? String(body.text).slice(0, 140) : '',
        itemId: body.itemId ? String(body.itemId).slice(0, 40) : '',
        itemName: body.itemName ? String(body.itemName).slice(0, 32) : '',
        qty: body.type === 'gift' ? Math.max(1, Math.min(99, Math.floor(+body.qty || 1))) : 0,
        note: body.note ? String(body.note).slice(0, 80) : '',
        ts: +body.ts || Date.now()
      };
      rec.inbox.unshift(mail);
      if (rec.inbox.length > 50) rec.inbox.length = 50;
      await this.ctx.storage.put('record', rec);
      return json({ ok: true, mailId: mail.id });
    }

    if (path === '/social/claim' && req.method === 'POST') {
      if (!rec) return json({ ok: false, error: 'not_found' }, 404);
      const body = await req.json();
      const h = body.token ? await sha256(body.token) : '';
      if (!h || h !== rec.tokenHash) return json({ ok: false, error: 'unauthorized' }, 401);
      const mailId = String(body.mailId || '');
      let claimed = [];
      if (mailId === '*') {
        claimed = rec.inbox.slice();
        rec.inbox = [];
      } else {
        const idx = rec.inbox.findIndex(m => m.id === mailId);
        if (idx >= 0) claimed = rec.inbox.splice(idx, 1);
      }
      await this.ctx.storage.put('record', rec);
      return json({ ok: true, claimed, inbox: rec.inbox });
    }

    return json({ ok: false, error: 'not_found' }, 404);
  }
}

// =====================================================================================================
// Durable Object 2: WorldRoom（房間廣播、即時位置同步、聊天與協作事件）
// =====================================================================================================
export class WorldRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  getPeers() {
    const out = [];
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a && a.id) out.push(a);
    }
    return out;
  }

  broadcast(payload, excludeId) {
    const msg = typeof payload === 'string' ? payload : JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const a = ws.deserializeAttachment();
        if (excludeId && a && a.id === excludeId) continue;
        ws.send(msg);
      } catch { /* closed */ }
    }
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/online') {
      return json({ ok: true, peers: this.getPeers() });
    }
    if (req.headers.get('Upgrade') !== 'websocket') {
      return json({ ok: false, error: 'expected_websocket' }, 426);
    }

    const id = url.searchParams.get('id');
    const displayName = url.searchParams.get('displayName') || id;
    const room = url.searchParams.get('room') || 'global';

    // 若同一個 ID 已有舊連線，通知並關閉舊連線（支援斷線重連）
    for (const oldWs of this.ctx.getWebSockets()) {
      const oa = oldWs.deserializeAttachment();
      if (oa && oa.id === id) {
        try { oldWs.send(JSON.stringify({ t: 'kicked', reason: 'same_id_login' })); oldWs.close(4000, 'replaced'); } catch {}
      }
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const now = Date.now();
    const meta = {
      id,
      name: displayName,
      room,
      x: 0, y: 0, z: 0, yaw: 0, air: 0, mv: 0,
      state: 'idle',
      realm: '凡人境',
      lv: 1,
      hp: 100,
      hpMax: 100,
      sect: '',
      el: '',
      weapon: '',
      robe: '',
      partyId: '',
      ts: now
    };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(meta);

    const peers = this.getPeers().filter(p => p.id !== id);
    server.send(JSON.stringify({ t: 'welcome', self: meta, peers, serverTs: now, auraEpoch: Math.floor(now / 300000) }));
    this.broadcast({ t: 'join', p: meta }, id);

    return new Response(null, { status: 101, webSocket: client });
  }

  findWsById(targetId) {
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a && a.id === targetId) return { ws, a };
    }
    return null;
  }

  async webSocketMessage(ws, raw) {
    let msg = null;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const a = ws.deserializeAttachment();
    if (!a || !a.id) return;
    const now = Date.now();

    if (msg.t === 'ping') {
      try { ws.send(JSON.stringify({ t: 'pong', ts: now })); } catch {}
      return;
    }

    if (msg.t === 'pos') {
      if (Number.isFinite(+msg.x)) a.x = +(+msg.x).toFixed(2);
      if (Number.isFinite(+msg.y)) a.y = +(+msg.y).toFixed(2);
      if (Number.isFinite(+msg.z)) a.z = +(+msg.z).toFixed(2);
      if (Number.isFinite(+msg.yaw)) a.yaw = +(+msg.yaw).toFixed(3);
      if (Number.isFinite(+msg.air)) a.air = +(+msg.air).toFixed(2);
      if (Number.isFinite(+msg.mv)) a.mv = +(+msg.mv).toFixed(2);
      if (typeof msg.state === 'string') a.state = msg.state.slice(0, 12);
      if (typeof msg.realm === 'string') a.realm = msg.realm.slice(0, 16);
      if (Number.isFinite(+msg.lv)) a.lv = Math.max(1, Math.min(999, Math.floor(+msg.lv)));
      if (Number.isFinite(+msg.hp)) a.hp = Math.max(0, Math.floor(+msg.hp));
      if (Number.isFinite(+msg.hpMax)) a.hpMax = Math.max(1, Math.floor(+msg.hpMax));
      if (typeof msg.sect === 'string') a.sect = msg.sect.slice(0, 16);
      if (typeof msg.el === 'string') a.el = msg.el.slice(0, 12);
      if (typeof msg.weapon === 'string') a.weapon = msg.weapon.slice(0, 20);
      if (typeof msg.robe === 'string') a.robe = msg.robe.slice(0, 20);
      if (typeof msg.partyId === 'string') a.partyId = msg.partyId.slice(0, 32);
      a.ts = now;
      ws.serializeAttachment(a);
      this.broadcast({ t: 'pos', p: a }, a.id);
      return;
    }

    if (msg.t === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 120);
      if (!text) return;
      const ch = msg.ch === 'nearby' ? 'nearby' : 'world';
      const payload = JSON.stringify({ t: 'chat', ch, id: a.id, name: a.name, x: a.x, z: a.z, text, ts: now });
      if (ch === 'nearby') {
        for (const sw of this.ctx.getWebSockets()) {
          try {
            const pa = sw.deserializeAttachment();
            if (!pa) continue;
            if (pa.id === a.id || Math.hypot((pa.x || 0) - (a.x || 0), (pa.z || 0) - (a.z || 0)) <= 50) sw.send(payload);
          } catch {}
        }
      } else {
        this.broadcast(payload);
      }
      return;
    }

    if (msg.t === 'sectChat') {
      const text = String(msg.text || '').trim().slice(0, 120);
      if (!text) return;
      const sect = String(msg.sect || a.sect || '').trim().slice(0, 16);
      const payload = JSON.stringify({ t: 'sectChat', id: a.id, name: a.name, sect, text, ts: now });
      let sent = 0;
      for (const sw of this.ctx.getWebSockets()) {
        try {
          const pa = sw.deserializeAttachment();
          if (!pa) continue;
          if (!sect || pa.sect === sect || pa.id === a.id) { sw.send(payload); sent++; }
        } catch {}
      }
      if (!sent) this.broadcast(payload);
      return;
    }

    if (msg.t === 'whisper') {
      const to = normName(msg.to);
      const text = String(msg.text || '').trim().slice(0, 140);
      if (!to || !text) return;
      const target = this.findWsById(to);
      if (target) {
        try { target.ws.send(JSON.stringify({ t: 'whisper', from: a.id, fromName: a.name, to, text, ts: now })); } catch {}
        try { ws.send(JSON.stringify({ t: 'whisperSent', to, text, ts: now })); } catch {}
      } else {
        let saved = false;
        try {
          const tStub = this.env.PLAYER_RECORD.get(this.env.PLAYER_RECORD.idFromName(to));
          const pr = await tStub.fetch(new Request('https://do/social/inbox-push', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'whisper', from: a.id, fromName: a.name, text, ts: now })
          }));
          saved = pr.ok;
        } catch {}
        try { ws.send(JSON.stringify({ t: 'whisperOffline', to, saved, text, ts: now })); } catch {}
      }
      return;
    }

    if (msg.t === 'party') {
      const op = String(msg.op || '').slice(0, 16);
      const to = normName(msg.to || '');
      const partyId = String(msg.partyId || a.partyId || '').slice(0, 32);
      const members = Array.isArray(msg.members) ? msg.members.map(m => normName(String(m || ''))).filter(Boolean).slice(0, 4) : [];
      if (op === 'sync') { a.partyId = partyId; ws.serializeAttachment(a); }
      if (op === 'leave') { a.partyId = ''; ws.serializeAttachment(a); }
      const out = JSON.stringify({
        t: 'party', op, from: a.id, fromName: a.name, to, partyId,
        members, text: msg.text ? String(msg.text).trim().slice(0, 120) : '', ts: now
      });
      if (op === 'invite' || op === 'accept' || op === 'decline') {
        const target = to ? this.findWsById(to) : null;
        if (target) { try { target.ws.send(out); } catch {} }
      } else {
        const mSet = new Set(members);
        for (const sw of this.ctx.getWebSockets()) {
          try {
            const pa = sw.deserializeAttachment();
            if (!pa) continue;
            if (mSet.has(pa.id) || (partyId && pa.partyId === partyId) || pa.id === a.id) sw.send(out);
          } catch {}
        }
      }
      return;
    }

    if (msg.t === 'duel') {
      const to = normName(msg.to || '');
      const target = to ? this.findWsById(to) : null;
      if (target) {
        try {
          target.ws.send(JSON.stringify({
            t: 'duel', op: String(msg.op || '').slice(0, 16), from: a.id, fromName: a.name,
            dmg: Number.isFinite(+msg.dmg) ? Math.max(0, Math.floor(+msg.dmg)) : 0,
            hp: Number.isFinite(+msg.hp) ? Math.max(0, Math.floor(+msg.hp)) : 0,
            winner: msg.winner ? String(msg.winner).slice(0, 24) : '', ts: now
          }));
        } catch {}
      }
      return;
    }

    if (msg.t === 'fx') {
      this.broadcast({ t: 'fx', id: a.id, name: a.name, kind: String(msg.kind || 'swing').slice(0, 16), x: +msg.x || a.x, y: +msg.y || a.y, z: +msg.z || a.z, ts: now }, a.id);
    }
  }

  async webSocketClose(ws) {
    const a = ws.deserializeAttachment();
    if (a && a.id) this.broadcast({ t: 'leave', id: a.id, name: a.name }, a.id);
  }

  async webSocketError(ws) {
    const a = ws.deserializeAttachment();
    if (a && a.id) this.broadcast({ t: 'leave', id: a.id, name: a.name }, a.id);
  }
}
