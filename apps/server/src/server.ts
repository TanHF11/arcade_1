import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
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

interface LanAddress {
  name: string;
  ip: string;
}

function lanAddresses(): LanAddress[] {
  const out: LanAddress[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal) out.push({ name, ip: net.address });
    }
  }
  return out;
}

function isPreferredIface(name: string) {
  return /wlan|wi-?fi|无线|以太网|ethernet/i.test(name);
}

function sortedLanAddresses() {
  return lanAddresses().sort(
    (a, b) => Number(isPreferredIface(b.name)) - Number(isPreferredIface(a.name)),
  );
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

async function serveQrPage(req: http.IncomingMessage, res: http.ServerResponse) {
  const host = req.headers.host ?? '';
  const hostPort = host.split(':').pop() ?? '';
  const port = /^\d{2,5}$/.test(hostPort) ? hostPort : String(PORT);
  const addresses = sortedLanAddresses();

  try {
    const cards = await Promise.all(
      addresses.map(async (addr) => {
        const url = `http://${addr.ip}:${port}`;
        const svg = await QRCode.toString(url, {
          type: 'svg',
          margin: 1,
          width: 220,
          color: { dark: '#0b0419', light: '#f6f1ff' },
        });
        return { ...addr, url, svg, preferred: isPreferredIface(addr.name) };
      }),
    );

    const cardsHtml = cards.length
      ? cards
          .map(
            (card) => `
        <a class="card" href="${card.url}" target="_blank" rel="noopener">
          <div class="qr">${card.svg}</div>
          <div class="meta">
            <div class="iface">${escapeHtml(card.name)}${card.preferred ? ' <b>推荐</b>' : ''}</div>
            <div class="url">${card.url}</div>
          </div>
        </a>`,
          )
          .join('')
      : '<p class="empty">没有检测到可用的局域网 IPv4 地址，请先连接 Wi-Fi 或热点。</p>';

    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>8-BIT 夜厅 · 手机扫码进入</title>
<style>
  :root { --pink:#ff2fd0; --cyan:#22e7ff; --ink:#efe9ff; --dim:#9d8fc4; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; color: var(--ink);
    font-family: 'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif;
    background:
      radial-gradient(60% 50% at 50% 0%, rgba(255,47,208,.18), transparent 70%),
      radial-gradient(50% 50% at 10% 100%, rgba(34,231,255,.12), transparent 70%),
      #070310;
    display: flex; justify-content: center; padding: 40px 18px 60px;
  }
  main { width: min(980px, 100%); }
  .kicker { color: var(--cyan); letter-spacing: 4px; font-size: 12px; }
  h1 {
    margin: 10px 0 8px; font-size: clamp(26px, 5vw, 42px); color: #fff;
    text-shadow: 0 0 18px var(--pink), 0 0 44px rgba(255,47,208,.6);
  }
  .sub { color: var(--dim); line-height: 1.8; font-size: 14px; margin: 0 0 26px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; }
  .card {
    display: flex; flex-direction: column; align-items: center; gap: 14px;
    text-decoration: none; color: inherit; text-align: center;
    background: rgba(16,7,34,.92); border: 1px solid rgba(34,231,255,.28);
    padding: 18px 16px; transition: border-color .15s, transform .15s;
  }
  .card:hover { border-color: var(--pink); transform: translateY(-2px); }
  .qr { width: 168px; flex: none; background: #f6f1ff; padding: 7px; border-radius: 4px; }
  .qr svg { width: 100%; height: auto; display: block; }
  .meta { width: 100%; }
  .iface { color: var(--cyan); font-size: 13px; margin-bottom: 6px; word-break: break-word; }
  .iface b { color: #12051f; background: var(--pink); padding: 1px 6px; border-radius: 2px; font-size: 11px; }
  .url { color: var(--ink); font-family: ui-monospace, Consolas, monospace; font-size: 13px; word-break: break-all; }
  .tip { margin-top: 28px; color: var(--dim); font-size: 13px; line-height: 1.9; }
  .back { margin-top: 18px; }
  .back a { color: var(--cyan); text-decoration: none; border-bottom: 1px solid rgba(34,231,255,.4); }
  .empty { color: var(--dim); }
</style>
</head>
<body>
<main>
  <div class="kicker">8-BIT 夜厅 · LAN ACCESS</div>
  <h1>手机扫码进入</h1>
  <p class="sub">手机与这台电脑连接同一个 Wi-Fi / 热点，用相机扫码即可进入大厅。<br />
  每个二维码对应一块网卡，优先使用标注「推荐」的那个。</p>
  <div class="grid">${cardsHtml}</div>
  <p class="tip">
    打不开时检查：手机与电脑是否在同一网络 · Windows 防火墙是否放行 Node.js ·
    路由器/热点是否开启 AP 隔离。当前端口：${escapeHtml(port)}。
  </p>
  <p class="back"><a href="/">直接在本机打开大厅 →</a></p>
</main>
</body>
</html>`);
  } catch (err) {
    console.error('[qr] generate failed', err);
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('QR generate failed');
  }
}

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
  if (url.pathname === '/qr') {
    void serveQrPage(req, res);
    return;
  }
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
  for (const addr of sortedLanAddresses()) {
    console.log(`[8-BIT 夜厅] LAN: http://${addr.ip}:${PORT}  (${addr.name})`);
  }
  console.log(`[8-BIT 夜厅] QR:  http://localhost:${PORT}/qr`);
  console.log(`[8-BIT 夜厅] client dist: ${CLIENT_DIST}`);
});
