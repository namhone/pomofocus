import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { RouterProvider, useRouter } from '../../src/services/router';
import { App } from '../../src/App';
import { PlatformHeader } from '../../src/components/PlatformHeader';
import { DockBar } from '../../src/components/DockBar';
import { SpacesWidget } from '../../src/components/SpacesWidget';
import { WidgetContainer } from '../../src/components/WidgetContainer';
import { CookieConsentBanner } from '../../src/components/CookieConsentBanner';
import { AiCompanionWidget } from '../../src/components/AiCompanionWidget';
import { useLayoutStore, DEFAULT_WIDGETS } from '../../src/stores/useLayoutStore';
import { useAuthStore, computeDerivedPlanState } from '../../src/stores/useAuthStore';
import { useAiStore } from '../../src/stores/useAiStore';
import { UserProfile } from '../../src/services/authService';
import middleware from '../../middleware';

vi.mock('../../src/components/AdminConsoleView', () => ({
  AdminConsoleView: () => <div data-testid="mock-admin-console">Admin Console View</div>,
}));

const RouterProbe: React.FC = () => {
  const { currentPath, navigate } = useRouter();
  return (
    <div>
      <span data-testid="probe-path">{currentPath}</span>
      <button type="button" data-testid="probe-go-billing" onClick={() => navigate('/billing')}>
        Go Billing
      </button>
      <button type="button" data-testid="probe-go-app" onClick={() => navigate('/app')}>
        Go App
      </button>
    </div>
  );
};

const defaultMatchMedia = (query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: vi.fn(),
  removeListener: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  dispatchEvent: vi.fn(),
});

