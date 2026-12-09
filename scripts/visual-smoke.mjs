/**
 * 无头浏览器视觉/交互冒烟测试：
 * 启动本机 Chrome headless，真实点击「投币进入」，用键盘走进机台、开局、截图。
 *
 * 前置：服务端已在 3001 端口运行，且已 `npm run build`。
 * 用法：node scripts/visual-smoke.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';

const CHROME =
  process.env.CHROME ||
  'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9334;
const PAGE_URL = process.env.PAGE_URL || 'http://localhost:3001';
const OUT_DIR = process.env.OUT_DIR || path.join(process.cwd(), '.preview');

fs.mkdirSync(OUT_DIR, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'arcade-cdp-'));

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--mute-audio',
    '--force-device-scale-factor=1',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--window-size=1280,720',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const errors = [];

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }

  open() {
    return new Promise((resolve, reject) => {
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.id) {
          const pending = this.pending.get(msg.id);
          if (!pending) return;
          this.pending.delete(msg.id);
          if (msg.error) pending.reject(new Error(msg.error.message));
          else pending.resolve(msg.result);
          return;
        }
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
      });
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
}

async function waitForChrome() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return;
    } catch {
      /* 还没起来 */
    }
    await delay(200);
  }
  throw new Error('Chrome CDP 未就绪');
}

function assert(cond, label) {
  if (!cond) throw new Error(`断言失败: ${label}`);
  console.log(`  ✓ ${label}`);
}

