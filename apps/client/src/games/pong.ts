import { PONG, SEAT_HUES, type PongState, type SeatView } from '@arcade/shared';

const FONT = '"Press Start 2P", "Microsoft YaHei", monospace';
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h}, ${s}%, ${l}%, ${a})`;

const trail: { x: number; y: number }[] = [];

export function drawPong(
  ctx: CanvasRenderingContext2D,
  state: PongState,
  seats: (SeatView | null)[],
  time: number,
) {
  const { w, h } = PONG;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0a0320');
  bg.addColorStop(0.55, '#110427');
  bg.addColorStop(1, '#1a0633');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 场地网格
  ctx.save();
  ctx.strokeStyle = 'rgba(34,231,255,.055)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.restore();

  // 中线
  ctx.save();
  ctx.setLineDash([4, 6]);
  ctx.strokeStyle = 'rgba(255,255,255,.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(w / 2, 6);
  ctx.lineTo(w / 2, h - 6);
  ctx.stroke();
  ctx.restore();

  // 比分
  ctx.save();
  ctx.font = `30px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = hsl(SEAT_HUES[0], 95, 68);
  ctx.shadowColor = hsl(SEAT_HUES[0], 95, 60);
  ctx.shadowBlur = 18;
  ctx.fillText(String(state.scores[0]), w / 2 - 58, 36);
  ctx.fillStyle = hsl(SEAT_HUES[1], 95, 68);
  ctx.shadowColor = hsl(SEAT_HUES[1], 95, 60);
  ctx.fillText(String(state.scores[1]), w / 2 + 58, 36);
  ctx.restore();

  // 玩家名（放在场地底部，避让顶部 HUD）
  const names = [seats[0]?.name ?? 'PLAYER 1', seats[1]?.name ?? 'PLAYER 2'];
  ctx.save();
  ctx.font = `6px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = hsl(SEAT_HUES[0], 90, 75, 0.85);
  ctx.fillText(names[0], PONG.inset, h - 13);
  ctx.textAlign = 'right';
  ctx.fillStyle = hsl(SEAT_HUES[1], 90, 75, 0.85);
  ctx.fillText(names[1], w - PONG.inset, h - 13);
  ctx.restore();

  const drawPaddle = (idx: 0 | 1) => {
    const x = idx === 0 ? PONG.inset : w - PONG.inset - PONG.paddleW;
    const y = state.paddles[idx] - PONG.paddleH / 2;
    const hue = SEAT_HUES[idx];
    ctx.save();
    ctx.fillStyle = hsl(hue, 95, 66);
    ctx.shadowColor = hsl(hue, 95, 62);
    ctx.shadowBlur = 16;
    ctx.fillRect(x, y, PONG.paddleW, PONG.paddleH);
    ctx.fillStyle = hsl(hue, 100, 88, 0.7);
    ctx.fillRect(x + 1, y + 4, PONG.paddleW - 2, PONG.paddleH - 8);
    ctx.restore();
  };
  drawPaddle(0);
  drawPaddle(1);

  // 球 + 拖尾
  const active = state.serve <= 0;
  if (active) {
    trail.push({ x: state.ball.x, y: state.ball.y });
    if (trail.length > 12) trail.shift();
  } else {
    trail.length = 0;
  }
  ctx.save();
  for (let i = 0; i < trail.length; i++) {
    const p = trail[i];
    const a = (i / trail.length) * 0.35;
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PONG.ballR * (0.4 + (i / trail.length) * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = hsl(186, 100, 70);
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(state.ball.x, state.ball.y, PONG.ballR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (state.serve > 0) {
    const blink = 0.4 + 0.6 * Math.abs(Math.sin(time * 4));
    ctx.save();
    ctx.font = `9px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(255,211,77,${blink})`;
    ctx.shadowColor = 'rgba(255,211,77,.8)';
    ctx.shadowBlur = 12;
    ctx.fillText('READY', w / 2, h / 2 + 46);
    ctx.restore();
  }
}

export function resetPongTrail() {
  trail.length = 0;
}
