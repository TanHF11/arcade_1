import './style.css';
import {
  CABINET_BY_ID,
  EMOTES,
  INTERACT_RANGE,
  PONG,
  SEAT_HUES,
  SITE_NAME,
  SPAWN,
  isGameId,
  nearestCabinet,
  stepWalker,
  type CabinetDef,
  type CabinetStatus,
  type BreakoutState,
  type Dir,
  type GameId,
  type GameOverResult,
  type LeaderboardEntry,
  type PongState,
  type RoomView,
  type SeatView,
  type SnakeState,
} from '@arcade/shared';
import { Net } from './net';
import { HallBuffer } from './hall/buffer';
import { drawHall } from './hall/render';
import { drawPong, resetPongTrail } from './games/pong';
import { drawSnake } from './games/snake';
import { drawBreakout } from './games/breakout';
import { sfx } from './audio';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = (tag: string, cls = '', text = '') => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

const canvas = $<HTMLCanvasElement>('game');
const ctx = canvas.getContext('2d')!;

const menuEl = $('menu');
const hudEl = $('hud');
const promptEl = $('prompt');
const hintEl = $('hint');
const toastEl = $('toast');
const roomHudEl = $('room-hud');
const cdEl = $('countdown');
const boardEl = $('board');
const boardList = $('board-list');
const helpEl = $('help');
const overEl = $('gameover');
const overContent = $('over-content');
const nameInput = $<HTMLInputElement>('name-input');
const btnEnter = $<HTMLButtonElement>('btn-enter');
const onlineEl = $('online-count');
const whoEl = $('who');
const pingEl = $('ping');
const touchEl = $('touch-controls');
const btnSound = $<HTMLButtonElement>('btn-sound');

type Scene = 'menu' | 'hall' | 'game';
let scene: Scene = 'menu';

const local = {
  id: '',
  name: '',
  hue: 186,
  x: SPAWN.x,
  y: SPAWN.y,
  dir: null as Dir | null,
};

const buffer = new HallBuffer();
const cabinetStatus = new Map<string, CabinetStatus>();

let roomView: RoomView | null = null;
let gameKind: GameId | null = null;
let pongState: PongState | null = null;
let pongPrev: PongState | null = null;
let pongRecvAt = 0;
let snakeState: SnakeState | null = null;
let breakoutState: BreakoutState | null = null;
let lastGameTick = 0;
let gameOverResult: GameOverResult | null = null;
let targetId: string | null = null;
let lastPromptId: string | null = null;
let hintDismissed = false;

const held = new Set<Dir>();
const pongHeld = new Set<Dir>();
const breakoutHeld = new Set<Dir>();
let lastDirKey: Dir | null = null;
let touchDir: Dir | null = null;
let lastTouchGameDir: Dir | null = null;

const boards: Record<GameId, LeaderboardEntry[]> = { pong: [], snake: [], breakout: [] };
let boardGame: GameId = 'pong';

let pingTimer: ReturnType<typeof setInterval> | null = null;
let badPingSamples = 0;

function startPing() {
  if (pingTimer) return;
  net.send({ t: 'ping', at: Date.now() });
  pingTimer = setInterval(() => net.send({ t: 'ping', at: Date.now() }), 3000);
}

const net = new Net();
net.token = localStorage.getItem('arcade-token') ?? '';

const isTouch = matchMedia('(hover: none)').matches || 'ontouchstart' in window;

// ---------- 场景 ----------

function setScene(next: Scene) {
  scene = next;
  hudEl.classList.toggle('hidden', next === 'menu');
  touchEl.classList.toggle('hidden', !isTouch || next === 'menu');
  hintEl.classList.toggle('hidden', next !== 'hall' || hintDismissed);
  if (next !== 'hall') {
    held.clear();
    lastDirKey = null;
    promptEl.classList.add('hidden');
  }
  if (next === 'hall') {
    pongHeld.clear();
    breakoutHeld.clear();
    lastTouchGameDir = null;
    resetPongTrail();
  }
  if (next !== 'hall') lastSentDir = null;
}