async function main() {
  await waitForChrome();

  const targetRes = await fetch(
    `http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(PAGE_URL)}`,
    { method: 'PUT' },
  );
  const target = await targetRes.json();

  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Page.bringToFront');

  cdp.on('Runtime.exceptionThrown', (e) => {
    errors.push(e.exceptionDetails?.exception?.description ?? e.exceptionDetails?.text ?? 'exception');
  });
  cdp.on('Log.entryAdded', (e) => {
    if (e.entry.level === 'error') errors.push(e.entry.text);
  });

  const evaluate = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    }
    return r.result?.value;
  };

  const waitFor = async (label, expr, timeout = 10000) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await evaluate(expr)) return;
      await delay(120);
    }
    throw new Error(`等待超时: ${label}`);
  };

  const shot = async (name) => {
    const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(OUT_DIR, `${name}.png`);
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    console.log(`  📸 ${file}`);
  };

  const key = async (keyName, code, vk, holdMs = 40) => {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: keyName,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    });
    await delay(holdMs);
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: keyName,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    });
  };

  // 1. 加载与进入
  await waitFor('页面加载', `document.readyState === 'complete'`);
  await evaluate(`document.fonts.ready.then(() => true)`);
  await shot('01-menu');

  await evaluate(`
    document.getElementById('name-input').value = '夜猫';
    document.getElementById('btn-enter').click();
  `);
  await waitFor('进入大厅', `!document.getElementById('hud').classList.contains('hidden')`);
  await delay(800);
  const dbg1 = await evaluate('window.__arcadeDebug');
  assert(dbg1.scene === 'hall', '点击投币后进入大厅');
  await shot('02-hall');

  // 2. 走到 NEON PONG 机台
  await key('ArrowLeft', 'ArrowLeft', 37, 800);
  await key('ArrowUp', 'ArrowUp', 38, 500);
  await delay(400);
  const dbg2 = await evaluate('window.__arcadeDebug');
  assert(dbg2.target === 'pong-a', `临近机台触发交互目标 (${dbg2.target})`);
  assert(
    !(await evaluate(`document.getElementById('prompt').classList.contains('hidden')`)),
    '底部出现「按 E 投币」提示',
  );
  await shot('03-near-cabinet');

  // 3. 投币进入房间
  await key('e', 'KeyE', 69, 60);
  await waitFor('进入房间', `window.__arcadeDebug.scene === 'game'`);
  await waitFor('CPU 补位', `document.getElementById('room-hud').textContent.includes('CPU')`, 8000);
  const layout = await evaluate(`(() => {
    const box = (id) => {
      const e = document.getElementById(id);
      if (!e) return null;
      const b = e.getBoundingClientRect();
      return { display: getComputedStyle(e).display, left: Math.round(b.left), top: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), text: e.innerText.replace(/\\s+/g, ' ').slice(0, 100) };
    };
    return { hud: box('hud'), room: box('room-hud') };
  })()`);
  console.log('  layout:', JSON.stringify(layout));
  await shot('04-room-waiting');

  // 4. 开局
  await waitFor('对局开始', `window.__arcadeDebug.room === 'playing'`, 8000);
  await delay(600);
  const dbg3 = await evaluate('window.__arcadeDebug');
  assert(dbg3.game === 'pong', '开局游戏为 NEON PONG');
  assert(dbg3.tick > 0, `服务端 tick 推进中 (tick=${dbg3.tick})`);
  await waitFor('PING 显示', `/PING \\d+ms/.test(document.getElementById('ping').textContent)`, 8000);
  const pingText = await evaluate(`document.getElementById('ping').textContent`);
  assert(/PING \d+ms/.test(pingText), `HUD 显示延迟 (${pingText})`);
  await shot('05-pong-playing');

  // 5. 操作球拍
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key: 'ArrowUp',
    code: 'ArrowUp',
    windowsVirtualKeyCode: 38,
    nativeVirtualKeyCode: 38,
  });
  await delay(500);
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'ArrowUp',
    code: 'ArrowUp',
    windowsVirtualKeyCode: 38,
    nativeVirtualKeyCode: 38,
  });
  await shot('06-pong-input');

  // 6. 离开并查看排行榜
  await key('Escape', 'Escape', 27, 40);
  await waitFor('返回大厅', `window.__arcadeDebug.scene === 'hall'`);
  await delay(400);
  await key('l', 'KeyL', 76, 40);
  await waitFor('排行榜打开', `!document.getElementById('board').classList.contains('hidden')`);
  await delay(500);
  await shot('07-leaderboard');
  await key('Escape', 'Escape', 27, 40);

  // 7. 表情
  await key('3', 'Digit3', 51, 40);
  await waitFor('本地表情出现', `window.__arcadeDebug.emote === '♪'`, 3000);
  const emoteNow = await evaluate('window.__arcadeDebug.emote');
  assert(emoteNow === '♪', '按 3 显示 ♪ 表情气泡');
  await shot('08-emote');
  await waitFor('表情自动消失', `window.__arcadeDebug.emote === null`, 6000);

  // 8. 走到 BYTE SNAKE 并开局
  await key('ArrowDown', 'ArrowDown', 40, 600);
  await delay(300);
  let dbg4 = await evaluate('window.__arcadeDebug');
  if (dbg4.target !== 'snake-a') {
    const dx = 414 - dbg4.x;
    if (Math.abs(dx) > 16) {
      const ms = Math.min(500, (Math.abs(dx) / 185) * 1000);
      if (dx > 0) await key('ArrowRight', 'ArrowRight', 39, ms);
      else await key('ArrowLeft', 'ArrowLeft', 37, ms);
    }
    await delay(250);
    dbg4 = await evaluate('window.__arcadeDebug');
  }
  assert(dbg4.target === 'snake-a', `走到贪吃蛇机台 (${dbg4.target})`);
  await key('e', 'KeyE', 69, 60);
  await waitFor(
    '贪吃蛇开局',
    `window.__arcadeDebug.game === 'snake' && window.__arcadeDebug.tick > 0`,
    14000,
  );
  await delay(600);
  const dbg5 = await evaluate('window.__arcadeDebug');
  assert(dbg5.room === 'playing', '贪吃蛇对局进行中');
  await shot('09-snake-playing');

  await key('ArrowUp', 'ArrowUp', 38, 200);
  await delay(400);
  await shot('10-snake-input');

  // 9. 离开贪吃蛇，走到 PIXEL BREAKOUT
  await key('Escape', 'Escape', 27, 40);
  await waitFor('返回大厅', `window.__arcadeDebug.scene === 'hall'`);
  await delay(300);
  await key('ArrowRight', 'ArrowRight', 39, 900);
  await key('ArrowUp', 'ArrowUp', 38, 500);
  await delay(300);
  let dbg6 = await evaluate('window.__arcadeDebug');
  if (dbg6.target !== 'breakout-a') {
    const dx = 560 - dbg6.x;
    if (Math.abs(dx) > 16) {
      const ms = Math.min(500, (Math.abs(dx) / 185) * 1000);
      if (dx > 0) await key('ArrowRight', 'ArrowRight', 39, ms);
      else await key('ArrowLeft', 'ArrowLeft', 37, ms);
    }
    await delay(250);
    dbg6 = await evaluate('window.__arcadeDebug');
  }
  assert(dbg6.target === 'breakout-a', `走到打砖块机台 (${dbg6.target})`);
  await key('e', 'KeyE', 69, 60);
  await waitFor(
    '打砖块开局',
    `window.__arcadeDebug.game === 'breakout' && window.__arcadeDebug.tick > 0`,
    16000,
  );
  await delay(600);
  const dbg7 = await evaluate('window.__arcadeDebug');
  assert(dbg7.room === 'playing', '打砖块对局进行中');
  await shot('11-breakout');

  await key('ArrowLeft', 'ArrowLeft', 37, 400);
  await delay(300);
  await shot('12-breakout-input');

  assert(errors.length === 0, `无前端运行时错误${errors.length ? ': ' + errors.join(' | ') : ''}`);

  cdp.ws.close();
  console.log('\n视觉冒烟测试通过 ✅');
}

main()
  .catch((err) => {
    console.error('\n视觉冒烟测试失败 ❌');
    console.error(err);
    if (errors.length) console.error('页面错误:', errors);
    process.exitCode = 1;
  })
  .finally(async () => {
    chrome.kill();
    await delay(600);
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch {
      /* 临时目录稍后自行清理 */
    }
    process.exit(process.exitCode ?? 0);
  });
