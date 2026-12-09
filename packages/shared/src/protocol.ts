import type { Dir, GameId } from './constants';
import type { BreakoutState } from './games/breakout';
import type { PongState } from './games/pong';
import type { SnakeState } from './games/snake';

export interface HallPlayerView {
  id: string;
  name: string;
  x: number;
  y: number;
  dir: Dir;
  hue: number;
  emote: string | null;
}

export interface CabinetStatus {
  id: string;
  status: 'idle' | 'waiting' | 'countdown' | 'playing' | 'over';
  players: number;
  names: string[];
}

export interface HallSnapshot {
  t: number;
  online: number;
  players: HallPlayerView[];
  cabinets: CabinetStatus[];
}

export interface SeatView {
  name: string;
  bot: boolean;
  score: number;
  /** 玩家掉线、座位处于宽限期 */
  away?: boolean;
}

export interface RoomView {
  cabinetId: string;
  game: GameId;
  status: 'waiting' | 'countdown' | 'playing' | 'over';
  capacity: number;
  seats: (SeatView | null)[];
  spectators: number;
  /** 自己坐的座位号，围观为 -1 */
  yourSeat: number;
}

export interface LeaderboardEntry {
  name: string;
  score: number;
  ts: number;
}

export interface GameOverResult {
  game: GameId;
  seats: SeatView[];
  winner: number | null;
  leaderboard: LeaderboardEntry[];
}

export type C2S =
  | { t: 'hello'; name: string; token?: string }
  | { t: 'move'; dir: Dir | null }
  | { t: 'interact'; cabinetId: string }
  | { t: 'leaveRoom' }
  | { t: 'gameInput'; input: Dir | null }
  | { t: 'restart' }
  | { t: 'emote'; emote: string }
  | { t: 'leaderboard'; game: GameId }
  | { t: 'ping'; at: number };

export type S2C =
  | {
      t: 'welcome';
      id: string;
      token: string;
      name: string;
      hue: number;
      x: number;
      y: number;
      /** 断线重连时带回原房间 */
      room?: RoomView;
    }
  | { t: 'hall'; snap: HallSnapshot }
  | { t: 'room'; room: RoomView }
  | { t: 'countdown'; sec: number }
  | { t: 'game'; game: GameId; state: PongState | SnakeState | BreakoutState; tick: number }
  | { t: 'gameOver'; result: GameOverResult }
  | { t: 'leftRoom' }
  | { t: 'leaderboard'; game: GameId; entries: LeaderboardEntry[] }
  | { t: 'notice'; text: string }
  | { t: 'pong'; at: number };

export function isGameId(v: unknown): v is GameId {
  return v === 'pong' || v === 'snake' || v === 'breakout';
}

export function isDir(v: unknown): v is Dir {
  return v === 'up' || v === 'down' || v === 'left' || v === 'right';
}
