import {
  BREAKOUT,
  PONG,
  SEAT_HUES,
  SNAKE,
  breakoutSeatScore,
  createBreakoutState,
  createPongState,
  createSnakeState,
  stepBreakout,
  stepPong,
  stepSnake,
  type BreakoutState,
  type Dir,
  type GameId,
  type GameOverResult,
  type PongState,
  type RoomView,
  type S2C,
  type SeatView,
  type SnakeState,
} from '@arcade/shared';
import { addScore, topScores } from './leaderboard';
import type { Player, RoomHost } from './types';
import { botBreakoutDir, botPongDir, botSnakeDir } from './bots';

type Seat =
  | { kind: 'human'; pid: string; away?: boolean }
  | { kind: 'bot'; name: string; hue: number };

type Status = 'waiting' | 'countdown' | 'playing' | 'over';

const WAIT_BEFORE_BOTS_MS = 3500;
const COUNTDOWN_SEC = 3;
const RESET_AFTER_OVER_MS = 12000;

export class Room {
  readonly cabinetId: string;
  readonly game: GameId;
  readonly capacity: number;
  seats: (Seat | null)[];
  spectators = new Set<string>();
  status: Status = 'waiting';
  state: PongState | SnakeState | BreakoutState | null = null;

  private inputs = new Map<number, Dir | null>();
  private loop: ReturnType<typeof setInterval> | null = null;
  private waitTimer: ReturnType<typeof setTimeout> | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private resetTimer: ReturnType<typeof setTimeout> | null = null;
  private tickCount = 0;

  constructor(
    cabinetId: string,
    game: GameId,
    capacity: number,
    private host: RoomHost,
  ) {
    this.cabinetId = cabinetId;
    this.game = game;
    this.capacity = capacity;
    this.seats = new Array(capacity).fill(null);
  }

  // ---------- 加入 / 离开 ----------

  addHuman(p: Player) {
    const free = this.seats.findIndex((s) => s === null);
    const canSeat = free >= 0 && (this.status === 'waiting' || this.status === 'countdown');
    if (canSeat) {
      this.seats[free] = { kind: 'human', pid: p.id };
      p.room = this;
      p.seat = free;
      p.spectator = false;
      if (this.status === 'waiting') this.scheduleStart();
    } else {
      this.spectators.add(p.id);
      p.room = this;
      p.seat = -1;
      p.spectator = true;
      const text =
        this.status === 'playing' || this.status === 'countdown'
          ? '机台对战中，你已进入围观席'
          : '机台已满，你已进入围观席';
      this.host.send(p.id, { t: 'notice', text });
    }
    this.broadcastRoom();
  }

  leaveHuman(pid: string) {
    const idx = this.seats.findIndex((s) => s?.kind === 'human' && s.pid === pid);
    if (idx >= 0) {
      this.inputs.delete(idx);
      if (this.status === 'playing' || this.status === 'countdown') {
        this.seats[idx] = { kind: 'bot', name: `CPU-${idx + 1}`, hue: SEAT_HUES[idx] };
      } else {
        this.seats[idx] = null;
      }
    }
    this.spectators.delete(pid);
    const p = this.host.getPlayer(pid);
    if (p) {
      p.room = null;
      p.seat = -1;
      p.spectator = false;
    }
    this.broadcastRoom();
    if (!this.seats.some((s) => s?.kind === 'human')) {
      this.promoteSpectators();
      if (!this.seats.some((s) => s?.kind === 'human')) this.destroy();
    } else if (this.status === 'waiting') {
      this.promoteSpectators();
    }
  }

  setInput(seat: number, dir: Dir | null) {
    this.inputs.set(seat, dir);
  }

  /** 掉线：保留座位，等待重连；围观者直接移除 */
  markAway(pid: string) {
    const idx = this.seats.findIndex((s) => s?.kind === 'human' && s.pid === pid);
    if (idx < 0) {
      if (this.spectators.delete(pid)) this.broadcastRoom();
      return;
    }
    const seat = this.seats[idx];
    if (seat?.kind !== 'human' || seat.away) return;
    this.seats[idx] = { ...seat, away: true };
    this.inputs.delete(idx);
    if (this.waitTimer && !this.hasOnlineHuman()) {
      clearTimeout(this.waitTimer);
      this.waitTimer = null;
    }
    this.broadcastRoom();
  }

  /** 重连：收回座位并恢复控制 */
  resumeHuman(pid: string, announce = true) {
    const idx = this.seats.findIndex((s) => s?.kind === 'human' && s.pid === pid);
    if (idx < 0) return false;
    const seat = this.seats[idx];
    if (seat?.kind !== 'human') return false;
    if (seat.away) {
      this.seats[idx] = { kind: 'human', pid };
      if (this.status === 'waiting') this.scheduleStart();
    }
    if (announce) this.broadcastRoom();
    return true;
  }

