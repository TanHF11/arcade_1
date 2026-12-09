import type { WebSocket } from 'ws';
import type { Dir, S2C } from '@arcade/shared';
import type { Room } from './room';

export interface Player {
  id: string;
  token: string;
  name: string;
  hue: number;
  x: number;
  y: number;
  dir: Dir | null;
  emote: string | null;
  emoteUntil: number;
  ws: WebSocket | null;
  online: boolean;
  /** 掉线后保留座位的宽限计时器 */
  graceTimer: ReturnType<typeof setTimeout> | null;
  room: Room | null;
  seat: number;
  spectator: boolean;
}

export interface RoomHost {
  getPlayer(pid: string): Player | null;
  send(pid: string, msg: S2C): void;
  onEmpty(room: Room): void;
}