// ---------- 提示 / 面板 ----------

let toastTimer: ReturnType<typeof setTimeout> | null = null;

function showToast(text: string, ms = 2400) {
  toastEl.textContent = text;
  toastEl.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms);
}

function updatePromptForTarget() {
  if (scene !== 'hall' || !targetId) {
    promptEl.classList.add('hidden');
    lastPromptId = null;
    return;
  }
  const cab = CABINET_BY_ID.get(targetId);
  if (!cab) {
    promptEl.classList.add('hidden');
    return;
  }
  const info = cabinetStatus.get(cab.id);
  const state = info?.status ?? 'idle';
  const suffix =
    state === 'playing'
      ? ' · 对战中可围观'
      : state === 'countdown'
        ? ' · 即将开始'
        : info && info.players > 0
          ? ' · 等待中'
          : '';
  if (lastPromptId !== cab.id || promptEl.dataset.state !== state) {
    promptEl.innerHTML = `按 <span class="key">E</span> 投币 · ${cab.name}${suffix}`;
    promptEl.dataset.state = state;
    lastPromptId = cab.id;
  }
  promptEl.classList.remove('hidden');
}

function toggleBoard() {
  if (!boardEl.classList.contains('hidden')) {
    boardEl.classList.add('hidden');
    return;
  }
  boardEl.classList.remove('hidden');
  net.send({ t: 'leaderboard', game: 'pong' });
  net.send({ t: 'leaderboard', game: 'snake' });
  net.send({ t: 'leaderboard', game: 'breakout' });
  renderBoard();
}

function renderBoard() {
  boardList.innerHTML = '';
  const entries = boards[boardGame];
  if (!entries.length) {
    boardList.appendChild(el('div', 'board-empty', '暂无记录 —— 去机台创造历史吧'));
    return;
  }
  entries.forEach((e) => {
    const li = document.createElement('li');
    li.appendChild(el('span', 'name', e.name));
    li.appendChild(el('span', 'score', String(e.score)));
    boardList.appendChild(li);
  });
}

function toggleHelp() {
  helpEl.classList.toggle('hidden');
}

// ---------- 房间信息 ----------

function renderRoomHud() {
  if (!roomView) {
    roomHudEl.classList.add('hidden');
    return;
  }
  roomHudEl.innerHTML = '';
  const cab = CABINET_BY_ID.get(roomView.cabinetId);
  if (cab) {
    roomHudEl.appendChild(el('span', 'room-meta', cab.name));
  }
  roomView.seats.forEach((seat, i) => {
    const chip = el(
      'span',
      'seat-chip' + (i === roomView!.yourSeat ? ' you' : '') + (seat ? '' : ' empty'),
      seat ? `${seat.name}${seat.bot ? ' · CPU' : seat.away ? ' · 离线' : ''}` : '空位',
    );
    chip.style.setProperty('--h', String(SEAT_HUES[i]));
    roomHudEl.appendChild(chip);
  });
  if (roomView.spectators > 0) {
    roomHudEl.appendChild(el('span', 'room-meta', `围观 ${roomView.spectators}`));
  }
  if (roomView.yourSeat < 0) {
    roomHudEl.appendChild(el('span', 'room-meta spectating', '围观中'));
  }
  roomHudEl.classList.remove('hidden');
}

