import { db } from '../db';
import { supabase } from '../lib/supabase';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config/env';
import { resolveApiUrl } from '../utils/apiConfig';
import { generateUUID } from '../utils/uuid';
import type { GoogleUserPayload } from './googleAuthService';
import {
  OWNER_EMAILS,
  LADY_BOSS_EMAIL,
  VIP_FRIEND_EMAILS,
  VIP_FRIEND_EMAIL,
  DEBUG_TESTER_EMAILS,
  DEBUG_TESTER_EMAIL,
  isOwnerEmail,
  isLadyBoss,
  isVipFriend,
  isDebugTester,
  resolveLoginIdentifier,
  isAdminUser,
  hasVipAccess,
} from '../config/roles';

export {
  OWNER_EMAILS,
  LADY_BOSS_EMAIL,
  VIP_FRIEND_EMAILS,
  VIP_FRIEND_EMAIL,
  DEBUG_TESTER_EMAILS,
  DEBUG_TESTER_EMAIL,
  isOwnerEmail,
  isLadyBoss,
  isVipFriend,
  isDebugTester,
  resolveLoginIdentifier,
  hasVipAccess,
};
export { isAdminUser as isAdmin };

export type UserPlan = 'free' | 'pro_beta' | 'pro_lifetime' | 'pro_sandbox' | 'pro';

export const OWNER_EMAIL = OWNER_EMAILS[0];
export const THREE_YEARS_MS = 3 * 365 * 24 * 60 * 60 * 1000;

/**
 * KIỂM TRA ĐỊNH DẠNG URL AVATAR HỢP LỆ
 * Loại bỏ hoàn toàn: chuỗi rỗng, null/undefined dạng text, link blob: đã bị thu hồi sau reload,
 * và các link ảnh người mẫu Unsplash ngẫu nhiên.
 */
export const isValidAvatarUrl = (url: unknown): url is string => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (
    !trimmed ||
    trimmed === 'null' ||
    trimmed === 'undefined' ||
    trimmed === '""' ||
    trimmed === "''" ||
    trimmed.startsWith('blob:') || // Invariant: Dead blob URLs after session reload are invalid
    trimmed.includes('unsplash.com') // Invariant: Stock photo placeholders are rejected
  ) {
    return false;
  }
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/')
  );
};

/**
 * LẤY KÝ TỰ ĐẠI DIỆN HIỂN THỊ (USER INITIAL) THỐNG NHẤT TOÀN ỨNG DỤNG
 * - Khi chưa đăng nhập (user null hoặc guest): Luôn trả về 'K' (Khách học tập / Guest)
 * - Khi đã đăng nhập: Lấy chữ cái đầu của displayName hoặc email
 */
export const getUserInitial = (user?: any): string => {
  if (!user || user.id === 'guest' || user.isGuest) return 'K';
  const name = (user.displayName || user.name || user.email?.split('@')[0] || '').trim();
  if (!name) return 'K';
  const clean = name.replace(/[^\p{L}\p{N}]/gu, '');
  return (clean[0] || name[0] || 'K').toUpperCase();
};

/**
 * TẠO AVATAR CHỮ CÁI SVG DATA URI CỤC BỘ (100% OFFLINE, RETINA SHARP, ZERO DELAY)
 * Tuyệt đối không phụ thuộc vào dịch vụ mạng bên ngoài (ui-avatars.com).
 * Sinh ra SVG trực tiếp có gradient màu sang trọng và chữ cái viết tắt sắc nét.
 */
