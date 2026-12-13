import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { db } from '../../src/db';
import { TasksWidget } from '../../src/components/TasksWidget';
import { PlatformHeader } from '../../src/components/PlatformHeader';
import { useTimerStore } from '../../src/stores/useTimerStore';
import { useTaskStore } from '../../src/stores/useTaskStore';
import { useLayoutStore, DEFAULT_WIDGETS } from '../../src/stores/useLayoutStore';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { getVietnamTodayDateKey } from '../../src/utils/timezone';

describe('Handoff Integration Regression Fixes (POMO-03, 05, 06, 07, 09)', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    try {
      await db.focus_sessions.clear();
      await db.tasks.clear();
      await db.projects.clear();
    } catch {}

    useTimerStore.setState({
      phase: 'pomodoro',
      status: 'idle',
      currentRound: 1,
      remainingMs: 25 * 60 * 1000,
      dailyProgress: 0,
      todayFocusMinutes: 0,
      linkedTaskId: null,
      linkedTaskTitle: null
    });

    useTaskStore.setState({
      tasks: [],
      projects: [],
      activeTaskId: null,
      selectedProjectId: null,
      statusFilter: 'all',
      isLoading: false
    });

    useLayoutStore.setState({
      widgets: structuredClone(DEFAULT_WIDGETS),
      highestZIndex: 14,
      isHeaderExpanded: false
    });

    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoggedIn: false
    });
  });

  it('POMO-03: TasksWidget reads actual 1-minute session log duration from db.focus_sessions when todayFocusMinutes is 0', async () => {
    await db.focus_sessions.put({
      id: 'sess-custom-1m',
      taskId: 't-1m',
      taskTitle: 'Sprint 1 phút',
      phase: 'pomodoro',
      durationMinutes: 1,
      completedAt: Date.now(),
      dateString: getVietnamTodayDateKey(),
      synced: false
    });

    // Simulate reload/task-count hydration where pomodoroMinutes returned to 25 and todayFocusMinutes hasn't hydrated yet
    useTimerStore.setState({
      dailyProgress: 1,
      todayFocusMinutes: 0,
      settings: {
        ...useTimerStore.getState().settings,
        pomodoroMinutes: 25
      }
    });

    useTaskStore.setState({
      tasks: [
        {
          id: 't-1m',
          userId: 'guest',
          title: 'Sprint 1 phút',
          description: '',
          projectId: null,
          tagIds: [],
          priority: 'p2',
          status: 'completed',
          estimatedPomodoros: 1,
          completedPomodoros: 1,
          deadline: null,
          repeat: 'none',
          orderIndex: 1,
          createdAt: 1000,
          updatedAt: 1000,
          deletedAt: null
        }
      ]
    });

    render(<TasksWidget />);
    expect(await screen.findByText(/Hôm nay: 1 phiên • 1 phút/i)).toBeDefined();
    expect(screen.queryByText(/25 phút/)).toBeNull();
  });

  it('POMO-06: DockBar toggleWidget("spaces") and toggleWidget("sounds") avoid overlapping Tasks/Timer on 1280x800', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });

    useLayoutStore.getState().toggleWidget('spaces');
    const afterSpaces = useLayoutStore.getState().widgets;
    const overlapTasks = Math.max(
      0,
      Math.min(afterSpaces.spaces.x + afterSpaces.spaces.width, afterSpaces.tasks.x + afterSpaces.tasks.width) -
        Math.max(afterSpaces.spaces.x, afterSpaces.tasks.x)
    );
    const overlapTimer = Math.max(
      0,
      Math.min(afterSpaces.spaces.x + afterSpaces.spaces.width, afterSpaces.timer.x + afterSpaces.timer.width) -
        Math.max(afterSpaces.spaces.x, afterSpaces.timer.x)
    );
    expect(overlapTasks).toBe(0);
    expect(overlapTimer).toBe(0);

    useLayoutStore.getState().toggleWidget('sounds');
    const afterSounds = useLayoutStore.getState().widgets;
    const soundsOverlapTasksX = Math.max(
      0,
      Math.min(afterSounds.sounds.x + afterSounds.sounds.width, afterSounds.tasks.x + afterSounds.tasks.width) -
        Math.max(afterSounds.sounds.x, afterSounds.tasks.x)
    );
    const soundsOverlapTasksY = Math.max(
      0,
      Math.min(afterSounds.sounds.y + afterSounds.sounds.height, afterSounds.tasks.y + afterSounds.tasks.height) -
        Math.max(afterSounds.sounds.y, afterSounds.tasks.y)
    );
    expect(Math.min(soundsOverlapTasksX, soundsOverlapTasksY)).toBe(0);
  });

  it('POMO-07: Guest Credits button outside /app exposes matching aria-label and title (never "Mở Trợ lý AI Companion")', () => {
    window.history.pushState({}, '', '/');
    render(<PlatformHeader />);

    const btn = screen.getByTestId('header-ai-btn');
    expect(btn.getAttribute('aria-label')).toBe('Xem số dư và nạp AI Credits');
    expect(btn.getAttribute('title')).toContain('Xem số dư & nạp AI Credits');
    expect(btn.getAttribute('title')).not.toContain('Mở Trợ lý AI Companion');
  });

  it('POMO-09: Task completion checkbox uses accessible task title and peer-focus-visible ring for keyboard navigation', async () => {
    useTaskStore.setState({
      tasks: [
        {
          id: 'kb-1',
          userId: 'guest',
          title: 'Đọc tài liệu Vite',
          description: '',
          projectId: null,
          tagIds: [],
          priority: 'p1',
          status: 'todo',
          estimatedPomodoros: 1,
          completedPomodoros: 0,
          deadline: null,
          repeat: 'none',
          orderIndex: 1,
          createdAt: 1000,
          updatedAt: 1000,
          deletedAt: null
        }
      ]
    });

    render(<TasksWidget />);
    const checkbox = await screen.findByRole('checkbox', { name: 'Đánh dấu hoàn thành: Đọc tài liệu Vite' });
    expect(checkbox.className).toContain('peer');

    await waitFor(() => {
      const sibling = checkbox.nextElementSibling as HTMLElement | null;
      expect(sibling?.getAttribute('aria-hidden')).toBe('true');
      expect(sibling?.className).toContain('peer-focus-visible:ring-2');
    });
  });
});
