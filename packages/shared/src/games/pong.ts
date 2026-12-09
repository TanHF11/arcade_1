import type { Dir } from '../constants';

export const PONG = {
  w: 480,
  h: 270,
  paddleW: 8,
  paddleH: 48,
  inset: 18,
  ballR: 5,
  winScore: 7,
  paddleSpeed: 300,
  baseSpeed: 250,
  maxSpeed: 620,
  tickHz: 30,
  tickMs: 1000 / 30,
} as const;

export interface PongState {
  ball: { x: number; y: number; vx: number; vy: number };
  paddles: [number, number];
  scores: [number, number];
  /** 剩余发球等待 tick，>0 时球停在中心 */
  serve: number;
  winner: number | null;
  tick: number;
}

const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v);

function serve(state: PongState) {
  state.ball.x = PONG.w / 2;
  state.ball.y = PONG.h / 2;
  const dir = Math.random() < 0.5 ? -1 : 1;
  const angle = (Math.random() * 0.6 - 0.3) * Math.PI;
  state.ball.vx = Math.cos(angle) * PONG.baseSpeed * dir;
  state.ball.vy = Math.sin(angle) * PONG.baseSpeed;
}

export function createPongState(): PongState {
  const state: PongState = {
    ball: { x: PONG.w / 2, y: PONG.h / 2, vx: 0, vy: 0 },
    paddles: [PONG.h / 2, PONG.h / 2],
    scores: [0, 0],
    serve: 24,
    winner: null,
    tick: 0,
  };
  return state;
}

/** 服务端权威、客户端复用的同一套物理 */
export function stepPong(state: PongState, dirs: (Dir | null)[]) {
  const dt = 1 / PONG.tickHz;
  state.tick++;

  for (let i = 0; i < 2; i++) {
    const d = dirs[i];
    const mv = d === 'up' ? -1 : d === 'down' ? 1 : 0;
    state.paddles[i] = clamp(
      state.paddles[i] + mv * PONG.paddleSpeed * dt,
      PONG.paddleH / 2,
      PONG.h - PONG.paddleH / 2,
    );
  }

  if (state.winner !== null) return;

  if (state.serve > 0) {
    state.serve--;
    if (state.serve === 0) serve(state);
    return;
  }

  const b = state.ball;
  b.x += b.vx * dt;
  b.y += b.vy * dt;

  if (b.y - PONG.ballR < 0) {
    b.y = PONG.ballR;
    b.vy = Math.abs(b.vy);
  } else if (b.y + PONG.ballR > PONG.h) {
    b.y = PONG.h - PONG.ballR;
    b.vy = -Math.abs(b.vy);
  }

  // 左板
  if (
    b.vx < 0 &&
    b.x - PONG.ballR <= PONG.inset + PONG.paddleW &&
    b.x + PONG.ballR >= PONG.inset &&
    Math.abs(b.y - state.paddles[0]) <= PONG.paddleH / 2 + PONG.ballR
  ) {
    const rel = clamp((b.y - state.paddles[0]) / (PONG.paddleH / 2), -1, 1);
    const speed = Math.min(Math.hypot(b.vx, b.vy) * 1.07, PONG.maxSpeed);
    const angle = rel * 0.9;
    b.x = PONG.inset + PONG.paddleW + PONG.ballR;
    b.vx = Math.cos(angle) * speed;
    b.vy = Math.sin(angle) * speed;
  }

  // 右板
  const rx = PONG.w - PONG.inset - PONG.paddleW;
  if (
    b.vx > 0 &&
    b.x + PONG.ballR >= rx &&
    b.x - PONG.ballR <= PONG.w - PONG.inset &&
    Math.abs(b.y - state.paddles[1]) <= PONG.paddleH / 2 + PONG.ballR
  ) {
    const rel = clamp((b.y - state.paddles[1]) / (PONG.paddleH / 2), -1, 1);
    const speed = Math.min(Math.hypot(b.vx, b.vy) * 1.07, PONG.maxSpeed);
    const angle = rel * 0.9;
    b.x = rx - PONG.ballR;
    b.vx = -Math.cos(angle) * speed;
    b.vy = Math.sin(angle) * speed;
  }

  if (b.x < -PONG.ballR * 4) {
    state.scores[1]++;
    state.serve = 24;
    state.ball.vx = 0;
    state.ball.vy = 0;
    state.ball.x = PONG.w / 2;
    state.ball.y = PONG.h / 2;
  } else if (b.x > PONG.w + PONG.ballR * 4) {
    state.scores[0]++;
    state.serve = 24;
    state.ball.vx = 0;
    state.ball.vy = 0;
    state.ball.x = PONG.w / 2;
    state.ball.y = PONG.h / 2;
  }

  if (state.scores[0] >= PONG.winScore) state.winner = 0;
  else if (state.scores[1] >= PONG.winScore) state.winner = 1;
}
