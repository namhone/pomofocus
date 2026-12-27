import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import adminHandler from '../../api/admin';
import contactHandler, { resetContactRateLimitForTests } from '../../api/contact';
import { AdminRouteGuard } from '../../src/components/AdminConsoleView';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useLayoutStore } from '../../src/stores/useLayoutStore';
import { useBackgroundStore } from '../../src/stores/useBackgroundStore';
import {
  USER_SETTINGS_KEY_PREFIX,
  USER_SETTINGS_TS_PREFIX,
  userSettingsService,
} from '../../src/services/userSettingsService';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as any,
    setHeader(k: string, v: string) {
      this.headers[k.toLowerCase()] = v;
      return this;
    },
    status(c: number) {
      this.statusCode = c;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
  return res;
}

describe('Admin API Access Control Matrix (/api/admin)', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://test-project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  const mockAuthUser = (userObj: any | null, status = 200) => {
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('/auth/v1/user')) {
        if (!userObj || status !== 200) {
          return new Response('Unauthorized', { status: 401 });
        }
        return new Response(JSON.stringify(userObj), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
  };

  it('rejects unauthenticated requests with 401', async () => {
    mockAuthUser(null, 401);
    const res = createMockRes();
    await adminHandler({ method: 'GET', headers: {}, query: { tab: 'overview' } }, res);
    expect(res.statusCode).toBe(401);
  });

  it('rejects invalid / expired Bearer JWT with 401', async () => {
    mockAuthUser(null, 401);
    const res = createMockRes();
    await adminHandler(
      { method: 'GET', headers: { authorization: 'Bearer bad.jwt.token' }, query: { tab: 'overview' } },
      res
    );
    expect(res.statusCode).toBe(401);
  });

  it.each([
    ['free student', { id: 'u1', email: 'student@example.com', email_confirmed_at: '2026-01-01', app_metadata: { role: 'user' } }],
    ['paying pro user', { id: 'u2', email: 'pro@example.com', email_confirmed_at: '2026-01-01', app_metadata: { role: 'user', plan: 'pro' } }],
    ['vip friend', { id: 'u3', email: 'tony31082009@gmail.com', email_confirmed_at: '2026-01-01', app_metadata: { role: 'user' } }],
    ['forged user_metadata.role=admin', { id: 'u4', email: 'attacker@example.com', email_confirmed_at: '2026-01-01', user_metadata: { role: 'admin' }, app_metadata: { role: 'user' } }],
    ['unconfirmed owner email', { id: 'u5', email: 'namho03052k9@gmail.com', email_confirmed_at: null, confirmed_at: null, app_metadata: { role: 'user' } }],
  ])('blocks %s with HTTP 403', async (_label, mockUser) => {
    mockAuthUser(mockUser);
    const res = createMockRes();
    await adminHandler(
      { method: 'GET', headers: { authorization: 'Bearer valid.jwt.token' }, query: { tab: 'overview' } },
      res
    );
    expect(res.statusCode).toBe(403);
  });

  it('allows confirmed owner email and app_metadata.role=admin with HTTP 200', async () => {
    mockAuthUser({
      id: 'owner-1',
      email: 'namho03052k9@gmail.com',
      email_confirmed_at: '2026-01-01T00:00:00Z',
      app_metadata: { role: 'user' },
    });
    const res1 = createMockRes();
    await adminHandler(
      { method: 'GET', headers: { authorization: 'Bearer valid.owner.jwt' }, query: { tab: 'overview' } },
      res1
    );
    expect(res1.statusCode).toBe(200);
    expect(res1.body.success).toBe(true);

    mockAuthUser({
      id: 'admin-1',
      email: 'ops@pomofocus.vn',
      email_confirmed_at: '2026-01-01T00:00:00Z',
      app_metadata: { role: 'admin' },
    });
    const res2 = createMockRes();
    await adminHandler(
      { method: 'GET', headers: { authorization: 'Bearer valid.admin.jwt' }, query: { tab: 'overview' } },
      res2
    );
    expect(res2.statusCode).toBe(200);
  });
});

