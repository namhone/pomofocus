import { describe, it, expect, vi } from 'vitest';
import { attachCapacitorListener } from '../../src/utils/capacitorListeners';

describe('attachCapacitorListener safety', () => {
  it('handles synchronous PluginListenerHandle return (no .then) without throwing', async () => {
    const remove = vi.fn();
    const syncPlugin = {
      addListener: vi.fn((_evt: string, _cb: (data: any) => void) => ({ remove })),
    };

    const handle = await attachCapacitorListener(syncPlugin, 'appUrlOpen', () => {});
    expect(syncPlugin.addListener).toHaveBeenCalledTimes(1);
    expect(handle).toEqual({ remove });
    handle?.remove?.();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('handles Promise<PluginListenerHandle> return cleanly', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const asyncPlugin = {
      addListener: vi.fn(async (_evt: string, _cb: (data: any) => void) => ({ remove })),
    };

    const handle = await attachCapacitorListener(asyncPlugin, 'appStateChange', () => {});
    expect(asyncPlugin.addListener).toHaveBeenCalledTimes(1);
    expect(handle).toEqual({ remove });
    await handle?.remove?.();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('returns null safely when plugin or addListener is missing', async () => {
    expect(await attachCapacitorListener(null, 'appUrlOpen', () => {})).toBeNull();
    expect(await attachCapacitorListener({}, 'appUrlOpen', () => {})).toBeNull();
  });
});
