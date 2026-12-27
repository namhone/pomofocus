/**
 * CANONICAL ROLES & ENTITLEMENTS — SINGLE SOURCE OF TRUTH
 * ==============================================================================
 * Hợp nhất toàn bộ whitelist Owner / VIP và kiểm tra quyền Admin theo trust boundary:
 * - isAdminUser(): CHỈ chấp nhận server-verified `role` hoặc `app_metadata.role` ('admin' | 'founder').
 *   TUYỆT ĐỐI không cấp quyền Admin từ email thuần, user_metadata, plan, badge hay credits.
 * - hasVipAccess(): Mở khóa toàn bộ tính năng UI cho Owner, VIP Friend, Lifetime và Pro.
 */

export const OWNER_EMAILS = [
  'namho03052k9@gmail.com',
  'huyentrantt09@gmail.com',
] as const;

export const LADY_BOSS_EMAIL = 'huyentrantt09@gmail.com' as const;

export const VIP_FRIEND_EMAILS = [
  'tony31082009@gmail.com',
] as const;

export const VIP_FRIEND_EMAIL = VIP_FRIEND_EMAILS[0];

export interface RoleUserLike {
  email?: string | null;
  plan?: string | null;
  role?: string | null;
  isLifetime?: boolean;
  isOwner?: boolean;
  badge?: string | null;
  app_metadata?: { role?: string; [key: string]: unknown };
  user_metadata?: { role?: string; [key: string]: unknown };
}

export function isOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return (OWNER_EMAILS as readonly string[]).includes(clean);
}

export function isLadyBoss(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === LADY_BOSS_EMAIL;
}

export function isVipFriend(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return (VIP_FRIEND_EMAILS as readonly string[]).includes(clean);
}

/**
 * Kiểm tra quyền Admin/Founder theo trust boundary nghiêm ngặt.
 * Chỉ dựa trên user.role hoặc app_metadata.role ('admin' | 'founder').
 * Không bao giờ suy diễn từ email, user_metadata.role, plan, badge hay credits.
 */
export function isAdminUser(user?: RoleUserLike | null, session?: any): boolean {
  if (!user && !session) return false;
  if (user?.role === 'admin' || user?.role === 'founder') return true;
  const appRole = user?.app_metadata?.role || session?.user?.app_metadata?.role;
  return appRole === 'admin' || appRole === 'founder';
}

export function hasVipAccess(user?: RoleUserLike | null): boolean {
  if (!user) return false;
  if (isAdminUser(user)) return true;
  if (isOwnerEmail(user.email) || isVipFriend(user.email)) return true;
  if (user.isLifetime === true) return true;

  const plan = (user.plan || '').toLowerCase();
  const vipPlans = [
    'pro',
    'pro_beta',
    'pro_lifetime',
    'pro_sandbox',
    'pro_monthly',
    'pro_yearly',
    'lifetime',
    'monthly',
    'yearly',
    'founder',
    'vip',
  ];
  if (vipPlans.includes(plan)) return true;

  const role = (user.role || '').toLowerCase();
  if (role === 'founder' || role === 'admin') return true;

  if (user.badge && /(PRO|VIP|Founder)/i.test(user.badge)) return true;
  return false;
}
