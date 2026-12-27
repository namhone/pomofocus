import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

import { MobileWebPortal } from '../../src/components/MobileWebPortal';
import { MobileAppShell } from '../../src/components/mobile/MobileAppShell';
import { MobileToolsView } from '../../src/components/mobile/views/MobileToolsView';
import { MobileFocusView } from '../../src/components/mobile/views/MobileFocusView';
import { MobileSettingsView } from '../../src/components/mobile/views/MobileSettingsView';
import { MobileAuthBottomSheet } from '../../src/components/mobile/auth/MobileAuthBottomSheet';
import { MobileMoreDrawer } from '../../src/components/MobileMoreDrawer';
import { RouterProvider } from '../../src/services/router';
import { userSettingsService } from '../../src/services/userSettingsService';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useAiStore } from '../../src/stores/useAiStore';
import { useLayoutStore } from '../../src/stores/useLayoutStore';
import { useTimerStore } from '../../src/stores/useTimerStore';
import { useBackgroundStore } from '../../src/stores/useBackgroundStore';

describe('Milestone M5: Mobile Surfaces Consolidation & Role Entitlements', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoggedIn: false,
      isAdmin: false,
      isOwner: false,
      isPro: false,
      isLifetime: false,
      hasVipAccess: false,
      role: 'guest',
      planLabel: 'Free',
    });

    useAiStore.setState({
      aiCreditsBalance: 50,
      isTopupModalOpen: false,
      isOpen: false,
      messages: [],
      sessions: [],
    });

    useLayoutStore.setState({
      activeMobileTab: 'focus' as any,
      isEcoMode: false,
      isMobile: true,
      isZenMode: false,
    });

    useTimerStore.setState({
      status: 'idle',
      phase: 'pomodoro',
      remainingMs: 25 * 60 * 1000,
    });

    useBackgroundStore.getState().resetBackground();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. MobileWebPortal Quick Links & Safe Area Touch Targets
  // =========================================================================
  describe('1. MobileWebPortal Quick Links & Touch Targets', () => {
    it('renders quick links for /app?desktop=1, /, and /login when guest with >= 48px targets and pb-safe', () => {
      render(
        <RouterProvider>
          <MobileWebPortal />
        </RouterProvider>
      );

      const portalMain = screen.getByTestId('mobile-web-portal');
      expect(portalMain.className).toContain('pb-safe');

      const downloadLink = screen.getByRole('link', { name: 'Tải APK cho Android' });
      const desktopLink = screen.getByRole('link', { name: 'Dùng bản web đầy đủ' });
      const homeLink = screen.getByRole('link', { name: 'Trang chủ' });
      const loginLink = screen.getByRole('link', { name: 'Đăng nhập' });

      expect(downloadLink.getAttribute('href')).toBe('/download');
      expect(desktopLink.getAttribute('href')).toBe('/app?desktop=1');
      expect(homeLink.getAttribute('href')).toBe('/');
      expect(loginLink.getAttribute('href')).toBe('/login');

      for (const link of [downloadLink, desktopLink, homeLink, loginLink]) {
        expect(link.className).toContain('min-h-[48px]');
      }
    });

    it('hides /login quick link when user is already authenticated', () => {
      useAuthStore.setState({
        user: {
          id: 'u_auth',
          email: 'student@pomofocus.vn',
          displayName: 'Student',
          plan: 'free',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
      });

      render(
        <RouterProvider>
          <MobileWebPortal />
        </RouterProvider>
      );

      expect(screen.getByRole('link', { name: 'Dùng bản web đầy đủ' })).toBeDefined();
      expect(screen.getByRole('link', { name: 'Trang chủ' })).toBeDefined();
      expect(screen.queryByRole('link', { name: 'Đăng nhập' })).toBeNull();
    });
  });

  // =========================================================================
  // 2. MobileAppShell Owner ∞ Credits, Zero Upgrade Banners & AI Keyboard
  // =========================================================================
  describe('2. MobileAppShell Credits Pill, Roles & AI Keyboard Clearance', () => {
    it('displays ∞ credits in header pill for Owner (namho03052k9@gmail.com) and Admin, numeric for standard/guest', () => {
      useAiStore.setState({ aiCreditsBalance: 42 });

      // Guest -> 42
      const { rerender } = render(<MobileAppShell />);
      expect(screen.getByTestId('mobile-header-credits-pill').textContent).toContain('42');

      // Owner -> ∞
      act(() => {
        useAuthStore.setState({
          user: {
            id: 'founder_1',
            email: 'namho03052k9@gmail.com',
            displayName: 'Nam Hồ',
            plan: 'lifetime',
            role: 'founder',
            createdAt: Date.now(),
          },
          isAuthenticated: true,
          isOwner: true,
          isAdmin: true,
          hasVipAccess: true,
        });
      });
      rerender(<MobileAppShell />);
      expect(screen.getByTestId('mobile-header-credits-pill').textContent).toContain('∞');
      expect(screen.getByTestId('mobile-header-credits-pill').textContent).not.toContain('42');

      // Admin without owner email -> ∞
      act(() => {
        useAuthStore.setState({
          user: {
            id: 'admin_1',
            email: 'ops@pomofocus.vn',
            displayName: 'Ops Admin',
            plan: 'free',
            role: 'admin',
            app_metadata: { role: 'admin' },
            createdAt: Date.now(),
          },
          isAuthenticated: true,
          isAdmin: true,
          isOwner: false,
        });
      });
      rerender(<MobileAppShell />);
      expect(screen.getByTestId('mobile-header-credits-pill').textContent).toContain('∞');
    });

    it('gives Founders zero upgrade banners and unlocks PRO spaces without upgrade prompts', () => {
      useAuthStore.setState({
        user: {
          id: 'founder_2',
          email: 'huyentrantt09@gmail.com',
          displayName: 'Huyền Trân',
          plan: 'free',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
      });
      useLayoutStore.setState({ activeMobileTab: 'settings' as any });

      render(<MobileAppShell />);
      const settingsView = screen.getByTestId('mobile-view-settings');
      expect(settingsView.textContent).not.toMatch(/Nâng cấp để mở khóa/i);
      expect(settingsView.textContent).toContain('∞');
    });

    it('handles visualViewport keyboard clearance when MobileAiSubView composer is focused', () => {
      const listeners: Record<string, Array<() => void>> = { resize: [], scroll: [] };
      const mockVV = {
        height: 844,
        offsetTop: 0,
        addEventListener: vi.fn((ev: string, cb: () => void) => {
          listeners[ev]?.push(cb);
        }),
        removeEventListener: vi.fn(),
      };
      Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
      Object.defineProperty(window, 'visualViewport', { value: mockVV, configurable: true });

      useLayoutStore.setState({ activeMobileTab: 'ai' as any });
      render(<MobileAppShell />);

      const textarea = screen.getByLabelText('Câu hỏi cho trợ lý AI');
      const composerBar = screen.getByTestId('mobile-ai-composer-bar');
      expect(composerBar.className).toContain('pb-safe');

      fireEvent.focus(textarea);
      expect(composerBar.getAttribute('data-composer-focused')).toBe('true');

      // Simulate virtual keyboard shrinking visualViewport by 300px
      act(() => {
        mockVV.height = 544;
        listeners.resize.forEach((cb) => cb());
      });

      expect(composerBar.style.paddingBottom).toContain('300px');
      expect(screen.getByTestId('mobile-bottom-nav').className).toContain('hidden');

      fireEvent.blur(textarea);
      expect(composerBar.getAttribute('data-composer-focused')).toBe('false');
    });
  });

  // =========================================================================
  // 3. MobileToolsView Conditional /admin Card & Credits ∞
  // =========================================================================
  describe('3. MobileToolsView Conditional /admin Card & Role Gating', () => {
    it('shows /admin Bento card and Credits ∞ for Owners (namho03052k9@gmail.com)', () => {
      useAuthStore.setState({
        user: {
          id: 'owner_nam',
          email: 'namho03052k9@gmail.com',
          displayName: 'Nam Hồ',
          plan: 'lifetime',
          role: 'founder',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isOwner: true,
        isAdmin: true,
      });

      render(
        <RouterProvider>
          <MobileToolsView onOpenNotes={vi.fn()} />
        </RouterProvider>
      );

      expect(screen.getByTestId('bento-ai-credits-badge').textContent).toBe('Credits ∞');
      const adminBtn = screen.getByTestId('bento-admin-btn');
      expect(adminBtn).toBeDefined();

      fireEvent.click(adminBtn);
      expect(window.location.pathname).toBe('/admin');
    });

    it('shows /admin Bento card for Admin user', () => {
      useAuthStore.setState({
        user: {
          id: 'admin_user',
          email: 'admin@pomofocus.vn',
          displayName: 'Admin',
          plan: 'free',
          app_metadata: { role: 'admin' },
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isAdmin: true,
      });

      render(
        <RouterProvider>
          <MobileToolsView onOpenNotes={vi.fn()} />
        </RouterProvider>
      );

      expect(screen.getByTestId('bento-admin-btn')).toBeDefined();
    });

    it('does NOT show /admin Bento card for guest, standard free user, or VIP_FRIEND_EMAILS (tony31082009@gmail.com)', () => {
      // 1. Guest
      const { rerender } = render(
        <RouterProvider>
          <MobileToolsView onOpenNotes={vi.fn()} />
        </RouterProvider>
      );
      expect(screen.queryByTestId('bento-admin-btn')).toBeNull();

      // 2. Standard user
      act(() => {
        useAuthStore.setState({
          user: {
            id: 'std_1',
            email: 'standard@student.edu.vn',
            displayName: 'Standard',
            plan: 'free',
            createdAt: Date.now(),
          },
          isAuthenticated: true,
          isAdmin: false,
          isOwner: false,
        });
      });
      rerender(
        <RouterProvider>
          <MobileToolsView onOpenNotes={vi.fn()} />
        </RouterProvider>
      );
      expect(screen.queryByTestId('bento-admin-btn')).toBeNull();

      // 3. VIP Friend (tony31082009@gmail.com) -> has VIP badge, NEVER /admin!
      act(() => {
        useAuthStore.setState({
          user: {
            id: 'vip_tony',
            email: 'tony31082009@gmail.com',
            displayName: 'Tony VIP',
            plan: 'lifetime',
            role: 'user',
            createdAt: Date.now(),
          },
          isAuthenticated: true,
          isAdmin: false,
          isOwner: false,
          hasVipAccess: true,
        });
      });
      rerender(
        <RouterProvider>
          <MobileToolsView onOpenNotes={vi.fn()} />
        </RouterProvider>
      );
      expect(screen.getByTestId('mobile-tools-vip-badge')).toBeDefined();
      expect(screen.queryByTestId('bento-admin-btn')).toBeNull();
    });
  });

  // =========================================================================
  // 4. MobileFocusView z-[70] Pocket Lock Cleanliness
  // =========================================================================
  describe('4. MobileFocusView Pocket Lock Single Canonical z-[70]', () => {
    it('renders Pocket Lock overlay with single canonical z-[70] and zero z-[100] conflict', () => {
      const focusViewSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/mobile/views/MobileFocusView.tsx'),
        'utf-8'
      );
      expect(focusViewSrc).not.toContain('z-[100]');

      render(<MobileFocusView />);
      fireEvent.click(screen.getByTestId('mobile-pocket-lock-btn'));

      const overlay = screen.getByTestId('mobile-pocket-lock-overlay');
      expect(overlay.className).toContain('z-[70]');
      expect(overlay.className).not.toContain('z-[100]');
    });
  });

  // =========================================================================
  // 5. Settings Sync, Auth Bottom Sheet & More Drawer Role Parity
  // =========================================================================
  describe('5. Settings Cloud Sync, MobileAuthBottomSheet & MobileMoreDrawer', () => {
    it('syncs MobileSettingsView changes through userSettingsService and shows ∞ for Founder', () => {
      const saveSpy = vi.spyOn(userSettingsService, 'saveSettings').mockResolvedValue(undefined);
      useAuthStore.setState({
        user: {
          id: 'founder_sync',
          email: 'namho03052k9@gmail.com',
          displayName: 'Nam Hồ',
          plan: 'lifetime',
          role: 'founder',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isOwner: true,
      });

      render(
        <RouterProvider>
          <MobileSettingsView />
        </RouterProvider>
      );

      expect(screen.getByTestId('mobile-user-credits-badge').textContent).toContain('∞');
      expect(screen.queryByText(/Nâng cấp để mở khóa/i)).toBeNull();

      const focusStepper = screen.getByTestId('mobile-settings-stepper-focus');
      const plusBtn = focusStepper.querySelector('[data-testid="mobile-stepper-btn-plus"]')!;
      fireEvent.click(plusBtn);

      expect(saveSpy).toHaveBeenCalledWith(
        'founder_sync',
        expect.objectContaining({
          pomodoro_custom_times: expect.objectContaining({ pomodoroMinutes: 26 }),
        })
      );
    });

    it('renders ∞ and zero upgrade CTA in MobileAuthBottomSheet for Founder', () => {
      useAuthStore.setState({
        user: {
          id: 'founder_sheet',
          email: 'huyentrantt09@gmail.com',
          displayName: 'Huyền Trân',
          plan: 'lifetime',
          role: 'founder',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isOwner: true,
      });

      render(<MobileAuthBottomSheet isOpen={true} onClose={vi.fn()} />);
      expect(screen.getByTestId('bento-metric-walletCredits').textContent).toContain('∞');
      expect(screen.queryByTestId('mobile-auth-upgrade-btn')).toBeNull();
    });

    it('shows more-item-admin in MobileMoreDrawer only for Owner/Admin (excluding VIP friend)', () => {
      useAuthStore.setState({
        user: {
          id: 'vip_tony',
          email: 'tony31082009@gmail.com',
          displayName: 'Tony',
          plan: 'lifetime',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isOwner: false,
        isAdmin: false,
      });

      const { rerender } = render(
        <RouterProvider>
          <MobileMoreDrawer isOpen={true} onClose={vi.fn()} />
        </RouterProvider>
      );
      expect(screen.queryByTestId('more-item-admin')).toBeNull();

      act(() => {
        useAuthStore.setState({
          user: {
            id: 'owner_nam',
            email: 'namho03052k9@gmail.com',
            displayName: 'Nam Hồ',
            plan: 'lifetime',
            role: 'founder',
            createdAt: Date.now(),
          },
          isAuthenticated: true,
          isOwner: true,
        });
      });

      rerender(
        <RouterProvider>
          <MobileMoreDrawer isOpen={true} onClose={vi.fn()} />
        </RouterProvider>
      );
      expect(screen.getByTestId('more-item-admin')).toBeDefined();
      expect(screen.getByTestId('more-item-topup').textContent).toContain('Credits ∞');
    });
  });
});
