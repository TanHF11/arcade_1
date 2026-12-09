import type { Dir } from '../constants';

export const BREAKOUT = {
  w: 480,
  h: 270,
  /** 单个半场宽度（左右各一块） */
  halfW: 236,
  /** 中间分隔带宽度 */
  gap: 8,
  halfOffset: [0, 244],
  cols: 5,
  rows: 4,
  brickW: 38,
  brickH: 10,
  brickGapX: 6,
  brickGapY: 6,
  brickTop: 30,
  brickSide: 11,
  paddleW: 42,
  paddleH: 6,
  paddleY: 234,
  paddleSpeed: 300,
  ballR: 3.5,
  speed: 205,
  maxSpeed: 320,
  tickHz: 30,
  tickMs: 1000 / 30,
  serveTicks: 30,
  timeLimitSec: 120,
  brickScore: 10,
  winBonus: 100,
} as const;

export interface Brick {
  x: number;
  y: number;
  alive: boolean;
}

export interface BreakoutHalf {
  /** 球拍中心 x */
  paddle: number;
  ball: { x: number; y: number; vx: number; vy: number };
  /** 剩余发球等待 tick */
  stuck: number;
  bricks: Brick[];
  cleared: number;
  lost: number;
}

export interface BreakoutState {
  halves: [BreakoutHalf, BreakoutHalf];
  ticksLeft: number;
  tick: number;
  winner: number | null;
}

type Rng = () => number;

const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v);

function createBricks(): Brick[] {
  const bricks: Brick[] = [];
  for (let r = 0; r < BREAKOUT.rows; r++) {
    for (let c = 0; c < BREAKOUT.cols; c++) {
      bricks.push({
        x: BREAKOUT.brickSide + c * (BREAKOUT.brickW + BREAKOUT.brickGapX),
        y: BREAKOUT.brickTop + r * (BREAKOUT.brickH + BREAKOUT.brickGapY),
        alive: true,
      });
    }
  }
  return bricks;
}

function createHalf(): BreakoutHalf {
  return {
    paddle: BREAKOUT.halfW / 2,
    ball: { x: BREAKOUT.halfW / 2, y: BREAKOUT.paddleY - BREAKOUT.ballR - 1, vx: 0, vy: 0 },
    stuck: BREAKOUT.serveTicks,
    bricks: createBricks(),
    cleared: 0,
    lost: 0,
  };
}

export function createBreakoutState(): BreakoutState {
  return {
    halves: [createHalf(), createHalf()],
    ticksLeft: BREAKOUT.timeLimitSec * BREAKOUT.tickHz,
    tick: 0,
    winner: null,
  };
}

function launch(half: BreakoutHalf, rng: Rng) {
  const dir = rng() < 0.5 ? -1 : 1;
  const spread = 0.28 + rng() * 0.34;
  const speed = BREAKOUT.speed;
  half.ball.vx = dir * speed * spread;
  half.ball.vy = -Math.sqrt(Math.max(1, speed * speed - half.ball.vx * half.ball.vx));
}

function hitBrick(half: BreakoutHalf) {
  const b = half.ball;
  for (const brick of half.bricks) {
    if (!brick.alive) continue;
    const cx = brick.x + BREAKOUT.brickW / 2;
    const cy = brick.y + BREAKOUT.brickH / 2;
    const dx = b.x - cx;
    const dy = b.y - cy;
    const ox = BREAKOUT.brickW / 2 + BREAKOUT.ballR - Math.abs(dx);
    const oy = BREAKOUT.brickH / 2 + BREAKOUT.ballR - Math.abs(dy);
    if (ox <= 0 || oy <= 0) continue;

    brick.alive = false;
    half.cleared++;
    if (ox < oy) {
      b.vx = -b.vx;
      b.x += dx > 0 ? ox : -ox;
    } else {
      b.vy = -b.vy;
      b.y += dy > 0 ? oy : -oy;
    }
    // 每破一块轻微加速
    const speed = Math.min(Math.hypot(b.vx, b.vy) * 1.015, BREAKOUT.maxSpeed);
    const angle = Math.atan2(b.vy, b.vx);
    b.vx = Math.cos(angle) * speed;
    b.vy = Math.sin(angle) * speed;
    return true;
  }
  return false;
}

