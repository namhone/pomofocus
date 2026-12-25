export type AppToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface AppToastItem {
  id: number;
  message: string;
  variant: AppToastVariant;
}

type ToastListener = (items: AppToastItem[]) => void;

let nextToastId = 1;
let currentToasts: AppToastItem[] = [];
const listeners = new Set<ToastListener>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit() {
  const snapshot = [...currentToasts];
  listeners.forEach((listener) => listener(snapshot));
}

export function dismissAppToast(id: number): void {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
  const next = currentToasts.filter((t) => t.id !== id);
  if (next.length !== currentToasts.length) {
    currentToasts = next;
    emit();
  }
}

export function showAppToast(
  message: string,
  variant: AppToastVariant = 'info',
  durationMs = 4000
): number {
  const id = nextToastId++;
  // Keep stack compact (latest 3 visible)
  currentToasts = [...currentToasts.slice(-2), { id, message, variant }];
  emit();

  if (durationMs > 0) {
    const timer = setTimeout(() => dismissAppToast(id), durationMs);
    timers.set(id, timer);
  }
  return id;
}

export function subscribeAppToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  listener([...currentToasts]);
  return () => {
    listeners.delete(listener);
  };
}
