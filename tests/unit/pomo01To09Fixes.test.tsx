import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { db } from '../../src/db';
import { supabase } from '../../src/lib/supabase';
import { NoteCloudService } from '../../src/services/noteCloudService';
import { formatSupabaseStorageError } from '../../src/services/avatarUploadService';
import { useNoteStore } from '../../src/stores/useNoteStore';
import { useTaskStore } from '../../src/stores/useTaskStore';
import { useTimerStore } from '../../src/stores/useTimerStore';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useLayoutStore, DEFAULT_WIDGETS } from '../../src/stores/useLayoutStore';
import { TasksWidget } from '../../src/components/TasksWidget';
import { CalendarWidget } from '../../src/components/CalendarWidget';
import { LandingPage } from '../../src/components/LandingPage';
import { PlatformHeader } from '../../src/components/PlatformHeader';
import { WidgetContainer } from '../../src/components/WidgetContainer';
import { getVietnamTodayDateKey } from '../../src/utils/timezone';

describe('POMO-01 to POMO-09 Fixes & Apple HIG / WCAG 2.2 AA Verification', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    try {
      await db.notes.clear();
      await db.tasks.clear();
      await db.projects.clear();
      await db.focus_sessions.clear();
    } catch {}

    useNoteStore.setState({
      notes: [],
      activeNoteId: null,
      saveStatus: 'saved',
      isLoading: false,
      dirtyFieldsByNoteId: {},
      baseUpdatedAtByNoteId: {},
      baseSnapshotsByNoteId: {},
      conflictsByNoteId: {}
    });

    useTaskStore.setState({
      tasks: [],
      projects: [],
      activeTaskId: null,
      selectedProjectId: null,
      statusFilter: 'all',
      isLoading: false
    });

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

    useLayoutStore.setState({
      widgets: structuredClone(DEFAULT_WIDGETS),
      isMobile: false,
      isEcoMode: false
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('POMO-01: Note field-level patch & updated_at conflict protection', () => {
    it('merges disjoint title and body edits without overwriting the other tab field', async () => {
      const updatePayloads: any[] = [];
      const remoteRow = {
        id: 'note-1',
        user_id: 'user-1',
        title: 'Old Title',
        content_markdown: 'Edited by Tab B concurrently',
        created_at: new Date(1000).toISOString(),
        updated_at: new Date(2000).toISOString(),
        deleted_at: null
      };

      const fromSpy = vi.spyOn(supabase, 'from').mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: remoteRow, error: null })
            })
          })
        }),
        update: (payload: any) => {
          updatePayloads.push(payload);
          return {
            eq: () => ({
              eq: async () => ({
                data: [{ ...remoteRow, ...payload }],
                error: null
              })
            })
          };
        }
      }) as any);

      const res = await NoteCloudService.patchNoteFields(
        'note-1',
        'user-1',
        { title: 'New Title From Tab A' },
        1000,
        3000,
        { title: 'Old Title', contentMarkdown: 'Initial Body' }
      );

      expect(fromSpy).toHaveBeenCalledWith('notes');
      expect(updatePayloads).toHaveLength(1);
      expect(updatePayloads[0]).toHaveProperty('title', 'New Title From Tab A');
      expect(updatePayloads[0]).not.toHaveProperty('content_markdown');
      expect(res.status).toBe('patched');
      if (res.status === 'patched') {
        expect(res.note.title).toBe('New Title From Tab A');
        expect(res.note.contentMarkdown).toBe('Edited by Tab B concurrently');
      }
    });

    it('detects overlapping field conflict instead of silently clobbering 2-tab body edits', async () => {
      const baseNote = {
        id: 'note-conflict',
        userId: 'user-1',
        title: 'Doc 1',
        contentMarkdown: 'V1',
        linkedTaskId: null,
        linkedProjectId: null,
        createdAt: 1000,
        updatedAt: 1000,
        deletedAt: null,
        synced: true
      };
      await db.notes.put(baseNote);

      useAuthStore.setState({ user: { id: 'user-1', email: 'test@example.com' } as any });
      useNoteStore.setState({
        notes: [baseNote],
        activeNoteId: baseNote.id,
        baseUpdatedAtByNoteId: { [baseNote.id]: 1000 },
        baseSnapshotsByNoteId: { [baseNote.id]: { title: 'Doc 1', contentMarkdown: 'V1' } },
        dirtyFieldsByNoteId: {},
        conflictsByNoteId: {}
      });

      const remoteRow = {
        id: baseNote.id,
        user_id: 'user-1',
        title: 'Doc 1',
        content_markdown: 'Remote Tab 2 Body',
        created_at: new Date(1000).toISOString(),
        updated_at: new Date(5000).toISOString(),
        deleted_at: null
      };

      vi.spyOn(supabase, 'from').mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: remoteRow, error: null })
            })
          })
        })
      }) as any);

      useNoteStore.getState().updateNoteBody(baseNote.id, 'Local Tab 1 Body');
      await useNoteStore.getState().saveNow(baseNote.id);

      const state = useNoteStore.getState();
      expect(state.saveStatus).toBe('conflict');
      expect(state.conflictsByNoteId[baseNote.id]).toBeDefined();
      expect(state.conflictsByNoteId[baseNote.id].conflictingFields).toContain('contentMarkdown');
      expect(state.conflictsByNoteId[baseNote.id].remoteNote.contentMarkdown).toBe('Remote Tab 2 Body');

      await useNoteStore.getState().resolveConflict(baseNote.id, 'accept_remote');
      expect(useNoteStore.getState().conflictsByNoteId[baseNote.id]).toBeUndefined();
      expect(useNoteStore.getState().notes[0].contentMarkdown).toBe('Remote Tab 2 Body');
    });
  });

  describe('POMO-02: Supabase Storage error mapping & 3-part JWT preservation', () => {
    it('maps explicit Supabase Storage HTTP/RLS error codes clearly', () => {
      expect(formatSupabaseStorageError({ statusCode: '404', message: 'Bucket not found' })).toEqual(
        expect.objectContaining({ code: '404' })
      );
      expect(formatSupabaseStorageError({ statusCode: '401', message: 'Invalid JWT' }).message).toContain('JWT 3 phần');
      expect(formatSupabaseStorageError({ statusCode: '403', message: 'new row violates row-level security policy' }).message).toContain('RLS policy');
      expect(formatSupabaseStorageError({ statusCode: '413', message: 'Payload too large' }).code).toBe('413');
    });

    it('preserves real 3-part JWT in sb_auth_session instead of overwriting with fake 1-part token', () => {
      const realJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2lnbmF0dXJl';
      localStorage.setItem(
        'sb_auth_session',
        JSON.stringify({
          access_token: realJwt,
          refresh_token: 'refresh-real-1',
          user: { id: 'u1', email: 'nam@example.com' }
        })
      );

      supabase.auth.saveSession({
        access_token: 'sb_session_token',
        user: { id: 'u1', email: 'nam@example.com', user_metadata: { full_name: 'Nam' } }
      });

      const stored = JSON.parse(localStorage.getItem('sb_auth_session') || '{}');
      expect(stored.access_token).toBe(realJwt);
      expect(stored.access_token.split('.')).toHaveLength(3);
    });

    it('authService.saveSession also preserves real 3-part JWT in sb_auth_session', async () => {
      const { authService } = await import('../../src/services/authService');
      const realJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2lnbmF0dXJl';
      localStorage.setItem(
        'sb_auth_session',
        JSON.stringify({
          access_token: realJwt,
          refresh_token: 'refresh-real-2',
          expires_at: 9999999999,
          user: { id: 'u1', email: 'nam@example.com' }
        })
      );

      authService.saveSession({
        id: 'u1',
        email: 'nam@example.com',
        displayName: 'Nam',
        avatarUrl: 'https://pgsgmmtpunuttspqcgof.supabase.co/storage/v1/object/public/avatars/u1/a.jpg',
        plan: 'free',
        role: 'user',
        badge: 'Thành viên Free',
        isLifetime: false,
        proExpiresAt: null,
        credits: 50,
        createdAt: 1000
      });

      const stored = JSON.parse(localStorage.getItem('sb_auth_session') || '{}');
      expect(stored.access_token).toBe(realJwt);
      expect(stored.refresh_token).toBe('refresh-real-2');
      expect(stored.access_token.split('.')).toHaveLength(3);
    });

    it('ensureProfileForUser omits removed total_ai_queries column to avoid Supabase 400 schema cache errors', async () => {
      const { ProfileService, localProfileCache } = await import('../../src/services/profileService');
      localProfileCache.clear();
      const upsertPayloads: any[] = [];

      vi.spyOn(supabase, 'from').mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
            single: async () => ({ data: null, error: null })
          })
        }),
        upsert: (payload: any) => {
          upsertPayloads.push(payload);
          return Promise.resolve({ data: [payload], error: null });
        }
      }) as any);

      await ProfileService.ensureProfileForUser({
        id: 'new-user-1',
        email: 'newuser@example.com',
        displayName: 'New User'
      });

      expect(upsertPayloads).toHaveLength(1);
      expect(upsertPayloads[0]).not.toHaveProperty('total_ai_queries');
    });
  });

  describe('POMO-03: Accurate 1-minute Pomodoro duration reporting', () => {
    it('displays 1 phút instead of hardcoded 25 phút after completing a 1-minute Pomodoro', async () => {
      useTimerStore.setState({
        dailyProgress: 1,
        todayFocusMinutes: 1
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
  });

  describe('POMO-04 & POMO-05: Cross-tab BroadcastChannel / storage sync', () => {
    it('syncs task upsert and daily Pomodoro stats immediately from another tab storage event', () => {
      const todayKey = getVietnamTodayDateKey();

      act(() => {
        useTimerStore.getState().init();
      });

      const remoteTask = {
        id: 'remote-task-1',
        userId: 'guest',
        title: 'Task từ Tab 1',
        description: '',
        projectId: null,
        tagIds: [],
        priority: 'p1',
        status: 'todo',
        estimatedPomodoros: 2,
        completedPomodoros: 0,
        deadline: null,
        repeat: 'none',
        orderIndex: 1,
        createdAt: 1000,
        updatedAt: 2000,
        deletedAt: null
      };

      act(() => {
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: 'pomofocus_cross_tab_event_v1',
            newValue: JSON.stringify({
              type: 'TASKS_SYNC',
              tabId: 'remote_tab_a',
              timestamp: Date.now(),
              payload: { action: 'upsert_task', task: remoteTask }
            })
          })
        );

        window.dispatchEvent(
          new StorageEvent('storage', {
            key: 'pomofocus_cross_tab_event_v1',
            newValue: JSON.stringify({
              type: 'DAILY_STATS_SYNC',
              tabId: 'remote_tab_a',
              timestamp: Date.now() + 1,
              payload: {
                dateKey: todayKey,
                dailyProgress: 2,
                todayFocusMinutes: 26,
                taskId: null
              }
            })
          })
        );
      });

      expect(useTaskStore.getState().tasks.some((t) => t.id === 'remote-task-1')).toBe(true);
      expect(useTimerStore.getState().dailyProgress).toBe(2);
      expect(useTimerStore.getState().todayFocusMinutes).toBe(26);
    });
  });

  describe('POMO-06 & Apple HIG Materials: No initial/open overlap, click-to-front & reduced transparency', () => {
    it('positions Spaces and Sounds outside Tasks/Timer columns when opened on 1280x800', () => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });

      useLayoutStore.getState().openWidget('spaces');
      const { tasks, timer, spaces } = useLayoutStore.getState().widgets;

      const overlapXWithTasks = Math.max(0, Math.min(spaces.x + spaces.width, tasks.x + tasks.width) - Math.max(spaces.x, tasks.x));
      const overlapXWithTimer = Math.max(0, Math.min(spaces.x + spaces.width, timer.x + timer.width) - Math.max(spaces.x, timer.x));
      expect(overlapXWithTasks).toBe(0);
      expect(overlapXWithTimer).toBe(0);

      useLayoutStore.getState().openWidget('sounds');
      const { sounds, tasks: latestTasks } = useLayoutStore.getState().widgets;
      const soundsOverlapTasksX = Math.max(
        0,
        Math.min(sounds.x + sounds.width, latestTasks.x + latestTasks.width) - Math.max(sounds.x, latestTasks.x)
      );
      expect(soundsOverlapTasksX).toBe(0);
    });

    it('brings background widget to active top window on pointerDownCapture inside content', () => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
      render(
        <>
          <WidgetContainer id="timer">
            <button type="button">Nội dung Timer</button>
          </WidgetContainer>
          <WidgetContainer id="tasks">
            <button type="button">Nội dung Tasks</button>
          </WidgetContainer>
          <WidgetContainer id="notes">
            <button type="button">Nội dung Notes</button>
          </WidgetContainer>
        </>
      );

      const timerSection = screen.getByTestId('widget-container-timer');
      const tasksSection = screen.getByTestId('widget-container-tasks');
      const notesSection = screen.getByTestId('widget-container-notes');
      expect(notesSection.getAttribute('data-active-window')).toBe('true');
      expect(timerSection.getAttribute('data-active-window')).toBe('false');
      expect(tasksSection.getAttribute('data-active-window')).toBe('false');

      fireEvent.pointerDown(screen.getByText('Nội dung Timer'));
      expect(timerSection.getAttribute('data-active-window')).toBe('true');
      expect(notesSection.getAttribute('data-active-window')).toBe('false');
      expect(tasksSection.getAttribute('data-active-window')).toBe('false');
    });

    it('honors prefers-reduced-transparency by disabling inline backdropFilter blur', () => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
      const origMatchMedia = window.matchMedia;
      window.matchMedia = ((query: string) => ({
        matches: query.includes('prefers-reduced-transparency'),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false
      })) as any;

      try {
        render(
          <WidgetContainer id="notes">
            <div>Nội dung</div>
          </WidgetContainer>
        );
        const notesSection = screen.getByTestId('widget-container-notes');
        expect(notesSection.style.backdropFilter).toBe('none');
      } finally {
        window.matchMedia = origMatchMedia;
      }
    });
  });

  describe('POMO-07, POMO-08 & POMO-09: Tooltip copy, Calendar consistency & accessible task checkboxes', () => {
    it('shows "Xem số dư & nạp AI Credits" tooltip outside /app on PlatformHeader (POMO-07)', () => {
      window.history.pushState({}, '', '/billing');
      useAuthStore.setState({
        isAuthenticated: true,
        user: {
          id: 'std-1',
          email: 'student@example.com',
          displayName: 'Student',
          plan: 'free',
          aiCredits: 120
        } as any
      });

      render(<PlatformHeader />);
      const btn = screen.getByTestId('header-ai-btn');
      expect(btn.getAttribute('title')).toContain('Xem số dư & nạp AI Credits');
      expect(btn.getAttribute('title')).not.toContain('Mở Trợ lý AI Companion');
    });

    it('syncs LandingPage calendar copy with 06:00-23:00 Ngày/Tuần and removes "Sắp ra mắt" in CalendarWidget (POMO-08)', () => {
      window.history.pushState({}, '', '/');
      const { unmount } = render(<LandingPage />);
      expect(screen.getByText(/theo Ngày \/ Tuần từ 06:00 đến 23:00/i)).toBeDefined();
      unmount();

      render(<CalendarWidget />);
      expect(screen.getByText('Time-blocking từ 06:00 đến 23:00')).toBeDefined();
      expect(screen.queryByText(/Sắp ra mắt/i)).toBeNull();
    });

    it('gives every task completion checkbox an explicit aria-label with the task title (POMO-09)', async () => {
      useTaskStore.setState({
        tasks: [
          {
            id: 'acc-1',
            userId: 'guest',
            title: 'Ôn tập Chương 3',
            description: '',
            projectId: null,
            tagIds: [],
            priority: 'p2',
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
      const checkbox = await screen.findByRole('checkbox', { name: 'Đánh dấu hoàn thành: Ôn tập Chương 3' });
      expect(checkbox).toBeDefined();
    });
  });
});
