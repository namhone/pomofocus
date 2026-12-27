import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AdminConsoleView } from '../../src/components/AdminConsoleView';
import { LegalViews } from '../../src/components/LegalViews';
import { BillingView } from '../../src/components/BillingView';
import { SettingsView } from '../../src/components/SettingsView';
import { MoMoPaymentModal } from '../../src/components/MoMoPaymentModal';
import { SettingsWidget } from '../../src/components/SettingsWidget';
import { computeVietnamStreakDays } from '../../src/components/DashboardView';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { supabase } from '../../src/lib/supabase';
import release from '../../src/config/apkRelease.json';

describe('M4 Admin Console RBAC & IA Cleanup Verification', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoggedIn: false,
      isAdmin: false,
      isOwner: false,
      isPro: false,
      isLifetime: false,
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('1. AdminConsoleView RBAC & 6 Tabs', () => {
    it('blocks non-owner standard user with 403 and fires zero /api/admin requests', async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy as any;

      useAuthStore.setState({
        user: {
          id: 'usr_student_1',
          email: 'student@example.com',
          displayName: 'Student',
          plan: 'free',
          role: 'user',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
        isAdmin: false,
        isOwner: false,
      });

      render(<AdminConsoleView />);

      expect(screen.getByTestId('admin-forbidden-card')).toBeDefined();
      expect(screen.getByText(/403 — Không có quyền truy cập/)).toBeDefined();
      expect(screen.getByTestId('admin-forbidden-back-btn')).toBeDefined();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('blocks VIP_FRIEND_EMAILS (tony31082009@gmail.com) from /admin with 403', async () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy as any;

      useAuthStore.setState({
        user: {
          id: 'usr_vip_friend',
          email: 'tony31082009@gmail.com',
          displayName: 'Tony VIP',
          plan: 'pro_lifetime',
          isLifetime: true,
          role: 'user',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
        isAdmin: false,
        isOwner: false,
        isPro: true,
        isLifetime: true,
      });

      render(<AdminConsoleView />);

      expect(screen.getByTestId('admin-forbidden-card')).toBeDefined();
      expect(screen.getByText(/403 — Không có quyền truy cập/)).toBeDefined();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('renders all 6 tabs and SePay manual reconciliation UI for Owner/Founder', async () => {
      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
        data: { session: { access_token: 'aaa.bbb.ccc' } as any },
        error: null,
      });

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('tab=overview')) {
          return new Response(
            JSON.stringify({
              success: true,
              overview: {
                profilesCount: { total: 42, free: 30, pro: 8, lifetime: 4 },
                ordersToday: { completed: 3, pending: 1, expired: 0 },
                unmatchedCount: 1,
                activeRoomsCount: 2,
                health: {
                  supabaseUrl: true,
                  serviceRoleKey: true,
                  sepayKey: true,
                  resendKey: true,
                  geminiKey: true,
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('tab=payments')) {
          return new Response(
            JSON.stringify({
              success: true,
              orders: [{ id: 'ord_1', order_code: 'PF1234', amount: 19000, credits_to_add: 300, status: 'pending' }],
              transactions: [
                {
                  id: 'tx_unmatched_1',
                  order_id: 'SEPAY_999',
                  user_id: null,
                  amount: 799000,
                  plan_type: 'lifetime',
                  status: 'UNMATCHED_PENDING_MANUAL_REVIEW',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ success: true, users: [], rooms: [], logs: [], coupons: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });
      globalThis.fetch = fetchMock as any;

      useAuthStore.setState({
        user: {
          id: 'usr_founder',
          email: 'namho03052k9@gmail.com',
          displayName: 'Nam Ho',
          plan: 'lifetime',
          role: 'founder',
          app_metadata: { role: 'founder' },
          isLifetime: true,
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
        isAdmin: true,
        isOwner: true,
        isPro: true,
        isLifetime: true,
      });

      render(<AdminConsoleView />);

      expect(screen.getByTestId('admin-console-view')).toBeDefined();
      expect(screen.getByTestId('admin-tab-overview')).toBeDefined();
      expect(screen.getByTestId('admin-tab-users')).toBeDefined();
      expect(screen.getByTestId('admin-tab-payments')).toBeDefined();
      expect(screen.getByTestId('admin-tab-coupons')).toBeDefined();
      expect(screen.getByTestId('admin-tab-rooms')).toBeDefined();
      expect(screen.getByTestId('admin-tab-audit-logs')).toBeDefined();

      await waitFor(() => {
        expect(screen.getByText('42')).toBeDefined();
      });

      fireEvent.click(screen.getByTestId('admin-tab-payments'));

      await waitFor(() => {
        expect(screen.getByTestId('admin-tx-row-tx_unmatched_1')).toBeDefined();
        expect(screen.getByTestId('btn-reconcile-tx_unmatched_1')).toBeDefined();
        expect(screen.getByText('Khớp đơn thủ công')).toBeDefined();
      });
    });

    it('displays free_credits, purchased_credits, is_google_linked and triggers set_role mutation in Users tab', async () => {
      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
        data: { session: { access_token: 'aaa.bbb.ccc' } as any },
        error: null,
      });

      const postPayloads: any[] = [];
      let currentRole = 'user';

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === 'POST' && url.includes('/api/admin')) {
          const parsed = JSON.parse(String(init.body || '{}'));
          postPayloads.push(parsed);
          if (parsed.operation === 'set_role') {
            currentRole = parsed.role;
          }
          return new Response(
            JSON.stringify({ success: true, operation: parsed.operation, targetUserId: parsed.targetUserId, role: currentRole }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('tab=users')) {
          return new Response(
            JSON.stringify({
              success: true,
              users: [
                {
                  id: 'usr_target_1',
                  email: 'member@example.com',
                  full_name: 'Member One',
                  role: currentRole,
                  plan: 'free',
                  ai_credits_balance: 350,
                  free_credits: 50,
                  purchased_credits: 300,
                  two_factor_enabled: false,
                  is_google_linked: true,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            success: true,
            overview: {
              profilesCount: { total: 1, free: 1, pro: 0, lifetime: 0 },
              ordersToday: { completed: 0, pending: 0, expired: 0 },
              unmatchedCount: 0,
              activeRoomsCount: 0,
              health: { supabaseUrl: true, serviceRoleKey: true, sepayKey: true, resendKey: true, geminiKey: true },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });
      globalThis.fetch = fetchMock as any;

      useAuthStore.setState({
        user: {
          id: 'usr_founder',
          email: 'namho03052k9@gmail.com',
          displayName: 'Nam Ho',
          plan: 'lifetime',
          role: 'founder',
          app_metadata: { role: 'founder' },
          isLifetime: true,
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
        isAdmin: true,
        isOwner: true,
        isPro: true,
        isLifetime: true,
      });

      render(<AdminConsoleView />);

      fireEvent.click(screen.getByTestId('admin-tab-users'));

      await waitFor(() => {
        expect(screen.getByTestId('admin-user-row-usr_target_1')).toBeDefined();
      });

      const userRow = screen.getByTestId('admin-user-row-usr_target_1');
      expect(userRow.textContent).toContain('350⚡');
      expect(userRow.textContent).toContain('50⚡');
      expect(userRow.textContent).toContain('300⚡');
      expect(userRow.textContent).toContain('Đã liên kết');

      const roleSelect = screen.getByTestId('admin-user-role-select-usr_target_1') as HTMLSelectElement;
      expect(roleSelect.value).toBe('user');

      fireEvent.change(roleSelect, { target: { value: 'founder' } });
      fireEvent.click(screen.getByTestId('admin-user-role-apply-usr_target_1'));

      await waitFor(() => {
        expect(postPayloads).toContainEqual({
          action: 'update_user',
          targetUserId: 'usr_target_1',
          operation: 'set_role',
          role: 'founder',
        });
      });
    });
  });

  describe('2. LegalViews initialTab Prop Sync & Dynamic Version', () => {
    it('syncs activeTab when initialTab prop changes and reads apkRelease version', () => {
      const { rerender } = render(<LegalViews initialTab="terms" />);
      expect(screen.getByText(/Điều khoản dịch vụ/i, { selector: 'h1, h1 *' })).toBeDefined();

      rerender(<LegalViews initialTab="privacy" />);
      expect(screen.getByText(/Chính sách bảo mật dữ liệu cá nhân/i)).toBeDefined();

      rerender(<LegalViews initialTab="about" />);
      expect(screen.getByText(new RegExp(`Phiên bản v${release.version}`))).toBeDefined();
    });
  });

  describe('3. DashboardView Vietnam Timezone Streak', () => {
    it('computes streak using Asia/Ho_Chi_Minh date even between 00:00 and 07:00 VN (UTC previous day)', () => {
      // 2026-11-10T18:30:00.000Z is 2026-11-11 01:30:00 GMT+7 (Vietnam)
      const vnEarlyMorningRef = new Date('2026-11-10T18:30:00.000Z');
      const dates = new Set(['2026-11-11', '2026-11-10', '2026-11-09']);
      expect(computeVietnamStreakDays(dates, vnEarlyMorningRef)).toBe(3);
    });
  });

  describe('4. /billing & /settings Admin Clutter Removal', () => {
    it('removes AdminCouponManager and fake hardcoded receipt from BillingView for Founder', () => {
      useAuthStore.setState({
        user: {
          id: 'usr_founder',
          email: 'namho03052k9@gmail.com',
          displayName: 'Nam Ho',
          plan: 'pro_lifetime',
          role: 'founder',
          app_metadata: { role: 'founder' },
          isLifetime: true,
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
        isAdmin: true,
        isOwner: true,
        isPro: true,
        isLifetime: true,
      });

      render(<BillingView />);

      expect(screen.queryByTestId('admin-coupon-manager')).toBeNull();
      expect(screen.queryByText(/vcb_lifetime_/i)).toBeNull();
      expect(screen.getByTestId('universal-coupon-redemption')).toBeDefined();
      fireEvent.click(screen.getByTestId('tab-coupon'));
      expect(screen.getByTestId('input-coupon-universal')).toBeDefined();
      expect(screen.getByTestId('btn-redeem-coupon-universal')).toBeDefined();
    });

    it('removes section-owner-superpowers and AdminCouponManager from SettingsView for Owner', () => {
      useAuthStore.setState({
        user: {
          id: 'usr_founder',
          email: 'namho03052k9@gmail.com',
          displayName: 'Nam Ho',
          plan: 'pro_lifetime',
          role: 'founder',
          app_metadata: { role: 'founder' },
          isLifetime: true,
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
        isAdmin: true,
        isOwner: true,
        isPro: true,
        isLifetime: true,
      });

      render(<SettingsView />);

      expect(screen.queryByTestId('section-owner-superpowers')).toBeNull();
      expect(screen.queryByTestId('btn-purge-zombie')).toBeNull();
      expect(screen.queryByTestId('admin-coupon-manager')).toBeNull();
    });
  });

  describe('5. MoMoPaymentModal couponCode Forwarding & QR/freeGranted Sync', () => {
    it('forwards initialCoupon as couponCode to /api/momo/create-payment and syncs qrCodeUrl', async () => {
      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
        data: { session: { access_token: 'aaa.bbb.ccc' } as any },
        error: null,
      });

      const createPaymentBodies: any[] = [];
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/momo/create-payment')) {
          createPaymentBodies.push(JSON.parse(String(init?.body || '{}')));
          return new Response(
            JSON.stringify({
              success: true,
              orderId: 'POMO_777888',
              amount: 29500,
              memo: 'POMO_777888',
              qrCodeUrl: 'https://vietqr.app/img?acc=AGBSPTJE34IA3A8SAAX&bank=VPBank&amount=29500&des=POMO_777888',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ isPaid: false, isPro: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
      globalThis.fetch = fetchMock as any;

      useAuthStore.setState({
        user: {
          id: 'usr_buyer_1',
          email: 'buyer@example.com',
          displayName: 'Buyer',
          plan: 'free',
          role: 'user',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
      });

      render(
        <MoMoPaymentModal
          isOpen={true}
          cycle="monthly"
          initialCoupon="PRO50"
          initialDiscountPercent={50}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      );

      await waitFor(() => {
        expect(createPaymentBodies.length).toBe(1);
      });

      expect(createPaymentBodies[0]).toMatchObject({
        userId: 'usr_buyer_1',
        planId: '1_month',
        couponCode: 'PRO50',
      });

      await waitFor(() => {
        const qrImg = screen.getByTestId('momo-qr-image') as HTMLImageElement;
        expect(qrImg.src).toContain('amount=29500');
        expect(qrImg.src).toContain('POMO_777888');
      });
    });

    it('activates PRO immediately when /api/momo/create-payment returns freeGranted: true', async () => {
      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
        data: { session: { access_token: 'aaa.bbb.ccc' } as any },
        error: null,
      });

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/momo/create-payment')) {
          return new Response(
            JSON.stringify({
              success: true,
              freeGranted: true,
              orderId: 'POMO_FREE99',
              amount: 0,
              planId: '1_month',
              durationDays: 30,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ isPaid: false, isPro: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
      globalThis.fetch = fetchMock as any;

      useAuthStore.setState({
        user: {
          id: 'usr_buyer_2',
          email: 'buyer2@example.com',
          displayName: 'Buyer Two',
          plan: 'free',
          role: 'user',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
      });

      render(
        <MoMoPaymentModal
          isOpen={true}
          cycle="monthly"
          initialCoupon="FREE30"
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByTestId('momo-success-view')).toBeDefined();
      });
    });
  });

  describe('6. SettingsWidget Credits Infinity Consistency', () => {
    it('displays Credits ∞ for Founder email session even without app_metadata.role or store isOwner', () => {
      useAuthStore.setState({
        user: {
          id: 'usr_founder_email_only',
          email: 'namho03052k9@gmail.com',
          displayName: 'Nam Ho',
          plan: 'lifetime',
          role: 'user',
          createdAt: Date.now(),
        },
        isAuthenticated: true,
        isLoggedIn: true,
        isOwner: false,
        isAdmin: false,
        effectiveBadge: 'Founder VIP',
      });

      render(<SettingsWidget />);

      expect(screen.getByText(/Credits ∞/)).toBeDefined();
    });
  });
});
