/**
 * SUPABASE CLIENT & REALTIME CHANNEL ADAPTER
 * ==============================================================================
 * Cung cấp client RPC PostgREST và Realtime Channel tương thích Supabase v2.
 * Hỗ trợ đồng bộ chéo thiết bị qua Supabase Realtime WebSocket (Production Cloud)
 * và đa tab nội bộ qua BroadcastChannel.
 */

import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config/env';

function getRestAuthToken(): string {
  let token = SUPABASE_ANON_KEY;
  if (typeof window !== 'undefined') {
    const stored = localStorage.getItem('sb_auth_session') || localStorage.getItem('pomodoro_study_auth_session');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        const candidate = parsed.access_token || parsed.token;
        if (typeof candidate === 'string' && candidate.split('.').length === 3) {
          token = candidate;
        }
      } catch {}
    }
  }
  return token;
}

export interface PostgrestResponse<T> {
  data: T | null;
  error: { message: string; code?: string; details?: string; hint?: string } | null;
}

export type RealtimePostgresChangesPayload = {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: Record<string, any>;
  old: Record<string, any>;
  errors?: any;
};

export interface ChannelConfig {
  config?: {
    presence?: { key?: string };
    broadcast?: { ack?: boolean };
  };
}

export class RealtimeChannel {
  public topic: string;
  public state: 'closed' | 'errored' | 'joined' | 'joining' | 'leaving' = 'closed';
  private presenceKey: string;
  private postgresChangeListeners: Array<{
    event: string;
    schema?: string;
    table?: string;
    filter?: string;
    callback: (payload: any) => void;
  }> = [];
  private presenceListeners: Array<{
    event: string;
    callback: (payload?: any) => void;
  }> = [];
  private broadcastListeners: Array<{
    event: string;
    callback: (payload: any) => void;
  }> = [];

  private presences: Record<string, any[]> = {};
  private broadcastChannel: BroadcastChannel | null = null;
  private socket: WebSocket | null = null;
  private heartbeatTimer: any = null;
  private refCounter: number = 0;
  private joinRef: string | null = null;
  private isJoined: boolean = false;
  private pendingTrackState: any = null;
  private lastTrackState: any = null;
  private outboundQueue: Array<{ event: string; payload: any }> = [];
  private lastTrackedJson: string | null = null;
  private trackDebounceTimer: any = null;
  private reconnectTimer: any = null;
  private onSubscribedCallback?: (status: string) => void;
  private isSubscribed: boolean = false;
  public isDisposed = false;
  private hasFiredSubscribed = false;
  private reconnectDelayMs = 2000;
  private static readonly MAX_OUTBOUND_QUEUE = 40;
  private static readonly EPHEMERAL_EVENTS = new Set(['p2p-keepalive', 'peer-heartbeat', 'user-speaking']);
  private handleOnline = () => {
    this.reconnectDelayMs = 2000;
    this.scheduleReconnect();
  };

