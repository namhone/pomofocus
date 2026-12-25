import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { AppToastItem, dismissAppToast, showAppToast, subscribeAppToasts } from '../../src/utils/appToast';

function walkSrc(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSrc(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

describe('P2 Non-Blocking Toasts & Dev-Gated Logging', () => {
  let latest: AppToastItem[] = [];

  beforeEach(() => {
    const unsub = subscribeAppToasts((items) => {
      latest = items;
    });
    for (const item of latest) dismissAppToast(item.id);
    unsub();
  });

  it('appToast queues, caps stack at 3, and dismisses cleanly', () => {
    const unsub = subscribeAppToasts((items) => {
      latest = items;
    });
    const id1 = showAppToast('Msg 1', 'info', 0);
    showAppToast('Msg 2', 'success', 0);
    showAppToast('Msg 3', 'warning', 0);
    const id4 = showAppToast('Msg 4', 'error', 0);

    expect(latest.map((i) => i.message)).toEqual(['Msg 2', 'Msg 3', 'Msg 4']);
    dismissAppToast(id1);
    expect(latest).toHaveLength(3);
    dismissAppToast(id4);
    expect(latest.map((i) => i.message)).toEqual(['Msg 2', 'Msg 3']);
    unsub();
  });

  it('src/ contains zero blocking native alert() calls', () => {
    const files = walkSrc(path.resolve(__dirname, '../../src'));
    const offenders: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf-8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^\s*\/\//.test(line)) return;
        if (/(?<![.\w])alert\(/.test(line)) {
          offenders.push(`${path.basename(file)}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it('src/ contains zero ungated console.log() calls', () => {
    const files = walkSrc(path.resolve(__dirname, '../../src'));
    const offenders: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf-8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^\s*\/\//.test(line)) return;
        if (line.includes('console.log(') && !line.includes('import.meta.env.DEV')) {
          offenders.push(`${path.basename(file)}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
