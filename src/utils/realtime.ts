/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface RealtimeEvent {
  type:
    | 'connected'
    | 'db:config'
    | 'db:mapel'
    | 'db:soal'
    | 'db:siswa'
    | 'db:hasil'
    | 'db:sesi'
    | 'exam:closed'
    | 'student:new';
  table?: string;
  mapelId?: string;
  nis?: string;
  nama?: string;
  kelas?: string;
  tingkat?: string;
  count?: number;
  action?: string;
  aktif?: boolean;
  timestamp?: string;
}

type Listener = (event: RealtimeEvent) => void;

class RealtimeManager {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private currentToken: string | null = null;
  private shouldStayConnected = false;
  private statusListeners = new Set<(connected: boolean) => void>();
  private _connected = false;

  get isConnected(): boolean {
    return this._connected;
  }

  private setConnected(val: boolean) {
    if (this._connected !== val) {
      this._connected = val;
      this.statusListeners.forEach((cb) => {
        try {
          cb(val);
        } catch {
          // Ignore listener error
        }
      });
    }
  }

  connect(token: string | null) {
    if (!token) {
      this.disconnect();
      return;
    }

    if (this.currentToken === token && this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.currentToken = token;
    this.shouldStayConnected = true;
    this.openSocket();
  }

  private openSocket() {
    if (!this.shouldStayConnected || !this.currentToken) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws-cbt?token=${encodeURIComponent(this.currentToken)}`;

    try {
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        this.setConnected(true);
      };

      socket.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as RealtimeEvent;
          if (parsed && parsed.type) {
            this.listeners.forEach((fn) => {
              try {
                fn(parsed);
              } catch {
                // Ignore subscriber callback error
              }
            });
          }
        } catch {
          // Ignore non-JSON messages
        }
      };

      socket.onerror = () => {
        this.setConnected(false);
      };

      socket.onclose = () => {
        this.setConnected(false);
        this.ws = null;
        if (this.shouldStayConnected && this.currentToken) {
          this.reconnectTimer = setTimeout(() => {
            this.openSocket();
          }, 2500);
        }
      };
    } catch {
      this.setConnected(false);
    }
  }

  disconnect() {
    this.shouldStayConnected = false;
    this.currentToken = null;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.setConnected(false);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeDebounced(
    filter: (event: RealtimeEvent) => boolean,
    callback: () => void,
    delayMs = 1500
  ): () => void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = this.subscribe((ev) => {
      if (!filter(ev)) return;
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        callback();
      }, delayMs);
    });
    return () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      unsub();
    };
  }

  subscribeStatus(listener: (connected: boolean) => void): () => void {
    this.statusListeners.add(listener);
    listener(this._connected);
    return () => {
      this.statusListeners.delete(listener);
    };
  }
}

export const realtimeClient = new RealtimeManager();
