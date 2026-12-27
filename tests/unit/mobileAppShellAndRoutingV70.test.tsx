import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { supabase } from '../../src/lib/supabase';

const nativeLifecycle = vi.hoisted(() => ({ listener: null as any, remove: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async (_event: string, callback: any) => {
  nativeLifecycle.listener = callback;
  return { remove: nativeLifecycle.remove };
}) } }));

// Components under test
import { MobileAppShell } from '../../src/components/mobile/MobileAppShell';
import { App } from '../../src/App';
import { RouterProvider } from '../../src/services/router';

// Stores
import { useTimerStore } from '../../src/stores/useTimerStore';
import { useLayoutStore } from '../../src/stores/useLayoutStore';
import { useAiStore } from '../../src/stores/useAiStore';
import { useTaskStore } from '../../src/stores/useTaskStore';
import { useBackgroundStore } from '../../src/stores/useBackgroundStore';

describe('Milestone 3: Mobile App Shell & Root Routing Guard (v7.0 Native Android Liquid Zen)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]')));
    vi.stubGlobal('WebSocket', class {
      static OPEN = 1;
      readyState = 0;
      close() { this.readyState = 3; }
      send() {}
    });
    useTimerStore.setState({
      status: 'idle',
      remainingMs: 25 * 60 * 1000,
      phase: 'pomodoro',
      currentRound: 1,
      linkedTaskId: null,
      linkedTaskTitle: null
    });
    useLayoutStore.setState({
      activeMobileTab: 'focus' as any,
      isMobile: true,
      isZenMode: false
    });
    useAiStore.setState({
      aiCreditsBalance: 100,
      isTopupModalOpen: false,
      messages: []
    });
    useTaskStore.setState({
      tasks: [],
      activeTaskId: null
    });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // =========================================================================
  // 1. MobileAppShell: Viewport, Header & Branding
  // =========================================================================
  describe('1. MobileAppShell: Viewport & 56px Header', () => {
    it('1.1 Renders 100dvh root container without a redundant full-screen transform layer', () => {
      render(<MobileAppShell />);
      const shell = screen.getByTestId('mobile-app-shell');
      expect(shell).toBeDefined();
      expect(shell.className).toContain('100dvh');
      expect(shell.style.transform).toBe('');
    });

    it('1.2 Renders 48px Top Header with PomoFocus brand', () => {
      render(<MobileAppShell />);
      const header = screen.getByTestId('mobile-top-header');
      expect(header).toBeDefined();
      expect(header.className).toContain('min-h-[48px]');
      expect(header.textContent).toContain('PomoFocus');
    });

    it('1.3 State Singularity: Only one banner element exists in MobileAppShell', () => {
      render(<MobileAppShell />);
      const headers = screen.getAllByRole('banner');
      expect(headers.length).toBe(1);
    });

    it('1.4 3-State Timer Indicator Dot: monochrome pulse when running', () => {
      useTimerStore.setState({ status: 'running' });
      render(<MobileAppShell />);
      const dot = screen.getByTestId('mobile-header-timer-status-dot');
      expect(dot.className).toContain('bg-zinc-700');
      expect(dot.className).toContain('animate-pulse');
    });

    it('1.5 3-State Timer Indicator Dot: monochrome when paused', () => {
      useTimerStore.setState({ status: 'paused' });
      render(<MobileAppShell />);
      const dot = screen.getByTestId('mobile-header-timer-status-dot');
      expect(dot.className).toContain('bg-zinc-700');
    });

    it('1.6 3-State Timer Indicator Dot: zinc when idle', () => {
      useTimerStore.setState({ status: 'idle' });
      render(<MobileAppShell />);
      const dot = screen.getByTestId('mobile-header-timer-status-dot');
      expect(dot.className).toContain('bg-zinc-500');
    });

    it('1.7 Credits capsule displays live aiCreditsBalance and opens topup modal on click', () => {
      useAiStore.setState({ aiCreditsBalance: 120 });
      const openModalSpy = vi.spyOn(useAiStore.getState(), 'openTopupModal');

      render(<MobileAppShell />);
      const creditsPill = screen.getByTestId('mobile-header-credits-pill');
      expect(creditsPill.textContent).toContain('120');

      fireEvent.click(creditsPill);
      expect(openModalSpy).toHaveBeenCalledTimes(1);
    });
  });

  // =========================================================================
  // 2. Material 3 Bottom Navigation Bar & Sub-Views
  // =========================================================================
  describe('2. Material 3 Bottom Navigation Bar & View Switching', () => {
    it('2.1 Renders 5 equal tabs: focus, tasks, spaces, ai, tools with role="tab"', () => {
      render(<MobileAppShell />);
      const nav = screen.getByTestId('mobile-bottom-nav');
      expect(nav).toBeDefined();

      const tabs = ['focus', 'tasks', 'spaces', 'ai', 'tools'];
      tabs.forEach((tabId) => {
        const tabBtn = screen.getByTestId(`mobile-nav-tab-${tabId}`);
        expect(tabBtn.getAttribute('role')).toBe('tab');
      });
    });

    it('2.2 Active tab has aria-selected="true"', () => {
      useLayoutStore.setState({ activeMobileTab: 'focus' as any });
      render(<MobileAppShell />);
      const focusTab = screen.getByTestId('mobile-nav-tab-focus');
      expect(focusTab.getAttribute('aria-selected')).toBe('true');
    });

    it('2.3 Clicking a tab changes activeMobileTab and renders corresponding sub-view', () => {
      render(<MobileAppShell />);

      // Switch to tasks
      const tasksTab = screen.getByTestId('mobile-nav-tab-tasks');
      fireEvent.click(tasksTab);
      expect(useLayoutStore.getState().activeMobileTab).toBe('tasks');
      expect(screen.getByTestId('mobile-view-tasks')).toBeDefined();

      // Switch to settings
      const settingsTab = screen.getByRole('button', { name: 'Cài đặt', exact: true });
      fireEvent.click(settingsTab);
      expect(useLayoutStore.getState().activeMobileTab).toBe('settings');
      expect(screen.getByTestId('mobile-view-settings')).toBeDefined();
      expect(screen.queryByTestId('mobile-view-tasks')).toBeNull();
    });

    it('2.4 Focus sub-view contains monumental timer numerals', () => {
      useLayoutStore.setState({ activeMobileTab: 'focus' as any });
      render(<MobileAppShell />);
      expect(screen.getByTestId('mobile-view-focus')).toBeDefined();
      expect(screen.getByTestId('mobile-monumental-timer')).toBeDefined();
    });

    it('2.5 Spaces sub-view renders background presets selector', () => {
      useLayoutStore.setState({ activeMobileTab: 'spaces' as any });
      render(<MobileAppShell />);
      expect(screen.getByTestId('mobile-view-spaces')).toBeDefined();
      expect(screen.getByText('Không gian làm việc')).toBeDefined();
    });

    it('2.6 AI sub-view renders AI chat interface', () => {
      useLayoutStore.setState({ activeMobileTab: 'ai' as any });
      render(<MobileAppShell />);
      expect(screen.getByTestId('mobile-view-ai')).toBeDefined();
      expect(screen.getByText('Trợ lý học tập AI')).toBeDefined();
    });
  });

  // =========================================================================
  // 3. Predictive Back Gesture (popstate)
  // =========================================================================
  describe('3. Predictive Back Gesture (popstate navigation)', () => {
    it('3.1 Pushes history state when switching from focus to another tab', () => {
      const pushSpy = vi.spyOn(window.history, 'pushState');
      render(<MobileAppShell />);

      const tasksTab = screen.getByTestId('mobile-nav-tab-tasks');
      fireEvent.click(tasksTab);

      expect(pushSpy).toHaveBeenCalledWith({ mobileTab: 'tasks' }, '');
    });

    it('3.2 Navigates back to focus tab on popstate when on a secondary tab', () => {
      useLayoutStore.setState({ activeMobileTab: 'settings' as any });
      render(<MobileAppShell />);

      expect(useLayoutStore.getState().activeMobileTab).toBe('settings');

      // Dispatch popstate event
      const popEvent = new PopStateEvent('popstate');
      const preventDefaultSpy = vi.spyOn(popEvent, 'preventDefault');
      window.dispatchEvent(popEvent);

      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(useLayoutStore.getState().activeMobileTab).toBe('focus');
    });

    it('3.3 Does not prevent default popstate when already on focus tab', () => {
      useLayoutStore.setState({ activeMobileTab: 'focus' as any });
      render(<MobileAppShell />);

      const popEvent = new PopStateEvent('popstate');
      const preventDefaultSpy = vi.spyOn(popEvent, 'preventDefault');
      window.dispatchEvent(popEvent);

      expect(preventDefaultSpy).not.toHaveBeenCalled();
      expect(useLayoutStore.getState().activeMobileTab).toBe('focus');
    });

    it('3.4 Cleans up popstate event listener on unmount', () => {
      const removeListenerSpy = vi.spyOn(window, 'removeEventListener');
      const { unmount } = render(<MobileAppShell />);
      unmount();
      expect(removeListenerSpy).toHaveBeenCalledWith('popstate', expect.any(Function));
    });
  });

  // =========================================================================
  // 4. Mobile System APIs: Screen Wake Lock & Document PiP
  // =========================================================================
  describe('4. Mobile System APIs (Wake Lock & Document PiP)', () => {
    it('4.1 Screen Wake Lock: requests wake lock during running and releases on pause', async () => {
      const releaseMock = vi.fn().mockResolvedValue(undefined);
      const requestMock = vi.fn().mockResolvedValue({
        release: releaseMock,
        addEventListener: vi.fn()
      });

      // Mock navigator.wakeLock
      Object.defineProperty(navigator, 'wakeLock', {
        value: { request: requestMock },
        writable: true,
        configurable: true
      });

      const { rerender } = render(<MobileAppShell />);

      // Start timer
      await act(async () => {
        useTimerStore.setState({ status: 'running' });
      });
      rerender(<MobileAppShell />);

      expect(requestMock).toHaveBeenCalledWith('screen');

      // Pause timer
      await act(async () => {
        useTimerStore.setState({ status: 'paused' });
      });
      rerender(<MobileAppShell />);

      expect(releaseMock).toHaveBeenCalled();
    });

    it('4.2 Re-requests wake lock on visibilitychange when tab becomes visible and timer is running', async () => {
      const releaseMock = vi.fn().mockResolvedValue(undefined);
      const requestMock = vi.fn().mockResolvedValue({
        release: releaseMock,
        addEventListener: vi.fn()
      });

      Object.defineProperty(navigator, 'wakeLock', {
        value: { request: requestMock },
        writable: true,
        configurable: true
      });

      useTimerStore.setState({ status: 'running' });
      render(<MobileAppShell />);

      expect(requestMock).toHaveBeenCalledTimes(1);

      // Simulate visibility change to visible
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        writable: true,
        configurable: true
      });
      document.dispatchEvent(new Event('visibilitychange'));

      expect(requestMock).toHaveBeenCalledTimes(2);
    });

    it('4.3 Document PiP button toggles in-app mini floating clock fallback when documentPictureInPicture is unavailable', () => {
      render(<MobileAppShell />);
      const pipBtn = screen.getByTestId('mobile-pip-btn');
      expect(pipBtn).toBeDefined();

      fireEvent.click(pipBtn);
      const fallbackPill = screen.getByTestId('mobile-in-app-pip-pill');
      expect(fallbackPill).toBeDefined();
      expect(fallbackPill.textContent).toContain('25:00');
    });

    it('4.4 Document PiP requests window when documentPictureInPicture is supported', async () => {
      const requestWindowMock = vi.fn().mockResolvedValue({
        document: {
          head: { appendChild: vi.fn() },
          body: { appendChild: vi.fn() },
          createElement: vi.fn().mockReturnValue({ style: {} })
        },
        addEventListener: vi.fn()
      });

      Object.defineProperty(window, 'documentPictureInPicture', {
        value: { requestWindow: requestWindowMock },
        writable: true,
        configurable: true
      });

      render(<MobileAppShell />);
      const pipBtn = screen.getByTestId('mobile-pip-btn');
      await act(async () => {
        fireEvent.click(pipBtn);
      });

      expect(requestWindowMock).toHaveBeenCalledWith({ width: 320, height: 180 });
    });
  });

  // =========================================================================
  // 5. App.tsx Routing Guard & Karpathy Invariant
  // =========================================================================
  describe('5. App.tsx Mobile Routing Guard & Karpathy Invariant', () => {
    it('refreshes on native foreground and web visibility, coalesces focus, and removes listeners', async () => {
      window.history.replaceState({}, '', '/login');
      (window as any).Capacitor = { isNativePlatform: () => true };
      const lookup = vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({ data: { session: null }, error: null });
      const credits = vi.spyOn(useAiStore.getState(), 'refreshCreditsFromCloud').mockResolvedValue(undefined);
      const view = render(<RouterProvider><App /></RouterProvider>);
      await waitFor(() => expect(nativeLifecycle.listener).toBeTypeOf('function'));
      await act(async () => {});
      lookup.mockClear(); credits.mockClear();
      let finish!: (value: any) => void;
      lookup.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      await act(async () => {
        nativeLifecycle.listener({ isActive: true });
        window.dispatchEvent(new Event('focus'));
      });
      expect(lookup).toHaveBeenCalledOnce();
      expect(credits).not.toHaveBeenCalled();
      await act(async () => { finish({ data: { session: null }, error: null }); });
      expect(credits).toHaveBeenCalledOnce();
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(lookup).toHaveBeenCalledTimes(2);
      nativeLifecycle.listener({ isActive: false });
      expect(lookup).toHaveBeenCalledTimes(2);
      view.unmount();
      expect(nativeLifecycle.remove).toHaveBeenCalledOnce();
      window.dispatchEvent(new Event('focus'));
      expect(lookup).toHaveBeenCalledTimes(2);
      delete (window as any).Capacitor;
    });
    it('5.1 Renders the Web portal below 768px without mounting the native shell', () => {
      // Set path to /app
      window.history.pushState({}, '', '/app');

      // Mobile Web is compact below 640px/768px.
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('639px') || query.includes('767px'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }));

      const init = vi.spyOn(useTimerStore.getState(), 'init');
      render(
        <RouterProvider>
          <App />
        </RouterProvider>
      );

      expect(screen.getByTestId('mobile-web-portal')).toBeDefined();
      expect(screen.queryByTestId('mobile-app-shell')).toBeNull();
      expect(screen.queryByTestId('workspace-root')).toBeNull();
      expect(init).not.toHaveBeenCalled();
      expect(document.title).toBe('PomoFocus — Chọn trải nghiệm');
      const start = vi.spyOn(useTimerStore.getState(), 'start');
      fireEvent.keyDown(window, { key: ' ', code: 'Space' });
      expect(start).not.toHaveBeenCalled();
    });

    it.each([390, 1440])('Native APK keeps MobileAppShell at %ipx even with desktop override', width => {
      window.history.replaceState({}, '', '/app?desktop=1');
      (window as any).Capacitor = { isNativePlatform: () => true };
      window.matchMedia = vi.fn((query: string) => ({ matches: width < 768 && query.includes('767px'),
        addEventListener: vi.fn(), removeEventListener: vi.fn(), media: query })) as any;
      const view = render(<RouterProvider><App /></RouterProvider>);
      expect(screen.getByTestId('mobile-app-shell')).toBeDefined();
      expect(screen.queryByTestId('mobile-web-portal')).toBeNull();
      view.unmount(); delete (window as any).Capacitor;
    });

    it('explicit desktop override opens full workspace on a compact browser', () => {
      window.history.replaceState({}, '', '/app?desktop=1');
      window.matchMedia = vi.fn((query: string) => ({ matches: query.includes('639px') || query.includes('767px'),
        addEventListener: vi.fn(), removeEventListener: vi.fn(), media: query })) as any;
      render(<RouterProvider><App /></RouterProvider>);
      expect(screen.getByTestId('workspace-root')).toBeDefined();
      expect(screen.queryByTestId('mobile-web-portal')).toBeNull();
    });

    it.each(['/rooms', '/rooms/room-invite', '/calendar', '/dashboard'])('compact Web guards %s before study components mount', path => {
      window.history.replaceState({}, '', path);
      window.matchMedia = vi.fn((query: string) => ({ matches: query.includes('639px') || query.includes('767px'),
        addEventListener: vi.fn(), removeEventListener: vi.fn(), media: query })) as any;
      render(<RouterProvider><App /></RouterProvider>);
      expect(screen.getByTestId('mobile-web-portal')).toBeDefined();
      expect(screen.queryByTestId('mobile-app-shell')).toBeNull();
    });

    it('an unknown room prefix cannot bypass the Mobile Web guard into Meet', () => {
      window.history.replaceState({}, '', '/rooms-other');
      window.matchMedia = vi.fn((query: string) => ({ matches: query.includes('639px') || query.includes('767px'),
        addEventListener: vi.fn(), removeEventListener: vi.fn(), media: query })) as any;
      render(<RouterProvider><App /></RouterProvider>);
      expect(screen.getByText('404')).toBeDefined();
      expect(screen.queryByTestId('mobile-web-portal')).toBeNull();
    });

    it.each([768, 1440])('Desktop/tablet at %ipx opens the complete Meet lobby despite Android UA', async width => {
      window.history.replaceState({}, '', '/rooms');
      const previousUa = navigator.userAgent;
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Linux; Android 15; Tablet)' });
      window.matchMedia = vi.fn((query: string) => ({ matches: width < 768 && (query.includes('639px') || query.includes('767px')),
        addEventListener: vi.fn(), removeEventListener: vi.fn(), media: query })) as any;
      const view = render(<RouterProvider><App /></RouterProvider>);
      expect(await screen.findByRole('heading', { name: /Học cùng bạn bè tại/ }, { timeout: 5000 })).toBeDefined();
      expect(screen.queryByTestId('mobile-web-portal')).toBeNull();
      view.unmount(); Object.defineProperty(navigator, 'userAgent', { configurable: true, value: previousUa });
    });

    it.each(['/profile', '/account-security', '/login', '/signup', '/billing'])('compact Web keeps %s reachable', async path => {
      window.history.replaceState({}, '', path);
      window.matchMedia = vi.fn((query: string) => ({ matches: query.includes('639px') || query.includes('767px'),
        addEventListener: vi.fn(), removeEventListener: vi.fn(), media: query })) as any;
      render(<RouterProvider><App /></RouterProvider>);
      expect(screen.queryByTestId('mobile-web-portal')).toBeNull();
      expect(screen.queryByTestId('mobile-app-shell')).toBeNull();
      expect(screen.queryByText('404')).toBeNull();
      expect((await screen.findAllByRole('heading', {}, { timeout: 5000 })).length).toBeGreaterThan(0);
    });

    it('guest top-up intent on Mobile Web opens Web login instead of a missing native avatar sheet', async () => {
      window.history.replaceState({}, '', '/billing');
      window.matchMedia = vi.fn((query: string) => ({ matches: query.includes('639px') || query.includes('767px'),
        addEventListener: vi.fn(), removeEventListener: vi.fn(), media: query })) as any;
      useAiStore.setState({ isTopupModalOpen: true });
      render(<RouterProvider><App /></RouterProvider>);
      await waitFor(() => expect(window.location.pathname).toBe('/login'));
      expect(screen.queryByTestId('ai-credits-topup-modal')).toBeNull();
    });

    it('5.2 Renders 100% desktop layout on desktop viewports (> 768px)', () => {
      window.history.pushState({}, '', '/app');

      // Mock media query NOT matching <= 768px
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }));

      // Ensure desktop UA
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        writable: true,
        configurable: true
      });

      render(
        <RouterProvider>
          <App />
        </RouterProvider>
      );

      expect(screen.getByTestId('workspace-root')).toBeDefined();
      expect(screen.queryByTestId('mobile-app-shell')).toBeNull();
    });

    it('5.3 Preserves standalone routes like /login without rendering workspace shell', () => {
      window.history.pushState({}, '', '/login');

      render(
        <RouterProvider>
          <App />
        </RouterProvider>
      );

      expect(screen.queryByTestId('mobile-app-shell')).toBeNull();
      expect(screen.queryByTestId('workspace-root')).toBeNull();
    });
  });
});
