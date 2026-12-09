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
  ws: WebSocket;
  room: Room | null;
  seat: number;
  spectator: boolean;
}

export interface RoomHost {
  getPlayer(pid: string): Player | null;
  send(pid: string, msg: S2C): void;
  onEmpty(room: Room): void;
}
