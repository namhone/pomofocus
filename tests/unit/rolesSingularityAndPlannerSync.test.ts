import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OWNER_EMAILS,
  LADY_BOSS_EMAIL,
  VIP_FRIEND_EMAILS,
  VIP_FRIEND_EMAIL,
  isOwnerEmail,
  isLadyBoss,
  isVipFriend,
  isAdminUser,
  hasVipAccess,
} from '../../src/config/roles';
import {
  OWNER_EMAILS as AUTH_OWNERS,
  isAdmin as authIsAdmin,
} from '../../src/services/authService';
import { OWNER_EMAILS as BADGE_OWNERS } from '../../src/utils/userBadge';
import { OWNER_EMAILS as PROFILE_OWNERS, ProfileService, localProfileCache } from '../../src/services/profileService';
import { MASTER_ADMINS } from '../../src/services/roomService';
import { STREAMLINED_COMPARISON_FEATURES } from '../../src/config/pricing';
import { useLayoutStore } from '../../src/stores/useLayoutStore';
import { getStaticRouteTitle } from '../../src/stores/useTimerStore';
import { db } from '../../src/db';
import { PlannerCloudService } from '../../src/services/plannerCloudService';
import { syncQueueService } from '../../src/services/syncQueueService';
import { supabase } from '../../src/lib/supabase';
import { couponService } from '../../src/services/couponService';