  private scheduleReconnect() {
    if (!this.isSubscribed || this.isDisposed || this.socket || this.reconnectTimer || navigator.onLine === false) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(delay * 2, 30000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.isSubscribed && !this.isDisposed && navigator.onLine !== false) this.initWebSocket();
    }, delay);
  }

  public forceReconnect(): void {
    if (!this.isSubscribed || this.isDisposed || navigator.onLine === false) return;
    if (this.socket && this.socket.readyState === WebSocket.OPEN && this.isJoined) return;
    this.reconnectDelayMs = 2000;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.socket && this.socket.readyState !== WebSocket.CONNECTING) {
      try { this.socket.close(); } catch {}
      this.socket = null;
      this.isJoined = false;
    }
    if (!this.socket) {
      this.state = 'joining';
      this.initWebSocket(this.onSubscribedCallback);
    }
  }

  constructor(topic: string, opts?: ChannelConfig) {
    this.topic = topic;
    this.presenceKey = opts?.config?.presence?.key || 'default_user';

    // 1. Kênh đa tab cục bộ
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.broadcastChannel = new BroadcastChannel(`supabase_rt_${topic}`);
        this.broadcastChannel.onmessage = (event) => {
          this.handleInboundMessage(event.data);
        };
      } catch {
        // Fallback an toàn nếu BroadcastChannel bị hạn chế
      }
    }
  }

  private initWebSocket(onSubscribed?: (status: string) => void) {
    if (typeof window === 'undefined' || !('WebSocket' in window)) return;
    if (this.socket || !this.isSubscribed || navigator.onLine === false) return;
    if (onSubscribed) {
      this.onSubscribedCallback = onSubscribed;
    }

    try {
      const cleanUrl = SUPABASE_URL.replace(/^http/, 'ws').replace(/\/+$/, '');
      const wsUrl = `${cleanUrl}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE_ANON_KEY)}&vsn=1.0.0`;

      const socket = new WebSocket(wsUrl);
      this.socket = socket;

      socket.onopen = () => {
        if (this.socket !== socket || !this.isSubscribed) return;
        let accessToken: string | undefined;
        try {
          const raw = localStorage.getItem('sb_auth_session') || localStorage.getItem('pomodoro_study_auth_session');
          const session = raw ? JSON.parse(raw) : null;
          accessToken = session?.access_token || session?.token || accessToken;
        } catch { /* Keep the public key for unauthenticated channels. */ }
        // Tham gia phòng trên Phoenix Channel của Supabase
        this.joinRef = String(++this.refCounter);
        const joinMsg = {
          topic: `realtime:${this.topic}`,
          event: 'phx_join',
          payload: {
            ...(accessToken ? { access_token: accessToken } : {}),
            config: {
              postgres_changes: this.postgresChangeListeners.map(({ callback: _callback, ...binding }) => binding),
              broadcast: { self: true },
              presence: { key: this.presenceKey }
            }
          },
          ref: this.joinRef
        };
        this.socket?.send(JSON.stringify(joinMsg));

        // Bắt đầu heartbeat giữ kết nối Phoenix mỗi 15s (đảm bảo không bị gateway 4G rớt)
        this.heartbeatTimer = setInterval(() => {
          if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            this.socket.send(
              JSON.stringify({
                topic: 'phoenix',
                event: 'heartbeat',
                payload: {},
                ref: String(++this.refCounter)
              })
            );
          }
        }, 15000);
      };

      socket.onmessage = (event) => {
        if (this.socket !== socket || !this.isSubscribed) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.event === 'phx_reply') {
            // Chỉ xử lý phản hồi cho lượt tham gia phòng (phx_join)
            if (msg.ref === this.joinRef && msg.payload?.status === 'error') {
              this.state = 'errored';
              this.onSubscribedCallback?.('CHANNEL_ERROR');
              socket.close();
              return;
            }
            if (msg.ref === this.joinRef && msg.payload?.status === 'ok' && !this.isJoined) {
              this.reconnectDelayMs = 2000;
              this.isJoined = true;
              this.state = 'joined';
              if (!this.hasFiredSubscribed) {
                this.hasFiredSubscribed = true;
                this.onSubscribedCallback?.('SUBSCRIBED');
              }
              // Gửi presence state đang chờ hoặc khôi phục lại state gần nhất khi reconnect
              const stateToSend = this.pendingTrackState ?? this.lastTrackState;
              this.pendingTrackState = null;
              if (stateToSend && this.socket && this.socket.readyState === WebSocket.OPEN) {
                const pendingJson = JSON.stringify(stateToSend);
                this.lastTrackedJson = pendingJson;
                this.lastTrackState = stateToSend;
                this.socket.send(
                  JSON.stringify({
                    topic: `realtime:${this.topic}`,
                    event: 'presence',
                    payload: {
                      type: 'presence',
                      event: 'track',
                      payload: stateToSend
                    },
                    ref: String(++this.refCounter)
                  })
                );
              }
              // Xả hàng đợi broadcast
              while (this.outboundQueue.length > 0) {
                const item = this.outboundQueue.shift();
                if (item && this.socket && this.socket.readyState === WebSocket.OPEN) {
                  this.socket.send(
                    JSON.stringify({
                      topic: `realtime:${this.topic}`,
                      event: 'broadcast',
                      payload: {
                        type: 'broadcast',
                        event: item.event,
                        payload: item.payload
                      },
                      ref: String(++this.refCounter)
                    })
                  );
                }
              }
            }
          } else if (msg.event === 'broadcast') {
            const ev = msg.payload?.event;
            const payload = msg.payload?.payload;
            if (ev) {
              this.broadcastListeners
                .filter((l) => l.event === ev || l.event === '*')
                .forEach((l) => l.callback(payload));
            }
          } else if (msg.event === 'presence_state') {
            this.presences = {};
            const raw = msg.payload || {};
            Object.keys(raw).forEach((k) => {
              this.presences[k] = raw[k]?.metas || [raw[k]];
            });
            this.presenceListeners
              .filter((l) => l.event === 'sync')
              .forEach((l) => l.callback());
          } else if (msg.event === 'presence_diff') {
            const { joins, leaves } = msg.payload || {};
            const joinKeys = joins ? Object.keys(joins) : [];
            const leaveKeys = leaves ? Object.keys(leaves) : [];
            const joinKeySet = new Set(joinKeys);
            const leaveKeySet = new Set(leaveKeys);

            // Key có mặt ở cả leaves lẫn joins là cập nhật metadata (mic/cam/heartbeat), KHÔNG phải rời/vào lại phòng
            const realLeaveKeys = leaveKeys.filter((k) => !joinKeySet.has(k) && k !== this.presenceKey);
            const realJoinKeys = joinKeys.filter((k) => !leaveKeySet.has(k) && k !== this.presenceKey);

            leaveKeys.forEach((k) => {
              if (!joinKeySet.has(k)) {
                delete this.presences[k];
              }
            });
            joinKeys.forEach((k) => {
              this.presences[k] = joins[k]?.metas || [joins[k]];
            });

            if (realLeaveKeys.length > 0) {
              const leftPresences = realLeaveKeys.map((k) => ({
                ...(leaves[k]?.metas?.[0] || {}),
                key: k
              }));
              this.presenceListeners
                .filter((l) => l.event === 'leave')
                .forEach((l) => l.callback({ leftPresences }));
            }
            if (realJoinKeys.length > 0) {
              const newPresences = realJoinKeys.map((k) => ({
                ...(joins[k]?.metas?.[0] || {}),
                key: k
              }));
              this.presenceListeners
                .filter((l) => l.event === 'join')
                .forEach((l) => l.callback({ newPresences }));
            }
            this.presenceListeners
              .filter((l) => l.event === 'sync')
              .forEach((l) => l.callback());
          } else if (msg.event === 'postgres_changes') {
            const change = msg.payload?.data || msg.payload || {};
            this.handleInboundMessage({
              type: 'postgres_changes',
              schema: change.schema,
              table: change.table,
              eventType: change.type || change.eventType,
              newRecord: change.record || change.newRecord || {},
              oldRecord: change.old_record || change.oldRecord || {}
            });
          }
        } catch {
          // Bỏ qua lỗi parse frame socket
        }
      };

      socket.onerror = (err) => {
        if (this.socket !== socket || !this.isSubscribed) return;
        this.state = 'errored';
        console.warn('[Supabase Realtime WS] Lỗi kết nối socket:', err);
      };

      socket.onclose = () => {
        if (this.socket !== socket) return;
        this.isJoined = false;
        this.state = 'closed';
        this.socket = null;
        if (this.heartbeatTimer) {
          clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = null;
        }
        // Tự động kết nối lại nếu đang trong trạng thái đã subscribe (Bảo vệ khi điện thoại tắt/bật màn hình)
        this.scheduleReconnect();
      };
    } catch (err) {
      console.warn('[Supabase Realtime WS] Không thể mở kết nối WebSocket:', err);
      this.socket = null;
      this.scheduleReconnect();
    }
  }

  private handleInboundMessage(data: any) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'postgres_changes') {
      const { schema, table, eventType, newRecord, oldRecord } = data;
      this.postgresChangeListeners.forEach((listener) => {
        const matchesTable = (!listener.table || listener.table === table) && (!schema || !listener.schema || listener.schema === schema);
        const matchesEvent = listener.event === '*' || listener.event === eventType;
        let matchesFilter = true;
        const record = eventType === 'DELETE' ? oldRecord : newRecord;
        if (listener.filter && record) {
          const [col, opVal] = listener.filter.split('=eq.');
          if (col && opVal !== undefined) {
            matchesFilter = eventType === 'DELETE' && record[col] === undefined
              ? true // DELETE frames can contain only primary keys; consumers verify ownership in their cache.
              : String(record[col]) === String(opVal);
          }
        }
        if (matchesTable && matchesEvent && matchesFilter) {
          listener.callback({
            eventType,
            new: newRecord,
            old: oldRecord,
          });
        }
      });
    } else if (data.type === 'presence_sync') {
      const { presences, senderKey, state } = data;
      const oldKeys = Object.keys(this.presences);
      this.presences = { ...this.presences, ...(presences || {}) };
      if (senderKey && state) {
        this.presences[senderKey] = [state];
      }

      this.presenceListeners
        .filter((l) => l.event === 'sync')
        .forEach((l) => l.callback());

      const newKeys = Object.keys(this.presences).filter((k) => !oldKeys.includes(k) && k !== this.presenceKey);
      if (newKeys.length > 0) {
        const newPresences = newKeys.map((k) => ({
          ...(this.presences[k]?.[0] || {}),
          key: k
        }));
        this.presenceListeners
          .filter((l) => l.event === 'join')
          .forEach((l) => l.callback({ newPresences }));
      }
    } else if (data.type === 'presence_leave') {
      const { key } = data;
      if (key && this.presences[key]) {
        delete this.presences[key];
        this.presenceListeners
          .filter((l) => l.event === 'sync')
          .forEach((l) => l.callback());
        this.presenceListeners
          .filter((l) => l.event === 'leave')
          .forEach((l) => l.callback({ leftPresences: [{ key, userId: key }] }));
      }
    } else if (data.type === 'broadcast') {
      const { event, payload } = data;
      this.broadcastListeners
        .filter((l) => l.event === event || l.event === '*')
        .forEach((l) => l.callback(payload));
    }
  }

  on(type: 'postgres_changes', filter: any, callback: (payload: any) => void): this;
  on(type: 'presence', filter: { event: string }, callback: (payload?: any) => void): this;
  on(type: 'broadcast', filter: { event: string }, callback: (payload: any) => void): this;
  on(type: string, filter: any, callback: (payload: any) => void): this {
    if (type === 'postgres_changes') {
      this.postgresChangeListeners.push({
        event: filter.event || '*',
        schema: filter.schema,
        table: filter.table,
        filter: filter.filter,
        callback,
      });
    } else if (type === 'presence') {
      this.presenceListeners.push({
        event: filter.event,
        callback,
      });
    } else if (type === 'broadcast') {
      this.broadcastListeners.push({
        event: filter.event,
        callback,
      });
    }
    return this;
  }

  off(type: 'postgres_changes' | 'presence' | 'broadcast', filter?: { event?: string }, callback?: (payload: any) => void): this {
    if (type === 'broadcast') {
      this.broadcastListeners = this.broadcastListeners.filter((l) => {
        if (filter?.event && l.event !== filter.event && filter.event !== '*') return true;
        if (callback && l.callback !== callback) return true;
        return false;
      });
    } else if (type === 'presence') {
      this.presenceListeners = this.presenceListeners.filter((l) => {
        if (filter?.event && l.event !== filter.event) return true;
        if (callback && l.callback !== callback) return true;
        return false;
      });
    } else if (type === 'postgres_changes') {
      this.postgresChangeListeners = this.postgresChangeListeners.filter((l) => {
        if (filter?.event && l.event !== filter.event) return true;
        if (callback && l.callback !== callback) return true;
        return false;
      });
    }
    return this;
  }

  subscribe(callback?: (status: string) => void): this {
    if (this.isDisposed) return this;
    if (callback) {
      this.onSubscribedCallback = callback;
    }
    if (this.isSubscribed) {
      if (this.state === 'closed' || this.state === 'errored') {
        this.forceReconnect();
      }
      return this;
    }
    window.addEventListener('online', this.handleOnline);
    this.isSubscribed = true;
    this.state = 'joining';
    this.initWebSocket(callback);
    return this;
  }

  async track(state: any): Promise<'ok' | 'error'> {
    if (this.isDisposed) return 'error';
    this.presences[this.presenceKey] = [state];
    this.lastTrackState = state;
    this.pendingTrackState = state;

    // Gửi qua BroadcastChannel nội bộ cùng máy ngay lập tức để đồng bộ tab nội bộ
    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage({
        type: 'presence_sync',
        presences: this.presences,
        senderKey: this.presenceKey,
        state,
      });
    }

    this.presenceListeners
      .filter((l) => l.event === 'sync')
      .forEach((l) => l.callback());

    // Tránh gửi liên tục các bản tin track trùng lặp làm Supabase ngắt kết nối do rate limit
    const currentJson = JSON.stringify(state);
    if (this.lastTrackedJson === currentJson && this.isJoined) {
      return 'ok';
    }

    if (this.trackDebounceTimer) {
      clearTimeout(this.trackDebounceTimer);
      this.trackDebounceTimer = null;
    }

    this.trackDebounceTimer = setTimeout(() => {
      this.trackDebounceTimer = null;
      if (this.isDisposed) return;
      const latestState = this.pendingTrackState ?? this.lastTrackState ?? state;
      const latestJson = JSON.stringify(latestState);
      if (this.lastTrackedJson === latestJson && this.isJoined) return;
      // Gửi qua Supabase WebSocket Cloud để toàn bộ mạng thấy
      if (this.isJoined && this.socket && this.socket.readyState === WebSocket.OPEN) {
        this.lastTrackedJson = latestJson;
        this.pendingTrackState = null;
        this.socket.send(
          JSON.stringify({
            topic: `realtime:${this.topic}`,
            event: 'presence',
            payload: {
              type: 'presence',
              event: 'track',
              payload: latestState
            },
            ref: String(++this.refCounter)
          })
        );
      }
    }, 200);

    return 'ok';
  }

  presenceState(): Record<string, any[]> {
    return { ...this.presences };
  }

  async send(params: { type: 'broadcast'; event: string; payload: any }): Promise<'ok' | 'error'> {
    if (this.isDisposed) return 'error';
    // 1. Gửi qua WebSocket Supabase Cloud để máy khác nhận được
    if (this.isJoined && this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(
        JSON.stringify({
          topic: `realtime:${this.topic}`,
          event: 'broadcast',
          payload: {
            type: 'broadcast',
            event: params.event,
            payload: params.payload
          },
          ref: String(++this.refCounter)
        })
      );
    } else if (!RealtimeChannel.EPHEMERAL_EVENTS.has(params.event)) {
      if (this.outboundQueue.length >= RealtimeChannel.MAX_OUTBOUND_QUEUE) {
        this.outboundQueue.shift();
      }
      this.outboundQueue.push(params);
    }

    // 2. Gửi qua BroadcastChannel cục bộ cùng máy
    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage({
        type: 'broadcast',
        event: params.event,
        payload: params.payload,
      });
    }

    return 'ok';
  }

  dispatchLocalPostgresChange(
    table: string,
    eventType: 'INSERT' | 'UPDATE' | 'DELETE',
    newRecord: Record<string, any>,
    oldRecord: Record<string, any> = {}
  ) {
    const payload = {
      type: 'postgres_changes',
      table,
      eventType,
      newRecord,
      oldRecord,
    };
    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage(payload);
    }
    this.handleInboundMessage(payload);
  }

  unsubscribe(): 'ok' {
    this.isSubscribed = false;
    this.isDisposed = true;
    this.hasFiredSubscribed = false;
    this.isJoined = false;
    this.pendingTrackState = null;
    this.lastTrackState = null;
    this.outboundQueue = [];
    this.lastTrackedJson = null;
    this.presences = {};
    this.onSubscribedCallback = undefined;
    window.removeEventListener('online', this.handleOnline);
    this.state = 'closed';

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.trackDebounceTimer) {
      clearTimeout(this.trackDebounceTimer);
      this.trackDebounceTimer = null;
    }

    if (this.socket) {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      try {
        if (this.socket.readyState === WebSocket.OPEN) {
          this.socket.send(
            JSON.stringify({
              topic: `realtime:${this.topic}`,
              event: 'phx_leave',
              payload: {},
              ref: String(++this.refCounter)
            })
          );
        }
        this.socket.close();
      } catch {
        // Bỏ qua lỗi đóng socket
      }
      this.socket = null;
    }

    if (this.broadcastChannel && this.presenceKey) {
      this.broadcastChannel.postMessage({
        type: 'presence_leave',
        key: this.presenceKey,
      });
    }
    this.postgresChangeListeners = [];
    this.presenceListeners = [];
    this.broadcastListeners = [];
    if (this.broadcastChannel) {
      this.broadcastChannel.close();
      this.broadcastChannel = null;
    }
    return 'ok';
  }
}

