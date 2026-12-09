/**
 * 协议级冒烟测试：用两个真实 WebSocket 客户端走一遍
 * 登录 -> 大厅 -> 投币入座 -> CPU 补位 -> 倒计时 -> 对局 -> 离开
 *
 * 用法：先启动服务端，然后 `node scripts/protocol-smoke.mjs`
 */
import { WebSocket } from 'ws';

const WS_URL = process.env.WS_URL || 'ws://localhost:3001/ws';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, label) {
  if (!cond) throw new Error(`断言失败: ${label}`);
  console.log(`  ✓ ${label}`);
}

function makeClient(name) {
  const ws = new WebSocket(WS_URL);
  const msgs = [];
  const waiters = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    msgs.push(msg);
    const idx = msgs.length - 1;
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].pred(msg, idx)) {
        const { resolve, timer } = waiters[i];
        clearTimeout(timer);
        waiters.splice(i, 1);
        resolve(msg);
      }
    }
  });

  const open = new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });

  return {
    name,
    ws,
    msgs,
    open,
    barrier: () => msgs.length,
    send: (msg) => ws.send(JSON.stringify(msg)),
    latest: (type) => [...msgs].reverse().find((m) => m.t === type),
    waitFor(type, pred = () => true, timeout = 10000, after = 0) {
      const existing = msgs.slice(after).find((m) => m.t === type && pred(m));
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`[${name}] 等待 ${type} 超时（${timeout}ms）`)),
          timeout,
        );
        waiters.push({
          pred: (m, idx) => idx >= after && m.t === type && pred(m),
          resolve,
          timer,
        });
      });
    },
    close: () => ws.close(),
  };
}