function showGameOver(r: GameOverResult) {
  const cab = roomView ? CABINET_BY_ID.get(roomView.cabinetId) : undefined;
  overContent.innerHTML = '';

  overContent.appendChild(el('div', 'kicker', cab?.name ?? ''));
  const title =
    r.winner === null
      ? 'GAME OVER'
      : r.winner === -1
        ? 'DRAW'
        : `${r.seats[r.winner]?.name ?? '???'} WINS`;
  overContent.appendChild(el('div', 'over-title', title));
  overContent.appendChild(
    el(
      'div',
      'over-sub',
      r.game === 'pong'
        ? '先得 7 分者获胜 · 按 R 再来一局'
        : r.game === 'breakout'
          ? '先清空砖块者获胜 · 按 R 再来一局'
          : '最后存活者获胜 · 按 R 再来一局',
    ),
  );

  const rows = el('div', 'over-rows');
  r.seats.forEach((seat, i) => {
    const row = el('div', 'over-row' + (r.winner === i ? ' win' : ''));
    const left = el('div');
    left.appendChild(el('div', '', seat.name));
    left.appendChild(el('div', 'tag', seat.bot ? 'CPU' : 'PLAYER'));
    row.appendChild(left);
    row.appendChild(el('div', 'pts', `${seat.score} 分`));
    rows.appendChild(row);
  });
  overContent.appendChild(rows);

  if (r.leaderboard.length) {
    const lb = el('div', 'over-lb');
    const gameLabel = r.game === 'pong' ? 'NEON PONG' : r.game === 'breakout' ? 'PIXEL BREAKOUT' : 'BYTE SNAKE';
    lb.appendChild(el('h3', '', `TOP 5 · ${gameLabel}`));
    const ol = document.createElement('ol');
    ol.className = 'board-list';
    r.leaderboard.slice(0, 5).forEach((e) => {
      const li = document.createElement('li');
      li.appendChild(el('span', 'name', e.name));
      li.appendChild(el('span', 'score', String(e.score)));
      ol.appendChild(li);
    });
    lb.appendChild(ol);
    overContent.appendChild(lb);
  }

  const actions = el('div', 'over-actions');
  const again = el('button', 'primary', '再来一局 [R]');
  (again as HTMLButtonElement).onclick = () => {
    sfx.click();
    net.send({ t: 'restart' });
  };
  const back = el('button', 'ghost', '返回大厅 [ESC]');
  (back as HTMLButtonElement).onclick = () => {
    sfx.click();
    leaveRoom();
  };
  actions.appendChild(again);
  actions.appendChild(back);
  overContent.appendChild(actions);

  overEl.classList.remove('hidden');
}

// ---------- 连接 ----------

function startConnect() {
  const name = (nameInput.value ?? '').trim().slice(0, 12) || 'PLAYER';
  localStorage.setItem('arcade-name', name);
  nameInput.value = name;
  sfx.unlock();
  // 避免输入框保留焦点吞掉后续键盘操作
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  btnEnter.disabled = true;
  btnEnter.textContent = 'CONNECTING…';
  net.connect(name);
}

nameInput.value = localStorage.getItem('arcade-name') ?? '';
btnEnter.addEventListener('click', startConnect);
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') startConnect();
});

net.onStatus = (s) => {
  if (s === 'closed') {
    showToast('连接断开，正在重连…', 3000);
    pingEl.textContent = 'PING --';
    pingEl.classList.remove('warn', 'bad');
    btnEnter.disabled = false;
    btnEnter.textContent = '投币进入';
  }
};

net.on('welcome', (m) => {
  local.id = m.id;
  local.name = m.name;
  local.hue = m.hue;
  local.x = m.x;
  local.y = m.y;
  local.dir = null;
  net.token = m.token;
  localStorage.setItem('arcade-token', m.token);
  localStorage.setItem('arcade-name', m.name);

  buffer.clear();
  targetId = null;
  gameKind = null;
  pongState = null;
  pongPrev = null;
  snakeState = null;
  breakoutState = null;
  gameOverResult = null;

  whoEl.textContent = `@${m.name}`;
  menuEl.classList.add('hidden');
  boardEl.classList.add('hidden');
  helpEl.classList.add('hidden');
  roomHudEl.classList.add('hidden');
  promptEl.classList.add('hidden');
  overEl.classList.add('hidden');
  cdEl.classList.add('hidden');

  btnEnter.disabled = false;
  btnEnter.textContent = '投币进入';
  startPing();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

  if (m.room) {
    // 断线重连：回到原房间与原座位
    roomView = m.room;
    if (m.room.status === 'playing') gameKind = m.room.game;
    renderRoomHud();
    roomHudEl.classList.remove('hidden');
    setScene('game');
    sfx.start();
    showToast('已恢复到原对局');
    return;
  }

  roomView = null;
  setScene('hall');
  sfx.start();
  showToast(`欢迎来到 ${SITE_NAME}，${m.name}`);
  if (isTouch && window.innerHeight > window.innerWidth) {
    setTimeout(() => showToast('移动端建议横屏游玩，视野更完整', 3500), 2600);
  }
});

