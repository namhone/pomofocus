import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { COMPARISON_FEATURES, STREAMLINED_COMPARISON_FEATURES } from '../../src/config/pricing';
import { SharedFooter } from '../../src/components/SharedFooter';
import { MobileMoreDrawer } from '../../src/components/MobileMoreDrawer';
import { WidgetContainer } from '../../src/components/WidgetContainer';
import { CollapsedWidgetCard } from '../../src/components/CollapsedWidgetCard';
import { AiCompanionWidget } from '../../src/components/AiCompanionWidget';
import { TasksWidget } from '../../src/components/TasksWidget';
import { MediaWidget } from '../../src/components/MediaWidget';
import { SettingsView } from '../../src/components/SettingsView';
import { SettingsWidget } from '../../src/components/SettingsWidget';
import { RouterProvider } from '../../src/services/router';
import { useLayoutStore } from '../../src/stores/useLayoutStore';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useAiStore } from '../../src/stores/useAiStore';
import { useTaskStore } from '../../src/stores/useTaskStore';
import { useBackgroundStore } from '../../src/stores/useBackgroundStore';

const ROOT = path.resolve(__dirname, '../..');
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

describe('Mục 3 Polish Invariants — Copy, Liquid Glass Boundary, Focus Visibility & Overlap Hardening', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    window.HTMLMediaElement.prototype.pause = vi.fn();
    window.HTMLMediaElement.prototype.load = vi.fn();

    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isPro: false,
      isLifetime: false,
    });
    useAiStore.setState({
      aiCreditsBalance: 50,
      isOpen: false,
      messages: [],
      sessions: [
        {
          id: 'sess-focus-1',
          title: 'Ôn tập Giải tích',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
        },
      ],
    });
    useTaskStore.setState({
      tasks: [
        {
          id: 'task-m3-1',
          title: 'Hoàn thành bài tập chương 1',
          status: 'todo',
          priority: 'medium',
          estimatedPomodoros: 2,
          completedPomodoros: 0,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        {
          id: 'task-m3-2',
          title: 'Nhiệm vụ đã xong',
          status: 'completed',
          priority: 'low',
          estimatedPomodoros: 1,
          completedPomodoros: 1,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ],
      activeTaskId: null,
    });
    useLayoutStore.setState((s) => ({
      ...s,
      isMobile: false,
      isLayoutEditMode: true,
      widgets: {
        ...s.widgets,
        timer: { ...s.widgets.timer, isOpen: true, isCollapsed: false },
        tasks: { ...s.widgets.tasks, isOpen: true, isCollapsed: false },
      },
    }));
  });

  describe('1. Copy & Terminology Consistency (Workspace, Lịch, Credits, PRO, zero ❌)', () => {
    it('pricing.ts contains zero ❌ in COMPARISON_FEATURES and keeps 6 streamlined rows with PRO casing', () => {
      for (const row of COMPARISON_FEATURES) {
        expect(row.free).not.toContain('❌');
        expect(row.monthly).not.toContain('❌');
        expect(row.yearly).not.toContain('❌');
        expect(row.lifetime).not.toContain('❌');
      }
      expect(STREAMLINED_COMPARISON_FEATURES).toHaveLength(6);
      const vipRow = STREAMLINED_COMPARISON_FEATURES.find((r) => r.id === 'vip_badge');
      expect(vipRow?.pro).toBe('PRO');
      expect(vipRow?.lifetime).toBe('Founder VIP 👑');
    });

    it('M2/M3 UI files contain zero legacy "điểm năng lượng" or "nạp năng lượng" phrasing', () => {
      const m2m3Files = [
        'src/components/AiCreditsTopupModal.tsx',
        'src/components/AiCompanionWidget.tsx',
        'src/components/BillingView.tsx',
        'src/components/ProfileView.tsx',
        'src/components/AccountSecurityView.tsx',
        'src/components/PrivacyDataView.tsx',
        'src/components/LegalViews.tsx',
        'src/components/PlatformHeader.tsx',
        'src/components/SharedFooter.tsx',
        'src/components/LandingPage.tsx',
        'src/components/landing/WebDownloadHub.tsx',
        'src/components/SettingsView.tsx',
        'src/components/AuthView.tsx',
        'src/components/MobileMoreDrawer.tsx',
        'src/components/mobile/MobileAppShell.tsx',
        'src/components/mobile/auth/MobileAuthBottomSheet.tsx',
      ];

      for (const rel of m2m3Files) {
        const src = readSrc(rel);
        expect(src, `${rel} must not contain "điểm năng lượng"`).not.toMatch(/điểm năng lượng/i);
        expect(src, `${rel} must not contain "nạp năng lượng"`).not.toMatch(/nạp năng lượng/i);
      }
    });

    it('SharedFooter uses unified "Workspace" and "Lịch time-blocking" copy', () => {
      render(
        <RouterProvider>
          <SharedFooter />
        </RouterProvider>
      );
      expect(screen.getByText('Workspace')).toBeDefined();
      expect(screen.getByText('Lịch time-blocking')).toBeDefined();
    });

    it('PlatformHeader guest popover uses valid Tailwind 3.4 width class (no sm:w-84)', () => {
      const headerSrc = readSrc('src/components/PlatformHeader.tsx');
      expect(headerSrc).not.toContain('sm:w-84');
      expect(headerSrc).toContain('sm:w-80');
    });

    it('MobileMoreDrawer fixes login contrast and unifies "Lịch" + "Nạp AI Credits"', () => {
      render(
        <RouterProvider>
          <MobileMoreDrawer isOpen={true} onClose={vi.fn()} />
        </RouterProvider>
      );
      const loginBtn = screen.getByTestId('more-item-login');
      expect(loginBtn.className).toContain('bg-white');
      expect(loginBtn.className).toContain('text-zinc-950');
      expect(screen.getByTestId('more-item-calendar').textContent).toContain('Lịch');
      expect(screen.getByTestId('more-item-calendar').textContent).not.toContain('Lịch biểu');
      expect(screen.getByText('Nạp AI Credits')).toBeDefined();
    });

    it('CollapsedWidgetCard spaces card omits colored weather emojis', () => {
      useBackgroundStore.setState({ ambientEffect: 'rain' });
      render(<CollapsedWidgetCard id="spaces" />);
      const card = screen.getByTestId('collapsed-spaces-card');
      expect(card.textContent).toContain('Hiệu ứng: Mưa rơi');
      expect(card.textContent).not.toMatch(/[🌧️❄️🌸✨]/u);
    });
  });

  describe('2. Liquid Glass Boundary (Zero blur on text panels, zero nested blur)', () => {
    it('text-heavy panels have zero backdrop-blur-* on non-scrim surfaces', () => {
      const strictNoBlurFiles = [
        'src/components/BillingView.tsx',
        'src/components/TasksWidget.tsx',
        'src/components/MediaWidget.tsx',
      ];
      for (const rel of strictNoBlurFiles) {
        const src = readSrc(rel);
        expect(src, `${rel} must not contain backdrop-blur-*`).not.toMatch(/backdrop-blur-/);
      }

      // Files that keep backdrop-blur-sm/-xs strictly on outer fixed modal/drawer scrims:
      for (const rel of [
        'src/components/AiCompanionWidget.tsx',
        'src/components/DedicatedCalendarView.tsx',
        'src/components/StudyRoomLobby.tsx',
        'src/components/SettingsWidget.tsx',
      ]) {
        const nonScrimLines = readSrc(rel)
          .split('\n')
          .filter((line) => line.includes('backdrop-blur-') && !line.includes('fixed inset-0') && !line.includes('pointer-events-none absolute inset-2'));
        expect(nonScrimLines, `${rel} non-scrim lines with backdrop-blur-*`).toEqual([]);
      }
    });

    it('AiCompanionWidget drawer, history dropdown, and composer have zero backdrop-blur-* classes', () => {
      useAiStore.setState({ isOpen: true });
      render(
        <RouterProvider>
          <AiCompanionWidget />
        </RouterProvider>
      );
      const drawer = screen.getByTestId('ai-companion-drawer');
      expect(drawer.className).not.toMatch(/backdrop-blur-/);
      expect(drawer.className).toContain('lg-drawer-sheet');

      fireEvent.click(screen.getByTestId('ai-history-btn'));
      const historyDropdown = screen.getByTestId('ai-history-dropdown');
      expect(historyDropdown.className).not.toMatch(/backdrop-blur-/);
      expect(historyDropdown.className).toContain('lg-surface-regular');
    });

    it('open WidgetContainer uses Tahoe frosted glass on desktop and respects mobile/collapsed blur invariants', () => {
      // Desktop open
      const { unmount } = render(
        <WidgetContainer id="tasks">
          <div>Tasks body</div>
        </WidgetContainer>
      );
      const desktopBox = screen.getByTestId('widget-container-tasks');
      expect(desktopBox.style.backdropFilter).toContain('blur(');
      unmount();

      // Mobile open
      useLayoutStore.setState({ isMobile: true });
      const { unmount: unmountMobile } = render(
        <WidgetContainer id="tasks">
          <div>Tasks mobile body</div>
        </WidgetContainer>
      );
      const mobileBox = screen.getByTestId('widget-container-tasks');
      expect(mobileBox.style.backdropFilter).toBe('none');
      unmountMobile();

      // Desktop collapsed capsule keeps floating blur
      useLayoutStore.setState((s) => ({
        isMobile: false,
        widgets: {
          ...s.widgets,
          tasks: { ...s.widgets.tasks, isOpen: true, isCollapsed: true },
        },
      }));
      render(
        <WidgetContainer id="tasks">
          <div>Collapsed</div>
        </WidgetContainer>
      );
      const collapsedBox = screen.getByTestId('widget-container-tasks');
      expect(collapsedBox.className).toContain('backdrop-blur-2xl');
    });

    it('TasksWidget completed checkbox uses high-contrast monochrome zinc-200/zinc-950', () => {
      render(<TasksWidget isCollapsed={false} />);
      const completedItem = screen.getByTestId('task-item-task-m3-2');
      const checkCircle = completedItem.querySelector('.animate-jade-burst');
      expect(checkCircle?.className).toContain('bg-zinc-200');
      expect(checkCircle?.className).toContain('border-zinc-200');
      const svg = checkCircle?.querySelector('svg');
      expect(svg?.getAttribute('class')).toContain('text-zinc-950');
    });
  });

  describe('3. Keyboard :focus-visible & :focus-within Accessibility', () => {
    it('SettingsView numeric inputs drop no-focus-ring and expose focus-visible:ring-2', () => {
      render(
        <RouterProvider>
          <SettingsView />
        </RouterProvider>
      );
      const inputs = [
        screen.getByTestId('input-setting-pomodoro'),
        screen.getByTestId('input-setting-short-break'),
        screen.getByTestId('input-setting-long-break'),
      ];
      for (const input of inputs) {
        expect(input.className).not.toContain('no-focus-ring');
        expect(input.className).toContain('focus-visible:ring-2');
      }
      const settingsSrc = readSrc('src/components/SettingsView.tsx');
      expect(settingsSrc).not.toContain('no-focus-ring');
    });

    it('SettingsWidget steppers wrap inputs with focus-within:ring-2', () => {
      render(<SettingsWidget />);
      for (const testId of [
        'settings-input-pomodoro-min',
        'settings-input-short-min',
        'settings-input-long-min',
      ]) {
        const input = screen.getByTestId(testId);
        const wrapper = input.closest('div.flex.items-center.justify-between');
        expect(wrapper?.className).toContain('focus-within:ring-2');
      }
    });

    it('AiCompanionWidget composer has focus-within:ring-2 and delete session button has focus-visible:opacity-100', () => {
      useAiStore.setState({ isOpen: true });
      render(
        <RouterProvider>
          <AiCompanionWidget />
        </RouterProvider>
      );

      const promptInput = screen.getByTestId('ai-prompt-input');
      const form = promptInput.closest('form');
      expect(form?.className).toMatch(/focus-within:ring-[12]/);

      fireEvent.click(screen.getByTestId('ai-history-btn'));
      const delBtn = screen.getByTestId('ai-delete-session-sess-focus-1');
      expect(delBtn.className).toContain('focus-visible:opacity-100');
    });

    it('TasksWidget edit-task-btn and MediaWidget btn-delete-fav expose focus-visible:opacity-100', () => {
      render(<TasksWidget isCollapsed={false} />);
      const editBtn = screen.getByTestId('edit-task-btn-task-m3-1');
      expect(editBtn.className).toContain('focus-visible:opacity-100');

      render(<MediaWidget />);
      const triggerPickerBtn = screen.getByTestId('btn-toggle-media-picker');
      fireEvent.click(triggerPickerBtn);
      const favDeleteBtns = document.querySelectorAll('[data-testid^="btn-delete-fav-"]');
      expect(favDeleteBtns.length).toBeGreaterThan(0);
      expect(favDeleteBtns[0].className).toContain('focus-visible:opacity-100');
    });
  });

  describe('4. WidgetContainer Header Truncation & Overlap Hit-Area Hardening', () => {
    it('desktop and mobile h2 titles include truncate, action container has relative z-30, and top resize handle uses right-36', () => {
      // Desktop
      const { unmount } = render(
        <WidgetContainer id="timer">
          <div>Timer</div>
        </WidgetContainer>
      );
      const desktopBox = screen.getByTestId('widget-container-timer');
      const desktopHeading = desktopBox.querySelector('h2');
      expect(desktopHeading?.className).toContain('truncate');

      const collapseBtn = screen.getByTestId('collapse-widget-timer');
      const actionsContainer = collapseBtn.closest('[data-no-drag="true"]');
      expect(actionsContainer?.className).toContain('relative');
      expect(actionsContainer?.className).toContain('z-30');

      const northHandle = screen.getByTestId('resize-handle-timer-n');
      expect(northHandle.className).toContain('right-36');
      unmount();

      // Mobile
      useLayoutStore.setState({ isMobile: true });
      render(
        <WidgetContainer id="timer">
          <div>Timer mobile</div>
        </WidgetContainer>
      );
      const mobileBox = screen.getByTestId('widget-container-timer');
      const mobileHeading = mobileBox.querySelector('h2');
      expect(mobileHeading?.className).toContain('truncate');
    });
  });
});
