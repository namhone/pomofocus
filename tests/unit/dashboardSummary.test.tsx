import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DashboardView, computeTrendChartData } from '../../src/components/DashboardView';
import type { FocusSessionRecord } from '../../src/types/timer';

const mocks = vi.hoisted(() => ({ sessions: vi.fn(), tasks: vi.fn(), navigate: vi.fn() }));
vi.mock('../../src/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/db')>();
  return {
    ...actual,
    db: {
      ...actual.db,
      focus_sessions: { ...actual.db.focus_sessions, toArray: mocks.sessions },
      tasks: { ...actual.db.tasks, toArray: mocks.tasks }
    }
  };
});
vi.mock('../../src/services/router', () => ({ useRouter: () => ({ navigate: mocks.navigate }) }));
vi.mock('../../src/components/mobile/MobileSubViewLayout', () => ({
  MobileSubViewLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>
}));

const session = (dateString: string, durationMinutes: number, phase: FocusSessionRecord['phase'] = 'pomodoro'): FocusSessionRecord => ({
  id: `${dateString}-${durationMinutes}-${phase}`, dateString, durationMinutes, phase,
  completedAt: new Date(`${dateString}T12:00:00+07:00`).getTime()
});

describe('Dashboard selected-period summary', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-04T12:00:00+07:00'));
    mocks.tasks.mockResolvedValue([]);
    mocks.sessions.mockResolvedValue([
      session('2026-10-30', 40), session('2026-11-02', 50), session('2026-11-04', 25),
      session('2026-11-04', 10, 'shortBreak'), session('2026-10-01', 100)
    ]);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it('updates minutes, focus-only counts, dates and pressed state with the existing filters', async () => {
    render(<DashboardView />);
    await waitFor(() => expect(screen.getByTestId('selected-focus-minutes').textContent).toBe('115'));
    expect(screen.getByTestId('selected-focus-sessions').textContent).toBe('3');
    expect(screen.getByRole('status').textContent).toContain('29/10/2026 – 04/11/2026');
    fireEvent.click(screen.getByRole('button', { name: 'Tuần này' }));
    expect(screen.getByTestId('selected-focus-minutes').textContent).toBe('75');
    expect(screen.getByTestId('selected-focus-sessions').textContent).toBe('2');
    expect(screen.getByRole('button', { name: 'Tuần này' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '7 ngày qua' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('status').textContent).toContain('02/11/2026 – 08/11/2026');
    fireEvent.click(screen.getByRole('button', { name: 'Tháng này' }));
    expect(screen.getByTestId('selected-focus-minutes').textContent).toBe('75');
    expect(screen.getByRole('status').textContent).toContain('01/11/2026 – 30/11/2026');
    const bar = screen.getByRole('listitem', { name: /Tuần 1, 01\/11\/2026 đến 07\/11\/2026: 75 phút, 2 phiên/ });
    bar.focus();
    expect(document.activeElement).toBe(bar);
  });

  it('distinguishes loading from a truly empty period and hides empty chart bars', async () => {
    let resolve!: (value: FocusSessionRecord[]) => void;
    mocks.sessions.mockReturnValue(new Promise<FocusSessionRecord[]>(r => { resolve = r; }));
    render(<DashboardView />);
    expect(screen.getByRole('status').textContent).toContain('Đang tải');
    expect(screen.queryByTestId('selected-focus-minutes')).toBeNull();
    resolve([session('2026-10-01', 100)]);
    await waitFor(() => expect(screen.getByTestId('selected-focus-minutes').textContent).toBe('0'));
    expect(screen.getByRole('status').textContent).toContain('Chưa có phiên tập trung trong khoảng thời gian này');
    expect(screen.queryByRole('list', { name: 'Chi tiết thời gian tập trung' })).toBeNull();
  });

  it('shows read failures rather than reporting zero focus', async () => {
    mocks.sessions.mockRejectedValue(new Error('fixture read failure'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<DashboardView />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Chưa tải được thống kê'));
    expect(screen.queryByTestId('selected-focus-minutes')).toBeNull();
  });

  it('keeps Space on a filter from triggering a global workspace shortcut', async () => {
    render(<DashboardView />);
    await screen.findByTestId('selected-focus-minutes');
    const shortcut = vi.fn((event: KeyboardEvent) => event.preventDefault());
    window.addEventListener('keydown', shortcut);
    try {
      const filter = screen.getByRole('button', { name: 'Tháng này' });
      const event = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
      fireEvent(filter, event);
      expect(shortcut).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    } finally {
      window.removeEventListener('keydown', shortcut);
    }
  });

  it('keeps Vietnam month/week boundaries at midnight and includes leap day', () => {
    const midnight = new Date('2028-02-29T17:30:00Z'); // March 1 in Vietnam
    const month = computeTrendChartData([session('2028-02-29', 25), session('2028-03-01', 50)], 'month', midnight);
    expect(month[0]).toMatchObject({ dateKey: '2028-03-01', minutes: 50 });
    expect(month[4].endDateKey).toBe('2028-03-31');
    const feb = computeTrendChartData([session('2028-02-29', 25)], 'month', new Date('2028-02-29T05:00:00Z'));
    expect(feb[4]).toMatchObject({ dateKey: '2028-02-29', endDateKey: '2028-02-29', minutes: 25 });
    const week = computeTrendChartData([], 'week', new Date('2026-11-01T18:00:00Z'));
    expect(week[0]).toMatchObject({ dateKey: '2026-11-02', isToday: true });
  });
});
