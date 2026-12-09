/**
 * 完整一局 PONG 测试：两个真人把球拍停在顶部，快速送分直到一方先到 7 分，
 * 验证 gameOver、结算数据与排行榜写入。
 *
 * 用法：先启动服务端，然后 `node scripts/pong-full-match.mjs`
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
    open,
    barrier: () => msgs.length,
    send: (m) => ws.send(JSON.stringify(m)),
    latest: (t) => [...msgs].reverse().find((m) => m.t === t),
    waitFor(type, pred = () => true, timeout = 15000, after = 0) {
      const exist = msgs.slice(after).find((m) => m.t === type && pred(m));
      if (exist) return Promise.resolve(exist);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`[${name}] 等待 ${type} 超时`)), timeout);
        waiters.push({ pred: (m, i) => i >= after && m.t === type && pred(m), resolve, timer });
      });
    },
    close: () => ws.close(),
  };
}

async function main() {
  const a = makeClient('SPEED-A');
  const b = makeClient('SPEED-B');
  await Promise.all([a.open, b.open]);

  a.send({ t: 'hello', name: 'SPEED-A' });
  b.send({ t: 'hello', name: 'SPEED-B' });
  await Promise.all([a.waitFor('welcome'), b.waitFor('welcome')]);
  await Promise.all([a.waitFor('hall'), b.waitFor('hall')]);

  const mark = a.barrier();
  a.send({ t: 'interact', cabinetId: 'pong-b' });
  await a.waitFor('room');
  const markB = b.barrier();
  b.send({ t: 'interact', cabinetId: 'pong-b' });
  await b.waitFor('room', (m) => m.room.yourSeat === 1, 5000, markB);

  const start = Date.now();
  await a.waitFor('game', () => true, 12000, mark);
  console.log('  对局开始，双方把球拍停在顶部…');

  // 两侧都停在上方，球基本都会漏过去
  const stopper = setInterval(() => {
    a.send({ t: 'gameInput', input: 'up' });
    b.send({ t: 'gameInput', input: 'up' });
  }, 80);

  let lastScores = [0, 0];
  const scoreWatch = setInterval(() => {
    const g = a.latest('game');
    if (!g) return;
    const s = g.state.scores;
    if (s[0] !== lastScores[0] || s[1] !== lastScores[1]) {
      lastScores = [...s];
      console.log(`    比分 ${s[0]} : ${s[1]}`);
    }
  }, 100);

  const over = await a.waitFor('gameOver', () => true, 120000);
  clearInterval(stopper);
  clearInterval(scoreWatch);

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  assert(over.result.game === 'pong', '收到 pong 结算');
  assert(over.result.winner === 0 || over.result.winner === 1, '决出胜者');
  assert(over.result.seats[over.result.winner].score >= 7, '胜者达到 7 分');
  assert(over.result.seats.every((s) => typeof s.name === 'string'), '结算包含所有玩家');
  assert(over.result.leaderboard.length > 0, '结算携带排行榜');
  assert(
    over.result.leaderboard.some((e) => e.name === 'SPEED-A' || e.name === 'SPEED-B'),
    '最高分已写入排行榜',
  );
  console.log(`  用时 ${elapsed}s，最终比分 ${over.result.seats[0].score} : ${over.result.seats[1].score}`);

  // 房间应进入 over 状态
  const roomOver = await a.waitFor('room', (m) => m.room.status === 'over', 5000);
  assert(roomOver.room.status === 'over', '对局结束进入结算状态');

  // 排行榜接口应能读到本局成绩
  const lbMark = a.barrier();
  a.send({ t: 'leaderboard', game: 'pong' });
  const lb = await a.waitFor('leaderboard', () => true, 5000, lbMark);
  assert(lb.entries.length > 0, '排行榜接口返回成绩');

  a.close();
  b.close();
  console.log('\n完整对局测试通过 ✅');
  process.exit(0);
}

main().catch((err) => {
  console.error('\n完整对局测试失败 ❌');
  console.error(err);
  process.exit(1);
});
