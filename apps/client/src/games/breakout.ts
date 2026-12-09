import {
  BREAKOUT,
  SEAT_HUES,
  type BreakoutState,
  type SeatView,
} from '@arcade/shared';

const FONT = '"Press Start 2P", "Microsoft YaHei", monospace';
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h}, ${s}%, ${l}%, ${a})`;

const ROW_HUES = [320, 186, 52, 128];

export function drawBreakout(
  ctx: CanvasRenderingContext2D,
  state: BreakoutState,
  seats: (SeatView | null)[],
  time: number,
) {
  const { w, h, halfW, gap } = BREAKOUT;

  ctx.fillStyle = '#05010b';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 2; i++) {
    const ox = BREAKOUT.halfOffset[i];
    const half = state.halves[i];
    const hue = SEAT_HUES[i];

    // 半场背景
    const bg = ctx.createLinearGradient(ox, 0, ox, h);
    bg.addColorStop(0, '#0b0320');
    bg.addColorStop(0.6, '#100426');
    bg.addColorStop(1, '#180730');
    ctx.fillStyle = bg;
    ctx.fillRect(ox, 0, halfW, h);

    // 网格
    ctx.save();
    ctx.strokeStyle = 'rgba(34,231,255,.05)';
    ctx.lineWidth = 1;
    for (let x = 16; x < halfW; x += 16) {
      ctx.beginPath();
      ctx.moveTo(ox + x, 0);
      ctx.lineTo(ox + x, h);
      ctx.stroke();
    }
    for (let y = 14; y < h; y += 16) {
      ctx.beginPath();
      ctx.moveTo(ox, y);
      ctx.lineTo(ox + halfW, y);
      ctx.stroke();
    }
    ctx.restore();

    // 砖块
    for (const brick of half.bricks) {
      if (!brick.alive) continue;
      const row = Math.round((brick.y - BREAKOUT.brickTop) / (BREAKOUT.brickH + BREAKOUT.brickGapY));
      const rowHue = ROW_HUES[row % ROW_HUES.length];
      ctx.fillStyle = hsl(rowHue, 88, 55);
      ctx.fillRect(ox + brick.x, brick.y, BREAKOUT.brickW, BREAKOUT.brickH);
      ctx.fillStyle = hsl(rowHue, 100, 78, 0.55);
      ctx.fillRect(ox + brick.x, brick.y, BREAKOUT.brickW, 2);
      ctx.fillStyle = 'rgba(5,1,11,.18)';
      ctx.fillRect(ox + brick.x, brick.y + BREAKOUT.brickH - 2, BREAKOUT.brickW, 2);
    }

    // 球拍
    const px = ox + half.paddle - BREAKOUT.paddleW / 2;
    ctx.save();
    ctx.fillStyle = hsl(hue, 95, 64);
    ctx.shadowColor = hsl(hue, 95, 60);
    ctx.shadowBlur = 14;
    ctx.fillRect(px, BREAKOUT.paddleY, BREAKOUT.paddleW, BREAKOUT.paddleH);
    ctx.fillStyle = hsl(hue, 100, 88, 0.7);
    ctx.fillRect(px + 2, BREAKOUT.paddleY + 1, BREAKOUT.paddleW - 4, 2);
    ctx.restore();

    // 球
    if (half.stuck <= 0) {
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = hsl(186, 100, 75);
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(ox + half.ball.x, half.ball.y, BREAKOUT.ballR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 发球提示
    if (half.stuck > 0) {
      const blink = 0.35 + 0.65 * Math.abs(Math.sin(time * 4 + i));
      ctx.save();
      ctx.font = `7px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = `rgba(255,211,77,${blink})`;
      ctx.shadowColor = 'rgba(255,211,77,.8)';
      ctx.shadowBlur = 10;
      ctx.fillText('READY', ox + halfW / 2, BREAKOUT.paddleY - 28);
      ctx.restore();
    }

    // 名字 / 进度
    ctx.save();
    ctx.font = `6px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = hsl(hue, 90, 76, 0.9);
    ctx.fillText((seats[i]?.name ?? `P${i + 1}`).slice(0, 14), ox + 10, h - 10);
    ctx.textAlign = 'right';
    const total = BREAKOUT.cols * BREAKOUT.rows;
    ctx.fillStyle = hsl(hue, 85, 70, 0.8);
    ctx.fillText(`${half.cleared}/${total}`, ox + halfW - 10, h - 10);
    ctx.restore();
  }

  // 中间分隔带
  ctx.fillStyle = '#090313';
  ctx.fillRect(halfW, 0, gap, h);
  ctx.save();
  ctx.strokeStyle = hsl(320, 95, 62, 0.55);
  ctx.shadowColor = hsl(320, 95, 62, 0.7);
  ctx.shadowBlur = 10;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(halfW + gap / 2, 6);
  ctx.lineTo(halfW + gap / 2, h - 6);
  ctx.stroke();
  ctx.restore();

  // 限时进度
  const totalTicks = BREAKOUT.timeLimitSec * BREAKOUT.tickHz;
  const ratio = Math.max(0, Math.min(1, state.ticksLeft / totalTicks));
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,.12)';
  ctx.fillRect(0, h - 3, w, 3);
  ctx.fillStyle = hsl(186, 95, 62);
  ctx.shadowColor = hsl(186, 95, 62);
  ctx.shadowBlur = 6;
  ctx.fillRect(0, h - 3, w * ratio, 3);
  ctx.restore();
}