net.on('hall', (m) => {
  buffer.push(m.snap);
  onlineEl.textContent = String(m.snap.online);
  cabinetStatus.clear();
  for (const c of m.snap.cabinets) cabinetStatus.set(c.id, c);
  updatePromptForTarget();
});

net.on('room', (m) => {
  roomView = m.room;
  if (scene !== 'game') setScene('game');
  if (m.room.status === 'waiting') {
    gameKind = null;
    pongState = null;
    pongPrev = null;
    snakeState = null;
    breakoutState = null;
    cdEl.classList.add('hidden');
  }
  if (m.room.status !== 'over') {
    overEl.classList.add('hidden');
    gameOverResult = null;
  }
  renderRoomHud();
});

net.on('countdown', (m) => {
  overEl.classList.add('hidden');
  cdEl.textContent = String(m.sec);
  cdEl.classList.remove('hidden');
  sfx.blip();
});

net.on('game', (m) => {
  gameKind = m.game;
  lastGameTick = m.tick;
  if (m.game === 'pong') {
    const next = m.state as PongState;
    pongPrev =
      pongState && pongState.scores[0] === next.scores[0] && pongState.scores[1] === next.scores[1]
        ? pongState
        : null;
    pongState = next;
    pongRecvAt = performance.now();
  } else if (m.game === 'snake') {
    snakeState = m.state as SnakeState;
  } else {
    breakoutState = m.state as BreakoutState;
  }
  if (scene !== 'game') setScene('game');
  cdEl.classList.add('hidden');
  overEl.classList.add('hidden');
  gameOverResult = null;
  if (m.tick === 0) {
    resetPongTrail();
    sfx.start();
  }
});

net.on('gameOver', (m) => {
  gameOverResult = m.result;
  showGameOver(m.result);
  const seat = roomView?.yourSeat ?? -1;
  if (seat >= 0) {
    if (m.result.winner === seat) sfx.win();
    else if (m.result.winner === null) sfx.blip();
    else sfx.lose();
  }
});

net.on('leftRoom', () => {
  roomView = null;
  gameKind = null;
  pongState = null;
  pongPrev = null;
  snakeState = null;
  breakoutState = null;
  gameOverResult = null;
  roomHudEl.classList.add('hidden');
  overEl.classList.add('hidden');
  cdEl.classList.add('hidden');
  setScene('hall');
  showToast('已离开机台');
});

net.on('leaderboard', (m) => {
  boards[m.game] = m.entries;
  if (!boardEl.classList.contains('hidden')) renderBoard();
});

net.on('notice', (m) => showToast(m.text));

net.on('pong', (m) => {
  const ms = Math.max(0, Date.now() - m.at);
  pingEl.textContent = `PING ${ms}ms`;
  pingEl.classList.toggle('warn', ms > 120 && ms <= 220);
  pingEl.classList.toggle('bad', ms > 220);
  if (ms > 250) {
    badPingSamples++;
    if (badPingSamples === 3) showToast('网络延迟较高，操作可能略有延迟', 3000);
  } else {
    badPingSamples = 0;
  }
});

// ---------- 输入 ----------

function keyToDir(key: string): Dir | null {
  switch (key.toLowerCase()) {
    case 'w':
    case 'arrowup':
      return 'up';
    case 's':
    case 'arrowdown':
      return 'down';
    case 'a':
    case 'arrowleft':
      return 'left';
    case 'd':
    case 'arrowright':
      return 'right';
    default:
      return null;
  }
}

