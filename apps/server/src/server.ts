import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import {
  CABINET_BY_ID,
  CABINETS,
  EMOTES,
  HALL_TICK_MS,
  SPAWN,
  isDir,
  isGameId,
  stepWalker,
  type CabinetStatus,
  type C2S,
  type HallPlayerView,
  type HallSnapshot,
  type S2C,
} from '@arcade/shared';
import { topScores } from './leaderboard';
import { Room } from './room';
import type { Player, RoomHost } from './types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const GRACE_MS = Number(process.env.SESSION_GRACE_MS || 30000);
const CLIENT_DIST =
  process.env.CLIENT_DIST || path.resolve(__dirname, '../../client/dist');

const players = new Map<string, Player>();
const tokens = new Map<string, { id: string; name: string; hue: number }>();
const rooms = new Map<string, Room>();

const HUES = [186, 320, 52, 128, 220, 280, 20];

function send(pid: string, msg: S2C) {
  const p = players.get(pid);
  const ws = p?.ws;
  if (!ws) return;
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

const host: RoomHost = {
  getPlayer: (pid) => players.get(pid) ?? null,
  send,
  onEmpty: (room) => {
    if (rooms.get(room.cabinetId) === room) rooms.delete(room.cabinetId);
  },
};

// ---------- 消息处理 ----------

function handleMessage(p: Player, raw: WebSocket.RawData) {
  let msg: C2S;
  try {
    msg = JSON.parse(raw.toString()) as C2S;
  } catch {
    return;
  }
  if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;

  switch (msg.t) {
    case 'move':
      p.dir = isDir(msg.dir) ? msg.dir : null;
      break;

    case 'emote':
      if (typeof msg.emote === 'string' && EMOTES.includes(msg.emote)) {
        p.emote = msg.emote;
        p.emoteUntil = Date.now() + 2500;
      }
      break;

    case 'interact': {
      if (p.room) return;
      const cab = typeof msg.cabinetId === 'string' ? CABINET_BY_ID.get(msg.cabinetId) : undefined;
      if (!cab) return;
      let room = rooms.get(cab.id);
      if (!room) {
        room = new Room(cab.id, cab.game, cab.game === 'snake' ? 4 : 2, host);
        rooms.set(cab.id, room);
      }
      room.addHuman(p);
      break;
    }

    case 'leaveRoom': {
      if (!p.room) return;
      const room = p.room;
      room.leaveHuman(p.id);
      send(p.id, { t: 'leftRoom' });
      send(p.id, { t: 'hall', snap: buildSnapshot() });
      break;
    }

    case 'gameInput': {
      if (!p.room || p.seat < 0) return;
      p.room.setInput(p.seat, isDir(msg.input) ? msg.input : null);
      break;
    }

    case 'restart': {
      if (p.room) p.room.restartNow();
      break;
    }

    case 'leaderboard': {
      if (isGameId(msg.game)) {
        send(p.id, { t: 'leaderboard', game: msg.game, entries: topScores(msg.game, 10) });
      }
      break;
    }

    case 'ping':
      send(p.id, { t: 'pong', at: Number(msg.at) || 0 });
      break;
  }
}

// ---------- 大厅广播 ----------

function buildSnapshot(): HallSnapshot {
  const list: HallPlayerView[] = [];
  let online = 0;
  for (const p of players.values()) {
    if (!p.online) continue;
    online++;
    if (p.room) continue;
    list.push({
      id: p.id,
      name: p.name,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      dir: p.dir ?? 'down',
      hue: p.hue,
      emote: p.emote,
    });
  }
  const cabinets: CabinetStatus[] = CABINETS.map((c) => {
    const r = rooms.get(c.id);
    if (!r) return { id: c.id, status: 'idle', players: 0, names: [] };
    return {
      id: c.id,
      status: r.status,
      players: r.onlineHumanCount(),
      names: r.humanNames(),
    };
  });
  return { t: Date.now(), online, players: list, cabinets };
}

setInterval(() => {
  const dt = HALL_TICK_MS / 1000;
  const now = Date.now();
  for (const p of players.values()) {
    if (p.room || !p.online) continue;
    stepWalker(p, p.dir, dt);
    if (p.emote && p.emoteUntil < now) p.emote = null;
  }

  const data = JSON.stringify({ t: 'hall', snap: buildSnapshot() } satisfies S2C);
  for (const p of players.values()) {
    if (p.room || !p.online) continue;
    if (p.ws?.readyState === WebSocket.OPEN) p.ws.send(data);
  }
}, HALL_TICK_MS);

// ---------- HTTP 静态托管 ----------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function serveStatic(pathname: string, res: http.ServerResponse) {
  if (!fs.existsSync(CLIENT_DIST)) {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('8-BIT 夜厅 server is running. 开发模式请用 npm run dev 启动客户端。');
    return;
  }

  const rel = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
  const filePath = path.normalize(path.join(CLIENT_DIST, rel));
  if (!filePath.startsWith(path.normalize(CLIENT_DIST))) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    const headers: Record<string, string> = {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  if (!path.extname(rel)) {
    const index = path.join(CLIENT_DIST, 'index.html');
    if (fs.existsSync(index)) {
      res.writeHead(200, { 'content-type': MIME['.html'] });
      fs.createReadStream(index).pipe(res);
      return;
    }
  }

  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, online: players.size, rooms: rooms.size }));
    return;
  }
  serveStatic(url.pathname, res);
});

