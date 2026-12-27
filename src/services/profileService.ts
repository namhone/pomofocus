/**
 * PROFILE & CLOUD CREDITS SYNCHRONIZATION SERVICE
 * ==============================================================================
 * Quản lý đồng bộ Hồ sơ cá nhân, Gói cước (Free, Monthly, Yearly, Lifetime)
 * và Ví điểm AI Credits (ai_credits_balance) trực tiếp trên Supabase Database.
 * Bảo mật: Tuyệt đối không gửi cột đặc quyền (role, plan, credits, ...) từ client
 * qua REST upsert/update; mọi biến động ví & gói cước đi qua SECURITY DEFINER RPC.
 */

import { supabase } from '../lib/supabase';
import { OWNER_EMAILS, isAdminUser } from '../config/roles';
import { isCustomAvatarUrl } from './authService';

export { OWNER_EMAILS };

const PRIVILEGED_PROFILE_COLUMNS = new Set([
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
]);

const SECRET_PROFILE_COLUMNS = [
  'secondary_password_hash',
  'totp_secret',
  'backup_codes',
] as const;

const SAFE_PROFILE_COLUMNS =
  'id,email,full_name,handle,avatar_url,custom_avatar_url,has_custom_avatar,bio,role,is_owner,is_lifetime,plan,plan_expires_at,pro_expires_at,ai_credits_balance,free_credits,purchased_credits,is_2fa_enabled,two_factor_enabled,settings,custom_playlist_url,google_id,is_google_linked,last_weekly_reset,last_monthly_reset,total_ai_queries,created_at,updated_at';