function currentDir(): Dir | null {
  if (touchDir) return touchDir;
  const active: Dir[] = [];
  for (const d of ['up', 'down', 'left', 'right'] as Dir[]) {
    if (held.has(d)) active.push(d);
  }
  if (!active.length) return null;
  if (lastDirKey && active.includes(lastDirKey)) return lastDirKey;
  return active[0];
}

function tryInteract() {
  if (scene !== 'hall' || !targetId) return;
  const cab = CABINET_BY_ID.get(targetId);
  if (!cab) return;
  sfx.coin();
  net.send({ t: 'interact', cabinetId: targetId });
  promptEl.classList.add('hidden');
  lastPromptId = null;
  hintDismissed = true;
  hintEl.classList.add('hidden');
}

function leaveRoom() {
  if (!roomView) {
    setScene('hall');
    return;
  }
  net.send({ t: 'leaveRoom' });
  roomView = null;
  gameKind = null;
  pongState = null;
  pongPrev = null;
  snakeState = null;
  breakoutState = null;
  gameOverResult = null;
  roomHudEl.classList.add('hidden');
  overEl.classList.add('hidden');
  cdEl.classList.add('hidden');
  setScene('hall');
}

function sendPongInput() {
  if (!roomView || roomView.status !== 'playing' || roomView.yourSeat < 0) return;
  const up = pongHeld.has('up');
  const down = pongHeld.has('down');
  const dir: Dir | null = up && !down ? 'up' : down && !up ? 'down' : null;
  net.send({ t: 'gameInput', input: dir });
}

function sendBreakoutInput() {
  if (!roomView || roomView.status !== 'playing' || roomView.yourSeat < 0) return;
  const left = breakoutHeld.has('left');
  const right = breakoutHeld.has('right');
  const dir: Dir | null = left && !right ? 'left' : right && !left ? 'right' : null;
  net.send({ t: 'gameInput', input: dir });
}

/** 触屏摇杆在游戏中同样可用：Pong 上下、Breakout 左右、Snake 转向 */
function applyTouchGameDir(dir: Dir | null) {
  if (scene !== 'game' || !gameKind) return;
  if (dir === lastTouchGameDir) return;
  lastTouchGameDir = dir;

  if (gameKind === 'pong') {
    pongHeld.clear();
    if (dir === 'up' || dir === 'down') pongHeld.add(dir);
    sendPongInput();
  } else if (gameKind === 'breakout') {
    breakoutHeld.clear();
    if (dir === 'left' || dir === 'right') breakoutHeld.add(dir);
    sendBreakoutInput();
  } else if (gameKind === 'snake' && dir) {
    net.send({ t: 'gameInput', input: dir });
  }
}

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();

  if (k === 'escape') {
    if (!helpEl.classList.contains('hidden')) {
      helpEl.classList.add('hidden');
      return;
    }
    if (!boardEl.classList.contains('hidden')) {
      boardEl.classList.add('hidden');
      return;
    }
    if (scene === 'game') leaveRoom();
    return;
  }

  if (!boardEl.classList.contains('hidden') || !helpEl.classList.contains('hidden')) return;

  if (scene === 'hall') {
    const d = keyToDir(e.key);
    if (d) {
      held.add(d);
      lastDirKey = d;
      return;
    }
    if (k === 'e') {
      e.preventDefault();
      tryInteract();
      return;
    }
    if (k === 'l') {
      toggleBoard();
      return;
    }
    if (k === 'h') {
      toggleHelp();
      return;
    }
    if (/^[1-5]$/.test(k)) {
      net.send({ t: 'emote', emote: EMOTES[Number(k) - 1] });
      sfx.blip();
    }
    return;
  }

  if (scene === 'game') {
    if (k === 'r') {
      if (roomView?.status === 'over') net.send({ t: 'restart' });
      return;
    }
    const d = keyToDir(e.key);
    if (!d) return;
    if (gameKind === 'pong') {
      pongHeld.add(d);
      sendPongInput();
    } else if (gameKind === 'breakout') {
      if (d !== 'left' && d !== 'right') return;
      breakoutHeld.add(d);
      sendBreakoutInput();
    } else if (gameKind === 'snake' && !e.repeat) {
      net.send({ t: 'gameInput', input: d });
      sfx.blip();
    }
  }
});