const activeChannels = new Map<string, RealtimeChannel>();


const authSubscribers = new Set<(event: string, session: any) => void>();
let idTokenAuthEpoch = 0;
let refreshFlight: { raw: string; epoch: number; promise: Promise<any> } | null = null;

function sessionExpiresSoon(session: any): boolean {
  let expiresAt = session.expires_at;
  if (!expiresAt && session.access_token?.split('.').length === 3) {
    try {
      const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      expiresAt = JSON.parse(atob(payload)).exp;
    } catch { /* Opaque legacy tokens have no expiry hint. */ }
  }
  return Number.isFinite(Number(expiresAt)) && Number(expiresAt) <= Date.now() / 1000 + 30;
}

async function refreshStoredSession(session: any, raw: string): Promise<any> {
  const epoch = idTokenAuthEpoch;
  if (refreshFlight?.raw === raw && refreshFlight.epoch === epoch) return refreshFlight.promise;
  const currentRaw = () => localStorage.getItem('sb_auth_session') || localStorage.getItem('pomodoro_study_auth_session');
  const stillCurrent = () => epoch === idTokenAuthEpoch && currentRaw() === raw;
  const flight = { raw, epoch, promise: Promise.resolve<any>(null) };
  refreshFlight = flight;
  flight.promise = (async () => {
    try {
      const response = await fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session.refresh_token }),
        signal: AbortSignal.timeout(15000)
      });
      const refreshed = await response.json();
      if (!stillCurrent()) return { data: { session: null }, error: { message: 'Phiên đăng nhập đã thay đổi.' } };
      if (!response.ok) {
        if (response.status === 400 || response.status === 401) {
          ++idTokenAuthEpoch;
          localStorage.removeItem('sb_auth_session');
          localStorage.removeItem('pomodoro_study_auth_session');
          authSubscribers.forEach(callback => { try { callback('SIGNED_OUT', null); } catch {} });
        }
        return { data: { session: response.status >= 500 ? session : null }, error: { message: 'Không thể làm mới phiên đăng nhập.' } };
      }
      if (!refreshed.access_token || !refreshed.refresh_token || !refreshed.user?.id ||
          (session.user?.id && refreshed.user.id !== session.user.id)) {
        return { data: { session: null }, error: { message: 'Phản hồi phiên đăng nhập không hợp lệ.' } };
      }
      refreshed.expires_at ||= Math.floor(Date.now() / 1000) + (refreshed.expires_in || 3600);
      localStorage.setItem('sb_auth_session', JSON.stringify(refreshed));
      authSubscribers.forEach(callback => { try { callback('TOKEN_REFRESHED', refreshed); } catch {} });
      return { data: { session: refreshed }, error: null };
    } catch {
      return { data: { session: stillCurrent() ? session : null }, error: { message: 'Chưa thể kết nối để làm mới phiên đăng nhập.' } };
    } finally {
      if (refreshFlight === flight) refreshFlight = null;
    }
  })();
  return flight.promise;
}