function stripPrivilegedColumns(payload: Record<string, any>): Record<string, any> {
  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!PRIVILEGED_PROFILE_COLUMNS.has(key)) {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

function sanitizeCloudProfile<T extends Record<string, any> | null | undefined>(row: T): T {
  if (!row || typeof row !== 'object') return row;
  const clean: Record<string, any> = { ...row };
  for (const secretCol of SECRET_PROFILE_COLUMNS) {
    delete clean[secretCol];
  }
  return clean as T;
}

export interface CloudProfile {
  id: string;
  email: string;
  full_name: string;
  handle?: string;
  avatar_url?: string;
  custom_avatar_url?: string;
  has_custom_avatar?: boolean;
  bio?: string;
  role: string;
  plan: string;
  plan_expires_at?: string | null;
  ai_credits_balance: number;
  free_credits?: number;
  purchased_credits?: number;
  is_lifetime?: boolean;
  is_2fa_enabled?: boolean;
  two_factor_enabled?: boolean;
  settings?: Record<string, any>;
  custom_playlist_url?: string;
  google_id?: string;
  is_google_linked?: boolean;
  last_weekly_reset?: string | null;
  last_monthly_reset?: string | null;
  total_ai_queries?: number;
  created_at?: string;
  updated_at?: string;
}

export const localProfileCache = new Map<string, CloudProfile>();

export class ProfileService {
  static lastUpdateError: any = null;

  /**
   * Tải hồ sơ người dùng từ bảng public.profiles trên Supabase Cloud (không chọn cột bí mật)
   */
  static async fetchProfile(userId: string, forceFresh = false): Promise<CloudProfile | null> {
    if (!userId) return null;
    if (!forceFresh) {
      const cached = localProfileCache.get(userId);
      if (cached) return cached;
    }

    try {
      let query = supabase
        .from('profiles')
        .select(`${SAFE_PROFILE_COLUMNS}, user_wallets(credits_balance)`)
        .eq('id', userId);

      let { data, error } = typeof (query as any).maybeSingle === 'function'
        ? await (query as any).maybeSingle()
        : await query.single();

      // Fallback: Tìm theo google_id nếu userId là Google UUID / Sub ID
      if (!data) {
        const gQuery = supabase
          .from('profiles')
          .select(`${SAFE_PROFILE_COLUMNS}, user_wallets(credits_balance)`)
          .eq('google_id', userId);
        const { data: gData } = typeof (gQuery as any).maybeSingle === 'function'
          ? await (gQuery as any).maybeSingle()
          : await gQuery.single();
        if (gData) {
          data = gData;
          error = null;
        }
      }

      if (error || !data) {
        return localProfileCache.get(userId) || null;
      }

      const prof = sanitizeCloudProfile(data as any);
      const cachedRow = localProfileCache.get(prof.id) || (prof.email ? localProfileCache.get(prof.email.toLowerCase().trim()) : undefined);
      if (data.user_wallets && typeof data.user_wallets.credits_balance === 'number') {
        prof.ai_credits_balance = data.user_wallets.credits_balance;
      } else if (prof.ai_credits_balance === undefined && typeof cachedRow?.ai_credits_balance === 'number') {
        prof.ai_credits_balance = cachedRow.ai_credits_balance;
      }
      if (prof.plan === undefined && cachedRow?.plan !== undefined) {
        prof.plan = cachedRow.plan;
      }
      if (prof.role === undefined && cachedRow?.role !== undefined) {
        prof.role = cachedRow.role;
      }
      localProfileCache.set(prof.id, prof);
      if (prof.email) localProfileCache.set(prof.email.toLowerCase().trim(), prof);
      if (prof.google_id) localProfileCache.set(prof.google_id, prof);
      if (userId !== prof.id) localProfileCache.set(userId, prof);
      return prof as CloudProfile;
    } catch (err) {
      console.warn('[ProfileService] Lỗi khi tải hồ sơ từ Supabase Cloud:', err);
      return localProfileCache.get(userId) || null;
    }
  }

  /**
   * Truy vấn hồ sơ người dùng từ Supabase Cloud bằng địa chỉ Email (không chọn cột bí mật)
   */
  static async fetchProfileByEmail(email: string): Promise<CloudProfile | null> {
    if (!email) return null;
    const normalized = email.trim().toLowerCase();
    try {
      const query = supabase
        .from('profiles')
        .select(SAFE_PROFILE_COLUMNS)
        .eq('email', normalized);

      const { data, error } = typeof (query as any).maybeSingle === 'function'
        ? await (query as any).maybeSingle()
        : typeof (query as any).single === 'function'
        ? await (query as any).single()
        : await query;

      if (error || !data) {
        return localProfileCache.get(normalized) || null;
      }
      const prof = sanitizeCloudProfile(data as CloudProfile);
      const cachedRow = localProfileCache.get(prof.id) || localProfileCache.get(normalized);
      if (prof.ai_credits_balance === undefined && typeof cachedRow?.ai_credits_balance === 'number') {
        prof.ai_credits_balance = cachedRow.ai_credits_balance;
      }
      if (prof.plan === undefined && cachedRow?.plan !== undefined) {
        prof.plan = cachedRow.plan;
      }
      if (prof.role === undefined && cachedRow?.role !== undefined) {
        prof.role = cachedRow.role;
      }
      localProfileCache.set(prof.id, prof);
      localProfileCache.set(normalized, prof);
      return prof;
    } catch (err) {
      console.warn('[ProfileService] Lỗi khi tải hồ sơ theo email từ Supabase Cloud:', err);
      return localProfileCache.get(normalized) || null;
    }
  }

  /**
   * Khởi tạo hoặc lấy hồ sơ người dùng (chỉ ghi các cột thông tin an toàn, không ghi cột đặc quyền)
   */
  static async ensureProfileForUser(user: {
    id: string;
    email: string;
    displayName?: string;
    avatarUrl?: string;
    customAvatarUrl?: string;
    hasCustomAvatar?: boolean;
    googleId?: string;
    isGoogleLinked?: boolean;
    role?: string;
    plan?: string;
    isLifetime?: boolean;
    app_metadata?: { role?: string; [key: string]: any };
  }): Promise<CloudProfile> {
    const normalizedEmail = (user.email || '').trim().toLowerCase();
    const isOwner = Boolean(user && isAdminUser(user as any));
    const isPrivileged = isOwner || Boolean(user.isLifetime || user.plan === 'lifetime' || user.plan === 'pro_lifetime');

    const fallbackRole = isOwner ? 'founder' : (user.role || 'user');
    const fallbackPlan = isPrivileged ? 'lifetime' : (user.plan || 'free');
    const fallbackCredits = isPrivileged ? 1000 : 50;

    let existing = await this.fetchProfile(user.id);
    if (existing && normalizedEmail && existing.email && existing.email.toLowerCase().trim() !== normalizedEmail) {
      existing = null;
    }
    if (!existing && user.email) {
      existing = await this.fetchProfileByEmail(user.email);
    }
    if (existing) {
      const canonicalId = existing.id;
      const isExternalProviderSwitch = user.id && user.id !== canonicalId;

      const existingHasCustom = Boolean(
        existing.has_custom_avatar ||
        existing.custom_avatar_url ||
        (existing.avatar_url && isCustomAvatarUrl(existing.avatar_url))
      );
      const incomingHasCustom = Boolean(
        user.hasCustomAvatar ||
        user.customAvatarUrl ||
        (user.avatarUrl && isCustomAvatarUrl(user.avatarUrl))
      );

      if (existingHasCustom) {
        const canonicalCustom = existing.custom_avatar_url || existing.avatar_url;
        existing.avatar_url = canonicalCustom;
        existing.custom_avatar_url = canonicalCustom;
        existing.has_custom_avatar = true;
      } else if (incomingHasCustom && existing.has_custom_avatar !== false) {
        const customUrl = user.customAvatarUrl || user.avatarUrl || '';
        existing.avatar_url = customUrl;
        existing.custom_avatar_url = customUrl;
        existing.has_custom_avatar = true;
      } else if (!existing.avatar_url && user.avatarUrl) {
        existing.avatar_url = user.avatarUrl;
        existing.has_custom_avatar = false;
        await this.upsertProfile({
          id: canonicalId,
          email: existing.email,
          avatar_url: user.avatarUrl,
          has_custom_avatar: false
        });
      }

      const shouldLinkGoogle = user.googleId || user.isGoogleLinked || isExternalProviderSwitch;
      if (shouldLinkGoogle) {
        existing.google_id = user.googleId || (isExternalProviderSwitch ? user.id : existing.google_id);
        existing.is_google_linked = true;
        await this.upsertProfile({
          id: canonicalId,
          email: existing.email,
          avatar_url: existing.avatar_url,
          custom_avatar_url: existing.custom_avatar_url,
          has_custom_avatar: existing.has_custom_avatar,
          google_id: existing.google_id,
          is_google_linked: true
        });
      }

      if (user.id) localProfileCache.set(user.id, existing);
      return existing;
    }

    const safeInitialPayload: Partial<CloudProfile> & { id: string } = {
      id: user.id,
      email: normalizedEmail,
      full_name: user.displayName || (user.email ? user.email.split('@')[0] : 'Người dùng'),
      handle: user.email ? `@${user.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()}` : '@user',
      avatar_url: user.avatarUrl || '',
      custom_avatar_url: user.customAvatarUrl,
      has_custom_avatar: Boolean(user.hasCustomAvatar || user.customAvatarUrl),
      google_id: user.googleId,
      is_google_linked: user.isGoogleLinked || Boolean(user.googleId),
      last_weekly_reset: new Date().toISOString(),
      last_monthly_reset: new Date().toISOString()
    };

    const saved = await this.upsertProfile(safeInitialPayload);
    const hydrated: CloudProfile = {
      role: fallbackRole,
      plan: fallbackPlan,
      plan_expires_at: null,
      ai_credits_balance: fallbackCredits,
      ...(saved || safeInitialPayload),
      id: saved?.id || safeInitialPayload.id,
      email: saved?.email || normalizedEmail,
      full_name: saved?.full_name || safeInitialPayload.full_name || 'Người dùng',
    };
    localProfileCache.set(hydrated.id, hydrated);
    if (hydrated.email) localProfileCache.set(hydrated.email.toLowerCase().trim(), hydrated);
    return hydrated;
  }

  /**
   * Lưu hoặc cập nhật thông tin hồ sơ an toàn lên public.profiles (lọc bỏ cột đặc quyền)
   */
  static async upsertProfile(profile: Partial<CloudProfile> & { id: string }): Promise<CloudProfile | null> {
    const existing: Partial<CloudProfile> =
      localProfileCache.get(profile.id) ||
      (profile.email ? localProfileCache.get(profile.email.toLowerCase().trim()) : null) ||
      {};

    const safeInput = stripPrivilegedColumns(profile);

    // BẢO VỆ AVATAR BẤT BIẾN
    const existingHasCustom = Boolean(
      existing.has_custom_avatar ||
      existing.custom_avatar_url ||
      (existing.avatar_url && isCustomAvatarUrl(existing.avatar_url))
    );
    if (existingHasCustom) {
      const canonicalCustom = existing.custom_avatar_url || existing.avatar_url;
      const incomingIsCustom = Boolean(
        safeInput.has_custom_avatar ||
        safeInput.custom_avatar_url ||
        (safeInput.avatar_url && isCustomAvatarUrl(safeInput.avatar_url))
      );
      if (!incomingIsCustom) {
        safeInput.avatar_url = canonicalCustom;
        safeInput.custom_avatar_url = canonicalCustom;
        safeInput.has_custom_avatar = true;
      }
    }

    const nowIso = new Date().toISOString();
    const restPayload: Record<string, any> = {
      ...safeInput,
      id: profile.id,
      updated_at: nowIso
    };

    const mergedCache: CloudProfile = sanitizeCloudProfile({
      ...existing,
      ...profile,
      ...safeInput,
      id: profile.id,
      updated_at: nowIso
    }) as CloudProfile;
    localProfileCache.set(profile.id, mergedCache);
    if (mergedCache.email) localProfileCache.set(mergedCache.email.toLowerCase().trim(), mergedCache);

    try {
      const { data, error } = await supabase
        .from('profiles')
        .upsert(restPayload, { onConflict: 'id' });

      if (error) {
        console.warn('[ProfileService] Lỗi upsertProfile:', error);
        return mergedCache;
      }

      const result = sanitizeCloudProfile({
        ...mergedCache,
        ...(data || {})
      } as CloudProfile);
      localProfileCache.set(result.id, result);
      if (result.email) localProfileCache.set(result.email.toLowerCase().trim(), result);
      return result;
    } catch (err) {
      console.warn('[ProfileService] Ngoại lệ upsertProfile:', err);
      return mergedCache;
    }
  }

  /**
   * Cập nhật các trường thông tin cơ bản (full_name, handle, avatar_url, bio, settings)
   * Tuyệt đối lọc bỏ các cột đặc quyền (role, plan, credits, ...) khỏi REST PATCH.
   */
  static async updateFields(userId: string, fields: Partial<CloudProfile> & Record<string, any>, email?: string): Promise<boolean> {
    this.lastUpdateError = null;
    if (!userId && !email) return false;

    const safeFields = stripPrivilegedColumns(fields);
    if (Object.keys(safeFields).length === 0) {
      return true;
    }

    const existing: Partial<CloudProfile> =
      localProfileCache.get(userId) ||
      (email ? localProfileCache.get(email.toLowerCase().trim()) : null) ||
      (safeFields.email ? localProfileCache.get(safeFields.email.toLowerCase().trim()) : null) ||
      {};
    const merged: CloudProfile = sanitizeCloudProfile({
      ...existing,
      ...safeFields,
      id: userId || existing.id,
      updated_at: new Date().toISOString()
    }) as CloudProfile;
    const targetEmail = (email || safeFields.email || existing.email || '').trim().toLowerCase();

    try {
      const payload: Record<string, any> = {
        ...safeFields,
        updated_at: new Date().toISOString()
      };

      if (safeFields.avatar_url !== undefined) {
        payload.avatar_url = safeFields.avatar_url;
        payload.custom_avatar_url = safeFields.custom_avatar_url ?? safeFields.avatar_url;
        payload.has_custom_avatar =
          safeFields.has_custom_avatar !== undefined
            ? safeFields.has_custom_avatar
            : Boolean(safeFields.avatar_url);
      }

      const baseQuery: any = supabase
        .from('profiles')
        .update(payload)
        .eq(userId ? 'id' : 'email', userId || targetEmail);
      const { data, error } =
        typeof baseQuery?.select === 'function' ? await baseQuery.select('id') : await baseQuery;
      if (error) {
        this.lastUpdateError = error;
        console.warn('[ProfileService] Lỗi updateFields:', error);
        return false;
      }

      if (Array.isArray(data) && data.length === 0) {
        const sess =
          typeof supabase.auth?.getSession === 'function'
            ? await supabase.auth.getSession().catch(() => null)
            : null;
        const authUid = sess?.data?.session?.user?.id;
        if (authUid && authUid !== userId) {
          const retryQ: any = supabase.from('profiles').update(payload).eq('id', authUid);
          const { data: retryData, error: retryErr } =
            typeof retryQ?.select === 'function' ? await retryQ.select('id') : await retryQ;
          if (retryErr) {
            this.lastUpdateError = retryErr;
            return false;
          }
          if (!Array.isArray(retryData) || retryData.length === 0) {
            const { error: upsertErr } = await supabase
              .from('profiles')
              .upsert(
                { id: authUid, ...(targetEmail ? { email: targetEmail } : {}), ...payload },
                { onConflict: 'id' }
              );
            if (upsertErr) {
              this.lastUpdateError = upsertErr;
              return false;
            }
          }
        } else if (authUid || targetEmail) {
          const { error: upsertErr } = await supabase
            .from('profiles')
            .upsert(
              {
                id: authUid || userId,
                ...(targetEmail ? { email: targetEmail } : {}),
                ...payload
              },
              { onConflict: 'id' }
            );
          if (upsertErr) {
            this.lastUpdateError = upsertErr;
            return false;
          }
        }
      }
      const saved = sanitizeCloudProfile({ ...merged, ...payload } as CloudProfile);
      if (userId) localProfileCache.set(userId, saved);
      if (targetEmail) localProfileCache.set(targetEmail, saved);
      return true;
    } catch (err) {
      console.warn('[ProfileService] Ngoại lệ updateFields:', err);
      return false;
    }
  }

  /**
   * Cập nhật avatar tùy chỉnh trực tiếp lên Supabase Cloud với đầy đủ 3 trường
   */
  static async updateAvatar(userId: string, newAvatarUrl: string, email?: string): Promise<boolean> {
    return this.updateFields(userId, {
      avatar_url: newAvatarUrl,
      custom_avatar_url: newAvatarUrl,
      has_custom_avatar: Boolean(newAvatarUrl)
    }, email);
  }

  /**
   * Đồng bộ số dư thông qua SECURITY DEFINER RPC (không ghi trực tiếp cột đặc quyền)
   */
  static async syncCredits(userId: string, _balance: number, deltaQueries: number = 0): Promise<boolean> {
    if (!userId) return false;
    if (deltaQueries <= 0) return true;
    try {
      const { error } = await supabase.rpc('deduct_ai_credits', {
        p_user_id: userId,
        p_cost: 0
      });
      return !error;
    } catch (err) {
      console.warn('[ProfileService] Lỗi syncCredits:', err);
      return false;
    }
  }

  /**
   * Trừ điểm AI Credits nguyên tử trên Supabase Cloud thông qua SECURITY DEFINER RPC
   */
  static async deductCreditsCloud(userId: string, cost: number, _userEmail?: string): Promise<{ success: boolean; remainingCredits?: number }> {
    if (!userId || cost <= 0) return { success: true };

    if (userId === 'usr_founder_owner') {
      return { success: true, remainingCredits: 999999 };
    }

    try {
      const { data: v5Data, error: v5Err } = await supabase.rpc('commit_ai_charge', {
        p_user_id: userId,
        p_actual_cost: cost
      });

      if (!v5Err && v5Data && v5Data.success) {
        return {
          success: true,
          remainingCredits: v5Data.remaining_credits
        };
      }

      const { data, error } = await supabase.rpc('deduct_ai_credits', {
        p_user_id: userId,
        p_cost: cost
      });

      if (!error && data && data.success) {
        return {
          success: true,
          remainingCredits: data.remaining_credits
        };
      }

      return { success: false };
    } catch (err) {
      console.warn('[ProfileService] Lỗi deductCreditsCloud:', err);
      return { success: false };
    }
  }

  /**
   * Nạp điểm AI Credits trên Supabase Cloud thông qua SECURITY DEFINER RPC
   */
  static async addCreditsCloud(userId: string, amount: number): Promise<{ success: boolean; newBalance?: number }> {
    if (!userId || amount <= 0) return { success: true };

    try {
      const { data, error } = await supabase.rpc('add_ai_credits', {
        p_user_id: userId,
        p_amount: amount
      });

      if (!error && data && data.success) {
        return {
          success: true,
          newBalance: data.new_balance
        };
      }

      return { success: false };
    } catch (err) {
      console.warn('[ProfileService] Lỗi addCreditsCloud:', err);
      return { success: false };
    }
  }

  /**
   * Đồng bộ nạp lại định kỳ (Thứ Hai hàng tuần cho Lifetime, Đầu tháng cho Free)
   * Chỉ thực hiện qua SECURITY DEFINER RPC `sync_periodic_credit_reset` để bảo toàn cột đặc quyền.
   */
  static async syncPeriodicReset(
    userId: string,
    resetType: 'weekly' | 'monthly',
    _targetBalance?: number,
    _freeCredits?: number,
    _purchasedCredits?: number
  ): Promise<boolean> {
    if (!userId) return false;
    try {
      const { data, error } = await supabase.rpc('sync_periodic_credit_reset', {
        p_reset_type: resetType
      });
      if (error) {
        console.warn('[ProfileService] Lỗi syncPeriodicReset RPC:', error);
        return false;
      }
      return Boolean(data === null || data === undefined || data?.success !== false);
    } catch (err) {
      console.warn('[ProfileService] Lỗi syncPeriodicReset:', err);
      return false;
    }
  }
}