describe('M2 Contracts: Canonical Roles, Pricing, Layout Singularity, Security & Planner Cloud Sync', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    localProfileCache.clear();
    await db.planner_blocks.clear();
    await db.sync_queue.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('1. Canonical Roles & Trust Boundary (src/config/roles.ts)', () => {
    it('defines exactly 2 OWNER_EMAILS and 1 VIP_FRIEND_EMAIL, re-exported across services', () => {
      expect(OWNER_EMAILS).toEqual([
        'namho03052k9@gmail.com',
        'huyentrantt09@gmail.com',
      ]);
      expect(LADY_BOSS_EMAIL).toBe('huyentrantt09@gmail.com');
      expect(VIP_FRIEND_EMAILS).toEqual(['tony31082009@gmail.com']);
      expect(VIP_FRIEND_EMAIL).toBe('tony31082009@gmail.com');

      expect(AUTH_OWNERS).toEqual(OWNER_EMAILS);
      expect(BADGE_OWNERS).toEqual(OWNER_EMAILS);
      expect(PROFILE_OWNERS).toEqual(OWNER_EMAILS);
      expect(MASTER_ADMINS).toEqual(OWNER_EMAILS);
      expect(authIsAdmin).toBe(isAdminUser);
    });

    it('isOwnerEmail, isLadyBoss, and isVipFriend normalize whitespace and casing', () => {
      expect(isOwnerEmail('  NAMHO03052K9@GMAIL.COM  ')).toBe(true);
      expect(isOwnerEmail('tony31082009@gmail.com')).toBe(false);
      expect(isLadyBoss('HUYENTRANTT09@GMAIL.COM')).toBe(true);
      expect(isVipFriend('  Tony31082009@gmail.com ')).toBe(true);
    });

    it('isAdminUser never escalates from email, user_metadata.role, plan, badge, or credits', () => {
      expect(isAdminUser({ email: 'namho03052k9@gmail.com', role: 'user' })).toBe(false);
      expect(isAdminUser({ email: 'tony31082009@gmail.com', role: 'user' })).toBe(false);
      expect(isAdminUser({ user_metadata: { role: 'admin' } })).toBe(false);
      expect(isAdminUser({ user_metadata: { role: 'founder' } })).toBe(false);
      expect(isAdminUser({ plan: 'lifetime', badge: 'Founder VIP' })).toBe(false);

      expect(isAdminUser({ role: 'admin' })).toBe(true);
      expect(isAdminUser({ role: 'founder' })).toBe(true);
      expect(isAdminUser({ app_metadata: { role: 'admin' } })).toBe(true);
      expect(isAdminUser(null, { user: { app_metadata: { role: 'founder' } } })).toBe(true);
    });

    it('hasVipAccess grants UI access for owners, VIP friend, lifetime, and pro tiers', () => {
      expect(hasVipAccess({ email: 'namho03052k9@gmail.com' })).toBe(true);
      expect(hasVipAccess({ email: 'tony31082009@gmail.com' })).toBe(true);
      expect(hasVipAccess({ plan: 'pro_monthly' })).toBe(true);
      expect(hasVipAccess({ plan: 'free' })).toBe(false);
    });
  });

  describe('2. Pricing Streamlined Copy & Timer Static Route Titles', () => {
    it('aligns STREAMLINED_COMPARISON_FEATURES AI credits copy with pricing cards and forbids ❌', () => {
      const aiRow = STREAMLINED_COMPARISON_FEATURES.find((r) => r.id === 'ai_limit');
      expect(aiRow).toBeDefined();
      expect(aiRow?.pro).toContain('1.500⚡/tháng');
      expect(aiRow?.pro).toContain('20.000⚡/năm');
      expect(aiRow?.lifetime).toContain('1.000⚡/tuần');

      for (const row of STREAMLINED_COMPARISON_FEATURES) {
        expect(String(row.free)).not.toContain('❌');
        expect(String(row.pro)).not.toContain('❌');
        expect(String(row.lifetime)).not.toContain('❌');
      }
    });

    it('includes /admin in ROUTE_STATIC_TITLES via getStaticRouteTitle', () => {
      expect(getStaticRouteTitle('/admin')).toContain('Admin');
    });
  });

  describe('3. Layout Store Singularity, Expanded Header Offset & No window.confirm', () => {
    it('supports spacesActiveTab switching between wallpapers and audio', () => {
      expect(useLayoutStore.getState().spacesActiveTab).toBe('wallpapers');
      useLayoutStore.getState().setSpacesActiveTab('audio');
      expect(useLayoutStore.getState().spacesActiveTab).toBe('audio');
      useLayoutStore.getState().setSpacesActiveTab('wallpapers');
      expect(useLayoutStore.getState().spacesActiveTab).toBe('wallpapers');
    });

    it('clamps open desktop widgets below minY >= 64 when header is expanded and resets without window.confirm', () => {
      const confirmSpy = vi.spyOn(window, 'confirm');
      useLayoutStore.setState((s) => ({
        ...s,
        isMobile: false,
        isHeaderExpanded: false,
        widgets: {
          ...s.widgets,
          timer: { ...s.widgets.timer, isOpen: true, y: 20 },
        },
      }));

      useLayoutStore.getState().setHeaderExpanded(true);
      expect(useLayoutStore.getState().isHeaderExpanded).toBe(true);
      expect(useLayoutStore.getState().widgets.timer.y).toBeGreaterThanOrEqual(64);

      useLayoutStore.getState().placeWidget('timer', 100, 12);
      expect(useLayoutStore.getState().widgets.timer.y).toBeGreaterThanOrEqual(64);

      useLayoutStore.getState().resetLayout({ skipConfirm: true });
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(useLayoutStore.getState().isHeaderExpanded).toBe(false);

      // Even without skipConfirm, real non-mocked window.confirm is not invoked
      confirmSpy.mockRestore();
      useLayoutStore.getState().setHeaderExpanded(true);
      useLayoutStore.getState().resetLayout();
      expect(useLayoutStore.getState().isHeaderExpanded).toBe(false);
    });
  });

  describe('4. Supabase Client Auth Endpoints & Privileged Column Stripping', () => {
    it('auth.updateUser calls PUT /auth/v1/user and auth.verifyOtp calls POST /auth/v1/verify', async () => {
      const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
      const payload = Buffer.from(JSON.stringify({ sub: 'u_1' })).toString('base64url');
      const jwt = `${header}.${payload}.sig`;
      localStorage.setItem('sb_auth_session', JSON.stringify({ access_token: jwt, user: { id: 'u_1' } }));

      const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = new URL(String(input));
        if (u.pathname === '/auth/v1/user' && init?.method === 'PUT') {
          return new Response(JSON.stringify({ user: { id: 'u_1', email: 'u1@test.com' } }), { status: 200 });
        }
        if (u.pathname === '/auth/v1/verify' && init?.method === 'POST') {
          return new Response(
            JSON.stringify({ access_token: jwt, refresh_token: 'r_1', user: { id: 'u_1', email: 'u1@test.com' } }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchSpy);

      const updRes = await supabase.auth.updateUser({ password: 'new_password_123' });
      expect(updRes.error).toBeNull();
      expect(updRes.data.user?.id).toBe('u_1');

      const verRes = await supabase.auth.verifyOtp({ email: 'u1@test.com', token: '123456', type: 'recovery' });
      expect(verRes.error).toBeNull();
      expect(verRes.data.session?.access_token).toBe(jwt);

      const oauthRes = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: 'pomofocus://oauth/callback', skipBrowserRedirect: true },
      });
      expect(oauthRes.error).toBeNull();
      expect(oauthRes.data?.url).toContain('pomofocus%3A%2F%2Foauth%2Fcallback');
    });

    it('ProfileService strips privileged columns on ensureProfileForUser and updateFields', async () => {
      const sentPayloads: any[] = [];
      vi.spyOn(supabase, 'from').mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
            single: async () => ({ data: null, error: null }),
          }),
        }),
        upsert: async (payload: any) => {
          sentPayloads.push(payload);
          return { data: payload, error: null };
        },
        update: (payload: any) => {
          sentPayloads.push(payload);
          return {
            eq: () => ({
              select: async () => ({ data: [{ id: 'u_priv' }], error: null }),
            }),
          };
        },
      }) as any);

      await ProfileService.ensureProfileForUser({
        id: 'u_priv',
        email: 'priv@test.com',
        displayName: 'Priv Test',
        role: 'founder',
        plan: 'lifetime',
        isLifetime: true,
      });

      await ProfileService.updateFields('u_priv', {
        full_name: 'Updated Name',
        role: 'admin',
        plan: 'lifetime',
        plan_expires_at: null,
        is_lifetime: true,
        credits: 999999,
        ai_credits_balance: 999999,
        free_credits: 9999,
        purchased_credits: 9999,
      } as any);

      expect(sentPayloads.length).toBeGreaterThanOrEqual(2);
      for (const p of sentPayloads) {
        expect(p.role).toBeUndefined();
        expect(p.plan).toBeUndefined();
        expect(p.plan_expires_at).toBeUndefined();
        expect(p.is_lifetime).toBeUndefined();
        expect(p.credits).toBeUndefined();
        expect(p.ai_credits_balance).toBeUndefined();
        expect(p.free_credits).toBeUndefined();
        expect(p.purchased_credits).toBeUndefined();
      }
    });

    it('couponService authenticates POST /api/coupons with Supabase Bearer token and skips client plan PATCH', async () => {
      const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
      const payload = Buffer.from(JSON.stringify({ sub: 'u_coupon' })).toString('base64url');
      const jwt = `${header}.${payload}.sig`;
      localStorage.setItem('sb_auth_session', JSON.stringify({ access_token: jwt, user: { id: 'u_coupon' } }));

      const updateFieldsSpy = vi.spyOn(ProfileService, 'updateFields');
      const apiCalls: Array<{ url: string; auth?: string; body?: any }> = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const headers = (init?.headers || {}) as Record<string, string>;
          apiCalls.push({
            url,
            auth: headers.Authorization || headers.authorization,
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
          });
          return new Response(
            JSON.stringify({
              success: true,
              message: 'Đã đổi mã thành công',
              coupon: { code: 'EIU', type: 'free_lifetime' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        })
      );

      const res = await couponService.redeemCouponAsync('EIU', {
        id: 'u_coupon',
        email: 'student@test.com',
        displayName: 'Student',
        plan: 'free',
        createdAt: Date.now(),
      });

      expect(res.success).toBe(true);
      const redeemCall = apiCalls.find((c) => c.url.includes('/api/coupons') && c.body?.action === 'redeem');
      expect(redeemCall).toBeDefined();
      expect(redeemCall?.auth).toBe(`Bearer ${jwt}`);
      expect(updateFieldsSpy).not.toHaveBeenCalled();
    });
  });

  describe('5. Planner Blocks Cloud Sync (Dexie v4 + PlannerCloudService + SyncQueue)', () => {
    it('supports Dexie v4 planner_blocks schema and syncQueueService flush', async () => {
      const remoteBlocks = new Map<string, any>();

      vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
        if (table !== 'planner_blocks') return {} as any;
        return {
          select: () => {
            const filters: Record<string, any> = {};
            const qb: any = {
              eq: (col: string, val: any) => {
                filters[col] = val;
                return qb;
              },
              maybeSingle: async () => {
                const row = filters.id ? remoteBlocks.get(filters.id) || null : null;
                return { data: row && row.user_id === filters.user_id ? row : null, error: null };
              },
              single: async () => {
                const row = filters.id ? remoteBlocks.get(filters.id) || null : null;
                return { data: row && row.user_id === filters.user_id ? row : null, error: null };
              },
              then: (resolve: any) =>
                Promise.resolve({
                  data: [...remoteBlocks.values()].filter((r) => !filters.user_id || r.user_id === filters.user_id),
                  error: null,
                }).then(resolve),
            };
            return qb;
          },
          insert: async (row: any) => {
            remoteBlocks.set(row.id, row);
            return { data: row, error: null };
          },
          update: (payload: any) => ({
            eq: (_c1: string, id: string) => ({
              eq: () => ({
                eq: async () => {
                  remoteBlocks.set(id, { ...remoteBlocks.get(id), ...payload });
                  return { data: [remoteBlocks.get(id)], error: null };
                },
              }),
            }),
          }),
          delete: () => ({
            eq: (_c1: string, id: string) => ({
              eq: async () => {
                remoteBlocks.delete(id);
                return { data: null, error: null };
              },
            }),
          }),
        } as any;
      });

      // 1. Guest block creation & login migration
      await PlannerCloudService.upsertBlock(
        { id: 'blk-guest-1', dateString: '2026-12-26', startHour: 9, title: 'Ôn Giải tích' },
        'guest'
      );
      await PlannerCloudService.mergeGuestBlocksOnLogin('user-planner-1');
      expect(remoteBlocks.get('blk-guest-1')?.title).toBe('Ôn Giải tích');
      expect(remoteBlocks.get('blk-guest-1')?.user_id).toBe('user-planner-1');

      // 2. Authenticated upsert & fetch
      await PlannerCloudService.upsertBlock(
        { id: 'blk-cloud-2', dateString: '2026-12-26', startHour: 14, title: 'Luyện Reading', completed: true },
        'user-planner-1'
      );
      await syncQueueService.flushQueue('user-planner-1');
      expect(remoteBlocks.get('blk-cloud-2')?.completed).toBe(true);

      // 3. Delete sync
      await PlannerCloudService.deleteBlock('blk-guest-1', 'user-planner-1');
      await syncQueueService.flushQueue('user-planner-1');
      expect(remoteBlocks.has('blk-guest-1')).toBe(false);

      const blocks = await PlannerCloudService.fetchBlocks('user-planner-1');
      expect(blocks.map((b) => b.id)).toEqual(['blk-cloud-2']);
    });
  });
});