function stepHalf(half: BreakoutHalf, dir: Dir | null, rng: Rng) {
  const dt = 1 / BREAKOUT.tickHz;
  const mv = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
  half.paddle = clamp(
    half.paddle + mv * BREAKOUT.paddleSpeed * dt,
    BREAKOUT.paddleW / 2,
    BREAKOUT.halfW - BREAKOUT.paddleW / 2,
  );

  if (half.stuck > 0) {
    half.stuck--;
    half.ball.x = half.paddle;
    half.ball.y = BREAKOUT.paddleY - BREAKOUT.ballR - 1;
    half.ball.vx = 0;
    half.ball.vy = 0;
    if (half.stuck === 0) launch(half, rng);
    return;
  }

  const b = half.ball;
  const distPerTick = Math.hypot(b.vx, b.vy) / BREAKOUT.tickHz;
  const steps = Math.max(1, Math.ceil(distPerTick / 3));
  const sub = dt / steps;

  for (let s = 0; s < steps; s++) {
    b.x += b.vx * sub;
    b.y += b.vy * sub;

    if (b.x - BREAKOUT.ballR < 0) {
      b.x = BREAKOUT.ballR;
      b.vx = Math.abs(b.vx);
    } else if (b.x + BREAKOUT.ballR > BREAKOUT.halfW) {
      b.x = BREAKOUT.halfW - BREAKOUT.ballR;
      b.vx = -Math.abs(b.vx);
    }
    if (b.y - BREAKOUT.ballR < 0) {
      b.y = BREAKOUT.ballR;
      b.vy = Math.abs(b.vy);
    }

    if (hitBrick(half)) continue;

    if (
      b.vy > 0 &&
      b.y + BREAKOUT.ballR >= BREAKOUT.paddleY &&
      b.y - BREAKOUT.ballR <= BREAKOUT.paddleY + BREAKOUT.paddleH + 4 &&
      Math.abs(b.x - half.paddle) <= BREAKOUT.paddleW / 2 + BREAKOUT.ballR
    ) {
      const rel = clamp((b.x - half.paddle) / (BREAKOUT.paddleW / 2), -1, 1);
      const speed = Math.min(Math.hypot(b.vx, b.vy) * 1.01, BREAKOUT.maxSpeed);
      b.y = BREAKOUT.paddleY - BREAKOUT.ballR - 0.1;
      b.vx = rel * speed * 0.8;
      b.vy = -Math.sqrt(Math.max(25, speed * speed - b.vx * b.vx));
    }

    if (b.y - BREAKOUT.ballR > BREAKOUT.h) {
      half.lost++;
      half.stuck = BREAKOUT.serveTicks;
      half.ball.x = half.paddle;
      half.ball.y = BREAKOUT.paddleY - BREAKOUT.ballR - 1;
      half.ball.vx = 0;
      half.ball.vy = 0;
      return;
    }
  }
}

/** 服务端权威、客户端复用的同一套规则 */
export function stepBreakout(state: BreakoutState, dirs: (Dir | null)[], rng: Rng = Math.random) {
  if (state.winner !== null) return;
  state.tick++;

  stepHalf(state.halves[0], dirs[0] ?? null, rng);
  stepHalf(state.halves[1], dirs[1] ?? null, rng);

  const total = BREAKOUT.cols * BREAKOUT.rows;
  const [c0, c1] = [state.halves[0].cleared, state.halves[1].cleared];

  if (c0 >= total || c1 >= total) {
    state.winner = c0 >= total && c1 >= total ? -1 : c0 >= total ? 0 : 1;
    return;
  }

  state.ticksLeft--;
  if (state.ticksLeft <= 0) {
    state.winner = c0 === c1 ? -1 : c0 > c1 ? 0 : 1;
  }
}

export function breakoutSeatScore(state: BreakoutState, seat: number): number {
  const half = state.halves[seat];
  if (!half) return 0;
  return half.cleared * BREAKOUT.brickScore + (state.winner === seat ? BREAKOUT.winBonus : 0);
}
