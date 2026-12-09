import {
  BREAKOUT,
  PONG,
  SNAKE,
  type BreakoutState,
  type Dir,
  type PongState,
  type SnakeState,
} from '@arcade/shared';

const VEC: Record<Dir, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE: Record<Dir, Dir> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

export function botBreakoutDir(st: BreakoutState, seat: number): Dir | null {
  const half = st.halves[seat];
  if (!half) return null;
  if (half.stuck > 0) {
    const center = BREAKOUT.halfW / 2;
    const diff = center - half.paddle;
    if (Math.abs(diff) < 6) return null;
    return diff > 0 ? 'right' : 'left';
  }
  const error =
    Math.sin(st.tick * 0.06 + seat * 1.7) * 16 + Math.sin(st.tick * 0.23 + seat * 2.3) * 12;
  const target = half.ball.x + error;
  const diff = target - half.paddle;
  if (Math.abs(diff) < 5) return null;
  return diff > 0 ? 'right' : 'left';
}

export function botPongDir(st: PongState, seat: number): Dir | null {
  const paddle = st.paddles[seat] ?? st.paddles[0];
  let target = PONG.h / 2;
  if (st.serve <= 0) {
    const ball = st.ball;
    const toward = seat === 0 ? ball.vx < 0 : ball.vx > 0;
    if (toward) target = ball.y + Math.sin(st.tick * 0.07 + seat * 2.1) * 18;
    else target = PONG.h / 2 + Math.sin(st.tick * 0.02 + seat) * 28;
  }
  const diff = target - paddle;
  if (Math.abs(diff) < 7) return null;
  return diff > 0 ? 'down' : 'up';
}

export function botSnakeDir(st: SnakeState, seat: number): Dir | null {
  const snake = st.snakes[seat];
  if (!snake || !snake.alive) return null;
  const head = snake.cells[0];

  const occupied = new Set<string>();
  for (const s of st.snakes) {
    if (!s.alive) continue;
    s.cells.forEach((c, ci) => {
      if (ci === s.cells.length - 1) return;
      occupied.add(`${c.x},${c.y}`);
    });
  }

  const options = (['up', 'down', 'left', 'right'] as Dir[]).filter((d) => d !== OPPOSITE[snake.dir]);
  let best: Dir | null = null;
  let bestScore = -Infinity;

  for (const d of options) {
    const v = VEC[d];
    const nx = head.x + v.x;
    const ny = head.y + v.y;
    if (nx < 0 || ny < 0 || nx >= SNAKE.cols || ny >= SNAKE.rows) continue;
    if (occupied.has(`${nx},${ny}`)) continue;
    let dist = 999;
    for (const f of st.food) dist = Math.min(dist, Math.abs(f.x - nx) + Math.abs(f.y - ny));
    const score = -dist + Math.random() * 2;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}