async function main() {
  console.log('== 1. 登录与大厅 ==');
  const a = makeClient('ALPHA');
  await a.open;
  a.send({ t: 'hello', name: 'ALPHA' });
  const wa = await a.waitFor('welcome');
  assert(wa.name === 'ALPHA' && wa.token.length > 10, 'ALPHA 获得 welcome 与匿名 token');
  const hall = await a.waitFor('hall');
  assert(hall.snap.players.some((p) => p.name === 'ALPHA'), '大厅快照包含自己');
  assert(hall.snap.cabinets.length === 6, '快照包含 6 台机台');

  console.log('== 2. 双人入座 NEON PONG ==');
  a.send({ t: 'interact', cabinetId: 'pong-a' });
  const roomA = await a.waitFor('room');
  assert(roomA.room.cabinetId === 'pong-a', '加入 pong-a');
  assert(roomA.room.yourSeat === 0, 'ALPHA 坐在 0 号位');

  const b = makeClient('BETA');
  await b.open;
  b.send({ t: 'hello', name: 'BETA' });
  await b.waitFor('welcome');
  await b.waitFor('hall');

  const markJoin = a.barrier();
  b.send({ t: 'interact', cabinetId: 'pong-a' });
  const roomB = await b.waitFor('room', () => true, 5000, b.barrier() - 1);
  assert(roomB.room.yourSeat === 1, 'BETA 坐在 1 号位');

  console.log('== 3. 倒计时与开赛 ==');
  const markStart = a.barrier();
  const cd = await a.waitFor('countdown', () => true, 8000, markStart);
  assert(cd.sec >= 1 && cd.sec <= 3, `收到倒计时 ${cd.sec}`);
  const gameA = await a.waitFor('game', () => true, 8000, markStart);
  const gameB = await b.waitFor('game', () => true, 8000, markJoin);
  assert(gameA.game === 'pong' && Array.isArray(gameA.state.paddles), '双方收到 pong 权威状态');
  assert(gameB.tick >= 0, 'BETA 也收到对局帧');

  console.log('== 4. 输入驱动权威模拟 ==');
  const before = gameA.state.paddles[0];
  let latestPaddle = before;
  const track = setInterval(() => {
    const g = a.latest('game');
    if (g) latestPaddle = g.state.paddles[0];
  }, 20);
  a.send({ t: 'gameInput', input: 'up' });
  await sleep(450);
  a.send({ t: 'gameInput', input: null });
  clearInterval(track);
  assert(latestPaddle < before, `球拍上移 (${before.toFixed(1)} -> ${latestPaddle.toFixed(1)})`);

  console.log('== 5. 中途离开由 CPU 接管 ==');
  const markLeave = a.barrier();
  b.send({ t: 'leaveRoom' });
  await b.waitFor('leftRoom');
  const takeover = await a.waitFor(
    'room',
    (m) => m.room.seats[1] && m.room.seats[1].bot === true,
    4000,
    markLeave,
  );
  assert(takeover.room.seats[1].name.startsWith('CPU'), 'BETA 的座位被 CPU 接管');

  a.send({ t: 'leaveRoom' });
  await a.waitFor('leftRoom');
  const hallBack = await a.waitFor('hall', () => true, 4000, a.barrier() - 1);
  assert(hallBack.snap.players.some((p) => p.name === 'ALPHA'), '离开机台后回到大厅');

  console.log('== 6. BYTE SNAKE 三人机补位 ==');
  const markSnake = a.barrier();
  a.send({ t: 'interact', cabinetId: 'snake-a' });
  const snakeRoom = await a.waitFor('room', () => true, 5000, markSnake);
  assert(snakeRoom.room.game === 'snake' && snakeRoom.room.capacity === 4, '进入 4 人贪吃蛇机台');
  await a.waitFor('countdown', () => true, 8000, markSnake);
  const snakes = await a.waitFor('game', (m) => m.game === 'snake', 8000, markSnake);
  assert(snakes.state.snakes.length === 4, '开局时 4 条蛇在场');
  assert(snakes.state.snakes.filter((s) => s.alive).length >= 1, '存在存活的蛇');
  a.send({ t: 'gameInput', input: 'up' });
  await sleep(400);
  const snakeTick = a.latest('game');
  assert(snakeTick.tick > snakes.tick, '贪吃蛇 tick 持续推进');
  a.send({ t: 'leaveRoom' });
  await a.waitFor('leftRoom');

  console.log('== 7. PING / PONG ==');
  const markPing = a.barrier();
  const pingAt = Date.now();
  a.send({ t: 'ping', at: pingAt });
  const pong = await a.waitFor('pong', () => true, 4000, markPing);
  assert(pong.at === pingAt, 'ping 回显时间戳');
  assert(Date.now() - pingAt < 1000, 'RTT 在合理范围');

  console.log('== 8. PIXEL BREAKOUT 1v1 ==');
  const markBr = a.barrier();
  a.send({ t: 'interact', cabinetId: 'breakout-a' });
  const brRoom = await a.waitFor('room', () => true, 5000, markBr);
  assert(brRoom.room.game === 'breakout' && brRoom.room.capacity === 2, '进入 1v1 打砖块机台');
  await a.waitFor('countdown', () => true, 8000, markBr);
  const brGame = await a.waitFor('game', (m) => m.game === 'breakout', 8000, markBr);
  assert(brGame.state.halves.length === 2, '对局包含左右两个半场');
  assert(brGame.state.halves[0].bricks.length === 20, '每个半场 20 块砖');
  const paddleBefore = brGame.state.halves[0].paddle;
  a.send({ t: 'gameInput', input: 'left' });
  await sleep(400);
  a.send({ t: 'gameInput', input: null });
  const brLatest = a.latest('game');
  assert(brLatest.state.halves[0].paddle < paddleBefore, '打砖块球拍向左移动');
  assert(brLatest.tick > brGame.tick, '打砖块 tick 持续推进');
  a.send({ t: 'leaveRoom' });
  await a.waitFor('leftRoom');

  console.log('== 9. 断线 30 秒保留座位 ==');
  const r = makeClient('RECONNECT');
  await r.open;
  r.send({ t: 'hello', name: 'RECONNECT' });
  const welcomeR = await r.waitFor('welcome');
  const reconnectToken = welcomeR.token;

  const markRejoin = r.barrier();
  r.send({ t: 'interact', cabinetId: 'pong-b' });
  const roomR = await r.waitFor('room', () => true, 5000, markRejoin);
  assert(roomR.room.yourSeat === 0, '重连测试玩家入座 0 号位');
  await r.waitFor('countdown', () => true, 8000, markRejoin);
  await r.waitFor('game', () => true, 8000, markRejoin);

  // 模拟网络断开（不走 leaveRoom）
  r.ws.terminate();
  await sleep(200);

  const r2 = makeClient('RECONNECT');
  await r2.open;
  const markHello = r2.barrier();
  r2.send({ t: 'hello', name: 'RECONNECT', token: reconnectToken });
  const welcome2 = await r2.waitFor('welcome', () => true, 6000, markHello);
  assert(!!welcome2.room, '重连 welcome 带回原房间');
  assert(welcome2.room.yourSeat === 0, '重连恢复原座位');
  assert(welcome2.room.seats[0] && welcome2.room.seats[0].away !== true, '座位回到在线状态');
  assert(welcome2.room.status === 'playing', '对局在断线期间继续');
  const resumeGame = await r2.waitFor('game', () => true, 6000, markHello);
  assert(resumeGame.tick > 0, '重连后收到进行中的对局快照');

  const resumeTick = resumeGame.tick;
  r2.send({ t: 'gameInput', input: 'up' });
  await sleep(350);
  const afterResume = r2.latest('game');
  assert(afterResume.tick > resumeTick, '重连后 tick 继续推进');
  r2.send({ t: 'leaveRoom' });
  await r2.waitFor('leftRoom');
  r2.close();

  console.log('== 10. 排行榜接口 ==');
  const markLb = a.barrier();
  a.send({ t: 'leaderboard', game: 'snake' });
  const lb = await a.waitFor('leaderboard', () => true, 4000, markLb);
  assert(Array.isArray(lb.entries), '排行榜返回数组');
  a.close();
  b.close();
  console.log('\n全部通过 ✅');
  process.exit(0);
}

main().catch((err) => {
  console.error('\n测试失败 ❌');
  console.error(err);
  process.exit(1);
});
