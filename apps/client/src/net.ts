import type { C2S, S2C } from '@arcade/shared';

type Handler<T extends S2C['t']> = (msg: Extract<S2C, { t: T }>) => void;

export type NetStatus = 'connecting' | 'open' | 'closed';

export class Net {
  token = '';
  name = '';
  ws: WebSocket | null = null;
  onStatus: ((s: NetStatus) => void) | null = null;

  private handlers = new Map<string, (msg: never) => void>();
  private closedByUser = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  on<K extends S2C['t']>(type: K, fn: Handler<K>) {
    this.handlers.set(type, fn as unknown as (msg: never) => void);
  }

  connect(name: string) {
    this.name = name;
    this.closedByUser = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      this.ws?.close();
    } catch {
      /* 忽略 */
    }

    this.onStatus?.('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;

    ws.onopen = () => {
      this.onStatus?.('open');
      this.send({
        t: 'hello',
        name: this.name,
        token: this.token || undefined,
      });
    };

    ws.onmessage = (ev) => {
      let msg: S2C;
      try {
        msg = JSON.parse(ev.data as string) as S2C;
      } catch {
        return;
      }
      const fn = this.handlers.get(msg.t);
      if (fn) fn(msg as never);
    };

    ws.onclose = () => {
      this.onStatus?.('closed');
      if (!this.closedByUser) this.scheduleReconnect();
    };

    ws.onerror = () => {
      /* close 会跟着触发 */
    };
  }

  send(msg: C2S) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  disconnect() {
    this.closedByUser = true;
    try {
      this.ws?.close();
    } catch {
      /* 忽略 */
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedByUser) this.connect(this.name);
    }, 1800);
  }
}
