import type { Dir } from '../constants';

export const SNAKE = {
  cols: 36,
  rows: 20,
  /** 每格在游戏画布上的像素尺寸 */
  cell: 11,
  tickHz: 10,
  tickMs: 100,
  timeLimitSec: 90,
  maxFood: 3,
} as const;

export type SnakeDir = Exclude<Dir, never>;

export interface SnakeBody {
  cells: { x: number; y: number }[];
  dir: SnakeDir;
  alive: boolean;
  grow: number;
  score: number;
}

export interface SnakeState {
  snakes: SnakeBody[];
  food: { x: number; y: number }[];
  ticksLeft: number;
  /** null = 进行中，-1 = 平局 */
  winner: number | null;
}

const VEC: Record<SnakeDir, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE: Record<SnakeDir, SnakeDir> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

const SPAWNS: { x: number; y: number; dir: SnakeDir }[] = [
  { x: 6, y: 5, dir: 'right' },
  { x: SNAKE.cols - 7, y: SNAKE.rows - 6, dir: 'left' },
  { x: 6, y: SNAKE.rows - 6, dir: 'right' },
  { x: SNAKE.cols - 7, y: 5, dir: 'left' },
];

type Rng = () => number;

function emptyCell(state: Pick<SnakeState, 'snakes' | 'food'>, rng: Rng) {
  const taken = new Set<string>();
  for (const s of state.snakes) for (const c of s.cells) taken.add(`${c.x},${c.y}`);
  for (const f of state.food) taken.add(`${f.x},${f.y}`);
  for (let i = 0; i < 300; i++) {
    const x = Math.floor(rng() * SNAKE.cols);
    const y = Math.floor(rng() * SNAKE.rows);
    if (!taken.has(`${x},${y}`)) return { x, y };
  }
  return null;
}

function refillFood(state: SnakeState, rng: Rng) {
  while (state.food.length < SNAKE.maxFood) {
    const cell = emptyCell(state, rng);
    if (!cell) break;
    state.food.push(cell);
  }
}

export function createSnakeState(count: number, rng: Rng = Math.random): SnakeState {
  const state: SnakeState = { snakes: [], food: [], ticksLeft: SNAKE.timeLimitSec * SNAKE.tickHz, winner: null };
  const n = Math.max(1, Math.min(4, count));
  for (let i = 0; i < n; i++) {
    const spawn = SPAWNS[i];
    const back = VEC[OPPOSITE[spawn.dir]];
    const cells = [0, 1, 2].map((k) => ({
      x: spawn.x + back.x * k,
      y: spawn.y + back.y * k,
    }));
    state.snakes.push({ cells, dir: spawn.dir, alive: true, grow: 0, score: 0 });
  }
  refillFood(state, rng);
  return state;
}

/** 服务端权威、客户端复用的同一套规则 */
export function stepSnake(state: SnakeState, inputs: (Dir | null)[], rng: Rng = Math.random) {
  if (state.winner !== null) return;

  state.snakes.forEach((s, i) => {
    const want = inputs[i];
    if (want && s.alive && want !== OPPOSITE[s.dir]) s.dir = want;
  });

  const occupied = new Set<string>();
  for (const s of state.snakes) {
    if (!s.alive) continue;
    for (const c of s.cells) occupied.add(`${c.x},${c.y}`);
  }

  const heads: ({ x: number; y: number } | null)[] = state.snakes.map((s) => {
    if (!s.alive) return null;
    const v = VEC[s.dir];
    return { x: s.cells[0].x + v.x, y: s.cells[0].y + v.y };
  });

  const dead: boolean[] = state.snakes.map((s, i) => {
    if (!s.alive) return false;
    const h = heads[i]!;
    if (h.x < 0 || h.y < 0 || h.x >= SNAKE.cols || h.y >= SNAKE.rows) return true;
    return occupied.has(`${h.x},${h.y}`);
  });

  // 对撞：同一格的新蛇头全部死亡
  for (let i = 0; i < heads.length; i++) {
    if (!heads[i] || dead[i] || !state.snakes[i].alive) continue;
    for (let j = i + 1; j < heads.length; j++) {
      if (!heads[j] || !state.snakes[j].alive) continue;
      if (heads[i]!.x === heads[j]!.x && heads[i]!.y === heads[j]!.y) {
        dead[i] = true;
        dead[j] = true;
      }
    }
  }

  state.snakes.forEach((s, i) => {
    if (dead[i]) s.alive = false;
  });

  state.snakes.forEach((s, i) => {
    if (!s.alive || dead[i] || !heads[i]) return;
    const head = heads[i]!;
    s.cells.unshift(head);
    const foodIdx = state.food.findIndex((f) => f.x === head.x && f.y === head.y);
    if (foodIdx >= 0) {
      state.food.splice(foodIdx, 1);
      s.grow += 2;
      s.score += 10;
    }
    if (s.grow > 0) s.grow--;
    else s.cells.pop();
  });

  refillFood(state, rng);
  state.ticksLeft--;

  const alive = state.snakes.filter((s) => s.alive);
  if (alive.length <= 1) {
    const idx = state.snakes.findIndex((s) => s.alive);
    state.winner = idx >= 0 ? idx : -1;
  } else if (state.ticksLeft <= 0) {
    let best = 0;
    let tie = false;
    for (let i = 1; i < state.snakes.length; i++) {
      if (state.snakes[i].cells.length > state.snakes[best].cells.length) {
        best = i;
        tie = false;
      } else if (state.snakes[i].cells.length === state.snakes[best].cells.length) {
        tie = true;
      }
    }
    state.winner = tie ? -1 : best;
  }
}