window.addEventListener('keyup', (e) => {
  const d = keyToDir(e.key);
  if (!d) return;
  held.delete(d);
  if (scene === 'game' && gameKind === 'pong') {
    pongHeld.delete(d);
    sendPongInput();
  } else if (scene === 'game' && gameKind === 'breakout') {
    breakoutHeld.delete(d);
    sendBreakoutInput();
  }
});

window.addEventListener('blur', () => {
  held.clear();
  pongHeld.clear();
  breakoutHeld.clear();
  if (scene === 'hall') net.send({ t: 'move', dir: null });
  lastSentDir = null;
});

// ---------- 按钮 ----------

$<HTMLButtonElement>('btn-board').addEventListener('click', toggleBoard);
$<HTMLButtonElement>('btn-board-close').addEventListener('click', () => boardEl.classList.add('hidden'));
$<HTMLButtonElement>('btn-help').addEventListener('click', toggleHelp);
$<HTMLButtonElement>('btn-help-close').addEventListener('click', () => helpEl.classList.add('hidden'));

btnSound.addEventListener('click', () => {
  const on = sfx.toggle();
  btnSound.textContent = `SOUND: ${on ? 'ON' : 'OFF'}`;
});

document.querySelectorAll<HTMLButtonElement>('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const game = tab.dataset.game;
    if (!isGameId(game)) return;
    boardGame = game;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    renderBoard();
    sfx.click();
  });
});

// ---------- 触屏 ----------

if (isTouch) {
  const stick = $('stick');
  const knob = $('stick-knob');
  let stickPointer: number | null = null;

  const updateStick = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    const max = 34;
    const scale = len > max ? max / len : 1;
    knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
    if (len > 12) {
      touchDir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    } else {
      touchDir = null;
    }
    applyTouchGameDir(touchDir);
  };

  stick.addEventListener('pointerdown', (e) => {
    stick.setPointerCapture(e.pointerId);
    stickPointer = e.pointerId;
    updateStick(e);
  });
  stick.addEventListener('pointermove', (e) => {
    if (stickPointer === e.pointerId) updateStick(e);
  });
  const endStick = (e: PointerEvent) => {
    if (stickPointer !== e.pointerId) return;
    stickPointer = null;
    touchDir = null;
    applyTouchGameDir(null);
    knob.style.transform = 'translate(0px, 0px)';
  };
  stick.addEventListener('pointerup', endStick);
  stick.addEventListener('pointercancel', endStick);

  $('touch-action').addEventListener('click', () => {
    if (scene === 'hall') tryInteract();
    else if (scene === 'game' && roomView?.status === 'over') net.send({ t: 'restart' });
  });
  $('touch-back').addEventListener('click', () => {
    if (!helpEl.classList.contains('hidden')) helpEl.classList.add('hidden');
    else if (!boardEl.classList.contains('hidden')) boardEl.classList.add('hidden');
    else if (scene === 'game') leaveRoom();
  });
  $('touch-emote').addEventListener('click', () => {
    net.send({ t: 'emote', emote: EMOTES[Math.floor(Math.random() * EMOTES.length)] });
    sfx.blip();
  });
}

// ---------- 主循环 ----------

let lastSentDir: Dir | null = null;
let lastSentAt = 0;
let lastFrame = performance.now();