  gameSnapshot(): S2C | null {
    if (!this.state) return null;
    return { t: 'game', game: this.game, state: this.state, tick: this.tickCount };
  }

  restartNow() {
    if (this.status !== 'over') return;
    this.resetAfterGame();
  }

  // ---------- 开局流程 ----------

  private scheduleStart() {
    if (this.status !== 'waiting' || this.waitTimer) return;
    if (!this.hasOnlineHuman()) return;
    this.waitTimer = setTimeout(() => {
      this.waitTimer = null;
      if (this.status !== 'waiting') return;
      if (!this.hasOnlineHuman()) return;
      this.fillBots();
      this.startCountdown();
    }, WAIT_BEFORE_BOTS_MS);
  }

  private hasOnlineHuman() {
    return this.seats.some(
      (s) => s?.kind === 'human' && this.host.getPlayer(s.pid)?.online === true,
    );
  }

  private fillBots() {
    this.seats.forEach((s, i) => {
      if (!s) this.seats[i] = { kind: 'bot', name: `CPU-${i + 1}`, hue: SEAT_HUES[i] };
    });
  }

  private startCountdown() {
    if (this.status !== 'waiting') return;
    this.fillBots();
    this.status = 'countdown';
    this.broadcastRoom();
    let sec = COUNTDOWN_SEC;
    this.broadcast({ t: 'countdown', sec });
    this.countdownTimer = setInterval(() => {
      sec--;
      if (sec > 0) {
        this.broadcast({ t: 'countdown', sec });
      } else {
        if (this.countdownTimer) clearInterval(this.countdownTimer);
        this.countdownTimer = null;
        this.start();
      }
    }, 1000);
  }

  private start() {
    this.fillBots();
    this.inputs.clear();
    this.tickCount = 0;
    this.state =
      this.game === 'pong'
        ? createPongState()
        : this.game === 'breakout'
          ? createBreakoutState()
          : createSnakeState(this.capacity);
    this.status = 'playing';
    console.log(`[room] ${this.cabinetId} start ${this.game} (${this.humanSeatedCount()} human / ${this.capacity})`);
    this.broadcastRoom();
    this.broadcast({ t: 'game', game: this.game, state: this.state, tick: 0 });
    this.loop = setInterval(this.tickFn, this.tickMs);
  }

  private get tickMs() {
    if (this.game === 'pong') return PONG.tickMs;
    if (this.game === 'breakout') return BREAKOUT.tickMs;
    return SNAKE.tickMs;
  }

  private botDir(st: PongState | SnakeState | BreakoutState, seat: number): Dir | null {
    if (this.game === 'pong') return botPongDir(st as PongState, seat);
    if (this.game === 'snake') return botSnakeDir(st as SnakeState, seat);
    return botBreakoutDir(st as BreakoutState, seat);
  }

  private tickFn = () => {
    const st = this.state;
    if (!st || this.status !== 'playing') return;

    const dirs = this.seats.map((seat, i) => {
      if (!seat) return null;
      if (seat.kind === 'bot') return this.botDir(st, i);
      const p = this.host.getPlayer(seat.pid);
      // 掉线宽限期内由 CPU 接管
      if (seat.away || !p?.online) return this.botDir(st, i);
      return this.inputs.get(i) ?? null;
    });

    this.tickCount++;
    if (this.game === 'pong') stepPong(st as PongState, dirs);
    else if (this.game === 'snake') stepSnake(st as SnakeState, dirs);
    else stepBreakout(st as BreakoutState, dirs);

    this.broadcast({ t: 'game', game: this.game, state: st, tick: this.tickCount });

    if ((st as PongState | SnakeState | BreakoutState).winner !== null) this.finish();
  };

  private finish() {
    if (this.loop) {
      clearInterval(this.loop);
      this.loop = null;
    }
    this.status = 'over';
    const st = this.state as PongState | SnakeState | BreakoutState;
    const seats = this.seatViews();

    seats.forEach((view, i) => {
      const seat = this.seats[i];
      if (seat?.kind === 'human' && view) addScore(this.game, view.name, view.score);
    });

    const result: GameOverResult = {
      game: this.game,
      seats: seats.map((s) => s ?? { name: '—', bot: true, score: 0 }),
      winner: st.winner,
      leaderboard: topScores(this.game, 10),
    };
    this.broadcast({ t: 'gameOver', result });
    this.broadcastRoom();

    this.resetTimer = setTimeout(() => this.resetAfterGame(), RESET_AFTER_OVER_MS);
  }

