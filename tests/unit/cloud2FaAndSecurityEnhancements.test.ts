import { installProfileCloud } from '../fixtures/profileCloud';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { authService } from '../../src/services/authService';
import { totpService, generateTotpSecret, calculateTotpCode } from '../../src/services/totpService';
import { ProfileService } from '../../src/services/profileService';
import { couponService } from '../../src/services/couponService';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useAiStore, OWNER_EMAILS, isOwnerAiUser } from '../../src/stores/useAiStore';
import { useAudioStore } from '../../src/stores/useAudioStore';

describe('Cloud 2FA, Security Enhancements & Owner Privileges Audit', () => {
  let cloud: ReturnType<typeof installProfileCloud>;

  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    cloud = installProfileCloud();
  });

  describe('1. 2FA Cloud Persistence & Fresh Device Enforcement', () => {
    it('Chặn đăng nhập trên thiết bị mới (localStorage/memory rỗng) nếu Supabase Cloud 2FA đã bật và không lưu session trước khi verify', async () => {
      const email = 'secure_user@example.com';
      const password = 'StrongPassword123!';
      const account = await authService.signup(email, password, 'Secure Student');
      const userId = account.id;

      // Enable 2FA via secure RPC, then simulate logging out onto a fresh device
      const secret = generateTotpSecret();
      const validCode = await calculateTotpCode(secret);
      const enableRes = await totpService.confirmAndEnable(userId, secret, validCode, ['A1B2-C3D4', 'E5F6-G7H8']);
      expect(enableRes.success).toBe(true);
      authService.logout();
      totpService.clearMemoryCache();

      // Đảm bảo secret/backup codes không bao giờ rò rỉ ra localStorage
      expect(localStorage.getItem(`pomofocus_totp_secret_${userId}`)).toBeNull();
      expect(localStorage.getItem(`pomofocus_backup_codes_${userId}`)).toBeNull();

      // Đăng nhập không kèm mã TOTP -> Bắt buộc kích hoạt trạm gác cổng 2FA và KHÔNG lưu session vào localStorage
      const loggedIn = await useAuthStore.getState().login(email, password);
      expect(loggedIn).toBe(false);
      expect(useAuthStore.getState().requires2Fa).toBe(true);
      expect(useAuthStore.getState().pending2FaUser?.email).toBe(email);
      expect(localStorage.getItem('sb_auth_session')).toBeNull();
      expect(localStorage.getItem('pomodoro_study_auth_session')).toBeNull();

      // Xác thực 2FA thành công mới khôi phục session hoàn chỉnh
      const freshCode = await calculateTotpCode(secret);
      const verifyRes = await useAuthStore.getState().verify2FaLogin(freshCode);
      expect(verifyRes.success).toBe(true);
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(localStorage.getItem('pomodoro_study_auth_session')).not.toBeNull();
    });

    it('onAuthStateChange không ghi pomodoro_study_auth_session hoặc bật isAuthenticated khi 2FA đang bật và giữ Bearer JWT cho verify2FaLogin', async () => {
      const { supabase } = await import('../../src/lib/supabase');
      const email = 'oauth_onauth_2fa@example.com';
      const password = 'StrongPassword123!';
      const account = await authService.signup(email, password, 'OAuth 2FA Student');
      const userId = account.id;

      const secret = generateTotpSecret();
      const validCode = await calculateTotpCode(secret);
      const enableRes = await totpService.confirmAndEnable(userId, secret, validCode, ['B1C2-D3E4']);
      expect(enableRes.success).toBe(true);

      // Logout and clear local state so fresh OAuth/onAuthStateChange fires without pomodoro_2fa_verified_
      authService.logout();
      useAuthStore.getState().logout();
      totpService.clearMemoryCache();
      sessionStorage.clear();

      // Simulate GoTrue OAuth sign-in storing sb_auth_session with real Bearer JWT
      const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(JSON.stringify({ sub: userId, email })).toString('base64url');
      const oauthJwt = `${header}.${payload}.oauth-sig`;
      const oauthSession = {
        access_token: oauthJwt,
        refresh_token: 'oauth-refresh',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: {
          id: userId,
          email,
          app_metadata: { provider: 'google', role: 'user' },
          user_metadata: { full_name: 'OAuth 2FA Student' }
        }
      };

      // Reset request spy to capture Authorization headers sent to verify_user_totp
      cloud.request.mockClear();

      // Trigger module-level supabase.auth.onAuthStateChange listener via saveSession
      supabase.auth.saveSession(oauthSession);

      // Wait for async profile/2FA check inside onAuthStateChange
      await vi.waitFor(() => {
        expect(useAuthStore.getState().requires2Fa).toBe(true);
      });

      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().pending2FaUser?.id).toBe(userId);
      expect(localStorage.getItem('pomodoro_study_auth_session')).toBeNull();
      expect(localStorage.getItem('sb_auth_session')).toBeNull();

      // Verify 2FA login sends the captured Bearer JWT (not ANON_KEY) to verify_user_totp
      const freshCode = await calculateTotpCode(secret);
      cloud.request.mockClear();
      const verifyRes = await useAuthStore.getState().verify2FaLogin(freshCode);
      expect(verifyRes.success).toBe(true);

      const rpcCall = cloud.request.mock.calls.find(([u]) => String(u).includes('/rest/v1/rpc/verify_user_totp'));
      expect(rpcCall).toBeDefined();
      const rpcHeaders = (rpcCall?.[1]?.headers || {}) as Record<string, string>;
      expect(rpcHeaders.Authorization || rpcHeaders.authorization).toBe(`Bearer ${oauthJwt}`);
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(localStorage.getItem('pomodoro_study_auth_session')).not.toBeNull();
    });

    it('loginWithGoogle và syncUserFromSupabase giữ active GoTrue Bearer JWT trước khi clearLocalAuthSessions() xóa sb_auth_session', async () => {
      const email = 'google_2fa_jwt@example.com';
      const account = await authService.signup(email, 'StrongPassword123!', 'Google 2FA User');
      const userId = account.id;

      const secret = generateTotpSecret();
      const validCode = await calculateTotpCode(secret);
      expect((await totpService.confirmAndEnable(userId, secret, validCode, ['C1D2-E3F4'])).success).toBe(true);

      authService.logout();
      useAuthStore.getState().logout();
      totpService.clearMemoryCache();
      sessionStorage.clear();

      const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(JSON.stringify({ sub: userId, email })).toString('base64url');
      const googleJwt = `${header}.${payload}.google-jwt-sig`;
      const sbSession = {
        access_token: googleJwt,
        refresh_token: 'google-refresh',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: userId, email, app_metadata: { provider: 'google', role: 'user' } }
      };

      // 1) Test loginWithGoogle with sb_auth_session in localStorage
      localStorage.setItem('sb_auth_session', JSON.stringify(sbSession));
      const googleOk = await useAuthStore.getState().loginWithGoogle({
        sub: 'google_sub_2fa',
        email,
        name: 'Google 2FA User',
        email_verified: true
      });
      expect(googleOk).toBe(false);
      expect(useAuthStore.getState().requires2Fa).toBe(true);
      expect(localStorage.getItem('sb_auth_session')).toBeNull();
      expect(authService.getPending2FaAccessToken(userId)).toBe(googleJwt);

      // Verify 2FA sends Bearer googleJwt
      cloud.request.mockClear();
      const code1 = await calculateTotpCode(secret);
      const verifyGoogle = await useAuthStore.getState().verify2FaLogin(code1);
      expect(verifyGoogle.success).toBe(true);
      const googleRpcCall = cloud.request.mock.calls.find(([u]) => String(u).includes('/rest/v1/rpc/verify_user_totp'));
      expect(googleRpcCall).toBeDefined();
      expect(((googleRpcCall?.[1]?.headers || {}) as Record<string, string>).Authorization).toBe(`Bearer ${googleJwt}`);

      // 2) Test syncUserFromSupabase(user, sbSession) when 2FA triggers via cloud profile
      authService.logout();
      useAuthStore.getState().logout();
      totpService.clearMemoryCache();
      sessionStorage.clear();
      localStorage.setItem('sb_auth_session', JSON.stringify(sbSession));

      await useAuthStore.getState().syncUserFromSupabase(
        {
          id: userId,
          email,
          app_metadata: { provider: 'google', role: 'user' },
          user_metadata: { full_name: 'Google 2FA User' }
        },
        sbSession
      );

      expect(useAuthStore.getState().requires2Fa).toBe(true);
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(localStorage.getItem('sb_auth_session')).toBeNull();
      expect(authService.getPending2FaAccessToken(userId)).toBe(googleJwt);

      cloud.request.mockClear();
      const code2 = await calculateTotpCode(secret);
      const verifySync = await useAuthStore.getState().verify2FaLogin(code2);
      expect(verifySync.success).toBe(true);
      const syncRpcCall = cloud.request.mock.calls.find(([u]) => String(u).includes('/rest/v1/rpc/verify_user_totp'));
      expect(syncRpcCall).toBeDefined();
      expect(((syncRpcCall?.[1]?.headers || {}) as Record<string, string>).Authorization).toBe(`Bearer ${googleJwt}`);
    });
  });

  describe('2. Email OTP Password Reset Flow (GoTrue verifyOtp + updateUser)', () => {
    it('Gửi yêu cầu OTP qua GoTrue, từ chối mã sai và cho phép đặt lại mật khẩu với OTP hợp lệ từ server', async () => {
      const email = 'reset_target@example.com';
      const oldPass = 'OldPass123!';
      const newPass = 'NewSecurePass999!';

      await authService.signup(email, oldPass, 'Reset Target');

      // 1. Gửi OTP quên mật khẩu — KHÔNG lộ OTP trên client response
      const sendRes = await authService.sendPasswordResetOtp(email);
      expect(sendRes.success).toBe(true);
      expect(sendRes.otp).toBeUndefined();

      // Lấy OTP do server/fixture phát hành qua email
      const serverIssuedOtp = cloud.recoveryOtps.get(email)!;
      expect(serverIssuedOtp).toHaveLength(6);

      // 2. Thử đặt lại bằng mã OTP sai hoặc mã hardcoded cũ -> Bị từ chối
      await expect(authService.verifyPasswordResetOtp(email, '000000', newPass)).rejects.toThrow();
      await expect(authService.verifyPasswordResetOtp(email, '123456', newPass)).rejects.toThrow();

      // 3. Đặt lại bằng OTP server hợp lệ -> Thành công qua verifyOtp + PUT /auth/v1/user
      const okRes = await authService.verifyPasswordResetOtp(email, serverIssuedOtp, newPass);
      expect(okRes.success).toBe(true);

      // 4. Đăng nhập bằng mật khẩu mới -> Thành công
      const loginRes = await authService.login(email, newPass);
      expect(loginRes).toBeDefined();
      expect(loginRes.email).toBe(email);
    });
  });

  describe('3. Secondary Password for Google OAuth Accounts', () => {
    it('Cho phép tài khoản Google OAuth thiết lập mật khẩu phụ qua GoTrue để đăng nhập đa kênh', async () => {
      const googleEmail = 'google_oauth_student@gmail.com';
      const googlePayload = {
        sub: 'google_uid_987654',
        email: googleEmail,
        name: 'Google Student',
        picture: 'https://example.com/photo.jpg'
      };

      // Đăng nhập Google lần đầu và bảo đảm có phiên GoTrue hợp lệ
      const user = await authService.loginWithGoogle(googlePayload);
      expect(user).toBeDefined();
      expect(user.authProvider).toBe('google');

      // Thiết lập mật khẩu phụ độc lập qua GoTrue updateUser
      const secPass = 'LocalPasswordForGoogleAcc@123';
      const signed = await authService.signup(googleEmail, secPass, 'Google Student');
      expect(signed.email).toBe(googleEmail);
      const setRes = await authService.setSecondaryPasswordForOAuth(signed.id, secPass);
      expect(setRes.success).toBe(true);

      // Giờ có thể đăng nhập bằng Email/Password thông thường!
      const emailLoginRes = await authService.login(googleEmail, secPass);
      expect(emailLoginRes).toBeDefined();
      expect(emailLoginRes.email).toBe(googleEmail);
    });
  });

  describe('4. Owner Infinite AI Credits Privileges', () => {
    it('Chủ sở hữu (2 email trong OWNER_EMAILS) có chi phí 0⚡ và không bao giờ bị trừ', () => {
      expect(OWNER_EMAILS).toHaveLength(2);
      for (const ownerEmail of OWNER_EMAILS) {
        useAuthStore.setState({
          user: {
            id: `usr_${ownerEmail.split('@')[0]}`,
            email: ownerEmail,
            displayName: 'Owner',
            plan: 'lifetime',
            credits: 1000
          },
          isAuthenticated: true
        });

        expect(isOwnerAiUser()).toBe(true);

        useAiStore.setState({ aiCreditsBalance: 1000 });
        const deducted = useAiStore.getState().deductCredits(20);
        expect(deducted).toBe(true);
        expect(useAiStore.getState().aiCreditsBalance).toBe(1000); // 0 deduction
      }
    });
  });

  describe('5. Coupon EIU & Conversion Rate Integrity', () => {
    it('Mã EIU kích hoạt tức thì PRO TRỌN ĐỜI vĩnh viễn', () => {
      const studentUser = {
        id: 'usr_student_eiu',
        email: 'eiu_student@eiu.edu.vn',
        displayName: 'EIU Student',
        plan: 'free' as const,
        createdAt: Date.now()
      };
      authService.saveSession(studentUser);

      const res = couponService.redeemCoupon('EIU', studentUser);
      expect(res.success).toBe(true);
      expect(res.message).toContain('PRO TRỌN ĐỜI vĩnh viễn');
    });

    it('Người dùng Lifetime nhập VIP7DAYS nhận +750⚡ AI Credits', () => {
      const lifetimeUser = {
        id: 'usr_lifetime_user',
        email: 'pro_user@example.com',
        displayName: 'Pro User',
        plan: 'pro_lifetime' as const,
        isLifetime: true,
        createdAt: Date.now()
      };
      authService.saveSession(lifetimeUser);

      useAiStore.setState({ aiCreditsBalance: 500 });
      const res = couponService.redeemCoupon('VIP7DAYS', lifetimeUser);
      expect(res.success).toBe(true);
      expect(res.creditsAdded).toBe(750);
      expect(res.message).toContain('+750⚡ AI Credits');
      expect(useAiStore.getState().aiCreditsBalance).toBe(1250);
    });
  });

  describe('6. Audio Store Custom Playlist Cloud Sync', () => {
    it('Lưu playlist YouTube vào settings của Supabase Cloud Profile', async () => {
      const updateSpy = vi.spyOn(ProfileService, 'updateFields').mockResolvedValue(true);
      localStorage.setItem('pomodoro_study_auth_session', JSON.stringify({ id: 'usr_music_cloud' }));

      useAudioStore.getState().setCustomMusicUrl('https://www.youtube.com/watch?v=jfKfPfyJRdk');
      expect(useAudioStore.getState().customMusicUrl).toBe('https://www.youtube.com/watch?v=jfKfPfyJRdk');
      await new Promise((r) => setTimeout(r, 60));
      expect(updateSpy).toHaveBeenCalledWith('usr_music_cloud', expect.objectContaining({
        custom_playlist_url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk'
      }));
    });
  });
});
