import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockCloudProfiles = vi.hoisted(() => new Map<string, any>());
vi.mock('../../src/lib/supabase', () => ({
  supabase: {
    auth: {
      signUp: async () => ({ data: { user: null, session: null }, error: { message: 'Mocked offline' } }),
      signInWithPassword: async () => ({ data: { user: null, session: null }, error: { message: 'Mocked offline' } }),
      signOut: async () => ({ error: null }),
      saveSession: () => undefined,
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
    from: () => {
      let emailFilter: string | null = null;
      let idFilter: string | null = null;
      const query: any = {
        select: () => query,
        eq: (col: string, val: any) => {
          if (col === 'email') emailFilter = String(val).toLowerCase();
          if (col === 'id') idFilter = String(val);
          return query;
        },
        maybeSingle: async () => {
          const row = emailFilter
            ? mockCloudProfiles.get(emailFilter) || null
            : Array.from(mockCloudProfiles.values()).find((r) => r.id === idFilter) || null;
          return { data: row, error: null };
        },
        single: async () => {
          const row = emailFilter
            ? mockCloudProfiles.get(emailFilter) || null
            : Array.from(mockCloudProfiles.values()).find((r) => r.id === idFilter) || null;
          return { data: row, error: row ? null : { message: 'Not found' } };
        },
        upsert: async (payload: any) => {
          const key = String(payload?.email || payload?.id || '').toLowerCase();
          if (key) {
            mockCloudProfiles.set(key, { ...(mockCloudProfiles.get(key) || {}), ...payload });
          }
          return { data: payload, error: null };
        },
        update: (payload: any) => {
          const updQuery: any = {
            eq: (_col: string, val: any) => {
              const entry = Array.from(mockCloudProfiles.entries()).find(([, r]) => r.id === val || r.email === val);
              if (entry) {
                mockCloudProfiles.set(entry[0], { ...entry[1], ...payload });
              }
              return {
                select: async () => ({ data: entry ? [mockCloudProfiles.get(entry[0])] : [], error: null }),
                then: (resolve: any) => Promise.resolve({ data: null, error: null }).then(resolve),
              };
            },
          };
          return updQuery;
        },
      };
      return query;
    },
  },
}));

import { googleAuthService, GoogleUserPayload } from '../../src/services/googleAuthService';
import { authService } from '../../src/services/authService';
import { localProfileCache } from '../../src/services/profileService';
import { momoService } from '../../src/services/momoService';

// Helper tạo JWT mock hợp lệ
function createMockJwt(payload: Record<string, unknown>): string {
  const encodeBase64Url = (str: string) => {
    return Buffer.from(str, 'utf-8')
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  };

  const header = encodeBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = encodeBase64Url(JSON.stringify(payload));
  const sig = 'mock_signature_bytes';
  return `${header}.${body}.${sig}`;
}

describe('Google Authentication & Identity Binding Unit Tests', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockCloudProfiles.clear();
    localProfileCache.clear();
    vi.restoreAllMocks();
  });

  describe('1. Google JWT ID Token Decoding & Validation', () => {
    it('Giải mã chính xác JWT ID token hợp lệ của Google', () => {
      const mockPayload: GoogleUserPayload = {
        sub: 'google_user_987654321',
        email: 'nam.tester@gmail.com',
        email_verified: true,
        name: 'Hồ Ngọc Bảo Nam',
        picture: 'https://lh3.googleusercontent.com/a/mock-photo'
      };

      const token = createMockJwt(mockPayload);
      const parsed = googleAuthService.parseJwtPayload(token);

      expect(parsed.sub).toBe('google_user_987654321');
      expect(parsed.email).toBe('nam.tester@gmail.com');
      expect(parsed.name).toBe('Hồ Ngọc Bảo Nam');
      expect(parsed.picture).toBe('https://lh3.googleusercontent.com/a/mock-photo');
      expect(parsed.email_verified).toBe(true);
    });

    it('Từ chối token không đúng 3 phần của định dạng JWT', () => {
      expect(() => googleAuthService.parseJwtPayload('invalid.token')).toThrow(
        /Token không đúng định dạng JWT của Google/
      );
      expect(() => googleAuthService.parseJwtPayload('')).toThrow(/ID Token không hợp lệ/);
    });

    it('Từ chối JWT thiếu trường bắt buộc (sub hoặc email)', () => {
      const badJwt = createMockJwt({ name: 'User without sub or email' });
      expect(() => googleAuthService.parseJwtPayload(badJwt)).toThrow(
        /JWT thiếu các trường bắt buộc/
      );
    });
  });

  describe('2. Đăng nhập lần đầu & Khởi tạo Profile Google', () => {
    it('Tạo tài khoản người dùng mới với authProvider: google và plan: free', async () => {
      const payload: GoogleUserPayload = {
        sub: 'google_sub_111',
        email: 'newstudent@gmail.com',
        email_verified: true,
        name: 'Học viên Google',
        picture: 'https://example.com/avatar.jpg'
      };

      const profile = await authService.loginWithGoogle(payload);

      expect(profile).toBeDefined();
      expect(profile.authProvider).toBe('google');
      expect(profile.googleId).toBe('google_sub_111');
      expect(profile.email).toBe('newstudent@gmail.com');
      expect(profile.displayName).toBe('Học viên Google');
      expect(profile.avatarUrl).toBe('https://example.com/avatar.jpg');
      expect(profile.plan).toBe('free');
      expect(profile.proExpiresAt).toBeNull();

      // Kiểm tra session hiện tại được lưu
      const current = authService.getCurrentSession();
      expect(current?.id).toBe(profile.id);
      expect(current?.email).toBe('newstudent@gmail.com');
    });
  });

  describe('3. Đăng nhập lại, Khôi phục Session & Bảo toàn Quyền lợi', () => {
    it('Đăng nhập lại cùng tài khoản Google giữ nguyên ID và quyền hạn PRO đã có', async () => {
      const payload: GoogleUserPayload = {
        sub: 'google_sub_222',
        email: 'pro_student@gmail.com',
        email_verified: true,
        name: 'Pro Google Student'
      };

      // Đăng nhập lần 1 (Mặc định nhận gói Free 50⚡)
      const initial = await authService.loginWithGoogle(payload);
      expect(initial.plan).toBe('free');

      // Giả lập nâng cấp PRO đã lưu trên Cloud profile
      mockCloudProfiles.set(payload.email, {
        ...mockCloudProfiles.get(payload.email),
        id: initial.id,
        email: payload.email,
        plan: 'pro',
        plan_expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      });

      // Người dùng đăng xuất
      authService.logout();
      expect(authService.getCurrentSession()).toBeNull();

      // Đăng nhập lại với Google
      const restored = await authService.loginWithGoogle(payload);

      // Phải khôi phục đúng ID và quyền PRO, không bị reset về free
      expect(restored.id).toBe(initial.id);
      expect(restored.plan).toBe('pro');
      expect(restored.proExpiresAt).toBeGreaterThan(Date.now());
    });
  });

  describe('4. Nguyên tắc Không Tự Động Hợp Nhất (Non-merging Collision Defense)', () => {
    it('Từ chối tự động hợp nhất tài khoản nếu email đã đăng ký bằng mật khẩu trước đó', async () => {
      // 1. Đăng ký tài khoản bằng Mật khẩu
      const passUser = await authService.signup('target@study.io', 'secretPass123', 'Người Dùng Gốc');
      expect(passUser.email).toBe('target@study.io');
      authService.logout();

      // 2. Kẻ tấn công hoặc người dùng thử đăng nhập Google bằng email đó mà chưa xác minh liên kết
      const googlePayload: GoogleUserPayload = {
        sub: 'attacker_sub_999',
        email: 'target@study.io',
        name: 'Giả Mạo Google'
      };

      await expect(authService.loginWithGoogle(googlePayload)).rejects.toThrow(
        /Email này đã được đăng ký bằng Mật khẩu/
      );
    });
  });

  describe('5. Ràng buộc Danh tính Đơn hàng MoMo với Tài khoản Google', () => {
    it('Đơn hàng MoMo tự động gắn chặt userId và authProvider của tài khoản Google đã đăng nhập', async () => {
      const payload: GoogleUserPayload = {
        sub: 'google_verified_456',
        email: 'buyer.nam@gmail.com',
        name: 'Nam Mua Gói'
      };
      const user = await authService.loginWithGoogle(payload);

      // Tạo đơn hàng thanh toán MoMo
      const order = momoService.createOrder('different_spoofed@gmail.com', 'yearly');

      // Order phải gắn chặt với danh tính Google đã đăng nhập, không dùng email giả mạo từ client
      expect(order.userId).toBe(user.id);
      expect(order.email).toBe('buyer.nam@gmail.com');
      expect(order.authProvider).toBe('google');
      expect(order.amount).toBe(468000);
    });
  });
});
