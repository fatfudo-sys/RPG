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
export class PlayerRecord {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;
    let rec = await this.ctx.storage.get('record');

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
          z: Number.isFinite(+body.meta.z) ? +(+body.meta.z).toFixed(2) : 0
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
      ts: Date.now()
    };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(meta);

    const peers = this.getPeers().filter(p => p.id !== id);
    server.send(JSON.stringify({ t: 'welcome', self: meta, peers }));
    this.broadcast({ t: 'join', p: meta }, id);

    return new Response(null, { status: 101, webSocket: client });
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
      a.ts = now;
      ws.serializeAttachment(a);
      this.broadcast({ t: 'pos', p: a }, a.id);
      return;
    }

    if (msg.t === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 120);
      if (!text) return;
      this.broadcast({ t: 'chat', id: a.id, name: a.name, text, ts: now });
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
