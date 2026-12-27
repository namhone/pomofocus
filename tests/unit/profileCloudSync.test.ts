import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ProfileService, CloudProfile, localProfileCache } from '../../src/services/profileService';
import { supabase } from '../../src/lib/supabase';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useAiStore } from '../../src/stores/useAiStore';

const PRIVILEGED_COLS = [
  'role',
  'is_owner',
  'is_lifetime',
  'plan',
  'plan_expires_at',
  'pro_expires_at',
  'credits',
  'ai_credits_balance',
  'free_credits',
  'purchased_credits',
  'secondary_password_hash',
  'totp_secret',
  'backup_codes',
];

describe('Profile & AI Credits Cloud Synchronization (public.profiles)', () => {
  beforeEach(() => {
    localStorage.clear();
    localProfileCache.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    localProfileCache.clear();
  });

  describe('1. ProfileService direct cloud operations', () => {
    it('fetchProfile trả về null nếu không có userId hoặc Supabase trả về lỗi', async () => {
      const resNull = await ProfileService.fetchProfile('');
      expect(resNull).toBeNull();

      vi.spyOn(supabase, 'from').mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: null, error: { message: 'Not found' } })
          })
        })
      } as any);

      const resNotFound = await ProfileService.fetchProfile('user_not_exist');
      expect(resNotFound).toBeNull();
    });

    it('fetchProfile sử dụng explicit safe column projection (không SELECT *, không lộ secret columns)', async () => {
      const selectArgs: string[] = [];
      vi.spyOn(supabase, 'from').mockReturnValue({
        select: vi.fn().mockImplementation((cols: string) => {
          selectArgs.push(cols);
          return {
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: 'u_safe_1',
                  email: 'safe@example.com',
                  full_name: 'Safe User',
                  role: 'user',
                  plan: 'free',
                  ai_credits_balance: 50,
                  totp_secret: 'LEAK_GUARD',
                  backup_codes: ['CODE1'],
                  secondary_password_hash: 'HASH_LEAK_GUARD',
                },
                error: null,
              }),
            }),
          };
        }),
      } as any);

      const profile = await ProfileService.fetchProfile('u_safe_1', true);
      expect(profile).not.toBeNull();
      expect(selectArgs.length).toBeGreaterThanOrEqual(1);
      for (const cols of selectArgs) {
        expect(cols).not.toContain('*');
        expect(cols).not.toContain('totp_secret');
        expect(cols).not.toContain('backup_codes');
        expect(cols).not.toContain('secondary_password_hash');
        expect(cols).toContain('id,email,full_name');
      }
      expect((profile as any).totp_secret).toBeUndefined();
      expect((profile as any).backup_codes).toBeUndefined();
      expect((profile as any).secondary_password_hash).toBeUndefined();
    });

    it('ensureProfileForUser honors server app_metadata Founder and strips privileged columns from client upsert', async () => {
      let insertedRecord: any = null;
      vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
        if (table === 'profiles') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: null, error: null })
              })
            }),
            upsert: vi.fn().mockImplementation((payload) => {
              insertedRecord = payload;
              return Promise.resolve({ data: payload, error: null });
            })
          } as any;
        }
        return {} as any;
      });

      const profile = await ProfileService.ensureProfileForUser({
        id: 'founder_123',
        email: 'namho03052k9@gmail.com',
        displayName: 'Nam Founder',
        app_metadata: { role: 'founder' }
      });

      expect(profile.role).toBe('founder');
      expect(profile.plan).toBe('lifetime');
      expect(profile.ai_credits_balance).toBe(1000);
      expect(insertedRecord).not.toBeNull();
      expect(insertedRecord.id).toBe('founder_123');
      expect(insertedRecord.email).toBe('namho03052k9@gmail.com');
      for (const col of PRIVILEGED_COLS) {
        expect(insertedRecord[col]).toBeUndefined();
      }
    });

    it('ensureProfileForUser khởi tạo đúng gói Free & 50⚡ cho học sinh và không ghi cột đặc quyền lên client upsert', async () => {
      let insertedRecord: any = null;
      vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
        if (table === 'profiles') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: null, error: null })
              })
            }),
            upsert: vi.fn().mockImplementation((payload) => {
              insertedRecord = payload;
              return Promise.resolve({ data: payload, error: null });
            })
          } as any;
        }
        return {} as any;
      });

      const profile = await ProfileService.ensureProfileForUser({
        id: 'student_999',
        email: 'hocsinh@gmail.com',
        displayName: 'Học Sinh A'
      });

      expect(profile.role).toBe('user');
      expect(profile.plan).toBe('free');
      expect(profile.ai_credits_balance).toBe(50);
      expect(profile.handle).toBe('@hocsinh');
      expect(insertedRecord).not.toBeNull();
      for (const col of PRIVILEGED_COLS) {
        expect(insertedRecord[col]).toBeUndefined();
      }
    });

    it('upsertProfile lọc bỏ toàn bộ cột đặc quyền trước khi gọi REST upsert', async () => {
      let upsertedPayload: any = null;
      vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
        if (table === 'profiles') {
          return {
            upsert: vi.fn().mockImplementation((payload) => {
              upsertedPayload = payload;
              return Promise.resolve({ data: payload, error: null });
            })
          } as any;
        }
        return {} as any;
      });

      await ProfileService.upsertProfile({
        id: 'student_upsert_1',
        email: 'upsert@example.com',
        full_name: 'Học Sinh Upsert',
        role: 'founder',
        plan: 'lifetime',
        is_lifetime: true,
        ai_credits_balance: 99999,
        free_credits: 9999,
        purchased_credits: 9999,
      });

      expect(upsertedPayload).not.toBeNull();
      expect(upsertedPayload.full_name).toBe('Học Sinh Upsert');
      for (const col of PRIVILEGED_COLS) {
        expect(upsertedPayload[col]).toBeUndefined();
      }
    });

    it('updateFields cập nhật thông tin tên, biệt danh, avatar, bio lên Cloud và lọc cột đặc quyền', async () => {
      let patchPayload: any = null;
      vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
        if (table === 'profiles') {
          return {
            update: vi.fn().mockImplementation((payload) => {
              patchPayload = payload;
              return {
                eq: vi.fn().mockResolvedValue({ data: payload, error: null })
              };
            })
          } as any;
        }
        return {} as any;
      });

      const ok = await ProfileService.updateFields('student_999', {
        full_name: 'Nguyễn Văn A',
        handle: '@vana_pro',
        avatar_url: 'data:image/jpeg;base64,123',
        bio: 'Mục tiêu 9.0 IELTS',
        role: 'admin',
        plan: 'lifetime',
        ai_credits_balance: 88888,
      } as any);

      expect(ok).toBe(true);
      expect(patchPayload.full_name).toBe('Nguyễn Văn A');
      expect(patchPayload.handle).toBe('@vana_pro');
      expect(patchPayload.bio).toBe('Mục tiêu 9.0 IELTS');
      expect(patchPayload.updated_at).toBeDefined();
      for (const col of PRIVILEGED_COLS) {
        expect(patchPayload[col]).toBeUndefined();
      }
    });

    it('deductCreditsCloud trừ điểm thành công và cập nhật total_ai_queries', async () => {
      vi.spyOn(supabase, 'rpc').mockResolvedValue({
        data: { success: true, remaining_credits: 45 },
        error: null
      });

      const result = await ProfileService.deductCreditsCloud('student_999', 5);
      expect(result.success).toBe(true);
      expect(result.remainingCredits).toBe(45);
    });

    it('addCreditsCloud cộng thêm điểm vào ví khi nhập coupon hoặc nạp lẻ', async () => {
      vi.spyOn(supabase, 'rpc').mockResolvedValue({
        data: { success: true, new_balance: 5045 },
        error: null
      });

      const result = await ProfileService.addCreditsCloud('student_999', 5000);
      expect(result.success).toBe(true);
      expect(result.newBalance).toBe(5045);
    });

    it('syncPeriodicReset gọi SECURITY DEFINER RPC sync_periodic_credit_reset thay vì profiles.update trực tiếp', async () => {
      const fromSpy = vi.spyOn(supabase, 'from');
      const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({
        data: { success: true },
        error: null,
      });

      const weeklyOk = await ProfileService.syncPeriodicReset('founder_1', 'weekly', 1000);
      expect(weeklyOk).toBe(true);
      expect(rpcSpy).toHaveBeenCalledWith('sync_periodic_credit_reset', {
        p_reset_type: 'weekly',
      });

      const monthlyOk = await ProfileService.syncPeriodicReset('free_user', 'monthly', 50);
      expect(monthlyOk).toBe(true);
      expect(rpcSpy).toHaveBeenCalledWith('sync_periodic_credit_reset', {
        p_reset_type: 'monthly',
      });

      expect(fromSpy).not.toHaveBeenCalled();

      rpcSpy.mockResolvedValueOnce({
        data: null,
        error: { message: 'RPC denied' } as any,
      });
      const failedOk = await ProfileService.syncPeriodicReset('free_user', 'monthly', 50);
      expect(failedOk).toBe(false);
    });
  });

  describe('2. Store Integration: useAuthStore & useAiStore 2-way Cloud Sync', () => {
    it('syncEntitlementsFromCloud đồng bộ số dư AI credits và thông tin từ public.profiles vào store', async () => {
      const mockCloudProfile: CloudProfile = {
        id: 'user_sync_test',
        email: 'testsync@gmail.com',
        full_name: 'Học Sinh Chăm Chỉ',
        handle: '@chamchi',
        role: 'user',
        plan: 'pro',
        plan_expires_at: new Date(Date.now() + 86400000).toISOString(),
        ai_credits_balance: 1485,
        total_ai_queries: 15
      };

      vi.spyOn(ProfileService, 'fetchProfile').mockResolvedValue(mockCloudProfile);
      vi.spyOn(supabase, 'from').mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: null, error: null })
          })
        })
      } as any);

      useAuthStore.setState({
        user: {
          id: 'user_sync_test',
          email: 'testsync@gmail.com',
          displayName: 'Old Name',
          plan: 'free',
          createdAt: Date.now()
        },
        isAuthenticated: true
      });

      await useAuthStore.getState().syncEntitlementsFromCloud();

      // Kiểm tra useAiStore đã nhận 1485⚡ từ cloud
      expect(useAiStore.getState().aiCreditsBalance).toBe(1485);
      // Kiểm tra useAuthStore đã đồng bộ tên và plan
      expect(useAuthStore.getState().user?.displayName).toBe('Học Sinh Chăm Chỉ');
      expect(useAuthStore.getState().user?.username).toBe('@chamchi');
    });

    it('useAiStore.deductCredits kích hoạt trừ điểm Cloud và cập nhật store', () => {
      const spyDeduct = vi.spyOn(ProfileService, 'deductCreditsCloud').mockResolvedValue({ success: true, remainingCredits: 49 });
      localStorage.setItem('pomodoro_study_auth_session', JSON.stringify({ id: 'active_student' }));

      useAiStore.setState({ freeCredits: 50, purchasedCredits: 0, aiCreditsBalance: 50 });
      const success = useAiStore.getState().deductCredits(1);

      expect(success).toBe(true);
      expect(useAiStore.getState().aiCreditsBalance).toBe(49);
      expect(spyDeduct).toHaveBeenCalledWith('active_student', 1);
    });

    it('useAiStore.addCredits kích hoạt nạp điểm Cloud và cập nhật store', () => {
      const spyAdd = vi.spyOn(ProfileService, 'addCreditsCloud').mockResolvedValue({ success: true, newBalance: 5049 });
      localStorage.setItem('pomodoro_study_auth_session', JSON.stringify({ id: 'active_student' }));

      useAiStore.setState({ freeCredits: 49, purchasedCredits: 0, aiCreditsBalance: 49 });
      useAiStore.getState().addCredits(5000);

      expect(useAiStore.getState().aiCreditsBalance).toBe(5049);
      expect(spyAdd).toHaveBeenCalledWith('active_student', 5000);
    });

    it('useAuthStore.updateProfile cập nhật local session và gọi ProfileService.updateFields', async () => {
      const spyUpdateFields = vi.spyOn(ProfileService, 'updateFields').mockResolvedValue(true);

      useAuthStore.setState({
        user: {
          id: 'user_update_1',
          email: 'update1@example.com',
          displayName: 'Name 1',
          plan: 'free',
          createdAt: Date.now()
        },
        isAuthenticated: true
      });
      localStorage.setItem('pomodoro_study_auth_session', JSON.stringify(useAuthStore.getState().user));

      const ok = await useAuthStore.getState().updateProfile({
        displayName: 'Tên Đã Đổi',
        bio: 'Tôi yêu Pomodoro'
      });

      expect(ok).toBe(true);
      expect(useAuthStore.getState().user?.displayName).toBe('Tên Đã Đổi');
      expect(spyUpdateFields).toHaveBeenCalledWith('user_update_1', expect.objectContaining({
        full_name: 'Tên Đã Đổi',
        bio: 'Tôi yêu Pomodoro'
      }));
    });
  });
});
