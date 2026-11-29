export interface CapacitorListenerHandle {
  remove?: () => void | Promise<void>;
}

export interface ListenerCapablePlugin<T = any> {
  addListener?: (
    eventName: string,
    callback: (data: T) => void
  ) => Promise<CapacitorListenerHandle> | CapacitorListenerHandle;
}

/**
 * Safely attaches a Capacitor/native plugin listener whether `addListener`
 * returns a Promise<PluginListenerHandle> or a synchronous PluginListenerHandle.
 */
export async function attachCapacitorListener<T = any>(
  plugin: ListenerCapablePlugin<T> | null | undefined,
  eventName: string,
  callback: (data: T) => void
): Promise<CapacitorListenerHandle | null> {
  if (!plugin || typeof plugin.addListener !== 'function') return null;
  try {
    const result = plugin.addListener(eventName, callback);
    if (result && typeof (result as Promise<CapacitorListenerHandle>).then === 'function') {
      return (await result) ?? null;
    }
    return (result as CapacitorListenerHandle) ?? null;
  } catch {
    return null;
  }
}