describe('M3 Contracts: Router #root Scroll, Dynamic Header Flow, Single-Window Spaces & Strict /admin Gating', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    delete (window as any).Capacitor;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation(defaultMatchMedia),
    });

    window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    window.HTMLMediaElement.prototype.pause = vi.fn();
    window.HTMLMediaElement.prototype.load = vi.fn();

    window.scrollTo = vi.fn();
    window.history.pushState({}, '', '/app');

    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoggedIn: false,
      ...computeDerivedPlanState(null),
    });
    useAiStore.setState({
      isOpen: false,
      aiCreditsBalance: 50,
      aiPlan: 'free',
      messages: [],
    });
    useLayoutStore.setState({
      widgets: JSON.parse(JSON.stringify(DEFAULT_WIDGETS)),
      isMobile: false,
      isZenMode: false,
      isEcoMode: false,
      isHeaderExpanded: false,
      isMobileHeaderOpen: false,
      spacesActiveTab: 'wallpapers',
      dockPosition: 'bottom',
    });
  });

  afterEach(() => {
    const root = document.getElementById('root');
    if (root && root.dataset.testRoot === '1') {
      root.remove();
    }
    vi.restoreAllMocks();
  });

  describe('1. Router #root Scroll Reset & View Transition Guards', () => {
    it('scrolls #root (and window fallback) to top on navigate() and triggers startViewTransition when allowed', () => {
      const rootEl = document.createElement('div');
      rootEl.id = 'root';
      rootEl.dataset.testRoot = '1';
      const rootScrollSpy = vi.fn();
      rootEl.scrollTo = rootScrollSpy;
      document.body.appendChild(rootEl);

      const startViewTransitionSpy = vi.fn((cb: () => void) => cb());
      (document as any).startViewTransition = startViewTransitionSpy;

      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
      });

      render(
        <RouterProvider>
          <RouterProbe />
        </RouterProvider>
      );

      fireEvent.click(screen.getByTestId('probe-go-billing'));

      expect(screen.getByTestId('probe-path').textContent).toBe('/billing');
      expect(rootScrollSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
      expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
      expect(startViewTransitionSpy).toHaveBeenCalledTimes(1);

      delete (document as any).startViewTransition;
    });

    it('uses auto scroll behavior and skips startViewTransition when prefers-reduced-motion or Eco Mode is active', () => {
      const rootEl = document.createElement('div');
      rootEl.id = 'root';
      rootEl.dataset.testRoot = '1';
      const rootScrollSpy = vi.fn();
      rootEl.scrollTo = rootScrollSpy;
      document.body.appendChild(rootEl);

      const startViewTransitionSpy = vi.fn((cb: () => void) => cb());
      (document as any).startViewTransition = startViewTransitionSpy;

      // Case A: Eco Mode active
      useLayoutStore.setState({ isEcoMode: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: vi.fn().mockImplementation(() => ({
          matches: false,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
      });

      const { unmount } = render(
        <RouterProvider>
          <RouterProbe />
        </RouterProvider>
      );
      fireEvent.click(screen.getByTestId('probe-go-billing'));
      expect(startViewTransitionSpy).not.toHaveBeenCalled();
      unmount();

      // Case B: prefers-reduced-motion: reduce
      useLayoutStore.setState({ isEcoMode: false });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: vi.fn().mockImplementation((q: string) => ({
          matches: q === '(prefers-reduced-motion: reduce)',
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
      });

      render(
        <RouterProvider>
          <RouterProbe />
        </RouterProvider>
      );
      fireEvent.click(screen.getByTestId('probe-go-app'));
      expect(rootScrollSpy).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
      expect(startViewTransitionSpy).not.toHaveBeenCalled();

      delete (document as any).startViewTransition;
    });
  });

  describe('2. App.tsx Dynamic pt-3 / pt-14 sm:pt-16 Flow, Route Wrapper, /admin & middleware', () => {
    it('switches <main> padding dynamically between pt-3 pb-28 and pt-14 sm:pt-16 pb-28 and wraps views in .animate-route-enter', async () => {
      window.history.pushState({}, '', '/app');
      render(
        <RouterProvider>
          <App />
        </RouterProvider>
      );

      const transitionWrapper = await screen.findByTestId('route-transition-container');
      expect(transitionWrapper.className).toContain('animate-route-enter');

      const mainEl = document.querySelector('main');
      expect(mainEl).not.toBeNull();
      expect(mainEl!.className).toContain('pt-3 pb-28');
      expect(mainEl!.className).not.toContain('pt-14 sm:pt-16');

      act(() => {
        useLayoutStore.getState().setHeaderExpanded(true);
      });

      expect(mainEl!.className).toContain('pt-14 sm:pt-16 pb-28');
      expect(mainEl!.className).not.toContain('pt-3 pb-28');
    });

    it('renders lazy AdminConsoleView at /admin and middleware allows /admin without 404', async () => {
      const mwResponse = middleware(new Request('https://pomofocus-workspace.vercel.app/admin'));
      expect(mwResponse.status).toBe(200);
      expect(mwResponse.headers.get('x-middleware-next')).toBe('1');

      window.history.pushState({}, '', '/admin');
      render(
        <RouterProvider>
          <App />
        </RouterProvider>
      );

      const adminView = await screen.findByTestId('mock-admin-console');
      expect(adminView).toBeDefined();
    });

    it('WidgetContainer clamps desktop widget top >= 64px when isHeaderExpanded is true', () => {
      useLayoutStore.setState((s) => ({
        ...s,
        isMobile: false,
        isHeaderExpanded: true,
        widgets: {
          ...s.widgets,
          tasks: { ...s.widgets.tasks, isOpen: true, y: 12 },
        },
      }));

      render(
        <WidgetContainer id="tasks">
          <div>Tasks Body</div>
        </WidgetContainer>
      );

      const container = screen.getByTestId('widget-container-tasks');
      expect(parseInt(container.style.top, 10)).toBeGreaterThanOrEqual(64);
    });
  });

  describe('3. Single-Window SpacesWidget + DockBar Integration', () => {
    it('clicking dock-btn-sounds opens spaces widget on audio tab instead of spawning sounds window', () => {
      useLayoutStore.setState((s) => ({
        ...s,
        isMobile: false,
        isZenMode: false,
        spacesActiveTab: 'wallpapers',
        widgets: {
          ...s.widgets,
          spaces: { ...s.widgets.spaces, isOpen: false },
          sounds: { ...s.widgets.sounds, isOpen: false },
        },
      }));

      render(
        <RouterProvider>
          <DockBar />
          <SpacesWidget />
        </RouterProvider>
      );

      const soundsBtn = screen.getByTestId('dock-btn-sounds');
      fireEvent.click(soundsBtn);

      const state = useLayoutStore.getState();
      expect(state.widgets.spaces.isOpen).toBe(true);
      expect(state.widgets.sounds.isOpen).toBe(false);
      expect(state.spacesActiveTab).toBe('audio');
      expect(screen.getByTestId('audio-widget-root')).toBeDefined();

      const spacesBtn = screen.getByTestId('dock-btn-spaces');
      fireEvent.click(spacesBtn);

      expect(useLayoutStore.getState().widgets.spaces.isOpen).toBe(true);
      expect(useLayoutStore.getState().spacesActiveTab).toBe('wallpapers');
      expect(screen.queryByTestId('audio-widget-root')).toBeNull();
    });
  });

  describe('4. PlatformHeader Strict /admin Gating, /download Nav & Mobile Drawer /app Loop Fix', () => {
    it('shows "Quản trị hệ thống" dropdown link for Owner email and server admin, but strictly EXCLUDES tony31082009@gmail.com', () => {
      useLayoutStore.setState({ isHeaderExpanded: true });

      // Case 1: Owner (namho03052k9@gmail.com) -> ALLOWED
      const ownerUser: UserProfile = {
        id: 'u-owner',
        email: 'namho03052k9@gmail.com',
        displayName: 'Hồ Bảo Nam',
        plan: 'lifetime',
        role: 'founder',
        app_metadata: { role: 'founder' },
        createdAt: Date.now(),
      };
      useAuthStore.setState({
        user: ownerUser,
        isAuthenticated: true,
        ...computeDerivedPlanState(ownerUser),
      });

      const { unmount: unmountOwner } = render(
        <RouterProvider>
          <PlatformHeader forceStandardHeader={true} />
        </RouterProvider>
      );
      fireEvent.click(screen.getByTestId('header-user-avatar-btn'));
      expect(screen.getByTestId('header-user-admin-btn')).toBeDefined();
      expect(screen.getByTestId('header-user-admin-btn').textContent).toContain('Quản trị hệ thống');
      unmountOwner();

      // Case 2: VIP Friend (tony31082009@gmail.com) -> MUST NOT see /admin
      const vipFriendUser: UserProfile = {
        id: 'u-vip-friend',
        email: 'tony31082009@gmail.com',
        displayName: 'Tony Friend',
        plan: 'pro_lifetime',
        role: 'user',
        app_metadata: { role: 'user' },
        createdAt: Date.now(),
      };
      useAuthStore.setState({
        user: vipFriendUser,
        isAuthenticated: true,
        ...computeDerivedPlanState(vipFriendUser),
      });

      const { unmount: unmountVip } = render(
        <RouterProvider>
          <PlatformHeader forceStandardHeader={true} />
        </RouterProvider>
      );
      fireEvent.click(screen.getByTestId('header-user-avatar-btn'));
      expect(screen.queryByTestId('header-user-admin-btn')).toBeNull();
      unmountVip();

      // Case 3: Standard Free user -> MUST NOT see /admin
      const freeUser: UserProfile = {
        id: 'u-free',
        email: 'student@example.com',
        displayName: 'Student',
        plan: 'free',
        role: 'user',
        createdAt: Date.now(),
      };
      useAuthStore.setState({
        user: freeUser,
        isAuthenticated: true,
        ...computeDerivedPlanState(freeUser),
      });

      render(
        <RouterProvider>
          <PlatformHeader forceStandardHeader={true} />
        </RouterProvider>
      );
      fireEvent.click(screen.getByTestId('header-user-avatar-btn'));
      expect(screen.queryByTestId('header-user-admin-btn')).toBeNull();
    });

    it('restores desktop navigation links & workspace CTA on /download', () => {
      window.history.pushState({}, '', '/download');
      render(
        <RouterProvider>
          <PlatformHeader isDownloadPage={true} />
        </RouterProvider>
      );

      expect(screen.getByTestId('header-nav-app')).toBeDefined();
      expect(screen.getByTestId('header-nav-billing')).toBeDefined();
      expect(screen.getByTestId('header-enter-workspace-btn')).toBeDefined();
      expect(screen.getByTestId('header-ai-btn')).toBeDefined();
    });

    it('fixes mobile drawer /app loop on <640px by navigating to /app?desktop=1', () => {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: vi.fn().mockImplementation((q: string) => ({
          matches: q.includes('639px'),
          media: q,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
      });

      window.history.pushState({}, '', '/billing');
      render(
        <RouterProvider>
          <PlatformHeader forceStandardHeader={true} />
        </RouterProvider>
      );

      fireEvent.click(screen.getByTestId('header-mobile-menu-btn'));
      const appDrawerBtn = screen.getByTestId('mobile-drawer-link-app');
      fireEvent.click(appDrawerBtn);

      expect(window.location.pathname + window.location.search).toBe('/app?desktop=1');
    });
  });

  describe('5. CookieConsentBanner & Founder Zero-Banner Checks', () => {
    it('shifts CookieConsentBanner away from DockBar when dockPosition is right or bottom-right', async () => {
      vi.useFakeTimers();
      window.history.pushState({}, '', '/app');

      useLayoutStore.setState({ dockPosition: 'right' });
      const { unmount } = render(
        <RouterProvider>
          <CookieConsentBanner />
        </RouterProvider>
      );
      act(() => {
        vi.advanceTimersByTime(850);
      });
      const rightBanner = screen.getByTestId('cookie-consent-banner');
      expect(rightBanner.className).toContain('sm:right-24');
      unmount();

      useLayoutStore.setState({ dockPosition: 'bottom-right' });
      render(
        <RouterProvider>
          <CookieConsentBanner />
        </RouterProvider>
      );
      act(() => {
        vi.advanceTimersByTime(850);
      });
      const bottomRightBanner = screen.getByTestId('cookie-consent-banner');
      expect(bottomRightBanner.className).toContain('sm:left-6');
      vi.useRealTimers();
    });

    it('Founder sees Credits ∞ and zero upgrade prompts in AiCompanionWidget and SpacesWidget', () => {
      const founderUser: UserProfile = {
        id: 'u-founder',
        email: 'namho03052k9@gmail.com',
        displayName: 'Hồ Bảo Nam',
        plan: 'lifetime',
        role: 'founder',
        app_metadata: { role: 'founder' },
        isLifetime: true,
        createdAt: Date.now(),
      };
      useAuthStore.setState({
        user: founderUser,
        isAuthenticated: true,
        ...computeDerivedPlanState(founderUser),
      });
      useAiStore.setState({
        isOpen: true,
        aiCreditsBalance: 0,
        error: 'Test network error',
      });

      render(
        <RouterProvider>
          <AiCompanionWidget />
          <SpacesWidget />
        </RouterProvider>
      );

      expect(screen.getByTestId('ai-credits-badge').textContent).toBe('∞ Vô hạn');
      expect(screen.queryByTestId('ai-error-billing-link')).toBeNull();
      expect(screen.queryByTestId('spaces-pro-item')).toBeNull();
    });
  });
});