function updateHall(dt: number, now: number) {
  const dir = currentDir();
  if (dir) {
    local.dir = dir;
    stepWalker(local, dir, dt);
  }
  if (dir !== lastSentDir || (dir !== null && now - lastSentAt > 150)) {
    net.send({ t: 'move', dir });
    lastSentDir = dir;
    lastSentAt = now;
  }

  const own = buffer.latest(local.id);
  if (own) {
    const d = Math.hypot(own.x - local.x, own.y - local.y);
    if (d > 40) {
      local.x = own.x;
      local.y = own.y;
    } else if (d > 6) {
      const k = Math.min(1, dt * 4);
      local.x += (own.x - local.x) * k;
      local.y += (own.y - local.y) * k;
    }
  }

  const cab = nearestCabinet(local.x, local.y, INTERACT_RANGE);
  const nextId = cab?.id ?? null;
  if (nextId !== targetId) {
    targetId = nextId;
    updatePromptForTarget();
  }
}

function smoothPong(prev: PongState, cur: PongState, a: number): PongState {
  if (prev.scores[0] !== cur.scores[0] || prev.scores[1] !== cur.scores[1]) return cur;
  if (prev.serve > 0 || cur.serve > 0) return cur;
  return {
    ...cur,
    ball: {
      x: prev.ball.x + (cur.ball.x - prev.ball.x) * a,
      y: prev.ball.y + (cur.ball.y - prev.ball.y) * a,
      vx: cur.ball.vx,
      vy: cur.ball.vy,
    },
    paddles: [
      prev.paddles[0] + (cur.paddles[0] - prev.paddles[0]) * a,
      prev.paddles[1] + (cur.paddles[1] - prev.paddles[1]) * a,
    ],
  };
}

function drawGame(now: number, time: number) {
  const seats: (SeatView | null)[] = roomView?.seats ?? [];
  if (gameKind === 'pong' && pongState) {
    let state = pongState;
    if (pongPrev) {
      state = smoothPong(pongPrev, pongState, Math.min(1, (now - pongRecvAt) / PONG.tickMs));
    }
    drawPong(ctx, state, seats, time);
    return;
  }
  if (gameKind === 'snake' && snakeState) {
    drawSnake(ctx, snakeState, seats, time);
    return;
  }
  if (gameKind === 'breakout' && breakoutState) {
    drawBreakout(ctx, breakoutState, seats, time);
    return;
  }
  ctx.fillStyle = '#05010b';
  ctx.fillRect(0, 0, 480, 270);
  ctx.save();
  ctx.font = '9px "Press Start 2P", monospace';
  ctx.fillStyle = 'rgba(34,231,255,.6)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('WAITING FOR PLAYERS…', 240, 135);
  ctx.restore();
}

function drawAttract(time: number) {
  drawHall(ctx, {
    me: {
      id: '__demo__',
      name: '',
      hue: 186,
      x: SPAWN.x + Math.sin(time * 0.15) * 260,
      y: SPAWN.y + Math.cos(time * 0.11) * 100,
      dir: 'down',
    },
    remote: new Map(),
    cabinets: cabinetStatus,
    targetId: null,
    time,
    showLocal: false,
  });
}

function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const time = now / 1000;

  if (scene === 'hall') {
    updateHall(dt, now);
    drawHall(ctx, {
      me: { ...local, emote: buffer.latest(local.id)?.emote ?? null },
      remote: buffer.sample(),
      cabinets: cabinetStatus,
      targetId,
      time,
    });
  } else if (scene === 'game') {
    drawGame(now, time);
  } else {
    drawAttract(time);
  }

  // 调试钩子（无头冒烟测试使用）
  (window as unknown as Record<string, unknown>).__arcadeDebug = {
    scene,
    room: roomView?.status ?? null,
    game: gameKind,
    tick: lastGameTick,
    target: targetId,
    online: onlineEl.textContent,
    emote: buffer.latest(local.id)?.emote ?? null,
    x: local.x,
    y: local.y,
  };
}

requestAnimationFrame((t) => {
  lastFrame = t;
  frame(t);
});