let pendingOAuthUserInfoPromise: Promise<any> | null = null;

function parseOAuthHashSession(): any {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  if (hash.includes('access_token=') || hash.includes('id_token=')) {
    try {
      try {
        sessionStorage.setItem('pomodoro_oauth_redirect_completed', '1');
      } catch {}

      const params = new URLSearchParams(hash.replace(/^#/, ''));
      const idToken = params.get('id_token');
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token') || '';

      // Ưu tiên id_token vì là JWT 3 phần chuẩn mang payload user profile (opaque ya29.* token có thể chứa dấu chấm nên không coi là JWT)
      const jwtToken = (idToken && idToken.split('.').length === 3)
        ? idToken
        : (accessToken && accessToken.split('.').length === 3 ? accessToken : null);

      if (jwtToken) {
        const parts = jwtToken.split('.');
        const base64Url = parts[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const decoded = JSON.parse(decodeURIComponent(escape(atob(base64))));
        const email = (decoded.email || '').toLowerCase();
        const displayName =
          decoded.name ||
          decoded.user_metadata?.full_name ||
          decoded.user_metadata?.name ||
          (email ? email.split('@')[0] : 'Người dùng Google');
        const avatarUrl =
          decoded.picture ||
          decoded.avatar_url ||
          decoded.user_metadata?.avatar_url ||
          decoded.user_metadata?.picture ||
          '';

        const user = {
          id: decoded.sub || `g_${Date.now()}`,
          email,
          user_metadata: {
            full_name: displayName,
            name: displayName,
            avatar_url: avatarUrl,
            picture: avatarUrl,
            email_verified: Boolean(decoded.email_verified),
            ...decoded.user_metadata,
          },
          app_metadata: decoded.app_metadata || { provider: 'google' },
          aud: decoded.aud,
          role: decoded.role || 'authenticated',
        };
        return {
          user,
          access_token: accessToken || jwtToken,
          refresh_token: refreshToken,
        };
      }

      // Nếu Google chỉ trả về opaque access_token (ya29...) mà không có id_token JWT
      if (accessToken && !pendingOAuthUserInfoPromise) {
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        pendingOAuthUserInfoPromise = fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` }
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((profile) => {
            if (!profile || !profile.email) return null;
            const email = profile.email.toLowerCase();
            const displayName = profile.name || email.split('@')[0];
            const avatarUrl = profile.picture || '';
            const session = {
              user: {
                id: profile.sub || `g_${Date.now()}`,
                email,
                user_metadata: {
                  full_name: displayName,
                  name: displayName,
                  avatar_url: avatarUrl,
                  picture: avatarUrl,
                  email_verified: Boolean(profile.email_verified),
                },
                app_metadata: { provider: 'google' },
                role: 'authenticated',
              },
              access_token: accessToken,
              refresh_token: refreshToken,
            };
            if (window.localStorage) {
              localStorage.setItem('sb_auth_session', JSON.stringify(session));
            }
            authSubscribers.forEach((cb) => {
              try {
                cb('SIGNED_IN', session);
              } catch {}
            });
            return session;
          })
          .catch(() => null)
          .finally(() => {
            pendingOAuthUserInfoPromise = null;
          });
      }
    } catch (e) {
      console.warn('[Supabase Auth] Lỗi giải mã token OAuth từ hash:', e);
    }
  }
  return null;
}

export const supabase = {
  channel: (topic: string, opts?: ChannelConfig): RealtimeChannel => {
    let chan = activeChannels.get(topic);
    if (!chan || chan.isDisposed) {
      chan = new RealtimeChannel(topic, opts);
      activeChannels.set(topic, chan);
    }
    return chan;
  },

  removeChannel: (channel: string | RealtimeChannel) => {
    const chan = typeof channel === 'string' ? activeChannels.get(channel) : channel;
    if (chan) {
      chan.unsubscribe();
      if (activeChannels.get(chan.topic) === chan) activeChannels.delete(chan.topic);
    }
  },

  rpc: async <T = any>(
    fnName: string,
    params: Record<string, any> = {}
  ): Promise<PostgrestResponse<T>> => {
    try {
      const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
      const url = `${baseUrl}/rest/v1/rpc/${fnName}`;

      const token = getRestAuthToken();

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${token}`,
      };

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      });

      if (!res.ok) {
        let errBody: any;
        try {
          errBody = await res.json();
        } catch {
          errBody = { message: res.statusText || `HTTP ${res.status}` };
        }
        return {
          data: null,
          error: {
            message: errBody.message || errBody.error || `HTTP ${res.status}`,
            code: errBody.code || `${res.status}`,
            details: errBody.details,
            hint: errBody.hint,
          },
        };
      }

      const data = await res.json();
      return { data, error: null };
    } catch (err: any) {
      return {
        data: null,
        error: {
          message: err?.message || 'Network error',
          code: 'network',
        },
      };
    }
  },

  auth: {
    signInWithIdToken: async ({ provider, token, nonce }: { provider: 'google'; token: string; nonce: string }) => {
      const epoch = ++idTokenAuthEpoch;
      try {
        const response = await fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/auth/v1/token?grant_type=id_token`, {
          method: 'POST',
          headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider, id_token: token, nonce }),
          signal: AbortSignal.timeout(15000)
        });
        const session = await response.json();
        if (epoch !== idTokenAuthEpoch) throw new Error('Đăng nhập đã được hủy.');
        if (!response.ok || !session.access_token || !session.user) {
          throw new Error(session.error_description || session.msg || 'Không thể xác minh tài khoản Google.');
        }
        session.expires_at ||= Math.floor(Date.now() / 1000) + (session.expires_in || 3600);
        localStorage.setItem('sb_auth_session', JSON.stringify(session));
        authSubscribers.forEach(callback => { try { callback('SIGNED_IN', session); } catch {} });
        return { data: { session, user: session.user }, error: null };
      } catch (error: any) {
        return { data: { session: null, user: null }, error: { message: error?.message || 'Không thể đăng nhập Google.' } };
      }
    },
    signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
      const epoch = ++idTokenAuthEpoch;
      try {
        const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
        const res = await fetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: {
            'apikey': SUPABASE_ANON_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (epoch !== idTokenAuthEpoch) return { data: { user: null, session: null }, error: { message: 'Đăng nhập đã được hủy.' } };
        if (!res.ok) {
          return {
            data: { user: null, session: null },
            error: { message: data.msg || data.error_description || data.message || 'Đăng nhập không thành công' }
          };
        }
        if (typeof window !== 'undefined' && window.localStorage) {
          localStorage.setItem('sb_auth_session', JSON.stringify(data));
        }
        authSubscribers.forEach((cb) => {
          try { cb('SIGNED_IN', data); } catch {}
        });
        return { data: { session: data, user: data.user }, error: null };
      } catch (err: any) {
        return { data: { user: null, session: null }, error: { message: err?.message || 'Lỗi mạng khi đăng nhập' } };
      }
    },

    signUp: async ({ email, password, options }: { email: string; password: string; options?: { data?: Record<string, any> } }) => {
      const epoch = ++idTokenAuthEpoch;
      try {
        const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
        const res = await fetch(`${baseUrl}/auth/v1/signup`, {
          method: 'POST',
          headers: {
            'apikey': SUPABASE_ANON_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ email, password, data: options?.data || {} })
        });
        const data = await res.json();
        if (epoch !== idTokenAuthEpoch) return { data: { user: null, session: null }, error: { message: 'Đăng nhập đã được hủy.' } };
        if (!res.ok) {
          return {
            data: { user: null, session: null },
            error: { message: data.msg || data.error_description || data.message || 'Đăng ký không thành công' }
          };
        }
        if (data.access_token && typeof window !== 'undefined' && window.localStorage) {
          localStorage.setItem('sb_auth_session', JSON.stringify(data));
          authSubscribers.forEach((cb) => {
            try { cb('SIGNED_IN', data); } catch {}
          });
        }
        return { data: { session: data.access_token ? data : null, user: data.user || data }, error: null };
      } catch (err: any) {
        return { data: { user: null, session: null }, error: { message: err?.message || 'Lỗi mạng khi đăng ký' } };
      }
    },

    saveSession: (session: any) => {
      ++idTokenAuthEpoch;
      let mergedSession = session;
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const hasValidJwt =
            typeof session?.access_token === 'string' && session.access_token.split('.').length === 3;
          if (!hasValidJwt) {
            const rawPrev = localStorage.getItem('sb_auth_session');
            if (rawPrev) {
              const prev = JSON.parse(rawPrev);
              const prevHasJwt =
                typeof prev?.access_token === 'string' && prev.access_token.split('.').length === 3;
              const prevEmail = prev?.user?.email?.toLowerCase?.().trim?.();
              const nextEmail = session?.user?.email?.toLowerCase?.().trim?.();
              const sameIdentity = !prevEmail || !nextEmail || prevEmail === nextEmail;
              if (prevHasJwt && sameIdentity) {
                mergedSession = {
                  ...prev,
                  ...session,
                  access_token: prev.access_token,
                  refresh_token: session?.refresh_token || prev.refresh_token,
                  expires_at: session?.expires_at || prev.expires_at,
                  user: {
                    ...(prev.user || {}),
                    ...(session?.user || {}),
                    user_metadata: {
                      ...(prev.user?.user_metadata || {}),
                      ...(session?.user?.user_metadata || {})
                    }
                  }
                };
              }
            }
          }
          localStorage.setItem('sb_auth_session', JSON.stringify(mergedSession));
        } catch {
          localStorage.setItem('sb_auth_session', JSON.stringify(session));
        }
      }
      authSubscribers.forEach((cb) => {
        try { cb('SIGNED_IN', mergedSession); } catch {}
      });
    },

    signInWithOAuth: async ({ provider, options }: { provider: string; options?: { redirectTo?: string; directGoogle?: boolean; skipBrowserRedirect?: boolean } }) => {
      try {
        const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
        const isNative = typeof window !== 'undefined' && Boolean((window as any).Capacitor?.isNativePlatform?.());
        const defaultRedirect = options?.skipBrowserRedirect && isNative
          ? 'pomofocus://oauth/callback'
          : (typeof window !== 'undefined' ? `${window.location.origin}/app` : '/app');
        const redirectUri = options?.redirectTo || defaultRedirect;
        const oauthUrl = `${baseUrl}/auth/v1/authorize?provider=${encodeURIComponent(provider)}&redirect_to=${encodeURIComponent(redirectUri)}${provider === 'google' ? '&prompt=select_account' : ''}`;

        if (typeof window !== 'undefined' && !options?.skipBrowserRedirect) {
          window.location.href = oauthUrl;
        }
        return { data: { provider, url: oauthUrl }, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'Lỗi khởi tạo OAuth' } };
      }
    },

    signOut: async (options?: { scope?: 'global' | 'local' | 'others' }) => {
      if (typeof window !== 'undefined' && options?.scope !== 'others') {
        idTokenAuthEpoch++;
        localStorage.removeItem('sb_auth_session');
        localStorage.removeItem('pomodoro_study_auth_session');
        authSubscribers.forEach((cb) => {
          try {
            cb('SIGNED_OUT', null);
          } catch {}
        });
        if ((window as any).Capacitor?.getPlatform?.() === 'android') {
          void import('../services/nativeGoogleAuth').then(({ nativeGoogleAuth }) => nativeGoogleAuth.clearCredentialState()).catch(() => {});
        }
      }
      return { error: null };
    },

    updateUser: async (attributes?: { password?: string; email?: string; data?: Record<string, any> }) => {
      try {
        const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
        const token = getRestAuthToken();
        if (!token || token === SUPABASE_ANON_KEY) {
          return { data: { user: null }, error: { message: 'Phiên đăng nhập chưa hợp lệ để cập nhật tài khoản.' } };
        }
        const res = await fetch(`${baseUrl}/auth/v1/user`, {
          method: 'PUT',
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(attributes || {})
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            data: { user: null },
            error: { message: data.msg || data.error_description || data.message || `HTTP ${res.status}` }
          };
        }
        const updatedUser = data.user || data;
        if (typeof window !== 'undefined' && window.localStorage && updatedUser?.id) {
          try {
            const raw = localStorage.getItem('sb_auth_session');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed && parsed.user) {
                parsed.user = { ...parsed.user, ...updatedUser };
                localStorage.setItem('sb_auth_session', JSON.stringify(parsed));
              }
            }
          } catch {}
        }
        return { data: { user: updatedUser }, error: null };
      } catch (err: any) {
        return { data: { user: null }, error: { message: err?.message || 'Lỗi mạng khi cập nhật tài khoản.' } };
      }
    },

    verifyOtp: async (params: {
      email?: string;
      phone?: string;
      token: string;
      type: 'recovery' | 'email' | 'magiclink' | 'signup' | 'invite' | 'email_change' | 'sms';
    }) => {
      const epoch = ++idTokenAuthEpoch;
      try {
        const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
        const res = await fetch(`${baseUrl}/auth/v1/verify`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_ANON_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(params)
        });
        const data = await res.json().catch(() => ({}));
        if (epoch !== idTokenAuthEpoch) {
          return { data: { user: null, session: null }, error: { message: 'Đăng nhập đã được hủy.' } };
        }
        if (!res.ok) {
          return {
            data: { user: null, session: null },
            error: { message: data.msg || data.error_description || data.message || `HTTP ${res.status}` }
          };
        }
        if (data.access_token && typeof window !== 'undefined' && window.localStorage) {
          data.expires_at ||= Math.floor(Date.now() / 1000) + (data.expires_in || 3600);
          localStorage.setItem('sb_auth_session', JSON.stringify(data));
          authSubscribers.forEach((cb) => {
            try { cb('SIGNED_IN', data); } catch {}
          });
        }
        return {
          data: { session: data.access_token ? data : null, user: data.user || data },
          error: null
        };
      } catch (err: any) {
        return {
          data: { user: null, session: null },
          error: { message: err?.message || 'Lỗi mạng khi xác minh OTP.' }
        };
      }
    },

    resetPasswordForEmail: async (email: string, options?: { redirectTo?: string }) => {
      try {
        const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
        const url = `${baseUrl}/auth/v1/recover`;
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'apikey': SUPABASE_ANON_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            email,
            gotrue_meta_security: {},
            redirect_to: options?.redirectTo
          })
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ message: 'Recovery failed' }));
          return { data: null, error: err };
        }
        return { data: {}, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'Error sending recovery email' } };
      }
    },

    getSession: async () => {
      if (typeof window === 'undefined') return { data: { session: null }, error: null };

      // 1. Kiểm tra URL hash fragment nếu vừa chuyển hướng từ Google OAuth
      const oauthSession = parseOAuthHashSession();
      if (oauthSession) {
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        if (window.localStorage) {
          localStorage.setItem('sb_auth_session', JSON.stringify(oauthSession));
        }
        return { data: { session: oauthSession }, error: null };
      }
      if (pendingOAuthUserInfoPromise) {
        const resolved = await pendingOAuthUserInfoPromise;
        if (resolved) {
          return { data: { session: resolved }, error: null };
        }
      }

      // 2. Đọc session đã lưu trong localStorage
      const raw = localStorage.getItem('sb_auth_session') || localStorage.getItem('pomodoro_study_auth_session');
      if (!raw) return { data: { session: null }, error: null };
      try {
        const parsed = JSON.parse(raw);
        const session = parsed.access_token ? parsed : {
          access_token: parsed.token || '',
          user: {
            id: parsed.id,
            email: parsed.email,
            user_metadata: {
              full_name: parsed.displayName,
              name: parsed.displayName,
              avatar_url: parsed.avatarUrl,
              picture: parsed.avatarUrl,
              ...parsed.user_metadata,
            },
            ...parsed,
          }
        };
        if (session.refresh_token && sessionExpiresSoon(session)) return refreshStoredSession(session, raw);
        return { data: { session }, error: null };
      } catch {
        return { data: { session: null }, error: null };
      }
    },

    getUser: async () => {
      const { data } = await supabase.auth.getSession();
      return { data: { user: data.session?.user || null }, error: null };
    },

    onAuthStateChange: (callback: (event: string, session: any) => void) => {
      authSubscribers.add(callback);

      if (typeof window !== 'undefined') {
        const oauthSession = parseOAuthHashSession();
        if (oauthSession) {
          if (window.localStorage) {
            localStorage.setItem('sb_auth_session', JSON.stringify(oauthSession));
          }
          setTimeout(() => callback('SIGNED_IN', oauthSession), 0);
          if (window.history && window.history.replaceState) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        } else {
          const raw = localStorage.getItem('sb_auth_session') || localStorage.getItem('pomodoro_study_auth_session');
          if (raw) {
            try {
              const parsed = JSON.parse(raw);
              const session = parsed.access_token ? parsed : {
                access_token: parsed.token || '',
                user: {
                  id: parsed.id,
                  email: parsed.email,
                  user_metadata: {
                    full_name: parsed.displayName,
                    name: parsed.displayName,
                    avatar_url: parsed.avatarUrl,
                    picture: parsed.avatarUrl,
                    ...parsed.user_metadata,
                  },
                  ...parsed,
                }
              };
              setTimeout(() => callback('INITIAL_SESSION', session), 0);
            } catch {}
          }
        }
      }

      return {
        data: {
          subscription: {
            unsubscribe: () => {
              authSubscribers.delete(callback);
            }
          }
        }
      };
    }
  },

  from: (table: string) => {
    const getHeaders = (extra: Record<string, string> = {}) => {
      const token = getRestAuthToken();
      return {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${token}`,
        ...extra,
      };
    };

    return {
      select: (columns: string = '*') => {
        const filters: Array<{ col: string; op: string; val: any }> = [];
        let orderClause: { col: string; ascending: boolean } | null = null;
        let limitVal: number | null = null;

        const execute = async () => {
          try {
            const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
            let url = `${baseUrl}/rest/v1/${table}?select=${encodeURIComponent(columns)}`;
            for (const f of filters) {
              url += `&${encodeURIComponent(f.col)}=${f.op}.${encodeURIComponent(f.val)}`;
            }
            if (orderClause) {
              url += `&order=${encodeURIComponent(orderClause.col)}.${orderClause.ascending ? 'asc' : 'desc'}`;
            }
            if (limitVal !== null) {
              url += `&limit=${limitVal}`;
            }

            const res = await fetch(url, { headers: getHeaders({ 'Content-Type': 'application/json' }) });
            if (!res.ok) {
              let errBody: any;
              try { errBody = await res.json(); } catch { errBody = { message: `HTTP ${res.status}` }; }
              return { data: null, error: errBody };
            }
            const data = await res.json();
            return { data, error: null };
          } catch (err: any) {
            return { data: null, error: { message: err?.message || 'Network error' } };
          }
        };

        const queryBuilder = {
          eq: (column: string, value: any) => {
            filters.push({ col: column, op: 'eq', val: value });
            return queryBuilder;
          },
          neq: (column: string, value: any) => {
            filters.push({ col: column, op: 'neq', val: value });
            return queryBuilder;
          },
          lt: (column: string, value: any) => {
            filters.push({ col: column, op: 'lt', val: value });
            return queryBuilder;
          },
          lte: (column: string, value: any) => {
            filters.push({ col: column, op: 'lte', val: value });
            return queryBuilder;
          },
          gt: (column: string, value: any) => {
            filters.push({ col: column, op: 'gt', val: value });
            return queryBuilder;
          },
          gte: (column: string, value: any) => {
            filters.push({ col: column, op: 'gte', val: value });
            return queryBuilder;
          },
          order: (column: string, options?: { ascending?: boolean }) => {
            orderClause = { col: column, ascending: options?.ascending !== false };
            return queryBuilder;
          },
          limit: (n: number) => {
            limitVal = n;
            return queryBuilder;
          },
          single: async (): Promise<{ data: any; error: any }> => {
            limitVal = 1;
            const res = await execute();
            if (res.error) return res;
            const item = Array.isArray(res.data) && res.data.length > 0 ? res.data[0] : null;
            return { data: item, error: null };
          },
          maybeSingle: async (): Promise<{ data: any; error: any }> => {
            limitVal = 1;
            const res = await execute();
            if (res.error) return { data: null, error: null };
            const item = Array.isArray(res.data) && res.data.length > 0 ? res.data[0] : null;
            return { data: item, error: null };
          },
          then: (onfulfilled?: (value: { data: any; error: any }) => any, onrejected?: (reason: any) => any) => {
            return execute().then(onfulfilled, onrejected);
          }
        };
        return queryBuilder;
      },

      insert: async (rows: any | any[]): Promise<{ data: any; error: any }> => {
        try {
          const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
          const url = `${baseUrl}/rest/v1/${table}`;
          const bodyData = Array.isArray(rows) ? rows : [rows];
          const res = await fetch(url, {
            method: 'POST',
            headers: getHeaders({
              'Content-Type': 'application/json',
              'Prefer': 'return=representation'
            }),
            body: JSON.stringify(bodyData)
          });
          if (!res.ok) {
            let errBody: any;
            try { errBody = await res.json(); } catch { errBody = { message: `HTTP ${res.status}` }; }
            return {
              data: null,
              error: {
                status: res.status,
                statusCode: String(errBody?.statusCode ?? res.status),
                error: errBody?.error || res.statusText || `HTTP_${res.status}`,
                message: errBody?.message || errBody?.error || `HTTP ${res.status}`
              }
            };
          }
          const data = await res.json().catch(() => null);
          return { data: Array.isArray(rows) ? data : (data?.[0] || rows), error: null };
        } catch (err: any) {
          return { data: null, error: { message: err?.message || 'Network error' } };
        }
      },

      upsert: async (rows: any | any[], options?: { onConflict?: string }): Promise<{ data: any; error: any }> => {
        try {
          const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
          let url = `${baseUrl}/rest/v1/${table}`;
          if (options?.onConflict) {
            url += `?on_conflict=${encodeURIComponent(options.onConflict)}`;
          }
          const bodyData = Array.isArray(rows) ? rows : [rows];
          const res = await fetch(url, {
            method: 'POST',
            headers: getHeaders({
              'Content-Type': 'application/json',
              'Prefer': 'resolution=merge-duplicates,return=representation'
            }),
            body: JSON.stringify(bodyData)
          });
          if (!res.ok) {
            let errBody: any;
            try { errBody = await res.json(); } catch { errBody = { message: `HTTP ${res.status}` }; }
            return {
              data: null,
              error: {
                status: res.status,
                statusCode: String(errBody?.statusCode ?? res.status),
                error: errBody?.error || res.statusText || `HTTP_${res.status}`,
                message: errBody?.message || errBody?.error || `HTTP ${res.status}`
              }
            };
          }
          const data = await res.json().catch(() => null);
          return { data: Array.isArray(rows) ? data : (data?.[0] || rows), error: null };
        } catch (err: any) {
          return { data: null, error: { message: err?.message || 'Network error' } };
        }
      },

      update: (updates: Record<string, any>) => {
        const filters: Array<{ col: string; op: string; val: any }> = [];
        const execute = async () => {
          try {
            const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
            let url = `${baseUrl}/rest/v1/${table}`;
            if (filters.length > 0) {
              const filterStrings = filters.map(f => `${encodeURIComponent(f.col)}=${f.op}.${encodeURIComponent(f.val)}`);
              url += `?${filterStrings.join('&')}`;
            }
            const res = await fetch(url, {
              method: 'PATCH',
              headers: getHeaders({
                'Content-Type': 'application/json',
                'Prefer': 'return=representation'
              }),
              body: JSON.stringify(updates)
            });
            if (!res.ok) {
              let errBody: any;
              try { errBody = await res.json(); } catch { errBody = { message: `HTTP ${res.status}` }; }
              return { data: null, error: errBody };
            }
            const data = await res.json().catch(() => null);
            return { data, error: null };
          } catch (err: any) {
            return { data: null, error: { message: err?.message || 'Network error' } };
          }
        };

        const queryBuilder = {
          eq: (col: string, val: any) => {
            filters.push({ col, op: 'eq', val });
            return queryBuilder;
          },
          then: (onfulfilled?: (value: { data: any; error: any }) => any, onrejected?: (reason: any) => any) => {
            return execute().then(onfulfilled, onrejected);
          },
          catch: (onrejected?: (reason: any) => any) => {
            return execute().catch(onrejected);
          }
        };
        return queryBuilder;
      },

      delete: () => {
        const filters: Array<{ col: string; op: string; val: any }> = [];
        const execute = async () => {
          try {
            const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
            let url = `${baseUrl}/rest/v1/${table}`;
            if (filters.length > 0) {
              const filterStrings = filters.map(f => `${encodeURIComponent(f.col)}=${f.op}.${encodeURIComponent(f.val)}`);
              url += `?${filterStrings.join('&')}`;
            }
            const res = await fetch(url, {
              method: 'DELETE',
              headers: getHeaders({ 'Content-Type': 'application/json' })
            });
            if (!res.ok) {
              let errBody: any;
              try { errBody = await res.json(); } catch { errBody = { message: `HTTP ${res.status}` }; }
              return { data: null, error: errBody };
            }
            return { data: null, error: null };
          } catch (err: any) {
            return { data: null, error: { message: err?.message || 'Network error' } };
          }
        };

        const queryBuilder = {
          eq: (col: string, val: any) => {
            filters.push({ col, op: 'eq', val });
            return queryBuilder;
          },
          then: (onfulfilled?: (value: { data: any; error: any }) => any, onrejected?: (reason: any) => any) => {
            return execute().then(onfulfilled, onrejected);
          },
          catch: (onrejected?: (reason: any) => any) => {
            return execute().catch(onrejected);
          }
        };
        return queryBuilder;
      }
    };
  },

  storage: {
    from: (bucket: string) => ({
      upload: async (filePath: string, file: Blob | File | ArrayBuffer, options?: { contentType?: string; upsert?: boolean }) => {
        try {
          const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
          const cleanPath = filePath.replace(/^\/+/, '');
          const url = `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${cleanPath}`;

          let contentType = options?.contentType;
          if (!contentType && typeof File !== 'undefined' && file instanceof File) {
            contentType = file.type;
          }
          if (!contentType) {
            contentType = 'application/octet-stream';
          }

          let token = getRestAuthToken();
          if (typeof supabase.auth?.getSession === 'function') {
            try {
              const { data: sessData } = await supabase.auth.getSession();
              const candidate = sessData?.session?.access_token;
              if (typeof candidate === 'string' && candidate.split('.').length === 3) {
                token = candidate;
              }
            } catch {}
          }

          const res = await fetch(url, {
            method: 'POST',
            headers: {
              'apikey': SUPABASE_ANON_KEY,
              'Authorization': `Bearer ${token}`,
              'Content-Type': contentType,
              'x-upsert': options?.upsert ? 'true' : 'false'
            },
            body: file
          });

          if (!res.ok) {
            let errBody: any;
            try { errBody = await res.json(); } catch { errBody = { message: `HTTP ${res.status}` }; }
            return {
              data: null,
              error: {
                status: res.status,
                statusCode: String(errBody?.statusCode ?? res.status),
                error: errBody?.error || res.statusText || `HTTP_${res.status}`,
                message: errBody?.message || errBody?.error || `HTTP ${res.status}`
              }
            };
          }
          const data = await res.json().catch(() => ({ Key: `${bucket}/${cleanPath}` }));
          return { data, error: null };
        } catch (err: any) {
          return { data: null, error: { message: err?.message || 'Storage upload error' } };
        }
      },
      getPublicUrl: (filePath: string) => {
        const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
        const cleanPath = filePath.replace(/^\/+/, '');
        return {
          data: {
            publicUrl: `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${cleanPath}`
          }
        };
      }
    })
  }
};
