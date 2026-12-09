import {
  CABINETS,
  WALL,
  WORLD,
  type CabinetDef,
  type CabinetStatus,
  type Dir,
  type HallPlayerView,
} from '@arcade/shared';

const FONT = '"Press Start 2P", "Microsoft YaHei", "PingFang SC", monospace';
const VW = 480;
const VH = 270;

export interface HallView {
  me: {
    id: string;
    name: string;
    hue: number;
    x: number;
    y: number;
    dir: Dir | null;
    emote?: string | null;
  };
  remote: Map<string, HallPlayerView>;
  cabinets: Map<string, CabinetStatus>;
  targetId: string | null;
  time: number;
  showLocal?: boolean;
}

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h}, ${s}%, ${l}%, ${a})`;
const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v);

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function glowText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  blur = 10,
) {
  ctx.save();
  ctx.font = `${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = 0;
  ctx.fillText(text, x, y);
  ctx.restore();
}

let floorPattern: CanvasPattern | null = null;
let patternOwner: CanvasRenderingContext2D | null = null;

function getFloorPattern(ctx: CanvasRenderingContext2D) {
  if (floorPattern && patternOwner === ctx) return floorPattern;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0a0418';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255, 47, 208, 0.07)';
  g.lineWidth = 1;
  for (let i = -64; i < 128; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 64, 64);
    g.stroke();
  }
  g.strokeStyle = 'rgba(34, 231, 255, 0.055)';
  for (let i = -64; i < 128; i += 16) {
    g.beginPath();
    g.moveTo(i, 64);
    g.lineTo(i + 64, 0);
    g.stroke();
  }
  g.fillStyle = 'rgba(255, 211, 77, 0.12)';
  for (let x = 8; x < 64; x += 16) {
    for (let y = 8; y < 64; y += 16) g.fillRect(x, y, 2, 2);
  }
  floorPattern = ctx.createPattern(c, 'repeat');
  patternOwner = ctx;
  return floorPattern;
}

