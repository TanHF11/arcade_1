import { CABINETS, PLAYER_RADIUS, PLAYER_SPEED, WALL, WORLD, type Dir } from './constants';

export interface Walker {
  x: number;
  y: number;
}

export const DIR_VEC: Record<Dir, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

function circleHitsRect(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number) {
  const nx = Math.max(rx, Math.min(cx, rx + rw));
  const ny = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

function blocked(x: number, y: number) {
  for (const c of CABINETS) {
    if (circleHitsRect(x, y, PLAYER_RADIUS, c.x, c.y, c.w, c.h)) return true;
  }
  return false;
}

/** 大厅移动：服务端权威，客户端用同一函数做预测 */
export function stepWalker(w: Walker, dir: Dir | null, dt: number) {
  if (!dir) return;
  const v = DIR_VEC[dir];
  const dist = PLAYER_SPEED * dt;

  const nx = w.x + v.x * dist;
  if (!blocked(nx, w.y)) {
    w.x = clamp(nx, WALL + PLAYER_RADIUS, WORLD.w - WALL - PLAYER_RADIUS);
  }
  const ny = w.y + v.y * dist;
  if (!blocked(w.x, ny)) {
    w.y = clamp(ny, WALL + PLAYER_RADIUS, WORLD.h - WALL - PLAYER_RADIUS);
  }
}

export function clamp(v: number, min: number, max: number) {
  return v < min ? min : v > max ? max : v;
}

export function distance(ax: number, ay: number, bx: number, by: number) {
  return Math.hypot(ax - bx, ay - by);
}

export function nearestCabinet(x: number, y: number, range: number) {
  let best: (typeof CABINETS)[number] | null = null;
  let bestD = range;
  for (const c of CABINETS) {
    const d = distance(x, y, c.x + c.w / 2, c.y + c.h / 2);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}