describe('AdminRouteGuard UI protection', () => {
  it('blocks guest, student, vipFriend, forged user_metadata, and unconfirmed owner email', () => {
    const blockedUsers: Array<any> = [
      null,
      { id: 'u1', email: 'student@example.com', role: 'user', plan: 'free' },
      { id: 'u2', email: 'pro@example.com', role: 'user', plan: 'lifetime' },
      { id: 'u3', email: 'tony31082009@gmail.com', role: 'user', plan: 'lifetime' },
      { id: 'u4', email: 'evil@example.com', role: 'user', user_metadata: { role: 'admin' } },
      { id: 'u5', email: 'namho03052k9@gmail.com', role: 'user', emailConfirmed: false },
    ];

    for (const user of blockedUsers) {
      useAuthStore.setState({ user, isAuthenticated: Boolean(user) });
      const { unmount } = render(
        <AdminRouteGuard>
          <div data-testid="secret-admin-panel">Secret</div>
        </AdminRouteGuard>
      );
      expect(screen.getByTestId('admin-forbidden-card')).toBeDefined();
      expect(screen.queryByTestId('secret-admin-panel')).toBeNull();
      unmount();
    }
  });

  it('renders protected panel for confirmed admin/founder', () => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: 'owner-1',
        email: 'namho03052k9@gmail.com',
        role: 'founder',
        emailConfirmed: true,
        app_metadata: { role: 'founder' },
      } as any,
    });
    render(
      <AdminRouteGuard>
        <div data-testid="secret-admin-panel">Allowed</div>
      </AdminRouteGuard>
    );
    expect(screen.getByTestId('secret-admin-panel')).toBeDefined();
  });
});

describe('Per-user cloud sync isolation (userSettingsService)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('does NOT let User A timestamp overwrite User B cloud settings on the same browser', async () => {
    // Simulate User A editing locally at a very recent timestamp
    localStorage.setItem(`${USER_SETTINGS_TS_PREFIX}user-a`, String(Date.now() + 60_000));
    localStorage.setItem(
      `${USER_SETTINGS_KEY_PREFIX}user-a`,
      JSON.stringify({ dock_position: 'left', theme: 'rose', updated_at: Date.now() + 60_000 })
    );

    // User B logs in with older cloud settings (should STILL win because User B has no local timestamp!)
    const userBCloud = {
      dock_position: 'top' as const,
      theme: 'blue' as const,
      workspace_layout: {
        widgets: {
          tasks: { x: 420, y: 120, width: 350, height: 420, isOpen: true },
        },
        isHeaderExpanded: true,
      },
      background: {
        activePresetId: 'oceans-wave',
        blurLevel: 6,
        brightnessLevel: 90,
        overlayOpacity: 35,
        ambientEffect: 'rain' as const,
        videoQuality: 'hd' as const,
      },
      updated_at: 1000,
    };

    await userSettingsService.mergeSettingsOnLogin('user-b', userBCloud);

    expect(useLayoutStore.getState().dockPosition).toBe('top');
    expect(useLayoutStore.getState().widgets.tasks.x).toBe(420);
    expect(useLayoutStore.getState().isHeaderExpanded).toBe(true);
    expect(useBackgroundStore.getState().activePresetId).toBe('oceans-wave');
    expect(useBackgroundStore.getState().videoQuality).toBe('hd');
  });

  it('resets local layout/background state cleanly on logout', () => {
    useBackgroundStore.getState().selectPreset('oceans-wave');
    useBackgroundStore.getState().setBlur(10);
    userSettingsService.resetLocalStateForLogout();

    expect(useBackgroundStore.getState().activePresetId).toBe('deep-space');
    expect(useBackgroundStore.getState().blurLevel).toBe(0);
  });
});

describe('api/contact support_tickets fallback', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetContactRateLimitForTests();
    process.env.SUPABASE_URL = 'https://test-project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
    delete process.env.RESEND_API_KEY;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('saves billing issue report to Supabase support_tickets even without RESEND_API_KEY', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([{ id: 'ticket-123' }]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock;

    const res = createMockRes();
    await contactHandler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.1.2.3' },
        body: {
          name: 'Minh',
          email: 'minh@example.com',
          topic: 'billing',
          orderCode: 'POMO-TEST-01',
          message: 'Mình đã chuyển khoản nhưng đơn chưa kích hoạt.',
        },
      },
      res
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.savedTicket).toBe(true);
    expect(res.body.ticketId).toBe('ticket-123');
    const [url, opts] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/rest/v1/support_tickets');
    expect(JSON.parse(opts.body).order_code).toBe('POMO-TEST-01');
  });
});