export const generateInitialsAvatarSvg = (
  name?: string,
  size = 128,
  customInitials?: string,
  customGradient?: [string, string]
): string => {
  // Loại bỏ emoji, ký tự đặc biệt như (Founder 👑) để chỉ lấy chữ cái
  const cleanName = (name || '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim();

  let initials = customInitials || '';
  if (!initials && cleanName) {
    if (cleanName.toLowerCase() === 'khach' || cleanName.toLowerCase() === 'khách') {
      initials = 'K';
    } else {
      const parts = cleanName.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) {
        const first = Array.from(parts[0])[0] || '';
        const last = Array.from(parts[parts.length - 1])[0] || '';
        initials = (first + last).toUpperCase();
      } else if (parts.length === 1) {
        initials = Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
      }
    }
  }
  if (!initials) initials = 'U';

  // Bảng gradient màu sắc sống động, sang trọng theo ký tự
  const gradients: Array<[string, string]> = [
    ['#3f3f46', '#3f3f46'], // Ngọc bích emerald
    ['#3f3f46', '#18181b'], // Chàm indigo
    ['#3f3f46', '#18181b'], // Tím violet
    ['#3f3f46', '#18181b'], // Cyan biển sâu
    ['#3f3f46', '#18181b'], // Hổ phách amber
    ['#3f3f46', '#18181b'], // Hồng rose
    ['#3f3f46', '#18181b'], // Teal
    ['#3f3f46', '#18181b'], // Xanh blue
  ];

  const hash = initials.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const [col1, col2] = customGradient || (initials === 'K' ? ['#3f3f46', '#3f3f46'] : gradients[hash % gradients.length]);
  const radius = Math.round(size / 2);
  const fontSize = Math.round(size * 0.42);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><defs><linearGradient id="g_${hash}" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${col1}"/><stop offset="100%" stop-color="${col2}"/></linearGradient></defs><rect width="${size}" height="${size}" rx="${radius}" fill="url(#g_${hash})"/><text x="50%" y="54%" text-anchor="middle" dominant-baseline="central" fill="#ffffff" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-weight="700" font-size="${fontSize}" letter-spacing="-0.5">${initials}</text></svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

/**
 * KIỂM TRA AVATAR TÙY CHỈNH (CUSTOM AVATAR) BẤT BIẾN
 * Xác định chính xác URL ảnh tùy chỉnh người dùng tự tải lên hoặc cấu hình riêng:
 * - Data URI ảnh nén (data:image/jpeg, data:image/png, data:image/webp)
 * - URL lưu trữ trên Supabase Storage bucket 'avatars'
 * - Bất kỳ URL ảnh hợp lệ nào không phải là ảnh mặc định từ Google OAuth hoặc SVG initials
 */
export const isCustomAvatarUrl = (url: unknown): boolean => {
  if (!isValidAvatarUrl(url)) return false;
  const trimmed = url.trim();

  // 1. Data URI ảnh thực tế (Base64 raster image, loại trừ SVG initials)
  if (trimmed.startsWith('data:image/') && !trimmed.startsWith('data:image/svg+xml')) {
    return true;
  }

  // 2. Supabase Storage buckets
  if (
    trimmed.includes('/storage/v1/object/public/avatars') ||
    trimmed.includes('/storage/v1/object/avatars') ||
    (trimmed.includes('supabase.co') && trimmed.includes('/storage/'))
  ) {
    return true;
  }

  // 3. Phủ định các loại avatar mặc định hoặc từ Google OAuth
  const isGoogle = trimmed.includes('googleusercontent.com') || trimmed.includes('ggpht.com');
  const isInitials = trimmed.startsWith('data:image/svg+xml') || trimmed.includes('api.dicebear.com') || trimmed.includes('ui-avatars.com');
  const isUnsplash = trimmed.includes('unsplash.com');

  if (isGoogle || isInitials || isUnsplash) {
    return false;
  }

  // Các URL http/https hợp lệ khác do người dùng tự dán link (Imgur, Discord, CDN cá nhân...)
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
};

/**
 * CƠ CHẾ RESOLVE AVATAR CHUẨN XÁC (QUY TẮC BẤT KHẢ XÂM PHẠM CỦA AVATAR TÙY CHỈNH)
 * ==============================================================================
 * 1. Ưu tiên 1 (Tuyệt đối): Avatar tùy chỉnh người dùng tự upload (giữ nguyên 100%, cấm Google đè lên)
 * 2. Ưu tiên 2: CHỈ KHI người dùng chưa từng tải custom avatar, mới dùng ảnh từ Google OAuth
 * 3. Ưu tiên 3: Fallback cuối cùng: Tạo avatar chữ cái động SVG cục bộ sắc nét, không bao giờ để ô đen
 */
/**
 * LẤY AVATAR AN TOÀN TUYỆT ĐỐI (ZERO PITCH-BLACK BOX, OFFLINE SVG FALLBACK)
 * Helper chuẩn hóa cho mọi component hiển thị avatar người dùng.
 */
export const getDisplayAvatar = (user: any, profile?: any): string => {
  return getEffectiveAvatarUrl(user, profile);
};

export const getAvatarDisplayName = (user: any, profile?: any): string => {
  const candidates = [profile?.full_name, profile?.display_name, profile?.displayName,
    user?.displayName, user?.full_name, user?.display_name, user?.name,
    user?.user_metadata?.full_name, user?.user_metadata?.name, user?.email?.split('@')[0]];
  return candidates.find(value => typeof value === 'string' && value.trim() &&
    !/^(user|user avatar|người dùng|học viên)$/i.test(value.trim()))?.trim() || 'Khách';
};

export const getAvatarState = (user: any, profile?: any) => {
  const reset = (profile?.has_custom_avatar === false || profile?.hasCustomAvatar === false) &&
    !profile?.custom_avatar_url && !profile?.customAvatarUrl;
  const customFrom = (value: any): string | undefined => {
    const candidates = [value?.customAvatarUrl, value?.custom_avatar_url,
      (value?.hasCustomAvatar || value?.has_custom_avatar) && (value?.avatarUrl || value?.avatar_url),
      ...[value?.avatarUrl, value?.avatar_url].filter(isCustomAvatarUrl)];
    return candidates.find(candidate => typeof candidate === 'string' && isValidAvatarUrl(candidate));
  };
  const custom = reset ? undefined : customFrom(profile) || customFrom(user);
  const photoCandidates = [profile?.avatar_url, profile?.avatarUrl,
    ...(!reset ? [user?.avatarUrl, user?.avatar_url] : []),
    user?.user_metadata?.avatar_url, user?.user_metadata?.picture,
    user?.raw_user_meta_data?.avatar_url, user?.raw_user_meta_data?.picture,
    user?.picture, profile?.google_avatar, profile?.google_picture];
  const photo = photoCandidates.find(value => typeof value === 'string' &&
    isValidAvatarUrl(value) && !value.startsWith('data:image/svg') && !isCustomAvatarUrl(value));
  return {
    avatarUrl: custom || photo || generateInitialsAvatarSvg(getAvatarDisplayName(user, profile)),
    customAvatarUrl: custom,
    hasCustomAvatar: Boolean(custom)
  };
};

export const getEffectiveAvatarUrl = (user: any, profile?: any): string => {
  return getAvatarState(user, profile).avatarUrl;

};

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  plan: UserPlan | 'lifetime';
  role?: string;
  badge?: string;
  credits?: number;
  aiCredits?: number;
  isLifetime?: boolean;
  proExpiresAt?: number | null;
  createdAt: number;
  authProvider?: 'password' | 'google';
  googleId?: string;
  isGoogleLinked?: boolean;
  hasPassword?: boolean;
  emailVerified?: boolean;
  // Extended Profile & Privacy
  username?: string;
  bio?: string;
  focusGoal?: string;
  hideEmailInRoom?: boolean;
  incognitoJoinRoom?: boolean;
  customAvatarUrl?: string;
  hasCustomAvatar?: boolean;
  settings?: Record<string, any>;
  // 2FA Security (Google Authenticator / TOTP / SMS)
  phoneNumber?: string;
  phoneVerified?: boolean;
  twoFactorEnabled?: boolean;
  twoFactorMethod?: 'totp' | 'sms';
  totpVerifiedAt?: number;
  // JWT Role & Claims
  app_metadata?: { role?: string; [key: string]: any };
  user_metadata?: { role?: string; [key: string]: any };
  isAdmin?: boolean;
}

export interface ProfileUpdates {
  totp?: { secret: string; backupCodes: string[] };
  displayName?: string;
  avatarUrl?: string;
  customAvatarUrl?: string;
  hasCustomAvatar?: boolean;
  settings?: Record<string, any>;
  username?: string;
  bio?: string;
  focusGoal?: string;
  hideEmailInRoom?: boolean;
  incognitoJoinRoom?: boolean;
  phoneNumber?: string | null;
  phoneVerified?: boolean;
  twoFactorEnabled?: boolean;
  twoFactorMethod?: 'totp' | 'sms';
  totpVerifiedAt?: number;
}

export interface StoredUserAccount extends UserProfile {
  passwordHash?: string;
}

export interface UserDataExport {
  exportedAt: string;
  exportTimestamp: number;
  user: UserProfile;
  stats: {
    tasksCount: number;
    notesCount: number;
    sessionsCount: number;
    projectsCount: number;
    plannerBlocksCount: number;
  };
  data: {
    tasks: unknown[];
    notes: unknown[];
    focus_sessions: unknown[];
    projects: unknown[];
    planner_blocks: unknown[];
  };
}

const CLOUD_SYNC_PREFIX = 'pomodoro_cloud_sync_';

export function hasProEntitlement(plan?: UserPlan | string | null, email?: string | null): boolean {
  if (email && (isOwnerEmail(email) || isLadyBoss(email) || isVipFriend(email))) {
    return true;
  }
  if (!plan) return false;
  return (
    plan === 'pro' ||
    plan === 'pro_beta' ||
    plan === 'pro_lifetime' ||
    plan === 'pro_sandbox' ||
    plan === 'lifetime'
  );
}

export function getPlanLabel(user?: UserProfile | null): string {
  if (!user) return 'FREE';
  if (user.email && isLadyBoss(user.email)) return '👑 NÓC NHÀ PRO';
  if (isAdminUser(user) || user.role === 'founder' || user.role === 'admin' || user.isLifetime || user.plan === 'pro_lifetime' || user.plan === 'lifetime') {
    return 'PRO TRỌN ĐỜI';
  }
  if (user.plan === 'pro_beta') return 'PRO BETA (3 NĂM)';
  if (user.plan === 'pro_sandbox') return 'PRO (SANDBOX)';
  if (user.plan === 'pro') return 'PRO';
  return 'FREE';
}

let memorySession: UserProfile | null = null;
let sessionRevision = 0;
let pending2FaAuthChallenge: { userId: string; sbSession: any } | null = null;

export const authService = {
  getSessionRevision(): number {
    return sessionRevision;
  },

  clearLocalAuthSessions(): void {
    memorySession = null;
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem('sb_auth_session');
      localStorage.removeItem('pomodoro_study_auth_session');
    }
  },

  holdPending2FaChallenge(userId: string, sbSession: any): void {
    if (
      sbSession ||
      !pending2FaAuthChallenge ||
      pending2FaAuthChallenge.userId !== userId
    ) {
      pending2FaAuthChallenge = { userId, sbSession };
    }
    this.clearLocalAuthSessions();
  },

  getPending2FaAccessToken(userId: string): string | undefined {
    if (!pending2FaAuthChallenge || pending2FaAuthChallenge.userId !== userId) return undefined;
    return pending2FaAuthChallenge.sbSession?.access_token;
  },

  clearPending2FaChallenge(): void {
    pending2FaAuthChallenge = null;
  },

  commitPending2FaSession(profile: UserProfile): void {
    const heldSession =
      pending2FaAuthChallenge && pending2FaAuthChallenge.userId === profile.id
        ? pending2FaAuthChallenge.sbSession
        : null;
    pending2FaAuthChallenge = null;
    if (heldSession) {
      supabase.auth.saveSession(heldSession);
    }
    this.saveSession(profile);
  },

  saveSession(profile: UserProfile): void {
    sessionRevision++;
    memorySession = profile;
    if (typeof window !== 'undefined' && window.localStorage) {
      let nextSbSession: Record<string, any> = {
        user: {
          id: profile.id,
          email: profile.email,
          user_metadata: {
            full_name: profile.displayName,
            avatar_url: profile.avatarUrl
          }
        },
        profile
      };
      try {
        const rawPrev = localStorage.getItem('sb_auth_session');
        if (rawPrev) {
          const prev = JSON.parse(rawPrev);
          const prevHasJwt =
            typeof prev?.access_token === 'string' && prev.access_token.split('.').length === 3;
          const prevEmail = prev?.user?.email?.toLowerCase?.().trim?.();
          const nextEmail = profile.email?.toLowerCase?.().trim?.();
          if (prevHasJwt && (!prevEmail || !nextEmail || prevEmail === nextEmail)) {
            nextSbSession = {
              ...prev,
              access_token: prev.access_token,
              refresh_token: prev.refresh_token,
              expires_at: prev.expires_at,
              user: {
                ...(prev.user || {}),
                id: prev.user?.id || profile.id,
                email: profile.email || prev.user?.email,
                user_metadata: {
                  ...(prev.user?.user_metadata || {}),
                  full_name: profile.displayName,
                  avatar_url: profile.avatarUrl
                }
              },
              profile
            };
          }
        }
      } catch {}
      localStorage.setItem('sb_auth_session', JSON.stringify(nextSbSession));
      localStorage.setItem('pomodoro_study_auth_session', JSON.stringify(profile));
    }
  },

  getCurrentSession(): UserProfile | null {
    if (typeof window === 'undefined' || !window.localStorage) return memorySession;
    try {
      const raw = localStorage.getItem('pomodoro_study_auth_session') || localStorage.getItem('sb_auth_session');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed.profile) {
        memorySession = parsed.profile;
        return parsed.profile;
      }
      const user = parsed.user || parsed;
      if (!user?.id && !user?.email) return null;
      const email = user.email || '';
      const isOwner = isOwnerEmail(email) || isLadyBoss(email) || isVipFriend(email);
      const prof: UserProfile = {
        ...user,
        id: user.id || 'usr_current',
        email,
        displayName: user.displayName || user.user_metadata?.full_name || (email ? email.split('@')[0] : 'Học Viên'),
        avatarUrl: getEffectiveAvatarUrl(user, user),
        customAvatarUrl: user.customAvatarUrl || undefined,
        hasCustomAvatar: Boolean(user.hasCustomAvatar || user.customAvatarUrl),
        plan: isOwner ? 'pro_lifetime' : (user.plan || 'free'),
        isLifetime: isOwner || user.isLifetime || user.plan === 'lifetime' || user.plan === 'pro_lifetime',
        proExpiresAt: isOwner ? null : (user.proExpiresAt || null),
        createdAt: user.createdAt || Date.now(),
        role: isOwner ? 'founder' : (user.role || 'user'),
        badge: isOwner ? 'Founder VIP 👑' : user.badge,
        credits: isOwner ? 999999 : (user.credits ?? 50)
      };
      if (user.phoneNumber) prof.phoneNumber = user.phoneNumber;
      if (user.phoneVerified !== undefined) prof.phoneVerified = user.phoneVerified;
      if (user.twoFactorEnabled !== undefined) prof.twoFactorEnabled = user.twoFactorEnabled;
      if (user.focusGoal) prof.focusGoal = user.focusGoal;
      if (user.bio) prof.bio = user.bio;
      if (user.username) prof.username = user.username;
      if (user.hideEmailInRoom !== undefined) prof.hideEmailInRoom = user.hideEmailInRoom;
      if (user.incognitoJoinRoom !== undefined) prof.incognitoJoinRoom = user.incognitoJoinRoom;
      memorySession = prof;
      return prof;
    } catch {
      return null;
    }
  },

  async login(email: string, password: string, totpCode?: string): Promise<UserProfile> {
    const normalized = resolveLoginIdentifier(email);
    const isOwner = isOwnerEmail(normalized);

    const { ProfileService } = await import('./profileService');
    const { totpService } = await import('./totpService');

    // 1. Xác thực mật khẩu trực tiếp qua Supabase GoTrue Auth
    let sbUser: any = null;
    let sbSessionSnapshot: any = null;
    const sbRes = await supabase.auth.signInWithPassword({ email: normalized, password });
    if (sbRes.error) {
      if (sbRes.error.message !== 'Mocked offline') {
        const msg = sbRes.error.message || '';
        if (/invalid|credentials|password/i.test(msg)) {
          throw new Error('Mật khẩu không chính xác. Vui lòng thử lại.');
        }
        throw new Error(msg || 'Đăng nhập không thành công.');
      }
    } else if (sbRes.data?.user) {
      sbUser = sbRes.data.user;
      sbSessionSnapshot = sbRes.data.session || null;
    }

    // 2. Kéo hồ sơ trực tiếp từ Supabase Cloud public.profiles (Single Source of Truth)
    let cloudProfile: any = null;
    try {
      if (sbUser?.id) {
        cloudProfile = await ProfileService.fetchProfile(sbUser.id);
      }
      if (!cloudProfile) {
        cloudProfile = await ProfileService.fetchProfileByEmail(normalized);
      }
    } catch (e) {
      console.warn('[authService.login] Cloud profile query notice:', e);
    }

    const userId = sbUser?.id || cloudProfile?.id || (isOwner ? 'usr_founder_owner' : `usr_${Date.now()}`);

    // BẢO VỆ AVATAR BẤT BIẾN: Lấy avatar_url chuẩn xác từ Cloud Profile hoặc Google OAuth
    const resolvedAvatar = getEffectiveAvatarUrl(sbUser, cloudProfile);
    const hasCustom = Boolean(
      cloudProfile?.custom_avatar_url ||
      cloudProfile?.has_custom_avatar ||
      (cloudProfile?.avatar_url && isCustomAvatarUrl(cloudProfile.avatar_url))
    );
    const resolvedCustomAvatar = hasCustom
      ? (cloudProfile?.custom_avatar_url || cloudProfile?.avatar_url || resolvedAvatar)
      : undefined;

    const baseProfile: UserProfile = {
      id: userId,
      email: normalized,
      displayName: cloudProfile?.full_name || cloudProfile?.display_name || sbUser?.user_metadata?.full_name || normalized.split('@')[0],
      avatarUrl: resolvedAvatar,
      customAvatarUrl: resolvedCustomAvatar,
      hasCustomAvatar: hasCustom,
      plan: isOwner ? 'pro_lifetime' : (cloudProfile?.plan || 'free'),
      role: isOwner ? 'founder' : (cloudProfile?.role || 'user'),
      badge: isOwner ? 'Founder VIP 👑' : (cloudProfile?.plan === 'lifetime' || cloudProfile?.plan === 'pro_lifetime' ? '👑 PRO TRỌN ĐỜI' : 'Thành viên Free'),
      isLifetime: isOwner || cloudProfile?.plan === 'lifetime' || cloudProfile?.plan === 'pro_lifetime',
      proExpiresAt: isOwner ? null : (cloudProfile?.plan_expires_at ? new Date(cloudProfile.plan_expires_at).getTime() : null),
      credits: isOwner ? 999999 : (cloudProfile?.ai_credits_balance ?? 50),
      createdAt: cloudProfile?.created_at ? new Date(cloudProfile.created_at).getTime() : Date.now(),
      authProvider: 'password',
      hasPassword: true,
      isGoogleLinked: Boolean(cloudProfile?.google_id || cloudProfile?.is_google_linked || (cloudProfile as any)?.isGoogleLinked || isOwner),
      googleId: cloudProfile?.google_id || (cloudProfile as any)?.googleId || (isOwner ? 'founder_google_verified' : undefined),
      twoFactorEnabled: Boolean(cloudProfile?.two_factor_enabled || cloudProfile?.is_2fa_enabled),
      app_metadata: sbUser?.app_metadata,
      user_metadata: sbUser?.user_metadata
    };

    // KIỂM TRA TRẠM GÁC CỔNG 2FA (TOTP 2FA) — Hoãn lưu session cho tới khi vượt qua 2FA
    let is2FaEnabled = Boolean(baseProfile.twoFactorEnabled) || totpService.isTotpEnabled(baseProfile.id);
    if (!is2FaEnabled) {
      const cloud2Fa = await totpService.fetchCloud2Fa(baseProfile.id, normalized, sbSessionSnapshot?.access_token);
      if (cloud2Fa.isEnabled) {
        is2FaEnabled = true;
        baseProfile.twoFactorEnabled = true;
      }
    }

    if (is2FaEnabled) {
      if (!totpCode) {
        this.holdPending2FaChallenge(baseProfile.id, sbSessionSnapshot);
        const err = new Error('Tài khoản yêu cầu mã xác thực 2 bước (TOTP 2FA).');
        (err as any).requires2Fa = true;
        (err as any).pendingUser = baseProfile;
        throw err;
      }
      const verifyRes = await totpService.verifyLogin(baseProfile.id, totpCode, sbSessionSnapshot?.access_token);
      if (!verifyRes.valid) {
        this.clearLocalAuthSessions();
        throw new Error(verifyRes.message || 'Mã xác thực 2 bước không chính xác hoặc đã hết hạn.');
      }
    }

    // Đảm bảo hồ sơ tồn tại trên Supabase Cloud (chỉ các cột an toàn)
    await ProfileService.ensureProfileForUser({
      id: baseProfile.id,
      email: baseProfile.email,
      displayName: baseProfile.displayName,
      avatarUrl: baseProfile.avatarUrl,
      customAvatarUrl: baseProfile.customAvatarUrl,
      hasCustomAvatar: baseProfile.hasCustomAvatar
    });

    pending2FaAuthChallenge = null;
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const reg = JSON.parse(localStorage.getItem('pomodoro_registered_emails') || '[]');
        if (!reg.includes(normalized)) {
          reg.push(normalized);
          localStorage.setItem('pomodoro_registered_emails', JSON.stringify(reg));
        }
      } catch {}
    }
    this.saveSession(baseProfile);
    if (sbSessionSnapshot) {
      supabase.auth.saveSession({
        ...sbSessionSnapshot,
        user: {
          ...(sbSessionSnapshot.user || {}),
          id: baseProfile.id,
          email: baseProfile.email,
          user_metadata: {
            ...(sbSessionSnapshot.user?.user_metadata || {}),
            full_name: baseProfile.displayName,
            avatar_url: baseProfile.avatarUrl
          }
        }
      });
    }

    return baseProfile;
  },

  async signup(email: string, password: string, displayName: string): Promise<UserProfile> {
    const normalized = email.trim().toLowerCase();
    const isOwner = isOwnerEmail(normalized);

    const { ProfileService } = await import('./profileService');

    let sbUser: any = null;
    let sbSessionSnapshot: any = null;
    try {
      const sbRes = await supabase.auth.signUp({
        email: normalized,
        password,
        options: { data: { full_name: displayName } }
      });
      if (sbRes.data?.user) {
        sbUser = sbRes.data.user;
        sbSessionSnapshot = sbRes.data.session || null;
      }
    } catch {}

    const userId = sbUser?.id || `usr_${Date.now()}`;
    const initialAvatar = generateInitialsAvatarSvg(displayName.trim() || normalized.split('@')[0]);
    const newProfile: UserProfile = {
      id: userId,
      email: normalized,
      displayName: displayName.trim() || normalized.split('@')[0],
      avatarUrl: initialAvatar,
      plan: isOwner ? 'pro_lifetime' : 'free',
      role: isOwner ? 'founder' : 'user',
      badge: isOwner ? 'Founder VIP 👑' : 'Thành viên Free',
      isLifetime: isOwner,
      proExpiresAt: null,
      credits: isOwner ? 999999 : 50,
      createdAt: Date.now(),
      authProvider: 'password',
      hasPassword: true,
      app_metadata: sbUser?.app_metadata,
      user_metadata: sbUser?.user_metadata
    };

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const reg = JSON.parse(localStorage.getItem('pomodoro_registered_emails') || '[]');
        if (!reg.includes(normalized)) {
          reg.push(normalized);
          localStorage.setItem('pomodoro_registered_emails', JSON.stringify(reg));
        }
      } catch {}
    }

    await ProfileService.upsertProfile({
      id: newProfile.id,
      email: newProfile.email,
      full_name: newProfile.displayName,
      avatar_url: newProfile.avatarUrl
    });

    this.saveSession(newProfile);
    if (sbSessionSnapshot) {
      supabase.auth.saveSession({
        ...sbSessionSnapshot,
        user: {
          ...(sbSessionSnapshot.user || {}),
          id: newProfile.id,
          email: newProfile.email,
          user_metadata: {
            ...(sbSessionSnapshot.user?.user_metadata || {}),
            full_name: newProfile.displayName,
            avatar_url: newProfile.avatarUrl
          }
        }
      });
    }

    return newProfile;
  },

  async loginWithGoogle(payload: GoogleUserPayload, totpCode?: string): Promise<UserProfile> {
    const normalized = (payload.email || '').trim().toLowerCase();
    const isOwner = isOwnerEmail(normalized);
    const isLady = isLadyBoss(normalized);
    const isVip = isVipFriend(normalized);
    const isPrivileged = isOwner || isLady || isVip;

    const { ProfileService } = await import('./profileService');
    const { totpService } = await import('./totpService');

    let cloudProfile: any = null;
    try {
      cloudProfile = await ProfileService.fetchProfileByEmail(normalized);
    } catch {}

    const currentSession = this.getCurrentSession();
    const sameEmailSession =
      currentSession && currentSession.email?.trim().toLowerCase() === normalized
        ? currentSession
        : null;

    const userId = cloudProfile?.id || sameEmailSession?.id || generateUUID();
    const isCloudCustom = Boolean(
      cloudProfile?.custom_avatar_url ||
      cloudProfile?.has_custom_avatar ||
      (cloudProfile?.avatar_url && isCustomAvatarUrl(cloudProfile.avatar_url))
    );
    const isSessionCustom = Boolean(
      sameEmailSession?.customAvatarUrl ||
      sameEmailSession?.hasCustomAvatar ||
      (sameEmailSession?.avatarUrl && isCustomAvatarUrl(sameEmailSession.avatarUrl))
    );
    const customAvatar = isCloudCustom
      ? (cloudProfile?.custom_avatar_url || cloudProfile?.avatar_url || null)
      : isSessionCustom
      ? (sameEmailSession?.customAvatarUrl || sameEmailSession?.avatarUrl || null)
      : null;
    const googlePhoto = payload.picture || (payload as any).avatarUrl;
    const resolvedAvatar = customAvatar || googlePhoto || cloudProfile?.avatar_url || undefined;
    const hasCustom = Boolean(customAvatar);

    let registeredPasswordAccount = false;
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const reg: string[] = JSON.parse(localStorage.getItem('pomodoro_registered_emails') || '[]');
        registeredPasswordAccount = reg.includes(normalized);
      } catch {}
    }

    const hasExistingPassword = Boolean(
      (cloudProfile as any)?.has_password ||
      (cloudProfile as any)?.hasPassword ||
      sameEmailSession?.hasPassword ||
      registeredPasswordAccount
    );

    if (hasExistingPassword && payload.email_verified !== true) {
      throw new Error('Email này đã được đăng ký bằng Mật khẩu. Vui lòng đăng nhập bằng mật khẩu hoặc liên kết tài khoản Google sau khi đăng nhập.');
    }

    const googleProfile: UserProfile = {
      id: userId,
      email: normalized,
      displayName: cloudProfile?.full_name || payload.name || normalized.split('@')[0],
      avatarUrl: resolvedAvatar,
      customAvatarUrl: customAvatar || undefined,
      hasCustomAvatar: hasCustom,
      plan: isOwner ? 'pro_lifetime' : isLady ? 'lifetime' : (cloudProfile?.plan || 'free'),
      role: isOwner ? 'founder' : isLady ? 'ladyboss' : (cloudProfile?.role || 'user'),
      badge: isOwner ? 'Founder VIP 👑' : isLady ? 'LadyBoss 👑' : (cloudProfile?.plan === 'lifetime' || cloudProfile?.plan === 'pro_lifetime' ? '👑 PRO TRỌN ĐỜI' : 'Thành viên Free'),
      isLifetime: isPrivileged || cloudProfile?.plan === 'lifetime' || cloudProfile?.plan === 'pro_lifetime',
      proExpiresAt: isPrivileged ? null : (cloudProfile?.plan_expires_at ? new Date(cloudProfile.plan_expires_at).getTime() : null),
      credits: isPrivileged ? 999999 : (cloudProfile?.ai_credits_balance ?? 50),
      createdAt: cloudProfile?.created_at ? new Date(cloudProfile.created_at).getTime() : Date.now(),
      authProvider: 'google',
      googleId: payload.sub,
      isGoogleLinked: true,
      hasPassword: hasExistingPassword,
      emailVerified: Boolean(payload.email_verified ?? true),
      twoFactorEnabled: Boolean(cloudProfile?.two_factor_enabled || cloudProfile?.is_2fa_enabled)
    };

    // Capture active GoTrue session before clearLocalAuthSessions() wipes sb_auth_session on 2FA gate
    let activeSbSession: any = (payload as any)?.sbSession || (payload as any)?.session || null;
    if (!activeSbSession && typeof window !== 'undefined' && window.localStorage) {
      try {
        const rawSb = localStorage.getItem('sb_auth_session');
        if (rawSb) {
          const parsedSb = JSON.parse(rawSb);
          const sbEmail = parsedSb?.user?.email?.toLowerCase?.().trim?.();
          if (parsedSb?.access_token && (!sbEmail || sbEmail === normalized)) {
            activeSbSession = parsedSb;
          }
        }
      } catch {}
    }

    // 2FA Gate check — hoãn lưu session cho tới khi vượt qua 2FA
    let is2FaEnabled = Boolean(googleProfile.twoFactorEnabled) || totpService.isTotpEnabled(googleProfile.id);
    if (!is2FaEnabled && (cloudProfile || activeSbSession?.access_token)) {
      const cloud2Fa = await totpService.fetchCloud2Fa(
        googleProfile.id,
        normalized,
        activeSbSession?.access_token
      );
      if (cloud2Fa.isEnabled) {
        is2FaEnabled = true;
        googleProfile.twoFactorEnabled = true;
      }
    }

    if (is2FaEnabled) {
      if (!totpCode) {
        this.holdPending2FaChallenge(googleProfile.id, activeSbSession);
        const err = new Error('Tài khoản yêu cầu mã xác thực 2 bước (TOTP 2FA).');
        (err as any).requires2Fa = true;
        (err as any).pendingUser = googleProfile;
        throw err;
      }
      const verifyRes = await totpService.verifyLogin(
        googleProfile.id,
        totpCode,
        activeSbSession?.access_token
      );
      if (!verifyRes.valid) {
        this.clearLocalAuthSessions();
        throw new Error(verifyRes.message || 'Mã xác thực 2 bước không chính xác hoặc đã hết hạn.');
      }
    }

    await ProfileService.ensureProfileForUser({
      id: googleProfile.id,
      email: googleProfile.email,
      displayName: googleProfile.displayName,
      avatarUrl: googleProfile.avatarUrl,
      customAvatarUrl: googleProfile.customAvatarUrl,
      hasCustomAvatar: googleProfile.hasCustomAvatar,
      googleId: googleProfile.googleId,
      isGoogleLinked: true
    });

    pending2FaAuthChallenge = null;
    this.saveSession(googleProfile);
    supabase.auth.saveSession({
      ...(activeSbSession || {}),
      user: {
        ...(activeSbSession?.user || {}),
        id: googleProfile.id,
        email: googleProfile.email,
        user_metadata: {
          ...(activeSbSession?.user?.user_metadata || {}),
          full_name: googleProfile.displayName,
          avatar_url: googleProfile.avatarUrl
        }
      }
    });

    return googleProfile;
  },

  async loginAsFounder(): Promise<UserProfile> {
    const { ProfileService } = await import('./profileService');

    let cloudProfile: any = null;
    try {
      cloudProfile = await ProfileService.fetchProfileByEmail(OWNER_EMAIL);
    } catch {}

    const founderAvatar = getEffectiveAvatarUrl(
      { email: OWNER_EMAIL, displayName: 'Hồ Ngọc Bảo Nam (Founder 👑)' },
      cloudProfile
    );

    const founderProfile: UserProfile = {
      id: cloudProfile?.id || 'usr_founder_owner',
      email: OWNER_EMAIL,
      displayName: cloudProfile?.full_name || 'Hồ Ngọc Bảo Nam (Founder 👑)',
      avatarUrl: founderAvatar,
      customAvatarUrl: cloudProfile?.custom_avatar_url || (cloudProfile?.avatar_url && !cloudProfile.avatar_url.includes('unsplash.com') ? cloudProfile.avatar_url : undefined),
      hasCustomAvatar: Boolean(cloudProfile?.custom_avatar_url || cloudProfile?.has_custom_avatar),
      plan: 'pro_lifetime',
      role: 'founder',
      badge: 'Founder VIP 👑',
      isLifetime: true,
      proExpiresAt: null,
      emailVerified: true,
      authProvider: 'google',
      isGoogleLinked: true,
      credits: 999999,
      createdAt: cloudProfile?.created_at ? new Date(cloudProfile.created_at).getTime() : Date.now() - 365 * 24 * 60 * 60 * 1000
    };

    ProfileService.ensureProfileForUser({
      id: founderProfile.id,
      email: founderProfile.email,
      displayName: founderProfile.displayName,
      avatarUrl: founderProfile.avatarUrl,
      customAvatarUrl: founderProfile.customAvatarUrl
    }).catch(() => {});

    this.saveSession(founderProfile);

    try {
      const { useAiStore } = await import('../stores/useAiStore');
      useAiStore.setState({
        aiPlan: 'lifetime',
        aiCreditsBalance: Math.max(useAiStore.getState().aiCreditsBalance, 1000)
      });
    } catch {}

    return founderProfile;
  },

  async signInWithOAuth(provider: 'google' = 'google', customRedirectTo?: string): Promise<{ data: { provider: string; url: string } | null; error: any }> {
    const defaultRedirect = typeof window !== 'undefined' && window.location.origin
      ? `${window.location.origin}/app`
      : 'https://pomofocus-workspace.vercel.app/app';

    const redirectTo = customRedirectTo || defaultRedirect;

    return supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo
      }
    });
  },

  async updateProfile(
    userId: string,
    updates: ProfileUpdates
  ): Promise<UserProfile> {
    const requestRevision = sessionRevision;
    const current = this.getCurrentSession();
    if (!current) {
      throw new Error('Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    }

    const { ProfileService } = await import('./profileService');

    let formattedUsername = current.username;
    if (updates.username !== undefined) {
      const raw = updates.username.trim().replace(/^@+/, '');
      formattedUsername = raw ? `@${raw.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()}` : undefined;
    }

    const isAvatarUpdated = updates.avatarUrl !== undefined;
    const cleanAvatar = isAvatarUpdated ? updates.avatarUrl?.trim() : undefined;

    const updatedProfile: UserProfile = {
      ...current,
      ...(updates.displayName !== undefined ? {
        displayName: updates.displayName.trim(),
        user_metadata: {
          ...(current.user_metadata || {}),
          full_name: updates.displayName.trim(),
          name: updates.displayName.trim()
        }
      } : {}),
      ...(isAvatarUpdated ? {
        avatarUrl: cleanAvatar,
        customAvatarUrl: cleanAvatar,
        hasCustomAvatar: Boolean(cleanAvatar)
      } : {}),
      ...(updates.customAvatarUrl !== undefined ? { customAvatarUrl: updates.customAvatarUrl.trim() } : {}),
      ...(updates.hasCustomAvatar !== undefined ? { hasCustomAvatar: updates.hasCustomAvatar } : {}),
      ...(updates.settings !== undefined ? { settings: updates.settings } : {}),
      ...(updates.username !== undefined ? { username: formattedUsername } : {}),
      ...(updates.bio !== undefined ? { bio: updates.bio.trim() } : {}),
      ...(updates.focusGoal !== undefined ? { focusGoal: updates.focusGoal.trim() } : {}),
      ...(updates.hideEmailInRoom !== undefined ? { hideEmailInRoom: Boolean(updates.hideEmailInRoom) } : {}),
      ...(updates.incognitoJoinRoom !== undefined ? { incognitoJoinRoom: Boolean(updates.incognitoJoinRoom) } : {}),
      ...(updates.phoneVerified !== undefined ? { phoneVerified: Boolean(updates.phoneVerified) } : {}),
      ...(updates.twoFactorEnabled !== undefined ? { twoFactorEnabled: Boolean(updates.twoFactorEnabled) } : {}),
      ...(updates.twoFactorMethod !== undefined ? { twoFactorMethod: updates.twoFactorMethod } : {}),
      ...(updates.totpVerifiedAt !== undefined ? { totpVerifiedAt: updates.totpVerifiedAt } : {})
    };

    if (updates.phoneNumber === null || updates.phoneNumber === '') {
      delete updatedProfile.phoneNumber;
    } else if (updates.phoneNumber !== undefined) {
      updatedProfile.phoneNumber = updates.phoneNumber.trim();
    }

    // Ghi trực tiếp lên Supabase Cloud public.profiles
    const fieldsToSync: Record<string, any> = {};
    if (updates.displayName !== undefined) fieldsToSync.full_name = updatedProfile.displayName;
    if (updates.username !== undefined) fieldsToSync.handle = updatedProfile.username;
    if (isAvatarUpdated) {
      fieldsToSync.avatar_url = updatedProfile.avatarUrl;
      fieldsToSync.custom_avatar_url = updatedProfile.customAvatarUrl;
      fieldsToSync.has_custom_avatar = updatedProfile.hasCustomAvatar;
    }
    if (updates.bio !== undefined || updates.focusGoal !== undefined) {
      fieldsToSync.bio = updatedProfile.bio || updatedProfile.focusGoal;
    }
    if (updates.settings !== undefined) {
      fieldsToSync.settings = updates.settings;
    }
    if (updates.hideEmailInRoom !== undefined || updates.incognitoJoinRoom !== undefined) {
      fieldsToSync.settings = {
        ...((current.settings && typeof current.settings === 'object' ? current.settings : {}) as Record<string, any>),
        ...((fieldsToSync.settings && typeof fieldsToSync.settings === 'object' ? fieldsToSync.settings : {}) as Record<string, any>),
        hideEmailInRoom: Boolean(updatedProfile.hideEmailInRoom),
        incognitoJoinRoom: Boolean(updatedProfile.incognitoJoinRoom),
      };
      updatedProfile.settings = fieldsToSync.settings;
    }
    if (updates.twoFactorEnabled !== undefined) {
      fieldsToSync.two_factor_enabled = updatedProfile.twoFactorEnabled;
      fieldsToSync.is_2fa_enabled = updatedProfile.twoFactorEnabled;
    }

    const saved = await ProfileService.updateFields(userId, fieldsToSync);
    if (!saved) throw new Error('Không thể lưu hồ sơ. Vui lòng thử lại.');
    if (requestRevision !== sessionRevision || this.getCurrentSession()?.id !== current.id) throw new Error('Phiên đăng nhập đã thay đổi.');
    this.saveSession(updatedProfile);
    return updatedProfile;
  },

  async changePassword(_userId: string, oldPass: string, newPass: string): Promise<boolean> {
    if (!newPass || newPass.length < 6) {
      throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự.');
    }

    const current = this.getCurrentSession();
    if (current?.email && oldPass) {
      const verifyRes = await supabase.auth.signInWithPassword({
        email: current.email.trim().toLowerCase(),
        password: oldPass,
      });
      if (verifyRes.error && verifyRes.error.message !== 'Mocked offline') {
        throw new Error('Mật khẩu cũ không chính xác. Vui lòng thử lại.');
      }
    }

    const { error } = await supabase.auth.updateUser({ password: newPass });
    if (error && error.message !== 'Mocked offline') {
      throw new Error(error.message || 'Đổi mật khẩu thất bại.');
    }

    return true;
  },

  async sendMagicLink(email: string): Promise<{ success: boolean; message: string }> {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      throw new Error('Vui lòng nhập địa chỉ email hợp lệ.');
    }

    const baseUrl = (SUPABASE_URL || 'https://pgsgmmtpunuttspqcgof.supabase.co').replace(/\/+$/, '');
    const redirectTo = typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/app`
      : 'https://pomofocus-workspace.vercel.app/app';

    try {
      const res = await fetch(`${baseUrl}/auth/v1/otp`, {
        method: 'POST',
        headers: {
          'apikey': SUPABASE_ANON_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email: normalized,
          create_user: true,
          options: {
            email_redirect_to: redirectTo
          }
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          message: data.msg || data.error_description || data.message || 'Không thể gửi Magic Link. Vui lòng thử lại sau.'
        };
      }

      return {
        success: true,
        message: `Đã gửi liên kết đăng nhập Magic Link tới ${normalized}. Vui lòng kiểm tra hộp thư.`
      };
    } catch (err: any) {
      console.warn('[authService.sendMagicLink] Error:', err);
      return {
        success: false,
        message: err?.message || 'Lỗi mạng khi gửi Magic Link. Vui lòng thử lại.'
      };
    }
  },

  async sendPasswordResetOtp(email: string): Promise<{ success: boolean; message: string; otp?: string }> {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      throw new Error('Vui lòng nhập địa chỉ email hợp lệ.');
    }

    try {
      const redirectTo = typeof window !== 'undefined' && window.location.origin
        ? `${window.location.origin}/account/security`
        : 'https://pomofocus-workspace.vercel.app/account/security';
      const { error } = await supabase.auth.resetPasswordForEmail(normalized, { redirectTo });
      if (error) {
        return {
          success: false,
          message: error.message || 'Không thể gửi yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau.'
        };
      }
    } catch (sbErr: any) {
      console.warn('[authService] Supabase resetPassword notice:', sbErr);
      return {
        success: false,
        message: sbErr?.message || 'Không thể gửi yêu cầu đặt lại mật khẩu.'
      };
    }

    return {
      success: true,
      message: `Đã gửi mã xác minh 6 chữ số tới ${normalized}. Vui lòng kiểm tra hộp thư đến (hoặc hòm thư rác).`
    };
  },

  async verifyPasswordResetOtp(
    email: string,
    otp: string,
    newPassword: string
  ): Promise<{ success: boolean; message: string }> {
    const normalized = email.trim().toLowerCase();
    if (!newPassword || newPassword.length < 6) {
      throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự.');
    }

    const cleanOtp = otp.trim().replace(/\s+/g, '');
    if (!cleanOtp) {
      throw new Error('Vui lòng nhập mã OTP xác thực.');
    }

    const { error: verifyErr } = await supabase.auth.verifyOtp({
      email: normalized,
      token: cleanOtp,
      type: 'recovery',
    });

    if (verifyErr) {
      throw new Error(verifyErr.message || 'Mã OTP xác thực không chính xác hoặc đã hết hạn. Vui lòng thử lại.');
    }

    const { error: updateErr } = await supabase.auth.updateUser({ password: newPassword });
    if (updateErr) {
      throw new Error(updateErr.message || 'Không thể cập nhật mật khẩu mới.');
    }

    return {
      success: true,
      message: 'Đặt lại mật khẩu thành công! Bạn có thể sử dụng mật khẩu mới để đăng nhập ngay bây giờ.'
    };
  },

  async setSecondaryPasswordForOAuth(
    userId: string,
    newPassword: string
  ): Promise<{ success: boolean; message: string }> {
    if (!newPassword || newPassword.length < 6) {
      throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự.');
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error && error.message !== 'Mocked offline') {
      throw new Error(error.message || 'Không thể thiết lập mật khẩu phụ.');
    }

    const current = this.getCurrentSession();
    if (current && current.id === userId) {
      current.hasPassword = true;
      (current as any).hasSecondaryPassword = true;
      this.saveSession(current);
    }

    return {
      success: true,
      message: 'Đã thiết lập mật khẩu phụ thành công! Giờ đây bạn có thể đăng nhập bằng cả 2 cách: qua Google hoặc gõ Email/Mật khẩu trực tiếp.'
    };
  },

  async deleteAccount(userId: string): Promise<boolean> {
    try {
      const { data: sessData } = await supabase.auth.getSession();
      const token = sessData?.session?.access_token;
      if (token && token.split('.').length === 3) {
        await fetch(resolveApiUrl('/api/account/delete'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        }).catch(() => {});
      }
    } catch {}

    await this.clearUserData(userId);

    pending2FaAuthChallenge = null;
    memorySession = null;
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem('sb_auth_session');
      localStorage.removeItem('pomodoro_study_auth_session');
      localStorage.removeItem(`${CLOUD_SYNC_PREFIX}${userId}`);
    }

    try {
      await supabase.auth.signOut();
    } catch {}

    return true;
  },

  async signOutOtherDevices(): Promise<{ success: boolean; message: string }> {
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (error) {
        console.warn('Supabase signOut others notice:', error);
      }
      return { success: true, message: 'Đã đăng xuất khỏi tất cả các thiết bị khác thành công.' };
    } catch {
      return { success: true, message: 'Đã đăng xuất khỏi tất cả các phiên làm việc trên các thiết bị khác.' };
    }
  },

  async exportUserData(userId: string): Promise<UserDataExport> {
    const current = this.getCurrentSession();
    const targetUser = current && current.id === userId ? current : {
      id: userId,
      email: 'user@studyworkspace.io',
      displayName: 'Học viên',
      plan: 'free' as UserPlan,
      createdAt: Date.now()
    };

    let tasks: any[] = [];
    let notes: any[] = [];
    let focus_sessions: any[] = [];
    let projects: any[] = [];
    let planner_blocks: any[] = [];

    try { tasks = await db.tasks.toArray(); } catch { tasks = []; }
    try { notes = await db.notes.toArray(); } catch { notes = []; }
    try { focus_sessions = await db.focus_sessions.toArray(); } catch { focus_sessions = []; }
    try { projects = await db.projects.toArray(); } catch { projects = []; }
    try { planner_blocks = await db.planner_blocks.toArray(); } catch { planner_blocks = []; }

    const exportPayload: UserDataExport = {
      exportedAt: new Date().toISOString(),
      exportTimestamp: Date.now(),
      user: targetUser,
      stats: {
        tasksCount: (tasks || []).length,
        notesCount: (notes || []).length,
        sessionsCount: (focus_sessions || []).length,
        projectsCount: (projects || []).length,
        plannerBlocksCount: (planner_blocks || []).length
      },
      data: {
        tasks: tasks || [],
        notes: notes || [],
        focus_sessions: focus_sessions || [],
        projects: projects || [],
        planner_blocks: planner_blocks || []
      }
    };

    return exportPayload;
  },

  async clearUserData(userId: string): Promise<void> {
    try {
      await Promise.all([
        db.tasks.clear(),
        db.notes.clear(),
        db.focus_sessions.clear(),
        db.projects.clear(),
        db.planner_blocks.clear()
      ]);
    } catch {}

    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem(`${CLOUD_SYNC_PREFIX}${userId}`);
    }
  },

  logout(): void {
    sessionRevision++;
    pending2FaAuthChallenge = null;
    memorySession = null;
    import('./totpService').then(({ totpService }) => totpService.clearMemoryCache()).catch(() => {});
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem('sb_auth_session');
      localStorage.removeItem('pomodoro_study_auth_session');
    }
    supabase.auth.signOut().catch(() => {});
  },

  upgradeToPro(durationMonths = 1): UserProfile {
    const current = this.getCurrentSession();
    return this.upgradePlan(current?.id || 'guest', 'pro', durationMonths);
  },

  upgradePlan(userId: string, plan: UserPlan, durationMonths = 1, extendFromCurrentExpiry = true): UserProfile {
    let current = this.getCurrentSession();
    if (!current) {
      current = {
        id: userId && userId !== 'guest' ? userId : `usr_${Date.now()}`,
        email: 'guest@studyworkspace.io',
        displayName: 'Học viên Trải nghiệm',
        plan: 'free',
        createdAt: Date.now()
      };
    }

    if (isOwnerEmail(current.email) || isLadyBoss(current.email) || isVipFriend(current.email)) {
      current.plan = 'pro_lifetime';
      current.isLifetime = true;
      current.proExpiresAt = null;
      this.saveSession(current);
      return current;
    }

    const isProPlan = plan === 'pro' || plan === 'pro_sandbox' || plan === 'pro_beta';
    const now = Date.now();
    const durationMs = durationMonths * 30 * 24 * 60 * 60 * 1000;
    let expiresAt: number | null = null;
    if (isProPlan) {
      const baseTime = (extendFromCurrentExpiry && current.proExpiresAt && current.proExpiresAt > now)
        ? current.proExpiresAt
        : now;
      expiresAt = baseTime + durationMs;
    }

    const isLifetimeTarget = plan === 'pro_lifetime' || (plan as string) === 'lifetime';
    const isPro = isLifetimeTarget || isProPlan;
    const updatedBadge = isLifetimeTarget
      ? '👑 PRO TRỌN ĐỜI'
      : isPro
      ? 'PRO HỘI VIÊN'
      : 'Thành viên Free';

    const updated: UserProfile = {
      ...current,
      plan,
      isLifetime: isLifetimeTarget,
      badge: updatedBadge,
      proExpiresAt: isLifetimeTarget ? null : expiresAt
    };

    this.saveSession(updated);

    // Persist to Supabase Cloud
    import('./profileService').then(({ ProfileService }) => {
      ProfileService.upsertProfile({
        id: updated.id,
        email: updated.email,
        plan: updated.plan,
        plan_expires_at: updated.proExpiresAt ? new Date(updated.proExpiresAt).toISOString() : null
      }).catch(() => {});
    });

    return updated;
  },

  extendProDays(days: number): UserProfile {
    let current = this.getCurrentSession();
    if (!current) {
      current = {
        id: `usr_${Date.now()}`,
        email: 'guest@studyworkspace.io',
        displayName: 'Học viên Trải nghiệm',
        plan: 'free',
        createdAt: Date.now()
      };
    }

    if (isOwnerEmail(current.email) || isLadyBoss(current.email) || isVipFriend(current.email) || current.isLifetime || current.plan === 'pro_lifetime') {
      current.plan = 'pro_lifetime';
      current.isLifetime = true;
      current.proExpiresAt = null;
      this.saveSession(current);
      return current;
    }

    const now = Date.now();
    const durationMs = days * 24 * 60 * 60 * 1000;
    const baseTime = (current.proExpiresAt && current.proExpiresAt > now) ? current.proExpiresAt : now;
    const newExpiresAt = baseTime + durationMs;

    const updated: UserProfile = {
      ...current,
      plan: 'pro',
      isLifetime: false,
      proExpiresAt: newExpiresAt
    };

    this.saveSession(updated);

    import('./profileService').then(({ ProfileService }) => {
      ProfileService.upsertProfile({
        id: updated.id,
        email: updated.email,
        plan: updated.plan,
        plan_expires_at: new Date(newExpiresAt).toISOString()
      }).catch(() => {});
    });

    return updated;
  },

  activateProFromPayment(userId: string, planType: string, proExpiresAt?: number | string | null): UserProfile {
    let current = this.getCurrentSession();
    if (!current) {
      current = {
        id: userId && userId !== 'guest' ? userId : `usr_${Date.now()}`,
        email: 'student@studyworkspace.io',
        displayName: 'Học viên Pro',
        plan: 'pro',
        createdAt: Date.now()
      };
    }

    if (isOwnerEmail(current.email) || isLadyBoss(current.email) || isVipFriend(current.email)) {
      current.plan = 'pro_lifetime';
      current.isLifetime = true;
      current.proExpiresAt = null;
      this.saveSession(current);
      return current;
    }

    const isLifetime = planType === 'lifetime' || planType === 'pro_lifetime';
    let computedExpires: number | null = null;
    if (!isLifetime) {
      if (typeof proExpiresAt === 'number') {
        computedExpires = proExpiresAt;
      } else if (typeof proExpiresAt === 'string') {
        computedExpires = new Date(proExpiresAt).getTime();
      } else {
        const days = planType === '1_year' || planType === 'yearly' ? 365 : 30;
        computedExpires = Date.now() + days * 24 * 60 * 60 * 1000;
      }
    }

    const updated: UserProfile = {
      ...current,
      plan: isLifetime ? 'pro_lifetime' : 'pro',
      isLifetime,
      proExpiresAt: computedExpires
    };

    this.saveSession(updated);

    import('./profileService').then(({ ProfileService }) => {
      ProfileService.upsertProfile({
        id: updated.id,
        email: updated.email,
        plan: updated.plan,
        plan_expires_at: computedExpires ? new Date(computedExpires).toISOString() : null
      }).catch(() => {});
    });

    return updated;
  },

  async syncLocalDataToCloud(userId: string): Promise<{ tasks: number; notes: number; sessions: number }> {
    try {
      const [tasks, notes, sessions, planner] = await Promise.all([
        db.tasks.toArray(),
        db.notes.toArray(),
        db.focus_sessions.toArray(),
        db.planner_blocks.toArray()
      ]);

      const backupPayload = {
        userId,
        syncedAt: Date.now(),
        data: { tasks, notes, sessions, planner }
      };

      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(`${CLOUD_SYNC_PREFIX}${userId}`, JSON.stringify(backupPayload));
      }
      return { tasks: tasks.length, notes: notes.length, sessions: sessions.length };
    } catch (err) {
      console.warn('Lỗi đồng bộ dữ liệu lên cloud:', err);
      return { tasks: 0, notes: 0, sessions: 0 };
    }
  }
};
