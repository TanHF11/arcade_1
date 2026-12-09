import type { HallPlayerView, HallSnapshot } from '@arcade/shared';

interface Snap {
  at: number;
  players: Map<string, HallPlayerView>;
}

/** 大厅快照缓冲：以 120ms 延迟渲染远端玩家，再做线性插值 */
export class HallBuffer {
  private snaps: Snap[] = [];

  push(snap: HallSnapshot) {
    this.snaps.push({
      at: performance.now(),
      players: new Map(snap.players.map((p) => [p.id, p])),
    });
    if (this.snaps.length > 10) this.snaps.shift();
  }

  clear() {
    this.snaps.length = 0;
  }

  latest(id: string): HallPlayerView | null {
    const last = this.snaps[this.snaps.length - 1];
    return last?.players.get(id) ?? null;
  }

  sample(): Map<string, HallPlayerView> {
    const out = new Map<string, HallPlayerView>();
    if (this.snaps.length === 0) return out;

    const renderAt = performance.now() - 120;
    let a = this.snaps[0];
    let b = this.snaps[this.snaps.length - 1];

    for (let i = 0; i < this.snaps.length - 1; i++) {
      if (this.snaps[i].at <= renderAt && this.snaps[i + 1].at >= renderAt) {
        a = this.snaps[i];
        b = this.snaps[i + 1];
        break;
      }
    }

    const span = Math.max(1, b.at - a.at);
    const t = Math.max(0, Math.min(1, (renderAt - a.at) / span));

    for (const [id, next] of b.players) {
      const prev = a.players.get(id) ?? next;
      out.set(id, {
        id,
        name: next.name,
        hue: next.hue,
        dir: next.dir,
        emote: next.emote,
        x: prev.x + (next.x - prev.x) * t,
        y: prev.y + (next.y - prev.y) * t,
      });
    }
    return out;
  }
}
