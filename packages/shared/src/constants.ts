export const SITE_NAME = '8-BIT 夜厅';

export const WORLD = { w: 1120, h: 640 };
export const WALL = 40;

export const PLAYER_SPEED = 185;
export const PLAYER_RADIUS = 7;

export const HALL_TICK_HZ = 15;
export const HALL_TICK_MS = 1000 / HALL_TICK_HZ;

export const INTERACT_RANGE = 100;

export const SPAWN = { x: WORLD.w / 2, y: WORLD.h / 2 };

export type GameId = 'pong' | 'snake' | 'breakout';
export type Dir = 'up' | 'down' | 'left' | 'right';

export interface CabinetDef {
  id: string;
  game: GameId;
  name: string;
  sub: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hue: number;
}

export const CABINET_SIZE = { w: 104, h: 78 };

export const CABINETS: CabinetDef[] = [
  {
    id: 'pong-a',
    game: 'pong',
    name: 'NEON PONG',
    sub: '1V1 光速对打',
    x: 352,
    y: 210,
    w: CABINET_SIZE.w,
    h: CABINET_SIZE.h,
    hue: 320,
  },
  {
    id: 'breakout-a',
    game: 'breakout',
    name: 'PIXEL BREAKOUT',
    sub: '1V1 清砖竞速',
    x: 508,
    y: 210,
    w: CABINET_SIZE.w,
    h: CABINET_SIZE.h,
    hue: 42,
  },
  {
    id: 'pong-b',
    game: 'pong',
    name: 'NEON PONG',
    sub: '1V1 光速对打',
    x: 664,
    y: 210,
    w: CABINET_SIZE.w,
    h: CABINET_SIZE.h,
    hue: 320,
  },
  {
    id: 'snake-a',
    game: 'snake',
    name: 'BYTE SNAKE',
    sub: '4 人同场博弈',
    x: 352,
    y: 352,
    w: CABINET_SIZE.w,
    h: CABINET_SIZE.h,
    hue: 168,
  },
  {
    id: 'breakout-b',
    game: 'breakout',
    name: 'PIXEL BREAKOUT',
    sub: '1V1 清砖竞速',
    x: 508,
    y: 352,
    w: CABINET_SIZE.w,
    h: CABINET_SIZE.h,
    hue: 42,
  },
  {
    id: 'snake-b',
    game: 'snake',
    name: 'BYTE SNAKE',
    sub: '4 人同场博弈',
    x: 664,
    y: 352,
    w: CABINET_SIZE.w,
    h: CABINET_SIZE.h,
    hue: 168,
  },
];

export const CABINET_BY_ID = new Map(CABINETS.map((c) => [c.id, c]));

/** 每个座位的颜色（hue），避免与机台霓虹撞色 */
export const SEAT_HUES = [318, 186, 52, 128];

export const EMOTES = ['!', '?', '♪', '♥', '☆'];
