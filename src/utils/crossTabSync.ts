export type CrossTabSyncEventType = 'NOTES_SYNC' | 'TASKS_SYNC' | 'DAILY_STATS_SYNC';

export interface CrossTabSyncMessage<T = any> {
  type: CrossTabSyncEventType;
  tabId: string;
  timestamp: number;
  payload: T;
}

const CHANNEL_NAME = 'pomofocus_workspace_sync_v1';
const STORAGE_KEY = 'pomofocus_cross_tab_event_v1';

const TAB_ID = `tab_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;

type Listener = (msg: CrossTabSyncMessage) => void;

const listeners = new Set<Listener>();
const seenMessageKeys = new Set<string>();
let initialized = false;
let channel: BroadcastChannel | null = null;

function recordSeen(msg: CrossTabSyncMessage): boolean {
  const key = `${msg.type}:${msg.tabId}:${msg.timestamp}:${JSON.stringify(msg.payload)?.slice(0, 80) || ''}`;
  if (seenMessageKeys.has(key)) return false;
  seenMessageKeys.add(key);
  if (seenMessageKeys.size > 200) {
    const first = seenMessageKeys.values().next().value;
    if (first) seenMessageKeys.delete(first);
  }
  return true;
}

function dispatchInbound(raw: any): void {
  if (!raw || typeof raw !== 'object') return;
  if (!raw.type || !raw.tabId || raw.tabId === TAB_ID) return;
  if (!recordSeen(raw as CrossTabSyncMessage)) return;
  listeners.forEach((fn) => {
    try {
      fn(raw as CrossTabSyncMessage);
    } catch (err) {
      console.warn('[CrossTabSync] Listener error:', err);
    }
  });
}

function ensureInitialized(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if ('BroadcastChannel' in window) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event) => {
        dispatchInbound(event.data);
      };
    } catch {
      channel = null;
    }
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue);
      dispatchInbound(parsed);
    } catch {
      // Ignore malformed cross-tab payloads
    }
  });
}

export function getCrossTabId(): string {
  return TAB_ID;
}

export function publishCrossTabSync<T = any>(type: CrossTabSyncEventType, payload: T): void {
  if (typeof window === 'undefined') return;
  ensureInitialized();

  const message: CrossTabSyncMessage<T> = {
    type,
    tabId: TAB_ID,
    timestamp: Date.now(),
    payload,
  };

  if (channel) {
    try {
      channel.postMessage(message);
    } catch {
      // Fall back to storage event below
    }
  }

  try {
    if (window.localStorage) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(message));
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function subscribeCrossTabSync(
  type: CrossTabSyncEventType,
  handler: (payload: any, message: CrossTabSyncMessage) => void
): () => void {
  ensureInitialized();
  const wrapped: Listener = (msg) => {
    if (msg.type === type) {
      handler(msg.payload, msg);
    }
  };
  listeners.add(wrapped);
  return () => {
    listeners.delete(wrapped);
  };
}