// ---------- WebSocket ----------

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

function sanitizeName(input: string) {
  return input
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, 12);
}

wss.on('connection', (ws) => {
  let player: Player | null = null;
  let msgCount = 0;
  let windowStart = Date.now();

  ws.on('message', (raw) => {
    msgCount++;
    const now = Date.now();
    if (now - windowStart > 1000) {
      msgCount = 0;
      windowStart = now;
    } else if (msgCount > 150) {
      ws.close(4008, 'rate limit');
      return;
    }

    if (!player) {
      let msg: { t?: string; name?: string; token?: string } | null = null;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        msg = null;
      }
      if (!msg || msg.t !== 'hello') {
        ws.close(4000, 'hello first');
        return;
      }

      const known = msg.token ? tokens.get(msg.token) : undefined;
      const id = known ? known.id : crypto.randomUUID();
      const token = known ? (msg.token as string) : crypto.randomUUID();
      const hue = known?.hue ?? HUES[Math.floor(Math.random() * HUES.length)];
      const name = sanitizeName(typeof msg.name === 'string' ? msg.name : '') || known?.name || 'PLAYER';

      tokens.set(token, { id, name, hue });

      const existing = players.get(id);
      if (existing) {
        // 同一 token 断线重连 / 多开：接管旧连接并恢复房间
        if (existing.graceTimer) {
          clearTimeout(existing.graceTimer);
          existing.graceTimer = null;
        }
        const oldWs = existing.ws;
        existing.ws = ws;
        existing.online = true;
        existing.name = name;
        existing.hue = hue;
        existing.dir = null;
        player = existing;

        if (oldWs && oldWs !== ws) {
          try {
            oldWs.close(4001, 'replaced');
          } catch {
            /* 忽略 */
          }
        }

        const room = existing.room;
        if (room) room.resumeHuman(id, false);
        send(id, {
          t: 'welcome',
          id,
          token,
          name,
          hue,
          x: existing.x,
          y: existing.y,
          room: room ? room.viewFor(id) : undefined,
        });
        if (room) {
          room.broadcastRoom();
          const snap = room.gameSnapshot();
          if (snap) send(id, snap);
        }
        send(id, { t: 'hall', snap: buildSnapshot() });
        return;
      }

      const p: Player = {
        id,
        token,
        name,
        hue,
        x: SPAWN.x + (Math.random() * 60 - 30),
        y: SPAWN.y,
        dir: null,
        emote: null,
        emoteUntil: 0,
        ws,
        online: true,
        graceTimer: null,
        room: null,
        seat: -1,
        spectator: false,
      };
      players.set(id, p);
      player = p;

      send(id, { t: 'welcome', id, token, name, hue, x: p.x, y: p.y });
      send(id, { t: 'hall', snap: buildSnapshot() });
      return;
    }

    handleMessage(player, raw);
  });

  ws.on('close', () => {
    if (!player) return;
    if (players.get(player.id) !== player) return;
    // 已被同一 token 的新连接接管
    if (player.ws !== ws) return;

    player.online = false;
    player.ws = null;
    player.dir = null;
    player.emote = null;

    // 坐着的玩家保留 30 秒座位，期间由 CPU 接管
    if (player.room && player.seat >= 0) {
      player.room.markAway(player.id);
      player.graceTimer = setTimeout(() => {
        player!.graceTimer = null;
        if (player!.online) return;
        if (player!.room) player!.room.leaveHuman(player!.id);
        players.delete(player!.id);
      }, GRACE_MS);
      return;
    }

    if (player.room) player.room.leaveHuman(player.id);
    players.delete(player.id);
  });

  ws.on('error', () => {
    /* 忽略单个连接错误 */
  });
});

server.listen(PORT, () => {
  console.log(`[8-BIT 夜厅] server listening on http://localhost:${PORT}`);
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      console.log(`[8-BIT 夜厅] LAN: http://${net.address}:${PORT}  (${name})`);
    }
  }
  console.log(`[8-BIT 夜厅] client dist: ${CLIENT_DIST}`);
});
