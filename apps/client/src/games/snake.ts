import { SEAT_HUES, SNAKE, type SeatView, type SnakeState } from '@arcade/shared';

const FONT = '"Press Start 2P", "Microsoft YaHei", monospace';
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h}, ${s}%, ${l}%, ${a})`;
const VW = 480;
const VH = 270;

const VEC: Record<string, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export function drawSnake(
  ctx: CanvasRenderingContext2D,
  state: SnakeState,
  seats: (SeatView | null)[],
  time: number,
) {
  const cell = SNAKE.cell;
  const fieldW = SNAKE.cols * cell;
  const fieldH = SNAKE.rows * cell;
  const ox = Math.round((VW - fieldW) / 2);
  const oy = Math.round((VH - fieldH) / 2);

  ctx.fillStyle = '#060214';
  ctx.fillRect(0, 0, VW, VH);

  // 场地
  const bg = ctx.createLinearGradient(ox, oy, ox, oy + fieldH);
  bg.addColorStop(0, '#0a0320');
  bg.addColorStop(1, '#130529');
  ctx.fillStyle = bg;
  ctx.fillRect(ox, oy, fieldW, fieldH);

  ctx.save();
  ctx.strokeStyle = 'rgba(34,231,255,.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= SNAKE.cols; x++) {
    ctx.beginPath();
    ctx.moveTo(ox + x * cell, oy);
    ctx.lineTo(ox + x * cell, oy + fieldH);
    ctx.stroke();
  }
  for (let y = 0; y <= SNAKE.rows; y++) {
    ctx.beginPath();
    ctx.moveTo(ox, oy + y * cell);
    ctx.lineTo(ox + fieldW, oy + y * cell);
    ctx.stroke();
  }
  ctx.restore();

  // 边框
  ctx.save();
  ctx.strokeStyle = hsl(186, 90, 60, 0.5);
  ctx.shadowColor = hsl(186, 90, 60, 0.5);
  ctx.shadowBlur = 12;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ox - 1.5, oy - 1.5, fieldW + 3, fieldH + 3);
  ctx.restore();

  // 食物
  for (const f of state.food) {
    const px = ox + f.x * cell + cell / 2;
    const py = oy + f.y * cell + cell / 2;
    const pulse = 1 + Math.sin(time * 6 + f.x + f.y) * 0.18;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = hsl(52, 100, 66);
    ctx.shadowColor = hsl(52, 100, 62);
    ctx.shadowBlur = 12;
    const s = (cell - 5) * pulse * 0.72;
    ctx.fillRect(-s / 2, -s / 2, s, s);
    ctx.restore();
  }

  // 蛇
  state.snakes.forEach((snake, idx) => {
    const hue = SEAT_HUES[idx % SEAT_HUES.length];
    const bodyColor = hsl(hue, 92, 58, snake.alive ? 1 : 0.22);
    const headColor = hsl(hue, 100, 72, snake.alive ? 1 : 0.3);

    for (let i = snake.cells.length - 1; i >= 1; i--) {
      const c = snake.cells[i];
      ctx.fillStyle = bodyColor;
      ctx.fillRect(ox + c.x * cell + 1, oy + c.y * cell + 1, cell - 2, cell - 2);
    }

    const head = snake.cells[0];
    if (!head) return;
    const hx = ox + head.x * cell;
    const hy = oy + head.y * cell;
    ctx.save();
    ctx.fillStyle = headColor;
    if (snake.alive) {
      ctx.shadowColor = hsl(hue, 100, 62);
      ctx.shadowBlur = 12;
    }
    ctx.fillRect(hx + 0.5, hy + 0.5, cell - 1, cell - 1);
    ctx.restore();

    if (snake.alive) {
      const d = VEC[snake.dir] ?? VEC.right;
      ctx.fillStyle = '#0a0320';
      const e1x = hx + cell / 2 + d.x * 2.2 - 2.2;
      const e1y = hy + cell / 2 + d.y * 2.2 - 2.2;
      const e2x = hx + cell / 2 + d.x * 2.2 + 0.4;
      const e2y = hy + cell / 2 + d.y * 2.2 + 0.4;
      ctx.fillRect(e1x, e1y, 1.8, 1.8);
      ctx.fillRect(e2x, e2y, 1.8, 1.8);
    }
  });

  // 剩余时间
  const total = SNAKE.timeLimitSec * SNAKE.tickHz;
  const ratio = Math.max(0, Math.min(1, state.ticksLeft / total));
  const barY = oy + fieldH + 4;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,.12)';
  ctx.fillRect(ox, barY, fieldW, 3);
  ctx.fillStyle = ratio < 0.25 ? hsl(0, 95, 62) : hsl(186, 95, 62);
  ctx.shadowColor = ratio < 0.25 ? hsl(0, 95, 62) : hsl(186, 95, 62);
  ctx.shadowBlur = 8;
  ctx.fillRect(ox, barY, fieldW * ratio, 3);
  ctx.restore();

  // 每蛇长度标签（底部，避让顶部 HUD）
  ctx.save();
  ctx.font = `6px ${FONT}`;
  ctx.textBaseline = 'middle';
  let lx = ox;
  const ly = VH - 8;
  state.snakes.forEach((snake, idx) => {
    const hue = SEAT_HUES[idx % SEAT_HUES.length];
    const text = `${seats[idx]?.name ?? `P${idx + 1}`}·${snake.cells.length}`;
    const w = ctx.measureText(text).width + 8;
    if (lx + w > ox + fieldW) return;
    ctx.fillStyle = 'rgba(6,2,20,.9)';
    ctx.fillRect(lx, ly - 5, w, 10);
    ctx.fillStyle = hsl(hue, 90, 70, snake.alive ? 0.95 : 0.4);
    ctx.fillText(text, lx + 4, ly);
    lx += w + 4;
  });
  ctx.restore();
}
