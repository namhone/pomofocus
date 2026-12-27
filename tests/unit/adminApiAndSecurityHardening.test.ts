import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { applyCorsHeaders } from '../../api/_lib/auth';
import couponsHandler from '../../api/coupons';
import roomsHandler, { clearRoomCacheForTests } from '../../api/rooms';
import adminHandler from '../../api/admin';
import deleteAccountHandler from '../../api/account/delete';
import companionHandler, { resetCompanionRateLimitForTests } from '../../api/ai/companion';
import momoCreateHandler from '../../api/_lib/momo/create-payment';
import momoIpnHandler from '../../api/_lib/momo/ipn';

const createMockRes = () => {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: null as any,
    chunks: [] as string[],
    setHeader: vi.fn((k: string, v: string) => {
      res.headers[k.toLowerCase()] = v;
      return res;
    }),
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: vi.fn((data: any) => {
      res.body = data;
      return res;
    }),
    write: vi.fn((chunk: string) => {
      res.chunks.push(chunk);
    }),
    end: vi.fn(() => res),
  };
  return res;
};

describe('M1 Serverless Security, CORS, Admin API & Account Delete Hardening', () => {
  const originalEnv = process.env;
  const SB_URL = 'https://mock-sb.supabase.co';
  const SR_KEY = 'mock_service_role_key';

  beforeEach(() => {
    vi.restoreAllMocks();
    clearRoomCacheForTests();
    resetCompanionRateLimitForTests();
    process.env = {
      ...originalEnv,
      SUPABASE_URL: SB_URL,
      SUPABASE_SERVICE_ROLE_KEY: SR_KEY,
      SUPABASE_ANON_KEY: 'mock_anon_key',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('1. CORS Allowlist (api/_lib/auth.ts)', () => {
    it('echoes allowlisted origins with Vary: Origin and never emits wildcard *', () => {
      for (const origin of [
        'https://pomofocus-workspace.vercel.app',
        'https://pomodoro-workspace-git-feat.vercel.app',
        'capacitor://localhost',
        'http://localhost:5173',
      ]) {
        const res = createMockRes();
        const handled = applyCorsHeaders({ method: 'GET', headers: { origin } }, res);
        expect(handled).toBe(false);
        expect(res.headers['access-control-allow-origin']).toBe(origin);
        expect(res.headers['vary']).toBe('Origin');
      }
    });

    it('omits Access-Control-Allow-Origin for untrusted origins and rejects OPTIONS preflight with 403', () => {
      const resGet = createMockRes();
      applyCorsHeaders({ method: 'GET', headers: { origin: 'https://evil.attacker.test' } }, resGet);
      expect(resGet.headers['access-control-allow-origin']).toBeUndefined();
      expect(resGet.headers['vary']).toBe('Origin');

      const resOpt = createMockRes();
      const handled = applyCorsHeaders({ method: 'OPTIONS', headers: { origin: 'https://evil.attacker.test' } }, resOpt);
      expect(handled).toBe(true);
      expect(resOpt.statusCode).toBe(403);
    });
  });

  describe('2. Coupons API Authorization & Server-side Redemption (api/coupons.ts)', () => {
    it('rejects GET /api/coupons without ?code= for unauthenticated (401) and non-admin (403)', async () => {
      const res401 = createMockRes();
      await couponsHandler({ method: 'GET', query: {}, headers: {} }, res401);
      expect(res401.statusCode).toBe(401);

      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'user-1', email: 'student@example.com', email_confirmed_at: '2026-01-01', app_metadata: { role: 'user' } }))
      );
      const res403 = createMockRes();
      await couponsHandler({ method: 'GET', query: {}, headers: { authorization: 'Bearer user-jwt' } }, res403);
      expect(res403.statusCode).toBe(403);
    });

    it('strips createdBy PII on public GET /api/coupons?code=PRO50', async () => {
      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify([{ code: 'PRO50', type: 'discount_percent', discount_percent: 50, is_active: true, created_by: 'admin-secret-id' }]))
      );
      const res = createMockRes();
      await couponsHandler({ method: 'GET', query: { code: 'PRO50' }, headers: {} }, res);
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.coupon.createdBy).toBeUndefined();
    });

    it('rejects unauthenticated and non-admin POST create/delete/toggle_active/update_max_uses', async () => {
      for (const action of ['create', 'toggle_active', 'delete', 'update_max_uses']) {
        const res401 = createMockRes();
        await couponsHandler({ method: 'POST', headers: {}, body: { action, code: 'HACK' } }, res401);
        expect(res401.statusCode).toBe(401);

        global.fetch = vi.fn().mockResolvedValueOnce(
          new Response(JSON.stringify({ id: 'user-1', email: 'student@example.com', app_metadata: { role: 'user' } }))
        );
        const res403 = createMockRes();
        await couponsHandler({ method: 'POST', headers: { authorization: 'Bearer u1' }, body: { action, code: 'HACK' } }, res403);
        expect(res403.statusCode).toBe(403);
      }
    });

    it('enforces auth & server-derived userId on POST redeem_dynamic', async () => {
      const res401 = createMockRes();
      await couponsHandler({ method: 'POST', headers: {}, body: { action: 'redeem_dynamic', code: 'EIU', userId: 'victim' } }, res401);
      expect(res401.statusCode).toBe(401);

      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'real-uid', email: 'u@example.com', app_metadata: {} }))
      );
      const res403 = createMockRes();
      await couponsHandler(
        { method: 'POST', headers: { authorization: 'Bearer tok' }, body: { action: 'redeem_dynamic', code: 'EIU', userId: 'other-uid' } },
        res403
      );
      expect(res403.statusCode).toBe(403);

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'real-uid', email: 'u@example.com', app_metadata: {} }));
        }
        if (url.includes('/rpc/redeem_dynamic_coupon')) {
          return new Response(JSON.stringify({ success: true, applied_server_side: true, code: 'EIU', type: 'lifetime' }));
        }
        return new Response('{}', { status: 404 });
      });
      const res200 = createMockRes();
      await couponsHandler(
        { method: 'POST', headers: { authorization: 'Bearer tok' }, body: { action: 'redeem_dynamic', code: 'EIU' } },
        res200
      );
      expect(res200.statusCode).toBe(200);
      expect(res200.body.success).toBe(true);
    });

    it('fails closed on POST redeem/redeem_dynamic when SUPABASE_URL is configured (never falls back to OFFICIAL_COUPONS)', async () => {
      // 1. Missing SUPABASE_SERVICE_ROLE_KEY -> 500
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'real-uid', email: 'u@example.com', app_metadata: {} }));
        }
        return new Response('{}', { status: 404 });
      });
      const res500 = createMockRes();
      await couponsHandler(
        { method: 'POST', headers: { authorization: 'Bearer tok' }, body: { action: 'redeem_dynamic', code: 'EIU' } },
        res500
      );
      expect(res500.statusCode).toBe(500);
      expect(res500.body.success).toBe(false);

      // Restore serviceRoleKey
      process.env.SUPABASE_SERVICE_ROLE_KEY = SR_KEY;

      // 2. redeem_dynamic_coupon RPC returns !ok (500) -> 502 fail-closed (no OFFICIAL_COUPONS fallback)
      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'real-uid', email: 'u@example.com', app_metadata: {} }));
        }
        if (url.includes('/rpc/redeem_dynamic_coupon')) {
          return new Response(JSON.stringify({ error: 'db down' }), { status: 500 });
        }
        return new Response('{}', { status: 404 });
      });
      const res502RpcErr = createMockRes();
      await couponsHandler(
        { method: 'POST', headers: { authorization: 'Bearer tok' }, body: { action: 'redeem', code: 'BOSSSECRET' } },
        res502RpcErr
      );
      expect(res502RpcErr.statusCode).toBe(502);
      expect(res502RpcErr.body.success).toBe(false);

      // 3. redeem_dynamic_coupon RPC throws network error -> 502 fail-closed (no OFFICIAL_COUPONS fallback)
      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'real-uid', email: 'u@example.com', app_metadata: {} }));
        }
        if (url.includes('/rpc/redeem_dynamic_coupon')) {
          throw new Error('ECONNRESET');
        }
        return new Response('{}', { status: 404 });
      });
      const res502Throw = createMockRes();
      await couponsHandler(
        { method: 'POST', headers: { authorization: 'Bearer tok' }, body: { action: 'redeem_dynamic', code: 'EIU' } },
        res502Throw
      );
      expect(res502Throw.statusCode).toBe(502);
      expect(res502Throw.body.success).toBe(false);
    });
  });

  describe('3. Rooms API Auth & Secret Stripping (api/rooms.ts)', () => {
    it('requires auth for POST/DELETE and prevents cross-user overwrite & passcode leakage', async () => {
      const unauthPost = createMockRes();
      await roomsHandler({ method: 'POST', headers: {}, body: { roomId: 'room-abc', title: 'Test' } }, unauthPost);
      expect(unauthPost.statusCode).toBe(401);

      global.fetch = vi.fn().mockImplementation(async (url: string, opts?: any) => {
        const auth = opts?.headers?.Authorization || '';
        if (url.includes('/auth/v1/user')) {
          if (auth.includes('owner-tok')) return new Response(JSON.stringify({ id: 'owner-1', email: 'o@test.com', app_metadata: {} }));
          return new Response(JSON.stringify({ id: 'attacker-2', email: 'a@test.com', app_metadata: {} }));
        }
        return new Response('{}', { status: 200 });
      });

      const ownerPost = createMockRes();
      await roomsHandler(
        {
          method: 'POST',
          headers: { authorization: 'Bearer owner-tok' },
          body: { roomId: 'study-secret-room', title: 'Private', passcode: '9999', activeInviteToken: 'tok-xyz', hostEmail: 'o@test.com' },
        },
        ownerPost
      );
      expect(ownerPost.statusCode).toBe(200);

      // Public GET strips passcode, activeInviteToken, inviteTokens, hostEmail
      const pubGet = createMockRes();
      await roomsHandler({ method: 'GET', query: { id: 'study-secret-room' }, headers: {} }, pubGet);
      expect(pubGet.statusCode).toBe(200);
      expect(pubGet.body.room.passcode).toBeUndefined();
      expect(pubGet.body.room.activeInviteToken).toBeUndefined();
      expect(pubGet.body.room.hostEmail).toBe('');

      // Attacker cannot overwrite or close owner's room
      const attackerPost = createMockRes();
      await roomsHandler(
        { method: 'POST', headers: { authorization: 'Bearer atk-tok' }, body: { roomId: 'study-secret-room', title: 'Hijacked' } },
        attackerPost
      );
      expect(attackerPost.statusCode).toBe(403);

      const attackerDel = createMockRes();
      await roomsHandler({ method: 'DELETE', query: { id: 'study-secret-room' }, headers: { authorization: 'Bearer atk-tok' } }, attackerDel);
      expect(attackerDel.statusCode).toBe(403);
    });
  });

  describe('4. Admin Console API (api/admin.ts)', () => {
    it('enforces 401/403 RBAC, hides secret values on overview, projects safe user columns, and logs audits', async () => {
      const res401 = createMockRes();
      await adminHandler({ method: 'GET', query: { tab: 'overview' }, headers: {} }, res401);
      expect(res401.statusCode).toBe(401);

      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'u1', email: 'tony31082009@gmail.com', email_confirmed_at: '2026-01-01', app_metadata: { role: 'user' } }))
      );
      const res403 = createMockRes();
      await adminHandler({ method: 'GET', query: { tab: 'overview' }, headers: { authorization: 'Bearer vip-friend' } }, res403);
      expect(res403.statusCode).toBe(403);

      const capturedUrls: string[] = [];
      const auditPayloads: any[] = [];
      global.fetch = vi.fn().mockImplementation(async (url: string, opts?: any) => {
        capturedUrls.push(url);
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'founder-1', email: 'namho03052k9@gmail.com', email_confirmed_at: '2026-01-01', app_metadata: { role: 'founder' } }));
        }
        if (url.includes('/rest/v1/admin_audit_logs') && opts?.method === 'POST') {
          auditPayloads.push(JSON.parse(opts.body));
          return new Response(null, { status: 201 });
        }
        if (url.includes('/rest/v1/profiles') && (!opts?.method || opts.method === 'GET')) {
          return new Response(JSON.stringify([{ id: 'target-1', email: 't@test.com', plan: 'free', ai_credits_balance: 50 }]));
        }
        return new Response(JSON.stringify([]), { status: 200 });
      });

      const resOverview = createMockRes();
      await adminHandler({ method: 'GET', query: { tab: 'overview' }, headers: { authorization: 'Bearer founder-tok' } }, resOverview);
      expect(resOverview.statusCode).toBe(200);
      expect(typeof resOverview.body.overview.health.serviceRoleKey).toBe('boolean');
      expect(JSON.stringify(resOverview.body)).not.toContain(SR_KEY);

      const resUsers = createMockRes();
      await adminHandler({ method: 'GET', query: { tab: 'users', q: 't@test.com' }, headers: { authorization: 'Bearer founder-tok' } }, resUsers);
      expect(resUsers.statusCode).toBe(200);
      const usersQueryUrl = capturedUrls.find((u) => u.includes('/rest/v1/profiles?')) || '';
      expect(usersQueryUrl).not.toContain('totp_secret');
      expect(usersQueryUrl).not.toContain('backup_codes');
      expect(usersQueryUrl).not.toContain('secondary_password_hash');

      const resUpdate = createMockRes();
      await adminHandler(
        {
          method: 'POST',
          headers: { authorization: 'Bearer founder-tok' },
          body: { action: 'update_user', targetUserId: 'target-1', operation: 'grant_pro', days: 14 },
        },
        resUpdate
      );
      expect(resUpdate.statusCode).toBe(200);
      expect(auditPayloads.length).toBe(1);
      expect(auditPayloads[0].action).toBe('update_user:grant_pro');
      expect(auditPayloads[0].target_id).toBe('target-1');
    });
  });

  describe('5. Account Delete API (api/account/delete.ts)', () => {
    it('rejects unauthenticated callers and deletes user tables + auth user via Admin API', async () => {
      const res401 = createMockRes();
      await deleteAccountHandler({ method: 'POST', headers: {} }, res401);
      expect(res401.statusCode).toBe(401);

      const deletedEndpoints: string[] = [];
      global.fetch = vi.fn().mockImplementation(async (url: string, opts?: any) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'del-uid-1', email: 'del@test.com', app_metadata: {} }));
        }
        if (opts?.method === 'DELETE') {
          deletedEndpoints.push(url);
          return new Response('{}', { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      });

      const res200 = createMockRes();
      await deleteAccountHandler({ method: 'POST', headers: { authorization: 'Bearer del-tok' } }, res200);
      expect(res200.statusCode).toBe(200);
      expect(res200.body.success).toBe(true);
      expect(deletedEndpoints.some((u) => u.includes('/auth/v1/admin/users/del-uid-1'))).toBe(true);
      expect(deletedEndpoints.some((u) => u.includes('/rest/v1/profiles?id=eq.del-uid-1'))).toBe(true);
    });
  });

  describe('6. AI Companion & MoMo Hardening', () => {
    it('rejects spoofed userId with valid Bearer token (403) and enforces guest IP quota (429)', async () => {
      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'auth-u1', email: 'u1@test.com', app_metadata: {} }))
      );
      const spoofRes = createMockRes();
      await companionHandler(
        {
          method: 'POST',
          headers: { authorization: 'Bearer u1-tok' },
          body: { prompt: 'xin chao', userId: 'victim-u2', currentCredits: 50 },
        },
        spoofRes
      );
      expect(spoofRes.statusCode).toBe(403);

      // Guest IP rate limit (10 req/min max)
      for (let i = 0; i < 10; i++) {
        const okRes = createMockRes();
        await companionHandler(
          {
            method: 'POST',
            headers: { 'x-forwarded-for': '203.0.113.99' },
            body: { prompt: 'xin chao', currentCredits: 999999, userId: 'victim-u2' },
          },
          okRes
        );
        expect(okRes.statusCode).toBe(200);
        // Guest currentCredits capped at 50 even when client claimed 999999
        expect(okRes.body.remainingCredits).toBe(49);
      }

      const rateRes = createMockRes();
      await companionHandler(
        {
          method: 'POST',
          headers: { 'x-forwarded-for': '203.0.113.99' },
          body: { prompt: 'xin chao', currentCredits: 50 },
        },
        rateRes
      );
      expect(rateRes.statusCode).toBe(429);
    });

    it('momo/create-payment removes VIP7DAYS/BOSSSECRET shortcut and momo/ipn fails-fast without MOMO_SECRET_KEY', async () => {
      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u-momo-1', email: 'momo@test.com', app_metadata: {} }));
        }
        if (url.includes('/rpc/redeem_dynamic_coupon')) {
          return new Response(JSON.stringify({ success: false, message: 'Mã coupon không tồn tại hoặc đã bị khóa.' }));
        }
        return new Response('{}', { status: 404 });
      });

      const momoRes = createMockRes();
      await momoCreateHandler(
        {
          method: 'POST',
          headers: { authorization: 'Bearer tok-momo' },
          body: { userId: 'u-momo-1', planId: 'lifetime', couponCode: 'BOSSSECRET' },
        },
        momoRes
      );
      expect(momoRes.statusCode).toBe(400);

      delete process.env.MOMO_SECRET_KEY;
      delete process.env.MOMO_SANDBOX_MODE;
      const ipnRes = createMockRes();
      await momoIpnHandler(
        {
          method: 'POST',
          headers: {},
          body: { orderId: 'POMO_123', signature: 'abc' },
        },
        ipnRes
      );
      expect(ipnRes.statusCode).toBe(500);
    });
  });
});