  private resetAfterGame() {
    if (this.resetTimer) clearTimeout(this.resetTimer);
    this.resetTimer = null;
    this.seats = this.seats.map((s) => (s?.kind === 'human' ? s : null));
    this.state = null;
    this.inputs.clear();
    this.status = 'waiting';
    this.promoteSpectators();
    this.broadcastRoom();
    if (this.seats.some((s) => s?.kind === 'human')) this.scheduleStart();
    else this.destroy();
  }

  private promoteSpectators() {
    if (this.status !== 'waiting') return;
    let promoted = false;
    for (const pid of [...this.spectators]) {
      const free = this.seats.findIndex((s) => s === null);
      if (free < 0) break;
      const p = this.host.getPlayer(pid);
      if (!p) {
        this.spectators.delete(pid);
        continue;
      }
      this.seats[free] = { kind: 'human', pid };
      this.spectators.delete(pid);
      p.seat = free;
      p.spectator = false;
      promoted = true;
      this.host.send(pid, { t: 'notice', text: '轮到你上场了！' });
    }
    if (promoted) {
      this.scheduleStart();
      this.broadcastRoom();
    }
  }

  private destroy() {
    this.stopTimers();
    for (const pid of this.spectators) {
      const p = this.host.getPlayer(pid);
      if (!p) continue;
      p.room = null;
      p.seat = -1;
      p.spectator = false;
      this.host.send(pid, { t: 'leftRoom' });
    }
    this.spectators.clear();
    for (const s of this.seats) {
      if (s?.kind !== 'human') continue;
      const p = this.host.getPlayer(s.pid);
      if (!p) continue;
      p.room = null;
      p.seat = -1;
      p.spectator = false;
      this.host.send(s.pid, { t: 'leftRoom' });
    }
    this.seats = new Array(this.capacity).fill(null);
    this.state = null;
    this.status = 'waiting';
    this.host.onEmpty(this);
  }

  private stopTimers() {
    if (this.loop) clearInterval(this.loop);
    if (this.waitTimer) clearTimeout(this.waitTimer);
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    if (this.resetTimer) clearTimeout(this.resetTimer);
    this.loop = null;
    this.waitTimer = null;
    this.countdownTimer = null;
    this.resetTimer = null;
  }

  // ---------- 视图 / 广播 ----------

  private scoreOf(i: number): number {
    const st = this.state;
    if (!st) return 0;
    if (this.game === 'pong') return (st as PongState).scores[i] ?? 0;
    if (this.game === 'breakout') return breakoutSeatScore(st as BreakoutState, i);
    return ((st as SnakeState).snakes[i]?.cells.length ?? 0) * 10;
  }

  private seatViews(): (SeatView | null)[] {
    return this.seats.map((seat, i) => {
      if (!seat) return null;
      if (seat.kind === 'bot') return { name: seat.name, bot: true, score: this.scoreOf(i) };
      const p = this.host.getPlayer(seat.pid);
      return {
        name: p?.name ?? '???',
        bot: false,
        score: this.scoreOf(i),
        away: !!seat.away || !p?.online,
      };
    });
  }

  humanSeatedCount() {
    return this.seats.filter((s) => s?.kind === 'human').length;
  }

  /** 当前在线且坐着的真人数量（用于大厅 LIVE 人数） */
  onlineHumanCount() {
    return this.seats.filter(
      (s) => s?.kind === 'human' && this.host.getPlayer(s.pid)?.online === true,
    ).length;
  }

  humanNames(): string[] {
    return this.seats
      .filter((s): s is { kind: 'human'; pid: string } => s?.kind === 'human')
      .map((s) => this.host.getPlayer(s.pid)?.name ?? '???');
  }

  viewFor(pid: string): RoomView {
    const yourSeat = this.seats.findIndex((s) => s?.kind === 'human' && s.pid === pid);
    return {
      cabinetId: this.cabinetId,
      game: this.game,
      status: this.status,
      capacity: this.capacity,
      seats: this.seatViews(),
      spectators: this.spectators.size,
      yourSeat,
    };
  }

  private broadcast(msg: S2C) {
    for (const s of this.seats) if (s?.kind === 'human') this.host.send(s.pid, msg);
    for (const pid of this.spectators) this.host.send(pid, msg);
  }

  broadcastRoom() {
    for (const s of this.seats) if (s?.kind === 'human') this.host.send(s.pid, { t: 'room', room: this.viewFor(s.pid) });
    for (const pid of this.spectators) this.host.send(pid, { t: 'room', room: this.viewFor(pid) });
  }
}