function drawFloor(ctx: CanvasRenderingContext2D) {
  const pattern = getFloorPattern(ctx);
  ctx.save();
  if (pattern) {
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, WORLD.w, WORLD.h);
  } else {
    ctx.fillStyle = '#0a0418';
    ctx.fillRect(0, 0, WORLD.w, WORLD.h);
  }
  ctx.restore();

  // 中央霓虹地毯
  ctx.save();
  ctx.translate(WORLD.w / 2, WORLD.h / 2);
  ctx.strokeStyle = 'rgba(34, 231, 255, 0.2)';
  ctx.setLineDash([6, 8]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 96, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255, 47, 208, 0.16)';
  ctx.beginPath();
  ctx.arc(0, 0, 74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = `20px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255, 47, 208, 0.16)';
  ctx.fillText('8-BIT', 0, -4);
  ctx.font = `8px ${FONT}`;
  ctx.fillStyle = 'rgba(34, 231, 255, 0.2)';
  ctx.fillText('NIGHT HALL', 0, 18);
  ctx.restore();
}

function drawWalls(ctx: CanvasRenderingContext2D, time: number) {
  const top = ctx.createLinearGradient(0, 0, 0, WALL);
  top.addColorStop(0, '#1d0b36');
  top.addColorStop(1, '#0c0419');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, WORLD.w, WALL);

  const bottom = ctx.createLinearGradient(0, WORLD.h - WALL, 0, WORLD.h);
  bottom.addColorStop(0, '#0c0419');
  bottom.addColorStop(1, '#180a2e');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, WORLD.h - WALL, WORLD.w, WALL);

  ctx.fillStyle = '#0e0620';
  ctx.fillRect(0, 0, WALL, WORLD.h);
  ctx.fillRect(WORLD.w - WALL, 0, WALL, WORLD.h);

  // 墙面砖缝
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  for (let x = WALL; x < WORLD.w - WALL; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, WALL);
    ctx.moveTo(x, WORLD.h - WALL);
    ctx.lineTo(x, WORLD.h);
    ctx.stroke();
  }
  ctx.restore();

  // 霓虹灯带
  ctx.save();
  ctx.lineWidth = 2;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = hsl(320, 95, 60, 0.85);
  ctx.shadowColor = hsl(320, 95, 60, 0.9);
  ctx.beginPath();
  ctx.moveTo(WALL, WALL + 1);
  ctx.lineTo(WORLD.w - WALL, WALL + 1);
  ctx.stroke();

  ctx.strokeStyle = hsl(186, 95, 60, 0.75);
  ctx.shadowColor = hsl(186, 95, 60, 0.9);
  ctx.beginPath();
  ctx.moveTo(WALL, WORLD.h - WALL - 1);
  ctx.lineTo(WORLD.w - WALL, WORLD.h - WALL - 1);
  ctx.stroke();
  ctx.restore();

  // 顶灯光锥
  ctx.save();
  for (const [x, hue] of [
    [WORLD.w / 2 - 160, 320],
    [WORLD.w / 2, 186],
    [WORLD.w / 2 + 160, 320],
  ] as const) {
    const g = ctx.createRadialGradient(x, WALL, 4, x, WALL, 150);
    g.addColorStop(0, hsl(hue, 95, 65, 0.09));
    g.addColorStop(1, hsl(hue, 95, 65, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, WALL, 150, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPoster(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, hue: number) {
  const w = 62;
  const h = 20;
  ctx.save();
  ctx.fillStyle = 'rgba(8,3,18,.85)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = hsl(hue, 90, 60, 0.7);
  ctx.lineWidth = 1;
  ctx.shadowColor = hsl(hue, 90, 60, 0.8);
  ctx.shadowBlur = 8;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.restore();
  glowText(ctx, text, x + w / 2, y + h / 2, 5, hsl(hue, 90, 68), 6);
}

function drawSigns(ctx: CanvasRenderingContext2D, time: number) {
  const flick = 0.85 + Math.sin(time * 9) * 0.06 + (Math.sin(time * 31) > 0.96 ? 0.12 : 0);
  glowText(ctx, '8-BIT 夜厅', WORLD.w / 2, 16, 15, hsl(320, 100, 66, flick), 22);
  glowText(ctx, 'ARCADE · OPEN 24H', WORLD.w / 2, 32, 7, hsl(186, 100, 72, 0.8), 8);
  drawPoster(ctx, WORLD.w / 2 - 240, 10, '1UP', 320);
  drawPoster(ctx, WORLD.w / 2 + 178, 10, 'HIGH SCORE', 52);
  drawPoster(ctx, WORLD.w / 2 - 240, WORLD.h - 30, 'NO REFUND', 186);
  drawPoster(ctx, WORLD.w / 2 + 178, WORLD.h - 30, 'PIXEL ONLY', 320);
}

function drawDust(ctx: CanvasRenderingContext2D, time: number) {
  ctx.save();
  for (let i = 0; i < 42; i++) {
    const x = ((i * 97.3 + Math.sin(time * 0.2 + i) * 40) % WORLD.w + WORLD.w) % WORLD.w;
    const y = ((i * 53.7 + Math.cos(time * 0.15 + i * 1.7) * 30) % WORLD.h + WORLD.h) % WORLD.h;
    const a = Math.max(0, 0.05 + 0.05 * Math.sin(time * 2 + i));
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.fillRect(x, y, 1, 1);
  }
  ctx.restore();
}

function drawCabinetScreen(
  ctx: CanvasRenderingContext2D,
  game: 'pong' | 'snake' | 'breakout',
  x: number,
  y: number,
  w: number,
  h: number,
  time: number,
  hue: number,
) {
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  bg.addColorStop(0, '#0a0220');
  bg.addColorStop(1, '#170633');
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  ctx.save();
  ctx.strokeStyle = hsl(hue, 80, 55, 0.12);
  ctx.lineWidth = 1;
  for (let gx = x + 6; gx < x + w; gx += 10) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  for (let gy = y + 6; gy < y + h; gy += 10) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
  }

  if (game === 'pong') {
    ctx.strokeStyle = 'rgba(255,255,255,.18)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + 4);
    ctx.lineTo(x + w / 2, y + h - 4);
    ctx.stroke();
    ctx.setLineDash([]);

    const lY = y + h / 2 + Math.sin(time * 2.6) * (h * 0.28);
    const rY = y + h / 2 + Math.sin(time * 2.1 + 1.7) * (h * 0.3);
    ctx.fillStyle = hsl(320, 95, 65);
    ctx.fillRect(x + 3, lY - 6, 2, 12);
    ctx.fillStyle = hsl(186, 95, 65);
    ctx.fillRect(x + w - 5, rY - 6, 2, 12);
    const bx = x + 6 + ((Math.sin(time * 2.4) + 1) / 2) * (w - 12);
    const by = y + 5 + ((Math.sin(time * 3.1) + 1) / 2) * (h - 10);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(bx, by, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  } else if (game === 'snake') {
    for (let i = 5; i >= 0; i--) {
      const px = x + 5 + ((time * 22 + i * 7) % (w - 10));
      const py = y + h / 2 + Math.sin(time * 2 + i * 0.8) * (h * 0.3);
      const size = Math.max(1.5, 4 - i * 0.45);
      ctx.fillStyle = hsl(168, 90, 62, i === 0 ? 1 : 0.35 + (5 - i) * 0.1);
      ctx.fillRect(px - size / 2, py - size / 2, size, size);
    }
    const fx = x + 8 + ((Math.sin(time * 1.3) + 1) / 2) * (w - 16);
    const fy = y + 6 + ((Math.cos(time * 1.1) + 1) / 2) * (h - 12);
    ctx.fillStyle = hsl(52, 100, 65);
    ctx.beginPath();
    ctx.arc(fx, fy, 1.8 + Math.sin(time * 8) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // 迷你打砖块
    const cols = 4;
    const rows = 3;
    const bw = (w - 16) / cols - 2;
    const bh = 3;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = hsl([320, 186, 52][r], 90, 58, 0.9);
        ctx.fillRect(x + 8 + c * (bw + 2), y + 6 + r * (bh + 3), bw, bh);
      }
    }
    const bx = x + 6 + ((Math.sin(time * 2.6) + 1) / 2) * (w - 12);
    const by = y + 18 + ((Math.cos(time * 1.9) + 1) / 2) * (h - 30);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 5;
    ctx.beginPath();
    ctx.arc(bx, by, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    const paddleX = x + 6 + ((Math.sin(time * 1.7) + 1) / 2) * (w - 20);
    ctx.fillStyle = hsl(42, 95, 65);
    ctx.fillRect(paddleX, y + h - 7, 8, 2);
  }
  ctx.restore();
}

function drawCabinet(
  ctx: CanvasRenderingContext2D,
  cab: CabinetDef,
  info: CabinetStatus | undefined,
  time: number,
  isTarget: boolean,
) {
  const { x, y, w, h, hue } = cab;

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h + 2, w * 0.46, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (isTarget) {
    ctx.save();
    ctx.strokeStyle = hsl(52, 100, 62, 0.9);
    ctx.shadowColor = hsl(52, 100, 60, 0.95);
    ctx.shadowBlur = 18;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -time * 24;
    rr(ctx, x - 6, y - 6, w + 12, h + 12, 8);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  const bg = ctx.createLinearGradient(0, y, 0, y + h);
  bg.addColorStop(0, '#1c0c38');
  bg.addColorStop(0.55, '#120626');
  bg.addColorStop(1, '#0a0317');
  ctx.fillStyle = bg;
  rr(ctx, x, y, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = hsl(hue, 90, 62, 0.9);
  ctx.lineWidth = 1.5;
  ctx.shadowColor = hsl(hue, 95, 60, 0.9);
  ctx.shadowBlur = 14;
  rr(ctx, x, y, w, h, 6);
  ctx.stroke();
  ctx.restore();

  // 灯箱招牌
  ctx.save();
  ctx.fillStyle = hsl(hue, 80, 16, 0.95);
  rr(ctx, x + 5, y + 4, w - 10, 15, 3);
  ctx.fill();
  glowText(ctx, cab.name, x + w / 2, y + 12, 6, hsl(hue, 100, 74), 10);
  for (let i = 0; i < 3; i++) {
    const on = 0.35 + 0.65 * Math.max(0, Math.sin(time * 4 - i * 1.3));
    ctx.fillStyle = hsl(hue, 100, 72, on);
    ctx.fillRect(x + 8 + i * 4, y + 8, 2, 2);
    ctx.fillRect(x + w - 10 - i * 4, y + 8, 2, 2);
  }
  ctx.restore();

  // 屏幕
  const sx = x + 11;
  const sy = y + 23;
  const sw = w - 22;
  const sh = 30;
  ctx.save();
  rr(ctx, sx - 2, sy - 2, sw + 4, sh + 4, 3);
  ctx.fillStyle = '#05010c';
  ctx.fill();
  ctx.strokeStyle = hsl(hue, 60, 40, 0.8);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  rr(ctx, sx, sy, sw, sh, 2);
  ctx.clip();
  drawCabinetScreen(ctx, cab.game, sx, sy, sw, sh, time, hue);
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  for (let yy = sy; yy < sy + sh; yy += 2) ctx.fillRect(sx, yy, sw, 1);
  const glare = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
  glare.addColorStop(0, 'rgba(255,255,255,.12)');
  glare.addColorStop(0.45, 'rgba(255,255,255,0)');
  ctx.fillStyle = glare;
  ctx.fillRect(sx, sy, sw, sh);
  ctx.restore();

  // 操作台
  ctx.save();
  ctx.fillStyle = '#150a28';
  rr(ctx, x + 7, y + h - 17, w - 14, 12, 3);
  ctx.fill();
  ctx.fillStyle = hsl(hue, 90, 72);
  ctx.beginPath();
  ctx.arc(x + 22, y + h - 10, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0a0317';
  ctx.fillRect(x + 21.4, y + h - 10, 1.2, 5);
  [hsl(320, 95, 65), hsl(186, 95, 65), hsl(52, 95, 62)].forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x + w - 48 + i * 9, y + h - 10, 2.6, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = '#2a1747';
  ctx.fillRect(x + w - 16, y + h - 8, 6, 3);
  ctx.restore();

  // 状态徽标
  if (info && info.status !== 'idle') {
    const label = info.status === 'playing' ? 'LIVE' : info.status === 'countdown' ? 'START' : 'READY';
    const col = info.status === 'playing' ? hsl(320, 100, 68) : hsl(52, 100, 65);
    const tw = label.length * 5 + 12;
    const px = x + w / 2 - tw / 2;
    const py = y - 13;
    ctx.save();
    ctx.fillStyle = 'rgba(6,1,14,.88)';
    rr(ctx, px, py, tw, 10, 2);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (info.status === 'playing') {
      ctx.fillStyle = hsl(320, 100, 65, 0.5 + 0.5 * Math.sin(time * 8));
      ctx.beginPath();
      ctx.arc(px + 4.5, py + 5, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    glowText(ctx, label, x + w / 2 + 2, py + 5.5, 5, col, 8);
    ctx.restore();
  }
}

function drawPlayerSprite(
  ctx: CanvasRenderingContext2D,
  p: { x: number; y: number; dir: Dir | null; hue: number; name: string; emote: string | null },
  isLocal: boolean,
  time: number,
) {
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  const hue = p.hue;

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.beginPath();
  ctx.ellipse(x, y + 9, 7, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const bob = Math.sin(time * 7 + p.x * 0.05) * 0.6;

  ctx.fillStyle = hsl(hue, 70, 32);
  ctx.fillRect(x - 4, y + 4, 3, 4);
  ctx.fillRect(x + 1, y + 4, 3, 4);

  ctx.fillStyle = hsl(hue, 85, 55);
  rr(ctx, x - 5, y - 4 + bob, 10, 9, 2);
  ctx.fill();
  ctx.fillStyle = hsl(hue, 95, 76, 0.75);
  ctx.fillRect(x - 4, y - 3 + bob, 2, 5);

  ctx.fillStyle = hsl(hue, 90, 72);
  rr(ctx, x - 4, y - 12 + bob, 8, 8, 2);
  ctx.fill();

  const dx = p.dir === 'left' ? -1 : p.dir === 'right' ? 1 : 0;
  const dy = p.dir === 'up' ? -1 : p.dir === 'down' ? 1 : 0;
  ctx.fillStyle = '#0b0320';
  ctx.fillRect(x - 3 + dx, y - 9 + bob + dy, 6, 2);
  ctx.fillStyle = hsl(186, 100, 72, 0.9);
  ctx.fillRect(x - 3 + dx, y - 9 + bob + dy, 6, 1);

  if (isLocal) {
    ctx.save();
    ctx.strokeStyle = hsl(186, 100, 65, 0.55);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.lineDashOffset = -time * 14;
    ctx.beginPath();
    ctx.ellipse(x, y + 8, 10, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  if (p.name) {
    ctx.save();
    ctx.font = `6px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#05010b';
    ctx.strokeText(p.name, x, y - 19, 60);
    ctx.fillStyle = isLocal ? hsl(186, 100, 82) : '#e8e1ff';
    ctx.fillText(p.name, x, y - 19, 60);
    ctx.restore();
  }

  if (p.emote) {
    const ey = y - 31 + Math.sin(time * 5) * 1.5;
    ctx.save();
    ctx.fillStyle = 'rgba(7,2,16,.92)';
    rr(ctx, x - 8, ey - 6, 16, 13, 4);
    ctx.fill();
    ctx.strokeStyle = hsl(52, 100, 65, 0.85);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = `7px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = hsl(52, 100, 72);
    ctx.fillText(p.emote, x, ey + 0.5);
    ctx.restore();
  }
}

export function drawHall(ctx: CanvasRenderingContext2D, v: HallView) {
  const camX = clamp(v.me.x - VW / 2, 0, WORLD.w - VW);
  const camY = clamp(v.me.y - VH / 2, 0, WORLD.h - VH);

  ctx.fillStyle = '#05010b';
  ctx.fillRect(0, 0, VW, VH);

  ctx.save();
  ctx.translate(-Math.round(camX), -Math.round(camY));

  drawFloor(ctx);
  drawWalls(ctx, v.time);
  drawSigns(ctx, v.time);
  drawDust(ctx, v.time);

  for (const cab of CABINETS) {
    drawCabinet(ctx, cab, v.cabinets.get(cab.id), v.time, v.targetId === cab.id);
  }

  const list: {
    p: { x: number; y: number; dir: Dir | null; hue: number; name: string; emote: string | null };
    isLocal: boolean;
  }[] = [];

  for (const r of v.remote.values()) {
    if (r.id === v.me.id) continue;
    list.push({ p: r, isLocal: false });
  }
  if (v.showLocal !== false) {
    list.push({
      p: {
        x: v.me.x,
        y: v.me.y,
        dir: v.me.dir ?? 'down',
        hue: v.me.hue,
        name: v.me.name,
        emote: v.me.emote ?? null,
      },
      isLocal: true,
    });
  }
  list.sort((a, b) => a.p.y - b.p.y);
  for (const item of list) drawPlayerSprite(ctx, item.p, item.isLocal, v.time);

  ctx.restore();
}
